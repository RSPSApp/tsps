# Mobile rendering foundation — plan

Status: **plan only**. This branch changes documentation; it does not change the client or
server runtime. Date: 10 December 2026 (revised the same day after review).

The goal is a rendering foundation that scales from a 2 GB Android Go phone to a flagship
tablet and a discrete-GPU desktop, keeps the UI sharp, and stays inside measured CPU, GPU,
memory, power and bandwidth ceilings. The existing renderers stay: WebGL2/PicoGL remains the
compatibility path, WebGPU becomes the preferred path where it is available, and both consume
the same device profile, presets, budgets and frame plan.

The most important conclusion is that the client does not need a new renderer from scratch.
It needs one **policy and resource layer** above the two existing backends, plus a small number
of backend fixes that make the two behave the same. Today the WebGL path has most of the
mobile controls and the WebGPU path has almost none of them.

---

## 1. What exists today

### 1.1 Strengths to keep

- The game is already backend-neutral at the data level: map squares, textures, actor data
  and draw ranges are built on the CPU and uploaded by either backend
  (`client/render/loader/`, `client/render/webgpu/`).
- Map loading, scene packing, minimap images and world-map tiles already run in workers
  (`client/game/worker/`, `RenderDataWorkerPool`, `RenderDataWorker`).
- The HUD already does partial redraws and an fps/size cache (`WidgetsOverlay`,
  `docs/client-performance-2026-11-16.md`).
- There is an Auto tier based on device facts plus a real WebGL fill-rate probe
  (`client/game/performance/PerformancePolicy.ts`).
- The server already keeps a bounded actor view: 15 tiles for players and NPCs by default,
  at most 255 local players and 255 local NPCs (`server/.../game/World.ts`,
  `server/.../game/entity/impl/player/Player.ts`).
- The server already has per-tick and network instrumentation (`ServerPerf`, `[network-perf]`).

### 1.2 The core gap

The client has **device facts**, but not a **device profile**. It has **presets**, but they are
coarse and split across two renderers. It has **cache limits**, but no aggregate resource
ledger. It has **adaptive code**, but most of it is local to one optional plugin.

The result is visible in the code:

| Area | Current behaviour | Where |
| --- | --- | --- |
| Auto on a handheld | Always `low` / `auto-mobile`, regardless of SoC, GPU or RAM | `resolveAutoTier`, `buildPolicy` in `PerformancePolicy.ts` |
| Preset count | Auto, Low, Medium, High; no Minimum or Ultra, no mobile mid/high class | `PerformanceMode` in `PerformanceConfig.ts` |
| WebGPU scene scale | Only the 117 HD path can scale; the normal WebGPU path always uses scale 1 | `WebGPURenderer.render`, `resolveHdResolutionScale` |
| WebGPU scene-resolution setting | Disabled with a "follow-up" reason | `PerformanceConfig.sceneResolution.disabled` |
| MSAA on a phone | `High` asks for 4 samples and handheld caps do not lower it | `presetValues("high")`, `buildPolicy` handheld caps |
| Worker cache budget | The same byte limit is sent to every worker, so total = workers × limit | `getWorkerPerformancePolicy`, `RenderDataWorker.setPerformancePolicy` |
| Texture atlas | Up to `MAX_TEXTURES = 1024` layers at 128×128; no memory budget | `render/render/constants.ts`, `WorldResources`, `initTextureArray` |
| Map/geometry ceiling | Map count is capped; GPU/CPU bytes per square are not | `MapManager.setMaxResidentMaps`, `RenderStats.geometryGpuBytes` |
| Adaptive quality | `resolveNextEffectiveRenderDistanceTiles` accepts `mobilePressure` but nothing computes it; only Distant World has a real controller | `RenderDistancePolicy.ts`, `DistantWorldPerformance.ts` |
| HUD on WebGPU | Widgets render in a separate WebGL2 canvas and are copied into a 2D canvas | `WidgetsOverlay.presentOverlayCanvas` |
| Server tailoring | Actor view distance is global; the server does not know the client's tier or draw distance | `World.updateLocalPlayers/updateLocalNpcs`, `PlayerSession.flushClient` |

### 1.3 Priority

| Priority | Work | Why it comes first |
| --- | --- | --- |
| P0 | Device profile, Minimum/Ultra presets, MSAA-by-budget, WebGPU scene scale, aggregate ledger | These are the cases that can crash a phone or leave a flagship on the 2 GB preset |
| P1 | Quality governor, worker total budget, texture-atlas ceiling, HUD compositor | These deliver sustained frame time and memory safety after the hard limits exist |
| P2 | Server capability handshake, interest/bandwidth budget, PVS/minimap/route offload | These reduce work and bandwidth, but need a measured baseline and protocol care |

### 1.4 Measurements already in the repo

The existing performance work gives us a trustworthy starting point and a test harness:

- `docs/client-performance-2026-11-16.md`: at 4× CPU throttle with 150 players, render CPU
  mean fell 30.4 → 13.6 ms, HUD 18.9 → 3.3 ms, allocation 36.8 → 20.0 MB/s and mobile FPS
  rose from ~25 to 29.5. Desktop idle render CPU fell 4.43 → 1.88 ms.
- `docs/client-performance-2026-11-01.md`: full HUD repaints went from 205 in an 8 s window to
  0; HUD draw at 4× throttle fell 6.13 → 1.57 ms.
- `docs/client-performance-2026-10-23.md`: camera turning at 6× CPU slowdown improved from
  24.59 → 7.04 ms render CPU; draw submissions fell 543.87 → 228.73 per frame.
- The mobile browser cases still leave CS2 `onTimer` scripts, actor packing, widget-root
  layout, `getCanvasCssSize`, and an open context menu on the main thread.

These numbers are desktop headless Chrome stress cases. They are useful for comparing changes,
not for claiming a physical phone's frame rate.

