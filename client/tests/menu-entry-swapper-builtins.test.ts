import assert from "node:assert/strict";

import { MenuSwapperPlugin } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import {
    DesertAmuletMode,
    FairyRingMode,
    MenuEntrySwapperConfig,
    StairsMode,
} from "../game/plugins/menuswapper/MenuEntrySwapperConfig";
import { DEFAULT_SWAP_RULES, SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK, applyMenuSwaps } from "../game/plugins/menuswapper/menuSwaps";
import type { MenuSwapperPluginConfig, MenuSwapRules } from "../game/plugins/menuswapper/types";
import { MenuTargetType } from "../rs/MenuEntry";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import type { ConfigStorage } from "../runelite/client/config/ConfigStorage";
import { EventBus } from "../runelite/client/eventbus/EventBus";
import { PluginManager } from "../runelite/client/plugins/PluginManager";
import { chooseDefaultMenuEntry, type SimpleMenuEntry } from "../ui/menu/MenuEngine";

/** Menus as the game builds them, in display order (top first), with RuneLite's option names. */
const npc = (name: string, id: number, server: number, ...ops: string[]): SimpleMenuEntry[] =>
    ops.map((option) => ({ option, target: `<col=ffff00>${name}`, targetType: MenuTargetType.NPC, targetId: id, npcServerId: server }));
const loc = (name: string, id: number, ...ops: string[]): SimpleMenuEntry[] =>
    ops.map((option) => ({ option, target: `<col=00ffff>${name}`, targetType: MenuTargetType.LOC, targetId: id, mapX: 10, mapY: 10 }));
const obj = (name: string, id: number, ...ops: string[]): SimpleMenuEntry[] =>
    ops.map((option) => ({ option, target: `<col=ff9040>${name}`, targetType: MenuTargetType.OBJ, targetId: id, mapX: 11, mapY: 11 }));
const WALK: SimpleMenuEntry = { option: "Walk here", targetType: MenuTargetType.NONE };

const config: MenuSwapperPluginConfig = { enabled: true, swaps: {}, shiftSwaps: {} };
const world = (isShiftHeld = false, hintArrowNpc?: number) => ({ surface: "world" as const, menu: true as const, isShiftHeld, hintArrowNpc });
const run = (entries: SimpleMenuEntry[], rules: Partial<MenuSwapRules> = {}, shift = false, hint?: number) =>
    applyMenuSwaps(entries, world(shift, hint), config, () => {}, { ...DEFAULT_SWAP_RULES, ...rules });
const options = (entries: SimpleMenuEntry[]) => entries.map((e) => e.option);
const leftClick = (entries: SimpleMenuEntry[]) => chooseDefaultMenuEntry(entries)?.option;

// The settings are RuneLite's: keys, names, sections and defaults.
assert.equal(MenuEntrySwapperConfig.group, "menuentryswapper");
assert.equal(MenuEntrySwapperConfig.items.swapBank.keyName, "swapBanker");
assert.equal(DEFAULT_SWAP_RULES.swapBank, true);
assert.equal(DEFAULT_SWAP_RULES.swapBones, false);
assert.equal(DEFAULT_SWAP_RULES.swapFairyRing, FairyRingMode.LAST_DESTINATION);
assert.deepEqual(
    Object.values(MenuEntrySwapperConfig.items).filter((i) => i.section === "npcs").map((i) => i.name),
    ["Customizable left- and shift-click", "Shift-click Walk here", "Assignment", "Bank", "Chase", "Deposit items",
        "Essence mine teleport", "Exchange", "Help", "Pay", "Teleport to abyss", "Tempoross leave", "Trade", "Travel"],
    "the order of RuneLite's panel (position, then name)",
);
assert.deepEqual(MenuEntrySwapperConfig.items.swapFairyRing.enumLabels,
    { ZANARIS: "Zanaris", LAST_DESTINATION: "Last-Destination", CONFIGURE: "Configure", OFF: "Off" });
assert.deepEqual(MenuEntrySwapperConfig.items.swapKaramjaGlovesMode.enumLabels,
    { WEAR: "Wear", GEM_MINE: "Gem Mine", SLAYER_MASTER: "Slayer Master" }, "Text.titleCase");

// Bank (on by default): a banker's Bank trades places with Talk-to; Off leaves the menu alone.
const banker = () => [...npc("Banker", 3010, 1, "Talk-to", "Bank", "Collect", "Examine"), WALK];
assert.deepEqual(options(run(banker())), ["Bank", "Talk-to", "Collect", "Examine", "Walk here"]);
assert.deepEqual(options(run(banker(), { swapBank: false })), options(banker()));

