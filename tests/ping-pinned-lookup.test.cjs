const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const ts = require("typescript")
const vm = require("node:vm")

// The pool probe dials a DNS answer that was already checked for private ranges,
// so its lookup helper is the security-critical seam. Node's net module calls it
// with { all: true } whenever autoSelectFamily is on (the default since Node 20).
function loadPing() {
  const file = path.resolve("api/cloud-apis/ping.ts")
  const compiled = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInThisContext(`(function (exports, require, module) {\n${compiled}\n})`, {
    filename: file,
  })(
    mod.exports,
    (id) =>
      id.includes("/server/_lib/auth.ts") ? { requireAdmin: async () => ({ id: "admin" }) } : require(id),
    mod,
  )
  return mod.exports
}

test("Pool probe: pinned lookup answers both Node lookup contracts", async () => {
  const { pinnedLookupFor } = loadPing()
  assert.equal(typeof pinnedLookupFor, "function")

  const pinned = { address: "203.0.113.10", family: 4 }
  const lookup = pinnedLookupFor(pinned)

  const allAddresses = await new Promise((resolve, reject) =>
    lookup("api.example.com", { all: true }, (error, addresses) =>
      error ? reject(error) : resolve(addresses),
    ),
  )
  assert.deepEqual(allAddresses, [{ address: "203.0.113.10", family: 4 }])

  const single = await new Promise((resolve, reject) =>
    lookup("api.example.com", { family: 0 }, (error, address, family) =>
      error ? reject(error) : resolve({ address, family }),
    ),
  )
  assert.deepEqual(single, { address: "203.0.113.10", family: 4 })
})

test("Pool probe: custom endpoints inherit the vendor contract by host", () => {
  const { resolveProviderSpec } = loadPing()
  assert.equal(typeof resolveProviderSpec, "function")

  // An operator row saved as provider "custom" still points at a known vendor.
  // A bare HEAD on OCR.space's POST-only /parse/image answers 404, which made
  // the OCR card look broken even with a valid key.
  assert.equal(resolveProviderSpec("custom", "api.ocr.space")?.label, "OCR.space")
  // Declared providers keep their existing strict host check.
  assert.equal(resolveProviderSpec("mistral", "api.mistral.ai")?.label, "Mistral La Plateforme")
  assert.equal(resolveProviderSpec("mistral", "api.mistral.ai.evil.example"), null)
  assert.equal(resolveProviderSpec("custom", "api.ocr.space.evil.example"), null)
  assert.equal(resolveProviderSpec("custom", "unknown.example"), null)
})
