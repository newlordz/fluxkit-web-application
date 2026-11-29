const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

class MemoryStorage {
  constructor() { this.values = new Map() }
  get length() { return this.values.size }
  key(index) { return Array.from(this.values.keys())[index] ?? null }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null }
  setItem(key, value) { this.values.set(key, String(value)) }
  removeItem(key) { this.values.delete(key) }
}

class FakeRequest {
  constructor() {
    this.result = undefined
    this.onsuccess = null
    this.onerror = null
  }
}

class FakeIndex {
  constructor(store, field) {
    this.store = store
    this.field = field
  }

  getAll(value) {
    return this.store.request(() =>
      Array.from(this.store.records.values()).filter((record) => record[this.field] === value),
    )
  }

  openCursor(value) {
    const keys = Array.from(this.store.records.entries())
      .filter(([, record]) => record[this.field] === value)
      .map(([key]) => key)
    return this.cursorRequest(keys, 0)
  }

  cursorRequest(keys, index) {
    return this.store.request(() => {
      if (index >= keys.length) return null
      const storageKey = keys[index]
      const indexRef = this
      return {
        get value() { return indexRef.store.records.get(storageKey) },
        delete() { indexRef.store.records.delete(storageKey) },
        continue() { indexRef.cursorRequest(keys, index + 1) },
      }
    })
  }
}

class FakeStore {
  constructor(db, name, keyPath, transaction) {
    this.db = db
    this.name = name
    this.keyPath = keyPath
    this.transaction = transaction
    this.records = db.records.get(name) || new Map()
    db.records.set(name, this.records)
    this.indexes = db.indexes.get(name) || new Map()
    db.indexes.set(name, this.indexes)
  }

  createIndex(name, field) {
    this.indexes.set(name, field)
  }

  index(name) {
    if (!this.indexes.has(name)) throw new Error(`Missing index ${name}`)
    return new FakeIndex(this, this.indexes.get(name))
  }

  request(action) {
    const request = new FakeRequest()
    this.transaction.pending += 1
    queueMicrotask(() => {
      try {
        request.result = action()
        request.onsuccess?.({ target: request })
      } catch (error) {
        request.onerror?.({ target: request, error })
      } finally {
        this.transaction.pending -= 1
        this.transaction.maybeComplete()
      }
    })
    return request
  }

  put(record) {
    const key = record[this.keyPath]
    return this.request(() => {
      this.records.set(key, record)
      return key
    })
  }

  get(key) {
    return this.request(() => this.records.get(key))
  }

  getAll() {
    return this.request(() => Array.from(this.records.values()))
  }

  delete(key) {
    return this.request(() => {
      this.records.delete(key)
      return undefined
    })
  }

  clear() {
    return this.request(() => {
      this.records.clear()
      return undefined
    })
  }
}

class FakeTransaction {
  constructor(db, storeNames) {
    this.db = db
    this.storeNames = storeNames
    this.pending = 0
    this.oncomplete = null
    this.onerror = null
    this.stores = new Map()
  }

  objectStore(name) {
    if (!this.storeNames.includes(name)) throw new Error(`Missing store ${name}`)
    if (!this.stores.has(name)) {
      this.stores.set(name, new FakeStore(this.db, name, this.db.keyPaths[name], this))
    }
    return this.stores.get(name)
  }

  maybeComplete() {
    if (this.pending === 0) this.oncomplete?.()
  }
}

class FakeDatabase {
  constructor(version = 0) {
    this.version = version
    this.stores = new Map()
    this.records = new Map()
    this.indexes = new Map()
    this.keyPaths = {}
    this.onclose = null
    this.onerror = null
    this.onversionchange = null
  }

  get objectStoreNames() {
    return {
      contains: (name) => this.stores.has(name),
    }
  }

  createObjectStore(name, options) {
    const store = new FakeStore(this, name, options.keyPath, null)
    this.stores.set(name, store)
    this.keyPaths[name] = options.keyPath
    return store
  }

  deleteObjectStore(name) {
    this.stores.delete(name)
    this.records.delete(name)
    this.indexes.delete(name)
    delete this.keyPaths[name]
  }

