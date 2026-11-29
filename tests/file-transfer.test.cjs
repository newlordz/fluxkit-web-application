const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")
const crypto = require("node:crypto")

function loadTransferModule() {
  const filePath = path.resolve(__dirname, "../src/fileTransfer.ts")
  const source = fs.readFileSync(filePath, "utf8")
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const wrapper = `(function (exports, require, module, __filename, __dirname) {\n${code}\n})`
  const compiled = vm.runInThisContext(wrapper, { filename: filePath })
  const mod = { exports: {} }
  compiled(mod.exports, require, mod, filePath, path.dirname(filePath))
  return mod.exports
}

const transfer = loadTransferModule()
const ORIGIN = "https://masterfilepro.com"
const ROOM = "ABCDEFGHJK"
const OTHER_ROOM = "KLMNPQRSTU"

async function waitFor(predicate, message) {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(typeof message === "function" ? message() : message)
}

function createTransferHookHarness() {
  const refs = []
  const state = []
  const peers = []
  const createdBlobs = []
  let refIndex = 0
  let stateIndex = 0
  let cleanup
  let estimateImpl = async () => ({ quota: 1024 ** 3, usage: 0 })
  let hook

  const react = {
    useCallback: (callback) => callback,
    useEffect: (callback) => { cleanup = callback() },
    useRef: (initial) => {
      const index = refIndex++
      return refs[index] || (refs[index] = { current: initial })
    },
    useState: (initial) => {
      const index = stateIndex++
      if (!(index in state)) state[index] = initial
      return [state[index], (next) => {
        state[index] = typeof next === "function" ? next(state[index]) : next
      }]
    },
  }

  class MockConnection {
    constructor() {
      this.open = false
      this.handlers = new Map()
      this.messages = []
      this.dataChannel = { readyState: "open", bufferedAmount: 0 }
      this.peerConnection = { getStats: async () => new Map() }
    }
    on(event, callback) { this.handlers.set(event, callback) }
    emit(event, value) { this.handlers.get(event)?.(value) }
    send(value) { this.messages.push(value) }
    close() { this.open = false; this.emit("close") }
  }

  class MockPeer {
    constructor() {
      this.handlers = new Map()
      this.destroyed = false
      this.open = false
      this.connection = null
      peers.push(this)
    }
    on(event, callback) { this.handlers.set(event, callback) }
    emit(event, value) {
      if (event === "open") this.open = true
      this.handlers.get(event)?.(value)
    }
    connect() {
      this.connection = new MockConnection()
      return this.connection
    }
    destroy() { this.destroyed = true }
  }

  class MockURL extends URL {
    static createObjectURL(blob) {
      createdBlobs.push(blob)
      return `blob:transfer-test-${createdBlobs.length}`
    }
    static revokeObjectURL() {}
  }

  const filePath = path.resolve(__dirname, "../src/useFileTransfer.ts")
  const source = fs.readFileSync(filePath, "utf8")
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText.replaceAll("import.meta", "({ env: {} })")
  const module = { exports: {} }
  const context = {
    exports: module.exports,
    module,
    require: (id) => {
      if (id === "react") return react
      if (id === "peerjs") return { __esModule: true, default: MockPeer }
      if (id === "./fileTransfer") {
        return { ...transfer, getTransferIceServers: async () => ({ servers: [], relayMode: "none" }) }
      }
      return require(id)
    },
    window: {
      isSecureContext: false,
      innerWidth: 1280,
      innerHeight: 800,
      location: { origin: ORIGIN },
      matchMedia: () => ({ matches: false }),
    },
    navigator: { storage: { estimate: (...args) => estimateImpl(...args) } },
    process: { env: {} },
    crypto: crypto.webcrypto,
    File,
    Blob,
    URL: MockURL,
    ArrayBuffer,
    Uint8Array,
    DataView,
    TextEncoder,
    AbortController,
    performance,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
  }
  vm.runInNewContext(`(function (exports, require, module) {\n${code}\n})`, context, { filename: filePath })(
    module.exports,
    context.require,
    module,
  )

  function render() {
    refIndex = 0
    stateIndex = 0
    hook = module.exports.default()
    return hook
  }

  render()

  function controlMessages(connection) {
    return connection.messages
      .filter((message) => typeof message === "string")
      .map((message) => {
        try { return JSON.parse(message) } catch { return null }
      })
      .filter(Boolean)
  }

  async function waitForLocalHello(connection) {
    await waitFor(
      () => controlMessages(connection).some((message) => message.type === "session-hello"),
      "The local transfer handshake was not sent",
    )
    return controlMessages(connection).find((message) => message.type === "session-hello")
  }

  async function openRoom(code = ROOM) {
    await hook.joinRoom(code)
    render()
    const peer = peers.at(-1)
    if (!peer) throw new Error(`Transfer room did not start: ${hook.error}`)
    peer.emit("open")
    const connection = peer.connection
    if (!connection) throw new Error(`Transfer room did not connect: ${hook.error}`)
    connection.open = true
    connection.emit("open")
    await waitForLocalHello(connection)
    return connection
  }

  async function openHost(code = ROOM) {
    await hook.startHost(code)
    render()
    const peer = peers.at(-1)
    if (!peer) throw new Error(`Transfer room did not start: ${hook.error}`)
    peer.emit("open")
    const connection = new MockConnection()
    peer.emit("connection", connection)
    connection.open = true
    connection.emit("open")
    await waitForLocalHello(connection)
    return connection
  }

  async function acceptHostConnection() {
    const peer = peers.at(-1)
    const connection = new MockConnection()
    peer.emit("connection", connection)
    connection.open = true
    connection.emit("open")
    await waitForLocalHello(connection)
    return connection
  }

  async function sendRemoteHello(connection, code = ROOM) {
    const localHello = await waitForLocalHello(connection)
    const remoteRole = hook.role === "send" ? "receive" : "send"
    const remoteKey = await transfer.deriveTransferHandshakeKey(code)
    const hello = await transfer.createSessionHello(remoteRole, "Remote test device", remoteKey)
    connection.emit("data", transfer.serializeTransferMessage(hello))
    return { hello, localHello }
  }

  async function authenticate(connection, code = ROOM) {
    const { hello, localHello } = await sendRemoteHello(connection, code)
    await waitFor(() => render().status === "connected", `Transfer handshake did not complete: ${hook.error}`)
    const key = await transfer.deriveTransferSessionKey(code, localHello.nonce, hello.nonce, hook.role)
    return { hello, key }
  }

  async function flush() {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  function offer(connection, value) {
    connection.emit("data", transfer.serializeTransferMessage({ v: 2, type: "file-offer", offer: value }))
  }

  async function chunk(connection, value, key, sequence) {
    connection.emit("data", await transfer.encodeTransferChunk(new TextEncoder().encode(value), key, sequence))
  }

  function end(connection, transferId) {
    connection.emit("data", transfer.serializeTransferMessage({ v: 2, type: "file-end", transferId }))
  }

  return {
    render,
    openRoom,
    openHost,
    acceptHostConnection,
    authenticate,
    sendRemoteHello,
    flush,
    offer,
    chunk,
    end,
    controlMessages,
    createdBlobs,
    get api() { return hook },
    setEstimate(value) { estimateImpl = value },
    cleanup() { cleanup?.() },
  }
}

const FILE_OFFER = { transferId: "one", name: "file.txt", size: 5, mime: "text/plain", lastModified: 1 }

test("room codes normalize to the pairing alphabet and round-trip through QR URLs", () => {
  const code = transfer.createRoomCode()
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/)
  assert.notEqual(transfer.createRoomCode(), code)
  assert.equal(transfer.normalizeRoomCode(" abcd-efghjk "), ROOM)
  assert.equal(transfer.formatRoomCode(ROOM), "ABCDE-FGHJK")
  assert.equal(transfer.getHostPeerId(ROOM), `mpdrop-${ROOM}`)

  const url = transfer.buildPairingUrl(ROOM, ORIGIN)
  assert.equal(url, `${ORIGIN}/#transfer?room=${ROOM}&receive=1`)
  assert.equal(transfer.parsePairingUrl(url, ORIGIN), ROOM)
  assert.equal(transfer.parsePairingUrl(url, "https://example.com"), null)
  assert.equal(transfer.parsePairingUrl(`${ORIGIN}/#qr?room=${ROOM}`, ORIGIN), null)
  assert.equal(transfer.parsePairingUrl(`${ORIGIN}/#transfer?room=SHORT`, ORIGIN), null)
})

