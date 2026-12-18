# Mobile diagnostics and crash handoff

The client keeps a persistent diagnostic black box for mobile issues: slowdowns, hangs, crashes,
WebGL/WebGPU context loss and the full startup sequence. It starts before React and the game
bundle load, so the previous page's data is still available after a crash and a reload.

## Viewing the data

- **Sidebar Diagnostics tab** — the sidebar rail has a **Diagnostics** tab (next to the plugin
  buttons, including on mobile). It opens the same viewer in the sidebar; a red dot on its icon
  means crash data is saved. `::diagnostics` or `::diag` opens it from chat.
- **`?debug`** — normal debug mode (existing Leva controls) plus a **Diagnostics** button at the
  bottom-right of the game/login screen. Tap it to open the viewer. If a previous page crashed, the
  button shows **Diagnostics · crash saved** and the viewer opens on a red crash notice.
- **`?diagnostics`** — opens the diagnostics viewer directly (even without the rest of `?debug`).
  Excellent on a phone: reload with `?diagnostics` after a crash, then copy or download the JSON.
- **`window.__osrsDiagnostics`** — the same data through the browser console / Safari Web
  Inspector:

  ```js
  __osrsDiagnostics.current;          // this page's session
  __osrsDiagnostics.previous;         // the prior page (clean or crashed)
  __osrsDiagnostics.lastCrash;        // most recent foreground unclean session
  __osrsDiagnostics.crashes;          // last 5 unclean sessions (includes background evictions), newest first
  __osrsDiagnostics.backgroundEvictions; // retained sessions classified background-eviction
  __osrsDiagnostics.exportJson();     // full handoff payload as JSON text
  __osrsDiagnostics.crashDigestJson(); // compact <64 KB digest of the newest crash
  __osrsDiagnostics.copyCrashDigest(); // copy the compact crash digest
  __osrsDiagnostics.copy();           // copy JSON to clipboard
  __osrsDiagnostics.download();       // download osrs-diagnostics-<time>.json
  __osrsDiagnostics.flush();          // write the active snapshot now
  __osrsDiagnostics.clearSavedSessions();
  ```

The viewer has tabs for **Current**, **Previous**, **Last crash**, older retained crashes
(**Crash 2** … **Crash 5**), and **Backgrounded** entries for sessions that ended hidden, plus
buttons for **Copy crash digest**, **Copy JSON**, **Download JSON**, **Flush now** and **Clear saved
sessions**. For a crashed session, **Last actions before crash** shows the breadcrumb ring above
the event log and full history. Inspecting a backgrounded session shows a neutral “Session ended
while backgrounded” note instead of the red “Crash data retained” banner.

## What is recorded

- **Startup timeline** (milliseconds since the page session began): React bootstrap, cache list,
  storage check, cache manifest, renderer selection, worker pool/client creation, cache load stages
  (sparse index/probe/restore/eager/prefetch and full-download fallback), renderer init and
  WebGL/WebGPU details, cache init, login phased-loading phases, game-state transitions, login
  events, renderer ready, and first gameplay scene ready.
- **Event log** with level and elapsed time: console lines (typed text redacted), uncaught errors and
  unhandled rejections with stacks, webgl context lost/restored/creation errors, GPU device lost and
  WebGPU uncaptured errors, visibility/pagehide/pageshow/freeze/resume, online/offline, cache
  progress, renderer switches/resizes, performance policy, long tasks, main-thread hangs (heartbeat
  gaps), slow/stalled frames and web-vitals. Console capture truncates each message to ~500 chars,
  rate-limits `debug`/`log`/`info` floods (and collapses repeated lines), and emits one
  `console-suppressed` summary (`count`, sample first line) when lines are dropped. `warn` and
  `error` are never rate-limited and errors flush immediately.
