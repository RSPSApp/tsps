import type { Actor } from "@runelite/api/Client";
import { type RenderCallback, RenderCallbackManager } from "./RenderCallbackManager";

/** Whether an actor, or with `ui` what hangs over it, is drawn: RuneLite's `Hooks.RenderableDrawListener`. */
export type RenderableDrawListener = (actor: Actor, ui: boolean) => boolean;

/** The older way to a `RenderCallback` (`inject(Hooks)`). Only its draw listeners are here. */
export class Hooks {
    private readonly callbacks = new Map<RenderableDrawListener, RenderCallback>();

    constructor(private readonly renderCallbackManager: RenderCallbackManager) {}

    registerRenderableDrawListener(listener: RenderableDrawListener): void {
        if (this.callbacks.has(listener)) return;
        const callback = { addEntity: listener };
        this.callbacks.set(listener, callback);
        this.renderCallbackManager.register(callback);
    }

    unregisterRenderableDrawListener(listener: RenderableDrawListener): void {
        const callback = this.callbacks.get(listener);
        this.callbacks.delete(listener);
        if (callback) this.renderCallbackManager.unregister(callback);
    }
}
