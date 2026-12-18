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
import { HUB_PLUGINS } from "@runelite/client/plugins/hub";
import { Camera, ProjectionType } from "../game/Camera";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { PluginListPanel } from "@runelite/client/ui/plugin/PluginListPanel";
import { PluginListItem } from "@runelite/client/ui/plugin/PluginListItem";

async function main(): Promise<void> {
    const bus = new EventBus();
    const config = new ConfigManager(bus);
    const manager = new PluginManager(bus, config);
    const defaults = new ConfigManager();
    const fresh = new PluginManager(new EventBus(), defaults);
    const on = ["Gameframe 317", "Ground Markers", "NPC Indicators", "Clue Scroll"];
    const off = ["Menu Entry Swapper", "GPU", "117 HD", "Tile Indicators", "Ground Items", "Anti-Drag", "Entity Hider", "Idle Notifier"];
    assert.deepEqual(HUB_PLUGINS.filter(entry => fresh.isInstalled(entry)).map(entry => entry.descriptor.name).sort(),
        [...on, ...off].sort());
    assert.deepEqual(HUB_PLUGINS.filter(entry => entry.descriptor.enabledByDefault).map(entry => entry.descriptor.name).sort(), on.sort());
    assert.deepEqual(defaults.getConfigurationKeys("runelite."), [], "no first-run writes");
    // No engine in this test. Keep saved switches off while rendering the full list.
    for (const entry of HUB_PLUGINS) {
        if (entry.descriptor.enabledByDefault) defaults.setConfiguration("runelite", fresh.keyOf(entry), false);
    }
    fresh.loadCorePlugins(HUB_PLUGINS);
    assert.ok(HUB_PLUGINS.length >= 72);
    assert.equal(new Set(HUB_PLUGINS.map(entry => fresh.keyOf(entry))).size, HUB_PLUGINS.length);
    for (const entry of HUB_PLUGINS) {
        assert.equal(typeof entry.load, "function", entry.descriptor.name);
        assert.equal(fresh.isInstalled(entry), entry.installedByDefault, entry.descriptor.name);
        assert.equal(fresh.getState(entry), "disabled", entry.descriptor.name);
    }
    const { window } = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
    Object.assign(globalThis, { window, document: window.document });
    function panelHtml(pluginManager: PluginManager, configManager: ConfigManager, hub = false) {
        const container = window.document.getElementById("root")!;
        const root = createRoot(container);
        flushSync(() => root.render(createElement(PluginListPanel, { pluginManager, configManager })));
        const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        assert.deepEqual(Array.from(tabs, t => t.getAttribute("aria-label")), ["All plugins", "Plugin hub"]);
        if (hub) flushSync(() => tabs[1].click());
        assert.equal(tabs[Number(hub)].getAttribute("aria-selected"), "true");
        if (pluginManager === fresh) {
            const dots = container.querySelector<HTMLButtonElement>('[aria-label="Plugin categories"]')!;
            flushSync(() => dots.click());
            const options = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
            const categories = options.map(option => option.textContent);
            assert.equal(categories.includes("Camera"), hub);
            assert.equal(categories.filter(name => name === "Items").length, 1);
            flushSync(() => options.find(option => option.textContent === "Items")!.click());
            const input = container.querySelector("input")!;
            assert.equal(input.value, "Items");
            assert.equal(input.selectionStart, 0);
            assert.equal(input.selectionEnd, 5);
            assert.equal(container.querySelector('[role="menu"]'), null);
            assert.ok(container.textContent!.includes("Ground Items"));
            assert.ok(!container.textContent!.includes("117 HD"));
            flushSync(() => container.querySelector<HTMLButtonElement>('[aria-label="Clear search"]')!.click());
            assert.equal(input.value, "");
            assert.ok(container.querySelector('[aria-label="Plugin categories"]'));
        }
        const html = container.innerHTML;
        root.unmount();
        return html;
    }
    const catalogue = panelHtml(fresh, defaults, true);
    assert.doesNotMatch(catalogue, /<dialog|Filter plugins/);
    assert.ok(catalogue.indexOf("Remove Ground Markers") < catalogue.indexOf("Install Sailing"));
    assert.match(catalogue, /117 HD help/);
    assert.equal((catalogue.match(/<article/g) ?? []).length, HUB_PLUGINS.length);
    assert.match(catalogue, /raw\.githubusercontent\.com\/RSPSApp\/tsps-client-plugins\/[a-f0-9]{40}\/plugins\/hd\/icon.png/);
    assert.match(catalogue, /\/missingicon.png/);
    assert.match(catalogue, /Remove Ground Markers/);
    assert.match(panelHtml(fresh, defaults), /Enable Anti-Drag/);
    const starter = HUB_PLUGINS.find(entry => entry.descriptor.name === "Ground Markers")!;
    await fresh.remove(starter);
    const restart = new PluginManager(new EventBus(), defaults);
    restart.loadCorePlugins([starter]);
    assert.equal(restart.isInstalled(starter), false);
    assert.equal(restart.isEnabled(starter), false);
    await restart.install(starter);
    assert.equal(restart.isInstalled(starter), true);
    assert.equal(restart.isEnabled(starter), false);
    assert.match(catalogue, /aria-label="Plugin categories"/);
    assert.equal(new Set(HUB_PLUGINS.flatMap(entry => entry.descriptor.tags ?? [])).size, 13);
    assert.doesNotMatch(catalogue, /<select/);
    assert.deepEqual(HUB_PLUGINS.find(entry => entry.descriptor.configKey === "cameraplugin")?.descriptor.tags,
        ["Camera", "Controls"]);
    const graphics = HUB_PLUGINS.find(entry => entry.descriptor.configKey === "hdplugin")!;
    await fresh.setPluginEnabled(graphics, true);
    assert.equal(fresh.needsReload(graphics), true, "HD needs graphics pipelines on first enable");
    assert.equal(fresh.getPlugin(graphics)?.isStarted(), false);
    await fresh.remove(graphics);
    assert.equal(restart.isInstalled(graphics), false, "removing default HD persists");
    assert.equal(fresh.needsReload(graphics), false);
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

    // A fresh client restores the same runelite key, without first enabling the placeholder.
    config.setConfiguration("runelite", "pilot", "true");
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
    const listing = HUB_PLUGINS.find(entry => entry.descriptor.configKey === "isometriccamera")!;
    assert.ok(listing.load);
    const camera = new Camera(3200, -5, 3200, 0, 0);
    const clientPlugins = new ClientPluginManager();
    manager.getInjector().provide(CLIENT_TOKEN, {
        camera, clientPlugins, followPlayerCamera: true, isLoggedIn: () => true, renderDistance: 25,
    });
    manager.loadCorePlugins([listing]);
    assert.equal(manager.isEnabled(listing), false);
    await manager.setPluginEnabled(listing, true);
    clientPlugins.add(manager.getPlugin(listing)!);
    const follow = () => clientPlugins.handleCameraFollow({ camera, playerX: 3200, playerY: -1, playerZ: 3200 });
    assert.equal(follow(), true);
    assert.equal(camera.projectionType, ProjectionType.ORTHO);
    await manager.remove(listing);
    assert.equal(manager.isInstalled(listing), false);
    assert.equal(follow(), false, "disabled camera yields to normal follow");
    assert.equal(camera.projectionType, ProjectionType.PERSPECTIVE);
    assert.equal(camera.getViewPitchOverride(), undefined);
    await manager.install(listing);
    assert.equal(manager.isEnabled(listing), false);
    await manager.setPluginEnabled(listing, true);
    assert.equal(follow(), true, "the attached camera works again without a second registration");
    await manager.setPluginEnabled(listing, false);
    console.log("plugin hub: ok");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
