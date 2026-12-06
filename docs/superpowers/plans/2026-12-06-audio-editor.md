# Audio Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a local-first, two-lane audio editor with cuts, trims, overlay mixing, undo/redo, browser-saved drafts and named projects, plus WAV/MP3 export.

**Architecture:** A pure TypeScript model (`src/audioEditor/model.ts`) owns all clip state and ripple rules. One `buildSchedule()` feeds both Web Audio playback and OfflineAudioContext export. IndexedDB persists projects and original blobs behind small interfaces so every module is unit-testable without a browser.

**Tech Stack:** React 19, TypeScript 5.9, Vite 8, Web Audio API, IndexedDB, lamejs (lazy), node:test + fake-indexeddb for storage tests.

**Spec:** `docs/superpowers/specs/2026-12-06-audio-editor-design.md`

## Global Constraints

- All processing stays in the browser; no `server/`, database or API changes.
- Project IDs are kebab-case (`audio-editor`); components default-export.
- Use double quotes; escape apostrophes in single-quoted strings (AGENTS.md).
- Do not commit unless the user has approved; each commit step below is conditional.
- Targeted test command: `node --require ./tests/sync-lazy.cjs --test tests/<file>.test.cjs`.
- Storage code is touched only after mount and guarded by feature detection.
- Copy is customer-facing; never mention providers, keys or storage internals.
- Limits: 2 lanes, 200 MB/file, 10 minutes decoded audio, 50 clips/lane, 50 undo steps.

---

## File Structure

- `src/audioEditor/model.ts` — clip types, timeline layout, ripple edits, history.
- `src/audioEditor/schedule.ts` — `buildSchedule()` shared by playback/export.
- `src/audioEditor/wav.ts` — 16-bit PCM WAV encoder.
- `src/audioEditor/mp3.ts` — lamejs wrapper and PCM chunking.
- `src/audioEditor/storage.ts` — IndexedDB projects/sources/owners, quota mapping.
- `src/audioEditor/waveform.ts` — peak extraction and canvas drawing.
- `src/audioEditor/audioEditor.css` — layout, lanes, 360 px rules.
- `src/audioEditor/ProjectLibrary.tsx` — drafts/saved list, storage sheet.
- `src/AudioEditor.tsx` — editor shell, playback, interactions, export, autosave.
- `tests/audio-editor-model.test.cjs` — model, edits, history.
- `tests/audio-editor-export.test.cjs` — WAV, MP3 chunking, schedule.
- `tests/audio-editor-storage.test.cjs` — IndexedDB roundtrip, conflict, ownership.

---

### Task 1: Clip model, layout and undo history

**Files:**
- Create: `src/audioEditor/model.ts`
- Test: `tests/audio-editor-model.test.cjs`

**Interfaces:**
- Produces: `TrackId`, `Clip`, `ProjectState`, `PlacedClip`, `History`,
  `mainClips`, `overlayClips`, `timelineClips`, `projectDuration`, `addClip`,
  `newHistory`, `applyHistory`, `undoHistory`, `redoHistory`, `HISTORY_LIMIT`,
  `MIN_CLIP_SECONDS`.

- [ ] **Step 1: Write the failing tests**

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(code, { exports: mod.exports, module: mod, console }, { filename: file })
  return mod.exports
}

const m = load("src/audioEditor/model.ts")
const clip = (over = {}) => ({
  id: "c1", track: "main", name: "One", sourceId: "s1", start: 0,
  inPoint: 0, duration: 2, sourceDuration: 10, gain: 1, fadeIn: 0, fadeOut: 0, ...over,
})

test("main clips lay out back-to-back and set the project duration", () => {
  const state = { clips: [clip(), clip({ id: "c2", name: "Two", duration: 3 })] }
  const placed = m.timelineClips(state).filter((c) => c.track === "main")
  assert.deepEqual(placed.map((c) => c.start), [0, 2])
  assert.equal(m.projectDuration(state), 5)
})

test("an overlay past the end of main extends the project", () => {
  const state = { clips: [clip(), clip({ id: "o1", track: "overlay", start: 8, duration: 4 })] }
  assert.equal(m.projectDuration(state), 12)
})

test("addClip refuses an overlapping overlay but appends a free one", () => {
  const base = { clips: [clip({ id: "o1", track: "overlay", start: 0, duration: 2 })] }
  assert.equal(m.addClip(base, clip({ id: "o2", track: "overlay", start: 1, duration: 1 })).clips.length, 1)
  assert.equal(m.addClip(base, clip({ id: "o2", track: "overlay", start: 2, duration: 1 })).clips.length, 2)
})

test("a lane refuses more than fifty clips", () => {
  let state = { clips: [] }
  for (let i = 0; i < 55; i++) state = m.addClip(state, clip({ id: `c${i}` }))
  assert.equal(state.clips.length, 50)
})

test("history applies, undoes, redoes and clears redo on a new edit", () => {
  const a = { clips: [] }
  const b = { clips: [clip()] }
  const c = { clips: [clip({ duration: 5 })] }
  let h = m.newHistory(a)
  h = m.applyHistory(h, b)
  h = m.applyHistory(h, c)
  h = m.undoHistory(h)
  assert.deepEqual(h.present, b)
  h = m.undoHistory(h)
  assert.deepEqual(h.present, a)
  h = m.redoHistory(h)
  assert.deepEqual(h.present, b)
  assert.deepEqual(m.applyHistory(h, c).future, [])
})

test("history caps at fifty snapshots", () => {
  let h = m.newHistory({ clips: [] })
  for (let i = 0; i < 60; i++) h = m.applyHistory(h, { clips: [clip({ duration: i + 1 })] })
  assert.equal(h.past.length, m.HISTORY_LIMIT)
})
```

- [ ] **Step 2: Run to confirm failure**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-model.test.cjs`
Expected: FAIL — module `src/audioEditor/model.ts` not found.

- [ ] **Step 3: Implement the model**

```ts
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
```

- [ ] **Step 4: Run tests to verify green**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-model.test.cjs`
Expected: 6 passing.

- [ ] **Step 5: Commit (only with user approval)**

```bash
git add src/audioEditor/model.ts tests/audio-editor-model.test.cjs
git commit -m "feat: add audio editor clip model and undo history"
```

---

### Task 2: Split, ripple delete, trim and lane moves

**Files:**
- Modify: `src/audioEditor/model.ts`
- Test: `tests/audio-editor-model.test.cjs`

**Interfaces:**
- Consumes: `Clip`, `ProjectState`, `clampValue`, `MIN_CLIP_SECONDS`.
- Produces: `splitAt(state, clipId, at, rightId)`, `deleteRange(state, clipId, from, to, rightId)`,
  `deleteClip(state, clipId)`, `moveClip(state, clipId, track, start, index?)`,
  `trimClip(state, clipId, edge, delta)`, `setGain(state, clipId, gain)`,
  `setFade(state, clipId, edge, seconds)`.

- [ ] **Step 1: Add the failing tests**

```js
const near = (a, b) => Math.abs(a - b) < 0.001

test("split keeps both halves and puts the right half in place", () => {
  const state = { clips: [clip({ duration: 4 })] }
  const next = m.splitAt(state, "c1", 1.5, "c1-b")
  assert.equal(next.clips.length, 2)
  assert.equal(near(next.clips[0].duration, 1.5), true)
  assert.equal(near(next.clips[1].inPoint, 1.5), true)
  assert.equal(near(next.clips[1].duration, 2.5), true)
  assert.equal(m.projectDuration(next), 4)
})

test("deleting the middle of a main clip closes the gap", () => {
  const state = { clips: [clip({ duration: 6 }), clip({ id: "c2", duration: 2 })] }
  const next = m.deleteRange(state, "c1", 1, 3, "c1-b")
  assert.equal(near(m.projectDuration(next), 5), true)
  const placed = m.timelineClips(next).filter((c) => c.track === "main")
  assert.deepEqual(placed.map((c) => Math.round(c.start * 100) / 100), [0, 4, 6])
})

test("deleting the middle of an overlay keeps later audio in place", () => {
  const state = { clips: [clip({ id: "o1", track: "overlay", start: 2, duration: 6 })] }
  const next = m.deleteRange(state, "o1", 1, 3, "o1-b")
  const right = next.clips.find((c) => c.id === "o1-b")
  assert.equal(near(right.start, 5), true)
  assert.equal(near(right.duration, 3), true)
  assert.equal(m.projectDuration(next), 8)
})

test("move to overlay rejects an overlap and accepts a free slot", () => {
  const state = {
    clips: [clip({ duration: 2 }), clip({ id: "o1", track: "overlay", start: 0, duration: 2 })],
  }
  assert.equal(m.moveClip(state, "c1", "overlay", 1).clips.find((c) => c.id === "c1").track, "main")
  const moved = m.moveClip(state, "c1", "overlay", 3)
  assert.equal(moved.clips.find((c) => c.id === "c1").track, "overlay")
  assert.equal(moved.clips.find((c) => c.id === "c1").start, 3)
})

test("move to main inserts at an index and re-packs the lane", () => {
  const state = {
    clips: [clip({ duration: 1 }), clip({ id: "c2", duration: 2 }), clip({ id: "o1", track: "overlay", start: 4, duration: 2 })],
  }
  const next = m.moveClip(state, "o1", "main", 0, 1)
  const placed = m.timelineClips(next).filter((c) => c.track === "main")
  assert.deepEqual(placed.map((c) => c.id), ["c1", "o1", "c2"])
  assert.deepEqual(placed.map((c) => c.start), [0, 1, 3])
})

