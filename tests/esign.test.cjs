const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const crypto = require("node:crypto")
const ts = require("typescript")
const vm = require("node:vm")

/**
 * Loads the esign handler with in-memory stubs for the database, auth, mail and
 * PDF engine so the link-based signing flow can be proven without Postgres.
 * Stub keys are resolved from the handler's own directory, matching its imports.
 */
function loadEesign(stubs) {
  const fullPath = path.resolve("server/db/esign.ts")
  const dir = path.dirname(fullPath)
  const stubPaths = new Map(Object.entries(stubs).map(([spec, mod]) => [path.resolve(dir, spec), mod]))

  const localRequire = (id) => {
    if (!id.startsWith(".")) return require(id)
    const resolved = path.resolve(dir, id)
    if (stubPaths.has(resolved)) return stubPaths.get(resolved)
    throw new Error(`Unexpected import in esign handler: ${id}`)
  }

  const transpiled = ts.transpileModule(fs.readFileSync(fullPath, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const module = { exports: {} }
  vm.runInNewContext(
    transpiled,
    { module, exports: module.exports, require: localRequire, process, Buffer, setTimeout, clearTimeout, URL, URLSearchParams, console },
    { filename: fullPath },
  )
  return module.exports.default
}

function mockReqRes({ method = "GET", query = "", body = null, headers = {}, url = null } = {}) {
  const req = {
    method,
    body,
    headers,
    query: {},
    url: url ?? `/api/db${query}`,
  }
  const res = {
    statusCode: 200,
    headers: new Map(),
    body: undefined,
    setHeader(name, value) { this.headers.set(String(name).toLowerCase(), value) },
    getHeader(name) { return this.headers.get(String(name).toLowerCase()) },
    end(data) { this.body = data },
  }
  return { req, res }
}

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex")

function baseStubs(overrides = {}) {
  const calls = []
  const state = {
    tokenRow: null,
    signers: [],
    requestRow: null,
    claimAllowed: true,
    signerUpdateReturnsRow: true,
    remaining: 1,
    ownerRow: { email: "owner@example.com", name: "Owner" },
    requireUser: { id: "owner-1", name: "Owner", email: "owner@example.com" },
    rowOwnerId: "owner-1",
    rateAllowed: true,
    ...overrides,
  }

  const db = {
    cors: () => {},
    json: (res, status, data) => {
      res.statusCode = status
      res.body = data
      return res
    },
    readBody: async (req) => req.body,
    queryAuthoritative: async (sql, params = []) => {
      calls.push({ sql, params })
      if (/from esign_signers s\s+join esign_requests r/i.test(sql)) {
        if (!state.tokenRow) return []
        return params[0] === sha256(state.tokenRow._token) ? [state.tokenRow] : []
      }
      if (/update esign_requests set status = 'finalizing'/i.test(sql)) {
        return state.claimAllowed ? [{ id: params[0] }] : []
      }
      if (/select document_name, pdf_bytes, pages, placements, original_hash, owner_id from esign_requests/i.test(sql)) {
        return state.requestRow ? [state.requestRow] : []
      }
      if (/select id, name, email, submission from esign_signers/i.test(sql)) {
        return state.signers
      }
      if (/update esign_requests\s+set status = 'completed'/i.test(sql)) {
        state.completedUpdate = params
        return [{ id: params[0] }]
      }
      if (/select u\.email, u\.name from esign_requests/i.test(sql)) return [state.ownerRow]
      if (/select name from users where id/i.test(sql)) return [{ name: "Owner" }]
      if (/update esign_signers set status = 'signed'/i.test(sql)) {
        state.submissionUpdate = params
        return state.signerUpdateReturnsRow ? [{ id: params[0] }] : []
      }
      if (/select count\(\*\)::int as remaining/i.test(sql)) return [{ remaining: state.remaining }]
      if (/update esign_signers set status = 'viewed'/i.test(sql)) return [{ id: params[0] }]
      if (/update esign_requests set status = 'cancelled'/i.test(sql)) {
        return params[1] === state.rowOwnerId ? [{ id: params[0] }] : []
      }
      if (/select id from esign_requests where id = \$1 and owner_id/i.test(sql)) {
        return params[1] === state.rowOwnerId ? [{ id: params[0] }] : []
      }
      if (/select document_name, status, signed_pdf from esign_requests/i.test(sql)) {
        return state.downloadRow ? [state.downloadRow] : []
      }
      if (/select pdf_bytes from esign_requests/i.test(sql)) return state.pdfRow ? [state.pdfRow] : []
      if (/select r\.id, r\.document_name/i.test(sql)) return state.listRows || []
      if (/update esign_requests set status = 'awaiting'/i.test(sql)) return [{ id: params[0] }]
      return []
    },
    transact: async (fn) => fn(async (sql, params = []) => { calls.push({ sql, params }); return [] }),
    redactSecret: () => null,
  }

  const auth = {
    requireActiveUser: async () => state.requireUser,
    consumeAuthRateLimit: async () => ({ allowed: state.rateAllowed }),
  }

  const mail = {
    sentSignRequests: [],
    sentCompletions: [],
    sendSignRequestEmail: async (payload) => { mail.sentSignRequests.push(payload); return true },
    sendSignCompleteEmail: async (payload) => { mail.sentCompletions.push(payload); return true },
  }

  const appliedInputs = []
  const engine = {
    MAX_PDF_PAGES: 40,
    applySignatures: async (input) => {
      appliedInputs.push(input)
      return { bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]), finalHash: "f".repeat(64), events: [{ seq: 1, hash: "e".repeat(64) }] }
    },
    deriveInitials: (name) => name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase(),
    readPdfPageSizes: async () => [{ width: 500, height: 700 }],
    sha256Hex: async (value) => sha256(Buffer.from(value)),
  }

  const stubs = {
    "../_lib/db.ts": db,
    "../_lib/auth.ts": auth,
    "../_lib/mail.ts": mail,
    "../../shared/signatureEngine.ts": engine,
  }

  return { stubs, state, calls, mail, appliedInputs }
}

