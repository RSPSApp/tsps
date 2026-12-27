import assert from "node:assert/strict";
import { test } from "node:test";

// PicoGL expects a browser global when SceneRaycaster imports WebGLMapSquare.
(globalThis as any).self = globalThis;
const { mat4, vec3 } = require("gl-matrix");
const { SceneRaycaster } = require("../game/scene/SceneRaycaster");
const { Ray } = require("../game/math/Raycast");
const { InteractType } = require("../render/InteractType");
const { ClientState } = require("../game/ClientState");
const { MenuState } = require("../ui/menu/MenuState");
const { SCENERY_PICK_RANGE, checkInteractions } = require("../render/render/interact/check");
const { buildSimpleMenuEntries } = require("../render/render/interact/menu");
const { createCacheVm } = require("../scripts/cache/cs2-sweep");

// RuneLite's checkClickbox leaves out a loc or ground item whose tile is more than 50 tiles from
// the player on either axis, unless it is on a boat or the player is. NPCs and players stay.
const TREE = 1276;
const PLAYER = { x: 3200, y: 3200 };
const DRAW = 184;

type World = {
    /** Loc anchors; every tile holds one when left out. */
    trees?: [number, number][];
    items?: [number, number][];
    boats?: number[];
    playerView?: number;
    noPlayer?: boolean;
};

function square(mapX: number, mapY: number, world: World, searched: { count: number }) {
    const baseX = mapX * 64, baseY = mapY * 64;
    return {
        id: (mapX << 8) | mapY, mapX, mapY, interactionPlane: -1, farOnly: false,
        getRenderBaseTileX: () => baseX, getRenderBaseTileY: () => baseY,
        getRenderBaseWorldX: () => baseX, getRenderBaseWorldY: () => baseY,
        getLocalTileSpan: () => 64, getTileRenderFlag: () => 0,
        getLocIdsAtLocal: (_level: number, x: number, y: number) => {
            searched.count++;
            return !world.trees || world.trees.some(([tx, ty]) => tx === baseX + x && ty === baseY + y) ? [TREE] : [];
        },
        getLocTypeRotsAtLocal: () => [10],
    };
}

function scene(world: World = {}) {
    const searched = { count: 0 };
    const maps = [];
    for (let x = 46; x <= 54; x++) for (let y = 46; y <= 54; y++) maps.push(square(x, y, world, searched));
    const client: any = {
        renderDistance: DRAW, clientPlugins: { gpuSettings: () => undefined, hdEnabled: () => false },
        controlledPlayerServerId: 1,
        groundItems: {
            getStacksAt: (x: number, y: number) => (world.items ?? []).some(([ix, iy]) => ix === x && iy === y) ? [{ id: 995 }] : [],
        },
        npcEcs: { queryByMap: () => [] },
        playerEcs: {
            size: () => 0, getIndexForServerId: () => (world.noPlayer ? undefined : 0),
            getX: () => PLAYER.x * 128 + 64, getY: () => PLAYER.y * 128 + 64, getWorldViewId: () => world.playerView ?? -1,
        },
        worldViewManager: { isWorldEntityTile: () => false, getWorldView: () => undefined },
        camera: { viewMatrix: mat4.create() },
    };
    const picker = new SceneRaycaster({
        visibleMapCount: maps.length, visibleMaps: maps, worldEntityMapIds: new Set(world.boats ?? []),
        getMapForWorldTile: () => undefined,
    }, client);
    picker.sampleHeightAt = () => 0;
    picker.getResolvedLocType = (id: number) => ({ id, actions: ["Chop down"], sizeX: 1, sizeY: 1 });
    picker.rayMissesLocFootprint = () => false;
    // Every anchor the walk reaches is a hit: what differs is only which anchors are reached.
    picker.intersectLocModel = (ray: any, _max: number, _type: unknown, _modelType: number, _rot: number, x: number, z: number) =>
        Math.hypot(x / 128 - ray.origin[0], z / 128 - ray.origin[2]);
    return { picker, searched, client };
}

