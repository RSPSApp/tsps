import { ClientState } from "../../../game/ClientState";
import type { InputManager } from "../../../game/InputManager";
import type { WidgetNode } from "../../WidgetNode";
import { hasWidgetInteraction } from "../../hasWidgetInteraction";
import { GLRenderer } from "../renderer";
import { ensureInput } from "../ui-input";
import type { CachedClickTarget, WidgetClickMeta } from "./clickTypes";
import { CANCEL_SELECTION_HANDLER } from "./constants";
export function beginWidgetUiFrame(glr: GLRenderer): void {
    try {
        const input = ensureInput(glr, () => {}, undefined);
        input.beginFrame();
    } catch {}
}

export function processWidgetUiInput(
    glr: GLRenderer,
    inputManager: InputManager | undefined,
): void {
    if (!inputManager) return;
    try {
        const input = ensureInput(glr, () => {}, undefined);
        const targetCount = input.getClicks().getTargetCount();
        if (targetCount > 0) {
            input.processInput(inputManager);
        }
    } catch (e) {
        console.error("[widgets-gl] processWidgetUiInput error:", e);
    }
}

export function detachGLUI(glr: GLRenderer) {
    const canvas = glr.canvas as any;
    try {
        if (typeof canvas.__detachUI === "function") canvas.__detachUI();
        if (canvas.__input) {
            try {
                canvas.__input.detach();
            } catch {}
            canvas.__input = undefined;
        }
        if (canvas.__scrolls) canvas.__scrolls = undefined;
        if (canvas.__clicks) canvas.__clicks = undefined;
    } catch {}
}

/**
 * Clean up click targets and metadata for a closed interface group.
 * Call this when an interface closes to prevent stale click targets from persisting.
 */
export function cleanupInterfaceClickTargets(canvas: HTMLCanvasElement, groupId: number): void {
    const canvasAny = canvas as any;

    // Clean clickTargetCache (cached CachedClickTarget objects)
    const clickTargetCache: Map<number, CachedClickTarget> | undefined =
        canvasAny.__clickTargetCache;
    if (clickTargetCache) {
        for (const uid of [...clickTargetCache.keys()]) {
            if (((uid >>> 16) & 0xffff) === groupId) {
                clickTargetCache.delete(uid);
            }
        }
    }

    // Clean clickMetaMap (widget click metadata)
    const clickMetaMap: Map<number, WidgetClickMeta> | undefined = canvasAny.__clickMetaMap;
    if (clickMetaMap) {
        for (const uid of [...clickMetaMap.keys()]) {
            if (((uid >>> 16) & 0xffff) === groupId) {
                clickMetaMap.delete(uid);
            }
        }
    }

    // Clean from ClickRegistry via unregisterWidgetGroup
    // Access clicks via __input.getClicks() first (UIInputBridge), then fallback to __clicks
    const clicks =
        (canvasAny.__input as any)?.getClicks?.() ||
        (canvasAny.__inputBridge as any)?.getClicks?.() ||
        canvasAny.__clicks;
    if (clicks?.unregisterWidgetGroup) {
        clicks.unregisterWidgetGroup(groupId);
    }
}

/**
 * Drop the click target and metadata of one deleted widget (CC_DELETE / CC_DELETEALL). Each is
 * removed on its own: a widget can have metadata or a registered target without a cache entry.
 */
export function cleanupWidgetClickTarget(canvas: HTMLCanvasElement, uid: number): void {
    const canvasAny = canvas as any;
    const clickTargetCache: Map<number, CachedClickTarget> | undefined =
        canvasAny.__clickTargetCache;
    const targetId = clickTargetCache?.get(uid)?.id ?? `widget:${uid}`;
    clickTargetCache?.delete(uid);
    (canvasAny.__clickMetaMap as Map<number, WidgetClickMeta> | undefined)?.delete(uid);
    const clicks =
        (canvasAny.__input as any)?.getClicks?.() ||
        (canvasAny.__inputBridge as any)?.getClicks?.() ||
        canvasAny.__clicks;
    clicks?.unregister?.(targetId);
}

/**
 * While a spell or item is selected, a drawn widget without options has a click target that
 * cancels the selection. An identical rebuild isn't redrawn, so its new widget takes over the
 * target of the one it replaced.
 */
export function keepCancelSelectionTarget(canvas: HTMLCanvasElement, before: WidgetNode, after: WidgetNode): void {
    if (!ClientState.isSpellSelected && ClientState.isItemSelected !== 1) return;
    // Only where one was drawn: a widget scrolled out of view has a position but no target.
    if (!(before as any).__clickTargetId || hasWidgetInteraction(after)) return;
    const canvasAny = canvas as any;
    const target: CachedClickTarget = {
        id: `widget:${after.uid}`,
        rect: { x: after._absX ?? 0, y: after._absY ?? 0, w: after._absWidth ?? 0, h: after._absHeight ?? 0 },
        priority: 50,
        onClick: CANCEL_SELECTION_HANDLER,
        requiresPress: true,
        persist: true,
        widgetUid: after.uid,
    };
    (canvasAny.__clickTargetCache as Map<number, CachedClickTarget> | undefined)?.set(after.uid, target);
    (after as any).__clickTargetId = target.id;
    const clicks =
        (canvasAny.__input as any)?.getClicks?.() ||
        (canvasAny.__inputBridge as any)?.getClicks?.() ||
        canvasAny.__clicks;
    clicks?.register?.(target);
}
