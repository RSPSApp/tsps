import { Player } from "../../../entity/impl/player/Player";
import { MagicSpellbook } from "../../../model/MagicSpellbook";
import { ItemAliases } from "../../../model/ItemAliases";
import { ItemIdentifiers } from "../../../../util/ItemIdentifiers";
import { FightStyle } from "../FightStyle";
import { COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE, FightType } from "../FightType";
import { CombatSpell } from "./CombatSpell";
import { CombatSpells } from "./CombatSpells";
import { Barrows } from "../Barrows";
import { CacheDefinitions } from "../../../cache/CacheDefinitions";
import { lazyRequire } from "../../../../util/LazyRequire";

const getBonusManager = lazyRequire(() => require("../../../model/equipment/BonusManager").BonusManager as typeof import("../../../model/equipment/BonusManager").BonusManager);
const getWeaponInterfaceManager = lazyRequire(() => require("../WeaponInterfaceManager").WeaponInterfaceManager as typeof import("../WeaponInterfaceManager").WeaponInterfaceManager);

export class Autocasting {
    private static readonly COMBAT_INTERFACE = 593;
    /**
     * Varp 43 (com_mode) is 0-3 for the weapon's styles and 4 while a spell is autocast (rsprox
     * captures: choosing a spell sets it to 4, and choosing a style clears autocast and sets 0-3).
     */
    private static readonly COM_MODE_VARP = 43;
    private static readonly COM_MODE_AUTOCAST = 4;
    /**
     * Which autocast button opened the selector: the shield one (593:23) casts defensively, the plain one (593:28)
     * doesn't. The pick reads this rather than the weapon's fight style, because an equipment change in between
     * rewrites that style to the setting's own variant (WeaponInterfaceManager.assign).
     */
    public static readonly SELECTOR_DEFENSIVE_ATTRIBUTE = "combat:autocast-selector-defensive";
    /**
     * Varp autocast_spell_obj holds the autocast spell's obj (enum_1986: autocast_spell index -> spell obj), -1 with
     * none (rsprox_transcripts/231/00390.txt: -1 at login, 3321 (75_fire_wave) with autocast_spell 16, back to -1).
     */
    private static readonly AUTOCAST_SPELL_OBJ_VARP = "autocast_spell_obj";
    private static readonly AUTOCAST_SPELL_OBJ_ENUM = 1986;
    private static readonly AUTOCAST_INTERFACE = 201;
    private static readonly AUTOCAST_CONTAINER = 1;

    public static readonly ANCIENT_SPELL_AUTOCAST_STAFFS = new Set<number>([
        ItemIdentifiers.KODAI_WAND, ItemIdentifiers.MASTER_WAND, ItemIdentifiers.ANCIENT_STAFF,
        ItemIdentifiers.NIGHTMARE_STAFF, ItemIdentifiers.VOLATILE_NIGHTMARE_STAFF,
        ItemIdentifiers.VOLATILE_NIGHTMARE_STAFF_DEADMAN_,
        ItemIdentifiers.ELDRITCH_NIGHTMARE_STAFF,
        ItemIdentifiers.ZURIELS_STAFF, ItemIdentifiers.ZURIELS_STAFF_BH_,
        // Wiki (Corrupted Volatile Nightmare staff): the corrupted copy too.
        29602,
        // Wiki (Blue Moon spear, Autocast): it autocasts Ancient Magicks.
        ItemIdentifiers.BLUE_MOON_SPEAR, 29849,
        // Wiki (Shadowflame quadrant): it autocasts spells from all spellbooks.
        ItemIdentifiers.SHADOWFLAME_QUADRANT,
        // Wiki (Autocast; each weapon's page): Thammaron's and the accursed sceptre's autocasting (a) versions, also
        // without ether (au), and the Dragon hunter wand.
        ItemIdentifiers.THAMMARONS_SCEPTRE_A_, ItemIdentifiers.THAMMARONS_SCEPTRE_AU_,
        ItemIdentifiers.ACCURSED_SCEPTRE_A_, ItemIdentifiers.ACCURSED_SCEPTRE_AU_,
        ItemIdentifiers.DRAGON_HUNTER_WAND,
        // Wiki (Ancient sceptre; Blood/Ice/Smoke/Shadow ancient sceptre): the sceptre and its four quartz
        // upgrades autocast Ancient Magicks. Cache ancient_sceptre(_trouver), ancient_sceptre_<quartz>(_trouver).
        ...Autocasting.ancientSceptres(),
    ]);

