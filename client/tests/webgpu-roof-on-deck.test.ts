import "./browser-self";
import { strict as assert } from "node:assert";
import { mat4 } from "gl-matrix";

import { computeWebGPURoofPlaneLimit } from "../render/webgpu/frameConfig";
import { computeFrameRoofPlaneLimit } from "../render/render/camera/roof";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { Dat2CacheLoaderFactory } from "../rs/cache/loader/Dat2CacheLoaderFactory";
import { SceneBuilder } from "../rs/scene/SceneBuilder";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { getSceneLocs } from "../render/loc/SceneLocs";
import { resolveBridgePromotedPlane, resolveHeightSamplePlaneForLocal } from "../game/scene/PlaneResolver";
import { roofRangeVisible } from "../render/RoofCutaway";

// Aboard a boat the player stands in deck coordinates, thousands of tiles from the camera. The
// roof check walked the line between them, looking up each tile's roof flag in every loaded map,
// every frame (and again for the hovered tile): docked at the Pandemonium, 40% of the WebGPU
// frame. The player's tile for roofs is now where the deck is drawn.
const DECK = 12;
let lookups = 0;
// The deck's placement: deck tile (15427, 15944) drawn at (3065, 2987), by the Pandemonium.
const deckPlacement = mat4.fromTranslation(mat4.create(), [3065 - 15427, 0, 2987 - 15944]);
const renderer: any = {
    mapManager: {
        mapSquares: new Map(),
        getMapForWorldTile: () => { lookups++; return undefined; },
        getMap: () => undefined,
    },
    worldEntityAnimator: { getMovement: (entity: number) => (entity === DECK ? deckPlacement : undefined) },
    getPlayerRawPlane: () => 0,
    osrsClient: {
        controlledPlayerServerId: 5,
        roofsHidden: false,
        followPlayerCamera: true,
        getCameraTargetPosition: () => undefined,
        camera: { getPosX: () => 3060, getPosZ: () => 2980, getScenePitchAngle: () => 128 },
        // Deck coordinates: tile (15427, 15944), as recorded.
        playerEcs: {
            getIndexForServerId: () => 0,
            getX: () => 15427 * 128 + 64,
            getY: () => 15944 * 128 + 64,
            getLevel: () => 0,
            getWorldViewId: () => DECK,
            size: () => 1,
        },
        worldViewManager: { getWorldEntity: () => ({ configId: -1 }) },
    },
};

assert.equal(computeWebGPURoofPlaneLimit(renderer), 3, "open sky: every plane drawn");
assert.ok(lookups < 64, `a few tiles between the camera and the drawn deck, not thousands (${lookups} lookups)`);