test("trim clamps to the source and keeps at least a quarter second", () => {
  const state = { clips: [clip({ duration: 2, sourceDuration: 3, inPoint: 0 })] }
  const grown = m.trimClip(state, "c1", "end", 10)
  assert.equal(grown.clips[0].duration, 3)
  const shrunk = m.trimClip(state, "c1", "end", -10)
  assert.equal(shrunk.clips[0].duration, m.MIN_CLIP_SECONDS)
  const head = m.trimClip(state, "c1", "start", 5)
  assert.equal(head.clips[0].inPoint, 2)
  assert.equal(head.clips[0].duration, m.MIN_CLIP_SECONDS)
})

test("gain and fades clamp without exceeding the clip", () => {
  const state = { clips: [clip({ duration: 1 })] }
  assert.equal(m.setGain(state, "c1", 9).clips[0].gain, 2)
  assert.equal(m.setGain(state, "c1", -3).clips[0].gain, 0)
  const fades = m.setFade(state, "c1", "in", 0.9)
  assert.equal(fades.clips[0].fadeIn, 0.9)
  const over = m.setFade(fades, "c1", "out", 0.9)
  assert.equal(over.clips[0].fadeOut, 0.1)
})
```

- [ ] **Step 2: Run to confirm failure**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-model.test.cjs`
Expected: FAIL — `m.splitAt is not a function`.

- [ ] **Step 3: Implement the edit operations**

```ts
function replaceClip(state: ProjectState, id: string, next: Clip): ProjectState {
  return { clips: state.clips.map((clip) => (clip.id === id ? next : clip)) }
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
    return replaceClip(state, clipId, {
      ...clip,
      inPoint: clip.inPoint + change,
      duration: clip.duration - change,
      start: clip.track === "overlay" ? clip.start + change : clip.start,
      fadeIn: Math.min(clip.fadeIn, clip.duration - change),
      fadeOut: Math.min(clip.fadeOut, clip.duration - change),
    })
  }
  const change = clamp(delta, MIN_CLIP_SECONDS - clip.duration, clip.sourceDuration - clip.inPoint - clip.duration)
  const duration = clip.duration + change
  return replaceClip(state, clipId, {
    ...clip,
    duration,
    fadeOut: Math.min(clip.fadeOut, duration),
    fadeIn: Math.min(clip.fadeIn, duration),
  })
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
    const fadeIn = clamp(seconds, 0, Math.min(clip.duration, 2, clip.duration - clip.fadeOut))
    return replaceClip(state, clipId, { ...clip, fadeIn })
  }
  const fadeOut = clamp(seconds, 0, Math.min(clip.duration, 2, clip.duration - clip.fadeIn))
  return replaceClip(state, clipId, { ...clip, fadeOut })
}
```

- [ ] **Step 4: Run tests to verify green**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-model.test.cjs`
Expected: 13 passing.

- [ ] **Step 5: Commit (only with user approval)**

```bash
git add src/audioEditor/model.ts tests/audio-editor-model.test.cjs
git commit -m "feat: add ripple edits, trims and lane moves to audio model"
```

---

### Task 3: WAV encoder and MP3 chunking

**Files:**
- Create: `src/audioEditor/wav.ts`, `src/audioEditor/mp3.ts`
- Test: `tests/audio-editor-export.test.cjs`
- Modify: `package.json`, `package-lock.json`

**Interfaces:**
- Produces: `encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array`,
  `pcmChunks(left, right, frameSize?): Array<{ left: Int16Array; right: Int16Array }>`,
  `encodeMp3(left, right, sampleRate, kbps, onProgress?): Promise<Uint8Array>`.

- [ ] **Step 0: Install the MP3 encoder**

Run: `npm install lamejs && npm install -D @types/lamejs`
Expected: both packages appear in `package.json`.

- [ ] **Step 1: Write the failing tests**

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function load(rel, extra = {}) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(code, { exports: mod.exports, module: mod, console, ...extra }, { filename: file })
  return mod.exports
}

const { encodeWav } = load("src/audioEditor/wav.ts")
const { pcmChunks } = load("src/audioEditor/mp3.ts")

test("WAV header is a valid 16-bit stereo PCM RIFF", () => {
  const bytes = encodeWav([new Float32Array([0, 0.5]), new Float32Array([0, -0.5])], 8000)
  const view = new DataView(bytes.buffer)
  const ascii = (start, end) => String.fromCharCode(...bytes.slice(start, end))
  assert.equal(ascii(0, 4), "RIFF")
  assert.equal(ascii(8, 12), "WAVE")
  assert.equal(ascii(12, 16), "fmt ")
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), 2)
  assert.equal(view.getUint32(24, true), 8000)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(view.getUint32(40, true), bytes.length - 44)
})

test("WAV samples clamp and interleave left/right", () => {
  const bytes = encodeWav([new Float32Array([1, -1]), new Float32Array([0.5, 0.5])], 8000)
  const view = new DataView(bytes.buffer)
  assert.equal(view.getInt16(44, true), 32767)
  assert.equal(view.getInt16(46, true), 16383)
  assert.equal(view.getInt16(48, true), -32768)
  assert.equal(view.getInt16(50, true), 16383)
})

test("MP3 chunking converts to int16 frames of the requested size", () => {
  const left = new Float32Array([0, 1, -1])
  const right = new Float32Array([0.5, 0.5, 0.5])
  const chunks = pcmChunks(left, right, 2)
  assert.equal(chunks.length, 2)
  assert.deepEqual(Array.from(chunks[0].left), [0, 32767])
  assert.deepEqual(Array.from(chunks[0].right), [16383, 16383])
  assert.deepEqual(Array.from(chunks[1].left), [-32768])
})
```

- [ ] **Step 2: Run to confirm failure**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-export.test.cjs`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement both modules**

```ts
// src/audioEditor/wav.ts
function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
}

export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array {
  const count = channels.length
  const frames = channels[0]?.length ?? 0
  const dataSize = frames * count * 2
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  writeAscii(view, 0, "RIFF")
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, "WAVE")
  writeAscii(view, 12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * 2, true)
  view.setUint16(32, count * 2, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, "data")
  view.setUint32(40, dataSize, true)
  let offset = 44
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < count; channel++) {
      const sample = Math.max(-1, Math.min(1, channels[channel][frame] ?? 0))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }
  return new Uint8Array(buffer)
}
```

```ts
// src/audioEditor/mp3.ts
const toInt16 = (sample: number) =>
  Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 0x8000 : 0x7fff)

export function pcmChunks(left: Float32Array, right: Float32Array, frameSize = 1152) {
  const chunks: Array<{ left: Int16Array; right: Int16Array }> = []
  for (let start = 0; start < left.length; start += frameSize) {
    const end = Math.min(left.length, start + frameSize)
    const l = new Int16Array(end - start)
    const r = new Int16Array(end - start)
    for (let i = start; i < end; i++) {
      l[i - start] = toInt16(left[i])
      r[i - start] = toInt16(right[i])
    }
    chunks.push({ left: l, right: r })
  }
  return chunks
}

export async function encodeMp3(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  kbps: 128 | 192,
  onProgress?: (ratio: number) => void,
): Promise<Uint8Array> {
  const lame = await import("lamejs")
  const encoder = new lame.Mp3Encoder(2, sampleRate, kbps)
  const chunks = pcmChunks(left, right)
  const parts: Uint8Array[] = []
  chunks.forEach((chunk, index) => {
    const encoded = encoder.encodeBuffer(chunk.left, chunk.right)
    if (encoded.length > 0) parts.push(new Uint8Array(encoded))
    if (index % 8 === 0) onProgress?.(index / chunks.length)
  })
  const tail = encoder.flush()
  if (tail.length > 0) parts.push(new Uint8Array(tail))
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  onProgress?.(1)
  return output
}
```

- [ ] **Step 4: Run tests to verify green**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-export.test.cjs`
Expected: 3 passing.

- [ ] **Step 5: Commit (only with user approval)**

```bash
git add src/audioEditor/wav.ts src/audioEditor/mp3.ts tests/audio-editor-export.test.cjs
git commit -m "feat: add WAV encoder and MP3 chunking for audio editor"
```

---

### Task 4: Shared playback/export schedule

**Files:**
- Create: `src/audioEditor/schedule.ts`
- Test: `tests/audio-editor-export.test.cjs`

**Interfaces:**
- Consumes: `ProjectState`, `timelineClips`, `projectDuration`.
- Produces: `ScheduleEntry`, `Schedule`, `buildSchedule(state, from?)`.

- [ ] **Step 1: Add the failing tests**

```js
const { buildSchedule } = load("src/audioEditor/schedule.ts")

const scheduleState = {
  clips: [
    clip({ id: "c1", duration: 2, gain: 0.5, fadeIn: 0.5 }),
    clip({ id: "c2", duration: 3 }),
    clip({ id: "o1", track: "overlay", start: 6, duration: 2 }),
  ],
}

test("schedule places clips at their timeline positions", () => {
  const schedule = buildSchedule(scheduleState)
  assert.equal(schedule.duration, 8)
  assert.deepEqual(schedule.entries.map((e) => [e.clipId, e.when, e.offset]), [
    ["c1", 0, 0],
    ["c2", 2, 0],
    ["o1", 6, 0],
  ])
})

test("schedule from a playhead skips finished clips and trims the active one", () => {
  const schedule = buildSchedule(scheduleState, 1)
  assert.equal(schedule.duration, 7)
  const first = schedule.entries[0]
  assert.equal(first.clipId, "c1")
  assert.equal(first.when, 0)
  assert.equal(first.offset, 1)
  assert.equal(first.duration, 1)
  assert.equal(schedule.entries.some((e) => e.clipId === "c2"), true)
})
```

