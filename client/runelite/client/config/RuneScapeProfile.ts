import type { RuneScapeProfileType } from "./RuneScapeProfileType";

/** A character that settings are kept for: an account on one kind of world. */
export class RuneScapeProfile {
    static readonly ACCOUNT_HASH_INVALID = -1;

    constructor(
        private readonly displayName: string | undefined,
        private readonly type: RuneScapeProfileType | undefined,
        private readonly accountHash: number,
        private readonly key: string,
    ) {}

    getDisplayName(): string | undefined {
        return this.displayName;
    }

    getType(): RuneScapeProfileType | undefined {
        return this.type;
    }

    getAccountHash(): number {
        return this.accountHash;
    }

    /** What its settings are stored under: "rsprofile." and eight characters. */
    getKey(): string {
        return this.key;
    }
}
