export async function makeCover(file: File, title: string): Promise<Blob> {
  const canvas = document.createElement("canvas")
  canvas.width = 1280
  canvas.height = 720
  const context = canvas.getContext("2d")
  if (!context) throw new Error("This browser can't draw the cover.")
  const gradient = context.createLinearGradient(0, 0, 1280, 720)
  gradient.addColorStop(0, "#1b1f2a")
  gradient.addColorStop(1, "#7a4b1f")
  context.fillStyle = gradient
  context.fillRect(0, 0, 1280, 720)

  context.fillStyle = "#f7b955"
  context.font = "600 54px Manrope, sans-serif"
  context.fillText(title.slice(0, 42), 80, 300)
  context.fillStyle = "rgba(255,255,255,.72)"
  context.font = "400 22px DM Sans, sans-serif"
  context.fillText("MasterfilePro audio", 80, 344)

  try {
    const buffer = await new AudioContext().decodeAudioData(await file.arrayBuffer())
    const data = buffer.getChannelData(0)
    const bars = 120
    const step = Math.max(1, Math.floor(data.length / bars))
    context.fillStyle = "rgba(255,255,255,.35)"
    for (let i = 0; i < bars; i += 1) {
      let peak = 0
      for (let j = 0; j < step; j += 1) peak = Math.max(peak, Math.abs(data[i * step + j] ?? 0))
      const height = Math.max(2, peak * 220)
      context.fillRect(80 + i * 9, 470 - height / 2, 5, height)
    }
  } catch { /* silent file still gets a card */ }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Cover failed."))), "image/png")
  })
}
