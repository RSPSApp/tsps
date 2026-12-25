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
                enqueueEdit: (edit: () => Iterable<{ keyTyped: number; keyPressed: number }>) => {
                    for (const { keyTyped, keyPressed } of edit()) {
                        if (keyTyped === -1) typed.push(keyPressed);
                        else keys.push(keyTyped);
                        varc = keyTyped === -1 ? varc + String.fromCharCode(keyPressed) : varc.slice(0, -1);
                    }
                },
                enqueueOsrsKeyPress: (key: number) => keys.push(key),
                keyEvents: [],
            },
            getSearchText: () => undefined,
            varManager: {
                getVarcInt: (id: number) => {
                    if (id === 5 || id === 11) return -1; // no chatbox prompt and no search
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
                varcStrings: new Map(),
                varcStringChangeListeners: new Set(),
                varcIntChangeListeners: new Set(),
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
            keyboard.show("seed");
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
        assert.equal(input.value, "seed");
        assert.equal(keyboard.isOpen, true);
        assert.equal(chatKeyboardState, 0, "the first tap initializes the script toggle before it runs");
        chatKeyboardState = 1;
        keyboard.show("seed");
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

/** The phone keyboard and the client's key handling, on a stand-in for the cache's key scripts. */
async function phoneChat(run: (phone: {
    keyboard: import("../game/chat/MobileChatKeyboard").MobileChatKeyboard;
    vars: Map<number, number | string>;
    /** A custom interface's search box, which takes the keys while it has a text. */
    search: { text?: string };
    sent: string[];
    /** Opens the house's build menu (458) or a dialogue (219), with options 1 and 2; `picked` is what they got. */
    open(group: number): void;
    picked(): string;
    /** The text field as a browser leaves it after an edit; `edit` lets the game handle the keys, `change` doesn't yet. */
    edit(value: string): void;
    change(value: string): void;
    /** Letters typed behind the field's text, as far as its maximum length lets the browser. */
    type(text: string): void;
    /** The word a phone's keyboard is composing, `compose` letter by letter with a frame after each; `commit` ends it. */
    word(text: string): void;
    compose(text: string): void;
    commit(): void;
    enter(): void;
    frame(): void;
    /** How many keys the scripts have got. */
    keys(): number;
    field(): string;
    line(): string;
}) => void): Promise<void> {
    const dom = new JSDOM("", { url: "http://localhost/?mobile=1", pretendToBeVisual: true });
    const originals = ["window", "document"].map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    try {
        const { MobileChatKeyboard } = await import("../game/chat/MobileChatKeyboard");
        const { InputManager } = await import("../game/InputManager");
        const { processWidgetKeyboardInput } = await import("../game/widgets/input/widgetKeyboardInput");
        const { isPrintableChar } = await import("../rs/cs2/handlers/StringOps");
        const { Opcodes } = await import("../rs/cs2/Opcodes");
        const varcStringChangeListeners = new Set<(id: number) => void>(), varcIntChangeListeners = new Set<(id: number) => void>();
        const vars = new (class extends Map<number, number | string> {
            override set(id: number, value: number | string) {
                if (this.get(id) === value) return this;
                super.set(id, value);
                for (const listener of typeof value === "string" ? varcStringChangeListeners : varcIntChangeListeners) listener(id);
                return this;
            }
        })();
        for (const id of [335, 359, 363, 417]) vars.set(id, "");
        const search: { text?: string } = {};
        const sent: string[] = [];
        let group = 0, picked = "", keys = 0;
        /** What takes the keys: a prompt, and with it All Settings' search (varc 11); or that alone, the World Map's (190), or the chat. */
        const boxes = () => {
            const prompt = Number(vars.get(5) ?? -1) > 0 ? [359] : [];
            return vars.get(11) ? [...prompt, 417] : vars.get(190) ? [363] : prompt.length ? prompt : [335];
        };
        const line = () => String(vars.get(boxes()[0]));
        const varManager = {
            getVarcInt: (id: number) => vars.get(id) ?? -1,
            setVarcInt: (id: number, value: number) => vars.set(id, value),
            getVarcString: (id: number) => vars.get(id),
            setVarcString: (id: number, text: string) => vars.set(id, text),
            getVarbit: () => 0, varcStringChangeListeners, varcIntChangeListeners,
            get varcStrings() { return new Map([...vars].filter(([, value]) => typeof value === "string")); },
        };
        const inputManager = new InputManager();
        const keyboard = new MobileChatKeyboard({ inputManager, varManager, getSearchText: () => search.text } as any);
        const input = () => dom.window.document.querySelector("input")!;
        /** Scripts 73, 112, 1737 and 3876 with 74, and a dialogue option's 57. */
        const executeScriptListener = (_w: unknown, [script]: number[], { keyTyped, keyPressed }: any = {}) => {
            const char = String.fromCharCode(keyPressed);
            keys++;
            if (script === 57) picked += keyTyped === 85 ? "<" : /[12]/.test(char) ? char : "";
            if (script === 73) for (const box of boxes()) {
                const text = String(vars.get(box));
                if (keyTyped === 85) vars.set(box, text.slice(0, -1));
                else if (keyTyped === 84) {
                    if (box === 417) continue; // a search box keeps its text
                    if (text) sent.push(text);
                    vars.set(box, "").set(5, 0);
                } else if (box === 359 && !(vars.get(5) === 7 ? /\d/ : /[\w -]/).test(char)) {
                    continue; // an amount takes digits only, a name no accents
                } else if (isPrintableChar(keyPressed) && text.length < (box === 359 ? Number(vars.get(216)) : 80)) {
                    vars.set(box, text + char);
                }
            }
        };
        const options = [1, 2].map((number) => ({
            uid: (458 << 16) | (4 + number), children: [{ childIndex: 6, text: `${number}:` }], eventHandlers: { onKey: { scriptId: 1632 } },
        }));
        const deps: any = {
            getVarManager: () => varManager, executeScriptListener,
            getCs2Vm: () => ({
                context: { loadScript: (id: number) => (id === 73 ? { instructions: [Opcodes.INVOKE], intOperands: [74] } : { instructions: [] }) },
                invokeEventHandler: (_w: unknown, _type: string, key: any) => { picked += String.fromCharCode(key.keyPressed); },
            }),
            getPendingInputDialogAction: () => null, getPendingTradeQuantityAction: () => null,
            setPendingInputDialogAction: () => {}, setPendingTradeQuantityAction: () => {},
            getCustomInterfaces: () => ({
                handleSearchKeyEvents: (keys: Iterable<{ keyTyped: number; keyPressed: number }>) => {
                    if (search.text === undefined) return false;
                    for (const { keyTyped, keyPressed } of keys) {
                        search.text = keyTyped === 85 ? search.text.slice(0, -1) : search.text + String.fromCharCode(keyPressed);
                    }
                    return true;
                },
            }),
        };
        const frame = () => {
            const manager: any = {
                rootInterface: 161, interfaceParents: new Map(group ? [[1, { group }]] : []), findWidget: () => undefined, getAllGroupRoots: () => [],
                getGroup: () => ({ widgetsByUid: new Map(options.map((option) => [option.uid, option])) }),
                isEffectivelyHidden: () => false, getActiveShortcutWidgets: () => [],
            };
            const allRoots = [{ uid: 162 << 16, onKey: [73] }, ...(group === 219 ? [{ uid: (219 << 16) | 1, onKey: [57] }] : [])];
            processWidgetKeyboardInput(deps, { input: inputManager, mx: 0, my: 0, allRoots, visibleMap: new Map(), getStaticChildren: () => [] } as any, manager);
            inputManager.onFrameEnd();
        };
        const change = (value: string) => {
            input().value = value;
            input().dispatchEvent(new dom.window.Event("input"));
        };
        const composition = (type: string, data = "") => input().dispatchEvent(new dom.window.CompositionEvent(type, { data }));
        let composed: { before: string; field: string } | undefined;
        const word = (text: string) => {
            // As in Chromium: a field changed in the middle of a word takes the whole word again.
            if (composed?.field !== input().value) {
                composed = { before: input().value, field: "" };
                composition("compositionstart");
            }
            composition("compositionupdate", text);
            change(composed!.before + text);
            composed!.field = input().value;
        };
        run({
            keyboard, vars, search, sent, line, frame, change, word,
            open: (id) => { group = id; picked = ""; },
            picked: () => picked, keys: () => keys,
            compose: (text) => { for (let i = 1; i <= text.length; i++) { word(text.slice(0, i)); frame(); } },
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
    keyboard.show("");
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
    keyboard.show("");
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

    edit(`${"x".repeat(70)} yew`);
    edit(`sell all ${"x".repeat(70)} yew`);
    assert.equal(line(), `sell a${"x".repeat(70)} yew`, "a full line loses nothing to words put in front");
}));

test("a long text put in front of a letter is cut to what fits, and entered only once", () => phoneChat(({ keyboard, vars, edit, keys, line }) => {
    const put = (before: string, pasted: string, after: string, expected: string) => {
        edit(before + after);
        const start = keys();
        edit(before + pasted + after);
        assert.equal(line(), expected);
        assert.ok(keys() - start < pasted.length + 50, `${keys() - start} keys`);
    };
    keyboard.show("");
    put("h", "a".repeat(400), "i", `h${"a".repeat(78)}i`);
    vars.set(5, 1).set(216, 12); // a name of 12 letters, without commas
    keyboard.show("");
    put("bob", "a,".repeat(200), "smith", "bobaaaasmith");
}));

test("a character refused in the middle leaves the caret where it is", () => phoneChat(({ keyboard, edit, frame, field, line }) => {
    keyboard.show("");
    edit("dont");
    const input = document.querySelector("input")!;
    input.setSelectionRange(3, 3);
    for (const char of ["\u2019", "'"]) {
        const caret = input.selectionEnd!;
        input.value = field().slice(0, caret) + char + field().slice(caret);
        input.setSelectionRange(caret + 1, caret + 1);
        input.dispatchEvent(new window.Event("input"));
        frame();
    }
    assert.deepEqual([line(), field()], ["don't", "don't"]);
}));

test("the caret stays behind what a full line took of a text put into its middle", () => phoneChat(({ keyboard, vars, edit, frame, field, line }) => {
    vars.set(5, 2).set(216, 12);
    keyboard.show("");
    const input = document.querySelector("input")!;
    for (const [name, expected, caret] of [["bobsmith12", "bobxysmith12", 5], ["bobsmith1234", "bobsmith1234", 3]] as const) {
        edit(name);
        input.value = `bobxyz${name.slice(3)}`;
        input.setSelectionRange(6, 6);
        input.dispatchEvent(new window.Event("input"));
        frame();
        assert.deepEqual([line(), field(), input.selectionStart], [expected, expected, caret]);
    }
}));

test("the phone keyboard starts from the line that is open", () => phoneChat(({ keyboard, vars, edit, line }) => {
    vars.set(335, "half a message");
    keyboard.showFromGesture();
    edit("half a messages");
    assert.equal(line(), "half a messages");

    // Scripts 107 and 1838: a prompt opens, with its own text and limit, over the unsent message.
    vars.set(5, 2).set(359, "").set(216, 12);
    keyboard.show("");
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
    keyboard.show("");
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
    keyboard.show("");
    vars.set(5, 0);
    frame();
    type("more than ten");
    assert.equal(line(), "more than ten", "a prompt that closed with nothing typed leaves its limit behind");

    // A letter the line refuses: the first Backspace takes the last one the player sees.
    vars.set(5, 7).set(216, 3).set(359, "");
    keyboard.show("");
    type("12345");
    edit(field().slice(0, -1));
    assert.deepEqual([line(), field()], ["12", "12"]);

    // The settings search has a line of its own, and Enter leaves it alone.
    vars.set(5, 0).set(11, 1);
    keyboard.show("");
    type("sound");
    enter();
    frame();
    edit("soun");
    assert.equal(line(), "soun");
}));

test("a word the phone's keyboard is composing is entered once", () => phoneChat(({ keyboard, vars, sent, type, change, compose, commit, enter, frame, field, line }) => {
    // A comma the amount refuses, and digits composed after it.
    vars.set(5, 7).set(216, 10);
    keyboard.show("");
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
    commit();
    assert.deepEqual([sent.slice(3), line(), field()], [["hi", "yo"], "", ""]);

    // Enter leaves the word open, and the keyboard puts the next one in its place before the game sends it.
    compose("bank");
    enter();
    compose("yew");
    assert.deepEqual([sent.at(-1), line(), field()], ["bank", "yew", "yew"]);
}));

test("a word left open by Enter isn't entered again", () => phoneChat(({ keyboard, vars, sent, compose, word, commit, enter, frame, field, line }) => {
    keyboard.showFromGesture();
    for (const [message, next, left, what] of [
        ["hello", ["hellow", "hellowo"], "wo", "the keyboard goes on with it"],
        ["hello", ["hello"], "", "or finishes it as it is"],
        ["hello", ["hell", "hellx"], "x", "or takes a letter back first"],
        ["hello", ["hallo", "hallo you"], " you", "or corrects it"],
        ["helo", ["hello"], "", "or adds a letter to it"],
        ["helo", ["helogz", "hellogz"], "gz", "or goes on with it first"],
        ["i", ["I"], "", "or gives it a capital"],
        ["hte", ["the"], "", "or puts its letters right"],
        ["hello", ["h", "ha", "hat"], "hat", "a new word in its place"],
        ["ok", ["b", "be"], "be", "in place of a short one"],
        ["k", ["23"], "23", "or all at once"],
    ] as const) {
        for (const handled of [true, false]) {
            compose(message);
            enter();
            if (handled) frame();
            for (const text of next) word(text);
            commit();
            assert.deepEqual([sent.at(-1), line(), field()], [message, left, left], what);
            vars.set(335, "");
            frame();
        }
    }
}));

test("an accent a name refuses costs no letter before it", () => phoneChat(({ keyboard, vars, type, compose, change, word, commit, field, line }) => {
    vars.set(5, 2).set(216, 12);
    keyboard.show("");
    type("Ren");
    compose("\u00b4"); // a dead key, which its letter then replaces
    change("Ren\u00e9");
    commit();
    type("e");
    assert.deepEqual([line(), field()], ["Rene", "Rene"]);

    vars.set(359, "");
    keyboard.show("");
    type("Ren");
    word("\u00b4");
    word("\u00e9"); // both before the game takes the first
    commit();
    type("e");
    assert.deepEqual([line(), field()], ["Rene", "Rene"]);
}));

test("a character an amount refuses can be taken back in the middle of a word", () => phoneChat(({ keyboard, vars, compose, commit, field, line }) => {
    vars.set(5, 7).set(216, 10);
    keyboard.show("");
    compose("1,5");
    compose("1");
    assert.equal(line(), "1");
    compose("1000");
    commit();
    assert.deepEqual([line(), field()], ["1000", "1000"]);
}));

test("a search behind an amount doesn't take the refused character for it", () => phoneChat(({ keyboard, vars, compose, commit, field, line }) => {
    vars.set(11, 1).set(417, "loot").set(5, 7).set(216, 10);
    keyboard.show("");
    compose("1,5");
    compose("1");
    compose("100");
    commit();
    assert.deepEqual([line(), field()], ["100", "100"]);
}));

test("a letter changed into one the prompt refuses can be corrected in the middle of the word", () => phoneChat(({ keyboard, vars, compose, change, commit, field, line }) => {
    vars.set(5, 2).set(216, 12);
    keyboard.show("");
    compose("e");
    compose("\u00e9"); // empties the prompt, which is still the same one
    change("el");
    commit();
    assert.deepEqual([line(), field()], ["el", "el"]);
}));

test("a prompt that closes in the middle of a word leaves the unsent message alone", () => phoneChat(({ keyboard, vars, compose, word, commit, frame, field, line }) => {
    keyboard.show();
    for (const [draft, name, corrected] of [
        ["hello ", "bob", "rob"],
        ["ok", "book", "boot"], // the message ends as the name does
    ]) {
        vars.set(335, draft).set(5, 2).set(216, 12);
        frame();
        compose(name);
        vars.set(5, 0).set(359, "");
        frame();
        word(corrected);
        commit();
        assert.deepEqual([line(), field()], [draft, draft]);
    }
}));

type Vars = Map<number, number | string>;
const nothing = (vars: Vars) => vars.set(5, 0).set(11, 0).set(190, 0);
const prompt = (text: string) => (vars: Vars) => nothing(vars).set(5, 2).set(216, 12).set(359, text);
const allSettings = (text: string) => (vars: Vars) => nothing(vars).set(11, 1).set(417, text);
const worldMap = (text: string) => (vars: Vars) => nothing(vars).set(190, 1).set(363, text);
for (const [what, unsent, typedIn, opens] of [
    ["a prompt that opens with text in it", "", nothing, prompt("ok")],
    ["the next prompt", "", prompt(""), prompt("ok")],
    ["the next prompt, which opens with the same text", "", prompt(""), prompt("book")],
    ["a prompt after a search", "", allSettings(""), prompt("ok")],
    ["the unsent message after All Settings' search", "ok", allSettings(""), nothing],
    ["the unsent message after the World Map's search", "ok", worldMap(""), nothing],
    ["All Settings' search", "", nothing, allSettings("ok")],
    ["the World Map's search", "", nothing, worldMap("ok")],
    ["a line that a script has changed", "", nothing, (vars: Vars) => vars.set(335, "ook")],
] as const) {
    test(`a word typed for another line isn't corrected in ${what}`, () => phoneChat(({ keyboard, vars, compose, word, commit, frame, field, line }) => {
        const texts = () => [335, 359, 363, 417].map((id) => vars.get(id));
        keyboard.show();
        typedIn(vars.set(335, unsent));
        frame();
        compose("book");
        assert.equal(line(), "book");
        opens(vars);
        frame();
        const [text, before] = [line(), texts()];
        word("boot");
        frame();
        assert.deepEqual(texts(), before);
        word("boots"); // what follows is for the line that is open now
        commit();
        assert.deepEqual([line(), field()], [`${text}s`, `${text}s`]);
    }));
}

test("a word typed for another line isn't corrected in a custom interface's search, or in the chat after one", () => phoneChat(({ keyboard, vars, search, compose, word, commit, frame, field, line }) => {
    keyboard.show();
    compose("book");
    search.text = "ok";
    frame();
    word("boot");
    commit();
    assert.deepEqual([search.text, field(), line()], ["ok", "ok", "book"]);

    vars.set(335, "ok");
    compose("book");
    assert.equal(search.text, "okbook");
    search.text = undefined;
    frame();
    word("boot");
    commit();
    assert.deepEqual([line(), field()], ["ok", "ok"]);
}));

test("a word isn't corrected in a custom interface's search that has closed and opened again with the same text", () => phoneChat(({ keyboard, search, compose, word, commit, frame, field }) => {
    keyboard.show();
    search.text = "";
    frame();
    compose("ok");
    for (const text of [undefined, "ok"]) {
        search.text = text;
        frame();
    }
    word("oh");
    commit();
    assert.deepEqual([search.text, field()], ["ok", "ok"]);
}));

test("a word that was sent, or whose line was emptied, isn't corrected in the next text", () => phoneChat(({ keyboard, vars, sent, compose, word, commit, enter, frame, field, line }) => {
    keyboard.show();
    compose("book");
    enter();
    frame();
    vars.set(335, "ok");
    word("boot");
    commit();
    assert.deepEqual([sent, line(), field()], [["book"], "ok", "ok"]);

    for (const wait of [frame, () => {}]) {
        vars.set(335, "");
        frame();
        compose("book");
        vars.set(335, "");
        wait();
        vars.set(335, "book");
        word("boot");
        commit();
        assert.deepEqual([line(), field()], ["book", "book"]);
    }
}));

test("a word that goes on in the chat after its prompt closed is one word", () => phoneChat(({ keyboard, vars, compose, word, commit, frame, field, line }) => {
    keyboard.show();
    vars.set(5, 2).set(216, 12);
    frame();
    compose("boo");
    vars.set(5, 0);
    frame();
    word("book");
    frame();
    assert.equal(line(), "k");
    word("look"); // the b went to the prompt
    frame();
    assert.equal(line(), "k");
    word("loot");
    commit();
    assert.deepEqual([line(), field()], ["t", "t"]);
}));

test("a letter put in front of a closed prompt's is for the chat only behind one of the chat's", () => phoneChat(({ keyboard, vars, word, commit, frame, field, line }) => {
    keyboard.show();
    vars.set(216, 12);
    for (const [chat, prompt, corrected, expected] of [["o", "ok", "oak", "oa"], ["", "ok", "Ook", ""]]) {
        vars.set(335, "").set(359, "");
        frame();
        if (chat) word(chat);
        frame();
        vars.set(5, 2);
        word(prompt);
        frame();
        vars.set(5, 0);
        frame();
        word(corrected);
        commit();
        assert.deepEqual([line(), field()], [expected, expected]);
    }
}));

test("a word changed while a prompt was open isn't corrected in the chat, which still has it as it was", () => phoneChat(({ keyboard, vars, compose, word, commit, frame, field, line }) => {
    keyboard.show();
    compose("hel");
    vars.set(5, 2).set(216, 12);
    frame();
    word("he");
    frame();
    vars.set(5, 0);
    frame();
    word("ha");
    commit();
    assert.deepEqual([line(), field()], ["hel", "hel"]);
}));

test("the caret isn't put into another line's text because that ends alike", () => phoneChat(({ keyboard, vars, type, frame, field }) => {
    keyboard.show();
    const input = document.querySelector("input")!;
    vars.set(335, "ok").set(5, 2).set(216, 12);
    frame();
    type("book");
    input.setSelectionRange(2, 2); // bo|ok
    vars.set(5, 0);
    frame();
    assert.deepEqual([field(), input.selectionStart], ["ok", 2]);
}));

test("a Backspace after the prompt that refused the last letter closed is for the chat", () => phoneChat(({ keyboard, vars, compose, word, commit, frame, field, line }) => {
    vars.set(335, "gz").set(5, 7).set(216, 10);
    keyboard.show();
    compose("ho");
    word("h"); // the amount never had the letters
    frame();
    vars.set(5, 0);
    frame();
    assert.equal(line(), "gz");
    word("");
    commit();
    assert.deepEqual([line(), field()], ["g", "g"]);
}));

test("a search that opens with the unsent message's text is corrected as itself, not as the word typed there", () => phoneChat(({ keyboard, vars, edit, compose, word, commit, field, line }) => {
    vars.set(335, "ok").set(11, 1).set(417, "ok");
    keyboard.show("ok");
    edit("oh");
    assert.deepEqual([line(), field(), vars.get(335)], ["oh", "oh", "ok"]);

    vars.set(11, 0).set(335, "");
    keyboard.show("");
    compose("ok");
    vars.set(11, 1).set(417, "ok");
    keyboard.show("ok");
    word("oh");
    commit();
    assert.deepEqual([line(), field(), vars.get(335)], ["ok", "ok", "ok"]);

    // The same box told twice before a key has shown which it is.
    compose("hi");
    vars.set(11, 0).set(190, 1).set(363, "");
    for (let i = 0; i < 2; i++) keyboard.show("");
    word("hip");
    commit();
    assert.deepEqual([line(), field()], ["p", "p"]);
}));

test("a search isn't taken for the one before it because it opens with the text that one has", () => phoneChat(({ keyboard, vars, compose, word, commit, field, line }) => {
    vars.set(335, "half a message").set(11, 1);
    keyboard.show("");
    compose("ok");
    vars.set(11, 0).set(5, 2).set(216, 12);
    keyboard.show("");
    vars.set(5, 0).set(190, 1).set(363, "ok");
    keyboard.show("ok");
    word("oh");
    commit();
    assert.deepEqual([line(), field()], ["ok", "ok"]);
}));

test("a prompt that opens in the middle of a word gets only the rest of it", () => phoneChat(({ keyboard, vars, compose, word, commit, field, line }) => {
    keyboard.show("");
    compose("hel");
    vars.set(5, 2).set(216, 12);
    keyboard.show("");
    word("hell");
    word("hello");
    commit();
    assert.deepEqual([vars.get(335), line(), field()], ["hel", "lo", "lo"]);
}));

test("a prompt that opens and closes in the middle of a word leaves the rest of it to the chat", () => phoneChat(({ keyboard, vars, compose, word, commit, frame, field, line }) => {
    keyboard.show();
    vars.set(335, "oh ");
    frame();
    compose("hel");
    vars.set(5, 2).set(216, 12);
    frame();
    vars.set(5, 0);
    frame();
    for (const text of ["he", "hey"]) {
        word(text);
        frame();
    }
    commit();
    assert.deepEqual([line(), field()], ["oh hey", "oh hey"]);
}));

test("a letter typed just before a prompt opens is the only one the prompt gets", () => phoneChat(({ keyboard, vars, type, change, frame, field, line }) => {
    keyboard.show("");
    type("half a messag");
    change("half a message");
    vars.set(5, 2).set(216, 12);
    keyboard.show(""); // the script runs before the game takes the letter
    frame();
    assert.deepEqual([vars.get(335), line(), field()], ["half a messag", "e", "e"]);
}));

test("a prompt that takes another's place in the middle of a word gets only what is typed there", () => phoneChat(({ keyboard, vars, compose, change, commit, frame, field, line }) => {
    vars.set(5, 7).set(216, 10);
    keyboard.show("");
    compose("15");
    vars.set(359, "");
    frame();
    change("152"); // the keyboard goes on with its word
    frame();
    change("1520");
    commit();
    assert.deepEqual([line(), field()], ["20", "20"]);
}));

test("a word that is never finished doesn't stop the field from following the game's line", () => phoneChat(({ keyboard, vars, compose, frame, field }) => {
    const cleared = (what: string) => {
        vars.set(335, "");
        frame();
        assert.equal(field(), "", what);
    };
    keyboard.showFromGesture();
    compose("hel");
    document.querySelector("input")!.blur();
    cleared("the keyboard was closed");

    keyboard.showFromGesture();
    compose("hel");
    document.querySelector("input")!.remove();
    keyboard.showFromGesture();
    cleared("the field was replaced");
}));

test("letters entered again by an edit pick no option, and a number typed on an empty line does", () => phoneChat(({ keyboard, vars, open, picked, edit, line }) => {
    for (const group of [458, 219]) {
        open(group);
        vars.set(335, "a2 chairs");
        keyboard.show("a2 chairs");
        edit("2 chairs");
        assert.deepEqual([picked(), line()], ["", "2 chairs"], "only the a is deleted");
        edit("");
        edit("2 chairs");
        assert.deepEqual([picked(), line()], ["", "2 chairs"], "words a suggestion puts in at once");
        edit("");
        open(group);
        edit("2");
        assert.equal(picked(), "2");
        vars.set(335, "");
    }
}));

test("a number that picked an option is gone from the field", () => phoneChat(({ keyboard, open, picked, edit, field, line }) => {
    open(458);
    keyboard.show("");
    edit("2");
    edit(`1${field()}`); // the caret stands before what is left of it
    edit(`${field()} hi 2`);
    assert.deepEqual([picked(), line()], ["21", " hi 2"]);
}));

test("numbers that picked options leave room for the next letters", () => phoneChat(({ keyboard, vars, type, line }) => {
    keyboard.show("");
    vars.set(11, 1); // something else than the chat line takes the keys
    type("1".repeat(90));
    vars.set(11, 0);
    type("h");
    assert.equal(line(), "h");
}));

test("letters an amount refuses leave room for its digits", () => phoneChat(({ keyboard, vars, type, field, line }) => {
    vars.set(5, 7).set(216, 10);
    keyboard.show("");
    type("12");
    for (const letter of "abcdefghijkl") type(letter);
    type("5");
    assert.deepEqual([line(), field().at(-1)], ["125", "5"]);
}));

test("a search box filled to its limit can still be edited", () => phoneChat(({ keyboard, vars, type, edit, field, line }) => {
    vars.set(11, 1);
    keyboard.show("");
    type("a".repeat(50));
    edit(field().slice(0, -2));
    assert.equal(line().length, 48);
}));

test("the commas of a pasted amount take no room", () => phoneChat(({ keyboard, vars, edit, line }) => {
    vars.set(5, 7).set(216, 10);
    keyboard.show("");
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

test("a search box takes the keys whatever the chat holds", () => phoneChat(({ keyboard, vars, search, type, edit, frame, field, line }) => {
    // On the desktop layout a tap on the chat brings the keyboard up, and no script says when a search gets the keys.
    const draft = "x".repeat(80);
    for (const varc of [11, 190]) {
        vars.set(335, draft);
        keyboard.show();
        vars.set(varc, 1);
        type("sound");
        edit(field().slice(0, -2));
        assert.deepEqual([line(), field(), vars.get(335)], ["sou", "sou", draft]);
        vars.set(varc, 0);
        frame();
        edit(field().slice(0, -1));
        assert.equal(line(), draft.slice(1), "the chat again");
    }

    vars.set(335, draft);
    keyboard.show();
    search.text = "";
    type("sound");
    edit(field().slice(0, -2));
    assert.deepEqual([search.text, field(), line()], ["sou", "sou", draft]);
    search.text = undefined;
    frame();
    assert.equal(field(), draft);
}));

test("before a key is pressed the field shows the line that is open now", () => phoneChat(({ keyboard, vars, type, frame, field, line }) => {
    vars.set(335, "hi").set(190, 1).set(5, 0);
    keyboard.show(""); // a script opens the World Map's empty search
    assert.equal(field(), "");
    type("bank");
    vars.set(5, 1).set(216, 12).set(359, "Zezima");
    frame();
    assert.equal(field(), "Zezima", "a prompt opens over the search");
    vars.set(5, 0);
    frame();
    assert.equal(field(), "bank", "and closes again");
    vars.set(363, "").set(190, 0);
    frame();
    assert.deepEqual([field(), line()], ["hi", "hi"], "the search closes empty");
}));

for (const tap of ["show", "showFromGesture"] as const) {
    test(`a tap on the chat (${tap}) starts from its line after a search closed with its text left in`, () => phoneChat(({ keyboard, vars, type, edit, frame, field, line }) => {
        vars.set(335, "hi ").set(190, 1);
        keyboard[tap]();
        type("varock");
        keyboard[tap]();
        type("s");
        edit(field().slice(0, -1));
        assert.deepEqual([line(), field(), vars.get(335)], ["varock", "varock", "hi "], "the search is still open");
        vars.set(190, 0);
        frame();
        keyboard[tap]();
        assert.equal(field(), "hi ");
        type("hey");
        assert.deepEqual([line(), field(), vars.get(363)], ["hi hey", "hi hey", "varock"]);
    }));
}

test("the box that takes the keys is found again after another had some", () => phoneChat(({ keyboard, vars, search, open, type, edit, change, enter, frame, field, line }) => {
    // A letter typed right after an amount's Enter still goes to the chat, and the next to the search behind it.
    search.text = "so";
    vars.set(5, 7).set(216, 10);
    keyboard.show("");
    type("25");
    enter();
    change("25t");
    frame();
    type("un");
    edit(field().slice(0, -1));
    assert.deepEqual([vars.get(335), search.text, field()], ["t", "sou", "sou"]);

    // The build menu types into the chat line, with a prompt open as well.
    search.text = undefined;
    vars.set(335, "").set(5, 7);
    keyboard.show("");
    type("13");
    open(458);
    type("bed");
    edit(field().slice(0, -1));
    assert.deepEqual([vars.get(335), line(), field()], ["be", "13", "be"]);
    open(0);
    type("5");
    assert.deepEqual([vars.get(335), line(), field()], ["be", "135", "135"]);
}));

test("Backspace reaches a search box whose text the field doesn't show yet", () => phoneChat(({ keyboard, vars, type, frame, field, line }) => {
    vars.set(11, 1).set(417, "so");
    keyboard.show(); // from the chat, on the desktop layout
    assert.equal(field(), "");
    document.querySelector("input")!.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Backspace", cancelable: true }));
    frame();
    assert.equal(line(), "s");
    type("ea");
    assert.deepEqual([line(), field()], ["sea", "sea"]);
}));
