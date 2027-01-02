import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { ChatMessage, GameTick, ItemSpawned, NpcLootReceived, PlayerLootReceived, ScriptPreFired, ServerNpcLoot } from "@runelite/api/events";
import * as AnimationID from "@runelite/api/gameval/AnimationID";
import * as ItemID from "@runelite/api/gameval/ItemID";
import * as NpcID from "@runelite/api/gameval/NpcID";
import { ChatCommandManager } from "@runelite/client/chat/ChatCommandManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { LootManager } from "@runelite/client/game/LootManager";
import { NpcUtil } from "@runelite/client/game/NpcUtil";
import { ClientState } from "../game/ClientState";
import { GroundItemStore } from "../game/data/ground/GroundItemStore";
import { createNpcEcs } from "../game/ecs/createNpcEcs";
import { PlayerEcs } from "../game/ecs/PlayerEcs";
import { MapManager } from "../game/MapManager";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { Cs2Vm } from "../rs/cs2/Cs2Vm";
import { ActorEventSource } from "../runelite/impl/ActorEventSource";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { SceneEventSource } from "../runelite/impl/SceneEventSource";
import { bindScriptEvents } from "../runelite/impl/ScriptEventSource";

// Which ground items came from which kill, from the client's own NPCs, players and ground items.

const GOBLIN = 3029, BONES = 526, COINS = 995;
const ME = 1, OTHER = 2;
/** NPC sizes by id; 1 when it isn't here. */
const SIZES: Record<number, number> = {
    [NpcID.VORKATH]: 7, [NpcID.VENENATIS]: 4, [NpcID.NEX]: 3, [NpcID.VARDORVIS]: 2, [NpcID.NIGHTMARE_DYING]: 5, [NpcID.DUKE_SUCELLUS_DEAD]: 7,
};

let client: any, api: ClientImpl, bus: EventBus, items: GroundItemStore, loot: LootManager, actors: ActorEventSource, scene: SceneEventSource;
let nextStack = 1, nextNpc = 1, log: unknown[];
/** The players at no hitpoints. */
const dead = new Set<number>();

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0, scenePositionReady: true, inInstance: false, instanceTemplateChunks: null });
    dead.clear();
    items = new GroundItemStore();
    items.setMetadataResolver((id) => ({ name: `${id}`, gePrice: id, haPrice: 0, tradeable: true, stackable: id === COINS }));
    client = {
        renderer: { mapManager: new MapManager<any>(4, () => {}) }, groundItems: items, worldViewManager: new WorldViewManager(),
        npcEcs: createNpcEcs(() => undefined, () => {}), playerEcs: new PlayerEcs(), controlledPlayerServerId: ME, varManager: {},
        npcTypeLoader: { load: (id: number) => ({ id, name: id === 9 ? "null" : `<col=ff0>Npc ${id}</col>`, size: SIZES[id] ?? 1, actions: ["Attack"] }) },
        loaderFactory: { getParamTypeLoader: () => ({ load: () => ({ defaultInt: 0 }) }) },
        sceneGeometry: {
            tileHeight: () => -1, npcHeight: () => 150, actorGraphics: () => [],
            actorHealth: (type: string, id: number) => type === "player" && dead.has(id) ? { ratio: 0, scale: 30 } : undefined,
        },
    };
    client.renderer.osrsClient = client;
    bus = new EventBus();
    api = new ClientImpl(client);
    actors = new ActorEventSource(client, bus);
    scene = new SceneEventSource(client, bus);
    scene.tick();
    loot = new LootManager(api, bus, new NpcUtil(bus));
    log = [];
    bus.subscribe(NpcLootReceived, (event) => log.push([event.getNpc().getId(), ...list(event)]));
    bus.subscribe(PlayerLootReceived, (event) => log.push([event.getPlayer().getInteractionKey() & 0x7fff, ...list(event)]));
    player(ME, 3210, 3210);
    gameTick();
});
afterEach(() => mock.restoreAll());

