const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const ts = require("typescript")
const vm = require("node:vm")

/** Same handler loader used by tests/api-serverless-endpoints.test.cjs. */
function loadHandler(relPath, stubs = {}, extraGlobals = {}, stubPaths = null) {
  const fullPath = path.resolve(relPath)
  const dir = path.dirname(fullPath)

  if (!stubPaths) {
    stubPaths = new Map(
      Object.entries(stubs).map(([spec, mod]) => [
        path.resolve(dir, spec),
        { __esModule: true, ...mod },
      ]),
    )
  }

  const localRequire = (id) => {
    if (id.startsWith(".")) {
      const resolved = path.resolve(dir, id)
      if (stubPaths.has(resolved)) return stubPaths.get(resolved)
      for (const ext of ["", ".ts", ".js", ".tsx"]) {
        if (fs.existsSync(resolved + ext)) {
          return loadHandler(path.relative(process.cwd(), resolved + ext), stubs, extraGlobals, stubPaths)
        }
      }
      return require(resolved)
    }
    return require(id)
  }

  const source = fs.readFileSync(fullPath, "utf8")
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText

  const exports = {}
  const module = { exports }

  vm.runInNewContext(
    transpiled,
    {
      module,
      exports,
      require: localRequire,
      process,
      Buffer,
      setTimeout,
      clearTimeout,
      AbortController,
      AbortSignal,
      URL,
      URLSearchParams,
      fetch: globalThis.fetch,
      console,
      ...extraGlobals,
    },
    { filename: fullPath },
  )

  module.exports.__esModule = true
  return module.exports.default || module.exports
}

function createMockReqRes({ method = "GET", body = null } = {}) {
  const req = {
    method,
    body,
    headers: {},
    url: `/${method.toLowerCase()}`,
    async *[Symbol.asyncIterator]() {
      if (body) yield Buffer.from(typeof body === "string" ? body : JSON.stringify(body))
    },
  }

  let statusCode = 200
  let resData = null
  const res = {
    statusCode,
    setHeader() {},
    getHeader() {},
    status(code) {
      statusCode = code
      this.statusCode = code
      return this
    },
    json(data) {
      resData = data
      return this
    },
    end(data) {
      if (data && !resData) {
        try {
          resData = JSON.parse(data)
        } catch {
          resData = data
        }
      }
      return this
    },
    _getData: () => resData,
    _getStatus: () => statusCode,
  }
  return { req, res }
}

const PDF_BASE64 = "JVBERi0xLjQKJcTl8uXrp/Og0MTGCg=="
const VALID_RECIPIENT = {
  email: "ama.mensah@example.com",
  fileName: "NSS Letter - Ama Mensah.pdf",
  pdfBase64: PDF_BASE64,
}

function loadLettersHandler({
  admin = { id: 7, role: "admin" },
  configured = false,
  source = "database",
  sendImpl = null,
  authorize = null,
  queries = [],
  validateResult = null,
  saveImpl = null,
} = {}) {
  const mailCalls = []
  const saved = []
  const validated = []
  const db = {
    cors: () => {},
    json: (res, status, data) => res.status(status).json(data),
    readBody: async (req) => req.body ?? {},
    query: async () => [],
    queryAuthoritative: async (sql, params) => {
      queries.push({ sql, params })
      return []
    },
  }
  const mail = {
    resolveMailConfig: async () =>
      configured ? { apiKey: "re_stored_key", fromEmail: "letters@gpha.com.gh", source } : null,
    validateResendCredentials: async (apiKey, fromEmail) => {
      validated.push({ apiKey, fromEmail })
      return validateResult ?? { ok: true, verifiedDomains: ["gpha.com.gh"], testDomain: false }
    },
    saveMailConfig: async (input) => {
      saved.push(input)
      if (saveImpl) return saveImpl(input)
      return { apiKey: "re_saved", fromEmail: input.fromEmail, source: "database" }
    },
    sendBulkLetterEmail: async (input) => {
      mailCalls.push(input)
      if (sendImpl) await sendImpl(input)
    },
  }
  const handler = loadHandler("server/db/letters.ts", {
    "../_lib/db.ts": db,
    "../_lib/auth.ts": { requireAdmin: async () => authorize?.() ?? admin },
    "../_lib/mail.ts": mail,
  })
  return { handler, mailCalls, queries, saved, validated }
}

