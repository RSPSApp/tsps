import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { NPC } from "@runelite/api/Client";
import { GameState } from "@runelite/api/GameState";
import type { TileItem } from "@runelite/api/TileItem";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { GameStateChanged } from "@runelite/api/events";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import { GameEventManager } from "@runelite/client/util/GameEventManager";
import { ClientState } from "../game/ClientState";
import { GameState as EngineGameState } from "../game/login/GameState";
import { GroundItemStore } from "../game/data/ground/GroundItemStore";
import { createNpcEcs } from "../game/ecs/createNpcEcs";
import { PlayerEcs } from "../game/ecs/PlayerEcs";
import { MapManager } from "../game/MapManager";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { setClientCycleProvider } from "../network/ServerConnection";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { Inventory } from "../rs/inventory/Inventory";
import { GfxManager } from "../render/gfx/GfxManager";
import { Projectile as EngineProjectile } from "../render/projectiles/Projectile";
import { ProjectileManager } from "../render/projectiles/ProjectileManager";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { bindEffectEvents } from "../runelite/impl/EffectEventSource";
import { SceneEventSource } from "../runelite/impl/SceneEventSource";
import { scenesOf } from "../runelite/impl/Scenes";

// The ground item, projectile, tile graphic and boat events, from the client's own stores of them.

const COINS = 995, WHIP = 4151, BONES = 526;
const SPLASH = 85, ARROW = 15, FIREBALL = 130;
const EVENTS = [
    "ItemSpawned", "ItemDespawned", "ItemQuantityChanged", "ProjectileMoved", "GraphicsObjectCreated",
    "WorldViewLoaded", "WorldViewUnloaded", "WorldEntitySpawned", "WorldEntityDespawned",
] as const;
type EventName = (typeof EVENTS)[number];

let client: any, api: ClientImpl, bus: EventBus, source: SceneEventSource;
let items: GroundItemStore, projectiles: ProjectileManager, gfx: GfxManager, boats: WorldViewManager;
let cycle = 1000, nextStack = 1;
setClientCycleProvider(() => cycle);

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0, scenePositionReady: true, inInstance: false, instanceTemplateChunks: null });
    EngineProjectile.destinationListeners.clear();
    GfxManager.tileGraphicListeners.clear();
    items = new GroundItemStore();
    items.setMetadataResolver((id) => ({ name: `${id}`, gePrice: id, haPrice: 0, tradeable: true, stackable: id === COINS }));
    boats = new WorldViewManager();
    const renderer: any = { mapManager: new MapManager<any>(4, () => {}) };
    client = {
        renderer, groundItems: items, worldViewManager: boats, npcEcs: createNpcEcs(() => undefined, () => {}), playerEcs: new PlayerEcs(),
        worldEntityTypeLoader: { load: () => ({ baseXOffset: 0, baseYOffset: 64, boundsX: -8, boundsY: 4, boundsWidth: 300, boundsHeight: 700 }) },
        sceneGeometry: { tileHeight: () => -1 },
    };
    renderer.osrsClient = client;
    renderer.gfxManager = gfx = new GfxManager(renderer);
    projectiles = new ProjectileManager(renderer);
    renderer.getProjectileManager = () => projectiles;
    bus = new EventBus();
    api = new ClientImpl(client);
    source = new SceneEventSource(client, bus);
    bindEffectEvents(client, bus);
    source.tick();
});

/** A plugin that notes what `describe` makes of each event. It throws what a handler threw, which the event bus only logs. */
function watch(describe: Partial<Record<EventName, (event: any) => unknown>>) {
    const seen: unknown[] = [], errors: unknown[] = [];
    class TestPlugin extends Plugin {
        static subscribe = Object.fromEntries(Object.keys(describe).map((name) => [`on${name}`, {}]));
    }
    const plugin: any = new TestPlugin();
    for (const [name, note] of Object.entries(describe)) {
        plugin[`on${name}`] = (event: any) => {
            try {
                seen.push(note(event));
            } catch (error) {
                errors.push(error);
            }
        };
    }
    bus.register(plugin);
    return () => {
        if (errors.length > 0) throw errors[0];
        return seen.splice(0);
    };
}