  transaction(names) {
    return new FakeTransaction(this, Array.isArray(names) ? names : [names])
  }

  close() { this.onclose?.() }
}

class FakeIndexedDB {
  constructor(database = null) {
    this.database = database
  }

  open(name, version) {
    const request = new FakeRequest()
    queueMicrotask(() => {
      try {
        if (!this.database) {
          this.database = new FakeDatabase()
          request.result = this.database
          request.onupgradeneeded?.({ target: request, oldVersion: 0 })
        } else if (version > this.database.version) {
          const oldVersion = this.database.version
          this.database.version = version
          request.result = this.database
          request.onupgradeneeded?.({ target: request, oldVersion })
        } else {
          request.result = this.database
        }
        request.onsuccess?.({ target: request })
      } catch (error) {
        request.onerror?.({ target: request, error })
      }
    })
    return request
  }
}

function loadModule(relativePath, globals = {}) {
  const filename = path.resolve(relativePath)
  const source = fs.readFileSync(filename, "utf8")
  const code = ts.transpileModule(source.replace(/import\.meta/g, "({})"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    module: { exports },
    require: (id) => {
      if (!id.startsWith(".")) return require(id)
      const resolved = path.resolve(path.dirname(filename), id)
      for (const extension of ["", ".ts"]) {
        if (fs.existsSync(resolved + extension)) return loadModule(resolved + extension, globals)
      }
      return require(resolved)
    },
    process,
    Buffer,
    URL,
    URLSearchParams,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    console,
    ...globals,
  }, { filename })
  return exports.default || exports
}

function browserEnvironment(indexedDB = null) {
  const sessionStorage = new MemoryStorage()
  const localStorage = new MemoryStorage()
  const window = {
    sessionStorage,
    localStorage,
    indexedDB: indexedDB || undefined,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
  }
  return { window, sessionStorage, localStorage }
}

function setAccount(storage, id) {
  storage.setItem("masterfilepro-session-token", `token-${id}`)
  storage.setItem("masterfilepro-current-user", JSON.stringify({ id }))
}

function document(id, name, rawSize = 10) {
  return {
    id,
    name,
    size: `${rawSize} B`,
    rawSize,
    time: "10:00 AM",
    category: "docs",
    toolSource: "Security test",
    contentSnippet: name,
  }
}

test("IndexedDB documents, deletes, clears, and stats are isolated by account", async () => {
  const env = browserEnvironment(new FakeIndexedDB())
  const db = loadModule("src/documentDb.ts", { window: env.window })
  setAccount(env.sessionStorage, "alice")

  await db.dbSaveDocument(document("shared-id", "Alice private.pdf", 100))
  await db.dbSaveDocument(document("alice-2", "Alice second.pdf", 200))
  assert.equal(JSON.stringify((await db.dbGetAllDocuments()).map((item) => item.name)), JSON.stringify([
    "Alice second.pdf",
    "Alice private.pdf",
  ]))
  assert.equal((await db.dbGetDocument("shared-id")).name, "Alice private.pdf")
  assert.equal((await db.dbGetStorageStats()).totalBytes, 300)

  setAccount(env.sessionStorage, "bob")
  assert.equal((await db.dbGetAllDocuments()).length, 0)
  assert.equal(await db.dbGetDocument("shared-id"), null)
  await db.dbSaveDocument(document("shared-id", "Bob private.pdf", 400))
  assert.equal((await db.dbGetDocument("shared-id")).name, "Bob private.pdf")
  assert.equal((await db.dbGetStorageStats()).totalBytes, 400)

  await db.dbClearAllDocuments()
  assert.equal((await db.dbGetAllDocuments()).length, 0)
  setAccount(env.sessionStorage, "alice")
  assert.equal((await db.dbGetAllDocuments()).length, 2)
  assert.equal(await db.dbDeleteDocument("shared-id"), true)
  assert.equal((await db.dbGetAllDocuments()).length, 1)
  setAccount(env.sessionStorage, "bob")
  assert.equal(await db.dbGetDocument("shared-id"), null)
})

