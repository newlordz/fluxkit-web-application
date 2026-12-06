import type { SignaturePlacement, SignerRecord } from "../shared/signatureEngine"

// One in-progress signing draft per browser profile (and per signed-in account),
// so a refresh or a trip to the signer link does not throw the setup away.

const DB_NAME = "MasterfileproSignDraftDB"
const DB_VERSION = 1
const STORE_NAME = "drafts"
const RECORD_VERSION = 1

export interface SavedSignDraft {
  fileName: string
  bytes: Uint8Array
  pages: { width: number; height: number }[]
  signers: SignerRecord[]
  placements: SignaturePlacement[]
  savedAt: number
}

interface StoredSignDraft extends SavedSignDraft {
  key: string
  version: number
}

function currentScope(): string {
  try {
    const token = window.sessionStorage.getItem("masterfilepro-session-token")
    const raw = token ? window.sessionStorage.getItem("masterfilepro-current-user") : null
    const user = raw ? JSON.parse(raw) : null
    if (typeof user?.id === "string" && user.id) return `user:${user.id}`
  } catch {}
  return "guest"
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDraftDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !window.indexedDB) return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" })
        }
      }
      request.onsuccess = (event) => {
        const db = (event.target as IDBOpenDBRequest).result
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        resolve(db)
      }
      request.onerror = () => {
        dbPromise = null
        resolve(null)
      }
      request.onblocked = () => resolve(null)
    } catch {
      dbPromise = null
      resolve(null)
    }
  })
  return dbPromise
}

export async function saveSignDraft(draft: SavedSignDraft): Promise<void> {
  const db = await openDraftDatabase()
  if (!db) return
  const record: StoredSignDraft = {
    ...draft,
    key: currentScope(),
    version: RECORD_VERSION,
    savedAt: Date.now(),
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite")
      tx.objectStore(STORE_NAME).put(record)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function loadSignDraft(): Promise<SavedSignDraft | null> {
  const key = currentScope()
  const db = await openDraftDatabase()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly")
      const request = tx.objectStore(STORE_NAME).get(key)
      request.onsuccess = () => {
        const record = request.result as StoredSignDraft | undefined
        const valid =
          record?.version === RECORD_VERSION &&
          record.bytes instanceof Uint8Array &&
          record.bytes.length > 0 &&
          Array.isArray(record.pages) &&
          record.pages.length > 0 &&
          Array.isArray(record.signers) &&
          Array.isArray(record.placements)
        resolve(valid ? record : null)
      }
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export interface AccountDraftSummary {
  savedAt: number
}

// Session storage empties when the tab closes, so a draft saved while signed in
// no longer matches this page load's scope. Report that it exists (without its
// contents or file name) so the visitor can sign back in to open it.
export async function findAccountDraftOutsideScope(): Promise<AccountDraftSummary | null> {
  const key = currentScope()
  const db = await openDraftDatabase()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly")
      const request = tx.objectStore(STORE_NAME).getAll()
      request.onsuccess = () => {
        const records = (request.result || []) as StoredSignDraft[]
        const others = records.filter(
          (record) =>
            record &&
            typeof record.key === "string" &&
            record.key !== key &&
            record.key.startsWith("user:") &&
            record.version === RECORD_VERSION &&
            typeof record.savedAt === "number" &&
            record.bytes instanceof Uint8Array &&
            record.bytes.length > 0,
        )
        if (!others.length) return resolve(null)
        others.sort((a, b) => b.savedAt - a.savedAt)
        resolve({ savedAt: others[0].savedAt })
      }
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function clearSignDraft(): Promise<void> {
  const key = currentScope()
  const db = await openDraftDatabase()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite")
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}