const where = (point: WorldPoint) => [point.getX(), point.getY(), point.getPlane()];
const local = (point: LocalPoint | null) => point && [point.getX(), point.getY(), point.getWorldView()];
const tileAt = (x: number, y: number, plane = 0) => api.getScene().getTiles()[plane][x - ClientState.baseX][y - ClientState.baseY];
const stack = (itemId: number, x: number, y: number, more: object = {}) => ({ id: nextStack++, itemId, quantity: 1, tile: { x, y, level: 0 }, ...more });
const send = (upserts: object[], removes: number[] = []) => items.update({ kind: "delta", serial: 0, upserts, removes } as any);
const snapshot = (stacks: object[]) => items.update({ kind: "snapshot", serial: 0, stacks } as any);
const watchItems = () => watch({
    ItemSpawned: (e) => ["+", e.getItem().getId(), ...where(e.getTile().getWorldLocation())],
    ItemDespawned: (e) => ["-", e.getItem().getId(), ...where(e.getTile().getWorldLocation())],
    ItemQuantityChanged: (e) => ["#", e.getItem().getId(), e.getOldQuantity(), e.getNewQuantity(), e.getItem().getQuantity()],
});

/** Boat `id`, 8 tiles wide and 16 long, its deck at 6400, 800. */
const loadBoat = (id = 3, entity?: any) => boats.createWorldView(id, 104, 104, {
    baseX: 6352, baseY: 752, regionX: 800, regionY: 100, sizeXEntity: 8, sizeZEntity: 16, configId: 7,
}, entity);

test("a stack is one item from its spawn to its despawn", () => {
    const events: Array<{ what: string; item: TileItem }> = [];
    const note = (what: string) => (e: any) => void events.push({ what, item: e.getItem() });
    const check = watch({ ItemSpawned: note("+"), ItemDespawned: note("-"), ItemQuantityChanged: note("#") });
    const coins = stack(COINS, 3210, 3211, { quantity: 5, ownership: 1, isPrivate: true, privateUntilTick: 40, expiresTick: 90 });
    send([coins]);
    const [item] = tileAt(3210, 3211).getGroundItems()!;
    assert.deepEqual([item.getId(), item.getQuantity(), item.getOwnership(), item.isPrivate(), item.getVisibleTime(), item.getDespawnTime()],
        [COINS, 5, 1, true, 40, 90]);
    // Now everybody's, and for longer.
    send([{ ...coins, isPrivate: false, privateUntilTick: 0, expiresTick: 200 }]);
    assert.deepEqual([item.isPrivate(), item.getVisibleTime(), item.getDespawnTime()], [false, 0, 200]);
    send([{ ...coins, quantity: 9, expiresTick: 300 }]);
    assert.equal(item.getQuantity(), 9);
    send([], [coins.id]);
    check();
    assert.deepEqual(events.map(({ what }) => what), ["+", "#", "-"]);
    for (const event of events) assert.ok(event.item === item);
    assert.deepEqual([item.getQuantity(), item.getDespawnTime(), tileAt(3210, 3211).getGroundItems(), tileAt(3210, 3211).getItemLayer()], [9, 300, null, null]);
    // The server may use the number again.
    send([{ ...coins, itemId: WHIP }]);
    assert.deepEqual([item.getId(), item.getDespawnTime(), tileAt(3210, 3211).getGroundItems()![0].getId()], [COINS, 300, WHIP]);
});

test("the old quantity is still there when it changes", () => {
    const take = watchItems(), coins = stack(COINS, 3210, 3211, { quantity: 5 });
    send([coins]);
    send([{ ...coins, quantity: 9 }]);
    assert.deepEqual(take(), [["+", COINS, 3210, 3211, 0], ["#", COINS, 5, 9, 5]]);
});

test("a tile's items, the most valuable first", () => {
    send([stack(BONES, 3210, 3211), stack(WHIP, 3210, 3211), stack(COINS, 3210, 3211), stack(BONES, 3210, 3212)]);
    assert.deepEqual(tileAt(3210, 3211).getGroundItems()!.map((item) => item.getId()), [WHIP, BONES, COINS]);
    client.renderer.mapManager.addMap(50, 50, {
        mapX: 50, mapY: 50, delete() {}, getTileRenderFlag: () => 0,
        getObjSurfaceHeight: (plane: number, x: number, y: number) => plane === 0 && x === 10 && y === 11 ? 96 : 0,
    });
    assert.deepEqual([tileAt(3210, 3211), tileAt(3210, 3212)].map((tile) => tile.getItemLayer()!.getHeight()), [96, 0], "on a table, and on the ground");
});

