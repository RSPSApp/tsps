import { strict as assert } from "node:assert";
import { createElement } from "react";
import { JSDOM } from "jsdom";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { flushSync } from "react-dom";
import { ClientTick, PluginChanged } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin, type PluginClass } from "@runelite/client/plugins/Plugin";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { PluginListPanel } from "@runelite/client/ui/plugin/PluginListPanel";
import { PluginListItem } from "@runelite/client/ui/plugin/PluginListItem";

async function main(): Promise<void> {
    const bus = new EventBus();
    const config = new ConfigManager(bus);
    const manager = new PluginManager(bus, config);
    const { window } = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
    Object.assign(globalThis, { window, document: window.document });
    function panelHtml(pluginManager: PluginManager, configManager: ConfigManager, hub = false) {
        const container = window.document.getElementById("root")!;
        const root = createRoot(container);
        flushSync(() => root.render(createElement(PluginListPanel, { pluginManager, configManager })));
        const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        assert.deepEqual(Array.from(tabs, t => t.getAttribute("aria-label")), ["All plugins", "Profiles", "Plugin hub"]);
        if (hub) flushSync(() => tabs[2].click());
        assert.equal(tabs[hub ? 2 : 0].getAttribute("aria-selected"), "true");
        const html = container.innerHTML;
        root.unmount();
        return html;
    }
    let downloads = 0;
    let constructed = 0;
    let ticks = 0;
    let stops = 0;
    let finish!: (plugin: PluginClass) => void;
    let fail!: (error: Error) => void;
    class Listing extends Plugin {
        static descriptor = { name: "Hub pilot", configKey: "pilot", enabledByDefault: false };
        static load = (): Promise<PluginClass> => {
            downloads++;
            return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
        };
    }
    class Implementation extends Plugin {
        static descriptor = Listing.descriptor;
        readonly config = inject(ConfigManager);
        constructor() { super(); constructed++; }
        onClientTick(): void { ticks++; }
        protected async shutDown(): Promise<void> { stops++; }
    }
    const changed: Plugin[] = [];
    bus.subscribe(PluginChanged, event => changed.push(event.getPlugin()));
    class Restored extends Plugin {
        static descriptor = { name: "Restored", configKey: "restored", enabledByDefault: false };
        static load = async () => Restored;
    }
    for (const legacy of ["true", "false", "removed"]) {
        const old = new ConfigManager(bus);
        old.unsetConfiguration("pluginHub", "restored");
        old.setConfiguration("runelite", "restored", legacy);
        const fresh = new PluginManager(bus, old);
        fresh.loadCorePlugins([Restored]);
        assert.equal(fresh.isInstalled(Restored), legacy !== "removed");
        assert.equal(fresh.isEnabled(Restored), legacy === "true");
        assert.equal(old.getConfiguration("pluginHub", "restored"), undefined);
        await fresh.remove(Restored);
        const restart = new PluginManager(bus, old);
        restart.loadCorePlugins([Restored]);
        assert.equal(restart.isInstalled(Restored), false);
        assert.equal(restart.isEnabled(Restored), false);
        assert.equal(old.getConfiguration("runelite", "restored"), legacy);
    }
    config.setConfiguration("runelite", "pilot", "removed");
    manager.loadCorePlugins([Listing]);
    assert.equal(downloads, 0, "discovery does not download code");
    const panel = (hub = false) => panelHtml(manager, config, hub);
    assert.match(panel(true), /Install Hub pilot/);
    assert.doesNotMatch(panel(), /Enable Hub pilot/);
    const install = manager.install(Listing);
    fail(new Error("unavailable"));
    await install;
    assert.equal(manager.isInstalled(Listing), false);
    assert.match(panel(true), /Retry Hub pilot/);
    const retryInstall = manager.install(Listing);
    finish(Implementation);
    await retryInstall;
    assert.equal(manager.isInstalled(Listing), true);
    assert.equal(manager.isEnabled(Listing), false);
    assert.equal(constructed, 0, "install downloads without starting the plugin");
    assert.match(panel(), /Enable Hub pilot/);
    const reopened = new PluginManager(bus, config);
    reopened.loadCorePlugins([Listing]);
    assert.equal(reopened.isInstalled(Listing), true);
    assert.equal(reopened.isEnabled(Listing), false);
    const installedDownloads = downloads;

    const cancelled = manager.setPluginEnabled(Listing, true);
    assert.equal(manager.getState(Listing), "loading");
    await manager.setPluginEnabled(Listing, false);
    finish(Implementation);
    await cancelled;
    assert.equal(constructed, 0, "disable during download prevents construction and startup");
    assert.equal(manager.getState(Listing), "disabled");
    const enabled = manager.setPluginEnabled(Listing, true);
    await enabled;
    assert.equal(downloads, installedDownloads, "a completed download is reused");
    const plugin = manager.getPlugin(Listing)! as Implementation;
    assert.ok(plugin instanceof Implementation);
    assert.equal(plugin.config, config, "downloaded code uses the existing injector");
    assert.equal(manager.getPluginClass(plugin), Listing);
    assert.equal(changed.at(-1), plugin, "events describe the actual downloaded plugin");
    bus.post(new ClientTick());
    assert.equal(ticks, 1);
    await manager.setPluginEnabled(plugin, false);
    bus.post(new ClientTick());
    assert.equal(ticks, 1, "disabled plugins receive no ticks");
    assert.equal(stops, 1);
    await manager.setPluginEnabled(Listing, true);
    assert.equal(downloads, installedDownloads);
    assert.equal(constructed, 1, "re-enable keeps the same instance and settings");
    await manager.setPluginEnabled(Listing, false);

    // A later hub choice overrides an older removal.
    assert.equal(config.getConfiguration("runelite", "pilot"), "removed");
    config.setConfiguration("pluginHub", "pilot", "true");
    const restored = new PluginManager(bus, config);
    restored.loadCorePlugins([Listing]);
    assert.equal(restored.getState(Listing), "loading");
    fail(new Error("offline"));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(restored.getState(Listing), "failed");
    assert.equal(restored.getFailure(Listing), "offline");
    assert.match(renderToStaticMarkup(createElement(PluginListItem, {
        name: "Hub pilot", failure: "offline", onToggle: () => {},
    })), /Retry/);
    const retry = restored.setPluginEnabled(Listing, true);
    assert.equal(restored.getState(Listing), "loading");
    finish(Implementation);
    await retry;
    assert.equal(restored.getState(Listing), "enabled");
    assert.equal(restored.getFailure(Listing), undefined);
    await restored.setPluginEnabled(Listing, false);

    // A rapid off/on while the request is pending must use one download and one startup.
    const rapid = new PluginManager(bus, config);
    rapid.loadCorePlugins([Listing]);
    const before = downloads;
    const first = rapid.setPluginEnabled(Listing, true);
    await rapid.setPluginEnabled(Listing, false);
    const second = rapid.setPluginEnabled(Listing, true);
    finish(Implementation);
    await Promise.all([first, second]);
    assert.equal(downloads, before + 1);
    const beforeTick = ticks;
    bus.post(new ClientTick());
    assert.equal(ticks, beforeTick + 1, "only the current enable subscribes");
    await rapid.setPluginEnabled(Listing, false);

    let starts = 0;
    class StartupFailure extends Plugin {
        static descriptor = { name: "Startup failure", enabledByDefault: false };
        protected async startUp(): Promise<void> {
            if (++starts === 1) throw new Error("startup unavailable");
        }
    }
    manager.loadCorePlugins([StartupFailure]);
    await manager.setPluginEnabled(StartupFailure, true);
    assert.equal(manager.getState(StartupFailure), "failed");
    assert.equal(manager.getPlugin(StartupFailure)!.isStarted(), false, "failed startup is cleaned up");
    await manager.setPluginEnabled(StartupFailure, true);
    assert.equal(manager.getState(StartupFailure), "enabled", "retry can recover a startup failure too");
    await manager.setPluginEnabled(StartupFailure, false);
    console.log("plugin hub: ok");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
