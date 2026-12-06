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

const families = loadSource("toolFamilies")
const converters = loadSource("converterGroups")
const { tools } = loadSource("config")
const toolById = new Map(tools.map((tool) => [tool.id, tool]))

test("every tool family points at real, available tools with a known head", () => {
  assert.equal(families.TOOL_FAMILIES.length, 13)
  const study = families.TOOL_FAMILIES.find((family) => family.id === "study-tools")
  assert.ok(study, "study-tools family")
  assert.deepEqual(Array.from(study.members), [
    "student-space",
    "study-guide",
    "flashcards",
    "quiz",
    "mind-map",
    "video-summary",
  ])
  for (const family of families.TOOL_FAMILIES) {
    const present = family.members.filter((id) => toolById.has(id))
    assert.ok(present.includes(family.members[0]), family.id)
    assert.ok(present.length >= 2, family.id)
    for (const id of present) {
      assert.equal(toolById.get(id).available, true, id)
    }
    assert.equal(families.familyHeadId(present[1]), family.members[0])
  }
})

test("non-head members stay out of the catalog while heads stay in", () => {
  for (const family of families.TOOL_FAMILIES) {
    family.members.forEach((id, index) => {
      assert.equal(families.isFamilyTail(id), index > 0, id)
      assert.equal(families.familyHeadId(id), family.members[0], id)
      assert.deepEqual(
        Array.from(families.familyMemberIds(id)),
        Array.from(family.members),
      )
    })
  }
})

test("grouped card previews list every member in display order", () => {
  assert.deepEqual(Array.from(families.toolCardPreviewIds("image-crop")), [
    "image-crop",
    "image-resize",
    "passport-photo",
    "image-convert",
    "image-compressor",
    "edit-image",
  ])
  assert.deepEqual(Array.from(families.toolCardPreviewIds("pdf-to-word")), [
    "pdf-to-word",
    "word-to-pdf",
  ])
  assert.deepEqual(Array.from(families.toolCardPreviewIds("merge-pdf")), [
    "merge-pdf",
    "split-pdf",
    "merge-word",
  ])
  assert.deepEqual(Array.from(families.toolCardPreviewIds("zip")), [])
})

test("families and mirror pairs never share a tool", () => {
  for (const family of families.TOOL_FAMILIES) {
    for (const id of family.members) {
      assert.equal(converters.converterGroupFor(id), undefined, id)
    }
  }
})

test("merged catalog hides one card per family member after the head", () => {
  const hidden = tools.filter(
    (tool) => converters.isConverterTail(tool.id) || families.isFamilyTail(tool.id),
  )
  const expectedHidden =
    converters.CONVERTER_GROUPS.length +
    families.TOOL_FAMILIES.reduce(
      (sum, family) =>
        sum + family.members.filter((id) => toolById.has(id)).length - 1,
      0,
    )
  assert.equal(hidden.length, expectedHidden)
  for (const family of families.TOOL_FAMILIES) {
    assert.ok(!hidden.some((tool) => tool.id === family.members[0]), family.id)
  }
})

test("non-family tools are unaffected", () => {
  assert.equal(families.toolFamilyFor("zip"), undefined)
  assert.equal(families.familyHeadId("zip"), undefined)
  assert.equal(families.isFamilyTail("zip"), false)
  assert.equal(families.familyMemberIds("zip").length, 0)
})
