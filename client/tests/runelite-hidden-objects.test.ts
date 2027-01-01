import "./browser-self";
import "./register-render-assets";
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { GameState } from "@runelite/api/GameState";
import type { GameObject, TileObject } from "@runelite/api/TileObject";
import { GameObjectDespawned, GameObjectSpawned, GameStateChanged, GameTick, GroundObjectDespawned } from "@runelite/api/events";
import { RenderCallbackManager } from "@runelite/client/callback/RenderCallbackManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { packTemplateChunk } from "../common/instance/InstanceTypes";
import { ClientState } from "../game/ClientState";
import { GameState as EngineGameState } from "../game/login/GameState";
import { MapManager } from "../game/MapManager";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { WebGLMapSquare } from "../render/WebGLMapSquare";
import { actorsOf } from "../runelite/impl/Actors";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { scenesOf } from "../runelite/impl/Scenes";
import { SceneEventSource } from "../runelite/impl/SceneEventSource";

// What plugins take out of the scene or leave out of the picture, from their call to what the renderer is asked.

const TREE = 1276, STUMP = 1342, FLOWERS = 1188, NORMAL = 10, FLAT = 22;
type Loc = [id: number, shape: number, x: number, y: number, rotation?: number, plane?: number];
let client: any, api: ClientImpl, bus: EventBus, source: SceneEventSource, maps: MapManager<any>, callbacks: RenderCallbackManager;
/** What was told, and what the renderer was asked to build again. */
let told: string[], built: string[];

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0, scenePositionReady: true, inInstance: false, instanceTemplateChunks: null });
    maps = new MapManager<any>(4, () => {});
    told = [];
    built = [];
    client = {
        gameState: EngineGameState.LOGGED_IN,
        renderer: { mapManager: maps, reloadLoc: ({ x, y }: { x: number; y: number }, id: number) => built.push(`${id} ${x},${y}`) },
        worldViewManager: new WorldViewManager(), locTypeLoader: { load: () => ({ sizeX: 1, sizeY: 1, isInteractive: 1 }) },
    };
    bus = new EventBus();
    callbacks = new RenderCallbackManager();
    api = new ClientImpl(client);
    source = new SceneEventSource(client, bus, callbacks);
    source.tick();
});

function listen(): void {
    bus.subscribe(GameObjectSpawned, (event) => told.push(`+${event.getGameObject().getId()}`));
    bus.subscribe(GameObjectDespawned, (event) => told.push(`-${event.getGameObject().getId()}`));
    bus.subscribe(GroundObjectDespawned, (event) => told.push(`-${event.getGroundObject().getId()}`));
    bus.subscribe(GameStateChanged, (event) => told.push(event.getGameState()));
}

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

const tileAt = (x: number, y: number) => api.getScene().getTiles()[0][x - ClientState.baseX][y - ClientState.baseY];
const treeAt = (x: number, y: number): GameObject => tileAt(x, y).getGameObjects()[0]!;
const hidden = () => [...source.hides.hiddenLocs!()!].sort();
/** What happened since the last time, after the next client tick. */
function next() {
    source.tick();
    return { told: told.splice(0), built: built.splice(0), hidden: hidden() };
}

test("an object that is taken out is gone for plugins and the renderer, until it really goes", () => {
    const { change } = load(50, 50, [[TREE, NORMAL, 3210, 3210, 1], [TREE, NORMAL, 3211, 3210], [FLOWERS, FLAT, 3210, 3210]]);
    listen();
    const tree = treeAt(3210, 3210), other = treeAt(3211, 3210);
    api.getScene().removeGameObject(tree);
    assert.deepEqual(told.splice(0), [`-${TREE}`], "at once");
    assert.deepEqual([tileAt(3210, 3210).getGameObjects(), treeAt(3211, 3210) === other, built], [[], true, []]);
    api.getScene().removeGameObject(tree);
    assert.deepEqual(next(), { told: [], built: [`${TREE} 3210,3210`], hidden: [`3210,3210,0,${TREE},74`] });
    assert.deepEqual(next(), { told: [], built: [], hidden: [`3210,3210,0,${TREE},74`] }, "built once");
    const same = source.hides.hiddenLocs!();
    source.tick();
    assert.ok(source.hides.hiddenLocs!() === same);

    tileAt(3210, 3210).setGroundObject(other as never);
    assert.equal(tileAt(3210, 3210).getGroundObject()!.getId(), FLOWERS, "another can't be set");
    tileAt(3210, 3210).setGroundObject(null);
    tileAt(3211, 3210).setGroundObject(null);
    assert.equal(tileAt(3210, 3210).getGroundObject(), null);
    assert.deepEqual(next(), { told: [`-${FLOWERS}`], built: [`${FLOWERS} 3210,3210`], hidden: [`3210,3210,0,${FLOWERS},22`, `3210,3210,0,${TREE},74`] });

    change([[STUMP, NORMAL, 3210, 3210, 1], [TREE, NORMAL, 3211, 3210], [FLOWERS, FLAT, 3210, 3210]]);
    assert.deepEqual(next(), { told: [`+${STUMP}`], built: [`${TREE} 3210,3210`], hidden: [`3210,3210,0,${FLOWERS},22`] }, "it despawned before");
    change([[TREE, NORMAL, 3210, 3210, 1], [TREE, NORMAL, 3211, 3210], [FLOWERS, FLAT, 3210, 3210]]);
    assert.deepEqual(next().told, [`-${STUMP}`, `+${TREE}`], "a tree that grew back is another one");
    assert.ok(treeAt(3210, 3210) !== tree);
    api.getScene().removeGameObject(tree);
    assert.deepEqual([told, treeAt(3210, 3210).getId()], [[], TREE], "the old one can't take it out");
});

