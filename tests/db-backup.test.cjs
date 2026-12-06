const test = require("node:test")
const assert = require("node:assert/strict")

async function loadBackup() {
  return import("../scripts/backup-db.mjs")
}

function sampleTables() {
  return [
    {
      name: "users",
      columns: [{ name: "id", serial: false }, { name: "email", serial: false }, { name: "unlocked_tools", serial: false }],
      rows: [
        ["u1", "a@example.com", "{pdf-to-word}"],
        ["u2", "b's@example.com", "{}"],
      ],
    },
    {
      name: "payments",
      columns: [
        { name: "id", serial: true },
        { name: "reference", serial: false },
        { name: "metadata", serial: false },
      ],
      rows: [[1, "ref-1", '{"tool":"pdf-to-word"}']],
    },
    { name: "sessions", columns: [{ name: "token", serial: false }], rows: [] },
  ]
}

test("B1: sqlLiteral returns NULL for null and escapes quotes without mangling backslashes", async () => {
  const { sqlLiteral } = await loadBackup()
  assert.equal(sqlLiteral(null), "NULL")
  assert.equal(sqlLiteral(undefined), "NULL")
  assert.equal(sqlLiteral("it's"), "'it''s'")
  assert.equal(sqlLiteral("line1\nline2"), "'line1\nline2'")
  assert.equal(sqlLiteral("C:\\path"), "'C:\\path'")
})

test("B2: renderTableData writes escaped multi-row inserts", async () => {
  const { renderTableData } = await loadBackup()
  const users = sampleTables()[0]
  const sql = renderTableData(users)
  assert.match(sql, /insert into "users" \("id", "email", "unlocked_tools"\) values/)
  assert.match(sql, /\('u1', 'a@example\.com', '\{pdf-to-word\}'\)/)
  assert.match(sql, /\('u2', 'b''s@example\.com', '\{\}'\)/)
  assert.ok(!sql.includes("delete from"), "data dump must not delete rows")
})

test("B3: renderTableData emits no insert for an empty table", async () => {
  const { renderTableData } = await loadBackup()
  const sessions = sampleTables()[2]
  const sql = renderTableData(sessions)
  assert.ok(!/insert into/i.test(sql))
  assert.match(sql, /-- "sessions": 0 rows/)
})

test("B4: buildDump truncates every table, restores serial positions, and stays transactional", async () => {
  const { buildDump } = await loadBackup()
  const dump = buildDump({
    generatedAt: new Date("2026-12-05T13:45:01.000Z"),
    tables: sampleTables(),
  })
  assert.match(dump, /^-- MasterfilePro data backup/m)
  assert.match(dump, /Generated: 2026-12-05T13:45:01\.000Z/)
  assert.match(dump, /\nbegin;\n/)
  assert.match(dump, /truncate table "users", "payments", "sessions" restart identity cascade;/)
  assert.match(dump, /insert into "users"/)
  assert.match(dump, /insert into "payments"/)
  assert.match(
    dump,
    /select setval\(pg_get_serial_sequence\('"payments"', 'id'\), coalesce\(\(select max\("id"\) from "payments"\), 0\) \+ 1, false\);/,
  )
  assert.match(dump, /\ncommit;\n?$/)
})

test("B5: backupFileName is a dated, sortable .sql name", async () => {
  const { backupFileName } = await loadBackup()
  assert.equal(backupFileName(new Date("2026-12-05T23:59:00.000Z")), "masterfilepro-2026-12-05.sql")
})

test("B6: orderTablesForRestore puts referenced tables before their children and keeps the rest stable", async () => {
  const { orderTablesForRestore } = await loadBackup()
  const ordered = orderTablesForRestore(
    ["sessions", "payments", "users", "settings"],
    [
      { child: "sessions", parent: "users" },
      { child: "payments", parent: "users" },
    ],
  )
  assert.deepEqual(ordered, ["users", "sessions", "payments", "settings"])
})

test("B7: sqlIdentifier doubles embedded quotes", async () => {
  const { sqlIdentifier } = await loadBackup()
  assert.equal(sqlIdentifier("public"), '"public"')
  assert.equal(sqlIdentifier('we"ird'), '"we""ird"')
})
