import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, mock, test } from "node:test";
import { WorldArea } from "@runelite/api/coords/WorldArea";
import { Point } from "@runelite/api/Point";
import { HeadIcon } from "@runelite/api/HeadIcon";
import * as HitsplatID from "@runelite/api/HitsplatID";
import { KitType } from "@runelite/api/kit/KitType";
import { MenuAction } from "@runelite/api/MenuAction";
import type { Actor, NPC, Player } from "@runelite/api/Client";
import { Perspective } from "@runelite/api/Perspective";
import { Color } from "@runelite/awt/Color";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import { HighlightedNpc } from "@runelite/client/game/npcoverlay/HighlightedNpc";
import { NpcOverlayService } from "@runelite/client/game/npcoverlay/NpcOverlayService";
import { NpcUtil } from "@runelite/client/game/NpcUtil";
import type { Overlay } from "@runelite/client/ui/overlay/Overlay";
import { OverlayManager } from "@runelite/client/ui/overlay/OverlayManager";
import { AnimationChanged, GameStateChanged, GameTick, NpcChanged, NpcDespawned, NpcSpawned } from "@runelite/api/events";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { GameState } from "@runelite/api/GameState";
import { registerNpcModelOverride } from "../custom/npcs/NpcModelOverrideRegistry";
import { applyActorUpdate, notifyActorGraphic, notifyActorHealth, notifyActorHitsplat } from "../game/ActorEventHooks";
import { ClientState } from "../game/ClientState";
import { createNpcEcs } from "../game/ecs/createNpcEcs";
import { PlayerEcs } from "../game/ecs/PlayerEcs";
import { NpcMovementSync } from "../game/movement/NpcMovementSync";
import { PlayerMovementSync } from "../game/movement/PlayerMovementSync";
import { PlayerAnimController } from "../game/PlayerAnimController";
import { NpcUpdateDecoder } from "../game/sync/NpcUpdateDecoder";
import { PlayerSyncManager } from "../game/sync/PlayerSyncManager";
import type { PlayerSyncFrame, PlayerUpdateBlock } from "../game/sync/PlayerSyncTypes";
import { WorldView } from "../game/worldview/WorldView";
import { GfxManager } from "../render/gfx/GfxManager";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { encodeInteractionIndex } from "../rs/interaction/InteractionIndex";
import { ActorEventSource } from "../runelite/impl/ActorEventSource";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { MenuEntryImpl } from "../runelite/impl/MenuImpl";
import { createNpcSyncState, encodeNpcSync } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

// The events a plugin gets, from the server's own NPC packets and the client's own player and NPC updates.

const ME = 5, OTHER = 6;
const GOBLIN = 655, GUARD = 700, CORP = 319;
const HITPOINTS_BAR = 0, SHIELD_BAR = 11;
const TEAM_CAPE = 4315;
Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0, localPlayerIndex: ME });

const types: Record<number, object> = {
    [GOBLIN]: { id: GOBLIN, name: "Goblin", actions: ["Attack"], size: 1, combatLevel: 2, isInteractable: true, drawMapDot: true, isFollower: false },
    [GUARD]: { id: GUARD, name: "Guard", actions: ["Attack"], size: 1, combatLevel: 21, isInteractable: true, drawMapDot: true, isFollower: false },
    [CORP]: { id: CORP, name: "Corporeal Beast", actions: [], size: 5, combatLevel: 785, isInteractable: true, drawMapDot: true, isFollower: false },
};
const seqTypeLoader: any = { load: () => ({ priority: 1, forcedPriority: 5, restartMode: 1, frameLengths: [1], frameCount: 1 }) };
const bus = new EventBus();
const boat = new WorldView(3, 104, 104, { regionX: 800, regionY: 100, sizeXEntity: 8, sizeZEntity: 8 });
const gfx = new GfxManager({} as any);
/** The health bars drawn over NPCs, by server index. */
const health = new Map<number, { ratio: number; scale: number }>();
let client: any, api: ClientImpl, source: ActorEventSource, players: PlayerSyncManager;
let decodeState = createNpcSyncState(), decoder = new NpcUpdateDecoder(), tick = 0;

