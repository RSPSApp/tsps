import assert from "node:assert/strict";
import { test } from "node:test";

import { setCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { WidgetManager } from "../widgets/WidgetManager";
import { CustomInterfaceRuntime } from "../widgets/custom/CustomInterfaceRuntime";
import { deriveRawMenuEntriesForWidget } from "../widgets/menu/utils";

const { createWidgetGroup } = require("../../server/plugins/interface/widgetGroup");
const Teleports = require("../../server/plugins/interface/teleportinterface/Layout.TeleportInterface");
const Grouping = require("../../server/plugins/interface/grouping/Layout.Grouping");
const Admin = require("../../server/plugins/tools/adminpanel/Layout.AdminPanel");
const BotsWindow = require("../../server/plugins/bots/interface/Layout.BotsWindow.Bots");

// A clickable row's options name the row ("Teleport Varrock"), without its label's detail; a
// section title has no options. Widget text is no menu target, so the runtime has to name it.
// (The ::bots window is not here: it fills fixed row widgets from the server, not a custom list;
// its rows are named by the test after the loop.)
const LISTS: Array<[string, any]> = [
    ["teleports", Teleports.buildInterface(["All"])],
    ["grouping", Grouping.buildInterface()],
    ["admin panel", Admin.buildInterface()],
];

for (const [name, definition] of LISTS) {
    test(`${name}: a list row's menu options name the row`, () => {
        const { groupId, list, search, tabs } = definition;
        const base = createWidgetGroup(161);
        const root = base.add(0, -1, { rawWidth: 1000, rawHeight: 800 });
        base.add(16, root, { rawWidth: 1000, rawHeight: 800 });
        setCustomInterface({ groupId: 161, widgets: base.widgets });
        setCustomInterface(definition);
        const wm = new WidgetManager({ getIndex: () => undefined } as any);
        wm.resize(1000, 800);
        wm.setRootInterface(161);
        wm.openSubInterface((161 << 16) | 16, groupId, 0);
        const widget = (component: number) => wm.getWidgetByUid((groupId << 16) | component)!;
        const layout = () => definition.widgets.forEach((w: any) => wm.ensureLayout(wm.getWidgetByUid(w.uid)!));
        layout();
        const runtime = new CustomInterfaceRuntime({
            widgetManager: wm, getCacheSystem: () => undefined, runWidgetScopedClientScript() {}, fetchContent: async () => ({}),
        } as any);
        runtime.onInterfaceOpened(groupId);
        const rows = [
            { id: 1, name: "Cities", header: true },
            { id: 2, name: "Varrock", detail: " (members)" },
            { id: 3, name: "Falador" },
        ];
        [search.dataComponent, ...(search.extraDataComponents ?? [])].forEach((component: number, i: number) =>
            runtime.handleSetText((groupId << 16) | component, JSON.stringify(i === 0 ? rows : [])));
        if (tabs?.layoutComponent !== undefined) {
            runtime.handleSetText((groupId << 16) | tabs.layoutComponent, JSON.stringify({ tabs: [[{ header: "Cities" }, 2, 3]] }));
        }
        runtime.tick();
        layout();

        const labels = Array.from({ length: list.slotCount }, (_, slot) => widget((list.labelStart ?? list.iconStart) + slot));
        const named = (text: string) => labels.find((w) => !w.hidden && String(w.text).includes(text))!;
        const options = (text: string) =>
            deriveRawMenuEntriesForWidget(named(text), false, () => 14).filter((entry) => entry.option !== "Cancel");
        for (const row of ["Varrock", "Falador"]) {
            assert.ok(options(row).length > 0, `${row} has options`);
            for (const entry of options(row)) assert.equal(entry.target, `<col=ff9040>${row}</col>`, `${entry.option} ${row}`);
        }
        assert.deepEqual(options("Cities"), [], "a section title has no options");
        runtime.onInterfaceClosed(groupId);
    });
}

// The ::bots window fills its rows from the server: each shown row's band gets the row's name as
// text, which the runtime keeps as the band's menu target, so Select names the plan it selects.
test("bots window: a row's Select names the plan or run it shows", () => {
    const definition = BotsWindow.buildInterface();
    const K = BotsWindow.COMPONENT;
    const { groupId } = definition;
    const base = createWidgetGroup(161);
    const root = base.add(0, -1, { rawWidth: 1000, rawHeight: 800 });
    base.add(16, root, { rawWidth: 1000, rawHeight: 800 });
    setCustomInterface({ groupId: 161, widgets: base.widgets });
    setCustomInterface(definition);
    const wm = new WidgetManager({ getIndex: () => undefined } as any);
    wm.resize(1000, 800);
    wm.setRootInterface(161);
    wm.openSubInterface((161 << 16) | 16, groupId, 0);
    definition.widgets.forEach((w: any) => wm.ensureLayout(wm.getWidgetByUid(w.uid)!));
    const runtime = new CustomInterfaceRuntime({
        widgetManager: wm, getCacheSystem: () => undefined, runWidgetScopedClientScript() {}, fetchContent: async () => ({}),
    } as any);
    runtime.onInterfaceOpened(groupId);
    const band = (slot: number) => wm.getWidgetByUid((groupId << 16) | K.ROW_BAND[slot])!;
    const options = (slot: number) =>
        deriveRawMenuEntriesForWidget(band(slot), false, () => 14).filter((entry) => entry.option !== "Cancel");
    // What the server's render sends for a shown row: the band unhidden, its text the full name.
    const showRow = (slot: number, name: string) => {
        band(slot).hidden = band(slot).isHidden = false;
        assert.equal(runtime.handleSetText((groupId << 16) | K.ROW_BAND[slot], name), true, "the runtime takes the band's text");
    };
    showRow(1, "Woodcutting solo");
    showRow(2, "<col=ff0000>Fake</col> plan");
    assert.deepEqual(options(1).map((entry) => [entry.option, entry.target]), [["Select", "<col=ff9040>Woodcutting solo</col>"]]);
    assert.equal(band(1).text ?? "", "", "the name is no drawn text");
    // A plan name is the player's own text: its tags are not markup.
    assert.deepEqual(options(2).map((entry) => entry.target), ["<col=ff9040>col=ff0000Fake/col plan</col>"]);
    // A slot past the list (or a section title's) keeps its band hidden: nothing to select.
    assert.equal(band(3).hidden, true);
    runtime.onInterfaceClosed(groupId);
});

// An overlay panel can declare server-filled rows too; its rows are named while a modal is open.
test("overlay targetComponents: a server-filled overlay row is named beside an open modal", () => {
    const groupId = 30190, modalId = 30191;
    const uid = (group: number, component: number) => (group << 16) | component;
    const base = createWidgetGroup(161);
    const root = base.add(0, -1, { rawWidth: 1000, rawHeight: 800 });
    base.add(16, root, { rawWidth: 1000, rawHeight: 800 });
    base.add(17, root, { rawWidth: 1000, rawHeight: 800 });
    setCustomInterface({ groupId: 161, widgets: base.widgets });
    setCustomInterface({ groupId, overlay: true, targetComponents: [1], widgets: [
        { uid: uid(groupId, 0), parentUid: -1, type: 0, rawWidth: 200, rawHeight: 100 },
        { uid: uid(groupId, 1), parentUid: uid(groupId, 0), type: 4, rawWidth: 200, rawHeight: 20,
            flags: 2, actions: ["Select"] },
        { uid: uid(groupId, 2), parentUid: uid(groupId, 0), type: 4, rawWidth: 200, rawHeight: 20, text: "" },
    ] });
    setCustomInterface({ groupId: modalId, targetComponents: [1], widgets: [
        { uid: uid(modalId, 0), parentUid: -1, type: 0, rawWidth: 200, rawHeight: 100 },
        { uid: uid(modalId, 1), parentUid: uid(modalId, 0), type: 4, rawWidth: 200, rawHeight: 20 },
    ] });
    const wm = new WidgetManager({ getIndex: () => undefined } as any);
    wm.resize(1000, 800);
    wm.setRootInterface(161);
    wm.openSubInterface((161 << 16) | 16, groupId, 1);
    wm.openSubInterface((161 << 16) | 17, modalId, 0);
    const runtime = new CustomInterfaceRuntime({
        widgetManager: wm, getCacheSystem: () => undefined, runWidgetScopedClientScript() {}, fetchContent: async () => ({}),
    } as any);
    assert.equal(runtime.onInterfaceOpened(groupId), true);
    assert.equal(runtime.onInterfaceOpened(modalId), true);
    const row = wm.getWidgetByUid(uid(groupId, 1))!;
    assert.equal(runtime.handleSetText(uid(groupId, 1), "Woodcutting solo"), true, "the overlay's declared row is taken");
    assert.equal(row.opBase, "<col=ff9040>Woodcutting solo</col>");
    assert.deepEqual(deriveRawMenuEntriesForWidget(row, false, () => 14).filter((entry) => entry.option !== "Cancel")
        .map((entry) => [entry.option, entry.target]), [["Select", "<col=ff9040>Woodcutting solo</col>"]]);
    assert.equal(runtime.handleSetText(uid(groupId, 1), ""), true);
    assert.equal(row.opBase, "", "empty text clears the target");
    assert.equal(runtime.handleSetText(uid(groupId, 2), "Plain"), false, "an undeclared overlay component is left to the widget");
    runtime.onInterfaceClosed(groupId);
    assert.equal(runtime.handleSetText(uid(groupId, 1), "Closed"), false, "a closed overlay names nothing");
    runtime.onInterfaceClosed(modalId);
});
