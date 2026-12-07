import type { IncomingMessage } from "node:http"
import crypto from "node:crypto"
import { promisify } from "node:util"
import { query, queryAuthoritative, transact } from "./db.ts"
import { proIsActive } from "./entitlements.ts"

const SESSION_DAYS = 7
// A session that has seen activity is pushed back to a full 7-day window, but
// only once its remaining life falls below this mark: one write per session per
// day instead of one per request.
const SESSION_RENEW_BELOW_MS = 6 * 24 * 60 * 60 * 1000
const MAX_FAILED_ATTEMPTS = 5
const LOCK_MINUTES = 15
const RESET_MINUTES = 15
const MAX_RESET_ATTEMPTS = 5
const SCRYPT = "scrypt"
// OWASP-recommended cost (N=2^17). Older N=2^14 hashes keep verifying because
// the cost is embedded in each stored string, and are upgraded on next sign-in.
const SCRYPT_COST = 1 << 17
const SCRYPT_BLOCK = 8
const SCRYPT_PARALLEL = 1
const SCRYPT_KEYLEN = 64
const SCRYPT_MAX_MEM = 256 * 1024 * 1024
const DUMMY_HASH = `scrypt$${SCRYPT_COST}$${SCRYPT_BLOCK}$${SCRYPT_PARALLEL}$c2FsdA==$${"0".repeat(SCRYPT_KEYLEN * 2)}`

const scrypt = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
) => Promise<Buffer>

type Sql = (text: string, params?: any[]) => Promise<any[]>

type CredentialRow = {
  password_salt: string | null
  password_hash: string | null
}

export interface AuthUser {
  id: string
  email: string
  name: string
  provider?: "email" | "google"
  google_sub?: string | null
  role: "admin" | "sub-admin" | "user"
  subscription_tier: "standard" | "pro"
  pro_status: "none" | "pending" | "active"
  pro_expires_at?: string | Date | null
  unlocked_tools: string[]
  unlock_expires_at?: Record<string, string> | null
  must_reset_password: boolean
  email_verified: boolean
  session_expires_at?: string | Date | null
}

type UserCredential = AuthUser & CredentialRow & {
  avatar: string | null
  failed_attempts: number
  locked_until: string | null
}

export function generateSalt(): string {
  return `salt_${Date.now().toString(36)}_${crypto.randomBytes(8).toString("hex")}`
}

export async function hashPasswordScrypt(password: string, salt: string): Promise<string> {
  const key = await scrypt(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK,
    p: SCRYPT_PARALLEL,
    maxmem: SCRYPT_MAX_MEM,
  })
  return `${SCRYPT}$${SCRYPT_COST}$${SCRYPT_BLOCK}$${SCRYPT_PARALLEL}$${Buffer.from(salt, "utf8").toString("base64")}$${key.toString("hex")}`
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
}

async function scryptMatch(stored: string, password: string): Promise<boolean> {
  const [, n, r, p, saltB64, digest] = stored.split("$")
  const key = await scrypt(password, Buffer.from(saltB64, "base64"), digest.length / 2, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT_MAX_MEM,
  })
  return timingSafeEqualHex(key.toString("hex"), digest)
}

export async function findUserByEmail(email: string): Promise<UserCredential | null> {
  const rows = await queryAuthoritative<UserCredential>(
    `select id, email, name, avatar, provider, google_sub, role, subscription_tier, pro_status,
            pro_expires_at, unlocked_tools, unlock_expires_at,
            must_reset_password, (email_verified_at is not null) as email_verified,
            password_salt, password_hash, failed_attempts, locked_until
       from users where email = $1 limit 1`,
    [email.trim().toLowerCase()],
  )
  return rows[0] ?? null
}

export async function verifyPassword(user: CredentialRow, password: string): Promise<boolean> {
  if (!user.password_hash?.startsWith(`${SCRYPT}$`)) return false
  return scryptMatch(user.password_hash, password)
}

