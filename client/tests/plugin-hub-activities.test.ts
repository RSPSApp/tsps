import "./register-render-assets";
import { strict as assert } from "node:assert";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { HUB_PLUGINS } from "@runelite/client/plugins/hub";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { CLIENT_TOKEN } from "@runelite/client/plugins/PluginInjector";

async function main() {
    Object.assign(globalThis, { self: globalThis });
    const bus = new EventBus();
    const manager = new PluginManager(bus, new ConfigManager(bus));
    manager.getInjector().provide(CLIENT_TOKEN, {
        isLoggedIn: () => false,
        getLocalPlayer: () => undefined,
        varManager: { getVarbit: () => 0, getVarp: () => 0 },
        playerEcs: { getIndexForServerId: () => undefined },
        npcEcs: { getServerLinkedEcsIds: () => [] },
    });
    const names = ["Sailing", "Guardians of the Rift Helper", "Tombs of Amascut", "The Gauntlet",
        "Zulrah Plugin", "Mahogany Homes", "Tempoross", "Easy Giants' Foundry", "Mastering Mixology", "Wilderness Player Alarm"];
    for (const name of names) {
        const listing = HUB_PLUGINS.find(p => p.descriptor.name === name);
        assert.ok(listing, name);
        manager.loadCorePlugins([listing]);
        assert.equal(manager.isInstalled(listing), false, name);
        await manager.install(listing);
        assert.equal(manager.isInstalled(listing), true, name);
        assert.equal(manager.isEnabled(listing), false, name);
        assert.equal(await manager.loadSettings(listing), true, name);
        const implementation = await listing.load!();
        assert.equal(implementation.descriptor.configKey, listing.descriptor.configKey, name);
        await manager.setPluginEnabled(listing, true);
        assert.equal(manager.getPlugin(listing)?.isStarted(), true, name);
        await manager.remove(listing);
        assert.equal(manager.isInstalled(listing), false, name);
        assert.equal(manager.getPlugin(listing)?.isStarted(), false, name);
    }
}
void main();