- [ ] **Step 2: Run to confirm failure**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-export.test.cjs`
Expected: FAIL — schedule module not found.

- [ ] **Step 3: Implement the schedule builder**

```ts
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
```

- [ ] **Step 4: Run tests to verify green**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-export.test.cjs`
Expected: 5 passing.

- [ ] **Step 5: Commit (only with user approval)**

```bash
git add src/audioEditor/schedule.ts tests/audio-editor-export.test.cjs
git commit -m "feat: share one audio schedule between playback and export"
```

---

### Task 5: IndexedDB projects, drafts, ownership and quota

**Files:**
- Create: `src/audioEditor/storage.ts`
- Test: `tests/audio-editor-storage.test.cjs`
- Modify: `package.json` (dev dependency)

**Interfaces:**
- Produces: `StoredProject`, `StoredSource`, `SourceBlob`, `ProjectSummary`,
  `SaveResult`, `ProjectStore`, `createProjectStore(factory, dbName?)`,
  `failureReason(error)`.

- [ ] **Step 1: Install the test-only IndexedDB implementation**

Run: `npm install -D fake-indexeddb`
Expected: `package.json` adds `fake-indexeddb`; lockfile updates.

- [ ] **Step 2: Write the failing tests**

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const { indexedDB } = require("fake-indexeddb")

function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(code, { exports: mod.exports, module: mod, console, Blob, setTimeout }, { filename: file })
  return mod.exports
}

const { createProjectStore, failureReason } = load("src/audioEditor/storage.ts")
let counter = 0
const fresh = () => createProjectStore(indexedDB, `mf-test-${Date.now()}-${counter++}`)
const project = (over = {}) => ({
  id: "p1", name: "Draft", kind: "draft", revision: 0, createdAt: 1, updatedAt: 1,
  state: {
    clips: [],
    sources: [{ id: "s1", name: "a.wav", type: "audio/wav", size: 3, lastModified: 1, duration: 2 }],
    exportFormat: "mp3", exportBitrate: 128,
  },
  ...over,
})
const blob = () => new Blob(["abc"], { type: "audio/wav" })

test("draft save and load round-trips project and original blob", async () => {
  const store = fresh()
  const saved = await store.saveDraft(project(), [{ id: "s1", blob: blob() }])
  assert.equal(saved.ok, true)
  const loaded = await store.load("p1")
  assert.equal(loaded.name, "Draft")
  assert.equal(loaded.state.exportBitrate, 128)
  assert.equal(await (await store.loadSource("s1")).text(), "abc")
})

test("an explicit save bumps the revision and a stale save is rejected", async () => {
  const store = fresh()
  await store.saveDraft(project(), [{ id: "s1", blob: blob() }])
  const first = await store.saveProject(project({ name: "Mix" }), [], 0)
  assert.equal(first.ok, true)
  assert.equal(first.revision, 1)
  const stale = await store.saveProject(project({ name: "Old" }), [], 0)
  assert.equal(stale.ok, false)
  assert.equal(stale.reason, "conflict")
})

test("ownership is single-writer and stale heartbeats can be replaced", async () => {
  const store = fresh()
  assert.equal(await store.claim("p1", "tab-a", 1000), true)
  assert.equal(await store.claim("p1", "tab-b", 2000), false)
  assert.equal(await store.claim("p1", "tab-b", 20000), true)
  assert.equal((await store.owner("p1")).tabId, "tab-b")
  await store.release("p1", "tab-b")
  assert.equal(await store.owner("p1"), null)
})

test("deleting a project removes only unreferenced source blobs", async () => {
  const store = fresh()
  await store.saveDraft(project({ id: "p1" }), [{ id: "s1", blob: blob() }])
  await store.saveDraft(project({ id: "p2" }), [{ id: "s1", blob: blob() }])
  await store.deleteProject("p1")
  assert.ok(await store.loadSource("s1"))
  await store.deleteProject("p2")
  assert.equal(await store.loadSource("s1"), null)
})

test("quota and blocked-storage errors map to plain reasons", () => {
  assert.equal(failureReason({ name: "QuotaExceededError" }), "quota")
  assert.equal(failureReason({ name: "InvalidStateError" }), "unavailable")
  assert.equal(failureReason(new Error("nope")), "unavailable")
})

test("list returns newest first with project sizes", async () => {
  const store = fresh()
  await store.saveDraft(project({ id: "old", name: "Old", updatedAt: 1 }), [])
  await store.saveDraft(project({ id: "new", name: "New", updatedAt: 2 }), [])
  const rows = await store.list()
  assert.deepEqual(rows.map((r) => r.id), ["new", "old"])
  assert.equal(rows[0].size > 0, true)
})
```

- [ ] **Step 3: Run to confirm failure**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-storage.test.cjs`
Expected: FAIL — storage module not found.

- [ ] **Step 4: Implement the store**

```ts
import type { Clip } from "./model.ts"

export interface StoredSource {
  id: string
  name: string
  type: string
  size: number
  lastModified: number
  duration: number
}

export interface StoredProject {
  id: string
  name: string
  kind: "draft" | "saved"
  revision: number
  createdAt: number
  updatedAt: number
  state: {
    clips: Clip[]
    sources: StoredSource[]
    exportFormat: "mp3" | "wav"
    exportBitrate: 128 | 192
  }
}

export interface SourceBlob {
  id: string
  blob: Blob
}

export interface ProjectSummary {
  id: string
  name: string
  kind: "draft" | "saved"
  revision: number
  updatedAt: number
  size: number
}

export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; reason: "conflict" | "quota" | "unavailable"; latest?: StoredProject }

interface ProjectOwner {
  projectId: string
  tabId: string
  heartbeatAt: number
}

export const OWNER_STALE_MS = 15_000

export function failureReason(error: unknown): "quota" | "unavailable" {
  const name = (error as { name?: string } | null)?.name
  if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") return "quota"
  return "unavailable"
}

const toSaveFailure = (error: unknown): SaveResult => ({ ok: false, reason: failureReason(error) })

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function createProjectStore(factory: IDBFactory, dbName = "masterfilepro-audio") {
  let opened: Promise<IDBDatabase> | null = null

  function openDb(): Promise<IDBDatabase> {
    if (opened) return opened
    opened = new Promise((resolve, reject) => {
      const req = factory.open(dbName, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        db.createObjectStore("projects", { keyPath: "id" })
        db.createObjectStore("sources", { keyPath: "id" })
        db.createObjectStore("owners", { keyPath: "projectId" })
        db.createObjectStore("meta", { keyPath: "key" })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    return opened
  }

  async function write(project: StoredProject, blobs: SourceBlob[], expected?: number): Promise<SaveResult> {
    try {
      const db = await openDb()
      return await new Promise<SaveResult>((resolve) => {
        const txn = db.transaction(["projects", "sources"], "readwrite")
        const projects = txn.objectStore("projects")
        const sources = txn.objectStore("sources")
        let result: SaveResult | undefined
        const putAll = (next: StoredProject) => {
          projects.put(next)
          for (const { id, blob } of blobs) sources.put({ id, blob })
          result = { ok: true, revision: next.revision }
        }
        txn.oncomplete = () => resolve(result ?? { ok: false, reason: "unavailable" })
        txn.onerror = () => resolve(result ?? toSaveFailure(txn.error))
        txn.onabort = () => resolve(result ?? toSaveFailure(txn.error))
        if (expected === undefined) {
          putAll({ ...project, updatedAt: Date.now() })
          return
        }
        const get = projects.get(project.id)
        get.onsuccess = () => {
          const current = get.result as StoredProject | undefined
          if (current && current.revision !== expected) {
            result = { ok: false, reason: "conflict", latest: current }
            return
          }
          putAll({
            ...project,
            kind: "saved",
            revision: (current?.revision ?? 0) + 1,
            updatedAt: Date.now(),
          })
        }
        get.onerror = () => {
          result = toSaveFailure(get.error)
          try { txn.abort() } catch { /* already closed */ }
        }
      })
    } catch (error) {
      return toSaveFailure(error)
    }
  }

  return {
    saveDraft: (project: StoredProject, blobs: SourceBlob[] = []) => write(project, blobs),
    saveProject: (project: StoredProject, blobs: SourceBlob[], expectedRevision: number) =>
      write(project, blobs, expectedRevision),

    async load(id: string): Promise<StoredProject | null> {
      const db = await openDb()
      return (await request(db.transaction("projects").objectStore("projects").get(id))) ?? null
    },

    async loadSource(id: string): Promise<Blob | null> {
      const db = await openDb()
      const row = await request<{ blob: Blob } | undefined>(
        db.transaction("sources").objectStore("sources").get(id),
      )
      return row?.blob ?? null
    },

    async list(): Promise<ProjectSummary[]> {
      const db = await openDb()
      const rows = await request<StoredProject[]>(
        db.transaction("projects").objectStore("projects").getAll(),
      )
      return rows
        .map((row) => ({
          id: row.id,
          name: row.name,
          kind: row.kind,
          revision: row.revision,
          updatedAt: row.updatedAt,
          size: row.state.sources.reduce((sum, source) => sum + source.size, 0),
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    },

    async deleteProject(id: string): Promise<void> {
      const db = await openDb()
      await request(db.transaction("projects", "readwrite").objectStore("projects").delete(id))
      const remaining = await request<StoredProject[]>(
        db.transaction("projects").objectStore("projects").getAll(),
      )
      const referenced = new Set(remaining.flatMap((row) => row.state.sources.map((s) => s.id)))
      const allKeys = await request<IDBValidKey[]>(
        db.transaction("sources").objectStore("sources").getAllKeys(),
      )
      const txn = db.transaction("sources", "readwrite")
      for (const key of allKeys) {
        if (!referenced.has(String(key))) txn.objectStore("sources").delete(key)
      }
      await new Promise<void>((resolve) => {
        txn.oncomplete = () => resolve()
        txn.onabort = () => resolve()
      })
    },

    async claim(projectId: string, tabId: string, now = Date.now()): Promise<boolean> {
      const db = await openDb()
      return new Promise((resolve) => {
        const txn = db.transaction("owners", "readwrite")
        const owners = txn.objectStore("owners")
        let allowed = false
        const get = owners.get(projectId)
        get.onsuccess = () => {
          const current = get.result as ProjectOwner | undefined
          if (current && current.tabId !== tabId && now - current.heartbeatAt < OWNER_STALE_MS) return
          allowed = true
          owners.put({ projectId, tabId, heartbeatAt: now })
        }
        txn.oncomplete = () => resolve(allowed)
        txn.onerror = () => resolve(false)
        txn.onabort = () => resolve(false)
      })
    },

    async heartbeat(projectId: string, tabId: string, now = Date.now()): Promise<void> {
      const db = await openDb()
      const txn = db.transaction("owners", "readwrite")
      const owners = txn.objectStore("owners")
      const get = owners.get(projectId)
      get.onsuccess = () => {
        const current = get.result as ProjectOwner | undefined
        if (current?.tabId === tabId) owners.put({ projectId, tabId, heartbeatAt: now })
      }
      await new Promise<void>((resolve) => { txn.oncomplete = () => resolve() })
    },

    async owner(projectId: string): Promise<ProjectOwner | null> {
      const db = await openDb()
      return (await request(db.transaction("owners").objectStore("owners").get(projectId))) ?? null
    },

    async release(projectId: string, tabId: string): Promise<void> {
      const db = await openDb()
      const txn = db.transaction("owners", "readwrite")
      const owners = txn.objectStore("owners")
      const get = owners.get(projectId)
      get.onsuccess = () => {
        if ((get.result as ProjectOwner | undefined)?.tabId === tabId) owners.delete(projectId)
      }
      await new Promise<void>((resolve) => { txn.oncomplete = () => resolve() })
    },

    async estimate(): Promise<{ usage: number; quota: number } | null> {
      if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null
      try {
        const { usage = 0, quota = 0 } = await navigator.storage.estimate()
        return { usage, quota }
      } catch {
        return null
      }
    },

    async close(): Promise<void> {
      if (!opened) return
      const db = await opened
      db.close()
      opened = null
    },
  }
}

export type ProjectStore = ReturnType<typeof createProjectStore>
```

