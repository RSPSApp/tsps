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
  __osrsDiagnostics.copy();           // copy JSON to clipboard
  __osrsDiagnostics.download();       // download osrs-diagnostics-<time>.json
  __osrsDiagnostics.flush();          // write the active snapshot now
  __osrsDiagnostics.clearSavedSessions();
  ```

The viewer has tabs for **Current**, **Previous**, **Last crash** and older retained crashes
(**Crash 2** … **Crash 5**), plus buttons for **Copy JSON**, **Download JSON**, **Flush now** and
**Clear saved sessions**.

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
  render JS time, counts over 25 ms and 50 ms, JS heap (where exposed), visible/loaded maps,
  triangles, draw batches, canvas and scene backing size, and whether the tab was hidden. This is
  the “how the game actually rendered on this phone” record.
- **Environment snapshot**: user agent/platform, standalone/PWA, touch points, DPR, screen and
  viewport (including visual viewport), cores/device memory, cache revision, renderer, GPU/WebGL
  vendor+renderer or WebGPU adapter info, and the resolved performance policy (preset, scene scale,
  FPS limit, draw distance, workers, cache modes).
- **Browser timings**: navigation breakdown (DNS/connect/request/response/DOM/load), paint timings,
  slowest resources with transfer sizes, and web-vitals (LCP/INP/CLS/FCP/TTFB).

## Crash retention model

Storage keys are under `osrs.mobilediag.v1.*` in `localStorage`:

- `active` — the current session snapshot (trimmed to ~400 KB; falls back to smaller snapshots if
  quota is tight).
- `heartbeat` — a tiny per-second `{ id, at, elapsed, fps, heapMB, state }` liveness record. If the
  page is killed by the OS/browser, the last heartbeat shows how far it got and how long it was
  silent.
- `previous` — the session from the prior page (clean or unclean).
- `crashes` — a ring of up to 5 unclean sessions, newest first. A new crash never erases the older
  ones until the ring is full; each snapshot is trimmed and the oldest is dropped first if storage
  is tight. The legacy single `lastCrash` key is migrated on first load.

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

In-memory caps keep mobile storage and per-frame cost bounded: 1,500 events, 360 render samples and
120 phases; messages are capped at 2,000 characters and each kept snapshot is trimmed to fit the
storage budget, dropping the oldest entries first. Everything stays on the device — nothing is
uploaded. Copy/download the JSON and attach it to the bug report or handoff yourself.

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

Regression coverage is in `client/tests/mobile-diagnostics.test.ts`.
