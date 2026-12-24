import { WeaponInterfaces } from "../content/combat/WeaponInterfaces";
import { EquipmentType } from "../model/EquipmentType";
import { CacheDefinitions } from "../cache/CacheDefinitions";
import { ObjStackability } from "../cache/codec/rs/config/objtype/ObjStackability";
import { ItemIdentifiers } from "../../util/ItemIdentifiers";

const EQUIPMENT_SLOTS = new Set([0, 1, 2, 3, 4, 5, 7, 9, 10, 12, 13]);
const WEAPON_WEAR_POS = 3;
const SHIELD_WEAR_POS = 5;

export type AttackTypeName = "stab" | "slash" | "crush" | "magic" | "range";

export class ItemDefinition {
    /** The cache's item param for a weapon's attack speed in ticks (the "attack rate"). */
    public static readonly ATTACK_SPEED_PARAM = 14;
    /** The cache's item param for a weapon's attack range in tiles (OSRS Wiki: Attack range). */
    public static readonly ATTACK_RANGE_PARAM = 13;

    /**
     * The cache's equipment stat params, in getBonuses() order: stab/slash/crush/magic/ranged
     * attack (0-4), the same defences (5-9) and melee strength (10). Ranged strength is param 12
     * (ammunition) or 189 (other gear), magic damage param 299 in tenths of a percent, prayer 11.
     */
    private static readonly STAT_PARAMS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    private static readonly RANGED_STRENGTH_PARAMS = [12, 189];
    private static readonly MAGIC_DAMAGE_PARAM = 299;
    private static readonly PRAYER_PARAM = 11;

    /** An item's equipment stats from its cache params, or null when it has none of them. */
    public static bonusesFromParams(params: Map<number, unknown> | null | undefined): number[] | null {
        if (!params) return null;
        const value = (param: number) => {
            const raw = params.get(param);
            return typeof raw === "number" ? raw : 0;
        };
        const all = [...ItemDefinition.STAT_PARAMS, ...ItemDefinition.RANGED_STRENGTH_PARAMS,
            ItemDefinition.MAGIC_DAMAGE_PARAM, ItemDefinition.PRAYER_PARAM];
        if (!all.some((param) => params.has(param))) return null;
        return [
            ...ItemDefinition.STAT_PARAMS.map(value),
            ItemDefinition.RANGED_STRENGTH_PARAMS.reduce((sum, param) => sum + value(param), 0),
            value(ItemDefinition.MAGIC_DAMAGE_PARAM) / 10,
            value(ItemDefinition.PRAYER_PARAM),
        ];
    }

    public static definitions: Map<number, ItemDefinition> = new Map<number, ItemDefinition>();
    public static DEFAULT = new ItemDefinition();
    /** Every bank note's examine: the cache stores none, and the server sends this one text. */
    public static readonly NOTED_EXAMINE = "Swap this note at any bank for the equivalent item";
    /**
     * Items whose fresh form (an ensouled head where it dropped) becomes a plain item once it is banked or offered:
     * the ids of both, and the meta key only the fresh one carries.
     */
    private static readonly plainForms = new Map<number, { id: number; metaKey: string }>();

    public static setPlainForm(freshId: number, plainId: number, metaKey: string): void {
        for (const id of [freshId, plainId]) this.plainForms.set(id, { id: plainId, metaKey });
    }

    public static getPlainForm(id: number): { id: number; metaKey: string } | undefined {
        return this.plainForms.get(id);
    }

    /** Player trading is unavailable until the required policy and complete definition load succeed. */
    public static playerTradeabilityReady: boolean = false;

