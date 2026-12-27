// A held widget can be dropped only on a widget with bit 20 (DRAG_ON), and only the held
// widget itself is skipped. Rank Titles rows are dynamic children, all with uid -1, and
// script 4313 reads the row background's child index as the rank slot.
import assert from "node:assert/strict";
import { test } from "node:test";

import { findDropTarget } from "../widgets/menu/utils";

const HIERARCHY = (695 << 16) | 6;
const DRAG_ON = 1 << 20;

function row(childIndex: number, y: number, flags: number, extra: Record<string, unknown> = {}) {
    return {
        uid: -1,
        id: HIERARCHY,
        parentUid: HIERARCHY,
        fileId: -1,
        childIndex,
        type: 5,
        x: 0,
        y,
        width: 120,
        height: 40,
        flags,
        ...extra,
    };
}

test("a title dropped on a rank row hits that row's background", () => {
    const background = row(4, 0, DRAG_ON);
    const icon = row(46, 4, 0, { width: 24, height: 24, onDrag: [4312], onDragComplete: [4313] });
    const held = row(3, 80, 0, { onDrag: [4312], onDragComplete: [4313] });
    const list = {
        uid: HIERARCHY,
        type: 0,
        x: 0,
        y: 0,
        width: 120,
        height: 160,
        children: [background, icon, held],
    };
    const visible = new Map<number, boolean>();
    const flags = (w: any) => (w.flags ?? 0) | 0;
    const hit = findDropTarget([list], 8, 8, visible, () => [], flags, held);
    assert.equal(hit, background, "the icon's drag handlers are not the drop target");
    assert.equal(hit.childIndex, 4);

    const untitled = row(5, 40, 0);
    list.children = [untitled, held];
    assert.equal(
        findDropTarget([list], 8, 48, visible, () => [], flags, held),
        null,
        "a row without bit 20 is not a drop target",
    );
});
