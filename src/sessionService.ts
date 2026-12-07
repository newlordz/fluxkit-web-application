// Server-issued session tokens. Privileged /api endpoints require these;
// the old `x-fluxkit-role` header granted nothing because a browser could set it.

const TOKEN_KEY = "masterfilepro-session-token"

export interface ServerSession {
  token: string
  expiresAt: string
  mustResetPassword?: boolean
  verificationSent?: boolean
  user: {
    id: string
    email: string
    name: string
    role: "admin" | "sub-admin" | "user"
    subscriptionTier: "standard" | "pro"
    proStatus: "none" | "pending" | "active"
    proExpiresAt?: string | null
    unlockedTools: string[]
    provider: "email" | "google"
    emailVerified?: boolean
  }
}

const LEGACY_TOKEN_KEY = TOKEN_KEY

/**
 * Entitlements cached in storage are display data, not proof: a visitor can edit
 * sessionStorage. Paid and admin access therefore also requires a session the
 * server confirmed during this page load, and the verified entitlements are
 * fingerprinted so a later edit to the cached tier or role stops matching. The
 * marker lives only in memory, so a forged record cannot reproduce it on reload.
 */
type VerifiedEntitlements = {
  id?: string
  role?: string
  subscriptionTier?: string
  proStatus?: string
  unlockedTools?: string[]
}

let verifiedFingerprint: string | null = null

function entitlementFingerprint(user: VerifiedEntitlements): string {
  return JSON.stringify([
    user.id || "",
    user.role || "",
    user.subscriptionTier || "",
    user.proStatus || "",
    [...(user.unlockedTools || [])].sort(),
  ])
}

export function markSessionVerified(user: VerifiedEntitlements | null): void {
  verifiedFingerprint = user ? entitlementFingerprint(user) : null
}

export function isSessionVerified(user: VerifiedEntitlements | null | undefined): boolean {
  return Boolean(user && verifiedFingerprint) && verifiedFingerprint === entitlementFingerprint(user!)
}

export function clearSessionVerification(): void {
  verifiedFingerprint = null
}

function getTokenStore(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null
  } catch {
    return null
  }
}

function clearLegacyToken(): void {
  try {
    window.localStorage?.removeItem(LEGACY_TOKEN_KEY)
  } catch {}
}

export function getSessionToken(): string | null {
  const storage = getTokenStore()
  if (!storage) return null
  try {
    const current = storage.getItem(TOKEN_KEY)
    if (current) return current
    const legacy = window.localStorage?.getItem(LEGACY_TOKEN_KEY)
    if (legacy) {
      storage.setItem(TOKEN_KEY, legacy)
      clearLegacyToken()
      return legacy
    }
  } catch {}
  return null
}

export function setSessionToken(token: string): void {
  getTokenStore()?.setItem(TOKEN_KEY, token)
  clearLegacyToken()
}

export function clearSessionToken(): void {
  getTokenStore()?.removeItem(TOKEN_KEY)
  clearLegacyToken()
}

const DEVICE_ID_KEY = "masterfilepro-device-id"

/**
 * A random id kept in this browser so one machine is recognised across
 * networks. It is not a credential: the server stores only a one-way digest.
 */
export function getDeviceId(): string | null {
  try {
    const storage = typeof window !== "undefined" ? window.localStorage : null
    if (!storage) return null
    const stored = storage.getItem(DEVICE_ID_KEY)
    if (stored && /^[A-Za-z0-9_-]{16,64}$/.test(stored)) return stored
    const api = typeof window !== "undefined" ? window.crypto : undefined
    let raw = ""
    if (api && typeof api.randomUUID === "function") {
      raw = api.randomUUID()
    } else if (api && typeof api.getRandomValues === "function") {
      const bytes = new Uint8Array(16)
      api.getRandomValues(bytes)
      raw = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
    }
    if (!raw) return null
    const id = `dev_${raw.replace(/-/g, "")}`
    storage.setItem(DEVICE_ID_KEY, id)
    return id
  } catch {
    return null
  }
}