- [ ] **Step 5: Run tests to verify green**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-storage.test.cjs`
Expected: 6 passing.

- [ ] **Step 6: Commit (only with user approval)**

```bash
git add src/audioEditor/storage.ts tests/audio-editor-storage.test.cjs package.json package-lock.json
git commit -m "feat: persist audio projects, drafts and ownership in IndexedDB"
```

---

### Task 6: Waveform, project library and editor shell

**Files:**
- Create: `src/audioEditor/waveform.ts`, `src/audioEditor/ProjectLibrary.tsx`, `src/AudioEditor.tsx`
- Modify: `tests/audio-editor-export.test.cjs` (peaks test)

**Interfaces:**
- Produces: `computePeaks(buffer, bins?)`, `drawWaveform(canvas, peaks, color)`,
  `ProjectLibrary` (default export), `AudioEditor` (default export with
  `initialFile`, `currentUser`, `onComplete` props).
- Consumes: model, `createProjectStore`, `buildSchedule`.

- [ ] **Step 1: Write the failing peaks test**

```js
const { computePeaks } = load("src/audioEditor/waveform.ts")

test("peaks describe the loudest sample in each bin", () => {
  const buffer = {
    duration: 1,
    numberOfChannels: 1,
    length: 4,
    getChannelData: () => new Float32Array([0.1, -0.8, 0.2, 0.4]),
  }
  assert.deepEqual(computePeaks(buffer, 2), [0.8, 0.4])
})
```

- [ ] **Step 2: Run to confirm failure**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-export.test.cjs`
Expected: FAIL — waveform module not found.

- [ ] **Step 3: Implement waveform helpers**

```ts
// src/audioEditor/waveform.ts
export function computePeaks(buffer: Pick<AudioBuffer, "duration" | "length" | "numberOfChannels" | "getChannelData">, bins?: number): number[] {
  const count = Math.max(1, bins ?? Math.min(4000, Math.ceil(buffer.duration * 20)))
  const perBin = Math.max(1, Math.floor(buffer.length / count))
  const channel = buffer.getChannelData(0)
  const peaks: number[] = []
  for (let bin = 0; bin < count; bin++) {
    let peak = 0
    const end = Math.min(channel.length, (bin + 1) * perBin)
    for (let i = bin * perBin; i < end; i++) peak = Math.max(peak, Math.abs(channel[i]))
    peaks.push(peak)
  }
  return peaks
}

export function drawWaveform(canvas: HTMLCanvasElement, peaks: number[], color: string, dpr = window.devicePixelRatio || 1) {
  const width = canvas.clientWidth || 1
  const height = canvas.clientHeight || 1
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = color
  const step = width / Math.max(1, peaks.length)
  peaks.forEach((peak, index) => {
    const bar = Math.max(1, Math.round(peak * (height - 4)))
    ctx.fillRect(index * step, (height - bar) / 2, Math.max(1, step - 1), bar)
  })
}
```

- [ ] **Step 4: Implement the project library**

```tsx
// src/audioEditor/ProjectLibrary.tsx
import { Clock3, FileAudio, Trash2 } from "lucide-react"
import type { ProjectSummary } from "./storage.ts"

export default function ProjectLibrary({ projects, onOpen, onNew, onDelete, onClose, storageNote }: {
  projects: ProjectSummary[]
  onOpen: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onClose: () => void
  storageNote?: string
}) {
  return (
    <div className="ae-library" role="dialog" aria-label="Your audio projects">
      <header>
        <h3>Your projects</h3>
        <button type="button" className="ae-ghost" onClick={onClose}>Close</button>
      </header>
      <button type="button" className="ae-primary" onClick={onNew}>New project</button>
      <ul>
        {projects.length === 0 && <li className="ae-empty">Nothing saved yet. Add an audio file to start.</li>}
        {projects.map((project) => (
          <li key={project.id}>
            <button type="button" className="ae-project" onClick={() => onOpen(project.id)}>
              <FileAudio size={18} aria-hidden />
              <span>
                <strong>{project.name || "Untitled draft"}</strong>
                <small><Clock3 size={12} aria-hidden /> {new Date(project.updatedAt).toLocaleString()}</small>
              </span>
              <em>{project.kind === "draft" ? "Draft" : "Saved"}</em>
            </button>
            <button type="button" className="ae-ghost" aria-label={`Delete ${project.name || "draft"}`} onClick={() => onDelete(project.id)}>
              <Trash2 size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {storageNote && <p className="ae-storage-note">{storageNote}</p>}
    </div>
  )
}
```

- [ ] **Step 5: Implement the editor shell**

