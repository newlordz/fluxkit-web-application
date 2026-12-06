const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadProviders(db) {
  const filePath = path.resolve("server/_lib/providers.ts")
  const raw = fs.readFileSync(filePath, "utf8")
  const code = ts.transpileModule(raw, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const wrapper = `(function (exports, require, module, __filename, __dirname) {\n${code}\n})`
  const compiled = vm.runInThisContext(wrapper, { filename: filePath })
  const mod = { exports: {} }
  compiled(mod.exports, (id) => {
    if (id === "./db.ts") return db
    return require(id)
  }, mod, filePath, path.dirname(filePath))
  return mod.exports
}

function reservationDb({ monthlyQuota = 250, accounts = null, fail = false, seedUser = "seed" } = {}) {
  const usage = []
  const updates = []
  const statements = []
  let queue = Promise.resolve()
  let nextId = 1
  // Several rows can share one provider; rotation hands each call to the first
  // account that still has quota left this month.
  const pool =
    accounts ??
    (monthlyQuota === null ? [] : [{ id: "ilovepdf-cloud", monthlyQuota, used: 0 }])

  for (const account of pool) {
    for (let i = 0; i < (account.used || 0); i++) {
      usage.push({
        id: String(nextId++),
        apiKeyId: account.id,
        tool: "seed",
        userId: seedUser,
        status: "success",
        createdAt: new Date(),
      })
    }
  }

  const sql = async (text, params = []) => {
    statements.push({ text, params })
    if (/pg_advisory_xact_lock/.test(text)) return []
    if (/select id, monthly_quota/.test(text)) {
      return pool.map((account) => ({
        id: account.id,
        monthly_quota: account.monthlyQuota,
      }))
    }
    if (/date_trunc\('month'/.test(text)) {
      return [
        {
          used: usage.filter((row) => row.apiKeyId === params[0]).length,
        },
      ]
    }
    if (/api_key_id = any\(\$1(::text\[\])?\) and user_id = \$2/.test(text)) {
      return [
        {
          used: usage.filter(
            (row) => params[0].includes(row.apiKeyId) && row.userId === params[1],
          ).length,
        },
      ]
    }
    if (/api_key_id = any\(\$1(::text\[\])?\) and created_at >= \$2/.test(text)) {
      return [
        {
          used: usage.filter(
            (row) => params[0].includes(row.apiKeyId) && row.createdAt >= params[1],
          ).length,
        },
      ]
    }
    if (/where api_key_id = \$1 and created_at >= \$2/.test(text)) {
      return [{ used: usage.filter((row) => row.createdAt >= params[1]).length }]
    }
    if (/user_id = \$2 and created_at >= \$3/.test(text)) {
      return [{ used: usage.filter((row) => row.userId === params[1] && row.createdAt >= params[2]).length }]
    }
    if (/insert into api_usage/.test(text)) {
      const row = {
        id: String(nextId++),
        apiKeyId: params[0],
        tool: params[1],
        userId: params[2],
        status: "error",
        createdAt: new Date(),
      }
      usage.push(row)
      return [{ id: row.id }]
    }
    throw new Error(`unexpected SQL: ${text}`)
  }

  const db = {
    query: async (text) => {
      if (/select k\.monthly_quota/.test(text)) {
        return pool.map((account) => ({
          monthly_quota: account.monthlyQuota,
          used: usage.filter((row) => row.apiKeyId === account.id).length,
        }))
      }
      return []
    },
    queryAuthoritative: async (text, params) => {
      updates.push({ text, params })
      return []
    },
    transact: async (fn) => {
      if (fail) throw new Error("database unavailable")
      const run = queue.then(() => fn(sql))
      queue = run.catch(() => {})
      return run
    },
  }

  return { providers: loadProviders(db), usage, updates, statements }
}

const since = new Date("2026-11-28T00:00:00.000Z")

test("provider quota: concurrent anonymous reservations serialize and only three succeed", async () => {
  const { providers, usage, statements } = reservationDb()
  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      providers.reserveApiCall("ilovepdf", "officepdf", "anon:visitor", { since, dailyLimit: 3 }),
    ),
  )

  assert.equal(results.filter((result) => result.ok).length, 3)
  assert.equal(results.filter((result) => !result.ok && result.reason === "daily_limit").length, 2)
  assert.equal(usage.length, 3)
  assert.ok(usage.every((row) => row.status === "error"))
  assert.equal(statements.filter((statement) => /pg_advisory_xact_lock/.test(statement.text)).length, 5)
})

test("provider quota: concurrent reservations cannot exceed the monthly quota", async () => {
  const { providers, usage } = reservationDb({ monthlyQuota: 2 })
  const results = await Promise.all(
    Array.from({ length: 4 }, (_, index) =>
      providers.reserveApiCall("ilovepdf", "officepdf", `member-${index}`, {}),
    ),
  )

  assert.equal(results.filter((result) => result.ok).length, 2)
  assert.equal(results.filter((result) => !result.ok && result.reason === "quota_exhausted").length, 2)
  assert.equal(usage.length, 2)
  assert.ok(results.filter((result) => result.ok).every((result) => result.providerKeyId === "ilovepdf-cloud"))
})

