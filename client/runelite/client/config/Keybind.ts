/** Java's InputEvent modifier masks, as RuneLite's Keybind stores them. */
export const SHIFT_DOWN_MASK = 64;
export const CTRL_DOWN_MASK = 128;
export const META_DOWN_MASK = 256;
export const ALT_DOWN_MASK = 512;

/** Java's KeyEvent codes for the modifier keys; the browser's keyCode uses the same numbers. */
const MODIFIER_KEYS: Record<number, number> = {
    16: SHIFT_DOWN_MASK,
    17: CTRL_DOWN_MASK,
    18: ALT_DOWN_MASK,
    91: META_DOWN_MASK,
    93: META_DOWN_MASK,
    224: META_DOWN_MASK,
};

/** Firefox's own codes for ; = and -, as the codes every other browser uses. */
const FIREFOX_KEY_CODES: Record<string, readonly [number, number]> = {
    ";": [59, 186], ":": [59, 186], "=": [61, 187], "+": [61, 187], "-": [173, 189], _: [173, 189],
};

/** Keybinds saved with Firefox's codes, before presses were read as the common ones. */
const SAVED_FIREFOX_KEY_CODES = new Map(Object.values(FIREFOX_KEY_CODES));

/** The browser's key codes the settings panel names; letters, digits and F-keys name themselves. */
const KEY_NAMES: Record<number, string> = {
    9: "Tab", 13: "Enter", 20: "Caps Lock", 27: "Esc", 32: "Space", 33: "Page Up", 34: "Page Down", 35: "End", 36: "Home",
    37: "Left", 38: "Up", 39: "Right", 40: "Down", 45: "Insert", 106: "Num *", 107: "Num +", 109: "Num -", 110: "Num .",
    111: "Num /", 186: ";", 187: "=", 188: ",", 189: "-", 190: ".", 191: "/", 192: "`", 219: "[", 220: "\\", 221: "]", 222: "'",
};

/** The parts of a browser key event a keybind reads. */
export type KeybindEvent = {
    keyCode: number; key?: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean;
    /** The key goes up. Only a `KeyEvent` says so; for a browser's own event there is `releasedBy`. */
    released?: boolean;
};

/** The key's code, the same in every browser. */
export function keyCodeOf(event: KeybindEvent): number {
    const firefox = FIREFOX_KEY_CODES[event.key ?? ""];
    return firefox?.[0] === event.keyCode ? firefox[1] : event.keyCode;
}

/** Java's KeyEvent.VK_UNDEFINED: a keybind of modifiers alone. */
export const VK_UNDEFINED = 0;

/**
 * RuneLite's Keybind: a key code (Java's KeyEvent, which for letters, digits and most keys is the
 * browser's keyCode) and a modifier mask. Stored as "keyCode:modifiers"; Keybind.ALT is "0:512".
 */
export class Keybind {
    static readonly NOT_SET = new Keybind(VK_UNDEFINED, 0);
    static readonly CTRL = new Keybind(VK_UNDEFINED, CTRL_DOWN_MASK);
    static readonly ALT = new Keybind(VK_UNDEFINED, ALT_DOWN_MASK);
    static readonly SHIFT = new Keybind(VK_UNDEFINED, SHIFT_DOWN_MASK);

    constructor(readonly keyCode: number, readonly modifiers: number) {
        // A modifier key on its own is stored as just its modifier, as RuneLite does.
        const mask = MODIFIER_KEYS[keyCode];
        if (mask !== undefined) {
            this.keyCode = VK_UNDEFINED;
            this.modifiers = modifiers | mask;
        }
    }

    static parse(raw: string | undefined | null, fallback: Keybind = Keybind.NOT_SET): Keybind {
        const match = /^(\d+):(\d+)$/.exec(String(raw ?? "").trim());
        if (!match) return fallback;
        const keyCode = Number(match[1]);
        return new Keybind(SAVED_FIREFOX_KEY_CODES.get(keyCode) ?? keyCode, Number(match[2]));
    }

    /** The modifiers held for a browser key event, as Java's getModifiersEx. */
    static modifiersOf(event: { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }): number {
        return (event.shiftKey ? SHIFT_DOWN_MASK : 0) | (event.ctrlKey ? CTRL_DOWN_MASK : 0)
            | (event.altKey ? ALT_DOWN_MASK : 0) | (event.metaKey ? META_DOWN_MASK : 0);
    }

