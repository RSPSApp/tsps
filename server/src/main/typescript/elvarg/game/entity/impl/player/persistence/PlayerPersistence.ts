import type { Player } from "../Player";
import { SaveLinks, type UnsavedState } from "./SaveLinks";
import { PlayerSave } from "../persistence/PlayerSave";
import { MAIN_PROFILE, PLAYER_PROFILES, profileStorageKey, type PlayerProfile } from "./PlayerProfile";
import { LOGIN_TOKENS_ATTRIBUTE } from "../../../../../net/login/LoginTokens";
const SKIP_PERSISTENCE_ATTRIBUTE = "bot-skip-persistence";



/** A stored copy of a player's save, kept by a backend that keeps a save history. */
export interface PlayerSaveSnapshot {
    id: number;
    savedAt: string;
    reason: string;
    bytes: number;
}

/** A character whose save was refused for what it holds (not for the disk): their unsaved state, for a recovery file. */
export interface RefusedSave {
    key: string;
    json: string;
    refusal: string;
}

/** The saves can't be opened. Aborts the startup: the world would run on another backend, or none, with old or new characters. */
export class SavesUnavailableError extends Error {
    constructor(saves: string, public readonly cause: unknown) {
        super(`Could not open the player saves at ${saves}: ${cause instanceof Error ? cause.message : cause}`);
        this.name = "SavesUnavailableError";
    }
}

export abstract class PlayerPersistence {
    /** The profiles, for the backends in plugins/persistence (which reach core through this class). */
    public static readonly MAIN_PROFILE: PlayerProfile = MAIN_PROFILE;
    /** A backend's key for a profile's save: see PlayerProfile.profileStorageKey. */
    public static readonly profileStorageKey = profileStorageKey;
    public static readonly SaveLinks = SaveLinks;
    public static readonly SavesUnavailableError = SavesUnavailableError;

    private readonly requestedSaves = new Map<Player, Set<string>>();
    /** Players among the requested whose saves go in one write (requestSaveTogether); no player is in two sets. */
    private requestedTogether: Set<Player>[] = [];
    private readonly requestErrors = new Map<Player, Error>();
    /** The players saved by the requests being made now (saveRequested): another request among them is met. */
    private savedNow: Set<Player> | null = null;
    /** Who got something from whom since their last save. Only a backend whose `saveTogether` uses `savable` and `linkedWith` sets it. */
    protected links: SaveLinks | null = null;
    /** While saves are held (holdSaves): the players who asked for one, with the reasons; else null. */
    private heldSaves: Map<Player, Set<string>> | null = null;
    /** Offline writes, counted (offlineWriteMark), and the count at each account name's last one. One server, one count. */
    private static offlineWrites = 0;
    /** The count (offlineWrites) at the last password change of each character's account. */
    private static readonly lastPasswordChange = new Map<string, number>();
    private static readonly lastOfflineWrite = new Map<string, number>();

    /** The plugins are loaded and this backend is the world's: another may have replaced one set before it. */
    public opened(): void {}

    /** The account's save for `profile` (its main character unless asked for another), or null. */
    abstract load(username: string, profile?: PlayerProfile): PlayerSave;
    /** `reason` says why the save happened ("logout", "autosave", "shutdown", ...); a backend with a history records it. The key is the player's name and profile. */
    abstract save(player: Player, reason?: string): void;
    abstract exists(username: string, profile?: PlayerProfile): boolean;
    /** Throws when the player can't be saved as they are now; writes nothing. A backend that checks its saves overrides it. */
    public checkSave(_player: Player): void {}

    /**
     * Saves players whose items just changed hands with each other. A backend that can writes all of them or none
     * (SQLite: one transaction); this default saves them one after another.
     */
    public saveTogether(players: Player[], reason?: string): void {
        for (const player of players) this.save(player, reason);
    }

