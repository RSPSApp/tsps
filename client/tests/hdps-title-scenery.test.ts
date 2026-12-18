import assert from "node:assert/strict";
import { test } from "node:test";
import { TITLE_SCENERY_NAMESPACE, VISUAL_MODEL_NAMESPACE } from "../common/cache/VisualObject";
import { ByteBuffer } from "../rs/io/ByteBuffer";
import { withVisualObjects } from "../rs/cache/loader/VisualObjectLoader";
import { LocType } from "../rs/config/loctype/LocType";
import { VarManager } from "../rs/config/vartype/VarManager";
import { decodeHdosMergedScenery, encodeTitleScenery } from "../game/plugins/hdps/src/HdosMergedScenery";
import { createHdpsSceneryDecorations, createHdpsTitleScenery } from "../game/plugins/hdps/src/HdpsTitleScenery";
import { createHdpsSceneryAppearance } from "../game/plugins/hdps/src/HdpsSceneryAppearance";
import { decodeHdosObject } from "../game/plugins/hdps/tools/import/HdosObjectFormats";

const original = Int8Array.of(0);
const floorDecoration = 22 << 2;
const merged = Int8Array.of(
    0, 0, 0, 2, // Two OSRS-to-native alias table rows.
    0, 0, 0, 3, 0, 0, 0, 17,
    0, 0, 0, 4, 255, 255, 255, 255,
    4, // First source id, 3.
    1, floorDecoration, 0,
    2, 46, 1,
    2, 36, 2, 0, 0, 0, 33,
    2, 32, 1,
    0,
    1, 1, floorDecoration, 0, 0, // Plain OSRS placement with no native alias.
    0,
);

function makeArchive(original: Int8Array, stream = merged): Int8Array {
    return Int8Array.of(2, 0, 0, 0, original.length, ...original, ...stream);
}

const namedArchive = makeArchive(original);

test("merged scenery validates the active location bytes and decodes the placement namespaces", () => {
    assert.deepEqual(decodeHdosMergedScenery(namedArchive, original), [
        { position: 0, attributes: floorDecoration, originalId: 3, nativeId: 17 },
        { position: 1, attributes: 46, nativeId: 3 },
        { position: 2, attributes: 36, originalId: 33, nativeId: 3 },
        { position: 3, attributes: 32, nativeId: 3 },
        { position: 0, attributes: floorDecoration, originalId: 4, nativeId: undefined },
    ]);
    assert.equal(decodeHdosMergedScenery(namedArchive, Int8Array.of(1)), undefined);
    assert.throws(() => decodeHdosMergedScenery(namedArchive.subarray(0, -1), original), /Buffer overflow/);
});

test("the title provider resolves native models by placement shape and keeps usable OSRS fallbacks", () => {
    const diagonalAlias = TITLE_SCENERY_NAMESPACE + 3;
    const floorAlias = TITLE_SCENERY_NAMESPACE + 17;
    const [bundle, caches] = [
        { objects: [
            { id: diagonalAlias, types: [10, 4], models: [[1], [2]], titlePlacement: {} },
            { id: floorAlias, types: [22], models: [[3]], titlePlacement: {} },
        ] },
        { readNamedFile: (_cache: string, _index: number, name: string) => name === "ml1_2" ? namedArchive : undefined },
    ] as unknown as Parameters<typeof createHdpsTitleScenery>;
    const provide = createHdpsTitleScenery(bundle, caches, undefined!);
    assert.ok(provide);
    assert.equal(provide(1, 3, original), undefined);
    const encoded = provide(1, 2, original);
    assert.ok(encoded);
    const buffer = new ByteBuffer(encoded);
    assert.deepEqual(Array.from(buffer.readBytes(8)), [5, 1, floorDecoration, 0, 29, 3, 36, 0]);
    assert.equal(buffer.readSmart3(), diagonalAlias - 33);
    assert.deepEqual(Array.from(buffer.readBytes(5)), [2, 46, 3, 32, 0]);
    assert.equal(buffer.readSmart3(), floorAlias - diagonalAlias);
    assert.deepEqual(Array.from(buffer.readBytes(4)), [1, floorDecoration, 0, 0]);
    assert.equal(buffer.remaining, 0);
    assert.equal(createHdpsTitleScenery({ ...bundle, objects: [] }, caches, undefined!), undefined);
});

