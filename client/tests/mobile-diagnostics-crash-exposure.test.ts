import assert from "node:assert/strict";
import test from "node:test";

import { DiagnosticsStore } from "../game/diagnostics/DiagnosticsStore";
import { DIAG_KEYS, type DiagnosticsStorage } from "../game/diagnostics/DiagnosticsTypes";
import { RenderMonitor } from "../game/diagnostics/RenderMonitor";
import { RenderStats } from "../game/render/RenderStats";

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

class QuotaStorage extends MemoryStorage {
    constructor(readonly maxChars: number) {
        super();
    }
    override setItem(key: string, value: string): void {
        if (value.length > this.maxChars) {
            throw new DOMException("quota", "QuotaExceededError");
        }
        this.values.set(key, value);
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

test("render samples, summary peaks and heartbeat carry memory/resource proxies", () => {
    const storage = new MemoryStorage();
    const clock = { now: 1_000_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds() });
    const stats = new RenderStats();
    stats.width = 1200;
    stats.height = 600;
    stats.sceneWidth = 1200;
    stats.sceneHeight = 600;
    stats.geometryGpuBytes = 100 * 1024 * 1024;
    stats.texturesLoaded = 300;
    stats.texturesTotal = 500;
    stats.visibleMaps = 7;
    stats.loadedMaps = 20;
    stats.trianglesSubmitted = 1234;
    stats.drawBatches = 12;
    const monitor = new RenderMonitor(store, () => clock.perf, () => false);
    monitor.setResourceProbe(() => ({
        cacheBytes: 80 * 1024 * 1024,
        imgCount: 12,
        imgBytes: 5 * 1024 * 1024,
    }));
    for (let i = 0; i < 30; i++) {
        clock.perf += 40;
        stats.frameTime = 40;
        stats.frameTimeJs = 4;
        stats.frameTimeFps = 25;
        stats.frameCount = i + 1;
        monitor.recordFrame(stats);
    }
    const sample = store.getSession().samples[0];
    assert.ok(sample);
    assert.equal(sample.geoBytes, 100 * 1024 * 1024);
    assert.equal(sample.texLoaded, 300);
    assert.equal(sample.texTotal, 500);
    assert.equal(sample.canvasBytes, 1200 * 600 * 4);
    assert.equal(sample.sceneBytes, 1200 * 600 * 4);
    assert.equal(sample.cacheMb, 80);
    assert.equal(sample.imgCount, 12);
    assert.equal(sample.imgMb, 5);
    const summary = store.getSession().summary;
    assert.equal(summary.maxGeoMB, 100);
    assert.equal(summary.maxTexLoaded, 300);
    assert.equal(summary.maxCacheMB, 80);
    assert.equal(summary.maxImgCount, 12);
    assert.equal(summary.maxMaps, 7);
    assert.equal(summary.maxLoadedMaps, 20);
    const heartbeat = store.getSession().heartbeat;
    assert.equal(heartbeat.geoMB, 100);
    assert.equal(heartbeat.texLoaded, 300);
    assert.equal(heartbeat.texTotal, 500);
    assert.equal(heartbeat.cacheMB, 80);
    assert.equal(heartbeat.imgCount, 12);
    assert.equal(heartbeat.maps, 7);
    assert.equal(heartbeat.loadedMaps, 20);
});

test("breadcrumbs survive console spam and are trimmed to their cap", () => {
    const storage = new MemoryStorage();
    const clock = { now: 2_000_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds(), maxEvents: 30, maxCrumbs: 8 });
    store.mark("game-state", "LOGIN_SCREEN -> LOADING_GAME", {}, "info");
    const done = store.beginPhase("client-init");
    clock.perf += 15;
    done("ready");
    for (let i = 0; i < 200; i++) {
        clock.perf += 1;
        store.mark("console", `spam-${i}`, {}, "log");
    }
    store.mark("scene-ready", "first gameplay scene ready", {}, "info");
    let crumbs = store.getSession().crumbs ?? [];
    assert.ok(crumbs.some((crumb) => crumb.k === "game-state"));
    assert.ok(crumbs.some((crumb) => crumb.k === "phase" && crumb.m?.includes("client-init")));
    assert.ok(crumbs.some((crumb) => crumb.k === "scene-ready"));
    assert.equal(crumbs.some((crumb) => crumb.k === "console"), false, "console spam never enters crumbs");
    assert.ok(store.getSession().events.length <= 30);
    for (let i = 0; i < 12; i++) {
        clock.perf += 1;
        store.mark("resize", `resize-${i}`, { canvas: "100x100" }, "info");
    }
    crumbs = store.getSession().crumbs ?? [];
    assert.equal(crumbs.length, 8);
    assert.ok(crumbs[crumbs.length - 1].m?.includes("resize-11"));
});

