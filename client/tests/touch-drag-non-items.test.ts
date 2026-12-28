import assert from "node:assert/strict";

import { InputManager } from "../game/InputManager";
import { processWidgetDragInput } from "../game/widgets/input/widgetDragInput";
import { processWidgetReleaseInput } from "../game/widgets/input/widgetReleaseInput";
import { cancelTouchDrag, touchDragAt } from "../game/widgets/input/widgetTouchDrag";
import { WidgetInputController } from "../game/widgets/WidgetInputController";
import { WidgetInteractionController } from "../game/widgets/WidgetInteractionController";
import { FLAG_TRANSMIT_OP1 } from "../widgets/WidgetFlags";

const DRAG_DEPTH_1 = 1 << 17;
const GRAPHIC = 5;
const RECTANGLE = 3;

// A window's plain layer, and a list wired to scrollbar_vertical (wheel script 36) with more to show.
const pane = { uid: 1, type: 0, height: 300, scrollHeight: 0, parentUid: -1 };
const list = { uid: 2, type: 0, height: 100, scrollHeight: 400, parentUid: -1, onScroll: [36, 9, 2, 32] };
const hiddenLayer = { uid: 3, type: 0, height: 300, scrollHeight: 0, parentUid: -1, hidden: true };
const layers = new Map<number, any>([pane, list, hiddenLayer].map((w) => [w.uid, w]));
const widgetManager = {
    getWidgetByUid: (uid: number) => layers.get(uid),
    // As the real one, for a dynamic child: the layer it was created in decides.
    isEffectivelyHidden: (uid: number) => layers.get(uid)?.hidden === true,
    getWidgetFlags: (w: any) => w?.flags ?? 0,
    getWidgetOpMask: () => 0,
} as any;
const at = (...hits: any[]) => touchDragAt(hits, widgetManager);
/** A dynamic child of a layer. */
const child = (layer: any, fields: any) => ({ uid: layer.uid, parentUid: layer.uid, type: GRAPHIC, itemId: -1, ...fields });

// The Blood Moon Rises bookcase (962:5): each book is a sprite with IF_SETEVENTS drag depth 1 and a Drag op.
const book = child(pane, { spriteId: 1, flags: DRAG_DEPTH_1 | FLAG_TRANSMIT_OP1, actions: ["Drag"] });
assert.equal(at(pane, book), "afterMove", "a picture the server made draggable drags once the finger moves");
// Settings' volume sliders and a scrollbar's thumb: cc_setdraggable or an onDrag script.
assert.equal(at(pane, child(pane, { onDrag: [3935] })), "afterMove", "so does a slider");
const thumb = child(pane, { isDraggable: true, onDrag: [35] });
assert.equal(at(pane, thumb), "afterMove", "and a scrollbar's thumb");
// A slider among the rows of the All Settings list.
assert.equal(at(list, child(list, { isDraggable: true })), "afterHold", "a swipe over it still scrolls the list");

// Items are as before.
const item = child(pane, { itemId: 385, flags: DRAG_DEPTH_1 });
const bankItem = child(list, { itemId: 995, flags: DRAG_DEPTH_1 });
assert.equal(at(pane, item), true, "an inventory item drags at once");
assert.equal(at(list, bankItem), "afterHold", "a bank item drags after a short hold");

