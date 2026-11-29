const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function createHarness(fetchImpl) {
  const store = {}
  const sessionStore = {}
  const mockStorage = {
    getItem: (k) => store[k] || null,
    setItem: (k, v) => { store[k] = String(v) },
    removeItem: (k) => { delete store[k] },
    clear: () => { Object.keys(store).forEach((k) => delete store[k]) },
  }

  const mockSessionStorage = {
    getItem: (k) => sessionStore[k] || null,
    setItem: (k, v) => { sessionStore[k] = String(v) },
    removeItem: (k) => { delete sessionStore[k] },
    clear: () => { Object.keys(sessionStore).forEach((k) => delete sessionStore[k]) },
  }

  const cache = new Map()
  function load(name) {
    const full = path.resolve("src", name)
    if (cache.has(full)) return cache.get(full)
    const filename = fs.existsSync(full) ? full : fs.existsSync(full + ".tsx") ? full + ".tsx" : full + ".ts"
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
        require: (id) => (id.startsWith(".") ? load(path.relative(path.resolve("src"), path.resolve(path.dirname(full), id))) : require(id)),
        localStorage: mockStorage,
        sessionStorage: mockSessionStorage,
        window: { localStorage: mockStorage, sessionStorage: mockSessionStorage },
        document: {},
        fetch: fetchImpl,
        setTimeout,
        clearTimeout,
      },
      { filename },
    )
    return exports
  }
  return { load, store }
}

test("Gateways: initializes default providers (Paystack, Stripe, Flutterwave, Custom)", () => {
  const harness = createHarness()
  const svc = harness.load("paymentIntegrationService")
  const gateways = svc.getAllGateways()

  assert.ok(Array.isArray(gateways))
  assert.equal(gateways.length, 4)

  const paystack = gateways.find((g) => g.id === "paystack")
  assert.ok(paystack)
  assert.equal(paystack.name, "Paystack")
  assert.equal(paystack.enabled, true)
  assert.equal(paystack.currency, "GHS")

  const stripe = gateways.find((g) => g.id === "stripe")
  assert.ok(stripe)
  assert.equal(stripe.name, "Stripe")

  const flw = gateways.find((g) => g.id === "flutterwave")
  assert.ok(flw)

  const custom = gateways.find((g) => g.id === "custom")
  assert.ok(custom)
})

test("Gateways: updates gateway credentials and mode", () => {
  const harness = createHarness()
  const svc = harness.load("paymentIntegrationService")

  const current = svc.getGateway("paystack")
  assert.ok(current)

  svc.saveGateway({
    ...current,
    publicKey: "pk_live_masterfilepro_prod_abc123",
    secretKey: "sk_live_masterfilepro_prod_xyz456",
    mode: "live",
    currency: "USD",
  })

  const updated = svc.getGateway("paystack")
  assert.equal(updated.publicKey, "pk_live_masterfilepro_prod_abc123")
  assert.equal(updated.mode, "live")
  assert.equal(updated.currency, "USD")
})

test("Gateways: testGatewayConnection validates Paystack and Stripe key formats", async () => {
  const harness = createHarness()
  const svc = harness.load("paymentIntegrationService")

  // Default catalog ships without credentials: an unconfigured gateway must
  // fail the test rather than report a simulated success.
  const resEmpty = await svc.testGatewayConnection("paystack")
  assert.equal(resEmpty.success, false)
  assert.match(resEmpty.message, /Public Key and Secret Key are both required/i)

  svc.saveGateway({
    ...svc.getGateway("paystack"),
    publicKey: "pk_test_sample123",
    secretKey: "sk_test_sample456",
  })
  const res1 = await svc.testGatewayConnection("paystack")
  assert.equal(res1.success, true)
  assert.match(res1.message, /Paystack API handshake simulated/i)

  // Test invalid stripe keys
  svc.saveGateway({
    id: "stripe",
    name: "Stripe",
    description: "",
    enabled: true,
    mode: "test",
    publicKey: "invalid_key",
    secretKey: "invalid_secret",
    currency: "USD",
  })
  const res2 = await svc.testGatewayConnection("stripe")
  assert.equal(res2.success, false)
  assert.match(res2.message, /Stripe keys must start with pk_ and sk_/i)

  // Fix stripe keys
  svc.saveGateway({
    id: "stripe",
    name: "Stripe",
    description: "",
    enabled: true,
    mode: "test",
    publicKey: "pk_test_sample123",
    secretKey: "sk_test_sample123",
    currency: "USD",
  })
  const res3 = await svc.testGatewayConnection("stripe")
  assert.equal(res3.success, true)
})

