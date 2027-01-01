export class Sound {

    // OSRS synth IDs: RuneLite SoundEffectID / RuneStar synth names.
    // Mining, fishing, fletching and anvil sequences already contain frame audio;
    // callers must not send these effects again for those animations.

    // crafting sounds

    public static CUTTING = new Sound(2605, 1, 0, 0)

    // fletching sounds

    // Attaching crossbow limbs to a stock (rsprox captures, recording 1749).
    public static CROSSBOW_LIMBS = new Sound(2922, 1, 0, 0)

    public static SHEAR_SHEEP = new Sound(761, 1, 0, 0)

    // cooking sounds

    public static COOKING_COOK = new Sound(2577, 1, 0, 0)

    // runecrafting sounds

    // OSRS bind_runes; 207 belongs to waterblast, not skilling.
    public static CRAFT_RUNES = new Sound(2710, 1, 0, 0)

    // mining sounds

    public static MINING_MINE = new Sound(3220, 1, 0, 0)

    // fishing sounds

    public static FISHING_FISH = new Sound(2600, 1, 0, 0)

    // woodcutting sounds

    // No explicit WOODCUTTING_CHOP: every axe swing animation has sound 2735 baked
    // into frame 3 in the cache, so the client already plays it when the animation
    // renders - an explicit server send here was a duplicate, out-of-phase trigger.

    public static WOODCUTTING_TREE_DOWN = new Sound(2734, 1, 0, 0)

    // Getting hit
    public static PLAYER_GETTING_HIT = new Sound(513, 1, 0, 0)
    public static DEFENCE_BLOCK = new Sound(511, 1, 0, 0)

    // weapon sounds

    public static NPC_ATTACKING = new Sound(394, 1, 0, 0)
    public static IMP_ATTACKING = Sound.NPC_ATTACKING

    // Swings, shots and throws: docs/weapon-data.md "Attack sounds" has where each comes from.
    /** arrowlaunch2: every shortbow but the willow one. */
    public static SHOOT_ARROW = new Sound(2693, 1, 0, 0)
    public static SHOOT_CROSSBOW = new Sound(2695, 1, 0, 0)
    public static SHOOT_BONE_CROSSBOW = new Sound(1081, 1, 0, 0)
    public static SHOOT_LONGBOW = new Sound(2700, 1, 0, 0)
    public static SHOOT_CRYSTAL_BOW = new Sound(1352, 1, 0, 0)
    /** javelin: ballistae, thrown javelins and the Eclipse atlatl. */
    public static SHOOT_BALLISTA = new Sound(2699, 1, 0, 0)
    public static SHOOT_SILVTHRILL_BALLISTA = new Sound(11985, 1, 0, 0)
    /** Captures (rsprox): every Venator bow shot. */
    public static VENATOR_BOW_SHOOT = new Sound(6797, 1, 0, 0)
    public static THROW_DART = new Sound(2696, 1, 0, 0)
    public static THROW_KNIFE = new Sound(2707, 1, 0, 0)
    /** throwingaxe: thrownaxes, obsidian rings and chinchompas. */
    public static THROW_AXE = new Sound(2706, 1, 0, 0)

    public static WEAPON = new Sound(2567, 1, 0, 0) // default/other

    public static WEAPON_GODSWORD = new Sound(3847, 1, 0, 0)
    public static WEAPON_GODSWORD_CRUSH = new Sound(3846, 1, 0, 0)

    public static WEAPON_STAFF = new Sound(2555, 1, 0, 0)

    public static WEAPON_BOW = Sound.SHOOT_ARROW

    public static WEAPON_BATTLE_AXE = new Sound(2498, 1, 0, 0)
    public static WEAPON_BATTLE_AXE_CRUSH = new Sound(2497, 1, 0, 0)

    public static WEAPON_TWO_HANDER = new Sound(2503, 1, 0, 0)

    // Slash swords (scimitars, longswords) have the hacksword sounds, daggers and stab swords the stabsword ones.
    public static WEAPON_SCIMITAR = new Sound(2500, 1, 0, 0)
    public static WEAPON_SCIMITAR_STAB = new Sound(2501, 1, 0, 0)

    public static WEAPON_WHIP = new Sound(2720, 1, 0, 0)
    public static WEAPON_DAGGER_STAB = new Sound(2549, 1, 0, 0)
    public static WEAPON_DAGGER_SLASH = new Sound(2548, 1, 0, 0)
    public static WEAPON_DRAGON_DAGGER_STAB = Sound.WEAPON_DAGGER_STAB
    public static WEAPON_SWORD_STAB = Sound.WEAPON_DAGGER_STAB
    public static WEAPON_SWORD_SLASH = Sound.WEAPON_DAGGER_SLASH
    public static WEAPON_MACE_STAB = new Sound(2509, 1, 0, 0)
    public static WEAPON_MACE_CRUSH = new Sound(2508, 1, 0, 0)
    public static WEAPON_WARHAMMER = new Sound(2567, 1, 0, 0)
    // Partisans (rsprox): staff_stab 2562 on Stab (227/01757, 227/01788), newstaff 2555 on Pound (227/01864).
    // Spears have both too, and halberds the stab. staff_crush 2556 is a spear's Swipe (231/00715).
    public static WEAPON_POLEARM_STAB = new Sound(2562, 1, 0, 0)
    public static WEAPON_POLEARM_POUND = new Sound(2555, 1, 0, 0)
    public static WEAPON_SPEAR_SWIPE = new Sound(2556, 1, 0, 0)
    // Dragon and burning claws' normal attack, dragonclaws_normal (Wiki "Sound effects"; rsprox 235/03327, 237/04008).
    public static DRAGON_CLAWS_ATTACK = new Sound(4139, 1, 0, 0)
    public static WEAPON_SCYTHE_SLASH = new Sound(2524, 1, 0, 0)
    public static WEAPON_SCYTHE_CRUSH = new Sound(2522, 1, 0, 0)
    // rsprox captures: the Ivandis, Blisterwood and Hallowed flails' and the Infernal tecpatl's attack sounds.
    public static WEAPON_FLAIL = new Sound(1713, 1, 0, 0)
    public static WEAPON_INFERNAL_TECPATL = new Sound(11456, 1, 0, 0)
    // Kick has it too (rsprox 226/01702); unarmed_kick 2565 is for npcs and scenery.
    public static WEAPON_UNARMED_PUNCH = new Sound(2566, 1, 0, 0)
    public static WEAPON_DHAROK_GREATAXE = new Sound(1321, 1, 0, 0)
    public static WEAPON_DHAROK_GREATAXE_CRUSH = new Sound(1316, 1, 0, 0)
    public static WEAPON_VERAC_FLAIL = new Sound(1335, 1, 0, 0)
    public static WEAPON_GUTHAN_WARSPEAR = Sound.WEAPON_POLEARM_STAB
    public static WEAPON_TORAG_HAMMER = new Sound(1332, 1, 0, 0)
    public static WEAPON_GRANITE_MAUL = new Sound(2714, 1, 0, 0)
    /** brain_anchor_attack: the Barrelchest anchor, the Elder maul and the Colossal blade. */
    public static WEAPON_ANCHOR = new Sound(3454, 1, 0, 0)
    /** The bone club and the Abyssal bludgeon. */
    public static WEAPON_BONE_CLUB = new Sound(1309, 1, 0, 0)
    public static WEAPON_BLACKJACK = new Sound(2512, 1, 0, 0)
    public static WEAPON_FLOWERS = new Sound(2518, 1, 0, 0)
    public static WEAPON_BRINE_SABRE_SLASH = new Sound(3551, 1, 0, 0)
    public static WEAPON_BRINE_SABRE_STAB = new Sound(3552, 1, 0, 0)
    public static WEAPON_SULPHUR_BLADES = new Sound(8895, 1, 0, 0)
    public static WEAPON_SICKLE_SLASH = new Sound(2526, 1, 0, 0)
    public static WEAPON_SKIS = new Sound(1115, 1, 0, 0)
    public static WEAPON_SUNLIGHT_SPEAR = new Sound(10043, 1, 0, 0)

    // Vengeance area sounds (raw captures1685 and2796, radius10, immediate).
    public static VENGEANCE = new Sound(2907, 1, 0, 0)
    public static VENGEANCE_OTHER = new Sound(2908, 1, 0, 0)

    // Special attack

    public static readonly DRAGON_DAGGER_SPECIAL = new Sound(2537, 1, 0, 0)
    public static readonly MAGIC_SHORTBOW_SPECIAL = new Sound(2545, 1, 0, 0)
    public static readonly DRAGON_MACE_SPECIAL = new Sound(2541, 1, 0, 0)
    public static readonly DRAGON_SPEAR_SPECIAL = new Sound(2544, 1, 0, 0)
    public static readonly DRAGON_BATTLEAXE_SPECIAL = new Sound(2538, 1, 0, 1)
    /** Lumber Up activation, rsprox captures 293 and 3149. */
    public static readonly DRAGON_AXE_SPECIAL = new Sound(2531, 1, 0, 1)
    public static readonly DRAGON_LONGSWORD_SPECIAL = new Sound(2529, 1, 0, 0)
    public static readonly MAGIC_LONGBOW_SPECIAL = new Sound(2536, 1, 0, 0) // Powershot
    public static readonly WHIP_SPECIAL = new Sound(2713, 1, 0, 0)

    // More special attacks. The wiki's "Sound effects" tables name the synth; the id is the
    // rsprox gameval's for that name. Delays are client cycles (20 ms) from the captures.
    /** Every godsword's special attack (rsprox: area sound 3869 at the attacker). */
    public static readonly GODSWORD_SPECIAL = new Sound(3869, 1, 0, 0)
    /** Slice and Dice: first, second, third and fourth hits (rsprox recording 4014). */
    public static readonly DRAGON_CLAWS_SPECIAL_1 = new Sound(4138, 1, 10, 0)
    public static readonly DRAGON_CLAWS_SPECIAL_2 = new Sound(4140, 1, 30, 0)
    public static readonly DRAGON_CLAWS_SPECIAL_3 = new Sound(4141, 1, 42, 0)
    public static readonly DRAGON_CLAWS_SPECIAL_4 = new Sound(4141, 1, 60, 0)
    /** Sever (dragon scimitar). */
    public static readonly DRAGON_SCIMITAR_SPECIAL = new Sound(2540, 1, 0, 0)
    /** Sweep (dragon halberd). */
    public static readonly DRAGON_HALBERD_SPECIAL = new Sound(2533, 1, 0, 0)
    /** Smash (dragon warhammer). */
    public static readonly DRAGON_WARHAMMER_SPECIAL = new Sound(2520, 1, 0, 0)
    /** Quicksmash (granite maul and abyssal bludgeon). */
    public static readonly GRANITE_MAUL_SPECIAL = new Sound(2715, 1, 0, 0)
    /** Anchor sunder (barrelchest anchor). */
    public static readonly BARRELCHEST_ANCHOR_SPECIAL = new Sound(3481, 1, 0, 0)
    /** Brine sabre's special attack. */
    public static readonly BRINE_SABRE_SPECIAL = new Sound(3473, 1, 0, 0)
    /** Impale (rune claws). */
    public static readonly RUNE_CLAWS_SPECIAL = new Sound(2534, 1, 0, 0)
    /** Burning claws' special attack (rsprox recording 3327). */
    public static readonly BURNING_CLAWS_SPECIAL_1 = new Sound(9316, 1, 29, 0)
    public static readonly BURNING_CLAWS_SPECIAL_2 = new Sound(9316, 1, 60, 0)
    /** Soulshot (seercull). */
    public static readonly SEERCULL_SPECIAL = new Sound(2546, 1, 0, 0)
    /** Sanctuary (excalibur). */
    public static readonly EXCALIBUR_SPECIAL = new Sound(2539, 1, 0, 0)
    /** Armadyl crossbow's special attack (rsprox recording 3277). */
    public static readonly ARMADYL_CROSSBOW_SPECIAL = new Sound(3892, 1, 15, 0)
    /** Toxic Siphon (rsprox recording 4121: after the dart's 2696, 32 cycles later). */
    public static readonly TOXIC_BLOWPIPE_SPECIAL = new Sound(800, 1, 32, 0)
    /** Dark bow: the double release, then the dragon or shadow arrow (rsprox recording 273). */
    public static readonly DARK_BOW_DOUBLEFIRE = new Sound(3731, 1, 0, 0)
    /** darkbow_fire: a dark bow's single arrow (Wiki sound list; rsprox 229/02760.txt:12022). */
    public static readonly DARK_BOW_FIRE = new Sound(3734, 1, 0, 0)
    public static readonly DARK_BOW_IMPACT = new Sound(3737, 1, 0, 0)
    public static readonly DARK_BOW_DRAGON_SPECIAL = new Sound(3733, 1, 0, 0)
    public static readonly DARK_BOW_SHADOW_SPECIAL = new Sound(3736, 1, 0, 0)
    /** Emberlight's three-part special attack (rsprox recording 3333). */
    public static readonly EMBERLIGHT_SPECIAL_1 = new Sound(9319, 1, 11, 0)
    public static readonly EMBERLIGHT_SPECIAL_2 = new Sound(9320, 1, 28, 0)
    public static readonly EMBERLIGHT_SPECIAL_3 = new Sound(9321, 1, 53, 0)
    /** Voidwaker: the demonbane cast, then the thunder 30 cycles later (rsprox 1698). */
    public static readonly VOIDWAKER_SPECIAL_1 = new Sound(5027, 1, 0, 0)
    public static readonly VOIDWAKER_SPECIAL_2 = new Sound(6182, 1, 30, 0)

    // Spell sounds

    public static SPELL_FAIL_SPLASH = new Sound(227, 1, 0, 0)
    public static TELEKINETIC_GRAB = new Sound(192, 1, 0, 0)
    public static HIGH_ALCHEMY = new Sound(97, 1, 0, 0)
    public static LOW_ALCHEMY = new Sound(98, 1, 0, 0)
    public static SUPERHEAT_ITEM = new Sound(190, 1, 0, 0)
    public static TELEPORT = new Sound(200, 1, 0, 0)

    public static ICE_BARRAGE_IMPACT = new Sound(168, 1, 0, 0)
    public static ICA_BARRAGE_IMPACT = Sound.ICE_BARRAGE_IMPACT // legacy alias
    public static BLOOD_BLITZ_CAST = new Sound(103, 1, 0, 0)
    public static ICE_BLITZ_CAST = new Sound(169, 1, 0, 0)

    public static DROP_ITEM = new Sound(2739, 1, 0, 0)
    public static PICK_UP_ITEM = new Sound(2582, 1, 0, 0)
    public static CONTAINER_OPEN = new Sound(2021, 1, 0, 0)
    public static CONTAINER_CLOSE = new Sound(326, 1, 0, 0)
    public static DOOR_OPEN = new Sound(62, 1, 0, 0)
    public static DOOR_CLOSE = new Sound(60, 1, 0, 0)
    public static GATE_OPEN = new Sound(67, 1, 0, 0)
    public static GATE_CLOSE = new Sound(66, 1, 0, 0)
    public static EQUIPMENT_ON = new Sound(358, 1, 0, 0)
    public static EQUIPMENT_OFF = new Sound(376, 1, 0, 0)

    public static FIRE_LIGHT = new Sound(2599, 1, 0, 0)
    public static FIRE_SUCCESSFUL = new Sound(2596, 1, 0, 0)
    public static FIRE_FIRST_ATTEMPT = new Sound(2584, 1, 0, 0)
    public static POTION_MIX = new Sound(2611, 1, 0, 0)
    public static SLASH_WEB = new Sound(237, 1, 0, 0)
    public static FAIL_SLASH_WEB = new Sound(2548, 1, 0, 0)
    public static FOOD_EAT = new Sound(2393, 1, 0, 0)
    public static DRINK = new Sound(2401, 1, 0, 0)
    public static PICK_LOCK = new Sound(2402, 1, 0, 0)
    public static GENIE_LAMP = new Sound(430, 1, 0, 0)
    public static BURY_BONES = new Sound(2738, 1, 0, 0)
    public static WILDERNESS_DITCH_JUMP = new Sound(2462, 1, 0, 0)
    public static THIEVING_PICKPOCKET = new Sound(2581, 1, 0, 0)
    /** Picking from scenery (crops, flax): the same sound as a pickpocket's. */
    public static PICK = new Sound(2581, 1, 0, 0)
    public static THIEVING_STUNNED = new Sound(2727, 1, 0, 0)
    public static LEVEL_UP = new Sound(2396, 1, 0, 0)
    public static GEM_CUTTING = new Sound(2586, 1, 0, 0)
    public static SMITHING = new Sound(3790, 1, 0, 0)
    public static SMELTING = new Sound(2725, 1, 0, 0)
    public static PRAYER_DEPLETED = new Sound(2672, 1, 0, 0)
    public static PRAYER_SHARP_EYE = new Sound(2685, 1, 0, 0)
    public static PRAYER_MYSTIC_WILL = new Sound(2670, 1, 0, 0)
    public static PRAYER_PROTECT_ITEM = new Sound(1982, 1, 0, 0)
    public static PRAYER_HAWK_EYE = new Sound(2666, 1, 0, 0)
    public static PRAYER_MYSTIC_LORE = new Sound(2668, 1, 0, 0)
    public static PRAYER_EAGLE_EYE = new Sound(2665, 1, 0, 0)
    public static PRAYER_MYSTIC_MIGHT = new Sound(2669, 1, 0, 0)
    public static PRAYER_RETRIBUTION = new Sound(2682, 1, 0, 0)
    // 2680 (redemption) is a 97 Hz bass tone: it plays, but small speakers cannot reproduce it.
    public static PRAYER_REDEMPTION = new Sound(2680, 1, 0, 0)
    // redemption_heal: played when the prayer heals (CombatFactory.handleRedemption).
    public static PRAYER_REDEMPTION_HEAL = new Sound(2681, 1, 0, 0)
    public static PRAYER_SMITE = new Sound(2686, 1, 0, 0)
    public static PRAYER_CHIVALRY = new Sound(3826, 1, 0, 0)
    public static PRAYER_PIETY = new Sound(3825, 1, 0, 0)
    public static PRAYER_PROTECT_MELEE = new Sound(2676, 1, 0, 0)
    public static PRAYER_SUPERHUMAN_STRENGTH = new Sound(2689, 1, 0, 0)
    public static PRAYER_TURN_OFF = new Sound(2663, 1, 0, 0)
    public static PRAYER_CLARITY_OF_THOUGHT = new Sound(2664, 1, 0, 0)
    public static PRAYER_PROTECT_MAGIC = new Sound(2675, 1, 0, 0)
    public static PRAYER_STEEL_SKIN = new Sound(2687, 1, 0, 0)
    public static PRAYER_INCREDIBLE_REFLEXES = new Sound(2667, 1, 0, 0)
    public static PRAYER_ROCK_SKIN = new Sound(2684, 1, 0, 0)
    public static PRAYER_RECHARGE = new Sound(2674, 1, 0, 0)
    public static PRAYER_RAPID_HEAL = new Sound(2678, 1, 0, 0)
    public static PRAYER_PROTECT_RANGE = new Sound(2677, 1, 0, 0)
    public static PRAYER_THICK_SKIN = new Sound(2690, 1, 0, 0)
    public static PRAYER_IMPROVED_REFLEXES = new Sound(2662, 1, 0, 0)
    public static PRAYER_BURST_OF_STRENGTH = new Sound(2688, 1, 0, 0)
    public static PRAYER_ULTIMATE_STRENGTH = new Sound(2691, 1, 0, 0)
    public static PRAYER_RAPID_RESTORE = new Sound(2679, 1, 0, 0)
    public static RUNECRAFTING = Sound.CRAFT_RUNES
    public static HOME_TELEPORT = new Sound(193, 1, 0, 0)
    /** A new item in the collection log (with its notification popup, as captured). */
    public static COLLECTION_LOG_NEW_ITEM = new Sound(2304, 1, 0, 0)
    /** An experience reward granted (genie's lamp, as captured). */
    public static XP_REWARD = new Sound(2655, 1, 0, 0)
    public static HOME_TELEPORT_ALT = Sound.HOME_TELEPORT

    public id: number;
    public volume: number;
    public delay: number;

    public loopType: number;

    constructor(id: number, volume: number, delay: number, loopType: number) {

        this.id = id;
        this.volume = volume;
        this.delay = delay;
        this.loopType = loopType;
    }

    public getId(): number {
        return this.id;
    }

    public getVolume(): number {
        return this.volume;
    }

    public getClientVolume(): number {
        return Math.max(0, Math.min(10, this.volume));
    }

    public getDelay(): number {
        return this.delay;
    }

    public getLoopType(): number { return this.loopType; }

}
