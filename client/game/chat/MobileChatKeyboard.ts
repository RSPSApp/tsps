import type { InputManager, KeyEvent } from "../InputManager";
import type { VarManager } from "../../rs/config/vartype/VarManager";
import { isMobileMode, isTouchDevice } from "../../common/utils/DeviceUtil";
import { isPrintableChar } from "../../rs/cs2/handlers/StringOps";
import {
    CHATINPUT,
    MESLAYERINPUT,
    MESLAYERMODE,
    OSM_CHAT_KEYBOARD,
    SNAPSHOT_OPEN,
} from "../../runelite/api/gameval/VarClientID";

const OSRS_KEY_ENTER = 84;
const OSRS_KEY_BACKSPACE = 85;

/** A custom interface's search box, among the lines that are varcs. */
const SEARCH_BOX = -1;

/** Where an edit starts, and where what it replaced ends in the old text and in the new. */
function changed(old: string, next: string): [from: number, end: number, to: number] {
    let from = 0, end = old.length, to = next.length;
    while (from < end && next[from] === old[from]) from++;
    while (to > from && end > from && next[to - 1] === old[end - 1]) { end--; to--; }
    return [from, end, to];
}

/** Whether a composed word is a new one in the place of the old, rather than that one corrected or taken back. */
function isNewWord(word: string, old: string): boolean {
    const sameStart = word[0].toLowerCase() === old[0].toLowerCase();
    return word.length === 1 ? !sameStart || old.length > 2 : !sameStart && word.length !== old.length;
}

export type MobileChatKeyboardDeps = {
    inputManager: InputManager;
    varManager: VarManager;
    /** The text of a custom interface's search box, while that takes the keys. */
    getSearchText: () => string | undefined;
};

/**
 * Soft-keyboard bridge for mobile chat (CS2 mobile_keyboardshow / hide).
 * Uses a near-invisible HTML input focused under the tap gesture when possible.
 */
export class MobileChatKeyboard {
    private input?: HTMLInputElement;
    private open = false;
    /**
     * The field's text as the game last took it, and its place in the game's line: `before`, then what each
     * letter `added` to it, which is nothing for one that was refused or picked an option. The letters up to
     * `own` are another line's (sent by Enter, or composed before a prompt opened or closed).
     */
    private typed = { field: "", added: [] as string[], own: 0, before: "" };
    /** The line that takes the keys, if it isn't the prompt's or the chat's: its varc, or its text until a key tells the varc. */
    private taker?: { place: string; varc?: number; text?: string };
    /** The word the phone's keyboard is composing. Changing the field then could make it enter the word twice. */
    private word?: string;
    /** True around the deliberate blur() in focusInput(true), so the blur handler does not reset. */
    private refocusing = false;

    constructor(private readonly deps: MobileChatKeyboardDeps) {
        deps.inputManager.onKeysProcessed = () => {
            if (!this.open) return;
            // Nothing tells that a search box has closed, but an empty one may have.
            if (this.taker?.varc !== undefined && !this.gameLine()) this.taker = undefined;
            this.follow();
            if (this.word === undefined) this.setField(this.gameLine());
        };
    }

    get isOpen(): boolean {
        return this.open;
    }

    /** Script 2251 hides the keyboard when varc 1226 is 1; the chat button is a toggle. */
    get toggleWillClose(): boolean {
        return this.deps.varManager.getVarcInt(OSM_CHAT_KEYBOARD) === 1;
    }

    /** A script opens the keyboard with the text of the line it is for. */
    show(text?: string): void {
        if (!this.canShow()) return;
        this.initToggle();
        this.ensureInput();
        // Without a text it is a tap: the last box may have closed with its text left in. If it is still
        // open, the next key finds it again.
        if (text === undefined) this.taker = undefined;
        else if (text !== this.gameLine()) this.taker = { place: this.place(), text };
        if (this.word === undefined) this.setField(this.gameLine());
        this.open = true;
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
        this.ensureInput();
        if (this.taker?.varc !== undefined) this.taker = undefined; // as in show(), but a script's text may be there first
        this.setField(this.gameLine());
        this.open = true;
        this.focusInput(true);
    }

    /** Another one once a prompt or a search opens or closes: the keys may go to another line then. */
    private place(): string {
        const vars = this.deps.varManager;
        return [vars.getVarcInt(MESLAYERMODE), vars.getVarcInt(SNAPSHOT_OPEN), this.deps.getSearchText() !== undefined].join();
    }

    /** The text of the line the keys go to, as far as is known before one is pressed. */
    private gameLine(): string {
        const vars = this.deps.varManager;
        const { place, varc, text } = this.taker ?? {};
        if (place === this.place()) return (varc === undefined ? text : vars.getVarcString(varc)) ?? "";
        const prompt = vars.getVarcInt(MESLAYERMODE) > 0;
        return (prompt ? undefined : this.deps.getSearchText()) ??
            vars.getVarcString(prompt ? MESLAYERINPUT : CHATINPUT) ?? "";
    }

    /** The field starts again from the game's line, once that has every edit. */
    private setField(text: string): void {
        if (this.deps.inputManager.keyEvents.some((key) => key.edit)) return;
        const input = this.input!;
        if (input.value !== text) {
            const behindCaret = input.value.slice(input.selectionEnd!);
            input.value = text;
            if (behindCaret && text.endsWith(behindCaret)) {
                const caret = text.length - behindCaret.length;
                input.setSelectionRange(caret, caret);
            }
        }
        this.word = undefined; // changing the field drops the word, without a compositionend
        this.typed = { field: text, added: text.split(""), own: 0, before: "" };
    }

