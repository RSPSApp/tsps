/** RuneLite's HintArrowType: what the hint arrow points at, from `client.getHintArrowType()`. */
export const HintArrowType = {
    NONE: 0,
    NPC: 1,
    /** A tile. */
    COORDINATE: 2,
    PLAYER: 3,
    /** A boat. */
    WORLDENTITY: 4,
} as const;
