# Resume Studio (Check + Build) — Design

Date: 2026-12-06
Status: awaiting user review
Product: MasterfilePro

## 1. Summary

The existing `resume-checker` card becomes **Resume Studio**, one surface with two modes:

1. **Check** — today's behaviour, unchanged: paste a resume, optionally a job post, get
   an ATS score, failing checks, missing keywords and suggestions. Open to everyone.
2. **Build** — a structured resume editor with three ATS-safe templates, a live preview,
   and PDF / DOCX / plain-text export. Requires a signed-in account.

Everything runs on the device. No Gemini, no server call, no upload, no new dependency.
The score is produced by the existing `analyzeResume` and re-used inside Build mode.

## 2. Goals

- Score a resume without creating anything (unchanged, no sign-in).
- Start from a pasted resume that is split into editable sections, or from a blank page.
- Produce a clean, ATS-safe, print-correct resume in one of three templates.
- Export a direct `.pdf`, a printable PDF, a `.docx`, and copyable plain text.
- Autosave the draft on this device and restore it on return, with an explicit Clear.
- Score the draft in place and jump from a failing check to the section that fixes it.
- Work at 360 px as well as desktop.

## 3. Non-goals (v1)

- Uploading a resume file (`pdf`/`docx`) and parsing it. Paste is the only import.
- AI-written prose, bullet rewriting, or translation. All help is rule-based.
- Accounts storing resumes in the cloud, multi-device sync, or a resume library.
- Free-form layout: drag-positioned blocks, columns, photos, icons or colour themes.
- Cover letters, LinkedIn import, job-application tracking.
- Templates beyond the three above; per-template font uploads.
- Real decryption or PDF/A compliance. See §10 for the honest export limits.

## 4. Product behaviour

### 4.1 Check mode (unchanged)

Paste resume + optional job description. Live score, five checks with pass/fix detail,
missing terms, suggestions, Copy report, and the "everything is analysed on this device"
note. No sign-in, no storage, no export. This is the current `ResumeCheckerTool`, moved
into the new shell as the Check tab.

### 4.2 Build mode entry

Two equal choices above the editor:

- **Paste and restructure** (default) — a large textarea plus "Split into sections".
  The parser (§6.1) fills the editor; every section stays editable and nothing is lost.
- **Start blank** — creates the default section order with empty fields.

After a split, the user lands directly in the editor with the first incomplete field
focused. The pasted text is kept in memory only until the split succeeds, so a failed
split never destroys the user's paste.

### 4.3 The editor

Left column = editor, right column = live preview (stacks under the editor below 900 px).

**Header fields:** full name, target title, email, phone, location, website/LinkedIn.
**Sections:** Summary, Experience, Education, Skills, Projects, Certifications, plus any
number of Custom sections. Each section can be renamed, reordered (up/down buttons and
drag), hidden from export, or deleted.

**Experience / Education / Projects entries:** title, organisation, location, start,
end, and bullets. Dates are free text ("Mar 2021"–"Present"); the app never invents,
reformats or validates a date beyond flagging an empty start. Bullets are single lines,
each editable, addable, removable and reorderable.

**Skills** is a chip list: add on Enter or comma, remove with the chip's ×, and accept
suggested chips from a missing-keyword check with one tap.

**Editing discipline:** every structural change (add/remove/reorder/rename/edit) goes
through the model's history stack, so Undo/Redo buttons and Ctrl/Cmd+Z / Shift+Ctrl/Cmd+Z
work with a 50-step limit. Autosave lands after the change settles (§5.2).

### 4.4 Templates

Three, chosen from a segmented control; switching is instant and never changes content.

| Template | Face | Margins | Body | Signature |
| --- | --- | --- | --- | --- |
| Classic | serif (Georgia / Times) | 0.75 in | 10.5 pt | Name in small caps, thin rule under each heading |
| Modern | sans (DM Sans / Helvetica) | 0.7 in | 10 pt | One accent rule under the name; headings in accent ink |
| Compact | sans (Arial / Helvetica) | 0.5 in | 9.5 pt | Tight leading for two-page resumes, no rules |

