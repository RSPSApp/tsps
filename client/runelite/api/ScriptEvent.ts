import type { Widget } from "./widgets/Widget";

/** RuneLite's `net.runelite.api.ScriptEvent`: what started a client script. Read-only here. */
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
}
