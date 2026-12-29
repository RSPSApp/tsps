import type { ClientPlugin } from "../game/plugins/ClientPluginManager";
import { getMousePos } from "../game/InputManager";

// Things that are drawn as an overlay and that can be clicked.

/** A place on the screen, in device pixels. */
export type Area = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };

export interface ScreenButton {
    /** Where it is now. Nothing: it isn't there. */
    area(): Area | undefined;
    /** A left click on it. The game doesn't get that click. `more`: Shift or Ctrl was down. */
    press(at: Point, more: boolean): void;
    /** A click anywhere else, or Esc: for what closes then. */
    pressElsewhere?(): void;
    /** The mouse wheel over it: 1 down, -1 up. The camera doesn't get it. */
    wheel?(way: number): void;
}

const inside = (area: Area | undefined, { x, y }: Point) => Boolean(area) && x >= area!.x && y >= area!.y && x < area!.x + area!.w && y < area!.y + area!.h;
const client = () => (globalThis as any).__osrsClient;

/** The last one that was added is on top. */
export class Buttons implements ClientPlugin {
    private readonly rows: ScreenButton[] = [];
    /** Listens to clicks on this from now on, until the function that this gives is called. */
    add(button: ScreenButton): () => void {
        this.rows.push(button);
        return () => {
            const at = this.rows.indexOf(button);
            if (at >= 0) this.rows.splice(at, 1);
            if (this.held === button) this.held = undefined;
        };
    }
    private mouse: Point = { x: -1, y: -1 };
    private held: ScreenButton | undefined;
    private listens: any;

    /** The client makes its input before its plugins, and makes a new one when it starts again. */
    readonly widgetOverlay = {
        signature: () => {
            const input = client()?.inputManager;
            if (input && input !== this.listens) {
                this.listens = input;
                input.addInputFilter((type: string, event: MouseEvent | KeyboardEvent) => this.onInput(type, event));
            }
            return "";
        },
        draw: () => [],
    };

    private at(point: Point): ScreenButton | undefined {
        for (let i = this.rows.length - 1; i >= 0; i--) if (inside(this.rows[i].area(), point)) return this.rows[i];
        return undefined;
    }
    /** "over" with the mouse on it, "down" while it is pressed. */
    look(button: ScreenButton): "" | "over" | "down" {
        if (this.at(this.mouse) !== button) return "";
        return this.held === button ? "down" : "over";
    }
    /** Where the mouse is. */
    pointer = (): Point => this.mouse;

    private onInput(type: string, event: MouseEvent | KeyboardEvent): boolean {
        if (type === "keyPressed") {
            if ((event as KeyboardEvent).key === "Escape") for (const button of this.rows) if (button.area()) button.pressElsewhere?.();
            return false;
        }
        if (type === "keyReleased") return false;
        const mouse = event as MouseEvent, element = this.listens?.element;
        if (element && Number.isFinite(mouse.clientX)) {
            const [x, y] = getMousePos(element, mouse);
            this.mouse = { x, y };
        }
        // Alt drags overlays, and an open menu is over everything.
        if (mouse.altKey || client()?.menuOpen) return false;
        const button = this.at(this.mouse);
        if (type === "mouseWheelMoved") {
            if (!button?.wheel) return false;
            button.wheel(Math.sign((event as WheelEvent).deltaY));
            return true;
        }
        if (type === "mouseReleased") {
            const held = this.held;
            this.held = undefined;
            return Boolean(held);
        }
        if (type !== "mousePressed") return Boolean(this.held);
        for (const other of [...this.rows]) if (other !== button && other.area()) other.pressElsewhere?.();
        if (!button || mouse.button !== 0) return false;
        this.held = button;
        button.press(this.mouse, mouse.shiftKey || mouse.ctrlKey || mouse.metaKey);
        return true;
    }
}

export const buttons = new Buttons();
