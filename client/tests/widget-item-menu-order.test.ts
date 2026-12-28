// A client plugin orders the menu of an item in any interface, not only the inventory's: the
// left click follows it, as the opened menu does (#10376, Menu Entry Swapper on bank items).
import assert from "node:assert/strict";
import { test } from "node:test";

import { ClientState } from "../game/ClientState";
import { createPrimaryWidgetActionResolver } from "../game/widgets/input/widgetPrimaryAction";
import { applyMenuTransform, setMenuTransform, type MenuTransformContext } from "../ui/menu/menuTransforms";
import { asLeftClickEntry, type SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { deriveMenuEntriesForWidget, transformWidgetMenuEntries } from "../widgets/menu/utils";

const BANK_ITEMS = (12 << 16) | 12;
const whip = {
    uid: BANK_ITEMS, parentUid: BANK_ITEMS, fileId: -1, childIndex: 3, itemId: 4151, name: "Abyssal whip",
    actions: ["Withdraw-1", "Withdraw-5", "Withdraw-10", null, "Withdraw-X", "Withdraw-All", null, null, null, "Examine"],
};
const manager: any = { getWidgetFlags: () => ~1, getWidgetOpMask: () => 0, getWidgetByUid: () => undefined };
const primary = createPrimaryWidgetActionResolver(
    { getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }), getLeftClickOpensMenu: () => false } as any,
    {} as any, manager, {} as any);

ClientState.clearItemSelection();
ClientState.isSpellSelected = false;

/** Runs with a plugin that puts Withdraw-All on top, and returns the menus it was given. */
function withPlugin(run: () => void): MenuTransformContext[] {
    const seen: MenuTransformContext[] = [];
    setMenuTransform((entries, context) => {
        seen.push(context);
        const all = entries.find((e) => e.option === "Withdraw-All");
        return all ? [asLeftClickEntry(all), ...entries.filter((e) => e !== all)] : entries;
    });
    try {
        run();
    } finally {
        setMenuTransform(undefined);
    }
    return seen;
}

test("a bank item's left click is the entry a plugin put on top", () => {
    assert.deepEqual([primary(whip).option, primary(whip).opIndex], ["Withdraw-1", 1], "without a plugin");
    const seen = withPlugin(() => {
        const action = primary(whip);
        assert.deepEqual([action.option, action.opIndex, action.opensMenu], ["Withdraw-All", 6, undefined]);
        assert.equal(deriveMenuEntriesForWidget(whip, false, () => ~1)[0].option, "Withdraw-All", "the hover text too");
    });
    assert.deepEqual(seen[0], { surface: "widget", menu: false, widgetId: BANK_ITEMS, childIndex: 3, itemId: 4151 });
});

test("item id 0 (Dwarf remains) is an item too", () => {
    const remains = { ...whip, itemId: 0, name: "Dwarf remains" };
    const seen = withPlugin(() => assert.equal(primary(remains).option, "Withdraw-All"));
    assert.deepEqual(seen[0], { surface: "widget", menu: false, widgetId: BANK_ITEMS, childIndex: 3, itemId: 0 });
});

test("a component without an item keeps its own left-click order", () => {
    const orb: SimpleMenuEntry[] = [{ option: "Activate" }, { option: "Setup" }];
    const context = { surface: "widget", menu: false, widgetId: (160 << 16) | 19, childIndex: -1, itemId: -1 } as const;
    assert.deepEqual(withPlugin(() => assert.equal(applyMenuTransform(orb, context), orb)), []);
});

test("a worn slot's menu carries the item shown in it", () => {
    const slot = (uid: number, children: unknown[]) =>
        ({ uid, parentUid: -1, itemId: -1, name: "", actions: ["Remove"], children });
    const seenItem = (w: unknown) => {
        const seen = withPlugin(() => { transformWidgetMenuEntries(w, [{ option: "Remove", opIndex: 1 }], true); })[0];
        return seen?.surface === "widget" ? seen.itemId : undefined;
    };
    const shown = [{ itemId: -1 }, { itemId: 1127, hidden: true }, { itemId: 4151 }];
    assert.equal(seenItem(slot((387 << 16) | 18, shown)), 4151, "Worn Equipment");
    assert.equal(seenItem(slot((84 << 16) | 13, shown)), 4151, "Equipment Stats");
    assert.equal(seenItem(slot((387 << 16) | 28, shown)), 4151, "Worn Equipment, quiver ammunition");
    assert.equal(seenItem(slot((84 << 16) | 56, shown)), 4151, "Equipment Stats, quiver ammunition");
    assert.equal(seenItem(slot((387 << 16) | 18, [{ itemId: -1 }])), undefined, "an empty slot");
    assert.equal(seenItem(slot((387 << 16) | 1, shown)), undefined, "a component that is not a worn slot");
});
