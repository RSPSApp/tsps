import { CacheDefinitions } from "./CacheDefinitions";

type Row = { kind: string; id: number; baseId: number | null; fields: Record<string, unknown>; override?: boolean };

const BASES: Record<string, () => object> = {
    item: () => CacheDefinitions.getItem(0), npc: () => CacheDefinitions.getNpc(0), loc: () => CacheDefinitions.getObject(0),
};

/** Fields that a row only has when the cache gives them, so main's first item, NPC and object can lack them. */
const OPTIONAL = new Set([
    "recolorFrom", "recolorTo", "retextureFrom", "retextureTo", "params", "desc", "transforms", "model", "examine", "countObj", "countCo",
    "modelIds", "chatheadModelIds", "headIconSpriteIds", "headIconSpriteIndices", "canHideForOverlap", "overlapTintHsl", "isPet",
    "models", "types", "ambientSoundIds", "randomSeqIds", "randomSeqDelays",
]);

function checkFields(row: Row): void {
    const known = BASES[row.kind]();
    const unknown = Object.keys(row.fields).filter((field) => !(field in known) && !OPTIONAL.has(field));
    if (unknown.length) throw new Error(`${row.kind} ${row.id}: no field ${unknown.map((field) => `"${field}"`).join(", ")}`);
}

/**
 * The items, NPCs and objects that addins add and change (addins/README.md), before any plugin reads a definition.
 * One addin's rows are one source, so a row that main refuses only takes its own addin's rows along.
 */
export function applyAddinDefinitions(): void {
    const addins = (globalThis as any).__tspsAddins;
    if (!addins) return;
    const sources: [string, Row[]][] = [...addins.rows.added];
    if (addins.rows.changed.length) sources.push(["changes", addins.rows.changed]);
    for (const [name, rows] of sources) {
        try {
            rows.forEach(checkFields);
            CacheDefinitions.registerCustomDefinitions(rows, `addins:${name}`);
        } catch (error) {
            addins.fail(name, error);
        }
    }
}
