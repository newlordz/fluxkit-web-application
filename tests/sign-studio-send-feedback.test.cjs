const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const studio = fs.readFileSync(path.resolve(__dirname, "../src/SignStudio.tsx"), "utf8")

test("send failures surface beside the place-fields buttons", () => {
  // The page previews are tall, so an error under the step tabs sits off-screen
  // when the visitor is at the actions row that triggered it.
  assert.match(studio, /\{error && step !== 1 && \(/)
  const sendButton = studio.indexOf("onClick={openSendPanel}")
  assert.ok(sendButton > 0, "the Send for signature button still exists")
  assert.match(
    studio.slice(sendButton - 800, sendButton),
    /role="alert"/,
    "step 1 renders its error next to the actions row",
  )
})

test("an already-sent document can start a new signing request", () => {
  const linksView = studio.indexOf("sentLinks.map")
  assert.ok(linksView > 0)
  assert.match(studio.slice(linksView, linksView + 1600), /New signing request/)
  assert.match(studio.slice(linksView, linksView + 1600), /setSentLinks\(null\)/)
  assert.match(studio.slice(linksView, linksView + 1600), /Track it in Sent documents/)
})
