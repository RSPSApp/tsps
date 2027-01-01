import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { GameState } from "@runelite/api/GameState";
import { KeyCode } from "@runelite/api/KeyCode";
import { InputEvent } from "@runelite/awt/InputEvent";
import { KeyEvent } from "@runelite/awt/KeyEvent";
import { MouseEvent as GameMouseEvent, type MouseWheelEvent } from "@runelite/awt/MouseEvent";
import { Keybind, ModifierlessKeybind } from "@runelite/client/config/Keybind";
import type { KeyListener } from "@runelite/client/input/KeyListener";
import { KeyManager } from "@runelite/client/input/KeyManager";
import { MouseAdapter } from "@runelite/client/input/MouseAdapter";
import { MouseManager } from "@runelite/client/input/MouseManager";
import { HotkeyListener } from "@runelite/client/util/HotkeyListener";
import { InputManager } from "../game/InputManager";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { InputSource } from "../runelite/impl/InputSource";

// Plugins' key and mouse listeners over the client's own InputManager.

let input: InputManager, keys: KeyManager, mouse: MouseManager, api: ClientImpl, state: GameState, canvas: any;
/** The document's listeners, and the canvas's. */
let onDocument: Map<string, Set<(event: any) => void>>, onCanvas: Map<string, (event: any) => void>;

beforeEach(() => {
    onDocument = new Map();
    onCanvas = new Map();
    (globalThis as any).window = { addEventListener() {}, removeEventListener() {} };
    (globalThis as any).document = {
        addEventListener: (type: string, listener: () => void) => void onDocument.set(type, (onDocument.get(type) ?? new Set()).add(listener)),
        removeEventListener: (type: string, listener: () => void) => void onDocument.get(type)?.delete(listener),
    };
    // Shown at half its size, 10 pixels into the page.
    canvas = {
        width: 800, height: 600, getBoundingClientRect: () => ({ left: 10, top: 10, width: 400, height: 300 }), contains: (target: unknown) => target === canvas,
        addEventListener: (type: string, listener: () => void) => void onCanvas.set(type, listener), removeEventListener() {},
    };
    state = GameState.LOGGED_IN;
    input = new InputManager();
    input.init(canvas);
    keys = new KeyManager({ getGameState: () => state });
    mouse = new MouseManager();
    new InputSource(input, keys, mouse);
    api = new ClientImpl({ inputManager: input } as never);
});

type Held = { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; repeat?: boolean };
/** A key goes down as in the client: plugins first, then what is left goes to the canvas. */
function down(key: string, keyCode: number, held: Held = {}) {
    const event: any = { key, keyCode, code: `Key${key}`, target: canvas, preventDefault: () => (event.prevented = true), ...held };
    const left = input.offerKey(event);
    if (left !== "nothing") onCanvas.get("keydown")!(event);
    return left;
}
const up = (key: string, keyCode: number, held: Held = {}) =>
    onCanvas.get("keyup")!({ key, keyCode, code: `Key${key}`, target: canvas, preventDefault() {}, ...held });
/** What the game's scripts get: the typed characters and the other keys' codes. */
const typed = () => input.keyEvents.splice(0).map(({ keyTyped, keyPressed }) => (keyPressed ? String.fromCharCode(keyPressed) : keyTyped));

function log(more: KeyListener = {}): { rows: string[]; listener: KeyListener } {
    const rows: string[] = [];
    const row = (name: string) => (event: KeyEvent) => {
        rows.push(`${name} ${event.getKeyCode()} ${JSON.stringify(event.getKeyChar())}`);
    };
    return { rows, listener: { keyPressed: row("pressed"), keyTyped: row("typed"), keyReleased: row("released"), ...more } };
}

test("a key listener hears a key before the game, which still gets it", () => {
    const { rows, listener } = log();
    down("a", 65);
    assert.deepEqual(typed(), ["a"]);
    keys.registerKeyListener(listener);
    keys.registerKeyListener(listener);
    down("a", 65);
    up("a", 65);
    down("Enter", 13);
    down("F5", 116);
    assert.deepEqual(rows, ['pressed 65 "a"', 'typed 0 "a"', 'released 65 "a"', 'pressed 13 "\\n"', 'typed 0 "\\n"', `pressed 116 ${JSON.stringify(KeyEvent.CHAR_UNDEFINED)}`]);
    assert.deepEqual(typed(), ["a", KeyCode.KC_ENTER, KeyCode.KC_F5]);
    keys.unregisterKeyListener(listener);
    rows.length = 0;
    down("b", 66);
    assert.deepEqual([rows, typed()], [[], ["b"]]);
    input.offerKey({ key: "x", keyCode: 88, target: {} } as never);
    keys.registerKeyListener(listener);
    assert.equal(input.offerKey({ key: "x", keyCode: 88, target: {} } as never), "all");
    assert.deepEqual(rows, [], "typed in a text field beside the game");
});

