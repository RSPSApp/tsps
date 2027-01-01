import { Point } from "@runelite/api/Point";
import { Keybind } from "@runelite/client/config/Keybind";
import { InputEvent, type HeldKeys } from "./InputEvent";

/** The parts of a browser's mouse event a `MouseEvent` has. */
export type BrowserMouseEvent = HeldKeys & { button?: number; buttons?: number; detail?: number };

/** java.awt.event.MouseEvent for ported plugins, with its place on the game's canvas. */
export class MouseEvent extends InputEvent {
    static readonly MOUSE_CLICKED = 500;
    static readonly MOUSE_PRESSED = 501;
    static readonly MOUSE_RELEASED = 502;
    static readonly MOUSE_MOVED = 503;
    static readonly MOUSE_ENTERED = 504;
    static readonly MOUSE_EXITED = 505;
    static readonly MOUSE_DRAGGED = 506;
    static readonly MOUSE_WHEEL = 507;

    static readonly NOBUTTON = 0;
    /** The left button. */
    static readonly BUTTON1 = 1;
    /** The middle button. */
    static readonly BUTTON2 = 2;
    /** The right button. */
    static readonly BUTTON3 = 3;

    private readonly button: number;
    private readonly clickCount: number;

    constructor(id: number, event: BrowserMouseEvent, private readonly x: number, private readonly y: number) {
        super(id, Keybind.modifiersOf(event) | buttonsOf(event.buttons ?? 0));
        const ofButton = id === MouseEvent.MOUSE_PRESSED || id === MouseEvent.MOUSE_RELEASED || id === MouseEvent.MOUSE_CLICKED;
        this.button = ofButton ? (event.button ?? 0) + 1 : MouseEvent.NOBUTTON;
        this.clickCount = ofButton ? event.detail ?? 1 : 0;
    }

    getX(): number {
        return this.x;
    }

    getY(): number {
        return this.y;
    }

    getPoint(): Point {
        return new Point(this.x, this.y);
    }

    /** The button that was pressed, released or clicked. `NOBUTTON` for a move: `getModifiersEx()` has those held. */
    getButton(): number {
        return this.button;
    }

    /** 2 for a double click. */
    getClickCount(): number {
        return this.clickCount;
    }
}

/** java.awt.event.MouseWheelEvent. */
export class MouseWheelEvent extends MouseEvent {
    constructor(event: BrowserMouseEvent, x: number, y: number, private readonly notches: number, private readonly precise: number) {
        super(MouseEvent.MOUSE_WHEEL, event, x, y);
    }

    /** In whole notches: above 0 is towards the player. 0 while a trackpad hasn't moved far enough. */
    getWheelRotation(): number {
        return this.notches;
    }

    getPreciseWheelRotation(): number {
        return this.precise;
    }
}

/** The browser's bits for the left, right and middle button as Java's masks. */
function buttonsOf(buttons: number): number {
    return (buttons & 1 ? InputEvent.BUTTON1_DOWN_MASK : 0) | (buttons & 4 ? InputEvent.BUTTON2_DOWN_MASK : 0)
        | (buttons & 2 ? InputEvent.BUTTON3_DOWN_MASK : 0);
}