export function needsPasswordUpgrade(user: { password_hash: string | null }): boolean {
  return !!user.password_hash && !user.password_hash.startsWith(`${SCRYPT}$`)
}

/** Cost factor embedded in a stored scrypt hash; 0 when the hash is not scrypt. */
export function scryptCostOf(stored: string | null): number {
  if (!stored?.startsWith(`${SCRYPT}$`)) return 0
  const n = Number(stored.split("$")[1])
  return Number.isFinite(n) ? n : 0
}

/** A scrypt hash written before the current cost was adopted. */
export function needsScryptRehash(user: { password_hash: string | null }): boolean {
  const cost = scryptCostOf(user.password_hash)
  return cost > 0 && cost < SCRYPT_COST
}

function requestIp(req: IncomingMessage): string {
  const forwarded = req.headers["x-vercel-forwarded-for"]
  return String(forwarded || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 128)
}

/** A Pro account may keep this many recognised devices at once. */
export const PRO_DEVICE_LIMIT = 2
// A device that has not signed in for this long silently frees its slot.
const DEVICE_ACTIVE_DAYS = 30

export type LoginDeviceInfo = { hash: string; ip: string; device: string; label: string }

export type LoginDeviceRow = {
  id: string
  device_hash: string
  device_label: string | null
  masked_ip: string | null
  first_seen_at: string
  last_seen_at: string
}

/** What the owner may see about a device: no digest, no full address. */
export type PublicLoginDevice = {
  id: string
  label: string
  maskedIp: string | null
  lastSeenAt: string
}

export type DeviceDecision =
  | { allowed: true; isNew: boolean }
  | { allowed: false; devices: PublicLoginDevice[] }

export function describeDevice(userAgent: string): string {
  const ua = userAgent || ""
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Chrome\/|CriOS/.test(ua)
        ? "Chrome"
        : /Firefox\/|FxiOS/.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser"
  const system = /Windows/.test(ua)
    ? "Windows"
    : /iPhone/.test(ua)
      ? "iPhone"
      : /iPad/.test(ua)
        ? "iPad"
        : /Android/.test(ua)
          ? "Android"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : ""
  return system ? `${browser} · ${system}` : browser
}

