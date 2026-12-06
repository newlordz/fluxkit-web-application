const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

// A fresh module + storage per test: the helper keeps no in-memory state.
function loadPendingPayment() {
  const filePath = path.resolve("src/pendingPayment.ts")
  const code = ts
    .transpileModule(fs.readFileSync(filePath, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    })
    .outputText
  const entries = new Map()
  const localStorage = {
    getItem: (key) => (entries.has(key) ? entries.get(key) : null),
    setItem: (key, value) => {
      entries.set(key, String(value))
    },
    removeItem: (key) => {
      entries.delete(key)
    },
  }
  const exports = {}
  vm.runInNewContext(code, { exports, require, console, localStorage }, { filename: filePath })
  return { mod: exports, entries }
}

const KEY = "masterfilepro-pending-payment"
const DAY = 24 * 60 * 60 * 1000

test("saves a reference and loads it back with zero attempts", () => {
  const { mod } = loadPendingPayment()
  mod.savePendingPayment("ref-123", 1_000)
  const pending = mod.loadPendingPayment(2_000)
  assert.equal(pending.reference, "ref-123")
  assert.equal(pending.attempts, 0)
  assert.equal(pending.savedAt, 1_000)
})

test("retry attempts are persisted across reloads", () => {
  const { mod, entries } = loadPendingPayment()
  mod.savePendingPayment("ref-123", 1_000)
  mod.recordPendingAttempt(2_000)
  mod.recordPendingAttempt(3_000)
  const stored = JSON.parse(entries.get(KEY))
  assert.equal(stored.attempts, 2)
  assert.equal(mod.loadPendingPayment(4_000).attempts, 2)
})

test("a record older than seven days is dropped and deleted from storage", () => {
  const { mod, entries } = loadPendingPayment()
  mod.savePendingPayment("ref-old", 1_000)
  assert.equal(mod.loadPendingPayment(1_000 + 8 * DAY), null)
  assert.equal(entries.has(KEY), false)
})

test("a malformed record is cleared instead of retried forever", () => {
  const { mod, entries } = loadPendingPayment()
  entries.set(KEY, "{not json")
  assert.equal(mod.loadPendingPayment(2_000), null)
  assert.equal(entries.has(KEY), false)
})

test("the record stops being retried after the attempt cap", () => {
  const { mod, entries } = loadPendingPayment()
  mod.savePendingPayment("ref-123", 1_000)
  for (let i = 0; i < mod.PENDING_PAYMENT_MAX_ATTEMPTS; i += 1) {
    mod.recordPendingAttempt(2_000 + i)
  }
  assert.equal(mod.loadPendingPayment(5_000), null)
  assert.equal(entries.has(KEY), false)
})

test("saving a new reference resets the attempt count and ignores blank input", () => {
  const { mod } = loadPendingPayment()
  mod.savePendingPayment("ref-first", 1_000)
  mod.recordPendingAttempt(2_000)
  mod.savePendingPayment("  ref-second  ", 3_000)
  const pending = mod.loadPendingPayment(4_000)
  assert.equal(pending.reference, "ref-second")
  assert.equal(pending.attempts, 0)

  mod.savePendingPayment("   ", 5_000)
  assert.equal(mod.loadPendingPayment(6_000).reference, "ref-second")
})

test("clearing removes the record", () => {
  const { mod, entries } = loadPendingPayment()
  mod.savePendingPayment("ref-123", 1_000)
  mod.clearPendingPayment()
  assert.equal(entries.has(KEY), false)
  assert.equal(mod.loadPendingPayment(2_000), null)
})
