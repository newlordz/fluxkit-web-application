const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

/**
 * Loads the real src modules with in-memory storage so the Pro gate can be
 * exercised the way a browser would: a forged `masterfilepro-current-user`
 * record must not unlock a Pro tool on its own.
 */
function createHarness(options = {}) {
  const store = new Map(Object.entries(options.localStorageInitial || {}))
  const sessionStore = new Map(Object.entries(options.sessionStorageInitial || {}))
  const makeStorage = (map) => ({
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
    get length() {
      return map.size
    },
    key: (i) => Array.from(map.keys())[i] || null,
  })
  const localStorage = makeStorage(store)
  const sessionStorage = makeStorage(sessionStore)

  const listeners = new Map()
  const windowObj = {
    localStorage,
    sessionStorage,
    location: { hash: "#overview" },
    addEventListener: (event, fn) => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(fn)
    },
    removeEventListener: (event, fn) => {
      if (listeners.has(event)) listeners.get(event).delete(fn)
    },
    dispatchEvent: (event) => {
      for (const fn of listeners.get(event.type) || []) {
        try {
          fn(event)
        } catch {}
      }
      return true
    },
  }

  const cache = new Map()
  function load(name) {
    const full = path.resolve("src", name)
    if (cache.has(full)) return cache.get(full)
    const filename = fs.existsSync(full)
      ? full
      : fs.existsSync(full + ".tsx")
        ? full + ".tsx"
        : full + ".ts"
    const exports = {}
    cache.set(full, exports)
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText
    vm.runInNewContext(
      code,
      {
        exports,
        require: (id) => {
          if (id === "./services") return { apiBaseUrl: undefined, download: () => {} }
          return id.startsWith(".")
            ? load(
                path.relative(
                  path.resolve("src"),
                  path.resolve(path.dirname(full), id),
                ),
              )
            : require(id)
        },
        window: windowObj,
        localStorage,
        sessionStorage,
        location: windowObj.location,
        crypto: globalThis.crypto,
        CustomEvent: class CustomEvent {
          constructor(type, init) {
            this.type = type
            this.detail = init?.detail
          }
        },
        Event: class Event {
          constructor(type) {
            this.type = type
          }
        },
        setTimeout,
        clearTimeout,
        fetch: options.fetch || (async () => ({ ok: false, status: 503, json: async () => ({}) })),
        AbortSignal,
        DOMException,
      },
      { filename },
    )
    return exports
  }

  return { load, store, sessionStore }
}

const PRO_USER = {
  id: "usr_forged",
  email: "visitor@example.com",
  name: "Visitor",
  role: "user",
  subscriptionTier: "pro",
  proStatus: "active",
  unlockedTools: [],
}

test("a Pro claim cached in storage does not unlock a Pro tool before the server confirms the session", () => {
  const harness = createHarness({
    localStorageInitial: {
      "masterfilepro-tool-tiers": JSON.stringify({ "audio-text": "pro" }),
    },
    sessionStorageInitial: {
      "masterfilepro-current-user": JSON.stringify(PRO_USER),
    },
  })
  const admin = harness.load("adminService")

  // The raw claim still reads as entitled, which documents the old surface.
  assert.equal(admin.canUserAccessTool("audio-text", PRO_USER), true)
  // But the interface gate refuses it; no token was ever verified.
  assert.equal(admin.canUseToolNow("audio-text", PRO_USER), false)
})

test("standard tools stay open for visitors and forged admins alike", () => {
  const harness = createHarness({
    localStorageInitial: {
      "masterfilepro-tool-tiers": JSON.stringify({ "audio-text": "pro" }),
    },
  })
  const admin = harness.load("adminService")
  assert.equal(admin.canUseToolNow("merge-pdf", null), true)
  assert.equal(
    admin.canUseToolNow("merge-pdf", { ...PRO_USER, role: "admin" }),
    true,
  )
})

test("a server-confirmed session unlocks Pro tools for that user only", async () => {
  const harness = createHarness({
    localStorageInitial: {
      "masterfilepro-tool-tiers": JSON.stringify({ "audio-text": "pro" }),
    },
    fetch: async (url) =>
      url === "/api/auth/session"
        ? { ok: true, status: 200, json: async () => ({ ok: true, user: PRO_USER }) }
        : { ok: false, status: 404, json: async () => ({}) },
  })
  const session = harness.load("sessionService")
  const admin = harness.load("adminService")

  session.setSessionToken("verified-token")
  const check = await session.verifySession()
  assert.equal(check.state, "valid")

  assert.equal(session.isSessionVerified(PRO_USER), true)
  assert.equal(session.isSessionVerified({ ...PRO_USER, id: "usr_other" }), false)
  // Editing the verified tier afterwards stops matching the fingerprint.
  assert.equal(session.isSessionVerified({ ...PRO_USER, subscriptionTier: "standard" }), false)
  assert.equal(admin.canUseToolNow("audio-text", PRO_USER), true)
  assert.equal(
    admin.canUseToolNow("audio-text", { ...PRO_USER, id: "usr_other" }),
    false,
  )
})

test("a rejected session clears the verification marker again", async () => {
  const harness = createHarness({
    localStorageInitial: {
      "masterfilepro-tool-tiers": JSON.stringify({ "audio-text": "pro" }),
    },
    fetch: async (url) =>
      url === "/api/auth/session"
        ? { ok: false, status: 401, json: async () => ({ ok: false }) }
        : { ok: false, status: 404, json: async () => ({}) },
  })
  const session = harness.load("sessionService")
  const admin = harness.load("adminService")

  session.setSessionToken("stale-token")
  assert.equal(await session.verifySession().then((c) => c.state), "expired")
  assert.equal(session.isSessionVerified(PRO_USER), false)
  assert.equal(admin.canUseToolNow("audio-text", PRO_USER), false)
})

test("tool tiers already loaded from the server win over devtools edits", () => {
  const harness = createHarness()
  const admin = harness.load("adminService")

  admin.saveAllToolTiers({ "audio-text": "pro" })
  harness.store.set("masterfilepro-tool-tiers", JSON.stringify({}))
  assert.equal(admin.getToolTier("audio-text"), "pro")
})
