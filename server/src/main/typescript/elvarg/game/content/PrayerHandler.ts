import { Dueling, DuelRule } from "./Duelling";
import { CombatType } from "./combat/CombatType";
import { applyPrayerDrainRateModifiers } from "./combat/EquipmentEffects";
import { Mobile } from "../entity/impl/Mobile";
import { NPC } from "../entity/impl/npc/NPC";
import { Player } from "../entity/impl/player/Player";
import { Skill } from "../model/Skill";
import { SkullType } from "../model/SkullType";
import { BonusManager } from "../model/equipment/BonusManager";
import { Sound } from "../Sound";
import { Sounds } from "../Sounds";
import { Misc } from "../../util/Misc";

/** Set by the Horn of Bran (plugins/minigames/tfa/Rewards.FracturedArchive.js). */
const ZEAL_UNLOCKED_ATTRIBUTE = "prayer:zeal-unlocked";
const RUN_OUT_MESSAGE = "You have run out of prayer points, you can recharge at an altar.";

export class PrayerHandler {

    private static readonly PRAYER_BY_CHILD = new Map<number, number>([
        [9, 0], [10, 1], [11, 2], [27, 3], [30, 4], [12, 5], [13, 6], [14, 7],
        [15, 8], [16, 9], [17, 10], [28, 11], [31, 12], [18, 13], [19, 14],
        [20, 15], [21, 16], [22, 17], [23, 18], [29, 19], [32, 20], [24, 21],
        [25, 22], [26, 23], [37, 24], [34, 25], [35, 26], [33, 27], [36, 28],
    ]);

    /** Varbit prayerbook: 1 draws the Ruinous Powers book (24 prayers in children 9-32), ids 30-53. */
    public static readonly PRAYERBOOK_VARBIT = 14826;
    /** Bitmask of lit Ruinous Powers prayers (prayer_allactive_ruinous). */
    public static readonly RUINOUS_ACTIVE_VARBIT = 14827;
    public static readonly RUINOUS_BOOK_ATTRIBUTE = "prayer:ruinous-book";
    /** When Metabolise was switched on (epoch ms): its food bonus waits 15 seconds (ours: wall-clock, not 25 ticks). */
    public static readonly METABOLISE_SINCE_ATTRIBUTE = "prayer:metabolise-since";
    public static readonly RUINOUS_FIRST = 30;
    public static readonly RUINOUS_COUNT = 24;

    public static ruinousBookOpen(player: Player): boolean {
        return player.getAttribute(this.RUINOUS_BOOK_ATTRIBUTE) === true;
    }

    /** Swaps prayer books (the Ruinous powers book's Swap): every prayer goes off, the client redraws the tab. */
    public static setRuinousBook(player: Player, open: boolean): void {
        this.deactivatePrayers(player, false);
        player.setAttribute(this.RUINOUS_BOOK_ATTRIBUTE, open);
        player.getPacketSender().sendVarbit(this.PRAYERBOOK_VARBIT, open ? 1 : 0);
        this.sendRuinousMask(player);
    }

    /** Re-sends the book varbits on login. */
    public static syncPrayerBook(player: Player): void {
        if (!this.ruinousBookOpen(player)) return;
        player.getPacketSender().sendVarbit(this.PRAYERBOOK_VARBIT, 1);
        this.sendRuinousMask(player);
    }

    public static sendRuinousMask(player: Player): void {
        let mask = 0;
        for (const pd of PrayerData.values()) {
            if (pd.ruinousBit >= 0 && player.getPrayerActive()[pd.prayerId]) mask |= 1 << pd.ruinousBit;
        }
        player.getPacketSender().sendVarbit(this.RUINOUS_ACTIVE_VARBIT, mask);
    }

    /** Lights or clears a prayer's glow: its own varbit, or its bit of the Ruinous Powers mask. */
    private static sendState(player: Player, pd: PrayerData, on: boolean): void {
        if (pd.ruinousBit >= 0) this.sendRuinousMask(player);
        else player.getPacketSender().sendVarbit(pd.configId, on ? 1 : 0);
    }

    public static prayerIdForChild(childId: number, player?: Player): number | null {
        if (player && this.ruinousBookOpen(player)) {
            const slot = childId - 9;
            return slot >= 0 && slot < this.RUINOUS_COUNT ? this.RUINOUS_FIRST + slot : null;
        }
        return this.PRAYER_BY_CHILD.get(childId) ?? null;
    }

    /**
     * The prayer book child (group 541) a click on `prayerId` uses, the inverse of
     * prayerIdForChild; null when the player's open book has no slot for it. Zeal sits in
     * Piety's slot.
     */
    public static childForPrayer(prayerId: number, player?: Player): number | null {
        if (player && this.ruinousBookOpen(player)) {
            const slot = prayerId - this.RUINOUS_FIRST;
            return slot >= 0 && slot < this.RUINOUS_COUNT ? 9 + slot : null;
        }
        const bookId = prayerId === this.ZEAL ? this.PIETY : prayerId;
        for (const [childId, id] of this.PRAYER_BY_CHILD) {
            if (id === bookId) return childId;
        }
        return null;
    }

    public static togglePrayer(player: Player, childId: number): boolean {
        let prayerId = this.prayerIdForChild(childId, player);
        if (prayerId === null) return false;
        if (prayerId < this.RUINOUS_FIRST) prayerId = this.bookPrayer(player, prayerId);
        if (player.getPrayerActive()[prayerId]) this.deactivatePrayer(player, prayerId);
        else this.activatePrayerPrayerId(player, prayerId);
        return true;
    }

    /**
     * The prayer a book slot stands for: Zeal takes Piety's place once unlocked (Wiki: Zeal), and
     * wherever the client draws it there without the unlock (cs2 10157/10194: a Last Man Standing
     * game treats every prayer as unlocked), which plugins answer with "prayer:zeal-replaces-piety"
     * { player, replaces }.
     */
    public static bookPrayer(player: Player, prayerId: number): number {
        return prayerId === this.PIETY && this.zealReplacesPiety(player) ? this.ZEAL : prayerId;
    }

    /** Set by reading the Deadeye / Mystic vigour prayer scrolls (plugins/skills/PrayerUnlocks.plugin.js). */
    public static readonly DEADEYE_UNLOCKED_ATTRIBUTE = "prayer:deadeye-unlocked";
    public static readonly MYSTIC_VIGOUR_UNLOCKED_ATTRIBUTE = "prayer:mystic-vigour-unlocked";
    /**
     * Set while a minigame hands the book out (Last Man Standing, a duel, PvP presets). Not saved:
     * PrayerUnlocks clears it when the bypass ends, and the client slot follows the unlock varbit.
     */
    public static readonly DEADEYE_BYPASS_ATTRIBUTE = "prayer:deadeye-bypass";
    public static readonly MYSTIC_VIGOUR_BYPASS_ATTRIBUTE = "prayer:mystic-vigour-bypass";

