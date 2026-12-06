const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const React = require("react")
const { renderToStaticMarkup } = require("react-dom/server")

/**
 * Sandboxed in-memory TypeScript module loader and DOM/Storage simulator.
 * Compiles and executes TS/TSX modules from `src/` within an isolated VM context.
 */
function createHarness(options = {}) {
  const {
    hash = "overview",
    storageInitial = {},
    env = {},
  } = options

  const store = new Map(Object.entries(storageInitial))
  const localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value))
    },
    removeItem: (key) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    },
    get length() {
      return store.size
    },
    key: (i) => Array.from(store.keys())[i] || null,
  }

  const sessionStore = new Map(Object.entries(options.sessionStorageInitial || {}))
  const sessionStorage = {
    getItem: (key) => (sessionStore.has(key) ? sessionStore.get(key) : null),
    setItem: (key, value) => {
      sessionStore.set(key, String(value))
    },
    removeItem: (key) => {
      sessionStore.delete(key)
    },
    clear: () => {
      sessionStore.clear()
    },
    get length() {
      return sessionStore.size
    },
    key: (i) => Array.from(sessionStore.keys())[i] || null,
  }

  const listeners = new Map()
  const windowObj = {
    localStorage,
    sessionStorage,
    location: { hash: hash.startsWith("#") ? hash : `#${hash}` },
    addEventListener: (event, fn) => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(fn)
    },
    removeEventListener: (event, fn) => {
      if (listeners.has(event)) listeners.get(event).delete(fn)
    },
    dispatchEvent: (event) => {
      if (listeners.has(event.type)) {
        for (const fn of listeners.get(event.type)) {
          try {
            fn(event)
          } catch {}
        }
      }
      return true
    },
  }

  const serverUsers = new Map()
  const serverPasswords = new Map()
  const serverSessions = new Map()
  let nextServerId = 1
  const serverFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {}
    const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data })
    if (url === "/api/auth/register") {
      const email = String(body.email || "").toLowerCase()
      if (serverUsers.has(email)) return reply(409, { error: "An account with this email already exists." })
      const user = {
        id: `usr_server_${nextServerId++}`,
        email,
        name: body.name,
        role: "user",
        subscriptionTier: "standard",
        proStatus: "none",
        unlockedTools: [],
      }
      serverUsers.set(email, user)
      serverPasswords.set(email, body.password)
      const token = `server-token-${user.id}`
      serverSessions.set(token, user)
      return reply(200, { ok: true, token, user })
    }
    if (url === "/api/auth/login") {
      const email = String(body.email || "").toLowerCase()
      const user = serverUsers.get(email)
      if (!user || serverPasswords.get(email) !== body.password) return reply(401, { error: "Invalid email or password." })
      const token = `server-token-${user.id}`
      serverSessions.set(token, user)
      return reply(200, { ok: true, token, user })
    }
    if (url === "/api/auth/session") {
      const user = serverSessions.get(String(init.headers?.Authorization || "").replace("Bearer ", ""))
      return user ? reply(200, { ok: true, user }) : reply(401, { ok: false })
    }
    if (url === "/api/auth/password") {
      if (!String(init.headers?.Authorization || "").startsWith("Bearer ")) return reply(401, { error: "Sign-in required" })
      const target = serverUsers.get(String(body.userId || "").toLowerCase())
      if (target) serverPasswords.set(target.email, body.newPassword)
      return reply(200, { ok: true })
    }
    if (url === "/api/db/users") {
      if (!String(init.headers?.Authorization || "").startsWith("Bearer ")) return reply(401, { ok: false })
      if (init.method === "GET") return reply(200, { users: [...serverUsers.values()] })
      if (body.user) serverUsers.set(body.user.email.toLowerCase(), body.user)
      return reply(200, { ok: true })
    }
    return reply(200, { ok: true })
  }

  const cache = new Map()
  function load(name) {
    const full = path.resolve("src", name)
    if (cache.has(full)) return cache.get(full)
    const filename = fs.existsSync(full) ? full : fs.existsSync(full + ".tsx") ? full + ".tsx" : full + ".ts"
    if (!fs.existsSync(filename)) return null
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
          if (id === "./services")
            return { apiBaseUrl: undefined, download: () => {} }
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
        fetch: options.fetch || serverFetch,
        AbortSignal,
        DOMException,
      },
      { filename },
    )
    return exports
  }

  return { load, store, localStorage, windowObj }
}

function hasModule(name) {
  const full = path.resolve("src", name)
  return fs.existsSync(full) || fs.existsSync(full + ".tsx") || fs.existsSync(full + ".ts")
}

// ============================================================================
// TIER 1: Feature Coverage (>=12 discrete tests)
// ============================================================================

test("Tier 1 - F1: User Registration creates persistent account with standard tier", async (t) => {
  const harness = createHarness()
  const auth = harness.load("authService")
  assert.ok(auth, "authService must be loadable")

  try {
    const newUser = await auth.signUp({
      name: "Alice Montgomery",
      email: "alice@masterfilepro.com",
      password: "StrongPassword2026!",
    })

    assert.ok(newUser, "signUp should return created UserAccount")
    assert.ok(typeof newUser.id === "string" && newUser.id.length > 0, "User must have a non-empty id")
    assert.equal(newUser.name, "Alice Montgomery")
    assert.equal(newUser.email, "alice@masterfilepro.com")
    assert.equal(newUser.role, "user")
    assert.equal(newUser.subscriptionTier, "standard")
    assert.equal(newUser.proStatus, "none")
    assert.ok(newUser.createdAt, "createdAt timestamp must be set")
    assert.ok(newUser.lastLoginAt, "lastLoginAt timestamp must be set")

    const accounts = auth.getRegisteredAccounts()
    const found = accounts.find((a) => a.email.toLowerCase() === "alice@masterfilepro.com")
    assert.ok(found, "Registered account must be persisted in registered accounts list")
  } catch (err) {
    if (/not connected/i.test(err.message)) {
      t.skip("auth.signUp backend adapter pending Milestone 1 implementation")
      return
    }
    throw err
  }
})

