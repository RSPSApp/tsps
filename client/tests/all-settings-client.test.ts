import { strict as assert } from "node:assert";

import { InputManager } from "../game/InputManager";
import {
    afkLogoutMinutes,
    cameraZoomDisplayMode,
    cameraZoomRangeUnset,
    foregroundFpsCap,
    fullscreenChange,
    minimenuLongPressMs,
    viewDistanceTiles,
} from "../game/settings/allSettingsClient";

assert.equal(minimenuLongPressMs(0), 450, "an empty long-press stays at 450 ms");
assert.equal(minimenuLongPressMs(200), 200, "a saved hold is used");
assert.equal(minimenuLongPressMs(5000), 1023, "the hold stays inside the 10-bit setting");

assert.equal(foregroundFpsCap(0), null, "an unset framerate does not cap the desktop");
assert.equal(foregroundFpsCap(60), 60);
assert.equal(foregroundFpsCap(20), 20, "the mobile row's 20 fps is a real cap");
assert.equal(foregroundFpsCap(999), 0, "999 is Unlimited");
assert.equal(foregroundFpsCap(12), null, "a value the row cannot store is ignored");

assert.equal(viewDistanceTiles(0), null, "an unset view distance leaves the preset");
assert.equal(viewDistanceTiles(40), 40);
assert.equal(viewDistanceTiles(10), 25, "the slider's low end is 25");
assert.equal(viewDistanceTiles(200), 90, "the slider's high end is 90");

assert.equal(fullscreenChange(1, false), "enter");
assert.equal(fullscreenChange(1, true), "stay");
assert.equal(fullscreenChange(0, true), "exit");
assert.equal(fullscreenChange(0, false), "stay");
assert.equal(fullscreenChange(2, false), "stay", "only 1 enters fullscreen");

assert.equal(afkLogoutMinutes(0), 5);
assert.equal(afkLogoutMinutes(15), 15);
assert.equal(afkLogoutMinutes(7), 5, "a value off the row stays at 5 minutes");

assert.equal(cameraZoomDisplayMode(161, 0), 2, "resizable mode lets the zoom slider run");
assert.equal(cameraZoomDisplayMode(548, 0), undefined, "fixed mode leaves the slider off");
assert.equal(cameraZoomDisplayMode(161, 2), undefined, "a mode already set is left alone");
assert.equal(cameraZoomRangeUnset(-1), true);
assert.equal(cameraZoomRangeUnset(0), true, "a zero range is not the slider's 128 to 896");
assert.equal(cameraZoomRangeUnset(128), false);

{
    const input = new InputManager();
    input.setMinimenuLongPressMs(0);
    assert.equal((input as any).touchAdapter.recognizer.getConfig().holdMs, 450);
    input.setMinimenuLongPressMs(320);
    assert.equal((input as any).touchAdapter.recognizer.getConfig().holdMs, 320);

    const remaining = input.getIdleLogoutRemainingMs();
    assert.ok(remaining > 299_000 && remaining <= 300_000, "a new client counts 5 minutes");
    input.setIdleLogoutMinutes(30);
    const halfHour = input.getIdleLogoutRemainingMs();
    assert.ok(halfHour > 29 * 60_000, "the row can stretch the window to 30 minutes");
    input.setIdleLogoutMinutes(5);

    const now = (input as any).nowMs();
    (input as any).lastInputTimeMs = now - 300_000;
    (input as any).idleLogoutAtMs = (input as any).lastInputTimeMs - 1;
    assert.equal(input.getIdleLogoutRemainingMs(), 0, "five minutes of the default window is zero");
    let loggedOut = 0;
    input.onIdleLogout = () => loggedOut++;
    input.onFrameEnd();
    input.onFrameEnd();
    assert.equal(loggedOut, 1, "hitting zero asks to log out once");

    (input as any).noteIdleLogoutRefused();
    input.onFrameEnd();
    assert.equal(loggedOut, 1, "a refusal waits out the combat hold");
    (input as any).idleLogoutRetryAtMs = 0;
    input.onFrameEnd();
    assert.equal(loggedOut, 2, "still idle, the next window asks again");

    const restarted = (input as any).nowMs() - 300_000;
    (input as any).lastInputTimeMs = restarted;
    (input as any).idleLogoutAtMs = restarted - 1;
    input.onFrameEnd();
    assert.equal(loggedOut, 3, "a later idle window asks again");
}

console.log("all settings client: ok");