before(async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    }
    for (const extension of [".jpg", ".png", ".jpeg", ".svg", ".gif", ".webp"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = file; };
    }
    const { OsrsClient } = await import("../game/OsrsClient");
    const npcEcs = createNpcEcs(() => undefined, () => {}), playerEcs = new PlayerEcs();
    const animations = new PlayerAnimController(playerEcs, seqTypeLoader, {} as any);
    const movementSync = new PlayerMovementSync(playerEcs, animations, undefined, undefined, undefined, () => 0);
    client = Object.assign(Object.create(OsrsClient.prototype), {
        npcModelOverrides: new Map(), npcSlotOverrides: new Map(), npcTypeCustomisations: new Map(), npcInstances: { instanceMap: new Map() },
        npcEcs, playerEcs, npcTypeLoader: { load: (id: number) => types[id] }, varManager: {},
        clientPlugins: { onHealthBar() {}, npcOverheadText: (_: number, text: string) => text }, hitsplatFlush: { queueHitsplat() {}, queueNpcHealthBar() {} },
        controlledPlayerServerId: ME, localPlayerName: "Me", worldViewManager: { getWorldView: (id: number) => id === 3 ? boat : undefined, addNpcToWorldView() {}, removeNpcFromWorldView() {} },
        cs2Vm: { context: { friendList: [{ name: "Other One" }], clanMembers: [], clanSettings: { memberNames: ["Me"] } } },
        sceneGeometry: {
            npcHeight: () => 150,
            actorHealth: (type: string, id: number) => type === "npc" ? health.get(id) : undefined,
            actorGraphics: (type: "npc" | "player", id: number) => gfx.getActorInstances(type, id),
        },
        renderer: { clearNpcHealthBars: (id: number) => health.delete(id) },
        npcMovementSync: new NpcMovementSync(npcEcs), npcOwnerMap: (x: number, y: number) => ({ mapX: x >> 6, mapY: y >> 6 }),
        // Building the models is not this test's.
        upsertNpcInstanceFromBinary() {},
        objTypeLoader: { load: (id: number) => ({ team: id === TEAM_CAPE ? 1 : 0 }) }, widgetManager: { getInterfaceParentContainerUid: () => undefined },
        buildPlayerAppearanceFromPayload: (look: PlayerAppearance) => look,
    });
    players = new PlayerSyncManager({
        ecs: playerEcs, movementSync, animController: animations, npcEcs,
        onSpotAnimation: ({ serverId, spotId, slot, startCycle }) => {
            if (spotId >= 0) gfx.spawnAttachedToPlayer(spotId, serverId, "ground", undefined, false, startCycle, slot);
            else gfx.clearAttachedSlotPlayer(serverId, slot);
            notifyActorGraphic({ type: "player", serverId, graphic: spotId });
        },
        onHitsplat: (hit) => notifyActorHitsplat(hit),
        onHealthBar: (event) => notifyActorHealth({ type: "player", ...event }),
        overheadChatText: (_, text) => text === "rude" ? "" : text,
    });
    client.playerSyncManager = players;
    api = new ClientImpl(client);
    source = new ActorEventSource(client, bus);
});

/** The NPCs in view, as the server sends them. */
function serverNpcs(...npcs: Array<{ index: number; typeId?: number } & Record<string, unknown>>): void {
    const views = npcs.map((npc) => ({ typeId: GOBLIN, x: 3204, y: 3205, level: 0, rotation: 0, walkDirection: -1, runDirection: -1, ...npc }));
    const body = encodeNpcSync(++tick, { x: 3200, y: 3200, level: 0 }, views as any, decodeState).subarray(3);
    const frame = decoder.decode(body.subarray(11, 11 + body.readUInt16BE(9)),
        { large: body[4] === 1, loopCycle: 0, clientCycle: 100, localTileX: 3200, localTileY: 3200, level: 0 });
    applyActorUpdate("npc", () => client.applyDecodedNpcInfo(frame, 0));
}

function serverPlayers(blocks: Record<number, PlayerUpdateBlock>, change: Partial<PlayerSyncFrame> = {}): void {
    applyActorUpdate("player", () => players.handleFrame({
        baseX: 3200, baseY: 3200, localIndex: ME, loopCycle: ++tick, movements: [], spawns: [], removals: [],
        updateBlocks: new Map(Object.entries(blocks).map(([index, block]) => [Number(index), block])), ...change,
    }));
}
const spawn = (index: number, x = 3210, y = 3211) => ({ index, tile: { x, y, level: 0 }, preserveQueue: false, needsAppearance: true });

/** Runs with a plugin made of these handlers. Their names are the events it subscribes to. */
function withPlugin(handlers: Record<string, (event: any) => void>, run: () => void): void {
    class TestPlugin extends Plugin {
        static subscribe = Object.fromEntries(Object.keys(handlers).map((name) => [name, {}]));
    }
    // The event bus logs what a handler throws and goes on; a failed assertion must end the test.
    const errors: unknown[] = [];
    const plugin = Object.assign(new TestPlugin(), Object.fromEntries(Object.entries(handlers).map(([name, handler]) => [name, (event: any) => {
        try {
            handler(event);
        } catch (error) {
            errors.push(error);
        }
    }])));
    bus.register(plugin);
    try {
        run();
    } finally {
        bus.unregister(plugin);
        if (errors.length > 0) throw errors[0];
    }
}

function reset(): void {
    client.npcEcs.reset();
    client.playerEcs.reset();
    decodeState = createNpcSyncState();
    decoder = new NpcUpdateDecoder();
    source.gameTick();
}
const label = (actor: Actor | null) => actor?.getName() ?? "nobody";

test("a new player's PlayerSpawned waits for the game tick, when their name is known", () => {
    reset();
    const log: string[] = [];
    withPlugin({
        onPlayerSpawned: (event) => log.push(`spawned ${label(event.getPlayer())}`),
        onPlayerChanged: (event) => log.push(`changed ${label(event.getPlayer())} ${event.getPlayer().getCombatLevel()}`),
        onPlayerDespawned: (event) => log.push(`despawned ${label(event.getActor())}`),
    }, () => {
        serverPlayers({}, { spawns: [spawn(ME), spawn(OTHER)] });
        const slot = client.playerEcs.getIndexForServerId(OTHER);
        client.playerEcs.setName(slot, "Other\u00a0One");
        client.playerEcs.setCombatLevel(slot, 99);
        client.playerEcs.setAppearance(slot, new PlayerAppearance(0, [0, 0, 0, 0, 0], []));
        assert.deepEqual(log, ["changed Other One 99"]);
        source.gameTick();
        source.gameTick();
        assert.deepEqual(log.splice(0), ["changed Other One 99", "spawned Me", "spawned Other One"]);
        serverPlayers({}, { removals: [{ index: OTHER }] });
        assert.deepEqual(log.splice(0), ["despawned Other One"]);
        serverPlayers({}, { spawns: [spawn(OTHER)] });
        serverPlayers({}, { removals: [{ index: OTHER }] });
        source.gameTick();
        assert.deepEqual(log, [], "gone before the tick: neither event");
    });
});