test("letters endpoint rejects anonymous callers", async () => {
  const { handler } = loadLettersHandler({ admin: null })
  const { req, res } = createMockReqRes({ method: "GET" })
  await handler(req, res)
  assert.equal(res._getStatus(), 403)
})

test("letters endpoint reports configuration on GET", async () => {
  const off = loadLettersHandler({ configured: false })
  const first = createMockReqRes({ method: "GET" })
  await off.handler(first.req, first.res)
  assert.equal(
    JSON.stringify(first.res._getData()),
    JSON.stringify({ ok: true, configured: false, fromEmail: "", source: null }),
  )

  const on = loadLettersHandler({ configured: true })
  const second = createMockReqRes({ method: "GET" })
  await on.handler(second.req, second.res)
  assert.equal(
    JSON.stringify(second.res._getData()),
    JSON.stringify({
      ok: true,
      configured: true,
      fromEmail: "letters@gpha.com.gh",
      source: "database",
    }),
  )
})

test("letters endpoint refuses mail setup from non-root admins", async () => {
  const { handler, saved } = loadLettersHandler({ admin: { id: 9, role: "sub-admin" } })
  const { req, res } = createMockReqRes({
    method: "PUT",
    body: { apiKey: "re_new", fromEmail: "letters@gpha.com.gh" },
  })
  await handler(req, res)
  assert.equal(res._getStatus(), 403)
  assert.equal(saved.length, 0)
})

test("letters endpoint refuses sends from non-root admins", async () => {
  const { handler, mailCalls } = loadLettersHandler({
    admin: { id: 9, role: "sub-admin" },
    configured: true,
  })
  const { req, res } = createMockReqRes({
    method: "POST",
    body: { subject: "Notice", recipients: [] },
  })
  await handler(req, res)
  assert.equal(res._getStatus(), 403)
  assert.equal(mailCalls.length, 0)
})

test("letters endpoint validates the sender and key before saving", async () => {
  const badSender = loadLettersHandler()
  const badAddress = createMockReqRes({
    method: "PUT",
    body: { apiKey: "re_new", fromEmail: "not-an-email" },
  })
  await badSender.handler(badAddress.req, badAddress.res)
  assert.equal(badAddress.res._getStatus(), 400)
  assert.equal(badSender.saved.length, 0)

  const noKey = loadLettersHandler({ configured: false })
  const missingKey = createMockReqRes({
    method: "PUT",
    body: { fromEmail: "letters@gpha.com.gh" },
  })
  await noKey.handler(missingKey.req, missingKey.res)
  assert.equal(missingKey.res._getStatus(), 400)
  assert.match(missingKey.res._getData().error, /API key/)
  assert.equal(noKey.saved.length, 0)

  const rejected = loadLettersHandler({
    validateResult: {
      ok: false,
      verifiedDomains: [],
      testDomain: false,
      error: "Resend rejected this API key.",
    },
  })
  const badKey = createMockReqRes({
    method: "PUT",
    body: { apiKey: "re_bad", fromEmail: "letters@gpha.com.gh" },
  })
  await rejected.handler(badKey.req, badKey.res)
  assert.equal(badKey.res._getStatus(), 400)
  assert.match(badKey.res._getData().error, /rejected/)
  assert.equal(rejected.saved.length, 0)
})