// Sunset Coast: the cache links every upper tile down one scene plane. The player's
// native plane must select that linked geometry, not be inferred from height promotion.
const info = loadCacheList(loadCacheInfos()).latest;
const loaded = loadCache(info);
const factory = new Dat2CacheLoaderFactory(info, loaded.type, CacheSystem.fromFiles(info, loaded.files));
const types = factory.getLocTypeLoader();
const models = new LocModelLoader(types, factory.getModelLoader(), factory.getTextureLoader(),
    factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
const builder = new SceneBuilder(info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
    factory.getOverlayTypeLoader(), types, models, loaded.xteas);
const scene = builder.buildScene(1472, 2944, 64, 64);
const tile = { x: 1512, y: 2986 }, localX = 40, localY = 42;
const map: any = {
    mapX: 23, mapY: 46,
    getTileRenderFlag: (plane: number, x: number, y: number) => scene.tileRenderFlags[plane]?.[x]?.[y] ?? 0,
    isBridgeSurface: (plane: number, x: number, y: number) => !!scene.tiles[plane]?.[x]?.[y]?.isBridgeSurface,
};
const maps: any = { getMapForWorldTile: () => map };
assert.deepEqual(scene.tileRenderFlags.map(flags => flags[localX][localY]), [4, 2, 0, 0]);
assert.equal(scene.tiles[1][localX][localY].originalLevel, 2, "real bridge linking moves map plane 2 to scene plane 1");
const upper = getSceneLocs(types, scene, 0, 3, 64, 0).locs.find(loc =>
    loc.level === 2 && loc.interactId === 52377 && loc.sceneX === localX * 128 + 64 && loc.sceneZ === localY * 128 + 64)!;
assert.ok(upper?.model.faceCount, "the real upper-floor mesh is present");
assert.equal(upper.planeCullLevel, 1);
assert.equal(upper.lowDetail, false);
assert.equal(upper.sceneHeight, scene.tileHeights[resolveHeightSamplePlaneForLocal(map, 1, localX, localY)][localX][localY],
    "the real actor height and emitted upper floor agree before roof culling");

let rawPlane = 1, roofsHidden = true;
let cameraTarget: { x: number; y: number; level: number } | undefined;
const client: any = {
    controlledPlayerServerId: 5, followPlayerCamera: true,
    get roofsHidden() { return roofsHidden; },
    isLoggedIn: () => true,
    getCameraTargetPosition: () => cameraTarget,
    camera: { getPosX: () => tile.x, getPosZ: () => tile.y, getScenePitchAngle: () => 383 },
    playerEcs: { getIndexForServerId: () => 0, getX: () => tile.x * 128 + 64,
        getY: () => tile.y * 128 + 64, getLevel: () => rawPlane, getWorldViewId: () => -1, size: () => 1 },
    clientPlugins: {},
};
const gpu: any = { mapManager: maps, osrsClient: client, getPlayerRawPlane: () => rawPlane };
const gl: any = {
    mapManager: maps, osrsClient: client, maxLevel: 3, roofCutaway: { update() {} },
    getPlayerTileXY: () => tile, getCameraTileXY: () => tile, getCameraPitchRs: () => 383,
    getRoofTargetTile: () => tile, getControlledPlayerWorldViewId: () => -1,
    getPlayerRawPlane: () => rawPlane,
    getPlayerBasePlane: () => resolveBridgePromotedPlane(maps, cameraTarget?.level ?? rawPlane, tile),
};
const limits = () => [computeWebGPURoofPlaneLimit(gpu), computeFrameRoofPlaneLimit(gl)];
assert.deepEqual(limits(), [1, 1], "both real roof producers keep the standing player's linked upper floor");
assert.ok(limits().every(limit => roofRangeVisible([0, 3, 1], upper.planeCullLevel!, limit)));
for (rawPlane = 0; rawPlane <= 3; rawPlane++) {
    roofsHidden = true;
    assert.deepEqual(limits(), [rawPlane, rawPlane], `Hide roofs preserves native plane ${rawPlane}, including the top plane`);
    roofsHidden = false;
    assert.deepEqual(limits(), rawPlane === 0 ? [0, 0] : [3, 3], `visible roofs sample the native plane ${rawPlane}`);
}
rawPlane = 0; roofsHidden = true;
cameraTarget = { x: tile.x * 128 + 64, y: tile.y * 128 + 64, level: 1 };
assert.deepEqual(limits(), [1, 1], "a spectator camera's native plane stands in for the player's plane");
cameraTarget = undefined;
// A real non-bridge cache column retains the same native 0..3 cutoff.
const nonBridgeX = scene.tileRenderFlags[1].findIndex(column => column[localY] === 0);
assert.ok(nonBridgeX >= 0);
map.getTileRenderFlag = (plane: number, _x: number, y: number) => scene.tileRenderFlags[plane]?.[nonBridgeX]?.[y] ?? 0;
map.isBridgeSurface = () => false;
for (rawPlane = 0; rawPlane <= 3; rawPlane++) assert.deepEqual(limits(), [rawPlane, rawPlane]);

console.log("webgpu-roof-on-deck: ok");
