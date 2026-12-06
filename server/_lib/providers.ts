import { query, queryAuthoritative, transact } from "./db.ts"

// Provider credentials resolve server-side only. A browser-supplied key is never
// trusted: it would let anyone route usage (and cost) through this project's quota.
const cache = new Map<string, { value: unknown; expiresAt: number }>()
const CACHE_MS = 60_000

export async function getProviderSecret(
  provider: string,
  field: "apiKey" | "clientSecret",
  envNames: string[] = [],
): Promise<string> {
  const derived = `${provider.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_${field === "apiKey" ? "API_KEY" : "CLIENT_SECRET"}`
  for (const name of [...envNames, derived]) {
    const value = process.env[name] || process.env[`VITE_${name}`]
    if (value) return value
  }

  const cacheKey = `${provider}:${field}`
  const hit = cache.get(cacheKey)
  if (hit && hit.expiresAt > Date.now()) return hit.value as string

  const column = field === "apiKey" ? "api_key_secret" : "client_secret"
  const rows = await query<{ secret: string | null }>(
    `select ${column} as secret
       from api_keys
      where provider = $1 and enabled
      order by priority asc
      limit 1`,
    [provider],
  )
  const value = rows[0]?.secret ?? ""
  cache.set(cacheKey, { value, expiresAt: Date.now() + CACHE_MS })
  return value
}

export async function getProviderSecretByKeyId(
  provider: string,
  field: "apiKey" | "clientSecret",
  keyId: string,
  envNames: string[] = [],
): Promise<string> {
  const derived = `${provider.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_${field === "apiKey" ? "API_KEY" : "CLIENT_SECRET"}`
  for (const name of [...envNames, derived]) {
    const value = process.env[name] || process.env[`VITE_${name}`]
    if (value) return value
  }

  const column = field === "apiKey" ? "api_key_secret" : "client_secret"
  const rows = await query<{ secret: string | null }>(
    `select ${column} as secret
       from api_keys
      where id = $1 and provider = $2 and enabled
      limit 1`,
    [keyId, provider],
  )
  return rows[0]?.secret ?? ""
}

export async function getAdobeCredentials(providerKeyId?: string): Promise<{ clientId: string; clientSecret: string }> {
  const resolve = (field: "apiKey" | "clientSecret", envNames: string[]) =>
    providerKeyId
      ? getProviderSecretByKeyId("adobe", field, providerKeyId, envNames)
      : getProviderSecret("adobe", field, envNames)
  const [clientId, clientSecret] = await Promise.all([
    resolve("apiKey", ["ADOBE_CLIENT_ID"]),
    resolve("clientSecret", ["ADOBE_CLIENT_SECRET"]),
  ])
  return { clientId, clientSecret }
}

export async function getILovePdfCredentials(providerKeyId?: string): Promise<{ publicKey: string; secretKey: string }> {
  const resolve = (field: "apiKey" | "clientSecret", envNames: string[]) =>
    providerKeyId
      ? getProviderSecretByKeyId("ilovepdf", field, providerKeyId, envNames)
      : getProviderSecret("ilovepdf", field, envNames)
  const [publicKey, secretKey] = await Promise.all([
    resolve("apiKey", ["ILOVEPDF_PUBLIC_KEY"]),
    resolve("clientSecret", ["ILOVEPDF_SECRET_KEY"]),
  ])
  return { publicKey, secretKey }
}

export interface CustomApiRow {
  id: string
  endpoint: string | null
  apiKey: string
  monthlyQuota: number
  enabled: boolean
}

/**
 * Operator-connected rows are looked up by id because several of them may share
 * the "custom" provider. Only rows the admin actually enabled are dispatchable.
 */
export async function getCustomApiRow(id: string): Promise<CustomApiRow | null> {
  const rows = await query<{
    id: string
    endpoint: string | null
    secret: string | null
    monthly_quota: number
    enabled: boolean
  }>(
    `select id, endpoint, api_key_secret as secret, monthly_quota, enabled
       from api_keys
      where id = $1 and provider = 'custom'
      limit 1`,
    [id],
  )
  const row = rows[0]
  if (!row) return null
  return {
    id: String(row.id),
    endpoint: row.endpoint,
    apiKey: row.secret ?? "",
    monthlyQuota: Number(row.monthly_quota || 0),
    enabled: row.enabled === true,
  }
}

export type CallOutcome = "success" | "error"

export type ApiCallReservation =
  | { ok: true; usageId: string; providerKeyId: string }
  | { ok: false; reason: "daily_limit"; scope?: "user" | "service" }
  | { ok: false; reason: "quota_exhausted" | "unavailable" }