- **Render samples** once per second: FPS, average/max frame interval, average/max synchronous
  render JS time, counts over 25 ms and 50 ms, JS heap (where exposed), geometry GPU bytes, loaded/
  total texture layers, canvas and scene backing bytes, cache MB with `cacheSparseMB`/`cacheFilesMB`
  split, JS5 in-flight/queued/fetched activity and prefetch state, minimap/world-map image count and
  bytes (minimap PNG blob sizes + world-map tile bytes) plus decoded-image byte estimates
  (`imgDecBytes`, including minimap floor raster dimensions), visible/loaded maps, triangles, draw
  batches, canvas and scene size, and whether the tab was hidden. Byte-level subsystem estimates
  are also reported: `gpuTexBytes` (GPU textures), `gpuFbBytes` (renderbuffers/framebuffer
  attachments), `gpuBufBytes` (non-geometry GPU buffers), `uiLayers`/`uiBytes` (widget/UI textures
  and canvas layers), `audioBytes` (decoded sound/music buffers) and `wasmBytes` (live
  `WebAssembly.Memory` buffers). These are allocation-time estimates from descriptors/pixels on iOS
  WebKit, where `performance.memory` is unavailable — they are not GL driver queries. Summary peaks
  (`maxGeoMB`, `maxCanvasMB`, `maxSceneMB`, `maxTexLoaded`, `maxCacheMB`, `maxCacheSparseMB`,
  `maxCacheFilesMB`, `maxImgCount`, `maxImgDecMB`, `maxGpuTexMB`, `maxGpuFbMB`, `maxGpuBufMB`,
  `maxUiLayers`, `maxUiMB`, `maxAudioMB`, `maxWasmMB`, `maxHeapMB`, …) and one-shot
  `memory-threshold` warnings (including `gpuTexMB`, `gpuFbMB`, `gpuBufMB`, `imgDecMB`, `uiMB`,
  `audioMB`, `wasmMB`) record how large things got before death.
- **Breadcrumb ring** (`crumbs`, up to 60 small entries): phases, game states, login/handshake,
  widgets opened, map milestones (first map, 1/5/10/25/50 loaded), map count changes, first logged-in
  frame, renderer init/switch/resize, memory thresholds, warnings/errors, context loss and
  lifecycle. Named coalesced allocation events also land in crumbs with byte sizes and current
  totals: `geo-alloc`/`geo-free` (map square geometry), `tex-upload`/`tex-resize` (main world
  texture array/GPU atlas), `fb-resize` (framebuffer or canvas/scene target changes), `image-burst`
  (decoded/minimap/world-map images), `cache-growth` (sparse allocated vs cache-file growth plus JS5
  activity), `ui-layer-alloc`, `audio-decode`, `wasm-grow`, handheld `js5-peak` downloads (large, slow,
  concurrent or queued batches) and `console-suppressed`. Routine `js5-batch` events stay in the
  event ring only. Large deltas record immediately; small ones coalesce into the next heartbeat.
  Console spam cannot evict crumbs.
- **Environment snapshot**: user agent/platform, standalone/PWA, touch points, DPR, screen and
  viewport (including visual viewport), cores/device memory, JS heap limit when exposed, cache
  revision, renderer, GPU/WebGL vendor+renderer/context attributes/limits/extensions or WebGPU
  adapter info and limits, and the resolved performance policy (preset, scene scale, FPS limit, draw
  distance, workers, cache modes).
- **Browser timings**: navigation breakdown (DNS/connect/request/response/DOM/load), paint timings,
  slowest resources with transfer sizes, and web-vitals (LCP/INP/CLS/FCP/TTFB).

## Crash retention model

Storage keys are under `osrs.mobilediag.v1.*` in `localStorage`:

- `active` — the current session snapshot (trimmed to ~400 KB; falls back to smaller snapshots if
  quota is tight).
- `heartbeat` — a tiny per-second liveness record (`id`, `at`, `elapsed`, state/fps plus the latest
  memory/resource proxies such as `heapMB`, `geoMB`, `texMB`, `fbMB`, `wasmMB`, `texLoaded`,
  `canvasMB`, `maps`, `cacheMB`/`cacheSparseMB`/`cacheFilesMB`, `imgCount`/`imgDecMB`,
  `js5InFlight`/`js5FetchedBytes`, `prefetchActive`/`prefetchRemainingBytes`, `uiMB`, `audioMB`).
  It also records `hidden`, `visibilityState`, `hiddenSince` and `lastVisibleAt`. If the page is
  killed by the OS/browser, the last heartbeat shows how far it got, how big things were and how
  long it was silent.
- `previous` — the session from the prior page (clean or unclean).
- `crashes` — a ring of up to 5 unclean sessions, newest first. A new crash never erases the older
  ones until the ring is full; each snapshot is trimmed and the oldest is dropped first if storage
  is tight. Quota failures retry with compact crash digests rather than deleting the ring, and a
  failed write never erases an older `crashes` key. The legacy single `lastCrash` key is migrated on
  first load.
