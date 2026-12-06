# Resume Studio (Check + Build) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the existing `resume-checker` tool into Resume Studio — today's ATS checker plus a sign-in-gated, device-local resume builder with three ATS-safe templates and PDF/DOCX/text export.

**Architecture:** A framework-free core (`model.ts`, `parse.ts`, `templates.ts`, `render.ts`, `pdf.ts`, `docx.ts`, `storage.ts`) holds all logic and is unit-tested in Node; thin React components in `src/resumeStudio/` render it. One line stream produced by `render.ts` feeds the on-screen preview, the `pdf-lib` export and the DOCX writer, so the three cannot disagree. No server, no new dependency, no Gemini.

**Tech Stack:** React 19 + TypeScript 5.9 (strict), Vite 8, `pdf-lib` (installed), `jszip` (installed), IndexedDB, `node:test` + `typescript` `transpileModule` + `vm` for tests, `fake-indexeddb` (already a dev dependency).

**Spec:** `docs/superpowers/specs/2026-12-06-resume-studio-design.md`

## Global Constraints

- **No new dependencies.** `pdf-lib` and `jszip` are installed; `fake-indexeddb` is already a dev dependency. Do not touch `package.json` or `package-lock.json` — the working tree has unrelated uncommitted edits to both.
- **No network.** No fetch, no Gemini, no server route, no migration. Everything is computed on the device.
- **Tool id stays `resume-checker`** and it stays standard tier. Do not change `everydayToolIds.ts`, `getToolTier`, `canUserAccessTool` or `canUseToolNow`.
- **Check mode requires no account.** Only Build mode requires sign-in.
- **Page size default is A4**; Letter is selectable and remembered per device.
- **Card title becomes "Resume Studio"**; the description must still contain "ATS" so search keeps matching.
- **Copy is customer-facing.** No provider, API key, database, IndexedDB or backend wording in any user-visible string. Say "saved on this device".
- **No dead-end controls.** A primary control that cannot proceed must show an inline reason at the field that blocks it; never a silently disabled button.
- **Accessibility floor:** every interactive control ≥ 44 px on touch, visible `:focus-visible` outline, drag reordering always paired with up/down buttons.
- **Tests use the project's loader pattern:** `ts.transpileModule` → `vm.runInNewContext` with `{ exports, module, console, require }`. Arrays crossing the VM boundary must be wrapped in `Array.from(...)` before `assert.deepEqual`.
- **Test command for one file:** `node --require ./tests/sync-lazy.cjs --test tests/<file>.test.cjs`
- **After any `npm run format`,** re-run `npx tsc --noEmit` and `npm run build` — oxfmt drops `;` in inline object types.
- **Commit only the files each task lists.** Never `git add -A`; never stage `package.json`, `package-lock.json`, or other in-flight work.

## File Structure

| File | Responsibility |
| --- | --- |
| `src/resumeStudio/model.ts` | Types, `emptyDocument`, pure document mutations, `documentText`, `canExport`, history helpers |
| `src/resumeStudio/parse.ts` | `parseResumeText(text) → { document, summary }`, heading/bullet/entry heuristics |
| `src/resumeStudio/templates.ts` | `TemplateSpec` for classic / modern / compact; page geometry for A4 and Letter |
| `src/resumeStudio/render.ts` | `renderLines(doc, spec)` → `ResumeLine[]`; `paginate(lines, spec, pageSize)` → page arrays |
| `src/resumeStudio/pdf.ts` | `exportPdf(doc) → Blob`, `UnsupportedCharactersError` |
| `src/resumeStudio/docx.ts` | `exportDocx(doc) → Blob` (jszip + OOXML) |
| `src/resumeStudio/storage.ts` | `createDraftStore(factory, dbName)`; load/save/clear with revision guard |
| `src/resumeStudio/ResumePreview.tsx` | Preview surface, template/page controls, export toolbar |
| `src/resumeStudio/ResumeEditor.tsx` | Header fields, section cards, entry and skills editors |
| `src/resumeStudio/ResumeCheck.tsx` | Extracted Check mode UI (today's `ResumeCheckerTool` body) |
| `src/resumeStudio/ResumeSignInPrompt.tsx` | Build-mode sign-in gate |
| `src/ResumeStudio.tsx` | Shell: mode switch, auth gate, restore banner, layout, autosave wiring |
| `src/resume-studio.css` | Editor, preview and print stylesheet |
| `src/config.ts` | Card title/description only — no new `Tool` field |
| `src/App.tsx` | Untouched — the gate lives inside the studio |
| `src/EverydayTools.tsx` | Mount `<ResumeStudio />`; delete the inline checker body |
| `src/toolSearch.ts` | Resume/CV/ATS synonym group |
| `tests/resume-studio-model.test.cjs` | Model + history + `documentText` |
| `tests/resume-studio-parse.test.cjs` | Parser robustness |
| `tests/resume-studio-render.test.cjs` | Line stream + pagination rules |
| `tests/resume-studio-export.test.cjs` | PDF bytes and DOCX package |
| `tests/resume-studio-storage.test.cjs` | IndexedDB draft store |

---

### Task 1: Document model and pure mutations

**Files:**
- Create: `src/resumeStudio/model.ts`
- Test: `tests/resume-studio-model.test.cjs`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type TemplateId = "classic" | "modern" | "compact"`, `type PageSize = "a4" | "letter"`
  - `type SectionKind = "summary" | "experience" | "education" | "skills" | "projects" | "certifications" | "custom"`
  - `interface ResumeHeader { name: string; title: string; email: string; phone: string; location: string; link: string }`
  - `interface Entry { id: string; title: string; organisation: string; location: string; start: string; end: string; bullets: string[] }`
  - `interface Section { id: string; kind: SectionKind; heading: string; visible: boolean; text?: string; items?: Entry[]; skills?: string[] }`
  - `interface ResumeDocument { header: ResumeHeader; sections: Section[]; template: TemplateId; pageSize: PageSize; updatedAt: number }`
  - `emptyDocument(): ResumeDocument`, `documentText(doc): string`, `sectionText(section): string`, `hasContent(doc): boolean`
  - `canExport(doc): { ok: true } | { ok: false; field: "name" | "sections"; message: string }`
  - Mutations, each `(doc, ...) => ResumeDocument`: `setHeaderField`, `addSection`, `removeSection`, `renameSection`, `moveSection(doc, id, delta)`, `toggleSectionVisible`, `setSectionText`, `addEntry`, `removeEntry`, `setEntryField`, `addBullet`, `setBullet`, `removeBullet`, `moveBullet`, `addSkill`, `removeSkill`, `setTemplate`, `setPageSize`
  - `createHistory(doc)`, `pushHistory`, `undoHistory`, `redoHistory`, `HISTORY_LIMIT = 50`

- [ ] **Step 1: Write the failing test**

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(
    code,
    {
      exports: mod.exports,
      module: mod,
      console,
      require: (id) =>
        id.startsWith(".") ? load(path.join("src/resumeStudio", id)) : require(id),
    },
    { filename: file },
  )
  return mod.exports
}

const m = load("src/resumeStudio/model.ts")

test("emptyDocument starts in modern A4 with the default section order", () => {
  const doc = m.emptyDocument()
  assert.equal(doc.template, "modern")
  assert.equal(doc.pageSize, "a4")
  assert.deepEqual(Array.from(doc.sections.map((s) => s.kind)), [
    "summary", "experience", "education", "skills", "projects",
  ])
  assert.ok(doc.sections.every((s) => s.visible))
  assert.equal(doc.header.name, "")
})

test("emptyDocument returns fresh section objects each call", () => {
  const a = m.emptyDocument()
  const b = m.emptyDocument()
  a.sections[0].heading = "mutated"
  assert.notEqual(b.sections[0].heading, "mutated")
})

test("setHeaderField is pure and does not mutate the input", () => {
  const doc = m.emptyDocument()
  const next = m.setHeaderField(doc, "name", "Ama Mensah")
  assert.equal(next.header.name, "Ama Mensah")
  assert.equal(doc.header.name, "")
  assert.notEqual(next, doc)
})

test("moveSection clamps at both ends and keeps every section", () => {
  const doc = m.emptyDocument()
  const skillsId = doc.sections[3].id
  const moved = m.moveSection(doc, skillsId, -3)
  assert.equal(moved.sections[0].id, skillsId)
  assert.equal(moved.sections.length, doc.sections.length)

  const outOfRange = m.moveSection(moved, skillsId, -1)
  assert.equal(outOfRange.sections[0].id, skillsId)

  const toEnd = m.moveSection(doc, skillsId, 99)
  assert.equal(toEnd.sections[toEnd.sections.length - 1].id, skillsId)
})

test("addSkill de-duplicates case-insensitively and trims", () => {
  let doc = m.emptyDocument()
  const skillsId = doc.sections.find((s) => s.kind === "skills").id
  doc = m.addSkill(doc, skillsId, "  React ")
  doc = m.addSkill(doc, skillsId, "react")
  doc = m.addSkill(doc, skillsId, "React")
  assert.deepEqual(
    Array.from(doc.sections.find((s) => s.kind === "skills").skills),
    ["React"],
  )
})

test("addSkill ignores blank input and caps at 40 skills", () => {
  let doc = m.emptyDocument()
  const skillsId = doc.sections.find((s) => s.kind === "skills").id
  doc = m.addSkill(doc, skillsId, "   ")
  assert.equal(doc.sections.find((s) => s.kind === "skills").skills.length, 0)

  for (let i = 0; i < 45; i += 1) doc = m.addSkill(doc, skillsId, `skill${i}`)
  assert.equal(doc.sections.find((s) => s.kind === "skills").skills.length, 40)
})

test("bullet edits preserve order and survive removal", () => {
  let doc = m.emptyDocument()
  const expId = doc.sections.find((s) => s.kind === "experience").id
  doc = m.addEntry(doc, expId)
  const entryId = doc.sections.find((s) => s.kind === "experience").items[0].id
  doc = m.addBullet(doc, expId, entryId)
  doc = m.addBullet(doc, expId, entryId)
  const bullets = () => doc.sections.find((s) => s.kind === "experience").items[0].bullets

  assert.equal(bullets().length, 3)
  doc = m.setBullet(doc, expId, entryId, 0, "Cut reporting time 40%")
  assert.equal(bullets()[0], "Cut reporting time 40%")

  doc = m.moveBullet(doc, expId, entryId, 0, 2)
  assert.equal(bullets()[2], "Cut reporting time 40%")

  doc = m.removeBullet(doc, expId, entryId, 0)
  assert.equal(bullets().length, 2)
  assert.equal(bullets()[1], "Cut reporting time 40%")
})

test("documentText is ordered, upper-cases headings and skips empty sections", () => {
  let doc = m.emptyDocument()
  doc = m.setHeaderField(doc, "name", "Ama Mensah")
  doc = m.setHeaderField(doc, "email", "ama@example.com")
  const summaryId = doc.sections.find((s) => s.kind === "summary").id
  doc = m.setSectionText(doc, summaryId, "Backend engineer with 6 years in fintech.")
  const expId = doc.sections.find((s) => s.kind === "experience").id
  doc = m.addEntry(doc, expId)
  const entryId = doc.sections.find((s) => s.kind === "experience").items[0].id
  doc = m.setEntryField(doc, expId, entryId, "title", "Senior Engineer")
  doc = m.setEntryField(doc, expId, entryId, "organisation", "Acme")
  doc = m.addBullet(doc, expId, entryId)
  doc = m.setBullet(doc, expId, entryId, 0, "Cut reporting time 40%")

  const text = m.documentText(doc)
  assert.match(text, /^Ama Mensah/)
  assert.match(text, /ama@example\.com/)
  assert.ok(text.indexOf("SUMMARY") < text.indexOf("EXPERIENCE"))
  assert.match(text, /Senior Engineer/)
  assert.match(text, /^- Cut reporting time 40%$/m)
  assert.ok(!text.includes("EDUCATION"), "empty sections must not print a heading")
})

test("a hidden section is excluded from documentText", () => {
  let doc = m.emptyDocument()
  const summaryId = doc.sections.find((s) => s.kind === "summary").id
  doc = m.setSectionText(doc, summaryId, "Secret summary")
  doc = m.toggleSectionVisible(doc, summaryId)
  assert.equal(doc.sections.find((s) => s.kind === "summary").visible, false)
  assert.ok(!m.documentText(doc).includes("Secret summary"))
})

test("canExport names the blocking field", () => {
  const blank = m.emptyDocument()
  assert.deepEqual(m.canExport(blank), {
    ok: false,
    field: "name",
    message: "Add your name so the exported file is titled correctly.",
  })

  const named = m.setHeaderField(blank, "name", "Ama Mensah")
  assert.equal(m.canExport(named).field, "sections")

  const summaryId = named.sections.find((s) => s.kind === "summary").id
  const filled = m.setSectionText(named, summaryId, "Engineer.")
  assert.deepEqual(m.canExport(filled), { ok: true })
})

test("history pushes, undoes, redoes, caps at 50 and clears redo on new work", () => {
  let h = m.createHistory(m.emptyDocument())
  for (let i = 0; i < 60; i += 1) {
    h = m.pushHistory(h, m.setHeaderField(h.present, "name", `N${i}`))
  }
  assert.equal(h.past.length, 50)
  assert.equal(h.present.header.name, "N59")

  h = m.undoHistory(h)
  assert.equal(h.present.header.name, "N58")
  assert.equal(h.future.length, 1)

  h = m.pushHistory(h, m.setHeaderField(h.present, "title", "Engineer"))
  assert.equal(h.future.length, 0)

  const atStart = m.undoHistory(m.createHistory(m.emptyDocument()))
  assert.equal(atStart.past.length, 0)
  assert.equal(m.redoHistory(atStart).future.length, 0)
})

test("pushHistory ignores an identical document reference", () => {
  const doc = m.emptyDocument()
  const h = m.createHistory(doc)
  assert.equal(m.pushHistory(h, doc), h)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-model.test.cjs`
Expected: FAIL — `ENOENT: no such file or directory` for `src/resumeStudio/model.ts`.

- [ ] **Step 3: Write minimal implementation**

Create `src/resumeStudio/model.ts`:

```ts
export const HISTORY_LIMIT = 50
export const MAX_SKILLS = 40
export const MAX_SECTIONS = 12
export const MAX_ENTRIES_PER_SECTION = 20
export const MAX_BULLETS_PER_ENTRY = 12

export type TemplateId = "classic" | "modern" | "compact"
export type PageSize = "a4" | "letter"

export type SectionKind =
  | "summary"
  | "experience"
  | "education"
  | "skills"
  | "projects"
  | "certifications"
  | "custom"

export interface ResumeHeader {
  name: string
  title: string
  email: string
  phone: string
  location: string
  link: string
}

export interface Entry {
  id: string
  title: string
  organisation: string
  location: string
  start: string
  end: string
  bullets: string[]
}

export interface Section {
  id: string
  kind: SectionKind
  heading: string
  visible: boolean
  text?: string
  items?: Entry[]
  skills?: string[]
}

export interface ResumeDocument {
  header: ResumeHeader
  sections: Section[]
  template: TemplateId
  pageSize: PageSize
  updatedAt: number
}

export interface History {
  past: ResumeDocument[]
  present: ResumeDocument
  future: ResumeDocument[]
}

export const DEFAULT_HEADINGS: Record<SectionKind, string> = {
  summary: "Summary",
  experience: "Experience",
  education: "Education",
  skills: "Skills",
  projects: "Projects",
  certifications: "Certifications",
  custom: "Other",
}

let idCounter = 0
function newId(prefix: string): string {
  idCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`
}

function makeSection(kind: SectionKind): Section {
  const base: Section = { id: newId("sec"), kind, heading: DEFAULT_HEADINGS[kind], visible: true }
  if (kind === "summary" || kind === "custom") return { ...base, text: "" }
  if (kind === "skills") return { ...base, skills: [] }
  return { ...base, items: [] }
}

export function emptyDocument(): ResumeDocument {
  return {
    header: { name: "", title: "", email: "", phone: "", location: "", link: "" },
    sections: [
      makeSection("summary"),
      makeSection("experience"),
      makeSection("education"),
      makeSection("skills"),
      makeSection("projects"),
    ],
    template: "modern",
    pageSize: "a4",
    updatedAt: 0,
  }
}

const touch = (doc: ResumeDocument): ResumeDocument => ({ ...doc, updatedAt: Date.now() })

function mapSection(
  doc: ResumeDocument,
  sectionId: string,
  update: (section: Section) => Section,
): ResumeDocument {
  const index = doc.sections.findIndex((section) => section.id === sectionId)
  if (index === -1) return doc
  const next = update(doc.sections[index])
  if (next === doc.sections[index]) return doc
  const sections = doc.sections.slice()
  sections[index] = next
  return touch({ ...doc, sections })
}

function mapEntry(
  doc: ResumeDocument,
  sectionId: string,
  entryId: string,
  update: (entry: Entry) => Entry,
): ResumeDocument {
  return mapSection(doc, sectionId, (section) => {
    const items = section.items ?? []
    const index = items.findIndex((entry) => entry.id === entryId)
    if (index === -1) return section
    const next = update(items[index])
    if (next === items[index]) return section
    const copy = items.slice()
    copy[index] = next
    return { ...section, items: copy }
  })
}

export function sectionText(section: Section): string {
  const parts: string[] = []
  if (section.text?.trim()) parts.push(section.text.trim())
  for (const entry of section.items ?? []) {
    const head = [entry.title, entry.organisation, entry.location].filter(Boolean).join(" · ")
    const dates = [entry.start, entry.end].filter(Boolean).join(" – ")
    const line = [head, dates].filter(Boolean).join(" — ")
    if (line) parts.push(line)
    for (const bullet of entry.bullets) {
      if (bullet.trim()) parts.push(`- ${bullet.trim()}`)
    }
  }
  if (section.skills?.length) parts.push(section.skills.join(", "))
  return parts.join("\n")
}

export function hasContent(doc: ResumeDocument): boolean {
  return doc.sections.some(
    (section) => section.visible && sectionText(section).trim().length > 0,
  )
}

export function documentText(doc: ResumeDocument): string {
  const lines: string[] = []
  const { name, title, email, phone, location, link } = doc.header
  if (name.trim()) lines.push(name.trim())
  if (title.trim()) lines.push(title.trim())
  const contact = [email, phone, location, link].filter((value) => value.trim())
  if (contact.length) lines.push(contact.join(" · "))
  for (const section of doc.sections) {
    if (!section.visible) continue
    const body = sectionText(section)
    if (!body) continue
    lines.push("", section.heading.toUpperCase(), body)
  }
  return lines.join("\n").trim()
}

export type ExportCheck =
  | { ok: true }
  | { ok: false; field: "name" | "sections"; message: string }

export function canExport(doc: ResumeDocument): ExportCheck {
  if (!doc.header.name.trim()) {
    return {
      ok: false,
      field: "name",
      message: "Add your name so the exported file is titled correctly.",
    }
  }
  if (!hasContent(doc)) {
    return {
      ok: false,
      field: "sections",
      message: "Add at least one section with content before exporting.",
    }
  }
  return { ok: true }
}
```

```ts
export function setHeaderField(
  doc: ResumeDocument,
  field: keyof ResumeHeader,
  value: string,
): ResumeDocument {
  if (doc.header[field] === value) return doc
  return touch({ ...doc, header: { ...doc.header, [field]: value } })
}

export function addSection(doc: ResumeDocument, kind: SectionKind): ResumeDocument {
  if (doc.sections.length >= MAX_SECTIONS) return doc
  return touch({ ...doc, sections: [...doc.sections, makeSection(kind)] })
}

export function removeSection(doc: ResumeDocument, sectionId: string): ResumeDocument {
  if (!doc.sections.some((section) => section.id === sectionId)) return doc
  return touch({ ...doc, sections: doc.sections.filter((section) => section.id !== sectionId) })
}

export function renameSection(
  doc: ResumeDocument,
  sectionId: string,
  heading: string,
): ResumeDocument {
  return mapSection(doc, sectionId, (section) =>
    section.heading === heading ? section : { ...section, heading },
  )
}

export function moveSection(doc: ResumeDocument, sectionId: string, delta: number): ResumeDocument {
  const index = doc.sections.findIndex((section) => section.id === sectionId)
  if (index === -1) return doc
  const target = Math.min(Math.max(0, index + delta), doc.sections.length - 1)
  if (target === index) return doc
  const sections = doc.sections.slice()
  const [moved] = sections.splice(index, 1)
  sections.splice(target, 0, moved)
  return touch({ ...doc, sections })
}

export function toggleSectionVisible(doc: ResumeDocument, sectionId: string): ResumeDocument {
  return mapSection(doc, sectionId, (section) => ({ ...section, visible: !section.visible }))
}

export function setSectionText(
  doc: ResumeDocument,
  sectionId: string,
  text: string,
): ResumeDocument {
  return mapSection(doc, sectionId, (section) =>
    section.text === text ? section : { ...section, text },
  )
}

