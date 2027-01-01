import { KeyEvent, typedCharacter } from "@runelite/awt/KeyEvent";
import { MouseEvent as GameMouseEvent, MouseWheelEvent } from "@runelite/awt/MouseEvent";
import type { KeyManager } from "@runelite/client/input/KeyManager";
import type { MouseListener } from "@runelite/client/input/MouseListener";
import type { MouseManager } from "@runelite/client/input/MouseManager";
import { discreteWheelNotches, getMousePos, WHEEL_NOTCH_DELTA, WheelNotchCounter, type InputManager, type KeyLeft, type PluginInput } from "../../game/InputManager";

type MouseMethod = keyof MouseListener;

const MOUSE_IDS: Record<MouseMethod, number> = {
    mouseClicked: GameMouseEvent.MOUSE_CLICKED, mousePressed: GameMouseEvent.MOUSE_PRESSED, mouseReleased: GameMouseEvent.MOUSE_RELEASED,
    mouseEntered: GameMouseEvent.MOUSE_ENTERED, mouseExited: GameMouseEvent.MOUSE_EXITED,
    mouseDragged: GameMouseEvent.MOUSE_DRAGGED, mouseMoved: GameMouseEvent.MOUSE_MOVED,
};

const isMeta = (event: KeyboardEvent): boolean => event.key === "Meta";

/** Feeds the browser's keys and mouse to the `KeyManager` and `MouseManager`, before the game gets them. */
export class InputSource implements PluginInput {
    private readonly wheel = new WheelNotchCounter();
    /** Where a button went down, while it is held. */
    private press?: { button: number; x: number; y: number };
    /** The last event from outside the canvas: the client's own drag can pass it on as well. */
    private lastOutside?: { event: MouseEvent; consumed: boolean };
    /** The keys that went down with Cmd held, by code: macOS doesn't say when they go up before Cmd does. */
    private readonly withMeta = new Map<string, KeyboardEvent>();

    constructor(private readonly input: InputManager, private readonly keys: KeyManager, private readonly mouse: MouseManager) {
        input.pluginInput = this;
        input.addInputFilter((type, event) => this.filter(type, event as MouseEvent));
    }

    keyDown(event: KeyboardEvent): KeyLeft {
        if (!this.keys.hasListeners()) return "all";
        if (event.metaKey && !isMeta(event)) this.withMeta.set(event.code, event);
        const pressed = new KeyEvent(KeyEvent.KEY_PRESSED, event);
        this.keys.processKeyPressed(pressed);
        const character = event.ctrlKey !== event.altKey || event.metaKey ? undefined : typedCharacter(event);
        // Java types the character whether or not the key was consumed.
        const typed = character === undefined ? undefined : new KeyEvent(KeyEvent.KEY_TYPED, event);
        if (typed) this.keys.processKeyTyped(typed);
        // The game types no others, such as Enter's.
        const types = event.key?.length === 1 && typed !== undefined;
        if (pressed.isConsumed()) return types && !typed.isConsumed() ? "character" : "nothing";
        return types && typed.isConsumed() ? "key" : "all";
    }

    keyUp(event: KeyboardEvent): boolean {
        this.withMeta.delete(event.code);
        if (isMeta(event)) {
            for (const held of this.withMeta.values()) this.keys.processKeyReleased(new KeyEvent(KeyEvent.KEY_RELEASED, held));
            this.withMeta.clear();
        }
        if (!this.keys.hasListeners()) return false;
        const released = new KeyEvent(KeyEvent.KEY_RELEASED, event);
        this.keys.processKeyReleased(released);
        return released.isConsumed();
    }

    focusLost(): void {
        this.withMeta.clear();
        this.keys.focusLost();
    }

    mouseCrossed(entered: boolean, event: MouseEvent): void {
        if (!this.input.shouldSuppressSyntheticMouse()) this.tell(entered ? "mouseEntered" : "mouseExited", event);
    }

    /** True when a listener consumed the event. */
    private filter(type: string, event: MouseEvent): boolean {
        if (event === this.lastOutside?.event) return this.lastOutside.consumed;
        if (type.startsWith("mouse") && type !== "mouseWheelMoved" && this.input.shouldSuppressSyntheticMouse()) return false;
        switch (type) {
            case "mousePressed":
                return this.onPress(event);
            case "mouseReleased":
                return this.onRelease(event);
            case "mouseMoved":
                return this.onMove(event);
            case "mouseWheelMoved":
                return this.onWheel(event as WheelEvent);
            default:
                return false;
        }
    }

    private onPress(event: MouseEvent): boolean {
        if (!this.mouse.hasListeners()) return false;
        const [x, y] = this.at(event);
        this.press = { button: event.button, x, y };
        // A drag goes on outside the canvas, also when a listener consumed the press.
        document.addEventListener("mousemove", this.onOutside, true);
        document.addEventListener("mouseup", this.onOutside, true);
        return this.tell("mousePressed", event);
    }

    private onRelease(event: MouseEvent): boolean {
        const { press } = this;
        if (!event.buttons) this.endPress();
        const consumed = this.tell("mouseReleased", event);
        const [x, y] = this.at(event);
        if (press && press.button === event.button && press.x === x && press.y === y) this.tell("mouseClicked", event);
        return consumed;
    }

    private onMove(event: MouseEvent): boolean {
        return this.tell(event.buttons ? "mouseDragged" : "mouseMoved", event);
    }

    private onWheel(event: WheelEvent): boolean {
        if (!this.mouse.hasWheelListeners()) return false;
        const notches = this.wheel.addEvent(event, performance.now());
        const [x, y] = this.at(event);
        // A click of a wheel is one, however few pixels the browser makes of it.
        const precise = discreteWheelNotches(event) ?? event.deltaY / WHEEL_NOTCH_DELTA;
        return this.mouse.processMouseWheelMoved(new MouseWheelEvent(event, x, y, notches, precise)).isConsumed();
    }

    private readonly onOutside = (event: MouseEvent): void => {
        if (this.input.element?.contains(event.target as Node)) return;
        let consumed = false;
        if (event.type === "mouseup") consumed = this.onRelease(event);
        else if (event.buttons) consumed = this.onMove(event);
        // It was let go outside the window.
        else this.endPress();
        this.lastOutside = { event, consumed };
    };

    private endPress(): void {
        this.press = undefined;
        document.removeEventListener("mousemove", this.onOutside, true);
        document.removeEventListener("mouseup", this.onOutside, true);
    }

    private tell(method: MouseMethod, event: MouseEvent): boolean {
        if (!this.mouse.hasListeners()) return false;
        const [x, y] = this.at(event);
        return this.mouse.process(method, new GameMouseEvent(MOUSE_IDS[method], event, x, y)).isConsumed();
    }

    /** On the canvas, in the game's pixels; outside it, past its edges. */
    private at(event: MouseEvent): [x: number, y: number] {
        const { element } = this.input;
        return element ? getMousePos(element, event, false) as [number, number] : [-1, -1];
    }
}