    /**
     * External stores must use this path instead of editing a live account's saved row. Both
     * profiles share the name, so an online account blocks offline edits to either save, unless
     * `evenIfOnline` says the profile edited is not the one online (the account's other character).
     * `update` runs a second time, on the state in their recovery file, for a character kept out by one (heldFromLogin).
     */
    public async updateOffline(
        username: string,
        update: (save: PlayerSave) => void,
        reason = "offline-purchase",
        profile: PlayerProfile = MAIN_PROFILE,
        { evenIfOnline = false }: { evenIfOnline?: boolean } = {}
    ): Promise<boolean> {
        const { World } = require("../../../../World") as typeof import("../../../../World");
        const online = World.getPlayerByName(username);
        if (online && (!evenIfOnline || online.getProfile() === profile)) {
            throw new Error("Cannot update an online account through offline persistence");
        }
        const save = this.load(username, profile);
        if (!save) return false;
        const held = this.heldFromLogin(username, profile);
        const before = held ? this.savedText(username, profile) : null;
        update(save);
        this.saveOffline(username, save, reason, profile);
        this.noteOfflineWrite(username);
        const stored = this.writeDone(username, profile);
        const followed = held && this.followHeld(username, profile, update, { before, after: this.savedText(username, profile), stored });
        await stored;
        await followed;
        return true;
    }

    /**
     * Whether the character can't log in until a recovery file of theirs is restored or dismissed. Cheap enough for each
     * login. `log`: a login is refused for it, which the log names now and then.
     */
    public heldFromLogin(_username: string, _profile: PlayerProfile = MAIN_PROFILE, _options: { log?: boolean } = {}): boolean {
        return false;
    }

    /** The password hash in a held character's recovery file, "" when it can't be read there; null when they aren't held. For one that was never stored. */
    public heldPassword(_username: string, _profile: PlayerProfile): string | null {
        return null;
    }

    /** The save's text as it is now, the newest first; null when there is none. For followHeld. */
    protected savedText(_username: string, _profile: PlayerProfile): string | null {
        return null;
    }

    /** Makes an offline update of a held character to their recovery files too, once it is `stored`: `update` runs again, on that state. Never rejects. */
    protected async followHeld(_username: string, _profile: PlayerProfile, _update: (save: PlayerSave) => void,
        _change: { before: string | null; after: string | null; stored: Promise<void> }): Promise<void> {}

    /**
     * A login reads its save before the player is in the world (World.getPlayerByName finds them only once they've
     * entered), so an offline write can land in between. The login takes a mark before reading and, if
     * `writtenOfflineSince` says the name was written since, reads the save again as it enters.
     */
    public offlineWriteMark(): number {
        return PlayerPersistence.offlineWrites;
    }

    public writtenOfflineSince(username: string, mark: number): boolean {
        return (PlayerPersistence.lastOfflineWrite.get(this.offlineKey(username)) ?? -1) > mark;
    }

    /** Whether the password of this character's account was changed after the mark (offlineWriteMark), so a login from before it is void. */
    public passwordChangedSince(username: string, mark: number): boolean {
        return (PlayerPersistence.lastPasswordChange.get(this.offlineKey(username)) ?? -1) > mark;
    }

    /** A backend writing a save other than through updateOffline (a rollback) records it here too. */
    protected noteOfflineWrite(username: string): void {
        PlayerPersistence.lastOfflineWrite.set(this.offlineKey(username), ++PlayerPersistence.offlineWrites);
    }

    private offlineKey(username: string): string {
        const { Accounts } = require("../Accounts") as typeof import("../Accounts");
        return Accounts.key(username);
    }

