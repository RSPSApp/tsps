// The sliders in All Settings (interface 134), with the game's own scripts and the client's whole input
// controller. settings_create_slider makes a handle draggable inside 134:18, an empty layer that only the
// onClick of the slider's track lays out. OSRS runs the onClick of every widget under a press, so
// pressing the handle lays it out as well.
import assert from "node:assert/strict";

import { InputManager } from "../game/InputManager";
import { WidgetInputController } from "../game/widgets/WidgetInputController";
import { WidgetInteractionController } from "../game/widgets/WidgetInteractionController";
import { touchDragAt } from "../game/widgets/input/widgetTouchDrag";
import { createScriptEvent } from "../rs/cs2/Cs2Vm";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { collectWidgetsAtPointAcrossRoots } from "../widgets/menu/utils";

const SETTINGS = 134;
const DRAG_AREA = (SETTINGS << 16) | 18;
const CATEGORY_VARBIT = 9656;
const AUDIO = 1;
const DISPLAY = 4;
const SIZE = { width: 765, height: 503 };
const HANDLE = 16;
/** The handle's way along its track, which is 272 wide. */
const TRAVEL = 272 - HANDLE;

const { vm } = createCacheVm();
const manager = vm.context.widgetManager;
const vars = vm.context.varManager;
const errors: string[] = [];
vm.logError = (error: any) => errors.push(String(error?.message ?? error));
// The zoom range viewport_clampfov leaves for the camera zoom slider.
for (const varc of [1338, 1340]) vars.setVarcInt(varc, 128);
for (const varc of [1339, 1341]) vars.setVarcInt(varc, 896);
vm.context.getViewportZoomRange = () => ({ min: 128, max: 896 });
vm.context.playSoundEffect = () => {};
manager.rootInterface = SETTINGS;
manager.resize(SIZE.width, SIZE.height);
manager.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent(createScriptEvent({ args: widget.onLoad, widget }), 200000);
manager.onLoadInvoker = (widget: any) => vm.invokeEventHandler(widget, "onLoad");

const scripts: string[] = [];
/** Where the held handle was after each of its scripts. */
const places: number[] = [];
/** The drag area's place on the canvas at the end of the frame that ran the press. */
let areaPressed: [number, number] | undefined;
const invokeEventHandler = vm.invokeEventHandler.bind(vm);
vm.invokeEventHandler = (widget: any, name: string, context: any) => {
    if (/^on(Click|Op|Drag|DragComplete|Release)$/.test(name)) scripts.push(name);
    const ran = invokeEventHandler(widget, name, context);
    if (interaction.clickedWidget) places.push(interaction.clickedWidget.x);
    return ran;
};

(globalThis as any).document ??= { addEventListener() {}, removeEventListener() {} };
const input: any = new InputManager();
// Wide enough for the window at 1.5 canvas pixels to a layout pixel.
const CANVAS = { width: SIZE.width * 2, height: SIZE.height * 2 };
input.element = { ...CANVAS, getBoundingClientRect: () => ({ left: 0, top: 0, ...CANVAS }) };
let now = 1000;
input.nowMs = () => now;
const interaction: any = new WidgetInteractionController({
    getWidgetManager: () => manager,
    getInputManager: () => input,
    getRendererCanvas: () => undefined,
    getChatRequestsByName: () => new Map(),
});
vm.context.setDragSource = (widget: any) => interaction.pickUp(widget);
const no = new Proxy({}, { get: () => () => false });
const actions: any[] = [];
const deps: any = {
    getInputManager: () => input,
    getWidgetManager: () => manager,
    getWidgetInteraction: () => interaction,
    getVarManager: () => vars,
    getCs2Vm: () => vm,
    getTransmitCycles: () => ({ cycleCntr: Math.floor(now / 20) }),
    getWorldMap: () => no,
    getChatKeyboard: () => no,
    getSpellSelection: () => no,
    getInventory: () => ({ getSelectedSlot: () => null }),
    getCustomInterfaces: () => no,
    getPlayerDesign: () => no,
    handleWidgetAction: (event: any) => actions.push(event),
};
const controller = new WidgetInputController(new Proxy(deps, { get: (t, key) => t[key] ?? (() => undefined) }));