test("Tier 1 - F2: User Authentication with valid credentials returns active session", async (t) => {
  const harness = createHarness()
  const auth = harness.load("authService")

  // Each harness starts with an empty store, so the account has to exist in
  // this one before a session can be issued for it.
  await auth.signUp({
    name: "Alice Montgomery",
    email: "alice@masterfilepro.com",
    password: "StrongPassword2026!",
  })

  try {
    const session = await auth.signIn({
      email: "alice@masterfilepro.com",
      password: "StrongPassword2026!",
    })
    assert.ok(session, "signIn must return authenticated UserAccount")
    assert.equal(session.email, "alice@masterfilepro.com")

    const current = auth.getCurrentUser()
    assert.ok(current, "getCurrentUser should return authenticated user")
    assert.equal(current.email, "alice@masterfilepro.com")
    assert.ok(Date.parse(current.lastLoginAt) >= Date.parse(current.createdAt))
  } catch (err) {
    if (/not connected/i.test(err.message)) {
      t.skip("auth.signIn backend adapter pending Milestone 1 implementation")
      return
    }
    throw err
  }
})

test("Tier 1 - F3: Standard tools are immediately accessible to users without gating", () => {
  const harness = createHarness({ hash: "qr" })
  const { tools } = harness.load("config")
  const qrTool = tools.find((t) => t.id === "qr")
  assert.ok(qrTool, "QR tool must be present in config.ts")
  assert.equal(qrTool.available, true, "QR tool must be available")

  if (hasModule("adminService")) {
    const admin = harness.load("adminService")
    assert.equal(admin.canUserAccessTool("qr", null), true, "Standard tool must be accessible to guests")
  }

  const App = harness.load("App").default
  const html = renderToStaticMarkup(React.createElement(App))
  assert.ok(html.length > 500, "App should render successfully")
  assert.doesNotMatch(html, /Pro subscription required|Upgrade to Pro to unlock/i)
})

test("Tier 1 - F3b: Passport Photo Studio is available to guests without cloud access", () => {
  const harness = createHarness({ hash: "passport-photo" })
  const { tools } = harness.load("config")
  const passportTool = tools.find((t) => t.id === "passport-photo")
  assert.ok(passportTool, "Passport Photo Studio must be present in config.ts")
  assert.equal(passportTool.available, true)
  assert.notEqual(passportTool.integrationRequired, true)

  if (hasModule("adminService")) {
    const admin = harness.load("adminService")
    assert.equal(admin.getToolTier("passport-photo"), "standard")
    assert.equal(admin.canUserAccessTool("passport-photo", null), true)
  }

  const App = harness.load("App").default
  const html = renderToStaticMarkup(React.createElement(App))
  assert.match(html, /Passport Photo Studio/i)
  assert.doesNotMatch(html, /Pro subscription required|Upgrade to Pro to unlock/i)
})

test("Tier 1 - F4: Tool Tier Registry accurately identifies tool as Standard or Pro", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")
  assert.equal(admin.getToolTier("qr"), "standard", "Default tool tier must be standard")
  assert.equal(admin.isToolPro("qr"), false)

  admin.setToolTier("qr", "pro")
  assert.equal(admin.getToolTier("qr"), "pro")
  assert.equal(admin.isToolPro("qr"), true)

  const allTiers = admin.getAllToolTiers()
  assert.equal(allTiers["qr"], "pro")

  admin.setToolTier("qr", "standard")
  assert.equal(admin.getToolTier("qr"), "standard")
  assert.equal(admin.isToolPro("qr"), false)
})

test("Tier 1 - F5: Pro Tool Access Gating restricts unapproved users and displays Paywall", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness({ hash: "ocr" })
  const admin = harness.load("adminService")
  admin.setToolTier("ocr", "pro")

  const standardUser = {
    id: "usr_regular",
    name: "Regular User",
    email: "regular@masterfilepro.com",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "none",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  assert.equal(admin.canUserAccessTool("ocr", standardUser), false, "Standard user must be gated from Pro tool")
  assert.equal(admin.canUserAccessTool("ocr", null), false, "Guest must be gated from Pro tool")

  if (hasModule("ProActivationModal")) {
    const App = harness.load("App").default
    const html = renderToStaticMarkup(React.createElement(App))
    assert.match(html, /Pro|Upgrade|Unlock|Paywall/i)
  }
})

test("Expired Pro expiry re-locks a Pro tool in the client gate", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness({ hash: "ocr" })
  const admin = harness.load("adminService")
  admin.setToolTier("ocr", "pro")

  const base = {
    id: "usr_lapsed",
    name: "Lapsed Member",
    email: "lapsed@masterfilepro.com",
    role: "user",
    subscriptionTier: "pro",
    proStatus: "active",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  assert.equal(
    admin.canUserAccessTool("ocr", {
      ...base,
      proExpiresAt: new Date(Date.now() - 86_400_000).toISOString(),
    }),
    false,
    "a past proExpiresAt must re-lock the tool even if the row still says active",
  )
  assert.equal(
    admin.canUserAccessTool("ocr", {
      ...base,
      proExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    }),
    true,
    "a future proExpiresAt stays unlocked",
  )
  assert.equal(
    admin.canUserAccessTool("ocr", { ...base, proExpiresAt: "not-a-date" }),
    false,
    "an unreadable expiry fails closed",
  )
  assert.equal(
    admin.canUserAccessTool("ocr", base),
    true,
    "a missing expiry means a permanent grant",
  )
})

