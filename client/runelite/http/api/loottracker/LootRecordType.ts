/** What gave loot (RuneLite's LootRecordType). */
export const LootRecordType = { NPC: "NPC", PLAYER: "PLAYER", EVENT: "EVENT", PICKPOCKET: "PICKPOCKET", UNKNOWN: "UNKNOWN" } as const;
export type LootRecordType = (typeof LootRecordType)[keyof typeof LootRecordType];
