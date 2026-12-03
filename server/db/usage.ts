import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, query } from "../_lib/db.ts"
import { requireAdmin } from "../_lib/auth.ts"

interface KeyRow {
  id: string
  name: string
  provider: string
  priority: number
  enabled: boolean
  monthly_quota: number
  status: string
  is_free_tier: boolean
  used_this_month: number
  anonymous_this_month: number
}

interface ToolRow {
  provider: string
  tool: string
  calls: number
  anonymous: number
  failed: number
}

interface HistoryRow {
  provider: string
  month: string
  calls: number
}

interface ClockRow {
  days_elapsed: number
  days_in_month: number
  month_start: string
}

// A provider is billed in whole provider calls, which is exactly what the quota
// gate counts, so the view reports calls and never converts them to credits.
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  if (req.method !== "GET") return json(res, 405, { ok: false, error: "Method not allowed" })

  const actor = await requireAdmin(req)
  if (!actor) return json(res, 401, { ok: false, error: "Administrator sign-in required" })

  try {
    const [keys, tools, history, clockRows] = await Promise.all([
      query<KeyRow>(
        `select k.id, k.name, k.provider, k.priority, k.enabled, k.monthly_quota,
                k.status, k.is_free_tier,
                (select count(*)::int from api_usage u
                  where u.api_key_id = k.id
                    and u.created_at >= date_trunc('month', now())) as used_this_month,
                (select count(*)::int from api_usage u
                  where u.api_key_id = k.id
                    and u.created_at >= date_trunc('month', now())
                    and u.user_id is null) as anonymous_this_month
           from api_keys k
          order by k.priority asc, k.name asc`,
      ),
      query<ToolRow>(
        `select k.provider, u.tool,
                count(*)::int as calls,
                count(*) filter (where u.user_id is null)::int as anonymous,
                count(*) filter (where u.status <> 'success')::int as failed
           from api_usage u
           join api_keys k on k.id = u.api_key_id
          where u.created_at >= date_trunc('month', now())
          group by k.provider, u.tool
          order by calls desc`,
      ),
      query<HistoryRow>(
        `select k.provider,
                to_char(date_trunc('month', u.created_at), 'YYYY-MM') as month,
                count(*)::int as calls
           from api_usage u
           join api_keys k on k.id = u.api_key_id
          where u.created_at >= date_trunc('month', now()) - interval '5 months'
          group by 1, 2
          order by 2 asc`,
      ),
      query<ClockRow>(
        `select extract(day from now())::int as days_elapsed,
                extract(day from date_trunc('month', now()) + interval '1 month' - interval '1 day')::int as days_in_month,
                to_char(date_trunc('month', now()), 'YYYY-MM-DD') as month_start`,
      ),
    ])

    const clock = clockRows[0] || { days_elapsed: 1, days_in_month: 30, month_start: "" }

    const months: string[] = []
    for (let offset = 5; offset >= 0; offset -= 1) {
      const d = new Date(`${clock.month_start}T00:00:00Z`)
      d.setUTCMonth(d.getUTCMonth() - offset)
      months.push(d.toISOString().slice(0, 7))
    }

    const byProvider = new Map<
      string,
      {
        id: string
        name: string
        provider: string
        priority: number
        enabled: boolean
        monthlyQuota: number
        status: string
        isFreeTier: boolean
        usedThisMonth: number
        anonymousThisMonth: number
      }
    >()

    for (const key of keys) {
      const existing = byProvider.get(key.provider)
      if (existing) {
        existing.usedThisMonth += key.used_this_month
        existing.anonymousThisMonth += key.anonymous_this_month
        continue
      }
      // The quota gate reads the lowest-priority enabled key, so that row is the
      // one whose limit governs the provider.
      byProvider.set(key.provider, {
        id: key.id,
        name: key.name,
        provider: key.provider,
        priority: key.priority,
        enabled: key.enabled,
        monthlyQuota: key.monthly_quota,
        status: key.status,
        isFreeTier: key.is_free_tier,
        usedThisMonth: key.used_this_month,
        anonymousThisMonth: key.anonymous_this_month,
      })
    }

    const toolsByProvider = new Map<string, ToolRow[]>()
    for (const row of tools) {
      const list = toolsByProvider.get(row.provider) || []
      list.push(row)
      toolsByProvider.set(row.provider, list)
    }

    const historyByProvider = new Map<string, HistoryRow[]>()
    for (const row of history) {
      const list = historyByProvider.get(row.provider) || []
      list.push(row)
      historyByProvider.set(row.provider, list)
    }

    const providers = Array.from(byProvider.values())
      .map((entry) => {
        const quota = entry.monthlyQuota > 0 ? entry.monthlyQuota : null
        const percentUsed = quota ? Math.round((entry.usedThisMonth / quota) * 100) : null
        const rowHistory = historyByProvider.get(entry.provider) || []
        return {
          ...entry,
          quota,
          remaining: quota === null ? null : Math.max(0, quota - entry.usedThisMonth),
          percentUsed,
          exhausted: quota !== null && entry.usedThisMonth >= quota,
          projectedCalls:
            clock.days_elapsed > 0
              ? Math.round((entry.usedThisMonth / clock.days_elapsed) * clock.days_in_month)
              : entry.usedThisMonth,
          byTool: (toolsByProvider.get(entry.provider) || []).map((row) => ({
            tool: row.tool,
            calls: row.calls,
            anonymous: row.anonymous,
            failed: row.failed,
          })),
          history: months.map((month) => ({
            month,
            calls: rowHistory.find((h) => h.month === month)?.calls ?? 0,
          })),
        }
      })
      .sort((a, b) => b.usedThisMonth - a.usedThisMonth || a.priority - b.priority)

    const totalCallsThisMonth = providers.reduce((sum, p) => sum + p.usedThisMonth, 0)
    const anonymousCallsThisMonth = providers.reduce((sum, p) => sum + p.anonymousThisMonth, 0)
    const remainingCalls = providers.reduce((sum, p) => sum + (p.remaining ?? 0), 0)

    return json(res, 200, {
      ok: true,
      monthStart: clock.month_start,
      daysElapsed: clock.days_elapsed,
      daysInMonth: clock.days_in_month,
      months,
      providers,
      totals: {
        calls: totalCallsThisMonth,
        anonymous: anonymousCallsThisMonth,
        remaining: remainingCalls,
        nearQuota: providers.filter(
          (p) => p.enabled && p.percentUsed !== null && p.percentUsed >= 70,
        ).length,
        exhausted: providers.filter((p) => p.enabled && p.exhausted).length,
      },
    })
  } catch (err: any) {
    console.error("Provider usage read failed", err)
    return json(res, 500, { ok: false, error: "Could not read provider usage" })
  }
}
