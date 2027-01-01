import type { InputManager } from "../../InputManager";
import type { WidgetInputControllerDeps } from "./widgetInputTypes";
import type { WidgetInteractionController } from "../WidgetInteractionController";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import { ClientState } from "../../ClientState";
import { chooseDefaultMenuEntry, gameOptionOf, shouldLeftClickOpenMenu, type DefaultChoiceState, type SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import {
    deriveMenuEntriesForWidget,
    deriveRawMenuEntriesForWidget,
    getSelectionTargetEntries,
    getWidgetTargetLabelForMenu,
    hasNativeWidgetOperation,
    isSelectionActive,
    sanitizeText,
} from "../../../widgets/menu/utils";

export type PrimaryWidgetAction = {
    option: string;
    target: string;
    slot?: number;
    itemId?: number;
    opIndex?: number;
    /** 1-based sub-op of opIndex, when the left-click is a submenu row a plugin pinned. */
    opSubIndex?: number;
    /**
     * The left click opens the Choose Option menu instead of acting, as OSRS does when the top
     * entry is a low-priority op (opcode 1007) or one-button mode is on with a choice to offer.
     */
    opensMenu?: boolean;
    /** The menu row a left click runs. */
    entry?: SimpleMenuEntry;
    /** A plugin took the widget's ops out of its menu: a left click runs none, only its press script. */
    removed?: boolean;
};

export type PrimaryWidgetActionResolver = (w: any) => PrimaryWidgetAction;

export function createPrimaryWidgetActionResolver(
    deps: WidgetInputControllerDeps,
    input: InputManager,
    widgetManager: WidgetManager,
    widgetInteraction: WidgetInteractionController,
): PrimaryWidgetActionResolver {
    const getWidgetFlags = (w: any): number => widgetManager.getWidgetFlags(w);
    const getWidgetOpMask = (w: any): number => widgetManager.getWidgetOpMask(w);
    const getPrimaryWidgetAction = (
        w: any,
    ): PrimaryWidgetAction => {
        // Prefer deriving options from the parent widget for dynamic children only when the parent
        // holds the ops (e.g., equipped item icons inside equipment slot components).
        // For dynamic children (fileId=-1), check if parent has menu ops.
        // Menu options show if transmit flag OR onOp handler.
        // Must check actions, targetVerb, AND onOp handler (not just actions/targetVerb).
        const menuWidget = (() => {
            const isDynamic = (w?.fileId | 0) === -1;
            const parentUid = (w as any)?.parentUid;
            if (isDynamic && typeof parentUid === "number" && parentUid !== -1) {
                const parent = widgetManager?.getWidgetByUid?.(parentUid);
                if (parent) {
                    const parentHasOps =
                        (Array.isArray((parent as any).actions) &&
                            (parent as any).actions.some((a: any) => !!sanitizeText(a))) ||
                        !!sanitizeText((parent as any).targetVerb) ||
                        (deps.getSpellSelection().getWidgetTargetMask(parent) > 0 &&
                            !!sanitizeText((parent as any).spellActionName)) ||
                        !!((parent as any).onOp || (parent as any).eventHandlers?.onOp);
                    const selfHasOps =
                        (Array.isArray((w as any).actions) &&
                            (w as any).actions.some((a: any) => !!sanitizeText(a))) ||
                        !!sanitizeText((w as any).targetVerb) ||
                        (deps.getSpellSelection().getWidgetTargetMask(w) > 0 &&
                            !!sanitizeText((w as any).spellActionName)) ||
                        !!((w as any).onOp || (w as any).eventHandlers?.onOp);
                    if (parentHasOps && !selfHasOps) return parent;
                }
            }
            return w;
        })();

        let entryOption: string | undefined;
        let entryTarget: string | undefined;
        let entryOpIndex: number | undefined;
        let entryOpSubIndex: number | undefined;
        let opensMenu = false;
        let removed = false;
        let entry: SimpleMenuEntry | undefined;
        const getWidgetByUidLocal = (uid: number) => widgetManager?.getWidgetByUid(uid);
        try {
            const derived = deriveMenuEntriesForWidget(
                menuWidget,
                false,
                getWidgetFlags,
                getWidgetByUidLocal,
                getWidgetOpMask,
            ) as any[];

            // Fallback: pick the first actionable entry from the derived list (matches hover label).
            const fallback = Array.isArray(derived)
                ? derived.find((e) => {
                      const lower = gameOptionOf(e);
                      return (
                          lower &&
                          lower !== "cancel" &&
                          lower !== "examine" &&
                          (lower !== "inspect" || hasNativeWidgetOperation(e)) &&
                          lower !== "walk here"
                      );
                  })
                : undefined;
            if (fallback?.option) {
                entryOption = String(fallback.gameOption ?? fallback.option);
                entryTarget = fallback.gameTarget ?? fallback.target;
                entryOpIndex =
                    typeof fallback.opIndex === "number" ? fallback.opIndex | 0 : undefined;
            }

            // Widget menu entries are already in OSRS display order (top-to-bottom).
            // normalizeMenuEntries expects OSRS insertion order and would reverse widget ops
            // (e.g., minimap orbs), breaking primary click selection.
            const normalized = derived as any[];
            // Shift-click drop is already in the order (transformWidgetMenuEntries).
            const state: DefaultChoiceState = {
                hasSelectedSpell: ClientState.isSpellSelected,
                hasSelectedItem: ClientState.isItemSelected === 1,
            };
            const chosen = menuWidget.examineAsOperation === true
                ? normalized.find(e => hasNativeWidgetOperation(e) && gameOptionOf(e) === "examine") ?? chooseDefaultMenuEntry(normalized, state)
                : chooseDefaultMenuEntry(normalized, state);
            opensMenu =
                !state.hasSelectedSpell &&
                !state.hasSelectedItem &&
                // A plugin's pinned row or a shift-click op is the left click, not the top row.
                (chosen === undefined || chosen === normalized[0]) &&
                shouldLeftClickOpenMenu(normalized, deps.getLeftClickOpensMenu?.() === true);
            entry = chosen && {
                ...chosen,
                identifier: chosen.identifier ?? chosen.opIndex,
                param0: chosen.param0 ?? menuWidget.childIndex ?? -1,
                param1: chosen.param1 ?? menuWidget.uid,
                itemId: chosen.itemId ?? menuWidget.itemId ?? -1,
            };
            const lower = gameOptionOf(chosen);
            // An Examine or Inspect that a plugin moved to the top is the left click.
            const isNonAction =
                lower === "cancel" ||
                (chosen?.swapPinned !== true && lower === "examine" && menuWidget.examineAsOperation !== true) ||
                (chosen?.swapPinned !== true && lower === "inspect" && !hasNativeWidgetOperation(chosen)) ||
                lower === "walk here";
            // Only a plugin can empty a menu, and its rows are known by their MenuEntry.
            if ((!chosen || lower === "cancel") && (normalized.length === 0 || normalized[0].menuEntry)) {
                const own = getSelectionTargetEntries(menuWidget) ??
                    (isSelectionActive() ? [] : deriveRawMenuEntriesForWidget(menuWidget, false, getWidgetFlags, getWidgetByUidLocal, getWidgetOpMask));
                removed = own.some((e) => gameOptionOf(e) !== "cancel");
            }
            if (chosen && !isNonAction) {
                // The game knows the op by its own text, whatever a plugin shows.
                entryOption = chosen.gameOption ?? String(chosen.option);
                entryTarget = chosen.gameTarget ?? chosen.target;
                entryOpIndex =
                    typeof (chosen as any).opIndex === "number"
                        ? (chosen as any).opIndex | 0
                        : undefined;
                // A pinned submenu row (opIndex plus a sub-op) sends what choosing that row from
                // the right-click submenu sends.
                entryOpSubIndex =
                    typeof (chosen as any).opSubIndex === "number" && (chosen as any).opSubIndex >= 1
                        ? (chosen as any).opSubIndex | 0
                        : undefined;
            }

        } catch {}
        const fallbackActionFromWidgetActions = (): string | undefined => {
            const actions: Array<string | null | undefined> = Array.isArray(w?.actions)
                ? w.actions
                : [];
            for (const a of actions) {
                const p = sanitizeText(a);
                if (p) return p;
            }
            return undefined;
        };
        const option =
            sanitizeText(entryOption) ??
            fallbackActionFromWidgetActions() ??
            sanitizeText(w?.targetVerb) ??
            (deps.getSpellSelection().getWidgetTargetMask(w) > 0 ? sanitizeText(w?.spellActionName) : undefined) ??
            "Ok";
        const target =
            (sanitizeText(entryTarget) ? String(entryTarget).trim() : undefined) ??
            getWidgetTargetLabelForMenu(menuWidget) ??
            "";
        const slot = typeof w?.childIndex === "number" ? w.childIndex | 0 : undefined;
        const itemId = typeof w?.itemId === "number" && w.itemId >= 0 ? w.itemId | 0 : undefined;
        return { option, target, slot, itemId, opIndex: entryOpIndex, opSubIndex: entryOpSubIndex, ...(entry && { entry }), ...(opensMenu && { opensMenu }), ...(removed && { removed }) };
    };
    return getPrimaryWidgetAction;
}
