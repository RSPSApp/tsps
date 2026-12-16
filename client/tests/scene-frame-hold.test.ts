import assert from "node:assert/strict";
import { test } from "node:test";

import { WidgetTransmitProcessor } from "../game/widgets/WidgetTransmitProcessor";
import { SceneFrameHold } from "../render/SceneFrameHold";

test("a teleport holds the last scene until the player's square can be drawn (issue #2017)", () => {
    const hold = new SceneFrameHold();
    assert.equal(hold.update(true, true, 0), false, "a ready square draws the live scene");
    assert.equal(hold.update(true, false, 100), true, "the destination is still building");
    assert.equal(hold.update(true, false, 1900), true);
    assert.equal(hold.isHolding, true);
    assert.equal(hold.update(true, true, 2000), false, "built: back to the live scene");
    assert.equal(hold.isHolding, false);
});

test("with no scene drawn yet (a login) there is nothing to hold", () => {
    const hold = new SceneFrameHold();
    assert.equal(hold.update(false, false, 0), false);
});

test("a square that never builds stops holding after the limit", () => {
    const hold = new SceneFrameHold();
    assert.equal(hold.update(true, false, 0), true);
    assert.equal(hold.update(true, false, SceneFrameHold.MAX_HOLD_MS - 1), true);
    assert.equal(hold.update(true, false, SceneFrameHold.MAX_HOLD_MS), false);
    assert.equal(hold.update(true, false, SceneFrameHold.MAX_HOLD_MS + 5000), false,
        "it doesn't start again until a square is ready");
    assert.equal(hold.update(true, true, SceneFrameHold.MAX_HOLD_MS + 6000), false);
    assert.equal(hold.update(true, false, SceneFrameHold.MAX_HOLD_MS + 7000), true, "the next teleport holds");
});

test("a screen fade waits while the last scene is held, so it never lifts on the old place", () => {
    const hold = new SceneFrameHold();
    const queued: number[] = [];
    const fade = { uid: (174 << 16) | 2, onTimer: [7058] }, orbs = { uid: (160 << 16) | 1, onTimer: [100] };
    const processor = new WidgetTransmitProcessor({
        getWidgetManager: () => ({ rootInterface: 161, getActiveTimerWidgets: () => [fade, orbs] }) as any,
        getTransmitCycles: () => ({}) as any,
        getCs2Vm: () => undefined,
        queueScriptEvent: (event) => queued.push(event.args[0] as number),
        executeScriptListener() {},
        isSceneHeld: () => hold.isHolding,
    });
    const tick = () => { queued.length = 0; processor.processWidgetTimers(); return [...queued]; };
    hold.update(true, true, 0);
    assert.deepEqual(tick(), [7058, 100]);
    hold.update(true, false, 20);
    assert.deepEqual(tick(), [100], "only the fade waits");
    hold.update(true, false, 20 + SceneFrameHold.MAX_HOLD_MS);
    assert.deepEqual(tick(), [7058, 100], "a map that never builds doesn't leave the screen black");
    hold.update(true, true, 20_000);
    assert.deepEqual(tick(), [7058, 100]);
});
