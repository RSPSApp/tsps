import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import type { ConfigStorage } from "../runelite/client/config/ConfigStorage";
import { EventBus } from "../runelite/client/eventbus/EventBus";
import { PluginManager } from "../runelite/client/plugins/PluginManager";
import { CLIENT_TOKEN } from "../runelite/client/plugins/PluginInjector";
import { Inventory } from "../rs/inventory/Inventory";
import { loadItemPrices } from "../network/serverConnection/domain/itemPrices";
import { state } from "../network/serverConnection/state";
import { existsSync } from "node:fs";
import { LootTrackerPlugin } from "../game/plugins/loottracker/LootTrackerPlugin";
import { LootTrackerPanel, createLootTrackerNavigationButton, formatQuantity, viewMemory } from "../game/plugins/loottracker/LootTrackerPanel";
import { GameState } from "../runelite/api/GameState";
import { ChatMessage, GameStateChanged } from "../runelite/api/events";
import { ChatMessageType } from "../runelite/api/ChatMessageType";
import { Cs2Vm } from "../rs/cs2/Cs2Vm";
import { Script } from "../rs/cs2/Script";
import { InventorySetupsPlugin, InventorySetupsConfig } from "../game/plugins/inventorysetups/InventorySetupsPlugin";
import { InventorySetupsPanel } from "../game/plugins/inventorysetups/InventorySetupsPanel";
import { DoorKickerPlugin, DoorKickerConfig } from "../game/plugins/doorkicker/DoorKickerPlugin";
import { GroundItemStore } from "../game/data/ground/GroundItemStore";
import { retainedInventory } from "../game/sync/InventoryStopTransmit";

class MemoryStorage implements ConfigStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string): string | null { return this.values.get(key) ?? null; }
    setItem(key: string, value: string): void { this.values.set(key, value); }
    removeItem(key: string): void { this.values.delete(key); }
    key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
    get length(): number { return this.values.size; }
}

/** Local storage that is full: every write throws, or only saves of more than `maxKills` kills. */
class FullStorage extends MemoryStorage {
    constructor(private readonly maxKills: number) { super(); }
    setItem(key: string, value: string): void {
        if (this.maxKills < 0 || (key === "rl.config.loottracker.kills" && JSON.parse(value).length > this.maxKills)) {
            throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        }
        super.setItem(key, value);
    }
}

