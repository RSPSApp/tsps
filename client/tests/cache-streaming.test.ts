import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { CacheFiles } from "../rs/cache/CacheFiles";

import { SoundEffectSystem, type PlaySoundOptions } from "../game/audio/SoundEffectSystem";
import { ClientScriptLoader } from "../game/cs2/ClientScriptLoader";
import type { SoundEffectLoader } from "../rs/audio/SoundEffectLoader";
import type { RawSoundData } from "../rs/audio/legacy/SoundEffect";
import { GroupMissingError } from "../rs/cache/js5/GroupMissingError";
import { parseContentRange, validatePartialContentResponse } from "../rs/cache/js5/HttpRange";
import { PresenceBitset } from "../rs/cache/js5/PresenceBitset";
import { rebuildGroundItemsForMap } from "../render/render/draw3";

async function serviceWorkerLeavesRequestsAndCachesAlone(): Promise<void> {
    const handlers = new Map<string, (event: any) => void>();
    let claimed = 0;
    // No `caches` in here: a worker that looks for them throws.
    runInNewContext(readFileSync(new URL("../public/service-worker.js", import.meta.url), "utf8"), {
        self: { addEventListener: (name: string, handler: (event: any) => void) => handlers.set(name, handler),
            skipWaiting: async () => {}, clients: { claim: async () => { claimed++; } } },
    });
    const completions: Promise<void>[] = [];
    for (const step of ["install", "activate"])
        handlers.get(step)!({ waitUntil: (promise: Promise<void>) => completions.push(promise) });
    await Promise.all(completions);
    assert.equal(claimed, 1);
    assert.equal(handlers.has("fetch"), false, "a fetch listener makes WebKit download the client again on every reload");
}

function contentRangeParsing(): void {
    assert.deepEqual(parseContentRange("bytes 10-19/100"), {
        start: 10,
        endExclusive: 20,
        total: 100,
    });
    assert.deepEqual(parseContentRange("bytes 0-0/*"), {
        start: 0,
        endExclusive: 1,
        total: undefined,
    });
    assert.equal(parseContentRange("bytes 10-9/100"), undefined);
    assert.equal(parseContentRange("bytes 0-100/100"), undefined);
    assert.equal(parseContentRange("garbage"), undefined);
}

function exactRangeValidation(): void {
    const valid = new Response(new Uint8Array(10), {
        status: 206,
        headers: { "Content-Range": "bytes 10-19/100" },
    });
    assert.deepEqual(validatePartialContentResponse(valid, 10, 20, "cache.dat2"), {
        start: 10,
        endExclusive: 20,
        total: 100,
    });

    const missingHeader = new Response(new Uint8Array(10), { status: 206 });
    assert.throws(
        () => validatePartialContentResponse(missingHeader, 10, 20, "cache.dat2"),
        /Invalid Content-Range/,
    );

    const wrongRange = new Response(new Uint8Array(10), {
        status: 206,
        headers: { "Content-Range": "bytes 20-29/100" },
    });
    assert.throws(
        () => validatePartialContentResponse(wrongRange, 10, 20, "cache.dat2"),
        /Unexpected Content-Range/,
    );
}

function sectorPresenceTracking(): void {
    const presence = PresenceBitset.forSectorCount(20, false);
    assert.equal(presence.hasSectors(3, 4), false);
    presence.markSectors(3, 4);
    assert.equal(presence.hasSectors(3, 4), true);
    assert.equal(presence.hasSectors(2, 5), false);
    presence.markSectors(0, 16);
    assert.equal(presence.hasSectors(0, 16), true);
    assert.equal(presence.hasSectors(19, 2), false);
}

async function clientScriptRetryLifecycle(): Promise<void> {
    const originalSetTimeout = globalThis.setTimeout;
    (globalThis as any).setTimeout = (callback: () => void) => {
        queueMicrotask(callback);
        return 0;
    };

    try {
        const script = { id: 10 } as any;
        const loader = new ClientScriptLoader({} as any);
        let attempts = 0;
        (loader as any).tryLoad = () => {
            attempts++;
            if (attempts < 3) throw new GroupMissingError(12, 10, 0, 1);
            return script;
        };

        const first = loader.loadWithRetry(10);
        const duplicate = loader.loadWithRetry(10);
        assert.equal(first, duplicate);
        assert.equal(await first, script);
        assert.equal(attempts, 3);

        const absentLoader = new ClientScriptLoader({} as any);
        let absentAttempts = 0;
        (absentLoader as any).tryLoad = () => {
            absentAttempts++;
            return null;
        };
        assert.equal(await absentLoader.loadWithRetry(11), null);
        assert.equal(absentAttempts, 1);

        const exhaustedLoader = new ClientScriptLoader({} as any);
        let exhaustedAttempts = 0;
        (exhaustedLoader as any).tryLoad = () => {
            exhaustedAttempts++;
            throw new GroupMissingError(12, 12, 0, 1);
        };
        assert.equal(await exhaustedLoader.loadWithRetry(12), null);
        assert.equal(exhaustedAttempts, 20);
    } finally {
        globalThis.setTimeout = originalSetTimeout;
    }
}

