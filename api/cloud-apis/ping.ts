import { isIP } from "node:net"
import { lookup } from "node:dns/promises"
import http from "node:http"
import https from "node:https"
import { requireAdmin } from "../../server/_lib/auth.ts"

function ipv6Groups(input: string): number[] | null {
  let ip = input.replace(/%.*$/, "")

  // A dotted quad tail (::ffff:127.0.0.1) is rewritten to its two hex groups so
  // every spelling of the same address is read the same way.
  if (ip.includes(".")) {
    const colon = ip.lastIndexOf(":")
    if (colon === -1) return null

    const octets = ip.slice(colon + 1).split(".").map(Number)
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null
    }

    ip = `${ip.slice(0, colon + 1)}${(((octets[0] << 8) | octets[1]) >>> 0).toString(16)}:${(
      ((octets[2] << 8) | octets[3]) >>> 0
    ).toString(16)}`
  }

  const halves = ip.split("::")
  if (halves.length > 2) return null

  const split = (part: string) => (part ? part.split(":") : [])
  const head = split(halves[0])
  const tail = halves.length === 2 ? split(halves[1]) : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 0 : missing !== 0) return null

  const groups = halves.length === 2 ? [...head, ...Array(missing).fill("0"), ...tail] : head
  if (groups.length !== 8) return null

  const parsed: number[] = []
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null
    parsed.push(parseInt(group, 16))
  }
  return parsed
}

function groupsToIPv4(high: number, low: number): string {
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
}

// Range checks are done on the parsed address rather than the hostname text, so
// 0x7f000001, 127.1, [::1] and an IPv4-mapped IPv6 literal all land in the same
// bucket instead of slipping past a string comparison.
export function isPrivateAddress(input: string): boolean {
  const ip = input.replace(/^\[|\]$/g, "").toLowerCase()

  // A control character is never part of a real host, and a name built only from
  // digits and dots (127.1, 2130706433) is an address this parser will not read but
  // some resolvers still dial, so both are refused rather than probed.
  if (/[\u0000-\u0020]/.test(input)) return true

  if (isIP(ip) === 0 && /^(?:[0-9.]+|0x[0-9a-f]+|[0-9]+)$/.test(ip)) return true

  const version = isIP(ip)

  if (version === 4) {
    const [a, b] = ip.split(".").map(Number)

    if (a === 0 || a === 10 || a === 127) return true

    if (a === 169 && b === 254) return true

    if (a === 172 && b >= 16 && b <= 31) return true

    if (a === 192 && b === 168) return true

    if (a === 192 && b === 0) return true

    if (a === 100 && b >= 64 && b <= 127) return true

    if (a === 198 && (b === 18 || b === 19)) return true

    return a >= 224
  }

  if (version === 6) {
    const groups = ipv6Groups(ip)

    // Anything this parser cannot read is refused rather than dialed.
    if (!groups) return true

    if (groups.every((part) => part === 0)) return true

    if (groups.slice(0, 7).every((part) => part === 0) && groups[7] === 1) return true

    // ::ffff:a.b.c.d (mapped) and ::ffff:0:a.b.c.d (translated) both reach the
    // same IPv4 target, whether it is spelled in hex or as a dotted quad.
    const mapped = groups.slice(0, 5).every((part) => part === 0) && groups[5] === 0xffff
    const translated = groups.slice(0, 4).every((part) => part === 0) && groups[4] === 0xffff && groups[5] === 0
    if (mapped || translated) return isPrivateAddress(groupsToIPv4(groups[6], groups[7]))

    // Deprecated IPv4-compatible ::a.b.c.d.
    if (groups.slice(0, 6).every((part) => part === 0)) {
      return isPrivateAddress(groupsToIPv4(groups[6], groups[7]))
    }

    // 64:ff9b::/96 (well-known NAT64) embeds the IPv4 target; the 64:ff9b:1::/48
    // local-use block has no such fixed position, so it is refused outright.
    if (groups[0] === 0x64 && groups[1] === 0xff9b) {
      if (groups.slice(2, 6).every((part) => part === 0)) {
        return isPrivateAddress(groupsToIPv4(groups[6], groups[7]))
      }
      return true
    }

    // 6to4 2002::/16 embeds the IPv4 endpoint in groups 1-2.
    if (groups[0] === 0x2002) return isPrivateAddress(groupsToIPv4(groups[1], groups[2]))

    // Teredo 2001::/32 hides an obfuscated address, so it is refused outright.
    if (groups[0] === 0x2001 && groups[1] === 0x0000) return true

    // fe80::/10 link-local, fc00::/7 unique local, ff00::/8 multicast.
    if ((groups[0] & 0xffc0) === 0xfe80) return true
    if ((groups[0] & 0xfe00) === 0xfc00) return true
    if ((groups[0] & 0xff00) === 0xff00) return true

    return false
  }

  return false
}

