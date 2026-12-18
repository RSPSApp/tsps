import assert from "node:assert/strict";
import test from "node:test";

import { DiagnosticsStore } from "../game/diagnostics/DiagnosticsStore";
import type { DiagnosticsStorage } from "../game/diagnostics/DiagnosticsTypes";
import { RenderMonitor } from "../game/diagnostics/RenderMonitor";
import { RenderStats } from "../game/render/RenderStats";
import { summaryLines } from "../components/DiagnosticsDebugOverlay/format";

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

test("extended GPU, decoded image, UI/audio/WASM and cache/JS5 fields flow into samples, peaks and heartbeat", () => {
    const storage = new MemoryStorage();
    const clock = { now: 1_500_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds() });
    const MB = 1024 * 1024;
    const stats = new RenderStats();
    stats.width = 1000;
    stats.height = 500;
    stats.sceneWidth = 1000;
    stats.sceneHeight = 500;
    stats.geometryGpuBytes = 20 * MB;
    stats.texturesLoaded = 100;
    stats.texturesTotal = 200;
    const monitor = new RenderMonitor(store, () => clock.perf, () => false);
    const probe = {
        cacheBytes: 90 * MB,
        cacheSparseAllocatedBytes: 60 * MB,
        cacheFileBytes: 30 * MB,
        imgCount: 20,
        imgBytes: 5 * MB,
        imgDecBytes: 40 * MB,
        uiLayers: 34,
        uiBytes: 12 * MB,
        audioBytes: 9 * MB,
        wasmBytes: 16 * MB,
        gpuTexBytes: 70 * MB,
        gpuFbBytes: 35 * MB,
        gpuBufBytes: 68 * MB,
        js5InFlight: 3,
        js5Queued: 2,
        js5FetchedBytes: 22 * MB,
        js5FetchedGroups: 9,
        prefetchActive: true,
        prefetchRemainingBytes: 40 * MB,
    };
    monitor.setResourceProbe(() => probe);
    for (let i = 0; i < 26; i++) {
        clock.perf += 40;
        stats.frameTime = 40;
        stats.frameTimeJs = 4;
        stats.frameTimeFps = 25;
        stats.frameCount = i + 1;
        monitor.recordFrame(stats);
    }
    const sample = store.getSession().samples[0];
    assert.ok(sample);
    assert.equal(sample.cacheMb, 90);
    assert.equal(sample.cacheSparseMb, 60);
    assert.equal(sample.cacheFilesMb, 30);
    assert.equal(sample.imgDecBytes, 40 * MB);
    assert.equal(sample.gpuTexBytes, 70 * MB);
    assert.equal(sample.gpuFbBytes, 35 * MB);
    assert.equal(sample.gpuBufBytes, 68 * MB);
    assert.equal(sample.uiLayers, 34);
    assert.equal(sample.uiBytes, 12 * MB);
    assert.equal(sample.audioBytes, 9 * MB);
    assert.equal(sample.wasmBytes, 16 * MB);
    assert.equal(sample.js5InFlight, 5);
    assert.equal(sample.js5Queued, 2);
    assert.equal(sample.js5FetchedBytes, 22 * MB);
    assert.equal(sample.js5FetchedGroups, 9);
    assert.equal(sample.prefetchActive, true);
    assert.equal(sample.prefetchRemainingBytes, 40 * MB);

    const summary = store.getSession().summary;
    assert.equal(summary.maxCacheSparseMB, 60);
    assert.equal(summary.maxCacheFilesMB, 30);
    assert.equal(summary.maxImgDecMB, 40);
    assert.equal(summary.maxGpuTexMB, 70);
    assert.equal(summary.maxGpuFbMB, 35);
    assert.equal(summary.maxGpuBufMB, 68);
    assert.equal(summary.maxUiLayers, 34);
    assert.equal(summary.maxUiMB, 12);
    assert.equal(summary.maxAudioMB, 9);
    assert.equal(summary.maxWasmMB, 16);

    const heartbeat = store.getSession().heartbeat;
    assert.equal(heartbeat.cacheSparseMB, 60);
    assert.equal(heartbeat.cacheFilesMB, 30);
    assert.equal(heartbeat.imgDecMB, 40);
    assert.equal(heartbeat.texMB, 70);
    assert.equal(heartbeat.fbMB, 35);
    assert.equal(heartbeat.uiMB, 12);
    assert.equal(heartbeat.audioMB, 9);
    assert.equal(heartbeat.wasmMB, 16);
    assert.equal(heartbeat.js5InFlight, 5);
    assert.equal(heartbeat.js5FetchedBytes, 22 * MB);
    assert.equal(heartbeat.js5FetchedGroups, 9);
    assert.equal(heartbeat.prefetchActive, true);
    assert.equal(heartbeat.prefetchRemainingBytes, 40 * MB);

    const thresholds = () =>
        store.getSession().events.filter((event) => event.k === "memory-threshold");
    const messages = thresholds().map((event) => event.m);
    assert.ok(messages.includes("cacheMB 90MB >= 64MB"));
    assert.ok(messages.includes("gpuTexMB 70MB >= 64MB"));
    assert.ok(messages.includes("gpuFbMB 35MB >= 32MB"));
    assert.ok(messages.includes("gpuBufMB 68MB >= 64MB"));
    assert.ok(messages.includes("wasmMB 16MB >= 16MB"));
    const count = thresholds().length;
    store.noteRenderSample(sample);
    assert.equal(thresholds().length, count, "same thresholds fire only once");
});

