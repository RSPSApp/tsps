import { MenuEntryAdded, MenuOpened, MenuOptionClicked, MenuShouldLeftClick, PostMenuSort } from "@runelite/api/events";
import type { Menu } from "@runelite/api/Menu";
import { MenuAction } from "@runelite/api/MenuAction";
import type { OsrsClient } from "../../game/OsrsClient";
import { resolveWidgetIdentifiers } from "../../game/widgets/widgetActionPayload";
import { getHoverTarget } from "../../rs/cs2/minimenu";
import { menuAction } from "../../ui/menu/MenuAction";
import { getShiftClickActionIndex, type SimpleMenuEntry, withSubOp } from "../../ui/menu/MenuEngine";
import { type MenuActionData, type MenuEventHooks, withPostedClick } from "../../ui/menu/menuEvents";
import type { MenuTransformContext } from "../../ui/menu/menuTransforms";
import { deriveMenuEntriesForWidget, isSelectionActive } from "../../widgets/menu/utils";
import type { WidgetNode } from "../../widgets/WidgetNode";
import type { EventBus } from "../client/eventbus/EventBus";
import { actorsOf } from "./Actors";
import { ClientImpl } from "./ClientImpl";
import { MenuEntryImpl, type MenuHost, MenuImpl } from "./MenuImpl";
import { childNode, wrapWidget } from "./WidgetImpl";

const MENU_EVENTS = [MenuEntryAdded, PostMenuSort, MenuOpened, MenuOptionClicked];

/**
 * Posts RuneLite's menu events and holds the menu `client.getMenu()` returns. RuneLite builds one
 * menu a client tick. Ours has two: the world's, built each frame, and that of the interface element
 * under the mouse, built each tick. Each is built again for a click or to open, so MenuEntryAdded and
 * PostMenuSort can come more than once a tick.
 */
export class MenuEventSource implements MenuEventHooks {
    private readonly api: ClientImpl;
    private readonly host: MenuHost;
    /** The menu whose events are being posted. */
    private building?: MenuImpl;
    /** The menu of the interface element under the mouse, as of this client tick. */
    private hover?: { uid: number; tick: number; rows: SimpleMenuEntry[] };
    private tick = 0;
    /** The open menu's rows as the game made them, and as MenuOpened left them. */
    private opening?: { from: SimpleMenuEntry[]; to: SimpleMenuEntry[] };

    constructor(
        private readonly client: OsrsClient,
        private readonly bus: Pick<EventBus, "hasSubscribers" | "post">,
    ) {
        this.api = new ClientImpl(client);
        this.host = {
            npc: (index) => actorsOf(client).npc(index),
            player: (index) => actorsOf(client).player(index),
            widget: (id, child) => {
                const node = this.node(id, child);
                return node ? wrapWidget(client.widgetManager, node) : null;
            },
            shiftClickOp: (itemId) => getShiftClickActionIndex(client.objTypeLoader?.load(itemId) as never),
        };
    }

    getMenu(): Menu {
        if (this.building) return this.building;
        const open = this.api.isMenuOpen() ? this.opening?.to : undefined;
        return this.menuOf(open ?? this.hoverRows() ?? this.client.menuActiveSimpleEntries ?? []);
    }

    /** Builds the menu under the mouse once a client tick, as the game does. The world's is built as it is drawn. */
    clientTick(): void {
        this.tick++;
        if (this.isWatched()) this.hoverRows();
    }

    hovered(): SimpleMenuEntry[] | undefined {
        return this.isWatched() ? this.hoverRows() : undefined;
    }

    private isWatched(): boolean {
        return this.bus.hasSubscribers(MenuEntryAdded) || this.bus.hasSubscribers(PostMenuSort);
    }

    private hoverRows(): SimpleMenuEntry[] | undefined {
        if (this.api.isMenuOpen()) return undefined;
        // A script a plugin runs from a menu event can ask for the menu being built.
        if (this.building) return this.hover?.rows;
        const uid: unknown = getHoverTarget(this.client)?.widgetUid;
        if (typeof uid !== "number") return undefined;
        if (this.hover?.uid === uid && this.hover.tick === this.tick) return this.hover.rows;
        const manager = this.client.widgetManager;
        const widget = manager?.getWidgetByUid(uid);
        if (!widget) return undefined;
        const rows = deriveMenuEntriesForWidget(widget, false, (w) => manager.getWidgetFlags(w), (id) => manager.getWidgetByUid(id),
            (w) => manager.getWidgetOpMask(w));
        this.hover = { uid, tick: this.tick, rows };
        return rows;
    }