test("items beyond the scene wait for it to move there", () => {
    const take = watchItems();
    const west = stack(BONES, 3201, 3210), both = stack(WHIP, 3250, 3210), east = stack(COINS, 3305, 3210);
    send([west, both, east]);
    assert.deepEqual(take(), [["+", BONES, 3201, 3210, 0], ["+", WHIP, 3250, 3210, 0]]);
    const kept = tileAt(3250, 3210).getGroundItems()![0];

    // The server sends them all again on a region load: before the client's tick here, after it below.
    ClientState.baseX = 3208;
    snapshot([both, east]);
    send([stack(BONES, 3202, 3210)]);
    assert.deepEqual(take(), []);
    source.tick();
    assert.deepEqual(take(), [["-", BONES, 3201, 3210, 0], ["+", COINS, 3305, 3210, 0]]);
    snapshot([both, { ...east, quantity: 3 }, west]);
    assert.deepEqual(take(), [["#", COINS, 1, 3, 1]]);
    assert.ok(tileAt(3250, 3210).getGroundItems()![0] === kept, "what stays is the same item");
    snapshot([{ ...both, tile: { x: 3251, y: 3210, level: 0 } }]);
    assert.deepEqual(take(), [["-", WHIP, 3250, 3210, 0], ["-", COINS, 3305, 3210, 0], ["+", WHIP, 3251, 3210, 0]]);
    ClientState.baseX = 3256;
    source.tick();
    assert.deepEqual(take(), [["-", WHIP, 3251, 3210, 0]]);
});

test("a login posts every item after LOADING, and a logout none", () => {
    const take = watchItems(), bones = stack(BONES, 3210, 3210);
    send([bones]);
    const before = tileAt(3210, 3210).getGroundItems()![0];
    take();
    bus.post(new GameStateChanged(GameState.LOADING));
    source.tick();
    assert.deepEqual(take(), [["+", BONES, 3210, 3210, 0]]);
    assert.ok(tileAt(3210, 3210).getGroundItems()![0] !== before);
    source.leave();
    items.clear();
    ClientState.scenePositionReady = false;
    source.tick();
    send([bones, stack(WHIP, 6402, 803)]);
    loadBoat();
    source.tick();
    assert.deepEqual(take(), [], "not on a boat either");
    ClientState.scenePositionReady = true;
    source.tick();
    assert.deepEqual(take(), [["+", BONES, 3210, 3210, 0], ["+", WHIP, 6402, 803, 0]]);
});

test("an item on a deck is the boat's", () => {
    send([stack(WHIP, 3210, 3210)]);
    const take = watchItems(), bones = stack(BONES, 6402, 803);
    send([bones]);
    assert.deepEqual(take(), []);
    loadBoat();
    assert.deepEqual(take(), [["+", BONES, 6402, 803, 0]]);
    const deck = api.getWorldView(3)!.getScene().getTiles()[0];
    assert.equal(deck[2][3].getGroundItems()![0].getId(), BONES);
    boats.removeWorldView(3);
    assert.deepEqual(take(), [], "a boat takes them along without a word");
    assert.equal(tileAt(3210, 3210).getGroundItems()!.length, 1);
    loadBoat();
    assert.deepEqual(take(), [["+", BONES, 6402, 803, 0]]);
});

/** An NPC in the store as the server's sync puts it there. */
function addNpc(serverId: number, tileX: number, tileY: number): NPC {
    const store = client.npcEcs;
    const slot = store.createNpc(tileX >> 6, tileY >> 6, 1, 1, (tileX & 63) * 128 + 64, (tileY & 63) * 128 + 64, 0, 0, 0, 0, 0);
    store.setServerMapping(slot, serverId);
    return api.getNpcByIndex(serverId)!;
}

const arrow = (more: object = {}) => ({
    projectileId: ARROW, source: { tileX: 3210, tileY: 3211, plane: 0 }, target: { tileX: 3215, tileY: 3211, plane: 0 },
    sourceHeight: 160, endHeight: 124, slope: 15, startPos: 64, startCycleOffset: 10, endCycleOffset: 40, ...more,
});
/** Draws a frame each cycle. */
const fly = (cycles: number) => {
    for (let i = 0; i < cycles; i++) {
        cycle++;
        projectiles.update();
    }
};