test("consuming the key, its character or both keeps that from the game", () => {
    let consume: (keyof KeyListener)[] = [];
    const take = (name: keyof KeyListener) => (event: KeyEvent) => consume.includes(name) && event.consume();
    keys.registerKeyListener({ keyPressed: take("keyPressed"), keyTyped: take("keyTyped"), keyReleased: take("keyReleased") });
    const press = (...args: [key: string, keyCode: number]) => {
        const left = down(...args), held = input.isKeyHeld(args[0] === " " ? KeyCode.KC_SPACE : KeyCode.KC_W);
        const result = [left, typed(), held, input.isKeyDown(`Key${args[0]}`)];
        up(...args);
        return result;
    };
    assert.deepEqual(press("w", 87), ["all", ["w"], true, true]);
    consume = ["keyPressed", "keyTyped"];
    assert.deepEqual(press("w", 87), ["nothing", [], false, false]);
    consume = ["keyPressed"];
    assert.deepEqual(press("w", 87), ["character", ["w"], false, false], "Java types a consumed key's character");
    assert.deepEqual(press(" ", 32), ["character", [" "], false, false]);
    assert.equal(down("Enter", 13), "nothing", "the game doesn't type an Enter");
    const { rows, listener } = log({ keyPressed: undefined });
    keys.registerKeyListener(listener);
    assert.equal(down("x", 88, { ctrlKey: true }), "nothing");
    assert.deepEqual(rows, [], "Ctrl+X types no character");
    down("@", 50, { ctrlKey: true, altKey: true });
    assert.deepEqual(rows.splice(0), ['typed 0 "@"'], "AltGr does");
    keys.unregisterKeyListener(listener);
    input.keyEvents.length = 0;
    consume = ["keyTyped"];
    assert.deepEqual(press("w", 87), ["key", [], true, true]);
    assert.deepEqual(press(" ", 32), ["key", [KeyCode.KC_SPACE], true, true]);

    consume = ["keyReleased"];
    const released: string[] = [];
    input.addKeyHandler({ onKeyUp: (event) => (released.push(event.key), false) });
    press("w", 87);
    assert.deepEqual([released, input.isKeyHeld(KeyCode.KC_W)], [[], false], "a consumed release doesn't leave the key held");
});

test("a consumed key still counts as activity and as Shift", () => {
    keys.registerKeyListener({ keyPressed: (event) => event.consume(), keyTyped: (event) => event.consume() });
    input.idleTime = 500;
    assert.equal(down("Shift", 16, { shiftKey: true }), "nothing");
    assert.deepEqual([input.idleTime, api.isKeyPressed(KeyCode.KC_SHIFT)], [0, true]);
    up("Shift", 16);
    assert.equal(api.isKeyPressed(KeyCode.KC_SHIFT), false);
});

test("the first listener to consume a key ends it, and an error doesn't", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const heard: string[] = [];
    const second = { keyPressed: () => void heard.push("second") };
    keys.registerKeyListener({ keyPressed: () => { heard.push("first"); keys.unregisterKeyListener(second); throw new Error("plugin"); } });
    keys.registerKeyListener(second);
    keys.registerKeyListener({ keyPressed: (event) => { heard.push("third"); event.consume(); } });
    keys.registerKeyListener({ keyPressed: () => void heard.push("fourth") });
    down("a", 65);
    assert.deepEqual(heard, ["first", "second", "third"]);
    assert.equal(errors.mock.callCount(), 1);
});

test("the login screen's keys are for listeners that ask for them", () => {
    const game = log(), login = log({ isEnabledOnLoginScreen: () => true });
    keys.registerKeyListener(game.listener);
    keys.registerKeyListener(login.listener);
    state = GameState.LOGIN_SCREEN;
    down("F5", 116);
    assert.deepEqual([game.rows.length, login.rows.length], [0, 1]);
});