    /**
     * Where the line isn't what the edits made of it, the field's text is another line's, up to the part
     * that is this one's.
     */
    private follow(line = this.gameLine()): void {
        const { field, added, before } = this.typed;
        if (line === before + added.join("")) return;
        const mine = field.endsWith(line) ? line : "";
        const own = field.length - mine.length;
        this.typed = { field, added: [...Array<string>(own).fill(""), ...mine.split("")], own, before: mine ? "" : line };
    }

    /**
     * The keys that bring an edit of the field into the game's line, wherever it was made. The game takes
     * them one by one, so each follows from what the line really is after the one before.
     */
    private *keysFor(next: string, word?: string, again = false): Generator<KeyEvent> {
        if (!again) this.follow();
        let { field, added, own, before } = this.typed;
        let [from, end, to] = changed(field, next);
        let backspaces = 0;
        if (from < own) {
            const start = next.length - (word?.length ?? 0);
            const newWord = !!word && start < own && next.endsWith(word) && isNewWord(word, field.slice(start, own));
            if (newWord || from < next.length) {
                // A correction of another line's text, such as a message that is already sent, is left out. What
                // stands behind that text is for this line, and so is a new word in the place of its last one.
                const corrected = newWord ? start : end < own ? own + to - end : Math.min(own, next.length);
                field = next.slice(0, corrected) + field.slice(own);
                added = [...Array<string>(corrected).fill(""), ...added.slice(own)];
                own = corrected;
                [from, end, to] = changed(field, next);
            } else {
                if (!again) backspaces = own - from; // even if the line seems empty: it may be the wrong one
                before = before.slice(0, from - own);
                own = from;
            }
        }
        const letters = [
            ...before.split(""),
            ...added.slice(0, from),
            ...next.slice(from, to).split("").map((letter) => (isPrintableChar(letter.charCodeAt(0)) ? letter : "")),
            ...added.slice(end),
        ];

        const wanted = letters.join("");
        let line = this.gameLine();
        let same = 0;
        while (same < line.length && line[same] === wanted[same]) same++;
        backspaces = Math.max(backspaces, line.length - same);
        // One key is a key press, and a number picks an option. More of them, such as the letters behind
        // an edit entered again, only change the text.
        const textOnly = again || backspaces + wanted.length - same > 1;
        let length = 0;
        let lost = 0;
        for (let i = -backspaces; i < letters.length; i++) {
            const letter = letters[i] ?? ""; // none for the Backspaces, which come first
            length += letter.length;
            if (i >= 0 && (!letter || length <= same)) continue;
            line = this.gameLine();
            const lines = this.lines();
            yield letter
                ? { keyTyped: -1, keyPressed: letter.charCodeAt(0), code: "Unidentified", textOnly }
                : { keyTyped: OSRS_KEY_BACKSPACE, keyPressed: 0, code: "Backspace", textOnly };
            const now = this.gameLine();
            if (now === line && this.findTaker(lines, letter)) {
                yield* this.keysFor(next, word, true);
                return;
            }
            if (letter) letters[i] = now.startsWith(line) ? now.slice(line.length) : "";
            if (letter && !letters[i] && i >= before.length + to) lost++;
        }
        if (lost && to > from) {
            // A full line takes as much of an insertion as fits, not at the cost of the text behind it:
            // the last letters it took make room.
            let fits = to;
            while (fits > from && lost > 0) if (letters[before.length + --fits]) lost--;
            yield* this.keysFor(next.slice(0, fits) + next.slice(to), word, true);
            return;
        }
        added = letters.splice(before.length);
        this.typed = { field: next, added, own, before: letters.join("") };
    }

    /** Whatever a key may have changed. */
    private lines(): Map<number, string> {
        return new Map(this.deps.varManager.varcStrings).set(SEARCH_BOX, this.deps.getSearchText() ?? "");
    }

    /** Whether the key changed another line than the expected one: that line is followed from here on. */
    private findTaker(before: Map<number, string>, letter: string): boolean {
        const prompt = this.deps.varManager.getVarcInt(MESLAYERMODE) > 0 && before.get(MESLAYERINPUT);
        for (const [varc, text] of this.lines()) {
            const old = before.get(varc) ?? "";
            if (text === old || text !== (letter ? old + letter : old.slice(0, -1))) continue;
            // A search behind a prompt takes the keys as well, and some that the prompt refuses.
            if (prompt && varc !== MESLAYERINPUT && varc !== CHATINPUT) continue;
            this.taker = varc === SEARCH_BOX ? undefined : { place: this.place(), varc };
            this.follow(old);
            return true;
        }
        return false;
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
            const text = input.value, word = this.word;
            if (this.open) this.deps.inputManager.enqueueEdit(() => this.keysFor(text, word));
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                this.deps.inputManager.enqueueOsrsKeyPress(OSRS_KEY_ENTER, "Enter");
            } else if (event.key === "Backspace" && !input.value) {
                // The field has nothing to take back, but the line that gets the key may not be the one it shows.
                this.deps.inputManager.enqueueOsrsKeyPress(OSRS_KEY_BACKSPACE, "Backspace");
            }
        });
        for (const type of ["compositionstart", "compositionupdate"] as const) {
            input.addEventListener(type, (event) => { this.word = event.data ?? ""; });
        }
        input.addEventListener("compositionend", () => { this.word = undefined; });
        // iOS's Done blurs the input without running hide(); reset the toggle's varc so the next
        // tap on a search field still counts as "will show" rather than "will close".
        input.addEventListener("blur", () => {
            this.word = undefined;
            if (!this.refocusing) this.deps.varManager.setVarcInt(OSM_CHAT_KEYBOARD, 0);
        });
        document.body.appendChild(input);
        this.input = input;
        this.word = undefined;
        return input;
    }
}
