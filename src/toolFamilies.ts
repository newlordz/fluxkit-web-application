/**
 * Related tools that share one catalog card and a tab strip on the tool page.
 * Every member keeps its own URL, tier and sitemap entry; only the catalog
 * surface merges, so search results for any member still land on the family.
 */
import { converterMemberIds } from "./converterGroups"

export interface ToolFamily {
  id: string
  label: string
  description: string
  /** The first member is the card's default destination. */
  members: readonly string[]
}

export const TOOL_FAMILIES: readonly ToolFamily[] = [
  {
    id: "merge-split",
    label: "Merge & Split",
    description:
      "Combine PDFs or Word documents, or separate one PDF into independent files — from one page.",
    members: ["merge-pdf", "split-pdf", "merge-word"],
  },
  {
    id: "arrange-pdf",
    label: "Arrange PDF Pages",
    description:
      "Reorder pages, rotate them, stamp page numbers, crop a page, or flatten a form — all from one workspace.",
    members: [
      "organize-pdf",
      "rotate-pdf",
      "page-numbers-pdf",
      "crop-pdf",
      "flatten-pdf",
    ],
  },
  {
    id: "image-studio",
    label: "Image Studio",
    description:
      "Crop, resize, compress, convert, or enhance a photo — and turn one into a passport-ready ID picture — all processed on this device.",
    members: ["image-crop", "image-resize", "passport-photo", "image-convert", "image-compressor", "edit-image"],
  },
  {
    id: "qr-tools",
    label: "QR Codes & Passes",
    description:
      "Scan a code, create contact, event, visitor-pass, batch, WiFi, and payment codes — one workspace for every QR you hand out.",
    members: ["qr-scanner", "qr-vcard", "qr-event", "qr-batch", "visitor-pass", "qr-connect"],
  },
  {
    id: "compress-pipeline",
    label: "Compress & Optimize",
    description:
      "Shrink a PDF, or merge, split, and convert files straight into a smaller result — four ways to finish with a lighter file.",
    members: ["compress", "merge-compress", "split-compress", "convert-compress"],
  },
  {
    id: "document-ai",
    label: "Document AI",
    description:
      "Summarize a document, ask it questions, chat across files in a PDF Space, pull out keywords, read the sentiment, compare two texts, or turn meeting notes into action items — all from one workspace.",
    members: ["summarize", "ask", "pdf-space", "keywords", "sentiment", "compare", "meeting-actions"],
  },
  {
    id: "edit-sign",
    label: "Edit & Sign PDF",
    description:
      "Change the text in a PDF, add your signature, or stamp a watermark — one place for every final edit.",
    members: ["edit-pdf", "sign-pdf", "watermark"],
  },
  {
    id: "pdf-privacy",
    label: "PDF Privacy",
    description:
      "Black out sensitive content, mark a password lock, or clear document metadata before you share it.",
    members: ["redact-pdf", "password", "metadata-pdf"],
  },
  {
    id: "ai-writing",
    label: "AI Writing",
    description:
      "Rewrite a passage, draft an email, or smooth out your writing — three writing helpers in one workspace.",
    members: ["rewrite", "email", "humanizer"],
  },
  {
    id: "create-pdf",
    label: "Create a PDF",
    description:
      "Turn plain text or a Markdown/HTML document into a clean, downloadable PDF.",
    members: ["text-pdf", "markdown-pdf"],
  },
  {
    id: "format-converters",
    label: "Format Converters",
    description:
      "Convert between common formats, export PDFs to other file types, and handle specialist CSV, EDI, and script conversions — one home for every converter.",
    members: ["convert", "export-pdf", "edi-convert", "csv-convert", "batch-convert"],
  },
  {
    id: "study-tools",
    label: "Study & Spaces",
    description:
      "Turn class materials into study guides, flashcards, quizzes, mind maps, and recaps — or open a Student Space to work across your sources.",
    members: ["student-space", "study-guide", "flashcards", "quiz", "mind-map", "video-summary"],
  },
  {
    id: "workspace",
    label: "Workspace",
    description:
      "Find your documents, follow activity, join a video meeting, or sketch on a whiteboard — the shared work area in one place.",
    members: ["documents", "activity", "meetings", "whiteboards"],
  },
]

const FAMILY_BY_MEMBER = new Map<string, ToolFamily>()
for (const family of TOOL_FAMILIES) {
  for (const member of family.members) FAMILY_BY_MEMBER.set(member, family)
}

export function toolFamilyFor(toolId: string): ToolFamily | undefined {
  return FAMILY_BY_MEMBER.get(toolId)
}

export function familyHeadId(toolId: string): string | undefined {
  return FAMILY_BY_MEMBER.get(toolId)?.members[0]
}

/**
 * True when both tools sit on the same merged card. Those switches replace the
 * current history entry instead of pushing a new one, so the browser's Back
 * button leaves the card entirely rather than stepping through every tab.
 */
export function isSameFamilySwitch(fromId: string, toId: string): boolean {
  const from = FAMILY_BY_MEMBER.get(fromId)
  if (!from) return false
  return FAMILY_BY_MEMBER.get(toId)?.id === from.id
}

/** Members other than the head are hidden from the catalog grid only. */
export function isFamilyTail(toolId: string): boolean {
  const family = FAMILY_BY_MEMBER.get(toolId)
  return Boolean(family && family.members[0] !== toolId)
}

export function familyMemberIds(toolId: string): readonly string[] {
  return FAMILY_BY_MEMBER.get(toolId)?.members ?? []
}

export function toolCardPreviewIds(toolId: string): readonly string[] {
  const familyMembers = familyMemberIds(toolId)
  return familyMembers.length ? familyMembers : converterMemberIds(toolId)
}
