const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

const RESET_SECRET = "account-security-test-reset-secret"
process.env.PASSWORD_RESET_SECRET = RESET_SECRET

function resetCodeHash(code, salt) {
  return `hmac-sha256$${require("node:crypto").createHmac("sha256", RESET_SECRET).update(`password-reset:${salt}:${code}`).digest("hex")}`
}

function loadModule(relPath, stubs = {}, extraGlobals = {}) {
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
      ...extraGlobals,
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
    end(body) { this.body = body ? JSON.parse(body) : null },
    header(key) { return headers.get(key.toLowerCase()) },
  }
}

const ACCOUNT = {
  id: "usr_member",
  email: "member@example.com",
  name: "Member",
  avatar: null,
  provider: "email",
  google_sub: null,
  role: "user",
  subscription_tier: "standard",
  pro_status: "none",
  unlocked_tools: [],
  must_reset_password: false,
  failed_attempts: 0,
  locked_until: null,
}

function authHarness(db) {
  return loadModule("server/_lib/auth.ts", { "./db.ts": db })
}

test("sessions accept only the opaque token's prefixed hash, never a stored hash as a bearer", async () => {
  const token = "a".repeat(64)
  const calls = []
  let storedHash
  const auth = authHarness({
    queryAuthoritative: async (sql, params) => {
      calls.push({ sql, params })
      if (sql.includes("from sessions s") && params[0] === storedHash) return [{ ...ACCOUNT }]
      return []
    },
  })
  storedHash = auth.hashSessionToken(token)

  const user = await auth.currentUser({ headers: { authorization: `Bearer ${token}` } })
  assert.equal(user.id, ACCOUNT.id)
  assert.deepEqual(Array.from(calls[0].params), [storedHash])
  assert.match(storedHash, /^sha256\$[a-f0-9]{64}$/)
  assert.doesNotMatch(calls[0].sql, /s\.token in/)

  const replayedHash = await auth.currentUser({ headers: { authorization: `Bearer ${storedHash}` } })
  assert.equal(replayedHash, null)
  assert.equal(calls.length, 1, "a prefixed stored hash is rejected before any database lookup")

  const legacyHash = storedHash.slice("sha256$".length)
  const replayedLegacyHash = await auth.currentUser({ headers: { authorization: `Bearer ${legacyHash}` } })
  assert.equal(replayedLegacyHash, null)
  assert.notEqual(calls[1].params[0], storedHash, "the bare hash is hashed again, not accepted as a session token")
  assert.equal(calls.some((call) => call.sql.includes("update sessions set token")), false)
})

test("forced password reset blocks privileged access without hiding the session", async () => {
  const auth = authHarness({
    queryAuthoritative: async () => [{ ...ACCOUNT, must_reset_password: true }],
  })
  const req = { headers: { authorization: `Bearer ${"b".repeat(64)}` } }
  assert.equal((await auth.currentUser(req)).id, ACCOUNT.id)
  assert.equal(await auth.requireActiveUser(req), null)
  assert.equal(await auth.requireAdmin(req), null)
})

test("failed logins lock the account without issuing a session", async () => {
  const statements = []
  const state = { ...ACCOUNT }
  const auth = authHarness({
    transact: async (fn) => fn(async (sql) => {
      statements.push(sql)
      if (sql.includes("for update")) return [state]
      if (sql.includes("failed_attempts = case")) {
        state.failed_attempts = state.failed_attempts + 1
        if (state.failed_attempts >= 5) {
          state.failed_attempts = 0
          state.locked_until = new Date(Date.now() + 15 * 60_000).toISOString()
        }
      }
      return []
    }),
  })
  for (let i = 0; i < 5; i++) {
    assert.equal((await auth.authenticatePassword(ACCOUNT.email, "WrongPassword2026!")).status, "invalid")
  }
  assert.equal((await auth.authenticatePassword(ACCOUNT.email, "WrongPassword2026!")).status, "locked")
  assert.equal(statements.some((sql) => sql.includes("insert into sessions")), false)
  assert.ok(statements.every((sql) => !sql.includes("insert into sessions")))
})

test("current-password verification accepts scrypt and throttles failed attempts", async () => {
  const password = "CurrentPassword2026!"
  const state = {
    password_salt: authHarness({}).generateSalt(),
    password_hash: null,
    failed_attempts: 0,
    locked_until: null,
  }
  state.password_hash = await authHarness({}).hashPasswordScrypt(password, state.password_salt)
  const auth = authHarness({
    transact: async (fn) => fn(async (sql) => {
      if (sql.includes("from users where id = $1 for update")) return [state]
      if (sql.includes("failed_attempts = case")) state.failed_attempts++
      if (sql.includes("set failed_attempts = 0")) state.failed_attempts = 0
      return []
    }),
  })

  assert.equal(await auth.verifyCurrentPassword(ACCOUNT.id, password), true)
  assert.equal(await auth.verifyCurrentPassword(ACCOUNT.id, "WrongPassword2026!"), false)
  assert.equal(state.failed_attempts, 1)
})

test("legacy credentials cannot authenticate or receive a session", async () => {
  const password = "LegacyPassword2026!"
  const legacyHash = require("node:crypto").createHash("sha256").update(`salt_legacy:${password}`).digest("hex")
  const state = {
    ...ACCOUNT,
    password_salt: "salt_legacy",
    password_hash: legacyHash,
  }
  const statements = []
  const auth = authHarness({
    transact: async (fn) => fn(async (sql) => {
      statements.push(sql)
      return sql.includes("for update") ? [state] : []
    }),
  })

  assert.equal(await auth.verifyPassword(state, password), false)
  assert.equal(await auth.verifyCurrentPassword(ACCOUNT.id, password), false)
  assert.equal((await auth.authenticatePassword(ACCOUNT.email, password)).status, "password_reset_required")
  assert.ok(statements.every((sql) => !sql.includes("insert into sessions")))
  assert.ok(statements.every((sql) => !sql.includes("update users set password_salt")))
})