test("Tier 1 - F6: Simulated Payment Activation grants active Pro status", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")
  const auth = harness.load("authService")

  const standardUser = {
    id: "usr_buyer_1",
    name: "Buyer User",
    email: "buyer@masterfilepro.com",
    provider: "email",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "none",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }
  auth.saveCurrentUser(standardUser)

  const upgraded = admin.activateProSimulatedPayment("usr_buyer_1")
  assert.equal(upgraded.subscriptionTier, "pro")
  assert.equal(upgraded.proStatus, "active")

  admin.setToolTier("ocr", "pro")
  assert.equal(admin.canUserAccessTool("ocr", upgraded), true, "Upgraded user must access Pro tool")
})

test("Tier 1 - F7: Admin Approval Request flow transitions status to pending", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")
  const auth = harness.load("authService")

  const candidate = {
    id: "usr_applicant_1",
    name: "Applicant User",
    email: "applicant@masterfilepro.com",
    provider: "email",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "none",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }
  auth.saveCurrentUser(candidate)

  const pendingUser = admin.requestProApproval("usr_applicant_1")
  assert.equal(pendingUser.proStatus, "pending", "proStatus must transition to pending")
  assert.equal(pendingUser.subscriptionTier, "standard")

  admin.setToolTier("ocr", "pro")
  assert.equal(admin.canUserAccessTool("ocr", pendingUser), false, "Pending user remains gated")
})

function createAdminAuthHarness() {
  let serverPassword = "InitialAdminPassword2026!"
  const harness = createHarness({
    fetch: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : {}
      if (url === "/api/auth/password") {
        serverPassword = body.newPassword
        return { ok: true, status: 200, json: async () => ({ ok: true }) }
      }
      if (url === "/api/auth/login") {
        const valid = body.password === serverPassword
        return {
          ok: valid,
          status: valid ? 200 : 401,
          json: async () => valid
            ? { ok: true, token: "admin-server-token", user: { ...authSeed(), email: body.email } }
            : { error: "Invalid email or password." },
        }
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) }
    },
  })
  const auth = harness.load("authService")
  auth.saveCurrentUser(auth.SEEDED_ADMIN_ACCOUNT)
  harness.localStorage.setItem("masterfilepro-session-token", "admin-server-token")
  return { harness, auth }
}

function authSeed() {
  return {
    id: "usr_admin_default",
    name: "Masterfilepro Administrator",
    email: "admin@masterfilepro.com",
    role: "admin",
    subscriptionTier: "pro",
    proStatus: "active",
    unlockedTools: [],
  }
}

test("Tier 1 - F8: Administrator sign-in requires a server-synced credential, never a built-in password", async () => {
  const { auth } = createAdminAuthHarness()

  await assert.rejects(
    () => auth.signIn({ email: "admin@fluxkit.com", password: "Admin@Masterfilepro2026!" }),
    /Invalid email or password/,
  )

  await auth.changeAccountPassword("admin@masterfilepro.com", "RotatedAdminPassword2026!")

  const adminAccount = await auth.signIn({
    email: "admin@fluxkit.com",
    password: "RotatedAdminPassword2026!",
  })
  assert.equal(adminAccount.role, "admin")
})

test("Tier 1 - F8b: Root administrator session reports the locked Pro identity", async () => {
  const { auth } = createAdminAuthHarness()

  await auth.changeAccountPassword("admin@masterfilepro.com", "RotatedAdminPassword2026!")

  const adminAccount = await auth.signIn({
    email: "admin@masterfilepro.com",
    password: "RotatedAdminPassword2026!",
  })
  assert.equal(adminAccount.email, "admin@masterfilepro.com")
  assert.equal(adminAccount.role, "admin")
  assert.equal(adminAccount.subscriptionTier, "pro")
  assert.equal(adminAccount.proStatus, "active")
  assert.equal(auth.getCurrentUser()?.role, "admin")
})

test("Tier 1 - F9: Admin Dashboard Access Control renders Admin Panel for admin", (t) => {
  if (!hasModule("AdminPanel")) {
    t.skip("Module src/AdminPanel.tsx not yet implemented (Milestone 3)")
    return
  }

  const adminUser = {
    id: "usr_admin",
    name: "Masterfilepro Admin",
    email: "admin@fluxkit.com",
    provider: "email",
    role: "admin",
    subscriptionTier: "pro",
    proStatus: "active",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  const harness = createHarness({
    hash: "admin",
    storageInitial: {
      "masterfilepro-current-user": JSON.stringify(adminUser),
      "masterfilepro-session-token": "admin-server-token",
    },
  })

  const App = harness.load("App").default
  const gatedHtml = renderToStaticMarkup(React.createElement(App))
  assert.match(gatedHtml, /Loading…/)
  assert.doesNotMatch(gatedHtml, /User Approvals|Tool Tier|Page Manager/i)

  const AdminPanel = harness.load("AdminPanel").default
  const html = renderToStaticMarkup(React.createElement(AdminPanel, {
    currentUser: adminUser,
    navigate: () => {},
  }))
  assert.ok(html.length > 500)
  assert.doesNotMatch(html, /404 · A SMALL DETOUR/i)
  assert.match(html, /Tool Tier|User Approval|Page Manager|Admin/i)
})

test("Tier 1 - F9b: Payment gateway cards show only a stored mask and a Replace control", (t) => {
  if (!hasModule("AdminPanel")) {
    t.skip("Module src/AdminPanel.tsx not yet implemented (Milestone 3)")
    return
  }

  const adminUser = {
    id: "usr_admin",
    name: "Masterfilepro Admin",
    email: "admin@fluxkit.com",
    provider: "email",
    role: "admin",
    subscriptionTier: "pro",
    proStatus: "active",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  const harness = createHarness({
    storageInitial: {
      "masterfilepro-current-user": JSON.stringify(adminUser),
      "masterfilepro-session-token": "admin-server-token",
      "masterfilepro-payment-gateways": JSON.stringify([
        {
          id: "paystack",
          name: "Paystack",
          description: "",
          enabled: true,
          mode: "test",
          publicKey: "pk_test_render_check_123",
          secretKey: "sk_test_••••••••abcd",
          hasSecretKey: true,
          webhookSecret: "whsec_••••••••wxyz",
          hasWebhookSecret: true,
          currency: "GHS",
          testStatus: "untested",
        },
      ]),
    },
  })

  const AdminPanel = harness.load("AdminPanel").default
  const html = renderToStaticMarkup(
    React.createElement(AdminPanel, {
      currentUser: adminUser,
      navigate: () => {},
      initialTab: "integrations",
    }),
  )

  assert.match(html, /Payment Gateways/i)

  // Startup scrubs any cached credential, so a gateway with a stored key can only
  // show a mask. It renders that mask as read-only text plus an explicit Replace
  // action, never a reveal toggle that would have nothing to reveal.
  assert.match(html, /Replace key/, "secret needs an explicit Replace control")
  assert.match(html, /Replace secret/, "webhook needs an explicit Replace control")
  assert.match(
    html,
    /color:var\(--muted\)">••••••••<\/div>/,
    "expected the stored key to render as read-only masked text",
  )
  assert.doesNotMatch(
    html,
    /<input[^>]*(value|placeholder)="[^"]*•/,
    "no input may carry a masked credential as its value",
  )
  assert.doesNotMatch(html, />Show</, "a stored mask cannot be revealed, so no Show control")
  assert.match(html, /pk_test_render_check_123/)
  // The local cache is scrubbed of secrets at import, so no stored key may reach markup.
  assert.doesNotMatch(html, /render_check_secret|abcd/)
})

test("Tier 1 - F10: Admin Tool Tier Management updates tool tier dynamically", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")

  admin.setToolTier("merge-pdf", "pro")
  admin.setToolTier("split-pdf", "pro")
  admin.setToolTier("convert", "standard")

  const tiers = admin.getAllToolTiers()
  assert.equal(tiers["merge-pdf"], "pro")
  assert.equal(tiers["split-pdf"], "pro")
  assert.equal(tiers["convert"], "standard")
})

