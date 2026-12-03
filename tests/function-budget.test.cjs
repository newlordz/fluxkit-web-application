const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

// The Hobby plan allows 12 serverless functions; a 13th fails the deploy after
// the build. New endpoints belong behind api/db.ts or api/cloud-apis/ping.ts.
const MAX_FUNCTIONS = 12

function apiFunctions(dir = "api") {
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...apiFunctions(full))
    else if (/\.(?:ts|js)$/.test(entry.name) && !entry.name.startsWith("_")) files.push(full)
  }
  return files
}

test("serverless function count stays within the Hobby plan limit", () => {
  const files = apiFunctions()
  assert.ok(
    files.length <= MAX_FUNCTIONS,
    `api/ has ${files.length} functions (max ${MAX_FUNCTIONS}): ${files.join(", ")}`,
  )
})