    /** The wieldable Ancient sceptre ids: the plain one and the four quartz sceptres, each with its locked (l) copy. */
    public static ancientSceptres(): number[] {
        return [
            ItemIdentifiers.ANCIENT_SCEPTRE, ItemIdentifiers.ANCIENT_SCEPTRE_L_,
            ItemIdentifiers.BLOOD_ANCIENT_SCEPTRE_2, ItemIdentifiers.BLOOD_ANCIENT_SCEPTRE_L_,
            ItemIdentifiers.ICE_ANCIENT_SCEPTRE_2, ItemIdentifiers.ICE_ANCIENT_SCEPTRE_L_,
            ItemIdentifiers.SMOKE_ANCIENT_SCEPTRE_2, ItemIdentifiers.SMOKE_ANCIENT_SCEPTRE_L_,
            ItemIdentifiers.SHADOW_ANCIENT_SCEPTRE_2, ItemIdentifiers.SHADOW_ANCIENT_SCEPTRE_L_,
        ];
    }

    private static readonly AUTOCAST_SPELLS = new Map<number, CombatSpell>([
        [1, CombatSpells.WIND_STRIKE], [2, CombatSpells.WATER_STRIKE],
        [3, CombatSpells.EARTH_STRIKE], [4, CombatSpells.FIRE_STRIKE],
        [5, CombatSpells.WIND_BOLT], [6, CombatSpells.WATER_BOLT],
        [7, CombatSpells.EARTH_BOLT], [8, CombatSpells.FIRE_BOLT],
        [9, CombatSpells.WIND_BLAST], [10, CombatSpells.WATER_BLAST],
        [11, CombatSpells.EARTH_BLAST], [12, CombatSpells.FIRE_BLAST],
        [13, CombatSpells.WIND_WAVE], [14, CombatSpells.WATER_WAVE],
        [15, CombatSpells.EARTH_WAVE], [16, CombatSpells.FIRE_WAVE],
        [48, CombatSpells.WIND_SURGE], [49, CombatSpells.WATER_SURGE],
        [50, CombatSpells.EARTH_SURGE], [51, CombatSpells.FIRE_SURGE],
        // enum_1986: 19 Claws of Guthix, 20 Flames of Zamorak, 52 Saradomin Strike, 47 Iban Blast.
        [17, CombatSpells.CRUMBLE_UNDEAD], [18, CombatSpells.MAGIC_DART],
        [19, CombatSpells.CLAWS_OF_GUTHIX], [20, CombatSpells.FLAMES_OF_ZAMORAK],
        [52, CombatSpells.SARADOMIN_STRIKE], [47, CombatSpells.IBAN_BLAST],
        [31, CombatSpells.SMOKE_RUSH], [32, CombatSpells.SHADOW_RUSH],
        [33, CombatSpells.BLOOD_RUSH], [34, CombatSpells.ICE_RUSH],
        [35, CombatSpells.SMOKE_BURST], [36, CombatSpells.SHADOW_BURST],
        [37, CombatSpells.BLOOD_BURST], [38, CombatSpells.ICE_BURST],
        [39, CombatSpells.SMOKE_BLITZ], [40, CombatSpells.SHADOW_BLITZ],
        [41, CombatSpells.BLOOD_BLITZ], [42, CombatSpells.ICE_BLITZ],
        [43, CombatSpells.SMOKE_BARRAGE], [44, CombatSpells.SHADOW_BARRAGE],
        [45, CombatSpells.BLOOD_BARRAGE], [46, CombatSpells.ICE_BARRAGE],
        // Arceuus (cache script 4133: 53-55 the top row, 56-58 the bottom; enum 1986's icons):
        // the demonbanes on top, the grasps below.
        [53, CombatSpells.INFERIOR_DEMONBANE], [54, CombatSpells.SUPERIOR_DEMONBANE],
        [55, CombatSpells.DARK_DEMONBANE], [56, CombatSpells.GHOSTLY_GRASP],
        [57, CombatSpells.SKELETAL_GRASP], [58, CombatSpells.UNDEAD_GRASP],
    ]);

