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
  assert.deepEqual(Array.from(placed.map((c) => c.start)), [0, 2])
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
  assert.deepEqual(Array.from(m.applyHistory(h, c).future), [])
})

test("history caps at fifty snapshots", () => {
  let h = m.newHistory({ clips: [] })
  for (let i = 0; i < 60; i++) h = m.applyHistory(h, { clips: [clip({ duration: i + 1 })] })
  assert.equal(h.past.length, m.HISTORY_LIMIT)
})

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
  assert.equal(near(m.projectDuration(next), 6), true)
  const placed = m.timelineClips(next).filter((c) => c.track === "main")
  assert.deepEqual(Array.from(placed.map((c) => Math.round(c.start * 100) / 100)), [0, 1, 4])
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
  assert.deepEqual(Array.from(placed.map((c) => c.id)), ["c1", "o1", "c2"])
  assert.deepEqual(Array.from(placed.map((c) => c.start)), [0, 1, 3])
})

test("trim clamps to the source and keeps at least a quarter second", () => {
  const state = { clips: [clip({ duration: 2, sourceDuration: 3, inPoint: 0 })] }
  const grown = m.trimClip(state, "c1", "end", 10)
  assert.equal(grown.clips[0].duration, 3)
  const shrunk = m.trimClip(state, "c1", "end", -10)
  assert.equal(shrunk.clips[0].duration, m.MIN_CLIP_SECONDS)
  const head = m.trimClip(state, "c1", "start", 5)
  assert.equal(near(head.clips[0].inPoint, 1.75), true)
  assert.equal(head.clips[0].duration, m.MIN_CLIP_SECONDS)
})

test("deleting the head of an overlay moves the kept audio to its original slot", () => {
  const state = { clips: [clip({ id: "o1", track: "overlay", start: 2, duration: 6, inPoint: 0 })] }
  const next = m.deleteRange(state, "o1", 0, 3, "r1")
  assert.equal(near(next.clips[0].start, 5), true)
  assert.equal(near(next.clips[0].duration, 3), true)
  assert.equal(near(next.clips[0].inPoint, 3), true)
})

test("trim on an overlay refuses to grow onto a neighbour", () => {
  const state = {
    clips: [
      clip({ id: "o1", track: "overlay", start: 0, duration: 2 }),
      clip({ id: "o2", track: "overlay", start: 3, duration: 2, inPoint: 2 }),
    ],
  }
  const grownEnd = m.trimClip(state, "o1", "end", 3)
  assert.equal(grownEnd, state)
  const grownHead = m.trimClip(state, "o2", "start", -3)
  assert.equal(grownHead, state)
  const shrunk = m.trimClip(state, "o1", "end", -1)
  assert.equal(near(shrunk.clips[0].duration, 1), true)
})

test("main insertion index counts clips before the drop point", () => {
  const state = { clips: [clip({ id: "a", duration: 2 }), clip({ id: "b", duration: 2 })] }
  assert.equal(m.mainInsertionIndex(state, "b", 0.5), 0)
  assert.equal(m.mainInsertionIndex(state, "b", 2.5), 1)
})

test("main insertion index can land between later clips", () => {
  const state = {
    clips: [clip({ id: "a", duration: 2 }), clip({ id: "b", duration: 2 }), clip({ id: "c", duration: 2 })],
  }
  assert.equal(m.mainInsertionIndex(state, "b", 4.5), 1)
  assert.equal(m.mainInsertionIndex(state, "b", 5.5), 2)
})

test("gain and fades clamp without exceeding the clip", () => {
  const state = { clips: [clip({ duration: 1 })] }
  assert.equal(m.setGain(state, "c1", 9).clips[0].gain, 2)
  assert.equal(m.setGain(state, "c1", -3).clips[0].gain, 0)
  const fades = m.setFade(state, "c1", "in", 0.9)
  assert.equal(fades.clips[0].fadeIn, 0.9)
  const over = m.setFade(fades, "c1", "out", 0.9)
  assert.equal(near(over.clips[0].fadeOut, 0.1), true)
})

test("duplicate inserts a main copy immediately after its source", () => {
  const state = { clips: [clip({ id: "a", duration: 2 }), clip({ id: "b", duration: 3 })] }
  const dup = m.duplicateClip(state, "a", "a2")
  assert.deepEqual(
    Array.from(dup.clips.filter((c) => c.track === "main").map((c) => c.id)),
    ["a", "a2", "b"],
  )
})

test("duplicate places an overlay copy after the source, skipping taken spans", () => {
  const free = {
    clips: [
      clip({ id: "o1", track: "overlay", start: 1, duration: 2 }),
      clip({ id: "o2", track: "overlay", start: 5, duration: 1 }),
    ],
  }
  assert.equal(m.duplicateClip(free, "o1", "o3").clips.find((c) => c.id === "o3").start, 3)
  const busy = {
    clips: [
      clip({ id: "o1", track: "overlay", start: 1, duration: 2 }),
      clip({ id: "o2", track: "overlay", start: 3, duration: 2 }),
    ],
  }
  assert.equal(m.duplicateClip(busy, "o1", "o3").clips.find((c) => c.id === "o3").start, 5)
  const full = { clips: Array.from({ length: 50 }, (_, i) => clip({ id: `m${i}` })) }
  assert.equal(m.duplicateClip(full, "m0", "m50").clips.length, 50)
})

test("fades never go negative when the other fade fills the clip", () => {
  const state = { clips: [clip({ duration: 1, fadeIn: 1, fadeOut: 1 })] }
  assert.ok(m.setFade(state, "c1", "out", 2).clips[0].fadeOut >= 0)
  assert.ok(m.setFade(state, "c1", "in", 2).clips[0].fadeIn >= 0)
})