test("the file limit is exactly 1 GiB and rejects unsafe sizes", () => {
  assert.equal(transfer.MAX_FILE_BYTES, 1024 ** 3)
  assert.equal(transfer.validateFileSize(0), null)
  assert.equal(transfer.validateFileSize(1024 ** 3), null)
  assert.match(transfer.validateFileSize(1024 ** 3 + 1), /1 GB/)
  assert.match(transfer.validateFileSize(-1), /not valid/)
  assert.match(transfer.validateFileSize(Number.MAX_SAFE_INTEGER + 1), /not valid/)
  assert.equal(transfer.formatBytes(1024 ** 3), "1.00 GB")
})

test("file offers strip control characters and reject oversized or malformed metadata", () => {
  const offer = transfer.validateFileOffer({
    transferId: "transfer-1",
    name: "report\u0000.txt",
    size: 1024,
    mime: "text/plain",
    lastModified: 123,
  })
  assert.equal(offer.name, "report_.txt")
  assert.equal(transfer.validateFileOffer({ ...offer, size: transfer.MAX_FILE_BYTES + 1 }), null)
  assert.equal(transfer.validateFileOffer({ ...offer, transferId: "" }), null)
  assert.equal(transfer.validateFileOffer({ ...offer, lastModified: -1 }), null)
  assert.equal(transfer.validateFileOffer({ ...offer, mime: "x".repeat(256) }), null)
})

