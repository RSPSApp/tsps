import assert from "node:assert/strict";

import { PlayerPoseGeometry, touch } from "../render/webgpu/actors/actorPlayers";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

/**
 * PlayerPoseGeometry.resolve runs for every player on every frame. A player in the same pose gets
 * the same key string and the same result object frame after frame, so the pose rows, the uploaded
 * pose check and the geometry cache compare them at once. Each must still change exactly when what
 * it was built from changes.
 */
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(cacheInfo, CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files));

// 1. poseKeyFor gives exactly the key the old inline template built, for any sequence of inputs
// on any player slot, including a slot reused by another player.
{
    const geometry: any = new PlayerPoseGeometry({ textureLoader: factory.getTextureLoader() } as any, new Map(), new Set(), () => {});
    const oldKey = (appKey: string, seqId: number, frameIdx: number, cycleKey: string,
        overlaySeqId: number | undefined, overlayFrameIdx: number | undefined, precisionKey: string, normalKey: string) => {
        const overlayKey = overlaySeqId !== undefined && overlayFrameIdx !== undefined
            ? `|${overlaySeqId | 0}|${overlayFrameIdx | 0}` : "";
        return `${appKey}|${seqId}|${frameIdx}${cycleKey}${overlayKey}${precisionKey}${normalKey}`;
    };
    let seed = 99;
    // The high bits: an LCG's low bits repeat in short cycles, which would hide single-field changes.
    const pick = <T>(values: T[]): T => values[((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 16) % values.length];
    const last = new Map<number, { args: unknown[]; key: string }>();
    let reused = 0;
    for (let i = 0; i < 5000; i++) {
        const pid = pick([0, 1, 2, 3]);
        const args: [string, number, number, string, number | undefined, number | undefined, string, string] = [
            pick(["a1.b2|1,2|full", "a1.b3|1,2|full", "zz|full~gear3"]),
            pick([808, 819, 1156]),
            pick([0, 1, 2]),
            pick(["", "~1:0.5~off", "~end:0.25~2:0.75"]),
            pick([undefined, 819]),
            pick([undefined, 0, 3]),
            pick(["", ":precise"]),
            pick(["", ":vanilla-normals"]),
        ];
        const key = geometry.poseKeyFor(pid, ...args);
        assert.equal(key, oldKey(...args), `call ${i} builds the same key as before`);
        const previous = last.get(pid);
        if (previous && JSON.stringify(previous.args) === JSON.stringify(args)) {
            assert.equal(key, previous.key);
            reused++;
        }
        last.set(pid, { args, key });
    }
    assert.ok(reused > 0, `some calls repeat their player's last inputs (${reused})`);
    // Each input alone changes the key of a player whose other inputs stay the same.
    const base: [string, number, number, string, number | undefined, number | undefined, string, string] =
        ["app", 808, 0, "", undefined, undefined, "", ""];
    const alone: [number, unknown][] = [[0, "app-2"], [1, 819], [2, 1], [3, "~1:0.5~off"], [4, 819], [5, 3],
        [6, ":precise"], [7, ":vanilla-normals"]];
    for (const [index, value] of alone) {
        geometry.poseKeyFor(9, ...base);
        const changed = [...base] as typeof base;
        (changed as unknown[])[index] = value;
        if (index === 4) changed[5] = 0; // an overlay needs both its sequence and its frame
        if (index === 5) changed[4] = 819;
        assert.equal(geometry.poseKeyFor(9, ...changed), oldKey(...changed), `input ${index} alone changes the key`);
    }
    geometry.poseKeyFor(9, "app", 808, 0, "", 819, 0, "", "");
    assert.equal(geometry.poseKeyFor(9, "app", 808, 0, "", 819, 3, "", ""), "app|808|0|819|3", "the overlay frame alone");
    geometry.clear();
    assert.equal(geometry.poseKeys.length, 0, "clear drops the kept keys");
}

// 2. Through resolve: a player standing in one frame gets the same key and the same result object;
// the next frame gets a new one, and coming back to the frame gives the first object again.
{
    const client: any = {
        textureLoader: factory.getTextureLoader(),
        seqTypeLoader: factory.getSeqTypeLoader(),
        seqFrameLoader: factory.getSeqFrameLoader(),
        clientPlugins: { hdSettings: () => ({ removeVertexSnapping: true }), smoothsPlayer: () => false },
    };
    const obj = factory.getObjTypeLoader().load(1127); // rune platebody
    const baseModel = factory.getModelLoader().getModel(obj.maleModel)!.light(client.textureLoader, 64, 850, -30, -50, -30);
    let frame = 0;
    let appKey = "app-1";
    client.playerEcs = {
        getAnimSeqId: () => -1, getAnimMovementSeqId: () => 808, getAnimSeq: () => 808, getAnimSeqDelay: () => 0,
        getAppearance: () => ({ getCacheKey: () => appKey }), getServerIdForIndex: () => 7,
    };
    client.playerAnimController = {
        getMovementSequenceState: () => ({ seqId: 808, frame }),
        getSequenceState: () => undefined,
    };
    const geometry: any = new PlayerPoseGeometry(client, new Map(), new Set(), () => {});
    geometry.baseForAppearance = () => ({ baseModel, baseCenterX: 0, baseCenterZ: 0 });

    const first = geometry.resolve(5);
    assert.ok(first?.matrices, "the idle pose is posed on the GPU");
    assert.equal(first.poseKey, "app-1|808|0:precise");
    assert.equal(first.key, "rest:app-1", "drawn with the appearance's rest mesh");
    assert.equal(geometry.resolve(5), first, "the next frame in the same pose returns the same result");
    assert.equal(geometry.resolve(5).poseKey, first.poseKey);

    frame = 1;
    const second = geometry.resolve(5);
    assert.notEqual(second, first, "the next animation frame is a new result");
    assert.equal(second.poseKey, "app-1|808|1:precise");
    assert.notEqual(second.matrices, first.matrices);
    assert.equal(second.opaqueVertices, first.opaqueVertices, "on the same rest mesh");

    frame = 0;
    assert.equal(geometry.resolve(5), first, "back in the first frame: the first result");
    assert.equal(geometry.resolve(6), first, "another player in the same pose shares it");

    appKey = "app-2";
    const changed = geometry.resolve(5);
    assert.notEqual(changed, first, "a new appearance is a new result");
    assert.equal(changed.key, "rest:app-2");
    assert.equal(changed.poseKey, "app-2|808|0:precise");

    // A pose that finishes streaming keeps its key with new matrices: the result follows them.
    appKey = "app-1";
    const streamed = new Float32Array(first.matrices);
    geometry.poseCache.set(first.poseKey, streamed);
    const restreamed = geometry.resolve(5);
    assert.notEqual(restreamed, first, "new matrices at the same key are a new result");
    assert.equal(restreamed.matrices, streamed);

    // A result never inherits geometry keys the renderer put on its rest mesh.
    const rest = geometry.restCache.get("app-1");
    rest.geometryKeys = { from: "rest:app-1", opaque: "x", alpha: "y" };
    geometry.poseCache.set(first.poseKey, new Float32Array(first.matrices));
    assert.equal(geometry.resolve(5).geometryKeys, undefined);
}

// 3. An LRU hit moves to the back only once the map is near full, so in-use entries still outlive
// the evictions that start when it fills.
{
    const cache = new Map<string, number>([["a", 1], ["b", 2], ["c", 3]]);
    touch(cache, "a", 1, 8);
    assert.deepEqual([...cache.keys()], ["a", "b", "c"], "a map well under its limit keeps its order");
    for (const key of ["d", "e", "f", "g"]) cache.set(key, 0);
    touch(cache, "a", 1, 8);
    assert.deepEqual([...cache.keys()], ["b", "c", "d", "e", "f", "g", "a"], "past three quarters a hit moves to the back");
}

console.log("Player pose keys and results are kept while a player's pose is unchanged");
