/** RuneLite's Direction, in its order. */
export const Direction = { NORTH: "NORTH", SOUTH: "SOUTH", EAST: "EAST", WEST: "WEST" } as const;

export type Direction = keyof typeof Direction;