// A swap stays on its own target: a goblin's Talk-to above the banker never takes the banker's Bank.
const mixed = [...npc("Goblin", 655, 2, "Attack", "Talk-to"), ...banker()];
assert.deepEqual(options(run(mixed)).slice(0, 4), ["Attack", "Talk-to", "Bank", "Talk-to"]);

// The NPC with the hint arrow keeps Talk-to (it usually needs it for a clue).
assert.equal(leftClick(run(banker(), {}, false, 1)), "Talk-to");
assert.equal(leftClick(run(banker(), {}, false, 9)), "Bank");

// Slayer master: Assignment is set up before Trade, so it wins.
const master = npc("Turael", 401, 3, "Talk-to", "Assignment", "Trade", "Rewards", "Examine");
assert.equal(leftClick(run(master)), "Assignment");
assert.equal(leftClick(run(master, { swapAssignment: false })), "Trade");

// Farmer: "Pay (north)" contains "pay (", so it wins over Trade too.
assert.equal(leftClick(run(npc("Elstan", 2663, 4, "Talk-to", "Pay (north)", "Pay (south)", "Trade", "Examine"))), "Pay (north)");

// Essence mine NPCs and the Mage of Zamorak (strict target names).
assert.equal(leftClick(run(npc("Aubury", 2886, 5, "Talk-to", "Trade", "Teleport"), { swapTrade: false })), "Talk-to", "off by default");
assert.equal(leftClick(run(npc("Aubury", 2886, 5, "Talk-to", "Trade", "Teleport"), { swapTrade: false, swapEssenceMineTeleport: true })), "Teleport");
assert.equal(leftClick(run(npc("Mage of Zamorak", 2581, 6, "Talk-to", "Trade", "Teleport"))), "Teleport");

// Fairy ring: Last-destination by default, Configure, Zanaris, or Off.
const ring = () => loc("Fairy ring", 29495, "Zanaris", "Configure", "Last-destination (BKR)", "Examine");
assert.equal(leftClick(run(ring())), "Last-destination (BKR)");
assert.equal(leftClick(run(ring(), { swapFairyRing: FairyRingMode.CONFIGURE })), "Configure");
assert.equal(leftClick(run(ring(), { swapFairyRing: FairyRingMode.OFF })), "Zanaris");

// Stairs: left-click and shift-click each have their own choice.
const stairs = () => loc("Staircase", 16671, "Climb", "Climb-up", "Climb-down", "Examine");
assert.equal(leftClick(run(stairs())), "Climb", "Climb by default");
assert.equal(leftClick(run(stairs(), { swapStairsLeftClick: StairsMode.CLIMB_DOWN })), "Climb-down");
assert.equal(leftClick(run(stairs(), { swapStairsShiftClick: StairsMode.CLIMB_UP })), "Climb");
assert.equal(leftClick(run(stairs(), { swapStairsShiftClick: StairsMode.CLIMB_UP }, true)), "Climb-up");

// Held items: Desert amulet 4's teleports, bones and herbs.
const item = (name: string, id: number, ...ops: string[]) => ({
    entries: ops.map((option): SimpleMenuEntry => ({ option, target: `<col=ff9040>${name}` })),
    context: { surface: "inventory" as const, menu: false, isShiftHeld: false, target: { type: MenuTargetType.ITEM, id, name } },
});
const held = (i: ReturnType<typeof item>, rules: Partial<MenuSwapRules> = {}) =>
    leftClick(applyMenuSwaps(i.entries, i.context, config, () => {}, { ...DEFAULT_SWAP_RULES, ...rules }));
const amulet = item("Desert amulet 4", 13136, "Wear", "Nardah", "Kalphite Cave", "Use", "Drop", "Examine");
assert.equal(held(amulet), "Wear");
assert.equal(held(amulet, { swapDesertAmuletMode: DesertAmuletMode.NARDAH }), "Nardah");
assert.equal(held(amulet, { swapDesertAmuletMode: DesertAmuletMode.KALPHITE_CAVE }), "Kalphite Cave");
assert.equal(held(item("Bones", 526, "Bury", "Use", "Drop", "Examine"), { swapBones: true }), "Use");
assert.equal(held(item("Grimy guam leaf", 199, "Clean", "Use", "Drop", "Examine"), { swapHerbs: true }), "Use");

