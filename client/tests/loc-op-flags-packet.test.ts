import assert from "node:assert/strict";

import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { encodeLocAddChange } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

// A loc sent with op flags (a boat's sail cloth showing only "Un-set") keeps them; one without has none.
const flagged = decodeServerPacket(new Uint8Array(encodeLocAddChange(29517, 9604, 9605, 1, 10, 0, 0b10000))) as any;
assert.deepEqual(flagged, {
    type: "loc_add_change",
    payload: { locId: 29517, tile: { x: 9604, y: 9605 }, level: 1, shape: 10, rotation: 0, opFlags: 0b10000 },
});

const plain = decodeServerPacket(new Uint8Array(encodeLocAddChange(29517, 9604, 9605, 1, 10, 3))) as any;
assert.deepEqual(plain, {
    type: "loc_add_change",
    payload: { locId: 29517, tile: { x: 9604, y: 9605 }, level: 1, shape: 10, rotation: 3 },
});

// Live portal nexus with no left-click: opflags=0b11110, no name (rsprox 230/02894 tick 3830).
const hiddenFirst = decodeServerPacket(new Uint8Array(encodeLocAddChange(33410, 1948, 5763, 2, 10, 3, 0x1e))) as any;
assert.deepEqual(hiddenFirst, {
    type: "loc_add_change",
    payload: { locId: 33410, tile: { x: 1948, y: 5763 }, level: 2, shape: 10, rotation: 3, opFlags: 0x1e },
});

// Live portal nexus: loc_add_change_v3 ops={0=Grand Exchange} (rsprox 238/04248).
const named = decodeServerPacket(new Uint8Array(encodeLocAddChange(33410, 1948, 5763, 2, 10, 3, undefined, { 0: "Grand Exchange" }))) as any;
assert.deepEqual(named, {
    type: "loc_add_change",
    payload: {
        locId: 33410, tile: { x: 1948, y: 5763 }, level: 2, shape: 10, rotation: 3,
        opFlags: 0x1f, ops: { 0: "Grand Exchange" },
    },
});

for (const [yaw, expected] of [[135, 135], [180, 180], [-135, -135], [405, 45]]) {
    const packet = encodeLocAddChange(33410, 1948, 5763, 2, 10, 3, 0x1e, { 1: "Enter" }, [-48, 32, yaw]);
    const decoded = decodeServerPacket(new Uint8Array(packet)) as any;
    assert.deepEqual(decoded.payload.renderOffset, [-48, 32, expected]);
    assert.deepEqual(decoded.payload.ops, { 1: "Enter" });
    assert.equal(decoded.payload.opFlags, 0x1e);
}

console.log("loc op flags packet: ok");
