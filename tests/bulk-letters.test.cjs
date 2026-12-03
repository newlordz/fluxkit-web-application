const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadBulkLettersModule() {
  const filePath = path.resolve(__dirname, "../src/bulkLetters.ts")
  const source = fs.readFileSync(filePath, "utf8")
  const code = ts.transpileModule(source, {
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

const merge = loadBulkLettersModule()

function utf8(value) {
  return new TextEncoder().encode(value)
}

async function loadJSZip() {
  const mod = await import("jszip")
  return mod.default ?? mod
}

const DOCX_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>GHANA PORTS AND HARBOURS AUTHORITY</w:t></w:r></w:p>
    <w:p><w:r><w:t>Dear </w:t></w:r><w:r><w:t>«Na</w:t></w:r><w:r><w:t>me»</w:t></w:r><w:r><w:t>,</w:t></w:r></w:p>
    <w:p><w:r><w:t>You have been posted to </w:t></w:r><w:r><w:t>{{Station}}</w:t></w:r><w:r><w:t>.</w:t></w:r></w:p>
  </w:body>
</w:document>`

const DOCX_HEADER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p><w:r><w:t>«Rank»</w:t></w:r></w:p>
</w:hdr>`

async function buildDocx() {
  const JSZip = await loadJSZip()
  const zip = new JSZip()
  zip.file("word/document.xml", DOCX_DOCUMENT)
  zip.file("word/header1.xml", DOCX_HEADER)
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
  )
  return zip.generateAsync({ type: "uint8array" })
}

test("parseDelimited handles quotes, escaped quotes, and newlines", () => {
  const rows = merge.parseDelimited(
    'Name,Note\r\n"Essel, Enoch","Said ""hello"" today"\nAma,Plain\n',
    ",",
  )
  assert.deepEqual(rows, [
    ["Name", "Note"],
    ["Essel, Enoch", 'Said "hello" today'],
    ["Ama", "Plain"],
  ])
})

test("parseRecipientFile reads semicolon CSV and unique headers", async () => {
  const sheet = await merge.parseRecipientFile(
    "people.csv",
    utf8("Name;Name;Station\nAma;Mensah;Tema\nKofi;Owusu;Takoradi\n"),
  )
  assert.equal(sheet.format, "csv")
  assert.deepEqual(sheet.headers, ["Name", "Name (2)", "Station"])
  assert.equal(sheet.rows.length, 2)
  assert.equal(sheet.rows[1].Station, "Takoradi")
})

test("parseRecipientFile rejects empty and .xls files", async () => {
  await assert.rejects(
    () => merge.parseRecipientFile("empty.csv", new Uint8Array()),
    /empty/i,
  )
  const xlsMagic = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0])
  await assert.rejects(
    () => merge.parseRecipientFile("old.xls", xlsMagic),
    /\.xls/i,
  )
})