```tsx
// src/AudioEditor.tsx
import { useEffect, useMemo, useRef, useState } from "react"
import { FolderOpen, Plus, Redo2, Trash2, Undo2 } from "lucide-react"
import {
  addClip, applyHistory, deleteClip, newHistory, projectDuration, redoHistory,
  timelineClips, undoHistory, type Clip, type ProjectState,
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

export default function AudioEditor({ initialFile }: {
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

  const duration = projectDuration(state)
  const clips = useMemo(() => timelineClips(state), [state])

  const getContext = () => (contextRef.current ??= new AudioContext())

  const commit = (operation: (current: ProjectState) => ProjectState) => {
    setHistory((current) => {
      const next = operation(current.present)
      return next === current.present ? current : applyHistory(current, next)
    })
  }

  const decodedSeconds = Array.from(sources.values()).reduce((sum, source) => sum + source.duration, 0)

  async function addFiles(files: File[]) {
    let decoded = decodedSeconds
    for (const file of files) {
      if (file.size > MAX_FILE) { setNotice(`${file.name} is over the 200 MB limit.`); continue }
      try {
        const buffer = await getContext().decodeAudioData(await file.arrayBuffer())
        if (decoded + buffer.duration > MAX_DECODED_SECONDS) {
          setNotice("That would pass the 10-minute limit. Try a shorter file or remove a clip first.")
          continue
        }
        decoded += buffer.duration
        const sourceId = newId()
        const source: LoadedSource = {
          id: sourceId, name: file.name, type: file.type, size: file.size,
          lastModified: file.lastModified, duration: buffer.duration, buffer,
        }
        setSources((current) => new Map(current).set(sourceId, source))
        const clip: Clip = {
          id: newId(), track: "main", name: file.name, sourceId,
          start: 0, inPoint: 0, duration: buffer.duration, sourceDuration: buffer.duration,
          gain: 1, fadeIn: 0, fadeOut: 0,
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
    void store.list().then(setSummaries).catch(() => setNotice("Saving is unavailable in this browser."))
    const handoff = localStorage.getItem(HANDOFF_KEY)
    const last = handoff ?? localStorage.getItem(LAST_KEY)
    if (handoff) localStorage.removeItem(HANDOFF_KEY)
    if (last) void openProject(last)
    else setLibraryOpen(true)
    return () => { void store.close() }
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
      } catch { /* source skipped; clip stays marked unavailable */ }
    }
    setSources(restored)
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
          <button type="button" className="ae-primary" onClick={() => pickerRef.current?.click()}><Plus size={16} /> Add audio</button>
          <input ref={pickerRef} type="file" accept="audio/*" multiple hidden onChange={(event) => void addFiles(Array.from(event.target.files ?? []))} />
          <button type="button" className="ae-ghost" onClick={() => setLibraryOpen(true)}><FolderOpen size={16} /> Projects</button>
        </div>
        <div className="ae-toolbar-group">
          <button type="button" className="ae-ghost" aria-label="Undo" disabled={history.past.length === 0} onClick={() => setHistory(undoHistory)}><Undo2 size={16} /></button>
          <button type="button" className="ae-ghost" aria-label="Redo" disabled={history.future.length === 0} onClick={() => setHistory(redoHistory)}><Redo2 size={16} /></button>
          <button type="button" className="ae-ghost" aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(8, value * 1.5))}>+</button>
          <button type="button" className="ae-ghost" aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(0.5, value / 1.5))}>−</button>
        </div>
        <div className="ae-toolbar-group" />
      </header>

      {notice && <p className="ae-notice" role="status">{notice}</p>}

      {selected && (
        <div className="ae-clip-toolbar">
          <button type="button" className="ae-ghost" onClick={() => commit((current) => deleteClip(current, selected.id))}><Trash2 size={16} /> Delete</button>
        </div>
      )}

      <div className="ae-lanes" style={{ ["--ae-zoom" as string]: zoom }}>
        {(["main", "overlay"] as const).map((track) => (
          <div className={`ae-lane ae-lane-${track}`} key={track}>
            <span className="ae-lane-label">{track === "main" ? "Main" : "Overlay"}</span>
            <div className="ae-lane-track" style={{ width: `${Math.max(100, (duration + 2) * 40 * zoom)}px` }}>
              {clips.filter((clip) => clip.track === track).map((clip) => (
                <button
                  type="button"
                  key={clip.id}
                  className={`ae-clip${selectedId === clip.id ? " is-selected" : ""}`}
                  style={{ left: `${clip.start * 40 * zoom}px`, width: `${Math.max(24, clip.duration * 40 * zoom)}px` }}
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
        <span>{clips.length} clip{clips.length === 1 ? "" : "s"} · {duration.toFixed(1)}s</span>
        <span>{projectName || "Untitled draft"}</span>
      </footer>

      {libraryOpen && (
        <ProjectLibrary
          projects={summaries}
          onOpen={(id) => void openProject(id)}
          onNew={() => { setProjectId(newId()); setProjectName(""); setHistory(newHistory({ clips: [] })); setSources(new Map()); setLibraryOpen(false) }}
          onDelete={(id) => { void storeRef.current?.deleteProject(id).then(() => storeRef.current?.list()).then((rows) => setSummaries(rows ?? [])) }}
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
```

Use `removeClip` from the model (alias for `deleteClip`) in the import list; later tasks add split/move handlers. Run `npx tsc --noEmit` after this task and fix the unused imports it reports; do not remove the toolbar buttons.

- [ ] **Step 6: Verify the module compiles**

Run: `npx tsc --noEmit`
Expected: PASS (no errors in `src/audioEditor/*` or `src/AudioEditor.tsx`).

- [ ] **Step 7: Commit (only with user approval)**

```bash
git add src/audioEditor/waveform.ts src/audioEditor/ProjectLibrary.tsx src/AudioEditor.tsx tests/audio-editor-export.test.cjs
git commit -m "feat: add audio editor shell, waveform and project library"
```

---

### Task 7: Timeline interactions, trims and mix controls

**Files:**
- Modify: `src/audioEditor/model.ts` (insertion index helper)
- Modify: `src/AudioEditor.tsx`
- Test: `tests/audio-editor-model.test.cjs`

**Interfaces:**
- Produces: `mainInsertionIndex(state, clipId, at)`, `pxPerSecond(zoom)` usage 40 px/s,
  drag/trim handlers inside `AudioEditor`.

- [ ] **Step 1: Write the failing insertion-index test**

```js
test("main insertion index counts clips before the drop point", () => {
  const state = { clips: [clip({ id: "a", duration: 2 }), clip({ id: "b", duration: 2 })] }
  assert.equal(m.mainInsertionIndex(state, "b", 0.5), 0)
  assert.equal(m.mainInsertionIndex(state, "b", 2.5), 1)
  assert.equal(m.mainInsertionIndex(state, "b", 4), 2)
})
```

- [ ] **Step 2: Run to confirm failure**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-model.test.cjs`
Expected: FAIL — `mainInsertionIndex` is not a function.

- [ ] **Step 3: Implement the helper**

```ts
export function mainInsertionIndex(state: ProjectState, clipId: string, at: number): number {
  let cursor = 0
  let index = 0
  for (const clip of mainClips(state)) {
    if (clip.id === clipId) continue
    if (at >= cursor + clip.duration / 2) index += 1
    cursor += clip.duration
  }
  return index
}
```

- [ ] **Step 4: Run tests to verify green**

Run: `node --require ./tests/sync-lazy.cjs --test tests/audio-editor-model.test.cjs`
Expected: 14 passing.

- [ ] **Step 5: Add the interaction handlers**

Add these imports and state to `AudioEditor.tsx`:

```tsx
import {
  addClip, applyHistory, deleteClip, mainInsertionIndex, moveClip, newHistory,
  projectDuration, redoHistory, setFade, setGain, splitAt, timelineClips,
  trimClip, undoHistory, type Clip, type ProjectState, type TrackId,
} from "./audioEditor/model.ts"

const PX_PER_SECOND = 40

type DragState = { id: string; startX: number; startY: number; origin: number; track: TrackId }
type TrimState = { id: string; edge: "start" | "end"; startX: number; delta: number }

const dragRef = useRef<DragState | null>(null)
const trimRef = useRef<TrimState | null>(null)
const [dragPreview, setDragPreview] = useState<{ id: string; track: TrackId; start: number } | null>(null)
const [trimPreview, setTrimPreview] = useState<TrimState | null>(null)

const startDrag = (event: React.PointerEvent, clip: { id: string; track: TrackId; start: number }) => {
  if (event.button !== 0) return
  dragRef.current = { id: clip.id, startX: event.clientX, startY: event.clientY, origin: clip.start, track: clip.track }
  event.currentTarget.setPointerCapture(event.pointerId)
}

const moveDrag = (event: React.PointerEvent) => {
  const drag = dragRef.current
  if (!drag) return
  const target = (document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-track]") as HTMLElement | null)
    ?.dataset.track as TrackId | undefined
  const track = target ?? drag.track
  const delta = (event.clientX - drag.startX) / (PX_PER_SECOND * zoom)
  const start = track === "overlay" ? Math.max(0, drag.origin + delta) : 0
  setDragPreview({ id: drag.id, track, start })
}

const endDrag = (event: React.PointerEvent) => {
  const drag = dragRef.current
  if (!drag) return
  dragRef.current = null
  setDragPreview(null)
  const target = (document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-track]") as HTMLElement | null)
    ?.dataset.track as TrackId | undefined
  if (!target) return
  const delta = (event.clientX - drag.startX) / (PX_PER_SECOND * zoom)
  const clip = state.clips.find((item) => item.id === drag.id)
  if (!clip) return
  if (target === "overlay") {
    const start = Math.max(0, (drag.track === "overlay" ? clip.start : drag.origin) + delta)
    commit((current) => moveClip(current, drag.id, "overlay", start))
    return
  }
  const dropAt = Math.max(0, drag.origin + delta)
  const index = mainInsertionIndex(state, drag.id, dropAt)
  commit((current) => moveClip(current, drag.id, "main", 0, index))
}

const startTrim = (event: React.PointerEvent, clip: { id: string }, edge: "start" | "end") => {
  if (event.button !== 0) return
  event.stopPropagation()
  trimRef.current = { id: clip.id, edge, startX: event.clientX, delta: 0 }
  event.currentTarget.setPointerCapture(event.pointerId)
}

const moveTrim = (event: React.PointerEvent) => {
  const trim = trimRef.current
  if (!trim) return
  const delta = (event.clientX - trim.startX) / (PX_PER_SECOND * zoom)
  setTrimPreview({ ...trim, delta })
}

const endTrim = () => {
  const trim = trimRef.current
  trimRef.current = null
  setTrimPreview(null)
  if (!trim || Math.abs(trim.delta) < 0.01) return
  commit((current) => trimClip(current, trim.id, trim.edge, trim.delta))
}
```

Render changes:

- Each lane gets `data-track={track}` and pointer handlers `onPointerMove={moveDrag}` `onPointerUp={endDrag}`.
- Each clip gets `onPointerDown={(event) => startDrag(event, clip)}`, `onPointerMove={moveDrag}`, `onPointerUp={endDrag}`, and its position uses the drag preview when it matches:

```tsx
const preview = dragPreview?.id === clip.id ? dragPreview : null
const shownStart = preview ? preview.start : clip.start
const shownTrack = preview ? preview.track : clip.track
style={{ left: `${shownStart * PX_PER_SECOND * zoom}px`, ... }}
```
Clips whose preview target differs from the current lane are rendered in the target lane (filter uses `shownTrack`).

- Add trim handles inside each clip:

```tsx
<span
  className="ae-trim ae-trim-start"
  role="slider"
  aria-label={`Trim start of ${clip.name}`}
  aria-valuemin={0}
  aria-valuemax={Math.round(clip.duration * 100) / 100}
  tabIndex={0}
  onPointerDown={(event) => startTrim(event, clip, "start")}
  onPointerMove={moveTrim}
  onPointerUp={endTrim}
