/**
 * Measured hitpoint and stat regen intervals (ticks per point) for ordinary monsters that don't
 * regenerate at the NPC default of 100 ticks, by cache name. The rows are world data in
 * data/definitions/npc-regen-rates.json (sources there); NpcDefinitionLoader loads them here.
 */
let measuredRegenTicksByName: ReadonlyMap<string, number> = new Map();

/** Replace the table with the rows of npc-regen-rates.json; a missing or unknown file leaves it empty. */
export function loadMeasuredRegenRates(source: unknown): number {
    const rows = new Map<string, number>();
    const file = source as { schema_version?: unknown; rates?: unknown } | null | undefined;
    if (file && file.schema_version !== 1) throw new Error("Unsupported NPC regen rate schema");
    if (file?.rates && typeof file.rates === "object") {
        for (const [name, ticks] of Object.entries(file.rates as Record<string, unknown>)) {
            if (Number.isInteger(ticks) && (ticks as number) > 0) rows.set(name.trim().toLowerCase(), ticks as number);
        }
    }
    measuredRegenTicksByName = rows;
    return rows.size;
}

/** How many monster names have a measured rate (the rows loaded from npc-regen-rates.json). */
export function measuredRegenRateCount(): number {
    return measuredRegenTicksByName.size;
}

/** The measured regen interval for an NPC with this cache name, or undefined for the default. */
export function measuredRegenTicks(name: string | null | undefined): number | undefined {
    if (!name) return undefined;
    return measuredRegenTicksByName.get(name.trim().toLowerCase());
}