async function soundRetryLifecycle(): Promise<void> {
    const raw: RawSoundData = {
        sampleRate: 22050,
        samples: new Int8Array([1]),
        start: 0,
        end: 0,
    };
    let resolveRetry!: (value: RawSoundData | undefined) => void;
    let retryCalls = 0;
    const retry = new Promise<RawSoundData | undefined>((resolve) => {
        resolveRetry = resolve;
    });
    const system = new SoundEffectSystem({
        loadWithRetry: () => {
            retryCalls++;
            return retry;
        },
    } as unknown as SoundEffectLoader);
    const plays: Array<{ options: PlaySoundOptions; elapsedMs: number }> = [];
    (system as any).playSoundEffectInternal = (
        _soundId: number,
        options: PlaySoundOptions,
        elapsedMs: number,
    ) => plays.push({ options, elapsedMs });

    (system as any).retryMissingSound(10, { position: { x: 1, y: 1 } });
    (system as any).retryMissingSound(10, { position: { x: 2, y: 2 } });
    assert.equal(retryCalls, 1);
    resolveRetry(raw);
    await retry;
    await Promise.resolve();
    assert.deepEqual(
        plays.map(({ options }) => options),
        [{ position: { x: 1, y: 1 } }, { position: { x: 2, y: 2 } }],
    );
    assert.equal(plays.every(({ elapsedMs }) => elapsedMs >= 0), true);
    assert.equal(
        (SoundEffectSystem as any).remainingDelayMs({ delayMs: 120 }, 0.04, 60),
        100,
    );
    assert.equal((SoundEffectSystem as any).remainingDelayMs({}, 0.04, 60), 0);
    assert.deepEqual(
        (SoundEffectSystem as any).expandFiniteLoop(new Float32Array([0, 1, 2, 3]), 1, 3, 2),
        new Float32Array([0, 1, 2, 1, 2, 1, 2, 3]),
    );

    // More than 10 client cycles (200 ms) past its delay, a sound that lands is dropped, as OSRS's queue does.
    const realNow = performance.now;
    try {
        let now = 1000;
        performance.now = () => now;
        for (const [landsAfter, expected] of [[200, [0, 120]], [201, [120]], [321, []]] as const) {
            plays.length = 0;
            now = 1000;
            (system as any).retryMissingSound(12, {});
            (system as any).retryMissingSound(12, { delayMs: 120 });
            now += landsAfter;
            await retry;
            await Promise.resolve();
            assert.deepEqual(
                plays.map(({ options }) => options.delayMs ?? 0),
                expected,
                `landing after ${landsAfter} ms`,
            );
        }

        // A dropped sound keeps its decode: its next play starts at once instead of decoding, and dropping, again.
        let loads = 0;
        const slow = new SoundEffectSystem({
            available: () => true,
            decodesOffThread: true,
            loadWithRetry: () => {
                loads++;
                return retry;
            },
        } as unknown as SoundEffectLoader);
        (slow as any).ensureContext = () => ({ state: "running" });
        let starts = 0;
        (slow as any).startOneShot = () => starts++;
        slow.playSoundEffect(13);
        now += 201;
        await retry;
        await Promise.resolve();
        assert.equal(starts, 0, "a first play that lands too late is dropped");
        slow.playSoundEffect(13);
        assert.deepEqual([starts, loads], [1, 1], "the next play starts at once, without another decode");
    } finally {
        performance.now = realNow;
    }

    let resolveDisposedRetry!: (value: RawSoundData | undefined) => void;
    const disposedRetry = new Promise<RawSoundData | undefined>((resolve) => {
        resolveDisposedRetry = resolve;
    });
    const disposedSystem = new SoundEffectSystem({
        loadWithRetry: () => disposedRetry,
    } as unknown as SoundEffectLoader);
    let playedAfterDispose = false;
    (disposedSystem as any).playSoundEffectInternal = () => {
        playedAfterDispose = true;
    };
    (disposedSystem as any).retryMissingSound(11, {});
    disposedSystem.dispose();
    resolveDisposedRetry(raw);
    await disposedRetry;
    await Promise.resolve();
    assert.equal(playedAfterDispose, false);
}