test("document saves retain the account captured before asynchronous database work", async () => {
  const env = browserEnvironment(new FakeIndexedDB())
  const db = loadModule("src/documentDb.ts", { window: env.window })
  setAccount(env.sessionStorage, "alice")

  const pending = db.dbSaveDocument(document("race", "Alice race.pdf"))
  setAccount(env.sessionStorage, "bob")
  await pending

  setAccount(env.sessionStorage, "alice")
  assert.equal((await db.dbGetDocument("race")).name, "Alice race.pdf")
  setAccount(env.sessionStorage, "bob")
  assert.equal(await db.dbGetDocument("race"), null)
})

test("document reads discard results when the account changes during asynchronous database work", async () => {
  const env = browserEnvironment(new FakeIndexedDB())
  const db = loadModule("src/documentDb.ts", { window: env.window })
  setAccount(env.sessionStorage, "alice")
  await db.dbSaveDocument(document("private", "Alice private.pdf", 100))

  const pendingList = db.dbGetAllDocuments()
  setAccount(env.sessionStorage, "bob")
  assert.equal((await pendingList).length, 0)

  setAccount(env.sessionStorage, "alice")
  const pendingDocument = db.dbGetDocument("private")
  await Promise.resolve()
  setAccount(env.sessionStorage, "bob")
  assert.equal(await pendingDocument, null)

  setAccount(env.sessionStorage, "alice")
  const pendingStats = db.dbGetStorageStats()
  await Promise.resolve()
  setAccount(env.sessionStorage, "bob")
  assert.equal(JSON.stringify(await pendingStats), JSON.stringify({ count: 0, totalBytes: 0, formattedSize: "0 B" }))

  setAccount(env.sessionStorage, "alice")
  assert.equal((await db.dbGetDocument("private")).name, "Alice private.pdf")
})

test("document UI mutation handlers recheck account scope after every await", () => {
  const source = fs.readFileSync("src/ToolPage.tsx", "utf8")
  const handlers = [
    ["handleUploadDocuments", "handleDeleteDocument", 2],
    ["handleDeleteDocument", "handleClearDatabase", 2],
    ["handleClearDatabase", "handleRestoreSamples", 2],
    ["handleRestoreSamples", "handleDownloadDoc", 2],
    ["handleDownloadDoc", null, 1],
  ]

  for (const [start, end, minimumGuards] of handlers) {
    const from = source.indexOf(`const ${start} =`)
    const to = end ? source.indexOf(`const ${end} =`, from + 1) : source.indexOf("\n  return (", from + 1)
    assert.ok(from >= 0 && to > from, `${start} exists`)
    const body = source.slice(from, to)
    assert.match(body, /const scope = getDocumentScope\(\)/, `${start} captures scope`)
    assert.ok(
      (body.match(/if \(getDocumentScope\(\) !== scope\) return/g) || []).length >= minimumGuards,
      `${start} guards post-await updates`,
    )
  }
})

test("tool workspaces remount on account changes and guard asynchronous exports", () => {
  const app = fs.readFileSync("src/App.tsx", "utf8")
  assert.ok(
    app.includes('key={`${page}-${stagingToken}-${currentUser?.id || "guest"}`}'),
    "ToolPage is remounted whenever the account identity changes",
  )

  const source = fs.readFileSync("src/ToolPage.tsx", "utf8")
  const exportStart = source.indexOf("async function handleImageTableExport")
  const cloudStart = source.indexOf("async function handleImageTableCloud")
  const zipStart = source.indexOf("const handleDownloadAsZip")
  const zipEnd = source.indexOf("// Milestone 5 AI Text Suite State", zipStart)
  assert.ok(exportStart >= 0 && cloudStart > exportStart && zipStart > cloudStart && zipEnd > zipStart)

  const exportBody = source.slice(exportStart, cloudStart)
  assert.match(exportBody, /const scope = getDocumentScope\(\)/)
  assert.ok(
    exportBody.lastIndexOf("if (getDocumentScope() !== scope) return") < exportBody.indexOf("handleDownload(output)"),
    "a stale image-table export cannot download under the new account",
  )

  const cloudBody = source.slice(cloudStart, zipStart)
  assert.match(cloudBody, /const scope = getDocumentScope\(\)/)
  assert.match(cloudBody, /signal: controller\.signal/)
  assert.match(cloudBody, /masterfilepro-auth-change/)
  assert.ok(
    cloudBody.indexOf("if (getDocumentScope() !== scope) return") < cloudBody.indexOf("setImageTableRun((current)"),
    "a stale cloud extraction cannot install its table under the new account",
  )

  const zipBody = source.slice(zipStart, zipEnd)
  assert.match(zipBody, /const scope = getDocumentScope\(\)/)
  assert.ok(
    zipBody.indexOf("if (getDocumentScope() !== scope) return") < zipBody.indexOf("download(zipRes)"),
    "a stale ZIP export cannot download under the new account",
  )
})

