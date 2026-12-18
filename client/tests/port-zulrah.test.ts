import { strict as assert } from "node:assert";
import { ZulrahRotation, zulrahPhaseKey } from "../game/plugins/zulrah/ZulrahRotation";

const spawn = zulrahPhaseKey(2042, { x: 2266, y: 3073, plane: 0 });
assert.equal(spawn, "Serpentine · middle");
assert.equal(zulrahPhaseKey(2042, { x: 2266, y: 3073, plane: 1 }), undefined);
assert.equal(zulrahPhaseKey(2045, { x: 2266, y: 3073, plane: 0 }), undefined);

const rotation = new ZulrahRotation();
rotation.start(spawn);
assert.equal(rotation.phaseNumber, 1);
assert.equal(rotation.names().length, 4);
rotation.dive();
assert.equal(rotation.guidance(), undefined);
rotation.rise("Magma · middle");
assert.deepEqual(rotation.names(), ["Crimson A", "Crimson B"]);
rotation.rise("Tanzanite · middle");
rotation.rise("Serpentine · south");
assert.deepEqual(rotation.names(), ["Crimson A"]);
for (const phase of ["Magma · middle", "Tanzanite · west", "Serpentine · south", "Tanzanite · south", "Serpentine · west"] as const) {
    rotation.rise(phase);
}
assert.equal(rotation.guidance(), "Next: Protect from Ranged");
rotation.projectile("Ranged");
assert.equal(rotation.guidance(), "Next: Protect from Magic");
rotation.rise("Magma · middle");
rotation.rise("Serpentine · middle");
assert.equal(rotation.phaseNumber, 1);
assert.equal(rotation.names().length, 4);
rotation.rise("Magma · east");
assert.deepEqual(rotation.next(), []);
assert.equal(rotation.phaseNumber, undefined);
