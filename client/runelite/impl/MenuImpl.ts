import type { Actor, NPC, Player } from "@runelite/api/Client";
import type { Menu, MenuEntry } from "@runelite/api/Menu";
import { MenuAction } from "@runelite/api/MenuAction";
import { INVENTORY } from "@runelite/api/gameval/InterfaceID";
import type { Widget } from "@runelite/api/widgets/Widget";
import { TOPLEVEL_WORLD_VIEW } from "@runelite/api/WorldView";
import { MenuTargetType } from "../../rs/MenuEntry";
import { inferMenuAction, MENU_ACTION_DEPRIORITIZE_OFFSET } from "../../ui/menu/MenuAction";
import { type SimpleMenuEntry, withSubOp } from "../../ui/menu/MenuEngine";
import { inferMenuOpcode } from "../../ui/menu/MenuState";

/** What an entry looks up in the client. */
export interface MenuHost {
    npc(index: number): NPC | null;
    player(index: number): Player | null;
    widget(componentId: number, childIndex: number): Widget | null;
    /** The op (0-4) an item's shift-click runs, or -1. */
    shiftClickOp(itemId: number): number;
}

const NPC_TYPES: ReadonlySet<number> = new Set([
    MenuAction.ITEM_USE_ON_NPC, MenuAction.WIDGET_TARGET_ON_NPC, MenuAction.NPC_FIRST_OPTION, MenuAction.NPC_SECOND_OPTION,
    MenuAction.NPC_THIRD_OPTION, MenuAction.NPC_FOURTH_OPTION, MenuAction.NPC_FIFTH_OPTION, MenuAction.EXAMINE_NPC,
]);
const OBJECT_TYPES: ReadonlySet<number> = new Set([
    MenuAction.ITEM_USE_ON_GAME_OBJECT, MenuAction.WIDGET_TARGET_ON_GAME_OBJECT, MenuAction.GAME_OBJECT_FIRST_OPTION, MenuAction.GAME_OBJECT_SECOND_OPTION,
    MenuAction.GAME_OBJECT_THIRD_OPTION, MenuAction.GAME_OBJECT_FOURTH_OPTION, MenuAction.GAME_OBJECT_FIFTH_OPTION, MenuAction.EXAMINE_OBJECT,
]);
const GROUND_ITEM_TYPES: ReadonlySet<number> = new Set([
    MenuAction.ITEM_USE_ON_GROUND_ITEM, MenuAction.WIDGET_TARGET_ON_GROUND_ITEM, MenuAction.GROUND_ITEM_FIRST_OPTION, MenuAction.GROUND_ITEM_SECOND_OPTION,
    MenuAction.GROUND_ITEM_THIRD_OPTION, MenuAction.GROUND_ITEM_FOURTH_OPTION, MenuAction.GROUND_ITEM_FIFTH_OPTION, MenuAction.EXAMINE_ITEM_GROUND,
]);
const PLAYER_TYPES: ReadonlySet<number> = new Set([
    MenuAction.ITEM_USE_ON_PLAYER, MenuAction.WIDGET_TARGET_ON_PLAYER, MenuAction.PLAYER_FIRST_OPTION, MenuAction.PLAYER_SECOND_OPTION,
    MenuAction.PLAYER_THIRD_OPTION, MenuAction.PLAYER_FOURTH_OPTION, MenuAction.PLAYER_FIFTH_OPTION, MenuAction.PLAYER_SIXTH_OPTION,
    MenuAction.PLAYER_SEVENTH_OPTION, MenuAction.PLAYER_EIGHTH_OPTION, MenuAction.RUNELITE_PLAYER,
]);
const WIDGET_OPS: ReadonlySet<number> = new Set([MenuAction.CC_OP, MenuAction.CC_OP_LOW_PRIORITY, MenuAction.RUNELITE_WIDGET]);
const WIDGET_TYPES: ReadonlySet<number> = new Set([
    ...WIDGET_OPS, MenuAction.WIDGET_TARGET, MenuAction.WIDGET_TARGET_ON_WIDGET, MenuAction.WIDGET_CONTINUE,
]);
/** RuneLite's own entries: the game does nothing for them. */
const CLIENT_TYPES: ReadonlySet<number> = new Set([
    MenuAction.RUNELITE_WIDGET, MenuAction.RUNELITE_HIGH_PRIORITY, MenuAction.RUNELITE, MenuAction.RUNELITE_OVERLAY,
    MenuAction.RUNELITE_OVERLAY_CONFIG, MenuAction.RUNELITE_PLAYER, MenuAction.RUNELITE_INFOBOX, MenuAction.RUNELITE_LOW_PRIORITY,
]);
/** The backpack's component, and the item op each of its component ops is. Op 1 is the shift-click op. */
const BACKPACK = INVENTORY << 16;
const ITEM_OPS: Readonly<Record<number, number>> = { 2: 1, 3: 2, 4: 3, 6: 4, 7: 5 };

const isActorRow = (row: SimpleMenuEntry): boolean => row.npcServerId !== undefined || row.playerServerId !== undefined;