test("the room-code handshake authenticates both roles and rejects tampering", async () => {
  const senderKey = await transfer.deriveTransferHandshakeKey(ROOM)
  const receiverKey = await transfer.deriveTransferHandshakeKey(ROOM)
  const senderHello = await transfer.createSessionHello("send", "Sending device", senderKey)
  const receiverHello = await transfer.createSessionHello("receive", "Receiving device", receiverKey)

  assert.equal(await transfer.verifySessionHello(senderHello, "send", receiverKey), true)
  assert.equal(await transfer.verifySessionHello(receiverHello, "receive", senderKey), true)
  assert.equal(await transfer.verifySessionHello(senderHello, "receive", receiverKey), false)
  assert.equal(await transfer.verifySessionHello(
    { ...senderHello, deviceName: "Tampered device" },
    "send",
    receiverKey,
  ), false)

  const wrongCodeKey = await transfer.deriveTransferHandshakeKey(OTHER_ROOM)
  assert.equal(await transfer.verifySessionHello(senderHello, "send", wrongCodeKey), false)
  assert.deepEqual(transfer.parseTransferMessage(JSON.stringify(senderHello)), senderHello)
  assert.equal(transfer.parseTransferMessage(JSON.stringify({ ...senderHello, v: 1 })), null)
  assert.equal(transfer.parseTransferMessage(JSON.stringify({ ...senderHello, nonce: "short" })), null)
})

