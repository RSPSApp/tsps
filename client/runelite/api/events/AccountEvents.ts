/** Another account logged in. `client.getAccountHash()` has the new one. */
export class AccountHashChanged {}

/** Another account enters the world, before anything of it arrives. `client.getUsername()` has its name. */
export class UsernameChanged {}

/** The client goes to another world, or learnt what kind of world it is. Posted before it connects. */
export class WorldChanged {}

/**
 * Settings per character now belong to another one: another account logged in, or the same one on
 * another kind of world. Null is a character without saved settings.
 */
export class RuneScapeProfileChanged {
    constructor(
        private readonly previousProfile: string | null,
        private readonly newProfile: string | null,
    ) {}

    getPreviousProfile(): string | null {
        return this.previousProfile;
    }

    getNewProfile(): string | null {
        return this.newProfile;
    }
}