All three are single-column, real text, no tables, no text boxes, no images — the
properties ATS parsers read reliably. Page size (A4 / Letter) is a second control, and
headers/footers are off by default.

### 4.5 Preview and page count

The preview renders the exact template tokens (margins, sizes, leading) at page width,
scaled with CSS `transform` to fit the column. It shows page boundaries and a live
"1 page / 2 pages" read-out. Above two pages the read-out turns into a plain warning
with the Compact suggestion.

### 4.6 Export

Four actions in the preview toolbar:

- **Download PDF** — `pdf-lib`, direct blob download, no dialog.
- **Print / Save as PDF** — `window.print()` with a print stylesheet that isolates the
  resume at true page size. Best typography; needs the user's print dialog.
- **Download Word (.docx)** — `jszip` + hand-written OOXML, opens cleanly in Word,
  Google Docs and LibreOffice.
- **Copy plain text** — heading-cased sections and hyphen-free bullet lines.

Filenames default to `<name>-resume.pdf|docx` with a safe fallback when the name is
empty. Every export is blocked with an inline reason when the required content is
missing (see §9).

### 4.7 Check this draft

One button in Build mode runs the existing `analyzeResume(toPlainText(doc), jobDescription)`
inside the page. Results appear in a compact card with the same score ring and check rows.

- Each failing check shows a **Fix** control that scrolls to and focuses the relevant
  section: Contact → header, Length → Summary/Experience, Core sections → section
  manager, Measurable results → first Experience bullet, Keyword coverage → Skills chips.
- Missing job terms render as chips with a "+" that appends to Skills. The chip is
  labelled "add" and marked as a suggestion, so the user never gets an unexplained word.
- The optional job description lives in a collapsible field above the check card and is
  not part of the saved resume.

### 4.8 Mobile

Single column; the preview is reachable through a "Preview" toggle that replaces the
editor (never a squeezed side-by-side). Section cards collapse to one-line headers with
an item count. All controls ≥ 44 px, no hover-only affordances, and drag handles are
hidden in favour of explicit up/down buttons on touch (`(hover: none)`).
## 5. Access and persistence

### 5.1 Sign-in requirement for Build only

The gate lives inside the tool, not the router. `Tool` gains no sign-in field, and
`App.tsx` is unchanged: `resume-checker` keeps rendering normally for everyone, so the
free checker is never behind a wall and a signed-out visitor is never bounced to a sign-in
page just to score a resume.

Inside `ResumeStudio`, Build mode checks `getCurrentUser()` on render and on every
`onAuthStateChanged`. Signed out, the Build pane renders `ResumeSignInPrompt` in place of
the editor and preview. Check mode stays fully usable beside it.

The prompt is deliberately *not* `ProActivationModal` — that surface says "Account
Required to Subscribe" and shows pricing, and nothing here is for sale.

- Copy: "Resume Studio's builder saves your draft to your account. Sign in to start,
  or use the checker without an account."
- Primary action sets `sessionStorage["masterfilepro-post-auth-redirect"] = "resume-checker"`
  and navigates to `sign-in` — the same mechanism `ProActivationModal` uses
  (`src/ProActivationModal.tsx:125`), so the user returns to the tool after auth.
- Secondary action switches to Check mode **without** an account, which is already
  permitted. This keeps the gate from being a dead end for someone who only wants a score.
- Signing out while in Build mode returns the user to the prompt and does not delete the
  saved draft.

No tier logic changes: `getToolTier`, `canUserAccessTool` and `canUseToolNow` are
untouched, and the resume tool stays standard tier.

### 5.2 Device-local autosave

- Database `masterfilepro-resume`, version 1, one store `drafts` keyed by `ownerId`
  (the signed-in user id), record shape `{ ownerId, revision, updatedAt, document }`.
- A single record per user — no library, no naming. Signing in as a different user in the
  same browser yields that user's own draft; a signed-out visitor never reads a draft.
