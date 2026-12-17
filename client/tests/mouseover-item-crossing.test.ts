import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { CLIENT_TOKEN, PluginInjector } from "@runelite/client/plugins/PluginInjector";
import { TooltipManager } from "@runelite/client/ui/overlay/tooltip/TooltipManager";

import { MouseHighlightPlugin } from "../game/plugins/mousehighlight/MouseHighlightPlugin";
import { getTransmitCycles } from "../game/TransmitCycles";
import { WidgetTransmitProcessor } from "../game/widgets/WidgetTransmitProcessor";
import { Inventory } from "../rs/inventory/Inventory";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { FONT_PLAIN_12 } from "../ui/fonts";
import { ClickRegistry } from "../widgets/gl/click-registry";

// The cache's mouseover box (4725) runs before the UI is drawn, and the canvas's __ui pointer is
// written by the draw. Read from there, the box named the item the pointer had just left, and Mouse
// Tooltips, which hides only behind a box with the same text, drew a second tooltip over it.
test("crossing from one inventory item to the next never shows two tooltips", () => {
    const { vm } = createCacheVm();
    const widgets = vm.context.widgetManager;
    widgets.rootInterface = 161;
    widgets.loadGroup(161);
    widgets.getGroup(149);
    const items = [4151, 385, 1333], options = ["Wield", "Eat", "Wield"];
    const bag = new Inventory(28);
    items.forEach((id, slot) => bag.setSlot(slot, id, 1));
    vm.context.inventories = new Map([[93, bag]]);
    vm.run(vm.context.loadScript(6007), [149 << 16, 1], []);
    assert.equal(vm.lastError, null);

    const box = widgets.getWidgetByUid((161 << 16) | 37);
    Object.assign(box, { width: 800, height: 600, rawWidth: 800, rawHeight: 600, onTimer: [4725] });
    widgets.updateTimerWidget(box);
    const clicks = new ClickRegistry();
    const slots = widgets.getWidgetByUid(149 << 16).children;
    options.forEach((option, i) => clicks.register({
        id: `widget:${slots[i].uid}`, widgetUid: slots[i].uid, rect: { x: 560 + i * 42, y: 300, w: 42, h: 36 },
        primaryOption: { option, target: slots[i].opBase }, menuOptionsCount: 5,
    } as any));

    const input = { mouseX: 570, mouseY: 310 }, ui = { ...input };
    const client: any = {
        widgetManager: widgets, varManager: vm.context.varManager, menuOpen: false, inputManager: input,
        renderer: { canvas: { width: 800, height: 600, __ui: ui, __clicks: clicks } }, menuActiveSimpleEntries: [],
    };
    widgets.osrsClient = client;
    const config = new ConfigManager(undefined);
    const plugin = new PluginInjector(config).provide(ConfigManager, config).provide(CLIENT_TOKEN, client)
        .runWith(() => new MouseHighlightPlugin(undefined, new TooltipManager()));

    const queue: any[] = [];
    const processor = new WidgetTransmitProcessor({
        getWidgetManager: () => widgets, getCs2Vm: () => vm, getTransmitCycles,
        queueScriptEvent: (event: any) => queue.push(event), executeScriptListener: () => undefined,
    } as any);
    getTransmitCycles().cycleCntr++;
    processor.processWidgetTimers();
    while (queue.length) vm.runScriptEvent(queue.shift());

    for (const slot of [0, 1, 2, 1, 0]) {
        input.mouseX = 570 + slot * 42;
        // The frame's order: the box's timer, then the draw (which stores the pointer), then overlays.
        processor.runMouseFollowingTimers(input.mouseX, input.mouseY);
        ui.mouseX = input.mouseX;
        const text = box.children.find((w: any) => w?.type === 4 && w.fontId === FONT_PLAIN_12)?.text;
        assert.equal(text, `${options[slot]} ${slots[slot].opBase}`, "the box names the item under the pointer");
        assert.equal(plugin.tooltip(), undefined, "so the plugin adds no second tooltip");
    }
});
