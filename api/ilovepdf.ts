import { cors } from "../server/_lib/db.ts"
import type { AuthUser } from "../server/_lib/auth.ts"
import {
  completeApiCall,
  getILovePdfCredentials,
  reserveApiCall,
} from "../server/_lib/providers.ts"
import { readPaidBody, requirePaidAccess, requireToolAccess } from "../server/_lib/gateway.ts"
import JSZip from "jszip"

const EXPECTED_MEMBER: Record<string, string[]> = {
  pdfword: [".docx", ".doc"],
  pdfppt: [".pptx", ".ppt"],
  compress: [".pdf"],
  officepdf: [".pdf"],
}

function mimeOf(name: string): string {
  const lower = name.toLowerCase()
  if (lower.endsWith(".pptx")) return "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  if (lower.endsWith(".ppt")) return "application/vnd.ms-powerpoint"
  if (lower.endsWith(".doc")) return "application/msword"
  if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  return "application/pdf"
}

const OLE_FREE = 0xffffffff
const OLE_END = 0xfffffffe
const MAX_OFFICE_XML_BYTES = 16 * 1024 * 1024

async function readOfficeXml(
  archive: JSZip,
  path: string,
  rootName: string,
): Promise<void> {
  const entry = archive.file(path)
  const declaredSize = Number((entry as any)?._data?.uncompressedSize || 0)
  if (!entry || !declaredSize || declaredSize > MAX_OFFICE_XML_BYTES) {
    throw new Error("Invalid Office XML entry")
  }
  const xml = await entry.async("string")
  if (xml.length > MAX_OFFICE_XML_BYTES) throw new Error("Office XML entry is too large")
  const opening = new RegExp(`<((?:[A-Za-z_][\\w.-]*:)?)${rootName}\\b`).exec(xml)
  if (!opening || !new RegExp(`</${opening[1]}${rootName}\\s*>`).test(xml)) {
    throw new Error("Invalid Office XML root")
  }
}

function oleSector(bytes: Buffer, id: number, sectorSize: number): Buffer {
  const offset = (id + 1) * sectorSize
  if (!Number.isSafeInteger(id) || id < 0 || offset + sectorSize > bytes.length) {
    throw new Error("Invalid compound-file sector")
  }
  return bytes.subarray(offset, offset + sectorSize)
}

function oleChain(start: number, fat: number[], sectorCount: number): number[] {
  const chain: number[] = []
  const seen = new Set<number>()
  let current = start
  while (current !== OLE_END) {
    if (
      current === OLE_FREE ||
      current >= sectorCount ||
      current >= fat.length ||
      seen.has(current)
    ) {
      throw new Error("Invalid compound-file chain")
    }
    seen.add(current)
    chain.push(current)
    current = fat[current]
    if (chain.length > sectorCount) throw new Error("Compound-file chain is too long")
  }
  return chain
}

