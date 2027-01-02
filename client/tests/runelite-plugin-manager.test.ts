import { strict as assert } from "node:assert";

import { ServerContentPlugin } from "../content/Plugins";
import { buttons } from "../content/Buttons";
import { CLIENT_TOKEN } from "@runelite/client/plugins/PluginInjector";
import { ClientTick, FocusChanged, PluginChanged } from "@runelite/api/events";
import type { ConfigStorage } from "@runelite/client/config/ConfigStorage";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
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

    class RequiredPlugin extends Plugin {
        static descriptor = { name: "Required", configKey: "requiredplugin", toggleable: false };
    }

    class RendererPlugin extends Plugin {
        static descriptor = { name: "Renderer", configKey: "rendererplugin", enabledByDefault: false };
        static requiresRendererInit = true;
        static load = async () => RendererPlugin;
    }

    const storage = new MemoryStorage();
    const bus = new EventBus();
    const configManager = new ConfigManager(bus, storage);
    const manager = new PluginManager(bus, configManager);
    let filter: any;
    const game = { inputManager: { addInputFilter(run: any) { filter = run; return () => { filter = undefined; }; } } };
    manager.getInjector().provide(CLIENT_TOKEN, game);
    manager.loadCorePlugins([ServerContentPlugin]);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(typeof filter, "function");
    buttons.pointer().x = 44;
    bus.post(new FocusChanged(false));
    assert.equal(buttons.pointer().x, -1);
    await manager.getPlugin(ServerContentPlugin)!.stop();
    assert.equal(filter, undefined);
    const pluginChanges: boolean[] = [];
    bus.subscribe(PluginChanged, (event) => pluginChanges.push(event.isEnabled()));

    manager.loadCorePlugins([TestPluginA, TestPluginB, FailingPlugin, RequiredPlugin, RendererPlugin]);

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

    assert.deepEqual([pluginA, pluginB].map((plugin) => [manager.isPluginEnabled(plugin), manager.isPluginActive(plugin)]), [[false, false], [true, true]]);
    const failing = manager.getPlugin(FailingPlugin)!;
    assert.deepEqual([manager.isPluginEnabled(failing), manager.isPluginActive(failing)], [true, false], "switched on, but it didn't start");

    // A plugin stops and starts another without the plugin list showing it.
    let running = ["Test B"];
    const unsubscribe = manager.subscribe(() => running = manager.getPlugins().filter((plugin) => plugin.isStarted()).map((plugin) => plugin.getName()));
    assert.deepEqual([await manager.stopPlugin(pluginB), await manager.stopPlugin(pluginB)], [true, false]);
    assert.ok(!running.includes("Test B"), "the engine is told, so its hooks stop too");
    assert.deepEqual(pluginChanges, [false, true, false]);
    assert.deepEqual([manager.isPluginEnabled(pluginB), manager.isPluginActive(pluginB)], [true, false]);
    assert.deepEqual([await manager.startPlugin(pluginB), await manager.startPlugin(pluginB)], [true, false]);
    assert.equal(manager.isPluginActive(pluginB), true);
    assert.deepEqual([await manager.startPlugin(pluginA), await manager.startPlugin(failing)], [false, false], "one that is off, and one that fails");
    assert.deepEqual([manager.isPluginActive(pluginA), pluginChanges], [false, [false, true, false, true]]);
    assert.ok(running.includes("Test B"));
    unsubscribe();
    assert.deepEqual([await manager.stopPlugin(manager.getPlugin(RequiredPlugin)!), manager.getPlugin(RequiredPlugin)!.isStarted()], [false, true], "one that can't be switched off");
    void manager.setPluginEnabled(RendererPlugin, true);
    assert.deepEqual([await manager.startPlugin(manager.getPlugin(RendererPlugin)!), manager.needsReload(RendererPlugin)], [false, true], "one that waits for a reload");

    // Switched on and started at once, while it still has to download.
    let loaded: (() => void) | undefined;
    class DownloadedPlugin extends Plugin { static descriptor = { name: "Downloaded", configKey: "downloaded" }; }
    const entry: any = class extends Plugin {
        static descriptor = { name: "Downloaded", configKey: "downloaded", enabledByDefault: false };
        static load = async () => { await new Promise<void>((resolve) => loaded = resolve); return DownloadedPlugin; };
    };
    manager.loadCorePlugins([entry]);
    pluginChanges.length = 0;
    const switched = manager.setPluginEnabled(entry, true);
    const started = manager.startPlugin(manager.getPlugin(entry)!);
    while (!loaded) await new Promise((resolve) => setTimeout(resolve, 0));
    loaded();
    await new Promise((resolve) => setTimeout(resolve, 0));
    loaded();
    await switched;
    assert.deepEqual([await started, pluginChanges], [true, [true]], "told once");

    assert.equal(manager.getState(FailingPlugin), "failed");
    assert.equal(manager.getFailure(FailingPlugin), "nope");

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

    console.log("runelite plugin manager tests passed");
}

void main();