    /**
     * Wiki: Deadeye and Mystic Vigour replace Eagle Eye and Mystic Might in the book once learnt.
     * rsprox captures (recs 3273, 3276, 4068): the slot keeps Mystic Might's prayer_allactive bit,
     * varbit and sound, and prayer_mysticvigour follows prayer_mysticmight on and off.
     */
    private static get UPGRADES(): ReadonlyMap<number, { attribute: string; bypassAttribute: string; varbit: number; level: number; name: string }> {
        return PrayerHandler.upgrades ??= new Map([
            [PrayerHandler.EAGLE_EYE, { attribute: PrayerHandler.DEADEYE_UNLOCKED_ATTRIBUTE, bypassAttribute: PrayerHandler.DEADEYE_BYPASS_ATTRIBUTE, varbit: 16090, level: 62, name: "Deadeye" }],
            [PrayerHandler.MYSTIC_MIGHT, { attribute: PrayerHandler.MYSTIC_VIGOUR_UNLOCKED_ATTRIBUTE, bypassAttribute: PrayerHandler.MYSTIC_VIGOUR_BYPASS_ATTRIBUTE, varbit: 16091, level: 63, name: "Mystic Vigour" }],
        ]);
    }
    private static upgrades?: ReadonlyMap<number, { attribute: string; bypassAttribute: string; varbit: number; level: number; name: string }>;

    /** The upgrade a book slot stands for (the scroll, or a minigame that hands the book out), or null. */
    private static upgradeOf(character: Mobile, prayerId: number) {
        const upgrade = this.UPGRADES.get(prayerId);
        if (!upgrade || !character.isPlayer()) return null;
        const player = character.getAsPlayer();
        if (player.getAttribute(upgrade.attribute) === true) return upgrade;
        return player.getAttribute(upgrade.bypassAttribute) === true ? upgrade : null;
    }

    /** Deadeye is on: Eagle Eye's slot with the Deadeye prayer scroll read. */
    public static deadeyeActive(character: Mobile): boolean {
        return this.isActivated(character, this.EAGLE_EYE) && this.upgradeOf(character, this.EAGLE_EYE) !== null;
    }

    /** Mystic Vigour is on: Mystic Might's slot with the Mystic vigour prayer scroll read. */
    public static mysticVigourActive(character: Mobile): boolean {
        return this.isActivated(character, this.MYSTIC_MIGHT) && this.upgradeOf(character, this.MYSTIC_MIGHT) !== null;
    }

    /** Lights an upgrade's own varbit while its slot is on, and clears it when the upgrade goes away. */
    public static syncUpgrade(player: Player, prayerId: number): void {
        const spec = this.UPGRADES.get(prayerId);
        if (!spec || !this.isActivated(player, prayerId)) return;
        player.getPacketSender().sendVarbit(spec.varbit, this.upgradeOf(player, prayerId) !== null ? 1 : 0);
    }

    public static zealReplacesPiety(player: Player): boolean {
        if (player.getAttribute(ZEAL_UNLOCKED_ATTRIBUTE) === true) return true;
        const event = { player, replaces: false };
        require("../../plugins/PluginManager").PluginManager.emitCustomEvent("prayer:zeal-replaces-piety", event);
        return event.replaces === true;
    }

    public static THICK_SKIN = 0;
    public static BURST_OF_STRENGTH = 1;
    public static CLARITY_OF_THOUGHT = 2;
    public static SHARP_EYE = 3;
    public static MYSTIC_WILL = 4;
    public static ROCK_SKIN = 5;
    public static SUPERHUMAN_STRENGTH = 6;
    public static IMPROVED_REFLEXES = 7;
    public static RAPID_RESTORE = 8;
    public static RAPID_HEAL = 9;
    public static PROTECT_ITEM = 10;
    public static HAWK_EYE = 11;
    public static MYSTIC_LORE = 12;
    public static STEEL_SKIN = 13;
    public static ULTIMATE_STRENGTH = 14;
    public static INCREDIBLE_REFLEXES = 15;
    public static PROTECT_FROM_MAGIC = 16;
    public static PROTECT_FROM_MISSILES = 17;
    public static PROTECT_FROM_MELEE = 18;
    public static EAGLE_EYE = 19;
    public static MYSTIC_MIGHT = 20;
    public static RETRIBUTION = 21;
    public static REDEMPTION = 22;
    public static SMITE = 23;
    public static PRESERVE = 24;
    public static CHIVALRY = 25;
    public static PIETY = 26;
    public static RIGOUR = 27
    public static AUGURY = 28;
    public static ZEAL = 29;
    // Ruinous Powers, in the order the book draws them (child 9 + n).
    public static REJUVENATION = 30;
    public static ANCIENT_STRENGTH = 31;
    public static ANCIENT_SIGHT = 32;
    public static ANCIENT_WILL = 33;
    public static RUINOUS_PROTECT_ITEM = 34;
    public static RUINOUS_GRACE = 35;
    public static DAMPEN_MAGIC = 36;
    public static DAMPEN_RANGED = 37;
    public static DAMPEN_MELEE = 38;
    public static TRINITAS = 39;
    public static BERSERKER = 40;
    public static PURGE = 41;
    public static METABOLISE = 42;
    public static REBUKE = 43;
    public static VINDICATION = 44;
    public static DECIMATE = 45;
    public static ANNIHILATE = 46;
    public static VAPORISE = 47;
    public static FUMUS_VOW = 48;
    public static UMBRAS_VOW = 49;
    public static CRUORS_VOW = 50;
    public static GLACIES_VOW = 51;
    public static WRATH = 52;
    public static INTENSIFY = 53;
    /** Wiki: the stat prayers replace one another; Dampen/Purge/Rebuke/Vindication/Wrath are the overheads. */
    public static RUINOUS_COMBAT: number[] = [31, 32, 33, 39, 45, 46, 47];
    public static RUINOUS_OVERHEADS: number[] = [36, 37, 38, 41, 43, 44, 52];
    /** Wiki, on each Vow's page: only one Ancient Vow can be activated at a time. */
    public static RUINOUS_VOWS: number[] = [48, 49, 50, 51];
    public static DEFENCE_PRAYERS: number[] = [PrayerHandler.THICK_SKIN, PrayerHandler.ROCK_SKIN, PrayerHandler.STEEL_SKIN, PrayerHandler.CHIVALRY, PrayerHandler.PIETY, PrayerHandler.ZEAL, PrayerHandler.RIGOUR, PrayerHandler.AUGURY];
    public static STRENGTH_PRAYERS: number[] = [PrayerHandler.BURST_OF_STRENGTH, PrayerHandler.SUPERHUMAN_STRENGTH, PrayerHandler.ULTIMATE_STRENGTH, PrayerHandler.CHIVALRY, PrayerHandler.PIETY, PrayerHandler.ZEAL];
    public static ATTACK_PRAYERS: number[] = [PrayerHandler.CLARITY_OF_THOUGHT, PrayerHandler.IMPROVED_REFLEXES, PrayerHandler.INCREDIBLE_REFLEXES, PrayerHandler.CHIVALRY, PrayerHandler.PIETY, PrayerHandler.ZEAL];
    public static RANGED_PRAYERS: number[] = [PrayerHandler.SHARP_EYE, PrayerHandler.HAWK_EYE, PrayerHandler.EAGLE_EYE, PrayerHandler.RIGOUR];
    public static MAGIC_PRAYERS: number[] = [PrayerHandler.MYSTIC_WILL, PrayerHandler.MYSTIC_LORE, PrayerHandler.MYSTIC_MIGHT, PrayerHandler.AUGURY];
    public static OVERHEAD_PRAYERS: number[] = [PrayerHandler.PROTECT_FROM_MAGIC, PrayerHandler.PROTECT_FROM_MISSILES, PrayerHandler.PROTECT_FROM_MELEE, PrayerHandler.RETRIBUTION, PrayerHandler.REDEMPTION, PrayerHandler.SMITE];
    /** The protection prayers prayer-disables take away: the standard three and Ruinous Powers' Dampen. */
    public static PROTECTION_PRAYERS: number[] = [PrayerHandler.PROTECT_FROM_MAGIC, PrayerHandler.PROTECT_FROM_MISSILES, PrayerHandler.PROTECT_FROM_MELEE, PrayerHandler.DAMPEN_MAGIC, PrayerHandler.DAMPEN_RANGED, PrayerHandler.DAMPEN_MELEE];