const key = (hit: any) => `${hit.interactType}:${hit.tileX},${hit.tileY},${hit.locLevel}`;
const distance = (hit: any) => Math.max(Math.abs(hit.tileX - PLAYER.x), Math.abs(hit.tileY - PLAYER.y));
const eastwards = (y = PLAYER.y) => new Ray([PLAYER.x - 6.5, -4, y + 0.5], vec3.normalize(vec3.create(), [1, 0.01, 0]));
const picks = (world: World, options: object, ray = eastwards()) =>
    scene(world).picker.raycast(ray, { basePlane: 0, ...options }).map((hit: any) => hit.tileX - PLAYER.x).sort((a: number, b: number) => a - b);

test("the 50th tile is picked and the 51st is not, for locs and ground items on both axes", () => {
    assert.equal(SCENERY_PICK_RANGE, 50);
    const trees: [number, number][] = [[PLAYER.x + 50, PLAYER.y], [PLAYER.x + 51, PLAYER.y], [PLAYER.x + 90, PLAYER.y]];
    assert.deepEqual(picks({ trees }, {}), [50, 51, 90], "no range: as far as the world is drawn");
    assert.deepEqual(picks({ trees }, { sceneryRange: SCENERY_PICK_RANGE }), [50]);

    // Diagonal distance doesn't count: 50 on both axes is in range.
    const { picker } = scene({ trees: [[PLAYER.x + 50, PLAYER.y + 50], [PLAYER.x + 30, PLAYER.y + 51]] });
    const corner = new Ray([PLAYER.x, -4, PLAYER.y], vec3.normalize(vec3.create(), [1, 0.01, 1]));
    assert.deepEqual(picker.raycast(corner, { basePlane: 0, sceneryRange: SCENERY_PICK_RANGE }).map((hit: any) => hit.tileY - PLAYER.y), [50]);

    for (const [far, seen] of [[50, 1], [51, 0]]) {
        const items = scene({ trees: [], items: [[PLAYER.x + far, PLAYER.y]] }).picker;
        const down = new Ray([PLAYER.x + far + 0.5, -10, PLAYER.y + 0.5], [0, 1, 0]);
        const hits = items.raycast(down, { basePlane: 0, sceneryRange: SCENERY_PICK_RANGE });
        assert.equal(hits.filter((hit: any) => hit.interactType === InteractType.OBJ).length, seen, `ground item ${far} tiles away`);
    }
});

// A ray through a tile's exact corner may step past it on either side, and starting the walk
// elsewhere can change which. That only shows at the very edge of the anchor search and none of
// these fixed-seed rays hit it; a new seed might.
test("stopping the walk early finds exactly what a full walk cut at 50 tiles finds", () => {
    let seed = 4321;
    const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const { picker, searched } = scene();
    let full = 0, near = 0, dropped = 0;
    for (let i = 0; i < 150; i++) {
        // Cameras on either side of the player, up to beyond the range (a free camera).
        const spread = i % 5 === 0 ? 160 : 40;
        const origin = [PLAYER.x + (random() - 0.5) * spread, -2 - random() * 15, PLAYER.y + (random() - 0.5) * spread];
        const direction = i % 25 === 0 ? [0, 1, 0] : i % 25 === 1 ? [1, 0, 0]
            : vec3.normalize(vec3.create(), [random() * 2 - 1, random() * 0.5, random() * 2 - 1]);
        const ray = new Ray(origin, direction);
        searched.count = 0;
        const all = picker.raycast(ray, { basePlane: 0 });
        full += searched.count;
        searched.count = 0;
        const ranged = picker.raycast(ray, { basePlane: 0, sceneryRange: SCENERY_PICK_RANGE });
        near += searched.count;
        const expected = all.filter((hit: any) => distance(hit) <= 50);
        dropped += all.length - expected.length;
        assert.deepEqual(ranged.map(key), expected.map(key), `ray ${i}`);
    }
    assert.ok(dropped > 1000, "the rays do reach past the range");
    assert.ok(near < full * 0.6, `the far anchors are not searched: ${near} of ${full}`);
});

