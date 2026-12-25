import type { InputManager } from "../InputManager";
import type { VarManager } from "../../rs/config/vartype/VarManager";
import { isMobileMode, isTouchDevice } from "../../common/utils/DeviceUtil";
import { isPrintableChar } from "../../rs/cs2/handlers/StringOps";
import {
    CHATINPUT,
    MESLAYERINPUT,
    MESLAYERMODE,
    OSM_CHAT_KEYBOARD,
} from "../../runelite/api/gameval/VarClientID";

/** The chat line's limit in its key script (74). */
const CHAT_MAX_LENGTH = 80;
const OSRS_KEY_ENTER = 84;
const OSRS_KEY_BACKSPACE = 85;

export type MobileChatKeyboardDeps = {
    inputManager: InputManager;
    varManager: VarManager;
};

/**
 * Soft-keyboard bridge for mobile chat (CS2 mobile_keyboardshow / hide).
 * Uses a near-invisible HTML input focused under the tap gesture when possible.
 */
export class MobileChatKeyboard {
    private input?: HTMLInputElement;
    private open = false;
    /** The game's line as the keys sent so far leave it. */
    private line = "";
    /** The field's text that went to another line: sent by Enter, or composed before a prompt opened or closed. */
    private entered = "";
    /** The game's line when Enter was pressed, until the game has handled the key. */
    private enteredLine = "";
    /** The game's line when it was last read; no text while the field still has to start again from it. */
    private seen: { prompt: boolean; text?: string } = { prompt: false };
    /** The phone's keyboard is composing a word. Changing the field then could make it enter the word twice. */
    private composing = false;
    /** True around the deliberate blur() in focusInput(true), so the blur handler does not reset. */
    private refocusing = false;

    constructor(private readonly deps: MobileChatKeyboardDeps) {
        deps.inputManager.onKeysProcessed = () => this.followGameLine();
    }

    get isOpen(): boolean {
        return this.open;
    }

    /** Script 2251 hides the keyboard when varc 1226 is 1; the chat button is a toggle. */
    get toggleWillClose(): boolean {
        return this.deps.varManager.getVarcInt(OSM_CHAT_KEYBOARD) === 1;
    }

    /** A script says which line it opens the keyboard for: its text and maximum length. */
    show(text?: string, maxLength?: number): void {
        if (!this.canShow()) return;
        this.initToggle();
        this.edit(text, maxLength);
        this.focusInput(false);
    }

    /**
     * Focus from a user activation (the tap's touchend or its compatibility click). A server-run
     * search may already have focused the input outside a gesture, which iOS accepts without
     * opening the keyboard; blurring first makes the in-gesture focus show it.
     */
    showFromGesture(): void {
        if (!this.canShow()) return;
        this.initToggle();
        this.edit();
        this.focusInput(true);
    }

    /** The line the typed keys go to: an open chatbox prompt's, else the chat line. */
    private gameLine(): { prompt: boolean; text: string } {
        const vars = this.deps.varManager;
        const prompt = vars.getVarcInt(MESLAYERMODE) > 0;
        return { prompt, text: vars.getVarcString(prompt ? MESLAYERINPUT : CHATINPUT) ?? "" };
    }

    private edit(text?: string, maxLength?: number): void {
        const input = this.ensureInput();
        const seen = this.seen = this.gameLine();
        input.value = text ?? seen.text;
        // A prompt limits its line itself, and the commas of a pasted amount don't count there.
        const limit = seen.prompt ? 0 : maxLength ?? CHAT_MAX_LENGTH;
        if (limit > 0) input.maxLength = limit;
        else input.removeAttribute("maxlength");
        this.line = input.value;
        this.entered = this.enteredLine = "";
        this.composing = false; // changing the field drops the word, without a compositionend
        this.open = true;
    }