    private static getActivationSound(prayerId: number): Sound | null {
        switch (prayerId) {
            case PrayerHandler.THICK_SKIN: return Sound.PRAYER_THICK_SKIN;
            case PrayerHandler.ANCIENT_STRENGTH:
            case PrayerHandler.BURST_OF_STRENGTH: return Sound.PRAYER_BURST_OF_STRENGTH;
            case PrayerHandler.CLARITY_OF_THOUGHT: return Sound.PRAYER_CLARITY_OF_THOUGHT;
            case PrayerHandler.ROCK_SKIN: return Sound.PRAYER_ROCK_SKIN;
            case PrayerHandler.SUPERHUMAN_STRENGTH: return Sound.PRAYER_SUPERHUMAN_STRENGTH;
            case PrayerHandler.TRINITAS:
            case PrayerHandler.IMPROVED_REFLEXES: return Sound.PRAYER_IMPROVED_REFLEXES;
            case PrayerHandler.RAPID_RESTORE: return Sound.PRAYER_RAPID_RESTORE;
            case PrayerHandler.REJUVENATION:
            case PrayerHandler.RAPID_HEAL: return Sound.PRAYER_RAPID_HEAL;
            case PrayerHandler.BERSERKER:
            case PrayerHandler.METABOLISE:
            case PrayerHandler.STEEL_SKIN: return Sound.PRAYER_STEEL_SKIN;
            case PrayerHandler.ULTIMATE_STRENGTH: return Sound.PRAYER_ULTIMATE_STRENGTH;
            case PrayerHandler.INCREDIBLE_REFLEXES: return Sound.PRAYER_INCREDIBLE_REFLEXES;
            case PrayerHandler.DAMPEN_MAGIC:
            case PrayerHandler.PROTECT_FROM_MAGIC: return Sound.PRAYER_PROTECT_MAGIC;
            case PrayerHandler.DAMPEN_RANGED:
            case PrayerHandler.PROTECT_FROM_MISSILES: return Sound.PRAYER_PROTECT_RANGE;
            case PrayerHandler.DAMPEN_MELEE:
            case PrayerHandler.PROTECT_FROM_MELEE: return Sound.PRAYER_PROTECT_MELEE;
            case PrayerHandler.SHARP_EYE:
            case PrayerHandler.UMBRAS_VOW:
            case PrayerHandler.RIGOUR: return Sound.PRAYER_SHARP_EYE;
            case PrayerHandler.MYSTIC_WILL:
            case PrayerHandler.ANNIHILATE:
            case PrayerHandler.GLACIES_VOW:
            case PrayerHandler.AUGURY: return Sound.PRAYER_MYSTIC_WILL;
            case PrayerHandler.RUINOUS_GRACE:
            case PrayerHandler.PROTECT_ITEM: return Sound.PRAYER_PROTECT_ITEM;
            case PrayerHandler.ANCIENT_SIGHT:
            case PrayerHandler.INTENSIFY:
            case PrayerHandler.HAWK_EYE: return Sound.PRAYER_HAWK_EYE;
            case PrayerHandler.ANCIENT_WILL:
            case PrayerHandler.REBUKE:
            case PrayerHandler.VAPORISE:
            case PrayerHandler.MYSTIC_LORE: return Sound.PRAYER_MYSTIC_LORE;
            case PrayerHandler.RUINOUS_PROTECT_ITEM:
            case PrayerHandler.VINDICATION:
            case PrayerHandler.EAGLE_EYE: return Sound.PRAYER_EAGLE_EYE;
            case PrayerHandler.MYSTIC_MIGHT: return Sound.PRAYER_MYSTIC_MIGHT;
            case PrayerHandler.WRATH:
            case PrayerHandler.RETRIBUTION: return Sound.PRAYER_RETRIBUTION;
            case PrayerHandler.FUMUS_VOW:
            case PrayerHandler.REDEMPTION: return Sound.PRAYER_REDEMPTION;
            case PrayerHandler.PURGE:
            case PrayerHandler.CRUORS_VOW:
            case PrayerHandler.SMITE: return Sound.PRAYER_SMITE;
            case PrayerHandler.PRESERVE: return Sound.PRAYER_RAPID_RESTORE;
            case PrayerHandler.DECIMATE:
            case PrayerHandler.CHIVALRY: return Sound.PRAYER_CHIVALRY;
            case PrayerHandler.PIETY: return Sound.PRAYER_PIETY;
            default: return null;
        }
    }

