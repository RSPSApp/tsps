/** RuneLite's InfoBoxPriority: an info box's place in its group, the highest first. */
export const InfoBoxPriority = { HIGH: 0, MED: 1, NONE: 2, LOW: 3 } as const;
export type InfoBoxPriority = (typeof InfoBoxPriority)[keyof typeof InfoBoxPriority];
