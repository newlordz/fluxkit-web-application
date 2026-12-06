import type { ServerResponse } from "node:http"
import crypto from "node:crypto"
import { cors, json, readBody, queryAuthoritative, transact, type ApiRequest } from "../_lib/db.ts"
import { consumeAuthRateLimit, requireActiveUser } from "../_lib/auth.ts"
import { sendSignCompleteEmail, sendSignRequestEmail } from "../_lib/mail.ts"
import {
  applySignatures,
  deriveInitials,
  MAX_PDF_PAGES,
  readPdfPageSizes,
  sha256Hex,
  type SignatureFieldType,
  type SignaturePlacement,
  type SignerSubmission,
} from "../../shared/signatureEngine.ts"

const MAX_PDF_BYTES = 3 * 1024 * 1024
const MAX_BODY_BYTES = 4_400_000
const MAX_SIGNERS = 10
const MAX_PNG_BYTES = 2 * 1024 * 1024
const TOKEN_TTL_DAYS = 14
const FIELD_TYPES: SignatureFieldType[] = ["signature", "initials", "date", "text"]
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

interface SignerRow {
  id: string
  request_id: string
  position: number
  name: string
  email: string
  status: "awaiting" | "viewed" | "signed"
  signed_at: string | null
  submission: any
  document_name: string
  pages: { width: number; height: number }[]
  placements: SignaturePlacement[]
  original_hash: string
  owner_id: string
  request_status: "awaiting" | "finalizing" | "completed" | "cancelled"
  expires_at: string
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex")
}

function newToken(): string {
  return crypto.randomBytes(32).toString("base64url")
}

function requestId(): string {
  return crypto.randomUUID()
}

function publicOrigin(req: ApiRequest, claimed?: unknown): string {
  const allowed = new Set(
    [
      "https://masterfilepro.com",
      "https://www.masterfilepro.com",
      process.env.APP_ORIGIN,
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
    ].filter(Boolean) as string[],
  )
  const origin = typeof claimed === "string" ? claimed : String(req.headers.origin || "")
  if (allowed.has(origin)) return origin
  if (/^https?:\/\/localhost(?::\d+)?$/i.test(origin)) return origin
  return "https://masterfilepro.com"
}