    /**
     * Runs once the game has handled the keys. Where its line isn't what they should have left (Enter
     * sent it, a prompt opened or closed, a letter was refused), the field starts again from that line,
     * as soon as no word is being composed.
     */
    private followGameLine(): void {
        const input = this.input;
        if (!this.open || !input) return;
        const { prompt, text } = this.gameLine();
        // Another prompt in the place of the last one starts empty.
        const switched = prompt !== this.seen.prompt || (prompt && !text && !!this.seen.text && this.line[0] === this.seen.text[0]);
        if (this.composing && !this.entered) {
            if (switched) {
                // Only what the word gets from here on is for this line.
                this.entered = input.value;
                this.line = "";
            } else if (prompt && text && text !== this.line) {
                this.line = text; // without the characters the prompt refused
                this.seen.text = undefined;
            }
        }
        // Numbers and spaces that picked options, and letters a search box took, aren't in the chat line and
        // may not use up its room. (A clan chat line takes one letter less.)
        if (input.maxLength === CHAT_MAX_LENGTH && input.value.length >= CHAT_MAX_LENGTH && text.length < CHAT_MAX_LENGTH - 1) {
            input.removeAttribute("maxlength");
        }
        if (switched || this.seen.text === undefined ||
            (text !== this.seen.text && (this.entered || text !== this.line))) {
            if (this.composing) this.seen.text = undefined;
            else this.edit();
            return;
        }
        if (this.entered) {
            // Enter left the line as it was, as in a search box.
            this.line = this.enteredLine + this.line;
            this.entered = this.enteredLine = "";
            this.sendEdit(input);
        }
        this.seen = { prompt, text };
    }

    /** Sends the keys that turn the game's line into the field's text, wherever it was edited. */
    private sendEdit(input: HTMLInputElement): void {
        // After Enter only new letters count: a correction would edit a message that is already sent.
        if (!input.value.startsWith(this.entered)) {
            this.composing = false; // none of this word was sent, so the keyboard may enter it again
            return;
        }
        // Characters the line can't take, or has no room for, never got there: no Backspace for them.
        const taken = Array.from(input.value.slice(this.entered.length))
            .filter((char) => isPrintableChar(char.charCodeAt(0))).join("");
        const next = input.maxLength > 0 ? taken.slice(0, input.maxLength) : taken;
        let same = 0;
        while (same < next.length && next[same] === this.line[same]) same++;
        // One key is a key press, and a number picks an option. More of them, such as the letters behind
        // an edit entered again, only change the text.
        const textOnly = this.line.length + next.length - 2 * same > 1;
        for (let i = this.line.length; i > same; i--) {
            this.deps.inputManager.enqueueOsrsKeyPress(OSRS_KEY_BACKSPACE, "Backspace", textOnly);
        }
        for (let i = same; i < next.length; i++) {
            this.deps.inputManager.enqueueTypedChar(next.charCodeAt(i), undefined, textOnly);
        }
        this.line = next;
    }

    private canShow(): boolean {
        return typeof document !== "undefined" && (isMobileMode || isTouchDevice);
    }

    private initToggle(): void {
        // The chat toggle treats an unset (-1) varc as open and would immediately hide it.
        if (this.deps.varManager.getVarcInt(OSM_CHAT_KEYBOARD) < 0) {
            this.deps.varManager.setVarcInt(OSM_CHAT_KEYBOARD, 0);
        }
    }

    private focusInput(force: boolean): void {
        const input = this.input;
        if (!input) return;
        if (force && document.activeElement === input) {
            this.refocusing = true;
            try {
                input.blur();
            } catch {} finally {
                this.refocusing = false;
            }
        }
        try {
            input.focus({ preventScroll: true });
        } catch {
            try {
                input.focus();
            } catch {}
        }
    }

    hide(): void {
        this.open = false;
        this.deps.varManager.setVarcInt(OSM_CHAT_KEYBOARD, 0);
        try {
            this.input?.blur();
        } catch {}
    }

    private ensureInput(): HTMLInputElement {
        if (this.input?.isConnected) return this.input;
        const input = document.createElement("input");
        input.type = "text";
        input.autocomplete = "off";
        input.dataset.mobileChatInput = "true";
        // Keep the native caret above the keyboard so typing cannot pan the game out of view.
        input.style.cssText =
            "position:fixed;top:0;left:0;width:16px;height:16px;font-size:16px;border:0;padding:0;margin:0;opacity:0;pointer-events:none";
        input.addEventListener("input", () => {
            if (this.open) this.sendEdit(input);
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                this.deps.inputManager.enqueueOsrsKeyPress(OSRS_KEY_ENTER, "Enter");
                this.entered = input.value;
                this.enteredLine += this.line;
                this.line = "";
                // Enter ends the word, and the sent text takes no room from what is typed next.
                this.composing = false;
                input.removeAttribute("maxlength");
            }
        });
        input.addEventListener("compositionstart", () => { this.composing = true; });
        input.addEventListener("compositionend", () => { this.composing = false; });
        // iOS's Done blurs the input without running hide(); reset the toggle's varc so the next
        // tap on a search field still counts as "will show" rather than "will close".
        input.addEventListener("blur", () => {
            this.composing = false;
            if (!this.refocusing) this.deps.varManager.setVarcInt(OSM_CHAT_KEYBOARD, 0);
        });
        document.body.appendChild(input);
        this.input = input;
        return input;
    }
}
