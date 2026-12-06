# Video ↔ Audio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add one catalog card that extracts audio from a video or turns an audio file plus a cover frame into a shareable video, entirely in the browser.

**Architecture:** `MediaConverter.tsx` hosts both directions with an in-page switch. A small engine module lazy-loads the single-thread `@ffmpeg/core` from a CDN on first use, runs extraction or muxing with progress events, and can terminate the worker for Cancel. No server or database work.

**Tech Stack:** React 19, TypeScript 5.9, Vite 8, `@ffmpeg/ffmpeg` 0.12, `@ffmpeg/util`, Canvas 2D, node:test.

**Spec:** `docs/superpowers/specs/2026-12-06-audio-editor-design.md` (§4.3, §7.4, §9, §10)

## Global Constraints

- Product copy says **MasterfilePro**; no provider, key or storage jargon in customer UI.
- Standard tier unless an admin raises the tools in Admin → Tools.
- Processing is local; files are never uploaded.
- Videos: 200 MB and about 15 minutes; audio inputs: 200 MB. Over-limit input fails with a plain message instead of crashing the tab.
- One direction at a time; Cancel terminates the worker and rebuilds it on the next run.
- Customer-facing errors are plain language with a retry action.
- `@ffmpeg/core` is GPLv3 (bundles x264); the tool stays free. WebM output keeps an LGPL core swap possible later.
- Both URLs stay addressable: `#video-to-audio` and `#audio-to-video`.

---

### Task 1: Converter engine, cover generator and helpers

**Files:**
- Create: `src/mediaConverter/engine.ts`, `src/mediaConverter/cover.ts`, `src/mediaConverter/format.ts`
- Test: `tests/media-converter.test.cjs`
- Modify: `package.json`, `package-lock.json`

**Interfaces:**
- Produces: `loadFfmpeg()`, `resetFfmpeg()`, `videoToWav(file, onProgress)`,
  `audioToVideo(file, cover, onProgress)`, `makeCover(file, title, onProgress)`,
  `convertedName(name, extension)`, `directionForHash(page)`.

- [ ] **Step 1: Install ffmpeg.wasm**

Run: `npm install @ffmpeg/ffmpeg @ffmpeg/util`
Expected: both packages appear in `package.json` (runtime dependencies).

- [ ] **Step 2: Write the failing helper tests**

```js
// tests/media-converter.test.cjs
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const ts = require("typescript")

function load(rel) {
  const file = path.resolve(rel)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(code, { exports: mod.exports, module: mod, console }, { filename: file })
  return mod.exports
}

const { convertedName, directionForHash } = load("src/mediaConverter/format.ts")

test("converted names replace the extension and avoid double dots", () => {
  assert.equal(convertedName("holiday.clip.MOV", "wav"), "holiday.clip.wav")
  assert.equal(convertedName("voice bitrate", "mp4"), "voice bitrate.mp4")
})

test("both hashes resolve to a direction and anything else is video", () => {
  assert.equal(directionForHash("audio-to-video"), "audio")
  assert.equal(directionForHash("video-to-audio"), "video")
  assert.equal(directionForHash("something-else"), "video")
})
```

- [ ] **Step 3: Run to confirm failure**

Run: `node --require ./tests/sync-lazy.cjs --test tests/media-converter.test.cjs`
Expected: FAIL — `src/mediaConverter/format.ts` not found.

- [ ] **Step 4: Implement the helpers**

```ts
// src/mediaConverter/format.ts
export type Direction = "video" | "audio"

export const convertedName = (name: string, extension: string) =>
  `${name.replace(/\.[^.]+$/, "") || "masterfilepro"}.${extension}`

export const directionForHash = (page: string): Direction =>
  page === "audio-to-video" ? "audio" : "video"
```

- [ ] **Step 5: Run the helper tests to green**

Run: `node --require ./tests/sync-lazy.cjs --test tests/media-converter.test.cjs`
Expected: 2 passing.

- [ ] **Step 6: Implement the engine**

