import assert from "node:assert/strict";

// PicoGL expects a browser global when SceneRaycaster imports WebGLMapSquare.
(globalThis as any).self = globalThis;
const { SceneRaycaster } = require("../game/scene/SceneRaycaster");

const modelLoader = { missCount: 0 };
const raycaster = new SceneRaycaster({}, { modelLoader });
let attempts = 0;
raycaster.getInteractLocModelLoader = () => ({
    getModelAnimated: () => {
        if (++attempts === 1) {
            return undefined;
        }
        return {
            verticesCount: 3,
            verticesX: new Int32Array([0, 128, 0]),
            verticesY: new Int32Array([0, 0, -128]),
            verticesZ: new Int32Array(3),
            faceCount: 1,
            indices1: new Int32Array([0]),
            indices2: new Int32Array([1]),
            indices3: new Int32Array([2]),
        };
    },
});

assert.equal(raycaster.getLocModelMesh({ id: 405 }, 10, 1), undefined, "do not cache a pending model as absent");
const mesh = raycaster.getLocModelMesh({ id: 405 }, 10, 1);
assert.equal(mesh?.faceCount, 1, "retry the object mesh after its model downloads");
assert.equal(raycaster.getLocModelMesh({ id: 405 }, 10, 1), mesh);
assert.equal(attempts, 2, "reuse successfully loaded geometry");

let typeAttempts = 0;
raycaster.osrsClient.locTypeLoader = {
    load: () => {
        if (++typeAttempts === 1) throw new Error("pending");
        return { id: 405 };
    },
};
assert.equal(raycaster.getResolvedLocType(405), undefined, "do not cache a pending definition as absent");
assert.equal(raycaster.getResolvedLocType(405)?.id, 405);
console.log("Scene raycaster streaming regression passed");

// Perdu's spawn overlaps the chair at 3090, 3494. An absent NPC model must
// leave the chair selectable, while a visible NPC still receives normal hits.
let npcType: any = { name: "null" };
raycaster.osrsClient.npcTypeLoader = { load: () => npcType };
raycaster.osrsClient.npcEcs = {
    queryByMap: () => [1], isActive: () => true, isLinked: () => true,
    getMapId: () => 12342, getWorldX: () => 3090 * 128,
    getWorldY: () => 3494 * 128, getSize: () => 1,
    getNpcTypeId: () => 7458, getLevel: () => 0, getServerId: () => 60001,
};
raycaster.sampleHeightAt = () => 0;
const pickNpc = () => {
    const hits: any[] = [];
    raycaster.collectNpcHitsForMap(
        { id: 12342, mapX: 48, mapY: 54 },
        { origin: [3090, -1, 3490], direction: [0, 0, 1] },
        10, hits, 0,
    );
    return hits;
};
assert.equal(pickNpc().length, 0, "model-less NPC does not intercept the chair");
npcType = { modelIds: [123] };
assert.equal(pickNpc()[0]?.interactId, 7458, "visible NPC remains selectable");
npcType = { transforms: [-1], transform: () => undefined };
assert.equal(pickNpc().length, 0, "hidden NPC transform does not intercept scenery");
npcType = { transforms: [1], transform: () => ({ modelIds: [123] }) };
assert.equal(pickNpc().length, 1, "visible transformed NPC remains selectable");
console.log("Scene raycaster invisible NPC regression passed");

// Sol Heredit (#372): size 5 is already the scaled footprint, and the box must stop at the
// scaled model's height (843 units), not size * scale again (13 tiles tall, 10 wide).
npcType = { id: 12821, modelIds: [1], widthScale: 300, heightScale: 300 };
raycaster.osrsClient.npcEcs.getSize = () => 5;
raycaster.npcHeightProvider = (id: number) => (id === 12821 ? 843 : 200);
const pickSol = (x: number, y: number) => {
    const hits: any[] = [];
    raycaster.collectNpcHitsForMap(
        { id: 12342, mapX: 48, mapY: 54 },
        { origin: [3090 + x, y, 3480], direction: [0, 0, 1] },
        30, hits, 0,
    );
    return hits.length;
};
assert.equal(pickSol(0, -6), 1, "Sol is hit within his model");
assert.equal(pickSol(0, -8), 0, "Sol is not hit above his model");
assert.equal(pickSol(3, -1), 0, "Sol is not hit beyond his footprint");

