// Portal nexus Save & Close: cache script 2659 if_closes when the slot sums match, otherwise
// it unhides the cost panel. Live Done sends close_modal and if_button1 on 19:15 in the same
// tick (rsprox 230/02894 tick 3829). 238/04248 tick 396 is a plain close. cost_bounds still
// sits over the button with onClick 2657.
import assert from "node:assert/strict";

import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { processWidgetClickInput } from "../game/widgets/input/widgetClickInput";
import { isWidgetDraggable } from "../game/widgets/interaction/widgetDragHelpers";
import { collectWidgetsAtPoint } from "../widgets/menu/utils";
import { layoutWidgets } from "../widgets/layout/WidgetLayout";

const savedBits = (i: number) =>
    i < 15 ? 6654 + i : i === 15 ? 6554 : i === 16 ? 6555 : i === 17 ? 6556 : i < 30 ? 10080 + (i - 18) : i < 35 ? 10019 + (i - 30) : 20111 + (i - 35);
const tempBits = (i: number) =>
    i < 15 ? 6672 + i : i === 15 ? 6568 : i === 16 ? 6569 : i === 17 ? 6582 : i < 30 ? 10092 + (i - 18) : i < 35 ? 10024 + (i - 30) : 20121 + (i - 35);

function openConfig(saved: number[], temp: number[], leftSaved: number, leftTemp: number) {
    const { vm } = createCacheVm();
    const wm = vm.context.widgetManager;
    const vars = vm.context.varManager;
    wm.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent({ args: widget.onLoad, widget });
    wm.setRootInterface(161);
    wm.resize(765, 503);
    for (let i = 0; i < 45; i++) {
        vars.setVarbit(savedBits(i), saved[i] ?? 0);
        vars.setVarbit(tempBits(i), temp[i] ?? 0);
    }
    vars.setVarbit(6653, leftSaved);
    vars.setVarbit(6669, leftTemp);
    vars.setVarbit(6670, 3);
    vm.run(vm.context.loadScript(2524), [-1, -1], []);
    assert.equal(vm.lastError, null);
    wm.openSubInterface((161 << 16) | 16, 19, 0);
    for (let i = 1; i <= 41; i++) {
        wm.setWidgetFlagsByKey((19 << 16) | 44, i, 1703936);
        wm.setWidgetFlagsByKey((19 << 16) | 27, i, 655360);
    }
    const getStaticChildren = (uid: number) => wm.getStaticChildrenByParentUid(uid);
    const root = wm.getWidgetByUid(19 << 16);
    layoutWidgets(root, 512, 334, getStaticChildren);
    vm.run(vm.context.loadScript(2660), [1245206], []);
    layoutWidgets(root, 512, 334, getStaticChildren);
    return { vm, wm, root, getStaticChildren };
}

function clickDone(state: ReturnType<typeof openConfig>) {
    const { vm, wm, root, getStaticChildren } = state;
    let donePixel: { x: number; y: number } | null = null;
    for (let y = 0; y < 334 && !donePixel; y++) {
        for (let x = 0; x < 512; x++) {
            if (collectWidgetsAtPoint(root, x, y, new Map(), getStaticChildren).some((w: any) => w.uid === ((19 << 16) | 15))) {
                donePixel = { x, y };
                break;
            }
        }
    }
    assert.ok(donePixel, "Save & Close is hittable");
    const px = donePixel.x + 40;
    const py = donePixel.y + 8;
    const hits = collectWidgetsAtPoint(root, px, py, new Map(), getStaticChildren);
    assert.equal(hits[hits.length - 1]?.uid, (19 << 16) | 30, "cost_bounds is the top hit over Save & Close");
    let closed = 0;
    vm.context.sendIfClose = () => {
        closed++;
    };
    const fired: string[] = [];
    const widgetInteraction: any = {
        clickedWidget: null,
        clickedWidgetParent: null,
        clickedWidgetHandled: false,
        dragPassThroughWidget: null,
        pressedWidget: null,
        resolveClickedWidgetParent: () => null,
        handleTradeRequestChatClick: () => false,
        isWidgetDraggable: (w: any) => isWidgetDraggable(wm, w),
    };
    processWidgetClickInput(
        {
            getCs2Vm: () => ({
                invokeEventHandler: (target: any, eventType: string, ctx?: any) => {
                    fired.push(`${target.uid & 0xffff}.${eventType}@${target.eventHandlers?.[eventType]?.scriptId ?? "?"}`);
                    return vm.invokeEventHandler(target, eventType, ctx);
                },
            }),
            getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }),
            handleTradeWidgetAction: () => false,
            buildWidgetActionPayload: ({ widget, option, opIndex }: any) => ({ widgetId: widget.uid, option, opIndex }),
            executeScriptListener: (w: any, listener: any, ctx: any) => vm.runScriptEvent({ args: listener, widget: w, ...ctx }),
            getTransmitCycles: () => ({ cycleCntr: 0 }),
            resolveTransmitFlagWidget: (w: any) => w,
            handleWidgetAction: () => false,
            getPlayerDesign: () => ({ handleWidgetAction: () => false }),
            getCustomInterfaces: () => ({ rowIdAt: () => undefined, handleRowOp() {}, handleWidgetOp() {} }),
        } as any,
        { cachedHoverHits: null } as any,
        {
            input: { leftClickX: px, leftClickY: py, clickMode3: 0 },
            collectFromAllRoots: () => hits,
            getWidgetFlags: (w: any) => wm.getWidgetFlags(w),
        } as any,
        wm,
        widgetInteraction,
        (w: any) => ({ option: w.actions?.[0] ?? "", target: "", opIndex: 1 }),
        true,
    );
    return { fired, closed, clicked: widgetInteraction.clickedWidget };
}

const saved = [1, 2, 3, 4, 11, 5, 31, 6, 41, 40, 16, 13, 12];

{
    const state = openConfig(saved, saved, 0, 1);
    assert.equal(state.wm.getWidgetByUid((19 << 16) | 22)?.text, "Save & Close");
    const result = clickDone(state);
    assert.deepEqual(result.fired, ["30.onClick@2657", "15.onOp@2659"]);
    assert.equal(result.clicked?.uid, (19 << 16) | 15);
    assert.equal(result.closed, 1, "unchanged slots close");
    assert.equal(!!state.wm.getWidgetByUid(19 << 16), false);
    assert.equal(state.vm.lastError, null);
}

{
    const state = openConfig(saved, [...saved, 32, 8], 0, 1);
    assert.equal(state.wm.getWidgetByUid((19 << 16) | 22)?.text, "Save & Close");
    assert.equal(state.wm.getWidgetByUid((19 << 16) | 31)?.hidden, true);
    const result = clickDone(state);
    assert.deepEqual(result.fired, ["30.onClick@2657", "15.onOp@2659"]);
    assert.equal(result.clicked?.uid, (19 << 16) | 15);
    assert.equal(result.closed, 0, "changed slots stay open for Confirm");
    const confirm = state.wm.getWidgetByUid((19 << 16) | 31);
    assert.equal(confirm?.hidden, false, "the cost panel opens");
    assert.equal(state.wm.getWidgetByUid((19 << 16) | 33)?.text, "These changes to your portal nexus will cost:");
    assert.equal(state.wm.getWidgetByUid((19 << 16) | 35)?.actions?.[0], "Confirm");
    assert.equal(state.vm.lastError, null);
}

console.log("nexus configuration save and close: ok");
