import type { MenuEntry } from "../Menu";
import type { MenuAction } from "../MenuAction";
import type { Widget } from "../widgets/Widget";

/**
 * RuneLite's MenuEntryAdded: the game added an entry to the menu being built, from the bottom up.
 * `client.getMenu()` holds the entries so far. Not posted for entries a plugin creates.
 */
export class MenuEntryAdded {
    constructor(private readonly menuEntry: MenuEntry) {}

    getMenuEntry(): MenuEntry {
        return this.menuEntry;
    }

    getOption(): string {
        return this.menuEntry.getOption();
    }

    getTarget(): string {
        return this.menuEntry.getTarget();
    }

    getType(): MenuAction {
        return this.menuEntry.getType();
    }

    getIdentifier(): number {
        return this.menuEntry.getIdentifier();
    }

    getActionParam0(): number {
        return this.menuEntry.getParam0();
    }

    getActionParam1(): number {
        return this.menuEntry.getParam1();
    }

    getItemId(): number {
        return this.menuEntry.getItemId();
    }
}

/** RuneLite's PostMenuSort: the menu is complete and sorted. Reorder it here to change the left click. */
export class PostMenuSort {}

/** RuneLite's MenuOpened: the right-click menu is about to show. */
export class MenuOpened {
    constructor(
        private menuEntries: MenuEntry[],
        private readonly change: (entries: readonly MenuEntry[]) => void = () => {},
    ) {}

    getMenuEntries(): MenuEntry[] {
        return this.menuEntries;
    }

    /** Shows these instead, from the bottom up: as `client.getMenu().setMenuEntries`. */
    setMenuEntries(menuEntries: MenuEntry[]): void {
        this.change(menuEntries);
        this.menuEntries = menuEntries;
    }

    /** The top entry, or null for an empty menu. */
    getFirstEntry(): MenuEntry | null {
        return this.menuEntries[this.menuEntries.length - 1] ?? null;
    }
}

/** RuneLite's MenuShouldLeftClick: a left click is about to run the top entry. `setForceRightClick` opens the menu instead. */
export class MenuShouldLeftClick {
    private forceRightClick = false;

    isForceRightClick(): boolean {
        return this.forceRightClick;
    }

    setForceRightClick(forceRightClick: boolean): void {
        this.forceRightClick = forceRightClick;
    }
}

/**
 * RuneLite's MenuOptionClicked: an entry was clicked, by either button, and nothing has happened
 * yet. `consume()` stops the game's action, not the entry's own `onClick`.
 */
export class MenuOptionClicked {
    private consumed = false;

    constructor(private readonly menuEntry: MenuEntry) {}

    getMenuEntry(): MenuEntry {
        return this.menuEntry;
    }

    /** RuneLite's older name for `getParam0()`. */
    getActionParam(): number {
        return this.menuEntry.getParam0();
    }

    /** RuneLite's older name for `getParam1()`. */
    getWidgetId(): number {
        return this.menuEntry.getParam1();
    }

    getParam0(): number {
        return this.menuEntry.getParam0();
    }

    getParam1(): number {
        return this.menuEntry.getParam1();
    }

    getMenuOption(): string {
        return this.menuEntry.getOption();
    }

    getMenuTarget(): string {
        return this.menuEntry.getTarget();
    }

    getMenuAction(): MenuAction {
        return this.menuEntry.getType();
    }

    getId(): number {
        return this.menuEntry.getIdentifier();
    }

    isItemOp(): boolean {
        return this.menuEntry.isItemOp();
    }

    getItemOp(): number {
        return this.menuEntry.getItemOp();
    }

    getItemId(): number {
        return this.menuEntry.getItemId();
    }

    getWidget(): Widget | null {
        return this.menuEntry.getWidget();
    }

    consume(): void {
        this.consumed = true;
    }

    isConsumed(): boolean {
        return this.consumed;
    }
}
