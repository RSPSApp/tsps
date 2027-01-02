import type { Model } from "./Model";
import type { LocalPoint } from "./coords/LocalPoint";

/** A model that only this client shows, standing still in the scene (RuneLite's `net.runelite.api.RuneLiteObject`). */
export interface RuneLiteObject {
    setModel(model: Model): void;
    /** On the ground there. */
    setLocation(point: LocalPoint, level: number): void;
    /** Shows it, or takes it away. */
    setActive(active: boolean): void;
    /** Whether it is in the scene. The client clears those when the player logs out. */
    isActive(): boolean;
}
