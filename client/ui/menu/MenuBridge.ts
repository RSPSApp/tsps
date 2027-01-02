import { MenuTargetType, type OsrsMenuEntry } from "../../rs/MenuEntry";
import { ClientState } from "../../game/ClientState";
import { MenuAction, inferMenuAction } from "./MenuAction";
import type { MenuClickContext, SimpleMenuEntry } from "./MenuEngine";
import { normalizeMenuEntries, withSubOp } from "./MenuEngine";
import { inferMenuOpcode, MenuState } from "./MenuState";
import { applyMenuTransform } from "./menuTransforms";
import { preparePluginMenu } from "./menuEvents";
import { filterMinimenuEntries, withoutWorldOps } from "./minimenuFilters";
import { hasNativeWidgetOperation, transformWidgetMenuEntries } from "../../widgets/menu/utils";

type WidgetMenuEntryInput = {
    option: string;
    /** The option with its colour tags, for drawing only (menuEntryDisplayText) */
    optionText?: string;
    target?: string;
    onClick?: (gx?: number, gy?: number, ctx?: MenuClickContext) => void;
    widgetAction?: {
        slot?: number;
        itemId?: number;
    };
    suppressWidgetAction?: boolean;
    /** 1-based widget op index (identifier); 0 for targetVerb entries */
    opIndex?: number;
    /** Widget op opcode (57 normal / 1007 low priority) */
    opcode?: number;
    /** Forces left-click execution even when the menu would open */
    forceLeftClick?: boolean;
    /** Submenu entry texts for this op (widget.submenuActions[opIndex-1]) */
    subOptions?: string[];
    /** 1-based submenu row of the op: a plugin's pinned row sends it, as the submenu row does */
    opSubIndex?: number;
    /** The widget this entry clicks, when it isn't the menu's own (stacked IF1 buttons) */
    widget?: any;
};

function isWidgetInspectOperation(entry: WidgetMenuEntryInput, option = entry.option): boolean {
    return option.trim().toLowerCase() === "inspect" && hasNativeWidgetOperation(entry);
}

export type TargetLabelOptions = {
    includeExamineIds?: boolean; // default false (OSRS doesn't show IDs)
    includeNpcLevel?: boolean; // default true
    /** Used for OSRS combat-level color tags on NPC/player targets. */
    localPlayerCombatLevel?: number;
};

// Color start tag helper
function colorStartTag(rgb: number): string {
    return `<col=${(rgb >>> 0).toString(16)}>`;
}

/**
 * Combat-level color relative to the local player.
 * Green when lower (down to 10+ below), yellow when equal/close, red/orange when higher (up to 10+ above).
 */
export function combatLevelColorTag(targetLevel: number, localPlayerLevel: number): string {
    const diff = (localPlayerLevel | 0) - (targetLevel | 0);
    if (diff < -9) return colorStartTag(16711680);
    if (diff < -6) return colorStartTag(16723968);
    if (diff < -3) return colorStartTag(16740352);
    if (diff < 0) return colorStartTag(16756736);
    if (diff > 9) return colorStartTag(65280);
    if (diff > 6) return colorStartTag(4259584);
    if (diff > 3) return colorStartTag(8453888);
    return diff > 0 ? colorStartTag(12648192) : colorStartTag(16776960);
}

function hasColorTag(s: string): boolean {
    return /<col=|<color=/i.test(s);
}

function hasColorResetTag(s: string): boolean {
    return /<\/col>|<\/color>/i.test(s);
}

function splitArrow(raw: string): { left: string; right: string } | null {
    if (!raw) return null;
    if (!raw.includes("->")) return null;
    // Prefer the OSRS formatted delimiter " -> " when present.
    const delim = raw.includes(" -> ") ? " -> " : "->";
    const parts = raw.split(delim);
    if (parts.length < 2) return null;
    const left = parts[0]?.trim() ?? "";
    const right = parts.slice(1).join(delim).trim();
    if (!left.length && !right.length) return null;
    return { left, right };
}

/** Appends `  (level-N)` with combat-relative color (NPC and player targets). */
export function formatActorNameWithLevel(
    name: string,
    combatLevel: number,
    localPlayerCombatLevel?: number,
    includeLevel?: boolean,
): string {
    let out = name;
    if (includeLevel && (combatLevel | 0) > 0) {
        const lp = typeof localPlayerCombatLevel === "number" ? localPlayerCombatLevel | 0 : 0;
        const tag = lp ? combatLevelColorTag(combatLevel | 0, lp) : colorStartTag(16776960);
        // Reference (yes, double-space): tag + " " + " (" + "level-" + level + ")"
        out += `${tag}  (level-${combatLevel | 0})`;
    }
    return out;
}

