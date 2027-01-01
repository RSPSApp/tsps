import { AccountHashChanged, UsernameChanged, WorldChanged } from "@runelite/api/events";
import { sha256Hex } from "../../common/utils/sha256";
import type { OsrsClient } from "../../game/OsrsClient";
import { ConfigManager } from "../client/config/ConfigManager";
import type { EventBus } from "../client/eventbus/EventBus";

/** A name however it is written. */
const plainName = (name: string): string => name.replace(/[_\s]+/g, " ").trim().toLowerCase();

/** The server tells no account number, so it is made from the server and the account's name there, as typed or as the server writes it. */
function accountHash(server: string, name: string): number {
    const account = `${server}\n${plainName(name)}`;
    // 52 bits: a number holds them exactly.
    return parseInt(sha256Hex(new TextEncoder().encode(account)).slice(0, 13), 16);
}

/** Which account is logged in, and on which world. */
export class AccountEventSource {
    private hash = -1;
    private username = "";
    private world?: string;
    private named = "";

    constructor(
        private readonly client: OsrsClient,
        private readonly bus: Pick<EventBus, "post">,
        private readonly config: ConfigManager,
    ) {}

    getAccountHash(): number {
        return this.hash;
    }

    /** The name of the last account that entered the world, as it was first written, and "" before that. */
    getUsername(): string {
        return this.username;
    }

    /** Another login was accepted, and who it is isn't known yet. */
    leave(): void {
        this.change(-1);
    }

    /** This account enters the world: told once before the server sends anything of it, and again when the server names it. */
    login(name: string): void {
        this.tick();
        this.change(accountHash(this.client.loginState.serverKey, name));
        // The server can write it in another way than the player typed it.
        if (plainName(name) === plainName(this.username)) return;
        this.username = name;
        this.bus.post(new UsernameChanged());
    }

    private change(hash: number): void {
        if (hash === this.hash) return;
        this.hash = hash;
        this.bus.post(new AccountHashChanged());
    }

    tick(): void {
        const { loginState, isMembersWorld } = this.client;
        const world = `${loginState.serverKey}|${loginState.serverWorldFlags}|${isMembersWorld}`;
        if (world === this.world) return;
        const first = this.world === undefined;
        this.world = world;
        if (!first) this.bus.post(new WorldChanged());
    }

    /** Saves the character's name with its settings. For a new one that makes the profile. */
    gameTick(): void {
        const name = this.config.client?.getLocalPlayer()?.getName();
        if (!name) return;
        const named = () => `${this.hash}|${this.config.getRSProfileKey()}|${name}`;
        if (this.named === named()) return;
        try {
            this.config.setRSProfileConfiguration(ConfigManager.RSPROFILE_GROUP, ConfigManager.RSPROFILE_DISPLAY_NAME, name);
        } catch {
            // The browser's storage is full.
        }
        this.named = named();
    }
}