// What a finger must leave alone.
const button = child(pane, { flags: FLAG_TRANSMIT_OP1, actions: ["Close"] });
assert.equal(at(), false, "the world: the camera turns");
assert.equal(at(pane, button), false, "a plain button waits for the tap");
assert.equal(at(pane, thumb, button), false, "a swipe from a button does not press it, whatever it covers");
assert.equal(at(pane, item, button), true, "an item under one still drags, as before");
assert.equal(at(pane, child(hiddenLayer, { isDraggable: true })), false, "nothing hidden drags");
// bankmain_tabicon: "New tab" takes drops, and its dead time of ^max_32bit_int keeps it from being dragged.
const newTab = child(pane, { flags: DRAG_DEPTH_1 | FLAG_TRANSMIT_OP1, actions: ["New tab"], dragThreshold: 0x7fffffff });
assert.equal(at(pane, newTab), false, "a swipe from it does not press it");
// worldmap_init and toplevel_floater_drag_init: eight sprites round the window, which cc_settrans (244) shows on hover.
const fadeIn = { onMouseRepeat: { scriptId: 244, intArgs: [-2147483645, -2147483643, 75, -1] } };
const resizeHandle = child(pane, { isDraggable: true, transparency: 255, eventHandlers: fadeIn });
assert.equal(at(pane, resizeHandle), false, "a finger does not resize a window");
assert.equal(at(pane, { ...resizeHandle, transparency: 75 }), false, "nor one a tap has just faded in");
assert.equal(at(pane, book, resizeHandle), "afterMove", "nor does a handle take the finger from what it covers");
// clan_ranktitles_draw (4311): a title fades in the backing behind it, another child, with the same script.
const title = { onDrag: [4314], eventHandlers: { onMouseRepeat: { scriptId: 244, intArgs: [-2147483645, 265, 200, -1] } } };
assert.equal(at(list, child(list, title)), "afterHold", "a clan rank title is picked up from its list");
assert.equal(at(pane, child(pane, title)), "afterMove", "and where nothing scrolls");
// osm_hotkey_settings_new_draw_actions_list: a row is dragged by an invisible rectangle over it.
assert.equal(at(pane, child(pane, { type: RECTANGLE, isDraggable: true, transparency: 255 })), "afterMove", "a hotkey row drags");
// bolt_pouch_create_entry fades its bolts too: an item drags whatever its hover script.
assert.equal(at(pane, child(pane, { itemId: 9244, isDraggable: true, eventHandlers: fadeIn })), true, "an item is no handle");

// Through InputManager, with the client's own drag and release input. "View all items" (bankmain_tabicon for
// tab 0) and a jigsaw piece have no dead zone or dead time; the other bank tabs have a dead time of 5 cycles.
/** One finger at x, 100 for an InputManager; `ended` once it has left the screen. */
const touchEvent = (input: any, x: number, ended = false) => {
    const touches = [{ clientX: x, clientY: 100, target: input.element }];
    return { touches: ended ? [] : touches, changedTouches: touches, preventDefault() {} };
};
/**
 * Lays a finger on the widget, moves it through `path` (one UI frame each), lifts it, and lists what happened.
 * Then taps the widget with the same client: whatever came before, a tap is a click.
 */