/>
<span
  className="ae-trim ae-trim-end"
  role="slider"
  aria-label={`Trim end of ${clip.name}`}
  aria-valuemin={0}
  aria-valuemax={Math.round(clip.duration * 100) / 100}
  tabIndex={0}
  onPointerDown={(event) => startTrim(event, clip, "end")}
  onPointerMove={moveTrim}
  onPointerUp={endTrim}
/>
```

- Selection toolbar gains Split, volume and fades:

```tsx
<button
  type="button"
  className="ae-ghost"
  onClick={() => commit((current) => splitAt(current, selected.id, playhead - selected.start, newId()))}
><Scissors size={16} /> Split</button>
<button
  type="button"
  className="ae-ghost"
  onClick={() => commit((current) => addClip(current, {
    ...selected,
    id: newId(),
    name: `${selected.name} copy`,
    start: selected.track === "overlay" ? selected.start + selected.duration : 0,
  }))}
><Copy size={16} /> Duplicate</button>
<label className="ae-slider">
  <span>Volume</span>
  <input type="range" min={0} max={2} step={0.05} value={selected.gain}
    onChange={(event) => commit((current) => setGain(current, selected.id, Number(event.target.value)))} />
</label>
<label className="ae-slider">
  <span>Fade in</span>
  <input type="range" min={0} max={2} step={0.05} value={selected.fadeIn}
    onChange={(event) => commit((current) => setFade(current, selected.id, "in", Number(event.target.value)))} />
</label>
<label className="ae-slider">
  <span>Fade out</span>
  <input type="range" min={0} max={2} step={0.05} value={selected.fadeOut}
    onChange={(event) => commit((current) => setFade(current, selected.id, "out", Number(event.target.value)))} />
