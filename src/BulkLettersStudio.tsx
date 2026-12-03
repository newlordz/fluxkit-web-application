import { useEffect, useMemo, useRef, useState } from "react"
import type { DragEvent as ReactDragEvent } from "react"
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  LockKeyhole,
  Mail,
  Package,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  UploadCloud,
  Users,
  X,
} from "lucide-react"
import {
  autoMapFields,
  extractDocxTemplate,
  generateLetterBundle,
  missingFields,
  parseRecipientFile,
  previewParagraph,
  type GenerateOptions,
  type LetterBundle,
  type LetterTemplate,
  type RecipientSheet,
} from "./bulkLetters"
import {
  countReachable,
  detectEmailColumn,
  sendLettersByEmail,
  type LetterEmailSummary,
} from "./bulkEmail"
import { authHeaders } from "./sessionService"

interface BulkLettersStudioProps {
  onComplete: (name: string) => void
  currentUser?: { role?: string } | null
}

const STEPS = ["Recipients", "Letter & fields", "Review", "Generate"] as const
const UNMAPPED = "__unmapped__"

function readBytes(file: File): Promise<Uint8Array> {
  return file.arrayBuffer().then((buffer) => new Uint8Array(buffer))
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function downloadBytes(name: string, bytes: Uint8Array, mime: string) {
  const blob = new Blob([toArrayBuffer(bytes)], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = name
  anchor.rel = "noopener"
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export default function BulkLettersStudio({ onComplete, currentUser }: BulkLettersStudioProps) {
  const [step, setStep] = useState(0)
  const [sheet, setSheet] = useState<RecipientSheet | null>(null)
  const [template, setTemplate] = useState<LetterTemplate | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [search, setSearch] = useState("")
  const [formats, setFormats] = useState({ pdf: true, docx: true })
  const [combinedPdf, setCombinedPdf] = useState(true)
  const [pageSize, setPageSize] = useState<"a4" | "letter">("a4")
  const [fileNamePattern, setFileNamePattern] = useState("NSS Letter - {{Name}}")
  const [useLetterhead, setUseLetterhead] = useState(true)
  const [letterheadIndex, setLetterheadIndex] = useState(0)
  const [delivery, setDelivery] = useState<"download" | "email">("download")
  const [emailColumn, setEmailColumn] = useState("")
  const [emailSubject, setEmailSubject] = useState("")
  const [emailSenderName, setEmailSenderName] = useState("")
  const [emailReplyTo, setEmailReplyTo] = useState("")
  const [emailSummary, setEmailSummary] = useState<LetterEmailSummary | null>(null)
  const [mailStatus, setMailStatus] = useState<
    { state: "idle" | "checking" | "ready" | "unconfigured" | "error"; fromEmail?: string }
  >({ state: "idle" })
  const [mailRefresh, setMailRefresh] = useState(0)
  const [mailSetupOpen, setMailSetupOpen] = useState(false)
  const [mailKey, setMailKey] = useState("")
  const [mailFrom, setMailFrom] = useState("")
  const [mailSaving, setMailSaving] = useState(false)
  const [mailSetupError, setMailSetupError] = useState("")
  const [mailSetupNote, setMailSetupNote] = useState("")
  const [dragTarget, setDragTarget] = useState<"sheet" | "template" | null>(null)
  const [parsing, setParsing] = useState<"sheet" | "template" | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [bundle, setBundle] = useState<LetterBundle | null>(null)
  const [previewUrl, setPreviewUrl] = useState("")
  const sheetInput = useRef<HTMLInputElement | null>(null)
  const templateInput = useRef<HTMLInputElement | null>(null)

  const isAdmin = currentUser?.role === "admin" || currentUser?.role === "sub-admin"

  const fields = template?.fields ?? []
  const unmappedFields = fields.filter((field) => mapping[field] === undefined)
  const selectedIndexes = useMemo(
    () => Array.from(selected).sort((a, b) => a - b),
    [selected],
  )
  const reachability = sheet && emailColumn
    ? countReachable(sheet, selectedIndexes, emailColumn)
    : { reachable: 0, missing: 0 }
  const firstRow = sheet?.rows[selectedIndexes[0] ?? 0]
  const canReview = Boolean(sheet && template)
  const maxStep = !sheet ? 0 : !template ? 1 : selected.size === 0 ? 2 : 3
  const currentLetterhead = template?.images[letterheadIndex] ?? template?.images[0] ?? null
  const formatCount = (formats.pdf ? 1 : 0) + (formats.docx ? 1 : 0)

  const visibleRows = useMemo(() => {
    if (!sheet) return []
    const needle = search.trim().toLowerCase()
    return sheet.rows
      .map((values, index) => ({ values, index }))
      .filter(({ values }) =>
        !needle ||
        Object.values(values).some((value) => value.toLowerCase().includes(needle)),
      )
  }, [sheet, search])

  const duplicateWarning = useMemo(() => {
    if (!sheet) return ""
    const column = sheet.headers.find((header) =>
      /email|staff\s*(id|no)|employee\s*(id|no)/i.test(header),
    )
    if (!column) return ""
    const counts = new Map<string, number>()
    for (const row of sheet.rows) {
      const value = (row[column] ?? "").trim().toLowerCase()
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    const duplicates = Array.from(counts.values()).filter((count) => count > 1).length
    return duplicates
      ? `${duplicates} duplicate value${duplicates === 1 ? "" : "s"} in "${column}". Check your list before generating.`
      : ""
  }, [sheet])

  const confetti = useMemo(
    () =>
      Array.from({ length: 26 }, (_, index) => ({
        left: (index * 37 + 13) % 100,
        delay: (index % 9) * 0.11,
        hue: (index * 47) % 360,
        spin: (index * 73) % 360,
      })),
    [],
  )

  useEffect(() => {
    const image = template?.images[letterheadIndex] ?? template?.images[0]
    if (!image || !useLetterhead) {
      setPreviewUrl("")
      return undefined
    }
    const url = URL.createObjectURL(new Blob([toArrayBuffer(image.bytes)], { type: image.mime }))
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [template, letterheadIndex, useLetterhead])

  useEffect(() => {
    if (delivery !== "email" || !isAdmin || step !== 3) return undefined
    let cancelled = false
    setMailStatus({ state: "checking" })
    fetch("/api/db/letters", { headers: authHeaders() })
      .then(async (response) => {
        if (cancelled) return
        if (!response.ok) {
          setMailStatus({ state: "error" })
          return
        }
        const payload = await response.json().catch(() => null)
        if (cancelled) return
        setMailStatus(
          payload?.configured
            ? { state: "ready", fromEmail: payload.fromEmail || undefined }
            : { state: "unconfigured" },
        )
      })
      .catch(() => {
        if (!cancelled) setMailStatus({ state: "error" })
      })
    return () => {
      cancelled = true
    }
  }, [delivery, isAdmin, step, mailRefresh])

  async function handleSheetFile(file: File | undefined) {
    if (!file) return
    setError("")
    setParsing("sheet")
    try {
      const parsed = await parseRecipientFile(file.name, await readBytes(file))
      setSheet(parsed)
      setSelected(new Set(parsed.rows.map((_, index) => index)))
      setSearch("")
      setEmailColumn(detectEmailColumn(parsed) ?? "")
      if (!emailSubject) setEmailSubject("Your letter from the Ghana Ports and Harbours Authority")
      if (template) {
        const next = autoMapFields(template.fields, parsed.headers)
        setMapping(next)
      }
      setStep(1)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read that spreadsheet.")
    } finally {
      setParsing(null)
    }
  }

  async function handleTemplateFile(file: File | undefined) {
    if (!file) return
    setError("")
    setParsing("template")
    try {
      const parsed = await extractDocxTemplate(file.name, await readBytes(file))
      setTemplate(parsed)
      setLetterheadIndex(0)
      setMapping(autoMapFields(parsed.fields, sheet?.headers ?? []))
      if (parsed.fields.length > 0 && fileNamePattern === "NSS Letter - {{Name}}") {
        setFileNamePattern(`NSS Letter - {{${parsed.fields[0]}}}`)
      }
      if (sheet) setStep(2)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read that Word file.")
    } finally {
      setParsing(null)
    }
  }

  function chooseStep(next: number) {
    if (busy) return
    if (next < step) {
      setError("")
      setStep(next)
      return
    }
    if (next > maxStep) return
    if (next === 2 && unmappedFields.length > 0) {
      setError("Map every field from the letter to a spreadsheet column first.")
      return
    }
    setError("")
    setStep(next)
  }

  function toggleRow(index: number) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(sheet?.rows.map((_, index) => index) ?? []) : new Set())
  }

  function updateMapping(field: string, column: string) {
    setMapping((current) => {
      const next = { ...current }
      if (column === UNMAPPED) delete next[field]
      else next[field] = column
      return next
    })
  }

  async function startGeneration() {
    if (!sheet || !template || selectedIndexes.length === 0) return
    if (formatCount === 0) {
      setError("Choose DOCX, PDF, or both.")
      return
    }
    const options: GenerateOptions = {
      formats: [
        ...(formats.pdf ? (["pdf"] as const) : []),
        ...(formats.docx ? (["docx"] as const) : []),
      ],
      combinedPdf: combinedPdf && formats.pdf,
      pageSize,
      fileNamePattern,
      useLetterhead,
    }
    setError("")
    setBusy(true)
    setBundle(null)
    setProgress({ done: 0, total: selectedIndexes.length })
    await new Promise((resolve) => window.setTimeout(resolve, 40))
    try {
      const result = await generateLetterBundle(
        {
          sheet,
          template,
          mapping,
          rowIndexes: selectedIndexes,
          options,
        },
        (done, total) => setProgress({ done, total }),
      )
      setBundle(result)
      onComplete("Bulk Letters")
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong while merging.")
    } finally {
      setBusy(false)
    }
  }

  async function startEmailing() {
    if (!sheet || !template || selectedIndexes.length === 0) return
    if (!isAdmin) {
      setError("Sign in with an administrator account to email letters.")
      return
    }
    if (!emailColumn) {
      setError("Choose the column that holds email addresses.")
      return
    }
    if (!emailSubject.trim()) {
      setError("Add a subject line for the email.")
      return
    }
    if (reachability.reachable === 0) {
      setError("None of the selected rows have a valid email address in that column.")
      return
    }
    setError("")
    setBusy(true)
    setBundle(null)
    setEmailSummary(null)
    setProgress({ done: 0, total: selectedIndexes.length })
    await new Promise((resolve) => window.setTimeout(resolve, 40))
    try {
      const summary = await sendLettersByEmail(
        {
          sheet,
          template,
          mapping,
          rowIndexes: selectedIndexes,
          emailColumn,
          options: {
            subject: emailSubject,
            replyTo: emailReplyTo || undefined,
            senderName: emailSenderName || undefined,
            pageSize,
            useLetterhead,
            fileNamePattern,
          },
        },
        (done, total) => setProgress({ done, total }),
      )
      setEmailSummary(summary)
      onComplete("Bulk Letters")
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Something went wrong while sending.",
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveMailSetup() {
    const from = mailFrom.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) {
      setMailSetupError("Enter the sender address letters should come from.")
      return
    }
    if (!mailKey.trim() && mailStatus.state !== "ready") {
      setMailSetupError("Paste your Resend API key to turn email delivery on.")
      return
    }
    setMailSaving(true)
    setMailSetupError("")
    setMailSetupNote("")
    try {
      const response = await fetch("/api/db/letters", {
        method: "PUT",
        credentials: "same-origin",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ apiKey: mailKey.trim(), fromEmail: from }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || !payload?.ok) {
        setMailSetupError(payload?.error || "The mail service could not be configured.")
        return
      }
      setMailStatus({ state: "ready", fromEmail: payload.fromEmail || from })
      setMailKey("")
      setMailSetupOpen(false)
      setMailRefresh((count) => count + 1)
      setMailSetupNote(
        payload.source === "env"
          ? "Saved. Deployment environment variables still take precedence — remove them to use this sender."
          : payload.testDomain
            ? "Saved. Resend's test sender only reaches your own account email — verify the official domain before sending to staff."
            : `Email delivery is on. Letters send from ${payload.fromEmail || from}.`,
      )
    } catch {
      setMailSetupError("Could not reach the server. Check your connection and try again.")
    } finally {
      setMailSaving(false)
    }
  }

  function resetAll() {
    setStep(0)
    setSheet(null)
    setTemplate(null)
    setMapping({})
    setSelected(new Set())
    setSearch("")
    setBundle(null)
    setEmailSummary(null)
    setDelivery("download")
    setEmailColumn("")
    setMailStatus({ state: "idle" })
    setError("")
    setProgress({ done: 0, total: 0 })
    setFileNamePattern("NSS Letter - {{Name}}")
  }

  function rowLabel(values: Record<string, string>) {
    for (const column of Object.values(mapping)) {
      const value = values[column]
      if (value && value.trim()) return value
    }
    for (const header of sheet?.headers ?? []) {
      const value = values[header]
      if (value && value.trim()) return value
    }
    return "Recipient"
  }

  function dragProps(target: "sheet" | "template") {
    return {
      onDragOver: (event: ReactDragEvent) => {
        event.preventDefault()
        setDragTarget(target)
      },
      onDragLeave: () => setDragTarget((current) => (current === target ? null : current)),
      onDrop: (event: ReactDragEvent) => {
        event.preventDefault()
        setDragTarget(null)
        const file = event.dataTransfer.files?.[0]
        if (target === "sheet") void handleSheetFile(file)
        else void handleTemplateFile(file)
      },
    }
  }

  const renderRecipientsStep = () => (
    <section className="bulk-panel bulk-rise">
      <div className="bulk-panel-head">
        <span className="bulk-kicker"><Users size={14} aria-hidden="true" /> Step 1</span>
        <h3>Bring your recipient list</h3>
        <p>Upload the Excel sheet or CSV your office already keeps — one row per person.</p>
      </div>

      <div
        role="button"
        tabIndex={0}
        className={`bulk-drop${dragTarget === "sheet" ? " is-dragging" : ""}${sheet ? " has-file" : ""}`}
        onClick={() => sheetInput.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            sheetInput.current?.click()
          }
        }}
        {...dragProps("sheet")}
      >
        <span className="bulk-drop-icon"><FileSpreadsheet size={26} aria-hidden="true" /></span>
        <strong>{sheet ? "Drop a new list to replace this one" : "Drop your Excel or CSV here"}</strong>
        <span>or click to browse · .xlsx and .csv up to thousands of rows</span>
        {parsing === "sheet" && (
          <span className="bulk-parsing"><Loader2 className="spin" size={15} aria-hidden="true" /> Reading the sheet…</span>
        )}
      </div>

      {sheet && (
        <div className="bulk-summary bulk-pop">
          <div className="bulk-summary-file">
            <span className="bulk-summary-icon"><FileSpreadsheet size={18} aria-hidden="true" /></span>
            <div>
              <strong>{sheet.fileName}</strong>
              <small>{sheet.rows.length} recipients · {sheet.headers.length} columns</small>
            </div>
            <span className="bulk-pill">{sheet.format.toUpperCase()}</span>
          </div>
          <div className="bulk-table-wrap">
            <table className="bulk-table">
              <thead>
                <tr>
                  {sheet.headers.slice(0, 6).map((header) => <th key={header}>{header}</th>)}
                </tr>
              </thead>
              <tbody>
                {sheet.rows.slice(0, 4).map((row, index) => (
                  <tr key={index} style={{ animationDelay: `${index * 60}ms` }}>
                    {sheet.headers.slice(0, 6).map((header) => (
                      <td key={header}>{row[header] || "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bulk-chips">
            {sheet.headers.map((header) => <span className="bulk-chip" key={header}>{header}</span>)}
          </div>
        </div>
      )}

      <div className="bulk-tip">
        <Sparkles size={15} aria-hidden="true" />
        Name the columns like your letter fields — Name, Staff ID, Position, Department — and they will match automatically.
      </div>

      <div className="bulk-actions">
        <span />
        <button
          type="button"
          className="primary bulk-next"
          disabled={!sheet || parsing === "sheet"}
          onClick={() => chooseStep(1)}
        >
          Continue <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  )

  const renderTemplateStep = () => (
    <section className="bulk-panel bulk-rise">
      <div className="bulk-panel-head">
        <span className="bulk-kicker"><FileText size={14} aria-hidden="true" /> Step 2</span>
        <h3>Point the letter at your columns</h3>
        <p>
          Upload the official letter as .docx with placeholders such as
          <code>{" {{Name}} "}</code> or Word-style <code>«Name»</code>.
        </p>
      </div>

      <div
        role="button"
        tabIndex={0}
        className={`bulk-drop${dragTarget === "template" ? " is-dragging" : ""}${template ? " has-file" : ""}`}
        onClick={() => templateInput.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            templateInput.current?.click()
          }
        }}
        {...dragProps("template")}
      >
        <span className="bulk-drop-icon"><FileText size={26} aria-hidden="true" /></span>
        <strong>{template ? "Drop a different letter to replace this one" : "Drop the Word letter here"}</strong>
        <span>or click to browse · .docx only · letterhead and formatting are preserved</span>
        {parsing === "template" && (
          <span className="bulk-parsing"><Loader2 className="spin" size={15} aria-hidden="true" /> Reading the letter…</span>
        )}
      </div>

      {!template ? (
        <div className="bulk-tip">
          <Sparkles size={15} aria-hidden="true" />
          Type <code>{"{{Name}}"}</code> wherever the person's details should appear in Word, then upload it.
        </div>
      ) : (
        <>
          <div className="bulk-summary-file bulk-pop">
            <span className="bulk-summary-icon"><FileText size={18} aria-hidden="true" /></span>
            <div>
              <strong>{template.fileName}</strong>
              <small>{template.paragraphs.length} paragraphs · {fields.length} merge fields</small>
            </div>
            <span className="bulk-pill">DOCX</span>
          </div>

          {fields.length === 0 ? (
            <div className="bulk-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              No merge fields were found. Add tokens like <code>{"{{Name}}"}</code> in Word and upload again, or every letter will be identical.
            </div>
          ) : (
            <div className="bulk-map">
              <div className="bulk-map-head">
                <span>Field in letter</span>
                <span>Pull from column</span>
                <span>Sample</span>
              </div>
              {fields.map((field) => (
                <div className="bulk-map-row" key={field}>
                  <span className="bulk-field-chip">{`{{${field}}}`}</span>
                  <select
                    aria-label={`Column for ${field}`}
                    value={mapping[field] ?? UNMAPPED}
                    onChange={(event) => updateMapping(field, event.target.value)}
                  >
                    <option value={UNMAPPED}>Choose column…</option>
                    <option value="">Leave blank</option>
                    {(sheet?.headers ?? []).map((header) => (
                      <option key={header} value={header}>{header}</option>
                    ))}
                  </select>
                  <span className={mapping[field] ? "bulk-sample" : "bulk-sample is-empty"}>
                    {mapping[field] ? (firstRow?.[mapping[field]] || "—") : "Not mapped"}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="bulk-preview">
            <div className="bulk-paper">
              {previewUrl && <img src={previewUrl} alt="" className="bulk-paper-head" />}
              <div className="bulk-paper-inner">
                {template.paragraphs.slice(0, 45).map((paragraph, index) =>
                  paragraph.trim() === "" ? (
                    <p key={index} className="bulk-paper-gap">&nbsp;</p>
                  ) : (
                    <p key={index}>
                      {previewParagraph(paragraph, mapping, firstRow ?? {}).map((segment, position) =>
                        segment.status === "value" ? (
                          <mark className="bulk-insert" key={position}>{segment.text}</mark>
                        ) : segment.status === "empty" ? (
                          <span className="bulk-missing" key={position}>{segment.text}</span>
                        ) : segment.status === "unmapped" ? (
                          <span className="bulk-token" key={position}>{segment.text}</span>
                        ) : (
                          <span key={position}>{segment.text}</span>
                        ),
                      )}
                    </p>
                  ),
                )}
              </div>
            </div>
            <p className="bulk-preview-note">
              Preview for <strong>{firstRow ? rowLabel(firstRow) : "the first recipient"}</strong>.
              {template.paragraphs.length > 45 ? " The preview shows the first part of the letter." : ""}
            </p>
          </div>
        </>
      )}

      <div className="bulk-actions">
        <button type="button" className="text-button" onClick={() => chooseStep(0)}>
          <ArrowLeft size={16} aria-hidden="true" /> Back
        </button>
        <button
          type="button"
          className="primary bulk-next"
          disabled={!template || unmappedFields.length > 0 || parsing === "template"}
          onClick={() => chooseStep(2)}
        >
          Continue <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  )

  const renderReviewStep = () => (
    <section className="bulk-panel bulk-rise">
      <div className="bulk-panel-head">
        <span className="bulk-kicker"><Users size={14} aria-hidden="true" /> Step 3</span>
        <h3>Check who gets a letter</h3>
        <p>{selected.size} of {sheet?.rows.length ?? 0} recipients selected. Uncheck anyone who should not receive one.</p>
      </div>

      {duplicateWarning && (
        <div className="bulk-warning">
          <AlertTriangle size={16} aria-hidden="true" /> {duplicateWarning}
        </div>
      )}

      <div className="bulk-toolbar">
        <label className="bulk-search">
          <Search size={15} aria-hidden="true" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search names, departments, staff IDs…"
            aria-label="Search recipients"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label="Clear search">
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </label>
        <div className="bulk-toolbar-actions">
          <button type="button" className="text-button" onClick={() => toggleAll(true)}>Select all</button>
          <button type="button" className="text-button" onClick={() => toggleAll(false)}>Clear</button>
        </div>
      </div>

      <div className="bulk-list" role="group" aria-label="Recipients">
        {visibleRows.length === 0 ? (
          <p className="bulk-empty">No recipients match “{search}”.</p>
        ) : (
          visibleRows.map(({ values, index }, position) => {
            const missing = missingFields(mapping, values)
            const details = Object.values(mapping)
              .map((column) => values[column])
              .filter((value) => value && value.trim())
              .slice(0, 3)
              .join(" · ")
            return (
              <label
                key={index}
                className={`bulk-row${selected.has(index) ? " is-selected" : ""}`}
                style={{ animationDelay: `${Math.min(position, 14) * 28}ms` }}
              >
                <input
                  type="checkbox"
                  checked={selected.has(index)}
                  onChange={() => toggleRow(index)}
                />
                <span className="bulk-row-main">
                  <strong>{rowLabel(values)}</strong>
                  <small>{details || "No mapped details"}</small>
                </span>
                {missing.length > 0 && (
                  <span className="bulk-row-badge" title={`Missing: ${missing.join(", ")}`}>
                    {missing.length} missing
                  </span>
                )}
                <span className="bulk-row-index">{index + 1}</span>
              </label>
            )
          })
        )}
      </div>

      <div className="bulk-actions">
        <button type="button" className="text-button" onClick={() => chooseStep(1)}>
          <ArrowLeft size={16} aria-hidden="true" /> Back
        </button>
        <button
          type="button"
          className="primary bulk-next"
          disabled={selected.size === 0}
          onClick={() => chooseStep(3)}
        >
          Continue <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  )

  const renderDone = () => (
    <section className="bulk-panel bulk-done bulk-rise">
      <div className="bulk-confetti" aria-hidden="true">
        {confetti.map((piece, index) => (
          <i
            key={index}
            className="bulk-confetti-piece"
            style={{
              left: `${piece.left}%`,
              animationDelay: `${piece.delay}s`,
              background: `hsl(${piece.hue} 85% 62%)`,
              transform: `rotate(${piece.spin}deg)`,
            }}
          />
        ))}
      </div>
      <span className="bulk-done-icon"><CheckCircle2 size={34} aria-hidden="true" /></span>
      <h3>{bundle?.letterCount} letters are ready</h3>
      <p>
        {bundle?.fileCount} files packaged with a manifest. Download the ZIP, or grab the
        combined PDF if you are printing everything in one run.
      </p>
      <div className="bulk-done-stats">
        <span><Users size={15} aria-hidden="true" /> {bundle?.letterCount} recipients</span>
        <span><Package size={15} aria-hidden="true" /> {bundle?.fileCount} files</span>
        {formats.pdf && <span><Printer size={15} aria-hidden="true" /> PDF ready to print</span>}
        {formats.docx && <span><FileText size={15} aria-hidden="true" /> DOCX keeps your letterhead</span>}
      </div>
      <div className="bulk-done-actions">
        <button
          type="button"
          className="primary bulk-download"
          onClick={() => bundle && downloadBytes("NSS letters.zip", bundle.zipBytes, "application/zip")}
        >
          <Download size={17} aria-hidden="true" /> Download ZIP
        </button>
        {bundle?.combinedPdfBytes && (
          <button
            type="button"
            className="bulk-secondary"
            onClick={() =>
              bundle?.combinedPdfBytes &&
              downloadBytes("All letters (combined).pdf", bundle.combinedPdfBytes, "application/pdf")
            }
          >
            <Printer size={17} aria-hidden="true" /> Combined PDF
          </button>
        )}
        <button type="button" className="text-button" onClick={resetAll}>
          <RotateCcw size={16} aria-hidden="true" /> Start over
        </button>
      </div>
    </section>
  )

  const renderEmailDone = () => {
    if (!emailSummary) return null
    const summary = emailSummary
    const skippedOrFailed = summary.results.filter(
      (result) => result.status === "failed" || result.status === "skipped",
    )
    return (
      <section className="bulk-panel bulk-done bulk-rise">
        {!summary.dryRun && (
          <div className="bulk-confetti" aria-hidden="true">
            {confetti.map((piece, index) => (
              <i
                key={index}
                className="bulk-confetti-piece"
                style={{
                  left: `${piece.left}%`,
                  animationDelay: `${piece.delay}s`,
                  background: `hsl(${piece.hue} 85% 62%)`,
                  transform: `rotate(${piece.spin}deg)`,
                }}
              />
            ))}
          </div>
        )}
        <span className="bulk-done-icon"><CheckCircle2 size={34} aria-hidden="true" /></span>
        <h3>
          {summary.dryRun ? "Dry run complete" : `${summary.sent} letter${summary.sent === 1 ? "" : "s"} emailed`}
        </h3>
        <p>
          {summary.dryRun
            ? "The mail service is not configured yet, so nothing was sent. Your letters were checked and are ready to send once the sender address is set up."
            : "Every letter was rendered from your Word file on this device and delivered as its own PDF attachment."}
        </p>
        <div className="bulk-done-stats">
          <span><Mail size={15} aria-hidden="true" /> {summary.dryRun ? `${summary.results.length} checked` : `${summary.sent} sent`}</span>
          {summary.failed > 0 && <span><AlertTriangle size={15} aria-hidden="true" /> {summary.failed} failed</span>}
          {summary.skipped > 0 && <span><X size={15} aria-hidden="true" /> {summary.skipped} skipped</span>}
        </div>
        {skippedOrFailed.length > 0 && (
          <ul className="bulk-email-problems">
            {skippedOrFailed.slice(0, 10).map((result, index) => (
              <li key={`${result.email}-${index}`}>
                <strong>{result.email || result.name}</strong>
                <span>{result.status === "skipped" ? "Skipped" : "Failed"}{result.error ? `: ${result.error}` : ""}</span>
              </li>
            ))}
            {skippedOrFailed.length > 10 && (
              <li className="bulk-email-problems-more">
                and {skippedOrFailed.length - 10} more…
              </li>
            )}
          </ul>
        )}
        <div className="bulk-done-actions">
          <button type="button" className="text-button" onClick={resetAll}>
            <RotateCcw size={16} aria-hidden="true" /> Start over
          </button>
        </div>
      </section>
    )
  }

  const renderWorking = () => {
    const emailing = delivery === "email"
    const percentage = progress.total > 0
      ? Math.round((progress.done / progress.total) * 100)
      : 0
    return (
      <section className="bulk-panel bulk-working bulk-rise" aria-live="polite">
        <div className="bulk-stack" aria-hidden="true">
          <span /><span /><span />
        </div>
        <h3>{emailing ? "Sending your letters" : "Merging your letters"}</h3>
        <p>
          {emailing
            ? `Letter ${progress.done} of ${progress.total} · letters are built on this device and sent through your mail service.`
            : `Letter ${progress.done} of ${progress.total} · everything is happening on this device.`}
        </p>
        <div className="bulk-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage}>
          <span style={{ width: `${percentage}%` }} />
        </div>
        <strong className="bulk-percentage">{percentage}%</strong>
      </section>
    )
  }

  const renderGenerateStep = () => {
    if (emailSummary) return renderEmailDone()
    if (bundle) return renderDone()
    if (busy) return renderWorking()
    const estimatedFiles = selectedIndexes.length * formatCount + (combinedPdf && formats.pdf ? 1 : 0)
    const emailReady =
      isAdmin &&
      Boolean(emailColumn) &&
      emailSubject.trim().length > 0 &&
      reachability.reachable > 0
    return (
      <section className="bulk-panel bulk-rise">
        <div className="bulk-panel-head">
          <span className="bulk-kicker"><Sparkles size={14} aria-hidden="true" /> Step 4</span>
          <h3>Choose the output</h3>
          <p>
            {selectedIndexes.length} letters will be created. Download them as files, or email
            each person their own letter.
          </p>
        </div>

        <div className="bulk-options">
          <div className="bulk-option-group">
            <span className="bulk-option-label">Send letters by</span>
            <div className="bulk-toggle-row">
              <button
                type="button"
                aria-pressed={delivery === "download"}
                className={`bulk-toggle${delivery === "download" ? " is-on" : ""}`}
                onClick={() => setDelivery("download")}
              >
                <Download size={16} aria-hidden="true" /> Download ZIP
              </button>
              <button
                type="button"
                aria-pressed={delivery === "email"}
                className={`bulk-toggle${delivery === "email" ? " is-on" : ""}`}
                onClick={() => setDelivery("email")}
              >
                <Mail size={16} aria-hidden="true" /> Email recipients
              </button>
            </div>
            {delivery === "email" && !isAdmin && (
              <p className="bulk-option-hint">
                Emailing letters needs an administrator account. Sign in with one, or switch
                back to Download ZIP.
              </p>
            )}
          </div>

          {delivery === "email" && (
            <div className="bulk-email-config">
              {isAdmin && mailStatus.state !== "idle" && (
                <div className="bulk-mail-block">
                  <p className={`bulk-mail-status is-${mailStatus.state}`}>
                    {mailStatus.state === "checking" && "Checking the mail service…"}
                    {mailStatus.state === "ready" && (
                      <>
                        Mail service ready — letters send from{" "}
                        <strong>{mailStatus.fromEmail || "the configured sender"}</strong>.
                      </>
                    )}
                    {mailStatus.state === "unconfigured" && (
                      "The mail service is not configured yet. Letters are rendered and checked, but nothing is sent until a sender address and key are saved."
                    )}
                    {mailStatus.state === "error" && (
                      "Could not check the mail service just now. If it is configured, sending still works."
                    )}
                  </p>
                  {mailSetupNote && <p className="bulk-mail-note">{mailSetupNote}</p>}
                  {mailStatus.state !== "checking" && (
                    mailSetupOpen ? (
                      <div className="bulk-mail-setup">
                        <div className="bulk-option-group">
                          <label className="bulk-option-label" htmlFor="bulk-mail-key">
                            Resend API key
                          </label>
                          <input
                            id="bulk-mail-key"
                            type="password"
                            autoComplete="off"
                            spellCheck={false}
                            className="bulk-text-input"
                            value={mailKey}
                            onChange={(event) => setMailKey(event.target.value)}
                            placeholder={
                              mailStatus.state === "ready" ? "Leave blank to keep the saved key" : "re_…"
                            }
                          />
                        </div>
                        <div className="bulk-option-group">
                          <label className="bulk-option-label" htmlFor="bulk-mail-from">
                            Sender address
                          </label>
                          <input
                            id="bulk-mail-from"
                            type="email"
                            className="bulk-text-input"
                            value={mailFrom}
                            onChange={(event) => setMailFrom(event.target.value)}
                            placeholder="letters@gpha.com.gh"
                          />
                          <p className="bulk-option-hint">
                            The domain must be verified in Resend, and the key needs permission to
                            send. Both are stored on the server and never shown again.
                          </p>
                        </div>
                        {mailSetupError && (
                          <p className="bulk-mail-error" role="alert">
                            <AlertTriangle size={14} aria-hidden="true" /> {mailSetupError}
                          </p>
                        )}
                        <div className="bulk-mail-actions">
                          <button
                            type="button"
                            className="primary"
                            disabled={mailSaving}
                            onClick={() => void saveMailSetup()}
                          >
                            {mailSaving ? (
                              <>
                                <Loader2 className="spin" size={15} aria-hidden="true" /> Checking
                                with Resend…
                              </>
                            ) : (
                              "Test & save"
                            )}
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            disabled={mailSaving}
                            onClick={() => {
                              setMailSetupOpen(false)
                              setMailSetupError("")
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="text-button bulk-mail-open"
                        onClick={() => {
                          setMailSetupOpen(true)
                          setMailSetupError("")
                          setMailSetupNote("")
                          setMailFrom(mailStatus.fromEmail || "")
                        }}
                      >
                        {mailStatus.state === "ready"
                          ? "Change sender or key"
                          : "Set up email delivery"}
                      </button>
                    )
                  )}
                </div>
              )}
              <div className="bulk-option-group">
                <label className="bulk-option-label" htmlFor="bulk-email-column">
                  Email column
                </label>
                <select
                  id="bulk-email-column"
                  className="bulk-select"
                  value={emailColumn}
                  onChange={(event) => setEmailColumn(event.target.value)}
                >
                  <option value="">Choose the column with email addresses…</option>
                  {sheet?.headers.map((header) => (
                    <option key={header} value={header}>{header}</option>
                  ))}
                </select>
                <p className="bulk-option-hint">
                  {emailColumn ? (
                    reachability.missing > 0 ? (
                      <>
                        <strong>{reachability.reachable}</strong> of {selectedIndexes.length}{" "}
                        selected recipients have a valid address here.{" "}
                        <strong>{reachability.missing}</strong> will be skipped.
                      </>
                    ) : (
                      <>
                        All {reachability.reachable} selected recipients have a valid address
                        in "{emailColumn}".
                      </>
                    )
                  ) : (
                    "Pick the spreadsheet column that holds each person's email address."
                  )}
                </p>
              </div>

              <div className="bulk-option-group">
                <label className="bulk-option-label" htmlFor="bulk-email-subject">
                  Subject line
                </label>
                <input
                  id="bulk-email-subject"
                  className="bulk-text-input"
                  value={emailSubject}
                  maxLength={150}
                  onChange={(event) => setEmailSubject(event.target.value)}
                  placeholder="Your letter from the Ghana Ports and Harbours Authority"
                />
              </div>

              <div className="bulk-email-split">
                <div className="bulk-option-group">
                  <label className="bulk-option-label" htmlFor="bulk-email-sender">
                    Sender name <small>(optional)</small>
                  </label>
                  <input
                    id="bulk-email-sender"
                    className="bulk-text-input"
                    value={emailSenderName}
                    onChange={(event) => setEmailSenderName(event.target.value)}
                    placeholder="HR Department"
                  />
                </div>
                <div className="bulk-option-group">
                  <label className="bulk-option-label" htmlFor="bulk-email-reply">
                    Reply-to address <small>(optional)</small>
                  </label>
                  <input
                    id="bulk-email-reply"
                    type="email"
                    className="bulk-text-input"
                    value={emailReplyTo}
                    onChange={(event) => setEmailReplyTo(event.target.value)}
                    placeholder="hr@gpha.com.gh"
                  />
                </div>
              </div>
            </div>
          )}

          {delivery === "download" && (
            <div className="bulk-option-group">
              <span className="bulk-option-label">Format</span>
              <div className="bulk-toggle-row">
                <button
                  type="button"
                  aria-pressed={formats.pdf}
                  className={`bulk-toggle${formats.pdf ? " is-on" : ""}`}
                  onClick={() => {
                    if (formats.pdf && !formats.docx) return
                    setFormats((current) => ({ ...current, pdf: !current.pdf }))
                  }}
                >
                  <Printer size={16} aria-hidden="true" /> PDF
                </button>
                <button
                  type="button"
                  aria-pressed={formats.docx}
                  className={`bulk-toggle${formats.docx ? " is-on" : ""}`}
                  onClick={() => {
                    if (formats.docx && !formats.pdf) return
                    setFormats((current) => ({ ...current, docx: !current.docx }))
                  }}
                >
                  <FileText size={16} aria-hidden="true" /> Word (DOCX)
                </button>
              </div>
            </div>
          )}

          {(delivery === "email" || formats.pdf) && (
            <div className="bulk-option-group">
              <span className="bulk-option-label">Paper</span>
              <div className="bulk-toggle-row">
                {(["a4", "letter"] as const).map((size) => (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={pageSize === size}
                    className={`bulk-toggle${pageSize === size ? " is-on" : ""}`}
                    onClick={() => setPageSize(size)}
                  >
                    {size === "a4" ? "A4" : "Letter"}
                  </button>
                ))}
              </div>
            </div>
          )}

          {delivery === "download" && (
            <label className="bulk-option-group bulk-check">
              <input
                type="checkbox"
                checked={combinedPdf && formats.pdf}
                disabled={!formats.pdf}
                onChange={(event) => setCombinedPdf(event.target.checked)}
              />
              <span>
                <strong>Add a combined PDF</strong>
                <small>One file with every letter — easiest for a single print run.</small>
              </span>
            </label>
          )}

          {template?.images.length ? (
            <div className="bulk-option-group">
              <span className="bulk-option-label">PDF letterhead</span>
              <label className="bulk-check">
                <input
                  type="checkbox"
                  checked={useLetterhead}
                  onChange={(event) => setUseLetterhead(event.target.checked)}
                />
                <span>
                  <strong>Use the image from your Word file</strong>
                  <small>The DOCX always keeps its own letterhead regardless of this setting.</small>
                </span>
              </label>
              {useLetterhead && template.images.length > 1 && (
                <div className="bulk-toggle-row">
                  {template.images.map((image, index) => (
                    <button
                      key={image.name}
                      type="button"
                      aria-pressed={letterheadIndex === index}
                      className={`bulk-toggle${letterheadIndex === index ? " is-on" : ""}`}
                      onClick={() => setLetterheadIndex(index)}
                    >
                      Image {index + 1}
                    </button>
                  ))}
                </div>
              )}
              {currentLetterhead && previewUrl && (
                <img src={previewUrl} alt="Letterhead preview" className="bulk-letterhead-preview" />
              )}
            </div>
          ) : null}

          <div className="bulk-option-group">
            <label className="bulk-option-label" htmlFor="bulk-filename">
              {delivery === "email" ? "Attachment file name" : "File name pattern"}
            </label>
            <input
              id="bulk-filename"
              className="bulk-text-input"
              value={fileNamePattern}
              onChange={(event) => setFileNamePattern(event.target.value)}
              placeholder="NSS Letter - {{Name}}"
            />
            <div className="bulk-chips bulk-chips-tight">
              {fields.map((field) => (
                <button
                  key={field}
                  type="button"
                  className="bulk-chip bulk-chip-button"
                  onClick={() => setFileNamePattern((pattern) => `${pattern} {{${field}}}`)}
                >
                  + {field}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bulk-estimate">
          <Layers size={16} aria-hidden="true" />
          {delivery === "email" ? (
            <span>
              <strong>{reachability.reachable} letters</strong> sent by email ·
              {" "}{reachability.missing} without a valid address will be skipped · PDF attachment
            </span>
          ) : (
            <span>
              <strong>{estimatedFiles} files</strong> in one ZIP · {selectedIndexes.length} letters ·
              manifest included
            </span>
          )}
        </div>

        <div className="bulk-actions">
          <button type="button" className="text-button" onClick={() => chooseStep(2)}>
            <ArrowLeft size={16} aria-hidden="true" /> Back
          </button>
          {delivery === "email" ? (
            <button
              type="button"
              className="primary bulk-generate"
              disabled={!emailReady}
              onClick={() => void startEmailing()}
            >
              <Mail size={17} aria-hidden="true" /> Email {reachability.reachable} letters
            </button>
          ) : (
            <button type="button" className="primary bulk-generate" onClick={() => void startGeneration()}>
              <Mail size={17} aria-hidden="true" /> Generate {selectedIndexes.length} letters
            </button>
          )}
        </div>
      </section>
    )
  }

  return (
    <div className="bulk-studio">
      <input
        ref={sheetInput}
        type="file"
        accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="bulk-visually-hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          void handleSheetFile(file)
          event.target.value = ""
        }}
      />
      <input
        ref={templateInput}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="bulk-visually-hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          void handleTemplateFile(file)
          event.target.value = ""
        }}
      />

      <header className="bulk-hero">
        <span className="bulk-hero-badge"><Mail size={14} aria-hidden="true" /> MAIL MERGE</span>
        <h2>Bulk Letters</h2>
        <p>
          One Word letter, one Excel list — a personal, print-ready letter for every member
          of staff, without sending them one by one.
        </p>
        <div className="bulk-hero-points">
          <span><Check size={14} aria-hidden="true" /> Keeps your letterhead</span>
          <span><Check size={14} aria-hidden="true" /> PDF and Word output</span>
          <span><Check size={14} aria-hidden="true" /> Works offline</span>
        </div>
      </header>

      <nav className="bulk-steps" aria-label="Bulk letters steps">
        {STEPS.map((label, index) => {
          const reachable = index <= maxStep || index < step
          const active = index === step
          const complete = index < step
          return (
            <button
              key={label}
              type="button"
              className={`bulk-step${active ? " is-active" : ""}${complete ? " is-complete" : ""}`}
              disabled={busy || !reachable}
              aria-current={active ? "step" : undefined}
              onClick={() => chooseStep(index)}
            >
              <span className="bulk-step-dot">
                {complete ? <Check size={13} aria-hidden="true" /> : index + 1}
              </span>
              <span>{label}</span>
            </button>
          )
        })}
      </nav>

      {error && (
        <div className="bulk-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" /> {error}
        </div>
      )}

      <div className="bulk-stage" key={step}>
        {step === 0 && renderRecipientsStep()}
        {step === 1 && renderTemplateStep()}
        {step === 2 && (canReview ? renderReviewStep() : renderRecipientsStep())}
        {step === 3 && renderGenerateStep()}
      </div>

      <p className="bulk-privacy">
        <LockKeyhole size={14} aria-hidden="true" />
        {delivery === "email" && step === 3
          ? "Letters are built on this device. Email delivery only sends each finished PDF as an attachment through the site's mail service — your spreadsheet is never stored."
          : "The list, the letter, and every generated file stay on this device. Nothing is uploaded."}
      </p>
    </div>
  )
}
