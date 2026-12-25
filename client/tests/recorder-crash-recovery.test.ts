import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FrameRecorder } from "../common/debug/FrameRecorder";
import { SAVE_EVERY_MS, startCrashRecovery, type CrashDeps, type CrashStore } from "../common/debug/RecorderPersistence";
import { RenderStats } from "../game/render/RenderStats";

function frame(r: FrameRecorder, start: number, maps = 9) {
    const stats = new RenderStats();
    stats.frameTime = 33;
    stats.frameBudgetMs = 33;
    r.begin("webgpu", "auto-mobile", stats, start);
    r.mark("mapApply", start + 1);
    r.set("loadedMaps", maps);
    r.end(start + 4);
}

/** One browser profile: storage outlives each visit, the visit's timers and listeners do not. */
function browser() {
    let saved: Awaited<ReturnType<CrashStore["get"]>>;
    let flag: string | null = null;
    const visit = (session: string, clock = { now: 0 }) => {
        const listeners = new Map<string, (e: Event) => void>();
        let tick = () => {};
        let hidden = false;
        const deps: CrashDeps = {
            // Stored as IndexedDB would: a structured clone, not the live arrays.
            store: { get: async () => saved && structuredClone(saved), put: async s => { saved = structuredClone(s); } },
            flag: { get: () => flag, set: s => { flag = s; }, clear: () => { flag = null; } },
            events: { addEventListener: (type: string, fn: any) => listeners.set(type, fn) },
            hidden: () => hidden,
            every: (fn, ms) => { assert.equal(ms, SAVE_EVERY_MS); tick = fn; },
            now: () => clock.now,
            wall: () => Date.UTC(2026, 11, 21, 12, 0, 0) + clock.now,
            session,
        };
        const recorder = new FrameRecorder(600);
        return {
            recorder, clock, started: startCrashRecovery(recorder, deps),
            tick: () => tick(),
            emit: (type: string, init: object = {}) => listeners.get(type)?.(Object.assign(new Event(type), init)),
            hide: () => { hidden = true; listeners.get("visibilitychange")?.(new Event("visibilitychange")); },
        };
    };
    const edit = (fn: (s: typeof saved) => typeof saved) => { saved = fn(saved); };
    return { visit, edit };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test("a visit that ends without pagehide is offered on the next visit, with its last seconds and timeline", async () => {
    const b = browser();
    const first = b.visit("a");
    await first.started;
    assert.equal(first.recorder.crashed, undefined, "nothing before the first visit");
    for (let t = 0; t <= 20_000; t += 33) frame(first.recorder, t, 9 + Math.floor(t / 5000));
    first.clock.now = 20_005;
    first.tick();
    await flush();
    // The process is killed: no pagehide.

    const second = b.visit("b");
    await second.started;
    const crashed = second.recorder.crashed!;
    assert.ok(crashed, "the copy is offered");
    assert.equal(crashed.hidden, false);
    const trace = crashed.trace();
    assert.equal(trace.tsps.crashed?.savedAt, "2026-12-21T12:00:20.005Z");
    const frames = trace.traceEvents.filter(e => e.name === "Frame");
    assert.ok(frames.length > 280 && frames.length <= 305, `about 10 s of frames, got ${frames.length}`);
    const session = trace.traceEvents.filter(e => e.ph === "C");
    assert.deepEqual(session.map(e => e.args!.loadedMaps), [9, 10, 11, 12], "a sample every 5 s of the whole visit");
    assert.ok(session[0].ts < frames[0].ts, "the timeline starts before the kept frames");
    assert.ok(trace.traceEvents.some(e => e.name === "mapApply"), "stages are kept");
});

test("a page back from the back-forward cache is open again", async () => {
    const b = browser();
    const cached = b.visit("a");
    await cached.started;
    frame(cached.recorder, 0);
    cached.tick();
    await flush();
    cached.emit("pagehide", { persisted: true });
    cached.emit("pageshow", { persisted: true });
    const next = b.visit("b");
    await next.started;
    assert.ok(next.recorder.crashed, "killed after coming back");
});

test("a reload right after a normal close offers nothing", async () => {
    const b = browser();
    const first = b.visit("a");
    await first.started;
    frame(first.recorder, 0);
    first.tick();
    await flush();
    first.emit("pagehide");
    const second = b.visit("b");
    await second.started;
    assert.equal(second.recorder.crashed, undefined);
});

test("leaving for the background saves at once and says so; nothing is written while hidden", async () => {
    const b = browser();
    const first = b.visit("a");
    await first.started;
    for (let t = 0; t < 1000; t += 33) frame(first.recorder, t);
    first.clock.now = 1000;
    first.hide();
    await flush();
    frame(first.recorder, 5000, 99); // would be stale if a timer wrote it as visible
    first.tick();
    await flush();
    const second = b.visit("b");
    await second.started;
    assert.equal(second.recorder.crashed!.hidden, true);
    assert.ok(!second.recorder.crashed!.trace().traceEvents.some(e => e.args?.loadedMaps === 99));
});

test("the analyzer shows how the session grew", () => {
    const dir = mkdtempSync(join(tmpdir(), "tsps-profile-"));
    try {
        const r = new FrameRecorder(600);
        for (let t = 0; t <= 20_000; t += 33) frame(r, t, 9 + Math.floor(t / 5000));
        const path = join(dir, "crash.json");
        writeFileSync(path, JSON.stringify(r.snapshot(20_010, { savedAt: 0, hidden: false })));
        const result = execFileSync(process.execPath, [join(__dirname, "../../scripts/analyze-profile.mjs"), path], { encoding: "utf8" });
        assert.match(result, /Session timeline \(4 samples over 0\.25 min\)/);
        assert.match(result, /'loadedMaps' *│ 9 *│ 12 *│ 12 *│ 3 /);
        assert.match(result, /crashed/);
    } finally { rmSync(dir, { recursive: true }); }
});

test("a copy written by a build with other fields is not read back", async () => {
    const b = browser();
    const first = b.visit("a");
    await first.started;
    frame(first.recorder, 0);
    first.tick();
    await flush();
    b.edit(saved => ({ ...saved!, layout: "an older build" }));
    const second = b.visit("b");
    await second.started;
    assert.equal(second.recorder.crashed, undefined);
});
