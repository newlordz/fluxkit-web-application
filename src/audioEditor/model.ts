export const HISTORY_LIMIT = 50
export const MIN_CLIP_SECONDS = 0.25
export const MAX_CLIPS_PER_LANE = 50

export type TrackId = "main" | "overlay"

export interface Clip {
  id: string
  track: TrackId
  name: string
  sourceId: string
  start: number
  inPoint: number
  duration: number
  sourceDuration: number
  gain: number
  fadeIn: number
  fadeOut: number
}

export interface PlacedClip extends Clip {
  start: number
}

export interface ProjectState {
  clips: Clip[]
}

export interface History {
  past: ProjectState[]
  present: ProjectState
  future: ProjectState[]
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

export function mainClips(state: ProjectState): Clip[] {
  return state.clips.filter((clip) => clip.track === "main")
}

export function overlayClips(state: ProjectState): Clip[] {
  return state.clips
    .filter((clip) => clip.track === "overlay")
    .sort((a, b) => a.start - b.start)
}

export function timelineClips(state: ProjectState): PlacedClip[] {
  let cursor = 0
  const main = mainClips(state).map((clip) => {
    const placed = { ...clip, start: cursor }
    cursor += clip.duration
    return placed
  })
  return [...main, ...overlayClips(state)].sort((a, b) => a.start - b.start)
}

export function projectDuration(state: ProjectState): number {
  return timelineClips(state).reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0)
}

export function addClip(state: ProjectState, clip: Clip): ProjectState {
  if (state.clips.filter((existing) => existing.track === clip.track).length >= MAX_CLIPS_PER_LANE) {
    return state
  }
  if (clip.track === "overlay") {
    const end = clip.start + clip.duration
    const overlaps = overlayClips(state).some(
      (other) => clip.start < other.start + other.duration && other.start < end,
    )
    if (overlaps) return state
  }
  return { clips: [...state.clips, clip] }
}

export function newHistory(present: ProjectState): History {
  return { past: [], present, future: [] }
}

export function applyHistory(history: History, next: ProjectState): History {
  if (next === history.present) return history
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  }
}

export function undoHistory(history: History): History {
  if (history.past.length === 0) return history
  const present = history.past[history.past.length - 1]
  return {
    past: history.past.slice(0, -1),
    present,
    future: [history.present, ...history.future],
  }
}

export function redoHistory(history: History): History {
  if (history.future.length === 0) return history
  const [present, ...future] = history.future
  return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present, future }
}

export const clampValue = clamp