    /**
     * Copies a character's save into another of the account's profiles (a Hardcore character
     * transferring to the normal game). Never overwrites: false when `to` already has a save or
     * `from` has none. The account must be offline, as for any offline edit.
     */
    public async copyProfile(username: string, from: PlayerProfile, to: PlayerProfile, reason = "profile-copy"): Promise<boolean> {
        const { World } = require("../../../../World") as typeof import("../../../../World");
        if (World.getPlayerByName(username)) {
            throw new Error("Cannot copy an online account's save");
        }
        if (this.heldFromLogin(username, from) || this.heldFromLogin(username, to)) {
            throw new Error("Cannot copy the save of a character with a recovery file to be restored or dismissed");
        }
        if (from === to || this.exists(username, to)) return false;
        const save = this.load(username, from);
        if (!save) return false;
        this.saveOffline(username, save, reason, to);
        this.noteOfflineWrite(username);
        await this.writeDone(username, to);
        return true;
    }

    /** Removes a profile's save; a backend that keeps a history re-keys it so a new character of that name starts clean. */
    public async delete(_username: string, _profile: PlayerProfile = MAIN_PROFILE): Promise<void> {
        throw new Error("This persistence backend does not support deleting saves");
    }

    /** Waits for the newest write of this one save; another character's failed write doesn't fail it. A backend that can't tell them apart waits for all. */
    protected async writeDone(_username: string, _profile: PlayerProfile = MAIN_PROFILE): Promise<void> {
        await this.flush();
    }

    protected saveOffline(_username: string, _save: PlayerSave, _reason: string, _profile: PlayerProfile = MAIN_PROFILE): void {
        throw new Error("This persistence backend does not support offline updates");
    }

    /**
     * A new password for the account: the live character takes it (and signs out its remembered
     * logins) and its save is written now; then every save of every character of the account, on
     * both profiles, gets the same hash with its remembered logins signed out, offline. The
     * credential is the primary's, but an alt's save keeps a copy of the hash: if accounts.json
     * were lost, an alt with no hash would open with any password (an empty hash is a new account),
     * so the copy must never be stale. The account's other characters are offline (one character
     * of an account online at a time). Every save is attempted; the first failure is thrown after.
     */
    public async changePassword(player: Player, passwordHashWithSalt: string): Promise<void> {
        if (this.heldSaves) throw new Error("Cannot change a password while the server is shutting down");
        // A player who left while the hash was made: their new login takes it, or else their stored save does.
        if (player.hasLeftWorld?.()) {
            const { World } = require("../../../../World") as typeof import("../../../../World");
            player = World.getPlayerByName(player.getUsername()) ?? player;
        }
        const offline = player.hasLeftWorld?.() === true;
        player.setPasswordHashWithSalt(passwordHashWithSalt);
        if (!offline) this.requestSave(player, "password-change");
        let failure = await this.writePassword(player.getUsername(), passwordHashWithSalt, offline ? null : player);
        // The live character's save counts too: the change is only done once it is stored.
        if (!offline) {
            try {
                await this.flush(player);
            } catch (error) {
                failure ??= error;
            }
        }
        if (failure) throw failure;
    }

    /** changePassword for the account of a character that may be offline (a reset by the world's owner). */
    public async changeAccountPassword(username: string, passwordHashWithSalt: string): Promise<void> {
        if (this.heldSaves) throw new Error("Cannot change a password while the server is shutting down");
        const { World } = require("../../../../World") as typeof import("../../../../World");
        const { Accounts } = require("../Accounts") as typeof import("../Accounts");
        // A saved bot in line to enter has read its save already, so it would write the old password back.
        const playing = (name: string) => World.getPlayerByName(name)
            ?? World.getAddPlayerQueue().find((player) => Accounts.key(player.getUsername()) === Accounts.key(name));
        // One whose save isn't written (a throwaway bot with the name) can't take it for the account: updateOffline refuses instead.
        const live = this.accountNames(username).map(playing).find((player) => player && this.isStored(player));
        if (live) return this.changePassword(live, passwordHashWithSalt);
        const failure = await this.writePassword(username, passwordHashWithSalt, null);
        if (failure) throw failure;
    }

