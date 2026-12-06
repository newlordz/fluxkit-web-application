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

const jsonStub = (res, status, payload) => {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json")
  res.end(JSON.stringify(payload))
}

function schemaRunner(overrides = {}) {
  return async (text) => {
    if (overrides.throwAt && text.includes(overrides.throwAt)) throw new Error("database unavailable")
    if (text.includes("from pg_class")) {
      return [{ name: "payments" }, { name: "sessions" }, { name: "users" }]
    }
    if (text.includes("from pg_constraint")) {
      return [
        { child: "sessions", parent: "users" },
        { child: "payments", parent: "users" },
      ]
    }
    if (text.includes("information_schema.columns")) {
      return [
        { table_name: "payments", column_name: "id", is_serial: true },
        { table_name: "payments", column_name: "reference", is_serial: false },
        { table_name: "sessions", column_name: "token", is_serial: false },
        { table_name: "users", column_name: "id", is_serial: false },
        { table_name: "users", column_name: "email", is_serial: false },
      ]
    }
    if (/from "users"\) r/.test(text)) {
      return [{ rows: [{ id: "u1", email: "a@example.com" }] }]
    }
    if (/from "sessions"\) r/.test(text)) return [{ rows: [] }]
    if (/from "payments"\) r/.test(text)) {
      return [{ rows: [{ id: "1", reference: "ref-1" }] }]
    }
    throw new Error("Unexpected SQL: " + text)
  }
}

function loadHandler({ admin = { id: "root" }, runner = schemaRunner(), throwOnQuery = false } = {}) {
  return loadModule("server/db/backup.ts", {
    "../_lib/db.ts": {
      cors: () => {},
      json: jsonStub,
      queryAuthoritative: (text, params) =>
        throwOnQuery ? Promise.reject(new Error("database unavailable")) : runner(text, params),
    },
    "../_lib/auth.ts": { requireAdmin: async () => admin },
  })
}

test("E1: backup route rejects requests without an administrator session", async () => {
  const handler = loadHandler({ admin: null })
  const res = fakeRes()
  await handler({ method: "GET", headers: {}, url: "/api/db/backup" }, res)
  assert.equal(res.statusCode, 403)
  assert.match(res.body, /Administrator sign-in required/)
})

test("E2: backup route rejects unsupported methods", async () => {
  const handler = loadHandler()
  const res = fakeRes()
  await handler({ method: "DELETE", headers: {}, url: "/api/db/backup" }, res)
  assert.equal(res.statusCode, 405)
})

test("E3: an administrator receives the SQL dump as a dated attachment", async () => {
  const handler = loadHandler()
  const res = fakeRes()
  await handler({ method: "GET", headers: {}, url: "/api/db/backup" }, res)

  assert.equal(res.statusCode, 200)
  assert.match(res.getHeader("Content-Type"), /^application\/sql/)
  assert.match(
    res.getHeader("Content-Disposition"),
    /^attachment; filename="masterfilepro-\d{4}-\d{2}-\d{2}\.sql"$/,
  )
  assert.equal(res.getHeader("X-Backup-Rows"), "2")
  assert.match(res.body, /^-- MasterfilePro data backup/)
  assert.match(res.body, /begin;/)
  assert.match(res.body, /truncate table "users", "payments", "sessions" restart identity cascade;/)
  assert.match(res.body, /insert into "users" \("id", "email"\) values\n  \('u1', 'a@example\.com'\);/)
  assert.match(res.body, /insert into "payments"/)
  assert.match(res.body, /setval/)
  assert.match(res.body, /commit;/)
  assert.ok(!res.body.includes("postgres://"), "dump must never contain a connection string")
})

test("E4: a database failure becomes an admin-readable error, not a partial file", async () => {
  const handler = loadHandler({ throwOnQuery: true })
  const res = fakeRes()
  await handler({ method: "GET", headers: {}, url: "/api/db/backup" }, res)
  assert.equal(res.statusCode, 500)
  assert.match(res.body, /database unavailable/)
  assert.ok(!/insert into/.test(res.body))
})
