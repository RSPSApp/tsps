import { ItemAliases } from "../../model/ItemAliases";
import { Sound } from "../../Sound";
import type { Player } from "../../entity/impl/player/Player";
import { Equipment } from "../../model/container/impl/Equipment";
import { FightType } from "./FightType";
import { WeaponInterfaces } from "./WeaponInterfaces";
import { BOW_OF_FAERDHINEN_IDS, CRYSTAL_BOW_ALL_WEAPON_IDS } from "./ranged/CrystalBow";
import { ItemIdentifiers } from "../../../util/ItemIdentifiers";
import type { AttackTypeName } from "../../definition/ItemDefinition";
import { ItemDefinition } from "../../definition/ItemDefinition";

/** FightType bonus types (stab 0 ... range 4) by the names item data uses. */
const ATTACK_TYPE_NAMES: AttackTypeName[] = ["stab", "slash", "crush", "magic", "range"];

export type HitDelayProfile = { base: number; distanceOffset: number; divisor: number };
/**
 * angle and progress are the packet's arc (16 and 64 unless set, see Projectile). landingOffset
 * makes the projectile end with the hit it carries, whatever the distance: that many client
 * cycles plus 30 (one tick) per tick of the hit's landing delay.
 */
export type ProjectileProfile = { delay: number; speed?: number; startHeight: number; endHeight: number; lengthAdjustment?: number; stepMultiplier?: number; angle?: number; progress?: number; landingOffset?: number };

export interface WeaponCombatProfile {
    itemIds?: number[];
    weapon?: WeaponInterfaces;
    attackAnimation?: number;
    /** The cache's separate animation against NPCs ("..._pvn"), where it has one. */
    npcAttackAnimation?: number;
    attackSpeed?: number;
    /** Tiles it reaches; ranged weapons take the cache's (ItemDefinition.ATTACK_RANGE_PARAM) first. */
    attackDistance?: number;
    /**
     * False for a weapon that reaches its melee distance but never swings: its wielder walks into
     * reach, faces the target and waits (only a spell attacks with it).
     */
    meleeAllowed?: boolean;
    /** The style that adds 2 tiles (Longrange). */
    longRangeFightType?: FightType;
    hitDelays?: HitDelayProfile[];
    projectiles?: ProjectileProfile[];
    /** The weapon's own travel spotanim, fired instead of its ammunition's. */
    projectileId?: number;
    /** The weapon's own launch spotanim, played instead of its ammunition's. */
    launchGraphic?: number;
    startGraphic?: boolean;
    /** Fires two arrows: the ammunition's double launch graphic (double_<ammo>_arrow_launch). */
    doubleStartGraphic?: boolean;
    /** null: none sent, the attack animation carries its own (the cache's frame sounds). */
    attackSound?: Sound | null;
    /** Swing sounds for a weapon whose sound follows the style's attack type; ahead of `attackSound`. */
    attackSoundByType?: Partial<Record<AttackTypeName, Sound>>;
    fireSound?: Sound;
    /** The fire sound when a several-arrow weapon looses only one (the dark bow's darkbow_fire). */
    singleFireSound?: Sound;
    /** The fire sound stays the archer's own, even against a player. */
    privateFireSound?: boolean;
    ammoRequired?: number;
    boltEffects?: boolean;
    /** Scales the enchanted bolt effects' chance (the Ascension crossbows halve it). */
    boltEffectChanceMultiplier?: number;
    rangedDefenceType?: "light" | "standard" | "heavy";
    /** Ranged accuracy/prayers/stance, with visible Strength and melee strength equipment. */
    rangedDamageSource?: "melee_strength";
}

