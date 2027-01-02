import assert from "node:assert/strict";
import { test } from "node:test";
import "./browser-self";
import "./register-render-assets";
import { BuildSteps, finishBuild } from "../common/utils/BuildSteps";
import { Hasher } from "../common/utils/Hasher";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { sceneChanges, squareKey } from "../game/worker/MapSquareCache";
import { SdMapDataLoader } from "../render/loader/SdMapDataLoader";
import type { SdMapLoaderInput } from "../render/loader/SdMapLoaderInput";
import { hiddenLocKey, hideLocs, locsAt } from "../render/loc/hiddenLocs";
import { paintLocs, paintModel } from "../render/loc/paintedLocs";
import { getSceneLocs } from "../render/loc/SceneLocs";
import { shouldRenderPlayerIndex, shouldShowPlayerOverheads } from "../render/render/tick2";
import { reloadLocAnimationTile } from "../render/render/locs2";
import { WebGLOsrsRenderer } from "../render/WebGLOsrsRenderer";
import { LocUpdates } from "../render/webgpu/locUpdates";
import { OverlayHost } from "../render/webgpu/overlays/OverlayHost";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { VarManager } from "../rs/config/vartype/VarManager";
import { MinimapImageRenderer } from "../rs/map/MinimapImageRenderer";
import { getIdFromTag } from "../rs/scene/entity/EntityTag";
import type { Scene } from "../rs/scene/Scene";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// What a plugin hides isn't drawn and can't be clicked, and nothing else about the scene changes.

const { SceneRaycaster } = require("../game/scene/SceneRaycaster");
const { Ray } = require("../game/math/Raycast");

