# Audio Editor and Video ↔ Audio — Design

Date: 2026-12-06
Status: awaiting user review
Product: MasterfilePro

## 1. Summary

Two new tool surfaces under the existing **Audio tools** category:

1. **Audio Editor** (`audio-editor`) — a local-first, two-lane timeline for cutting,
   trimming, reordering, layering and merging recordings, exported as WAV or MP3.
2. **Video ↔ Audio** (`video-to-audio` / `audio-to-video`) — a mirrored converter
   pair that extracts a video's audio track or turns an audio file plus a cover
   frame into a video.

All processing happens in the browser; files are never uploaded. No server, database
or migration work is involved. Projects (including the original audio) are stored in
the user's own browser storage, survive refreshes and tab closes, and can be resumed
from a draft or reopened from the project library.

## 2. Goals

- Join several recordings into one file without leaving the app.
- Remove unwanted sections (e.g. bloopers) and have the remaining audio close up.
- Place one recording over another (voice over music) with volume and fades.
- Undo/redo every edit.
- Export a shareable MP3 or a lossless WAV.
- **Save work as a draft automatically and as a named project on demand, then restore
  it after a refresh, a tab close or a browser restart.**
- **Open the editor in its own full-screen tab when the embedded preview feels cramped,
  without losing the current edit.**
- Convert common video containers to audio, and audio to a shareable video clip.
- Work on a 360 px phone screen as well as desktop.

## 3. Non-goals (v1)

- Cloud sync, accounts or cross-device projects. Storage is this browser on this device.
- Persisting undo history; a restored project starts with a fresh undo stack.
- Same-lane crossfades, gap-preserving deletes, time-stretching, pitch shift.
- More than two lanes, noise reduction, per-clip EQ.
- Real video editing (no visual timeline for the video itself).

## 4. Product behaviour

### 4.1 Audio Editor

Entry: catalog card "Audio Editor" in Audio tools; also accepts an audio file staged
from elsewhere via the existing `stagedFiles` handoff.

**Lanes**

- **Main** — always contiguous. Clips are ordered back-to-back; the lane has no gaps.
- **Overlay** — free track. Clips can sit at any time position, including past the end
  of Main; the project length grows to fit the furthest clip end.

**Clip interactions**

- Tap selects (touch-safe two-step: first tap selects, second opens controls).
- Drag along a lane to move. Dragging Main → Overlay drops at the same time position
  and Main closes the gap. Dragging Overlay → Main inserts at the drop position.
- Edge handles trim the clip non-destructively (`in`/`out` points into the source).
- Fade handles drag fade-in/fade-out lengths.
- Selected clip toolbar: Split at playhead, Delete, Duplicate, volume slider.
- Touch targets ≥ 44 px; trim/fade handles visually larger than desktop.

**Global controls**

- Play/pause, scrub-able playhead, zoom in/out (starts fit-to-width), Add audio.
- Save, Save as copy, project library, and a save-status badge ("Saving…",
  "Saved just now", "Couldn't save").
- Open in full-screen tab.
- Undo/redo buttons plus Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z, 50-step history.
- Export dialog: MP3 (default, 128 or 192 kbps) or WAV 16-bit.
- Arrow keys nudge a selected clip; Space toggles playback; Delete removes selection.

**Mobile**

- Lanes scroll horizontally with sticky header controls; heights 72 px (Main) and
  56 px (Overlay). No hover-only affordances. Reduced-motion users get static playhead.

### 4.2 Projects, drafts and the full-screen tab

- Opening the editor shows a small library: unnamed **drafts** (autosaved, newest
  first), named **saved projects** with their last-edited time, and **New project**.
  Resume is one tap.
- Every edit autosaves the open project 1.5 s after the change settles, and again on
  `pagehide`/`visibilitychange`. **Save** names a draft (default from the date or first
  file); named projects keep autosaving. Rename, Duplicate, Save as copy and Delete are
  available.
- Original audio files are stored with each project, so a reopened project is fully
  editable without re-picking files. Undo history is not restored.
- Save status is always visible. A failed write (quota, blocked storage) shows a
  persistent banner with **Export mix** and **Manage storage** actions, and autosave
  retries on the next edit.
