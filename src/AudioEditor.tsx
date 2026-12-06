import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { FolderOpen, Plus, Redo2, Trash2, Undo2 } from "lucide-react"
import {
  addClip,
  applyHistory,
  deleteClip,
  newHistory,
  projectDuration,
  redoHistory,
  timelineClips,
  undoHistory,
  type Clip,
  type ProjectState,
} from "./audioEditor/model.ts"
import { createProjectStore, type ProjectSummary, type ProjectStore } from "./audioEditor/storage.ts"
import { computePeaks, drawWaveform } from "./audioEditor/waveform.ts"
import ProjectLibrary from "./audioEditor/ProjectLibrary.tsx"

const MAX_FILE = 200 * 1024 * 1024
const MAX_DECODED_SECONDS = 10 * 60
const HANDOFF_KEY = "masterfilepro-audio-handoff"
const LAST_KEY = "masterfilepro-audio-last"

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

  const state = history.present
  const storeRef = useRef<ProjectStore | null>(null)
  const contextRef = useRef<AudioContext | null>(null)
  const pickerRef = useRef<HTMLInputElement | null>(null)
  const decodedRef = useRef(0)

  const duration = projectDuration(state)
  const clips = useMemo(() => timelineClips(state), [state])

  const getContext = () => (contextRef.current ??= new AudioContext())

  const commit = (operation: (current: ProjectState) => ProjectState) => {
    setHistory((current) => {
      const next = operation(current.present)
      return next === current.present ? current : applyHistory(current, next)
    })
  }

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
        <div className="ae-toolbar-group" />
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
            onClick={() => commit((current) => deleteClip(current, selected.id))}
          >
            <Trash2 size={16} /> Delete
          </button>
        </div>
      )}

      <div className="ae-lanes" style={{ "--ae-zoom": zoom } as CSSProperties}>
        {(["main", "overlay"] as const).map((track) => (
          <div className={`ae-lane ae-lane-${track}`} key={track}>
            <span className="ae-lane-label">{track === "main" ? "Main" : "Overlay"}</span>
            <div
              className="ae-lane-track"
              style={{ width: `${Math.max(100, (duration + 2) * 40 * zoom)}px` }}
            >
              {clips
                .filter((clip) => clip.track === track)
                .map((clip) => (
                  <button
                    type="button"
                    key={clip.id}
                    className={`ae-clip${selectedId === clip.id ? " is-selected" : ""}`}
                    style={{
                      left: `${clip.start * 40 * zoom}px`,
                      width: `${Math.max(24, clip.duration * 40 * zoom)}px`,
                    }}
                    onClick={() => setSelectedId(clip.id)}
                  >
                    <span className="ae-clip-name">{clip.name}</span>
                    <ClipWave source={sources.get(clip.sourceId)} />
                  </button>
                ))}
              <div className="ae-playhead" style={{ left: `${playhead * 40 * zoom}px` }} />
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