/** Enough address to recognise your own network, never the whole address. */
export function maskAddress(ip: string): string | null {
  const value = (ip || "").trim()
  if (!value || value === "unknown") return null
  if (value.includes(":")) {
    const head = value.split(":").filter(Boolean).slice(0, 2).join(":")
    return head ? `${head}:••••` : null
  }
  const parts = value.split(".")
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.•.•` : null
}

/**
 * Devices are recognised by a random id the browser keeps, falling back to the
 * address + browser pair when that storage was cleared. Only a one-way digest
 * is stored.
 */
export function loginDeviceInfo(req: IncomingMessage): LoginDeviceInfo {
  const ip = requestIp(req)
  const device = String(req.headers["user-agent"] || "").slice(0, 180)
  const sentId = String(req.headers["x-masterfile-device"] || "").trim()
  const stable = /^[A-Za-z0-9_-]{16,64}$/.test(sentId)
  const hash = crypto
    .createHmac("sha256", process.env.SUPABASE_DB_URL || "masterfilepro-login-device")
    .update(stable ? `id:${sentId}` : `pair:${ip}|${device}`)
    .digest("hex")
    .slice(0, 32)
  return { hash, ip, device, label: describeDevice(device) }
}

/** Active devices for an account; quiet devices release their slot by age. */
export async function listLoginDevices(userId: string): Promise<LoginDeviceRow[]> {
  return queryAuthoritative<LoginDeviceRow>(
    `select id, device_hash, device_label, masked_ip, first_seen_at, last_seen_at
       from login_devices
      where user_id = $1 and last_seen_at > now() - make_interval(days => $2)
      order by last_seen_at desc
      limit 20`,
    [userId, DEVICE_ACTIVE_DAYS],
  )
}

async function recordLoginDevice(userId: string, info: LoginDeviceInfo): Promise<boolean> {
  const rows = await queryAuthoritative<{ is_new: boolean }>(
    `insert into login_devices (user_id, device_hash, device_label, masked_ip, first_seen_at, last_seen_at)
     values ($1, $2, $3, $4, now(), now())
     on conflict (user_id, device_hash) do update
       set last_seen_at = now(),
           device_label = coalesce(excluded.device_label, login_devices.device_label),
           masked_ip = coalesce(excluded.masked_ip, login_devices.masked_ip)
     returning (first_seen_at = last_seen_at) as is_new`,
    [userId, info.hash, info.label, maskAddress(info.ip)],
  )
  return rows[0]?.is_new === true
}

let deviceHashColumn: boolean | null = null

async function sessionsSupportDeviceHash(q: Sql): Promise<boolean> {
  if (deviceHashColumn !== null) return deviceHashColumn
  try {
    const rows = await q(
      `select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'sessions' and column_name = 'device_hash'
        limit 1`,
    )
    deviceHashColumn = rows.length > 0
  } catch {
    return false
  }
  return deviceHashColumn
}

async function revokeDeviceSessions(userId: string, deviceHash: string): Promise<void> {
  try {
    if (!(await sessionsSupportDeviceHash(queryAuthoritative))) return
    await queryAuthoritative(
      `update sessions set revoked_at = now()
        where user_id = $1 and device_hash = $2 and revoked_at is null`,
      [userId, deviceHash],
    )
  } catch {}
}

function publicDevices(rows: LoginDeviceRow[]): PublicLoginDevice[] {
  return rows.map((row) => ({
    id: row.id,
    label: row.device_label || "Unknown device",
    maskedIp: row.masked_ip,
    lastSeenAt:
      typeof row.last_seen_at === "string" ? row.last_seen_at : new Date(row.last_seen_at).toISOString(),
  }))
}

/**
 * Decides whether this sign-in may proceed. Pro accounts are capped at
 * PRO_DEVICE_LIMIT recognised devices; a blocked sign-in is offered the list so
 * the owner can replace one. Any tracking failure allows the sign-in.
 */
export async function enforceLoginDevice(
  user: Pick<AuthUser, "id" | "subscription_tier" | "pro_status" | "pro_expires_at">,
  info: LoginDeviceInfo,
  removeDeviceId?: string,
): Promise<DeviceDecision> {
  try {
    const devices = await listLoginDevices(user.id)
    const known = devices.some((row) => row.device_hash === info.hash)

    if (!proIsActive(user)) {
      return { allowed: true, isNew: await recordLoginDevice(user.id, info) }
    }
    if (known) {
      try {
        await recordLoginDevice(user.id, info)
      } catch {}
      return { allowed: true, isNew: false }
    }

    let active = devices
    if (removeDeviceId) {
      const target = active.find((row) => row.id === removeDeviceId)
      if (!target) return { allowed: false, devices: publicDevices(active) }
      await queryAuthoritative(`delete from login_devices where user_id = $1 and id = $2`, [
        user.id,
        target.id,
      ])
      await revokeDeviceSessions(user.id, target.device_hash)
      active = active.filter((row) => row.id !== target.id)
    }

    if (active.length >= PRO_DEVICE_LIMIT) return { allowed: false, devices: publicDevices(active) }
    return { allowed: true, isNew: await recordLoginDevice(user.id, info) }
  } catch {
    // The device table may not exist until the migration is applied; a sign-in
    // must never be refused because tracking is unavailable.
    return { allowed: true, isNew: false }
  }
}

export type RemoveDeviceResult = "removed" | "current" | "missing"

/** Removes a device and ends that machine's sessions, unless it is this one. */
export async function removeLoginDevice(
  userId: string,
  deviceId: string,
  currentDeviceHash?: string,
): Promise<RemoveDeviceResult> {
  const rows = await queryAuthoritative<{ device_hash: string }>(
    `select device_hash from login_devices where user_id = $1 and id = $2 limit 1`,
    [userId, deviceId],
  )
  const row = rows[0]
  if (!row) return "missing"
  if (currentDeviceHash && row.device_hash === currentDeviceHash) return "current"
  await queryAuthoritative(`delete from login_devices where user_id = $1 and id = $2`, [
    userId,
    deviceId,
  ])
  await revokeDeviceSessions(userId, row.device_hash)
  return "removed"
}

export function isLocked(user: { failed_attempts: number; locked_until: string | null }): boolean {
  return !!user.locked_until && new Date(user.locked_until).getTime() > Date.now()
}

export function hashSessionToken(token: string): string {
  return `sha256$${crypto.createHash("sha256").update(token).digest("hex")}`
}

async function issueSession(
  sql: Sql,
  userId: string,
  deviceHash?: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("hex")
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)
  if (deviceHash && (await sessionsSupportDeviceHash(sql))) {
    await sql(
      `insert into sessions (token, user_id, expires_at, device_hash) values ($1, $2, $3, $4)`,
      [hashSessionToken(token), userId, expiresAt, deviceHash],
    )
  } else {
    await sql(
      `insert into sessions (token, user_id, expires_at) values ($1, $2, $3)`,
      [hashSessionToken(token), userId, expiresAt],
    )
  }
  return { token, expiresAt }
}

export async function createSession(
  userId: string,
  deviceHash?: string,
): Promise<{ token: string; expiresAt: Date }> {
  return issueSession(queryAuthoritative, userId, deviceHash)
}

export async function revokeSession(token: string): Promise<void> {
  await queryAuthoritative(
    `update sessions set revoked_at = now() where token = $1 and revoked_at is null`,
    [hashSessionToken(token)],
  )
}

/** Ends every live session for the account, including the caller's own. */
export async function revokeAllSessions(userId: string): Promise<void> {
  await queryAuthoritative(
    `update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`,
    [userId],
  )
}

export async function currentUser(req: IncomingMessage): Promise<AuthUser | null> {
  const header = req.headers.authorization || ""
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
  if (!/^[a-f0-9]{64}$/i.test(token)) return null
  const hash = hashSessionToken(token)
  const rows = await queryAuthoritative<AuthUser>(
    `select u.id, u.email, u.name, u.provider, u.role, u.subscription_tier, u.pro_status,
            u.pro_expires_at, u.unlocked_tools, u.unlock_expires_at,
            u.must_reset_password, (u.email_verified_at is not null) as email_verified,
            s.expires_at as session_expires_at
       from sessions s
       join users u on u.id = s.user_id
      where s.token = $1 and s.revoked_at is null and s.expires_at > now()
        and (u.password_hash is null or u.password_hash like 'scrypt$%')
      limit 1`,
    [hash],
  )
  const user = rows[0] ?? null
  if (!user?.session_expires_at) return user

  // Idle timeout renewal: a used session is pushed back to a full window, but a
  // renewal failure (transient DB error) must not turn a valid session invalid.
  const remaining = new Date(user.session_expires_at).getTime() - Date.now()
  if (Number.isFinite(remaining) && remaining < SESSION_RENEW_BELOW_MS) {
    try {
      await queryAuthoritative(
        `update sessions set expires_at = now() + make_interval(days => $2)
          where token = $1 and revoked_at is null`,
        [hash, SESSION_DAYS],
      )
    } catch {}
  }
  return user
}

export async function requireActiveUser(req: IncomingMessage): Promise<AuthUser | null> {
  const user = await currentUser(req)
  return user && !user.must_reset_password ? user : null
}

export async function requireRole(req: IncomingMessage, roles: string[]): Promise<AuthUser | null> {
  const user = await requireActiveUser(req)
  return user && roles.includes(user.role) ? user : null
}

export const requireAdmin = (req: IncomingMessage) => requireRole(req, ["admin", "sub-admin"])

export async function authenticatePassword(
  email: string,
  password: string,
  req?: IncomingMessage,
  options?: { removeDeviceId?: string },
): Promise<
  | { status: "invalid" }
  | { status: "locked" }
  | { status: "password_reset_required" }
  | { status: "device_limit"; devices: PublicLoginDevice[] }
  | {
      status: "ok"
      user: AuthUser
      token: string
      expiresAt: Date
      newDevice: boolean
      deviceIp?: string
      deviceLabel?: string
    }
> {
  const cleanEmail = email.trim().toLowerCase()
  const deviceState: { info: LoginDeviceInfo | null } = { info: null }
  const result = await transact(async (sql) => {
    const [user] = await sql<UserCredential>(
      `select id, email, name, provider, role, subscription_tier, pro_status,
              pro_expires_at, unlocked_tools, unlock_expires_at,
              must_reset_password, (email_verified_at is not null) as email_verified,
              password_salt, password_hash, failed_attempts, locked_until
         from users where email = $1 for update`,
      [cleanEmail],
    )
    if (!user) {
      await verifyPassword({ password_salt: "salt", password_hash: DUMMY_HASH }, password)
      return { status: "invalid" as const }
    }
    if (isLocked(user)) {
      await verifyPassword({ password_salt: "salt", password_hash: DUMMY_HASH }, password)
      return { status: "locked" as const }
    }

    if (needsPasswordUpgrade(user)) {
      return { status: "password_reset_required" as const }
    }

    if (!(await verifyPassword(user, password))) {
      await sql(
        `update users
           set failed_attempts = case when failed_attempts + 1 >= $2 then 0 else failed_attempts + 1 end,
               locked_until = case when failed_attempts + 1 >= $2 then now() + make_interval(mins => $3) else locked_until end,
               updated_at = now()
         where id = $1`,
        [user.id, MAX_FAILED_ATTEMPTS, LOCK_MINUTES],
      )
      return { status: "invalid" as const }
    }

    if (needsScryptRehash(user)) {
      // The plaintext is in hand only at this moment, so an older hash is
      // rewritten to the current cost before the session is issued.
      const salt = generateSalt()
      const hash = await hashPasswordScrypt(password, salt)
      await sql(
        `update users set password_salt = $2, password_hash = $3, updated_at = now() where id = $1`,
        [user.id, salt, hash],
      )
    }

    // Pro accounts are capped at two recognised devices. A blocked sign-in gets
    // the device list instead of a session, so the owner can replace one.
    let newDevice = false
    if (req) {
      deviceState.info = loginDeviceInfo(req)
      const decision = await enforceLoginDevice(user, deviceState.info, options?.removeDeviceId)
      if (!decision.allowed) {
        return { status: "device_limit" as const, devices: decision.devices }
      }
      newDevice = decision.isNew
    }

    const mustReset = user.must_reset_password
    await sql(
      `update users set failed_attempts = 0, locked_until = null, last_login_at = now(), updated_at = now()
        where id = $1`,
      [user.id],
    )

    const session = await issueSession(sql, user.id, deviceState.info?.hash)
    return {
      status: "ok" as const,
      user: { ...user, must_reset_password: mustReset },
      ...session,
      newDevice,
    }
  })

  if (result.status === "ok" && req) {
    return {
      ...result,
      deviceIp: deviceState.info?.ip,
      deviceLabel: deviceState.info?.label || deviceState.info?.device,
    }
  }
  return result
}

export async function consumeAuthRateLimit(
  req: IncomingMessage,
  action: string,
  limit: number,
  windowSeconds: number,
  subject = "",
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const ip = requestIp(req)
  // An account-scoped bucket omits the address on purpose: the same email must
  // stay throttled even when a VPN gives the caller a new IP. Callers that do
  // not know the account keep using the address bucket.
  const key = crypto
    .createHmac("sha256", process.env.SUPABASE_DB_URL || "masterfilepro-auth-rate-limit")
    .update(subject ? `${action}:${subject}` : `${action}:${ip}`)
    .digest("hex")
  const [row] = await queryAuthoritative<{ attempts: number; retry_after_seconds: number }>(
    `with pruned as (
       delete from auth_rate_limits where window_started_at < now() - interval '1 day'
     )
     insert into auth_rate_limits (bucket, window_started_at, attempts)
     values ($1, now(), 1)
     on conflict (bucket) do update set
       attempts = case when auth_rate_limits.window_started_at <= now() - make_interval(secs => $2)
                       then 1 else auth_rate_limits.attempts + 1 end,
       window_started_at = case when auth_rate_limits.window_started_at <= now() - make_interval(secs => $2)
                                then now() else auth_rate_limits.window_started_at end
     returning attempts,
       ceil(extract(epoch from window_started_at + make_interval(secs => $2) - now()))::int as retry_after_seconds`,
    [key, windowSeconds],
  )
  return {
    allowed: Number(row?.attempts || 0) <= limit,
    retryAfterSeconds: Math.max(1, Number(row?.retry_after_seconds || windowSeconds)),
  }
}

async function writePasswordChange(
  sql: Sql,
  userId: string,
  salt: string,
  hash: string,
  action: string,
  actorId: string | null,
): Promise<void> {
  await sql(
    `update users set password_salt = $2, password_hash = $3, must_reset_password = false,
            failed_attempts = 0, locked_until = null, updated_at = now()
      where id = $1`,
    [userId, salt, hash],
  )
  await sql(`update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, [userId])
  await sql(
    `update password_resets set used_at = now()
      where used_at is null and (user_id = $1 or lower(email::text) in (
        select lower(email::text) from users where id = $1
      ))`,
    [userId],
  )
  await sql(
    `insert into audit_log (actor_user_id, action, target, metadata) values ($1, $2, $3, '{}'::jsonb)`,
    [actorId, action, userId],
  )
}

