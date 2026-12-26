import assert from "node:assert/strict";

import { ENTERED_AMOUNT, parseEnteredAmount } from "../game/widgets/input/enteredAmount";
import { processConstructionKeyboardInput } from "../game/widgets/input/widgetKeyboardInput";
import { WidgetManager } from "../widgets/WidgetManager";
import { ClickRegistry } from "../widgets/gl/click-registry";
import { collectWidgetsAtPointAcrossRoots, deriveRawMenuEntriesForWidget, getWidgetTargetLabelForMenu } from "../widgets/menu/utils";

// Trade Offer X / Remove X: k, m and b are thousand, million and billion, capped at the largest int.
for (const [text, amount] of [["2", 2], ["2k", 2_000], ["5M", 5_000_000], ["1b", 1_000_000_000],
    ["9b", 2_147_483_647], ["3000000000", 2_147_483_647], ["", 0]] as const) {
    assert.equal(parseEnteredAmount(text), amount, text);
}
for (const text of ["1", "10k", "3B"]) assert.ok(ENTERED_AMOUNT.test(text), text);
for (const text of ["k", "1kk", "1k5", "1x", "-1"]) assert.ok(!ENTERED_AMOUNT.test(text), text);

// A widget's own text is not its menu target; its op base is, and a script may blank it.
const setup = { text: "Setup", dataText: "", actions: ["Setup"], flags: 2 };
assert.deepEqual(deriveRawMenuEntriesForWidget(setup).map((e) => [e.option, e.target]), [["Setup", ""], ["Cancel", undefined]]);
assert.equal(getWidgetTargetLabelForMenu({ text: "x", dataText: "Cache name" }), "Cache name");
assert.equal(getWidgetTargetLabelForMenu({ text: "x", dataText: "Cache name", opBase: "<col=ff9040>Set</col>" }), "<col=ff9040>Set</col>");
assert.equal(getWidgetTargetLabelForMenu({ text: "x", dataText: "Cache name", opBase: "" }), "");

// An emote row scrolled past its panel's edge must not win the hover over the tab button below,
// here with the panel mounted in another interface's container.
const manager = new WidgetManager({} as never, {
    loadWidgetGroup: () => undefined, getAvailableGroups: () => [], clearCache: () => undefined,
} as never);
const box = (uid: number, parentUid: number, x: number, y: number, w: number, h: number) => {
    const widget: any = { uid, groupId: uid >>> 16, parentUid, type: 0, children: null, _absX: x, _absY: y, _absWidth: w, _absHeight: h };
    manager.registerWidget(widget);
    return widget;
};
const mount = box((161 << 16) | 1, -1, 0, 0, 100, 100);
const tab = box((161 << 16) | 2, -1, 0, 100, 100, 30);
const panel = box(216 << 16, -1, 0, 0, 100, 200); // taller than its mount
const emote = box((216 << 16) | 1, panel.uid, 0, 80, 40, 48);
(manager as any).groupToContainerUid.set(216, mount.uid);

const clicks = new ClickRegistry();
clicks.setWidgetClippedChecker((uid, x, y) => manager.isClippedAt(uid, x, y));
for (const w of [tab, emote]) {
    clicks.register({ id: `widget:${w.uid}`, rect: { x: w._absX, y: w._absY, w: w._absWidth, h: w._absHeight }, persist: true, widgetUid: w.uid });
}
assert.equal(clicks.pick(10, 90)?.widgetUid, emote.uid, "the part that shows is hovered");
assert.equal(clicks.pick(10, 110)?.widgetUid, tab.uid, "the part below the panel is not");
assert.deepEqual(clicks.targetsAt(10, 110).map((t) => t.widgetUid), [tab.uid]);
emote._absY = 300; // scrolled fully out: not drawn, so its target still has the old rectangle
assert.equal(clicks.pick(10, 90), undefined);

// With the interface stretched, hit testing leaves screen bounds on the widgets a noClickThrough
// widget blocks too. Their unscaled bounds made the hovered item, inside such a container, count as
// clipped: the game's mouseover box went away and Mouse Tooltips flashed its own.
{
    const uid = (child: number) => (900 << 16) | child;
    const item: any = { uid: uid(3), groupId: 900, parentUid: uid(2), type: 5, x: 10, y: 10, width: 36, height: 32 };
    const blocker: any = { uid: uid(2), groupId: 900, parentUid: uid(1), type: 0, isIf3: true, noClickThrough: true, x: 0, y: 0, width: 190, height: 261, children: [item] };
    const panel: any = { uid: uid(1), groupId: 900, parentUid: -1, type: 0, x: 812, y: 200, width: 190, height: 261, children: [blocker], __widgetRenderScaleX: 1.8, __widgetRenderScaleY: 1.8 };
    for (const w of [panel, blocker, item]) manager.registerWidget(w);
    const hits = collectWidgetsAtPointAcrossRoots([panel], 1500, 400, new Map());
    assert.deepEqual(hits, [blocker, item], "the panel behind the blocker gets no click");
    assert.deepEqual([panel._absX, panel._absY, panel._absWidth, panel._absHeight], [1462, 360, 342, 470]);
    assert.equal(manager.isClippedAt(item.uid, 1500, 400), false);
}

// Build menu (458): a number key picks the option of that number through the cache's own key
// listeners. Other keys, numbers without an option, and digits in a started message still type.
{
    let chat = "", keyboardsClosed = 0;
    const picked: number[] = [];
    const options = ["1:", "2:", undefined].map((text, i) => ({
        uid: (458 << 16) | (4 + i), children: [{ childIndex: 6, text }], eventHandlers: text ? { onKey: {} } : {},
    }));
    const deps: any = {
        getVarManager: () => ({ getVarcString: () => chat, setVarcString: (_id: number, text: string) => { chat = text; } }),
        getCs2Vm: () => ({ context: { hideMobileKeyboard: () => { keyboardsClosed++; } }, invokeEventHandler: (_w: unknown, type: string, event: any) => {
            assert.equal(type, "onKey");
            picked.push(event.keyPressed);
        } }),
        setPendingInputDialogAction: () => {}, setPendingTradeQuantityAction: () => {}, executeScriptListener: () => {},
    };
    const menu: any = {
        rootInterface: 161, interfaceParents: new Map([[1, { group: 458, type: 0 }]]), findWidget: () => undefined,
        getGroup: () => ({ widgetsByUid: new Map(options.map((w) => [w.uid, w])) }), isEffectivelyHidden: () => false,
    };
    const type = (key: string) =>
        processConstructionKeyboardInput(deps, { keyEvents: [{ keyTyped: -1, keyPressed: key.charCodeAt(0) }] } as any, menu);
    type("2");
    assert.deepEqual([picked, chat], [[50], ""], "2 picks option 2 and isn't typed");
    type("3");
    assert.deepEqual([picked, chat], [[50], "3"], "option 3 can't be built, so it has no number");
    type("1");
    assert.deepEqual([picked, chat], [[50], "31"], "a started message keeps its digits");
    chat = "";
    type("h");
    assert.deepEqual([picked, chat], [[50], "h"]);
    processConstructionKeyboardInput(deps, { keyEvents: [{ keyTyped: 84, keyPressed: -1 }] } as any, menu);
    assert.deepEqual([chat, keyboardsClosed], ["", 1], "Enter sends the message and closes a phone's keyboard with it");
}

console.log("menu targets, clipped hover, build menu keys and entered amounts passed");