test("also when nobody listens", () => {
    const { change } = load(50, 50, [[TREE, NORMAL, 3210, 3210]]);
    api.getScene().removeGameObject(treeAt(3210, 3210));
    assert.equal(next().hidden.length, 1);
    change([]);
    change([[TREE, NORMAL, 3210, 3210]]);
    assert.deepEqual([next().hidden, treeAt(3210, 3210).getId()], [[], TREE]);
});

test("it stays away while it is in the scene, also when that moves", () => {
    load(50, 50, [[TREE, NORMAL, 3210, 3210]]);
    listen();
    api.getScene().removeGameObject(treeAt(3210, 3210));
    next();
    ClientState.baseX = 3208;
    assert.deepEqual(next(), { told: [], built: [], hidden: [`3210,3210,0,${TREE},10`] });
    ClientState.baseX = 3216;
    assert.deepEqual(next(), { told: [], built: [`${TREE} 3210,3210`], hidden: [] });
    ClientState.baseX = 3208;
    assert.deepEqual(next(), { told: [`+${TREE}`], built: [], hidden: [] });
});

test("what lies around the scene can't be taken out", () => {
    load(49, 50, [[TREE, NORMAL, 3190, 3210]]);
    const around = (api.getTopLevelWorldView().getScene().getExtendedTiles()[0].flat().find((tile) => tile?.getGameObjects()[0])!).getGameObjects()[0]!;
    assert.equal(around.getId(), TREE);
    listen();
    api.getScene().removeGameObject(around);
    assert.deepEqual(next(), { told: [], built: [], hidden: [] });
});

test("a handler can take objects out, told already or not", () => {
    bus.subscribe(GameObjectSpawned, (event) => {
        if (event.getGameObject().getId() !== TREE) return;
        api.getScene().removeGameObject(event.getGameObject());
        api.getScene().removeGameObject(tileAt(3215, 3215).getGameObjects()[0]!);
    });
    listen();
    load(50, 50, [[TREE, NORMAL, 3210, 3210], [STUMP, NORMAL, 3215, 3215]]);
    assert.deepEqual(next(), {
        told: [`-${TREE}`, `-${STUMP}`, `+${TREE}`], built: [`${TREE} 3210,3210`, `${STUMP} 3215,3215`],
        hidden: [`3210,3210,0,${TREE},10`, `3215,3215,0,${STUMP},10`],
    });
});