test("hidden session with long silence classifies as background eviction, not default crash", () => {
    const storage = new MemoryStorage();
    const clock = { now: 7_000_000, perf: 0 };
    const randomId = makeIds();
    const first = makeStore(storage, clock, { randomId });
    first.mark("game-state", "login screen", {}, "info");
    clock.now += 7_900;
    clock.perf += 7_900;
    first.setVisibility(true, "hidden");
    clock.now += 3_800;
    clock.perf += 3_800;
    first.heartbeat({ hidden: true, visibilityState: "hidden", state: "LOGIN_SCREEN" });
    // iOS evicts the backgrounded page: no pagehide/end, large silent gap.
    clock.now += 352_141;
    clock.perf += 352_141;

    const reloaded = makeStore(storage, clock, { randomId });
    assert.equal(reloaded.getLastCrash(), undefined, "background eviction is not a crash");
    assert.equal(reloaded.getCrashes()[0]?.id, "s1");
    const eviction = reloaded.getBackgroundEvictions()[0];
    assert.ok(eviction);
    assert.equal(eviction.id, "s1");
    assert.equal(eviction.recovery?.classification, "background-eviction");
    assert.equal(eviction.recovery?.hiddenAtLastHeartbeat, true);
    assert.equal(eviction.recovery?.lastElapsedMs, 11_700);
    assert.equal(eviction.recovery?.hiddenMs, 355_941);
    assert.equal(eviction.recovery?.silentMs, 352_141);
    const payload = JSON.parse(reloaded.exportJson());
    assert.equal(payload.crashes[0].recovery.classification, "background-eviction");
    // Default digest selection skips background evictions; explicit selection still works.
    assert.equal(reloaded.digestData()?.id, reloaded.getSession().id);
    const evictionDigest = reloaded.digestData("s1");
    assert.equal(evictionDigest?.recovery?.classification, "background-eviction");
    const recoveryLine = summaryLines(evictionDigest!).find(([label]) => label === "Recovery");
    assert.ok(recoveryLine?.[1].includes("background-eviction"));
    assert.ok(recoveryLine?.[1].includes("not a crash"));

    // A foreground unclean session is still returned by getLastCrash.
    reloaded.mark("console", "foreground problem", {}, "error");
    reloaded.heartbeat({ state: "LOGGED_IN" });
    clock.now += 5_000;
    clock.perf += 5_000;
    const foregroundReload = makeStore(storage, clock, { randomId });
    assert.equal(foregroundReload.getLastCrash()?.id, "s2");
    assert.equal(foregroundReload.getLastCrash()?.recovery?.classification, "foreground-unclean");
    assert.equal(foregroundReload.getBackgroundEvictions().map((item) => item.id).includes("s1"), true);

    // A newer background eviction must not shadow the foreground crash or the default digest.
    foregroundReload.mark("state", "login", {}, "info");
    foregroundReload.setVisibility(true, "hidden");
    clock.now += 1_000;
    clock.perf += 1_000;
    foregroundReload.heartbeat({ hidden: true, visibilityState: "hidden" });
    clock.now += 240_000;
    clock.perf += 240_000;
    const mixedReload = makeStore(storage, clock, { randomId });
    assert.equal(mixedReload.getCrashes()[0]?.id, "s3");
    assert.equal(mixedReload.getCrashes()[0]?.recovery?.classification, "background-eviction");
    assert.equal(mixedReload.getLastCrash()?.id, "s2");
    assert.equal(mixedReload.digestData()?.id, "s2");
});

test("visibility-only hidden session with a long silent gap is still background-eviction", () => {
    const storage = new MemoryStorage();
    const clock = { now: 8_000_000, perf: 0 };
    const randomId = makeIds();
    const first = makeStore(storage, clock, { randomId });
    first.mark("state", "login", {}, "info");
    first.heartbeat({ state: "LOGIN_SCREEN" });
    clock.now += 2_000;
    clock.perf += 2_000;
    first.setVisibility(true, "hidden");
    first.mark("visibility", "hidden", { visibilityState: "hidden" }, "info");
    first.flush();
    // No heartbeat after hiding; the OS evicts the page a long time later.
    clock.now += 200_000;
    clock.perf += 200_000;
    const reloaded = makeStore(storage, clock, { randomId });
    assert.equal(reloaded.getLastCrash(), undefined);
    const eviction = reloaded.getBackgroundEvictions()[0];
    assert.equal(eviction?.id, "s1");
    assert.equal(eviction?.recovery?.classification, "background-eviction");
    assert.equal(eviction?.recovery?.hiddenAtLastHeartbeat, true);
    assert.ok((eviction?.recovery?.hiddenMs ?? 0) >= 30_000);
});

test("js5-peak enters crumbs while routine js5-batch stays in the event ring only", () => {
    const storage = new MemoryStorage();
    const clock = { now: 9_000_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds() });
    store.mark(
        "js5-peak",
        "JS5 batch 640KB in 260ms (2 groups, active 2, pending 5)",
        { bytes: 640 * 1024, groups: 2, elapsedMs: 260, active: 2, pending: 5 },
        "info",
    );
    store.mark(
        "js5-batch",
        "JS5 batch 16KB in 12ms (1 groups, active 1, pending 0)",
        { bytes: 16 * 1024, groups: 1, elapsedMs: 12, active: 1, pending: 0 },
        "info",
    );
    const events = store.getSession().events;
    assert.ok(events.some((event) => event.k === "js5-peak"));
    assert.ok(events.some((event) => event.k === "js5-batch"));
    const crumbs = store.getSession().crumbs ?? [];
    assert.ok(crumbs.some((crumb) => crumb.k === "js5-peak"));
    assert.equal(crumbs.some((crumb) => crumb.k === "js5-batch"), false);
});