- Autosave debounces 800 ms after the last edit and flushes on `pagehide` and
  `visibilitychange` (hidden). The status line reads "Draft saved on this device",
  "Saving…", "Saved on this device", or "Not saved"; a failure also shows a banner with
  the reason so the user knows to export.
- Opening the tool with a stored draft restores it and shows a dismissible
  "Restored your saved draft" note. No modal, no blocking dialog.
- **Clear saved draft** is a labelled control in the editor toolbar, asks once, deletes the
  record and resets the editor to the blank start.
- `revision` guards a second tab: a save whose base revision is stale is refused, and the
  UI offers "Reload the newer version" or "Overwrite with mine". The first save claims
  revision 1.
- Storage failure (private window, quota, blocked IndexedDB) downgrades to memory-only
  with a persistent banner and keeps editing and export working.
- `navigator.storage.persist()` is requested on the first successful save.
- Storage is touched only after mount and behind feature detection, so a browser without
  IndexedDB renders the editor instead of crashing.
- Copy is customer-facing: "saved on this device", never provider or storage jargon.

The `audioEditor/storage.ts` module is the reference for the request/idempotent-open
pattern; this store is simpler (one record, no blobs) and should not import from it.

## 6. Data model and parsing

### 6.1 Model

```ts
type SectionKind =
  | "summary" | "experience" | "education" | "skills"
  | "projects" | "certifications" | "custom"

interface Entry {
  id: string
  title: string
  organisation: string
  location: string
  start: string          // free text, e.g. "Mar 2021"
  end: string            // free text, e.g. "Present"
  bullets: string[]
}

interface Section {
  id: string
  kind: SectionKind
  heading: string        // editable label, defaults per kind
  visible: boolean
  text?: string          // summary and custom sections
  items?: Entry[]        // experience, education, projects, certifications
  skills?: string[]      // skills only
}

interface ResumeDocument {
  header: {
    name: string
    title: string
    email: string
    phone: string
    location: string
    link: string
  }
  sections: Section[]
  template: "classic" | "modern" | "compact"
  pageSize: "a4" | "letter"
  updatedAt: number
}
```

Rules:
- Section order in the array is the render order; there is exactly one section per kind
  except `custom`, which may repeat.
- An empty string is valid and renders as nothing; a section with no visible content is
  skipped by the renderer rather than printing an empty heading.
- `documentText(doc)` flattens the document into plain text in render order and is the
  single input to `analyzeResume`, so the score always matches the exported content.
- `emptyDocument()` returns the default order: Summary, Experience, Education, Skills,
  Projects — with everything empty and `template: "modern"`, `pageSize: "a4"`.
- All mutations are pure functions in `model.ts` returning a new document, mirroring the
  `audioEditor/model.ts` style (no classes, no mutation of inputs).

### 6.2 Paste parser

`parseResumeText(text): ResumeDocument` is pure and heuristic, never destructive.

1. Normalise line endings and trim trailing spaces. Preserve blank lines as separators.
2. **Header detection** — the first block before any recognised heading is scanned for an
   email, a phone number, and a name line. The name is the first short line with no
   digits and no `@`; the title is the next such line if it exists and is short.
3. **Heading detection** — a line is a heading when it is short (≤ 40 chars), has no
   trailing period, and matches one of: a known alias set per kind (`work experience`,
   `employment`, `professional experience` → experience; `education`, `academics` →
   education; `skills`, `technical skills`, `core competencies` → skills; `projects` →
   projects; `certifications`, `licences` → certifications; `summary`, `profile`,
   `objective` → summary), or the ALL-CAPS / Title-Case-with-no-ending-punctuation
   pattern. Case-insensitive matching.
4. **Bullets** — lines starting with `-`, `–`, `—`, `*`, `•`, or `·` are bullets. Lines
   beginning with a digit-plus-dot in an entry block are bullets too (common in exports).
