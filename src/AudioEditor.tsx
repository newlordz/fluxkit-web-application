import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react"
import { Copy, Download, FolderOpen, Pause, Play, Plus, Redo2, Scissors, Trash2, Undo2 } from "lucide-react"
import {
  addClip,
  applyHistory,
  deleteClip,
  mainInsertionIndex,
  moveClip,
  newHistory,
  projectDuration,
  redoHistory,
  setFade,
  setGain,
  splitAt,
  timelineClips,
  trimClip,
  undoHistory,
  type Clip,
  type ProjectState,
  type TrackId,
} from "./audioEditor/model.ts"
import { buildSchedule } from "./audioEditor/schedule.ts"
import { createProjectStore, type ProjectSummary, type ProjectStore } from "./audioEditor/storage.ts"
import { computePeaks, drawWaveform } from "./audioEditor/waveform.ts"
import { encodeWav } from "./audioEditor/wav.ts"
import { encodeMp3 } from "./audioEditor/mp3.ts"
import ProjectLibrary from "./audioEditor/ProjectLibrary.tsx"

const MAX_FILE = 200 * 1024 * 1024
const MAX_DECODED_SECONDS = 10 * 60
const PX_PER_SECOND = 40
const HANDOFF_KEY = "masterfilepro-audio-handoff"
const LAST_KEY = "masterfilepro-audio-last"

type DragState = { id: string; startX: number; startY: number; origin: number; track: TrackId }
type TrimState = { id: string; edge: "start" | "end"; startX: number; delta: number }

const trackAtPoint = (clientX: number, clientY: number): TrackId | undefined =>
  (document.elementFromPoint(clientX, clientY)?.closest("[data-track]") as HTMLElement | null)?.dataset
    .track as TrackId | undefined

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `ae-${Date.now()}-${Math.random().toString(36).slice(2)}`

interface LoadedSource {
  id: string
  name: string
  type: string
  size: number
  lastModified: number
  duration: number
  buffer: AudioBuffer
}

