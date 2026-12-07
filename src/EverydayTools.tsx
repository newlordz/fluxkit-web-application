import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react"
import type { Tool } from "./config"
import { tools as allTools } from "./config"
import { useNotify } from "./Notifications"
import { toolFamilyFor } from "./toolFamilies"
import type { UserAccount } from "./authService"
import {
  addDays,
  ageOn,
  analyzeResume,
  buildPaymentPayload,
  buildWifiPayload,
  convertCurrency,
  convertUnit,
  CURRENCIES,
  diffDays,
  extractMeetingItems,
  FALLBACK_RATES,
  formatBytes,
  meetingMarkdown,
  textStats,
  transformText,
  UNIT_CATEGORIES,
  type RateTable,
  type TextTransform,
} from "./everydayUtils"
import {
  buildInvoicePdf,
  compressImages,
  digestFile,
  imagesToPdf,
  pdfToMarkdown,
  type CompressedImage,
  type InvoiceItem,
} from "./everydayServices"
import { generateQR, zipFiles } from "./services"
import QRCodeStudioModal, {
  hasSavedQrDesign,
  type QRCodeStudioModalHandle,
} from "./QRCodeStudioModal"

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.style.display = "none"
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}

function FileDrop({
  accept,
  multiple,
  label,
  hint,
  onFiles,
}: {
  accept: string
  multiple?: boolean
  label: string
  hint: string
  onFiles: (files: File[]) => void
}) {
  return (
    <label className="dropzone">
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []))
          event.target.value = ""
        }}
      />
      <strong>{label}</strong>
      <span>Browse files</span>
      <small>{hint}</small>
    </label>
  )
}

