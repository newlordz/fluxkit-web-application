const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadDismissed() {
  const filePath = path.resolve("src/esignDismissed.ts")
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

// Cross-realm arrays fail strict deepEqual on prototype identity.
const list = (value) => Array.from(value)

test("an empty store has no dismissed requests", () => {
  const { mod } = loadDismissed()
  assert.deepEqual(list(mod.getDismissedRequestIds()), [])
})

test("dismissing a request persists it and keeps order", () => {
  const { mod } = loadDismissed()
  mod.dismissSigningRequest("req-1")
  const updated = mod.dismissSigningRequest("req-2")
  assert.deepEqual(list(updated), ["req-1", "req-2"])
  assert.deepEqual(list(mod.getDismissedRequestIds()), ["req-1", "req-2"])
})

test("dismissing the same request twice keeps a single entry", () => {
  const { mod } = loadDismissed()
  mod.dismissSigningRequest("req-1")
  mod.dismissSigningRequest("req-1")
  assert.deepEqual(list(mod.getDismissedRequestIds()), ["req-1"])
})

test("blank ids are ignored", () => {
  const { mod } = loadDismissed()
  mod.dismissSigningRequest("   ")
  assert.deepEqual(list(mod.getDismissedRequestIds()), [])
})

test("malformed stored data is treated as empty and repaired on the next dismissal", () => {
  const { mod, entries } = loadDismissed()
  entries.set("masterfilepro-esign-dismissed", '{"not":"an array"}')
  assert.deepEqual(list(mod.getDismissedRequestIds()), [])
  mod.dismissSigningRequest("req-9")
  assert.deepEqual(list(mod.getDismissedRequestIds()), ["req-9"])
})

test("non-string entries in storage are filtered out", () => {
  const { mod, entries } = loadDismissed()
  entries.set("masterfilepro-esign-dismissed", JSON.stringify(["req-1", 42, "", null, "req-2"]))
  assert.deepEqual(list(mod.getDismissedRequestIds()), ["req-1", "req-2"])
})

test("the dismissed list is capped so storage cannot grow forever", () => {
  const { mod } = loadDismissed()
  for (let i = 0; i < 205; i += 1) mod.dismissSigningRequest(`req-${i}`)
  const ids = list(mod.getDismissedRequestIds())
  assert.equal(ids.length, 200)
  assert.equal(ids[0], "req-5")
  assert.equal(ids[199], "req-204")
})
