import assert from "node:assert/strict";
import { resolveHdEnvironment } from "../game/plugins/hd/HdEnvironment";
import { HdMist, hdMistLevel } from "../game/plugins/hd/HdMist";

// Rolling land at height -4 (Y down) with a 3-tile-deep valley 8 tiles wide around x = 100.
const ground = (x: number) => (Math.abs(x - 100) < 4 ? -1 : -4);
const groundAt = (x: number, _z: number) => ground(x);

const mist = new HdMist();
const onHill = mist.uniform(80, 50, groundAt, 0, 1);
assert.ok(onHill[0] < -3, "the level is the surrounding land, not the valley floor");
assert.ok(onHill[1] > 0, "mist is on once ground is loaded");
let level = onHill[0];
// Run down into the valley over a few seconds: the level must stay with the land, not drop to the floor.
for (let t = 1; t <= 5; t++) level = mist.uniform(100, 50, groundAt, t * 1000, 1)[0];
assert.ok(level < -2.5, "standing in the valley keeps the mist level above you");
assert.ok(ground(100) - level > 1.5, "so the valley floor stays well inside the mist");

assert.equal(hdMistLevel(0, 0, () => 0), undefined, "unloaded ground gives no level");
assert.equal(new HdMist().uniform(0, 0, () => 0, 0, 1)[1], 0, "and no mist");
const teleported = mist.uniform(500, 500, () => -40, 6000, 1);
assert.equal(teleported[0], -40, "a teleport snaps the level instead of sweeping through");
assert.equal(mist.uniform(500, 500, () => -40, 7000, 0)[1], 0, "the Surface fog toggle turns the mist off");

const overworld = resolveHdEnvironment(3343, 3489);
const swamp = resolveHdEnvironment(3450, 3370);
assert.equal(overworld.groundFogOpacity, 0);
assert.equal(swamp.groundFogOpacity, 0.5);
const regionalMist = new HdMist();
const clear = regionalMist.uniform(3343, 3489, groundAt, 0, overworld.groundFogOpacity);
const authored = regionalMist.uniform(3450, 3370, groundAt, 1000, swamp.groundFogOpacity);
const full = regionalMist.uniform(3450, 3370, groundAt, 2000, 1);
assert.equal(clear[1], 0, "ordinary overworld terrain produces no ground mist");
assert.ok(authored[1] > 0, "authored ground fog keeps its mist");
assert.equal(authored[1], full[1] * swamp.groundFogOpacity, "mist strength follows authored ground fog and its transitions");

let samples = 0;
const cached = new HdMist();
const countedGround = () => { samples++; return -4; };
for (let frame = 0; frame < 60; frame++) {
    cached.uniform(100, 50, countedGround, frame * 16, frame % 2, 1);
}
assert.equal(samples, 81, "stationary frames reuse the sampled target, including while disabled");
cached.uniform(100.01, 50, countedGround, 1000, 1, 1);
cached.uniform(100.01, 50, countedGround, 1016, 1, 2);
assert.equal(samples, 243, "sub-tile movement and terrain revisions each resample all 81 points");
assert.equal(cached.uniform(100.01, 50, () => -40, 1032, 1, 2)[0], -40,
    "a new renderer's sampler cannot reuse another renderer's same-numbered revision");

// The uncached path is the reference for easing, missing terrain, clock changes and toggles.
const reference = new HdMist(), optimized = new HdMist();
let height = -4, revision = 0;
const terrain = () => height;
for (const [now, x, nextHeight, opacity] of [
    [0, 10, -4, 1], [16, 10, -4, 1], [33, 10, -5, 0], [40, 10, -5, 0],
    [1000, 10, -5, 1], [500, 10, -5, 1], [1500, 10, 0, 1], [2000, 10, -6, 1],
    [2500, 10.01, -6, 1], [4000, 500, -40, 1],
]) {
    if (height !== nextHeight) revision++;
    height = nextHeight;
    assert.deepEqual(optimized.uniform(x, 20, terrain, now, opacity, revision),
        reference.uniform(x, 20, terrain, now, opacity), "caching preserves every eased uniform value");
}
console.log("hd mist ok");
