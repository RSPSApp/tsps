import { Keybind, keyCodeOf, type KeybindEvent } from "@runelite/client/config/Keybind";
import { InputEvent } from "./InputEvent";

/**
 * java.awt.event.KeyEvent for ported plugins. Its `VK_` codes are the browser's, as in a `Keybind`:
 * most are Java's too, but not those of Enter, Delete, Insert, Meta and the punctuation keys.
 */
export class KeyEvent extends InputEvent implements KeybindEvent {
    static readonly KEY_TYPED = 400;
    static readonly KEY_PRESSED = 401;
    static readonly KEY_RELEASED = 402;
    /** The character of a key that types none. */
    static readonly CHAR_UNDEFINED = "\uffff";

    static readonly VK_UNDEFINED = 0;
    static readonly VK_ENTER = 13;
    static readonly VK_BACK_SPACE = 8;
    static readonly VK_TAB = 9;
    static readonly VK_SHIFT = 16;
    static readonly VK_CONTROL = 17;
    static readonly VK_ALT = 18;
    static readonly VK_PAUSE = 19;
    static readonly VK_CAPS_LOCK = 20;
    static readonly VK_ESCAPE = 27;
    static readonly VK_SPACE = 32;
    static readonly VK_PAGE_UP = 33;
    static readonly VK_PAGE_DOWN = 34;
    static readonly VK_END = 35;
    static readonly VK_HOME = 36;
    static readonly VK_LEFT = 37;
    static readonly VK_UP = 38;
    static readonly VK_RIGHT = 39;
    static readonly VK_DOWN = 40;
    static readonly VK_INSERT = 45;
    static readonly VK_DELETE = 46;
    static readonly VK_META = 91;
    static readonly VK_MULTIPLY = 106;
    static readonly VK_ADD = 107;
    static readonly VK_SUBTRACT = 109;
    static readonly VK_DECIMAL = 110;
    static readonly VK_DIVIDE = 111;
    static readonly VK_SEMICOLON = 186;
    static readonly VK_EQUALS = 187;
    static readonly VK_COMMA = 188;
    static readonly VK_MINUS = 189;
    static readonly VK_PERIOD = 190;
    static readonly VK_SLASH = 191;
    static readonly VK_BACK_QUOTE = 192;
    static readonly VK_OPEN_BRACKET = 219;
    static readonly VK_BACK_SLASH = 220;
    static readonly VK_CLOSE_BRACKET = 221;
    static readonly VK_QUOTE = 222;
    static readonly VK_0 = 48;
    static readonly VK_1 = 49;
    static readonly VK_2 = 50;
    static readonly VK_3 = 51;
    static readonly VK_4 = 52;
    static readonly VK_5 = 53;
    static readonly VK_6 = 54;
    static readonly VK_7 = 55;
    static readonly VK_8 = 56;
    static readonly VK_9 = 57;
    static readonly VK_A = 65;
    static readonly VK_B = 66;
    static readonly VK_C = 67;
    static readonly VK_D = 68;
    static readonly VK_E = 69;
    static readonly VK_F = 70;
    static readonly VK_G = 71;
    static readonly VK_H = 72;
    static readonly VK_I = 73;
    static readonly VK_J = 74;
    static readonly VK_K = 75;
    static readonly VK_L = 76;
    static readonly VK_M = 77;
    static readonly VK_N = 78;
    static readonly VK_O = 79;
    static readonly VK_P = 80;
    static readonly VK_Q = 81;
    static readonly VK_R = 82;
    static readonly VK_S = 83;
    static readonly VK_T = 84;
    static readonly VK_U = 85;
    static readonly VK_V = 86;
    static readonly VK_W = 87;
    static readonly VK_X = 88;
    static readonly VK_Y = 89;
    static readonly VK_Z = 90;
    static readonly VK_NUMPAD0 = 96;
    static readonly VK_NUMPAD1 = 97;
    static readonly VK_NUMPAD2 = 98;
    static readonly VK_NUMPAD3 = 99;
    static readonly VK_NUMPAD4 = 100;
    static readonly VK_NUMPAD5 = 101;
    static readonly VK_NUMPAD6 = 102;
    static readonly VK_NUMPAD7 = 103;
    static readonly VK_NUMPAD8 = 104;
    static readonly VK_NUMPAD9 = 105;
    static readonly VK_F1 = 112;
    static readonly VK_F2 = 113;
    static readonly VK_F3 = 114;
    static readonly VK_F4 = 115;
    static readonly VK_F5 = 116;
    static readonly VK_F6 = 117;
    static readonly VK_F7 = 118;
    static readonly VK_F8 = 119;
    static readonly VK_F9 = 120;
    static readonly VK_F10 = 121;
    static readonly VK_F11 = 122;
    static readonly VK_F12 = 123;

    readonly keyCode: number;
    readonly key?: string;
    readonly shiftKey: boolean;
    readonly ctrlKey: boolean;
    readonly altKey: boolean;
    readonly metaKey: boolean;

    constructor(id: number, event: KeybindEvent, private readonly character = typedCharacter(event)) {
        super(id, Keybind.modifiersOf(event));
        this.keyCode = id === KeyEvent.KEY_TYPED ? KeyEvent.VK_UNDEFINED : keyCodeOf(event);
        this.key = event.key;
        this.shiftKey = this.isShiftDown();
        this.ctrlKey = this.isControlDown();
        this.altKey = this.isAltDown();
        this.metaKey = this.isMetaDown();
    }

    /** One of the `VK_` codes. `VK_UNDEFINED` in `keyTyped`. */
    getKeyCode(): number {
        return this.keyCode;
    }

    getExtendedKeyCode(): number {
        return this.keyCode;
    }

    /** What the key types, or `CHAR_UNDEFINED`. */
    getKeyChar(): string {
        return this.character ?? KeyEvent.CHAR_UNDEFINED;
    }

    get released(): boolean {
        return this.getID() === KeyEvent.KEY_RELEASED;
    }
}

const CONTROL_CHARACTERS: Record<string, string> = { Enter: "\n", Backspace: "\b", Tab: "\t", Escape: "\x1b", Delete: "\x7f" };

/** The character Java's KEY_TYPED has for a key, if it gets one. */
export function typedCharacter({ key = "" }: KeybindEvent): string | undefined {
    return key.length === 1 ? key : CONTROL_CHARACTERS[key];
}
