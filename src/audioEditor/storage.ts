import type { Clip } from "./model.ts"

export interface StoredSource {
  id: string
  name: string
  type: string
  size: number
  lastModified: number
  duration: number
}

export interface StoredProject {
  id: string
  name: string
  kind: "draft" | "saved"
  revision: number
  createdAt: number
  updatedAt: number
  state: {
    clips: Clip[]
    sources: StoredSource[]
    exportFormat: "mp3" | "wav"
    exportBitrate: 128 | 192
  }
}

export interface SourceBlob {
  id: string
  blob: Blob
}

export interface ProjectSummary {
  id: string
  name: string
  kind: "draft" | "saved"
  revision: number
  updatedAt: number
  size: number
}

export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; reason: "conflict" | "quota" | "unavailable"; latest?: StoredProject }

interface ProjectOwner {
  projectId: string
  tabId: string
  heartbeatAt: number
}

export const OWNER_STALE_MS = 15_000

export function failureReason(error: unknown): "quota" | "unavailable" {
  const name = (error as { name?: string } | null)?.name
  if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") return "quota"
  return "unavailable"
}

const toSaveFailure = (error: unknown): SaveResult => ({ ok: false, reason: failureReason(error) })

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function createProjectStore(factory: IDBFactory, dbName = "masterfilepro-audio") {
  let opened: Promise<IDBDatabase> | null = null

  function openDb(): Promise<IDBDatabase> {
    if (opened) return opened
    opened = new Promise((resolve, reject) => {
      const req = factory.open(dbName, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        db.createObjectStore("projects", { keyPath: "id" })
        db.createObjectStore("sources", { keyPath: "id" })
        db.createObjectStore("owners", { keyPath: "projectId" })
        db.createObjectStore("meta", { keyPath: "key" })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    return opened
  }

  async function write(
    project: StoredProject,
    blobs: SourceBlob[],
    expected?: number,
    writer?: string,
  ): Promise<SaveResult> {
    try {
      const db = await openDb()
      return await new Promise<SaveResult>((resolve) => {
        const txn = db.transaction(writer ? ["projects", "sources", "owners"] : ["projects", "sources"], "readwrite")
        const projects = txn.objectStore("projects")
        const sources = txn.objectStore("sources")
        let result: SaveResult | undefined
        const putAll = (next: StoredProject) => {
          projects.put(next)
          for (const { id, blob } of blobs) sources.put({ id, blob })
          result = { ok: true, revision: next.revision }
        }
        // Only oncomplete may report the queued result: an ok:true queued there is a real commit,
        // whereas an ok:true queued before a commit-time failure would be a lie. A conflict must
        // survive aborting, so an already-failed result is kept as-is.
        txn.oncomplete = () => resolve(result ?? { ok: false, reason: "unavailable" })
        const failWrite = () =>
          resolve(result && !result.ok ? result : toSaveFailure(txn.error))
        txn.onerror = failWrite
        txn.onabort = failWrite
        const commitRevision = () => {
          if (expected === undefined) {
            // A draft must not lower the stored revision, and a snapshot that is already behind
            // storage must not replace newer content: that is the shape of a stale tab writing
            // after another tab saved. Report it so the caller can demote instead of overwriting.
            const get = projects.get(project.id)
            get.onsuccess = () => {
              const current = get.result as StoredProject | undefined
              if (current && project.revision < current.revision) {
                result = { ok: false, reason: "conflict", latest: current }
                return
              }
              putAll({
                ...project,
                revision: Math.max(project.revision, current?.revision ?? 0),
                updatedAt: Date.now(),
              })
            }
            get.onerror = () => {
              result = toSaveFailure(get.error)
              try { txn.abort() } catch { /* already closed */ }
            }
            return
          }
          const get = projects.get(project.id)
          get.onsuccess = () => {
            const current = get.result as StoredProject | undefined
            if (current && current.revision !== expected) {
              result = { ok: false, reason: "conflict", latest: current }
              return
            }
            putAll({
              ...project,
              kind: "saved",
              revision: (current?.revision ?? 0) + 1,
              updatedAt: Date.now(),
            })
          }
          get.onerror = () => {
            result = toSaveFailure(get.error)
            try { txn.abort() } catch { /* already closed */ }
          }
        }
        if (!writer) {
          commitRevision()
          return
        }
        // The owner row the caller read before queueing this write can be stale by the time it
        // lands, so re-check it inside the same transaction and keep a self-owned row fresh.
        const owners = txn.objectStore("owners")
        const getOwner = owners.get(project.id)
        getOwner.onsuccess = () => {
          const now = Date.now()
          const owner = getOwner.result as ProjectOwner | undefined
          if (owner && owner.tabId !== writer && now - owner.heartbeatAt < OWNER_STALE_MS) {
            result = { ok: false, reason: "conflict" }
            return
          }
          if (owner?.tabId === writer) owners.put({ projectId: project.id, tabId: writer, heartbeatAt: now })
          commitRevision()
        }
        getOwner.onerror = () => {
          result = toSaveFailure(getOwner.error)
          try { txn.abort() } catch { /* already closed */ }
        }
      })
    } catch (error) {
      return toSaveFailure(error)
    }
  }

  return {
    saveDraft: (project: StoredProject, blobs: SourceBlob[] = [], writer?: string) =>
      write(project, blobs, undefined, writer),
    saveProject: (project: StoredProject, blobs: SourceBlob[], expectedRevision: number, writer?: string) =>
      write(project, blobs, expectedRevision, writer),

    async load(id: string): Promise<StoredProject | null> {
      const db = await openDb()
      return (await request(db.transaction("projects").objectStore("projects").get(id))) ?? null
    },

    async loadSource(id: string): Promise<Blob | null> {
      const db = await openDb()
      const row = await request<{ blob: Blob } | undefined>(
        db.transaction("sources").objectStore("sources").get(id),
      )
      return row?.blob ?? null
    },

    async list(): Promise<ProjectSummary[]> {
      const db = await openDb()
      const rows = await request<StoredProject[]>(
        db.transaction("projects").objectStore("projects").getAll(),
      )
      return rows
        .map((row) => ({
          id: row.id,
          name: row.name,
          kind: row.kind,
          revision: row.revision,
          updatedAt: row.updatedAt,
          size: row.state.sources.reduce((sum, source) => sum + source.size, 0),
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    },

    async deleteProject(id: string): Promise<void> {
      const db = await openDb()
      await request(db.transaction("projects", "readwrite").objectStore("projects").delete(id))
      const remaining = await request<StoredProject[]>(
        db.transaction("projects").objectStore("projects").getAll(),
      )
      const referenced = new Set(remaining.flatMap((row) => row.state.sources.map((s) => s.id)))
      const allKeys = await request<IDBValidKey[]>(
        db.transaction("sources").objectStore("sources").getAllKeys(),
      )
      const txn = db.transaction("sources", "readwrite")
      for (const key of allKeys) {
        if (!referenced.has(String(key))) txn.objectStore("sources").delete(key)
      }
      await new Promise<void>((resolve) => {
        txn.oncomplete = () => resolve()
        txn.onabort = () => resolve()
      })
    },

    async claim(projectId: string, tabId: string, now = Date.now()): Promise<boolean> {
      const db = await openDb()
      return new Promise((resolve) => {
        const txn = db.transaction("owners", "readwrite")
        const owners = txn.objectStore("owners")
        let allowed = false
        const get = owners.get(projectId)
        get.onsuccess = () => {
          const current = get.result as ProjectOwner | undefined
          if (current && current.tabId !== tabId && now - current.heartbeatAt < OWNER_STALE_MS) return
          allowed = true
          owners.put({ projectId, tabId, heartbeatAt: now })
        }
        txn.oncomplete = () => resolve(allowed)
        txn.onerror = () => resolve(false)
        txn.onabort = () => resolve(false)
      })
    },

    async heartbeat(projectId: string, tabId: string, now = Date.now()): Promise<void> {
      const db = await openDb()
      const txn = db.transaction("owners", "readwrite")
      const owners = txn.objectStore("owners")
      const get = owners.get(projectId)
      get.onsuccess = () => {
        const current = get.result as ProjectOwner | undefined
        if (current?.tabId === tabId) owners.put({ projectId, tabId, heartbeatAt: now })
      }
      await new Promise<void>((resolve) => {
        txn.oncomplete = () => resolve()
        // An aborted read (e.g. closing the tab) otherwise leaves this promise pending forever.
        txn.onabort = () => resolve()
      })
    },

    async owner(projectId: string): Promise<ProjectOwner | null> {
      const db = await openDb()
      return (await request(db.transaction("owners").objectStore("owners").get(projectId))) ?? null
    },

    async release(projectId: string, tabId: string): Promise<void> {
      const db = await openDb()
      const txn = db.transaction("owners", "readwrite")
      const owners = txn.objectStore("owners")
      const get = owners.get(projectId)
      get.onsuccess = () => {
        if ((get.result as ProjectOwner | undefined)?.tabId === tabId) owners.delete(projectId)
      }
      await new Promise<void>((resolve) => {
        txn.oncomplete = () => resolve()
        txn.onabort = () => resolve()
      })
    },

    async estimate(): Promise<{ usage: number; quota: number } | null> {
      if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null
      try {
        const { usage = 0, quota = 0 } = await navigator.storage.estimate()
        return { usage, quota }
      } catch {
        return null
      }
    },

    async close(): Promise<void> {
      if (!opened) return
      const db = await opened
      db.close()
      opened = null
    },
  }
}

export type ProjectStore = ReturnType<typeof createProjectStore>
