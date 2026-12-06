import assert from "node:assert/strict";
import { test } from "node:test";

import { JSDOM } from "jsdom";

/**
 * Safari 27 opens the soft keyboard only for a focus made inside the tap's click, not inside
 * touchend. A keyboard tap must therefore keep its touch default so the browser delivers that
 * click, and a drag must cancel it again.
 */
test("a keyboard tap keeps its default so the compatibility click can focus the input", async (t) => {
    const dom = new JSDOM("", { url: "http://localhost/?mobile=1", pretendToBeVisual: true });
    const originals = ["window", "document"].map((name) =>
        Object.getOwnPropertyDescriptor(globalThis, name),
    );
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    dom.window.HTMLCanvasElement.prototype.getContext = (() => null) as any;
    try {
        const { InputManager } = await import("../game/InputManager");
        const canvas = document.createElement("canvas");
        canvas.width = 800;
        canvas.height = 400;
        canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 400 }) as DOMRect;
        document.body.appendChild(canvas);

        let now = 1000;
        t.mock.method(performance, "now", () => now);
        const manager = new InputManager();
        manager.init(canvas);

        let taps = 0;
        let clicks: Array<[number, number]> = [];
        manager.onCanvasTouchTap = () => {
            taps++;
        };
        manager.onCanvasTapKeepsDefault = () => true;
        manager.onCanvasTapClick = (x, y) => {
            clicks.push([x, y]);
        };

        const touch = (type: string, x: number, y: number) => {
            const event = new dom.window.Event(type, { cancelable: true });
            Object.assign(event, {
                touches: type === "touchend" ? [] : [{ clientX: x, clientY: y, target: canvas }],
                changedTouches: [{ clientX: x, clientY: y, target: canvas }],
            });
            canvas.dispatchEvent(event);
            return event.defaultPrevented;
        };
        const mousedown = () => {
            const event = new dom.window.MouseEvent("mousedown", {
                clientX: 100,
                clientY: 100,
                bubbles: true,
                cancelable: true,
            });
            canvas.dispatchEvent(event);
            return event.defaultPrevented;
        };
        const click = (x: number, y: number) => {
            canvas.dispatchEvent(
                new dom.window.MouseEvent("click", {
                    clientX: x,
                    clientY: y,
                    bubbles: true,
                    cancelable: true,
                }),
            );
        };

        assert.equal(touch("touchstart", 100, 100), false, "the tap must keep its default");
        assert.equal(touch("touchend", 100, 100), false, "touchend must keep the click");
        assert.equal(taps, 1, "touchend still focuses where older iOS allows it");
        assert.equal(mousedown(), true, "the compatibility mousedown must not steal focus");
        assert.deepEqual(clicks, [], "no click yet");
        click(100, 100);
        assert.deepEqual(clicks, [[100, 100]], "the click focuses inside the user activation");

        // A click from something other than the tracked tap does not focus again.
        click(100, 100);
        assert.deepEqual(clicks, [[100, 100]]);

        // A drag is not a keyboard tap: cancelling its touch move and end suppresses the click.
        clicks = [];
        assert.equal(touch("touchstart", 100, 100), false);
        assert.equal(touch("touchmove", 160, 100), true, "a drag cancels the kept default");
        assert.equal(touch("touchend", 160, 100), true);
        click(160, 100);
        assert.deepEqual(clicks, [], "a dragged finger never opens the keyboard");

        // A non-keyboard tap keeps the old touch handling: no default, no click.
        manager.onCanvasTapKeepsDefault = () => false;
        assert.equal(touch("touchstart", 200, 200), true);
        assert.equal(touch("touchend", 200, 200), true);
        click(200, 200);
        assert.deepEqual(clicks, []);

        // A kept-default tap whose click never arrives must not swallow a later real mouse press.
        manager.onCanvasTapKeepsDefault = () => true;
        clicks = [];
        assert.equal(touch("touchstart", 300, 300), false);
        assert.equal(touch("touchend", 300, 300), false);
        now += 10_000;
        assert.equal(mousedown(), false, "a stale pending tap does not cancel a real mouse press");
        click(300, 300);
        assert.deepEqual(clicks, [], "a stale pending tap does not open the keyboard");

        manager.cleanUp();
    } finally {
        ["window", "document"].forEach((name, index) => {
            const original = originals[index];
            if (original) Object.defineProperty(globalThis, name, original);
            else delete (globalThis as Record<string, unknown>)[name];
        });
        dom.window.close();
    }
});
