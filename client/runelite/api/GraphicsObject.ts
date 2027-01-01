import type { LocalPoint } from "./coords/LocalPoint";
import type { WorldView } from "./WorldView";

/** RuneLite's `net.runelite.api.GraphicsObject`: a spot animation on a tile, not one on an actor. */
export interface GraphicsObject {
    getWorldView(): WorldView;
    getId(): number;
    /** The centre of its tile. */
    getLocation(): LocalPoint;
    /** The client cycle it starts or started, as `client.getGameCycle()` counts them. */
    getStartCycle(): number;
    getLevel(): number;
    /** Its height, negative upwards. */
    getZ(): number;
    /** Whether it has played to its end. */
    finished(): boolean;
    /** Takes it away. It can only be given true. */
    setFinished(finished: boolean): void;
    getAnimationFrame(): number;
}