test("our own player, made at login, waits for the server to place it", () => {
    reset();
    const log: string[] = [];
    const where = (event: any) => log.push(`${event.constructor.name} ${event.getPlayer().getWorldLocation().getX()}`);
    withPlugin({ onPlayerSpawned: where, onPlayerChanged: where }, () => {
        const slot = client.playerEcs.allocatePlayer(ME);
        client.playerEcs.setAppearance(slot, new PlayerAppearance(0, [0, 0, 0, 0, 0], []));
        source.gameTick();
        assert.deepEqual(log, []);
        client.playerEcs.teleport(slot, 3210, 3211, 0);
        source.gameTick();
        source.gameTick();
        assert.deepEqual(log, ["PlayerSpawned 3210"]);
    });
});

test("what an update changed is posted once per actor when all of it is applied, facing first", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME), spawn(OTHER)] });
    serverNpcs({ index: 7 });
    const log: string[] = [];
    withPlugin({
        onInteractingChanged: (event) => log.push(`${event.getSource().getInteractionKey()} faces ${label(event.getTarget())}, plays ${event.getSource().getAnimation()}`),
        onAnimationChanged: (event) => log.push(`${event.getActor().getInteractionKey()} plays ${event.getActor().getAnimation()}, other plays ${api.getTopLevelWorldView().players().byIndex(OTHER)!.getAnimation()}`),
    }, () => {
        const me = encodeInteractionIndex("player", ME), other = encodeInteractionIndex("player", OTHER);
        serverPlayers({
            [ME]: { animation: { seqId: 422, delay: 0 }, faceEntity: 7 },
            [OTHER]: { animation: { seqId: 829, delay: 0 }, faceEntity: me },
        });
        assert.deepEqual(log.splice(0), [
            `${me} faces Goblin, plays 422`, `${me} plays 422, other plays 829`,
            `${other} faces Me, plays 829`, `${other} plays 829, other plays 829`,
        ]);
        serverPlayers({ [ME]: { faceEntity: 7 } });
        assert.deepEqual(log.splice(0), [], "the same again is no change");
        serverPlayers({ [ME]: { faceEntity: 99 } });
        assert.deepEqual(log.splice(0), [`${me} faces nobody, plays 422`]);
        assert.equal(api.getLocalPlayer()!.isInteracting(), true, "it does face somebody, out of view");
        client.playerEcs.setAnimSeqId(client.playerEcs.getIndexForServerId(ME), -1);
        assert.deepEqual(log.splice(0), [`${me} plays -1, other plays 829`], "an animation that ends between updates is posted at once");

        serverNpcs({ index: 7, animation: { id: 6184, delay: 0 }, interactionIndex: me });
        assert.deepEqual(log.splice(0), ["7 faces Me, plays 6184", "7 plays 6184, other plays 829"]);
        // An NPC the map placed is not one of the server's.
        const visual = client.npcEcs.createNpc(50, 50, GOBLIN, 1, 64, 64, 0, 0, 0, 0);
        client.npcEcs.handleServerSequence(visual, 1);
        assert.deepEqual(log, []);
    });
});

test("hits, graphics, words and deaths", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME)] });
    serverNpcs({ index: 7 });
    const log: string[] = [];
    withPlugin({
        onHitsplatApplied(event) {
            const hit = event.getHitsplat();
            log.push(`hit ${label(event.getActor())} ${hit.getHitsplatType()} ${hit.getAmount()} ${hit.isMine() ? "mine" : hit.isOthers() ? "other's" : "neither"}`);
        },
        onGraphicChanged: (event) => log.push(`graphic ${label(event.getActor())} ${event.getActor().getGraphic()}`),
        onOverheadTextChanged: (event) => log.push(`says ${label(event.getActor())} ${event.getOverheadText()}`),
        onActorDeath: (event) => log.push(`dead ${label(event.getActor())} ${event.getActor().isDead()}`),
    }, () => {
        const hit = (type: number, damage: number) => ({ type, damage, type2: -1, damage2: -1, delayCycles: 0 });
        serverPlayers({ [ME]: { hitsplats: [hit(HitsplatID.DAMAGE_ME, 4), hit(HitsplatID.DAMAGE_OTHER, 3), hit(HitsplatID.POISON, 2), hit(-1, 0)] } });
        assert.deepEqual(log.splice(0), [`hit Me ${HitsplatID.DAMAGE_ME} 4 mine`, `hit Me ${HitsplatID.DAMAGE_OTHER} 3 other's`, `hit Me ${HitsplatID.POISON} 2 neither`]);

        serverPlayers({ [ME]: { spotAnimations: [{ slot: 0, id: 100, delay: 0, height: 0 }] } });
        serverPlayers({ [ME]: { spotAnimations: [{ slot: 0, id: 101, delay: 0, height: 0 }] } });
        serverPlayers({ [ME]: { spotAnimations: [{ slot: 1, id: 102, delay: 0, height: 0 }] } });
        assert.deepEqual(log.splice(0), ["graphic Me 100", "graphic Me 101", "graphic Me 101"], "one event each, though 101 took 100's place");
        const me = api.getLocalPlayer()!;
        assert.deepEqual(me.getSpotAnims().map((graphic) => graphic.getId()), [101, 102]);
        assert.ok(me.hasSpotAnim(102) && !me.hasSpotAnim(100));
        gfx.removeActorInstances("player", ME);
        assert.deepEqual(log.splice(0), [], "a graphic that runs out posts nothing");
        assert.equal(me.getGraphic(), -1);

        serverPlayers({ [ME]: { forcedChat: "Hello" } });
        serverPlayers({ [ME]: { forcedChat: "Hello" } });
        serverPlayers({ [ME]: { forcedChat: "rude" } });
        client.playerEcs.clearOverheadChat(client.playerEcs.getIndexForServerId(ME));
        serverNpcs({ index: 7, forcedChat: "Grr" });
        assert.deepEqual(log.splice(0), ["says Me Hello", "says Me Hello", "says Goblin Grr"]);

        const bar = (id: number, health: number) => notifyActorHealth({ type: "npc", serverId: 7, bar: { id, health, health2: health } });
        bar(SHIELD_BAR, 0);
        assert.equal(api.getNpcByIndex(7)!.isDead(), false, "an empty shield is no death");
        bar(HITPOINTS_BAR, 0);
        bar(HITPOINTS_BAR, 0);
        assert.deepEqual(log.splice(0), ["dead Goblin true"], "once");
        bar(HITPOINTS_BAR, 5);
        assert.equal(api.getNpcByIndex(7)!.isDead(), false);
        bar(HITPOINTS_BAR, 0);
        assert.deepEqual(log.splice(0), ["dead Goblin true"]);
    });
});