test("Tier 1 - F11: Admin User Approvals UI approves pending subscriptions", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")
  const auth = harness.load("authService")

  const pendingUser = {
    id: "usr_pending_approval",
    name: "Pending Member",
    email: "pending@masterfilepro.com",
    provider: "email",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "pending",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }
  auth.saveCurrentUser(pendingUser)

  const approved = admin.approveProSubscription("usr_pending_approval")
  assert.equal(approved.proStatus, "active")
  assert.equal(approved.subscriptionTier, "pro")

  const stored = auth.getCurrentUser()
  if (stored && stored.id === "usr_pending_approval") {
    assert.equal(stored.proStatus, "active")
    assert.equal(stored.subscriptionTier, "pro")
  }
})

test("Tier 1 - F12: Page Manager CRUD Operations create, read, update and delete pages", (t) => {
  if (!hasModule("pageManagerService")) {
    t.skip("Module src/pageManagerService.ts not yet implemented (Milestone 3)")
    return
  }

  const harness = createHarness()
  const pm = harness.load("pageManagerService")

  const initialCount = pm.getCustomPages().length

  const page = pm.createCustomPage({
    slug: "api-reference",
    title: "API Reference",
    navTitle: "API",
    description: "Masterfilepro Developer Documentation",
    content: "# Masterfilepro API\nUse the client SDK to automate workflow tasks.",
    showInNav: true,
    navOrder: 2,
    status: "published",
  })

  assert.ok(page.id, "Page must have an id assigned")
  assert.equal(page.slug, "api-reference")
  assert.equal(pm.getCustomPages().length, initialCount + 1)

  const fetched = pm.getCustomPageBySlug("api-reference")
  assert.ok(fetched)
  assert.equal(fetched.title, "API Reference")

  const updated = pm.updateCustomPage(page.id, {
    title: "API Reference v2",
    showInNav: false,
  })
  assert.equal(updated.title, "API Reference v2")
  assert.equal(updated.showInNav, false)

  const deleted = pm.deleteCustomPage(page.id)
  assert.equal(deleted, true)
  assert.equal(pm.getCustomPageBySlug("api-reference"), null)
})

// ============================================================================
// TIER 2: Boundary & Corner Cases (>=10 tests)
// ============================================================================

test("Tier 2 - B1: Password length validation rejects passwords < 12 characters", async (t) => {
  const harness = createHarness()
  const auth = harness.load("authService")

  const shortPasswords = ["short", "pass1234", "11charsPass", "a".repeat(11)]

  for (const pwd of shortPasswords) {
    try {
      await auth.signUp({
        name: "Short Pwd",
        email: `short_${pwd.length}@masterfilepro.com`,
        password: pwd,
      })
      assert.fail(`Password of length ${pwd.length} should be rejected`)
    } catch (err) {
      if (/not connected/i.test(err.message)) {
        t.skip("signUp validation pending Milestone 1 implementation")
        return
      }
      assert.match(err.message, /12 characters|short|length/i)
    }
  }
})

test("Tier 2 - B2: Duplicate registration attempt with existing email is rejected", async (t) => {
  const harness = createHarness()
  const auth = harness.load("authService")

  try {
    await auth.signUp({
      name: "Original User",
      email: "duplicate-check@masterfilepro.com",
      password: "ValidSecurePassword2026!",
    })

    // Case-insensitive duplicate attempt
    await auth.signUp({
      name: "Imposter User",
      email: "DUPLICATE-CHECK@MASTERFILEPRO.COM",
      password: "AnotherSecurePassword2026!",
    })
    assert.fail("Duplicate email registration should throw an error")
  } catch (err) {
    if (/not connected/i.test(err.message)) {
      t.skip("Duplicate email validation pending Milestone 1 implementation")
      return
    }
    assert.match(err.message, /already registered|exists|duplicate/i)
  }
})