// Shift-click Walk here, per kind of target, only while Shift is held.
const scene = () => [...npc("Banker", 3010, 1, "Talk-to", "Bank"), ...loc("Bank booth", 10355, "Bank", "Collect"), ...obj("Coins", 995, "Take"), WALK];
// The banker's options move below Walk here in the opened menu (RuneLite sorts them there), so the
// booth's Bank is the left-click.
assert.deepEqual(
    run(scene(), { npcShiftClickWalkHere: true }, true).filter((e) => !e.subEntries).map((e) => `${e.option} ${e.target ?? ""}`.trim()),
    ["Bank <col=00ffff>Bank booth", "Collect <col=00ffff>Bank booth", "Take <col=ff9040>Coins", "Walk here",
        "Bank <col=ffff00>Banker", "Talk-to <col=ffff00>Banker"],
);
// Only the ops are lowered; each goes just below its target's own Examine, as the client sorts them.
assert.deepEqual(
    options(run([...npc("Goblin", 655, 2, "Attack"), WALK, ...npc("Goblin", 655, 2, "Examine"), { option: "Cancel" }],
        { npcShiftClickWalkHere: true }, true).filter((e) => !e.subEntries)),
    ["Walk here", "Examine", "Attack", "Cancel"],
);
// A saved shift-click swap keeps the target above Walk here (RuneLite: customOption != null).
const shiftSaved = { ...config, shiftSwaps: { "npc:3010": { option: "Collect", name: "Banker" } } };
{
    const menu = options(applyMenuSwaps(banker(), world(true), shiftSaved, () => {}, { ...DEFAULT_SWAP_RULES, npcShiftClickWalkHere: true }));
    assert.equal(menu[0], "Collect");
    assert.ok(menu.indexOf("Talk-to") < menu.indexOf("Walk here"), "the banker's options stay above Walk here");
}
assert.equal(leftClick(run(scene(), { npcShiftClickWalkHere: true, objectShiftClickWalkHere: true, groundItemShiftClickWalkHere: true }, true)), "Walk here");
assert.equal(leftClick(run(scene(), { npcShiftClickWalkHere: true }, false)), "Bank");

// "Customizable" off: no Swap submenus for that kind of target.
const subs = (entries: SimpleMenuEntry[], rules: Partial<MenuSwapRules>) =>
    options(run(entries, rules, true)).filter((o) => o === SWAP_LEFT_CLICK || o === SWAP_SHIFT_CLICK);
assert.deepEqual(subs(banker(), {}), [SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK]);
assert.deepEqual(subs(banker(), { npcCustomization: false }), []);
assert.deepEqual(subs(stairs(), { objectCustomization: false }), []);
assert.deepEqual(subs(obj("Coins", 995, "Take", "Examine"), {}), [], "ground items have no custom swaps, as RuneLite");
const whip = item("Abyssal whip", 4151, "Wield", "Use", "Drop", "Examine");
const whipSwap = { ...config, swaps: { "item:4151": { option: "Drop", name: "Abyssal whip" } } };
assert.equal(leftClick(applyMenuSwaps(whip.entries, whip.context, whipSwap, () => {}, DEFAULT_SWAP_RULES)), "Drop");
assert.equal(leftClick(applyMenuSwaps(whip.entries, whip.context, whipSwap, () => {}, { ...DEFAULT_SWAP_RULES, leftClickCustomization: false })), "Wield",
    "a held item's swap needs Customizable left-click");

// The plugin reads its settings from the config manager and sees changes at once.
class MemoryStorage implements ConfigStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string) { return this.values.get(key) ?? null; }
    setItem(key: string, value: string) { this.values.set(key, value); }
    removeItem(key: string) { this.values.delete(key); }
    key(index: number) { return [...this.values.keys()][index] ?? null; }
    get length() { return this.values.size; }
}
void (async () => {
    const bus = new EventBus();
    const configManager = new ConfigManager(bus, new MemoryStorage());
    const manager = new PluginManager(bus, configManager);
    manager.loadCorePlugins([MenuSwapperPlugin]);
    await manager.setPluginEnabled(MenuSwapperPlugin, true);
    const plugin = manager.getPlugin(MenuSwapperPlugin)!;
    const viaPlugin = () => leftClick(plugin.transformMenuEntries(banker(), { surface: "world", menu: true }));
    assert.equal(viaPlugin(), "Bank");
    configManager.setConfiguration("menuentryswapper", "swapBanker", false);
    assert.equal(viaPlugin(), "Talk-to", "a changed setting applies at once");
    configManager.setConfiguration("menuentryswapper", "swapBanker", true);
    assert.equal(viaPlugin(), "Bank");

    console.log("menu-entry-swapper-builtins: ok");
})().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});