test("the title keeps native scenery beyond edited tiles and retains current placement counts", () => {
    const shape = 10 << 2;
    const original = encodeTitleScenery([1, 25, 25, 36].map(position => ({ id: 0, position, attributes: shape })));
    const currentRows = [
        { id: 0, position: 1, attributes: shape },
        { id: 0, position: 25, attributes: shape },
        { id: 0, position: 36, attributes: shape + 1 },
        { id: 1, position: 27, attributes: shape },
    ];
    const stream = Int8Array.of(
        0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 100, // Original id 0 selects native id 100.
        1, 2, shape, 0, 25, shape, 0, 1, shape, 0, 12, shape, 0, 0,
        101, 3, shape, 1, 25, shape, 1, 16, shape, 1, 0, // Native-only at positions 2, 26, and 41.
        0,
    );
    const [bundle, caches] = [
        { objects: [100, 101].map(id => ({ id: TITLE_SCENERY_NAMESPACE + id, models: [[1]], titlePlacement: {} })) },
        { readNamedFile: () => makeArchive(original, stream) },
    ] as unknown as Parameters<typeof createHdpsTitleScenery>;
    const provide = createHdpsTitleScenery(bundle, caches, undefined!);
    assert.deepEqual(provide?.(1, 2, encodeTitleScenery(currentRows)), encodeTitleScenery([
        { id: TITLE_SCENERY_NAMESPACE + 100, position: 1, attributes: shape },
        { id: TITLE_SCENERY_NAMESPACE + 100, position: 25, attributes: shape },
        { id: TITLE_SCENERY_NAMESPACE + 101, position: 2, attributes: shape },
        { id: TITLE_SCENERY_NAMESPACE + 101, position: 41, attributes: shape },
        ...currentRows.slice(2),
    ]));
});

test("unavailable native definitions can retain an identical original placement without an explicit alias", () => {
    const original = Int8Array.of(5, 1, floorDecoration, 0, 0);
    const nativeOnly = Int8Array.of(0, 0, 0, 0, 5, 1, floorDecoration, 1, 0, 0);
    const [bundle, caches] = [
        { objects: [{ id: TITLE_SCENERY_NAMESPACE + 3, titlePlacement: {} }] },
        { readNamedFile: () => makeArchive(original, nativeOnly) },
    ] as unknown as Parameters<typeof createHdpsTitleScenery>;
    assert.deepEqual(createHdpsTitleScenery(bundle, caches, undefined!)?.(1, 2, original), original);
});

test("gameplay appearances only select static models for unambiguous source placements", () => {
    const shape = 10 << 2;
    const original = encodeTitleScenery([1, 25, 25, 42].map(position => ({ id: 3, position, attributes: shape })));
    const stream = Int8Array.of(
        0, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0, 17,
        4, 2, shape, 0, 25, shape, 0, 0,
        14, 43, shape, 2, 0, 0, 0, 3, 2, shape, 1, 0, 0,
    );
    const id = TITLE_SCENERY_NAMESPACE + 17;
    type Args = Parameters<typeof createHdpsSceneryAppearance>;
    const args = (extra: object) => [
        { objects: [{ id, models: [[1]], titlePlacement: {}, ...extra }] },
        { readNamedFile: () => makeArchive(original, stream) },
        undefined,
    ] as unknown as Args;
    const resolve = createHdpsSceneryAppearance(...args({}))?.(1, 2, original);
    assert.ok(resolve);
    assert.equal(resolve(3, 1, shape), id);
    assert.equal(resolve(3, 25, shape), undefined);
    assert.equal(resolve(3, 42, shape), id);
    assert.equal(resolve(17, 43, shape), undefined);
    assert.equal(resolve(3, 42, shape + 1), undefined);
    assert.equal(createHdpsSceneryAppearance(...args({ visualSequenceId: 123 }))?.(1, 2, original), undefined);
});

test("gameplay scenery replaces changed roof rotations and moves authored roofs between planes", () => {
    const flatRoof = 17 << 2;
    const rotated = { id: 3, position: 65, attributes: flatRoof };
    const lowered = { id: 3, position: 4096 + 131, attributes: flatRoof + 3 };
    const original = encodeTitleScenery([rotated, lowered]);
    const archive = makeArchive(original, Int8Array.of(
        0, 0, 0, 0, // No alias table.
        18, // Native id 17.
        66, flatRoof + 1, 2, 0, 0, 0, 3,
        67, flatRoof, 1, 0, 0,
    ));
    const id = TITLE_SCENERY_NAMESPACE + 17;
    const [bundle, caches] = [
        { objects: [{ id, types: [17], models: [[1]], titlePlacement: {} }] },
        { readNamedFile: () => archive },
    ] as unknown as Parameters<typeof createHdpsSceneryAppearance>;
    const appearance = createHdpsSceneryAppearance(bundle, caches, undefined!)?.(1, 2, original);
    assert.equal(appearance?.(3, rotated.position, rotated.attributes), undefined);
    assert.deepEqual(appearance?.layout, [
        { originals: [rotated], removed: [rotated], added: [{ id, position: 65, attributes: flatRoof + 1 }] },
        { originals: [lowered], removed: [lowered], added: [{ id, position: 131, attributes: flatRoof }] },
    ]);
    const unavailable = { ...bundle, objects: [{ ...bundle.objects![0], types: [12] }] };
    assert.equal(createHdpsSceneryAppearance(unavailable, caches, undefined!)?.(1, 2, original), undefined);
});

