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

/** A fade in over `steps` timer runs, mounted as the server mounts it, with its close recorded. */
function mountedFade(steps: number) {
    const HOST = (161 << 16) | 1;
    const hold = new SceneFrameHold();
    let group = 174, left = steps, closed = 0;
    const node = { uid: (174 << 16) | 2, onTimer: [7058] };
    // The overlay's HUD layout timer, which runs for as long as it is open.
    const layout = { uid: (174 << 16) | 3, onTimer: [4730] };
    const processor = new WidgetTransmitProcessor({
        getWidgetManager: () => ({
            rootInterface: 161,
            getActiveTimerWidgets: () => (group !== 174 ? [] : left > 0 ? [node, layout] : [layout]),
            getInterfaceParentContainerUid: (id: number) => (id === group ? HOST : undefined),
            getSubInterface: (uid: number) => (uid === HOST && group >= 0 ? { group, type: 1 } : undefined),
        }) as any,
        getTransmitCycles: () => ({}) as any,
        getCs2Vm: () => undefined,
        queueScriptEvent: (event) => { if (event.args[0] === 7058) left--; },
        executeScriptListener() {},
        isSceneHeld: () => hold.isHolding,
    });
    const close = () => { closed++; group = -1; };
    return {
        hold, processor,
        tick: () => processor.processWidgetTimers(),
        serverClose: () => { if (!processor.holdServerClose(HOST, close)) close(); },
        serverOpen: (id: number) => { processor.onServerOpen(HOST, id); group = id; left = steps; },
        logout: () => { group = -1; },
        get closed() { return closed; },
        get left() { return left; },
    };
}

test("the server's close of a fade waits for the new scene and for the fade to finish", () => {
    const fade = mountedFade(3);
    fade.hold.update(true, false, 0);
    fade.tick();
    fade.serverClose();
    for (let i = 0; i < 5; i++) fade.tick();
    assert.equal(fade.closed, 0, "still black: closing it would show the old place");
    fade.hold.update(true, true, 3000);
    fade.tick();
    assert.equal(fade.left, 2, "the new place is up and the fade lifts on it");
    assert.equal(fade.closed, 0);
    for (let i = 0; i < 3; i++) fade.tick();
    assert.equal(fade.left, 0);
    assert.equal(fade.closed, 1);
    fade.tick();
    assert.equal(fade.closed, 1, "closed once");
});

test("a close that comes after the map is ready still lets a delayed fade finish", () => {
    const fade = mountedFade(2);
    fade.hold.update(true, false, 0);
    fade.tick();
    fade.hold.update(true, true, 500);
    fade.serverClose();
    assert.equal(fade.closed, 0);
    for (let i = 0; i < 3; i++) fade.tick();
    assert.equal(fade.closed, 1);
});

test("a finished fade out closes on the new scene, with no fade in after it", () => {
    const black = mountedFade(2);
    for (let i = 0; i < 3; i++) black.tick();
    black.hold.update(true, false, 0);
    black.tick();
    black.serverClose();
    black.tick();
    assert.equal(black.closed, 0, "the new place isn't up yet");
    black.hold.update(true, true, 500);
    black.tick();
    assert.equal(black.closed, 1, "the overlay's layout timer is not a fade to wait for");
});

test("a fade that was never held, and any other interface, closes at once", () => {
    const fade = mountedFade(50);
    fade.tick();
    fade.serverClose();
    assert.equal(fade.closed, 1);
    const other = mountedFade(1);
    other.serverOpen(300);
    other.hold.update(true, false, 0);
    other.serverClose();
    assert.equal(other.closed, 1);
});

test("a waiting close is dropped by a newer fade or a logout, and released by the hold limit", () => {
    const replaced = mountedFade(1);
    replaced.hold.update(true, false, 0);
    replaced.serverClose();
    replaced.serverOpen(174);
    replaced.hold.update(true, true, 100);
    for (let i = 0; i < 3; i++) replaced.tick();
    assert.equal(replaced.closed, 0, "the newer fade stays for its own close");

    const gone = mountedFade(1);
    gone.hold.update(true, false, 0);
    gone.serverClose();
    gone.logout();
    gone.hold.update(true, true, 100);
    gone.tick();
    assert.equal(gone.closed, 0);

    const stuck = mountedFade(1);
    stuck.hold.update(true, false, 0);
    stuck.tick();
    stuck.serverClose();
    stuck.hold.update(true, false, SceneFrameHold.MAX_HOLD_MS);
    for (let i = 0; i < 2; i++) stuck.tick();
    assert.equal(stuck.closed, 1);
});
