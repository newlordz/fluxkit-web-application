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

export function mainInsertionIndex(state: ProjectState, clipId: string, at: number): number {
  let cursor = 0
  let index = 0
  for (const clip of mainClips(state)) {
    if (clip.id !== clipId && at >= cursor + clip.duration / 2) index += 1
    cursor += clip.duration
  }
  return index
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

function replaceClip(state: ProjectState, id: string, next: Clip): ProjectState {
  return { clips: state.clips.map((clip) => (clip.id === id ? next : clip)) }
}

function overlapsSiblingOverlay(state: ProjectState, clip: Clip): boolean {
  if (clip.track !== "overlay") return false
  const end = clip.start + clip.duration
  return overlayClips(state).some(
    (other) => other.id !== clip.id && clip.start < other.start + other.duration && other.start < end,
  )
}

export function splitAt(state: ProjectState, clipId: string, at: number, rightId: string): ProjectState {
  const clip = state.clips.find((item) => item.id === clipId)
  if (!clip) return state
  const offset = clamp(at, 0, clip.duration)
  if (offset <= MIN_CLIP_SECONDS || clip.duration - offset <= MIN_CLIP_SECONDS) return state
  const left: Clip = {
    ...clip,
    duration: offset,
    fadeIn: Math.min(clip.fadeIn, offset),
    fadeOut: 0,
  }
  const right: Clip = {
    ...clip,
    id: rightId,
    start: clip.track === "overlay" ? clip.start + offset : clip.start,
    inPoint: clip.inPoint + offset,
    duration: clip.duration - offset,
    fadeIn: 0,
    fadeOut: Math.min(clip.fadeOut, clip.duration - offset),
  }
  return { clips: state.clips.flatMap((item) => (item.id === clipId ? [left, right] : [item])) }
}

export function deleteClip(state: ProjectState, clipId: string): ProjectState {
  return { clips: state.clips.filter((clip) => clip.id !== clipId) }
}

export function deleteRange(
  state: ProjectState,
  clipId: string,
  from: number,
  to: number,
  rightId: string,
): ProjectState {
  const clip = state.clips.find((item) => item.id === clipId)
  if (!clip) return state
  const start = clamp(from, 0, clip.duration)
  const end = clamp(to, 0, clip.duration)
  if (end - start < MIN_CLIP_SECONDS) return state
  if (start <= 0.000001 && end >= clip.duration - 0.000001) return deleteClip(state, clipId)
  if (start <= 0.000001) {
    const duration = clip.duration - end
    return replaceClip(state, clipId, {
      ...clip,
      start: clip.track === "overlay" ? clip.start + end : clip.start,
      inPoint: clip.inPoint + end,
      duration,
      fadeIn: Math.min(clip.fadeIn, duration),
      fadeOut: Math.min(clip.fadeOut, duration),
    })
  }
  if (end >= clip.duration - 0.000001) {
    return replaceClip(state, clipId, {
      ...clip,
      duration: start,
      fadeOut: Math.min(clip.fadeOut, start),
    })
  }
  const left: Clip = { ...clip, duration: start, fadeIn: Math.min(clip.fadeIn, start), fadeOut: 0 }
  const rightDuration = clip.duration - end
  const right: Clip = {
    ...clip,
    id: rightId,
    start: clip.track === "overlay" ? clip.start + end : clip.start,
    inPoint: clip.inPoint + end,
    duration: rightDuration,
    fadeIn: 0,
    fadeOut: Math.min(clip.fadeOut, rightDuration),
  }
  return { clips: state.clips.flatMap((item) => (item.id === clipId ? [left, right] : [item])) }
}

export function moveClip(
  state: ProjectState,
  clipId: string,
  track: TrackId,
  start: number,
  index?: number,
): ProjectState {
  const clip = state.clips.find((item) => item.id === clipId)
  if (!clip) return state
  if (track === "overlay") {
    const nextStart = Math.max(0, start)
    const end = nextStart + clip.duration
    const overlaps = overlayClips(state).some(
      (other) => other.id !== clipId && nextStart < other.start + other.duration && other.start < end,
    )
    if (overlaps) return state
    return replaceClip(state, clipId, { ...clip, track: "overlay", start: nextStart })
  }
  const rest = state.clips.filter((item) => item.id !== clipId)
  const main = rest.filter((item) => item.track === "main")
  const overlay = rest.filter((item) => item.track === "overlay")
  const insertAt = Math.min(Math.max(0, index ?? main.length), main.length)
  main.splice(insertAt, 0, { ...clip, track: "main", start: 0 })
  return { clips: [...main, ...overlay] }
}

export function trimClip(state: ProjectState, clipId: string, edge: "start" | "end", delta: number): ProjectState {
  const clip = state.clips.find((item) => item.id === clipId)
  if (!clip) return state
  if (edge === "start") {
    const lower = -Math.min(clip.inPoint, clip.track === "overlay" ? clip.start : Number.POSITIVE_INFINITY)
    const change = clamp(delta, lower, clip.duration - MIN_CLIP_SECONDS)
    if (Math.abs(change) < 0.000001) return state
    const next: Clip = {
      ...clip,
      inPoint: clip.inPoint + change,
      duration: clip.duration - change,
      start: clip.track === "overlay" ? clip.start + change : clip.start,
      fadeIn: Math.min(clip.fadeIn, clip.duration - change),
      fadeOut: Math.min(clip.fadeOut, clip.duration - change),
    }
    if (overlapsSiblingOverlay(state, next)) return state
    return replaceClip(state, clipId, next)
  }
  const change = clamp(delta, MIN_CLIP_SECONDS - clip.duration, clip.sourceDuration - clip.inPoint - clip.duration)
  const duration = clip.duration + change
  const next: Clip = {
    ...clip,
    duration,
    fadeOut: Math.min(clip.fadeOut, duration),
    fadeIn: Math.min(clip.fadeIn, duration),
  }
  if (overlapsSiblingOverlay(state, next)) return state
  return replaceClip(state, clipId, next)
}

export function duplicateClip(state: ProjectState, clipId: string, newId: string): ProjectState {
  const clip = state.clips.find((item) => item.id === clipId)
  if (!clip) return state
  const lane = state.clips.filter((item) => item.track === clip.track)
  if (lane.length >= MAX_CLIPS_PER_LANE) return state
  const copy: Clip = { ...clip, id: newId, name: `${clip.name} copy` }
  if (clip.track === "main") {
    const main = mainClips(state)
    const at = main.findIndex((item) => item.id === clipId) + 1
    const next = [...main]
    next.splice(at, 0, { ...copy, start: 0 })
    const overlay = state.clips.filter((item) => item.track === "overlay")
    return { clips: [...next, ...overlay] }
  }
  let start = clip.start + clip.duration
  for (let guard = 0; guard < MAX_CLIPS_PER_LANE; guard += 1) {
    const clash = overlayClips(state).find(
      (other) => start < other.start + other.duration && other.start < start + clip.duration,
    )
    if (!clash) break
    start = clash.start + clash.duration
  }
  return { clips: [...state.clips, { ...copy, track: "overlay", start }] }
}

export function setGain(state: ProjectState, clipId: string, gain: number): ProjectState {
  const clip = state.clips.find((item) => item.id === clipId)
  if (!clip) return state
  return replaceClip(state, clipId, { ...clip, gain: clamp(gain, 0, 2) })
}

export function setFade(state: ProjectState, clipId: string, edge: "in" | "out", seconds: number): ProjectState {
  const clip = state.clips.find((item) => item.id === clipId)
  if (!clip) return state
  if (edge === "in") {
    const fadeIn = clamp(seconds, 0, Math.max(0, Math.min(clip.duration, 2, clip.duration - clip.fadeOut)))
    return replaceClip(state, clipId, { ...clip, fadeIn })
  }
  const fadeOut = clamp(seconds, 0, Math.max(0, Math.min(clip.duration, 2, clip.duration - clip.fadeIn)))
  return replaceClip(state, clipId, { ...clip, fadeOut })
}

export const clampValue = clamp
