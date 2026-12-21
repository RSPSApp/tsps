import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { InputManager } from "../game/InputManager";
import { processWidgetKeyboardInput } from "../game/widgets/input/widgetKeyboardInput";
import { triggeredOpPayload } from "../game/widgets/widgetActionPayload";
import { sendWidgetAction } from "../network/ServerConnection";
import { getPacketWriter } from "../network/packet";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { decodeClientPacket } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

// if_triggerop / cc_triggerop send the IF_BUTTON a click would. The cache's steelborder frame
// (script 228) gives its X a "Close" op and an onKey (script 8184) that triggers it on Esc when no
// modal is open: the Grid Master grid (926) sits in the floater, so Esc closes it only that way.
// Live sends that as bingo_overlay:frame (926:3) with sub 11, the one slot its if_setevents
// enables (OP1, rsprox 3275).

const GRID = 926;
const FRAME = (GRID << 16) | 3;
const X_SLOT = 11;
const FLOATER = (161 << 16) | 18;
const OP1 = 1 << 1;

const { vm } = createCacheVm();
const wm = vm.context.widgetManager;
wm.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent({ args: widget.onLoad, widget });
// As the game client does (OsrsClient's sendWidgetOp).
vm.context.sendWidgetOp = (widget: any, opIndex: number) => {
    const payload = triggeredOpPayload(wm, widget, opIndex);
    if (payload) sendWidgetAction(payload);
};
const packets: any[] = [];
getPacketWriter().addNode = (node: any) => { packets.push(node); };
const decode = (node: any) => decodeClientPacket(Buffer.from(node.packetBuffer.data.subarray(0, node.packetBuffer.offset)));

const deps: any = {
    getCs2Vm: () => vm,
    getVarManager: () => vm.context.varManager,
    getPendingInputDialogAction: () => null,
    getPendingTradeQuantityAction: () => null,
    getCustomInterfaces: () => ({ handleSearchKeyEvents: () => false }),
    executeScriptListener: (widget: any, args: any[], event: any) => vm.runScriptEvent({ args, widget, ...event }),
};

/** Opens the grid as the server does (if_opensub, then live's if_setevents); returns the X. */
function openGrid(serverFlags = true) {
    wm.resize(765, 503);
    wm.setRootInterface(161);
    wm.openSubInterface(FLOATER, GRID, 1);
    assert.equal(vm.lastError, null, "the grid's onLoad (script 8093) runs");
    if (serverFlags) wm.setWidgetFlagsByKey(FRAME, X_SLOT, OP1);
    // 8093 hands the frame to its throwaway's onOp (script 8094), which draws it with script 228.
    vm.run(vm.context.loadScript(228), [FRAME, 2], ["Grid Master"]);
    assert.equal(vm.lastError, null);
    const x = wm.getWidgetByUid(FRAME)?.children?.[X_SLOT];
    assert.deepEqual([x?.fileId, x?.childIndex, x?.actions?.[0]], [-1, X_SLOT, "Close"], "228 makes the X as cc child 11");
    assert.notEqual(x.uid >>> 0, FRAME, "the client gives it a runtime uid of its own");
    return x;
}

function pressEscape() {
    const input = new InputManager();
    input.onKeyDown({ keyCode: 27, key: "Escape", code: "Escape", repeat: false, preventDefault() {} } as any);
    const frame: any = { input, mx: 0, my: 0, allRoots: wm.getAllGroupRoots(wm.rootInterface),
        visibleMap: new Map(), getStaticChildren: (uid: number) => wm.getStaticChildrenByParentUid(uid) };
    processWidgetKeyboardInput(deps, frame, wm);
}

beforeEach(() => {
    wm.clearWidgetFlagsOverridesForGroup(GRID);
    vm.context.varManager.setVarbit(4681, 1);
});

test("opening the grid sends nothing: 8093's own Close trigger is on slot 0, which no flag enables", () => {
    wm.setWidgetFlagsByKey(FRAME, X_SLOT, OP1);
    packets.length = 0;
    openGrid();
    assert.equal(packets.length, 0);
});

test("Esc on the Grid Master grid clicks its X as bingo_overlay:frame, sub 11", () => {
    openGrid();
    packets.length = 0;
    pressEscape();
    assert.equal(vm.lastError, null);
    assert.equal(packets.length, 1, "one IF_BUTTON");
    assert.deepEqual(decode(packets[0]), { type: "widget_action", widgetId: FRAME, groupId: GRID, childId: 3,
        slot: X_SLOT, itemId: undefined, buttonNum: 1 });
});

test("Esc sends nothing with \"Esc closes the current interface\" off", () => {
    openGrid();
    vm.context.varManager.setVarbit(4681, 0);
    packets.length = 0;
    pressEscape();
    assert.equal(packets.length, 0);
});

test("a triggered op the server has not enabled stays in the client", () => {
    const x = openGrid(false);
    packets.length = 0;
    pressEscape();
    assert.equal(packets.length, 0);
    assert.equal(triggeredOpPayload(wm, x, 1), undefined);
});

test("a cache component's own transmit flag is enough: the report form's Close keeps its id and no slot", () => {
    wm.getGroup(875);
    const close = wm.getWidgetByUid((875 << 16) | 23);
    assert.deepEqual(triggeredOpPayload(wm, close, 1),
        { widgetId: (875 << 16) | 23, groupId: 875, childId: 23, opId: 1, option: "Close", slot: undefined, itemId: undefined });
});

test("a triggered op on an item child names the item, as a click does", () => {
    const x = openGrid();
    x.itemId = 4151;
    packets.length = 0;
    pressEscape();
    assert.equal(decode(packets[0]).itemId, 4151);
    x.itemId = -1;
});
