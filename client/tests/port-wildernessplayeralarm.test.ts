import { strict as assert } from "node:assert";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { CLIENT_TOKEN } from "@runelite/client/plugins/PluginInjector";
import { WildernessPlayerAlarmPlugin } from "../game/plugins/wildernessplayeralarm/WildernessPlayerAlarmPlugin";

async function main() {
    const bus = new EventBus();
    const config = new ConfigManager(bus);
    const injector = new PluginManager(bus, config).getInjector();
    let wild = 0, distance = 1, friend = false, x = 3200;
    injector.provide(CLIENT_TOKEN, {
        isLoggedIn: () => true, transmitCycles: { cycleCntr: 25 },
        varManager: { getVarbit: (id: number) => id === 5963 ? wild : 0 },
        cs2Vm: { context: { get friendList() { return friend ? [{ name: "A B" }] : []; } } },
        playerEcs: {
            getIndexForServerId: () => 0, getAllActiveIndices: () => [0, 1],
            getWorldViewId: () => -1, getIsHidden: () => false, getLevel: () => 0,
            getX: (i: number) => (x + i * distance) * 128, getY: () => 3630 * 128, getName: () => "A_B",
        },
    });
    const plugin = injector.runWith(() => new WildernessPlayerAlarmPlugin());
    await plugin.start();
    const alert = () => { plugin.onGameTick(); return !!plugin.widgetOverlay.signature(); };
    assert.equal(alert(), false);
    wild = 1;
    assert.equal(alert(), true);
    friend = true;
    assert.equal(alert(), false);
    friend = false;
    x = 3133;
    assert.equal(alert(), false, "Ferox safe zone");
    x = 3200;
    config.setConfigValue(WildernessPlayerAlarmPlugin.config, "timeoutToIgnore", 1);
    assert.equal(alert(), true);
    assert.equal(alert(), true);
    assert.equal(alert(), false);
    distance = 16;
    assert.equal(alert(), false);
    distance = 1;
    assert.equal(alert(), true);
    await plugin.stop();
    assert.equal(plugin.widgetOverlay.signature(), "");
}
void main();
