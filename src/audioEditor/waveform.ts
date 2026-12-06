export function computePeaks(
  buffer: Pick<AudioBuffer, "duration" | "length" | "numberOfChannels" | "getChannelData">,
  bins?: number,
): number[] {
  const count = Math.max(1, bins ?? Math.min(4000, Math.ceil(buffer.duration * 20)))
  const perBin = Math.max(1, Math.floor(buffer.length / count))
  const channel = buffer.getChannelData(0)
  const peaks: number[] = []
  for (let bin = 0; bin < count; bin++) {
    let peak = 0
    const end = Math.min(channel.length, (bin + 1) * perBin)
    for (let i = bin * perBin; i < end; i++) peak = Math.max(peak, Math.abs(channel[i]))
    peaks.push(peak)
  }
  return peaks
}

export function drawWaveform(
  canvas: HTMLCanvasElement,
  peaks: number[],
  color: string,
  dpr = window.devicePixelRatio || 1,
): void {
  const width = canvas.clientWidth || 1
  const height = canvas.clientHeight || 1
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = color
  const step = width / Math.max(1, peaks.length)
  peaks.forEach((peak, index) => {
    const bar = Math.max(1, Math.round(peak * (height - 4)))
    ctx.fillRect(index * step, (height - bar) / 2, Math.max(1, step - 1), bar)
  })
}
