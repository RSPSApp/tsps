import assert from "node:assert/strict";
import { test } from "node:test";

import { Opcodes } from "../rs/cs2/Opcodes";
import { createHandlerMap } from "../rs/cs2/handlers";
import { WidgetManager } from "../widgets/WidgetManager";

// cc_find(component, n) reaches a CC made inside one of the component's layers (cc_create_child,
// cc_create_sibling) without walking the component's tree: OSRS keeps every CC of a component in
// one flat array. The Grid Master grid (script 8093) builds ~3,800 CCs this way and looks ~1,560
// of them up, which walked ~1.5 million nodes on every open and froze the client.

const GROUP = 926;
const COMPONENT = (GROUP << 16) | 5;
const LAYERS = 40;
const PER_LAYER = 30;

function setup() {
    const node = (fileId: number, parentUid: number): any => ({
        uid: (GROUP << 16) | fileId, groupId: GROUP, fileId, parentUid, childIndex: -1, type: 0,
        rawX: 0, rawY: 0, rawWidth: 100, rawHeight: 100, hidden: false, isIf3: true,
    });
    const root = node(0, -1);
    const component = node(5, root.uid);
    const group = { root, widgets: new Map([[root.uid, root], [component.uid, component]]) };
    const manager = new WidgetManager({} as never, {
        loadWidgetGroup: (id: number) => (id === GROUP ? group : undefined),
        getAvailableGroups: () => [GROUP], clearCache() {}, unloadGroup() {},
    } as never);
    manager.setRootInterface(GROUP);
    const handlers = createHandlerMap();
    const ctx: any = {
        intStack: new Int32Array(64), intStackSize: 0, activeWidget: null, dotWidget: null,
        clientRevision: 242, widgetManager: manager,
        pushInt(value: number) { this.intStack[this.intStackSize++] = value; },
        popInt() { return this.intStack[--this.intStackSize]; },
        setActiveWidget(w: any) { this.activeWidget = w; },
        setDotWidget(w: any) { this.dotWidget = w; },
    };
    const run = (opcode: number, ...ints: number[]) => {
        for (const value of ints) ctx.pushInt(value);
        handlers.get(opcode)!(ctx, 0, null as any);
    };
    const find = (childIndex: number) => {
        run(Opcodes.CC_FIND, COMPONENT, childIndex);
        return { found: ctx.popInt(), active: ctx.activeWidget };
    };
    // Layers on the component, each holding its own CCs: [layer, child, sibling, sibling, ...].
    let next = 0;
    const layers: any[] = [];
    const nested: any[] = [];
    for (let l = 0; l < LAYERS; l++) {
        run(Opcodes.CC_CREATE, COMPONENT, 0, next++, 0);
        const layer = ctx.activeWidget;
        layers.push(layer);
        run(Opcodes.CC_CREATECHILD, 4, next++);
        nested.push(ctx.activeWidget);
        for (let s = 1; s < PER_LAYER; s++) {
            run(Opcodes.CC_CREATESIBLING, 4, next++);
            nested.push(ctx.activeWidget);
        }
    }
    return { manager, component: manager.getWidgetByUid(COMPONENT)!, ctx, run, find, layers, nested };
}

/** Counts the iterations of every layer's children (the tree walk cc_find falls back to). */
function countWalks(layers: any[]) {
    const counter = { walks: 0 };
    for (const layer of layers) {
        const children = layer.children;
        const original = children[Symbol.iterator].bind(children);
        children[Symbol.iterator] = () => {
            counter.walks++;
            return original();
        };
    }
    return counter;
}

test("cc_find reaches a CC nested in a layer, and walks no layer to do it", () => {
    const { find, layers, nested } = setup();
    const counter = countWalks(layers);
    for (const widget of nested) {
        assert.deepEqual(find(widget.childIndex), { found: 1, active: widget });
    }
    assert.equal(counter.walks, 0, `${counter.walks} layer walks for ${nested.length} finds`);
});

test("if_query anchored on a CC of the component finds the anchor without walking the layers", () => {
    const { run, ctx, layers } = setup();
    const counter = countWalks(layers);
    const last = layers[LAYERS - 1];
    // if_query(mode 1: the anchor's own children, component, anchor's child index)
    run(Opcodes.WIDGET_QUERY, 1, COMPONENT, last.childIndex);
    assert.equal(ctx.popInt(), PER_LAYER);
    assert.equal(counter.walks, 0, `${counter.walks} layer walks to find the anchor`);
});

test("a deleted nested CC is not found any more; one created in its place is", () => {
    const { find, run, ctx, layers, nested } = setup();
    const target = nested[PER_LAYER + 3];
    ctx.setActiveWidget(target);
    run(Opcodes.CC_DELETE);
    const before = ctx.activeWidget;
    assert.equal(find(target.childIndex).found, 0);
    assert.equal(ctx.activeWidget, before, "a miss leaves the active component alone");

    ctx.setActiveWidget(nested[PER_LAYER]);
    run(Opcodes.CC_CREATESIBLING, 5, target.childIndex);
    const replacement = ctx.activeWidget;
    assert.notEqual(replacement, target);
    assert.deepEqual(find(target.childIndex), { found: 1, active: replacement });

    // cc_deleteall on a layer takes every CC in it along.
    const layer = layers[2];
    const inside = layer.children.filter(Boolean);
    run(Opcodes.CC_DELETEALL, layer.uid);
    for (const widget of inside) assert.equal(find(widget.childIndex).found, 0);
});