    /** Every character of the account this one belongs to, itself included. */
    private accountNames(username: string): string[] {
        const { Accounts } = require("../Accounts") as typeof import("../Accounts");
        const account = Accounts.accountOf(username);
        const names = account ? Accounts.charactersOf(account).map((character) => character.name) : [];
        if (!names.some((name) => Accounts.key(name) === Accounts.key(username))) names.push(username);
        return names;
    }

    /** Writes the hash to every save of the account but the one `live` is playing, which requestSave writes. Returns the first failure. */
    private async writePassword(username: string, passwordHashWithSalt: string, live: Player | null): Promise<unknown> {
        const { Accounts } = require("../Accounts") as typeof import("../Accounts");
        let failure: unknown = null;
        const names = this.accountNames(username);
        const change = ++PlayerPersistence.offlineWrites;
        for (const name of names) PlayerPersistence.lastPasswordChange.set(this.offlineKey(name), change);
        for (const name of names) {
            const same = Accounts.key(name) === Accounts.key(username);
            for (const profile of PLAYER_PROFILES) {
                if (same && live && profile === live.getProfile()) continue;
                try {
                    if (!this.exists(name, profile)) continue;
                    await this.updateOffline(name, (save) => this.replaceCredentials(save, passwordHashWithSalt), "password-change", profile, { evenIfOnline: same });
                } catch (error) {
                    console.error(`[persistence] could not write the new password to ${name} (${profile})`, error);
                    failure ??= error;
                }
            }
        }
        return failure;
    }

    private replaceCredentials(save: PlayerSave, passwordHashWithSalt: string): void {
        save.setPasswordHashWithSalt(passwordHashWithSalt);
        save.attributes = { ...(save.attributes ?? {}), [LOGIN_TOKENS_ATTRIBUTE]: [] };
    }

    /**
     * A shutdown has saved everyone, and that save is their last. Requests still waiting are written first;
     * later saves of a player are only noted, for resumeSaves. Offline updates still go through.
     */
    public holdSaves(): void {
        this.saveRequested();
        this.heldSaves ??= new Map();
    }

    /** The shutdown was cancelled: saves are written again, first those of the players who missed one. */
    public resumeSaves(): void {
        const held = this.heldSaves;
        this.heldSaves = null;
        for (const [player, reasons] of held ?? []) this.requestSave(player, [...reasons].join(","));
    }

    /**
     * For a backend's `save`: whether to leave this one out. A player who has left the world was saved as they
     * left, and that stays; the caller's change is logged as not saved. While saves are held, it waits for
     * resumeSaves.
     */
    protected holdBack(player: Player, reason: string): boolean {
        if (player.hasLeftWorld?.()) {
            console.warn(`[persistence] ${player.getUsername()} has left the world; not saved again (${reason})`);
            return true;
        }
        if (!this.heldSaves) return false;
        const reasons = this.heldSaves.get(player) ?? new Set<string>();
        reasons.add(reason);
        this.heldSaves.set(player, reasons);
        return true;
    }

    /** Snapshot after the current operation finishes; overlapping triggers share one write. */
    public requestSave(player: Player, reason: string): void {
        if (!player || player.getAttribute?.(SKIP_PERSISTENCE_ATTRIBUTE) === true) return;
        if (this.holdBack(player, reason)) return;
        if (this.requestedSaves.size === 0) queueMicrotask(() => this.saveRequested());
        const reasons = this.requestedSaves.get(player) ?? new Set<string>();
        reasons.add(reason);
        this.requestedSaves.set(player, reasons);
    }

    /**
     * As requestSave, for players whose items just changed hands: the snapshots, taken after the current operation, go
     * to `saveTogether`. Requests that share a player become one write.
     */
    public requestSaveTogether(players: Player[], reason: string): void {
        for (const player of players) this.requestSave(player, reason);
        if (this.heldSaves) this.links?.link(players.filter((player) => this.heldSaves!.has(player)));
        let together = new Set(players.filter((player) => this.requestedSaves.has(player)));
        if (together.size < 2) return;
        const others = this.requestedTogether.filter((set) => {
            if (![...set].some((player) => together.has(player))) return true;
            together = new Set([...together, ...set]);
            return false;
        });
        this.requestedTogether = [...others, together];
    }

