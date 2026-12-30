import assert from "node:assert/strict";
import { test } from "node:test";

import { ClientState } from "../game/ClientState";
import { InputManager } from "../game/InputManager";
import { WidgetActionRouter } from "../game/widgets/WidgetActionRouter";
import { WidgetInputController } from "../game/widgets/WidgetInputController";
import { WidgetInteractionController } from "../game/widgets/WidgetInteractionController";
import { encodeClientMessage } from "../network/packet/ClientBinaryEncoder";
import { state } from "../network/serverConnection/state";
import { Opcodes } from "../rs/cs2/Opcodes";
import { createHandlerMap } from "../rs/cs2/handlers";
import { WidgetManager } from "../widgets/WidgetManager";

/**
 * An item click is sent on the release, and an F-key switches the tab the moment it goes down. A
 * press whose item the switch hid was thrown away: a quick Wield, then F1 for the special attack
 * bar, sent no Wield at all (#11357). Natively (handleDrag) a picked-up widget that is no longer
 * drawn runs its saved action at once.
 */
const ROOT = 161, INVENTORY = 149;
const GODSWORD = 11802, KNIVES = 22804, SLOT = 13;

(globalThis as any).document ??= { addEventListener() {}, removeEventListener() {} };

function scene() {
    const manager: any = new WidgetManager({} as never,
        { loadWidgetGroup: () => undefined, unloadGroup() {}, getAvailableGroups: () => [], clearCache: () => undefined } as never);
    const box = { x: 0, y: 0, rawX: 0, rawY: 0, rawWidth: 200, rawHeight: 200, width: 200, height: 200, _absX: 0, _absY: 0, _absWidth: 200, _absHeight: 200 };
    const root: any = { uid: ROOT << 16, groupId: ROOT, fileId: 0, type: 0, isIf3: true, parentUid: -1, children: null, ...box };
    const tab: any = { uid: (ROOT << 16) | 76, groupId: ROOT, fileId: 76, type: 0, isIf3: true, parentUid: root.uid, children: null, hidden: false, ...box };
    const items: any = { uid: INVENTORY << 16, groupId: INVENTORY, fileId: 0, type: 0, isIf3: true, parentUid: -1, children: [], ...box };
    const makeItem = (itemId: number): any => ({
        uid: manager.allocateDynamicUid(INVENTORY), id: items.uid, groupId: INVENTORY, fileId: -1, childIndex: SLOT, type: 5, isIf3: true,
        parentUid: items.uid, itemId, itemQuantity: 1, actions: [undefined, "Wield"], onOp: [1], isDraggable: true, dragThreshold: 5, dragZoneSize: 5,
        ...box, rawWidth: 36, rawHeight: 32, width: 36, height: 32, _absWidth: 36, _absHeight: 32,
    });
    const setItem = (item: any) => {
        for (const old of items.children) if (old) manager.unregisterWidgetTree(old);
        items.children = [];
        items.children[SLOT] = item; // a script's child sits at its child index
        manager.registerWidget(item);
        return item;
    };
    for (const widget of [root, tab, items]) manager.registerWidget(widget);
    manager.rootInterface = ROOT;
    manager.interfaceParents.set(tab.uid, { group: INVENTORY, type: 1 });
    manager.groupToContainerUid.set(INVENTORY, tab.uid);
    manager.loadedGroups[INVENTORY] = true;
    manager.getWidgetFlags = () => (1 << 2) | (1 << 3); // ops 2 and 3 are sent
    manager.getInputRoots = () => [items];
    manager.getStaticChildrenByParentUid = () => [];
    const item = setItem(makeItem(GODSWORD));

    // The same item inside a layer, both made by the ops a script uses.
    const handlers = createHandlerMap();
    const ctx: any = {
        intStack: new Int32Array(16), intStackSize: 0, activeWidget: null, clientRevision: 243, widgetManager: manager,
        setActiveWidget(widget: any) { this.activeWidget = widget; },
    };
    const run = (opcode: number, ...ints: number[]) => {
        for (const value of ints) ctx.intStack[ctx.intStackSize++] = value;
        handlers.get(opcode)!(ctx, 0, null as any);
        return ctx.activeWidget;
    };
    const buildInLayer = (itemId = GODSWORD) => {
        run(Opcodes.CC_DELETEALL, items.uid);
        const layer = Object.assign(run(Opcodes.CC_CREATE, items.uid, 0, 0, 0), box);
        const { uid, id, parentUid, ...look } = makeItem(itemId);
        return { layer, item: Object.assign(run(Opcodes.CC_CREATECHILD, 5, SLOT), look) };
    };

    const input: any = new InputManager();
    input.element = { width: 200, height: 200, contains: () => true, focus() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }) };
    const interaction = new WidgetInteractionController({
        getWidgetManager: () => manager, getInputManager: () => input, getRendererCanvas: () => undefined,
        getChatRequestsByName: () => new Map(),
    });
    const cycles = { cycleCntr: 1 };
    const cs2: any = { invokeEventHandler: () => false, context: { loadScript: () => undefined } };
    const shared: any = {
        getWidgetManager: () => manager, getInputManager: () => input, getWidgetInteraction: () => interaction,
        getCs2Vm: () => cs2, executeScriptListener() {}, getTransmitCycles: () => cycles,
        getCustomInterfaces: () => ({ handleWidgetClick: () => false, rowIdAt: () => undefined, handleWidgetOp() {}, handleWidgetFocus() {} }),
        getPlayerDesign: () => ({ handleWidgetAction: () => false }),
        getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }), getWidgetTargetMask: () => 0,
        getRenderer: () => undefined, getVarManager: () => ({ getVarbit: () => 0, getVarcInt: () => 0 }),
        getWorldMap: () => ({ handleWorldMapDragInput: () => false, updateWorldMapIconHover() {} }),
        getMenuOpen: () => false, getMenuJustClosed: () => false, setMenuJustClosed() {}, getMinimapZoomEnabled: () => false,
        handleTradeWidgetAction: () => false, getTradeState: () => undefined, getPendingInputDialogAction: () => null, getPendingTradeQuantityAction: () => null,
        handleInventorySlotMove() {}, handleWidgetAction: (event: any) => router.handleWidgetAction(event),
    };
    const router = new WidgetActionRouter(shared);
    const controller = new WidgetInputController(shared);

    const sent: string[] = [];
    state.socket = { readyState: 1, send: (bytes: Uint8Array) => sent.push(Buffer.from(bytes).toString("hex")) } as any;
    const mouse = (button: number, x = 5, y = 5) => ({ button, buttons: 0, clientX: x, clientY: y, offsetX: x, offsetY: y,
        shiftKey: false, target: input.element, preventDefault() {}, stopPropagation() {} });
    return {
        item, manager, sent, input, interaction,
        down: () => input.onMouseDown(mouse(0)),
        up: () => input.onMouseUp(mouse(0)),
        move: (x: number, y: number) => input.onMouseMove(mouse(0, x, y)),
        hideTab: () => { tab.hidden = true; },
        showTab: () => { tab.hidden = false; },
        closeInterface: () => manager.closeSubInterface(tab.uid),
        rebuild: (itemId = GODSWORD) => setItem(makeItem(itemId)),
        remove: () => { manager.unregisterWidgetTree(items.children[SLOT]); items.children = []; },
        clear: () => run(Opcodes.CC_DELETEALL, items.uid),
        buildInLayer,
        frame(count = 1) {
            for (let i = 0; i < count; i++) {
                cycles.cycleCntr++;
                input.onFrameStart();
                controller.handleUiInput();
                input.onFrameEnd();
            }
        },
    };
}
/** The one message a click on the godsword sends. */
const WIELD = [Buffer.from(encodeClientMessage({
    type: "inventory_use", payload: { slot: SLOT, itemId: GODSWORD, quantity: 1, option: "Wield" },
})).toString("hex")];

