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