### 1.5 Memory arithmetic that motivates the ceilings

Current hard limits do not add up to a safe phone:

- **Scene targets.** A 1080×2400 phone at DPR 2 is 2.6 MP. With RGBA8 colour plus a 4-byte
  depth buffer, native size is ~20 MiB. Four-sample MSAA multiplies the colour and depth
  attachments by four: 2.6 MP × (4 + 4) bytes × 4 samples ≈ 79 MiB, before any resolve or HDR target. The
  current `High` preset asks for 4 samples even on a handheld.
- **A 6 MP canvas** (the handheld pixel cap in `getCanvasResolutionScale`) with 4× MSAA is
  6 MP × 32 bytes ≈ 183 MiB for colour+depth alone, plus a resolve target if one is needed.
- **Texture atlas.** 1024 layers × 128×128 × 4 bytes = 64 MiB raw; with the full mip chain
  about 85 MiB on the GPU, plus a 64 MiB `Uint8Array` while it is uploaded. WebGPU writes a
  white 128×128 slab into every layer at startup.
- **Worker scene caches.** `sceneChunkMaxBytes` is per worker: High on an 8-core desktop is
  4 × 128 MiB = 512 MiB, Medium is 2 × 64 MiB = 128 MiB. A handheld is capped to one worker,
  but the design is wrong for any future multi-worker mobile tier.
- **Map squares.** `setMaxResidentMaps` caps the count (256 hard), but each square's geometry,
  collision and CPU-side height/flag grids are not charged to a byte budget. The touch budget
  is `max(activeGridSize, min(48, warmGridSize))` (`applyMobileMapCacheBudget`), so the 48 is a
  warm-ring cap, not a total one; the active grid can exceed it. The only aggregate is the
  diagnostic `RenderStats.geometryGpuBytes`.

A device with 3–4 GB of shared memory cannot absorb those worst cases. The foundation must
make the worst case impossible, not merely unlikely.

---

## 2. Design principles

1. **One policy layer, two backends.** Presets, caps, distance, LOD, resolution, MSAA and
   budgets are resolved once per frame into a backend-neutral `FramePlan`. Renderers consume
   it; they do not re-implement policy.
2. **Measure, then allocate.** Every byte of GPU/CPU cache is reserved through a ledger.
   Optional work is denied when the budget is full. Hard budgets beat explicit user overrides.
3. **Keep the UI native.** The 3D scene may scale down; the HUD, text, menus and touch targets
   stay at device-pixel resolution. UI quality is not a performance lever.
4. **Adapt in a fixed order.** Resolution first, then effects, then distance/LOD, then actor
   and overlay density, then frame cap. Geometry reloads are the most expensive action, so
   they come late.
5. **Push only cacheable or bounded work to the server.** Never per-frame rendering data.
   Static bakes, visibility metadata, route search and interest management are candidates;
   frame streaming is not.
6. **Never trade gameplay authority for frame rate.** Movement, combat, collision, NPC AI and
   drops stay server-authoritative. The client may render less, not simulate differently.
7. **Degrade gracefully.** Device loss, context loss, OOM and thermal pressure have a defined
   path back to a lower preset, not a black screen.

---

## 3. Target architecture

```
                      ┌──────────────────────────────┐
                      │ DeviceProfile                │
                      │ facts + capabilities + probe │
                      │ + persisted history          │
                      └──────────────┬───────────────┘
                                     │
                      ┌──────────────▼───────────────┐
                      │ PerformancePreset            │
                      │ Minimum … Ultra, Auto        │
                      └──────────────┬───────────────┘
                                     │
        ┌────────────────────────────┼────────────────────────────┐
        │                            │                            │
┌───────▼────────┐          ┌────────▼────────┐          ┌────────▼────────┐
│ ResourceLedger │          │ QualityGovernor │          │ Server          │
│ GPU/CPU/IDB    │◄────────►│ frame-time loop │          │ capabilities +  │
│ reserves bytes │          │ hysteresis       │          │ interest budget │
└───────┬────────┘          └────────┬────────┘          └────────┬────────┘
        │                            │                            │
        └──────────────┬─────────────┴──────────────┬─────────────┘
                       │                            │
              ┌────────▼────────┐          ┌────────▼────────┐
              │ FramePlan       │          │ Telemetry       │
              │ immutable frame │          │ local + opt-in  │
              │ knobs           │          │ snapshots       │
              └────────┬────────┘          └─────────────────┘
                       │
        ┌──────────────┴──────────────┐
        │                             │
┌───────▼────────┐            ┌───────▼────────┐
│ WebGL backend  │            │ WebGPU backend │
│ PicoGL          │            │ WGSL           │
└───────┬────────┘            └───────┬────────┘
        │                             │
┌───────▼─────────────────────────────▼────────┐
│ MapManager · RenderDataWorkerPool · HUD       │
│ worker budgets, upload budget, dirty rects    │
└───────────────────────────────────────────────┘
```

### 3.1 DeviceProfile

Add a single profile module (proposed `client/game/performance/DeviceProfile.ts`) that answers
"what is this device and what can it do?" once per session, and refreshes the cheap facts on
rotation/resume.

**Facts**

- platform family: iOS/iPadOS, Android, desktop, standalone PWA;
- viewport CSS size, visual viewport, DPR, physical pixels, refresh rate estimate;
- `hardwareConcurrency`, `deviceMemory` when present;
- JS heap usage/limit when `performance.memory` is exposed (Chromium only), used as a trend,
  not as a precise budget;
- pointer type (coarse/fine), touch points, hover capability;
- battery/charging state when the Battery Status API exists;
- safe-area insets and orientation.

**Capabilities**

- WebGL2 limits: `MAX_TEXTURE_SIZE`, `MAX_ARRAY_TEXTURE_LAYERS`, `MAX_SAMPLES`,
  `MAX_RENDERBUFFER_SIZE`, anisotropy, compressed-texture formats;
