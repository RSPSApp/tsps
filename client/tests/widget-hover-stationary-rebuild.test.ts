import assert from "node:assert/strict";
import {test} from "node:test";
import {buildWidgetInputFrame} from "../game/widgets/input/widgetInputSetup";
import {setCustomInterface} from "../common/gamemode/GamemodeContentStore";
import {WidgetManager} from "../widgets/WidgetManager";
const {createWidgetGroup} = require("../../server/plugins/interface/widgetGroup");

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

// The moving-pointer half: a rebuilt child is 0x0 until drawn, so the hit test must lay it out first.
test("a fresh hit test finds a rebuilt child that is not drawn yet", () => {
    const group = createWidgetGroup(161);
    const root = group.add(0, -1, {rawWidth: 200, rawHeight: 200});
    group.add(1, root, {rawWidth: 100, rawHeight: 100});
    setCustomInterface({groupId: 161, widgets: group.widgets});
    const manager = new WidgetManager({getIndex: () => undefined} as any);
    manager.resize(200, 200);
    manager.setRootInterface(161);
    const parent = manager.getWidgetByUid((161 << 16) | 1)!;
    manager.ensureLayout(parent);
    manager.beginChildRebuild(parent);
    const child: any = {uid: parent.uid, childIndex: 0, parentUid: parent.uid, type: 3, isIf3: true,
        rawX: 0, rawY: 0, rawWidth: 50, rawHeight: 50, x: 0, y: 0, width: 0, height: 0, isLayoutValid: false};
    parent.children = [child];
    const frame = buildWidgetInputFrame({} as any, {cachedHoverHits: null} as any, {mouseX: 5, mouseY: 5, wheelDeltaY: 0} as any, manager, {} as any)!;
    assert.ok(frame.hits.includes(child));
});
