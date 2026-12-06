const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const { indexedDB } = require("fake-indexeddb")

function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(code, { exports: mod.exports, module: mod, console, Blob, setTimeout }, { filename: file })
  return mod.exports
}

const { createProjectStore, failureReason } = load("src/audioEditor/storage.ts")
let counter = 0
const fresh = () => createProjectStore(indexedDB, `mf-test-${Date.now()}-${counter++}`)
const project = (over = {}) => ({
  id: "p1", name: "Draft", kind: "draft", revision: 0, createdAt: 1, updatedAt: 1,
  state: {
    clips: [],
    sources: [{ id: "s1", name: "a.wav", type: "audio/wav", size: 3, lastModified: 1, duration: 2 }],
    exportFormat: "mp3", exportBitrate: 128,
  },
  ...over,
})
const blob = () => new Blob(["abc"], { type: "audio/wav" })

test("draft save and load round-trips project and original blob", async () => {
  const store = fresh()
  const saved = await store.saveDraft(project(), [{ id: "s1", blob: blob() }])
  assert.equal(saved.ok, true)
  const loaded = await store.load("p1")
  assert.equal(loaded.name, "Draft")
  assert.equal(loaded.state.exportBitrate, 128)
  assert.equal(await (await store.loadSource("s1")).text(), "abc")
})

test("an explicit save bumps the revision and a stale save is rejected", async () => {
  const store = fresh()
  await store.saveDraft(project(), [{ id: "s1", blob: blob() }])
  const first = await store.saveProject(project({ name: "Mix" }), [], 0)
  assert.equal(first.ok, true)
  assert.equal(first.revision, 1)
  const stale = await store.saveProject(project({ name: "Old" }), [], 0)
  assert.equal(stale.ok, false)
  assert.equal(stale.reason, "conflict")
})

test("a draft save never lowers the stored revision", async () => {
  const store = fresh()
  const accepted = await store.saveProject(project({ name: "Mix" }), [{ id: "s1", blob: blob() }], 0)
  assert.equal(accepted.ok, true)
  assert.equal(accepted.revision, 1)
  await store.saveDraft(project({ name: "Stale draft", revision: 0 }))
  const loaded = await store.load("p1")
  assert.equal(loaded.revision, 1)
  const stale = await store.saveProject(project({ name: "Old" }), [], 0)
  assert.equal(stale.ok, false)
  assert.equal(stale.reason, "conflict")
})

test("a draft from a stale snapshot is rejected instead of overwriting newer content", async () => {
  const store = fresh()
  await store.saveDraft(project({ state: { ...project().state, exportBitrate: 128 } }), [])
  await store.saveProject(project({ name: "Mix", revision: 0 }), [], 0)
  const stale = await store.saveDraft(project({ state: { ...project().state, exportBitrate: 320 }, revision: 0 }))
  assert.equal(stale.ok, false)
  assert.equal(stale.reason, "conflict")
  assert.equal(stale.latest.revision, 1)
  const loaded = await store.load("p1")
  assert.equal(loaded.name, "Mix")
  assert.equal(loaded.state.exportBitrate, 128)
  assert.equal(loaded.revision, 1)
})

test("a rejected stale save writes nothing", async () => {
  const store = fresh()
  await store.saveProject(project({ name: "Mix" }), [], 0)
  const stale = await store.saveProject(project({ name: "Old", revision: 0 }), [], 0)
  assert.equal(stale.ok, false)
  assert.equal(stale.reason, "conflict")
  const loaded = await store.load("p1")
  assert.equal(loaded.name, "Mix")
  assert.equal(loaded.revision, 1)
})

test("ownership is single-writer and stale heartbeats can be replaced", async () => {
  const store = fresh()
  assert.equal(await store.claim("p1", "tab-a", 1000), true)
  assert.equal(await store.claim("p1", "tab-b", 2000), false)
  assert.equal(await store.claim("p1", "tab-b", 20000), true)
  assert.equal((await store.owner("p1")).tabId, "tab-b")
  await store.release("p1", "tab-b")
  assert.equal(await store.owner("p1"), null)
})

test("a save from a tab that lost the claim is refused inside the transaction", async () => {
  const store = fresh()
  assert.equal(await store.claim("p1", "tab-a", 1000), true)
  assert.equal((await store.saveDraft(project(), [], "tab-a")).ok, true)
  // tab-b takes over once tab-a's heartbeat is stale.
  assert.equal(await store.claim("p1", "tab-b", Date.now() + 20000), true)
  const foreignDraft = await store.saveDraft(project(), [], "tab-a")
  assert.equal(foreignDraft.ok, false)
  assert.equal(foreignDraft.reason, "conflict")
  const foreignSave = await store.saveProject(project(), [], 1, "tab-a")
  assert.equal(foreignSave.ok, false)
  assert.equal(foreignSave.reason, "conflict")
  const owned = await store.saveDraft(project(), [], "tab-b")
  assert.equal(owned.ok, true)
})

test("deleting a project removes only unreferenced source blobs", async () => {
  const store = fresh()
  await store.saveDraft(project({ id: "p1" }), [{ id: "s1", blob: blob() }])
  await store.saveDraft(project({ id: "p2" }), [{ id: "s1", blob: blob() }])
  await store.deleteProject("p1")
  assert.ok(await store.loadSource("s1"))
  await store.deleteProject("p2")
  assert.equal(await store.loadSource("s1"), null)
})

test("quota and blocked-storage errors map to plain reasons", () => {
  assert.equal(failureReason({ name: "QuotaExceededError" }), "quota")
  assert.equal(failureReason({ name: "InvalidStateError" }), "unavailable")
  assert.equal(failureReason(new Error("nope")), "unavailable")
})

test("list returns newest first with project sizes", async () => {
  const store = fresh()
  await store.saveDraft(project({ id: "old", name: "Old", updatedAt: 1 }), [])
  await store.saveDraft(project({ id: "new", name: "New", updatedAt: 2 }), [])
  const rows = await store.list()
  assert.deepEqual(Array.from(rows.map((r) => r.id)), ["new", "old"])
  assert.equal(rows[0].size > 0, true)
})
