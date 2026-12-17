import { mapVariation } from "@runelite/client/game/ItemVariationMapping";
import { MenuTargetType } from "../../../rs/MenuEntry";
import { MENU_ACTION_DEPRIORITIZE_OFFSET } from "../../../ui/menu/MenuAction";
import {
    asLeftClickEntry,
    INVENTORY_OBJ_OP_WIDGET_OPS,
    type SimpleMenuEntry,
} from "../../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
import { applyBuiltInSwaps } from "./builtInSwaps";
import { MenuEntrySwapperConfig } from "./MenuEntrySwapperConfig";
import type { MenuSwap, MenuSwapKind, MenuSwapperPluginConfig, MenuSwapRules } from "./types";

export type SwapContext = MenuTransformContext & {
    isShiftHeld: boolean;
    /** Server index of the NPC with the hint arrow: RuneLite leaves its options as they are. */
    hintArrowNpc?: number;
    /** An object's id as RuneLite keys its swaps: a multiloc's current form. */
    locSwapId?: (id: number) => number;
    /** An NPC's ops from its definition, for RuneLite's Attack and default-option rules. */
    npcActions?: (id: number) => ReadonlyArray<string | null | undefined> | undefined;
};

/**
 * Saves (or with `option` null, clears) a swap chosen from the "Swap … click" submenus. `op` is
 * RuneLite's saved index: the op (0-4), or -1 for an NPC's or object's Walk here or an item's Use.
 */
export type SaveSwap = (
    kind: MenuSwapKind,
    key: string,
    option: string | null,
    name: string,
    op?: number,
    /** An object's swap saved under its base id before multilocs were keyed by form: cleared too. */
    legacyKey?: string,
) => void;

/** RuneLite's defaults for every Menu Entry Swapper setting. */
export const DEFAULT_SWAP_RULES = Object.freeze(
    Object.fromEntries(Object.entries(MenuEntrySwapperConfig.items).map(([key, item]) => [key, item.default])),
) as unknown as MenuSwapRules;

const KEY_PREFIX: Partial<Record<MenuTargetType, string>> = {
    [MenuTargetType.NPC]: "npc",
    [MenuTargetType.LOC]: "loc",
    [MenuTargetType.OBJ]: "obj",
    [MenuTargetType.ITEM]: "item",
};

/** Options that never become a swap target. */
const NOT_SWAPPABLE = new Set(["cancel", "walk here", "cast"]);

export const SWAP_LEFT_CLICK = "Swap left-click";
export const SWAP_SHIFT_CLICK = "Swap shift-click";
export const WALK_HERE = "Walk here";

/** RuneLite's saved op for an NPC's or object's Walk here, and for an item's Use. */
const NO_OP = -1;

/**
 * RuneLite's saved op for an object's sub-op (a fairy ring favourite): packSubID(op, index), by
 * the sub-op's own 1-based number, so an empty favourite above it doesn't shift it.
 */
const packSubOp = (op: number, subOp: number) => (subOp << 8) | op;

/** Java's String.hashCode: RuneLite saves a held item's sub-op swap as its name's hash. */
export function javaHashCode(text: string): number {
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
    return hash;
}

/**
 * A held item's saved op that is a sub-op's hash, not an op (0-4) or Use (-1). Only "" hashes
 * into that range, and no sub-op is unnamed.
 */
const isHeldSubOp = (op: number | undefined): op is number => op !== undefined && (op < NO_OP || op > 4);

/**
 * A held item entry's submenu rows (an op with sub-ops, e.g. a glory's Rub). The menu goes
 * through the swaps twice: as widget entries (rows in subOptions), then as the menu MenuBridge
 * built from them (rows in subEntries). `mapped` reads the second form too.
 */
const subOptionsOf = (entry: SimpleMenuEntry, mapped = false): string[] => {
    const raw = (entry as { subOptions?: unknown }).subOptions;
    const rows = Array.isArray(raw) ? raw : mapped ? (entry.subEntries ?? []).map((s) => s.option) : [];
    return rows.filter((r): r is string => typeof r === "string" && r.length > 0);
};

