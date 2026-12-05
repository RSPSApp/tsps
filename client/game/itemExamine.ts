/** Every bank note's examine: the server's ItemDefinition.NOTED_EXAMINE sends the same line. */
export const NOTED_EXAMINE = "Swap this note at any bank for the equivalent item.";

/** The item fields the local examine reads. */
export type ItemExamineDefinition = {
    name?: string;
    examine?: string;
    noteTemplate?: number;
    placeholderTemplate?: number;
    placeholder?: number;
};

/**
 * The text shown when an inventory or bank item is examined locally.
 *
 * The cache carries no examine for notes or bank placeholders, so this mirrors the server's
 * ItemDefinition.getExamine(): the item's own text, the shared note line, the real item behind a
 * placeholder, then the item's name. Returns null when there is nothing to show.
 */
export function itemExamineText(
    itemId: number,
    definition: (id: number) => ItemExamineDefinition | undefined,
): string | null {
    const seen = new Set<number>();
    let current = itemId;
    while (current >= 0 && !seen.has(current)) {
        seen.add(current);
        const item = definition(current);
        if (!item) return null;
        const examine = typeof item.examine === "string" ? item.examine.trim() : "";
        if (examine && examine !== "null") return examine;
        if ((item.noteTemplate ?? -1) !== -1) return NOTED_EXAMINE;
        if ((item.placeholderTemplate ?? -1) !== -1 && (item.placeholder ?? -1) >= 0) {
            current = item.placeholder!;
            continue;
        }
        return item.name && item.name !== "null" ? item.name : null;
    }
    return null;
}