type ReservationOptions = { since?: Date; dailyLimit?: number; serviceDailyLimit?: number }
type TransactionSql = Parameters<Parameters<typeof transact>[0]>[0]

/**
 * Reserve against one explicit pool row. Operator-connected APIs are dispatched
 * by row id, so provider-level "first enabled row" selection would charge the
 * wrong key whenever an operator keeps several of them in the same pool.
 */
export async function reserveApiCallForKey(
  keyId: string,
  tool: string,
  userId: string,
  options: ReservationOptions,
): Promise<ApiCallReservation> {
  try {
    return await transact(async (sql) => {
      await sql(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `masterfilepro:api-quota:key:${keyId}`,
      ])
      const keys = await sql<{ id: string; monthly_quota: number }>(
        `select id, monthly_quota from api_keys where id = $1 and enabled`,
        [keyId],
      )
      const key = keys[0]
      if (!key) return { ok: false, reason: "unavailable" }
      return reserveForKey(sql, key, tool, userId, options)
    })
  } catch {
    return { ok: false, reason: "unavailable" }
  }
}

/**
 * Reserve a provider call before any upload leaves the server. The transaction
 * lock makes the monthly quota and optional visitor cap hold under concurrency.
 *
 * One provider may hold several operator accounts. They drain in priority
 * order, so a second account adds its own monthly quota to the pool instead of
 * being ignored, and a reserved row's id tells the proxy which key to use.
 */
export async function reserveApiCall(
  provider: string,
  tool: string,
  userId: string,
  options: ReservationOptions,
): Promise<ApiCallReservation> {
  try {
    return await transact(async (sql) => {
      await sql(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `masterfilepro:api-quota:${provider}`,
      ])

      const keys = await sql<{ id: string; monthly_quota: number }>(
        `select id, monthly_quota
           from api_keys
          where provider = $1 and enabled
          order by priority asc`,
        [provider],
      )
      if (keys.length === 0) return { ok: false, reason: "unavailable" }

      // The visitor cap is per tool, not per credential; counting it across the
      // provider's accounts stops a second account from multiplying the cap.
      if (options.since) {
        const keyIds = keys.map((key) => key.id)
        if (options.dailyLimit) {
          const rows = await sql<{ used: number }>(
            `select count(*)::int as used
               from api_usage
              where api_key_id = any($1::text[]) and user_id = $2 and created_at >= $3`,
            [keyIds, userId, options.since],
          )
          if (Number(rows[0]?.used || 0) >= options.dailyLimit) {
            return { ok: false, reason: "daily_limit", scope: "user" }
          }
        }
        if (options.serviceDailyLimit) {
          const rows = await sql<{ used: number }>(
            `select count(*)::int as used
               from api_usage
              where api_key_id = any($1::text[]) and created_at >= $2`,
            [keyIds, options.since],
          )
          if (Number(rows[0]?.used || 0) >= options.serviceDailyLimit) {
            return { ok: false, reason: "daily_limit", scope: "service" }
          }
        }
      }

      for (const key of keys) {
        const monthly = await sql<{ used: number }>(
          `select count(*)::int as used
             from api_usage
            where api_key_id = $1 and created_at >= date_trunc('month', now())`,
          [key.id],
        )
        const spent =
          key.monthly_quota > 0 &&
          Number(monthly[0]?.used || 0) >= key.monthly_quota
        if (spent) continue
        return reserveForKey(sql, key, tool, userId, options)
      }

      return { ok: false, reason: "quota_exhausted" }
    })
  } catch {
    return { ok: false, reason: "unavailable" }
  }
}

