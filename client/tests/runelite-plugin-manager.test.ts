import { strict as assert } from "node:assert";

import { ClientTick, PluginChanged } from "@runelite/api/events";
import type { ConfigStorage } from "@runelite/client/config/ConfigStorage";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { ItemStatsPlugin } from "../game/plugins/itemstats/ItemStatsPlugin";

class MemoryStorage implements ConfigStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string): string | null {
        return this.values.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
        this.values.set(key, value);
    }
    removeItem(key: string): void {
        this.values.delete(key);
    }
    key(index: number): string | null {
        return [...this.values.keys()][index] ?? null;
    }
    get length(): number {
        return this.values.size;
    }
}

async function main(): Promise<void> {
    const events: string[] = [];

    class TestItemStatsPlugin extends ItemStatsPlugin {
        static descriptor = ItemStatsPlugin.descriptor;

        constructor() {
            super({} as any);
        }
    }

    class TestPluginA extends Plugin {
        static descriptor = {
            name: "Test A",
            configKey: "testplugina",
        };
        protected async startUp(): Promise<void> {
            events.push("a:start");
        }
        protected async shutDown(): Promise<void> {
            events.push("a:stop");
        }
    }

    class TestPluginB extends Plugin {
        static descriptor = {
            name: "Test B",
            configKey: "testpluginb",
            enabledByDefault: false,
        };
    }

    class FailingPlugin extends Plugin {
        static descriptor = { name: "Failing", configKey: "failingplugin" };
        protected async startUp(): Promise<void> {
            throw new Error("nope");
        }
    }

    const storage = new MemoryStorage();
    const bus = new EventBus();
    const configManager = new ConfigManager(bus, storage);
    const manager = new PluginManager(bus, configManager);
    const pluginChanges: boolean[] = [];
    bus.subscribe(PluginChanged, (event) => pluginChanges.push(event.isEnabled()));

    manager.loadCorePlugins([TestPluginA, TestPluginB, FailingPlugin]);

    const pluginA = manager.getPlugin(TestPluginA)!;
    const pluginB = manager.getPlugin(TestPluginB)!;
    assert.equal(manager.isEnabled(TestPluginA), true, "enabled by default");
    assert.equal(manager.isEnabled(TestPluginB), false, "descriptor can opt out");
    assert.deepEqual(events, ["a:start"], "only enabled plugins start");

    assert.equal(manager.getConfigDescriptor(TestPluginA), undefined);

    await manager.setPluginEnabled(TestPluginA, false);
    assert.deepEqual(events, ["a:start", "a:stop"]);
    assert.equal(configManager.getConfiguration("runelite", "testplugina"), "false");
    assert.equal(manager.getState(TestPluginA), "disabled");

    // A fresh manager over the same storage restores the toggle.
    const second = new PluginManager(new EventBus(), new ConfigManager(new EventBus(), storage));
    second.loadCorePlugins([TestPluginA]);
    assert.equal(second.isEnabled(TestPluginA), false, "enabled state persists under runelite.<key>");

    await manager.setPluginEnabled(pluginB, true);
    assert.equal(manager.getState(pluginB), "enabled");
    assert.deepEqual(pluginChanges, [false, true], "PluginChanged posts on toggles");

    assert.equal(manager.getState(FailingPlugin), "failed");
    assert.equal(manager.getFailure(FailingPlugin), "nope");

    let assetsReady = false;
    class RequiresPack extends Plugin {
        static descriptor = { name: "Requires pack", configKey: "requirespack", requiresAssets: true, assetsReady: () => assetsReady };
    }
    const packConfig = new ConfigManager(undefined, new MemoryStorage());
    packConfig.setConfiguration("runelite", "requirespack", true);
    const packManager = new PluginManager(new EventBus(), packConfig);
    packManager.loadCorePlugins([RequiresPack]);
    assert.equal(packManager.isEnabled(RequiresPack), false, "a saved enablement cannot start a plugin without its required pack");
    await packManager.setPluginEnabled(RequiresPack, true);
    assert.equal(packManager.getPlugin(RequiresPack)?.isStarted(), false);
    assetsReady = true;
    await packManager.setPluginEnabled(RequiresPack, true);
    assert.equal(packManager.getPlugin(RequiresPack)?.isStarted(), true);

    const itemStatsStorage = new MemoryStorage();
    const itemStatsBus = new EventBus();
    const itemStatsConfig = new ConfigManager(itemStatsBus, itemStatsStorage);
    const itemStatsManager = new PluginManager(itemStatsBus, itemStatsConfig);
    itemStatsManager.loadCorePlugins([TestItemStatsPlugin]);
    assert.equal(itemStatsManager.isEnabled(TestItemStatsPlugin), true, "Item Stats is enabled for new profiles");
    await itemStatsManager.setPluginEnabled(TestItemStatsPlugin, false);
    assert.equal(itemStatsManager.isEnabled(TestItemStatsPlugin), false, "Item Stats can be disabled");
    await itemStatsManager.setPluginEnabled(TestItemStatsPlugin, true);
    assert.equal(itemStatsManager.isEnabled(TestItemStatsPlugin), true, "Item Stats can be enabled again");
    await itemStatsManager.setPluginEnabled(TestItemStatsPlugin, false);

    const optedInStorage = new MemoryStorage();
    const optedInBus = new EventBus();
    const optedInConfig = new ConfigManager(optedInBus, optedInStorage);
    optedInConfig.setConfiguration("runelite", "itemstatsplugin", "true");
    const optedInManager = new PluginManager(optedInBus, optedInConfig);
    optedInManager.loadCorePlugins([TestItemStatsPlugin]);
    assert.equal(optedInManager.isEnabled(TestItemStatsPlugin), true, "an existing enabled preference stays enabled");

    const pendingStarts: Array<() => void> = [];
    let ticks = 0;
    class SlowPlugin extends Plugin {
        static descriptor = { name: "Slow", enabledByDefault: false };
        protected async startUp(): Promise<void> {
            await new Promise<void>(resolve => pendingStarts.push(resolve));
        }
        onClientTick(): void { ticks++; }
    }
    manager.loadCorePlugins([SlowPlugin]);
    const firstEnable = manager.setPluginEnabled(SlowPlugin, true);
    await manager.setPluginEnabled(SlowPlugin, false);
    const secondEnable = manager.setPluginEnabled(SlowPlugin, true);
    pendingStarts[0]();
    await firstEnable;
    bus.post(new ClientTick());
    assert.equal(ticks, 0, "a cancelled startup must not register events during a later enable");
    pendingStarts[1]();
    await secondEnable;
    bus.post(new ClientTick());
    assert.equal(ticks, 1, "only the current startup registers events");
    await manager.setPluginEnabled(SlowPlugin, false);
    bus.post(new ClientTick());
    assert.equal(ticks, 1, "disable removes all event handlers");

    class RendererA extends Plugin {
        static descriptor = { name: "Renderer A", configKey: "renderera", enabledByDefault: false };
    }
    class RendererB extends Plugin {
        static descriptor = { name: "Renderer B", configKey: "rendererb", enabledByDefault: false, conflicts: ["Renderer A"] };
    }
    manager.loadCorePlugins([RendererA, RendererB]);
    await manager.setPluginEnabled(RendererA, true);
    await manager.setPluginEnabled(RendererB, true);
    assert.equal(manager.isEnabled(RendererA), false, "one-sided conflicts stop the previous renderer");
    assert.equal(manager.isEnabled(RendererB), true);
    await manager.setPluginEnabled(RendererA, true);
    assert.equal(manager.isEnabled(RendererB), false, "conflicts are symmetric when switching back");
    configManager.setConfiguration("runelite", "renderera", "true");
    configManager.setConfiguration("runelite", "rendererb", "true");
    const restored = new PluginManager(new EventBus(), configManager);
    restored.loadCorePlugins([RendererA, RendererB]);
    assert.equal(restored.isEnabled(RendererA), false, "stale simultaneous preferences resolve before renderer startup");
    assert.equal(restored.getPlugin(RendererA)!.isStarted(), false);
    assert.equal(restored.isEnabled(RendererB), true);

    console.log("runelite plugin manager tests passed");
}

void main();
