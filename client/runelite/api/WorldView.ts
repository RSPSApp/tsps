import type { NPC, Player } from "./Client";
import type { LocalPoint } from "./coords/LocalPoint";
import type { WorldPoint } from "./coords/WorldPoint";

/** RuneLite's WorldView.TOPLEVEL: the id of the main world, not a boat. */
export const TOPLEVEL_WORLD_VIEW = -1;

/** RuneLite's IndexedObjectSet: actors by server index. */
export interface IndexedObjectSet<T> extends Iterable<T> {
    byIndex(index: number): T | null;
}

/** RuneLite's `net.runelite.api.WorldView`, cut down to what we provide: where its scene is. */
export interface WorldView {
    getId(): number;
    isTopLevel(): boolean;
    getPlane(): number;
    /** The world tile of the scene's south-west corner. */
    getBaseX(): number;
    getBaseY(): number;
    /** The scene's size in tiles. */
    getSizeX(): number;
    getSizeY(): number;
    /** Whether the point is in this view's scene. A WorldPoint must also be on its plane. */
    contains(point: WorldPoint | LocalPoint): boolean;
    /** The NPCs in this view: those on a boat are only in the boat's. */
    npcs(): IndexedObjectSet<NPC>;
    players(): IndexedObjectSet<Player>;
}
