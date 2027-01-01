import assert from "node:assert/strict";
import { Point } from "@runelite/api/Point";
import { readFileSync } from "node:fs";
import { before, beforeEach, test } from "node:test";
import { DynamicObject } from "@runelite/api/DynamicObject";
import { GameState } from "@runelite/api/GameState";
import type { Tile } from "@runelite/api/Tile";
import type { GameObject, TileObject, WallObject } from "@runelite/api/TileObject";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { GameStateChanged } from "@runelite/api/events";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { packTemplateChunk } from "../common/instance/InstanceTypes";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import { GameEventManager } from "@runelite/client/util/GameEventManager";
import { ClientState } from "../game/ClientState";
import { GameState as EngineGameState } from "../game/login/GameState";
import { MapManager } from "../game/MapManager";
import { LocAnimated } from "../render/loc/LocAnimated";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { convexHull } from "../runelite/impl/convexHull";
import { SceneEventSource } from "../runelite/impl/SceneEventSource";

// The events and tiles a plugin gets, from the map squares both renderers load and rebuild.

const TREE = 1276, STUMP = 1342, DOOR = 1535, TORCH = 595, FLOWERS = 1188, BOOTH = 10355, HOUSE = 4000;
const WALL = 0, CORNER = 2, ON_WALL = 4, NORMAL = 10, DIAGONAL = 11, FLAT = 22;
const types: Record<number, object> = { [BOOTH]: { sizeX: 1, sizeY: 2 }, [HOUSE]: { sizeX: 4, sizeY: 3, isInteractive: 0 }, [TREE]: { sizeX: 2, sizeY: 2 } };

type Loc = [id: number, shape: number, x: number, y: number, rotation?: number, plane?: number];
let WebGLMapSquare: any, WebGPUMapSquare: any;
let client: any, api: ClientImpl, bus: EventBus, source: SceneEventSource, maps: MapManager<any>;

before(async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    }
    ({ WebGLMapSquare } = await import("../render/WebGLMapSquare"));
    ({ WebGPUMapSquare } = await import("../render/webgpu/WebGPUMapSquare"));
});

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0, scenePositionReady: true, inInstance: false, instanceTemplateChunks: null });
    maps = new MapManager<any>(4, () => {});
    client = {
        renderer: { mapManager: maps }, worldViewManager: new WorldViewManager(),
        locTypeLoader: { load: (id: number) => ({ sizeX: 1, sizeY: 1, isInteractive: 1, ...types[id] }) },
        locOpFlagsAt: () => undefined, locOpOverrideAt: () => undefined,
    };
    bus = new EventBus();
    api = new ClientImpl(client);
    source = new SceneEventSource(client, bus);
    source.tick();
});

/** The loc index the map builder makes: by plane, every tile's locs in tile order. */
function index(baseX: number, baseY: number, span: number, locs: Loc[]) {
    const planes = [0, 1, 2, 3].map((plane) => {
        const offsets = new Uint32Array(span * span + 1), ids: number[] = [], typeRots: number[] = [];
        for (let tile = 0; tile < span * span; tile++) {
            for (const [id, shape, x, y, rotation = 0, at = 0] of locs) {
                if (at !== plane || (y - baseY) * span + x - baseX !== tile) continue;
                ids.push(id);
                typeRots.push(rotation << 6 | shape);
            }
            offsets[tile + 1] = ids.length;
        }
        return { offsets, ids: Int32Array.from(ids), typeRots: Uint8Array.from(typeRots) };
    });
    return {
        tileLocOffsetsByLevel: planes.map((p) => p.offsets), tileLocIdsByLevel: planes.map((p) => p.ids),
        tileLocTypeRotByLevel: planes.map((p) => p.typeRots),
    };
}

/** Loads a square as the renderer does: over the one that was there, if any. */
function load(mapX: number, mapY: number, locs: Loc[], place: { baseX?: number; baseY?: number; span?: number } = {}) {
    const { baseX = mapX * 64, baseY = mapY * 64, span = 64 } = place;
    const map = Object.assign(Object.create(WebGLMapSquare.prototype), {
        mapX, mapY, renderPosX: baseX / 64, renderPosY: baseY / 64, borderSize: 6, heightMapSize: span + 12, collisionMaps: [],
        locDataChangedListeners: new Set(), locIdsAtLocalBuffer: [], locTypeRotsAtLocalBuffer: [], ...index(baseX, baseY, span, locs), delete() {},
    });
    maps.addMap(mapX, mapY, map);
    return { map, change: (now: Loc[]) => map.refreshLocSceneMetadata({ collisionDatas: [], ...index(baseX, baseY, span, now) }) };
}

const KINDS = ["GameObject", "WallObject", "DecorativeObject", "GroundObject"] as const;
type Seen = { what: string; object: any; tile: Tile };

