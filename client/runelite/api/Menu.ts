import type { Actor, NPC, Player } from "./Client";
import type { MenuAction } from "./MenuAction";
import type { Widget } from "./widgets/Widget";

/**
 * RuneLite's `net.runelite.api.Menu`. Entries run from the bottom of the menu to the top, so the
 * last one is the left click. Our menus are built again on every use: change one from
 * MenuEntryAdded, PostMenuSort or MenuOpened. A change at any other time is lost.
 */
export interface Menu {
    /** Adds an entry at `idx`, or counting from the end: -1 is the top. It starts as a RUNELITE entry with no text. */
    createMenuEntry(idx: number): MenuEntry;
    getMenuEntries(): MenuEntry[];
    /** Reorders or drops entries. Each must already be in this menu. */
    setMenuEntries(entries: readonly MenuEntry[]): void;
    removeMenuEntry(entry: MenuEntry): void;
}

/** RuneLite's `net.runelite.api.MenuEntry`. Setters return the entry, to chain them. */
export interface MenuEntry {
    getOption(): string;
    setOption(option: string): MenuEntry;
    getTarget(): string;
    setTarget(target: string): MenuEntry;
    /** The NPC or player index, the object or item id, or a component's op. */
    getIdentifier(): number;
    setIdentifier(identifier: number): MenuEntry;
    getType(): MenuAction;
    setType(type: MenuAction): MenuEntry;
    /** A scene x, or a component's child index. */
    getParam0(): number;
    setParam0(param0: number): MenuEntry;
    /** A scene y, or a component id. */
    getParam1(): number;
    setParam1(param1: number): MenuEntry;
    isForceLeftClick(): boolean;
    setForceLeftClick(forceLeftClick: boolean): MenuEntry;
    getWorldViewId(): number;
    setWorldViewId(worldViewId: number): MenuEntry;
    isDeprioritized(): boolean;
    /** Sorts the entry below "Walk here". */
    setDeprioritized(deprioritized: boolean): MenuEntry;
    /** Sets what a click runs, after MenuOptionClicked. Without an argument, returns it. */
    onClick(): ((entry: MenuEntry) => void) | undefined;
    onClick(callback: ((entry: MenuEntry) => void) | undefined): MenuEntry;
    /** Whether this is one of a backpack item's own ops. */
    isItemOp(): boolean;
    /** The item op, 1-5, or -1. */
    getItemOp(): number;
    getItemId(): number;
    setItemId(itemId: number): MenuEntry;
    /** The component of an interface entry. */
    getWidget(): Widget | null;
    getNpc(): NPC | null;
    getPlayer(): Player | null;
    /** The NPC or player of the entry. */
    getActor(): Actor | null;
    getSubMenu(): Menu | null;
    /** Gives the entry an empty submenu, in place of the one it had. */
    createSubMenu(): Menu;
    deleteSubMenu(): void;
}
