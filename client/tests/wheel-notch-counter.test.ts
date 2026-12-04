import { strict as assert } from "node:assert";

import * as inputModule from "../game/InputManager";
import { processWidgetScrollWheelInput } from "../game/widgets/input/widgetScrollWheelInput";

/**
 * Wheel events become whole notches per gesture. Every frame with any wheel movement used to
 * count as at least one notch, so a trackpad (a stream of small pixel deltas) scrolled a list
 * one or more rows per frame; a mouse wheel reports about 100 per notch and was fine.
 */
const im = inputModule as any;

// --- A scroll listener is not run for part of a notch, and the travel stays off the camera.
{
    let calls = 0;
    let cleared = 0;
    const list: any = { uid: (12 << 16) | 13, _absX: 0, _absY: 0, width: 100, height: 100, jsListeners: { onScrollWheel: () => calls++ } };
    const input: any = { wheelDeltaY: 6, wheelNotchesY: 0, pinchZoomDelta: 0, getCameraZoomDelta: () => 6, clearWheel: () => cleared++ };
    const deps: any = { getCs2Vm: () => ({ context: {}, scriptCallbackListeners: new Set() }) };
    const widgetManager: any = { isEffectivelyHidden: () => false, getContainerUidForGroup: () => undefined };
    processWidgetScrollWheelInput(deps, { input, mx: 50, my: 50, hits: [list] } as any, widgetManager, { isDraggingWidget: false } as any);
    assert.equal(calls, 0, "6 pixels of trackpad travel with no notch due scroll nothing");
    assert.equal(cleared, 1, "but the list keeps the wheel from the camera");

    input.wheelNotchesY = 2;
    let got = 0;
    list.jsListeners.onScrollWheel = (e: { mouseY: number }) => (got = e.mouseY);
    processWidgetScrollWheelInput(deps, { input, mx: 50, my: 50, hits: [list] } as any, widgetManager, { isDraggingWidget: false } as any);
    assert.equal(got, 2);
}

const counter = new im.WheelNotchCounter();
const feed = (events: [number, number][]) => events.reduce((sum, [delta, at]) => sum + counter.add(delta, at), 0);

// --- A Windows mouse wheel: 100 a notch.
assert.equal(feed([[100, 0]]), 1);
assert.equal(feed([[100, 1000], [100, 1030], [100, 1060]]), 3, "a fast spin counts every notch");
assert.equal(feed([[-100.0002, 2000]]), -1);
assert.equal(feed([[300, 3000]]), 3, "three notches in one event");

// --- A macOS mouse wheel: a few pixels per notch, each click its own gesture.
assert.equal(feed([[4, 4000]]), 1);
assert.equal(feed([[4, 4400]]), 1);

// --- A trackpad swipe: 40 events of 6 pixels over 640 ms is 240 of travel, three notches, not 40.
{
    counter.reset();
    const swipe: [number, number][] = Array.from({ length: 40 }, (_, i) => [6, 10000 + i * 16]);
    assert.equal(feed(swipe), 3);
}

// --- Turning back starts a new gesture at once.
counter.reset();
assert.equal(feed([[6, 20000], [6, 20016], [-6, 20032]]), 0, "one down, then one up");
assert.equal(counter.add(-6, 20048), 0);

// --- A wheel with detents counts every click, however small its pixel delta or fast the spin.
{
    counter.reset();
    const events = (list: [object, number][]) => list.reduce((sum, [event, at]) => sum + (counter.addEvent?.(event, at) ?? NaN), 0);
    const spin = (event: object, count: number, everyMs: number, from: number): [object, number][] =>
        Array.from({ length: count }, (_, i) => [event, from + i * everyMs]);
    // A macOS mouse in Chrome: a few pixels and a legacy 120 per click.
    assert.equal(events(spin({ deltaY: 4, deltaMode: 0, wheelDeltaY: -120 }, 10, 50, 30000)), 10, "ten quick clicks of 4 pixels");
    assert.equal(events(spin({ deltaY: -48, deltaMode: 0, wheelDeltaY: 120 }, 5, 60, 31000)), -5);
    // Windows: 100 pixels and 120 legacy; a fast spin arrives merged.
    assert.equal(events(spin({ deltaY: 100, deltaMode: 0, wheelDeltaY: -120 }, 5, 30, 32000)), 5);
    assert.equal(events([[{ deltaY: 300, deltaMode: 0, wheelDeltaY: -360 }, 33000]]), 3);
    // A device that reports 120 pixels a click does not gain a notch over five clicks.
    assert.equal(events(spin({ deltaY: 120, deltaMode: 0, wheelDeltaY: -120 }, 5, 40, 34000)), 5);
    // Firefox reports lines: three a click.
    assert.equal(events(spin({ deltaY: 3, deltaMode: 1 }, 4, 40, 35000)), 4);
    assert.equal(events([[{ deltaY: -6, deltaMode: 1 }, 36000]]), -2);
    assert.equal(events([[{ deltaY: 1, deltaMode: 2 }, 37000]]), 1, "a page");
    // A trackpad stays a pixel stream: its legacy delta is three times the pixels, also at 40.
    assert.equal(im.discreteWheelNotches({ deltaY: 40, deltaMode: 0, wheelDeltaY: -120 }), undefined);
    assert.equal(im.discreteWheelNotches({ deltaY: 6, deltaMode: 0, wheelDeltaY: -18 }), undefined);
    assert.equal(im.discreteWheelNotches({ deltaY: 6, deltaMode: 0 }), undefined, "no legacy delta (Firefox pixels)");
    counter.reset();
    assert.equal(events(spin({ deltaY: 6, deltaMode: 0, wheelDeltaY: -18 }, 40, 16, 40000)), 3, "the swipe is still three notches");
}

// --- An input without a counter (a test double) still gets a notch per 100, at least one.
assert.equal(im.inputWheelNotches({ wheelDeltaY: 250 }), 3);
assert.equal(im.inputWheelNotches({ wheelDeltaY: 250, wheelNotchesY: 1 }), 1);

// --- The input manager counts its wheel events this way, and clears the count with the wheel.
{
    const input = new im.InputManager();
    const wheel = (deltaY: number) => (input as any).onWheel({ deltaY, deltaX: 0, preventDefault() {}, clientX: NaN, clientY: NaN });
    for (let i = 0; i < 40; i++) wheel(6);
    assert.equal(input.wheelDeltaY, 240);
    assert.equal(input.wheelNotchesY, 3, "a trackpad swipe within one frame");
    input.clearWheel();
    assert.equal(input.wheelNotchesY, 0);
    // A delta assigned directly (pinch helpers, tests) still reads as notches.
    input.wheelDeltaY = 120;
    assert.equal(input.wheelNotchesY, 1);
}

console.log("wheel-notch-counter: ok");
