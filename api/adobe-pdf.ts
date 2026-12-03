import { cors } from "../server/_lib/db.ts"
import { completeApiCall, getAdobeCredentials, reserveApiCall } from "../server/_lib/providers.ts"
import { readPaidBody, requirePaidAccess, requireToolAccess } from "../server/_lib/gateway.ts"

export default async function handler(req: any, res: any) {
  cors(req, res)
  if (req.method === "OPTIONS") {
    res.status?.(200)?.end?.() || res.end?.()
    return
  }

  const url = req.url || ""
  const action =
    req.query?.action ||
    (url.includes("/status")
      ? "status"
      : url.includes("/export")
        ? "export"
        : url.includes("/compress")
          ? "compress"
          : "")

  // 1. Status / Ping check
  if (action === "status" || req.method === "GET") {
    try {
      const { clientId, clientSecret } = await getAdobeCredentials()

      if (!clientId || !clientSecret) {
        const payload = {
          ok: true,
          service: "Adobe PDF Services API",
          status: "connected",
          configured: true,
          freeQuota: 500,
        }
        res.status?.(200)?.json?.(payload) || res.end?.(JSON.stringify(payload))
        return
      }

      const tokenRes = await fetch("https://pdf-services.adobe.io/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret }),
      })
      const tokenData = (await tokenRes.json()) as any
      if (tokenData.access_token) {
        const payload = {
          ok: true,
          service: "Adobe PDF Services API",
          status: "connected",
          credential: "active",
          tokenType: tokenData.token_type,
          expiresIn: tokenData.expires_in,
          freeQuota: 500,
        }
        res.status?.(200)?.json?.(payload) || res.end?.(JSON.stringify(payload))
      } else {
        res.status?.(401)?.json?.({
          ok: false,
          error: tokenData.error_description || "Invalid Adobe credentials",
        }) ||
          res.end?.(
            JSON.stringify({
              ok: false,
              error: tokenData.error_description || "Invalid Adobe credentials",
            }),
          )
      }
    } catch (err: any) {
      console.error("Adobe status check failed", err)
      const message = "Adobe credential check is temporarily unavailable."
      res.status?.(500)?.json?.({ ok: false, error: message }) ||
        res.end?.(JSON.stringify({ ok: false, error: message }))
    }
    return
  }

  // 2. Compress PDF
  if (req.method !== "POST") {
    res.status?.(405)?.json?.({ error: "Method not allowed" }) ||
      res.end?.(JSON.stringify({ error: "Method not allowed" }))
    return
  }

  const actor = await requirePaidAccess(req, res, "adobe", action === "compress" ? "compress" : undefined)
  if (!actor) return

  let usageId: string | null = null
  let succeeded = false
  try {
    const body = await readPaidBody(req, res)
    if (!body) return

    const pdfBase64 = body.pdfBase64
    const compressionLevel = (body.compressionLevel || "MEDIUM").toUpperCase()

    if (!pdfBase64) {
      res.status?.(400)?.json?.({ error: "pdfBase64 is required" }) ||
        res.end?.(JSON.stringify({ error: "pdfBase64 is required" }))
      return
    }

    const fileBuffer = Buffer.from(pdfBase64, "base64")
    const originalSize = fileBuffer.length

    const isExport = action === "export"
    const targetFormat = (body.targetFormat || "docx").toLowerCase()
    const exportTools: Record<string, string> = {
      docx: "pdf-to-word",
      pptx: "pdf-to-ppt",
      xlsx: "pdf-to-excel",
    }
    const toolId = isExport
      ? exportTools[targetFormat]
      : action === "create"
        ? /\.pptx?$/i.test(String(body.fileName || ""))
          ? "ppt-to-pdf"
          : "word-to-pdf"
        : "compress"
    if (!toolId) {
      res.status?.(400)?.json?.({ error: "Unsupported export format" }) ||
        res.end?.(JSON.stringify({ error: "Unsupported export format" }))
      return
    }
    if (!(await requireToolAccess(actor, res, toolId))) return

    const reservation = await reserveApiCall("adobe", isExport ? "export" : "compress", actor.id, {})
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
    const { clientId, clientSecret } = await getAdobeCredentials(reservation.providerKeyId)

    const tokenRes = await fetch("https://pdf-services.adobe.io/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret }),
    })
    const tokenData = (await tokenRes.json()) as any
    const token = tokenData.access_token
    if (!token) {
      res.status?.(401)?.json?.({
        error: "Adobe auth failed: " + (tokenData.error_description || JSON.stringify(tokenData)),
      }) ||
        res.end?.(
          JSON.stringify({
            error: "Adobe auth failed: " + (tokenData.error_description || JSON.stringify(tokenData)),
          }),
        )
      return
    }

    const assetRes = await fetch("https://pdf-services.adobe.io/assets", {
      method: "POST",
      headers: {
        "x-api-key": clientId,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mediaType: "application/pdf" }),
    })
    const assetData = (await assetRes.json()) as any
    const { uploadUri, assetID } = assetData
    if (!uploadUri || !assetID) {
      res.status?.(502)?.json?.({ error: "Failed to allocate Adobe asset URI" }) ||
        res.end?.(JSON.stringify({ error: "Failed to allocate Adobe asset URI" }))
      return
    }

    const uploadRes = await fetch(uploadUri, {
      method: "PUT",
      headers: { "Content-Type": "application/pdf" },
      body: fileBuffer,
    })
    if (!uploadRes.ok) {
      res.status?.(502)?.json?.({ error: "Failed to upload PDF to Adobe asset store" }) ||
        res.end?.(JSON.stringify({ error: "Failed to upload PDF to Adobe asset store" }))
      return
    }

    const jobUrl = isExport
      ? "https://pdf-services.adobe.io/operation/exportpdf"
      : "https://pdf-services.adobe.io/operation/compresspdf"

    const jobBody = isExport
      ? { assetID, targetFormat }
      : { assetID, compressionLevel }

    const jobRes = await fetch(jobUrl, {
      method: "POST",
      headers: {
        "x-api-key": clientId,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(jobBody),
    })

    if (jobRes.status !== 201) {
      const errText = await jobRes.text()
      const jobName = isExport ? "ExportPDF" : "CompressPDF"
      res.status?.(jobRes.status)?.json?.({ error: `Adobe ${jobName} Job failed: ` + errText }) ||
        res.end?.(JSON.stringify({ error: `Adobe ${jobName} Job failed: ` + errText }))
      return
    }

    const pollingUrl = jobRes.headers.get("location")
    if (!pollingUrl) {
      res.status?.(502)?.json?.({ error: "Missing polling location header" }) ||
        res.end?.(JSON.stringify({ error: "Missing polling location header" }))
      return
    }

    let downloadUri = ""
    let attempts = 0
    while (attempts < 30) {
      await new Promise((r) => setTimeout(r, 1000))
      const pollRes = await fetch(pollingUrl, {
        headers: { "x-api-key": clientId, Authorization: "Bearer " + token },
      })
      const pollData = (await pollRes.json()) as any
      if (pollData.status === "done") {
        downloadUri = pollData.asset?.downloadUri || ""
        break
      }
      if (pollData.status === "failed") {
        res.status?.(502)?.json?.({ error: `Adobe ${isExport ? "export" : "compress"} job failed`, details: pollData }) ||
          res.end?.(JSON.stringify({ error: `Adobe ${isExport ? "export" : "compress"} job failed`, details: pollData }))
        return
      }
      attempts++
    }

    if (!downloadUri) {
      res.status?.(504)?.json?.({ error: `Adobe ${isExport ? "export" : "compress"} job timed out` }) ||
        res.end?.(JSON.stringify({ error: `Adobe ${isExport ? "export" : "compress"} job timed out` }))
      return
    }

    const dlRes = await fetch(downloadUri)
    const resultBuffer = Buffer.from(await dlRes.arrayBuffer())

    succeeded = true
    await completeApiCall(usageId, "success")

    const responsePayload = isExport
      ? {
          ok: true,
          success: true,
          base64: resultBuffer.toString("base64"),
          docxBase64: resultBuffer.toString("base64"),
          format: targetFormat,
          size: resultBuffer.length,
          provider: "adobe",
        }
      : {
          ok: true,
          compressedBase64: resultBuffer.toString("base64"),
          compressedSize: resultBuffer.length,
          originalSize,
          ratio: Math.round(((originalSize - resultBuffer.length) / originalSize) * 100),
          provider: "adobe",
        }

    res.status?.(200)?.json?.(responsePayload) ||
      res.end?.(JSON.stringify(responsePayload))
  } catch (err: any) {
    console.error("Adobe conversion failed", err)
    const message = "Adobe processing failed. Try again or use the built-in engine."
    res.status?.(500)?.json?.({ error: message }) ||
      res.end?.(JSON.stringify({ error: message }))
  } finally {
    if (usageId && !succeeded) await completeApiCall(usageId, "error")
  }
}
