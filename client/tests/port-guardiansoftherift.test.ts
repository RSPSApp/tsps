import assert from "node:assert/strict";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { GameState as RuneLiteGameState } from "@runelite/api/GameState";
import { ChatMessage, GameStateChanged } from "@runelite/api/events";
import { GOTR_HUD } from "@runelite/api/gameval/InterfaceID";
import * as ItemID from "@runelite/api/gameval/ItemID";
import { GOTR_GREAT_GUARDIAN } from "@runelite/api/gameval/NpcID";
import * as ObjectID from "@runelite/api/gameval/ObjectID";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { PluginInjector } from "@runelite/client/plugins/PluginInjector";
import type { OsrsClient } from "../game/OsrsClient";
import { GameState } from "../game/login/GameState";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { GuardiansOfTheRiftPlugin } from "../game/plugins/guardiansoftherift/GuardiansOfTheRiftPlugin";

async function main(): Promise<void> {
    const messages: string[] = [];
    const inventory = new Map<number, number>();
    let hudOpen = true, playerX = 3615, gameId = 0;
    const client = {
        gameState: GameState.LOGGED_IN,
        controlledPlayerServerId: 1,
        playerEcs: { getIndexForServerId: () => 0, getX: () => playerX * 128, getY: () => 9490 * 128, getLevel: () => 0 },
        npcEcs: {
            getAllActiveIds: () => [1], isLinked: () => true, getNpcTypeId: () => GOTR_GREAT_GUARDIAN,
            getLevel: () => 0, getServerId: () => 12,
        },
        widgetManager: {
            getInterfaceParentContainerUid: (group: number) => hudOpen && group === GOTR_HUD ? 1 : undefined,
        },
        sceneGeometry: {
            tileHeight: () => 0,
            worldToScreen: (x: number, _: number, y: number) => [x - 3600, y - 9480],
            locsAtTile: (x: number, y: number, plane: number) => {
                const id = new Map([
                    ["3617,9511", ObjectID.GOTR_PORTAL_FIRE], ["3608,9509", ObjectID.GOTR_PORTAL_LAW],
                    ["3627,9493", ObjectID.GOTR_AGILITY_PORTAL_TOP], ["3618,9488", ObjectID.GOTR_UNCHARGED_CELLS],
                    ["3618,9490", ObjectID.GOTR_GUARDIAN_SPAWN_EAST], ["3611,9490", ObjectID.GOTR_GUARDIAN_SPAWN_WEST],
                ]).get(`${x},${y}`);
                return id === undefined ? [] : [{ id, tileX: x, tileY: y, plane, shape: 10, rotation: 0 }];
            },
        },
        inventory: { count: (item: number) => inventory.get(item) ?? 0 },
        varManager: { getVarp: () => gameId, getVarbit: () => 0 },
        addGameMessage: (message: string) => messages.push(message),
    } as unknown as OsrsClient;
    const config = new ConfigManager(undefined);
    const plugin = new PluginInjector(config).runWith(() => new GuardiansOfTheRiftPlugin(client));
    config.setConfigValue(GuardiansOfTheRiftPlugin.config, "notifyPortal", true);
    config.setConfigValue(GuardiansOfTheRiftPlugin.config, "notifyFragments", 100);
    await plugin.start();
    const hooks = new ClientPluginManager();
    hooks.replace([plugin]);
    const [panel, scene] = plugin.widgetOverlays();
    hooks.onScriptPreFired(5980, undefined, [0, 0, 250, 250, 0, 0, 0, 0, 10, 31, -1]);
    assert.match(panel.signature(), /Next game in 19s/);
    gameId = 1;
    hooks.onScriptPreFired(5980, undefined, [0, 0, 25, 250, 0, 0, 0, 0, 10, 31, -1]);
    assert.match(panel.signature(), /Attack starts in 19s/);
    hooks.onScriptPreFired(5980, undefined, [24, 46, 100, 250, 2, 4, 6, 2, 10, 20, 30]);
    assert.match(panel.signature(), /Active altars  Fire \/ Law/);
    assert.match(panel.signature(), /Southeast · 18s left/);
    assert.match(scene.signature(), /Fire · 12s/);
    assert.match(scene.signature(), /Southeast · 18s/);
    assert.match(messages[0], /Essence portal open in the southeast/);
    inventory.set(ItemID.CHISEL, 1);
    inventory.set(ItemID.GOTR_CELL_TIER4, 1);
    inventory.set(ItemID.GOTR_GUARDIAN_STONE_POLYCATALYTIC, 2);
    assert.deepEqual(hooks.locOutlines().map(({ loc }) => loc.id), [
        ObjectID.GOTR_PORTAL_FIRE, ObjectID.GOTR_PORTAL_LAW, ObjectID.GOTR_AGILITY_PORTAL_TOP,
        ObjectID.GOTR_UNCHARGED_CELLS, ObjectID.GOTR_GUARDIAN_SPAWN_EAST, ObjectID.GOTR_GUARDIAN_SPAWN_WEST,
    ]);
    assert.equal(hooks.npcOutlines()[0]?.serverId, 12);
    inventory.set(ItemID.GOTR_GUARDIAN_FRAGMENT, 101);
    plugin.onGameTick();
    plugin.onGameTick();
    assert.equal(messages.length, 2);
    assert.match(messages[1], /101 guardian fragments/);

    const energy = "Total elemental energy: <col=ff0000>1,200</col>. Total catalytic energy:  <col=ff0000>17</col>.";
    plugin.onChatMessage(new ChatMessage(ChatMessageType.PUBLICCHAT, "other player", energy, null));
    assert.doesNotMatch(panel.signature(), /Last reported energy/);
    plugin.onChatMessage(new ChatMessage(ChatMessageType.GAMEMESSAGE, "", energy, null));
    assert.match(panel.signature(), /1200 elemental · 17 catalytic/);
    plugin.onChatMessage(new ChatMessage(ChatMessageType.MESBOX, "", "You have 12 catalytic energy and 34 elemental energy.", null));
    assert.match(panel.signature(), /34 elemental · 12 catalytic/);

    hudOpen = false;
    playerX = 3200;
    plugin.onGameTick();
    assert.equal(panel.signature(), "");
    assert.equal(scene.signature(), "");
    assert.deepEqual(hooks.locOutlines(), []);
    assert.deepEqual(hooks.npcOutlines(), []);
    plugin.onGameStateChanged(new GameStateChanged(RuneLiteGameState.LOGIN_SCREEN));
    playerX = 3615;
    assert.equal(panel.signature(), "");
    await plugin.stop();
    assert.deepEqual(plugin.widgetOverlays(), []);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