test("boats, a player aboard one and an unknown player have no range; actors neither", () => {
    const far: [number, number][] = [[PLAYER.x + 60, PLAYER.y]];
    const boat = ((PLAYER.x + 60) >> 6 << 8) | (PLAYER.y >> 6);
    assert.deepEqual(picks({ trees: far }, { sceneryRange: SCENERY_PICK_RANGE }), []);
    assert.deepEqual(picks({ trees: far, boats: [boat] }, { sceneryRange: SCENERY_PICK_RANGE }), [60], "a boat's own loc");
    assert.deepEqual(picks({ trees: far, playerView: 3 }, { sceneryRange: SCENERY_PICK_RANGE }), [60], "seen from a boat");
    assert.deepEqual(picks({ trees: far, noPlayer: true }, { sceneryRange: SCENERY_PICK_RANGE }), [60], "no player to measure from");

    const { picker } = scene({ trees: [] });
    picker.collectNpcHitsForMap = (map: any, _ray: unknown, _max: number, hits: any[]) => {
        if (map.id === boat) hits.push({ t: 60, interactType: InteractType.NPC, tileX: PLAYER.x + 60, tileY: PLAYER.y });
    };
    assert.equal(picker.raycast(eastwards(), { basePlane: 0, sceneryRange: SCENERY_PICK_RANGE }).length, 1, "an NPC stays");
});

test("the world menu offers a tree 50 tiles away, and only Walk here on one further off", () => {
    const { vm } = createCacheVm();
    const menuAt = (far: number) => {
        const { picker, client } = scene({ trees: [[PLAYER.x + far, PLAYER.y]] });
        const tile = { tileX: PLAYER.x + far, tileY: PLAYER.y, plane: 0 };
        const none = -1, canvas = {};
        Object.assign(client, {
            inputManager: { getInteractionMouseX: () => 100, getInteractionMouseY: () => 100,
                dragX: none, dragY: none, pickX: none, pickY: none, leftClickX: none, leftClickY: none },
            menuOpenedFrame: -100, menuOpen: false, tooltips: true, isPointOverWidget: () => false, closeMenu() {},
            hoveredTile: tile, locTypeLoader: vm.context.locTypeLoader, npcTypeLoader: vm.context.npcTypeLoader,
            varManager: vm.context.varManager, menuState: new MenuState(), settings: {}, menuActiveSimpleEntries: [],
        });
        Object.assign(client.camera, { projectionMatrix: new Float32Array(16), containsScreenPoint: () => true });
        client.clientPlugins.shouldKeepWorldMenuOpen = () => false;
        const host: any = {
            osrsClient: client, stats: { frameCount: 100 }, app: { width: 900, height: 600, gl: { canvas } }, canvas,
            cachedMenuEntries: [], cachedClientMenuEntries: [], cachedLocIds: new Set(), cachedObjIds: new Set(),
            cachedNpcIds: new Set(), cachedPlayerIds: new Set(), boundToCssEvent: () => ({}),
            computeTileAt: () => tile, isMouseInUIRegion: () => false, screenToRay: () => eastwards(),
            getPlayerRawPlane: () => 0, updateInteractHighlightHoverTarget() {}, performWorldEntryAction() {},
            sceneRaycaster: picker,
            buildSimpleMenuEntries: (entries: any, options: any) => buildSimpleMenuEntries(host, entries, options),
        };
        Object.assign(ClientState, { baseX: PLAYER.x - 48, baseY: PLAYER.y - 48 });
        checkInteractions(host);
        return client.menuActiveSimpleEntries.map((entry: any) => entry.option);
    };
    assert.ok(menuAt(50).includes("Chop down"));
    assert.deepEqual(menuAt(51).sort(), ["Cancel", "Walk here"]);
});