const PDF_BASE64 = Buffer.from("%PDF-1.4\nstub document body").toString("base64")
const PNG_BASE64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64")

function signerRow(overrides = {}) {
  return {
    id: "signer-a",
    request_id: "req-1",
    position: 1,
    name: "Ama Mensah",
    email: "ama@example.com",
    status: "awaiting",
    signed_at: null,
    submission: null,
    document_name: "contract.pdf",
    pages: [{ width: 500, height: 700 }],
    placements: [
      { id: "f1", signerId: "signer-a", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1 },
      { id: "f2", signerId: "signer-b", pageIndex: 0, type: "initials", xPct: 0.5, yPct: 0.1 },
    ],
    original_hash: "a".repeat(64),
    owner_id: "owner-1",
    request_status: "awaiting",
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    ...overrides,
  }
}

test("create requires a signed-in owner and stores only token hashes", async () => {
  const { stubs, state, calls, mail } = baseStubs()
  const handler = loadEesign(stubs)

  state.requireUser = null
  {
    const { req, res } = mockReqRes({ method: "POST", body: { op: "create", pdfBase64: PDF_BASE64 }, headers: { origin: "https://masterfilepro.com" } })
    await handler(req, res)
    assert.equal(res.statusCode, 401)
  }

  state.requireUser = { id: "owner-1", name: "Owner", email: "owner@example.com" }
  const { req, res } = mockReqRes({
    method: "POST",
    body: {
      op: "create",
      pdfBase64: PDF_BASE64,
      origin: "https://evil.example",
      documentName: "contract.pdf",
      signers: [{ id: "s1", name: "Ama Mensah", email: "ama@example.com" }],
      placements: [
        { id: "f1", signerId: "s1", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1, widthPct: 0.4, heightPct: 0.15, showCaption: false },
      ],
    },
    headers: { origin: "https://evil.example" },
  })
  await handler(req, res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.ok, true)
  assert.equal(res.body.links.length, 1)
  // A hostile claimed origin must not leak into the emailed link.
  assert.match(res.body.links[0].link, /^https:\/\/masterfilepro\.com\/#sign\//)

  const rawToken = res.body.links[0].link.split("#sign/")[1]
  assert.ok(rawToken.length > 20)

  const signerInsert = calls.find((call) => /insert into esign_signers/i.test(call.sql))
  assert.ok(signerInsert, "signer row inserted")
  const storedHash = signerInsert.params[5]
  assert.match(storedHash, /^[0-9a-f]{64}$/)
  assert.equal(storedHash, sha256(rawToken))
  assert.ok(!calls.some((call) => call.params.includes(rawToken)), "raw token never persists")

  const requestInsert = calls.find((call) => /insert into esign_requests/i.test(call.sql))
  assert.equal(requestInsert.params[1], "owner-1")
  assert.equal(requestInsert.params[7], 1)
  const storedPlacements = JSON.parse(requestInsert.params[5])
  assert.equal(storedPlacements[0].widthPct, 0.4)
  assert.equal(storedPlacements[0].heightPct, 0.15)
  assert.equal(storedPlacements[0].showCaption, false)

  assert.equal(mail.sentSignRequests.length, 1)
  assert.equal(mail.sentSignRequests[0].to, "ama@example.com")
  assert.ok(mail.sentSignRequests[0].link.endsWith(rawToken))
})

test("create drops out-of-range field sizes instead of rejecting the request", async () => {
  const { stubs, state, calls } = baseStubs()
  const handler = loadEesign(stubs)
  state.requireUser = { id: "owner-1", name: "Owner", email: "owner@example.com" }
  const { req, res } = mockReqRes({
    method: "POST",
    body: {
      op: "create",
      pdfBase64: PDF_BASE64,
      documentName: "contract.pdf",
      signers: [{ id: "s1", name: "Ama Mensah", email: "ama@example.com" }],
      placements: [
        { id: "f1", signerId: "s1", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1, widthPct: 1.5, heightPct: -0.1 },
      ],
    },
  })
  await handler(req, res)
  assert.equal(res.statusCode, 200)
  const requestInsert = calls.find((call) => /insert into esign_requests/i.test(call.sql))
  const storedPlacements = JSON.parse(requestInsert.params[5])
  assert.equal(storedPlacements[0].widthPct, undefined)
  assert.equal(storedPlacements[0].heightPct, undefined)
})

test("create rejects non-PDF payloads, duplicate emails and unplaced signers", async () => {
  const { stubs } = baseStubs()
  const handler = loadEesign(stubs)
  const placements = [{ id: "f1", signerId: "s1", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1 }]

  const cases = [
    { pdfBase64: Buffer.from("not a pdf").toString("base64"), signers: [{ id: "s1", name: "A", email: "a@b.co" }], placements },
    { pdfBase64: PDF_BASE64, signers: [{ id: "s1", name: "A", email: "a@b.co" }, { id: "s2", name: "B", email: "A@b.co" }], placements },
    { pdfBase64: PDF_BASE64, signers: [{ id: "s1", name: "A", email: "a@b.co" }, { id: "s2", name: "B", email: "b@b.co" }], placements },
  ]
  for (const body of cases) {
    const { req, res } = mockReqRes({ method: "POST", body: { op: "create", ...body } })
    await handler(req, res)
    assert.equal(res.statusCode, 400, JSON.stringify(body).slice(0, 80))
  }
})

test("create accepts a signer with only an email address", async () => {
  const { stubs, state, calls, mail } = baseStubs()
  const handler = loadEesign(stubs)
  state.requireUser = { id: "owner-1", name: "Owner", email: "owner@example.com" }

  const { req, res } = mockReqRes({
    method: "POST",
    body: {
      op: "create",
      pdfBase64: PDF_BASE64,
      documentName: "contract.pdf",
      signers: [{ id: "s1", name: "", email: "ama@example.com" }],
      placements: [{ id: "f1", signerId: "s1", pageIndex: 0, type: "signature", xPct: 0.1, yPct: 0.1 }],
    },
    headers: { origin: "https://masterfilepro.com" },
  })
  await handler(req, res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.links[0].name, "")
  assert.equal(res.body.links[0].email, "ama@example.com")
  const signerInsert = calls.find((call) => /insert into esign_signers/i.test(call.sql))
  assert.equal(signerInsert.params[3], "")
  assert.equal(mail.sentSignRequests[0].signerName, "")
})

test("signer session and document reject unknown, cancelled and expired links", async () => {
  const { stubs, state } = baseStubs()
  const handler = loadEesign(stubs)

  {
    const { req, res } = mockReqRes({ query: "?op=session&token=missing" })
    await handler(req, res)
    assert.equal(res.statusCode, 404)
  }

  state.tokenRow = { ...signerRow(), _token: "live-token", request_status: "cancelled" }
  {
    const { req, res } = mockReqRes({ query: "?op=session&token=live-token" })
    await handler(req, res)
    assert.equal(res.statusCode, 410)
  }
  {
    const { req, res } = mockReqRes({ query: "?op=document&token=live-token" })
    await handler(req, res)
    assert.equal(res.statusCode, 410)
  }

  state.tokenRow = { ...signerRow(), _token: "live-token", expires_at: new Date(Date.now() - 1000).toISOString() }
  {
    const { req, res } = mockReqRes({ query: "?op=session&token=live-token" })
    await handler(req, res)
    assert.equal(res.statusCode, 410)
  }
})

test("signer session returns only that signer's fields and marks the link viewed", async () => {
  const { stubs, state, calls } = baseStubs()
  const handler = loadEesign(stubs)
  state.tokenRow = { ...signerRow(), _token: "live-token" }

  const { req, res } = mockReqRes({ query: "?op=session&token=live-token" })
  await handler(req, res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.documentName, "contract.pdf")
  assert.equal(res.body.signer.email, "ama@example.com")
  assert.deepEqual(res.body.fields.map((field) => field.id), ["f1"])
  assert.ok(!JSON.stringify(res.body).includes("signer-b"))
  assert.ok(calls.some((call) => /set status = 'viewed'/i.test(call.sql)))
})

test("signer document streams the original bytes only for an active link", async () => {
  const { stubs, state } = baseStubs()
  const handler = loadEesign(stubs)
  state.tokenRow = { ...signerRow(), _token: "live-token" }
  state.pdfRow = { pdf_bytes: Buffer.from("%PDF-original") }

  const { req, res } = mockReqRes({ query: "?op=document&token=live-token" })
  await handler(req, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.getHeader("content-type"), "application/pdf")
  assert.equal(Buffer.from(res.body).toString(), "%PDF-original")
})

test("submit refuses missing consent, completed requests and already-signed signers", async () => {
  const { stubs, state } = baseStubs()
  const handler = loadEesign(stubs)
  state.tokenRow = { ...signerRow(), _token: "live-token" }

  {
    const { req, res } = mockReqRes({ method: "POST", body: { op: "submit", token: "live-token", method: "type", typedName: "Ama" } })
    await handler(req, res)
    assert.equal(res.statusCode, 400)
  }

  state.tokenRow = { ...signerRow(), _token: "live-token", request_status: "completed" }
  {
    const { req, res } = mockReqRes({ method: "POST", body: { op: "submit", consent: true, token: "live-token", method: "type", typedName: "Ama" } })
    await handler(req, res)
    assert.equal(res.statusCode, 409)
  }

  state.tokenRow = { ...signerRow(), _token: "live-token", status: "signed" }
  {
    const { req, res } = mockReqRes({ method: "POST", body: { op: "submit", consent: true, token: "live-token", method: "type", typedName: "Ama" } })
    await handler(req, res)
    assert.equal(res.statusCode, 409)
  }
})

test("the last signer submission finalizes, stores the signed PDF and emails the owner", async () => {
  const { stubs, state, appliedInputs, mail } = baseStubs()
  const handler = loadEesign(stubs)
  state.tokenRow = { ...signerRow(), _token: "live-token" }
  state.remaining = 0
  state.requestRow = {
    document_name: "contract.pdf",
    pdf_bytes: Buffer.from("%PDF-original"),
    pages: [{ width: 500, height: 700 }],
    placements: state.tokenRow.placements,
    original_hash: state.tokenRow.original_hash,
    owner_id: "owner-1",
  }
  state.signers = [
    { id: "signer-a", name: "Ama Mensah", email: "ama@example.com", submission: { method: "type", signedAt: "2026-12-02T10:00:00.000Z", initials: "AM", textValues: {} } },
  ]

  const { req, res } = mockReqRes({
    method: "POST",
    body: { op: "submit", consent: true, token: "live-token", method: "draw", signaturePngBase64: PNG_BASE64, initials: "am" },
  })
  await handler(req, res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.complete, true)
  assert.equal(res.body.pendingFinalize, false)
  assert.equal(appliedInputs.length, 1)
  assert.equal(appliedInputs[0].collectedVia, "link")
  assert.equal(appliedInputs[0].submissions[0].name, "Ama Mensah")

  const submission = JSON.parse(state.submissionUpdate[1])
  assert.equal(submission.method, "draw")
  assert.equal(submission.initials, "AM")
  assert.equal(state.completedUpdate[2], "f".repeat(64))
  assert.equal(mail.sentCompletions.length, 1)
  assert.equal(mail.sentCompletions[0].to, "owner@example.com")
})

test("submit reports pendingFinalize when the claim loses the race", async () => {
  const { stubs, state } = baseStubs()
  const handler = loadEesign(stubs)
  state.tokenRow = { ...signerRow(), _token: "live-token" }
  state.remaining = 0
  state.claimAllowed = false

  const { req, res } = mockReqRes({
    method: "POST",
    body: { op: "submit", consent: true, token: "live-token", method: "type", typedName: "Ama" },
  })
  await handler(req, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.complete, false)
  assert.equal(res.body.pendingFinalize, true)
})

test("owner-only routes reject other accounts", async () => {
  const { stubs, state } = baseStubs()
  const handler = loadEesign(stubs)

  state.requireUser = null
  {
    const { req, res } = mockReqRes({ query: "?op=list" })
    await handler(req, res)
    assert.equal(res.statusCode, 401)
  }
  {
    const { req, res } = mockReqRes({ method: "POST", body: { op: "cancel", requestId: "req-1" } })
    await handler(req, res)
    assert.equal(res.statusCode, 401)
  }

  state.requireUser = { id: "someone-else", name: "Other", email: "other@example.com" }
  {
    const { req, res } = mockReqRes({ method: "POST", body: { op: "cancel", requestId: "req-1" } })
    await handler(req, res)
    assert.equal(res.statusCode, 404)
  }

  state.downloadRow = { document_name: "contract.pdf", status: "completed", signed_pdf: Buffer.from("%PDF-signed") }
  state.requireUser = null
  {
    const { req, res } = mockReqRes({ query: "?op=download&requestId=req-1" })
    await handler(req, res)
    assert.equal(res.statusCode, 401)
  }

  state.requireUser = { id: "owner-1", name: "Owner", email: "owner@example.com" }
  {
    const { req, res } = mockReqRes({ query: "?op=download&requestId=req-1" })
    await handler(req, res)
    assert.equal(res.statusCode, 200)
    assert.match(res.getHeader("content-disposition"), /contract-signed\.pdf/)
  }
})

test("download refuses requests that are still awaiting signatures", async () => {
  const { stubs, state } = baseStubs()
  const handler = loadEesign(stubs)
  state.downloadRow = { document_name: "contract.pdf", status: "awaiting", signed_pdf: null }

  const { req, res } = mockReqRes({ query: "?op=download&requestId=req-1" })
  await handler(req, res)
  assert.equal(res.statusCode, 409)
})

test("rate limits and unknown operations are surfaced", async () => {
  const { stubs, state } = baseStubs({ rateAllowed: false })
  const handler = loadEesign(stubs)
  state.tokenRow = { ...signerRow(), _token: "live-token" }

  {
    const { req, res } = mockReqRes({ query: "?op=session&token=live-token" })
    await handler(req, res)
    assert.equal(res.statusCode, 429)
  }

  {
    const { req, res } = mockReqRes({ query: "?op=nope" })
    await handler(req, res)
    assert.equal(res.statusCode, 404)
  }
})