    public static getProtectingPrayer(type: CombatType): number {
        switch (type) {
            case CombatType.MELEE:
                return PrayerHandler.PROTECT_FROM_MELEE;
            case CombatType.MAGIC:
                return PrayerHandler.PROTECT_FROM_MAGIC;
            case CombatType.RANGED:
                return PrayerHandler.PROTECT_FROM_MISSILES;
            default:
                throw new Error("Invalid combat type: " + type);
        }
    }

    /** Protection from a combat type: the standard prayer or Ruinous Powers' Dampen. */
    public static isProtecting(c: Mobile, type: CombatType): boolean {
        const dampen = type === CombatType.MELEE ? this.DAMPEN_MELEE : type === CombatType.MAGIC ? this.DAMPEN_MAGIC : this.DAMPEN_RANGED;
        return this.isActivated(c, this.getProtectingPrayer(type)) || this.isActivated(c, dampen) === true;
    }

    /**
     * Trailblazer Reloaded's Dampen prayers (Wiki, before 21 January 2026's Deadman: Annihilation change): a
     * Dampen prayer on takes 10% more, rounded down, from the other two styles than it protects against.
     */
    public static dampenWeakness(c: Mobile, type: CombatType): boolean {
        const dampened = this.isActivated(c, this.DAMPEN_MAGIC) === true || this.isActivated(c, this.DAMPEN_RANGED) === true || this.isActivated(c, this.DAMPEN_MELEE) === true;
        return dampened && !this.isProtecting(c, type);
    }

    /**
     * Wiki: Ruinous Powers. A Ruinous prayer's boost as a percentage (100 = none) for one stat:
     * attack, strength, rangedAttack, rangedStrength, magicAttack; magicDamage is in tenths of a percent.
     */
    public static ruinousBoost(c: Mobile, stat: "attack" | "strength" | "rangedAttack" | "rangedStrength" | "magicAttack" | "magicDamage"): number {
        const on = (id: number) => this.isActivated(c, id) === true;
        const melee = stat === "attack" || stat === "strength";
        const ranged = stat === "rangedAttack" || stat === "rangedStrength";
        const attack = stat === "attack" || stat === "rangedAttack" || stat === "magicAttack";
        // Trailblazer Reloaded's values (Wiki, Changes 21 January 2026: Deadman: Annihilation raised the attack to 30%, and gave
        // Ancient Will and Trinitas their magic damage): Vaporise's 4% is the only one.
        if (stat === "magicDamage") return on(this.VAPORISE) ? 40 : 0;
        if (melee) {
            if (on(this.DECIMATE)) return attack ? 125 : 127;
            if (on(this.ANCIENT_STRENGTH)) return 120;
        } else if (ranged) {
            if (on(this.ANNIHILATE)) return attack ? 125 : 127;
            if (on(this.ANCIENT_SIGHT)) return 120;
        } else {
            if (on(this.VAPORISE)) return 125;
            if (on(this.ANCIENT_WILL)) return 120;
        }
        return on(this.TRINITAS) ? 115 : 100;
    }

    public static isActivated(c: Mobile, prayer: number): boolean {
        return c.getPrayerActive()[prayer];
    }

    public static activatePrayerPrayerId(character: Mobile, prayerId: number) {
        // Get the prayer data
        const pd = PrayerData.prayerData.get(prayerId);

        // Check if it's available
        if (!pd) {
            return;
        }

        // Check if we're already praying this prayer
        if (character.getPrayerActive()[prayerId]) {
            // If we are an npc, make sure our headicon
            // is up to speed
            if (character.isNpc()) {
                const npc = character.getAsNpc();
                if (pd.hint !== -1) {
                    const hintId = this.getHeadHint(character);
                    if (npc.getHeadIcon() !== hintId) {
                        npc.setHeadIcon(hintId);
                    }
                }
            }
            return;
        }

        // If we're a player, make sure we can use this prayer
        if (character.isPlayer()) {
            const player = character.getAsPlayer();
            if (player.getSkillManager().getCurrentLevel(Skill.PRAYER) <= 0) {
                // The client's own script (cs2 462) prints "You need to recharge your Prayer at an
                // altar." with its sound; live only sends the prayer's state back (100896 t3345).
                PrayerHandler.sendState(player, pd, false);
                return;
            }
            if (!PrayerHandler.canUse(player, pd, true)) {
                return;
            }
        }

        // Read before the prayers this one replaces go off: a swap is charged (docs/prayer-drain.md, "The free tick").
        const noneOn = !character.getPrayerActive().some(Boolean);
        switch (prayerId) {
            case PrayerHandler.THICK_SKIN:
            case PrayerHandler.ROCK_SKIN:
            case PrayerHandler.STEEL_SKIN:
                PrayerHandler.resetPrayersC(character, PrayerHandler.DEFENCE_PRAYERS, prayerId);
                break;
            case PrayerHandler.BURST_OF_STRENGTH:
            case PrayerHandler.SUPERHUMAN_STRENGTH:
            case PrayerHandler.ULTIMATE_STRENGTH:
                PrayerHandler.resetPrayersC(character, PrayerHandler.STRENGTH_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.RANGED_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.MAGIC_PRAYERS, prayerId);
                break;
            case PrayerHandler.CLARITY_OF_THOUGHT:
            case PrayerHandler.IMPROVED_REFLEXES:
            case PrayerHandler.INCREDIBLE_REFLEXES:
                PrayerHandler.resetPrayersC(character, PrayerHandler.ATTACK_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.RANGED_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.MAGIC_PRAYERS, prayerId);
                break;
            case PrayerHandler.SHARP_EYE:
            case PrayerHandler.HAWK_EYE:
            case PrayerHandler.EAGLE_EYE:
            case PrayerHandler.MYSTIC_WILL:
            case PrayerHandler.MYSTIC_LORE:
            case PrayerHandler.MYSTIC_MIGHT:
                PrayerHandler.resetPrayersC(character, PrayerHandler.STRENGTH_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.ATTACK_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.RANGED_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.MAGIC_PRAYERS, prayerId);
                break;
            case PrayerHandler.CHIVALRY:
            case PrayerHandler.PIETY:
            case PrayerHandler.ZEAL:
            case PrayerHandler.RIGOUR:
            case PrayerHandler.AUGURY:
                PrayerHandler.resetPrayersC(character, PrayerHandler.DEFENCE_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.STRENGTH_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.ATTACK_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.RANGED_PRAYERS, prayerId);
                PrayerHandler.resetPrayersC(character, PrayerHandler.MAGIC_PRAYERS, prayerId);
                break;
            case PrayerHandler.PROTECT_FROM_MAGIC:
            case PrayerHandler.PROTECT_FROM_MISSILES:
            case PrayerHandler.PROTECT_FROM_MELEE:
                PrayerHandler.resetPrayersC(character, PrayerHandler.OVERHEAD_PRAYERS, prayerId);
                break;
            case PrayerHandler.RETRIBUTION:
            case PrayerHandler.REDEMPTION:
            case PrayerHandler.SMITE:
                PrayerHandler.resetPrayersC(character, PrayerHandler.OVERHEAD_PRAYERS, prayerId);
                break;
            case PrayerHandler.DAMPEN_MAGIC:
            case PrayerHandler.DAMPEN_RANGED:
            case PrayerHandler.DAMPEN_MELEE:
            case PrayerHandler.PURGE:
            case PrayerHandler.REBUKE:
            case PrayerHandler.VINDICATION:
            case PrayerHandler.WRATH:
                PrayerHandler.resetPrayersC(character, PrayerHandler.RUINOUS_OVERHEADS, prayerId);
                break;
            case PrayerHandler.FUMUS_VOW:
            case PrayerHandler.UMBRAS_VOW:
            case PrayerHandler.CRUORS_VOW:
            case PrayerHandler.GLACIES_VOW:
                PrayerHandler.resetPrayersC(character, PrayerHandler.RUINOUS_VOWS, prayerId);
                break;
            case PrayerHandler.ANCIENT_STRENGTH:
            case PrayerHandler.ANCIENT_SIGHT:
            case PrayerHandler.ANCIENT_WILL:
            case PrayerHandler.TRINITAS:
            case PrayerHandler.DECIMATE:
            case PrayerHandler.ANNIHILATE:
            case PrayerHandler.VAPORISE:
                PrayerHandler.resetPrayersC(character, PrayerHandler.RUINOUS_COMBAT, prayerId);
                break;
        }
        character.setPrayerActive(prayerId, true);
        if (prayerId === PrayerHandler.METABOLISE) character.setAttribute(PrayerHandler.METABOLISE_SINCE_ATTRIBUTE, Date.now());


        if (character.isPlayer()) {
            const player = character.getAsPlayer();
            PrayerHandler.sendState(player, pd, true);
            const upgrade = PrayerHandler.upgradeOf(player, prayerId);
            if (upgrade) player.getPacketSender().sendVarbit(upgrade.varbit, 1);
            const activationSound = PrayerHandler.getActivationSound(prayerId);
            if (activationSound != null) {
                Sounds.sendSound(player, activationSound);
            }
            PrayerHandler.startDrain(player);
            if (noneOn) player.markFreePrayerTick();
            player.notePrayerSwitched(prayerId, true);
            // Loaded lazily, as in canUse: PluginManager imports Player.
            require("../../plugins/PluginManager").PluginManager.emitCustomEvent("prayer:activated", { player, prayerId });
            if (pd.hint !== -1) {
                const hintId = PrayerHandler.getHeadHint(character);
                player.getAppearance().setHeadHint(hintId);
            }

        } else if (character.isNpc()) {
            const npc = character.getAsNpc();
            if (pd.hint !== -1) {
                const hintId = PrayerHandler.getHeadHint(character);
                if (npc.getHeadIcon() !== hintId) {
                    npc.setHeadIcon(hintId);
                }
            }
        }
    }