test("AES-GCM chunks provide confidentiality, authenticity, and replay protection", async () => {
  const senderKey = await transfer.deriveTransferHandshakeKey(ROOM)
  const receiverKey = await transfer.deriveTransferHandshakeKey(ROOM)
  const senderHello = await transfer.createSessionHello("send", "Sending device", senderKey)
  const receiverHello = await transfer.createSessionHello("receive", "Receiving device", receiverKey)
  const senderSessionKey = await transfer.deriveTransferSessionKey(ROOM, senderHello.nonce, receiverHello.nonce, "send")
  const receiverSessionKey = await transfer.deriveTransferSessionKey(ROOM, receiverHello.nonce, senderHello.nonce, "receive")
  const wrongSessionKey = await transfer.deriveTransferSessionKey(OTHER_ROOM, senderHello.nonce, receiverHello.nonce, "send")
  const bytes = new TextEncoder().encode("123456789")
  const frame = await transfer.encodeTransferChunk(bytes, senderSessionKey, 0)

  assert.equal(frame.byteLength, bytes.length + transfer.CHUNK_FRAME_OVERHEAD)
  assert.equal(new TextDecoder().decode(frame).includes("123456789"), false)
  const decoded = await transfer.decodeTransferChunk(frame, receiverSessionKey, 0)
  assert.equal(decoded.valid, true)
  assert.deepEqual(Array.from(decoded.data), Array.from(bytes))
  assert.equal((await transfer.decodeTransferChunk(frame, receiverSessionKey, 1)).valid, false)
  assert.equal((await transfer.decodeTransferChunk(frame, wrongSessionKey, 0)).valid, false)

  const corrupted = frame.slice(0)
  new Uint8Array(corrupted)[corrupted.byteLength - 1] ^= 1
  assert.equal((await transfer.decodeTransferChunk(corrupted, receiverSessionKey, 0)).valid, false)
  assert.equal(await transfer.decodeTransferChunk(new ArrayBuffer(3), receiverSessionKey, 0), null)
  assert.equal(await transfer.decodeTransferChunk(
    new Uint8Array(transfer.CHUNK_SIZE + transfer.CHUNK_FRAME_OVERHEAD + 1).buffer,
    receiverSessionKey,
    0,
  ), null)
})

test("control messages accept only complete versioned protocol values", () => {
  const hello = {
    v: 2,
    type: "session-hello",
    role: "receive",
    deviceName: "Phone · 1A2B",
    nonce: "A".repeat(43),
    proof: "B".repeat(43),
  }
  assert.deepEqual(transfer.parseTransferMessage(JSON.stringify(hello)), hello)
  assert.equal(transfer.parseTransferMessage(JSON.stringify({ ...hello, v: 1 })), null)
  assert.equal(transfer.parseTransferMessage(JSON.stringify({ ...hello, role: "host" })), null)
  assert.equal(transfer.parseTransferMessage(JSON.stringify({ v: 2, type: "unknown" })), null)
  assert.equal(transfer.parseTransferMessage("x".repeat(17 * 1024)), null)

  const offer = { transferId: "one", name: "file.txt", size: 5, mime: "text/plain", lastModified: 1 }
  const message = { v: 2, type: "file-offer", offer }
  assert.deepEqual(transfer.parseTransferMessage(JSON.stringify(message)), message)
  assert.equal(transfer.parseTransferMessage(JSON.stringify({ ...message, offer: { ...offer, size: -1 } })), null)
  assert.equal(transfer.parseTransferMessage(JSON.stringify({ v: 2, type: "chunk-ack", transferId: "one", bytes: -1 })), null)
  assert.equal(transfer.parseTransferMessage(JSON.stringify({ v: 2, type: "file-response", transferId: "one", accepted: "yes" })), null)
})

test("Open Relay credentials use the documented one-hour REST HMAC format", async () => {
  const now = 1_800_000_000_000
  const servers = await transfer.createOpenRelayIceServers(now)
  const username = String(Math.floor(now / 1000) + 3600)
  const expected = crypto.createHmac("sha1", "openrelayprojectsecret").update(username).digest("base64")
  assert.equal(servers.length, 1)
  assert.equal(servers[0].username, username)
  assert.equal(servers[0].credential, expected)
  assert.ok(servers[0].urls.some((url) => url.startsWith("turns:")))
  assert.ok(servers[0].urls.some((url) => url.includes("transport=tcp")))
})

