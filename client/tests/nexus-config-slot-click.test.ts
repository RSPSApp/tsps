// Portal nexus configuration: telenexus:cost_bounds (19:30) stays visible over the slotted
// list with only onClick 2657. A press on a configured slot still picks that row up, as live
// drags do (rsprox 238/04248). The available list sits outside that layer.
import assert from "node:assert/strict";

import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { processWidgetClickInput } from "../game/widgets/input/widgetClickInput";
import { isWidgetDraggable } from "../game/widgets/interaction/widgetDragHelpers";
import { collectWidgetsAtPoint } from "../widgets/menu/utils";
import { layoutWidgets } from "../widgets/layout/WidgetLayout";

const { vm } = createCacheVm();
const wm = vm.context.widgetManager;
const vars = vm.context.varManager;
wm.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent({ args: widget.onLoad, widget });
wm.setRootInterface(161);
wm.resize(765, 503);
vars.setVarbit(6670, 3);
for (let i = 0; i < 10; i++) vars.setVarbit(6672 + i, i + 1);
vm.run(vm.context.loadScript(2524), [-1, -1], []);
assert.equal(vm.lastError, null);
wm.openSubInterface((161 << 16) | 16, 19, 0);
for (let i = 1; i <= 41; i++) {
    wm.setWidgetFlagsByKey((19 << 16) | 44, i, 1703936);
    wm.setWidgetFlagsByKey((19 << 16) | 27, i, 655360);
}
const getStaticChildren = (uid: number) => wm.getStaticChildrenByParentUid(uid);
layoutWidgets(wm.getWidgetByUid(19 << 16), 512, 334, getStaticChildren);

const bounds = wm.getWidgetByUid((19 << 16) | 30);
const row = wm.getWidgetByUid((19 << 16) | 44).children.find((child: any) => child?.childIndex === 1);
assert.equal(bounds.hidden, false, "cost_bounds stays visible");
assert.equal(bounds.eventHandlers?.onClick?.scriptId, 2657);
assert.equal(row.hidden, false);
assert.equal(row.text.includes("Varrock"), true);
assert.equal(isWidgetDraggable(wm, row), true);

const fired: string[] = [];
const hits = collectWidgetsAtPoint(wm.getWidgetByUid(19 << 16), 227, 99, new Map(), getStaticChildren);
assert.equal(hits[hits.length - 1], bounds, "cost_bounds is the top hit over a slotted row");
const widgetInteraction: any = {
    clickedWidget: null,
    clickedWidgetParent: null,
    clickedWidgetHandled: false,
    dragPassThroughWidget: null,
    resolveClickedWidgetParent: () => null,
    handleTradeRequestChatClick: () => false,
    isWidgetDraggable: (widget: any) => isWidgetDraggable(wm, widget),
};
processWidgetClickInput(
    {
        getCs2Vm: () => ({
            invokeEventHandler: (target: any, eventType: string) => {
                fired.push(`${target.uid & 0xffff}.${eventType}`);
                return true;
            },
        }),
        getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }),
        handleTradeWidgetAction: () => false,
        buildWidgetActionPayload: () => null,
        executeScriptListener: () => undefined,
        getTransmitCycles: () => ({ cycleCntr: 0 }),
    } as any,
    { cachedHoverHits: null } as any,
    {
        input: { leftClickX: 227, leftClickY: 99 },
        collectFromAllRoots: () => hits,
        getWidgetFlags: (widget: any) => wm.getWidgetFlags(widget),
    } as any,
    wm,
    widgetInteraction,
    (widget: any) => ({ option: widget.actions?.[0] ?? "", target: "", opIndex: 1 }),
    true,
);

assert.deepEqual(fired, ["30.onClick"], "the bounds press still runs");
assert.equal(widgetInteraction.clickedWidget, row, "the slotted row is what gets dragged");

console.log("nexus configuration slot click: ok");