test("legacy credentials invalidate existing bearer sessions", async () => {
  let query = ""
  const auth = authHarness({
    queryAuthoritative: async (sql) => {
      query = sql
      return []
    },
  })

  const user = await auth.currentUser({ headers: { authorization: `Bearer ${"c".repeat(64)}` } })

  assert.equal(user, null)
  assert.match(query, /u\.password_hash is null or u\.password_hash like 'scrypt\$%'/)
})

test("reset issuance serializes per account and invalidates every older code", async () => {
  const statements = []
  const auth = authHarness({
    transact: async (fn) => fn(async (sql, params) => {
      statements.push({ sql, params })
      return []
    }),
  })

  const code = await auth.createResetCode(ACCOUNT.id, ACCOUNT.email)

  assert.match(code, /^\d{6}$/)
  assert.match(statements[0].sql, /from users where id = \$1 for update/)
  assert.match(statements[1].sql, /update password_resets set used_at = now\(\)/)
  assert.match(statements[1].sql, /user_id = \$1 and used_at is null/)
  assert.match(statements[2].sql, /insert into password_resets/)
  assert.equal(statements[0].params[0], ACCOUNT.id)
  assert.equal(statements[2].params[0], ACCOUNT.id)
  assert.match(statements[2].params[3], /^hmac-sha256\$[a-f0-9]{64}$/)
  assert.equal(statements[2].params[3], resetCodeHash(code, statements[2].params[2]))
  assert.notEqual(
    statements[2].params[3],
    require("node:crypto").createHash("sha256").update(`${statements[2].params[2]}:${code}`).digest("hex"),
  )
})

test("a valid reset code changes the password once and revokes all sessions", async () => {
  const code = "123456"
  const resetSalt = "reset-salt"
  let reset = {
    id: "rst_1",
    user_id: ACCOUNT.id,
    code_salt: resetSalt,
    code_hash: resetCodeHash(code, resetSalt),
    attempts: 0,
    used_at: null,
  }
  const statements = []
  const auth = authHarness({
    transact: async (fn) => fn(async (sql) => {
      statements.push(sql)
      if (sql.includes("from password_resets r")) return reset.used_at ? [] : [reset]
      if (sql.includes("update password_resets set used_at")) reset = { ...reset, used_at: new Date() }
      if (sql.includes("update password_resets set attempts")) reset = { ...reset, attempts: reset.attempts + 1 }
      return []
    }),
  })
  const first = await auth.resetPasswordWithCode(ACCOUNT.email, code, "NewSecurePassword2026!")
  const second = await auth.resetPasswordWithCode(ACCOUNT.email, code, "AnotherSecurePassword2026!")
  assert.equal(first.ok, true)
  assert.equal(second.ok, false)
  assert.ok(statements.some((sql) => sql.includes("for update of r, u")))
  assert.ok(statements.some((sql) => sql.includes("update sessions set revoked_at")))
  assert.ok(statements.filter((sql) => sql.includes("update users set password_salt")).length === 1)
})

test("legacy unkeyed reset-code hashes are rejected", async () => {
  const code = "123456"
  const resetSalt = "reset-salt"
  const reset = {
    id: "rst_legacy",
    user_id: ACCOUNT.id,
    code_salt: resetSalt,
    code_hash: require("node:crypto").createHash("sha256").update(`${resetSalt}:${code}`).digest("hex"),
    attempts: 0,
    used_at: null,
  }
  let passwordChanges = 0
  const auth = authHarness({
    transact: async (fn) => fn(async (sql) => {
      if (sql.includes("from password_resets r")) return [reset]
      if (sql.includes("update users set password_salt")) passwordChanges++
      return []
    }),
  })

  const result = await auth.resetPasswordWithCode(ACCOUNT.email, code, "NewSecurePassword2026!")

  assert.equal(result.ok, false)
  assert.equal(passwordChanges, 0)
})

test("a reset code cannot be used after the account's email changes", async () => {
  const code = "123456"
  const resetSalt = "reset-salt"
  const reset = {
    id: "rst_1",
    user_id: ACCOUNT.id,
    code_salt: resetSalt,
    code_hash: resetCodeHash(code, resetSalt),
    attempts: 0,
    used_at: null,
  }
  let currentEmail = "replacement-owner@example.com"
  let passwordChanges = 0
  const statements = []
  const auth = authHarness({
    transact: async (fn) => fn(async (sql, params) => {
      statements.push(sql)
      if (sql.includes("from password_resets r")) {
        return sql.includes("lower(u.email::text) = lower(r.email::text)") && params[0] !== currentEmail
          ? []
          : [reset]
      }
      if (sql.includes("update users set password_salt")) passwordChanges++
      return []
    }),
  })

  const result = await auth.resetPasswordWithCode("former-address@example.com", code, "NewSecurePassword2026!")

  assert.equal(result.ok, false)
  assert.equal(result.error, "Invalid or expired verification code.")
  assert.equal(passwordChanges, 0)
  assert.ok(statements.every((sql) => !sql.includes("update users set password_salt")))
})

