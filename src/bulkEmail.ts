import {
  fillFileNamePattern,
  mergeParagraphText,
  renderLettersPdf,
  type LetterTemplate,
  type RecipientSheet,
} from "./bulkLetters"
import { authHeaders } from "./sessionService"

/**
 * Sends personalized letters through the serverless mail endpoint. Batches stay
 * under the server's payload cap; each recipient still gets their own PDF.
 */

export const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/

const MAX_BATCH_RECIPIENTS = 10
const MAX_BATCH_BASE64 = 3_000_000

export interface LetterEmailOptions {
  subject: string
  replyTo?: string
  senderName?: string
  dryRun?: boolean
  pageSize: "a4" | "letter"
  useLetterhead: boolean
  fileNamePattern: string
}

export interface LetterEmailInput {
  sheet: RecipientSheet
  template: LetterTemplate
  mapping: Record<string, string>
  rowIndexes: number[]
  emailColumn: string
  options: LetterEmailOptions
}

export type LetterEmailStatus = "sent" | "failed" | "dry-run" | "skipped"

export interface LetterEmailResult {
  email: string
  name: string
  status: LetterEmailStatus
  error?: string
}

export interface LetterEmailSummary {
  results: LetterEmailResult[]
  configured: boolean
  dryRun: boolean
  sent: number
  failed: number
  skipped: number
}

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim())
}

/** Picks the column most likely to hold addresses: by header name first, then by sample values. */
export function detectEmailColumn(
  sheet: Pick<RecipientSheet, "headers" | "rows">,
): string | null {
  const byName = sheet.headers.find((header) => /e-?mail|e-mail address/i.test(header))
  if (byName) return byName
  const sample = sheet.rows.slice(0, 12)
  for (const header of sheet.headers) {
    const values = sample.map((row) => (row[header] || "").trim()).filter(Boolean)
    if (values.length >= 2 && values.every((value) => isValidEmail(value))) return header
  }
  return null
}

export function countReachable(
  sheet: RecipientSheet,
  rowIndexes: number[],
  emailColumn: string,
): { reachable: number; missing: number } {
  let reachable = 0
  let missing = 0
  for (const index of rowIndexes) {
    const value = (sheet.rows[index]?.[emailColumn] || "").trim()
    if (isValidEmail(value)) reachable += 1
    else missing += 1
  }
  return { reachable, missing }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunk = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk))
  }
  return btoa(binary)
}

function rowLabel(values: Record<string, string>, firstHeader: string, index: number): string {
  return values[firstHeader]?.trim() || `Recipient ${index + 1}`
}

interface PendingRecipient {
  email: string
  name: string
  fileName: string
  pdfBase64: string
}

async function postBatch(
  recipients: PendingRecipient[],
  input: LetterEmailInput,
  dryRun: boolean,
): Promise<{
  results: Array<{ email: string; status: "sent" | "failed" | "dry-run"; error?: string }>
  configured: boolean
  dryRun: boolean
}> {
  const response = await fetch("/api/db/letters", {
    method: "POST",
    credentials: "same-origin",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      subject: input.options.subject.trim(),
      replyTo: input.options.replyTo?.trim() || undefined,
      senderName: input.options.senderName?.trim() || undefined,
      dryRun,
      recipients: recipients.map((recipient) => ({
        email: recipient.email,
        fileName: recipient.fileName,
        pdfBase64: recipient.pdfBase64,
      })),
    }),
  })
  let payload: any = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok || !payload?.ok) {
    const message = payload?.error || `The mail service returned ${response.status}`
    throw new Error(String(message).slice(0, 200))
  }
  return {
    results: Array.isArray(payload.results) ? payload.results : [],
    configured: payload.configured !== false,
    dryRun: payload.dryRun === true,
  }
}

export async function sendLettersByEmail(
  input: LetterEmailInput,
  onProgress?: (done: number, total: number) => void,
): Promise<LetterEmailSummary> {
  const { sheet, template, mapping, rowIndexes, emailColumn } = input
  const total = rowIndexes.length
  const results = new Array<LetterEmailResult | null>(total).fill(null)
  let done = 0
  let configured = true
  let dryRun = input.options.dryRun === true

  const queue: Array<{ slot: number; email: string; name: string; values: Record<string, string> }> = []
  rowIndexes.forEach((rowIndex, slot) => {
    const values = sheet.rows[rowIndex] || {}
    const email = (values[emailColumn] || "").trim()
    const name = rowLabel(values, sheet.headers[0], rowIndex)
    if (!isValidEmail(email)) {
      results[slot] = { email, name, status: "skipped", error: "No valid email address" }
      done += 1
      return
    }
    queue.push({ slot, email, name, values })
  })
  onProgress?.(done, total)

  let batch: Array<{ slot: number; recipient: PendingRecipient }> = []
  let batchBytes = 0

  const flush = async () => {
    if (batch.length === 0) return
    const current = batch
    batch = []
    batchBytes = 0
    const response = await postBatch(
      current.map((entry) => entry.recipient),
      input,
      dryRun,
    )
    configured = response.configured
    dryRun = response.dryRun
    current.forEach((entry, index) => {
      const match = response.results[index]
      results[entry.slot] = {
        email: entry.recipient.email,
        name: entry.recipient.name,
        status:
          match?.status === "sent" || match?.status === "dry-run" ? match.status : "failed",
        error: match?.error,
      }
    })
    done += current.length
    onProgress?.(done, total)
  }

  for (const entry of queue) {
    const paragraphs = template.paragraphs.map((paragraph) =>
      mergeParagraphText(paragraph, mapping, entry.values),
    )
    const pdfBytes = await renderLettersPdf([paragraphs], {
      pageSize: input.options.pageSize,
      letterhead: input.options.useLetterhead ? template.images[0] ?? null : null,
    })
    const pdfBase64 = bytesToBase64(pdfBytes)
    if (pdfBase64.length > MAX_BATCH_BASE64) {
      results[entry.slot] = {
        email: entry.email,
        name: entry.name,
        status: "failed",
        error: "Letter is too large to attach",
      }
      done += 1
      onProgress?.(done, total)
      continue
    }
    batch.push({
      slot: entry.slot,
      recipient: {
        email: entry.email,
        name: entry.name,
        fileName: `${fillFileNamePattern(input.options.fileNamePattern, mapping, entry.values)}.pdf`,
        pdfBase64,
      },
    })
    batchBytes += pdfBase64.length
    if (batch.length >= MAX_BATCH_RECIPIENTS || batchBytes >= MAX_BATCH_BASE64) {
      await flush()
    }
  }
  await flush()

  const finished = results.map(
    (result, slot) =>
      result ?? {
        email: "",
        name: `Recipient ${slot + 1}`,
        status: "failed" as const,
        error: "Not attempted",
      },
  )
  return {
    results: finished,
    configured,
    dryRun,
    sent: finished.filter((result) => result.status === "sent").length,
    failed: finished.filter((result) => result.status === "failed").length,
    skipped: finished.filter((result) => result.status === "skipped").length,
  }
}
