import assert from "node:assert/strict";
import test from "node:test";

import { DiagnosticsStore } from "../game/diagnostics/DiagnosticsStore";
import type { DiagnosticsStorage } from "../game/diagnostics/DiagnosticsTypes";
import { RenderMonitor } from "../game/diagnostics/RenderMonitor";
import { RenderStats } from "../game/render/RenderStats";
import { createDiagnosticsNavigationButton } from "../game/plugins/diagnostics/DiagnosticsPanel";
import { DiagnosticsPlugin } from "../game/plugins/diagnostics/DiagnosticsPlugin";

class MemoryStorage implements DiagnosticsStorage {
    readonly values = new Map<string, string>();
    getItem(key: string): string | null {
        return this.values.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
        this.values.set(key, value);
    }
    removeItem(key: string): void {
        this.values.delete(key);
    }
}

function makeIds(): () => string {
    let next = 0;
    return () => `s${++next}`;
}

function makeStore(
    storage: DiagnosticsStorage | null,
    clock: { now: number; perf: number },
    extra: Partial<ConstructorParameters<typeof DiagnosticsStore>[0]> = {},
): DiagnosticsStore {
    return new DiagnosticsStore({
        storage,
        now: () => clock.now,
        monotonic: () => clock.perf,
        env: () => ({ ua: "test", device: "phone" }),
        ...extra,
    });
}

test("current session is persisted as readable JSON with phases, events and samples", () => {
    const storage = new MemoryStorage();
    const clock = { now: 1_000_000, perf: 100 };
    const randomId = makeIds();
    const store = makeStore(storage, clock, { randomId });
    const phase = store.beginPhase("cache-load");
    clock.perf += 150;
    phase("sparse 12MB");
    store.mark("console", "hello", { n: 1 }, "info");
    store.noteRenderSample({ t: 150, fps: 30, frame: 33.3, js: 4.2, maxFrame: 80, slow25: 2 });
    assert.equal(store.flush(), true);

    const raw = storage.getItem("osrs.mobilediag.v1.active");
    assert.ok(raw, "active session is written");
    const saved = JSON.parse(raw);
    assert.equal(saved.id, "s1");
    assert.equal(saved.phases[0].n, "cache-load");
    assert.equal(saved.phases[0].ms, 150);
    assert.equal(saved.events.some((event: { m?: string }) => event.m === "hello"), true);
    assert.equal(saved.samples[0].fps, 30);
    assert.equal(saved.summary.avgFps, 30);
    assert.equal(saved.summary.maxFrameMs, 80);
    assert.equal(saved.summary.slowFrames, 2);
});

test("an unclean page becomes lastCrash and keeps its startup data after reload", () => {
    const storage = new MemoryStorage();
    const clock = { now: 2_000_000, perf: 10 };
    const randomId = makeIds();
    const crashed = makeStore(storage, clock, { randomId });
    const phase = crashed.beginPhase("client-create");
    clock.perf += 40;
    phase("webgl");
    crashed.mark("game-state", "CONNECTING -> LOADING_GAME", {}, "info");
    crashed.noteRenderSample({ t: 50, fps: 25, frame: 40, js: 12, maxFrame: 120, slow25: 4 });
    crashed.heartbeat({ state: "LOGGING_IN" });
    // The page is killed here: no pagehide/end, no clean shutdown.
    clock.now += 30_000;
    clock.perf += 30_000;

    const reloaded = makeStore(storage, clock, { randomId });
    assert.equal(reloaded.getPrevious()?.id, "s1");
    assert.equal(reloaded.getPrevious()?.recovery?.reason, "unclean-shutdown");
    assert.equal(reloaded.getLastCrash()?.id, "s1");
    assert.equal(reloaded.getLastCrash()?.phases[0].n, "client-create");
    assert.equal(
        reloaded.getLastCrash()?.events.some((event) => event.m === "CONNECTING -> LOADING_GAME"),
        true,
    );
    assert.equal(reloaded.getLastCrash()?.recovery?.silentMs, 30_000);
    assert.equal(reloaded.getLastCrash()?.heartbeat.state, "LOGGING_IN");
    assert.equal(reloaded.getSession().id, "s2");

    // A later clean reload updates previous but never erases the crash snapshot.
    reloaded.end("pagehide");
    clock.now += 5_000;
    clock.perf += 5_000;
    const third = makeStore(storage, clock, { randomId });
    assert.equal(third.getPrevious()?.id, "s2");
    assert.equal(third.getPrevious()?.ended, true);
    assert.equal(third.getLastCrash()?.id, "s1");
    assert.equal(third.getSession().id, "s3");
});