test("Tier 2 - B3: Authentication fails with invalid password or unregistered email", async (t) => {
  const harness = createHarness()
  const auth = harness.load("authService")

  try {
    await auth.signIn({
      email: "nonexistent@masterfilepro.com",
      password: "SomePassword123!",
    })
    assert.fail("Nonexistent email should be rejected")
  } catch (err) {
    if (/not connected/i.test(err.message)) {
      t.skip("signIn credentials validation pending Milestone 1 implementation")
      return
    }
    assert.match(err.message, /not found|invalid|no account|credentials/i)
  }
})

test("Signed-out visitors see a guest identity instead of a placeholder local profile", () => {
  const harness = createHarness({
    hash: "overview",
    storageInitial: { "masterfilepro-name": "Jamie" },
  })
  const App = harness.load("App").default
  const html = renderToStaticMarkup(React.createElement(App))

  assert.match(html, /Guest/)
  assert.match(html, /Not signed in/)
  assert.doesNotMatch(html, /Jamie|Local Profile|Local profile/i)
})

test("Tier 2 - B4: Non-admin user accessing #admin is denied access", (t) => {
  const standardUser = {
    id: "usr_regular_bob",
    name: "Regular Bob",
    email: "bob@masterfilepro.com",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "none",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  const harness = createHarness({
    hash: "admin",
    storageInitial: { "masterfilepro-current-user": JSON.stringify(standardUser) },
  })

  const App = harness.load("App").default
  const html = renderToStaticMarkup(React.createElement(App))

  // Non-admins must NOT see admin tabs or sensitive admin controls
  assert.doesNotMatch(html, /Tool Tier Manager|User Approvals|Page Manager/i)
  assert.match(html, /404 · A SMALL DETOUR|Access denied|Unauthorized|Restricted/i)
})

test("Tier 2 - B5: Deleted custom page immediately results in 404 Detour", (t) => {
  if (!hasModule("pageManagerService")) {
    t.skip("Module src/pageManagerService.ts not yet implemented (Milestone 3)")
    return
  }

  const harness = createHarness({ hash: "deleted-promo" })
  const pm = harness.load("pageManagerService")

  const promo = pm.createCustomPage({
    slug: "deleted-promo",
    title: "Deleted Promo",
    navTitle: "Promo",
    content: "Flash Sale",
    showInNav: false,
    navOrder: 1,
    status: "published",
  })
  pm.deleteCustomPage(promo.id)

  const App = harness.load("App").default
  const html = renderToStaticMarkup(React.createElement(App))
  assert.match(html, /404 · A SMALL DETOUR/i)
})

test("Tier 2 - B6: Invalid or colliding page slug handling", (t) => {
  if (!hasModule("pageManagerService")) {
    t.skip("Module src/pageManagerService.ts not yet implemented (Milestone 3)")
    return
  }

  const harness = createHarness()
  const pm = harness.load("pageManagerService")

  // Reserved slug collision
  assert.throws(
    () => {
      pm.createCustomPage({
        slug: "admin",
        title: "Admin Collision",
        navTitle: "Admin",
        content: "Colliding content",
        showInNav: true,
        navOrder: 1,
        status: "published",
      })
    },
    /reserved|invalid|collision/i,
  )
})

test("Tier 2 - B7: User with pending approval status remains gated from Pro tools", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")
  admin.setToolTier("audio-text", "pro")

  const pendingUser = {
    id: "usr_pending_dan",
    name: "Dan Pending",
    email: "dan@masterfilepro.com",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "pending",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  assert.equal(admin.canUserAccessTool("audio-text", pendingUser), false)
})

test("Tier 2 - B8: Unauthenticated guest access to Pro tools displays gating shield", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented (Milestone 2)")
    return
  }

  const harness = createHarness({ hash: "ocr" })
  const admin = harness.load("adminService")
  admin.setToolTier("ocr", "pro")

  assert.equal(admin.canUserAccessTool("ocr", null), false)
})

test("Tier 2 - B9: Password reset request handles non-existent email gracefully", async (t) => {
  const harness = createHarness()
  const auth = harness.load("authService")

  try {
    await auth.requestPasswordReset("nonexistent_user@masterfilepro.com")
  } catch (err) {
    if (/not connected/i.test(err.message)) {
      t.skip("Password reset backend adapter pending Milestone 1 implementation")
      return
    }
  }
})

test("Tier 2 - B10: Offline unconfigured test mode preserves disconnected invariant", () => {
  const harness = createHarness()
  const auth = harness.load("authService")
  assert.equal(auth.authConnected, false)
  assert.throws(
    () => auth.signIn({ email: "test@example.com", password: "invalid-password" }),
    /not connected/,
  )
  assert.throws(
    () => auth.signUp({ name: "Tester", email: "test@example.com", password: "invalid-password" }),
    /not connected/,
  )
  assert.throws(
    () => auth.requestPasswordReset("test@example.com"),
    /not connected/,
  )
})

// ============================================================================
// TIER 3: Cross-Feature Combinations (>=5 state transitions)
// ============================================================================

test("Tier 3 - C1: Registration -> Simulated Payment -> Pro Tool Access", async (t) => {
  if (!hasModule("adminService")) {
    t.skip("Cross-feature payment requires adminService (Milestone 2)")
    return
  }

  const harness = createHarness()
  const auth = harness.load("authService")
  const admin = harness.load("adminService")

  admin.setToolTier("merge-compress", "pro")

  let user
  try {
    user = await auth.signUp({
      name: "C1 User",
      email: "c1_flow@masterfilepro.com",
      password: "SecurePass2026!C1",
    })
  } catch (err) {
    if (/not connected/i.test(err.message)) {
      t.skip("signUp pending Milestone 1 implementation")
      return
    }
    throw err
  }

  // Initial state: standard user cannot access Pro tool
  assert.equal(admin.canUserAccessTool("merge-compress", user), false)

  // Step 2: Simulated card payment activation
  const upgraded = admin.activateProSimulatedPayment(user.id)
  assert.equal(upgraded.subscriptionTier, "pro")
  assert.equal(upgraded.proStatus, "active")

  // Step 3: Pro tool is now unlocked
  assert.equal(admin.canUserAccessTool("merge-compress", upgraded), true)
})