test("the Corporeal Beast stays dead when its bar fills again", () => {
    reset();
    serverNpcs({ index: 9, typeId: CORP });
    const bar = (health: number) => notifyActorHealth({ type: "npc", serverId: 9, bar: { id: HITPOINTS_BAR, health, health2: health } });
    bar(0);
    bar(30);
    assert.equal(api.getNpcByIndex(9)!.isDead(), true, "deaths are kept without a subscriber too");
});

test("a plugin can change overhead text without hearing itself", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME)] });
    let heard = 0;
    withPlugin({
        onOverheadTextChanged(event) {
            heard++;
            event.getActor().setOverheadText("Changed");
        },
    }, () => serverPlayers({ [ME]: { forcedChat: "Hello" } }));
    assert.equal(heard, 1);
    const me = api.getLocalPlayer()!;
    assert.equal(me.getOverheadText(), "Changed");
    me.setOverheadCycle(12);
    assert.equal(client.playerEcs.getOverheadChat(client.playerEcs.getIndexForServerId(ME)).remaining, 12);
});

test("an actor is one object until it leaves, then keeps its last values while its slot is reused", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME)] });
    assert.equal(api.getLocalPlayer(), new ClientImpl(client).getLocalPlayer(), "every facade gives the same object");
    const gone: NPC[] = [];
    const stop = bus.subscribe(NpcDespawned, (event) => void gone.push(event.getNpc()));
    serverNpcs({ index: 7 });
    const first = api.getNpcByIndex(7)!;
    assert.equal(first, api.getNpcs()[0]);
    assert.equal(first, api.getTopLevelWorldView().npcs().byIndex(7));
    serverPlayers({ [ME]: { faceEntity: 7 } });
    assert.equal(api.getLocalPlayer()!.getInteracting(), first);
    const slot = client.npcEcs.getEcsIdForServer(7);
    serverNpcs();
    serverNpcs({ index: 8, typeId: GUARD, x: 3210 });
    assert.equal(client.npcEcs.getEcsIdForServer(8), slot, "the guard has the goblin's slot");
    stop();
    assert.deepEqual(gone, [first]);
    assert.deepEqual([first.getName(), first.getIndex(), first.getId(), first.getWorldLocation().getX()], ["Goblin", 7, GOBLIN, 3204]);
    assert.equal(first.getWorldArea().getX(), 3204);
    assert.notEqual(api.getNpcByIndex(8), first);
    assert.equal(api.getNpcByIndex(8)!.getName(), "Guard");
    assert.equal(api.getLocalPlayer()!.getInteracting(), null);
    first.setOverheadText("ghost");
    assert.equal(api.getNpcByIndex(8)!.getOverheadText(), null, "an old reference can't change the new one");
});

test("in its own despawn event an actor is still the same object, with its last values", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME), spawn(OTHER)] });
    source.gameTick();
    serverNpcs({ index: 7 });
    serverPlayers({ [ME]: { faceEntity: 7 } });
    health.set(7, { ratio: 0, scale: 30 });
    const goblin = api.getNpcByIndex(7), seen: unknown[] = [];
    let found: NPC | undefined;
    withPlugin({
        onNpcDespawned(event) {
            found = api.getNpcs()[0];
            seen.push(event.getNpc() === goblin, found === goblin, api.getLocalPlayer()!.getInteracting() === goblin, event.getNpc().getHealthRatio());
        },
        onPlayerDespawned: (event) => seen.push(event.getPlayer().getAnimation(), event.getPlayer().getWorldLocation().getX(), event.getPlayer() === api.getPlayers()[1]),
    }, () => {
        serverNpcs();
        assert.deepEqual(seen.splice(0), [true, true, true, 0]);
        serverNpcs({ index: 8, typeId: GUARD });
        serverNpcs();
        assert.equal(found!.getName(), "Guard", "one nobody asked for before, too");
        serverNpcs({ index: 9, typeId: GOBLIN });
        assert.notEqual(api.getNpcByIndex(9), found);
        assert.equal(found!.getName(), "Guard");

        seen.length = 0;
        serverPlayers({ [OTHER]: { animation: { seqId: 829, delay: 0 } } },
            { movements: [{ index: OTHER, mode: "run", tile: { x: 3212, y: 3211, level: 0 }, directions: [4, 4], traversals: [2, 2] }] as any });
        serverPlayers({}, { removals: [{ index: OTHER }] });
        assert.deepEqual(seen.splice(0), [829, 3212, true], "the server's tile, not the one it was drawn on");
        client.playerEcs.reset();
        assert.deepEqual(seen, [], "never for our own player");
    });
});

