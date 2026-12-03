const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const crypto = require("node:crypto")

const VERIFICATION_SECRET = "email-verification-test-secret"
process.env.EMAIL_VERIFICATION_SECRET = VERIFICATION_SECRET

function verificationHash(code, salt) {
  const digest = crypto.createHmac("sha256", VERIFICATION_SECRET).update(`email-verification:${salt}:${code}`).digest("hex")
  return `hmac-sha256$${digest}`
}

function loadModule(relPath, stubs = {}) {
  const fullPath = path.resolve(relPath)
  const stubPaths = new Map(
    Object.entries(stubs).map(([spec, mod]) => [
      path.resolve(path.dirname(fullPath), spec),
      { __esModule: true, ...mod },
    ]),
  )
  function load(file) {
    if (stubPaths.has(file)) return stubPaths.get(file)
    const source = fs.readFileSync(file, "utf8")
    const code = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText
    const exports = {}
    vm.runInNewContext(code, {
      exports,
      module: { exports },
      require: (id) => {
        if (stubs[id]) return { __esModule: true, ...stubs[id] }
        if (!id.startsWith(".")) return require(id)
        const resolved = path.resolve(path.dirname(file), id)
        if (stubPaths.has(resolved)) return stubPaths.get(resolved)
        for (const ext of ["", ".ts"]) {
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
    }, { filename: file })
    return exports.default || exports
  }
  return load(fullPath)
}

function response() {
  const headers = new Map()
  return {
    statusCode: 200,
    body: null,
    setHeader(key, value) { headers.set(key.toLowerCase(), value) },
    getHeader(key) { return headers.get(key.toLowerCase()) },
    status(code) { this.statusCode = code; return this },
    json(data) { this.body = data; return this },
    end(body) { if (body) this.body = JSON.parse(body) },
  }
}

function request({ method = "POST", body = {}, headers = {} } = {}) {
  return { method, body, headers, url: "/api/auth" }
}

// ---------------------------------------------------------------------------
// Cloud gate: provider spend needs a confirmed inbox
// ---------------------------------------------------------------------------

function gatewayHarness(user) {
  const state = { quotaChecked: false }
  const gateway = loadModule("server/_lib/gateway.ts", {
    "./auth.ts": { requireActiveUser: async () => user },
    "./db.ts": { json: (res, status, data) => { res.statusCode = status; res.body = data } },
    "./providers.ts": {
      isProviderOutOfQuota: async () => { state.quotaChecked = true; return false },
    },
  })
  return { gateway, state }
}

test("an unverified account cannot reach billed provider quota", async () => {
  const { gateway, state } = gatewayHarness({ id: "usr_1", role: "user", email_verified: false })
  const res = response()
  const actor = await gateway.requirePaidAccess(request({ headers: { authorization: `Bearer ${"a".repeat(64)}` } }), res, "adobe")

  assert.equal(actor, null)
  assert.equal(res.statusCode, 403)
  assert.equal(res.body.code, "email_verification_required")
  assert.equal(state.quotaChecked, false, "the request never reaches provider bookkeeping")
})

test("a verified account keeps cloud access", async () => {
  const { gateway } = gatewayHarness({ id: "usr_1", role: "user", email_verified: true })
  const res = response()
  const actor = await gateway.requirePaidAccess(request(), res, "adobe")
  assert.equal(actor.id, "usr_1")
})

test("an administrator is not locked out by the verification gate", async () => {
  const { gateway } = gatewayHarness({ id: "usr_admin", role: "admin", email_verified: false })
  const res = response()
  const actor = await gateway.requirePaidAccess(request(), res, "adobe")
  assert.equal(actor.id, "usr_admin")
})

// ---------------------------------------------------------------------------
// Code lifecycle
// ---------------------------------------------------------------------------

test("a fresh code is stored as a keyed hash and invalidates earlier codes", async () => {
  const statements = []
  const auth = loadModule("server/_lib/auth.ts", {
    "./db.ts": {
      transact: async (fn) => fn(async (sql, params) => { statements.push({ sql, params }); return [] }),
    },
  })

  const code = await auth.createVerificationCode("usr_1", "member@example.com")

  assert.match(code, /^\d{6}$/)
  const invalidation = statements.find((entry) => /update email_verifications set used_at = now\(\)/.test(entry.sql))
  assert.ok(invalidation, "previous codes are retired before a new one is issued")
  const insert = statements.find((entry) => /insert into email_verifications/.test(entry.sql))
  assert.ok(insert)
  assert.ok(insert.params[3].startsWith("hmac-sha256$"))
  assert.ok(!insert.params[3].includes(code), "the plaintext code never reaches the database")
})

test("the emailed code verifies the account exactly once", async () => {
  const code = "482915"
  const salt = "salt_verification"
  const row = { id: "ver_1", user_id: "usr_1", code_salt: salt, code_hash: verificationHash(code, salt), attempts: 0 }
  const statements = []
  let active = true
  const auth = loadModule("server/_lib/auth.ts", {
    "./db.ts": {
      transact: async (fn) => fn(async (sql, params) => {
        statements.push({ sql, params })
        if (/from email_verifications v/.test(sql)) return active ? [row] : []
        if (/update email_verifications set used_at = now\(\)/.test(sql)) active = false
        return []
      }),
    },
  })

  const result = await auth.verifyEmailWithCode("member@example.com", code)
  assert.equal(result.ok, true)
  assert.equal(result.userId, "usr_1")
  assert.ok(statements.some((entry) => /email_verified_at = coalesce/.test(entry.sql)))
  assert.ok(statements.some((entry) => /auth\.email\.verified/.test(entry.sql)))

  const replay = await auth.verifyEmailWithCode("member@example.com", code)
  assert.equal(replay.ok, false, "a consumed code is not listed again, so the replay fails")
})

test("wrong codes burn attempts and the last one retires the code", async () => {
  const salt = "salt_verification"
  const row = { id: "ver_1", user_id: "usr_1", code_salt: salt, code_hash: verificationHash("482915", salt), attempts: 4 }
  const statements = []
  const auth = loadModule("server/_lib/auth.ts", {
    "./db.ts": {
      transact: async (fn) => fn(async (sql, params) => {
        statements.push({ sql, params })
        return /from email_verifications v/.test(sql) ? [row] : []
      }),
    },
  })

  const result = await auth.verifyEmailWithCode("member@example.com", "000000")
  assert.equal(result.ok, false)
  assert.match(result.error, /Too many failed attempts/)
  const update = statements.find((entry) => /set attempts = attempts \+ 1/.test(entry.sql))
  assert.ok(update)
  assert.equal(update.params[1], 5)
})

test("an expired or unknown code is refused without touching the account", async () => {
  const statements = []
  const auth = loadModule("server/_lib/auth.ts", {
    "./db.ts": {
      transact: async (fn) => fn(async (sql, params) => { statements.push({ sql, params }); return [] }),
    },
  })

  const result = await auth.verifyEmailWithCode("member@example.com", "482915")
  assert.equal(result.ok, false)
  assert.match(result.error, /invalid or has expired/)
  assert.equal(statements.some((entry) => /email_verified_at/.test(entry.sql)), false)
})

// ---------------------------------------------------------------------------
// Resend endpoint
// ---------------------------------------------------------------------------

function resendHarness({ user, cooldown = 0 } = {}) {
  const db = {
    cors: () => {},
    json: (res, status, data) => { res.statusCode = status; res.body = data },
    queryAuthoritative: async (sql, params) => { db.statements.push({ sql, params }); return [] },
    statements: [],
  }
  const state = { sent: [], created: 0 }
  const handler = loadModule("server/auth/resend-verification.ts", {
    "../_lib/db.ts": db,
    "../_lib/auth.ts": {
      requireActiveUser: async () => user,
      verificationCooldownSeconds: async () => cooldown,
      createVerificationCode: async (userId, email) => {
        state.created++
        return "135790"
      },
    },
    "../_lib/mail.ts": {
      verificationMailConfigured: () => true,
      sendVerificationEmail: async (email, code) => { state.sent.push({ email, code }) },
    },
  })
  return { handler, db, state }
}

test("resend sends a code to the signed-in address and records it", async () => {
  const { handler, db, state } = resendHarness({
    user: { id: "usr_1", email: "member@example.com", email_verified: false },
  })
  const res = response()
  await handler(request({ headers: { authorization: `Bearer ${"b".repeat(64)}` } }), res)

  assert.equal(res.statusCode, 200)
  assert.equal(state.created, 1)
  assert.deepEqual(state.sent, [{ email: "member@example.com", code: "135790" }])
  assert.ok(db.statements.some((entry) => /auth\.email\.verification_requested/.test(entry.sql)))
})

test("resend is a no-op for an already verified account", async () => {
  const { handler, state } = resendHarness({
    user: { id: "usr_1", email: "member@example.com", email_verified: true },
  })
  const res = response()
  await handler(request(), res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.alreadyVerified, true)
  assert.equal(state.created, 0)
  assert.equal(state.sent.length, 0)
})

test("resend honours the per-account cooldown", async () => {
  const { handler, state } = resendHarness({
    user: { id: "usr_1", email: "member@example.com", email_verified: false },
    cooldown: 42,
  })
  const res = response()
  await handler(request(), res)

  assert.equal(res.statusCode, 429)
  assert.equal(res.getHeader("retry-after"), "42")
  assert.equal(state.sent.length, 0)
})

test("resend requires a session", async () => {
  const { handler, state } = resendHarness({ user: null })
  const res = response()
  await handler(request(), res)

  assert.equal(res.statusCode, 401)
  assert.equal(res.body.code, "sign_in_required")
  assert.equal(state.sent.length, 0)
})

// ---------------------------------------------------------------------------
// Verify endpoint and session exposure
// ---------------------------------------------------------------------------

test("verify-email validates the code shape before trusting the database", async () => {
  let verified = 0
  const handler = loadModule("server/auth/verify-email.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, data) => { res.statusCode = status; res.body = data },
      readBody: async (req) => req.body,
    },
    "../_lib/auth.ts": {
      verifyEmailWithCode: async () => { verified++; return { ok: true, userId: "usr_1" } },
    },
  })

  const bad = response()
  await handler(request({ body: { email: "member@example.com", code: "12ab" } }), bad)
  assert.equal(bad.statusCode, 400)
  assert.equal(verified, 0)

  const good = response()
  await handler(request({ body: { email: "member@example.com", code: "482915" } }), good)
  assert.equal(good.statusCode, 200)
  assert.equal(verified, 1)
})

