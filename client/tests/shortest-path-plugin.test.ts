import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { ChatMessage, PluginMessage } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { ClientState } from "../game/ClientState";
import { CollisionMap } from "../game/plugins/shortestpath/pathfinder/CollisionMap";
import { InProcessSearchBackend } from "../game/plugins/shortestpath/pathfinder/PathSearch";
import { FLAG_EAST, FLAG_NORTH, packRegionPosition, SplitFlagMap } from "../game/plugins/shortestpath/pathfinder/SplitFlagMap";
import type { PlayerSnapshot } from "../game/plugins/shortestpath/requirement/Requirements";
import { accountKey, RespawnService } from "../game/plugins/shortestpath/requirement/RespawnService";
import { CONFIG_GROUP, ShortestPathConfig } from "../game/plugins/shortestpath/ShortestPathConfig";
import { ShortestPathPlugin } from "../game/plugins/shortestpath/ShortestPathPlugin";
import { SKILL_LEVELS_LENGTH } from "../game/plugins/shortestpath/transport/Transport";
import { packWorldPoint as p, unpackWorldX, unpackWorldY } from "../game/plugins/shortestpath/WorldPointUtil";
import type { SimpleMenuEntry } from "../ui/menu/MenuEngine";

const config = inject(ConfigManager);
for (const key of config.getConfigurationKeys(`${CONFIG_GROUP}.`)) config.unsetConfiguration(CONFIG_GROUP, key.slice(CONFIG_GROUP.length + 1));

// Lumbridge's region (3200-3263 x 3200-3263), open ground on plane 0.
const bits = new Uint8Array(64 * 64 * 4 / 8);
for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const bit = (y * 64 + x) * 4;
    if (y < 63) bits[(bit + FLAG_NORTH) >> 3] |= 1 << ((bit + FLAG_NORTH) & 7);
    if (x < 63) bits[(bit + FLAG_EAST) >> 3] |= 1 << ((bit + FLAG_EAST) & 7);
}
const map = new CollisionMap(new SplitFlagMap(new Map([[packRegionPosition(50, 50), bits]])));

const tile = { x: 3222, y: 3218, plane: 0 };
const client: any = {
    gameState: 30,
    controlledPlayerServerId: 1,
    playerEcs: { getIndexForServerId: () => 0, getX: () => tile.x * 128 + 64, getY: () => tile.y * 128 + 64, getLevel: () => tile.plane },
};
const player: PlayerSnapshot = {
    levels: new Array(SKILL_LEVELS_LENGTH).fill(1), questState: () => "NOT_STARTED", varbit: () => 0, varp: () => 0,
    carried: new Map(), bank: null, currentTimeMinutes: 0,
};
const end = (plugin: ShortestPathPlugin) => {
    const last = plugin.activeSearch!.path.at(-1)!.packed;
    return `${unpackWorldX(last)},${unpackWorldY(last)}`;
};
const labels = (entries: SimpleMenuEntry[]) => entries.map((e) => `${e.option} ${e.target ?? ""}`.trim().replace(/<[^>]+>/g, ""));