test("a projectile moves each cycle, from its start to its end", () => {
    projectiles.update();
    const start = cycle;
    const take = watch({ ProjectileMoved: (e) => [cycle - start, local(e.getPosition()), e.getZ(), e.getProjectile() === shot] });
    projectiles.launch(arrow());
    const [shot] = api.getProjectiles();
    assert.deepEqual([shot.getId(), shot.getStartCycle() - api.getGameCycle(), shot.getEndCycle() - start, shot.getRemainingCycles()], [ARROW, 10, 40, 40]);
    assert.deepEqual([shot.getSlope(), shot.getStartPos(), shot.getStartHeight(), shot.getHeight(), shot.getEndHeight()], [15, 64, 160, 160, 124]);
    assert.deepEqual([where(shot.getSourcePoint()), where(shot.getTargetPoint()), shot.getSourceLevel(), shot.getFloor(), shot.getTargetLevel()],
        [[3210, 3211, 0], [3215, 3211, 0], 0, 0, 0]);
    assert.deepEqual([shot.getX1(), shot.getY1(), local(shot.getTarget())], [10 * 128 + 64, 11 * 128 + 64, [15 * 128 + 64, 11 * 128 + 64, 0]]);
    assert.deepEqual([shot.getSourceActor(), shot.getTargetActor(), shot.getInteracting()], [null, null, null]);
    fly(9);
    assert.deepEqual(take(), [], "it has not left");
    fly(1);
    assert.deepEqual(take(), [[10, [15 * 128 + 64, 11 * 128 + 64, 0], 124, true]]);
    fly(15);
    assert.equal(take().length, 15);
    assert.ok(shot.getX() > 11 * 128 && shot.getX() < 15 * 128 && shot.getY() === 11 * 128 + 64, `${shot.getX()}, ${shot.getY()}`);
    fly(20);
    assert.equal(take().length, 16);
    assert.equal([...api.getProjectiles()].length, 0);
});

test("a projectile between actors, and one that lands out of the scene", () => {
    const goblin = addNpc(7, 3210, 3211), target = addNpc(8, 3215, 3211);
    projectiles.launch(arrow({ source: { ...arrow().source, actor: { kind: "npc", serverId: 7 } }, target: { ...arrow().target, actor: { kind: "npc", serverId: 8 } } }) as any);
    projectiles.launch(arrow({ target: { tileX: 3199, tileY: 3211, plane: 0 } }));
    const [aimed, away] = api.getProjectiles();
    assert.ok(aimed.getSourceActor() === goblin && aimed.getTargetActor() === target && aimed.getInteracting() === target);
    assert.equal(away.getTarget(), null);
    client.clientPlugins = { changeProjectile: (_: unknown, shot: object) => ({ ...shot, sourceHeight: 500 }) };
    projectiles.launch(arrow());
    assert.equal([...api.getProjectiles()][2].getStartHeight(), 160, "as the server sent it, wherever it is drawn");
    ClientState.baseX = 3208;
    assert.equal(aimed.getX1(), 2 * 128 + 64, "from the scene as it is now");
});

test("a plugin swaps a projectile for its own", () => {
    projectiles.update();
    const goblin = addNpc(8, 3215, 3211);
    const take = watch({ ProjectileMoved: (e) => {
        const shot = e.getProjectile();
        if (shot.getId() !== ARROW) return shot.getId();
        const mine = api.createProjectile(FIREBALL, shot.getSourcePoint(), shot.getStartHeight(), shot.getSourceActor(), shot.getTargetPoint(),
            shot.getEndHeight(), shot.getTargetActor(), shot.getStartCycle(), shot.getEndCycle(), shot.getSlope(), shot.getStartPos());
        api.getProjectiles().addLast(mine);
        shot.setEndCycle(0);
        return ARROW;
    } });
    projectiles.launch(arrow({ target: { ...arrow().target, actor: { kind: "npc", serverId: 8 } } }) as any);
    const end = cycle + 40;
    fly(12);
    const seen = take();
    assert.equal(seen.filter((id) => id === ARROW).length, 1);
    assert.ok(seen.length > 1);
    const [mine, ...more] = api.getProjectiles();
    assert.deepEqual([mine.getId(), mine.getEndCycle(), more.length, mine.getStartHeight(), mine.getEndHeight(), mine.getSlope(), mine.getStartPos()],
        [FIREBALL, end, 0, 160, 124, 15, 64]);
    assert.ok(mine.getTargetActor() === goblin);
    api.getProjectiles().clear();
    assert.equal([...api.getProjectiles()].length, 0);
});

