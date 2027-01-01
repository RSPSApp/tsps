import type { ScriptEvent } from "./ScriptEvent";
import type { Widget } from "./widgets/Widget";

/** RuneLite's `net.runelite.api.ScriptEventBuilder`. */
export interface ScriptEventBuilder {
    /** The script id, or a listener's function, then its arguments. */
    getArguments(): readonly unknown[];
    setArguments(args: readonly unknown[]): ScriptEventBuilder;
    getSource(): Widget | null;
    /** The component `event_com` and `event_comsubid` name. */
    setSource(widget: Widget | null): ScriptEventBuilder;
    getTarget(): Widget | null;
    /** The component a drag ended on. */
    setTarget(widget: Widget | null): ScriptEventBuilder;
    getOp(): number;
    setOp(op: number): ScriptEventBuilder;
    build(): ScriptEvent;
}