type ResolvedAddress = { address: string; family: number }

// net calls this with { all: true } whenever autoSelectFamily is enabled (the
// Node 20+ default) and expects an array back; the single-address form is still
// used otherwise. Returning only one shape made every pinned probe fail with
// ERR_INVALID_IP_ADDRESS before it connected.
export function pinnedLookupFor(pinned: ResolvedAddress) {
  return (
    _hostname: string,
    options: { all?: boolean },
    callback: (
      error: null,
      address: string | ResolvedAddress[],
      family?: number,
    ) => void,
  ) => {
    if (options?.all) callback(null, [{ address: pinned.address, family: pinned.family }])
    else callback(null, pinned.address, pinned.family)
  }
}

function requestOnce(
  target: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  pinned: ResolvedAddress | null,
  includeBody: boolean,
  signal: AbortSignal,
): Promise<{ status: number; snippet: string }> {
  return new Promise((resolve, reject) => {
    const isHttps = target.protocol === "https:"

    // The connection dials the address that was already validated, while Node still
    // sends the original Host header and TLS SNI. That closes the window where a
    // second DNS answer could point the same name at a private address.
    const pinnedLookup = pinned ? pinnedLookupFor(pinned) : undefined

    const agent = isHttps
      ? new https.Agent({ keepAlive: false, lookup: pinnedLookup as any })
      : new http.Agent({ keepAlive: false, lookup: pinnedLookup as any })

    const finalHeaders = { ...headers }
    if (body && !Object.keys(finalHeaders).some((key) => key.toLowerCase() === "content-length")) {
      finalHeaders["Content-Length"] = String(Buffer.byteLength(body))
    }

    const request = (isHttps ? https : http).request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined,
        path: `${target.pathname}${target.search}`,
        method,
        headers: finalHeaders,
        agent,
        signal,
      },
      (response) => {
        const status = response.statusCode || 0
        response.on("error", (error) => {
          agent.destroy()
          reject(error)
        })

        if (!includeBody) {
          response.resume()
          response.on("end", () => {
            agent.destroy()
            resolve({ status, snippet: "" })
          })
          return
        }

        let snippet = ""
        response.setEncoding("utf8")
        response.on("data", (chunk: string) => {
          if (snippet.length < 240) snippet = `${snippet}${chunk}`.slice(0, 240)
        })
        response.on("end", () => {
          agent.destroy()
          resolve({ status, snippet })
        })
      },
    )

    request.on("error", (error) => {
      agent.destroy()
      reject(error)
    })

    if (body) request.write(body)
    request.end()
  })
}

async function probe(
  url: string,
  method: string,
  headers: Record<string, string> = {},
  body?: string,
  includeBody = false,
  pinned: ResolvedAddress | null = null,
) {
  const controller = new AbortController()

  const timer = setTimeout(() => controller.abort(), 5000)

  try {
    // Redirects are never followed: a public host answering 302 to an internal
    // address would otherwise be fetched by this server on its owner's advice.
    const { status, snippet } = await requestOnce(
      new URL(url),
      method,
      headers,
      body,
      pinned,
      includeBody,
      controller.signal,
    )

    // A provider can answer 401 for two very different reasons ("unknown key" vs
    // "valid key, wrong path"), so the verdict rules get to read the reply. Only
    // provider specs opt in; a generic endpoint's page is never downloaded.
    return { status, timedOut: false, error: "", snippet: snippet.slice(0, 240) }
  } catch (err: any) {
    return {
      status: 0,
      timedOut: err?.name === "AbortError",
      error: err?.cause?.code || err?.code || err?.message || "unreachable",
      snippet: "",
    }
  } finally {
    clearTimeout(timer)
  }
}

interface ProviderSpec {
  label: string
  hostSuffix: string
  needsClientSecret?: boolean
  buildRequest: (
    parsedUrl: URL,
    apiKey: string,
    clientSecret: string,
  ) => { url: string; method: string; headers?: Record<string, string>; body?: string }
  isAccepted: (status: number, hasKey: boolean, snippet: string) => boolean
  // Optional note shown instead of "Connected & Ready" when the probe passed for a
  // reason the operator should know about (e.g. credentials valid, path incomplete).
  acceptNote?: (status: number, snippet: string) => string
}

