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

test("shortcut widgets come from an index, not a tree walk each frame", () => {
    const { manager, root, first, second, create, deleteAll } = setup();
    const bind = (widget: WidgetNode, bound = true) => {
        widget.hasKeyBindings = bound;
        manager.updateShortcutWidget(widget);
    };
    const onRoot = create(root, 0);
    const container = create(first, 0);
    const nested = create(container, 0);
    for (const widget of [onRoot, nested, second]) bind(widget);
    assert.deepEqual(manager.getActiveShortcutWidgets(), [nested, second, onRoot],
        "tree order: static children before dynamic ones, not the order they were bound in");

    let lookups = 0;
    const original = manager.getStaticChildrenByParentUid;
    manager.getStaticChildrenByParentUid = function (parentUid: number) {
        lookups++;
        return original.call(this, parentUid);
    };
    // The mouseover box: rebuilt every cycle, without key bindings.
    for (let i = 0; i < 10; i++) {
        deleteAll(second);
        create(second, 0);
        assert.equal(manager.getActiveShortcutWidgets().length, 3);
    }
    first.hidden = true;
    assert.deepEqual(manager.getActiveShortcutWidgets(), [second, onRoot], "a hidden ancestor");
    first.hidden = false;
    assert.deepEqual(manager.getActiveShortcutWidgets(), [nested, second, onRoot], "shown again");
    assert.equal(lookups, 0, "none of this walks the tree");

    bind(second, false);
    assert.deepEqual(manager.getActiveShortcutWidgets(), [nested, onRoot], "its last binding removed");
    deleteAll(first);
    assert.deepEqual(manager.getActiveShortcutWidgets(), [onRoot], "deleted with its container");
    manager.clear();
    assert.deepEqual(manager.getActiveShortcutWidgets(), [], "logout");
});