// OSRS projectile types (server projanim config): an arrow ends at delay + lengthAdjustment +
// stepMultiplier * distance client cycles after the shot. Heights are quarter-tiles, which
// PacketSender sends times four; the RSProx captures record the sent values, so arrows are
// 163 -> 146, crossbows 155 -> 146, darts 142 -> 146 and javelins 155 -> 177.
// Player shortbow shots (Seercull, rune arrows, live rev 243 on 2026-12-07) use angle 15 and
// progress 11, the same pair NPC arrows already send. Heights stay 163 -> 146 on the wire.
const DEFAULT_PROJECTILE: ProjectileProfile = { delay: 41, lengthAdjustment: 5, stepMultiplier: 5, startHeight: 40.75, endHeight: 36.5, angle: 15, progress: 11 };
const THROWN_PROJECTILE: ProjectileProfile = { delay: 32, lengthAdjustment: 0, stepMultiplier: 5, startHeight: 40.75, endHeight: 36.5 };
const DART_PROJECTILE: ProjectileProfile = { delay: 32, lengthAdjustment: 0, stepMultiplier: 5, startHeight: 35.5, endHeight: 36.5 };
// RSProx captures (crossbowbolt_travel 27, dttd_bone_crossbowbolt_travel 696): every player bolt
// flies at angle 5, progress 11.
const CROSSBOW_PROJECTILE: ProjectileProfile = { delay: 41, lengthAdjustment: 5, stepMultiplier: 5, startHeight: 38.75, endHeight: 36.5, angle: 5, progress: 11 };
/** Wiki (Attack range): Longrange reaches 2 tiles further, and no weapon reaches past 10. */
const LONGRANGE_EXTRA_TILES = 2;
const MAX_ATTACK_RANGE = 10;
const STANDARD_HIT: HitDelayProfile = { base: 1, distanceOffset: 3, divisor: 6 };
const DEFAULT_RANGED: WeaponCombatProfile = {
    attackDistance: 6,
    hitDelays: [STANDARD_HIT],
    projectiles: [DEFAULT_PROJECTILE],
    fireSound: Sound.SHOOT_ARROW,
};

export class WeaponProfiles {
    private static readonly byItem = new Map<number, WeaponCombatProfile>();
    private static readonly byWeapon = new Map<WeaponInterfaces, WeaponCombatProfile>();

    public static register(profile: WeaponCombatProfile): void {
        for (const id of profile?.itemIds ?? []) {
            if (Number.isInteger(id) && id > 0) {
                this.byItem.set(id, profile);
            }
        }
    }

    public static get(player: Player): WeaponCombatProfile | undefined {
        return this.forItem(this.equippedWeapon(player).getId(), player.getWeapon());
    }

    /** What `get` finds for the item's wielder, for an item not worn: its weapon type's profile, with the item's own over it. */
    public static forItem(itemId: number, weapon: WeaponInterfaces | undefined): WeaponCombatProfile | undefined {
        const weaponProfile = weapon ? this.byWeapon.get(weapon) : undefined;
        const itemProfile = ItemAliases.lookup(this.byItem, itemId);
        return itemProfile ? { ...weaponProfile, ...itemProfile } : weaponProfile;
    }

    public static ranged(player: Player): WeaponCombatProfile {
        return this.get(player) ?? DEFAULT_RANGED;
    }

    public static usesMeleeStrength(player: Player): boolean {
        // Scripted ranged attackers (boat cannons) can expose an empty equipment list.
        const weapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
        return weapon != null && this.get(player)?.rangedDamageSource === "melee_strength";
    }

    /**
     * A profile registered for the item, then the item's own data (`attackAnim` in
     * item-gameplay.json), then its weapon type's profile, then `fallback` (the style's). A
     * profile's NPC animation is used for an attack on an NPC.
     */
    public static attackAnimation(player: Player, fallback: number, againstNpc = false): number {
        const weapon = this.equippedWeapon(player);
        const attackType = this.attackType(player);
        const itemAnimation = weapon.getId() > 0 ? weapon.getDefinition().getAttackAnim(attackType) : -1;
        const fromProfile = (profile: WeaponCombatProfile | undefined) =>
            (againstNpc ? profile?.npcAttackAnimation : undefined) ?? profile?.attackAnimation;
        return fromProfile(ItemAliases.lookup(this.byItem, weapon.getId()))
            ?? (itemAnimation > 0 ? itemAnimation : undefined)
            ?? fromProfile(this.byWeapon.get(player.getWeapon()))
            ?? fallback;
    }

    /**
     * A profile registered for the item, then the cache's attack speed for the item
     * (ItemDefinition.ATTACK_SPEED_PARAM), then its weapon type's profile, then `fallback`.
     */
    public static attackSpeed(player: Player, fallback: number): number {
        return this.itemAttackSpeed(this.equippedWeapon(player).getId(), player.getWeapon(), fallback);
    }

    /** An item's ticks between attacks, as attackSpeed finds it for the wielder. The player SDK reads it for an item not worn. */
    public static itemAttackSpeed(itemId: number, weapon: WeaponInterfaces | undefined, fallback: number): number {
        const cacheSpeed = itemId > 0 ? ItemDefinition.forId(itemId)?.getAttackSpeed() ?? -1 : -1;
        return ItemAliases.lookup(this.byItem, itemId)?.attackSpeed
            ?? (cacheSpeed > 0 ? cacheSpeed : undefined)
            ?? (weapon ? this.byWeapon.get(weapon)?.attackSpeed : undefined)
            ?? fallback;
    }