function appendDebugIdLabel(
    target: string | undefined,
    itemId: number | undefined,
    position?: { x: number; y: number },
): string | undefined {
    if (typeof itemId !== "number" || !Number.isFinite(itemId) || itemId < 0) return target;
    let idLabel = `ID: ${Math.trunc(itemId)}`;
    // Objects carry their tile; append the world x,y after the ID for developers.
    if (position) idLabel += ` ${position.x},${position.y}`;
    return target && target.length ? `${target} (${idLabel})` : idLabel;
}

/**
 * Format the right-side target label for an OsrsMenuEntry in OSRS style.
 */
export function osrsTargetLabel(e: OsrsMenuEntry, opts: TargetLabelOptions = {}): string {
    if (!e) return "";
    // opcode 23 (Walk here) can have a non-empty target (e.g., when hovering a player).
    // In that case, the target string already contains any necessary <col> tags.
    if (e.targetType === MenuTargetType.NONE) return String(e.targetName || "");
    const includeIds = !!opts.includeExamineIds;
    const includeLevels = opts.includeNpcLevel !== false;
    const rawName = String(e.targetName || "");
    const baseColor = (() => {
        switch (e.targetType) {
            case MenuTargetType.NPC:
                return 16776960; // yellow
            case MenuTargetType.LOC:
                return 65535; // cyan
            case MenuTargetType.OBJ:
            case MenuTargetType.ITEM:
                return 16748608; // orange
            case MenuTargetType.PLAYER:
                return 16777215; // white
            case MenuTargetType.WORLD_ENTITY:
                return 0xeda6ed; // boats and other world entities: pink
            default:
                return 16777215;
        }
    })();

    const arrow = splitArrow(rawName);
    let t = "";
    if (arrow) {
        const isUse = String(e.option || "").toLowerCase() === "use";
        let left = arrow.left;
        if (!hasColorTag(left)) {
            // OSRS default: selected item names are orange; selected spell names are green.
            const leftColor = isUse ? 16748608 : 65280;
            left = `${colorStartTag(leftColor)}${left}</col>`;
        } else if (!hasColorResetTag(left)) {
            // Avoid color bleed into the arrow if the left side has an opening <col> without a close.
            left = `${left}</col>`;
        }

        const rightBase =
            e.targetType === MenuTargetType.NPC || e.targetType === MenuTargetType.PLAYER
                ? formatActorNameWithLevel(
                      arrow.right,
                      e.targetLevel | 0,
                      opts.localPlayerCombatLevel,
                      includeLevels,
                  )
                : arrow.right;
        const right = rightBase.length ? `${colorStartTag(baseColor)}${rightBase}` : "";
        // OSRS ends the selected name with a white colour tag, so the arrow never takes the
        // hovered row's yellow.
        t = left.length && right.length ? `${left}${colorStartTag(0xffffff)} -> ${right}` : `${left}${right}`;
    } else {
        const base =
            e.targetType === MenuTargetType.NPC || e.targetType === MenuTargetType.PLAYER
                ? formatActorNameWithLevel(
                      rawName,
                      e.targetLevel | 0,
                      opts.localPlayerCombatLevel,
                      includeLevels,
                  )
                : rawName;
        t = base.length ? `${colorStartTag(baseColor)}${base}` : "";
    }
    if (
        includeIds &&
        String(e.option).toLowerCase() === "examine" &&
        (e.targetType === MenuTargetType.NPC ||
            e.targetType === MenuTargetType.LOC ||
            e.targetType === MenuTargetType.OBJ ||
            e.targetType === MenuTargetType.ITEM)
    ) {
        const position =
            e.targetType === MenuTargetType.LOC &&
            typeof e.mapX === "number" &&
            typeof e.mapY === "number"
                ? {
                      x: (ClientState.baseX | 0) + (e.mapX | 0),
                      y: (ClientState.baseY | 0) + (e.mapY | 0),
                  }
                : undefined;
        t = appendDebugIdLabel(t, e.targetId, position) ?? t;
    }
    return t;
}

