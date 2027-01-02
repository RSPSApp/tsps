import type { Animation } from "./Animation";
import type { Model } from "./Model";
import { ObjectRenderable } from "./Renderable";

/**
 * An object that animates or has several forms (RuneLite's DynamicObject):
 * `object.getRenderable() instanceof DynamicObject`.
 */
export class DynamicObject extends ObjectRenderable {
    constructor(private readonly playing: () => number, model: () => Model | null) {
        super(model);
    }

    /** What it plays now, or null when it stands still. */
    getAnimation(): Animation | null {
        const id = this.playing();
        return id < 0 ? null : { getId: () => id };
    }
}
