import assert from "node:assert/strict";

import { setClientCycleProvider } from "../network/serverConnection/timing";
import { CAMERA_ONLY_PASS_INTERVAL_MS, isInteractionPassUnchanged } from "../render/render/interact/check";

// A camera following a running player changes every display frame; the world menu under a still
// pointer is rebuilt at most once per client cycle for that, not at 144 Hz.
let cycle = 100;
setClientCycleProvider(() => cycle);
const camera = { viewMatrix: new Float32Array(16), projectionMatrix: new Float32Array(16) };
const host = { osrsClient: { camera, menuOpen: false } } as any;
const pass = (now: number, mouseX = 50, clicked = false) => !isInteractionPassUnchanged(host, mouseX, 60, clicked, now);

assert.equal(pass(0), true, "the first frame runs");
assert.equal(pass(5), false, "nothing changed");
let runs = 0;
for (let frame = 1; frame <= 144; frame++) {
    camera.viewMatrix[12] = frame; // the camera moves on every 144 Hz frame
    if (pass(5 + frame * (1000 / 144))) runs++;
}
assert.ok(runs <= 1000 / CAMERA_ONLY_PASS_INTERVAL_MS + 1, `camera-only passes are throttled (${runs} in 1 s at 144 Hz)`);
assert.ok(runs >= 1000 / CAMERA_ONLY_PASS_INTERVAL_MS - 2, `but still run every interval (${runs})`);

// The camera stops just after a pass: the final position is still picked up.
camera.viewMatrix[12] = 999;
const t = 2000;
assert.equal(pass(t), true);
camera.viewMatrix[12] = 1000;
assert.equal(pass(t + 1), false, "within the interval");
assert.equal(pass(t + 1 + CAMERA_ONLY_PASS_INTERVAL_MS), true, "the unseen camera change runs once the interval ends");
assert.equal(pass(t + 2 + CAMERA_ONLY_PASS_INTERVAL_MS), false);

// Pointer, click and cycle changes are never delayed.
camera.viewMatrix[12] = 1001;
assert.equal(pass(t + 30, 51), true, "pointer moved");
camera.viewMatrix[12] = 1002;
assert.equal(pass(t + 31, 51, true), true, "clicked");
camera.viewMatrix[12] = 1003;
cycle++;
assert.equal(pass(t + 32, 51), true, "new client cycle");
setClientCycleProvider(undefined);
console.log("interaction pass camera throttle: ok");