5. **Entry splitting** — inside experience/education/projects, a non-bullet line that
   contains a year (`19xx`/`20xx`) or a date range is treated as an entry header; the line
   is split on `|`, `–`, `—` or a run of 2+ spaces into title / organisation / dates, and
   a trailing date-like fragment becomes `start`/`end` when it parses unambiguously.
   Anything ambiguous stays in `title` as raw text rather than being guessed.
6. **Skills** — comma-, pipe-, slash- or bullet-separated tokens become chips; trailing
   periods are stripped; duplicates are dropped case-insensitively.
7. **Unrecognised content** — if text appears before the first heading but yields no
   header fields, or under a heading with no known kind, it becomes a `custom` section
   with its original lines as bullets. Nothing is discarded.
8. The parser reports a summary (`{ sections: number; bullets: number; unmatchedLines: number }`)
   so the UI can say "Found 4 sections and 12 bullets; 3 lines were kept under Other."

The parser must never throw on arbitrary input, including a pasted PDF dump, a table, or
a single line.

### 6.3 Plain text

`documentText` writes `Name`, `Title`, contact line joined by ` · `, then each visible
section as `HEADING` (upper-cased) followed by text, entry header lines, and `- bullet`
lines. This is both the scoring input and the "Copy plain text" export, so they cannot
disagree.

## 7. Rendering and export

### 7.1 One token source

`templates.ts` exports a `TemplateSpec` per template: page margins, base font size,
leading, heading size/weight/transform, name size/weight, accent colour, entry gap,
bullet indent, and `printFontFamily` / `pdfFont` names. Two consumers read it:

- **`render.ts`** → `renderLines(doc, spec, pageSize)` produces a page-agnostic line
  stream: `{ kind: "name"|"title"|"contact"|"heading"|"text"|"entry"|"bullet"|"spacer", text, indent }`.
- **`ResumePreview.tsx`** draws that stream with CSS custom properties derived from the
  same spec, so the on-screen preview and the PDF agree on order and indentation.

Pagination lives in `paginate.ts`: given the measured line heights from the spec and the
page height, it returns pages of line indices. Rules: a heading is never last on a page;
an entry header is never separated from its first bullet; and a bullet is never split.
Print CSS and `pdf-lib` both consume the same page arrays, so print, PDF and the preview
page boundaries match.

### 7.2 Direct PDF (`pdf-lib`)

- `PDFDocument.create()`, `StandardFonts.TimesRoman`/`TimesRomanBold`/`Helvetica`/
  `HelveticaBold` embedded per template, A4 (595.28 × 841.89 pt) or Letter (612 × 792 pt).
- Text is measured with `font.widthOfTextAtSize` and wrapped by word to the content
  width; long unbroken tokens (URLs, emails) are broken by character with a visible
  continuation, never overflowing the margin.
- Draw order follows `paginate` output; each page gets the template's name/heading styles.
- Colours use `rgb()` with values from the spec, and the accent is only used where the
  template defines it.
- Output: `Blob` with `application/pdf`, downloaded through the existing `downloadBlob`
  helper in `EverydayTools.tsx:53`.

### 7.3 Print path

`window.print()` with a scoped print stylesheet: everything except the resume page is
hidden (the `visitor-pass.css` `@media print` block is the precedent), the resume is
positioned at page origin with the template's real margins, `@page { size: A4|Letter }`
is set from the current page-size choice, and `print-color-adjust: exact` is applied only
if the template uses the accent. Preview is forced visible before printing even on mobile.

### 7.4 DOCX

No new dependency: `jszip` is installed and `src/services.ts:1123` already builds a valid
OOXML package (`[Content_Types].xml`, `_rels/.rels`, `word/_rels/document.xml.rels`,
`word/styles.xml`) with `escapeXml` at `src/services.ts:4080`.

`resumeDocx.ts` builds its own package rather than reusing the merge path, because a
resume needs named styles, not stitched body XML:

- `word/styles.xml` defines `Normal`, `ResumeName`, `ResumeTitle`, `ResumeHeading`,
  `ResumeEntry`, `ResumeBullet` with the template's fonts and sizes, so the file looks
  intentional in Word and stays editable.