/** A plugin that notes every object event. It throws what a handler threw, which the event bus only logs. */
function watch(also: (seen: Seen) => void = () => {}) {
    const seen: Seen[] = [], errors: unknown[] = [];
    const names = KINDS.flatMap((kind) => [`${kind}Spawned`, `${kind}Despawned`]);
    class TestPlugin extends Plugin {
        static subscribe = Object.fromEntries(names.map((name) => [`on${name}`, {}]));
    }
    const plugin: any = new TestPlugin();
    for (const name of names) {
        plugin[`on${name}`] = (event: any) => {
            const one = { what: name, object: event[`get${name.replace(/(S|Des)pawned$/, "")}`](), tile: event.getTile() };
            seen.push(one);
            try {
                also(one);
            } catch (error) {
                errors.push(error);
            }
        };
    }
    bus.register(plugin);
    return {
        seen,
        plugin,
        stop: () => bus.unregister(plugin),
        take(): string[] {
            if (errors.length > 0) throw errors[0];
            return seen.splice(0).map(({ what, object }) => `${what} ${object.getId()}`);
        },
    };
}

const at = (point: WorldPoint) => [point.getX(), point.getY(), point.getPlane()];
const tileAt = (x: number, y: number, plane = 0) => api.getScene().getTiles()[plane][x - ClientState.baseX][y - ClientState.baseY];

test("a square that loads posts its objects, tile by tile, each as its own kind", () => {
    const plugin = watch(({ tile, object }) => assert.deepEqual(at(tile.getWorldLocation()), at(object.getWorldLocation())));
    load(50, 50, [
        [DOOR, WALL, 3210, 3210], [TORCH, ON_WALL, 3210, 3210], [FLOWERS, FLAT, 3210, 3210], [STUMP, NORMAL, 3210, 3210],
        [DOOR, 9, 3211, 3210], [DOOR, 12, 3212, 3210, 0, 1],
    ]);
    assert.deepEqual(plugin.take(), [
        `WallObjectSpawned ${DOOR}`, `DecorativeObjectSpawned ${TORCH}`, `GroundObjectSpawned ${FLOWERS}`, `GameObjectSpawned ${STUMP}`,
        `GameObjectSpawned ${DOOR}`, `GameObjectSpawned ${DOOR}`,
    ], "a diagonal wall and a roof stand on the ground");
    maps.removeMap(50, 50);
    assert.deepEqual([plugin.take(), tileAt(3210, 3210).getWallObject()], [[], null], "it can still come back built anew");
    source.tick();
    assert.equal(plugin.take().filter((line) => line.includes("Despawned")).length, 6);
});

for (const renderer of ["WebGL", "WebGPU"]) {
    test(`a changed object despawns, then its replacement spawns (${renderer})`, () => {
        const rest: Loc[] = [[DOOR, WALL, 3205, 3205], [TREE, NORMAL, 3220, 3220]];
        const { map, change } = load(50, 50, [[TREE, NORMAL, 3210, 3210], ...rest]);
        const refresh = renderer === "WebGL" ? change : (now: Loc[]) => {
            // Only what refreshPartial does to the loc index: the geometry needs a GPU.
            try {
                WebGPUMapSquare.prototype.refreshPartial.call(map, { ...index(3200, 3200, 64, now), indices: new Int32Array(), vertices: new Uint8Array() }, {}, 0);
            } catch (error) {
                assert.equal(map.tileLocIdsByLevel[0].length, now.length, String(error));
            }
        };
        const tree = tileAt(3210, 3210).getGameObjects()[0], door = tileAt(3205, 3205).getWallObject();
        const plugin = watch(({ what, object }) => {
            const now = tileAt(3210, 3210).getGameObjects().map((o) => o.getId());
            assert.deepEqual(now, [STUMP], "a handler finds the new scene");
            if (what.endsWith("Despawned")) assert.equal(object, tree);
        });
        refresh([[STUMP, NORMAL, 3210, 3210], ...rest]);
        assert.deepEqual(plugin.take(), [`GameObjectDespawned ${TREE}`, `GameObjectSpawned ${STUMP}`]);
        assert.equal(tileAt(3205, 3205).getWallObject(), door, "what stayed is the same object");
        plugin.stop();

        refresh([[TREE, NORMAL, 3210, 3210], ...rest]);
        assert.notEqual(tileAt(3210, 3210).getGameObjects()[0], tree, "a tree that grew back is another one");
        assert.deepEqual(plugin.take(), [], "and nobody was told");
    });
}

test("a door that turns is a new object, the same scene built again is not", () => {
    const { change } = load(50, 50, [[DOOR, WALL, 3210, 3210, 0]]);
    const plugin = watch(), door = tileAt(3210, 3210).getWallObject();
    change([[DOOR, WALL, 3210, 3210, 0]]);
    load(50, 50, [[DOOR, WALL, 3210, 3210, 0]]);
    assert.deepEqual(plugin.take(), []);
    assert.equal(tileAt(3210, 3210).getWallObject(), door);
    load(50, 50, [[DOOR, WALL, 3210, 3210, 1], [TREE, NORMAL, 3212, 3212]]).change([[DOOR, WALL, 3210, 3210, 1]]);
    assert.deepEqual(plugin.take(), [`WallObjectDespawned ${DOOR}`, `WallObjectSpawned ${DOOR}`, `GameObjectSpawned ${TREE}`, `GameObjectDespawned ${TREE}`]);
});

