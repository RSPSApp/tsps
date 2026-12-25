import assert from "node:assert/strict";
import { test } from "node:test";

import { JSDOM } from "jsdom";

test("mobile chat keeps its native caret above the keyboard and preserves chat input", async () => {
    const dom = new JSDOM("", { url: "http://localhost/?mobile=1", pretendToBeVisual: true });
    const originals = ["window", "document"].map((name) =>
        Object.getOwnPropertyDescriptor(globalThis, name),
    );
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    dom.window.HTMLCanvasElement.prototype.getContext = (() => null) as any;
    try {
        const { MobileChatKeyboard } = await import("../game/chat/MobileChatKeyboard");
        const { InputManager } = await import("../game/InputManager");
        const typed: number[] = [];
        const keys: number[] = [];
        let varc = "seed";
        let chatKeyboardState = -1;
        const keyboard = new MobileChatKeyboard({
            inputManager: {
                enqueueTypedChar: (char: number) => typed.push(char),
                enqueueOsrsKeyPress: (key: number) => keys.push(key),
            },
            varManager: {
                getVarcInt: (id: number) => {
                    if (id === 5) return -1; // no chatbox prompt
                    assert.equal(id, 1226);
                    return chatKeyboardState;
                },
                setVarcInt: (id: number, value: number) => {
                    assert.equal(id, 1226);
                    chatKeyboardState = value;
                },
                getVarcString: (id: number) => {
                    assert.equal(id, 335);
                    return varc;
                },
            },
        } as any);
        const focusArgs: Array<FocusOptions | undefined> = [];
        const nativeFocus = dom.window.HTMLInputElement.prototype.focus;
        let rejectPreventScroll = false;
        dom.window.HTMLInputElement.prototype.focus = function (options) {
            focusArgs.push(options);
            if (rejectPreventScroll && options) throw new Error("unsupported focus options");
            nativeFocus.call(this);
        };

        const canvas = document.createElement("canvas");
        canvas.width = 800;
        canvas.height = 400;
        canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 400 }) as DOMRect;
        document.body.appendChild(canvas);
        const inputManager = new InputManager();
        inputManager.init(canvas);
        let touchEvent = "";
        inputManager.onCanvasTouchTap = () => {
            assert.equal(touchEvent, "touchend", "iOS focus runs inside the activation event, before a frame");
            keyboard.show("seed", 2000);
        };
        const dispatchTouch = (type: string) => {
            touchEvent = type;
            const event = new dom.window.Event(type, { cancelable: true });
            Object.assign(event, {
                touches: type === "touchstart" ? [{ clientX: 100, clientY: 100, target: canvas }] : [],
                changedTouches: [{ clientX: 100, clientY: 100, target: canvas }],
            });
            canvas.dispatchEvent(event);
            touchEvent = "";
        };
        dispatchTouch("touchstart");
        assert.equal(document.querySelector("input"), null, "touchstart has no iOS activation yet");
        dispatchTouch("touchend");
        inputManager.cleanUp();
        const input = document.querySelector("input")!;
        assert.equal(document.activeElement, input);
        assert.deepEqual(focusArgs, [{ preventScroll: true }]);
        assert.equal(input.style.top, "0px", "the native caret stays at the uncovered viewport top");
        assert.equal(input.style.bottom, "", "the keyboard must not cover a bottom-anchored caret");
        assert.equal(input.style.height, "16px");
        assert.equal(input.style.fontSize, "16px");
        assert.equal(input.style.padding, "0px");
        assert.equal(input.style.borderWidth, "0px");
        assert.equal(input.maxLength, 2000);
        assert.equal(input.value, "seed");
        assert.equal(keyboard.isOpen, true);
        assert.equal(chatKeyboardState, 0, "the first tap initializes the script toggle before it runs");
        chatKeyboardState = 1;
        keyboard.show("seed", 2000);
        assert.equal(chatKeyboardState, 1, "the later script show preserves its open state");

        input.value += "a".repeat(1024);
        input.dispatchEvent(new dom.window.Event("input"));
        assert.equal(String.fromCharCode(...typed), "a".repeat(1024));
        input.value = input.value.slice(0, -3);
        input.dispatchEvent(new dom.window.Event("input"));
        assert.deepEqual(keys, [85, 85, 85]);
        const enter = new dom.window.KeyboardEvent("keydown", { key: "Enter", cancelable: true });
        input.dispatchEvent(enter);
        assert.equal(enter.defaultPrevented, true);
        assert.deepEqual(keys, [85, 85, 85, 84]);

        keyboard.hide();
        assert.notEqual(document.activeElement, input);
        assert.equal(keyboard.isOpen, false);
        assert.equal(chatKeyboardState, 0, "explicit hide lets the next tap open chat again");
        input.value += "ignored";
        input.dispatchEvent(new dom.window.Event("input"));
        assert.equal(typed.length, 1024, "a closed keyboard cannot enqueue input");

        varc = "reply";
        rejectPreventScroll = true;
        keyboard.show();
        assert.deepEqual(focusArgs.slice(-2), [{ preventScroll: true }, undefined]);
        assert.equal(document.activeElement, input, "older browsers still focus through the fallback");
        assert.equal(document.querySelectorAll("input").length, 1);
        assert.equal(input.value, "reply", "reopening resynchronizes the chat varc");
        assert.equal(input.maxLength, 80, "the chat line's own limit");

        let blurs = 0;
        const nativeBlur = dom.window.HTMLInputElement.prototype.blur;
        dom.window.HTMLInputElement.prototype.blur = function () {
            blurs++;
            nativeBlur.call(this);
        };
        focusArgs.length = 0;
        varc = "fresh";
        rejectPreventScroll = false;
        keyboard.showFromGesture();
        assert.equal(blurs, 1, "an earlier untrusted focus is cleared inside the gesture");
        assert.deepEqual(focusArgs, [{ preventScroll: true }]);
        assert.equal(document.activeElement, input);
        assert.equal(input.value, "fresh");

        chatKeyboardState = 1;
        assert.equal(keyboard.toggleWillClose, true);
        input.blur(); // iOS Done blurs without running hide()
        assert.equal(chatKeyboardState, 0, "Done resets the toggle so the next tap shows again");
        assert.equal(keyboard.toggleWillClose, false);

        keyboard.hide();
        blurs = 0;
        focusArgs.length = 0;
        keyboard.showFromGesture();
        assert.equal(blurs, 0, "a fresh gesture only focuses");
        assert.deepEqual(focusArgs, [{ preventScroll: true }]);
        keyboard.hide();
    } finally {
        ["window", "document"].forEach((name, index) => {
            const original = originals[index];
            if (original) Object.defineProperty(globalThis, name, original);
            else delete (globalThis as Record<string, unknown>)[name];
        });
        dom.window.close();
    }
});