test("letters endpoint saves verified mail settings for a root admin", async () => {
  const { handler, saved, validated, queries } = loadLettersHandler({ configured: false })
  const { req, res } = createMockReqRes({
    method: "PUT",
    body: { apiKey: "re_live_key", fromEmail: "Letters@GPHA.com.gh" },
  })
  await handler(req, res)
  const data = res._getData()
  assert.equal(res._getStatus(), 200)
  assert.equal(data.ok, true)
  assert.equal(data.configured, true)
  assert.equal(data.fromEmail, "letters@gpha.com.gh")
  // The key is validated once and never echoed back to the browser.
  assert.deepEqual(validated, [{ apiKey: "re_live_key", fromEmail: "letters@gpha.com.gh" }])
  assert.equal(JSON.stringify(data).includes("re_live_key"), false)
  assert.equal(saved[0].apiKey, "re_live_key")
  assert.equal(saved[0].fromEmail, "letters@gpha.com.gh")
  assert.equal(queries.at(-1).params[1], "mail.config")
})

test("letters endpoint keeps the stored key when the field is left blank", async () => {
  const { handler, saved, validated } = loadLettersHandler({ configured: true })
  const { req, res } = createMockReqRes({
    method: "PUT",
    body: { apiKey: "", fromEmail: "letterhead@gpha.com.gh" },
  })
  await handler(req, res)
  assert.equal(res._getStatus(), 200)
  assert.deepEqual(validated, [{ apiKey: "re_stored_key", fromEmail: "letterhead@gpha.com.gh" }])
  assert.equal(saved[0].apiKey, undefined)
  assert.equal(saved[0].fromEmail, "letterhead@gpha.com.gh")
})

test("letters endpoint validates subject, reply-to, recipients and attachments", async () => {
  const { handler } = loadLettersHandler()

  const noSubject = createMockReqRes({
    method: "POST",
    body: { subject: "  ", recipients: [VALID_RECIPIENT] },
  })
  await handler(noSubject.req, noSubject.res)
  assert.equal(noSubject.res._getStatus(), 400)

  const badReply = createMockReqRes({
    method: "POST",
    body: { subject: "Letter", replyTo: "not-an-email", recipients: [VALID_RECIPIENT] },
  })
  await handler(badReply.req, badReply.res)
  assert.equal(badReply.res._getStatus(), 400)

  const empty = createMockReqRes({
    method: "POST",
    body: { subject: "Letter", recipients: [] },
  })
  await handler(empty.req, empty.res)
  assert.equal(empty.res._getStatus(), 400)

  const mixed = createMockReqRes({
    method: "POST",
    body: {
      subject: "Letter",
      recipients: [
        VALID_RECIPIENT,
        { email: "not-an-email", fileName: "x.pdf", pdfBase64: PDF_BASE64 },
        { email: "kofi@example.com", fileName: "../evil.pdf", pdfBase64: PDF_BASE64 },
        { email: "yaw@example.com", fileName: "x.pdf", pdfBase64: "aGVsbG8=" },
      ],
    },
  })
  await handler(mixed.req, mixed.res)
  const data = mixed.res._getData()
  assert.equal(mixed.res._getStatus(), 200)
  assert.deepEqual(
    data.results.map((result) => result.status),
    ["dry-run", "failed", "failed", "failed"],
  )
})

test("letters endpoint caps each batch at 25 recipients", async () => {
  const { handler } = loadLettersHandler()
  const recipients = Array.from({ length: 30 }, (_, index) => ({
    email: `staff${index}@example.com`,
    fileName: `Letter ${index}.pdf`,
    pdfBase64: PDF_BASE64,
  }))
  const { req, res } = createMockReqRes({ method: "POST", body: { subject: "Letter", recipients } })
  await handler(req, res)
  assert.equal(res._getData().results.length, 25)
})

test("letters endpoint is a dry run until the mail service is configured", async () => {
  const { handler, mailCalls } = loadLettersHandler({ configured: false })
  const { req, res } = createMockReqRes({
    method: "POST",
    body: { subject: "Letter", recipients: [VALID_RECIPIENT] },
  })
  await handler(req, res)
  const data = res._getData()
  assert.equal(data.dryRun, true)
  assert.equal(data.configured, false)
  assert.equal(data.results[0].status, "dry-run")
  assert.equal(mailCalls.length, 0)
})

