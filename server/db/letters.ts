import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, queryAuthoritative, readBody } from "../_lib/db.ts"
import { requireAdmin } from "../_lib/auth.ts"
import {
  resolveMailConfig,
  saveMailConfig,
  sendBulkLetterEmail,
  validateResendCredentials,
} from "../_lib/mail.ts"

const MAX_BODY_BYTES = 4 * 1024 * 1024
const MAX_RECIPIENTS = 25
const MAX_PDF_BASE64 = 2_600_000
const SEND_CONCURRENCY = 3

// Same shape the client validates against; kept permissive enough for staff inboxes
// (dots, plus tags, subdomains) but strict about quotes and separators.
const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/
const FILE_NAME_PATTERN = /^[^\\/:*?"<>|\u0000-\u001F]{1,120}\.pdf$/
const PDF_BASE64_PREFIX = "JVBERi0"

interface RecipientResult {
  email: string
  status: "sent" | "failed" | "dry-run"
  error?: string
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : ""
}

function base64LooksLikePdf(value: string): boolean {
  return value.startsWith(PDF_BASE64_PREFIX)
}

async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor]
      cursor += 1
      await worker(item)
    }
  })
  await Promise.all(runners)
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})

  const admin = await requireAdmin(req)
  if (!admin) {
    return json(res, 403, { ok: false, error: "Administrator sign-in required to email letters." })
  }

  if (req.method === "GET") {
    const config = await resolveMailConfig()
    return json(res, 200, {
      ok: true,
      configured: Boolean(config),
      fromEmail: config?.fromEmail ?? "",
      source: config?.source ?? null,
    })
  }

  if (req.method === "PUT") {
    // Saving sender credentials is operator-only, same as the API key vault.
    if (admin.role !== "admin") {
      return json(res, 403, { ok: false, error: "Root administrator access is required to change mail settings." })
    }

    let body: any
    try {
      body = await readBody(req, 16 * 1024)
    } catch {
      return json(res, 400, { ok: false, error: "Could not read the mail settings." })
    }

    const fromEmail = text(body?.fromEmail, 190).toLowerCase()
    if (!EMAIL_PATTERN.test(fromEmail)) {
      return json(res, 400, { ok: false, error: "Enter the sender address letters should come from." })
    }

    // Masked or blank key both mean "keep the stored one".
    const submittedKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : ""
    const apiKey = submittedKey.includes("••••") ? "" : submittedKey
    const enabled = body?.enabled !== false

    let testDomain = false
    if (enabled) {
      const current = await resolveMailConfig(true)
      const effectiveKey = apiKey || current?.apiKey || ""
      if (!effectiveKey) {
        return json(res, 400, { ok: false, error: "Paste your Resend API key to turn on email delivery." })
      }
      const check = await validateResendCredentials(effectiveKey, fromEmail)
      if (!check.ok) {
        return json(res, 400, {
          ok: false,
          error: check.error,
          verifiedDomains: check.verifiedDomains,
        })
      }
      testDomain = check.testDomain
    }

    let saved: Awaited<ReturnType<typeof saveMailConfig>> = null
    try {
      saved = await saveMailConfig({ apiKey: apiKey || undefined, fromEmail, enabled })
    } catch (error: any) {
      return json(res, 400, {
        ok: false,
        error: String(error?.message || "Could not save mail settings.").slice(0, 160),
      })
    }

    try {
      await queryAuthoritative(
        `insert into audit_log (actor_user_id, action, target, metadata) values ($1, $2, $3, $4)`,
        [
          admin.id,
          "mail.config",
          fromEmail,
          JSON.stringify({ enabled, keyChanged: Boolean(apiKey), testDomain }),
        ],
      )
    } catch {
      /* Auditing must not undo a saved configuration. */
    }

    return json(res, 200, {
      ok: true,
      configured: Boolean(saved),
      fromEmail: saved?.fromEmail ?? fromEmail,
      source: saved?.source ?? null,
      testDomain,
    })
  }

  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed" })

  // Sending real mail from the verified domain is a full-administrator action;
  // staff accounts can read delivery settings but cannot initiate a send.
  if (admin.role !== "admin") {
    return json(res, 403, { ok: false, error: "Full administrator access is required to send letters." })
  }

  let body: any
  try {
    body = await readBody(req, MAX_BODY_BYTES)
  } catch {
    return json(res, 413, { ok: false, error: "That batch of letters is too large. Send fewer at a time." })
  }

  const subject = text(body?.subject, 150)
  if (!subject) return json(res, 400, { ok: false, error: "Add a subject line for the email." })

  const replyTo = text(body?.replyTo, 190)
  if (replyTo && !EMAIL_PATTERN.test(replyTo)) {
    return json(res, 400, { ok: false, error: "The reply-to address is not a valid email." })
  }

  const senderName = text(body?.senderName, 80)
  const requestedDryRun = body?.dryRun === true
  const configured = Boolean(await resolveMailConfig())
  const dryRun = requestedDryRun || !configured

  const recipients: any[] = Array.isArray(body?.recipients) ? body.recipients.slice(0, MAX_RECIPIENTS) : []
  if (recipients.length === 0) {
    return json(res, 400, { ok: false, error: "There are no recipients in this batch." })
  }

  const prepared = recipients.map((recipient) => {
    const email = text(recipient?.email, 190)
    const fileName = text(recipient?.fileName, 120)
    const pdfBase64 = typeof recipient?.pdfBase64 === "string" ? recipient.pdfBase64 : ""

    if (!EMAIL_PATTERN.test(email)) {
      return { email, fileName, pdfBase64, error: "Invalid email address" }
    }
    if (!FILE_NAME_PATTERN.test(fileName)) {
      return { email, fileName, pdfBase64, error: "Invalid attachment name" }
    }
    if (!pdfBase64 || pdfBase64.length > MAX_PDF_BASE64 || !base64LooksLikePdf(pdfBase64)) {
      return { email, fileName, pdfBase64, error: "Letter attachment is missing or malformed" }
    }
    return { email, fileName, pdfBase64, error: null }
  })

  const results: RecipientResult[] = prepared.map((item) =>
    item.error
      ? { email: item.email, status: "failed", error: item.error }
      : { email: item.email, status: dryRun ? "dry-run" : "failed", error: dryRun ? undefined : "Not attempted" },
  )

  const sendable: Array<{ item: (typeof prepared)[number]; index: number }> = prepared
    .map((item, index): { item: (typeof prepared)[number]; index: number } => ({ item, index }))
    .filter(({ item }) => !item.error)

  if (!dryRun) {
    await runPool(sendable, SEND_CONCURRENCY, async ({ item, index }) => {
      try {
        await sendBulkLetterEmail({
          to: item.email,
          subject,
          replyTo: replyTo || undefined,
          senderName: senderName || undefined,
          fileName: item.fileName,
          pdfBase64: item.pdfBase64,
        })
        results[index] = { email: item.email, status: "sent" }
      } catch (error: any) {
        results[index] = {
          email: item.email,
          status: "failed",
          error: String(error?.message || "The mail service could not deliver this letter").slice(0, 160),
        }
      }
    })
  }

  const sent = results.filter((result) => result.status === "sent").length
  const failed = results.filter((result) => result.status === "failed").length
  try {
    await queryAuthoritative(
      `insert into audit_log (actor_user_id, action, target, metadata) values ($1, $2, $3, $4)`,
      [
        admin.id,
        "bulk_letters.send",
        `${sent}/${results.length} letters`,
        JSON.stringify({ subject, dryRun, configured, failed }),
      ],
    )
  } catch {
    /* Auditing must not block delivery. */
  }

  return json(res, 200, { ok: true, configured, dryRun, results })
}
