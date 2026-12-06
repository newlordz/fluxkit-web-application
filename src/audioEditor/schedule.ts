import { timelineClips, projectDuration, type ProjectState } from "./model.ts"

export interface ScheduleEntry {
  clipId: string
  sourceId: string
  when: number
  offset: number
  duration: number
  gain: number
  fadeIn: number
  fadeOut: number
}

export interface Schedule {
  duration: number
  entries: ScheduleEntry[]
}

export function buildSchedule(state: ProjectState, from = 0): Schedule {
  const start = Math.max(0, from)
  const entries: ScheduleEntry[] = []
  for (const clip of timelineClips(state)) {
    const end = clip.start + clip.duration
    if (end <= start + 0.000001) continue
    const skip = Math.max(0, start - clip.start)
    entries.push({
      clipId: clip.id,
      sourceId: clip.sourceId,
      when: Math.max(0, clip.start - start),
      offset: clip.inPoint + skip,
      duration: clip.duration - skip,
      gain: clip.gain,
      fadeIn: Math.max(0, clip.fadeIn - skip),
      fadeOut: clip.fadeOut,
    })
  }
  return { duration: Math.max(0, projectDuration(state) - start), entries }
}
