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

const AUTH_SERVICE = path.resolve("src/authService.ts")
const SESSION_SERVICE = path.resolve("src/sessionService.ts")
const admin = {
  id: "usr_admin_default",
  name: "Masterfilepro Administrator",
  email: "admin@masterfilepro.com",
  provider: "email",
  role: "admin",
  subscriptionTier: "pro",
  proStatus: "active",
  createdAt: "2026-01-01T00:00:00.000Z",
  lastLoginAt: "2026-01-01T00:00:00.000Z",
}

function adminHarness(response, events = []) {
  const localStorage = new MemoryStorage()
  const sessionStorage = new MemoryStorage()
  let currentUser = { ...admin }
  let accounts = [{ ...admin }]
  const requests = []
  const authStub = {
    SEEDED_ADMIN_ACCOUNT: admin,
    SEEDED_ADMIN_CREDENTIALS: { email: admin.email },
    getCurrentUser: () => currentUser,
    saveCurrentUser: (user) => { currentUser = user },
    getRegisteredAccounts: () => accounts,
    saveRegisteredAccounts: (next) => { accounts = next },
  }
  const sessionStub = {
    authHeaders: (headers = {}) => ({ Authorization: "Bearer test-session", ...headers }),
    serverChangePassword: async (currentPassword, newPassword) => {
      events.push(["password", currentPassword, newPassword])
      return { ok: true, token: "rotated-session" }
    },
  }
  const globals = {
    window: {
      localStorage,
      sessionStorage,
      dispatchEvent() {},
    },
    CustomEvent: class {
      constructor(type, init = {}) { this.type = type; this.detail = init.detail }
    },
    fetch: async (url, options) => {
      requests.push({ url, options, body: JSON.parse(options.body) })
      events.push(["admin"])
      return response
    },
  }
  const service = loadModule(
    "src/adminDbService.ts",
    new Map([[AUTH_SERVICE, authStub], [SESSION_SERVICE, sessionStub]]),
    globals,
  )
  return {
    service,
    requests,
    localStorage,
    config: () => JSON.parse(localStorage.getItem(service.ADMIN_CONFIG_KEY)),
    currentUser: () => currentUser,
    accounts: () => accounts,
  }
}

test("a rejected administrator email change leaves every local cache unchanged", async () => {
  const harness = adminHarness({
    ok: false,
    status: 401,
    json: async () => ({ ok: false, error: "Current password is incorrect." }),
  })
  const before = JSON.stringify({
    currentUser: harness.currentUser(),
    accounts: harness.accounts(),
  })

  await assert.rejects(
    harness.service.updateAdminSettings({
      newEmail: "replacement@example.com",
      currentPassword: "wrong-password",
    }),
    /Server database status 401/,
  )

  assert.equal(harness.localStorage.getItem(harness.service.ADMIN_CONFIG_KEY), null)
  assert.equal(JSON.stringify({
    currentUser: harness.currentUser(),
    accounts: harness.accounts(),
  }), before)
  assert.equal(harness.requests.length, 1)
  assert.equal(harness.requests[0].body.email, "replacement@example.com")
  assert.equal(harness.requests[0].body.currentPassword, "wrong-password")
  assert.equal(
    harness.requests[0].options.headers.Authorization,
    "Bearer test-session",
  )
})

test("an email-only administrator update requires a password before any request", async () => {
  const harness = adminHarness({ ok: true })

  await assert.rejects(
    harness.service.updateAdminSettings({ newEmail: "replacement@example.com" }),
    /current password/,
  )

  assert.equal(harness.requests.length, 0)
  assert.equal(harness.localStorage.getItem(harness.service.ADMIN_CONFIG_KEY), null)
})

test("a combined password and email change authorizes with the rotated credential", async () => {
  const events = []
  const harness = adminHarness({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, message: "Saved" }),
  }, events)

  await harness.service.updateAdminSettings({
    newEmail: "replacement@example.com",
    currentPassword: "old-password-value",
    newPassword: "new-password-value",
  })

  assert.deepEqual(events, [
    ["password", "old-password-value", "new-password-value"],
    ["admin"],
  ])
  assert.equal(harness.requests[0].body.currentPassword, "new-password-value")
  assert.equal(harness.config().email, "replacement@example.com")
  assert.equal(harness.currentUser().email, "replacement@example.com")
  assert.equal(harness.accounts()[0].email, "replacement@example.com")
})

test("legacy sign-in instructions reach the UI without creating a session", async () => {
  const sessionStorage = new MemoryStorage()
  const service = loadModule("src/sessionService.ts", new Map(), {
    window: { sessionStorage, localStorage: new MemoryStorage() },
    fetch: async () => ({
      ok: false,
      status: 403,
      json: async () => ({
        ok: false,
        code: "password_reset_required",
        error: "This account needs a password reset before it can sign in.",
      }),
    }),
  })

  await assert.rejects(
    service.serverSignIn("legacy@example.com", "old-password"),
    /needs a password reset/,
  )
  assert.equal(sessionStorage.getItem("masterfilepro-session-token"), null)
})