test("an admin email change invalidates reset codes issued to the former address", async () => {
  const statements = []
  const handler = loadModule("server/db/admin.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ email: "new.admin@example.com", currentPassword: "CurrentPassword2026!" }),
      query: async () => [],
      transact: async (fn) => fn(async (sql, params) => {
        statements.push({ sql, params })
        return []
      }),
    },
    "../_lib/auth.ts": {
      requireAdmin: async () => ({ ...ACCOUNT, role: "admin" }),
      verifyCurrentPassword: async (id, password) => {
        assert.equal(id, ACCOUNT.id)
        assert.equal(password, "CurrentPassword2026!")
        return true
      },
    },
  })
  const res = { statusCode: 200, body: null }

  await handler({ method: "POST" }, res)

  assert.equal(res.statusCode, 200)
  const emailUpdate = statements.find(({ sql }) => /update users/.test(sql) && /set email/.test(sql))
  assert.ok(emailUpdate)
  assert.equal(emailUpdate.params[1], "new.admin@example.com")
  const resetInvalidation = statements.find(({ sql }) =>
    /update password_resets set used_at/.test(sql) && /lower\(email::text\) <> lower/.test(sql),
  )
  assert.ok(resetInvalidation)
  assert.equal(resetInvalidation.params[0], ACCOUNT.id)
  assert.ok(statements.indexOf(resetInvalidation) > statements.indexOf(emailUpdate))
})

test("an administrator email change without a valid current password makes no writes", async () => {
  for (const currentPassword of ["", "WrongPassword2026!"]) {
    let verifications = 0
    let writes = 0
    const handler = loadModule("server/db/admin.ts", {
      "../_lib/db.ts": {
        cors: () => {},
        json: (res, status, payload) => { res.statusCode = status; res.body = payload },
        readBody: async () => ({
          email: "attacker@example.com",
          currentPassword,
          toolTiers: { "merge-pdf": "pro" },
        }),
        query: async () => { writes++; return [] },
        transact: async (fn) => fn(async () => { writes++; return [] }),
      },
      "../_lib/auth.ts": {
        requireAdmin: async () => ({ ...ACCOUNT, role: "admin" }),
        verifyCurrentPassword: async () => { verifications++; return false },
      },
    })
    const res = { statusCode: 200, body: null }

    await handler({ method: "POST" }, res)

    assert.equal(res.statusCode, 401)
    assert.equal(res.body.code, "current_password_required")
    assert.equal(verifications, 1)
    assert.equal(writes, 0)
  }
})

test("administrator tool settings do not require password reauthentication", async () => {
  let verifications = 0
  const handler = loadModule("server/db/admin.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ toolTiers: { "merge-pdf": "pro" } }),
      query: async () => [],
      transact: async (fn) => fn(async () => []),
    },
    "../_lib/auth.ts": {
      requireAdmin: async () => ({ ...ACCOUNT, role: "admin" }),
      verifyCurrentPassword: async () => { verifications++; return false },
    },
  })
  const res = { statusCode: 200, body: null }

  await handler({ method: "POST" }, res)

  assert.equal(res.statusCode, 200)
  assert.equal(verifications, 0)
})

test("auth throttling prunes old buckets and never stores raw IPs or emails", async () => {
  let query = ""
  let params = []
  const auth = authHarness({
    queryAuthoritative: async (sql, values) => {
      query = sql
      params = values
      return [{ attempts: 1, retry_after_seconds: 900 }]
    },
  })
  const req = {
    headers: { "x-forwarded-for": "198.51.100.1" },
    socket: { remoteAddress: "203.0.113.42" },
  }
  assert.deepEqual(JSON.parse(JSON.stringify(await auth.consumeAuthRateLimit(req, "login", 30, 900, ACCOUNT.email))), {
    allowed: true,
    retryAfterSeconds: 900,
  })
  assert.match(query, /delete from auth_rate_limits/)
  assert.equal(params.length, 2)
  assert.match(params[0], /^[a-f0-9]{64}$/)
  assert.ok(!JSON.stringify(params).includes(ACCOUNT.email))
  assert.ok(!JSON.stringify(params).includes("203.0.113.42"))

  const firstBucket = params[0]
  req.headers["x-forwarded-for"] = "198.51.100.2"
  await auth.consumeAuthRateLimit(req, "login", 30, 900, ACCOUNT.email)
  assert.equal(params[0], firstBucket, "rotating an untrusted forwarded header cannot create a new bucket")

  req.headers["x-vercel-forwarded-for"] = "198.51.100.9"
  req.socket.remoteAddress = "192.0.2.7"
  await auth.consumeAuthRateLimit(req, "login", 30, 900, ACCOUNT.email)
  assert.equal(params[0], firstBucket, "a new address from a VPN cannot create a new account bucket")

  await auth.consumeAuthRateLimit(req, "login", 30, 900)
  assert.notEqual(params[0], firstBucket, "callers without an account still bucket by address")
})

test("auth dispatch returns 429 with Retry-After and fails closed on limiter errors", async () => {
  const routeCalls = []
  const noop = async () => { routeCalls.push(true) }
  const stubs = {
    "../server/_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) },
    },
    "../server/_lib/auth.ts": {
      consumeAuthRateLimit: async () => ({ allowed: false, retryAfterSeconds: 120 }),
    },
    "../server/auth/google.ts": { default: noop },
    "../server/auth/login.ts": { default: noop },
    "../server/auth/password.ts": { default: noop },
    "../server/auth/register.ts": { default: noop },
    "../server/auth/reset-confirm.ts": { default: noop },
    "../server/auth/reset-request.ts": { default: noop },
    "../server/auth/session.ts": { default: noop },
  }
  let handler = loadModule("api/auth.ts", stubs)
  let res = response()
  await handler({ method: "POST", url: "/?action=login" }, res)
  assert.equal(res.statusCode, 429)
  assert.equal(res.header("retry-after"), "120")
  assert.equal(routeCalls.length, 0)

  stubs["../server/_lib/auth.ts"].consumeAuthRateLimit = async () => { throw new Error("database unavailable") }
  handler = loadModule("api/auth.ts", stubs)
  res = response()
  await handler({ method: "POST", url: "/?action=login" }, res)
  assert.equal(res.statusCode, 503)
  assert.equal(routeCalls.length, 0)
})