// With his posed model (RSModel.draw): two faces with a gap between them at x = 3090.
const face = (x: number) => [[x, 0, 3494], [x + 1, 0, 3494], [x, -6, 3494]] as const;
raycaster.npcTrianglesProvider = () => [...face(3088), ...face(3091)];
assert.equal(pickSol(-1.5, -1), 1, "a face of a large NPC is clickable");
assert.equal(pickSol(0, -1), 0, "a large NPC needs a face under the mouse, not just its box");
raycaster.osrsClient.npcEcs.getSize = () => 1;
assert.equal(pickSol(0, -1), 1, "a size-1 NPC is clicked anywhere in its model's box");
assert.equal(pickSol(-2.1, -1), 0, "outside the box plus 8 units");
console.log("Scene raycaster large NPC bounds regression passed");

// Snowy knight (5554) flies: its posed model sits above its origin. The client's pick box starts
// all six extents at 0 (Model.calculateExtremeInternal), so the clickbox reaches the ground.
{
    const wing = [[3089.9, -1.5, 3494], [3090.1, -1.5, 3494], [3090, -1.0, 3494]] as const;
    raycaster.npcPickTrianglesProvider = undefined;
    raycaster.npcTrianglesProvider = () => [...wing];
    assert.equal(pickSol(0, -1.2), 1, "a butterfly is clicked on its wings");
    assert.equal(pickSol(0, -0.4), 1, "a butterfly is clicked below its model, down to its origin");
    assert.equal(pickSol(0, -1.8), 0, "but not above its model");
    assert.equal(pickSol(0.6, -0.4), 0, "nor beside its box");
    // The posed model's own origin wins over the sampled ground (an origin 0.5 tiles up).
    raycaster.npcPickTrianglesProvider = () => ({
        points: new Float32Array(wing.flat()), count: 3, originY: -0.5,
    });
    assert.equal(pickSol(0, -0.6), 1, "clickable down to the posed origin");
    assert.equal(pickSol(0, -0.3), 0, "not below the posed origin");
    // A frame drawn to one side of the tile centre: the box reaches back to the origin column.
    const side = [[3090.5, -1.5, 3494], [3090.7, -1.5, 3494], [3090.6, -1.0, 3494]] as const;
    raycaster.npcPickTrianglesProvider = undefined;
    raycaster.npcTrianglesProvider = () => [...side];
    assert.equal(pickSol(0.6, -1.2), 1, "a sideways frame is clicked on its wings");
    assert.equal(pickSol(0, -1.2), 1, "and beside them, back to its origin column");
    assert.equal(pickSol(0, -0.4), 1, "and below, down to the ground at its origin");
    assert.equal(pickSol(-0.4, -1.2), 0, "but not past its origin on the other side");
    // The posed origin's X wins over the NPC's tile position too.
    raycaster.npcPickTrianglesProvider = () => ({
        points: new Float32Array(side.flat()), count: 3, originX: 3090.6, originY: 0, originZ: 3494,
    });
    assert.equal(pickSol(0, -1.2), 0, "a posed origin under the wings keeps the box there");
    raycaster.npcPickTrianglesProvider = undefined;
    // A large NPC still needs a face under the mouse; only its box reaches the ground.
    raycaster.osrsClient.npcEcs.getSize = () => 3;
    raycaster.npcTrianglesProvider = () => [...wing];
    assert.equal(pickSol(0, -0.4), 0, "a large NPC below its faces is not hit");
    raycaster.osrsClient.npcEcs.getSize = () => 1;
    console.log("Scene raycaster flying NPC bounds regression passed");
}