test("a clean reload is not marked as a crash", () => {
    const storage = new MemoryStorage();
    const clock = { now: 3_000_000, perf: 100 };
    const randomId = makeIds();
    const first = makeStore(storage, clock, { randomId });
    first.mark("bootstrap", "ok", {}, "info");
    first.end("pagehide");
    const stored = JSON.parse(storage.getItem("osrs.mobilediag.v1.active") ?? "{}");
    assert.equal(stored.ended, true);
    assert.equal(stored.endReason, "pagehide");

    clock.now += 1_000;
    clock.perf += 1_000;
    const second = makeStore(storage, clock, { randomId });
    assert.equal(second.getPrevious()?.id, "s1");
    assert.equal(second.getPrevious()?.ended, true);
    assert.equal(second.getPrevious()?.recovery, undefined);
    assert.equal(second.getLastCrash(), undefined);
});

test("blocked storage never throws and records the failure", () => {
    const blocked: DiagnosticsStorage = {
        getItem() {
            throw new DOMException("blocked", "SecurityError");
        },
        setItem() {
            throw new DOMException("quota", "QuotaExceededError");
        },
        removeItem() {
            throw new DOMException("blocked", "SecurityError");
        },
    };
    const clock = { now: 4_000_000, perf: 0 };
    const store = makeStore(blocked, clock);
    assert.doesNotThrow(() => {
        store.mark("console", "works", {}, "warn");
        store.heartbeat();
        store.noteRenderSample({ t: 1, fps: 20, frame: 50, js: 5 });
        assert.equal(store.flush(), false);
        store.end("pagehide");
    });
    assert.equal(store.getSession().summary.persisted, false);
    assert.equal(store.getSession().summary.warnings, 1);
    assert.ok(store.exportJson().includes('"works"'));
});

test("ring buffers and persistence budget stay bounded", () => {
    const storage = new MemoryStorage();
    const clock = { now: 5_000_000, perf: 0 };
    const store = makeStore(storage, clock, {
        maxEvents: 6,
        maxSamples: 4,
        maxPhases: 3,
        maxPersistChars: 3_000,
    });
    for (let i = 0; i < 30; i++) {
        clock.perf += 5;
        const done = store.beginPhase(`phase-${i}`);
        done(`detail-${i}`);
        store.mark("console", `event-${i} ${"x".repeat(120)}`, { i }, "info");
        store.noteRenderSample({ t: i * 5, fps: 30, frame: 33, js: 5 });
    }
    assert.equal(store.getSession().events.length, 6);
    assert.equal(store.getSession().samples.length, 4);
    assert.equal(store.getSession().phases.length, 3);
    store.flush();
    const raw = storage.getItem("osrs.mobilediag.v1.active");
    assert.ok(raw);
    assert.ok(raw.length <= 3_000, `snapshot fits budget (${raw.length})`);
    const parsed = JSON.parse(raw);
    assert.ok(parsed.events.length <= 6);
    // The newest entries survive trimming.
    assert.ok(parsed.events.some((event: { m?: string }) => event.m?.startsWith("event-29")));
});

test("heartbeat detects main-thread hangs", () => {
    const storage = new MemoryStorage();
    const clock = { now: 6_000_000, perf: 0 };
    const store = makeStore(storage, clock, { hangThresholdMs: 2_000, randomId: makeIds() });
    store.heartbeat();
    clock.now += 4_500;
    clock.perf += 4_500;
    store.heartbeat();
    const hang = store.getSession().events.find((event) => event.k === "hang");
    assert.ok(hang, "hang event recorded");
    assert.equal(hang?.d?.ms, 4_500);
    assert.equal(store.getSession().summary.hangs, 1);
    assert.equal(store.getSession().summary.maxHangMs, 4_500);
});

