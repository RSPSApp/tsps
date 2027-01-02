import type { ScriptEvent } from "../ScriptEvent";

/** A listener that calls the plugin instead of a client script (RuneLite's `JavaScriptCallback`): a plain function here. */
export type JavaScriptCallback = (event: ScriptEvent) => void;