test("auth dispatch counts attempts per account as well as per address", async () => {
  const calls = []
  const routeCalls = []
  const noop = async () => {
    routeCalls.push(true)
  }
  const stubs = {
    "../server/_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => {
        res.statusCode = status
        res.end(JSON.stringify(payload))
      },
      readBody: async (req) => req.body ?? null,
    },
    "../server/_lib/auth.ts": {
      consumeAuthRateLimit: async (...args) => {
        calls.push(args)
        return { allowed: true, retryAfterSeconds: 1 }
      },
    },
    "../server/auth/google.ts": { default: noop },
    "../server/auth/login.ts": { default: noop },
    "../server/auth/password.ts": { default: noop },
    "../server/auth/register.ts": { default: noop },
    "../server/auth/reset-confirm.ts": { default: noop },
    "../server/auth/reset-request.ts": { default: noop },
    "../server/auth/session.ts": { default: noop },
  }
  const handler = loadModule("api/auth.ts", stubs)
  const res = response()
  await handler(
    { method: "POST", url: "/?action=login", headers: {}, body: { email: "Someone@Example.com " } },
    res,
  )

  assert.equal(routeCalls.length, 1)
  assert.equal(calls.length, 2, "one address bucket and one account bucket")
  assert.equal(calls[0][4], undefined)
  assert.equal(calls[1][4], "someone@example.com")

  calls.length = 0
  await handler(
    { method: "POST", url: "/?action=login", headers: {}, body: { email: "Some.One+Tag@GoogleMail.com" } },
    response(),
  )
  assert.equal(calls[1][4], "someone@googlemail.com", "tags and Google dots share one bucket")
})

test("CORS trusts only this deployment and the product origin", () => {
  const db = loadModule("server/_lib/db.ts", { pg: { Pool: class Pool {} } }, {
    process: { env: { VERCEL_URL: "masterfilepro-git-security.vercel.app" } },
  })
  const allowed = response()
  db.cors({ headers: { origin: "https://masterfilepro.com" } }, allowed)
  assert.equal(allowed.header("access-control-allow-origin"), "https://masterfilepro.com")
  const deployment = response()
  db.cors({ headers: { origin: "https://masterfilepro-git-security.vercel.app" } }, deployment)
  assert.equal(deployment.header("access-control-allow-origin"), "https://masterfilepro-git-security.vercel.app")
  const hostile = response()
  db.cors({ headers: { origin: "https://attacker.vercel.app" } }, hostile)
  assert.equal(hostile.header("access-control-allow-origin"), undefined, "disallowed origins get no CORS grant")
  assert.equal(hostile.header("access-control-allow-credentials"), "false")
})

test("account security migration supports Neon and expires public showcases", () => {
  const migration = fs.readFileSync(path.resolve("supabase/migrations/0006_account_security.sql"), "utf8")
  assert.match(migration, /update sessions set revoked_at = now\(\) where revoked_at is null/)
  assert.match(migration, /if exists \(select 1 from pg_roles where rolname = 'anon'\)/)
  assert.match(migration, /if exists \(select 1 from pg_roles where rolname = 'authenticated'\)/)
  assert.match(migration, /using \(published and created_at > now\(\) - interval '30 days'\)/)
  assert.doesNotMatch(migration, /from anon, authenticated, public/)
})

test("an uncertain transaction commit is rolled back and never replayed", async () => {
  const statements = []
  let released = false
  class Pool {
    on() {}
    async connect() {
      return {
        async query(sql) {
          statements.push(sql)
          if (sql === "commit") throw new Error("connection terminated")
          return { rows: [] }
        },
        release() { released = true },
      }
    }
  }
  const db = loadModule("server/_lib/db.ts", { pg: { Pool } }, {
    process: { env: { SUPABASE_DB_URL: "postgres://test.invalid/db" } },
  })
  let calls = 0
  await assert.rejects(db.transact(async (sql) => {
    calls++
    await sql("insert into sessions (token) values ($1)", ["once"])
  }), /connection terminated/)
  assert.equal(calls, 1)
  assert.deepEqual(statements, ["begin", "insert into sessions (token) values ($1)", "commit", "rollback"])
  assert.equal(released, true)
})

test("password recovery never returns a code and invalidates it if mail fails", async () => {
  const calls = []
  const db = {
    cors: () => {},
    json: (res, status, payload) => { res.statusCode = status; res.body = payload },
    readBody: async () => ({ email: ACCOUNT.email }),
    queryAuthoritative: async (sql) => {
      calls.push(sql)
      return sql.includes("select id from users") ? [{ id: ACCOUNT.id }] : []
    },
  }
  let mails = 0
  const handler = loadModule("server/auth/reset-request.ts", {
    "../_lib/db.ts": db,
    "../_lib/auth.ts": {
      createResetCode: async () => "123456",
    },
    "../_lib/mail.ts": {
      passwordRecoveryConfigured: () => true,
      sendPasswordResetEmail: async () => { mails++; throw new Error("mail failed") },
    },
  })
  let res = { statusCode: 200, body: null }
  await handler({ method: "POST" }, res)
  assert.equal(res.statusCode, 502)
  assert.equal(mails, 1)
  assert.ok(!JSON.stringify(res.body).includes("123456"))
  assert.ok(calls.some((sql) => sql.includes("update password_resets set used_at")))

  calls.length = 0
  const unknown = loadModule("server/auth/reset-request.ts", {
    "../_lib/db.ts": { ...db, queryAuthoritative: async (sql) => { calls.push(sql); return [] } },
    "../_lib/auth.ts": { createResetCode: async () => { throw new Error("must not create") } },
    "../_lib/mail.ts": { passwordRecoveryConfigured: () => true, sendPasswordResetEmail: async () => {} },
  })
  res = { statusCode: 200, body: null }
  await unknown({ method: "POST" }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.ok, true)
  assert.ok(!JSON.stringify(res.body).includes("123456"))
})

