import { strict as assert } from "node:assert";

import { VARBIT_CAMERA_ZOOM_MOUSE_DISABLED } from "../common/vars";
import { InputManager } from "../game/InputManager";
import {
    VARBIT_ANTIDRAG_DELAY,
    VARBIT_ANTIDRAG_DISABLEKEY,
    VARBIT_ANTIDRAG_ENABLED,
    VARBIT_ANTIDRAG_KEY,
    antiDragHoldCycles,
} from "../game/antiDrag";
import { processWidgetDragInput } from "../game/widgets/input/widgetDragInput";
import { processWidgetScrollWheelInput } from "../game/widgets/input/widgetScrollWheelInput";
import { clientDisplayState, resetClientDisplayState } from "../rs/cs2/ClientDisplayState";
import { registerClientOps } from "../rs/cs2/handlers/ClientOps";
import { SCROLL_WHEEL_ZOOM_SCRIPT } from "../rs/cs2/zoomCallbacks";

// Anti Drag: the hold is the saved 20 ms steps. The disable key beats the enable key.
assert.equal(antiDragHoldCycles(0, 15, 0, 0, () => false), 0, "off: no extra hold");
assert.equal(antiDragHoldCycles(1, 15, 0, 0, () => false), 15, "on: the saved steps");
assert.equal(antiDragHoldCycles(1, 0, 0, 0, () => false), 0, "on with no delay: no extra hold");
assert.equal(antiDragHoldCycles(1, 999, 0, 0, () => false), 250, "capped at 5000 ms");
assert.equal(antiDragHoldCycles(0, 15, 81, 0, (code) => code === 81), 15, "enable key turns it on");
assert.equal(antiDragHoldCycles(1, 15, 0, 82, (code) => code === 82), 0, "disable key turns it off");
assert.equal(antiDragHoldCycles(0, 15, 81, 82, (code) => code === 81 || code === 82), 0, "disable key wins");

// setantidrag / getantidrag store the script's hold.
{
    resetClientDisplayState();
    const handlers = new Map<number, (ctx: any) => void>();
    registerClientOps(handlers as any);
    const set = handlers.get(3183)!;
    const get = handlers.get(3184)!;
    const ctx: any = { intStack: [12, 0], intStackSize: 1, pushInt(v: number) { this.intStack[this.intStackSize++] = v; } };
    set(ctx);
    assert.equal(clientDisplayState.antiDrag, 12);
    ctx.intStackSize = 0;
    get(ctx);
    assert.equal(ctx.intStack[0], 12, "getantidrag reads the stored hold");
    resetClientDisplayState();
}

function dragStarted(opts: { enabled: number; delay: number; held?: number[]; cycles: number; pluginDelay?: number; stored?: number }): boolean {
    resetClientDisplayState();
    if (opts.stored !== undefined) clientDisplayState.antiDrag = opts.stored;
    const transmit = { cycleCntr: 100 };
    const item: any = { uid: 1, itemId: 4151, dragZoneSize: 0, dragThreshold: 5, width: 36, height: 32, _absX: 0, _absY: 0 };
    const interaction: any = {
        clickedWidget: item, clickedWidgetParent: null, clickedWidgetX: 0, clickedWidgetY: 0,
        widgetDragDuration: 0, dragClickCycle: 100, isDraggingWidget: false,
        dragClickX: 0, dragClickY: 0, isWidgetDraggable: () => true,
        resolveClickedWidgetParent: () => null, getUiRenderScale: () => [1, 1],
    };
    const values: Record<number, number> = {
        [VARBIT_ANTIDRAG_ENABLED]: opts.enabled,
        [VARBIT_ANTIDRAG_DELAY]: opts.delay,
        [VARBIT_ANTIDRAG_KEY]: 81,
        [VARBIT_ANTIDRAG_DISABLEKEY]: 82,
    };
    const deps: any = {
        getTransmitCycles: () => transmit,
        getItemDragDelay: () => opts.pluginDelay ?? 0,
        getCs2Vm: () => ({ invokeEventHandler: () => false }),
        getVarManager: () => ({ getVarbit: (id: number) => values[id] ?? 0 }),
        getInputManager: () => ({ keyDownCodes: opts.held ?? [] }),
    };
    const frame: any = { mx: 40, my: 0, input: { keyDownCodes: opts.held ?? [] }, allRoots: [], visibleMap: new Map(), getStaticChildren: () => [], getInterfaceParentRoots: () => [] };
    transmit.cycleCntr = 100 + opts.cycles - 1;
    processWidgetDragInput(deps, frame, { getWidgetByUid: () => null } as any, interaction, true);
    resetClientDisplayState();
    return interaction.isDraggingWidget === true;
}

assert.equal(dragStarted({ enabled: 0, delay: 15, cycles: 6 }), true, "off: the item's own dead time still starts the drag");
assert.equal(dragStarted({ enabled: 1, delay: 15, cycles: 6 }), false, "on: the saved delay holds the item");
assert.equal(dragStarted({ enabled: 1, delay: 15, cycles: 16 }), true, "on: the drag starts once the delay has passed");
assert.equal(dragStarted({ enabled: 1, delay: 15, held: [82], cycles: 6 }), true, "disable key: the long hold is not applied");
assert.equal(dragStarted({ enabled: 0, delay: 15, held: [81], cycles: 6 }), false, "enable key: the hold applies while Shift is held");
assert.equal(dragStarted({ enabled: 0, delay: 0, stored: 15, cycles: 6 }), true, "a stale setantidrag does not keep the hold after the setting is off");

assert.equal(dragStarted({ enabled: 0, delay: 0, pluginDelay: 15, cycles: 10 }), false);
assert.equal(dragStarted({ enabled: 0, delay: 0, pluginDelay: 15, cycles: 16 }), true);
assert.equal(dragStarted({ enabled: 1, delay: 20, pluginDelay: 15, cycles: 16 }), false);

// Scroll wheel zoom off uses the wheel up and does not zoom or forward it to HD.
function wheel(disabled: number): { invoked: number; forwarded: number; left: number } {
    const input = new InputManager();
    input.wheelDeltaY = 120;
    let invoked = 0;
    const deps: any = {
        getVarManager: () => ({ getVarbit: (id: number) => (id === VARBIT_CAMERA_ZOOM_MOUSE_DISABLED ? disabled : 0) }),
        getCs2Vm: () => ({
            invokeEventHandler() { invoked++; },
            context: { getViewportFovValues() { return { low: 0, high: 0 }; } },
            scriptCallbackListeners: new Set(),
        }),
    };
    const widget = { uid: 1, eventHandlers: { onScroll: { scriptId: SCROLL_WHEEL_ZOOM_SCRIPT } }, _absX: 0, x: 0 };
    const frame: any = { input, mx: 10, my: 10, hits: [widget] };
    processWidgetScrollWheelInput(deps, frame, { isEffectivelyHidden: () => false } as any, {} as any);
    return { invoked, forwarded: input.viewportWheelDeltaY, left: input.wheelDeltaY };
}

{
    const on = wheel(0);
    assert.equal(on.invoked, 1, "zoom on: the viewport script runs");
    assert.equal(on.forwarded, 120, "zoom on: HD still receives the delta");
    assert.equal(on.left, 0, "the wheel is still consumed");
}
{
    const off = wheel(1);
    assert.equal(off.invoked, 0, "zoom off: the viewport script does not run");
    assert.equal(off.forwarded, 0, "zoom off: HD is not given the delta");
    assert.equal(off.left, 0, "zoom off: the wheel is used up");
}

console.log("client settings hooks: ok");