// A house is a single 104-tile scene with an origin that need not align to 64 tiles.
const { MapManager } = require("../game/MapManager");
const { WebGLMapSquare } = require("../render/WebGLMapSquare");
const { getMapSquareId } = require("../rs/map/MapFileIndex");
const { sampleActorHeightForWorldTile, sampleBridgeHeightForWorldTile } = require("../game/scene/BridgeHeightSampler");
const { getTileRenderFlagAt } = require("../game/scene/TileRenderFlags");
const { resolveInteractionPlaneForWorldTile } = require("../game/scene/PlaneResolver");
const { getPreferredMapForWorldTile, getMapLocalTile } = require("../render/render/interact/menu");
const { sampleTileVertexHeightWorldUnits, updateCameraTerrainPitchPressure } = require("../render/render/camera");
const maps = new MapManager(4, () => {});
const house = Object.assign(Object.create(WebGLMapSquare.prototype), {
    id: getMapSquareId(100, 100), mapX: 100, mapY: 100,
    renderPosX: 6408 / 64, renderPosY: 6424 / 64, borderSize: 0, heightMapSize: 104,
    heightMapData: new Int16Array(4 * 104 * 104).fill(160),
    getTileRenderFlag: (plane: number, x: number, y: number) => plane === 1 && x === 90 && y === 91 ? 2 : 0,
    isBridgeSurface: () => false,
});
maps.mapSquares.set(house.id, house);
const houseRaycaster = new SceneRaycaster(maps, {});
const host: any = { mapManager: maps, getControlledPlayerWorldViewId: () => -1, cameraTerrainPitchPressure: 32768 };
host.getPreferredMapForWorldTile = (x: number, y: number) => getPreferredMapForWorldTile(host, x, y);
host.getMapLocalTile = (map: any, x: number, y: number) => getMapLocalTile(host, map, x, y);
host.sampleTileVertexHeightWorldUnits = (x: number, y: number, plane: number) => sampleTileVertexHeightWorldUnits(host, x, y, plane);
for (const x of [0, 16, 55, 63, 64, 79, 90, 103]) {
    for (const y of [0, 16, 39, 63, 64, 79, 90, 103]) {
        const wx = 6408 + x, wy = 6424 + y;
        assert.equal(maps.getMapForWorldTile(wx, wy), house);
        assert.equal(host.getPreferredMapForWorldTile(wx, wy), house, "room interactions use the whole scene");
        assert.equal(houseRaycaster.getPreferredMapForWorldTile(wx, wy), house);
        assert.deepEqual(sampleBridgeHeightForWorldTile(maps, wx + 0.5, wy + 0.5, 1),
            { plane: 1, height: -10, valid: true }, "camera follow cannot drop to height zero at a map boundary");
        assert.equal(houseRaycaster.sampleHeightAt(wx + 0.5, wy + 0.5, 1), -10);
        assert.equal(host.sampleTileVertexHeightWorldUnits(wx, wy, 1), -1280);
        updateCameraTerrainPitchPressure(host, wx * 128 + 64, wy * 128 + 64, 1, 10);
        assert.equal(host.cameraTerrainPitchPressure, 32768, "flat house floors must not force camera pitch");
    }
}
// Distinct outer-room heights catch clamping or wrapping local coordinates at 63.
house.heightMapData[104 * 104 + 80 * 104 + 85] = 320;
assert.equal(sampleBridgeHeightForWorldTile(maps, 6493, 6504, 1).height, -20);
// This map carries no surface layers, so actors get the smooth blend (a plain tile's own
// triangles are covered by actor-ground-surface); scenery keeps its rendered terrain surface.
const slopeBase = 104 * 104 + 40 * 104 + 40;
house.heightMapData[slopeBase] = 0;
house.heightMapData[slopeBase + 1] = 0;
house.heightMapData[slopeBase + 104] = 0;
house.heightMapData[slopeBase + 105] = 16;
assert.equal(sampleActorHeightForWorldTile(maps, 6448.5, 6464.5, 1).height, -0.25,
    "follow height matches the actor shader's surface");
assert.equal(houseRaycaster.sampleHeightAt(6448.5, 6464.5, 1, true), -0.25,
    "actor picking samples the actor shader surface too");
assert.equal(sampleBridgeHeightForWorldTile(maps, 6448.5, 6464.5, 1).height, -0.5,
    "scenery keeps its existing terrain height");
assert.equal(houseRaycaster.sampleHeightAt(6448.5, 6464.5, 1), -0.5,
    "item and loc picking still match their terrain shader surface");
const before = sampleBridgeHeightForWorldTile(maps, 6448.999, 6464.5, 1).height;
const atEdge = sampleBridgeHeightForWorldTile(maps, 6449, 6464.5, 1).height;
assert.ok(Math.abs(before - atEdge) < 0.001, "ground height remains continuous at the tile boundary");
assert.equal(getTileRenderFlagAt(maps, 1, 6498, 6515), 2);
assert.equal(resolveInteractionPlaneForWorldTile(maps, 0, 6498, 6515), 1);
house.getLocIdsAtLocal = (plane: number, x: number, y: number) => plane === 1 && x === 90 && y === 85 ? [4515] : [];
house.getLocTypeRotsAtLocal = () => [10];
house.interactionPlane = -1;
houseRaycaster.osrsClient.groundItems = { getStacksAt: () => [] };
houseRaycaster.getResolvedLocType = () => ({ id: 4515, actions: ["Build"], sizeX: 1, sizeY: 1 });
houseRaycaster.getLocModelMesh = () => mesh;
const hotspotHits: any[] = [];
houseRaycaster.collectTileHits(house,
    { origin: [6498.75, -10.25, 6511], direction: [0, 0, -1] },
    6498, 6509, 10, hotspotHits, new Uint8Array(4 * 104 * 104), new Map(), 1);
