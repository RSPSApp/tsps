import { QUESTS } from "../quests";
import type { BankDestination } from "../resources";
import type { TeleportationItem } from "../ShortestPathConfig";
import {
    checkVarValue,
    MAX_LEVEL,
    QUEST_POINTS_INDEX,
    SKILL_NAMES,
    TOTAL_LEVEL_INDEX,
    COMBAT_LEVEL_INDEX,
    type Transport,
} from "../transport/Transport";
import { CURRENCIES, type Branch, type ItemRequirement, TransportItems, type Unlock } from "../transport/TransportItems";
import { isItemTeleport, TransportType, type TransportTypeDef as TransportTypeT } from "../transport/TransportType";
import { unpackWorldX, unpackWorldY } from "../WorldPointUtil";

export type QuestState = "NOT_STARTED" | "IN_PROGRESS" | "FINISHED";

/**
 * Everything the gates read about the player, captured once per refresh (upstream's
 * RequirementContext). Levels are boosted, then total, combat and quest points.
 */
export type PlayerSnapshot = {
    readonly levels: readonly number[];
    readonly questState: (questId: number) => QuestState;
    readonly varbit: (id: number) => number;
    readonly varp: (id: number) => number;
    /** Inventory and worn items. */
    readonly carried: ReadonlyMap<number, number>;
    /** The bank as last seen, or null before it has been opened. */
    readonly bank: ReadonlyMap<number, number> | null;
    readonly currentTimeMinutes: number;
};

/** The routing settings the gates read (resolved config, with plugin-message overrides). */
export type RoutingSettings = {
    readonly enabled: (key: string) => boolean;
    readonly cost: (key: string) => number;
    readonly teleportationItem: TeleportationItem;
    readonly currencyThreshold: number;
    /** The respawn point's name, as the respawn rows end with it ("Ferox Enclave"). */
    readonly respawnPoint: string;
    readonly declaredUnlocks: ReadonlySet<Unlock>;
};

// Varbits PathfinderConfig and TransportEligibility read (gameval VarbitID).
const FAIRY2_QUEENCURE_QUEST = 2326;
const LUMBRIDGE_DIARY_ELITE_COMPLETE = 4498;
const KARAMJA_DIARY_ELITE_COMPLETE = 4566;
const questId = (name: string) => QUESTS.find(([, questName]) => questName === name)![0];
// The quests that gate whole transport networks.
const THE_GRAND_TREE = questId("The Grand Tree");
const BONE_VOYAGE = questId("Bone Voyage");
const TREE_GNOME_VILLAGE = questId("Tree Gnome Village");
/** ItemVariations.DRAMEN_STAFF: a fairy ring needs one until the Lumbridge elite diary. */
const DRAMEN_STAFF_IDS = [772, 9091, 9092, 9093, 9084];
const DRAMEN_STAFF = new TransportItems([{ branches: [{ itemIds: null, staffIds: DRAMEN_STAFF_IDS, offhandIds: null, quantity: 1, unlock: null }] }]);
const SKILL_COUNT = SKILL_NAMES.length;

/**
 * spirit-tree-patches.tsv: the farming patches a spirit tree can be planted in (x1, y1, x2, y2).
 * Upstream's SpiritTreeService reads which are grown; without it they count as not planted, as
 * upstream treats them before the service has answered.
 */
