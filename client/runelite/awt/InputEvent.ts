import type { KeybindEvent } from "@runelite/client/config/Keybind";

/** The keys held during a browser event. */
export type HeldKeys = Pick<KeybindEvent, "shiftKey" | "ctrlKey" | "altKey" | "metaKey">;

/** java.awt.event.InputEvent for ported plugins: what a `KeyEvent` and a `MouseEvent` share. */
export abstract class InputEvent {
    static readonly SHIFT_DOWN_MASK = 64;
    static readonly CTRL_DOWN_MASK = 128;
    static readonly META_DOWN_MASK = 256;
    static readonly ALT_DOWN_MASK = 512;
    static readonly BUTTON1_DOWN_MASK = 1024;
    static readonly BUTTON2_DOWN_MASK = 2048;
    static readonly BUTTON3_DOWN_MASK = 4096;

    private consumed = false;
    private readonly when = Date.now();

    protected constructor(private readonly id: number, private readonly modifiers: number) {}

    /** Which event it is, such as `KeyEvent.KEY_PRESSED`. */
    getID(): number {
        return this.id;
    }

    /** In milliseconds. */
    getWhen(): number {
        return this.when;
    }

    /** The modifier keys and mouse buttons that are held, as `_DOWN_MASK` bits. */
    getModifiersEx(): number {
        return this.modifiers;
    }

    isShiftDown(): boolean {
        return (this.modifiers & InputEvent.SHIFT_DOWN_MASK) !== 0;
    }

    isControlDown(): boolean {
        return (this.modifiers & InputEvent.CTRL_DOWN_MASK) !== 0;
    }

    isAltDown(): boolean {
        return (this.modifiers & InputEvent.ALT_DOWN_MASK) !== 0;
    }

    isMetaDown(): boolean {
        return (this.modifiers & InputEvent.META_DOWN_MASK) !== 0;
    }

    /** Keeps it from the listeners that come after, and from the game. */
    consume(): void {
        this.consumed = true;
    }

    isConsumed(): boolean {
        return this.consumed;
    }
}
