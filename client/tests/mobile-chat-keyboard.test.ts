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

/** The phone keyboard and the client's key queue, on a stand-in for the chat's key scripts (73, 74 and 112). */
async function phoneChat(run: (phone: {
    keyboard: import("../game/chat/MobileChatKeyboard").MobileChatKeyboard;
    vars: Map<number, number | string>;
    inputManager: import("../game/InputManager").InputManager;
    sent: string[];
    /** The text field as a browser leaves it after an edit; `edit` lets the game handle the keys, `change` doesn't yet. */
    edit(value: string): void;
    change(value: string): void;
    /** Letters typed behind the field's text, as far as its maximum length lets the browser. */
    type(text: string): void;
    /** The word a phone's keyboard is composing, letter by letter; `commit` ends it. */
    compose(word: string): void;
    commit(): void;
    enter(): void;
    frame(): void;
    field(): string;
    line(): string;
}) => void): Promise<void> {
    const dom = new JSDOM("", { url: "http://localhost/?mobile=1", pretendToBeVisual: true });
    const originals = ["window", "document"].map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    try {
        const { MobileChatKeyboard } = await import("../game/chat/MobileChatKeyboard");
        const { InputManager } = await import("../game/InputManager");
        const { isPrintableChar } = await import("../rs/cs2/handlers/StringOps");
        const vars = new Map<number, number | string>([[335, ""], [359, ""], [417, ""]]);
        const sent: string[] = [];
        // An open All Settings search (varc 11) takes the keys, else a prompt, else the chat.
        const edited = () => (vars.get(11) ? 417 : Number(vars.get(5) ?? -1) > 0 ? 359 : 335);
        const limit = () => (edited() === 359 ? Number(vars.get(216)) : 80);
        const line = () => String(vars.get(edited()));
        const inputManager = new InputManager();
        const keyboard = new MobileChatKeyboard({
            inputManager,
            varManager: {
                getVarcInt: (id: number) => vars.get(id) ?? -1,
                setVarcInt: (id: number, value: number) => vars.set(id, value),
                getVarcString: (id: number) => vars.get(id),
            },
        } as any);
        const input = () => dom.window.document.querySelector("input")!;
        const frame = () => {
            for (const { keyTyped, keyPressed } of inputManager.keyEvents) {
                if (keyTyped === 85) vars.set(edited(), line().slice(0, -1));
                else if (keyTyped === 84) {
                    if (edited() === 417) continue; // a search box keeps its text
                    if (line()) sent.push(line());
                    vars.set(edited(), "").set(5, 0);
                } else if (edited() === 359 && !(vars.get(5) === 7 ? /\d/ : /[\w -]/).test(String.fromCharCode(keyPressed))) {
                    continue; // an amount takes digits only, a name no accents
                } else if (isPrintableChar(keyPressed) && line().length < limit()) {
                    vars.set(edited(), line() + String.fromCharCode(keyPressed));
                }
            }
            inputManager.onFrameEnd();
        };
        const change = (value: string) => {
            input().value = value;
            input().dispatchEvent(new dom.window.Event("input"));
        };
        const composition = (type: string) => input().dispatchEvent(new dom.window.CompositionEvent(type));
        let composed: { before: string; field: string } | undefined;
        run({
            keyboard, vars, inputManager, sent, line, frame, change,
            compose: (word) => {
                for (let i = 1; i <= word.length; i++) {
                    // As in Chromium: a field changed in the middle of a word takes the whole word again.
                    if (composed?.field !== input().value) {
                        composed = { before: input().value, field: "" };
                        composition("compositionstart");
                    }
                    change(composed!.before + word.slice(0, i));
                    composed!.field = input().value;
                    frame();
                }
            },
            commit: () => { composed = undefined; composition("compositionend"); frame(); },
            edit: (value) => { change(value); frame(); },
            type: (text) => {
                for (const char of text) {
                    if (input().maxLength < 0 || input().value.length < input().maxLength) change(input().value + char);
                    frame();
                }
            },
            enter: () => input().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", cancelable: true })),
            field: () => input().value,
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

test("messages follow each other without a tap in between", () => phoneChat(({ keyboard, vars, sent, type, enter, frame, field, line }) => {
    keyboard.showFromGesture();
    const messages = ["hello there everyone", "selling yew logs", "anyone for barrows", "how much is a whip", "i will buy ten"];
    for (const message of messages) {
        type(message);
        enter();
        frame();
        assert.deepEqual([field(), line()], ["", ""], "the field starts again with the game's line");
    }
    assert.deepEqual(sent, messages, "86 letters, though one message takes 80");

    // An amount prompt, then chat again.
    vars.set(5, 7).set(216, 10);
    keyboard.show("", 10);
    type("25");
    enter();
    frame();
    type("thanks for that");
    assert.deepEqual([sent.at(-1), field(), line()], ["25", "thanks for that", "thanks for that"]);
}));

test("after Enter only new letters count until the game has sent the line", () => phoneChat(({ keyboard, sent, edit, change, enter, frame, field, line }) => {
    keyboard.showFromGesture();
    edit("good teh");
    enter();
    change("good the");
    frame();
    assert.deepEqual([sent, field(), line()], [["good teh"], "", ""], "a late correction leaves nothing in the next message");

    edit("gz");
    enter();
    change("gzty");
    enter();
    change("gztybye");
    frame();
    assert.deepEqual([sent.slice(1), field(), line()], [["gz", "ty"], "bye", "bye"], "letters typed meanwhile arrive");
}));

test("the field follows a line the game changes without Enter", () => phoneChat(({ keyboard, vars, edit, type, enter, frame, field, line }) => {
    vars.set(335, "half a message");
    keyboard.showFromGesture();
    vars.set(335, "");
    frame();
    assert.equal(field(), "", "a line the game cleared");

    vars.set(5, 7).set(216, 10);
    keyboard.show("", 10);
    vars.set(5, 0);
    frame();
    type("more than ten");
    assert.equal(line(), "more than ten", "a prompt that closed with nothing typed leaves its limit behind");

    // A letter the line refuses: the first Backspace takes the last one the player sees.
    vars.set(5, 7).set(216, 3).set(359, "");
    keyboard.show("", 80);
    type("12345");
    edit(field().slice(0, -1));
    assert.deepEqual([line(), field()], ["12", "12"]);

    // The settings search has a line of its own, and Enter leaves it alone.
    vars.set(5, 0).set(11, 1);
    keyboard.show("", 50);
    type("sound");
    enter();
    frame();
    edit("soun");
    assert.equal(line(), "soun");
}));

test("a word the phone's keyboard is composing is entered once", () => phoneChat(({ keyboard, vars, sent, type, change, compose, commit, enter, frame, field, line }) => {
    // A comma the amount refuses, and digits composed after it.
    vars.set(5, 7).set(216, 10);
    keyboard.show("", 10);
    type("1,");
    compose("500");
    commit();
    assert.deepEqual([line(), field()], ["1500", "1500"]);

    // The next word starts before the game has handled Enter; the amount's limit isn't the chat's.
    enter();
    compose("congratulations");
    commit();
    assert.deepEqual([sent, line(), field()], [["1500"], "congratulations", "congratulations"]);
    enter();
    compose("again");
    commit();
    assert.deepEqual([sent[1], line(), field()], ["congratulations", "again", "again"]);
    enter();
    frame();

    // A whole message between two frames, and Enter in the middle of the next.
    change("hi");
    enter();
    compose("yo");
    enter();
    frame();
    assert.deepEqual([sent.slice(3), line(), field()], [["hi", "yo"], "", ""]);

    // Enter leaves the word open, and the keyboard puts the next one in its place before the game sends it.
    compose("bank");
    enter();
    compose("yew");
    assert.deepEqual([sent.at(-1), line(), field()], ["bank", "yew", "yew"]);
}));

test("an accent a name refuses costs no letter before it", () => phoneChat(({ keyboard, vars, type, compose, change, commit, field, line }) => {
    vars.set(5, 2).set(216, 12);
    keyboard.show("", 12);
    type("Ren");
    compose("\u00b4"); // a dead key, which its letter then replaces
    change("Ren\u00e9");
    commit();
    type("e");
    assert.deepEqual([line(), field()], ["Rene", "Rene"]);
}));

test("a character an amount refuses can be taken back in the middle of a word", () => phoneChat(({ keyboard, vars, compose, commit, field, line }) => {
    vars.set(5, 7).set(216, 10);
    keyboard.show("", 10);
    compose("1,5");
    compose("1");
    assert.equal(line(), "1");
    compose("1000");
    commit();
    assert.deepEqual([line(), field()], ["1000", "1000"]);
}));

test("a letter changed into one the prompt refuses can be corrected in the middle of the word", () => phoneChat(({ keyboard, vars, compose, change, commit, field, line }) => {
    vars.set(5, 2).set(216, 12);
    keyboard.show("", 12);
    compose("e");
    compose("\u00e9"); // empties the prompt, which is still the same one
    change("el");
    commit();
    assert.deepEqual([line(), field()], ["el", "el"]);
}));

test("a prompt that closes in the middle of a word leaves the unsent message alone", () => phoneChat(({ keyboard, vars, compose, change, commit, frame, field, line }) => {
    vars.set(335, "hello ").set(5, 2).set(216, 12);
    keyboard.show("", 12);
    compose("bob");
    vars.set(5, 0);
    frame();
    change("rob "); // autocorrect
    commit();
    assert.deepEqual([line(), field()], ["hello ", "hello "]);
}));

test("a prompt that takes another's place in the middle of a word gets only what is typed there", () => phoneChat(({ keyboard, vars, compose, change, commit, frame, field, line }) => {
    vars.set(5, 7).set(216, 10);
    keyboard.show("", 10);
    compose("15");
    vars.set(359, "");
    frame();
    change("152"); // the keyboard goes on with its word
    frame();
    change("1520");
    commit();
    assert.deepEqual([line(), field()], ["20", "20"]);
}));

test("a word that is never finished doesn't stop the field from following the game's line", () => phoneChat(({ keyboard, vars, sent, compose, enter, frame, field, line }) => {
    const cleared = (what: string) => {
        vars.set(335, "");
        frame();
        assert.equal(field(), "", what);
    };
    keyboard.showFromGesture();
    compose("hel");
    enter();
    frame();
    assert.deepEqual([sent, field(), line()], [["hel"], "", ""], "Enter in the middle of a word");

    compose("hel");
    document.querySelector("input")!.blur();
    cleared("the keyboard was closed");

    keyboard.showFromGesture();
    compose("hel");
    keyboard.show("hel", 80);
    cleared("a script opened it again");

    compose("hel");
    document.querySelector("input")!.remove();
    keyboard.showFromGesture();
    cleared("the field was replaced");
}));

test("letters entered again by an edit pick no option, and a number typed on an empty line does", async () => {
    const { processWidgetKeyboardInput } = await import("../game/widgets/input/widgetKeyboardInput");
    const { Opcodes } = await import("../rs/cs2/Opcodes");
    await phoneChat(({ keyboard, vars, inputManager, change, line }) => {
        let picked = "";
        const buildOption = { uid: (458 << 16) | 5, children: [{ childIndex: 6, text: "2:" }], eventHandlers: { onKey: { scriptId: 1632 } } };
        const typing = { instructions: [Opcodes.INVOKE], intOperands: [74] };
        const deps: any = {
            getVarManager: () => ({
                getVarcInt: (id: number) => vars.get(id) ?? -1,
                getVarcString: (id: number) => vars.get(id),
                setVarcString: (id: number, text: string) => vars.set(id, text),
            }),
            getCs2Vm: () => ({
                context: { loadScript: (id: number) => (id === 73 ? typing : { instructions: [], intOperands: [] }) },
                invokeEventHandler: (_w: unknown, _type: string, key: any) => { picked += String.fromCharCode(key.keyPressed); },
            }),
            executeScriptListener: (_w: unknown, [script]: number[], key: any) => {
                if (script === 57) picked += key.keyTyped === 85 ? "<" : String.fromCharCode(key.keyPressed);
                else if (key.keyTyped === 85) vars.set(335, line().slice(0, -1));
                else vars.set(335, line() + String.fromCharCode(key.keyPressed));
            },
            getPendingInputDialogAction: () => null, getPendingTradeQuantityAction: () => null,
            setPendingInputDialogAction: () => {}, setPendingTradeQuantityAction: () => {},
            getCustomInterfaces: () => ({ handleSearchKeyEvents: () => false }),
        };
        // The house's build menu with its option 2, then a dialogue's options (script 57) next to the chat line (73).
        for (const [group, allRoots] of [[458, []], [219, [{ uid: 162 << 16, onKey: [73] }, { uid: (219 << 16) | 1, onKey: [57] }]]] as const) {
            const manager: any = {
                rootInterface: 161, interfaceParents: new Map([[1, { group }]]), findWidget: () => undefined, getAllGroupRoots: () => [],
                getGroup: () => ({ widgetsByUid: new Map([[buildOption.uid, buildOption]]) }),
                isEffectivelyHidden: () => false, getActiveShortcutWidgets: () => [],
            };
            const edit = (value: string) => {
                picked = "";
                change(value);
                processWidgetKeyboardInput(deps, { input: inputManager, mx: 0, my: 0, allRoots, visibleMap: new Map(), getStaticChildren: () => [] } as any, manager);
                inputManager.onFrameEnd();
                return [picked, line()];
            };
            vars.set(335, "a2 chairs");
            keyboard.show("a2 chairs", 80);
            assert.deepEqual(edit("2 chairs"), ["", "2 chairs"], "only the a is deleted");
            assert.deepEqual(edit(""), ["", ""]);
            assert.deepEqual(edit("2 chairs"), ["", "2 chairs"], "words a suggestion puts in at once");
            edit("");
            assert.equal(edit("2")[0], "2");
        }
    });
});

test("numbers that picked options leave room for the next letters", () => phoneChat(({ keyboard, vars, type, line }) => {
    keyboard.show("", 80);
    vars.set(11, 1); // something else than the chat line takes the keys
    type("1".repeat(90));
    vars.set(11, 0);
    type("h");
    assert.equal(line(), "h");
}));

test("letters an amount refuses leave room for its digits", () => phoneChat(({ keyboard, vars, type, field, line }) => {
    vars.set(5, 7).set(216, 10);
    keyboard.show("", 10);
    type("12");
    for (const letter of "abcdefghijkl") type(letter);
    type("5");
    assert.deepEqual([line(), field().at(-1)], ["125", "5"]);
}));

test("a search box filled to its limit can still be edited", () => phoneChat(({ keyboard, vars, type, edit, field, line }) => {
    vars.set(11, 1);
    keyboard.show("", 50);
    type("a".repeat(50));
    edit(field().slice(0, -2));
    assert.equal(line().length, 48);
}));

test("the commas of a pasted amount take no room", () => phoneChat(({ keyboard, vars, edit, line }) => {
    vars.set(5, 7).set(216, 10);
    keyboard.show("", 10);
    edit("100,000,000");
    assert.equal(line(), "100000000");
}));

test("a search box can be edited after 80 letters in a field opened for the chat", () => phoneChat(({ keyboard, vars, type, edit, field, line }) => {
    vars.set(11, 1);
    keyboard.show();
    type("a".repeat(90));
    edit(field().slice(0, -20));
    assert.equal(line().length, 60);
}));
