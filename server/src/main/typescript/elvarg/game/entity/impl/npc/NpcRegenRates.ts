/**
 * Measured hitpoint and stat regen intervals (ticks per point) for ordinary monsters that don't
 * regenerate at the NPC default of 100 ticks, by cache name (Wiki, User:Orion/Regen, measured with
 * Monster Examine; every listed row gives the same hitpoint and stat interval).
 *
 * Encounter-owned rates stay with their plugins, which set them after spawn (General Graardor,
 * Commander Zilyana, Zulrah, Cerberus, the Corporeal Beast, Chambers of Xeric). Rows left out on
 * purpose: Ghost, Dagannoth, Shade and Cave bug (the name covers unrelated monsters of very
 * different levels, and the table doesn't say which one was measured) and Vorkath (its rate
 * follows its sleeping or awake form).
 */
const MEASURED_REGEN_TICKS: ReadonlyMap<string, number> = new Map([
    ["aberrant spectre", 5],
    ["banshee", 5],
    ["cave crawler", 5],
    ["deviant spectre", 5],
    ["gargoyle", 5],
    ["greater nechryael", 5],
    ["kurask", 5],
    ["nechryael", 5],
    ["twisted banshee", 5],
    ["skeletal wyvern", 10],
    ["black demon", 20],
    ["greater demon", 20],
    ["lesser demon", 20],
    ["black dragon", 20],
    ["blue dragon", 20],
    ["green dragon", 20],
    ["red dragon", 20],
    ["bronze dragon", 20],
    ["iron dragon", 20],
    ["steel dragon", 20],
    ["brutal black dragon", 20],
    ["brutal blue dragon", 20],
    ["brutal red dragon", 20],
    ["hellhound", 50],
    ["mountain troll", 50],
]);

/** The measured regen interval for an NPC with this cache name, or undefined for the default. */
export function measuredRegenTicks(name: string | null | undefined): number | undefined {
    if (!name) return undefined;
    return MEASURED_REGEN_TICKS.get(name.trim().toLowerCase());
}