export function deviceHeaders(): Record<string, string> {
  const id = getDeviceId()
  return id ? { "X-Masterfile-Device": id } : {}
}

/** A device the account has signed in from, as shown in the chooser. */
export interface LoginDeviceSummary {
  id: string
  label: string
  maskedIp?: string | null
  lastSeenAt: string
  current?: boolean
}

export class DeviceLimitError extends Error {
  devices: LoginDeviceSummary[]

  constructor(devices: LoginDeviceSummary[], message?: string) {
    super(message || "This account is signed in on the maximum of two devices for Pro.")
    this.name = "DeviceLimitError"
    this.devices = devices
  }
}

/** Authorization header for privileged requests; empty when signed out. */
export function authHeaders(
  extra: Record<string, string> = {},
): Record<string, string> {
  const token = getSessionToken()
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra
}

/**
 * Boot-time readers often want the same record (the admin config holds the
 * profile, tool tiers and prices). Concurrent GETs of one path collapse into a
 * single request so a page load issues exactly one call per endpoint.
 */
const inflightGets = new Map<string, Promise<any | null>>()

export function sharedGetJson(path: string): Promise<any | null> {
  const existing = inflightGets.get(path)
  if (existing) return existing

  const pending = (async () => {
    try {
      const res = await fetch(path, { headers: authHeaders() })
      return res.ok ? await res.json().catch(() => null) : null
    } catch {
      // Unreachable endpoint: the caller keeps its offline behaviour.
      return null
    }
  })().finally(() => {
    if (inflightGets.get(path) === pending) inflightGets.delete(path)
  })

  inflightGets.set(path, pending)
  return pending
}

export async function serverSignIn(
  email: string,
  password: string,
  removeDeviceId?: string,
): Promise<ServerSession | null> {
  let data: any
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...deviceHeaders() },
      body: JSON.stringify({
        email,
        password,
        ...(removeDeviceId ? { removeDeviceId } : {}),
      }),
    })
    data = await res.json().catch(() => null)
  } catch {
    return null
  }
  if (!data?.ok || !data?.token) {
    if (data?.code === "device_limit") throw new DeviceLimitError(data.devices || [], data.error)
    if (data?.code === "password_reset_required") throw new Error(data.error)
    return null
  }
  setSessionToken(data.token)
  return data as ServerSession
}

export async function serverListDevices(): Promise<{
  ok: boolean
  pro?: boolean
  limit?: number
  devices?: LoginDeviceSummary[]
} | null> {
  if (!getSessionToken()) return null
  try {
    const res = await fetch("/api/auth/devices", { headers: { ...authHeaders(), ...deviceHeaders() } })
    return (await res.json().catch(() => null)) as any
  } catch {
    return null
  }
}

export async function serverRemoveDevice(
  deviceId: string,
): Promise<{ ok: boolean; error?: string } | null> {
  if (!getSessionToken()) return null
  return postJson(
    "/api/auth/devices",
    { deviceId },
    { ...authHeaders(), ...deviceHeaders() },
  )
}

/** Creates the account server-side; browser-local credentials never authenticate. */
export async function serverSignUp(
  name: string,
  email: string,
  password: string,
): Promise<{ session?: ServerSession ; error?: string }> {
  try {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    })
    const data = await res.json().catch(() => null)
    if (res.ok && data?.ok && data?.token) {
      setSessionToken(data.token)
      return { session: data as ServerSession }
    }
    return { error: data?.error || "Could not create that account. Please try again." }
  } catch {
    return { error: "Account creation is unavailable. Please check your connection and try again." }
  }
}