- WebGPU limits: `maxTextureDimension2D`, `maxTextureArrayLayers`, `maxBufferSize`,
  `maxStorageBufferBindingSize`, `maxSampledTexturesPerShaderStage`, `maxBindGroups`;
- `timestamp-query` (WebGPU) and `EXT_disjoint_timer_query_webgl2` (WebGL);
- `navigator.gpu` adapter info when exposed, used only for diagnostics and probe selection,
  never as the sole tier decision;
- `navigator.storage.estimate()` quota.

**Probe**

Keep the existing fixed workload, but make it representative and non-blocking:

- run it after the first frame, in a worker with `OffscreenCanvas` where available, so startup
  does not stall;
- measure fill rate at a size close to the current canvas (capped), plus a texture-sampling
  band and a simple vertex/instance band;
- do a short WebGPU timing pass when `timestamp-query` is available; otherwise use a readback
  fence;
- cache the result by a stable signature that excludes volatile fields (not the full UA) and
  bump the cache version when the classifier changes.

**History**

Persist a small per-signature record: chosen tier, observed p50/p95 frame time, scene scale,
GPU time, context-loss count, and whether the device survived a 30-minute session. On the next
visit, start at the proven tier instead of re-learning from scratch. A "Re-detect" action
clears both the probe and the history.

History written only at the end of a good session never sees the sessions that were killed.
Write a "session in progress" marker at startup and on resume, and clear it on clean exit or
backgrounding (`pagehide`, `visibilitychange` to hidden). A leftover marker is a hint, not proof
of a crash: start the next session one tier lower. Keep markers per tab so two open tabs do not
read each other as failures.

### 3.2 Presets

Keep the existing `Low`, `Medium`, `High` values for migration and add `Minimum` and `Ultra`.
Rename `Medium` in the UI to **Balanced** if desired, without changing the stored value.

| Preset | Target devices | Scene scale | Scene pixel ceiling | DPR cap | MSAA | Draw / LOD (tiles) | FPS | Workers | Map squares | Worker cache total | Texture layers | HUD Hz | HD default |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Minimum | 2 GB Android Go, old iPhone/tablet, weak WebGL | 0.35–0.50 | 0.7 MP | 1.25 | 0 | 8 / 6 | 30 | 1 | 32 | 16 MiB | 128 | 20 | off |
| Low | budget phones, older iPads, low-end laptops | 0.50–0.65 | 1.2 MP | 1.5 | 0 | 12 / 8 | 30 | 1 | 48 | 24 MiB | 192 | 25 | off |
| Medium (Balanced) | mainstream phones, thin laptops | 0.65–0.85 | 2.2 MP | 2 | 0 | 20 / 14 | 30 or 60 | 2 | 96 | 48 MiB | 256 | 30 | off |
| High | flagship phones/tablets, gaming laptops | 0.85–1.00 | 4.0 MP | 2 | 2 | 40 / 24 | 60 | 3 | 160 | 96 MiB | 512 | uncapped | optional |
| Ultra | discrete-GPU desktop | 1.00–1.25 | 10 MP | 3 | 4 | 90 / 90 (HD 160) | 120/240 | 4 | 256 | 192 MiB | 1024 | uncapped | on |

Notes:

- The ranges are starting points, not promises. The governor moves inside the range; the
  budget can force the lower end. Telemetry from phase 0 replaces the guesses.
- `High` on a phone is allowed, but the hard memory budget wins: 2× MSAA at 4 MP is
  ~61 MiB of colour+depth before other resources, so a 4 GB phone may only be offered
  Medium.
- Frame caps must divide the display refresh rate, or pacing is uneven. Medium uses 30 on a
  60 Hz screen (60 only with proven headroom) and may use 45 on 90 Hz.
- `Ultra` is never selected by Auto on a handheld. It may be selected explicitly, still under
  the handheld hard ceilings.
- Draw/LOD are the caps applied to the plugin/client values, as today. An explicit user value
  may request more, but the budget and thermal governor can still reduce the effective value.

**Startup and cache policy**

- Minimum/Low: no full `dat2` preload, no restore/prefetch of unrelated squares, and a small
  IndexedDB map cache. Build visible squares first.
- Medium: restore and prefetch are allowed after visible geometry is ready; still no full
  `dat2`.
- High/Ultra: full `dat2`, restore and prefetch are allowed on desktop. A handheld keeps the
  no-full-`dat2` rule even on High.
- A handheld never allocates the desktop prefetch window; the warm ring is bounded by the
  ledger and the reachable map budget.
- Cold-start shader compilation is part of the load budget: precompile only the active preset's
  variants, and show the existing loading screen until the world pass is ready.

**Auto rule**

1. Build the profile from facts and capabilities.
2. Estimate a class from RAM/cores only as a prior. `deviceMemory` is coarse, bucketed and
   absent in Safari and Firefox, so do not depend on a 6 GB class: `<= 2 GB` → Minimum,
   `4 GB` → Low, `>= 8 GB` → Medium or higher as the probe decides. When it is absent, the
   probe and history carry the decision.
3. Run the probe if the profile is not known from history.
4. On handhelds, cap Auto at High unless the probe and history prove sustained High.
5. If the browser hides memory and cores, start at Low/Medium and let the governor move up
   after a stable window.
6. Persist the result; expose "Reset to Auto" as the re-detect action.

This replaces the current `handheld → low` shortcut while keeping the safe default for unknown
devices.

### 3.3 ResourceLedger

The ledger is the only way optional GPU/CPU resources are allocated.

**Reservation API (proposed)**

```ts
type ResourceKind =
  | "sceneTargets" | "textures" | "geometry" | "actorGeometry"
  | "uiTextures" | "staging" | "workerCache" | "idbCache" | "audio";

interface ResourceLedger {
  reserve(owner: string, kind: ResourceKind, bytes: number): Reservation | undefined;
  release(reservation: Reservation): void;
  usage(kind: ResourceKind): { used: number; ceiling: number };
  pressure(): "ok" | "soft" | "hard";
  snapshot(): ResourceSnapshot;
}
```