const childrenOf = (w: any) => [...manager.getStaticChildrenByParentUid(w.uid), ...(w.children ?? [])].filter(Boolean);
function* walk(w: any): Generator<any> {
    yield w;
    for (const child of childrenOf(w)) yield* walk(child);
}
const widgets = () => manager.getAllGroupRoots(SETTINGS).flatMap((root: any) => [...walk(root)]);
/** How many canvas pixels a layout pixel is drawn at: 1 on a desktop, more on a phone. */
let scale = 1;
/** What the renderer leaves behind each frame: every widget laid out, with its place on the canvas. */
function draw(): void {
    manager.beginFrame();
    const place = (w: any, x: number, y: number) => {
        manager.ensureLayout(w);
        w._absX = Math.round((x + w.x) * scale);
        w._absY = Math.round((y + w.y) * scale);
        w._absScaleX = w._absScaleY = scale;
        for (const child of childrenOf(w)) place(child, x + w.x - (w.scrollX ?? 0), y + w.y - (w.scrollY ?? 0));
    };
    for (const root of manager.getAllGroupRoots(SETTINGS)) {
        root.__widgetRenderScaleX = root.__widgetRenderScaleY = scale;
        place(root, 0, 0);
    }
}
/** The client reads the input more often than it draws. */
let drawing = true;
function frame(): void {
    input.onFrameStart();
    controller.handleUiInput();
    input.onFrameEnd();
    const area = manager.getWidgetByUid(DRAG_AREA);
    if (scripts.length > 0) areaPressed ??= [area._absX, area._absY];
    if (drawing) draw();
    now += 20;
}
const plain = (text: unknown) => String(text ?? "").replace(/<[^>]*>/g, "");

/** Opens All Settings at a category, as after a click on All Settings, and scrolls to a slider. */
function open(category: number, label: string): any {
    manager.unloadGroup(SETTINGS);
    vars.setVarbit(CATEGORY_VARBIT, category);
    for (const root of manager.getAllGroupRoots(SETTINGS)) manager.triggerOnLoad(root);
    draw();
    const title = widgets().find((w: any) => plain(w.text).startsWith(label));
    assert.ok(title, `${label} is listed`);
    const handle = widgets()
        .filter((w: any) => w.dragRenderArea?.uid === DRAG_AREA && w._absY > title._absY)
        .sort((a: any, b: any) => a._absY - b._absY)[0];
    assert.ok(handle && handle._absY - title._absY < 60 * scale, `${label} has a handle to drag`);
    assert.equal(manager.getWidgetByUid(DRAG_AREA).width, 0, "the drag area is empty until a press");
    return handle;
}

type Pointer = { down(x: number, y: number): void; move(x: number, y: number): void; up(x: number, y: number): void; hold: number };
const mouseEvent = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, buttons: 1, target: input.element, preventDefault() {}, stopPropagation() {} });
const touchEvent = (x: number, y: number, ended = false) => {
    const touches = [{ clientX: x, clientY: y, target: input.element }];
    return { touches: ended ? [] : touches, changedTouches: touches, preventDefault() {} };
};
const mouse: Pointer = {
    down: (x, y) => input.onMouseDown(mouseEvent(x, y)),
    move: (x, y) => input.onMouseMove(mouseEvent(x, y)),
    up: (x, y) => input.onMouseUp(mouseEvent(x, y)),
    hold: 1,
};
// In a list a finger scrolls, and drags what it holds for 200 ms.
const finger: Pointer = {
    down: (x, y) => input.onTouchStart(touchEvent(x, y)),
    move: (x, y) => input.onTouchMove(touchEvent(x, y)),
    up: (x, y) => input.onTouchEnd(touchEvent(x, y, true)),
    hold: 12,
};
input.onCanvasTouchStart = (x: number, y: number) => touchDragAt(hitsAt(x, y), manager);
const hitsAt = (x: number, y: number) => collectWidgetsAtPointAcrossRoots(
    manager.getInputRoots(), x, y, new Map(), (uid) => manager.getStaticChildrenByParentUid(uid), () => [], () => false);

/** Presses the handle `grip` pixels in from its left, moves the pointer `by` layout pixels, and lets go. */
function drag(handle: any, by: number, pointer: Pointer, grip = HANDLE / 2): string[] {
    now += 5000; // a finger's own mouse events are ignored for a while
    scripts.length = actions.length = places.length = 0;
    areaPressed = undefined;
    const x = handle._absX + grip * scale;
    const y = handle._absY + (HANDLE / 2) * scale;
    pointer.down(x, y);
    for (let i = 0; i < pointer.hold; i++) frame();
    for (let step = 1; step <= 4; step++) {
        pointer.move(x + (by * scale * step) / 4, y);
        frame();
    }
    pointer.up(x + by * scale, y);
    for (let i = 0; i < 3; i++) frame();
    assert.equal(interaction.clickedWidget, null, "nothing stays held");
    return [...new Set(scripts)];
}

const zoom = () => [vars.getVarcInt(73), vars.getVarcInt(74)];
const setZoom = (value: number) => { vars.setVarcInt(73, value); vars.setVarcInt(74, value); };
const volume = (varp: number) => ({ read: () => vars.getVarp(varp), set: () => vars.setServerVarp(varp, 50) });
const sliders: [string, number, string, { read: () => any; set: () => void }][] = [
    ["camera zoom", DISPLAY, "Camera zoom distance", { read: () => zoom()[0], set: () => setZoom(512) }],
    ["master volume", AUDIO, "Master volume", volume(3796)],
    ["music", AUDIO, "Music volume", volume(168)],
    ["sound effects", AUDIO, "Sound effects volume", volume(169)],
    ["area sounds", AUDIO, "Area sounds volume", volume(872)],
];
/** A pixel of the track is not a whole step of most values, so the handle can settle a pixel off. */
const near = (actual: number, expected: number, message: string, within = 2) =>
    assert.ok(Math.abs(actual - expected) <= within, `${message}: ${actual}, expected ${expected}`);