const list = (event: NpcLootReceived | PlayerLootReceived | ServerNpcLoot) => event.getItems().map((item) => [item.getId(), item.getQuantity()]);
const logged = () => log.splice(0);
const gameTick = () => { actors.gameTick(); bus.post(new GameTick()); };
const send = (upserts: object[], removes: number[] = []) => items.update({ kind: "delta", serial: 0, upserts, removes } as any);

function drop(itemId: number, x: number, y: number, quantity = 1, id = nextStack++): number {
    send([{ id, itemId, quantity, tile: { x, y, level: 0 } }]);
    return id;
}
function npc(typeId: number, x = 3220, y = 3220): { slot: number; die(): void } {
    const index = nextNpc++, size = SIZES[typeId] ?? 1;
    // The store has an NPC's middle.
    const slot = client.npcEcs.createNpc(x >> 6, y >> 6, typeId, size, ((x & 63) << 7) + size * 64, ((y & 63) << 7) + size * 64, 0, 0, x & 63, y & 63);
    client.npcEcs.setServerMapping(slot, index);
    return {
        slot,
        die() {
            api.getNpcs().find((other) => other.getIndex() === index)!.setDead(true);
            client.npcEcs.destroyNpc(slot);
        },
    };
}
function player(index: number, x: number, y: number): void {
    client.playerEcs.allocatePlayer(index);
    client.playerEcs.teleport(client.playerEcs.getIndexForServerId(index), x, y, 0);
}

test("an NPC's loot is what came where it stood, in the tick it went", () => {
    drop(COINS, 3220, 3220, 7);
    gameTick();
    const goblin = npc(GOBLIN);
    drop(BONES, 3220, 3220);
    drop(COINS, 3220, 3220, 12);
    drop(BONES, 3221, 3220);
    assert.deepEqual(loot.getItemSpawns(new WorldPoint(3220, 3220, 0)).map((item) => item.getId()), [BONES, COINS]);
    goblin.die();
    assert.deepEqual(logged(), [[GOBLIN, [BONES, 1], [COINS, 12]]]);
    gameTick();
    assert.deepEqual(loot.getItemSpawns(new WorldPoint(3220, 3220, 0)), []);
    npc(GOBLIN).die();
    assert.deepEqual(logged(), [], "nothing new there");
});

test("coins that join your own pile count as what was added", () => {
    const pile = drop(COINS, 3220, 3220, 7);
    gameTick();
    const goblin = npc(GOBLIN);
    drop(COINS, 3220, 3220, 20, pile);
    goblin.die();
    assert.deepEqual(logged(), [[GOBLIN, [COINS, 13]]]);
    drop(COINS, 3225, 3220, 5, pile + 500);
    gameTick();
    const other = npc(GOBLIN, 3225);
    drop(COINS, 3225, 3220, 2, pile + 500);
    other.die();
    assert.deepEqual(logged(), [], "somebody took some");
});

test("two that die on one tile share nothing, and one that walks off has no loot", () => {
    const first = npc(GOBLIN), second = npc(GOBLIN), third = npc(GOBLIN, 3225);
    drop(BONES, 3220, 3220);
    drop(BONES, 3225, 3220);
    first.die();
    second.die();
    client.npcEcs.destroyNpc(third.slot);
    assert.deepEqual(logged(), [[GOBLIN, [BONES, 1]]]);
});

test("a gargoyle that is smashed has hitpoints left", () => {
    const gargoyle = npc(NpcID.SLAYER_GARGOYLE_1);
    drop(BONES, 3220, 3220);
    client.npcEcs.destroyNpc(gargoyle.slot);
    assert.deepEqual(logged(), [[NpcID.SLAYER_GARGOYLE_1, [BONES, 1]]]);
});

