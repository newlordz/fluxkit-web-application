import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import {
  Check,
  ClipboardList,
  Copy,
  Download,
  Loader2,
  PenLine,
  Plus,
  RefreshCw,
  Redo2,
  Send,
  ShieldCheck,
  Trash2,
  Type as TypeIcon,
  Undo2,
  UploadCloud,
  Users,
  X,
} from "lucide-react"
import { cachedSigningLinks, rememberSigningLinks } from "./esignLinkCache"
import { dismissSigningRequest, getDismissedRequestIds } from "./esignDismissed"
import { clearSignDraft, findAccountDraftOutsideScope, loadSignDraft, saveSignDraft } from "./esignDraftStore"
import {
  cancelSigningRequest,
  downloadSignedDocument,
  listSigningRequests,
  retryFinalizeSigningRequest,
  sendSigningRequest,
  type SigningLink,
  type SigningRequestSummary,
} from "./esignService"
import { renderPdfPageToDataUrl } from "./pdfEngine"
import {
  applySignatures,
  deriveInitials,
  FIELD_SIZES,
  MAX_PDF_PAGES,
  MIN_FIELD_HEIGHT,
  MIN_FIELD_WIDTH,
  nudgePlacement,
  readPdfPageSizes,
  sha256Hex,
  type ApplySignaturesResult,
  type NudgeAction,
  type SignatureFieldType,
  type SignatureMethod,
  type SignaturePlacement,
  type SignerRecord,
  type SignerSubmission,
} from "../shared/signatureEngine"

interface SignStudioProps {
  onComplete: (name: string) => void
  initialFile?: File
  /** Present when signed in; sending links and listing sent documents need it. */
  signedIn?: boolean
  /** Opens another tool with the signed PDF already staged. */
  navigate?: (id: string, initialFiles?: File[]) => void
}

const STEPS = ["Signers", "Place fields", "Sign", "Finish"] as const
const FIELD_LABELS: Record<SignatureFieldType, string> = {
  signature: "Signature",
  initials: "Initials",
  date: "Date",
  text: "Text",
}
const FIELD_TAGS: Record<SignatureFieldType, string> = { signature: "S", initials: "I", date: "D", text: "T" }
const ARROW_ACTIONS: Record<string, NudgeAction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
}

function signerLabel(signer: SignerRecord, fallback = "Signer"): string {
  return signer.name.trim() || signer.email.trim() || fallback
}
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

function uid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function dataUrlToBytes(dataUrl: string): Uint8Array | undefined {
  const base64 = dataUrl.split(",")[1]
  if (!base64) return undefined
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function renderTypedSignature(name: string, color: string): Uint8Array | undefined {
  const canvas = document.createElement("canvas")
  canvas.width = 760
  canvas.height = 240
  const ctx = canvas.getContext("2d")
  if (!ctx) return undefined
  const label = name.trim().slice(0, 60)
  const family = '"Segoe Script", "Brush Script MT", "Snell Roundhand", cursive'
  let size = 108
  ctx.font = `italic ${size}px ${family}`
  while (size > 34 && ctx.measureText(label).width > canvas.width - 40) {
    size -= 4
    ctx.font = `italic ${size}px ${family}`
  }
  ctx.fillStyle = color
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(label, canvas.width / 2, canvas.height / 2)
  return dataUrlToBytes(canvas.toDataURL("image/png"))
}

function trimCanvasInk(canvas: HTMLCanvasElement): Uint8Array | undefined {
  const ctx = canvas.getContext("2d")
  if (!ctx) return undefined
  const { width, height } = canvas
  const data = ctx.getImageData(0, 0, width, height).data
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] === 0) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX || maxY < minY) return undefined
  const pad = Math.round(Math.max(4, Math.min(width, height) * 0.03))
  const left = Math.max(0, minX - pad)
  const top = Math.max(0, minY - pad)
  const right = Math.min(width, maxX + pad)
  const bottom = Math.min(height, maxY + pad)
  const out = document.createElement("canvas")
  out.width = right - left
  out.height = bottom - top
  const outCtx = out.getContext("2d")
  if (!outCtx) return undefined
  outCtx.drawImage(canvas, left, top, out.width, out.height, 0, 0, out.width, out.height)
  return dataUrlToBytes(out.toDataURL("image/png"))
}

function downloadBytes(name: string, bytes: Uint8Array, mime: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type: mime })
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

