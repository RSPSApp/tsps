import type { Script } from "../../../rs/cs2/Script";
import type { ScriptEvent } from "../ScriptEvent";

/**
 * RuneLite's ScriptPreFired: a client script is about to run. A script that another one called has
 * no ScriptEvent; its arguments are on top of `client.getIntStack()` and `getObjectStack()`, where
 * they can be read or changed.
 */
export class ScriptPreFired {
    constructor(
        private readonly scriptId: number,
        private readonly scriptEvent: ScriptEvent | null = null,
    ) {}

    getScriptId(): number {
        return this.scriptId;
    }

    getScriptEvent(): ScriptEvent | null {
        return this.scriptEvent;
    }
}

/**
 * RuneLite's ScriptPostFired: a client script returned, a called one before its caller. Not posted
 * for a script that failed. The values it returned are on the stacks.
 */
export class ScriptPostFired {
    constructor(private readonly scriptId: number) {}

    getScriptId(): number {
        return this.scriptId;
    }
}

/**
 * RuneLite's ScriptCallbackEvent: a script ran `runelite_callback(name)`. Its values are on the
 * stacks, where a subscriber may change them. "debug" is the client's own and is not posted.
 */
export class ScriptCallbackEvent {
    constructor(
        private readonly script: Script,
        private readonly eventName: string,
    ) {}

    getScript(): Script {
        return this.script;
    }

    getEventName(): string {
        return this.eventName;
    }
}
