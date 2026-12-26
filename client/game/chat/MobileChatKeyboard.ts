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

/**
 * A line, with the text the keyboard's keys left in it. Once anything else has changed the line it is another
 * one, and so is the next prompt: what was typed for one is not the other's, however alike their texts are.
 */
type Line = { text: string };

/** A letter in the field: the line it was for, and what it added there, nothing if it was refused or picked an option. */
type Letter = { line: Line; text: string };

/** The line of letters that are in none. */
const NO_LINE: Line = { text: "" };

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
    /** The field's text as the game last took it, letter by letter. */
    private typed = { field: "", letters: [] as Letter[] };
    /** The lines the field may have letters of, by varc. */
    private readonly known = new Map<number | undefined, Line>();
    /** True while the game handles a key of an edit. Anything that changes a line at another time makes it another one. */
    private typing = false;
    /**
     * The line that takes the keys, if a key has shown its varc or a script told its `text`. The varc is
     * missing while that isn't the text of the line that seems to take them.
     */
    private taker?: { place: string; varc?: number; text?: string };
    /** The word the phone's keyboard is composing. Changing the field then could make it enter the word twice. */
    private word?: string;
    /** True around the deliberate blur() in focusInput(true), so the blur handler does not reset. */
    private refocusing = false;

    constructor(private readonly deps: MobileChatKeyboardDeps) {
        deps.varManager.varcStringChangeListeners.add((varc) => { if (!this.typing) this.known.delete(varc); });
        deps.varManager.varcIntChangeListeners.add((varc) => { if (varc === MESLAYERMODE) this.known.delete(MESLAYERINPUT); });
        deps.inputManager.onKeysProcessed = () => {
            if (!this.open) return;
            // Nothing tells that a search box has closed, but an empty one may have.
            if (this.taker?.varc !== undefined && !this.gameLine()) this.taker = undefined;
            this.line(); // notices that a custom interface's search box has closed, which no listener tells
            if (this.word === undefined) this.setField();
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
        const varc = text === this.gameLine() ? this.varc() : undefined;
        // It may be another box with the same text. In the middle of a word that box doesn't have the field's letters.
        const isTold = varc === undefined || this.word === undefined;
        this.taker = text === undefined ? undefined : { place: this.place(), varc, text: isTold ? text : undefined };
        if (this.word === undefined) this.setField();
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
        if (this.taker?.text === undefined) this.taker = undefined; // as in show(), but a script's text may be there first
        this.setField();
        this.open = true;
        this.focusInput(true);
    }

    /** Another one once a prompt or a search opens or closes: the keys may go to another line then. */
    private place(): string {
        const vars = this.deps.varManager;
        return [vars.getVarcInt(MESLAYERMODE), vars.getVarcInt(SNAPSHOT_OPEN), this.deps.getSearchText() !== undefined].join();
    }

    /** The varc of the line the keys go to, as far as is known before one is pressed. */
    private varc(): number | undefined {
        if (this.taker?.place === this.place()) return this.taker.varc;
        if (this.deps.varManager.getVarcInt(MESLAYERMODE) > 0) return MESLAYERINPUT;
        return this.deps.getSearchText() === undefined ? CHATINPUT : SEARCH_BOX;
    }

    private gameLine(): string {
        const varc = this.varc();
        if (varc === undefined) return this.taker!.text!;
        return (varc === SEARCH_BOX ? this.deps.getSearchText() : this.deps.varManager.getVarcString(varc)) ?? "";
    }

    /** The line the keys go to: the one it was before, unless something else has changed it. */
    private line(text = this.gameLine()): Line {
        if (this.deps.getSearchText() === undefined) this.known.delete(SEARCH_BOX);
        let line = this.known.get(this.varc());
        if (line?.text !== text) this.known.set(this.varc(), line = { text });
        return line!;
    }

    /** The field starts again from the game's line, once that has every edit. */
    private setField(): void {
        if (this.deps.inputManager.keyEvents.some((key) => key.edit)) return;
        const input = this.input!;
        const line = this.line();
        if (input.value !== line.text) {
            // The caret stays in front of the text it was in front of, unless that was another line's.
            // Counted from the end: a full line may have refused some of what was put in before it.
            const behind = input.value.slice(input.selectionEnd!);
            const isMine = this.typed.letters.slice(-behind.length).every((letter) => letter.line === line);
            input.value = line.text;
            if (isMine && line.text.endsWith(behind)) {
                const caret = line.text.length - behind.length;
                input.setSelectionRange(caret, caret);
            }
        }
        this.word = undefined; // changing the field drops the word, without a compositionend
        this.typed = { field: line.text, letters: line.text.split("").map((text) => ({ line, text })) };
    }

    /**
     * The keys that bring an edit of the field into the game's line, wherever it was made. The game takes
     * them one by one, so each follows from what the line really is after the one before. `again` is that
     * line when they are worked out anew in the middle of an edit.
     */
    private *keysFor(next: string, word = "", again?: Line): Generator<KeyEvent> {
        const line = again ?? this.line();
        let { field, letters } = this.typed;
        const start = next.length - word.length;
        const others = letters.findLastIndex((letter) => letter.line !== line) + 1;
        if (word && start < others && next.endsWith(word) && isNewWord(word, field.slice(start))) {
            // The word before went to another line, or is in a message that is already sent. It stays there.
            field = field.slice(0, start) + field.slice(others);
            letters = [...letters.slice(0, start), ...letters.slice(others)];
        }
        const [from, end, to] = changed(field, next);
        const isOther = (i: number) => i < letters.length && letters[i].line !== line;
        const mine = letters.map((letter) => (letter.line === line ? letter.text : "")).join("");
        const before = line.text.slice(0, line.text.length - mine.length);
        const now: Letter[] = [
            ...before.split("").map((text) => ({ line, text })),
            ...letters.slice(0, from),
            ...next.slice(from, to).split("").map((text, i) => {
                // A correction of what another line has is left out, but not what it adds behind that.
                const corrects = from + i < end ? isOther(from + i) : isOther(end) && (end === 0 || isOther(end - 1));
                if (corrects) return { line: NO_LINE, text };
                return { line, text: isPrintableChar(text.charCodeAt(0)) ? text : "" };
            }),
            ...letters.slice(end),
        ];
        // One letter less at the end is a Backspace, which takes back what this line ends with, whoever has the letter.
        const isBackspace = from === next.length && end === from + 1 && isOther(from);
        if (isBackspace) {
            const last = now.findLastIndex((letter) => letter.line === line && letter.text);
            if (last >= 0) now[last] = { ...now[last], line: NO_LINE };
        }

        const texts = now.map((letter) => (letter.line === line ? letter.text : ""));
        const wanted = texts.join("");
        let text = this.gameLine();
        let same = 0;
        while (same < text.length && text[same] === wanted[same]) same++;
        // Even if the line seems empty: it may be the wrong one.
        const backspaces = Math.max(isBackspace && !again ? 1 : 0, text.length - same);
        // One key is a key press, and a number picks an option. More of them, such as the letters behind
        // an edit entered again, only change the text.
        const textOnly = !!again || backspaces + wanted.length - same > 1;
        let length = 0;
        let lost = 0;
        for (let i = -backspaces; i < texts.length; i++) {
            const letter = texts[i] ?? ""; // none for the Backspaces, which come first
            length += letter.length;
            if (i >= 0 && (!letter || length <= same)) continue;
            text = this.gameLine();
            const lines = this.lines();
            this.typing = true;
            yield letter
                ? { keyTyped: -1, keyPressed: letter.charCodeAt(0), code: "Unidentified", textOnly }
                : { keyTyped: OSRS_KEY_BACKSPACE, keyPressed: 0, code: "Backspace", textOnly };
            this.typing = false;
            const after = this.gameLine();
            const taker = after === text && this.findTaker(lines, letter, line);
            if (taker) {
                yield* this.keysFor(next, word, taker);
                return;
            }
            if (letter) texts[i] = after.startsWith(text) ? after.slice(text.length) : "";
            if (letter && !texts[i] && i >= before.length + to) lost++;
        }
        if (lost && to > from) {
            // A full line takes as much of an insertion as fits, not at the cost of the text behind it:
            // the last letters it took make room.
            let fits = to;
            while (fits > from && lost > 0) if (texts[before.length + --fits]) lost--;
            yield* this.keysFor(next.slice(0, fits) + next.slice(to), word, line);
            return;
        }
        // Another line still has the letters that the edit took out of the field, so the rest isn't its text any more.
        const count = (of: Letter[], other: Line) => of.filter((letter) => letter.line === other).length;
        for (const [varc, other] of this.known) {
            if (other !== line && count(now, other) < count(this.typed.letters, other)) this.known.delete(varc);
        }
        line.text = texts.join("");
        this.typed = {
            field: next,
            letters: now.map((letter, i) => (letter.line === line ? { line, text: texts[i] } : letter)).slice(before.length),
        };
    }

    /** Whatever a key may have changed. */
    private lines(): Map<number, string> {
        return new Map(this.deps.varManager.varcStrings).set(SEARCH_BOX, this.deps.getSearchText() ?? "");
    }

    /** The other line than the expected one that the key changed, if any: that is followed from here on. */
    private findTaker(before: Map<number, string>, letter: string, expected: Line): Line | undefined {
        const prompt = this.deps.varManager.getVarcInt(MESLAYERMODE) > 0 && before.get(MESLAYERINPUT);
        for (const [varc, text] of this.lines()) {
            const old = before.get(varc) ?? "";
            if (text === old || text !== (letter ? old + letter : old.slice(0, -1))) continue;
            // A search behind a prompt takes the keys as well, and some that the prompt refuses.
            if (prompt && varc !== MESLAYERINPUT && varc !== CHATINPUT) continue;
            if (this.taker?.text === old) {
                // The script that opened the keyboard told this line's text, so the field started with that.
                this.known.delete(this.varc());
                this.known.set(varc, expected);
            }
            this.taker = { place: this.place(), varc };
            return this.line(old);
        }
        return undefined;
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