test("a plugin that knows its own projectiles swaps each other one once", () => {
    projectiles.update();
    const own = new Set<unknown>();
    const swap = new Map([[ARROW, FIREBALL], [FIREBALL, ARROW]]);
    let made = 0;
    const take = watch({ ProjectileMoved: (e) => {
        const shot = e.getProjectile();
        if (own.has(shot)) return `own ${shot.getId()}`;
        // The set has it only after the call, so an event from inside the call would be swapped again.
        if (++made > 5) return "again";
        own.add(api.createProjectile(swap.get(shot.getId())!, shot.getSourcePoint(), shot.getStartHeight(), null, shot.getTargetPoint(),
            shot.getEndHeight(), null, shot.getStartCycle(), shot.getEndCycle(), shot.getSlope(), shot.getStartPos()));
        shot.setEndCycle(0);
        return shot.getId();
    } });
    projectiles.launch(arrow() as any);
    fly(12);
    const seen = take();
    assert.deepEqual([made, seen[0], new Set(seen.slice(1))], [1, ARROW, new Set([`own ${FIREBALL}`])]);
    assert.deepEqual([...api.getProjectiles()].map((shot) => shot.getId()), [FIREBALL]);
});

test("createProjectile's older form takes local points", () => {
    const goblin = addNpc(8, 3215, 3211);
    const shot = api.createProjectile(ARROW, 1, 10 * 128 + 64, 11 * 128 + 64, -300, cycle + 5, cycle + 25, 20, 50, 60, goblin, 15 * 128 + 64, 11 * 128 + 64);
    assert.deepEqual([where(shot.getSourcePoint()), where(shot.getTargetPoint()), shot.getStartHeight(), shot.getEndHeight(), shot.getSlope()],
        [[3210, 3211, 1], [3215, 3211, 1], 50, 60, 20]);
    assert.deepEqual([shot.getStartCycle(), shot.getEndCycle(), shot.getSourceActor(), shot.getTargetActor() === goblin], [cycle + 5, cycle + 25, null, true]);
});

test("a graphic on a tile, from its packet to its end", () => {
    const take = watch({ GraphicsObjectCreated: (e) => {
        const graphic = e.getGraphicsObject();
        assert.ok([...api.getGraphicsObjects()].includes(graphic), "the same one");
        return [graphic.getId(), local(graphic.getLocation()), graphic.getLevel(), graphic.getStartCycle() - cycle, graphic.getZ(), graphic.finished()];
    } });
    gfx.spawnAtTile(SPLASH, { x: 3210, y: 3211, level: 1 }, { startCycle: cycle + 20, heightTiles: 0.5 });
    gfx.spawnAttachedToPlayer(SPLASH, 5, "ground");
    assert.deepEqual(take(), [[SPLASH, [10 * 128 + 64, 11 * 128 + 64, 0], 1, 20, -192, false]], "not one on a player");
    const [graphic] = api.getGraphicsObjects();
    assert.equal(graphic.getAnimationFrame(), 0);
    graphic.setFinished(true);
    assert.deepEqual([graphic.finished(), [...api.getGraphicsObjects()].length], [true, 0]);
    assert.throws(() => graphic.setFinished(false));

    loadBoat();
    gfx.spawnAtTile(SPLASH, { x: 6402, y: 803 });
    const deck = api.getWorldView(3)!, [aboard] = deck.getGraphicsObjects();
    assert.ok(aboard.getWorldView() === deck);
    assert.deepEqual([local(aboard.getLocation()), [...api.getGraphicsObjects()].length], [[2 * 128 + 64, 3 * 128 + 64, 3], 0]);
});

test("a graphic is the boat's that comes under it, and only this client's renderer counts", () => {
    const take = watch({ GraphicsObjectCreated: (e) => e.getGraphicsObject(), ProjectileMoved: () => "moved" });
    gfx.spawnAtTile(SPLASH, { x: 6402, y: 803 });
    const [graphic] = take() as any[];
    assert.equal(graphic.getWorldView().getId(), 0);
    loadBoat();
    assert.deepEqual([local(graphic.getLocation()), [...api.getWorldView(3)!.getGraphicsObjects()].length], [[2 * 128 + 64, 3 * 128 + 64, 3], 1]);

    // The WebGPU renderer keeps the manager elsewhere.
    client.renderer.gfxManager = undefined;
    client.renderer.getActorGfxManager = () => gfx;
    gfx.spawnAtTile(SPLASH, { x: 3210, y: 3211 });
    assert.deepEqual([take().length, [...api.getGraphicsObjects()].length], [1, 1]);

    const other: any = { ...client.renderer, osrsClient: client };
    new GfxManager(other).spawnAtTile(SPLASH, { x: 3210, y: 3211 });
    const shots = new ProjectileManager(other);
    shots.update();
    shots.launch(arrow({ startCycleOffset: 0 }) as any);
    assert.deepEqual(take(), []);
});