- `word/document.xml` emits one paragraph per line from the same line stream, using the
  paragraph style per line kind, `w:ind` for bullets, and `w:numbering` omitted in favour
  of a literal `•` character plus hanging indent — ATS-safe and avoids shipping a
  numbering part.
- Page size and margins come from `w:sectPr` (`w:pgSz`, `w:pgMar`) in twips.
- Section headings repeat, entries keep title/organisation/dates on one line separated by
  tabs with a right-aligned tab stop at the content width.

### 7.5 Copy plain text

`navigator.clipboard.writeText(documentText(doc))` with a success toast and a
failure toast that tells the user to select the preview instead. No fallback textarea.

## 8. Editor components

```
src/ResumeStudio.tsx          shell: mode switch, sign-in prompt, restore banner, layout
src/resumeStudio/ResumeSignInPrompt.tsx  Build-mode sign-in gate (not a paywall)
src/resumeStudio/model.ts     types, emptyDocument, pure mutations, documentText
src/resumeStudio/parse.ts     parseResumeText + ParseSummary
src/resumeStudio/templates.ts TemplateSpec for classic / modern / compact
src/resumeStudio/render.ts    renderLines + paginate
src/resumeStudio/pdf.ts       exportPdf(doc) -> Blob
src/resumeStudio/docx.ts      exportDocx(doc) -> Blob
src/resumeStudio/storage.ts   IndexedDB draft store (load/save/clear, revision)
src/resumeStudio/ResumePreview.tsx  preview surface + toolbar
src/resumeStudio/Editor*.tsx  HeaderFields, SectionCard, EntryEditor, SkillsEditor
src/resume-studio.css         editor, preview, print stylesheet
```

`model.ts`, `parse.ts`, `render.ts`, `pdf.ts`, `docx.ts` and `storage.ts` are
framework-free and directly unit-testable; only the `.tsx` files import React. This keeps
`EverydayTools.tsx` (already 1562 lines) from growing: the shell mounts
`<ResumeStudio />` at `EverydayTools.tsx:1546`, and nothing else moves into that file.

Existing file edits:

- `src/config.ts` — retitle the `resume-checker` card to "Resume Studio" and update the
  description to mention building. No new `Tool` field.
- `src/EverydayTools.tsx` — replace the inline `ResumeCheckerTool` body with
  `<ResumeStudio />`; keep the Check UI as a component inside it.
- `src/App.tsx` — no change. The Build gate is inside the studio (§5.1), so Check mode
  stays reachable while signed out.
- `src/everydayToolIds.ts` — no change (id stays `resume-checker`; the route must not move,
  so existing links and search results keep working).
- `src/toolSearch.ts` — add a synonym group `["resume", "cv", "ats", "curriculum", "vitae"]`.

## 9. Limits, errors and empty states

- **Export gating.** PDF and DOCX require a name plus at least one visible section with
  content. Otherwise the buttons stay enabled and, on click, scroll to the specific
  missing field with an inline message. Never a disabled button with no explanation.
- **Name is required** for a filename; without it the export uses `resume.pdf` and the
  inline hint appears at the name field.
- **Over two pages** — warning, not a block; export still proceeds.
- **Non-Latin characters** — `pdf-lib` standard fonts are WinAnsi and cannot encode
  Cyrillic, Greek, CJK, Arabic or Indic script. Detection runs at export: if any
  character falls outside the encodable set, the PDF export shows a blocking explanation
  naming the offending text and offers **Print / Save as PDF** (browser fonts handle it)
  or DOCX. Never emit tofu or silently drop characters.
- **Print pop-ups** — printing is not blocking; if `window.print` throws, an inline
  message names the browser's print shortcut.
- **Storage errors** are covered in §5.2.
- **Parser notices** are informational and dismissible, never modal.
- All copy is customer-facing; no provider, key, database or API wording appears.

## 10. Testing plan

