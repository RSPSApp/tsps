import type { Model } from "./Model";

/** What is drawn in the scene (RuneLite's Renderable): an actor, or what an object shows. */
export interface Renderable {
    /** As it is now, or null while it has none: it is still loading, hidden, or gone. */
    getModel(): Model | null;
}

/** What an object shows: a `DynamicObject` when it can move, else a fixed model. */
export class ObjectRenderable implements Renderable {
    constructor(private readonly model: () => Model | null) {}

    getModel(): Model | null {
        return this.model();
    }
}
