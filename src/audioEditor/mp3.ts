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
  const lame = await import("lamejs")
  const encoder = new lame.Mp3Encoder(2, sampleRate, kbps)
  const chunks = pcmChunks(left, right)
  const parts: Uint8Array[] = []
  chunks.forEach((chunk, index) => {
    const encoded = encoder.encodeBuffer(chunk.left, chunk.right)
    if (encoded.length > 0) parts.push(new Uint8Array(encoded))
    if (index % 8 === 0) onProgress?.(index / chunks.length)
  })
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