test("what a renderer takes away and builds again only posts what differs", () => {
    const scene: Loc[] = [[DOOR, WALL, 3210, 3210], [TREE, NORMAL, 3220, 3220]];
    load(50, 50, scene);
    const plugin = watch(), door = tileAt(3210, 3210).getWallObject();
    // A whole square on WebGPU, and an instance or a deck on both renderers.
    maps.removeMap(50, 50);
    load(50, 50, [scene[0], [STUMP, NORMAL, 3215, 3215]]);
    source.tick();
    assert.deepEqual(plugin.take(), [`GameObjectDespawned ${TREE}`, `GameObjectSpawned ${STUMP}`]);
    assert.ok(tileAt(3210, 3210).getWallObject() === door);

    maps.removeMap(50, 50);
    ClientState.baseX = 3212;
    load(50, 50, [[STUMP, NORMAL, 3215, 3215]]);
    source.tick();
    assert.deepEqual(plugin.take(), [`WallObjectDespawned ${DOOR}`], "also when the scene moved meanwhile");

    maps.removeMap(50, 50);
    load(50, 50, [[STUMP, NORMAL, 3215, 3215]], { baseX: 3192, span: 104 });
    source.tick();
    assert.deepEqual(plugin.take(), [`GameObjectSpawned ${STUMP}`, `GameObjectDespawned ${STUMP}`], "a square drawn elsewhere is another one");

    maps.removeMap(50, 50);
    ClientState.baseX = 3264;
    source.tick();
    assert.deepEqual(plugin.take(), [`GameObjectDespawned ${STUMP}`], "it stood in the scene before this one");
});

test("the client's own ticks post them", async () => {
    for (const extension of [".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) require.extensions[extension] = (module: any) => { module.exports = ""; };
    const { RuneLite } = await import("../runelite/client/RuneLite");
    const { state } = await import("../network/serverConnection/state");
    Object.assign(client, { loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} } });
    const runeLite = RuneLite.start(client, false);
    bus = runeLite.eventBus;
    const plugin = watch();
    load(50, 50, [[STUMP, NORMAL, 3210, 3210]]);
    runeLite.postClientTick();
    assert.deepEqual(plugin.take(), [`GameObjectSpawned ${STUMP}`]);
    ClientState.baseX = 3300;
    for (const tick of state.tickListeners) tick(1, 0);
    assert.deepEqual(plugin.take(), [`GameObjectDespawned ${STUMP}`], "a region load, before that tick's GameTick");
    ClientState.baseX = 3200;
    runeLite.postClientTick();
    plugin.take();
    maps.removeMap(50, 50);
    runeLite.postClientTick();
    assert.deepEqual(plugin.take(), [`GameObjectDespawned ${STUMP}`]);
});

test("everything that went is told before anything that came", () => {
    const { change } = load(50, 50, [[DOOR, WALL, 3211, 3210]]);
    const plugin = watch();
    change([[DOOR, WALL, 3210, 3210]]);
    assert.deepEqual(plugin.take(), [`WallObjectDespawned ${DOOR}`, `WallObjectSpawned ${DOOR}`]);
});

test("objects read without a subscriber stay the same, and are let go when they despawn", () => {
    const { change } = load(50, 50, [[TREE, NORMAL, 3210, 3210]]);
    const tree = tileAt(3210, 3210).getGameObjects()[0];
    change([]);
    change([[TREE, NORMAL, 3210, 3210]]);
    assert.ok(tileAt(3210, 3210).getGameObjects()[0] !== tree);
});

test("a tile shows its objects before the first tick", () => {
    load(50, 50, [[STUMP, NORMAL, 3210, 3210]]);
    api = new ClientImpl({ ...client });
    assert.equal(tileAt(3210, 3210).getGameObjects().length, 1);
});

test("only what is wholly in the 104x104 scene counts, and a region load moves it", () => {
    const plugin = watch(({ tile, object }) => assert.deepEqual(at(tile.getWorldLocation()), at(object.getWorldLocation())));
    load(50, 50, [[STUMP, NORMAL, 3203, 3210], [STUMP, NORMAL, 3230, 3210]]);
    load(51, 50, [[STUMP, NORMAL, 3303, 3210], [TREE, NORMAL, 3303, 3220], [TREE, NORMAL, 3305, 3230]]);
    assert.deepEqual(plugin.take(), Array(3).fill(`GameObjectSpawned ${STUMP}`), "the trees reach over the edge");
    const kept = tileAt(3230, 3210).getGameObjects()[0], tiles = api.getScene().getTiles();

    ClientState.baseX = 3208;
    source.tick();
    source.tick();
    assert.deepEqual(plugin.seen.map(({ what, object }) => [what, ...at(object.getWorldLocation())]), [
        ["GameObjectDespawned", 3203, 3210, 0], ["GameObjectSpawned", 3303, 3220, 0], ["GameObjectSpawned", 3305, 3230, 0],
    ]);
    plugin.take();
    assert.equal(tileAt(3230, 3210).getGameObjects()[0], kept, "what stays is the same object");
    assert.equal(kept.getSceneMinLocation().x, 22, "at its new place in the scene");
    assert.notEqual(api.getScene().getTiles(), tiles);
    assert.equal(api.getScene().getTiles(), api.getScene().getTiles());
});

