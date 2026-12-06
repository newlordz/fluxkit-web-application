/**
 * Sent-document entries the owner removed from the list. Removing is a display
 * choice: the server keeps the request and its signed copy until it expires, so
 * "Show removed" can bring an entry back.
 */

const DISMISSED_KEY = "masterfilepro-esign-dismissed"

const MAX_DISMISSED_IDS = 200

function getStorage(): Storage | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage
  } catch {}

  return null
}

export function getDismissedRequestIds(): string[] {
  const storage = getStorage()

  if (!storage) return []

  let raw: string | null = null

  try {
    raw = storage.getItem(DISMISSED_KEY)
  } catch {
    return []
  }

  if (!raw) return []

  try {
    const value: unknown = JSON.parse(raw)

    if (!Array.isArray(value)) return []

    return value.filter(
      (id): id is string => typeof id === "string" && id.trim().length > 0,
    )
  } catch {
    return []
  }
}

export function dismissSigningRequest(id: string): string[] {
  const clean = typeof id === "string" ? id.trim() : ""

  if (!clean) return getDismissedRequestIds()

  const next = getDismissedRequestIds().filter((entry) => entry !== clean)

  next.push(clean)

  const capped = next.slice(-MAX_DISMISSED_IDS)

  const storage = getStorage()

  if (storage) {
    try {
      storage.setItem(DISMISSED_KEY, JSON.stringify(capped))
    } catch {}
  }

  return capped
}
