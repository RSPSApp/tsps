import type { Widget } from "./widgets/Widget";

/** Script arguments the client replaces with the event's own values (RuneLite's `ScriptEvent` constants). */
export const ScriptEvent = {
    MOUSE_X: -2147483647,
    MOUSE_Y: -2147483646,
    WIDGET_ID: -2147483645,
    MENU_OP: -2147483644,
    WIDGET_INDEX: -2147483643,
    WIDGET_TARGET_ID: -2147483642,
    WIDGET_TARGET_INDEX: -2147483641,
    KEY_CODE: -2147483640,
    KEY_CHAR: -2147483639,
    NAME: "event_opbase",
} as const;

/** RuneLite's `net.runelite.api.ScriptEvent`: what started a client script, or will. */
export interface ScriptEvent {
    /** The component whose listener this is, or null for a script no component started. */
    getSource(): Widget | null;
    /** The component a drag ended on. */
    getTarget(): Widget | null;
    /** The script id, then its arguments before `event_*` values are filled in. */
    getArguments(): readonly unknown[];
    getOp(): number;
    /** The target text of the menu option. */
    getOpbase(): string;
    /** The mouse, from the source's top left. */
    getMouseX(): number;
    getMouseY(): number;
    getTypedKeyCode(): number;
    getTypedKeyChar(): number;
    /** Runs the script, or the listener's function. Throws while another script runs, or when it isn't in the cache. */
    run(): void;
    /** RuneLite drops what a plugin's script sends to the server without this. Our client always sends it. */
    setCanSendPackets(canSendPackets: boolean): ScriptEvent;
}
