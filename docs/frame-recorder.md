# Webclient frame recordings

Open the game with `?profile` (or append `&profile` to an existing query).
The FPS button at the top shows the recent average and frame intervals. Play normally,
then tap the button and **Save last 30 seconds**. Tap **Download** or use **Share
recording** when the browser supports sharing the file. Sharing usually requires HTTPS.
The recording stays in memory until you save it. Reloading clears it, except after a crash.

## When the page crashes

A phone browser can end a tab that uses too much memory and then reload it, as Safari does on
iPhone. The recording would be lost with the page, so with `?profile` the client also writes the
last 10 seconds and the session timeline to the browser's storage every 2 seconds, and at once
when the page goes to the background. A normal reload, close or navigation marks the visit as
closed. When the next visit with `?profile` finds one that was not, the FPS button says **Crash
kept**: tap it and **Save before the crash**, or **Discard**. The file is named `tsps-crash-…`
and says when it was written and whether the page was in the background. Saving or discarding
it also removes the copy from the browser's storage.

The copy can be up to 2 seconds older than the crash, and only the most recent visit is kept.
Profile in one tab at a time: two tabs share the copy. A copy from another build is not
offered.

The **session timeline** is a `Session` counter track sampled every 5 seconds over the last
hour of the visit: loaded map squares, textures, geometry bytes, players, NPCs, tile and, where the
browser reports it (not Safari), JavaScript heap in MB. Every saved file has it. The analyzer
prints how each value grew, which shows whether exploring kept adding memory that was never
freed. Trace times count from the oldest sample.

**Auto-capture spikes** preserves the first interval of at least 75 ms and at least
twice the configured frame budget, along with three seconds of follow-up. Tap **Save
spike** to export that incident. The rolling buffer keeps recording while the incident
waits. Saving it frees the incident slot. The buffer holds up to 3,600 frames or 30
seconds, whichever comes first. Switching renderer or performance preset starts a new
buffer. Hidden frames and the interval across a visibility change are excluded.

The file includes game coordinates, camera, entity counts, renderer settings and
timings. It contains no account names, chat, input, URLs or packet contents. Review
your in-game location before sharing. Downloads use gzip when available.

## Inspect a recording

Open the file in [Perfetto](https://ui.perfetto.dev/) and select a Frame slice for
its counters. The nested slices measure elapsed main-thread work in each rendering
stage. The export uses Chrome Trace Event JSON with microsecond timestamps.

Run the analyzer from the repository root with one file or two in chronological order.

```sh
node scripts/analyze-profile.mjs before.json.gz
node scripts/analyze-profile.mjs before.json.gz after.json.gz
```

For a comparison, repeat the same route with the same renderer, settings, zoom and
FPS limit. Allow the scene to warm up before both captures. A positive change means
the second value increased. Lower frame intervals and higher FPS are better. The
1% low is 1,000 divided by the mean duration in milliseconds of the slowest 1% of intervals.

## Reading the numbers

- The interval in a Frame event ends at that callback. The analyzer pairs it with the
  preceding render and simulation ticks between the two callbacks. The remaining
  time includes normal waiting for the next callback. It cannot establish GPU load.
- Compare the interval with the FPS budget and intentional limiter skips. A held
  frame can repeat a previous scene during map loading even when FPS is steady.
- Texture upload and minimap timings overlap their enclosing stages. Upload timings
  measure CPU calls for instrumented texture-array uploads. GPU samples are delayed
  WebGL timer results when available. They do not measure the current frame.
- The analyzer's **Interface redraws** table groups frames by how much of the interface they
  drew again: nothing, only the open menu, some areas or everything. `area%` is the redrawn
  share of the canvas. Full redraws list their reasons, and one frame can have several.
- The `ui*Ms` fields split that work: finding what changed (`uiCheckMs`), drawing widgets
  (`uiTreeMs`), drawing plugin overlays (`uiOverlayMs`), copying to the visible canvas
  (`uiCopyMs`) and click targets (`uiInputMs`). `tooltipMs` is the script that rebuilds the
  box at the pointer, run when the pointer or what it is over changes (`tooltipRuns`).
  `hoverPickMs`, `overlayEntriesMs` and `highlightMs` split the WebGPU `overlays` stage.
  Each field excludes work timed by another one, and all of them measure the main thread only.
- Frames drawn while a recording is being prepared have no interval, so saving does not
  show up as a stutter.
- WebGPU batch and triangle counts cover scenery bundles, while WebGL uses the
  renderer's submission counters. Compare within a single backend. NPC counts are
  sampled at most four times a second. Missing measurements are omitted.
- Correlations are clues for investigation. The recorder cannot sample arbitrary
  JavaScript stacks, measure physical display presentation or diagnose thermal throttling.