// With Shift held only shift-click swaps count; a left-click swap never applies (RuneLite reads
// the shift-click setting alone), so the built-in swap and the game's own shift-drop stay.
{
    const leftSaved = (key: string, option: string, name: string) => ({ ...config, swaps: { [key]: { option, name } } });
    assert.equal(leftClick(applyMenuSwaps(banker(), world(true), leftSaved("npc:3010", "Collect", "Banker"), () => {})), "Bank");
    assert.equal(leftClick(applyMenuSwaps(banker(), world(false), leftSaved("npc:3010", "Collect", "Banker"), () => {})), "Collect");
    const climb = leftSaved("loc:16671", "Climb-up", "Staircase");
    assert.equal(leftClick(applyMenuSwaps(stairs(), world(true), climb, () => {}, { ...DEFAULT_SWAP_RULES, swapStairsShiftClick: StairsMode.CLIMB_DOWN })), "Climb-down");
    const shark = item("Shark", 385, "Eat", "Use", "Drop", "Examine");
    const sharkUse = leftSaved("item:385", "Use", "Shark");
    const shifted = { ...shark.context, isShiftHeld: true };
    assert.equal(leftClick(applyMenuSwaps(shark.entries, shifted, sharkUse, () => {})), "Eat", "no shift swap: the menu is left alone");
    assert.equal(leftClick(applyMenuSwaps(shark.entries, shark.context, sharkUse, () => {})), "Use");
}

// Saved swaps with targets overlapping, as RuneLite: an object's option goes to the top of the
// whole menu; an NPC's passes NPCs stacked above it but not an object or Walk here.
{
    const saved = (key: string, option: string, name: string) => ({ ...config, swaps: { [key]: { option, name } } });
    const overlap = () => [...npc("Banker", 3010, 1, "Talk-to", "Bank"), ...loc("Bank booth", 10357, "Bank", "Collect"), WALK];
    const booth = applyMenuSwaps(overlap(), world(), saved("loc:10357", "Collect", "Bank booth"), () => {}, { ...DEFAULT_SWAP_RULES, swapBank: false });
    assert.equal(chooseDefaultMenuEntry(booth)?.targetId, 10357);
    assert.equal(leftClick(booth), "Collect");
    const stacked = () => [...npc("Grand Exchange Clerk", 2148, 7, "Talk-to", "Exchange"), ...npc("Banker", 3010, 1, "Talk-to", "Bank", "Collect"), WALK];
    const clerk = applyMenuSwaps(stacked(), world(), saved("npc:3010", "Collect", "Banker"), () => {}, { ...DEFAULT_SWAP_RULES, swapBank: false, swapExchange: false });
    assert.deepEqual([leftClick(clerk), chooseDefaultMenuEntry(clerk)?.targetId], ["Collect", 3010]);
    const underBooth = () => [...loc("Bank booth", 10357, "Bank", "Collect"), ...npc("Banker", 3010, 1, "Talk-to", "Bank", "Collect"), WALK];
    const blocked = applyMenuSwaps(underBooth(), world(), saved("npc:3010", "Collect", "Banker"), () => {}, { ...DEFAULT_SWAP_RULES, swapBank: false });
    assert.equal(chooseDefaultMenuEntry(blocked)?.targetId, 10357, "an NPC swap never passes an object above it");
}

// An object with a saved swap gets no built-in swaps on its other options (RuneLite returns early).
{
    const configure = { ...config, swaps: { "loc:29495": { option: "Configure", name: "Fairy ring" } } };
    assert.deepEqual(options(applyMenuSwaps(ring(), world(), configure, () => {})),
        ["Configure", "Zanaris", "Last-destination (BKR)", "Examine"]);
    // The Stairs left-click setting would swap Climb with Climb-down; the saved swap stops it.
    const climbUp = { ...config, swaps: { "loc:16671": { option: "Climb-up", name: "Staircase" } } };
    const steps = loc("Staircase", 16671, "Climb-up", "Climb", "Climb-down", "Examine");
    const down = { ...DEFAULT_SWAP_RULES, swapStairsLeftClick: StairsMode.CLIMB_DOWN };
    assert.deepEqual(options(applyMenuSwaps(steps, world(), climbUp, () => {}, down)), ["Climb-up", "Climb", "Climb-down", "Examine"]);
    assert.deepEqual(options(applyMenuSwaps(steps, world(), config, () => {}, down)), ["Climb-up", "Climb-down", "Climb", "Examine"]);
}
