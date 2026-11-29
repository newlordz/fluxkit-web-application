import { loadEditableImage } from "./imageEditing"

export type ImageConvertTarget = "png" | "jpg"

export type ImageConvertQuality = "high" | "balanced" | "compact"

export interface ImageConversionResult {
  name: string
  blob: Blob
  sourceFormat: "jpeg" | "png"
  targetFormat: ImageConvertTarget
  width: number
  height: number
}

const JPEG_QUALITY: Record<ImageConvertQuality, number> = {
  high: 0.92,
  balanced: 0.85,
  compact: 0.7,
}

export function isConvertibleImageFile(file: File): boolean {
  return file.type
    ? /^image\/(jpeg|png)$/i.test(file.type)
    : /\.(jpe?g|png)$/i.test(file.name)
}

export function detectImageFormat(file: File): "jpeg" | "png" {
  return /png$/i.test(file.type) || /\.png$/i.test(file.name) ? "png" : "jpeg"
}

export function convertedImageName(fileName: string, target: ImageConvertTarget): string {
  const base = fileName.replace(/\.[^./\\]+$/, "") || "image"
  return `${base}.${target}`
}

export async function convertImageFormat(
  file: File,
  target: ImageConvertTarget,
  options: { quality?: ImageConvertQuality } = {},
): Promise<ImageConversionResult> {
  if (!isConvertibleImageFile(file)) {
    throw new Error("Choose a JPG, JPEG, or PNG image.")
  }

  const image = await loadEditableImage(file)
  try {
    const canvas = document.createElement("canvas")
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight

    const context = canvas.getContext("2d")
    if (!context) throw new Error("Your browser could not create the image canvas.")

    // JPEG has no alpha channel, so transparent PNGs need a white backdrop.
    if (target === "jpg") {
      context.fillStyle = "#ffffff"
      context.fillRect(0, 0, canvas.width, canvas.height)
    }

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = "high"
    context.drawImage(image, 0, 0)

    const mimeType = target === "png" ? "image/png" : "image/jpeg"
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result)
          else reject(new Error("The image conversion failed. Try another image."))
        },
        mimeType,
        target === "jpg" ? JPEG_QUALITY[options.quality || "high"] : undefined,
      )
    })

    return {
      name: convertedImageName(file.name, target),
      blob,
      sourceFormat: detectImageFormat(file),
      targetFormat: target,
      width: image.naturalWidth,
      height: image.naturalHeight,
    }
  } finally {
    if (image.src.startsWith("blob:")) URL.revokeObjectURL(image.src)
  }
}