test("login and session responses carry the verification flag", async () => {
  const authStub = {
    authenticatePassword: async () => ({
      status: "ok",
      user: {
        id: "usr_1",
        email: "member@example.com",
        name: "Member",
        provider: "email",
        role: "user",
        subscription_tier: "standard",
        pro_status: "none",
        unlocked_tools: [],
        must_reset_password: false,
        email_verified: false,
      },
      token: "tok",
      expiresAt: new Date("2026-12-31T00:00:00.000Z"),
    }),
  }
  const db = {
    cors: () => {},
    json: (res, status, data) => { res.statusCode = status; res.body = data },
    readBody: async (req) => req.body,
  }
  const login = loadModule("server/auth/login.ts", { "../_lib/db.ts": db, "../_lib/auth.ts": authStub })
  const loginRes = response()
  await login(request({ body: { email: "member@example.com", password: "CorrectPassword2026!" } }), loginRes)
  assert.equal(loginRes.statusCode, 200)
  assert.equal(loginRes.body.user.emailVerified, false)

  const session = loadModule("server/auth/session.ts", {
    "../_lib/db.ts": { cors: () => {}, json: (res, status, data) => { res.statusCode = status; res.body = data } },
    "../_lib/auth.ts": {
      currentUser: async () => ({
        id: "usr_1",
        email: "member@example.com",
        name: "Member",
        provider: "email",
        role: "user",
        subscription_tier: "standard",
        pro_status: "none",
        unlocked_tools: [],
        must_reset_password: false,
        email_verified: true,
      }),
      revokeSession: async () => {},
    },
  })
  const sessionRes = response()
  await session({ method: "GET", headers: { authorization: `Bearer ${"c".repeat(64)}` } }, sessionRes)
  assert.equal(sessionRes.statusCode, 200)
  assert.equal(sessionRes.body.user.emailVerified, true)
})
