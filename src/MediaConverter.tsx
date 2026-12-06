import { useEffect, useRef, useState } from "react"
import { ArrowLeftRight, Download, Film, Music4, X } from "lucide-react"
import { audioToVideo, loadFfmpeg, resetFfmpeg, videoToWav } from "./mediaConverter/engine.ts"
import { makeCover } from "./mediaConverter/cover.ts"
import { convertedName, type Direction } from "./mediaConverter/format.ts"

const MAX_FILE = 200 * 1024 * 1024

type Phase = "idle" | "working" | "done" | "error"
interface Result { url: string; name: string; size: number; type: string }

export default function MediaConverter({
  initialDirection = "video",
  initialFile,
  currentUser: _currentUser,
  onComplete: _onComplete,
}: {
  initialDirection?: Direction
  initialFile?: File
  currentUser?: unknown
  onComplete?: () => void
}) {
  const [direction, setDirection] = useState<Direction>(initialDirection)
  const [file, setFile] = useState<File | null>(initialFile ?? null)
  const [cover, setCover] = useState<File | null>(null)
  const [phase, setPhase] = useState<Phase>("idle")
  const [progress, setProgress] = useState(0)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [result, setResult] = useState<Result | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)
  const coverInput = useRef<HTMLInputElement | null>(null)
  const token = useRef(0)

  const accept = direction === "video" ? "video/*" : "audio/*"

  useEffect(() => () => {
    token.current += 1
    resetFfmpeg()
  }, [])

  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])

  function switchDirection(next: Direction) {
    if (next === direction) return
    token.current += 1
    resetFfmpeg()
    setDirection(next)
    setFile(null)
    setCover(null)
    setResult(null)
    setPhase("idle")
    setProgress(0)
    setError("")
    setStatus("")
  }

  function pick(files: File[]) {
    const next = files[0]
    if (!next) return
    if (next.size > MAX_FILE) {
      setError(`${next.name} is over the 200 MB limit.`)
      setPhase("error")
      return
    }
    setFile(next)
    setResult(null)
    setPhase("idle")
    setError("")
    setProgress(0)
  }

  async function run() {
    if (!file || phase === "working") return
    const runToken = token.current + 1
    token.current = runToken
    setPhase("working")
    setProgress(0)
    setError("")
    setStatus("Preparing the converter — this first run downloads a small toolkit.")
    try {
      await loadFfmpeg()
      const onProgress = (value: number) => { if (token.current === runToken) setProgress(value) }
      if (direction === "video") {
        const blob = await videoToWav(file, onProgress)
        if (token.current !== runToken) return
        setResult({ url: URL.createObjectURL(blob), name: convertedName(file.name, "wav"), size: blob.size, type: "WAV" })
      } else {
        setStatus("Building the cover frame…")
        const coverBlob = cover ?? await makeCover(file, file.name)
        if (token.current !== runToken) return
        setStatus("Muxing the video…")
        const { blob, extension } = await audioToVideo(file, coverBlob, onProgress)
        if (token.current !== runToken) return
        setResult({
          url: URL.createObjectURL(blob),
          name: convertedName(file.name, extension),
          size: blob.size,
          type: extension.toUpperCase(),
        })
      }
      setPhase("done")
      setProgress(1)
      setStatus("")
    } catch (cause) {
      if (token.current !== runToken) return
      setPhase("error")
      setError(cause instanceof Error && cause.message.startsWith("That video")
        ? cause.message
        : "That file couldn't be converted. Try a shorter file, or check your connection for the one-time download.")
    }
  }

  function cancel() {
    token.current += 1
    resetFfmpeg()
    setPhase("idle")
    setProgress(0)
    setStatus("")
    setError("")
  }

  return (
    <section className="mc-shell" aria-label="Video and audio converter">
      <div className="mc-switch" role="group" aria-label="Conversion direction">
        <button type="button" aria-pressed={direction === "video"} onClick={() => switchDirection("video")}>
          <Film size={15} /> Video to audio
        </button>
        <button type="button" aria-pressed={direction === "audio"} onClick={() => switchDirection("audio")}>
          <Music4 size={15} /> Audio to video
        </button>
      </div>

      <p className="mc-lead">
        {direction === "video"
          ? "Pick a video and download its audio track as a lossless WAV file."
          : "Pick an audio file and get a shareable video with a cover frame."}
      </p>

      <div
        className="mc-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); pick(Array.from(event.dataTransfer.files)) }}
      >
        <button type="button" className="ae-primary" onClick={() => fileInput.current?.click()}>
          {direction === "video" ? <Film size={16} /> : <Music4 size={16} />}
          {file ? "Choose another file" : direction === "video" ? "Choose a video" : "Choose audio"}
        </button>
        <input ref={fileInput} type="file" accept={accept} hidden
          onChange={(event) => pick(Array.from(event.target.files ?? []))} />
        <p>{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "MP4, MOV, WebM, MKV, AVI, MP3, WAV, M4A or OGG. Up to 200 MB."}</p>
      </div>

      {direction === "audio" && (
        <div className="mc-cover">
          <span>Cover image <small>(optional — a gradient card is used otherwise)</small></span>
          <button type="button" className="ae-ghost" onClick={() => coverInput.current?.click()}>
            {cover ? cover.name : "Choose image"}
          </button>
          <input ref={coverInput} type="file" accept="image/*" hidden
            onChange={(event) => setCover(event.target.files?.[0] ?? null)} />
        </div>
      )}

      {phase === "working" && (
        <div className="mc-progress" role="status">
          <progress value={progress} max={1} />
          <div>
            <span>{status || "Converting…"}</span>
            <span>{Math.round(progress * 100)}%</span>
          </div>
          <button type="button" className="ae-ghost" onClick={cancel}><X size={14} /> Cancel</button>
        </div>
      )}

      {error && <p className="mc-error" role="alert">{error}</p>}

      {result && phase === "done" && (
        <div className="mc-result">
          <p><strong>{result.name}</strong> · {result.type} · {(result.size / 1024 / 1024).toFixed(1)} MB</p>
          <div className="mc-actions">
            <a className="ae-primary" href={result.url} download={result.name}><Download size={16} /> Download</a>
            <button type="button" className="ae-ghost" onClick={() => { setResult(null); setPhase("idle") }}>
              <ArrowLeftRight size={15} /> Convert another
            </button>
          </div>
        </div>
      )}

      {phase !== "working" && (
        <button type="button" className="ae-primary" onClick={() => void run()} disabled={!file}>
          <ArrowLeftRight size={16} /> {direction === "video" ? "Extract audio" : "Create video"}
        </button>
      )}

      <p className="mc-privacy">Everything runs on this device. Your files are never uploaded.</p>
    </section>
  )
}
