export const MAX_FILE_BYTES = 1024 ** 3
export const MAX_FILES = 20
export const ROOM_CODE_LENGTH = 10
export const ROOM_PREFIX = "mpdrop-"
export const TRANSFER_VERSION = 2
export const CHUNK_SIZE = 128 * 1024
export const CHUNK_FRAME_OVERHEAD = 40
export const HANDSHAKE_ITERATIONS = 100_000
export const ACK_INTERVAL = 4 * 1024 * 1024
export const BUFFER_HIGH_WATER = 2 * 1024 * 1024
export const MEMORY_FALLBACK_LIMIT = 128 * 1024 * 1024

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const HANDSHAKE_VALUE_PATTERN = /^[A-Za-z0-9_-]{43}$/
const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
]

export type TransferRole = "send" | "receive"
export type TransferPath = "connecting" | "local" | "direct" | "relay"

export interface FileOffer {
  transferId: string
  name: string
  size: number
  mime: string
  lastModified: number
}

export type TransferMessage =
  | {
      v: 2
      type: "session-hello"
      role: TransferRole
      deviceName: string
      nonce: string
      proof: string
    }
  | { v: 2; type: "session-end" }
  | { v: 2; type: "file-offer"; offer: FileOffer }
  | { v: 2; type: "file-response"; transferId: string; accepted: boolean; reason?: string }
  | { v: 2; type: "chunk-ack"; transferId: string; bytes: number }
  | { v: 2; type: "file-end"; transferId: string }
  | { v: 2; type: "file-complete"; transferId: string }
  | { v: 2; type: "file-error"; transferId: string; message: string }
  | { v: 2; type: "transfer-cancel"; transferId?: string }

export interface TransferIceResult {
  servers: RTCIceServer[]
  relayMode: "private" | "community" | "none"
  warning?: string
}

export interface TransferIceOptions {
  credentialsUrl?: string
  urls?: string
  username?: string
  credential?: string
  fetchImpl?: typeof fetch
  now?: number
}

export function createRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte & 31]).join("")
}

export function normalizeRoomCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, ROOM_CODE_LENGTH)
}

export function formatRoomCode(value: string): string {
  const code = normalizeRoomCode(value)
  return code.length > 5 ? `${code.slice(0, 5)}-${code.slice(5)}` : code
}

export function getHostPeerId(roomCode: string): string {
  return `${ROOM_PREFIX}${normalizeRoomCode(roomCode)}`
}

export function buildPairingUrl(roomCode: string, origin: string): string {
  return `${origin}/#transfer?room=${normalizeRoomCode(roomCode)}&receive=1`
}

export function parsePairingUrl(value: string, currentOrigin: string): string | null {
  try {
    const url = new URL(value, currentOrigin)
    if (url.origin !== currentOrigin) return null
    const [route, query = ""] = url.hash.slice(1).split("?")
    if (route !== "transfer") return null
    const roomCode = normalizeRoomCode(new URLSearchParams(query).get("room") || "")
    return roomCode.length === ROOM_CODE_LENGTH ? roomCode : null
  } catch {
    return null
  }
}

export function cleanFileName(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, "_").slice(0, 255) || "Untitled file"
}

export function validateFileSize(size: number): string | null {
  if (!Number.isSafeInteger(size) || size < 0) return "This file size is not valid."
  if (size > MAX_FILE_BYTES) return "Each file must be 1 GB or smaller."
  return null
}

export function validateFileOffer(value: unknown): FileOffer | null {
  if (!value || typeof value !== "object") return null
  const offer = value as Record<string, unknown>
  if (
    typeof offer.transferId !== "string" ||
    !offer.transferId ||
    offer.transferId.length > 80 ||
    typeof offer.name !== "string" ||
    !offer.name ||
    offer.name.length > 512 ||
    typeof offer.size !== "number" ||
    validateFileSize(offer.size) ||
    typeof offer.mime !== "string" ||
    offer.mime.length > 255 ||
    typeof offer.lastModified !== "number" ||
    !Number.isSafeInteger(offer.lastModified) ||
    offer.lastModified < 0
  ) {
    return null
  }
  return {
    transferId: offer.transferId,
    name: cleanFileName(offer.name),
    size: offer.size,
    mime: offer.mime,
    lastModified: offer.lastModified,
  }
}