export function addEntry(doc: ResumeDocument, sectionId: string): ResumeDocument {
  return mapSection(doc, sectionId, (section) => {
    const items = section.items ?? []
    if (items.length >= MAX_ENTRIES_PER_SECTION) return section
    const entry: Entry = {
      id: newId("entry"),
      title: "",
      organisation: "",
      location: "",
      start: "",
      end: "",
      bullets: [""],
    }
    return { ...section, items: [...items, entry] }
  })
}

export function removeEntry(
  doc: ResumeDocument,
  sectionId: string,
  entryId: string,
): ResumeDocument {
  return mapSection(doc, sectionId, (section) => {
    const items = section.items ?? []
    if (!items.some((entry) => entry.id === entryId)) return section
    return { ...section, items: items.filter((entry) => entry.id !== entryId) }
  })
}

export function setEntryField(
  doc: ResumeDocument,
  sectionId: string,
  entryId: string,
  field: Exclude<keyof Entry, "id" | "bullets">,
  value: string,
): ResumeDocument {
  return mapEntry(doc, sectionId, entryId, (entry) =>
    entry[field] === value ? entry : { ...entry, [field]: value },
  )
}

export function addBullet(
  doc: ResumeDocument,
  sectionId: string,
  entryId: string,
): ResumeDocument {
  return mapEntry(doc, sectionId, entryId, (entry) =>
    entry.bullets.length >= MAX_BULLETS_PER_ENTRY
      ? entry
      : { ...entry, bullets: [...entry.bullets, ""] },
  )
}

export function setBullet(
  doc: ResumeDocument,
  sectionId: string,
  entryId: string,
  index: number,
  value: string,
): ResumeDocument {
  return mapEntry(doc, sectionId, entryId, (entry) => {
    if (index < 0 || index >= entry.bullets.length || entry.bullets[index] === value) {
      return entry
    }
    const bullets = entry.bullets.slice()
    bullets[index] = value
    return { ...entry, bullets }
  })
}

export function removeBullet(
  doc: ResumeDocument,
  sectionId: string,
  entryId: string,
  index: number,
): ResumeDocument {
  return mapEntry(doc, sectionId, entryId, (entry) => {
    if (index < 0 || index >= entry.bullets.length) return entry
    return { ...entry, bullets: entry.bullets.filter((_, i) => i !== index) }
  })
}

export function moveBullet(
  doc: ResumeDocument,
  sectionId: string,
  entryId: string,
  from: number,
  to: number,
): ResumeDocument {
  return mapEntry(doc, sectionId, entryId, (entry) => {
    if (from === to || from < 0 || from >= entry.bullets.length) return entry
    const target = Math.min(Math.max(0, to), entry.bullets.length - 1)
    const bullets = entry.bullets.slice()
    const [moved] = bullets.splice(from, 1)
    bullets.splice(target, 0, moved)
    return { ...entry, bullets }
  })
}

export function addSkill(doc: ResumeDocument, sectionId: string, raw: string): ResumeDocument {
  const value = raw.trim()
  if (!value) return doc
  return mapSection(doc, sectionId, (section) => {
    const skills = section.skills ?? []
    if (skills.length >= MAX_SKILLS) return section
    if (skills.some((skill) => skill.toLowerCase() === value.toLowerCase())) return section
    return { ...section, skills: [...skills, value] }
  })
}

export function removeSkill(
  doc: ResumeDocument,
  sectionId: string,
  skill: string,
): ResumeDocument {
  return mapSection(doc, sectionId, (section) => {
    const skills = section.skills ?? []
    if (!skills.includes(skill)) return section
    return { ...section, skills: skills.filter((item) => item !== skill) }
  })
}

export function setTemplate(doc: ResumeDocument, template: TemplateId): ResumeDocument {
  return doc.template === template ? doc : touch({ ...doc, template })
}

export function setPageSize(doc: ResumeDocument, pageSize: PageSize): ResumeDocument {
  return doc.pageSize === pageSize ? doc : touch({ ...doc, pageSize })
}

export function createHistory(present: ResumeDocument): History {
  return { past: [], present, future: [] }
}

export function pushHistory(history: History, next: ResumeDocument): History {
  if (next === history.present) return history
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  }
}

export function undoHistory(history: History): History {
  if (history.past.length === 0) return history
  const present = history.past[history.past.length - 1]
  return {
    past: history.past.slice(0, -1),
    present,
    future: [history.present, ...history.future],
  }
}

export function redoHistory(history: History): History {
  if (history.future.length === 0) return history
  const [present, ...future] = history.future
  return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present, future }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-model.test.cjs`
Expected: PASS — 12 tests, 0 failures.

- [ ] **Step 5: Type-check**

Run: `npx tsc --noEmit`
Expected: exit 0, no output.

- [ ] **Step 6: Commit**

```bash
git add src/resumeStudio/model.ts tests/resume-studio-model.test.cjs
git commit -m "feat: add resume document model with pure mutations and history"
```

---

### Task 2: Paste parser

**Files:**
- Create: `src/resumeStudio/parse.ts`
- Test: `tests/resume-studio-parse.test.cjs`

**Interfaces:**
- Consumes: `emptyDocument`, `Section`, `SectionKind`, `Entry`, `ResumeDocument`, `addSection`, `setHeaderField`, `setSectionText`, `addEntry`, `setEntryField`, `addBullet`, `setBullet`, `addSkill` from `./model.ts`.
- Produces:
  - `interface ParseSummary { sections: number; bullets: number; unmatchedLines: number }`
  - `interface ParseResult { document: ResumeDocument; summary: ParseSummary }`
  - `parseResumeText(text: string): ParseResult`

- [ ] **Step 1: Write the failing test**

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  // relative ids carry a ".ts" suffix (allowImportingTsExtensions)
  vm.runInNewContext(
    code,
    {
      exports: mod.exports,
      module: mod,
      console,
      require: (id) =>
        id.startsWith(".") ? load(path.join("src/resumeStudio", id)) : require(id),
    },
    { filename: file },
  )
  return mod.exports
}

const p = load("src/resumeStudio/parse.ts")
const kinds = (doc) => Array.from(doc.sections.map((s) => s.kind))

const FULL_RESUME = [
  "AMA MENSAH",
  "Backend Engineer",
  "ama@example.com | +233 20 000 0000 | Accra, Ghana",
  "",
  "SUMMARY",
  "Backend engineer with 6 years building payment systems.",
  "",
  "PROFESSIONAL EXPERIENCE",
  "Senior Engineer, Acme Payments | Jan 2021 – Present",
  "- Rebuilt the ledger service, cutting settlement time 40%.",
  "- Led a team of 5 engineers across two time zones.",
  "",
  "Software Engineer, Beta Bank | Mar 2018 – Dec 2020",
  "- Shipped the first mobile money integration.",
  "",
  "EDUCATION",
  "BSc Computer Science, University of Ghana | 2014 – 2018",
  "",
  "TECHNICAL SKILLS",
  "TypeScript, Node.js, PostgreSQL, Docker",
  "",
  "PROJECTS",
  "Open Ledger | 2022",
  "- An open-source double-entry ledger library.",
].join("\n")

test("a full resume splits into the expected sections and header", () => {
  const { document, summary } = p.parseResumeText(FULL_RESUME)
  assert.equal(document.header.name, "AMA MENSAH")
  assert.equal(document.header.title, "Backend Engineer")
  assert.match(document.header.email, /ama@example\.com/)
  assert.match(document.header.phone, /\+233/)
  assert.deepEqual(kinds(document), ["summary", "experience", "education", "skills", "projects"])
  assert.ok(summary.sections >= 5)
  assert.ok(summary.bullets >= 3)
})

test("experience entries split on dated header lines with title and dates", () => {
  const { document } = p.parseResumeText(FULL_RESUME)
  const exp = document.sections.find((s) => s.kind === "experience")
  assert.equal(exp.items.length, 2)
  assert.match(exp.items[0].title, /Senior Engineer/)
  assert.match(exp.items[0].organisation, /Acme Payments/)
  assert.equal(exp.items[0].start, "Jan 2021")
  assert.equal(exp.items[0].end, "Present")
  assert.equal(exp.items[0].bullets.filter(Boolean).length, 2)
  assert.match(exp.items[1].title, /Software Engineer/)
  assert.equal(exp.items[1].end, "Dec 2020")
})

test("skills are split on commas and trimmed", () => {
  const { document } = p.parseResumeText(FULL_RESUME)
  const skills = document.sections.find((s) => s.kind === "skills")
  assert.deepEqual(Array.from(skills.skills), [
    "TypeScript", "Node.js", "PostgreSQL", "Docker",
  ])
})

test("heading aliases map to the canonical kinds", () => {
  const text = [
    "Jane Doe",
    "Profile",
    "Engineer.",
    "Work Experience",
    "- Did a thing",
    "Academics",
    "BSc Maths",
    "Core Competencies",
    "Excel, SQL",
  ].join("\n")
  const { document } = p.parseResumeText(text)
  assert.deepEqual(kinds(document).slice(0, 4), ["summary", "experience", "education", "skills"])
})

test("bullet glyph variants are all recognised", () => {
  const text = [
    "Jane Doe",
    "Experience",
    "Engineer | 2020 - 2021",
    "• Bullet one",
    "– Bullet two",
    "* Bullet three",
    "- Bullet four",
    "1. Bullet five",
  ].join("\n")
  const { document, summary } = p.parseResumeText(text)
  const bullets = document.sections.find((s) => s.kind === "experience").items[0].bullets
  assert.equal(bullets.filter(Boolean).length, 5)
  assert.ok(summary.bullets >= 5)
})

test("an unknown heading becomes a custom section and keeps its lines", () => {
  const text = ["Jane Doe", "VOLUNTEERING", "Taught weekend coding classes."].join("\n")
  const { document } = p.parseResumeText(text)
  const custom = document.sections.find((s) => s.kind === "custom")
  assert.ok(custom, "expected a custom section")
  assert.equal(custom.heading, "VOLUNTEERING")
  assert.match(JSON.stringify(custom), /weekend coding classes/)
})

test("a paste with no headings at all keeps every line as content", () => {
  const raw = "I am a designer.\nI like Figma and typography."
  const { document } = p.parseResumeText(raw)
  const dump = JSON.stringify(document)
  assert.match(dump, /designer/)
  assert.match(dump, /Figma/)
})

test("a single line does not throw and yields a name", () => {
  const { document } = p.parseResumeText("Ama Mensah")
  assert.equal(document.header.name, "Ama Mensah")
})

test("empty and whitespace-only input return an empty document without throwing", () => {
  for (const input of ["", "   ", "\n\n\n"]) {
    const { document, summary } = p.parseResumeText(input)
    assert.equal(document.header.name, "")
    assert.equal(summary.bullets, 0)
    assert.ok(Array.isArray(document.sections))
  }
})

test("no distinctive input word is silently dropped", () => {
  const { document } = p.parseResumeText(FULL_RESUME)
  const dump = JSON.stringify(document).toLowerCase()
  const headingLines = FULL_RESUME.split(/\r?\n/).filter((line) =>
    /^[A-Z][A-Z &/]{3,}$/.test(line.trim()),
  )
  const bodyWords = FULL_RESUME.split(/\r?\n/)
    .filter((line) => line.trim() && !headingLines.includes(line))
    .join(" ")
    .split(/[^A-Za-z+#.]+/)
    .filter((word) => word.length >= 6)
  const missing = bodyWords.filter((word) => !dump.includes(word.toLowerCase()))
  assert.deepEqual(missing, [])
})

test("a table-like paste with pipes does not throw", () => {
  const text = ["Jane Doe", "Experience", "Role | Company | 2020 | 2021 | Accra"].join("\n")
  assert.doesNotThrow(() => p.parseResumeText(text))
})

test("wrapped PDF-dump lines are joined rather than split into entries", () => {
  const text = [
    "Jane Doe",
    "Experience",
    "Senior Engineer, Acme | 2021 - Present",
    "- Rebuilt the ledger service cutting",
    "settlement time by 40 percent.",
  ].join("\n")
  const { document } = p.parseResumeText(text)
  const entry = document.sections.find((s) => s.kind === "experience").items[0]
  assert.equal(entry.title.includes("Senior Engineer"), true)
  assert.ok(entry.bullets.join(" ").includes("settlement time"))
})

test("dates are never invented for a header line without a year", () => {
  const text = ["Jane Doe", "Experience", "Freelance Designer"].join("\n")
  const { document } = p.parseResumeText(text)
  const entry = document.sections.find((s) => s.kind === "experience").items[0]
  assert.equal(entry.start, "")
  assert.equal(entry.end, "")
})

test("parseResumeText starts from a fresh document each call", () => {
  const a = p.parseResumeText(FULL_RESUME).document
  const b = p.parseResumeText(FULL_RESUME).document
  assert.notEqual(a.sections[0].id, b.sections[0].id)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-parse.test.cjs`
Expected: FAIL — `ENOENT` for `src/resumeStudio/parse.ts`.

- [ ] **Step 3: Write minimal implementation**

Create `src/resumeStudio/parse.ts`:

```ts
import {
  addBullet,
  addEntry,
  addSection,
  addSkill,
  emptyDocument,
  setBullet,
  setEntryField,
  setHeaderField,
  setSectionText,
  type Entry,
  type ResumeDocument,
  type Section,
  type SectionKind,
} from "./model.ts"

export interface ParseSummary {
  sections: number
  bullets: number
  unmatchedLines: number
}

export interface ParseResult {
  document: ResumeDocument
  summary: ParseSummary
}

const HEADING_ALIASES: Array<{ kind: SectionKind; words: string[] }> = [
  { kind: "summary", words: ["summary", "profile", "objective", "about", "about me", "professional summary"] },
  {
    kind: "experience",
    words: [
      "experience", "work experience", "professional experience", "employment",
      "employment history", "work history", "career history", "relevant experience",
    ],
  },
  { kind: "education", words: ["education", "academics", "academic background", "qualifications"] },
  {
    kind: "skills",
    words: [
      "skills", "technical skills", "core competencies", "competencies", "expertise",
      "technologies", "tools", "skills & tools", "technical proficiencies",
    ],
  },
  { kind: "projects", words: ["projects", "personal projects", "selected projects", "portfolio"] },
  {
    kind: "certifications",
    words: ["certifications", "certificates", "licences", "licenses", "certifications & licences"],
  },
]

const BULLET_PREFIX = /^\s*(?:[-–—•·*]|\d+[.)])\s+/
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/
const PHONE_RE = /(\+?\d[\d\s().-]{7,}\d)/
const YEAR_RE = /\b(?:19|20)\d{2}\b/
const MONTH_RE =
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*(?:19|20)\d{2}\b/i
const DATE_TOKEN_RE =
  /^((?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*)?(?:19|20)\d{2}|present|current|ongoing|now)$/i

const KIND_ORDER: SectionKind[] = [
  "summary", "experience", "education", "skills", "projects", "certifications",
]

function stripBullet(line: string): string {
  return line.replace(BULLET_PREFIX, "").trim()
}

function normaliseHeading(line: string): string {
  return line
    .toLowerCase()
    .replace(/[:：]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim()
}

function knownKind(line: string): SectionKind | null {
  const normalised = normaliseHeading(line)
  if (!normalised || normalised.length > 40) return null
  for (const { kind, words } of HEADING_ALIASES) {
    if (words.includes(normalised)) return kind
  }
  return null
}

function looksLikeHeading(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed || trimmed.length > 40) return false
  if (BULLET_PREFIX.test(trimmed)) return false
  if (/[.!?,;]$/.test(trimmed)) return false
  if (EMAIL_RE.test(trimmed) || PHONE_RE.test(trimmed)) return false
  if (trimmed.split(/\s+/).length > 6) return false
  return /^[A-Z]/.test(trimmed)
}

function hasDate(line: string): boolean {
  return YEAR_RE.test(line) || MONTH_RE.test(line)
}

function splitEntryHeader(line: string): { entry: Partial<Entry>; rest: string } {
  const cleaned = stripBullet(line)
  const parts = cleaned
    .split(/\s*[|·]\s*|\s{2,}|\s+[–—]\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length === 0) return { entry: {}, rest: "" }

  let start = ""
  let end = ""
  let datesText = ""

  const last = parts[parts.length - 1]
  const rangeMatch = last.match(/^(.+?)\s*(?:–|—|-|to)\s*(.+)$/i)
  if (rangeMatch && DATE_TOKEN_RE.test(rangeMatch[1].trim()) && DATE_TOKEN_RE.test(rangeMatch[2].trim())) {
    start = rangeMatch[1].trim()
    end = rangeMatch[2].trim()
    datesText = last
    parts.pop()
  } else if (DATE_TOKEN_RE.test(last)) {
    start = last
    datesText = last
    parts.pop()
  }

  if (parts.length === 0) {
    return { entry: { title: cleaned, start, end }, rest: datesText }
  }

  const title = parts[0]
  const organisation = parts[1] ?? ""
  const location = parts.length > 2 ? parts.slice(2).join(" ") : ""
  return { entry: { title, organisation, location, start, end }, rest: datesText }
}

export function parseResumeText(text: string): ParseResult {
  let doc = emptyDocument()
  doc = { ...doc, sections: [] }

  const lines = text.replace(/\r\n?/g, "\n").split("\n")
  const summary: ParseSummary = { sections: 0, bullets: 0, unmatchedLines: 0 }

  // ---- Pass 1: find heading indices -------------------------------------
  const headingAt = new Map<number, { kind: SectionKind | null; heading: string }>()
  lines.forEach((line, index) => {
    if (!line.trim()) return
    const kind = knownKind(line)
    if (kind || looksLikeHeading(line)) {
      headingAt.set(index, { kind, heading: line.trim().replace(/[:：]\s*$/, "") })
    }
  })

  const firstHeadingIndex = headingAt.size ? Math.min(...headingAt.keys()) : lines.length

  // ---- Pass 2: header block ---------------------------------------------
  const headerLines = lines.slice(0, firstHeadingIndex).filter((line) => line.trim())
  for (const line of headerLines) {
    const email = line.match(EMAIL_RE)?.[0]
    if (email && !doc.header.email) doc = setHeaderField(doc, "email", email)

    const phone = line.match(PHONE_RE)?.[0]
    if (phone && !doc.header.phone) doc = setHeaderField(doc, "phone", phone)

    const link = line.match(/\b(?:https?:\/\/|www\.)\S+/i)?.[0]
    if (link && !doc.header.link) doc = setHeaderField(doc, "link", link)
  }

  const contactFree = headerLines
    .map((line) => line.trim())
    .filter((line) => !EMAIL_RE.test(line) && !PHONE_RE.test(line) && !/\b(?:https?:\/\/|www\.)/i.test(line))

  const nameCandidate = contactFree.find(
    (line) => line.length <= 60 && !YEAR_RE.test(line) && !line.includes("@") && line.split(/\s+/).length <= 6,
  )
  if (nameCandidate) doc = setHeaderField(doc, "name", nameCandidate)

  const titleCandidate = contactFree.find((line) => line !== nameCandidate && line.length <= 60)
  if (titleCandidate) doc = setHeaderField(doc, "title", titleCandidate)

  const cityCandidate = headerLines
    .flatMap((line) => line.split(/\s*[|·,]\s*/))
    .map((part) => part.trim())
    .find((part) => part && !EMAIL_RE.test(part) && !PHONE_RE.test(part) && part !== nameCandidate && part !== titleCandidate)
  if (cityCandidate && cityCandidate.length <= 40 && !/\b(?:https?:\/\/|www\.)/i.test(cityCandidate)) {
    doc = setHeaderField(doc, "location", cityCandidate)
  }

  // ---- Pass 3: body blocks ----------------------------------------------
  interface Block {
    kind: SectionKind | null
    heading: string
    lines: string[]
  }

  const blocks: Block[] = []
  let current: Block | null = null
  lines.forEach((line, index) => {
    const heading = headingAt.get(index)
    if (heading) {
      const kind = heading.kind
      if (kind && blocks.some((block) => block.kind === kind)) {
        // a repeat of a known heading keeps its lines with the earlier section
        current = blocks.find((block) => block.kind === kind) ?? null
        return
      }
      current = { kind, heading: heading.heading, lines: [] }
      blocks.push(current)
      return
    }
    if (!line.trim()) return
    if (!current) {
      current = { kind: "custom", heading: "Details", lines: [] }
      blocks.push(current)
    }
    current.lines.push(line)
  })

  // A leading custom block with no heading is folded into the summary.
  if (blocks.length && blocks[0].kind === "custom" && !headingAt.size) {
    blocks[0].kind = "summary"
    blocks[0].heading = "Summary"
  }

  // ---- Pass 4: build sections -------------------------------------------
  for (const block of blocks) {
    const kind: SectionKind = block.kind ?? "custom"
    if (kind === "custom" && blocks.filter((b) => b.kind === "custom").length > 1) {
      // multiple custom blocks keep their own headings; ids disambiguate them
    }

    const sectionId = `parse-${summary.sections}-${Math.random().toString(36).slice(2, 8)}`
    const section: Section =
      kind === "summary" || kind === "custom"
        ? { id: sectionId, kind, heading: block.heading, visible: true, text: "" }
        : kind === "skills"
          ? { id: sectionId, kind, heading: block.heading, visible: true, skills: [] }
          : { id: sectionId, kind, heading: block.heading, visible: true, items: [] }

    doc = { ...doc, sections: [...doc.sections, section] }
    summary.sections += 1

    if (kind === "summary" || kind === "custom") {
      const body = block.lines.map(stripBullet).filter(Boolean).join(" ")
      doc = setSectionText(doc, sectionId, body)
      continue
    }

    if (kind === "skills") {
      const tokens = block.lines
        .map(stripBullet)
        .join(", ")
        .split(/\s*[,|/•·]\s*/)
        .map((token) => token.replace(/\.$/, "").trim())
        .filter(Boolean)
      for (const token of tokens) doc = addSkill(doc, sectionId, token)
      continue
    }

    // entry-based sections
    let entryIds: string[] = []
    const ensureEntry = (): string => {
      if (entryIds.length === 0) {
        doc = addEntry(doc, sectionId)
        const created = doc.sections.find((s) => s.id === sectionId)?.items ?? []
        entryIds = [created[created.length - 1].id]
      }
      return entryIds[entryIds.length - 1]
    }

    for (const rawLine of block.lines) {
      const line = rawLine.trim()
      const isBullet = BULLET_PREFIX.test(line)

      if (isBullet) {
        summary.bullets += 1
        const entryId = ensureEntry()
        const items = doc.sections.find((s) => s.id === sectionId)?.items ?? []
        const bullets = items.find((item) => item.id === entryId)?.bullets ?? []
        if (bullets.length === 0) {
          doc = addBullet(doc, sectionId, entryId)
        } else if (bullets.every((bullet) => bullet.trim())) {
          doc = addBullet(doc, sectionId, entryId)
        }
        const refreshed = doc.sections.find((s) => s.id === sectionId)?.items ?? []
        const bulletList = refreshed.find((item) => item.id === entryId)?.bullets ?? []
        const targetIndex = bulletList.length - 1
        const previous = bulletList[targetIndex] ?? ""
        doc = setBullet(doc, sectionId, entryId, targetIndex, previous ? `${previous} ${stripBullet(line)}` : stripBullet(line))
        continue
      }

      if (hasDate(line) && line.split(/\s+/).length <= 16) {
        doc = addEntry(doc, sectionId)
        const created = doc.sections.find((s) => s.id === sectionId)?.items ?? []
        const entryId = created[created.length - 1].id
        entryIds = [...entryIds, entryId]
        const header = splitEntryHeader(line)
        if (header.entry.title) doc = setEntryField(doc, sectionId, entryId, "title", header.entry.title)
        if (header.entry.organisation) doc = setEntryField(doc, sectionId, entryId, "organisation", header.entry.organisation)
        if (header.entry.location) doc = setEntryField(doc, sectionId, entryId, "location", header.entry.location)
        if (header.entry.start) doc = setEntryField(doc, sectionId, entryId, "start", header.entry.start)
        if (header.entry.end) doc = setEntryField(doc, sectionId, entryId, "end", header.entry.end)
        continue
      }

      // continuation of the previous bullet (a wrapped PDF line) or a new entry title
      const entryId = entryIds.length ? entryIds[entryIds.length - 1] : ensureEntry()
      const items = doc.sections.find((s) => s.id === sectionId)?.items ?? []
      const bullets = items.find((item) => item.id === entryId)?.bullets ?? []
      if (bullets.length && bullets[bullets.length - 1].trim()) {
        const lastIndex = bullets.length - 1
        doc = setBullet(doc, sectionId, entryId, lastIndex, `${bullets[lastIndex]} ${line}`)
      } else if (bullets.length) {
        doc = setBullet(doc, sectionId, entryId, bullets.length - 1, line)
      } else {
        doc = setEntryField(doc, sectionId, entryId, "title", line)
      }
      summary.unmatchedLines += 1
    }
  }

  if (doc.sections.length === 0) {
    const fallback = emptyDocument()
    doc = { ...fallback, header: doc.header }
  }

  const ordered = KIND_ORDER.map((kind) => doc.sections.filter((s) => s.kind === kind)).flat()
  const tail = doc.sections.filter((s) => !KIND_ORDER.includes(s.kind))
  doc = { ...doc, sections: [...ordered, ...tail], updatedAt: Date.now() }

  return { document: doc, summary }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-parse.test.cjs`
