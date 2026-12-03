import { cors } from "../server/_lib/db.ts"
import {
  completeApiCall,
  getProviderSecretByKeyId,
  reserveApiCall,
} from "../server/_lib/providers.ts"
import { readPaidBody, requirePaidAccess } from "../server/_lib/gateway.ts"

export default async function handler(req: any, res: any) {
  cors(req, res)
  if (req.method === "OPTIONS") {
    res.status?.(200)?.end?.() || res.end?.()
    return
  }

  const url = req.url || ""
  const action =
    req.query?.action ||
    (url.includes("/status") ? "status" : url.includes("/parse") ? "parse" : "")

  // 1. Status / Ping check
  if (action === "status" || req.method === "GET") {
    const payload = {
      ok: true,
      service: "OCR.space Free OCR API",
      status: "connected",
      configured: true,
      freeQuota: 25000,
    }
    res.status?.(200)?.json?.(payload) || res.end?.(JSON.stringify(payload))
    return
  }

  // 2. Parse Image / Document
  if (req.method !== "POST") {
    res.status?.(405)?.json?.({ error: "Method not allowed" }) ||
      res.end?.(JSON.stringify({ error: "Method not allowed" }))
    return
  }

  const actor = await requirePaidAccess(req, res, "ocrspace", "ocr")
  if (!actor) return

  let usageId: string | null = null
  let succeeded = false
  try {
    const body = await readPaidBody(req, res)
    if (!body) return

    const base64Image = body.base64Image
    const language = body.language || "eng"

    if (!base64Image) {
      res.status?.(400)?.json?.({ error: "base64Image is required" }) ||
        res.end?.(JSON.stringify({ error: "base64Image is required" }))
      return
    }

    const reservation = await reserveApiCall("ocrspace", "ocr", actor.id, {})
    if (!reservation.ok) {
      const quotaExhausted = reservation.reason === "quota_exhausted"
      res.status?.(quotaExhausted ? 429 : 503)?.json?.({
        error: quotaExhausted
          ? "This month's cloud processing quota is used up."
          : "Cloud processing is temporarily unavailable.",
        code: quotaExhausted ? "quota_exhausted" : "provider_unavailable",
      }) || res.end?.(JSON.stringify({ error: "Cloud processing is temporarily unavailable." }))
      return
    }
    usageId = reservation.usageId
    const apiKey = await getProviderSecretByKeyId(
      "ocrspace",
      "apiKey",
      reservation.providerKeyId,
      ["OCRSPACE_API_KEY"],
    )

    const formData = new FormData()
    formData.append("apikey", apiKey)
    formData.append("base64Image", base64Image)
    formData.append("language", language)
    formData.append("isOverlayRequired", "false")
    formData.append("scale", "true")
    formData.append("detectOrientation", "true")

    const ocrRes = await fetch("https://api.ocr.space/parse/image", {
      method: "POST",
      body: formData,
    })
    const ocrData = (await ocrRes.json()) as any

    if (ocrData.IsErroredOnProcessing) {
      res.status?.(400)?.json?.({ error: ocrData.ErrorMessage || "OCR processing failed" }) ||
        res.end?.(JSON.stringify({ error: ocrData.ErrorMessage || "OCR processing failed" }))
      return
    }

    const parsedText =
      ocrData.ParsedResults?.map((r: any) => r.ParsedText).join("\n") || ""

    succeeded = true
    await completeApiCall(usageId, "success")

    const payload = {
      ok: true,
      success: true,
      text: parsedText,
      exitCode: ocrData.OCRExitCode,
      processingTimeMs: ocrData.ProcessingTimeInMilliseconds,
      provider: "ocr-space",
    }

    res.status?.(200)?.json?.(payload) || res.end?.(JSON.stringify(payload))
  } catch (err: any) {
    console.error("OCR.space request failed", err)
    const message = "OCR processing is temporarily unavailable. Please try again."
    res.status?.(500)?.json?.({ error: message }) ||
      res.end?.(JSON.stringify({ error: message }))
  } finally {
    if (usageId && !succeeded) await completeApiCall(usageId, "error")
  }
}