test("memory-threshold alarms fire once per threshold and flush", () => {
    const storage = new MemoryStorage();
    const clock = { now: 3_000_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds() });
    const sample = (overrides: Record<string, number>) => {
        store.noteRenderSample({
            t: clock.perf,
            fps: 30,
            frame: 33,
            js: 4,
            geoBytes: overrides.geoBytes ?? 0,
            canvasBytes: overrides.canvasBytes ?? 0,
            texLoaded: overrides.texLoaded ?? 0,
            cacheMb: overrides.cacheMb ?? 0,
            heap: overrides.heap,
        });
    };
    sample({
        geoBytes: 70 * 1024 * 1024,
        canvasBytes: 20 * 1024 * 1024,
        texLoaded: 260,
        cacheMb: 70,
        heap: 130,
    });
    const threshold = () => store.getSession().events.filter((event) => event.k === "memory-threshold");
    assert.equal(threshold().length, 5);
    const saved = JSON.parse(storage.getItem(DIAG_KEYS.active) ?? "{}");
    assert.ok(
        saved.events?.some((event: { k?: string }) => event.k === "memory-threshold"),
        "alarm is flushed immediately",
    );
    sample({
        geoBytes: 70 * 1024 * 1024,
        canvasBytes: 20 * 1024 * 1024,
        texLoaded: 260,
        cacheMb: 70,
        heap: 130,
    });
    assert.equal(threshold().length, 5, "same thresholds do not spam");
    sample({ geoBytes: 300 * 1024 * 1024, texLoaded: 1100 });
    assert.equal(threshold().length, 9, "new thresholds fires once each");
});

test("compact crash digest contains recovery, crumbs, last events and last samples under 64 KB", () => {
    const storage = new MemoryStorage();
    const clock = { now: 4_000_000, perf: 0 };
    const randomId = makeIds();
    const crashed = makeStore(storage, clock, { randomId });
    crashed.mark("game-state", "LOADING_GAME -> LOGGED_IN", {}, "info");
    for (let i = 0; i < 150; i++) {
        clock.perf += 10;
        crashed.mark("console", `event-${i} ${"x".repeat(120)}`, {}, "info");
    }
    const phase = crashed.beginPhase("client-init");
    clock.perf += 20;
    phase("ready");
    for (let i = 0; i < 30; i++) {
        clock.perf += 20;
        crashed.noteRenderSample({ t: clock.perf, fps: 30 - i, frame: 33, js: 4, maps: i, loadedMaps: i + 1 });
    }
    crashed.heartbeat({ state: "LOGGED_IN" });
    clock.now += 30_000;
    clock.perf += 30_000;
    const reloaded = makeStore(storage, clock, { randomId });
    const crash = reloaded.getLastCrash();
    assert.ok(crash);
    assert.equal(crash.recovery?.reason, "unclean-shutdown");
    const digest = reloaded.digestData(crash.id);
    assert.ok(digest);
    assert.equal(digest.id, crash.id);
    assert.equal(digest.recovery?.reason, "unclean-shutdown");
    assert.ok(digest.events.length <= 60);
    assert.ok(digest.events.some((event) => event.m?.startsWith("event-149")));
    assert.equal(digest.events.some((event) => event.m?.startsWith("event-0 ")), false);
    assert.ok(digest.samples.length <= 15);
    assert.ok(digest.samples[digest.samples.length - 1].t > 0);
    assert.ok(digest.crumbs?.some((crumb) => crumb.k === "game-state"));
    assert.ok(digest.phases.some((entry) => entry.n === "client-init"));
    const pretty = reloaded.digestJson(crash.id);
    assert.ok(pretty.length <= 60_000, `digest is ${pretty.length} chars`);
    assert.equal(JSON.parse(pretty).id, crash.id);
});

