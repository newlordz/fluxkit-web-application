import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import {
  backupFileName,
  buildDump,
  collectBackupTables,
  orderTablesForRestore,
  renderTableData,
  sqlIdentifier,
  sqlLiteral,
  truncateStatement,
} from "../server/_lib/backupDump.ts"

// Free-plan Supabase keeps no automatic backups, so this writes a portable
// data-only dump next to the project. The schema lives in supabase/migrations;
// restoring means applying those migrations to a fresh project, then running
// the dump in the SQL editor.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const CA_PATH = path.join(ROOT, "server", "certs", "supabase-prod-ca-2021.crt")

function loadEnvFiles() {
  for (const file of [".env", ".env.local"]) {
    const full = path.join(ROOT, file)
    if (!fs.existsSync(full)) continue
    for (const line of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, "")
      }
    }
  }
}

async function main() {
  loadEnvFiles()
  const connectionString = process.env.SUPABASE_DB_URL
  if (!connectionString) {
    throw new Error("SUPABASE_DB_URL is not set in .env.local or .env")
  }

  const { default: pg } = await import("pg")
  const pool = new pg.Pool({
    connectionString,
    ssl: { ca: fs.readFileSync(CA_PATH, "utf8"), rejectUnauthorized: true },
    max: 1,
    connectionTimeoutMillis: 10000,
  })
  pool.on("error", () => {})

  try {
    const run = async (text, params) => (await pool.query(text, params)).rows
    const tables = await collectBackupTables(run)
    if (tables.length === 0) throw new Error("No tables found in the public schema")

    const generatedAt = new Date()
    const dump = buildDump({ generatedAt, tables })
    const outputDir = path.join(ROOT, "backups")
    fs.mkdirSync(outputDir, { recursive: true })
    const target = path.join(outputDir, backupFileName(generatedAt))
    const temp = `${target}.tmp`
    fs.writeFileSync(temp, dump, "utf8")
    fs.renameSync(temp, target)

    const sizeKb = (Buffer.byteLength(dump, "utf8") / 1024).toFixed(1)
    console.log(`Backup written: ${path.relative(ROOT, target)} (${sizeKb} KB)`)
    for (const table of tables) console.log(`  ${table.name}: ${table.rows.length} rows`)
    console.log("Restore: apply supabase/migrations to a new project, then run this file.")
  } finally {
    await pool.end().catch(() => {})
  }
}

export { backupFileName, buildDump, orderTablesForRestore, renderTableData, sqlIdentifier, sqlLiteral, truncateStatement }

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isDirectRun) {
  main().catch((error) => {
    console.error("Backup failed:", error?.message || error)
    process.exitCode = 1
  })
}
