import assert from "node:assert/strict";

import { InputManager } from "../game/InputManager";
import { processWidgetDragInput } from "../game/widgets/input/widgetDragInput";
import { cancelTouchDrag, touchDragAt } from "../game/widgets/input/widgetTouchDrag";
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
assert.equal(at(pane, book), true, "a picture the server made draggable drags at once");
// Settings' volume sliders and a scrollbar's thumb: cc_setdraggable or an onDrag script.
assert.equal(at(pane, child(pane, { onDrag: [3935] })), true, "a slider drags at once");
const thumb = child(pane, { isDraggable: true, onDrag: [35] });
assert.equal(at(pane, thumb), true, "a scrollbar's thumb drags at once");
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
// worldmap_init and toplevel_floater_drag_init: eight sprites round the window, which cc_settrans (244) shows on hover.
const fadeIn = { onMouseRepeat: { scriptId: 244, intArgs: [-2147483645, -2147483643, 75, -1] } };
const resizeHandle = child(pane, { isDraggable: true, transparency: 255, eventHandlers: fadeIn });
assert.equal(at(pane, resizeHandle), false, "a finger does not resize a window");
assert.equal(at(pane, { ...resizeHandle, transparency: 75 }), false, "nor one a tap has just faded in");
assert.equal(at(pane, book, resizeHandle), true, "nor does a handle take the finger from what it covers");
// osm_hotkey_settings_new_draw_actions_list: a row is dragged by an invisible rectangle over it.
assert.equal(at(pane, child(pane, { type: RECTANGLE, isDraggable: true, transparency: 255 })), true, "a hotkey row drags");
// bolt_pouch_create_entry fades its bolts too: an item drags whatever its hover script.
assert.equal(at(pane, child(pane, { itemId: 9244, isDraggable: true, eventHandlers: fadeIn })), true, "an item is no handle");

// Through InputManager: the finger holds LEFT on the book from the touch until it lifts.
{
    const input: any = new InputManager();
    input.element = { width: 800, height: 400,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }) };
    input.onCanvasTouchStart = () => at(pane, book);
    const event = (x: number, y: number, ended = false) => {
        const touches = [{ clientX: x, clientY: y, target: input.element }];
        return { touches: ended ? [] : touches, changedTouches: touches, preventDefault() {} };
    };
    input.nowMs = () => 1000;
    input.onTouchStart(event(100, 100));
    input.onTouchMove(event(160, 100));
    input.onFrameStart();
    assert.equal(input.isDragging(), true, "the book is held");
    assert.equal(input.clickX, 100, "by the point the finger landed on");
    assert.equal(input.mouseWheelDown, false, "the camera does not turn");
    input.onFrameEnd();
    input.onTouchEnd(event(160, 100, true));
    assert.equal(input.isDragging(), false, "and dropped on release");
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
    cancelTouchDrag(interaction, vm);
    assert.equal(runs.length, count, "a touch that dragged nothing runs nothing");
}

console.log("Touch drag of non-items test passed");