async function main(): Promise<void> {
    (state as any).webRtcConfig = {};
    (state as any).socket = { fetchContent: async (path: string) => path === "/api/item-prices" ? { 4151: 250 } : {} };
    await loadItemPrices();

    const groundItems = new GroundItemStore();
    groundItems.setMetadataResolver((itemId) => ({ name: itemId === 4151 ? "Abyssal whip" : itemId === 999 ? "Unquoted item" : `Item ${itemId}`, gePrice: 100, haPrice: 0, tradeable: true }));
    const mutationListeners = groundItems.mutationListeners;
    const groupLoadedListeners = new Set<(groupId: number) => void>();
    const interfaceClosedListeners = new Set<(groupId: number, modalMode: number, unload: boolean) => void>();
    const playerAnimations: Array<[number, number]> = [];
    let bankOpen = true;
    const bank = new Inventory(1410);
    const client: any = {
        controlledPlayerServerId: 42,
        groundItems,
        inventory: new Inventory(),
        equipment: new Inventory(14),
        bankInventory: bank, lastKnownBank: retainedInventory(bank),
        widgetManager: { getWidgetByUid: () => bankOpen ? {} : undefined, groupLoadedListeners, interfaceClosedListeners },
        objTypeLoader: { load: (id: number) => ({ id, name: id === 4151 ? "<col=ff9040>Abyssal whip</col>" : `Item ${id}`, price: 100, noteTemplate: id === 4152 ? 799 : -1, note: id === 4152 ? 4151 : -1 }) },
        npcTypeLoader: { load: (id: number) => ({ id, name: id === 3010 ? "<col=ffff00>Guard</col>" : id === 7000 ? "Crystalline Hunllef" : id === 1 ? "<col=ffffff></col>" : `Npc ${id}` }) },
        locTypeLoader: { load: (id: number) => ({ id, name: id === 11730 ? "Baker's stall" : "" }) },
        loaderFactory: { getEnumTypeLoader: () => ({ load: (id: number) => id === 3755
            ? { keys: [7000], stringValues: ["<col=ff0000>Corrupted Gauntlet</col>"] }
            : id === 4976 ? { keys: [22], stringValues: ["Draynor Rooftop Course"] } : undefined }) },
        playerAnimController: { setAnimation: (playerId: number, sequence: number) => playerAnimations.push([playerId, sequence]) },
    };
    client.inventory.setSlot(0, 4151, 1);
    client.equipment.setSlot(3, 4151, 1);
    client.bankInventory.setSlot(0, 4151, 4);

    const configManager = new ConfigManager(undefined, new MemoryStorage());
    const pluginManager = new PluginManager(new EventBus(), configManager);
    pluginManager.getInjector().provide(CLIENT_TOKEN, client);
    pluginManager.loadCorePlugins([LootTrackerPlugin, InventorySetupsPlugin, DoorKickerPlugin]);

    const loot = pluginManager.getPlugin(LootTrackerPlugin)!;
    const setups = pluginManager.getPlugin(InventorySetupsPlugin)!;
    const door = pluginManager.getPlugin(DoorKickerPlugin)!;

    // Door animation stays inactive when its plugin is off and never consumes an interaction.
    const openDoor = { param0: 0, param1: 0, opcode: 3, identifier: 12, itemId: -1, option: "Open", target: "<col=ffff00>Oak door</col>", screenX: 0, screenY: 0 };
    assert.equal(door.onMenuOptionClicked(openDoor), false);
    assert.deepEqual(playerAnimations, []);

    await pluginManager.setPluginEnabled(LootTrackerPlugin, true);
    await pluginManager.setPluginEnabled(InventorySetupsPlugin, true);
    await pluginManager.setPluginEnabled(DoorKickerPlugin, true);

    // The tracker reads the server's loot tracker scripts, as RuneLite does, and never the ground items.
    assert.equal(mutationListeners.size, 0, "loot tracking does not count ground items (NpcDrops spawns them too)");
    const fire = (scriptId: number, args: number[]) => loot.onScriptPreFired(scriptId, undefined, args);

    // 7192 [npc, key, item, amount]: every item under one key is one kill, named without its tags.
    fire(7192, [3010, 1, 4151, 1]);
    fire(7192, [3010, 1, 995, 50]);
    fire(7192, [3010, 1, 999, 1]);
    let guard = loot.getState().sources.find((source) => source.name === "Guard")!;
    assert.equal(guard.count, 1, "one key counts one kill");
    assert.deepEqual(guard.items.map((item) => [item.itemId, item.quantity, item.unitPrice, item.haPrice]), [
        [4151, 1, 250, 60], [995, 50, 1, 0], [999, 1, 100, 60],
    ], "guide price first, cache price when unquoted, coins at 1 gp, high alchemy at 60% of the cache price");
    // A noted drop is tracked as the item itself (script 4851); a new key is the next kill.
    fire(7192, [3010, 2, 4152, 2]);
    guard = loot.getState().sources.find((source) => source.name === "Guard")!;
    assert.equal(guard.count, 2);
    assert.equal(guard.items.find((item) => item.itemId === 4151)?.quantity, 3);
    assert.equal(guard.items.some((item) => item.itemId === 4152), false, "noted ids are un-noted");
    // Enum 3755 overrides an NPC's name; a call from another script reads the args off the int stack.
    loot.onScriptPreFired(7192, { intStack: Int32Array.from([0, 7000, 3, 526, 1]), intStackSize: 5 } as any);
    assert.equal(loot.getState().sources.find((source) => source.name === "Corrupted Gauntlet")?.count, 1);

    // 7193/7194: a loc source and its loot under one key.
    fire(7193, [11730, 4, 6, -1]);
    fire(7194, [11730, 4, 1891, 1]);
    const stall = loot.getState().sources.find((source) => source.name === "Baker's stall")!;
    assert.equal(stall.count, 1);
    assert.deepEqual(stall.items.map((item) => [item.itemId, item.quantity]), [[1891, 1]]);

    // 7197/7198: enum 4976 sources; a lap with nothing found still counts.
    fire(7197, [22, 5, 5, -1]);
    fire(7197, [22, 6, 5, -1]);
    fire(7198, [22, 6, 11849, 1]);
    const course = loot.getState().sources.find((source) => source.name === "Draynor Rooftop Course")!;
    assert.equal(course.count, 2);
    assert.deepEqual(course.items.map((item) => [item.itemId, item.quantity]), [[11849, 1]]);
    // Unknown names are ignored rather than tracked as blank sources.
    fire(7192, [1, 7, 4151, 1]);
    fire(7197, [99, 8, 5, -1]);

    let lootState = loot.getState();
    assert.equal(lootState.totalCount, 6);
    assert.equal(lootState.kills.length, 6);
    assert.equal(lootState.sources[0].name, "Draynor Rooftop Course", "newest source first");
    assert.equal(lootState.totalValue, 750 + 50 + 100 + 1 * 100 + 100 + 100);

    // Saved state comes back in a new session; old or broken saves load as empty.
    const reloadManager = new PluginManager(new EventBus(), configManager);
    reloadManager.getInjector().provide(CLIENT_TOKEN, client);
    reloadManager.loadCorePlugins([LootTrackerPlugin]);
    const reloaded = reloadManager.getPlugin(LootTrackerPlugin)!.getState();
    assert.deepEqual(reloaded.sources, lootState.sources);
    assert.deepEqual(reloaded.kills, lootState.kills);
    const legacyStorage = new MemoryStorage();
    legacyStorage.setItem("rl.config.loottracker.sources", JSON.stringify([{ itemId: 4151, name: "Abyssal whip", quantity: 2, unitPrice: 250 }]));
    legacyStorage.setItem("rl.config.loottracker.kills", "{not json");
    const legacyManager = new PluginManager(new EventBus(), new ConfigManager(undefined, legacyStorage));
    legacyManager.getInjector().provide(CLIENT_TOKEN, client);
    legacyManager.loadCorePlugins([LootTrackerPlugin]);
    assert.deepEqual(legacyManager.getPlugin(LootTrackerPlugin)!.getState().sources, []);
    assert.deepEqual(legacyManager.getPlugin(LootTrackerPlugin)!.getState().kills, []);

    // RuneLite's stack formatting.
    assert.deepEqual([0, 2097, 8668, 17_000, 17_640, 165_432, 1_456_000, 29_850_000, 2_500_000_000].map(formatQuantity),
        ["0", "2,097", "8,668", "17K", "17.6K", "165K", "1.45M", "29.8M", "2.5B"]);

    // The panel: three actions (no ignored-items toggle), the totals, and five-wide grids padded to full rows.
    let markup = renderToStaticMarkup(React.createElement(LootTrackerPanel, { plugin: loot }));
    for (const label of ["Collapse All", "Group loot by source", "Show each kill separately"]) assert.ok(markup.includes(`title="${label}"`), label);
    assert.equal((markup.match(/<button[^>]*class="rl-loot-action/g) ?? []).length, 3);
    assert.equal(/ignored/i.test(markup), false, "no ignored-items button");
    assert.match(markup, /Total count: <span[^>]*>6<\/span>/);
    assert.match(markup, /Total value: <span[^>]*>1,200<\/span>/);
    assert.ok(markup.includes(">Guard<") && markup.includes("× 2") && markup.includes("900 gp"));
    assert.equal((markup.match(/class="rl-loot-cell"/g) ?? []).length, 5 * 4, "each source's grid fills a row of five");
    assert.ok(markup.includes(`title="Abyssal whip × 3\nGE: 750 gp (250 ea)\nHA: 180 gp (60 ea)"`), "item tooltip");
    assert.ok(markup.includes(`title="Item 995 × 50\nGE: 50 gp (1 ea)"`), "coins have no high alchemy line");

    // Resetting one kill takes it off its source; resetting a source drops it and its kills.
    const secondGuardKill = loot.getState().kills.find((kill) => kill.sourceName === "Guard" && kill.key === 2)!;
    loot.resetKill(secondGuardKill.id);
    guard = loot.getState().sources.find((source) => source.name === "Guard")!;
    assert.equal(guard.count, 1);
    assert.equal(guard.items.find((item) => item.itemId === 4151)?.quantity, 1);
    loot.resetSource("Baker's stall");
    lootState = loot.getState();
    assert.equal(lootState.sources.some((source) => source.name === "Baker's stall"), false);
    assert.equal(lootState.kills.some((kill) => kill.sourceName === "Baker's stall"), false);
    loot.clear();
    assert.deepEqual(loot.getState().sources, []);
    assert.deepEqual(loot.getState().kills, []);
    markup = renderToStaticMarkup(React.createElement(LootTrackerPanel, { plugin: loot }));
    assert.ok(markup.includes("Loot tracker") && markup.includes("You have not received any loot yet."), "empty state");
    assert.equal(markup.includes("rl-loot-action"), false, "no actions before any loot");

    // A top-level Cs2Vm.run gives the plugin no vm and the script's own args.
    const lootScript = new Script();
    lootScript.id = 7192; lootScript.instructions = Int32Array.from([21]); lootScript.intOperands = Int32Array.from([0]); lootScript.stringOperands = [null];
    lootScript.intArgCount = lootScript.localIntCount = 4;
    const preFired: Array<[number, boolean, number[] | undefined]> = [];
    const vm = new Cs2Vm({
        widgetManager: { beginBatch() {}, endBatch() {} },
        loadScript: () => undefined,
        onScriptPre: (scriptId: number, from?: Cs2Vm, intArgs?: readonly number[]) => {
            preFired.push([scriptId, from === undefined, intArgs && [...intArgs]]);
            loot.onScriptPreFired(scriptId, from, intArgs);
        },
    } as any);
    vm.run(lootScript, [3010, 50, 4151, 1]);
    assert.deepEqual(preFired, [[7192, true, [3010, 50, 4151, 1]]]);
    assert.deepEqual(loot.getState().sources.map((source) => [source.name, source.count, source.items.length]), [["Guard", 1, 1]]);

    // Bad args are ignored: no item, no amount, too few args, no args.
    const beforeBad = loot.getState();
    fire(7192, [3010, 51, 4151, 0]);
    fire(7192, [3010, 52, -1, 1]);
    fire(7192, [3010, 53, 4151]);
    loot.onScriptPreFired(7192);
    loot.onScriptPreFired(7192, { intStack: Int32Array.from([3010, 54]), intStackSize: 2 } as any);
    assert.equal(loot.getState(), beforeBad, "invalid loot script args change nothing");

    // A reset source counts its keys again: a restarted server reuses them (NpcDrops starts at key 1).
    loot.resetSource("Guard");
    fire(7192, [3010, 50, 4151, 1]);
    guard = loot.getState().sources.find((source) => source.name === "Guard")!;
    assert.equal(guard?.count, 1, "the same source and key after a reset is a new kill, not dropped");
    assert.equal(guard.items[0].quantity, 1);

    // A reset kill's key counts again, and its late items start a new kill.
    let kill = loot.getState().kills.find((k) => k.sourceName === "Guard" && k.key === 50)!;
    fire(7192, [3010, 55, 995, 5]);
    loot.resetKill(kill.id);
    fire(7192, [3010, 50, 995, 10]);
    guard = loot.getState().sources.find((source) => source.name === "Guard")!;
    assert.equal(guard.count, 2);
    assert.deepEqual(guard.items.map((item) => [item.itemId, item.quantity]), [[995, 15]]);
    kill = loot.getState().kills.find((k) => k.sourceName === "Guard" && k.key === 50)!;
    assert.deepEqual(kill.items.map((item) => [item.itemId, item.quantity]), [[995, 10]]);
    for (const k of loot.getState().kills.filter((k) => k.sourceName === "Guard")) loot.resetKill(k.id);
    assert.equal(loot.getState().sources.some((source) => source.name === "Guard"), false, "no source left at × 0");

    // Even with loot the reset kills did not hold, a source at no kills is removed.
    const zeroStorage = new MemoryStorage();
    zeroStorage.setItem("rl.config.loottracker.sources", JSON.stringify([{ name: "Imp", count: 1, lastAt: 1, items: [{ itemId: 4151, name: "Abyssal whip", quantity: 1, unitPrice: 250, haPrice: 60 }] }]));
    zeroStorage.setItem("rl.config.loottracker.kills", JSON.stringify([{ id: "imp-1", key: 1, sourceName: "Imp", timestamp: 1, items: [] }]));
    const zeroManager = new PluginManager(new EventBus(), new ConfigManager(undefined, zeroStorage));
    zeroManager.getInjector().provide(CLIENT_TOKEN, client);
    zeroManager.loadCorePlugins([LootTrackerPlugin]);
    const zeroLoot = zeroManager.getPlugin(LootTrackerPlugin)!;
    assert.equal(zeroLoot.getState().sources[0]?.count, 1, "saved source loads");
    zeroLoot.resetKill("imp-1");
    assert.deepEqual(zeroLoot.getState().sources, []);

    // A new login forgets the keys seen: the next account's keys start at 1 again.
    fire(7192, [3010, 60, 4151, 1]);
    loot.onGameStateChanged(new GameStateChanged(GameState.LOGGING_IN));
    fire(7192, [3010, 60, 4151, 1]);
    guard = loot.getState().sources.find((source) => source.name === "Guard")!;
    assert.equal(guard.count, 2, "a key seen before the login is a new kill after it");
    assert.equal(loot.getState().kills.filter((k) => k.sourceName === "Guard" && k.key === 60).length, 2);

    // New guide prices re-price saved loot, kills and totals; prices still loading leave them alone.
    const pricesBefore = loot.getState();
    (state as any).socket = { fetchContent: async (path: string) => path === "/api/item-prices" ? { 4151: 300 } : {} };
    const pricesLoaded = loadItemPrices();
    loot.onGameTick();
    assert.equal(loot.getState(), pricesBefore, "no re-pricing to store values while the guide prices load");
    await pricesLoaded;
    loot.onGameTick();
    const priced = loot.getState();
    assert.deepEqual(priced.sources.find((source) => source.name === "Guard")!.items.map((item) => item.unitPrice), [300]);
    assert.ok(priced.kills.filter((k) => k.sourceName === "Guard").every((k) => k.items[0].unitPrice === 300));
    assert.equal(priced.totalValue, 600);
    await loadItemPrices();
    loot.onGameTick();
    assert.equal(loot.getState(), priced, "unchanged prices change nothing");

    // The per-kill view: one box per kill, newest first, without a count.
    viewMemory.grouped = false;
    markup = renderToStaticMarkup(React.createElement(LootTrackerPanel, { plugin: loot }));
    viewMemory.grouped = true;
    assert.equal((markup.match(/class="rl-loot-box"/g) ?? []).length, 2);
    assert.match(markup, /Total count: <span[^>]*>2<\/span>/);
    assert.match(markup, /Total value: <span[^>]*>600<\/span>/);
    assert.equal(markup.includes("× "), false, "kills have no count");
    assert.match(markup, /grid-template-rows:1fr 1fr;padding:2px 0 2px 10px;line-height:1/, "two tight rows like RuneLite's GridLayout(2, 1)");
    loot.clear();

    // A pickpocket (its "You pick ..." line on the same tick as its 7192) is its own box, apart from kills of
    // that NPC, as RuneLite's LootRecordType.PICKPOCKET; the next tick's 7192 is a kill again.
    loot.onChatMessage(new ChatMessage(ChatMessageType.SPAM, "", "You pick the guard's pocket.", null));
    fire(7192, [3010, 70, 995, 30]);
    fire(7192, [3010, 70, 1704, 1]);
    // A cannon or thrall kill on the same tick comes under its own key: it stays a kill.
    fire(7192, [3010, 72, 4151, 1]);
    loot.onGameTick();
    fire(7192, [3010, 71, 526, 1]);
    assert.deepEqual(loot.getState().sources.map((source) => [source.name, source.type, source.count, source.items.map((item) => item.itemId)]),
        [["Guard", "default", 2, [4151, 526]], ["Guard", "pickpocket", 1, [995, 1704]]]);
    assert.deepEqual(loot.getState().kills.map((k) => [k.key, k.type]), [[71, "default"], [72, "default"], [70, "pickpocket"]]);
    viewMemory.grouped = true;
    const pickpocketMarkup = renderToStaticMarkup(React.createElement(LootTrackerPanel, { plugin: loot }));
    assert.equal((pickpocketMarkup.match(/class="rl-loot-box"/g) ?? []).length, 2, "two boxes");
    assert.ok(pickpocketMarkup.includes("Guard (pickpocket)"), "the pickpocket box is titled apart from the kills'");
    loot.resetSource("Guard", "pickpocket");
    assert.deepEqual(loot.getState().sources.map((source) => [source.name, source.type]), [["Guard", "default"]], "a reset keeps the kills' box");
    loot.clear();

    // A pickpocket that gives nothing sends its line but no 7192: a same-tick kill of another NPC stays a kill.
    loot.onGameTick();
    loot.onChatMessage(new ChatMessage(ChatMessageType.GAMEMESSAGE, "", "You pick the student's pocket...", null));
    fire(7192, [3010, 90, 4151, 1]);
    // Lines name some NPCs loosely ("the man" for a citizen): their loot is still the pickpocket's.
    loot.onGameTick();
    loot.onChatMessage(new ChatMessage(ChatMessageType.SPAM, "", "You pick the man's pocket.", null));
    fire(7192, [3011, 91, 995, 10]);
    assert.deepEqual(loot.getState().sources.map((source) => [source.name, source.type]),
        [["Npc 3011", "pickpocket"], ["Guard", "default"]]);
    loot.clear();

    // A full local storage keeps the newest kills it can, and the panel still updates.
    const warnings: unknown[][] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => { warnings.push(args); };
    try {
        for (const maxKills of [50, -1]) {
            const fullStorage = new FullStorage(maxKills);
            const fullManager = new PluginManager(new EventBus(), new ConfigManager(undefined, fullStorage));
            fullManager.getInjector().provide(CLIENT_TOKEN, client);
            fullManager.loadCorePlugins([LootTrackerPlugin]);
            await fullManager.setPluginEnabled(LootTrackerPlugin, true);
            const fullLoot = fullManager.getPlugin(LootTrackerPlugin)!;
            for (let key = 1; key <= 60; key++) fullLoot.onScriptPreFired(7192, undefined, [3010, key, 995, 1]);
            assert.equal(fullLoot.getState().kills.length, 60, "loot is kept in memory when it cannot be saved");
            assert.equal(fullLoot.getState().totalCount, 60);
            const saved = fullStorage.getItem("rl.config.loottracker.kills");
            if (maxKills < 0) assert.equal(saved, null);
            else assert.equal(JSON.parse(saved!).length, 50, "the newest 50 kills are saved");
        }
    } finally {
        console.warn = warn;
    }
    assert.equal(warnings.length, 1, "a storage that takes nothing is warned about once");

    // The sidebar button uses RuneLite's looting-bag panel icon, served from public/runelite/.
    const LootButtonIcon = createLootTrackerNavigationButton(loot).icon!;
    const lootIconMarkup = renderToStaticMarkup(React.createElement(LootButtonIcon, { label: "Loot Tracker" }));
    assert.match(lootIconMarkup, /<img [^>]*src="\/runelite\/loot_tracker_icon\.png"/);
    assert.ok(existsSync(new URL("../public/runelite/loot_tracker_icon.png", import.meta.url)), "loot tracker icon ships in public/runelite/");

    // Setups capture exact slots, can be updated by name, and compare against bank contents.
    setups.saveCurrent("Raid");
    let setupState = setups.getState();
    assert.equal(setupState.setups.length, 1);
    assert.deepEqual(setupState.setups[0].inventory, [{ slot: 0, itemId: 4151, quantity: 1 }]);
    assert.deepEqual(setupState.setups[0].equipment, [{ slot: 3, itemId: 4151, quantity: 1 }]);
    assert.equal(setups.getBankCounts().get(4151), 4);
    assert.equal(setups.isBankOpen(), true);
    setups.saveCurrent("raid");
    setupState = setups.getState();
    assert.equal(setupState.setups.length, 1, "saving with the same name updates the existing setup");
    const openStateVersion = setupState.version;
    bankOpen = false;
    for (const listener of interfaceClosedListeners) listener(12, 0, true);
    assert.ok(setups.getState().version > openStateVersion, "closing the bank notifies the setup panel");
    assert.equal(setups.isBankOpen(), false);
    const closedStateVersion = setups.getState().version;
    bankOpen = true;
    for (const listener of groupLoadedListeners) listener(12);
    assert.ok(setups.getState().version > closedStateVersion, "opening the bank notifies the setup panel");
    assert.equal(setups.isBankOpen(), true);
    assert.equal(configManager.getConfiguration(InventorySetupsConfig.group, "setups")?.includes("raid"), true);

    // A depleted equipment stack is not ready just because its item ID still matches.
    client.equipment.setSlot(13, 882, 100);
    setups.saveCurrent("Ammo");
    client.equipment.setSlot(13, 882, 99);
    const setupMarkup = renderToStaticMarkup(React.createElement(InventorySetupsPanel, { plugin: setups }));
    assert.ok(setupMarkup.includes("Need 1 more"), "equipment rows show the quantity shortfall");

    // Animation choice comes from the config dropdown; only open actions on door-like objects match.
    assert.equal(door.onMenuOptionClicked(openDoor), false);
    assert.deepEqual(playerAnimations, [[42, 423]]);
    configManager.setConfigValue(DoorKickerConfig, "animation", "PUNCH");
    assert.equal(door.onMenuOptionClicked({ ...openDoor, target: "Iron gate" }), false);
    assert.equal(door.onMenuOptionClicked({ ...openDoor, target: "Trap door" }), false);
    assert.equal(door.onMenuOptionClicked({ ...openDoor, target: "Bank chest" }), false);
    assert.equal(door.onMenuOptionClicked({ ...openDoor, option: "Close" }), false);
    assert.deepEqual(playerAnimations, [[42, 423], [42, 422], [42, 422]]);

    await pluginManager.setPluginEnabled(LootTrackerPlugin, false);
    fire(7192, [3010, 99, 4151, 1]);
    assert.deepEqual(loot.getState().sources, [], "a disabled tracker records nothing");
    await pluginManager.setPluginEnabled(InventorySetupsPlugin, false);
    await pluginManager.setPluginEnabled(DoorKickerPlugin, false);
    assert.equal(mutationListeners.size, 0, "loot tracking never listens to ground items");
    assert.equal(groupLoadedListeners.size, 0, "disabling inventory setups unsubscribes from interface load events");
    assert.equal(interfaceClosedListeners.size, 0, "disabling inventory setups unsubscribes from interface close events");
    console.log("Loot, inventory setup, and door animation checks passed.");
}

void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