test("a login posts everything after LOADING, and a logout nothing", () => {
    const plugin = watch();
    ClientState.scenePositionReady = false;
    source.tick();
    load(50, 50, [[STUMP, NORMAL, 3210, 3210]]);
    assert.deepEqual(plugin.take(), [], "no scene is up");

    bus.post(new GameStateChanged(GameState.LOADING));
    source.tick();
    assert.deepEqual(plugin.take(), [], "the server has not placed us");
    ClientState.scenePositionReady = true;
    source.tick();
    assert.deepEqual(plugin.take(), [`GameObjectSpawned ${STUMP}`]);
    const stump = tileAt(3210, 3210).getGameObjects()[0];

    bus.post(new GameStateChanged(GameState.LOGGED_IN));
    source.tick();
    bus.post(new GameStateChanged(GameState.LOADING));
    source.tick();
    assert.deepEqual(plugin.take(), [`GameObjectSpawned ${STUMP}`], "plugins cleared their lists at LOADING");
    assert.notEqual(tileAt(3210, 3210).getGameObjects()[0], stump);

    // A logout empties the world first, and only then forgets where the scene was.
    const last = tileAt(3210, 3210).getGameObjects()[0];
    maps.removeMap(50, 50);
    ClientState.scenePositionReady = false;
    source.tick();
    assert.deepEqual(plugin.take(), []);
    load(50, 50, [[STUMP, NORMAL, 3210, 3210]]);
    ClientState.scenePositionReady = true;
    source.tick();
    assert.deepEqual(plugin.take(), [`GameObjectSpawned ${STUMP}`]);
    assert.ok(tileAt(3210, 3210).getGameObjects()[0] !== last);
});

test("another renderer takes the scene over", () => {
    load(50, 50, [[STUMP, NORMAL, 3210, 3210]]);
    const plugin = watch(), old = maps;
    maps = new MapManager<any>(4, () => {});
    client.renderer = { mapManager: maps };
    source.tick();
    assert.deepEqual(plugin.take(), [`GameObjectDespawned ${STUMP}`]);
    load(50, 50, [[STUMP, NORMAL, 3210, 3210]]);
    assert.deepEqual(plugin.take(), [`GameObjectSpawned ${STUMP}`]);
    old.removeMap(50, 50);
    maps = old;
    load(50, 50, [[TREE, NORMAL, 3210, 3210]]);
    assert.deepEqual(plugin.take(), [], "the old one is no longer followed");
});

test("what is on a tile, also when it is a larger object's", () => {
    const { change } = load(50, 50, [[HOUSE, NORMAL, 3262, 3210, 1], [FLOWERS, FLAT, 3263, 3211], [DOOR, WALL, 3263, 3211], [TORCH, ON_WALL, 3263, 3211]]);
    load(51, 50, []);
    const house = tileAt(3262, 3210).getGameObjects()[0];
    // 4x3 turned a quarter is 3x4, and reaches into the next map square.
    assert.deepEqual([house.sizeX(), house.sizeY()], [3, 4]);
    for (const [x, y] of [[3263, 3211], [3264, 3213]]) {
        const objects = tileAt(x, y).getGameObjects();
        assert.ok(objects.length === 1 && objects[0] === house, `${x}, ${y}`);
    }
    for (const [x, y] of [[3265, 3210], [3262, 3214], [3261, 3210]]) assert.equal(tileAt(x, y).getGameObjects().length, 0, `${x}, ${y}`);
    assert.deepEqual(tileAt(3262, 3210, 1).getGameObjects(), []);
    ClientState.baseX = 3263;
    assert.equal(tileAt(3264, 3213).getGameObjects().length, 0, "it reaches out of the scene now");
    ClientState.baseX = 3200;
    const tile = tileAt(3263, 3211);
    assert.deepEqual([tile.getGroundObject()?.getId(), tile.getWallObject()?.getId(), tile.getDecorativeObject()?.getId()], [FLOWERS, DOOR, TORCH]);
    assert.equal(tileAt(3262, 3210).getWallObject(), null);
    assert.deepEqual([tile.getSceneLocation(), tile.getLocalLocation().getX(), tile.getPlane()], [new Point(63, 11), 63 * 128 + 64, 0]);
    assert.deepEqual([api.getScene().getTiles().length, api.getScene().getTiles()[3].length, api.getScene().getTiles()[3][103].length], [4, 104, 104]);
    change([]);
    assert.deepEqual([tile.getGameObjects(), tile.getWallObject()], [[], null], "a tile shows what is there now");
});

