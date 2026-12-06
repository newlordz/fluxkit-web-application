import { createHmac, timingSafeEqual } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, readBody, transact } from "../_lib/db.ts"
import { requireAdmin } from "../_lib/auth.ts"
import {
  isVisitId,
  parseFeedbackPayload,
  parseFunnelPayload,
  type FunnelStage,
} from "../../shared/insights.ts"

const predecessor: Partial<Record<FunnelStage, FunnelStage>> = {
  file_added: "tool_opened",
  result_ready: "file_added",
  download_started: "result_ready",
}

const VISIT_TOKEN_PATTERN = /^v1\.([0-9a-f-]{36})\.(\d{8})\.([A-Za-z0-9_-]+)$/i

type Sql = (text: string, params?: any[]) => Promise<any[]>

function insightsSecret(): string {
  const secret = process.env.INSIGHTS_SECRET || process.env.SUPABASE_DB_URL
  if (!secret) throw new Error("INSIGHTS_NOT_CONFIGURED")
  return secret
}

function requestIdentity(req: IncomingMessage): string {
  const forwarded = req.headers["x-vercel-forwarded-for"]
  const ip = String(forwarded || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 128)
  return createHmac("sha256", insightsSecret())
    .update(`insights:${ip}`)
    .digest("hex")
}

function visitTokenFor(visitId: string, identity: string): string {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "")
  const signature = createHmac("sha256", insightsSecret())
    .update(`visit:${visitId}:${identity}:${day}`)
    .digest("base64url")
  return `v1.${visitId}.${day}.${signature}`
}

function verifyVisitToken(token: string, identity: string): string | null {
  const match = VISIT_TOKEN_PATTERN.exec(token)
  if (!match) return null
  const [, visitId, day, signature] = match
  const currentDay = new Date().toISOString().slice(0, 10).replace(/-/g, "")
  if (day !== currentDay || !isVisitId(visitId)) return null
  const expected = visitTokenFor(visitId, identity).split(".")[3]
  const actualBuffer = Buffer.from(signature)
  const expectedBuffer = Buffer.from(expected)
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer)
    ? visitId
    : null
}

async function consumeInsightLimit(
  sql: Sql,
  scope: string,
  identity: string,
  limit: number,
): Promise<void> {
  const bucket = createHmac("sha256", insightsSecret())
    .update(`rate:${scope}:${identity}`)
    .digest("hex")
  const [row] = await sql(
    `with pruned as (
       delete from auth_rate_limits where window_started_at < now() - interval '1 day'
     )
     insert into auth_rate_limits (bucket, window_started_at, attempts)
     values ($1, now(), 1)
     on conflict (bucket) do update set
       attempts = case when auth_rate_limits.window_started_at <= now() - interval '1 day'
                       then 1 else auth_rate_limits.attempts + 1 end,
       window_started_at = case when auth_rate_limits.window_started_at <= now() - interval '1 day'
                                then now() else auth_rate_limits.window_started_at end
     returning attempts`,
    [bucket],
  )
  if (Number(row?.attempts || 0) > limit) throw new Error("RATE_LIMIT")
}

async function cleanExpiredInsights(sql: Sql): Promise<void> {
  await sql(`delete from funnel_events where created_at < now() - interval '90 days'`)
  await sql(`delete from product_feedback where created_at < now() - interval '90 days'`)
  await sql(`delete from site_visits where created_at < now() - interval '90 days'`)
}

function lastThirtyDays(): string[] {
  const today = new Date()
  const days: string[] = []
  for (let offset = 29; offset >= 0; offset -= 1) {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset))
    days.push(day.toISOString().slice(0, 10))
  }
  return days
}

function noStore(res: ServerResponse) {
  res.setHeader("Cache-Control", "no-store")
}

