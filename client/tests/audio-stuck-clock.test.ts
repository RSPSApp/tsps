import assert from "node:assert/strict";
import { mock } from "node:test";
import { addAudioContextResumeListeners, setAudioSuspended } from "../game/audio/audioContext";

// iOS after an app switch: a context says "running" but its clock stands still. The contexts share one output,
// which starts again only when all of them have been suspended at the same moment.
const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
Object.assign(globalThis, { document: page, window: new EventTarget() });
mock.timers.enable({ apis: ["setInterval"] });

const contexts: Context[] = [];
let outputStuck = false;

class Context extends EventTarget {
    state = "running";
    currentTime = 0;
    suspends = 0;
    constructor() { super(); contexts.push(this); }
    async suspend() {
        this.suspends++;
        this.set("suspended");
        if (contexts.every((ctx) => ctx.state === "suspended")) outputStuck = false;
    }
    async resume() { this.set("running"); }
    set(state: string) { this.state = state; this.dispatchEvent(new Event("statechange")); }
}

async function pass(checks: number): Promise<void> {
    for (let i = 0; i < checks; i++) {
        for (const ctx of contexts) if (ctx.state === "running" && !outputStuck) ctx.currentTime += 0.5;
        mock.timers.tick(500);
        await new Promise((resolve) => setImmediate(resolve));
    }
}
function show(state: string): void {
    page.visibilityState = state;
    page.dispatchEvent(new Event("visibilitychange"));
}

void (async () => {
    const music = new Context(), effects = new Context(), manual = new Context();
    manual.state = "suspended";
    const cleanups = contexts.map((ctx) => addAudioContextResumeListeners(ctx as unknown as AudioContext));
    const suspends = () => [music.suspends, effects.suspends, manual.suspends];

    show("hidden");
    outputStuck = true;
    show("visible");
    await pass(6);
    assert.equal(outputStuck, false, "both contexts are suspended at the same moment");
    assert.deepEqual(suspends(), [1, 1, 0], "one restart is enough, and a context that was not playing is left alone");
    assert.deepEqual([music.state, effects.state, manual.state], ["running", "running", "suspended"]);

    show("hidden");
    show("visible");
    await pass(6);
    assert.deepEqual(suspends(), [1, 1, 0], "contexts whose clocks move are left alone");

    music.set("interrupted");
    outputStuck = true;
    music.set("running");
    await pass(6);
    assert.deepEqual(suspends(), [2, 2, 0], "an interruption while the page stays visible is checked too");

    outputStuck = true;
    show("visible");
    show("hidden");
    await pass(6);
    assert.deepEqual(suspends(), [2, 2, 0], "nothing is restarted in the background");

    setAudioSuspended(true);
    show("visible");
    await pass(6);
    assert.deepEqual(suspends(), [2, 2, 0], "nothing is restarted while the sound is suspended");
    setAudioSuspended(false);

    show("visible");
    for (const cleanup of cleanups) cleanup();
    await pass(6);
    assert.deepEqual(suspends(), [2, 2, 0], "disposed contexts are not checked");
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