export async function applyNewPassword(
  userId: string,
  newPassword: string,
  action: string,
  actorId: string | null,
): Promise<void> {
  const salt = generateSalt()
  const hash = await hashPasswordScrypt(newPassword, salt)
  await transact((sql) => writePasswordChange(sql, userId, salt, hash, action, actorId))
}

export async function changePasswordWithCurrent(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<boolean> {
  const salt = generateSalt()
  const hash = await hashPasswordScrypt(newPassword, salt)
  return transact(async (sql) => {
    const [row] = await sql<CredentialRow>(
      `select password_salt, password_hash from users where id = $1 for update`,
      [userId],
    )
    if (!row || !(await verifyPassword(row, currentPassword))) return false
    await writePasswordChange(sql, userId, salt, hash, "auth.password.change", userId)
    return true
  })
}

export async function verifyCurrentPassword(
  userId: string,
  currentPassword: string,
): Promise<boolean> {
  if (!currentPassword || currentPassword.length > 1024) return false
  return transact(async (sql) => {
    const [row] = await sql<CredentialRow & { failed_attempts: number; locked_until: string | null }>(
      `select password_salt, password_hash, failed_attempts, locked_until
         from users where id = $1 for update`,
      [userId],
    )
    if (!row || isLocked(row) || needsPasswordUpgrade(row)) {
      await verifyPassword({ password_salt: "salt", password_hash: DUMMY_HASH }, currentPassword)
      return false
    }
    if (!(await verifyPassword(row, currentPassword))) {
      await sql(
        `update users
           set failed_attempts = case when failed_attempts + 1 >= $2 then 0 else failed_attempts + 1 end,
               locked_until = case when failed_attempts + 1 >= $2 then now() + make_interval(mins => $3) else locked_until end,
               updated_at = now()
         where id = $1`,
        [userId, MAX_FAILED_ATTEMPTS, LOCK_MINUTES],
      )
      return false
    }
    if (needsScryptRehash(row)) {
      const salt = generateSalt()
      await sql(
        `update users set password_salt = $2, password_hash = $3, updated_at = now() where id = $1`,
        [userId, salt, await hashPasswordScrypt(currentPassword, salt)],
      )
    }
    await sql(
      `update users set failed_attempts = 0, locked_until = null, updated_at = now() where id = $1`,
      [userId],
    )
    return true
  })
}

export async function setInitialGooglePassword(
  userId: string,
  newPassword: string,
): Promise<boolean> {
  const salt = generateSalt()
  const hash = await hashPasswordScrypt(newPassword, salt)
  return transact(async (sql) => {
    const [row] = await sql<{ provider: string | null; password_hash: string | null }>(
      `select provider, password_hash from users where id = $1 for update`,
      [userId],
    )
    if (row?.provider !== "google" || row.password_hash) return false
    await writePasswordChange(sql, userId, salt, hash, "auth.password.google_backup_set", userId)
    return true
  })
}

const VERIFICATION_MINUTES = 30
const MAX_VERIFICATION_ATTEMPTS = 5
const VERIFICATION_COOLDOWN_SECONDS = 60
const RESET_HASH_PREFIX = "hmac-sha256$"

function hashResetCode(code: string, salt: string): string {
  const secret = process.env.PASSWORD_RESET_SECRET || process.env.SUPABASE_DB_URL
  if (!secret) throw new Error("Password recovery is not configured")
  // The purpose prefix separates this digest from the email-verification digest
  // even when both fall back to the same underlying secret.
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`password-reset:${salt}:${code}`)
    .digest("hex")
  return `${RESET_HASH_PREFIX}${digest}`
}

