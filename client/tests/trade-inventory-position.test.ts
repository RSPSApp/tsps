import assert from "node:assert/strict";

import { getCorrectedTradeInventoryPosition } from "../rs/cs2/handlers/WidgetOps";

const TRADE_ROOT_UID = 336 << 16;

// Stock rev-242 cache places 336:0 at (16, 8) with size 162x250, while CS2 3619 positions
// slots at (16 + col * 42, 8 + row * 36) assuming a (0, 0, 190, 261) container like 149:0.
// Both doubled offsets must be stripped so slots sit at (16 + col*42, 8 + row*36) on screen
// with zero downward shift and zero bottom/right clipping inside 162x250.
const stockParent: any = { uid: TRADE_ROOT_UID, rawX: 16, rawY: 8, rawWidth: 162, rawHeight: 250 };

for (let slot = 0; slot < 28; slot++) {
    const col = slot % 4;
    const row = Math.floor(slot / 4);
    const scriptX = 16 + col * 42;
    const scriptY = 8 + row * 36;
    const slotWidget: any = { parentUid: TRADE_ROOT_UID, groupId: 336, childIndex: slot };

    const [cx, cy] = getCorrectedTradeInventoryPosition(slotWidget, stockParent, scriptX, scriptY, 0, 0);
    assert.equal(cx, col * 42, `slot ${slot} local X inside 336:0`);
    assert.equal(cy, row * 36, `slot ${slot} local Y inside 336:0`);

    // Screen coordinates inside the 190x261 side panel match normal inventory 149:0 exactly.
    assert.equal(stockParent.rawX + cx, 16 + col * 42, `slot ${slot} screen X matches 149:0`);
    assert.equal(stockParent.rawY + cy, 8 + row * 36, `slot ${slot} screen Y matches 149:0`);

    // Fits cleanly inside 336:0's 162x250 bounds with zero clipping.
    assert.ok(cx + 36 <= stockParent.rawWidth, `slot ${slot} right edge fits inside 162px`);
    assert.ok(cy + 32 <= stockParent.rawHeight, `slot ${slot} bottom edge fits inside 250px`);
}

// If a patched cache already normalized 336:0 to (0, 0, 190, 261), preserve CS2 3619 coordinates.
const normalizedParent: any = { uid: TRADE_ROOT_UID, rawX: 0, rawY: 0, rawWidth: 190, rawHeight: 261 };
const slot0: any = { parentUid: TRADE_ROOT_UID, groupId: 336, childIndex: 0 };
assert.deepEqual(
    getCorrectedTradeInventoryPosition(slot0, normalizedParent, 16, 8, 0, 0),
    [16, 8],
    "normalized 336:0 container must not double-subtract offsets",
);

// Non-trade widgets are untouched.
const normalInvSlot: any = { parentUid: 149 << 16, groupId: 149, childIndex: 0 };
assert.deepEqual(
    getCorrectedTradeInventoryPosition(normalInvSlot, stockParent, 16, 8, 0, 0),
    [16, 8],
    "normal inventory 149:0 must remain untouched",
);

console.log("trade inventory position test passed");
