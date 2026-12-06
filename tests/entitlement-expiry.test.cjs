const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

const PAST = "2026-01-01T00:00:00.000Z"
const FUTURE = "2030-01-01T00:00:00.000Z"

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
  return {
    statusCode: 200,
    data: null,
    setHeader() {},
    getHeader() { return undefined },
    end(body) { this.data = body ? JSON.parse(body) : null; return this },
    json(data) { this.data = data; return this },
  }
}

const MEMBER = {
  id: "usr_member",
  email: "member@example.com",
  name: "Member",
  role: "user",
  subscription_tier: "standard",
  pro_status: "none",
  unlocked_tools: [],
  must_reset_password: false,
  email_verified: true,
}

function gatewayHarness(user) {
  const db = {
    queryAuthoritative: async (sql) => (/from tools/i.test(sql) ? [{ tier: "pro" }] : []),
    query: async () => { throw new Error("the fallback path must not grant tool access") },
    json: (res, status, data) => { res.statusCode = status; res.data = data; return res },
  }
  return loadModule("server/_lib/gateway.ts", {
    "./db.ts": db,
    "./auth.ts": { requireActiveUser: async () => user },
    "./providers.ts": { isProviderOutOfQuota: async () => false },
  })
}

test("gateway: an explicit tool unlock whose paid period ended is denied", async () => {
  const gateway = gatewayHarness({
    ...MEMBER,
    unlocked_tools: ["pdf-to-word"],
    unlock_expires_at: { "pdf-to-word": PAST },
  })
  const res = response()

  const allowed = await gateway.requireToolAccess(
    { ...MEMBER, unlocked_tools: ["pdf-to-word"], unlock_expires_at: { "pdf-to-word": PAST } },
    res,
    "pdf-to-word",
  )

  assert.equal(allowed, false)
  assert.equal(res.data.code, "tool_access_required")
})

test("gateway: a tool unlock with a future date still opens the tool", async () => {
  const gateway = gatewayHarness(null)
  const user = {
    ...MEMBER,
    unlocked_tools: ["pdf-to-word"],
    unlock_expires_at: { "pdf-to-word": FUTURE },
  }
  const res = response()

  assert.equal(await gateway.requireToolAccess(user, res, "pdf-to-word"), true)
})

test("gateway: a Pro subscription whose paid period ended is denied", async () => {
  const gateway = gatewayHarness(null)
  const user = {
    ...MEMBER,
    subscription_tier: "pro",
    pro_status: "active",
    pro_expires_at: PAST,
  }
  const res = response()

  assert.equal(await gateway.requireToolAccess(user, res, "pdf-to-word"), false)
  assert.equal(res.data.code, "tool_access_required")
})

test("gateway: a Pro subscription before its paid date is accepted", async () => {
  const gateway = gatewayHarness(null)
  const user = {
    ...MEMBER,
    subscription_tier: "pro",
    pro_status: "active",
    pro_expires_at: FUTURE,
  }

  assert.equal(await gateway.requireToolAccess(user, response(), "pdf-to-word"), true)
})

// ---------------------------------------------------------------------------
// Paystack settlement writes the paid period
// ---------------------------------------------------------------------------

const BUYER = { id: "usr_buyer", role: "user", email: "buyer@example.com" }
const PLAN_PRICE_USD = 4.99

function paystackHarness({ tool, chargeAmount, chargeCurrency = "USD", paymentAmount, existingUser = {} }) {
  const calls = []
  const sql = async (text, params = []) => {
    calls.push({ sql: String(text), params })
    if (/from payments/i.test(String(text)) && !/^update/i.test(String(text))) {
      return [{
        user_id: BUYER.id,
        email: BUYER.email,
        amount: paymentAmount,
        currency: chargeCurrency,
        tool,
        status: "pending",
      }]
    }
    if (/from tools where key/i.test(String(text))) return [{ price: PLAN_PRICE_USD }]
    if (/from users where id/i.test(String(text))) {
      return [{
        id: BUYER.id,
        email: BUYER.email,
        name: "Buyer",
        role: "user",
        subscription_tier: "pro",
        pro_status: "active",
        unlocked_tools: [tool],
        ...existingUser,
      }]
    }
    return []
  }
  const db = {
    cors() {},
    json: (res, status, data) => { res.statusCode = status; res.data = data; return res },
    readBody: async (req) => req.body ?? {},
    query: sql,
    queryAuthoritative: sql,
    transact: async (fn) => fn(sql),
  }
  const auth = {
    requireActiveUser: async () => BUYER,
    requireAdmin: async () => null,
    requireRole: async () => null,
    currentUser: async () => BUYER,
  }
  const providers = {
    getGatewayConfig: async () => ({ secretKey: "sk_test_entitlement_expiry" }),
    recordApiCall: async () => {},
    getProviderSecret: async () => "",
  }
  const fetchImpl = async () => ({
    status: 200,
    json: async () => ({
      status: true,
      data: {
        status: "success",
        amount: chargeAmount,
        currency: chargeCurrency,
        reference: "ref_expiry",
        customer: { email: BUYER.email },
      },
    }),
  })
  const handler = loadModule(
    "api/paystack.ts",
    { "../server/_lib/db.ts": db, "../server/_lib/auth.ts": auth, "../server/_lib/providers.ts": providers },
    { fetch: fetchImpl },
  )
  return { handler, calls }
}

