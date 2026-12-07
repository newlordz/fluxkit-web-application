import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"
import {
  Copy,
  Download,
  FolderOpen,
  Maximize2,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Scissors,
  Trash2,
  Undo2,
} from "lucide-react"
import {
  addClip,
  applyHistory,
  deleteClip,
  mainInsertionIndex,
  MAX_CLIPS_PER_LANE,
  duplicateClip,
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
import {
  createProjectStore,
  type ProjectStore,
  type ProjectSummary,
  type StoredProject,
} from "./audioEditor/storage.ts"
import { computePeaks, drawWaveform } from "./audioEditor/waveform.ts"
import { encodeWav } from "./audioEditor/wav.ts"
import { encodeMp3 } from "./audioEditor/mp3.ts"
import ProjectLibrary from "./audioEditor/ProjectLibrary.tsx"

const MAX_FILE = 200 * 1024 * 1024
const MAX_DECODED_SECONDS = 10 * 60
const PX_PER_SECOND = 40
const HANDOFF_KEY = "masterfilepro-audio-handoff"
const LAST_KEY = "masterfilepro-audio-last"
// The writer id lives in window.name: it survives a refresh but, unlike sessionStorage,
// is not copied into window.open popups. A copied id made the full-screen tab think it
// was the same writer as the original, so neither side ever demoted the other.
const TAB_NAME_PREFIX = "masterfilepro-audio-tab:"
const CHANNEL_NAME = "masterfilepro-audio"

// Blocked or partitioned storage throws on access; memory editing must outlive that.
function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* storage unavailable; the editor still works in memory */
  }
}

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
  // The original file is kept so a reopened project can be re-saved without re-encoding.
  file: Blob
}

