import { strict as assert } from "node:assert";
import { ConfigManager, readHubState } from "@runelite/client/config/ConfigManager";
import { defaultConfigStorage } from "@runelite/client/config/ConfigStorage";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { ConfigPlugin } from "@runelite/client/plugins/config/ConfigPlugin";
import { PluginManager } from "@runelite/client/plugins/PluginManager";

async function main() {
    const storage = defaultConfigStorage();
    storage.setItem("rl.config.runelite.sample", "true");
    storage.setItem("rl.config.migrated.old", "true");
    storage.setItem("unrelated", "private");
    const bus = new EventBus();
    const config = new ConfigManager(bus, storage);
    const manager = new PluginManager(bus, config);
    const { profiles } = config;
    const note = "  \\test=!!\n🌊\tline:2";
    config.setConfiguration("notes", "text", note);
    class Sample extends Plugin {
        static descriptor = { name: "Sample", configKey: "sample", enabledByDefault: false };
        static hubId = "sample-plugin";
        static load = async () => Sample;
        protected async shutDown() { config.setConfiguration("sample", "flushed", true); }
    }
    // A profile file cannot disable the panel needed to switch back.
    config.setConfiguration("runelite", "configplugin", false);
    manager.loadCorePlugins([Sample, ConfigPlugin]);
    assert.equal(manager.isEnabled(ConfigPlugin), true);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(manager.getPlugin(Sample)?.isStarted(), true);
    const fresh = profiles.create();
    const changes: (string | undefined)[] = [];
    config.addListener(event => {
        if (event.getGroup() === "notes") changes.push(event.getNewValue());
    });
    await manager.switchProfile(fresh);
    assert.equal(manager.isInstalled(Sample), false);
    assert.equal(manager.isEnabled(Sample), false);
    assert.equal(config.getConfiguration("sample", "flushed"), undefined);
    assert.deepEqual(config.getConfigurationKeys("notes."), []);
    assert.equal(new ConfigManager(bus, storage).profiles.active, fresh);
    const world = { name: "World One", required: ["sample-plugin"] };
    let downloads = 0;
    class Cold extends Plugin {
        static descriptor = { name: "Cold", configKey: "cold", enabledByDefault: false };
        static hubId = "cold";
        static load = async () => { downloads++; return Cold; };
    }
    manager.loadCorePlugins([Cold]);
    manager.setWorldProfile({ name: "Preview", required: ["cold"] });
    assert.equal(downloads, 1);
    assert.equal(manager.isInstalled(Cold), false);
    manager.setWorldActive(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(manager.getPlugin(Cold)?.isStarted(), true);
    assert.equal(downloads, 1);
    manager.setWorldActive(false);
    assert.equal(manager.worldProfile?.name, "Preview");
    assert.equal(manager.getPlugin(Cold)?.isStarted(), false);
    manager.setWorldProfile(world);
    manager.setWorldActive(true);
    assert.equal(manager.isInstalled(Sample), true);
    assert.equal(manager.requiredBy(Sample), world.name);
    await manager.setPluginEnabled(Sample, false);
    await manager.remove(Sample);
    assert.equal(manager.getPlugin(Sample)?.isStarted(), true);
    assert.equal(await manager.stopPlugin(manager.getPlugin(Sample)!), false, "the world needs it");
    assert.equal(manager.getPlugin(Sample)?.isStarted(), true);
    assert.equal(readHubState(storage, "sample"), undefined);
    manager.setWorldProfile(undefined);
    assert.equal(manager.isInstalled(Sample), false);
    assert.equal(manager.getPlugin(Sample)?.isStarted(), false);
    await manager.install(Sample);
    assert.equal(readHubState(storage, "sample"), "false");
    assert.throws(() => profiles.remove(fresh));
    manager.setWorldProfile(world);
    await manager.switchProfile("default");
    manager.setWorldProfile(undefined);
    assert.equal(manager.getPlugin(Sample)?.isStarted(), true);
    manager.setWorldActive(false);
    await manager.stopPlugin(manager.getPlugin(Sample)!);
    manager.setWorldProfile(world);
    assert.equal(manager.getPlugin(Sample)?.isStarted(), false);
    manager.setWorldActive(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(manager.getPlugin(Sample)?.isStarted(), true, "a world starts one it needs that another plugin had stopped");
    manager.setWorldProfile(undefined);
    assert.equal(readHubState(storage, "sample"), "true");
    assert.deepEqual(changes, [undefined, note]);
    assert.equal(config.getConfiguration("sample", "flushed"), "true");
    const exported = profiles.exportProperties("default");
    assert.doesNotMatch(exported, /migrated|private/);
    const copy = profiles.importProperties("Default", exported);
    assert.deepEqual(profiles.settings(copy), profiles.settings("default"));
    assert.throws(() => profiles.importProperties("Bad", "not a profile"));
    profiles.rename(copy, "Raids");
    profiles.move(copy, 0);
    assert.deepEqual(profiles.list.map(p => p.name), ["Raids", "Default", "New Profile"]);
    profiles.remove(copy);
    assert.equal(profiles.settings(copy).size, 0);
    assert.equal(storage.getItem("unrelated"), "private");
}
void main();