    /** The profile's swing sound for the style in use: null for none, undefined when it names none. */
    public static attackSound(player: Player): Sound | null | undefined {
        const profile = this.get(player);
        return profile?.attackSoundByType?.[this.attackType(player)] ?? profile?.attackSound;
    }

    private static attackType(player: Player): AttackTypeName | undefined {
        return ATTACK_TYPE_NAMES[FightType.resolve(player.getFightType())?.getBonusType() ?? -1];
    }

    private static equippedWeapon(player: Player) {
        return player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
    }

    /**
     * Ranged reach: a profile registered for the item, then the cache's range for the item
     * (ItemDefinition.ATTACK_RANGE_PARAM), then its weapon type's profile, then `fallback`. The
     * weapon's Longrange style adds 2 tiles, and nothing reaches past 10 (Wiki: Attack range).
     */
    public static attackDistance(player: Player, fallback: number): number {
        const range = this.itemAttackDistance(this.equippedWeapon(player).getId(), player.getWeapon(), fallback);
        const longRange = this.isLongRange(player, this.get(player));
        return Math.min(MAX_ATTACK_RANGE, range + (longRange ? LONGRANGE_EXTRA_TILES : 0));
    }

    /**
     * An item's ranged reach before its Longrange style, as attackDistance finds it for the wielder: a profile registered for the
     * item, the cache's range, the weapon type's profile, then `fallback` (capped at 10). The player SDK reads it for an item not worn.
     */
    public static itemAttackDistance(itemId: number, weapon: WeaponInterfaces | undefined, fallback: number): number {
        const cacheRange = itemId > 0 ? ItemDefinition.forId(itemId)?.getAttackRange() ?? -1 : -1;
        const range = ItemAliases.lookup(this.byItem, itemId)?.attackDistance
            ?? (cacheRange > 0 ? cacheRange : undefined)
            ?? (weapon ? this.byWeapon.get(weapon)?.attackDistance : undefined)
            ?? fallback;
        return Math.min(MAX_ATTACK_RANGE, range);
    }

    /**
     * An item's reach on its Longrange style, as attackDistance finds it for the wielder: `distance` plus Longrange's 2 tiles (capped
     * at 10) when the item's profile, as get merges it, has a Longrange fight type; `distance` when it has none (the salamanders).
     */
    public static itemLongRangeDistance(itemId: number, weapon: WeaponInterfaces | undefined, distance: number): number {
        return this.forItem(itemId, weapon)?.longRangeFightType != null ? Math.min(MAX_ATTACK_RANGE, distance + LONGRANGE_EXTRA_TILES) : distance;
    }

    /** Melee reach: a profile's (halberds), or `fallback`. */
    public static meleeAttackDistance(player: Player, fallback: number): number {
        return this.get(player)?.attackDistance ?? fallback;
    }

    /** Whether the wielded weapon may swing in melee (WeaponCombatProfile.meleeAllowed). */
    public static meleeAllowed(player: Player): boolean {
        return this.get(player)?.meleeAllowed !== false;
    }

    public static hitDelays(player: Player, distance: number): number[] {
        const profile = this.ranged(player);
        const delays = profile?.hitDelays ?? [STANDARD_HIT];
        const normalizedDistance = Math.max(0, Math.floor(distance));
        return delays.map(({ base, distanceOffset, divisor }) => base + Math.floor((distanceOffset + normalizedDistance) / divisor));
    }

    public static isLongRange(player: Player, profile: WeaponCombatProfile | undefined): boolean {
        return profile?.longRangeFightType != null && player.getFightType() === profile.longRangeFightType;
    }

    private static registerSounds(sounds: Pick<WeaponCombatProfile, "attackSound" | "attackSoundByType" | "fireSound">, ...itemIds: number[]): void {
        this.register({ itemIds, ...sounds });
    }

    private static add(weapon: WeaponInterfaces, profile: WeaponCombatProfile): void {
        this.byWeapon.set(weapon, { weapon, ...profile });
    }