    public static registerCustom(id: number, baseId: number, raw: Record<string, unknown> = {}): ItemDefinition {
        const base = baseId >= 0 ? this.forId(baseId) : this.DEFAULT;
        const definition = new ItemDefinition();
        Object.assign(definition, base);
        definition.id = id;
        definition.cacheHydrated = false;
        definition.hydrateFromCache(id);
        definition.bonuses = [...(base.bonuses ?? new Array(14).fill(0))];
        definition.requirements = [...(base.requirements ?? new Array(23).fill(0))];
        for (const key of ["equipmentType", "weaponInterface", "doubleHanded", "stackable",
            "tradeable", "dropable", "sellable", "value", "grandExchangeValue", "grandExchangeSellValue", "guidePrice",
            "highAlch", "lowAlch", "dropValue",
            "bloodMoneyValue", "blockAnim", "standAnim", "walkAnim", "runAnim", "standTurnAnim",
            "turn180Anim", "turn90CWAnim", "turn90CCWAnim", "attackAnim", "equipSound", "bonuses",
            "requirements", "combatRequirement"]) {
            const value = raw[key];
            if (value !== undefined) {
                (definition as any)[key] = Array.isArray(value) ? [...value] : value;
            }
        }
        if (typeof raw.tradeable === "boolean") {
            definition.untradeable = !raw.tradeable;
            definition.playerTradeable = raw.tradeable;
        }
        this.definitions.set(id, definition);
        return definition;
    }

    private id: number;
    private name: string = "";
    private examine: string = "";
    private weaponInterface: any;
    private equipmentType: EquipmentType = EquipmentType.NONE;
    private doubleHanded: boolean;
    private stackable: boolean;
    private tradeable: boolean;
    /** The cache's explicit `tradeable=no`: see {@link isPlayerTradeable}. Unknown items count as untradeable. */
    private untradeable: boolean = true;
    /** Explicit exact-ID Wiki policy, then a world/custom override; null keeps the cache fallback. */
    private playerTradeable: boolean | null = null;
    private dropable: boolean;
    private sellable: boolean;
    private noted: boolean;
    private value: number;
    private grandExchangeValue: number;
    private grandExchangeSellValue: number;
    private guidePrice: number;
    private bloodMoneyValue: number;
    private highAlch: number;
    private lowAlch: number;
    /**
     * True when item-alch.json lists the item with values, even 0 coins (the Wiki's "0 coins": live alchs an
     * arrow shaft for nothing, rsprox 910209); false when it lists it empty ("Not alchemisable").
     */
    private alchable?: boolean;
    private dropValue: number;
    private noteId: number = -1;
    private placeholderId: number = -1;
    /** For a bank placeholder, the real item it stands in for; -1 otherwise. */
    private placeholderOfId: number = -1;
    private blockAnim: number = 424;
    private standAnim: number = 808;
    private walkAnim: number = 819;
    private runAnim: number = 824;
    private standTurnAnim: number = 823;
    private turn180Anim: number = 820;
    private turn90CWAnim: number = 821;
    private turn90CCWAnim: number = 822;
    /**
     * This weapon's own attack animation where it differs from its type's: one for every style, or
     * one per attack type ({ "slash": ..., "crush": ... }). -1 or a missing type: the type's.
     */
    private attackAnim: number | Partial<Record<AttackTypeName, number>> = -1;
    /** The sound for wearing or removing it, recorded from live OSRS (-1: by its kind, EquipmentSounds). */
    private equipSound: number = -1;
    /** Tradeable items it splits into when lost to a player in the Wilderness (an upgraded staff: staff and orb). */
    private deathComponents: number[] = [];
    /** Ticks between attacks from the cache (ATTACK_SPEED_PARAM), or -1 when the cache has none. */
    private attackSpeed: number = -1;
    /** Tiles a weapon reaches from the cache (ATTACK_RANGE_PARAM), or -1 when the cache has none. */
    private attackRange: number = -1;
    private weight: number;
    private bonuses: number[];
    private requirements: number[];
    private combatRequirement: number;
    private cacheHydrated: boolean = false;
    /** Whether the bonuses are the cache's own; item-gameplay.json then doesn't replace them. */
    private cacheBonuses: boolean = false;

    public static invalidateCache(id: number): void {
        this.definitions.delete(id);
    }

    public static forId(item: number) {
        if (!Number.isInteger(item) || item < 0 || item >= CacheDefinitions.getCounts().items) {
            return this.definitions.get(item) || this.DEFAULT;
        }
        let definition = this.definitions.get(item);
        if (!definition) {
            definition = new ItemDefinition();
            this.definitions.set(item, definition);
        }
        definition.hydrateFromCache(item);
        return definition;
    }

