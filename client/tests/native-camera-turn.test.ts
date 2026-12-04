import assert from "node:assert/strict";

import {
    DEFAULT_CAMERA_TURN_SETTINGS as PLAIN, NativeCameraTurn, NO_CAMERA_KEYS, turnCameraFromInput, type CameraTurnFrame,
} from "../game/input/NativeCameraTurn";

// The native client turns the camera through one pair of velocities, updated every 20 ms cycle.
const key = (name: "left" | "right" | "up" | "down") => ({ ...NO_CAMERA_KEYS, [name]: true });

function velocities(turn: NativeCameraTurn, cycles: number, keys = NO_CAMERA_KEYS, axis: "yawVelocity" | "pitchVelocity" = "yawVelocity"): number[] {
    const out: number[] = [];
    for (let i = 0; i < cycles; i++) {
        turn.tick(keys, false, PLAIN);
        out.push(turn[axis]);
    }
    return out;
}

// A held key moves the velocity halfway to 24 (yaw) or 12 (pitch) each cycle. Integer division
// settles it at 23 and 11; released, it halves to a stop.
{
    const turn = new NativeCameraTurn();
    assert.deepEqual(velocities(turn, 7, key("right")), [12, 18, 21, 22, 23, 23, 23]);
    assert.deepEqual(velocities(turn, 6), [11, 5, 2, 1, 0, 0], "glides to a stop");
    assert.deepEqual(velocities(turn, 7, key("left")), [-12, -18, -21, -22, -23, -23, -23]);
    assert.deepEqual(velocities(turn, 6), [-11, -5, -2, -1, 0, 0], "a negative velocity stops too");
    assert.deepEqual(velocities(turn, 6, key("up"), "pitchVelocity"), [6, 9, 10, 11, 11, 11]);
    assert.deepEqual(velocities(turn, 5, NO_CAMERA_KEYS, "pitchVelocity"), [5, 2, 1, 0, 0]);
    assert.deepEqual(velocities(turn, 6, key("down"), "pitchVelocity"), [-6, -9, -10, -11, -11, -11]);
}

// The camera turns by half the velocity per cycle, whatever the frame rate: 11.5 units of yaw
// per cycle at full speed (575 a second), 5.5 of pitch.
{
    const turn = new NativeCameraTurn();
    velocities(turn, 8, { ...key("right"), up: true });
    assert.deepEqual(turn.integrate(20), { yaw: 11.5, pitch: 5.5 });
    const perFrame = turn.integrate(1000 / 144);
    assert.ok(Math.abs(perFrame.yaw * 144 - 575) < 1e-9 && Math.abs(perFrame.pitch * 144 - 275) < 1e-9);
}

// The camera speed scales the key targets.
{
    const turn = new NativeCameraTurn();
    for (let i = 0; i < 12; i++) turn.tick(key("right"), false, { ...PLAIN, speed: 2 });
    assert.equal(turn.yawVelocity, 47);
}

// A drag sets the velocity to twice the cursor's distance from an anchor that follows halfway.
// Moving 40 pixels right once turns about 2 units per pixel in all, most of it at once; moving the
// cursor right lowers the yaw, down raises the pitch.
{
    const turn = new NativeCameraTurn();
    turn.tick(NO_CAMERA_KEYS, false, PLAIN);
    turn.moveCursor(40, 10);
    const yaw: number[] = [];
    let yawTurned = 0;
    let pitchTurned = 0;
    for (let i = 0; i < 8; i++) {
        turn.tick(NO_CAMERA_KEYS, true, PLAIN);
        yaw.push(turn.yawVelocity);
        yawTurned += turn.integrate(20).yaw;
        pitchTurned += turn.integrate(20).pitch;
    }
    assert.deepEqual(yaw, [-80, -40, -20, -10, -6, -4, -2, 0]);
    assert.equal(yawTurned, -81);
    assert.equal(pitchTurned, 21);

    // Held still, then released: nothing left to glide.
    turn.tick(NO_CAMERA_KEYS, false, PLAIN);
    assert.equal(turn.yawVelocity, 0);
}

// A steady drag of 5 pixels a cycle settles at 10 units a cycle: 2 units per pixel.
{
    const turn = new NativeCameraTurn();
    turn.tick(NO_CAMERA_KEYS, false, PLAIN);
    for (let i = 0; i < 20; i++) {
        turn.moveCursor(-5, 0);
        turn.tick(NO_CAMERA_KEYS, true, PLAIN);
    }
    assert.ok(Math.abs(turn.integrate(20).yaw - 10) <= 1, `${turn.integrate(20).yaw}`);

    // Letting go mid-drag halves the velocity like a released key.
    const before = turn.yawVelocity;
    turn.tick(NO_CAMERA_KEYS, false, PLAIN);
    assert.equal(turn.yawVelocity, Math.trunc(before / 2));
}

// Inversion applies to a drag only, and the keys are ignored while dragging.
{
    const turn = new NativeCameraTurn();
    turn.tick(NO_CAMERA_KEYS, false, PLAIN);
    turn.moveCursor(10, 10);
    turn.tick(key("right"), true, { speed: 1, invertYaw: true, invertPitch: true });
    assert.deepEqual([turn.yawVelocity, turn.pitchVelocity], [20, -20]);
    const keys = new NativeCameraTurn();
    keys.tick(key("right"), false, { speed: 1, invertYaw: true, invertPitch: true });
    assert.equal(keys.yawVelocity, 12, "keys keep their direction");
}