test("nobody listening costs no tiles", () => {
    let asked = 0;
    const scenes = scenesOf(client), tile = scenes.tile;
    scenes.tile = (...args) => (asked++, tile.apply(scenes, args));
    send([stack(BONES, 3210, 3210)]);
    assert.equal(asked, 0);
    const take = watch({ ItemSpawned: () => "spawned" });
    send([stack(COINS, 3210, 3210)]);
    assert.deepEqual([asked, take()], [1, ["spawned"]]);
});

test("a graphic that only waits for the next of its chain has ended", () => {
    const id = gfx.spawnAtTile(SPLASH, { x: 3210, y: 3211 });
    const [graphic] = api.getGraphicsObjects();
    [...gfx.activeInstances()].find((one) => one.id === id)!.graceUntilMs = Infinity;
    assert.deepEqual([graphic.finished(), [...api.getGraphicsObjects()].length], [true, 0]);
});

const watchBoats = () => watch({
    WorldViewLoaded: (e) => ["loaded", e.getWorldView().getId()],
    WorldViewUnloaded: (e) => ["unloaded", e.getWorldView().getId()],
    WorldEntitySpawned: (e) => ["spawned", e.getWorldEntity().getWorldView().getId()],
    WorldEntityDespawned: (e) => ["despawned", e.getWorldEntity().getWorldView().getId()],
});

test("the main scene and a boat's come and go", () => {
    const take = watchBoats();
    ClientState.scenePositionReady = false;
    source.tick();
    source.tick();
    ClientState.scenePositionReady = true;
    source.tick();
    assert.deepEqual(take(), [["unloaded", 0], ["loaded", 0]]);
    ClientState.baseX = 3208;
    source.tick();
    assert.deepEqual(take(), [], "a region load moves the scene");

    boats.createPrimaryWorldView(104, 104);
    loadBoat();
    source.tick();
    assert.deepEqual([take(), [...api.getTopLevelWorldView().worldEntities()].length], [[["loaded", 3]], 0], "the server has not placed it");
    boats.getWorldEntity(3)!.setPosition({ x: 0, y: 0, z: 0, orientation: 0 });
    source.tick();
    source.tick();
    assert.deepEqual(take(), [["spawned", 3]]);
    loadBoat(3, boats.getWorldEntity(3));
    source.tick();
    assert.deepEqual(take(), [["loaded", 3]], "rebuilt, it is the same boat");
    boats.removeWorldView(3);
    assert.deepEqual(take(), [["unloaded", 3], ["despawned", 3]]);
    loadBoat(4);
    const lost = boats.getWorldEntity(4)!;
    boats.removeWorldView(4);
    lost.setPosition({ x: 0, y: 0, z: 0, orientation: 0 });
    source.tick();
    assert.deepEqual(take(), [["loaded", 4], ["unloaded", 4]], "one that was never placed");
});