test("Gateways: set and get active gateway", () => {
  const harness = createHarness()
  const svc = harness.load("paymentIntegrationService")

  svc.setActiveGateway("stripe")
  // Stripe disabled by default, so fallback or active
  svc.saveGateway({
    ...svc.getGateway("stripe"),
    enabled: true,
  })
  const active = svc.getActiveGateway()
  assert.ok(active)
  assert.equal(active.id, "stripe")
})

test("Gateways: testGatewayConnection sends admin Authorization header to /api/paystack/verify-keys", async () => {
  const calls = []
  const mockFetch = async (url, init = {}) => {
    calls.push({ url, init })
    return {
      ok: true,
      json: async () => ({ ok: true, latencyMs: 42, message: "Paystack API connected successfully (42ms)." }),
    }
  }

  const harness = createHarness(mockFetch)
  const svc = harness.load("paymentIntegrationService")
  harness.load("sessionService").setSessionToken("admin-token-123")

  svc.saveGateway({
    ...svc.getGateway("paystack"),
    publicKey: "pk_test_87fb0c5a46528ef690abe24123c62476ea8d996e",
    secretKey: "sk_test_1234567890abcdef",
  })

  const res = await svc.testGatewayConnection("paystack")
  assert.equal(res.success, true)

  const verifyCall = calls.find((c) => c.url === "/api/paystack/verify-keys")
  assert.ok(verifyCall, "expected /api/paystack/verify-keys to be called")
  assert.equal(verifyCall.init.headers.Authorization, "Bearer admin-token-123")
})

test("Gateways: saveGateway posts only the edited gateway so stale copies cannot wipe other keys", async () => {
  const calls = []
  const mockFetch = async (url, init = {}) => {
    calls.push({ url, init })
    return { ok: true, json: async () => ({ ok: true }) }
  }

  const harness = createHarness(mockFetch)
  const svc = harness.load("paymentIntegrationService")

  svc.saveGateway({ ...svc.getGateway("stripe"), publicKey: "pk_test_abc", secretKey: "sk_test_abc" })

  const post = calls.find((c) => c.url === "/api/db/gateways" && c.init.method === "POST")
  assert.ok(post, "expected a POST to /api/db/gateways")
  const body = JSON.parse(post.init.body)
  assert.equal(body.gateways.length, 1)
  assert.equal(body.gateways[0].id, "stripe")
})

test("Gateways: typed secret is cached as a mask only, and the saved mask survives reloads", () => {
  const harness = createHarness()
  const svc = harness.load("paymentIntegrationService")

  svc.saveGateway({ ...svc.getGateway("paystack"), publicKey: "pk_test_abc", secretKey: "sk_test_plaintext_value" })

  const cached = JSON.parse(harness.store["masterfilepro-payment-gateways"])
  const paystack = cached.find((g) => g.id === "paystack")
  assert.ok(!paystack.secretKey.includes("plaintext"), "plaintext secret must never be cached in localStorage")
  assert.ok(paystack.secretKey.includes("•"))

  // A server-provided mask such as "sk_test_••••••••abcd" must round-trip unchanged,
  // because the server reads it back as "unchanged".
  const serverMask = "sk_test_••••••••abcd"
  const serverData = [{ ...svc.getGateway("stripe"), secretKey: serverMask, hasSecretKey: true }]
  harness.store["masterfilepro-payment-gateways"] = JSON.stringify(
    svc.getAllGateways().map((g) => (g.id === "stripe" ? serverData[0] : g)),
  )

  const reloaded = svc.getGateway("stripe")
  assert.equal(reloaded.secretKey, serverMask)
  assert.equal(reloaded.hasSecretKey, true)
})
