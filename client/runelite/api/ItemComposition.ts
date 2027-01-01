/** An item's cache definition, as far as ported plugins read it (RuneLite's ItemComposition). */
export interface ItemComposition {
    getId(): number;
    getName(): string;
    /** An int param, or -1 when the item has none by that key (RuneLite's getIntValue). */
    getIntValue(paramId: number): number;
    /** A string param, or "" when absent (RuneLite's getStringValue). */
    getStringValue(paramId: number): string;
    /** The noted/unnoted or placeholder counterpart id (RuneLite's getLinkedNoteId), -1 when none. */
    getLinkedNoteId(): number;
    getNote(): number;
    isStackable(): boolean;
    isMembers(): boolean;
    /** The name, also in a free world. */
    getMembersName(): string;
    /** The item a bank placeholder stands for, or the placeholder of an item; -1 when there is none. */
    getPlaceholderId(): number;
    /** -1 unless this is a placeholder. */
    getPlaceholderTemplateId(): number;
    /** What a general store would sell it for at most. */
    getPrice(): number;
    /** What High Level Alchemy gives, by that price. */
    getHaPrice(): number;
    isTradeable(): boolean;
    getInventoryActions(): (string | null)[];
    /** The inventory action a shift click does, or -1. */
    getShiftClickActionIndex(): number;
    getInventoryModel(): number;
}