test("letters endpoint sends through the mail service when configured", async () => {
  const { handler, mailCalls, queries } = loadLettersHandler({ configured: true })
  const { req, res } = createMockReqRes({
    method: "POST",
    body: {
      subject: "Your NSS letter",
      senderName: "HR Department",
      replyTo: "hr@gpha.com.gh",
      recipients: [
        VALID_RECIPIENT,
        { email: "kofi@example.com", fileName: "Letter - Kofi.pdf", pdfBase64: PDF_BASE64 },
      ],
    },
  })
  await handler(req, res)
  const data = res._getData()
  assert.equal(data.dryRun, false)
  assert.deepEqual(
    data.results.map((result) => result.status),
    ["sent", "sent"],
  )
  assert.equal(mailCalls.length, 2)
  assert.equal(mailCalls[0].senderName, "HR Department")
  assert.match(mailCalls[0].fileName, /\.pdf$/)
  assert.equal(queries.at(-1).params[1], "bulk_letters.send")
})

test("letters endpoint survives delivery failures and keeps auditing optional", async () => {
  const failing = loadLettersHandler({
    configured: true,
    sendImpl: async (input) => {
      if (input.to === "kofi@example.com") throw new Error("Mailbox full")
    },
    queries: [],
  })
  failing.queries.length = 0
  const { req, res } = createMockReqRes({
    method: "POST",
    body: {
      subject: "Letter",
      recipients: [
        VALID_RECIPIENT,
        { email: "kofi@example.com", fileName: "Letter - Kofi.pdf", pdfBase64: PDF_BASE64 },
      ],
    },
  })
  // Make the audit write fail; delivery must still report honestly.
  failing.queries.push = () => {
    throw new Error("audit table unavailable")
  }
  await failing.handler(req, res)
  const data = res._getData()
  assert.equal(res._getStatus(), 200)
  assert.deepEqual(
    data.results.map((result) => result.status),
    ["sent", "failed"],
  )
  assert.match(data.results[1].error, /Mailbox full/)
})

/** Loads src/bulkEmail.ts with the heavy letter renderer stubbed out. */
function loadBulkEmail({ fetchImpl } = {}) {
  const filename = path.resolve("src/bulkEmail.ts")
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const exports = {}
  const requests = []
  const bulkLetters = {
    mergeParagraphText: (paragraph, mapping, values) =>
      paragraph.replace(/\{\{(\w+)\}\}/g, (_, field) => values[mapping[field]] ?? ""),
    renderLettersPdf: async () => new Uint8Array([37, 80, 68, 70]),
    fillFileNamePattern: (pattern, mapping, values) =>
      pattern.replace(/\{\{(\w+)\}\}/g, (_, field) => values[mapping[field]] ?? ""),
  }
  vm.runInNewContext(
    code,
    {
      module: { exports },
      exports,
      require: (id) => {
        if (id === "./bulkLetters") return bulkLetters
        if (id === "./sessionService") {
          return { authHeaders: (extra = {}) => ({ ...extra, Authorization: "Bearer test-token" }) }
        }
        return require(id)
      },
      fetch: async (url, init) => {
        requests.push({ url, init, body: JSON.parse(init.body) })
        return fetchImpl ? fetchImpl(requests.at(-1)) : {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            configured: true,
            dryRun: false,
            results: requests.at(-1).body.recipients.map((recipient) => ({
              email: recipient.email,
              status: "sent",
            })),
          }),
        }
      },
      btoa: (value) => Buffer.from(value, "binary").toString("base64"),
      console,
      setTimeout,
    },
    { filename },
  )
  return { mod: exports, requests }
}

function makeSheet(rows) {
  const headers = ["Name", "Email"]
  return {
    fileName: "staff.csv",
    format: "csv",
    headers,
    rows: rows.map(([name, email]) => ({ Name: name, Email: email })),
  }
}

const TEMPLATE = {
  fileName: "letter.docx",
  paragraphs: ["Dear {{Name}},", "Welcome to GPHA."],
  fields: ["Name"],
  images: [],
}

const OPTIONS = {
  subject: "Your letter",
  pageSize: "a4",
  useLetterhead: false,
  fileNamePattern: "Letter - {{Name}}",
}