    private static readonly loaded = (() => {
        const bow = {
            attackAnimation: 426,
            attackSpeed: 4,
            attackDistance: 7,
            longRangeFightType: FightType.SHORTBOW_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [DEFAULT_PROJECTILE],
            fireSound: Sound.SHOOT_ARROW,
        };
        this.add(WeaponInterfaces.SHORTBOW, bow);
        this.add(WeaponInterfaces.LONGBOW, {
            ...bow,
            attackSpeed: 6,
            attackDistance: 10,
            longRangeFightType: FightType.LONGBOW_LONGRANGE,
            fireSound: Sound.SHOOT_LONGBOW,
        });
        this.add(WeaponInterfaces.CROSSBOW, {
            rangedDefenceType: "heavy",
            attackAnimation: 4230,
            npcAttackAnimation: 7552,
            attackSpeed: 6,
            attackDistance: 7,
            longRangeFightType: FightType.CROSSBOW_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [CROSSBOW_PROJECTILE],
            fireSound: Sound.SHOOT_CROSSBOW,
            boltEffects: true,
        });
        this.add(WeaponInterfaces.KARILS_CROSSBOW, {
            rangedDefenceType: "heavy",
            attackSpeed: 4,
            attackDistance: 8,
            longRangeFightType: FightType.KARILS_CROSSBOW_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [CROSSBOW_PROJECTILE],
            fireSound: Sound.SHOOT_CROSSBOW,
        });
        this.add(WeaponInterfaces.BLOWPIPE, {
            rangedDefenceType: "light",
            attackAnimation: 5061,
            attackSpeed: 3,
            attackDistance: 5,
            longRangeFightType: FightType.BLOWPIPE_LONGRANGE,
            hitDelays: [{ base: 1, distanceOffset: 0, divisor: 6 }],
            projectiles: [{ delay: 32, lengthAdjustment: 0, stepMultiplier: 5, startHeight: 35.5, endHeight: 36.5 }],
            startGraphic: false,
            fireSound: Sound.THROW_DART,
        });
        this.add(WeaponInterfaces.KNIFE, {
            rangedDefenceType: "light",
            attackAnimation: 806,
            attackSpeed: 3,
            attackDistance: 4,
            longRangeFightType: FightType.KNIFE_LONGRANGE,
            hitDelays: [{ base: 1, distanceOffset: 0, divisor: 6 }],
            projectiles: [THROWN_PROJECTILE],
            fireSound: Sound.THROW_KNIFE,
        });
        this.add(WeaponInterfaces.DART, {
            rangedDefenceType: "light",
            attackAnimation: 806,
            attackSpeed: 3,
            attackDistance: 3,
            longRangeFightType: FightType.DART_LONGRANGE,
            hitDelays: [{ base: 1, distanceOffset: 0, divisor: 6 }],
            projectiles: [DART_PROJECTILE],
            fireSound: Sound.THROW_DART,
        });
        this.add(WeaponInterfaces.JAVELIN, {
            rangedDefenceType: "heavy",
            attackAnimation: 929,
            attackSpeed: 6,
            attackDistance: 5,
            longRangeFightType: FightType.JAVELIN_LONGRANGE,
            hitDelays: [{ base: 1, distanceOffset: 0, divisor: 6 }],
            projectiles: [THROWN_PROJECTILE],
            fireSound: Sound.SHOOT_BALLISTA,
        });
        this.add(WeaponInterfaces.OBBY_RINGS, {
            attackSpeed: 4,
            attackDistance: 7,
            longRangeFightType: FightType.OBBY_RING_LONGRANGE,
            hitDelays: [{ base: 1, distanceOffset: 0, divisor: 6 }],
            projectiles: [{ delay: 32, lengthAdjustment: 0, stepMultiplier: 5, startHeight: 40.75, endHeight: 36.5 }],
            fireSound: Sound.THROW_AXE,
        });
        this.add(WeaponInterfaces.THROWNAXE, {
            attackDistance: 4,
            longRangeFightType: FightType.THROWNAXE_LONGRANGE,
            rangedDefenceType: "light",
            hitDelays: [{ base: 1, distanceOffset: 0, divisor: 6 }],
            projectiles: [THROWN_PROJECTILE],
            fireSound: Sound.THROW_AXE,
        });
        this.add(WeaponInterfaces.HALBERD, { attackDistance: 2 });
        this.add(WeaponInterfaces.WHIP, { attackAnimation: 1658, attackSpeed: 4, attackSound: Sound.WEAPON_WHIP });
        // Every banner item page checked states 4 ticks (4037/4039, 8966-8971, 11891/11892, 13328,
        // 24413, 25056, 25721-25729, 25822, 26424); none carries a cache speed, so the interface
        // default governs. The western banner 2's per-item 5 above still wins for that item.
        this.add(WeaponInterfaces.BANNER, { attackSpeed: 4 });
        // Wiki "Sound effects": dragon and burning claws attack with dragonclaws_normal in every
        // style (rsprox_transcripts/235/03327.txt, 237/04008.txt); the other claws keep the
        // style's sound.
        this.register({
            itemIds: [ItemIdentifiers.DRAGON_CLAWS, ItemIdentifiers.DRAGON_CLAWS_OR_, ItemIdentifiers.DRAGON_CLAWS_CR_, ItemIdentifiers.BURNING_CLAWS],
            attackSound: Sound.DRAGON_CLAWS_ATTACK,
        });
        // Weapons with a sound of their own, unlike their type's (docs/weapon-data.md "Attack sounds").
        this.registerSounds({ fireSound: Sound.SHOOT_LONGBOW }, ItemIdentifiers.WILLOW_SHORTBOW);
        this.registerSounds({ fireSound: Sound.SHOOT_BONE_CROSSBOW }, ItemIdentifiers.DORGESHUUN_CROSSBOW);
        this.registerSounds({ fireSound: Sound.SHOOT_SILVTHRILL_BALLISTA }, ItemIdentifiers.SILVTHRILL_BALLISTA);
        this.registerSounds({ fireSound: Sound.THROW_AXE }, ItemIdentifiers.MORRIGANS_THROWING_AXE);
        this.registerSounds({ attackSound: Sound.WEAPON_STAFF }, ItemIdentifiers.DRAMEN_STAFF);
        this.registerSounds({ attackSound: Sound.WEAPON_FLAIL }, ItemIdentifiers.IVANDIS_FLAIL, ItemIdentifiers.BLISTERWOOD_FLAIL);
        this.registerSounds({ attackSound: Sound.WEAPON_TORAG_HAMMER },
            ItemIdentifiers.TORAGS_HAMMERS, ItemIdentifiers.TORAGS_HAMMERS_100, ItemIdentifiers.TORAGS_HAMMERS_75,
            ItemIdentifiers.TORAGS_HAMMERS_50, ItemIdentifiers.TORAGS_HAMMERS_25, ItemIdentifiers.TORAGS_HAMMERS_0,
            ItemIdentifiers.GLACIAL_TEMOTLI);
        this.registerSounds({ attackSound: Sound.WEAPON_ANCHOR },
            ItemIdentifiers.BARRELCHEST_ANCHOR, ItemIdentifiers.BARRELCHEST_ANCHOR_BH_, ItemIdentifiers.COLOSSAL_BLADE);
        this.registerSounds({ attackSound: Sound.WEAPON_BONE_CLUB }, ItemIdentifiers.BONE_CLUB);
        this.registerSounds({ attackSound: Sound.WEAPON_SCIMITAR }, ItemIdentifiers.PROP_SWORD, ItemIdentifiers.PROP_SWORD_3);
        this.registerSounds({ attackSound: Sound.WEAPON_SCYTHE_SLASH }, ItemIdentifiers.HAND_FAN);
        this.registerSounds({ attackSound: Sound.WEAPON_SKIS }, ItemIdentifiers.SKIS);
        this.registerSounds({ attackSound: Sound.WEAPON_BLACKJACK }, ItemIdentifiers.CRYSTAL_SCEPTRE, ItemIdentifiers.CORRUPTED_SCEPTRE);
        this.registerSounds({ attackSound: Sound.WEAPON_FLOWERS },
            ItemIdentifiers.ASSORTED_FLOWERS, ItemIdentifiers.RED_FLOWERS, ItemIdentifiers.BLUE_FLOWERS, ItemIdentifiers.YELLOW_FLOWERS,
            ItemIdentifiers.PURPLE_FLOWERS, ItemIdentifiers.ORANGE_FLOWERS, ItemIdentifiers.MIXED_FLOWERS, ItemIdentifiers.WHITE_FLOWERS,
            ItemIdentifiers.BLACK_FLOWERS, ItemIdentifiers.TROLLWEISS);
        this.registerSounds({ attackSoundByType: { slash: Sound.WEAPON_DHAROK_GREATAXE, crush: Sound.WEAPON_DHAROK_GREATAXE_CRUSH } },
            ItemIdentifiers.SOULREAPER_AXE, ItemIdentifiers.SOULREAPER_AXE_2, ItemIdentifiers.SOULREAPER_AXE_O_);
        this.registerSounds({ attackSoundByType: { slash: Sound.WEAPON_BRINE_SABRE_SLASH, stab: Sound.WEAPON_BRINE_SABRE_STAB } }, ItemIdentifiers.BRINE_SABRE);
        this.registerSounds({ attackSoundByType: { slash: Sound.WEAPON_GODSWORD } }, ItemIdentifiers.THE_DOGSWORD);
        this.registerSounds({ attackSoundByType: { slash: Sound.WEAPON_SICKLE_SLASH } },
            ItemIdentifiers.THUNDER_KHOPESH, ItemIdentifiers.IRON_SICKLE, ItemIdentifiers.SILVER_SICKLE, ItemIdentifiers.SILVER_SICKLE_B_,
            ItemIdentifiers.EMERALD_SICKLE_B_, ItemIdentifiers.ENCHANTED_EMERALD_SICKLE_B_, ItemIdentifiers.RUBY_SICKLE_B_,
            ItemIdentifiers.ENCHANTED_RUBY_SICKLE_B_, ItemIdentifiers.DIAMOND_SICKLE_B_, ItemIdentifiers.ENCHANTED_DIAMOND_SICKLE_B_,
            ItemIdentifiers.BLISTERWOOD_SICKLE, ItemIdentifiers.BLISTERWOOD_SICKLE_E_);
        this.registerSounds({ attackSoundByType: { slash: Sound.WEAPON_SULPHUR_BLADES } }, ItemIdentifiers.SULPHUR_BLADES);
        this.registerSounds({ attackSoundByType: { stab: Sound.WEAPON_SUNLIGHT_SPEAR } }, ItemIdentifiers.SUNLIGHT_SPEAR);
        // Wiki infobox speeds the cache params disagree with: the western banner 2 every 5
        // (cache resolves 6), and the royal sceptre every 4 (it has no cache speed, so it fell
        // back to its interface's 6).
        this.register({ itemIds: [ItemIdentifiers.WESTERN_BANNER_2], attackSpeed: 5 });
        this.register({ itemIds: [ItemIdentifiers.ROYAL_SCEPTRE], attackSpeed: 4 });
        this.add(WeaponInterfaces.BALLISTA, {
            rangedDefenceType: "heavy",
            attackSpeed: 7,
            attackDistance: 9,
            longRangeFightType: FightType.BALLISTA_LONGRANGE,
            hitDelays: [{ base: 2, distanceOffset: 1, divisor: 6 }],
            // RSProx capture (silvthrill_javelin_travel 3806, recording 4288): start 42,
            // end 44 + 3 a tile, angle 14, progress 120, heights 155 -> 177 (sent quarters).
            // The hit delay above is that arrival (ceil((44 + 3d) / 30)).
            projectiles: [{ delay: 42, lengthAdjustment: 2, stepMultiplier: 3, startHeight: 38.75, endHeight: 44.25, angle: 14, progress: 120 }],
            fireSound: Sound.SHOOT_BALLISTA,
        });
        this.add(WeaponInterfaces.DARK_BOW, {
            attackAnimation: 426,
            attackSpeed: 9,
            attackDistance: 10,
            longRangeFightType: FightType.LONGBOW_LONGRANGE,
            hitDelays: [STANDARD_HIT, { base: 1, distanceOffset: 2, divisor: 3 }],
            // Ordinary two-arrow shot, live rev 243 on 2026-12-07, distance 3: both arrows 163 -> 146,
            // angles 5 then 25, progress 11, ends 61 and 85. The archer hears darkbow_doublefire (3731).
            projectiles: [
                { delay: 41, lengthAdjustment: 5, stepMultiplier: 5, startHeight: 40.75, endHeight: 36.5, angle: 5, progress: 11 },
                { delay: 41, lengthAdjustment: 14, stepMultiplier: 10, startHeight: 40.75, endHeight: 36.5, angle: 25, progress: 11 },
            ],
            fireSound: Sound.DARK_BOW_DOUBLEFIRE,
            // rsprox 229/02760.txt:12022: one dark bow arrow plays darkbow_fire (3734) to the archer (Wiki sound list).
            singleFireSound: Sound.DARK_BOW_FIRE,
            // Against a player its area sound is at the victim, with none at the archer (rsprox 2510 tick 745).
            privateFireSound: true,
            ammoRequired: 2,
            doubleStartGraphic: true,
        });
        this.register({
            itemIds: CRYSTAL_BOW_ALL_WEAPON_IDS,
            attackAnimation: 426,
            attackSpeed: 5,
            attackDistance: 10,
            hitDelays: [STANDARD_HIT],
            projectiles: [DEFAULT_PROJECTILE],
            fireSound: Sound.SHOOT_CRYSTAL_BOW,
        });
        this.register({
            itemIds: BOW_OF_FAERDHINEN_IDS,
            attackAnimation: 426,
            attackSpeed: 5,
            hitDelays: [STANDARD_HIT],
            projectiles: [DEFAULT_PROJECTILE],
            fireSound: Sound.SHOOT_CRYSTAL_BOW,
        });
        this.register({
            itemIds: [ItemIdentifiers.TWISTED_BOW],
            attackAnimation: 426,
            hitDelays: [STANDARD_HIT],
            projectiles: [DEFAULT_PROJECTILE],
            fireSound: Sound.SHOOT_LONGBOW,
        });
        // Wiki: range 6, 8 on Longrange (cache param 13); speed from cache param 14 (5). Captures (rsprox): every
        // arrow flies as arrow_venator01_travel01 (2291) from arrow_venator01_launch01 (2289), at
        // starttime 31 and endtime 46 + 2 per tile, heights 39 -> 36, angle 255, progress 11, with
        // synth 6797. The hit lands on the tick the arrow does, floor(end / 30) - as the standard
        // table, 1 + floor((3 + d) / 6), does for its arrow's 46 + 5 per tile - so floor((23 + d) / 15):
        // 1 up to 6 tiles (captured: the NPC's hitsplat 2 ticks after the shot at 1-6 tiles), 2 beyond.
        this.register({
            itemIds: [ItemIdentifiers.VENATOR_BOW, ItemIdentifiers.VENATOR_BOW_UNCHARGED_],
            longRangeFightType: FightType.SHORTBOW_LONGRANGE,
            hitDelays: [{ base: 0, distanceOffset: 23, divisor: 15 }],
            projectiles: [{ delay: 31, lengthAdjustment: 15, stepMultiplier: 2, startHeight: 39, endHeight: 36.5, angle: 255, progress: 11 }],
            projectileId: 2291,
            launchGraphic: 2289,
            fireSound: Sound.VENATOR_BOW_SHOOT,
        });
        // Wiki (and cache params 13/14): attack range 10, speed 5; the range comes from the cache.
        this.register({
            itemIds: [ItemIdentifiers.SCORCHING_BOW],
            attackAnimation: 426,
            attackSpeed: 5,
            hitDelays: [STANDARD_HIT],
            projectiles: [DEFAULT_PROJECTILE],
            fireSound: Sound.SHOOT_LONGBOW,
        });
        this.register({
            itemIds: [21902],
            attackAnimation: 4230,
            npcAttackAnimation: 7552,
            attackSpeed: 6,
            longRangeFightType: FightType.CROSSBOW_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [CROSSBOW_PROJECTILE],
            fireSound: Sound.SHOOT_CROSSBOW,
            boltEffects: true,
        });
        // Wiki (Ascension crossbows): 3 ticks (cache param 14), range 6, 8 on Longrange. The shot alternates
        // tfa_human_ascension_crossbow_fire_left/right (15113/15115, _pvn 15114/15116); the plugin flips
        // sides, this is the left one. The bolt uses the ordinary crossbow heights (155 -> 146).
        this.register({
            itemIds: [ItemIdentifiers.ASCENSION_CROSSBOWS],
            attackAnimation: 15113,
            npcAttackAnimation: 15114,
            attackDistance: 6,
            longRangeFightType: FightType.CROSSBOW_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [CROSSBOW_PROJECTILE],
            fireSound: Sound.SHOOT_CROSSBOW,
            boltEffects: true,
            // Wiki (Ascension crossbows): the chance to trigger enchanted bolt effects is reduced by 50%.
            boltEffectChanceMultiplier: 0.5,
        });
        // Machetes, sickles and canes need no entry here: the cache gives the gem machetes 4
        // ticks and the rest 5, as the Wiki has them (docs/audits/weapons.md).

        // Wands (Wiki): the staff interface's styles at 4 ticks, a tick faster than staves; the cache has no speed for them.
        this.register({
            itemIds: [
                ItemIdentifiers.BEGINNER_WAND, ItemIdentifiers.BEGINNER_WAND_3, ItemIdentifiers.APPRENTICE_WAND,
                ItemIdentifiers.APPRENTICE_WAND_3, ItemIdentifiers.TEACHER_WAND, ItemIdentifiers.MASTER_WAND,
                ItemIdentifiers.MASTER_WAND_3, ItemIdentifiers._3RD_AGE_WAND, ItemIdentifiers.KODAI_WAND,
                ItemIdentifiers.KODAI_WAND_3, ItemIdentifiers.DRAGON_HUNTER_WAND,
            ],
            attackSpeed: 4,
            attackSound: Sound.WEAPON_UNARMED_PUNCH,
        });
        // Comp ogre bow and composite bows (Wiki): 5-tick standard, 4-tick rapid. Range from the cache: 5 for
        // the comp ogre bow, 12 for the composite bows, which the 10-tile limit cuts to 10.
        this.register({
            itemIds: [4827, 10280, 10282, 10284],
            attackAnimation: 426,
            attackSpeed: 5,
            longRangeFightType: FightType.SHORTBOW_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [DEFAULT_PROJECTILE],
            fireSound: Sound.SHOOT_LONGBOW,
        });
        // 3rd Age bow (Wiki): shortbow speed; its 9-tile range (10 on Longrange) is the cache's.
        this.register({
            itemIds: [ItemIdentifiers._3RD_AGE_BOW],
            attackAnimation: 426,
            attackSpeed: 4,
            longRangeFightType: FightType.SHORTBOW_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [DEFAULT_PROJECTILE],
            fireSound: Sound.SHOOT_LONGBOW,
        });
        // Chinchompas (Wiki): thrown, 3-tick medium fuse / 4-tick otherwise; the cache's 9-tile range (10 on the long fuse).
        const chinchompa = {
            rangedDefenceType: "heavy" as const,
            attackSpeed: 4,
            longRangeFightType: FightType.CHINCHOMPA_LONG_FUSE,
            hitDelays: [{ base: 1, distanceOffset: 0, divisor: 6 }],
            projectiles: [THROWN_PROJECTILE],
            fireSound: Sound.THROW_AXE,
        };
        // The others throw with their fight type's human_chinchompa_attack, but black
        // chinchompas have their own seq (human_chinchompa_attack_pvn).
        this.register({ itemIds: [ItemIdentifiers.CHINCHOMPA_2, ItemIdentifiers.RED_CHINCHOMPA_2], ...chinchompa });
        this.register({ itemIds: [ItemIdentifiers.BLACK_CHINCHOMPA], ...chinchompa, attackAnimation: 7618 });
        // Salamanders (Wiki): every style, flare included, reaches 1 tile; speed comes from the SALAMANDER interface.
        this.add(WeaponInterfaces.SALAMANDER, { attackDistance: 1 });
        // Nature's reprisal (Wiki, Raging Echoes): every style, melee included, reaches 7 tiles.
        this.add(WeaponInterfaces.TRIBRID, { attackDistance: 7 });
        // Wiki: Blisterwood stakes have 6-tile range (8 on Longrange), the cache's; the cache
        // capture records their NPC attack animation and projectile.
        this.register({
            itemIds: [ItemIdentifiers.BLISTERWOOD_STAKE],
            attackAnimation: 7617,
            npcAttackAnimation: 7617,
            longRangeFightType: FightType.DART_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [THROWN_PROJECTILE],
            fireSound: Sound.THROW_KNIFE, // rsprox 239/04288, 245 throws
        });
        // The Spine is thrown as the stake is, with the throwing knife's sound; its 4 tiles are the cache's
        // (rsprox 4288, tick 20966: sequence 7617, sound 2707, projectile 32/+5 a tile, 163 to 146).
        this.register({
            itemIds: [ItemIdentifiers.SPINE],
            attackAnimation: 7617,
            npcAttackAnimation: 7617,
            longRangeFightType: FightType.DART_LONGRANGE,
            hitDelays: [STANDARD_HIT],
            projectiles: [THROWN_PROJECTILE],
            fireSound: Sound.THROW_KNIFE,
        });
        // Wiki (Blackjack): 4-tick attack speed. The cache has no speed param for them, so the
        // blunt (warhammer) interface's 6 would apply.
        this.register({
            itemIds: [
                ItemIdentifiers.OAK_BLACKJACK, ItemIdentifiers.OAK_BLACKJACK_O_, ItemIdentifiers.OAK_BLACKJACK_D_,
                ItemIdentifiers.WILLOW_BLACKJACK, ItemIdentifiers.WILLOW_BLACKJACK_O_, ItemIdentifiers.WILLOW_BLACKJACK_D_,
                ItemIdentifiers.MAPLE_BLACKJACK, ItemIdentifiers.MAPLE_BLACKJACK_O_, ItemIdentifiers.MAPLE_BLACKJACK_D_,
            ],
            attackSpeed: 4,
            attackSound: Sound.WEAPON_BLACKJACK,
        });
        // The one documented exception to AGENTS rule 13 (and docs/audits/weapons.md section 4's "cache speeds"),
        // approved 2026-11-15: the cache gives the three mjolnirs 5 ticks (param 14), the Wiki 6 (Guthix,
        // Saradomin and Zamorak mjolnir, Combat Styles: "6 ticks (3.6s)"). The Wiki is followed.
        this.register({
            itemIds: [ItemIdentifiers.GUTHIX_MJOLNIR, ItemIdentifiers.SARADOMIN_MJOLNIR, ItemIdentifiers.ZAMORAK_MJOLNIR],
            attackSpeed: 6,
        });
        return true;
    })();
}
