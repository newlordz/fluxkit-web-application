const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadModule(relativePath, cache = new Map()) {
  const fullPath = path.resolve(relativePath)
  if (cache.has(fullPath)) return cache.get(fullPath)
  const source = fs.readFileSync(fullPath, "utf8")
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText
  const exports = {}
  cache.set(fullPath, exports)
  vm.runInNewContext(
    code,
    {
      exports,
      module: { exports },
      require: (id) => {
        if (id.startsWith(".")) {
          const base = path.resolve(path.dirname(fullPath), id)
          const resolved = [base, `${base}.ts`, `${base}.tsx`].find((candidate) =>
            fs.existsSync(candidate),
          )
          if (resolved) return loadModule(resolved, cache)
        }
        return require(id)
      },
      console,
    },
    { filename: fullPath },
  )
  return exports
}

const writing = loadModule("src/aiWritingTools.ts")

test("grammar checker finds mechanical slips and cleans them", () => {
  const result = writing.checkGrammarAndClarity(
    "i think the the report is fine.We should send it now .",
  )
  assert.ok(result.score < 100)
  assert.ok(result.score >= 0)
  const ids = result.issues.map((issue) => issue.id)
  assert.ok(ids.includes("repeated-word"))
  assert.ok(ids.includes("lowercase-i"))
  assert.ok(ids.includes("space-before-punctuation"))
  assert.ok(ids.includes("missing-space-after-sentence"))
  assert.doesNotMatch(result.cleanedText, /\bthe the\b/)
  assert.doesNotMatch(result.cleanedText, /\s\./)
  assert.match(result.cleanedText, /^I think/)
  assert.match(result.cleanedText, /fine\. We should/)
  assert.match(result.cleanedText, /now\.$/)
  assert.match(result.formattedReport, /Clarity score: \d+\/100/)
  assert.match(result.formattedReport, /Cleaned version/)
})

test("grammar checker leaves clean text at a perfect score", () => {
  const result = writing.checkGrammarAndClarity(
    "The team reviewed the draft. We will send it on Friday.",
  )
  assert.equal(result.issueCount, 0)
  assert.equal(result.score, 100)
  assert.match(result.formattedReport, /No issues found/)
})

test("grammar focus filters mechanical issues from clarity issues", () => {
  const text = "The report was reviewed by the team and it was very long."
  const grammar = writing.checkGrammarAndClarity(text, { focus: "grammar" })
  const clarity = writing.checkGrammarAndClarity(text, { focus: "clarity" })
  assert.ok(grammar.issues.every((issue) => issue.id !== "passive-voice"))
  assert.ok(clarity.issues.some((issue) => issue.id === "passive-voice"))
  assert.ok(clarity.issues.some((issue) => issue.id === "filler-words"))
})

test("tone checker reads warm language as friendly", () => {
  const result = writing.analyzeTone(
    "Hi team, thanks so much for the help. We're really happy with the progress and appreciate everyone's patience. Hope you're well!",
  )
  assert.equal(result.dominantTone, "Friendly")
  assert.ok(result.scores[0].score > 0)
  assert.match(result.summary, /friendly/i)
  assert.ok(result.evidence.length > 0)
  assert.match(result.formattedReport, /Tone mix/)
})

test("tone checker reads formal language as formal", () => {
  const result = writing.analyzeTone(
    "Pursuant to our discussion, please find the aforementioned documentation attached. Kindly review the respective sections and provide your feedback accordingly.",
  )
  assert.equal(result.dominantTone, "Formal")
  assert.equal(result.contractionCount, 0)
})

test("tone checker falls back to neutral without signals", () => {
  const result = writing.analyzeTone("The file is saved to the folder.")
  assert.equal(result.dominantTone, "Neutral")
  assert.match(result.summary, /neutral/i)
})

test("subject line generator returns ranked, length-aware ideas", () => {
  const result = writing.generateSubjectLines(
    "Notes about the Q4 budget review meeting with finance.",
    { messageType: "request", recipient: "Ama Mensah" },
  )
  assert.ok(result.subjects.length >= 4)
  assert.ok(result.subjects.some((idea) => idea.text.includes("Ama")))
  for (const idea of result.subjects) {
    assert.equal(idea.chars, Array.from(idea.text).length)
    assert.ok(idea.style)
  }
  assert.ok(result.bestPick.length > 0)
  assert.ok(Array.from(result.bestPick).length <= 60)
  assert.match(result.formattedReport, /Best pick:/)
  assert.match(result.formattedReport, /Recipient: Ama Mensah/)
})

test("subject line topic is trimmed to a readable phrase", () => {
  const result = writing.generateSubjectLines(
    "Re: Kickoff planning for the new customer portal launch across three regions",
    { messageType: "follow-up" },
  )
  assert.ok(result.topic.length <= 71)
  assert.doesNotMatch(result.topic, /^Re:/i)
})

test("newsletter context does not duplicate its own opener", () => {
  const result = writing.generateSubjectLines(
    "This week in product: new offline mode and faster exports.",
    { messageType: "newsletter" },
  )
  assert.equal(result.topic, "new offline mode and faster exports")
  assert.ok(result.subjects.some((idea) => idea.text.startsWith("This week: new offline mode")))
  assert.ok(!result.subjects.some((idea) => /this week: this week/i.test(idea.text)))
})

