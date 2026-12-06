import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib"

export type SignatureFieldType = "signature" | "initials" | "date" | "text"
export type SignatureMethod = "draw" | "type"

export interface SignerRecord {
  id: string
  name: string
  email: string
}

export interface SignaturePlacement {
  id: string
  signerId: string
  pageIndex: number
  type: SignatureFieldType
  /** Fraction of page width (0–1) of the field's left edge. */
  xPct: number
  /** Fraction of page height (0–1) of the field's top edge. */
  yPct: number
  /** Fraction of page width (0–1) when the signer resized the field; defaults to the type's size. */
  widthPct?: number
  /** Fraction of page height (0–1) when the signer resized the field; defaults to the type's size. */
  heightPct?: number
  /** Set to false to omit the printed "Signed by … · date" line under a signature. */
  showCaption?: boolean
}

export interface SignerSubmission {
  signerId: string
  name: string
  email: string
  method: SignatureMethod
  signedAt: string
  signaturePng?: Uint8Array
  initials: string
  textValues: Record<string, string>
}

export interface AuditEvent {
  seq: number
  signerId: string
  name: string
  email: string
  method: SignatureMethod
  signedAt: string
  fields: string[]
  prevHash: string
  hash: string
}

export interface ApplySignaturesInput {
  pdfBytes: Uint8Array
  documentName: string
  originalHash: string
  pages: { width: number; height: number }[]
  placements: SignaturePlacement[]
  submissions: SignerSubmission[]
  /** Where signatures were captured; changes the audit page provenance line. */
  collectedVia?: "device" | "link"
}

export interface ApplySignaturesResult {
  bytes: Uint8Array
  signedHash: string
  finalHash: string
  events: AuditEvent[]
}

export const FIELD_SIZES: Record<SignatureFieldType, { width: number; height: number }> = {
  signature: { width: 190, height: 56 },
  initials: { width: 76, height: 30 },
  date: { width: 110, height: 24 },
  text: { width: 180, height: 26 },
}

export const GENESIS_HASH = "0".repeat(64)
export const MAX_PDF_PAGES = 40

export async function readPdfPageSizes(
  bytes: Uint8Array,
): Promise<{ width: number; height: number }[]> {
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true })
  return pdf.getPages().map((page) => page.getSize())
}

export function deriveInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return ""
  const first = parts[0]?.[0] ?? ""
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : ""
  return (first + last).toUpperCase()
}

/** WinAnsi-safe text for pdf-lib standard fonts. */
export function toPdfText(value: string): string {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?")
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error("This browser cannot compute document hashes.")
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data
  const digest = await subtle.digest("SHA-256", bytes as unknown as BufferSource)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
}

export function eventCanonical(event: Omit<AuditEvent, "prevHash" | "hash">): string {
  return JSON.stringify([
    event.seq,
    event.signerId,
    event.name,
    event.email,
    event.method,
    event.signedAt,
    event.fields,
  ])
}