test("a new NPC's place and a player's new look are complete when they are reported", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME)] });
    const seen: unknown[] = [];
    withPlugin({
        onNpcSpawned: (event) => seen.push(event.getNpc().getWorldView().getId(), event.getNpc().getLocalLocation().getX(), event.getNpc().getWorldLocation().getX()),
        onPlayerChanged: (event) => seen.push(event.getPlayer().getTeam()),
    }, () => {
        client.spawnNpcBinary({ npcId: 7, typeId: GOBLIN, tileX: 6402, tileY: 803, level: 0, rot: 0, teleport: false, worldViewId: 3 }, 0);
        const look = new PlayerAppearance(0, [0, 0, 0, 0, 0], []);
        look.equip[1] = TEAM_CAPE;
        client.applyBitstreamAppearance(ME, { appearance: Object.assign(look, { headIcons: {} }) });
        assert.deepEqual(seen, [3, 2 * 128 + 64, 6402, 1]);
    });
});

test("where an actor is", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME, 3210, 3211)] });
    serverNpcs({ index: 7, x: 3270, y: 3205 }, { index: 9, typeId: CORP, x: 3204, y: 3205 });
    const goblin = api.getNpcByIndex(7)!, corp = api.getNpcByIndex(9)!, me = api.getLocalPlayer()!;
    const tile = (actor: Actor) => { const at = actor.getWorldLocation(); return [at.getX(), at.getY(), at.getPlane()]; };
    const local = (actor: Actor) => { const at = actor.getLocalLocation(); return [at.getX(), at.getY(), at.getWorldView()]; };
    assert.deepEqual(tile(goblin), [3270, 3205, 0], "in the second map square");
    assert.deepEqual(local(goblin), [70 * 128 + 64, 5 * 128 + 64, 0]);
    client.sceneGeometry.tileHeight = () => 0;
    client.sceneGeometry.worldToScreen = (x: number, _height: number, y: number) => [x, y];
    assert.deepEqual(Perspective.getActorTilePoly(client, goblin)?.points[0], [3270, 3205]);
    assert.deepEqual(Perspective.getActorImageLocation(client, goblin, { width: 0, height: 0 }, 0), new Point(3270.5, 3205.5));
    assert.deepEqual(tile(corp), [3204, 3205, 0], "a large NPC's south-west tile");
    assert.deepEqual(local(corp), [4 * 128 + 5 * 64, 5 * 128 + 5 * 64, 0], "and its middle");
    assert.deepEqual(corp.getWorldArea(), new WorldArea(3204, 3205, 5, 5, 0), "all the tiles it stands on");
    assert.deepEqual(me.getWorldArea(), new WorldArea(3210, 3211, 1, 1, 0));
    assert.ok(api.isClientThread() && api.isGpu());
    assert.deepEqual([tile(me), local(me)], [[3210, 3211, 0], [10 * 128 + 64, 11 * 128 + 64, 0]]);
    client.npcEcs.setServerState(client.npcEcs.getEcsIdForServer(7), { subX: 0, subY: 0, tileX: 3271, tileY: 3205, plane: 0 });
    assert.deepEqual(tile(goblin), [3271, 3205, 0], "the server's tile, ahead of where it is drawn");

    client.playerEcs.setWorldViewId(client.playerEcs.getIndexForServerId(ME), 3);
    client.playerEcs.teleport(client.playerEcs.getIndexForServerId(ME), 6402, 803, 0);
    assert.deepEqual(local(me), [2 * 128 + 64, 3 * 128 + 64, 3], "on a boat, from the boat's corner");
    assert.equal(me.getWorldView().getSizeX(), 8);
    assert.deepEqual(api.getPlayers(), [], "and not in the main world");
    assert.deepEqual([...me.getWorldView().players()], [me]);
});

