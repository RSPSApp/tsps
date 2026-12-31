import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { Inventory } from "../rs/inventory/Inventory";
import { createScriptEvent } from "../rs/cs2/Cs2Vm";
import { registerClientOps } from "../rs/cs2/handlers/ClientOps";
import type { HandlerMap } from "../rs/cs2/handlers/HandlerTypes";
import { Opcodes } from "../rs/cs2/Opcodes";
import { createPrimaryWidgetActionResolver } from "../game/widgets/input/widgetPrimaryAction";
import { buildWidgetActionPayload } from "../game/widgets/widgetActionPayload";
import { ClientState } from "../game/ClientState";

const MOBILE_ROOT = 601;
const INVENTORY = 149;
const OVERLAY_UID = (MOBILE_ROOT << 16) | 112;
const INVENTORY_PANE = (MOBILE_ROOT << 16) | 119;
const DISPLAY_ENUM = 1745;
const INVENTORY_TAB = 3;

const { vm } = createCacheVm();
const manager = vm.context.widgetManager;
const vars = vm.context.varManager;
const client: any = { settings: { tapToDrop: false } };
(manager as any).osrsClient = client;
manager.resize(844, 390);
manager.onLoadListener = (_id: number, widget: any) => {
    if (Array.isArray(widget?.onLoad)) vm.runScriptEvent(createScriptEvent({ args: widget.onLoad, widget }), 200000);
};
manager.onLoadInvoker = (widget: any) => vm.invokeEventHandler(widget, "onLoad");

const inventory = new Inventory(28);
inventory.setSlot(0, 385, 1); // default shift action: Drop
inventory.setSlot(1, 5509, 1); // explicit shift action: Check
inventory.setSlot(2, 12791, 1); // Destroy is deliberately not a shift action
inventory.setSlot(3, 12019, 1); // coal bag shift action: Empty
vm.context.inventories = new Map([[93, inventory]]);

const handlers: HandlerMap = new Map();
registerClientOps(handlers);
const primary = createPrimaryWidgetActionResolver({ getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }) } as any, {} as any, manager as any, {} as any);

