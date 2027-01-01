import type { Animation } from "./Animation";
import { Renderable } from "./Renderable";

/**
 * An object that animates or has several forms (RuneLite's DynamicObject):
 * `object.getRenderable() instanceof DynamicObject`.
 */
export class DynamicObject extends Renderable {
    constructor(private readonly playing: () => number) {
        super();
    }

    /** What it plays now, or null when it stands still. */
    getAnimation(): Animation | null {
        const id = this.playing();
        return id < 0 ? null : { getId: () => id };
    }
}