test("unconfigured recovery fails before account lookup", async () => {
  let queries = 0
  const handler = loadModule("server/auth/reset-request.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ email: ACCOUNT.email }),
      queryAuthoritative: async () => { queries++; return [] },
    },
    "../_lib/auth.ts": {},
    "../_lib/mail.ts": { passwordRecoveryConfigured: () => false },
  })
  const res = { statusCode: 200, body: null }
  await handler({ method: "POST" }, res)
  assert.equal(res.statusCode, 503)
  assert.equal(queries, 0)
})

test("auth database errors do not leak SQL details to clients", async () => {
  const handler = loadModule("server/auth/login.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ email: ACCOUNT.email, password: "Password2026!" }),
    },
    "../_lib/auth.ts": {
      authenticatePassword: async () => { throw new Error("select users: connection password=secret") },
    },
  })
  const res = { statusCode: 200, body: null }
  await handler({ method: "POST" }, res)
  assert.equal(res.statusCode, 500)
  assert.ok(!JSON.stringify(res.body).includes("secret"))
  assert.ok(!JSON.stringify(res.body).includes("select users"))
})

test("another administrator cannot reset the root administrator's password", async () => {
  let passwordChanges = 0
  const handler = loadModule("server/auth/password.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ userId: "usr_admin_default", newPassword: "NewSecurePassword2026!" }),
      queryAuthoritative: async () => [{ id: "usr_admin_default", email: "admin@masterfilepro.com", must_reset_password: false }],
    },
    "../_lib/auth.ts": {
      currentUser: async () => ({ ...ACCOUNT, id: "usr_other_admin", role: "admin" }),
      applyNewPassword: async () => { passwordChanges++ },
      changePasswordWithCurrent: async () => { passwordChanges++; return true },
      createSession: async () => { throw new Error("must not issue a root session") },
    },
    "../_lib/pwned.ts": { isPasswordBreached: async () => false },
  })
  const res = { statusCode: 200, body: null }
  await handler({ method: "POST" }, res)

  assert.equal(res.statusCode, 403)
  assert.equal(passwordChanges, 0)
  assert.match(res.body.error, /root administrator/i)
})

test("a Google-only account can set one atomic backup password and then sign in by email", async () => {
  const password = "BackupPassword2026!"
  const statements = []
  const state = {
    ...ACCOUNT,
    provider: "google",
    password_salt: null,
    password_hash: null,
  }
  const auth = authHarness({
    transact: async (fn) => fn(async (sql, params) => {
      statements.push({ sql, params })
      if (sql.includes("for update")) return [state]
      if (sql.includes("update users set password_salt")) {
        state.password_salt = params[1]
        state.password_hash = params[2]
      }
      return []
    }),
  })

  assert.equal(await auth.setInitialGooglePassword(state.id, password), true)
  assert.match(statements[0].sql, /select provider, password_hash from users where id = \$1 for update/)
  assert.match(state.password_hash, /^scrypt\$/)
  assert.equal(await auth.verifyPassword(state, password), true)
  assert.equal(state.provider, "google")
  assert.ok(statements.some(({ sql }) => sql.includes("update sessions set revoked_at = now() where user_id")))
  assert.ok(statements.some(({ params }) => params?.[1] === "auth.password.google_backup_set"))

  const writeCount = statements.filter(({ sql }) => /^(update|insert)/i.test(sql.trim())).length
  assert.equal(await auth.setInitialGooglePassword(state.id, "DifferentPassword2026!"), false)
  assert.equal(
    statements.filter(({ sql }) => /^(update|insert)/i.test(sql.trim())).length,
    writeCount,
    "a second first-time setup must not overwrite the credential",
  )

  const login = await auth.authenticatePassword(state.email, password)
  assert.equal(login.status, "ok")
  assert.equal(login.user.provider, "google")
  assert.match(login.token, /^[a-f0-9]{64}$/)
})

test("the initial Google password helper rejects email-provider accounts", async () => {
  const auth = authHarness({
    transact: async (fn) => fn(async () => [{ provider: "email", password_hash: null }]),
  })
  assert.equal(await auth.setInitialGooglePassword(ACCOUNT.id, "BackupPassword2026!"), false)
})

test("a signed-in Google-only user can set a backup password without a current password", async () => {
  const actor = { ...ACCOUNT, id: "usr_google", provider: "google" }
  const calls = []
  const handler = loadModule("server/auth/password.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ currentPassword: "", newPassword: "BackupPassword2026!" }),
      queryAuthoritative: async () => [{
        id: actor.id,
        email: actor.email,
        provider: "google",
        has_password: false,
        must_reset_password: false,
      }],
    },
    "../_lib/auth.ts": {
      currentUser: async () => actor,
      setInitialGooglePassword: async (id, password) => { calls.push({ id, password }); return true },
      changePasswordWithCurrent: async () => { throw new Error("must not require a first current password") },
      createSession: async () => ({ token: "replacement-session", expiresAt: new Date("2027-01-01T00:00:00Z") }),
    },
    "../_lib/pwned.ts": { isPasswordBreached: async () => false },
  })
  const res = response()
  await handler({ method: "POST" }, res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.token, "replacement-session")
  assert.deepEqual(calls, [{ id: actor.id, password: "BackupPassword2026!" }])
})

