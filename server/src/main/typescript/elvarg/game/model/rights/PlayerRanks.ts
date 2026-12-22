import * as fs from "fs";
import * as path from "path";
import { PlayerRights } from "./PlayerRights";

export interface PlayerRank {
    id: number;
    name: string;
    permissionLevel: number;
    crown?: { kind: "mod-icon" | "sprite"; id: number };
}

/** Rank identity and appearance never participate in permission comparisons. */
export class PlayerRanks {
    private static ranks: readonly PlayerRank[];

    public static validate(input: unknown): readonly PlayerRank[] {
        if (!Array.isArray(input)) throw new Error("Ranks must be an array");
        const seen = new Set<number>();
        const rows = input.map((row): PlayerRank => {
            if (!row || !Number.isSafeInteger(row.id) || row.id < 0 || seen.has(row.id)) throw new Error("Invalid or duplicate rank id");
            seen.add(row.id);
            if (typeof row.name !== "string" || !row.name.trim() || row.name.length > 64) throw new Error(`Invalid name for rank ${row.id}`);
            const permissionLevel = row.permissionLevel === undefined ? 0 : row.permissionLevel;
            if (!Number.isInteger(permissionLevel) || permissionLevel < 0 || permissionLevel > 4) throw new Error(`Invalid permission level for rank ${row.id}`);
            if (row.id <= 4 && permissionLevel !== row.id) throw new Error(`Built-in rank ${row.id} must retain permission level ${row.id}`);
            const crown = row.crown;
            if (crown !== undefined && (!crown || !["mod-icon", "sprite"].includes(crown.kind) || !Number.isSafeInteger(crown.id) || crown.id < 0 || (crown.kind === "mod-icon" ? crown.id > 127 : crown.id < 2000000))) throw new Error(`Invalid crown for rank ${row.id}`);
            return Object.freeze({ id: row.id, name: row.name.trim(), permissionLevel, ...(crown === undefined ? {} : { crown: Object.freeze({ kind: crown.kind, id: crown.id }) }) });
        });
        if ([0, 1, 2, 3, 4].some(id => !seen.has(id))) throw new Error("Ranks must include built-in ranks 0 through 4");
        if (new Set(rows.filter(row => row.crown?.kind === "sprite").map(row => row.crown.id)).size > 128) throw new Error("At most 128 custom crown sprites are supported");
        return Object.freeze(rows);
    }

    public static all(): readonly PlayerRank[] {
        if (!this.ranks) this.ranks = this.validate(JSON.parse(fs.readFileSync(path.resolve("data/definitions/ranks.json"), "utf8")));
        return this.ranks;
    }

    public static find(id: number): PlayerRank | undefined { return this.all().find(rank => rank.id === id); }
    public static resolve(id: number): PlayerRank { return this.find(id) ?? this.find(0); }
    public static rights(id: number): PlayerRights { return PlayerRights.fromId(this.resolve(id).permissionLevel); }
}
