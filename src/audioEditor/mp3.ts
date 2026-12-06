const toInt16 = (sample: number) =>
  Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 0x8000 : 0x7fff)

function pcmFrame(left: Float32Array, right: Float32Array, start: number, end: number) {
  const l = new Int16Array(end - start)
  const r = new Int16Array(end - start)
  for (let i = start; i < end; i++) {
    l[i - start] = toInt16(left[i])
    r[i - start] = toInt16(right[i])
  }
  return { left: l, right: r }
}

export function pcmChunks(left: Float32Array, right: Float32Array, frameSize = 1152) {
  const chunks: Array<{ left: Int16Array; right: Int16Array }> = []
  for (let start = 0; start < left.length; start += frameSize) {
    chunks.push(pcmFrame(left, right, start, Math.min(left.length, start + frameSize)))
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
  const parts: Uint8Array[] = []
  const frameSize = 1152
  const frames = Math.ceil(left.length / frameSize)
  // Frames are converted one at a time instead of materialising every Int16 chunk up front,
  // so a long mix holds one frame plus the encoded output in memory rather than double PCM.
  for (let index = 0; index < frames; index++) {
    const start = index * frameSize
    const frame = pcmFrame(left, right, start, Math.min(left.length, start + frameSize))
    const encoded = encoder.encodeBuffer(frame.left, frame.right)
    if (encoded.length > 0) parts.push(new Uint8Array(encoded))
    onProgress?.(Math.min(0.99, (index + 1) / frames))
    if ((index + 1) % 8 === 0 || index === frames - 1) {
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
