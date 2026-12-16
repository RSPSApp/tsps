import { strict as assert } from "node:assert";

import { Int32IndexMap } from "../common/utils/Int32IndexMap";

// VertexBuffer and mergeNormals hash full 32-bit keys. Int32IndexMap must answer as the
// Map<number, number> it replaced did, through growth, collisions, overwrites and clear.
let seed = 12345;
const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) | 0);

const map = new Int32IndexMap(4);
const reference = new Map<number, number>();
for (let i = 0; i < 20000; i++) {
    // A narrow key range forces repeats and overwrites; wide keys exercise negatives and growth.
    const key = i % 3 === 0 ? random() & 0x3ff : random();
    const value = (random() >>> 1) % 1_000_000;
    map.set(key, value);
    reference.set(key, value);
    const probe = i % 2 === 0 ? key : random();
    assert.equal(map.get(probe), reference.get(probe), `get(${probe})`);
    assert.equal(map.has(probe), reference.has(probe), `has(${probe})`);
}
assert.equal(map.size, reference.size);
assert.deepEqual([...map.keys()].sort((a, b) => a - b), [...reference.keys()].sort((a, b) => a - b));

// Keys that land in one slot chain: every one stays reachable.
const chained = new Int32IndexMap();
for (let i = 0; i < 100; i++) chained.set(i << 24, i);
for (let i = 0; i < 100; i++) assert.equal(chained.get(i << 24), i);

map.clear();
assert.equal(map.size, 0);
assert.equal(map.get([...reference.keys()][0]), undefined, "clear empties the map");
map.set(-1, 0);
assert.equal(map.get(-1), 0, "the map is usable after clear, with 0 and -1 as ordinary values");
assert.throws(() => map.set(1, -1), RangeError, "a negative index is refused, not stored as empty");

console.log("int32-index-map: ok");
