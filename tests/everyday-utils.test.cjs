const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function loadSource(name) {
  const full = path.resolve("src", name)
  const filename = fs.existsSync(full) ? full : `${full}.ts`
  const exports = {}
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    { exports, require },
    { filename },
  )
  return exports
}

const utils = loadSource("everydayUtils")

test("resume analysis scores keyword coverage and flags gaps", () => {
  const resume =
    "AMA MENSAH ama@example.com +233 20 000 0000\nExperience\nBuilt dashboards that cut reporting time by 40% for 12 clients.\nSkills: React, TypeScript\nEducation: BSc Computer Science"
  const report = utils.analyzeResume(
    resume,
    "We need a React engineer with TypeScript, GraphQL, and testing experience.",
  )
  assert.ok(report.score >= 0 && report.score <= 100)
  assert.ok(report.matchedKeywords.includes("react"))
  assert.ok(report.missingKeywords.includes("graphql"))
  assert.ok(!report.missingKeywords.includes("required"))
  assert.equal(report.checks.length, 5)
  assert.ok(report.checks.some((check) => check.label === "Contact details" && check.pass))
})

test("meeting notes extract actions, owners, and decisions", () => {
  const notes = [
    "Attendees: Ama, Kwame",
    "- [ ] Ama will send the deck",
    "@kwame owns the budget review",
    "We agreed to launch on 12 Dec",
  ].join("\n")
  const report = utils.extractMeetingItems(notes)
  assert.deepEqual(Array.from(report.attendees), ["Ama", "Kwame"])
  assert.equal(report.actions.length, 2)
  assert.equal(report.actions[0].owner, "Ama")
  assert.equal(report.decisions.length, 1)
  const markdown = utils.meetingMarkdown(report)
  assert.ok(markdown.includes("- [ ] Ama will send the deck"))
})

test("meeting notes drop owner stopwords and catch owner-led tasks", () => {
  const notes = [
    "Attendees: Ama, Kwesi",
    "- Ama to prepare the Q4 budget by Friday",
    "- Need to review onboarding docs",
    "Decision: launch moves to January",
  ].join("\n")
  const report = utils.extractMeetingItems(notes)
  const budget = report.actions.find((action) => action.text.includes("Q4 budget"))
  const review = report.actions.find((action) => action.text.includes("onboarding docs"))
  assert.equal(budget && budget.owner, "Ama")
  assert.equal(review && review.owner, undefined)
  assert.equal(report.decisions.length, 1)
  assert.ok(report.decisions[0].includes("launch moves to January"))
})

test("unit conversion handles length and temperature", () => {
  assert.equal(utils.convertUnit("length", 1, "km", "m"), 1000)
  assert.equal(utils.convertUnit("length", 1, "mi", "km"), 1.609344)
  assert.equal(utils.convertUnit("temperature", 100, "c", "f"), 212)
  assert.equal(utils.convertUnit("temperature", 32, "f", "c"), 0)
  assert.equal(utils.convertUnit("nope", 1, "a", "b"), null)
})

test("currency conversion crosses through USD rates", () => {
  const rates = { USD: 1, GHS: 10 }
  assert.equal(utils.convertCurrency(100, "USD", "GHS", rates), 1000)
  assert.equal(utils.convertCurrency(50, "GHS", "USD", rates), 5)
  assert.equal(utils.convertCurrency(1, "USD", "EUR", rates), null)
})

test("date helpers validate and compute", () => {
  assert.equal(utils.parseIsoDate("2026-02-30"), null)
  assert.equal(utils.diffDays("2026-01-01", "2026-01-31"), 30)
  assert.equal(utils.addDays("2026-01-31", 1), "2026-02-01")
  const age = utils.ageOn("2000-05-10", "2026-05-09")
  assert.deepEqual(
    { years: age.years, months: age.months, days: age.days },
    { years: 25, months: 11, days: 29 },
  )
})

test("text transforms and stats", () => {
  assert.equal(utils.transformText("hello world", "title"), "Hello World")
  assert.equal(utils.transformText("Café au lait!", "slug"), "cafe-au-lait")
  assert.equal(utils.transformText("  a  \n\n  b  ", "trimLines"), "a\n\nb")
  const stats = utils.textStats("One two. Three four!")
  assert.equal(stats.words, 4)
  assert.equal(stats.sentences, 2)
})

test("wifi and payment payloads escape separators", () => {
  assert.equal(
    utils.buildWifiPayload("Cafe;Guest", "p:a,s", "WPA", false),
    "WIFI:T:WPA;S:Cafe\\;Guest;P:p\\:a\\,s;H:false;;",
  )
  assert.equal(
    utils.buildWifiPayload("Open", "ignored", "nopass", true),
    "WIFI:T:nopass;S:Open;P:;H:true;;",
  )
  assert.equal(
    utils.buildPaymentPayload("https://pay.test/me", "20", "Lunch"),
    "https://pay.test/me\nAmount: 20\nNote: Lunch",
  )
})

test("hex encoding matches byte values", () => {
  assert.equal(utils.bytesToHex(new Uint8Array([0, 15, 255])), "000fff")
})