test("isKeyPressed follows the game's keys", () => {
    const held = () => [KeyCode.KC_SHIFT, KeyCode.KC_CONTROL, KeyCode.KC_1].map((key) => api.isKeyPressed(key));
    down("Control", 17, { ctrlKey: true });
    down("1", 49);
    assert.deepEqual(held(), [false, true, true]);
    up("1", 49);
    onCanvas.get("mousemove")!({ target: canvas, clientX: 20, clientY: 20, shiftKey: true, buttons: 0 });
    assert.deepEqual(held(), [true, true, false]);
    onCanvas.get("focusout")!({});
    assert.deepEqual(held(), [false, false, false]);
});

test("a keybind matches key events", () => {
    const press = (key: string, keyCode: number, held: Held = {}) => new KeyEvent(KeyEvent.KEY_PRESSED, { key, keyCode, ...held });
    const release = (key: string, keyCode: number, held: Held = {}) => new KeyEvent(KeyEvent.KEY_RELEASED, { key, keyCode, ...held });
    const bind = new Keybind(KeyEvent.VK_X, InputEvent.CTRL_DOWN_MASK);
    assert.deepEqual([bind.matches(press("x", 88, { ctrlKey: true })), bind.matches(press("x", 88))], [true, false]);
    assert.ok(bind.matches(release("x", 88)), "Ctrl may be let go first");
    assert.ok(!bind.matches(release("Control", 17, {})));
    const both = new Keybind(KeyEvent.VK_UNDEFINED, InputEvent.CTRL_DOWN_MASK | InputEvent.SHIFT_DOWN_MASK);
    assert.deepEqual([both.matches(release("Shift", 16, { ctrlKey: true })), both.matches(release("Shift", 16))], [true, false]);
    assert.ok(Keybind.SHIFT.matches(press("Shift", 16, { shiftKey: true })) && Keybind.SHIFT.matches(release("Shift", 16)));
    assert.ok(new ModifierlessKeybind(KeyEvent.VK_X, 0).matches(release("x", 88, { shiftKey: true })));
    assert.ok(new Keybind(KeyEvent.VK_MINUS, 0).matches(press("-", 173)), "Firefox's code for it");
    assert.ok(!Keybind.NOT_SET.matches(release("x", 88)));
    assert.deepEqual([bind.getKeyCode(), bind.getModifiers(), Keybind.CTRL.getKeyCode()], [KeyEvent.VK_X, InputEvent.CTRL_DOWN_MASK, KeyEvent.VK_UNDEFINED]);
    assert.deepEqual([Keybind.getModifierForKeyCode(KeyEvent.VK_CONTROL), Keybind.getModifierForKeyCode(KeyEvent.VK_X)], [InputEvent.CTRL_DOWN_MASK, null]);
    const event = press("X", 88, { shiftKey: true, altKey: true });
    assert.deepEqual([event.getModifiersEx(), event.isShiftDown(), event.isAltDown(), event.isControlDown(), event.isMetaDown()],
        [InputEvent.SHIFT_DOWN_MASK | InputEvent.ALT_DOWN_MASK, true, true, false, false]);
});

test("a hotkey listener fires once per press and keeps its key from the game", () => {
    const heard: string[] = [];
    let bind = new Keybind(KeyEvent.VK_X, 0);
    const hotkey = new (class extends HotkeyListener {
        override hotkeyPressed() { heard.push("pressed"); }
        override hotkeyReleased() { heard.push("released"); }
    })(() => bind);
    keys.registerKeyListener(hotkey);
    down("x", 88);
    down("x", 88, { repeat: true });
    assert.deepEqual([heard.splice(0), typed()], [["pressed"], []]);
    down("y", 89);
    assert.deepEqual(typed(), [], "nothing is typed while it is held");
    up("x", 88);
    up("x", 88);
    assert.deepEqual(heard.splice(0), ["released"]);
    down("y", 89);
    assert.deepEqual(typed(), ["y"]);

    down("x", 88);
    onCanvas.get("focusout")!({});
    assert.deepEqual(heard.splice(0), ["pressed", "released"], "the game lost the keyboard");

    bind = Keybind.CTRL;
    assert.equal(down("Control", 17, { ctrlKey: true }), "all", "the game keeps Ctrl, to run");
    assert.deepEqual([heard.splice(0), api.isKeyPressed(KeyCode.KC_CONTROL)], [["pressed"], true]);

    state = GameState.LOGIN_SCREEN;
    up("Control", 17);
    assert.deepEqual(heard, []);
    hotkey.setEnabledOnLoginScreen(true);
    up("Control", 17);
    assert.deepEqual(heard, ["released"]);
});

