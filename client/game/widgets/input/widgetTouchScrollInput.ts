import type { WidgetManager } from "../../../widgets/WidgetManager";
import type { WidgetInputControllerDeps, WidgetInputFrame } from "./widgetInputTypes";

/** scrollbar_vertical's wheel handler (36): (scrollbar, layer, step), set on the layer by 31. */
const SCROLLBAR_WHEEL_SCRIPT = 36;
/** Its scroll-to (37): (scrollbar, layer, scrollY, 1) sets the layer's scroll and moves the thumb. */
const SCROLLBAR_SCROLL_TO_SCRIPT = 37;
const MAX_PARENT_DEPTH = 16;

type ScrollLayer = {
    uid: number;
    type?: number;
    height?: number;
    scrollY?: number;
    scrollHeight?: number;
    parentUid?: number;
    hidden?: boolean;
    isHidden?: boolean;
    _absHeight?: number;
    onScroll?: any[];
    eventHandlers?: { onScroll?: { scriptId: number; intArgs: number[] } };
};

// Swipe state, anchored to where the swipe started so nothing accumulates.
let touchDrag: { layerUid: number; startY: number; startScrollY: number } | null = null;

/**
 * A layer the cache wired to a scrollbar (scrollbar_vertical), with something to scroll. Only
 * those: a full-screen layer that merely reports a scroll height would take every swipe from
 * the camera.
 */
function isScrollable(widget: ScrollLayer | undefined): boolean {
    if (!widget || widget.hidden || widget.isHidden || (widget.type ?? 0) !== 0) return false;
    return (widget.scrollHeight ?? 0) > (widget.height ?? 0) && scrollbarOf(widget) !== undefined;
}

/** The scrollable layer under the finger: the topmost hit, or the nearest ancestor of one. */
function findScrollLayer(
    hits: readonly any[] | undefined,
    widgetManager: WidgetManager,
): ScrollLayer | undefined {
    if (!hits) return undefined;
    for (let i = hits.length - 1; i >= 0; i--) {
        const layer = scrollLayerOf(hits[i], widgetManager);
        if (layer) return layer;
    }
    return undefined;
}

/** The widget itself or its nearest ancestor that a swipe scrolls. */
function scrollLayerOf(widget: any, widgetManager: WidgetManager): ScrollLayer | undefined {
    let current: ScrollLayer | undefined = widget;
    for (let depth = 0; current && depth < MAX_PARENT_DEPTH; depth++) {
        if (isScrollable(current)) return current;
        const parentUid = current.parentUid;
        if (typeof parentUid !== "number" || parentUid < 0) break;
        current = widgetManager.getWidgetByUid(parentUid) as ScrollLayer | undefined;
    }
    return undefined;
}

/** Whether a swipe that starts on this widget scrolls a layer (bank, lists) instead of dragging. */
export function isInTouchScrollLayer(widget: any, widgetManager: WidgetManager): boolean {
    return scrollLayerOf(widget, widgetManager) !== undefined;
}

/** The scrollbar scrollbar_vertical wired to this layer, from the wheel listener it set. */
function scrollbarOf(layer: ScrollLayer): number | undefined {
    const handler = layer.eventHandlers?.onScroll;
    if (handler?.scriptId === SCROLLBAR_WHEEL_SCRIPT) return handler.intArgs[0];
    const listener = layer.onScroll;
    if (Array.isArray(listener) && listener[0] === SCROLLBAR_WHEEL_SCRIPT && typeof listener[1] === "number") {
        return listener[1];
    }
    return undefined;
}

/**
 * A swipe that starts on a scrolling layer holds no button, so it scrolls the layer here, through
 * its scrollbar's own script so the thumb follows. Returns true while it owns the swipe. (A finger
 * on the thumb itself holds LEFT and runs the cache's scrollbar drag, see touchDragAt.)
 */
export function processWidgetTouchScroll(
    deps: WidgetInputControllerDeps,
    frame: WidgetInputFrame,
    widgetManager: WidgetManager,
): boolean {
    const { input } = frame;
    if (!input.isTouch || !input.mouseWheelDown) {
        touchDrag = null;
        return false;
    }

    let layer: ScrollLayer | undefined;
    if (touchDrag) {
        layer = widgetManager.getWidgetByUid(touchDrag.layerUid) as ScrollLayer | undefined;
        if (!layer || !isScrollable(layer)) {
            touchDrag = null;
            return false;
        }
    } else {
        layer = findScrollLayer(frame.hits, widgetManager);
        if (!layer) return false;
    }
    widgetManager.ensureLayout(layer as never);

    // The pointer is in canvas pixels, sizes are logical (scaled UI / HiDPI).
    const height = Math.max(0, (layer.height ?? 0) | 0);
    const absHeight = layer._absHeight ?? 0;
    const scaleY = absHeight > 0 && height > 0 ? absHeight / height : 1;
    const my = frame.my / scaleY;
    if (!touchDrag) {
        touchDrag = { layerUid: layer.uid, startY: my, startScrollY: (layer.scrollY ?? 0) | 0 };
    }

    const maxScrollY = Math.max(0, ((layer.scrollHeight ?? 0) | 0) - height);
    const next = Math.min(Math.max(0, Math.round(touchDrag.startScrollY - (my - touchDrag.startY))), maxScrollY);
    if (((layer.scrollY ?? 0) | 0) !== next) {
        deps.executeScriptListener(layer, [SCROLLBAR_SCROLL_TO_SCRIPT, scrollbarOf(layer), layer.uid, next, 1]);
    }
    input.consumeCameraDrag();
    return true;
}
