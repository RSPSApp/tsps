import type { Requirements } from "../requirement/Requirements";
import type { Transport } from "../transport/Transport";

export type BankPickupStep = {
    readonly packed: number;
    readonly transport: number;
    readonly banked?: boolean;
};

export type BankPickupResult = {
    readonly bankVisitIndex: number;
    readonly bankTile: number;
    readonly bankItemIds: ReadonlySet<number>;
    readonly pickupPhrases: readonly string[];
    readonly label: string | null;
};

/**
 * Formats one pickup map (`itemId -> quantity`) into a concise comma-separated phrase,
 * e.g. `"Varrock teleport"` or `"Air rune (3), Law rune"`.
 */
export function formatPickupMap(
    pickups: ReadonlyMap<number, number>,
    itemName: (itemId: number) => string,
): string {
    const parts: string[] = [];
    for (const [itemId, qty] of pickups) {
        const rawName = itemName(itemId);
        const name = rawName && rawName !== "null" ? rawName : "Unknown item";
        parts.push(qty > 1 ? `${name} (${qty.toLocaleString("en-US")})` : name);
    }
    return parts.join(", ");
}

function pickupMapKey(pickups: ReadonlyMap<number, number>): string {
    const entries = [...pickups.entries()].sort((a, b) => a[0] - b[0]);
    return entries.map(([id, qty]) => `${id}:${qty}`).join(",");
}

/**
 * Upstream BankPickupAnalysis + BankPickupRequirements: finds the first bank-visit transition
 * in `path`, walks all remaining transport edges that `carriedItems` does not already satisfy,
 * and returns the bank item IDs to highlight plus deduplicated `"Withdraw: ..."` display text.
 */
export function analyzeBankPickup(
    path: readonly BankPickupStep[],
    transports: readonly Transport[],
    requirements: Requirements,
    itemName: (itemId: number) => string,
): BankPickupResult | null {
    let bankVisitIndex = -1;
    for (let i = 0; i < path.length; i++) {
        if (path[i].banked === true && (i === 0 || !path[i - 1].banked)) {
            bankVisitIndex = i;
            break;
        }
    }
    if (bankVisitIndex === -1) return null;

    const bankTile = path[bankVisitIndex].packed;
    const bankItemIds = new Set<number>();
    const seenPickups = new Set<string>();
    const groups: ReadonlyMap<number, number>[][] = [];

    for (let i = bankVisitIndex; i < path.length - 1; i++) {
        const next = path[i + 1];
        if (next.transport < 0 || next.transport >= transports.length) continue;
        const transport = transports[next.transport];
        if (requirements.usableCarried(transport)) continue;

        const plan = requirements.bankPickupPlan(transport);
        for (const id of plan.bankItemIds) bankItemIds.add(id);

        if (plan.items && plan.items.size > 0) {
            const key = pickupMapKey(plan.items);
            if (!seenPickups.has(key)) {
                seenPickups.add(key);
                groups.push([plan.items]);
            }
        }
    }

    const pickupPhrases: string[] = [];
    const seenPhrases = new Set<string>();
    for (const alternatives of groups) {
        const phrase = alternatives
            .map((items) => formatPickupMap(items, itemName))
            .filter((text) => text.length > 0)
            .join(" or ");
        if (phrase && !seenPhrases.has(phrase)) {
            seenPhrases.add(phrase);
            pickupPhrases.push(phrase);
        }
    }

    return {
        bankVisitIndex,
        bankTile,
        bankItemIds,
        pickupPhrases,
        label: pickupPhrases.length > 0 ? `Pick up: ${pickupPhrases.join(", ")}` : null,
    };
}

/**
 * Upstream BankPickupProjection: caches the active path's `BankPickupResult` keyed on
 * `(path, transports, requirements)` identity so overlays don't recompute every frame.
 */
export class BankPickupProjection {
    private cachePath: readonly BankPickupStep[] | null = null;
    private cacheTransports: readonly Transport[] | null = null;
    private cacheRequirements: Requirements | null = null;
    private cacheResult: BankPickupResult | null = null;

    get(
        path: readonly BankPickupStep[] | null,
        transports: readonly Transport[],
        requirements: Requirements | null,
        itemName: (itemId: number) => string,
    ): BankPickupResult | null {
        if (!path || path.length === 0 || !requirements) return null;
        if (
            path === this.cachePath
            && transports === this.cacheTransports
            && requirements === this.cacheRequirements
        ) {
            return this.cacheResult;
        }
        this.cachePath = path;
        this.cacheTransports = transports;
        this.cacheRequirements = requirements;
        this.cacheResult = analyzeBankPickup(path, transports, requirements, itemName);
        return this.cacheResult;
    }

    clear(): void {
        this.cachePath = null;
        this.cacheTransports = null;
        this.cacheRequirements = null;
        this.cacheResult = null;
    }
}