/**
 * Convert world OsrsMenuEntry[] into normalized SimpleMenuEntry[] suitable for the GL overlay.
 * The provided toCssEvent converter receives GL-space pixels and returns a MouseEvent-like object
 * ({ clientX, clientY }) so existing handlers can work unchanged.
 */
export function worldEntriesToSimple(
    source: OsrsMenuEntry[],
    opts: {
        toCssEvent?: (gx?: number, gy?: number) => any;
        label?: TargetLabelOptions;
        menuState?: MenuState;
        registerWithState?: boolean;
        resetMenuState?: boolean;
        /** The client's minimenu block modes (Interfaces > Minimenu filters). */
        blockModes?: readonly number[];
        /** The free camera is on: nothing it looks at can be used. */
        freeCamera?: boolean;
    } = {},
): SimpleMenuEntry[] {
    const toEvt = opts.toCssEvent;
    const register = !!opts.menuState && opts.registerWithState !== false;
    if (register && opts.resetMenuState !== false) {
        opts.menuState?.reset();
    }
    const toSimple = (e: OsrsMenuEntry): SimpleMenuEntry => {
        const action = e.spellCast ? MenuAction.Cast : inferMenuAction(e.option, e.targetType);
        // osrsTargetLabel already includes the level text for NPCs/players
        const label = osrsTargetLabel(e, opts.label) || undefined;
        // As the game, a sub-op's row has its op's own action, and its number in the top byte of the id.
        const opcode = e.subEntries && inferMenuOpcode({ option: e.option, action, targetType: e.targetType, actionIndex: e.actionIndex, opcode: e.opcode });
        return {
            option: e.option,
            target: label,
            action,
            targetType: e.targetType,
            targetId: typeof e.targetId === "number" ? e.targetId : undefined,
            mapX: typeof e.mapX === "number" ? e.mapX : undefined,
            mapY: typeof e.mapY === "number" ? e.mapY : undefined,
            npcServerId:
                typeof e.npcServerId === "number"
                    ? e.npcServerId
                    : ((e.spellCast?.npcServerId as number | undefined) ?? undefined),
            actionIndex:
                typeof e.actionIndex === "number" && e.actionIndex >= 0 ? e.actionIndex : undefined,
            opcode: typeof e.opcode === "number" ? e.opcode : undefined,
            deprioritized: e.deprioritized,
            // The scene's own left-click choice (a helm's "Set heading" over the sea).
            swapPinned: e.swapPinned === true ? true : undefined,
            playerServerId:
                typeof e.playerServerId === "number"
                    ? e.playerServerId
                    : ((e.spellCast?.playerServerId as number | undefined) ?? undefined),
            // A loc's cache sub-ops (a fairy ring's favourites) open a nested menu.
            subEntries: e.subEntries?.map((sub) => {
                const row = toSimple(sub);
                if (sub.subOp === undefined) return row;
                return {
                    ...row, opcode, identifier: (sub.subOp << 24) | (sub.targetId ?? 0),
                    // At the top of the menu (an older plugin hook's copy), menuAction sends the click.
                    onClick: (gx, gy, ctx) => void (ctx?.worldMenuStateDispatch || row.onClick?.(gx, gy, ctx)),
                };
            }),
            subOp: typeof e.subOp === "number" ? e.subOp : undefined,
            onClick: (gx?: number, gy?: number, ctx?: MenuClickContext) => {
                const evt = typeof toEvt === "function" ? toEvt(gx, gy) : undefined;
                try {
                    e.onClick?.(e as any, evt, ctx as any);
                } catch (err) {
                    console.warn?.("[menu] world entry onClick threw", err);
                }
            },
        };
    };
    const intermediate: SimpleMenuEntry[] = filterMinimenuEntries(source || [], opts.blockModes).map(toSimple);
    // Client plugins (e.g. the menu entry swapper) reorder the sorted menu before it is used.
    const context = {
        surface: "world",
        menu: true,
    } as const;
    const prepared = preparePluginMenu([...intermediate].reverse(), context);
    const sorted = applyMenuTransform(normalizeMenuEntries([...prepared].reverse()), context, true);
    // After the plugins, as in RuneLite: they can't add one back either.
    const list = opts.freeCamera ? withoutWorldOps(sorted) : sorted;
    if (register && opts.menuState) {
        const state = opts.menuState;
        for (const entry of list) {
            const npcArg0 =
                entry.targetType === MenuTargetType.NPC &&
                typeof entry.npcServerId === "number" &&
                Number.isFinite(entry.npcServerId)
                    ? entry.npcServerId | 0
                    : undefined;
            const playerArg0 =
                entry.targetType === MenuTargetType.PLAYER &&
                typeof entry.playerServerId === "number" &&
                Number.isFinite(entry.playerServerId)
                    ? entry.playerServerId | 0
                    : undefined;
            const idx = state.add({
                option: entry.option,
                target: entry.target,
                action: entry.action,
                targetType: entry.targetType,
                targetId: entry.targetId,
                arg0: entry.identifier ?? npcArg0 ?? playerArg0,
                arg1: entry.param0,
                arg2: entry.param1,
                itemId: entry.itemId,
                mapX: entry.mapX,
                mapY: entry.mapY,
                playerServerId: entry.playerServerId,
                actionIndex: entry.actionIndex,
                opcode: entry.opcode,
                handler: entry.onClick,
                source: entry,
            });
            entry.menuStateIndex = idx;
        }
    }
    return list;
}