test("the default relay is disclosed as community capacity and includes STUN", async () => {
  const result = await transfer.getTransferIceServers({ now: 1_800_000_000_000 })
  assert.equal(result.relayMode, "community")
  assert.equal(result.servers.length, 3)
  assert.ok(result.servers.some((server) => String(server.urls).startsWith("stun:")))
  assert.ok(result.servers.some((server) => String(server.urls).includes("openrelay")))
})

test("private TURN accepts short-lived endpoint credentials and rejects insecure endpoints", async () => {
  const previousWindow = global.window
  global.window = { location: { origin: ORIGIN } }
  try {
    const result = await transfer.getTransferIceServers({
      credentialsUrl: "/api/turn",
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ iceServers: [{ urls: ["turn:turn.example.com:3478"], username: "short", credential: "token" }] }),
      }),
    })
    assert.equal(result.relayMode, "private")
    assert.equal(result.servers.length, 3)

    const insecure = await transfer.getTransferIceServers({
      credentialsUrl: "http://turn.example.com/credentials",
      fetchImpl: async () => { throw new Error("should not fetch") },
    })
    assert.equal(insecure.relayMode, "none")
    assert.match(insecure.warning, /HTTPS/)
  } finally {
    global.window = previousWindow
  }
})

test("incomplete or invalid TURN configuration falls back to direct STUN", async () => {
  const incomplete = await transfer.getTransferIceServers({ urls: "turn:example.com" })
  assert.equal(incomplete.relayMode, "none")
  assert.match(incomplete.warning, /incomplete/)

  const invalid = await transfer.getTransferIceServers({
    urls: "https://example.com",
    username: "user",
    credential: "secret",
  })
  assert.equal(invalid.relayMode, "none")
  assert.match(invalid.warning, /invalid/)
})

test("transfer integration bypasses the generic 25 MB tool pipeline", () => {
  const app = fs.readFileSync(path.resolve(__dirname, "../src/App.tsx"), "utf8")
  const component = fs.readFileSync(path.resolve(__dirname, "../src/FileTransferTool.tsx"), "utf8")
  const hook = fs.readFileSync(path.resolve(__dirname, "../src/useFileTransfer.ts"), "utf8")
  assert.match(app, /pageRoute === "transfer"/)
  assert.match(app, /<FileTransferTool/)
  assert.match(component, /1 GB/)
  assert.match(hook, /serialization: "raw"/)
  assert.match(hook, /navigator\.storage\.getDirectory/)
  assert.match(hook, /createWritable/)
  assert.match(hook, /getConnectionPath/)
})

test("wrong transfer codes and legacy handshakes cannot establish a session", async () => {
  const wrongCode = createTransferHookHarness()
  const wrongConnection = await wrongCode.openRoom()
  await wrongCode.sendRemoteHello(wrongConnection, OTHER_ROOM)
  await waitFor(() => wrongCode.render().status === "error", "A wrong code was not rejected")
  assert.match(wrongCode.api.error, /code could not be verified/)
  assert.equal(wrongConnection.open, false)
  wrongCode.cleanup()

  const legacy = createTransferHookHarness()
  const legacyConnection = await legacy.openRoom()
  legacyConnection.emit("data", JSON.stringify({
    v: 1,
    type: "session-hello",
    role: "send",
    deviceName: "Legacy device",
  }))
  await waitFor(() => legacy.render().status === "error", "A legacy handshake was not rejected")
  assert.match(legacy.api.error, /unsupported|malformed/)
  assert.equal(legacyConnection.open, false)
  legacy.cleanup()
})

