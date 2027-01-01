/** Where one can walk and see on a plane of a scene. */
export interface CollisionData {
    /**
     * `[x][y]` by scene tile, to test with `CollisionDataFlag`. Up to date when asked for; the same
     * arrays are filled again after a change.
     */
    getFlags(): readonly Int32Array[];
}
