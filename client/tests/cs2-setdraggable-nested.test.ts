import { strict as assert } from "node:assert";

import { Opcodes } from "../rs/cs2/Opcodes";
import { registerWidgetOps } from "../rs/cs2/handlers/WidgetOps";
import type { HandlerMap } from "../rs/cs2/handlers/HandlerTypes";

// cc_setdraggable(component, child index) names the drag parent by the static component, also when
// the child was made inside a script layer. The Grid Master task list (script 8203) makes its
// scrollbar's track inside a layer and calls cc_setdraggable(926:x, track index); taking the whole
// component as the drag parent let the handle be dragged sideways across the panel.
const handlers: HandlerMap = new Map();
registerWidgetOps(handlers);
const ccSetDraggable = handlers.get(Opcodes.CC_SETDRAGGABLE)!;
const ifSetDraggable = handlers.get(Opcodes.IF_SETDRAGGABLE)!;

const staticUid = (926 << 16) | 30;
const track: any = { uid: 0x8001, childIndex: 4, children: null };
const handle: any = { uid: 0x8002, childIndex: 5, children: null };
const layer: any = { uid: 0x8000, childIndex: 3, children: [null, null, null, null, track, handle] };
const panel: any = { uid: staticUid, children: [{ uid: 0x7000, childIndex: 0 }, null, null, layer] };
const widgets = new Map<number, any>([[staticUid, panel], [handle.uid, handle]]);
const widgetManager = { getWidgetByUid: (uid: number) => widgets.get(uid) ?? null };

function cc(widget: any, parentUid: number, childIndex: number) {
    delete widget.dragRenderArea;
    const ctx = { intStack: Int32Array.from([parentUid, childIndex]), intStackSize: 2, activeWidget: widget, widgetManager } as any;
    ccSetDraggable(ctx, 0, null);
    assert.equal(ctx.intStackSize, 0);
    return widget.dragRenderArea;
}

function iff(widget: any, parentUid: number, childIndex: number) {
    delete widget.dragRenderArea;
    const ctx = { intStack: Int32Array.from([parentUid, childIndex, widget.uid]), intStackSize: 3, widgetManager } as any;
    ifSetDraggable(ctx, 0, null);
    assert.equal(ctx.intStackSize, 0);
    return widget.dragRenderArea;
}

assert.equal(cc(handle, staticUid, 4), track, "a track made inside a layer is the handle's drag parent");
assert.equal(iff(handle, staticUid, 4), track, "if_setdraggable finds it the same way");
assert.equal(cc(handle, staticUid, 3), layer, "a direct child is still taken first");
assert.equal(cc(handle, staticUid, -1), panel, "-1 is the component itself");
assert.equal(cc(handle, staticUid, 2), undefined, "an empty slot among the children names nothing");
assert.equal(cc(handle, staticUid, 9), panel, "an index past every child falls back to the component");

console.log("cs2-setdraggable-nested: ok");