test("render monitor emits one sample per second with slow-frame counts", () => {
    const storage = new MemoryStorage();
    const clock = { now: 7_000_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds() });
    const stats = new RenderStats();
    stats.width = 800;
    stats.height = 400;
    stats.sceneWidth = 400;
    stats.sceneHeight = 200;
    stats.visibleMaps = 3;
    stats.loadedMaps = 5;
    stats.trianglesSubmitted = 1200;
    stats.drawBatches = 12;
    const monitor = new RenderMonitor(store, () => clock.perf, () => false);
    // Each frame advances 40ms: 25 frames in a second, all slow (>25ms), one >50ms.
    for (let i = 0; i < 25; i++) {
        clock.perf += i === 10 ? 90 : 40;
        stats.frameTime = i === 10 ? 90 : 40;
        stats.frameTimeJs = i === 10 ? 20 : 4;
        stats.frameTimeFps = 25;
        stats.frameCount = i + 1;
        monitor.recordFrame(stats);
    }
    const samples = store.getSession().samples;
    assert.equal(samples.length, 1);
    assert.equal(samples[0].fps, 25);
    assert.equal(samples[0].slow25, 25);
    assert.equal(samples[0].slow50, 1);
    assert.equal(samples[0].maxFrame, 90);
    assert.equal(samples[0].maxJs, 20);
    assert.equal(samples[0].maps, 3);
    assert.equal(samples[0].loadedMaps, 5);
    assert.equal(samples[0].sw, 400);
    assert.equal(store.getSession().summary.slowFrames, 25);
});

test("diagnostics plugin adds the sidebar tab and is always on", () => {
    assert.equal(DiagnosticsPlugin.descriptor.name, "Diagnostics");
    assert.equal(DiagnosticsPlugin.descriptor.enabledByDefault, true);
    assert.equal(DiagnosticsPlugin.descriptor.toggleable, false);
    assert.equal(DiagnosticsPlugin.descriptor.hidden, true);
    const button = createDiagnosticsNavigationButton();
    assert.equal(button.tooltip, "Diagnostics");
    assert.equal(button.priority, 99);
    assert.equal(typeof button.panel, "function");
});

test("export payload carries current, previous and retained crashes", () => {
    const storage = new MemoryStorage();
    const clock = { now: 8_000_000, perf: 0 };
    const randomId = makeIds();
    makeStore(storage, clock, { randomId }).mark("crash-marker", "first", {}, "error");
    clock.now += 1_000;
    clock.perf += 1_000;
    const second = makeStore(storage, clock, { randomId });
    second.mark("second", "clean", {}, "info");
    second.end("pagehide");
    clock.now += 1_000;
    clock.perf += 1_000;
    const third = makeStore(storage, clock, { randomId });
    const payload = JSON.parse(third.exportJson());
    assert.equal(payload.current.id, "s3");
    assert.equal(payload.previous.id, "s2");
    assert.equal(payload.crashes[0].id, "s1");
    assert.equal(payload.crashes[0].recovery.reason, "unclean-shutdown");
    assert.equal(payload.lastCrash, undefined, "no duplicate copy of the newest crash");
    assert.ok(payload.exportedAt);
});

test("keeps a ring of the most recent crashes, newest first, capped at 5", () => {
    const storage = new MemoryStorage();
    const clock = { now: 9_000_000, perf: 0 };
    const randomId = makeIds();
    let store = makeStore(storage, clock, { randomId });
    for (let crash = 1; crash <= 7; crash++) {
        store.mark("crash-marker", `crash-${crash}`, {}, "error");
        store.heartbeat();
        clock.now += 1_000;
        clock.perf += 1_000;
        store = makeStore(storage, clock, { randomId });
        const ids = store.getCrashes().map((session) => session.id);
        assert.equal(ids[0], `s${crash}`, `new crash ${crash} is newest`);
        assert.ok(ids.length <= 5, "at most five crashes retained");
    }
    const retained = store.getCrashes();
    assert.deepEqual(
        retained.map((session) => session.id),
        ["s7", "s6", "s5", "s4", "s3"],
        "oldest crashes drop off the ring",
    );
    assert.equal(store.getLastCrash()?.id, "s7");
    assert.equal(retained[0].events.some((event) => event.m === "crash-7"), true);
    assert.equal(retained[4].events.some((event) => event.m === "crash-3"), true);
    // The ring survives clean reloads too.
    store.end("pagehide");
    clock.now += 1_000;
    clock.perf += 1_000;
    const afterCleanReload = makeStore(storage, clock, { randomId });
    assert.deepEqual(
        afterCleanReload.getCrashes().map((session) => session.id),
        ["s7", "s6", "s5", "s4", "s3"],
    );
    assert.equal(JSON.parse(afterCleanReload.exportJson()).crashes.length, 5);
});