test("where an object is and how it stands", () => {
    load(50, 50, [
        [HOUSE, NORMAL, 3210, 3212, 1], [TREE, DIAGONAL, 3220, 3220, 3, 1], [DOOR, CORNER, 3230, 3230, 3], [DOOR, WALL, 3231, 3230, 2],
        [DOOR, 1, 3232, 3230, 1],
    ]);
    const house = tileAt(3210, 3212).getGameObjects()[0], tree = tileAt(3220, 3220, 1).getGameObjects()[0];
    assert.deepEqual(at(house.getWorldLocation()), [3211, 3213, 0], "the middle tile, rounded to the south-west");
    assert.deepEqual([house.getX(), house.getY()], [10 * 128 + 192, 12 * 128 + 256]);
    assert.deepEqual([house.getSceneMinLocation(), house.getSceneMaxLocation()], [new Point(10, 12), new Point(12, 15)]);
    assert.ok(house.getLocalLocation().equals(new LocalPoint(house.getX(), house.getY())));
    assert.deepEqual([house.getConfig(), house.getOrientation(), house.getModelOrientation()], [1 << 6 | NORMAL, 512, 0]);
    assert.deepEqual([tree.getPlane(), tree.getOrientation(), tree.getModelOrientation()], [1, 3 * 512 + 256, 256]);
    const wall = (x: number): WallObject => tileAt(x, 3230).getWallObject()!;
    assert.deepEqual([3230, 3231, 3232].map((x) => [wall(x).getOrientationA(), wall(x).getOrientationB()]), [[8, 1], [4, 0], [32, 0]]);
    const bits = (hash: bigint, from: number, size: number) => Number(hash >> BigInt(from) & (1n << BigInt(size)) - 1n);
    const hash = (object: TileObject) => [[52, 12], [20, 32], [19, 1], [16, 3], [14, 2], [7, 7], [0, 7]].map(([from, size]) => bits(object.getHash(), from, size));
    assert.deepEqual(hash(house), [0, HOUSE, 1, 2, 0, 12, 10]);
    assert.deepEqual(hash(tree), [0, TREE, 0, 2, 1, 20, 20]);
    assert.equal(house.getWorldView(), api.getTopLevelWorldView());
});

test("an object on the canvas, and what the server says of its options", () => {
    const drawn: object[] = [];
    client.sceneGeometry = {
        tileHeight: (x: number) => x === 3211.5 ? -2 : 0,
        // Behind the camera beyond y 3300.
        worldToScreen: (x: number, height: number, y: number) => y > 3300 ? undefined : [x, y + height],
        locModelPoints: (loc: any) => {
            drawn.push(loc);
            return loc.id === DOOR ? [[[0, 0, 0], [4, 0, 0], [4, 0, 4]], [[10, 0, 0], [14, 0, 0], [14, 0, 4], [0, 0, 3301]]] : [[[0, 0, 0], [1, 0, 0]]];
        },
    };
    client.locOpFlagsAt = (x: number, y: number, id: number) => x === 3210 && y === 3212 && id === HOUSE ? 0b101 : undefined;
    client.locOpOverrideAt = (_x: number, _y: number, id: number, index: number) => id === HOUSE && index === 2 ? "Enter" : undefined;
    load(50, 50, [[HOUSE, NORMAL, 3210, 3212, 1], [DOOR, CORNER, 3230, 3230, 3]]);
    const house: GameObject = tileAt(3210, 3212).getGameObjects()[0], wall = tileAt(3230, 3230).getWallObject()!;
    assert.equal(house.getZ(), -256);
    assert.deepEqual(house.getCanvasLocation(), new Point(3211.5, 3212));
    assert.deepEqual(house.getCanvasLocation(128), new Point(3211.5, 3211));
    assert.deepEqual(house.getCanvasTilePoly()?.points, [[3210, 3212], [3213, 3212], [3213, 3216], [3210, 3216]]);
    assert.equal(house.getConvexHull(), null, "a line has no hull");
    assert.deepEqual(wall.getConvexHull()?.points, [[0, 0], [4, 0], [4, 4]]);
    assert.deepEqual(wall.getConvexHull2()?.points, [[10, 0], [14, 0], [14, 4]], "without the corner behind the camera");
    assert.deepEqual(wall.getClickbox()?.getBounds().width, 14, "both halves");
    assert.deepEqual(drawn[1], { id: DOOR, tileX: 3230, tileY: 3230, plane: 0, shape: CORNER, rotation: 3 });
    assert.deepEqual([0, 1, 2].map((op) => [house.isOpShown(op), house.getOpOverride(op)]), [[true, null], [false, null], [true, "Enter"]]);
    assert.ok(wall.isOpShown(4));
});

