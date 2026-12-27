// Script 4314 positions a dragged Rank Title on 695:3 and scrolls the hierarchy from that
// position. The client reports the position relative to the drag parent in bits 17-19.
// A title-list child is four parents below 695:3; a hierarchy child is three. Depth 0 leaves
// the parent unset, and the drag then reports coordinates in the list the title came from.
import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveClickedWidgetParent, resolveDragParentByFlags } from "../game/widgets/interaction/widgetDragHelpers";

const uid = (child: number) => (695 << 16) | child;

function manager(widgets: Array<{ uid: number; parentUid: number; flags?: number }>) {
    const byUid = new Map(widgets.map((w) => [w.uid, w]));
    return {
        getWidgetByUid: (id: number) => byUid.get(id),
        getWidgetFlags: (w: { flags?: number }) => (w.flags ?? 0) | 0,
    };
}

test("a Rank Titles drag climbs to 695:3", () => {
    const widgets = [
        { uid: uid(3), parentUid: uid(1) },
        { uid: uid(4), parentUid: uid(3) },
        { uid: uid(6), parentUid: uid(4) },
        { uid: uid(8), parentUid: uid(3) },
        { uid: uid(9), parentUid: uid(8) },
        { uid: uid(11), parentUid: uid(9) },
    ];
    const wm = manager(widgets) as any;
    // CC_CREATE gives each dynamic child its own uid. The drag parent is climbed from parentUid.
    const title = { uid: (695 << 16) | 0x8000, id: uid(11), parentUid: uid(11), childIndex: 0, flags: 4 << 17 };
    const rank = { uid: (695 << 16) | 0x8001, id: uid(6), parentUid: uid(6), childIndex: 1, flags: (1 << 20) | (3 << 17) };

    assert.equal(resolveDragParentByFlags(wm, title)?.uid, uid(3));
    assert.equal(resolveClickedWidgetParent(wm, title)?.uid, uid(3));
    assert.equal(resolveDragParentByFlags(wm, rank)?.uid, uid(3));

    const unflagged = { ...title, flags: 0 };
    assert.equal(resolveClickedWidgetParent(wm, unflagged), null,
        "depth 0 does not name 695:3, so script 4314 would see title-list coordinates");
});
