import assert from "node:assert/strict";
import { test } from "node:test";

import { setCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { WidgetManager } from "../widgets/WidgetManager";
import { CustomInterfaceRuntime } from "../widgets/custom/CustomInterfaceRuntime";
import { deriveRawMenuEntriesForWidget } from "../widgets/menu/utils";

const { createWidgetGroup } = require("../../server/plugins/interface/widgetGroup");
const Teleports = require("../../server/plugins/interface/teleportinterface/Layout.TeleportInterface");
const Grouping = require("../../server/plugins/interface/grouping/Layout.Grouping");
const Bots = require("../../server/plugins/bots/interface/Layout.Bots.PlayerBots");
const Admin = require("../../server/plugins/tools/adminpanel/Layout.AdminPanel");

// A clickable row's options name the row ("Teleport Varrock"), without its label's detail; a
// section title has no options. Widget text is no menu target, so the runtime has to name it.
const LISTS: Array<[string, any]> = [
    ["teleports", Teleports.buildInterface(["All"])],
    ["grouping", Grouping.buildInterface()],
    ["player bots", Bots.buildBrowserInterface()],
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