const overlayHidden = () => manager.getWidgetByUid(OVERLAY_UID)?.isHidden === true;
const items = () => manager.getWidgetByUid(INVENTORY << 16)?.children ?? [];
const run = (scriptId: number, ints: number[] = []) => {
    vm.runScriptEvent(createScriptEvent({ args: [scriptId, ...ints] }), 200000);
    assert.equal(vm.lastError, null);
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// Drive the production follow-up after 876, not cache script 2359 by itself.
const osrsSource = ts.createSourceFile(
    "OsrsClient.ts",
    fs.readFileSync(path.resolve(__dirname, "../game/OsrsClient.ts"), "utf8"),
    ts.ScriptTarget.Latest,
    true,
);
let tapRefresh = "";
let runWithInts = "";
let runWhenReady = "";
const findRefresh = (node: ts.Node) => {
    if (ts.isMethodDeclaration(node) && node.name.getText(osrsSource) === "scheduleMobileTapToDropRefresh") {
        tapRefresh = node.getText(osrsSource).replace(/^private\s+/, "");
    }
    if (ts.isMethodDeclaration(node) && node.name.getText(osrsSource) === "runClientScriptWithInts") {
        runWithInts = node.getText(osrsSource);
    }
    if (ts.isMethodDeclaration(node) && node.name.getText(osrsSource) === "runClientScriptWhenReady") {
        runWhenReady = node.getText(osrsSource);
    }
    ts.forEachChild(node, findRefresh);
};
findRefresh(osrsSource);
assert.ok(tapRefresh, "OsrsClient still schedules the tap-to-drop refresh");
assert.ok(runWithInts, "OsrsClient still runs cache scripts by id");
assert.ok(runWhenReady, "OsrsClient still waits for a streaming cache script");
const refreshProto = new Function(
    "MOBILE_ROOT_INTERFACE_ID",
    "SCRIPT_MOBILE_TAP_TO_DROP_REFRESH",
    ts.transpileModule(
        "class Methods {" + tapRefresh + "\n" + runWithInts + "\n" + runWhenReady + "}; return Methods.prototype;",
        {
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
        },
    ).outputText,
)(MOBILE_ROOT, 2359);
Object.setPrototypeOf(client, refreshProto);
Object.assign(client, {
    widgetManager: manager,
    cs2Vm: vm,
    mobileTapToDropRefreshQueued: false,
    clientScripts: {
        loadWithRetry: async (id: number) => vm.context.loadScript(id),
    },
});
const refreshTapToDrop = async () => {
    client.scheduleMobileTapToDropRefresh();
    await settle();
};

async function main() {
try {
    assert.equal(ClientState.isShiftPressed(), false);

    // Existing native path: 7431 publishes tap state, 6007/6012 remap inventory ops.
    manager.rootInterface = MOBILE_ROOT;
    manager.getGroup(INVENTORY);
    for (const enabled of [0, 1, 0, 1]) {
        vars.setVarbit(16111, enabled);
        vm.runScriptEvent(createScriptEvent({ args: [7431] }), 200000);
        assert.equal(vm.lastError, null);
        assert.equal(client.settings.tapToDrop, enabled === 1, "native mobile settings refresh publishes tap state");
        const output: number[] = [];
        handlers.get(Opcodes.GETTAPTODROP)!({ widgetManager: manager, pushInt: (n: number) => output.push(n) } as any, 0 as any);
        assert.deepEqual(output, [enabled], "GET reads the canonical state written by SET");
        vm.run(vm.context.loadScript(6007), [INVENTORY << 16, 1], []);
        for (const widget of manager.getWidgetByUid(INVENTORY << 16).children.slice(0, 3)) {
            vm.activeWidget = widget;
            vm.run(vm.context.loadScript(6012), [widget.itemId, 0], []);
        }
        assert.equal(vm.lastError, null);
        const built = items();
        assert.equal(built[0].actions[enabled ? 0 : 1], enabled ? "Drop" : "Eat", "normal touch needs no physical Shift");
        assert.equal(built[1].actions[enabled ? 0 : 1], enabled ? "Check" : "Fill", "custom shift action is respected");
        assert.equal(built[2].actions[1], "Open", "Destroy-only item keeps its ordinary action");
        assert.ok(built[0].actions.includes("Eat"), "normal menu keeps Eat available");
        assert.ok(built[0].actions.includes("Drop"));
        const action = primary(built[0]);
        assert.equal(action.option, enabled ? "Drop" : "Eat");
        assert.equal(action.opIndex, enabled ? 1 : 2);
        const payload = buildWidgetActionPayload(manager, { widget: built[0], ...action, source: "primary" });
        assert.equal(payload.itemId, 385);
        assert.equal(payload.slot, 0);
        assert.equal(payload.option, enabled ? "Drop" : "Eat");
    }

    // Live mobile login: restore 16111, open toplevel 601 with inventory tab 3, mount 149, run 876.
    vars.setVarbit(16111, 1);
    vars.setVarcInt(171, INVENTORY_TAB);
    manager.setRootInterface(MOBILE_ROOT);
    manager.openSubInterface(INVENTORY_PANE, INVENTORY, 1);
    run(876, [0, 0]);
    assert.equal(client.settings.tapToDrop, true, "login script 876 publishes tap-to-drop from varbit 16111");
    assert.equal(vars.getVarcInt(171), -1, "login script 876 closes the side tab");
    assert.equal(overlayHidden(), false, "876 does not hide the overlay that toplevel onLoad showed");
    await refreshTapToDrop();
    assert.equal(overlayHidden(), true, "refresh after 876 hides the overlay while the inventory tab is closed");
    vm.run(vm.context.loadScript(914), [1, DISPLAY_ENUM, INVENTORY_TAB], []);
    assert.equal(vm.lastError, null);
    assert.equal(vars.getVarcInt(171), INVENTORY_TAB);
    assert.equal(overlayHidden(), false, "opening the inventory tab shows the red overlay while tap-to-drop is on");
    assert.equal(items()[0].actions[0], "Drop");
    assert.equal(items()[1].actions[0], "Check", "small pouch tap uses Check, the cache shift action");
    assert.equal(items()[2].actions[1], "Open", "rune pouch keeps Open rather than Destroy");
    assert.equal(items()[3].actions[0], "Empty", "coal bag tap empties into the inventory");
    assert.ok(items()[0].actions.includes("Eat"), "long-press menu still offers Eat");
    assert.ok(items()[0].actions.includes("Drop"), "long-press menu still offers Drop");

    // Mid-session All Settings row 413 and the tap-to-drop hotkey share script 7450 / 2359.
    run(3965, [413]);
    assert.equal(vars.getVarbit(16111), 0);
    assert.equal(client.settings.tapToDrop, false, "All Settings toggle updates tap-to-drop without a relog");
    assert.equal(overlayHidden(), true, "All Settings toggle hides the red overlay");
    assert.equal(items()[0].actions[1], "Eat");
    assert.notEqual(items()[0].actions[0], "Drop");
    run(7434);
    assert.equal(vars.getVarbit(16111), 1);
    assert.equal(client.settings.tapToDrop, true, "hotkey toggle uses the same SETTAPTODROP path");
    assert.equal(overlayHidden(), false);
    assert.equal(items()[0].actions[0], "Drop");
    assert.equal(items()[3].actions[0], "Empty");

    // Relog restore that arrives after 876: the varbit alone is not enough until 2359 runs.
    vars.setVarbit(16111, 0);
    await refreshTapToDrop();
    vars.setVarbit(16111, 1);
    assert.equal(client.settings.tapToDrop, false, "a late varbit 16111 does not itself rewrite SETTAPTODROP");
    assert.equal(overlayHidden(), true);
    await refreshTapToDrop();
    assert.equal(client.settings.tapToDrop, true, "refresh after a late varbit restore publishes tap-to-drop");
    assert.equal(items()[0].actions[0], "Drop", "inventory primary action follows the restored varbit");
    assert.equal(overlayHidden(), false, "inventory tab highlight follows the restored varbit");

    // A missing 2359 lookup must retry once the script streams in.
    assert.equal(overlayHidden(), false, "the inventory overlay is visible before the delayed refresh");
    vars.setVarbit(16111, 0);
    const realLoad = vm.context.loadScript.bind(vm.context);
    let misses = 1;
    vm.context.loadScript = (id: number) => {
        if ((id | 0) === 2359 && misses > 0) {
            misses--;
            return null;
        }
        return realLoad(id);
    };
    client.clientScripts.loadWithRetry = async (id: number) => {
        await settle();
        return realLoad(id);
    };
    client.scheduleMobileTapToDropRefresh();
    await settle();
    assert.equal(overlayHidden(), false, "a missing 2359 lookup leaves the overlay until the script streams in");
    await settle();
    await settle();
    assert.equal(overlayHidden(), true, "the retried tap-to-drop refresh hides the overlay after 2359 loads");
    vm.context.loadScript = realLoad;

    manager.rootInterface = 161;
    vm.runScriptEvent(createScriptEvent({ args: [7431] }), 200000);
    assert.equal(client.settings.tapToDrop, false, "desktop refresh does not retain mobile tap mode");
    assert.equal(ClientState.isShiftPressed(), false);
} finally {
    ClientState.shiftClickDrop = false;
}
console.log("native tap-to-drop setting, item exceptions, highlight, restore, and action dispatch passed");
}
main().catch((error) => {
    console.error(error);
    process.exit(1);
});
