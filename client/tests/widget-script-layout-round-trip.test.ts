import assert from "node:assert/strict";

import { SCRIPT_LAYOUT, WidgetManager } from "../widgets/WidgetManager";

// Script 4730 places the mobile HUD's panels every few ticks: it moves each to 0,0, reads sizes
// and puts it back. Reading mid-script kept the round trip from being recognised, so the whole
// canvas was repainted about once a second. The layout is still computed again, but not drawn.

const manager = new WidgetManager({} as never, {
    loadWidgetGroup: () => undefined,
    getAvailableGroups: () => [],
    clearCache: () => undefined,
} as never);
const widget = (file: number, parentUid: number, rect: [number, number, number, number], extra = {}): any => {
    const [x, y, width, height] = rect;
    const w: any = { uid: (601 << 16) | file, groupId: 601, parentUid, type: 0, children: null, isIf3: true,
        x, y, width, height, rawX: x, rawY: y, rawWidth: width, rawHeight: height,
        xPositionMode: 0, yPositionMode: 0, widthMode: 0, heightMode: 0, scrollX: 0, scrollY: 0, isLayoutValid: true, ...extra };
    manager.registerWidget(w);
    return w;
};
const root = widget(0, -1, [0, 0, 800, 600]);
manager.registerRootWidget(root, 0, 0, 800, 600);
const panel = widget(10, root.uid, [20, 30, 200, 100]);
// Aligned to the panel's bottom right, so it follows the panel's size.
const child = widget(11, panel.uid, [150, 80, 50, 20], { rawX: 0, rawY: 0, xPositionMode: 2, yPositionMode: 2, uid: (601 << 16) | 0x8000, id: panel.uid, childIndex: 0, isDynamic: true });
panel.children = [child];

const frame = () => { manager.validateAllLayouts(); manager.consumeAllRootDirty(); manager.beginFrame(); };
const set = (w: any, values: object) => {
    manager.beforeScriptLayoutChange(w);
    Object.assign(w, values);
    manager.invalidateWidget(w, SCRIPT_LAYOUT);
};
const childAt = () => [child.x, child.y];
frame(); frame();
assert.equal(manager.isAnyRootDirty(), false);
assert.deepEqual(childAt(), [150, 80]);

manager.beginBatch();
set(panel, { rawWidth: 60, rawHeight: 40 });
manager.ensureLayout(child);
assert.deepEqual(childAt(), [10, 20], "the script reads the in-between layout");
set(panel, { rawWidth: 200, rawHeight: 100 });
manager.endBatch();
assert.equal(manager.isAnyRootDirty(), false, "put back: nothing to draw");
assert.deepEqual(childAt(), [150, 80], "and the in-between layout does not stay");
assert.deepEqual([panel.width, panel.height], [200, 100]);
frame();

manager.beginBatch();
set(panel, { rawWidth: 60, rawHeight: 40 });
manager.ensureLayout(child);
set(panel, { rawWidth: 200, rawHeight: 90 });
manager.endBatch();
assert.equal(manager.isAnyRootDirty(), true, "a real change is drawn");
frame();
assert.deepEqual(childAt(), [150, 70]);

// The panel goes back, but its child changed in the same script.
manager.beginBatch();
set(panel, { rawWidth: 60 });
manager.ensureLayout(child);
set(child, { rawX: 5 });
set(panel, { rawWidth: 200 });
manager.endBatch();
assert.equal(manager.isAnyRootDirty(), true, "a child's own change is still drawn");

console.log("A script layout round trip redraws nothing");