test("native title morphs follow active varbits and preserve the cache fallback when a child is unavailable", () => {
    const originalId = 3, nativeId = 17, shape = 10 << 2, varbit = 12;
    const original = encodeTitleScenery([{ id: originalId, position: 0, attributes: shape }]);
    const archive = makeArchive(original, Int8Array.of(
        0, 0, 0, 1, 0, 0, 0, originalId, 0, 0, 0, nativeId,
        4, 1, shape, 0, 0, 0,
    ));
    const model = (id: number) => VISUAL_MODEL_NAMESPACE + id;
    const aliases = { aliasModel: model, aliasTexture: (id: number) => id };
    const parent = decodeHdosObject(TITLE_SCENERY_NAMESPACE + nativeId,
        Int8Array.of(77, 0, varbit, 255, 255, 1, 0, 18, 0, 19, 0), aliases, true);
    const children = [18, 19].map(id => decodeHdosObject(TITLE_SCENERY_NAMESPACE + id,
        Int8Array.of(1, 1, 0, id, 10, 0), aliases, true));
    const info = { name: "test", game: "oldschool", revision: 242, environment: "local", timestamp: "", size: 0 } as const;
    const stock = new LocType(originalId, info);
    stock.transformVarbit = varbit;
    stock.transforms = [4, 5, -1];
    const base = { load: (id: number) => id === originalId ? stock : new LocType(id, info), getCount: () => 6, clearCache() {} };
    const caches = { readNamedFile: () => archive };
    type ProviderArgs = Parameters<typeof createHdpsTitleScenery>;
    const provider = (objects: ProviderArgs[0]["objects"]) => {
        const loader = withVisualObjects(base, objects ?? []);
        const args = [{ objects }, caches, { getLocTypeLoader: () => loader }] as unknown as ProviderArgs;
        return { provide: createHdpsTitleScenery(...args)!, loader };
    };
    const { provide, loader } = provider([parent, ...children]);
    assert.deepEqual(provide(1, 2, original), encodeTitleScenery([{ id: parent.id, position: 0, attributes: shape }]));
    const vm = new VarManager({ load: () => ({ baseVar: 1, startBit: 0, endBit: 1 }) } as ConstructorParameters<typeof VarManager>[0]);
    const native = loader.load(parent.id);
    assert.deepEqual(native.transform(vm, loader)?.models, [[model(18)]]);
    vm.setVarp(1, 1);
    assert.deepEqual(native.transform(vm, loader)?.models, [[model(19)]]);
    vm.setVarp(1, 2);
    assert.equal(native.transform(vm, loader), undefined);
    assert.deepEqual(provider([parent, children[0]]).provide(1, 2, original), original);
});

test("the importer marks only static noninteractive native floor decoration definitions", () => {
    const id = TITLE_SCENERY_NAMESPACE + 7;
    const aliases = { aliasModel: (id: number) => VISUAL_MODEL_NAMESPACE + id, aliasTexture: (id: number) => id };
    const shape22 = [1, 1, 0, 12, 22];
    const decode = (...opcodes: number[]) => decodeHdosObject(id, Int8Array.of(...shape22, ...opcodes, 0), aliases, true);
    assert.equal(decode().titlePlacement?.staticFloorDecoration, true);
    assert.equal(decode(19, 1).titlePlacement?.staticFloorDecoration, undefined);
    assert.equal(decode(27).titlePlacement?.staticFloorDecoration, undefined);
    assert.equal(decode(24, 0, 1).titlePlacement?.staticFloorDecoration, undefined);
});

test("live decorations use native-only static definitions and unique empty source slots", () => {
    const original = Int8Array.of(6, 1, floorDecoration, 0, 0);
    const stream = Int8Array.of(
        0, 0, 0, 0,
        8, // Native ID 7 starts at an occupied slot, then a free one and a duplicate.
        1, floorDecoration, 1,
        2, floorDecoration + 1, 1,
        2, floorDecoration + 2, 1,
        2, 40, 1,
        2, floorDecoration, 2, 0, 0, 0, 6,
        0,
        1, 3, floorDecoration, 0, 0, // A duplicate at position 2.
        1, 6, floorDecoration, 1, 0, // An unverified definition at position 5.
        0,
    );
    const [bundle, caches] = [
        { objects: [
            { id: TITLE_SCENERY_NAMESPACE + 7, types: [22], models: [[8]], titlePlacement: { staticFloorDecoration: true } },
            { id: TITLE_SCENERY_NAMESPACE + 9, types: [22], models: [[9]], titlePlacement: {} },
        ] },
        { readNamedFile: () => makeArchive(original, stream) },
    ] as unknown as Parameters<typeof createHdpsSceneryDecorations>;
    const decorations = createHdpsSceneryDecorations(bundle, caches, undefined!);
    assert.ok(decorations);
    assert.deepEqual(decorations(1, 2, original), [{ id: TITLE_SCENERY_NAMESPACE + 7, position: 1, rotation: 1 }]);
    assert.equal(decorations(1, 2, Int8Array.of(0)), undefined);
});
