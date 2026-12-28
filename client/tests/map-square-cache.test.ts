import assert from "node:assert/strict";
import { cacheKey, cachePrefix, isCacheable, MAX_SQUARES, shouldStore } from "../game/worker/MapSquareCache";
import { MapManager } from "../game/MapManager";
import { ByteBuffer } from "../rs/io/ByteBuffer";
import { ArchiveTypeLoader, BaseTypeLoader } from "../rs/config/TypeLoader";
import { Type } from "../rs/config/Type";

const info: any = { game: "oldschool", environment: "live", name: "c1", revision: 230, timestamp: "t", size: 5 };
const input: any = {
    persistentCache: true, mapX: 50, mapY: 50, maxLevel: 3, loadNpcs: true,
    smoothTerrain: true, minimizeDrawCalls: false, loadedTextureIds: new Set([1]),
};

assert.equal(cacheKey(info, input, "a"), cacheKey(info, { ...input, mapProfileEnabled: true, loadedTextureIds: new Set() }, "a"));
assert.notEqual(cacheKey(info, input, "a"), cacheKey(info, { ...input, mapX: 51 }, "a"));
assert.notEqual(cacheKey(info, input, "a"), cacheKey(info, { ...input, smoothTerrain: false }, "a"));
assert.notEqual(cacheKey(info, input, "a"), cacheKey(info, input, "b"));
assert.notEqual(cacheKey(info, input, "a"), cacheKey({ ...info, revision: 231 }, input, "a"));
assert.notEqual(cachePrefix(cacheKey(info, input, "a")), cachePrefix(cacheKey({ ...info, revision: 231 }, input, "a")));
assert.equal(cacheKey(info, { ...input, minimapLevel: 0 }, "a"), cacheKey(info, { ...input, minimapLevel: 1 }, "a"),
    "geometry is reusable across planes; missing minimaps load independently");
assert.notEqual(cacheKey(info, { ...input, weatherGround: true }, "a"), cacheKey(info, input, "a"),
    "ordinary and weather ground builds cannot substitute for one another");
assert.equal(new Set([false, true].flatMap(hdMaterials => [false, true].flatMap(weatherGround =>
    [false, true].map(roofCutawayGeometry =>
        cacheKey(info, { ...input, hdMaterials, weatherGround, roofCutawayGeometry }, "a"))))).size, 8,
    "stock and 117 HD each need distinct weather and cutaway entries");
assert.equal(cacheKey(info, { ...input, farOnly: true, weatherGround: true, roofCutawayGeometry: true }, "a"),
    cacheKey(info, { ...input, farOnly: true }, "a"), "far-only squares share geometry across both plugin settings");

const hdMaps = new MapManager<any>(4, () => {});
hdMaps.update(3287.5, 3287.5, { getPosX: () => 3287.5, getPosZ: () => 3287.5 } as any,
    0, 3, 3200, 3200, MapManager.getSceneryPadding(160), 160);
assert.ok(MAX_SQUARES >= hdMaps.gridMapCount * 3, "desktop storage retains several complete HD scene windows while walking");

assert.notEqual(cacheKey(info, { ...input, smoothLocAnimations: true, smoothLocAnimationSteps: 4 }, "a"),
    cacheKey(info, { ...input, smoothLocAnimations: true, smoothLocAnimationSteps: 8 }, "a"));
assert.ok(isCacheable(input));
assert.ok(!isCacheable({ ...input, persistentCache: false }));
assert.ok(!isCacheable({ ...input, doorOnly: true }));
assert.ok(!isCacheable({ ...input, locOnly: true }));
assert.ok(!isCacheable({ ...input, minimapOnly: true }));
assert.ok(!isCacheable({ ...input, instance: {} }));
assert.ok(!isCacheable({ ...input, overrideRenderPos: { x: 0, y: 0 } }));
assert.ok(!isCacheable({ ...input, locOverrides: new Map([["k", {}]]) }));
assert.ok(!isCacheable({ ...input, locSpawns: new Map([["k", {}]]) }));
assert.ok(!isCacheable({ ...input, terrainOverrides: new Map([["k", {}]]) }));
assert.ok(!isCacheable({ ...input, mapRegionReplacements: new Map([["k", {}]]) }));
assert.ok(!isCacheable({ ...input, extraLocs: [{}] }));
assert.ok(!isCacheable({ ...input, extraNpcs: [{}] }));

