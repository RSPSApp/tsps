import assert from "node:assert/strict";
import test from "node:test";

import { DiagnosticsStore } from "../game/diagnostics/DiagnosticsStore";
import { instrumentConsole } from "../game/diagnostics/ConsoleCapture";
import { DIAG_KEYS, type DiagnosticsStorage } from "../game/diagnostics/DiagnosticsTypes";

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
test("named allocation events reach crumbs and survive console spam", () => {
    const storage = new MemoryStorage();
    const clock = { now: 1_000_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds() });
    const MB = 1_048_576;
    store.allocation(
        "geo-alloc",
        12 * MB,
        "map 1,2 +12.0MB",
        { mapX: 1, mapY: 2, bytes: 12 * MB, geoMB: 50, loadedMaps: 3 },
        { immediateBytes: 2 * MB, immediateTotal: 4 * MB },
    );
    store.allocation(
        "geo-free",
        -1 * MB,
        "map 3,4 -1.0MB",
        { mapX: 3, mapY: 4, bytes: 1 * MB },
        { immediateBytes: 2 * MB, immediateTotal: 4 * MB },
    );
    store.allocation(
        "geo-free",
        -1 * MB,
        "map 5,6 -1.0MB",
        { mapX: 5, mapY: 6, bytes: 1 * MB },
        { immediateBytes: 2 * MB, immediateTotal: 4 * MB },
    );
    store.heartbeat();
    const events = store.getSession().events;
    assert.ok(events.some((event) => event.k === "geo-alloc" && event.d?.bytes === 12 * MB));
    assert.ok(events.some((event) => event.k === "geo-free" && event.d?.bytes === -2 * MB));
    const crumbs = store.getSession().crumbs ?? [];
    assert.ok(crumbs.some((crumb) => crumb.k === "geo-alloc" && crumb.d?.bytes === 12 * MB));
    assert.ok(crumbs.some((crumb) => crumb.k === "geo-free" && crumb.d?.bytes === -2 * MB));
    const saved = JSON.parse(storage.getItem(DIAG_KEYS.active) ?? "{}");
    assert.ok(saved.crumbs?.some((crumb: { k?: string }) => crumb.k === "geo-alloc"));

    for (let i = 0; i < 200; i++) {
        clock.perf += 1;
        store.mark("console", `spam-${i}`, {}, "log");
    }
    assert.ok((store.getSession().crumbs ?? []).some((crumb) => crumb.k === "geo-alloc"));
});

test("resource samples emit cache-growth, image-burst, gpu and UI/audio/wasm allocation crumbs", () => {
    const storage = new MemoryStorage();
    const clock = { now: 2_000_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds() });
    const MB = 1_048_576;
    store.noteRenderSample({
        t: 0,
        fps: 30,
        frame: 33,
        js: 4,
        w: 800,
        h: 400,
        sw: 800,
        sh: 400,
        cacheMb: 42,
        cacheSparseMb: 10,
        cacheFilesMb: 32,
        imgCount: 10,
        imgDecBytes: 1 * MB,
        gpuTexBytes: 10 * MB,
        gpuFbBytes: 2 * MB,
        uiBytes: 1 * MB,
        audioBytes: 1 * MB,
        wasmBytes: 1 * MB,
    });
    store.noteRenderSample({
        t: 2_000,
        fps: 30,
        frame: 33,
        js: 4,
        w: 1000,
        h: 600,
        sw: 1000,
        sh: 600,
        cacheMb: 52,
        cacheSparseMb: 20,
        cacheFilesMb: 32,
        imgCount: 25,
        imgDecBytes: 5 * MB,
        gpuTexBytes: 14 * MB,
        gpuFbBytes: 5 * MB,
        uiBytes: 8 * MB,
        audioBytes: 8 * MB,
        wasmBytes: 8 * MB,
        js5InFlight: 3,
        js5FetchedBytes: 10 * MB,
        js5FetchedGroups: 7,
        prefetchActive: false,
        prefetchRemainingBytes: 0,
    });
    const kinds = new Set(
        store.getSession().crumbs?.map((crumb) => crumb.k) ?? [],
    );
    for (const kind of [
        "cache-growth",
        "image-burst",
        "tex-upload",
        "fb-resize",
        "ui-layer-alloc",
        "audio-decode",
        "wasm-grow",
    ]) {
        assert.ok(kinds.has(kind), `crumb ${kind} present`);
    }
    const growth = store
        .getSession()
        .events.find((event) => event.k === "cache-growth");
    assert.equal(growth?.d?.cacheMB, 52);
    assert.equal(growth?.d?.cacheSparseMB, 20);
    assert.equal(growth?.d?.cacheFilesMB, 32);
    assert.equal(growth?.d?.js5InFlight, 3);
    assert.equal(growth?.d?.js5FetchedGroups, 7);
    assert.equal(growth?.d?.prefetchActive, false);
});