    /** Wiki (Autocast): the weapons that can autocast Arceuus spells, by name (any charge or degrade). */
    private static readonly ARCEUUS_AUTOCAST_WEAPONS = [
        "ahrim's staff", "blue moon spear", "kodai wand", "master wand", "purging staff", "skull sceptre",
        "slayer's staff", "staff of the dead", "toxic staff of the dead", "toxic staff (uncharged)", "toxic staff (deadman)",
        // Wiki (Shadowflame quadrant): every spellbook's spells.
        "shadowflame quadrant",
        // Wiki (Echo ahrim's staff): the League copy of Ahrim's.
        "echo ahrim's staff",
    ];

    /**
     * Varp 664 picks the autocast selector's spell list (cache scripts 2098 and 243): -1 the standard
     * spellbook, 4675 the ancient one, 4170 the Slayer's staff's waves, surges, Crumble Undead and
     * Magic Dart, and 9013 (the skull sceptre's entry) the Arceuus one.
     */
    private static readonly SELECTOR_STANDARD = -1;
    private static readonly SELECTOR_SLAYERS_STAFF = ItemIdentifiers.SLAYERS_STAFF;
    private static readonly SELECTOR_ARCEUUS = ItemIdentifiers.SKULL_SCEPTRE;

    public static canAutocastArceuus(weaponName: string): boolean {
        const name = weaponName.trim().toLowerCase();
        return this.ARCEUUS_AUTOCAST_WEAPONS.some((weapon) => name === weapon || name.startsWith(`${weapon} `));
    }

    /** What varp 664 is set to when the selector opens, for this spellbook and weapon. */
    public static selectorList(spellbook: MagicSpellbook, weaponId: number): number {
        if (spellbook === MagicSpellbook.ANCIENT) return ItemIdentifiers.ANCIENT_STAFF;
        if (spellbook === MagicSpellbook.ARCEUUS) return this.SELECTOR_ARCEUUS;
        if (weaponId === ItemIdentifiers.SLAYERS_STAFF || weaponId === ItemIdentifiers.SLAYERS_STAFF_E_) {
            return this.SELECTOR_SLAYERS_STAFF;
        }
        // The bladed staves and Iban's staff have their own lists (cache autocast_spellpos: sotd, staff_of_light,
        // staff_of_balance, ibanstaff); live sends 11791 for the Staff of the Dead (rsprox_transcripts/228/02283.txt).
        const list = this.ownList(weaponId);
        if (list !== undefined) return list;
        return this.SELECTOR_STANDARD;
    }

    private static readonly OWN_SELECTOR_LISTS = new Map<number, number>([
        [ItemIdentifiers.STAFF_OF_THE_DEAD, ItemIdentifiers.STAFF_OF_THE_DEAD],
        [12902, ItemIdentifiers.STAFF_OF_THE_DEAD], [ItemIdentifiers.TOXIC_STAFF_OF_THE_DEAD, ItemIdentifiers.STAFF_OF_THE_DEAD],
        [ItemIdentifiers.TOXIC_STAFF_UNCHARGED__3, ItemIdentifiers.STAFF_OF_THE_DEAD],
        [ItemIdentifiers.TOXIC_STAFF_DEADMAN_, ItemIdentifiers.STAFF_OF_THE_DEAD],
        [ItemIdentifiers.STAFF_OF_LIGHT, ItemIdentifiers.STAFF_OF_LIGHT],
        [ItemIdentifiers.STAFF_OF_BALANCE, ItemIdentifiers.STAFF_OF_BALANCE],
        // Cache autocast_spellpos (pest_void_knight_mace): Crumble Undead, Claws of Guthix, the waves and surges.
        [ItemIdentifiers.VOID_KNIGHT_MACE, ItemIdentifiers.VOID_KNIGHT_MACE],
        [ItemIdentifiers.VOID_KNIGHT_MACE_L_, ItemIdentifiers.VOID_KNIGHT_MACE],
        [ItemIdentifiers.IBANS_STAFF, ItemIdentifiers.IBANS_STAFF], [ItemIdentifiers.IBANS_STAFF_U_, ItemIdentifiers.IBANS_STAFF],
        [ItemIdentifiers.IBANS_STAFF_O_, ItemIdentifiers.IBANS_STAFF], [ItemIdentifiers.IBANS_STAFF_U_O_, ItemIdentifiers.IBANS_STAFF],
        // Cache autocast_spellpos (sos_skull_sceptre_imbued): on the standard book, Crumble Undead alone.
        [ItemIdentifiers.SKULL_SCEPTRE_I_, ItemIdentifiers.SKULL_SCEPTRE_I_],
        // Cache autocast_spellpos (wild_cave_*_recol): the standard list and Flames of Zamorak; live sends the
        // sceptre's own id (rsprox_transcripts/232/03126.txt: 664 = 27679 with the accursed sceptre (a)).
        [ItemIdentifiers.THAMMARONS_SCEPTRE_A_, ItemIdentifiers.THAMMARONS_SCEPTRE_A_],
        [ItemIdentifiers.ACCURSED_SCEPTRE_A_, ItemIdentifiers.ACCURSED_SCEPTRE_A_],
        // The same script names the two without ether as well (wild_cave_*_uncharged_recol; no recording read).
        [ItemIdentifiers.THAMMARONS_SCEPTRE_AU_, ItemIdentifiers.THAMMARONS_SCEPTRE_AU_],
        [ItemIdentifiers.ACCURSED_SCEPTRE_AU_, ItemIdentifiers.ACCURSED_SCEPTRE_AU_],
    ]);

