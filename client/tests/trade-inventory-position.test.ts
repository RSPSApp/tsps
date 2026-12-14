import assert from "node:assert/strict";
import { Inventory } from "../rs/inventory/Inventory";
import { resolveNumericTextTemplates } from "../rs/font/numericTextTemplates";
import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { encodeWidgetRunScript } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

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

// The cache consumes the other offer prices and countdown on the real first trade screen.
{
    const { vm } = require("../scripts/cache/cs2-sweep").createCacheVm();
    const wm = vm.context.widgetManager;
    wm.rootInterface = 161;
    wm.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent({ args: widget.onLoad, widget });
    const own = new Inventory(28);
    const other = new Inventory(28);
    other.setSlot(0, 372, 5); // Noted swordfish.
    vm.context.inventories = new Map([[90, own], [90 + 32768, other]]);
    wm.resize(765, 503);
    wm.setRootInterface(161);
    wm.openSubInterface((161 << 16) | 16, 335, 0);
    const offer = wm.getWidgetByUid((335 << 16) | 28);
    const acceptLabel = wm.getWidgetByUid((335 << 16) | 12);
    const listener = wm.getWidgetByUid((335 << 16) | 2);
    const redraw = () => {
        vm.runScriptEvent({ args: listener.onVarTransmit, widget: listener });
        assert.equal(vm.lastError, null);
    };
    const { payload } = decodeServerPacket(encodeWidgetRunScript(1217, [204n, ...Array(27).fill(-1n)])) as any;
    vm.run(vm.context.loadScript(payload.scriptId), [], [], undefined, payload.args);
    assert.equal(vm.lastError, null);
    assert.ok(offer.children[0].onMouseRepeat.some((arg: unknown) =>
        typeof arg === "string" && /5 x 204<br>=\s*1,020/.test(resolveNumericTextTemplates(arg))));
    for (const [ticks, seconds] of [[6, 3], [5, 3], [4, 2], [3, 2], [2, 1], [1, 1]]) {
        vm.context.varManager.setServerVarbit(13141, ticks);
        redraw();
        assert.equal(acceptLabel.text, "Check offer!<br>" + seconds + "...");
        assert.equal(acceptLabel.color, 0x666666);
    }
    vm.context.varManager.setServerVarbit(13141, 0);
    redraw();
    assert.equal(acceptLabel.text, "Accept");
    assert.equal(acceptLabel.color, 0x00c000);
}

console.log("trade inventory position and native offer display tests passed");
