const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadSource(name, overrides = {}, globals = {}) {
  const cache = new Map()
  function load(id) {
    const full = path.resolve("src", id)
    if (cache.has(full)) return cache.get(full)
    const filename = fs.existsSync(full) ? full : fs.existsSync(`${full}.tsx`) ? `${full}.tsx` : `${full}.ts`
    const exports = {}
    cache.set(full, exports)
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText
    vm.runInNewContext(
      code,
      {
        exports,
        require: (request) => {
          if (overrides[request]) return overrides[request]
          if (!request.startsWith(".")) return require(request)
          return load(path.relative(path.resolve("src"), path.resolve(path.dirname(full), request)))
        },
        ...globals,
      },
      { filename },
    )
    return exports
  }
  return load(name)
}

const catalog = loadSource("toolCatalog")
const families = loadSource("toolFamilies")
const converters = loadSource("converterGroups")
const { tools } = loadSource("config")
const entries = catalog.catalogTools
const toolIds = new Set(tools.map((tool) => tool.id))
const expectedHidden =
  converters.CONVERTER_GROUPS.length +
  families.TOOL_FAMILIES.reduce(
    (sum, family) =>
      sum + family.members.filter((id) => toolIds.has(id)).length - 1,
    0,
  )

test("the catalog exposes one card per merged group and standalone tool", () => {
  assert.equal(entries.length, tools.length - expectedHidden)
  assert.equal(new Set(entries.map((entry) => entry.id)).size, entries.length)
  assert.equal(entries.filter((entry) => entry.badge).length, 18)
})

test("merged cards carry their group label, blurb and badge", () => {
  const pair = entries.find((entry) => entry.id === "pdf-to-word")
  assert.equal(pair.name, "PDF ↔ Word")
  assert.equal(pair.badge, "2-WAY")
  assert.deepEqual(Array.from(pair.memberIds), ["pdf-to-word", "word-to-pdf"])

  const media = entries.find((entry) => entry.id === "video-to-audio")
  assert.equal(media.name, "Video ↔ Audio")
  assert.equal(media.badge, "2-WAY")
  assert.deepEqual(Array.from(media.memberIds), ["video-to-audio", "audio-to-video"])
  assert.equal(catalog.catalogIdFor("audio-to-video"), "video-to-audio")

  const family = entries.find((entry) => entry.id === "merge-pdf")
  assert.equal(family.name, "Merge & Split")
  assert.equal(family.badge, "3 TOOLS")
  assert.deepEqual(
    Array.from(family.memberIds),
    ["merge-pdf", "split-pdf", "merge-word"],
  )

  const image = entries.find((entry) => entry.id === "image-crop")
  assert.equal(image.name, "Image Studio")
  const imageMembers = [
    "image-crop",
    "image-resize",
    "passport-photo",
    "image-convert",
    "image-compressor",
    "edit-image",
  ].filter((id) => toolIds.has(id))
  assert.deepEqual(Array.from(image.memberIds), imageMembers)
  assert.equal(image.badge, `${imageMembers.length} TOOLS`)

  const qr = entries.find((entry) => entry.id === "qr-scanner")
  assert.equal(qr.name, "QR Codes & Passes")
  assert.equal(qr.badge, "6 TOOLS")
  assert.deepEqual(
    Array.from(qr.memberIds),
    ["qr-scanner", "qr-vcard", "qr-event", "qr-batch", "visitor-pass", "qr-connect"],
  )

  const studio = entries.find((entry) => entry.id === "qr")
  assert.equal(studio.name, "QR Code Studio")
  assert.equal(studio.badge, undefined)

  const optimize = entries.find((entry) => entry.id === "compress")
  assert.equal(optimize.name, "Compress & Optimize")
  assert.equal(optimize.badge, "4 TOOLS")
  assert.deepEqual(
    Array.from(optimize.memberIds),
    ["compress", "merge-compress", "split-compress", "convert-compress"],
  )

  const docAi = entries.find((entry) => entry.id === "summarize")
  assert.equal(docAi.name, "Document AI")
  assert.equal(docAi.badge, "7 TOOLS")
  assert.deepEqual(Array.from(docAi.memberIds), [
    "summarize",
    "ask",
    "pdf-space",
    "keywords",
    "sentiment",
    "compare",
    "meeting-actions",
  ])

  const edit = entries.find((entry) => entry.id === "edit-pdf")
  assert.equal(edit.name, "Edit & Sign PDF")
  assert.equal(edit.badge, "3 TOOLS")
  assert.deepEqual(Array.from(edit.memberIds), ["edit-pdf", "sign-pdf", "watermark"])

  const privacy = entries.find((entry) => entry.id === "redact-pdf")
  assert.equal(privacy.name, "PDF Privacy")
  assert.deepEqual(
    Array.from(privacy.memberIds),
    ["redact-pdf", "password", "metadata-pdf"],
  )

  const writing = entries.find((entry) => entry.id === "rewrite")
  assert.equal(writing.name, "AI Writing")
  assert.deepEqual(Array.from(writing.memberIds), ["rewrite", "email", "humanizer"])

  const create = entries.find((entry) => entry.id === "text-pdf")
  assert.equal(create.name, "Create a PDF")
  assert.equal(create.badge, "2 TOOLS")
  assert.deepEqual(Array.from(create.memberIds), ["text-pdf", "markdown-pdf"])

  const arrange = entries.find((entry) => entry.id === "organize-pdf")
  assert.equal(arrange.name, "Arrange PDF Pages")
  assert.equal(arrange.badge, "5 TOOLS")
  assert.deepEqual(
    Array.from(arrange.memberIds),
    ["organize-pdf", "rotate-pdf", "page-numbers-pdf", "crop-pdf", "flatten-pdf"],
  )

  const formats = entries.find((entry) => entry.id === "convert")
  assert.equal(formats.name, "Format Converters")
  assert.equal(formats.badge, "5 TOOLS")
  assert.deepEqual(
    Array.from(formats.memberIds),
    ["convert", "export-pdf", "edi-convert", "csv-convert", "batch-convert"],
  )

  const study = entries.find((entry) => entry.id === "student-space")
  assert.equal(study.name, "Study & Spaces")
  assert.equal(study.badge, "6 TOOLS")
  assert.deepEqual(
    Array.from(study.memberIds),
    ["student-space", "study-guide", "flashcards", "quiz", "mind-map", "video-summary"],
  )

  const workspace = entries.find((entry) => entry.id === "documents")
  assert.equal(workspace.name, "Workspace")
  assert.equal(workspace.badge, "4 TOOLS")
  assert.deepEqual(
    Array.from(workspace.memberIds),
    ["documents", "activity", "meetings", "whiteboards"],
  )
})

