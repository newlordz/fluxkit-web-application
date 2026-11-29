const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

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
    }, { filename: file })
    return exports.default || exports
  }
  return load(fullPath)
}

function makeRes() {
  return { statusCode: 200, body: null }
}

const policy = loadModule("server/_lib/emailPolicy.ts")

test("known disposable inboxes are blocked, including provider subdomains", () => {
  assert.equal(policy.isDisposableEmailAddress("someone@mailinator.com"), true)
  assert.equal(policy.isDisposableEmailAddress("someone@anything.mailinator.com"), true)
  assert.equal(policy.isDisposableEmailAddress(" Mixed.Case@10MinuteMail.com "), true)
  assert.equal(policy.isDisposableEmailAddress("someone@guerrillamailblock.com"), true)
})

test("ordinary mailboxes and lookalike domains are not blocked", () => {
  assert.equal(policy.isDisposableEmailAddress("person@gmail.com"), false)
  assert.equal(policy.isDisposableEmailAddress("person@company.co.uk"), false)
  assert.equal(policy.isDisposableEmailAddress("person@notmailinator.com"), false)
  assert.equal(policy.isDisposableEmailAddress("person@mailinator.example.com"), false)
})

test("one inbox maps to one throttle subject across tags and Google dots", () => {
  assert.equal(policy.canonicalAuthSubject("Some.One+promo@gmail.com"), "someone@gmail.com")
  assert.equal(policy.canonicalAuthSubject("some.one+other@googlemail.com"), "someone@googlemail.com")
  assert.equal(policy.canonicalAuthSubject("User+tag@outlook.com"), "user@outlook.com")
  assert.equal(policy.canonicalAuthSubject("first.last@example.com"), "first.last@example.com")
})

test("registration refuses a disposable address before touching the database", async () => {
  let queried = false
  const db = {
    cors: () => {},
    json: (res, status, payload) => {
      res.statusCode = status
      res.body = payload
    },
    readBody: async (req) => req.body ?? null,
    queryAuthoritative: async () => {
      queried = true
      return []
    },
  }
  const register = loadModule("server/auth/register.ts", {
    "../_lib/db.ts": db,
    "../_lib/auth.ts": {
      createSession: async () => ({ token: "t", expiresAt: new Date() }),
      createVerificationCode: async () => "123456",
      generateSalt: () => "salt",
      hashPasswordScrypt: async () => "hash",
    },
    "../_lib/mail.ts": {
      verificationMailConfigured: () => true,
      sendVerificationEmail: async () => {},
    },
  })
  const res = makeRes()
  await register({
    method: "POST",
    body: { name: "Visitor", email: "visitor@mailinator.com", password: "StrongPassword2026!" },
  }, res)

  assert.equal(res.statusCode, 400)
  assert.equal(res.body.code, "disposable_email")
  assert.equal(queried, false)
})

test("registration still accepts a permanent address", async () => {
  const calls = []
  const db = {
    cors: () => {},
    json: (res, status, payload) => {
      res.statusCode = status
      res.body = payload
    },
    readBody: async (req) => req.body ?? null,
    queryAuthoritative: async (sql, params) => {
      calls.push(sql)
      if (/insert into users/i.test(sql)) return [{ id: params[0] }]
      return [{
        id: params[0],
        email: "person@company.com",
        name: "Person",
        role: "user",
        subscription_tier: "standard",
        pro_status: "none",
        unlocked_tools: [],
      }]
    },
  }
  const register = loadModule("server/auth/register.ts", {
    "../_lib/db.ts": db,
    "../_lib/auth.ts": {
      createSession: async () => ({ token: "t", expiresAt: new Date() }),
      createVerificationCode: async () => "123456",
      generateSalt: () => "salt",
      hashPasswordScrypt: async () => "hash",
    },
    "../_lib/mail.ts": {
      verificationMailConfigured: () => true,
      sendVerificationEmail: async () => {},
    },
  })
  const res = makeRes()
  await register({
    method: "POST",
    body: { name: "Person", email: "person@company.com", password: "StrongPassword2026!" },
  }, res)

  assert.equal(res.statusCode, 201)
  assert.equal(res.body.ok, true)
  assert.equal(calls.length, 2)
})

test("password reset stays neutral and sends nothing to a disposable inbox", async () => {
  let sent = 0
  let queried = false
  const reset = loadModule("server/auth/reset-request.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: (res, status, payload) => {
        res.statusCode = status
        res.body = payload
      },
      readBody: async (req) => req.body ?? null,
      queryAuthoritative: async () => {
        queried = true
        return []
      },
    },
    "../_lib/auth.ts": { createResetCode: async () => "123456" },
    "../_lib/mail.ts": {
      passwordRecoveryConfigured: () => true,
      sendPasswordResetEmail: async () => {
        sent++
      },
    },
  })
  const res = makeRes()
  await reset({
    method: "POST",
    body: { email: "gone@yopmail.com" },
  }, res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.ok, true)
  assert.match(res.body.message, /If that address is registered/)
  assert.equal(sent, 0)
  assert.equal(queried, false)
})