```ts
// src/mediaConverter/engine.ts
import { FFmpeg } from "@ffmpeg/ffmpeg"
import { toBlobURL } from "@ffmpeg/util"

const CORE_VERSION = "0.12.6"
const CORE_BASE = `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/umd`

let instance: FFmpeg | null = null
let loading: Promise<FFmpeg> | null = null

export async function loadFfmpeg(): Promise<FFmpeg> {
  if (instance) return instance
  if (loading) return loading
  loading = (async () => {
    const ffmpeg = new FFmpeg()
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
  return new Blob([data], { type })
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
```

- [ ] **Step 7: Implement the cover generator**

```ts
// src/mediaConverter/cover.ts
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
```

- [ ] **Step 8: Verify types and tests**

Run: `npx tsc --noEmit`
Expected: PASS.
Run: `node --require ./tests/sync-lazy.cjs --test tests/media-converter.test.cjs`
Expected: 2 passing.

- [ ] **Step 9: Commit (only with user approval)**

```bash
git add src/mediaConverter tests/media-converter.test.cjs package.json package-lock.json
git commit -m "feat: add the browser video/audio conversion engine"
```

---

### Task 2: MediaConverter surface

**Files:**
- Create: `src/MediaConverter.tsx`
- Test: none (UI verified manually; helpers covered in Task 1)

**Interfaces:**
- Consumes: `videoToWav`, `audioToVideo`, `resetFfmpeg`, `loadFfmpeg`, `makeCover`,
  `convertedName`, `directionForHash`.
- Produces: `MediaConverter` default export with `initialDirection`, `initialFile`,
  `currentUser`, `onComplete`.

- [ ] **Step 1: Implement the component**

