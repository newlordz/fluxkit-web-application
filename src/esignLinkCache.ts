export interface CachedSigningLink {
  id: string
  name: string
  email: string
  link: string
}

export interface CachedSigningRequest {
  requestId: string
  documentName: string
  expiresAt: string
  links: CachedSigningLink[]
}

type StorageLike = { getItem(key: string): string | null; setItem(key: string, value: string): void }

const STORAGE_KEY = "mfpro.esign.links.v1"
const MAX_ENTRIES = 20

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

function isLink(value: unknown): value is CachedSigningLink {
  if (!value || typeof value !== "object") return false
  const link = value as Record<string, unknown>
  return (
    typeof link.id === "string" &&
    typeof link.name === "string" &&
    typeof link.email === "string" &&
    typeof link.link === "string" &&
    /^https?:\/\//.test(link.link)
  )
}

function readEntries(storage: StorageLike): CachedSigningRequest[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) || "[]")
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is CachedSigningRequest => {
      if (!entry || typeof entry !== "object") return false
      const item = entry as Record<string, unknown>
      return (
        typeof item.requestId === "string" &&
        typeof item.documentName === "string" &&
        typeof item.expiresAt === "string" &&
        Array.isArray(item.links) &&
        item.links.every(isLink)
      )
    })
  } catch {
    return []
  }
}

export function rememberSigningLinks(entry: CachedSigningRequest, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return
  const entries = readEntries(storage).filter((item) => item.requestId !== entry.requestId)
  entries.unshift({ ...entry, links: entry.links.filter(isLink) })
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)))
  } catch {
    // Storage can be full or blocked; the links were already shown once.
  }
}

export function cachedSigningLinks(requestId: string, storage: StorageLike | null = defaultStorage()): CachedSigningLink[] {
  if (!storage) return []
  const entry = readEntries(storage).find((item) => item.requestId === requestId)
  if (!entry) return []
  const expiry = Date.parse(entry.expiresAt)
  if (!Number.isFinite(expiry) || expiry <= Date.now()) return []
  return entry.links
}
