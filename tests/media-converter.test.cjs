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

const { convertedName, directionForHash } = load("src/mediaConverter/format.ts")

test("converted names replace the extension and avoid double dots", () => {
  assert.equal(convertedName("holiday.clip.MOV", "wav"), "holiday.clip.wav")
  assert.equal(convertedName("voice bitrate", "mp4"), "voice bitrate.mp4")
})

test("both hashes resolve to a direction and anything else is video", () => {
  assert.equal(directionForHash("audio-to-video"), "audio")
  assert.equal(directionForHash("video-to-audio"), "video")
  assert.equal(directionForHash("something-else"), "video")
})