**Rules**

- A hard reservation fails rather than overcommitting. Callers must have a fallback (smaller
  atlas, no MSAA, skip prefetch, evict an offscreen map).
- At 85% of a ceiling, mark soft pressure and start eviction; at 100%, mark hard pressure and
  deny optional work.
- Each kind of pressure has its own eviction order, because freeing storage does not free GPU
  or heap memory:
  - GPU: unused texture layers → offscreen map GPU buffers → HUD text/model textures;
  - CPU/heap: offscreen decoded geometry → worker scene caches → HUD caches → audio buffers;
  - storage quota: IDB map cache.
- Never evict the player's current map square, the HUD's live
  font atlas, or an actor on screen.
- Charge `sceneChunkMaxBytes` **once** and divide it among workers; do not give every worker
  the full total.
- Charge WebGPU textures with their format and mip chain; charge WebGL renderbuffers and
  texture arrays from their known dimensions. Where the API cannot report usage, the ledger is
  the source of truth and must be tested against measured process memory.
- Charge IndexedDB against `min(ownCeiling, storageQuota * 0.10)` so a phone with a small quota
  does not lose the cache to quota errors.
- Expose the snapshot to `RenderStatsOverlay`, the debug console and the bug-report
  diagnostics.

**Initial ceilings**

These are deliberately conservative and will be calibrated in phase 0. They are totals, not
per-worker/per-map values.

| Ceiling | Minimum | Low | Medium | High | Ultra |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPU memory (targets + textures + geometry + staging) | 64 MiB | 96 MiB | 160 MiB | 256 MiB | 512 MiB |
| CPU render/cache memory (workers + decoded geometry + HUD caches) | 48 MiB | 72 MiB | 128 MiB | 224 MiB | 384 MiB |
| IndexedDB map cache | 32 MiB | 64 MiB | 128 MiB | 256 MiB | 512 MiB |
| JS heap soft target (evict/GC pressure signal) | 128 MiB | 192 MiB | 256 MiB | 384 MiB | 512 MiB |
| Worker scene-chunk cache (total) | 16 MiB | 24 MiB | 48 MiB | 96 MiB | 192 MiB |
| Texture layers | 128 | 192 | 256 | 512 | 1024 |
| Scene pixels | 0.7 MP | 1.2 MP | 2.2 MP | 4.0 MP | 10 MP |
| Draw calls per frame (target) | 350 | 500 | 800 | 1200 | 2500 |
| Triangles per frame (target) | 250k | 500k | 1M | 2M | 5M |
| Server sync budget (per client, target) | 16 KiB/s | 24 KiB/s | 40 KiB/s | 64 KiB/s | best effort |

The server budget is a goal for phase 8, not a current measurement. Because position updates are
not culled, the low-tier figures may be unreachable; revise them from the crowd test rather than
widening what is dropped. It must be based on the
existing `[network-perf]` counters and a real crowd test before it is enforced.

### 3.4 FramePlan

Once per frame, resolve an immutable plan:

```ts
interface FramePlan {
  sceneScale: number;
  sceneWidth: number;
  sceneHeight: number;
  msaaSamples: number;
  drawDistance: number;
  lodDistance: number;
  actorDistance: number;
  maxAnimatedActors: number;
  maxOverheadEntries: number;
  hudMaxHz: number;
  textureFilter: "nearest" | "bilinear" | "trilinear";
  fxaa: boolean;
  fogDepth: number;
  colorBanding: number;
  fpsLimit: number;
  qualityLevel: "minimum" | "low" | "medium" | "high" | "ultra";
  reason: string; // why the values changed
}
```

Both `WebGLOsrsRenderer.resolveEffectiveRenderDistanceTiles/Lod` and
`render/webgpu/frameConfig.resolveWebGPURenderDistance/Lod` should read this plan. The duplicate
policy code is deleted or reduced to backend-specific conversion. This also fixes the current
situation where a new setting has to be added twice.

### 3.5 QualityGovernor

One controller in `client/game/performance/QualityGovernor.ts` owns runtime adaptation. Distant
World becomes a consumer, not a separate controller.

**Inputs**

- rolling frame intervals: p50, p95, p99 over 1 s and 5 s windows;
- GPU time if available;
- long tasks (`PerformanceObserver("longtask")`) and main-thread busy time;
- ledger pressure and JS heap trend;
- `document.hidden`, focus, battery/charging, `device.lost`/`webglcontextlost`;
- user input activity (camera drag, combat, menu open) so a scene-load spike is not treated as
  sustained load.

**Actuation ladder**

1. Dynamic scene resolution: ±5–10% steps, floor/ceiling from the preset.
2. Effects: FXAA, anisotropy, mip bias, water/HD extras.
3. Draw distance and LOD threshold.
4. Actor animation density, overhead text/health-bar entries, ground-item labels.
5. HUD redraw cadence and overlay work.
6. FPS cap (only after the above; never below the preset floor without an emergency).

**Rules**

- Reduce after ~1 s of frame intervals more than 10% above the target.
- Recover on **work time** (main-thread render time and GPU time), not frame intervals: vsync
  and the FPS cap hold intervals at or above the target even when the device is nearly idle.
  Recover after ~3 s of work time below 80% of the frame budget. Without GPU timing, try one
  step up, revert if frames are missed, and back off before trying again.
- One step per 500 ms; hysteresis prevents oscillation.
- Treat a sustained 30 s window at the target cap as the thermal budget: if p95 rises while
  the scene is unchanged, lower the preset one step even if the instantaneous frame is fast.
- `shouldPauseAdaptiveQuality` (scene not ready, background, power saving) pauses actuation but
  keeps sampling.
