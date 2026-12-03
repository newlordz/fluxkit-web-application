import { PDFDocument, StandardFonts } from "pdf-lib"

/**
 * Client-side mail merge for official letters. The recipient sheet, the Word
 * template, and every generated file stay in the browser; nothing is uploaded.
 */

export interface RecipientSheet {
  fileName: string
  format: "csv" | "xlsx"
  headers: string[]
  rows: Record<string, string>[]
}

export interface TemplateImage {
  name: string
  mime: "image/png" | "image/jpeg"
  bytes: Uint8Array
}

export interface LetterTemplate {
  fileName: string
  bytes: Uint8Array
  paragraphs: string[]
  fields: string[]
  images: TemplateImage[]
}

export interface PreviewSegment {
  text: string
  field?: string
  status?: "value" | "empty" | "unmapped"
}

export interface GenerateOptions {
  formats: Array<"pdf" | "docx">
  combinedPdf: boolean
  pageSize: "a4" | "letter"
  fileNamePattern: string
  useLetterhead: boolean
}

export interface LetterBundle {
  zipBytes: Uint8Array
  combinedPdfBytes?: Uint8Array
  letterCount: number
  fileCount: number
  manifest: string
}

const FIELD_PATTERN = /\{\{\s*([^{}\n]{1,80}?)\s*\}\}|«\s*([^«»\n]{1,80}?)\s*»/g
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]
const DOC_MAGIC = [0xd0, 0xcf, 0x11, 0xe0]

let jszipPromise: Promise<any> | null = null
function loadJSZip(): Promise<any> {
  if (!jszipPromise) {
    jszipPromise = import("jszip").then((mod: any) => mod?.default ?? mod)
  }
  return jszipPromise
}

function startsWithBytes(bytes: Uint8Array, magic: number[]): boolean {
  return magic.every((value, index) => bytes[index] === value)
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, "&")
}

function encodeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function fieldTokenRegex(field: string): RegExp {
  const escaped = escapeRegExp(field)
  return new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}|«\\s*${escaped}\\s*»`, "gi")
}

export function findMergeFields(text: string): string[] {
  const fields: string[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(FIELD_PATTERN)) {
    const name = (match[1] ?? match[2] ?? "").trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    fields.push(name)
  }
  return fields
}

function normalizeField(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "")
}

/** Suggests a column for each template field, preferring exact header matches. */
export function autoMapFields(fields: string[], headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {}
  const used = new Set<string>()
  for (const field of fields) {
    const target = normalizeField(field)
    if (!target) continue
    let hit = headers.find((header) => !used.has(header) && normalizeField(header) === target)
    if (!hit) {
      hit = headers.find((header) => {
        const value = normalizeField(header)
        if (!value || used.has(header)) return false
        return value.includes(target) || target.includes(value)
      })
    }
    if (hit) {
      mapping[field] = hit
      used.add(hit)
    }
  }
  return mapping
}

// ---------------------------------------------------------------------------
// Recipient sheets
// ---------------------------------------------------------------------------

function decodeText(bytes: Uint8Array): string {
  const text = new TextDecoder("utf-8").decode(bytes)
  return text.replace(/^\uFEFF/, "")
}

function detectDelimiter(sample: string): string {
  const candidates = [",", ";", "\t", "|"]
  const counts = new Map<string, number>(candidates.map((value) => [value, 0]))
  let quoted = false
  for (const char of sample) {
    if (char === '"') quoted = !quoted
    else if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1)
  }
  let best = ","
  let bestCount = 0
  for (const [candidate, count] of counts) {
    if (count > bestCount) {
      best = candidate
      bestCount = count
    }
  }
  return best
}

export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        cell += char
      }
      continue
    }
    if (char === '"' && cell.length === 0) {
      quoted = true
    } else if (char === delimiter) {
      row.push(cell)
      cell = ""
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else {
      cell += char
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  while (rows.length > 0 && rows[rows.length - 1].every((value) => value.trim() === "")) {
    rows.pop()
  }
  return rows
}

function columnLetter(index: number): string {
  let value = index + 1
  let label = ""
  while (value > 0) {
    const remainder = (value - 1) % 26
    label = String.fromCharCode(65 + remainder) + label
    value = Math.floor((value - 1) / 26)
  }
  return label
}

function columnIndexOf(letters: string): number {
  let value = 0
  for (const char of letters) value = value * 26 + (char.charCodeAt(0) - 64)
  return value - 1
}

const DATE_HEADER = /date|dob|birth|appointed|issued|effective/i

function excelSerialToDate(serial: number): string {
  const epoch = Date.UTC(1899, 11, 30)
  const date = new Date(epoch + serial * 86400000)
  if (Number.isNaN(date.getTime())) return String(serial)
  return date.toISOString().slice(0, 10)
}

function formatCell(header: string, value: string): string {
  if (!value) return ""
  if (DATE_HEADER.test(header) && /^\d{4,5}(\.\d+)?$/.test(value)) {
    const serial = Number(value)
    if (serial > 20000 && serial < 80000) return excelSerialToDate(serial)
  }
  return value
}

function readSharedStrings(xml: string | undefined): string[] {
  if (!xml) return []
  const values: string[] = []
  for (const entry of xml.matchAll(/<si>[\s\S]*?<\/si>/g)) {
    let text = ""
    for (const piece of entry[0].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
      text += decodeXml(piece[1])
    }
    values.push(text)
  }
  return values
}

async function findFirstSheetPath(zip: any): Promise<string> {
  try {
    const workbookFile = zip.file("xl/workbook.xml")
    const relsFile = zip.file("xl/_rels/workbook.xml.rels")
    if (workbookFile && relsFile) {
      const workbook = await workbookFile.async("text")
      const sheetTag = workbook.match(/<sheet\b[^>]*>/)?.[0] ?? ""
      const relId = sheetTag.match(/r:id="([^"]+)"/)?.[1]
      if (relId) {
        const rels = await relsFile.async("text")
        for (const tag of rels.match(/<Relationship\b[^>]*>/g) ?? []) {
          if (tag.match(/Id="([^"]+)"/)?.[1] !== relId) continue
          const target = tag.match(/Target="([^"]+)"/)?.[1] ?? ""
          if (!target) break
          const cleaned = target.replace(/^\/?xl\//, "").replace(/^\.\//, "")
          return `xl/${cleaned}`
        }
      }
    }
  } catch {
    /* Fall back to the first worksheet below. */
  }
  return "xl/worksheets/sheet1.xml"
}

function parseSheetMatrix(sheetXml: string, shared: string[]): string[][] {
  const matrix: string[][] = []
  for (const rowMatch of sheetXml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rowIndex = Number(rowMatch[1].match(/r="(\d+)"/)?.[1] ?? 0)
    const target = rowIndex > 0 ? rowIndex - 1 : matrix.length
    while (matrix.length <= target) matrix.push([])
    const row = matrix[target]
    for (const cellMatch of rowMatch[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1]
      const ref = attrs.match(/r="([A-Z]+)\d+"/)?.[1]
      const type = attrs.match(/t="([^"]*)"/)?.[1] ?? ""
      const inner = cellMatch[2] ?? ""
      if (!ref) continue
      const column = columnIndexOf(ref)
      let raw = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      if (raw !== undefined) raw = decodeXml(raw)
      let value = ""
      if (type === "s") {
        value = shared[Number(raw ?? -1)] ?? ""
      } else if (type === "inlineStr") {
        value = ""
        for (const piece of inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
          value += decodeXml(piece[1])
        }
      } else if (type === "b") {
        value = raw === "1" ? "TRUE" : "FALSE"
      } else if (type === "str") {
        value = raw ?? ""
      } else if (type === "e") {
        value = ""
      } else {
        value = raw ?? ""
      }
      while (row.length <= column) row.push("")
      row[column] = value
    }
  }
  while (matrix.length > 0 && matrix[matrix.length - 1].every((value) => !value?.trim())) {
    matrix.pop()
  }
  return matrix
}

function uniqueHeaders(raw: string[]): string[] {
  const headers: string[] = []
  const seen = new Map<string, number>()
  raw.forEach((value, index) => {
    let header = value.trim()
    if (!header) header = `Column ${columnLetter(index)}`
    const key = header.toLowerCase()
    const count = seen.get(key) ?? 0
    seen.set(key, count + 1)
    if (count > 0) header = `${header} (${count + 1})`
    headers.push(header)
  })
  return headers
}

function buildSheet(
  matrix: string[][],
  fileName: string,
  format: "csv" | "xlsx",
): RecipientSheet {
  const nonEmpty = matrix.filter((row) => row.some((value) => value?.trim()))
  if (nonEmpty.length < 2) {
    throw new Error("The sheet needs a header row and at least one recipient row.")
  }
  const headers = uniqueHeaders(nonEmpty[0])
  const rows: Record<string, string>[] = []
  for (const row of nonEmpty.slice(1)) {
    const record: Record<string, string> = {}
    let hasValue = false
    headers.forEach((header, index) => {
      const value = formatCell(header, (row[index] ?? "").trim())
      record[header] = value
      if (value) hasValue = true
    })
    if (hasValue) rows.push(record)
  }
  if (rows.length === 0) throw new Error("No recipient rows with values were found.")
  return { fileName, format, headers, rows }
}

export async function parseRecipientFile(
  fileName: string,
  bytes: Uint8Array,
): Promise<RecipientSheet> {
  if (bytes.length === 0) throw new Error("That recipient file is empty.")
  const extension = fileName.split(".").pop()?.toLowerCase() ?? ""
  if (extension === "xls" || startsWithBytes(bytes, DOC_MAGIC)) {
    throw new Error("Older .xls files aren't supported. Save the sheet as .xlsx or CSV.")
  }
  const isZip = startsWithBytes(bytes, ZIP_MAGIC)
  if (extension === "xlsx" || (isZip && extension !== "csv")) {
    const JSZip = await loadJSZip()
    const zip = await JSZip.loadAsync(bytes)
    const sheetPath = await findFirstSheetPath(zip)
    const sheetFile = zip.file(sheetPath)
    if (!sheetFile) throw new Error("Could not read a worksheet from this .xlsx file.")
    const sheetXml = await sheetFile.async("text")
    const sharedFile = zip.file("xl/sharedStrings.xml")
    const shared = readSharedStrings(sharedFile ? await sharedFile.async("text") : undefined)
    return buildSheet(parseSheetMatrix(sheetXml, shared), fileName, "xlsx")
  }
  if (isZip) throw new Error("This file isn't a spreadsheet. Use .xlsx or CSV.")
  const text = decodeText(bytes)
  const sample = text.split(/\r?\n/).slice(0, 8).join("\n")
  const delimiter = detectDelimiter(sample)
  const matrix = parseDelimited(text, delimiter)
  if (matrix.length === 0 || matrix[0].length < 2) {
    throw new Error("Could not find columns. Use a CSV with a header row, or upload .xlsx.")
  }
  return buildSheet(matrix, fileName, "csv")
}

// ---------------------------------------------------------------------------
// Word templates
// ---------------------------------------------------------------------------

const PARAGRAPH_PATTERN = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g
const RUN_PATTERN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g
const RUN_TEXT_PATTERN = /<w:t(\s[^>]*)?>(\s*[\s\S]*?)<\/w:t>/g
const TEXT_TOKEN_PATTERN = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g

function paragraphText(paragraph: string): string {
  let text = ""
  for (const match of paragraph.matchAll(TEXT_TOKEN_PATTERN)) {
    if (match[1] !== undefined) text += decodeXml(match[1])
    else if (match[0].startsWith("<w:tab")) text += "\t"
    else text += "\n"
  }
  return text
}

function extractParagraphs(xml: string): string[] {
  const paragraphs: string[] = []
  for (const match of xml.matchAll(PARAGRAPH_PATTERN)) {
    const text = paragraphText(match[0])
    if (text.trim() === "" && paragraphs[paragraphs.length - 1] === "") continue
    paragraphs.push(text)
  }
  while (paragraphs.length > 0 && paragraphs[paragraphs.length - 1].trim() === "") {
    paragraphs.pop()
  }
  return paragraphs
}

async function collectImages(zip: any): Promise<TemplateImage[]> {
  const images: TemplateImage[] = []
  for (const name of Object.keys(zip.files)) {
    if (!/^word\/media\//i.test(name)) continue
    const lower = name.toLowerCase()
    const mime: TemplateImage["mime"] | null = lower.endsWith(".png")
      ? "image/png"
      : lower.endsWith(".jpg") || lower.endsWith(".jpeg")
        ? "image/jpeg"
        : null
    if (!mime) continue
    const file = zip.file(name)
    if (!file) continue
    const bytes: Uint8Array = await file.async("uint8array")
    if (bytes.length < 6000) continue
    images.push({ name, mime, bytes })
  }
  images.sort((a, b) => b.bytes.length - a.bytes.length)
  return images.slice(0, 4)
}

export async function extractDocxTemplate(
  fileName: string,
  bytes: Uint8Array,
): Promise<LetterTemplate> {
  if (startsWithBytes(bytes, DOC_MAGIC)) {
    throw new Error("Older .doc files aren't supported. Save the letter as .docx.")
  }
  if (!startsWithBytes(bytes, ZIP_MAGIC)) {
    throw new Error("That isn't a Word .docx file. Export the letter from Word as .docx.")
  }
  const JSZip = await loadJSZip()
  const zip = await JSZip.loadAsync(bytes)
  const documentFile = zip.file("word/document.xml")
  if (!documentFile) throw new Error("This .docx has no readable document body.")
  const documentXml = await documentFile.async("text")
  const paragraphs = extractParagraphs(documentXml)
  if (paragraphs.join("").trim() === "") {
    throw new Error("No text was found in this letter. Add the letter content in Word first.")
  }
  let allText = paragraphs.join("\n")
  for (const name of Object.keys(zip.files)) {
    if (!/^word\/(header|footer)\d*\.xml$/i.test(name)) continue
    const file = zip.file(name)
    if (!file) continue
    allText += `\n${await file.async("text").then((xml: string) => extractParagraphs(xml).join("\n"))}`
  }
  return {
    fileName,
    bytes,
    paragraphs,
    fields: findMergeFields(allText),
    images: await collectImages(zip),
  }
}

function runText(run: string): string {
  let text = ""
  for (const match of run.matchAll(RUN_TEXT_PATTERN)) text += decodeXml(match[2])
  return text
}

function rebuildRun(run: string, nextText: string): string {
  let replaced = false
  return run.replace(RUN_TEXT_PATTERN, (full, attrs: string | undefined) => {
    if (!replaced) {
      replaced = true
      const space = attrs && /xml:space=/.test(attrs) ? "" : ' xml:space="preserve"'
      return `<w:t${attrs ?? ""}${space}>${encodeXml(nextText)}</w:t>`
    }
    return `<w:t${attrs ?? ""}></w:t>`
  })
}

function replaceInParagraph(paragraph: string, field: string, value: string): string {
  const runs = Array.from(paragraph.matchAll(RUN_PATTERN))
  if (runs.length === 0) return paragraph
  const combined = runs.map((match) => runText(match[0])).join("")
  const spans: Array<[number, number]> = []
  const pattern = fieldTokenRegex(field)
  for (const match of combined.matchAll(pattern)) {
    spans.push([match.index ?? 0, (match.index ?? 0) + match[0].length])
  }
  if (spans.length === 0) return paragraph
  const texts = runs.map((match) => runText(match[0]))
  for (const [start, end] of spans.reverse()) {
    let offset = 0
    for (let index = 0; index < texts.length; index += 1) {
      const runStart = offset
      const runEnd = offset + texts[index].length
      offset = runEnd
      if (runEnd <= start || runStart >= end) continue
      const localStart = Math.max(start, runStart) - runStart
      const localEnd = Math.min(end, runEnd) - runStart
      const insert = runStart <= start ? value : ""
      texts[index] = texts[index].slice(0, localStart) + insert + texts[index].slice(localEnd)
    }
  }
  let output = ""
  let cursor = 0
  let index = 0
  for (const match of runs) {
    output += paragraph.slice(cursor, match.index) + rebuildRun(match[0], texts[index])
    cursor = (match.index ?? 0) + match[0].length
    index += 1
  }
  return output + paragraph.slice(cursor)
}

function replaceFieldInXml(xml: string, field: string, value: string): string {
  let next = xml.replace(fieldTokenRegex(field), () => encodeXml(value))
  if (next.includes("</w:p>")) {
    next = next.replace(PARAGRAPH_PATTERN, (paragraph) =>
      replaceInParagraph(paragraph, field, value),
    )
  }
  return next
}

export function mergeParagraphText(
  paragraph: string,
  mapping: Record<string, string>,
  values: Record<string, string>,
): string {
  let output = paragraph
  for (const [field, column] of Object.entries(mapping)) {
    output = output.replace(fieldTokenRegex(field), () => values[column] ?? "")
  }
  return output.replace(FIELD_PATTERN, "")
}

export async function mergeDocxTemplate(
  template: LetterTemplate,
  mapping: Record<string, string>,
  values: Record<string, string>,
): Promise<Uint8Array> {
  const JSZip = await loadJSZip()
  const zip = await JSZip.loadAsync(template.bytes)
  const targets = Object.keys(zip.files).filter((name) =>
    /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/i.test(name),
  )
  for (const name of targets) {
    const file = zip.file(name)
    if (!file) continue
    let xml = await file.async("text")
    for (const [field, column] of Object.entries(mapping)) {
      xml = replaceFieldInXml(xml, field, values[column] ?? "")
    }
    zip.file(name, xml)
  }
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  })
}

// ---------------------------------------------------------------------------
// Preview + filenames
// ---------------------------------------------------------------------------

export function previewParagraph(
  paragraph: string,
  mapping: Record<string, string>,
  values: Record<string, string>,
): PreviewSegment[] {
  const segments: PreviewSegment[] = []
  let cursor = 0
  for (const match of paragraph.matchAll(FIELD_PATTERN)) {
    const index = match.index ?? 0
    if (index > cursor) segments.push({ text: paragraph.slice(cursor, index) })
    const field = (match[1] ?? match[2] ?? "").trim()
    const column = mapping[field]
    if (!column) {
      segments.push({ text: match[0], field, status: "unmapped" })
    } else {
      const value = values[column] ?? ""
      segments.push(
        value
          ? { text: value, field, status: "value" }
          : { text: `(${field})`, field, status: "empty" },
      )
    }
    cursor = index + match[0].length
  }
  if (cursor < paragraph.length) segments.push({ text: paragraph.slice(cursor) })
  return segments
}

export function fillFileNamePattern(
  pattern: string,
  mapping: Record<string, string>,
  values: Record<string, string>,
): string {
  let output = pattern || "Letter"
  for (const [field, column] of Object.entries(mapping)) {
    output = output.replace(fieldTokenRegex(field), () => values[column] ?? "")
  }
  output = output
    .replace(FIELD_PATTERN, "")
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
  return output || "Letter"
}

export function missingFields(
  mapping: Record<string, string>,
  values: Record<string, string>,
): string[] {
  return Object.entries(mapping)
    .filter(([, column]) => !(values[column] ?? "").trim())
    .map(([field]) => field)
}

// ---------------------------------------------------------------------------
// PDF rendering
// ---------------------------------------------------------------------------

const PDF_CHAR_MAP: Record<string, string> = {
  "ɔ": "o",
  "Ɔ": "O",
  "ɛ": "e",
  "Ɛ": "E",
  "ʋ": "v",
  "Ʋ": "V",
  "ŋ": "n",
  "Ŋ": "N",
  "–": "-",
  "—": "-",
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "•": "-",
  "…": "...",
}

function pdfSafe(value: string): string {
  return value
    .replace(/\r/g, "")
    .replace(/\t/g, "    ")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, (char) => PDF_CHAR_MAP[char] ?? "")
}

function wrapText(
  text: string,
  font: any,
  size: number,
  maxWidth: number,
): string[] {
  const lines: string[] = []
  for (const rawLine of text.split("\n")) {
    if (rawLine.trim() === "") {
      lines.push("")
      continue
    }
    let current = ""
    for (const word of rawLine.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate
        continue
      }
      if (current) lines.push(current)
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word
      } else {
        let piece = ""
        for (const char of word) {
          if (font.widthOfTextAtSize(piece + char, size) > maxWidth && piece) {
            lines.push(piece)
            piece = char
          } else {
            piece += char
          }
        }
        current = piece
      }
    }
    if (current) lines.push(current)
  }
  return lines
}

export interface PdfRenderOptions {
  pageSize?: "a4" | "letter"
  letterhead?: TemplateImage | null
}

export async function renderLettersPdf(
  letters: string[][],
  options: PdfRenderOptions = {},
): Promise<Uint8Array> {
  if (letters.length === 0) throw new Error("There are no letters to render.")
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.TimesRoman)
  const size = 11.5
  const lineHeight = 16.5
  const [pageWidth, pageHeight] =
    options.pageSize === "letter" ? [612, 792] : [595.28, 841.89]
  const margin = options.pageSize === "letter" ? 62 : 64
  const contentWidth = pageWidth - margin * 2

  let letterhead: any = null
  let letterheadWidth = 0
  let letterheadHeight = 0
  if (options.letterhead) {
    try {
      letterhead =
        options.letterhead.mime === "image/png"
          ? await pdf.embedPng(options.letterhead.bytes)
          : await pdf.embedJpg(options.letterhead.bytes)
      const ratio = letterhead.height / letterhead.width
      letterheadWidth = contentWidth
      letterheadHeight = letterheadWidth * ratio
      const maxHeight = 120
      if (letterheadHeight > maxHeight) {
        letterheadHeight = maxHeight
        letterheadWidth = maxHeight / ratio
      }
    } catch {
      letterhead = null
    }
  }

  for (const paragraphs of letters) {
    let page = pdf.addPage([pageWidth, pageHeight])
    let cursorY = pageHeight - margin
    if (letterhead) {
      page.drawImage(letterhead, {
        x: margin + (contentWidth - letterheadWidth) / 2,
        y: cursorY - letterheadHeight,
        width: letterheadWidth,
        height: letterheadHeight,
      })
      cursorY -= letterheadHeight + 20
    }
    for (const paragraph of paragraphs) {
      const text = pdfSafe(paragraph)
      const lines = wrapText(text, font, size, contentWidth)
      for (const line of lines) {
        if (cursorY < margin + lineHeight) {
          page = pdf.addPage([pageWidth, pageHeight])
          cursorY = pageHeight - margin
        }
        if (line) {
          page.drawText(line, { x: margin, y: cursorY, size, font })
        }
        cursorY -= lineHeight
      }
      cursorY -= lineHeight * 0.6
    }
  }
  return pdf.save()
}

// ---------------------------------------------------------------------------
// Bundle generation
// ---------------------------------------------------------------------------

function nextAvailableName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf(".")
  const base = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ""
  let candidate = name
  let counter = 2
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base} (${counter})${extension}`
    counter += 1
  }
  used.add(candidate.toLowerCase())
  return candidate
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

