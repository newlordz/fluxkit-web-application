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

const clip = (over = {}) => ({
  id: "c1", track: "main", name: "One", sourceId: "s1", start: 0,
  inPoint: 0, duration: 2, sourceDuration: 10, gain: 1, fadeIn: 0, fadeOut: 0, ...over,
})

const { buildSchedule } = load("src/audioEditor/schedule.ts", {
  require: (id) => load(path.join("src/audioEditor", id)),
})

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
  assert.deepEqual(Array.from(schedule.entries.map((e) => Array.from([e.clipId, e.when, e.offset]))), [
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

const { computePeaks } = load("src/audioEditor/waveform.ts")

test("peaks describe the loudest sample in each bin", () => {
  const buffer = {
    duration: 1,
    numberOfChannels: 1,
    length: 4,
    getChannelData: () => new Float32Array([0.1, -0.8, 0.2, 0.4]),
  }
  const peaks = Array.from(computePeaks(buffer, 2))
  assert.equal(peaks.length, 2)
  assert.ok(Math.abs(peaks[0] - 0.8) < 1e-6)
  assert.ok(Math.abs(peaks[1] - 0.4) < 1e-6)
})