- On rotation/resume, enter `observe` for 1 s instead of immediately changing quality.
- Persist the sustained result in the device history.
- Emergency path: hard budget exceeded, repeated context loss, or a long-task storm →
  drop one preset, clear optional caches, and only then consider a reload.

### 3.6 Backend-neutral render targets

The WebGPU backend must get the same resolution control as WebGL:

- Compute `sceneWidth/Height` from the **canvas** pixels, the plan's `sceneScale`, the scene
  pixel ceiling, and the device `maxTextureDimension2D`.
- Render the world into that target; composite/upscale into the canvas with a cheap
  bilinear/FSR-style pass. Keep UI in its own native-resolution layer.
- Support scale < 0.5, because the current `Math.max(0.5, …)` floor in
  `getSceneResolutionScale` is too high for a Minimum device.
- Apply the same rule with and without 117 HD. Today WebGPU's scale is conditional on
  `hd && useHdrTarget && loggedIn`; that condition must go.
- Reallocate only on a meaningful size change (hysteresis, e.g., >2% or one step) to avoid
  target churn every frame.
- Keep depth discarded after the world pass unless an extension needs it.

Acceptance: `?renderer=webgl` and `?renderer=webgpu` show the same draw distance, LOD and
scene scale for the same preset and device; a screenshot/readback comparison at 0.5, 0.75 and
1.0 shows the same UI sharpness and no scene stretching.

### 3.7 GPU pipeline work

**Targets and MSAA**

- Choose MSAA from the preset *and* the budget:
  `samples = maxSupported while (color+depth)*samples <= sceneTargetBudget`.
- On handhelds, default to 0; allow 2 only on High and only if the budget fits; never 4.
- Prefer a single-sample target plus FXAA/upscale over 4× MSAA on fill-rate-bound phones.
- Reuse depth; discard when no extension reads it.

**Textures**

- Cap the world texture array by the preset layer ceiling and the device
  `MAX_ARRAY_TEXTURE_LAYERS`/`maxTextureArrayLayers`; log and fall back instead of failing.
- Before implementing the cap or eviction, check how texture IDs map to array layers. If the ID
  is the layer index, both need a remap table through geometry packing or the shaders, in both
  backends. Size that work first; it may need its own PR.
- Charge the atlas to the ledger before allocation.
- Do not clear every layer with a full 128×128 write at startup. Use a single white layer plus
  a shader fallback, or a render-pass clear, and upload only layers that exist.
- Load layers lazily; prefetch only the current/next map square set. Evict layers not used by
  resident map squares under pressure.
- Evaluate mobile compressed formats (ASTC/ETC2/BC) behind a visual-diff gate. Keep RGBA8 as the
  default until parity is proven.

**Draw work**

- Batch static locs by material/texture within a map square; extend instancing where the same
  model repeats.
- Keep the existing frustum, distance, roof and LOD culling; add conservative precomputed
  visibility hints only after a visual-diff test (phase 9).
- Avoid per-draw closures/descriptors; reuse command buffers and uniform rings.
- Precompile the preset's shader variants with `createRenderPipelineAsync`; keep the variant
  matrix small (Minimum/Low can share a simplified shader).
- Add WebGPU timestamp queries where supported and feed the governor; keep the WebGL timer.

**Presentation**

- Composite the world and UI in one backend where practical. On WebGPU, stop copying the
  widget WebGL canvas into a 2D canvas every dirty pass; draw the UI texture in the screen pass
  or keep a single overlay layer with explicit damage.
- Keep UI at native DPR, but do not allocate a full native DPR overlay when the device budget
  is tight; use the existing `min(dpr, 2)` cap and the mobile UI scale.

### 3.8 CPU and worker foundation

**Worker pool**

- Size from the preset, but cap by total worker-cache budget, not just cores:
  `workers = min(presetWorkers, floor(workerCacheBudget / perWorkerFloor))`.
- Divide `sceneChunkMaxBytes` by the worker count. The total is the ledger's
  `workerCache` reservation.
- Keep the SharedArrayBuffer rule: no sharing → one worker, as today.
- Priorities: visible/current square first, then warm ring, then prefetch. Cancel stale work
  on scene change. Keep the current sparse-retry behavior.
- Add an upload budget per frame (bytes and milliseconds) so a large map square does not
  create a long frame. Queue uploads and use `MapGeometryUpload`'s step model.
- Time-slice worker responses and main-thread callbacks with a deadline; on Minimum, use
  smaller slices and defer non-visible work.

**Main thread**

- Bound CS2 `onTimer` work per frame; defer non-visible roots. Keep OSRS parity where it is
  observable, but do not run invisible timers at full rate.
- Keep `computeWidgetRoots` and `getGameContext` allocation caches; measure them per frame.
- Move remaining per-frame actor pose/mesh construction to workers where the output is
  deterministic; keep the GPU pose path for WebGPU.
- Coalesce touch/pointer moves; never run React state updates per pointer event.
- Cap audio voices and suspend scheduling while the audio context is suspended or the tab is
  hidden; audio must not keep the main thread awake during a hang.
- Add an allocation budget test (MB/s) around the render loop, using the existing profiler.

### 3.9 HUD/UI

- Keep partial redraws and `coverage()`; add a per-frame dirty-rect budget and a minimum redraw
  interval from the preset.
- Cache layout, font atlases, item icons and model renders; evict under ledger pressure.
- Close the remaining full-pass holes: a tooltip that follows the mouse and an open context
  menu. Both should declare coverage or be composited as their own layer.
- On WebGPU, avoid the WebGL2 widget context if possible; otherwise keep the WebGL context but
  present its texture directly in the WebGPU screen pass.
- Validate at DPR 1, 2 and 3, portrait and landscape, with the keyboard open and safe-area
  insets active. UI sharpness is an acceptance criterion.

### 3.10 Server foundation

