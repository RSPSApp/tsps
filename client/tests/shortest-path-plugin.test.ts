import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { GameStateChanged, ItemContainerChanged, PluginMessage, WidgetLoaded } from "@runelite/api/events";
import { GameState } from "@runelite/api/GameState";
import * as InterfaceID from "@runelite/api/gameval/InterfaceID";
import * as InventoryID from "@runelite/api/gameval/InventoryID";
import * as VarbitID from "@runelite/api/gameval/VarbitID";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { ClientState } from "../game/ClientState";
import { CollisionMap } from "../game/plugins/shortestpath/pathfinder/CollisionMap";
import { InProcessSearchBackend } from "../game/plugins/shortestpath/pathfinder/PathSearch";
import { FLAG_EAST, FLAG_NORTH, packRegionPosition, SplitFlagMap } from "../game/plugins/shortestpath/pathfinder/SplitFlagMap";
import type { PlayerSnapshot } from "../game/plugins/shortestpath/requirement/Requirements";
import { CONFIG_GROUP } from "../game/plugins/shortestpath/ShortestPathConfig";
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
const anim = { seq: -1 };
const varbits = new Map<number, number>();
const bankListeners = new Set<(event: { type: string }) => void>();
const client: any = {
    gameState: 30,
    controlledPlayerServerId: 1,
    playerEcs: {
        getIndexForServerId: () => 0, getX: () => tile.x * 128 + 64, getY: () => tile.y * 128 + 64, getLevel: () => tile.plane,
        getAnimActionSeqId: () => anim.seq,
    },
    widgetManager: { interfaceClosedListeners: new Set<(groupId: number) => void>() },
    varManager: { varpChangeListeners: new Set<() => void>(), getVarbit: (id: number) => varbits.get(id) ?? 0 },
    bankInventory: { subscribe: (listener: (event: { type: string }) => void) => { bankListeners.add(listener); return () => bankListeners.delete(listener); } },
};
const setVarbit = (id: number, value: number) => {
    varbits.set(id, value);
    for (const listener of client.varManager.varpChangeListeners) listener();
};
const closeWidget = (groupId: number) => {
    for (const listener of client.widgetManager.interfaceClosedListeners) listener(groupId, 0, true);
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
        readText: async (path) => (path.endsWith("item-variations.tsv") ? readFileSync(`public/${path}`, "utf8") : ""),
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

    await refreshCoordinator(plugin, bus);

    await plugin.stop();
    assert.equal(client.widgetManager.interfaceClosedListeners.size + client.varManager.varpChangeListeners.size + bankListeners.size, 0,
        "stopping unbinds the client listeners");
    assert.deepEqual(plugin.worldMapMenuEntries({ x: 3250, y: 3205, plane: 0 }), [], "no entries once stopped");
    await lateClientSources();
    await lazyBackendFollowsLifecycle();
    console.log("shortest-path-plugin: ok");
}

/** RefreshCoordinator: the animation gate, item re-plans at banks, shops and the GE, the spellbook. */
async function refreshCoordinator(plugin: ShortestPathPlugin, bus: EventBus): Promise<void> {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const route = async () => {
        tile.x = 3222; tile.y = 3218;
        plugin.setTarget(p(3250, 3205, 0));
        await settle();
        plugin.onGameTick();
        return plugin.activeSearch!;
    };

    // Animating or busy: straying waits (a shortcut moves the player through tiles the route omits).
    let search = await route();
    tile.x = 3205; tile.y = 3260;
    anim.seq = 828;
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, search, "no recalculation mid-animation");
    anim.seq = -1;
    setVarbit(VarbitID.BUSY, 1);
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, search, "nor while busy");
    setVarbit(VarbitID.BUSY, 0);
    plugin.onGameTick();
    await settle();
    assert.equal(plugin.activeSearch!.start, p(3205, 3260, 0), "then it recalculates from where the player is");

    // Opening a bank re-plans on the next tick, from the player, even on the route.
    search = await route();
    bus.post(new WidgetLoaded(InterfaceID.BANKMAIN));
    assert.equal(plugin.activeSearch, search, "not at once: on the next tick");
    tile.x = 3223;
    plugin.onGameTick();
    assert.notEqual(plugin.activeSearch, search, "opening the bank re-plans");
    assert.equal(plugin.activeSearch!.start, p(3223, 3218, 0), "from where the player stands");
    await settle();
    // While it is open, an inventory, worn or bank change re-plans; several in one tick re-plan once.
    for (const change of [() => bus.post(new ItemContainerChanged(InventoryID.INV, null as any)),
        () => bus.post(new ItemContainerChanged(InventoryID.WORN, null as any)),
        () => { for (const listener of bankListeners) listener({ type: "slot" }); },
        () => setVarbit(VarbitID.RUNE_POUCH_QUANTITY_1, 5)]) {
        search = plugin.activeSearch!;
        change();
        change();
        plugin.onGameTick();
        assert.notEqual(plugin.activeSearch, search, "an item change with the bank open re-plans");
        await settle();
        search = plugin.activeSearch!;
        plugin.onGameTick();
        assert.equal(plugin.activeSearch, search, "once");
    }
    bus.post(new ItemContainerChanged(InventoryID.BANK, null as any));
    search = plugin.activeSearch!;
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, search, "other containers aren't item state");
    // A change queued before closing still runs; after closing, changes don't re-plan.
    bus.post(new ItemContainerChanged(InventoryID.INV, null as any));
    closeWidget(InterfaceID.BANKMAIN);
    plugin.onGameTick();
    assert.notEqual(plugin.activeSearch, search, "a queued re-plan survives the close");
    await settle();
    search = plugin.activeSearch!;
    bus.post(new ItemContainerChanged(InventoryID.INV, null as any));
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, search, "no panel open, no re-plan");

    // Shops and the Grand Exchange count; other interfaces don't.
    for (const group of [InterfaceID.SHOPMAIN, InterfaceID.GE_OFFERS, InterfaceID.GE_COLLECT, InterfaceID.BANK_DEPOSITBOX, InterfaceID.SHARED_BANK]) {
        search = plugin.activeSearch!;
        bus.post(new WidgetLoaded(group));
        plugin.onGameTick();
        assert.notEqual(plugin.activeSearch, search, `group ${group} re-plans`);
        await settle();
        closeWidget(group);
    }
    search = plugin.activeSearch!;
    bus.post(new WidgetLoaded(InterfaceID.STATS));
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, search, "the skills tab (STATS) doesn't");

    // Logging out forgets open panels and a queued re-plan (panels close without a closed event).
    bus.post(new WidgetLoaded(InterfaceID.BANKMAIN));
    bus.post(new GameStateChanged(GameState.LOGIN_SCREEN));
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, search, "the queued re-plan is dropped");
    bus.post(new ItemContainerChanged(InventoryID.INV, null as any));
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, search, "and the bank no longer counts as open");

    // A set start is kept by an item re-plan.
    plugin.setStart(p(3210, 3240, 0));
    await settle();
    bus.post(new WidgetLoaded(InterfaceID.BANKMAIN));
    plugin.onGameTick();
    assert.equal(plugin.activeSearch!.start, p(3210, 3240, 0), "a set start stays");
    closeWidget(InterfaceID.BANKMAIN);
    plugin.setTarget(-1);

    // Switching spellbook restarts at once from the player.
    search = await route();
    tile.x = 3224;
    setVarbit(VarbitID.SPELLBOOK, 1);
    assert.notEqual(plugin.activeSearch, search, "a spellbook switch restarts");
    assert.equal(plugin.activeSearch!.start, p(3224, 3218, 0), "from the player");
    await settle();
    search = plugin.activeSearch!;
    setVarbit(VarbitID.SPELLBOOK, 1);
    assert.equal(plugin.activeSearch, search, "the same value is no change");
    setVarbit(VarbitID.SPELLBOOK, 0);
    plugin.setTarget(-1);
}

