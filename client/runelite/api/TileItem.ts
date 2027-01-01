/**
 * RuneLite's `net.runelite.api.TileItem`: a stack on the ground. It is one object from spawn to
 * despawn, so it can be compared by reference. After the despawn it keeps its last values.
 */
export interface TileItem {
    getId(): number;
    getQuantity(): number;
    /** The tick (`client.getTickCount()`) everybody sees it from, or 0 when they already do. */
    getVisibleTime(): number;
    /** The tick it despawns on, or 0 when it doesn't. */
    getDespawnTime(): number;
    /** Whose it is: 0 nobody's, 1 the player's, 2 another player's, 3 their group's. */
    getOwnership(): number;
    /** Whether only its owner sees it now. */
    isPrivate(): boolean;
}

/** RuneLite's `net.runelite.api.ItemLayer`, cut down to where a tile's items lie. */
export interface ItemLayer {
    /** How high above the ground they lie, in local units: more than 0 on a table. */
    getHeight(): number;
}
