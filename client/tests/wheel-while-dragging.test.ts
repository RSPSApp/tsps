import { strict as assert } from "node:assert";

import { ClickMode } from "../game/InputManager";
import { processWidgetIf1ScrollbarInput } from "../game/widgets/input/widgetIf1ScrollbarInput";
import { processWidgetScrollWheelInput } from "../game/widgets/input/widgetScrollWheelInput";

/**
 * The wheel scrolls while a widget is dragged, as natively (scroll listeners are queued whatever
 * is held): the bank scrolls under a held item. The old scrollbar arrows and handle stay with the
 * press.
 */
const dragging: any = { isDraggingWidget: true };

// --- A scroll listener under the cursor.
{
    let scrolled = 0;
    const list: any = { uid: (12 << 16) | 13, _absX: 0, _absY: 0, width: 100, height: 100, jsListeners: { onScrollWheel: (e: { mouseY: number }) => (scrolled += e.mouseY) } };
    const input: any = { wheelDeltaY: 200, pinchZoomDelta: 0, getCameraZoomDelta: () => 200, clearWheel() {} };
    const deps: any = { getCs2Vm: () => ({ context: {}, scriptCallbackListeners: new Set() }) };
    const widgetManager: any = { isEffectivelyHidden: () => false, getContainerUidForGroup: () => undefined };
    processWidgetScrollWheelInput(deps, { input, mx: 50, my: 50, hits: [list] } as any, widgetManager, dragging);
    assert.equal(scrolled, 2, "two notches reach the listener during a drag");
}

// --- An old (IF1) list: 45 pixels per notch; a held button does not press its arrows.
{
    const list: any = { uid: 7, type: 0, isIf3: false, x: 0, y: 0, width: 100, height: 100, scrollHeight: 1000, scrollY: 500 };
    const widgetManager: any = { isEffectivelyHidden: () => false, invalidateScroll() {} };
    const state: any = { if1ScrollbarDragging: false, if1AlternativeScrollbarWidth: 0 };
    const frame = (input: any, mx: number, my: number): any => ({ input, mx, my, allRoots: [list], getStaticChildren: () => [] });

    processWidgetIf1ScrollbarInput({} as any, state, frame({ clickMode2: ClickMode.LEFT, wheelDeltaY: 100, clearWheel() {} }, 50, 50), widgetManager, dragging);
    assert.equal(list.scrollY, 545, "the wheel scrolls the list during a drag");

    processWidgetIf1ScrollbarInput({} as any, state, frame({ clickMode2: ClickMode.LEFT, wheelDeltaY: 0, clearWheel() {} }, 105, 5), widgetManager, dragging);
    assert.equal(list.scrollY, 545, "the up arrow under a dragged widget is not pressed");
}

console.log("wheel-while-dragging: ok");
