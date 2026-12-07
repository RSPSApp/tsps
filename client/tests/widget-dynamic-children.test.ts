import assert from "node:assert/strict";
import { test } from "node:test";

import { WidgetManager } from "../widgets/WidgetManager";
import type { WidgetNode } from "../widgets/WidgetNode";

const GROUP = 161;
const uid = (file: number) => (GROUP << 16) | file;
const makeNode = (file: number, parentUid: number, extra: object = {}): WidgetNode => ({
    uid: uid(file), groupId: GROUP, fileId: file, parentUid, type: 0, children: null, ...extra,
}) as unknown as WidgetNode;

function setup() {
    const root = makeNode(0, -1);
    const first = makeNode(1, root.uid);
    const second = makeNode(2, root.uid);
    const widgets = new Map([root, first, second].map(widget => [widget.uid, widget]));
    const manager = new WidgetManager({} as never, {
        loadWidgetGroup: () => ({ root, widgets }), getAvailableGroups: () => [GROUP], clearCache() {},
    } as never);
    manager.setRootInterface(GROUP);
    /** CC_CREATE: children may have gaps. */
    const create = (parent: WidgetNode, childIndex: number, extra: object = {}): WidgetNode => {
        const child = makeNode(0, parent.uid, { uid: manager.allocateDynamicUid(GROUP), fileId: -1, childIndex, ...extra });
        const children = (parent.children ??= []) as (WidgetNode | null)[];
        while (children.length <= childIndex) children.push(null);
        children[childIndex] = child;
        manager.invalidateDynamicChildrenCache(parent);
        manager.registerWidget(child);
        return child;
    };
    const deleteAll = (parent: WidgetNode) => {
        for (const child of parent.children ?? []) if (child) manager.unregisterWidgetTree(child);
        parent.children = null;
        manager.invalidateDynamicChildrenCache(parent);
    };
    return { manager, root, first, second, create, deleteAll };
}

test("the dynamic child list is kept until the children change", () => {
    const { manager, first, second, create, deleteAll } = setup();
    assert.deepEqual(manager.getDynamicChildrenByParent(first), []);
    const a = create(first, 0);
    const c = create(first, 2);
    const list = manager.getDynamicChildrenByParent(first);
    assert.deepEqual(list, [a, c], "gaps are left out");
    assert.equal(manager.getDynamicChildrenByParent(first.uid), list, "by uid or by widget, the same list");
    const b = create(first, 1);
    assert.deepEqual(manager.getDynamicChildrenByParent(first), [a, b, c], "a new child shows up");

    // CC_COPY: a shallow copy of the widget, without its children.
    const copy = { ...first, uid: second.uid, children: null } as WidgetNode;
    assert.deepEqual(manager.getDynamicChildrenByParent(copy), [], "a copy doesn't inherit the list");

    deleteAll(first);
    assert.deepEqual(manager.getDynamicChildrenByParent(first), []);
    const again = create(first, 0);
    assert.deepEqual(manager.getDynamicChildrenByParent(first), [again], "a rebuild doesn't see the old children");
});