const at = (clientX: number, clientY: number, more: object = {}) => ({ target: canvas, clientX, clientY, button: 0, buttons: 0, detail: 1, preventDefault() {}, ...more });

/** A listener that writes down what it hears, and consumes what `consume` names. */
class Recorder extends MouseAdapter {
    rows: string[] = [];
    consume: string[] = [];
    private hear(name: string, event: GameMouseEvent): GameMouseEvent {
        this.rows.push(`${name} ${event.getX()},${event.getY()} ${event.getButton()}`);
        if (this.consume.includes(name)) event.consume();
        return event;
    }
    override mouseClicked(event: GameMouseEvent) { return this.hear("clicked", event); }
    override mousePressed(event: GameMouseEvent) { return this.hear("pressed", event); }
    override mouseReleased(event: GameMouseEvent) { return this.hear("released", event); }
    override mouseEntered(event: GameMouseEvent) { return this.hear("entered", event); }
    override mouseExited(event: GameMouseEvent) { return this.hear("exited", event); }
    override mouseDragged(event: GameMouseEvent) { return this.hear("dragged", event); }
    override mouseMoved(event: GameMouseEvent) { return this.hear("moved", event); }
}

test("a mouse listener hears the mouse in the game's pixels", () => {
    const recorder = new Recorder();
    mouse.registerMouseListener(recorder);
    mouse.registerMouseListener(recorder);
    onCanvas.get("mouseenter")!(at(10, 10));
    onCanvas.get("mousemove")!(at(20, 30));
    onCanvas.get("mousedown")!(at(20, 30, { buttons: 1 }));
    onCanvas.get("mouseup")!(at(20, 30));
    onCanvas.get("mousedown")!(at(20, 30, { button: 2, buttons: 2 }));
    onCanvas.get("mousemove")!(at(25, 30, { buttons: 2 }));
    onCanvas.get("mouseup")!(at(25, 30, { button: 2 }));
    onCanvas.get("mouseleave")!(at(5, 30));
    assert.deepEqual(recorder.rows.splice(0), ["entered 0,0 0", "moved 20,40 0", "pressed 20,40 1", "released 20,40 1", "clicked 20,40 1",
        "pressed 20,40 3", "dragged 30,40 0", "released 30,40 3", "exited -10,40 0"]);
    mouse.unregisterMouseListener(recorder);
    onCanvas.get("mousemove")!(at(20, 30));
    assert.deepEqual(recorder.rows, []);

    const event = new GameMouseEvent(GameMouseEvent.MOUSE_PRESSED, { button: 1, buttons: 5, detail: 2, ctrlKey: true }, 3, 4);
    assert.deepEqual([event.getButton(), event.getClickCount(), event.isControlDown(), event.getPoint().getX(), event.getPoint().getY()], [GameMouseEvent.BUTTON2, 2, true, 3, 4]);
    assert.equal(event.getModifiersEx(), InputEvent.BUTTON1_DOWN_MASK | InputEvent.BUTTON2_DOWN_MASK | InputEvent.CTRL_DOWN_MASK);
});

test("a consumed press doesn't click in the game, and its drag goes on outside", () => {
    const recorder = new Recorder(), outside = {};
    mouse.registerMouseListener(recorder);
    recorder.consume = ["pressed"];
    onCanvas.get("mousedown")!(at(20, 30, { buttons: 1 }));
    assert.deepEqual([input.clickMode1, input.clickMode2], [0, 0]);
    const everywhere = (type: string, event: object) => [...onDocument.get(type)!].forEach((listener) => listener({ type, ...event }));
    everywhere("mousemove", at(500, 30, { target: outside, buttons: 1 }));
    everywhere("mousemove", at(30, 30, { buttons: 1 }));
    everywhere("mouseup", at(500, 30, { target: outside }));
    assert.deepEqual(recorder.rows.splice(0), ["pressed 20,40 1", "dragged 980,40 0", "released 980,40 1"], "over the canvas its own listener has it");
    assert.deepEqual([...onDocument.values()].map((listeners) => listeners.size), [0, 0]);

    recorder.consume = [];
    onCanvas.get("mousedown")!(at(20, 30, { buttons: 1 }));
    assert.deepEqual([input.clickMode1, input.clickMode2], [1, 1]);
    const drag = { type: "mousemove", ...at(500, 30, { target: outside, buttons: 1 }) };
    [...onDocument.get("mousemove")!].forEach((listener) => listener(drag));
    assert.deepEqual(recorder.rows.slice(1), ["dragged 980,40 0"], "once, though the game's own drag has it too");
    assert.equal(input.mouseX, 800);
    recorder.consume = ["dragged"];
    const second = { ...drag, clientX: 200 };
    [...onDocument.get("mousemove")!].forEach((listener) => listener(second));
    assert.equal(input.mouseX, 800, "consumed outside, it doesn't reach the game either");
    // Let go outside the window.
    everywhere("mousemove", at(500, 30, { target: outside }));
    assert.equal(onDocument.get("mouseup")!.size, 1, "only the game's");
});