export function swapKey(
    type: MenuTargetType | undefined,
    id: number | undefined,
): string | undefined {
    const prefix = type === undefined ? undefined : KEY_PREFIX[type];
    return prefix && typeof id === "number" && id >= 0 ? `${prefix}:${id}` : undefined;
}

/** A menu target without colour tags or a combat level: "Banker", not "<col=ffff00>Banker". */
export function plainTargetName(target: string | undefined): string {
    return String(target ?? "")
        .replace(/<[^>]*>/g, "")
        // The "(ID: 1613)" / "(ID: 10528 3091,3244)" tag debug accounts see.
        .replace(/\s*\(ID:[^)]*\)/gi, "")
        .replace(/\s*\(level-\d+\)\s*$/i, "")
        .trim();
}

/**
 * The key a target's swaps are saved under, as RuneLite: an item by its base variation (all
 * charges of a jewellery item share one), an object by its current form.
 */
function targetKey(type: MenuTargetType | undefined, id: number | undefined, context: SwapContext): string | undefined {
    if (typeof id !== "number" || id < 0) return undefined;
    if (type === MenuTargetType.ITEM) return swapKey(type, mapVariation(id));
    if (type === MenuTargetType.LOC && context.locSwapId) return swapKey(type, context.locSwapId(id));
    return swapKey(type, id);
}

/**
 * The op RuneLite saves for an entry: an NPC's or object's action (0-4), a held item's op (0-4)
 * or -1 for its Use. Undefined where the entry has no op number (shop items).
 */
function entryOp(entry: SimpleMenuEntry, context: SwapContext): number | undefined {
    if (context.surface === "inventory") {
        if (!context.target.held) return undefined;
        const widgetOp = (entry as { opIndex?: number }).opIndex;
        const op = typeof widgetOp === "number" ? INVENTORY_OBJ_OP_WIDGET_OPS.indexOf(widgetOp) : -1;
        if (op >= 0) return op;
        return /^use$/i.test(String(entry.option ?? "")) ? NO_OP : undefined;
    }
    return typeof entry.actionIndex === "number" && entry.actionIndex >= 0 ? entry.actionIndex : undefined;
}

/** A saved swap is this entry: by op as RuneLite, or by name for a swap saved without one. */
function isSwapEntry(entry: SimpleMenuEntry, swap: MenuSwap, context: SwapContext): boolean {
    const op = entryOp(entry, context);
    if (swap.op !== undefined && op !== undefined) return op === swap.op;
    return String(entry.option ?? "").toLowerCase() === swap.option.toLowerCase();
}

/** An NPC's or object's swap to Walk here. */
function isWalkHereSwap(swap: MenuSwap | undefined): boolean {
    return !!swap && (swap.op === NO_OP || swap.option.toLowerCase() === "walk here");
}

type Group = {
    key: string;
    /** The target's own id (an NPC's after its transforms). */
    id: number;
    type: MenuTargetType;
    name: string;
    /** A multiloc's base-id key, where swaps were saved before they were keyed by form. */
    legacyKey?: string;
    positions: number[];
    /** The target's entries as grouped (positions go stale once an entry moves). */
    entries: SimpleMenuEntry[];
};

/** Entries per target, in menu order; a "Use x -> y" or spell entry is left out. */
function groupTargets(entries: SimpleMenuEntry[], context: SwapContext): Group[] {
    const groups = new Map<string, Group>();
    entries.forEach((entry, index) => {
        const option = String(entry.option ?? "").toLowerCase();
        if (!option || NOT_SWAPPABLE.has(option) || String(entry.target ?? "").includes("->"))
            return;
        const type = context.surface === "inventory" ? context.target.type : entry.targetType;
        const id = context.surface === "inventory" ? context.target.id : entry.targetId;
        const key = targetKey(type, id, context);
        if (!key || type === undefined || id === undefined) return;
        // Two NPCs or objects of the same kind in one menu are separate targets.
        const { npcServerId = "", mapX = "", mapY = "" } = entry;
        const instance = `${key}@${npcServerId},${mapX},${mapY}`;
        let group = groups.get(instance);
        if (!group) {
            const name =
                context.surface === "inventory"
                    ? context.target.name
                    : plainTargetName(entry.target);
            const legacyKey = type === MenuTargetType.LOC ? swapKey(type, id) : undefined;
            group = { key, id, type, name, positions: [], entries: [], ...(legacyKey !== key ? { legacyKey } : {}) };
            groups.set(instance, group);
        }
        group.positions.push(index);
        group.entries.push(entry);
    });
    return [...groups.values()];
}