    private hydrateFromCache(id: number): void {
        if (this.cacheHydrated) return;
        const cached = CacheDefinitions.getItem(id);
        this.id = id;
        this.name = cached.name;
        this.examine = cached.examine ?? this.examine;
        this.stackable = cached.stackability === ObjStackability.ALWAYS;
        this.tradeable = cached.isTradable || id === ItemIdentifiers.COINS;
        this.untradeable = cached.isUntradable === true && !this.tradeable;
        this.dropable = cached.inventoryActions[4]?.toLowerCase() === "drop";
        this.noted = cached.noteTemplate !== -1;
        this.noteId = cached.note;
        // Placeholders have their own cache entry; items without one (such as
        // charged variants) leave no placeholder. A placeholder's `placeholder` is
        // the real item it stands in for.
        this.placeholderId = cached.placeholderTemplate === -1 ? cached.placeholder : -1;
        this.placeholderOfId = cached.placeholderTemplate !== -1 ? cached.placeholder : -1;
        this.value = cached.price;
        this.weight = cached.weight;
        const bonuses = ItemDefinition.bonusesFromParams(cached.params);
        if (bonuses) {
            this.bonuses = bonuses;
            this.cacheBonuses = true;
        }
        const attackSpeed = cached.params?.get(ItemDefinition.ATTACK_SPEED_PARAM);
        this.attackSpeed = typeof attackSpeed === "number" && attackSpeed > 0 ? attackSpeed : -1;
        const attackRange = cached.params?.get(ItemDefinition.ATTACK_RANGE_PARAM);
        this.attackRange = typeof attackRange === "number" && attackRange > 0 ? attackRange : -1;
        if (this.equipmentType.getSlot() === -1 && EQUIPMENT_SLOTS.has(cached.wearPos)) {
            this.equipmentType = new EquipmentType(cached.wearPos);
        }
        // A two-handed weapon also takes the shield slot (its second wear position).
        this.doubleHanded = cached.wearPos === WEAPON_WEAR_POS && cached.wearPos2 === SHIELD_WEAR_POS;
        this.cacheHydrated = true;
    }

    public getId(): number {
        return this.id;
    }

    public getName(): string {
        return this.name;
    }

    public getExamine(): string {
        if (this.examine) return this.examine;
        // The cache stores no text for notes or bank placeholders. A note has one
        // shared line; a placeholder examines as the real item it stands in for.
        if (this.noted) return ItemDefinition.NOTED_EXAMINE;
        if (this.placeholderOfId >= 0 && this.placeholderOfId !== this.id) {
            return ItemDefinition.forId(this.placeholderOfId).getExamine();
        }
        return "";
    }

    public getValue(): number {
        return this.value;
    }

    /** OSRS Grand Exchange quote from data/definitions/item-prices.json; falls back to the store value. */
    public getGrandExchangeValue(): number {
        return this.grandExchangeValue > 0 ? this.grandExchangeValue : this.value;
    }

    /** Whether item-prices.json has a Grand Exchange quote for this item. */
    public hasGrandExchangeValue(): boolean {
        return this.grandExchangeValue > 0;
    }

    /**
     * The official Grand Exchange guide price (data/definitions/item-guide-prices.json, yarn fetch:prices),
     * what examine and trade values show; falls back to the Grand Exchange quote. Grand Exchange offers
     * keep their own buy/sell quotes.
     */
    public getGuidePrice(): number {
        return this.guidePrice > 0 ? this.guidePrice : this.getGrandExchangeValue();
    }

    /** Whether the item has a guide price or a Grand Exchange quote to stand in for one. */
    public hasGuidePrice(): boolean {
        return this.guidePrice > 0 || this.hasGrandExchangeValue();
    }

    /** The guide sell quote, falling back to the buy quote when there is none. */
    public getGrandExchangeSellValue(): number {
        return this.grandExchangeSellValue > 0 ? this.grandExchangeSellValue : this.getGrandExchangeValue();
    }