The server is not asked to render frames. It is asked to do work that is **cacheable,
deterministic, or reduces per-client bandwidth**.

**Capability handshake**

Add a small client-capabilities message at login (versioned, optional):

```
renderer: webgl | webgpu
preset: minimum | low | medium | high | ultra | auto
drawDistance: tiles
maxTextureSize / maxTextureLayers
screenCss / dpr
networkClass: unknown | slow | fast
```

The server uses it only to tailor optional payloads and interest; it never trusts it for
authority. Unknown clients keep today's behavior.

**Interest management**

- Keep the authoritative 15-tile actor view for **every** client. Existence and position
  updates are never culled by tier or draw distance: a ranged PvP opponent who has not attacked
  yet must still be known, and minimap dots must stay.
- Thin or coalesce only cosmetic updates for distant actors; keep interaction-relevant updates
  unchanged.
- The client-side `actorDistance` may reduce animation and 3D detail, but must not remove an
  actor's minimap dot.
- Measure the effect on server tick time and on client missing-actor reports before enabling.

**Bandwidth budget**

- Extend `[network-perf]` to record p50/p95 outbound KiB/s and local actor counts, not just one
  average.
- Add a per-client queue for non-critical packets with a byte cap; drop/coalesce the oldest
  cosmetic effect first. The existing `bufferedAmount` backpressure stays the last resort.
- Never enable per-message deflate as a blanket fix; binary deltas are small and compression
  has its own CPU cost. Test coalescing instead.

**Bandwidth guardrails**

- No new per-tick server → client rendering data. The client may ask for a smaller interest
  set; the server must not stream geometry, draw lists or camera-dependent culling every tick.
- A static bake must be content-addressed, versioned and HTTP-cacheable, and its first-load
  bytes must be compared with the current cold-cache download before it ships. A bake that
  doubles first load is rejected even if it saves CPU.
- A per-session asset must be smaller than the CPU/memory it replaces, or it is not worth the
  bandwidth. Route responses, PVS tables and manifests are in the few-KB range; geometry is the
  exception that needs an explicit cold-load test.
- The server keeps a tick budget: interest tailoring and queue management must leave p95 tick
  time inside the existing 600 ms budget with headroom. If they do not, they stay off.
- Unknown or old clients receive exactly today's packets; the capability handshake is additive
  and versioned.

**Offload catalogue**

| Work | Where it moves | Client saving | Bandwidth effect | Risk / gate |
| --- | --- | --- | --- | --- |
| Visibility/PVS hints per region/plane | Offline bake, small signed asset | Fewer draw calls and map squares | Tiny, cacheable | Visual diff; conservative sets only |
| Minimap/world-map tile images | Offline render, CDN | Worker rasterization and memory | Cacheable image bytes, no per-tick traffic | Pixel diff against current tiles |
| Shortest-path route search | Server plugin using existing collision | No client collision-map download/search worker | Request/response a few KB | Opt-in plugin; latency test |
| Pre-baked map-square geometry/LODs | Offline bake, content-addressed CDN | Model decode + scene packing CPU | First download may grow; HTTP cache makes it one-off | Compare compressed sizes and cold-load time |
| NPC pose/animation metadata | Offline bake / server | CPU posing and cache pressure | Cacheable, small | Visual diff; skip unsupported sequences |
| Asset manifest and immutable URLs | Server/CDN | Re-downloads and cache churn | Lower | Low |

**Not on the table**

- Streaming rendered frames or a remote GPU (cloud gaming) — increases bandwidth by orders of
  magnitude and adds latency.
- Moving movement, combat, collision, NPC AI or drop authority to the client.
- Per-frame draw lists or camera-dependent server culling — latency and bandwidth make it
  worse than local culling.

**Suggested order** (by benefit/risk): PVS metadata → minimap tiles → shortest-path offload →
interest/bandwidth budget → geometry bake experiment. Each is gated by a measured delta; none
ships just because it is architecturally elegant.

### 3.11 Telemetry

Extend the existing `common/debug/PerfSnapshot.ts` and `PerformanceProfiler` rather than
inventing a second format:

- source: platform family, viewport, DPR, renderer, capabilities, preset, profile signature;
- render: scene size, scale, MSAA, draw calls, triangles, GPU bytes by category, texture
  layers, map squares;
- timing: p50/p95/p99 frame, JS, GPU, long tasks, GC if exposed;
- resources: ledger usage/ceiling, evictions, failed reservations, context losses;
- network: sync KiB/s, local actors, queue depth, dropped cosmetic packets;
- server: tick avg/max, top phases, per-client outbound.

Keep it local by default. An opt-in export can be attached to a bug report; do not include the
UA, URL, account name or world address unless the existing bug-report rules allow it.

---

## 4. Implementation phases

Each phase is a separate PR (or a small chain) and leaves the game playable. The order is
chosen so that measurement and safety land before visible quality changes.

### Before phase 0 — Two small fixes (separate PRs)

1. Guard the optional `hdSettings()` call so the focused tests are green (see §9). No behaviour
   change.
2. Stop `High` requesting 4× MSAA on handhelds; use 0 until the ledger can check a budget.
   This is a behaviour change: record the handheld High case before and after. Desktop is
   unchanged.

Exit: the focused tests in §9 pass; handheld High resolves to 0 samples; before/after figures
are recorded.

### Phase 0 — Baseline and guardrails (no behaviour change)

- Wire `PerfSnapshot`/`RenderStats` into a debug export and a `::perf` command.
- Extend `[network-perf]` with p95 and local actor counts.
- Add a headless matrix runner around `client/tests/camera-pan-benchmark.browser.cjs`:
  WebGL/WebGPU × Minimum/Low/Medium/High × DPR 1/2 × CPU 1×/4×, Lumbridge and a crowded
  scene.
- Record baseline: frame p50/p95, GPU time where available, HUD time, draw calls, triangles,
  GPU bytes, heap, sync KiB/s, cold/warm load.

