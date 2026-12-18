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
  __osrsDiagnostics.lastCrash;        // most recent uncleanly-ended session
  __osrsDiagnostics.crashes;          // last 5 crashes, newest first
  __osrsDiagnostics.exportJson();     // full handoff payload as JSON text
  __osrsDiagnostics.crashDigestJson(); // compact <64 KB digest of the newest crash
  __osrsDiagnostics.copyCrashDigest(); // copy the compact crash digest
  __osrsDiagnostics.copy();           // copy JSON to clipboard
  __osrsDiagnostics.download();       // download osrs-diagnostics-<time>.json
  __osrsDiagnostics.flush();          // write the active snapshot now
  __osrsDiagnostics.clearSavedSessions();
  ```

The viewer has tabs for **Current**, **Previous**, **Last crash** and older retained crashes
(**Crash 2** … **Crash 5**), plus buttons for **Copy crash digest**, **Copy JSON**,
**Download JSON**, **Flush now** and **Clear saved sessions**. For a crashed session, **Last
actions before crash** shows the breadcrumb ring above the event log and full history.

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
  gaps), slow/stalled frames and web-vitals.
- **Render samples** once per second: FPS, average/max frame interval, average/max synchronous
  render JS time, counts over 25 ms and 50 ms, JS heap (where exposed), geometry GPU bytes, loaded/
  total texture layers, canvas and scene backing bytes, cache MB, minimap/world-map image count and
  bytes, visible/loaded maps, triangles, draw batches, canvas and scene size, and whether the tab was
  hidden. These proxies work on iOS WebKit where `performance.memory` is unavailable. Summary peaks
  (`maxGeoMB`, `maxCanvasMB`, `maxSceneMB`, `maxTexLoaded`, `maxCacheMB`, `maxImgCount`,
  `maxHeapMB`, …) and one-shot `memory-threshold` warnings record how large things got before death.
- **Breadcrumb ring** (`crumbs`, up to 60 small entries): phases, game states, login/handshake,
  widgets opened, map milestones (first map, 1/5/10/25/50 loaded), map count changes, first logged-in
  frame, renderer init/switch/resize, memory thresholds, warnings/errors, context loss and
  lifecycle. Console spam cannot evict crumbs.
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
  memory/resource proxies such as `heapMB`, `geoMB`, `texLoaded`, `canvasMB`, `maps`, `cacheMB`,
  `imgCount`). If the page is killed by the OS/browser, the last heartbeat shows how far it got,
  how big things were and how long it was silent.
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
in the viewer. `pageshow` restores a bfcache session (`session-resume`). Main-thread stalls longer than 2 s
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
    { "v": 1, "id": "...", "recovery": { "detectedAt": 0, "reason": "unclean-shutdown", "lastHeartbeatAt": 0, "lastElapsedMs": 0, "silentMs": 0 } }
  ]
}
```

`crashDigestJson(sessionId?)` returns the compact handoff subset of the selected session (newest
crash by default): `id`, `env`, `recovery`, `summary`, `phases`, `crumbs`, the last ~60 events, the
last ~15 samples and the heartbeat, pretty-printed to fit under ~64 KB for pasting into chat.

In-memory caps keep mobile storage and per-frame cost bounded: 1,500 events, 360 render samples, 120
phases and 60 crumbs; messages are capped at 2,000 characters and each kept snapshot is trimmed to
fit the storage budget, dropping the oldest entries first. Everything stays on the device — nothing
is uploaded. Copy/download the JSON or compact digest and attach it to the bug report or handoff
yourself.

## Adding instrumentation

Use the small helpers in `client/game/diagnostics/mobileDiagnostics.ts`:

```ts
import { diagMark, diagPhase, diagEnv, diagFlush } from "./diagnostics/mobileDiagnostics";

const done = diagPhase("my-startup-step");   // timed phase in the startup timeline
done("detail / bytes / renderer");
diagMark("my-event", "what happened", { id: 42 }, "info"); // info|warn|error
diagEnv({ myFact: "value" });                 // environment snapshot field
diagFlush();                                  // persist immediately (use on crash-risk paths)
```

Regression coverage is in `client/tests/mobile-diagnostics.test.ts` and
`client/tests/mobile-diagnostics-crash-exposure.test.ts` (resource proxies, crumbs, threshold
alarms, compact crash digest, `lastDigest` fallback and quota degradation).
