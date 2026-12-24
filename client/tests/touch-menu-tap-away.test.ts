import assert from "node:assert/strict";
import test from "node:test";

import { ClickMode, InputManager } from "../game/InputManager";
import { closeMenuForLongPress, drawChooseOptionMenu } from "../widgets/gl/choose-option";
import { UIInputBridge } from "../widgets/gl/ui-input";

(globalThis as any).document = {
    createElement: () => ({ getContext: () => ({ font: "", measureText: () => ({ width: 40 }) }) }),
};

/** An open Choose Option menu at (300, 100) over an item at (100, 300), driven by real touches. */
function setUp(scale = 1) {
    const input: any = new InputManager();
    input.element = {
        width: 800, height: 400,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
    };
    const client: any = {
        menuOpen: true, menuJustClosed: false, inputManager: input, menuState: { reset() {} },
    };
    client.closeMenu = () => { client.menuOpen = false; };
    const canvas: any = {
        __osrsClient: client, __uiRenderScale: scale, __uiInputScaleX: scale, __uiInputScaleY: scale,
        clientWidth: 800, offsetWidth: 800, clientHeight: 400, offsetHeight: 400,
    };
    const bridge = new UIInputBridge(canvas);
    canvas.__inputBridge = bridge;
    canvas.__clicks = bridge.getClicks();
    let eaten = 0;
    let picked = 0;
    canvas.__clicks.register({
        id: "item", rect: { x: 80 * scale, y: 280 * scale, w: 40 * scale, h: 40 * scale },
        priority: 1, persist: true, onDown: () => eaten++,
    });
    const ui: any = (canvas.__ui = {
        menu: {
            open: true, source: "widgets", follow: false, x: 300 * scale, y: 100 * scale,
            entries: [{ option: "Eat", onClick: () => picked++ }, { option: "Cancel" }],
        },
    });
    const draw = () => drawChooseOptionMenu(
        { canvas, width: 800 * scale, height: 400 * scale, drawRect() {} } as any,
        { fontLoader: () => undefined, requestRender() {} },
    );
    /** One client frame; returns the click left over for the world behind the interface. */
    const frame = () => {
        input.onFrameStart();
        bridge.processInput(input);
        draw();
        const worldClick = input.leftClickX;
        input.onFrameEnd();
        return worldClick;
    };
    input.onCanvasTouchLongPress = (x: number, y: number) =>
        closeMenuForLongPress(canvas, x, y, client.closeMenu);
    const touch = (x: number, y: number) => ({ clientX: x, clientY: y, target: input.element });
    const event = (touches: unknown[], changedTouches = touches) => ({ touches, changedTouches, preventDefault() {} });
    // The long press that opened the menu left the pointer there.
    input.mouseX = 300;
    input.mouseY = 104;
    frame();
    assert.equal(ui.menu?.open, true);
    return {
        input, ui, client, frame,
        down: (x: number, y: number) => input.onTouchStart(event([touch(x, y)])),
        move: (x: number, y: number) => input.onTouchMove(event([touch(x, y)])),
        up: (x: number, y: number) => input.onTouchEnd(event([], [touch(x, y)])),
        eaten: () => eaten, picked: () => picked,
        end: () => input.touchAdapter.destroy(),
    };
}

for (const scale of [1, 2]) {
    test(`a tap off the menu only closes it (scale ${scale})`, () => {
        const t = setUp(scale);
        t.down(100, 300);
        for (let i = 0; i < 5; i++) assert.equal(t.frame(), -1);
        assert.equal(t.ui.menu?.open, true, "open while the finger could still tap");
        t.up(100, 300);
        assert.equal(t.frame(), -1, "no click is left for the world");
        for (let i = 0; i < 3; i++) t.frame();
        assert.equal(t.ui.menu, undefined);
        assert.equal(t.client.menuOpen, false);
        assert.equal(t.eaten(), 0, "nor for the item under the finger");

        t.down(100, 300);
        t.frame();
        t.up(100, 300);
        t.frame();
        assert.equal(t.eaten(), 1, "the next tap reaches the item");
    });
}

test("a tap on a row still picks it", () => {
    const t = setUp();
    t.down(300, 128);
    t.frame();
    t.up(300, 128);
    t.frame();
    assert.equal(t.picked(), 1);
    assert.equal(t.ui.menu, undefined);
    assert.equal(t.eaten(), 0);
});

test("a camera drag off the menu closes it", () => {
    const t = setUp();
    t.down(100, 300);
    t.frame();
    t.move(200, 300);
    t.frame();
    assert.equal(t.input.mouseWheelDown, true, "the camera turns");
    assert.equal(t.ui.menu, undefined);
    assert.equal(t.client.menuOpen, false);
    t.end();
});

for (const scale of [1, 2]) {
    test(`a long press off the menu closes it and keeps its right-click (scale ${scale})`, () => {
        const t = setUp(scale);
        t.down(100, 300);
        t.frame();
        t.input.applyTouchLongPress(100, 300);
        assert.equal(t.ui.menu, undefined);
        assert.equal(t.client.menuOpen, false);
        t.input.onFrameStart();
        assert.equal(t.input.clickMode3, ClickMode.RIGHT, "the frame that opens the new menu sees the press");
        t.end();
    });
}

test("a long press on the menu leaves it open", () => {
    const t = setUp();
    t.down(300, 128);
    t.frame();
    t.input.applyTouchLongPress(300, 128);
    assert.equal(t.ui.menu?.open, true);
    t.end();
});

test("a mouse that moves off the menu still closes it", () => {
    const t = setUp();
    t.input.mouseX = 100;
    t.input.mouseY = 300;
    t.frame();
    assert.equal(t.ui.menu, undefined);
});
