// Shared by `npm run db:backup` and the admin download route. Free-plan Supabase
// keeps no automatic backups, so this emits a data-only SQL file: the schema
// lives in supabase/migrations, and every value is cast to text server-side so
// text[], jsonb, citext, timestamptz, boolean and numeric round-trip without
// per-column handling here.

export type BackupColumn = { name: string; serial: boolean }
export type BackupTable = { name: string; columns: BackupColumn[]; rows?: (string | null)[][] }
export type SqlRunner = (text: string, params?: any[]) => Promise<Record<string, any>[]>

const CHUNK_ROWS = 500

export function sqlIdentifier(name: string): string {
  return `"${String(name).replace(/"/g, '""')}"`
}

export function sqlLiteral(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL"
  return `'${String(value).replace(/'/g, "''")}'`
}

export function backupFileName(date: Date = new Date()): string {
  return `masterfilepro-${date.toISOString().slice(0, 10)}.sql`
}

export function orderTablesForRestore(
  names: string[],
  foreignKeys: { child: string; parent: string }[],
): string[] {
  const remaining = [...names]
  const done = new Set<string>()
  const ordered: string[] = []
  while (remaining.length > 0) {
    // Take the earliest table whose parents are done, one at a time, so the
    // input order survives wherever the dependencies allow it.
    const index = remaining.findIndex((table) =>
      foreignKeys
        .filter((fk) => fk.child === table && fk.parent !== table)
        .every((fk) => done.has(fk.parent) || !names.includes(fk.parent)),
    )
    if (index === -1) break
    ordered.push(remaining[index])
    done.add(remaining[index])
    remaining.splice(index, 1)
  }
  // A cycle (or self-reference) keeps its original order; every foreign key
  // here is checked per statement, not deferred.
  return [...ordered, ...remaining]
}

export function renderTableData({ name, columns, rows = [] }: BackupTable): string {
  const table = sqlIdentifier(name)
  if (rows.length === 0) return `-- ${table}: 0 rows\n`
  const columnList = columns.map((column) => sqlIdentifier(column.name)).join(", ")
  const statements = [`-- ${table}: ${rows.length} rows`]
  for (let start = 0; start < rows.length; start += CHUNK_ROWS) {
    const values = rows
      .slice(start, start + CHUNK_ROWS)
      .map((row) => `  (${row.map(sqlLiteral).join(", ")})`)
      .join(",\n")
    statements.push(`insert into ${table} (${columnList}) values\n${values};`)
  }
  return statements.join("\n") + "\n"
}

export function truncateStatement(tables: { name: string }[]): string {
  const names = tables.map((table) => sqlIdentifier(table.name)).join(", ")
  return `truncate table ${names} restart identity cascade;`
}

function sequenceResets({ name, columns }: BackupTable): string[] {
  const table = sqlIdentifier(name)
  return columns
    .filter((column) => column.serial)
    .map((column) => {
      const columnName = String(column.name).replace(/'/g, "''")
      return `select setval(pg_get_serial_sequence('${table}', '${columnName}'), coalesce((select max(${sqlIdentifier(column.name)}) from ${table}), 0) + 1, false);`
    })
}

export function buildDump({ generatedAt = new Date(), tables }: { generatedAt?: Date; tables: BackupTable[] }): string {
  const parts = [
    "-- MasterfilePro data backup",
    `-- Generated: ${generatedAt.toISOString()}`,
    "-- Restore: apply supabase/migrations to a fresh project, then run this file",
    "-- in the SQL editor as a single transaction (it truncates public tables).",
    "-- Contains personal data and password hashes: store it privately.",
    "",
    "begin;",
    "",
    truncateStatement(tables),
    "",
  ]
  for (const table of tables) parts.push(renderTableData(table))
  for (const table of tables) parts.push(...sequenceResets(table))
  parts.push("", "commit;", "")
  return parts.join("\n")
}

function stripSchema(name: string): string {
  return String(name).split(".").pop()!.replace(/^"|"$/g, "")
}

export async function readSchema(run: SqlRunner): Promise<BackupTable[]> {
  const tableRows = await run(
    `select c.relname as name
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname`,
  )
  const names = tableRows.map((row) => String(row.name))

  const fkRows = await run(
    `select conrelid::regclass::text as child, confrelid::regclass::text as parent
       from pg_constraint
      where contype = 'f' and connamespace = 'public'::regnamespace`,
  )
  const foreignKeys = fkRows.map((row) => ({
    child: stripSchema(row.child),
    parent: stripSchema(row.parent),
  }))

  const columnRows = await run(
    `select table_name, column_name,
            (column_default like 'nextval(%' or is_identity = 'YES') as is_serial
       from information_schema.columns
      where table_schema = 'public'
      order by table_name, ordinal_position`,
  )
  const columns = new Map<string, BackupColumn[]>()
  for (const row of columnRows) {
    const tableName = String(row.table_name)
    if (!columns.has(tableName)) columns.set(tableName, [])
    columns.get(tableName)!.push({ name: String(row.column_name), serial: Boolean(row.is_serial) })
  }

  const ordered = orderTablesForRestore(names, foreignKeys)
  return ordered.map((name) => ({ name, columns: columns.get(name) || [] }))
}

export async function readTableRows(run: SqlRunner, { name, columns }: BackupTable): Promise<(string | null)[][]> {
  const select = columns
    .map((column) => `${sqlIdentifier(column.name)}::text as ${sqlIdentifier(column.name)}`)
    .join(", ")
  const result = await run(
    `select coalesce(json_agg(r), '[]'::json) as rows
       from (select ${select} from ${sqlIdentifier(name)}) r`,
  )
  const rows = (result[0] as { rows?: any })?.rows
  if (!Array.isArray(rows)) return []
  return rows.map((row: Record<string, any>) =>
    columns.map((column) =>
      Object.prototype.hasOwnProperty.call(row, column.name) ? row[column.name] : null,
    ),
  )
}

export async function collectBackupTables(run: SqlRunner): Promise<BackupTable[]> {
  const tables = await readSchema(run)
  for (const table of tables) {
    table.rows = await readTableRows(run, table)
  }
  return tables
}