function safeFileName(name: string): string {
  const cleaned = name.replace(/[\r\n"]/g, "").replace(/[\\/:*?<>|]+/g, "-").trim().slice(0, 120)
  return cleaned || "document"
}

function decodeBase64(value: unknown, maxBytes: number): Uint8Array | null {
  if (typeof value !== "string" || !value) return null
  const raw = value.includes(",") ? value.slice(value.indexOf(",") + 1) : value
  if (!/^[A-Za-z0-9+/=\s]+$/.test(raw)) return null
  const bytes = Buffer.from(raw, "base64")
  if (!bytes.length || bytes.length > maxBytes) return null
  return new Uint8Array(bytes)
}

async function rateLimited(req: ApiRequest, action: string, limit: number, windowSeconds: number, subject = "") {
  try {
    return !(await consumeAuthRateLimit(req, action, limit, windowSeconds, subject)).allowed
  } catch {
    return false
  }
}

function validPlacements(value: unknown, pageCount: number, signerIds: Set<string>): SignaturePlacement[] {
  if (!Array.isArray(value) || !value.length || value.length > 200) return []
  const out: SignaturePlacement[] = []
  for (const item of value) {
    if (!item || typeof item !== "object") return []
    const type = (item as any).type
    const pageIndex = Number((item as any).pageIndex)
    const xPct = Number((item as any).xPct)
    const yPct = Number((item as any).yPct)
    const signerId = String((item as any).signerId || "")
    const widthPct = Number((item as any).widthPct)
    const heightPct = Number((item as any).heightPct)
    if (!FIELD_TYPES.includes(type)) return []
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pageCount) return []
    if (!Number.isFinite(xPct) || !Number.isFinite(yPct) || xPct < 0 || yPct < 0 || xPct > 1 || yPct > 1) return []
    if (!signerIds.has(signerId)) return []
    const sized =
      Number.isFinite(widthPct) &&
      Number.isFinite(heightPct) &&
      widthPct > 0 &&
      heightPct > 0 &&
      widthPct <= 1 &&
      heightPct <= 1
    out.push({
      id: String((item as any).id || requestId()),
      signerId,
      pageIndex,
      type,
      xPct,
      yPct,
      ...(sized ? { widthPct, heightPct } : {}),
      ...((item as any).showCaption === false ? { showCaption: false } : {}),
    })
  }
  return out
}

async function loadToken(token: string): Promise<SignerRow | null> {
  const rows = await queryAuthoritative<SignerRow>(
    `select s.id, s.request_id, s.position, s.name, s.email, s.status, s.signed_at, s.submission,
            r.document_name, r.pages, r.placements, r.original_hash, r.owner_id, r.status as request_status,
            r.expires_at
       from esign_signers s
       join esign_requests r on r.id = s.request_id
      where s.token_hash = $1`,
    [hashToken(token)],
  )
  return rows[0] ?? null
}

function tokenFrom(req: ApiRequest, body?: any): string {
  const url = new URL(req.url || "/", "http://localhost")
  const value = url.searchParams.get("token") || req.query?.token || body?.token || ""
  return typeof value === "string" ? value.slice(0, 256) : ""
}

function expired(row: Pick<SignerRow, "expires_at">): boolean {
  return new Date(row.expires_at).getTime() < Date.now()
}

async function finalizeRequest(id: string): Promise<boolean> {
  // Claim the finalize once; a concurrent last signer then finds status changed.
  const claimed = await queryAuthoritative<{ id: string }>(
    `update esign_requests set status = 'finalizing'
      where id = $1 and status = 'awaiting'
        and not exists (select 1 from esign_signers where request_id = $1 and status <> 'signed')
      returning id`,
    [id],
  )
  if (!claimed.length) return false

  try {
    const [request] = await queryAuthoritative<{
      document_name: string
      pdf_bytes: Buffer
      pages: { width: number; height: number }[]
      placements: SignaturePlacement[]
      original_hash: string
      owner_id: string
    }>(`select document_name, pdf_bytes, pages, placements, original_hash, owner_id from esign_requests where id = $1`, [id])
    const signers = await queryAuthoritative<{ id: string; name: string; email: string; submission: any }>(
      `select id, name, email, submission from esign_signers where request_id = $1 order by position`,
      [id],
    )
    const submissions: SignerSubmission[] = signers
      .filter((signer) => signer.submission)
      .map((signer) => ({
        signerId: signer.id,
        name: signer.name,
        email: signer.email,
        method: signer.submission.method,
        signedAt: signer.submission.signedAt,
        signaturePng: signer.submission.signaturePng ? new Uint8Array(Buffer.from(signer.submission.signaturePng, "base64")) : undefined,
        initials: String(signer.submission.initials || ""),
        textValues: signer.submission.textValues || {},
      }))

    const applied = await applySignatures({
      pdfBytes: new Uint8Array(request.pdf_bytes),
      documentName: request.document_name,
      originalHash: request.original_hash,
      pages: request.pages,
      placements: request.placements,
      submissions,
      collectedVia: "link",
    })

    await queryAuthoritative(
      `update esign_requests
          set status = 'completed', signed_pdf = $2, final_hash = $3, audit_events = $4, completed_at = now()
        where id = $1 and status = 'finalizing'`,
      [id, Buffer.from(applied.bytes), applied.finalHash, JSON.stringify(applied.events)],
    )

    const [owner] = await queryAuthoritative<{ email: string; name: string }>(
      `select u.email, u.name from esign_requests r join users u on u.id = r.owner_id where r.id = $1`,
      [id],
    )
    if (owner?.email) {
      void sendSignCompleteEmail({
        to: owner.email,
        documentName: request.document_name,
        signerNames: signers.map((signer) => signer.name || signer.email),
        link: `${publicOrigin({ headers: {} } as ApiRequest)}/tools/sign-pdf`,
      }).catch(() => {})
    }
    return true
  } catch (error) {
    await queryAuthoritative(`update esign_requests set status = 'awaiting' where id = $1 and status = 'finalizing'`, [id])
    throw error
  }
}

async function createRequest(req: ApiRequest, res: ServerResponse, body: any) {
  const actor = await requireActiveUser(req)
  if (!actor) return json(res, 401, { ok: false, error: "Sign in to send a document for signature." })
  if (await rateLimited(req, "esign:create", 10, 3600, actor.id)) {
    return json(res, 429, { ok: false, error: "Too many signing requests. Try again later." })
  }

  const pdfBytes = decodeBase64(body?.pdfBase64, MAX_PDF_BYTES)
  if (!pdfBytes || Buffer.from(pdfBytes.subarray(0, 4)).toString("latin1") !== "%PDF") {
    return json(res, 400, { ok: false, error: "Attach a PDF file under 3 MB." })
  }
  let pages: { width: number; height: number }[] = []
  try {
    pages = await readPdfPageSizes(pdfBytes)
  } catch {
    return json(res, 400, { ok: false, error: "This PDF could not be read." })
  }
  if (!pages.length || pages.length > MAX_PDF_PAGES) {
    return json(res, 400, { ok: false, error: `Choose a PDF with ${MAX_PDF_PAGES} pages or fewer.` })
  }

  const rawSigners = Array.isArray(body?.signers) ? body.signers : []
  if (!rawSigners.length || rawSigners.length > MAX_SIGNERS) {
    return json(res, 400, { ok: false, error: `Add between 1 and ${MAX_SIGNERS} signers.` })
  }
  const emails = new Set<string>()
  const remap = new Map<string, string>()
  const signers: { id: string; name: string; email: string; position: number; token: string }[] = []
  for (const [index, raw] of rawSigners.entries()) {
    const oldId = String(raw?.id || "")
    const name = String(raw?.name || "").trim().slice(0, 120)
    const email = String(raw?.email || "").trim().toLowerCase()
    if (!oldId || !EMAIL_PATTERN.test(email)) {
      return json(res, 400, { ok: false, error: "Every signer needs a valid email address." })
    }
    if (emails.has(email)) return json(res, 400, { ok: false, error: "Each signer needs a different email address." })
    emails.add(email)
    const id = requestId()
    remap.set(oldId, id)
    signers.push({ id, name, email, position: index + 1, token: newToken() })
  }

  const remapped = Array.isArray(body?.placements)
    ? body.placements.map((placement: any) => ({ ...placement, signerId: remap.get(String(placement?.signerId || "")) || "" }))
    : []
  const placements = validPlacements(remapped, pages.length, new Set(signers.map((signer) => signer.id)))
  if (!placements.length) return json(res, 400, { ok: false, error: "Place at least one field before sending." })
  for (const signer of signers) {
    if (!placements.some((placement) => placement.signerId === signer.id)) {
      return json(res, 400, { ok: false, error: "Every signer needs at least one field." })
    }
  }

  const id = requestId()
  const origin = publicOrigin(req, body?.origin)
  const documentName = safeFileName(String(body?.documentName || "document.pdf"))
  const originalHash = await sha256Hex(pdfBytes)
  const expiresAt = new Date(Date.now() + TOKEN_TTL_DAYS * 86_400_000)

  await transact(async (sql) => {
    await sql(
      `insert into esign_requests
         (id, owner_id, document_name, pdf_bytes, pages, placements, original_hash, signer_count, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, actor.id, documentName, Buffer.from(pdfBytes), JSON.stringify(pages), JSON.stringify(placements), originalHash, signers.length, expiresAt],
    )
    for (const signer of signers) {
      await sql(
        `insert into esign_signers (id, request_id, position, name, email, token_hash)
         values ($1, $2, $3, $4, $5, $6)`,
        [signer.id, id, signer.position, signer.name, signer.email, hashToken(signer.token)],
      )
    }
  })

  const [owner] = await queryAuthoritative<{ name: string }>(`select name from users where id = $1`, [actor.id])
  const originLink = `${origin}/#sign/`
  const links = await Promise.all(
    signers.map(async (signer) => {
      const link = `${originLink}${signer.token}`
      const emailed = await sendSignRequestEmail({
        to: signer.email,
        signerName: signer.name,
        senderName: owner?.name || actor.name || "",
        documentName,
        link,
        expiresAt: expiresAt.toISOString().slice(0, 10),
      }).catch(() => false)
      return { id: signer.id, name: signer.name, email: signer.email, link, emailed }
    }),
  )

  return json(res, 200, { ok: true, requestId: id, expiresAt: expiresAt.toISOString(), links })
}

async function listRequests(req: ApiRequest, res: ServerResponse) {
  const actor = await requireActiveUser(req)
  if (!actor) return json(res, 401, { ok: false, error: "Sign in to view sent documents." })
  const rows = await queryAuthoritative(
    `select r.id, r.document_name, r.status, r.created_at, r.expires_at, r.completed_at,
            coalesce(json_agg(json_build_object('name', s.name, 'email', s.email, 'status', s.status, 'signedAt', s.signed_at)
                              order by s.position) filter (where s.id is not null), '[]'::json) as signers
       from esign_requests r
       left join esign_signers s on s.request_id = r.id
      where r.owner_id = $1
      group by r.id
      order by r.created_at desc
      limit 50`,
    [actor.id],
  )
  return json(res, 200, { ok: true, requests: rows })
}

async function downloadSigned(req: ApiRequest, res: ServerResponse) {
  const actor = await requireActiveUser(req)
  if (!actor) return json(res, 401, { ok: false, error: "Sign in to download this document." })
  const url = new URL(req.url || "/", "http://localhost")
  const id = String(url.searchParams.get("requestId") || req.query?.requestId || "")
  if (!id) return json(res, 400, { ok: false, error: "Missing signing request." })
  const [row] = await queryAuthoritative<{ document_name: string; status: string; signed_pdf: Buffer | null }>(
    `select document_name, status, signed_pdf from esign_requests where id = $1 and owner_id = $2`,
    [id, actor.id],
  )
  if (!row) return json(res, 404, { ok: false, error: "This signing request was not found." })
  if (row.status !== "completed" || !row.signed_pdf) {
    return json(res, 409, { ok: false, error: "This document is still waiting for signatures." })
  }
  const name = safeFileName(row.document_name).replace(/\.pdf$/i, "") + "-signed.pdf"
  res.statusCode = 200
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`)
  res.setHeader("Cache-Control", "no-store")
  res.end(row.signed_pdf)
}

async function signerSession(req: ApiRequest, res: ServerResponse) {
  if (await rateLimited(req, "esign:token", 120, 600)) {
    return json(res, 429, { ok: false, error: "Too many requests. Try again in a moment." })
  }
  const token = tokenFrom(req)
  if (!token) return json(res, 400, { ok: false, error: "This signing link is incomplete." })
  const row = await loadToken(token)
  if (!row) return json(res, 404, { ok: false, error: "This signing link is invalid or has been replaced." })
  if (row.request_status === "cancelled") {
    return json(res, 410, { ok: false, error: "The sender cancelled this signing request." })
  }
  if (expired(row) && row.request_status === "awaiting") {
    return json(res, 410, { ok: false, error: "This signing link has expired. Ask the sender for a new one." })
  }
  if (row.status === "awaiting") {
    void queryAuthoritative(
      `update esign_signers set status = 'viewed', viewed_at = coalesce(viewed_at, now()) where id = $1 and status = 'awaiting'`,
      [row.id],
    ).catch(() => {})
  }
  return json(res, 200, {
    ok: true,
    documentName: row.document_name,
    pages: row.pages,
    expiresAt: row.expires_at,
    signer: { name: row.name, email: row.email },
    status: row.status,
    completed: row.request_status === "completed" || row.request_status === "finalizing",
    fields: row.placements.filter((placement) => placement.signerId === row.id),
  })
}

async function signerDocument(req: ApiRequest, res: ServerResponse) {
  if (await rateLimited(req, "esign:token", 120, 600)) {
    return json(res, 429, { ok: false, error: "Too many requests. Try again in a moment." })
  }
  const token = tokenFrom(req)
  const row = token ? await loadToken(token) : null
  if (!row) return json(res, 404, { ok: false, error: "This signing link is invalid or has been replaced." })
  if (row.request_status === "cancelled" || (expired(row) && row.request_status === "awaiting")) {
    return json(res, 410, { ok: false, error: "This signing link is no longer active.", expired: true })
  }
  const [request] = await queryAuthoritative<{ pdf_bytes: Buffer }>(`select pdf_bytes from esign_requests where id = $1`, [row.request_id])
  if (!request?.pdf_bytes) return json(res, 404, { ok: false, error: "This document is unavailable." })
  res.statusCode = 200
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Cache-Control", "no-store")
  res.end(request.pdf_bytes)
}

async function submitSignature(req: ApiRequest, res: ServerResponse, body: any) {
  if (await rateLimited(req, "esign:submit", 30, 600)) {
    return json(res, 429, { ok: false, error: "Too many attempts. Try again in a moment." })
  }
  if (body?.consent !== true) {
    return json(res, 400, { ok: false, error: "Confirm that you agree to sign electronically." })
  }
  const token = tokenFrom(req, body)
  const row = token ? await loadToken(token) : null
  if (!row) return json(res, 404, { ok: false, error: "This signing link is invalid or has been replaced." })
  if (row.request_status === "cancelled") return json(res, 410, { ok: false, error: "The sender cancelled this signing request." })
  if (row.request_status !== "awaiting") {
    return json(res, 409, { ok: false, error: "This document has already been completed." })
  }
  if (row.status === "signed") return json(res, 409, { ok: false, error: "You have already signed this document." })
  if (expired(row)) return json(res, 410, { ok: false, error: "This signing link has expired. Ask the sender for a new one." })

  const method = body?.method === "draw" ? "draw" : "type"
  const typedName = String(body?.typedName || "").trim().slice(0, 120)
  const png = method === "draw" ? decodeBase64(body?.signaturePngBase64, MAX_PNG_BYTES) : null
  if (method === "draw" && !png) return json(res, 400, { ok: false, error: "Draw your signature before submitting." })
  if (method === "type" && !typedName) return json(res, 400, { ok: false, error: "Type your name to adopt a signature." })

  const textFields = row.placements.filter((placement) => placement.signerId === row.id && placement.type === "text")
  const textValues: Record<string, string> = {}
  for (const field of textFields) {
    textValues[field.id] = String(body?.textValues?.[field.id] ?? "").slice(0, 500)
  }

  const submission = {
    method,
    typedName,
    signaturePng: png ? Buffer.from(png).toString("base64") : "",
    initials: String(body?.initials || "").trim().toUpperCase().slice(0, 6) || deriveInitials(row.name),
    textValues,
    signedAt: new Date().toISOString(),
  }

  const updated = await queryAuthoritative<{ id: string }>(
    `update esign_signers set status = 'signed', signed_at = now(), submission = $2
      where id = $1 and status <> 'signed' returning id`,
    [row.id, JSON.stringify(submission)],
  )
  if (!updated.length) return json(res, 409, { ok: false, error: "You have already signed this document." })

  const [remaining] = await queryAuthoritative<{ remaining: number }>(
    `select count(*)::int as remaining from esign_signers where request_id = $1 and status <> 'signed'`,
    [row.request_id],
  )
  let complete = false
  if (Number(remaining?.remaining || 0) === 0) {
    complete = await finalizeRequest(row.request_id).catch((error) => {
      console.error("Signing finalize failed", error)
      return false
    })
  }
  return json(res, 200, { ok: true, complete, pendingFinalize: Number(remaining?.remaining || 0) === 0 && !complete })
}

async function cancelRequest(req: ApiRequest, res: ServerResponse, body: any) {
  const actor = await requireActiveUser(req)
  if (!actor) return json(res, 401, { ok: false, error: "Sign in to manage signing requests." })
  const id = String(body?.requestId || "")
  if (!id) return json(res, 400, { ok: false, error: "Missing signing request." })
  const rows = await queryAuthoritative<{ id: string }>(
    `update esign_requests set status = 'cancelled'
      where id = $1 and owner_id = $2 and status = 'awaiting' returning id`,
    [id, actor.id],
  )
  if (!rows.length) return json(res, 404, { ok: false, error: "This request cannot be cancelled now." })
  return json(res, 200, { ok: true })
}

async function retryFinalize(req: ApiRequest, res: ServerResponse, body: any) {
  const actor = await requireActiveUser(req)
  if (!actor) return json(res, 401, { ok: false, error: "Sign in to manage signing requests." })
  const id = String(body?.requestId || "")
  const [owned] = await queryAuthoritative<{ id: string }>(
    `select id from esign_requests where id = $1 and owner_id = $2 and status = 'awaiting'`,
    [id, actor.id],
  )
  if (!owned) return json(res, 404, { ok: false, error: "This request cannot be finalized now." })
  const complete = await finalizeRequest(id).catch((error) => {
    console.error("Signing retry failed", error)
    return false
  })
  return json(res, complete ? 200 : 409, {
    ok: complete,
    error: complete ? undefined : "Not everyone has signed yet, or finalization is already running.",
  })
}

export default async function handler(req: ApiRequest, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  try {
    const url = new URL(req.url || "/", "http://localhost")
    const op = String(url.searchParams.get("op") || req.query?.op || "")

    if (req.method === "GET") {
      if (op === "session") return await signerSession(req, res)
      if (op === "document") return await signerDocument(req, res)
      if (op === "list") return await listRequests(req, res)
      if (op === "download") return await downloadSigned(req, res)
      return json(res, 404, { ok: false, error: "Unknown signing action." })
    }
    if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed" })

    const body = await readBody(req, MAX_BODY_BYTES)
    if (!body) return json(res, 400, { ok: false, error: "Missing request body." })
    const action = String(body.op || op || "")
    if (action === "create") return await createRequest(req, res, body)
    if (action === "submit") return await submitSignature(req, res, body)
    if (action === "cancel") return await cancelRequest(req, res, body)
    if (action === "finalize") return await retryFinalize(req, res, body)
    return json(res, 404, { ok: false, error: "Unknown signing action." })
  } catch (error) {
    if (String((error as Error)?.message || "").includes("Payload too large")) {
      return json(res, 413, { ok: false, error: "The uploaded document is too large. Keep it under 3 MB." })
    }
    console.error("Signing route failed", error)
    return json(res, 500, { ok: false, error: "The signing service is temporarily unavailable. Try again." })
  }
}
