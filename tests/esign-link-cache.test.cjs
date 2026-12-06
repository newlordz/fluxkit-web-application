const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadCache() {
  const filePath = path.resolve("src/esignLinkCache.ts")
  const code = ts.transpileModule(fs.readFileSync(filePath, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const wrapper = `(function (exports, require, module, __filename, __dirname) {\n${code}\n})`
  const compiled = vm.runInThisContext(wrapper, { filename: filePath })
  const mod = { exports: {} }
  compiled(mod.exports, require, mod, filePath, path.dirname(filePath))
  return mod.exports
}

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    raw: data,
  }
}

const cache = loadCache()

const links = [
  { id: "s1", name: "Ama Mensah", email: "ama@example.com", link: "https://masterfilepro.com/sign/token-1" },
  { id: "s2", name: "Kofi Boateng", email: "kofi@example.com", link: "https://masterfilepro.com/sign/token-2" },
]

const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
const past = new Date(Date.now() - 60 * 1000).toISOString()

test("link cache returns the links saved for a request", () => {
  const storage = memoryStorage()
  cache.rememberSigningLinks(
    { requestId: "req-1", documentName: "contract.pdf", expiresAt: future, links },
    storage,
  )
  assert.deepEqual(
    JSON.parse(JSON.stringify(cache.cachedSigningLinks("req-1", storage))),
    links,
  )
})

test("link cache keeps requests apart and replaces duplicates", () => {
  const storage = memoryStorage()
  cache.rememberSigningLinks(
    { requestId: "req-1", documentName: "a.pdf", expiresAt: future, links: [links[0]] },
    storage,
  )
  cache.rememberSigningLinks(
    { requestId: "req-2", documentName: "b.pdf", expiresAt: future, links: [links[1]] },
    storage,
  )
  cache.rememberSigningLinks(
    { requestId: "req-1", documentName: "a.pdf", expiresAt: future, links },
    storage,
  )
  assert.equal(cache.cachedSigningLinks("req-1", storage).length, 2)
  assert.equal(cache.cachedSigningLinks("req-2", storage)[0].name, "Kofi Boateng")
})

test("link cache hides links once the request has expired", () => {
  const storage = memoryStorage()
  cache.rememberSigningLinks(
    { requestId: "req-1", documentName: "a.pdf", expiresAt: past, links },
    storage,
  )
  assert.deepEqual(JSON.parse(JSON.stringify(cache.cachedSigningLinks("req-1", storage))), [])
})

test("link cache survives corrupted storage and drops unsafe entries", () => {
  const storage = memoryStorage()
  storage.setItem("mfpro.esign.links.v1", "{not json")
  assert.deepEqual(JSON.parse(JSON.stringify(cache.cachedSigningLinks("req-1", storage))), [])

  cache.rememberSigningLinks(
    {
      requestId: "req-1",
      documentName: "a.pdf",
      expiresAt: future,
      links: [{ id: "x", name: "Evil", email: "e@x.com", link: "javascript:alert(1)" }],
    },
    storage,
  )
  assert.deepEqual(JSON.parse(JSON.stringify(cache.cachedSigningLinks("req-1", storage))), [])
})

test("link cache caps stored requests", () => {
  const storage = memoryStorage()
  for (let index = 0; index < 25; index += 1) {
    cache.rememberSigningLinks(
      { requestId: `req-${index}`, documentName: "a.pdf", expiresAt: future, links: [links[0]] },
      storage,
    )
  }
  const stored = JSON.parse(storage.getItem("mfpro.esign.links.v1"))
  assert.equal(stored.length, 20)
  assert.equal(stored[0].requestId, "req-24")
})