test("standalone tools keep their own name and members", () => {
  const zip = entries.find((entry) => entry.id === "zip")
  assert.equal(zip.name, "ZIP and Unzip")
  assert.equal(zip.badge, undefined)
  assert.deepEqual(Array.from(zip.memberIds), ["zip"])
})

test("every tool id maps to a visible catalog card", () => {
  const ids = new Set(entries.map((entry) => entry.id))
  for (const tool of tools) {
    assert.ok(ids.has(catalog.catalogIdFor(tool.id)), tool.id)
  }
  assert.equal(catalog.catalogIdFor("word-to-pdf"), "pdf-to-word")
  assert.equal(catalog.catalogIdFor("merge-word"), "merge-pdf")
  assert.equal(catalog.catalogIdFor("passport-photo"), "image-crop")
  assert.equal(catalog.catalogIdFor("qr-vcard"), "qr-scanner")
  assert.equal(catalog.catalogIdFor("visitor-pass"), "qr-scanner")
  assert.equal(catalog.catalogIdFor("qr"), "qr")
  assert.equal(catalog.catalogIdFor("merge-compress"), "compress")
  assert.equal(catalog.catalogIdFor("ask"), "summarize")
  assert.equal(catalog.catalogIdFor("sign-pdf"), "edit-pdf")
  assert.equal(catalog.catalogIdFor("humanizer"), "rewrite")
  assert.equal(catalog.catalogIdFor("markdown-pdf"), "text-pdf")
  assert.equal(catalog.catalogIdFor("compress"), "compress")
  assert.equal(catalog.catalogIdFor("flatten-pdf"), "organize-pdf")
  assert.equal(catalog.catalogIdFor("csv-convert"), "convert")
  assert.equal(catalog.catalogIdFor("meetings"), "documents")
})
