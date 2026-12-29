import assert from "node:assert/strict";

import { Opcodes } from "../rs/cs2/Opcodes";
import { registerWidgetOps } from "../rs/cs2/handlers/WidgetOps";
import type { HandlerMap } from "../rs/cs2/handlers/HandlerTypes";
import { WidgetManager } from "../widgets/WidgetManager";

// Render-only widget changes (an orb value, a graphic, a hover colour) used to mark the whole
// root dirty, repainting the entire HUD. Plain IF3 rectangles and unrotated sprites now redraw
// just their own drawn box; anything that can draw outside its box falls back to the root.

const manager = new WidgetManager({} as never, {
    loadWidgetGroup: () => undefined,
    getAvailableGroups: () => [],
    clearCache: () => undefined,
} as never);
const root: any = {
    uid: 161 << 16, groupId: 161, parentUid: -1, type: 0, children: null, isIf3: true,
    x: 0, y: 0, width: 800, height: 600, rawX: 0, rawY: 0, rawWidth: 800, rawHeight: 600,
    scrollX: 0, scrollY: 0, isLayoutValid: true, rootIndex: 0,
};
manager.registerWidget(root);
manager.registerRootWidget(root, 0, 0, 800, 600);
manager.consumeAllRootDirty();

let nextUid = (161 << 16) | 0x1000;
function widget(type: number, extra: object = {}): any {
    const w: any = {
        uid: nextUid++, groupId: 161, parentUid: root.uid, type, isIf3: true,
        x: 0, y: 0, width: 20, height: 20, rootIndex: 0,
        _absX: 100, _absY: 200, _absWidth: 20, _absHeight: 20,
        ...extra,
    };
    manager.registerWidget(w);
    return w;
}

function reset(): void {
    manager.consumeAllRootDirty();
    manager.beginFrame();
    manager.consumePreciseDirty?.();
    manager.consumeAllRootDirty();
}

// A rectangle content change redraws its padded box, not the root.
reset();
const rect = widget(3);
manager.invalidateWidgetContent(rect, "test-rect");
assert.equal(manager.isAnyRootDirty(), false, "a rectangle update does not dirty the root");
assert.deepEqual(manager.getPreciseDirtyRects(), [{ x: 98, y: 198, w: 24, h: 24 }]);
assert.deepEqual(manager.getPreciseDirtyWidgets(), []);

// An unrotated IF3 sprite is bounded by its box too.
reset();
const sprite = widget(5, { spriteId: 1 });
manager.invalidateWidgetContent(sprite, "test-sprite");
assert.equal(manager.isAnyRootDirty(), false, "a sprite update does not dirty the root");
assert.deepEqual(manager.getPreciseDirtyRects(), [{ x: 98, y: 198, w: 24, h: 24 }]);

// So is an arc, whatever its type: the orbs regeneration rings (type 10) turn 50 times a second.
for (const type of [3, 10]) {
    reset();
    manager.invalidateWidgetContent(widget(type, { arcStart: 0, arcEnd: 100 }), "test-arc");
    assert.equal(manager.isAnyRootDirty(), false, "an arc update does not dirty the root");
    assert.deepEqual(manager.getPreciseDirtyRects(), [{ x: 98, y: 198, w: 24, h: 24 }]);
}

// Anything whose drawing can leave the box keeps the full root redraw.
for (const [name, w] of [
    ["text", widget(4, { text: "a long line", _textBounds: { x: 100, y: 200, width: 100, height: 12 } })],
    ["model", widget(6, { modelId: 1 })],
    ["rotated sprite", widget(5, { spriteId: 1, spriteAngle: 1024 })],
    ["legacy rectangle", widget(3, { isIf3: false })],
    ["never drawn", widget(3, { _absX: undefined, _absY: undefined, _absWidth: undefined, _absHeight: undefined })],
] as const) {
    reset();
    manager.invalidateWidgetContent(w, "test-fallback");
    assert.equal(manager.isAnyRootDirty(), true, `${name} falls back to the root`);
    assert.deepEqual(manager.getPreciseDirtyRects(), [], `${name} adds no partial rect`);
}

// Resetting a rotated sprite to angle 0 clears its old rotated drawing, which extends past
// the box, so the handlers must fall back to the root rather than a box-only redraw.
const handlers: HandlerMap = new Map();
registerWidgetOps(handlers);
for (const opcode of [Opcodes.CC_SET2DANGLE, Opcodes.IF_SET2DANGLE]) {
    reset();
    const rotated = widget(5, { spriteId: 1, spriteAngle: 8192, _absWidth: 40, _absHeight: 20 });
    const ints = opcode === Opcodes.CC_SET2DANGLE ? [0] : [0, rotated.uid];
    const ctx = {
        intStack: Int32Array.from([...ints, 0, 0, 0, 0]),
        intStackSize: ints.length,
        activeWidget: rotated,
        dotWidget: null,
        widgetManager: manager,
    } as any;
    handlers.get(opcode)!(ctx, 0, null);
    assert.equal(rotated.spriteAngle, 0);
    assert.equal(manager.isAnyRootDirty(), true, `${opcode} angle reset redraws the root`);
    assert.deepEqual(manager.getPreciseDirtyRects(), [], `${opcode} angle reset adds no partial rect`);
}

// The draw reads the lists, then input runs: what a menu pick's script changes there is not on
// screen yet, so ending the frame keeps it for the next draw.
reset();
const picked = widget(3);
manager.invalidateWidgetContent(picked, "menu-pick");
manager.invalidateWidgetRect(picked);
manager.beginFrame();
assert.deepEqual(manager.getPreciseDirtyRects(), [{ x: 98, y: 198, w: 24, h: 24 }], "the rect is still to be drawn");
assert.deepEqual(manager.getPreciseDirtyWidgets(), [picked], "and so is the widget");

// Layout invalidation still uses the root path.
reset();
const layoutRect = widget(3);
manager.invalidateWidget(layoutRect, "test-layout");
assert.equal(manager.isAnyRootDirty(), true, "layout changes still redraw the root");

console.log("widget content dirty rects: ok");
