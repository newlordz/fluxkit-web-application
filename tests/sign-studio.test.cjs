const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const { PDFDocument, PDFRawStream, decodePDFRawStream } = require("pdf-lib")

async function readPdfStreamText(bytes) {
  const doc = await PDFDocument.load(bytes)
  let text = ""
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream) {
      try {
        text += Buffer.from(decodePDFRawStream(object).decode()).toString("latin1")
      } catch {}
    }
  }
  // pdf-lib writes glyphs as hex strings: <313233> Tj
  let decoded = text
  for (const match of text.matchAll(/<([0-9A-Fa-f]+)>/g)) {
    decoded += "\n" + Buffer.from(match[1], "hex").toString("latin1")
  }
  return decoded
}

function loadEngine() {
  const filePath = path.resolve("shared", "signatureEngine.ts")
  const code = ts.transpileModule(fs.readFileSync(filePath, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const wrapper = `(function (exports, require, module, __filename, __dirname) {\n${code}\n})`
  const compiledWrapper = vm.runInThisContext(wrapper, { filename: filePath })
  const mod = { exports: {} }
  compiledWrapper(mod.exports, require, mod, filePath, path.dirname(filePath))
  return mod.exports
}

const engine = loadEngine()
const {
  GENESIS_HASH,
  FIELD_SIZES,
  applySignatures,
  chainAuditEvents,
  deriveInitials,
  readPdfPageSizes,
  sha256Hex,
  toPdfText,
} = engine

const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

async function createPdf(pages = 2) {
  const doc = await PDFDocument.create()
  for (let index = 0; index < pages; index += 1) {
    doc.addPage([500, 700])
  }
  return new Uint8Array(await doc.save())
}

test("sha256Hex matches the known FIPS vector for abc", async () => {
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
})

test("toPdfText flattens control characters and non-WinAnsi glyphs", () => {
  assert.equal(toPdfText("Ama\r\nMensah\tEsq"), "Ama Mensah Esq")
  assert.equal(toPdfText("Ünïcode — ok"), "Ünïcode ? ok")
  assert.equal(toPdfText("café"), "café")
})

test("deriveInitials takes the first and last initials", () => {
  assert.equal(deriveInitials("Ama Kojo Mensah"), "AM")
  assert.equal(deriveInitials("Kofi"), "K")
  assert.equal(deriveInitials("  "), "")
})

test("chainAuditEvents links every record to the previous hash", async () => {
  const records = [
    { seq: 1, signerId: "a", name: "Ama", email: "", method: "draw", signedAt: "2026-12-02T10:00:00.000Z", fields: ["p.1 signature"] },
    { seq: 2, signerId: "b", name: "Kofi", email: "k@example.com", method: "type", signedAt: "2026-12-02T10:05:00.000Z", fields: ["p.2 initials"] },
  ]
  const events = await chainAuditEvents(records)
  assert.equal(events.length, 2)
  assert.equal(events[0].prevHash, GENESIS_HASH)
  assert.equal(events[1].prevHash, events[0].hash)
  assert.match(events[0].hash, /^[0-9a-f]{64}$/)
  assert.notEqual(events[0].hash, events[1].hash)

  const tampered = await chainAuditEvents([{ ...records[0], name: "Someone Else" }])
  assert.notEqual(tampered[0].hash, events[0].hash)
})

test("readPdfPageSizes reports each page size", async () => {
  const sizes = await readPdfPageSizes(await createPdf(2))
  assert.deepEqual(sizes, [
    { width: 500, height: 700 },
    { width: 500, height: 700 },
  ])
})

test("applySignatures embeds fields, appends the audit page, and chains hashes", async () => {
  const pdfBytes = await createPdf(2)
  const placements = [
    { id: "f1", signerId: "signer-a", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1 },
    { id: "f2", signerId: "signer-a", pageIndex: 0, type: "initials", xPct: 0.6, yPct: 0.1 },
    { id: "f3", signerId: "signer-b", pageIndex: 1, type: "date", xPct: 0.1, yPct: 0.2 },
    { id: "f4", signerId: "signer-b", pageIndex: 1, type: "text", xPct: 0.4, yPct: 0.2 },
  ]
  const submissions = [
    {
      signerId: "signer-a",
      name: "Ama Mensah",
      email: "ama@example.com",
      method: "draw",
      signedAt: "2026-12-02T10:00:00.000Z",
      signaturePng: new Uint8Array(SAMPLE_PNG),
      initials: "AM",
      textValues: {},
    },
    {
      signerId: "signer-b",
      name: "Kofi Boateng",
      email: "",
      method: "type",
      signedAt: "2026-12-02T10:05:00.000Z",
      initials: "KB",
      textValues: { f4: "Approved" },
    },
  ]

  const result = await applySignatures({
    pdfBytes,
    documentName: "contract.pdf",
    originalHash: await sha256Hex(pdfBytes),
    pages: [
      { width: 500, height: 700 },
      { width: 500, height: 700 },
    ],
    placements,
    submissions,
  })

  assert.match(result.signedHash, /^[0-9a-f]{64}$/)
  assert.match(result.finalHash, /^[0-9a-f]{64}$/)
  assert.notEqual(result.signedHash, result.finalHash)
  assert.equal(result.events.length, 2)
  assert.equal(result.events[1].prevHash, result.events[0].hash)

  const reloaded = await PDFDocument.load(result.bytes)
  assert.equal(reloaded.getPageCount(), 3)
  const raw = await readPdfStreamText(result.bytes)
  assert.ok(raw.includes("Electronic Signature Audit Trail"))
  assert.ok(raw.includes("Ama Mensah"))
  assert.ok(raw.includes(result.events[1].hash))
})

test("applySignatures rejects empty input and out-of-range pages", async () => {
  const pdfBytes = await createPdf(1)
  const base = {
    pdfBytes,
    documentName: "x.pdf",
    originalHash: "",
    pages: [{ width: 500, height: 700 }],
  }
  await assert.rejects(applySignatures({ ...base, placements: [], submissions: [] }), /at least one signature/)

  await assert.rejects(
    applySignatures({
      ...base,
      placements: [{ id: "f", signerId: "s", pageIndex: 4, type: "signature", xPct: 0.1, yPct: 0.1 }],
      submissions: [
        { signerId: "s", name: "A", email: "", method: "type", signedAt: "2026-12-02T00:00:00.000Z", initials: "A", textValues: {} },
      ],
    }),
    /page that does not exist/,
  )
})

test("field sizes stay within the placement grid", () => {
  for (const [type, size] of Object.entries(FIELD_SIZES)) {
    assert.ok(size.width > 40, `${type} width is usable`)
    assert.ok(size.height > 18, `${type} height is usable`)
  }
})