Exit: a checked-in report and a repeatable command; no frame-time regression in the control
case.

### Phase 1 — DeviceProfile and presets v2

- Add capabilities, probe v2, history and the Minimum…Ultra + Auto preset matrix.
- Migrate old config values; keep `lowenddeviceplugin` migration.
- Resolve distance/LOD through a shared `FramePlan` in both renderers.
- Bump the auto-cache signature version; clear stale probe data.

Exit: unit tests for the classification table; same effective distance/LOD in WebGL and
WebGPU; old configs still work; Auto picks at least four distinct profiles across the device
matrix.

### Phase 2 — ResourceLedger and hard ceilings

- First, confirm the texture-ID-to-layer mapping (§3.7) and size any remap work.
- Implement reservations and accounting for targets, textures, geometry, workers, IDB, audio.
- Divide worker budgets; cap texture layers; select MSAA by budget; cap map geometry bytes.
- Add eviction and denial paths with metrics.

Exit: simulated worst-case allocations stay under every preset ceiling; a 2 GB profile cannot
allocate 4× MSAA at 6 MP; no texture-array creation failure at the device limit; worker total
matches the ledger.

### Phase 3 — WebGPU scene scaling and backend parity

- Add scene target sizing/upscale to the non-HD WebGPU path.
- Allow scale below 0.5 on Minimum.
- Enable the scene-resolution setting on WebGPU (or expose one backend-neutral setting).
- Keep UI at native resolution.

Exit: WebGPU renders at 0.5/0.75/1.0; screenshot/readback parity; measurable frame-time gain on
a fill-rate-bound case; no UI blur.

### Phase 4 — QualityGovernor

- Add the global controller and connect Distant World, HUD and actors to it.
- Remove/dead-code `mobilePressure` or wire it to real pressure.
- Add hysteresis, recovery, resume/rotation handling and persistence.

Exit: simulated frame-time traces converge without oscillation; a real 60 s thermal soak
settles at a stable preset; recovery restores quality; gameplay is unchanged.

### Phase 5 — GPU pipeline optimisation

- Mobile shader variants, MSAA policy, target formats, batching/instancing, texture filtering,
  mip policy, pipeline precompile, GPU timing.

Exit: at the same visual quality, draw calls/triangles/GPU time improve against phase 0; no
validation errors in WebGPU; screenshots match.

### Phase 6 — CPU/worker scheduling

- Worker total budget, priority queues, upload budget, time slicing.
- Main-thread budgets for CS2, HUD, actor packing, input.
- Allocation/GC regression tests.

Exit: p95 frame time and long tasks fall on the 4× mobile case; no missing visible map squares;
no new allocation hot spots.

### Phase 7 — HUD/UI compositor

- Remove the WebGPU HUD copy or make it damage-only.
- Close the tooltip/menu full-pass holes.
- Add layout/font/icon caches with ledger eviction.

Exit: HUD CPU/GPU cost falls; pixel comparison passes for tooltip, menu, drag and resize;
portrait/landscape/keyboard cases pass.

### Phase 8 — Server capabilities and interest/bandwidth

- Add the versioned capability message.
- Add optional per-client thinning of cosmetic updates and a non-critical packet queue.
- Add p95 network metrics and a crowd test.

Exit: low-tier sync bytes fall within budget; critical actors never disappear; server tick
time stays within budget; unknown clients are unchanged.

### Phase 9 — Offload experiments

- PVS hints, minimap tile CDN, shortest-path server search, geometry bake.
- Each behind a flag and a measured acceptance test.

Exit: each feature either shows a clear CPU/GPU/bandwidth win at equal visual quality or is
rejected. No per-frame server traffic.

### Phase 10 — Device lab and rollout

- Real devices: Android Go/low/mid/flagship, iPhone SE/15-class, iPad, low/high desktop.
- WebGL and WebGPU; DPR 1/2/3; portrait/landscape; keyboard; background; network loss;
  30-minute thermal soak; context/device loss.
- Roll out Auto first, with an opt-out to the old static preset for one release.

Exit: documented results per device; no OOM or context-loss loop; user-facing notes.

---

## 5. Testing and benchmark matrix

### Unit tests (Node, existing `client/tests` style)

- device classification: RAM/cores unknown, iOS, Android, coarse-pointer desktop, tablet;
- preset matrix and migration: old Low/Medium/High/Auto, `lowenddeviceplugin`, explicit
  overrides;
- budget math: scene targets, texture mips, worker total, IDB quota, MSAA selection;
- governor state machine: reduce, recover, pause, rotate, emergency, no oscillation;
- frame plan: same distance/LOD/scale for both backends;
- texture-array cap and fallback;
- context/device-loss recovery path.

### Browser tests

Use the existing benchmark driver and add cases for:

- Minimum/Low/Medium/High on WebGL and WebGPU;
- DPR 1, 2, 3; 360×640, 390×844, 844×390, tablet;
- Lumbridge idle, GE crowd, camera drag, combat, open menu, tooltip, bank, world map;
- cold cache and warm cache;
- background tab and resume;
- network 3G/4G emulation;
- forced context loss / device loss;
- 30-minute soak with heap and GPU-byte snapshots.

### Visual parity

- Scene screenshots at each scale: no stretching, no missing terrain, correct fog/roofs.
- HUD screenshots: text, icons, tooltip, menu, hitsplats, overheads.
- Pixel diff for minimap/CDN tiles and any geometry bake.
- Readback checks for MSAA/no-MSAA and scene scale.

### Server tests

- capability handshake unknown/known/malformed;
- full 15-tile position updates at every tier; only cosmetic updates are thinned;
- packet queue byte cap and cosmetic drop order;
- sync bandwidth and tick time under a crowd;
- no increase in per-tick allocations or timers.

### Acceptance numbers (initial)