```tsx
// src/MediaConverter.tsx
import { useEffect, useRef, useState } from "react"
import { ArrowLeftRight, Download, Film, Music4, X } from "lucide-react"
import { audioToVideo, loadFfmpeg, resetFfmpeg, videoToWav } from "./mediaConverter/engine.ts"
import { makeCover } from "./mediaConverter/cover.ts"
import { convertedName, type Direction } from "./mediaConverter/format.ts"

const MAX_FILE = 200 * 1024 * 1024

type Phase = "idle" | "working" | "done" | "error"
interface Result { url: string; name: string; size: number; type: string }

export default function MediaConverter({
  initialDirection = "video",
  initialFile,
  currentUser: _currentUser,
  onComplete: _onComplete,
}: {
  initialDirection?: Direction
  initialFile?: File
  currentUser?: unknown
  onComplete?: () => void
}) {
  const [direction, setDirection] = useState<Direction>(initialDirection)
  const [file, setFile] = useState<File | null>(initialFile ?? null)
  const [cover, setCover] = useState<File | null>(null)
  const [phase, setPhase] = useState<Phase>("idle")
  const [progress, setProgress] = useState(0)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [result, setResult] = useState<Result | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)
  const coverInput = useRef<HTMLInputElement | null>(null)
  const token = useRef(0)

  const accept = direction === "video" ? "video/*" : "audio/*"

  useEffect(() => () => {
    token.current += 1
    resetFfmpeg()
  }, [])

  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])

  function switchDirection(next: Direction) {
    if (next === direction) return
    token.current += 1
    resetFfmpeg()
    setDirection(next)
    setFile(null)
    setCover(null)
    setResult(null)
    setPhase("idle")
    setProgress(0)
    setError("")
    setStatus("")
  }

  function pick(files: File[]) {
    const next = files[0]
    if (!next) return
    if (next.size > MAX_FILE) {
      setError(`${next.name} is over the 200 MB limit.`)
      setPhase("error")
      return
    }
    setFile(next)
    setResult(null)
    setPhase("idle")
    setError("")
    setProgress(0)
  }

  async function run() {
    if (!file || phase === "working") return
    const runToken = token.current + 1
    token.current = runToken
    setPhase("working")
    setProgress(0)
    setError("")
    setStatus("Preparing the converter — this first run downloads a small toolkit.")
    try {
      await loadFfmpeg()
      const onProgress = (value: number) => { if (token.current === runToken) setProgress(value) }
      if (direction === "video") {
        const blob = await videoToWav(file, onProgress)
        if (token.current !== runToken) return
        setResult({ url: URL.createObjectURL(blob), name: convertedName(file.name, "wav"), size: blob.size, type: "WAV" })
      } else {
        setStatus("Building the cover frame…")
        const coverBlob = cover ?? await makeCover(file, file.name)
        if (token.current !== runToken) return
        setStatus("Muxing the video…")
        const { blob, extension } = await audioToVideo(file, coverBlob, onProgress)
        if (token.current !== runToken) return
        setResult({
          url: URL.createObjectURL(blob),
          name: convertedName(file.name, extension),
          size: blob.size,
          type: extension.toUpperCase(),
        })
      }
      setPhase("done")
      setProgress(1)
      setStatus("")
    } catch (cause) {
      if (token.current !== runToken) return
      setPhase("error")
      setError(cause instanceof Error && cause.message.startsWith("That video")
        ? cause.message
        : "That file couldn't be converted. Try a shorter file, or check your connection for the one-time download.")
    }
  }

  function cancel() {
    token.current += 1
    resetFfmpeg()
    setPhase("idle")
    setProgress(0)
    setStatus("")
    setError("")
  }

  return (
    <section className="mc-shell" aria-label="Video and audio converter">
      <div className="mc-switch" role="group" aria-label="Conversion direction">
        <button type="button" aria-pressed={direction === "video"} onClick={() => switchDirection("video")}>
          <Film size={15} /> Video to audio
        </button>
        <button type="button" aria-pressed={direction === "audio"} onClick={() => switchDirection("audio")}>
          <Music4 size={15} /> Audio to video
        </button>
      </div>

      <p className="mc-lead">
        {direction === "video"
          ? "Pick a video and download its audio track as a lossless WAV file."
          : "Pick an audio file and get a shareable video with a cover frame."}
      </p>

      <div
        className="mc-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); pick(Array.from(event.dataTransfer.files)) }}
      >
        <button type="button" className="ae-primary" onClick={() => fileInput.current?.click()}>
          {direction === "video" ? <Film size={16} /> : <Music4 size={16} />}
          {file ? "Choose another file" : direction === "video" ? "Choose a video" : "Choose audio"}
        </button>
        <input ref={fileInput} type="file" accept={accept} hidden
          onChange={(event) => pick(Array.from(event.target.files ?? []))} />
        <p>{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "MP4, MOV, WebM, MKV, AVI, MP3, WAV, M4A or OGG. Up to 200 MB."}</p>
      </div>

      {direction === "audio" && (
        <div className="mc-cover">
          <span>Cover image <small>(optional — a gradient card is used otherwise)</small></span>
          <button type="button" className="ae-ghost" onClick={() => coverInput.current?.click()}>
            {cover ? cover.name : "Choose image"}
          </button>
          <input ref={coverInput} type="file" accept="image/*" hidden
            onChange={(event) => setCover(event.target.files?.[0] ?? null)} />
        </div>
      )}

      {phase === "working" && (
        <div className="mc-progress" role="status">
          <progress value={progress} max={1} />
          <div>
            <span>{status || "Converting…"}</span>
            <span>{Math.round(progress * 100)}%</span>
          </div>
          <button type="button" className="ae-ghost" onClick={cancel}><X size={14} /> Cancel</button>
        </div>
      )}

      {error && <p className="mc-error" role="alert">{error}</p>}

      {result && phase === "done" && (
        <div className="mc-result">
          <p><strong>{result.name}</strong> · {result.type} · {(result.size / 1024 / 1024).toFixed(1)} MB</p>
          <div className="mc-actions">
            <a className="ae-primary" href={result.url} download={result.name}><Download size={16} /> Download</a>
            <button type="button" className="ae-ghost" onClick={() => { setResult(null); setPhase("idle") }}>
              <ArrowLeftRight size={15} /> Convert another
            </button>
          </div>
        </div>
      )}

      {phase !== "working" && (
        <button type="button" className="ae-primary" onClick={() => void run()} disabled={!file}>
          <ArrowLeftRight size={16} /> {direction === "video" ? "Extract audio" : "Create video"}
        </button>
      )}

      <p className="mc-privacy">Everything runs on this device. Your files are never uploaded.</p>
    </section>
  )
}
```

- [ ] **Step 2: Verify types**

Run: `npx tsc --noEmit`
Expected: PASS. If `@types` for ffmpeg are missing, the packages ship their
own types; do not add declaration shims.

- [ ] **Step 3: Commit (only with user approval)**

```bash
git add src/MediaConverter.tsx
git commit -m "feat: add the video/audio converter surface"
```