test("GameEventManager tells a late subscriber of the items, people, boats and containers", () => {
    const BANK = 95, { npcEcs, playerEcs } = client;
    Object.assign(client, { gameState: EngineGameState.LOGGED_IN, inventory: new Inventory(28), equipment: new Inventory(14), bankInventory: new Inventory(800), serverSentInventoryIds: new Set([BANK]) });
    boats.createPrimaryWorldView(104, 104);
    loadBoat();
    boats.getWorldEntity(3)!.setPosition({ x: 0, y: 0, z: 0, orientation: 0 });
    source.tick();
    send([stack(COINS, 3210, 3210), stack(WHIP, 3210, 3210), stack(BONES, 6402, 803)]);
    const guard = addNpc(7, 3205, 3206), sailor = addNpc(8, 6403, 805);
    npcEcs.setWorldViewId(npcEcs.getEcsIdForServer(8), 3);
    playerEcs.setAppearance(playerEcs.allocatePlayer(9), new PlayerAppearance(0, [0, 0, 0, 0, 0], []));
    const seen: unknown[] = [];
    class Late {
        static subscribe = { onWorldEntitySpawned: {}, onPlayerSpawned: {}, onItemSpawned: {} };
        onItemContainerChanged(event: any) { seen.push(["container", event.getContainerId(), event.getItemContainer().size()]); }
        onNpcSpawned(event: any) { seen.push(["npc", event.getNpc() === guard ? "guard" : event.getNpc() === sailor && "sailor"]); }
        onPlayerSpawned(event: any) { seen.push(["player", event.getPlayer().getId()]); }
        onItemSpawned(event: any) { seen.push(["item", event.getItem().getId(), ...where(event.getTile().getWorldLocation())]); }
        onWorldEntitySpawned(event: any) { seen.push(["boat", event.getWorldEntity().getWorldView().getId()]); }
    }
    const late: any = new Late(), take = watchItems();
    new GameEventManager(client, new ClientThread()).simulateGameEvents(late);
    assert.deepEqual(seen, [
        ["container", 93, 28], ["container", 94, 14], ["container", BANK, 800], ["npc", "guard"], ["player", 9], ["item", COINS, 3210, 3210, 0], ["item", WHIP, 3210, 3210, 0],
        ["boat", 3], ["npc", "sailor"], ["item", BONES, 6402, 803, 0],
    ]);
    assert.deepEqual(take(), [], "nobody else hears of it");
});

test("the client hands the events over", async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag", ".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) {
        require.extensions[extension] = (module: any) => { module.exports = ""; };
    }
    const { RuneLite } = await import("../runelite/client/RuneLite");
    EngineProjectile.destinationListeners.clear();
    GfxManager.tileGraphicListeners.clear();
    Object.assign(client, { stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} } });
    const runeLite = RuneLite.start(client, false);
    bus = runeLite.eventBus;
    const take = watchItems(), graphics = watch({ GraphicsObjectCreated: (e) => e.getGraphicsObject().getId() });
    gfx.spawnAtTile(SPLASH, { x: 3210, y: 3211 });
    assert.deepEqual(graphics(), [SPLASH]);
    send([stack(BONES, 3210, 3210)]);
    runeLite.leaveScene();
    items.clear();
    assert.deepEqual(take(), [["+", BONES, 3210, 3210, 0]]);
});

test("where a boat lies, and what on its deck", () => {
    loadBoat();
    const engine = boats.getWorldEntity(3)!, main = api.getTopLevelWorldView();
    engine.setPosition({ x: 3210 * 128, y: 0, z: 3220 * 128, orientation: 512 });
    engine.drawMode = 2;
    const [boat] = main.worldEntities();
    assert.ok(main.worldEntities().byIndex(3) === boat && main.worldEntities().byIndex(4) === null);
    assert.deepEqual([...main.worldViews()].map((view) => view.getId()), [3]);
    assert.equal([...api.getWorldView(3)!.worldEntities()].length, 0);
    assert.deepEqual([local(boat.getLocalLocation()), boat.getOrientation(), boat.getOwnerType(), boat.isHiddenForOverlap()], [[1280, 2560, 0], 512, 2, false]);
    // Turned a quarter about its centre: 4 tiles in, 8 tiles and the type's half tile up.
    const deck = (x: number, y: number) => local(boat.transformToMainWorld(new LocalPoint(x, y, 3)));
    assert.deepEqual(deck(512, 1088), [1280, 2560, 0]);
    assert.deepEqual(deck(512 + 128, 1088), [1280, 2560 - 128, 0]);
    assert.deepEqual(deck(512, 1088 + 128), [1280 + 128, 2560, 0]);
    const config = boat.getConfig();
    assert.deepEqual([config.getId(), config.getBoundsX(), config.getBoundsY(), config.getBoundsWidth(), config.getBoundsHeight()], [7, -8, 4, 300, 700]);

    engine.queuePosition({ x: 3212 * 128, y: 0, z: 3220 * 128, orientation: 600 }, cycle);
    assert.deepEqual([local(boat.getLocalLocation()), local(boat.getTargetLocation()), boat.getTargetOrientation()], [[1280, 2560, 0], [1536, 2560, 0], 600]);
    engine.flattened = true;
    assert.ok(boat.isHiddenForOverlap());
});