    /** A refusal in the chatbox's messagebox ("<col=000080>Redemption</col> is currently disabled here."). */
    private static messageBox(player: Player, text: string): void {
        const { DialogueChainBuilder } = require("../model/dialogues/builders/DialogueChainBuilder");
        const { StatementDialogue } = require("../model/dialogues/entries/impl/StatementDialogue");
        const builder = new DialogueChainBuilder();
        builder.add(new StatementDialogue(0, text));
        player.getDialogueManager().startDialogues(builder);
    }

    /**
     * A prayer clicked below its Prayer level, as a messagebox: rsprox 228/02246 (Prayer 70) for
     * Rigour and Augury, both already learnt. The same template is used for every prayer.
     */
    public static levelRefusal(level: number, name: string): string {
        return `You need a <col=000080>Prayer</col> level of ${level} to use <col=000080>${name}</col>.`;
    }

    public static canUse(player: Player, prayer: PrayerData, msg: boolean): boolean {
        // Loaded lazily: PluginManager imports Player, and QuickPrayers -> PrayerHandler -> Player
        // is already a cycle at module load.
        const { PluginManager } = require("../../plugins/PluginManager");
        const disabled = PluginManager.emitPrayerDisabled(player, prayer);
        if (disabled !== null) {
            if (msg) {
                PrayerHandler.sendState(player, prayer, false);
                if (disabled.messageBox) PrayerHandler.messageBox(player, disabled.message);
                else player.sendMessage(disabled.message);
            }
            return false;
        }
        // Wiki: Deadeye needs 62 Prayer and Mystic Vigour 63 where their slot shows them. The
        // refusal names that prayer. Checking Eagle Eye's 44 first told a player under 44 that
        // the Deadeye slot was Eagle Eye.
        const upgrade = PrayerHandler.upgradeOf(player, prayer.prayerId);
        const requiredLevel = upgrade ? upgrade.level : prayer.requirement;
        const requiredName = upgrade ? upgrade.name : prayer.getPrayerName();
        if (player.getSkillManager().getMaxLevel(Skill.PRAYER) < requiredLevel) {
            if (msg) {
                PrayerHandler.sendState(player, prayer, false);
                PrayerHandler.messageBox(player, PrayerHandler.levelRefusal(requiredLevel, requiredName));
            }
            return false;
        }
        const defenceLevel = prayer === PrayerData.CHIVALRY ? 65
            : prayer === PrayerData.PIETY || prayer === PrayerData.RIGOUR || prayer === PrayerData.AUGURY ? 70
            : 0;
        // `prayer:defence-level` { player, prayer, waived }: a game mode may drop the requirement (Deadman).
        const waiver = { player, prayer: prayer.getPrayerName(), waived: false };
        if (defenceLevel > 0 && player.getSkillManager().getMaxLevel(Skill.DEFENCE) < defenceLevel) {
            require("../../plugins/PluginManager").PluginManager.emitCustomEvent("prayer:defence-level", waiver);
        }
        if (defenceLevel > 0 && !waiver.waived && player.getSkillManager().getMaxLevel(Skill.DEFENCE) < defenceLevel) {
            if (msg) {
                PrayerHandler.sendState(player, prayer, false);
                player.sendMessage(`You need a Defence level of at least ${defenceLevel} to use ${prayer.getPrayerName()}.`);
            }
            return false;
        }
        if (prayer === PrayerData.PROTECT_ITEM || prayer === PrayerData.RUINOUS_PROTECT_ITEM) {
            if (player.isSkulled() && player.getSkullType() === SkullType.RED_SKULL) {
                if (msg) {
                    PrayerHandler.sendState(player, prayer, false);
                    // DialogueManager.sendStatement(player, "You cannot use the Protect Item prayer with a red skull!");
                }
                return false;
            }
        }
        if (!player.getCombat().getPrayerBlockTimer().finished()) {
            if (PrayerHandler.PROTECTION_PRAYERS.includes(prayer.prayerId)) {
                if (msg) {
                    PrayerHandler.sendState(player, prayer, false);
                    player.sendMessage("You have been disabled and can no longer use protection prayers.");
                }
                return false;
            }
        }

        // Duel, disabled prayer?
        if (player.getDueling().inDuel() && player.getDueling().getRules()[DuelRule.NO_PRAYER.getButtonId()]) {
            if (msg) {
                //   DialogueManager.sendStatement(player, "Prayer has been disabled in this duel!");
                PrayerHandler.sendState(player, prayer, false);
            }
            return false;
        }
        return true;
    }

