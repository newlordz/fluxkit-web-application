export const FUNNEL_STAGES = [
  "tool_opened",
  "file_added",
  "result_ready",
  "download_started",
] as const

export type FunnelStage = (typeof FUNNEL_STAGES)[number]

export const FEEDBACK_SENTIMENTS = [
  "works-well",
  "could-be-easier",
  "found-a-problem",
] as const

export type FeedbackSentiment = (typeof FEEDBACK_SENTIMENTS)[number]

export const TOOL_IDS = [
  "merge-pdf",
  "merge-word",
  "split-pdf",
  "compress",
  "pdf-to-word",
  "pdf-to-ppt",
  "pdf-to-excel",
  "image-to-excel",
  "image-crop",
  "image-resize",
  "passport-photo",
  "word-to-pdf",
  "ppt-to-pdf",
  "excel-to-pdf",
  "edit-pdf",
  "pdf-to-jpg",
  "jpg-to-pdf",
  "sign-pdf",
  "watermark",
  "rotate-pdf",
  "organize-pdf",
  "page-numbers-pdf",
  "redact-pdf",
  "metadata-pdf",
  "crop-pdf",
  "flatten-pdf",
  "markdown-pdf",
  "text-pdf",
  "transfer",
  "qr",
  "qr-scanner",
  "qr-vcard",
  "qr-batch",
  "qr-event",
  "audio-editor",
  "audio-text",
  "video-to-audio",
  "audio-to-video",
  "ocr",
  "password",
  "zip",
  "convert",
  "edi-convert",
  "csv-convert",
  "batch-convert",
  "convert-compress",
  "merge-compress",
  "split-compress",
  "summarize",
  "rewrite",
  "translate",
  "ask",
  "keywords",
  "sentiment",
  "compare",
  "email",
  "humanizer",
  "documents",
  "activity",
  "meetings",
  "whiteboards",
  "visitor-pass",
  "image-convert",
  "scan-to-pdf",
  "image-compressor",
  "resume-checker",
  "invoice-generator",
  "pdf-to-markdown",
  "meeting-actions",
  "qr-connect",
  "unit-converter",
  "date-calculator",
  "text-cleanup",
  "file-hash",
  "grammar-check",
  "tone-checker",
  "subject-lines",
  "blog-outline",
  "edit-image",
  "export-pdf",
  "pdf-space",
  "student-space",
  "study-guide",
  "flashcards",
  "quiz",
  "mind-map",
  "video-summary",
  "bulk-letters",
] as const

export type ToolId = (typeof TOOL_IDS)[number]

export interface FunnelPayload {
  visitId: string
  toolId: ToolId
  stage: FunnelStage
  sequence: number
}

export interface FeedbackPayload {
  visitId: string
  toolId: ToolId | null
  sentiment: FeedbackSentiment
  comment?: string
}

const toolIds = new Set<string>(TOOL_IDS)
const stages = new Set<string>(FUNNEL_STAGES)
const sentiments = new Set<string>(FEEDBACK_SENTIMENTS)
const visitIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isToolId(value: unknown): value is ToolId {
  return typeof value === "string" && toolIds.has(value)
}

export function isFunnelStage(value: unknown): value is FunnelStage {
  return typeof value === "string" && stages.has(value)
}

export function isFeedbackSentiment(value: unknown): value is FeedbackSentiment {
  return typeof value === "string" && sentiments.has(value)
}

export function isVisitId(value: unknown): value is string {
  return typeof value === "string" && visitIdPattern.test(value)
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value).sort()
  const expected = [...keys].sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

export function parseFunnelPayload(value: unknown): FunnelPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (!hasExactKeys(body, ["visitId", "toolId", "stage", "sequence"])) return null
  if (!isVisitId(body.visitId) || !isToolId(body.toolId) || !isFunnelStage(body.stage)) return null
  if (!Number.isInteger(body.sequence) || (body.sequence as number) < 1 || (body.sequence as number) > 1000) return null
  return {
    visitId: body.visitId,
    toolId: body.toolId,
    stage: body.stage,
    sequence: body.sequence as number,
  }
}

export function parseFeedbackPayload(value: unknown): FeedbackPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  const keys = Object.keys(body)
  const allowed = new Set(["visitId", "toolId", "sentiment", "comment"])
  if (keys.some((k) => !allowed.has(k))) return null
  if (!("visitId" in body) || !("toolId" in body) || !("sentiment" in body)) return null
  if (!isVisitId(body.visitId) || !isFeedbackSentiment(body.sentiment)) return null
  if (body.toolId !== null && !isToolId(body.toolId)) return null
  let comment: string | undefined
  if (body.comment !== undefined) {
    if (typeof body.comment !== "string") return null
    const trimmed = body.comment.trim().slice(0, 500)
    if (trimmed) comment = trimmed
  }
  return {
    visitId: body.visitId,
    toolId: body.toolId as ToolId | null,
    sentiment: body.sentiment,
    ...(comment ? { comment } : {}),
  }
}
