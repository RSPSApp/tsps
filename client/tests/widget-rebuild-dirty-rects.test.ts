import assert from "node:assert/strict";

import { WidgetManager, rebuiltChildrenRects } from "../widgets/WidgetManager";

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

type Rect = { x: number; y: number; w: number; h: number };

/** What renderWidgetTree writes onto a widget it draws (see "Refresh absolute bounds"). */
function drawOne(w: any, originX: number, originY: number): void {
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
    // Text lands inside its box unless the test says it runs over (`overflow` device pixels).
    w._textBounds = w.type === 4 && w.text
        ? { x: x + 1, y: y + 1, width: w._absWidth - 2 + (w.overflow | 0), height: w._absHeight - 2 }
        : undefined;
}

/**
 * A pass of the widget overlay: a full one draws every child; a partial one walks the tree but
 * culls what lies outside the dirty rects, so only children inside them are drawn and measured.
 */
function draw(rects: Rect[] | "full"): void {
    drawOne(root, 0, 0);
    for (const child of root.children ?? []) {
        if (!child || child.hidden) continue;
        manager.ensureLayout(child);
        const before = { ...child };
        drawOne(child, root._absLogicalX - (root.scrollX || 0), root._absLogicalY - (root.scrollY || 0));
        const inside = rects === "full" || rects.some((r) => r.x < child._absX + child._absWidth && r.x + r.w > child._absX &&
            r.y < child._absY + child._absHeight && r.y + r.h > child._absY);
        if (!inside) for (const key of Object.keys(child)) if (key.startsWith("_abs") || key === "_textBounds") child[key] = before[key];
    }
}

let nextUid = (161 << 16) | 0x8000;
type Box = { x: number; y: number; w: number; h: number; text?: string; extra?: object };
/** CC_DELETEALL, then CC_CREATE + CC_SETPOSITION/CC_SETSIZE per box, as script 4728 does. */
function rebuild(boxes: Box[]): void {
    // The transmit pass stamps every widget it visits (WidgetTransmitProcessor).
    for (const drawnChild of root.children ?? []) if (drawnChild) drawnChild.lastTransmitCycle = nextUid;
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

/** The overlay's draw: flush the rebuilds, then a full pass, a partial one, or none at all. */
function flush(): { rootDirty: boolean; rects: Rect[] } {
    manager.flushChildRebuilds();
    const result = { rootDirty: manager.isAnyRootDirty(), rects: [...manager.getPreciseDirtyRects()] };
    manager.consumeAllRootDirty();
    manager.consumePreciseDirty?.();
    if (result.rootDirty) draw("full");
    else if (result.rects.length > 0) draw(result.rects);
    manager.beginFrame();
    return result;
}

const covers = (rects: Rect[], w: any, why: string) =>
    assert.ok(rects.some((r) => r.x <= w._absX && r.y <= w._absY && r.x + r.w >= w._absX + w._absWidth &&
        r.y + r.h >= w._absY + w._absHeight), why);
const area = (rects: Rect[]) => rects.reduce((sum, r) => sum + r.w * r.h, 0);
const CANVAS = 1200 * 900;

const tooltip = (x: number, y: number, text = "Chop down Tree"): Box[] =>
    [{ x, y, w: 91, h: 19 }, { x: x + 3, y: y + 4, w: 85, h: 13, text }];

// The first build: the root itself has never been drawn, so nothing says where its children go.
rebuild(tooltip(101, 203));
let pass = flush();
assert.equal(pass.rootDirty, true, "before the parent has been drawn the whole root redraws");
assert.deepEqual(pass.rects, []);

// The mouse moved: only the old and the new box.
let before = root.children.slice();
rebuild(tooltip(333, 411));
pass = flush();
assert.equal(pass.rootDirty, false, "a moved box no longer redraws the whole root");
assert.equal(pass.rects.length, 2, "far apart: where it was and where it goes");
assert.deepEqual([root.children[0].x, root.children[0].y, root.children[0].width], [333, 411, 91], "laid out to be placed");
for (const child of before) covers(pass.rects, child, "the old box is cleared where it was drawn");
for (const child of root.children) covers(pass.rects, child, "the new box is covered where the renderer puts it");
assert.ok(area(pass.rects) < 0.03 * CANVAS, `small rects, not the canvas (${area(pass.rects)} px)`);

// A small move, as from one frame to the next: the parts overlap, so one rect around them all.
before = root.children.slice();
rebuild(tooltip(336, 413));
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "one walk of the tree for a box that moved a little");
for (const child of [...before, ...root.children]) covers(pass.rects, child, "old and new are inside it");
assert.ok(area(pass.rects) < 0.01 * CANVAS);

// An identical rebuild still redraws nothing at all.
rebuild(tooltip(336, 413));
pass = flush();
assert.deepEqual(pass, { rootDirty: false, rects: [] }, "an identical rebuild leaves the UI as it was");