/**
 * Convert widget-origin menu entries into SimpleMenuEntry[] (OSRS display order) and wire
 * default widget action/examine hooks. This centralizes the mapping logic used by the GL UI.
 */
export function widgetEntriesToSimple(
    entries: Array<WidgetMenuEntryInput> | undefined,
    ctx: {
        ui: any;
        chosenWidget: any;
        scheduleRender: () => void;
        menuState?: MenuState;
        label?: TargetLabelOptions;
    },
): SimpleMenuEntry[] {
    const { ui, chosenWidget, scheduleRender, menuState } = ctx;
    const includeIds = !!ctx.label?.includeExamineIds;
    if (menuState) menuState.reset();

    const resolveWidgetItemId = (entry?: WidgetMenuEntryInput): number | undefined => {
        const explicit = entry?.widgetAction?.itemId;
        if (typeof explicit === "number" && Number.isFinite(explicit) && explicit >= 0) {
            return explicit | 0;
        }
        const fallback = chosenWidget?.itemId;
        if (typeof fallback === "number" && Number.isFinite(fallback) && fallback >= 0) {
            return fallback | 0;
        }
        return undefined;
    };

    const formatWidgetTarget = (entry: WidgetMenuEntryInput): string | undefined => {
        const target = entry.target;
        const lower = String(entry.option || "")
            .trim()
            .toLowerCase();
        if (!includeIds || (lower !== "examine" && lower !== "inspect") || isWidgetInspectOperation(entry)) {
            return target;
        }
        return appendDebugIdLabel(target, resolveWidgetItemId(entry));
    };

    const closeMenus = () => {
        if (ui?.menu) ui.menu.open = false;
        ui.menu = undefined;
        (ui as any)?.closeWorldMenu?.();
        scheduleRender();
    };

    const buildOnClick = (
        e: WidgetMenuEntryInput,
        option: string,
        target: string | undefined,
        opSubIndex?: number,
    ): ((gx?: number, gy?: number, ctx?: MenuClickContext) => void) => {
        const lower = String(option || "").toLowerCase();
        const inspectOperation = isWidgetInspectOperation(e, option);
        const widget = e.widget ?? chosenWidget;
        // Item Examine (including static equipment slots) keeps its local text/price
        // owner. An itemless CC_CREATE row can instead configure Examine as an op.
        const examineOperation = lower === "examine" && hasNativeWidgetOperation(e) &&
            (widget?.fileId === -1 || widget?.examineAsOperation === true) && widget?.itemId < 0 && typeof e.onClick !== "function";
        const shouldDispatchWidgetAction =
            !e.suppressWidgetAction &&
            lower !== "cancel" &&
            (lower !== "examine" || examineOperation) &&
            (lower !== "inspect" || inspectOperation);
        const dispatchWidgetAction = (clickCtx?: MenuClickContext): boolean => {
            if (!shouldDispatchWidgetAction) return false;
            const hook = ui?.onWidgetAction;
            if (typeof hook !== "function") return false;
            try {
                // widget ops on item containers need slot/itemId.
                // Dynamic CC_CREATE children store slot index in `childIndex`.
                const widget = e.widget ?? chosenWidget;
                const fallbackSlot =
                    typeof widget?.childIndex === "number"
                        ? widget.childIndex | 0
                        : undefined;
                const fallbackItemId =
                    typeof widget?.itemId === "number" ? widget.itemId | 0 : undefined;
                hook({
                    widget,
                    option,
                    target,
                    source: clickCtx?.source ?? "menu",
                    cursorX: ui?.mouseX,
                    cursorY: ui?.mouseY,
                    slot: e.widgetAction?.slot ?? fallbackSlot,
                    itemId: e.widgetAction?.itemId ?? fallbackItemId,
                    opIndex: e.opIndex,
                    opSubIndex,
                });
                return true;
            } catch (err) {
                console.warn?.("[menu] widget action dispatch failed", err);
                return false;
            }
        };
        if (typeof e.onClick === "function" && opSubIndex === undefined) {
            const entryOnClick = e.onClick;
            return (gx?: number, gy?: number, clickCtx?: MenuClickContext) => {
                dispatchWidgetAction(clickCtx);
                try {
                    entryOnClick(gx, gy, clickCtx);
                } catch (err) {
                    console.warn?.("[menu] widget entry onClick threw", err);
                }
                closeMenus();
            };
        }
        if (lower === "cancel" || (lower === "examine" && !examineOperation) || (lower === "inspect" && !inspectOperation)) {
            return () => {
                const hook = ui?.onWidgetExamine || ui?.setDetails;
                if (typeof hook === "function") hook(chosenWidget);
                closeMenus();
            };
        }
        return (gx?: number, gy?: number, clickCtx?: MenuClickContext) => {
            const dispatched = dispatchWidgetAction(clickCtx);
            if (!dispatched) {
                console.log(
                    `[ui] widget action: ${option}` + (target ? ` -> ${target}` : ""),
                    chosenWidget,
                );
            }
            closeMenus();
        };
    };

    const list: SimpleMenuEntry[] = (entries || []).map((e) => {
        const target = formatWidgetTarget(e);
        const pinnedSubIndex =
            typeof e.opSubIndex === "number" && e.opSubIndex >= 1 ? e.opSubIndex | 0 : undefined;
        const mapped: SimpleMenuEntry = {
            option: e.option,
            optionText: e.optionText,
            target,
            action: e.option.trim().toLowerCase() === "inspect" && !isWidgetInspectOperation(e)
                ? MenuAction.Examine : inferMenuAction(e.option),
            targetType: target ? MenuTargetType.ITEM : MenuTargetType.NONE,
            opcode: e.opcode,
            identifier: withSubOp(e.opIndex ?? (e.opcode === 25 ? 0 : 1), pinnedSubIndex),
            opIndex: e.opIndex,
            param0: e.widgetAction?.slot ?? (e.widget ?? chosenWidget)?.childIndex ?? -1,
            param1: (e.widget ?? chosenWidget)?.uid ?? -1,
            itemId: resolveWidgetItemId(e) ?? -1,
            forceLeftClick: e.forceLeftClick,
            // Kept so the Swap submenus can tell a pinned sub-row copy from the op it copies.
            opSubIndex: pinnedSubIndex,
            onClick: buildOnClick(e, e.option, target, pinnedSubIndex),
        };
        // Submenu entries dispatch the same widget op with a 1-based opSubIndex.
        // The submenu header shows the parent entry's target; sub rows have no target.
        // A pinned submenu row is itself one row: it keeps no copy of its op's submenu.
        if (pinnedSubIndex === undefined && Array.isArray(e.subOptions) && e.subOptions.length > 0) {
            mapped.subEntries = e.subOptions
                .map((subText, subIdx) => ({
                    option: subText,
                    target: "",
                    opcode: mapped.opcode,
                    identifier: withSubOp(mapped.identifier!, subIdx + 1),
                    param0: mapped.param0,
                    param1: mapped.param1,
                    itemId: mapped.itemId,
                    onClick: buildOnClick(e, subText, "", subIdx + 1),
                }))
                .filter((sub) => sub.option.length > 0);
        }
        return mapped;
    });
    // Widget-derived menu entries are already provided in OSRS display order (top-to-bottom).
    // normalizeMenuEntries expects OSRS insertion order (reverse-render semantics) and would invert
    // widget ops like minimap orbs.
    // Client plugins reorder an inventory item's menu and may add to it (e.g. "Swap left-click").
    return transformWidgetMenuEntries(chosenWidget, list, true);
}