test("an unauthenticated connection cannot destroy the host room", async () => {
  const harness = createTransferHookHarness()
  const rejectedConnection = await harness.openHost()
  await harness.sendRemoteHello(rejectedConnection, OTHER_ROOM)
  await waitFor(
    () => !rejectedConnection.open && harness.render().status === "hosting",
    "The host room did not survive an unauthenticated connection",
  )
  assert.equal(harness.api.roomCode, ROOM)

  const validConnection = await harness.acceptHostConnection()
  await harness.authenticate(validConnection)
  assert.equal(harness.render().status, "connected")
  harness.cleanup()
})

test("file messages and replayed handshakes are rejected outside the authenticated state", async () => {
  const preAuth = createTransferHookHarness()
  const preAuthConnection = await preAuth.openRoom()
  preAuth.offer(preAuthConnection, FILE_OFFER)
  await waitFor(() => preAuth.render().status === "error", "A pre-authentication offer was not rejected")
  assert.match(preAuth.api.error, /before the secure handshake/)
  assert.equal(preAuthConnection.open, false)
  preAuth.cleanup()

  const replay = createTransferHookHarness()
  const replayConnection = await replay.openRoom()
  const { hello } = await replay.authenticate(replayConnection)
  replayConnection.emit("data", transfer.serializeTransferMessage(hello))
  await waitFor(() => replay.render().status === "error", "A replayed handshake was not rejected")
  assert.match(replay.api.error, /replayed/)
  replay.cleanup()
})

test("the sender encrypts queued file chunks before putting them on the data channel", async () => {
  const harness = createTransferHookHarness()
  const connection = await harness.openHost()
  const { key } = await harness.authenticate(connection)
  assert.equal(harness.api.enqueueFiles([new File(["hello"], "file.txt", { type: "text/plain" })]), "")

  await waitFor(
    () => harness.controlMessages(connection).some((message) => message.type === "file-offer"),
    "The authenticated file offer was not sent",
  )
  const offer = harness.controlMessages(connection).find((message) => message.type === "file-offer").offer
  connection.emit("data", transfer.serializeTransferMessage({
    v: 2,
    type: "file-response",
    transferId: offer.transferId,
    accepted: true,
  }))
  await waitFor(() => connection.messages.some((message) => message instanceof ArrayBuffer), "No encrypted chunk was sent")
  const frame = connection.messages.find((message) => message instanceof ArrayBuffer)
  assert.equal(new TextDecoder().decode(frame).includes("hello"), false)
  const decoded = await transfer.decodeTransferChunk(frame, key, 0)
  assert.equal(decoded.valid, true)
  assert.equal(new TextDecoder().decode(decoded.data), "hello")

  await waitFor(
    () => harness.controlMessages(connection).some((message) => message.type === "file-end"),
    "The sender did not finish the file",
  )
  connection.emit("data", transfer.serializeTransferMessage({ v: 2, type: "file-complete", transferId: offer.transferId }))
  await waitFor(() => harness.render().outbound[0]?.status === "complete", "The sender did not record completion")
  harness.cleanup()
})

test("tampered authenticated chunks fail the receive without writing a file", async () => {
  const harness = createTransferHookHarness()
  const connection = await harness.openRoom()
  const { key } = await harness.authenticate(connection)
  harness.offer(connection, FILE_OFFER)
  await harness.flush()
  await harness.api.respondToOffer(true)

  const frame = await transfer.encodeTransferChunk(new TextEncoder().encode("hello"), key, 0)
  new Uint8Array(frame)[frame.byteLength - 1] ^= 1
  connection.emit("data", frame)
  await waitFor(() => harness.render().activeReceive?.status === "error", "A tampered chunk was not rejected")
  assert.match(harness.api.activeReceive.error, /authenticity|sequence/)
  assert.equal(harness.createdBlobs.length, 0)
  harness.cleanup()
})