/** Which "Swap left-click" / "Swap shift-click" submenus a target gets (RuneLite's "Customizable" settings). */
function swapKinds(group: Group, rules: MenuSwapRules, surface: SwapContext["surface"]): MenuSwapKind[] {
    if (surface === "inventory") {
        return [
            ...(rules.leftClickCustomization ? (["left"] as const) : []),
            ...(rules.shiftClickCustomization ? (["shift"] as const) : []),
        ];
    }
    if (group.type === MenuTargetType.NPC) return rules.npcCustomization ? ["left", "shift"] : [];
    if (group.type === MenuTargetType.LOC) return rules.objectCustomization ? ["left", "shift"] : [];
    return [];
}

/** RuneLite's "Shift-click Walk here" setting for this kind of target. */
function walksOnShift(type: MenuTargetType, rules: MenuSwapRules): boolean {
    if (type === MenuTargetType.NPC) return rules.npcShiftClickWalkHere;
    if (type === MenuTargetType.LOC) return rules.objectShiftClickWalkHere;
    if (type === MenuTargetType.OBJ) return rules.groundItemShiftClickWalkHere;
    return false;
}

/** An NPC's own op (RuneLite's NPC_MENU_TYPES): not its Examine, not "Use x -> npc". */
function isNpcOp(entry: SimpleMenuEntry): boolean {
    return (
        entry.targetType === MenuTargetType.NPC &&
        !/^examine$/i.test(String(entry.option ?? "")) &&
        !String(entry.target ?? "").includes("->")
    );
}

/**
 * The player's saved swap for the entry at `index`, as RuneLite's swapMenuEntry: the chosen
 * option trades places with the top of the menu, or for an NPC with the top of the run of NPC
 * ops above it (it passes NPCs stacked above, not an object or Walk here). True when the entry's
 * built-in swaps are skipped: always for a held item or object with a saved swap, and for an NPC
 * only when this entry was its swap.
 */
