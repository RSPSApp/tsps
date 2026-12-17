import { strict as assert } from "node:assert";

import { ClientState } from "../game/ClientState";
import { MenuTargetType } from "../rs/MenuEntry";
import { chooseDefaultMenuEntry, type SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { MenuSwapperPlugin, swapMessage } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import { widgetEntriesToSimple } from "../ui/menu/MenuBridge";
import { mapVariation } from "@runelite/client/game/ItemVariationMapping";
import {
    SWAP_LEFT_CLICK,
    SWAP_SHIFT_CLICK,
    DEFAULT_SWAP_RULES,
    applyMenuSwaps,
    plainTargetName,
    javaHashCode,
    type SaveSwap,
} from "../game/plugins/menuswapper/menuSwaps";
import type { MenuSwapperPluginConfig } from "../game/plugins/menuswapper/types";

const BANKER = 3010;
const GOBLIN = 655;

const npc = (option: string, id: number, server: number, name: string): SimpleMenuEntry => ({
    option,
    target: `<col=ffff00>${name}`,
    targetType: MenuTargetType.NPC,
    targetId: id,
    npcServerId: server,
});

/** A world menu: a banker's options, then a goblin's, then Walk here (display order). */
const worldMenu = (): SimpleMenuEntry[] => [
    npc("Talk-to", BANKER, 1, "Banker"),
    npc("Bank", BANKER, 1, "Banker"),
    npc("Collect", BANKER, 1, "Banker"),
    npc("Attack", GOBLIN, 2, "Goblin  (level-2)"),
    npc("Talk-to", GOBLIN, 2, "Goblin  (level-2)"),
    { option: "Walk here", targetType: MenuTargetType.NONE },
    npc("Examine", BANKER, 1, "Banker"),
];

const config = (overrides: Partial<MenuSwapperPluginConfig> = {}): MenuSwapperPluginConfig => ({
    enabled: true,
    swaps: {},
    shiftSwaps: {},
    ...overrides,
});

const noSave: SaveSwap = () => {};
/** RuneLite's defaults with its built-in "Bank" swap off, so only saved swaps move the banker. */
const noBank = { ...DEFAULT_SWAP_RULES, swapBank: false };
const swaps = (entries: SimpleMenuEntry[], context: Parameters<typeof applyMenuSwaps>[1], c: MenuSwapperPluginConfig, save: SaveSwap = noSave) =>
    applyMenuSwaps(entries, context, c, save, noBank);
const world = (isShiftHeld = false) => ({
    surface: "world" as const,
    menu: true as const,
    isShiftHeld,
});
const options = (entries: SimpleMenuEntry[]) => entries.map((e) => e.option);
const leftClick = (entries: SimpleMenuEntry[]) => chooseDefaultMenuEntry(entries)?.option;

// Nothing configured: the menu is unchanged.
const untouched = worldMenu();
assert.deepEqual(swaps(untouched, world(), config(), noSave), untouched);

// A saved swap moves the option to its target's first slot: it becomes the left-click.
const banked = swaps(
    worldMenu(),
    world(),
    config({ swaps: { [`npc:${BANKER}`]: { option: "Bank", name: "Banker" } } }),
    noSave,
);
assert.deepEqual(options(banked), [
    "Bank",
    "Talk-to",
    "Collect",
    "Attack",
    "Talk-to",
    "Walk here",
    "Examine",
]);
assert.equal(leftClick(banked), "Bank");

// As RuneLite, an NPC's swapped option trades places with the top of the NPC ops above it, so a
// goblin stacked under a banker becomes the left-click.
const goblin = swaps(
    worldMenu(),
    world(),
    config({ swaps: { [`npc:${GOBLIN}`]: { option: "Talk-to", name: "Goblin" } } }),
    noSave,
);
assert.deepEqual(options(goblin).slice(0, 5), ["Talk-to", "Bank", "Collect", "Attack", "Talk-to"]);
assert.deepEqual([goblin[0].targetId, goblin[4].targetId], [GOBLIN, BANKER]);
assert.equal(leftClick(goblin), "Talk-to");
assert.equal(chooseDefaultMenuEntry(goblin)?.targetId, GOBLIN);

// The input menu and its entries are never modified (menus are cached).
const input = worldMenu();
const snapshot = JSON.stringify(input);
applyMenuSwaps(input, world(true), config(), noSave, DEFAULT_SWAP_RULES);
assert.equal(JSON.stringify(input), snapshot);

// RuneLite's built-in "Bank" swap (on by default) applies; a saved swap beats it; a missing option is a no-op.
assert.equal(leftClick(applyMenuSwaps(worldMenu(), world(), config(), noSave, DEFAULT_SWAP_RULES)), "Bank");
const collect = config({ swaps: { [`npc:${BANKER}`]: { option: "Collect", name: "Banker" } } });
assert.equal(leftClick(applyMenuSwaps(worldMenu(), world(), collect, noSave, DEFAULT_SWAP_RULES)), "Collect");
const missing = config({ swaps: { [`npc:${BANKER}`]: { option: "Pickpocket", name: "Banker" } } });
assert.deepEqual(
    options(swaps(worldMenu(), world(), missing)),
    options(worldMenu()),
);

// Disabled: nothing happens.
assert.deepEqual(
    swaps(worldMenu(), world(true), { ...collect, enabled: false }, noSave),
    worldMenu(),
);

// With Shift held, each target gets "Swap left-click" / "Swap shift-click" just below its
// Examine (as RuneLite; a target without Examine gets none) and never as the left-click.
const saved: Array<Parameters<SaveSwap>> = [];
const withSubmenus = swaps(
    [...worldMenu(), npc("Examine", GOBLIN, 2, "Goblin  (level-2)")],
    world(true),
    config(),
    (...args) => void saved.push(args),
);
assert.deepEqual(options(withSubmenus), [
    "Talk-to",
    "Bank",
    "Collect",
    "Attack",
    "Talk-to",
    "Walk here",
    "Examine",
    SWAP_LEFT_CLICK,
    SWAP_SHIFT_CLICK,
    "Examine",
    SWAP_LEFT_CLICK,
    SWAP_SHIFT_CLICK,
]);
const bankerSwap = withSubmenus[7];
assert.equal(bankerSwap.deprioritized, true);
assert.equal(bankerSwap.target, "Banker");
// Its current left-click (Talk-to) isn't offered, Walk here is, and Reset only shows once a swap is saved.
assert.deepEqual(options(bankerSwap.subEntries ?? []), ["Bank", "Collect", "Walk here"]);
assert.equal(leftClick(withSubmenus), "Talk-to");
bankerSwap.subEntries![0].onClick?.();
assert.deepEqual(saved, [["left", `npc:${BANKER}`, "Bank", "Banker", undefined]]);
assert.equal(withSubmenus[10].target, "Goblin", "the level is left out of the saved name");
// Attack is left to the game's own setting.
assert.deepEqual(options(withSubmenus[10].subEntries ?? []), ["Talk-to", "Walk here"]);
assert.equal(plainTargetName("<col=ffff00>Goblin<col=ff00>  (level-2)"), "Goblin");
// Debug accounts see an "(ID: …)" tag; it is not part of the name saved or shown in "Swap left-click …".
assert.equal(plainTargetName("<col=ffff00>Banker <col=ffffff>(ID: 1613)"), "Banker");
assert.equal(plainTargetName("<col=00ffff>Closed bank booth (ID: 10528 3091,3244)"), "Closed bank booth");
assert.equal(plainTargetName("<col=ffff00>Goblin<col=ff00>  (level-2) (ID: 655)"), "Goblin");
// With a swap saved: the saved option is hidden, Talk-to comes back, and Reset clears it.
const bankSaved = swaps(worldMenu(), world(true), config({ swaps: { [`npc:${BANKER}`]: { option: "Bank", name: "Banker" } } }), (...args) => void saved.push(args));
const savedSwap = bankSaved.find((e) => e.option === SWAP_LEFT_CLICK)!;
assert.deepEqual(options(savedSwap.subEntries ?? []), ["Talk-to", "Collect", "Walk here", "Reset"]);
savedSwap.subEntries![3].onClick?.();
assert.deepEqual(saved[1], ["left", `npc:${BANKER}`, null, "Banker", undefined]);
assert.deepEqual(options(bankSaved.find((e) => e.option === SWAP_SHIFT_CLICK)!.subEntries ?? []), ["Bank", "Collect", "Walk here"]);

// Only the opened menu gets submenus; the left-click/hover pass just reorders.
const inventory = (menu: boolean, isShiftHeld: boolean) => ({
    surface: "inventory" as const,
    menu,
    isShiftHeld,
    target: { type: MenuTargetType.ITEM, id: 4151, name: "Abyssal whip" },
});
const whip = (): SimpleMenuEntry[] => [
    { option: "Wield", target: "Abyssal whip" },
    { option: "Use", target: "Abyssal whip" },
    { option: "Drop", target: "Abyssal whip" },
    { option: "Examine", target: "Abyssal whip" },
    { option: "Cancel" },
];
assert.deepEqual(
    options(swaps(whip(), inventory(false, true), config(), noSave)),
    options(whip()),
);
const itemMenu = swaps(whip(), inventory(true, true), config(), noSave);
assert.deepEqual(options(itemMenu), [
    "Wield",
    "Use",
    "Drop",
    "Examine",
    SWAP_LEFT_CLICK,
    SWAP_SHIFT_CLICK,
    "Cancel",
]);
// The item's own left-click isn't offered as a left-click swap.
assert.deepEqual(options(itemMenu[4].subEntries ?? []), ["Use", "Drop"]);
assert.deepEqual(options(itemMenu[5].subEntries ?? []), ["Wield", "Use", "Drop"]);

// A shift-click swap pins the option, but only while Shift is held.
const shiftUse = config({ shiftSwaps: { "item:4151": { option: "Use", name: "Abyssal whip" } } });
const shifted = swaps(whip(), inventory(false, true), shiftUse, noSave);
assert.equal(shifted[0].option, "Use");
assert.equal(shifted[0].swapPinned, true);
assert.equal(leftClick(shifted), "Use");
assert.equal(leftClick(swaps(whip(), inventory(false, false), shiftUse, noSave)), "Wield");
// RuneLite saves an op's index, so of two ops with one name the saved one is picked.
const opNpc = (option: string, actionIndex: number): SimpleMenuEntry => ({ ...npc(option, BANKER, 1, "Banker"), actionIndex });
const twin = (): SimpleMenuEntry[] => [
    opNpc("Talk-to", 0),
    opNpc("Trade", 1),
    opNpc("Trade", 2),
    { option: "Walk here", targetType: MenuTargetType.NONE },
    npc("Examine", BANKER, 1, "Banker"),
];
const secondTrade = swaps(twin(), world(), config({ swaps: { [`npc:${BANKER}`]: { option: "Trade", name: "Banker", op: 2 } } }));
assert.equal(secondTrade[0].actionIndex, 2);
// The submenus offer each op once per op number, then Walk here; choosing one saves its op.
const twinSaved: Array<Parameters<SaveSwap>> = [];
const twinMenu = swaps(twin(), world(true), config(), (...args) => void twinSaved.push(args));
const twinLeft = twinMenu.find((e) => e.option === SWAP_LEFT_CLICK)!;
assert.deepEqual(options(twinLeft.subEntries!), ["Trade", "Trade", "Walk here"]);
twinLeft.subEntries![1].onClick?.();
twinLeft.subEntries![2].onClick?.();
assert.deepEqual(twinSaved, [
    ["left", `npc:${BANKER}`, "Trade", "Banker", 2],
    ["left", `npc:${BANKER}`, "Walk here", "Banker", -1],
]);
// The NPC's definition decides whether it has Attack (hidden by the game's setting, it isn't in
// the menu): an attackable NPC has no default op to leave out.
const withAttack = applyMenuSwaps(twin(), { ...world(true), npcActions: () => ["Talk-to", "Trade", "Trade", "Attack", null] }, config(), noSave, noBank);
assert.deepEqual(options(withAttack.find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!), ["Talk-to", "Trade", "Trade", "Walk here"]);
// A Walk here swap puts the NPC's ops below Walk here, Shift or not.
const walkHere = config({ swaps: { [`npc:${BANKER}`]: { option: "Walk here", name: "Banker", op: -1 } } });
const walked = swaps(twin(), world(false), walkHere);
assert.equal(leftClick(walked), "Walk here");
// (below its Examine; the built-in Trade swap still applies to them)
assert.deepEqual(options(walked), ["Walk here", "Examine", "Trade", "Talk-to", "Trade"]);
assert.equal(options(swaps(twin(), world(true), walkHere))[0], "Trade", "the left-click swap doesn't apply with Shift held");

// Objects: a multiloc's swaps are saved under its current form; every op is listed, the saved
// one too, then Walk here and Reset.
const loc = (option: string, actionIndex?: number): SimpleMenuEntry => ({
    option, target: "Bank booth", targetType: MenuTargetType.LOC, targetId: 100, mapX: 1, mapY: 1, actionIndex,
});
const booth = (): SimpleMenuEntry[] => [loc("Bank", 0), loc("Collect", 1), { option: "Walk here", targetType: MenuTargetType.NONE }, loc("Examine")];
const boothSaved: Array<Parameters<SaveSwap>> = [];
const boothMenu = applyMenuSwaps(
    booth(),
    { ...world(true), locSwapId: (id) => (id === 100 ? 200 : id) },
    config({ swaps: { "loc:200": { option: "Collect", name: "Bank booth", op: 1 } } }),
    (...args) => void boothSaved.push(args),
    noBank,
);
const boothLeft = boothMenu.find((e) => e.option === SWAP_LEFT_CLICK)!;
assert.deepEqual(options(boothLeft.subEntries!), ["Bank", "Collect", "Walk here", "Reset"]);
boothLeft.subEntries![0].onClick?.();
assert.deepEqual(boothSaved[0], ["left", "loc:200", "Bank", "Bank booth", 0, "loc:100"]);
assert.equal(
    leftClick(applyMenuSwaps(booth(), { ...world(), locSwapId: () => 200 }, config({ swaps: { "loc:200": { option: "Collect", name: "Bank booth", op: 1 } } }), noSave, noBank)),
    "Collect",
);
// A swap saved under a multiloc's base id (before swaps were keyed by form) still works, and
// setting or resetting that object's swap clears the old key.
const legacySaved: Array<Parameters<SaveSwap>> = [];
const legacyMenu = applyMenuSwaps(
    booth(),
    { ...world(true), locSwapId: () => 200 },
    config({ shiftSwaps: { "loc:100": { option: "Collect", name: "Bank booth", op: 1 } } }),
    (...args) => void legacySaved.push(args),
    noBank,
);
assert.equal(legacyMenu[0].option, "Collect");
const legacyShift = legacyMenu.find((e) => e.option === SWAP_SHIFT_CLICK)!;
assert.equal(legacyShift.subEntries!.at(-1)!.option, "Reset");
legacyShift.subEntries!.at(-1)!.onClick?.();
assert.deepEqual(legacySaved[0], ["shift", "loc:200", null, "Bank booth", undefined, "loc:100"]);
const legacyPlugin = new MenuSwapperPlugin({
    load: () => ({ shiftSwaps: { "loc:100": { option: "Collect", name: "Bank booth", op: 1 } } }) as any,
    save: () => {},
});
legacyPlugin.setSwap("shift", "loc:200", null, "Bank booth", undefined, "loc:100");
assert.deepEqual(legacyPlugin.getState().config.shiftSwaps, {});

// An object's fifth op (sorted below Walk here when not swapped) takes the left-click once swapped.
const altar = (): SimpleMenuEntry[] => [loc("Pray-at", 0), { option: "Walk here", targetType: MenuTargetType.NONE }, loc("Venerate", 4), loc("Examine")];
assert.equal(leftClick(altar()), "Pray-at");
const altarSwapped = swaps(altar(), world(), config({ swaps: { "loc:100": { option: "Venerate", name: "Bank booth", op: 4 } } }));
assert.equal(altarSwapped[0].option, "Venerate");
assert.equal(leftClick(altarSwapped), "Venerate");

// The left click is always the top row, as RuneLite. An NPC's shift swap only climbs past NPC
// ops, so a door above the banker keeps the click.
const door = (option: string, actionIndex: number): SimpleMenuEntry => ({
    option, target: "Door", targetType: MenuTargetType.LOC, targetId: 500, mapX: 3, mapY: 3, actionIndex,
});
const doorAboveBanker = swaps(
    [door("Open", 0), ...worldMenu()],
    world(true),
    config({ shiftSwaps: { [`npc:${BANKER}`]: { option: "Collect", name: "Banker", op: 2 } } }),
);
assert.equal(doorAboveBanker[0].option, "Open");
assert.equal(leftClick(doorAboveBanker), "Open");
// A pinned swap (a chest's fifth op) pushed down by a later swap (the door's) loses the click.
const chest = (option: string, actionIndex: number): SimpleMenuEntry => ({
    option, target: "Chest", targetType: MenuTargetType.LOC, targetId: 600, mapX: 4, mapY: 4, actionIndex,
});
const twoSwaps = swaps(
    [door("Open", 0), door("Lock", 1), chest("Open", 0), { option: "Walk here", targetType: MenuTargetType.NONE }, chest("Search", 4)],
    world(),
    config({ swaps: { "loc:500": { option: "Lock", name: "Door", op: 1 }, "loc:600": { option: "Search", name: "Chest", op: 4 } } }),
);
assert.equal(leftClick(twoSwaps), twoSwaps[0].option);
assert.equal(twoSwaps.filter((e) => e.swapPinned).length <= 1, true);

// An object op's sub-ops (a fairy ring's favourites) are listed after it, saved as RuneLite's
// packSubID; the saved one puts a copy of its row on top as the left-click.
const picked: string[] = [];
const ringRow = (option: string, subOp: number): SimpleMenuEntry => ({
    option, subOp, target: "Fairy ring", targetType: MenuTargetType.LOC, targetId: 300, mapX: 2, mapY: 2, onClick: () => void picked.push(option),
});
const ring = (): SimpleMenuEntry[] => [
    { ...loc("Zanaris", 0), target: "Fairy ring", targetId: 300, mapX: 2, mapY: 2 },
    { ...loc("Configure", 1), target: "Fairy ring", targetId: 300, mapX: 2, mapY: 2, subEntries: [ringRow("AIQ", 1), ringRow("CKR", 3)] },
    { option: "Walk here", targetType: MenuTargetType.NONE },
    { ...loc("Examine"), target: "Fairy ring", targetId: 300, mapX: 2, mapY: 2 },
];
const ringSaved: Array<Parameters<SaveSwap>> = [];
const ringMenu = applyMenuSwaps(ring(), world(true), config(), (...args) => void ringSaved.push(args), noBank);
const ringLeft = ringMenu.find((e) => e.option === SWAP_LEFT_CLICK)!;
assert.deepEqual(options(ringLeft.subEntries!), ["Zanaris", "Configure", "AIQ", "CKR", "Walk here"]);
ringLeft.subEntries![3].onClick?.();
// Saved by the favourite's own slot (3; slot 2 is empty), as RuneLite.
assert.deepEqual(ringSaved[0], ["left", "loc:300", "CKR", "Fairy ring", (3 << 8) | 1]);
const ckr = config({ swaps: { "loc:300": { option: "CKR", name: "Fairy ring", op: (3 << 8) | 1 } } });
const ringSwapped = applyMenuSwaps(ring(), world(), ckr, noSave, noBank);
assert.deepEqual(options(ringSwapped), ["CKR", "Zanaris", "Configure", "Walk here", "Examine"]);
chooseDefaultMenuEntry(ringSwapped)?.onClick?.();
assert.deepEqual(picked, ["CKR"], "the left-click answers the sub-op's row");
// The shift menu doesn't list the copy as another option.
assert.deepEqual(
    options(applyMenuSwaps(ring(), world(true), ckr, noSave, noBank).find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!),
    ["Zanaris", "Configure", "AIQ", "CKR", "Walk here", "Reset"],
);
// A favourite that is no longer there leaves the menu as it was.
const gone = config({ swaps: { "loc:300": { option: "BKS", name: "Fairy ring", op: (5 << 8) | 1 } } });
assert.deepEqual(options(applyMenuSwaps(ring(), world(), gone, noSave, noBank)), ["Zanaris", "Configure", "Walk here", "Examine"]);

// Held items, as RuneLite's configureItems: ops by number with Use after the 4th, the default op
// (first of ops 1-3; with Shift the item's shift-click op) left out, swaps keyed by base variation.
const held = (id: number, shiftClickOp: number) => ({
    surface: "inventory" as const,
    menu: true,
    isShiftHeld: true,
    target: { type: MenuTargetType.ITEM, id, name: "Amulet of glory(4)", held: { shiftClickOp } },
});
const glory = (): SimpleMenuEntry[] =>
    [
        { option: "Wear", opIndex: 3 },
        { option: "Use", opIndex: 5 },
        { option: "Rub", opIndex: 6 },
        { option: "Drop", opIndex: 7 },
        { option: "Examine", opIndex: 10 },
        { option: "Cancel" },
    ].map((e) => ({ ...e, target: "Amulet of glory(4)" })) as SimpleMenuEntry[];
const gloryLeftSaved: Array<Parameters<SaveSwap>> = [];
const gloryMenu = swaps(glory(), held(1712, 4), config(), (...args) => void gloryLeftSaved.push(args));
assert.deepEqual(options(gloryMenu.find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!), ["Rub", "Use", "Drop"]);
assert.deepEqual(options(gloryMenu.find((e) => e.option === SWAP_SHIFT_CLICK)!.subEntries!), ["Wear", "Rub", "Use"]);
gloryMenu.find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries![0].onClick?.();
assert.deepEqual(gloryLeftSaved[0], ["left", "item:1704", "Rub", "Amulet of glory(4)", 3]);
// Every charge shares the swap.
const rub = config({ swaps: { "item:1704": { option: "Rub", name: "Amulet of glory", op: 3 } } });
assert.equal(leftClick(swaps(glory(), { ...held(1710, 4), isShiftHeld: false, menu: false }, rub)), "Rub");
// A held op's sub-ops (a glory's Rub destinations) follow it, saved as RuneLite's name hash; the
// saved one puts a copy of its row on top, pinned with its row, as the left click.
assert.equal(javaHashCode("ab"), 3105);
assert.equal(javaHashCode("Edgeville"), -2045578347, "as Java's \"Edgeville\".hashCode()");
const rubRows = (): SimpleMenuEntry[] =>
    glory().map((e) => (e.option === "Rub" ? ({ ...e, subOptions: ["Edgeville", "Karamja"] } as SimpleMenuEntry) : e));
const rowsSaved: Array<Parameters<SaveSwap>> = [];
const rowsMenu = swaps(rubRows(), held(1712, 4), config(), (...args) => void rowsSaved.push(args));
const rowsLeft = rowsMenu.find((e) => e.option === SWAP_LEFT_CLICK)!;
assert.deepEqual(options(rowsLeft.subEntries!), ["Rub", "Edgeville", "Karamja", "Use", "Drop"]);
rowsLeft.subEntries![2].onClick?.();
assert.deepEqual(rowsSaved[0], ["left", "item:1704", "Karamja", "Amulet of glory(4)", javaHashCode("Karamja")]);
const toKaramja = config({ swaps: { "item:1704": { option: "Karamja", name: "Amulet of glory", op: javaHashCode("Karamja") } } });
const karamja = swaps(rubRows(), { ...held(1710, 4), isShiftHeld: false, menu: false }, toKaramja);
assert.deepEqual(options(karamja), ["Karamja", "Wear", "Use", "Rub", "Drop", "Examine", "Cancel"]);
assert.equal(chooseDefaultMenuEntry(karamja), karamja[0]);
assert.equal(karamja[0].opSubIndex, 2, "the row the left click sends");
// A blank sub-op slot keeps the rows after it on their real numbers.
const gapRows = glory().map((e) => (e.option === "Rub" ? ({ ...e, subOptions: ["Edgeville", "", "Karamja"] } as SimpleMenuEntry) : e));
const gapKaramja = swaps(gapRows, { ...held(1710, 4), isShiftHeld: false, menu: false }, toKaramja);
assert.equal(gapKaramja[0].option, "Karamja");
assert.equal(gapKaramja[0].opSubIndex, 3, "the blank slot still counts");
assert.equal((karamja[0] as any).opIndex, 6, "with its op");
assert.equal((karamja[0] as any).subOptions, undefined, "the copy is one row, not a submenu");
// The saved row isn't offered again; Reset is.
const savedRows = swaps(rubRows(), held(1712, 4), toKaramja).find((e) => e.option === SWAP_LEFT_CLICK)!;
assert.deepEqual(options(savedRows.subEntries!), ["Rub", "Edgeville", "Use", "Drop", "Reset"]);
// The live menu goes through the swaps twice: as widget entries (subOptions), then as the menu
// MenuBridge built from them (subEntries). The Swap submenu lists the rows from either; the
// second pass adds no second copy of the row.
const asMapped = (entries: SimpleMenuEntry[]) =>
    entries.map((e) => {
        const { subOptions, ...rest } = e as SimpleMenuEntry & { subOptions?: string[] };
        return subOptions ? ({ ...rest, subEntries: subOptions.map((option) => ({ option, target: "" })) } as SimpleMenuEntry) : e;
    });
assert.deepEqual(options(swaps(asMapped(rubRows()), held(1712, 4), config()).find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!),
    ["Rub", "Edgeville", "Karamja", "Use", "Drop"]);
const secondPass = swaps(asMapped(karamja), { ...held(1710, 4), isShiftHeld: false, menu: true }, toKaramja);
assert.deepEqual(options(secondPass), ["Karamja", "Wear", "Use", "Rub", "Drop", "Examine", "Cancel"], "one Karamja row");
// A shift-click row swap, shift held: the second pass's Swap submenus come from the real Rub, not
// from its pinned copy on top (which shares Rub's op).
const shiftKaramja = config({ shiftSwaps: { "item:1704": { option: "Karamja", name: "Amulet of glory", op: javaHashCode("Karamja") } } });
const shiftFirst = swaps(rubRows(), { ...held(1712, 4), menu: false }, shiftKaramja);
assert.equal(shiftFirst[0].option, "Karamja");
const shiftSecond = swaps(asMapped(shiftFirst), held(1712, 4), shiftKaramja);
assert.deepEqual(options(shiftSecond.find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!), ["Rub", "Edgeville", "Karamja", "Use", "Drop"]);
assert.deepEqual(options(shiftSecond.find((e) => e.option === SWAP_SHIFT_CLICK)!.subEntries!), ["Wear", "Rub", "Edgeville", "Use", "Reset"]);
// A row that is gone leaves the menu as it was.
assert.deepEqual(options(swaps(glory(), { ...held(1710, 4), isShiftHeld: false, menu: false }, toKaramja)), options(glory()));

// A Use swap moves Use to the top and the ops above it down one, in order (RuneLite's swap loop).
const bag = (): SimpleMenuEntry[] =>
    [{ option: "Fill", opIndex: 2 }, { option: "Empty", opIndex: 3 }, { option: "Use", opIndex: 5 }, { option: "Check", opIndex: 4 }, { option: "Drop", opIndex: 7 }, { option: "Examine", opIndex: 10 }, { option: "Cancel" }]
        .map((e) => ({ ...e, target: "Coal bag" })) as SimpleMenuEntry[];
const useBag = config({ swaps: { [`item:${mapVariation(12019)}`]: { option: "Use", name: "Coal bag", op: -1 } } });
const bagHeld = { ...held(12019, -1), isShiftHeld: false, menu: false, target: { ...held(12019, -1).target, name: "Coal bag" } };
const usedBag = swaps(bag(), bagHeld, useBag);
assert.deepEqual(options(usedBag), ["Use", "Fill", "Empty", "Check", "Drop", "Examine", "Cancel"]);
assert.equal(leftClick(usedBag), "Use");
// Tap-to-drop's extra Drop (no op number) isn't listed twice.
const tapDrop = [{ option: "Drop", target: "Amulet of glory(4)", opIndex: 1 } as SimpleMenuEntry, ...glory()];
assert.deepEqual(options(swaps(tapDrop, held(1712, 4), config()).find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!), ["Rub", "Use", "Drop"]);
// An entry another plugin adds to a held item (no op number) isn't a swap choice.
const tagged = [...glory().slice(0, 4), { option: "Tag", target: "Amulet of glory(4)" } as SimpleMenuEntry, ...glory().slice(4)];
assert.deepEqual(options(swaps(tagged, held(1712, 4), config()).find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!), ["Rub", "Use", "Drop"]);
// Without a shift-click op, the shift submenu hides the same default as the left one.
assert.deepEqual(options(swaps(glory(), held(1712, -1), config()).find((e) => e.option === SWAP_SHIFT_CLICK)!.subEntries!), ["Rub", "Use", "Drop"]);
// The item definition's first op wins over the menu (op 0 here is hidden from the menu).
const fromDef = { ...held(1712, -1), target: { ...held(1712, -1).target, held: { shiftClickOp: -1, firstOp: 0 } } };
assert.deepEqual(options(swaps(glory(), fromDef, config()).find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!), ["Wear", "Rub", "Use", "Drop"]);
// An item with none of ops 1-3 has no default (RuneLite's defaultOp -1), so Use isn't offered.
const dropOnly = (): SimpleMenuEntry[] =>
    [{ option: "Use", opIndex: 5 }, { option: "Drop", opIndex: 7 }, { option: "Examine", opIndex: 10 }, { option: "Cancel" }]
        .map((e) => ({ ...e, target: "Ashes" })) as SimpleMenuEntry[];
const ashes = { ...held(592, -1), target: { ...held(592, -1).target, name: "Ashes", held: { shiftClickOp: -1, firstOp: -1 } } };
assert.deepEqual(options(swaps(dropOnly(), ashes, config()).find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!), ["Drop"]);

// The opened inventory menu (MenuBridge) keeps each entry's op, which the submenus depend on.
const bridged = widgetEntriesToSimple(
    [
        { option: "Wear", target: "Amulet of glory(4)", opIndex: 3 },
        { option: "Use", target: "Amulet of glory(4)", opIndex: 5 },
        { option: "Rub", target: "Amulet of glory(4)", opIndex: 6 },
        { option: "Drop", target: "Amulet of glory(4)", opIndex: 7 },
        { option: "Examine", target: "Amulet of glory(4)", opIndex: 10 },
    ] as any,
    { ui: {}, chosenWidget: { uid: 149 << 16, parentUid: 149 << 16, childIndex: 0, itemId: 1712 }, scheduleRender: () => undefined } as any,
);
assert.deepEqual(bridged.map((e) => e.opIndex), [3, 5, 6, 7, 10]);
assert.deepEqual(options(swaps(bridged, held(1712, 4), config()).find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries!), ["Rub", "Use", "Drop"]);

// RuneLite's chat messages.
assert.equal(swapMessage("left", "npc:1", "Bank", "Banker"), "The default left click option for 'Banker' has been set to 'Bank'.");
assert.equal(swapMessage("shift", "loc:1", "Walk here", "Bank booth"), "The default shift click option for 'Bank booth' has been set to Walk here.");
assert.equal(swapMessage("left", "npc:1", null, "Banker"), "The default left click option for 'Banker' has been reset.");
assert.equal(swapMessage("left", "item:1704", "Rub", "Amulet of glory(4)"), "The default held left click option for 'Amulet of glory(4)' has been set to 'Rub'.");
assert.equal(swapMessage("shift", "item:1704", null, "Amulet of glory(4)"), "The default held shift-click option for 'Amulet of glory(4)' has been reset.");

// The plugin saves, clears and persists swaps.
let persisted: MenuSwapperPluginConfig | undefined;
const plugin = new MenuSwapperPlugin({
    load: () => ({ presets: { trade: true } } as any),
    save: (c) => (persisted = c),
});
assert.equal("presets" in plugin.getState().config, false, "the old presets are dropped");
// Item swaps saved under an exact id before are moved to the base variation RuneLite uses.
const migrated = new MenuSwapperPlugin({
    load: () => ({ swaps: { "item:1712": { option: "Rub", name: "Amulet of glory(4)" }, "item:1710": { option: "Wear", name: "Amulet of glory(3)" }, "item:1704": { option: "Remove", name: "Amulet of glory" }, "npc:1": { option: "Bank", name: "Banker" } } }) as any,
    save: () => {},
}).getState().config.swaps;
assert.deepEqual(Object.keys(migrated).sort(), ["item:1704", "npc:1"]);
assert.equal(migrated["item:1704"].option, "Remove", "a swap already under the base id is kept");
// Ground-item swaps from the old plugin are dropped: RuneLite has none, so they could not be seen or reset.
const ground = new MenuSwapperPlugin({
    load: () => ({ swaps: { "obj:995": { option: "Light", name: "Coins" }, "npc:1": { option: "Bank", name: "Banker" } }, shiftSwaps: { "obj:995": { option: "Take", name: "Coins" } } }) as any,
    save: () => {},
}).getState().config;
assert.deepEqual(Object.keys(ground.swaps), ["npc:1"], "old ground-item swaps are dropped");
assert.deepEqual(Object.keys(ground.shiftSwaps), [], "old ground-item shift swaps are dropped");
assert.equal(new MenuSwapperPlugin({ load: () => ({ swaps: { "item:1712": { option: "Rub", name: "Amulet of glory(4)" } } }) as any, save: () => {} }).getState().config.swaps["item:1704"]?.option, "Rub");
plugin.setSwap("left", `npc:${BANKER}`, "Bank", "Banker");
assert.deepEqual(persisted?.swaps, { [`npc:${BANKER}`]: { option: "Bank", name: "Banker" } });
plugin.setSwap("left", `npc:${BANKER}`, null, "Banker");
assert.deepEqual(persisted?.swaps, {});
plugin.setSwap("shift", "item:4151", "Use", "Abyssal whip");
assert.deepEqual(persisted?.shiftSwaps, { "item:4151": { option: "Use", name: "Abyssal whip" } });
// Choosing from a submenu through the plugin saves the op too.
(plugin as any).isEnabled = () => true;
assert.equal(plugin.transformMenuEntries(twin(), { surface: "world", menu: true }).some((e) => e.option === SWAP_LEFT_CLICK), false, "no submenus without Shift");
ClientState.setKeybindState(81, true);
const viaPlugin = plugin.transformMenuEntries(twin(), { surface: "world", menu: true });
ClientState.setKeybindState(81, false);
viaPlugin.find((e) => e.option === SWAP_LEFT_CLICK)!.subEntries![1].onClick?.();
assert.deepEqual(persisted?.swaps[`npc:${BANKER}`], { option: "Trade", name: "Banker", op: 2 });
plugin.setSwap("left", `npc:${BANKER}`, null, "Banker");
plugin.setSwap("left", "loc:200", "Collect", "Bank booth", 1);
assert.deepEqual(persisted?.swaps, { "loc:200": { option: "Collect", name: "Bank booth", op: 1 } });

console.log("menu swapper tests passed");