async function reserveForKey(
  sql: TransactionSql,
  key: { id: string; monthly_quota: number },
  tool: string,
  userId: string,
  options: ReservationOptions,
): Promise<ApiCallReservation> {
  const monthly = await sql<{ used: number }>(
    `select count(*)::int as used
       from api_usage
      where api_key_id = $1 and created_at >= date_trunc('month', now())`,
    [key.id],
  )
  if (key.monthly_quota > 0 && Number(monthly[0]?.used || 0) >= key.monthly_quota) {
    return { ok: false, reason: "quota_exhausted" }
  }

  if (options.since && options.dailyLimit) {
    const daily = await sql<{ used: number }>(
      `select count(*)::int as used
         from api_usage
        where api_key_id = $1 and user_id = $2 and created_at >= $3`,
      [key.id, userId, options.since],
    )
    if (Number(daily[0]?.used || 0) >= options.dailyLimit) {
      return { ok: false, reason: "daily_limit", scope: "user" }
    }
  }

  if (options.since && options.serviceDailyLimit) {
    const serviceDaily = await sql<{ used: number }>(
      `select count(*)::int as used
         from api_usage
        where api_key_id = $1 and created_at >= $2`,
      [key.id, options.since],
    )
    if (Number(serviceDaily[0]?.used || 0) >= options.serviceDailyLimit) {
      return { ok: false, reason: "daily_limit", scope: "service" }
    }
  }

  const inserted = await sql<{ id: string }>(
    `insert into api_usage (api_key_id, tool, user_id, status)
     values ($1, $2, $3, 'error')
     returning id`,
    [key.id, tool, userId],
  )
  if (!inserted[0]) return { ok: false, reason: "unavailable" }
  return { ok: true, usageId: String(inserted[0].id), providerKeyId: key.id }
}

export async function completeApiCall(usageId: string, status: CallOutcome): Promise<void> {
  try {
    await queryAuthoritative(`update api_usage set status = $2 where id = $1`, [usageId, status])
  } catch {
    // The reserved attempt still counts if its final status cannot be written.
  }
}

/** Append-only ledger insert; monthly totals derive from this, never from a stored counter. */
export async function recordApiCall(
  provider: string,
  tool: string,
  userId: string | null,
  status: CallOutcome,
): Promise<void> {
  try {
    await query(
      `insert into api_usage (api_key_id, tool, user_id, status)
       select k.id, $2, $3, $4
         from api_keys k
        where k.provider = $1 and k.enabled
          and (k.monthly_quota = 0 or coalesce((
                select count(*) from api_usage u
                 where u.api_key_id = k.id
                   and u.created_at >= date_trunc('month', now())
              ), 0) < k.monthly_quota)
        order by k.priority asc
        limit 1`,
      [provider, tool, userId, status],
    )
  } catch {
    // Usage accounting must never fail a user's document job.
  }
}

/** Quota check against the ledger for the current calendar month. */
export async function isProviderOutOfQuota(provider: string): Promise<boolean> {
  const rows = await query<{ monthly_quota: number; used: number }>(
    `select k.monthly_quota,
            coalesce((select count(*)::int from api_usage u
                       where u.api_key_id = k.id and u.created_at >= date_trunc('month', now())), 0) as used
       from api_keys k
      where k.provider = $1 and k.enabled
      order by k.priority asc`,
    [provider],
  )
  if (rows.length === 0) return false
  // A provider is only spent once every account sharing it is spent; an
  // unlimited account (quota 0) keeps the pool open.
  return rows.every(
    (row) => Number(row.monthly_quota) > 0 && Number(row.used) >= Number(row.monthly_quota),
  )
}

export async function countApiUsage(
  provider: string,
  options: { since: Date; tool?: string; userId?: string },
): Promise<number> {
  const conditions = ["k.provider = $1", "u.created_at >= $2"]
  const params: any[] = [provider, options.since]
  if (options.tool) {
    params.push(options.tool)
    conditions.push(`u.tool = $${params.length}`)
  }
  if (options.userId) {
    params.push(options.userId)
    conditions.push(`u.user_id = $${params.length}`)
  }
  const rows = await query<{ count: number }>(
    `select count(*)::int as count
       from api_usage u
       join api_keys k on k.id = u.api_key_id
      where ${conditions.join(" and ")}`,
    params,
  )
  return Number(rows[0]?.count || 0)
}

export interface GatewayConfig {
  secretKey: string
  publicKey: string
  currency: string
  mode: string
}

/** Payment gateway credentials come from the gateways table or the environment, never from the client. */
export async function getGatewayConfig(
  id: string,
  envSecretNames: string[] = [],
): Promise<GatewayConfig> {
  const cacheKey = `gateway:${id}`
  const hit = cache.get(cacheKey)
  if (hit && hit.expiresAt > Date.now()) return hit.value as GatewayConfig

  const [row] = await query<any>(
    `select secret_key, public_key, currency, mode from payment_gateways where id = $1`,
    [id],
  )

  let secretKey = row?.secret_key || ""
  for (const name of envSecretNames) {
    if (process.env[name]) {
      secretKey = process.env[name] as string
      break
    }
  }

  const config: GatewayConfig = {
    secretKey,
    publicKey: row?.public_key || "",
    currency: row?.currency || "GHS",
    mode: row?.mode || "test",
  }
  cache.set(cacheKey, { value: config, expiresAt: Date.now() + CACHE_MS })
  return config
}