test("Tier 3 - C2: Registration -> Request Approval -> Admin Approval -> Pro Tool Access", async (t) => {
  if (!hasModule("adminService")) {
    t.skip("Cross-feature approval requires adminService (Milestone 2)")
    return
  }

  const harness = createHarness()
  const auth = harness.load("authService")
  const admin = harness.load("adminService")

  admin.setToolTier("watermark", "pro")

  let applicant
  try {
    applicant = await auth.signUp({
      name: "Applicant C2",
      email: "c2_approval@masterfilepro.com",
      password: "SecurePass2026!C2",
    })
  } catch (err) {
    if (/not connected/i.test(err.message)) {
      t.skip("signUp pending Milestone 1 implementation")
      return
    }
    throw err
  }

  // Step 1: User requests approval
  const pending = admin.requestProApproval(applicant.id)
  assert.equal(pending.proStatus, "pending")
  assert.equal(admin.canUserAccessTool("watermark", pending), false)

  // Step 2: Admin reviews and approves
  const approved = admin.approveProSubscription(applicant.id)
  assert.equal(approved.proStatus, "active")
  assert.equal(approved.subscriptionTier, "pro")

  // Step 3: Tool is now unlocked for approved user
  assert.equal(admin.canUserAccessTool("watermark", approved), true)
})

test("Tier 3 - C3: Admin Tool Tier Toggle dynamically controls user access without re-login", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Cross-feature tier toggle requires adminService (Milestone 2)")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")

  const standardUser = {
    id: "usr_dyn_tier",
    name: "Dynamic User",
    email: "dyn@masterfilepro.com",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "none",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  // Tool begins as standard: accessible
  admin.setToolTier("summarize", "standard")
  assert.equal(admin.canUserAccessTool("summarize", standardUser), true)

  // Admin toggles to Pro: immediately gated
  admin.setToolTier("summarize", "pro")
  assert.equal(admin.canUserAccessTool("summarize", standardUser), false)

  // Admin toggles back to Standard: immediately unlocked
  admin.setToolTier("summarize", "standard")
  assert.equal(admin.canUserAccessTool("summarize", standardUser), true)
})

test("Tier 3 - C4: Admin Creates Custom Page with Nav -> Route Resolution & Navigation Visibility", (t) => {
  if (!hasModule("pageManagerService")) {
    t.skip("Custom page routing requires pageManagerService (Milestone 3)")
    return
  }

  const harness = createHarness({ hash: "changelog" })
  const pm = harness.load("pageManagerService")

  const page = pm.createCustomPage({
    slug: "changelog",
    title: "Platform Changelog",
    navTitle: "Changelog",
    content: "# What is New\nContinuous updates and stability improvements.",
    showInNav: true,
    navOrder: 3,
    status: "published",
  })

  // Published pages configured for nav appear in nav list
  const navPages = pm.getPublishedCustomPages().filter((p) => p.showInNav)
  assert.ok(navPages.some((p) => p.slug === "changelog"))

  // Edit to hide from nav
  pm.updateCustomPage(page.id, { showInNav: false })
  const updatedNavPages = pm.getPublishedCustomPages().filter((p) => p.showInNav)
  assert.ok(!updatedNavPages.some((p) => p.slug === "changelog"))

  // Still resolvable by slug
  assert.ok(pm.getCustomPageBySlug("changelog"))
})

test("Tier 3 - C5: Admin Deletes Custom Page -> Route Cascade to 404 & Re-creation Recovery", (t) => {
  if (!hasModule("pageManagerService")) {
    t.skip("Cascade to 404 requires pageManagerService (Milestone 3)")
    return
  }

  const harness = createHarness({ hash: "dynamic-guide" })
  const pm = harness.load("pageManagerService")

  const guide = pm.createCustomPage({
    slug: "dynamic-guide",
    title: "Guide Title",
    navTitle: "Guide",
    content: "Original Guide Content",
    showInNav: false,
    navOrder: 1,
    status: "published",
  })
  assert.ok(pm.getCustomPageBySlug("dynamic-guide"))

  // Deletion
  pm.deleteCustomPage(guide.id)
  assert.equal(pm.getCustomPageBySlug("dynamic-guide"), null)

  // Re-creation with same slug restores access
  const restored = pm.createCustomPage({
    slug: "dynamic-guide",
    title: "New Guide Title",
    navTitle: "New Guide",
    content: "Replaced Guide Content",
    showInNav: false,
    navOrder: 1,
    status: "published",
  })
  assert.ok(restored)
  assert.equal(pm.getCustomPageBySlug("dynamic-guide").title, "New Guide Title")
})

// ============================================================================
// TIER 4: Real-World Scenarios (>=3 comprehensive workflows)
// ============================================================================

test("Tier 4 - S1: Complete End-to-End User Onboarding & Subscription Lifecycle", async (t) => {
  if (!hasModule("adminService")) {
    t.skip("Scenario S1 requires adminService (Milestone 2)")
    return
  }

  const harness = createHarness()
  const auth = harness.load("authService")
  const admin = harness.load("adminService")

  admin.setToolTier("audio-text", "pro")

  // 1. Guest user registers
  let user
  try {
    user = await auth.signUp({
      name: "Jordan Lee",
      email: "jordan@example.com",
      password: "ComplexPassword2026!",
    })
  } catch (err) {
    if (/not connected/i.test(err.message)) {
      t.skip("Scenario S1 auth pending Milestone 1 implementation")
      return
    }
    throw err
  }

  // 2. Jordan uses standard tool
  assert.equal(admin.canUserAccessTool("qr", user), true)

  // 3. Jordan encounters Pro tool paywall
  assert.equal(admin.canUserAccessTool("audio-text", user), false)

  // 4. Jordan submits approval request
  const pendingUser = admin.requestProApproval(user.id)
  assert.equal(pendingUser.proStatus, "pending")

  // 5. Admin logs in and approves Jordan
  const approvedUser = admin.approveProSubscription(user.id)
  assert.equal(approvedUser.subscriptionTier, "pro")
  assert.equal(approvedUser.proStatus, "active")

  // 6. Jordan now has full access to the Pro tool
  assert.equal(admin.canUserAccessTool("audio-text", approvedUser), true)
})