test("unloading the group drops its index entries, and a rebuild is found again", () => {
    const first = setup();
    first.manager.unloadGroup(GROUP);
    assert.equal((first.manager as any).ccByComponent.size, 0, "a closed interface keeps none of its CCs alive");
    // cc_create loads the group again, as the real client's getWidget does.
    first.run(Opcodes.CC_CREATE, COMPONENT, 0, 0, 0);
    first.run(Opcodes.CC_CREATECHILD, 4, 1);
    const rebuilt = first.ctx.activeWidget;
    assert.deepEqual(first.find(1), { found: 1, active: rebuilt });
    assert.equal(first.manager.findComponentChild(first.manager.getWidgetByUid(COMPONENT)!, 1), rebuilt);
});

test("the index answers only for its own component", () => {
    const { manager, component, layers, nested } = setup();
    assert.equal(manager.findComponentChild(component, nested[0].childIndex), nested[0]);
    // A layer is not a static component: its lookups take the tree walk as before.
    assert.equal(manager.findComponentChild(layers[0], nested[0].childIndex), undefined);
});

// A child slot belongs to the component, whichever layer holds it (r241 Widget.ensureWidgetChildSlot):
// cc_create replaces what is there unless its 4th argument is set; cc_create_child, cc_create_sibling
// and cc_copy always refuse a slot that is taken.

test("cc_create onto a slot held in another layer replaces that CC", () => {
    const { find, run, ctx, manager, layers, nested } = setup();
    const old = nested[5];
    run(Opcodes.CC_CREATE, COMPONENT, 4, old.childIndex, 0);
    const created = ctx.activeWidget;
    assert.deepEqual(find(old.childIndex), { found: 1, active: created });
    assert.equal(manager.getWidgetByUid(old.uid), undefined, "the old CC is unregistered");
    assert.equal(layers[0].children[old.childIndex], null, "and gone from its layer");
});

test("cc_create onto a layer's slot takes the layer's own CCs along", () => {
    const { find, run, layers } = setup();
    const layer = layers[3];
    const inside = layer.children.filter(Boolean);
    run(Opcodes.CC_CREATE, COMPONENT, 4, layer.childIndex, 0);
    for (const widget of inside) assert.equal(find(widget.childIndex).found, 0);
});

test("a taken slot is an error for cc_create with its 4th argument set, cc_create_child and cc_create_sibling", () => {
    const { find, run, ctx, layers, nested } = setup();
    const held = nested[2];
    assert.throws(() => run(Opcodes.CC_CREATE, COMPONENT, 4, held.childIndex, 1), /RuntimeException/);
    ctx.intStackSize = 0;
    ctx.setActiveWidget(layers[7]);
    assert.throws(() => run(Opcodes.CC_CREATECHILD, 4, held.childIndex), /RuntimeException/);
    ctx.intStackSize = 0;
    ctx.setActiveWidget(nested[7 * PER_LAYER]);
    assert.throws(() => run(Opcodes.CC_CREATESIBLING, 4, held.childIndex), /RuntimeException/);
    ctx.intStackSize = 0;
    assert.deepEqual(find(held.childIndex), { found: 1, active: held }, "the CC that held the slot is untouched");
    // A free slot is fine with the argument set.
    run(Opcodes.CC_CREATE, COMPONENT, 4, 5000, 1);
    assert.equal(find(5000).found, 1);
});

test("cc_copy of a CC inside a layer puts the copy in that layer", () => {
    const { find, run, ctx, layers, nested } = setup();
    const source = nested[PER_LAYER + 4];
    run(Opcodes.CC_COPY, COMPONENT, source.childIndex, 6000);
    const copy = ctx.activeWidget;
    assert.notEqual(copy, source);
    assert.equal(copy.parentUid, layers[1].uid, "the copy is in the source's layer");
    assert.equal(layers[1].children[6000], copy);
    assert.equal(copy.id, COMPONENT);
    assert.deepEqual(find(6000), { found: 1, active: copy });
});

test("cc_copy refuses a taken destination, a missing source and a layer", () => {
    const { find, run, ctx, layers, nested } = setup();
    const source = nested[3];
    assert.throws(() => run(Opcodes.CC_COPY, COMPONENT, source.childIndex, nested[9].childIndex), /RuntimeException/);
    ctx.intStackSize = 0;
    assert.deepEqual(find(nested[9].childIndex), { found: 1, active: nested[9] }, "the destination's CC is untouched");
    assert.throws(() => run(Opcodes.CC_COPY, COMPONENT, 7000, 7001), /RuntimeException/);
    ctx.intStackSize = 0;
    assert.throws(() => run(Opcodes.CC_COPY, COMPONENT, layers[0].childIndex, 7002), /RuntimeException/);
    ctx.intStackSize = 0;
    assert.equal(find(7002).found, 0);
    assert.throws(() => run(Opcodes.CC_COPY, COMPONENT, source.childIndex, -1), /RuntimeException/);
    ctx.intStackSize = 0;
});

test("creating into free slots checks them through the index, without walking the layers", () => {
    const { run, ctx, layers, nested } = setup();
    const counter = countWalks(layers);
    run(Opcodes.CC_CREATE, COMPONENT, 4, 8000, 1);
    ctx.setActiveWidget(layers[5]);
    run(Opcodes.CC_CREATECHILD, 4, 8001);
    for (let n = 8002; n < 8100; n++) run(Opcodes.CC_CREATESIBLING, 4, n);
    run(Opcodes.CC_COPY, COMPONENT, nested[0].childIndex, 8100);
    assert.equal(counter.walks, 0, `${counter.walks} layer walks for 101 creates`);
});