// New text may run past its box, and only drawing measures it: the root redraws that once.
rebuild(tooltip(336, 413, "Talk-to Man"));
assert.equal(flush().rootDirty, true, "text that says something else is measured by a full draw");
// It did fit, so moving it afterwards is a small rect again.
rebuild(tooltip(340, 415, "Talk-to Man"));
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1);

// Text that ran past its box: its glyphs are outside any rect made from the box.
rebuild([{ x: 50, y: 50, w: 40, h: 13, text: "A long line in a short box", extra: { overflow: 120 } }]);
assert.equal(flush().rootDirty, true);
rebuild([{ x: 56, y: 52, w: 40, h: 13, text: "A long line in a short box", extra: { overflow: 120 } }]);
assert.equal(flush().rootDirty, true, "moving overflowing text redraws the root");
rebuild([]);
assert.equal(flush().rootDirty, true, "and so does removing it");

// The box goes away (mouse over nothing): its old place is cleared.
rebuild(tooltip(40, 60));
flush();
const last = root.children.slice();
rebuild([]);
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1);
for (const child of last) covers(pass.rects, child, "removed children clear where they were");

// It comes back: its text is new, so the root redraws once.
rebuild(tooltip(40, 60));
assert.equal(flush().rootDirty, true, "a new text child is measured by a full draw");
// A new box without text is placed ahead of the draw.
rebuild([...tooltip(40, 60), { x: 80, y: 82, w: 50, h: 12 }]);
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1);
covers(pass.rects, root.children[2], "a new box is covered");

// The script also keeps a label in the top-left corner (4727) beside the box at the mouse (4728).
// The label stays put while the box moves: one rect around both would span most of the canvas.
const label: Box = { x: 4, y: 4, w: 700, h: 16, text: "Chop down Tree / 2 more options" };
rebuild([label, ...tooltip(600, 500)]);
assert.equal(flush().rootDirty, true);
rebuild([label, ...tooltip(640, 520)]);
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "the unchanged label is left alone: just the box");
assert.ok(pass.rects.every((r) => r.y > 300), "nothing near the label is redrawn");
assert.ok(area(pass.rects) < 0.03 * CANVAS);
// The label was not drawn in that pass, yet it is still on the canvas: it keeps where it was
// drawn, or taking it away later would clear nothing.
assert.equal(typeof root.children[0]._absX, "number", "a child left alone keeps its drawn place");
assert.ok(root.children[0]._textBounds, "and its measured text");
const keptLabel = root.children[0];
rebuild([]);
pass = flush();
assert.equal(pass.rootDirty, false);
covers(pass.rects, keptLabel, "a label that was left alone is cleared when it goes");

// A child that can be clicked is drawn again even when it comes out the same: deleting the old
// one dropped its click target, and only drawing registers the new one's.
const row: Box = { x: 50, y: 50, w: 100, h: 16, extra: { actions: ["Read journal:"], hasListener: true } };
rebuild([row]);
flush();
rebuild([row]);
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "an identical rebuild of a clickable child still draws it");
covers(pass.rects, root.children[0], "inside the rect, so its click target is registered");
const clickable = root.children[0];
rebuild([]);
pass = flush();
covers(pass.rects, clickable, "and it is cleared when it goes");

// A long list whose rows all moved: one rect around them, not a tree walk for each.
const rows = (dy: number): Box[] => Array.from({ length: 40 }, (_, i) => ({ x: 10 + (i % 4) * 190, y: dy + (i >> 2) * 40, w: 150, h: 12 }));
rebuild(rows(10));
flush();
rebuild(rows(13));
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "many separate changed children share one rect");
for (const child of root.children) covers(pass.rects, child, "which covers every row");

// A scrolled parent shifts its children as the renderer does.
rebuild([{ x: 40, y: 60, w: 91, h: 19 }]);
flush();
root.scrollY = 25;
draw("full");
rebuild([{ x: 40, y: 90, w: 91, h: 19 }]);
pass = flush();
assert.equal(pass.rootDirty, false);
covers(pass.rects, root.children[0], "scroll is taken into account");
// The script also changed the parent itself during the rebuild: that is not just the children.
manager.beginChildRebuild(root);
root.scrollY = 0;
rebuild([{ x: 40, y: 60, w: 91, h: 19 }]);
assert.equal(flush().rootDirty, true, "a change to the parent itself (its scroll) redraws the root");

// Children are clipped by their parent, so the rects stay inside it.
rebuild([{ x: 780, y: 590, w: 91, h: 19 }]);
pass = flush();
assert.equal(pass.rootDirty, false);
for (const r of pass.rects) {
    assert.ok(r.x >= root._absX && r.y >= root._absY && r.x + r.w <= root._absX + root._absWidth &&
        r.y + r.h <= root._absY + root._absHeight, "rects are clipped to the parent");
}

