import { strict as assert } from "node:assert";

import { ClickMode } from "../game/InputManager";
import { processWidgetDragInput } from "../game/widgets/input/widgetDragInput";
import { processWidgetHoldInput } from "../game/widgets/input/widgetHoldInput";
import { processWidgetIf1ScrollbarInput } from "../game/widgets/input/widgetIf1ScrollbarInput";
import * as inputTypes from "../game/widgets/input/widgetInputTypes";

/**
 * What the native client does once per 20 ms client cycle for a held widget (its hold and drag
 * scripts, the old scrollbar arrows) is done once per cycle here too, however many frames are
 * drawn. Per frame, a held arrow scrolled 240 pixels a second at 60 Hz and 576 at 144 Hz; natively
 * it is 200.
 */

// --- onHold and onClickRepeat.
{
    const calls: string[] = [];
    const widget: any = { uid: 1, _absX: 0, _absY: 0, width: 20, height: 20, eventHandlers: { onHold: 1, onClickRepeat: 1 } };
    const interaction: any = { clickedWidget: widget, isDraggingWidget: false };
    const deps: any = { getCs2Vm: () => ({ invokeEventHandler: (_w: unknown, name: string) => void calls.push(name) }) };
    const run = (cyclesDue: number | undefined) => {
        calls.length = 0;
        processWidgetHoldInput(deps, { mx: 5, my: 5, cyclesDue } as any, interaction, true, false);
        return calls.join(",");
    };
    assert.equal(run(0), "", "a frame inside the same cycle runs nothing");
    assert.equal(run(1), "onClickRepeat,onHold");
    assert.equal(run(2), "onClickRepeat,onHold,onClickRepeat,onHold");
    assert.equal(run(undefined), "onClickRepeat,onHold", "callers without the count get one cycle");
}

// --- The old (IF1) scrollbar arrows: 4 pixels per cycle.
{
    const list: any = { uid: 7, type: 0, isIf3: false, x: 0, y: 0, width: 100, height: 100, scrollHeight: 1000, scrollY: 500 };
    const widgetManager: any = { isEffectivelyHidden: () => false, invalidateScroll() {} };
    const state: any = { if1ScrollbarDragging: false, if1AlternativeScrollbarWidth: 0 };
    const interaction: any = { isDraggingWidget: false };
    const input: any = { clickMode2: ClickMode.LEFT, wheelDeltaY: 0, clearWheel() {} };
    const press = (my: number, cyclesDue: number) => {
        list.scrollY = 500;
        processWidgetIf1ScrollbarInput({} as any, state, { input, mx: 105, my, allRoots: [list], getStaticChildren: () => [], cyclesDue } as any, widgetManager, interaction);
        return list.scrollY;
    };
    assert.equal(press(5, 0), 500, "the up arrow, no cycle passed");
    assert.equal(press(5, 1), 496);
    assert.equal(press(5, 3), 488);
    assert.equal(press(95, 1), 504, "the down arrow");
}

// --- onDrag: once per cycle while dragging.
{
    const transmit = { cycleCntr: 100 };
    let drags = 0;
    const item: any = { uid: 9, dragZoneSize: 0, dragThreshold: 0, width: 36, height: 32, _absX: 0, _absY: 0, eventHandlers: { onDrag: 1 } };
    const interaction: any = {
        clickedWidget: item, clickedWidgetParent: null, clickedWidgetX: 0, clickedWidgetY: 0, widgetDragDuration: 0,
        dragClickCycle: 100, isDraggingWidget: false, dragClickX: 10, dragClickY: 10,
        isWidgetDraggable: () => true, resolveClickedWidgetParent: () => null, getUiRenderScale: () => [1, 1],
    };
    const deps: any = { getTransmitCycles: () => transmit, getCs2Vm: () => ({ invokeEventHandler: () => void drags++ }) };
    const frame: any = { mx: 30, my: 10, allRoots: [], visibleMap: new Map(), getStaticChildren: () => [], getInterfaceParentRoots: () => [] };
    const tick = () => processWidgetDragInput(deps, frame, { getWidgetByUid: () => null } as any, interaction, true);
    transmit.cycleCntr++;
    tick();
    assert.equal(interaction.isDraggingWidget, true);
    const first = drags;
    tick();
    tick();
    assert.equal(drags, first, "more frames inside the same cycle");
    transmit.cycleCntr++;
    tick();
    assert.equal(drags, first + 1, "the next cycle");
    transmit.cycleCntr += 3;
    tick();
    assert.equal(drags, first + 4, "a slow frame makes up the cycles it spans");

    // Dropped and picked up again much later: the new drag starts with one cycle.
    interaction.isDraggingWidget = false;
    transmit.cycleCntr += 500;
    interaction.dragClickCycle = transmit.cycleCntr - 1;
    const before = drags;
    tick();
    assert.equal(interaction.isDraggingWidget, true);
    assert.equal(drags, before + 1, "the cycles between two drags are not made up");
}

// --- Cycles a frame owes.
assert.equal(inputTypes.cyclesSince(-1, 500), 1, "the first frame");
assert.equal(inputTypes.cyclesSince(500, 500), 0, "a second frame inside the same cycle");
assert.equal(inputTypes.cyclesSince(500, 501), 1);
assert.equal(inputTypes.cyclesSince(500, 503), 3, "a slow frame makes up the cycles it spans");
assert.equal(inputTypes.cyclesSince(500, 900), inputTypes.MAX_CYCLES_DUE, "a stall is not replayed in full");

console.log("widget-held-cycles: ok");
