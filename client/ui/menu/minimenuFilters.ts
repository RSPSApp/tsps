import { MenuTargetType, type OsrsMenuEntry } from "../../rs/MenuEntry";
import type { SimpleMenuEntry } from "./MenuEngine";
import { MENU_ACTION_DEPRIORITIZE_OFFSET } from "./MenuAction";
import { inferMenuOpcode, MenuOpcode } from "./MenuState";

/**
 * The minimenu block slots the cache's scripts set with minimenu_setblockmode (script 7468 at
 * login, 7461 on a click of an Interfaces > Minimenu filters row): mode 0 leaves that kind of
 * entry out of the menu, 1 keeps it. A slot never set keeps its entries.
 */
export const MINIMENU_BLOCK_ENTITY = 2; // "Disable entity options" (settings_minimenu_filter_entity)
export const MINIMENU_BLOCK_WALK = 4; // "Disable walk" (settings_minimenu_filter_walk); tile highlighting sets this
export const MINIMENU_BLOCK_PLAYER = 6; // "Disable player options" (settings_minimenu_filter_player)
export const MINIMENU_BLOCK_EXAMINE = 9; // "Disable examine" (settings_minimenu_filter_examine)

const ENTITY_TARGETS = new Set([MenuTargetType.NPC, MenuTargetType.LOC, MenuTargetType.OBJ]);

function blocked(blockModes: readonly number[] | undefined, slot: number): boolean {
    return blockModes?.[slot] === 0;
}

/**
 * A "Use <item> -> <target>" entry, built while an item is selected. A loc or NPC whose own op is
 * named Use is an entity option, not one of these.
 */
function isSelectedItemUse(entry: OsrsMenuEntry): boolean {
    return entry.option === "Use" && entry.targetName.includes(" -> ");
}

/** The block slot a world menu entry falls under, or -1. Item use and Cast have filters of their own. */
function blockSlotOf(entry: OsrsMenuEntry): number {
    if (entry.spellCast || isSelectedItemUse(entry)) return -1;
    if (entry.option === "Examine" && ENTITY_TARGETS.has(entry.targetType)) return MINIMENU_BLOCK_EXAMINE;
    if (ENTITY_TARGETS.has(entry.targetType)) return MINIMENU_BLOCK_ENTITY;
    if (entry.targetType === MenuTargetType.PLAYER) return MINIMENU_BLOCK_PLAYER;
    if (entry.option === "Walk here") return MINIMENU_BLOCK_WALK;
    return -1;
}

/** The world menu without the entries the Minimenu filters settings leave out. */
export function filterMinimenuEntries(
    entries: OsrsMenuEntry[],
    blockModes: readonly number[] | undefined,
): OsrsMenuEntry[] {
    if (!blockModes?.length) return entries;
    return entries.filter((entry) => {
        const slot = blockSlotOf(entry);
        return slot < 0 || !blocked(blockModes, slot);
    });
}

/** An option of an object, NPC, player or ground item other than Examine, or using an item or a spell on one. */
function isWorldOp(opcode: number): boolean {
    return (opcode >= MenuOpcode.ItemUseOnGameObject && opcode <= MenuOpcode.GroundItemFifthOption) || opcode === MenuOpcode.GameObjectFifthOption ||
        (opcode >= MenuOpcode.PlayerFirstOption && opcode <= MenuOpcode.PlayerEighthOption);
}

/**
 * A world menu without what uses the things in it, as RuneLite has it while the free camera is on:
 * it would let a player act on what they can't see from where they stand. Walk here and Examine stay.
 */
export function withoutWorldOps(entries: SimpleMenuEntry[]): SimpleMenuEntry[] {
    return entries.filter((entry) => {
        // A plugin's own row says nothing about what the game does for it.
        if (entry.opcode === undefined && entry.action === undefined && entry.actionIndex === undefined) return true;
        return !isWorldOp(inferMenuOpcode(entry) % MENU_ACTION_DEPRIORITIZE_OFFSET);
    });
}