    /** Metabolise (Wiki): once on for 15 seconds, food's action delay is one tick shorter. */
    public static metabolising(c: Mobile): boolean {
        return typeof c.getPrayerActive === "function" && PrayerHandler.isActivated(c, PrayerHandler.METABOLISE) === true
            && Date.now() - Number(c.getAttribute(PrayerHandler.METABOLISE_SINCE_ATTRIBUTE) ?? Date.now()) >= 15000;
    }

    public static deactivatePrayer(c: Mobile, prayerId: number, audible = true): void {
        if (!c.getPrayerActive()[prayerId]) {
            return;
        }
        const pd = PrayerData.prayerData.get(prayerId);
        c.getPrayerActive()[prayerId] = false;
        if (c.isPlayer()) {
            const player = c.getAsPlayer();
            PrayerHandler.sendState(player, pd, false);
            const upgrade = this.upgradeOf(player, prayerId);
            if (upgrade) player.getPacketSender().sendVarbit(upgrade.varbit, 0);
            if (audible) Sounds.sendSound(player, Sound.PRAYER_TURN_OFF);
            player.notePrayerSwitched(prayerId, false);
            if (pd.hint !== -1) {
                const hintId = this.getHeadHint(c);
                player.getAppearance().setHeadHint(hintId);
            }

            player.getQuickPrayers().checkActive();
            BonusManager.update(player);
        } else if (c.isNpc()) {
            if (pd.hint !== -1) {
                const hintId = this.getHeadHint(c);
                if (c.getAsNpc().getHeadIcon() !== hintId) {
                    c.getAsNpc().setHeadIcon(hintId);
                }
            }
        }
    }

    public static deactivatePrayers(character: Mobile, audible = true): void {
        for (let i = 0; i < character.getPrayerActive().length; i++) {
            this.deactivatePrayer(character, i, audible);
        }
        if (character.isPlayer()) {
            character.getAsPlayer().getQuickPrayers().setEnabled(false);
            character.getAsPlayer().getPacketSender().sendQuickPrayersState(false);
        } else if (character.isNpc()) {
            if (character.getAsNpc().getHeadIcon() !== -1) {
                character.getAsNpc().setHeadIcon(-1);
            }
        }
    }

    public static resetAll(player: Player): void {
        for (let i = 0; i < player.getPrayerActive().length; i++) {
            const pd = PrayerData.prayerData.get(i);
            if (!pd) continue;
            player.getPrayerActive()[i] = false;
            PrayerHandler.sendState(player, pd, false);
            const upgrade = this.upgradeOf(player, i);
            if (upgrade) player.getPacketSender().sendVarbit(upgrade.varbit, 0);
            if (pd.hint !== -1) {
                const hintId = this.getHeadHint(player);
                player.getAppearance().setHeadHint(hintId);
            }
        }
        player.getQuickPrayers().setEnabled(false);
        player.getPacketSender().sendQuickPrayersState(false);
    }

    public static getHeadHint(character: Mobile): number {
        const prayers = character.getPrayerActive();
        if (prayers[PrayerHandler.PROTECT_FROM_MELEE]) {
            return 0;
        }
        if (prayers[PrayerHandler.PROTECT_FROM_MISSILES]) {
            return 1;
        }
        if (prayers[PrayerHandler.PROTECT_FROM_MAGIC]) {
            return 2;
        }
        if (prayers[PrayerHandler.RETRIBUTION]) {
            return 3;
        }
        if (prayers[PrayerHandler.SMITE]) {
            return 4;
        }
        if (prayers[PrayerHandler.REDEMPTION]) {
            return 5;
        }
        // Ruinous Powers overheads: frames 10, 12-14 and 19-21 of the cache's headicons_prayer (the sprite has 24; 15-17 are the
        // pre-release two-style Dampen art, 22-23 are empty purple discs). Read from the sprite archive, no recording of the book exists.
        if (prayers[PrayerHandler.DAMPEN_MELEE]) return 12;
        if (prayers[PrayerHandler.DAMPEN_RANGED]) return 13;
        if (prayers[PrayerHandler.DAMPEN_MAGIC]) return 14;
        if (prayers[PrayerHandler.PURGE]) return 20;
        if (prayers[PrayerHandler.REBUKE]) return 19;
        if (prayers[PrayerHandler.VINDICATION]) return 21;
        if (prayers[PrayerHandler.WRATH]) return 10;
        return -1;
    }

    public static startDrain(player: Player) {
        if (player.isDrainingPrayer()) {
            return;
        }
        player.setDrainingPrayer(true);
    }

