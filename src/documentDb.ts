import type { SessionDocument } from "./services"

const DB_NAME = "MasterfileproDocumentsDB"
const DB_VERSION = 2
const DOC_STORE = "documents"
const META_STORE = "metadata"
const INITIALIZED_PREFIX = "masterfilepro_db_initialized:"
const LEGACY_INITIALIZED_KEY = "masterfilepro_db_initialized"
const LEGACY_DOCUMENT_CACHE_KEY = "masterfilepro-session-docs"
const DOCUMENT_CACHE_PREFIX = "masterfilepro-session-docs:"

type StoredDocument = SessionDocument & {
  persistedAt?: number
  ownerId: string
  storageKey: string
}

export interface DatabaseStats {
  count: number
  totalBytes: number
  formattedSize: string
}

let dbInstance: IDBDatabase | null = null

export function getDocumentScope(): string {
  if (typeof window === "undefined") return "guest"
  try {
    const token = window.sessionStorage.getItem("masterfilepro-session-token")
    const raw = token ? window.sessionStorage.getItem("masterfilepro-current-user") : null
    const user = raw ? JSON.parse(raw) : null
    if (typeof user?.id === "string" && user.id) return `user:${user.id}`
  } catch {}
  return "guest"
}

export function getDocumentStorageKey(id: string): string {
  return `${getDocumentScope()}:${id}`
}

export function removeLegacyDocumentSessionCache(): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.removeItem(LEGACY_DOCUMENT_CACHE_KEY)
  } catch {}
}

export function clearDocumentSessionCache(): void {
  if (typeof window === "undefined") return
  removeLegacyDocumentSessionCache()
  try {
    const storage = window.sessionStorage
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index)
      if (key?.startsWith(DOCUMENT_CACHE_PREFIX)) storage.removeItem(key)
    }
  } catch {}
}

export function isDatabaseSupported(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined"
}

export function openDocumentDatabase(): Promise<IDBDatabase | null> {
  if (!isDatabaseSupported()) return Promise.resolve(null)
  if (dbInstance) return Promise.resolve(dbInstance)

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result
        if (db.objectStoreNames.contains(DOC_STORE) && event.oldVersion < DB_VERSION) {
          db.deleteObjectStore(DOC_STORE)
        }
        if (!db.objectStoreNames.contains(DOC_STORE)) {
          const store = db.createObjectStore(DOC_STORE, { keyPath: "storageKey" })
          store.createIndex("ownerId", "ownerId", { unique: false })
          store.createIndex("name", "name", { unique: false })
          store.createIndex("category", "category", { unique: false })
          store.createIndex("toolSource", "toolSource", { unique: false })
          store.createIndex("persistedAt", "persistedAt", { unique: false })
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "key" })
        }
      }
      request.onsuccess = (event) => {
        dbInstance = (event.target as IDBOpenDBRequest).result
        dbInstance.onclose = () => {
          dbInstance = null
        }
        dbInstance.onversionchange = () => {
          dbInstance?.close()
          dbInstance = null
        }
        dbInstance.onerror = () => {}
        try {
          window.localStorage.removeItem(LEGACY_INITIALIZED_KEY)
        } catch {}
        resolve(dbInstance)
      }
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function isDatabaseInitialized(): Promise<boolean> {
  const scope = getDocumentScope()
  if (typeof window !== "undefined") {
    try {
      if (window.localStorage.getItem(`${INITIALIZED_PREFIX}${scope}`) === "true") return true
    } catch {}
  }

  const db = await openDocumentDatabase()
  if (!db || getDocumentScope() !== scope) return false
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(META_STORE, "readonly")
      const req = tx.objectStore(META_STORE).get(`is_initialized:${scope}`)
      req.onsuccess = () => resolve(getDocumentScope() === scope && !!req.result?.value)
      req.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function markDatabaseInitialized(scope = getDocumentScope()): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`${INITIALIZED_PREFIX}${scope}`, "true")
    } catch {}
  }

  const db = await openDocumentDatabase()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(META_STORE, "readwrite")
      tx.objectStore(META_STORE).put({ key: `is_initialized:${scope}`, value: true, updatedAt: Date.now() })
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function dbSaveDocument(
  doc: SessionDocument & { persistedAt?: number },
): Promise<SessionDocument> {
  const scope = getDocumentScope()
  const record: StoredDocument = {
    ...doc,
    ownerId: scope,
    storageKey: `${scope}:${doc.id}`,
    persistedAt: doc.persistedAt || Date.now(),
  }
  const db = await openDocumentDatabase()
  if (!db) return doc

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DOC_STORE, "readwrite")
      const req = tx.objectStore(DOC_STORE).put(record)
      req.onsuccess = () => markDatabaseInitialized(scope).then(() => resolve(record))
      req.onerror = () => resolve(record)
    } catch {
      resolve(record)
    }
  })
}

export async function dbGetAllDocuments(): Promise<SessionDocument[]> {
  const scope = getDocumentScope()
  const db = await openDocumentDatabase()
  if (!db || getDocumentScope() !== scope) return []

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DOC_STORE, "readonly")
      const req = tx.objectStore(DOC_STORE).index("ownerId").getAll(scope)
      req.onsuccess = () => {
        if (getDocumentScope() !== scope) {
          resolve([])
          return
        }
        const results = (req.result || []) as StoredDocument[]
        results.sort((a, b) => (b.persistedAt || 0) - (a.persistedAt || 0))
        resolve(results)
      }
      req.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

export async function dbGetDocument(id: string): Promise<SessionDocument | null> {
  const scope = getDocumentScope()
  const db = await openDocumentDatabase()
  if (!db || getDocumentScope() !== scope) return null

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DOC_STORE, "readonly")
      const req = tx.objectStore(DOC_STORE).get(`${scope}:${id}`)
      req.onsuccess = () => resolve(
        getDocumentScope() === scope && req.result?.ownerId === scope ? req.result : null,
      )
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function dbDeleteDocument(id: string): Promise<boolean> {
  const scope = getDocumentScope()
  const db = await openDocumentDatabase()
  if (!db) return false

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DOC_STORE, "readwrite")
      const req = tx.objectStore(DOC_STORE).delete(`${scope}:${id}`)
      req.onsuccess = () => markDatabaseInitialized(scope).then(() => resolve(true))
      req.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function dbClearAllDocuments(): Promise<void> {
  const scope = getDocumentScope()
  const db = await openDocumentDatabase()
  if (!db) return

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DOC_STORE, "readwrite")
      const index = tx.objectStore(DOC_STORE).index("ownerId")
      const req = index.openCursor(scope)
      req.onsuccess = () => {
        const cursor = req.result
        if (cursor) {
          cursor.delete()
          cursor.continue()
        }
      }
      tx.oncomplete = () => markDatabaseInitialized(scope).then(() => resolve())
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function dbGetStorageStats(): Promise<DatabaseStats> {
  const scope = getDocumentScope()
  const docs = await dbGetAllDocuments()
  if (getDocumentScope() !== scope) return { count: 0, totalBytes: 0, formattedSize: "0 B" }
  let totalBytes = 0
  for (const doc of docs) {
    if (doc.rawSize) totalBytes += doc.rawSize
    else if (doc.blob) totalBytes += doc.blob.size
    else if (doc.contentSnippet) totalBytes += doc.contentSnippet.length
  }

  const formattedSize = totalBytes >= 1024 * 1024
    ? `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`
    : totalBytes >= 1024
      ? `${(totalBytes / 1024).toFixed(1)} KB`
      : `${totalBytes} B`

  return { count: docs.length, totalBytes, formattedSize }
}
