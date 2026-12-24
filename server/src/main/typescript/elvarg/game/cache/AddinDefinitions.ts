import { CacheDefinitions } from "./CacheDefinitions";

type Layer = { addin: string; kind: string; id: number; baseId?: number | null; fields: Record<string, unknown>; off?: boolean };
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

function checkFields(row: Pick<Row, "kind" | "id" | "fields">): void {
    const known = BASES[row.kind]();
    const unknown = Object.keys(row.fields).filter((field) => !(field in known) && !OPTIONAL.has(field));
    if (unknown.length) throw new Error(`${row.kind} ${row.id}: no field ${unknown.map((field) => `"${field}"`).join(", ")}`);
}

/**
 * The items, NPCs and objects that addins add and change (addins/README.md), before any plugin reads a definition.
 * One addin's rows are one source, so a row that main refuses only takes its own addin's rows along. Changes of main's rows
 * are one source for all addins, because two addins can change one row: an addin whose change is refused is left out first.
 */
export function applyAddinDefinitions(): void {
    const addins = (globalThis as any).__tspsAddins;
    if (!addins) return;
    for (const [name, rows] of addins.rows.added as Map<string, Row[]>) {
        try {
            rows.forEach(checkFields);
            CacheDefinitions.registerCustomDefinitions(rows, `addins:${name}`);
        } catch (error) {
            addins.dropAdded(name);
            addins.fail(name, error);
        }
    }
    applyChanges(addins);
}

const CHANGES = "addins:changes";

function applyChanges(addins: any): void {
    const all: Layer[] = addins.rows.layers;
    if (!all.length) return;
    const refused = new Set<string>();
    for (const name of new Set(all.map((layer) => layer.addin))) {
        try {
            const own = all.filter((layer) => layer.addin === name);
            own.forEach(checkFields);
            CacheDefinitions.registerCustomDefinitions(addins.mergeLayers(own), CHANGES);
        } catch (error) {
            refused.add(name);
            addins.fail(name, error);
        }
    }
    if (refused.size) addins.dropChanges(refused);
    try {
        CacheDefinitions.registerCustomDefinitions(addins.rows.changed, CHANGES);
    } catch (error) {
        // Each addin's changes are fine alone, so it is the combination: none of them is used.
        CacheDefinitions.registerCustomDefinitions([], CHANGES);
        const names = new Set<string>(addins.rows.layers.map((layer: Layer) => layer.addin));
        names.forEach((name) => addins.fail(name, error));
        addins.dropChanges(names);
    }
}
