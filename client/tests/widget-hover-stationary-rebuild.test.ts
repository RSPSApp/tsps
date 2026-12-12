import assert from "node:assert/strict";
import {test} from "node:test";
import {buildWidgetInputFrame} from "../game/widgets/input/widgetInputSetup";

// The Demonic Pacts tree (647) rebuilds its buttons under a still pointer (#7460).
test("a still pointer re-hits the child a script rebuilt under it", () => {
    const button = () => ({uid: 1, type: 3, x: 0, y: 0, width: 10, height: 10, isIf3: true});
    let live: any = button();
    const manager: any = {
        getInputRoots: () => [live],
        getStaticChildrenByParentUid: () => [],
        getWidgetByUid: () => live,
        interfaceParents: new Map(),
        getWidgetFlags: () => 0,
        childRebuildCount: 0,
        layoutPendingRebuilds: () => {},
    };
    const state: any = {cachedHoverHits: null};
    const frame = () => buildWidgetInputFrame({} as any, state, {mouseX: 5, mouseY: 5, wheelDeltaY: 0} as any, manager, {} as any)!;
    const first = frame().hits;
    assert.equal(first[0], live);
    assert.equal(frame().hits, first, "an unchanged tree reuses the hit test");
    live = button();
    manager.childRebuildCount++;
    assert.equal(frame().hits[0], live);
});
