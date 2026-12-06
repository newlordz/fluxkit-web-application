import type { ServerResponse } from "node:http"
import { cors, json, queryAuthoritative, type ApiRequest } from "../_lib/db.ts"
import { requireAdmin } from "../_lib/auth.ts"
import { backupFileName, buildDump, collectBackupTables } from "../_lib/backupDump.ts"

// Admin-only full data dump, streamed as a .sql download. Free-plan Supabase
// keeps no automatic backups; this is the on-demand counterpart to
// `npm run db:backup`, built from the same generator.
export default async function handler(req: ApiRequest, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  if (req.method !== "GET" && req.method !== "POST") {
    return json(res, 405, { ok: false, error: "Method not allowed" })
  }

  const actor = await requireAdmin(req)
  if (!actor) return json(res, 403, { ok: false, error: "Administrator sign-in required" })

  try {
    const tables = await collectBackupTables(queryAuthoritative)
    if (tables.length === 0) {
      return json(res, 500, { ok: false, error: "No tables found in the public schema" })
    }

    const generatedAt = new Date()
    const dump = buildDump({ generatedAt, tables })
    const rowCount = tables.reduce((total, table) => total + (table.rows?.length || 0), 0)

    res.statusCode = 200
    res.setHeader("Content-Type", "application/sql; charset=utf-8")
    res.setHeader("Content-Disposition", `attachment; filename="${backupFileName(generatedAt)}"`)
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Backup-Rows", String(rowCount))
    res.end(dump)
  } catch (error: any) {
    json(res, 500, { ok: false, error: error?.message || "Backup failed" })
  }
}