test("provider quota: the service-wide daily cap holds under concurrency", async () => {
  const { providers, usage } = reservationDb()
  const results = await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      providers.reserveApiCall("google", "image-to-excel", `member-${index}`, {
        since,
        serviceDailyLimit: 2,
      }),
    ),
  )

  assert.equal(results.filter((result) => result.ok).length, 2)
  assert.equal(results.filter((result) => !result.ok && result.reason === "daily_limit" && result.scope === "service").length, 3)
  assert.equal(usage.length, 2)
})

test("provider credentials: a reservation resolves credentials only from its enabled key", async () => {
  const calls = []
  const db = {
    query: async (text, params) => {
      calls.push({ text, params })
      return [{ secret: "secret-for-reserved-key" }]
    },
  }
  const providers = loadProviders(db)

  assert.equal(
    await providers.getProviderSecretByKeyId("unitprovider", "apiKey", "reserved-key"),
    "secret-for-reserved-key",
  )
  assert.match(calls[0].text, /where id = \$1 and provider = \$2 and enabled/)
  assert.deepEqual(calls[0].params, ["reserved-key", "unitprovider"])
})

test("provider quota: a completed attempt updates its reserved row instead of double-counting", async () => {
  const { providers, usage, updates } = reservationDb()
  const reservation = await providers.reserveApiCall("ilovepdf", "officepdf", "member-1", {})
  assert.equal(reservation.ok, true)

  await providers.completeApiCall(reservation.usageId, "success")

  assert.equal(usage.length, 1)
  assert.equal(updates.length, 1)
  assert.match(updates[0].text, /update api_usage set status = \$2 where id = \$1/)
  assert.deepEqual(updates[0].params, [reservation.usageId, "success"])
})

test("provider quota: a database failure refuses the call rather than spending unaccounted quota", async () => {
  const { providers } = reservationDb({ fail: true })
  const result = await providers.reserveApiCall("ilovepdf", "officepdf", "anon:visitor", { since, dailyLimit: 3 })
  assert.deepEqual(result, { ok: false, reason: "unavailable" })
})

test("provider quota: a second account absorbs calls once the first is spent", async () => {
  const { providers, usage } = reservationDb({
    accounts: [
      { id: "ocr-account-1", monthlyQuota: 2, used: 2 },
      { id: "ocr-account-2", monthlyQuota: 3, used: 0 },
    ],
  })

  const result = await providers.reserveApiCall("ocrspace", "ocr", "member-1", {})

  assert.equal(result.ok, true)
  assert.equal(result.providerKeyId, "ocr-account-2")
  assert.equal(usage.filter((row) => row.apiKeyId === "ocr-account-2").length, 1)
})

test("provider quota: quota_exhausted only once every account is spent", async () => {
  const { providers, usage } = reservationDb({
    accounts: [
      { id: "ocr-account-1", monthlyQuota: 2, used: 2 },
      { id: "ocr-account-2", monthlyQuota: 1, used: 1 },
    ],
  })

  const result = await providers.reserveApiCall("ocrspace", "ocr", "member-1", {})

  assert.deepEqual(result, { ok: false, reason: "quota_exhausted" })
  assert.equal(usage.length, 3)
})

test("provider quota: an unlimited account keeps the pool open", async () => {
  const { providers } = reservationDb({
    accounts: [
      { id: "ocr-account-1", monthlyQuota: 1, used: 1 },
      { id: "ocr-account-2", monthlyQuota: 0, used: 0 },
    ],
  })

  const result = await providers.reserveApiCall("ocrspace", "ocr", "member-1", {})

  assert.equal(result.ok, true)
  assert.equal(result.providerKeyId, "ocr-account-2")
})

test("provider quota: the visitor daily cap spans every account of a provider", async () => {
  const { providers, usage, statements } = reservationDb({
    accounts: [
      { id: "ocr-account-1", monthlyQuota: 100, used: 2 },
      { id: "ocr-account-2", monthlyQuota: 100, used: 1 },
    ],
    seedUser: "anon:visitor",
  })

  const result = await providers.reserveApiCall("ocrspace", "ocr", "anon:visitor", {
    since,
    dailyLimit: 3,
  })

  assert.deepEqual(result, { ok: false, reason: "daily_limit", scope: "user" })
  assert.equal(usage.length, 3)
  assert.ok(
    statements.some((statement) => /any\(\$1/.test(statement.text)),
    "the daily cap must be counted across the provider's accounts",
  )
})

test("provider quota: the provider counts as spent only when all accounts are spent", async () => {
  const open = reservationDb({
    accounts: [
      { id: "ocr-account-1", monthlyQuota: 2, used: 2 },
      { id: "ocr-account-2", monthlyQuota: 3, used: 0 },
    ],
  })
  assert.equal(await open.providers.isProviderOutOfQuota("ocrspace"), false)

  const spent = reservationDb({
    accounts: [
      { id: "ocr-account-1", monthlyQuota: 2, used: 2 },
      { id: "ocr-account-2", monthlyQuota: 3, used: 3 },
    ],
  })
  assert.equal(await spent.providers.isProviderOutOfQuota("ocrspace"), true)

  const unlimited = reservationDb({
    accounts: [
      { id: "ocr-account-1", monthlyQuota: 2, used: 2 },
      { id: "ocr-account-2", monthlyQuota: 0, used: 0 },
    ],
  })
  assert.equal(await unlimited.providers.isProviderOutOfQuota("ocrspace"), false)
})
