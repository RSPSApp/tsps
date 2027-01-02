import { HapticEvent, haptic, isHapticInteractionOpcode } from "../../game/input/Haptics";
import type { SimpleMenuEntry } from "./MenuEngine";
import type { MenuTransformContext } from "./menuTransforms";

export type MenuActionData = {
    param0: number; param1: number; opcode: number; identifier: number;
    itemId: number; option: string; target: string; screenX: number; screenY: number;
    /** The menu row that was clicked, when one was. */
    entry?: SimpleMenuEntry;
    /** The row runs its own handler instead of a dispatched action, which `click` must do for a row a plugin changed. */
    direct?: boolean;
    /** What the client does with any click that nothing consumed, before the action itself. */
    before?: () => void;
    /** Set by `click`: a plugin changed what the row does, so its own handler must not run. */
    retargeted?: boolean;
};
export type MenuEventHooks = {
    prepare?(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[];
    build(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[];
    opened(entries: SimpleMenuEntry[]): SimpleMenuEntry[];
    /** The menu of the interface element under the mouse, when plugins may have changed it since it was drawn. */
    hovered?(): SimpleMenuEntry[] | undefined;
    shouldOpen(open: boolean): boolean;
    click(action: MenuActionData): boolean;
};
let hooks: MenuEventHooks | undefined;
let dispatchDepth = 0;
/** Above 0 while a click `hooks` has already seen is carried out. */
let posted = 0;
/**
 * Each sees a click before it is dispatched, and returning true consumes it (nothing goes to the
 * server). The client adds none: plugins use MenuOptionClicked, and tests watch clicks here.
 */
export const menuClickListeners = new Set<(action: MenuActionData) => boolean>();
export function setMenuEventHooks(next: MenuEventHooks | undefined): () => void {
    hooks = next;
    return () => { if (hooks === next) hooks = undefined; };
}
export function buildPluginMenu(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
    return hooks?.build(entries, context) ?? entries;
}
export function preparePluginMenu(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
    return hooks?.prepare?.(entries, context) ?? entries;
}
export function openPluginMenu(entries: SimpleMenuEntry[]): SimpleMenuEntry[] {
    return hooks?.opened(entries) ?? entries;
}
export function hoveredPluginMenu(): SimpleMenuEntry[] | undefined { return hooks?.hovered?.(); }
export function pluginShouldOpenMenu(open: boolean): boolean { return hooks?.shouldOpen(open) ?? open; }

/** Runs what a click does after the hooks have seen it, so that a dispatch inside is not a second click. */
export function withPostedClick(run: () => void): void {
    posted++;
    try { run(); } finally { posted--; }
}

/** Shows the hooks a click on a row that is about to run its own handler. True when they handled it. */
export function postMenuEntryClick(entry: SimpleMenuEntry | undefined, screenX = 0, screenY = 0, before?: () => void): boolean {
    if (!entry || !hooks || posted > 0 || dispatchDepth > 0) return false;
    return hooks.click({ param0: entry.param0 ?? entry.mapX ?? 0, param1: entry.param1 ?? entry.mapY ?? 0, opcode: entry.opcode ?? 0,
        identifier: entry.identifier ?? entry.targetId ?? 0, itemId: entry.itemId ?? -1, option: entry.option, target: entry.target ?? "",
        screenX, screenY, entry, direct: true, before });
}

/** Clicks a row that runs its own handler. */
export function clickMenuEntry(entry: SimpleMenuEntry | undefined, run: () => void, screenX = 0, screenY = 0, before?: () => void): void {
    if (entry && hooks && postMenuEntryClick(entry, screenX, screenY, before)) return;
    before?.();
    if (entry && hooks) withPostedClick(run);
    else run();
}

/** Nested widget/world dispatches describe one click and must post it only once. */
export function dispatchMenuAction(action: MenuActionData, dispatch: (action: MenuActionData) => void): void {
    const nested = dispatchDepth !== 0;
    // One pulse per interaction with the world; interface ops and Walk here stay silent.
    if (!nested && isHapticInteractionOpcode(action.opcode)) haptic(HapticEvent.OP);
    dispatchDepth++;
    try {
        if (!nested && posted === 0 && hooks?.click(action)) return;
        action.before?.();
        if (!nested) for (const listener of menuClickListeners) if (listener(action)) return;
        dispatch(action);
    } finally { dispatchDepth--; }
}
