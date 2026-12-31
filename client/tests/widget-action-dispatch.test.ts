import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildWidgetActionPayload } from "../game/widgets/widgetActionPayload";
import { widgetEntriesToSimple } from "../ui/menu/MenuBridge";
import { setMenuEventHooks } from "../ui/menu/menuEvents";
import { deriveMenuEntriesForWidget } from "../widgets/menu/utils";

async function main() {
    (globalThis as any).self = globalThis;
    require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".png", ".jpg", ".webp"]) require.extensions[extension] = (module, file) => { module.exports = file; };
    const { OsrsClient } = await import("../game/OsrsClient");
    const parent = { uid: (12 << 16) | 13, groupId: 12, fileId: 13 };
    const child = { uid: (12 << 16) | 0x8000, parentUid: parent.uid, groupId: 12,
        fileId: -1, childIndex: 4, itemId: 4151, actions: ["Withdraw-1"] };
    let native: any;
    const manager: any = { getWidgetByUid: () => parent, getWidgetFlags: (w: any) => w.flags ?? 0 };
    const client: any = { widgetManager: manager, handleNativeWidgetAction: (event: any) => { native = event; } };
    const click = (event: any) => { native = undefined; OsrsClient.prototype.handleWidgetAction.call(client, event); };
    for (const option of [undefined, "Script-only button"]) {
        click({ widget: child, option });
        assert.equal(native.widget, child, "native plugins see the original CC_CREATE child");
        assert.equal(native.opIndex, undefined, "the router retains its op-1 fallback");
        assert.equal(buildWidgetActionPayload(manager, native)?.opId, undefined);
    }
    click({ widget: child, option: "Withdraw-1" });
    assert.equal(native.opIndex, 1);
    assert.equal(native.slot, 4);
    assert.equal(native.itemId, 4151);
    const payload = buildWidgetActionPayload(manager, native)!;
    assert.equal(payload.widgetId, parent.uid);
    assert.equal(payload.slot, 4);
    click({ widget: { ...child, targetVerb: "Use" }, option: "Use" });
    assert.equal(native.opIndex, 0, "an explicit target verb keeps op zero");
    click({ widget: child, opIndex: 7 });
    assert.equal(native.opIndex, 7);
    const dispose = setMenuEventHooks({ build: entries => entries, opened: entries => entries,
        shouldOpen: open => open, click: () => true });
    try { click({ widget: child }); assert.equal(native, undefined, "consumed clicks stop native dispatch"); }
    finally { dispose(); }
    console.log("Widget dispatch preserves implicit ops, dynamic children, target verbs and cancellation");

    // With no hovered target, the menu keeps the graphic hit at the saved click position.
    const calls: number[][] = [];
    const jsListeners = { onOp: ({ widget, opIndex }: any) => calls.push([widget.uid, opIndex]) };
    const layer = { ...parent, actions: ["View guide"], jsListeners };
    const graphic = { ...child, type: 5, itemId: -1, actions: [] };
    const menuClient = Object.assign(Object.create(OsrsClient.prototype), {
        widgetManager: { ...manager, getWidgetByUid: (uid: number) => uid === layer.uid ? layer : undefined },
        clientPlugins: { handleWidgetAction: () => false },
        widgetActionRouter: { handleWidgetAction: (event: any) => { native = event; } },
    });
    const choose = (hit: any) => {
        const entries = deriveMenuEntriesForWidget(hit, false, manager.getWidgetFlags, menuClient.widgetManager.getWidgetByUid);
        const [op] = widgetEntriesToSimple(entries, {
            chosenWidget: hit, scheduleRender() {}, ui: { onWidgetAction: (event: any) => menuClient.handleWidgetAction(event) },
        });
        op.onClick!();
    };
    native = undefined;
    choose(graphic);
    choose({ ...graphic, actions: [null, "Inspect icon"], jsListeners });
    assert.deepEqual(calls, [[layer.uid, 1], [graphic.uid, 2]]);
    assert.equal(native, undefined, "a handled menu op never reaches the packet router");
    choose({ ...child, flags: 2 });
    assert.equal(native.widget.uid, child.uid);
    assert.equal(buildWidgetActionPayload(manager, native)?.slot, 4);

    // An IF1 close button closes the open modal the way Esc does: one IF_CLOSE, never a button click.
    const { handleWidgetActionCloseButton, handleWidgetActionTargeting } = await import("../game/widgets/widgetActionHandlers");
    const { getPacketWriter, ClientPacket } = await import("../network/packet");
    const writer = getPacketWriter();
    const addNode = writer.addNode;
    const sent: number[] = [];
    writer.addNode = (node: any) => { sent.push(node.packetType); };
    try {
        let deferred = 0;
        const deps: any = {
            getWidgetManager: () => ({ interfaceParents: new Map([[(161 << 16) | 16, { type: 0, group: 409 }]]) }),
            getCs2Vm: () => ({ deferIfClose: () => { deferred++; } }),
        };
        const closeButton = { uid: (409 << 16) | 11, groupId: 409, fileId: 11, isIf3: false, buttonType: 3, actions: ["Close"] };
        assert.equal(handleWidgetActionCloseButton(deps, { widget: closeButton, option: "Close" } as any), true);
        assert.deepEqual(sent, [ClientPacket.IF_CLOSE], "the X sends IF_CLOSE");
        assert.equal(deferred, 1, "the client runs its own close");
        sent.length = 0;
        for (const widget of [{ ...closeButton, buttonType: 4 }, { ...closeButton, isIf3: true }]) {
            assert.equal(handleWidgetActionCloseButton(deps, { widget } as any), false, "only IF1 buttonType 3 closes");
        }
        assert.deepEqual(sent, []);

        const spell = {
            uid: (218 << 16) | 5, groupId: 218, fileId: 5,
            name: "League Home Teleport", targetVerb: "Cast", spriteId: 1,
            actions: ["Cast", "Yama", "Civitas"],
        };
        const spellDeps: any = { getWidgetTargetMask: () => 0 };
        for (const [option, opIndex, packet] of [
            ["Cast", 1, ClientPacket.IF_BUTTON1],
            ["Yama", 2, ClientPacket.IF_BUTTON2],
            ["Civitas", 3, ClientPacket.IF_BUTTON3],
            ["Yama", undefined, ClientPacket.IF_BUTTON2],
            [undefined, undefined, ClientPacket.IF_BUTTON1],
        ] as const) {
            sent.length = 0;
            assert.equal(handleWidgetActionTargeting(spellDeps, { widget: spell, option, opIndex }, 218, 5), true);
            assert.deepEqual(sent, [packet], `the self-cast spell keeps ${option ?? "the primary cast"}`);
        }
    } finally {
        writer.addNode = addNode;
    }
    console.log("IF1 close buttons close the open modal");
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
