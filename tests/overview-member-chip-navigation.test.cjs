const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const overview = fs.readFileSync(
  path.resolve(__dirname, "../src/Overview.tsx"),
  "utf8",
)
const app = fs.readFileSync(path.resolve(__dirname, "../src/App.tsx"), "utf8")
const css = fs.readFileSync(
  path.resolve(__dirname, "../src/overview.css"),
  "utf8",
)

test("Overview merged-card chips are buttons that open their own tool", () => {
  assert.match(overview, /<button\s+[\s\S]{0,200}className=\{`member-chip/)
  assert.match(overview, /aria-label=\{`Open \$\{member\.name\}`\}/)
  assert.match(overview, /event\.stopPropagation\(\)/)
  assert.match(
    overview,
    /closeChipTip\(\)[\s\S]{0,40}navigate\(member\.id\)/,
    "chip click must stop the card click and navigate to the member tool",
  )
})

test("App tool-card chips navigate to the member tool, not the card href", () => {
  assert.match(app, /event\.preventDefault\(\)/)
  assert.match(
    app,
    /event\.stopPropagation\(\)[\s\S]{0,1200}closeChipTip\(\)[\s\S]{0,40}navigate\(member\.id\)/,
    "chip click must cancel the surrounding <a> href before navigating",
  )
})

test("button chip keeps the facepile look", () => {
  assert.match(css, /button\.member-chip\s*\{\s*padding:\s*0;?\s*\}/)
})

test("mobile chips stay thumb-sized tap targets", () => {
  const mobile650 = /@media \(max-width: 650px\)\s*\{[\s\S]*?\n\}/.exec(css)?.[0] || ""
  const mobile620 = /@media \(max-width: 620px\)\s*\{[\s\S]*?\n\}/.exec(css)?.[0] || ""
  assert.match(mobile650, /\.tool-card-cluster \.member-chip\s*\{[^}]*width:\s*28px/)
  assert.match(mobile620, /\.member-chip\s*\{[^}]*width:\s*28px/)
})

test("touch taps show the chip name before opening the tool", () => {
  for (const source of [overview, app]) {
    assert.match(source, /\(hover: none\)/, "touch detection must use the hover media query")
    assert.match(source, /chipTip\?\.id !== member\.id/)
    assert.match(source, /chipTipTimer|openChipTip/)
  }
})

test("hover handlers are skipped on touch-first devices", () => {
  assert.match(
    overview,
    /onMouseEnter=\{\(event\) => \{\s*if \(isTouchFirst\(\)\) return/,
  )
  assert.match(
    app,
    /onMouseEnter=\{\(event\) => \{\s*if \(isTouchFirst\(\)\) return/,
  )
})