export const PROVIDER_SPECS: Record<string, ProviderSpec> = {
  google: {
    label: "Google AI Studio",
    hostSuffix: "generativelanguage.googleapis.com",
    buildRequest: (parsedUrl, apiKey) => {
      const basePath = parsedUrl.pathname.replace(/\/+$/, "") || "/v1beta"
      return {
        url: `${parsedUrl.origin}${basePath}/models`,
        method: "GET",
        headers: apiKey ? { "x-goog-api-key": apiKey } : undefined,
      }
    },
    isAccepted: (status) => status >= 200 && status < 400,
  },
  groq: {
    label: "Groq Cloud",
    hostSuffix: "api.groq.com",
    buildRequest: (parsedUrl, apiKey) => ({
      url: `${parsedUrl.origin}/openai/v1/models`,
      method: "GET",
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
    }),
    isAccepted: (status) => status >= 200 && status < 400,
  },
  ilovepdf: {
    label: "iLovePDF",
    hostSuffix: "api.ilovepdf.com",
    buildRequest: (parsedUrl, apiKey) => ({
      url: `${parsedUrl.origin}/v1/auth`,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: apiKey ? JSON.stringify({ public_key: apiKey }) : undefined,
    }),
    isAccepted: (status) => status >= 200 && status < 400,
  },
  tinypng: {
    label: "TinyPNG",
    hostSuffix: "api.tinify.com",
    buildRequest: (parsedUrl, apiKey) => ({
      url: `${parsedUrl.origin}/shrink`,
      method: "POST",
      headers: apiKey
        ? { Authorization: `Basic ${Buffer.from(`api:${apiKey}`).toString("base64")}` }
        : undefined,
    }),
    // TinyPNG returns 400 ("Input is empty") only after Basic auth succeeds; 401 means bad/missing key.
    isAccepted: (status, hasKey) => hasKey && (status === 400 || (status >= 200 && status < 400)),
  },
  ocrspace: {
    label: "OCR.space",
    hostSuffix: "api.ocr.space",
    buildRequest: (parsedUrl, apiKey) => ({
      url: `${parsedUrl.origin}/parse/image`,
      method: "POST",
      headers: apiKey ? { apikey: apiKey } : undefined,
    }),
    // OCR.space returns 403 for invalid apikey, and 200/400 when apikey passes gateway check.
    isAccepted: (status, hasKey) => hasKey && (status === 400 || (status >= 200 && status < 400)),
  },
  adobe: {
    label: "Adobe PDF Services",
    hostSuffix: "pdf-services.adobe.io",
    needsClientSecret: true,
    buildRequest: (parsedUrl, apiKey, clientSecret) => ({
      url: `${parsedUrl.origin}/token`,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body:
        apiKey && clientSecret
          ? new URLSearchParams({ client_id: apiKey, client_secret: clientSecret }).toString()
          : undefined,
    }),
    isAccepted: (status) => status >= 200 && status < 400,
  },
  mistral: {
    label: "Mistral La Plateforme",
    hostSuffix: "api.mistral.ai",
    buildRequest: (parsedUrl, apiKey) => {
      const basePath = parsedUrl.pathname.replace(/\/+$/, "") || "/v1"
      return {
        url: `${parsedUrl.origin}${basePath}/models`,
        method: "GET",
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
      }
    },
    // Free-tier keys are rate-limited rather than metered, so a 2xx on the model
    // list is the whole check.
    isAccepted: (status) => status >= 200 && status < 400,
  },
  deepl: {
    label: "DeepL API",
    // Free keys live on api-free.deepl.com and Pro keys on api.deepl.com; the
    // suffix matches both so moving between tiers needs no code change. The
    // leading dot keeps a look-alike host such as "notdeepl.com" out.
    hostSuffix: ".deepl.com",
    buildRequest: (parsedUrl, apiKey) => ({
      url: `${parsedUrl.origin}/v2/usage`,
      method: "GET",
      headers: apiKey ? { Authorization: `DeepL-Auth-Key ${apiKey}` } : undefined,
    }),
    isAccepted: (status) => status >= 200 && status < 400,
  },
  cloudinary: {
    label: "Cloudinary",
    hostSuffix: "api.cloudinary.com",
    needsClientSecret: true,
    buildRequest: (parsedUrl, apiKey, clientSecret) => {
      const base = parsedUrl.pathname.replace(/\/+$/, "")
      // A real cloud segment (…/v1_1/<cloud>) lets an upload call fail on the
      // missing file; without one, any valid key still answers "cloud_name
      // mismatch", which is the signal that the credential pair is genuine.
      const path = /^\/v1_\d+\/[^/]+$/.test(base)
        ? `${base}/image/upload`
        : `${base || "/v1_1"}/pool-authcheck/image/upload`
      return {
        url: `${parsedUrl.origin}${path}`,
        method: "POST",
        headers:
          apiKey && clientSecret
            ? {
                Authorization: `Basic ${Buffer.from(`${apiKey}:${clientSecret}`).toString("base64")}`,
              }
            : undefined,
      }
    },
    isAccepted: (status, hasKey, snippet) =>
      hasKey &&
      (status === 400 ||
        (status >= 200 && status < 400) ||
        (status === 401 && /cloud_name mismatch/i.test(snippet))),
    acceptNote: (status, snippet) =>
      status === 401 && /cloud_name mismatch/i.test(snippet)
        ? "Credentials verified. Add your Cloudinary cloud name to the endpoint path (https://api.cloudinary.com/v1_1/<cloud-name>) to run uploads."
        : "",
  },
  exchangerate: {
    label: "ExchangeRate-API",
    hostSuffix: ".exchangerate-api.com",
    buildRequest: (parsedUrl, apiKey) => {
      const basePath = parsedUrl.pathname.replace(/\/+$/, "") || "/v6"
      return {
        url: `${parsedUrl.origin}${basePath}/${apiKey}/latest/USD`,
        method: "GET",
      }
    },
    // A valid key answers 200 with result:"success"; a bad one 403 invalid-key.
    isAccepted: (status) => status >= 200 && status < 400,
  },
}