/** The phone keyboard on a stand-in for script 74, which adds a printable character up to the line's limit. */
async function phoneChat(run: (phone: {
    keyboard: import("../game/chat/MobileChatKeyboard").MobileChatKeyboard;
    vars: Map<number, number | string>;
    /** The text field as a browser leaves it after an edit. */
    edit(value: string): void;
    line(): string;
}) => void): Promise<void> {
    const dom = new JSDOM("", { url: "http://localhost/?mobile=1", pretendToBeVisual: true });
    const originals = ["window", "document"].map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    try {
        const { MobileChatKeyboard } = await import("../game/chat/MobileChatKeyboard");
        const { isPrintableChar } = await import("../rs/cs2/handlers/StringOps");
        const vars = new Map<number, number | string>([[335, ""], [359, ""]]);
        const edited = () => (Number(vars.get(5) ?? -1) > 0 ? 359 : 335);
        const limit = () => (edited() === 359 ? Number(vars.get(216)) : 80);
        const line = () => String(vars.get(edited()));
        const keyboard = new MobileChatKeyboard({
            inputManager: {
                enqueueTypedChar: (char: number) => {
                    if (isPrintableChar(char) && line().length < limit()) vars.set(edited(), line() + String.fromCharCode(char));
                },
                enqueueOsrsKeyPress: () => vars.set(edited(), line().slice(0, -1)), // Backspace
            },
            varManager: {
                getVarcInt: (id: number) => vars.get(id) ?? -1,
                setVarcInt: (id: number, value: number) => vars.set(id, value),
                getVarcString: (id: number) => vars.get(id),
            },
        } as any);
        const field = () => dom.window.document.querySelector("input")!;
        run({
            keyboard, vars, line,
            edit: (value) => {
                field().value = value;
                field().dispatchEvent(new dom.window.Event("input"));
            },
        });
    } finally {
        ["window", "document"].forEach((name, index) => {
            const original = originals[index];
            if (original) Object.defineProperty(globalThis, name, original);
            else delete (globalThis as Record<string, unknown>)[name];
        });
        dom.window.close();
    }
}

test("the chat line follows an edit anywhere in the phone's text field", () => phoneChat(({ keyboard, edit, line }) => {
    keyboard.show("", 80);
    for (const [from, to, what] of [
        ["sell 100 rune", "sell 10 rune", "a character deleted in the middle"],
        ["helo world", "hello world", "a character typed in the middle"],
        ["teh", "the", "autocorrect to a word as long"],
        ["i wont ", "I won't ", "autocorrect to a longer word"],
        ["definately ", "definite ", "autocorrect to a shorter word"],
        ["bank ", "bank. ", "two spaces that become a full stop"],
        ["buying yew logs", "s", "a selection typed over"],
        ["abc", "", "everything cleared"],
    ]) {
        edit(from);
        assert.equal(line(), from);
        edit(to);
        assert.equal(line(), to, what);
    }
}));

test("characters the chat line can't take cost no others", () => phoneChat(({ keyboard, edit, line }) => {
    keyboard.show("", 80);
    edit("gz \u{1f600}");
    assert.equal(line(), "gz ", "no emoji");
    edit("gz ");
    assert.equal(line(), "gz ", "deleting the emoji deletes nothing else");
    edit("don\u2019t sell teh");
    edit("don\u2019t sell the");
    assert.equal(line(), "dont sell the", "an edit after a curly quote");

    // Some phones let a word being composed run over the field's maximum length and cut it afterwards.
    const full = "x".repeat(78);
    edit(`${full} teh`);
    assert.equal(line(), `${full} t`);
    edit(`${full} t`);
    assert.equal(line(), `${full} t`, "what never fitted isn't deleted");
}));

test("the phone keyboard starts from the line that is open", () => phoneChat(({ keyboard, vars, edit, line }) => {
    vars.set(335, "half a message");
    keyboard.showFromGesture();
    edit("half a messages");
    assert.equal(line(), "half a messages");

    // Scripts 107 and 1838: a prompt opens, with its own text and limit, over the unsent message.
    vars.set(5, 2).set(359, "").set(216, 12);
    keyboard.show("", 12);
    edit("zezmia");
    edit("zezima");
    assert.equal(line(), "zezima");
    keyboard.showFromGesture();
    edit("zezim");
    assert.equal(line(), "zezim", "a tap on the open prompt goes on with its text");
    assert.equal(vars.get(335), "half a messages");
}));
