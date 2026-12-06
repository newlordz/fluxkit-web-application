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