function sequenceSoundSelection(): void {
    const system = new SoundEffectSystem({} as SoundEffectLoader);
    const plays: Array<{ soundId: number; options: PlaySoundOptions }> = [];
    (system as any).playSoundEffect = (soundId: number, options: PlaySoundOptions) =>
        plays.push({ soundId, options });

    const originalRandom = Math.random;
    Math.random = () => 0.25;
    try {
        system.handleSeqFrameSounds(
            [
                { id: 10, weight: 50, loops: 1, location: 4, attenuation: 2 },
                { id: 11, weight: 50, loops: 1, location: 4, attenuation: 3 },
            ],
            { position: { x: 64, y: 64 }, isLocalPlayer: false },
        );
    } finally {
        Math.random = originalRandom;
    }
    assert.deepEqual(plays, [
        {
            soundId: 10,
            options: {
                loops: 0,
                position: { x: 64, y: 64 },
                radius: 512,
                distanceFadeCurve: undefined,
                isLocalPlayer: false,
                attenuation: 2,
                source: undefined,
            },
        },
    ]);

    system.handleSeqFrameSounds([{ id: 12, loops: 1, location: 0 }], {
        isLocalPlayer: false,
    });
    assert.equal(plays.length, 1);
    system.handleSeqFrameSounds([{ id: 12, loops: 1, location: 0 }], {
        isLocalPlayer: true,
    });
    system.handleSeqFrameSounds([{ id: 12, loops: 1, location: 0 }], {
        isLocalPlayer: true,
    });
    assert.equal(plays.length, 3);
}

function ambientSoundsRetryMissingCacheGroups(): void {
    const system = new SoundEffectSystem({} as SoundEffectLoader);
    (system as any).decode = () => undefined;
    const active = {
        instance: { locId: 1 },
        loopSoundId: undefined,
        currentSoundIndex: -1,
        nextChangeTime: 5,
    };

    (system as any).startLoopSource(active, 10, {}, 5);
    assert.equal(active.loopSoundId, undefined);
    (system as any).playOverlaySound(
        "1",
        active,
        { soundIds: [10], loopSequentially: false },
        {},
        5,
    );
    assert.equal(active.nextChangeTime, 5);
}

function groundItemsRetryUntilRendererReady(): void {
    const stack = [{}] as any;
    assert.equal(rebuildGroundItemsForMap({} as any, {} as any, stack), true);
    assert.equal(rebuildGroundItemsForMap({} as any, {} as any, undefined), false);
}

async function cacheWritesUseOrdinaryByteChunks(): Promise<void> {
    const globals = globalThis as any;
    const original = { caches: globals.caches, fetch: globals.fetch };
    try {
        for (const shared of [false, true]) {
            let writes = 0;
            globals.caches = { open: async () => ({
                match: async () => undefined,
                put: async (_path: string, response: Response) => {
                    const reader = response.body!.getReader();
                    const { value } = await reader.read();
                    assert.ok(value!.buffer instanceof ArrayBuffer, "Response chunks must use ordinary ArrayBuffers");
                    assert.deepEqual([...value!], [1, 2, 3]);
                    assert.equal((await reader.read()).done, true);
                    writes++;
                },
            }) };
            globals.fetch = async () => new Response(new Uint8Array([1, 2, 3]));
            const data = await CacheFiles.fetchSingleIndex("/cache/", "test", 0, shared);
            assert.ok(data);
            assert.equal(data instanceof SharedArrayBuffer, shared, "worker sharing must remain intact");
            assert.deepEqual([...new Uint8Array(data)], [1, 2, 3]);
            assert.equal(writes, 1);
        }
    } finally {
        Object.assign(globals, original);
    }
}

// A gameframe redraw and the timers run ~170 scripts between them; a smaller cache evicts them in
// turn, so every redraw unzips and parses them all again.
function clientScriptsStayCachedAcrossRedraws(): void {
    let reads = 0;
    const archive = { getFile: () => ({ data: new Int8Array(1) }) };
    const loader = new ClientScriptLoader({
        getCacheSystem: () => ({ getIndex: () => ({ getArchive: () => (reads++, archive) }) }) as any,
    });
    (loader as any).parse = (id: number) => ({ id, instructions: [], intOperands: [], stringOperands: [] });
    for (let redraw = 0; redraw < 3; redraw++) {
        for (let id = 1000; id < 1300; id++) assert.equal(loader.load(id)?.id, id);
    }
    assert.equal(reads, 300, "each script is read from the cache once");
}

async function main(): Promise<void> {
    await cacheWritesUseOrdinaryByteChunks();
    await serviceWorkerLeavesRequestsAndCachesAlone();
    contentRangeParsing();
    exactRangeValidation();
    sectorPresenceTracking();
    groundItemsRetryUntilRendererReady();
    sequenceSoundSelection();
    ambientSoundsRetryMissingCacheGroups();
    await clientScriptRetryLifecycle();
    clientScriptsStayCachedAcrossRedraws();
    await soundRetryLifecycle();
    console.log("Cache streaming regression tests passed");
}

void main();