test("what an object plays", () => {
    const FOUNTAIN = 5000, GUARDIAN = 43700, AWAKE = 43701, GATE = 5001, MACHINE = 5002, PLAYS = 7, WAKES = 9363;
    Object.assign(types, {
        [TREE]: { sizeX: 2, sizeY: 2, seqId: -1 }, [DOOR]: { seqId: -1 }, [STUMP]: { seqId: -1 }, [TORCH]: { seqId: -1 },
        [FOUNTAIN]: { sizeX: 2, sizeY: 3, seqId: PLAYS }, [GATE]: { seqId: -1, randomSeqIds: [PLAYS] },
        [MACHINE]: { seqId: WAKES, transforms: [1], transform: () => ({ id: 1, seqId: PLAYS }) },
        // Placed by its own size, drawn as a smaller form.
        [GUARDIAN]: { sizeX: 3, sizeY: 3, seqId: -1, transforms: [AWAKE, -1], transform: () => ({ id: AWAKE, sizeX: 1, sizeY: 1, seqId: -1 }) },
    });
    const animation = (id: number, x: number, y: number, seq: number, plane = 0) =>
        new LocAnimated(0, 0, 0, 0, 0, 0, 0, 0, { frames: [] } as any, { id: seq, frameStep: -1, frameIds: [0], frameLengths: [5] } as any, 0, false, id, x, y, plane, 0);
    const locs: Loc[] = [
        [FOUNTAIN, NORMAL, 3210, 3212, 1], [FOUNTAIN, NORMAL, 3220, 3212], [GUARDIAN, NORMAL, 3230, 3230], [TREE, NORMAL, 3240, 3240], [STUMP, NORMAL, 3250, 3250], [GATE, NORMAL, 3251, 3250],
        [MACHINE, NORMAL, 3252, 3250], [STUMP, NORMAL, 3250, 3250, 0, 1], [TORCH, ON_WALL, 3260, 3250],
    ];
    const { map } = load(50, 50, locs), object = (x: number, y: number) => tileAt(x, y).getGameObjects()[0];
    const playing = (x: number, y: number, plane = 0): number | null | undefined => {
        const shown = tileAt(x, y, plane).getGameObjects()[0].getRenderable();
        return shown instanceof DynamicObject ? shown.getAnimation()?.getId() ?? null : undefined;
    };
    assert.deepEqual([playing(3220, 3212), playing(3251, 3250), playing(3252, 3250), playing(3230, 3230), playing(3240, 3240)], [PLAYS, PLAYS, PLAYS, null, undefined],
        "its own while the square is still being built; none for a form without one; a tree is a plain model");
    map.getTileRenderFlag = () => 0;
    // Turned, the fountain is 3 by 2.
    const turned = animation(FOUNTAIN, 10 * 128 + 192, 12 * 128 + 128, PLAYS), awake = animation(AWAKE, 30 * 128 + 192, 30 * 128 + 192, WAKES);
    map.locsAnimated = [turned, awake, animation(STUMP, 50 * 128 + 64, 50 * 128 + 64, WAKES), animation(STUMP, 50 * 128 + 64, 50 * 128 + 64, PLAYS, 1)];
    assert.deepEqual([playing(3210, 3212), playing(3230, 3230), playing(3250, 3250), playing(3250, 3250, 1)], [PLAYS, WAKES, WAKES, PLAYS], "what the server made it play");
    const held = object(3210, 3212).getRenderable() as DynamicObject;
    turned.seqType = undefined;
    assert.deepEqual([held.getAnimation(), playing(3210, 3212), playing(3220, 3212)], [null, null, PLAYS], "it played to its end");
    // A torch is drawn beside its tile's middle, and a two-sided decoration also in it: that one is nearer.
    const lit = animation(TORCH, 60 * 128 + 64 + 17, 50 * 128 + 64, WAKES);
    const torchPlays = () => (tileAt(3260, 3250).getDecorativeObject()!.getRenderable() as DynamicObject).getAnimation()?.getId();
    map.locsAnimated = [lit];
    assert.equal(torchPlays(), WAKES);
    map.locsAnimated = [lit, animation(TORCH, 60 * 128 + 64, 50 * 128 + 64, PLAYS)];
    assert.equal(torchPlays(), PLAYS);
    // The same object on two floors, of which the server animates the upper; then a bridge, which is drawn a level higher.
    map.locsAnimated = [animation(STUMP, 50 * 128 + 64, 50 * 128 + 64, WAKES, 1)];
    assert.deepEqual([playing(3250, 3250), playing(3250, 3250, 1)], [undefined, WAKES]);
    map.getTileRenderFlag = (level: number, x: number, y: number) => level === 1 && x === 50 && y === 50 ? 2 : 0;
    assert.equal(playing(3250, 3250), WAKES);
    // The renderer builds the square again.
    maps.removeMap(50, 50);
    load(50, 50, locs).map.locsAnimated = [animation(FOUNTAIN, 10 * 128 + 192, 12 * 128 + 128, WAKES)];
    assert.equal(held.getAnimation()?.getId(), WAKES);
});

test("the tiles around the scene", () => {
    const plugin = watch();
    load(49, 50, [[STUMP, NORMAL, 3190, 3210], [HOUSE, NORMAL, 3198, 3220], [STUMP, NORMAL, 3159, 3210]]);
    const scene = api.getScene(), tiles = scene.getTiles(), extended = scene.getExtendedTiles();
    assert.deepEqual([extended.length, extended[3].length, extended[3][183].length], [4, 184, 184]);
    assert.equal(extended[0][40][40], tiles[0][0][0]);
    assert.equal(extended[2][143][143], tiles[2][103][103]);
    const outside = extended[0][30][50];
    assert.deepEqual([at(outside.getWorldLocation()), outside.getSceneLocation(), outside.getGameObjects().map((object) => object.getId())], [[3190, 3210, 0], new Point(-10, 10), [STUMP]]);
    assert.deepEqual([extended[0][38][60].getGameObjects().length, tiles[0][0][20].getGameObjects().length], [1, 0], "half a house is out there, and not in the scene");
    assert.deepEqual(plugin.take(), [], "nothing out there is posted");
    assert.equal(scene.getExtendedTiles(), extended);
    ClientState.baseX = 3208;
    assert.deepEqual(at(scene.getExtendedTiles()[0][0][0].getWorldLocation()), [3168, 3160, 0]);
    ClientState.baseX = 3200;
    ClientState.inInstance = true;
    const around = scene.getExtendedTiles();
    assert.deepEqual([around[0].length, around[0][50][50], around[0][30][50].getGameObjects()], [184, scene.getTiles()[0][10][10], []], "an instance has nothing around it, at the same places");
});