---

### Task 3: Catalog entries, converter pair and route

**Files:**
- Modify: `src/config.ts` (lucide import + two Audio tools entries)
- Modify: `src/converterGroups.ts` (fifth group)
- Modify: `src/App.tsx` (lazy import + route branch)
- Modify: `tests/converter-groups.test.cjs` (expected count)
- Test: `tests/e2e-tools.test.cjs` (existing sweep; no edit expected)

**Interfaces:**
- Consumes: `MediaConverter` default export.
- Produces: `#video-to-audio` and `#audio-to-video` routes; one merged catalog card.

- [ ] **Step 1: Add the catalog entries**

Add `Film` and `Music4` to the `lucide-react` import list in `src/config.ts`,
then insert after the `audio-text` entries:

```ts
tool(
  "video-to-audio",
  "Video to Audio",
  "Extract the audio track from a video as a lossless WAV file.",
  "Audio tools",
  Film,
  true,
  false,
  "amber",
  "audio",
  "VIDEO",
),
tool(
  "audio-to-video",
  "Audio to Video",
  "Turn an audio file into a shareable video with a cover frame.",
  "Audio tools",
  Music4,
  true,
  false,
  "amber",
  "audio",
  "VIDEO",
),
```

- [ ] **Step 2: Add the mirrored group**

```ts
{
  id: "video-audio",
  label: "Video ↔ Audio",
  description:
    "Pull the audio out of a video, or turn an audio file into a shareable video, from one page.",
  members: ["video-to-audio", "audio-to-video"],
},
```

- [ ] **Step 3: Update the group-count expectation**

In `tests/converter-groups.test.cjs` change
`assert.equal(groups.CONVERTER_GROUPS.length, 4)` to `5`.

- [ ] **Step 4: Add the lazy import and route**

Next to the other lazy imports in `src/App.tsx`:

```tsx
const MediaConverter = lazy(() => import("./MediaConverter"))
```

Insert after the `audio-editor` branch, mirroring its gating:

```tsx
) : page === "video-to-audio" || page === "audio-to-video" ? (
  <Suspense fallback={<RouteLoading />}>
    {!canUseToolNow(page, currentUser) ? (
      <ProActivationModal
        tool={tools.find((t) => t.id === page)!}
        currentUser={currentUser}
        onActivated={(upgraded) => setCurrentUser(upgraded)}
        onNavigate={navigate}
      />
    ) : (
      <MediaConverter
        key={`${page}-${stagingToken}`}
        initialDirection={page === "audio-to-video" ? "audio" : "video"}
        initialFile={stagedFiles[0]}
        currentUser={currentUser}
      />
    )}
  </Suspense>
```

- [ ] **Step 5: Run the catalog tests**

```bash
node --require ./tests/sync-lazy.cjs --test tests/converter-groups.test.cjs
node --require ./tests/sync-lazy.cjs --test tests/e2e-tools.test.cjs
```

Expected: both PASS; 5 groups, both new routes render active UI.

- [ ] **Step 6: Verify types**