export interface GenerateInput {
  sheet: RecipientSheet
  template: LetterTemplate
  mapping: Record<string, string>
  rowIndexes: number[]
  options: GenerateOptions
}

export async function generateLetterBundle(
  input: GenerateInput,
  onProgress?: (done: number, total: number) => void,
): Promise<LetterBundle> {
  const { sheet, template, mapping, rowIndexes, options } = input
  if (rowIndexes.length === 0) throw new Error("Select at least one recipient.")
  const formats = options.formats.filter((value) => value === "pdf" || value === "docx")
  if (formats.length === 0) throw new Error("Choose DOCX, PDF, or both.")
  const JSZip = await loadJSZip()
  const zip = new JSZip()
  const used = new Set<string>()
  const allParagraphs: string[][] = []
  const manifestRows: string[][] = [["Recipient", "Files"]]
  let fileCount = 0
  const total = rowIndexes.length

  for (let index = 0; index < rowIndexes.length; index += 1) {
    const values = sheet.rows[rowIndexes[index]]
    const label =
      Object.values(mapping)
        .map((column) => values[column])
        .find((value) => value && value.trim()) ??
      values[sheet.headers[0]] ??
      `Recipient ${index + 1}`
    const paragraphs = template.paragraphs.map((paragraph) =>
      mergeParagraphText(paragraph, mapping, values),
    )
    allParagraphs.push(paragraphs)
    const baseName = fillFileNamePattern(options.fileNamePattern, mapping, values)
    const files: string[] = []

    if (formats.includes("docx")) {
      const bytes = await mergeDocxTemplate(template, mapping, values)
      const name = nextAvailableName(`${baseName}.docx`, used)
      zip.file(name, bytes)
      files.push(name)
      fileCount += 1
    }
    if (formats.includes("pdf")) {
      const bytes = await renderLettersPdf([paragraphs], {
        pageSize: options.pageSize,
        letterhead: options.useLetterhead ? template.images[0] ?? null : null,
      })
      const name = nextAvailableName(`${baseName}.pdf`, used)
      zip.file(name, bytes)
      files.push(name)
      fileCount += 1
    }
    manifestRows.push([String(label), files.join(" | ")])
    onProgress?.(index + 1, total)
    if (index % 4 === 3) await yieldToBrowser()
  }

  const combinedPdfBytes =
    options.combinedPdf && formats.includes("pdf")
      ? await renderLettersPdf(allParagraphs, {
          pageSize: options.pageSize,
          letterhead: options.useLetterhead ? template.images[0] ?? null : null,
        })
      : undefined
  if (combinedPdfBytes) {
    zip.file("All letters (combined).pdf", combinedPdfBytes)
    fileCount += 1
  }

  const manifest = manifestRows
    .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(","))
    .join("\n")
  zip.file("manifest.csv", manifest)

  const zipBytes: Uint8Array = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  })

  return {
    zipBytes,
    combinedPdfBytes,
    letterCount: total,
    fileCount,
    manifest,
  }
}
