const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

class MemoryStorage {
  constructor() { this.values = new Map() }
  get length() { return this.values.size }
  key(index) { return Array.from(this.values.keys())[index] ?? null }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null }
  setItem(key, value) { this.values.set(key, String(value)) }
  removeItem(key) { this.values.delete(key) }
}

function loadModule(relativePath, stubs = new Map(), globals = {}) {
  const fullPath = path.resolve(relativePath)
  function load(file) {
    if (stubs.has(file)) return { __esModule: true, ...stubs.get(file) }
    const source = fs.readFileSync(file, "utf8")
    const code = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText
    const exports = {}
    vm.runInNewContext(code, {
      exports,
      module: { exports },
      require: (id) => {
        if (!id.startsWith(".")) return require(id)
        const resolved = path.resolve(path.dirname(file), id)
        for (const ext of ["", ".ts"]) {
          if (stubs.has(resolved + ext)) return { __esModule: true, ...stubs.get(resolved + ext) }
          if (fs.existsSync(resolved + ext)) return load(resolved + ext)
        }
        return require(resolved)
      },
      process,
      Buffer,
      URL,
      URLSearchParams,
      AbortController,
      AbortSignal,
      setTimeout,
      clearTimeout,
      console,
      ...globals,
    }, { filename: file })
    return exports.default || exports
  }
  return load(fullPath)
}

function browserGlobals() {
  const sessionStorage = new MemoryStorage()
  const localStorage = new MemoryStorage()
  class CustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail }
  }
  return {
    sessionStorage,
    localStorage,
    globals: {
      window: { sessionStorage, localStorage, dispatchEvent() {} },
      CustomEvent,
      fetch: async () => ({ ok: true }),
    },
  }
}

const SESSION_SERVICE = path.resolve("src/sessionService.ts")
const SECURITY_STORAGE = path.resolve("src/securityStorage.ts")
const DOCUMENT_DB = path.resolve("src/documentDb.ts")

function sessionStub() {
  return {
    authHeaders: (headers = {}) => headers,
    getSessionToken: () => "test-session",
  }
}

test("visitor caches are isolated by user ID and ignore the legacy unscoped key", () => {
  const { sessionStorage, globals } = browserGlobals()
  const service = loadModule("src/visitorService.ts", new Map([[SESSION_SERVICE, sessionStub()]]), globals)
  const alice = [{ id: "VP-A", fullName: "Alice" }]
  const bob = [{ id: "VP-B", fullName: "Bob" }]
  sessionStorage.setItem("masterfilepro_visitor_log", JSON.stringify([{ id: "VP-OLD" }]))

  service.writeVisitorLogCache("user-a", alice)
  service.writeVisitorLogCache("user-b", bob)

  assert.equal(JSON.stringify(service.readVisitorLogCache("user-a")), JSON.stringify(alice))
  assert.equal(JSON.stringify(service.readVisitorLogCache("user-b")), JSON.stringify(bob))
  assert.equal(service.readVisitorLogCache("user-c"), null)
  assert.equal(service.readVisitorLogCache(""), null)

  service.clearVisitorLogCache()
  assert.equal(sessionStorage.length, 0)
})

test("signing out or switching accounts clears cached visitor records", () => {
  const { sessionStorage, globals } = browserGlobals()
  const stubs = new Map([
    [SESSION_SERVICE, sessionStub()],
    [SECURITY_STORAGE, {
      clearLegacyAuthStorage() {},
      clearLegacyProviderSecrets() {},
    }],
  ])
  const visitorService = loadModule("src/visitorService.ts", stubs, globals)
  let documentResets = 0
  stubs.set(DOCUMENT_DB, {
    clearDocumentSessionCache() { documentResets += 1 },
  })
  const auth = loadModule("src/authService.ts", stubs, globals)
  const account = (id, email) => ({
    id,
    email,
    name: id,
    provider: "email",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "none",
    createdAt: "2026-01-01T00:00:00.000Z",
    lastLoginAt: "2026-01-01T00:00:00.000Z",
  })

  auth.saveCurrentUser(account("user-a", "alice@example.com"))
  visitorService.writeVisitorLogCache("user-a", [{ id: "VP-A", fullName: "Alice" }])
  assert.equal(sessionStorage.length, 2)
  assert.equal(documentResets, 1)

  auth.saveCurrentUser(account("user-b", "bob@example.com"))
  assert.equal(visitorService.readVisitorLogCache("user-a"), null)
  assert.equal(documentResets, 2)

  visitorService.writeVisitorLogCache("user-b", [{ id: "VP-B", fullName: "Bob" }])
  auth.clearCurrentUser()
  assert.equal(visitorService.readVisitorLogCache("user-b"), null)
  assert.equal(documentResets, 3)
})