test("what an actor is", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME), spawn(OTHER)] });
    serverNpcs({ index: 7 });
    health.set(7, { ratio: 12, scale: 30 });
    const goblin = api.getNpcByIndex(7)!, me = api.getLocalPlayer()!, other: Player = api.getPlayers()[1];
    assert.deepEqual([goblin.getHealthRatio(), goblin.getHealthScale(), goblin.getLogicalHeight(), goblin.getCombatLevel()], [12, 30, 150, 2]);
    assert.deepEqual([me.getHealthRatio(), me.getHealthScale(), me.getLogicalHeight()], [-1, -1, 200]);
    const type = goblin.getTransformedComposition()!;
    assert.deepEqual([type.getId(), type.getSize(), type.getCombatLevel(), type.isInteractible(), type.isMinimapVisible(), type.isFollower()], [GOBLIN, 1, 2, true, true, false]);
    assert.equal(other.getName(), "", "until the server sends it");
    assert.equal(other.getPlayerComposition(), null);
    const slot = client.playerEcs.getIndexForServerId(OTHER);
    client.playerEcs.setName(slot, "Other One");
    assert.deepEqual([other.isFriend(), other.isClanMember(), me.isFriend(), me.isClanMember()], [true, false, false, true]);

    const look = new PlayerAppearance(1, [1, 2, 3, 4, 5], [310, -1, 320, 330, 340, 350, 360]);
    look.equip[3] = 4151;
    look.equip[4] = 1127;
    client.playerEcs.setAppearance(slot, look);
    const composition = other.getPlayerComposition()!;
    assert.deepEqual(composition.getEquipmentIds(), [0, 0, 0, 2048 + 4151, 2048 + 1127, 0, 256 + 330, 256 + 350, 256 + 310, 256 + 340, 256 + 360, 0]);
    assert.equal(composition.getEquipmentId(KitType.WEAPON), 4151);
    assert.equal(composition.getKitId(KitType.TORSO), -1, "covered by the body armour");
    assert.equal(composition.getKitId(KitType.HAIR), 310);
    assert.equal(composition.getGender(), 1);

    const entry = (type: number, identifier: number) =>
        new MenuEntryImpl({ npc: (index) => api.getNpcByIndex(index), player: (index) => api.getTopLevelWorldView().players().byIndex(index), widget: () => null, shiftClickOp: () => -1 },
            { option: "", target: "" } as any, true).setType(type).setIdentifier(identifier);
    assert.equal(entry(MenuAction.PLAYER_FOURTH_OPTION, OTHER).getPlayer(), other);
    assert.equal(entry(MenuAction.PLAYER_FOURTH_OPTION, OTHER).getActor(), other);
    assert.equal(entry(MenuAction.NPC_FIRST_OPTION, 7).getActor(), goblin);
    assert.equal(entry(MenuAction.WALK, 7).getActor(), null);
});

test("the NPC events keep the fields older plugins read, and a new model is no other NPC", () => {
    reset();
    const log: unknown[] = [];
    const stops = [NpcSpawned, NpcChanged, NpcDespawned].map((event: any) => bus.subscribe(event, (posted: any) => {
        const npc = posted.getNpc();
        log.push([event.name, npc.ecsId, npc.index, npc.id, npc.getId(), posted.getOld?.()]);
    }));
    serverNpcs({ index: 7 });
    const slot = client.npcEcs.getEcsIdForServer(7);
    client.npcEcs.setNpcTypeId(slot, registerNpcModelOverride(GOBLIN, [{ slot: 0, modelId: 1 }]));
    assert.equal(api.getNpcByIndex(7)!.getId(), GOBLIN);
    client.npcEcs.setNpcTypeId(slot, GUARD);
    client.npcEcs.destroyNpc(client.npcEcs.createNpc(50, 50, GOBLIN, 1, 64, 64, 0, 0, 0, 0));
    serverNpcs();
    stops.forEach((stop) => stop());
    assert.deepEqual(log, [
        ["NpcSpawned", slot, 7, GOBLIN, GOBLIN, undefined],
        ["NpcChanged", slot, 7, GUARD, GUARD, GOBLIN],
        ["NpcDespawned", slot, 7, GUARD, GUARD, undefined],
    ]);
});

