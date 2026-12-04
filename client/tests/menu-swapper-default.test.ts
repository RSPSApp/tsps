import assert from "node:assert/strict";

import { MenuSwapperPlugin } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import * as migrate from "../game/plugins/menuswapper/migrateMenuSwapper";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { EventBus } from "../runelite/client/eventbus/EventBus";
import { PluginManager } from "../runelite/client/plugins/PluginManager";

/**
 * Menu Entry Swapper is off by default, as in RuneLite. It used to be on, and only an explicit
 * on/off choice is stored: a player who saved swaps while it was on by default keeps it on.
 */
function profile(blob?: object, enabled?: string) {
    const values = new Map<string, string>();
    const storage: any = {
        getItem: (k: string) => values.get(k) ?? null,
        setItem: (k: string, v: string) => void values.set(k, v),
        removeItem: (k: string) => void values.delete(k),
        key: (i: number) => [...values.keys()][i] ?? null,
        get length() { return values.size; },
    };
    if (blob) values.set("osrs.plugin.menu_swapper.v1", JSON.stringify(blob));
    const bus = new EventBus();
    const configManager = new ConfigManager(bus, storage);
    if (enabled !== undefined) configManager.setConfiguration("runelite", "menuentryswapper", enabled);
    (migrate as any).keepMenuSwapperForSavedSwaps?.(configManager);
    const manager = new PluginManager(bus, configManager);
    manager.loadCorePlugins([MenuSwapperPlugin]);
    return { on: manager.isEnabled(MenuSwapperPlugin), configManager };
}

const none = { bank: false, trade: false, pickpocket: false, shiftDrop: false };

assert.equal(profile().on, false, "off on a fresh profile");
assert.equal(profile({ enabled: true, presets: none, swaps: {}, shiftSwaps: {} }).on, false, "nothing set up: off");

assert.equal(profile({ presets: none, swaps: { "npc:3010": { option: "Bank", name: "Banker" } }, shiftSwaps: {} }).on, true, "a saved swap keeps it on");
assert.equal(profile({ presets: none, swaps: {}, shiftSwaps: { "item:526": { option: "Drop", name: "Bones" } } }).on, true);
assert.equal(profile({ presets: { ...none, shiftDrop: true }, swaps: {}, shiftSwaps: {} }).on, true, "a preset keeps it on");

assert.equal(profile({ presets: { ...none, bank: true }, swaps: {}, shiftSwaps: {} }, "false").on, false, "a stored choice wins");

// Once only: turning it off afterwards stays off.
{
    const { configManager } = profile({ presets: { ...none, bank: true }, swaps: {}, shiftSwaps: {} });
    configManager.unsetConfiguration("runelite", "menuentryswapper");
    (migrate as any).keepMenuSwapperForSavedSwaps(configManager);
    assert.equal(configManager.getConfiguration("runelite", "menuentryswapper"), undefined);
}
assert.doesNotThrow(() => profile("not an object" as any));

console.log("menu-swapper-default: ok");
