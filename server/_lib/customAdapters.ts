/**
 * Request adapters for operator-connected APIs.
 *
 * A row in the pool is only dispatchable when its stored endpoint matches a
 * fixed host here. The stored endpoint is never fetched: the adapter owns the
 * upstream URL, so an admin-entered address cannot turn this route into an SSRF
 * proxy, and the provider key stays in the database instead of the browser.
 */

export interface CustomAdapterInput {
  apiKey: string
  bytes: Buffer
  fileName: string
  level: string
}

export interface CustomAdapter {
  id: string
  label: string
  hosts: string[]
  compressPdf(input: CustomAdapterInput): Promise<Buffer>
}

/**
 * Carries the provider's HTTP status so the dispatcher can tell "this key is out
 * of credits/rate limited" (429/402, the row should be marked exhausted) apart
 * from a one-off failure that is safe to retry.
 */
export class ProviderHttpError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = "ProviderHttpError"
    this.status = status
  }
}

const CLOUDCONVERT_API = "https://api.cloudconvert.com/v2"
// Matches the proven polling budget of the built-in proxies so a slow provider
// cannot hold the function open past what the deployment already tolerates.
const CLOUDCONVERT_DEADLINE_MS = 30_000
const CLOUDCONVERT_POLL_MS = 1_200

// CloudConvert optimize profiles: max is the smallest output, archive keeps the
// most quality, web is its balanced default.
const PROFILE_BY_LEVEL: Record<string, string> = {
  extreme: "max",
  high: "web",
  standard: "web",
  low: "archive",
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function ccFetch(
  url: string,
  init: RequestInit,
  deadline: number,
): Promise<Response> {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new Error("CloudConvert task timed out")
  return fetch(url, { ...init, signal: AbortSignal.timeout(remaining) })
}

async function readJson(res: Response): Promise<any> {
  return res.json().catch(() => ({}))
}

function providerMessage(data: any, fallback: string): string {
  return (
    data?.message ||
    data?.error ||
    data?.data?.message ||
    fallback
  )
}

async function cloudConvertCompress(input: CustomAdapterInput): Promise<Buffer> {
  if (!input.apiKey) throw new Error("This provider has no API key saved")
  const deadline = Date.now() + CLOUDCONVERT_DEADLINE_MS
  const headers = {
    Authorization: `Bearer ${input.apiKey}`,
    "Content-Type": "application/json",
  }
  const profile = PROFILE_BY_LEVEL[input.level] || "web"

  const createRes = await ccFetch(
    `${CLOUDCONVERT_API}/jobs`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        tasks: {
          "import-document": { operation: "import/upload" },
          "optimize-document": {
            operation: "optimize",
            input: "import-document",
            input_format: "pdf",
            profile,
          },
          "export-document": {
            operation: "export/url",
            input: "optimize-document",
            filename: "compressed.pdf",
          },
        },
        tag: "masterfilepro-compress",
      }),
    },
    deadline,
  )
  const created = await readJson(createRes)
  const job = created?.data
  if (!createRes.ok || !job?.id) {
    throw new ProviderHttpError(
      providerMessage(created, `CloudConvert rejected the job (HTTP ${createRes.status})`),
      createRes.status,
    )
  }

  const importTask = (job.tasks || []).find(
    (task: any) => task?.operation === "import/upload",
  )
  const form = importTask?.result?.form
  if (!form?.url || !form?.parameters) {
    throw new Error("CloudConvert did not return an upload form")
  }

  const upload = new FormData()
  for (const [name, value] of Object.entries(form.parameters)) {
    upload.append(name, String(value))
  }
  upload.append(
    "file",
    new Blob([new Uint8Array(input.bytes)], { type: "application/pdf" }),
    input.fileName,
  )

  const uploadRes = await ccFetch(
    String(form.url),
    { method: "POST", body: upload },
    deadline,
  )
  if (!uploadRes.ok) {
    throw new ProviderHttpError(
      `CloudConvert upload failed (HTTP ${uploadRes.status})`,
      uploadRes.status,
    )
  }

  let jobData: any = job
  while (jobData?.status !== "finished") {
    if (jobData?.status === "error") {
      const failed = (jobData.tasks || []).find((task: any) => task?.status === "error")
      throw new Error(
        failed?.message || providerMessage(jobData, "CloudConvert could not process this file"),
      )
    }
    if (Date.now() > deadline) throw new Error("CloudConvert task timed out")
    await sleep(CLOUDCONVERT_POLL_MS)

    const statusRes = await ccFetch(
      `${CLOUDCONVERT_API}/jobs/${job.id}?include=tasks`,
      { headers },
      deadline,
    )
    const statusBody = await readJson(statusRes)
    if (!statusRes.ok || !statusBody?.data) {
      throw new ProviderHttpError(
        providerMessage(statusBody, `CloudConvert status check failed (HTTP ${statusRes.status})`),
        statusRes.status,
      )
    }
    jobData = statusBody.data
  }

  const exportTask = (jobData.tasks || []).find(
    (task: any) => task?.operation === "export/url",
  )
  const downloadUrl = exportTask?.result?.files?.[0]?.url
  if (!downloadUrl) throw new Error("CloudConvert produced no output file")

  const downloadRes = await ccFetch(String(downloadUrl), {}, deadline)
  if (!downloadRes.ok) {
    throw new ProviderHttpError(
      `CloudConvert download failed (HTTP ${downloadRes.status})`,
      downloadRes.status,
    )
  }
  const out = Buffer.from(await downloadRes.arrayBuffer())
  if (out.length < 5 || out.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new Error("CloudConvert returned an unexpected file")
  }
  return out
}

