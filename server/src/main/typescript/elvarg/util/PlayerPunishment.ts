import { canonicalAddress } from "./IpAddress";
import { Misc } from "./Misc";
import * as fs from "fs";
import * as path from "path";

export class PlayerPunishment {
    private static writes: Promise<void> = Promise.resolve();
    private static readonly writeErrors = new Map<string, Error>();

    public static async flush(): Promise<void> {
        await this.writes;
        if (this.writeErrors.size) throw this.writeErrors.values().next().value;
    }

    private static saveOnlineAccount(username: string): void {
        const { World } = require("../game/World") as typeof import("../game/World");
        const { GameConstants } = require("../game/GameConstants") as typeof import("../game/GameConstants");
        const player = World.getPlayerByName(username);
        if (player) GameConstants.PLAYER_PERSISTENCE.requestSave(player, "staff-punishment");
    }

    private static enqueue(file: string, write: () => Promise<unknown>): void {
        this.writes = this.writes.then(async () => {
            try {
                await fs.promises.mkdir(path.dirname(file), { recursive: true });
                await write();
                this.writeErrors.delete(file);
            } catch (error) {
                this.writeErrors.set(file, error instanceof Error ? error : new Error(String(error)));
                console.error(`[punishments] Failed to persist ${file}`, error);
            }
        });
    }
    private static readonly BAN_DIRECTORY = "./data/saves/";
    private static readonly MUTE_DIRECTORY = "./data/saves/";

    /** IP addresses in one spelling (canonicalAddress), whichever the file or the caller uses. */
    public static IPSBanned: string[] = [];
    public static IPSMuted: string[] = [];
    public static AccountsBanned: string[] = [];
    public static AccountsMuted: string[] = [];

    public static init() {
        // Ensure directories exist.
        fs.mkdirSync(path.dirname(PlayerPunishment.BAN_DIRECTORY + "placeholder"), { recursive: true });
        fs.mkdirSync(path.dirname(PlayerPunishment.MUTE_DIRECTORY + "placeholder"), { recursive: true });

        // In case we're reloading bans, reset lists first.
        PlayerPunishment.AccountsBanned = [];
        PlayerPunishment.AccountsMuted = [];

        PlayerPunishment.reloadIPBans();
        PlayerPunishment.initializeList(PlayerPunishment.BAN_DIRECTORY, "Bans", PlayerPunishment.AccountsBanned);
        PlayerPunishment.reloadIPMutes();
        PlayerPunishment.initializeList(PlayerPunishment.MUTE_DIRECTORY, "Mutes", PlayerPunishment.AccountsMuted);
        // A name added by hand may be in any case: hold it in the spelling ban() and banned() use.
        PlayerPunishment.AccountsBanned = PlayerPunishment.AccountsBanned.map(PlayerPunishment.accountName);
        PlayerPunishment.AccountsMuted = PlayerPunishment.AccountsMuted.map(PlayerPunishment.accountName);
    }

    /** The spelling the account lists use for a name, with a run of spaces and underscores as one space and none at the ends; a blank line stays blank. */
    public static accountName(name: string): string {
        const tidy = name.replace(/[ _]{2,}/g, " ").replace(/^[\s_]+|[\s_]+$/g, "");
        return tidy ? Misc.formatPlayerName(tidy.toLowerCase()) : "";
    }

    public static initializeList(directory: string, file: string, list: string[]) {
        try {
            const fullPath = `${directory}${file}.txt`;
            if (!fs.existsSync(fullPath)) {
                return;
            }
            const data = fs.readFileSync(fullPath, 'utf8');
            // A hand-edited file may use Windows line endings.
            list.push(...data.split(/\r?\n/));
        } catch (e) {
            console.error(e);
        }
    }

    /** The spelling the IP lists use for an address; "" for a player with none. */
    public static canonicalIP(IP: string | null | undefined): string {
        return canonicalAddress(IP ?? "");
    }

    public static addBannedIP(IP: string) {
        IP = canonicalAddress(IP);
        if (!this.IPSBanned.includes(IP)) {
            this.addToFile(`${this.BAN_DIRECTORY}IPBans.txt`, IP);
            this.IPSBanned.push(IP);
        }
    }
    public static addMutedIP(IP: string) {
        IP = canonicalAddress(IP);
        if (!this.IPSMuted.includes(IP)) {
            this.addToFile(`${this.MUTE_DIRECTORY}IPMutes.txt`, IP);
            this.IPSMuted.push(IP);
        }
    }