test("where the bosses drop it", () => {
    // By boss, a tile with its loot and one without.
    const cases: [number, [number, number], [number, number]][] = [
        [NpcID.SLAYER_KRAKEN_BOSS, [3210, 3210], [3220, 3220]],
        [NpcID.VORKATH, [3219, 3219], [3223, 3223]],
        [NpcID.VARDORVIS, [3218, 3223], [3217, 3220]],
        [NpcID.LEVIATHAN, [3212, 3228], [3211, 3220]],
        [NpcID.SNAKEBOSS_BOSS_MELEE, [3240, 3240], [3220, 3220]],
    ];
    for (const [id, yes, no] of cases) {
        const boss = npc(id);
        drop(ItemID.SNAKEBOSS_SCALE, ...yes);
        drop(BONES, ...no);
        boss.die();
        assert.deepEqual(logged(), [[id, [ItemID.SNAKEBOSS_SCALE, 1]]], `${id}`);
        gameTick();
    }
    const spider = npc(NpcID.VENENATIS);
    drop(COINS, 3210, 3210);
    drop(BONES, 3223, 3223);
    spider.die();
    assert.deepEqual(logged(), [[NpcID.VENENATIS, [BONES, 1], [COINS, 1]]]);
    gameTick();

    for (const [x, y] of [[3210, 3210], [3222, 3222]]) {
        const nex = npc(NpcID.NEX);
        drop(COINS, x, y);
        nex.die();
        assert.deepEqual(logged(), [[NpcID.NEX, [COINS, 1]]], "under the player, or else under it");
        gameTick();
    }
});

test("the Kraken's falls on the shore, where this server has it", () => {
    Object.assign(ClientState, { baseX: 2240, baseY: 9984 });
    scene.tick();
    const boss = npc(NpcID.SLAYER_KRAKEN_BOSS, 2278, 10034);
    drop(COINS, 2280, 10031);
    boss.die();
    assert.deepEqual(logged(), [[NpcID.SLAYER_KRAKEN_BOSS, [COINS, 1]]]);
});

test("Vorkath's falls on one of eight tiles around it", () => {
    for (const lootX of [3219, 3223, 3227]) for (const lootY of [3219, 3223, 3227]) {
        const isMiddle = lootX === 3223 && lootY === 3223;
        gameTick();
        const vorkath = npc(NpcID.VORKATH);
        drop(COINS, lootX, lootY);
        vorkath.die();
        assert.deepEqual(logged(), isMiddle ? [] : [[NpcID.VORKATH, [COINS, 1]]], `${lootX}, ${lootY}`);
    }
});

test("the big kraken's falls where the player stood as its death began, the Hueycoatl's as it begins", () => {
    const kraken = npc(NpcID.SLAYER_KRAKEN);
    client.npcEcs.setSequenceId(kraken.slot, AnimationID.SWAN_QUEEN_DEATH);
    player(ME, 3212, 3212);
    gameTick();
    drop(BONES, 3210, 3210);
    drop(COINS, 3212, 3212);
    assert.deepEqual(logged(), []);
    kraken.die();
    assert.deepEqual(logged(), [[NpcID.SLAYER_KRAKEN, [BONES, 1]]]);

    const huey = npc(NpcID.HUEY_HEAD_DEFEATED);
    drop(COINS, 3227, 3210);
    client.npcEcs.setSequenceId(huey.slot, 4);
    assert.deepEqual(logged(), []);
    client.npcEcs.setSequenceId(huey.slot, AnimationID.HUEY_KNOCKOUT);
    assert.deepEqual(logged(), [[NpcID.HUEY_HEAD_DEFEATED, [COINS, 1]]]);
});

