import { authHeaders } from "./sessionService"
import type { SignaturePlacement } from "../shared/signatureEngine"

const ENDPOINT = "/api/db/esign"

async function readJson(res: Response): Promise<any> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || "The signing service could not complete this request.")
  }
  return data
}

export interface SendSigningRequestInput {
  documentName: string
  pdfBase64: string
  signers: { id: string; name: string; email: string }[]
  placements: SignaturePlacement[]
}

export interface SigningLink {
  id: string
  name: string
  email: string
  link: string
  emailed: boolean
}

export async function sendSigningRequest(input: SendSigningRequestInput): Promise<{
  requestId: string
  expiresAt: string
  links: SigningLink[]
}> {
  const res = await fetch(ENDPOINT + "?op=create", {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ ...input, origin: window.location.origin }),
  })
  const data = await readJson(res)
  return { requestId: data.requestId, expiresAt: data.expiresAt, links: data.links || [] }
}

export interface SigningRequestSummary {
  id: string
  document_name: string
  status: "awaiting" | "finalizing" | "completed" | "cancelled"
  created_at: string
  expires_at: string
  completed_at: string | null
  signers: { name: string; email: string; status: "awaiting" | "viewed" | "signed"; signedAt: string | null }[]
}

export async function listSigningRequests(): Promise<SigningRequestSummary[]> {
  const res = await fetch(`${ENDPOINT}?op=list`, { headers: authHeaders() })
  const data = await readJson(res)
  return Array.isArray(data.requests) ? data.requests : []
}

export async function cancelSigningRequest(requestId: string): Promise<void> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ op: "cancel", requestId }),
  })
  await readJson(res)
}

export async function retryFinalizeSigningRequest(requestId: string): Promise<void> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ op: "finalize", requestId }),
  })
  await readJson(res)
}

export async function downloadSignedDocument(requestId: string, documentName: string): Promise<void> {
  const res = await fetch(`${ENDPOINT}?op=download&requestId=${encodeURIComponent(requestId)}`, {
    headers: authHeaders(),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data?.error || "The signed document is not available yet.")
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = documentName.replace(/\.pdf$/i, "") + "-signed.pdf"
  anchor.rel = "noopener"
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export interface SignerSessionState {
  documentName: string
  pages: { width: number; height: number }[]
  expiresAt: string
  signer: { name: string; email: string }
  status: "awaiting" | "viewed" | "signed"
  completed: boolean
  fields: SignaturePlacement[]
}

export async function fetchSignerSession(token: string): Promise<SignerSessionState> {
  const res = await fetch(`${ENDPOINT}?op=session&token=${encodeURIComponent(token)}`)
  return readJson(res)
}

export async function fetchSignerDocument(token: string): Promise<Uint8Array> {
  const res = await fetch(`${ENDPOINT}?op=document&token=${encodeURIComponent(token)}`)
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data?.error || "This document could not be opened.")
  }
  return new Uint8Array(await res.arrayBuffer())
}

export interface SignerSubmissionInput {
  method: "draw" | "type"
  typedName?: string
  signaturePngBase64?: string
  initials: string
  textValues: Record<string, string>
}

export async function submitSignerSignature(
  token: string,
  input: SignerSubmissionInput,
): Promise<{ complete: boolean; pendingFinalize: boolean }> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op: "submit", token, consent: true, ...input }),
  })
  const data = await readJson(res)
  return { complete: Boolean(data.complete), pendingFinalize: Boolean(data.pendingFinalize) }
}
