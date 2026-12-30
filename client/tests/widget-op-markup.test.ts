import assert from "node:assert/strict";
import { test } from "node:test";

(globalThis as any).window ??= { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };
(globalThis as any).document ??= {
    createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 6 }) }) }),
};

/**
 * An op may colour part of its text ("Create <col=ff9040>Buy</col> offer" on an empty Grand
 * Exchange slot) or hold a number template ("<int_0=250>Buy: <int_0:spacer> x Dwarf remains" on
 * Repeat Offer). The native menu draws the op through its font, tags and templates included
 * (Menu.getEntryText); here every tag was removed, which lost the colour and the number.
 */
const op = (text: string): any => ({
    uid: (465 << 16) | 3, isIf3: true, type: 0, itemId: -1, actions: [text], flags: 1 << 1,
});

test("an op keeps its plain text to compare and its colours to draw", async () => {
    const { deriveMenuEntriesForWidget } = await import("../widgets/menu/utils");
    const { menuEntryDisplayText } = await import("../ui/menu/menuOptionDisplayText");
    const { widgetEntriesToSimple } = await import("../ui/menu/MenuBridge");
    const widget = op("Create <col=ff9040>Buy</col> offer");
    const [entry] = deriveMenuEntriesForWidget(widget);
    assert.equal(entry.option, "Create Buy offer");
    assert.equal(menuEntryDisplayText(entry), "Create <col=ff9040>Buy</col> offer");
    const [row] = widgetEntriesToSimple([entry], { ui: {}, chosenWidget: widget, scheduleRender() {} });
    assert.equal(menuEntryDisplayText(row), "Create <col=ff9040>Buy</col> offer", "the right-click menu's row");
    assert.equal(menuEntryDisplayText({ ...row, option: "Buy" }), "Buy", "a renamed option is drawn as renamed");
});

test("an op's number template is filled in", async () => {
    const { deriveMenuEntriesForWidget } = await import("../widgets/menu/utils");
    const { menuEntryDisplayText } = await import("../ui/menu/menuOptionDisplayText");
    const [entry] = deriveMenuEntriesForWidget(op("<int_0=12500>Buy: <int_0:spacer> x Dwarf remains"));
    assert.equal(entry.option, "Buy: 12,500 x Dwarf remains");
    assert.equal(menuEntryDisplayText(entry), "Buy: 12,500 x Dwarf remains");
});

test("a target's template is measured as the text it draws", async () => {
    const { getChooseOptionMenuRect } = await import("../widgets/gl/choose-option");
    const fontLoader: any = () => ({ measure: (text: string) => text.length * 6, maxAscent: 12, maxDescent: 3, ascent: 12 });
    const width = (target: string) => (getChooseOptionMenuRect as any)(fontLoader,
        { open: true, x: 100, y: 100, source: "widgets", entries: [{ option: "Collect all of the", target }] }, 765, 503, 1).w;
    assert.equal(width("<int_0=12500><int_0:spacer> coins"), width("12,500 coins"));
});

test("the mouseover text is drawn with the op's colours", async () => {
    const { minMenuSnapshot } = await import("../rs/cs2/minimenu");
    const { menuEntryDisplayText } = await import("../ui/menu/menuOptionDisplayText");
    const target = { id: "widget:1", menuOptionsCount: 2,
        primaryOption: { option: "View Attack guide", optionText: "View <col=ff981f>Attack</col> guide" } };
    const canvas = { __clicks: { getHoverTarget: () => target }, __ui: { clicks: { getHoverTarget: () => target } } };
    const snapshot = minMenuSnapshot({ renderer: { canvas } });
    assert.equal(snapshot.option, "View Attack guide");
    assert.equal(menuEntryDisplayText(snapshot), "View <col=ff981f>Attack</col> guide");
});
