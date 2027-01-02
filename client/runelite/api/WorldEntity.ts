import type { LocalPoint } from "./coords/LocalPoint";
import type { WorldView } from "./WorldView";

/** RuneLite's `net.runelite.api.WorldEntityConfig`: a kind of boat. The bounds are its hull's, in local units around its centre. */
export interface WorldEntityConfig {
    getId(): number;
    getBoundsX(): number;
    getBoundsY(): number;
    getBoundsWidth(): number;
    getBoundsHeight(): number;
}

/** RuneLite's `net.runelite.api.WorldEntity`: a boat, as it lies in the main world. Its deck is a WorldView of its own. */
export interface WorldEntity {
    getWorldView(): WorldView;
    /** Where its centre is drawn, in the main world. */
    getLocalLocation(): LocalPoint;
    /** The way it is drawn, 0-2047, clockwise. */
    getOrientation(): number;
    /** Where the server has it: it is drawn sailing there. */
    getTargetLocation(): LocalPoint;
    getTargetOrientation(): number;
    /** A point on its deck, as it lies in the main world now. */
    transformToMainWorld(point: LocalPoint): LocalPoint;
    /** Whether it is drawn as a flat shape because it lies under another boat. */
    isHiddenForOverlap(): boolean;
    getConfig(): WorldEntityConfig;
    /** Whose it is: 0 no player's, 1 another player's, 2 the player's own. */
    getOwnerType(): number;
}
