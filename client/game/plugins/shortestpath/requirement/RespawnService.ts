import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Text } from "@runelite/client/util/Text";
import { CONFIG_GROUP, RESPAWN_POINT, ShortestPathConfig, type RespawnPoint } from "../ShortestPathConfig";

const KEY = "respawnPoint";
const LEGACY_KEY = "respawnPrifddinas";
// A varbit can arrive a tick or two after a login or hop, so a varbit point reads as left only
// once its varbit has stayed 0 this long.
const SETTLE_TICKS = 3;
const POINTS = new Set<string>(Object.values(RESPAWN_POINT));

/** Where an account's point is kept: RuneLite's RS profile config, keyed by account here. */
export const accountKey = (account: string) => `rsprofile.${account}.${KEY}`;

/**
 * RespawnService (upstream v1.23.1): keeps the Respawn Point setting in step with the game.
 * Falador, Camelot, Edgeville, Kourend Castle and Civitas illa Fortis are read from their varbits;
 * Prifddinas and Ferox Enclave (and switches from them back to Lumbridge) from the NPC's
 * confirmation line, as listed in respawn-signals.tsv. The point is kept per account as well.
 */
export class RespawnService {
    private readonly varbits = new Map<number, RespawnPoint>();
    // confirmation line -> [respawn point, the end of the line that must precede it]
    private readonly lines = new Map<string, [RespawnPoint, string]>();
    private unsetTicks = 0;
    private lastLine = "";
    /**
     * This tab's point. The setting is shared by every tab, so a tab on another account would
     * otherwise read (and save) that account's point as this one's.
     */
    private point: RespawnPoint | undefined;

    constructor(
        signals: string,
        private readonly configManager: ConfigManager,
        /** The logged-in account (RuneLite's RS profile key); null when there is none. */
        private readonly account: () => string | null,
    ) {
        for (const line of signals.split(/\r?\n/)) {
            if (!line || line.startsWith("#")) continue;
            const [point, after, signal] = line.split("\t");
            if (!POINTS.has(point) || signal === undefined) continue;
            if (signal.includes("|")) this.lines.set(signal, [point as RespawnPoint, after]);
            else this.varbits.set(Number(signal), point as RespawnPoint);
        }
    }

    /**
     * Carries the old Prifddinas toggle over, then restores the logged-in account's point, or
     * keeps the current one for an account seen first.
     */
    loadFromProfile(): void {
        this.point = this.setting();
        if (this.configManager.getConfiguration(CONFIG_GROUP, LEGACY_KEY) === "true") this.set("PRIFDDINAS");
        this.configManager.unsetConfiguration(CONFIG_GROUP, LEGACY_KEY);
        const account = this.account();
        const saved = account ? this.configManager.getConfiguration(CONFIG_GROUP, accountKey(account)) : undefined;
        if (saved !== undefined && POINTS.has(saved)) this.set(saved as RespawnPoint);
        else this.save();
    }

    onGameTick(varbit: (id: number) => number): void {
        let live: RespawnPoint | null = null;
        for (const [id, point] of this.varbits) {
            if (varbit(id) === 1) live = point;
        }
        if (live === null && [...this.varbits.values()].includes(this.current())) {
            live = ++this.unsetTicks < SETTLE_TICKS ? null : "LUMBRIDGE";
        } else {
            this.unsetTicks = 0;
        }
        if (live !== null) this.set(live);
    }

    /** A dialogue chat message: an NPC's respawn confirmation sets the point. */
    onDialogue(message: string): void {
        const line = Text.removeTags(message);
        const signal = this.lines.get(line);
        if (signal && this.lastLine.endsWith(signal[1])) this.set(signal[0]);
        this.lastLine = line;
    }

    /** This tab changed the setting (the panel): its value becomes this account's point. */
    adopt(): void {
        const point = this.setting();
        if (point === this.point) return;
        this.point = point;
        this.save();
    }

    /** A detected or chosen point becomes the account's. */
    save(): void {
        const account = this.account();
        if (account) this.configManager.setConfiguration(CONFIG_GROUP, accountKey(account), this.current());
    }

    current(): RespawnPoint {
        return this.point ?? this.setting();
    }

    private setting(): RespawnPoint {
        return this.configManager.getConfig(ShortestPathConfig).respawnPoint() as RespawnPoint;
    }

    private set(point: RespawnPoint): void {
        if (point === this.current()) return;
        this.point = point;
        this.configManager.setConfigValue(ShortestPathConfig, KEY, point);
        this.save();
    }
}
