import "./register-render-assets";
import { strict as assert } from "node:assert";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { CLIENT_TOKEN } from "@runelite/client/plugins/PluginInjector";
import { SailingPlugin } from "../game/plugins/sailing/SailingPlugin";

const bus = new EventBus();
const config = new ConfigManager(bus);
const injector = new PluginManager(bus, config).getInjector();
const position = { x: 12800, z: 12800, orientation: 1024 };
const bits = new Map([[19181, 80], [19177, 100]]);
let view = 0;
injector.provide(CLIENT_TOKEN, {
    playerEcs: { getIndexForServerId: () => 0, getWorldViewId: () => view },
    worldViewManager: { getWorldEntity: () => ({ hasPosition: true, pathSteps: [{ position }] }) },
    varManager: { getVarbit: (id: number) => bits.get(id) ?? 0 },
});
const plugin = injector.runWith(() => new SailingPlugin());
plugin.onGameTick();
position.z += 256;
plugin.onChatMessage({ getType: () => ChatMessageType.SPAM, getMessage: () => "You feel a gust of wind." } as any);
plugin.onGameTick();
assert.match(plugin.widgetOverlay.signature(), /N +2.0 tiles\/tick +80\/100 HP +Trim sails!/);
for (let i = 0; i < 14; i++) plugin.onGameTick();
assert.doesNotMatch(plugin.widgetOverlay.signature(), /Trim/);
config.setConfigValue(SailingPlugin.config, "cargo", true);
const entries = [{ option: "Walk here" }, { option: "Open", target: "<col=fff>Cargo hold</col>" }];
const world = { surface: "world", menu: true } as const;
assert.equal(plugin.transformMenuEntries(entries, world)[0].option, "Open");
bits.set(18410, 1);
assert.deepEqual(plugin.transformMenuEntries(entries, world), entries);
let count = 0;
const map = {
    worldToScreen: (x: number, y: number) => x === 3030 && y === 3198 ? { x: 10, y: 10 } : undefined,
    bounds: { x: 0, y: 0, w: 30, h: 30 }, renderer: { drawRect: () => count++ },
};
plugin.drawWorldMap(map as any);
assert.equal(count, 1);
bits.set(18574, 1);
plugin.drawWorldMap(map as any);
assert.equal(count, 1);
view = -1;
plugin.onGameTick();
assert.equal(plugin.widgetOverlay.signature(), "");