const info = loadCacheList(loadCacheInfos()).latest;
const cache = loadCache(info);
const cacheSystem = CacheSystem.fromFiles(info, cache.files);
const factory = getCacheLoaderFactory(info, cacheSystem);
const locTypes = factory.getLocTypeLoader();
const models = new LocModelLoader(locTypes, factory.getModelLoader(), factory.getTextureLoader(),
    factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
const builder = new SceneBuilder(info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
    factory.getOverlayTypeLoader(), locTypes, models, cache.xteas);
const BORDER = 6;

type Placed = { kind: string; x: number; y: number; plane: number; id: number; typeRot: number; movedDown: number };
/** Every object of the scene's middle as the tile index has it. */
function objectsOf(scene: Scene): Placed[] {
    const out: Placed[] = [];
    for (let plane = 0; plane < 4; plane++) for (let x = BORDER; x < BORDER + 64; x++) for (let y = BORDER; y < BORDER + 64; y++) {
        const tile = scene.tiles[plane][x]?.[y];
        if (!tile) continue;
        const add = (kind: string, loc: { tag: bigint; flags: number } | undefined) => loc && out.push({
            kind, x, y, plane, id: getIdFromTag(loc.tag as never), typeRot: loc.flags & 0xff, movedDown: tile.originalLevel > plane ? tile.originalLevel : 0,
        });
        add("floor", tile.floorDecoration as never);
        add("wall", tile.wall as never);
        add("decoration", tile.wallDecoration as never);
        for (const loc of tile.locs) if (loc.startX === x && loc.startY === y) add("loc", loc as never);
    }
    return out;
}
function drawn(scene: Scene): string[] {
    const { locs, locEntities } = getSceneLocs(locTypes, scene, BORDER, 3);
    return [...locs.map((loc) => [loc.interactId, loc.sceneX, loc.sceneZ, loc.level, loc.sceneHeight].join()),
        ...locEntities.map((loc) => ["entity", loc.interactId, loc.sceneX, loc.sceneZ, loc.level].join())].sort();
}

// Lumbridge, and a building in Morytania whose upper floors a bridge moved down a plane.
for (const [mapX, mapY] of [[50, 50], [53, 49]]) for (const type of [LocLoadType.MODELS, LocLoadType.NO_MODELS]) {
    test(`an object that is hidden has no model (${mapX},${mapY}, ${LocLoadType[type]})`, () => {
        const baseX = mapX * 64 - BORDER, baseY = mapY * 64 - BORDER;
        const build = () => builder.buildScene(baseX, baseY, 76, 76, true, type);
        const plain = build(), before = drawn(plain), all = objectsOf(plain);
        // One of each kind on each plane it is on, moved down by a bridge or not.
        const picked = new Map<string, Placed>();
        for (const object of all) {
            const key = `${object.kind} ${object.plane} ${object.movedDown}`;
            if (picked.has(key)) continue;
            const scene = build();
            hideLocs(scene, [hiddenLocKey(object.x + baseX, object.y + baseY, object.plane, object.id, object.typeRot)], baseX, baseY);
            const after = drawn(scene), left = [...before];
            for (const loc of after) {
                const at = left.indexOf(loc);
                assert.ok(at >= 0, `${key}: nothing new is drawn`);
                left.splice(at, 1);
            }
            // Some are never drawn: an invisible wall, or one under a roof.
            if (left.length === 0) continue;
            picked.set(key, object);
            assert.ok(left.length <= 2 && left.every((loc) => loc.replace("entity,", "").startsWith(`${object.id},`)), `${key}: only that one went (${left})`);
            assert.deepEqual(objectsOf(scene), all, "the tile index still has it");
            assert.deepEqual(scene.collisionMaps.map((map) => map.flags), plain.collisionMaps.map((map) => map.flags), "it still blocks the way");
            assert.deepEqual(scene.tileLightOcclusions, plain.tileLightOcclusions);
        }
        const kinds = [...picked.keys()];
        for (const kind of ["floor 0 0", "wall 0 0", "decoration 0 0", "loc 0 0", "wall 1 0"]) assert.ok(kinds.includes(kind), `${kind} of ${kinds}`);
        if (mapX === 53) assert.ok([...picked.values()].some((object) => object.movedDown >= 2), `${kinds}`);

        const same = build();
        hideLocs(same, ["1,2,0,3,4", hiddenLocKey(all[0].x + baseX, all[0].y + baseY, all[0].plane, all[0].id, all[0].typeRot ^ 64)], baseX, baseY);
        assert.deepEqual(drawn(same), before, "another place, or another rotation");
    });
}

test("the map loader hides them, and what lies on a hidden table stays where it is", async () => {
    await Hasher.init();
    const state: any = {
        cache, cacheSystem, locTypeLoader: locTypes, textureLoader: factory.getTextureLoader(), locModelLoader: models, sceneBuilder: builder, npcInstances: [],
        varManager: new VarManager(factory.getVarBitTypeLoader()), minimapImageRenderer: new MinimapImageRenderer(locTypes, factory.getMapScenes()),
    };
    const atOnce: any = new BuildSteps();
    atOnce.run = async (steps: never) => finishBuild(steps);
    const TABLE = 12962, x = 3211, y = 3212;
    for (const mode of [{}, { locOnly: true }]) {
        const load = async (hiddenLocs?: ReadonlySet<string>): Promise<any> => (await new SdMapDataLoader().load(state, {
            mapX: 50, mapY: 50, maxLevel: 3, loadNpcs: false, smoothTerrain: false, minimizeDrawCalls: true, minimapLevel: 0, loadedTextureIds: new Set(), hiddenLocs, ...mode,
        } as never, atOnce)).data;
        const plain = await load(), at = (y - 3200) * 64 + x - 3200, offsets = plain.tileLocOffsetsByLevel[0];
        const slot = [...plain.tileLocIdsByLevel[0].slice(offsets[at], offsets[at + 1])].indexOf(TABLE);
        const key = hiddenLocKey(x, y, 0, TABLE, plain.tileLocTypeRotByLevel[0][offsets[at] + slot]);
        const without = await load(new Set([key]));
        assert.ok(slot >= 0 && without.loc.indices.length < plain.loc.indices.length, "the table's faces went");
        assert.equal(plain.objSurfaceHeights[0][x - 3200 + BORDER][y - 3200 + BORDER], 96);
        assert.deepEqual(without.objSurfaceHeights, plain.objSurfaceHeights);
        assert.deepEqual(without.tileLocIdsByLevel, plain.tileLocIdsByLevel);
    }
});

for (const [mapX, mapY] of [[50, 50], [53, 49]]) for (const type of [LocLoadType.MODELS, LocLoadType.NO_MODELS]) {
    test(`an object that is painted has only other colours (${mapX},${mapY}, ${LocLoadType[type]})`, () => {
        const baseX = mapX * 64 - BORDER, baseY = mapY * 64 - BORDER;
        const build = () => builder.buildScene(baseX, baseY, 76, 76, true, type);
        const look = (scene: Scene) => {
            const { locs, locEntities } = getSceneLocs(locTypes, scene, BORDER, 3);
            return [...locs.map(({ interactId, model, sceneX, sceneZ }) => ({ at: `${interactId} ${sceneX},${sceneZ}`, model, paint: undefined })),
                ...locEntities.map(({ interactId, entity, sceneX, sceneZ }) => ({ at: `${interactId} ${sceneX},${sceneZ}`, model: undefined, paint: entity.paint }))];
        };
        const all = objectsOf(build()), kinds = new Set<string>();
        for (const object of all) {
            const key = `${object.kind} ${object.plane} ${object.movedDown}`;
            if (kinds.has(key)) continue;
            const plain = look(build()), scene = build(), locKey = hiddenLocKey(object.x + baseX, object.y + baseY, object.plane, object.id, object.typeRot);
            const faces = Math.max(0, ...[...locsAt(scene, locKey, baseX, baseY)].map((loc) => ((loc.entity ?? loc.entity0) as { faceCount?: number } | undefined)?.faceCount ?? 1));
            const colors = [5, 6, 7].map((color) => new Int32Array(faces).fill(color)), paint = { form: object.id, own: colors.map((corner) => corner.slice().fill(1)), colors } as never;
            paintLocs(scene, new Map([[locKey, paint]]), baseX, baseY);
            const now = look(scene), changed = now.filter(({ model, paint }, i) => paint || model && model.faceColors1[0] === 5 && plain[i].model!.faceColors1[0] !== 5);
            assert.deepEqual(now.map(({ at }) => at), plain.map(({ at }) => at));
            if (!changed.length) continue;
            kinds.add(key);
            assert.ok(changed.every(({ at }) => at.startsWith(`${object.id} `)), `${key}: only that one`);
            for (const { model, paint } of changed) assert.deepEqual(model ? [model.faceColors1, model.faceColors2, model.faceColors3] : paint, model ? colors : { form: object.id, own: colors.map((corner) => corner.slice().fill(1)), colors });
        }
        for (const kind of ["floor 0 0", "wall 0 0", "decoration 0 0", "loc 0 0", "wall 1 0"]) assert.ok(kinds.has(kind), `${kind} of ${[...kinds]}`);
    });
}

test("only the faces that were painted change, for the form they were painted on", () => {
    const table = models.getModelAnimated(locTypes.load(12962), 10, 0, -1, -1)!;
    const own = [table.faceColors1, table.faceColors2, table.faceColors3].map((corner) => corner.slice()), colors = own.map((corner) => corner.slice());
    colors[1][2] = 4321;
    // In the scene it has another shade, from what stands next to it.
    const shaded = Object.assign(Object.create(Object.getPrototypeOf(table)), table, { faceColors1: table.faceColors1.map((color) => color + 1), faceColors: new Uint16Array(table.faceCount).fill(77) });
    const before = shaded.faceColors1.slice(), paint = { form: 12962, own, colors } as never;
    const painted = paintModel(shaded, paint, 12962), expected = before.slice(), materials = new Uint16Array(table.faceCount).fill(77);
    expected[2] = own[0][2];
    materials[2] = own[0][2];
    assert.deepEqual([painted.faceColors1, painted.faceColors2, painted.faceColors3, painted.faceColors], [expected, colors[1], own[2], materials]);
    assert.deepEqual([shaded.faceColors1, shaded.faceColors[2]], [before, 77], "the client's own stay");
    assert.equal(paintModel(shaded, paint, 1), shaded);
    assert.equal(paintModel(shaded, { form: 12962, own: own.map(() => new Int32Array(1)), colors: own.map(() => new Int32Array(1)) } as never, 12962), shaded);
});

test("the map loader draws it in them, also when it moves, and nothing else", async () => {
    await Hasher.init();
    const state: any = {
        cache, cacheSystem, locTypeLoader: locTypes, textureLoader: factory.getTextureLoader(), locModelLoader: models, sceneBuilder: builder, npcInstances: [],
        varManager: new VarManager(factory.getVarBitTypeLoader()), minimapImageRenderer: new MinimapImageRenderer(locTypes, factory.getMapScenes()),
    };
    const atOnce: any = new BuildSteps();
    atOnce.run = async (steps: never) => finishBuild(steps);
    const load = async (paintedLocs?: ReadonlyMap<string, never>): Promise<any> => (await new SdMapDataLoader().load(state, {
        mapX: 50, mapY: 50, maxLevel: 3, loadNpcs: false, smoothTerrain: false, minimizeDrawCalls: true, minimapLevel: 0, loadedTextureIds: new Set(), paintedLocs,
    } as never, atOnce)).data;
    const plain = await load(), scene = builder.buildScene(3200 - BORDER, 3200 - BORDER, 76, 76, true, LocLoadType.NO_MODELS), all = objectsOf(scene);
    const paintOf = (object: Placed, color: number, form = object.id) => {
        const model = models.getModelAnimated(locTypes.load(object.id), object.typeRot & 63, object.typeRot >> 6, -1, -1)!;
        return { form, own: [model.faceColors1, model.faceColors2, model.faceColors3], colors: [0, 1, 2].map(() => new Int32Array(model.faceCount).fill(color)) } as never;
    };
    const sequenceOf = (object: Placed) => locTypes.load(object.id).seqId;
    const moving = all.find((object) => object.kind === "loc" && object.plane === 0 && sequenceOf(object) >= 0) ?? assert.fail("one that moves");
    const still = all.find((object) => object.id === 12962) ?? assert.fail("the table");
    const twins = all.filter((object) => object.kind === "loc" && sequenceOf(object) >= 0).find((one, at, moved) =>
        moved.some((other, i) => i > at && other.id === one.id && other.typeRot === one.typeRot && other.plane === one.plane)) ?? assert.fail("two alike");
    for (const object of [moving, still, twins]) {
        const key = hiddenLocKey(object.x - BORDER + 3200, object.y - BORDER + 3200, object.plane, object.id, object.typeRot);
        const red = await load(new Map([[key, paintOf(object, 960)]])), same = await load(new Map([[key, paintOf(object, 960, 1)]]));
        assert.notDeepEqual(red.loc.vertices, plain.loc.vertices, `${object.id}`);
        assert.deepEqual(same.loc.vertices, plain.loc.vertices, "colours of another form");
        // Objects that are alike share their frames, but not with the painted one.
        const shared = (data: any) => new Set(data.locsAnimated.map((loc: any) => JSON.stringify(loc.anim.frames))).size;
        assert.equal(shared(red) - shared(plain), object === twins ? 1 : 0, `${object.id}`);
    }
});

test("every build takes them along, and a stored square is found by them", () => {
    const hidden = new Set([hiddenLocKey(3210, 3210, 0, 1276, 10)]), manager = new ClientPluginManager();
    assert.equal(manager.objectSettings(), undefined);
    const smooth = { smoothLocAnimations: true, smoothLocAnimationSteps: 4 };
    let now: ReadonlySet<string> = hidden;
    manager.replace([{ hiddenLocs: () => now }]);
    assert.deepEqual(manager.objectSettings(), { hiddenLocs: hidden });
    manager.replace([{ hiddenLocs: () => now }, { objectSettings: () => smooth }]);
    assert.deepEqual(manager.objectSettings(), { ...smooth, hiddenLocs: hidden });
    now = new Set();
    assert.deepEqual([manager.objectSettings(), manager.hiddenLocs()], [smooth, undefined], "none is as if there were no such plugin");

    const key = (mapX: number, hiddenLocs?: ReadonlySet<string>) => squareKey({ mapX, mapY: 50, hiddenLocs } as SdMapLoaderInput);
    assert.notEqual(key(50, hidden), key(50));
    assert.equal(key(51, hidden), key(51), "another square is the same with it");

    const painted = new Map([[hiddenLocKey(3210, 3210, 0, 1276, 10), { form: 1276, own: [], colors: [] } as never]]);
    now = hidden;
    manager.replace([{ hiddenLocs: () => now, paintedLocs: () => painted }, { objectSettings: () => smooth }]);
    assert.deepEqual(manager.objectSettings(), { ...smooth, hiddenLocs: hidden, paintedLocs: painted });
    now = new Set();
    manager.replace([{ hiddenLocs: () => now, paintedLocs: () => painted }]);
    assert.deepEqual(manager.objectSettings(), { paintedLocs: painted });
    painted.clear();
    assert.equal(manager.objectSettings(), undefined);
    const stored = (mapX: number) => sceneChanges({ mapX, mapY: 50, paintedLocs: new Map([[hiddenLocKey(3210, 3210, 0, 1276, 10), []]]) } as never);
    assert.deepEqual([stored(50), stored(51)], [undefined, []], "a painted square isn't stored");
});

test("the mouse goes through what is hidden", () => {
    const offsets = new Uint32Array(64 * 64 + 1).fill(1, 10 * 64 + 11);
    const none = new Uint32Array(64 * 64 + 1), empty = new Int32Array();
    const square = {
        id: 1, mapX: 50, mapY: 50, interactionPlane: -1, tileLocOffsetsByLevel: [offsets, none, none, none], tileLocIdsByLevel: [Int32Array.of(1276), empty, empty, empty],
        tileLocTypeRotByLevel: [Uint8Array.of(10 | 64), empty, empty, empty], getRenderBaseTileX: () => 3200, getRenderBaseTileY: () => 3200, getLocalTileSpan: () => 64,
        getTileRenderFlag: () => 0,
    };
    let hiddenLocs: ReadonlySet<string> | undefined;
    let hideActor = (_kind: string, _index: number, _overheads?: boolean) => false;
    const npcEcs = {
        queryByMap: () => [1], isActive: () => true, isLinked: () => true, getMapId: () => 1, getWorldViewId: () => -1, getWorldX: () => 3210 * 128 + 64,
        getWorldY: () => 3210 * 128 + 64, getSize: () => 1, getNpcTypeId: () => 0, getLevel: () => 0, getServerId: () => 42, forEachActive: (tell: (id: number) => void) => tell(1),
    };
    const raycaster = new SceneRaycaster({ visibleMapCount: 1, visibleMaps: [square], getMapForWorldTile: () => square }, {
        clientPlugins: { hiddenLocs: () => hiddenLocs, hideActor: (...args: [string, number, boolean?]) => hideActor(...args) }, groundItems: { getStacksAt: () => [] },
        npcEcs, npcTypeLoader: { load: (id: number) => ({ id, modelIds: [56206] }) },
        locTypeLoader: { load: (id: number) => ({ id, sizeX: 1, sizeY: 1 }) },
    });
    Object.assign(raycaster, {
        sampleHeightAt: () => 0, rayMissesLocFootprint: () => false, intersectLocModel: () => 5,
        getResolvedLocType: (id: number) => ({ id, actions: ["Chop down"], sizeX: 1, sizeY: 1 }),
    });
    const objects = () => {
        const hits: { interactId: number }[] = [];
        raycaster.collectTileHits(square, {}, 3210, 3210, 30, hits, undefined, undefined, 0);
        return hits.map((hit) => hit.interactId);
    };
    assert.deepEqual(objects(), [1276]);
    hiddenLocs = new Set([hiddenLocKey(3210, 3210, 0, 1276, 10)]);
    assert.deepEqual(objects(), [1276], "one with another rotation");
    hiddenLocs = new Set([hiddenLocKey(3210, 3210, 0, 1276, 10 | 64)]);
    assert.deepEqual(objects(), []);

    const npcs = () => {
        const hits: unknown[] = [];
        raycaster.collectNpcHitsForMap({ id: 1, mapX: 50, mapY: 50 }, new Ray([3210.5, -10, 3210.5], [0, 1, 0]), 100, hits, 0);
        return hits.length;
    };
    assert.equal(npcs(), 1);
    hideActor = (_kind, _index, overheads) => overheads === true;
    assert.equal(npcs(), 1, "only its overheads are hidden");
    hideActor = (kind, index, overheads) => kind === "npc" && index === 1 && !overheads;
    assert.equal(npcs(), 0);
});

test("a player's model and what hangs over it are hidden apart", () => {
    let hides: boolean | undefined;
    const osrsClient = {
        controlledPlayerServerId: 1, playerEcs: { getIndexForServerId: () => 0, getIsHidden: () => false },
        clientPlugins: { hideActor: (kind: string, index: number, overheads: boolean) => kind === "player" && index === 1 && overheads === hides },
    };
    const webgl: any = { osrsClient, isPlayerSceneTileMarkerCandidate: () => false };
    const webgpu: any = Object.assign(Object.create(OverlayHost.prototype), { renderer: { osrsClient } });
    Object.defineProperty(webgpu, "osrsClient", { value: osrsClient });
    const shown = () => [
        [shouldRenderPlayerIndex(webgl, 1), shouldShowPlayerOverheads(webgl, 1)],
        [webgpu.shouldRenderPlayerIndex(1), webgpu.shouldRenderPlayerIndex(1, true)],
    ];
    assert.deepEqual(shown(), [[true, true], [true, true]]);
    hides = true;
    assert.deepEqual(shown(), [[true, false], [true, false]]);
    hides = false;
    assert.deepEqual(shown(), [[false, true], [false, true]]);
});

test("both renderers build only the geometry with the object again", () => {
    const TREE = 1276, DOOR = 1535;
    const osrsClient = { locTypeLoader: locTypes, varManager: undefined, worldViewManager: undefined };
    const webgl: unknown[] = [], webgpu: unknown[] = [];
    const host: any = { osrsClient, instanceActive: false, scheduleLocGeometryUpdate: (...args: unknown[]) => webgl.push(args) };
    host.reloadLocAnimationTile = (tile: never, id: number) => reloadLocAnimationTile(host, tile, id);
    const updates: any = new LocUpdates({ osrsClient, instanceActive: false } as never);
    updates.scheduleReload = (...args: unknown[]) => webgpu.push(args);
    for (const id of [TREE, DOOR]) {
        WebGLOsrsRenderer.prototype.reloadLoc.call(host, { x: 3210, y: 3300 }, id);
        updates.reloadLoc({ x: 3210, y: 3300 }, id);
    }
    assert.deepEqual([webgl, webgpu], [[[50, 51, "loc"], [50, 51, "door"]], [[50, 51, "loc"], [50, 51, "door"]]]);
});