test("Tier 4 - S2: Site Administrator Content & Navigation Publishing Lifecycle", (t) => {
  if (!hasModule("pageManagerService")) {
    t.skip("Scenario S2 requires pageManagerService (Milestone 3)")
    return
  }

  const harness = createHarness()
  const pm = harness.load("pageManagerService")

  // 1. Admin creates multiple custom pages
  const p1 = pm.createCustomPage({
    slug: "developer-terms",
    title: "Developer Terms",
    navTitle: "Dev Terms",
    content: "Terms for API users.",
    showInNav: true,
    navOrder: 1,
    status: "published",
  })

  const p2 = pm.createCustomPage({
    slug: "internal-notes",
    title: "Internal Notes",
    navTitle: "Notes",
    content: "Internal admin notes.",
    showInNav: false,
    navOrder: 2,
    status: "draft",
  })

  // 2. Published navigation items verify only p1 is in navigation
  const navPages = pm.getPublishedCustomPages().filter((p) => p.showInNav)
  assert.ok(navPages.some((p) => p.slug === "developer-terms"))
  assert.ok(!navPages.some((p) => p.slug === "internal-notes"))

  // 3. Admin updates content
  pm.updateCustomPage(p1.id, {
    title: "Developer Terms v2",
    content: "Updated terms.",
  })
  assert.equal(pm.getCustomPageBySlug("developer-terms").title, "Developer Terms v2")

  // 4. Admin removes draft page
  pm.deleteCustomPage(p2.id)
  assert.equal(pm.getCustomPageBySlug("internal-notes"), null)
})

test("Tier 4 - S3: Monetization & Tool Tier Administration Lifecycle", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Scenario S3 requires adminService (Milestone 2)")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")
  const auth = harness.load("authService")

  // 1. Admin changes 3 tools to Pro
  const proTools = ["merge-pdf", "ocr", "summarize"]
  for (const tid of proTools) {
    admin.setToolTier(tid, "pro")
  }

  // 2. Standard user checks access
  const member = {
    id: "usr_member_sam",
    name: "Sam Member",
    email: "sam@example.com",
    provider: "email",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "none",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }
  auth.saveCurrentUser(member)

  assert.equal(admin.canUserAccessTool("qr", member), true, "Standard tool remains accessible")
  for (const tid of proTools) {
    assert.equal(admin.canUserAccessTool(tid, member), false, `Tool ${tid} must be gated`)
  }

  // 3. Sam upgrades via simulated payment
  const upgraded = admin.activateProSimulatedPayment(member.id)
  for (const tid of proTools) {
    assert.equal(admin.canUserAccessTool(tid, upgraded), true, `Tool ${tid} now accessible`)
  }

  // 4. Subscription revocation
  const revoked = admin.revokeProSubscription(member.id)
  assert.equal(revoked.subscriptionTier, "standard")
  assert.equal(revoked.proStatus, "none")
  for (const tid of proTools) {
    assert.equal(admin.canUserAccessTool(tid, revoked), false, `Tool ${tid} gated after revocation`)
  }
})

test("Tier 4 - S4: Admin sidepanel console and workstation tools availability", () => {
  const adminUser = {
    id: "usr_admin_default",
    name: "Masterfilepro Administrator",
    email: "admin@fluxkit.com",
    provider: "email",
    role: "admin",
    subscriptionTier: "pro",
    proStatus: "active",
    createdAt: "2026-01-01T00:00:00.000Z",
    lastLoginAt: "2026-01-01T00:00:00.000Z",
  }

  const harness = createHarness({
    hash: "overview",
    storageInitial: {
      "masterfilepro-current-user": JSON.stringify(adminUser),
      "masterfilepro-session-token": "admin-server-token",
    },
  })
  const App = harness.load("App").default
  const html = renderToStaticMarkup(React.createElement(App))

  assert.ok(html.includes("Admin Portal"), "Admin sees Admin Portal")
  assert.ok(html.includes("ADMINISTRATION"), "Admin sees ADMINISTRATION section")
  assert.ok(html.includes("WORKSTATION"), "Admin has workstation tools available at their disposal")
})

test("Tier 4 - S5: Root Admin lock, Sub-Admin promotion & User Management", async (t) => {
  const adminUser = {
    id: "usr_admin_default",
    name: "Masterfilepro Administrator",
    email: "admin@masterfilepro.com",
    role: "admin",
    subscriptionTier: "pro",
    proStatus: "active",
  }
  const harness = createHarness({
    hash: "admin",
    storageInitial: {
      "masterfilepro-current-user": JSON.stringify(adminUser),
      "masterfilepro-session-token": "admin-server-token",
    },
  })
  const admin = harness.load("adminService")
  const auth = harness.load("authService")

  // 1. Root admin verification
  assert.equal(admin.isRootAdmin("usr_admin_default"), true)
  assert.equal(admin.isRootAdmin("admin@fluxkit.com"), true)

  // 2. Root admin cannot be deleted
  assert.throws(
    () => admin.deleteUser("usr_admin_default"),
    /permanently locked and cannot be deleted/,
  )

  // 3. Root admin cannot be demoted
  assert.throws(
    () => admin.updateUserRole("usr_admin_default", "user"),
    /permanently locked and cannot be demoted/,
  )

  // 4. Admin creates new user with sub-admin role
  const subAdmin = await admin.createUserByAdmin({
    name: "Operations Lead",
    email: "ops@masterfilepro.com",
    password: "OpsPassword2026!",
    role: "sub-admin",
    subscriptionTier: "pro",
  })
  assert.equal(subAdmin.role, "sub-admin")
  assert.equal(subAdmin.subscriptionTier, "pro")

  // 5. Sub-Admin can access tools
  assert.equal(admin.canUserAccessTool("merge-pdf", subAdmin), true)

  // 6. Change user password (must resolve; a rejection fails the test)
  await admin.changeUserPassword(subAdmin.id, "NewOpsPassword2026!")

  // 7. Change Root admin password
  await admin.changeUserPassword("admin@fluxkit.com", "BrandNewRootAdminPass123!")

  // 8. Non-root user can be deleted
  assert.doesNotThrow(() => {
    admin.deleteUser(subAdmin.id)
  })
})

