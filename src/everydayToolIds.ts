export const EVERYDAY_TOOL_IDS = [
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
] as const

const EVERYDAY_IDS = new Set<string>(EVERYDAY_TOOL_IDS)

export function isEverydayTool(toolId: string): boolean {
  return EVERYDAY_IDS.has(toolId)
}