    public static removeBannedIP(IP: string) {
        this.deleteFromFile(`${this.BAN_DIRECTORY}IPBans.txt`, IP, canonicalAddress);
        this.IPSBanned = this.IPSBanned.filter(address => address !== canonicalAddress(IP));
    }

    public static removeMutedIP(IP: string) {
        this.deleteFromFile(`${this.MUTE_DIRECTORY}IPMutes.txt`, IP, canonicalAddress);
        this.IPSMuted = this.IPSMuted.filter(address => address !== canonicalAddress(IP));
    }

    public static ban(p: string) {
        p = PlayerPunishment.accountName(p);
        if (!this.AccountsBanned.includes(p)) {
            this.addToFile(`${this.BAN_DIRECTORY}Bans.txt`, p);
        }
        this.AccountsBanned.push(p);
        this.saveOnlineAccount(p);
    }

    public static mute(p: string) {
        p = PlayerPunishment.accountName(p);
        if (!this.AccountsMuted.includes(p)) {
            this.addToFile(`${this.MUTE_DIRECTORY}Mutes.txt`, p);
        }
        this.AccountsMuted.push(p);
        this.saveOnlineAccount(p);
    }

    public static banned(player: string): boolean {
        player = PlayerPunishment.accountName(player);
        return this.AccountsBanned.includes(player);
    }

    /** Returns whether the player is banned after the change. */
    public static toggleBan(player: string): boolean {
        if (this.banned(player)) {
            this.unban(player);
            return false;
        }
        this.ban(player);
        return true;
    }

    public static muted(player: string): boolean {
        player = PlayerPunishment.accountName(player);
        return this.AccountsMuted.includes(player);
    }

    /** Returns whether the player is muted after the change. */
    public static toggleMute(player: string): boolean {
        if (this.muted(player)) {
            this.unmute(player);
            return false;
        }
        this.mute(player);
        return true;
    }

    public static IPBanned(IP: string): boolean {
        return IP.trim().length > 0 && this.IPSBanned.includes(canonicalAddress(IP));
    }

    public static IPMuted(IP: string): boolean {
        // A player with no address (a test or scripted player) cannot be IP-muted; it must not make chat throw.
        return typeof IP === "string" && IP.trim().length > 0 && this.IPSMuted.includes(canonicalAddress(IP));
    }

    public static unban(player: string) {
        player = PlayerPunishment.accountName(player);
        this.deleteFromFile(`${this.BAN_DIRECTORY}Bans.txt`, player, PlayerPunishment.accountName);
        this.AccountsBanned = this.AccountsBanned.filter(p => p !== player);
        this.saveOnlineAccount(player);
    }

    public static unmute(player: string) {
        player = PlayerPunishment.accountName(player);
        this.deleteFromFile(`${this.MUTE_DIRECTORY}Mutes.txt`, player, PlayerPunishment.accountName);
        this.AccountsMuted = this.AccountsMuted.filter(p => p !== player);
        this.saveOnlineAccount(player);
    }

    public static reloadIPBans() {
        this.IPSBanned = [];
        this.initializeList(this.BAN_DIRECTORY, "IPBans", this.IPSBanned);
        this.IPSBanned = this.IPSBanned.map(canonicalAddress);
    }

    public static reloadIPMutes() {
        this.IPSMuted = [];
        this.initializeList(this.MUTE_DIRECTORY, "IPMutes", this.IPSMuted);
        this.IPSMuted = this.IPSMuted.map(canonicalAddress);
    }

    /** A list file's text; "" when there is none yet. */
    private static readList(file: string): Promise<string> {
        return fs.promises.readFile(file, 'utf8').catch((error) => {
            if (error.code === "ENOENT") return "";
            throw error;
        });
    }

    public static deleteFromFile(file: string, player: string, spelling = (line: string) => line) {
        this.enqueue(file, async () => {
            const data = await this.readList(file);
            await fs.promises.writeFile(file, data.split(/\r?\n/).filter(p => spelling(p) !== spelling(player)).join('\n'));
        });
    }

    public static addToFile(file: string, player: string) {
        this.enqueue(file, async () => {
            const data = await this.readList(file);
            // A file edited by hand may not end its last line, which this one would then join.
            await fs.promises.appendFile(file, (data && !data.endsWith('\n') ? '\n' : '') + player + '\n');
        });
    }
}
