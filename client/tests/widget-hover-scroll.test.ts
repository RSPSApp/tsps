import assert from "node:assert/strict";
import {test} from "node:test";
import {buildWidgetInputFrame} from "../game/widgets/input/widgetInputSetup";
import {WidgetManager} from "../widgets/WidgetManager";

// Hover an emote and scroll one notch without moving the mouse (#779): the wheel frame's own hit
// test runs before the list moves, so the frame after it must not reuse it.
test("a still pointer re-hits the row a scroll moved under it", () => {
    const row = (uid: number, y: number) => ({uid, type: 3, x: 0, y, width: 100, height: 20, isIf3: true});
    const rows = [row(2, 0), row(3, 20)];
    const list: any = {uid: 1, type: 0, x: 0, y: 0, width: 100, height: 20, scrollHeight: 40, scrollY: 0, isIf3: true};
    const manager: any = {
        getInputRoots: () => [list],
        getStaticChildrenByParentUid: (uid: number) => (uid === list.uid ? rows : []),
        interfaceParents: new Map(),
        getWidgetFlags: () => 0,
        childRebuildCount: 0,
        scrollCount: 0,
        layoutPendingRebuilds: () => {},
        invalidateWidgetRender: () => {},
        invalidateScroll: WidgetManager.prototype.invalidateScroll,
    };
    const state: any = {cachedHoverHits: null};
    const frame = () => buildWidgetInputFrame({} as any, state, {mouseX: 5, mouseY: 5, wheelDeltaY: 0} as any, manager, {} as any)!;

    const first = frame().hits;
    assert.ok(first.includes(rows[0]));
    assert.equal(frame().hits, first, "an unmoved list reuses the hit test");

    list.scrollY = 20;
    manager.invalidateScroll(list);
    const scrolled = frame().hits;
    assert.ok(scrolled.includes(rows[1]), "the row scrolled under the pointer");
    assert.ok(!scrolled.includes(rows[0]), "not the row that scrolled away");
    assert.equal(frame().hits, scrolled, "and the new hit test is reused again");
});