    /**
     * The givers of a stack or a shop's stock, once `player` has put something of theirs in it: those of `givers` who
     * aren't stored since, and the player. Null when there is nobody to note: a bot is noted only while linked with a player.
     */
    public withGiver(givers: UnsavedState[] | null | undefined, player: Player): UnsavedState[] | null {
        if (!this.links || !player || player.hasLeftWorld?.() || (!this.isStored(player) && !this.links.groupOf(player))) return givers ?? null;
        return this.joinGivers(givers, [this.links.stateOf(player)]);
    }

    /** The givers of two stacks that became one. Past the limit the first noted are saved at once, and need no note. */
    public joinGivers(a: UnsavedState[] | null | undefined, b: UnsavedState[] | null | undefined): UnsavedState[] | null {
        const givers = [...new Set([...(a ?? []), ...(b ?? [])])].filter((giver) => giver.player);
        for (const { player } of givers.splice(0, givers.length - SaveLinks.LIMIT)) {
            for (const member of this.links?.groupOf(player!) ?? [player!]) this.requestSave(member, "linked-players");
        }
        return givers.length > 0 ? givers : null;
    }

    /** `player` got something from a stack or stock with these givers: whoever isn't stored since is saved together with them, whichever is saved next. */
    public received(player: Player, givers: UnsavedState[] | null | undefined): void {
        const from = (givers ?? []).flatMap((giver) => giver.player && giver.player !== player ? [giver.player] : []);
        if (!this.links || from.length === 0) return;
        const group = this.links.link([player, ...from]);
        if (group.size <= SaveLinks.LIMIT || this.heldSaves) return;
        for (const member of group) this.requestSave(member, "linked-players");
    }

    /** Whether the player's saves are written at all: some bots' aren't. */
    private isStored(player: Player): boolean {
        return player.getAttribute?.(SKIP_PERSISTENCE_ATTRIBUTE) !== true;
    }

    /** For a backend's `saveTogether`: those of `players` to save now (see holdBack). Held, they are linked, so resumeSaves still saves them together. */
    protected savable(players: Player[], reason: string): Player[] {
        const now = players.filter((player) => player && player.getUsername() && !this.holdBack(player, reason));
        if (this.heldSaves) this.links?.link(players.filter((player) => player && !player.hasLeftWorld?.()));
        return now;
    }

    /** The players to save along with `players`. One who has left the world can be among them: their save is made already. */
    protected linkedWith(players: Player[]): Player[] {
        const linked = new Set(players.flatMap((player) => [...(this.links?.groupOf(player) ?? [])]));
        return [...linked].filter((player) => !players.includes(player) && this.isStored(player));
    }

    /** The saves of `players` are on their way: their links are done, and what had left each until now, for the backend to settle once stored. */
    protected saveSent(players: Player[]): Map<Player, UnsavedState> {
        for (const player of players) this.savedNow?.add(player);
        return this.links?.sent(players) ?? new Map();
    }

    /** Before a direct save of `players`: one asked for together with others goes first, or their own would reach the disk ahead of it. */
    protected saveJoinedFirst(players: Player[]): void {
        if (this.requestedTogether.some((set) => players.some((player) => set.has(player)))) this.saveRequested();
    }

    /** Logout and full-world saves already snapshot the final state themselves. */
    public cancelRequestedSave(player: Player): void {
        this.saveJoinedFirst([player]);
        this.requestedSaves.delete(player);
        this.requestErrors.delete(player);
    }