export default function AudioEditor({
  initialFile,
}: {
  initialFile?: File
  currentUser?: unknown
  onComplete?: () => void
}) {
  const [history, setHistory] = useState(() => newHistory({ clips: [] }))
  const [sources, setSources] = useState<Map<string, LoadedSource>>(new Map())
  const [projectId, setProjectId] = useState(() => newId())
  const [projectName, setProjectName] = useState("")
  const [summaries, setSummaries] = useState<ProjectSummary[]>([])
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [playhead, setPlayhead] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [notice, setNotice] = useState("")
  const [playing, setPlaying] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState<"mp3" | "wav">("mp3")
  const [exportBitrate, setExportBitrate] = useState<128 | 192>(128)
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)

  const state = history.present
  const storeRef = useRef<ProjectStore | null>(null)
  const contextRef = useRef<AudioContext | null>(null)
  const pickerRef = useRef<HTMLInputElement | null>(null)
  const decodedRef = useRef(0)
  const sourceNodesRef = useRef<AudioBufferSourceNode[]>([])
  const playStartRef = useRef(0)
  const playFromRef = useRef(0)
  const rafRef = useRef(0)
  // Synchronous guard: `playing` only flips after resume() settles, so two fast presses
  // would both schedule nodes and the later set would orphan the earlier one.
  const startingRef = useRef(false)

  const duration = projectDuration(state)
  const clips = useMemo(() => timelineClips(state), [state])

  const getContext = () => (contextRef.current ??= new AudioContext())

  const commit = (operation: (current: ProjectState) => ProjectState) => {
    setHistory((current) => {
      const next = operation(current.present)
      return next === current.present ? current : applyHistory(current, next)
    })
  }

  // Preview and export share this one scheduler (and therefore buildSchedule), so the
  // rendered mix always matches what the playhead auditioned.
  function schedulePlayback(context: BaseAudioContext, destination: AudioNode, from: number) {
    const schedule = buildSchedule(state, from)
    const nodes: AudioBufferSourceNode[] = []
    for (const entry of schedule.entries) {
      const source = sources.get(entry.sourceId)
      if (!source) continue
      const node = context.createBufferSource()
      node.buffer = source.buffer
      const gain = context.createGain()
      const at = context.currentTime + entry.when
      if (entry.fadeIn > 0) {
        gain.gain.setValueAtTime(0, at)
        gain.gain.linearRampToValueAtTime(entry.gain, at + entry.fadeIn)
      } else {
        gain.gain.setValueAtTime(entry.gain, at)
      }
      if (entry.fadeOut > 0) {
        const fadeStart = at + Math.max(entry.fadeIn, entry.duration - entry.fadeOut)
        gain.gain.setValueAtTime(entry.gain, fadeStart)
        gain.gain.linearRampToValueAtTime(0, at + entry.duration)
      }
      node.connect(gain)
      gain.connect(destination)
      node.start(at, entry.offset, entry.duration)
      nodes.push(node)
    }
    return nodes
  }

  function stopPlayback() {
    cancelAnimationFrame(rafRef.current)
    for (const node of sourceNodesRef.current) {
      try {
        node.stop()
      } catch {
        /* already stopped */
      }
    }
    sourceNodesRef.current = []
    startingRef.current = false
    setPlaying(false)
  }

  async function togglePlay() {
    if (startingRef.current) return
    if (playing) {
      stopPlayback()
      return
    }
    if (duration <= 0) return
    const context = getContext()
    startingRef.current = true
    try {
      await context.resume()
    } finally {
      startingRef.current = false
    }
    // Restarting from the very end replays the mix from the top.
    const from = playhead >= duration - 0.01 ? 0 : playhead
    setPlayhead(from)
    playFromRef.current = from
    playStartRef.current = context.currentTime
    sourceNodesRef.current = schedulePlayback(context, context.destination, from)
    setPlaying(true)
    const end = duration
    const tick = () => {
      const next = playFromRef.current + (context.currentTime - playStartRef.current)
      setPlayhead(Math.min(end, next))
      if (next >= end) {
        stopPlayback()
        return
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }

  async function exportMix() {
    if (exporting) return
    setExporting(true)
    setExportProgress(0)
    try {
      // A fresh offline graph per render: the realtime context keeps auditioning untouched.
      const length = Math.max(1, Math.ceil(duration * 44100))
      const offline = new OfflineAudioContext(2, length, 44100)
      schedulePlayback(offline, offline.destination, 0)
      const rendered = await offline.startRendering()
      const left = rendered.getChannelData(0)
      const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left
      let bytes: Uint8Array
      let mime: string
      let extension: string
      if (exportFormat === "wav") {
        bytes = encodeWav([left, right], 44100)
        mime = "audio/wav"
        extension = "wav"
      } else {
        bytes = await encodeMp3(left, right, 44100, exportBitrate, setExportProgress)
        mime = "audio/mpeg"
        extension = "mp3"
      }
      // bytes is ArrayBuffer-backed; the cast narrows away the SharedArrayBuffer union BlobPart rejects.
      const view = new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength)
      const blob = new Blob([view], { type: mime })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `masterfilepro-mix.${extension}`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1500)
      setNotice(`Mix exported as ${extension.toUpperCase()}.`)
    } catch {
      setNotice("Export failed. Try a shorter mix or the other format.")
    } finally {
      setExporting(false)
      setExportOpen(false)
    }
  }

  const dragRef = useRef<DragState | null>(null)
  const trimRef = useRef<TrimState | null>(null)
  const [dragPreview, setDragPreview] = useState<{ id: string; track: TrackId; start: number } | null>(null)
  const [trimPreview, setTrimPreview] = useState<TrimState | null>(null)

  const startDrag = (event: ReactPointerEvent<HTMLElement>, clip: { id: string; track: TrackId; start: number }) => {
    if (event.button !== 0) return
    dragRef.current = { id: clip.id, startX: event.clientX, startY: event.clientY, origin: clip.start, track: clip.track }
    // Capture on the lane, not the clip: a cross-lane preview remounts the clip button,
    // which would take the capture (and the pointerup) with it. The lane stays mounted.
    const lane = event.currentTarget.closest(".ae-lane") as HTMLElement | null
    lane?.setPointerCapture(event.pointerId)
  }

  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const track = trackAtPoint(event.clientX, event.clientY) ?? drag.track
    const delta = (event.clientX - drag.startX) / (PX_PER_SECOND * zoom)
    const start = track === "overlay" ? Math.max(0, drag.origin + delta) : 0
    setDragPreview({ id: drag.id, track, start })
  }

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    setDragPreview(null)
    // A tap selects; it must not snapshot an unchanged project.
    // Capture sits on the lane, so the click is retargeted there and selection happens here.
    if (Math.abs(event.clientX - drag.startX) < 3 && Math.abs(event.clientY - drag.startY) < 3) {
      setSelectedId(drag.id)
      return
    }
    const target = trackAtPoint(event.clientX, event.clientY)
    if (!target) return
    const delta = (event.clientX - drag.startX) / (PX_PER_SECOND * zoom)
    const clip = state.clips.find((item) => item.id === drag.id)
    if (!clip) return
    if (target === "overlay") {
      const start = Math.max(0, (drag.track === "overlay" ? clip.start : drag.origin) + delta)
      if (clip.track === "overlay" && Math.abs(start - clip.start) < 0.001) return
      commit((current) => moveClip(current, drag.id, "overlay", start))
      return
    }
    const dropAt = Math.max(0, drag.origin + delta)
    const index = mainInsertionIndex(state, drag.id, dropAt)
    const currentIndex = state.clips
      .filter((item) => item.track === "main")
      .findIndex((item) => item.id === drag.id)
    if (clip.track === "main" && index === currentIndex) return
    commit((current) => moveClip(current, drag.id, "main", 0, index))
  }

  const cancelDrag = () => {
    dragRef.current = null
    setDragPreview(null)
  }

  const startTrim = (event: ReactPointerEvent<HTMLElement>, clip: { id: string }, edge: "start" | "end") => {
    if (event.button !== 0) return
    event.stopPropagation()
    trimRef.current = { id: clip.id, edge, startX: event.clientX, delta: 0 }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const moveTrim = (event: ReactPointerEvent<HTMLElement>) => {
    const trim = trimRef.current
    if (!trim) return
    const delta = (event.clientX - trim.startX) / (PX_PER_SECOND * zoom)
    // Keep the ref in step with the preview: endTrim reads delta from here to commit.
    trimRef.current = { ...trim, delta }
    setTrimPreview(trimRef.current)
  }

  const endTrim = () => {
    const trim = trimRef.current
    trimRef.current = null
    setTrimPreview(null)
    if (!trim || Math.abs(trim.delta) < 0.01) return
    commit((current) => trimClip(current, trim.id, trim.edge, trim.delta))
  }

  const cancelTrim = () => {
    trimRef.current = null
    setTrimPreview(null)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault()
        setHistory(event.shiftKey ? redoHistory : undoHistory)
        return
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault()
        commit((current) => deleteClip(current, selectedId))
        setSelectedId(null)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [selectedId, commit])

  useEffect(
    () => () => stopPlayback(),
    // Only on unmount: stopPlayback reads refs, so the first closure is still correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  async function addFiles(files: File[]) {
    for (const file of files) {
      if (file.size > MAX_FILE) {
        setNotice(`${file.name} is over the 200 MB limit.`)
        continue
      }
      try {
        const buffer = await getContext().decodeAudioData(await file.arrayBuffer())
        if (decodedRef.current + buffer.duration > MAX_DECODED_SECONDS) {
          setNotice("That would pass the 10-minute limit. Try a shorter file or remove a clip first.")
          continue
        }
        decodedRef.current += buffer.duration
        const sourceId = newId()
        const source: LoadedSource = {
          id: sourceId,
          name: file.name,
          type: file.type,
          size: file.size,
          lastModified: file.lastModified,
          duration: buffer.duration,
          buffer,
        }
        setSources((current) => new Map(current).set(sourceId, source))
        const clip: Clip = {
          id: newId(),
          track: "main",
          name: file.name,
          sourceId,
          start: 0,
          inPoint: 0,
          duration: buffer.duration,
          sourceDuration: buffer.duration,
          gain: 1,
          fadeIn: 0,
          fadeOut: 0,
        }
        commit((current) => addClip(current, clip))
      } catch {
        setNotice(`${file.name} couldn't be opened. Try MP3, WAV, M4A or OGG.`)
      }
    }
  }

  useEffect(() => {
    if (initialFile) void addFiles([initialFile])
    // Intentionally run once for the staged file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (typeof indexedDB === "undefined") {
      setNotice("Saving is unavailable in this browser. You can still edit and export.")
      return
    }
    const store = createProjectStore(indexedDB)
    storeRef.current = store
    void store
      .list()
      .then(setSummaries)
      .catch(() => setNotice("Saving is unavailable in this browser."))
    const handoff = localStorage.getItem(HANDOFF_KEY)
    const last = handoff ?? localStorage.getItem(LAST_KEY)
    if (handoff) localStorage.removeItem(HANDOFF_KEY)
    if (last) void openProject(last)
    else setLibraryOpen(true)
    return () => {
      void store.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function openProject(id: string) {
    const store = storeRef.current
    if (!store) return
    const stored = await store.load(id)
    if (!stored) return
    const restored = new Map<string, LoadedSource>()
    for (const meta of stored.state.sources) {
      const blob = await store.loadSource(meta.id)
      if (!blob) continue
      try {
        const buffer = await getContext().decodeAudioData(await blob.arrayBuffer())
        restored.set(meta.id, { ...meta, buffer })
      } catch {
        /* source skipped; clip stays marked unavailable */
      }
    }
    setSources(restored)
    decodedRef.current = Array.from(restored.values()).reduce(
      (sum, source) => sum + source.duration,
      0,
    )
    setProjectId(stored.id)
    setProjectName(stored.name)
    setHistory(newHistory({ clips: stored.state.clips }))
    setLibraryOpen(false)
    localStorage.setItem(LAST_KEY, stored.id)
  }

  const selected = clips.find((clip) => clip.id === selectedId) ?? null

  return (
    <section className="ae-shell" aria-label="Audio editor">
      <header className="ae-toolbar">
        <div className="ae-toolbar-group">
          <button type="button" className="ae-primary" onClick={() => pickerRef.current?.click()}>
            <Plus size={16} /> Add audio
          </button>
          <input
            ref={pickerRef}
            type="file"
            accept="audio/*"
            multiple
            hidden
            onChange={(event) => void addFiles(Array.from(event.target.files ?? []))}
          />
          <button type="button" className="ae-ghost" onClick={() => setLibraryOpen(true)}>
            <FolderOpen size={16} /> Projects
          </button>
        </div>
        <div className="ae-toolbar-group">
          <button
            type="button"
            className="ae-ghost"
            aria-label="Undo"
            disabled={history.past.length === 0}
            onClick={() => setHistory(undoHistory)}
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="ae-ghost"
            aria-label="Redo"
            disabled={history.future.length === 0}
            onClick={() => setHistory(redoHistory)}
          >
            <Redo2 size={16} />
          </button>
          <button
            type="button"
            className="ae-ghost"
            aria-label="Zoom in"
            onClick={() => setZoom((value) => Math.min(8, value * 1.5))}
          >
            +
          </button>
          <button
            type="button"
            className="ae-ghost"
            aria-label="Zoom out"
            onClick={() => setZoom((value) => Math.max(0.5, value / 1.5))}
          >
            −
          </button>
        </div>
        <div className="ae-toolbar-group">
          <button
            type="button"
            className="ae-primary"
            aria-label={playing ? "Pause" : "Play"}
            aria-pressed={playing}
            onClick={() => void togglePlay()}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button
            type="button"
            className="ae-primary"
            onClick={() => setExportOpen(true)}
            disabled={duration === 0 || exporting}
          >
            <Download size={16} /> {exporting ? `Exporting ${Math.round(exportProgress * 100)}%` : "Export"}
          </button>
        </div>
      </header>

      {notice && (
        <p className="ae-notice" role="status">
          {notice}
        </p>
      )}

      {selected && (
        <div className="ae-clip-toolbar">
          <button
            type="button"
            className="ae-ghost"
            onClick={() => {
              commit((current) => deleteClip(current, selected.id))
              // Clear the selection too, or a later Backspace re-deletes a missing id and
              // records a duplicate history snapshot that swallows an undo step.
              setSelectedId(null)
            }}
          >
            <Trash2 size={16} /> Delete
          </button>
          <button
            type="button"
            className="ae-ghost"
            onClick={() => commit((current) => splitAt(current, selected.id, playhead - selected.start, newId()))}
          >
            <Scissors size={16} /> Split
          </button>
          <button
            type="button"
            className="ae-ghost"
            onClick={() =>
              commit((current) =>
                addClip(current, {
                  ...selected,
                  id: newId(),
                  name: `${selected.name} copy`,
                  start: selected.track === "overlay" ? selected.start + selected.duration : 0,
                }),
              )
            }
          >
            <Copy size={16} /> Duplicate
          </button>
          <label className="ae-slider">
            <span>Volume</span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={selected.gain}
              onChange={(event) => commit((current) => setGain(current, selected.id, Number(event.target.value)))}
            />
          </label>
          <label className="ae-slider">
            <span>Fade in</span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={selected.fadeIn}
              onChange={(event) => commit((current) => setFade(current, selected.id, "in", Number(event.target.value)))}
            />
          </label>
          <label className="ae-slider">
            <span>Fade out</span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={selected.fadeOut}
              onChange={(event) => commit((current) => setFade(current, selected.id, "out", Number(event.target.value)))}
            />
          </label>
        </div>
      )}

      <div className="ae-lanes" style={{ "--ae-zoom": zoom } as CSSProperties}>
        {(["main", "overlay"] as const).map((track) => (
          <div
            className={`ae-lane ae-lane-${track}`}
            key={track}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={cancelDrag}
          >
            <span className="ae-lane-label">{track === "main" ? "Main" : "Overlay"}</span>
            <div
              className="ae-lane-track"
              data-track={track}
              style={{ width: `${Math.max(100, (duration + 2) * PX_PER_SECOND * zoom)}px` }}
              onPointerDown={(event) => {
                // Empty lane only: a clip (or its trim handle) starts a drag instead.
                if (event.target !== event.currentTarget) return
                const rect = event.currentTarget.getBoundingClientRect()
                setPlayhead(Math.max(0, Math.min(duration, (event.clientX - rect.left) / (PX_PER_SECOND * zoom))))
              }}
            >
              {clips
                .filter((clip) => (dragPreview?.id === clip.id ? dragPreview.track : clip.track) === track)
                .map((clip) => {
                  const preview = dragPreview?.id === clip.id ? dragPreview : null
                  const trim = trimPreview?.id === clip.id ? trimPreview : null
                  const shownStart = preview ? preview.start : clip.start
                  const pixels = PX_PER_SECOND * zoom
                  let left = shownStart * pixels
                  let width = Math.max(24, clip.duration * pixels)
                  if (trim) {
                    if (trim.edge === "start") {
                      left += trim.delta * pixels
                      width = Math.max(24, width - trim.delta * pixels)
                    } else {
                      width = Math.max(24, width + trim.delta * pixels)
                    }
                  }
                  return (
                    <button
                      type="button"
                      key={clip.id}
                      className={`ae-clip${selectedId === clip.id ? " is-selected" : ""}`}
                      style={{ left: `${left}px`, width: `${width}px` }}
                      onClick={() => setSelectedId(clip.id)}
                      onPointerDown={(event) => startDrag(event, clip)}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                    >
                      <span className="ae-clip-name">{clip.name}</span>
                      <ClipWave source={sources.get(clip.sourceId)} />
                      <span
                        className="ae-trim ae-trim-start"
                        role="slider"
                        aria-label={`Trim start of ${clip.name}`}
                        aria-valuemin={0}
                        aria-valuemax={Math.round(clip.duration * 100) / 100}
                        aria-valuenow={Math.round(clip.inPoint * 100) / 100}
                        tabIndex={0}
                        onPointerDown={(event) => startTrim(event, clip, "start")}
                        onPointerMove={moveTrim}
                        onPointerUp={endTrim}
                        onPointerCancel={cancelTrim}
                      />
                      <span
                        className="ae-trim ae-trim-end"
                        role="slider"
                        aria-label={`Trim end of ${clip.name}`}
                        aria-valuemin={0}
                        aria-valuemax={Math.round(clip.duration * 100) / 100}
                        aria-valuenow={Math.round(clip.duration * 100) / 100}
                        tabIndex={0}
                        onPointerDown={(event) => startTrim(event, clip, "end")}
                        onPointerMove={moveTrim}
                        onPointerUp={endTrim}
                        onPointerCancel={cancelTrim}
                      />
                    </button>
                  )
                })}
              <div className="ae-playhead" style={{ left: `${playhead * PX_PER_SECOND * zoom}px` }} />
            </div>
          </div>
        ))}
      </div>

      <footer className="ae-footer">
        <span>
          {clips.length} clip{clips.length === 1 ? "" : "s"} · {duration.toFixed(1)}s
        </span>
        <span>{projectName || "Untitled draft"}</span>
      </footer>

      {exportOpen && (
        <div className="ae-export" role="dialog" aria-modal="true" aria-label="Export mix">
          <h3>Export mix</h3>
          <label>
            <input type="radio" name="format" checked={exportFormat === "mp3"} onChange={() => setExportFormat("mp3")} /> MP3
          </label>
          <label>
            <input type="radio" name="format" checked={exportFormat === "wav"} onChange={() => setExportFormat("wav")} /> WAV
            (lossless)
          </label>
          {exportFormat === "mp3" && (
            <label>
              Quality
              <select
                value={exportBitrate}
                onChange={(event) => setExportBitrate(Number(event.target.value) as 128 | 192)}
              >
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps</option>
              </select>
            </label>
          )}
          <button type="button" className="ae-primary" onClick={() => void exportMix()} disabled={exporting}>
            <Download size={16} />
            {exporting ? `Exporting ${Math.round(exportProgress * 100)}%` : "Download"}
          </button>
          <button type="button" className="ae-ghost" onClick={() => setExportOpen(false)}>
            Cancel
          </button>
        </div>
      )}

      {libraryOpen && (
        <ProjectLibrary
          projects={summaries}
          onOpen={(id) => void openProject(id)}
          onNew={() => {
            setProjectId(newId())
            setProjectName("")
            setHistory(newHistory({ clips: [] }))
            setSources(new Map())
            decodedRef.current = 0
            setLibraryOpen(false)
          }}
          onDelete={(id) => {
            const store = storeRef.current
            if (!store) return
            void store
              .deleteProject(id)
              .then(() => store.list())
              .then(setSummaries)
          }}
          onClose={() => setLibraryOpen(false)}
          storageNote="Projects stay in this browser. Clearing site data removes them."
        />
      )}
    </section>
  )
}

function ClipWave({ source }: { source?: LoadedSource }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!ref.current || !source) return
    drawWaveform(ref.current, computePeaks(source.buffer, 160), "#f7b955")
  }, [source])
  return <canvas ref={ref} className="ae-wave" aria-hidden />
}
