import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, query, readBody, redactSecret, transact } from "../_lib/db.ts"
import { requireAdmin } from "../_lib/auth.ts"

interface PoolRow {
  id: string
  name: string
  provider: string
  category: string | null
  priority: number
  enabled: boolean
  description: string | null
  dashboard_url: string | null
  api_key_secret: string | null
  client_secret: string | null
  endpoint: string | null
  monthly_quota: number
  status: string
  is_free_tier: boolean
  free_credit_reset_day: number
  used_this_month: number | null
}

function toClientShape(row: PoolRow) {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    category: row.category,
    priority: row.priority,
    enabled: row.enabled,
    description: row.description,
    dashboardUrl: row.dashboard_url,
    // Credentials stay server-side; the proxies resolve them by provider.
    apiKey: redactSecret(row.api_key_secret),
    clientSecret: redactSecret(row.client_secret),
    endpoint: row.endpoint,
    monthlyQuota: row.monthly_quota,
    usedThisMonth: row.used_this_month ?? 0,
    status: row.status,
    isFreeTier: row.is_free_tier,
    freeCreditResetDay: row.free_credit_reset_day,
  }
}

const SELECT_POOL = `
  select k.id, k.name, k.provider, k.category, k.priority, k.enabled, k.description,
         k.dashboard_url, k.api_key_secret, k.client_secret, k.endpoint, k.monthly_quota,
         k.status, k.is_free_tier, k.free_credit_reset_day,
         (select count(*)::int from api_usage u
           where u.api_key_id = k.id and u.created_at >= date_trunc('month', now())) as used_this_month
    from api_keys k`

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})

  try {
    if (req.method === "GET") {
      // Which providers are enabled, their quotas and burn-down is operator data.
      const actor = await requireAdmin(req)
      if (!actor) return json(res, 401, { ok: false, error: "Administrator sign-in required" })

      const rows = await query<PoolRow>(`${SELECT_POOL} order by k.priority asc`)
      return json(res, 200, { ok: true, apis: rows.map(toClientShape), active: true })
    }

    if (req.method === "POST" || req.method === "PUT") {
      // Writes previously accepted any caller's payload; they need a real session now.
      const actor = await requireAdmin(req)
      if (!actor) return json(res, 401, { ok: false, error: "Administrator sign-in required" })
      if (actor.role !== "admin") {
        return json(res, 403, { ok: false, error: "Root administrator access is required to change provider credentials." })
      }

      const body = await readBody(req, 1024 * 1024)
      const incoming = Array.isArray(body?.apis) ? body.apis : null

      if (!incoming) {
        return json(res, 400, { ok: false, error: "Invalid payload: apis array required" })
      }

      await transact(async (sql) => {
        for (const api of incoming) {
          if (!api?.id || !api?.provider) continue
          // Empty and masked values both mean "leave the stored secret alone".
          // Admins hydrate the form from redacted rows, so a blank field must
          // never null out a live credential.
          const nextSecret = (value: unknown) =>
            typeof value === "string" &&
            value.trim() &&
            !value.includes("••••")
              ? value.trim()
              : null

          await sql(
            `insert into api_keys
               (id, name, provider, category, priority, enabled, description, dashboard_url,
                api_key_secret, client_secret, endpoint, monthly_quota, status, is_free_tier,
                free_credit_reset_day, updated_at)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,now())
             on conflict (id) do update set
               name = excluded.name,
               provider = excluded.provider,
               category = excluded.category,
               priority = excluded.priority,
               enabled = excluded.enabled,
               description = excluded.description,
               dashboard_url = excluded.dashboard_url,
               api_key_secret = coalesce($16, api_keys.api_key_secret),
               client_secret = coalesce($17, api_keys.client_secret),
               endpoint = excluded.endpoint,
               monthly_quota = excluded.monthly_quota,
               status = excluded.status,
               is_free_tier = excluded.is_free_tier,
               free_credit_reset_day = excluded.free_credit_reset_day,
               updated_at = now()`,
            [
              String(api.id),
              String(api.name ?? api.id),
              String(api.provider),
              api.category ?? null,
              Number(api.priority ?? 1),
              api.enabled !== false,
              api.description ?? null,
              api.dashboardUrl ?? null,
              nextSecret(api.apiKey),
              nextSecret(api.clientSecret),
              api.endpoint ?? null,
              Number(api.monthlyQuota ?? 0),
              String(api.status ?? "active"),
              api.isFreeTier === true,
              Number(api.freeCreditResetDay ?? 1),
              nextSecret(api.apiKey),
              nextSecret(api.clientSecret),
            ],
          )
        }
      })

      await query(
        `insert into audit_log (actor_user_id, action, target, metadata) values ($1, $2, $3, $4)`,
        [actor.id, "api_pool.update", "api_keys", JSON.stringify({ count: incoming.length })],
      )

      const rows = await query<PoolRow>(`${SELECT_POOL} order by k.priority asc`)
      return json(res, 200, {
        ok: true,
        count: rows.length,
        persisted: true,
        apis: rows.map(toClientShape),
        message: "API pool saved to Postgres.",
      })
    }

    if (req.method === "DELETE") {
      const actor = await requireAdmin(req)
      if (!actor) return json(res, 401, { ok: false, error: "Administrator sign-in required" })
      if (actor.role !== "admin") {
        return json(res, 403, { ok: false, error: "Root administrator access is required to delete a provider." })
      }

      const body = await readBody(req, 64 * 1024)
      const id = typeof body?.id === "string" ? body.id.trim() : ""
      if (!id) return json(res, 400, { ok: false, error: "Invalid payload: id required" })

      let outcome: "missing" | "builtin" | "deleted" = "missing"
      let removedName = ""

      await transact(async (sql) => {
        const rows = await sql<{ provider: string; name: string }>(
          `select provider, name from api_keys where id = $1 for update`,
          [id],
        )
        if (rows.length === 0) return
        // A built-in provider's first account is only ever disabled: deleting it
        // would silently change failover behaviour the tools were designed
        // around. Extra accounts of the same provider are the operator's own
        // capacity and can be removed down to that last one.
        if (rows[0].provider !== "custom") {
          const siblings = await sql<{ count: number }>(
            `select count(*)::int as count from api_keys where provider = $1`,
            [rows[0].provider],
          )
          if (Number(siblings[0]?.count || 0) <= 1) {
            outcome = "builtin"
            return
          }
        }
        await sql(`delete from api_keys where id = $1`, [id])
        await sql(
          `insert into audit_log (actor_user_id, action, target, metadata) values ($1, $2, $3, $4)`,
          [actor.id, "api_pool.delete", "api_keys", JSON.stringify({ id, name: rows[0].name })],
        )
        outcome = "deleted"
        removedName = rows[0].name
      })

      if (outcome === "missing") return json(res, 404, { ok: false, error: "That provider is not in the pool." })
      if (outcome === "builtin") {
        return json(res, 400, {
          ok: false,
          error: "This is the only account for that provider, so it can be disabled but not deleted.",
        })
      }

      const rows = await query<PoolRow>(`${SELECT_POOL} order by k.priority asc`)
      return json(res, 200, {
        ok: true,
        removedId: id,
        message: `Removed ${removedName} from the pool.`,
        apis: rows.map(toClientShape),
      })
    }

    return json(res, 405, { ok: false, error: "Method not allowed" })
  } catch (err: any) {
    console.error("API vault request failed", err)
    return json(res, 500, { ok: false, error: "Internal server error" })
  }
}
