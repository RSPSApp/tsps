import assert from "node:assert/strict";
import { test } from "node:test";

import { isKeyboardMenuEntryAt, keyboardMenuEntryAt } from "../game/chat/keyboardMenuTarget";

function canvasWith(
    menuOpen: boolean,
    picked: unknown,
    scale: { x?: number; y?: number } = {},
): { canvas: HTMLCanvasElement; calls: Array<[number, number]> } {
    const calls: Array<[number, number]> = [];
    const canvas = {
        __ui: { menu: { open: menuOpen } },
        __clicks: {
            pick: (x: number, y: number) => {
                calls.push([x, y]);
                return picked;
            },
        },
        __uiInputScaleX: scale.x,
        __uiInputScaleY: scale.y,
    } as unknown as HTMLCanvasElement;
    return { canvas, calls };
}

test("a context-menu row offering the keyboard is recognised before the frame runs", () => {
    const shown = canvasWith(true, { hoverText: "Show keyboard" }, { x: 2, y: 3 });
    assert.equal(isKeyboardMenuEntryAt(shown.canvas, 10, 20), true);
    assert.deepEqual(shown.calls, [[20, 60]], "input pixels scale to the menu's UI pixels");

    assert.equal(isKeyboardMenuEntryAt(canvasWith(true, { hoverText: "Cancel" }).canvas, 1, 2), false);
    const startChatting = canvasWith(true, { hoverText: "Start chatting" });
    assert.equal(isKeyboardMenuEntryAt(startChatting.canvas, 1, 2), true);
    assert.equal(keyboardMenuEntryAt(startChatting.canvas, 1, 2), "toggle",
        "the main chat button's row runs the toggle, unlike a show-only search field");
    assert.equal(
        keyboardMenuEntryAt(canvasWith(true, { hoverText: "Show keyboard" }).canvas, 1, 2),
        "show",
    );
    assert.equal(
        isKeyboardMenuEntryAt(canvasWith(true, { hoverText: "Hide keyboard" }).canvas, 1, 2),
        false,
        "the hide option must not open it",
    );
    assert.equal(isKeyboardMenuEntryAt(canvasWith(false, { hoverText: "Show keyboard" }).canvas, 1, 2), false);
    assert.equal(isKeyboardMenuEntryAt(canvasWith(true, undefined).canvas, 1, 2), false);
    assert.equal(isKeyboardMenuEntryAt(undefined, 1, 2), false, "no renderer yet");

    // Missing or invalid scales fall back to 1:1.
    const unscaled = canvasWith(true, { hoverText: "Show Keyboard" }, { x: 0, y: Number.NaN });
    assert.equal(isKeyboardMenuEntryAt(unscaled.canvas, 4, 5), true);
    assert.deepEqual(unscaled.calls, [[4, 5]]);
});