export async function serverSignOut(): Promise<void> {
  const token = getSessionToken()
  clearSessionToken()
  if (!token) return
  try {
    await fetch("/api/auth/session", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    // The local token is already gone; a failed revoke is not worth surfacing.
  }
}

/**
 * Ends every server session for this account, including this one. The local
 * token is always cleared; `false` means the server could not be reached, so
 * other devices may still be signed in and the UI must say so.
 */
export async function serverSignOutAll(): Promise<boolean> {
  const token = getSessionToken()
  clearSessionToken()
  clearSessionVerification()
  if (!token) return true
  try {
    const res = await fetch("/api/auth/sign-out-all", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    })
    const data = await res.json().catch(() => null)
    return Boolean(res.ok && data?.ok)
  } catch {
    return false
  }
}

/** Changing your own password. Returns null when there is no server session to authorise it. */
export async function serverChangePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: boolean ; error?: string ; message?: string ; token?: string ; expiresAt?: string } | null> {
  if (!getSessionToken()) return null
  const result = await postJson<{
    ok: boolean
    error?: string
    message?: string
    token?: string
    expiresAt?: string
  }>(
    "/api/auth/password",
    { currentPassword, newPassword },
    authHeaders(),
  )
  if (result?.ok && result.token) setSessionToken(result.token)
  return result
}

/** Administrator-set password for another account; the server re-checks the role. */
export async function serverResetPassword(
  userIdOrEmail: string,
  newPassword: string,
): Promise<{ ok: boolean ; error?: string ; token?: string ; expiresAt?: string } | null> {
  if (!getSessionToken()) return null
  return postJson(
    "/api/auth/password",
    { userId: userIdOrEmail, newPassword },
    authHeaders(),
  )
}

export async function serverRequestPasswordReset(
  email: string,
): Promise<{ ok: boolean; message?: string; error?: string } | null> {
  return postJson("/api/auth/reset-request", { email })
}

export async function serverConfirmPasswordReset(
  email: string,
  code: string,
  newPassword: string,
): Promise<{ ok: boolean ; message?: string ; error?: string } | null> {
  return postJson("/api/auth/reset-confirm", { email, code, newPassword })
}

export async function serverVerifyEmail(
  email: string,
  code: string,
): Promise<{ ok: boolean; message?: string; error?: string } | null> {
  return postJson("/api/auth/verify-email", { email, code })
}

export async function serverResendVerification(): Promise<{ ok: boolean; message?: string; error?: string } | null> {
  if (!getSessionToken()) return null
  return postJson("/api/auth/resend-verification", {}, authHeaders())
}

async function postJson<T>(
  path: string,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<T | null> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...extraHeaders },
      body: JSON.stringify(payload),
    })
    return (await res.json().catch(() => null)) as T | null
  } catch {
    // Unreachable endpoint: callers keep their offline behaviour.
    return null
  }
}

export type SessionCheck = { state: "none" } | { state: "offline" } | {
  state: "expired"
} | { state: "valid" ; session: ServerSession }

/**
 * Distinguishes "the server rejected this session" from "the server is unreachable":
 * only a rejection may sign the user out, otherwise a dropped network would.
 */
export async function verifySession(): Promise<SessionCheck> {
  const token = getSessionToken()
  if (!token) {
    clearSessionVerification()
    return { state: "none" }
  }

  try {
    const res = await fetch("/api/auth/session", {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (res.ok) {
      const data = await res.json().catch(() => null)
      if (data?.ok && data.user) {
        markSessionVerified(data.user)
        return { state: "valid", session: data as ServerSession }
      }
    } else if (res.status !== 401 && res.status !== 403) {
      return { state: "offline" }
    }
    clearSessionToken()
    clearSessionVerification()
    return { state: "expired" }
  } catch {
    return { state: "offline" }
  }
}

/** Refresh the server's view of the signed-in user; null when there is no valid session. */
export async function serverSession(): Promise<ServerSession["user"] | null> {
  const check = await verifySession()
  return check.state === "valid" ? check.session.user : null
}
