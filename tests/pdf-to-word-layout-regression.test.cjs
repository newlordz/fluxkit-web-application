const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const { PDFDocument, StandardFonts } = require("pdf-lib")

function loadModule(fullPath, parentDir = path.dirname(fullPath), stubs = {}) {
  const resolvedPath = fs.existsSync(fullPath + ".ts") ? fullPath + ".ts" : fullPath
  const source = fs.readFileSync(resolvedPath, "utf8")
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText.replace(/import\.meta\.env/g, "process.env")
  const mod = { exports: {} }
  const localRequire = (id) => {
    if (Object.prototype.hasOwnProperty.call(stubs, id)) return stubs[id]
    if (id.startsWith(".")) {
      const resolved = path.resolve(parentDir, id)
      return loadModule(resolved, path.dirname(resolved), stubs)
    }
    return require(id)
  }
  const wrapper = `(function (exports, require, module, __filename, __dirname) {\n${code}\n})`
  const compiled = vm.runInThisContext(wrapper, { filename: resolvedPath })
  compiled(mod.exports, localRequire, mod, resolvedPath, path.dirname(resolvedPath))
  return mod.exports
}

async function createLetterPdf() {
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const page = doc.addPage([595.276, 841.89])
  page.drawText("SERVICE AGREEMENT AND CORRESPONDENCE", { x: 84, y: 746, size: 18, font: bold })
  page.drawText("RECORD", { x: 258, y: 724, size: 18, font: bold })
  page.drawText("Prepared for PDF to Word Converter Testing", { x: 78, y: 704, size: 10, font: regular })
  page.drawText("Sender Address", { x: 78, y: 674, size: 10, font: bold })
  page.drawText("Acme Business Solutions Ltd.", { x: 78, y: 662, size: 10, font: regular })
  page.drawText("125 Independence Avenue", { x: 78, y: 650, size: 10, font: regular })
  page.drawText("Accra, Greater Accra Region", { x: 78, y: 638, size: 10, font: regular })
  page.drawText("Ghana", { x: 78, y: 626, size: 10, font: regular })
  page.drawText("Recipient Address", { x: 78, y: 600, size: 10, font: bold })
  page.drawText("Bright Future Technologies Inc.", { x: 78, y: 588, size: 10, font: regular })
  page.drawText("448 Market Street", { x: 78, y: 576, size: 10, font: regular })
  page.drawText("Takoradi, Western Region", { x: 78, y: 564, size: 10, font: regular })
  page.drawText("Ghana", { x: 78, y: 552, size: 10, font: regular })
  const second = doc.addPage([595.276, 841.89])
  second.drawText("Additional Notes", { x: 78, y: 746, size: 18, font: bold })
  second.drawText("This second page contains additional testing content.", { x: 78, y: 726, size: 10, font: regular })
  return new Uint8Array(await doc.save())
}

test("PDF to Word standard layout retains source page size, font sizes and address placement", async () => {
  const pdfBytes = await createLetterPdf()
  const pdfEngine = loadModule(path.resolve("src/pdfEngine.ts"), path.resolve("src"), {
    "pdfjs-dist": { getDocument: () => { throw new Error("unused test loader") } },
  })
  global.window = { pdfjsLib: await import("pdfjs-dist/legacy/build/pdf.mjs") }
  const services = loadModule(path.resolve("src/services.ts"), path.resolve("src"), {
    "./pdfEngine": pdfEngine,
    "./apiPoolService": {},
    "./jobTypes": {},
  })
  const result = await services.pdfToWord(pdfBytes, { format: "docx", layout: "standard" })
  const entries = await services.unzipEntries(new Uint8Array(await result.blob.arrayBuffer()))
  const documentXml = entries["word/document.xml"]

  assert.match(documentXml, /<w:pgSz w:w="11906" w:h="16838"\/>/)
  assert.match(documentXml, /SERVICE AGREEMENT AND CORRESPONDENCE[\s\S]*?<w:sz w:val="36"\/>/)
  assert.match(
    documentXml,
    /<w:ind w:left="1680"\/><w:jc w:val="left"\/><\/w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"\/><w:b\/><w:sz w:val="36"\/><\/w:rPr><w:t>SERVICE AGREEMENT AND CORRESPONDENCE/,
  )
  assert.match(documentXml, /<w:ind w:left="5160"\/>[\s\S]*?RECORD/)
  assert.match(documentXml, /<w:sz w:val="20"\/>[\s\S]*?Prepared for PDF to Word Converter Testing/)
  assert.match(documentXml, /<w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0"\/>/)
  assert.match(documentXml, /<w:ind w:left="1560"\/>[\s\S]*?Acme Business Solutions Ltd\./)
  assert.match(documentXml, /<w:ind w:left="1560"\/>[\s\S]*?Bright Future Technologies Inc\./)
  assert.match(
    documentXml,
    /<w:rFonts w:ascii="Arial" w:hAnsi="Arial"\/><w:b\/><w:sz w:val="36"\/><\/w:rPr><w:t>SERVICE AGREEMENT AND CORRESPONDENCE/,
  )
  assert.match(
    documentXml,
    /<w:rFonts w:ascii="Arial" w:hAnsi="Arial"\/><w:sz w:val="20"\/><\/w:rPr><w:t>Prepared for PDF to Word Converter Testing/,
  )
  assert.match(
    documentXml,
    /<w:pPr><w:spacing w:before="360"[^>]*\/><w:ind w:left="1560"\/><w:jc w:val="left"\/><\/w:pPr><w:r><w:rPr><w:rFonts [^>]*\/><w:b\/><w:sz w:val="20"\/><\/w:rPr><w:t>Sender Address/,
  )
  assert.match(
    documentXml,
    /<w:pPr><w:spacing w:before="280"[^>]*\/><w:ind w:left="1560"\/><w:jc w:val="left"\/><\/w:pPr><w:r><w:rPr><w:rFonts [^>]*\/><w:b\/><w:sz w:val="20"\/><\/w:rPr><w:t>Recipient Address/,
  )
  assert.match(documentXml, /<w:br w:type="page"\/>/)
  assert.match(
    documentXml,
    /<w:br w:type="page"\/><\/w:r><\/w:p><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="1575" w:lineRule="exact"\/><\/w:pPr><\/w:p>/,
  )
  assert.match(
    documentXml,
    /<w:spacing w:before="0" w:after="0" w:line="432" w:lineRule="exact"\/><w:ind w:left="1560"\/><w:jc w:val="left"\/><\/w:pPr>[\s\S]*?Additional Notes/,
  )
  delete global.window
})