test("missing or trimmed active snapshot falls back to the dedicated lastDigest", () => {
    const storage = new MemoryStorage();
    const clock = { now: 5_000_000, perf: 0 };
    const randomId = makeIds();
    const crashed = makeStore(storage, clock, { randomId });
    crashed.mark("game-state", "CONNECTING -> LOADING_GAME", {}, "info");
    crashed.mark("scene-ready", "first gameplay scene ready", {}, "info");
    crashed.noteRenderSample({ t: 100, fps: 25, frame: 40, js: 5 });
    crashed.heartbeat({ state: "LOADING_GAME" });
    assert.ok(storage.getItem(DIAG_KEYS.lastDigest), "dedicated digest was written");

    // Simulate the full active snapshot being unavailable (quota / missing).
    storage.removeItem(DIAG_KEYS.active);
    clock.now += 5_000;
    clock.perf += 5_000;
    const reloaded = makeStore(storage, clock, { randomId });
    const crash = reloaded.getLastCrash();
    assert.ok(crash, "crash recovered from lastDigest");
    assert.equal(crash.id, "s1");
    assert.equal(crash.recovery?.reason, "unclean-shutdown");
    assert.ok(crash.events.some((event) => event.m === "CONNECTING -> LOADING_GAME"));
    assert.ok(crash.crumbs?.some((crumb) => crumb.k === "scene-ready"));

    // Also check a stale/trimmed active is filled from a newer digest.
    const storage2 = new MemoryStorage();
    const clock2 = { now: 5_100_000, perf: 0 };
    const ids2 = makeIds();
    const first = makeStore(storage2, clock2, { randomId: ids2 });
    first.mark("game-state", "edge-event", {}, "info");
    first.heartbeat({ state: "LOADING_GAME" });
    const active = JSON.parse(storage2.getItem(DIAG_KEYS.active) ?? "{}");
    active.events = [];
    active.samples = [];
    active.crumbs = [];
    active.heartbeat.elapsed = 0;
    storage2.setItem(DIAG_KEYS.active, JSON.stringify(active));
    clock2.now += 1_000;
    clock2.perf += 1_000;
    const second = makeStore(storage2, clock2, { randomId: ids2 });
    assert.ok(second.getLastCrash()?.events.some((event) => event.m === "edge-event"));
    assert.ok(second.getLastCrash()?.crumbs?.some((crumb) => crumb.k === "game-state"));
});

test("quota pressure keeps a compact crash snapshot instead of deleting crashes", () => {
    const clock = { now: 6_000_000, perf: 0 };
    const randomId = makeIds();
    // Build a large crashed session in normal storage first.
    const roomy = new MemoryStorage();
    const crashed = makeStore(roomy, clock, { randomId });
    for (let i = 0; i < 120; i++) {
        clock.perf += 1;
        crashed.mark("console", `event-${i} ${"y".repeat(120)}`, {}, "info");
    }
    crashed.heartbeat();
    const activeRaw = roomy.getItem(DIAG_KEYS.active);
    assert.ok(activeRaw && activeRaw.length > 9_000, "full crash snapshot exceeds the quota limit");

    const tight = new QuotaStorage(9_000);
    tight.values.set(DIAG_KEYS.active, activeRaw);
    clock.now += 1_000;
    clock.perf += 1_000;
    const reloaded = makeStore(tight, clock, { randomId });
    assert.equal(reloaded.getLastCrash()?.id, "s1");
    const stored = tight.getItem(DIAG_KEYS.crashes);
    assert.ok(stored, "crashes key survives quota pressure");
    const parsed = JSON.parse(stored);
    assert.equal(parsed[0].id, "s1");
    assert.equal(parsed[0].recovery.reason, "unclean-shutdown");
    assert.ok(parsed[0].events.length > 0);

    // If every write fails, an existing crashes key must not be erased.
    const impossible = new QuotaStorage(10);
    impossible.values.set(DIAG_KEYS.active, activeRaw);
    impossible.values.set(DIAG_KEYS.crashes, "[{\"old\":true}]");
    clock.now += 1_000;
    clock.perf += 1_000;
    makeStore(impossible, clock, { randomId });
    assert.equal(impossible.getItem(DIAG_KEYS.crashes), "[{\"old\":true}]");
});