export async function chainAuditEvents(
  records: Omit<AuditEvent, "prevHash" | "hash">[],
): Promise<AuditEvent[]> {
  let prevHash = GENESIS_HASH
  const events: AuditEvent[] = []
  for (const record of records) {
    const hash = await sha256Hex(`${prevHash}:${eventCanonical(record)}`)
    events.push({ ...record, prevHash, hash })
    prevHash = hash
  }
  return events
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export const MIN_FIELD_WIDTH = 30
export const MIN_FIELD_HEIGHT = 14

export interface FieldBox {
  /** Left edge in PDF points. */
  x: number
  /** Bottom edge in PDF points. */
  y: number
  /** Top edge in PDF points. */
  top: number
  width: number
  height: number
}

/** Resolves a placement (including a signer-chosen size) to a box that stays inside the page. */
export function resolveFieldBox(placement: SignaturePlacement, pageWidth: number, pageHeight: number): FieldBox {
  const fallback = FIELD_SIZES[placement.type]
  const maxWidth = Math.max(2, pageWidth - 8)
  const maxHeight = Math.max(2, pageHeight - 8)
  const width = clamp(
    placement.widthPct ? placement.widthPct * pageWidth : fallback.width,
    Math.min(MIN_FIELD_WIDTH, maxWidth),
    maxWidth,
  )
  const height = clamp(
    placement.heightPct ? placement.heightPct * pageHeight : fallback.height,
    Math.min(MIN_FIELD_HEIGHT, maxHeight),
    maxHeight,
  )
  const top = clamp(placement.yPct * pageHeight, 2, Math.max(2, pageHeight - height - 2))
  const x = clamp(placement.xPct * pageWidth, 2, Math.max(2, pageWidth - width - 2))
  return { x, y: pageHeight - top - height, top, width, height }
}

export type NudgeAction = "left" | "right" | "up" | "down"

/**
 * Keyboard nudging for a selected field. Without `resize` the field moves; with `resize`
 * the matching edge grows or shrinks. Both respect the page edges and minimum sizes.
 */
export function nudgePlacement(
  placement: SignaturePlacement,
  action: NudgeAction,
  pageWidth: number,
  pageHeight: number,
  stepPct: number,
  resize = false,
): SignaturePlacement {
  const fallback = FIELD_SIZES[placement.type]
  const widthPct = placement.widthPct ?? fallback.width / pageWidth
  const heightPct = placement.heightPct ?? fallback.height / pageHeight
  if (resize) {
    const minWidth = Math.min(1, MIN_FIELD_WIDTH / pageWidth)
    const minHeight = Math.min(1, MIN_FIELD_HEIGHT / pageHeight)
    const maxWidth = Math.max(minWidth, 1 - placement.xPct)
    const maxHeight = Math.max(minHeight, 1 - placement.yPct)
    return {
      ...placement,
      widthPct:
        action === "right"
          ? clamp(widthPct + stepPct, minWidth, maxWidth)
          : action === "left"
            ? clamp(widthPct - stepPct, minWidth, maxWidth)
            : widthPct,
      heightPct:
        action === "down"
          ? clamp(heightPct + stepPct, minHeight, maxHeight)
          : action === "up"
            ? clamp(heightPct - stepPct, minHeight, maxHeight)
            : heightPct,
    }
  }
  const xPct = action === "left" ? placement.xPct - stepPct : action === "right" ? placement.xPct + stepPct : placement.xPct
  const yPct = action === "up" ? placement.yPct - stepPct : action === "down" ? placement.yPct + stepPct : placement.yPct
  return {
    ...placement,
    xPct: clamp(xPct, 0, Math.max(0, 1 - widthPct)),
    yPct: clamp(yPct, 0, Math.max(0, 1 - heightPct)),
  }
}

function wrapText(text: string, font: any, size: number, maxWidth: number): string[] {
  const lines: string[] = []
  for (const rawLine of text.split("\n")) {
    let current = ""
    for (const word of rawLine.split(/\s+/)) {
      if (!word) continue
      const candidate = current ? `${current} ${word}` : word
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate
        continue
      }
      if (current) lines.push(current)
      let rest = word
      while (font.widthOfTextAtSize(rest, size) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut -= 1
        lines.push(rest.slice(0, cut))
        rest = rest.slice(cut)
      }
      current = rest
    }
    lines.push(current)
  }
  return lines.length ? lines : [""]
}

function fitText(value: string, font: any, size: number, maxWidth: number): { text: string; size: number } {
  const text = toPdfText(value)
  if (!text) return { text: "", size }
  let fontSize = size
  while (fontSize > 5 && font.widthOfTextAtSize(text, fontSize) > maxWidth) fontSize -= 0.5
  let fitted = text
  while (fitted.length > 1 && font.widthOfTextAtSize(fitted, fontSize) > maxWidth) {
    fitted = `${fitted.slice(0, -2)}…`
  }
  return { text: fitted, size: fontSize }
}

interface AuditWriter {
  write(text: string, options?: { size?: number; font?: any; color?: any; gap?: number }): void
  rule(): void
}