assert.equal(hotspotHits[0]?.interactId, 4515, "outer room build hotspots must be pickable at their rendered height");
assert.equal(hotspotHits[0]?.tileX, 6498);
assert.equal(hotspotHits[0]?.tileY, 6509);
for (const [x, y] of [[6407, 6424], [6512, 6424], [6408, 6423], [6408, 6528]]) {
    assert.equal(maps.getMapForWorldTile(x, y), undefined);
    assert.equal(sampleBridgeHeightForWorldTile(maps, x, y, 1).valid, false);
}
maps.worldEntityMapIds.add(house.id);
assert.equal(maps.getMapForWorldTile(6490, 6500), undefined, "overlays cannot become overworld terrain");
maps.mapSquares.clear();
const normal = { mapX: 100, mapY: 100 };
maps.worldEntityMapIds.clear();
maps.mapSquares.set(getMapSquareId(100, 100), normal);
assert.equal(maps.getMapForWorldTile(6463, 6463), normal);
assert.equal(maps.getMapForWorldTile(6464, 6463), undefined);
console.log("House camera heights and interaction scene bounds regression passed");

// A player on a boat deck stands in deck coordinates (9600+); their pick box must sit where
// the deck is drawn, or nobody can right-click them.
{
    const DECK_MAP_ID = 822400;
    const players = [
        { x: 3068, y: 2987, worldView: -1 },
        { x: 9603, y: 9604, worldView: 3000 },
    ];
    const deckPicker = new SceneRaycaster(
        {
            visibleMapCount: 1,
            visibleMaps: [{ id: DECK_MAP_ID }],
            getMapForWorldTile: () => undefined,
        },
        {
            playerEcs: {
                size: () => players.length,
                getIsHidden: () => false,
                getLevel: () => 0,
                getX: (i: number) => players[i].x * 128 + 64,
                getY: (i: number) => players[i].y * 128 + 64,
                getWorldViewId: (i: number) => players[i].worldView,
                getDefaultHeightTiles: () => 1.8,
            },
            worldViewManager: {
                getWorldView: (id: number) => (id === 3000 ? { overlayMapId: DECK_MAP_ID } : undefined),
            },
        },
    );
    deckPicker.sampleHeightAt = () => 0;
    deckPicker.deckToWorldProvider = (entity: number, fineX: number, fineY: number) =>
        entity === 3000
            ? { x: fineX - (9603 - 3069) * 128, y: fineY - (9604 - 2987) * 128 }
            : undefined;
    const hits: any[] = [];
    deckPicker.collectPlayerHits(
        { origin: [3069.5, -10, 2987.5], direction: [0, 1, 0] },
        100, hits, 0,
    );
    assert.equal(hits.length, 1, "the deck player is hit where their deck is drawn");
    assert.equal(hits[0].playerEcsIndex, 1);
    assert.deepEqual([hits[0].tileX, hits[0].tileY], [3069, 2987]);
    console.log("Scene raycaster deck player regression passed");
}

// An NPC aboard a boat (a crewmate) stands in deck coordinates of its world view: its pick box
// must sit where the deck is drawn too, keeping the deck tile the server knows it by.
{
    const DECK_MAP_ID = 822400;
    const npcs = [
        { x: 3070, y: 2990, worldView: -1 },
        { x: 9604, y: 9603, worldView: 3000 },
    ];
    const deckPicker = new SceneRaycaster(
        { visibleMapCount: 0, visibleMaps: [], getMapForWorldTile: () => undefined },
        {
            npcEcs: {
                forEachActive: (fn: (id: number) => void) => npcs.forEach((_, i) => fn(i + 1)),
                getWorldViewId: (id: number) => npcs[id - 1].worldView,
                isLinked: () => true,
                getLevel: () => 0,
                getNpcTypeId: () => 15255,
                getWorldX: (id: number) => npcs[id - 1].x * 128 + 64,
                getWorldY: (id: number) => npcs[id - 1].y * 128 + 64,
                getSize: () => 1,
                getServerId: (id: number) => 500 + id,
            },
            npcTypeLoader: { load: (id: number) => ({ id, modelIds: [1] }) },
            varManager: {},
            worldViewManager: {
                getWorldView: (id: number) => (id === 3000 ? { overlayMapId: DECK_MAP_ID } : undefined),
            },
        },
    );
    deckPicker.sampleHeightAt = () => 0;
    deckPicker.deckToWorldProvider = (entity: number, fineX: number, fineY: number) =>
        entity === 3000
            ? { x: fineX - (9604 - 3069) * 128, y: fineY - (9603 - 2987) * 128 }
            : undefined;
    const hits: any[] = [];
    deckPicker.collectDeckNpcHits(
        { origin: [3069.5, -10, 2987.5], direction: [0, 1, 0] },
        100, hits, 0,
    );
    assert.equal(hits.length, 1, "the deck NPC is hit where its deck is drawn");
    assert.equal(hits[0].npcServerId, 502);
    assert.equal(hits[0].mapId, DECK_MAP_ID);
    assert.deepEqual([hits[0].tileX, hits[0].tileY], [9604, 9603], "its own deck tile");
    console.log("Scene raycaster deck NPC regression passed");
}