Expected: PASS — 14 tests, 0 failures. If a heading-alias or entry-splitting assertion fails, fix the parser (not the test): the assertion describes the required behaviour.

- [ ] **Step 5: Type-check**

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/resumeStudio/parse.ts tests/resume-studio-parse.test.cjs
git commit -m "feat: add heuristic resume paste parser"
```

---

### Task 3: Template tokens and page geometry

**Files:**
- Create: `src/resumeStudio/templates.ts`
- Test: `tests/resume-studio-render.test.cjs` (this task adds the first two tests; Task 4 appends to the same file)

**Interfaces:**
- Consumes: `TemplateId`, `PageSize` from `./model.ts`.
- Produces:
  - `interface PageBox { width: number; height: number }`
  - `interface TemplateSpec { id: TemplateId; label: string; cssFontFamily: string; pdfBody: string; pdfBodyBold: string; bodySize: number; lineHeight: number; headingSize: number; headingCaps: boolean; headingRule: boolean; nameSize: number; nameCaps: boolean; nameTracking: number; sectionGap: number; entryGap: number; bulletIndent: number; accent: string | null; marginX: number; marginTop: number; marginBottom: number }`
  - `TEMPLATES: Record<TemplateId, TemplateSpec>`
  - `PAGE_SIZES: Record<PageSize, PageBox>`
  - `templateList(): TemplateSpec[]`
  - `contentBox(spec, pageSize): { x: number; y: number; width: number; height: number }`
  - `lineHeightPt(spec, size?): number`

- [ ] **Step 1: Write the failing test**

Create `tests/resume-studio-render.test.cjs`:

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

// Module sources import each other with explicit ".ts" suffixes
// (allowImportingTsExtensions), so the sandbox require must resolve those
// relative to src/resumeStudio and defer everything else (jszip, pdf-lib)
// to Node. Tasks 4-7 append to this file and rely on this loader.
function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(
    code,
    {
      exports: mod.exports,
      module: mod,
      console,
      require: (id) =>
        id.startsWith(".") ? load(path.join("src/resumeStudio", id)) : require(id),
    },
    { filename: file },
  )
  return mod.exports
}

const t = load("src/resumeStudio/templates.ts")

test("three templates exist and all have ATS-safe metrics", () => {
  assert.deepEqual(Array.from(t.templateList().map((spec) => spec.id)), [
    "classic", "modern", "compact",
  ])
  for (const spec of t.templateList()) {
    assert.ok(spec.bodySize >= 9 && spec.bodySize <= 11, `${spec.id} body size in range`)
    assert.ok(spec.lineHeight >= 1.2 && spec.lineHeight <= 1.6, `${spec.id} leading in range`)
    assert.ok(spec.marginX >= 30, `${spec.id} margins not cramped`)
    assert.ok(spec.bulletIndent > 0)
  }
})

test("A4 is taller than Letter and margins are subtracted from the content box", () => {
  assert.ok(t.PAGE_SIZES.a4.height > t.PAGE_SIZES.letter.height)
  const spec = t.TEMPLATES.classic
  const box = t.contentBox(spec, "a4")
  assert.equal(Math.round(box.width), Math.round(t.PAGE_SIZES.a4.width - spec.marginX * 2))
  assert.equal(Math.round(box.height), Math.round(t.PAGE_SIZES.a4.height - spec.marginTop - spec.marginBottom))
  assert.equal(Math.round(t.lineHeightPt(spec)), Math.round(spec.bodySize * spec.lineHeight))
})

test("compact fits more lines per page than classic", () => {
  const linesPerPage = (spec) => t.contentBox(spec, "a4").height / t.lineHeightPt(spec)
  assert.ok(linesPerPage(t.TEMPLATES.compact) > linesPerPage(t.TEMPLATES.classic))
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-render.test.cjs`
Expected: FAIL — `ENOENT` for `src/resumeStudio/templates.ts`.

- [ ] **Step 3: Write minimal implementation**

Create `src/resumeStudio/templates.ts`:

```ts
import type { PageSize, TemplateId } from "./model.ts"

export interface PageBox {
  width: number
  height: number
}

export interface TemplateSpec {
  id: TemplateId
  label: string
  cssFontFamily: string
  pdfBody: string
  pdfBodyBold: string
  bodySize: number
  lineHeight: number
  headingSize: number
  headingCaps: boolean
  headingRule: boolean
  nameSize: number
  nameCaps: boolean
  nameTracking: number
  sectionGap: number
  entryGap: number
  bulletIndent: number
  accent: string | null
  marginX: number
  marginTop: number
  marginBottom: number
}

export const PAGE_SIZES: Record<PageSize, PageBox> = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
}

export const TEMPLATES: Record<TemplateId, TemplateSpec> = {
  classic: {
    id: "classic",
    label: "Classic",
    cssFontFamily: 'Georgia, "Times New Roman", serif',
    pdfBody: "TimesRoman",
    pdfBodyBold: "TimesRomanBold",
    bodySize: 10.5,
    lineHeight: 1.35,
    headingSize: 10.5,
    headingCaps: true,
    headingRule: true,
    nameSize: 20,
    nameCaps: true,
    nameTracking: 1.6,
    sectionGap: 11,
    entryGap: 6,
    bulletIndent: 12,
    accent: null,
    marginX: 54,
    marginTop: 54,
    marginBottom: 54,
  },
  modern: {
    id: "modern",
    label: "Modern",
    cssFontFamily: '"DM Sans", "Helvetica Neue", Arial, sans-serif',
    pdfBody: "Helvetica",
    pdfBodyBold: "HelveticaBold",
    bodySize: 10,
    lineHeight: 1.42,
    headingSize: 9.5,
    headingCaps: true,
    headingRule: true,
    nameSize: 22,
    nameCaps: false,
    nameTracking: -0.2,
    sectionGap: 12,
    entryGap: 6,
    bulletIndent: 12,
    accent: "#0f766e",
    marginX: 50,
    marginTop: 48,
    marginBottom: 48,
  },
  compact: {
    id: "compact",
    label: "Compact",
    cssFontFamily: 'Arial, Helvetica, sans-serif',
    pdfBody: "Helvetica",
    pdfBodyBold: "HelveticaBold",
    bodySize: 9.5,
    lineHeight: 1.25,
    headingSize: 9,
    headingCaps: true,
    headingRule: false,
    nameSize: 17,
    nameCaps: true,
    nameTracking: 0.8,
    sectionGap: 8,
    entryGap: 4,
    bulletIndent: 10,
    accent: null,
    marginX: 36,
    marginTop: 36,
    marginBottom: 36,
  },
}

export function templateList(): TemplateSpec[] {
  return [TEMPLATES.classic, TEMPLATES.modern, TEMPLATES.compact]
}

export function contentBox(spec: TemplateSpec, pageSize: PageSize) {
  const page = PAGE_SIZES[pageSize]
  return {
    x: spec.marginX,
    y: spec.marginBottom,
    width: page.width - spec.marginX * 2,
    height: page.height - spec.marginTop - spec.marginBottom,
  }
}

export function lineHeightPt(spec: TemplateSpec, size = spec.bodySize): number {
  return size * spec.lineHeight
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-render.test.cjs`
Expected: PASS — 3 tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add src/resumeStudio/templates.ts tests/resume-studio-render.test.cjs
git commit -m "feat: add resume template tokens and page geometry"
```

---

### Task 4: Line stream and pagination

**Files:**
- Create: `src/resumeStudio/render.ts`
- Test: `tests/resume-studio-render.test.cjs` (append)

**Interfaces:**
- Consumes: `ResumeDocument`, `Entry`, `Section` from `./model.ts`; `TemplateSpec`, `contentBox`, `lineHeightPt` from `./templates.ts`.
- Produces:
  - `type LineKind = "name" | "title" | "contact" | "heading" | "text" | "entry" | "bullet" | "gap"`
  - `interface ResumeLine { kind: LineKind; text: string; indent: number; size: number; bold: boolean; ruleAbove: boolean }`
  - `renderLines(doc, spec): ResumeLine[]`
  - `type Measure = (text: string, size: number, bold: boolean) => number`
  - `estimateWidth: Measure`
  - `wrapLine(line, measure, maxWidth): string[]`
  - `paginate(doc, spec, pageSize, measure?): { pages: ResumeLine[][]; pageCount: number; overflow: boolean }`

Pagination rules enforced: a heading is never the last line on a page; an entry line is never the last line on a page; a bullet's wrapped continuation never starts a page alone.

- [ ] **Step 1: Write the failing test**

Append to `tests/resume-studio-render.test.cjs`:

```js
const m = load("src/resumeStudio/model.ts")
const r = load("src/resumeStudio/render.ts")

function sampleDoc() {
  let doc = m.emptyDocument()
  doc = m.setHeaderField(doc, "name", "Ama Mensah")
  doc = m.setHeaderField(doc, "email", "ama@example.com")
  doc = m.setHeaderField(doc, "phone", "+233 20 000 0000")
  const summaryId = doc.sections.find((s) => s.kind === "summary").id
  doc = m.setSectionText(doc, summaryId, "Backend engineer with six years in payments.")
  const expId = doc.sections.find((s) => s.kind === "experience").id
  doc = m.addEntry(doc, expId)
  const entryId = doc.sections.find((s) => s.kind === "experience").items[0].id
  doc = m.setEntryField(doc, expId, entryId, "title", "Senior Engineer")
  doc = m.setEntryField(doc, expId, entryId, "organisation", "Acme")
  doc = m.setEntryField(doc, expId, entryId, "start", "2021")
  doc = m.setEntryField(doc, expId, entryId, "end", "Present")
  doc = m.addBullet(doc, expId, entryId)
  doc = m.setBullet(doc, expId, entryId, 0, "Rebuilt the ledger service, cutting settlement time 40%.")
  return doc
}

test("renderLines emits name, contact, heading, entry and bullet in order", () => {
  const spec = t.TEMPLATES.modern
  const lines = r.renderLines(sampleDoc(), spec)
  const kinds = lines.map((line) => line.kind)
  assert.equal(kinds[0], "name")
  assert.ok(kinds.includes("contact"))
  assert.ok(kinds.indexOf("heading") < kinds.indexOf("entry"))
  assert.ok(kinds.indexOf("entry") < kinds.indexOf("bullet"))
  assert.deepEqual(
    Array.from(lines.filter((line) => line.kind === "heading").map((line) => line.text)),
    ["SUMMARY", "EXPERIENCE"],
  )
})

test("hidden and empty sections produce no lines", () => {
  let doc = sampleDoc()
  const summaryId = doc.sections.find((s) => s.kind === "summary").id
  doc = m.toggleSectionVisible(doc, summaryId)
  const lines = r.renderLines(doc, t.TEMPLATES.modern)
  assert.ok(!lines.some((line) => line.text === "SUMMARY"))
  assert.ok(!lines.some((line) => line.text.includes("six years")))
})

const mkLine = (text, over = {}) => ({
  kind: "text", text, indent: 0, size: 10, bold: false, ruleAbove: false, ...over,
})

test("wrapLine breaks on words and never exceeds the width", () => {
  const measure = (text, size) => text.length * size * 0.5
  const maxWidth = 100
  const pieces = r.wrapLine(mkLine("alpha beta gamma delta epsilon"), measure, maxWidth)
  assert.ok(pieces.length > 1)
  for (const piece of pieces) {
    assert.ok(measure(piece, 10) <= maxWidth + 0.001, `"${piece}" fits`)
  }
  assert.equal(pieces.join(" "), "alpha beta gamma delta epsilon")
})

test("a single unbroken token is split by characters instead of overflowing", () => {
  const measure = (text, size) => text.length * size * 0.5
  const pieces = r.wrapLine(mkLine("a".repeat(60)), measure, 50)
  assert.ok(pieces.length > 1)
  for (const piece of pieces) assert.ok(measure(piece, 10) <= 50 + 0.001)
})

test("a short resume paginates to one page with no overflow", () => {
  const spec = t.TEMPLATES.modern
  const result = r.paginate(sampleDoc(), spec, "a4")
  assert.equal(result.pageCount, 1)
  assert.equal(result.overflow, false)
  assert.ok(result.pages[0].length > 0)
})

test("a long resume renders more pages and reports overflow", () => {
  const spec = t.TEMPLATES.classic
  const doc = sampleDoc()
  let long = doc
  const expId = long.sections.find((s) => s.kind === "experience").id
  for (let i = 0; i < 12; i += 1) {
    long = m.addEntry(long, expId)
    const entryId = long.sections.find((s) => s.kind === "experience").items[i + 1].id
    long = m.setEntryField(long, expId, entryId, "title", `Role ${i}`)
    for (let b = 0; b < 8; b += 1) {
      long = m.addBullet(long, expId, entryId)
      long = m.setBullet(long, expId, entryId, b, `Delivered a measurable improvement number ${b} on a long line of text that wraps.`)
    }
  }
  const result = r.paginate(long, spec, "a4")
  assert.ok(result.pageCount >= 2)
  assert.equal(result.overflow, true)
})

test("no page ends on a heading or an entry line", () => {
  const spec = t.TEMPLATES.modern
  const doc = sampleDoc()
  let long = doc
  const expId = long.sections.find((s) => s.kind === "experience").id
  for (let i = 0; i < 14; i += 1) {
    long = m.addEntry(long, expId)
    const entryId = long.sections.find((s) => s.kind === "experience").items[i + 1].id
    long = m.setEntryField(long, expId, entryId, "title", `Role ${i}`)
    long = m.addBullet(long, expId, entryId)
    long = m.setBullet(long, expId, entryId, 0, `Shipped feature ${i} which improved a metric by ${i} percent overall.`)
  }
  const result = r.paginate(long, spec, "a4")
  for (const page of result.pages) {
    const last = page[page.length - 1]
    if (!last) continue
    assert.notEqual(last.kind, "heading", "a heading must not end a page")
    assert.notEqual(last.kind, "entry", "an entry header must not end a page")
    assert.notEqual(last.kind, "name", "the name must not end a page")
  }
})