function gesture(fields: any, path: number[]): string[] {
    const widget: any = child(pane, { width: 30, height: 30, x: 85, y: 85, _absX: 85, _absY: 85, ...fields });
    const manager: any = { ...widgetManager, invalidateWidgetRender() {} };
    const input: any = new InputManager();
    input.element = { width: 800, height: 400,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }) };
    input.onCanvasTouchStart = () => at(pane, widget);
    let now = 1000;
    input.nowMs = () => now;
    const interaction: any = new WidgetInteractionController({
        getWidgetManager: () => manager,
        getInputManager: () => input,
        getRendererCanvas: () => undefined,
        getChatRequestsByName: () => new Map(),
    });
    const events: string[] = [];
    const deps: any = {
        getTransmitCycles: () => ({ cycleCntr: now / 20 }),
        getCs2Vm: () => ({ invokeEventHandler: (_w: any, name: string) => events.push(name) }),
        handleWidgetAction: () => events.push("click"),
    };
    const uiFrame = () => {
        input.onFrameStart();
        if (input.mouseWheelDown && !events.includes("camera")) events.push("camera");
        if (input.leftClickX !== -1) {
            // As processWidgetClickInput presses a draggable widget: by the point the finger landed on.
            interaction.clickedWidget = widget;
            interaction.dragClickCycle = deps.getTransmitCycles().cycleCntr;
            interaction.dragClickX = input.leftClickX;
            interaction.dragClickY = input.leftClickY;
            interaction.clickedWidgetX = input.leftClickX - widget._absX;
            interaction.clickedWidgetY = input.leftClickY - widget._absY;
            assert.equal(input.leftClickX, 100, "pressed where the finger landed");
        }
        const frame: any = { input, mx: input.mouseX, my: input.mouseY, allRoots: [], visibleMap: new Map(), getStaticChildren: () => [], getInterfaceParentRoots: () => [] };
        processWidgetDragInput(deps, frame, manager, interaction, input.isDragging());
        processWidgetReleaseInput(deps, frame, manager, interaction, () => ({}) as any, input.isDragging());
        input.onFrameEnd();
        now += 20;
    };
    const finger = (points: number[]) => {
        events.length = 0;
        input.onTouchStart(touchEvent(input, 100));
        uiFrame();
        for (const x of points) {
            input.onTouchMove(touchEvent(input, x));
            uiFrame();
        }
        input.onTouchEnd(touchEvent(input, points.at(-1) ?? 100, true));
        for (let i = 0; i < 4; i++) uiFrame();
        assert.equal(input.isDragging() || interaction.clickedWidget !== null, false, "nothing stays held");
        return [...new Set(events)];
    };
    const happened = finger(path);
    assert.deepEqual(finger([]), ["click"], "a tap afterwards is a click");
    input.touchAdapter.destroy();
    return happened;
}
const piece = { isDraggable: true, actions: ["Rotate"], flags: FLAG_TRANSMIT_OP1, eventHandlers: { onDrag: {}, onDragComplete: {} } };
assert.deepEqual(gesture(piece, []), ["click"], "a tap is a click");
assert.deepEqual(gesture(piece, [101, 106, 110]), ["click"], "a tap that slips a little too");
assert.deepEqual(gesture(piece, [106, 120, 180]), ["onDrag", "onDragComplete"], "a finger that moves drags, and does not click");
assert.deepEqual(gesture({ ...piece, dragThreshold: 5 }, [120, 180]), [], "a swipe quicker than the dead time does nothing");
assert.deepEqual(gesture({ ...piece, dragThreshold: 5 }, [120, 130, 140, 150, 160, 170, 180, 180]), ["onDrag", "onDragComplete"], "a longer one drags");
// A bank item held for 200 ms, then moved and let go within its dead time.
const heldItem = { ...piece, uid: list.uid, parentUid: list.uid, itemId: 995, dragThreshold: 5 };
assert.deepEqual(gesture(heldItem, [...Array(11).fill(100), 120]), ["click"], "an item let go too soon to drag is clicked, as before");