test("release, then the F-key a frame later: one Wield", () => {
    const s = scene();
    s.down(); s.frame(3); s.up(); s.frame(); s.hideTab(); s.frame(3);
    assert.deepEqual(s.sent, WIELD);
});

test("release and F-key inside one frame: the Wield is still sent", () => {
    const s = scene();
    s.down(); s.frame(3); s.up(); s.hideTab(); s.frame(3);
    assert.deepEqual(s.sent, WIELD);
});

test("F-key while the button is down: the Wield is sent at once, and not again on the release", () => {
    const s = scene();
    s.down(); s.frame(3); s.hideTab(); s.frame();
    assert.deepEqual(s.sent, WIELD, "sent before the button lifts");
    assert.equal(s.interaction.clickedWidget, null, "nothing stays picked up");
    s.frame(2); s.up(); s.frame(2);
    assert.deepEqual(s.sent, WIELD);
});

test("back to the tab with the button still down: still one Wield", () => {
    const s = scene();
    s.down(); s.frame(3); s.hideTab(); s.frame(); s.showTab(); s.frame(2); s.up(); s.frame(2);
    assert.deepEqual(s.sent, WIELD);
});

test("an item already being dragged when its tab goes is not clicked", () => {
    const s = scene();
    s.down(); s.frame(2); s.move(60, 60); s.frame(10);
    assert.equal(s.interaction.isDraggingWidget, true);
    s.hideTab(); s.frame(); s.up(); s.frame(2);
    assert.deepEqual(s.sent, []);
});