function customSwap(
    out: SimpleMenuEntry[],
    index: number,
    context: SwapContext,
    config: MenuSwapperPluginConfig,
    rules: MenuSwapRules,
    clones: SimpleMenuEntry[],
): boolean {
    const entry = out[index];
    const option = String(entry.option ?? "").toLowerCase();
    if (!option || NOT_SWAPPABLE.has(option) || String(entry.target ?? "").includes("->")) return false;
    const inventory = context.surface === "inventory";
    const type = inventory ? context.target.type : entry.targetType;
    const key = targetKey(type, inventory ? context.target.id : entry.targetId, context);
    if (!key || type === undefined || type === MenuTargetType.OBJ) return false;
    // RuneLite's object and NPC ops are ops 1-5: their Examine is left to the built-in swaps.
    if (!inventory && option === "examine") return false;
    const kind: MenuSwapKind = context.isShiftHeld ? "shift" : "left";
    // As RuneLite: a held item's swap needs its "Customizable" setting on.
    if (inventory && !(kind === "left" ? rules.leftClickCustomization : rules.shiftClickCustomization)) return false;
    const chosen = (kind === "left" ? config.swaps : config.shiftSwaps)[key];
    if (!chosen) return false;
    // As RuneLite, a Walk here swap works by lowering the target's ops (deprioritizeForWalkHere);
    // its built-in swaps still apply.
    if (!inventory && isWalkHereSwap(chosen)) return false;
    const isNpc = !inventory && type === MenuTargetType.NPC;
    // An object's sub-op swap, as RuneLite: a copy of the sub-op's row goes on top of the menu
    // (added once the menu has been walked, so the positions above stay valid).
    if (!inventory && chosen.op !== undefined && chosen.op > 0xff) {
        const sub =
            entry.actionIndex === (chosen.op & 0xff) ? entry.subEntries?.find((s) => s.subOp === chosen.op! >> 8) : undefined;
        if (sub) clones.push({ ...asLeftClickEntry(sub), deprioritized: false, swapPinned: kind === "shift" || undefined });
        return true;
    }
    // A held item's sub-op swap, as RuneLite: a copy of the sub-op's row (found by its name's
    // hash) goes on top, pinned with its row so the left click sends the op and its sub-op.
    if (inventory && isHeldSubOp(chosen.op)) {
        // Read the raw rows: blank slots keep each row's real 1-based number, which the click sends.
        const raw = (entry as { subOptions?: unknown }).subOptions;
        const rows: unknown[] = Array.isArray(raw) ? raw : [];
        const row = rows.findIndex((r) => typeof r === "string" && r.length > 0 && javaHashCode(r) === chosen.op);
        if (row >= 0 && !clones.some((c) => c.opSubIndex !== undefined)) {
            const { subOptions: _rows, subEntries: _subs, ...op } = entry as SimpleMenuEntry & { subOptions?: unknown };
            clones.push({ ...asLeftClickEntry(op), option: rows[row] as string, opSubIndex: row + 1, deprioritized: false, swapPinned: true });
        }
        return true;
    }
    // A held item's Use swap, as RuneLite: each of the item's entries above Use trades places
    // with it in turn, so Use ends on top and the rest keep their order one place lower.
    if (inventory && chosen.op === NO_OP) {
        const use = isSwapEntry(entry, chosen, context)
            ? index
            : out.findIndex((e, i) => i > index && isSwapEntry(e, chosen, context));
        if (use > index) {
            const moved = out[use];
            out[use] = asLeftClickEntry(entry);
            out[index] = asLeftClickEntry(moved);
        }
        if (use >= 0 && index === 0) out[0] = { ...out[0], deprioritized: false, swapPinned: kind === "shift" || undefined };
        return true;
    }
    if (!isSwapEntry(entry, chosen, context)) return !isNpc;
    let to = 0;
    if (isNpc) {
        to = index;
        while (to > 0 && isNpcOp(out[to - 1])) to--;
    }
    // A swap the player chose wins even over "Attack set to right-click" (deprioritized), and a
    // shift-click swap is pinned so it beats the game's own shift-click drop. An object's fifth
    // op is pinned too: the click otherwise skips it (it sorts below Walk here), but RuneLite's
    // swap puts it on top, so the left click takes it.
    const locFifthOp = !inventory && type === MenuTargetType.LOC && entry.actionIndex === 4;
    const pinned = { ...entry, deprioritized: false, swapPinned: kind === "shift" || locFifthOp || undefined };
    if (to === index) {
        out[index] = pinned;
    } else {
        // As RuneLite: both entries stop being low-priority ops (item op4/op5).
        out[index] = asLeftClickEntry(out[to]);
        out[to] = asLeftClickEntry(pinned);
    }
    return true;
}

/** `rank`: its place in the submenu where `op` doesn't give it (a held item's sub-op). */
type SwapOption = { option: string; op?: number; rank?: number };

function swapSubmenu(
    label: string,
    kind: MenuSwapKind,
    group: Group,
    options: SwapOption[],
    saved: boolean,
    save: SaveSwap,
): SimpleMenuEntry {
    const entry = (option: string, chosen: SwapOption | null): SimpleMenuEntry => ({
        option,
        target: "",
        onClick: () => group.legacyKey
            ? save(kind, group.key, chosen?.option ?? null, group.name, chosen?.op, group.legacyKey)
            : save(kind, group.key, chosen?.option ?? null, group.name, chosen?.op),
    });
    return {
        option: label,
        target: group.name,
        targetType: MenuTargetType.NONE,
        deprioritized: true,
        onClick: () => {},
        subEntries: [
            ...options.map((option) => entry(option.option, option)),
            ...(saved ? [entry("Reset", null)] : []),
        ],
    };
}