test("blog outline scales with depth and audience", () => {
  const short = writing.generateBlogOutline("remote onboarding", {
    audience: "beginners",
    depth: "short",
  })
  const full = writing.generateBlogOutline("remote onboarding", {
    audience: "executives",
    depth: "comprehensive",
  })
  assert.ok(short.titles.length >= 6)
  assert.equal(short.titles.length, new Set(short.titles).size)
  assert.equal(short.outline.length, 4)
  assert.equal(full.outline.length, 8)
  assert.ok(full.targetWords > short.targetWords)
  assert.ok(full.keywords.length <= 10)
  assert.match(full.formattedReport, /Audience: Executives/)
  assert.match(full.formattedReport, /Frequently asked questions/)
})

test("verb-led blog topics get how-to framing", () => {
  const result = writing.generateBlogOutline("improve team productivity")
  assert.ok(result.titles.some((title) => /^How to Improve Team Productivity$/.test(title)))
})

test("grammar cleaner never rewrites links or email addresses", () => {
  const url = writing.checkGrammarAndClarity(
    "Visit https://example.com/i/123 and see i think it is fine",
  )
  assert.match(url.cleanedText, /https:\/\/example\.com\/i\/123/)
  assert.doesNotMatch(url.cleanedText, /example\.com\/I\/123/)
  assert.match(url.cleanedText, /see I think it is fine/)

  const www = writing.checkGrammarAndClarity("see www.example.com/i/start now")
  assert.match(www.cleanedText, /www\.example\.com\/i\/start/)
  assert.equal(www.issueCount, 0)

  const email = writing.checkGrammarAndClarity(
    "Email i.smith@example.com about i think it is done.",
  )
  assert.match(email.cleanedText, /i\.smith@example\.com/)
})

test("grammar checker leaves links, decimals, and valid doubles alone", () => {
  const linkOnly = writing.checkGrammarAndClarity("Only a link: https://example.com/i/123")
  assert.equal(linkOnly.issueCount, 0)
  const numbers = writing.checkGrammarAndClarity(
    "The value is 3.5 and the U.S. team agreed.",
  )
  assert.equal(numbers.cleanedText, "The value is 3.5 and the U.S. team agreed.")
  assert.equal(numbers.issueCount, 0)
  const hadHad = writing.checkGrammarAndClarity("He had had enough by then.")
  assert.equal(hadHad.cleanedText, "He had had enough by then.")
  assert.ok(hadHad.issues.every((issue) => issue.id !== "repeated-word"))
})

test("acronyms are not reported as shouted words", () => {
  const result = writing.checkGrammarAndClarity(
    "Export the PDF and CSV from the API before the CEO joins.",
  )
  assert.ok(result.issues.every((issue) => issue.id !== "all-caps"))
})

test("empty input is handled without throwing", () => {
  const grammar = writing.checkGrammarAndClarity("   ")
  assert.equal(grammar.score, 100)
  assert.equal(grammar.issueCount, 0)
  assert.match(grammar.formattedReport, /No issues found/)
  const tone = writing.analyzeTone("")
  assert.equal(tone.dominantTone, "Neutral")
  const subjects = writing.generateSubjectLines("")
  assert.ok(subjects.subjects.length > 0)
  const outline = writing.generateBlogOutline("")
  assert.ok(outline.titles.length >= 6)
})

test("a large draft finishes quickly", () => {
  const big = "i think the the draft is very long and it was reviewed by the team. ".repeat(700)
  const started = Date.now()
  const result = writing.checkGrammarAndClarity(big)
  const elapsed = Date.now() - started
  assert.ok(big.length > 45000)
  assert.ok(elapsed < 3000, `took ${elapsed}ms`)
  assert.ok(result.cleanedText.length > 0)
  assert.ok(result.issueCount > 0)
})

test("tone score shares add up to 100", () => {
  const result = writing.analyzeTone(
    "Thanks so much for the quick help, we really appreciate it!",
  )
  const total = result.scores.reduce((sum, item) => sum + item.score, 0)
  assert.equal(total, 100)
})

test("a topic with only stopwords falls back to a usable outline", () => {
  const result = writing.generateBlogOutline("the a of")
  assert.equal(result.topic, "your topic")
  assert.ok(result.titles.some((title) => title.includes("Your Topic")))
})

test("the four tools are registered in the catalog and insights allowlist", () => {
  const { tools } = loadModule("src/config.ts")
  const { TOOL_IDS, parseFunnelPayload } = loadModule("shared/insights.ts")
  const { catalogTools } = loadModule("src/toolCatalog.ts")
  const { sitemapUrls } = loadModule("src/seo.ts")
  const expected = ["grammar-check", "tone-checker", "subject-lines", "blog-outline"]
  const visitId = require("node:crypto").randomUUID()
  for (const id of expected) {
    const tool = tools.find((item) => item.id === id)
    assert.ok(tool, `${id} must exist in config.ts`)
    assert.equal(tool.category, "AI text tools")
    assert.equal(tool.available, true)
    assert.equal(tool.formatBadge, "LOCAL")
    assert.ok(TOOL_IDS.includes(id), `${id} must be in TOOL_IDS`)

    const entry = catalogTools.find((item) => item.id === id)
    assert.ok(entry, `${id} must appear as a catalog card`)
    assert.deepEqual(Array.from(entry.memberIds), [id])
    assert.equal(entry.badge, undefined)
    assert.equal(entry.name, tool.name)

    assert.ok(
      sitemapUrls.includes(`https://masterfilepro.com/tools/${id}`),
      `${id} must be in the sitemap`,
    )
    assert.ok(
      parseFunnelPayload({ visitId, toolId: id, stage: "tool_opened", sequence: 1 }),
      `${id} must be accepted by telemetry`,
    )
  }
  assert.deepEqual(
    Array.from(TOOL_IDS).sort(),
    Array.from(tools, (tool) => tool.id).sort(),
  )
})
