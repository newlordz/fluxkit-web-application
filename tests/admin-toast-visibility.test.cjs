const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const css = fs.readFileSync(
  path.resolve(__dirname, "../src/index.css"),
  "utf8",
)

test("page-enter animation does not retain its transform after finishing", () => {
  const rule = /\.page-enter\s*\{[^}]*\}/.exec(css)?.[0] || ""
  assert.match(rule, /animation:\s*appear\s+\.35s\s+ease\s*;/)
  assert.doesNotMatch(
    rule,
    /\bboth\b|\bforwards\b/,
    "a filled transform on the page wrapper anchors position:fixed toasts and modals to the wrapper instead of the viewport",
  )
})

test("appear keyframes end at an identity transform", () => {
  assert.match(css, /to\s*\{\s*opacity:\s*1;\s*transform:\s*translateY\(0\);\s*\}/)
})

const adminPanel = fs.readFileSync(
  path.resolve(__dirname, "../src/AdminPanel.tsx"),
  "utf8",
)

test("admin toast is the only notification surface for showToast", () => {
  assert.doesNotMatch(
    adminPanel,
    /notify\.(success|info|error)\(msg\)/,
    "showToast must not also push to the app-wide stack: the message would appear twice in the same corner",
  )
  assert.doesNotMatch(adminPanel, /useNotify\(\)/)
})

test("admin toast reflects its tone", () => {
  assert.match(adminPanel, /toastTone === "error"[\s\S]{0,40}\? "#ef4444"/)
  assert.match(adminPanel, /aria-live="polite"/)
})