export function serializeTransferMessage(message: TransferMessage): string {
  return JSON.stringify(message)
}

export function parseTransferMessage(value: string): TransferMessage | null {
  if (!value || value.length > 16 * 1024) return null
  try {
    const message = JSON.parse(value) as Record<string, unknown>
    if (message.v !== TRANSFER_VERSION || typeof message.type !== "string") return null
    if (message.type === "session-hello") {
      if (
        (message.role !== "send" && message.role !== "receive") ||
        typeof message.deviceName !== "string" ||
        !message.deviceName ||
        message.deviceName.length > 120 ||
        typeof message.nonce !== "string" ||
        !HANDSHAKE_VALUE_PATTERN.test(message.nonce) ||
        typeof message.proof !== "string" ||
        !HANDSHAKE_VALUE_PATTERN.test(message.proof)
      ) {
        return null
      }
      return {
        v: 2,
        type: "session-hello",
        role: message.role,
        deviceName: message.deviceName,
        nonce: message.nonce,
        proof: message.proof,
      }
    }
    if (message.type === "session-end") return { v: 2, type: "session-end" }
    if (message.type === "file-offer") {
      const offer = validateFileOffer(message.offer)
      return offer ? { v: 2, type: "file-offer", offer } : null
    }
    if (message.type === "file-response") {
      if (
        typeof message.transferId !== "string" ||
        !message.transferId ||
        message.transferId.length > 80 ||
        typeof message.accepted !== "boolean" ||
        (message.reason !== undefined &&
          (typeof message.reason !== "string" || message.reason.length > 300))
      ) {
        return null
      }
      return {
        v: 2,
        type: "file-response",
        transferId: message.transferId,
        accepted: message.accepted,
        reason: message.reason,
      }
    }
    if (message.type === "chunk-ack") {
      if (
        typeof message.transferId !== "string" ||
        !message.transferId ||
        message.transferId.length > 80 ||
        typeof message.bytes !== "number" ||
        !Number.isSafeInteger(message.bytes) ||
        message.bytes < 0 ||
        message.bytes > MAX_FILE_BYTES
      ) {
        return null
      }
      return { v: 2, type: "chunk-ack", transferId: message.transferId, bytes: message.bytes }
    }
    if (
      message.type === "file-end" ||
      message.type === "file-complete" ||
      message.type === "file-error"
    ) {
      if (
        typeof message.transferId !== "string" ||
        !message.transferId ||
        message.transferId.length > 80 ||
        (message.type === "file-error" &&
          (typeof message.message !== "string" || !message.message || message.message.length > 300))
      ) {
        return null
      }
      return message.type === "file-error"
        ? { v: 2, type: "file-error", transferId: message.transferId, message: message.message as string }
        : { v: 2, type: message.type, transferId: message.transferId }
    }
    if (message.type === "transfer-cancel") {
      if (
        message.transferId !== undefined &&
        (typeof message.transferId !== "string" ||
          !message.transferId ||
          message.transferId.length > 80)
      ) {
        return null
      }
      return { v: 2, type: "transfer-cancel", transferId: message.transferId }
    }
    return null
  } catch {
    return null
  }
}

function bytesToBase64Url(value: Uint8Array): string {
  let binary = ""
  for (const byte of value) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  if (!HANDSHAKE_VALUE_PATTERN.test(value)) throw new Error("Invalid handshake value")
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function deriveTransferKey(
  roomCode: string,
  salt: string,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  if (normalizeRoomCode(roomCode).length !== ROOM_CODE_LENGTH) {
    throw new Error("A complete room code is required")
  }
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(normalizeRoomCode(roomCode)),
    "PBKDF2",
    false,
    ["deriveKey"],
  )
  const algorithm = usages.includes("sign")
    ? { name: "HMAC", hash: "SHA-256", length: 256 }
    : { name: "AES-GCM", length: 256 }
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode(salt),
      iterations: HANDSHAKE_ITERATIONS,
      hash: "SHA-256",
    },
    material,
    algorithm,
    false,
    usages,
  )
}