- **Open in full-screen tab** opens the app in a new tab on `#audio-editor` and passes
  the current project id through a one-shot localStorage key. The new tab claims the
  project and restores the exact edit from browser storage.
- The original tab switches to a read-only notice ("Editing continues in the other
  tab") with **Continue editing here** to take ownership back. Ownership uses a
  per-project record with a 5-second heartbeat; an owner idle for 15 s can be replaced.
- Every explicit save carries the project `revision`, so a stale tab can never quietly
  overwrite newer work; the user is offered **reload latest** or **save as copy**.
  Autosaves are serialized behind ownership, so only the owning tab writes them.
- If pop-ups are blocked (e.g. in an embedded preview), show a short instruction
  instead of failing silently.

### 4.3 Video ↔ Audio

- One catalog card, "Video ↔ Audio", opening either direction with an in-page switch;
  both URLs (`#video-to-audio`, `#audio-to-video`) still resolve.
- Video → audio: choose MP4/MOV/WebM/MKV/AVI etc.; outputs WAV (lossless extraction).
- Audio → video: choose an audio file and optionally a cover image. Without an image,
  generate a gradient card showing the file name and a waveform. Output is a
  still-image video (1 fps) whose duration equals the audio.
- Progress bar with elapsed phase; Cancel terminates the worker and resets the tool.

## 5. Data model

```ts
type TrackId = "main" | "overlay"

interface Clip {
  id: string
  track: TrackId
  name: string
  sourceId: string      // key into the decoded-audio cache
  start: number         // timeline seconds (overlay only; main derives from order)
  inPoint: number       // seconds into the source
  duration: number      // seconds of source used
  sourceDuration: number // full source length, for trim bounds
  gain: number          // 0..2, default 1
  fadeIn: number        // seconds
  fadeOut: number       // seconds
}

interface ProjectState {
  clips: Clip[]         // main clips kept in order; overlay clips carry start
}
```

- Decoded `AudioBuffer`s live in a cache keyed by `sourceId`, shared with undo
  snapshots so history only stores metadata.
- Invariant: Main clips are ordered and contiguous (computed start = sum of previous
  durations). Overlay clips never overlap each other; the model rejects a move that
  would overlap.
- Project duration = max(main end, overlay end).
- Every mutating operation pushes the previous metadata snapshot; redo is cleared on
  a new edit. History is capped at 50.

### 5.1 Persisted shape (IndexedDB)

```ts
interface StoredProject {
  id: string
  name: string
  kind: "draft" | "saved"
  revision: number
  createdAt: number
  updatedAt: number
  state: {
    clips: Clip[]
    sources: Array<{ id: string; name: string; type: string; size: number; lastModified: number; duration: number }>
    exportFormat: "mp3" | "wav"
    exportBitrate: 128 | 192
  }
}

interface SourceBlob { id: string; blob: Blob }        // original files, separate store
interface ProjectOwner { projectId: string; tabId: string; heartbeatAt: number }
```

Undo history, playhead position and selection are session-only.

## 6. Model operations (pure, unit-tested)

| Operation | Behaviour |
| --- | --- |
| `splitAt(clipId, time)` | Splits into two clips at the source offset; both keep gain/fades proportionally. |
| `deleteRange(track, clipId, start, end)` | Removes the range; Main closes the gap, Overlay leaves surrounding clips in place. |
| `deleteClip` | Removes the clip; Main closes the gap. |
| `moveClip(clipId, track, start)` | Overlay: clamps `start` to ≥ 0 and rejects overlaps. Main: `start` is ignored; the clip is inserted at the drop index and the lane re-packs contiguously. |
| `trimClip(clipId, edge, delta)` | Adjusts `inPoint`/`duration` within the source bounds. |
| `setGain`, `setFade` | Clamps gain 0–2, fades 0–min(duration, 2 s), fadeIn+fadeOut ≤ duration. |
| `undo`, `redo` | Snapshot stack; disabled at ends. |

## 7. Audio engine

### 7.1 Decoding and waveforms

- Decode each file once via `decodeAudioData` using a single shared `AudioContext`.
- Extract peaks at ~20 per second from the decoded buffer; reuse the existing peak
  downsampling logic where practical.
- Draw waveforms on retina-aware `canvas`; regenerate only on zoom or clip change.
- The original `File` is retained so re-decode is possible if the buffer is evicted.

### 7.2 Playback

- One `AudioBufferSourceNode → GainNode` chain per clip, scheduled from
  `buildSchedule(project, playhead)`.
- Fades are linear gain ramps; gain is a constant offset.
- Playhead advances with `requestAnimationFrame`; pause records position and stops
  sources; scrubbing/seek reschedules.
- The same `buildSchedule` output drives export, guaranteeing preview = download.

### 7.3 Export

- Render the full timeline with `OfflineAudioContext` (stereo, fixed 44.1 kHz; sources
  are resampled by the render) faster than real time.
- Fixed 44.1 kHz keeps MP3 encoding compatible with lamejs for every source file.
- **WAV**: internal 16-bit PCM encoder (RIFF header, interleaved stereo), no dependency.
- **MP3**: `lamejs`, lazy-loaded chunk, 128/192 kbps, encoded in yielded chunks with a
  progress bar. One export at a time; button disabled while encoding.
- Default filename `masterfilepro-mix.mp3` / `.wav`.

### 7.4 Video ↔ Audio engine

- `@ffmpeg/ffmpeg` + `@ffmpeg/util`, single-threaded `@ffmpeg/core` fetched from a CDN
  only when the tool opens and cached by the browser (~30 MB). No COOP/COEP headers
  required for the single-thread core.
- Video → audio: `-vn` extraction to WAV.
- Audio → video: loop the cover image at 1 fps, mux with the audio, `-shortest`;
  H.264/AAC MP4 when the core provides the encoders, otherwise WebM (VP9/Opus).
- Load or codec failure shows a plain-language error and a retry action.
- Cancel terminates the ffmpeg worker and rebuilds it on next use.

## 8. Browser storage and multi-tab

- IndexedDB database `masterfilepro-audio` (version 1): `projects`, `sources`
  (original blobs), `owners` (heartbeats) and `meta` (last-opened project id).
- Source blobs are stored once and referenced by id. Deleting a project also deletes
  sources no other project or the draft references.
- Autosave is debounced (1.5 s) and coalesced into one readwrite transaction.
  Explicit Save checks `revision`, increments it, and writes project and metadata
  together; any failure leaves the previous project intact.
- `navigator.storage.persist()` is requested on first save. `storage.estimate()` is
  read when the library opens and after each write; above 80% of quota the library
  shows a **Manage storage** sheet with per-project sizes and delete actions.
- QuotaExceededError, private-window blocking or an IndexedDB open failure downgrades
  the editor to memory-only: a persistent "Saving is unavailable in this browser"
  banner appears, editing and export still work, and the user is told to export before
  closing the tab.
- `BroadcastChannel("masterfilepro-audio")` announces saves, deletes and ownership
  changes so other tabs refresh their library and banners without polling.
- Ownership claims/releases use the Web Locks API where available; the heartbeat and
  revision guard cover browsers without it.
- Clearing site data deletes projects. The library footer states this in plain words.
- Storage is touched only after mount and guarded by feature detection, so the existing
  server-style render tests and browsers without IndexedDB still render the editor
  (in memory-only mode) instead of crashing.

## 9. Limits and errors

- 200 MB per input file; 10 minutes of decoded audio in total (float PCM costs roughly
  21 MB per minute in stereo at 44.1 kHz, and export renders a second copy). The cap is
  checked before decoding with an explicit message suggesting shorter files.
- 50 clips per lane. Videos are limited to 200 MB / ~15 minutes; longer input fails
  with a memory message rather than crashing the tab.
- Saved projects are bounded by the browser's storage quota (source blobs dominate).
  The library shows total usage and each project's size; a save that would exceed
  quota fails cleanly, keeps the editor usable in memory, and offers export.
- Decode failure names the offending file instead of failing silently.
- Export errors surface in the existing notification/toast system.
- ffmpeg CDN unreachable → "This tool needs a one-time download; check your connection."
- All copy is customer-facing: no provider, key or storage jargon.

## 10. Files and dependencies

New:

- `src/audioEditor/model.ts`, `schedule.ts`, `wav.ts`, `mp3.ts`, `waveform.ts`,
  `storage.ts` (IndexedDB, quota, ownership, BroadcastChannel)
- `src/AudioEditor.tsx`, `src/audioEditor/ProjectLibrary.tsx`
- `src/MediaConverter.tsx`
- `src/audioEditor/audioEditor.css` (or additions to the existing audio stylesheet)
- `tests/audio-editor-model.test.cjs`
- `tests/audio-editor-export.test.cjs`
- `tests/audio-editor-storage.test.cjs`

Modified:

- `src/config.ts` — `audio-editor`, `video-to-audio`, `audio-to-video` entries (Audio
  tools, standard tier by default).
- `src/converterGroups.ts` — add group `{ id: "video-audio", label: "Video ↔ Audio",
  members: ["video-to-audio", "audio-to-video"] }`, so the card opens on Video → Audio
  and both URLs remain addressable.
- `src/App.tsx` — lazy imports, route branches following the `audio-text` pattern
  (`canUseToolNow` + `ProActivationModal` + staged-file handoff).
- `tests/converter-groups.test.cjs` — expected group count 4 → 5.
- `package.json` — `lamejs`, `@ffmpeg/ffmpeg`, `@ffmpeg/util`; `fake-indexeddb`
  (dev-only, for storage tests).

No changes to `server/`, database, migrations or API routes.

## 11. Testing plan

1. **Model unit tests (TDD, written first):** split positions, ripple delete closes
   Main, overlay placement beyond Main end, lane moves, trim bounds, gain/fade
   clamping, undo/redo and redo invalidation, project duration.
2. **Export unit tests:** WAV header fields and sizes, 16-bit interleaving and PCM
   clamping; `buildSchedule` offsets, pause/seek math and fade ramp end points.
3. **Storage unit tests (fake-indexeddb):** draft autosave coalescing, save/load
   roundtrip including source blobs, stale-revision write rejected, quota error
   surfaced, ownership heartbeat and takeover, unreferenced source cleanup.
4. **Catalog/route tests:** converter-group integrity (5 groups), e2e render sweep sees
   all three new routes with real active UI and no "coming soon" placeholder.
5. **Static checks:** `npx tsc --noEmit`, `npm run build`.
6. **Manual browser pass:** generate short WAV fixtures locally, then verify upload,
   split/delete ripple, undo/redo, Main→Overlay drag, fades, playback and both export
   formats in the in-app browser at desktop and 360 px. Also verify: autosave badge,
   refresh restores the draft, Open in full-screen tab hands off and the original tab
   goes read-only, and clearing storage produces the memory-only banner. Temporary
   fixtures are deleted after the run.

## 12. Rollout and risks

- Both tools are client-only; no deploy prerequisite beyond the usual build.
- Standard tier unless an admin raises them to Pro in Admin → Tools.
- **Storage risks:** IndexedDB is available in current Chrome, Edge, Safari and
  Firefox, but private windows may be ephemeral or blocked; the memory-only fallback
  in §8 covers that. Requesting persistent storage reduces (not eliminates) eviction;
  the library states that clearing site data deletes projects, and export remains the
  durable copy.
- **Two-tab editing is single-writer by design:** ownership transfer plus a revision
  guard, so neither tab silently overwrites the other.
- **Licensing:** the prebuilt `@ffmpeg/core` binary is GPLv3 (it bundles x264). Serving
  it from a CDN keeps it off our bundle but does not change its license. That is fine
  for a free tool; before selling access, either keep this tool free, or build an
  LGPL core (WebM/VP8+Opus output only, no H.264). The tool already falls back to WebM,
  so an LGPL swap remains possible without UI changes.
- **Memory:** the 10-minute decode cap is deliberate; it is the practical ceiling for
  phone browsers once an export render allocates its own buffer copy.
- Design document stays uncommitted until the user approves it; implementation waits
  for the written implementation plan.