async function verifyPurchase(options) {
  const { handler, calls } = paystackHarness(options)
  const req = {
    method: "GET",
    url: "/api/paystack",
    query: { action: "verify", reference: "ref_expiry" },
    headers: {},
  }
  const res = response()
  await handler(req, res)
  assert.equal(res.statusCode, 200, JSON.stringify(res.data))
  return calls
}

test("paystack: a monthly tool purchase expires in 30 days", async () => {
  const calls = await verifyPurchase({
    tool: "pdf-to-word",
    chargeAmount: 499,
    paymentAmount: 4.99,
  })

  const grant = calls.find((call) => /unlock_expires_at\s*=\s*jsonb_set/i.test(call.sql))
  assert.ok(grant, "the entitlement write records an expiry")
  assert.equal(grant.params[2], "30 days")
})

test("paystack: a yearly tool purchase (ten times the monthly price) expires in 365 days", async () => {
  const calls = await verifyPurchase({
    tool: "pdf-to-word",
    chargeAmount: 4990,
    paymentAmount: 49.9,
  })

  const grant = calls.find((call) => /unlock_expires_at\s*=\s*jsonb_set/i.test(call.sql))
  assert.equal(grant.params[2], "365 days")
})

test("paystack: a renewal extends from the later of now and the existing expiry", async () => {
  const calls = await verifyPurchase({
    tool: "pdf-to-word",
    chargeAmount: 499,
    paymentAmount: 4.99,
    existingUser: { unlock_expires_at: { "pdf-to-word": FUTURE } },
  })

  const grant = calls.find((call) => /unlock_expires_at\s*=\s*jsonb_set/i.test(call.sql))
  assert.match(grant.sql, /greatest\(now\(\), coalesce\(/i)
  assert.match(grant.sql, /unlock_expires_at\s*->>\s*\$2/i)
})

test("paystack: a monthly Pro purchase expires in 30 days", async () => {
  const calls = await verifyPurchase({
    tool: "pro-monthly",
    chargeAmount: 1900,
    paymentAmount: 19,
  })

  const grant = calls.find((call) => /pro_expires_at\s*=/i.test(call.sql))
  assert.ok(grant, "the Pro grant records an expiry")
  assert.equal(grant.params[1], "30 days")
  assert.match(grant.sql, /greatest\(now\(\), coalesce\(/i)
})

test("paystack: a yearly Pro purchase expires in 365 days", async () => {
  const calls = await verifyPurchase({
    tool: "pro-yearly",
    chargeAmount: 19000,
    paymentAmount: 190,
  })

  const grant = calls.find((call) => /pro_expires_at\s*=/i.test(call.sql))
  assert.equal(grant.params[1], "365 days")
})

// ---------------------------------------------------------------------------
// Session payload reflects only what is still paid for
// ---------------------------------------------------------------------------

function sessionPayload(user) {
  const db = {
    cors() {},
    json: (res, status, data) => { res.statusCode = status; res.data = data; return res },
  }
  const handler = loadModule("server/auth/session.ts", {
    "../_lib/db.ts": db,
    "../_lib/auth.ts": { currentUser: async () => user, revokeSession: async () => {} },
  })
  const res = response()
  return handler({ method: "GET", headers: {} }, res).then(() => res.data)
}

test("session: an expired tool unlock is not reported as active", async () => {
  const body = await sessionPayload({
    ...MEMBER,
    unlocked_tools: ["pdf-to-word", "merge-pdf"],
    unlock_expires_at: { "pdf-to-word": PAST, "merge-pdf": FUTURE },
  })

  assert.deepEqual(body.user.unlockedTools, ["merge-pdf"])
})

test("session: an ended Pro subscription is reported as ended", async () => {
  const body = await sessionPayload({
    ...MEMBER,
    subscription_tier: "pro",
    pro_status: "active",
    pro_expires_at: PAST,
  })

  assert.equal(body.user.subscriptionTier, "standard")
  assert.equal(body.user.proStatus, "none")
  assert.equal(body.user.proExpiresAt, PAST)
})

test("session: a live Pro subscription keeps its tier and reports the paid-until date", async () => {
  const body = await sessionPayload({
    ...MEMBER,
    subscription_tier: "pro",
    pro_status: "active",
    pro_expires_at: FUTURE,
  })

  assert.equal(body.user.subscriptionTier, "pro")
  assert.equal(body.user.proStatus, "active")
  assert.equal(body.user.proExpiresAt, FUTURE)
})
