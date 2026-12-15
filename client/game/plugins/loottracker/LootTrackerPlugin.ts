import { GameState } from "@runelite/api/GameState";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import type { ChatMessage, GameStateChanged } from "@runelite/api/events";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { ClientToolbar } from "@runelite/client/ui/ClientToolbar";
import { getItemPricesRevision, guidePrice } from "../../../network/serverConnection/domain/itemPrices";
import type { NavigationButton } from "@runelite/client/ui/NavigationButton";
import type { Cs2Vm } from "../../../rs/cs2/Cs2Vm";
import type { OsrsClient } from "../../OsrsClient";
import { createLootTrackerNavigationButton } from "./LootTrackerPanel";

export const LootTrackerConfig = ConfigGroup("loottracker", {
    sources: ConfigItem({ name: "Tracked sources", description: "Locally saved loot, grouped by source.", textArea: true, hidden: true, default: "[]" }),
    kills: ConfigItem({ name: "Tracked kills", description: "Locally saved recent kills.", textArea: true, hidden: true, default: "[]" }),
});

/** The server's loot tracker scripts (cache scripts loottracker_*), as live sends them. */
export const NPC_LOOT_SCRIPT = 7192; // [npc, key, item, amount]
export const LOC_SOURCE_SCRIPT = 7193; // [loc, key, category, -1]
export const LOC_LOOT_SCRIPT = 7194; // [loc, key, item, amount]
export const SOURCE_ADD_SCRIPT = 7197; // [source, key, category, -1]
export const SOURCE_LOOT_SCRIPT = 7198; // [source, key, item, amount]
/** NPC name overrides script 7192 checks first. */
const NPC_NAME_ENUM = 3755;
/** Activity source names (22: "Draynor Rooftop Course", ...). */
const SOURCE_NAME_ENUM = 4976;
const COINS = 995;
const MAX_SOURCES = 250;
const MAX_ITEMS = 250;
const MAX_KILLS = 200;
const MAX_SEEN_KEYS = 1000;
/** Kills kept when the full save does not fit in storage. */
const TRIMMED_KILLS = 50;
/** RuneLite's PICKPOCKET_REGEX: the line a successful pickpocket sends on the tick of its loot. */
const PICKPOCKET_REGEX = /^You pick (the )?(.+)'s? pocket/;

export type LootTrackerItem = { itemId: number; name: string; quantity: number; unitPrice: number; haPrice: number };
/** RuneLite's LootRecordType, as far as it splits boxes here: a pickpocket is its own record, not a kill. */
export type LootRecordType = "default" | "pickpocket";
export type LootTrackerSource = { name: string; type: LootRecordType; count: number; lastAt: number; items: LootTrackerItem[] };
export type LootTrackerKill = { id: string; key: number; sourceName: string; type: LootRecordType; timestamp: number; items: LootTrackerItem[] };
export type LootTrackerState = {
    sources: readonly LootTrackerSource[];
    kills: readonly LootTrackerKill[];
    totalCount: number;
    totalValue: number;
    version: number;
};

type Listener = () => void;

const recordType = (value: unknown): LootRecordType => value === "pickpocket" ? "pickpocket" : "default";

/**
 * Whether a pickpocket line's target can be this NPC. Lines name NPCs loosely: "the man" or "the woman" for
 * citizens, Hengel and some H.A.M. members, "Martin" for Martin the Master Gardener, "Menaphite" for a
 * Menaphite Thug, so a target that is the whole name or one of its words matches.
 */
const pickpocketNames = (target: string, npcName: string) => {
    const name = npcName.toLowerCase();
    return target === name || target === "man" || target === "woman" || name.split(" ").includes(target);
};

const stripTags = (name: unknown) => String(name ?? "").replace(/<[^>]*>/g, "").trim();
const toInt = (value: unknown, min = 0) => {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= min ? n : undefined;
};

function parseItems(value: unknown): LootTrackerItem[] {
    if (!Array.isArray(value)) return [];
    return value.slice(0, MAX_ITEMS).flatMap((row: any) => {
        const itemId = toInt(row?.itemId);
        const quantity = toInt(row?.quantity, 1);
        if (itemId === undefined || quantity === undefined) return [];
        return [{
            itemId,
            name: String(row?.name || `Item ${itemId}`).slice(0, 100),
            quantity,
            unitPrice: toInt(row?.unitPrice) ?? 0,
            haPrice: toInt(row?.haPrice) ?? 0,
        }];
    });
}

