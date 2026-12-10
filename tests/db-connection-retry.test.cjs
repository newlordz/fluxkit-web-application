const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadDbModule() {
  const file = path.resolve("server/_lib/db.ts")
  const source = fs.readFileSync(file, "utf8")
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const exports = {}
  vm.runInNewContext(
    code,
    {
      exports,
      module: { exports },
      require,
      process,
      Buffer,
      URL,
      URLSearchParams,
      AbortController,
      AbortSignal,
      setTimeout,
      clearTimeout,
      console,
    },
    { filename: file },
  )
  return exports
}

const db = loadDbModule()
const isStaleConnection = db.isStaleConnection

test("a pool connect timeout is retried like a stale connection", () => {
  assert.equal(isStaleConnection(new Error("timeout exceeded when trying to connect")), true)
  assert.equal(isStaleConnection(new Error("Connection terminated due to connection timeout")), true)
})

test("known stale-socket errors still classify as retryable", () => {
  assert.equal(isStaleConnection(new Error("server closed the connection unexpectedly")), true)
  assert.equal(isStaleConnection(new Error("read ECONNRESET")), true)
})

test("credential and data errors are not retried", () => {
  assert.equal(isStaleConnection(new Error("password authentication failed for user \"postgres\"")), false)
  assert.equal(isStaleConnection(new Error("duplicate key value violates unique constraint \"users_email_key\"")), false)
})
