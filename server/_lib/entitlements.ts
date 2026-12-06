export type EntitlementFields = {
  subscription_tier?: string | null
  pro_status?: string | null
  pro_expires_at?: string | Date | null
  unlocked_tools?: string[] | null
  unlock_expires_at?: Record<string, string> | null
}

function expiryMs(value: unknown): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

// A missing key means the unlock was granted before expiry tracking existed (or by
// an administrator), so it stays permanent. A present but unreadable date fails
// closed rather than granting access forever.
export function unlockIsActive(fields: EntitlementFields, toolId: string, now = Date.now()): boolean {
  if (!(fields.unlocked_tools || []).includes(toolId)) return false
  const value = fields.unlock_expires_at?.[toolId]
  if (value === undefined || value === null || value === "") return true
  const expiresAt = expiryMs(value)
  return expiresAt !== null && expiresAt > now
}

export function proIsActive(fields: EntitlementFields, now = Date.now()): boolean {
  if (fields.subscription_tier !== "pro" || fields.pro_status !== "active") return false
  const expiresAt = expiryMs(fields.pro_expires_at)
  return expiresAt === null || expiresAt > now
}

export function serializeEntitlements(fields: EntitlementFields, now = Date.now()) {
  const pro = proIsActive(fields, now)
  const expiresAt = expiryMs(fields.pro_expires_at)
  return {
    subscriptionTier: pro ? "pro" : "standard",
    proStatus: pro ? "active" : "none",
    proExpiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    unlockedTools: (fields.unlocked_tools || []).filter((tool) => unlockIsActive(fields, tool, now)),
  }
}