/** A RuneLite MenuEntry over one row of our menu, which it changes in place. */
export class MenuEntryImpl implements MenuEntry {
    callback?: (entry: MenuEntry) => void;
    /** A plugin changed what this row does, so a click runs the row's values and not its own handler. */
    retargeted: boolean;
    private subMenu?: MenuImpl;

    constructor(
        private readonly host: MenuHost,
        public row: SimpleMenuEntry,
        /** A plugin's own row. */
        readonly created = false,
    ) {
        this.retargeted = created;
        row.menuEntry = this;
    }

    /** The row's opcode, with the 2000 a deprioritized one has. */
    opcode(): number {
        const { row } = this;
        if (row.opcode !== undefined || row.action !== undefined) return inferMenuOpcode(row);
        return inferMenuOpcode({ ...row, action: inferMenuAction(row.gameOption ?? row.option, row.targetType) });
    }

    /** Only the entry's `onClick` runs; there is no game action. */
    isClientOnly(): boolean {
        return this.retargeted && CLIENT_TYPES.has(this.getType());
    }

    isWidgetType(): boolean {
        return WIDGET_TYPES.has(this.getType());
    }

    getOption(): string {
        return this.row.option;
    }

    setOption(option: string): this {
        this.row.gameOption ??= this.row.option;
        this.row.option = option;
        this.row.optionText = undefined;
        return this;
    }

    getTarget(): string {
        return this.row.target ?? "";
    }

    setTarget(target: string): this {
        this.row.gameTarget ??= this.getTarget();
        this.row.target = target;
        return this;
    }

    getIdentifier(): number {
        const { identifier, npcServerId, playerServerId, targetId } = this.row;
        return identifier ?? npcServerId ?? playerServerId ?? Math.max(0, targetId ?? 0);
    }

    setIdentifier(identifier: number): this {
        if (identifier !== this.getIdentifier()) this.retargeted = true;
        this.row.identifier = identifier;
        return this;
    }

    getType(): MenuAction {
        const opcode = this.opcode() % MENU_ACTION_DEPRIORITIZE_OFFSET;
        // A row from one of our older plugin hooks has no opcode of its own.
        if (opcode === 0) return MenuAction.RUNELITE;
        return MenuAction.of(opcode);
    }

    setType(type: MenuAction): this {
        if (type !== this.getType()) this.retargeted = true;
        this.row.opcode = type + (this.isDeprioritized() ? MENU_ACTION_DEPRIORITIZE_OFFSET : 0);
        return this;
    }

    getParam0(): number {
        // Our actor rows also carry the actor's tile; RuneLite's have 0.
        return this.row.param0 ?? (isActorRow(this.row) ? 0 : this.row.mapX ?? 0);
    }

    setParam0(param0: number): this {
        if (param0 !== this.getParam0()) this.retargeted = true;
        this.row.param0 = param0;
        return this;
    }

    getParam1(): number {
        return this.row.param1 ?? (isActorRow(this.row) ? 0 : this.row.mapY ?? 0);
    }

    setParam1(param1: number): this {
        if (param1 !== this.getParam1()) this.retargeted = true;
        this.row.param1 = param1;
        return this;
    }

    isForceLeftClick(): boolean {
        return this.row.forceLeftClick === true;
    }

    setForceLeftClick(forceLeftClick: boolean): this {
        this.row.forceLeftClick = forceLeftClick;
        return this;
    }

    getWorldViewId(): number {
        return this.row.worldViewId ?? TOPLEVEL_WORLD_VIEW;
    }

    setWorldViewId(worldViewId: number): this {
        this.row.worldViewId = worldViewId;
        return this;
    }

    isDeprioritized(): boolean {
        return this.opcode() >= MENU_ACTION_DEPRIORITIZE_OFFSET;
    }

    setDeprioritized(deprioritized: boolean): this {
        const opcode = this.opcode() % MENU_ACTION_DEPRIORITIZE_OFFSET;
        this.row.opcode = opcode + (deprioritized ? MENU_ACTION_DEPRIORITIZE_OFFSET : 0);
        this.row.deprioritized = deprioritized;
        return this;
    }

    onClick(): ((entry: MenuEntry) => void) | undefined;
    onClick(callback: ((entry: MenuEntry) => void) | undefined): this;
    onClick(...args: [callback?: (entry: MenuEntry) => void]): ((entry: MenuEntry) => void) | undefined | this {
        if (args.length === 0) return this.callback;
        this.callback = args[0];
        return this;
    }

    private backpackOp(): number {
        return WIDGET_OPS.has(this.getType()) && this.getParam1() === BACKPACK ? this.getIdentifier() : -1;
    }

    isItemOp(): boolean {
        const op = this.backpackOp();
        return op === 1 || op in ITEM_OPS;
    }

    getItemOp(): number {
        const op = this.backpackOp();
        if (op !== 1) return ITEM_OPS[op] ?? -1;
        const shiftClick = this.host.shiftClickOp(this.getItemId());
        return shiftClick >= 0 ? shiftClick + 1 : -1;
    }

    getItemId(): number {
        return this.row.itemId ?? -1;
    }

    setItemId(itemId: number): this {
        if (itemId !== this.getItemId()) this.retargeted = true;
        this.row.itemId = itemId;
        return this;
    }