export async function createResetCode(userId: string, email: string): Promise<string> {
  const code = String(crypto.randomInt(100000, 1000000))
  const salt = generateSalt()
  await transact(async (sql) => {
    await sql(`select id from users where id = $1 for update`, [userId])
    await sql(
      `update password_resets set used_at = now() where user_id = $1 and used_at is null`,
      [userId],
    )
    await sql(
      `insert into password_resets (user_id, email, code_salt, code_hash, expires_at)
       values ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
      [userId, email, salt, hashResetCode(code, salt), RESET_MINUTES],
    )
  })
  return code
}

export async function resetPasswordWithCode(
  email: string,
  code: string,
  newPassword: string,
): Promise<{ ok: boolean; error?: string; userId?: string }> {
  const salt = generateSalt()
  const hash = await hashPasswordScrypt(newPassword, salt)
  return transact(async (sql) => {
    const [row] = await sql<{
      id: string
      user_id: string
      code_salt: string
      code_hash: string
      attempts: number
    }>(
      `select r.id, r.user_id, r.code_salt, r.code_hash, r.attempts
         from password_resets r
         join users u on u.id = r.user_id
        where lower(r.email::text) = lower($1)
          and lower(u.email::text) = lower(r.email::text)
          and r.used_at is null and r.expires_at > now()
        order by r.created_at desc
        limit 1
        for update of r, u`,
      [email.trim().toLowerCase()],
    )
    if (!row) return { ok: false, error: "Invalid or expired verification code." }

    if (row.attempts >= MAX_RESET_ATTEMPTS) {
      await sql(
        `update password_resets set used_at = now() where user_id = $1 and used_at is null`,
        [row.user_id],
      )
      return { ok: false, error: "Too many failed attempts. Please request a new code." }
    }

    if (
      !row.code_hash.startsWith(RESET_HASH_PREFIX) ||
      !timingSafeEqualHex(
        row.code_hash.slice(RESET_HASH_PREFIX.length),
        hashResetCode(code, row.code_salt).slice(RESET_HASH_PREFIX.length),
      )
    ) {
      const exhausted = row.attempts + 1 >= MAX_RESET_ATTEMPTS
      await sql(
        `update password_resets set attempts = attempts + 1,
                used_at = case when attempts + 1 >= $2 then now() else used_at end
          where id = $1`,
        [row.id, MAX_RESET_ATTEMPTS],
      )
      return {
        ok: false,
        error: exhausted ? "Too many failed attempts. Please request a new code." : "Invalid or expired verification code.",
      }
    }

    await writePasswordChange(sql, row.user_id, salt, hash, "auth.password.reset", row.user_id)
    return { ok: true, userId: row.user_id }
  })
}

function hashVerificationCode(code: string, salt: string): string {
  const secret =
    process.env.EMAIL_VERIFICATION_SECRET || process.env.PASSWORD_RESET_SECRET || process.env.SUPABASE_DB_URL
  if (!secret) throw new Error("Email verification is not configured")
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`email-verification:${salt}:${code}`)
    .digest("hex")
  return `${RESET_HASH_PREFIX}${digest}`
}

export async function createVerificationCode(userId: string, email: string): Promise<string> {
  const code = String(crypto.randomInt(100000, 1000000))
  const salt = generateSalt()
  await transact(async (sql) => {
    await sql(`select id from users where id = $1 for update`, [userId])
    await sql(`update email_verifications set used_at = now() where user_id = $1 and used_at is null`, [userId])
    await sql(
      `insert into email_verifications (user_id, email, code_salt, code_hash, expires_at)
       values ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
      [userId, email, salt, hashVerificationCode(code, salt), VERIFICATION_MINUTES],
    )
  })
  return code
}