function createAuditWriter(pdf: PDFDocument, size: { width: number; height: number }, regular: any, bold: any, mono: any): AuditWriter {
  const margin = 48
  const maxWidth = size.width - margin * 2
  let page: PDFPage = pdf.addPage([size.width, size.height])
  let cursor = size.height - margin
  const ensure = (needed: number) => {
    if (cursor - needed >= margin) return
    page = pdf.addPage([size.width, size.height])
    cursor = size.height - margin
  }
  return {
    write(text, options = {}) {
      const fontSize = options.size ?? 9.5
      const font = options.font ?? regular
      const lineGap = 2.6
      for (const line of wrapText(text, font, fontSize, maxWidth)) {
        ensure(fontSize + lineGap)
        cursor -= fontSize + lineGap
        if (line) page.drawText(line, { x: margin, y: cursor, size: fontSize, font, color: options.color ?? rgb(0.16, 0.2, 0.24) })
      }
      cursor -= options.gap ?? 5
    },
    rule() {
      ensure(10)
      cursor -= 10
      page.drawRectangle({ x: margin, y: cursor, width: maxWidth, height: 0.6, color: rgb(0.82, 0.85, 0.88) })
      cursor -= 6
    },
  }
}

export async function applySignatures(input: ApplySignaturesInput): Promise<ApplySignaturesResult> {
  if (!input.submissions.length) throw new Error("Add at least one signature before finalizing.")
  if (!input.placements.length) throw new Error("Place at least one signature field before finalizing.")

  const pdf = await PDFDocument.load(input.pdfBytes, { ignoreEncryption: true })
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique)
  const mono = await pdf.embedFont(StandardFonts.Courier)

  const pageCount = pdf.getPageCount()
  for (const placement of input.placements) {
    if (placement.pageIndex < 0 || placement.pageIndex >= pageCount) {
      throw new Error("A signature field points to a page that does not exist.")
    }
  }

  const events: AuditEvent[] = []
  let prevHash = GENESIS_HASH

  for (const [index, submission] of input.submissions.entries()) {
    const ownFields = input.placements.filter((placement) => placement.signerId === submission.signerId)
    const signatureImage = submission.signaturePng ? await pdf.embedPng(submission.signaturePng) : null
    const signedDate = submission.signedAt.slice(0, 10)

    for (const placement of ownFields) {
      const page = pdf.getPage(placement.pageIndex)
      const { width, height } = page.getSize()
      const box = resolveFieldBox(placement, width, height)
      const { x, y, width: fieldWidth, height: fieldHeight } = box
      page.drawRectangle({ x, y, width: fieldWidth, height: fieldHeight, borderColor: rgb(0.78, 0.82, 0.86), borderWidth: 0.6 })

      if (placement.type === "signature") {
        if (signatureImage) {
          page.drawImage(signatureImage, { x: x + 2, y: y + 2, width: fieldWidth - 4, height: fieldHeight - 4 })
        } else {
          const fitted = fitText(submission.name, italic, 15, fieldWidth - 8)
          page.drawText(fitted.text, { x: x + 4, y: y + fieldHeight / 2 - fitted.size / 2, size: fitted.size, font: italic, color: rgb(0.1, 0.14, 0.2) })
        }
        if (placement.showCaption !== false && y - 8 >= 2) {
          const label = submission.name ? `Signed by ${submission.name} · ${signedDate}` : `Signed ${signedDate}`
          const caption = fitText(label, regular, 6.5, fieldWidth)
          page.drawText(caption.text, { x, y: y - 8, size: caption.size, font: regular, color: rgb(0.38, 0.44, 0.5) })
        }
      } else if (placement.type === "initials") {
        const fitted = fitText(submission.initials, bold, 13, fieldWidth - 8)
        page.drawText(fitted.text, { x: x + 4, y: y + fieldHeight / 2 - fitted.size / 2, size: fitted.size, font: bold, color: rgb(0.1, 0.14, 0.2) })
      } else if (placement.type === "date") {
        const fitted = fitText(signedDate, regular, 10, fieldWidth - 8)
        page.drawText(fitted.text, { x: x + 4, y: y + fieldHeight / 2 - fitted.size / 2, size: fitted.size, font: regular, color: rgb(0.1, 0.14, 0.2) })
      } else {
        const value = submission.textValues[placement.id] ?? ""
        const fitted = fitText(value, regular, 10, fieldWidth - 8)
        page.drawText(fitted.text, { x: x + 4, y: y + fieldHeight / 2 - fitted.size / 2, size: fitted.size, font: regular, color: rgb(0.1, 0.14, 0.2) })
      }
    }

    const fields = ownFields.map((placement) => `p.${placement.pageIndex + 1} ${placement.type}`)
    const seq = index + 1
    const canonical = eventCanonical({
      seq,
      signerId: submission.signerId,
      name: submission.name,
      email: submission.email,
      method: submission.method,
      signedAt: submission.signedAt,
      fields,
    })
    const hash = await sha256Hex(`${prevHash}:${canonical}`)
    events.push({
      seq,
      signerId: submission.signerId,
      name: submission.name,
      email: submission.email,
      method: submission.method,
      signedAt: submission.signedAt,
      fields,
      prevHash,
      hash,
    })
    prevHash = hash
  }

  const signedBytes = await pdf.save()
  const signedHash = await sha256Hex(signedBytes)

  const lastSize = pageCount > 0 ? pdf.getPage(pageCount - 1).getSize() : { width: 595.28, height: 841.89 }
  const auditSize = { width: Math.max(420, lastSize.width), height: Math.max(560, lastSize.height) }
  const writer = createAuditWriter(pdf, auditSize, regular, bold, mono)
  const muted = rgb(0.42, 0.47, 0.53)

  writer.write("Electronic Signature Audit Trail", { size: 17, font: bold, gap: 3 })
  writer.write(`Document: ${input.documentName}`, { size: 10 })
  writer.write(`Signed pages: ${pageCount} · Audit page appended · Generated ${new Date().toISOString()}`, { size: 8.5, color: muted, gap: 4 })
  writer.rule()
  writer.write(`Original document SHA-256: ${input.originalHash}`, { size: 8, font: mono })
  writer.write(`Signed document SHA-256 (before this page): ${signedHash}`, { size: 8, font: mono, gap: 8 })
  writer.write("Hash chain: each record hash is SHA-256(previous record hash + canonical signer record). Any later change breaks the chain.", { size: 8.5, color: muted, gap: 8 })

  events.forEach((event) => {
    writer.write(`${event.seq}. ${event.name || event.email || "Signer"}${event.name && event.email ? ` <${event.email}>` : ""}`, { size: 10.5, font: bold, gap: 1 })
    writer.write(`${event.method === "draw" ? "Drawn" : "Typed"} signature · signed ${event.signedAt} UTC · fields: ${event.fields.join(", ") || "none"}`, { size: 8.5, gap: 2 })
    writer.write(`Record hash: ${event.hash}`, { size: 7.5, font: mono, gap: 9 })
  })

  writer.rule()
  writer.write("Consent and intent", { size: 10, font: bold, gap: 2 })
  writer.write(
    input.collectedVia === "link"
      ? "Each signer confirmed that they reviewed the document, agreed to sign it electronically, and adopted the signature shown in this file. Each signature was collected through that signer's private signing link."
      : "Each signer confirmed that they reviewed the document, agreed to sign it electronically, and adopted the signature shown in this file. This record was produced on the signer's own device and downloaded without a server round-trip.",
    { size: 8.5, gap: 6 },
  )
  writer.write("This is a locally produced electronic signature record. It is not a certificate-authority-qualified digital signature (PAdES/eIDAS QES). For contracts that require a qualified signature, use a certified signing service.", { size: 8, color: muted })

  const finalBytes = await pdf.save()
  const finalHash = await sha256Hex(finalBytes)
  return { bytes: finalBytes, signedHash, finalHash, events }
}