    getWidget(): Widget | null {
        return this.isWidgetType() ? this.host.widget(this.getParam1(), this.getParam0()) : null;
    }

    getNpc(): NPC | null {
        return NPC_TYPES.has(this.getType()) ? this.host.npc(this.getIdentifier()) : null;
    }

    getPlayer(): Player | null {
        return PLAYER_TYPES.has(this.getType()) ? this.host.player(this.getIdentifier()) : null;
    }

    getActor(): Actor | null {
        return this.getNpc() ?? this.getPlayer();
    }

    /** Gives a plugin's own row, or those in its submenu, the target its values name, as the game's rows have: Interact Highlight outlines it. */
    nameTarget(): void {
        this.subMenu?.nameTargets();
        if (!this.created) return;
        const type = this.getType(), id = this.getIdentifier();
        const isObject = OBJECT_TYPES.has(type), isTile = isObject || GROUND_ITEM_TYPES.has(type), isNpc = NPC_TYPES.has(type), isPlayer = PLAYER_TYPES.has(type) && !CLIENT_TYPES.has(type);
        Object.assign(this.row, {
            targetType: isNpc ? MenuTargetType.NPC : isObject ? MenuTargetType.LOC : isTile ? MenuTargetType.OBJ : isPlayer ? MenuTargetType.PLAYER : undefined,
            // An object's sub-op is in the top byte.
            targetId: isObject ? id & 0xffffff : isTile ? id : undefined,
            npcServerId: isNpc ? id : undefined,
            playerServerId: isPlayer ? id : undefined,
            mapX: isTile ? this.getParam0() : undefined,
            mapY: isTile ? this.getParam1() : undefined,
        });
    }

    getSubMenu(): Menu | null {
        const rows = this.row.subEntries ?? this.subOptionRows();
        if (!rows) return null;
        this.subMenu ??= new MenuImpl(this.host, rows.map((row) => new MenuEntryImpl(this.host, { ...row })).reverse(),
            () => this.writeSubMenu());
        this.writeSubMenu();
        return this.subMenu;
    }

    /** An interface op lists its sub-ops as plain text until its menu is opened. Each keeps its number when one before it is empty. */
    private subOptionRows(): SimpleMenuEntry[] | undefined {
        const { opcode, param0, param1, itemId, subOptions, opSubIndex } = this.row;
        // A sub-op's own row, which an older plugin hook copied out with its op's list, has no submenu.
        if (opSubIndex) return undefined;
        // A plugin may have changed the op to one of its sub-ops.
        const op = this.getIdentifier() & 0xffff;
        return subOptions
            ?.map((option, i) => ({ option, target: "", opcode, param0, param1, itemId, identifier: withSubOp(op, i + 1), onClick: () => {} }))
            .filter((row) => row.option.length > 0);
    }

    createSubMenu(): Menu {
        this.subMenu = new MenuImpl(this.host, [], () => this.writeSubMenu());
        this.writeSubMenu();
        return this.subMenu;
    }

    deleteSubMenu(): void {
        this.subMenu = undefined;
        this.row.subEntries = undefined;
        this.row.subOptions = undefined;
    }

    private writeSubMenu(): void {
        this.row.subEntries = this.subMenu!.rows();
    }
}

/** A RuneLite Menu: our rows, bottom first. */
export class MenuImpl implements Menu {
    constructor(
        private readonly host: MenuHost,
        private entries: MenuEntryImpl[],
        private readonly changed: () => void = () => {},
    ) {}

    /** The rows as our menus list them, top first. */
    rows(): SimpleMenuEntry[] {
        this.nameTargets();
        return this.entries.map((entry) => entry.row).reverse();
    }

    nameTargets(): void {
        for (const entry of this.entries) entry.nameTarget();
    }

    /** Adds one of the game's own entries on top. */
    push(entry: MenuEntryImpl): void {
        this.entries.push(entry);
    }

    createMenuEntry(idx: number): MenuEntry {
        const at = idx < 0 ? this.entries.length + idx + 1 : idx;
        if (at < 0 || at > this.entries.length) throw new RangeError(`no menu entry index ${idx} in a menu of ${this.entries.length}`);
        const entry = new MenuEntryImpl(this.host, {
            option: "", target: "", opcode: MenuAction.RUNELITE, identifier: 0, param0: 0, param1: 0, itemId: -1, onClick: () => {},
        }, true);
        this.entries.splice(at, 0, entry);
        this.changed();
        return entry;
    }

    getMenuEntries(): MenuEntry[] {
        return [...this.entries];
    }

    setMenuEntries(entries: readonly MenuEntry[]): void {
        const next = entries as readonly MenuEntryImpl[];
        if (new Set(next).size !== next.length) throw new Error("a menu entry was passed twice");
        if (!next.every((entry) => this.entries.includes(entry))) throw new Error("a menu entry doesn't belong to this menu");
        this.entries = [...next];
        this.changed();
    }

    removeMenuEntry(entry: MenuEntry): void {
        this.entries = this.entries.filter((other) => other !== entry);
        this.changed();
    }
}
