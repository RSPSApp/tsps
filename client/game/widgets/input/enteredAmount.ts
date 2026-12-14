/** What a quantity prompt accepts: digits, then at most one k, m or b, as the cache's prompt does. */
export const ENTERED_AMOUNT = /^\d+[kmb]?$/i;

const MULTIPLIERS: Record<string, number> = { k: 1_000, m: 1_000_000, b: 1_000_000_000 };
const MAX_AMOUNT = 2_147_483_647;

/** The typed amount with k, m and b as thousand, million and billion, at most the largest int. */
export function parseEnteredAmount(text: string): number {
    const value = parseInt(text, 10) || 0;
    const multiplier = MULTIPLIERS[text.slice(-1).toLowerCase()] ?? 1;
    return Math.min(MAX_AMOUNT, value * multiplier);
}