for (const [name, category, label, value] of sliders) {
    for (const [with_, pointer, drawnAt] of [["the mouse", mouse, 1], ["the mouse at 1.5", mouse, 1.5], ["a finger", finger, 1], ["a finger at 1.5", finger, 1.5]] as const) {
        scale = drawnAt;
        const what = `${name}, ${with_}`;
        value.set();
        const start = value.read();
        const left = open(category, label).x - TRAVEL / 2;
        for (const by of [60, -100]) {
            const handle = open(category, label);
            const from = handle.x;
            const ran = drag(handle, by, pointer);
            near(handle.x, from + by, `${what}: the first drag after opening moves the handle by ${by}`);
            // A volume track's script puts the handle's edge, not its middle, where it is pressed.
            near(Math.min(...places), Math.min(from, from + by), `${what}: and no further left on the way`, HANDLE / 2);
            near(Math.max(...places), Math.max(from, from + by), `${what}: nor further right`, HANDLE / 2);
            assert.deepEqual(ran, ["onClick", "onDrag", "onDragComplete"], `${what}: the track hears the press`);
            assert.deepEqual(actions, [], `${what}: and its Select does not run`);
            const kept = value.read();
            assert.ok(by > 0 ? kept > start : kept < start, `${what}: ${start} became ${kept}`);
            near(open(category, label).x, handle.x, `${what}: reopened, the handle is where it was left`);
            assert.equal(value.read(), kept, `${what}: opening the window changes nothing`);
        }
        // The pointer can be on its way before the interface is next drawn.
        for (const by of [60, -60]) {
            const handle = open(category, label);
            const from = handle.x;
            drawing = false;
            drag(handle, by, pointer);
            drawing = true;
            draw();
            const area = manager.getWidgetByUid(DRAG_AREA);
            near(areaPressed![0], area._absX, `${what}: the press put the drag area where it is drawn, across`, 1);
            near(areaPressed![1], area._absY, `${what}: and down`, 1);
            near(handle.x, from + by, `${what}: a drag by ${by} that ends before the next draw`);
            near(Math.min(...places), Math.min(from, from + by), `${what}: which goes no further left`, HANDLE / 2);
            near(Math.max(...places), Math.max(from, from + by), `${what}: nor further right`, HANDLE / 2);
        }
        // Held off its middle, then to both ends and past them.
        const handle = open(category, label);
        const from = handle.x;
        drag(handle, 30, pointer, 3);
        near(handle.x, from + 30, `${what}: held by its edge`);
        drag(handle, 400, pointer);
        assert.equal(handle.x, left + TRAVEL, `${what}: stops at the right end`);
        drag(handle, -400, pointer);
        assert.equal(handle.x, left, `${what}: stops at the left end`);
    }
}

scale = 1;

// A press that does not move is no drag: the camera stays where it is.
setZoom(512);
const zoomHandle = open(DISPLAY, "Camera zoom distance");
const resting = zoomHandle.x;
drag(zoomHandle, 0, mouse);
assert.ok(places.length > 0 && [...places, zoomHandle.x].every((x) => Math.abs(x - resting) <= 2), "a click on the handle's middle leaves it there");

// scrollbar_vertical's track picks the handle up by its middle (cc_dragpickup). OSRS picks nothing up while
// something is held, so a press on the handle keeps it where it was gripped.
const list = manager.getWidgetByUid((SETTINGS << 16) | 14);
const [track, thumb] = manager.getWidgetByUid(list.eventHandlers.onScroll.intArgs[0]).children;
/** Holds the mouse still at `y` for a moment; the handle's middle is there after a press on the track. */
const thumbMiddleAfterPress = (y: number) => {
    now += 5000;
    mouse.down(track._absX + 8, y);
    for (let i = 0; i < 4; i++) frame();
    mouse.up(track._absX + 8, y);
    for (let i = 0; i < 3; i++) frame();
    return thumb._absY + thumb.height / 2;
};
const onTrack = thumb._absY + thumb.height + 10;
near(thumbMiddleAfterPress(onTrack), onTrack, "a press on the track brings the handle's middle there");
const scrolled = list.scrollY;
assert.ok(scrolled > 0, "and scrolls the list");
near(thumbMiddleAfterPress(thumb._absY + 5), onTrack, "a press near the handle's top does not move it");
near(list.scrollY, scrolled, "nor the list");

assert.deepEqual(errors, []);
console.log("All Settings sliders drag from the first press: ok");