// A hidden new child draws nothing: only the old box is cleared.
rebuild([{ x: 500, y: 300, w: 91, h: 19, extra: { hidden: true, isHidden: true } }]);
pass = flush();
assert.equal(pass.rootDirty, false);
assert.equal(pass.rects.length, 1, "a hidden child has no rect of its own: just the old box");

// What isn't bounded by its box falls back to the whole root: a line (signed size), a model...
rebuild([{ x: 10, y: 10, w: -30, h: 5, extra: { type: 9 } }]);
assert.equal(flush().rootDirty, true, "a line child redraws the root");
rebuild([{ x: 10, y: 10, w: 30, h: 30, extra: { type: 6 } }]);
assert.equal(flush().rootDirty, true, "a model child redraws the root");
rebuild([{ x: 300, y: 300, w: 20, h: 60, extra: { type: 5, spriteId: 297, spriteAngle: 9000 } }]);
assert.equal(flush().rootDirty, true, "a rotated sprite reaches past its box");
rebuild([{ x: 300, y: 300, w: 20, h: 60, extra: { type: 5, spriteId: 297, isIf3: false } }]);
assert.equal(flush().rootDirty, true, "a legacy sprite draws at its own size");
rebuild([{ x: 300, y: 300, w: 20, h: 60, extra: { type: 5, spriteId: 297 } }]);
flush();
rebuild([{ x: 304, y: 302, w: 20, h: 60, extra: { type: 5, spriteId: 297 } }]);
assert.equal(flush().rootDirty, false, "a plain sprite stays in its box");
// ...and a child that has children of its own, whether it is the new one or the one replaced.
rebuild([{ x: 10, y: 10, w: 30, h: 30, extra: { type: 0, children: [{ uid: nextUid++, type: 3 }] } }]);
assert.equal(flush().rootDirty, true, "a nested new child redraws the root");
rebuild([{ x: 40, y: 60, w: 91, h: 19 }]);
assert.equal(flush().rootDirty, true, "a nested old child redraws the root");

// Only a layer offsets its children by its scroll and clips them.
rebuild([{ x: 40, y: 60, w: 91, h: 19 }]);
flush();
root.type = 3;
rebuild([{ x: 44, y: 62, w: 91, h: 19 }]);
assert.equal(flush().rootDirty, true, "children of a widget that is not a layer redraw the root");
root.type = 0;

// A layer that isn't at 0,0 under a fractional scale: its own device position is rounded, so a
// child's box placed from it can be a pixel off. A child that moved one logical pixel must not
// pass for unmoved because that pixel hid the move (rev. of #7737).
{
    const S = 0.8;
    const at = (logicalX: number, w: number) => ({ x: Math.round(logicalX * S), w: Math.max(1, Math.round((logicalX + w) * S) - Math.round(logicalX * S)) });
    const layer: any = {
        type: 0, scrollX: 0, scrollY: 0, _absLogicalX: 3, _absLogicalY: 3, _absScaleX: S, _absScaleY: S,
        _absX: at(3, 100).x, _absY: at(3, 100).x, _absWidth: at(3, 100).w, _absHeight: at(3, 100).w,
    };
    const rect = (x: number): any => ({ type: 3, isIf3: true, x, y: 2, width: 10, height: 10, isLayoutValid: true });
    const drawn = (child: any): any => Object.assign(child, {
        _absLogicalX: 3 + child.x, _absLogicalY: 3 + child.y, _absScaleX: S, _absScaleY: S,
        _absX: at(3 + child.x, 10).x, _absY: at(3 + child.y, 10).x, _absWidth: at(3 + child.x, 10).w, _absHeight: at(3 + child.y, 10).w,
    });
    const run = (oldX: number, newX: number) => {
        const old = drawn(rect(oldX)), next = rect(newX);
        layer.children = [next];
        const kept: unknown[] = [];
        const rects = rebuiltChildrenRects(layer, [old], () => undefined, () => true, (a) => kept.push(a));
        return { rects: rects ?? [], kept: kept.length, will: drawn(rect(newX)) };
    };
    const moved = run(2, 3);
    assert.equal(at(5, 10).x, 4, "the old child was drawn at device x 4");
    assert.equal(moved.will._absX, 5, "the renderer draws the moved one at 5");
    assert.equal(moved.kept, 0, "a child that moved a logical pixel is not kept as unmoved");
    covers(moved.rects, moved.will, "and is redrawn where the renderer puts it");
    const still = run(2, 2);
    assert.deepEqual({ kept: still.kept, rects: still.rects }, { kept: 1, rects: [] }, "one that really stayed is left alone");
}

console.log("Rebuilt children redraw only where they were and where they go");