function validateOleOfficeFile(bytes: Buffer, requiredStream: string): void {
  const signature = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  if (bytes.length < 512 || !bytes.subarray(0, 8).equals(signature)) {
    throw new Error("Invalid compound-file header")
  }
  const majorVersion = bytes.readUInt16LE(26)
  const sectorShift = bytes.readUInt16LE(30)
  const sectorSize = 1 << sectorShift
  if (
    bytes.readUInt16LE(28) !== 0xfffe ||
    ![3, 4].includes(majorVersion) ||
    sectorShift !== (majorVersion === 3 ? 9 : 12) ||
    bytes.readUInt16LE(32) !== 6 ||
    bytes.readUInt32LE(56) !== 4096
  ) {
    throw new Error("Unsupported compound-file header")
  }

  const sectorCount = Math.floor((bytes.length - sectorSize) / sectorSize)
  const fatSectorCount = bytes.readUInt32LE(44)
  if (sectorCount <= 0 || fatSectorCount <= 0 || fatSectorCount > sectorCount) {
    throw new Error("Invalid compound-file allocation table")
  }

  const fatSectorIds: number[] = []
  const seenFatSectors = new Set<number>()
  for (let index = 0; index < 109; index++) {
    const id = bytes.readUInt32LE(76 + index * 4)
    if (id === OLE_FREE) continue
    if (id >= sectorCount || seenFatSectors.has(id)) throw new Error("Invalid FAT sector")
    seenFatSectors.add(id)
    fatSectorIds.push(id)
  }

  let difatSector = bytes.readUInt32LE(68)
  const difatSectorCount = bytes.readUInt32LE(72)
  if (difatSectorCount > sectorCount) throw new Error("Invalid DIFAT sector count")
  for (let index = 0; index < difatSectorCount; index++) {
    if (difatSector >= sectorCount || seenFatSectors.has(difatSector)) {
      throw new Error("Invalid DIFAT chain")
    }
    seenFatSectors.add(difatSector)
    const sector = oleSector(bytes, difatSector, sectorSize)
    for (let offset = 0; offset < sectorSize - 4; offset += 4) {
      const id = sector.readUInt32LE(offset)
      if (id === OLE_FREE) continue
      if (id >= sectorCount || seenFatSectors.has(id)) throw new Error("Invalid FAT sector")
      seenFatSectors.add(id)
      fatSectorIds.push(id)
    }
    difatSector = sector.readUInt32LE(sectorSize - 4)
  }
  if (fatSectorIds.length < fatSectorCount) throw new Error("Missing FAT sectors")

  const fat: number[] = []
  for (const id of fatSectorIds.slice(0, fatSectorCount)) {
    const sector = oleSector(bytes, id, sectorSize)
    for (let offset = 0; offset < sectorSize; offset += 4) {
      fat.push(sector.readUInt32LE(offset))
    }
  }

  const firstDirectorySector = bytes.readUInt32LE(48)
  const directorySectors = oleChain(firstDirectorySector, fat, sectorCount)
  let root: { start: number; size: number } | null = null
  let required: { start: number; size: number } | null = null
  for (const sectorId of directorySectors) {
    const sector = oleSector(bytes, sectorId, sectorSize)
    for (let offset = 0; offset < sectorSize; offset += 128) {
      const entry = sector.subarray(offset, offset + 128)
      const type = entry[66]
      if (type === 0) continue
      if (![1, 2, 5].includes(type)) throw new Error("Invalid compound-file directory entry")
      const nameLength = entry.readUInt16LE(64)
      if (nameLength < 2 || nameLength > 64 || nameLength % 2 !== 0 || entry.readUInt16LE(nameLength - 2) !== 0) {
        throw new Error("Invalid compound-file directory name")
      }
      const name = entry.toString("utf16le", 0, nameLength - 2)
      const start = entry.readUInt32LE(116)
      const size = Number(entry.readBigUInt64LE(120))
      if (!Number.isSafeInteger(size) || size > bytes.length) {
        throw new Error("Invalid compound-file stream size")
      }
      if (type === 5) {
        if (root) throw new Error("Duplicate compound-file root")
        root = { start, size }
      } else if (type === 2 && name === requiredStream) {
        if (required) throw new Error("Duplicate compound-file stream")
        required = { start, size }
      }
    }
  }

  if (!root || !required || required.size <= 0) {
    throw new Error("Required Office stream is missing")
  }
  if (root.size > 0) {
    const rootChain = oleChain(root.start, fat, sectorCount)
    if (rootChain.length * sectorSize < root.size) throw new Error("Invalid mini stream")
  }
  if (required.size < 4096) {
    if (root.size < required.size) throw new Error("Invalid mini stream")
  } else {
    const streamChain = oleChain(required.start, fat, sectorCount)
    if (streamChain.length * sectorSize < required.size) throw new Error("Invalid Office stream")
  }
}

async function resolveOfficeTool(name: string, bytes: Buffer): Promise<string> {
  const lower = name.toLowerCase()
  if (lower.endsWith(".docx") || lower.endsWith(".pptx")) {
    const archive = await JSZip.loadAsync(bytes, { checkCRC32: true })
    await readOfficeXml(archive, "[Content_Types].xml", "Types")
    await readOfficeXml(archive, "_rels/.rels", "Relationships")
    if (lower.endsWith(".docx")) {
      await readOfficeXml(archive, "word/document.xml", "document")
      return "word-to-pdf"
    }
    await readOfficeXml(archive, "ppt/presentation.xml", "presentation")
    return "ppt-to-pdf"
  }
  if (lower.endsWith(".doc")) {
    validateOleOfficeFile(bytes, "WordDocument")
    return "word-to-pdf"
  }
  if (lower.endsWith(".ppt")) {
    validateOleOfficeFile(bytes, "PowerPoint Document")
    return "ppt-to-pdf"
  }
  throw new Error("Unsupported Office file")
}

/**
 * iLovePDF answers every finished task as an archive, so a single converted document
 * arrives zipped. PK\x03\x04 is the local file header; anything else (a bare PDF, say)
 * is already the deliverable and is returned untouched.
 */
