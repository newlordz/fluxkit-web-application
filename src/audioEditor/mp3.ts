const toInt16 = (sample: number) =>
  Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 0x8000 : 0x7fff)

export function pcmChunks(left: Float32Array, right: Float32Array, frameSize = 1152) {
  const chunks: Array<{ left: Int16Array; right: Int16Array }> = []
  for (let start = 0; start < left.length; start += frameSize) {
    const end = Math.min(left.length, start + frameSize)
    const l = new Int16Array(end - start)
    const r = new Int16Array(end - start)
    for (let i = start; i < end; i++) {
      l[i - start] = toInt16(left[i])
      r[i - start] = toInt16(right[i])
    }
    chunks.push({ left: l, right: r })
  }
  return chunks
}

export async function encodeMp3(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  kbps: 128 | 192,
  onProgress?: (ratio: number) => void,
): Promise<Uint8Array> {
  const { Mp3Encoder } = await import("@breezystack/lamejs")
  const encoder = new Mp3Encoder(2, sampleRate, kbps)
  const chunks = pcmChunks(left, right)
  const parts: Uint8Array[] = []
  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index]
    const encoded = encoder.encodeBuffer(chunk.left, chunk.right)
    if (encoded.length > 0) parts.push(new Uint8Array(encoded))
    onProgress?.(Math.min(0.99, (index + 1) / chunks.length))
    if ((index + 1) % 8 === 0 || index === chunks.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
  const tail = encoder.flush()
  if (tail.length > 0) parts.push(new Uint8Array(tail))
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  onProgress?.(1)
  return output
}