test("the hull around points", () => {
    const hull = convexHull([[2, 2], [0, 0], [4, 0], [2, 0], [4, 4], [0, 4], [1, 3], [0, 0]]);
    assert.deepEqual(hull?.points, [[0, 0], [4, 0], [4, 4], [0, 4]]);
    for (const flat of [[], [[1, 1]], [[1, 1], [1, 1], [1, 1]], [[0, 0], [1, 1], [2, 2]]]) assert.equal(convexHull(flat as Array<[number, number]>), null);
});

test("a boat's deck is a scene of its own", () => {
    const chunk = packTemplateChunk(0, 400, 50, 0), grid = Array.from({ length: 13 }, () => new Array(13).fill(-1));
    grid[6][6] = chunk;
    client.worldViewManager.createWorldView(3, 104, 104, {
        baseX: 6400 - 48, baseY: 800 - 48, regionX: 800, regionY: 100, sizeXEntity: 8, sizeZEntity: 8, templateChunks: [grid, grid, grid, grid],
    });
    const plugin = watch();
    load(203, 203, [[BOOTH, NORMAL, 6402, 803], [BOOTH, NORMAL, 6407, 807]], { baseX: 6400 - 48, baseY: 800 - 48, span: 104 });
    assert.deepEqual(plugin.take(), [`GameObjectSpawned ${BOOTH}`], "the second reaches off the deck");
    const view = api.getWorldView(3)!, booth = view.getScene().getTiles()[0][2][3].getGameObjects()[0];
    assert.equal(booth.getWorldView(), view);
    assert.deepEqual([booth.getX(), booth.getY(), booth.getLocalLocation().getWorldView()], [2 * 128 + 64, 3 * 128 + 128, 3]);
    client.sceneGeometry = { locModelPoints: () => [[[0, 0, 0], [4, 0, 0], [4, 0, 4]]], worldToScreen: (x: number, _: number, y: number) => [x, y] };
    assert.equal(booth.getConvexHull(), null, "it has no place in the main scene");
    assert.deepEqual([view.getSizeX(), view.getScene().getTiles()[0].length, view.isInstance()], [8, 8, true]);
    assert.deepEqual([view.getInstanceTemplateChunks()[0], view.getMapRegions()], [[[chunk]], [50 << 8 | 6]]);
    assert.deepEqual(at(WorldPoint.fromLocalInstance(api, booth.getLocalLocation())), [3202, 404, 0]);

    ClientState.baseX = 3208;
    source.tick();
    assert.deepEqual(plugin.take(), [], "the main scene's move is not the boat's");
    Object.assign(ClientState, { baseX: 6400, baseY: 800 });
    source.tick();
    assert.deepEqual([plugin.take(), tileAt(6402, 803).getGameObjects().length], [[], 0], "nor is what stands on it the main scene's");
    maps.removeMap(203, 203);
    source.tick();
    assert.deepEqual(plugin.take(), [`GameObjectDespawned ${BOOTH}`]);
    load(203, 203, [[BOOTH, NORMAL, 6402, 803]], { baseX: 6400 - 48, baseY: 800 - 48, span: 104 });
    plugin.take();
    maps.removeMap(203, 203);
    client.worldViewManager.removeWorldView(3);
    source.tick();
    assert.deepEqual(plugin.take(), [], "a boat takes its deck along");
    assert.equal(api.getWorldView(3), null);
    assert.ok(api.getWorldView(0) === api.getTopLevelWorldView());

    // Its number goes to a longer boat.
    client.worldViewManager.createWorldView(3, 104, 104, { regionX: 800, regionY: 100, sizeXEntity: 8, sizeZEntity: 16 });
    assert.deepEqual(api.getWorldView(3)!.getScene().getTiles()[0].map((column) => column.length), Array(8).fill(16));
    client.worldViewManager.createWorldView(3, 104, 104, { regionX: 800, regionY: 100, sizeXEntity: 16, sizeZEntity: 16 });
    assert.equal(api.getWorldView(3)!.getScene().getTiles()[0].length, 16);
});