test("NpcOverlayService marks what the highlighters choose", () => {
    reset();
    Object.assign(client.worldViewManager, { [Symbol.iterator]: () => [boat][Symbol.iterator](), getWorldEntity: () => ({ hasPosition: true }) });
    const overlays = new OverlayManager(() => true), thread = new ClientThread();
    const service = new NpcOverlayService(api, client, thread, overlays, {} as any, bus);
    const marked = () => [...(service as any).highlightedNpcs.values()].map((one: HighlightedNpc) => `${one.getNpc().getIndex()} ${one.getNpc().getName()} ${one.getBorderWidth()}`);
    const choose = (name: string, width: number) => (npc: NPC) => npc.getName() === name && wanted.has(npc) ? HighlightedNpc.builder().npc(npc).highlightColor(Color.RED).borderWidth(width).build() : null;
    const wanted = new Set<NPC>(), goblins = choose("Goblin", 1), guards = choose("Guard", 3), all = choose("Goblin", 9);
    const listens = () => [NpcSpawned, NpcChanged, NpcDespawned, GameStateChanged].map((event: any) => bus.hasSubscribers(event));
    const before = listens();
    serverNpcs({ index: 7 });
    service.registerHighlighter(goblins);
    for (const npc of api.getNpcs()) wanted.add(npc);
    const names = () => (overlays as any).overlays.map((overlay: Overlay) => `${overlay.getName()} ${overlay.getLayer()}`);
    assert.deepEqual(names(), ["NpcOverlay ABOVE_SCENE", "NpcMinimapOverlay ABOVE_WIDGETS"]);
    thread.runInvokes();
    assert.deepEqual(marked(), ["7 Goblin 1"], "one in view already, by what the plugin set up after registering");
    service.registerHighlighter(guards);
    service.registerHighlighter(all);
    thread.runInvokes();
    // The plugin notes an NPC as it spawns, and is asked about it after that.
    withPlugin({ onNpcSpawned: (event) => wanted.add(event.getNpc()), onNpcChanged: (event) => wanted.add(event.getNpc()) }, () => {
        serverNpcs({ index: 7 }, { index: 8 });
        assert.deepEqual(marked(), ["7 Goblin 1", "8 Goblin 1"], "the first highlighter decides");
        serverNpcs({ index: 7, typeId: GUARD }, { index: 8 });
        assert.deepEqual(marked().sort(), ["7 Guard 3", "8 Goblin 1"]);
        const becomes = (typeId: number) => client.npcEcs.setNpcTypeId(client.npcEcs.getEcsIdForServer(7), typeId);
        wanted.clear();
        becomes(GOBLIN);
        wanted.add(api.getNpcByIndex(8)!);
        assert.deepEqual(marked().sort(), ["7 Goblin 1", "8 Goblin 1"], "changed while in view");
        becomes(CORP);
        assert.deepEqual(marked(), ["8 Goblin 1"]);
        serverNpcs({ index: 7, typeId: CORP });
        assert.deepEqual(marked(), []);
        serverNpcs({ index: 7, typeId: CORP }, { index: 9 });
    });
    const faulty = () => { throw new Error("a faulty plugin"); }, errors = mock.method(console, "error", () => {});
    service.registerHighlighter(faulty);
    service.unregisterHighlighter(goblins);
    assert.deepEqual([marked(), errors.mock.callCount() > 0], [["9 Goblin 9"], true], "another plugin's fault changes nothing");
    service.unregisterHighlighter(faulty);
    errors.mock.restore();
    client.npcEcs.setWorldViewId(client.npcEcs.getEcsIdForServer(9), 3);
    service.rebuild();
    assert.deepEqual(marked(), ["9 Goblin 9"], "on a boat");
    wanted.clear();
    service.rebuild();
    assert.deepEqual(marked(), []);
    for (const npc of api.getNpcs()) wanted.add(npc);
    for (const state of [GameState.LOADING, GameState.HOPPING, GameState.LOGIN_SCREEN]) {
        service.rebuild();
        bus.post(new GameStateChanged(state));
        assert.equal(marked().length, state === GameState.LOADING ? 1 : 0);
    }
    service.unregisterHighlighter(goblins);
    service.unregisterHighlighter(guards);
    service.unregisterHighlighter(all);
    assert.deepEqual([listens(), (overlays as any).overlays.length], [before, 0], "nothing is left when nobody asks");
    assert.throws(() => HighlightedNpc.builder().highlightColor(Color.RED).build());
});

test("NpcUtil knows which NPCs are dying", () => {
    reset();
    const QUEEN = 963, FLYING_QUEEN = 965, GARGOYLE_DEAD = 413, AMOXLIATL = 13685, DUMMY = 2668, ZALCANO_WEAK = 9050;
    const before = { ...types }, attack = (id: number, params = new Map()) => ({ ...types[GOBLIN], id, params });
    Object.assign(types, {
        [QUEEN]: attack(QUEEN), [FLYING_QUEEN]: attack(FLYING_QUEEN), [GARGOYLE_DEAD]: { ...attack(GARGOYLE_DEAD), actions: [] }, [AMOXLIATL]: attack(AMOXLIATL),
        [GUARD]: attack(GUARD, new Map([[1799, 1]])), [DUMMY]: { ...attack(DUMMY), actions: ["Talk-to"] }, [ZALCANO_WEAK]: { ...attack(ZALCANO_WEAK), actions: ["Mine"] },
    });
    client.loaderFactory = { getParamTypeLoader: () => ({ load: () => ({ defaultInt: 0 }) }) };
    const quiet = bus.hasSubscribers(AnimationChanged), util = new NpcUtil(bus);
    assert.deepEqual([quiet, bus.hasSubscribers(AnimationChanged)], [false, true]);
    const ids = [GOBLIN, QUEEN, GARGOYLE_DEAD, AMOXLIATL, GUARD, DUMMY, CORP, ZALCANO_WEAK];
    serverNpcs(...ids.map((typeId, index) => ({ index: index + 1, typeId })));
    const at = (index: number) => api.getNpcs().find((npc) => npc.getIndex() === index + 1)!, dying = () => ids.filter((_, index) => util.isDying(at(index)));
    assert.deepEqual(dying(), [GARGOYLE_DEAD]);
    ids.forEach((_, index) => at(index).setDead(true));
    assert.deepEqual(dying(), [GOBLIN, GARGOYLE_DEAD, ZALCANO_WEAK]);
    health.set(4, { ratio: 0, scale: 30 });
    assert.deepEqual(dying(), [GOBLIN, GARGOYLE_DEAD, AMOXLIATL, ZALCANO_WEAK]);
    health.clear();
    // The Kalphite Queen takes wing.
    for (const index of [0, 1]) client.npcEcs.setNpcTypeId((at(index) as any).slot, index ? FLYING_QUEEN : GUARD);
    assert.deepEqual([at(1).isDead(), at(0).isDead()], [false, true]);
    ids.forEach((_, index) => at(index).setDead(false));
    const plays = (index: number, animation: number) => {
        client.npcEcs.setSequenceId((at(index) as any).slot, animation);
        bus.post(new AnimationChanged(at(index)));
        return at(index).isDead();
    };
    const CORP_DIES = 1676, ELEMENTAL_DIES = 8097;
    assert.deepEqual([plays(0, CORP_DIES), plays(6, CORP_DIES), plays(5, 829), plays(5, ELEMENTAL_DIES)], [false, true, false, true]);
    Object.assign(types, before);
});

