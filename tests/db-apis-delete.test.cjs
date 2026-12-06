const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

// The API vault hard-deletes custom rows and extra accounts of a built-in
// provider, but never the last account of a provider. These tests pin the auth,
// the guard and the audit trail without touching Postgres.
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
    vm.runInNewContext(
      code,
      {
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
        setTimeout,
        clearTimeout,
        console,
      },
      { filename: file },
    )
    return exports.default || exports
  }
  return load(fullPath)
}

function fakeRes() {
  const headers = {}
  return {
    statusCode: 200,
    body: "",
    setHeader(name, value) {
      headers[String(name).toLowerCase()] = String(value)
    },
    getHeader(name) {
      return headers[String(name).toLowerCase()]
    },
    end(chunk) {
      this.body = chunk === undefined ? "" : String(chunk)
    },
  }
}

function buildHandler({ actor, rows, body }) {
  const executed = []
  const json = (res, status, payload) => {
    res.statusCode = status
    res.setHeader("Content-Type", "application/json")
    res.end(JSON.stringify(payload))
  }
  const sql = async (text, params = []) => {
    executed.push({ text: String(text), params })
    const trimmed = String(text).trim()
    if (/^select provider, name/i.test(trimmed) || /^select .*from api_keys where id/i.test(trimmed)) {
      const row = rows.find((r) => r.id === params[0])
      return row ? [{ provider: row.provider, name: row.name }] : []
    }
    if (/select count\(\*\)::int as count from api_keys where provider/i.test(trimmed)) {
      return [{ count: rows.filter((r) => r.provider === params[0]).length }]
    }
    return []
  }
  const handler = loadModule("server/db/apis.ts", {
    "../_lib/auth.ts": { requireAdmin: async () => actor },
    "../_lib/db.ts": {
      cors: () => {},
      json,
      query: async (text) => {
        if (/from api_keys k/i.test(String(text))) {
          return rows.filter((r) => !executed.some((e) => /^delete from api_keys/i.test(e.text) && e.params[0] === r.id))
        }
        return []
      },
      readBody: async () => body,
      redactSecret: (value) => (value ? "••••••••" : null),
      transact: async (fn) => fn(sql),
    },
  })
  return { handler, executed, fakeRes }
}

async function call({ actor, rows, body, method = "DELETE" }) {
  const { handler, executed } = buildHandler({ actor, rows, body })
  const res = fakeRes()
  await handler({ method, headers: {} }, res)
  return { res, executed, payload: JSON.parse(res.body || "{}") }
}

const builtin = { id: "ocr-space-api", name: "OCR.space Free Cloud OCR", provider: "ocrspace", priority: 1, enabled: true }
const custom = { id: "custom-1", name: "My OCR", provider: "custom", priority: 2, enabled: true }

test("Vault delete: requires an administrator session", async () => {
  const { res } = await call({ actor: null, rows: [custom], body: { id: "custom-1" } })
  assert.equal(res.statusCode, 401)
})

test("Vault delete: sub-admins cannot remove providers", async () => {
  const { res } = await call({ actor: { id: "sub", role: "sub-admin" }, rows: [custom], body: { id: "custom-1" } })
  assert.equal(res.statusCode, 403)
})

test("Vault delete: the last account of a built-in provider is disable-only", async () => {
  const { res, executed, payload } = await call({
    actor: { id: "root", role: "admin" },
    rows: [builtin],
    body: { id: "ocr-space-api" },
  })
  assert.equal(res.statusCode, 400)
  assert.match(payload.error, /only account/i)
  assert.match(payload.error, /disable/i)
  assert.equal(executed.some((e) => /^delete from api_keys/i.test(e.text)), false)
})

test("Vault delete: a duplicate account of a built-in provider can be removed", async () => {
  const second = {
    id: "ocrspace-2",
    name: "OCR.space Free Cloud OCR · 2",
    provider: "ocrspace",
    priority: 2,
    enabled: true,
  }
  const { res, executed, payload } = await call({
    actor: { id: "root", role: "admin" },
    rows: [builtin, second],
    body: { id: "ocrspace-2" },
  })
  assert.equal(res.statusCode, 200)
  assert.equal(payload.ok, true)
  assert.equal(payload.apis.some((a) => a.id === "ocrspace-2"), false)
  const del = executed.find((e) => /^delete from api_keys/i.test(e.text))
  assert.equal(del.params[0], "ocrspace-2")
})

test("Vault delete: unknown ids answer 404", async () => {
  const { res } = await call({ actor: { id: "root", role: "admin" }, rows: [custom], body: { id: "nope" } })
  assert.equal(res.statusCode, 404)
})

test("Vault delete: custom rows are removed and audited", async () => {
  const { res, executed, payload } = await call({
    actor: { id: "root", role: "admin" },
    rows: [custom, builtin],
    body: { id: "custom-1" },
  })
  assert.equal(res.statusCode, 200)
  assert.equal(payload.ok, true)
  assert.equal(payload.apis.some((a) => a.id === "custom-1"), false)
  const del = executed.find((e) => /^delete from api_keys/i.test(e.text))
  assert.ok(del)
  assert.equal(del.params[0], "custom-1")
  const audit = executed.find((e) => /insert into audit_log/i.test(e.text))
  assert.ok(audit)
  assert.equal(audit.params[1], "api_pool.delete")
})