test("a Google account with an existing backup password must provide the current password", async () => {
  const actor = { ...ACCOUNT, id: "usr_google", provider: "google" }
  let currentPasswordChecks = 0
  const handler = loadModule("server/auth/password.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ currentPassword: "", newPassword: "DifferentPassword2026!" }),
      queryAuthoritative: async () => [{
        id: actor.id,
        email: actor.email,
        provider: "google",
        has_password: true,
        must_reset_password: false,
      }],
    },
    "../_lib/auth.ts": {
      currentUser: async () => actor,
      setInitialGooglePassword: async () => { throw new Error("must not overwrite an existing password") },
      changePasswordWithCurrent: async () => { currentPasswordChecks++; return false },
      createSession: async () => { throw new Error("must not issue a session") },
    },
    "../_lib/pwned.ts": { isPasswordBreached: async () => false },
  })
  const res = response()
  await handler({ method: "POST" }, res)

  assert.equal(res.statusCode, 401)
  assert.equal(currentPasswordChecks, 1)
  assert.match(res.body.error, /first backup password/i)
})

test("an email account cannot use the Google first-password bypass", async () => {
  let currentPasswordChecks = 0
  const handler = loadModule("server/auth/password.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ currentPassword: "", newPassword: "DifferentPassword2026!" }),
      queryAuthoritative: async () => [{
        id: ACCOUNT.id,
        email: ACCOUNT.email,
        provider: "email",
        has_password: false,
        must_reset_password: false,
      }],
    },
    "../_lib/auth.ts": {
      currentUser: async () => ACCOUNT,
      setInitialGooglePassword: async () => { throw new Error("must not set an email account password") },
      changePasswordWithCurrent: async () => { currentPasswordChecks++; return false },
      createSession: async () => { throw new Error("must not issue a session") },
    },
    "../_lib/pwned.ts": { isPasswordBreached: async () => false },
  })
  const res = response()
  await handler({ method: "POST" }, res)

  assert.equal(res.statusCode, 401)
  assert.equal(currentPasswordChecks, 1)
})

test("new sessions return an opaque token but persist only its hash", async () => {
  let stored
  const auth = authHarness({
    queryAuthoritative: async (_sql, params) => { stored = params; return [] },
  })
  const session = await auth.createSession(ACCOUNT.id)
  assert.match(session.token, /^[a-f0-9]{64}$/)
  assert.match(stored[0], /^sha256\$[a-f0-9]{64}$/)
  assert.equal(stored[0], auth.hashSessionToken(session.token))
  assert.equal(stored[1], ACCOUNT.id)
  assert.equal(stored[2], session.expiresAt)
})



test("sessions expire on a seven-day idle window and renew only near the end", async () => {
  const day = 24 * 60 * 60 * 1000
  const calls = []
  const token = "c".repeat(64)
  let expires = new Date(Date.now() + 2 * day)
  const auth = authHarness({
    queryAuthoritative: async (sql, params) => {
      calls.push({ sql, params })
      if (sql.includes("from sessions s")) return [{ ...ACCOUNT, session_expires_at: expires }]
      return []
    },
  })
  const req = { headers: { authorization: `Bearer ${token}` } }

  await auth.currentUser(req)
  const renewal = calls.find((call) => call.sql.includes("update sessions set expires_at"))
  assert.ok(renewal, "a session with two days left is pushed back to a full window")
  assert.deepEqual(Array.from(renewal.params), [auth.hashSessionToken(token), 7])

  calls.length = 0
  expires = new Date(Date.now() + 6.5 * day)
  await auth.currentUser(req)
  assert.equal(
    calls.filter((call) => call.sql.includes("update sessions set expires_at")).length,
    0,
    "a session that was just renewed is not rewritten on every request",
  )
})

test("signing out everywhere revokes every session for the account", async () => {
  const calls = []
  const auth = authHarness({
    queryAuthoritative: async (sql, params) => { calls.push({ sql, params }); return [] },
  })
  await auth.revokeAllSessions("usr_member")
  assert.equal(calls.length, 1)
  assert.match(calls[0].sql, /update sessions set revoked_at = now\(\) where user_id = \$1 and revoked_at is null/)
  assert.deepEqual(Array.from(calls[0].params), ["usr_member"])
})

test("scrypt cost moved to N=2^17 while older hashes still verify and are upgraded", async () => {
  const auth = authHarness({ queryAuthoritative: async () => [] })
  const password = "CostUpgradePassword2026!"
  const salt = auth.generateSalt()
  const hash = await auth.hashPasswordScrypt(password, salt)
  assert.equal(auth.scryptCostOf(hash), 131072)
  assert.equal(auth.needsScryptRehash({ password_hash: hash }), false)

  const oldSalt = "salt_legacy_cost"
  const key = await new Promise((resolve, reject) => {
    require("node:crypto").scrypt(
      password,
      oldSalt,
      64,
      { N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024 },
      (err, derived) => (err ? reject(err) : resolve(derived)),
    )
  })
  const oldHash = `scrypt$16384$8$1$${Buffer.from(oldSalt, "utf8").toString("base64")}$${key.toString("hex")}`
  assert.equal(await auth.verifyPassword({ password_salt: oldSalt, password_hash: oldHash }, password), true)
  assert.equal(auth.needsScryptRehash({ password_hash: oldHash }), true)
})