</label>
```

Add `Copy` and `Scissors` to the `lucide-react` import list.

- Keyboard shortcuts:

```tsx
useEffect(() => {
  const onKey = (event: KeyboardEvent) => {
    const mod = event.ctrlKey || event.metaKey
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault()
      setHistory(event.shiftKey ? redoHistory : undoHistory)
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
```

- Touch selects on first tap; the clip `onClick` keeps selection. Dragging uses pointer events, so a long-press is not required.

- [ ] **Step 6: Verify types and render**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 7: Commit (only with user approval)**

```bash
git add src/audioEditor/model.ts src/AudioEditor.tsx tests/audio-editor-model.test.cjs
git commit -m "feat: add clip dragging, lane moves, trims, fades and shortcuts"
```

---

### Task 8: Playback and WAV/MP3 export

**Files:**
- Modify: `src/AudioEditor.tsx`
- Modify: `src/audioEditor/wav.ts`, `src/audioEditor/mp3.ts` (already created)

**Interfaces:**
- Consumes: `buildSchedule`, `encodeWav`, `encodeMp3`, loaded source buffers.
- Produces: `schedulePlayback()`, `togglePlay()`, `stopPlayback()`, `exportMix()`,
  export dialog state.

- [ ] **Step 1: Add playback scheduling**

```tsx
const [playing, setPlaying] = useState(false)
const [exportOpen, setExportOpen] = useState(false)
const [exportFormat, setExportFormat] = useState<"mp3" | "wav">("mp3")
const [exportBitrate, setExportBitrate] = useState<128 | 192>(128)
const [exporting, setExporting] = useState(false)
const [exportProgress, setExportProgress] = useState(0)
const sourceNodesRef = useRef<AudioBufferSourceNode[]>([])
const playStartRef = useRef(0)
const playFromRef = useRef(0)
const rafRef = useRef(0)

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
    gain.gain.setValueAtTime(entry.gain, at)
    if (entry.fadeIn > 0) gain.gain.linearRampToValueAtTime(entry.gain, at + entry.fadeIn)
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
    try { node.stop() } catch { /* already stopped */ }
  }
  sourceNodesRef.current = []
  setPlaying(false)
}

async function togglePlay() {
  if (playing) { stopPlayback(); return }
  const context = getContext()
  await context.resume()
  const from = playhead >= duration - 0.01 ? 0 : playhead
  setPlayhead(from)
  playFromRef.current = from
  playStartRef.current = context.currentTime
  sourceNodesRef.current = schedulePlayback(context, context.destination, from)
  setPlaying(true)
  const tick = () => {
    const next = playFromRef.current + (context.currentTime - playStartRef.current)
    setPlayhead(Math.min(duration, next))
    if (next >= duration) { stopPlayback(); return }
    rafRef.current = requestAnimationFrame(tick)
  }
  rafRef.current = requestAnimationFrame(tick)
}

useEffect(() => () => stopPlayback(), [])
```

- [ ] **Step 2: Add the offline export**

```tsx
async function exportMix() {
  if (exporting) return
  setExporting(true)
  setExportProgress(0)
  try {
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
    const blob = new Blob([bytes], { type: mime })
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
```

- [ ] **Step 3: Wire the controls**

Restore the Play, Export and dialog UI (the save button arrives in Task 9):

```tsx
<button type="button" className="ae-primary" aria-label={playing ? "Pause" : "Play"} onClick={() => void togglePlay()}>
  {playing ? <Pause size={16} /> : <Play size={16} />}
</button>
<button type="button" className="ae-primary" onClick={() => setExportOpen(true)} disabled={duration === 0 || exporting}>
  <Download size={16} /> {exporting ? `Exporting ${Math.round(exportProgress * 100)}%` : "Export"}
</button>
```

```tsx
{exportOpen && (
  <div className="ae-export" role="dialog" aria-label="Export mix">
    <h3>Export mix</h3>
    <label><input type="radio" name="format" checked={exportFormat === "mp3"} onChange={() => setExportFormat("mp3")} /> MP3</label>
    <label><input type="radio" name="format" checked={exportFormat === "wav"} onChange={() => setExportFormat("wav")} /> WAV (lossless)</label>
    {exportFormat === "mp3" && (
      <label>
        Quality
        <select value={exportBitrate} onChange={(event) => setExportBitrate(Number(event.target.value) as 128 | 192)}>
          <option value={128}>128 kbps</option>
          <option value={192}>192 kbps</option>
        </select>
      </label>
    )}
    <button type="button" className="ae-primary" onClick={() => void exportMix()}>Download</button>
    <button type="button" className="ae-ghost" onClick={() => setExportOpen(false)}>Cancel</button>
  </div>
)}
```

Add imports: `Download, Pause, Play` from `lucide-react`; `buildSchedule` from `./audioEditor/schedule.ts`; `encodeWav`; `encodeMp3`.

- [ ] **Step 4: Make empty lanes seek on click**

On the lane track div:

```tsx
onPointerDown={(event) => {
  if (event.target !== event.currentTarget) return
  const rect = event.currentTarget.getBoundingClientRect()
  setPlayhead(Math.max(0, Math.min(duration, (event.clientX - rect.left) / (PX_PER_SECOND * zoom))))
}}
```

- [ ] **Step 5: Verify types**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 6: Manual smoke test**

Generate a 5-second WAV:

```js
node -e "const fs=require('fs');const sr=8000,n=5*sr;const b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);for(let i=0;i<n;i++)b.writeInt16LE(Math.round(Math.sin(2*Math.PI*440*i/sr)*12000),44+i*2);fs.writeFileSync('tmp-tone.wav',b)"
```

Open `#audio-editor`, add the file, press Play, export WAV, and confirm the download plays. Delete `tmp-tone.wav` afterwards.

- [ ] **Step 7: Commit (only with user approval)**

```bash
git add src/AudioEditor.tsx
git commit -m "feat: add audio editor playback and WAV/MP3 export"
```

---

### Task 9: Drafts, explicit saves, and the full-screen tab

**Files:**
- Modify: `src/AudioEditor.tsx`
- Modify: `src/audioEditor/ProjectLibrary.tsx` (only if a `busy` prop is needed)

**Interfaces:**
- Consumes: `StoredProject`, `saveDraft`, `saveProject`, `claim`, `heartbeat`,
  `release`, `load`, `loadSource`, `list`, `estimate`.
- Produces: `storedState()`, `saveNow(kind)`, autosave effect, `saveStatus`,
  `readOnly`, `openFullScreen()`, `takeOver()`.

- [ ] **Step 1: Keep the original file on every source**

`LoadedSource` gains `file: Blob` so a project can be re-saved from memory:

```tsx
interface LoadedSource {
  id: string
  name: string
  type: string
  size: number
  lastModified: number
  duration: number
  buffer: AudioBuffer
  file: Blob
}
```

In `addFiles` add `file` to the source object. In `openProject` set `file: blob`.

- [ ] **Step 2: Add persistence state**

```tsx
type SaveStatus = "idle" | "saving" | "saved" | "error" | "memory"
const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle")
const [saveNote, setSaveNote] = useState("")
const [revision, setRevision] = useState(0)
const [readOnly, setReadOnly] = useState(false)
const [handoffPending, setHandoffPending] = useState(false)
const autosaveTimer = useRef<number | undefined>(undefined)
const channelRef = useRef<BroadcastChannel | null>(null)
const tabIdRef = useRef("")
const latestRef = useRef({ projectId, projectName, state, sources, revision })
latestRef.current = { projectId, projectName, state, sources, revision }
```

- [ ] **Step 3: Build the stored record and save helpers**

```tsx
function storedState() {
  const { state: current, sources: loaded } = latestRef.current
  return {
    clips: current.clips,
    sources: Array.from(loaded.values()).map(({ id, name, type, size, lastModified, duration }) => ({
      id, name, type, size, lastModified, duration,
    })),
    exportFormat,
    exportBitrate,
  }
}

function sourceBlobs() {
  return Array.from(latestRef.current.sources.values()).map(({ id, file }) => ({ id, blob: file }))
}

function record(kind: "draft" | "saved"): StoredProject {
  const { projectId: id, projectName: name, revision: rev } = latestRef.current
  return {
    id, name: name || defaultName(), kind, revision: rev,
    createdAt: createdAtRef.current, updatedAt: Date.now(), state: storedState(),
  }
}

const defaultName = () => {
  const first = Array.from(latestRef.current.sources.values())[0]
  const stamp = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })
  return first ? `${first.name.replace(/\.[^.]+$/, "")} mix` : `Audio draft ${stamp}`
}

const createdAtRef = useRef(Date.now())

async function writeDraft() {
  const store = storeRef.current
  if (!store || readOnly) return
  setSaveStatus("saving")
  const result = await store.saveDraft(record("draft"), sourceBlobs())
  if (result.ok) {
    setSaveStatus("saved")
    setSaveNote("Saved just now")
    setSummaries(await store.list())
    channelRef.current?.postMessage({ type: "saved", projectId: latestRef.current.projectId })
  } else {
    setSaveStatus(result.reason === "quota" ? "error" : "memory")
    setSaveNote(result.reason === "quota"
      ? "This browser is out of space. Export your mix and delete old projects."
      : "Saving is unavailable in this browser. Export before closing the tab.")
  }
}

async function saveNow() {
  const store = storeRef.current
  if (!store || readOnly) return
  setSaveStatus("saving")
  const result = await store.saveProject(record("saved"), sourceBlobs(), latestRef.current.revision)
  if (result.ok) {
    setRevision(result.revision)
    setProjectName((name) => name || defaultName())
    setSaveStatus("saved")
    setSaveNote("Saved just now")
    setSummaries(await store.list())
    channelRef.current?.postMessage({ type: "saved", projectId: latestRef.current.projectId })
    return
  }
  if (result.reason === "conflict") {
    setSaveStatus("error")
    setSaveNote("This project changed in another tab. Use Save as copy to keep your edits.")
    return
  }
  setSaveStatus(result.reason === "quota" ? "error" : "memory")
  setSaveNote("Couldn't save. Export your mix before closing the tab.")
}

async function saveAsCopy() {
  const store = storeRef.current
  if (!store) return
  const fresh = newId()
  setProjectId(fresh)
  setRevision(0)
  createdAtRef.current = Date.now()
  latestRef.current = { ...latestRef.current, projectId: fresh, revision: 0 }
  const result = await store.saveProject(
    { ...record("saved"), id: fresh, name: `${projectName || defaultName()} copy`, revision: 0 },
    sourceBlobs(),
    0,
  )
  if (result.ok) {
    setRevision(result.revision)
    localStorage.setItem(LAST_KEY, fresh)
    setSaveStatus("saved")
    setSaveNote("Saved as a copy")
    setSummaries(await store.list())
  }
}
```

- [ ] **Step 4: Autosave on change (debounced) and on hide**

```tsx
useEffect(() => {
  if (!storeRef.current || readOnly) return
  window.clearTimeout(autosaveTimer.current)
  autosaveTimer.current = window.setTimeout(() => { void writeDraft() }, 1500)
  return () => window.clearTimeout(autosaveTimer.current)
}, [state, readOnly])

useEffect(() => {
  const flush = () => { if (document.visibilityState === "hidden") void writeDraft() }
  window.addEventListener("pagehide", () => void writeDraft())
  document.addEventListener("visibilitychange", flush)
  return () => {
    document.removeEventListener("visibilitychange", flush)
  }
}, [readOnly])
```

If `indexedDB` is missing, the mount effect already sets the notice; also set
`saveStatus` to `"memory"` there.

- [ ] **Step 5: Save UI in the toolbar**

```tsx
<input
  className="ae-name"
  aria-label="Project name"
  value={projectName}
  placeholder={defaultName()}
  onChange={(event) => setProjectName(event.target.value)}
/>
<span className={`ae-save ae-save-${saveStatus}`} role="status">
  {saveStatus === "saving" ? "Saving…" : saveStatus === "saved" ? "Saved just now" : saveStatus === "error" ? "Couldn't save" : saveStatus === "memory" ? "Not saving" : "Draft"}
</span>
<button type="button" className="ae-primary" onClick={() => void saveNow()} disabled={saveStatus === "saving" || readOnly}>
  <Save size={16} /> Save
</button>
<button type="button" className="ae-ghost" onClick={() => void saveAsCopy()} disabled={readOnly}>Save as copy</button>
{handoffPending && (
  <button type="button" className="ae-primary" onClick={openFullScreen}>
    <Maximize2 size={16} /> Open in full-screen tab
  </button>
)}
```

`handoffPending` becomes true once a project has been saved or restored
(`saveStatus` is `saved`, or a project was opened). Import `Save`, `Maximize2`
from `lucide-react`. `saveNote` renders in the existing `.ae-notice` banner.

- [ ] **Step 6: Verify types**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 7: Add the tab identity, ownership and channel**

Add `const stoppedRef = useRef(false)` next to `channelRef` in Step 2, and make
`writeDraft` start with `if (!store || readOnly || stoppedRef.current) return`.
Disabled editing while read-only by starting `commit` with
`if (readOnly) return`.

```tsx
const tabId = useMemo(() => {
  if (typeof sessionStorage === "undefined") return newId()
  const existing = sessionStorage.getItem("masterfilepro-audio-tab")
  if (existing) return existing
  const created = newId()
  sessionStorage.setItem("masterfilepro-audio-tab", created)
  return created
}, [])
tabIdRef.current = tabId

useEffect(() => {
  if (typeof BroadcastChannel === "undefined") return
  const channel = new BroadcastChannel("masterfilepro-audio")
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
  return () => { channel.close(); channelRef.current = null }
}, [])
```

In `openProject`, after restoring state:

```tsx
setExportFormat(stored.state.exportFormat)
setExportBitrate(stored.state.exportBitrate)
const allowed = await store.claim(stored.id, tabIdRef.current)
setReadOnly(!allowed)
setHandoffPending(true)
```

Add the claim + heartbeat effects:

```tsx
useEffect(() => {
  if (!projectId || !storeRef.current) return
  void storeRef.current.claim(projectId, tabIdRef.current).then((allowed) => {
    if (!allowed) { setReadOnly(true); setSaveNote("Editing continues in the other tab.") }
  })
}, [projectId])

useEffect(() => {
  if (!projectId) return
  const interval = window.setInterval(() => {
    void storeRef.current?.heartbeat(projectId, tabIdRef.current)
  }, 5000)
  return () => window.clearInterval(interval)
}, [projectId])
```

Set `handoffPending` true in `writeDraft` and `saveNow` on success. Set
`stoppedRef.current = false` in `openProject` and in the library's `onNew`
handler, so a tab that was handed off can edit again after choosing a project.

- [ ] **Step 8: Open the full-screen tab**

```tsx
async function openFullScreen() {
  const store = storeRef.current
  const id = latestRef.current.projectId
  window.clearTimeout(autosaveTimer.current)
  await writeDraft()
  stoppedRef.current = true
  setReadOnly(true)
  await store?.release(id, tabIdRef.current)
  localStorage.setItem(HANDOFF_KEY, id)
  localStorage.setItem(LAST_KEY, id)
  const opened = window.open(`${location.origin}${location.pathname}#audio-editor`, "_blank")
  if (!opened) {
    stoppedRef.current = false
    setReadOnly(false)
    setSaveNote("Allow pop-ups for this site, then try again.")
    return
  }
  setSaveNote("Editing continues in the other tab.")
}
```

- [ ] **Step 9: Take ownership back**

```tsx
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
  setReadOnly(false)
  setSaveNote("")
  channelRef.current?.postMessage({ type: "claim", projectId: id, tabId: tabIdRef.current })
}
```

- [ ] **Step 10: Render the read-only notice**

```tsx
{readOnly && (
  <div className="ae-readonly" role="status">
    <p>This project is open in another tab. Editing continues there.</p>
    <button type="button" className="ae-primary" onClick={() => void takeOver()}>
      Continue editing here
    </button>
  </div>
)}
```

Place it directly under the toolbar. Also disable Save, Save as copy, Add audio,
Delete, Undo and Redo while `readOnly`.

- [ ] **Step 11: Verify types**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 12: Manual round-trip**

In the in-app browser: add a short WAV, edit, wait 2 s, confirm "Saved just now",
reload, and confirm the draft restores with clips and waveforms. Then save with a
name, open the project library, reopen it, and confirm the name and clips persist.
Open the full-screen tab, confirm the new tab restores the edit and the original
tab shows the read-only notice; press **Continue editing here** and confirm edits
resume in the original tab.

- [ ] **Step 13: Commit (only with user approval)**

```bash
git add src/AudioEditor.tsx
git commit -m "feat: autosave drafts, name projects and hand off to a full-screen tab"
```

---

### Task 10: Catalog entry and app route

**Files:**
- Modify: `src/config.ts` (lucide import + Audio tools entry)
- Modify: `src/App.tsx` (lazy import + route branch)
- Test: `tests/e2e-tools.test.cjs` (existing sweep; no edit expected)

**Interfaces:**
- Consumes: `AudioEditor` default export with `initialFile`, `currentUser`.
- Produces: `#audio-editor` route and catalog card.

- [ ] **Step 1: Add the catalog entry**

Add `Scissors` to the `lucide-react` import list in `src/config.ts`, then insert
after the `audio-text` entry:

```ts
tool(
  "audio-editor",
  "Audio Editor",
  "Cut, merge, layer and fade recordings on a two-lane timeline, then export MP3 or WAV.",
  "Audio tools",
  Scissors,
  true,
  false,
  "amber",
  "audio",
  "STUDIO",
),
```

`false` keeps it on the standard tier; an admin can raise it in Admin → Tools.

- [ ] **Step 2: Add the lazy import and route**

Next to the `AudioToText` lazy import in `src/App.tsx`:

```tsx
const AudioEditor = lazy(() => import("./AudioEditor"))
```

Insert this branch immediately before the `page === "audio-text"` branch, mirroring
its gating:

```tsx
) : page === "audio-editor" ? (
  <Suspense fallback={<RouteLoading />}>
    {!canUseToolNow("audio-editor", currentUser) ? (
      <ProActivationModal
        tool={tools.find((t) => t.id === "audio-editor")!}
        currentUser={currentUser}
        onActivated={(upgraded) => setCurrentUser(upgraded)}
        onNavigate={navigate}
      />
    ) : (
      <AudioEditor
        key={`${page}-${stagingToken}`}
        initialFile={stagedFiles[0]}
        currentUser={currentUser}
      />
    )}
  </Suspense>
```

No change to `isPaywallActive`: the generic
`selected?.available && !canUseToolNow(...)` clause already covers the new tool.

- [ ] **Step 3: Verify the route renders**

Run: `node --require ./tests/sync-lazy.cjs --test tests/e2e-tools.test.cjs`
Expected: PASS; the sweep renders `#audio-editor` with active UI and no
"coming soon" text.

- [ ] **Step 4: Verify types**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit (only with user approval)**

```bash
git add src/config.ts src/App.tsx
git commit -m "feat: add the Audio Editor to the catalog and routes"
```

---

### Task 11: Layout, mobile and touch styling

**Files:**
- Create: `src/audio-editor.css`
- Modify: `src/index.css` (one import)

**Interfaces:**
- Consumes: class names already rendered by `AudioEditor`, `ProjectLibrary`.
- Produces: responsive two-lane layout at desktop and 360 px.

- [ ] **Step 1: Register the stylesheet**

Add after the existing tool imports at the top of `src/index.css`:

```css
@import './audio-editor.css';
```

- [ ] **Step 2: Write the stylesheet**

```css
.ae-shell { display: flex; flex-direction: column; gap: 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); padding: 16px; }
.ae-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; position: sticky; top: 0; z-index: 4; background: var(--surface); padding: 4px 0 10px; border-bottom: 1px solid var(--border); }
.ae-toolbar-group { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ae-primary, .ae-ghost { display: inline-flex; align-items: center; gap: 7px; min-height: 36px; padding: 8px 13px; border-radius: 8px; font-size: 12px; }
.ae-primary { background: var(--accent); color: var(--accent-contrast, #fff); }
.ae-primary:disabled, .ae-ghost:disabled { opacity: .5; cursor: not-allowed; }
.ae-ghost { border: 1px solid var(--border); color: var(--text); background: transparent; }
.ae-ghost:hover:not(:disabled) { background: var(--surface-hover); }
.ae-name { min-width: 170px; flex: 1; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); padding: 8px 10px; font-size: 12px; color: var(--text); }
.ae-save { font-size: 10px; letter-spacing: .4px; color: var(--muted); }
.ae-save-saved { color: var(--accent-text); }
.ae-save-error { color: #d9534f; }
.ae-notice { border: 1px solid var(--border); border-radius: 8px; background: var(--bg); padding: 10px 12px; font-size: 11px; line-height: 1.7; color: var(--text); }
.ae-readonly { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); padding: 10px 12px; }
.ae-readonly p { font-size: 11px; color: var(--muted); margin: 0; flex: 1; }
.ae-clip-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; }
.ae-slider { display: inline-flex; align-items: center; gap: 8px; font-size: 10px; color: var(--muted); }
.ae-slider input { width: 110px; accent-color: var(--accent); }
.ae-lanes { overflow-x: auto; display: flex; flex-direction: column; gap: 10px; padding-bottom: 6px; }
.ae-lane { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: stretch; gap: 8px; }
.ae-lane-label { align-self: center; font-size: 10px; letter-spacing: 1px; color: var(--muted); text-transform: uppercase; }
.ae-lane-track { position: relative; min-width: 100%; border-radius: 8px; background: var(--bg); border: 1px solid var(--border); }
.ae-lane-main .ae-lane-track { height: 72px; }
.ae-lane-overlay .ae-lane-track { height: 56px; }
.ae-clip { position: absolute; top: 6px; bottom: 6px; display: flex; flex-direction: column; justify-content: flex-end; gap: 3px; overflow: hidden; border: 1px solid var(--border); border-radius: 7px; background: var(--surface-hover); padding: 5px 7px; text-align: left; touch-action: none; }
.ae-clip.is-selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.ae-clip-name { font-size: 9px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ae-wave { width: 100%; height: 100%; position: absolute; inset: 0; pointer-events: none; opacity: .75; }
.ae-playhead { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--accent); pointer-events: none; transition: left .05s linear; }
.ae-trim { position: absolute; top: 0; bottom: 0; width: 10px; padding: 0; border: 0; background: color-mix(in srgb, var(--accent) 45%, transparent); cursor: ew-resize; touch-action: none; }
.ae-trim-start { left: 0; border-radius: 7px 0 0 7px; }
.ae-trim-end { right: 0; border-radius: 0 7px 7px 0; }
.ae-footer { display: flex; justify-content: space-between; gap: 8px; color: var(--muted); font-size: 10px; }
.ae-export, .ae-library { position: fixed; inset: auto 50% 10% auto; transform: translateX(50%); z-index: 40; width: min(440px, calc(100vw - 32px)); max-height: 70vh; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); padding: 18px; box-shadow: 0 18px 50px rgba(0, 0, 0, .35); }
.ae-export h3 { font-size: 14px; margin: 0; }
.ae-export label { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.ae-library-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ae-library ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ae-project { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); padding: 10px 12px; text-align: left; }
.ae-project span { font-size: 10px; color: var(--muted); }
.ae-empty, .ae-storage-note { color: var(--muted); font-size: 10px; line-height: 1.7; }
@media (max-width: 650px) {
  .ae-shell { padding: 12px; }
  .ae-lane { grid-template-columns: 44px minmax(0, 1fr); }
  .ae-lane-main .ae-lane-track { height: 72px; }
  .ae-lane-overlay .ae-lane-track { height: 56px; }
  .ae-trim { width: 16px; }
  .ae-export, .ae-library { inset: auto 0 0 0; transform: none; width: 100%; max-height: 78vh; border-radius: 14px 14px 0 0; }
}
@media (hover: none) {
  .ae-primary, .ae-ghost { min-height: 44px; }
  .ae-clip { min-height: 44px; }
}
```

- [ ] **Step 3: Verify the layout**

Run `npx tsc --noEmit`, then in the in-app browser open `#audio-editor` at
desktop width and a 360 px-wide container. Check: lanes scroll horizontally,
the toolbar stays usable, trim handles are reachable with a finger, the export
and library sheets fit, and no text or control drops below the visible width.

- [ ] **Step 4: Commit (only with user approval)**

```bash
git add src/audio-editor.css src/index.css
git commit -m "feat: style the audio editor for desktop and phones"
```

---

### Task 12: Full verification and cleanup

**Files:**
- No source changes expected.

- [ ] **Step 1: Run the three targeted suites**

```bash
node --require ./tests/sync-lazy.cjs --test tests/audio-editor-model.test.cjs
node --require ./tests/sync-lazy.cjs --test tests/audio-editor-export.test.cjs
node --require ./tests/sync-lazy.cjs --test tests/audio-editor-storage.test.cjs
```

Expected: all passing (14 model, export, 6 storage).

- [ ] **Step 2: Run the catalog sweep**

```bash
node --require ./tests/sync-lazy.cjs --test tests/e2e-tools.test.cjs
```

Expected: PASS; `audio-editor` renders active UI.

- [ ] **Step 3: Type-check and build**

```bash
npx tsc --noEmit
npm run build
```

Expected: both clean.

- [ ] **Step 4: Run the whole suite detached**

The suite is memory-hungry; run it detached to a log and inspect the log
afterwards, never through `tail`:

```bash
node --expose-gc --require ./tests/sync-lazy.cjs --test tests/*.test.cjs > audio-editor-suite.log 2>&1 &
```

Then read `audio-editor-suite.log`. Expected: the full suite passes with no new
failures. Delete the log afterwards.

- [ ] **Step 5: Manual browser pass**

Generate a short WAV and a second tone, then in the in-app browser:

- Add both files, confirm Main is contiguous and the project length is the sum.
- Split at the playhead, delete a range, confirm the gap closes.
- Undo and redo the deletion.
- Drag a Main clip into Overlay past the Main end; confirm the project grows and
  the other Main clips close up.
- Trim a clip from both edges; set gain, fade-in and fade-out; play and confirm
  the mix matches the export.
- Export WAV and MP3; confirm both files download and play.
- Wait for "Saved just now", reload, and confirm the draft restores with both
  clips and waveforms.
- Save with a name, open the library, reopen, and confirm it restores.
- Open the full-screen tab; confirm the new tab restores the edit, the original
  tab shows the read-only notice, and **Continue editing here** returns control.
- At 360 px, confirm lanes scroll, controls wrap without overflow, and trim
  handles are finger-sized.
- Simulate a blocked-storage session (private window or cleared site data) and
  confirm the memory-only banner appears while editing and export still work.

Delete every temporary fixture afterwards. This task changes no source, so it
ends with a green suite and a written report rather than a commit.
