import assert from "node:assert/strict";
import { ChatMessageType } from "../runelite/api/ChatMessageType";
import { GameState } from "../runelite/api/GameState";
import { ChatMessage, GameStateChanged } from "../runelite/api/events";
import { CON_CONTRACT_HOTSPOT_1_DISPLAY } from "../runelite/api/gameval/VarbitID";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { CLIENT_TOKEN, PluginInjector } from "../runelite/client/plugins/PluginInjector";
import { MahoganyHomesPlugin, readContract, remainingWork } from "../game/plugins/mahoganyhomes/MahoganyHomesPlugin";

async function test() {
    const assignment = "<col=ff0000>Adept Contract</col>: Go see <col=ff0000>Bob </col>in north-east Varrock, opposite the church.";
    assert.deepEqual(readContract(assignment), { tier: "Adept", client: "Bob", location: "in north-east Varrock, opposite the church" });
    assert.equal(readContract("Novice Contract: Go see Amy, in Falador."), undefined);
    assert.deepEqual(remainingWork("Sarah", (i) => [3, 4, 2, 0, 1][i]), [
        { id: 39997, action: 3, planks: 3, steel: 0 },
        { id: 39998, action: 4, planks: 2, steel: 0 },
        { id: 40286, action: 1, planks: 0, steel: 1 },
    ]);

    let x = 3200;
    const client = {
        isLoggedIn: () => true,
        controlledPlayerServerId: 1,
        playerEcs: { getIndexForServerId: () => 0, getX: () => x * 128, getY: () => 3486 * 128, getLevel: () => 0 },
        varManager: { getVarbit: (id: number) => id === CON_CONTRACT_HOTSPOT_1_DISPLAY ? 3 : 0 },
        sceneGeometry: { locsAtTile: (x: number, y: number, plane: number) =>
            x === 3238 && y === 3486 ? [{ id: 39981, tileX: x, tileY: y, plane, shape: 10, rotation: 0 }] : [] },
    };
    const plugin = new PluginInjector(new ConfigManager(undefined)).provide(CLIENT_TOKEN, client).runWith(() => new MahoganyHomesPlugin());
    await plugin.start();
    plugin.onChatMessage(new ChatMessage(ChatMessageType.PUBLICCHAT, "Someone", assignment, null));
    assert.equal(plugin.widgetOverlay.signature(), "");
    plugin.onChatMessage(new ChatMessage(ChatMessageType.GAMEMESSAGE, "", assignment, null));
    assert.match(plugin.widgetOverlay.signature(), /Adept contract · Bob/);
    assert.match(plugin.widgetOverlay.signature(), /Material counts appear at the house/);
    x = 3238;
    plugin.onGameTick();
    assert.match(plugin.widgetOverlay.signature(), /Teak planks needed 4/);
    assert.equal(plugin.locOutlines()[0]?.loc.id, 39981);
    plugin.onChatMessage(new ChatMessage(ChatMessageType.GAMEMESSAGE, "", "Bob seems happy with your work. Talk to him for your reward.", null));
    assert.match(plugin.widgetOverlay.signature(), /Talk to Bob for your reward/);
    plugin.onChatMessage(new ChatMessage(ChatMessageType.GAMEMESSAGE, "", "You have completed 2 contracts with a total of 8 points.", null));
    assert.match(plugin.widgetOverlay.signature(), /Completed 2 · Points at hand-in 8/);
    assert.deepEqual(plugin.locOutlines(), []);
    plugin.onGameStateChanged(new GameStateChanged(GameState.HOPPING));
    assert.equal(plugin.widgetOverlay.signature(), "");
    const reminder = "Amy|You're currently on a Novice Contract. Go see Sarah along the south wall of Varrock. You can get another job once you have furnished her home.";
    plugin.onChatMessage(new ChatMessage(ChatMessageType.DIALOG, "", reminder, null));
    assert.match(plugin.widgetOverlay.signature(), /Novice contract · Sarah/);
    await plugin.stop();
    assert.equal(plugin.widgetOverlay.signature(), "");
}

void test();
