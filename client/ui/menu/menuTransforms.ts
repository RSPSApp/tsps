import type { MenuTargetType } from "../../rs/MenuEntry";
import type { SimpleMenuEntry } from "./MenuEngine";
import { BANKMAIN, CA_TASKS, QUESTLIST, STATS } from "../../runelite/api/gameval/InterfaceID";
import { buildPluginMenu, preparePluginMenu } from "./menuEvents";

/**
 * A list RuneLite has no menu for, so its menu events skip it: one built to draw an element, wherever
 * the mouse is ("drawn"), or one the right-click menu is about to be made from ("opening").
 */
export type MenuPass = "drawn" | "opening";

/**
 * Where a menu comes from. World menus mix several targets, each entry carrying its own
 * targetType/targetId; an inventory item's menu is one target, given here. `menu` is true when
 * the list is the right-click menu itself (entries may be added), false when it only decides
 * the left-click and hover text (order only).
 */
export type MenuTransformContext =
    | { surface: "world"; menu: true }
    | { surface: "widget"; menu: boolean; pass?: MenuPass; widgetId: number; childIndex: number; itemId: number }
    | {
          surface: "inventory";
          menu: boolean;
          pass?: MenuPass;
          target: {
              type: MenuTargetType;
              id: number;
              name: string;
              /** Set for a held inventory item, whose entries carry its widget ops (item ops 1-5 and Use). */
              held?: { shiftClickOp: number; firstOp?: number };
          };
          widgetId?: number; childIndex?: number; itemId?: number;
      };

/** Reorders or extends a menu (display order, top first) and returns the new list. */
export type MenuTransform = (
    entries: SimpleMenuEntry[],
    context: MenuTransformContext,
) => SimpleMenuEntry[];

let transform: MenuTransform | undefined;
let managedMenus: MenuTransform | undefined;

/** Installed once by the client: the client plugins' transformMenuEntries chain. */
export function setMenuTransform(next: MenuTransform | undefined): void {
    transform = next;
}

/** Installed once by the client: RuneLite's MenuManager, which adds options to given widgets. */
export function setManagedMenus(next: MenuTransform | undefined): void {
    managedMenus = next;
}

/**
 * Plugins see world and inventory menus, the menu of an item in any other interface (the bank,
 * worn equipment...) both opened and as its left-click/hover order (RuneLite's PostMenuSort, which
 * Menu Entry Swapper's UI swaps use), and the opened menu of a skill on the stats tab, a combat
 * achievement task, a quest in the quest list or anything in the bank (RuneLite's MenuEntryAdded,
 * which Bank Tags uses for the deposit buttons and its tag tabs, Wiki for its skill and task
 * options, and Quest Helper for "Start Quest Helper" under "Read journal:"). Other widget
 * menus, and their left-click/hover order, stay with the widget layer.
 */
function reachesPlugins(context: MenuTransformContext): boolean {
    if (context.surface !== "widget" || context.itemId >= 0) return true;
    const group = context.widgetId >>> 16;
    return context.menu && (group === STATS || group === CA_TASKS || group === QUESTLIST || group === BANKMAIN);
}

/**
 * The menu as the client plugins want it. Applied on every use (not cached), so a change of
 * settings or of held keys shows at once; the input array and its entries are never modified.
 */
export function applyMenuTransform(
    entries: SimpleMenuEntry[],
    context: MenuTransformContext,
    prepared: boolean = false,
): SimpleMenuEntry[] {
    if (!prepared) entries = preparePluginMenu(entries, context);
    // MenuManager adds its options as the entries are added, before plugins see the menu.
    if (managedMenus && context.surface !== "world") {
        try {
            entries = managedMenus(entries, context);
        } catch (err) {
            console.warn?.("[menu] managed menus failed", err);
        }
    }
    if (!transform || !reachesPlugins(context)) return buildPluginMenu(entries, context);
    try {
        return buildPluginMenu(transform(entries, context), context);
    } catch (err) {
        console.warn?.("[menu] transform failed", err);
        return entries;
    }
}