/**
 * A target's ops, once each, in RuneLite's submenu order: by op number, a held item's Use after
 * its 4th op; entries without an op number keep their menu order after those.
 */
function targetOps(group: Group, context: SwapContext): SwapOption[] {
    const seen = new Set<string>();
    const ops: SwapOption[] = [];
    for (const entry of group.entries) {
        if (isExamine(entry)) continue;
        // A pinned sub-row copy (a held item's sub-op swap) shares its op's number; the real op lists it.
        if (entry.opSubIndex !== undefined) continue;
        const op = entryOp(entry, context);
        const id = op !== undefined ? `#${op}` : String(entry.option).toLowerCase();
        if (seen.has(id)) continue;
        seen.add(id);
        ops.push({ option: String(entry.option), op });
        // As RuneLite's configureObjectClick: an object op's sub-ops follow it.
        if (group.type === MenuTargetType.LOC && op !== undefined && op >= 0) {
            for (const sub of entry.subEntries ?? []) {
                if (typeof sub.subOp === "number") ops.push({ option: String(sub.option), op: packSubOp(op, sub.subOp) });
            }
        }
        // As RuneLite's configureItems: a held item op's sub-ops follow it, saved by name hash.
        if (context.surface === "inventory" && context.target.held && op !== undefined && op >= 0) {
            subOptionsOf(entry, true).forEach((row, i) => ops.push({ option: row, op: javaHashCode(row), rank: op + (i + 1) / 1000 }));
        }
    }
    // An entry without an op number (tap-to-drop's Drop) is left out when a numbered op has its name.
    const numbered = new Set(ops.filter((o) => o.op !== undefined).map((o) => o.option.toLowerCase()));
    const rank = (o: SwapOption) =>
        o.rank ?? (o.op === undefined ? 99 : o.op === NO_OP ? 3.5 : (o.op & 0xff) + (o.op >> 8) / 1000);
    return ops.filter((o) => o.op !== undefined || !numbered.has(o.option.toLowerCase())).sort((a, b) => rank(a) - rank(b));
}

const sameOp = (o: SwapOption, swap: MenuSwap) =>
    swap.op !== undefined && o.op !== undefined ? o.op === swap.op : o.option.toLowerCase() === swap.option.toLowerCase();

/**
 * The options of one "Swap … click" submenu, as RuneLite's configureNpcClick / configureObjectClick
 * / configureItems. `natural` is the target's first option before any swap (used where there is
 * no op number).
 */
function submenuOptions(
    group: Group,
    kind: MenuSwapKind,
    saved: MenuSwap | undefined,
    context: SwapContext,
    natural: string | undefined,
): SwapOption[] {
    const ops = targetOps(group, context);
    const walkHere = { option: WALK_HERE, op: NO_OP };
    if (context.surface === "inventory") {
        const held = context.target.held;
        if (!held) {
            // A shop's item: no op numbers, so the first option stands for the default.
            const first = kind === "left" ? natural?.toLowerCase() : undefined;
            return ops.filter((o) => o.option.toLowerCase() !== first && !(saved && sameOp(o, saved)));
        }
        // RuneLite's defaultOp: the first of ops 1-3, else Use; Shift uses the item's own
        // shift-click op when it has one.
        const firstOp = held.firstOp ?? ops.find((o) => o.op !== undefined && o.op >= 0 && o.op <= 2)?.op ?? NO_OP;
        const defaultOp = kind === "shift" && held.shiftClickOp >= 0 ? held.shiftClickOp : firstOp;
        // As RuneLite, only the item's own ops and Use (not an entry another plugin added).
        return ops.filter((o) => {
            if (o.op === undefined) return false;
            if (o.op === NO_OP) return defaultOp !== NO_OP;
            return o.op !== defaultOp && !(saved && saved.op !== NO_OP && sameOp(o, saved));
        });
    }
    if (group.type === MenuTargetType.LOC) return [...ops, walkHere];
    // NPCs: Attack is left to the game's own setting. The current option is not offered: the
    // saved one, or for an NPC without Attack its first option.
    const actions = context.npcActions?.(group.id);
    const isAttack = (name: string | null | undefined) => name?.toLowerCase() === "attack";
    const hasAttack = actions ? actions.some(isAttack) : ops.some((o) => isAttack(o.option));
    let current: ((o: SwapOption) => boolean) | undefined;
    if (saved) {
        current = isWalkHereSwap(saved) ? undefined : (o) => sameOp(o, saved);
    } else if (!hasAttack) {
        // RuneLite's defaultAction: the first op that isn't Attack (without a definition, the
        // first option the menu had before any swap).
        const first = actions?.findIndex((a, i) => i < 5 && !!a && !isAttack(a)) ?? -1;
        current = (o) =>
            first >= 0 && o.op !== undefined ? o.op === first : o.option.toLowerCase() === natural?.toLowerCase();
    }
    return [...ops.filter((o) => !isAttack(o.option) && !current?.(o)), walkHere];
}