    /** The modifier a key is, as its mask, or null for any other key. */
    static getModifierForKeyCode(keyCode: number): number | null {
        return MODIFIER_KEYS[keyCode] ?? null;
    }

    /** The keybind a key press makes (RuneLite's HotkeyButton). */
    static fromEvent(event: KeybindEvent): Keybind {
        return new Keybind(keyCodeOf(event), Keybind.modifiersOf(event));
    }

    /** The key, as a `KeyEvent.VK_` code. `VK_UNDEFINED` for modifiers alone. */
    getKeyCode(): number {
        return this.keyCode;
    }

    getModifiers(): number {
        return this.modifiers;
    }

    toString(): string {
        return `${this.keyCode}:${this.modifiers}`;
    }

    equals(other: Keybind): boolean {
        return other.keyCode === this.keyCode && other.modifiers === this.modifiers;
    }

    /**
     * RuneLite's Keybind.matches for a key press: the key and the modifiers held. For a keybind of
     * modifiers alone, pressing its last modifier key with the others held. For a `KeyEvent` of a
     * release: whether that ends the keybind.
     */
    matches(event: KeybindEvent): boolean {
        if (this.equals(Keybind.NOT_SET)) return false;
        if (event.released) {
            // Of a few modifiers, the others must still be held.
            const held = Keybind.modifiersOf(event) | (MODIFIER_KEYS[event.keyCode] ?? 0);
            return this.releasedBy(event) && (this.keyCode !== VK_UNDEFINED || (this.modifiers & ~held) === 0);
        }
        const pressed = Keybind.fromEvent(event);
        if (this.keyCode !== VK_UNDEFINED) return pressed.keyCode === this.keyCode && pressed.modifiers === this.modifiers;
        return pressed.keyCode === VK_UNDEFINED && pressed.modifiers === this.modifiers;
    }

    /** Whether releasing this key ends the keybind (its key, or one of its modifier keys). */
    releasedBy(event: KeybindEvent): boolean {
        if (this.equals(Keybind.NOT_SET)) return false;
        if (this.keyCode !== VK_UNDEFINED) return keyCodeOf(event) === this.keyCode;
        const mask = MODIFIER_KEYS[event.keyCode];
        return mask !== undefined && (this.modifiers & mask) !== 0;
    }

    /** How the settings panel shows it, e.g. "Alt" or "Ctrl+X". */
    describe(): string {
        if (this.equals(Keybind.NOT_SET)) return "Not set";
        const parts: string[] = [];
        if (this.modifiers & CTRL_DOWN_MASK) parts.push("Ctrl");
        if (this.modifiers & ALT_DOWN_MASK) parts.push("Alt");
        if (this.modifiers & SHIFT_DOWN_MASK) parts.push("Shift");
        if (this.modifiers & META_DOWN_MASK) parts.push("Meta");
        if (this.keyCode !== VK_UNDEFINED) {
            const code = this.keyCode;
            const name = (code >= 48 && code <= 90) ? String.fromCharCode(code)
                : (code >= 112 && code <= 123) ? `F${code - 111}`
                : (code >= 96 && code <= 105) ? `Num ${code - 96}` : KEY_NAMES[code] ?? `Key ${code}`;
            parts.push(name);
        }
        return parts.join("+");
    }
}

/** RuneLite's ModifierlessKeybind: a key matches whatever modifiers are held with it. */
export class ModifierlessKeybind extends Keybind {
    constructor(keyCode: number, modifiers = 0) {
        const bind = new Keybind(keyCode, modifiers);
        super(bind.keyCode, bind.keyCode === VK_UNDEFINED ? bind.modifiers : 0);
    }

    override matches(event: KeybindEvent): boolean {
        if (this.keyCode === VK_UNDEFINED || event.released) return super.matches(event);
        return Keybind.fromEvent(event).keyCode === this.keyCode;
    }
}

/** `value` as the kind of keybind the setting holds, which its default shows. */
export function keybindLike(fallback: unknown, value: Keybind): Keybind {
    return fallback instanceof ModifierlessKeybind ? new ModifierlessKeybind(value.keyCode, value.modifiers) : value;
}