function isMissingInsightsSchema(error: unknown): boolean {
  return (
    (error as any)?.code === "42P01" &&
    /relation "(funnel_events|product_feedback|auth_rate_limits|site_visits)" does not exist/i.test(String((error as any)?.message || ""))
  )
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  noStore(res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "PATCH") {
    return json(res, 405, { ok: false, error: "Method not allowed" })
  }

  if (req.method === "GET") {
    const actor = await requireAdmin(req)
    if (!actor) return json(res, 403, { ok: false, error: "Administrator sign-in required" })

    const insightsRows = await Promise.all([
      transact(async (sql): Promise<Record<string, any>[]> =>
        sql(
          `select tool_id,
                  count(distinct visit_id) filter (where stage = 'tool_opened') as opened,
                  count(distinct visit_id) filter (where stage = 'file_added') as files_added,
                  count(distinct visit_id) filter (where stage = 'result_ready') as results,
                  count(distinct visit_id) filter (where stage = 'download_started') as downloads
             from funnel_events
            where created_at >= now() - interval '30 days'
            group by tool_id
            order by opened desc, tool_id`,
        ),
      ),
      transact(async (sql): Promise<Record<string, any>[]> =>
        sql(
          `select sentiment, count(*)::text as count
             from product_feedback
            where created_at >= now() - interval '30 days'
            group by sentiment`,
        ),
      ),
      transact(async (sql): Promise<Record<string, any>[]> =>
        sql(
          `select coalesce(tool_id, 'general') as tool_id,
                  count(*) filter (where sentiment = 'works-well')::text as works_well,
                  count(*) filter (where sentiment = 'could-be-easier')::text as could_be_easier,
                  count(*) filter (where sentiment = 'found-a-problem')::text as found_a_problem,
                  max(created_at) as latest_at
             from product_feedback
            where created_at >= now() - interval '30 days'
            group by coalesce(tool_id, 'general')
            order by count(*) filter (where sentiment = 'found-a-problem') desc, count(*) desc`,
        ),
      ).catch(() => []),
      transact(async (sql): Promise<Record<string, any>[]> =>
        sql(
          `select id, coalesce(tool_id, 'general') as tool_id, sentiment, comment, created_at
             from product_feedback
            where created_at >= now() - interval '30 days'
            order by created_at desc
            limit 50`,
        ).catch(() =>
          sql(
            `select id, coalesce(tool_id, 'general') as tool_id, sentiment, null::text as comment, created_at
               from product_feedback
              where created_at >= now() - interval '30 days'
              order by created_at desc
              limit 50`,
          ),
        ),
      ).catch(() => []),
      transact(async (sql): Promise<Record<string, any>[]> =>
        sql(`select value from settings where key = 'feedback_triage' limit 1`),
      ).catch(() => []),
      transact(async (sql): Promise<Record<string, any>[]> =>
        sql(
          `select to_char(created_at at time zone 'utc', 'YYYY-MM-DD') as day,
                  count(*)::text as count
             from site_visits
            where created_at >= now() - interval '30 days'
            group by 1
            order by 1`,
        ),
      ).catch(() => []),
    ]).catch((error) => {
      if (isMissingInsightsSchema(error)) {
        json(res, 503, { ok: false, error: "Product insights are not configured on the primary database" })
      } else {
        json(res, 500, { ok: false, error: "Insights unavailable" })
      }
      return null
    })
    if (insightsRows === null) return

    const [toolRows, feedbackRows, feedbackToolRows, recentRows, triageRows, visitRows] = insightsRows
    const tools = toolRows.map((row) => {
      const opened = Number(row.opened)
      const results = Number(row.results)
      const downloads = Number(row.downloads)
      return {
        toolId: row.tool_id,
        opened,
        filesAdded: Number(row.files_added),
        results,
        downloads,
        resultRate: opened ? Math.round((results / opened) * 100) : 0,
        downloadRate: results ? Math.round((downloads / results) * 100) : 0,
      }
    })
    const totals = tools.reduce(
      (sum, row) => ({
        opened: sum.opened + row.opened,
        filesAdded: sum.filesAdded + row.filesAdded,
        results: sum.results + row.results,
        downloads: sum.downloads + row.downloads,
      }),
      { opened: 0, filesAdded: 0, results: 0, downloads: 0 },
    )
    const feedback = { "works-well": 0, "could-be-easier": 0, "found-a-problem": 0 }
    for (const row of feedbackRows) {
      if (row.sentiment in feedback) feedback[row.sentiment as keyof typeof feedback] = Number(row.count)
    }

    const feedbackByTool = feedbackToolRows.map((row) => ({
      toolId: String(row.tool_id),
      worksWell: Number(row.works_well || 0),
      couldBeEasier: Number(row.could_be_easier || 0),
      foundAProblem: Number(row.found_a_problem || 0),
      latestAt: row.latest_at ? String(row.latest_at) : null,
    }))
    const recentFeedback = recentRows.map((row) => ({
      id: Number(row.id),
      toolId: String(row.tool_id),
      sentiment: String(row.sentiment),
      comment: row.comment ? String(row.comment) : null,
      createdAt: String(row.created_at),
    }))
    const rawTriage = triageRows[0]?.value
    const triage =
      rawTriage && typeof rawTriage === "object" && !Array.isArray(rawTriage)
        ? rawTriage
        : {}

    const visitsByDay = lastThirtyDays().map((day) => {
      const match = visitRows.find((row) => String(row.day) === day)
      return { day, count: Number(match?.count || 0) }
    })
    const totalVisits = visitsByDay.reduce((sum, row) => sum + row.count, 0)

    return json(res, 200, {
      ok: true,
      periodDays: 30,
      generatedAt: new Date().toISOString(),
      totals: {
        visits: totalVisits,
        avgVisitsPerDay: Math.round((totalVisits / 30) * 10) / 10,
        ...totals,
        resultRate: totals.opened ? Math.round((totals.results / totals.opened) * 100) : 0,
        downloadRate: totals.results ? Math.round((totals.downloads / totals.results) * 100) : 0,
      },
      visitsByDay,
      tools,
      feedback,
      feedbackByTool,
      recentFeedback,
      triage,
    })
  }

  if (req.method === "PATCH") {
    const actor = await requireAdmin(req)
    if (!actor) return json(res, 403, { ok: false, error: "Administrator sign-in required" })

    const body = await readBody(req, 4096).catch(() => null)
    const toolId = typeof body?.toolId === "string" ? body.toolId.trim() : ""
    const status =
      body?.status === "investigating" || body?.status === "resolved" ? body.status : "open"
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : ""
    if (!toolId) return json(res, 400, { ok: false, error: "toolId is required" })

    const triage = await transact(async (sql) => {
      const existingRows = (await sql(
        `select value from settings where key = 'feedback_triage' limit 1`,
      )) as { value: any }[]
      const current =
        existingRows[0]?.value && typeof existingRows[0].value === "object"
          ? { ...existingRows[0].value }
          : {}
      current[toolId] = {
        status,
        note,
        updatedAt: new Date().toISOString(),
        updatedBy: actor.email,
      }
      await sql(
        `insert into settings (key, value, updated_at) values ('feedback_triage', $1::jsonb, now())
         on conflict (key) do update set value = excluded.value, updated_at = now()`,
        [JSON.stringify(current)],
      )
      return current
    })

    return json(res, 200, { ok: true, triage })
  }

  let body: unknown
  try {
    body = await readBody(req, 4096)
  } catch {
    return json(res, 400, { ok: false, error: "Payload too large" })
  }
  if (!body) return json(res, 400, { ok: false, error: "Invalid payload" })

  let identity: string
  try {
    identity = requestIdentity(req)
  } catch {
    return json(res, 503, { ok: false, error: "Product insights are not configured" })
  }

  if (
    typeof body === "object" &&
    !Array.isArray(body) &&
    "action" in body &&
    Object.keys(body).length === 2 &&
    "visitId" in body
  ) {
    if (body.action !== "visit" || !isVisitId((body as any).visitId)) {
      return json(res, 400, { ok: false, error: "Invalid visitor request" })
    }
    try {
      const visitToken = await transact(async (sql) => {
        await consumeInsightLimit(sql, "visit", identity, 100)
        await consumeInsightLimit(sql, "visit-global", "global", 100_000)
        // The visits table is newer than the token flow; a database awaiting its
        // migration must still be able to issue tokens.
        const [relation] = (await sql(`select to_regclass('site_visits') as name`)) as { name: string | null }[]
        if (relation?.name) {
          await sql(
            `insert into site_visits (visit_id) values ($1) on conflict (visit_id) do nothing`,
            [String((body as any).visitId)],
          )
        }
        return visitTokenFor(String((body as any).visitId), identity)
      })
      return json(res, 200, { ok: true, visitToken })
    } catch (error: any) {
      if (error?.message === "RATE_LIMIT") return json(res, 429, { ok: false, error: "Visitor limit reached" })
      if (isMissingInsightsSchema(error)) return json(res, 200, { ok: true, skipped: true })
      return json(res, 500, { ok: false, error: "Visitor service unavailable" })
    }
  }

  const tokenHeader = req.headers["x-visit-token"]
  const visitId = verifyVisitToken(typeof tokenHeader === "string" ? tokenHeader : "", identity)
  if (!visitId) {
    return json(res, 401, { ok: false, code: "invalid_visit_token", error: "A valid visitor token is required" })
  }

  if (typeof body === "object" && !Array.isArray(body) && "stage" in body) {
    const payload = parseFunnelPayload(body)
    if (!payload) return json(res, 400, { ok: false, error: "Invalid funnel event" })
    if (payload.visitId.toLowerCase() !== visitId.toLowerCase()) {
      return json(res, 401, { ok: false, code: "invalid_visit_token", error: "Visitor token does not match the event" })
    }

    try {
      await transact(async (sql) => {
        await consumeInsightLimit(sql, "funnel", identity, 1_000)
        await consumeInsightLimit(sql, "funnel-global", "global", 100_000)
        await cleanExpiredInsights(sql)
        await sql(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [visitId])
        const duplicate = await sql(
          `select 1 from funnel_events where visit_id = $1 and sequence = $2 limit 1`,
          [visitId, payload.sequence],
        )
        if (duplicate.length) return

        const [usage] = (await sql(
          `select count(*)::text as count from funnel_events
            where visit_id = $1 and created_at >= now() - interval '1 day'`,
          [visitId],
        )) as { count: string }[]
        if (Number(usage?.count || 0) >= 100) throw new Error("VISIT_LIMIT")

        const required = predecessor[payload.stage]
        if (required) {
          const prior = await sql(
            `select 1 from funnel_events
              where visit_id = $1 and tool_id = $2 and stage = $3
              limit 1`,
            [visitId, payload.toolId, required],
          )
          if (!prior.length) throw new Error("OUT_OF_ORDER")
        }

        await sql(
          `insert into funnel_events (visit_id, tool_id, stage, sequence)
           values ($1, $2, $3, $4)`,
          [visitId, payload.toolId, payload.stage, payload.sequence],
        )
      })
    } catch (error: any) {
      if (error?.message === "OUT_OF_ORDER") return json(res, 409, { ok: false, error: "Event stage is out of order" })
      if (error?.message === "VISIT_LIMIT" || error?.message === "RATE_LIMIT") {
        return json(res, 429, { ok: false, error: "Daily event limit reached" })
      }
      if (error?.code === "23505") return json(res, 200, { ok: true })
      if (isMissingInsightsSchema(error)) return json(res, 200, { ok: true, skipped: true })
      return json(res, 500, { ok: false, error: "Insights unavailable" })
    }
    return json(res, 200, { ok: true })
  }

  const payload = parseFeedbackPayload(body)
  if (!payload) return json(res, 400, { ok: false, error: "Invalid feedback" })
  if (payload.visitId.toLowerCase() !== visitId.toLowerCase()) {
    return json(res, 401, { ok: false, code: "invalid_visit_token", error: "Visitor token does not match the feedback" })
  }

  try {
    await transact(async (sql) => {
      await consumeInsightLimit(sql, "feedback", identity, 20)
      await consumeInsightLimit(sql, "feedback-global", "global", 5_000)
      await cleanExpiredInsights(sql)
      await sql(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [visitId])
      const [usage] = (await sql(
        `select count(*)::text as count from product_feedback
          where visit_id = $1 and created_at >= now() - interval '1 day'`,
        [visitId],
      )) as { count: string }[]
      if (Number(usage?.count || 0) >= 5) throw new Error("VISIT_LIMIT")
      await sql(
        `insert into product_feedback (visit_id, tool_id, sentiment, comment)
         values ($1, $2, $3, $4)`,
        [visitId, payload.toolId, payload.sentiment, payload.comment ?? null],
      )
    })
  } catch (error: any) {
    if (error?.message === "VISIT_LIMIT" || error?.message === "RATE_LIMIT") {
      return json(res, 429, { ok: false, error: "Daily feedback limit reached" })
    }
    if (isMissingInsightsSchema(error)) return json(res, 200, { ok: true, skipped: true })
    return json(res, 500, { ok: false, error: "Feedback unavailable" })
  }
  return json(res, 200, { ok: true })
}