/** True for an entry the client sorts into the bottom block (Examine, Cancel, deprioritized ops). */
function sortsLow(entry: SimpleMenuEntry): boolean {
    if (typeof entry.opcode === "number") return entry.opcode >= 1000;
    return !!entry.deprioritized || /^(examine|cancel)$/i.test(String(entry.option ?? ""));
}

const isExamine = (entry: SimpleMenuEntry) => /^examine$/i.test(String(entry.option ?? ""));

/**
 * RuneLite's Walk here swaps: the ops of a target whose swap (shift-click with Shift held,
 * otherwise left-click) is Walk here, and with Shift held of each target without a saved
 * shift-click swap whose "Shift-click Walk here" is on, are deprioritized before the menu is
 * sorted, so they sit below Walk here (the left-click) in the opened menu too. Our menu is already sorted, so they move into the bottom
 * block where the client's sort puts them: just below the target's own Examine, or at the top of
 * that block when it has none.
 */
function deprioritizeForWalkHere(
    entries: SimpleMenuEntry[],
    context: SwapContext,
    config: MenuSwapperPluginConfig,
    rules: MenuSwapRules,
): SimpleMenuEntry[] {
    if (context.surface !== "world") return entries;
    const swaps = context.isShiftHeld ? config.shiftSwaps : config.swaps;
    // Nothing to lower: skip the per-target lookups on every hover.
    if (!context.isShiftHeld && Object.keys(swaps).length === 0) return entries;
    const lowered = groupTargets(entries, context).filter((group) => {
        const saved = group.type === MenuTargetType.OBJ ? undefined : swaps[group.key];
        if (saved) return isWalkHereSwap(saved);
        return context.isShiftHeld && walksOnShift(group.type, rules);
    });
    const moved = new Set(lowered.flatMap((group) => group.entries.filter((e) => !isExamine(e))));
    if (moved.size === 0) return entries;
    const out = entries.filter((entry) => !moved.has(entry));
    let cursor = out.findIndex(sortsLow);
    if (cursor < 0) cursor = out.length;
    for (const group of lowered) {
        const ops = group.entries.filter((e) => moved.has(e)).map((entry) => {
            const opcode =
                typeof entry.opcode === "number" && entry.opcode < MENU_ACTION_DEPRIORITIZE_OFFSET
                    ? entry.opcode + MENU_ACTION_DEPRIORITIZE_OFFSET
                    : entry.opcode;
            return { ...entry, deprioritized: true, opcode };
        });
        const examine = group.entries.find(isExamine);
        const below = examine ? out.indexOf(examine) : -1;
        if (below >= 0 && below >= cursor) {
            out.splice(below + 1, 0, ...ops);
        } else {
            out.splice(cursor, 0, ...ops);
            cursor += ops.length;
        }
    }
    return out;
}

