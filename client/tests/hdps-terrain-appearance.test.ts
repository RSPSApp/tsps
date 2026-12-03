import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveHdosTerrainAppearance, resolveHdosTitleTopology, resolveHdosWorldTopology } from "../game/plugins/hdps/src/HdosTerrainAppearance";
import { createHdpsTerrainAppearance } from "../game/plugins/hdps/src/HdpsTerrainAppearance";

const TILE_COUNT = 4 * 64 * 64;
const u16 = (n: number) => [n >>> 8, n & 255];
const i8 = (data: Buffer) => new Int8Array(data.buffer, data.byteOffset, data.byteLength);

function terrain(tiles: ReadonlyMap<number, number[]> = new Map(), wide = true): Buffer {
    const empty = wide ? [0, 0] : [0];
    const bytes: number[] = [];
    for (let i = 0; i < TILE_COUNT; i++) bytes.push(...(tiles.get(i) ?? empty));
    return Buffer.from(bytes);
}

function mergedMap(baseline: Buffer, merged: Buffer, version = 2): Int8Array {
    const header = Buffer.alloc(5);
    header[0] = version;
    header.writeUInt32BE(baseline.length, 1);
    return i8(Buffer.concat([header, baseline, merged]));
}

test("merged paint preserves both floor namespaces, tile order and visual shape", () => {
    const upperTile = (2 * 64 + 11) * 64 + 23;
    const baseline = terrain(new Map([
        [0, [...u16(90), ...u16(12), ...u16(5), ...u16(1), 20]],
        [1, [...u16(85), 0, 0]],
        [2, [...u16(86), 0, 0]],
    ]));
    const oldWithTrailer = Buffer.concat([baseline, Buffer.from([0])]);
    const painted = terrain(new Map([
        [0, [...u16(145), 1, ...u16(17), ...u16(8), 0, ...u16(1), 30]],
        [1, [...u16(85), 1, 0, 0]],
        [upperTile, [...u16(5), ...u16(300), 1, 0, 0]],
    ]));
    const archive = mergedMap(oldWithTrailer, Buffer.concat([painted, Buffer.from([129, 0])]));
    assert.deepEqual(Array.from(resolveHdosTerrainAppearance(archive, i8(baseline), true)), [
        [0, { underlay: { id: 63, native: true }, overlay: { id: 7, native: false }, shape: 3, rotation: 3 }],
        [1, { underlay: { id: 3, native: true }, overlay: undefined, shape: 0, rotation: 0 }],
        [2, { underlay: undefined, overlay: undefined, shape: 0, rotation: 0 }],
        [upperTile, { underlay: undefined, overlay: { id: 299, native: true }, shape: 0, rotation: 3 }],
    ]);
});

test("version 1 uses byte terrain opcodes and retains merged floor sources", () => {
    const original = terrain(new Map([[0, [129, 2, 128, 0]]]), false);
    const active = terrain(new Map([[0, [...u16(129), ...u16(2), ...u16(128), 0, 0]]]));
    const painted = terrain(new Map([[0, [129, 0, 11, 255, 1, 0]]]), false);
    const result = resolveHdosTerrainAppearance(mergedMap(original, painted, 1), i8(active), true);
    assert.deepEqual(Array.from(result), [
        [0, { underlay: { id: 47, native: false }, overlay: { id: 254, native: true }, shape: 2, rotation: 1 }],
    ]);
});

test("only tiles compatible with the active map receive native paint", () => {
    const baselineTile = [...u16(100), ...u16(54), ...u16(1), 1];
    const baseline = terrain(new Map(Array.from({ length: 4 }, (_, i) => [i, baselineTile])));
    const current = terrain(new Map([
        [0, [101, 54, 1, 0]], // Repainted underlay.
        [1, [100, 55, 1, 0]], // Different collision flags.
        [2, [100, 54, 1, 33]], // Different elevation.
        [3, [100, 54, 1, 0]], // An explicit height byte of 1 also means zero.
    ]), false);
    const paintedTile = [...u16(180), 1, ...u16(1), 90];
    const painted = terrain(new Map(Array.from({ length: 4 }, (_, i) => [i, paintedTile])));
    const result = resolveHdosTerrainAppearance(mergedMap(baseline, painted), i8(current), false);
    assert.deepEqual(Array.from(result.keys()), [3]);
    assert.equal(result.get(3)?.underlay?.id, 98);
});