// Rows the operator saved as provider "custom" still point at real vendors, so a
// bare HEAD probe (which POST-only paths answer with 404) made them look broken
// even with a valid key. Declared providers keep their strict host check; only
// unknown provider names fall back to matching the host suffix.
export function resolveProviderSpec(provider: unknown, hostname: string): ProviderSpec | null {
  const host = hostname.toLowerCase()
  const declared = typeof provider === "string" ? PROVIDER_SPECS[provider] : undefined
  if (declared) return host.endsWith(declared.hostSuffix) ? declared : null
  return Object.values(PROVIDER_SPECS).find((entry) => host.endsWith(entry.hostSuffix)) ?? null
}

export default async function handler(req: any, res: any) {
  // Operator-connected providers are dispatched through this same function so the
  // Hobby plan's twelve-function ceiling is not exceeded. Imported lazily so the
  // probe path keeps its small, testable import graph.
  if (String(req.query?.action || "") === "dispatch") {
    const { handleCustomDispatch } = await import("../../server/_lib/customDispatch.ts")
    await handleCustomDispatch(req, res)
    return
  }

  res.setHeader("Access-Control-Allow-Credentials", "true")
  res.setHeader("Access-Control-Allow-Origin", "*")
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS")
  res.setHeader(
    "Access-Control-Allow-Headers",
    "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization",
  )

  const send = (status: number, payload: any) => {
    res.setHeader("Content-Type", "application/json")

    res.status?.(status)?.json?.(payload) || res.end?.(JSON.stringify(payload))
  }

  if (req.method === "OPTIONS") {
    res.status?.(200)?.end?.() || res.end?.()
    return
  }

  if (req.method !== "POST") {
    send(405, { ok: false, error: "Method not allowed" })
    return
  }

  // This route reaches out to an address the caller chooses, so it is restricted
  // to the pool editor rather than being an open URL probe for anyone.
  const admin = await requireAdmin(req).catch(() => null)

  if (!admin) {
    send(401, { ok: false, error: "An administrator session is required to test an endpoint." })
    return
  }

  try {
    let body: any = req.body

    if (!body) {
      const buffers: Buffer[] = []

      for await (const chunk of req) {
        buffers.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
      }

      body = JSON.parse(Buffer.concat(buffers).toString("utf8") || "{}")
    } else if (typeof body === "string") {
      body = JSON.parse(body || "{}")
    }

    const endpoint = body.endpoint

    if (!endpoint || endpoint.startsWith("local-browser")) {
      send(200, { ok: true, latencyMs: 1, message: "Instant (1ms). Client-side WebAssembly active." })
      return
    }

    let parsedUrl: URL

    try {
      parsedUrl = new URL(endpoint)
    } catch {
      send(400, { ok: false, error: "Invalid endpoint URL format." })
      return
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      send(400, { ok: false, error: "Only http and https protocols are permitted." })
      return
    }

    const hostname = parsedUrl.hostname.toLowerCase()

    let resolved: ResolvedAddress[]

    if (isIP(hostname) !== 0) {
      resolved = [{ address: hostname, family: isIP(hostname) }]
    } else {
      try {
        const records = await lookup(hostname, { all: true })

        resolved = records.map((record) => ({ address: record.address, family: record.family }))
      } catch {
        send(200, { ok: false, error: `Could not resolve ${hostname}: the endpoint does not exist.` })
        return
      }

      if (resolved.length === 0) {
        send(200, { ok: false, error: `No address recorded for ${hostname}.` })
        return
      }
    }

    if (resolved.some((record) => isPrivateAddress(record.address))) {
      send(403, {
        ok: false,
        error: "Prohibited: Endpoint targets a protected internal, loopback, or metadata address.",
      })
      return
    }

    // Probes dial the address validated above rather than resolving the name again,
    // so a low-TTL host cannot swap in a private target between check and connect.
    const pinned = resolved[0] ?? null

    const start = Date.now()

    let verdict: { status: number; timedOut: boolean; error: string; snippet: string }
    const spec = resolveProviderSpec(body.provider, hostname)

    let hasCredentials = false

    if (spec) {
      const submittedKey = typeof body.apiKey === "string" ? body.apiKey.trim() : ""
      const submittedSecret = typeof body.clientSecret === "string" ? body.clientSecret.trim() : ""
      let apiKey = submittedKey && !submittedKey.includes("••••") ? submittedKey : ""
      let clientSecret = submittedSecret && !submittedSecret.includes("••••") ? submittedSecret : ""

      if ((!apiKey || (spec.needsClientSecret && !clientSecret)) && typeof body.id === "string" && body.id.trim()) {
        const rows = await import("../../server/_lib/db.ts")
          .then(({ query }) =>
            query<{ api_key_secret: string | null; client_secret: string | null }>(
              `select api_key_secret, client_secret from api_keys where id = $1 limit 1`,
              [body.id.trim()],
            ),
          )
          .catch(() => [])
        if (!apiKey) apiKey = rows[0]?.api_key_secret || ""
        if (!clientSecret) clientSecret = rows[0]?.client_secret || ""
      }

      hasCredentials = spec.needsClientSecret ? !!(apiKey && clientSecret) : !!apiKey
      const reqSpec = spec.buildRequest(parsedUrl, apiKey, clientSecret)
      let specHost = ""

      try {
        specHost = new URL(reqSpec.url).hostname.toLowerCase()
      } catch {
        /* The spec always derives from parsedUrl, so this only guards a malformed build. */
      }

      verdict = await probe(
        reqSpec.url,
        reqSpec.method,
        reqSpec.headers,
        reqSpec.body,
        true,
        specHost === hostname ? pinned : null,
      )
    } else {
      verdict = await probe(parsedUrl.toString(), "HEAD", {}, undefined, false, pinned)

      if (verdict.status === 0 && !verdict.timedOut) {
        verdict = await probe(parsedUrl.toString(), "GET", {}, undefined, false, pinned)
      }
    }

    const latencyMs = Math.max(1, Date.now() - start)

    if (verdict.timedOut) {
      send(200, { ok: false, error: `Endpoint did not answer within 5 seconds (${latencyMs}ms).` })
      return
    }

    if (verdict.status === 0) {
      send(200, { ok: false, error: `No route to endpoint (${verdict.error}).` })
      return
    }

    const accepted = spec
      ? spec.isAccepted(verdict.status, hasCredentials, verdict.snippet)
      : verdict.status >= 200 && verdict.status < 400
    const failureMessage = spec
      ? hasCredentials
        ? `${spec.label} rejected the API credentials (HTTP ${verdict.status}, ${latencyMs}ms).`
        : `${spec.label} endpoint is reachable, but API credentials are required (HTTP ${verdict.status}, ${latencyMs}ms).`
      : `Reached the host, but it returned HTTP ${verdict.status} (${latencyMs}ms).`
    const acceptNote = accepted && spec?.acceptNote ? spec.acceptNote(verdict.status, verdict.snippet) : ""

    send(200, {
      ok: accepted,
      latencyMs,
      httpStatus: verdict.status,
      message: accepted
        ? acceptNote || `Connected & Ready (${latencyMs}ms)`
        : failureMessage,
    })
  } catch (err: any) {
    console.error("Cloud endpoint probe failed", err)
    send(500, { ok: false, error: "The connectivity check could not be completed. Try again." })
  }
}