test("console capture truncates and rate-limits floods while preserving warnings and errors", () => {
    const storage = new MemoryStorage();
    const clock = { now: 3_000_000, perf: 0 };
    const store = makeStore(storage, clock, { randomId: makeIds() });
    const passedThrough: string[] = [];
    const fakeConsole: Record<"debug" | "log" | "info" | "warn" | "error", (...args: unknown[]) => void> = {
        debug: () => {},
        log: (...args) => passedThrough.push(args.join(" ")),
        info: () => {},
        warn: (...args) => passedThrough.push(args.join(" ")),
        error: (...args) => passedThrough.push(args.join(" ")),
    };
    const detach = instrumentConsole(store, fakeConsole);
    for (let i = 0; i < 80; i++) fakeConsole.log("x".repeat(1_000));
    for (let i = 0; i < 40; i++) fakeConsole.log(`unique-${i}`);
    fakeConsole.warn("warn-keep", "important");
    fakeConsole.error("error-keep");
    detach();

    const events = store.getSession().events;
    const consoles = events.filter((event) => event.k === "console");
    assert.ok(consoles.length < 60, `console events stay bounded (${consoles.length})`);
    assert.ok(consoles.every((event) => (event.m?.length ?? 0) <= 500));
    assert.ok(consoles.some((event) => event.l === "warn" && event.m?.includes("warn-keep")));
    assert.ok(consoles.some((event) => event.l === "error" && event.m?.includes("error-keep")));
    const suppressed = events.find((event) => event.k === "console-suppressed");
    assert.ok(suppressed, "suppressed summary emitted");
    assert.ok(Number(suppressed?.d?.count) > 0);
    assert.equal(typeof suppressed?.d?.first, "string");
    assert.ok(store.getSession().crumbs?.some((crumb) => crumb.k === "console-suppressed"));
    assert.equal(passedThrough.length, 122, "original console methods still receive every call");
});

test("compact crash digest with round-2 byte fields stays within digest and stored caps", () => {
    const storage = new MemoryStorage();
    const clock = { now: 4_000_000, perf: 0 };
    const randomId = makeIds();
    const MB = 1_048_576;
    const crashed = makeStore(storage, clock, { randomId });
    for (let i = 0; i < 80; i++) {
        clock.perf += 20;
        crashed.mark("console", `event-${i} ${"z".repeat(120)}`, { i }, "info");
    }
    const phase = crashed.beginPhase("client-init");
    clock.perf += 30;
    phase("ready");
    for (let i = 0; i < 20; i++) {
        clock.perf += 50;
        crashed.noteRenderSample({
            t: clock.perf,
            fps: 28 - i,
            frame: 35,
            js: 5,
            w: 1000,
            h: 500,
            sw: 1000,
            sh: 500,
            cacheMb: 42 + i,
            cacheSparseMb: 10 + i,
            cacheFilesMb: 32,
            imgCount: 10 + i,
            imgDecBytes: (20 + i) * MB,
            gpuTexBytes: (64 + i) * MB,
            gpuFbBytes: 35 * MB,
            gpuBufBytes: (40 + i) * MB,
            uiLayers: 30,
            uiBytes: 12 * MB,
            audioBytes: 8 * MB,
            wasmBytes: 16 * MB,
            js5InFlight: 3,
            js5FetchedBytes: 22 * MB,
            js5FetchedGroups: 9,
            prefetchActive: false,
            prefetchRemainingBytes: 0,
        });
    }
    crashed.allocation(
        "geo-alloc",
        12 * MB,
        "map 1,2 +12.0MB",
        { mapX: 1, mapY: 2, bytes: 12 * MB, geoMB: 50, loadedMaps: 3 },
        { immediate: true },
    );
    crashed.heartbeat({ state: "LOGGED_IN" });
    clock.now += 10_000;
    clock.perf += 10_000;
    const reloaded = makeStore(storage, clock, { randomId });
    const crash = reloaded.getLastCrash();
    assert.ok(crash);
    const pretty = reloaded.digestJson(crash.id);
    assert.ok(pretty.length <= 60_000, `digest pretty is ${pretty.length} chars`);
    const parsed = JSON.parse(pretty);
    assert.equal(parsed.summary.maxGpuTexMB, 83);
    assert.equal(parsed.summary.maxGpuFbMB, 35);
    assert.equal(parsed.summary.maxCacheSparseMB, 29);
    assert.equal(parsed.summary.maxImgDecMB, 39);
    assert.ok(parsed.crumbs?.some((crumb: { k?: string }) => crumb.k === "geo-alloc"));
    assert.ok(parsed.crumbs?.some((crumb: { k?: string }) => crumb.k === "cache-growth"));
    const storedDigest = storage.getItem(DIAG_KEYS.lastDigest);
    if (storedDigest) {
        assert.ok(storedDigest.length <= 28_000, `stored digest is ${storedDigest.length} chars`);
    }
});