test("LOADING has the scene loaded again, with all that was taken out", () => {
    load(50, 50, [[TREE, NORMAL, 3210, 3210], [STUMP, NORMAL, 3215, 3215]]);
    listen();
    const states: GameState[] = [];
    bus.subscribe(GameObjectSpawned, () => states.push(api.getGameState()));
    api.getScene().removeGameObject(treeAt(3210, 3210));
    next();
    api.setGameState(GameState.LOGGED_IN);
    api.setGameState(GameState.LOGIN_SCREEN);
    assert.deepEqual([told, api.getGameState()], [[], GameState.LOGGED_IN], "nothing else can be set");
    api.setGameState(GameState.LOADING);
    api.setGameState(GameState.LOADING);
    assert.deepEqual([told.splice(0), api.getGameState()], [[GameState.LOADING], GameState.LOADING]);
    assert.deepEqual(next(), { told: [`+${TREE}`, `+${STUMP}`, GameState.LOGGED_IN], built: [`${TREE} 3210,3210`], hidden: [] });
    assert.deepEqual([states, api.getGameState()], [[GameState.LOADING, GameState.LOADING], GameState.LOGGED_IN]);
    assert.deepEqual(next().told, []);

    // One that hides the same again at LOGGED_IN costs the renderer nothing.
    bus.subscribe(GameStateChanged, (event) => {
        if (event.getGameState() === GameState.LOGGED_IN) api.getScene().removeGameObject(treeAt(3210, 3210));
    });
    api.getScene().removeGameObject(treeAt(3210, 3210));
    next();
    api.setGameState(GameState.LOADING);
    assert.deepEqual(next().built, []);
    // Asked for in a handler, it waits for the next client tick.
    let again = true;
    bus.subscribe(GameStateChanged, (event) => {
        if (event.getGameState() !== GameState.LOGGED_IN || !again) return;
        again = false;
        api.setGameState(GameState.LOADING);
    }, -1);
    api.setGameState(GameState.LOADING);
    assert.deepEqual([next().built, api.getGameState()], [[], GameState.LOADING]);
    assert.deepEqual([next().built, api.getGameState()], [[], GameState.LOGGED_IN], "hidden again before the renderer heard of it");

    // The server moved the scene, and the client tick that tells of it is still to come.
    api.getScene().removeGameObject(treeAt(3210, 3210));
    ClientState.baseX = 3208;
    api.setGameState(GameState.LOADING);
    assert.equal(api.getGameState(), GameState.LOADING);
    next();

    client.gameState = EngineGameState.LOGIN_SCREEN;
    told.length = 0;
    api.setGameState(GameState.LOADING);
    assert.deepEqual([told, api.getGameState()], [[], GameState.LOGIN_SCREEN]);
});

test("a handler of a spawn can ask for it", () => {
    load(50, 50, [[TREE, NORMAL, 3210, 3210]]);
    ClientState.baseX = 3216;
    source.tick();
    let again = true;
    bus.subscribe(GameObjectSpawned, () => {
        if (again) api.setGameState(GameState.LOADING);
        again = false;
    });
    listen();
    ClientState.baseX = 3200;
    assert.deepEqual(next().told, [GameState.LOADING, `+${TREE}`], "the spawn it asked in is still told");
    assert.deepEqual(next().told, [`+${TREE}`, GameState.LOGGED_IN]);
});

test("a logout in between ends it", () => {
    load(50, 50, [[TREE, NORMAL, 3210, 3210]]);
    listen();
    api.setGameState(GameState.LOADING);
    told.length = 0;
    client.gameState = EngineGameState.LOGIN_SCREEN;
    ClientState.scenePositionReady = false;
    source.tick();
    assert.deepEqual([told, api.getGameState()], [[], GameState.LOGIN_SCREEN]);
});

test("what is hidden on a boat goes with it, and comes back with LOADING", () => {
    const grid = Array.from({ length: 13 }, () => new Array(13).fill(-1));
    grid[6][6] = packTemplateChunk(0, 400, 50, 0);
    const sail = () => {
        client.worldViewManager.createWorldView(3, 104, 104, {
            baseX: 6400 - 48, baseY: 800 - 48, regionX: 800, regionY: 100, sizeXEntity: 8, sizeZEntity: 8, templateChunks: [grid, grid, grid, grid],
        });
        load(203, 203, [[STUMP, NORMAL, 6402, 803]], { baseX: 6400 - 48, baseY: 800 - 48, span: 104 });
    };
    const deck = () => api.getWorldView(3)!.getScene(), stumps = () => deck().getTiles()[0][2][3].getGameObjects();
    sail();
    load(50, 50, [[TREE, NORMAL, 3210, 3210]]);
    listen();
    deck().removeGameObject(stumps()[0]!);
    api.getScene().removeGameObject(treeAt(3210, 3210));
    assert.equal(next().hidden.length, 2);
    bus.post(new GameStateChanged(GameState.LOADING));
    assert.deepEqual([next().hidden, stumps()], [[`6402,803,0,${STUMP},10`], []], "a login has no boats yet, so theirs is not its business");
    api.getScene().removeGameObject(treeAt(3210, 3210));
    next();
    api.setGameState(GameState.LOADING);
    assert.deepEqual(next().told.sort(), [GameState.LOADING, `+${TREE}`, `+${STUMP}`, GameState.LOGGED_IN].sort());
    assert.deepEqual([hidden(), stumps().length], [[], 1]);

    deck().removeGameObject(stumps()[0]!);
    api.getScene().removeGameObject(treeAt(3210, 3210));
    next();
    maps.removeMap(203, 203);
    client.worldViewManager.removeWorldView(3);
    assert.deepEqual(next().hidden, [`3210,3210,0,${TREE},10`], "only the boat's");
    sail();
    assert.deepEqual([next().told, stumps().length], [[`+${STUMP}`], 1], "another boat at the same place");
});