test("cancelling a receive discards queued chunks without closing the room", async () => {
  const harness = createTransferHookHarness()
  const connection = await harness.openRoom()
  const { key } = await harness.authenticate(connection)
  harness.offer(connection, { ...FILE_OFFER, size: 10 })
  await harness.flush()
  await harness.api.respondToOffer(true)

  await harness.chunk(connection, "hello", key, 0)
  await harness.flush()
  harness.api.cancelTransfer(FILE_OFFER.transferId)
  await harness.chunk(connection, "world", key, 1)
  await harness.flush()
  harness.end(connection, FILE_OFFER.transferId)
  await harness.flush()

  const afterCancel = harness.render()
  assert.equal(connection.open, true, afterCancel.error)
  assert.equal(harness.controlMessages(connection).some((message) => message.type === "session-end"), false)

  harness.offer(connection, { ...FILE_OFFER, transferId: "two" })
  await harness.flush()
  await harness.api.respondToOffer(true)
  await harness.chunk(connection, "fresh", key, 2)
  harness.end(connection, "two")
  await harness.flush()

  const latest = harness.render()
  assert.equal(latest.received.length, 1)
  assert.equal(await harness.createdBlobs[0].text(), "fresh")
  harness.cleanup()
})

test("queued chunks from a previous room cannot write into a new receive", async () => {
  const harness = createTransferHookHarness()
  const oldConnection = await harness.openRoom()
  const oldAuth = await harness.authenticate(oldConnection)
  harness.offer(oldConnection, FILE_OFFER)
  await harness.flush()
  await harness.api.respondToOffer(true)
  await harness.chunk(oldConnection, "stale", oldAuth.key, 0)
  harness.api.leaveRoom()

  const newConnection = await harness.openRoom(OTHER_ROOM)
  const newAuth = await harness.authenticate(newConnection, OTHER_ROOM)
  harness.offer(newConnection, { ...FILE_OFFER, transferId: "new-room-file" })
  await harness.flush()
  await harness.api.respondToOffer(true)
  await harness.chunk(newConnection, "fresh", newAuth.key, 0)
  harness.end(newConnection, "new-room-file")
  await waitFor(
    () => harness.render().received.length === 1,
    () => `The new room did not finish: ${JSON.stringify({
      error: harness.render().error,
      status: harness.render().status,
      active: harness.render().activeReceive,
      incoming: harness.render().incomingOffer,
    })}`,
  )

  const latest = harness.render()
  assert.equal(latest.received.length, 1)
  assert.equal(await harness.createdBlobs[0].text(), "fresh")
  harness.cleanup()
})

test("a stale accept preparation cannot install a receiver in a new room", async () => {
  const harness = createTransferHookHarness()
  let resolveOldEstimate
  let estimateCalls = 0
  harness.setEstimate(async () => {
    estimateCalls += 1
    if (estimateCalls === 1) {
      return new Promise((resolve) => { resolveOldEstimate = resolve })
    }
    return { quota: 1024 ** 3, usage: 0 }
  })

  const oldConnection = await harness.openRoom()
  await harness.authenticate(oldConnection)
  harness.offer(oldConnection, FILE_OFFER)
  await harness.flush()
  const staleAccept = harness.api.respondToOffer(true)
  harness.api.leaveRoom()

  const newConnection = await harness.openRoom(OTHER_ROOM)
  const newAuth = await harness.authenticate(newConnection, OTHER_ROOM)
  harness.offer(newConnection, { ...FILE_OFFER, transferId: "new-room-file" })
  await harness.flush()
  await harness.api.respondToOffer(true)
  resolveOldEstimate({ quota: 1024 ** 3, usage: 0 })
  await staleAccept
  await harness.flush()

  assert.equal(newConnection.messages.some((message) => {
    const parsed = JSON.parse(message)
    return parsed.type === "file-response" && parsed.transferId === FILE_OFFER.transferId
  }), false)

  await harness.chunk(newConnection, "fresh", newAuth.key, 0)
  harness.end(newConnection, "new-room-file")
  await harness.flush()
  assert.equal(await harness.createdBlobs[0].text(), "fresh")
  harness.cleanup()
})
