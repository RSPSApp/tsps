import { strict as assert } from "node:assert";
import { test } from "node:test";

import { WidgetInteractionController } from "../game/widgets/WidgetInteractionController";
import { processWidgetDragInput } from "../game/widgets/input/widgetDragInput";
import { processWidgetReleaseInput } from "../game/widgets/input/widgetReleaseInput";

// A drop lands on what is under the cursor as the button is let go: also when the list scrolled
// under a cursor held still, and when the cursor arrived after the last drag frame.
const DRAG_TARGET = 1 << 20, ROW = 20;

/** A 100 pixel list of 20 rows, row 0 picked up at (50, 10), dragged by frames a client cycle apart. */
function dragging() {
    const list: any = { uid: 1, type: 0, x: 0, y: 0, width: 100, height: 100, scrollX: 0, scrollY: 0 };
    list.children = Array.from({ length: 20 }, (_, i) => (
        { uid: 100 + i, childIndex: i, fileId: 0, type: 3, x: 0, y: i * ROW, width: 100, height: ROW, flags: DRAG_TARGET }));
    const source = Object.assign(list.children[0], { _absX: 0, _absY: 0 });
    const cycles = { cycleCntr: 100 };
    const drops: (number | null)[] = [];
    let scroll = 0;
    const interaction: any = {
        clickedWidget: source, clickedWidgetParent: null, clickedWidgetX: 50, clickedWidgetY: 10, dragClickCycle: 0,
        dragClickX: 50, dragClickY: 10, isDraggingWidget: false, draggedOnWidget: null, lastDragHitX: -1, lastDragHitY: -1,
        isWidgetDraggable: () => true, resolveClickedWidgetParent: () => null, getUiRenderScale: () => [1, 1], clearDragWidgetVisualState() {},
        clearWidgetInteractionState() { this.clickedWidget = null; },
    };
    const deps: any = {
        getTransmitCycles: () => cycles,
        getCs2Vm: () => ({ invokeEventHandler(_widget: any, type: string, event: any) {
            if (type === "onDrag") list.scrollY += scroll;
            else if (type === "onDragComplete") drops.push(event.dragTarget?.childIndex ?? null);
        } }),
        handlePluginWidgetDrag: () => true,
    };
    source.eventHandlers = { onDrag: [] };
    const manager: any = { getWidgetByUid: () => null };
    const frame = (mx: number, my: number): any => ({ mx, my, allRoots: [list], visibleMap: new Map(), getStaticChildren: () => [] });
    return {
        interaction, drops,
        scrollBy: (pixels: number) => { scroll = pixels; },
        hold(mx: number, my: number) { cycles.cycleCntr++; processWidgetDragInput(deps, frame(mx, my), manager, interaction, true); },
        release: (mx: number, my: number) => processWidgetReleaseInput(deps, frame(mx, my), manager, interaction, () => { throw Error("not a click"); }, false),
    };
}

test("the target follows a list that scrolls under a cursor held still", () => {
    const f = dragging();
    f.hold(50, 90);
    assert.equal(f.interaction.draggedOnWidget.childIndex, 4);
    f.scrollBy(ROW);
    for (let i = 0; i < 8; i++) f.hold(50, 90);
    assert.equal(f.interaction.draggedOnWidget.childIndex, 11, "as of the cycle's start, before its own scroll");
    f.release(50, 90);
    assert.deepEqual(f.drops, [12], "the row on screen under the cursor");
});

test("a cursor that arrives as the button is let go drops where it is", () => {
    const f = dragging();
    f.hold(50, 30);
    f.release(50, 70);
    assert.deepEqual(f.drops, [3]);
});

test("let go over nothing, nothing takes the drop", () => {
    const f = dragging();
    f.hold(50, 30);
    f.release(300, 300);
    assert.deepEqual(f.drops, [null]);
});

test("a cursor lost with the game's focus keeps the last target", () => {
    const f = dragging();
    f.hold(50, 30);
    f.release(-1, -1);
    assert.deepEqual(f.drops, [1]);
});

test("a drag listener can still cancel the drop as the button is let go", () => {
    const f = dragging();
    const cancel = ({ released }: { released: boolean }) => { if (released) f.interaction.draggedOnWidget = null; };
    WidgetInteractionController.dragListeners.add(cancel);
    try {
        f.hold(50, 30);
        f.release(50, 70);
    } finally { WidgetInteractionController.dragListeners.delete(cancel); }
    assert.deepEqual(f.drops, [null]);
});