test("a rebuilt slot is found again, and the item pressed is the one named", () => {
    const s = scene();
    s.down(); s.frame(3); s.rebuild(KNIVES); s.frame(); s.up(); s.frame(2);
    assert.deepEqual(s.sent, WIELD, "the server refuses it when the slot holds something else by now");
});

test("a slot rebuilt together with the layer it is in is found again; without a new one nothing is sent", () => {
    const s = scene();
    const before = s.buildInLayer();
    s.down(); s.frame(3);
    assert.equal(s.interaction.clickedWidget, before.item, "the nested item is picked up");
    const after = s.buildInLayer(KNIVES);
    assert.notEqual(after.layer.uid, before.layer.uid, "the layer is a new one");
    s.frame(); s.up(); s.frame(2);
    assert.deepEqual(s.sent, WIELD);
    const gone = scene();
    gone.buildInLayer();
    gone.down(); gone.frame(3); gone.clear(); gone.frame(); gone.up(); gone.frame(2);
    assert.deepEqual(gone.sent, []);
});

test("a left-click Use, which has no op number, still selects the item", () => {
    const s = scene();
    Object.assign(s.item, { actions: undefined, onOp: undefined, targetVerb: "Use" });
    s.down(); s.frame(3); s.up(); s.hideTab(); s.frame(3);
    assert.deepEqual([ClientState.isItemSelected, ClientState.selectedItemSlot, ClientState.selectedItemId], [1, SLOT, GODSWORD]);
    ClientState.isItemSelected = 0;
    ClientState.isSpellSelected = false;
    assert.deepEqual(s.sent, []);
});

test("a widget with nothing to click, as a scrollbar's handle, sends nothing", () => {
    const s = scene();
    Object.assign(s.item, { actions: undefined, onOp: undefined, itemId: -1 });
    s.manager.getWidgetFlags = () => 0;
    s.down(); s.frame(3);
    assert.equal(s.interaction.clickedWidget, s.item, "picked up");
    s.hideTab(); s.frame(); s.up(); s.frame(2);
    assert.deepEqual(s.sent, []);
});

test("a swipe that began on something other than an item is not a click", () => {
    const swipe = (itemId: number) => {
        const s = scene();
        s.item.itemId = itemId;
        s.down(); s.frame(2);
        s.input.isTouch = true; s.input.touchPressMoved = true;
        s.hideTab(); s.frame();
        return s.sent.length;
    };
    assert.equal(swipe(-1), 0);
    assert.equal(swipe(GODSWORD), 1);
});

test("an emptied inventory slot, which stays but hidden, sends the item pressed", () => {
    const s = scene();
    s.down(); s.frame(3);
    Object.assign(s.item, { itemId: 6512, hidden: true }); // what script 6009 leaves of an empty slot
    s.frame(); s.up(); s.frame(2);
    assert.deepEqual(s.sent, WIELD, "as natively; the server refuses it, as the slot no longer holds the item");
});

test("nothing is sent once the widget or its interface is gone", () => {
    const gone = scene();
    gone.down(); gone.frame(3); gone.remove(); gone.frame(); gone.up(); gone.frame(2);
    assert.deepEqual(gone.sent, []);
    const closed = scene();
    closed.down(); closed.frame(3); closed.closeInterface(); closed.frame(); closed.up(); closed.frame(2);
    assert.deepEqual(closed.sent, []);
});