export default function SignStudio({ onComplete, initialFile, signedIn = false, navigate }: SignStudioProps) {
  const [file, setFile] = useState<File | null>(null)
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [pages, setPages] = useState<{ width: number; height: number }[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const [originalHash, setOriginalHash] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [step, setStep] = useState(0)
  const [signers, setSigners] = useState<SignerRecord[]>([])
  const [draftName, setDraftName] = useState("")
  const [draftEmail, setDraftEmail] = useState("")
  const [activeSignerId, setActiveSignerId] = useState("")
  const [activeType, setActiveType] = useState<SignatureFieldType>("signature")
  const [placements, setPlacements] = useState<SignaturePlacement[]>([])
  const [pastPlacements, setPastPlacements] = useState<SignaturePlacement[][]>([])
  const [futurePlacements, setFuturePlacements] = useState<SignaturePlacement[][]>([])
  const [selectedFieldId, setSelectedFieldId] = useState("")
  const [drawPreview, setDrawPreview] = useState<{
    pageIndex: number
    xPct: number
    yPct: number
    widthPct: number
    heightPct: number
  } | null>(null)
  const drawRef = useRef<{
    pageIndex: number
    startX: number
    startY: number
    rect: DOMRect
    pageWidth: number
    pageHeight: number
    moved: boolean
  } | null>(null)
  const resizeRef = useRef<{
    fieldId: string
    startX: number
    startY: number
    startWidthPct: number
    startHeightPct: number
    startPlacements: SignaturePlacement[]
    moved: boolean
    pageWidth: number
    pageHeight: number
    xPct: number
    yPct: number
    rect: DOMRect
  } | null>(null)
  const [signIndex, setSignIndex] = useState(0)
  const [method, setMethod] = useState<SignatureMethod>("draw")
  const [typedName, setTypedName] = useState("")
  const [ink, setInk] = useState("#1e293b")
  const [hasInk, setHasInk] = useState(false)
  const [initials, setInitials] = useState("")
  const [textValues, setTextValues] = useState<Record<string, string>>({})
  const [submissions, setSubmissions] = useState<SignerSubmission[]>([])
  const [result, setResult] = useState<ApplySignaturesResult | null>(null)
  const [resultUrl, setResultUrl] = useState("")
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)
  const padRef = useRef<HTMLCanvasElement | null>(null)
  const drawing = useRef(false)
  const [sentLinks, setSentLinks] = useState<SigningLink[] | null>(null)
  const [sendPanel, setSendPanel] = useState(false)
  const [sendEmails, setSendEmails] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)
  const [requests, setRequests] = useState<SigningRequestSummary[]>([])
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [requestsBusy, setRequestsBusy] = useState(false)
  const [requestsError, setRequestsError] = useState("")
  const [restoredDraft, setRestoredDraft] = useState(false)
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => getDismissedRequestIds())
  const [accountDraft, setAccountDraft] = useState<{ savedAt: number } | null>(null)
  const [showRemoved, setShowRemoved] = useState(false)
  const pickedFileRef = useRef(false)

  function bytesToBase64(data: Uint8Array): string {
    let binary = ""
    const chunk = 0x8000
    for (let index = 0; index < data.length; index += chunk) {
      binary += String.fromCharCode(...data.subarray(index, index + chunk))
    }
    return btoa(binary)
  }

  async function refreshRequests() {
    if (!signedIn) return
    setRequestsBusy(true)
    try {
      setRequests(await listSigningRequests())
      setRequestsError("")
    } catch (err) {
      // Keep the previous list, but say why it might be stale.
      setRequestsError(err instanceof Error ? err.message : "Sent documents could not be refreshed.")
    } finally {
      setRequestsBusy(false)
    }
  }

  function openSendPanel() {
    if (!signedIn) {
      setError("Sign in to send this document for signature.")
      return
    }
    if (!signers.length || !placements.length) {
      setError("Add a signer and place at least one field first.")
      return
    }
    setSendEmails(Object.fromEntries(signers.map((signer) => [signer.id, signer.email || ""])))
    setSendPanel(true)
    setError("")
  }

  async function createLinks() {
    if (!bytes || !file || sending) return
    const missing = signers.filter(
      (signer) => !EMAIL_SHAPE.test((sendEmails[signer.id] || signer.email || "").trim()),
    )
    if (missing.length) {
      setError("Every signer needs a valid email address.")
      return
    }
    setSending(true)
    setError("")
    try {
      const result = await sendSigningRequest({
        documentName: file.name,
        pdfBase64: bytesToBase64(bytes),
        signers: signers.map((signer) => ({
          id: signer.id,
          name: signer.name,
          email: (sendEmails[signer.id] || signer.email || "").trim(),
        })),
        placements,
      })
      setSentLinks(result.links)
      rememberSigningLinks({
        requestId: result.requestId,
        documentName: file.name,
        expiresAt: result.expiresAt,
        links: result.links,
      })
      void refreshRequests()
    } catch (err) {
      setError(err instanceof Error ? err.message : "The signing links could not be created.")
    } finally {
      setSending(false)
    }
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      setError("Copy the link from the field manually.")
    }
  }

  function toggleRequests() {
    const next = !requestsOpen
    setRequestsOpen(next)
    if (next) void refreshRequests()
  }

  const signingSequence = signers.filter((signer) => placements.some((field) => field.signerId === signer.id))
  const currentSigner = signingSequence[signIndex] ?? null
  const currentFields = currentSigner
    ? placements.filter((field) => field.signerId === currentSigner.id)
    : []
  const currentTextFields = currentFields.filter((field) => field.type === "text")
  const selectedField = placements.find((field) => field.id === selectedFieldId) ?? null

  async function loadFile(nextFile: File) {
    pickedFileRef.current = true
    if (!/\.pdf$/i.test(nextFile.name) && nextFile.type !== "application/pdf") {
      setError("Choose a PDF file to sign.")
      return
    }
    setLoading(true)
    setError("")
    setRestoredDraft(false)
    setPreviews([])
    setSendPanel(false)
    setSentLinks(null)
    setPlacements([])
    setPastPlacements([])
    setFuturePlacements([])
    setSelectedFieldId("")
    setDrawPreview(null)
    try {
      const array = new Uint8Array(await nextFile.arrayBuffer())
      const sizes = await readPdfPageSizes(array)
      if (!sizes.length) throw new Error("This PDF has no pages.")
      if (sizes.length > MAX_PDF_PAGES) throw new Error(`Choose a PDF with ${MAX_PDF_PAGES} pages or fewer.`)
      setFile(nextFile)
      setBytes(array)
      setPages(sizes)
      setOriginalHash(await sha256Hex(array))
      setPreviews(new Array(sizes.length).fill(""))
      setStep(0)
      for (let index = 0; index < sizes.length; index += 1) {
        const preview = await renderPdfPageToDataUrl(array, index + 1, 1.1)
        setPreviews((prev) => {
          const next = [...prev]
          next[index] = preview ?? ""
          return next
        })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "This PDF could not be read.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (initialFile) void loadFile(initialFile)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile])

  useEffect(() => {
    if (initialFile) return
    let cancelled = false
    void (async () => {
      const draft = await loadSignDraft()
      if (cancelled || pickedFileRef.current) return
      if (!draft) {
        const accountDraft = await findAccountDraftOutsideScope()
        if (!cancelled && !pickedFileRef.current) setAccountDraft(accountDraft)
        return
      }
      setLoading(true)
      const placements = draft.placements.filter((field) =>
        draft.signers.some((signer) => signer.id === field.signerId),
      )
      const fileBytes = new Uint8Array(draft.bytes.length)
      fileBytes.set(draft.bytes)
      const restoredFile = new File([fileBytes.buffer], draft.fileName, { type: "application/pdf" })
      setFile(restoredFile)
      setBytes(draft.bytes)
      setPages(draft.pages)
      setSigners(draft.signers)
      setPlacements(placements)
      setActiveSignerId(placements[0]?.signerId || draft.signers[0]?.id || "")
      setStep(placements.length ? 1 : 0)
      setRestoredDraft(true)
      try {
        const [hash, rendered] = await Promise.all([
          sha256Hex(draft.bytes),
          Promise.all(draft.pages.map((_, index) => renderPdfPageToDataUrl(draft.bytes, index + 1, 1.1))),
        ])
        if (cancelled) return
        setOriginalHash(hash)
        setPreviews(rendered.map((preview) => preview ?? ""))
      } catch {}
      if (!cancelled) setLoading(false)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!bytes || !file) return
    const timer = window.setTimeout(() => {
      void saveSignDraft({
        fileName: file.name,
        bytes,
        pages,
        signers,
        placements,
        savedAt: Date.now(),
      })
    }, 400)
    return () => window.clearTimeout(timer)
  }, [bytes, file, pages, signers, placements])

  useEffect(() => {
    if (signedIn) void refreshRequests()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn])

  useEffect(() => {
    if (!signedIn) return
    // Signers usually finish in another tab; refresh on return and poll while the list is open.
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refreshRequests()
    }
    const timer = requestsOpen ? window.setInterval(refreshIfVisible, 20000) : 0
    document.addEventListener("visibilitychange", refreshIfVisible)
    window.addEventListener("focus", refreshIfVisible)
    return () => {
      if (timer) window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refreshIfVisible)
      window.removeEventListener("focus", refreshIfVisible)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestsOpen, signedIn])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (step !== 1 || sendPanel) return
      const target = event.target
      if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable=true]")) return
      const key = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (key === "z" && !event.shiftKey) {
          event.preventDefault()
          undoPlacements()
        } else if (key === "y" || (key === "z" && event.shiftKey)) {
          event.preventDefault()
          redoPlacements()
        }
        return
      }
      if (event.key === "Escape" && selectedFieldId) {
        setSelectedFieldId("")
        return
      }
      const action = ARROW_ACTIONS[event.key]
      if (!action || !selectedFieldId) return
      const field = placements.find((item) => item.id === selectedFieldId)
      const page = field ? pages[field.pageIndex] : undefined
      if (!field || !page) return
      event.preventDefault()
      const resized = nudgePlacement(field, action, page.width, page.height, event.shiftKey ? 0.01 : 0.005, event.shiftKey)
      const unchanged =
        resized.xPct === field.xPct &&
        resized.yPct === field.yPct &&
        resized.widthPct === field.widthPct &&
        resized.heightPct === field.heightPct
      if (unchanged) return
      commitPlacements(placements.map((item) => (item.id === field.id ? resized : item)))
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [step, sendPanel, pastPlacements, futurePlacements, placements, selectedFieldId, pages])

  useEffect(() => {
    if (step !== 2 || method !== "draw") return
    const canvas = padRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    // Match the bitmap to the rendered pad so a point on screen maps 1:1.
    const rect = canvas.getBoundingClientRect()
    canvas.width = Math.round((rect.width || 360) * dpr)
    canvas.height = Math.round((rect.height || 120) * dpr)
    const ctx = canvas.getContext("2d")
    if (ctx) {
      ctx.lineCap = "round"
      ctx.lineJoin = "round"
    }
    setHasInk(false)
  }, [step, method, signIndex])

  function addSigner(): boolean {
    const name = draftName.trim()
    const email = draftEmail.trim()
    if (!name && !email) {
      setError("Enter a name, an email, or both for the signer.")
      return false
    }
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setError("Enter a valid email address or leave it blank.")
      return false
    }
    const signer: SignerRecord = { id: uid(), name, email }
    setSigners((prev) => [...prev, signer])
    if (!activeSignerId) setActiveSignerId(signer.id)
    setDraftName("")
    setDraftEmail("")
    setError("")
    return true
  }

  function continueFromSigners() {
    // Adopt whatever is typed in the draft fields so Continue is never a dead end.
    if (!signers.length && !addSigner()) return
    setStep(1)
  }

  function removeSigner(id: string) {
    setSigners((prev) => prev.filter((signer) => signer.id !== id))
    commitPlacements(placements.filter((field) => field.signerId !== id))
    if (activeSignerId === id) setActiveSignerId(signers.find((signer) => signer.id !== id)?.id ?? "")
  }

  function commitPlacements(next: SignaturePlacement[]) {
    setPastPlacements((prev) => [...prev.slice(-49), placements])
    setFuturePlacements([])
    setPlacements(next)
  }

  function undoPlacements() {
    const previous = pastPlacements[pastPlacements.length - 1]
    if (!previous) return
    setPastPlacements(pastPlacements.slice(0, -1))
    setFuturePlacements((prev) => [placements, ...prev].slice(0, 50))
    setPlacements(previous)
    setSelectedFieldId("")
  }

  function redoPlacements() {
    const next = futurePlacements[0]
    if (!next) return
    setFuturePlacements(futurePlacements.slice(1))
    setPastPlacements((prev) => [...prev.slice(-49), placements])
    setPlacements(next)
    setSelectedFieldId("")
  }

  function drawnRectPct(draw: NonNullable<typeof drawRef.current>, clientX: number, clientY: number) {
    const { rect, pageWidth, pageHeight } = draw
    const clampPx = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
    const x0 = clampPx(Math.min(draw.startX, clientX), rect.left, rect.right)
    const x1 = clampPx(Math.max(draw.startX, clientX), rect.left, rect.right)
    const y0 = clampPx(Math.min(draw.startY, clientY), rect.top, rect.bottom)
    const y1 = clampPx(Math.max(draw.startY, clientY), rect.top, rect.bottom)
    const minWidthPct = Math.min(1, MIN_FIELD_WIDTH / pageWidth)
    const minHeightPct = Math.min(1, MIN_FIELD_HEIGHT / pageHeight)
    const widthPct = Math.min(1, Math.max(minWidthPct, (x1 - x0) / rect.width))
    const heightPct = Math.min(1, Math.max(minHeightPct, (y1 - y0) / rect.height))
    const xPct = Math.min(Math.max(0, (x0 - rect.left) / rect.width), 1 - widthPct)
    const yPct = Math.min(Math.max(0, (y0 - rect.top) / rect.height), 1 - heightPct)
    return { xPct, yPct, widthPct, heightPct }
  }

  function startDraw(event: ReactPointerEvent<HTMLDivElement>, pageIndex: number) {
    if (step !== 1 || !activeSignerId) return
    if (event.button !== 0 && event.pointerType !== "touch") return
    const rect = event.currentTarget.getBoundingClientRect()
    const page = pages[pageIndex]
    if (!rect.width || !rect.height || !page) return
    drawRef.current = {
      pageIndex,
      startX: event.clientX,
      startY: event.clientY,
      rect,
      pageWidth: page.width,
      pageHeight: page.height,
      moved: false,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture is an enhancement; drawing still works while the pointer stays on the page.
    }
  }

  function moveDraw(event: ReactPointerEvent<HTMLDivElement>) {
    const draw = drawRef.current
    if (!draw) return
    if (!draw.moved && Math.abs(event.clientX - draw.startX) < 4 && Math.abs(event.clientY - draw.startY) < 4) return
    draw.moved = true
    setDrawPreview({ pageIndex: draw.pageIndex, ...drawnRectPct(draw, event.clientX, event.clientY) })
  }

  function cancelDraw(event: ReactPointerEvent<HTMLDivElement>) {
    drawRef.current = null
    setDrawPreview(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  function finishDraw(event: ReactPointerEvent<HTMLDivElement>) {
    const draw = drawRef.current
    drawRef.current = null
    setDrawPreview(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (!draw || !activeSignerId) return
    let box: { xPct: number; yPct: number; widthPct: number; heightPct: number }
    if (draw.moved) {
      box = drawnRectPct(draw, event.clientX, event.clientY)
    } else {
      const size = FIELD_SIZES[activeType]
      const widthPct = size.width / draw.pageWidth
      const heightPct = size.height / draw.pageHeight
      box = {
        widthPct,
        heightPct,
        xPct: Math.min(1 - widthPct, Math.max(0, (event.clientX - draw.rect.left) / draw.rect.width)),
        yPct: Math.min(1 - heightPct, Math.max(0, (event.clientY - draw.rect.top) / draw.rect.height)),
      }
    }
    const id = uid()
    commitPlacements([
      ...placements,
      { id, signerId: activeSignerId, pageIndex: draw.pageIndex, type: activeType, ...box },
    ])
    setSelectedFieldId(id)
  }

  function startResize(event: ReactPointerEvent<HTMLElement>, field: SignaturePlacement, pageIndex: number) {
    const page = pages[pageIndex]
    const pageEl = event.currentTarget.closest(".ss-page")
    if (!page || !pageEl) return
    event.preventDefault()
    event.stopPropagation()
    resizeRef.current = {
      fieldId: field.id,
      startX: event.clientX,
      startY: event.clientY,
      startWidthPct: field.widthPct ?? FIELD_SIZES[field.type].width / page.width,
      startHeightPct: field.heightPct ?? FIELD_SIZES[field.type].height / page.height,
      startPlacements: placements,
      moved: false,
      pageWidth: page.width,
      pageHeight: page.height,
      xPct: field.xPct,
      yPct: field.yPct,
      rect: pageEl.getBoundingClientRect(),
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture is an enhancement; dragging still works while the pointer stays on the handle.
    }
    setSelectedFieldId(field.id)
  }

  function moveResize(event: ReactPointerEvent<HTMLElement>) {
    const drag = resizeRef.current
    if (!drag || !drag.rect.width || !drag.rect.height) return
    const dxPct = (event.clientX - drag.startX) / drag.rect.width
    const dyPct = (event.clientY - drag.startY) / drag.rect.height
    if (Math.abs(event.clientX - drag.startX) > 1 || Math.abs(event.clientY - drag.startY) > 1) drag.moved = true
    const minWidthPct = Math.min(1, 40 / drag.pageWidth)
    const minHeightPct = Math.min(1, 16 / drag.pageHeight)
    const maxWidthPct = Math.max(minWidthPct, Math.min(1, 1 - drag.xPct))
    const maxHeightPct = Math.max(minHeightPct, Math.min(1, 1 - drag.yPct))
    const widthPct = Math.min(maxWidthPct, Math.max(minWidthPct, drag.startWidthPct + dxPct))
    const heightPct = Math.min(maxHeightPct, Math.max(minHeightPct, drag.startHeightPct + dyPct))
    setPlacements((prev) =>
      prev.map((field) => (field.id === drag.fieldId ? { ...field, widthPct, heightPct } : field)),
    )
  }

  function finishResize(event: ReactPointerEvent<HTMLElement>) {
    const drag = resizeRef.current
    resizeRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (!drag || !drag.moved) return
    setPastPlacements((prev) => [...prev.slice(-49), drag.startPlacements])
    setFuturePlacements([])
  }

  function padPoint(event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number; scale: number } | null {
    const canvas = padRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    // The bitmap aspect can drift from the CSS box (e.g. after a window resize),
    // so map each axis independently or ink lands away from the pointer.
    const scaleX = rect.width ? canvas.width / rect.width : 1
    const scaleY = rect.height ? canvas.height / rect.height : 1
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
      scale: (scaleX + scaleY) / 2,
    }
  }

  function captureSignature(signer: SignerRecord): Uint8Array | undefined {
    if (method === "type") return renderTypedSignature(typedName.trim() || signer.name, ink)
    const canvas = padRef.current
    if (!canvas || !hasInk) return undefined
    return trimCanvasInk(canvas)
  }

  async function finalize(all: SignerSubmission[]) {
    if (!bytes || !file) return
    setBusy(true)
    setError("")
    try {
      const applied = await applySignatures({
        pdfBytes: bytes,
        documentName: file.name,
        originalHash,
        pages,
        placements,
        submissions: all,
      })
      const url = URL.createObjectURL(new Blob([new Uint8Array(applied.bytes)], { type: "application/pdf" }))
      setResult(applied)
      setResultUrl(url)
      setStep(3)
      downloadBytes(`${file.name.replace(/\.pdf$/i, "")}-signed.pdf`, applied.bytes, "application/pdf")
      onComplete("Signed PDF")
    } catch (err) {
      setError(err instanceof Error ? err.message : "The document could not be finalized.")
    } finally {
      setBusy(false)
    }
  }

  function signedFileName(): string {
    return `${file?.name.replace(/\.pdf$/i, "") ?? "document"}-signed.pdf`
  }

  function handOffSignedFile(toolId: string) {
    if (!result) return
    const staged = new File([new Uint8Array(result.bytes)], signedFileName(), { type: "application/pdf" })
    navigate?.(toolId, [staged])
  }

  async function signCurrent() {
    if (!currentSigner) return
    if (currentFields.some((field) => field.type === "signature")) {
      if (method === "draw" && !hasInk) {
        setError("Draw your signature, or switch to Type to sign by name.")
        return
      }
      if (method === "type" && !typedName.trim()) {
        setError("Type your name to adopt a signature.")
        return
      }
    }
    const submission: SignerSubmission = {
      signerId: currentSigner.id,
      name: currentSigner.name,
      email: currentSigner.email,
      method,
      signedAt: new Date().toISOString(),
      signaturePng: captureSignature(currentSigner),
      initials: initials.trim().toUpperCase() || deriveInitials(currentSigner.name),
      textValues: Object.fromEntries(currentTextFields.map((field) => [field.id, textValues[field.id] ?? ""])),
    }
    const all = [...submissions, submission]
    setSubmissions(all)
    setError("")
    if (signIndex + 1 < signingSequence.length) {
      const next = signingSequence[signIndex + 1]
      setSignIndex(signIndex + 1)
      setTypedName(next.name)
      setInitials(deriveInitials(next.name))
      setMethod("draw")
    } else {
      await finalize(all)
    }
  }

  function beginSigning() {
    const first = signingSequence[0]
    if (!signers.length) {
      setError("Add at least one signer.")
      return
    }
    if (!first) {
      setError("Place at least one field for a signer.")
      return
    }
    if (signers.some((signer) => !placements.some((field) => field.signerId === signer.id))) {
      setError("Every signer needs at least one field.")
      return
    }
    setSignIndex(0)
    setSubmissions([])
    setTypedName(first.name)
    setInitials(deriveInitials(first.name))
    setMethod("draw")
    setStep(2)
  }

  function reset() {
    if (resultUrl) URL.revokeObjectURL(resultUrl)
    void clearSignDraft()
    setRestoredDraft(false)
    setFile(null)
    setBytes(null)
    setPages([])
    setPreviews([])
    setOriginalHash("")
    setSigners([])
    setPlacements([])
    setPastPlacements([])
    setFuturePlacements([])
    setSelectedFieldId("")
    setDrawPreview(null)
    setSubmissions([])
    setSendPanel(false)
    setSentLinks(null)
    setResult(null)
    setResultUrl("")
    setStep(0)
    setError("")
    setDraftName("")
    setDraftEmail("")
    setActiveSignerId("")
  }

  const visibleRequests = showRemoved
    ? requests
    : requests.filter((request) => !dismissedIds.includes(request.id))
  const removedRequestCount = requests.filter((request) => dismissedIds.includes(request.id)).length

  return (
    <div className="ss-shell">
      <div className="ss-top">
        <div>
          <h2>Sign PDF</h2>
          <p>
            Collect signatures from one or more signers on this device. Fields and signatures are applied locally;
            only “Send for signature” uploads the PDF so your signers can open it.
          </p>
          {restoredDraft && <p className="ss-hint">Restored your saved draft from this device.</p>}
        </div>
        {file && (
          <div className="ss-top-actions">
            {signedIn && (
              <button type="button" className="text-button" onClick={toggleRequests}>
                <ClipboardList size={14} /> Sent documents{visibleRequests.length ? ` (${visibleRequests.length})` : ""}
              </button>
            )}
            <button type="button" className="text-button" onClick={reset}>
              <X size={14} /> Start over
            </button>
          </div>
        )}
      </div>

      {!file && signedIn && (
        <button type="button" className="text-button ss-sent-toggle" onClick={toggleRequests}>
          <ClipboardList size={14} /> Sent documents{visibleRequests.length ? ` (${visibleRequests.length})` : ""}
        </button>
      )}

      {requestsOpen && (
        <section className="ss-panel ss-requests">
          <h3>
            <ClipboardList size={16} /> Sent documents
            <button type="button" className="text-button" onClick={() => void refreshRequests()} disabled={requestsBusy}>
              <RefreshCw size={13} /> {requestsBusy ? "Refreshing…" : "Refresh"}
            </button>
          </h3>
          {requestsError && (
            <p className="error" role="alert">
              {requestsError}
            </p>
          )}
          {!requests.length && <p className="ss-hint">Nothing sent yet. Place fields, then choose Send for signature.</p>}
          {requests.length > 0 && !visibleRequests.length && (
            <p className="ss-hint">Every sent document is removed from this list.</p>
          )}
          <ul className="ss-request-list">
            {visibleRequests.map((request) => {
              const signed = request.signers.filter((signer) => signer.status === "signed").length
              const savedLinks = request.status === "awaiting" ? cachedSigningLinks(request.id) : []
              return (
                <li key={request.id}>
                  <span className="ss-grow">
                    <strong>{request.document_name}</strong>
                    <small>
                      {request.status === "cancelled"
                        ? "Cancelled"
                        : request.status === "completed"
                          ? "Completed"
                          : `${signed} of ${request.signers.length} signed`}
                      {" · expires "}
                      {new Date(request.expires_at).toLocaleDateString()}
                    </small>
                  </span>
                  {request.status === "completed" ? (
                    <>
                      <button
                        type="button"
                        className="ss-btn"
                        onClick={() =>
                          void downloadSignedDocument(request.id, request.document_name).catch((err) =>
                            setError(err instanceof Error ? err.message : "The signed file is not ready."),
                          )
                        }
                      >
                        <Download size={14} /> Signed PDF
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`Remove ${request.document_name} from this list`}
                        onClick={() => setDismissedIds(dismissSigningRequest(request.id))}
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    </>
                  ) : request.status === "awaiting" ? (
                    <>
                      {signed === request.signers.length && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() =>
                            void retryFinalizeSigningRequest(request.id)
                              .then(() => refreshRequests())
                              .catch(() => setError("Finishing this document failed. Try again."))
                          }
                        >
                          <Check size={13} /> Finish
                        </button>
                      )}
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          void cancelSigningRequest(request.id)
                            .then(() => refreshRequests())
                            .catch(() => setError("This request could not be cancelled."))
                        }
                      >
                        <X size={13} /> Cancel
                      </button>
                    </>
                  ) : request.status === "cancelled" ? (
                    <button
                      type="button"
                      className="text-button"
                      aria-label={`Remove ${request.document_name} from this list`}
                      onClick={() => setDismissedIds(dismissSigningRequest(request.id))}
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  ) : null}
                  {savedLinks.length > 0 && (
                    <div className="ss-saved-links">
                      <small>Signing links saved on this device</small>
                      {savedLinks.map((link) => {
                        const label = link.name || link.email || "Signer"
                        return (
                        <div key={link.id} className="ss-saved-link">
                          <span>{label}</span>
                          <input
                            readOnly
                            value={link.link}
                            aria-label={`Signing link for ${label}`}
                            onFocus={(event) => event.currentTarget.select()}
                          />
                          <button type="button" className="text-button" onClick={() => void copyLink(link.link)}>
                            <Copy size={13} /> Copy
                          </button>
                        </div>
                        )
                      })}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {removedRequestCount > 0 && (
            <button type="button" className="text-button" onClick={() => setShowRemoved((value) => !value)}>
              {showRemoved ? "Hide removed" : `Show removed (${removedRequestCount})`}
            </button>
          )}
        </section>
      )}

      {!file && accountDraft && (
        <section className="ss-panel">
          <h3>
            <ShieldCheck size={16} /> Saved draft on this device
          </h3>
          <p className="ss-hint">
            A signing draft saved on {new Date(accountDraft.savedAt).toLocaleDateString()} belongs to a signed-in
            account. Sign in with that account to open it — drafts stay with the account that saved them.
          </p>
          {!signedIn && navigate && (
            <div className="ss-actions">
              <button type="button" className="primary" onClick={() => navigate("sign-in")}>
                Sign in to open the draft
              </button>
            </div>
          )}
        </section>
      )}

      {!file ? (
        <button type="button" className="ss-drop" onClick={() => fileInput.current?.click()} disabled={loading}>
          {loading ? <Loader2 size={30} className="ss-spin" /> : <UploadCloud size={30} />}
          <strong>{loading ? "Reading your PDF…" : "Choose a PDF to sign"}</strong>
          <span>Up to {MAX_PDF_PAGES} pages · flattened on download · uploaded only when you send for signature</span>
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,application/pdf"
            hidden
            onChange={(event) => {
              const picked = event.currentTarget.files?.[0]
              if (picked) void loadFile(picked)
              event.currentTarget.value = ""
            }}
          />
        </button>
      ) : (
        <>
          <div className="ss-steps" role="tablist" aria-label="Signing steps">
            {STEPS.map((label, index) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={step === index}
                className={step === index ? "ss-step active" : step > index ? "ss-step done" : "ss-step"}
                disabled={index === 2 || index === 3 || (index === 1 && !signers.length) || busy}
                onClick={() => setStep(index)}
              >
                {step > index ? <Check size={13} /> : <span>{index + 1}</span>}
                {label}
              </button>
            ))}
          </div>

          {error && step !== 1 && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          {step === 0 && (
            <section className="ss-panel">
              <h3>
                <Users size={16} /> Signers
              </h3>
              <p className="ss-hint">Signers sign in order, one after another, on this device.</p>
              <ul className="ss-list">
                {signers.map((signer, index) => (
                  <li key={signer.id}>
                    <span className="ss-seq">{index + 1}</span>
                    <span className="ss-grow">
                      <strong>{signerLabel(signer, `Signer ${index + 1}`)}</strong>
                      <small>{signer.email || "No email — local signing only"}</small>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${signerLabel(signer, `signer ${index + 1}`)}`}
                      onClick={() => removeSigner(signer.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
                {!signers.length && <li className="ss-empty">No signers yet.</li>}
              </ul>
              <div className="ss-add">
                <label>
                  Full name (optional)
                  <input
                    value={draftName}
                    onChange={(event) => setDraftName(event.target.value)}
                    placeholder="e.g. Ama Mensah"
                    onKeyDown={(event) => {
                      if (event.key === "Enter") addSigner()
                    }}
                  />
                </label>
                <label>
                  Email (optional)
                  <input
                    type="email"
                    value={draftEmail}
                    onChange={(event) => setDraftEmail(event.target.value)}
                    placeholder="ama@company.com"
                    onKeyDown={(event) => {
                      if (event.key === "Enter") addSigner()
                    }}
                  />
                </label>
                <button type="button" className="ss-btn" onClick={addSigner}>
                  <Plus size={15} /> Add signer
                </button>
              </div>
              <div className="ss-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={!signers.length && !draftName.trim() && !draftEmail.trim()}
                  onClick={continueFromSigners}
                >
                  Next: place fields
                </button>
                {!signers.length && !draftName.trim() && !draftEmail.trim() && (
                  <span className="ss-hint">Add at least one signer to continue.</span>
                )}
              </div>
            </section>
          )}

          {step === 1 && (
            <section className="ss-panel">
              <h3>
                <PenLine size={16} /> Place fields
              </h3>
              <p className="ss-hint">
                Pick a signer and field type, then drag on a page to draw the field at the position and size you want
                (a simple click places it at the default size). Click a placed field (or Tab to it) to select it, then
                drag the corner handle to resize, use the arrow keys to move it, or Shift+arrows to resize it from the
                keyboard.
              </p>
              <div className="ss-controls">
                <label>
                  Signer
                  <select value={activeSignerId} onChange={(event) => setActiveSignerId(event.target.value)}>
                    {signers.map((signer, index) => (
                      <option key={signer.id} value={signer.id}>
                        {signerLabel(signer, `Signer ${index + 1}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Field
                  <select value={activeType} onChange={(event) => setActiveType(event.target.value as SignatureFieldType)}>
                    {(Object.keys(FIELD_LABELS) as SignatureFieldType[]).map((type) => (
                      <option key={type} value={type}>
                        {FIELD_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="ss-history">
                <button
                  type="button"
                  className="text-button"
                  disabled={!pastPlacements.length}
                  onClick={undoPlacements}
                  title="Undo (Ctrl+Z)"
                >
                  <Undo2 size={14} /> Undo
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={!futurePlacements.length}
                  onClick={redoPlacements}
                  title="Redo (Ctrl+Shift+Z)"
                >
                  <Redo2 size={14} /> Redo
                </button>
              </div>
              {selectedField?.type === "signature" && (
                <label className="ss-check">
                  <input
                    type="checkbox"
                    checked={selectedField.showCaption !== false}
                    onChange={(event) => {
                      const showCaption = event.target.checked
                      commitPlacements(
                        placements.map((item) => (item.id === selectedField.id ? { ...item, showCaption } : item)),
                      )
                    }}
                  />
                  Print the signer&rsquo;s name and date under this signature
                </label>
              )}
              <div className="ss-pages">
                {pages.map((page, pageIndex) => (
                  <div
                    key={pageIndex}
                    className="ss-page"
                    aria-label={`Page ${pageIndex + 1}`}
                    onPointerDown={(event) => startDraw(event, pageIndex)}
                    onPointerMove={moveDraw}
                    onPointerUp={finishDraw}
                    onPointerCancel={cancelDraw}
                  >
                    {previews[pageIndex] ? (
                      <img src={previews[pageIndex]} alt={`Page ${pageIndex + 1}`} draggable={false} />
                    ) : (
                      <div className="ss-page-loading">
                        <Loader2 size={18} className="ss-spin" /> Page {pageIndex + 1}
                      </div>
                    )}
                    {placements
                      .filter((field) => field.pageIndex === pageIndex)
                      .map((field) => {
                        const owner = signers.find((signer) => signer.id === field.signerId)
                        const ownerName = owner ? signerLabel(owner) : "Unknown"
                        return (
                          <span
                            key={field.id}
                            className={`ss-field type-${field.type}${selectedFieldId === field.id ? " selected" : ""}`}
                            style={{
                              left: `${field.xPct * 100}%`,
                              top: `${field.yPct * 100}%`,
                              width: `${(field.widthPct ?? FIELD_SIZES[field.type].width / page.width) * 100}%`,
                              height: `${(field.heightPct ?? FIELD_SIZES[field.type].height / page.height) * 100}%`,
                            }}
                            role="button"
                            tabIndex={0}
                            aria-pressed={selectedFieldId === field.id}
                            aria-label={`${FIELD_LABELS[field.type]} field for ${ownerName}`}
                            onFocus={() => setSelectedFieldId(field.id)}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.stopPropagation()
                              setSelectedFieldId(field.id)
                            }}
                            title={`${FIELD_LABELS[field.type]} · ${ownerName}`}
                          >
                            <span>
                              {FIELD_TAGS[field.type]} · {ownerName.split(/\s+/)[0]}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove ${FIELD_LABELS[field.type]} field`}
                              onClick={(event) => {
                                event.stopPropagation()
                                commitPlacements(placements.filter((item) => item.id !== field.id))
                              }}
                            >
                              <X size={11} />
                            </button>
                            {selectedFieldId === field.id && (
                              <span
                                className="ss-resize"
                                aria-hidden="true"
                                onPointerDown={(event) => startResize(event, field, pageIndex)}
                                onPointerMove={moveResize}
                                onPointerUp={finishResize}
                                onPointerCancel={finishResize}
                              />
                            )}
                          </span>
                        )
                      })}
                    {drawPreview?.pageIndex === pageIndex && (
                      <span
                        className={`ss-field ss-draw-preview type-${activeType}`}
                        aria-hidden="true"
                        style={{
                          left: `${drawPreview.xPct * 100}%`,
                          top: `${drawPreview.yPct * 100}%`,
                          width: `${drawPreview.widthPct * 100}%`,
                          height: `${drawPreview.heightPct * 100}%`,
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="ss-actions">
                <button type="button" className="text-button" onClick={() => setStep(0)}>
                  Back
                </button>
                <button type="button" className="primary" disabled={!placements.length} onClick={beginSigning}>
                  Start signing
                </button>
                <button type="button" className="ss-btn" disabled={!placements.length} onClick={openSendPanel}>
                  <Send size={15} /> Send for signature
                </button>
              </div>

              {sendPanel && (
                <div className="ss-send">
                  <h4>
                    <Send size={15} /> Send for signature
                  </h4>
                  <p className="ss-hint">
                    Each signer gets a private link by email, signs on their own device, and you download the completed
                    PDF here. Links expire in 14 days.
                  </p>
                  <ul className="ss-send-list">
                    {signers.map((signer, index) => (
                      <li key={signer.id}>
                        <strong>{signerLabel(signer, `Signer ${index + 1}`)}</strong>
                        <input
                          type="email"
                          value={sendEmails[signer.id] ?? ""}
                          placeholder="signer@email.com"
                          aria-label={`Email for ${signerLabel(signer, `signer ${index + 1}`)}`}
                          onChange={(event) =>
                            setSendEmails((previous) => ({ ...previous, [signer.id]: event.target.value }))
                          }
                        />
                      </li>
                    ))}
                  </ul>
                  {!sentLinks ? (
                    <div className="ss-actions">
                      <button type="button" className="primary" disabled={sending} onClick={() => void createLinks()}>
                        {sending ? <Loader2 size={15} className="ss-spin" /> : <Send size={15} />}
                        {sending ? "Creating links…" : "Create signing links"}
                      </button>
                    </div>
                  ) : (
                    <ul className="ss-links">
                      {sentLinks.map((link) => {
                        const label = link.name || link.email || "Signer"
                        return (
                        <li key={link.id}>
                          <span className="ss-grow">
                            <strong>{label}</strong>
                            <small>{link.emailed ? `Emailed to ${link.email}` : "Email not sent — share this link"}</small>
                          </span>
                          <input
                            readOnly
                            value={link.link}
                            aria-label={`Signing link for ${label}`}
                            onFocus={(event) => event.currentTarget.select()}
                          />
                          <button type="button" className="ss-btn" onClick={() => void copyLink(link.link)}>
                            <Copy size={14} /> Copy
                          </button>
                        </li>
                        )
                      })}
                    </ul>
                  )}
                  {sentLinks && (
                    <>
                      <p className="ss-hint">
                        Track it in Sent documents — the signed PDF is there once everyone has signed.
                      </p>
                      <div className="ss-actions">
                        <button type="button" className="ss-btn" onClick={() => setSentLinks(null)}>
                          <Send size={14} /> New signing request
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          {step === 2 && currentSigner && (
            <section className="ss-panel">
              <h3>
                <ShieldCheck size={16} /> Signer {signIndex + 1} of {signingSequence.length}: {signerLabel(currentSigner)}
              </h3>
              <p className="ss-hint">
                {currentFields.length} field{currentFields.length === 1 ? "" : "s"} on this document · signs as{" "}
                {currentSigner.email || "a local signer"}
              </p>
              {currentFields.some((field) => field.type === "signature") && (
                <div className="ss-sign-method">
                  <div className="ss-toggle" role="group" aria-label="Signature method">
                    <button type="button" className={method === "draw" ? "active" : ""} onClick={() => setMethod("draw")}>
                      <PenLine size={14} /> Draw
                    </button>
                    <button type="button" className={method === "type" ? "active" : ""} onClick={() => setMethod("type")}>
                      <TypeIcon size={14} /> Type
                    </button>
                  </div>
                  <div className="ss-ink">
                    <span>Ink</span>
                    {["#1e293b", "#0f172a", "#1d4ed8", "#b91c1c"].map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Ink ${color}`}
                        aria-pressed={ink === color}
                        style={{ background: color }}
                        onClick={() => setInk(color)}
                      />
                    ))}
                    <input type="color" aria-label="Custom ink color" value={ink} onChange={(event) => setInk(event.target.value)} />
                  </div>
                  {method === "draw" ? (
                    <>
                      <canvas
                        ref={padRef}
                        className="ss-pad"
                        onPointerDown={(event) => {
                          drawing.current = true
                          try {
                            event.currentTarget.setPointerCapture(event.pointerId)
                          } catch {}
                          const point = padPoint(event)
                          const ctx = padRef.current?.getContext("2d")
                          if (!point || !ctx) return
                          ctx.strokeStyle = ink
                          ctx.fillStyle = ink
                          ctx.beginPath()
                          ctx.arc(point.x, point.y, 1.4 * point.scale, 0, Math.PI * 2)
                          ctx.fill()
                          ctx.beginPath()
                          ctx.moveTo(point.x, point.y)
                          setHasInk(true)
                        }}
                        onPointerMove={(event) => {
                          if (!drawing.current) return
                          const point = padPoint(event)
                          const ctx = padRef.current?.getContext("2d")
                          if (!point || !ctx) return
                          ctx.strokeStyle = ink
                          ctx.lineWidth = 2.6 * point.scale
                          ctx.lineTo(point.x, point.y)
                          ctx.stroke()
                        }}
                        onPointerUp={() => {
                          drawing.current = false
                        }}
                        onPointerCancel={() => {
                          drawing.current = false
                        }}
                        onPointerLeave={() => {
                          drawing.current = false
                        }}
                      />
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          const canvas = padRef.current
                          canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height)
                          setHasInk(false)
                        }}
                      >
                        Clear signature
                      </button>
                    </>
                  ) : (
                    <label>
                      Type your full name
                      <input value={typedName} onChange={(event) => setTypedName(event.target.value)} placeholder="Type your name" />
                    </label>
                  )}
                </div>
              )}
              <div className="ss-controls">
                {currentFields.some((field) => field.type === "initials") && (
                  <label>
                    Initials
                    <input value={initials} onChange={(event) => setInitials(event.target.value)} maxLength={6} />
                  </label>
                )}
                {currentFields.some((field) => field.type === "date") && (
                  <label>
                    Date (automatic)
                    <input value={new Date().toISOString().slice(0, 10)} readOnly />
                  </label>
                )}
                {currentTextFields.map((field) => (
                  <label key={field.id}>
                    Text · page {field.pageIndex + 1}
                    <input
                      value={textValues[field.id] ?? ""}
                      onChange={(event) => setTextValues((prev) => ({ ...prev, [field.id]: event.target.value }))}
                      placeholder="Text for this field"
                    />
                  </label>
                ))}
              </div>
              <div className="ss-actions">
                <button type="button" className="text-button" onClick={() => setStep(1)} disabled={busy}>
                  Back
                </button>
                <button type="button" className="primary" onClick={() => void signCurrent()} disabled={busy}>
                  {busy ? <Loader2 size={15} className="ss-spin" /> : <Check size={15} />}
                  {busy ? "Finalizing…" : signIndex + 1 < signingSequence.length ? "Sign & next signer" : "Sign & download"}
                </button>
              </div>
            </section>
          )}

          {step === 3 && result && (
            <section className="ss-panel">
              <h3>
                <Check size={16} /> Signed and downloaded
              </h3>
              <p className="ss-hint">
                {submissions.length} signer{submissions.length === 1 ? "" : "s"} · audit page appended · signature fields flattened
              </p>
              <div className="ss-done">
                <a className="primary" href={resultUrl} download={signedFileName()}>
                  <Download size={15} /> Download signed PDF
                </a>
                <button type="button" className="text-button" onClick={reset}>
                  Sign another document
                </button>
              </div>
              {navigate && (
                <div className="ss-done" style={{ marginTop: 10 }}>
                  <span className="ss-hint" style={{ margin: 0 }}>
                    Use the signed PDF in another tool:
                  </span>
                  <button type="button" className="text-button" onClick={() => handOffSignedFile("pdf-to-word")}>
                    PDF to Word
                  </button>
                  <button type="button" className="text-button" onClick={() => handOffSignedFile("merge-pdf")}>
                    Merge PDF
                  </button>
                  <button type="button" className="text-button" onClick={() => handOffSignedFile("compress")}>
                    Compress PDF
                  </button>
                </div>
              )}
              <ul className="ss-audit">
                {result.events.map((event) => (
                  <li key={event.seq}>
                    <strong>
                      {event.seq}. {event.name || event.email || "Signer"}
                    </strong>
                    <small>
                      {event.method === "draw" ? "Drawn" : "Typed"} · {event.signedAt} · {event.fields.join(", ")}
                    </small>
                    <code>{event.hash.slice(0, 24)}…</code>
                  </li>
                ))}
              </ul>
              <p className="ss-note">
                This is a local electronic signature record, not a certificate-authority-qualified signature. The audit page
                stores both document hashes and the hash chain so later edits can be detected.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  )
}