    public static processDrain(player: Player) {
        if (!player.isDrainingPrayer()) {
            return;
        }

        const points = player.getSkillManager().getCurrentLevel(Skill.PRAYER);
        if (points > 0) {
            player.setPrayerRunOutDeferred(false);
        }

        // Prayers switched on from none work at once but are charged from the next
        // tick on, which is what makes 1-tick flicking free. One switched on beside
        // others, or in place of one, is charged with them on its own tick.
        const freeTick = player.consumeFreePrayerTick();

        // Recordings 1764, 1852, 4152: Prayer shows 0 on one tick and every prayer
        // is switched off, with this message, on the next. After a Redemption heal the
        // others first wait for the drain counter to fill (docs/prayer-drain.md). A prayer
        // switched on this tick doesn't keep them on: points smited to 0 that tick still
        // switch every prayer off, so a death that tick takes Protect Item and Retribution
        // with them (Wiki: Smite 15365443, Changes, 12 January 2017).
        if (points <= 0 && !player.isPrayerRunOutDeferred()) {
            // Raw3167: shutdown one tick after zero, with one depletion sound, not one off sound per prayer.
            if (player.getPrayerActive().some(Boolean)) {
                PrayerHandler.deactivatePrayers(player, false);
                Sounds.sendSound(player, Sound.PRAYER_DEPLETED);
                player.sendMessage(RUN_OUT_MESSAGE);
            }
            PrayerHandler.stopDrain(player);
            return;
        }
        if (freeTick) {
            return;
        }

        let drainEffect = 0;
        let pointDrain = Number(player.getPrayerPointDrain());
        if (!Number.isFinite(pointDrain) || pointDrain < 0) {
            pointDrain = 0;
        }

        for (let i = 0; i < player.getPrayerActive().length; i++) {
            if (!player.getPrayerActive()[i]) {
                continue;
            }
            const pd = PrayerData.prayerData.get(i);
            if (!pd) {
                continue;
            }
            // Wiki: Prayer. Each tick the active prayers' drain effects are added
            // to a counter; a point goes each time it reaches 60 + 2 * prayer bonus.
            drainEffect += pd.drainEffect;
        }

        if (player.getHitpoints() <= 0 || drainEffect <= 0) {
            PrayerHandler.stopDrain(player);
            return;
        }

        const bonus = player.getBonusManager().getOtherBonus()[BonusManager.PRAYER];
        const drainResistance = Math.max(1, 60 + (bonus * 2));

        // Plugins may slow the drain (a league fragment); the counter keeps any fraction.
        pointDrain += applyPrayerDrainRateModifiers(player, drainEffect);
        // A modified rate is fractional (20.4) and sums with float error; the epsilon keeps 100 x 20.4 at 2,040.
        const drainTreshold = Math.floor(pointDrain / drainResistance + 1e-9);
        if (drainTreshold >= 1) {
            if (points > 0) {
                player.getSkillManager().setCurrentLevel(Skill.PRAYER, Math.max(0, points - drainTreshold), true);
            }
            player.setPrayerRunOutDeferred(false);
            pointDrain -= drainTreshold * drainResistance;
            if (pointDrain < 0) {
                pointDrain = 0;
            }
        }

        player.setPrayerPointDrain(pointDrain);
    }

    private static stopDrain(player: Player) {
        player.setPrayerPointDrain(0);
        player.setPrayerRunOutDeferred(false);
        player.setDrainingPrayer(false);
    }



    public static resetPrayersC(c: Mobile, prayers: number[], prayerID: number): void {
        for (let i = 0; i < prayers.length; i++) {
            if (prayers[i] != prayerID)
                this.deactivatePrayer(c, prayers[i], false);
        }
    }

    /**
     * Resets prayers in the array
     *
     * @param player
     * @param prayers
     */
    public static resetPrayers(player: Player, prayers: number[]): void {
        for (let i = 0; i < prayers.length; i++) {
            PrayerHandler.deactivatePrayer(player, prayers[i]);
        }
    }

    /**
     * Checks if action button ID is a prayer button.
     *
     * @param buttonId action button being hit.
     */
    public static isButton(actionButtonID: number): boolean {
        return PrayerData.actionButton.has(actionButtonID);
    }
}



export class PrayerData {

    public static readonly THICK_SKIN = new PrayerData(1, 1, 5609, 4104);
    public static readonly BURST_OF_STRENGTH =  new PrayerData(4, 1, 5610, 4105);
    public static readonly CLARITY_OF_THOUGHT = new PrayerData(7, 1, 5611, 4106);
    public static readonly SHARP_EYE = new PrayerData(8, 1, 19812, 4122);
    public static readonly MYSTIC_WILL = new PrayerData(9, 1, 19814, 4123);
    public static readonly ROCK_SKIN = new PrayerData (10, 6, 5612, 4107);
    public static readonly SUPERHUMAN_STRENGTH = new PrayerData (13, 6, 5613, 4108);
    public static readonly IMPROVED_REFLEXES = new PrayerData (16, 6, 5614, 4109);
    public static readonly RAPID_RESTORE = new PrayerData (19, 1, 5615, 4110);
    public static readonly RAPID_HEAL = new PrayerData (22, 2, 5616, 4111);
    public static readonly PROTECT_ITEM = new PrayerData (25, 2, 5617, 4112);
    public static readonly HAWK_EYE = new PrayerData (26, 6, 19816, 4124);
    public static readonly MYSTIC_LORE = new PrayerData (27, 6, 19818, 4125);
    public static readonly STEEL_SKIN = new PrayerData (28, 12, 5618, 4113);
    public static readonly ULTIMATE_STRENGTH = new PrayerData (31, 12, 5619, 4114);
    public static readonly INCREDIBLE_REFLEXES = new PrayerData (34, 12, 5620, 4115);
    public static readonly PROTECT_FROM_MAGIC = new PrayerData (37, 12, 5621, 4116, [2]);
    public static readonly PROTECT_FROM_MISSILES = new PrayerData (40, 12, 5622, 4117, [1]);
    public static readonly PROTECT_FROM_MELEE = new PrayerData (43, 12, 5623, 4118, [0]);
    public static readonly EAGLE_EYE = new PrayerData(44, 12, 19821, 4126);
    public static readonly MYSTIC_MIGHT = new PrayerData (45, 12, 19823, 4127);
    public static readonly RETRIBUTION = new PrayerData (46, 3, 683, 4119, [4]);
    public static readonly REDEMPTION = new PrayerData (49, 6, 684, 4120, [5]);
    public static readonly SMITE = new PrayerData (52, 18, 685, 4121, [6]);
    public static readonly PRESERVE = new PrayerData (55, 2, 28001, 5466);
    public static readonly CHIVALRY = new PrayerData (60, 12, 19825, 4128);
    public static readonly PIETY = new PrayerData (70, 24, 19827, 4129);
    public static readonly RIGOUR = new PrayerData (74, 24, 28004, 5464);
    public static readonly AUGURY = new PrayerData (77, 24, 28007, 5465);
    // Wiki: Zeal. Drain 40 points a minute, as Piety (drain effect 24). Varbit prayer_zeal; no button of its own.
    public static readonly ZEAL = new PrayerData (84, 24, -1, 16577);