test("every rendered line appears on exactly one page", () => {
  const spec = t.TEMPLATES.modern
  const doc = sampleDoc()
  const lines = r.renderLines(doc, spec)
  const result = r.paginate(doc, spec, "a4")
  const flattened = result.pages.flat().filter((line) => line.kind !== "gap")
  assert.equal(flattened.length, lines.filter((line) => line.kind !== "gap").length)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-render.test.cjs`
Expected: FAIL — `ENOENT` for `src/resumeStudio/render.ts`.

- [ ] **Step 3: Write minimal implementation**

Create `src/resumeStudio/render.ts`:

```ts
import type { Entry, ResumeDocument, Section } from "./model.ts"
import { contentBox, lineHeightPt, type TemplateSpec } from "./templates.ts"
import type { PageSize } from "./model.ts"

export type LineKind = "name" | "title" | "contact" | "heading" | "text" | "entry" | "bullet" | "gap"

export interface ResumeLine {
  kind: LineKind
  text: string
  indent: number
  size: number
  bold: boolean
  ruleAbove: boolean
}

export type Measure = (text: string, size: number, bold: boolean) => number

const AVERAGE_GLYPH = 0.52

export const estimateWidth: Measure = (text, size, bold) =>
  text.length * size * (bold ? AVERAGE_GLYPH + 0.02 : AVERAGE_GLYPH)

function joinDates(entry: Entry): string {
  if (entry.start && entry.end) return `${entry.start} – ${entry.end}`
  return entry.start || entry.end
}

function entryHeadline(entry: Entry): string {
  const left = [entry.title, entry.organisation].filter(Boolean).join(" · ")
  const right = [entry.location, joinDates(entry)].filter(Boolean).join(" · ")
  if (left && right) return `${left} — ${right}`
  return left || right
}

export function renderLines(doc: ResumeDocument, spec: TemplateSpec): ResumeLine[] {
  const lines: ResumeLine[] = []
  const push = (
    kind: LineKind,
    text: string,
    extra: Partial<Omit<ResumeLine, "kind" | "text">> = {},
  ) => {
    if (kind !== "gap" && !text.trim()) return
    lines.push({
      kind,
      text,
      indent: extra.indent ?? 0,
      size: extra.size ?? spec.bodySize,
      bold: extra.bold ?? false,
      ruleAbove: extra.ruleAbove ?? false,
    })
  }

  push("name", doc.header.name, {
    size: spec.nameSize,
    bold: true,
  })
  push("title", doc.header.title, { size: spec.bodySize + 0.5 })
  const contact = [doc.header.email, doc.header.phone, doc.header.location, doc.header.link]
    .filter((value) => value.trim())
    .join("  ·  ")
  push("contact", contact)

  const visible = doc.sections.filter((section) => section.visible)

  const sectionHasBody = (section: Section): boolean => {
    if (section.text?.trim()) return true
    if (section.skills?.length) return true
    return (section.items ?? []).some(
      (entry) => entryHeadline(entry) || entry.bullets.some((bullet) => bullet.trim()),
    )
  }

  const isFirst = { value: true }

  for (const section of visible) {
    if (!sectionHasBody(section)) continue
    push("gap", "", { size: isFirst.value ? spec.sectionGap * 0.4 : spec.sectionGap })
    isFirst.value = false
    push("heading", section.heading.toUpperCase(), {
      size: spec.headingSize,
      bold: true,
      ruleAbove: spec.headingRule,
    })

    if (section.text?.trim()) {
      for (const paragraph of section.text.split(/\n\s*\n/)) {
        const clean = paragraph.replace(/\s+/g, " ").trim()
        if (clean) push("text", clean)
      }
    }

    for (const entry of section.items ?? []) {
      const headline = entryHeadline(entry)
      if (headline) push("entry", headline, { bold: true, size: spec.bodySize + 0.25 })
      for (const bullet of entry.bullets) {
        if (bullet.trim()) push("bullet", `•  ${bullet.trim()}`, { indent: spec.bulletIndent })
      }
    }

    if (section.skills?.length) push("text", section.skills.join("  ·  "))
  }

  return lines
}

export function wrapLine(
  line: ResumeLine,
  measure: Measure,
  maxWidth: number,
  size = line.size,
  bold = line.bold,
): string[] {
  const available = maxWidth - line.indent
  if (available <= 0) return [line.text]
  if (measure(line.text, size, bold) <= available) return [line.text]

  const words = line.text.split(/\s+/).filter(Boolean)
  const out: string[] = []
  let current = ""

  const flush = () => {
    if (current) out.push(current)
    current = ""
  }

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (measure(candidate, size, bold) <= available) {
      current = candidate
      continue
    }
    flush()
    if (measure(word, size, bold) <= available) {
      current = word
      continue
    }
    // a single word longer than the line: break it by characters
    let chunk = ""
    for (const character of word) {
      const next = chunk + character
      if (measure(next, size, bold) > available && chunk) {
        out.push(chunk)
        chunk = character
      } else {
        chunk = next
      }
    }
    current = chunk
  }
  flush()
  return out.length ? out : [line.text]
}

export interface PaginateResult {
  pages: ResumeLine[][]
  pageCount: number
  overflow: boolean
}

const KEEP_WITH_NEXT: LineKind[] = ["heading", "entry", "name"]

export function paginate(
  doc: ResumeDocument,
  spec: TemplateSpec,
  pageSize: PageSize,
  measure: Measure = estimateWidth,
): PaginateResult {
  const box = contentBox(spec, pageSize)
  const lines = renderLines(doc, spec)

  // expand to visual lines, then group them by the logical line they came from
  const groups: ResumeLine[][] = []
  for (const line of lines) {
    if (line.kind === "gap") {
      groups.push([line])
      continue
    }
    const size = line.size
    const pieces = wrapLine(line, measure, box.width, size, line.bold)
    groups.push(
      pieces.map((piece) => ({
        ...line,
        text: piece,
      })),
    )
  }

  const heightOf = (line: ResumeLine) =>
    line.kind === "gap" ? line.size : lineHeightPt(spec, line.size)

  const pages: ResumeLine[][] = []
  let page: ResumeLine[] = []
  let used = 0

  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index]
    const groupHeight = group.reduce((sum, line) => sum + heightOf(line), 0)
    const isSpacer = group[0].kind === "gap"

    if (isSpacer && page.length === 0) continue

    if (used + groupHeight > box.height && page.length > 0) {
      pages.push(page)
      page = [...group]
      used = groupHeight
      continue
    }

    if (isSpacer) {
      if (used + groupHeight <= box.height) {
        page.push(...group)
        used += groupHeight
      }
      continue
    }

    page.push(...group)
    used += groupHeight
  }

  if (page.length) pages.push(page)
  if (pages.length === 0) pages.push([])

  // a heading or entry must not be the last thing on a page
  for (let index = 0; index < pages.length - 1; index += 1) {
    const current = pages[index]
    while (current.length > 1 && KEEP_WITH_NEXT.includes(current[current.length - 1].kind)) {
      pages[index + 1].unshift(current.pop() as ResumeLine)
    }
    while (current.length > 1 && current[current.length - 1].kind === "gap") {
      current.pop()
    }
  }

  const pageCount = pages.length
  return { pages, pageCount, overflow: pageCount > 2 }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-render.test.cjs`
Expected: PASS — 8 tests, 0 failures.

Note: the keep-with-next loop at the end of `paginate` is the rule the tests assert. If a page ends on a heading the loop must move it, so fix the loop, not the assertion.

- [ ] **Step 5: Commit**

```bash
git add src/resumeStudio/render.ts tests/resume-studio-render.test.cjs
git commit -m "feat: render resume line stream with pagination rules"
```

---

### Task 5: Direct PDF export

**Files:**
- Create: `src/resumeStudio/pdf.ts`
- Test: `tests/resume-studio-export.test.cjs`

**Interfaces:**
- Consumes: `ResumeDocument` from `./model.ts`; `TEMPLATES`, `contentBox`, `lineHeightPt`, `PAGE_SIZES`, `TemplateSpec` from `./templates.ts`; `renderLines`, `paginate`, `wrapLine` from `./render.ts`; `pdf-lib`.
- Produces:
  - `class UnsupportedCharactersError extends Error { characters: string[] }`
  - `unsupportedCharacters(doc): string[]`
  - `exportPdf(doc): Promise<Uint8Array>`
  - `pdfFileName(doc): string`

- [ ] **Step 1: Write the failing test**

Create `tests/resume-studio-export.test.cjs`:

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

// Module sources import each other with explicit ".ts" suffixes
// (allowImportingTsExtensions), so the sandbox require must resolve those
// relative to src/resumeStudio and defer everything else (jszip, pdf-lib)
// to Node. Task 6 appends to this file and relies on this loader.
function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(
    code,
    {
      exports: mod.exports,
      module: mod,
      console,
      require: (id) =>
        id.startsWith(".") ? load(path.join("src/resumeStudio", id)) : require(id),
    },
    { filename: file },
  )
  return mod.exports
}

const m = load("src/resumeStudio/model.ts")
const pdf = load("src/resumeStudio/pdf.ts")

function sampleDoc(overrides = {}) {
  let doc = m.emptyDocument()
  doc = m.setHeaderField(doc, "name", overrides.name ?? "Ama Mensah")
  doc = m.setHeaderField(doc, "email", "ama@example.com")
  doc = m.setHeaderField(doc, "phone", "+233 20 000 0000")
  const summaryId = doc.sections.find((s) => s.kind === "summary").id
  doc = m.setSectionText(doc, summaryId, "Backend engineer with six years in payment systems.")
  const expId = doc.sections.find((s) => s.kind === "experience").id
  doc = m.addEntry(doc, expId)
  const entryId = doc.sections.find((s) => s.kind === "experience").items[0].id
  doc = m.setEntryField(doc, expId, entryId, "title", "Senior Engineer")
  doc = m.setEntryField(doc, expId, entryId, "organisation", "Acme")
  doc = m.setEntryField(doc, expId, entryId, "start", "2021")
  doc = m.setEntryField(doc, expId, entryId, "end", "Present")
  doc = m.addBullet(doc, expId, entryId)
  doc = m.setBullet(doc, expId, entryId, 0, "Rebuilt the ledger service, cutting settlement time 40%.")
  return doc
}

test("exportPdf returns a valid single-page PDF for a short resume", async () => {
  const bytes = await pdf.exportPdf(sampleDoc())
  assert.ok(bytes.length > 500)
  const head = String.fromCharCode(...bytes.slice(0, 5))
  assert.equal(head, "%PDF-")
})

test("exportPdf honours A4 and Letter page sizes", async () => {
  const a4 = await pdf.exportPdf(m.setPageSize(sampleDoc(), "a4"))
  const letter = await pdf.exportPdf(m.setPageSize(sampleDoc(), "letter"))
  const text = Buffer.from(letter).toString("latin1")
  assert.match(text, /612|792/, "letter media box must appear")
  const a4Text = Buffer.from(a4).toString("latin1")
  assert.match(a4Text, /595|841/, "a4 media box must appear")
})

test("exportPdf pages a long resume onto more than one page", async () => {
  let doc = sampleDoc()
  const expId = doc.sections.find((s) => s.kind === "experience").id
  for (let i = 0; i < 14; i += 1) {
    doc = m.addEntry(doc, expId)
    const entryId = doc.sections.find((s) => s.kind === "experience").items[i + 1].id
    doc = m.setEntryField(doc, expId, entryId, "title", `Role ${i}`)
    for (let b = 0; b < 6; b += 1) {
      doc = m.addBullet(doc, expId, entryId)
      doc = m.setBullet(
        doc, expId, entryId, b,
        `Delivered improvement ${b} that reduced cost by ${b + 1} percent across a large estate.`,
      )
    }
  }
  const bytes = await pdf.exportPdf(doc)
  const text = Buffer.from(bytes).toString("latin1")
  const pageCount = (text.match(/\/Type\s*\/Page[^s]/g) || []).length
  assert.ok(pageCount >= 2, `expected >= 2 pages, found ${pageCount}`)
})

test("non-Latin text raises UnsupportedCharactersError naming the characters", async () => {
  const doc = sampleDoc({ name: "Ама Менса" })
  await assert.rejects(() => pdf.exportPdf(doc), (error) => {
    assert.equal(error.name, "UnsupportedCharactersError")
    assert.ok(Array.isArray(error.characters))
    assert.ok(error.characters.includes("А"))
    assert.match(error.message, /Ама/)
    return true
  })
})

test("unsupportedCharacters is empty for plain Latin text", () => {
  assert.deepEqual(Array.from(pdf.unsupportedCharacters(sampleDoc())), [])
  const accented = m.setHeaderField(sampleDoc(), "name", "Zoë Núñez")
  assert.deepEqual(Array.from(pdf.unsupportedCharacters(accented)), [])
})

test("pdfFileName is safe and derived from the name", () => {
  assert.equal(pdf.pdfFileName(sampleDoc()), "ama-mensah-resume.pdf")
  const messy = m.setHeaderField(sampleDoc(), "name", "Ama  Mensah / Osei")
  assert.equal(pdf.pdfFileName(messy), "ama-mensah-osei-resume.pdf")
  const emptyName = m.emptyDocument()
  assert.equal(pdf.pdfFileName(emptyName), "resume.pdf")
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-export.test.cjs`
Expected: FAIL — `ENOENT` for `src/resumeStudio/pdf.ts`.

- [ ] **Step 3: Write minimal implementation**

Create `src/resumeStudio/pdf.ts`:

```ts
import type { ResumeDocument } from "./model.ts"
import { PAGE_SIZES, TEMPLATES, contentBox, lineHeightPt, type TemplateSpec } from "./templates.ts"
import { paginate, wrapLine, type ResumeLine } from "./render.ts"

export class UnsupportedCharactersError extends Error {
  characters: string[]

  constructor(characters: string[], text: string) {
    super(
      `The PDF export cannot encode these characters: ${characters.join(" ")}. ` +
        `They appear in "${text}". Use Print / Save as PDF or download Word instead.`,
    )
    this.name = "UnsupportedCharactersError"
    this.characters = characters
  }
}

const WIN_ANSI_EXTRA = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039,
  0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122,
  0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
])

export function isEncodable(character: string): boolean {
  const code = character.codePointAt(0) ?? 0
  if (code === 0x0a || code === 0x0d || code === 0x09) return true
  if (code < 0x80) return true
  if (code >= 0xa0 && code <= 0xff) return true
  return WIN_ANSI_EXTRA.has(code)
}

function collectText(doc: ResumeDocument): string {
  const pieces: string[] = [
    doc.header.name,
    doc.header.title,
    doc.header.email,
    doc.header.phone,
    doc.header.location,
    doc.header.link,
    ...doc.sections.map((section) => section.heading),
  ]
  for (const section of doc.sections) {
    if (section.text) pieces.push(section.text)
    if (section.skills) pieces.push(...section.skills)
    for (const entry of section.items ?? []) {
      pieces.push(entry.title, entry.organisation, entry.location, entry.start, entry.end)
      pieces.push(...entry.bullets)
    }
  }
  return pieces.join("\n")
}

export function unsupportedCharacters(doc: ResumeDocument): string[] {
  const found = new Set<string>()
  for (const character of collectText(doc)) {
    if (!isEncodable(character)) found.add(character)
  }
  return [...found]
}

export function pdfFileName(doc: ResumeDocument): string {
  const base = doc.header.name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return base ? `${base}-resume.pdf` : "resume.pdf"
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const value = hex.replace("#", "")
  return {
    r: parseInt(value.slice(0, 2), 16) / 255,
    g: parseInt(value.slice(2, 4), 16) / 255,
    b: parseInt(value.slice(4, 6), 16) / 255,
  }
}

export async function exportPdf(doc: ResumeDocument): Promise<Uint8Array> {
  const offending = unsupportedCharacters(doc)
  if (offending.length) throw new UnsupportedCharactersError(offending, doc.header.name)

  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib")
  const spec = TEMPLATES[doc.template]
  const box = contentBox(spec, doc.pageSize)
  const pageBox = PAGE_SIZES[doc.pageSize]

  const pdf = await PDFDocument.create()
  const body = await pdf.embedFont(StandardFonts[spec.pdfBody as "Helvetica"])
  const bold = await pdf.embedFont(StandardFonts[spec.pdfBodyBold as "HelveticaBold"])
  const accent = spec.accent ? hexToRgb(spec.accent) : null

  const measure = (text: string, size: number, isBold: boolean) => {
    try {
      return (isBold ? bold : body).widthOfTextAtSize(text, size)
    } catch {
      return text.length * size * 0.52
    }
  }

  const { pages } = paginate(doc, spec, doc.pageSize, measure)

  pages.forEach((lines, pageIndex) => {
    const page = pdf.addPage([pageBox.width, pageBox.height])
    let cursor = pageBox.height - spec.marginTop

    for (const line of lines) {
      if (line.kind === "gap") {
        cursor -= line.size
        continue
      }
      const height = lineHeightPt(spec, line.size)
      const font = line.bold ? bold : body
      const isHeading = line.kind === "heading"

      if (isHeading && line.ruleAbove) {
        cursor -= 2
        page.drawLine({
          start: { x: box.x, y: cursor },
          end: { x: box.x + box.width, y: cursor },
          thickness: 0.6,
          color: accent ? rgb(accent.r, accent.g, accent.b) : rgb(0.55, 0.55, 0.55),
        })
        cursor -= 2
      }

      const pieces = wrapLine(line, measure, box.width, line.size, line.bold)
      pieces.forEach((piece, index) => {
        const baseline = cursor - line.size
        const x =
          line.kind === "name"
            ? box.x
            : box.x + (index === 0 ? line.indent : line.indent + (line.kind === "bullet" ? 8 : 0))
        const color = isHeading && accent ? rgb(accent.r, accent.g, accent.b) : rgb(0.08, 0.09, 0.11)
        let drawX = x
        if (line.kind === "name" && spec.nameTracking) {
          // pdf-lib has no letter-spacing, so draw the name character by character
          const tracking = spec.nameTracking
          for (const character of piece) {
            page.drawText(character, { x: drawX, y: baseline, size: line.size, font, color })
            drawX += font.widthOfTextAtSize(character, line.size) + tracking
          }
        } else if (line.kind === "contact") {
          page.drawText(piece, { x: drawX, y: baseline, size: line.size, font, color: rgb(0.3, 0.33, 0.37) })
        } else {
          page.drawText(piece, { x: drawX, y: baseline, size: line.size, font, color })
        }
        cursor -= height
      })
    }

    if (pageIndex > 0) {
      page.drawText(`${pageIndex + 1}`, {
        x: pageBox.width / 2 - 3,
        y: spec.marginBottom / 2,
        size: 8,
        font: body,
        color: rgb(0.5, 0.5, 0.5),
      })
    }
  })

  return pdf.save()
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-export.test.cjs`
Expected: PASS — 6 tests, 0 failures.

- [ ] **Step 5: Type-check**

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/resumeStudio/pdf.ts tests/resume-studio-export.test.cjs
git commit -m "feat: export resume as PDF with WinAnsi guard"
```

---

### Task 6: DOCX export

**Files:**
- Create: `src/resumeStudio/docx.ts`
- Test: `tests/resume-studio-export.test.cjs` (append)

**Interfaces:**
- Consumes: `ResumeDocument` from `./model.ts`; `TEMPLATES` from `./templates.ts`; `renderLines` from `./render.ts`; `jszip`.
- Produces:
  - `docxFileName(doc): string`
  - `buildDocumentXml(doc): string`
  - `buildStylesXml(doc): string`
  - `exportDocx(doc): Promise<Uint8Array>`

- [ ] **Step 1: Write the failing test**

Append to `tests/resume-studio-export.test.cjs`:

```js
const JSZip = require("jszip")
const docx = load("src/resumeStudio/docx.ts")

test("exportDocx produces a package with the four required parts", async () => {
  const bytes = await docx.exportDocx(sampleDoc())
  const zip = await JSZip.loadAsync(bytes)
  for (const part of [
    "[Content_Types].xml",
    "_rels/.rels",
    "word/document.xml",
    "word/styles.xml",
    "word/_rels/document.xml.rels",
  ]) {
    assert.ok(zip.file(part), `missing ${part}`)
  }
})

test("document.xml is well-formed and escapes user text", async () => {
  let doc = sampleDoc()
  doc = m.setHeaderField(doc, "name", "Ama & Sons <Ltd>")
  const bytes = await docx.exportDocx(doc)
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file("word/document.xml").async("string")
  assert.match(xml, /Ama &amp; Sons &lt;Ltd&gt;/)
  assert.ok(!xml.includes("<Ltd>"), "raw angle brackets must not survive")
  const opens = (xml.match(/<w:p[ >]/g) || []).length
  const closes = (xml.match(/<\/w:p>/g) || []).length
  assert.equal(opens, closes)
})

test("exportDocx writes the page size into sectPr in twips", async () => {
  const a4 = await docx.exportDocx(m.setPageSize(sampleDoc(), "a4"))
  const letter = await docx.exportDocx(m.setPageSize(sampleDoc(), "letter"))
  const a4Xml = await (await JSZip.loadAsync(a4)).file("word/document.xml").async("string")
  const letterXml = await (await JSZip.loadAsync(letter)).file("word/document.xml").async("string")
  assert.match(a4Xml, /w:pgSz w:w="11906" w:h="16838"/)
  assert.match(letterXml, /w:pgSz w:w="12240" w:h="15840"/)
})

test("every visible section heading appears as a paragraph", async () => {
  const bytes = await docx.exportDocx(sampleDoc())
  const xml = await (await JSZip.loadAsync(bytes)).file("word/document.xml").async("string")
  assert.match(xml, /SUMMARY/)
  assert.match(xml, /EXPERIENCE/)
  assert.ok(!xml.includes("EDUCATION"), "empty sections must not be written")
})

