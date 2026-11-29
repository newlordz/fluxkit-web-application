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

function reservationDb({ monthlyQuota = 250, fail = false } = {}) {
  const usage = []
  const updates = []
  const statements = []
  let queue = Promise.resolve()
  let nextId = 1

  const sql = async (text, params = []) => {
    statements.push({ text, params })
    if (/pg_advisory_xact_lock/.test(text)) return []
    if (/select id, monthly_quota/.test(text)) {
      return monthlyQuota === null ? [] : [{ id: "ilovepdf-cloud", monthly_quota: monthlyQuota }]
    }
    if (/date_trunc\('month'/.test(text)) return [{ used: usage.length }]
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
    query: async () => [],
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