test("drawObject decides when an object comes and every game tick after", () => {
    const asked: TileObject[] = [];
    let hides: number | undefined = TREE;
    const callback = { drawObject: (scene: unknown, object: TileObject) => (assert.ok(scene === api.getScene()), asked.push(object), object.getId() !== hides) };
    callbacks.register(callback);
    load(50, 50, [[TREE, NORMAL, 3210, 3210], [STUMP, NORMAL, 3215, 3215]]);
    const tree = treeAt(3210, 3210), stump = treeAt(3215, 3215);
    assert.deepEqual(asked.splice(0), [tree, stump], "before the first tick, with no one listening to the events");
    assert.deepEqual(next(), { told: [], built: [`${TREE} 3210,3210`], hidden: [`3210,3210,0,${TREE},10`] });
    assert.ok(treeAt(3210, 3210) === tree, "it is still on its tile");

    hides = STUMP;
    assert.deepEqual(next().built, []);
    bus.post(new GameTick());
    assert.deepEqual(asked.splice(0), [tree, stump]);
    assert.deepEqual(next(), { told: [], built: [`${TREE} 3210,3210`, `${STUMP} 3215,3215`], hidden: [`3215,3215,0,${STUMP},10`] });

    // Taken out too, it stays hidden when the callback would have it drawn.
    api.getScene().removeGameObject(stump);
    hides = undefined;
    bus.post(new GameTick());
    assert.deepEqual([next().hidden.length, asked.splice(0)], [1, [tree]]);
    hides = TREE;
    bus.post(new GameTick());
    assert.equal(next().hidden.length, 2);
    hides = STUMP;
    callbacks.unregister(callback);
    bus.post(new GameTick());
    assert.deepEqual(next().hidden, [`3215,3215,0,${STUMP},10`], "drawn again without it");
    callbacks.register(callback);
    hides = TREE;
    bus.post(new GameTick());
    api.getScene().removeGameObject(tree);
    callbacks.unregister(callback);
    const present = mock.method(scenesOf(client), "present");
    bus.post(new GameTick());
    assert.equal(present.mock.callCount(), 0, "what was taken out too is not waited for");
});

test("the renderer asks addEntity about players and NPCs", () => {
    const { hideActor } = source.hides, asked: unknown[] = [];
    client.npcEcs = {};
    client.playerEcs = {};
    const actors = { npc: {}, player: {} };
    const at = mock.method(actorsOf(client), "at", (kind: "npc" | "player", slot: number) => (assert.equal(slot, 7), actors[kind]));
    callbacks.register({ drawObject: () => false });
    assert.equal(hideActor!("npc", 7, false), false);
    assert.equal(at.mock.callCount(), 0, "no actor is made for nobody");
    callbacks.register({ addEntity: (actor, ui) => (asked.push([actor, ui]), ui) });
    assert.deepEqual([hideActor!("npc", 7, false), hideActor!("npc", 7, true), hideActor!("player", 7, false)], [true, false, true]);
    assert.deepEqual(asked, [[actors.npc, false], [actors.npc, true], [actors.player, false]]);
});

test("one callback that hides is enough, and one that fails hides nothing", () => {
    const errors = mock.method(console, "error", () => {});
    const hides = { addEntity: () => false };
    callbacks.register({ addEntity: () => { throw new Error("broken"); } });
    callbacks.register({ addEntity: () => undefined as never, drawObject: () => { throw new Error("broken"); } });
    assert.deepEqual([callbacks.addEntity({} as never, false), callbacks.drawObject({} as never, {} as never)], [true, true]);
    callbacks.register(hides);
    assert.equal(callbacks.addEntity({} as never, false), false);
    callbacks.unregister(hides);
    callbacks.unregister(hides);
    assert.deepEqual([callbacks.addEntity({} as never, false), callbacks.has("drawObject")], [true, true]);
    assert.ok(errors.mock.callCount() > 0);
    errors.mock.restore();
});