test("breached-password lookup only sends the SHA-1 prefix and fails open", async () => {
  const crypto = require("node:crypto")
  const password = "CorrectHorseBatteryStaple2026!"
  const digest = crypto.createHash("sha1").update(password, "utf8").digest("hex").toUpperCase()
  const requested = []
  const pwned = loadModule("server/_lib/pwned.ts", {}, {
    fetch: async (url, init) => {
      requested.push({ url: String(url), headers: init?.headers })
      return { ok: true, text: async () => `0000000000000000000000000000000000A:1\r\n${digest.slice(5)}:42\r\n` }
    },
  })

  assert.equal(await pwned.isPasswordBreached(password), true)
  assert.equal(await pwned.isPasswordBreached("Not-A-Breached-Password-2026"), false)
  assert.equal(requested[0].url, `https://api.pwnedpasswords.com/range/${digest.slice(0, 5)}`)
  assert.equal(requested[0].headers["Add-Padding"], "true")
  assert.ok(!requested[0].url.includes(digest.slice(5)), "the full hash never leaves the server")

  const offline = loadModule("server/_lib/pwned.ts", {}, { fetch: async () => { throw new Error("offline") } })
  assert.equal(await offline.isPasswordBreached(password), false, "a failed check never blocks the password")

  const refused = loadModule("server/_lib/pwned.ts", {}, { fetch: async () => ({ ok: false, text: async () => "" }) })
  assert.equal(await refused.isPasswordBreached(password), false)
})

test("sign-up refuses a password found in a breach", async () => {
  let queried = 0
  const handler = loadModule("server/auth/register.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ email: "person@company.com", password: "BreachedPassword2026!" }),
      queryAuthoritative: async () => { queried++; return [] },
    },
    "../_lib/auth.ts": {},
    "../_lib/mail.ts": { verificationMailConfigured: () => true, sendVerificationEmail: async () => {} },
    "../_lib/pwned.ts": { isPasswordBreached: async () => true },
  })
  const res = { statusCode: 200, body: null }
  await handler({ method: "POST" }, res)

  assert.equal(res.statusCode, 400)
  assert.equal(res.body.code, "breached_password")
  assert.equal(queried, 0, "no account row is written for a breached password")
})

test("a sign-in from a new device sends one alert", async () => {
  const sent = []
  const handler = loadModule("server/auth/login.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => { res.statusCode = status; res.body = payload },
      readBody: async () => ({ email: ACCOUNT.email, password: "Password2026!" }),
    },
    "../_lib/auth.ts": {
      authenticatePassword: async () => ({
        status: "ok",
        user: { ...ACCOUNT, provider: "email" },
        token: "t",
        expiresAt: new Date(),
        newDevice: true,
        deviceIp: "203.0.113.9",
        deviceLabel: "Firefox on Linux",
      }),
    },
    "../_lib/mail.ts": { sendLoginAlertEmail: async (to, input) => { sent.push({ to, input }); return true } },
  })
  const res = { statusCode: 200, body: null }
  await handler({ method: "POST", headers: {} }, res)

  assert.equal(res.statusCode, 200)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].to, ACCOUNT.email)
  assert.equal(sent[0].input.ip, "203.0.113.9")
})

// --- Pro device limit ---

const DEVICE_PASSWORD = "DeviceLimitPassword2026!"

async function proPasswordUser() {
  const helper = authHarness({})
  const salt = helper.generateSalt()
  return {
    password: DEVICE_PASSWORD,
    user: {
      ...ACCOUNT,
      subscription_tier: "pro",
      pro_status: "active",
      pro_expires_at: null,
      password_salt: salt,
      password_hash: await helper.hashPasswordScrypt(DEVICE_PASSWORD, salt),
    },
  }
}

function seenDevice(id, hash, label) {
  const now = new Date().toISOString()
  return {
    id,
    device_hash: hash,
    device_label: label,
    masked_ip: "203.0.113.•",
    first_seen_at: now,
    last_seen_at: now,
  }
}

test("a Pro account's third device is offered a replacement instead of a session", async () => {
  const { password, user } = await proPasswordUser()
  const headers = {
    "x-masterfile-device": "device-c-abcdef1234567890",
    "user-agent": "Mozilla/5.0 Chrome/120 Windows",
  }
  const calls = []
  const devices = [
    seenDevice("dev_a", "hash-a", "Chrome · Windows"),
    seenDevice("dev_b", "hash-b", "Safari · iPhone"),
  ]
  const auth = authHarness({
    transact: async (fn) => fn(async (sql, params) => {
      calls.push({ sql, params })
      return sql.includes("for update") ? [user] : []
    }),
    queryAuthoritative: async (sql, params) => {
      calls.push({ sql, params })
      return sql.includes("from login_devices") ? devices : []
    },
  })

  const result = await auth.authenticatePassword(user.email, password, { headers })

  assert.equal(result.status, "device_limit")
  assert.deepEqual(
    result.devices.map((device) => device.label),
    ["Chrome · Windows", "Safari · iPhone"],
  )
  assert.ok(result.devices.every((device) => !("device_hash" in device)))
  assert.ok(calls.every((call) => !call.sql.includes("insert into sessions")))
  assert.ok(calls.every((call) => !call.sql.includes("insert into login_devices")))
  const list = calls.find((call) => call.sql.includes("from login_devices"))
  assert.match(list.sql, /make_interval\(days => \$2\)/, "quiet devices release their slot after 30 days")
  assert.deepEqual(Array.from(list.params), [user.id, 30])
})