    public getBloodMoneyValue(): number {
        return this.bloodMoneyValue;
    }

    public getHighAlchValue(): number {
        return this.highAlch;
    }

    public getLowAlchValue(): number {
        return this.lowAlch;
    }

    /** Whether alchemy takes the item: listed with values (0 coins counts), or else paying something for both spells. */
    public isAlchable(): boolean {
        return this.alchable === true || (this.highAlch > 0 && this.lowAlch > 0);
    }

    public getDropValue(): number {
        return this.dropValue;
    }

    public isStackable(): boolean {
        return this.stackable;
    }

    public isTradeable(): boolean {
        return this.tradeable;
    }

    /**
     * Tradeable between players: explicit Wiki policy when loaded, otherwise the Grand Exchange flag
     * ({@link isTradeable}) or neither cache flag. Rings of dueling below (8), burnt meat and the like
     * trade but are not on the Exchange ("exchange: No"), so they have no `tradeable=yes`.
     */
    public isPlayerTradeable(): boolean {
        if (!ItemDefinition.playerTradeabilityReady) return false;
        return this.playerTradeable ?? (this.tradeable === true || !this.untradeable);
    }

    public isSellable(): boolean {
        return this.sellable;
    }

    public isDropable(): boolean {
        return this.dropable;
    }

    public isNoted(): boolean {
        return this.noted;
    }

    /** The faded bank placeholder for this item, or -1 if it has none. */
    public getPlaceholderId(): number {
        return this.placeholderId;
    }

    public getNoteId(): number {
        return this.noteId;
    }

    public isDoubleHanded(): boolean {
        return this.doubleHanded;
    }

    public getBlockAnim(): number {
        return this.blockAnim;
    }

    public getStandAnim(): number {
        return this.standAnim;
    }

    public getWalkAnim(): number {
        return this.walkAnim;
    }

    public getRunAnim(): number {
        return this.runAnim;
    }

    public getStandTurnAnim(): number {
        return this.standTurnAnim;
    }

    public getTurn180Anim(): number {
        return this.turn180Anim;
    }

    public getTurn90CWAnim(): number {
        return this.turn90CWAnim;
    }

    public getTurn90CCWAnim(): number {
        return this.turn90CCWAnim;
    }

    public getWeight(): number {
        return this.weight;
    }

    public getBonuses(): number[] {
        return this.bonuses;
    }

    /** Whether getBonuses() comes from the cache's stat params (the current game's stats). */
    public hasCacheBonuses(): boolean {
        return this.cacheBonuses;
    }

    public getRequirements(): number[] {
        return this.requirements;
    }

    /** Combat level needed to wear this, from data/definitions/item-gameplay.json. */
    public getCombatRequirement(): number {
        return this.combatRequirement ?? 0;
    }

    /** This weapon's own animation for an attack of `attackType`, or -1 for its type's. */
    public getAttackAnim(attackType?: AttackTypeName): number {
        if (typeof this.attackAnim === "number") return this.attackAnim;
        return (attackType && this.attackAnim?.[attackType]) || -1;
    }

    public getEquipSound(): number {
        return this.equipSound;
    }

    public getDeathComponents(): number[] {
        return this.deathComponents;
    }

    public getAttackSpeed(): number {
        return this.attackSpeed;
    }

    public getAttackRange(): number {
        return this.attackRange;
    }

    public getWeaponInterface(): WeaponInterfaces {
        return this.weaponInterface;
    }

    public getEquipmentType(): EquipmentType {
        return this.equipmentType;
    }

    /** The item the bank holds for this one: a note's item, or a fresh item's plain form ({@link setPlainForm}). */
    /**
     * The id `itemId` has in a bank: a note's item, or the id itself. An item without a definition keeps its id
     * (a custom item whose plugin was removed), so it is still there when the definition comes back.
     */
    public static unnotedId(itemId: number): number {
        return this.forId(itemId).unNote() ?? itemId;
    }

    public unNote(): number {
        if (this.noted && this.noteId >= 0) return this.noteId;
        return ItemDefinition.plainForms.get(this.id)?.id ?? this.id;
    }
}