test("an NPC the player's varbits change or hide", () => {
    reset();
    const BUTLER = 500, HIDDEN = -1;
    let form = GOBLIN;
    types[BUTLER] = { id: BUTLER, name: "null", size: 1, combatLevel: 0, actions: [], transforms: [GOBLIN], transform: () => form === HIDDEN ? undefined : types[form] } as any;
    serverNpcs({ index: 7, typeId: BUTLER });
    const npc = api.getNpcByIndex(7)! as any, seen = () => [npc.getId(), npc.getTransformedComposition()?.getId(), npc.getName(), npc.id];
    assert.deepEqual(seen(), [GOBLIN, GOBLIN, "Goblin", BUTLER]);
    form = GUARD;
    assert.deepEqual(seen(), [GUARD, GUARD, "Guard", BUTLER]);
    form = HIDDEN;
    assert.deepEqual(seen(), [-1, undefined, "null", BUTLER]);
    delete types[BUTLER];
});

test("a method with an event's name is no handler unless the class lists it", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME)] });
    let called = 0;
    class Older extends Plugin {
        onAnimationChanged(): void { called++; }
        onGameTick(): void { called += 10; }
    }
    const plugin = new Older();
    bus.register(plugin);
    serverPlayers({ [ME]: { animation: { seqId: 1, delay: 0 } } });
    bus.post(new GameTick());
    bus.unregister(plugin);
    assert.equal(called, 10);
});

test("the frame of an animation, the follower, and the actors as an array", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME)] });
    serverNpcs({ index: 7, typeId: GOBLIN }, { index: 8, typeId: GUARD });
    const goblin = api.getNpcByIndex(7)!, me = api.getLocalPlayer()!, slot = (actor: any): number => actor.slot;
    client.npcEcs.setFrameIndex(slot(goblin), 4);
    client.playerEcs.setAnimSeqFrame(slot(me), 3);
    assert.deepEqual([goblin.getAnimationFrame(), me.getAnimationFrame()], [4, 3]);

    let follower = 0;
    client.varManager.getVarp = (id: number) => id === 447 ? follower : 1;
    const following = () => api.getFollower()?.getIndex() ?? null;
    assert.equal(following(), null);
    follower = 5582 << 16 | 8;
    assert.equal(following(), 8);
    follower = 5582 << 16 | 9;
    assert.equal(following(), null, "not in view");
    follower = -1;
    assert.equal(following(), null);

    const npcs = api.getTopLevelWorldView().npcs();
    assert.deepEqual(npcs.stream().filter((npc) => npc.getName() === "Guard").map((npc) => npc.getIndex()), [8]);
    assert.equal(npcs.stream().length, [...npcs].length);
});

test("the icons over an actor's head", () => {
    reset();
    serverPlayers({}, { spawns: [spawn(ME), spawn(OTHER)] });
    source.gameTick();
    const other = api.getPlayers().find((player) => player.getId() === OTHER)!, slot = client.playerEcs.getIndexForServerId(OTHER);
    const wearing = (prayer: number) => client.playerEcs.setAppearance(slot, new PlayerAppearance(0, [0, 0, 0, 0, 0], [], undefined, { prayer }));
    assert.equal(other.getOverheadIcon(), null);
    assert.deepEqual(Object.values(HeadIcon).filter((value) => typeof value === "string"), ["MELEE", "RANGED", "MAGIC", "RETRIBUTION", "SMITE", "REDEMPTION",
        "RANGE_MAGE", "RANGE_MELEE", "MAGE_MELEE", "RANGE_MAGE_MELEE", "WRATH", "SOUL_SPLIT", "DEFLECT_MELEE", "DEFLECT_RANGE", "DEFLECT_MAGE"]);
    wearing(HeadIcon.MELEE);
    assert.equal(other.getOverheadIcon(), 0);
    wearing(4);
    assert.equal(other.getOverheadIcon(), HeadIcon.SMITE);
    wearing(40);
    assert.equal(other.getOverheadIcon(), null, "an icon there is no name for");
    wearing(1);
    serverPlayers({}, { removals: [{ index: OTHER }] });
    wearing(2);
    assert.equal(other.getOverheadIcon(), HeadIcon.RANGED, "the last one they had");

    client.npcHeadIcons = new Map();
    Object.assign(types[CORP], { headIconSpriteIds: [440, 441], headIconSpriteIndices: [2, 6] });
    serverNpcs({ index: 7, typeId: GOBLIN }, { index: 8, typeId: CORP });
    const [goblin, corp] = [api.getNpcByIndex(7)!, api.getNpcByIndex(8)!];
    const icons = (npc: NPC) => [npc.getOverheadArchiveIds(), npc.getOverheadSpriteIds()];
    assert.deepEqual(icons(goblin), [null, null]);
    assert.deepEqual(icons(corp), [[440, 441], [2, 6]], "those of its type");
    delete types[CORP].headIconSpriteIndices;
    assert.deepEqual(icons(corp), [[440, 441], [-1, -1]], "a type that doesn't say which");
    client.npcHeadIcons.set(8, [{ archiveId: -1, spriteId: -1 }, { archiveId: 440, spriteId: 1 }]);
    assert.deepEqual(icons(corp), [[-1, 440], [-1, 1]], "until the server sets others");
    serverNpcs({ index: 7, typeId: GOBLIN });
    client.npcHeadIcons.delete(8);
    assert.deepEqual(icons(corp), [[-1, 440], [-1, 1]], "a despawned one keeps its own");
});