    protected saveRequested(): void {
        const pending = [...this.requestedSaves];
        const requested = new Map(pending);
        const together = this.requestedTogether;
        this.requestedSaves.clear();
        this.requestedTogether = [];
        const savedNow = this.savedNow = new Set<Player>();
        const alone = pending.map(([player]) => player).filter((player) => !together.some((set) => set.has(player)));
        for (const players of [...together.map((set) => [...set]), ...alone.map((player) => [player])]) {
            if (players.every((player) => savedNow.has(player))) continue; // Along with someone they are linked with.
            const reason = [...new Set(players.flatMap((player) => [...(requested.get(player) ?? [])]))].join(",");
            try {
                if (players.length > 1) this.saveTogether(players, reason);
                else this.save(players[0], reason);
                for (const player of players) this.requestErrors.delete(player);
            } catch (error) {
                for (const player of players) this.requestErrors.set(player, error instanceof Error ? error : new Error(String(error)));
                console.error(`[persistence] Could not snapshot ${players.map((player) => player.getUsername()).join(" and ")}`, error);
            }
        }
        this.savedNow = null;
    }

    /**
     * Waits for the saves made so far. Fails while a held one is missing: nobody may count on it as written.
     * With `player`, only that player's saves count: another's failed save is not theirs.
     */
    public async flush(player?: Player): Promise<void> {
        this.saveRequested();
        if (player) {
            if (this.heldSaves?.has(player)) throw new Error("The save is held: the server is shutting down");
            const error = this.requestErrors.get(player);
            if (error) throw error;
            return;
        }
        if (this.heldSaves?.size) throw new Error("Saves are held: the server is shutting down");
        if (this.requestErrors.size > 0) throw this.requestErrors.values().next().value;
    }

    /**
     * For a shutdown: waits as `flush` does, but characters whose own save was refused don't fail it; they are returned,
     * for `writeRecoveryFiles`. A backend without recovery files fails for them too.
     */
    public async refusedAtShutdown(): Promise<RefusedSave[]> {
        await this.flush();
        return [];
    }

    /** Writes a recovery file for each and returns the files; when one can't be written it throws and leaves none. */
    public writeRecoveryFiles(_refused: RefusedSave[]): string[] {
        return [];
    }

    /** Makes the saves still asked for. A backend that keeps its own record of failed saves needs none of these errors. */
    protected settleRequests(): void {
        this.saveRequested();
        this.requestErrors.clear();
    }

    /** Whether this backend keeps a history of saves to roll back to. */
    public supportsHistory(): boolean {
        return false;
    }

    /** A player's snapshots, newest first. */
    public listSnapshots(_username: string, _limit?: number, _profile: PlayerProfile = MAIN_PROFILE): PlayerSaveSnapshot[] {
        return [];
    }

    /**
     * Puts a snapshot back as the player's save and returns it; null when there is no such snapshot. Not for a
     * character who is online: take them out of the world first (`World.removeNow`), or they could go on handing over
     * what the copy still has.
     */
    public restoreSnapshot(_username: string, _id: number, _profile: PlayerProfile = MAIN_PROFILE): PlayerSaveSnapshot | null {
        return null;
    }

    public async encryptPassword(plainPassword: string): Promise<string> {
        const { PasswordUtil } = require(
            "../../../../../util/PasswordUtil"
        ) as typeof import("../../../../../util/PasswordUtil");
        const passwordEncrypt: string = await PasswordUtil.generatePasswordHashWithSalt(plainPassword);
        return passwordEncrypt;
    }

    public async checkPassword(password: string, playerSave: PlayerSave): Promise<boolean> {
        const { PasswordUtil } = require(
            "../../../../../util/PasswordUtil"
        ) as typeof import("../../../../../util/PasswordUtil");
        const passwordHashWithSalt = playerSave.getPasswordHashWithSalt();
        const isMatch: boolean = await PasswordUtil.passwordsMatch(password, passwordHashWithSalt);
        return isMatch;
    }
}
