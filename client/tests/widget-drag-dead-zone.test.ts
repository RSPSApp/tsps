import { strict as assert } from "node:assert";

import { clampDragTarget, processWidgetDragInput } from "../game/widgets/input/widgetDragInput";

/**
 * The drag dead zone is measured on where the widget would be drawn, held inside its drag parent
 * (natively deltaX = clamped drag position - the widget's position). Moving the cursor where the
 * widget cannot follow starts no drag; raw cursor movement did.
 */
assert.deepEqual(clampDragTarget(-5, 40, { width: 16, height: 20 }, { width: 16, height: 100 }, 0, 0, 1, 1), { x: 0, y: 40 });
assert.deepEqual(clampDragTarget(10, 500, { width: 16, height: 20 }, { width: 16, height: 100 }, 0, 0, 2, 2), { x: 0, y: 160 });

function harness(handleY: number) {
    const transmit = { cycleCntr: 100 };
    // A scrollbar handle: as wide as its track, free to move up and down only.
    const track = { uid: 2, width: 16, height: 100, _absX: 200, _absY: 50 };
    const handle = { uid: 1, dragZoneSize: 5, dragThreshold: 0, width: 16, height: 20, _absX: 200, _absY: 50 + handleY };
    const interaction: any = {
        clickedWidget: handle, clickedWidgetParent: null,
        // Pressed 8 right and 10 down from the handle's corner.
        clickedWidgetX: 8, clickedWidgetY: 10, dragClickX: 208, dragClickY: 60 + handleY,
        widgetDragDuration: 0, dragClickCycle: 99, isDraggingWidget: false,
        isWidgetDraggable: () => true, resolveClickedWidgetParent: () => track, getUiRenderScale: () => [1, 1],
    };
    const deps: any = { getTransmitCycles: () => transmit, getCs2Vm: () => ({ invokeEventHandler: () => false }) };
    const move = (mx: number, my: number) => {
        processWidgetDragInput(deps, { mx, my, allRoots: [], visibleMap: new Map(), getStaticChildren: () => [], getInterfaceParentRoots: () => [] } as any,
            { getWidgetByUid: () => null } as any, interaction, true);
        return interaction.isDraggingWidget as boolean;
    };
    return { move, handleY };
}

// Sideways: the handle cannot leave its track, so no distance is covered.
assert.equal(harness(40).move(208 + 60, 100), false, "60 pixels sideways starts no drag");
// Along the track it drags as before.
assert.equal(harness(40).move(208, 100 + 6), true, "6 pixels along the track");
assert.equal(harness(40).move(208, 100 + 5), false, "5 pixels is inside the dead zone");
// At the top of the track, pulling further up covers no distance either.
assert.equal(harness(0).move(208, 60 - 40), false, "against the end of the track");
assert.equal(harness(0).move(208, 60 + 6), true, "back down the track");

console.log("widget-drag-dead-zone: ok");
