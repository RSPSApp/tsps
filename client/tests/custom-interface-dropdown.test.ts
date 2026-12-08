import assert from "node:assert/strict";

import { setCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { CustomInterfaceRuntime } from "../widgets/custom/CustomInterfaceRuntime";

/**
 * Dropdowns and tick boxes of a server-defined interface answer on the client at once: the
 * server only hears which option was chosen, and that a box was clicked.
 */
const GROUP = 30097;
const id = (component: number) => (GROUP << 16) | component;
const C = { ROOT: 0, BOX: 1, LABEL: 2, LAYER: 3, OPTION: 10, OPTION_LABEL: 20, OTHER: 30, EMPTY: 31, SET: 32, TICK_LABEL: 33, BOX_2: 40, LABEL_2: 41, LAYER_2: 42, OPTION_2: 50 };
const widgets = new Map<number, any>();
const put = (component: number, extra: Record<string, unknown> = {}) => widgets.set(id(component), { uid: id(component), width: 80, height: 16, ...extra });
put(C.ROOT); put(C.BOX); put(C.LABEL, { text: "Bank <gt>" }); put(C.LAYER, { hidden: true, isHidden: true });
["Bank", "Drop", "Stop"].forEach((text, index) => { put(C.OPTION + index); put(C.OPTION_LABEL + index, { text }); });
put(C.OTHER); put(C.EMPTY, { hidden: true, isHidden: true }); put(C.SET); put(C.TICK_LABEL);
put(C.BOX_2); put(C.LABEL_2, { text: "Fast" }); put(C.LAYER_2, { hidden: true, isHidden: true });
["Fast", "Natural"].forEach((text, index) => put(C.OPTION_2 + index, { text }));

assert.equal(setCustomInterface({
    groupId: GROUP,
    widgets: [...widgets.values()].map((widget) => ({ uid: widget.uid, parentUid: widget.uid === id(C.ROOT) ? -1 : id(C.ROOT) })),
    dropdowns: [
        { components: [C.BOX, C.LABEL], label: C.LABEL, layer: C.LAYER, optionStart: C.OPTION, optionLabelStart: C.OPTION_LABEL, optionCount: 3, suffix: " <gt>" },
        { components: [C.BOX_2, C.LABEL_2], label: C.LABEL_2, layer: C.LAYER_2, optionStart: C.OPTION_2, optionCount: 2 },
    ],
    toggles: [{ components: [C.EMPTY, C.SET, C.TICK_LABEL], empty: C.EMPTY, set: C.SET }],
}), true);

const runtime = new CustomInterfaceRuntime({
    widgetManager: {
        getWidgetByUid: (uid: number) => widgets.get(uid), getInterfaceParentContainerUid: () => 1,
        isEffectivelyHidden: () => false, invalidateWidget() {}, invalidateWidgetRender() {}, invalidateScroll() {},
    } as any,
    getCacheSystem: () => undefined, runWidgetScopedClientScript() {}, fetchContent: async () => ({}),
});
runtime.onInterfaceOpened(GROUP);
const hidden = (component: number) => !!widgets.get(id(component)).hidden;
const click = (component: number, group = GROUP) => runtime.handleWidgetClick(group, component);

// --- Opening is the client's alone: nothing goes to the server.
assert.equal(click(C.BOX), true, "the opening click is not sent");
assert.equal(hidden(C.LAYER), false);
assert.equal(click(C.LABEL), true);
assert.equal(hidden(C.LAYER), true, "a second click closes it");

// --- Choosing an option shows it at once and closes the list; that click is the server's to hear.
click(C.BOX);
assert.equal(click(C.OPTION + 1), false, "the option's click goes to the server");
assert.equal(widgets.get(id(C.LABEL)).text, "Drop <gt>");
assert.equal(hidden(C.LAYER), true);
click(C.BOX);
click(C.OPTION_LABEL + 2);
assert.equal(widgets.get(id(C.LABEL)).text, "Stop <gt>", "the option's text is as good as its row");

// --- One at a time; a click elsewhere, in the interface or outside it, closes it and changes nothing.
click(C.BOX);
assert.equal(click(C.BOX_2), true);
assert.deepEqual([hidden(C.LAYER), hidden(C.LAYER_2)], [true, false], "opening one closes the other");
assert.equal(click(C.OTHER), false);
assert.equal(hidden(C.LAYER_2), true);
assert.equal(widgets.get(id(C.LABEL_2)).text, "Fast");
click(C.BOX_2);
runtime.handleWidgetFocus(GROUP, C.ROOT);
assert.equal(hidden(C.LAYER_2), true, "a press on the interface's plain background closes it");
click(C.BOX_2);
runtime.handleWidgetFocus(GROUP, C.OPTION_2);
assert.equal(hidden(C.LAYER_2), false, "the press on an option leaves it open for the click that follows");
runtime.handleWidgetFocus(161, 5);
assert.equal(hidden(C.LAYER_2), true, "a press outside the interface closes it");
click(C.BOX_2);
click(C.OPTION_2 + 1);
assert.equal(widgets.get(id(C.LABEL_2)).text, "Natural", "options that carry their own text need no label row");
assert.equal(click(C.OPTION + 1), false);
assert.equal(widgets.get(id(C.LABEL)).text, "Stop <gt>", "a closed dropdown's options choose nothing");

// --- A tick box flips at once, and its click is sent.
assert.deepEqual([hidden(C.EMPTY), hidden(C.SET)], [true, false]);
assert.equal(click(C.TICK_LABEL), false, "the server keeps the value");
assert.deepEqual([hidden(C.EMPTY), hidden(C.SET)], [false, true]);
click(C.EMPTY);
assert.deepEqual([hidden(C.EMPTY), hidden(C.SET)], [true, false]);
console.log("custom interface dropdown ok");

// --- A movable overlay panel goes where the overlay layout puts it, root and all.
{
    const PANEL = 30098;
    const root: any = { uid: PANEL << 16, width: 196, height: 64, rawX: 8, rawY: 28, x: 8, y: 28, xPositionMode: 0, yPositionMode: 0,
        // Drawn two device pixels to a layout unit, the frame itself 10 pixels in from the left.
        _absX: 34, _absY: 64, children: [{ x: 0, y: 0, width: 66, height: 18 }, { x: 0, y: 0, width: 196, height: 64, hidden: true }] };
    assert.equal(setCustomInterface({ groupId: PANEL, widgets: [{ uid: root.uid, parentUid: -1 }], overlay: true, movable: { name: "TestPanel" } }), true);
    let invalidated = 0;
    const panels = new CustomInterfaceRuntime({
        widgetManager: { getWidgetByUid: (uid: number) => (uid === root.uid ? root : undefined), isEffectivelyHidden: () => false,
            getInterfaceParentContainerUid: () => 1, invalidateWidget: () => { invalidated++; }, invalidateWidgetRender() {}, invalidateScroll() {} } as any,
        getCacheSystem: () => undefined, runWidgetScopedClientScript() {}, fetchContent: async () => ({}),
    });
    assert.deepEqual(panels.movableOverlays(), []);
    panels.onInterfaceOpened(PANEL);
    const [mover] = panels.movableOverlays();
    assert.deepEqual(mover.movable, { name: "TestPanel", position: "TOP_LEFT" });
    let asked: number[] = [];
    // The layout answers in device pixels, two to a layout unit here.
    const context = { place: (_overlay: unknown, width: number, height: number) => { asked = [width, height]; return { x: 200, y: 100, scaleX: 2, scaleY: 2 }; } } as any;
    mover.draw(context);
    assert.deepEqual(asked, [66, 18], "it is laid out at the size of what it shows");
    assert.deepEqual([root.rawX, root.rawY, root.x, root.y], [91, 46, 91, 46], "the root moves by the difference, in layout units");
    mover.draw(context);
    assert.equal(root.rawX, 91, "and not again before it has been drawn at the new place");
    Object.assign(root, { _absX: 200, _absY: 100 });
    mover.draw(context);
    assert.deepEqual([root.rawX, invalidated], [91, 1], "once it is there nothing moves");
    const before = mover.signature();
    root.children[1].hidden = false;
    assert.notEqual(mover.signature(), before, "showing more of the panel lays it out again");
    panels.onInterfaceClosed(PANEL);
    assert.deepEqual(panels.movableOverlays(), [], "a closed panel leaves the layout");
    console.log("movable panel ok");
}
