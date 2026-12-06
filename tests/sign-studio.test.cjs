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
  MIN_FIELD_HEIGHT,
  MIN_FIELD_WIDTH,
  nudgePlacement,
  readPdfPageSizes,
  resolveFieldBox,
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
  assert.ok(raw.includes("Signed by Ama Mensah"))
  assert.ok(raw.includes(result.events[1].hash))
})

test("applySignatures omits the printed name and date when showCaption is false", async () => {
  const pdf = await createPdf(1)
  const result = await applySignatures({
    pdfBytes: pdf,
    documentName: "bare.pdf",
    originalHash: await sha256Hex(pdf),
    pages: [{ width: 500, height: 700 }],
    placements: [
      { id: "f1", signerId: "s1", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1, showCaption: false },
    ],
    submissions: [
      {
        signerId: "s1",
        name: "Ama Mensah",
        email: "",
        method: "type",
        signedAt: "2026-12-06T10:00:00.000Z",
        initials: "AM",
        textValues: {},
      },
    ],
  })
  const raw = await readPdfStreamText(result.bytes)
  assert.ok(!raw.includes("Signed by Ama Mensah"))
  // The audit page still records who signed.
  assert.ok(raw.includes("Ama Mensah"))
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

test("resolveFieldBox uses the standard size when the field was not resized", () => {
  const box = resolveFieldBox({ id: "f", signerId: "s", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1 }, 500, 700)
  assert.equal(box.width, FIELD_SIZES.signature.width)
  assert.equal(box.height, FIELD_SIZES.signature.height)
  assert.ok(Math.abs(box.x - 50) < 0.01)
  assert.ok(Math.abs(box.top - 70) < 0.01)
})

test("resolveFieldBox honors a signer-chosen size", () => {
  const box = resolveFieldBox(
    { id: "f", signerId: "s", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1, widthPct: 0.4, heightPct: 0.2 },
    500,
    700,
  )
  assert.ok(Math.abs(box.width - 200) < 0.01)
  assert.ok(Math.abs(box.height - 140) < 0.01)
})

test("resolveFieldBox clamps tiny and overhanging fields to the page", () => {
  const tiny = resolveFieldBox(
    { id: "f", signerId: "s", pageIndex: 0, type: "initials", xPct: 0.02, yPct: 0.02, widthPct: 0.001, heightPct: 0.001 },
    500,
    700,
  )
  assert.ok(tiny.width >= MIN_FIELD_WIDTH - 0.01)
  assert.ok(tiny.height >= MIN_FIELD_HEIGHT - 0.01)

  const far = resolveFieldBox(
    { id: "f", signerId: "s", pageIndex: 0, type: "signature", xPct: 0.95, yPct: 0.95, widthPct: 0.5, heightPct: 0.3 },
    500,
    700,
  )
  assert.ok(far.x + far.width <= 500)
  assert.ok(far.top + far.height <= 700)
  assert.ok(far.x >= 2)
  assert.ok(far.top >= 2)
})

test("nudgePlacement moves a field by the given fraction and clamps to the page", () => {
  const field = { id: "f", signerId: "s", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1 }
  const right = nudgePlacement(field, "right", 500, 700, 0.05)
  assert.ok(Math.abs(right.xPct - 0.15) < 1e-9)
  assert.equal(right.yPct, 0.1)

  const down = nudgePlacement(field, "down", 500, 700, 0.05)
  assert.ok(Math.abs(down.yPct - 0.15) < 1e-9)

  const leftEdge = nudgePlacement(field, "left", 500, 700, 0.5)
  assert.equal(leftEdge.xPct, 0)
  const topEdge = nudgePlacement(field, "up", 500, 700, 0.5)
  assert.equal(topEdge.yPct, 0)

  const wide = { ...field, xPct: 0.9, widthPct: 0.3, heightPct: 0.2 }
  const rightEdge = nudgePlacement(wide, "right", 500, 700, 0.2)
  assert.ok(Math.abs(rightEdge.xPct - 0.7) < 1e-9)
  const bottomEdge = nudgePlacement(wide, "down", 500, 700, 1)
  assert.ok(Math.abs(bottomEdge.yPct - 0.8) < 1e-9)
})

test("nudgePlacement resize grows and shrinks each edge, honoring minimum sizes", () => {
  const field = { id: "f", signerId: "s", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1, widthPct: 0.3, heightPct: 0.1 }
  const grow = nudgePlacement(field, "right", 500, 700, 0.1, true)
  assert.ok(Math.abs(grow.widthPct - 0.4) < 1e-9)
  assert.equal(grow.heightPct, 0.1)

  const shrink = nudgePlacement(field, "left", 500, 700, 0.1, true)
  assert.ok(Math.abs(shrink.widthPct - 0.2) < 1e-9)

  const taller = nudgePlacement(field, "down", 500, 700, 0.1, true)
  assert.ok(Math.abs(taller.heightPct - 0.2) < 1e-9)

  const tiny = nudgePlacement(field, "left", 500, 700, 1, true)
  assert.ok(Math.abs(tiny.widthPct - MIN_FIELD_WIDTH / 500) < 1e-9)
  const flat = nudgePlacement(field, "up", 500, 700, 1, true)
  assert.ok(Math.abs(flat.heightPct - MIN_FIELD_HEIGHT / 700) < 1e-9)

  const nearEdge = { ...field, xPct: 0.5, widthPct: 0.4, yPct: 0.5, heightPct: 0.3 }
  const capped = nudgePlacement(nearEdge, "right", 500, 700, 0.5, true)
  assert.ok(Math.abs(capped.widthPct - 0.5) < 1e-9)
  const cappedHeight = nudgePlacement(nearEdge, "down", 500, 700, 0.5, true)
  assert.ok(Math.abs(cappedHeight.heightPct - 0.5) < 1e-9)
})

test("nudgePlacement resize falls back to the standard field size", () => {
  const field = { id: "f", signerId: "s", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1 }
  const grown = nudgePlacement(field, "right", 500, 700, 0.02, true)
  assert.ok(Math.abs(grown.widthPct - (FIELD_SIZES.signature.width / 500 + 0.02)) < 1e-9)
  assert.ok(Math.abs(grown.heightPct - FIELD_SIZES.signature.height / 700) < 1e-9)
})

test("applySignatures prints only the date when the signer has no name", async () => {
  const pdf = await createPdf(1)
  const result = await applySignatures({
    pdfBytes: pdf,
    documentName: "nameless.pdf",
    originalHash: await sha256Hex(pdf),
    pages: [{ width: 500, height: 700 }],
    placements: [{ id: "f1", signerId: "s1", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1 }],
    submissions: [
      {
        signerId: "s1",
        name: "",
        email: "ama@example.com",
        method: "type",
        signedAt: "2026-12-06T10:00:00.000Z",
        initials: "",
        textValues: {},
      },
    ],
  })
  const raw = await readPdfStreamText(result.bytes)
  assert.ok(raw.includes("Signed 2026-12-06"))
  assert.ok(!raw.includes("Signed by"))
  assert.ok(raw.includes("ama@example.com"))
})

test("applySignatures draws a resized field without changing the audit chain", async () => {
  const pdf = await createPdf(1)
  const result = await applySignatures({
    pdfBytes: pdf,
    documentName: "resized.pdf",
    originalHash: await sha256Hex(pdf),
    pages: [{ width: 500, height: 700 }],
    placements: [
      { id: "f1", signerId: "s1", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1, widthPct: 0.5, heightPct: 0.2 },
    ],
    submissions: [
      {
        signerId: "s1",
        name: "Ama Mensah",
        email: "ama@example.com",
        method: "type",
        signedAt: "2026-12-06T10:00:00.000Z",
        signaturePng: SAMPLE_PNG,
        initials: "AM",
        textValues: {},
      },
    ],
  })
  assert.ok(result.bytes.length > 0)
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].fields[0], "p.1 signature")
})