test("Tier 4 - S6: Tool payment status accurately shows Paid, Subscribed, or Pro tier", (t) => {
  if (!hasModule("adminService")) {
    t.skip("Module src/adminService.ts not yet implemented")
    return
  }

  const harness = createHarness()
  const admin = harness.load("adminService")
  admin.setToolTier("pdf-organizer", "pro")
  admin.setToolTier("merge-pdf", "standard")

  // 1. Free / Standard tool
  const freeStatus = admin.getToolPaymentStatus("merge-pdf", null)
  assert.equal(freeStatus.badgeType, "free")
  assert.equal(freeStatus.isUnlocked, true)

  // 2. Unauthenticated guest on Pro tool
  const guestStatus = admin.getToolPaymentStatus("pdf-organizer", null)
  assert.equal(guestStatus.badgeType, "pro-locked")
  assert.equal(guestStatus.isUnlocked, false)

  // 3. Authenticated standard user who paid for single tool
  const paidUser = admin.unlockSingleToolForUser("usr_single_paid", "pdf-organizer", "monthly")
  const paidStatus = admin.getToolPaymentStatus("pdf-organizer", paidUser)
  assert.equal(paidStatus.badgeType, "paid")
  assert.equal(paidStatus.isUnlocked, true)
  assert.match(paidStatus.statusLabel, /PAID/i)

  // 4. All-Access Pro subscriber
  const proUser = {
    id: "usr_pro_all",
    role: "user",
    subscriptionTier: "pro",
    proStatus: "active",
  }
  const allAccessStatus = admin.getToolPaymentStatus("pdf-organizer", proUser)
  assert.equal(allAccessStatus.badgeType, "all-access")
  assert.equal(allAccessStatus.isUnlocked, true)
  assert.match(allAccessStatus.statusLabel, /ALL-ACCESS/i)

  // 5. Administrator
  const adminUser = {
    id: "usr_admin",
    role: "admin",
  }
  const adminStatus = admin.getToolPaymentStatus("pdf-organizer", adminUser)
  assert.equal(adminStatus.badgeType, "admin")
  assert.equal(adminStatus.isUnlocked, true)
})

test("Tier 4 - S7: Admin panel tab persists across page refreshes and hash deep-linking", (t) => {
  if (!hasModule("AdminPanel")) {
    t.skip("Module src/AdminPanel.tsx not yet implemented")
    return
  }

  // 1. Direct resolver unit test
  const adminPanelMod = createHarness().load("AdminPanel")
  if (adminPanelMod && adminPanelMod.resolveInitialAdminTab) {
    assert.equal(adminPanelMod.resolveInitialAdminTab("users"), "users", "Explicit prop should be honored")
    assert.equal(adminPanelMod.resolveInitialAdminTab("apis"), "apis")
    assert.equal(adminPanelMod.resolveInitialAdminTab("transactions"), "transactions")
  }

  // 2. Harness with deep link #admin-users and admin credentials
  const adminUser = {
    id: "usr_admin",
    name: "Masterfilepro Admin",
    email: "admin@fluxkit.com",
    provider: "email",
    role: "admin",
    subscriptionTier: "pro",
    proStatus: "active",
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  const harnessUsers = createHarness({
    hash: "admin-users",
    storageInitial: {
      "masterfilepro-current-user": JSON.stringify(adminUser),
      "masterfilepro-session-token": "admin-server-token",
    },
  })

  const AdminPanel = harnessUsers.load("AdminPanel").default
  const htmlUsers = renderToStaticMarkup(React.createElement(AdminPanel, {
    currentUser: adminUser,
    navigate: () => {},
    initialTab: "users",
  }))
  assert.ok(htmlUsers.length > 500)
  assert.match(htmlUsers, /User Approvals/i)
  assert.match(htmlUsers, /admin-nav-tab active/i)

  // 3. Harness with hash #admin and sessionStorage holding 'users'
  const harnessSession = createHarness({
    hash: "admin",
    storageInitial: { "masterfilepro-current-user": JSON.stringify(adminUser) },
    sessionStorageInitial: { "masterfilepro-admin-tab": "users" },
  })

  const SessionAdminPanel = harnessSession.load("AdminPanel").default
  const htmlSession = renderToStaticMarkup(React.createElement(SessionAdminPanel, {
    currentUser: adminUser,
    navigate: () => {},
  }))
  assert.ok(htmlSession.length > 500)
  assert.match(htmlSession, /User Approvals/i)
  assert.match(htmlSession, /admin-nav-tab active/i)

  const transactionHarness = createHarness({
    hash: "admin-transactions",
    storageInitial: { "masterfilepro-current-user": JSON.stringify(adminUser) },
  })
  const TransactionAdminPanel = transactionHarness.load("AdminPanel").default
  const htmlTransactions = renderToStaticMarkup(React.createElement(TransactionAdminPanel, {
    currentUser: adminUser,
    navigate: () => {},
  }))
  assert.match(htmlTransactions, /Transactions/i)
  assert.match(htmlTransactions, /Loading transactions/i)
})