    prepare(rows: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        if (isDraft(context) || !this.bus.hasSubscribers(MenuEntryAdded)) return rows;
        const menu = new MenuImpl(this.host, []);
        this.during(menu, () => {
            for (let i = rows.length - 1; i >= 0; i--) {
                const entry = this.entryOf(rows[i], context);
                menu.push(entry);
                this.bus.post(new MenuEntryAdded(entry));
            }
        });
        const added = menu.rows();
        // World rows are sorted after this. An interface's come sorted, so only a change needs it.
        if (context.surface === "world" || !differs(added, rows)) return added;
        const low = (row: SimpleMenuEntry) => (row.menuEntry as MenuEntryImpl).opcode() > 1000;
        return [...added.filter((row) => !low(row)), ...added.filter(low)];
    }

    build(rows: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        // The world has no menu while the mouse is over an interface.
        if (rows.length === 0 || isDraft(context) || !MENU_EVENTS.some((event) => this.bus.hasSubscribers(event))) return rows;
        const menu = this.menuOf(rows, context);
        if (this.bus.hasSubscribers(PostMenuSort)) this.during(menu, () => this.bus.post(new PostMenuSort()));
        return pinTop(belowTheGame(menu.rows()), rows);
    }

    opened(rows: SimpleMenuEntry[]): SimpleMenuEntry[] {
        // The world's menu comes back every frame while it is open.
        const last = this.opening;
        if (last && last.from.length === rows.length && last.from.every((row, i) => row === rows[i])) return last.to;
        this.opening = { from: rows, to: rows };
        if (!this.bus.hasSubscribers(MenuOpened)) return rows;
        const menu = this.menuOf(rows);
        this.during(menu, () => this.bus.post(new MenuOpened(menu.getMenuEntries(), (entries) => menu.setMenuEntries(entries))));
        return (this.opening.to = menu.rows());
    }

    shouldOpen(open: boolean): boolean {
        if (open || !this.bus.hasSubscribers(MenuShouldLeftClick)) return open;
        const event = new MenuShouldLeftClick();
        this.bus.post(event);
        return event.isForceRightClick();
    }

    /** Posts the click and runs the entry's own callback. True when the game must do nothing more. */
    click(action: MenuActionData): boolean {
        const known = action.entry?.menuEntry as MenuEntryImpl | undefined;
        if (!known && !this.bus.hasSubscribers(MenuOptionClicked)) return false;
        const entry = known ?? new MenuEntryImpl(this.host, action.entry ? { ...action.entry } : rowOf(action));
        const event = new MenuOptionClicked(entry);
        this.bus.post(event);
        try {
            entry.callback?.(entry);
        } catch (error) {
            console.error("[menu] a menu entry's onClick failed", error);
        }
        if (event.isConsumed() || entry.isClientOnly()) return true;
        if (!entry.retargeted) {
            action.option = entry.row.gameOption ?? action.option;
            action.target = entry.row.gameTarget ?? action.target;
            return false;
        }
        if (action.direct || entry.isWidgetType()) {
            action.before?.();
            withPostedClick(() => this.perform(entry, action));
            return true;
        }
        // The menu's own dispatch runs the changed values. What is unchanged keeps our meaning of it.
        action.opcode = entry.opcode();
        action.itemId = entry.getItemId();
        action.option = entry.getOption();
        action.target = entry.getTarget();
        action.param0 = entry.row.param0 ?? action.param0;
        action.param1 = entry.row.param1 ?? action.param1;
        action.identifier = entry.getIdentifier();
        action.retargeted = true;
        return false;
    }

    /** Runs an entry a plugin made or changed, for a row with no dispatch of its own. */
    private perform(entry: MenuEntryImpl, action: MenuActionData): void {
        const type = entry.getType();
        if (type === MenuAction.CANCEL) return;
        const [param0, param1, identifier, itemId] = [entry.getParam0(), entry.getParam1(), entry.getIdentifier(), entry.getItemId()];
        if (!entry.isWidgetType() || type === MenuAction.WIDGET_CONTINUE) {
            menuAction(param0, param1, entry.opcode(), identifier, itemId, entry.getOption(), entry.getTarget(), action.screenX, action.screenY);
            return;
        }
        const widget = this.node(param1, param0);
        if (!widget) return;
        this.client.handleWidgetAction({
            widget, option: entry.getOption(), target: entry.getTarget(), source: "menu", slot: param0, itemId,
            opIndex: type === MenuAction.WIDGET_TARGET ? 0 : identifier & 0xffff, opSubIndex: identifier >>> 16 || undefined,
        });
    }

    private during(menu: MenuImpl, post: () => void): void {
        const outer = this.building;
        this.building = menu;
        try {
            post();
        } finally {
            this.building = outer;
        }
    }