/** Seconds left before another verification email may be sent for this account. */
export async function verificationCooldownSeconds(userId: string): Promise<number> {
  const [row] = await queryAuthoritative<{ retry_after_seconds: number }>(
    `select greatest(0, ceil(extract(epoch from created_at + make_interval(secs => $2) - now())))::int
              as retry_after_seconds
       from email_verifications
      where user_id = $1 and used_at is null
      order by created_at desc limit 1`,
    [userId, VERIFICATION_COOLDOWN_SECONDS],
  )
  return Math.max(0, Number(row?.retry_after_seconds || 0))
}

export async function verifyEmailWithCode(
  email: string,
  code: string,
): Promise<{ ok: boolean; error?: string; userId?: string }> {
  return transact(async (sql) => {
    const [row] = await sql<{
      id: string
      user_id: string
      code_salt: string
      code_hash: string
      attempts: number
    }>(
      `select v.id, v.user_id, v.code_salt, v.code_hash, v.attempts
         from email_verifications v
         join users u on u.id = v.user_id
        where lower(v.email::text) = lower($1)
          and lower(u.email::text) = lower(v.email::text)
          and v.used_at is null and v.expires_at > now()
        order by v.created_at desc
        limit 1
        for update of v, u`,
      [email.trim().toLowerCase()],
    )
    if (!row) return { ok: false, error: "That code is invalid or has expired. Request a new one." }

    if (row.attempts >= MAX_VERIFICATION_ATTEMPTS) {
      await sql(
        `update email_verifications set used_at = now() where user_id = $1 and used_at is null`,
        [row.user_id],
      )
      return { ok: false, error: "Too many failed attempts. Request a new code." }
    }

    if (
      !row.code_hash.startsWith(RESET_HASH_PREFIX) ||
      !timingSafeEqualHex(
        row.code_hash.slice(RESET_HASH_PREFIX.length),
        hashVerificationCode(code, row.code_salt).slice(RESET_HASH_PREFIX.length),
      )
    ) {
      const exhausted = row.attempts + 1 >= MAX_VERIFICATION_ATTEMPTS
      await sql(
        `update email_verifications
            set attempts = attempts + 1,
                used_at = case when attempts + 1 >= $2 then now() else used_at end
          where id = $1`,
        [row.id, MAX_VERIFICATION_ATTEMPTS],
      )
      return {
        ok: false,
        error: exhausted
          ? "Too many failed attempts. Request a new code."
          : "That code is invalid or has expired. Request a new one.",
      }
    }

    await sql(`update email_verifications set used_at = now() where user_id = $1 and used_at is null`, [row.user_id])
    await sql(
      `update users set email_verified_at = coalesce(email_verified_at, now()), updated_at = now() where id = $1`,
      [row.user_id],
    )
    await sql(
      `insert into audit_log (actor_user_id, action, target, metadata) values ($1, 'auth.email.verified', $1, '{}'::jsonb)`,
      [row.user_id],
    )
    return { ok: true, userId: row.user_id }
  })
}
