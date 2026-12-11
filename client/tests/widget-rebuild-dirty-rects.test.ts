import assert from "node:assert/strict";

import { WidgetManager } from "../widgets/WidgetManager";

// The enhanced client's mouseover box (timer script 4725) is rebuilt at the mouse on every frame
// the mouse moves. A changed rebuild used to mark the whole root dirty - in the resizable layout
// the whole canvas - so the entire HUD was repainted to move one small box. It now redraws only
// where the children were drawn and where the new ones will be.

const manager = new WidgetManager({} as never, {
    loadWidgetGroup: () => undefined,
    getAvailableGroups: () => [],
    clearCache: () => undefined,
} as never);

const SCALE = 1.5, OFFSET_X = 7, OFFSET_Y = 3;
const root: any = {
    uid: 161 << 16, groupId: 161, parentUid: -1, type: 0, children: null, isIf3: true,
    x: 0, y: 0, width: 800, height: 600, rawX: 0, rawY: 0, rawWidth: 800, rawHeight: 600,
    scrollX: 0, scrollY: 0, isLayoutValid: true,
};
manager.registerWidget(root);
manager.registerRootWidget(root, OFFSET_X, OFFSET_Y, 1200, 900);

/** What renderWidgetTree writes onto a widget it draws (see "Refresh absolute bounds"). */
function draw(w: any, originX: number, originY: number): void {
    const logicalX = originX + (w.x | 0), logicalY = originY + (w.y | 0);
    const x = Math.round(logicalX * SCALE + OFFSET_X), y = Math.round(logicalY * SCALE + OFFSET_Y);
    w._absX = x;
    w._absY = y;
    w._absLogicalX = logicalX;
    w._absLogicalY = logicalY;
    w._absWidth = Math.max(1, Math.round((logicalX + Math.max(1, w.width | 0)) * SCALE + OFFSET_X) - x);
    w._absHeight = Math.max(1, Math.round((logicalY + Math.max(1, w.height | 0)) * SCALE + OFFSET_Y) - y);
    w._absScaleX = SCALE;
    w._absScaleY = SCALE;
    for (const child of w.children ?? []) if (child) draw(child, logicalX - (w.scrollX || 0), logicalY - (w.scrollY || 0));
}

let nextUid = (161 << 16) | 0x8000;
type Box = { x: number; y: number; w: number; h: number; text?: string; extra?: object };
/** CC_DELETEALL, then CC_CREATE + CC_SETPOSITION/CC_SETSIZE per box, as script 4728 does. */
function rebuild(boxes: Box[]): void {
    manager.beginChildRebuild(root);
    for (const child of root.children ?? []) if (child) manager.unregisterWidgetTree(child);
    root.children = null;
    manager.invalidateDynamicChildrenCache(root);
    manager.invalidateWidgetRender(root);
    root.children = boxes.map((box, childIndex) => {
        const child: any = {
            uid: nextUid++, id: root.uid, parentUid: root.uid, groupId: 161, type: box.text ? 4 : 3, childIndex,
            isIf3: true, rawX: box.x, rawY: box.y, rawWidth: box.w, rawHeight: box.h,
            xPositionMode: 0, yPositionMode: 0, widthMode: 0, heightMode: 0,
            x: 0, y: 0, width: 0, height: 0, isLayoutValid: false, text: box.text ?? "", ...box.extra,
        };
        manager.registerWidget(child);
        manager.invalidateWidget(child);
        return child;
    });
    manager.invalidateWidgetRender(root);
}

function flush(): { rootDirty: boolean; rects: { x: number; y: number; w: number; h: number }[] } {
    manager.flushChildRebuilds();
    const result = { rootDirty: manager.isAnyRootDirty(), rects: [...manager.getPreciseDirtyRects()] };
    manager.consumeAllRootDirty();
    draw(root, 0, 0);
    manager.beginFrame();
    return result;
}

const covers = (rects: { x: number; y: number; w: number; h: number }[], w: any, why: string) =>
    assert.ok(rects.some((r) => r.x <= w._absX && r.y <= w._absY && r.x + r.w >= w._absX + w._absWidth &&
        r.y + r.h >= w._absY + w._absHeight), why);

const tooltip = (x: number, y: number, text = "Chop down Tree"): Box[] =>
    [{ x, y, w: 91, h: 19 }, { x: x + 3, y: y + 4, w: 85, h: 13, text }];

// The first build: the root itself has never been drawn, so nothing says where its children go.
rebuild(tooltip(101, 203));
let pass = flush();
assert.equal(pass.rootDirty, true, "before the parent has been drawn the whole root redraws");
assert.deepEqual(pass.rects, []);

// The mouse moved: only the old and the new box.
const before = root.children.slice();
rebuild(tooltip(333, 411));
pass = flush();
assert.equal(pass.rootDirty, false, "a moved box no longer redraws the whole root");
assert.equal(pass.rects.length, 2, "far apart: where it was and where it goes");
assert.deepEqual([root.children[0].x, root.children[0].y, root.children[0].width], [333, 411, 91], "laid out to be placed");
for (const child of before) covers(pass.rects, child, "the old box is cleared where it was drawn");
for (const child of root.children) covers(pass.rects, child, "the new box is covered where the renderer puts it");
const area = pass.rects.reduce((sum, r) => sum + r.w * r.h, 0);
assert.ok(area < 0.03 * 1200 * 900, `small rects, not the canvas (${area} px)`);