export function deriveTransferHandshakeKey(roomCode: string): Promise<CryptoKey> {
  return deriveTransferKey(roomCode, "masterfilepro-transfer:v2:authentication", ["sign", "verify"])
}

export function deriveTransferSessionKey(
  roomCode: string,
  localNonce: string,
  remoteNonce: string,
  localRole: TransferRole,
): Promise<CryptoKey> {
  const hostNonce = localRole === "send" ? localNonce : remoteNonce
  const receiverNonce = localRole === "receive" ? localNonce : remoteNonce
  return deriveTransferKey(
    roomCode,
    `masterfilepro-transfer:v2:${hostNonce}:${receiverNonce}:payload`,
    ["encrypt", "decrypt"],
  )
}

function handshakeProof(role: TransferRole, deviceName: string, nonce: string): string {
  return `masterfilepro-transfer:v2:hello:${role}:${deviceName}:${nonce}`
}

export async function createSessionHello(
  role: TransferRole,
  deviceName: string,
  key: CryptoKey,
): Promise<Extract<TransferMessage, { type: "session-hello" }>> {
  const nonce = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)))
  const proof = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(handshakeProof(role, deviceName, nonce)),
  )
  return {
    v: 2,
    type: "session-hello",
    role,
    deviceName,
    nonce,
    proof: bytesToBase64Url(new Uint8Array(proof)),
  }
}

export async function verifySessionHello(
  message: Extract<TransferMessage, { type: "session-hello" }>,
  expectedRole: TransferRole,
  key: CryptoKey,
): Promise<boolean> {
  if (message.role !== expectedRole) return false
  try {
    return await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlToBytes(message.proof),
      new TextEncoder().encode(handshakeProof(message.role, message.deviceName, message.nonce)),
    )
  } catch {
    return false
  }
}

const CHUNK_MAGIC = new Uint8Array([0x4d, 0x50, 0x46, 0x32])
const CHUNK_HEADER_BYTES = 24

export async function encodeTransferChunk(
  value: Uint8Array,
  key: CryptoKey,
  sequence: number,
): Promise<ArrayBuffer> {
  if (!Number.isSafeInteger(sequence) || sequence < 0) throw new Error("Invalid chunk sequence")
  if (value.length > CHUNK_SIZE) throw new Error("Transfer chunk is too large")
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const frame = new Uint8Array(CHUNK_HEADER_BYTES)
  frame.set(CHUNK_MAGIC, 0)
  new DataView(frame.buffer).setBigUint64(4, BigInt(sequence), false)
  frame.set(iv, 12)
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: frame, tagLength: 128 },
    key,
    new Uint8Array(value),
  )
  const encrypted = new Uint8Array(CHUNK_HEADER_BYTES + ciphertext.byteLength)
  encrypted.set(frame)
  encrypted.set(new Uint8Array(ciphertext), CHUNK_HEADER_BYTES)
  return encrypted.buffer
}

export async function decodeTransferChunk(
  value: ArrayBuffer | ArrayBufferView,
  key: CryptoKey,
  expectedSequence: number,
): Promise<{ data: Uint8Array; valid: boolean } | null> {
  const bytes = new Uint8Array(value instanceof ArrayBuffer
    ? new Uint8Array(value)
    : new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
  if (
    bytes.length < CHUNK_HEADER_BYTES + 16 ||
    bytes.length > CHUNK_SIZE + CHUNK_FRAME_OVERHEAD ||
    !CHUNK_MAGIC.every((byte, index) => bytes[index] === byte)
  ) {
    return null
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sequence = view.getBigUint64(4, false)
  if (sequence !== BigInt(expectedSequence)) return { data: new Uint8Array(), valid: false }
  try {
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: bytes.subarray(12, CHUNK_HEADER_BYTES),
        additionalData: bytes.subarray(0, CHUNK_HEADER_BYTES),
        tagLength: 128,
      },
      key,
      bytes.subarray(CHUNK_HEADER_BYTES),
    )
    return { data: new Uint8Array(plaintext), valid: true }
  } catch {
    return { data: new Uint8Array(), valid: false }
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

async function hmacSha1Base64(value: string, secret: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  )
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value))
  return btoa(String.fromCharCode(...new Uint8Array(signature)))
}