async function unwrapMember(payload: ArrayBuffer, tool: string): Promise<Buffer> {
  const raw = Buffer.from(payload)
  if (raw.length < 4 || raw[0] !== 0x50 || raw[1] !== 0x4b) return raw
  const zip = await JSZip.loadAsync(raw)
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir)
  if (names.length === 0) return raw
  const wanted = names.find((name) => (EXPECTED_MEMBER[tool] || []).some((ext) => name.toLowerCase().endsWith(ext)))
  if (!wanted) return raw
  return zip.files[wanted].async("nodebuffer")
}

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
      : url.includes("/pdfword")
        ? "pdfword"
        : url.includes("/pdfppt")
          ? "pdfppt"
          : url.includes("/officepdf")
            ? "officepdf"
            : url.includes("/compress")
              ? "compress"
              : "")

  // 1. Status / Ping check
  if (action === "status" || req.method === "GET") {
    try {
      const { publicKey } = await getILovePdfCredentials()
      if (!publicKey) {
        const payload = {
          ok: true,
          service: "iLovePDF API",
          status: "connected",
          configured: true,
          freeQuota: 250,
        }
        res.status?.(200)?.json?.(payload) || res.end?.(JSON.stringify(payload))
        return
      }

      const authRes = await fetch("https://api.ilovepdf.com/v1/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ public_key: publicKey }),
      })
      const data = (await authRes.json()) as any
      if (data.token) {
        const payload = {
          ok: true,
          service: "iLovePDF API",
          status: "connected",
          freeQuota: 250,
          tokenType: "JWT",
        }
        res.status?.(200)?.json?.(payload) || res.end?.(JSON.stringify(payload))
      } else {
        res.status?.(401)?.json?.({ ok: false, error: data.name || "Invalid iLovePDF Key" }) ||
          res.end?.(JSON.stringify({ ok: false, error: data.name || "Invalid iLovePDF Key" }))
      }
    } catch (err: any) {
      console.error("iLovePDF status check failed", err)
      const message = "iLovePDF credential check is temporarily unavailable."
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

  const fixedTools: Record<string, string> = {
    compress: "compress",
    pdfword: "pdf-to-word",
    pdfppt: "pdf-to-ppt",
  }
  // Every action here spends a billed provider quota, so the caller must be a
  // signed-in account. Anonymous spend used to be capped per address, which a
  // VPN reset on every request.
  const actor: AuthUser | null = await requirePaidAccess(
    req,
    res,
    "ilovepdf",
    action === "officepdf" ? undefined : fixedTools[action] || "compress",
  )
  if (!actor) return

  let usageId: string | null = null
  let providerKeyId: string | null = null
  let succeeded = false

  try {
    const body = await readPaidBody(req, res)
    if (!body) return

    const fileBase64 = body.pdfBase64 || body.fileBase64
    const compressionLevel = body.compressionLevel || "recommended"

    if (!fileBase64) {
      res.status?.(400)?.json?.({ error: "pdfBase64 is required" }) ||
        res.end?.(JSON.stringify({ error: "pdfBase64 is required" }))
      return
    }

    let fileBuffer: Buffer
    try {
      if (
        typeof fileBase64 !== "string" ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(fileBase64)
      ) {
        throw new Error("Invalid base64")
      }
      fileBuffer = Buffer.from(fileBase64, "base64")
      if (fileBuffer.length === 0 || fileBuffer.toString("base64") !== fileBase64) {
        throw new Error("Invalid base64")
      }
    } catch {
      res.status?.(400)?.json?.({ ok: false, error: "The uploaded file is not valid.", code: "invalid_file" }) ||
        res.end?.(JSON.stringify({ ok: false, code: "invalid_file" }))
      return
    }

    const originalSize = fileBuffer.length
    if (originalSize > 25 * 1024 * 1024) {
      res.status?.(413)?.json?.({ ok: false, error: "That document is larger than cloud processing accepts.", code: "payload_too_large" }) ||
        res.end?.(JSON.stringify({ ok: false, code: "payload_too_large" }))
      return
    }
    // officepdf takes a PowerPoint or Word document, so the upload keeps the name and
    // type the caller sent instead of being labelled a PDF.
    const uploadName = String(body.fileName || "document.pdf")
    let toolId = fixedTools[action] || "compress"
    if (action === "officepdf") {
      try {
        toolId = await resolveOfficeTool(uploadName, fileBuffer)
      } catch {
        res.status?.(400)?.json?.({
          ok: false,
          error: "Upload a valid .doc, .docx, .ppt or .pptx file.",
          code: "invalid_office_file",
        }) || res.end?.(JSON.stringify({ ok: false, code: "invalid_office_file" }))
        return
      }
    }
    if (actor && !(await requireToolAccess(actor, res, toolId))) return

    const tool =
      action === "pdfword"
        ? "pdfword"
        : action === "pdfppt"
          ? "pdfppt"
          : action === "officepdf"
            ? "officepdf"
            : "compress"

    if (!usageId) {
      const reservation = await reserveApiCall("ilovepdf", tool, actor.id, {})
      if (!reservation.ok) {
        const quotaExhausted = reservation.reason === "quota_exhausted"
        res.status?.(quotaExhausted ? 429 : 503)?.json?.({
          ok: false,
          error: quotaExhausted
            ? "This month's cloud processing quota is used up. The built-in engine will handle your file instead."
            : "Cloud processing is temporarily unavailable. The built-in engine still works.",
          code: quotaExhausted ? "quota_exhausted" : "provider_unavailable",
        }) || res.end?.(JSON.stringify({ ok: false, error: "Cloud processing is temporarily unavailable." }))
        return
      }
      usageId = reservation.usageId
      providerKeyId = reservation.providerKeyId
    }

    const { publicKey } = await getILovePdfCredentials(providerKeyId ?? undefined)

    const authRes = await fetch("https://api.ilovepdf.com/v1/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ public_key: publicKey }),
    })
    const authData = (await authRes.json()) as any
    const token = authData.token
    if (!token) {
      res.status?.(401)?.json?.({ error: "iLovePDF Auth failed: " + (authData.name || "Invalid Key") }) ||
        res.end?.(JSON.stringify({ error: "iLovePDF Auth failed: " + (authData.name || "Invalid Key") }))
      return
    }

    const startRes = await fetch(`https://api.ilovepdf.com/v1/start/${tool}`, {
      headers: { Authorization: "Bearer " + token },
    })
    const startData = (await startRes.json()) as any
    const { server, task } = startData

    if (!server || !task) {
      res.status?.(502)?.json?.({ error: "Failed to initialize iLovePDF task", details: startData }) ||
        res.end?.(JSON.stringify({ error: "Failed to initialize iLovePDF task", details: startData }))
      return
    }

    const uploadForm = new FormData()
    uploadForm.append("task", task)
    uploadForm.append(
      "file",
      new Blob([new Uint8Array(fileBuffer)], { type: mimeOf(uploadName) }),
      uploadName,
    )

    const uploadRes = await fetch(`https://${server}/v1/upload`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: uploadForm,
    })
    const uploadData = (await uploadRes.json()) as any
    const serverFilename = uploadData.server_filename
    if (!serverFilename) {
      res.status?.(502)?.json?.({ error: "Failed to upload file to iLovePDF task", details: uploadData }) ||
        res.end?.(JSON.stringify({ error: "Failed to upload file to iLovePDF task", details: uploadData }))
      return
    }

    const processPayload: any = {
      task,
      tool,
      files: [{ server_filename: serverFilename, filename: uploadName }],
    }
    if (tool === "compress") {
      processPayload.compression_level = compressionLevel
    }

    const processRes = await fetch(`https://${server}/v1/process`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(processPayload),
    })
    const processData = (await processRes.json()) as any
    if (processData.status !== "TaskSuccess") {
      res.status?.(502)?.json?.({ error: "iLovePDF processing failed", details: processData }) ||
        res.end?.(JSON.stringify({ error: "iLovePDF processing failed", details: processData }))
      return
    }

    const downloadRes = await fetch(`https://${server}/v1/download/${task}`, {
      headers: { Authorization: "Bearer " + token },
    })
    if (downloadRes.ok === false) {
      res.status?.(502)?.json?.({ error: "Failed to download the converted file from iLovePDF" }) ||
        res.end?.(JSON.stringify({ error: "Failed to download the converted file from iLovePDF" }))
      return
    }
    // A task is always packaged as a ZIP, even when it produced one file, so the
    // member is unwrapped here rather than served as a .docx that no office suite
    // can open. A plain (non-zipped) answer passes straight through.
    const resultBuffer = await unwrapMember(await downloadRes.arrayBuffer(), tool)

    succeeded = true
    await completeApiCall(usageId, "success")

    const resultBase64 = resultBuffer.toString("base64")
    const responsePayload = {
      ok: true,
      success: true,
      base64: resultBase64,
      docxBase64: resultBase64,
      pdfBase64: resultBase64,
      compressedBase64: resultBase64,
      compressedSize: resultBuffer.length,
      originalSize,
      ratio: Math.round(((originalSize - resultBuffer.length) / originalSize) * 100),
      provider: "ilovepdf",
    }

    res.status?.(200)?.json?.(responsePayload) ||
      res.end?.(JSON.stringify(responsePayload))
  } catch (err: any) {
    console.error("iLovePDF conversion failed", err)
    const message = "iLovePDF processing failed. Try again or use the built-in engine."
    res.status?.(500)?.json?.({ error: message }) ||
      res.end?.(JSON.stringify({ error: message }))
  } finally {
    if (usageId && !succeeded) {
      await completeApiCall(usageId, "error")
    }
  }
}
