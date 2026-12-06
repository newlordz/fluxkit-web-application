/**
 * Keeps a Paystack reference that the return page could not confirm, so a later
 * load can retry verification. The webhook remains the primary settlement path;
 * this only closes the case where browser verification errored before the
 * reference was removed from the URL.
 */

export interface PendingPayment {
  reference: string

  savedAt: number

  attempts: number
}

export const PENDING_PAYMENT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export const PENDING_PAYMENT_MAX_ATTEMPTS = 6

const PENDING_PAYMENT_KEY = "masterfilepro-pending-payment"

function getStorage(): Storage | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage
  } catch {}

  return null
}

function parse(raw: string | null, now: number): PendingPayment | null {
  if (!raw) return null

  let value: unknown

  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }

  if (!value || typeof value !== "object") return null

  const record = value as Partial<PendingPayment>

  if (typeof record.reference !== "string" || !record.reference) return null

  if (typeof record.savedAt !== "number" || !Number.isFinite(record.savedAt)) {
    return null
  }

  if (
    typeof record.attempts !== "number" ||
    !Number.isFinite(record.attempts) ||
    record.attempts < 0
  ) {
    return null
  }

  if (now - record.savedAt > PENDING_PAYMENT_MAX_AGE_MS) return null

  return {
    reference: record.reference,

    savedAt: record.savedAt,

    attempts: Math.floor(record.attempts),
  }
}

function persist(record: PendingPayment): void {
  const storage = getStorage()

  if (!storage) return

  try {
    storage.setItem(PENDING_PAYMENT_KEY, JSON.stringify(record))
  } catch {}
}

export function savePendingPayment(reference: string, now = Date.now()): void {
  const clean = typeof reference === "string" ? reference.trim() : ""

  if (!clean) return

  persist({ reference: clean, savedAt: now, attempts: 0 })
}

export function loadPendingPayment(now = Date.now()): PendingPayment | null {
  const storage = getStorage()

  if (!storage) return null

  let raw: string | null = null

  try {
    raw = storage.getItem(PENDING_PAYMENT_KEY)
  } catch {
    return null
  }

  const record = parse(raw, now)

  if (!record) {
    clearPendingPayment()

    return null
  }

  if (record.attempts >= PENDING_PAYMENT_MAX_ATTEMPTS) {
    clearPendingPayment()

    return null
  }

  return record
}

export function recordPendingAttempt(now = Date.now()): void {
  const pending = loadPendingPayment(now)

  if (!pending) return

  persist({ ...pending, attempts: pending.attempts + 1 })
}

export function clearPendingPayment(): void {
  const storage = getStorage()

  if (!storage) return

  try {
    storage.removeItem(PENDING_PAYMENT_KEY)
  } catch {}
}