/** A change inside the source scene is stored under a key of its own, never the unchanged square's. */
const keyed = (changed: any, message?: string) => {
    assert.ok(isCacheable(changed), message);
    assert.notEqual(cacheKey(info, changed, "a"), cacheKey(info, input, "a"), message);
};
const withOverride = (key: string, value: any = { newId: 1 }) => ({
    ...input, locOverrides: new Map([[key, value]]),
});
assert.ok(isCacheable(withOverride("1000,1000,0,1")), "unrelated global loc changes must not disable this square's cache");
assert.equal(cacheKey(info, withOverride("1000,1000,0,1"), "a"), cacheKey(info, input, "a"));
for (const [x, y] of [[3200, 3200], [3194, 3194], [3269, 3269], [3194, 3232], [3232, 3269]]) {
    keyed(withOverride(`${x},${y},3,1`), "the complete six-tile source border can affect geometry, lighting and metadata");
}
for (const [x, y] of [[3193, 3232], [3270, 3232], [3232, 3193], [3232, 3270]]) {
    assert.equal(cacheKey(info, withOverride(`${x},${y},0,1`), "a"), cacheKey(info, input, "a"), "loc origins outside the loader's source scene are clipped before model placement");
}
keyed(withOverride("1000,1000,0,1", { newId: 1, moveToX: 3201, moveToY: 3201 }), "a moved loc entering the scene changes it");
keyed(withOverride("3201,3201,0,1", { newId: 1, moveToX: 1000, moveToY: 1000 }), "a moved loc leaving the scene changes it");
assert.ok(isCacheable(withOverride("1000,1000,0,1", { newId: 1, moveToX: 1010, moveToY: 1010 })));
assert.ok(!isCacheable(withOverride("1000,1000,0,1", { newId: 1, moveToX: NaN, moveToY: 1010 })), "unknown coordinates must fail closed");
assert.ok(isCacheable({ ...input, locSpawns: new Map([["1000,1000,0,extra", {}]]) }));
keyed({ ...input, locSpawns: new Map([["3194,3200,0,extra", {}]]) });
assert.ok(isCacheable({ ...input, terrainOverrides: new Map([["1000,1000,0", {}]]) }));
keyed({ ...input, terrainOverrides: new Map([["3269,3200,0", {}]]) });
assert.ok(isCacheable({ ...input, mapRegionReplacements: new Map([[(48 << 8) | 50, {}]]) }));
const region = (id: number, ...bytes: number[]) => ({
    ...input, mapRegionReplacements: new Map([[id, { terrainData: new Int8Array(bytes) }]]),
});
keyed(region((49 << 8) | 49, 1), "a replacement in a neighbouring source region may change the border");
keyed(region((51 << 8) | 51, 1));
assert.equal(cacheKey(info, region((50 << 8) | 50, 1, -2), "a"), cacheKey(info, region((50 << 8) | 50, 1, -2), "a"));
assert.notEqual(cacheKey(info, region((50 << 8) | 50, 1, -2), "a"), cacheKey(info, region((50 << 8) | 50, 1, -3), "a"),
    "the replaced region's own data decides the key");

const keyOf = (changes: object) => cacheKey(info, { ...input, ...changes }, "a");
const tree = ["3210,3210,0,1", { newId: 5, newRotation: 1 }], door = ["3220,3210,0,2", { newId: 6 }];
assert.equal(keyOf({ locOverrides: new Map([tree, door] as any) }), keyOf({ locOverrides: new Map([door, tree] as any) }),
    "overrides are looked up by tile: the order the server sent them in makes no difference");
assert.notEqual(keyOf({ locOverrides: new Map([tree] as any) }), keyOf({ locOverrides: new Map([tree, door] as any) }));
assert.notEqual(keyOf({ locOverrides: new Map([tree] as any) }),
    keyOf({ locOverrides: new Map([[tree[0], { newId: 5, newRotation: 2 }]] as any) }));
const crate = { id: 1, x: 3210, y: 3210, level: 0, shape: 10, rotation: 0 }, barrel = { ...crate, id: 2 };
assert.ok(isCacheable({ ...input, extraLocs: [crate] }));
assert.notEqual(keyOf({ extraLocs: [{ ...crate, renderOffset: [1, 2, 135] }] }),
    keyOf({ extraLocs: [{ ...crate, renderOffset: [1, 2, -135] }] }),
    "changing a placed loc's yaw changes the cached geometry");
assert.notEqual(keyOf({ extraLocs: [crate, barrel] }), keyOf({ extraLocs: [barrel, crate] }),
    "added locs are placed in turn: the order on a shared tile is part of the result");
assert.notEqual(keyOf({ locSpawns: new Map([["3210,3210,0,a", { id: 1 }], ["3210,3210,0,b", { id: 2 }]]) }),
    keyOf({ locSpawns: new Map([["3210,3210,0,b", { id: 2 }], ["3210,3210,0,a", { id: 1 }]]) }));

assert.ok(shouldStore(true, {}));
assert.ok(!shouldStore(false, {}));
assert.ok(!shouldStore(true, undefined));

// A type that throws mid-decode stays cached half-decoded, so the square built with it is missing
// that loc (#4240: rev 242 multilocs against a stale ByteBuffer.js). Such a build is never stored.
class ThrowingType extends Type {
    decodeOpcode(): void {
        throw new TypeError("buffer.readSignedMedium is not a function");
    }
}
const brokenLocs = new ArchiveTypeLoader(ThrowingType, info, {
    id: 6, fileCount: 1, getFile: () => ({ getDataAsBuffer: () => new ByteBuffer(new Int8Array([97, 0])) }),
} as any);
const consoleError = console.error;
console.error = () => {};
try {
    BaseTypeLoader.clearDecodeFailures();
    brokenLocs.load(0);
} finally {
    console.error = consoleError;
}
assert.ok(!shouldStore(true, {}), "a worker whose types failed to decode stores no squares");
BaseTypeLoader.clearDecodeFailures();
assert.ok(shouldStore(true, {}));
console.log("map-square-cache ok");