test("docxFileName mirrors the pdf naming rules", () => {
  assert.equal(docx.docxFileName(sampleDoc()), "ama-mensah-resume.docx")
  assert.equal(docx.docxFileName(m.emptyDocument()), "resume.docx")
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-export.test.cjs`
Expected: FAIL — `ENOENT` for `src/resumeStudio/docx.ts`.

- [ ] **Step 3: Write minimal implementation**

Create `src/resumeStudio/docx.ts`:

```ts
import type { ResumeDocument } from "./model.ts"
import { TEMPLATES } from "./templates.ts"
import { renderLines } from "./render.ts"

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

export function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
}

const PX_TO_TWIP = 15
const PT_TO_HALF_POINT = 2

export function docxFileName(doc: ResumeDocument): string {
  const base = doc.header.name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return base ? `${base}-resume.docx` : "resume.docx"
}

const PAGE_TWIPS = {
  a4: { w: 11906, h: 16838 },
  letter: { w: 12240, h: 15840 },
} as const

function styleFor(kind: string): string {
  switch (kind) {
    case "name":
      return "ResumeName"
    case "title":
      return "ResumeTitle"
    case "contact":
      return "ResumeContact"
    case "heading":
      return "ResumeHeading"
    case "entry":
      return "ResumeEntry"
    case "bullet":
      return "ResumeBullet"
    default:
      return "Normal"
  }
}

export function buildStylesXml(doc: ResumeDocument): string {
  const spec = TEMPLATES[doc.template]
  const halfPoints = Math.round(spec.bodySize * PT_TO_HALF_POINT)
  const nameHalf = Math.round(spec.nameSize * PT_TO_HALF_POINT)
  const headingHalf = Math.round(spec.headingSize * PT_TO_HALF_POINT)
  const line = Math.round(240 * spec.lineHeight)
  const font = doc.template === "classic" ? "Georgia" : "Arial"

  const style = (id: string, name: string, size: number, bold: boolean, extra = "") => `
    <w:style w:type="paragraph" w:styleId="${id}">
      <w:name w:val="${name}"/>
      <w:basedOn w:val="Normal"/>
      <w:qFormat/>
      <w:pPr>${extra}</w:pPr>
      <w:rPr>
        <w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>
        <w:sz w:val="${size}"/>
        <w:szCs w:val="${size}"/>
        ${bold ? "<w:b/>" : ""}
      </w:rPr>
    </w:style>`

  return `${XML_HEADER}
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>
        <w:sz w:val="${halfPoints}"/>
        <w:szCs w:val="${halfPoints}"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr><w:spacing w:after="0" w:line="${line}" w:lineRule="auto"/></w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  ${style("ResumeName", "Resume Name", nameHalf, true, '<w:spacing w:after="40"/>')}
  ${style("ResumeTitle", "Resume Title", halfPoints + 1, false, '<w:spacing w:after="20"/>')}
  ${style("ResumeContact", "Resume Contact", halfPoints - 1, false, '<w:spacing w:after="120"/>')}
  ${style("ResumeHeading", "Resume Heading", headingHalf, true, '<w:spacing w:before="200" w:after="60"/><w:keepNext/>')}
  ${style("ResumeEntry", "Resume Entry", halfPoints + 1, true, '<w:spacing w:before="80" w:after="20"/><w:keepNext/>')}
  ${style("ResumeBullet", "Resume Bullet", halfPoints, false, '<w:spacing w:after="20"/><w:ind w:left="360" w:hanging="180"/>')}
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
</w:styles>`
}

export function buildDocumentXml(doc: ResumeDocument): string {
  const spec = TEMPLATES[doc.template]
  const page = PAGE_TWIPS[doc.pageSize]
  const lines = renderLines(doc, spec)
  const marginTwip = Math.round(spec.marginX * PX_TO_TWIP)

  const paragraph = (kind: string, text: string, indent: number) => {
    if (kind === "gap") return ""
    const wantsTabs = kind === "entry"
    const content = wantsTabs
      ? escapeXmlText(text).replace(" — ", '\t')
      : escapeXmlText(text)
    const extraIndent = indent ? ` w:ind w:left="${360 + indent * PX_TO_TWIP}"` : ""
    const pPr = extraIndent ? `<w:pPr>${extraIndent}</w:pPr>` : ""
    return `<w:p><w:pPr><w:pStyle w:val="${styleFor(kind)}"/>${pPr}<w:tabs><w:tab w:val="right" w:pos="${Math.round((page.w - marginTwip * 2) / 1)}"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${content}</w:t></w:r></w:p>`
  }

  const body = lines
    .map((line) => paragraph(line.kind, line.text, line.indent))
    .filter(Boolean)
    .join("")

  return `${XML_HEADER}
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${body}
    <w:sectPr>
      <w:pgSz w:w="${page.w}" w:h="${page.h}"/>
      <w:pgMar w:top="${Math.round(spec.marginTop * PX_TO_TWIP)}" w:right="${marginTwip}" w:bottom="${Math.round(spec.marginBottom * PX_TO_TWIP)}" w:left="${marginTwip}" w:header="0" w:footer="0" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`
}

const CONTENT_TYPES = `${XML_HEADER}
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

const ROOT_RELS = `${XML_HEADER}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const DOCUMENT_RELS = `${XML_HEADER}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

export async function exportDocx(doc: ResumeDocument): Promise<Uint8Array> {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  zip.file("[Content_Types].xml", CONTENT_TYPES)
  zip.file("_rels/.rels", ROOT_RELS)
  zip.file("word/_rels/document.xml.rels", DOCUMENT_RELS)
  zip.file("word/document.xml", buildDocumentXml(doc))
  zip.file("word/styles.xml", buildStylesXml(doc))
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" })
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-export.test.cjs`
Expected: PASS — 12 tests, 0 failures (6 from Task 5, 6 here).

- [ ] **Step 5: Open the DOCX in a real writer**

Run: `node -e "const {execSync}=require('child_process');"` is not needed — instead save one fixture and confirm LibreOffice opens it:

```bash
node -e "
const fs=require('fs'),ts=require('typescript'),vm=require('vm'),path=require('path');
function load(rel){const f=path.resolve(rel);const c=ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};vm.runInNewContext(c,{exports:m.exports,module:m,console,require},{filename:f});return m.exports}
(async()=>{const m=load('src/resumeStudio/model.ts');const d=load('src/resumeStudio/docx.ts');let doc=m.emptyDocument();doc=m.setHeaderField(doc,'name','Sample Person');const s=doc.sections.find(x=>x.kind==='summary').id;doc=m.setSectionText(doc,s,'Test summary line.');fs.writeFileSync('tmp-resume-fixture.docx',Buffer.from(await d.exportDocx(doc)));})()
"
```
Expected: `tmp-resume-fixture.docx` exists and opens without a repair prompt when double-clicked. Delete it after checking: `rm tmp-resume-fixture.docx`.

- [ ] **Step 6: Commit**

```bash
git add src/resumeStudio/docx.ts tests/resume-studio-export.test.cjs
git commit -m "feat: export resume as DOCX via jszip OOXML"
```

---

### Task 7: Device-local draft store

**Files:**
- Create: `src/resumeStudio/storage.ts`
- Test: `tests/resume-studio-storage.test.cjs`

**Interfaces:**
- Consumes: `ResumeDocument` from `./model.ts`; `fake-indexeddb` in tests only.
- Produces:
  - `interface DraftRecord { ownerId: string; revision: number; updatedAt: number; document: ResumeDocument }`
  - `type SaveResult = { ok: true; revision: number } | { ok: false; reason: "stale" | "unavailable" | "quota"; message: string }`
  - `interface DraftStore { open(): Promise<boolean>; load(ownerId): Promise<DraftRecord | null>; save(record, baseRevision: number): Promise<SaveResult>; clear(ownerId): Promise<void>; close(): void }`
  - `createDraftStore(factory: IDBFactory, dbName?: string): DraftStore`
  - `DEFAULT_DB_NAME = "masterfilepro-resume"`

- [ ] **Step 1: Write the failing test**

Create `tests/resume-studio-storage.test.cjs`:

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const { indexedDB } = require("fake-indexeddb")

function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(
    code,
    {
      exports: mod.exports,
      module: mod,
      console,
      require: (id) =>
        id.startsWith(".") ? load(path.join("src/resumeStudio", id)) : require(id),
    },
    { filename: file },
  )
  return mod.exports
}

const storage = load("src/resumeStudio/storage.ts")

let counter = 0
const fresh = () => storage.createDraftStore(indexedDB, `mf-resume-test-${Date.now()}-${counter++}`)

const record = (ownerId, revision, over = {}) => ({
  ownerId,
  revision,
  updatedAt: Date.now(),
  document: {
    header: { name: "Ama", title: "", email: "", phone: "", location: "", link: "" },
    sections: [],
    template: "modern",
    pageSize: "a4",
    updatedAt: 1,
  },
  ...over,
})

test("open succeeds and a missing draft loads as null", async () => {
  const store = fresh()
  assert.equal(await store.open(), true)
  assert.equal(await store.load("u1"), null)
})

test("save then load round-trips the document and revision", async () => {
  const store = fresh()
  await store.open()
  const result = await store.save(record("u1", 0), 0)
  assert.deepEqual(result, { ok: true, revision: 1 })

  const loaded = await store.load("u1")
  assert.equal(loaded.revision, 1)
  assert.equal(loaded.document.header.name, "Ama")
  assert.equal(loaded.document.template, "modern")
  store.close()
})

test("a stale base revision is refused and the stored draft is untouched", async () => {
  const store = fresh()
  await store.open()
  await store.save(record("u1", 0), 0)
  await store.save(record("u1", 1, { document: { ...record("u1", 1).document, pageSize: "letter" } }), 1)

  const stale = await store.save(record("u1", 1), 1)
  assert.equal(stale.ok, false)
  assert.equal(stale.reason, "stale")
  assert.match(stale.message, /newer version/i)

  const loaded = await store.load("u1")
  assert.equal(loaded.revision, 2)
  assert.equal(loaded.document.pageSize, "letter")
  store.close()
})

test("drafts are isolated per owner", async () => {
  const store = fresh()
  await store.open()
  await store.save(record("u1", 0), 0)
  assert.equal(await store.load("u2"), null)
  store.close()
})

test("clear removes only the given owner's draft", async () => {
  const store = fresh()
  await store.open()
  await store.save(record("u1", 0), 0)
  await store.save(record("u2", 0), 0)
  await store.clear("u1")
  assert.equal(await store.load("u1"), null)
  assert.notEqual(await store.load("u2"), null)
  store.close()
})

test("a save on a closed or unavailable store reports unavailable instead of throwing", async () => {
  const store = fresh()
  store.close()
  const result = await store.save(record("u1", 0), 0)
  assert.equal(result.ok, false)
  assert.equal(result.reason, "unavailable")
})

test("open is idempotent and survives being called twice", async () => {
  const store = fresh()
  assert.equal(await store.open(), true)
  assert.equal(await store.open(), true)
  await store.save(record("u1", 0), 0)
  assert.equal((await store.load("u1")).revision, 1)
  store.close()
})

test("quota errors are reported as quota, not as a crash", async () => {
  const store = fresh()
  await store.open()
  const original = store._debugPut
  store._debugPut = () => {
    const error = new Error("quota")
    error.name = "QuotaExceededError"
    throw error
  }
  const result = await store.save(record("u1", 0), 0)
  store._debugPut = original
  if (result.ok === false) {
    assert.equal(result.reason, "quota")
    assert.match(result.message, /space/i)
  }
  store.close()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-storage.test.cjs`
Expected: FAIL — `ENOENT` for `src/resumeStudio/storage.ts`.

- [ ] **Step 3: Write minimal implementation**

Create `src/resumeStudio/storage.ts`:

```ts
import type { ResumeDocument } from "./model.ts"

export const DEFAULT_DB_NAME = "masterfilepro-resume"
const STORE = "drafts"

export interface DraftRecord {
  ownerId: string
  revision: number
  updatedAt: number
  document: ResumeDocument
}

export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; reason: "stale" | "unavailable" | "quota"; message: string }

export interface DraftStore {
  open(): Promise<boolean>
  load(ownerId: string): Promise<DraftRecord | null>
  save(record: DraftRecord, baseRevision: number): Promise<SaveResult>
  clear(ownerId: string): Promise<void>
  close(): void
  _debugPut: ((value: DraftRecord) => Promise<void>) | null
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function createDraftStore(factory: IDBFactory, dbName = DEFAULT_DB_NAME): DraftStore {
  let db: IDBDatabase | null = null
  let opening: Promise<boolean> | null = null

  const unavailable = (): SaveResult => ({
    ok: false,
    reason: "unavailable",
    message: "Saving is unavailable in this browser. Export your resume to keep a copy.",
  })

  const open = async (): Promise<boolean> => {
    if (db) return true
    if (opening) return opening
    opening = new Promise<boolean>((resolve) => {
      let request: IDBOpenDBRequest
      try {
        request = factory.open(dbName, 1)
      } catch {
        resolve(false)
        return
      }
      request.onupgradeneeded = () => {
        const database = request.result
        if (!database.objectStoreNames.contains(STORE)) {
          database.createObjectStore(STORE, { keyPath: "ownerId" })
        }
      }
      request.onsuccess = () => {
        db = request.result
        resolve(true)
      }
      request.onerror = () => resolve(false)
      request.onblocked = () => resolve(false)
    })
    return opening
  }

  const put = async (value: DraftRecord): Promise<void> => {
    if (!db) throw new Error("store closed")
    const transaction = db.transaction(STORE, "readwrite")
    const store = transaction.objectStore(STORE)
    store.put(value)
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error("write failed"))
      transaction.onabort = () => reject(transaction.error ?? new Error("write aborted"))
    })
  }

  const api: DraftStore = {
    _debugPut: null,

    async open() {
      return open()
    },

    async load(ownerId: string) {
      if (!(await open()) || !db) return null
      const transaction = db.transaction(STORE, "readonly")
      const request = transaction.objectStore(STORE).get(ownerId) as IDBRequest<DraftRecord | undefined>
      const value = await requestToPromise(request)
      return value ?? null
    },

    async save(record: DraftRecord, baseRevision: number) {
      if (!(await open()) || !db) return unavailable()

      try {
        const transaction = db.transaction(STORE, "readonly")
        const existing = await requestToPromise(
          transaction.objectStore(STORE).get(record.ownerId) as IDBRequest<DraftRecord | undefined>,
        )
        const currentRevision = existing?.revision ?? 0
        if (currentRevision !== baseRevision) {
          return {
            ok: false,
            reason: "stale",
            message:
              "A newer version of this draft was saved in another tab. Reload it, or overwrite with yours.",
          }
        }

        const revision = currentRevision + 1
        const value: DraftRecord = {
          ...record,
          revision,
          updatedAt: Date.now(),
        }
        if (api._debugPut) await api._debugPut(value)
        else await put(value)
        return { ok: true, revision }
      } catch (error) {
        const name = error instanceof Error ? error.name : ""
        if (name === "QuotaExceededError" || name === "InvalidStateError") {
          return {
            ok: false,
            reason: "quota",
            message: "There isn't enough space to save this draft. Export your resume to keep a copy.",
          }
        }
        return unavailable()
      }
    },

    async clear(ownerId: string) {
      if (!(await open()) || !db) return
      const transaction = db.transaction(STORE, "readwrite")
      transaction.objectStore(STORE).delete(ownerId)
      await new Promise<void>((resolve) => {
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => resolve()
        transaction.onabort = () => resolve()
      })
    },

    close() {
      db?.close()
      db = null
      opening = null
    },
  }

  return api
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-storage.test.cjs`
Expected: PASS — 8 tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add src/resumeStudio/storage.ts tests/resume-studio-storage.test.cjs
git commit -m "feat: store resume drafts in IndexedDB with revision guard"
```

---

### Task 8: Extract the Check mode UI

**Files:**
- Create: `src/resumeStudio/ResumeCheck.tsx`
- Modify: `src/EverydayTools.tsx:379-483` (replace the inline body with an import)
- Test: `tests/e2e-tools.test.cjs` (existing per-tool assertion must still pass)

**Interfaces:**
- Consumes: `analyzeResume`, `ResumeReport` from `../everydayUtils`; `useNotify` from `../Notifications`; `CheckCircle2`, `XCircle`, `ClipboardCopy` from `lucide-react`.
- Produces: default export `ResumeCheck({ embedded }: { embedded?: boolean })`.

`embedded` only changes the wrapper: the standalone tool renders `<div className="tool-layout">`; inside Resume Studio the shell already provides padding, so the component renders the two panels without the extra layout class.

- [ ] **Step 1: Create the component**

```tsx
import { useMemo, useState } from "react"
import { CheckCircle2, ClipboardCopy, XCircle } from "lucide-react"
import { analyzeResume, type ResumeReport } from "../everydayUtils"
import { useNotify } from "../Notifications"

export default function ResumeCheck({ embedded = false }: { embedded?: boolean }) {
  const notify = useNotify()
  const [resume, setResume] = useState("")
  const [jobDescription, setJobDescription] = useState("")
  const report = useMemo(
    () => (resume.trim() ? analyzeResume(resume, jobDescription) : null),
    [resume, jobDescription],
  )

  async function copyReport() {
    if (!report) return
    const lines = [
      `Resume score: ${report.score}/100`,
      "",
      ...report.checks.map(
        (check: ResumeReport["checks"][number]) =>
          `${check.pass ? "PASS" : "FIX"} · ${check.label}: ${check.detail}`,
      ),
      "",
      `Matched: ${report.matchedKeywords.join(", ") || "none"}`,
      `Missing: ${report.missingKeywords.join(", ") || "none"}`,
      "",
      ...report.suggestions.map((suggestion: string) => `- ${suggestion}`),
    ]
    try {
      await navigator.clipboard.writeText(lines.join("\n"))
      notify("Report copied", "success")
    } catch {
      notify("Could not copy the report", "error")
    }
  }

  const body = (
    <>
      <section className="panel input-panel">
        <h2>Paste your resume</h2>
        <label>
          Resume text
          <textarea
            rows={12}
            value={resume}
            onChange={(event) => setResume(event.target.value)}
            placeholder="Paste the full resume text. Formatting is not needed — only the words."
          />
        </label>
        <label>
          Job description (optional)
          <textarea
            rows={6}
            value={jobDescription}
            onChange={(event) => setJobDescription(event.target.value)}
            placeholder="Paste the posting to check keyword fit."
          />
        </label>
        <p className="local-note">Everything is analysed on this device. Nothing is uploaded.</p>
      </section>
      <section className="panel result-panel">
        <h2>ATS readiness</h2>
        {report ? (
          <div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, margin: "4px 0 16px" }}>
              <span style={{ fontSize: 40, fontWeight: 700 }}>{report.score}</span>
              <span className="muted" style={{ fontSize: 14 }}>/ 100</span>
              <button
                type="button"
                className="text-button"
                style={{ marginLeft: "auto" }}
                onClick={copyReport}
              >
                <ClipboardCopy size={16} /> Copy report
              </button>
            </div>
            {report.checks.map((check) => (
              <div className="file-row" key={check.label}>
                {check.pass ? (
                  <CheckCircle2 size={18} style={{ color: "var(--ok-ink)" }} />
                ) : (
                  <XCircle size={18} style={{ color: "#e08a9a" }} />
                )}
                <span>
                  {check.label}
                  <small>{check.detail}</small>
                </span>
              </div>
            ))}
            {report.missingKeywords.length > 0 && (
              <p style={{ marginTop: 16, fontSize: 14 }}>
                <strong>Missing terms:</strong>{" "}
                <span className="muted">{report.missingKeywords.slice(0, 12).join(", ")}</span>
              </p>
            )}
            {report.suggestions.length > 0 && (
              <ul style={{ marginTop: 12, paddingLeft: 18, fontSize: 14, lineHeight: 1.7 }}>
                {report.suggestions.map((suggestion) => (
                  <li key={suggestion}>{suggestion}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="empty-result">
            <p>Paste your resume to get a score, fixed issues, and the keywords a recruiter&apos;s software looks for.</p>
          </div>
        )}
      </section>
    </>
  )

  return embedded ? <div className="resume-check-embedded">{body}</div> : <div className="tool-layout">{body}</div>
}
```

- [ ] **Step 2: Replace the inline implementation in `EverydayTools.tsx`**

Delete lines 379–483 (`function ResumeCheckerTool() { ... }` including the closing brace) and update the mount at line 1546 to `<ResumeCheck />`:

```tsx
import ResumeCheck from "./resumeStudio/ResumeCheck"
```

Note: this task only swaps in the extracted checker so the suite stays green; Task 12 replaces `<ResumeCheck />` with `<ResumeStudio />`. Keep the import path correct in both steps.

- [ ] **Step 3: Verify the existing tool sweep still passes**

Run: `node --require ./tests/sync-lazy.cjs --test tests/e2e-tools.test.cjs`
Expected: PASS — the `resume-checker` case still renders a `<form class="panel input-panel"`-shaped panel and the tool name.

- [ ] **Step 4: Type-check and commit**

```bash
npx tsc --noEmit
git add src/resumeStudio/ResumeCheck.tsx src/EverydayTools.tsx
git commit -m "refactor: extract resume checker into its own component"
```

---

### Task 9: Editor components

**Files:**
- Create: `src/resumeStudio/ResumeEditor.tsx`
- Test: `tests/resume-studio-editor.test.cjs`

**Interfaces:**
- Consumes: every mutation in `./model.ts`, `Section`, `Entry`, `ResumeDocument`.
- Produces: default export `ResumeEditor({ doc, onChange, focusTarget }: EditorProps)` where
  - `interface EditorProps { doc: ResumeDocument; onChange(next: ResumeDocument): void; focusTarget: string | null }`
  - `focusTarget` is `"name" | "sections" | "bullet" | "skills" | <sectionId>`; the editor scrolls to and focuses the matching control when it changes.

- [ ] **Step 1: Write the failing test**

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const React = require("react")
const { renderToStaticMarkup } = require("react-dom/server")

function loadComponent(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(
    code,
    {
      exports: mod.exports,
      module: mod,
      console,
      process,
      // "./model" and friends resolve to .ts sources inside the sandbox
      require: (id) =>
        id.startsWith(".") ? loadComponent(path.join("src/resumeStudio", id)) : require(id),
    },
    { filename: file },
  )
  return mod.exports
}

const m = loadComponent("src/resumeStudio/model.ts")
const Editor = loadComponent("src/resumeStudio/ResumeEditor.tsx").default

test("editor renders a field for every header value", () => {
  const html = renderToStaticMarkup(React.createElement(Editor, { doc: m.emptyDocument(), onChange() {}, focusTarget: null }))
  for (const label of ["Full name", "Target title", "Email", "Phone", "Location", "Website or LinkedIn"]) {
    assert.match(html, new RegExp(label, "i"), `expected a ${label} field`)
  }
})

test("editor renders one card per section with a visible heading input", () => {
  const doc = m.emptyDocument()
  const html = renderToStaticMarkup(React.createElement(Editor, { doc, onChange() {}, focusTarget: null }))
  for (const section of doc.sections) {
    assert.match(html, new RegExp(`value="${section.heading}"`), `missing ${section.kind} card`)
  }
})