test("database initialization metadata is account-scoped and legacy keys are removed", async () => {
  const env = browserEnvironment(new FakeIndexedDB())
  env.localStorage.setItem("masterfilepro_db_initialized", "true")
  const db = loadModule("src/documentDb.ts", { window: env.window })
  setAccount(env.sessionStorage, "alice")

  assert.equal(await db.isDatabaseInitialized(), false)
  await db.markDatabaseInitialized()
  assert.equal(await db.isDatabaseInitialized(), true)
  assert.equal(env.localStorage.getItem("masterfilepro_db_initialized"), null)
  assert.equal(env.localStorage.getItem("masterfilepro_db_initialized:user:alice"), "true")

  setAccount(env.sessionStorage, "bob")
  assert.equal(await db.isDatabaseInitialized(), false)
})

test("version 2 upgrade purges unscoped legacy document records", async () => {
  const legacy = new FakeDatabase(1)
  const documents = legacy.createObjectStore("documents", { keyPath: "id" })
  documents.records.set("legacy", { ...document("legacy", "Unscoped legacy.pdf"), id: "legacy" })
  legacy.createObjectStore("metadata", { keyPath: "key" })
  const env = browserEnvironment(new FakeIndexedDB(legacy))
  const db = loadModule("src/documentDb.ts", { window: env.window })

  assert.equal((await db.dbGetAllDocuments()).length, 0)
  assert.equal(legacy.keyPaths.documents, "storageKey")
  assert.equal(legacy.stores.get("documents").records.size, 0)
})

test("session documents and blob cache switch accounts without retaining prior records", async () => {
  const env = browserEnvironment()
  env.sessionStorage.setItem("masterfilepro-session-docs", JSON.stringify([
    document("legacy", "Legacy cache.pdf"),
  ]))
  const service = loadModule("src/services.ts", {
    window: env.window,
    sessionStorage: env.sessionStorage,
    localStorage: env.localStorage,
  })

  setAccount(env.sessionStorage, "alice")
  service.clearSessionDocuments()
  const aliceBlob = new Blob(["alice file"], { type: "text/plain" })
  service.saveSessionDocument({ id: "same-id", name: "Alice.txt", blob: aliceBlob })

  setAccount(env.sessionStorage, "bob")
  service.clearSessionDocuments()
  const bobBlob = new Blob(["bob file"], { type: "text/plain" })
  service.saveSessionDocument({ id: "same-id", name: "Bob.txt", blob: bobBlob })

  const bobDocs = service.getSessionDocuments()
  assert.equal(JSON.stringify(bobDocs.map((item) => item.name)), JSON.stringify(["Bob.txt"]))
  assert.equal(await bobDocs[0].blob.text(), "bob file")

  setAccount(env.sessionStorage, "alice")
  const aliceDocs = service.getSessionDocuments()
  assert.equal(JSON.stringify(aliceDocs.map((item) => item.name)), JSON.stringify(["Alice.txt"]))
  assert.equal(aliceDocs[0].blob, undefined)
  assert.equal(env.sessionStorage.getItem("masterfilepro-session-docs"), null)

  service.resetDocumentSession()
  assert.equal(env.sessionStorage.getItem("masterfilepro-session-docs:user:alice"), null)
  assert.equal(env.sessionStorage.getItem("masterfilepro-session-docs:user:bob"), null)
  assert.equal(service.getSessionDocuments().length, 0)
})