// A small move, as from one frame to the next: the parts overlap, so one rect around them all.
const near = root.children.slice();
rebuild(tooltip(336, 413));
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "one walk of the tree for a box that moved a little");
for (const child of [...near, ...root.children]) covers(pass.rects, child, "old and new are inside it");
assert.ok(pass.rects[0].w * pass.rects[0].h < 0.01 * 1200 * 900);
rebuild(tooltip(333, 411));
flush();

// Same position, new text: still just the box.
rebuild(tooltip(333, 411, "Talk-to Man"));
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "the background came out the same in the same place");
covers(pass.rects, root.children[1], "changed text redraws its own box");

// An identical rebuild still redraws nothing at all.
rebuild(tooltip(333, 411, "Talk-to Man"));
pass = flush();
assert.deepEqual(pass, { rootDirty: false, rects: [] }, "an identical rebuild leaves the UI as it was");

// The box goes away (mouse over nothing): its old place is cleared.
const last = root.children.slice();
rebuild([]);
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1);
for (const child of last) covers(pass.rects, child, "removed children clear where they were");

// It comes back: the parent has been drawn, so the new box alone is enough.
rebuild(tooltip(40, 60));
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1);
for (const child of root.children) covers(pass.rects, child, "a new box is covered");

// The script also keeps a label in the top-left corner (4727) beside the box at the mouse (4728).
// The label stays put while the box moves: one rect around both would span most of the canvas.
const label: Box = { x: 4, y: 4, w: 700, h: 16, text: "Chop down Tree / 2 more options" };
rebuild([label, ...tooltip(600, 500)]);
flush();
rebuild([label, ...tooltip(640, 520)]);
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "the unchanged label is left alone");
assert.ok(pass.rects.every((r) => r.y > 300), "nothing near the label is redrawn");
assert.ok(pass.rects.reduce((sum, r) => sum + r.w * r.h, 0) < 0.03 * 1200 * 900);

// The label's text changes with the box far from it: each keeps its own rect.
rebuild([{ ...label, text: "Talk-to Man / 2 more options" }, ...tooltip(644, 523)]);
pass = flush();
assert.equal(pass.rects.length, 2, "the label's rect and the box's, not one around both");
assert.ok(pass.rects.reduce((sum, r) => sum + r.w * r.h, 0) < 0.05 * 1200 * 900);

// A long list rebuilt with every row changed: one rect around the rows, not hundreds to merge.
const rows = (text: string): Box[] => Array.from({ length: 40 }, (_, i) => ({ x: 10 + (i % 4) * 190, y: 10 + (i >> 2) * 40, w: 150, h: 12, text: `${text} ${i}` }));
rebuild(rows("Quest"));
flush();
rebuild(rows("Task"));
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "many separate changed children share one rect");
for (const child of root.children) covers(pass.rects, child, "which covers every row");
rebuild(tooltip(40, 60));
flush();

// A scrolled parent shifts its children as the renderer does.
root.scrollY = 25;
draw(root, 0, 0);
rebuild(tooltip(40, 90));
pass = flush();
for (const child of root.children) covers(pass.rects, child, "scroll is taken into account");
// The script also changed the parent itself during the rebuild: that is not just the children.
manager.beginChildRebuild(root);
root.scrollY = 0;
rebuild(tooltip(40, 60));
assert.equal(flush().rootDirty, true, "a change to the parent itself (its scroll) redraws the root");

// Children are clipped by their parent, so the rects stay inside it.
rebuild(tooltip(780, 590));
pass = flush();
for (const r of pass.rects) {
    assert.ok(r.x >= root._absX && r.y >= root._absY && r.x + r.w <= root._absX + root._absWidth &&
        r.y + r.h <= root._absY + root._absHeight, "rects are clipped to the parent");
}

// What can't be placed ahead of the draw falls back to the whole root: a line (signed size)...
rebuild([{ x: 10, y: 10, w: -30, h: 5, extra: { type: 9 } }]);
assert.equal(flush().rootDirty, true, "a line child redraws the root");
// ...and a child that has children of its own, whether it is the new one or the one replaced.
rebuild([{ x: 10, y: 10, w: 30, h: 30, extra: { type: 0, children: [{ uid: nextUid++, type: 3 }] } }]);
assert.equal(flush().rootDirty, true, "a nested new child redraws the root");
rebuild(tooltip(40, 60));
assert.equal(flush().rootDirty, true, "a nested old child redraws the root");

// A hidden new child draws nothing: only the old box is cleared.
rebuild([{ x: 500, y: 300, w: 91, h: 19, extra: { hidden: true, isHidden: true } }]);
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "a hidden child has no rect of its own: just the old box");

console.log("Rebuilt children redraw only where they were and where they go");