test("the Nightmare's comes ten ticks after she falls, next to her and nearest to the player", () => {
    const fall = () => npc(NpcID.NIGHTMARE_DYING);
    for (const [x, y, lootX, lootY] of [[3210, 3210, 3219, 3219], [3222, 3240, 3222, 3225], [3240, 3221, 3225, 3221]]) {
        fall();
        for (let i = 0; i < 8; i++) gameTick();
        player(ME, x, y);
        gameTick();
        drop(COINS, lootX, lootY);
        assert.deepEqual(logged(), []);
        gameTick();
        assert.deepEqual(logged(), [[NpcID.NIGHTMARE_DYING, [COINS, 1]]], `${x}, ${y}`);
    }
    const gone = fall();
    client.npcEcs.destroyNpc(gone.slot);
    for (let i = 0; i < 9; i++) gameTick();
    drop(COINS, 3240, 3221);
    drop(COINS, 3225, 3221);
    gameTick();
    assert.deepEqual(logged(), [], "she left before it came");
});

test("Duke Sucellus's comes five ticks after, south of his middle", () => {
    npc(NpcID.DUKE_SUCELLUS_DEAD, 3230, 3230);
    for (let i = 0; i < 4; i++) gameTick();
    drop(COINS, 3233, 3229);
    gameTick();
    assert.deepEqual(logged(), [[NpcID.DUKE_SUCELLUS_DEAD, [COINS, 1]]]);
});

test("a wall beast's falls around it, and its empty hole has none", () => {
    for (const [x, y] of [[3230, 3230], [3240, 3240]]) npc(NpcID.SWAMP_WALLBEAST, x, y);
    drop(COINS, 3230, 3229);
    gameTick();
    gameTick();
    assert.deepEqual(logged(), []);
    const beast = npc(NpcID.SWAMP_WALLBEAST_COMBAT, 3230, 3230);
    drop(BONES, 3229, 3231);
    drop(COINS, 3228, 3230);
    beast.die();
    assert.deepEqual(logged(), [[NpcID.SWAMP_WALLBEAST_COMBAT, [BONES, 1]]]);
});

test("two whose loot comes later", () => {
    npc(NpcID.DUKE_SUCELLUS_DEAD, 3230, 3230);
    gameTick();
    npc(NpcID.DUKE_SUCELLUS_DEAD, 3250, 3250);
    for (let i = 0; i < 3; i++) gameTick();
    drop(COINS, 3233, 3229);
    gameTick();
    drop(BONES, 3253, 3249);
    gameTick();
    assert.deepEqual(logged(), [[NpcID.DUKE_SUCELLUS_DEAD, [COINS, 1]], [NpcID.DUKE_SUCELLUS_DEAD, [BONES, 1]]]);
});

test("your item that everybody sees from now on isn't new", () => {
    const put = (id: number, itemId: number, quantity: number, isPrivate: boolean) => ({ id, itemId, quantity, isPrivate, tile: { x: 3220, y: 3220, level: 0 } });
    send([put(900, COINS, 500, true), put(901, BONES, 1, true)]);
    gameTick();
    const goblin = npc(GOBLIN);
    send([], [900]);
    send([put(900, COINS, 500, false)]);
    // The bones are picked up, and the goblin's own fall there.
    send([], [901]);
    send([put(902, BONES, 1, true), put(903, COINS, 500, false)]);
    goblin.die();
    assert.deepEqual(logged(), [[GOBLIN, [BONES, 1], [COINS, 500]]]);

    send([], [900]);
    gameTick();
    const later = npc(GOBLIN);
    send([put(904, COINS, 500, false)]);
    later.die();
    assert.deepEqual(logged(), [[GOBLIN, [COINS, 500]]], "what went a tick ago was another one");
});

test("a plugin's GameTick can still ask for the tick's items", () => {
    const seen: number[] = [], at = new WorldPoint(3220, 3220, 0);
    bus.subscribe(GameTick, () => seen.push(loot.getItemSpawns(at).length));
    drop(BONES, 3220, 3220);
    gameTick();
    gameTick();
    assert.deepEqual(seen, [1, 0]);
});

