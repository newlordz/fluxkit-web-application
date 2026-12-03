const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const ts = require("typescript")
const vm = require("node:vm")

const ENV_KEYS = ["RESEND_API_KEY", "PASSWORD_RESET_FROM_EMAIL", "BULK_LETTERS_FROM_EMAIL"]

function withEnv(values, fn) {
  const saved = {}
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
  Object.assign(process.env, values)
  const restore = () => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  }
  return Promise.resolve(fn()).finally(restore)
}

/** Loads a fresh copy of server/_lib/mail.ts so its module cache starts empty. */
function loadMail({ rows = [], authoritative = [], fetchImpl = null } = {}) {
  const filename = path.resolve("server/_lib/mail.ts")
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText

  const queries = []
  const exports = {}
  vm.runInNewContext(
    code,
    {
      module: { exports },
      exports,
      require: (id) => {
        if (id === "./db.ts") {
          return {
            query: async (sql, params) => {
              queries.push({ sql, params })
              return rows
            },
            queryAuthoritative: async (sql, params) => {
              authoritative.push({ sql, params })
              // Mirror the upsert so the read-back after saving sees the new row.
              if (sql.includes("insert into api_keys") && params.length >= 3) {
                rows = params[3] === false ? [] : [{ secret: params[1], endpoint: params[2] }]
              }
              return []
            },
          }
        }
        return require(id)
      },
      fetch: fetchImpl || (async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) })),
      AbortSignal,
      process,
      console,
    },
    { filename },
  )
  return { mod: exports, queries, authoritative }
}

test("mail config is null when neither env nor the database has one", async () => {
  await withEnv({}, async () => {
    const { mod } = loadMail({ rows: [] })
    assert.equal(await mod.resolveMailConfig(), null)
    assert.equal(await mod.passwordRecoveryConfigured(), false)
  })
})

test("mail config falls back to the admin-saved database row", async () => {
  await withEnv({}, async () => {
    const { mod } = loadMail({
      rows: [{ secret: "re_stored", endpoint: "letters@gpha.com.gh" }],
    })
    const config = await mod.resolveMailConfig()
    assert.equal(config.apiKey, "re_stored")
    assert.equal(config.fromEmail, "letters@gpha.com.gh")
    assert.equal(config.source, "database")
    assert.equal(await mod.verificationMailConfigured(), true)
  })
})

test("environment variables still win over the database row", async () => {
  await withEnv({ RESEND_API_KEY: "re_env", PASSWORD_RESET_FROM_EMAIL: "no-reply@gpha.com.gh" }, async () => {
    const { mod } = loadMail({
      rows: [{ secret: "re_stored", endpoint: "letters@gpha.com.gh" }],
    })
    const config = await mod.resolveMailConfig()
    assert.equal(config.apiKey, "re_env")
    assert.equal(config.fromEmail, "no-reply@gpha.com.gh")
    assert.equal(config.source, "env")
  })
})

test("stored keys are reused when saving without a new one", async () => {
  await withEnv({}, async () => {
    const { mod, authoritative } = loadMail({
      rows: [{ secret: "re_existing", endpoint: "old@gpha.com.gh" }],
    })
    const saved = await mod.saveMailConfig({ fromEmail: "Letters@GPHA.com.gh" })
    assert.equal(saved.fromEmail, "letters@gpha.com.gh")
    assert.equal(authoritative.at(-1).params[1], "re_existing")
    assert.equal(authoritative.at(-1).params[2], "letters@gpha.com.gh")
    assert.equal(authoritative.at(-1).params[3], true)
  })
})

test("saving without any key on file is rejected", async () => {
  await withEnv({}, async () => {
    const { mod } = loadMail({ rows: [] })
    await assert.rejects(mod.saveMailConfig({ fromEmail: "letters@gpha.com.gh" }), /API key/)
  })
})

test("resend key validation checks the verified domain", async () => {
  await withEnv({}, async () => {
    const good = loadMail({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            { name: "GPHA.com.gh", status: "verified" },
            { name: "pending.example", status: "pending" },
          ],
        }),
      }),
    })
    const ok = await good.mod.validateResendCredentials("re_key", "letters@gpha.com.gh")
    assert.equal(ok.ok, true)
    assert.deepEqual(ok.verifiedDomains, ["gpha.com.gh"])

    const unverified = await good.mod.validateResendCredentials("re_key", "letters@example.com")
    assert.equal(unverified.ok, false)
    assert.match(unverified.error, /has not verified example\.com/)

    const rejected = loadMail({
      fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }),
    })
    const bad = await rejected.mod.validateResendCredentials("re_bad", "letters@gpha.com.gh")
    assert.equal(bad.ok, false)
    assert.match(bad.error, /rejected/)

    const testSender = loadMail({
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
    })
    const dev = await testSender.mod.validateResendCredentials("re_key", "onboarding@resend.dev")
    assert.equal(dev.ok, true)
    assert.equal(dev.testDomain, true)
  })
})
