import "./browser-self";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { CLIENT_TOKEN, PluginInjector } from "../runelite/client/plugins/PluginInjector";
import { pluginAssetStore, type ResolvedPluginAssets } from "../game/plugins/assets/PluginAssetStore";
import type { LoadedCache } from "../game/Caches";
import { HdpsPlugin } from "../game/plugins/hdps/src/HdpsPlugin";

test("asset category changes refresh the selected cache and live renderer without a page reload", async () => {
    const configs = new ConfigManager(undefined);
    const events: string[] = [];
    const client = { loginState: {}, async refreshVisualAssets() { events.push("refresh"); } };
    const plugin = new PluginInjector(configs).provide(ConfigManager, configs).provide(CLIENT_TOKEN, client).runWith(() => new HdpsPlugin());
    plugin.setEnabledState(true);
    const cache = {};
    Object.assign(plugin, { assetCache: cache, assetSignal: new AbortController().signal });
    plugin.prepareCache = async received => { assert.equal(received, cache); events.push("select"); };
    for (const key of ["npcModels", "playerModels", "worldModels", "itemIcons", "textures", "terrain", "replacementAnimations"]) {
        events.length = 0;
        plugin.onConfigChanged({ getGroup: () => "hdps", getKey: () => key } as any);
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.deepEqual(events, ["select", "refresh"], `${key} must update worker/runtime assets immediately`);
    }
});

test("rapid category changes apply the newest selection after an in-flight rebuild", async () => {
    const configs = new ConfigManager(undefined), events: string[] = [];
    const client = { loginState: {}, async refreshVisualAssets() { events.push("refresh"); } };
    const plugin = new PluginInjector(configs).provide(ConfigManager, configs).provide(CLIENT_TOKEN, client).runWith(() => new HdpsPlugin());
    plugin.setEnabledState(true);
    Object.assign(plugin, { assetCache: {}, assetSignal: new AbortController().signal });
    let finish = () => {}, first = true;
    plugin.prepareCache = async () => {
        events.push("select");
        if (first) { first = false; await new Promise<void>(resolve => { finish = resolve; }); }
    };
    const changed = (key: string) => plugin.onConfigChanged({ getGroup: () => "hdps", getKey: () => key } as any);
    changed("worldModels"); await new Promise(resolve => setTimeout(resolve, 0));
    changed("playerModels"); changed("npcModels");
    finish(); await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(events, ["select", "refresh", "select", "refresh"], "pending changes coalesce but cannot be lost behind the first selection");
});

test("a failed rebuild does not discard a newer asset selection", async t => {
    const configs = new ConfigManager(undefined), events: string[] = [];
    const firstStarted = Promise.withResolvers<void>();
    const firstRefresh = Promise.withResolvers<void>();
    const client = { loginState: {}, async refreshVisualAssets() {
        events.push("refresh");
        if (events.length === 2) {
            firstStarted.resolve();
            await firstRefresh.promise;
        }
    } };
    const plugin = new PluginInjector(configs).provide(ConfigManager, configs).provide(CLIENT_TOKEN, client).runWith(() => new HdpsPlugin());
    Object.assign(plugin, { assetCache: {}, assetSignal: new AbortController().signal });
    plugin.prepareCache = async () => { events.push("select"); };
    const log = t.mock.method(console, "error", () => {});

    const initial = plugin["requestAssetRefresh"]();
    await firstStarted.promise;
    const pending = plugin["requestAssetRefresh"]();
    firstRefresh.reject(new Error("worker initialization failed"));
    await Promise.all([initial, pending]);

    assert.deepEqual(events, ["select", "refresh", "select", "refresh"]);
    assert.equal(log.mock.callCount(), 1);
});

test("a pending cache mount cannot restore an old pack after HDPS is disabled and enabled again", async t => {
    const configs = new ConfigManager(undefined);
    const vanillaLoading = {};
    const client = { loginState: { loadingPresentation: vanillaLoading }, async refreshVisualAssets() {} };
    const plugin = new PluginInjector(configs).provide(ConfigManager, configs).provide(CLIENT_TOKEN, client).runWith(() => new HdpsPlugin());
    const mountStarted = Promise.withResolvers<void>();
    const finishMount = Promise.withResolvers<unknown>();
    let first = true;
    t.mock.method(pluginAssetStore, "current", async () => {
        if (!first) return undefined;
        first = false;
        return { sha256: "old" } as ResolvedPluginAssets;
    });
    t.mock.method(plugin, "loadAssetPack", () => { mountStarted.resolve(); return finishMount.promise; });
    t.mock.method(console, "error", () => {});
    plugin.setEnabledState(true);
    await plugin.start();
    assert.notEqual(client.loginState.loadingPresentation, vanillaLoading);

    const old = plugin.prepareCache({} as LoadedCache, new AbortController().signal);
    await mountStarted.promise;
    plugin.setEnabledState(false);
    await plugin.stop();
    assert.equal(client.loginState.loadingPresentation, vanillaLoading);
    plugin.setEnabledState(true);
    await plugin.start();

    finishMount.resolve({ identity: "old" });
    await old;
    assert.equal(plugin["assetPack"], undefined);
    plugin.setEnabledState(false);
    await plugin.stop();
});

test("switching to OSRS appearance repaints cached widgets", () => {
    const configs = new ConfigManager(undefined);
    let repaints = 0;
    const client = { loginState: {}, widgetManager: { invalidateAll() { repaints++; } } };
    const plugin = new PluginInjector(configs).provide(ConfigManager, configs).provide(CLIENT_TOKEN, client).runWith(() => new HdpsPlugin());
    plugin.setEnabledState(true);
    plugin["ui"].apply({ id: "2010", name: "2010", sprites: [], widgets: [] });
    assert.ok(plugin.widgetAppearance());

    configs.setConfiguration("hdps", "appearance", "OSRS");
    plugin.onConfigChanged({ getGroup: () => "hdps", getKey: () => "appearance" } as any);

    assert.equal(plugin.widgetAppearance(), undefined);
    assert.equal(repaints, 1);
});

test("vanilla player models and animation smoothing are independent", () => {
    const configs = new ConfigManager(undefined);
    const plugin = new PluginInjector(configs).provide(ConfigManager, configs).provide(CLIENT_TOKEN, { loginState: {} }).runWith(() => new HdpsPlugin());
    plugin.setEnabledState(true);
    assert.equal(plugin.smoothsPlayer(808), true);
    configs.setConfiguration("hdps", "playerModels", "false");
    plugin.onConfigChanged({ getGroup: () => "hdps", getKey: () => "playerModels" } as any);
    assert.equal(plugin.smoothsPlayer(808), true);
    assert.equal(plugin.smoothsNpc(1, 808, false), true);
    assert.equal(plugin.smoothsNpc(8610, 808, false), false, "NPC exclusions remain independent");
    configs.setConfiguration("hdps", "smoothAnimations", "false");
    plugin.onConfigChanged({ getGroup: () => "hdps", getKey: () => "smoothAnimations" } as any);
    assert.equal(plugin.smoothsPlayer(808), false);
    assert.equal(plugin.smoothsNpc(1, 808, false), false);
});