const SPIRIT_TREE_PATCHES: readonly [number, number, number, number][] = [
    [3058, 3256, 3062, 3260], // Port Sarim
    [2611, 3855, 2615, 3860], // Etceteria
    [2800, 3201, 2804, 3205], // Brimhaven
    [1691, 3540, 1695, 3544], // Hosidius
    [1251, 3748, 1255, 3752], // Farming Guild
];
const inSpiritTreePatch = (packed: number) => {
    const x = unpackWorldX(packed), y = unpackWorldY(packed);
    return SPIRIT_TREE_PATCHES.some(([x1, y1, x2, y2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2);
};

const isItemTeleportType = (type: TransportTypeT) => isItemTeleport(type) || type === TransportType.QUETZAL_WHISTLE;

/**
 * Upstream TeleportationItemPolicy: mode × consumable verdict and bank-pool inclusion,
 * single-sourced so the gate chain and item-pool check never diverge.
 */
export type TeleportationItemVerdict = "BYPASS" | "EVALUATE_ITEMS" | "EVALUATE_CARRIED_ITEMS" | "REJECT";

export function teleportationItemVerdict(mode: TeleportationItem, consumable: boolean): TeleportationItemVerdict {
    switch (mode) {
        case "NONE":
            return "REJECT";
        case "ALL":
        case "UNLOCKED":
            return "BYPASS";
        case "ALL_NON_CONSUMABLE":
        case "UNLOCKED_NON_CONSUMABLE":
            return consumable ? "REJECT" : "BYPASS";
        case "INVENTORY":
        case "INVENTORY_AND_BANK":
            return "EVALUATE_ITEMS";
        case "INVENTORY_ALL_AND_BANK_NON_CONSUMABLE":
            return consumable ? "EVALUATE_CARRIED_ITEMS" : "EVALUATE_ITEMS";
        case "INVENTORY_NON_CONSUMABLE":
        case "INVENTORY_AND_BANK_NON_CONSUMABLE":
            return consumable ? "REJECT" : "EVALUATE_ITEMS";
        default:
            return "EVALUATE_ITEMS";
    }
}

export function teleportationItemIncludesBank(mode: TeleportationItem): boolean {
    return mode === "INVENTORY_AND_BANK"
        || mode === "INVENTORY_AND_BANK_NON_CONSUMABLE"
        || mode === "INVENTORY_ALL_AND_BANK_NON_CONSUMABLE";
}

export type BankVisitUsability = "CARRIED" | "BANKED_ONLY" | "NONE";

export type BankPickupPlan = {
    readonly items: Map<number, number> | null;
    readonly bankItemIds: Set<number>;
};

const EMPTY_ITEMS: ReadonlyMap<number, number> = new Map();

/**
 * Shortest Path's requirement gate chain (Requirements.check) and item eligibility
 * (TransportEligibility.usable), including carried-only vs bank-visit eligibility and
 * per-transport bank pickup plans. Returns the reason a transport is rejected, or null
 * when it can be used.
 */
export class Requirements {
    private readonly typeEnabled = new Map<TransportTypeT, boolean>();
    private readonly unlocks: ReadonlySet<Unlock>;
    private readonly carriedItems: ReadonlyMap<number, number>;
    private readonly bankItems: ReadonlyMap<number, number>;
    private readonly ownedItems: ReadonlyMap<number, number>;
    private readonly bankEnabled: boolean;
    private readonly fairyRingStaffRequired: boolean;
    private readonly itemsEnabled: boolean;
    private readonly tabletsEnabled: boolean;
    private readonly effectiveTeleportMode: TeleportationItem;

    constructor(private readonly player: PlayerSnapshot, private readonly settings: RoutingSettings) {
        const unlocks = new Set(settings.declaredUnlocks);
        if (player.varbit(KARAMJA_DIARY_ELITE_COMPLETE) === 1) unlocks.add("KARAMJA_ELITE");
        this.unlocks = unlocks;

        // PathfinderConfig.refreshTransportTypes: teleport items and teleport tablets each have a
        // switch and both follow the one item mode, which reads as NONE once both switches are off.
        this.itemsEnabled = settings.enabled("teleportationItemsEnabled");
        this.tabletsEnabled = settings.enabled("useTeleportationTablets");
        this.effectiveTeleportMode = this.itemsEnabled || this.tabletsEnabled ? settings.teleportationItem : "NONE";

        this.carriedItems = player.carried;
        this.bankItems = player.bank ?? EMPTY_ITEMS;
        const bankToo = teleportationItemIncludesBank(this.effectiveTeleportMode);
        this.bankEnabled = bankToo && player.bank !== null;
        const owned = new Map(player.carried);
        if (bankToo && player.bank) for (const [id, quantity] of player.bank) owned.set(id, (owned.get(id) ?? 0) + quantity);
        this.ownedItems = owned;
        this.fairyRingStaffRequired = player.varbit(LUMBRIDGE_DIARY_ELITE_COMPLETE) !== 1;

        // PathfinderConfig.refreshTransports: a whole network is off until its unlocking quest.
        const finished = (quest: number) => player.questState(quest) === "FINISHED";
        this.disableUnless(TransportType.FAIRY_RING, player.varbit(FAIRY2_QUEENCURE_QUEST) > 39);
        this.disableUnless(TransportType.GNOME_GLIDER, finished(THE_GRAND_TREE));
        this.disableUnless(TransportType.MAGIC_MUSHTREE, finished(BONE_VOYAGE));
        this.disableUnless(TransportType.SPIRIT_TREE, finished(TREE_GNOME_VILLAGE));
    }

    private disableUnless(type: TransportTypeT, condition: boolean): void {
        if (!condition) this.typeEnabled.set(type, false);
    }

    private isTypeEnabled(type: TransportTypeT): boolean {
        const forced = this.typeEnabled.get(type);
        if (forced !== undefined) return forced;
        if (isItemTeleport(type)) {
            return this.effectiveTeleportMode !== "NONE"
                && (type === TransportType.TELEPORTATION_TABLET ? this.tabletsEnabled : this.itemsEnabled);
        }
        return type.enabledKey === null || this.settings.enabled(type.enabledKey);
    }

    /** PathfinderConfig.getAdditionalTransportCost. */
    additionalCost(transport: Transport): number {
        const typeCost = transport.type.costKey ? this.settings.cost(transport.type.costKey) : 0;
        if (transport.isConsumable && isItemTeleport(transport.type)) return this.settings.cost("costConsumableTeleportationItems");
        if (transport.isConsumable && transport.type === TransportType.QUETZAL_WHISTLE) return typeCost + this.settings.cost("costConsumableTeleportationItems");
        return typeCost;
    }

    /** PathfinderConfig.getDifferentialCost. */
    differentialCost(transport: Transport): number {
        return transport.type.differentialCostKey ? this.settings.cost(transport.type.differentialCostKey) : 0;
    }

    private checkNonItem(transport: Transport): string | null {
        if (!this.isTypeEnabled(transport.type)) return "TYPE_DISABLED";
        const mode = this.teleportationItemMode(transport);
        if (mode) return mode;
        if (!this.respawnGate(transport)) return "RESPAWN_DECLARED";
        if (!this.unlockGates(transport)) return "UNLOCK_GATE";
        if (!this.skillLevels(transport.skillLevels)) return "SKILL_LEVEL";
        if (transport.quests.some((quest) => this.player.questState(quest) !== "FINISHED")) return "QUEST";
        for (const requirement of transport.varRequirements) {
            const value = requirement.varType === "VARBIT" ? this.player.varbit(requirement.id) : this.player.varp(requirement.id);
            if (!checkVarValue(requirement, value, this.player.currentTimeMinutes)) return requirement.varType === "VARBIT" ? "VARBIT" : "VARPLAYER";
        }
        if ((transport.type === TransportType.SPIRIT_TREE || isItemTeleport(transport.type))
            && (inSpiritTreePatch(transport.origin) || inSpiritTreePatch(transport.destination))) {
            return "PLANTED_SPIRIT_TREE";
        }
        return null;
    }

    check(transport: Transport): string | null {
        const nonItem = this.checkNonItem(transport);
        if (nonItem !== null) return nonItem;
        if (!this.itemsUsable(transport, this.ownedItems)) return "ITEM_REQUIREMENT";
        return null;
    }

    usable(transport: Transport): boolean {
        return this.check(transport) === null;
    }

    /** Whether the transport is usable with carried items only (ignoring the bank). */
    usableCarried(transport: Transport): boolean {
        return this.checkNonItem(transport) === null && this.itemsUsable(transport, this.carriedItems);
    }

    /** Whether the transport is usable after visiting a bank under the active teleportation-item policy. */
    usableBanked(transport: Transport): boolean {
        return this.checkNonItem(transport) === null && this.itemsUsable(transport, this.ownedItems);
    }

    /** Classifies a transport into carried-usable, bank-unlocked-only, or unusable. */
    usableWithBankVisit(transport: Transport): BankVisitUsability {
        if (this.checkNonItem(transport) !== null) return "NONE";
        if (this.itemsUsable(transport, this.carriedItems)) return "CARRIED";
        if (this.bankEnabled && this.itemsUsable(transport, this.ownedItems)) return "BANKED_ONLY";
        return "NONE";
    }

    /** Whether the player meets the skill, quest, varbit and varplayer gates for a bank tile. */
    bankDestinationUsable(dest: BankDestination): boolean {
        if (!this.skillLevels(dest.skillLevels)) return false;
        if (dest.quests.some((quest) => this.player.questState(quest) !== "FINISHED")) return false;
        for (const requirement of dest.varbits) {
            if (!checkVarValue(requirement, this.player.varbit(requirement.id), this.player.currentTimeMinutes)) return false;
        }
        for (const requirement of dest.varPlayers) {
            if (!checkVarValue(requirement, this.player.varp(requirement.id), this.player.currentTimeMinutes)) return false;
        }
        return true;
    }

    /**
     * Upstream TransportEligibility.bankPickupPlan: computes the canonical `{ itemId -> shortfall }`
     * map to withdraw from the bank for one transport, plus every covering bank item ID to highlight.
     */
    bankPickupPlan(transport: Transport): BankPickupPlan {
        const items = new Map<number, number>();
        const bankItemIds = new Set<number>();
        const effectiveItems = this.effectiveItemRequirements(transport);
        if (!effectiveItems || effectiveItems.requirements.length === 0) {
            return { items, bankItemIds };
        }
        if (!this.bankEnabled) {
            return { items: null, bankItemIds };
        }
        if (isItemTeleportType(transport.type)) {
            const verdict = teleportationItemVerdict(this.effectiveTeleportMode, transport.isConsumable);
            if (verdict === "BYPASS") return { items, bankItemIds };
            if (verdict === "REJECT" || verdict === "EVALUATE_CARRIED_ITEMS") return { items: null, bankItemIds };
        }

        const unlocks = this.unlocksFor(transport);
        const carried = this.carriedItems;
        const bankHas = this.bankItems;
        const currencyThreshold = this.settings.currencyThreshold;
        let fullySupplied = true;

        for (const req of effectiveItems.requirements) {
            if (playerSatisfiesRequirement(req, carried, unlocks)) continue;

            for (const branch of req.branches) {
                addCovering(branch.itemIds, pickupQuantity(branch), carried, bankHas, currencyThreshold, bankItemIds);
                addCovering(branch.staffIds, 1, EMPTY_ITEMS, bankHas, currencyThreshold, bankItemIds);
                addCovering(branch.offhandIds, 1, EMPTY_ITEMS, bankHas, currencyThreshold, bankItemIds);
            }

            if (!fullySupplied) continue;

            let chosen: Branch | null = null;
            let foundId = -1;
            for (const branch of req.branches) {
                if (branch.quantity === 0) continue;
                foundId = findCarriedCovering(branch.itemIds, pickupQuantity(branch), carried, bankHas, currencyThreshold);
                if (foundId !== -1) {
                    chosen = branch;
                    break;
                }
            }
            if (chosen === null) {
                for (const branch of req.branches) {
                    if (branch.quantity === 0) continue;
                    foundId = findCovering(branch.itemIds, pickupQuantity(branch), carried, bankHas, currencyThreshold);
                    if (foundId !== -1) {
                        chosen = branch;
                        break;
                    }
                }
            }
            if (chosen !== null && chosen.itemIds) {
                const carriedQty = carried.get(foundId) ?? 0;
                const displayId = carriedQty > 0 ? foundId : chosen.itemIds[0];
                const shortfall = pickupQuantity(chosen) - carriedQty;
                if (shortfall > 0) items.set(displayId, (items.get(displayId) ?? 0) + shortfall);
                continue;
            }

            let staffOrOffhandId = -1;
            for (const branch of req.branches) {
                staffOrOffhandId = findCovering(branch.staffIds, 1, EMPTY_ITEMS, bankHas, currencyThreshold);
                if (staffOrOffhandId !== -1) break;
            }
            if (staffOrOffhandId === -1) {
                for (const branch of req.branches) {
                    staffOrOffhandId = findCovering(branch.offhandIds, 1, EMPTY_ITEMS, bankHas, currencyThreshold);
                    if (staffOrOffhandId !== -1) break;
                }
            }
            if (staffOrOffhandId === -1) {
                fullySupplied = false;
                continue;
            }
            items.set(staffOrOffhandId, Math.max(items.get(staffOrOffhandId) ?? 0, 1));
        }

        return { items: fullySupplied ? items : null, bankItemIds };
    }

    /**
     * Returns the bank-withdrawal `{ itemId -> shortfallQuantity }` maps required to unlock
     * `transport` from the bank under the active policy, or an empty list if carried items
     * already satisfy it or the bank cannot supply it.
     */
    missingBankPickupItems(transport: Transport): Map<number, number>[] {
        if (this.usableCarried(transport) || !this.usableBanked(transport)) return [];
        const plan = this.bankPickupPlan(transport);
        return plan.items && plan.items.size > 0 ? [plan.items] : [];
    }

    private teleportationItemMode(transport: Transport): string | null {
        if (!isItemTeleportType(transport.type)) return null;
        return teleportationItemVerdict(this.effectiveTeleportMode, transport.isConsumable) === "REJECT"
            ? "TELEPORT_MODE"
            : null;
    }

    // Respawn rows are gated on the respawn point in config: not every respawn point has a varbit
    // (Lumbridge, Prifddinas and Ferox Enclave all read 0), so each row names the point it lands at.
    private respawnGate(transport: Transport): boolean {
        const info = transport.displayInfo;
        if (!info || !(info.includes("Respawn") || info.includes("Ring of returning:"))) return true;
        return info.endsWith(`: ${this.settings.respawnPoint}`);
    }

    private unlockGates(transport: Transport): boolean {
        const items = transport.itemRequirements;
        if (!items) return true;
        return items.requirements.every((r) => !TransportItems.isPureUnlock(r) || r.branches.some((b) => b.unlock && this.unlocks.has(b.unlock)));
    }

    // SkillLevels.missingRequirement; "Max" is the most the index allows.
    private skillLevels(required: readonly number[]): boolean {
        for (let i = 0; i < required.length; i++) {
            let level = required[i];
            if (level === 0) continue;
            if (level === MAX_LEVEL) {
                level = i < TOTAL_LEVEL_INDEX ? 99 : i === TOTAL_LEVEL_INDEX ? 99 * SKILL_COUNT : i === COMBAT_LEVEL_INDEX ? 126
                    : i === QUEST_POINTS_INDEX ? Infinity : MAX_LEVEL;
            }
            if ((this.player.levels[i] ?? 0) < level) return false;
        }
        return true;
    }

    private effectiveItemRequirements(transport: Transport): TransportItems | null {
        if (transport.type === TransportType.FAIRY_RING && this.fairyRingStaffRequired) {
            return TransportItems.merge(transport.itemRequirements, DRAMEN_STAFF);
        }
        return transport.itemRequirements;
    }

    private unlocksFor(transport: Transport): ReadonlySet<Unlock> {
        return transport.type === TransportType.HOT_AIR_BALLOON && this.settings.declaredUnlocks.has("BALLOON_LOG_BASKET")
            ? new Set([...this.unlocks, "BALLOON_LOG_BASKET" as Unlock])
            : this.unlocks;
    }

    private itemsUsable(transport: Transport, basePool: ReadonlyMap<number, number>): boolean {
        const type = transport.type;
        let pool: ReadonlyMap<number, number> = basePool;
        if (isItemTeleportType(type)) {
            // "All" and "Unlocked" don't check items; mixed mode evaluates consumables against carried only.
            const verdict = teleportationItemVerdict(this.effectiveTeleportMode, transport.isConsumable);
            if (verdict === "BYPASS") return true;
            if (verdict === "REJECT") return false;
            if (verdict === "EVALUATE_CARRIED_ITEMS") pool = this.carriedItems;
        }
        if (type === TransportType.FAIRY_RING && this.fairyRingStaffRequired
            && !DRAMEN_STAFF.isSatisfiedBy(pool, this.settings.currencyThreshold, this.unlocks)) {
            return false;
        }
        const items = transport.itemRequirements;
        if (!items) return true;
        return items.isSatisfiedBy(pool, this.settings.currencyThreshold, this.unlocksFor(transport));
    }
}

function pickupQuantity(branch: Branch): number {
    return branch.quantity > 0 ? branch.quantity : 1;
}

function covers(
    id: number,
    requiredQty: number,
    carried: ReadonlyMap<number, number>,
    source: ReadonlyMap<number, number>,
    currencyThreshold: number,
): boolean {
    if (CURRENCIES.has(id) && requiredQty > currencyThreshold) return false;
    return (source.get(id) ?? 0) >= requiredQty - (carried.get(id) ?? 0);
}

function findCovering(
    itemIds: readonly number[] | null,
    requiredQty: number,
    carried: ReadonlyMap<number, number>,
    source: ReadonlyMap<number, number>,
    currencyThreshold: number,
): number {
    if (!itemIds) return -1;
    for (const id of itemIds) {
        if (covers(id, requiredQty, carried, source, currencyThreshold)) return id;
    }
    return -1;
}

function findCarriedCovering(
    itemIds: readonly number[] | null,
    requiredQty: number,
    carried: ReadonlyMap<number, number>,
    source: ReadonlyMap<number, number>,
    currencyThreshold: number,
): number {
    if (!itemIds) return -1;
    for (const id of itemIds) {
        if ((carried.get(id) ?? 0) > 0 && covers(id, requiredQty, carried, source, currencyThreshold)) return id;
    }
    return -1;
}

function addCovering(
    itemIds: readonly number[] | null,
    requiredQty: number,
    carried: ReadonlyMap<number, number>,
    source: ReadonlyMap<number, number>,
    currencyThreshold: number,
    out: Set<number>,
): void {
    if (!itemIds) return;
    for (const id of itemIds) {
        if (covers(id, requiredQty, carried, source, currencyThreshold)) out.add(id);
    }
}

function playerSatisfiesRequirement(
    req: ItemRequirement,
    carried: ReadonlyMap<number, number>,
    unlocks: ReadonlySet<Unlock>,
): boolean {
    for (const branch of req.branches) {
        if (branch.unlock !== null) {
            if (unlocks.has(branch.unlock)) return true;
            continue;
        }
        if (branch.itemIds) {
            if (branch.quantity === 0) {
                if (branch.itemIds.some((id) => (carried.get(id) ?? 0) === 0)) return true;
            } else if (findCovering(branch.itemIds, pickupQuantity(branch), carried, EMPTY_ITEMS, Infinity) !== -1) {
                return true;
            }
        }
        if (findCovering(branch.staffIds, 1, EMPTY_ITEMS, carried, Infinity) !== -1) return true;
        if (findCovering(branch.offhandIds, 1, EMPTY_ITEMS, carried, Infinity) !== -1) return true;
    }
    return false;
}
