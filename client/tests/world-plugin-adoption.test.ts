import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin, type PluginClass } from "@runelite/client/plugins/Plugin";
import { PluginManager, WORLD_ADOPTABLE_PLUGINS } from "@runelite/client/plugins/PluginManager";
import { handleInboundUi } from "../network/serverConnection/handlers/inboundUi";

// A world can ask for a hub plugin (docs/real-weather.md): PluginManager.adoptForWorld switches it
// on for a player who has made no choice about it, and never for one who has. Only plugins on the
// client's own list (WORLD_ADOPTABLE_PLUGINS) can be asked for; the tests of the mechanics pass a
// list of their own, and the tests of the server's row use the real one.

let serial = 0;
/** A hub plugin of its own key, with a manager that has it listed and nothing saved about it. */
function hub(prepare?: (config: ConfigManager, key: string) => void, key = `adopt${serial++}`) {
    let downloads = 0;
    class Implementation extends Plugin {
        static descriptor = { name: "World pilot", configKey: key, enabledByDefault: false };
    }
    class Listing extends Plugin {
        static descriptor = Implementation.descriptor;
        static load = async (): Promise<PluginClass> => { downloads++; return Implementation; };
    }
    const bus = new EventBus();
    const config = new ConfigManager(bus);
    config.unsetConfiguration("pluginHub", key);
    config.unsetConfiguration("runelite", key);
    prepare?.(config, key);
    const manager = new PluginManager(bus, config);
    manager.loadCorePlugins([Listing]);
    /** Asks as a world would, for a client whose list is this plugin alone. */
    const adopt = () => manager.adoptForWorld(key, new Set([key]));
    return { key, manager, config, Listing, adopt, downloads: () => downloads };
}

test("a player with no saved choice gets the plugin installed and switched on", async () => {
    const { manager, Listing, adopt, downloads } = hub();
    assert.equal(manager.isInstalled(Listing), false);
    await adopt();
    assert.equal(manager.isInstalled(Listing), true);
    assert.equal(manager.isEnabled(Listing), true);
    assert.equal(downloads(), 1);
    // Asked again (every login sends the row): nothing more happens.
    await adopt();
    assert.equal(downloads(), 1);
    assert.equal(manager.isEnabled(Listing), true);
});

test("a player who switched the plugin off keeps it off", async () => {
    const { manager, Listing, adopt } = hub();
    await manager.install(Listing);
    await manager.setPluginEnabled(Listing, false);
    await adopt();
    assert.equal(manager.isInstalled(Listing), true);
    assert.equal(manager.isEnabled(Listing), false);
});

test("a player who was adopted and then switched it off is not adopted again", async () => {
    const { manager, Listing, adopt } = hub();
    await adopt();
    await manager.setPluginEnabled(Listing, false);
    await adopt();
    assert.equal(manager.isEnabled(Listing), false);
});

test("a player who removed the plugin keeps it removed", async () => {
    const { manager, Listing, adopt, downloads } = hub();
    await manager.install(Listing);
    await manager.remove(Listing);
    const before = downloads();
    await adopt();
    assert.equal(manager.isInstalled(Listing), false);
    assert.equal(manager.isEnabled(Listing), false);
    assert.equal(downloads(), before);
});

test("a choice saved under the legacy runelite keys is left alone", async () => {
    for (const legacy of ["true", "false", "removed"]) {
        const { manager, Listing, adopt } = hub((config, k) => config.setConfiguration("runelite", k, legacy));
        const installed = manager.isInstalled(Listing), enabled = manager.isEnabled(Listing);
        assert.equal(installed, legacy !== "removed", legacy);
        assert.equal(enabled, legacy === "true", legacy);
        await adopt();
        assert.equal(manager.isInstalled(Listing), installed, legacy);
        assert.equal(manager.isEnabled(Listing), enabled, legacy);
    }
});