test("mouse listeners run in order, each with the event the last one gave", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const order: number[] = [];
    const replaced = new GameMouseEvent(GameMouseEvent.MOUSE_MOVED, {}, 1, 1);
    mouse.registerMouseListener({ mouseMoved: (event) => { order.push(event.getX()); return replaced; } });
    mouse.registerMouseListener({ mouseMoved: () => { throw new Error("plugin"); } });
    mouse.registerMouseListener({ mouseMoved: (event) => { order.push(event.getX()); event.consume(); return event; } });
    mouse.registerMouseListener({ mouseMoved: (event) => { order.push(99); return event; } });
    mouse.registerMouseListener(0, { mouseMoved: (event) => { order.push(0); return event; } });
    input.mouseX = 7;
    onCanvas.get("mousemove")!(at(20, 30));
    assert.deepEqual([order, errors.mock.callCount(), input.mouseX], [[0, 20, 1], 1, 7]);
});

test("a wheel listener hears notches, and can keep them from the game", () => {
    const heard: number[][] = [];
    let consume = false;
    const listener = { mouseWheelMoved(event: MouseWheelEvent) { heard.push([event.getWheelRotation(), event.getPreciseWheelRotation(), event.getX()]); if (consume) event.consume(); return event; } };
    mouse.registerMouseWheelListener(listener);
    const turn = (deltaY: number, more = {}) => (onCanvas.get("wheel")!(at(20, 30, { deltaX: 0, deltaY, deltaMode: 0, wheelDeltaY: -1.2 * deltaY, ...more })), input.wheelDeltaY);
    assert.equal(turn(100), 100);
    consume = true;
    assert.equal(turn(-200), 100);
    turn(3, { deltaMode: 1, wheelDeltaY: 0 });
    turn(4, { wheelDeltaY: -120 });
    turn(25, { wheelDeltaY: -75 });
    turn(25, { wheelDeltaY: -75 });
    assert.deepEqual(heard, [[1, 1, 20], [-2, -2, 20], [1, 1, 20], [1, 1, 20], [1, 0.25, 20], [0, 0.25, 20]], "the last three: a mouse on macOS, then a trackpad");
    mouse.unregisterMouseWheelListener(listener);
    assert.equal(turn(100), 200);
});

test("a consumed key runs no hotkey it is remapped to, and no handler for keys", () => {
    const ran: string[] = [], handled: string[] = [];
    input.keyRemapping = {
        remapKeyDown: (event) => (event.key === "1" ? { ...event, key: "F1", keyCode: 112 } as KeyboardEvent : undefined),
        remapKeyUp: () => undefined, isChatInputBlocked: () => false,
    };
    input.onRemappedHotkey = (event) => (ran.push(event.key), event.key === "F1");
    input.addKeyHandler({
        onKeyDown: (event, left) => (handled.push(`${event.key} ${left}`), false),
        onCharacter: (event) => (handled.push(`${event.key} typed`), false),
    });
    down("1", 49);
    assert.deepEqual([ran.splice(0), typed()], [["F1"], []]);
    let consume: keyof KeyListener = "keyPressed";
    keys.registerKeyListener({ keyPressed: (event) => consume === "keyPressed" && event.consume(), keyTyped: (event) => consume === "keyTyped" && event.consume() });
    down("1", 49);
    assert.deepEqual([ran, typed(), handled.splice(0)], [[], ["1"], ["1 typed"]]);
    consume = "keyTyped";
    down("h", 72);
    assert.deepEqual([typed(), handled], [[], ["h key"]]);
});