const PDFCO_API = "https://api.pdf.co"
// Same budget as the other proxies; PDF.co asks for async mode above it and the
// job then fails over to the next engine instead of holding the function open.
const PDFCO_DEADLINE_MS = 30_000

// PDF.co's v2 compress presets; `aggressive` is the smallest output.
const PDFCO_LEVELS: Record<string, string> = {
  extreme: "aggressive",
  high: "high",
  standard: "medium",
  low: "low",
}

function pdfcoError(data: any, res: Response, fallback: string): Error {
  return new ProviderHttpError(providerMessage(data, fallback), res.status)
}

async function pdfcoCompress(input: CustomAdapterInput): Promise<Buffer> {
  if (!input.apiKey) throw new Error("This provider has no API key saved")
  const deadline = Date.now() + PDFCO_DEADLINE_MS
  const authHeaders = { "x-api-key": input.apiKey }

  // 1. Ask for a presigned upload slot. The returned `url` is what the compress
  // endpoint later fetches, so the document itself never passes through a body.
  const presignRes = await ccFetch(
    `${PDFCO_API}/v1/file/upload/get-presigned-url?contenttype=application/octet-stream&name=${encodeURIComponent(input.fileName)}`,
    { headers: authHeaders },
    deadline,
  )
  const presign = await readJson(presignRes)
  if (!presignRes.ok || presign.error === true || !presign.presignedUrl || !presign.url) {
    throw pdfcoError(presign, presignRes, "PDF.co did not provide an upload URL")
  }

  // 2. PUT the bytes to the signed S3 address. No API key here: the signature is
  // the credential and it is scoped to this one object.
  const uploadRes = await ccFetch(
    String(presign.presignedUrl),
    {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array(input.bytes),
    },
    deadline,
  )
  if (!uploadRes.ok) {
    throw new ProviderHttpError(
      `PDF.co upload failed (HTTP ${uploadRes.status})`,
      uploadRes.status,
    )
  }

  // 3. Compress synchronously. PDF.co returns the output URL in this response and
  // retries internally when the first pass is not smaller.
  const compressRes = await ccFetch(
    `${PDFCO_API}/v2/pdf/compress`,
    {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        url: String(presign.url),
        compressionLevel: PDFCO_LEVELS[input.level] || "medium",
        name: "compressed.pdf",
      }),
    },
    deadline,
  )
  const result = await readJson(compressRes)
  if (!compressRes.ok || result.error === true || !result.url) {
    throw pdfcoError(result, compressRes, "PDF.co could not compress this file")
  }

  // 4. Download the temporary output.
  const downloadRes = await ccFetch(String(result.url), {}, deadline)
  if (!downloadRes.ok) {
    throw new ProviderHttpError(
      `PDF.co download failed (HTTP ${downloadRes.status})`,
      downloadRes.status,
    )
  }
  const out = Buffer.from(await downloadRes.arrayBuffer())
  if (out.length < 5 || out.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new Error("PDF.co returned an unexpected file")
  }
  return out
}

const ADAPTERS: CustomAdapter[] = [
  {
    id: "cloudconvert",
    label: "CloudConvert",
    hosts: ["api.cloudconvert.com"],
    compressPdf: cloudConvertCompress,
  },
  {
    id: "pdfco",
    label: "PDF.co",
    hosts: ["api.pdf.co"],
    compressPdf: pdfcoCompress,
  },
]

function hostOf(endpoint: string | null | undefined): string {
  if (!endpoint) return ""
  try {
    return new URL(endpoint).hostname.toLowerCase()
  } catch {
    return ""
  }
}

export function resolveCustomAdapter(
  endpoint: string | null | undefined,
): CustomAdapter | null {
  const host = hostOf(endpoint)
  if (!host) return null
  return ADAPTERS.find((adapter) => adapter.hosts.includes(host)) ?? null
}
