import "./browser-self";
import assert from "node:assert/strict";
import { test } from "node:test";

import { newDrawRange } from "../render/DrawRange";
import { LocAnimated } from "../render/loc/LocAnimated";
import { takeLocLooks } from "../render/loader/SdMapDataLoader";
import { LocUpdates } from "../render/webgpu/locUpdates";
import { WebGPUMapSquare } from "../render/webgpu/WebGPUMapSquare";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { createCacheVm } from "../scripts/cache/cs2-sweep";

const [PLAIN, WARNING, HIT] = [36149, 36150, 36151];
const FLOOR = 22;
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 40));

test("an instance keeps the floor as it was lit and bakes the tile's other looks beside it", () => {
    const { info, cache } = createCacheVm();
    const f = getCacheLoaderFactory(info, cache);
    const loader = new LocModelLoader(f.getLocTypeLoader(), f.getModelLoader(), f.getTextureLoader(),
        f.getSeqTypeLoader(), f.getSeqFrameLoader(), f.getSkeletalSeqLoader());
    const lit = loader.getModelAnimated(loader.locTypeLoader.load(PLAIN), FLOOR, 1, -1, -1)!;
    const tile = { floorDecoration: { flags: (1 << 6) | FLOOR } };
    const scene: any = { tiles: [[], [[], [undefined, undefined, tile, tile]]] };
    const at = (interactId: number, y: number): any =>
        ({ model: lit, interactId, level: 1, sceneX: 192, sceneZ: y * 128 + 64 });
    const wall = at(36112, 2);
    const models = [at(PLAIN, 2), wall, at(HIT, 3)];
    const baked: [unknown, number][] = [];
    const buffer: any = { addModelAnimFrame: (model: unknown, _alpha: boolean, _n: unknown, _d: boolean, id: number) => {
        baked.push([model, id]);
        return newDrawRange(baked.length * 12, 3);
    } };
    const groups = takeLocLooks(loader, scene, models, buffer);
    assert.deepEqual(models, [wall], "other scenery stays merged");
    assert.deepEqual(groups.map(({ anim, locs }) => [anim.looks, anim.frames.length, locs[0].entity.rotation]),
        [[[PLAIN, WARNING, HIT], 3, 1], [[PLAIN, WARNING, HIT], 3, 1]]);
    assert.ok(baked.slice(0, 2).every(([model, id]) => model === lit && id === PLAIN), "the scene's own lit model");
    assert.equal(baked.length, 10, "both tiles share the warning look; each look is an opaque and an alpha range");
});

/** A drawn instance scene at 6400,6400 with one plain and one warning tile. */
function fixture() {
    const looks = [PLAIN, WARNING, HIT];
    const frames = looks.map((_, i) => newDrawRange(i * 12, 3));
    const loc = (id: number, x: number) => new LocAnimated(0, -1, -1, -1, -1, -1, -1, -1,
        { frames, framesAlpha: undefined, looks }, undefined as any, 0, false, id, x * 128 + 64, 64, 1, 0);
    const square: any = Object.create(WebGPUMapSquare.prototype);
    Object.assign(square, {
        locsAnimated: [loc(PLAIN, 1), loc(WARNING, 2)],
        tileLocOffsetsByLevel: [new Uint32Array(5), Uint32Array.of(0, 0, 1, 2, 2)],
        tileLocIdsByLevel: [new Int32Array(0), Int32Array.of(PLAIN, WARNING)],
        locDataChangedListeners: new Set(), getLocalTileSpan: () => 4,
        getRenderBaseWorldX: () => 6400, getRenderBaseWorldY: () => 6400,
    });
    const builds: string[] = [];
    const renderer: any = {
        instanceActive: true, instanceSceneMap: { mapX: 100, mapY: 100 },
        instances: { hasPendingWork: () => false },
        addedLocs: new Map(), locOverrides: new Map(), locSpawns: new Map(), worldEntityOverlays: new Map(),
        mapManager: { getMap: () => square, getMapForWorldTile: () => square, loadingMapIds: new Set() },
        osrsClient: { locTypeLoader: { load: (id: number) => ({ id, name: "null", actions: [], seqId: -1 }) } },
        queueLocReload: (_x: number, _y: number, group: string) => builds.push(group),
        scheduleInstanceLocRebuild: () => builds.push("scene"),
    };
    return { square, renderer, builds, updates: new LocUpdates(renderer) };
}
const shown = (square: any) => square.locsAnimated.map((loc: LocAnimated) => loc.drawFrame());

test("a tile's look changes without a build, and plugins hear of a tick's changes once", async () => {
    const { square, builds, updates } = fixture();
    const before = square.tileLocIdsByLevel[1];
    let heard = 0;
    square.locDataChangedListeners.add(() => heard++);
    updates.onLocAddChange(WARNING, { x: 6401, y: 6400 }, 1, FLOOR, 0);
    updates.onLocAddChange(HIT, { x: 6402, y: 6400 }, 1, FLOOR, 0);
    await flush();
    assert.deepEqual(builds, []);
    assert.deepEqual(shown(square), [1, 2]);
    assert.equal(heard, 1);
    assert.deepEqual([[...before], [...square.tileLocIdsByLevel[1]]], [[PLAIN, WARNING], [WARNING, HIT]]);
    updates.onLocAddChange(PLAIN, { x: 6401, y: 6400 }, 1, FLOOR, 0);
    await flush();
    assert.deepEqual([shown(square), builds], [[0, 2], []]);
});

test("a scene built from before a change shows the look the server last set", async () => {
    const { renderer, updates } = fixture();
    updates.onLocAddChange(HIT, { x: 6401, y: 6400 }, 1, FLOOR, 0);
    await flush();
    const late = fixture().square;
    late.showLocLooks(renderer.addedLocs);
    assert.deepEqual(shown(late), [2, 1]);
});

test("a tile the scene doesn't hold, a turned one and other objects are still built", async () => {
    for (const [id, x, rotation] of [[WARNING, 6403, 0], [WARNING, 6401, 1], [36112, 6401, 0]]) {
        const { builds, updates } = fixture();
        updates.onLocAddChange(id, { x, y: 6400 }, 1, FLOOR, rotation);
        await flush();
        assert.deepEqual(builds, ["loc"], `${id} at ${x}`);
    }
});
