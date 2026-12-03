import { cors } from "./db.ts"
import { completeApiCall, getCustomApiRow, reserveApiCallForKey } from "./providers.ts"
import { readPaidBody, requirePaidAccess } from "./gateway.ts"
import { ProviderHttpError, resolveCustomAdapter } from "./customAdapters.ts"

// Per-key quota is enforced by the reservation below; this scope has no provider
// rows of its own, so the coarse provider check in requirePaidAccess stays inert.
const CUSTOM_GATE_SCOPE = "custom-adapter"

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

function send(res: any, status: number, payload: Record<string, unknown>) {
  res.status?.(status)?.json?.(payload) || res.end?.(JSON.stringify(payload))
}

/**
 * Dispatches an operator-connected provider call. Mounted on the cloud-apis
 * function (Vercel Hobby allows twelve) rather than its own route file.
 */
export async function handleCustomDispatch(req: any, res: any) {
  cors(req, res)
  if (req.method === "OPTIONS") {
    res.status?.(200)?.end?.() || res.end?.()
    return
  }

  if (req.method !== "POST") {
    send(res, 405, { ok: false, error: "Method not allowed" })
    return
  }

  // Every dispatched call spends a key the operator pays for, so the same
  // sign-in, verification and tool-tier gates as the built-in proxies apply.
  const actor = await requirePaidAccess(req, res, CUSTOM_GATE_SCOPE, "compress")
  if (!actor) return

  let usageId: string | null = null
  let succeeded = false

  try {
    const body = await readPaidBody(req, res)
    if (!body) return

    const operation = String(body.operation || "compress")
    if (operation !== "compress") {
      send(res, 400, {
        ok: false,
        code: "custom_action_unsupported",
        error: "That operation is not wired to connected APIs yet.",
      })
      return
    }

    const apiId = String(body.apiId || "").trim()
    if (!apiId) {
      send(res, 400, {
        ok: false,
        code: "custom_api_unknown",
        error: "Pick the connected API that should process this file.",
      })
      return
    }

    let fileBuffer: Buffer
    try {
      const fileBase64 = body.pdfBase64 || body.fileBase64
      if (typeof fileBase64 !== "string" || !BASE64.test(fileBase64)) {
        throw new Error("Invalid base64")
      }
      fileBuffer = Buffer.from(fileBase64, "base64")
      if (fileBuffer.length === 0 || fileBuffer.toString("base64") !== fileBase64) {
        throw new Error("Invalid base64")
      }
    } catch {
      send(res, 400, { ok: false, code: "invalid_file", error: "The uploaded file is not valid." })
      return
    }

    if (fileBuffer.length > MAX_UPLOAD_BYTES) {
      send(res, 413, {
        ok: false,
        code: "payload_too_large",
        error: "That document is larger than cloud processing accepts.",
      })
      return
    }

    const row = await getCustomApiRow(apiId)
    if (!row || !row.enabled) {
      send(res, 404, {
        ok: false,
        code: "custom_api_unknown",
        error: "That connected API is not enabled in the pool.",
      })
      return
    }

    // The adapter owns the upstream URL; the stored endpoint only selects it.
    const adapter = resolveCustomAdapter(row.endpoint)
    if (!adapter) {
      send(res, 400, {
        ok: false,
        code: "custom_adapter_unsupported",
        error:
          "This endpoint has no request adapter yet, so tools cannot call it. CloudConvert is the supported template.",
      })
      return
    }

    if (!row.apiKey) {
      send(res, 400, {
        ok: false,
        code: "custom_api_unconfigured",
        error: "Save this provider's API key in the pool before sending files to it.",
      })
      return
    }

    const reservation = await reserveApiCallForKey(row.id, "compress", actor.id, {})
    if (!reservation.ok) {
      const quotaExhausted = reservation.reason === "quota_exhausted"
      send(res, quotaExhausted ? 429 : 503, {
        ok: false,
        error: quotaExhausted
          ? "This provider's monthly quota is used up. The built-in engine will handle your file instead."
          : "That provider is temporarily unavailable. The built-in engine still works.",
        code: quotaExhausted ? "quota_exhausted" : "provider_unavailable",
      })
      return
    }
    usageId = reservation.usageId

    const fileName =
      String(body.fileName || "document.pdf").split(/[\\/]/).pop()?.slice(0, 120) ||
      "document.pdf"
    const level = String(body.level || "standard")
    const originalSize = fileBuffer.length

    const resultBuffer = await adapter.compressPdf({
      apiKey: row.apiKey,
      bytes: fileBuffer,
      fileName,
      level,
    })

    succeeded = true
    await completeApiCall(usageId, "success")

    const resultBase64 = resultBuffer.toString("base64")
    send(res, 200, {
      ok: true,
      success: true,
      base64: resultBase64,
      pdfBase64: resultBase64,
      compressedBase64: resultBase64,
      compressedSize: resultBuffer.length,
      originalSize,
      ratio: Math.round(((originalSize - resultBuffer.length) / originalSize) * 100),
      provider: adapter.id,
      apiId: row.id,
    })
  } catch (err: any) {
    // Out-of-credits and rate limits are forwarded as-is so the pool can mark the
    // row exhausted instead of retrying a key that has nothing left.
    const providerStatus = err instanceof ProviderHttpError ? err.status : 0
    const quota = providerStatus === 402 || providerStatus === 429
    if (!(err instanceof ProviderHttpError)) console.error("Custom provider dispatch failed", err)
    send(res, quota ? providerStatus : 502, {
      ok: false,
      code: quota ? "quota_exhausted" : "provider_error",
      error: quota
        ? "This provider is out of credits or rate-limiting requests. The built-in engine will handle your file instead."
        : "The connected provider could not finish this file. The built-in engine still works.",
    })
  } finally {
    if (usageId && !succeeded) {
      await completeApiCall(usageId, "error")
    }
  }
}
