export class ConfigChanged {
    constructor(
        private readonly group: string,
        private readonly key: string,
        private readonly oldValue: string | undefined,
        private readonly newValue: string | undefined,
        private readonly profile?: string | null,
    ) {}

    /** The character it was saved for (`RuneScapeProfile.getKey()`), or null for an ordinary setting. */
    getProfile(): string | null {
        return this.profile ?? null;
    }

    getGroup(): string {
        return this.group;
    }

    getKey(): string {
        return this.key;
    }

    getOldValue(): string | undefined {
        return this.oldValue;
    }

    getNewValue(): string | undefined {
        return this.newValue;
    }
}