These are gates for the first implementation, to be revised after phase 0:

- Minimum profile: 30 FPS cap with p95 frame ≤ 40 ms in Lumbridge idle at 4× CPU throttle;
  no OOM in a 30-minute soak; scene targets + textures + geometry under 64 MiB.
- Low: at a 30 FPS cap in a busy scene, p95 frame interval ≤ 35 ms and p95 frame work (CPU, and
  GPU where measurable) ≤ 28 ms; HUD under 2 ms at 4×.
- Medium: stable at its cap (30 or 60 on 60 Hz, 45 on 90 Hz) with even pacing; no more than one
  resolution step change per 2 s.
- High phone: 60 FPS with 2× MSAA only if the ledger stays under 256 MiB.
- Desktop High/Ultra: no regression versus phase 0 at the same settings.
- WebGL and WebGPU: identical effective draw/LOD/scale for the same preset.
- Server low tier: sync within 16–24 KiB/s in the crowd test, with no missing critical actor.

---

## 6. Migration and rollout

- Add `Minimum` and `Ultra` to the saved enum; keep `Low`, `Medium`, `High`, `Auto`.
- Treat `Medium` as "Balanced" in copy only; do not rewrite stored values.
- Keep the old `lowenddeviceplugin` migration: an explicit old Low stays Low, an explicit old
  off on a handheld stays High, but still under the new hard ceilings.
- Bump the auto-cache signature/version so stale probe results do not pin a device to the old
  tier. Do not use the full UA in the new signature.
- Ship behind an internal flag for one release: `renderFoundation=0` uses the old static
  policy, `=1` uses profile + ledger + governor. Log both paths so regressions are attributable.
- Auto is the default. A user can still choose a static preset and disable adaptation.
- If the ledger, probe or governor throws, fall back to the static preset for that session and
  report it once; never leave the renderer in a partially applied state.
- Server protocol changes are versioned and optional; an old client must receive today's
  payloads.

---

## 7. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| WebGPU limits vary more than expected | Capability discovery + fallback; never assume 1024 layers, 4× MSAA or a large buffer |
| iOS kills the tab before a JS OOM | Hard GPU/CPU ceilings, MSAA off by default, lazy atlases, context-loss recovery |
| Adaptive quality oscillates or "pumps" | Hysteresis, one step per 500 ms, stable windows, persisted history |
| UI becomes blurry when the scene scales | Separate UI target at native DPR; screenshot gate |
| Worker budget division starves map loading | Per-worker floor; prioritise visible squares; one-worker fallback |
| Texture atlas eviction causes visible pop-in | Evict only offscreen/unused layers; keep current square resident |
| Server interest changes hide a gameplay target | Never cull positions; thin cosmetic updates only; default off; measured missing-actor reports |
| Static bake grows first-load bandwidth | Content-addressed cache, compressed sizes compared against current cold load; feature flag |
| More code paths than tests | Phase 0 harness; frame-plan and ledger unit tests; both backends in CI |
| Device classification feels arbitrary | Probe + history + user override; no UA-only tiering |

---

## 8. Definition of done

The foundation is done when all of the following are true:

1. Auto produces at least four distinct effective profiles across the device matrix, and a
   flagship phone is not forced onto the 2 GB preset.
2. Every preset has a hard GPU/CPU/IDB/worker ceiling, and the ledger proves the worst case
   stays under it.
3. WebGPU and WebGL expose the same resolution, distance, LOD and MSAA policy.
4. A Minimum device can run at its target frame rate with the UI sharp and no OOM in a
   30-minute soak.
5. The governor reduces and recovers without oscillation, and a rotation/resume does not cause
   a quality flap.
6. The HUD no longer needs a full-canvas copy per dirty pass on WebGPU, and tooltip/menu cases
   do not force full repaints.
7. The server can tailor optional interest/bandwidth for a low-tier client without losing a
   critical actor and without a tick-time regression.
8. At least one server offload (PVS, minimap or route search) shows a measured win at equal
   visual quality, or is explicitly rejected with data.
9. The benchmark matrix, unit tests and real-device checklist are checked in and green for the
   release.

---

## 9. Verification for this plan

This document is the deliverable; no runtime code was changed. The claims above are based on
the current source and the existing performance reports. The focused baseline tests that cover
the current policy and mobile caps are:

```sh
cd client
node scripts/run-tests.mjs performance-policy mobile-render-settings mobile-gpu-budget low-end-device mobile-msaa-resolve scene-chunk-cache
```

Baseline result on this branch (`8967c826fc` plus this document): **7 passed, 1 failed**. The
failure is pre-existing on `main`, not caused by the document:

```text
ok    low-end-device-defaults.test.ts
ok    low-end-device-explicit.test.ts
ok    low-end-device.test.ts
ok    mobile-gpu-budget.test.ts
ok    mobile-msaa-resolve.test.ts
FAIL  mobile-render-settings.test.ts
      TypeError: host.osrsClient.clientPlugins.hdSettings is not a function
      at resolveEffectiveRenderDistanceTiles (client/render/render/draw2.ts:474)
ok    performance-policy.test.ts
ok    scene-chunk-cache.test.ts
```

The fixture in `client/tests/mobile-render-settings.test.ts` predates the optional
`hdSettings` call; `draw2.ts` calls `host.osrsClient.clientPlugins.hdSettings()` without the
optional-call guard used elsewhere. Fixing the fixture (or making the hook optional in both
frame-plan implementations) belongs in phase 0/1 so the matrix is green before behaviour
changes land. The passing tests confirm the baseline facts this plan relies on: Auto on a
handheld is `auto-mobile`/Low; High on a handheld still asks for 4× MSAA; WebGPU has no scene
resolution control; and the worker cache limit is per worker.

The next step after approval is the two small fixes in §4, then phase 0: measure the build on
the device matrix, then land the profile/preset/ledger foundation before any further change to
visual quality.