    /** A component, or its child when it has one at that index. */
    private node(componentId: number, childIndex: number): WidgetNode | undefined {
        const manager = this.client.widgetManager;
        const component = manager?.getWidgetByUid(componentId);
        return (childIndex > -1 && component && childNode(manager, component, childIndex)) || component;
    }

    private componentOf(id: number): number {
        const manager = this.client.widgetManager;
        return resolveWidgetIdentifiers(manager, manager?.getWidgetByUid(id))?.widgetId ?? id;
    }

    private menuOf(rows: SimpleMenuEntry[], context?: MenuTransformContext): MenuImpl {
        const seen = new Set<unknown>();
        return new MenuImpl(this.host, rows.map((row) => {
            // A plugin hook may have copied a row, or listed it twice.
            const entry = row.menuEntry as MenuEntryImpl | undefined;
            if (!entry || (entry.row !== row && seen.has(entry))) return this.entryOf(row, context, entry);
            seen.add(entry);
            entry.row = row;
            return entry;
        }).reverse());
    }

    /** An entry over a copy of the row: the game keeps its rows between menus. */
    private entryOf(row: SimpleMenuEntry, context?: MenuTransformContext, like?: MenuEntryImpl): MenuEntryImpl {
        const own = { ...row };
        if (row.option === "Cancel") Object.assign(own, { identifier: 0, param0: 0, param1: 0, itemId: -1 });
        else if (context && context.surface !== "world") {
            // Op 0 is "Use" or a spell's own op, or with one selected, using it on this element.
            if (own.opIndex === 0) own.opcode ??= isSelectionActive() ? MenuAction.WIDGET_TARGET_ON_WIDGET : MenuAction.WIDGET_TARGET;
            if (row.option === "Continue" && own.opIndex === undefined) Object.assign(own, { opcode: MenuAction.WIDGET_CONTINUE, identifier: 0 });
            own.identifier ??= withSubOp(own.opIndex ?? (own.opcode === MenuAction.WIDGET_TARGET ? 0 : 1), own.opSubIndex);
            own.param0 ??= context.childIndex ?? -1;
            // An item slot is a child with an id of its own; the game names its component and the child's index.
            own.param1 = this.componentOf(own.param1 ?? context.widgetId ?? -1);
            own.itemId ??= context.itemId ?? -1;
        }
        const entry = new MenuEntryImpl(this.host, own, like?.created);
        if (like) {
            entry.callback = like.callback;
            entry.retargeted = like.retargeted;
        }
        return entry;
    }
}

const isDraft = (context: MenuTransformContext): boolean => context.surface !== "world" && context.pass !== undefined;

/** The row an action from outside a menu stands for (a shortcut key, say). */
function rowOf({ option, target, opcode, identifier, param0, param1, itemId }: MenuActionData): SimpleMenuEntry {
    return { option, target, opcode, identifier, param0, param1, itemId };
}

const differs = (rows: SimpleMenuEntry[], from: SimpleMenuEntry[]): boolean =>
    rows.length !== from.length || rows.some((row, i) => {
        const entry = row.menuEntry as MenuEntryImpl;
        return entry.retargeted || row.deprioritized !== from[i].deprioritized || row.option !== from[i].option;
    });

/**
 * Keeps a plugin's own low priority rows, which sort under the game's ("Mark" under "Walk here"), from being
 * the left click: ours skips Walk here and Examine in favour of any other option.
 */
function belowTheGame(rows: SimpleMenuEntry[]): SimpleMenuEntry[] {
    rows.forEach((row, i) => {
        const entry = row.menuEntry as MenuEntryImpl;
        if (i > 0 && entry.created && entry.opcode() > 1000) row.deprioritized = true;
    });
    return rows;
}

/** RuneLite's left click is always the top entry; ours skips some kinds unless they are pinned. */
function pinTop(rows: SimpleMenuEntry[], from: SimpleMenuEntry[]): SimpleMenuEntry[] {
    const top = rows[0];
    if (!top || (top === from[0] && !(top.menuEntry as MenuEntryImpl).created)) return rows;
    const isSame = (top.gameOption ?? top.option) === (from[0]?.gameOption ?? from[0]?.option) &&
        (top.gameTarget ?? top.target) === (from[0]?.gameTarget ?? from[0]?.target) && top.opcode === from[0]?.opcode;
    if (isSame && !(top.menuEntry as MenuEntryImpl).created) return rows;
    for (const row of rows) row.swapPinned = row === top ? true : undefined;
    // Its MenuEntry still says it is low priority, by its opcode.
    top.deprioritized = undefined;
    return rows;
}