    /** The weapon's own selector list, or the list of the item it copies (Last Man Standing's br_sotd). */
    private static ownList(weaponId: number): number | undefined {
        return ItemAliases.lookup(this.OWN_SELECTOR_LISTS, weaponId);
    }

    /**
     * The slots each varp 664 list places (cache script 243 autocast_spellpos, with 4512 the standard list and the
     * ancient_ and arceuus_autocast_spellpos procs); the others are hidden.
     */
    private static readonly STANDARD_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 48, 49, 50, 51];
    private static readonly WAVE_AND_SURGE_SLOTS = [13, 14, 15, 16, 48, 49, 50, 51];
    private static readonly SELECTOR_SLOTS = new Map<number, Set<number>>([
        [Autocasting.SELECTOR_STANDARD, new Set(Autocasting.STANDARD_SLOTS)],
        [ItemIdentifiers.ANCIENT_STAFF, new Set([31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46])],
        [Autocasting.SELECTOR_ARCEUUS, new Set([53, 54, 55, 56, 57, 58])],
        [Autocasting.SELECTOR_SLAYERS_STAFF, new Set([17, 18, ...Autocasting.WAVE_AND_SURGE_SLOTS])],
        [ItemIdentifiers.VOID_KNIGHT_MACE, new Set([17, 19, ...Autocasting.WAVE_AND_SURGE_SLOTS])],
        [ItemIdentifiers.IBANS_STAFF, new Set([...Autocasting.STANDARD_SLOTS, 47])],
        [ItemIdentifiers.SKULL_SCEPTRE_I_, new Set([17])],
        ...[ItemIdentifiers.STAFF_OF_THE_DEAD, ItemIdentifiers.STAFF_OF_LIGHT, ItemIdentifiers.STAFF_OF_BALANCE]
            .map((list): [number, Set<number>] => [list, new Set([...Autocasting.STANDARD_SLOTS, 17, 18, 19, 20, 52])]),
        // wild_cave_*_recol: Thammaron's and the accursed sceptre (a) and (au), keyed by their own id.
        ...[ItemIdentifiers.THAMMARONS_SCEPTRE_A_, ItemIdentifiers.ACCURSED_SCEPTRE_A_,
            ItemIdentifiers.THAMMARONS_SCEPTRE_AU_, ItemIdentifiers.ACCURSED_SCEPTRE_AU_]
            .map((list): [number, Set<number>] => [list, new Set([...Autocasting.STANDARD_SLOTS, 20])]),
    ]);

    private static selectorSlots(list: number): Set<number> {
        return this.SELECTOR_SLOTS.get(list) ?? this.SELECTOR_SLOTS.get(this.SELECTOR_STANDARD)!;
    }

    /** The god-spell slots, which only the matching god's staff may choose. */
    private static readonly GOD_SLOTS = new Set([19, 20, 52]);

    /**
     * Whether the weapon's selector list for the spell's book holds it. A god spell is in the bladed staves' and
     * (a) sceptres' own lists only, each with its own god's spell (Wiki: the Zamorak staff cannot autocast Flames
     * of Zamorak). A spell the selector never offers is left to the spellbook check.
     */
    private static weaponLists(weaponId: number, spell: CombatSpell): boolean {
        const slot = this.resolveAutocastIndex(spell);
        if (slot === 0) return true;
        if (this.GOD_SLOTS.has(slot)
            && (this.ownList(weaponId) === undefined || this.godSpell(weaponId) !== spell)) return false;
        return this.selectorSlots(this.selectorList(spell.getSpellbook(), weaponId)).has(slot);
    }

    public static autocastSpell(index: number): CombatSpell | null {
        return this.AUTOCAST_SPELLS.get(index) ?? null;
    }

    public static handleWidgetAction(player: Player, groupId: number, childId: number, slot?: number): boolean {
        if (groupId === this.COMBAT_INTERFACE && childId === 26) {
            this.setAutocast(player, null);
            return true;
        }
        if (groupId === this.COMBAT_INTERFACE && (childId === 23 || childId === 28)) {
            return this.openSelector(player, childId === 23);
        }
        if (groupId !== this.AUTOCAST_INTERFACE || childId !== this.AUTOCAST_CONTAINER || slot === undefined) return false;
        if (slot === 0) {
            this.openCombatInterface(player);
            return true;
        }
        let spell = this.autocastSpell(slot);
        // Only a slot the open list places, from the player's own book, can be chosen (a modified client can send any).
        const weaponId = player.getEquipment().getWeapon().getId();
        if (spell && (spell.getSpellbook() !== player.getSpellbook() || !this.weaponLists(weaponId, spell))) spell = null;
        if (spell) {
            // The button that opened the selector is the variant the player is choosing, not whatever style the
            // weapon has now: an equipment change in between rewrites it to the setting's own variant.
            const defensive = player.getAttribute(Autocasting.SELECTOR_DEFENSIVE_ATTRIBUTE) === true;
            player.getCombat().setAutocastDefensive(defensive);
            this.setAutocast(player, spell);
            // Only a spell that is active on a staff has a casting style to set. A pick that lands after the staff
            // left casts nothing and sends no com_mode, so it leaves the weapon on the style its tab shows.
            if (this.isActive(player)) player.setFightType(this.selectorFightType(player, defensive));
        }
        this.openCombatInterface(player);
        return true;
    }

    private static openSelector(player: Player, defensive: boolean): boolean {
        if (player.getSpellbook() === MagicSpellbook.LUNAR) {
            // rsprox_transcripts/234/03297.txt tick 212.
            player.sendMessage("You cannot autocast Lunar Magicks.");
            this.clearForRefusal(player);
            return true;
        }
        if (!player.getEquipment().hasStaffEquipped()) {
            player.sendMessage("You need to equip a staff to autocast spells.");
            return true;
        }

        const weaponId = player.getEquipment().getWeapon().getId();
        const refusal = this.weaponRefusal(player, player.getSpellbook());
        if (refusal != null) {
            player.sendMessage(refusal);
            this.clearForRefusal(player);
            return true;
        }

        // The pick reads the button, not the style set below: an equip between the two rewrites the style.
        player.setAttribute(Autocasting.SELECTOR_DEFENSIVE_ATTRIBUTE, defensive);
        const fightType = this.selectorFightType(player, defensive);
        player.setFightType(fightType);
        player.getPacketSender()
            .sendConfig(fightType.getParentId(), fightType.getChildId())
            .sendConfig(664, this.selectorList(player.getSpellbook(), weaponId))
            .sendSubInterface((161 << 16) | 76, this.AUTOCAST_INTERFACE)
            // No line: none of the 53 recordings that open the selector sends one (e.g. 236/03914.txt).
            .sendInterfaceFlagsRange((this.AUTOCAST_INTERFACE << 16) | this.AUTOCAST_CONTAINER, 0, 64, 1 << 1);
        return true;
    }

    /**
     * Why the wielded weapon can't autocast spells from `spellbook`, or null when it can (wiki: Autocast).
     * Only the listed staves autocast Ancient Magicks (the Staff of the Dead and Staff of Light don't).
     */
    private static weaponRefusal(player: Player, spellbook: MagicSpellbook): string | null {
        const weapon = player.getEquipment().getWeapon();
        const weaponId = weapon.getId();
        if (spellbook === MagicSpellbook.ANCIENT &&
            !this.ANCIENT_SPELL_AUTOCAST_STAFFS.has(weaponId) &&
            !this.ANCIENT_SPELL_AUTOCAST_STAFFS.has(ItemAliases.baseOf(weaponId) ?? -1) &&
            !Barrows.hasDamnedSet(player, "ahrims")) {
            // rsprox_transcripts/234/00843.txt tick 465 (a bladed staff), 237/01107.txt tick 5739.
            return "You cannot autocast Ancient Magicks with that.";
        }
        // Wiki (Skull sceptre): the plain one autocasts Arceuus spells only. No recording of the line: it has the
        // recorded Arceuus one's shape.
        if (spellbook === MagicSpellbook.NORMAL && ItemAliases.same(weaponId, ItemIdentifiers.SKULL_SCEPTRE)) {
            return "You cannot autocast standard spells with that.";
        }
        if (spellbook === MagicSpellbook.ARCEUUS && !this.canAutocastArceuus(weapon.getDefinition().getName())) {
            return "You cannot autocast Arceuus spells with that.";
        }
        return null;
    }

    /**
     * Whether the player is autocasting now. A default spell kept without a staff ("Default spell
     * set. Please equip a staff to use autocast.") is only remembered, not cast.
     */
    public static isActive(player: Player): boolean {
        return player.getCombat().getAutocastSpell() != null && player.getEquipment().hasStaffEquipped();
    }

    /** Whether the wielded weapon is a staff that can autocast `spell`. */
    public static canAutocast(player: Player, spell: CombatSpell): boolean {
        // A god spell stays on a staff that can't cast it until the cast is refused (rsprox_transcripts/235/03344.txt
        // ticks 5678 and 5691: a Saradomin staff keeps Flames of Zamorak until it is tried).
        return player.getEquipment().hasStaffEquipped() && this.weaponRefusal(player, spell.getSpellbook()) == null
            && (this.GOD_SLOTS.has(this.resolveAutocastIndex(spell))
                || this.weaponLists(player.getEquipment().getWeapon().getId(), spell));
    }

    /** The weapon's own defensive or aggressive style (Focus/Pound on a staff, Fend/Swipe on a bladed staff). */
    private static selectorFightType(player: Player, defensive: boolean): FightType {
        const wanted = defensive ? FightStyle.DEFENSIVE : FightStyle.AGGRESSIVE;
        const styles = player.getEquipment().getWeapon().getDefinition()?.getWeaponInterface?.()?.getFightType?.() ?? [];
        return styles.find((type) => type.getStyle() === wanted)
            ?? (defensive ? FightType.STAFF_FOCUS : FightType.STAFF_POUND);
    }

    /**
     * The style the wielded weapon casts with: the autocast's own variant, so a staff that comes back keeps
     * casting defensively (and paying Defence XP) instead of falling back to its melee style.
     */
    public static castingFightType(player: Player): FightType {
        return this.selectorFightType(player, player.getCombat().isAutocastDefensive());
    }

    private static openCombatInterface(player: Player): void {
        player.getPacketSender().sendTabInterface(0, this.COMBAT_INTERFACE);
        // Live re-sends "Category: <name>" after the selector closes and 593 is mounted again (rsprox 243/920609).
        getWeaponInterfaceManager().sendCategoryText(player);
    }

    /**
     * Sets (or, after an equipment switch or login, restores) the autocast spell. A staff that can't
     * cast it clears it rather than keeping it, so switching from an Ancient staff to a Staff of the
     * Dead doesn't go on casting Ice Barrage.
     */
    public static setAutocast(player: Player, spell: CombatSpell | null): void {
        if (spell != null && player.getEquipment().hasStaffEquipped() && !this.canAutocast(player, spell)) {
            spell = null;
        }
        player.getCombat().setAutocastSpell(spell);
        const activeSpell = player.getEquipment().hasStaffEquipped() ? spell : null;
        if (activeSpell == null && spell != null) {
            player.sendMessage("Default spell set. Please equip a staff to use autocast.");
        }

        this.refreshIndicators(player);
        getBonusManager().update(player);
    }

    /**
     * Choosing one of the weapon's styles turns autocast off (rsprox captures: autocast_set and
     * autocast_spell go to 0 on the same tick). The default spell isn't kept.
     */
    public static clearForStyle(player: Player): void {
        if (player.getCombat().getAutocastSpell() == null) return;
        // Combat.setAutocastSpell takes the variant with the spell.
        player.getCombat().setAutocastSpell(null);
        this.refreshIndicators(player);
    }

    /**
     * A refused autocast button turns an existing autocast off (rsprox_transcripts/234/00843.txt tick 465:
     * autocast_set, autocast_defmode and autocast_spell go to 0 with the refusal line, and com_mode goes back to the
     * style chosen before autocasting, 4 -> 3 -> 1; also 237/01108.txt tick 6692). A cast refused for missing equipment
     * does the same (Spell.canCast).
     */
    public static clearForRefusal(player: Player): void {
        if (player.getCombat().getAutocastSpell() == null) return;
        this.setAutocast(player, null);
        // The selector's own style (Focus/Fend) is not remembered, so the category still holds the pre-autocast slot.
        // A category first wielded while autocasting has none: it keeps the style it casts with.
        const slot = player.getAttribute(COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE)?.[player.getWeapon().getCategory()];
        getWeaponInterfaceManager().changeCombatStyle(player, slot ?? player.getFightType().getChildId());
    }

    public static refreshIndicators(player: Player): void {
        const spell = player.getEquipment().hasStaffEquipped() ? player.getCombat().getAutocastSpell() : null;
        const defensive = player.getCombat().isAutocastDefensive();
        const index = spell == null ? 0 : this.resolveAutocastIndex(spell);
        player.getPacketSender()
            .sendVarbit(275, spell == null ? 0 : 1)
            .sendVarbit(276, index)
            .sendVarbit(2668, spell != null && defensive ? 1 : 0);
        const objVarp = CacheDefinitions.getVarpId(this.AUTOCAST_SPELL_OBJ_VARP);
        if (objVarp != null) player.getPacketSender().sendConfig(objVarp, this.autocastSpellObj(index));
        if (spell != null) {
            player.getPacketSender().sendConfig(this.COM_MODE_VARP, this.COM_MODE_AUTOCAST);
        }
    }

    /** The spell obj enum_1986 gives for this autocast_spell index, or -1. */
    private static autocastSpellObj(index: number): number {
        if (index <= 0) return -1;
        const obj = CacheDefinitions.getEnumValues(this.AUTOCAST_SPELL_OBJ_ENUM).get(index);
        return typeof obj === "number" ? obj : -1;
    }

    private static resolveAutocastIndex(spell: CombatSpell): number {
        for (const [index, mappedSpell] of this.AUTOCAST_SPELLS) {
            if (mappedSpell === spell) return index;
        }
        return 0;
    }

    private static godSpell(weaponId: number): CombatSpell | null {
        weaponId = ItemAliases.baseOf(weaponId) ?? weaponId;
        if (weaponId === ItemIdentifiers.SARADOMIN_STAFF || weaponId === ItemIdentifiers.STAFF_OF_LIGHT) return CombatSpells.SARADOMIN_STRIKE;
        if (weaponId === ItemIdentifiers.GUTHIX_STAFF || weaponId === ItemIdentifiers.STAFF_OF_BALANCE
            || weaponId === ItemIdentifiers.VOID_KNIGHT_MACE || weaponId === ItemIdentifiers.VOID_KNIGHT_MACE_L_) return CombatSpells.CLAWS_OF_GUTHIX;
        if (weaponId === ItemIdentifiers.ZAMORAK_STAFF || weaponId === ItemIdentifiers.STAFF_OF_THE_DEAD
            || weaponId === 12902 || weaponId === ItemIdentifiers.TOXIC_STAFF_OF_THE_DEAD
            || weaponId === ItemIdentifiers.TOXIC_STAFF_UNCHARGED__3 || weaponId === ItemIdentifiers.TOXIC_STAFF_DEADMAN_
            || weaponId === ItemIdentifiers.THAMMARONS_SCEPTRE_A_ || weaponId === ItemIdentifiers.ACCURSED_SCEPTRE_A_
            || weaponId === ItemIdentifiers.THAMMARONS_SCEPTRE_AU_ || weaponId === ItemIdentifiers.ACCURSED_SCEPTRE_AU_) return CombatSpells.FLAMES_OF_ZAMORAK;
        return null;
    }
}