test("a key that macOS keeps quiet about is released with Cmd", () => {
    const heard: string[] = [];
    keys.registerKeyListener(new (class extends HotkeyListener {
        override hotkeyPressed() { heard.push("pressed"); }
        override hotkeyReleased() { heard.push("released"); }
    })(() => new Keybind(KeyEvent.VK_X, InputEvent.META_DOWN_MASK)));
    for (let i = 0; i < 2; i++) {
        down("Meta", 91, { metaKey: true });
        down("x", 88, { metaKey: true });
        up("Meta", 91);
    }
    assert.deepEqual(heard.splice(0), ["pressed", "released", "pressed", "released"]);
    input.keyEvents.length = 0;
    down("h", 72);
    assert.deepEqual(typed(), ["h"]);
    const { rows, listener } = log();
    keys.registerKeyListener(listener);
    down("x", 88, { metaKey: true });
    up("x", 88, { metaKey: true });
    up("Meta", 91);
    assert.deepEqual(rows.filter((row) => row.startsWith("released")).map((row) => row.split(" ")[1]), ["88", "91"], "once, where the key itself does say so");
});

test("the mouse events a browser makes of a touch aren't passed on", () => {
    const recorder = new Recorder();
    mouse.registerMouseListener(recorder);
    input.lastTouchInputTimeMs = performance.now();
    for (const type of ["mouseenter", "mousemove", "mousedown", "mouseup", "mouseleave"]) onCanvas.get(type)!(at(20, 30));
    assert.deepEqual(recorder.rows, []);
    input.lastTouchInputTimeMs = -1;
    onCanvas.get("mousemove")!(at(20, 30));
    assert.deepEqual(recorder.rows, ["moved 20,40 0"]);
});

test("the client asks the listeners first, after an overlay that is being moved", async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag", ".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) {
        require.extensions[extension] = (module: any) => { module.exports = ""; };
    }
    const page = (globalThis as any).document;
    // A library looks for a page while it loads.
    delete (globalThis as any).document;
    delete (globalThis as any).window;
    const { OsrsClient } = await import("../game/OsrsClient");
    const element = () => ({ style: {}, getContext: () => null, appendChild() {}, setAttribute() {}, addEventListener() {} });
    (globalThis as any).document = Object.assign(page, { createElement: element, body: element(), documentElement: element(), head: element() });
    (globalThis as any).window = Object.assign(globalThis, { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
        location: { search: "", href: "http://localhost/", hostname: "localhost", protocol: "http:" }, innerWidth: 1000, innerHeight: 700 });
    const client: any = new OsrsClient({} as never, { caches: [] } as never, "webgl" as never);
    const { keyManager, mouseManager, overlayRenderer, pluginManager } = client.runeLite;
    assert.ok(pluginManager.getInjector().get(KeyManager) === keyManager && pluginManager.getInjector().get(MouseManager) === mouseManager);
    client.inputManager.init(canvas);
    client.stateMachine.state = undefined;

    const order: string[] = [];
    client.handleHotkeys = (event: any) => void order.push(`client ${event.key}`);
    keyManager.registerKeyListener({ isEnabledOnLoginScreen: () => true, keyPressed: (event: KeyEvent) => {
        order.push(`plugin ${event.getKeyChar()}`);
        if (event.getKeyChar() === "x") event.consume();
    }, keyTyped: (event: KeyEvent) => event.getKeyChar() === "x" && event.consume() });
    const press = (key: string, keyCode: number) => {
        let stopped = false;
        const event = { key, keyCode, code: `Key${key}`, target: canvas, preventDefault() {}, stopImmediatePropagation: () => (stopped = true) };
        for (const listener of onDocument.get("keydown")!) listener(event);
        return stopped;
    };
    assert.deepEqual([press("a", 65), press("x", 88), order], [false, true, ["plugin a", "client a", "plugin x"]]);

    const recorder = new Recorder();
    mouseManager.registerMouseListener(recorder);
    const overlay = { overlay: {}, bounds: { x: 0, y: 0, w: 100, h: 100 } };
    overlayRenderer.overlayAt = () => overlay;
    onCanvas.get("mousedown")!(at(20, 30, { buttons: 1, altKey: true }));
    assert.deepEqual(recorder.rows, []);
    overlayRenderer.endDrag();
    onCanvas.get("mousedown")!(at(20, 30, { buttons: 1 }));
    assert.deepEqual(recorder.rows, ["pressed 20,40 1"]);
});