// Through the whole controller, on the desktop layout: the chat (162:57) with its scrollbar's handle in it.
{
    const CHAT_DISPLAY = (162 << 16) | 57;
    const box = { x: 0, y: 0, width: 400, height: 200, isIf3: true };
    const chat: any = { ...box, uid: CHAT_DISPLAY, type: 0, parentUid: -1, itemId: -1 };
    const handle: any = { ...box, uid: CHAT_DISPLAY + 1, type: GRAPHIC, parentUid: CHAT_DISPLAY, itemId: -1, isDraggable: true, eventHandlers: { onDrag: {} } };
    const manager: any = {
        rootInterface: 161,
        interfaceParents: new Map(),
        childRebuildCount: 0,
        scrollCount: 0,
        getInputRoots: () => [chat],
        getStaticChildrenByParentUid: (uid: number) => (uid === chat.uid ? [handle] : []),
        getWidgetByUid: (uid: number) => [chat, handle].find((w) => w.uid === uid),
        isEffectivelyHidden: () => false,
        getWidgetFlags: () => 0,
        getWidgetOpMask: () => 0,
        layoutPendingRebuilds() {},
        invalidateWidgetRender() {},
    };
    const input: any = new InputManager();
    input.element = { width: 800, height: 400, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }) };
    input.onCanvasTouchStart = () => touchDragAt([chat, handle], manager);
    const interaction: any = new WidgetInteractionController({
        getWidgetManager: () => manager,
        getInputManager: () => input,
        getRendererCanvas: () => undefined,
        getChatRequestsByName: () => new Map(),
    });
    const events: string[] = [];
    let cycleCntr = 100;
    const no = new Proxy({}, { get: () => () => false });
    const deps: any = {
        getInputManager: () => input,
        getWidgetManager: () => manager,
        getWidgetInteraction: () => interaction,
        getTransmitCycles: () => ({ cycleCntr }),
        getCs2Vm: () => ({ invokeEventHandler: (_w: any, name: string) => name === "onDrag" && events.push(name) }),
        getWorldMap: () => ({ handleWorldMapDragInput: (_h: any, _x: number, _y: number, press: boolean) => press && events.push("map pressed") && false }),
        getChatKeyboard: () => ({ show: () => events.push("keyboard shown"), hide: () => events.push("keyboard hidden") }),
        getSpellSelection: () => no,
        getInventory: () => ({ getSelectedSlot: () => null }),
        getCustomInterfaces: () => no,
        getPlayerDesign: () => no,
    };
    const controller = new WidgetInputController(new Proxy(deps, { get: (t, key) => t[key] ?? (() => undefined) }));
    const finger = (path: number[]) => {
        events.length = 0;
        const uiFrame = () => {
            input.onFrameStart();
            controller.handleUiInput();
            input.onFrameEnd();
            cycleCntr++;
        };
        input.onTouchStart(touchEvent(input, 100));
        uiFrame();
        for (const x of path) {
            input.onTouchMove(touchEvent(input, x));
            uiFrame();
        }
        input.onTouchEnd(touchEvent(input, path.at(-1) ?? 100, true));
        for (let i = 0; i < 4; i++) uiFrame();
        return [...new Set(events)];
    };
    assert.deepEqual(finger([120, 140, 160]), ["onDrag"], "dragging the chat's scrollbar opens no keyboard and does not press the map");
    assert.deepEqual(finger([]), ["map pressed", "keyboard shown"], "a tap on the chat does");
    input.touchAdapter.destroy();
}

// A second finger or the system ends a drag: a scrollbar finishes where it is, an item goes back.
for (const [what, itemId, finished] of [["a scrollbar's thumb", -1, true], ["an item", 385, false]] as const) {
    const manager: any = { ...widgetManager, invalidateWidgetRender() {} };
    const interaction: any = new WidgetInteractionController({
        getWidgetManager: () => manager,
        getInputManager: () => undefined,
        getRendererCanvas: () => undefined,
        getChatRequestsByName: () => new Map(),
    });
    const runs: any[] = [];
    const vm: any = { invokeEventHandler: (_w: any, name: string, ctx: any) => runs.push([name, ctx.mouseX, ctx.mouseY]) };
    const widget: any = child(pane, { itemId, isDraggable: true, width: 10, height: 10, x: 0, y: 0, _absX: 0, _absY: 0,
        eventHandlers: { onDrag: {}, onDragComplete: {} } });
    const drag = (my: number) => processWidgetDragInput(
        { getTransmitCycles: () => ({ cycleCntr: 100 }), getCs2Vm: () => vm } as any,
        { mx: 5, my, allRoots: [], visibleMap: new Map(), getStaticChildren: () => [], getInterfaceParentRoots: () => [] } as any,
        manager, interaction, true);
    interaction.clickedWidget = widget;
    interaction.clickedWidgetX = interaction.clickedWidgetY = 5;
    interaction.widgetDragDuration = 100;
    drag(65);
    assert.equal(interaction.isDraggingWidget, true, `${what} is being dragged`);
    const last = runs.at(-1);
    cancelTouchDrag(interaction, vm);
    assert.deepEqual(runs.at(-1), finished ? ["onDragComplete", last[1], last[2]] : last, `${what}, taken away`);
    assert.equal(interaction.clickedWidget, null, "and nothing is held any more");
    const count = runs.length;
    interaction.clickedWidget = widget;
    cancelTouchDrag(interaction, vm);
    assert.equal(runs.length, count, "a press that has not become a drag runs nothing");
}

console.log("Touch drag of non-items test passed");