- `lastDigest` — a tiny (< ~32 KB) digest of the live session rewritten every heartbeat and
  milestone. If the full active snapshot is missing or was trimmed under quota pressure, recovery
  uses this digest (merging its crumbs, phases, events and samples).

A session is marked **ended cleanly** on `pagehide` (navigation/reload/close). If the next load finds
an active session with `ended: false`, it is flagged in `recovery` with `reason:
"unclean-shutdown"`, its last heartbeat and silent time, added to the front of `crashes` and shown
in the viewer. `recovery.classification` separates `foreground-unclean` from `background-eviction`:
if the heartbeat says the page was `hidden` (and/or the session was hidden before the last
heartbeat and stayed silent for a long time — e.g. hidden at +7.9 s, last heartbeat +11.7 s,
silent 352 s), it is a background eviction, not a crash. Background evictions remain inspectable in
`crashes[]` (and `backgroundEvictions`) for diagnostics, but `lastCrash`, the default crash digest,
and the red “Crash data retained” banner skip them and show a neutral backgrounded note instead.
`pageshow` restores a bfcache session (`session-resume`). Main-thread stalls longer than 2 s
are logged as `hang` events while the page is still running; frame gaps and long tasks are recorded
separately. If `localStorage` is blocked or full, recording continues in memory and the summary marks
`persisted: false` without breaking startup.

## Handoff format and limits

`exportJson()` returns:

```json
{
  "exportedAt": "2026-12-18T...",
  "current": { "v": 1, "id": "...", "startedAt": 0, "env": {}, "phases": [], "events": [], "samples": [], "summary": {}, "heartbeat": {} },
  "previous": { "...": "same shape" },
  "crashes": [
    { "v": 1, "id": "...", "recovery": { "detectedAt": 0, "reason": "unclean-shutdown", "classification": "foreground-unclean", "lastHeartbeatAt": 0, "lastElapsedMs": 0, "silentMs": 0 } }
  ]
}
```

`crashDigestJson(sessionId?)` returns the compact handout subset of the selected session (newest
foreground crash by default; background evictions are skipped unless selected by id/UI): `id`,
`env`, `recovery`, `summary` (including the new byte peaks), `phases`, `crumbs` (including named
allocation events), the last ~60 events, the last ~15 samples (with GPU/decoded/UI/audio/WASM/cache
bytes) and the heartbeat, pretty-printed to fit under ~64 KB for pasting into chat.

In-memory caps keep mobile storage and per-frame cost bounded: 1,500 events, 360 render samples, 120
phases and 60 crumbs; messages are capped at 2,000 characters and each kept snapshot is trimmed to
fit the storage budget, dropping the oldest entries first. Everything stays on the device — nothing
is uploaded. Copy/download the JSON or compact digest and attach it to the bug report or handoff
yourself.

## Adding instrumentation

Use the small helpers in `client/game/diagnostics/mobileDiagnostics.ts`:

```ts
import { diagAllocation, diagMark, diagPhase, diagEnv, diagFlush } from "./diagnostics/mobileDiagnostics";

const done = diagPhase("my-startup-step");   // timed phase in the startup timeline
done("detail / bytes / renderer");
diagMark("my-event", "what happened", { id: 42 }, "info"); // info|warn|error
diagEnv({ myFact: "value" });                 // environment snapshot field
diagAllocation("geo-alloc", bytes, `map ${mapX},${mapY} +${mb.toFixed(1)}MB`, { mapX, mapY, bytes }, {
    immediateBytes: 2 * 1_048_576,
    immediateTotal: 4 * 1_048_576,
}); // named allocation crumb; large jumps flush now, small ones coalesce per heartbeat
diagFlush();                                  // persist immediately (use on crash-risk paths)
```

The automatic `UiScaleDiagnostic` login dump (`__uiDiag.dump()/testScales()/large()`) is disabled;
`__uiDiag` is still installed for manual calls, and the auto-dump runs only with `?uidiag=1`.

Regression coverage is in `client/tests/mobile-diagnostics.test.ts`,
`client/tests/mobile-diagnostics-crash-exposure.test.ts`,
`client/tests/mobile-diagnostics-gpu.test.ts`, `client/tests/mobile-diagnostics-memory.test.ts`
and `client/tests/mobile-diagnostics-round2.test.ts` (GPU tracker accounting, extended resource
proxies/peaks/thresholds, named allocation crumbs, console flood limits, background-eviction
classification, compact crash digest, `lastDigest` fallback and quota degradation).