/**
 * A multiloc's swap saved under its base id (before swaps were keyed by its current form) still
 * counts, until the player sets or resets that object's swap (which clears the old key).
 */
function withLegacyLocSwaps(
    entries: SimpleMenuEntry[],
    context: SwapContext,
    config: MenuSwapperPluginConfig,
): MenuSwapperPluginConfig {
    if (context.surface !== "world" || !context.locSwapId) return config;
    let swaps = config.swaps;
    let shiftSwaps = config.shiftSwaps;
    for (const entry of entries) {
        if (entry.targetType !== MenuTargetType.LOC || typeof entry.targetId !== "number") continue;
        const key = targetKey(MenuTargetType.LOC, entry.targetId, context);
        const legacy = swapKey(MenuTargetType.LOC, entry.targetId);
        if (!key || !legacy || key === legacy) continue;
        if (!swaps[key] && swaps[legacy]) swaps = { ...swaps, [key]: swaps[legacy] };
        if (!shiftSwaps[key] && shiftSwaps[legacy]) shiftSwaps = { ...shiftSwaps, [key]: shiftSwaps[legacy] };
    }
    return swaps === config.swaps && shiftSwaps === config.shiftSwaps ? config : { ...config, swaps, shiftSwaps };
}

/**
 * The menu with RuneLite's built-in swaps, then the player's own swaps, applied (display order,
 * top first; the first eligible entry is the left-click). As RuneLite, Shift held means only
 * shift-click swaps count: one is pinned as the left-click, and a target with "Shift-click Walk
 * here" on and no shift-click swap goes below Walk here. The opened menu also gets
 * "Swap left-click" / "Swap shift-click" submenus.
 */
export function applyMenuSwaps(
    entries: SimpleMenuEntry[],
    context: SwapContext,
    config: MenuSwapperPluginConfig,
    save: SaveSwap,
    rules: MenuSwapRules = DEFAULT_SWAP_RULES,
): SimpleMenuEntry[] {
    if (!config.enabled) return entries;
    config = withLegacyLocSwaps(entries, context, config);
    const sorted = deprioritizeForWalkHere(entries, context, config, rules);
    const clones: SimpleMenuEntry[] = [];
    const swapped = applyBuiltInSwaps(sorted, rules, context.isShiftHeld, context.hintArrowNpc, (menu, index) =>
        customSwap(menu, index, context, config, rules, clones));
    // As RuneLite, the left click is the top entry: a pin only holds there. An entry pinned by
    // its own swap but left lower (an NPC's swap stays below another target; a later swap moved
    // it down) loses its pin, so the click never skips the top row.
    const out = [...clones, ...swapped].map((e, i) => (i > 0 && e.swapPinned ? { ...e, swapPinned: undefined } : e));
    if (!context.menu || !context.isShiftHeld) return out;
    // A target's natural left-click: its first option before any swap.
    const natural = new Map<string, string>();
    for (const group of groupTargets(entries, context)) {
        const first = group.entries.find((e) => !isExamine(e));
        if (first && !natural.has(group.key)) natural.set(group.key, String(first.option));
    }
    // As RuneLite: the submenus go just below each target's Examine (a target without one gets
    // none), inserted from the bottom up so the positions above stay valid.
    const anchored = groupTargets(swapped, context).flatMap((group) => {
        const kinds = swapKinds(group, rules, context.surface);
        const examine = group.entries.find(isExamine);
        if (!examine || kinds.length === 0) return [];
        return [{ group, kinds, after: out.indexOf(examine) }];
    });
    for (const { group, kinds, after } of anchored.sort((a, b) => b.after - a.after)) {
        const submenus = kinds.map((kind) => {
            const saved = (kind === "left" ? config.swaps : config.shiftSwaps)[group.key];
            const options = submenuOptions(group, kind, saved, context, natural.get(group.key));
            return swapSubmenu(kind === "left" ? SWAP_LEFT_CLICK : SWAP_SHIFT_CLICK, kind, group, options, !!saved, save);
        });
        out.splice(after + 1, 0, ...submenus);
    }
    return out;
}
