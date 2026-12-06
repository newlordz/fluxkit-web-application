import type { FFmpeg } from "@ffmpeg/ffmpeg"

const CORE_VERSION = "0.12.6"
const CORE_BASE = `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/umd`

let instance: FFmpeg | null = null
let loading: Promise<FFmpeg> | null = null

export async function loadFfmpeg(): Promise<FFmpeg> {
  if (instance) return instance
  if (loading) return loading
  loading = (async () => {
    // Imported here, not at module scope: both packages are ESM-only and the route must
    // render before anyone clicks Convert (the VM test harness cannot require them).
    const [{ FFmpeg: Ctor }, { toBlobURL }] = await Promise.all([
      import("@ffmpeg/ffmpeg"),
      import("@ffmpeg/util"),
    ])
    const ffmpeg = new Ctor()
    await ffmpeg.load({
      coreURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, "application/wasm"),
    })
    instance = ffmpeg
    return ffmpeg
  })()
  try {
    return await loading
  } finally {
    loading = null
  }
}

export function resetFfmpeg() {
  instance?.terminate()
  instance = null
}

function track(ffmpeg: FFmpeg, onProgress?: (value: number) => void) {
  if (!onProgress) return () => {}
  const handler = ({ progress }: { progress: number }) =>
    onProgress(Math.max(0, Math.min(1, progress)))
  ffmpeg.on("progress", handler)
  return () => ffmpeg.off("progress", handler)
}

async function toBlob(data: Uint8Array | string, type: string) {
  if (typeof data === "string") throw new Error("The converter returned text instead of a file.")
  return new Blob([data as Uint8Array<ArrayBuffer>], { type })
}

export async function videoToWav(file: File, onProgress?: (value: number) => void) {
  const ffmpeg = await loadFfmpeg()
  const stop = track(ffmpeg, onProgress)
  try {
    await ffmpeg.writeFile("input", new Uint8Array(await file.arrayBuffer()))
    await ffmpeg.exec([
      "-i", "input", "-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", "out.wav",
    ])
    const data = await ffmpeg.readFile("out.wav")
    if (typeof data !== "string" && data.byteLength > 900 * 44100 * 4) {
      throw new Error("That video's audio is longer than 15 minutes. Try a shorter clip.")
    }
    return await toBlob(data, "audio/wav")
  } finally {
    stop()
    await ffmpeg.deleteFile("input").catch(() => {})
    await ffmpeg.deleteFile("out.wav").catch(() => {})
  }
}

export async function audioToVideo(
  file: File,
  cover: Blob,
  onProgress?: (value: number) => void,
): Promise<{ blob: Blob; extension: "mp4" | "webm" }> {
  const ffmpeg = await loadFfmpeg()
  const stop = track(ffmpeg, onProgress)
  try {
    await ffmpeg.writeFile("cover", new Uint8Array(await cover.arrayBuffer()))
    await ffmpeg.writeFile("input", new Uint8Array(await file.arrayBuffer()))
    try {
      await ffmpeg.exec([
        "-loop", "1", "-framerate", "1", "-i", "cover", "-i", "input",
        "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", "out.mp4",
      ])
      return { blob: await toBlob(await ffmpeg.readFile("out.mp4"), "video/mp4"), extension: "mp4" }
    } catch {
      await ffmpeg.exec([
        "-loop", "1", "-framerate", "1", "-i", "cover", "-i", "input",
        "-c:v", "libvpx-vp9", "-b:v", "1M", "-c:a", "libopus", "-shortest", "out.webm",
      ])
      return { blob: await toBlob(await ffmpeg.readFile("out.webm"), "video/webm"), extension: "webm" }
    }
  } finally {
    stop()
    for (const name of ["cover", "input", "out.mp4", "out.webm"]) {
      await ffmpeg.deleteFile(name).catch(() => {})
    }
  }
}
