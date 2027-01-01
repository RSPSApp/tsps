/** RuneLite's RSTimeUnit: the game's own units of time, each its length in milliseconds like `ChronoUnit`. */
export const RSTimeUnit = { CLIENT_TICKS: 20, GAME_TICKS: 600 } as const;
export type RSTimeUnit = (typeof RSTimeUnit)[keyof typeof RSTimeUnit];