function FileList({
  files,
  onRemove,
}: {
  files: File[]
  onRemove: (index: number) => void
}) {
  return (
    <div>
      {files.map((file, index) => (
        <div className="file-row" key={`${file.name}-${index}`}>
          <span>
            {file.name}
            <small>{formatBytes(file.size)}</small>
          </span>
          <button
            type="button"
            onClick={() => onRemove(index)}
            aria-label={`Remove ${file.name}`}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
    </div>
  )
}

function EmptyResult({ text }: { text: string }) {
  return (
    <div className="empty-result">
      <h3>Nothing here yet</h3>
      <p>{text}</p>
    </div>
  )
}

function ScanToPdfTool({
  initialFiles,
  onComplete,
}: {
  initialFiles?: File[]
  onComplete: (name: string) => void
}) {
  const notify = useNotify()
  const [files, setFiles] = useState<File[]>(() => initialFiles ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function createPdf() {
    setBusy(true)
    setError("")
    try {
      const blob = await imagesToPdf(files)
      downloadBlob("scanned-document.pdf", blob)
      notify(`Scanned ${files.length} page${files.length === 1 ? "" : "s"} into one PDF`, "success")
      onComplete("Scan to PDF")
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not build the PDF.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Add page photos or scans</h2>
        <FileDrop
          accept="image/*"
          multiple
          label="Drop photos of your pages"
          hint="JPG, PNG, HEIC-decoded images. Each image becomes one PDF page."
          onFiles={(added) => setFiles((current) => [...current, ...added])}
        />
        <FileList
          files={files}
          onRemove={(index) => setFiles((current) => current.filter((_, i) => i !== index))}
        />
        {files.length > 0 && (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={createPdf}
          >
            {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
            {busy ? "Building PDF…" : `Create PDF from ${files.length} page${files.length === 1 ? "" : "s"}`}
          </button>
        )}
        {error && <p className="error">{error}</p>}
        <p className="local-note">Pages are assembled on this device. Nothing is uploaded.</p>
      </section>
      <section className="panel result-panel">
        <h2>Result</h2>
        {files.length ? (
          <div>
            <p className="page-subtitle" style={{ margin: "0 0 8px" }}>
              {files.length} page{files.length === 1 ? "" : "s"} queued in this order.
            </p>
            {files.map((file, index) => (
              <div className="file-row" key={`${file.name}-${index}`}>
                <span>
                  Page {index + 1} · {file.name}
                  <small>{formatBytes(file.size)}</small>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <EmptyResult text="Add photos of receipts, notes, or paperwork and get a single tidy PDF." />
        )}
      </section>
    </div>
  )
}

function ImageCompressorTool({
  initialFiles,
  onComplete,
}: {
  initialFiles?: File[]
  onComplete: (name: string) => void
}) {
  const notify = useNotify()
  const [files, setFiles] = useState<File[]>(() => initialFiles ?? [])
  const [quality, setQuality] = useState(75)
  const [maxEdge, setMaxEdge] = useState(1600)
  const [format, setFormat] = useState<"jpeg" | "webp">("jpeg")
  const [results, setResults] = useState<CompressedImage[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const totals = results.reduce(
    (acc, item) => ({ before: acc.before + item.before, after: acc.after + item.after }),
    { before: 0, after: 0 },
  )
  const saved = totals.before ? Math.round((1 - totals.after / totals.before) * 100) : 0

  async function compress() {
    setBusy(true)
    setError("")
    try {
      const next = await compressImages(files, {
        maxEdge,
        quality: quality / 100,
        format,
      })
      setResults(next)
      notify(`Compressed ${next.length} image${next.length === 1 ? "" : "s"}`, "success")
      onComplete("Image Compressor")
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not compress these images.")
    } finally {
      setBusy(false)
    }
  }

  async function downloadZip() {
    try {
      const archive = await zipFiles(
        results.map((item) => ({ name: item.name, data: item.blob })),
        { archiveName: "compressed-images.zip" },
      )
      downloadBlob(archive.name, archive.blob)
      notify("Downloaded ZIP", "success")
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not build the ZIP.")
    }
  }

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Shrink images without wrecking them</h2>
        <FileDrop
          accept="image/*"
          multiple
          label="Drop images to compress"
          hint="JPG, PNG, WebP. Resized and re-encoded on this device."
          onFiles={(added) => setFiles((current) => [...current, ...added])}
        />
        <FileList
          files={files}
          onRemove={(index) => setFiles((current) => current.filter((_, i) => i !== index))}
        />
        <label>
          Quality · {quality}%
          <input
            type="range"
            min={30}
            max={95}
            step={5}
            value={quality}
            onChange={(event) => setQuality(Number(event.target.value))}
          />
        </label>
        <label>
          Longest edge
          <select value={maxEdge} onChange={(event) => setMaxEdge(Number(event.target.value))}>
            <option value={1200}>1200 px · small</option>
            <option value={1600}>1600 px · balanced</option>
            <option value={2048}>2048 px · detailed</option>
            <option value={3200}>3200 px · full size</option>
          </select>
        </label>
        <label>
          Output format
          <select
            value={format}
            onChange={(event) => setFormat(event.target.value as "jpeg" | "webp")}
          >
            <option value="jpeg">JPEG · works everywhere</option>
            <option value="webp">WebP · smaller, modern</option>
          </select>
        </label>
        {files.length > 0 && (
          <button type="button" className="primary" disabled={busy} onClick={compress}>
            {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
            {busy ? "Compressing…" : `Compress ${files.length} image${files.length === 1 ? "" : "s"}`}
          </button>
        )}
        {error && <p className="error">{error}</p>}
        <p className="local-note">Your images never leave this browser tab.</p>
      </section>
      <section className="panel result-panel">
        <h2>Result</h2>
        {results.length ? (
          <div>
            <p className="page-subtitle" style={{ margin: "0 0 8px" }}>
              {formatBytes(totals.after)} total ·{" "}
              {saved >= 0 ? `${saved}% smaller` : `${Math.abs(saved)}% larger — try a lower quality`}
            </p>
            <div className="file-row">
              <span>
                Before
                <small>{formatBytes(totals.before)}</small>
              </span>
              <span>
                After
                <small>{formatBytes(totals.after)}</small>
              </span>
            </div>
            {results.map((item) => (
              <div className="file-row" key={item.name}>
                <span>
                  {item.name}
                  <small>
                    {formatBytes(item.before)} → {formatBytes(item.after)}
                  </small>
                </span>
                <button
                  type="button"
                  onClick={() => downloadBlob(item.name, item.blob)}
                  aria-label={`Download ${item.name}`}
                >
                  <Download size={16} />
                </button>
              </div>
            ))}
            {results.length > 1 && (
              <button
                type="button"
                className="text-button"
                style={{ marginTop: 12 }}
                onClick={downloadZip}
              >
                <Download size={16} /> Download all as ZIP
              </button>
            )}
          </div>
        ) : (
          <EmptyResult text="Compressed files appear here with the exact size saved for each image." />
        )}
      </section>
    </div>
  )
}

function ResumeCheckerTool() {
  const notify = useNotify()
  const [resume, setResume] = useState("")
  const [jobDescription, setJobDescription] = useState("")
  const report = useMemo(
    () => (resume.trim() ? analyzeResume(resume, jobDescription) : null),
    [resume, jobDescription],
  )

  async function copyReport() {
    if (!report) return
    const lines = [
      `Resume score: ${report.score}/100`,
      "",
      ...report.checks.map((check) => `${check.pass ? "PASS" : "FIX"} · ${check.label}: ${check.detail}`),
      "",
      `Matched: ${report.matchedKeywords.join(", ") || "none"}`,
      `Missing: ${report.missingKeywords.join(", ") || "none"}`,
      "",
      ...report.suggestions.map((suggestion) => `- ${suggestion}`),
    ]
    try {
      await navigator.clipboard.writeText(lines.join("\n"))
      notify("Report copied", "success")
    } catch {
      notify("Could not copy the report", "error")
    }
  }

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Paste your resume</h2>
        <label>
          Resume text
          <textarea
            rows={12}
            value={resume}
            onChange={(event) => setResume(event.target.value)}
            placeholder="Paste the full resume text. Formatting is not needed — only the words."
          />
        </label>
        <label>
          Job description (optional)
          <textarea
            rows={6}
            value={jobDescription}
            onChange={(event) => setJobDescription(event.target.value)}
            placeholder="Paste the posting to check keyword fit."
          />
        </label>
        <p className="local-note">Everything is analyzed on this device. Nothing is uploaded.</p>
      </section>
      <section className="panel result-panel">
        <h2>ATS readiness</h2>
        {report ? (
          <div>
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 10,
                margin: "4px 0 16px",
              }}
            >
              <span style={{ fontSize: 40, fontWeight: 700 }}>{report.score}</span>
              <span className="muted" style={{ fontSize: 14 }}>/ 100</span>
              <button type="button" className="text-button" style={{ marginLeft: "auto" }} onClick={copyReport}>
                <ClipboardCopy size={16} /> Copy report
              </button>
            </div>
            {report.checks.map((check) => (
              <div className="file-row" key={check.label}>
                {check.pass ? (
                  <CheckCircle2 size={18} style={{ color: "var(--ok-ink)" }} />
                ) : (
                  <XCircle size={18} style={{ color: "#e08a9a" }} />
                )}
                <span>
                  {check.label}
                  <small>{check.detail}</small>
                </span>
              </div>
            ))}
            {report.missingKeywords.length > 0 && (
              <p style={{ marginTop: 16, fontSize: 14 }}>
                <strong>Missing terms:</strong>{" "}
                <span className="muted">{report.missingKeywords.slice(0, 12).join(", ")}</span>
              </p>
            )}
            {report.suggestions.length > 0 && (
              <ul style={{ marginTop: 12, paddingLeft: 18, fontSize: 14, lineHeight: 1.7 }}>
                {report.suggestions.map((suggestion) => (
                  <li key={suggestion}>{suggestion}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <EmptyResult text="Paste your resume to get a score, fixed issues, and the keywords a recruiter's software looks for." />
        )}
      </section>
    </div>
  )
}

interface InvoiceRow {
  description: string
  quantity: string
  rate: string
}

function InvoiceGeneratorTool({ onComplete }: { onComplete: (name: string) => void }) {
  const notify = useNotify()
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [number, setNumber] = useState("0001")
  const [date, setDate] = useState(todayIso())
  const [currency, setCurrency] = useState("USD")
  const [taxRate, setTaxRate] = useState("0")
  const [notes, setNotes] = useState("")
  const [rows, setRows] = useState<InvoiceRow[]>([{ description: "", quantity: "1", rate: "" }])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const items: InvoiceItem[] = rows.map((row) => ({
    description: row.description,
    quantity: Number(row.quantity) || 0,
    rate: Number(row.rate) || 0,
  }))
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.rate, 0)
  const tax = (subtotal * (Number(taxRate) || 0)) / 100
  const total = subtotal + tax

  function updateRow(index: number, patch: Partial<InvoiceRow>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  async function generate() {
    setBusy(true)
    setError("")
    try {
      const blob = await buildInvoicePdf({
        from,
        to,
        invoiceNumber: number,
        date,
        currency,
        items,
        taxRate: Number(taxRate) || 0,
        notes,
      })
      downloadBlob(`invoice-${number || "0001"}.pdf`, blob)
      notify("Invoice PDF ready", "success")
      onComplete("Invoice & Receipt Generator")
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not build the invoice.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Invoice details</h2>
        <label>
          From (your business)
          <input value={from} onChange={(event) => setFrom(event.target.value)} placeholder="Enoch Essel · Accra" />
        </label>
        <label>
          Bill to
          <input value={to} onChange={(event) => setTo(event.target.value)} placeholder="Client name and address" />
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label>
            Invoice #
            <input value={number} onChange={(event) => setNumber(event.target.value)} />
          </label>
          <label>
            Date
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
        </div>
        <label>
          Currency
          <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
        <h3 style={{ fontSize: 16, margin: "12px 0 0" }}>Line items</h3>
        {rows.map((row, index) => (
          <div
            key={index}
            style={{ display: "grid", gridTemplateColumns: "2fr 0.7fr 1fr auto", gap: 8, alignItems: "end" }}
          >
            <label style={{ margin: "12px 0 0" }}>
              Description
              <input
                value={row.description}
                onChange={(event) => updateRow(index, { description: event.target.value })}
                placeholder="Design work"
              />
            </label>
            <label style={{ margin: "12px 0 0" }}>
              Qty
              <input
                inputMode="decimal"
                value={row.quantity}
                onChange={(event) => updateRow(index, { quantity: event.target.value })}
              />
            </label>
            <label style={{ margin: "12px 0 0" }}>
              Rate
              <input
                inputMode="decimal"
                value={row.rate}
                onChange={(event) => updateRow(index, { rate: event.target.value })}
                placeholder="0.00"
              />
            </label>
            <button
              type="button"
              className="text-button"
              onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
              disabled={rows.length === 1}
              aria-label="Remove line"
              style={{ marginBottom: 6 }}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="text-button"
          style={{ marginTop: 10 }}
          onClick={() => setRows((current) => [...current, { description: "", quantity: "1", rate: "" }])}
        >
          <Plus size={16} /> Add line
        </button>
        <label>
          Tax rate %
          <input
            inputMode="decimal"
            value={taxRate}
            onChange={(event) => setTaxRate(event.target.value)}
          />
        </label>
        <label>
          Notes (optional)
          <textarea
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Payment terms, bank details, thank-you note"
          />
        </label>
        <button type="button" className="primary" disabled={busy} onClick={generate}>
          {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
          {busy ? "Building PDF…" : "Generate invoice PDF"}
        </button>
        {error && <p className="error">{error}</p>}
      </section>
      <section className="panel result-panel">
        <h2>Summary</h2>
        <p className="page-subtitle" style={{ margin: "0 0 8px" }}>
          {currency} {subtotal.toFixed(2)} subtotal · {currency} {tax.toFixed(2)} tax
        </p>
        <p style={{ fontSize: 26, fontWeight: 700 }}>
          {currency} {total.toFixed(2)}
        </p>
        <div style={{ marginTop: 16 }}>
          {items.map((item, index) => (
            <div className="file-row" key={index}>
              <span>
                {item.description || "Untitled line"}
                <small>
                  {item.quantity} × {currency} {item.rate.toFixed(2)} = {currency}{" "}
                  {(item.quantity * item.rate).toFixed(2)}
                </small>
              </span>
            </div>
          ))}
        </div>
        <p className="local-note">The PDF is built in your browser with no account needed.</p>
      </section>
    </div>
  )
}

function PdfToMarkdownTool({ onComplete }: { onComplete: (name: string) => void }) {
  const notify = useNotify()
  const [file, setFile] = useState<File | null>(null)
  const [markdown, setMarkdown] = useState("")
  const [pages, setPages] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function convert() {
    if (!file) return
    setBusy(true)
    setError("")
    try {
      const result = await pdfToMarkdown(file)
      setMarkdown(result.markdown)
      setPages(result.pages)
      notify(`Extracted ${result.pages} page${result.pages === 1 ? "" : "s"} of text`, "success")
      onComplete("PDF to Markdown & Notes")
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not read this PDF.")
    } finally {
      setBusy(false)
    }
  }

  function downloadMarkdown() {
    const name = file ? file.name.replace(/\.pdf$/i, "") : "notes"
    downloadBlob(`${name}.md`, new Blob([markdown], { type: "text/markdown" }))
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(markdown)
      notify("Markdown copied", "success")
    } catch {
      notify("Could not copy the text", "error")
    }
  }

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Choose a PDF</h2>
        <FileDrop
          accept="application/pdf,.pdf"
          label="Drop a text-based PDF"
          hint="One file, up to the usual 25 MB limit. Scanned pages need OCR first."
          onFiles={(added) => {
            setFile(added[0] ?? null)
            setMarkdown("")
            setPages(0)
            setError("")
          }}
        />
        {file && (
          <div className="file-row">
            <span>
              {file.name}
              <small>{formatBytes(file.size)}</small>
            </span>
            <button type="button" onClick={() => setFile(null)} aria-label="Remove file">
              <Trash2 size={16} />
            </button>
          </div>
        )}
        {file && (
          <button type="button" className="primary" disabled={busy} onClick={convert}>
            {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
            {busy ? "Extracting text…" : "Convert to Markdown"}
          </button>
        )}
        {error && <p className="error">{error}</p>}
        <p className="local-note">Text extraction runs in this tab using PDF.js.</p>
      </section>
      <section className="panel result-panel">
        <h2>{markdown ? `Markdown · ${pages} page${pages === 1 ? "" : "s"}` : "Result"}</h2>
        {markdown ? (
          <div>
            <textarea
              rows={14}
              value={markdown}
              onChange={(event) => setMarkdown(event.target.value)}
              style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13 }}
            />
            <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
              <button type="button" className="primary" onClick={downloadMarkdown}>
                <Download size={16} /> Download .md
              </button>
              <button type="button" className="text-button" onClick={copyMarkdown}>
                <ClipboardCopy size={16} /> Copy
              </button>
            </div>
          </div>
        ) : (
          <EmptyResult text="The extracted text appears here as editable Markdown you can paste into any notes app." />
        )}
      </section>
    </div>
  )
}

function MeetingActionsTool({ onComplete }: { onComplete: (name: string) => void }) {
  const notify = useNotify()
  const [notes, setNotes] = useState("")
  const [report, setReport] = useState<ReturnType<typeof extractMeetingItems> | null>(null)

  function extract() {
    const next = extractMeetingItems(notes)
    setReport(next)
    notify(
      `${next.actions.length} action${next.actions.length === 1 ? "" : "s"}, ${next.decisions.length} decision${next.decisions.length === 1 ? "" : "s"}`,
      "success",
    )
    onComplete("Meeting Notes to Action Items")
  }

  const markdown = report ? meetingMarkdown(report) : ""

  async function copyMarkdown() {
    if (!markdown) return
    try {
      await navigator.clipboard.writeText(markdown)
      notify("Action list copied", "success")
    } catch {
      notify("Could not copy the list", "error")
    }
  }

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Paste your meeting notes</h2>
        <label>
          Notes
          <textarea
            rows={14}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder={"Attendees: Ama, Kwame\n- [ ] Ama will send the revised deck by Friday\n- We agreed to launch on 12 Dec"}
          />
        </label>
        <button type="button" className="primary" disabled={!notes.trim()} onClick={extract}>
          <CheckCircle2 size={16} /> Extract action items
        </button>
        <p className="local-note">
          Checkboxes, “will / needs to / due” lines, and @names become tasks. Nothing is uploaded.
        </p>
      </section>
      <section className="panel result-panel">
        <h2>Action list</h2>
        {report ? (
          <div>
            {report.attendees.length > 0 && (
              <p style={{ fontSize: 14, marginBottom: 10 }}>
                <strong>Attendees:</strong> {report.attendees.join(", ")}
              </p>
            )}
            <h3 style={{ fontSize: 15, marginTop: 8 }}>Actions</h3>
            {report.actions.length ? (
              report.actions.map((action, index) => (
                <div className="file-row" key={`${action.text}-${index}`}>
                  <span>
                    {action.text}
                    {action.owner && <small>Owner: {action.owner}</small>}
                  </span>
                </div>
              ))
            ) : (
              <p className="muted" style={{ fontSize: 14 }}>
                No action lines found.
              </p>
            )}
            <h3 style={{ fontSize: 15, marginTop: 16 }}>Decisions</h3>
            {report.decisions.length ? (
              report.decisions.map((decision, index) => (
                <div className="file-row" key={`${decision}-${index}`}>
                  <span>{decision}</span>
                </div>
              ))
            ) : (
              <p className="muted" style={{ fontSize: 14 }}>
                No decisions found.
              </p>
            )}
            <div style={{ display: "flex", gap: 12, marginTop: 14 }}>
              <button type="button" className="primary" onClick={() => downloadBlob("meeting-actions.md", new Blob([markdown], { type: "text/markdown" }))}>
                <Download size={16} /> Download .md
              </button>
              <button type="button" className="text-button" onClick={copyMarkdown}>
                <ClipboardCopy size={16} /> Copy
              </button>
            </div>
          </div>
        ) : (
          <EmptyResult text="Paste notes from any call and get a clean checklist with owners, plus the decisions you made." />
        )}
      </section>
    </div>
  )
}

function QrConnectTool({ onComplete }: { onComplete: (name: string) => void }) {
  const notify = useNotify()
  const [mode, setMode] = useState<"wifi" | "payment">("wifi")
  const [ssid, setSsid] = useState("")
  const [password, setPassword] = useState("")
  const [security, setSecurity] = useState<"WPA" | "WEP" | "nopass">("WPA")
  const [hidden, setHidden] = useState(false)
  const [link, setLink] = useState("")
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
  const [qr, setQr] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [studioOpen, setStudioOpen] = useState(false)
  const studioRef = useRef<QRCodeStudioModalHandle | null>(null)

  const payload =
    mode === "wifi"
      ? ssid.trim()
        ? buildWifiPayload(ssid, password, security, hidden)
        : ""
      : buildPaymentPayload(link, amount, note)

  async function generate() {
    if (!payload) {
      setError(mode === "wifi" ? "Enter the network name first." : "Enter a payment link first.")
      return
    }
    setBusy(true)
    setError("")
    try {
      const plainQr = await generateQR(payload)
      let nextQr = plainQr
      if (hasSavedQrDesign("qr-connect") && studioRef.current) {
        try {
          nextQr = await studioRef.current.renderValue(payload)
        } catch {
          nextQr = plainQr
        }
      }
      setQr(nextQr)
      notify("QR code ready", "success")
      onComplete("WiFi & Payment QR")
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not generate the QR code.")
    } finally {
      setBusy(false)
    }
  }

  function downloadQr() {
    if (!qr) return
    const linkElement = document.createElement("a")
    linkElement.href = qr
    linkElement.download = mode === "wifi" ? "wifi-qr.png" : "payment-qr.png"
    linkElement.click()
  }

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Create a connect QR</h2>
        <div className="tool-switch" role="group" aria-label="QR type">
          {(
            [
              ["wifi", "WiFi network"],
              ["payment", "Payment request"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={mode === id ? "tool-switch-option active" : "tool-switch-option"}
              aria-pressed={mode === id}
              disabled={mode === id}
              onClick={() => {
                setMode(id)
                setQr("")
                setError("")
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {mode === "wifi" ? (
          <>
            <label>
              Network name (SSID)
              <input value={ssid} onChange={(event) => setSsid(event.target.value)} placeholder="Home WiFi" />
            </label>
            <label>
              Password
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={security === "nopass"}
                placeholder={security === "nopass" ? "Not needed" : "Network password"}
              />
            </label>
            <label>
              Security
              <select
                value={security}
                onChange={(event) => setSecurity(event.target.value as "WPA" | "WEP" | "nopass")}
              >
                <option value="WPA">WPA / WPA2 / WPA3</option>
                <option value="WEP">WEP</option>
                <option value="nopass">Open network</option>
              </select>
            </label>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={hidden}
                onChange={(event) => setHidden(event.target.checked)}
                style={{ width: "auto" }}
              />
              Hidden network
            </label>
          </>
        ) : (
          <>
            <label>
              Payment link
              <input
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="https://paypal.me/yourname or a mobile-money link"
              />
            </label>
            <label>
              Amount (optional)
              <input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="150.00 GHS" />
            </label>
            <label>
              Note (optional)
              <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Table 4 · dinner" />
            </label>
          </>
        )}
        <button type="button" className="primary" disabled={busy || !payload} onClick={generate}>
          {busy ? <Loader2 size={16} className="spin" /> : <ClipboardCopy size={16} />}
          {busy ? "Generating…" : "Generate QR code"}
        </button>
        {error && <p className="error">{error}</p>}
        <p className="local-note">The code is drawn on this device. Guests scan it with their camera.</p>
      </section>
      <section className="panel result-panel">
        <h2>Scan with a phone</h2>
        {qr ? (
          <div style={{ textAlign: "center" }}>
            <img className="qr-result" src={qr} alt="Generated QR code" />
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button type="button" className="primary" onClick={downloadQr}>
                <Download size={16} /> Download PNG
              </button>
              <button
                type="button"
                className="text-button qr-customize-cta"
                onClick={() => setStudioOpen(true)}
              >
                <Sparkles size={15} />
                Customize design &amp; colors
              </button>
            </div>
          </div>
        ) : (
          <EmptyResult
            text={
              mode === "wifi"
                ? "Scanning the finished code joins the network — no typing a long password."
                : "Scanning opens your payment app with the amount already filled in."
            }
          />
        )}
      </section>
      <QRCodeStudioModal
        ref={studioRef}
        designScope="qr-connect"
        value={payload || "https://masterfilepro.com"}
        isOpen={studioOpen}
        onClose={() => setStudioOpen(false)}
        onApply={(styled) => {
          setQr(styled)
          notify("Customized QR code updated", "success")
        }}
      />
    </div>
  )
}

function UnitConverterTool() {
  const [category, setCategory] = useState("length")
  const [value, setValue] = useState("1")
  const [from, setFrom] = useState("m")
  const [to, setTo] = useState("km")
  const [rates, setRates] = useState<RateTable>(FALLBACK_RATES)
  const [ratesNote, setRatesNote] = useState("Indicative rates (offline)")

  const categories = useMemo(
    () => [
      ...UNIT_CATEGORIES.map((item) => ({
        id: item.id,
        label: item.label,
        units: item.units.map((unit) => ({ id: unit.id, label: unit.label })),
      })),
      {
        id: "currency",
        label: "Currency",
        units: CURRENCIES.map((code) => ({ id: code, label: code })),
      },
    ],
    [],
  )

  const active = categories.find((item) => item.id === category) ?? categories[0]

  useEffect(() => {
    if (category !== "currency") return
    let cancelled = false
    ;(async () => {
      let next: RateTable | null = null
      try {
        const response = await fetch("https://open.er-api.com/v6/latest/USD")
        const data = (await response.json()) as { result?: string; rates?: Record<string, number> }
        if (data.result === "success" && data.rates) {
          next = { ...FALLBACK_RATES }
          for (const code of CURRENCIES) {
            const rate = data.rates[code]
            if (typeof rate === "number" && rate > 0) next[code] = rate
          }
        }
      } catch {}

      // The app's own endpoint is same-origin, so it still answers when a
      // third-party feed is blocked (ad-blockers, filtered networks).
      let isLive = next !== null
      if (!next) {
        try {
          const response = await fetch("/api/currency")
          const data = (await response.json()) as { rate?: number }
          if (typeof data.rate === "number" && data.rate > 0) {
            next = { ...FALLBACK_RATES, GHS: data.rate }
          }
        } catch {}
      }

      if (cancelled) return
      if (next) setRates(next)
      setRatesNote(
        isLive
          ? `Live rates · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
          : "Approximate rates — live feed unavailable",
      )
    })()
    return () => {
      cancelled = true
    }
  }, [category])

  function changeCategory(next: string) {
    setCategory(next)
    const group = categories.find((item) => item.id === next) ?? categories[0]
    setFrom(group.units[0]?.id ?? "")
    setTo(group.units[1]?.id ?? group.units[0]?.id ?? "")
  }

  const numeric = Number(value.replace(/,/g, ""))
  const result =
    category === "currency"
      ? convertCurrency(numeric, from, to, rates)
      : convertUnit(category, numeric, from, to)

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Convert anything everyday</h2>
        <label>
          Category
          <select value={category} onChange={(event) => changeCategory(event.target.value)}>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Value
          <input inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} />
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 10, alignItems: "end" }}>
          <label style={{ margin: "12px 0 0" }}>
            From
            <select value={from} onChange={(event) => setFrom(event.target.value)}>
              {active.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="text-button"
            style={{ marginBottom: 10 }}
            onClick={() => {
              setFrom(to)
              setTo(from)
            }}
            aria-label="Swap units"
          >
            ⇄
          </button>
          <label style={{ margin: "12px 0 0" }}>
            To
            <select value={to} onChange={(event) => setTo(event.target.value)}>
              {active.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {category === "currency" && (
          <p className="local-note" style={{ justifyContent: "flex-start" }}>
            {ratesNote}
          </p>
        )}
      </section>
      <section className="panel result-panel">
        <h2>Result</h2>
        {result !== null && Number.isFinite(result) ? (
          <div>
            <p style={{ fontSize: 34, fontWeight: 700, overflowWrap: "anywhere" }}>
              {result.toLocaleString(undefined, { maximumFractionDigits: 6 })}
            </p>
            <p className="page-subtitle" style={{ margin: "4px 0 0" }}>
              {value || "0"} {from.toUpperCase()} = {result.toLocaleString(undefined, { maximumFractionDigits: 6 })}{" "}
              {to.toUpperCase()}
            </p>
          </div>
        ) : (
          <EmptyResult text="Enter a number to convert length, weight, temperature, area, volume, speed, data, or currency." />
        )}
      </section>
    </div>
  )
}

function DateCalculatorTool() {
  const [start, setStart] = useState(todayIso())
  const [end, setEnd] = useState(todayIso())
  const [base, setBase] = useState(todayIso())
  const [offset, setOffset] = useState("30")
  const [dob, setDob] = useState("")
  const [on, setOn] = useState(todayIso())

  const gap = diffDays(start, end)
  const shifted = addDays(base, Number(offset))
  const age = dob ? ageOn(dob, on) : null

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Days between two dates</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label>
            Start
            <input type="date" value={start} onChange={(event) => setStart(event.target.value)} />
          </label>
          <label>
            End
            <input type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
          </label>
        </div>
        <p style={{ fontSize: 26, fontWeight: 700, margin: "4px 0 14px" }}>
          {gap === null ? "—" : `${Math.abs(gap)} day${Math.abs(gap) === 1 ? "" : "s"}`}
          {gap !== null && gap < 0 && (
            <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>
              {" "}
              (end is before start)
            </span>
          )}
        </p>
        <h2 style={{ marginTop: 8 }}>Add or subtract days</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label>
            Starting date
            <input type="date" value={base} onChange={(event) => setBase(event.target.value)} />
          </label>
          <label>
            Days (±)
            <input inputMode="numeric" value={offset} onChange={(event) => setOffset(event.target.value)} />
          </label>
        </div>
        <p style={{ fontSize: 15, margin: "2px 0 14px" }}>
          {shifted ? `Lands on ${new Date(`${shifted}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}` : "—"}
        </p>
        <h2 style={{ marginTop: 8 }}>Age on a date</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label>
            Date of birth
            <input type="date" value={dob} onChange={(event) => setDob(event.target.value)} />
          </label>
          <label>
            On
            <input type="date" value={on} onChange={(event) => setOn(event.target.value)} />
          </label>
        </div>
        <p style={{ fontSize: 15, margin: "2px 0 0" }}>
          {age
            ? `${age.years} years, ${age.months} months, ${age.days} days · ${age.totalDays.toLocaleString()} days total`
            : dob
              ? "Pick a birth date on or before the second date."
              : "—"}
        </p>
      </section>
      <section className="panel result-panel">
        <h2>Countdown snapshot</h2>
        <p className="page-subtitle" style={{ margin: "0 0 10px" }}>
          Useful for deadlines, notice periods, leave days, and invoices.
        </p>
        <div className="file-row">
          <span>
            Between dates
            <small>{gap === null ? "Pick two dates" : `${Math.abs(gap)} days`}</small>
          </span>
        </div>
        <div className="file-row">
          <span>
            Deadline from today
            <small>{shifted ?? "Enter a valid date and days"}</small>
          </span>
        </div>
        <div className="file-row">
          <span>
            Exact age
            <small>{age ? `${age.years}y ${age.months}m ${age.days}d` : "Add a birth date"}</small>
          </span>
        </div>
        <p className="local-note">All maths happens offline in this tab.</p>
      </section>
    </div>
  )
}

function TextCleanupTool() {
  const notify = useNotify()
  const [text, setText] = useState("")
  const [mode, setMode] = useState<TextTransform>("trimLines")

  const output = transformText(text, mode)
  const stats = textStats(output)

  async function copyOutput() {
    try {
      await navigator.clipboard.writeText(output)
      notify("Cleaned text copied", "success")
    } catch {
      notify("Could not copy the text", "error")
    }
  }

  const modes: Array<[TextTransform, string]> = [
    ["upper", "UPPERCASE"],
    ["lower", "lowercase"],
    ["title", "Title Case"],
    ["sentence", "Sentence case"],
    ["slug", "slug-for-urls"],
    ["trimLines", "Tidy lines"],
  ]

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Paste text to clean</h2>
        <label>
          Input
          <textarea
            rows={12}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Paste anything: messy copied text, ALL CAPS rows, headings, or a paragraph."
          />
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {modes.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={mode === id ? "primary" : "text-button"}
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="local-note">Whitespace, case, and slugs are fixed in the browser.</p>
      </section>
      <section className="panel result-panel">
        <h2>Cleaned text</h2>
        <p className="muted" style={{ fontSize: 14, marginBottom: 10 }}>
          {stats.words} words · {stats.characters} characters · {stats.sentences} sentences ·{" "}
          {stats.readingMinutes} min read
        </p>
        <textarea rows={12} readOnly value={output} />
        <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
          <button type="button" className="primary" onClick={copyOutput} disabled={!output}>
            <ClipboardCopy size={16} /> Copy
          </button>
        </div>
      </section>
    </div>
  )
}

function FileHashTool() {
  const notify = useNotify()
  const [file, setFile] = useState<File | null>(null)
  const [algorithm, setAlgorithm] = useState<"SHA-1" | "SHA-256" | "SHA-384" | "SHA-512">("SHA-256")
  const [hash, setHash] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function compute() {
    if (!file) return
    setBusy(true)
    setError("")
    try {
      setHash(await digestFile(file, algorithm))
      notify("Hash computed", "success")
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not hash this file.")
    } finally {
      setBusy(false)
    }
  }

  async function copyHash() {
    try {
      await navigator.clipboard.writeText(hash)
      notify("Hash copied", "success")
    } catch {
      notify("Could not copy the hash", "error")
    }
  }

  return (
    <div className="tool-layout">
      <section className="panel input-panel">
        <h2>Check a file fingerprint</h2>
        <FileDrop
          accept="*/*"
          label="Drop any file"
          hint="Compare the hash with the one a sender published to confirm nothing changed."
          onFiles={(added) => {
            setFile(added[0] ?? null)
            setHash("")
            setError("")
          }}
        />
        {file && (
          <div className="file-row">
            <span>
              {file.name}
              <small>{formatBytes(file.size)}</small>
            </span>
            <button type="button" onClick={() => setFile(null)} aria-label="Remove file">
              <Trash2 size={16} />
            </button>
          </div>
        )}
        <label>
          Algorithm
          <select
            value={algorithm}
            onChange={(event) => setAlgorithm(event.target.value as typeof algorithm)}
          >
            <option value="SHA-256">SHA-256 · standard</option>
            <option value="SHA-384">SHA-384</option>
            <option value="SHA-512">SHA-512</option>
            <option value="SHA-1">SHA-1 · legacy only</option>
          </select>
        </label>
        <button type="button" className="primary" disabled={!file || busy} onClick={compute}>
          {busy ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
          {busy ? "Hashing…" : "Compute hash"}
        </button>
        {error && <p className="error">{error}</p>}
        <p className="local-note">The file is read on this device using the browser's crypto engine.</p>
      </section>
      <section className="panel result-panel">
        <h2>{algorithm} hash</h2>
        {hash ? (
          <div>
            <p style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13, overflowWrap: "anywhere", lineHeight: 1.7 }}>
              {hash}
            </p>
            <button type="button" className="text-button" style={{ marginTop: 12 }} onClick={copyHash}>
              <ClipboardCopy size={16} /> Copy hash
            </button>
          </div>
        ) : (
          <EmptyResult text="Drop a download and compare its hash to the published value to prove it arrived intact." />
        )}
      </section>
    </div>
  )
}

export default function EverydayToolPage({
  tool,
  initialFiles,
  navigate,
  onComplete,
}: {
  tool: Tool
  initialFiles?: File[]
  navigate?: (id: string) => void
  onComplete: (name: string) => void
}) {
  const family = toolFamilyFor(tool.id)
  const memberName = (id: string) => allTools.find((item) => item.id === id)?.name ?? id
  const switchRef = useRef<HTMLDivElement | null>(null)

  // Keep the active tab centered when the strip has to scroll horizontally.
  useEffect(() => {
    const wrap = switchRef.current
    const active = wrap?.querySelector<HTMLElement>(".tool-switch-option.active")
    if (!active) return
    const frame = requestAnimationFrame(() =>
      active.scrollIntoView({ inline: "center", block: "nearest" }),
    )
    return () => cancelAnimationFrame(frame)
  }, [tool.id])

  return (
    <div className="page-enter tool-page">
      {navigate && (
        <button
          type="button"
          className="back-to-workspace"
          onClick={() => navigate("overview")}
          aria-label="Back to workspace"
        >
          <ArrowLeft size={16} /> Back to workspace
        </button>
      )}
      <div className="eyebrow">
        <span>{tool.category}</span>
      </div>
      <h1>{tool.name}</h1>
      <p className="page-subtitle">{tool.description}</p>
      {family && navigate && (
        <div
          className="tool-switch"
          role="group"
          aria-label={`${family.label} tools`}
          ref={switchRef}
        >
          {family.members
            .filter((id) => allTools.some((item) => item.id === id))
            .map((id) => {
              const active = id === tool.id
              return (
                <button
                  key={id}
                  type="button"
                  className={active ? "tool-switch-option active" : "tool-switch-option"}
                  aria-pressed={active}
                  disabled={active}
                  onClick={() => navigate(id)}
                >
                  {memberName(id)}
                </button>
              )
            })}
        </div>
      )}
      {tool.id === "scan-to-pdf" && (
        <ScanToPdfTool initialFiles={initialFiles} onComplete={onComplete} />
      )}
      {tool.id === "image-compressor" && (
        <ImageCompressorTool initialFiles={initialFiles} onComplete={onComplete} />
      )}
      {tool.id === "resume-checker" && <ResumeCheckerTool />}
      {tool.id === "invoice-generator" && <InvoiceGeneratorTool onComplete={onComplete} />}
      {tool.id === "pdf-to-markdown" && <PdfToMarkdownTool onComplete={onComplete} />}
      {tool.id === "meeting-actions" && <MeetingActionsTool onComplete={onComplete} />}
      {tool.id === "qr-connect" && <QrConnectTool onComplete={onComplete} />}
      {tool.id === "unit-converter" && <UnitConverterTool />}
      {tool.id === "date-calculator" && <DateCalculatorTool />}
      {tool.id === "text-cleanup" && <TextCleanupTool />}
      {tool.id === "file-hash" && <FileHashTool />}
    </div>
  )
}





