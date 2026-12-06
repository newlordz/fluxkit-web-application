import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { Check, Loader2, PenLine, ShieldCheck, Type as TypeIcon, X } from "lucide-react"
import { renderPdfPageToDataUrl } from "./pdfEngine"
import {
  fetchSignerDocument,
  fetchSignerSession,
  submitSignerSignature,
  type SignerSessionState,
} from "./esignService"
import { FIELD_SIZES, type SignaturePlacement } from "../shared/signatureEngine"

function trimCanvasInk(canvas: HTMLCanvasElement): string | undefined {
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
  return out.toDataURL("image/png")
}

const FIELD_TAGS: Record<SignaturePlacement["type"], string> = {
  signature: "Signature",
  initials: "Initials",
  date: "Date",
  text: "Text",
}

export default function SignerPortal({ token }: { token: string }) {
  const [session, setSession] = useState<SignerSessionState | null>(null)
  const [previews, setPreviews] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [method, setMethod] = useState<"draw" | "type">("draw")
  const [typedName, setTypedName] = useState("")
  const [initials, setInitials] = useState("")
  const [textValues, setTextValues] = useState<Record<string, string>>({})
  const [consent, setConsent] = useState(false)
  const [hasInk, setHasInk] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [expired, setExpired] = useState(false)
  const padRef = useRef<HTMLCanvasElement | null>(null)
  const drawing = useRef(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const state = await fetchSignerSession(token)
        if (cancelled) return
        setSession(state)
        setTypedName(state.signer.name)
        setInitials(
          state.signer.name
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((part, index, all) => (index === 0 || index === all.length - 1 ? part[0] : ""))
            .join("")
            .toUpperCase(),
        )
        if (state.status === "signed" || state.completed) {
          setDone(true)
          setLoading(false)
          return
        }
        const bytes = await fetchSignerDocument(token)
        if (cancelled) return
        const rendered: string[] = []
        for (let index = 0; index < state.pages.length; index += 1) {
          rendered.push((await renderPdfPageToDataUrl(bytes, index + 1, 1.1)) ?? "")
        }
        if (!cancelled) {
          setPreviews(rendered)
          setLoading(false)
        }
      } catch (err) {
        if (cancelled) return
        const message = err instanceof Error ? err.message : "This signing link could not be opened."
        setExpired(/expired|no longer active|cancelled/i.test(message))
        setError(message)
        setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token])

  useEffect(() => {
    if (!session || method !== "draw" || done) return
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
  }, [session, method, done])

  function padPoint(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = padRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const scaleX = rect.width ? canvas.width / rect.width : 1
    const scaleY = rect.height ? canvas.height / rect.height : 1
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
      scale: (scaleX + scaleY) / 2,
    }
  }

  async function submit() {
    if (!session || submitting) return
    const needsSignature = session.fields.some((field) => field.type === "signature")
    const signaturePng = method === "draw" ? (padRef.current ? trimCanvasInk(padRef.current) : undefined) : undefined
    if (needsSignature && method === "draw" && !signaturePng) {
      setError("Draw your signature, or switch to Type.")
      return
    }
    if (needsSignature && method === "type" && !typedName.trim()) {
      setError("Type your name to adopt a signature.")
      return
    }
    if (!consent) {
      setError("Confirm that you agree to sign electronically.")
      return
    }
    setSubmitting(true)
    setError("")
    try {
      await submitSignerSignature(token, {
        method,
        typedName: typedName.trim(),
        signaturePngBase64: signaturePng,
        initials,
        textValues,
      })
      setDone(true)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Your signature could not be submitted."
      setExpired(/expired|cancelled|completed/i.test(message))
      setError(message)
    } finally {
      setSubmitting(false)
    }
  }

  const hasSignatureField = Boolean(session?.fields.some((field) => field.type === "signature"))

  return (
    <div className="ss-portal">
      <header className="ss-portal-head">
        <strong>MasterfilePro</strong>
        <span>Electronic signature</span>
      </header>

      {loading ? (
        <div className="ss-portal-card">
          <Loader2 size={26} className="ss-spin" />
          <p>Opening your document…</p>
        </div>
      ) : error && !session ? (
        <div className="ss-portal-card">
          <X size={26} />
          <h1>{expired ? "This link is no longer active" : "This link cannot be opened"}</h1>
          <p>{error}</p>
        </div>
      ) : done ? (
        <div className="ss-portal-card">
          <Check size={30} />
          <h1>Signature received</h1>
          <p>
            Thanks{session?.signer.name ? `, ${session.signer.name}` : ""}. {session?.documentName ?? "The document"} has
            been recorded and the sender will be notified when everyone has signed.
          </p>
          <p className="ss-note">You can close this page.</p>
        </div>
      ) : session ? (
        <>
          <div className="ss-portal-card">
            <h1>{session.documentName}</h1>
            <p>{[session.signer.name, session.signer.email].filter(Boolean).join(" · ") || "Signing on this device"}</p>
            <p className="ss-note">
              Review the pages below, fill in your fields, then sign. This link expires{" "}
              {new Date(session.expiresAt).toLocaleDateString()}.
            </p>
          </div>

          <div className="ss-pages ss-portal-pages">
            {session.pages.map((page, pageIndex) => (
              <div key={pageIndex} className="ss-page">
                {previews[pageIndex] ? (
                  <img src={previews[pageIndex]} alt={`Page ${pageIndex + 1}`} draggable={false} />
                ) : (
                  <div className="ss-page-loading">
                    <Loader2 size={18} className="ss-spin" /> Page {pageIndex + 1}
                  </div>
                )}
                {session.fields
                  .filter((field) => field.pageIndex === pageIndex)
                  .map((field) => (
                    <span
                      key={field.id}
                      className={`ss-field type-${field.type}`}
                      style={{
                        left: `${field.xPct * 100}%`,
                        top: `${field.yPct * 100}%`,
                        width: `${(field.widthPct ?? FIELD_SIZES[field.type].width / page.width) * 100}%`,
                        height: `${(field.heightPct ?? FIELD_SIZES[field.type].height / page.height) * 100}%`,
                      }}
                      title={FIELD_TAGS[field.type]}
                    >
                      <span>{FIELD_TAGS[field.type]}</span>
                    </span>
                  ))}
              </div>
            ))}
          </div>

          <div className="ss-portal-card">
            <h2>Your signature</h2>
            {hasSignatureField && (
              <>
                <div className="ss-toggle" role="group" aria-label="Signature method">
                  <button type="button" className={method === "draw" ? "active" : ""} onClick={() => setMethod("draw")}>
                    <PenLine size={14} /> Draw
                  </button>
                  <button type="button" className={method === "type" ? "active" : ""} onClick={() => setMethod("type")}>
                    <TypeIcon size={14} /> Type
                  </button>
                </div>
                {method === "draw" ? (
                  <>
                    <canvas
                      ref={padRef}
                      className="ss-pad"
                      aria-label="Signature drawing area"
                      onPointerDown={(event) => {
                        drawing.current = true
                        try {
                          event.currentTarget.setPointerCapture(event.pointerId)
                        } catch {}
                        const point = padPoint(event)
                        const ctx = padRef.current?.getContext("2d")
                        if (!point || !ctx) return
                        ctx.strokeStyle = "#1e293b"
                        ctx.fillStyle = "#1e293b"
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
                        ctx.strokeStyle = "#1e293b"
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
                  <label className="ss-portal-field">
                    Type your full name
                    <input value={typedName} onChange={(event) => setTypedName(event.target.value)} />
                  </label>
                )}
              </>
            )}

            {session.fields.some((field) => field.type === "initials") && (
              <label className="ss-portal-field">
                Initials
                <input value={initials} maxLength={6} onChange={(event) => setInitials(event.target.value)} />
              </label>
            )}
            {session.fields.some((field) => field.type === "date") && (
              <label className="ss-portal-field">
                Date (automatic)
                <input value={new Date().toISOString().slice(0, 10)} readOnly />
              </label>
            )}
            {session.fields
              .filter((field) => field.type === "text")
              .map((field) => (
                <label className="ss-portal-field" key={field.id}>
                  Text · page {field.pageIndex + 1}
                  <input
                    value={textValues[field.id] ?? ""}
                    onChange={(event) =>
                      setTextValues((previous) => ({ ...previous, [field.id]: event.target.value }))
                    }
                  />
                </label>
              ))}

            <label className="ss-portal-consent">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              I reviewed this document and agree to sign it electronically.
            </label>

            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}

            <button type="button" className="primary ss-portal-submit" disabled={submitting} onClick={() => void submit()}>
              {submitting ? <Loader2 size={16} className="ss-spin" /> : <ShieldCheck size={16} />}
              {submitting ? "Sending your signature…" : "Sign and send"}
            </button>
            {!hasInk && hasSignatureField && method === "draw" && (
              <p className="ss-note">Draw in the box above, or switch to Type to sign with your name.</p>
            )}
            <p className="ss-note">
              This is a local electronic signature record, not a certificate-authority-qualified signature. The final PDF
              includes an audit page with document hashes.
            </p>
          </div>
        </>
      ) : null}

    </div>
  )
}