test("a recognised device signs in normally even when both Pro slots are taken", async () => {
  const { password, user } = await proPasswordUser()
  const headers = { "x-masterfile-device": "device-a-abcdef1234567890" }
  const knownHash = authHarness({}).loginDeviceInfo({ headers }).hash
  const calls = []
  const auth = authHarness({
    transact: async (fn) => fn(async (sql, params) => {
      calls.push({ sql, params })
      return sql.includes("for update") ? [user] : []
    }),
    queryAuthoritative: async (sql, params) => {
      calls.push({ sql, params })
      if (sql.includes("from login_devices")) {
        return [
          seenDevice("dev_a", knownHash, "Chrome · Windows"),
          seenDevice("dev_b", "hash-b", "Safari · iPhone"),
        ]
      }
      if (sql.includes("insert into login_devices")) return [{ is_new: false }]
      return []
    },
  })

  const result = await auth.authenticatePassword(user.email, password, { headers })

  assert.equal(result.status, "ok")
  assert.equal(result.newDevice, false)
  assert.ok(calls.some((call) => call.sql.includes("insert into sessions")))
})

test("choosing a device to replace signs that machine out and completes the sign-in", async () => {
  const { password, user } = await proPasswordUser()
  const headers = { "x-masterfile-device": "device-c-abcdef1234567890" }
  const newHash = authHarness({}).loginDeviceInfo({ headers }).hash
  const calls = []
  const auth = authHarness({
    transact: async (fn) => fn(async (sql, params) => {
      calls.push({ sql, params })
      return sql.includes("for update") ? [user] : []
    }),
    queryAuthoritative: async (sql, params) => {
      calls.push({ sql, params })
      if (sql.includes("from login_devices")) {
        return [
          seenDevice("dev_a", "hash-a", "Chrome · Windows"),
          seenDevice("dev_b", "hash-b", "Safari · iPhone"),
        ]
      }
      if (sql.includes("information_schema")) return [{ one: 1 }]
      if (sql.includes("insert into login_devices")) return [{ is_new: true }]
      return []
    },
  })

  const result = await auth.authenticatePassword(
    user.email,
    password,
    { headers },
    { removeDeviceId: "dev_a" },
  )

  assert.equal(result.status, "ok")
  assert.equal(result.newDevice, true)
  const deletion = calls.find((call) => call.sql.includes("delete from login_devices"))
  assert.deepEqual(Array.from(deletion.params), [user.id, "dev_a"])
  const revoke = calls.find(
    (call) => call.sql.includes("update sessions set revoked_at") && call.sql.includes("device_hash"),
  )
  assert.deepEqual(Array.from(revoke.params), [user.id, "hash-a"])
  const insert = calls.find((call) => call.sql.includes("insert into sessions"))
  assert.match(insert.sql, /device_hash/, "the new session is tied to this device")
  assert.equal(insert.params[3], newHash)
})

test("standard accounts are never capped by device count", async () => {
  const helper = authHarness({})
  const salt = helper.generateSalt()
  const user = {
    ...ACCOUNT,
    password_salt: salt,
    password_hash: await helper.hashPasswordScrypt(DEVICE_PASSWORD, salt),
  }
  const headers = { "x-masterfile-device": "device-z-abcdef1234567890" }
  const auth = authHarness({
    transact: async (fn) => fn(async (sql) => (sql.includes("for update") ? [user] : [])),
    queryAuthoritative: async (sql) => {
      if (sql.includes("from login_devices")) {
        return [1, 2, 3, 4, 5].map((index) => seenDevice(`dev_${index}`, `h${index}`, `Device ${index}`))
      }
      if (sql.includes("insert into login_devices")) return [{ is_new: true }]
      return []
    },
  })

  const result = await auth.authenticatePassword(user.email, DEVICE_PASSWORD, { headers })

  assert.equal(result.status, "ok")
})

test("the devices endpoint lists recognisable devices and removes one", async () => {
  const removed = []
  const handler = loadModule("server/auth/devices.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => {
        res.statusCode = status
        res.body = payload
      },
      readBody: async () => ({ deviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }),
    },
    "../_lib/auth.ts": {
      PRO_DEVICE_LIMIT: 2,
      requireActiveUser: async () => ({ ...ACCOUNT, subscription_tier: "pro", pro_status: "active" }),
      listLoginDevices: async () => [
        seenDevice("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "hash-a", "Chrome · Windows"),
        seenDevice("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "hash-current", "Safari · iPhone"),
      ],
      loginDeviceInfo: () => ({ hash: "hash-current", ip: "203.0.113.9", device: "ua", label: "Safari · iPhone" }),
      removeLoginDevice: async (userId, deviceId, currentHash) => {
        removed.push({ userId, deviceId, currentHash })
        return "removed"
      },
    },
    "../_lib/entitlements.ts": { proIsActive: () => true },
  })

  const listRes = { statusCode: 200, body: null }
  await handler({ method: "GET", headers: {} }, listRes)
  assert.equal(listRes.statusCode, 200)
  assert.equal(listRes.body.pro, true)
  assert.equal(listRes.body.limit, 2)
  assert.equal(listRes.body.devices.length, 2)
  assert.equal(listRes.body.devices[1].current, true)
  assert.ok(listRes.body.devices.every((device) => !("device_hash" in device)))

  const removeRes = { statusCode: 200, body: null }
  await handler({ method: "POST", headers: {} }, removeRes)
  assert.equal(removeRes.statusCode, 200)
  assert.deepEqual(removed, [{ userId: ACCOUNT.id, deviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", currentHash: "hash-current" }])
})