test("a key that is not a hub plugin is ignored", async () => {
    class Core extends Plugin {
        static descriptor = { name: "Core pilot", configKey: `core${serial++}`, enabledByDefault: false };
    }
    const bus = new EventBus();
    const manager = new PluginManager(bus, new ConfigManager(bus));
    manager.loadCorePlugins([Core]);
    await manager.adoptForWorld(Core.descriptor.configKey, new Set([Core.descriptor.configKey]));
    assert.equal(manager.isEnabled(Core), false);
    await manager.adoptForWorld("no-such-plugin", new Set(["no-such-plugin"]));
});

test("a world cannot have a plugin adopted that is not on the client's list", async () => {
    assert.deepEqual([...WORLD_ADOPTABLE_PLUGINS], ["realweatherplugin"]);
    const { key, manager, Listing, downloads } = hub(undefined, "other");
    await manager.adoptForWorld(key);
    assert.equal(manager.isInstalled(Listing), false);
    assert.equal(manager.isEnabled(Listing), false);
    assert.equal(downloads(), 0);
    await manager.adoptForWorld(key, new Set());
    assert.equal(manager.isInstalled(Listing), false);
});

/** The server's row, as the client receives it. */
function send(row: unknown): void {
    handleInboundUi({ type: "gamemode_data", payload: { gamemodeId: "server", datasets: [{ key: "worldWeather", rows: [row] }] } });
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test("the worldWeather row sets the client's world weather and adopts the plugin it names", async (t) => {
    const g = globalThis as { __osrsClient?: unknown };
    t.after(() => { delete g.__osrsClient; });

    // No client yet: nothing to set, nothing thrown.
    send({ plugin: "anything", shared: true, preset: "Rain" });

    // A world that leaves the weather alone: nothing kept, nobody adopted.
    const off = hub(undefined, "realweatherplugin");
    const client: { worldWeather?: unknown; runeLite: { pluginManager: PluginManager } } = { runeLite: { pluginManager: off.manager } };
    g.__osrsClient = client;
    send({ plugin: off.key, shared: false, preset: "Automatic" });
    await settle();
    assert.equal(client.worldWeather, undefined);
    assert.equal(off.manager.isInstalled(off.Listing), false);

    // A world that shares its weather: kept for the plugin to read, and the plugin switched on.
    send({ plugin: off.key, shared: true, preset: "Blizzard" });
    await settle();
    assert.deepEqual(client.worldWeather, { shared: true, preset: "Blizzard" });
    assert.equal(off.manager.isEnabled(off.Listing), true);

    // The world stops sharing: cleared, and the plugin is left as the player has it.
    send({ plugin: off.key, shared: false, preset: "Automatic" });
    assert.equal(client.worldWeather, undefined);
    assert.equal(off.manager.isEnabled(off.Listing), true);

    // A preset that is not a string is the forecast; a row that names no plugin adopts nobody.
    const unnamed = hub(undefined, "realweatherplugin");
    client.runeLite = { pluginManager: unnamed.manager };
    send({ shared: true, preset: 7 });
    await settle();
    assert.deepEqual(client.worldWeather, { shared: true, preset: "Automatic" });
    assert.equal(unnamed.manager.isInstalled(unnamed.Listing), false);

    // A player who removed the plugin is not adopted by the row either.
    await unnamed.manager.install(unnamed.Listing);
    await unnamed.manager.remove(unnamed.Listing);
    send({ plugin: unnamed.key, shared: true, preset: "Rain" });
    await settle();
    assert.equal(unnamed.manager.isInstalled(unnamed.Listing), false);
});

test("a world that names another hub plugin gets its weather kept and nothing installed", async (t) => {
    const g = globalThis as { __osrsClient?: unknown };
    t.after(() => { delete g.__osrsClient; });
    const other = hub(undefined, "other");
    const client: { worldWeather?: unknown; runeLite: { pluginManager: PluginManager } } = { runeLite: { pluginManager: other.manager } };
    g.__osrsClient = client;
    send({ plugin: "other", shared: true, preset: "Rain" });
    await settle();
    assert.deepEqual(client.worldWeather, { shared: true, preset: "Rain" });
    assert.equal(other.manager.isInstalled(other.Listing), false);
    assert.equal(other.manager.isEnabled(other.Listing), false);
    assert.equal(other.downloads(), 0);
});
