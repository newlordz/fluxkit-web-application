import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, queryAuthoritative, readBody } from "../_lib/db.ts"
import { requireActiveUser, requireRole } from "../_lib/auth.ts"

interface UserRow {
  id: string
  email: string
  name: string
  avatar: string | null
  provider: string
  role: string
  subscription_tier: string
  pro_status: string
  pro_expires_at: string | Date | null
  unlocked_tools: string[]
  unlock_expires_at: Record<string, string>
  must_reset_password: boolean
  created_at: string
  last_login_at: string | null
}

const SELECT = `select id, email, name, avatar, provider, role, subscription_tier, pro_status,
                       pro_expires_at, unlocked_tools, unlock_expires_at,
                       must_reset_password, created_at, last_login_at
                  from users`

const ROOT_ADMIN_IDS = new Set(["usr_admin_default"])
const ROOT_ADMIN_EMAILS = new Set(["admin@masterfilepro.com", "admin@fluxkit.com"])

function isRootAdmin(row: { id: string; email: string }): boolean {
  return ROOT_ADMIN_IDS.has(row.id) || ROOT_ADMIN_EMAILS.has(row.email.trim().toLowerCase())
}

function toClient(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatar: row.avatar ?? undefined,
    provider: row.provider,
    role: row.role,
    subscriptionTier: row.subscription_tier,
    proStatus: row.pro_status,
    proExpiresAt: row.pro_expires_at,
    unlockedTools: row.unlocked_tools,
    unlockExpiresAt: row.unlock_expires_at,
    requirePasswordReset: row.must_reset_password,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})

  try {
    // Previously any visitor could list every account and could set their own
    // role to "admin" by POSTing a profile. Both are gated now.
    if (req.method === "GET") {
      const actor = await requireRole(req, ["admin", "sub-admin"])
      if (!actor) return json(res, 401, { ok: false, error: "Administrator sign-in required" })
      const rows = await queryAuthoritative<UserRow>(`${SELECT} order by created_at desc`)
      return json(res, 200, { ok: true, users: rows.map(toClient), count: rows.length })
    }

    if (req.method === "POST" || req.method === "PUT") {
      const actor = await requireActiveUser(req)
      if (!actor) return json(res, 401, { ok: false, error: "Sign-in required" })

      const body = await readBody(req)

      // Admin batch sync: the console pushes the whole registered-account list.
      if (Array.isArray(body?.users)) {
        const actor = await requireRole(req, ["admin"])
        if (!actor) return json(res, 403, { ok: false, error: "Full administrator sign-in required" })

        let synced = 0
        for (const u of body.users) {
          if (!u?.id || !u?.email) continue
          const id = String(u.id)
          const email = String(u.email).trim().toLowerCase()
          if (ROOT_ADMIN_IDS.has(id) || ROOT_ADMIN_EMAILS.has(email)) continue
          try {
            await queryAuthoritative(
              `insert into users
                 (id, email, name, avatar, provider, role, subscription_tier, pro_status, unlocked_tools, last_login_at)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
               on conflict (id) do update set
                 name = excluded.name,
                 avatar = excluded.avatar,
                 provider = excluded.provider,
                 role = excluded.role,
                 subscription_tier = excluded.subscription_tier,
                 pro_status = excluded.pro_status,
                 unlocked_tools = excluded.unlocked_tools,
                 last_login_at = excluded.last_login_at,
                 updated_at = now()`,
              [
                id,
                email,
                u.name ?? "",
                u.avatar ?? null,
                u.provider === "google" ? "google" : "email",
                ["admin", "sub-admin", "user"].includes(u.role) ? u.role : "user",
                u.subscriptionTier === "pro" ? "pro" : "standard",
                ["none", "pending", "active"].includes(u.proStatus) ? u.proStatus : "none",
                Array.isArray(u.unlockedTools) ? u.unlockedTools : [],
                u.lastLoginAt ?? null,
              ],
            )
            synced++
          } catch {
            // A duplicate email means two ids claim one account; skip rather than abort the batch.
          }
        }
        return json(res, 200, { ok: true, synced })
      }

      if (body?.action === "delete" && body?.userId) {
        const actor = await requireRole(req, ["admin"])
        if (!actor) return json(res, 401, { ok: false, error: "Administrator sign-in required" })
        const userId = String(body.userId)
        if (userId === actor.id) {
          return json(res, 400, { ok: false, error: "You cannot delete your own account here" })
        }
        const [target] = await queryAuthoritative<UserRow>(`${SELECT} where id = $1`, [userId])
        if (target && isRootAdmin(target)) {
          return json(res, 403, { ok: false, error: "The root administrator cannot be deleted" })
        }
        await queryAuthoritative(`delete from users where id = $1`, [userId])
        await queryAuthoritative(
          `insert into audit_log (actor_user_id, action, target, metadata) values ($1, $2, $3, $4)`,
          [actor.id, "user.delete", userId, "{}"],
        )
        return json(res, 200, { ok: true })
      }

      const incoming = body?.user
      if (!incoming || typeof incoming !== "object") {
        return json(res, 400, { ok: false, error: "Invalid payload: user object required" })
      }

      // Only a full administrator may edit another account, and only a full
      // administrator may write privileged fields. A sub-admin edits their own
      // display name and avatar and nothing else, so a staff session cannot grant
      // itself (or anyone else) Pro status or extra unlocked tools.
      const isFullAdmin = actor.role === "admin"
      const targetId = String(incoming.id ?? actor.id)
      if (!isFullAdmin && targetId !== actor.id) {
        return json(res, 403, { ok: false, error: "You may only update your own profile" })
      }

      const [target] = await queryAuthoritative<UserRow>(`${SELECT} where id = $1`, [targetId])
      const rootSelf = !!target && isRootAdmin(target) && target.id === actor.id
      if (target && isRootAdmin(target) && !rootSelf) {
        return json(res, 403, { ok: false, error: "The root administrator cannot be modified" })
      }

      const privilegedUpdate = isFullAdmin && !rootSelf
      if (privilegedUpdate) {
        // A tool the administrator newly added, or one whose paid period already ran
        // out, is a manual grant: its stale expiry is dropped instead of silently
        // cancelling the grant.
        const currentTools = target?.unlocked_tools || []
        const currentExpiry = target?.unlock_expires_at || {}
        const addedTools = Array.isArray(incoming.unlockedTools)
          ? incoming.unlockedTools.filter((tool: string) => {
              if (!currentTools.includes(tool)) return true
              const expiresAt = currentExpiry[tool]
              if (!expiresAt) return false
              const parsed = Date.parse(expiresAt)
              return !Number.isFinite(parsed) || parsed <= Date.now()
            })
          : []
        await queryAuthoritative(
          `update users
             set name = coalesce($2, name),
                 avatar = coalesce($3, avatar),
                 role = coalesce($4, role),
                 subscription_tier = coalesce($5, subscription_tier),
                 pro_status = coalesce($6, pro_status),
                 pro_expires_at = case when $6 = 'active' then null else pro_expires_at end,
                 unlocked_tools = coalesce($7, unlocked_tools),
                 unlock_expires_at = case when $9::text[] is null then unlock_expires_at
                                          else unlock_expires_at - $9::text[] end,
                 must_reset_password = coalesce($8, must_reset_password),
                 updated_at = now()
           where id = $1`,
          [
            targetId,
            incoming.name ?? null,
            incoming.avatar ?? null,
            ["admin", "sub-admin", "user"].includes(incoming.role) ? incoming.role : null,
            incoming.subscriptionTier === "pro" ? "pro" : incoming.subscriptionTier === "standard" ? "standard" : null,
            ["none", "pending", "active"].includes(incoming.proStatus) ? incoming.proStatus : null,
            Array.isArray(incoming.unlockedTools) ? incoming.unlockedTools : null,
            typeof incoming.requirePasswordReset === "boolean" ? incoming.requirePasswordReset : null,
            addedTools.length ? addedTools : null,
          ],
        )
        if (incoming.requirePasswordReset === true) {
          await queryAuthoritative(`update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, [targetId])
        }
      } else {
        await queryAuthoritative(`update users set name = coalesce($2, name), avatar = coalesce($3, avatar), updated_at = now() where id = $1`, [
          targetId,
          incoming.name ?? null,
          incoming.avatar ?? null,
        ])
      }

      const rows = await queryAuthoritative<UserRow>(`${SELECT} where id = $1`, [targetId])
      if (!rows.length) return json(res, 404, { ok: false, error: "User not found" })

      await queryAuthoritative(
        `insert into audit_log (actor_user_id, action, target, metadata) values ($1, $2, $3, $4)`,
        [actor.id, privilegedUpdate ? "user.update.privileged" : "user.update.self", targetId, JSON.stringify({ name: incoming.name ?? null })],
      )

      return json(res, 200, { ok: true, user: toClient(rows[0]) })
    }

    if (req.method === "DELETE") {
      const actor = await requireRole(req, ["admin"])
      if (!actor) return json(res, 401, { ok: false, error: "Administrator sign-in required" })
      const id = new URLSearchParams(req.url?.split("?")[1] || "").get("id")
      if (!id) return json(res, 400, { ok: false, error: "Query parameter id required" })
      if (id === actor.id) return json(res, 400, { ok: false, error: "You cannot delete your own account here" })
      const [target] = await queryAuthoritative<UserRow>(`${SELECT} where id = $1`, [id])
      if (target && isRootAdmin(target)) {
        return json(res, 403, { ok: false, error: "The root administrator cannot be deleted" })
      }
      await queryAuthoritative(`delete from users where id = $1`, [id])
      return json(res, 200, { ok: true })
    }

    return json(res, 405, { ok: false, error: "Method not allowed" })
  } catch (err) {
    console.error("Account operation failed", err)
    return json(res, 500, { ok: false, error: "Account service is temporarily unavailable." })
  }
}