// A player on their own boat right-clicks an NPC on another ship's deck (a Barracuda Trial's
// master): the fog cutoff measures that hit where the other deck is drawn, not by its deck tile.
{
    const OWN = 3000;
    const SHIP = 4000;
    const view = (id: number, x0: number, y0: number) => ({
        id,
        overlayMapId: 822400 + id,
        isTopLevel: () => false,
        containsTile: (x: number, y: number) => x >= x0 && x < x0 + 8 && y >= y0 && y < y0 + 8,
    });
    const views = new Map([[OWN, view(OWN, 9600, 9600)], [SHIP, view(SHIP, 10240, 9600)]]);
    const picker = new SceneRaycaster(
        { visibleMapCount: 0, visibleMaps: [], getMapForWorldTile: () => undefined },
        {
            renderDistance: 25,
            clientPlugins: { gpuSettings: () => undefined },
            controlledPlayerServerId: 1,
            playerEcs: {
                size: () => 0,
                getIndexForServerId: () => 0,
                getX: () => 9603 * 128 + 64,
                getY: () => 9604 * 128 + 64,
                getWorldViewId: () => OWN,
            },
            npcEcs: {
                forEachActive: (fn: (id: number) => void) => fn(1),
                getWorldViewId: () => SHIP,
                isLinked: () => true,
                getLevel: () => 0,
                getNpcTypeId: () => 15095,
                getWorldX: () => 10243 * 128 + 64,
                getWorldY: () => 9604 * 128 + 64,
                getSize: () => 1,
                getServerId: () => 123,
            },
            npcTypeLoader: { load: (id: number) => ({ id, modelIds: [1] }) },
            varManager: {},
            worldViewManager: {
                getWorldView: (id: number) => views.get(id),
                isWorldEntityTile: (x: number, y: number) => [...views.values()].some((v) => v.containsTile(x, y)),
                findWorldViewAt: (x: number, y: number) => [...views.values()].find((v) => v.containsTile(x, y)),
            },
        },
    );
    picker.sampleHeightAt = () => 0;
    // Own boat drawn at (3035, 2920); the ship 6 tiles north of it.
    picker.deckToWorldProvider = (entity: number, fineX: number, fineY: number) =>
        entity === OWN
            ? { x: fineX - (9603 - 3035) * 128, y: fineY - (9604 - 2920) * 128 }
            : entity === SHIP
              ? { x: fineX - (10243 - 3035) * 128, y: fineY - (9604 - 2926) * 128 }
              : undefined;
    const hits = picker.raycast({ origin: [3035.5, -10, 2926.5], direction: [0, 1, 0] });
    assert.equal(hits.filter((hit: any) => hit.npcServerId === 123).length, 1, "the master on the other ship can be right-clicked");
    console.log("Scene raycaster other-ship NPC regression passed");
}

// Cached Falador rope corner (3041,3343,3): taking the higher of both terrain
// diagonals lifts an actor above the rope between otherwise level endpoints.
const { interpolateActorHeight } = require("../game/scene/BridgeHeightSampler");
for (let i = 0; i <= 128; i++) {
    const x = i / 128;
    assert.equal(interpolateActorHeight(640, 616, 840, 856, x, 0.5), 740 - 4 * x,
        `rope grounding follows the blended height at fine x=${i}`);
}
assert.equal(interpolateActorHeight(1008, 1080, 1040, 880, 0.5, 0.5), 1002,
    "diagonal Falador rope does not acquire a 58-unit terrain-diagonal lift");