    // Wiki: Ruinous Powers. Glow is a bit of varbit 14827 (ruinousBit), so no config id. The overheads' hint is their
    // headicons_prayer frame (a flag here; getHeadHint draws it).
    public static readonly REJUVENATION = new PrayerData(60, 4, -1, -1, [], 11, "Rejuvenation");
    public static readonly ANCIENT_STRENGTH = new PrayerData(61, 18, -1, -1, [], 0, "Ancient Strength");
    public static readonly ANCIENT_SIGHT = new PrayerData(62, 18, -1, -1, [], 1, "Ancient Sight");
    public static readonly ANCIENT_WILL = new PrayerData(63, 18, -1, -1, [], 2, "Ancient Will");
    public static readonly RUINOUS_PROTECT_ITEM = new PrayerData(65, 18, -1, -1, [], 23, "Protect Item");
    public static readonly RUINOUS_GRACE = new PrayerData(66, 1, -1, -1, [], 12, "Ruinous Grace");
    public static readonly DAMPEN_MAGIC = new PrayerData(67, 14, -1, -1, [14], 9, "Dampen Magic");
    public static readonly DAMPEN_RANGED = new PrayerData(69, 14, -1, -1, [13], 8, "Dampen Ranged");
    public static readonly DAMPEN_MELEE = new PrayerData(71, 14, -1, -1, [12], 7, "Dampen Melee");
    public static readonly TRINITAS = new PrayerData(72, 22, -1, -1, [], 3, "Trinitas");
    public static readonly BERSERKER = new PrayerData(74, 2, -1, -1, [], 15, "Berserker");
    public static readonly PURGE = new PrayerData(75, 18, -1, -1, [20], 10, "Purge");
    public static readonly METABOLISE = new PrayerData(77, 12, -1, -1, [], 14, "Metabolise");
    public static readonly REBUKE = new PrayerData(78, 12, -1, -1, [19], 21, "Rebuke");
    public static readonly VINDICATION = new PrayerData(80, 9, -1, -1, [21], 22, "Vindication");
    public static readonly DECIMATE = new PrayerData(82, 28, -1, -1, [], 4, "Decimate");
    public static readonly ANNIHILATE = new PrayerData(84, 28, -1, -1, [], 5, "Annihilate");
    public static readonly VAPORISE = new PrayerData(86, 28, -1, -1, [], 6, "Vaporise");
    public static readonly FUMUS_VOW = new PrayerData(87, 14, -1, -1, [], 16, "Fumus' Vow");
    public static readonly UMBRAS_VOW = new PrayerData(88, 14, -1, -1, [], 18, "Umbra's Vow");
    public static readonly CRUORS_VOW = new PrayerData(89, 14, -1, -1, [], 17, "Cruor's Vow");
    public static readonly GLACIES_VOW = new PrayerData(90, 14, -1, -1, [], 19, "Glacies' Vow");
    public static readonly WRATH = new PrayerData(91, 3, -1, -1, [10], 13, "Wrath");
    public static readonly INTENSIFY = new PrayerData(92, 28, -1, -1, [], 20, "Intensify");

    /**
       * Contains the PrayerData with their corresponding prayerId.
       */
    // TODO - Populate prayerData map
    public static prayerData: Map<number, PrayerData> = new Map<number, PrayerData>();
    /**
     * Contains the PrayerData with their corresponding buttonId.
     */
    public static actionButton: Map<number, PrayerData> = new Map<number, PrayerData>();
    private static initialized = false;

    /**
     * The prayer's level requirement for player to be able to activate it.
     */
    public requirement: number;
    /**
     * The prayer's action button id in prayer tab.
     */
    private buttonId: number;
    /**
     * The prayer's config id to switch their glow on/off by sending the sendConfig
     * packet.
     */
    public configId: number;
    /**
     * Added to the player's prayer drain counter every tick the prayer is on
     * (Wiki: Prayer, "Drain effect").
     */
    public drainEffect: number;
    /**
     * The prayer's head icon hint index.
     */
    public hint: number = -1;
    public prayerId: number = -1;
    /**
     * The prayer's formatted name.
     */
    private name: string;

    /** Bit of the Ruinous Powers mask (varbit 14827), or -1 for a standard prayer. */
    public ruinousBit = -1;

    constructor(requirement: number, drainEffect: number, buttonId: number, configId: number, hint: number[] = [], ruinousBit = -1, name?: string) {
        this.ruinousBit = ruinousBit;
        if (name) this.name = name;
        this.requirement = requirement;
        this.drainEffect = drainEffect;
        this.buttonId = buttonId;
        this.configId = configId;
        if (hint && hint.length > 0)
            this.hint = hint[0];
    }

    /**
     * Gets the prayer's formatted name.
     *
     * @return The prayer's name
     */
    public getPrayerName(): string {
        return this.name;
    }

    public static *values(): Iterable<PrayerData> {
        yield PrayerData.THICK_SKIN;
        yield PrayerData.BURST_OF_STRENGTH;
        yield PrayerData.CLARITY_OF_THOUGHT
        yield PrayerData.SHARP_EYE
        yield PrayerData.MYSTIC_WILL
        yield PrayerData.ROCK_SKIN
        yield PrayerData.SUPERHUMAN_STRENGTH
        yield PrayerData.IMPROVED_REFLEXES
        yield PrayerData.RAPID_RESTORE
        yield PrayerData.RAPID_HEAL
        yield PrayerData.PROTECT_ITEM
        yield PrayerData.HAWK_EYE
        yield PrayerData.MYSTIC_LORE
        yield PrayerData.STEEL_SKIN
        yield PrayerData.ULTIMATE_STRENGTH
        yield PrayerData.INCREDIBLE_REFLEXES
        yield PrayerData.PROTECT_FROM_MAGIC
        yield PrayerData.PROTECT_FROM_MISSILES
        yield PrayerData.PROTECT_FROM_MELEE
        yield PrayerData.EAGLE_EYE
        yield PrayerData.MYSTIC_MIGHT
        yield PrayerData.RETRIBUTION
        yield PrayerData.REDEMPTION
        yield PrayerData.SMITE
        yield PrayerData.PRESERVE
        yield PrayerData.CHIVALRY
        yield PrayerData.PIETY
        yield PrayerData.RIGOUR
        yield PrayerData.AUGURY
        yield PrayerData.ZEAL
        for (const [key, pd] of Object.entries(PrayerData)) if (pd instanceof PrayerData && pd.ruinousBit >= 0) yield pd;
      }

    public static initializeMaps(): void {
        if (this.initialized) {
            return;
        }
        let prayerId = 0;
        for (const [name, pd] of Object.entries(PrayerData)) {
            if (!(pd instanceof PrayerData)) continue;
            pd.name ??= Misc.capitalizeWords(name.toLowerCase().replace(/_/g, " ")).replace(" Of ", " of ").replace(" From ", " from ");
            pd.prayerId = prayerId;
            this.prayerData.set(prayerId, pd);
            if (pd.buttonId !== -1) this.actionButton.set(pd.buttonId, pd);
            prayerId++;
        }
        this.initialized = true;
    }

}

PrayerData.initializeMaps();