// Cycles that passed between frames are caught up; after a long pause the turn starts from rest.
{
    const turn = new NativeCameraTurn();
    turn.advance(100, key("right"), false, PLAIN);
    assert.equal(turn.yawVelocity, 12);
    turn.advance(103, key("right"), false, PLAIN);
    assert.equal(turn.yawVelocity, 22, "three cycles in one frame");
    turn.advance(103, key("right"), false, PLAIN);
    assert.equal(turn.yawVelocity, 22, "no cycle passed");
    turn.advance(5000, key("right"), false, PLAIN);
    assert.equal(turn.yawVelocity, 12, "a hidden tab: from rest");
    assert.equal(turn.integrate(60_000).yaw, 6 * 32, "one frame never replays more than the catch-up window");
    turn.reset();
    assert.deepEqual([turn.yawVelocity, turn.pitchVelocity], [0, 0]);
}

// A frame of input, as the renderer feeds it. Its yaw runs the other way from the native one and
// its pitch covers the native 128-383 as 0-512.
{
    const buckets = () => ({ deltaTime: 20, keyYaw: 0, keyPitch: 0, dragYaw: 0, dragPitch: 0 });
    const frame = (fields: Partial<CameraTurnFrame>): CameraTurnFrame => ({
        cycle: 0, keys: NO_CAMERA_KEYS, settings: PLAIN, touch: false, dragging: false, dragDeltaX: 0, dragDeltaY: 0, ...fields,
    });

    // Keys: the right arrow lowers the yaw, the up arrow raises the pitch, into the key buckets.
    let turn = new NativeCameraTurn();
    let r = buckets();
    turnCameraFromInput(turn, r, frame({ cycle: 1, keys: { ...NO_CAMERA_KEYS, right: true, up: true } }));
    assert.deepEqual([r.keyYaw, r.keyPitch, r.dragYaw, r.dragPitch], [-6, (3 * 512) / 255, 0, 0]);
    // No cycle passed by the next frame: the same velocity, scaled by the frame time.
    r = { ...buckets(), deltaTime: 10 };
    turnCameraFromInput(turn, r, frame({ cycle: 1, keys: { ...NO_CAMERA_KEYS, right: true } }));
    assert.equal(r.keyYaw, -3);

    // Mouse drag: deltas are last position minus this one in canvas pixels, divided by each
    // axis's own scale. The cursor moving right by 20 game pixels gives a positive drag yaw.
    turn = new NativeCameraTurn();
    turnCameraFromInput(turn, buckets(), frame({ cycle: 1 }));
    r = buckets();
    turnCameraFromInput(turn, r, frame({ cycle: 2, dragging: true, dragDeltaX: -40, dragDeltaY: -30, renderScaleX: 2, renderScaleY: 3 }));
    assert.deepEqual([turn.yawVelocity, turn.pitchVelocity], [-40, 20]);
    assert.deepEqual([r.dragYaw, r.dragPitch, r.keyYaw, r.keyPitch], [20, (10 * 512) / 255, 0, 0]);
    // The keys are ignored while dragging.
    r = buckets();
    turnCameraFromInput(turn, r, frame({ cycle: 3, dragging: true, keys: { ...NO_CAMERA_KEYS, left: true } }));
    assert.equal(turn.yawVelocity, -20);
    // Released: the glide carries on in the key bucket.
    r = buckets();
    turnCameraFromInput(turn, r, frame({ cycle: 4 }));
    assert.deepEqual([turn.yawVelocity, r.keyYaw, r.dragYaw], [-10, 5, 0]);

    // Speed and inversion reach the drag; the keys are never inverted.
    turn = new NativeCameraTurn();
    const fast = { speed: 2, invertYaw: true, invertPitch: true };
    turnCameraFromInput(turn, buckets(), frame({ cycle: 1, settings: fast }));
    r = buckets();
    turnCameraFromInput(turn, r, frame({ cycle: 2, settings: fast, dragging: true, dragDeltaX: -10, dragDeltaY: -10 }));
    assert.deepEqual([r.dragYaw, r.dragPitch], [-20, (-20 * 512) / 255]);

    // A finger turns the camera directly, 0.9 per canvas pixel, with the speed and inversion,
    // and none of the native ramp.
    turn = new NativeCameraTurn();
    r = buckets();
    turnCameraFromInput(turn, r, frame({ cycle: 1, touch: true, dragging: true, dragDeltaX: -10, dragDeltaY: 20, renderScaleX: 2 }));
    assert.deepEqual([r.dragYaw, r.dragPitch, r.keyYaw, r.keyPitch], [9, -18, 0, 0]);
    assert.deepEqual([turn.yawVelocity, turn.pitchVelocity], [0, 0]);
    r = buckets();
    turnCameraFromInput(turn, r, frame({ cycle: 2, touch: true, dragging: true, dragDeltaX: -10, dragDeltaY: 20, settings: fast }));
    assert.deepEqual([r.dragYaw, r.dragPitch], [-18, 36]);
}

console.log("native-camera-turn: ok");