test("email detection prefers named columns, then sample values", () => {
  const { mod } = loadBulkEmail()
  assert.equal(
    mod.detectEmailColumn({ headers: ["Name", "Work Email"], rows: [{ Name: "A" }] }),
    "Work Email",
  )
  assert.equal(
    mod.detectEmailColumn({
      headers: ["Name", "Contact"],
      rows: [
        { Name: "A", Contact: "a@example.com" },
        { Name: "B", Contact: "b@example.com" },
      ],
    }),
    "Contact",
  )
  assert.equal(
    mod.detectEmailColumn({
      headers: ["Name", "Phone"],
      rows: [{ Name: "A", Phone: "024" }],
    }),
    null,
  )
  assert.equal(mod.isValidEmail("ama.mensah@gpha.com.gh"), true)
  assert.equal(mod.isValidEmail("not-an-email"), false)
})

test("email delivery batches recipients and skips invalid addresses", async () => {
  const { mod, requests } = loadBulkEmail()
  const sheet = makeSheet([
    ["Ama Mensah", "ama@example.com"],
    ["Kofi Boateng", "not-an-email"],
    ["Yaw Owusu", "yaw@example.com"],
  ])
  const summary = await mod.sendLettersByEmail({
    sheet,
    template: TEMPLATE,
    mapping: { Name: "Name" },
    rowIndexes: [0, 1, 2],
    emailColumn: "Email",
    options: OPTIONS,
  })
  assert.equal(summary.sent, 2)
  assert.equal(summary.skipped, 1)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, "/api/db/letters")
  assert.equal(requests[0].init.credentials, "same-origin")
  assert.equal(requests[0].init.headers.Authorization, "Bearer test-token")
  assert.equal(requests[0].body.recipients.length, 2)
  assert.equal(requests[0].body.recipients[0].fileName, "Letter - Ama Mensah.pdf")
  assert.equal(requests[0].body.subject, "Your letter")
})

test("email delivery chunks large runs into several batches", async () => {
  const { mod, requests } = loadBulkEmail()
  const rows = Array.from({ length: 23 }, (_, index) => [`Staff ${index}`, `staff${index}@example.com`])
  const sheet = makeSheet(rows)
  const progress = []
  const summary = await mod.sendLettersByEmail(
    {
      sheet,
      template: TEMPLATE,
      mapping: { Name: "Name" },
      rowIndexes: rows.map((_, index) => index),
      emailColumn: "Email",
      options: OPTIONS,
    },
    (done) => progress.push(done),
  )
  assert.equal(summary.sent, 23)
  assert.equal(requests.length, 3)
  assert.deepEqual(
    requests.map((request) => request.body.recipients.length),
    [10, 10, 3],
  )
  assert.equal(progress.at(-1), 23)
})

test("email delivery reports dry-run responses and server errors", async () => {
  const dry = loadBulkEmail({
    fetchImpl: (request) => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        configured: false,
        dryRun: true,
        results: request.body.recipients.map((recipient) => ({
          email: recipient.email,
          status: "dry-run",
        })),
      }),
    }),
  })
  const drySummary = await dry.mod.sendLettersByEmail({
    sheet: makeSheet([["Ama", "ama@example.com"]]),
    template: TEMPLATE,
    mapping: { Name: "Name" },
    rowIndexes: [0],
    emailColumn: "Email",
    options: OPTIONS,
  })
  assert.equal(drySummary.dryRun, true)
  assert.equal(drySummary.configured, false)
  assert.equal(drySummary.results[0].status, "dry-run")

  const broken = loadBulkEmail({
    fetchImpl: () => ({
      ok: false,
      status: 413,
      json: async () => ({ ok: false, error: "That batch of letters is too large." }),
    }),
  })
  await assert.rejects(
    broken.mod.sendLettersByEmail({
      sheet: makeSheet([["Ama", "ama@example.com"]]),
      template: TEMPLATE,
      mapping: { Name: "Name" },
      rowIndexes: [0],
      emailColumn: "Email",
      options: OPTIONS,
    }),
    /too large/,
  )
})