async function main(): Promise<void> {
    ClientState.baseX = 3168;
    ClientState.baseY = 3168;
    ClientState.inInstance = false;
    ClientState.instanceTemplateChunks = null;
    const plugin = new ShortestPathPlugin(client, {
        configManager: config,
        backend: new InProcessSearchBackend(async () => map, true),
        readText: async (path) => (/(item-variations|respawn-signals)\.tsv$/.test(path) ? readFileSync(`public/${path}`, "utf8") : ""),
        player: () => player,
    });
    assert.equal(ShortestPathPlugin.descriptor.enabledByDefault, false, "off until enabled, like the plugin hub");
    await plugin.start();
    await plugin.ensureLoaded();
    const bus = new EventBus();
    bus.register(plugin);

    // --- PluginMessage("shortestpath", "path", {start, target}), exactly as Quest Helper sends it ---
    bus.post(new PluginMessage("shortestpath", "path", { start: { x: 3210, y: 3210, plane: 0 }, target: { x: 3240, y: 3230, plane: 0 } }));
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(plugin.activeSearch, "the path message starts a search");
    assert.equal(plugin.activeSearch!.start, p(3210, 3210, 0));
    assert.deepEqual(plugin.activeSearch!.targets, [p(3240, 3230, 0)]);
    assert.equal(plugin.isDone(), true);
    assert.equal(end(plugin), "3240,3230");

    // No start: from the player. A packed target and a collection both work.
    bus.post(new PluginMessage("shortestpath", "path", { target: [p(3250, 3250, 0), { point: { x: 3201, y: 3201, plane: 0 } }] }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(plugin.activeSearch!.start, p(3222, 3218, 0));
    assert.equal(plugin.activeSearch!.targets.length, 2);
    // With several targets the first tile within the unreachable distance (2) of one ends it.
    assert.equal(end(plugin), "3203,3201", "towards the cheaper of the two targets");

    // A malformed target leaves the path as it was; another namespace is ignored.
    const before = plugin.activeSearch;
    bus.post(new PluginMessage("shortestpath", "path", { target: "nowhere" }));
    bus.post(new PluginMessage("questhelper", "path", { target: { x: 3230, y: 3230, plane: 0 } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(plugin.activeSearch, before);

    // Setting overrides ride along and last until "clear".
    bus.post(new PluginMessage("shortestpath", "path", { config: { recalculateDistance: -1 } }));
    assert.equal(plugin.setting("recalculateDistance"), -1);
    bus.post(new PluginMessage("shortestpath", "clear", {}));
    assert.equal(plugin.activeSearch, null, "clear removes the path");
    assert.equal(plugin.setting("recalculateDistance"), 10, "and the overrides");

    // A network message (channel + data, no name) still reaches other plugins unchanged.
    const network = new PluginMessage("voice", { type: "peers" });
    assert.equal(network.name, "");
    assert.equal(network.namespace, "voice");

    // --- Shift + right-click "Walk here": Set Target under it, nothing with Ctrl too ---------------
    const world = () => plugin.transformMenuEntries(
        [{ option: "Walk here", target: "", mapX: 62, mapY: 62 }, { option: "Cancel", target: "" }], { surface: "world", menu: true });
    assert.deepEqual(labels(world()), ["Walk here", "Cancel"], "nothing without Shift");
    ClientState.setKeybindState(81, true);
    let menu = world();
    assert.deepEqual(labels(menu), ["Walk here", "Set Target", "Cancel"], "Walk here stays the left click");
    ClientState.setKeybindState(82, true);
    assert.deepEqual(labels(world()), ["Walk here", "Cancel"], "Ctrl + Shift is the dev teleport");
    ClientState.setKeybindState(82, false);
    menu[1].onClick!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(plugin.activeSearch!.targets, [p(3230, 3230, 0)], "scene (62, 62) is (3230, 3230)");

    // With a path: a second target, Set Start, and Clear Path on a tile of the path.
    menu = world();
    assert.deepEqual(labels(menu), ["Walk here", "Set Target", "Set Target 2", "Set Start", "Clear Path", "Cancel"]);
    menu[4].onClick!();
    assert.equal(plugin.activeSearch, null);
    ClientState.setKeybindState(81, false);

    // --- The world map: Set Target anywhere; Set Start and Clear Path once a path is shown ---------
    assert.deepEqual(labels(plugin.worldMapMenuEntries({ x: 3250, y: 3205, plane: 0 })), ["Set Target"]);
    plugin.worldMapMenuEntries({ x: 3250, y: 3205, plane: 0 })[0].onClick!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(end(plugin), "3250,3205");
    const mapMenu = plugin.worldMapMenuEntries({ x: 3210, y: 3240, plane: 0 });
    assert.deepEqual(labels(mapMenu), ["Set Target", "Set Target 2", "Set Start", "Clear Path"]);
    mapMenu[2].onClick!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(plugin.activeSearch!.start, p(3210, 3240, 0), "Set Start moves the start");
    assert.equal(end(plugin), "3250,3205", "to the same target");

    // A set start stays until the path is cleared.
    plugin.setTarget(p(3251, 3205, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(plugin.activeSearch!.start, p(3210, 3240, 0));
    plugin.setTarget(-1);

    // --- Off the path it recalculates from the player; near the target it finishes ---------------
    plugin.setTarget(p(3250, 3205, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(plugin.activeSearch!.start, p(3222, 3218, 0));
    tile.x = 3205; tile.y = 3260;
    plugin.onGameTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(plugin.activeSearch!.start, p(3205, 3260, 0), "recalculated from where the player went");
    tile.x = 3247; tile.y = 3205;
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, null, "finishes within 5 tiles of the target");

    // cancelInstead: straying clears the path instead.
    config.setConfiguration(CONFIG_GROUP, "cancelInstead", "true");
    tile.x = 3222; tile.y = 3218;
    plugin.setTarget(p(3250, 3205, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    plugin.onGameTick();
    tile.x = 3205; tile.y = 3260;
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, null);
    config.unsetConfiguration(CONFIG_GROUP, "cancelInstead");

    await plugin.stop();
    assert.deepEqual(plugin.worldMapMenuEntries({ x: 3250, y: 3205, plane: 0 }), [], "no entries once stopped");
    await lazyBackendFollowsLifecycle();
    await respawnPoint();
    console.log("shortest-path-plugin: ok");
}

/** Enabling then disabling before the lazy worker import settles must not leave a live worker behind. */
async function lazyBackendFollowsLifecycle(): Promise<void> {
    const workers: { terminated: boolean }[] = [];
    const g = globalThis as any;
    const saved = { Worker: g.Worker, location: g.location };
    g.location = { href: "http://localhost/" };
    g.Worker = class {
        terminated = false;
        onmessage: unknown = null;
        constructor() { workers.push(this); }
        postMessage(): void {}
        terminate(): void { this.terminated = true; }
    };
    const live = () => workers.filter((w) => !w.terminated).length;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
    try {
        const plugin = new ShortestPathPlugin(client, { configManager: config, readText: async () => "", player: () => player });
        await plugin.start();
        await plugin.stop();
        await settle();
        assert.equal(plugin.isStarted(), false);
        assert.equal(live(), 0, "start then stop leaves no live worker");
        assert.equal((plugin as any).backend, undefined, "start then stop leaves no backend");

        await plugin.start();
        await plugin.stop();
        await plugin.start();
        await settle();
        assert.equal(live(), 1, "start, stop, start leaves exactly one live worker");
        assert.ok((plugin as any).backend, "the restarted plugin has its backend");
        await plugin.stop();
        assert.equal(live(), 0, "stopping terminates it");
    } finally {
        g.Worker = saved.Worker;
        g.location = saved.location;
    }
}

/** RespawnService (upstream ef03ee10): the Respawn Point setting follows the game, per account. */
async function respawnPoint(): Promise<void> {
    const signals = readFileSync("public/shortestpath/respawn-signals.tsv", "utf8");
    const point = () => config.getConfig(ShortestPathConfig).respawnPoint();
    const reset = () => {
        for (const key of config.getConfigurationKeys(`${CONFIG_GROUP}.`)) config.unsetConfiguration(CONFIG_GROUP, key.slice(CONFIG_GROUP.length + 1));
    };
    reset();
    let account: string | null = null;
    const service = new RespawnService(signals, config, () => account);
    const varbits = new Map<number, number>();
    const tick = () => service.onGameTick((id) => varbits.get(id) ?? 0);

    // The old Prifddinas toggle carries over once, and is then gone.
    config.setConfiguration(CONFIG_GROUP, "respawnPrifddinas", true);
    service.loadFromProfile();
    assert.equal(point(), "PRIFDDINAS", "a stored Prifddinas toggle carries over");
    assert.equal(config.getConfiguration(CONFIG_GROUP, "respawnPrifddinas"), undefined, "the old key is removed");

    // Varbit points: set when the varbit reads 1; left for Lumbridge after it reads 0 for 3 ticks.
    varbits.set(668, 1);
    tick();
    assert.equal(point(), "FALADOR", "Falador's varbit sets Falador");
    varbits.set(668, 0);
    tick();
    tick();
    assert.equal(point(), "FALADOR", "a varbit still 0 two ticks after a login or hop is not a switch");
    tick();
    assert.equal(point(), "LUMBRIDGE", "the third tick at 0 is a switch back to Lumbridge");
    varbits.set(9805, 1);
    tick();
    assert.equal(point(), "CIVITAS_ILLA_FORTIS");
    varbits.set(9805, 0);
    varbits.set(621, 1);
    tick();
    assert.equal(point(), "EDGEVILLE", "a switch between two varbit points lands in the same tick");
    varbits.clear();
    tick(); tick(); tick();

    // Dialogue points: the NPC's confirmation line, tags stripped.
    service.onDialogue("<col=0000ff>Crefydd|Then it shall be so. From now on, you will respawn in Prifddinas.</col>");
    assert.equal(point(), "PRIFDDINAS", "Crefydd's confirmation sets Prifddinas");
    tick(); tick(); tick();
    assert.equal(point(), "PRIFDDINAS", "a point without a varbit is not reset by the varbits");
    service.onDialogue("Ferox|Thank you, you'll respawn in the Enclave from here on out.");
    assert.equal(point(), "FEROX_ENCLAVE");
    service.onDialogue("Ferox|Hello there.");
    service.onDialogue("Ferox|Done.");
    assert.equal(point(), "FEROX_ENCLAVE", "Ferox's \"Done.\" alone is not a switch");
    service.onDialogue("Qsv1|Yes, switch my respawn to Lumbridge.");
    service.onDialogue("Ferox|Done.");
    assert.equal(point(), "LUMBRIDGE", "\"Done.\" right after choosing Lumbridge is");

    // Per account: each account keeps its own point.
    account = "alice";
    config.setConfigValue(ShortestPathConfig, "respawnPoint", "FEROX_ENCLAVE");
    service.adopt();
    assert.equal(config.getConfiguration(CONFIG_GROUP, accountKey("alice")), "FEROX_ENCLAVE");
    account = "bob";
    service.loadFromProfile();
    assert.equal(point(), "FEROX_ENCLAVE", "an account seen first keeps the current point");
    config.setConfigValue(ShortestPathConfig, "respawnPoint", "CAMELOT");
    service.adopt();
    account = "alice";
    service.loadFromProfile();
    assert.equal(point(), "FEROX_ENCLAVE", "alice's point is restored at her login");
    account = "bob";
    service.loadFromProfile();
    assert.equal(point(), "CAMELOT");

    // The plugin: account changes on a tick, dialogue chat, the saved point, and the message override.
    reset();
    const vars = new Map<number, number>();
    const c: any = { ...client, localPlayerName: "Carol", varManager: { getVarbit: (id: number) => vars.get(id) ?? 0, getVarp: () => 0 } };
    const bus = new EventBus();
    // This tab's config, over the same storage, hearing other tabs' localStorage writes.
    const storage = (config as any).storage;
    let otherTabWrites: ((event: Partial<StorageEvent>) => void) | undefined;
    (globalThis as any).window = { addEventListener: (_: string, handler: any) => { otherTabWrites = handler; }, removeEventListener() {} };
    const tabConfig = new ConfigManager(bus, storage);
    delete (globalThis as any).window;
    const plugin = new ShortestPathPlugin(c, {
        configManager: tabConfig,
        backend: new InProcessSearchBackend(async () => map, true),
        readText: async (path) => (/(item-variations|respawn-signals)\.tsv$/.test(path) ? readFileSync(`public/${path}`, "utf8") : ""),
        player: () => player,
    });
    await plugin.start();
    await plugin.ensureLoaded();
    bus.register(plugin);
    config.addListener((event) => bus.post(event));
    const settings = () => (plugin as any).routingSettings();
    assert.equal(settings().respawnPoint, "Lumbridge");
    vars.set(3910, 1);
    plugin.onGameTick();
    assert.equal(point(), "CAMELOT", "the plugin ticks the service");
    assert.equal(settings().respawnPoint, "Camelot", "the gates read the point by name");
    assert.equal(config.getConfiguration(CONFIG_GROUP, accountKey("carol")), "CAMELOT", "and the account keeps it");
    vars.clear();
    bus.post(new ChatMessage(ChatMessageType.DIALOG, "", "Crefydd|Then it shall be so. From now on, you will respawn in Prifddinas.", null));
    assert.equal(point(), "PRIFDDINAS", "dialogue chat reaches the service");
    bus.post(new ChatMessage(ChatMessageType.GAMEMESSAGE, "", "Ferox|Thank you, you'll respawn in the Enclave from here on out.", null));
    assert.equal(point(), "PRIFDDINAS", "only dialogue chat counts");
    c.localPlayerName = "Dave";
    plugin.onGameTick();
    assert.equal(point(), "PRIFDDINAS", "a new account starts from the current point");
    config.setConfigValue(ShortestPathConfig, "respawnPoint", "KOUREND_CASTLE");
    assert.equal(config.getConfiguration(CONFIG_GROUP, accountKey("dave")), "KOUREND_CASTLE", "a point chosen in the panel is saved too");
    c.localPlayerName = "Carol";
    plugin.onGameTick();
    assert.equal(point(), "PRIFDDINAS", "logging back in restores carol's point");

    // Another tab, logged in as erin, moves the shared setting to Falador: not carol's point.
    const key = `rl.config.${CONFIG_GROUP}.respawnPoint`;
    const old = storage.getItem(key);
    storage.setItem(key, "Falador");
    otherTabWrites!({ key, oldValue: old, newValue: "Falador" });
    assert.equal(settings().respawnPoint, "Prifddinas", "another tab's point does not route this one");
    assert.equal(config.getConfiguration(CONFIG_GROUP, accountKey("carol")), "PRIFDDINAS", "nor is it saved as this account's");
    plugin.onGameTick(); plugin.onGameTick(); plugin.onGameTick();
    assert.equal(point(), "FALADOR", "and this tab does not write its own point back over it");

    // RuneLite reloads the profile's point at every start, not only on an account change.
    await plugin.stop();
    config.setConfiguration(CONFIG_GROUP, accountKey("carol"), "EDGEVILLE");
    await plugin.start();
    plugin.onGameTick();
    assert.equal(settings().respawnPoint, "Edgeville", "a restart reloads carol's saved point");

    // A plugin sending the old respawnPrifddinas override still gets Prifddinas routes.
    config.setConfigValue(ShortestPathConfig, "respawnPoint", "LUMBRIDGE");
    bus.post(new PluginMessage("shortestpath", "path", { config: { respawnPrifddinas: true } }));
    assert.equal(settings().respawnPoint, "Prifddinas");
    bus.post(new PluginMessage("shortestpath", "clear", {}));
    bus.post(new PluginMessage("shortestpath", "path", { config: { respawnPrifddinas: true, respawnPoint: "Ferox Enclave" } }));
    assert.equal(settings().respawnPoint, "Ferox Enclave", "an explicit respawnPoint wins");
    bus.post(new PluginMessage("shortestpath", "clear", {}));
    config.setConfigValue(ShortestPathConfig, "respawnPoint", "CAMELOT");
    bus.post(new PluginMessage("shortestpath", "path", { config: { respawnPoint: "Nowhere" } }));
    assert.equal(settings().respawnPoint, "Camelot", "an unknown point in a message leaves this tab's point");
    await plugin.stop();
    reset();
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