export async function createOpenRelayIceServers(now = Date.now()): Promise<RTCIceServer[]> {
  const username = String(Math.floor(now / 1000) + 3600)
  const credential = await hmacSha1Base64(username, "openrelayprojectsecret")
  return [
    {
      urls: [
        "turn:staticauth.openrelay.metered.ca:80?transport=udp",
        "turn:staticauth.openrelay.metered.ca:443?transport=udp",
        "turn:staticauth.openrelay.metered.ca:443?transport=tcp",
        "turns:staticauth.openrelay.metered.ca:443?transport=tcp",
      ],
      username,
      credential,
    },
  ]
}

function normalizeIceServers(value: unknown): RTCIceServer[] | null {
  const list = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as { iceServers?: unknown }).iceServers)
      ? (value as { iceServers: unknown[] }).iceServers
      : null
  if (!list || list.length === 0 || list.length > 20) return null
  const servers: RTCIceServer[] = []
  for (const entry of list) {
    if (!entry || typeof entry !== "object") return null
    const server = entry as Record<string, unknown>
    const urls = typeof server.urls === "string"
      ? [server.urls]
      : Array.isArray(server.urls) && server.urls.every((url) => typeof url === "string")
        ? server.urls
        : null
    if (!urls || urls.length === 0 || urls.length > 12) return null
    if (urls.some((url) => url.length > 2048 || !/^(stun|stuns|turn|turns):/i.test(url))) return null
    if (
      (server.username !== undefined && (typeof server.username !== "string" || server.username.length > 255)) ||
      (server.credential !== undefined && (typeof server.credential !== "string" || server.credential.length > 1024))
    ) {
      return null
    }
    servers.push({
      urls: urls.length === 1 ? urls[0] : urls,
      username: server.username as string | undefined,
      credential: server.credential as string | undefined,
    })
  }
  return servers
}

export async function getTransferIceServers(
  options: TransferIceOptions = {},
): Promise<TransferIceResult> {
  if (options.credentialsUrl) {
    try {
      const url = new URL(options.credentialsUrl, window.location.origin)
      if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
        throw new Error("TURN credential URLs must use HTTPS.")
      }
      const response = await (options.fetchImpl || fetch)(url, { signal: AbortSignal.timeout(6000) })
      if (!response.ok) throw new Error(`TURN credentials returned ${response.status}.`)
      const servers = normalizeIceServers(await response.json())
      if (!servers) throw new Error("TURN credentials returned an invalid server list.")
      return { servers: [...DEFAULT_STUN_SERVERS, ...servers], relayMode: "private" }
    } catch (error) {
      return {
        servers: DEFAULT_STUN_SERVERS,
        relayMode: "none",
        warning: `Private TURN is unavailable. Direct connections still work. ${error instanceof Error ? error.message : ""}`.trim(),
      }
    }
  }

  if (options.urls || options.username || options.credential) {
    if (!options.urls || !options.username || !options.credential) {
      return {
        servers: DEFAULT_STUN_SERVERS,
        relayMode: "none",
        warning: "TURN configuration is incomplete. Direct connections still work.",
      }
    }
    const urls = options.urls.split(",").map((url) => url.trim()).filter(Boolean)
    const servers = normalizeIceServers([{ urls, username: options.username, credential: options.credential }])
    if (!servers) {
      return {
        servers: DEFAULT_STUN_SERVERS,
        relayMode: "none",
        warning: "TURN configuration is invalid. Direct connections still work.",
      }
    }
    return { servers: [...DEFAULT_STUN_SERVERS, ...servers], relayMode: "private" }
  }

  return {
    servers: [...DEFAULT_STUN_SERVERS, ...(await createOpenRelayIceServers(options.now))],
    relayMode: "community",
  }
}
