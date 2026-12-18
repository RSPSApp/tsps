import assert from "node:assert/strict";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { ChatMessage, NpcSpawned } from "@runelite/api/events";
import { TEMPOROSS_HUD } from "@runelite/api/gameval/InterfaceID";
import * as ItemID from "@runelite/api/gameval/ItemID";
import * as NpcID from "@runelite/api/gameval/NpcID";
import * as ObjectID from "@runelite/api/gameval/ObjectID";
import { TEMPOROSS_REWARDPERMITS, TEMPOROSS_TETHERED } from "@runelite/api/gameval/VarbitID";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { PluginInjector } from "@runelite/client/plugins/PluginInjector";
import type { OsrsClient } from "../game/OsrsClient";
import { GameState } from "../game/login/GameState";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { TemporossPlugin } from "../game/plugins/tempoross/TemporossPlugin";

async function main(): Promise<void> {
    const messages: string[] = [];
    let hudOpen = true, playerX = 3036, tether = 0;
    const types = [NpcID.TEMPOROSS_HARPOONFISH_FISHINGSPOT_SPECIAL, NpcID.TEMPOROSS_LIGHTNING_CLOUD, NpcID.TEMPOROSS_FIRE_HITBOX];
    const client = {
        gameState: GameState.LOGGED_IN,
        controlledPlayerServerId: 1,
        playerEcs: { getIndexForServerId: () => 0, getX: () => playerX * 128, getY: () => 2849 * 128, getLevel: () => 0 },
        npcEcs: {
            getAllActiveIds: () => [0, 1, 2], isLinked: () => true, getLevel: () => 0, getSize: () => 1,
            getServerId: (id: number) => id + 10, getNpcTypeId: (id: number) => types[id],
            getWorldX: (id: number) => (3050 + id) * 128 + 64, getWorldY: () => 2850 * 128 + 64,
        },
        widgetManager: {
            getInterfaceParentContainerUid: (group: number) => hudOpen && group === TEMPOROSS_HUD ? 1 : undefined,
        },
        sceneGeometry: {
            tileHeight: () => 0,
            worldToScreen: (x: number, _: number, y: number) => [x - 3000, y - 2800],
            locsAtTile: (x: number, y: number, plane: number) => {
                const id = new Map([
                    ["3036,2849", ObjectID.TEMPOROSS_MAST_BOTTOM_WEST], ["3044,2867", ObjectID.TEMPOROSS_TOTEM_NORTH_BROKEN],
                    ["3052,2850", ObjectID.TEMPOROSS_FIRE_VISUALS],
                ]).get(`${x},${y}`);
                return id === undefined ? [] : [{ id, tileX: x, tileY: y, plane, shape: 10, rotation: 0 }];
            },
        },
        inventory: {
            count: (item: number) => item === ItemID.TEMPOROSS_RAW_HARPOONFISH ? 2
                : item === ItemID.TEMPOROSS_HARPOONFISH ? 3 : item === ItemID.TEMPOROSS_CRYSTALLISED_HARPOONFISH ? 1 : 0,
        },
        varManager: { getVarbit: (id: number) => id === TEMPOROSS_TETHERED ? tether : id === TEMPOROSS_REWARDPERMITS ? 17 : 0 },
        addGameMessage: (message: string) => messages.push(message),
    } as unknown as OsrsClient;
    const config = new ConfigManager(undefined);
    const plugin = new PluginInjector(config).runWith(() => new TemporossPlugin(client));
    for (const key of ["notifyStorm", "notifyWave", "notifyDouble"]) config.setConfigValue(TemporossPlugin.config, key, true);
    config.setConfigValue(TemporossPlugin.config, "timerUnit", "TICKS");
    await plugin.start();
    const hooks = new ClientPluginManager();
    hooks.replace([plugin]);
    const [panel, scene] = plugin.widgetOverlays();
    const hud = (intro: number, energy: number, essence: number, storm: number) =>
        hooks.onScriptPreFired(4074, undefined, [intro, 1200, energy, essence, 1000, 900, storm, 0, 1, 1, 1, 1, 0, 0, 0]);

    hud(1, 160, 100, 0);
    assert.match(panel.signature(), /approaching/);
    hud(0, 1000, 900, 315);
    hud(0, 900, 900, 320);
    assert.match(panel.signature(), /Round 1 · Surfaced · 1,200 points/);
    assert.match(panel.signature(), /Potential cannon damage  75/);
    assert.match(panel.signature(), /Fires  north island/);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /90%/);

    plugin.onNpcSpawned(new NpcSpawned({ ecsId: 0, index: 10, id: types[0] }));
    assert.equal(hooks.npcOutlines()[0]?.serverId, 10);
    assert.match(scene.signature(), /Double spot · ~44 ticks/);
    plugin.onChatMessage(new ChatMessage(ChatMessageType.PUBLICCHAT, "other player", "A colossal wave closes in...", null));
    assert.doesNotMatch(panel.signature(), /Wave in/);
    plugin.onChatMessage(new ChatMessage(ChatMessageType.GAMEMESSAGE, "", "<col=a0a0a0>A colossal wave closes in...</col>", null));
    assert.match(panel.signature(), /Wave in 13 ticks · Untethered/);
    tether = 2;
    assert.match(panel.signature(), /Wave in 13 ticks · Tethered/);
    assert.deepEqual(hooks.locOutlines().map(({ loc }) => loc.id), [
        ObjectID.TEMPOROSS_FIRE_VISUALS, ObjectID.TEMPOROSS_TOTEM_NORTH_BROKEN, ObjectID.TEMPOROSS_MAST_BOTTOM_WEST,
    ]);
    hooks.onScriptPreFired(4069);
    assert.doesNotMatch(panel.signature(), /Wave in/);

    hud(0, 0, 890, 0);
    hud(0, 500, 800, 0);
    assert.match(panel.signature(), /Round 1 · Submerged/);
    hud(0, 1000, 800, 0);
    assert.match(panel.signature(), /Round 2 · Surfaced/);
    hudOpen = false;
    playerX = 3153;
    plugin.onGameTick();
    assert.match(panel.signature(), /Reward permits  17/);
    assert.equal(scene.signature(), "");
    assert.deepEqual(hooks.locOutlines(), []);
    hudOpen = true;
    hud(0, 400, 500, 0);
    assert.match(panel.signature(), /Tempoross\nSubmerged/);
    assert.doesNotMatch(panel.signature(), /Round/);
    await plugin.stop();
    assert.deepEqual(plugin.widgetOverlays(), []);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
