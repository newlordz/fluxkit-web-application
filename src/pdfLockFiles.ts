export type PdfLockMode = "lock" | "unlock"

export const PDF_LOCK_MAX_BYTES = 25 * 1024 * 1024

export interface PdfLockSelection {
  accepted: File[]
  errors: string[]
}

const isPdf = (file: File) =>
  file.name.toLowerCase().endsWith(".pdf") && (!file.type || file.type === "application/pdf")

const isLockedFile = (file: File) =>
  file.name.toLowerCase().endsWith(".mfpro") &&
  (!file.type || file.type === "application/octet-stream")

export function resolvePdfLockFiles(mode: PdfLockMode, files: Iterable<File>): PdfLockSelection {
  const accepted: File[] = []
  const errors: string[] = []
  for (const file of files) {
    const valid = isPdf(file) || (mode === "unlock" && isLockedFile(file))
    if (!valid) {
      errors.push(
        mode === "unlock"
          ? `${file.name}: choose a PDF or a Masterfile Pro locked file (.mfpro).`
          : `${file.name}: only PDF files are supported.`,
      )
    } else if (file.size > PDF_LOCK_MAX_BYTES) {
      errors.push(`${file.name}: maximum size is 25 MB.`)
    } else {
      accepted.push(file)
    }
  }
  return { accepted, errors }
}
