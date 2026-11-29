/**
 * Browser-side processing for the everyday-use tools. Heavy libraries are
 * imported on demand so the page chunk stays small.
 */

import { extractTextWithPdfJs } from "./pdfEngine"
import { bytesToHex } from "./everydayUtils"

async function loadImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file)
    } catch {
      // Fall through to the <img> path for formats the decoder rejects.
    }
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(`Could not read ${file.name}.`))
    }
    image.src = url
  })
}

function imageSize(image: ImageBitmap | HTMLImageElement): {
  width: number
  height: number
} {
  return {
    width: image.width || (image as HTMLImageElement).naturalWidth,
    height: image.height || (image as HTMLImageElement).naturalHeight,
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Could not encode the image.")),
      type,
      quality,
    )
  })
}

/** Draws an image onto a canvas, downscaling so its longest edge is maxEdge. */
export async function rasterizeImage(
  file: File,
  options: { maxEdge: number; type: string; quality: number },
): Promise<Blob> {
  const image = await loadImage(file)
  const { width, height } = imageSize(image)
  if (!width || !height) throw new Error(`${file.name} has no readable pixels.`)
  const scale = Math.min(1, options.maxEdge / Math.max(width, height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Canvas is unavailable in this browser.")
  if (options.type === "image/jpeg") {
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.imageSmoothingQuality = "high"
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvasToBlob(canvas, options.type, options.quality)
}

export interface CompressedImage {
  name: string
  before: number
  after: number
  blob: Blob
}

export async function compressImages(
  files: File[],
  options: {
    maxEdge: number
    quality: number
    format: "jpeg" | "webp"
  },
): Promise<CompressedImage[]> {
  const type = options.format === "webp" ? "image/webp" : "image/jpeg"
  const extension = options.format === "webp" ? "webp" : "jpg"
  const results: CompressedImage[] = []
  for (const file of files) {
    const blob = await rasterizeImage(file, {
      maxEdge: options.maxEdge,
      type,
      quality: options.quality,
    })
    const base = file.name.replace(/\.[^.]+$/, "")
    results.push({
      name: `${base}.${extension}`,
      before: file.size,
      after: blob.size,
      blob,
    })
  }
  return results
}

export async function imagesToPdf(
  files: File[],
  options: { maxEdge?: number } = {},
): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib")
  const doc = await PDFDocument.create()
  const maxEdge = options.maxEdge ?? 2200
  for (const file of files) {
    const jpeg = await rasterizeImage(file, {
      maxEdge,
      type: "image/jpeg",
      quality: 0.92,
    })
    const bytes = new Uint8Array(await jpeg.arrayBuffer())
    const embedded = await doc.embedJpg(bytes)
    const landscape = embedded.width > embedded.height
    const pageWidth = landscape ? 841.89 : 595.28
    const pageHeight = landscape ? 595.28 : 841.89
    const margin = 18
    const scale = Math.min(
      (pageWidth - margin * 2) / embedded.width,
      (pageHeight - margin * 2) / embedded.height,
    )
    const drawWidth = embedded.width * scale
    const drawHeight = embedded.height * scale
    const page = doc.addPage([pageWidth, pageHeight])
    page.drawImage(embedded, {
      x: (pageWidth - drawWidth) / 2,
      y: (pageHeight - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
    })
  }
  const pdfBytes = await doc.save()
  return new Blob([pdfBytes as BlobPart], { type: "application/pdf" })
}

export interface InvoiceItem {
  description: string
  quantity: number
  rate: number
}

export interface InvoiceData {
  from: string
  to: string
  invoiceNumber: string
  date: string
  currency: string
  items: InvoiceItem[]
  taxRate: number
  notes: string
}

function wrapLines(
  text: string,
  font: { widthOfTextAtSize: (text: string, size: number) => number },
  size: number,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ""
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(next, size) <= maxWidth || !current) {
      current = next
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines.length ? lines : [""]
}

export async function buildInvoicePdf(data: InvoiceData): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib")
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const pageWidth = 595.28
  const pageHeight = 841.89
  const margin = 48
  const ink = rgb(0.07, 0.09, 0.15)
  const muted = rgb(0.42, 0.45, 0.52)

  let page = doc.addPage([pageWidth, pageHeight])
  let y = pageHeight - margin

  const money = (value: number) =>
    `${data.currency} ${value.toFixed(2)}`

  const text = (
    value: string,
    x: number,
    top: number,
    size: number,
    font = regular,
    color = ink,
  ) => {
    page.drawText(value, { x, y: top - size, size, font, color })
  }

  text(data.from || "Your business", margin, y, 16, bold)
  y -= 26
  const fromLines = wrapLines(data.from, regular, 9, 230)
  for (const line of fromLines) {
    text(line, margin, y, 9, regular, muted)
    y -= 12
  }

  text("INVOICE", pageWidth - margin - bold.widthOfTextAtSize("INVOICE", 22), pageHeight - margin, 22, bold)
  text(`#${data.invoiceNumber || "0001"}`, pageWidth - margin - regular.widthOfTextAtSize(`#${data.invoiceNumber || "0001"}`, 10), pageHeight - margin - 20, 10, regular, muted)
  text(data.date, pageWidth - margin - regular.widthOfTextAtSize(data.date, 10), pageHeight - margin - 34, 10, regular, muted)

  y = Math.min(y, pageHeight - margin - 90) - 10
  text("BILL TO", margin, y, 8, bold, muted)
  y -= 16
  for (const line of wrapLines(data.to || "Client", regular, 10, 260)) {
    text(line, margin, y, 10)
    y -= 13
  }

  y -= 18
  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 0.75,
    color: rgb(0.82, 0.84, 0.88),
  })
  y -= 18

  const colDescription = margin
  const colQuantity = margin + 300
  const colRate = margin + 360
  const colAmount = pageWidth - margin

  const drawTableHead = () => {
    text("DESCRIPTION", colDescription, y, 8, bold, muted)
    text("QTY", colQuantity, y, 8, bold, muted)
    text("RATE", colRate, y, 8, bold, muted)
    const label = "AMOUNT"
    text(label, colAmount - bold.widthOfTextAtSize(label, 8), y, 8, bold, muted)
    y -= 6
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.75,
      color: rgb(0.82, 0.84, 0.88),
    })
    y -= 16
  }

  drawTableHead()

  let subtotal = 0
  const items = data.items.filter((item) => item.description.trim())
  for (const item of items) {
    const quantity = Number.isFinite(item.quantity) ? item.quantity : 0
    const rate = Number.isFinite(item.rate) ? item.rate : 0
    const amount = quantity * rate
    subtotal += amount
    const descriptionLines = wrapLines(item.description, regular, 10, 280)
    const rowHeight = Math.max(18, descriptionLines.length * 12 + 6)
    if (y - rowHeight < 130) {
      page = doc.addPage([pageWidth, pageHeight])
      y = pageHeight - margin
      drawTableHead()
    }
    text(descriptionLines[0], colDescription, y, 10)
    descriptionLines.slice(1).forEach((line, index) => {
      text(line, colDescription, y - 12 * (index + 1), 10, regular, muted)
    })
    text(String(quantity), colQuantity, y, 10)
    text(money(rate), colRate, y, 10)
    const amountLabel = money(amount)
    text(amountLabel, colAmount - regular.widthOfTextAtSize(amountLabel, 10), y, 10)
    y -= rowHeight
  }

  const tax = subtotal * (Number.isFinite(data.taxRate) ? data.taxRate : 0) / 100
  const total = subtotal + tax

  if (y < 120) {
    page = doc.addPage([pageWidth, pageHeight])
    y = pageHeight - margin
  }

  y -= 10
  page.drawLine({
    start: { x: margin + 300, y },
    end: { x: pageWidth - margin, y },
    thickness: 0.75,
    color: rgb(0.82, 0.84, 0.88),
  })
  y -= 18
  const totalRows: Array<[string, string, boolean]> = [
    ["Subtotal", money(subtotal), false],
    [`Tax (${Number.isFinite(data.taxRate) ? data.taxRate : 0}%)`, money(tax), false],
    ["Total", money(total), true],
  ]
  for (const [label, value, strong] of totalRows) {
    const font = strong ? bold : regular
    const size = strong ? 12 : 10
    text(label, margin + 300, y, size, font, strong ? ink : muted)
    text(value, colAmount - font.widthOfTextAtSize(value, size), y, size, font)
    y -= strong ? 22 : 16
  }

  if (data.notes.trim()) {
    y -= 6
    text("NOTES", margin, y, 8, bold, muted)
    y -= 15
    for (const line of wrapLines(data.notes, regular, 9, pageWidth - margin * 2)) {
      if (y < margin + 20) {
        page = doc.addPage([pageWidth, pageHeight])
        y = pageHeight - margin
      }
      text(line, margin, y, 9, regular, muted)
      y -= 12
    }
  }

  const pdfBytes = await doc.save()
  return new Blob([pdfBytes as BlobPart], { type: "application/pdf" })
}

export interface PdfMarkdownResult {
  markdown: string
  pages: number
}

export async function pdfToMarkdown(file: File): Promise<PdfMarkdownResult> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const pages = await extractTextWithPdfJs(bytes)
  if (!pages || !pages.length) {
    throw new Error("No selectable text found. Scanned PDFs need OCR first.")
  }
  const blocks = pages.map((page) => {
    const lines = page.lines
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        if (/^[•·▪◦]\s+/.test(line)) return `- ${line.replace(/^[•·▪◦]\s+/, "")}`
        return line
      })
    return `## Page ${page.pageNumber}\n\n${lines.join("\n\n")}`
  })
  return {
    markdown: `# ${file.name.replace(/\.pdf$/i, "")}\n\n${blocks.join("\n\n")}\n`,
    pages: pages.length,
  }
}

export async function digestFile(
  file: File,
  algorithm: "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512",
): Promise<string> {
  const buffer = await file.arrayBuffer()
  const digest = await crypto.subtle.digest(algorithm, buffer)
  return bytesToHex(new Uint8Array(digest))
}
