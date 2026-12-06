const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

// Several saved keys can serve one provider. The vault folds those rows into a
// single card so adding accounts widens capacity without widening the page.
function loadGrouping() {
  const filePath = path.resolve("src/apiPoolGrouping.ts")
  const raw = fs.readFileSync(filePath, "utf8")
  const code = ts.transpileModule(raw, {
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

const api = (overrides) => ({
  id: "row",
  name: "Provider",
  provider: "custom",
  category: "ocr-text",
  priority: 1,
  enabled: true,
  description: "",
  monthlyQuota: 100,
  usedThisMonth: 0,
  status: "active",
  isFreeTier: true,
  ...overrides,
})

test("grouping: rows sharing a provider collapse into one card, ordered by priority", () => {
  const { groupApiAccounts } = loadGrouping()
  const groups = groupApiAccounts([
    api({ id: "ocr-2", name: "OCR.space Free Cloud OCR · 2", provider: "ocrspace", priority: 3 }),
    api({ id: "google", name: "Google Gemini", provider: "google", priority: 1 }),
    api({ id: "ocr-1", name: "OCR.space Free Cloud OCR", provider: "ocrspace", priority: 2 }),
  ])

  assert.equal(groups.length, 2)
  assert.deepEqual(groups.map((group) => group.provider), ["google", "ocrspace"])
  const ocr = groups.find((group) => group.provider === "ocrspace")
  assert.equal(ocr.name, "OCR.space Free Cloud OCR")
  assert.deepEqual(ocr.accounts.map((row) => row.id), ["ocr-1", "ocr-2"])
})

test("grouping: custom endpoints group by target host, not by the custom provider", () => {
  const { groupApiAccounts } = loadGrouping()
  const groups = groupApiAccounts([
    api({ id: "a", name: "OCR account A", endpoint: "https://api.ocr.space/parse/image", priority: 2 }),
    api({ id: "b", name: "OCR account B", endpoint: "https://api.ocr.space/parse/image", priority: 1 }),
    api({ id: "c", name: "Translate", endpoint: "https://api.mymemory.translated.net/get", priority: 3 }),
  ])

  assert.equal(groups.length, 2)
  const ocr = groups.find((group) => group.accounts.length === 2)
  assert.equal(ocr.accounts.length, 2)
  assert.equal(ocr.name, "OCR account B")
})

test("grouping: custom rows without an endpoint stay separate by name", () => {
  const { groupApiAccounts } = loadGrouping()
  const groups = groupApiAccounts([
    api({ id: "a", name: "Mystery A" }),
    api({ id: "b", name: "Mystery B" }),
  ])

  assert.equal(groups.length, 2)
})

test("grouping: a single row still yields one card with one account", () => {
  const { groupApiAccounts } = loadGrouping()
  const groups = groupApiAccounts([api({ id: "only", name: "Only", provider: "groq" })])

  assert.equal(groups.length, 1)
  assert.equal(groups[0].accounts.length, 1)
  assert.equal(groups[0].name, "Only")
})