type SaveStatus = "idle" | "saving" | "saved" | "error" | "memory"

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
  const togglePlayRef = useRef<() => void>(() => {})

  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle")
  const [saveNote, setSaveNote] = useState("")
  const [conflictReload, setConflictReload] = useState(false)
  const [revision, setRevision] = useState(0)
  const [readOnly, setReadOnly] = useState(false)
  const [handoffPending, setHandoffPending] = useState(false)
  const [claimEpoch, setClaimEpoch] = useState(0)
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null)
  // Autosaves must not relabel a named project as a draft in the library.
  const kindRef = useRef<"draft" | "saved">("draft")
  const persistRequestedRef = useRef(false)
  // Set when storage holds newer content than this editor; further autosaves would overwrite it.
  const conflictRef = useRef(false)
  const zoomTouchedRef = useRef(false)
  const fittedRef = useRef<string | null>(null)
  const laneTrackRef = useRef<HTMLDivElement | null>(null)
  const autosaveTimer = useRef<number | undefined>(undefined)
  const channelRef = useRef<BroadcastChannel | null>(null)
  const tabIdRef = useRef("")
  const stoppedRef = useRef(false)
  const createdAtRef = useRef(Date.now())
  const latestRef = useRef({ projectId, projectName, state, sources, revision, exportFormat, exportBitrate })
  latestRef.current = { projectId, projectName, state, sources, revision, exportFormat, exportBitrate }

  const tabId = useMemo(() => {
    if (typeof window === "undefined") return newId()
    // Embedded and test windows may expose no name or deny writes; identity still works per load.
    const current = typeof window.name === "string" ? window.name : ""
    if (current.startsWith(TAB_NAME_PREFIX)) return current.slice(TAB_NAME_PREFIX.length)
    const created = newId()
    try {
      window.name = `${TAB_NAME_PREFIX}${created}`
    } catch {
      /* sandboxed window */
    }
    return created
  }, [])
  tabIdRef.current = tabId

  const duration = projectDuration(state)
  const clips = useMemo(() => timelineClips(state), [state])

  const getContext = () => (contextRef.current ??= new AudioContext())

  const commit = (operation: (current: ProjectState) => ProjectState) => {
    if (readOnly) return
    setHistory((current) => {
      const next = operation(current.present)
      return next === current.present ? current : applyHistory(current, next)
    })
  }

  // Export settings are read from latestRef so a slow save still stores what the user saw.
  function storedState() {
    const current = latestRef.current
    return {
      clips: current.state.clips,
      sources: Array.from(current.sources.values()).map(({ id, name, type, size, lastModified, duration }) => ({
        id,
        name,
        type,
        size,
        lastModified,
        duration,
      })),
      exportFormat: current.exportFormat,
      exportBitrate: current.exportBitrate,
    }
  }

  function sourceBlobs() {
    return Array.from(latestRef.current.sources.values()).map(({ id, file }) => ({ id, blob: file }))
  }

  const defaultName = () => {
    const first = Array.from(latestRef.current.sources.values())[0]
    const stamp = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })
    return first ? `${first.name.replace(/\.[^.]+$/, "")} mix` : `Audio draft ${stamp}`
  }

  // Ask once for durable storage; browsers may decline and that is fine, the save still lands.
  function persistOnce() {
    if (persistRequestedRef.current) return
    persistRequestedRef.current = true
    try {
      void navigator.storage?.persist?.()?.catch(() => undefined)
    } catch {
      /* unsupported */
    }
  }

  function refreshStorage() {
    void storeRef.current
      ?.estimate()
      .then((next) => {
        if (next) setStorage(next)
      })
      .catch(() => undefined)
  }

  function record(kind: "draft" | "saved"): StoredProject {
    const { projectId: id, projectName: name, revision: rev } = latestRef.current
    return {
      id,
      name: name || defaultName(),
      kind,
      revision: rev,
      createdAt: createdAtRef.current,
      updatedAt: Date.now(),
      state: storedState(),
    }
  }

  function noteSaved(message: string) {
    setSaveStatus("saved")
    setSaveNote(message)
    setHandoffPending(true)
  }

  async function writeDraft() {
    const store = storeRef.current
    if (!store || readOnly || stoppedRef.current || conflictRef.current) return
    // A blank editor (first visit, nothing added) must not plant an empty draft in the library.
    if (latestRef.current.state.clips.length === 0 && latestRef.current.sources.size === 0) return
    // A throttled background tab can keep autosaving after another tab took the project over,
    // which would write this stale snapshot over the new owner's edits.
    const id = latestRef.current.projectId
    const owner = await store.owner(id)
    if (owner && owner.tabId !== tabIdRef.current) {
      setReadOnly(true)
      setSaveNote("Editing continues in the other tab.")
      channelRef.current?.postMessage({ type: "claim", projectId: id, tabId: owner.tabId })
      return
    }
    setSaveStatus("saving")
    const result = await store.saveDraft(record(kindRef.current), sourceBlobs(), tabIdRef.current)
    if (result.ok) {
      // Record the draft as last-opened so a refresh resumes it instead of a blank editor.
      writeLocal(LAST_KEY, id)
      setConflictReload(false)
      persistOnce()
      refreshStorage()
      noteSaved("Saved just now")
      setSummaries(await store.list())
      channelRef.current?.postMessage({ type: "saved", projectId: latestRef.current.projectId })
      return
    }
    if (result.reason === "conflict") {
      const current = await store.owner(id)
      if (current && current.tabId !== tabIdRef.current) {
        setReadOnly(true)
        setSaveNote("Editing continues in the other tab.")
        setSaveStatus("idle")
        return
      }
      // Our own named save committed while this queued draft was in flight; that revision is
      // already adopted here, so treating it as foreign would block autosave for no reason.
      if (result.latest?.revision === latestRef.current.revision) {
        setSaveStatus("saved")
        return
      }
      // Storage holds content this editor has never seen. Adopting the revision alone would let
      // the next autosave overwrite it, so stop autosaving and be explicit about the choice.
      conflictRef.current = true
      setConflictReload(true)
      setSaveStatus("error")
      setSaveNote(
        "A newer version of this project was saved in another tab. Reload the latest version, or use Save as copy to keep your edits.",
      )
      return
    }
    setSaveStatus(result.reason === "quota" ? "error" : "memory")
    setSaveNote(
      result.reason === "quota"
        ? "This browser is out of space. Export your mix and delete old projects."
        : "Saving is unavailable in this browser. Export before closing the tab.",
    )
  }

  // saveNow takes no arguments: the current record and revision are always the latest ones.
  async function saveNow() {
    const store = storeRef.current
    if (!store || readOnly) return
    setSaveStatus("saving")
    const result = await store.saveProject(
      record("saved"),
      sourceBlobs(),
      latestRef.current.revision,
      tabIdRef.current,
    )
    if (result.ok) {
      kindRef.current = "saved"
      conflictRef.current = false
      setConflictReload(false)
      setRevision(result.revision)
      setProjectName((name) => name || defaultName())
      latestRef.current = {
        ...latestRef.current,
        revision: result.revision,
        projectName: latestRef.current.projectName || defaultName(),
      }
      persistOnce()
      refreshStorage()
      noteSaved("Saved just now")
      setSummaries(await store.list())
      channelRef.current?.postMessage({ type: "saved", projectId: latestRef.current.projectId })
      return
    }
    if (result.reason === "conflict") {
      conflictRef.current = true
      setConflictReload(true)
      setSaveStatus("error")
      setSaveNote(
        "A newer version of this project was saved in another tab. Reload the latest version, or use Save as copy to keep your edits.",
      )
      return
    }
    setSaveStatus(result.reason === "quota" ? "error" : "memory")
    setSaveNote("Couldn't save. Export your mix before closing the tab.")
  }

  async function saveAsCopy() {
    const store = storeRef.current
    if (!store || readOnly) return
    const fresh = newId()
    // The editor adopts the copy's name, or the draft autosave that follows would write the
    // old name back over it and leave two identically named projects in the library.
    const name = `${projectName || defaultName()} copy`
    const result = await store.saveProject(
      { ...record("saved"), id: fresh, name, revision: 0 },
      sourceBlobs(),
      0,
      tabIdRef.current,
    )
    if (result.ok) {
      // Repoint only once the copy exists, so a failed write leaves the editor on the original.
      kindRef.current = "saved"
      conflictRef.current = false
      setConflictReload(false)
      setProjectId(fresh)
      setProjectName(name)
      setRevision(result.revision)
      createdAtRef.current = Date.now()
      persistOnce()
      refreshStorage()
      latestRef.current = {
        ...latestRef.current,
        projectId: fresh,
        projectName: name,
        revision: result.revision,
      }
      writeLocal(LAST_KEY, fresh)
      noteSaved("Saved as a copy")
      setSummaries(await store.list())
      channelRef.current?.postMessage({ type: "saved", projectId: fresh })
    } else {
      setSaveStatus(result.reason === "quota" ? "error" : "memory")
      setSaveNote("Couldn't save a copy. Export your mix before closing the tab.")
    }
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
  // The key listener is registered once per selection; a ref hands it the latest transport.
  togglePlayRef.current = () => void togglePlay()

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

  // The main lane is magnetic: a dragged clip lands at the insertion point for the
  // pointer, so preview the clip at that prospective start rather than the lane origin.
  const mainPreviewStart = (clipId: string, dropAt: number) => {
    const index = mainInsertionIndex(state, clipId, dropAt)
    const others = state.clips.filter((item) => item.track === "main" && item.id !== clipId)
    let cursor = 0
    for (let i = 0; i < index && i < others.length; i += 1) cursor += others[i].duration
    return cursor
  }

  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const track = trackAtPoint(event.clientX, event.clientY) ?? drag.track
    const delta = (event.clientX - drag.startX) / (PX_PER_SECOND * zoom)
    const dropAt = Math.max(0, drag.origin + delta)
    const start = track === "overlay" ? dropAt : mainPreviewStart(drag.id, dropAt)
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
      const overlaps = state.clips.some(
        (other) =>
          other.track === "overlay" &&
          other.id !== clip.id &&
          start < other.start + other.duration &&
          other.start < start + clip.duration,
      )
      if (overlaps) {
        setNotice("Overlay clips can't overlap. Drop it on a free spot.")
        return
      }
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

  const nudgeSelected = (direction: number) => {
    if (!selectedId) return
    const current = latestRef.current.state
    const clip = current.clips.find((item) => item.id === selectedId)
    if (!clip) return
    if (clip.track === "overlay") {
      const start = Math.max(0, clip.start + direction)
      const overlaps = current.clips.some(
        (other) =>
          other.track === "overlay" &&
          other.id !== clip.id &&
          start < other.start + other.duration &&
          other.start < start + clip.duration,
      )
      if (overlaps) {
        setNotice("Overlay clips can't overlap. Nudge it to a free spot.")
        return
      }
      if (Math.abs(start - clip.start) < 0.001) return
      commit((next) => moveClip(next, clip.id, "overlay", start))
      return
    }
    const main = current.clips.filter((item) => item.track === "main")
    const index = main.findIndex((item) => item.id === clip.id)
    const target = index + (direction > 0 ? 1 : -1)
    if (target < 0 || target >= main.length) return
    commit((next) => moveClip(next, clip.id, "main", 0, target))
  }

  // Arrow keys move a focused trim handle by a tenth of a second (one second with Shift).
  const nudgeTrim = (event: ReactKeyboardEvent<HTMLElement>, clip: Clip, edge: "start" | "end") => {
    const step = event.shiftKey ? 1 : 0.1
    const direction =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? step
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? -step
          : 0
    if (direction === 0) return
    event.preventDefault()
    event.stopPropagation()
    commit((current) => trimClip(current, clip.id, edge, direction))
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      // A text field keeps its own keys: Backspace edits the name and Ctrl+Z undoes typing.
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return
      if (exportOpen || libraryOpen) return
      if (readOnly) return
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault()
        setHistory(event.shiftKey ? redoHistory : undoHistory)
        return
      }
      if (event.key === " ") {
        // A focused toolbar control keeps Space for activation; a focused clip does not.
        const control = target?.closest("button, a, summary")
        if (control && !control.classList.contains("ae-clip")) return
        event.preventDefault()
        togglePlayRef.current()
        return
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault()
        commit((current) => deleteClip(current, selectedId))
        setSelectedId(null)
        return
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (!selectedId) return
        event.preventDefault()
        nudgeSelected((event.shiftKey ? 1 : 0.1) * (event.key === "ArrowRight" ? 1 : -1))
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, commit, readOnly, exportOpen, libraryOpen])

  useEffect(
    () => () => {
      stopPlayback()
      const context = contextRef.current
      contextRef.current = null
      if (context) void context.close().catch(() => undefined)
    },
    // Only on unmount: these functions read refs, so the first closure is still correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  async function addFiles(files: File[]) {
    if (readOnly) return
    for (const file of files) {
      if (latestRef.current.state.clips.filter((clip) => clip.track === "main").length >= MAX_CLIPS_PER_LANE) {
        setNotice("The main track is full (50 clips). Delete a clip before adding another file.")
        return
      }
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
          file,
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
      setSaveStatus("memory")
      return
    }
    const store = createProjectStore(indexedDB)
    storeRef.current = store
    void store
      .list()
      .then(setSummaries)
      .catch(() => setNotice("Saving is unavailable in this browser."))
    refreshStorage()
    const handoff = readLocal(HANDOFF_KEY)
    const last = handoff ?? readLocal(LAST_KEY)
    if (handoff) writeLocal(HANDOFF_KEY, null)
    // A remembered id can point at a project that was deleted or never written; fall back to
    // the library instead of stranding the user on a blank editor with no way to pick one.
    if (last) {
      void openProject(last).then((opened) => {
        if (!opened) setLibraryOpen(true)
      })
    } else setLibraryOpen(true)
    return () => {
      void store.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Debounced autosave: one draft write per quiet period rather than per edit.
  useEffect(() => {
    if (!storeRef.current || readOnly) return
    window.clearTimeout(autosaveTimer.current)
    autosaveTimer.current = window.setTimeout(() => {
      void writeDraft()
    }, 1500)
    return () => window.clearTimeout(autosaveTimer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, readOnly, projectName, exportFormat, exportBitrate])

  const hasAudio = duration > 0
  // Start each project fitted to the lane width, until the user zooms themselves.
  useEffect(() => {
    if (!hasAudio || zoomTouchedRef.current || fittedRef.current === projectId) return
    // The track itself carries the inline width, so its own clientWidth is the content length,
    // not the visible lane: measure the row cell minus its label and the 8px grid gap.
    const cell = laneTrackRef.current?.parentElement
    const label = cell?.querySelector<HTMLElement>(".ae-lane-label")
    const available = cell && label ? cell.clientWidth - label.offsetWidth - 8 : 0
    if (available <= 0) return
    fittedRef.current = projectId
    const fit = available / ((duration + 2) * PX_PER_SECOND)
    setZoom(Math.min(8, Math.max(0.5, fit)))
    // duration comes from the render that first has audio; refitting on every edit would fight the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, hasAudio])

  // A single named pagehide handler, removed with visibilitychange in the same cleanup.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") void writeDraft()
    }
    const onPageHide = () => void writeDraft()
    window.addEventListener("pagehide", onPageHide)
    document.addEventListener("visibilitychange", flush)
    return () => {
      window.removeEventListener("pagehide", onPageHide)
      document.removeEventListener("visibilitychange", flush)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly])

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return
    const channel = new BroadcastChannel(CHANNEL_NAME)
    channelRef.current = channel
    channel.onmessage = (event) => {
      const message = event.data as { type: string; projectId: string; tabId?: string }
      const mine = latestRef.current.projectId
      if (message.projectId !== mine) return
      if (message.type === "saved") void storeRef.current?.list().then(setSummaries)
      if (message.type === "claim" && message.tabId !== tabIdRef.current) {
        setReadOnly(true)
        setSaveNote("Editing continues in the other tab.")
      }
      if (message.type === "release-request" && message.tabId !== tabIdRef.current) {
        void storeRef.current?.release(mine, tabIdRef.current)
        setReadOnly(true)
        setSaveNote("Editing continues in the other tab.")
      }
    }
    return () => {
      channel.close()
      channelRef.current = null
    }
  }, [])

  // Claim this project for the tab whenever the project id changes.
  useEffect(() => {
    if (!projectId || !storeRef.current) return
    void storeRef.current.claim(projectId, tabIdRef.current).then((allowed) => {
      if (!allowed) {
        setReadOnly(true)
        setSaveNote("Editing continues in the other tab.")
      }
    })
  }, [projectId])

  // Keep the ownership fresh; a tab that stops heartbeating loses the project after 15 s.
  // Checked before each beat: a tab that lost ownership must stop editing instead of refreshing.
  // A bumped `claimEpoch` (from takeOver) rebuilds this loop so a re-claimed tab keeps beating.
  useEffect(() => {
    if (!projectId) return
    let demoted = false
    const interval = window.setInterval(() => {
      void (async () => {
        const store = storeRef.current
        if (!store || demoted) return
        const owner = await store.owner(projectId)
        if (owner && owner.tabId !== tabIdRef.current) {
          demoted = true
          window.clearInterval(interval)
          setReadOnly(true)
          setSaveNote("Editing continues in the other tab.")
          return
        }
        if (demoted) return
        await store.heartbeat(projectId, tabIdRef.current)
      })()
    }, 5000)
    return () => window.clearInterval(interval)
  }, [projectId, claimEpoch])

  useEffect(
    () => () => {
      window.clearTimeout(autosaveTimer.current)
      channelRef.current?.close()
      channelRef.current = null
    },
    [],
  )

  async function openProject(id: string): Promise<boolean> {
    const store = storeRef.current
    if (!store) return false
    const stored = await store.load(id)
    if (!stored) return false
    conflictRef.current = false
    const restored = new Map<string, LoadedSource>()
    const missing: string[] = []
    for (const meta of stored.state.sources) {
      const blob = await store.loadSource(meta.id)
      if (!blob) {
        missing.push(meta.name)
        continue
      }
      try {
        const buffer = await getContext().decodeAudioData(await blob.arrayBuffer())
        restored.set(meta.id, { ...meta, buffer, file: blob })
      } catch {
        missing.push(meta.name)
      }
    }
    setSources(restored)
    setNotice(
      missing.length > 0
        ? `Some audio couldn't be reopened: ${missing.join(", ")}. Add the file again to hear those clips.`
        : "",
    )
    decodedRef.current = Array.from(restored.values()).reduce(
      (sum, source) => sum + source.duration,
      0,
    )
    kindRef.current = stored.kind
    setProjectId(stored.id)
    setProjectName(stored.name)
    setRevision(stored.revision)
    setExportFormat(stored.state.exportFormat)
    setExportBitrate(stored.state.exportBitrate)
    setHistory(newHistory({ clips: stored.state.clips }))
    setLibraryOpen(false)
    setConflictReload(false)
    setSaveStatus("idle")
    setSaveNote("")
    writeLocal(LAST_KEY, stored.id)
    stoppedRef.current = false
    refreshStorage()
    const allowed = await store.claim(stored.id, tabIdRef.current)
    setReadOnly(!allowed)
    if (!allowed) setSaveNote("Editing continues in the other tab.")
    setHandoffPending(true)
    return true
  }

  async function openFullScreen() {
    const store = storeRef.current
    const id = latestRef.current.projectId
    window.clearTimeout(autosaveTimer.current)
    await writeDraft()
    stoppedRef.current = true
    setReadOnly(true)
    await store?.release(id, tabIdRef.current)
    writeLocal(HANDOFF_KEY, id)
    writeLocal(LAST_KEY, id)
    const opened = window.open(`${location.origin}${location.pathname}#audio-editor`, "_blank")
    if (!opened) {
      // release() already ran, so either re-claim or stay read-only: never two editable editors.
      writeLocal(HANDOFF_KEY, null)
      const allowed = store ? await store.claim(id, tabIdRef.current) : false
      if (allowed) {
        stoppedRef.current = false
        setReadOnly(false)
        setSaveNote("Allow pop-ups for this site, then try again.")
      } else {
        setSaveNote("Editing continues in the other tab.")
      }
      return
    }
    setSaveNote("Editing continues in the other tab.")
  }

  async function takeOver() {
    const store = storeRef.current
    if (!store) return
    const id = latestRef.current.projectId
    channelRef.current?.postMessage({ type: "release-request", projectId: id, tabId: tabIdRef.current })
    await new Promise((resolve) => setTimeout(resolve, 250))
    const allowed = await store.claim(id, tabIdRef.current)
    if (!allowed) {
      setSaveNote("The other tab is still editing. Try again in a moment.")
      return
    }
    stoppedRef.current = false
    setSaveNote("")
    setClaimEpoch((n) => n + 1)
    channelRef.current?.postMessage({ type: "claim", projectId: id, tabId: tabIdRef.current })
    // Adopt what is stored: the other tab may have autosaved newer edits while this one was
    // read-only, and re-enabling this tab's older snapshot would overwrite them on the next save.
    const restored = await openProject(id)
    if (!restored) {
      // Nothing was ever written for this id, so the in-memory snapshot is the only copy.
      setReadOnly(false)
      setSaveNote("")
    }
  }

  const selected = clips.find((clip) => clip.id === selectedId) ?? null

  return (
    <section className="ae-shell" aria-label="Audio editor">
      <header className="ae-toolbar">
        <div className="ae-toolbar-group">
          <button type="button" className="ae-primary" onClick={() => pickerRef.current?.click()} disabled={readOnly}>
            <Plus size={16} /> Add audio
          </button>
          <input
            ref={pickerRef}
            type="file"
            accept="audio/*"
            multiple
            hidden
            onChange={(event) => {
              if (!readOnly) void addFiles(Array.from(event.target.files ?? []))
              event.target.value = ""
            }}
          />
          <button
            type="button"
            className="ae-ghost"
            aria-expanded={libraryOpen}
            onClick={() => {
              setLibraryOpen(true)
              void storeRef.current?.list().then(setSummaries).catch(() => undefined)
              refreshStorage()
            }}
          >
            <FolderOpen size={16} /> Projects
          </button>
        </div>
        <div className="ae-toolbar-group">
          <input
            className="ae-name"
            aria-label="Project name"
            value={projectName}
            placeholder={defaultName()}
            onChange={(event) => setProjectName(event.target.value)}
          />
          <span className={`ae-save ae-save-${saveStatus}`} role="status">
            {saveStatus === "saving"
              ? "Saving…"
              : saveStatus === "saved"
                ? "Saved just now"
                : saveStatus === "error"
                  ? "Couldn't save"
                  : saveStatus === "memory"
                    ? "Not saving"
                    : "Draft"}
          </span>
          <button
            type="button"
            className="ae-primary"
            onClick={() => void saveNow()}
            disabled={saveStatus === "saving" || readOnly}
          >
            <Save size={16} /> Save
          </button>
          <button type="button" className="ae-ghost" onClick={() => void saveAsCopy()} disabled={readOnly}>
            Save as copy
          </button>
          {handoffPending && (
            <button type="button" className="ae-primary" onClick={() => void openFullScreen()}>
              <Maximize2 size={16} /> Open in full-screen tab
            </button>
          )}
        </div>
        <div className="ae-toolbar-group">
          <button
            type="button"
            className="ae-ghost"
            aria-label="Undo"
            disabled={readOnly || history.past.length === 0}
            onClick={() => setHistory(undoHistory)}
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="ae-ghost"
            aria-label="Redo"
            disabled={readOnly || history.future.length === 0}
            onClick={() => setHistory(redoHistory)}
          >
            <Redo2 size={16} />
          </button>
          <button
            type="button"
            className="ae-ghost"
            aria-label="Zoom in"
            onClick={() => {
              zoomTouchedRef.current = true
              setZoom((value) => Math.min(8, value * 1.5))
            }}
          >
            +
          </button>
          <button
            type="button"
            className="ae-ghost"
            aria-label="Zoom out"
            onClick={() => {
              zoomTouchedRef.current = true
              setZoom((value) => Math.max(0.5, value / 1.5))
            }}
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

      {libraryOpen && (
        <ProjectLibrary
          projects={summaries}
          onOpen={(id) => void openProject(id)}
          onNew={() => {
            const id = newId()
            kindRef.current = "draft"
            conflictRef.current = false
            setConflictReload(false)
            zoomTouchedRef.current = false
            fittedRef.current = null
            setProjectId(id)
            writeLocal(LAST_KEY, id)
            setProjectName("")
            setHistory(newHistory({ clips: [] }))
            setSources(new Map())
            decodedRef.current = 0
            createdAtRef.current = Date.now()
            setRevision(0)
            setSaveStatus("idle")
            setSaveNote("")
            stoppedRef.current = false
            setReadOnly(false)
            setLibraryOpen(false)
          }}
          onDelete={(id) => {
            const store = storeRef.current
            if (!store || readOnly) return
            void store
              .deleteProject(id)
              .then(() => store.list())
              .then(setSummaries)
              .then(refreshStorage)
          }}
          onClose={() => setLibraryOpen(false)}
          storage={storage}
          storageNote="Projects stay in this browser. Clearing site data removes them."
        />
      )}

      {readOnly && (
        <div className="ae-readonly" role="status">
          <p>This project is open in another tab. Editing continues there.</p>
          <button type="button" className="ae-primary" onClick={() => void takeOver()}>
            Continue editing here
          </button>
        </div>
      )}

      {(notice || saveNote) && (
        <div className="ae-notice ae-notice-row" role="status">
          <span>{conflictReload && saveNote ? saveNote : notice || saveNote}</span>
          {conflictReload && (
            <button type="button" className="ae-ghost" onClick={() => void openProject(projectId)}>
              Reload latest
            </button>
          )}
        </div>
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
            disabled={readOnly}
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
            disabled={readOnly || clips.filter((clip) => clip.track === selected.track).length >= MAX_CLIPS_PER_LANE}
            onClick={() => {
              const copyId = newId()
              const next = duplicateClip(state, selected.id, copyId)
              if (next === state) {
                setNotice("No room for a copy: the track is full, or the overlay spot is taken.")
                return
              }
              commit(() => next)
              setSelectedId(copyId)
            }}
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

      <div
        className={`ae-lanes${dragPreview || trimPreview ? " is-dragging" : ""}`}
        style={{ "--ae-zoom": zoom } as CSSProperties}
      >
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
              ref={track === "main" ? laneTrackRef : undefined}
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
                  const missingSource = !sources.has(clip.sourceId)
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
                    <div key={clip.id} className="ae-clip-slot" style={{ left: `${left}px`, width: `${width}px` }}>
                      <button
                        type="button"
                        className={`ae-clip${selectedId === clip.id ? " is-selected" : ""}${preview ? " is-dragging" : ""}${missingSource ? " is-missing" : ""}`}
                        title={missingSource ? "This clip's audio file is missing. Add the file again to hear it." : undefined}
                        onClick={() => setSelectedId(clip.id)}
                        onPointerDown={(event) => startDrag(event, clip)}
                        onPointerMove={moveDrag}
                        onPointerUp={endDrag}
                      >
                        <span className="ae-clip-name">
                          {missingSource ? `${clip.name} · missing file` : clip.name}
                        </span>
                        <ClipWave source={sources.get(clip.sourceId)} />
                      </button>
                      <span
                        className="ae-trim ae-trim-start"
                        role="slider"
                        aria-label={`Trim start of ${clip.name}`}
                        aria-valuemin={0}
                        aria-valuemax={Math.round(clip.duration * 100) / 100}
                        aria-valuenow={Math.round(clip.inPoint * 100) / 100}
                        tabIndex={0}
                        onKeyDown={(event) => nudgeTrim(event, clip, "start")}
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
                        onKeyDown={(event) => nudgeTrim(event, clip, "end")}
                        onPointerDown={(event) => startTrim(event, clip, "end")}
                        onPointerMove={moveTrim}
                        onPointerUp={endTrim}
                        onPointerCancel={cancelTrim}
                      />
                    </div>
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
    </section>
  )
}

function ClipWave({ source }: { source?: LoadedSource }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!ref.current || !source) return
    const accent = getComputedStyle(ref.current).getPropertyValue("--accent").trim() || "#f7b955"
    drawWaveform(ref.current, computePeaks(source.buffer, 160), accent)
  }, [source])
  return <canvas ref={ref} className="ae-wave" aria-hidden />
}