function parseJson(raw: unknown): unknown {
    try {
        return JSON.parse(String(raw ?? "") || "[]");
    } catch {
        return [];
    }
}

function parseSources(raw: unknown): LootTrackerSource[] {
    const value = parseJson(raw);
    if (!Array.isArray(value)) return [];
    return value.slice(0, MAX_SOURCES).flatMap((row: any) => {
        const name = stripTags(row?.name).slice(0, 100);
        const count = toInt(row?.count) ?? 0;
        const items = parseItems(row?.items);
        // The old flat format was a list of items with no name: nothing to group, so it is dropped.
        if (!name || (count <= 0 && items.length === 0)) return [];
        return [{ name, type: recordType(row?.type), count, lastAt: toInt(row?.lastAt) ?? 0, items }];
    });
}

function parseKills(raw: unknown): LootTrackerKill[] {
    const value = parseJson(raw);
    if (!Array.isArray(value)) return [];
    return value.slice(0, MAX_KILLS).flatMap((row: any) => {
        const sourceName = stripTags(row?.sourceName).slice(0, 100);
        const key = Math.floor(Number(row?.key));
        if (!sourceName || typeof row?.id !== "string" || !Number.isFinite(key)) return [];
        return [{ id: row.id.slice(0, 64), key, sourceName, type: recordType(row?.type), timestamp: toInt(row?.timestamp) ?? 0, items: parseItems(row?.items) }];
    });
}

/** Adds `amount` of an item to a list, returning a new list. */
function addItem(items: readonly LootTrackerItem[], item: LootTrackerItem): LootTrackerItem[] {
    const index = items.findIndex((it) => it.itemId === item.itemId);
    if (index < 0) return [...items, item].slice(-MAX_ITEMS);
    const next = [...items];
    next[index] = { ...item, quantity: items[index].quantity + item.quantity };
    return next;
}

/** A source is its name and record type: a pickpocket and a kill of one NPC are two boxes, as in RuneLite. */
const isSource = (source: LootTrackerSource, name: string, type: LootRecordType) => source.name === name && source.type === type;
const isKillOf = (kill: LootTrackerKill, name: string, type: LootRecordType) => kill.sourceName === name && kill.type === type;
const seenKeyOf = (name: string, type: LootRecordType, key: number) => `${type}|${name}|${key}`;

const sumValue = (items: readonly LootTrackerItem[]) => items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);

/**
 * RuneLite's loot tracker, fed by the server's loot tracker clientscripts (7192/7193/7194 for NPCs
 * and locs, 7197/7198 for activity sources) as RuneLite reads them: every call with one key is one
 * kill or event, whichever tick its items arrive on.
 */
