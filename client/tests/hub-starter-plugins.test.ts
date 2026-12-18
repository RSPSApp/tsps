import assert from "node:assert/strict";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { CLIENT_TOKEN } from "@runelite/client/plugins/PluginInjector";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { HUB_PLUGINS } from "@runelite/client/plugins/hub";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { AntiDragPlugin } from "../game/plugins/antidrag/AntiDragPlugin";
import { EntityHiderPlugin } from "../game/plugins/entityhider/EntityHiderPlugin";
import { shouldRenderNpcFromMap, shouldRenderPlayerIndex } from "../render/render/tick2";

async function main(): Promise<void> {
    const bus = new EventBus();
    const config = new ConfigManager(bus);
    const manager = new PluginManager(bus, config);
    const clientPlugins = new ClientPluginManager();
    const osrsClient = {
        clientPlugins, controlledPlayerServerId: 42,
        playerEcs: { getIndexForServerId: (id: number) => id === 42 ? 1 : undefined, getIsHidden: () => false },
    };
    const host = { osrsClient, isPlayerSceneTileMarkerCandidate: () => false } as any;
    manager.getInjector().provide(CLIENT_TOKEN, osrsClient);
    const anti = HUB_PLUGINS.find(p => p.descriptor.name === "Anti-Drag")!;
    const hider = HUB_PLUGINS.find(p => p.descriptor.name === "Entity Hider")!;
    manager.loadCorePlugins([anti, hider]);
    manager.subscribe(() => clientPlugins.replace(manager.getPlugins().filter(p => p.isStarted())));
    assert.equal(clientPlugins.itemDragDelay([]), 0);
    await manager.setPluginEnabled(anti, true);
    assert.equal(clientPlugins.itemDragDelay([]), 15);
    config.setConfigValue(AntiDragPlugin.config, "delay", 20);
    config.setConfigValue(AntiDragPlugin.config, "bypass", 81);
    assert.equal(clientPlugins.itemDragDelay([]), 20);
    assert.equal(clientPlugins.itemDragDelay([81]), 0);
    await manager.setPluginEnabled(anti, false);
    assert.equal(clientPlugins.itemDragDelay([]), 0);

    await manager.setPluginEnabled(hider, true);
    assert.equal(shouldRenderPlayerIndex(host, 1), true);
    assert.equal(shouldRenderPlayerIndex(host, 2), false);
    assert.equal(clientPlugins.hideActor("npc", 10), false);
    config.setConfigValue(EntityHiderPlugin.config, "hideSelf", true);
    config.setConfigValue(EntityHiderPlugin.config, "hidePlayers", false);
    config.setConfigValue(EntityHiderPlugin.config, "hideNPCs", true);
    assert.equal(shouldRenderPlayerIndex(host, 1), false);
    assert.equal(shouldRenderPlayerIndex(host, 2), true);
    assert.equal(shouldRenderNpcFromMap(host, {} as any, 10), false);
    await manager.remove(hider);
    assert.equal(shouldRenderPlayerIndex(host, 1), true);
    assert.equal(clientPlugins.hideActor("npc", 10), false);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