1. **Model tests (`tests/resume-studio-model.test.cjs`, TDD first):** `emptyDocument`
   defaults, every mutation (add/remove/reorder/rename/hide section, entry and bullet
   edits, skill add/remove/dedupe case-insensitively), history push/invalidate at the
   50-step cap, `documentText` order and formatting, and that an empty section is skipped.
2. **Parser tests (`tests/resume-studio-parse.test.cjs`):** a realistic pasted resume with
   all six kinds, alias headings, bullet glyph variants, date-range entry headers, an
   unrecognised heading kept as `custom`, a paste with no headings at all, a single line,
   a table-like paste, and a PDF-dump paste with wrapped lines. Assert nothing throws and
   no line is dropped (reconstructed text contains every non-empty input line).
3. **Render/pagination tests:** line stream order per template, heading never orphaned at
   the bottom of a page, a bullet never split, page count stable for a known fixture at
   A4 and Letter, and the two-page warning threshold.
4. **DOCX tests:** `exportDocx` output unzipped with `jszip`; assert all four parts exist,
   `[Content_Types].xml` declares the document part, the paragraph count matches the line
   stream, XML is well-formed, `&`/`<`/`>` in user text are escaped, and page size
   appears in `sectPr`.
5. **PDF tests:** `exportPdf` returns a `%PDF` header, the expected page count for a
   fixture, and throws the documented `UnsupportedCharacters` error for a Cyrillic name
   (asserting the error names the text rather than producing a broken file).
6. **Storage tests (`fake-indexeddb`, already a dev dependency):** save/load roundtrip,
   per-user isolation, stale revision refused, clear removes the record, and a thrown
   quota error surfaces as the failure status.
7. **Gate tests:** the shell renders the sign-in prompt for a signed-out Build attempt
   while Check stays usable, and `getToolTier` is unaffected; the existing
   `everyday-utils` scoring test still passes unchanged.
8. **Static checks:** `npx tsc --noEmit`, `npm run build`, plus the usual bundled
   formatter warning from project memory — re-run both after `npm run format`.
9. **Manual browser pass (in-app browser):** paste a real resume → verify every section is
   editable and no content was lost; switch all three templates and both page sizes;
   export PDF, print to PDF, DOCX (open the DOCX to confirm it is valid) and copy text;
   sign out and confirm Check still works while Build asks for sign-in; refresh to confirm
   the draft restores; open a second tab to confirm the stale-write guard; check 360 px
   with the Preview toggle. Temporary fixtures are deleted after the run.

## 11. Risks and open decisions

- **Design quality is front-loaded, not generated.** The templates are hand-tuned, so the
  output looks professional and consistent, but it will not vary its layout to suit content
  the way a human designer would. Content help is rule-based: completeness, metrics, verbs
  and keyword fit — not model-quality prose. This is the accepted cost of local-only.
- **Date parsing is intentionally shallow.** Guessing formats on paste risks corrupting
  real dates, so ambiguous text stays raw. Users edit it themselves.
- **`pdf-lib` pagination is ours.** Manual page-break rules are the main fidelity risk;
  the pagination tests and the print path are the safety net, and the print path is always
  offered as the higher-fidelity fallback.
- **DOCX fidelity is approximate.** Word may reflow slightly because we choose fonts by
  name rather than embedding them. Acceptable: content, order and structure are exact.
- **One draft per account per browser** is deliberate for v1 (no library). If users ask
  for multiple resumes, that is a follow-up with its own spec.
- Open: whether A4 or Letter should be the default for a Ghana-based audience. Proposal is
  **A4**, since the product's primary users are not US-based, with the choice remembered
  per device.
- Open: whether the card should be renamed from "Resume & ATS Checker" to
  "Resume Studio". Proposal: rename the **card title** to "Resume Studio" and keep the
  description mentioning scores and ATS, so search still hits "ATS".

## 12. Dependencies

None added. `pdf-lib` and `jszip` are installed; `fake-indexeddb` is already a dev
dependency for storage tests. No lockfile, `package.json` or deploy change is required.
The design document stays uncommitted until the user approves it; implementation waits for
the written implementation plan.