export class LootTrackerPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Loot Tracker",
        description: "Track loot from kills, stalls and activities, and its estimated value",
        tags: ["loot", "drops", "items", "value"],
        enabledByDefault: true,
        configKey: "loottrackerplugin",
    };

    static config = LootTrackerConfig;

    private readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly configManager = inject(ConfigManager);
    private readonly clientToolbar = inject(ClientToolbar);
    private readonly listeners = new Set<Listener>();
    /** `${source}|${key}` already counted, oldest first. */
    private readonly seenKeys = new Set<string>();
    private sources: LootTrackerSource[];
    private kills: LootTrackerKill[];
    private version = 0;
    private killSerial = 0;
    private state!: LootTrackerState;
    private navButton?: NavigationButton;
    private priceRevision = getItemPricesRevision();
    private storageWarned = false;
    private tickCount = 0;
    /** The tick a "You pick ... pocket" line arrived on (RuneLite's ignorePickpocketLoot): the next new 7192 key on it is the pickpocket's. */
    private pickpocketTick = -1;
    /** The key the pickpocket's 7192 loot came under; any other key that tick (a cannon or thrall kill) is a kill. */
    private pickpocketKey: number | undefined;
    /** Who the line says was picked ("guard", "martin", "man"), lower case without "the". */
    private pickpocketTarget = "";

    constructor() {
        super();
        const config = this.configManager.getConfig(LootTrackerConfig);
        this.sources = parseSources(config.sources());
        this.kills = parseKills(config.kills());
        this.snapshot();
    }

    protected async startUp(): Promise<void> {
        this.navButton = createLootTrackerNavigationButton(this);
        this.clientToolbar.addNavigation(this.navButton);
        this.commit();
    }

    protected async shutDown(): Promise<void> {
        if (this.navButton) this.clientToolbar.removeNavigation(this.navButton);
        this.navButton = undefined;
        this.seenKeys.clear();
    }

    subscribe(listener: Listener): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    getState(): LootTrackerState {
        return this.state;
    }

    getClient(): OsrsClient {
        return this.client;
    }

    /** The cache is loaded: item sprites drawn before it can be drawn now. */
    clientReady(): void {
        this.commit();
    }

    /** Loot keys restart with each login (and each server start), so ones seen before mean nothing. */
    onGameStateChanged(event: GameStateChanged): void {
        const state = event.getGameState();
        if (state === GameState.LOGIN_SCREEN || state === GameState.LOGGING_IN) this.seenKeys.clear();
    }

    /** RuneLite's onChatMessage: a pickpocket's line comes on the same tick as its 7192 loot. */
    onChatMessage(event: ChatMessage): void {
        const type = event.getType();
        if (type !== ChatMessageType.SPAM && type !== ChatMessageType.GAMEMESSAGE) return;
        const match = PICKPOCKET_REGEX.exec(stripTags(event.getMessage()));
        if (!match) return;
        this.pickpocketTick = this.tickCount;
        this.pickpocketKey = undefined;
        this.pickpocketTarget = match[2].toLowerCase();
    }

    /** RuneLite's ScriptPreFired for the five loot tracker scripts; their arguments are all ints. */
    onScriptPreFired(scriptId: number, vm?: Cs2Vm, intArgs?: readonly number[]): void {
        if (!this.isStarted()) return;
        if (scriptId !== NPC_LOOT_SCRIPT && scriptId !== LOC_SOURCE_SCRIPT && scriptId !== LOC_LOOT_SCRIPT
            && scriptId !== SOURCE_ADD_SCRIPT && scriptId !== SOURCE_LOOT_SCRIPT) return;
        // Invoked from another script: the four arguments are still on top of the int stack.
        const args = intArgs ?? (vm && vm.intStackSize >= 4 ? Array.from(vm.intStack.slice(vm.intStackSize - 4, vm.intStackSize)) : undefined);
        if (!args || args.length < 4) return;
        const [id, key, third, amount] = args.map((v) => Number(v) | 0);
        try {
            switch (scriptId) {
                case NPC_LOOT_SCRIPT: {
                    const name = this.npcName(id);
                    this.recordLoot(name, key, third, amount, this.npcLootType(key, name));
                    break;
                }
                case LOC_SOURCE_SCRIPT:
                    this.recordSource(this.locName(id), key);
                    break;
                case LOC_LOOT_SCRIPT:
                    this.recordLoot(this.locName(id), key, third, amount);
                    break;
                case SOURCE_ADD_SCRIPT:
                    this.recordSource(this.enumString(SOURCE_NAME_ENUM, id), key);
                    break;
                case SOURCE_LOOT_SCRIPT:
                    this.recordLoot(this.enumString(SOURCE_NAME_ENUM, id), key, third, amount);
                    break;
            }
        } catch (error) {
            console.warn("[loot-tracker] failed to record loot", error);
        }
    }

    /**
     * A pickpocket's 7192s follow its line at once, all under one key (the server sends them back to back), so
     * the first key after the line is the pickpocket's and every other key that tick is a kill.
     */
    private npcLootType(key: number, name: string): LootRecordType {
        if (this.pickpocketTick !== this.tickCount) return "default";
        // A pickpocket that gives nothing sends its line but no 7192, so the next key must be for the NPC the
        // line names, or a same-tick kill of another NPC would be taken as it.
        if (this.pickpocketKey === undefined && pickpocketNames(this.pickpocketTarget, name)) this.pickpocketKey = key;
        return key === this.pickpocketKey ? "pickpocket" : "default";
    }

    /** Forgets one source: its grouped loot and every kill of it. */
    resetSource(sourceName: string, type: LootRecordType = "default"): void {
        this.sources = this.sources.filter((source) => !isSource(source, sourceName, type));
        this.kills = this.kills.filter((kill) => !isKillOf(kill, sourceName, type));
        const prefix = `${type}|${sourceName}|`;
        for (const seenKey of [...this.seenKeys]) if (seenKey.startsWith(prefix)) this.seenKeys.delete(seenKey);
        this.saveAndCommit();
    }

    /** Forgets one kill, taking it off its source's count and loot as well. */
    resetKill(killId: string): void {
        const kill = this.kills.find((k) => k.id === killId);
        if (!kill) return;
        this.kills = this.kills.filter((k) => k !== kill);
        this.seenKeys.delete(seenKeyOf(kill.sourceName, kill.type, kill.key));
        this.sources = this.sources.flatMap((source) => {
            if (!isSource(source, kill.sourceName, kill.type)) return [source];
            const items = source.items.flatMap((item) => {
                const taken = kill.items.find((k) => k.itemId === item.itemId)?.quantity ?? 0;
                const quantity = item.quantity - taken;
                return quantity > 0 ? [{ ...item, quantity }] : [];
            });
            const count = source.count - 1;
            return count <= 0 ? [] : [{ ...source, count, items }];
        });
        this.saveAndCommit();
    }

    clear(): void {
        this.sources = [];
        this.kills = [];
        this.seenKeys.clear();
        this.saveAndCommit();
    }

    /** Re-prices saved loot once a new guide price table has loaded. */
    onGameTick(): void {
        this.tickCount++;
        const revision = getItemPricesRevision();
        if (revision === this.priceRevision) return;
        // Still loading: keep the saved prices rather than drop them to store values meanwhile.
        if (guidePrice(COINS) === undefined) return;
        this.priceRevision = revision;
        const prices = new Map<number, number>();
        const reprice = <T extends { items: LootTrackerItem[] }>(owner: T): T => {
            let items: LootTrackerItem[] | undefined;
            for (let index = 0; index < owner.items.length; index++) {
                const item = owner.items[index];
                let unitPrice = prices.get(item.itemId);
                if (unitPrice === undefined) prices.set(item.itemId, (unitPrice = this.priceFor(item.itemId)));
                if (unitPrice === item.unitPrice) continue;
                items ??= [...owner.items];
                items[index] = { ...item, unitPrice };
            }
            return items ? { ...owner, items } : owner;
        };
        const sources = this.sources.map(reprice);
        const kills = this.kills.map(reprice);
        if (sources.every((source, i) => source === this.sources[i]) && kills.every((kill, i) => kill === this.kills[i])) return;
        this.sources = sources;
        this.kills = kills;
        this.saveAndCommit();
    }

    /** A new key starts one kill or event of its source; later calls with it add to that one. */
    private recordSource(sourceName: string, key: number): void {
        if (!sourceName) return;
        this.touch(sourceName, "default", key);
        this.saveAndCommit();
    }

    private recordLoot(sourceName: string, key: number, rawItemId: number, amount: number, type: LootRecordType = "default"): void {
        if (!sourceName || rawItemId < 0 || amount <= 0) return;
        const kill = this.touch(sourceName, type, key);
        const item = this.describe(rawItemId, amount);
        this.sources = this.sources.map((source) => isSource(source, sourceName, type) ? { ...source, items: addItem(source.items, item) } : source);
        this.kills = this.kills.map((k) => k === kill ? { ...k, items: addItem(k.items, item) } : k);
        this.saveAndCommit();
    }

    /** The kill this key belongs to, counting it on its source the first time the key is seen. */
    private touch(sourceName: string, type: LootRecordType, key: number): LootTrackerKill | undefined {
        const now = Date.now();
        const seenKey = seenKeyOf(sourceName, type, key);
        if (this.seenKeys.has(seenKey)) {
            const source = this.sources.find((s) => isSource(s, sourceName, type));
            const kill = this.kills.find((k) => isKillOf(k, sourceName, type) && k.key === key);
            // With neither left (both reset or aged out), the key starts a kill again: loot is never dropped.
            if (source || kill) {
                if (source) this.sources = [{ ...source, lastAt: now }, ...this.sources.filter((s) => s !== source)];
                // Undefined once the kill has aged out of the recent list: its loot still goes to the source.
                return kill;
            }
            this.seenKeys.delete(seenKey);
        }
        this.seenKeys.add(seenKey);
        if (this.seenKeys.size > MAX_SEEN_KEYS) this.seenKeys.delete(this.seenKeys.values().next().value as string);
        const source = this.sources.find((s) => isSource(s, sourceName, type));
        const updated = source
            ? { ...source, count: source.count + 1, lastAt: now }
            : { name: sourceName, type, count: 1, lastAt: now, items: [] };
        this.sources = [updated, ...this.sources.filter((s) => s !== source)].slice(0, MAX_SOURCES);
        const kill: LootTrackerKill = { id: `${now.toString(36)}-${(this.killSerial++).toString(36)}-${key}`, key, sourceName, type, timestamp: now, items: [] };
        this.kills = [kill, ...this.kills].slice(0, MAX_KILLS);
        return kill;
    }

    /** The un-noted item with its name, guide price and high alchemy price (script 4851, RuneLite). */
    private describe(rawItemId: number, quantity: number): LootTrackerItem {
        let itemId = rawItemId | 0;
        let definition: any;
        try {
            definition = this.client.objTypeLoader?.load?.(itemId);
            if (definition && definition.noteTemplate >= 0 && definition.note >= 0) {
                itemId = definition.note | 0;
                definition = this.client.objTypeLoader?.load?.(itemId);
            }
        } catch {}
        const cachePrice = Math.max(0, Number(definition?.price ?? 0) | 0);
        return {
            itemId,
            name: stripTags(definition?.name) || `Item ${itemId}`,
            quantity: Math.max(1, quantity | 0),
            unitPrice: this.priceFor(itemId, cachePrice),
            haPrice: itemId === COINS ? 0 : Math.floor(cachePrice * 0.6),
        };
    }

    private priceFor(itemId: number, cachePrice?: number): number {
        if ((itemId | 0) === COINS) return 1;
        const quoted = guidePrice(itemId);
        if (quoted && quoted > 0) return Math.floor(quoted);
        if (cachePrice !== undefined) return cachePrice;
        try {
            return Math.max(0, Number(this.client.objTypeLoader?.load?.(itemId)?.price ?? 0) | 0);
        } catch {
            return 0;
        }
    }

    /** Script 7192's name: enum 3755's override for the NPC, else its own name. */
    private npcName(npcId: number): string {
        const override = this.enumString(NPC_NAME_ENUM, npcId);
        if (override) return override;
        try {
            return stripTags(this.client.npcTypeLoader?.load?.(npcId)?.name);
        } catch {
            return "";
        }
    }

    private locName(locId: number): string {
        try {
            return stripTags(this.client.locTypeLoader?.load?.(locId)?.name);
        } catch {
            return "";
        }
    }

    private enumString(enumId: number, key: number): string {
        try {
            const loader = this.client.loaderFactory?.getEnumTypeLoader?.() ?? (this.client as any).cs2Vm?.context?.enumTypeLoader;
            const type = loader?.load?.(enumId);
            const index = type?.keys?.indexOf?.(key) ?? -1;
            const value = index >= 0 ? type?.stringValues?.[index] : undefined;
            const name = stripTags(value);
            return name === "null" ? "" : name;
        } catch {
            return "";
        }
    }

    /** Saves to local storage when it can (a full store keeps the newest kills only); the panel updates either way. */
    private saveAndCommit(): void {
        try {
            this.save(this.kills);
        } catch {
            try {
                this.save(this.kills.slice(0, TRIMMED_KILLS));
            } catch (error) {
                if (!this.storageWarned) console.warn("[loot-tracker] could not save loot; it is kept for this session only", error);
                this.storageWarned = true;
            }
        } finally {
            this.commit();
        }
    }

    private save(kills: readonly LootTrackerKill[]): void {
        this.configManager.setConfigValue(LootTrackerConfig, "sources", JSON.stringify(this.sources));
        this.configManager.setConfigValue(LootTrackerConfig, "kills", JSON.stringify(kills));
    }

    private snapshot(): void {
        this.state = {
            sources: this.sources,
            kills: this.kills,
            totalCount: this.sources.reduce((sum, source) => sum + source.count, 0),
            totalValue: this.sources.reduce((sum, source) => sum + sumValue(source.items), 0),
            version: this.version,
        };
    }

    private commit(): void {
        this.version++;
        this.snapshot();
        for (const listener of [...this.listeners]) {
            try { listener(); } catch (error) { console.warn("[loot-tracker] listener failed", error); }
        }
    }
}