test("another player's loot", () => {
    player(OTHER, 3215, 3215);
    gameTick();
    drop(BONES, 3215, 3215);
    dead.add(OTHER);
    client.playerEcs.deallocatePlayer(OTHER);
    assert.deepEqual(logged(), [[OTHER, [BONES, 1]]]);
    player(OTHER, 3216, 3215);
    gameTick();
    dead.clear();
    drop(BONES, 3216, 3215);
    client.playerEcs.deallocatePlayer(OTHER);
    assert.deepEqual(logged(), [], "alive: logged out or walked off");
});

// --- The game's own loot tracker ---------------------------------------------------------------------

test("loot the server tells the game's loot tracker of, one event per kill", () => {
    const seen: unknown[] = [];
    const vm: any = { scriptPreListeners: new Set(), scriptPostListeners: new Set(), scriptCallbackListeners: new Set(), itemSearchListeners: new Set() };
    bindScriptEvents(vm as Cs2Vm, () => ({}) as any, bus);
    const run = (id: number, ...args: unknown[]) => vm.scriptPreListeners.forEach((listener: any) => listener(id, null, () => [id, ...args]));
    bus.subscribe(ServerNpcLoot, (event) => seen.push([event.getComposition().getId(), ...list(event)]));
    assert.equal(bus.hasSubscribers(ScriptPreFired), false, "scripts are only watched for it");
    loot.watchServerLoot();
    run(7192, GOBLIN, 40, BONES, 1);
    run(7192, GOBLIN, 40, COINS, 9);
    run(7198, GOBLIN, 41, COINS, 5);
    assert.deepEqual(seen, [], "more of it may come");
    run(7192, NpcID.VORKATH, 41, COINS, 3);
    assert.deepEqual(seen.splice(0), [[GOBLIN, [BONES, 1], [COINS, 9]]]);
    gameTick();
    assert.deepEqual(seen.splice(0), [[NpcID.VORKATH, [COINS, 3]]]);
    gameTick();
    run(7192, 9, 42, COINS, 3);
    gameTick();
    assert.deepEqual(seen, [], "an NPC without a name");
});

test("something starts when its event gets its first subscriber, and only then", () => {
    let starts = 0;
    const quiet = new EventBus();
    quiet.whenSubscribed(NpcLootReceived, () => starts++);
    quiet.subscribe(ItemSpawned, () => {});
    assert.equal(starts, 0);
    quiet.register(new (class { static subscribe = { onNpcLootReceived: {} }; onNpcLootReceived() {} })());
    quiet.subscribe(NpcLootReceived, () => {});
    assert.equal(starts, 1);
    quiet.whenSubscribed(NpcLootReceived, () => starts++);
    assert.equal(starts, 2, "there is one already");
});

// --- Chat commands -----------------------------------------------------------------------------------

test("a chat command runs for what anyone says", async () => {
    const said: unknown[] = [], errors = mock.method(console, "error", () => {});
    const commands = new ChatCommandManager(bus);
    const say = (message: string, type: number = ChatMessageType.PUBLICCHAT) => bus.post(new ChatMessage(type, "Bob", message, null));
    commands.registerCommand("!KC", (event, message) => said.push([event.getName(), message]));
    say("!kc Zulrah");
    say("!Kc", ChatMessageType.CLAN_CHAT);
    assert.deepEqual(said.splice(0), [["Bob", "!kc Zulrah"], ["Bob", "!Kc"]]);
    for (const line of ["say !kc", "!kcs", ""]) say(line);
    say("!kc", ChatMessageType.GAMEMESSAGE);
    say("!kc", ChatMessageType.AUTOTYPER);
    assert.deepEqual(said, []);

    commands.registerCommandAsync("!kc", async (_, message) => { said.push(message); throw new Error("no such boss"); });
    say("!kc later");
    assert.deepEqual(said, [], "the line is in the chatbox first");
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual([said.splice(0), errors.mock.callCount()], [["!kc later"], 1]);
    commands.unregisterCommand("!KC");
    say("!kc");
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(said, []);
});