test("bad merged records fail closed and short active regions keep only complete matches", () => {
    const baseline = terrain();
    const painted = terrain(new Map([
        [0, [...u16(90), 1, 0, 0]],
        [1, [...u16(91), 1, 0, 0]],
        [2, [...u16(2130), 1, 0, 0]], // Definition outside the desktop merged namespace.
    ]));
    const archive = mergedMap(baseline, painted);
    assert.deepEqual(Array.from(resolveHdosTerrainAppearance(archive, i8(baseline), true).keys()), [0, 1]);
    assert.deepEqual(Array.from(resolveHdosTerrainAppearance(archive, i8(baseline.subarray(0, 3)), true).keys()), [0]);
    assert.throws(() => resolveHdosTerrainAppearance(archive.subarray(0, archive.length - 1), i8(baseline), true), /Buffer overflow/);
    assert.throws(() => resolveHdosTerrainAppearance(mergedMap(baseline.subarray(0, 10), painted), i8(baseline), true), /Buffer overflow/);
    assert.throws(() => resolveHdosTerrainAppearance(new Int8Array([3]), i8(baseline), true), /Unsupported merged native map version/);
});

test("title topology uses authored heights and flags for compatible tile columns", () => {
    const planeOne = 64 * 64;
    const ground = [...u16(1), 22];
    const baseline = terrain(new Map([[0, ground], [1, ground], [2, ground]]));
    const active = terrain(new Map([[0, ground], [1, [...u16(1), 12]], [2, ground]]));
    const painted = terrain(new Map([
        [0, ground], [1, ground], [2, ground],
        [planeOne, [...u16(58), ...u16(1), 10]],
        [planeOne + 1, [...u16(58), ...u16(1), 10]],
        [planeOne + 2, [...u16(55), ...u16(1), 1]],
        [planeOne + 3, [...u16(51), 0, 0]],
    ]));
    const archive = mergedMap(baseline, painted);
    assert.deepEqual(Array.from(resolveHdosTitleTopology(archive, i8(active), true)), [
        [planeOne, { height: 10, renderFlags: 9 }],
        [planeOne + 2, { height: 0, renderFlags: 6 }],
        [planeOne + 3, { height: -1, renderFlags: 2 }],
    ]);
    assert.equal(resolveHdosTerrainAppearance(archive, i8(active), true).size, 0);
});

test("authored scenery keeps title topology when regional paint is disabled", () => {
    const baseline = terrain();
    const archive = mergedMap(baseline, terrain(new Map([[0, [...u16(1), 9]]])));
    const [bundle, caches, factory] = [
        { objects: [{ id: 0x100000, titlePlacement: {} }], textures: [] },
        { readNamedFile: () => archive },
        { getUnderlayTypeLoader: () => ({}), getOverlayTypeLoader: () => ({}) },
    ] as unknown as Parameters<typeof createHdpsTerrainAppearance>;
    const provider = createHdpsTerrainAppearance(bundle, caches, factory);
    assert.ok(provider);
    assert.equal(provider(1, 2, i8(baseline), true), undefined);
    assert.deepEqual(provider.titleTopology?.(1, 2, i8(baseline), true)?.get(0), { height: 9, renderFlags: 0 });
    assert.equal(provider.worldTopology, undefined);
});

test("world topology preserves a changed upper column and detects native floor coverage edits", () => {
    const upper = 64 * 64;
    const floorTile = [...u16(82), 0, 0];
    const baseline = terrain(new Map([[upper, floorTile], [upper + 1, floorTile]]));
    const current = terrain(new Map([[upper, [...u16(83), 0, 0]], [upper + 1, floorTile]]));
    const height = [...u16(1), 13];
    const native = terrain(new Map([[0, height], [1, height]]));
    const archive = mergedMap(baseline, native);
    assert.deepEqual([...resolveHdosWorldTopology(archive, i8(current), true)], [
        [1, { height: 13, renderFlags: 0 }],
        [upper + 1, { height: -1, renderFlags: 0 }],
    ]);
    assert.equal(resolveHdosWorldTopology(archive, i8(current.subarray(0, 40)), true).size, 0);
});