test("parseRecipientFile reads XLSX shared strings and dates", async () => {
  const JSZip = await loadJSZip()
  const zip = new JSZip()
  zip.file(
    "xl/workbook.xml",
    '<workbook><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
  )
  zip.file(
    "xl/_rels/workbook.xml.rels",
    '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  )
  zip.file(
    "xl/sharedStrings.xml",
    "<sst><si><t>Name</t></si><si><t>Appointment Date</t></si><si><t>Ama Mensah</t></si></sst>",
  )
  zip.file(
    "xl/worksheets/sheet1.xml",
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
      <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>32874</v></c></row>
    </sheetData></worksheet>`,
  )
  const bytes = await zip.generateAsync({ type: "uint8array" })
  const sheet = await merge.parseRecipientFile("people.xlsx", bytes)
  assert.equal(sheet.format, "xlsx")
  assert.deepEqual(sheet.headers, ["Name", "Appointment Date"])
  assert.equal(sheet.rows[0].Name, "Ama Mensah")
  assert.match(sheet.rows[0]["Appointment Date"], /^\d{4}-\d{2}-\d{2}$/)
})

test("findMergeFields supports both placeholder syntaxes", () => {
  const fields = merge.findMergeFields(
    "Dear {{Name}}, you are posted to «Station» with effect from {{ Date }}. Regards, {{Name}}.",
  )
  assert.deepEqual(fields, ["Name", "Station", "Date"])
})

test("autoMapFields prefers exact header matches", () => {
  const mapping = merge.autoMapFields(
    ["Name", "Station", "Rank"],
    ["S/N", "Rank", "Full Name", "Name"],
  )
  assert.deepEqual(mapping, { Name: "Name", Rank: "Rank" })
})

test("extractDocxTemplate reads body and header merge fields", async () => {
  const template = await merge.extractDocxTemplate("letter.docx", await buildDocx())
  assert.equal(template.fileName, "letter.docx")
  assert.ok(template.paragraphs[1].includes("«Name»"))
  assert.deepEqual(template.fields.sort(), ["Name", "Rank", "Station"])
})

test("mergeDocxTemplate replaces fields split across runs", async () => {
  const template = await merge.extractDocxTemplate("letter.docx", await buildDocx())
  const JSZip = await loadJSZip()
  const bytes = await merge.mergeDocxTemplate(
    template,
    { Name: "Name", Station: "Station", Rank: "Rank" },
    { Name: "Ama Mensah", Station: "Tema", Rank: "Senior Officer" },
  )
  const zip = await JSZip.loadAsync(bytes)
  const documentXml = await zip.file("word/document.xml").async("text")
  const headerXml = await zip.file("word/header1.xml").async("text")
  const visibleText = Array.from(documentXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g))
    .map((match) => match[1])
    .join("")
  assert.match(visibleText, /Dear Ama Mensah,/)
  assert.match(visibleText, /posted to Tema\./)
  assert.doesNotMatch(documentXml, /«|{{/)
  assert.match(headerXml, /Senior Officer/)
})

test("previewParagraph flags values, empties, and unmapped fields", () => {
  const segments = merge.previewParagraph(
    "Dear {{Name}}, post {{Station}} {{Unknown}}",
    { Name: "Name", Station: "Station" },
    { Name: "Ama", Station: "" },
  )
  assert.deepEqual(segments[0], { text: "Dear " })
  assert.deepEqual(segments[1], { text: "Ama", field: "Name", status: "value" })
  assert.deepEqual(segments[3], { text: "(Station)", field: "Station", status: "empty" })
  assert.deepEqual(segments[5], { text: "{{Unknown}}", field: "Unknown", status: "unmapped" })
})

test("fillFileNamePattern fills fields and strips unsafe characters", () => {
  assert.equal(
    merge.fillFileNamePattern("NSS Letter - {{Name}}", { Name: "Name" }, { Name: "Ama/B: Mensah" }),
    "NSS Letter - AmaB Mensah",
  )
  assert.equal(merge.fillFileNamePattern("", {}, {}), "Letter")
})

test("missingFields reports blanks only for mapped columns", () => {
  assert.deepEqual(
    merge.missingFields(
      { Name: "Name", Station: "Station", Rank: "Rank" },
      { Name: "Ama", Station: " ", Rank: "Officer" },
    ),
    ["Station"],
  )
})

test("renderLettersPdf produces valid single-page PDF", async () => {
  const { PDFDocument } = require("pdf-lib")
  const bytes = await merge.renderLettersPdf([
    ["GHANA PORTS AND HARBOURS AUTHORITY", "", "Dear Ama Mensah,", "You are posted to Tema."],
  ])
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), "%PDF-")
  const pdf = await PDFDocument.load(bytes)
  assert.equal(pdf.getPageCount(), 1)
  assert.ok(Math.abs(pdf.getPage(0).getWidth() - 595.28) < 1)
})

test("generateLetterBundle writes docx, pdf, combined pdf, and manifest", async () => {
  const template = await merge.extractDocxTemplate("letter.docx", await buildDocx())
  const sheet = {
    fileName: "people.csv",
    format: "csv",
    headers: ["Name", "Rank", "Station"],
    rows: [
      { Name: "Ama Mensah", Rank: "Senior Officer", Station: "Tema" },
      { Name: "Kofi Owusu", Rank: "Officer", Station: "Takoradi" },
    ],
  }
  const progress = []
  const bundle = await merge.generateLetterBundle(
    {
      sheet,
      template,
      mapping: { Name: "Name", Rank: "Rank", Station: "Station" },
      rowIndexes: [0, 1],
      options: {
        formats: ["pdf", "docx"],
        combinedPdf: true,
        pageSize: "a4",
        fileNamePattern: "NSS Letter - {{Name}}",
        useLetterhead: false,
      },
    },
    (done, total) => progress.push([done, total]),
  )

  assert.equal(bundle.letterCount, 2)
  assert.equal(bundle.fileCount, 5)
  assert.deepEqual(progress, [[1, 2], [2, 2]])
  assert.match(bundle.manifest, /"Ama Mensah"/)
  assert.match(bundle.manifest, /NSS Letter - Kofi Owusu\.docx/)

  const JSZip = await loadJSZip()
  const zip = await JSZip.loadAsync(bundle.zipBytes)
  const names = Object.keys(zip.files)
  assert.ok(names.includes("NSS Letter - Ama Mensah.docx"))
  assert.ok(names.includes("NSS Letter - Ama Mensah.pdf"))
  assert.ok(names.includes("NSS Letter - Kofi Owusu.docx"))
  assert.ok(names.includes("NSS Letter - Kofi Owusu.pdf"))
  assert.ok(names.includes("All letters (combined).pdf"))
  assert.ok(names.includes("manifest.csv"))

  const { PDFDocument } = require("pdf-lib")
  const combined = await PDFDocument.load(bundle.combinedPdfBytes)
  assert.equal(combined.getPageCount(), 2)
})

test("generateLetterBundle dedupes identical filenames and honors row selection", async () => {
  const template = await merge.extractDocxTemplate("letter.docx", await buildDocx())
  const sheet = {
    fileName: "people.csv",
    format: "csv",
    headers: ["Name", "Station"],
    rows: [
      { Name: "Same Name", Station: "Tema" },
      { Name: "Same Name", Station: "Tema" },
      { Name: "Skipped", Station: "Tema" },
    ],
  }
  const bundle = await merge.generateLetterBundle({
    sheet,
    template,
    mapping: { Name: "Name", Station: "Station" },
    rowIndexes: [0, 1],
    options: {
      formats: ["docx"],
      combinedPdf: false,
      pageSize: "a4",
      fileNamePattern: "{{Name}}",
      useLetterhead: false,
    },
  })
  assert.equal(bundle.fileCount, 2)
  const JSZip = await loadJSZip()
  const names = Object.keys((await JSZip.loadAsync(bundle.zipBytes)).files)
  assert.ok(names.includes("Same Name.docx"))
  assert.ok(names.includes("Same Name (2).docx"))
  assert.ok(!names.includes("Skipped.docx"))
})

test("generateLetterBundle rejects empty selections and formats", async () => {
  const template = await merge.extractDocxTemplate("letter.docx", await buildDocx())
  const sheet = { fileName: "p.csv", format: "csv", headers: ["Name"], rows: [{ Name: "A" }] }
  await assert.rejects(
    () =>
      merge.generateLetterBundle({
        sheet,
        template,
        mapping: { Name: "Name" },
        rowIndexes: [],
        options: { formats: ["pdf"], combinedPdf: false, pageSize: "a4", fileNamePattern: "{{Name}}", useLetterhead: false },
      }),
    /at least one/i,
  )
  await assert.rejects(
    () =>
      merge.generateLetterBundle({
        sheet,
        template,
        mapping: { Name: "Name" },
        rowIndexes: [0],
        options: { formats: [], combinedPdf: false, pageSize: "a4", fileNamePattern: "{{Name}}", useLetterhead: false },
      }),
    /Choose DOCX, PDF/i,
  )
})