Run: `npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 7: Commit (only with user approval)**

```bash
git add src/config.ts src/converterGroups.ts src/App.tsx tests/converter-groups.test.cjs
git commit -m "feat: add the Video ↔ Audio card and routes"
```

---

### Task 4: Converter styling

**Files:**
- Create: `src/media-converter.css`
- Modify: `src/index.css` (one import)

- [ ] **Step 1: Register the stylesheet**

Add after the existing tool imports at the top of `src/index.css`:

```css
@import './media-converter.css';
```

- [ ] **Step 2: Write the stylesheet**

```css
.mc-shell { display: flex; flex-direction: column; gap: 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); padding: 18px; }
.mc-switch { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 4px; }
.mc-switch button { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 40px; border-radius: 7px; font-size: 12px; color: var(--muted); }
.mc-switch button[aria-pressed="true"] { background: var(--surface); color: var(--text); box-shadow: 0 1px 4px rgba(0, 0, 0, .15); }
.mc-lead { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.7; }
.mc-drop { display: flex; flex-direction: column; align-items: center; gap: 10px; border: 1px dashed var(--border); border-radius: 10px; padding: 22px 16px; text-align: center; }
.mc-drop p { margin: 0; color: var(--muted); font-size: 11px; line-height: 1.6; }
.mc-cover { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; color: var(--muted); font-size: 11px; }
.mc-cover small { opacity: .8; }
.mc-progress { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--border); border-radius: 9px; padding: 12px; }
.mc-progress progress { width: 100%; height: 6px; accent-color: var(--accent); }
.mc-progress > div { display: flex; justify-content: space-between; color: var(--muted); font-size: 11px; }
.mc-progress > button { align-self: flex-start; }
.mc-error { margin: 0; border: 1px solid rgba(217, 83, 79, .35); border-radius: 8px; background: rgba(217, 83, 79, .08); padding: 10px 12px; color: #d9534f; font-size: 11px; line-height: 1.6; }
.mc-result { display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--border); border-radius: 9px; padding: 12px; }
.mc-result p { margin: 0; font-size: 12px; }
.mc-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.mc-privacy { margin: 0; color: var(--muted); font-size: 10px; }
.mc-shell .ae-primary, .mc-shell .ae-ghost { display: inline-flex; align-items: center; gap: 7px; min-height: 38px; padding: 9px 14px; border-radius: 8px; font-size: 12px; text-decoration: none; }
.mc-shell .ae-primary { background: var(--accent); color: #fff; }
.mc-shell .ae-primary:disabled { opacity: .5; cursor: not-allowed; }
.mc-shell .ae-ghost { border: 1px solid var(--border); color: var(--text); background: transparent; }
@media (max-width: 650px) {
  .mc-shell { padding: 14px; }
  .mc-switch button { min-height: 44px; font-size: 11px; }
}
```

- [ ] **Step 3: Verify the layout**

Run `npx tsc --noEmit`, then open both routes in the in-app browser at desktop
width and 360 px. Confirm the switch fits, the drop area and buttons stay
inside the page, and the progress and result panels wrap without overflow.

- [ ] **Step 4: Commit (only with user approval)**

```bash
git add src/media-converter.css src/index.css
git commit -m "feat: style the video/audio converter"
```

---

### Task 5: Full verification and cleanup

- [ ] **Step 1: Run the helper and catalog tests**

```bash
node --require ./tests/sync-lazy.cjs --test tests/media-converter.test.cjs
node --require ./tests/sync-lazy.cjs --test tests/converter-groups.test.cjs
node --require ./tests/sync-lazy.cjs --test tests/e2e-tools.test.cjs
```

Expected: PASS; 5 converter groups and both routes render.

- [ ] **Step 2: Type-check and build**

```bash
npx tsc --noEmit
npm run build
```

Expected: both clean. The ffmpeg core is fetched at runtime, so the bundle size
should only grow by the JS wrapper.

- [ ] **Step 3: Run the whole suite detached**

```bash
node --expose-gc --require ./tests/sync-lazy.cjs --test tests/*.test.cjs > video-audio-suite.log 2>&1 &
```

Read `video-audio-suite.log` afterwards. Expected: the full suite passes with no
new failures. Delete the log.

- [ ] **Step 4: Manual browser pass**

Create fixtures (skip if `ffmpeg` is not installed; use any short clip instead):

```bash
ffmpeg -f lavfi -i "sine=frequency=440:duration=3" -f lavfi -i "color=c=#223344:s=640x360:d=3" -shortest -c:v libx264 -c:a aac tmp-clip.mp4
ffmpeg -f lavfi -i "sine=frequency=330:duration=3" tmp-tone.wav
```

In the in-app browser:

- `#video-to-audio`: choose `tmp-clip.mp4`, confirm the one-time download
  message appears, then progress, then a WAV download that plays.
- Cancel during conversion; confirm the worker stops and Try again works.
- `#audio-to-video`: choose `tmp-tone.wav` with no cover; confirm a gradient card
  is generated and an MP4 (or WebM fallback) downloads and plays with sound.
- Repeat with a cover image, and switch directions in-page; confirm state resets.
- At 360 px, confirm the switch, drop area and result panel fit and remain usable.
- Confirm no customer copy names a provider, key or backend.

Delete `tmp-clip.mp4`, `tmp-tone.wav` and any downloaded test files afterwards.
This task changes no source, so it ends with a green suite and a written report
rather than a commit.