/**
 * Enabled at boot, the plugin starts before the client creates its widget and var managers (and a
 * cache load replaces them): the next tick binds them. Logging out zeroes the varps silently.
 */
async function lateClientSources(): Promise<void> {
    const late: any = { ...client, widgetManager: undefined, varManager: undefined, bankInventory: undefined };
    const plugin = new ShortestPathPlugin(late, {
        configManager: config, backend: new InProcessSearchBackend(async () => map, true),
        readText: async (path) => (path.endsWith("item-variations.tsv") ? readFileSync(`public/${path}`, "utf8") : ""),
        player: () => player,
    });
    await plugin.start();
    await plugin.ensureLoaded();
    const bus = new EventBus();
    bus.register(plugin);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const vars = new Map<number, number>();
    const makeVars = () => ({ varpChangeListeners: new Set<() => void>(), getVarbit: (id: number) => vars.get(id) ?? 0 });
    const set = (id: number, value: number) => {
        vars.set(id, value);
        for (const listener of late.varManager.varpChangeListeners) listener();
    };
    late.widgetManager = { interfaceClosedListeners: new Set() };
    late.varManager = makeVars();
    tile.x = 3222; tile.y = 3218;
    plugin.setTarget(p(3250, 3205, 0));
    await settle();
    plugin.onGameTick();
    assert.equal(late.widgetManager.interfaceClosedListeners.size, 1, "the first tick binds the widget manager");
    assert.equal(late.varManager.varpChangeListeners.size, 1, "and the var manager");

    // Closing the bank is seen: afterwards an inventory change doesn't re-plan.
    bus.post(new WidgetLoaded(InterfaceID.BANKMAIN));
    plugin.onGameTick();
    await settle();
    for (const listener of late.widgetManager.interfaceClosedListeners) listener(InterfaceID.BANKMAIN, 0, true);
    let search = plugin.activeSearch!;
    bus.post(new ItemContainerChanged(InventoryID.INV, null as any));
    plugin.onGameTick();
    assert.equal(plugin.activeSearch, search, "the close was seen");

    // A cache load replaces the var manager: the next tick moves the listener over.
    const old = late.varManager;
    late.varManager = makeVars();
    plugin.onGameTick();
    assert.equal(old.varpChangeListeners.size, 0, "unbound from the old one");
    assert.equal(late.varManager.varpChangeListeners.size, 1, "bound to the new one");
    set(VarbitID.SPELLBOOK, 2);
    assert.notEqual(plugin.activeSearch, search, "a spellbook switch is seen on the new one");
    await settle();

    // Log out on Lunar (varps zeroed with no event), log back in on Lunar: that is a change.
    bus.post(new GameStateChanged(GameState.LOGIN_SCREEN));
    vars.clear();
    search = plugin.activeSearch!;
    set(VarbitID.SPELLBOOK, 2);
    assert.notEqual(plugin.activeSearch, search, "the login's spellbook counts");

    await plugin.stop();
    assert.equal(late.widgetManager.interfaceClosedListeners.size + late.varManager.varpChangeListeners.size, 0, "stop unbinds");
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

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