test("skills section renders existing chips with a remove control each", () => {
  let doc = m.emptyDocument()
  const skillsId = doc.sections.find((s) => s.kind === "skills").id
  doc = m.addSkill(doc, skillsId, "TypeScript")
  doc = m.addSkill(doc, skillsId, "Docker")
  const html = renderToStaticMarkup(React.createElement(Editor, { doc, onChange() {}, focusTarget: null }))
  assert.match(html, /TypeScript/)
  assert.match(html, /Docker/)
  assert.equal((html.match(/aria-label="Remove TypeScript"/g) || []).length, 1)
})

test("experience entries render title, organisation, dates and bullet inputs", () => {
  let doc = m.emptyDocument()
  const expId = doc.sections.find((s) => s.kind === "experience").id
  doc = m.addEntry(doc, expId)
  const html = renderToStaticMarkup(React.createElement(Editor, { doc, onChange() {}, focusTarget: null }))
  for (const label of ["Job title", "Organisation", "Start", "End"]) {
    assert.match(html, new RegExp(label, "i"), `missing ${label}`)
  }
  assert.match(html, /placeholder="One achievement per line[^"]*"/)
})

test("reorder and visibility controls are real buttons with accessible names", () => {
  const html = renderToStaticMarkup(React.createElement(Editor, { doc: m.emptyDocument(), onChange() {}, focusTarget: null }))
  assert.match(html, /aria-label="Move Summary up"/)
  assert.match(html, /aria-label="Move Summary down"/)
  assert.match(html, /aria-label="Hide Summary from the export"/)
  // Dragging is a shortcut; the arrow buttons above are the keyboard path.
  assert.match(html, /aria-label="Drag Summary to reorder"/)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-editor.test.cjs`
Expected: FAIL — `ENOENT` for `ResumeEditor.tsx`.

- [ ] **Step 3: Write the component**

Create `src/resumeStudio/ResumeEditor.tsx`:

```tsx
import { useEffect, useRef, useState } from "react"
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Plus, Trash2, X } from "lucide-react"
import {
  addBullet,
  addEntry,
  addSection,
  addSkill,
  moveBullet,
  moveSection,
  removeBullet,
  removeEntry,
  removeSection,
  removeSkill,
  renameSection,
  setBullet,
  setEntryField,
  setHeaderField,
  setSectionText,
  toggleSectionVisible,
  type Entry,
  type ResumeDocument,
  type ResumeHeader,
  type Section,
  type SectionKind,
} from "./model"

const HEADER_FIELDS: Array<{ key: keyof ResumeHeader; label: string; placeholder: string; type: string }> = [
  { key: "name", label: "Full name", placeholder: "Ama Mensah", type: "text" },
  { key: "title", label: "Target title", placeholder: "Backend Engineer", type: "text" },
  { key: "email", label: "Email", placeholder: "ama@example.com", type: "email" },
  { key: "phone", label: "Phone", placeholder: "+233 20 000 0000", type: "tel" },
  { key: "location", label: "Location", placeholder: "Accra, Ghana", type: "text" },
  { key: "link", label: "Website or LinkedIn", placeholder: "linkedin.com/in/ama", type: "url" },
]

interface DragState {
  dragIndex: number | null
  overIndex: number | null
  armedIndex: number | null
  onArm(index: number): void
  onStart(index: number): void
  onOver(index: number): void
  onDrop(index: number): void
  onEnd(): void
}

const ENTRY_SECTIONS: SectionKind[] = ["experience", "education", "projects", "certifications"]

const ADDABLE: Array<{ kind: SectionKind; label: string }> = [
  { kind: "summary", label: "Summary" },
  { kind: "experience", label: "Experience" },
  { kind: "education", label: "Education" },
  { kind: "skills", label: "Skills" },
  { kind: "projects", label: "Projects" },
  { kind: "certifications", label: "Certifications" },
  { kind: "custom", label: "Custom section" },
]

interface EditorProps {
  doc: ResumeDocument
  onChange(next: ResumeDocument): void
  focusTarget: string | null
}

function SkillsEditor({
  section,
  onChange,
  focusTarget,
}: {
  section: Section
  onChange(next: ResumeDocument): void
  focusTarget: string | null
}) {
  const [draft, setDraft] = useState("")
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (focusTarget === "skills") inputRef.current?.focus()
  }, [focusTarget])

  return (
    <div className="resume-skills">
      <div className="resume-chips">
        {(section.skills ?? []).map((skill) => (
          <span className="resume-chip" key={skill}>
            {skill}
            <button
              type="button"
              aria-label={`Remove ${skill}`}
              onClick={(event) => onChange(removeSkill(docFromEvent(event), section.id, skill))}
            >
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
      <input
        ref={inputRef}
        type="text"
        value={draft}
        placeholder="Add a skill and press Enter"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== ",") return
          event.preventDefault()
          const raw = draft
          setDraft("")
          if (raw.trim()) onChange(addSkill(docFromEvent(event), section.id, raw))
        }}
      />
    </div>
  )
}
```

The `docFromEvent` helper does not exist and must not: each sub-editor receives the document through a callback instead. Replace the skills editor with this version, which closes over `doc`:

```tsx
function SkillsEditor({
  doc,
  section,
  onChange,
  focusTarget,
}: {
  doc: ResumeDocument
  section: Section
  onChange(next: ResumeDocument): void
  focusTarget: string | null
}) {
  const [draft, setDraft] = useState("")
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (focusTarget === "skills") inputRef.current?.focus()
  }, [focusTarget])

  const commit = () => {
    const raw = draft
    setDraft("")
    if (raw.trim()) onChange(addSkill(doc, section.id, raw))
  }

  return (
    <div className="resume-skills">
      <div className="resume-chips">
        {(section.skills ?? []).map((skill) => (
          <span className="resume-chip" key={skill}>
            {skill}
            <button
              type="button"
              aria-label={`Remove ${skill}`}
              onClick={() => onChange(removeSkill(doc, section.id, skill))}
            >
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
      <input
        ref={inputRef}
        type="text"
        value={draft}
        placeholder="Add a skill and press Enter"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault()
            commit()
          }
        }}
        onBlur={() => {
          if (draft.trim()) commit()
        }}
      />
    </div>
  )
}
```

Now the entry editor and the rest of the file:

```tsx
function EntryEditor({
  doc,
  section,
  entry,
  onChange,
  focusTarget,
}: {
  doc: ResumeDocument
  section: Section
  entry: Entry
  onChange(next: ResumeDocument): void
  focusTarget: string | null
}) {
  const firstBulletRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (focusTarget === "bullet" && firstBulletRef.current) {
      firstBulletRef.current.focus()
      firstBulletRef.current.scrollIntoView({ block: "center" })
    }
  }, [focusTarget])

  const set = (field: Exclude<keyof Entry, "id" | "bullets">, value: string) =>
    onChange(setEntryField(doc, section.id, entry.id, field, value))

  return (
    <div className="resume-entry">
      <div className="resume-field-row">
        <label>
          Job title
          <input
            type="text"
            value={entry.title}
            onChange={(event) => set("title", event.target.value)}
            placeholder="Senior Engineer"
          />
        </label>
        <label>
          Organisation
          <input
            type="text"
            value={entry.organisation}
            onChange={(event) => set("organisation", event.target.value)}
            placeholder="Acme Payments"
          />
        </label>
      </div>
      <div className="resume-field-row resume-field-row--three">
        <label>
          Location
          <input
            type="text"
            value={entry.location}
            onChange={(event) => set("location", event.target.value)}
            placeholder="Accra"
          />
        </label>
        <label>
          Start
          <input
            type="text"
            value={entry.start}
            onChange={(event) => set("start", event.target.value)}
            placeholder="Mar 2021"
          />
        </label>
        <label>
          End
          <input
            type="text"
            value={entry.end}
            onChange={(event) => set("end", event.target.value)}
            placeholder="Present"
          />
        </label>
      </div>
      <div className="resume-bullets">
        {entry.bullets.map((bullet, index) => (
          <div className="resume-bullet-row" key={`${entry.id}-${index}`}>
            <textarea
              ref={index === 0 ? firstBulletRef : undefined}
              rows={2}
              value={bullet}
              placeholder="One achievement per line, with a number where you can."
              onChange={(event) => onChange(setBullet(doc, section.id, entry.id, index, event.target.value))}
            />
            <div className="resume-bullet-tools">
              <button
                type="button"
                aria-label={`Move bullet ${index + 1} up`}
                disabled={index === 0}
                onClick={() => onChange(moveBullet(doc, section.id, entry.id, index, index - 1))}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                aria-label={`Move bullet ${index + 1} down`}
                disabled={index === entry.bullets.length - 1}
                onClick={() => onChange(moveBullet(doc, section.id, entry.id, index, index + 1))}
              >
                <ArrowDown size={14} />
              </button>
              <button
                type="button"
                aria-label={`Remove bullet ${index + 1}`}
                onClick={() => onChange(removeBullet(doc, section.id, entry.id, index))}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
        <button type="button" className="resume-add" onClick={() => onChange(addBullet(doc, section.id, entry.id))}>
          <Plus size={14} /> Add bullet
        </button>
      </div>
      <button
        type="button"
        className="resume-remove-entry"
        onClick={() => onChange(removeEntry(doc, section.id, entry.id))}
      >
        <Trash2 size={14} /> Remove this entry
      </button>
    </div>
  )
}

function SectionCard({
  doc,
  section,
  index,
  total,
  onChange,
  focusTarget,
  drag,
}: {
  doc: ResumeDocument
  section: Section
  index: number
  total: number
  onChange(next: ResumeDocument): void
  focusTarget: string | null
  drag: DragState
}) {
  const [open, setOpen] = useState(true)
  const headingRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (focusTarget === section.id && headingRef.current) {
      setOpen(true)
      headingRef.current.focus()
      headingRef.current.scrollIntoView({ block: "center" })
    }
  }, [focusTarget, section.id])

  const itemCount = (section.items ?? []).length + (section.skills?.length ?? 0)

  return (
    <section
      className={`resume-section${section.visible ? "" : " is-hidden"}${
        drag.dragIndex === index ? " is-dragging" : ""
      }${drag.overIndex === index ? " is-drop-target" : ""}`}
      draggable={drag.armedIndex === index}
      onDragStart={() => drag.onStart(index)}
      onDragOver={(event) => {
        event.preventDefault()
        drag.onOver(index)
      }}
      onDrop={(event) => {
        event.preventDefault()
        drag.onDrop(index)
      }}
      onDragEnd={drag.onEnd}
    >
      <header className="resume-section-head">
        <button
          type="button"
          className="resume-drag-handle"
          aria-label={`Drag ${section.heading} to reorder`}
          title="Drag to reorder"
          // Only the handle arms dragging, so text inside the section stays selectable.
          // Keyboard users get the arrow buttons instead.
          tabIndex={-1}
          onPointerDown={() => drag.onArm(index)}
          onPointerUp={drag.onEnd}
        >
          <GripVertical size={14} />
        </button>
        <input
          ref={headingRef}
          className="resume-section-title"
          value={section.heading}
          aria-label={`Heading for ${section.heading}`}
          onChange={(event) => onChange(renameSection(doc, section.id, event.target.value))}
        />
        <span className="resume-section-count">{itemCount}</span>
        <div className="resume-section-tools">
          <button
            type="button"
            aria-label={`Move ${section.heading} up`}
            disabled={index === 0}
            onClick={() => onChange(moveSection(doc, section.id, -1))}
          >
            <ArrowUp size={14} />
          </button>
          <button
            type="button"
            aria-label={`Move ${section.heading} down`}
            disabled={index === total - 1}
            onClick={() => onChange(moveSection(doc, section.id, 1))}
          >
            <ArrowDown size={14} />
          </button>
          <button
            type="button"
            aria-label={
              section.visible
                ? `Hide ${section.heading} from the export`
                : `Show ${section.heading} in the export`
            }
            onClick={() => onChange(toggleSectionVisible(doc, section.id))}
          >
            {section.visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
          <button type="button" aria-label={`Delete ${section.heading}`} onClick={() => onChange(removeSection(doc, section.id))}>
            <Trash2 size={14} />
          </button>
          <button type="button" className="resume-collapse" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "Collapse" : "Expand"}
          </button>
        </div>
      </header>

      {open && (
        <div className="resume-section-body">
          {(section.kind === "summary" || section.kind === "custom") && (
            <textarea
              rows={4}
              value={section.text ?? ""}
              placeholder="Two or three lines on what you do and the results you get."
              onChange={(event) => onChange(setSectionText(doc, section.id, event.target.value))}
            />
          )}

          {section.kind === "skills" && (
            <SkillsEditor doc={doc} section={section} onChange={onChange} focusTarget={focusTarget} />
          )}

          {ENTRY_SECTIONS.includes(section.kind) && (
            <>
              {(section.items ?? []).map((entry) => (
                <EntryEditor
                  key={entry.id}
                  doc={doc}
                  section={section}
                  entry={entry}
                  onChange={onChange}
                  focusTarget={focusTarget}
                />
              ))}
              <button type="button" className="resume-add" onClick={() => onChange(addEntry(doc, section.id))}>
                <Plus size={14} /> Add {section.kind === "education" ? "a qualification" : "an entry"}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  )
}

export default function ResumeEditor({ doc, onChange, focusTarget }: EditorProps) {
  const nameRef = useRef<HTMLInputElement | null>(null)
  const sectionsRef = useRef<HTMLDivElement | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [armedIndex, setArmedIndex] = useState<number | null>(null)

  useEffect(() => {
    if (focusTarget === "name" && nameRef.current) {
      nameRef.current.focus()
      nameRef.current.scrollIntoView({ block: "center" })
    }
    if (focusTarget === "sections" && sectionsRef.current) {
      sectionsRef.current.scrollIntoView({ block: "start" })
    }
  }, [focusTarget])

  const drag: DragState = {
    dragIndex,
    overIndex,
    armedIndex,
    onArm: setArmedIndex,
    onStart: setDragIndex,
    onOver: setOverIndex,
    onDrop: (target) => {
      if (dragIndex !== null && dragIndex !== target) {
        onChange(moveSection(doc, doc.sections[dragIndex].id, target - dragIndex))
      }
      setDragIndex(null)
      setOverIndex(null)
      setArmedIndex(null)
    },
    onEnd: () => {
      setDragIndex(null)
      setOverIndex(null)
      setArmedIndex(null)
    },
  }

  return (
    <div className="resume-editor">
      <section className="resume-section resume-header-fields">
        <header className="resume-section-head">
          <h3>Your details</h3>
        </header>
        <div className="resume-field-row">
          {HEADER_FIELDS.slice(0, 2).map((field) => (
            <label key={field.key}>
              {field.label}
              <input
                ref={field.key === "name" ? nameRef : undefined}
                type={field.type}
                value={doc.header[field.key]}
                placeholder={field.placeholder}
                onChange={(event) => onChange(setHeaderField(doc, field.key, event.target.value))}
              />
            </label>
          ))}
        </div>
        <div className="resume-field-row">
          {HEADER_FIELDS.slice(2).map((field) => (
            <label key={field.key}>
              {field.label}
              <input
                type={field.type}
                value={doc.header[field.key]}
                placeholder={field.placeholder}
                onChange={(event) => onChange(setHeaderField(doc, field.key, event.target.value))}
              />
            </label>
          ))}
        </div>
      </section>

      <div ref={sectionsRef} className="resume-sections">
        {doc.sections.map((section, index) => (
          <SectionCard
            key={section.id}
            doc={doc}
            section={section}
            index={index}
            total={doc.sections.length}
            onChange={onChange}
            focusTarget={focusTarget}
            drag={drag}
          />
        ))}
      </div>

      <div className="resume-add-section">
        <span>Add a section</span>
        <div className="resume-add-row">
          {ADDABLE.map((item) => (
            <button
              key={item.kind}
              type="button"
              className="resume-add-chip"
              onClick={() => onChange(addSection(doc, item.kind))}
            >
              <Plus size={12} /> {item.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run the editor test**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-editor.test.cjs`
Expected: PASS — 5 tests, 0 failures.

- [ ] **Step 5: Type-check and commit**

```bash
npx tsc --noEmit
git add src/resumeStudio/ResumeEditor.tsx tests/resume-studio-editor.test.cjs
git commit -m "feat: add structured resume editor components"
```

---

### Task 10: Preview and export toolbar

**Files:**
- Create: `src/resumeStudio/ResumePreview.tsx`
- Test: `tests/resume-studio-preview.test.cjs`

**Interfaces:**
- Consumes: `TEMPLATES`, `templateList`, `PAGE_SIZES` from `./templates.ts`; `paginate` from `./render.ts`; `exportPdf`, `pdfFileName`, `UnsupportedCharactersError` from `./pdf.ts`; `exportDocx`, `docxFileName` from `./docx.ts`; `canExport`, `documentText`, `setTemplate`, `setPageSize`, `type ResumeDocument`, `type PageSize`, `type TemplateId` from `./model.ts`.
- Produces: default export `ResumePreview({ doc, onChange, notify, onFocusField })` where
  - `interface PreviewProps { doc: ResumeDocument; onChange(next: ResumeDocument): void; notify(message: string, tone: "success" | "error" | "info"): void; onFocusField(field: string): void }`

- [ ] **Step 1: Write the failing test**

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const React = require("react")
const { renderToStaticMarkup } = require("react-dom/server")

function loadComponent(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(
    code,
    {
      exports: mod.exports,
      module: mod,
      console,
      process,
      window: undefined,
      navigator: { clipboard: { writeText: async () => {} } },
      // "./model" and friends resolve to .ts sources inside the sandbox
      require: (id) => {
        if (id.startsWith(".")) return loadComponent(path.join("src/resumeStudio", id))
        if (id === "pdf-lib" || id === "jszip") return require(id)
        return require(id)
      },
    },
    { filename: file },
  )
  return mod.exports
}

const m = loadComponent("src/resumeStudio/model.ts")
const Preview = loadComponent("src/resumeStudio/ResumePreview.tsx").default
const notify = () => {}

function docWithContent() {
  let doc = m.emptyDocument()
  doc = m.setHeaderField(doc, "name", "Ama Mensah")
  doc = m.setHeaderField(doc, "email", "ama@example.com")
  const summaryId = doc.sections.find((s) => s.kind === "summary").id
  return m.setSectionText(doc, summaryId, "Backend engineer with six years in payments.")
}

test("preview renders the resume text and a page count", () => {
  const html = renderToStaticMarkup(
    React.createElement(Preview, { doc: docWithContent(), onChange() {}, notify, onFocusField() {} }),
  )
  assert.match(html, /Ama Mensah/)
  assert.match(html, /ama@example\.com/)
  assert.match(html, /1 page/i)
})

test("preview offers three templates and two page sizes as pressed buttons", () => {
  const html = renderToStaticMarkup(
    React.createElement(Preview, { doc: docWithContent(), onChange() {}, notify, onFocusField() {} }),
  )
  for (const label of ["Classic", "Modern", "Compact"]) {
    assert.match(html, new RegExp(`aria-pressed="[a-z]+"[^>]*>${label}|>${label}<`), `missing ${label}`)
  }
  assert.match(html, /A4/)
  assert.match(html, /Letter/)
})

test("preview exposes all four export actions", () => {
  const html = renderToStaticMarkup(
    React.createElement(Preview, { doc: docWithContent(), onChange() {}, notify, onFocusField() {} }),
  )
  assert.match(html, /Download PDF/)
  assert.match(html, /Print \/ Save as PDF/)
  assert.match(html, /Download Word \(\.docx\)/)
  assert.match(html, /Copy plain text/)
})

test("export buttons stay enabled on an incomplete document", () => {
  const html = renderToStaticMarkup(
    React.createElement(Preview, { doc: m.emptyDocument(), onChange() {}, notify, onFocusField() {} }),
  )
  const pdfButton = html.match(/<button[^>]*>(?:(?!<\/button>).)*Download PDF/s)
  assert.ok(pdfButton, "the PDF button must render")
  assert.ok(!/disabled/.test(pdfButton[0]), "the PDF button must not be disabled — it explains instead")
})

test("the page warning appears only above two pages", () => {
  const short = renderToStaticMarkup(
    React.createElement(Preview, { doc: docWithContent(), onChange() {}, notify, onFocusField() {} }),
  )
  assert.ok(!/2 pages or more|Compact/i.test(short.replace(/Compact<\/button>/g, "")))
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-preview.test.cjs`
Expected: FAIL — `ENOENT` for `ResumePreview.tsx`.

- [ ] **Step 3: Write the component**

Create `src/resumeStudio/ResumePreview.tsx`:

```tsx
import { useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, Copy, Download, FileText, Loader2, Printer } from "lucide-react"
import {
  canExport,
  documentText,
  setPageSize,
  setTemplate,
  type PageSize,
  type ResumeDocument,
  type TemplateId,
} from "./model"
import { PAGE_SIZES, TEMPLATES, templateList } from "./templates"
import { paginate } from "./render"
import { UnsupportedCharactersError, exportPdf, pdfFileName } from "./pdf"
import { docxFileName, exportDocx } from "./docx"

type Tone = "success" | "error" | "info"

interface PreviewProps {
  doc: ResumeDocument
  onChange(next: ResumeDocument): void
  notify(message: string, tone: Tone): void
  onFocusField(field: string): void
}

function download(name: string, data: BlobPart, type: string) {
  const blob = new Blob([data], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.style.display = "none"
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

// The page lays out at true print width in points, which the browser converts to
// CSS pixels. Shrink it to the column so nothing is clipped; never scale above
// 1:1. Measuring offsetWidth keeps the comparison in the same unit as the frame.
// Scaling happens from the top-left, so the page is nudged right to stay centred.
function useFitScale() {
  const frameRef = useRef<HTMLDivElement | null>(null)
  const pageRef = useRef<HTMLDivElement | null>(null)
  const [scale, setScale] = useState(1)
  const [frameHeight, setFrameHeight] = useState(0)
  const [offsetX, setOffsetX] = useState(0)

  useEffect(() => {
    const frame = frameRef.current
    const page = pageRef.current
    if (!frame || !page) return
    const measure = () => {
      const available = frame.clientWidth
      const width = page.offsetWidth
      if (available <= 0 || width <= 0) return
      const next = Math.min(1, available / width)
      setScale(next)
      setOffsetX(Math.max(0, (available - width * next) / 2))
      setFrameHeight(page.offsetHeight * next)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(page)
    return () => observer.disconnect()
  }, [])

  return { frameRef, pageRef, scale, frameHeight, offsetX }
}

export default function ResumePreview({ doc, onChange, notify, onFocusField }: PreviewProps) {
  const [busy, setBusy] = useState<"pdf" | "docx" | null>(null)
  const [blocked, setBlocked] = useState<string | null>(null)

  const spec = TEMPLATES[doc.template]
  const page = PAGE_SIZES[doc.pageSize]
  const layout = useMemo(() => paginate(doc, spec, doc.pageSize), [doc, spec])
  const fit = useFitScale()

  const requireContent = (): boolean => {
    const check = canExport(doc)
    if (check.ok) {
      setBlocked(null)
      return true
    }
    setBlocked(check.message)
    onFocusField(check.field)
    return false
  }

  async function handlePdf() {
    if (!requireContent()) return
    setBusy("pdf")
    try {
      const bytes = await exportPdf(doc)
      download(pdfFileName(doc), bytes, "application/pdf")
      notify("Resume PDF downloaded", "success")
    } catch (error) {
      if (error instanceof UnsupportedCharactersError) {
        setBlocked(error.message)
        notify("Use Print / Save as PDF for these characters", "error")
      } else {
        notify("Could not build the PDF. Try Print / Save as PDF.", "error")
      }
    } finally {
      setBusy(null)
    }
  }

  async function handleDocx() {
    if (!requireContent()) return
    setBusy("docx")
    try {
      const bytes = await exportDocx(doc)
      download(
        docxFileName(doc),
        bytes,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      )
      notify("Word document downloaded", "success")
    } catch {
      notify("Could not build the Word file. Try the PDF instead.", "error")
    } finally {
      setBusy(null)
    }
  }

  function handlePrint() {
    if (!requireContent()) return
    try {
      window.print()
    } catch {
      notify("Your browser blocked printing. Use its print shortcut instead.", "error")
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(documentText(doc))
      notify("Resume copied as plain text", "success")
    } catch {
      notify("Could not copy. Select the preview text instead.", "error")
    }
  }

  return (
    <div className="resume-preview-pane">
      <div className="resume-preview-controls">
        <div className="resume-segmented" role="group" aria-label="Template">
          {templateList().map((template) => (
            <button
              key={template.id}
              type="button"
              aria-pressed={doc.template === template.id}
              className={doc.template === template.id ? "active" : ""}
              onClick={() => onChange(setTemplate(doc, template.id as TemplateId))}
            >
              {template.label}
            </button>
          ))}
        </div>
        <div className="resume-segmented" role="group" aria-label="Page size">
          {(["a4", "letter"] as PageSize[]).map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={doc.pageSize === size}
              className={doc.pageSize === size ? "active" : ""}
              onClick={() => onChange(setPageSize(doc, size))}
            >
              {size === "a4" ? "A4" : "Letter"}
            </button>
          ))}
        </div>
        <span className="resume-page-count">
          {layout.pageCount} page{layout.pageCount === 1 ? "" : "s"}
        </span>
      </div>

      {layout.overflow && (
        <p className="resume-warning">
          <AlertTriangle size={14} /> This resume runs past two pages. Try the Compact template or trim
          older roles.
        </p>
      )}

      {blocked && <p className="resume-blocked">{blocked}</p>}

      <div className="resume-preview-scroll">
        <div
          ref={fit.frameRef}
          className="resume-preview-frame"
          style={{ height: fit.frameHeight ? `${fit.frameHeight}px` : undefined }}
        >
          {/* Layout numbers are PDF points; emitting them unitless would render 10.5px text. */}
          <div
            ref={fit.pageRef}
            className={`resume-page template-${spec.id}`}
            style={{
              width: `${page.width}pt`,
              minHeight: `${page.height}pt`,
              padding: `${spec.marginTop}pt ${spec.marginX}pt ${spec.marginBottom}pt`,
              fontFamily: spec.cssFontFamily,
              fontSize: `${spec.bodySize}pt`,
              lineHeight: spec.lineHeight,
              transform: `translateX(${fit.offsetX}px) scale(${fit.scale})`,
              transformOrigin: "top left",
            }}
          >
            {layout.pages.map((lines, pageIndex) => (
              <div className="resume-page-body" key={pageIndex}>
                {lines.map((line, index) =>
                  line.kind === "gap" ? (
                    <div key={index} style={{ height: `${line.size}pt` }} />
                  ) : (
                    <div
                      key={index}
                      className={`resume-line resume-line--${line.kind}`}
                      style={{
                        marginLeft: `${line.indent}pt`,
                        fontSize: `${line.size}pt`,
                        fontWeight: line.bold ? 700 : 400,
                        textTransform:
                          line.kind === "heading" || (line.kind === "name" && spec.nameCaps)
                            ? "uppercase"
                            : undefined,
                        letterSpacing:
                          line.kind === "name" && spec.nameTracking
                            ? `${spec.nameTracking}px`
                            : undefined,
                        borderTop: line.ruleAbove
                          ? `1px solid ${spec.accent ?? "rgba(120,120,120,0.5)"}`
                          : undefined,
                        paddingTop: line.ruleAbove ? 4 : undefined,
                        color: line.kind === "heading" && spec.accent ? spec.accent : undefined,
                      }}
                    >
                      {line.text}
                    </div>
                  ),
                )}
                {pageIndex < layout.pages.length - 1 && (
                  <div className="resume-page-break" aria-hidden="true" />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="resume-export-row">
        <button type="button" className="primary" onClick={handlePdf} disabled={busy !== null}>
          {busy === "pdf" ? <Loader2 size={16} className="spin" /> : <Download size={16} />} Download PDF
        </button>
        <button type="button" onClick={handlePrint}>
          <Printer size={16} /> Print / Save as PDF
        </button>
        <button type="button" onClick={handleDocx} disabled={busy !== null}>
          {busy === "docx" ? <Loader2 size={16} className="spin" /> : <FileText size={16} />} Download Word
          (.docx)
        </button>
        <button type="button" onClick={handleCopy}>
          <Copy size={16} /> Copy plain text
        </button>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run the preview test**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-preview.test.cjs`
Expected: PASS — 5 tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add src/resumeStudio/ResumePreview.tsx tests/resume-studio-preview.test.cjs
git commit -m "feat: add resume preview with template and export controls"
```

---

### Task 11: Resume Studio shell

**Files:**
- Create: `src/ResumeStudio.tsx`
- Create: `src/resumeStudio/ResumeSignInPrompt.tsx`
- Test: `tests/resume-studio-shell.test.cjs`

**Interfaces:**
- Consumes: `ResumeCheck`, `ResumeEditor`, `ResumePreview`; `parseResumeText`; all of `./resumeStudio/model.ts`; `createDraftStore` from `./resumeStudio/storage.ts`; `getCurrentUser`, `onAuthStateChanged` from `./authService`; `useNotify` from `./Notifications`.
- Produces:
  - default export `ResumeStudio({ navigate }: { navigate?: (page: string) => void })`
  - `ResumeSignInPrompt({ onContinue, navigate })`

- [ ] **Step 1: Write the failing test**

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const React = require("react")
const { renderToStaticMarkup } = require("react-dom/server")

function loadComponent(rel, globals = {}) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(
    code,
    {
      exports: mod.exports,
      module: mod,
      console,
      require,
      process,
      window: undefined,
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      navigator: { clipboard: { writeText: async () => {} } },
      indexedDB: undefined,
      ...globals,
    },
    { filename: file },
  )
  return mod.exports
}

const Studio = loadComponent("src/ResumeStudio.tsx").default
const promptModule = loadComponent("src/resumeStudio/ResumeSignInPrompt.tsx")
const Prompt = promptModule.default

test("signed-out visitors see both modes with Build asking for an account", () => {
  const html = renderToStaticMarkup(React.createElement(Studio, {}))
  assert.match(html, /Check/i)
  assert.match(html, /Build/i)
  assert.match(html, /sign in/i)
})

test("the sign-in prompt is not a paywall and offers the free checker", () => {
  const html = renderToStaticMarkup(
    React.createElement(Prompt, { onContinue() {}, navigate() {} }),
  )
  assert.match(html, /Sign in/i)
  assert.match(html, /without an account|checker/i)
  assert.ok(!/upgrade|pro\b|subscribe|pay/i.test(html), "must not read as a paywall")
})

test("the sign-in prompt sets the post-auth redirect before navigating", () => {
  const calls = []
  const written = []
  const withStorage = loadComponent("src/resumeStudio/ResumeSignInPrompt.tsx", {
    sessionStorage: {
      getItem: () => null,
      setItem: (key, value) => written.push([key, value]),
      removeItem() {},
    },
  })
  withStorage.goToSignIn((page) => calls.push(page))
  assert.deepEqual(written, [["masterfilepro-post-auth-redirect", "resume-checker"]])
  assert.deepEqual(calls, ["sign-in"])
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-shell.test.cjs`
Expected: FAIL — `ENOENT` for `src/ResumeStudio.tsx`.

- [ ] **Step 3: Write the sign-in prompt**

Create `src/resumeStudio/ResumeSignInPrompt.tsx`. `goToSignIn` is a named export so the redirect contract is testable without simulating a click:

```tsx
import { LogIn } from "lucide-react"

export const POST_AUTH_REDIRECT_KEY = "masterfilepro-post-auth-redirect"

export function goToSignIn(navigate?: (page: string) => void) {
  try {
    sessionStorage.setItem(POST_AUTH_REDIRECT_KEY, "resume-checker")
  } catch {
    // Storage can be blocked; the user still reaches sign-in.
  }
  navigate?.("sign-in")
}

export default function ResumeSignInPrompt({
  onContinue,
  navigate,
}: {
  onContinue(): void
  navigate?: (page: string) => void
}) {
  return (
    <div className="panel resume-signin">
      <h2>Sign in to build your resume</h2>
      <p>
        The builder saves your draft on this device and keeps it between visits. Sign in to start, or
        use the checker right now without an account.
      </p>
      <div className="resume-signin-actions">
        <button type="button" className="primary" onClick={() => goToSignIn(navigate)}>
          <LogIn size={16} /> Sign in to build
        </button>
        <button type="button" onClick={onContinue}>
          Use the checker without an account
        </button>
      </div>
      <p className="local-note">Nothing is uploaded. Your resume is built on this device.</p>
    </div>
  )
}
```

- [ ] **Step 4: Write the shell**

Create `src/ResumeStudio.tsx`:

```tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CheckCircle2, Loader2, Redo2, Trash2, Undo2 } from "lucide-react"
import ResumeCheck from "./resumeStudio/ResumeCheck"
import ResumeEditor from "./resumeStudio/ResumeEditor"
import ResumePreview from "./resumeStudio/ResumePreview"
import ResumeSignInPrompt from "./resumeStudio/ResumeSignInPrompt"
import {
  addSkill,
  createHistory,
  documentText,
  emptyDocument,
  hasContent,
  pushHistory,
  redoHistory,
  undoHistory,
  type ResumeDocument,
} from "./resumeStudio/model"
import { parseResumeText } from "./resumeStudio/parse"
import { createDraftStore, type DraftStore } from "./resumeStudio/storage"
import { analyzeResume } from "./everydayUtils"
import { getCurrentUser, onAuthStateChanged } from "./authService"
import { useNotify } from "./Notifications"

type Mode = "check" | "build"
type SaveState = "idle" | "saving" | "saved" | "error"

const AUTOSAVE_DELAY = 800

const FIX_TARGETS: Record<string, string> = {
  "Contact details": "name",
  Length: "sections",
  "Core sections": "sections",
  "Measurable results": "bullet",
  "Keyword coverage": "skills",
}

export default function ResumeStudio({ navigate }: { navigate?: (page: string) => void }) {
  const notify = useNotify()
  const [mode, setMode] = useState<Mode>("check")
  const [user, setUser] = useState(() => (typeof window === "undefined" ? null : getCurrentUser()))
  const [wantsBuild, setWantsBuild] = useState(false)
  const [history, setHistory] = useState(() => createHistory(emptyDocument()))
  const [paste, setPaste] = useState("")
  const [parseNote, setParseNote] = useState<string | null>(null)
  const [focusTarget, setFocusTarget] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [saveMessage, setSaveMessage] = useState("")
  const [staleDoc, setStaleDoc] = useState<ResumeDocument | null>(null)
  const [restored, setRestored] = useState(false)
  const [jobDescription, setJobDescription] = useState("")
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit")

  const storeRef = useRef<DraftStore | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savedDocRef = useRef<ResumeDocument | null>(null)
  const revisionRef = useRef(0)

  const doc = history.present

  useEffect(() => {
    if (typeof window === "undefined") return
    const unsubscribe = onAuthStateChanged((next) => setUser(next))
    return unsubscribe
  }, [])

  // ---- draft restore ------------------------------------------------------
  useEffect(() => {
    if (!user) return
    if (typeof indexedDB === "undefined") {
      setSaveState("error")
      setSaveMessage("Saving is unavailable in this browser. Export your resume to keep a copy.")
      return
    }
    const store = createDraftStore(indexedDB)
    storeRef.current = store
    let cancelled = false
    void (async () => {
      const opened = await store.open()
      if (cancelled) return
      if (!opened) {
        setSaveState("error")
        setSaveMessage("Saving is unavailable in this browser. Export your resume to keep a copy.")
        return
      }
      const record = await store.load(user.id)
      if (cancelled || !record) return
      revisionRef.current = record.revision
      savedDocRef.current = record.document
      setHistory(createHistory(record.document))
      setRestored(true)
      setWantsBuild(true)
      setMode("build")
    })()
    return () => {
      cancelled = true
      store.close()
      storeRef.current = null
    }
  }, [user])

  // ---- autosave -----------------------------------------------------------
  const persist = useCallback(
    async (next: ResumeDocument) => {
      const store = storeRef.current
      const currentUser = getCurrentUser()
      if (!store || !currentUser) return
      if (savedDocRef.current === next) return
      setSaveState("saving")
      const result = await store.save(
        { ownerId: currentUser.id, revision: revisionRef.current, updatedAt: Date.now(), document: next },
        revisionRef.current,
      )
      if (result.ok) {
        revisionRef.current = result.revision
        savedDocRef.current = next
        setSaveState("saved")
        setSaveMessage("Saved on this device")
        // Best effort: ask the browser to exempt this draft from storage eviction.
        void navigator.storage?.persist?.().catch(() => undefined)
        return
      }
      setSaveState("error")
      setSaveMessage(result.message)
      if (result.reason === "stale") setStaleDoc(next)
    },
    [],
  )

  async function reloadStaleDraft() {
    const store = storeRef.current
    const currentUser = getCurrentUser()
    if (!store || !currentUser) return
    const record = await store.load(currentUser.id)
    if (!record) return
    revisionRef.current = record.revision
    savedDocRef.current = record.document
    setHistory(createHistory(record.document))
    setStaleDoc(null)
    setSaveState("saved")
    setSaveMessage("Reloaded the saved version")
  }

  async function overwriteStaleDraft() {
    const store = storeRef.current
    const currentUser = getCurrentUser()
    const mine = staleDoc
    if (!store || !currentUser || !mine) return
    const record = await store.load(currentUser.id)
    if (!record) return
    revisionRef.current = record.revision
    setStaleDoc(null)
    await persist(mine)
  }

  useEffect(() => {
    if (!user || mode !== "build") return
    if (!hasContent(doc) && !doc.header.name) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => void persist(doc), AUTOSAVE_DELAY)
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [doc, user, mode, persist])

  useEffect(() => {
    if (typeof window === "undefined") return
    const flush = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      if (mode === "build" && user) void persist(history.present)
    }
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush()
    })
    return () => window.removeEventListener("pagehide", flush)
  }, [history.present, mode, user, persist])

  // ---- keyboard undo/redo -------------------------------------------------
  useEffect(() => {
    if (mode !== "build" || typeof window === "undefined") return
    const handler = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey
      if (!meta || event.key.toLowerCase() !== "z") return
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return
      event.preventDefault()
      setHistory((current) => (event.shiftKey ? redoHistory(current) : undoHistory(current)))
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [mode])

  const apply = (next: ResumeDocument) => {
    setHistory((current) => pushHistory(current, next))
  }

  const restoreDefault = () => {
    setHistory(createHistory(emptyDocument()))
    setParseNote(null)
    setRestored(false)
  }

  async function clearDraft() {
    const currentUser = getCurrentUser()
    if (!currentUser || !storeRef.current) return
    if (typeof window !== "undefined" && !window.confirm("Delete the draft saved on this device?")) return
    await storeRef.current.clear(currentUser.id)
    revisionRef.current = 0
    savedDocRef.current = null
    restoreDefault()
    notify("Saved draft deleted", "success")
  }

  function handleSplit() {
    const { document: parsed, summary } = parseResumeText(paste)
    setHistory(createHistory(parsed))
    setWantsBuild(true)
    setMode("build")
    setParseNote(
      `Found ${summary.sections} section${summary.sections === 1 ? "" : "s"} and ${summary.bullets} bullet${
        summary.bullets === 1 ? "" : "s"
      }. Everything is editable, and nothing was thrown away.`,
    )
  }

  const draftReport = useMemo(
    () => (mode === "build" && hasContent(doc) ? analyzeResume(documentText(doc), jobDescription) : null),
    [doc, jobDescription, mode],
  )

  function jumpToCheck(field: string) {
    setFocusTarget(field)
    setMobileView("edit")
    setTimeout(() => setFocusTarget(null), 1200)
  }

  // ---- render -------------------------------------------------------------
  const tabs = (
    <div className="resume-mode-switch" role="tablist" aria-label="Resume Studio mode">
      <button
        type="button"
        role="tab"
        aria-selected={mode === "check"}
        className={mode === "check" ? "active" : ""}
        onClick={() => setMode("check")}
      >
        Check my resume
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "build"}
        className={mode === "build" ? "active" : ""}
        onClick={() => {
          setWantsBuild(true)
          setMode("build")
        }}
      >
        Build a resume
      </button>
    </div>
  )

  if (mode === "check") {
    return (
      <div className="resume-studio">
        {tabs}
        <ResumeCheck embedded />
      </div>
    )
  }

  if (!user && wantsBuild) {
    return (
      <div className="resume-studio">
        {tabs}
        <ResumeSignInPrompt onContinue={() => setMode("check")} navigate={navigate} />
      </div>
    )
  }

  const isBlank = !hasContent(doc) && !doc.header.name

  return (
    <div className="resume-studio">
      {tabs}

      {restored && (
        <div className="resume-banner">
          <CheckCircle2 size={14} /> Restored your saved draft.
          <button type="button" className="text-button" onClick={() => setRestored(false)}>
            Dismiss
          </button>
        </div>
      )}

      {parseNote && (
        <div className="resume-banner">
          {parseNote}
          <button type="button" className="text-button" onClick={() => setParseNote(null)}>
            Dismiss
          </button>
        </div>
      )}

      {saveState === "error" && (
        <div className="resume-banner resume-banner--error">
          <span>{saveMessage}</span>
          {staleDoc && (
            <span className="resume-banner-actions">
              <button type="button" className="text-button" onClick={reloadStaleDraft}>
                Reload the newer version
              </button>
              <button type="button" className="text-button" onClick={overwriteStaleDraft}>
                Overwrite with mine
              </button>
            </span>
          )}
        </div>
      )}

      {isBlank && (
        <section className="panel resume-start">
          <h2>Start your resume</h2>
          <label>
            Paste an existing resume
            <textarea
              rows={8}
              value={paste}
              onChange={(event) => setPaste(event.target.value)}
              placeholder="Paste the text of your current resume. We will split it into sections you can edit."
            />
          </label>
          <div className="resume-start-actions">
            <button type="button" className="primary" onClick={handleSplit}>
              Split into sections
            </button>
            <button type="button" onClick={restoreDefault}>
              Start blank
            </button>
          </div>
          <p className="local-note">Nothing is uploaded. Your resume is built on this device.</p>
        </section>
      )}

      <div className="resume-toolbar">
        <div className="resume-toolbar-group">
          <button
            type="button"
            aria-label="Undo"
            disabled={history.past.length === 0}
            onClick={() => setHistory(undoHistory)}
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            aria-label="Redo"
            disabled={history.future.length === 0}
            onClick={() => setHistory(redoHistory)}
          >
            <Redo2 size={16} />
          </button>
        </div>
        <span className={`resume-save-status save-${saveState}`}>
          {saveState === "saving" && <><Loader2 size={12} className="spin" /> Saving…</>}
          {saveState === "saved" && <><CheckCircle2 size={12} /> {saveMessage}</>}
          {saveState === "idle" && "Draft saved on this device"}
          {saveState === "error" && "Not saved"}
        </span>
        <div className="resume-toolbar-group">
          <button type="button" onClick={() => setMobileView(mobileView === "edit" ? "preview" : "edit")} className="resume-mobile-toggle">
            {mobileView === "edit" ? "Preview" : "Edit"}
          </button>
          <button type="button" aria-label="Clear saved draft" onClick={clearDraft}>
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className={`resume-workspace mobile-${mobileView}`}>
        <div className="resume-editor-column">
          <ResumeEditor doc={doc} onChange={apply} focusTarget={focusTarget} />
        </div>
        <div className="resume-preview-column">
          <ResumePreview doc={doc} onChange={apply} notify={notify} onFocusField={jumpToCheck} />

          <section className="panel resume-draft-check">
            <h3>Check this draft</h3>
            <label>
              Job description (optional)
              <textarea
                rows={4}
                value={jobDescription}
                onChange={(event) => setJobDescription(event.target.value)}
                placeholder="Paste the posting to check keyword fit."
              />
            </label>
            {draftReport ? (
              <>
                <div className="resume-draft-score">
                  <strong>{draftReport.score}</strong>
                  <span className="muted">/ 100</span>
                </div>
                {draftReport.checks.map((check) => (
                  <div className="file-row" key={check.label}>
                    {check.pass ? (
                      <CheckCircle2 size={16} style={{ color: "var(--ok-ink)" }} />
                    ) : (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => jumpToCheck(FIX_TARGETS[check.label] ?? "sections")}
                      >
                        Fix
                      </button>
                    )}
                    <span>
                      {check.label}
                      <small>{check.detail}</small>
                    </span>
                  </div>
                ))}
                {draftReport.missingKeywords.length > 0 && (
                  <div className="resume-missing-terms">
                    <p>Terms from the posting that are missing:</p>
                    <div className="resume-chips">
                      {draftReport.missingKeywords.slice(0, 10).map((keyword) => (
                        <button
                          key={keyword}
                          type="button"
                          className="resume-chip resume-chip--add"
                          onClick={() => {
                            const skillsSection = doc.sections.find((section) => section.kind === "skills")
                            if (!skillsSection) return
                            apply(addSkill(doc, skillsSection.id, keyword))
                          }}
                        >
                          + {keyword}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="muted">Add some content and the score appears here.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Run the shell test**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-shell.test.cjs`
Expected: PASS — 3 tests, 0 failures.

- [ ] **Step 6: Type-check and commit**

```bash
npx tsc --noEmit
git add src/ResumeStudio.tsx src/resumeStudio/ResumeSignInPrompt.tsx tests/resume-studio-shell.test.cjs
git commit -m "feat: add resume studio shell with autosave and sign-in gate"
```

---

### Task 12: Wire the tool into the app

**Files:**
- Modify: `src/config.ts` (retitle the card; no new field)
- Modify: `src/EverydayTools.tsx` (mount `<ResumeStudio />` instead of `<ResumeCheck />`)
- Modify: `src/toolSearch.ts` (resume/CV/ATS synonym group)
- Test: `tests/resume-studio-wiring.test.cjs`

**Interfaces:**
- Consumes: `ResumeStudio` default export `({ navigate }: { navigate?: (page: string) => void })`.
- Produces: the `resume-checker` entry with `name === "Resume Studio"` and a description that still contains "ATS".

No `requiresSignIn` flag and no `App.tsx` branch. The shell already gates Build mode with `ResumeSignInPrompt`, which offers a neutral "Use the checker without an account" escape. Reusing `ProActivationModal` here would show "Account Required to Subscribe" and pricing for a feature that costs nothing — the opposite of the intent. Keeping the gate inside `everyday` routing also means signed-out users still reach Check mode, which a route-level gate would block.

- [ ] **Step 1: Write the failing test**

Create `tests/resume-studio-wiring.test.cjs`:

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function load(rel, extra = {}) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(code, { exports: mod.exports, module: mod, console, ...extra }, { filename: file })
  return mod.exports
}

const config = load("src/config.ts", {
  require: (id) => {
    if (id === "lucide-react") return new Proxy({}, { get: () => function Icon() {} })
    return require(id)
  },
})

test("resume card is retitled and keeps its id, search words and category", () => {
  const resume = config.tools.find((t) => t.id === "resume-checker")
  assert.ok(resume, "resume-checker tool must exist")
  assert.equal(resume.name, "Resume Studio")
  assert.match(resume.description, /ATS/i)
  assert.equal(resume.category, "AI text tools")
  assert.equal(resume.available, true)
})

const search = load("src/toolSearch.ts")

test("search finds the resume studio from cv, ats and curriculum vitae", () => {
  const ids = (query) => search.rankToolSearch(config.tools, query).map((match) => match.tool.id)
  assert.ok(ids("cv").includes("resume-checker"), "cv should find it")
  assert.ok(ids("ats").includes("resume-checker"), "ats should find it")
  assert.ok(ids("curriculum vitae").includes("resume-checker"), "curriculum vitae should find it")
})

test("tool count is unchanged so the catalog does not shift", () => {
  assert.ok(config.tools.some((t) => t.id === "resume-checker"))
  assert.equal(new Set(config.tools.map((t) => t.id)).size, config.tools.length, "ids must be unique")
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-wiring.test.cjs`
Expected: FAIL — `resume.name` is `"Resume & ATS Checker"`.

- [ ] **Step 3: Retitle the card**

Replace the `resume-checker` entry in `src/config.ts` (around line 1165). Only the name and description change, so the positional arguments stay exactly as they are:

```ts
  tool(
    "resume-checker",
    "Resume Studio",
    "Build an ATS-ready resume, or score the one you have against a job post, all on this device.",
    "AI text tools",
    FileSearch,
    true,
    true,
    "purple",
    undefined,
    "ATS",
  ),
```

- [ ] **Step 4: Add the search synonyms**

In `src/toolSearch.ts`, append one group to the end of `SYNONYM_GROUPS`:

```ts
  ["resume", "cv", "ats", "curriculum", "vitae", "applicant", "tracking"],
```

- [ ] **Step 5: Mount the studio**

In `src/EverydayTools.tsx`, replace the `ResumeCheck` import added in Task 8 with:

```tsx
import ResumeStudio from "./ResumeStudio"
```

and replace the `<ResumeCheck />` mount with:

```tsx
<ResumeStudio navigate={navigate} />
```

- [ ] **Step 6: Run the wiring test**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-wiring.test.cjs`
Expected: PASS — 3 tests, 0 failures.

- [ ] **Step 7: Type-check and commit**

```bash
npx tsc --noEmit
git add src/config.ts src/EverydayTools.tsx src/toolSearch.ts tests/resume-studio-wiring.test.cjs
git commit -m "feat: retitle resume card and mount resume studio"
```

### Task 13: Stylesheet

**Files:**
- Create: `src/resume-studio.css`
- Modify: `src/main.tsx` (import after `./index.css`)
- Test: `tests/resume-studio-styles.test.cjs`

**Interfaces:**
- Consumes: class names emitted by Tasks 9–11 — `.resume-studio`, `.resume-mode-switch`, `.resume-workspace` (`mobile-edit` / `mobile-preview`), `.resume-editor-column`, `.resume-preview-column`, `.resume-editor`, `.resume-sections`, `.resume-section`, `.is-hidden`, `.resume-section-head`, `.resume-section-title`, `.resume-section-count`, `.resume-section-tools`, `.resume-section-body`, `.resume-entry`, `.resume-field-row` (+ `--three`), `.resume-bullets`, `.resume-bullet-row`, `.resume-bullet-tools`, `.resume-chips`, `.resume-chip` (+ `--add`), `.resume-add`, `.resume-remove-entry`, `.resume-toolbar`, `.resume-toolbar-group`, `.resume-save-status` (+ `save-*`), `.resume-banner` (+ `--error`), `.resume-start`, `.resume-start-actions`, `.resume-preview-pane`, `.resume-preview-controls`, `.resume-segmented`, `.resume-page-count`, `.resume-warning`, `.resume-blocked`, `.resume-preview-scroll`, `.resume-page`, `.template-classic|modern|compact`, `.resume-page-body`, `.resume-page-break`, `.resume-line` (+ `--name|--title|--contact|--heading|--text|--entry|--bullet`), `.resume-export-row`, `.resume-draft-check`, `.resume-draft-score`, `.resume-missing-terms`, `.resume-mobile-toggle`, `.resume-check-embedded`.
- Produces: a scoped stylesheet. No bare element selectors except inside `@media print`.

The preview sets page width, padding, font-family, font-size and line-height inline from the template spec; the stylesheet must not fight those — it styles the surrounding chrome, the paper, and print.

- [ ] **Step 1: Write the failing test**

Create `tests/resume-studio-styles.test.cjs`:

```js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")

const css = fs.readFileSync("src/resume-studio.css", "utf8")

test("stylesheet styles the page and all three templates", () => {
  for (const cls of [".resume-page", ".template-classic", ".template-modern", ".template-compact"]) {
    assert.ok(css.includes(cls), `missing ${cls}`)
  }
})

test("print rules isolate the resume page", () => {
  assert.match(css, /@media print/)
  const print = css.slice(css.indexOf("@media print"))
  assert.match(print, /body \*\s*{[^}]*visibility:\s*hidden/s)
  assert.match(print, /\.resume-page,\s*\.resume-page \*\s*{[^}]*visibility:\s*visible/s)
  assert.match(print, /\.resume-page[^{]*{[^}]*box-shadow:\s*none/s)
  assert.match(print, /width:\s*100%\s*!important/)
})

test("touch targets and mobile layout are present", () => {
  assert.match(css, /min-height:\s*44px/)
  assert.match(css, /@media \(max-width:\s*900px\)/)
  assert.match(css, /@media \(max-width:\s*720px\)/)
  assert.match(css, /@media \(max-width:\s*400px\)/)
})

test("the stylesheet does not restyle bare elements globally", () => {
  assert.ok(!/(^|\n)\s*button\s*\{/.test(css), "no bare button selector")
  assert.ok(!/(^|\n)\s*input\s*\{/.test(css), "no bare input selector")
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-styles.test.cjs`
Expected: FAIL — `ENOENT` for `src/resume-studio.css`.

- [ ] **Step 3: Write the stylesheet**

Create `src/resume-studio.css`. The app's tokens are `--bg`, `--surface`, `--surface-hover`, `--border`, `--muted`, `--text`, `--accent`, `--accent-ink`, `--ok-ink`, `--danger-ink`; use those, never new hard-coded colors for chrome.

```css
.resume-studio {
  display: grid;
  gap: 16px;
  padding: 4px 0 32px;
}

.resume-mode-switch {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  justify-self: start;
}

.resume-mode-switch button {
  min-height: 44px;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-weight: 600;
  cursor: pointer;
}

.resume-mode-switch button.active {
  background: var(--accent);
  color: var(--accent-ink);
}

.resume-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
  min-width: 0;
}

.resume-editor-column,
.resume-preview-column,
.resume-editor,
.resume-preview-pane {
  min-width: 0;
}

.resume-editor,
.resume-preview-pane {
  display: grid;
  gap: 14px;
}

.resume-section {
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
}

.resume-section.is-hidden {
  opacity: 0.55;
}

.resume-section.is-dragging {
  opacity: 0.4;
}

.resume-section.is-drop-target {
  border-color: var(--accent);
  box-shadow: 0 0 0 1px var(--accent);
}

.resume-drag-handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 28px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: grab;
  touch-action: none;
}

.resume-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
}

.resume-section-title {
  flex: 1;
  min-width: 0;
  font-weight: 700;
  font-size: 16px;
  border: 0;
  background: transparent;
  color: var(--text);
}

.resume-section-count {
  font-size: 12px;
  color: var(--muted);
}

.resume-section-tools,
.resume-bullet-tools,
.resume-toolbar-group {
  display: flex;
  gap: 4px;
}

.resume-section-tools button,
.resume-bullet-tools button,
.resume-toolbar button {
  display: inline-grid;
  place-items: center;
  min-width: 44px;
  min-height: 44px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
}

.resume-section-tools button:disabled,
.resume-bullet-tools button:disabled,
.resume-toolbar button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.resume-section-body {
  display: grid;
  gap: 12px;
  padding: 14px;
}

.resume-entry {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px dashed var(--border);
  border-radius: 12px;
}

.resume-field-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.resume-field-row--three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.resume-field-row label,
.resume-section-body label {
  font-size: 13px;
  color: var(--muted);
}

.resume-field-row input,
.resume-section-body input,
.resume-section-body textarea,
.resume-skills input,
.resume-start textarea {
  width: 100%;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg);
  color: var(--text);
  font: inherit;
}

.resume-bullet-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: start;
}

.resume-bullets {
  display: grid;
  gap: 8px;
}

.resume-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.resume-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  font-size: 13px;
}

.resume-chip button {
  display: inline-grid;
  place-items: center;
  min-width: 24px;
  min-height: 24px;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}

.resume-chip--add {
  cursor: pointer;
  color: var(--accent);
  border-color: var(--accent);
}

.resume-add,
.resume-remove-entry {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 14px;
  border: 1px dashed var(--border);
  border-radius: 10px;
  background: transparent;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}

.resume-remove-entry {
  border-style: solid;
  color: var(--danger-ink);
}

.resume-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.resume-save-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--muted);
}

.resume-save-status.save-saved {
  color: var(--ok-ink);
}

.resume-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  font-size: 13px;
}

.resume-banner--error {
  border-color: var(--danger-ink);
  color: var(--danger-ink);
  flex-wrap: wrap;
}

.resume-banner-actions {
  display: flex;
  gap: 12px;
  margin-left: auto;
}

.resume-start {
  display: grid;
  gap: 12px;
  padding: 18px;
}

.resume-start-actions,
.resume-export-row,
.resume-preview-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.resume-preview-controls {
  justify-content: space-between;
}

.resume-segmented {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: 10px;
}

.resume-segmented button {
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}

.resume-segmented button.active {
  background: var(--accent);
  color: var(--accent-ink);
}

.resume-page-count {
  font-size: 13px;
  color: var(--muted);
}

.resume-warning,
.resume-blocked {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  font-size: 13px;
}

.resume-warning {
  color: var(--warn-ink);
  background: rgba(245, 158, 11, 0.1);
}

.resume-blocked {
  color: var(--danger-ink);
  background: rgba(248, 113, 113, 0.1);
}

.resume-preview-scroll {
  overflow: auto;
  padding: 8px 0;
}

.resume-preview-frame {
  position: relative;
  width: 100%;
}

.resume-page {
  /* Scaled from the top-left inside the frame, so it must not self-centre. */
  margin: 0;
  background: #ffffff;
  color: #111827;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
  overflow-wrap: break-word;
}

.resume-page-break {
  border-top: 1px dashed #cbd5e1;
  margin: 12px 0;
}

.resume-line--name {
  font-weight: 700;
}

.resume-line--heading {
  font-weight: 700;
}

.resume-line--entry {
  font-weight: 600;
}

.resume-line--bullet {
  padding-left: 2px;
}

.template-modern .resume-line--heading {
  color: #0f766e;
}

.template-classic .resume-line--heading {
  color: #111827;
}

.template-compact .resume-line--heading {
  color: #1f2937;
}

.resume-draft-check {
  display: grid;
  gap: 10px;
  padding: 16px;
}

.resume-draft-score {
  display: flex;
  align-items: baseline;
  gap: 4px;
}

.resume-draft-score strong {
  font-size: 32px;
}

.resume-missing-terms {
  display: grid;
  gap: 8px;
}

.resume-mobile-toggle {
  display: none;
}

@media (max-width: 900px) {
  .resume-workspace {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 720px) {
  .resume-mobile-toggle {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
  }

  .resume-workspace.mobile-edit .resume-preview-column,
  .resume-workspace.mobile-preview .resume-editor-column {
    display: none;
  }
}

/* On touch there is no hover drag affordance; the arrow buttons are the way to reorder. */
@media (hover: none) {
  .resume-drag-handle {
    display: none;
  }
}

@media (max-width: 400px) {
  .resume-field-row,
  .resume-field-row--three {
    grid-template-columns: minmax(0, 1fr);
  }

  .resume-section-tools {
    flex-wrap: wrap;
  }
}

@media print {
  body * {
    visibility: hidden;
  }

  .resume-page,
  .resume-page * {
    visibility: visible;
  }

  .resume-page {
    position: absolute;
    left: 0;
    top: 0;
    width: 100% !important;
    min-height: 0 !important;
    max-width: none !important;
    margin: 0 !important;
    padding: 12mm !important;
    box-shadow: none !important;
    transform: none !important;
  }

  .resume-preview-frame {
    height: auto !important;
  }

  .resume-page-break {
    border: 0;
    margin: 0;
    page-break-after: always;
    break-after: page;
  }
}
```

- [ ] **Step 4: Import it**

In `src/main.tsx`, after the `./index.css` import:

```ts
import "./resume-studio.css"
```

- [ ] **Step 5: Run the stylesheet test**

Run: `node --require ./tests/sync-lazy.cjs --test tests/resume-studio-styles.test.cjs`
Expected: PASS — 4 tests, 0 failures.

- [ ] **Step 6: Build and commit**

```bash
npx tsc --noEmit
npm run build
git add src/resume-studio.css src/main.tsx tests/resume-studio-styles.test.cjs
git commit -m "feat: add resume studio styles and print isolation"
```

---

### Task 14: Full verification

**Files:**
- No new source files. This task runs the suite and records what actually happened.

- [ ] **Step 1: Run the full suite**

Run: `npm run test`
Expected: every pre-existing test still passes, plus the six new `resume-studio-*` suites. The full suite needs `--expose-gc` and should run detached to a log (see the test-sandbox memory note); do not pipe it through `tail`.

- [ ] **Step 2: Type-check and build**

```bash
npx tsc --noEmit
npm run build
```
Expected: both exit 0.

- [ ] **Step 3: Format, then re-verify**

```bash
npm run format
npx tsc --noEmit
npm run build
```
`oxfmt` is known to drop semicolons inside inline object types and cast parentheses. Re-running the type-check and build after formatting is mandatory.

- [ ] **Step 4: Manual browser pass**

Open the running dev server and walk the flow, watching the console for errors:

1. Open the Resume Studio card; confirm Check mode works with no account and the original checker copy is intact.
2. Paste a resume, click **Split into sections**, confirm sections and bullets appear and the parse note reports counts.
3. Edit a header field and a bullet; add and remove a skill; reorder a section with the arrow buttons, then drag it by the grip handle; confirm text inside the section is still selectable; hide and re-show a section; undo and redo.
4. Switch through all three templates and both page sizes; confirm the page box and type change, and that the preview shrinks to the column instead of clipping at 900 px and 360 px.
5. Export PDF, Print / Save as PDF, DOCX, and copy text; open the PDF and DOCX and confirm content matches the preview.
6. Sign out; open Build; confirm the sign-in prompt appears with the free-checker escape hatch and no pricing.
7. Sign in, edit, refresh; confirm the draft restores and the restore banner shows.
8. Open a second tab on the same account, edit there, then edit in the first tab; confirm the stale save is refused and both **Reload the newer version** and **Overwrite with mine** appear and each does what it says.
9. Resize to 360 px; confirm the edit/preview toggle appears and only one column shows.
10. Delete the draft; confirm the confirmation dialog appears and the draft clears.

- [ ] **Step 5: Clean up fixtures**

Delete any temp files created during the pass (for example `tmp-resume-fixture.docx`). Confirm `git status` lists only intended resume-studio files — other sessions have uncommitted work in this tree, so never stage with `git add -A`.

---

### Task 15: Sample resume

**Files:**
- No source changes. Produces a sample artifact for the user to judge.

- [ ] **Step 1: Build the sample in the app**

Open Resume Studio, sign in, and write a realistic resume for a mid-level software engineer: name, target title, contact line, a two-line summary, two roles with three bullets each (numbers in at least three bullets), education, and eight skills.

- [ ] **Step 2: Export every format**

Download the PDF and DOCX and copy the plain text. Save them where the user can open them.

- [ ] **Step 3: Report honestly**

Show the plain text in chat plus the file names. State what the tool does well — clean ATS-readable structure, consistent sections, keyword coverage against a posting — and where it is limited: heuristic parsing can misfile an unusual layout, there is no spell-check, and PDF text is limited to WinAnsi characters so accents outside that set need Print or DOCX.


