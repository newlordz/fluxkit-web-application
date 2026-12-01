import { useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, Check, Download, LoaderCircle, RotateCcw, SlidersHorizontal, WandSparkles } from "lucide-react"
import { loadEditableImage } from "./imageEditing"

interface Props {
  file: File
  onComplete: (name: string) => void
}

type Format = "image/jpeg" | "image/png" | "image/webp"

function stem(name: string) {
  return name.replace(/\.[^.]+$/, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "image"
}

export default function ImageEnhanceStudio({ file, onComplete }: Props) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState("")
  const [brightness, setBrightness] = useState(100)
  const [contrast, setContrast] = useState(100)
  const [saturation, setSaturation] = useState(100)
  const [warmth, setWarmth] = useState(0)
  const [sharpness, setSharpness] = useState(0)
  const [format, setFormat] = useState<Format>("image/jpeg")
  const [quality, setQuality] = useState(0.92)
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState<{ name: string; size: number } | null>(null)
  const [error, setError] = useState("")
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError("")
    loadEditableImage(file)
      .then((img) => { if (active) setImage(img) })
      .catch((e) => { if (active) setLoadError(e instanceof Error ? e.message : "Could not open image.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [file])

  const filter = useMemo(
    () => `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) sepia(${Math.max(0, warmth)}%) hue-rotate(${warmth < 0 ? warmth * 0.4 : 0}deg)`,
    [brightness, contrast, saturation, warmth],
  )

  function reset() {
    setBrightness(100); setContrast(100); setSaturation(100); setWarmth(0); setSharpness(0); setExported(null)
  }

  function autoEnhance() {
    setBrightness(104); setContrast(110); setSaturation(112); setWarmth(4); setSharpness(10); setExported(null)
  }

  async function handleExport() {
    if (!image) return
    setExporting(true); setError(""); setExported(null)
    try {
      const canvas = canvasRef.current || document.createElement("canvas")
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const ctx = canvas.getContext("2d")
      if (!ctx) throw new Error("Canvas unavailable.")
      ctx.filter = filter
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0)

      if (sharpness > 0) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const src = imgData.data
        const copy = new Uint8ClampedArray(src)
        const w = canvas.width
        const h = canvas.height
        const amount = sharpness / 100
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            for (let c = 0; c < 3; c++) {
              const i = (y * w + x) * 4 + c
              const lap = 4 * copy[i] - copy[i - 4] - copy[i + 4] - copy[i - w * 4] - copy[i + w * 4]
              src[i] = Math.min(255, Math.max(0, copy[i] + lap * amount))
            }
          }
        }
        ctx.putImageData(imgData, 0, 0)
      }

      const blob: Blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Export failed."))), format, format === "image/png" ? undefined : quality),
      )
      const ext = format === "image/png" ? "png" : format === "image/webp" ? "webp" : "jpg"
      const name = `${stem(file.name)}-edited.${ext}`
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url; a.download = name; a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 5000)
      setExported({ name, size: blob.size })
      onComplete(name)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not export image.")
    } finally {
      setExporting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-64 items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
        <LoaderCircle className="mr-2 h-5 w-5 animate-spin" /> Opening your image locally…
      </div>
    )
  }
  if (loadError || !image) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /><div><strong>Could not open this image.</strong><p className="mt-1">{loadError}</p></div></div>
      </div>
    )
  }

  const slider = (label: string, value: number, set: (n: number) => void, min: number, max: number, unit = "%") => (
    <label className="block text-xs font-semibold text-slate-700">
      <div className="flex justify-between"><span>{label}</span><span>{value}{unit}</span></div>
      <input type="range" min={min} max={max} value={value} onChange={(e) => { set(Number(e.target.value)); setExported(null) }} className="mt-2 w-full accent-blue-600" />
    </label>
  )

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 bg-slate-50 px-6 py-5">
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-700">Edit Image</p>
        <h3 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">Adjust and enhance your photo</h3>
        <p className="mt-2 text-sm text-slate-600">Everything runs on this device. Your image is never uploaded.</p>
      </div>
      <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-2xl border border-slate-200 bg-slate-100 p-4">
          <img src={image.src} alt="Preview" style={{ filter, width: "100%", maxHeight: "60vh", objectFit: "contain", borderRadius: "12px", background: "#fff" }} />
          <canvas ref={canvasRef} className="hidden" />
        </div>
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2"><SlidersHorizontal className="h-5 w-5 text-blue-700" /><h4 className="font-semibold text-slate-950">Adjustments</h4></div>
              <button type="button" onClick={autoEnhance} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900"><WandSparkles className="h-4 w-4" />Auto enhance</button>
            </div>
            {slider("Brightness", brightness, setBrightness, 50, 150)}
            {slider("Contrast", contrast, setContrast, 50, 150)}
            {slider("Saturation", saturation, setSaturation, 0, 200)}
            {slider("Warmth", warmth, setWarmth, -50, 50, "")}
            {slider("Sharpen", sharpness, setSharpness, 0, 100, "")}
            <button type="button" onClick={reset} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"><RotateCcw className="h-4 w-4" />Reset</button>
          </div>
          <div className="rounded-xl border border-slate-200 p-4">
            <h4 className="font-semibold text-slate-950 mb-3">Export</h4>
            <div className="grid grid-cols-3 gap-2 mb-3">
              {(["image/jpeg", "image/png", "image/webp"] as const).map((v) => (
                <button key={v} type="button" onClick={() => setFormat(v)} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${format === v ? "border-blue-500 bg-blue-50 text-blue-900" : "border-slate-200"}`}>{v === "image/jpeg" ? "JPG" : v === "image/png" ? "PNG" : "WebP"}</button>
              ))}
            </div>
            {format !== "image/png" && slider("Quality", Math.round(quality * 100), (n) => setQuality(n / 100), 50, 100)}
            {error && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="alert">{error}</div>}
            {exported && (
              <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900" role="status">
                <div className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0" /><div><strong>Image exported.</strong><p className="mt-1 break-all">{exported.name}</p><p>{(exported.size / 1024).toFixed(1)} KB</p></div></div>
              </div>
            )}
            <button type="button" className="primary mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold disabled:opacity-60" onClick={handleExport} disabled={exporting}>
              {exporting ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
              {exporting ? "Preparing image…" : "Download edited image"}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}