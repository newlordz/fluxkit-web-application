const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadPdfLockFiles() {
  const filePath = path.resolve("src/pdfLockFiles.ts")
  const code = ts
    .transpileModule(fs.readFileSync(filePath, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    })
    .outputText
  const exports = {}
  vm.runInNewContext(code, { exports, require, console, File, Blob }, { filename: filePath })
  return exports
}

const { resolvePdfLockFiles, PDF_LOCK_MAX_BYTES } = loadPdfLockFiles()

const file = (name, type = "", size = 1024) => new File([new Uint8Array(size)], name, { type })

// Cross-realm arrays from vm.runInNewContext fail strict deepEqual on prototype identity.
const names = (list) => Array.from(list, (entry) => entry.name)
const copy = (list) => Array.from(list)

test("lock mode accepts PDFs with a PDF type or an empty type", () => {
  const { accepted, errors } = resolvePdfLockFiles("lock", [
    file("contract.pdf", "application/pdf"),
    file("scan.pdf"),
  ])
  assert.deepEqual(names(accepted), ["contract.pdf", "scan.pdf"])
  assert.deepEqual(copy(errors), [])
})

test("lock mode rejects a Masterfile Pro locked file with a lock-mode message", () => {
  const { accepted, errors } = resolvePdfLockFiles("lock", [file("locked.mfpro")])
  assert.equal(accepted.length, 0)
  assert.deepEqual(copy(errors), ["locked.mfpro: only PDF files are supported."])
})

test("unlock mode accepts both PDFs and .mfpro locked files", () => {
  const { accepted, errors } = resolvePdfLockFiles("unlock", [
    file("contract.pdf", "application/pdf"),
    file("locked.mfpro", "application/octet-stream"),
    file("older.mfpro"),
  ])
  assert.deepEqual(names(accepted), ["contract.pdf", "locked.mfpro", "older.mfpro"])
  assert.deepEqual(copy(errors), [])
})

test("unlock mode rejects wrong types and .mfpro files carrying a PDF type", () => {
  const { accepted, errors } = resolvePdfLockFiles("unlock", [
    file("notes.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    file("masked.mfpro", "application/pdf"),
  ])
  assert.equal(accepted.length, 0)
  assert.deepEqual(copy(errors), [
    "notes.docx: choose a PDF or a Masterfile Pro locked file (.mfpro).",
    "masked.mfpro: choose a PDF or a Masterfile Pro locked file (.mfpro).",
  ])
})

test("files over the size cap are rejected in both modes", () => {
  const big = PDF_LOCK_MAX_BYTES + 1
  const lock = resolvePdfLockFiles("lock", [file("big.pdf", "application/pdf", big)])
  const unlock = resolvePdfLockFiles("unlock", [file("big.mfpro", "application/octet-stream", big)])
  assert.deepEqual(copy(lock.errors), ["big.pdf: maximum size is 25 MB."])
  assert.deepEqual(copy(unlock.errors), ["big.mfpro: maximum size is 25 MB."])
  assert.equal(lock.accepted.length + unlock.accepted.length, 0)
})

test("every input file lands in accepted or errors, never silently dropped", () => {
  const input = [
    file("ok.pdf", "application/pdf"),
    file("wrong.txt", "text/plain"),
    file("ok.mfpro", "application/octet-stream"),
    file("big.pdf", "application/pdf", PDF_LOCK_MAX_BYTES + 1),
  ]
  const { accepted, errors } = resolvePdfLockFiles("unlock", input)
  assert.equal(accepted.length + errors.length, input.length)
  assert.deepEqual(names(accepted), ["ok.pdf", "ok.mfpro"])
  assert.equal(errors.length, 2)
  for (const message of errors) {
    assert.match(message, /^(wrong\.txt|big\.pdf): /)
  }
})