test("GameEventManager tells a late subscriber what stands in the scene", () => {
    client.gameState = EngineGameState.LOGGED_IN;
    const grid = Array.from({ length: 13 }, () => new Array(13).fill(-1));
    grid[6][6] = packTemplateChunk(0, 400, 50, 0);
    client.worldViewManager.createWorldView(3, 104, 104, {
        baseX: 6400 - 48, baseY: 800 - 48, regionX: 800, regionY: 100, sizeXEntity: 8, sizeZEntity: 8, templateChunks: [grid, grid, grid, grid],
    });
    client.worldViewManager.getWorldEntity(3).setPosition({ x: 0, y: 0, z: 0, orientation: 0 });
    load(50, 50, [[TREE, NORMAL, 3210, 3210], [DOOR, WALL, 3212, 3210], [TORCH, ON_WALL, 3212, 3210], [FLOWERS, FLAT, 3213, 3210, 0, 1]]);
    load(49, 50, [[STUMP, NORMAL, 3190, 3210]]);
    load(203, 203, [[BOOTH, NORMAL, 6402, 803]], { baseX: 6400 - 48, baseY: 800 - 48, span: 104 });
    source.tick();
    const others = watch(), late = watch();
    late.stop();
    const plugin = late.plugin, manager = new GameEventManager(client, new ClientThread());
    manager.simulateGameEvents(plugin);
    assert.deepEqual([late.take(), others.take()], [
        [`GameObjectSpawned ${TREE}`, `WallObjectSpawned ${DOOR}`, `DecorativeObjectSpawned ${TORCH}`, `GroundObjectSpawned ${FLOWERS}`, `GameObjectSpawned ${BOOTH}`], [],
    ], "a large one once, nothing from outside the scene, and nobody else hears of it");
    manager.simulateGameEvents(plugin);
    assert.equal(late.take().length, 5, "again when asked again");
    Object.assign(ClientState, { baseX: 6400, baseY: 800 });
    manager.simulateGameEvents(plugin);
    assert.equal(late.take().length, 5, "the next scene's are still to be told of");
    source.tick();
    manager.simulateGameEvents(plugin);
    assert.deepEqual(late.take(), [`GameObjectSpawned ${BOOTH}`], "a deck's is not the main scene's too");
    const boats = client.worldViewManager;
    client.worldViewManager = { get getWorldView() { throw new Error("no boats"); } };
    try { manager.simulateGameEvents(plugin); } catch { /* The thread may log it instead. */ }
    client.worldViewManager = boats;
    late.take();
    manager.simulateGameEvents({});
    assert.deepEqual(late.take(), [], "one that failed is not told of what the next asks for");
    client.gameState = EngineGameState.LOGIN_SCREEN;
    manager.simulateGameEvents(plugin);
    assert.deepEqual(late.take(), []);
});

test("world tiles from the scene, in and out of an instance", () => {
    assert.deepEqual([api.getBaseX(), api.getBaseY(), api.isInInstancedRegion(), api.getInstanceTemplateChunks()], [3200, 3200, false, []]);
    assert.deepEqual(api.getMapRegions(), [12850, 12851, 13106, 13107]);
    const point = new LocalPoint(10 * 128 + 5, 20 * 128 + 100);
    assert.deepEqual(at(WorldPoint.fromLocal(api, point)), [3210, 3220, 0]);
    assert.deepEqual(at(WorldPoint.fromLocal(api.getScene(), 1285, 2660, 2)), [3210, 3220, 2]);
    assert.deepEqual(at(WorldPoint.fromScene(api, 10, 20, 1)), [3210, 3220, 1]);
    assert.deepEqual(at(WorldPoint.fromLocalInstance(api, point)), [3210, 3220, 0]);
    assert.deepEqual(at(new WorldPoint(1, 2, 0).dz(2)), [1, 2, 2]);
    assert.deepEqual([3199, 3200, 3303, 3304].map((x) => WorldPoint.isInScene(api, x, 3200)), [false, true, true, false]);
    assert.equal(WorldPoint.toLocalInstance(api, new WorldPoint(3210, 3220, 0)).length, 1);
    assert.deepEqual(WorldPoint.toLocalInstance(api, new WorldPoint(3400, 3220, 0)), []);

    const chunks = [0, 1, 2, 3].map(() => Array.from({ length: 13 }, () => new Array(13).fill(-1)));
    for (const rotation of [0, 1, 2, 3]) chunks[0][1 + rotation][2] = packTemplateChunk(1, 402, 403, rotation);
    Object.assign(ClientState, { inInstance: true, instanceTemplateChunks: chunks, baseX: 6400, baseY: 6400 });
    const source = new WorldPoint(402 * 8 + 1, 403 * 8 + 2, 1);
    const copies = WorldPoint.toLocalInstance(api, source);
    // Clockwise, a quarter turn a time.
    assert.deepEqual(copies.map(at), [[6409, 6418, 0], [6418, 6422, 0], [6430, 6421, 0], [6437, 6417, 0]]);
    for (const copy of copies) assert.deepEqual(at(WorldPoint.fromLocalInstance(api, LocalPoint.fromWorld(api, copy)!)), at(source));
    assert.deepEqual(api.getMapRegions(), [50 << 8 | 50]);
    assert.ok(api.isInInstancedRegion());
});

test("the tile under the mouse", () => {
    assert.equal(api.getSelectedSceneTile(), null);
    const input = { mouseX: 300, mouseY: 200, locked: false, isPointerLock: () => input.locked };
    client.inputManager = input;
    client.camera = { containsScreenPoint: (x: number) => x < 500 };
    client.sceneGeometry = { tileAt: (x: number, y: number) => ({ tileX: 3180 + x / 10, tileY: 3200 + y / 10, plane: 1 }) };
    assert.ok(api.getSelectedSceneTile() === tileAt(3210, 3220, 1));
    input.locked = true;
    assert.equal(api.getSelectedSceneTile(), null, "no mouse on the screen");
    input.locked = false;
    client.menuTile = { tileX: 3211, tileY: 3221 };
    client.menuOpen = true;
    assert.ok(api.getSelectedSceneTile() === tileAt(3211, 3221), "the menu's, while it is open");
    client.menuTile = { tileX: 3100, tileY: 3221 };
    assert.equal(api.getSelectedSceneTile(), null);
    client.menuOpen = false;
    input.mouseX = 600;
    assert.equal(api.getSelectedSceneTile(), null, "beside the game view");
});
