import type { Cs2Vm } from "../../../rs/cs2/Cs2Vm";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import type { TouchItemDrag } from "../../input/TouchGestureRecognizer";
import { isWidgetDraggable } from "../interaction/widgetDragHelpers";
import type { WidgetInteractionController } from "../WidgetInteractionController";
import { offersMenuOp } from "./widgetClickInput";
import { isInTouchScrollLayer } from "./widgetTouchScrollInput";

/** cc_settrans: the hover script (onMouseRepeat) that fades a window's resize handle in. */
const FADE_IN_SCRIPT = 244;
/** event_comsubid as a script argument: the widget the event is on. */
const ITSELF = -2147483643;

/**
 * A window's resize handle: a sprite at its edge that shows only while the pointer is on it. A
 * finger leaves it alone, as the cache's can_resize_interface does on mobile: on a phone the world
 * map fills the screen, and a swipe from its edge would shrink it. Its transparency does not tell:
 * a tap on the edge has just faded it in for the next swipe, and the mobile hotkey list and ranked
 * poll rows are dragged by an invisible rectangle. A handle fades itself in; a title of the clan's Rank
 * Titles list, which is dragged onto a rank, fades in the backing behind it with the same script.
 */
function isResizeHandle(widget: any): boolean {
    const handler = widget.eventHandlers?.onMouseRepeat, listener = widget.onMouseRepeat;
    return (handler?.scriptId === FADE_IN_SCRIPT && handler.intArgs?.[1] === ITSELF) ||
        (Array.isArray(listener) && listener[0] === FADE_IN_SCRIPT && listener[2] === ITSELF);
}

/** cc_setdragdeadtime(^max_32bit_int): the bank's "New tab" button takes drops but is never dragged itself. */
const NEVER_DRAGS = 0x7fffffff;

/**
 * How a finger that lands on `hits` (bottom to top) drags what is under it: an item, or anything
 * else a mouse can drag, such as a puzzle piece, a slider or a scrollbar's thumb.
 */
export function touchDragAt(hits: readonly any[], widgetManager: WidgetManager): TouchItemDrag {
    let buttonAbove = false;
    for (let i = hits.length - 1; i >= 0; i--) {
        const widget = hits[i];
        if (widgetManager.isEffectivelyHidden(widget.uid)) continue;
        const isItem = widget.itemId >= 0;
        const drags = isItem ||
            (!buttonAbove && !isResizeHandle(widget) && widget.dragThreshold !== NEVER_DRAGS);
        if (drags && isWidgetDraggable(widgetManager, widget)) {
            // Scrolling lists (the bank) keep swipe scrolling; what is in them drags after a short hold.
            if (isInTouchScrollLayer(widget, widgetManager)) return "afterHold";
            // An item waits out its own dead time. A bank tab or a puzzle piece has none: one pixel of
            // a tap that slips would drag it, so it is pressed only once the finger has really moved.
            return isItem || "afterMove";
        }
        // A press goes to the button over a draggable thing, so a swipe that starts there must not press it.
        buttonAbove ||= offersMenuOp(
            widget,
            (w) => widgetManager.getWidgetFlags(w),
            (w) => widgetManager.getWidgetOpMask(w),
        );
    }
    return false;
}

/**
 * A second finger or the system takes a touch away in the middle of a drag. An item goes back to
 * its slot. A scrollbar or a slider has already moved what it controls, so its drag ends where it
 * is, dropped on nothing: only going back would leave the thumb and its list apart.
 */
export function cancelTouchDrag(widgetInteraction: WidgetInteractionController, cs2Vm: Pick<Cs2Vm, "invokeEventHandler">): void {
    const widget = widgetInteraction.clickedWidget;
    if (widget && widgetInteraction.isDraggingWidget && !(widget.itemId >= 0)) {
        cs2Vm.invokeEventHandler(widget, "onDragComplete", {
            mouseX: widgetInteraction.dragScriptX,
            mouseY: widgetInteraction.dragScriptY,
            dragTarget: null,
        });
    }
    widgetInteraction.clearWidgetInteractionState();
}
