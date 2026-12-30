/**
 * Desert Treasure I (members).
 *
 * The words come from the "Desert Treasure I" transcript page. This plugin
 * supplies the variant selector for Asgarnia Smith, Terry Balando, the Bedabin
 * bartender, Eblis, Rasolo, Malak, Ruantun, the High Priest, the Troll child and
 * Azzanadra; the start hook; the prose-condition answers; the etchings /
 * translation hand-ins; the Eblis mirror materials; the garlic powder; the
 * shadow-diamond gilded cross trade; the bandit chest; the boss-diamond drops;
 * and the Azzanadra completion action.
 *
 * Stages, with the values Quest Helper reads from varbit 358: 1 started, 2 etchings
 * given to Terry, 4 translation received, 5 translation delivered, 6 agreed to hunt
 * (buy a drink), 7 drink bought (ask the bartender), 8 sent to Eblis, 9 materials
 * needed, 10 mirrors made, 11 hunting the diamonds, 12 placing them, 13 all four
 * placed, 14 inside the pyramid, 15 complete. Saves from the earlier numbering are
 * moved over at login (ATTR_STAGE_VERSION). The stage is sent on varbit 358 (varp 440
 * bits 0-14) so the native column bits 15-31 in the same varp (fire/shadow/ice/blood,
 * staff, mirror, ladder, pyramid timer) survive stage writes. The sub-quest varbits
 * (Fareed, Kamil, Rasolo and Damis, the bandit chest, Malak) are sent from the
 * plugin's attributes, so Quest Helper follows the hunt.
 *
 * World wiring this plugin owns (map objects from the cache landscape):
 *  - Smoke Dungeon: Smokey well (climb-down), four standing torches (light with
 *    a tinderbox), burnt chest (warm key), east gate (warm key) and Fareed.
 *  - Ice Path: Troll child (sweet food), ice gate (squeeze through), ice ledge
 *    (spiked boots) and the frozen troll parents (smash the ice blocks).
 *  - Shadow Dungeon: Rasolo's gilded cross / ring of visibility trade and the
 *    ladder once the ring is worn.
 *  - Blood diamond: Malak's pot, Ruantun, the Entrana High Priest and Dessous's
 *    tomb in the Morytania graveyard.
 *  - Ancient Pyramid: the four obelisks, the entrance and Azzanadra.
 *
 * Units in ../dt1/: the mirrors' scrying views, the Smoke Dungeon (torch burn-out,
 * smoke damage, Fareed's water-only magic and the heat that disarms), the Ice Path's
 * spiked boots, Kamil's fire-only magic and Damis's prayer drain, and the Stranger.
 * The Ice Path's cold is Chill.plugin's.
 *
 * Gaps: the six prerequisite quests are enforced only through the registered
 * quest handles (their varps are not readable). The pyramid's floor traps are ../dt1/Traps.
 *
 * The four bosses are this plugin's own spawns, owner-only, never world spawns:
 * Kamil past the central boulder on the path north of the ice cave, Damis in the
 * Shadow Dungeon's last area with the ring worn, Fareed when the player comes
 * through his gate, Dessous when the blessed pot is poured. Each goes when its
 * player leaves the area or logs out (Wiki: Damis vanishes, Dessous needs a new pot).
 *
 * Per-player world state goes through the cache's own multilocs/multinpcs:
 * the ice cave mouth (varbit 378), the frozen troll blocks (380/381), the troll
 * child (382), the scrying mirrors (392) and the Smoke Dungeon torches (360-363).
 * Landings and links checked against the cache collision and, where Shortest
 * Path's transport table (live) has them, against its coordinates.
 */

const { onTheWay, died } = require("../../world/Landing");

module.exports = function registerDesertTreasureIQuest(api) {
  const {
    Skill, Equipment, Location, GameObject, Item, Bank, CombatFactory, HitDamage, HitMask,
    ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers,
    ObjectManager, RegionManager, Sound, Sounds, Task, TaskManager, Animation, Graphic, Projectile,
  } = api.core;
  const {
    registerQuest, refreshQuestList, getRegisteredQuests, startTranscript, startDialogue, openBook, bookPagesFromSpreads,
    completionScrollKey,
  } = require("../QuestRuntime");
  const PAGE = "Desert Treasure I";

  const ASGARNIA_IDS = new Set([
    NpcIdentifiers.ASGARNIA_SMITH,
    NpcIdentifiers.ASGARNIA_SMITH_2,
    NpcIdentifiers.ASGARNIA_SMITH_3,
    684, // the Bedabin Camp spawn
  ]);
  const ASGARNIA_NPC_ID = NpcIdentifiers.ASGARNIA_SMITH;
  const TERRY_NPC_ID = NpcIdentifiers.TERRY_BALANDO;
  const BARTENDER_NPC_ID = NpcIdentifiers.BARTENDER;
  const EBLIS_IDS = new Set([NpcIdentifiers.EBLIS, NpcIdentifiers.EBLIS_2, 1966, 1967]);
  // Eblis in the Bandit Camp (688, multinpc 1966 shows him up to stage 10) and at the
  // mirrors east of it (689, multinpc 1967 shows him from stage 10).
  const EBLIS_MIRROR_IDS = new Set([NpcIdentifiers.EBLIS_2, 1967]);
  const RASOLO_NPC_ID = NpcIdentifiers.RASOLO;
  const MALAK_NPC_ID = NpcIdentifiers.MALAK;
  const RUANTUN_NPC_ID = NpcIdentifiers.RUANTUN;
  const HIGH_PRIEST_IDS = new Set([NpcIdentifiers.HIGH_PRIEST, NpcIdentifiers.HIGH_PRIEST_3]);
  const TROLL_CHILD_IDS = new Set([NpcIdentifiers.TROLL_CHILD, NpcIdentifiers.TROLL_CHILD_2, 1968]);
  const TROLL_FATHER_ID = NpcIdentifiers.TROLL_FATHER;
  const TROLL_MOTHER_ID = NpcIdentifiers.TROLL_MOTHER;
  const AZZANADRA_IDS = new Set([
    NpcIdentifiers.AZZANADRA,
    NpcIdentifiers.AZZANADRA_2,
    NpcIdentifiers.AZZANADRA_3,
    NpcIdentifiers.AZZANADRA_4,
    NpcIdentifiers.AZZANADRA_5,
    1973,
  ]);

  /** NPCs whose transcripts this plugin owns; dialogue conditions from anyone else are not ours. */
  const DIALOGUE_NPC_IDS = new Set([
    ...ASGARNIA_IDS,
    TERRY_NPC_ID,
    BARTENDER_NPC_ID,
    ...EBLIS_IDS,
    RASOLO_NPC_ID,
    MALAK_NPC_ID,
    RUANTUN_NPC_ID,
    ...HIGH_PRIEST_IDS,
    ...TROLL_CHILD_IDS,
    TROLL_FATHER_ID,
    TROLL_MOTHER_ID,
    ...AZZANADRA_IDS,
  ]);

  const DAMIS_FIRST_NPC_ID = NpcIdentifiers.DAMIS;
  const DAMIS_SECOND_NPC_ID = NpcIdentifiers.DAMIS_2;
  const DESSOUS_NPC_ID = NpcIdentifiers.DESSOUS;
  const KAMIL_NPC_ID = NpcIdentifiers.KAMIL;
  const FAREED_NPC_ID = NpcIdentifiers.FAREED;
  const ICE_BLOCK_IDS = new Set([1969, 1970]);
  // The frozen parents are multinpcs: 1969 (varbit 380) the ice block 706 then the
  // Troll father 708, 1970 (varbit 381) the ice block 707 then the Troll mother 709.
  const FATHER_BLOCK_IDS = new Set([1969, 706]);
  const MOTHER_BLOCK_IDS = new Set([1970, 707]);
  const ICE_TROLL_IDS = new Set([698, 699, 700, 701, 702, 703, 704, 705]);

  const BANDIT_CHEST_ID = ObjectIdentifiers.SECURE_CHEST;
  const SMOKEY_WELL_ID = ObjectIdentifiers.SMOKEY_WELL;
  const BURNT_CHEST_ID = ObjectIdentifiers.BURNT_CHEST;
  /** The pyramid sarcophagi the capture searched (ticks 9500-9528). */
  const SARCOPHAGUS_IDS = new Set([ObjectIdentifiers.SARCOPHAGUS, ObjectIdentifiers.SARCOPHAGUS_2, ObjectIdentifiers.SARCOPHAGUS_3, ObjectIdentifiers.SARCOPHAGUS_4]);
  const SMOKE_GATE_IDS = new Set([6451, 6452]);
  const ICE_GATE_IDS = new Set([ObjectIdentifiers.ICE_GATE, ObjectIdentifiers.ICE_GATE_2]);
  const ICE_PATH_GATE_IDS = new Set([6461, 6462]); // icegate_left/right_small on the ice path
  const ICE_LEDGE_ID = ObjectIdentifiers.ICE_LEDGE;
  const ICE_LEDGE_TOP_ID = 6456;
  // The generic 6400-tile search joins the top to the basement; these cache pairs own the route.
  // Land beside the clipped ladder anchors, where the return ladder can be used.
  const PYRAMID_ENTRANCE_ID = ObjectIdentifiers.LADDER_69;
  const PYRAMID_EAST_LEAF_OPEN_ID = 6546;
  const PYRAMID_WEST_LEAF_OPEN_ID = 6548;
  const PYRAMID_ENTRANCE_LEAVES = new Map([
    [ObjectIdentifiers.PYRAMID_ENTRANCE, { x: 3233, openedId: PYRAMID_EAST_LEAF_OPEN_ID }],
    [ObjectIdentifiers.PYRAMID_ENTRANCE_2, { x: 3232, openedId: PYRAMID_WEST_LEAF_OPEN_ID }],
  ]);
  const PYRAMID_ENTRANCE_Y = 2899;
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
  const pyramidPassages = new WeakMap();
  const PYRAMID_LADDER_DOWN = new Map([
    [ObjectIdentifiers.LADDER_70, { from: [2909, 4964, 3], to: new Location(2844, 4964, 2) }],
    [ObjectIdentifiers.LADDER_71, { from: [2846, 4973, 2], to: new Location(2781, 4973, 1) }],
    [ObjectIdentifiers.LADDER_72, { from: [2784, 4941, 1], to: new Location(3231, 9293, 0) }],
  ]);
  const PYRAMID_LADDER_UP = new Map([
    [ObjectIdentifiers.LADDER_76, { from: [2913, 4953, 3], to: new Location(3232, 2897, 0) }],
    [ObjectIdentifiers.LADDER_75, { from: [2845, 4964, 2], to: new Location(2908, 4964, 3) }],
    [ObjectIdentifiers.LADDER_74, { from: [2782, 4973, 1], to: new Location(2845, 4973, 2) }],
    [ObjectIdentifiers.LADDER_73, { from: [3232, 9293, 0], to: new Location(2783, 4941, 1) }],
  ]);
  const PYRAMID_ENTRANCE_LANDING = new Location(2912, 4953, 3);
  const PYRAMID_DOOR_ID = 6553;
  const PYRAMID_DOOR_LANDING = new Location(3234, 9323, 0);
  const PYRAMID_ALTAR_ID = 6552;
  // Azzanadra: "Feel free to use the portal I shall create to return here easily in the future!"
  // 6550 (3233,9312) is the cache's multiloc on varbit 358: Portal 6551 ("Use") at 15 only.
  // Shortest Path's transport table: Use lands outside the pyramid at (3233,2887,0), by the back tunnel.
  const AZZANADRA_PORTAL_IDS = new Set([6550, 6551]);
  const AZZANADRA_PORTAL_LANDING = new Location(3233, 2887, 0); // "Altar" (Pray-at) in Azzanadra's chamber, at (3232,9311)
  const PYRAMID_OBELISK_IDS = new Set([6482, 6485, 6488, 6491]);
  /** The standing torches, north-east, south-east, south-west, north-west (varbits 360-363 in this order). */
  const TORCH_BITS_IDS = [6405, 6407, 6409, 6411];
  const TORCH_IDS = new Set(TORCH_BITS_IDS);
  const DESSOUS_TOMB_ID = 6437;

  const VARP_DESERT_TREASURE = 440;
  const VARBIT_DESERT_TREASURE = 358; // 15 bits of varp 440; siblings live in 15-31
  // Native column varbits inside varp 440, used by the obelisk transforms.
  const VARBIT_COLUMN_FIRE = 387;
  const VARBIT_COLUMN_SHADOW = 388;
  const VARBIT_COLUMN_ICE = 389;
  const VARBIT_COLUMN_BLOOD = 390;
  // Multiloc/multinpc state varbits from the cache (see the header).
  const VARBIT_ICE_CAVE = 378; // loc 6440: 0-4 iced over (6446..6442), 5 and up thawed (6441)
  const VARBIT_FATHER_BLOCK = 380; // npc 1969: 0 ice block, 1 Troll father
  const VARBIT_MOTHER_BLOCK = 381; // npc 1970: 0 ice block, 1 Troll mother
  const VARBIT_TROLL_CHILD = 382; // npc 1968: 0 crying (697), 1 and up calmed (696)
  const VARBIT_MIRRORS = 392; // locs 6422-6432: 0 cactus, 1 mystical mirror
  const VARBIT_TORCH_FIRST = 360; // locs 6405/6407/6409/6411 on 360-363: 0 unlit, 1 lit
  const ICE_CAVE_THAWED = 5;
  // Sub-quest varbits (cache names), as Quest Helper reads them; nothing in the cache transforms on them.
  const VARBIT_MALAK = 373; // fdvw_subquest: 1 met, 2 asked how to kill Dessous, 3 Dessous killed, 4 diamond given
  const VARBIT_FAREED_KILLED = 376; // fd_killed_firewarrior
  const VARBIT_KAMIL_KILLED = 377; // fd_icewarrior_dead
  const VARBIT_RASOLO = 383; // fd_shadowwarrior_quest: 2 bargain agreed, 3 ring given, 4 first form killed, 5 Damis killed
  const VARBIT_BANDIT_CHEST = 384; // fd_banditchest_disarmed
  const VARBIT_FAREED_GATE = 386; // fd_firewargate: the warm key opened Fareed's gate
  // Varbit 358's values, as Quest Helper's Desert Treasure steps read them (3 is not used here).
  const STAGE_STARTED = 1;
  const STAGE_ETCHINGS_GIVEN = 2;
  const STAGE_TRANSLATION_RECEIVED = 4;
  const STAGE_TRANSLATION_DELIVERED = 5;
  const STAGE_AGREED = 6;
  const STAGE_BANDITS = 7;
  const STAGE_ASKED = 8;
  const STAGE_MATERIALS = 9;
  const STAGE_MIRRORS = 10;
  const STAGE_HUNT = 11;
  const STAGE_PLACING = 12;
  const STAGE_PLACED = 13;
  const STAGE_ENTERED = 14;
  const STAGE_COMPLETE = 15;
  // Saves written before the stages took those values: old stage -> new stage.
  const OLD_STAGES = new Map([[2, 4], [3, 5], [4, 6], [6, 7], [7, 8], [8, 8], [12, 13], [13, 14]]);

  const ETCHINGS = ItemIdentifiers.ETCHINGS;
  const TRANSLATION = ItemIdentifiers.TRANSLATION;
  const RING_OF_VISIBILITY = ItemIdentifiers.RING_OF_VISIBILITY;
  const SILVER_POT = ItemIdentifiers.SILVER_POT_3; // 4658 empty silver pot
  const BLESSED_POT = ItemIdentifiers.BLESSED_POT; // 4659 empty blessed pot
  const BLOOD_POT = ItemIdentifiers.BLESSED_POT_2; // 4661 blood
  const GARLIC_POT = ItemIdentifiers.BLESSED_POT_3; // 4663 blood + garlic
  const COMPLETE_POT = ItemIdentifiers.BLESSED_POT_4; // 4665 blood + garlic + spice
  const SPICED_POT = ItemIdentifiers.BLESSED_POT_5; // 4667 blood + spice, no garlic
  const BLESSED_POTS = new Set([
    BLESSED_POT,
    BLOOD_POT,
    GARLIC_POT,
    COMPLETE_POT,
    SPICED_POT,
  ]);
  const GARLIC = ItemIdentifiers.GARLIC;
  const GARLIC_POWDER = ItemIdentifiers.GARLIC_POWDER;
  const SPICE = ItemIdentifiers.SPICE;
  const PESTLE_AND_MORTAR = ItemIdentifiers.PESTLE_AND_MORTAR;
  const BLOOD_DIAMOND = ItemIdentifiers.BLOOD_DIAMOND;
  const ICE_DIAMOND = ItemIdentifiers.ICE_DIAMOND;
  const SMOKE_DIAMOND = ItemIdentifiers.SMOKE_DIAMOND;
  const SHADOW_DIAMOND = ItemIdentifiers.SHADOW_DIAMOND;
  const GILDED_CROSS = ItemIdentifiers.GILDED_CROSS;
  const ANCIENT_STAFF = ItemIdentifiers.ANCIENT_STAFF;
  const ANCIENT_ICON = ItemIdentifiers.ANCIENT_ICON;
  const ANCIENT_SCEPTRE = ItemIdentifiers.ANCIENT_SCEPTRE;
  const ANCIENT_SIGNET = ItemIdentifiers.ANCIENT_SIGNET;
  const BANDITS_BREW = ItemIdentifiers.BANDITS_BREW;
  const WARM_KEY = ItemIdentifiers.WARM_KEY;
  const SILVER_BAR = ItemIdentifiers.SILVER_BAR;
  const COINS = ItemIdentifiers.COINS;
  const LOCKPICK = ItemIdentifiers.LOCKPICK;
  const TINDERBOX = ItemIdentifiers.TINDERBOX;
  const SPIKED_BOOTS = ItemIdentifiers.SPIKED_BOOTS;
  const RING_OF_CHAROS_A = ItemIdentifiers.RING_OF_CHAROS_A_;
  const ANCIENT_STAFF_PRICE = 80000; // post-quest-eblis: "a mere 80,000 gold"
  // Wiki (Secure chest): each of the three locks opens with 52/256 at Thieving 1 to 128/256 at 99,
  // linear between; opening gives 150 Thieving XP. A failure resets the locks, snaps the lockpick and
  // hits for 2-3, and "may also apply up to 6 points of recurrent poison damage".
  const CHEST_LOCK_CHANCE_LOW = 52;
  const CHEST_LOCK_CHANCE_HIGH = 128;
  const CHEST_THIEVING_XP = 150;
  const CHEST_TRAP_DAMAGE = [2, 3];
  // No source gives how often the trap poisons ("may"); one live failure in the reviewer's recording
  // poisoned. Ordinary poison stores five severity points per starting damage (CombatFactory).
  const CHEST_TRAP_POISON_CHANCE = 0.5;
  const CHEST_TRAP_POISON_SEVERITY = 6 * 5;
  /**
   * The chest's beats (capture ticks 3563-3636): each lock is rolled a tick after its "attempt"
   * line and the next attempt comes the tick after that; a failure (lock 1 or 2 alike) is the
   * two lines, the hit, graphic 184 on the player's tile and sound 1930, and the lockpick goes;
   * the last lock's line comes with sound 2581 and the Thieving XP, the lid (537, sound 52) two
   * ticks on and the cross four ticks on.
   */
  const CHEST_LOCKS = [
    ["first", "...You successfully picked the first lock!"],
    ["second", "...You successfully picked the second lock!"],
    ["final", "You manage to pick the final lock."],
  ];
  const CHEST_SOUNDS = { fail: 1930, open: 2581, lid: 52 };
  const CHEST_FAIL_GRAPHIC = { id: 184, height: 124 };
  const CHEST_LID_ANIMATION = 537;
  const CHEST_LID_TICK = 2;
  const CHEST_CROSS_TICK = 4;
  const SWEET_FOODS = new Set([
    ItemIdentifiers.CAKE,
    ItemIdentifiers._2_3_CAKE,
    ItemIdentifiers.SLICE_OF_CAKE,
    ItemIdentifiers.CHOCOLATE_CAKE,
    ItemIdentifiers._2_3_CHOCOLATE_CAKE,
    ItemIdentifiers.CHOCOLATE_SLICE,
    ItemIdentifiers.CHOCOLATE_BAR,
    ItemIdentifiers.COOKING_APPLE,
    ItemIdentifiers.PINEAPPLE_PIZZA,
    ItemIdentifiers._1_2_PINEAPPLE_PIZZA,
  ]);

  const DIAMOND_IDS = [BLOOD_DIAMOND, ICE_DIAMOND, SMOKE_DIAMOND, SHADOW_DIAMOND];
  // `variant`: the transcript's hand-over lines for that ingredient; `noun`: how the
  // [X] placeholders of "after-agreeing-to-get-ingredients" name what is still owed.
  const EBLIS_SUPPLIES = [
    { itemId: ItemIdentifiers.MAGIC_LOGS, quantity: 12, label: "12 magic logs", noun: "magic logs",
      variant: "enchanting-the-mirrors-giving-eblis-ingredients-magic-logs" },
    { itemId: ItemIdentifiers.STEEL_BAR, quantity: 6, label: "6 steel bars", noun: "steel bars",
      variant: "enchanting-the-mirrors-giving-eblis-ingredients-steel-bar" },
    { itemId: ItemIdentifiers.MOLTEN_GLASS, quantity: 6, label: "6 molten glass", noun: "molten glass",
      variant: "enchanting-the-mirrors-giving-eblis-ingredients-molten-glass" },
    { itemId: ItemIdentifiers.ASHES, quantity: 1, label: "Ashes", noun: "ashes",
      variant: "enchanting-the-mirrors-giving-eblis-ingredients-ashes" },
    { itemId: ItemIdentifiers.CHARCOAL, quantity: 1, label: "Charcoal", noun: "charcoal",
      variant: "enchanting-the-mirrors-giving-eblis-ingredients-charcoal" },
    { itemId: ItemIdentifiers.BLOOD_RUNE, quantity: 1, label: "A blood rune", noun: "blood rune",
      variant: "enchanting-the-mirrors-giving-eblis-ingredients-blood-rune" },
    { itemId: ItemIdentifiers.BONES, quantity: 1, label: "Bones", noun: "bones",
      variant: "enchanting-the-mirrors-giving-eblis-ingredients-bones" },
  ];
  /** Each ingredient's handed-over count, 4 bits apiece in ATTR_EBLIS_GIVEN, in EBLIS_SUPPLIES order. */
  const SUPPLY_BITS = 4;

  const PREREQUISITE_KEYS = [
    "the_dig_site",
    "temple_of_ikov",
    "the_tourist_trap",
    "troll_stronghold",
    "priest_in_peril",
    "waterfall_quest",
  ];

  const START_HOOK = "quest:desert-treasure-i:start";
  const COMPLETE_ACTION_ID = "y8-TJV";

  // Pieces of world state the single quest varp cannot express.
  const ATTR_MALAK_MET = "desert-treasure-i:malak-met";
  /** Malak told the player how to kill Dessous (varbit 373 = 2): Ruantun makes the pot only after it. */
  const ATTR_MALAK_ASKED = "desert-treasure-i:malak-asked";
  const ATTR_POT_BLOODED = "desert-treasure-i:pot-blooded";
  const ATTR_POT_GARLIC = "desert-treasure-i:pot-garlic";
  const ATTR_POT_SPICE = "desert-treasure-i:pot-spice";
  const ATTR_ICE_SWEET = "desert-treasure-i:ice-sweet";
  const ATTR_ICE_AGREED = "desert-treasure-i:ice-agreed";
  const ATTR_ICE_TROLLS = "desert-treasure-i:ice-trolls";
  const ATTR_ICE_PARENTS = "desert-treasure-i:ice-parents";
  // ATTR_ICE_PARENTS bits, as earlier saves wrote them (the lower block, 1969 at y 3807, set 2).
  const FATHER_FREED = 2;
  const MOTHER_FREED = 1;
  const ATTR_TORCHES = "desert-treasure-i:torches";
  const ATTR_PLACED = "desert-treasure-i:placed";
  const ATTR_PLACED_MASK = "desert-treasure-i:placed-mask";
  const ATTR_DESSOUS_KILLED = "desert-treasure-i:dessous-killed";
  const ATTR_BLOOD_CLAIMED = "desert-treasure-i:blood-claimed";
  const ATTR_KAMIL_KILLED = "desert-treasure-i:kamil-killed";
  const ATTR_SMOKE_KILLED = "desert-treasure-i:smoke-killed";
  const ATTR_SHADOW_KILLED = "desert-treasure-i:shadow-killed";
  const ATTR_EBLIS_GIVEN = "desert-treasure-i:eblis-given";
  const ATTR_ICE_GATE_ENTERED = "desert-treasure-i:ice-gate-entered";
  /** The warm key opened Fareed's gate, for good (Wiki, Warm key; varbit 386). */
  const ATTR_FAREED_GATE = "desert-treasure-i:fareed-gate";
  /** The smoke warning at the well has played once during the hunt. */
  const ATTR_WELL_WARNED = "desert-treasure-i:well-warned";
  /** Rasolo's bargain: 1 agreed to fetch the cross, 2 declined, 3 traded the cross for the ring. */
  const ATTR_RASOLO = "desert-treasure-i:rasolo";
  const RASOLO_AGREED = 1;
  const RASOLO_DECLINED = 2;
  const RASOLO_TRADED = 3;
  const ATTR_STAFF_BOUGHT = "desert-treasure-i:staff-bought";
  const ATTR_CHEST_UNLOCKED = "desert-treasure-i:chest-unlocked";
  // Wiki (Damis): "If you leave after defeating his first form, you do not have to fight it again!"
  const ATTR_DAMIS_FIRST_KILLED = "desert-treasure-i:damis-first-killed";
  const ATTR_ICE_DIAMOND_GIVEN = "desert-treasure-i:ice-diamond-given";
  /** 1 once the stage uses Quest Helper's values (OLD_STAGES); set at the start and at every login. */
  const ATTR_STAGE_VERSION = "desert-treasure-i:stage-version";
  /** Attributes the sub-quest varbits are read from: a change re-sends them. */
  const SUB_QUEST_ATTRS = new Set([ATTR_SMOKE_KILLED, ATTR_KAMIL_KILLED, ATTR_RASOLO, ATTR_DAMIS_FIRST_KILLED,
    ATTR_SHADOW_KILLED, ATTR_CHEST_UNLOCKED, ATTR_MALAK_MET, ATTR_MALAK_ASKED, ATTR_DESSOUS_KILLED, ATTR_BLOOD_CLAIMED,
    ATTR_FAREED_GATE]);
  // Varbit 382 (fd_icewarrior_subquest), as the cache's troll multinpcs read it: 0 the child
  // crying (1968 -> 697), 1 sweet food given, 2 his deal agreed, 3 Kamil killed, 4 both parents
  // freed (they show beside him: 1971/1972), 5 the diamond given. 380/381 are one bit each in the
  // cache (varp 442 bits 17 and 18; 1969/1970 have no state past 1), so once freed a parent stays
  // 1: shown as the parent on the bridge, also after going home. Sending 2 (an earlier version, to
  // hide them) stored 0 and put the ice blocks back.
  const TROLL_CHILD_KAMIL_KILLED = 3;
  const TROLL_CHILD_PARENTS_FREED = 4;
  const TROLL_CHILD_DIAMOND_GIVEN = 5;

  // Static quest spawns / landings (checked walkable against the cache map).
  // The Shadow Dungeon ladders, as Shortest Path's transport table (live) has them:
  // Climb-down on 6560 lands at (2630,5071,0), beside the dungeon's own ladder 6450
  // (2629,5072), whose Climb-up lands back at (2547,3422,0).
  const SHADOW_LADDER_SURFACE = new Location(2547, 3421, 0);
  const SHADOW_LADDER_STAND = new Location(2547, 3422, 0);
  const SHADOW_DUNGEON_LANDING = new Location(2630, 5071, 0);
  const SHADOW_EXIT_LADDER_ID = 6450;
  const SHADOW_EXIT_LADDER = new Location(2629, 5072, 0);
  // The Smoke Dungeon, as Shortest Path has it: Climb-down on the Smokey well lands at
  // (3206,9379,0), beside the dungeon's own Rope (6439 at 3205,9379), whose Climb-up
  // lands at (3310,2961,0).
  const SMOKE_DUNGEON_LANDING = new Location(3206, 9379, 0);
  const SMOKE_ROPE_ID = 6439;
  const SMOKE_ROPE = new Location(3205, 9379, 0);
  const SMOKE_SURFACE = new Location(3310, 2961, 0);
  const FAREED_ARENA = new Location(3310, 9375, 0);
  // The ice ledge (6455, on planes 0 and 1 at 2837-2838,3804) leads onto the Ice Path
  // (plane 1, Quest Helper's icePath zone 2830-2870 x 3785-3825). Its plane-1 copy is
  // walled on the north, so the path starts south of it; that path reaches the east side
  // of the ice gate (6461/6462 at 2853-2854,3808-3811). The gate leads up onto the ice
  // bridge (plane 2, iceBridge zone 2823-2855 x 3807-3812): a corridor along 3809-3810
  // from the Step-off ledge (6456 at 2852) west to the room holding both frozen trolls.
  const ICE_LEDGE_LANDING = new Location(2838, 3803, 1);
  const ICE_LEDGE_BOTTOM = new Location(2840, 3805, 0);
  // The small gate's squeeze ends with a move up onto the bridge at 2852,3809 (capture tick 8729).
  const ICE_BRIDGE_LANDING = new Location(2852, 3809, 2);
  // Shortest Path (live): Enter on the cave mouth 6440 lands at (2874,3720,0); Enter on
  // the cave exit 6447 at (2867,3719,0).
  /** Beside the troll child (2836,3740), outside the ice gate: the freed parents take the player back to him (capture tick 8851). */
  const TROLL_CHILD_LANDING = new Location(2836, 3739, 0);
  const ICE_CAVE_ID = 6440;
  const ICE_CAVE_EXIT_ID = 6447;
  const ICE_CAVE_FAR_SIDE = new Location(2874, 3720, 0);
  const ICE_CAVE_NEAR_SIDE = new Location(2867, 3719, 0);
  const MIRROR_IDS = new Set([6422, 6424, 6426, 6428, 6430, 6432, 6423, 6425, 6427, 6429, 6431, 6433]);
  // Dessous's tomb (6437 at 3568,3401): the pour opens it (6438) and sprays blood two tiles out
  // from its middle, and he rises beside the player (capture ticks 7063-7076: the message on the
  // pour, the open tomb with sound 1898 on +4 and its spray: eight shots of 350 (0 to 70, heights
  // 5 to 20) to the tiles around the tomb and one 351 (40 to 85, height 30) to the first of them
  // (tick 7067), Dessous one tile north of
  // the player with a hint arrow on +7, the tomb shut again on +13).
  const DESSOUS_TOMB = new Location(3568, 3401, 0);
  const DESSOUS_TOMB_OPEN_ID = 6438;
  const DESSOUS_RISE = { open: 4, rise: 7, close: 13 };
  const DESSOUS_SPRAY = { from: new Location(3570, 3402, 0), projectile: 350, startHeight: 5, endHeight: 20, speed: 70, sound: 1898 };
  const DESSOUS_SPRAY_TARGETS = [[0, 3], [2, 0], [0, -2], [-2, 0], [2, 2], [2, -2], [-2, -2], [-2, 2]];
  /** The ninth shot, the coffin's own jump (351) to the first target. */
  const DESSOUS_SPRAY_JUMP = { projectile: 351, delay: 40, speed: 85, startHeight: 30, endHeight: 30, target: [0, 3] };
  const DESSOUS_RISE_OFFSETS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]];
  // Wiki: a lost smoke diamond reappears in Fareed's chamber when the player
  // walks through the gate; a lost shadow diamond reappears on the ground when
  // the player crosses back into the Damis multi-combat room.
  const SMOKE_DIAMOND_RECOVERY_TILE = new Location(3307, 9376, 0);
  const SHADOW_DIAMOND_RECOVERY_TILE = new Location(2745, 5115, 0);
  // The voice from the walls comes on entering this box (capture 243/930043: with the ring on
  // from tick 3823 the player stood at 2701-2707,5110-5113 (3893-3908), 2730,5060 (3944) and
  // 2729,5072 (3958) without it, and got it at 2730,5073 on 3959); Damis is raised on it, but
  // only goes "if you run too far" (Wiki). The
  // zone is no room (the whole dungeon is one walkable area on the cache map), so dismissing on
  // its edge removed him mid-fight and a step back raised a fresh one. He goes on leaving the
  // leash box instead: the raise zone with 10 tiles more on every side.
  const SHADOW_DIAMOND_ZONE = { minX: 2730, maxX: 2757, minY: 5071, maxY: 5125, levels: [0] };
  const DAMIS_LEASH_ZONE = { minX: 2720, maxX: 2767, minY: 5061, maxY: 5135, levels: [0] };
  const FAREED_ROOM_ZONE = { minX: 3305, maxX: 3326, minY: 9360, maxY: 9393, levels: [0] };
  // The gate's two sides: 3304 outside, 3305 (the gate's own tile, where a click from inside
  // stands) and east inside.
  const FAREED_GATE_INSIDE_X = 3305;
  const FAREED_GATE_OUTSIDE = 3304;
  const FAREED_GATE_ENTERED = 3307;

  // Boss spawns. Kamil, Damis and Dessous stand where their world spawns stood (the Wiki's
  // maps); Fareed in his arena. Kamil appears "when the player walks past the central
  // boulder" (Wiki, Kamil): the clearing of icy rocks on the path from the ice cave to the
  // ledge. Kamil goes when the player leaves the path (Quest Helper's path1/path2 zones),
  // Damis when they leave his area, Dessous when they leave the graveyard.
  // Capture tick 8344: Kamil appears at 2856,3756 nine ticks after the message, and walks in.
  const KAMIL_SPAWN = new Location(2856, 3756, 0);
  const KAMIL_RISE_TICKS = 9;
  const KAMIL_ZONE = { minX: 2845, maxX: 2876, minY: 3748, maxY: 3772, levels: [0] };
  const KAMIL_PATH_ZONE = { minX: 2817, maxX: 2903, minY: 3714, maxY: 3869, levels: [0] };
  // Damis rises two tiles west and south of the player (capture tick 3971: 2732,5088 for a player
  // at 2734,5090), twelve ticks after the voice; the nearest free tile when that one is blocked.
  const DAMIS_RISE_OFFSETS = [[-2, -2], [-2, 0], [0, -2], [-1, -1], [0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, 1]];
  const DAMIS_RISE_TICKS = 12;
  const DESSOUS_GRAVEYARD_ZONE = { minX: 3550, maxX: 3580, minY: 3388, maxY: 3415, levels: [0] };
  const BOSS_KAMIL = "kamil";
  const BOSS_DAMIS = "damis";
  const BOSS_DAMIS_SECOND = "damis-second";
  const BOSS_FAREED = "fareed";
  const BOSS_DESSOUS = "dessous";

  const LADDER_OBJECT_ID = 6560; // fd_shadowladder1 at (2547,3421)

  let quest;
  const random = () => Math.random();

  // Units (../dt1/): the shared helpers, the mirrors, the Smoke Dungeon, the Ice Path's boots, the
  // warriors' combat rules and the Stranger. They read the stage through questRef: `quest` is
  // registered at the end of this file.
  const questRef = { getStage: (player) => quest.getStage(player) };
  const dt1 = require("../dt1/Common.DesertTreasureI")(api);
  const mirrors = require("../dt1/Mirrors.DesertTreasureI")(api, { quest: questRef, stageMirrors: STAGE_MIRRORS, spent: (player) => questRef.getStage(player) >= STAGE_PLACING });
  const smokeDungeon = require("../dt1/SmokeDungeon.DesertTreasureI")(api, {
    quest: questRef,
    stageHunt: STAGE_HUNT,
    stageComplete: STAGE_COMPLETE,
    torchIds: TORCH_BITS_IDS,
    torchVarbitFirst: VARBIT_TORCH_FIRST,
    torchAttribute: ATTR_TORCHES,
  });
  const icePath = require("../dt1/IcePath.DesertTreasureI")(api);
  const dessous = require("../dt1/Dessous.DesertTreasureI")(api);
  const traps = require("../dt1/Traps.DesertTreasureI")(api);
  const bossRules = require("../dt1/Bosses.DesertTreasureI")(api);
  /** The warriors' own areas, where the Stranger never comes (Wiki, Stranger). */
  const BOSS_AREAS = [KAMIL_ZONE, DAMIS_LEASH_ZONE, FAREED_ROOM_ZONE, DESSOUS_GRAVEYARD_ZONE];
  const stranger = require("../dt1/Stranger.DesertTreasureI")(api, {
    quest: questRef,
    stageHunt: STAGE_HUNT,
    stageComplete: STAGE_COMPLETE,
    diamonds: { blood: BLOOD_DIAMOND, ice: ICE_DIAMOND, smoke: SMOKE_DIAMOND, shadow: SHADOW_DIAMOND },
    inBossArea: (location) => BOSS_AREAS.some((zone) => dt1.inZone(location, zone)),
  });

  const has = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const give = (player, itemId, amount = 1) => player.getInventory().adds(itemId, amount);
  const take = (player, itemId, amount = 1) => player.getInventory().deleteNumber(itemId, amount);
  const hasAllDiamonds = (player) => DIAMOND_IDS.every((itemId) => has(player, itemId));
  const attr = (player, key) => Number(player.getAttribute(key)) || 0;
  const setAttr = (player, key, value) => {
    player.setAttribute(key, value | 0);
    if (SUB_QUEST_ATTRS.has(key)) syncSubQuestVarbits(player);
  };
  const wearingRing = (player) =>
    player.getEquipment().get(Equipment.RING_SLOT)?.getId?.() === RING_OF_VISIBILITY;
  const hasRingAnywhere = (player) => Bank.owns(player, RING_OF_VISIBILITY);

  function questHandle(key) {
    return getRegisteredQuests().find((entry) => entry.key === key);
  }

  const sendVarbit = (player, varbitId, value) => player.getPacketSender().sendVarbit(varbitId, value);

  /**
   * Plays one of this page's transcript variants for a moment that is not a Talk-to (an
   * object, a kill). `npcId` is whoever speaks in it, for chatheads. Returns false when the
   * variant cannot be played, so the caller can fall back to plain messages.
   */
  function play(player, variant, npcId = ASGARNIA_NPC_ID, npc = null) {
    try {
      return startTranscript(api, player, npcId, PAGE, variant, null, npc) === true;
    } catch (error) {
      return false;
    }
  }

  /** Into the inventory, or onto the floor under the player when it is full. */
  function giveOrDrop(player, itemId) {
    const inventory = player.getInventory();
    if (typeof inventory.forceAdd === "function") inventory.forceAdd(player, new Item(itemId, 1));
    else give(player, itemId);
  }

  /** The noted form of `itemId`, or -1 when it has none. */
  function notedIdOf(itemId) {
    const definition = api.core.ItemDefinition?.forId?.(itemId);
    if (!definition || definition.isNoted?.()) return -1;
    const noteId = definition.getNoteId?.();
    return Number.isInteger(noteId) && noteId > 0 && noteId !== itemId ? noteId : -1;
  }

  /** The unnoted ingredient an item (noted or not) counts as, or null. */
  function supplyFor(itemId) {
    return EBLIS_SUPPLIES.find((entry) => entry.itemId === itemId || notedIdOf(entry.itemId) === itemId) ?? null;
  }

  // --- Eblis' ingredients: what has been handed over, kept across visits -----

  function suppliesGiven(player, index) {
    return (attr(player, ATTR_EBLIS_GIVEN) >>> (index * SUPPLY_BITS)) & ((1 << SUPPLY_BITS) - 1);
  }

  function setSuppliesGiven(player, index, count) {
    const shift = index * SUPPLY_BITS;
    const mask = ((1 << SUPPLY_BITS) - 1) << shift;
    setAttr(player, ATTR_EBLIS_GIVEN, (attr(player, ATTR_EBLIS_GIVEN) & ~mask) | ((count << shift) & mask));
  }

  const suppliesOwed = (player, index) => Math.max(0, EBLIS_SUPPLIES[index].quantity - suppliesGiven(player, index));
  const allSuppliesGiven = (player) => EBLIS_SUPPLIES.every((_entry, index) => suppliesOwed(player, index) === 0);

  /** Unnoted then noted copies of an ingredient the player carries. */
  function carriedSupply(player, entry) {
    const noted = notedIdOf(entry.itemId);
    return player.getInventory().getAmount(entry.itemId) + (noted > 0 ? player.getInventory().getAmount(noted) : 0);
  }

  /**
   * Hands over what the player carries of one ingredient (noted copies too, unnoted
   * first), up to what Eblis still needs. Returns how many changed hands.
   */
  function handOverSupply(player, index) {
    const entry = EBLIS_SUPPLIES[index];
    let owed = suppliesOwed(player, index);
    let handed = 0;
    for (const itemId of [entry.itemId, notedIdOf(entry.itemId)]) {
      if (itemId <= 0 || owed <= 0) continue;
      const amount = Math.min(owed, player.getInventory().getAmount(itemId));
      if (amount <= 0) continue;
      take(player, itemId, amount);
      owed -= amount;
      handed += amount;
    }
    if (handed > 0) setSuppliesGiven(player, index, suppliesGiven(player, index) + handed);
    return handed;
  }

  /** The game message for one item of an ingredient handed over (the transcript's, capture ticks 1177-1217). */
  const HAND_OVER_LINES = new Map([
    [ItemIdentifiers.MAGIC_LOGS, "You hand over a magic log."],
    [ItemIdentifiers.STEEL_BAR, "You hand over a steel bar."],
    [ItemIdentifiers.MOLTEN_GLASS, "You hand over some molten glass."],
    [ItemIdentifiers.ASHES, "You hand over some ashes."],
    [ItemIdentifiers.CHARCOAL, "You hand over some charcoal."],
    [ItemIdentifiers.BLOOD_RUNE, "You hand over a blood rune."],
    [ItemIdentifiers.BONES, "You hand over some bones."],
  ]);
  const handOverLine = (supply) => HAND_OVER_LINES.get(supply.itemId) ?? `You hand over the ${supply.noun}.`;

  /** Hands over every ingredient carried; true when anything changed hands. */
  function handOverAllSupplies(player) {
    let any = false;
    EBLIS_SUPPLIES.forEach((_entry, index) => { if (handOverSupply(player, index) > 0) any = true; });
    return any;
  }

  /** The transcript's "[X] ..." list lines with what Eblis still needs filled in. */
  function owedLines(player) {
    const owed = (noun) => suppliesOwed(player, EBLIS_SUPPLIES.findIndex((entry) => entry.noun === noun));
    const runes = owed("blood rune");
    return [
      `${owed("magic logs")} magic logs ${owed("steel bars")} steel bars ${owed("molten glass")} molten glass`,
      `${owed("bones")} bones, ${owed("ashes")} ashes, ${owed("charcoal")} charcoal and ${runes} blood rune${runes === 1 ? "" : "s"}.`,
    ];
  }

  /** Fareed's gate stays unlocked once the warm key opened it (a kill means it was opened, for older saves). */
  const fareedGateOpened = (player) => attr(player, ATTR_FAREED_GATE) !== 0 || attr(player, ATTR_SMOKE_KILLED) !== 0;

  /**
   * Malak has told the player how to kill Dessous. Saves from before the attribute: any pot
   * already made, or Dessous dead, means the plan was followed.
   */
  function malakAsked(player) {
    if (attr(player, ATTR_MALAK_ASKED) || attr(player, ATTR_DESSOUS_KILLED) || attr(player, ATTR_BLOOD_CLAIMED)) return true;
    return has(player, SILVER_POT) || [...BLESSED_POTS].some((id) => has(player, id));
  }

  const bothParentsFreed = (player) =>
    (attr(player, ATTR_ICE_PARENTS) & (FATHER_FREED | MOTHER_FREED)) === (FATHER_FREED | MOTHER_FREED);

  /** The parents handed the Ice diamond over (saves from before the attribute: both freed and the diamond had). */
  function iceDiamondGiven(player) {
    if (attr(player, ATTR_ICE_DIAMOND_GIVEN)) return true;
    if (!bothParentsFreed(player)) return false;
    return has(player, ICE_DIAMOND) || quest.getStage(player) >= STAGE_PLACED
      || (placedDiamondMask(player) & DIAMOND_PLACED_BITS[ICE_DIAMOND]) !== 0;
  }

  /** Each diamond has been earned once (live: varbit 358 goes 11 -> 12 as the fourth is handed over). */
  const allDiamondsEarned = (player) => attr(player, ATTR_SMOKE_KILLED) !== 0 && attr(player, ATTR_SHADOW_KILLED) !== 0
    && attr(player, ATTR_BLOOD_CLAIMED) !== 0 && iceDiamondGiven(player);

  /** Stage 12 once the fourth diamond is earned, whatever has been placed: Quest Helper's step 12 is "place them". */
  function checkAllDiamondsEarned(player) {
    if (quest.getStage(player) !== STAGE_HUNT || !allDiamondsEarned(player)) return;
    quest.setStage(player, STAGE_PLACING);
    // Capture tick 8884: the player's own chatbox line, once the talk that gave the diamond closes.
    dt1.whenFree(player, () => startDialogue(api, player, { npcId: ASGARNIA_NPC_ID },
      [{ player: ["I should make sure I have all four diamonds with me before speaking to Eblis again."] }]));
  }

  /** Varbit 382's value from the saved state (see TROLL_CHILD_*). */
  function trollChildState(player) {
    if (iceDiamondGiven(player)) return TROLL_CHILD_DIAMOND_GIVEN;
    if (bothParentsFreed(player)) return TROLL_CHILD_PARENTS_FREED;
    if (attr(player, ATTR_ICE_AGREED)) return attr(player, ATTR_KAMIL_KILLED) ? TROLL_CHILD_KAMIL_KILLED : 2;
    return attr(player, ATTR_ICE_SWEET) ? 1 : 0;
  }

  /** Every varbit this quest drives for multilocs/multinpcs, from durable state (login, and after changes). */
  function syncWorldVarbits(player) {
    const stage = quest.getStage(player);
    // Eblis sets the scrying glasses up east of the camp once he has every ingredient.
    // Wiki (Eblis): he stays "at the mystical mirrors after Desert Treasure I is completed".
    if (stage >= STAGE_MIRRORS) sendVarbit(player, VARBIT_MIRRORS, 1);
    if (stage < STAGE_HUNT) return;
    sendVarbit(player, VARBIT_ICE_CAVE, Math.min(ICE_CAVE_THAWED, attr(player, ATTR_ICE_TROLLS)));
    const parents = attr(player, ATTR_ICE_PARENTS);
    // The diamond is only given once both are free; the check keeps older saves right.
    const home = iceDiamondGiven(player);
    sendVarbit(player, VARBIT_FATHER_BLOCK, home || (parents & FATHER_FREED) !== 0 ? 1 : 0);
    sendVarbit(player, VARBIT_MOTHER_BLOCK, home || (parents & MOTHER_FREED) !== 0 ? 1 : 0);
    sendVarbit(player, VARBIT_TROLL_CHILD, trollChildState(player));
    const torches = attr(player, ATTR_TORCHES);
    TORCH_BITS.forEach((_id, index) => sendVarbit(player, VARBIT_TORCH_FIRST + index, (torches >> index) & 1));
    syncSubQuestVarbits(player);
  }

  /** The sub-quest varbits, from the attributes. */
  function syncSubQuestVarbits(player) {
    if (quest.getStage(player) < STAGE_HUNT) return;
    sendVarbit(player, VARBIT_FAREED_KILLED, attr(player, ATTR_SMOKE_KILLED) ? 1 : 0);
    sendVarbit(player, VARBIT_FAREED_GATE, fareedGateOpened(player) ? 1 : 0);
    sendVarbit(player, VARBIT_KAMIL_KILLED, attr(player, ATTR_KAMIL_KILLED) ? 1 : 0);
    const bargain = attr(player, ATTR_RASOLO);
    sendVarbit(player, VARBIT_RASOLO, attr(player, ATTR_SHADOW_KILLED) ? 5
      : attr(player, ATTR_DAMIS_FIRST_KILLED) ? 4
      : bargain === RASOLO_TRADED ? 3 : bargain === RASOLO_AGREED ? 2 : 0);
    sendVarbit(player, VARBIT_BANDIT_CHEST, attr(player, ATTR_CHEST_UNLOCKED) ? 1 : 0);
    sendVarbit(player, VARBIT_MALAK, attr(player, ATTR_BLOOD_CLAIMED) ? 4 : attr(player, ATTR_DESSOUS_KILLED) ? 3
      : malakAsked(player) ? 2 : attr(player, ATTR_MALAK_MET) ? 1 : 0);
  }

  /** Wiki: 50 Magic, 50 Firemaking, 53 Thieving and 10 Slayer. */
  const REQUIRED_SKILLS = [
    { skill: Skill.MAGIC, level: 50, label: "Magic" },
    { skill: Skill.FIREMAKING, level: 50, label: "Firemaking" },
    { skill: Skill.THIEVING, level: 53, label: "Thieving" },
    { skill: Skill.SLAYER, level: 10, label: "Slayer" },
  ];

  function missingSkillRequirements(player) {
    const skills = player.getSkillManager();
    return REQUIRED_SKILLS.filter((requirement) => skills.getMaxLevel(requirement.skill) < requirement.level);
  }

  function notifySkillRequirements(player) {
    for (const requirement of missingSkillRequirements(player)) {
      player.sendMessage(
        `You need a ${requirement.label} level of at least ${requirement.level} to start this quest.`
      );
    }
  }

  function meetsPrerequisites(player) {
    if (missingSkillRequirements(player).length > 0) return false;
    return PREREQUISITE_KEYS.every((key) => {
      const other = questHandle(key);
      return !other || other.isComplete(player);
    });
  }

  function digSiteActive(player) {
    const digSite = questHandle("the_dig_site");
    return Boolean(digSite && digSite.isStarted(player) && !digSite.isComplete(player));
  }

  function holyGrailActive(player) {
    const holyGrail = questHandle("holy_grail");
    return Boolean(holyGrail && holyGrail.isStarted(player) && !holyGrail.isComplete(player));
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I freed Azzanadra from the desert pyramid.</str>",
        "<str>I can now use the Ancient Magicks spellbook.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_PLACED) {
      return [
        "I placed the four diamonds in their obelisks.",
        "I must reach <col=800000>Azzanadra</col> at the heart of the pyramid.",
      ];
    }
    if (stage >= STAGE_HUNT) {
      // Struck through once carried or already in its obelisk.
      const placed = placedDiamondMask(player);
      const line = (itemId, label) =>
        has(player, itemId) || (placed & DIAMOND_PLACED_BITS[itemId]) !== 0 ? `<str>${label}</str>` : label;
      return [
        "I must recover the four Diamonds of Azzanadra:",
        line(BLOOD_DIAMOND, "Blood diamond"),
        line(ICE_DIAMOND, "Ice diamond"),
        line(SMOKE_DIAMOND, "Smoke diamond"),
        line(SHADOW_DIAMOND, "Shadow diamond"),
      ];
    }
    if (stage >= STAGE_MIRRORS) {
      return [
        "I gave Eblis the materials for the scrying glasses.",
        "I should meet him at the mirrors in the desert <col=800000>east of the Bandit Camp</col>.",
      ];
    }
    if (stage >= STAGE_MATERIALS) {
      return [
        "Eblis needs materials to make scrying mirrors:",
        // Struck through once handed over, or once the rest of it is carried (noted counts too).
        ...EBLIS_SUPPLIES.map((entry, index) => {
          const owed = suppliesOwed(player, index);
          return owed === 0 || carriedSupply(player, entry) >= owed ? `<str>${entry.label}</str>` : entry.label;
        }),
      ];
    }
    if (stage >= STAGE_ASKED) {
      return ["The bartender told me of the four diamonds.", "I should ask <col=800000>Eblis</col> in the Bandit Camp how to locate them."];
    }
    if (stage >= STAGE_BANDITS) {
      return ["The translation points to the Bandit Camp.", "I should buy a <col=800000>Bandit's brew</col> and question the bartender."];
    }
    if (stage >= STAGE_AGREED) {
      return ["Asgarnia Smith and I agreed to hunt the treasure together.", "I should head to the <col=800000>Bandit Camp</col> south of the Bedabin Camp."];
    }
    if (stage >= STAGE_TRANSLATION_DELIVERED) {
      return ["I showed Asgarnia Smith the translation.", "I should speak to him again about the treasure."];
    }
    if (stage >= STAGE_TRANSLATION_RECEIVED) {
      return ["Terry Balando translated the desert etchings.", "I should show the translation to the <col=800000>Asgarnia Smith</col>."];
    }
    if (stage >= STAGE_ETCHINGS_GIVEN) {
      return ["I gave the etchings to <col=800000>Terry Balando</col> at the Dig Site.", "I should ask him again for the translation."];
    }
    if (stage >= STAGE_STARTED) {
      return ["The Asgarnia Smith found ancient etchings in the desert.", "I should take them to <col=800000>Terry Balando</col> at the Dig Site."];
    }
    return ["I can start this quest by talking to <col=800000>Asgarnia Smith</col> at the <col=800000>Bedabin Camp</col>."];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.MAGIC, 20000);
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  function asgarniaVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "after-desert-treasure-i";
    if (stage >= STAGE_PLACED) return "the-ancient-pyramid-after-replacing-the-diamonds-before-going-inside-asgarnia-smith";
    if (stage >= STAGE_ASKED) {
      return hasAllDiamonds(player)
        ? "the-ancient-pyramid-talking-to-asgarnia-with-all-the-diamonds"
        : "enchanting-the-mirrors-talking-to-asgarnia-after-learning-about-the-diamonds-of-azzanadra";
    }
    if (stage >= STAGE_AGREED) return "enchanting-the-mirrors-talking-to-asgarnia-after-agreeing-to-hunt-for-treasure";
    if (stage === STAGE_TRANSLATION_DELIVERED) return "enchanting-the-mirrors-talking-to-asgarnia-after-delivering-the-translation";
    if (stage === STAGE_TRANSLATION_RECEIVED) return "enchanting-the-mirrors-talking-to-asgarnia-after-receiving-the-translation";
    if (stage >= STAGE_STARTED) return "enchanting-the-mirrors-talking-to-asgarnia-after-starting-the-quest";
    return meetsPrerequisites(player)
      ? "enchanting-the-mirrors-talking-to-asgarnia-with-the-required-quests"
      : "enchanting-the-mirrors-talking-to-asgarnia-without-the-required-quests";
  }

  function terryVariant(player) {
    const stage = quest.getStage(player);
    // Terry is The Dig Site's expert until it is finished, and Desert Treasure
    // only needs him once its own etchings/translation chain has started.
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE || digSiteActive(player)) return null;
    if (stage < STAGE_TRANSLATION_RECEIVED) {
      if (has(player, ETCHINGS)) return "enchanting-the-mirrors-talking-to-terry";
      return "enchanting-the-mirrors-talking-to-terry-after-delivering-the-etchings";
    }
    if (stage === STAGE_TRANSLATION_RECEIVED) {
      return has(player, TRANSLATION)
        ? "enchanting-the-mirrors-talking-to-terry-after-receiving-the-translation"
        : "enchanting-the-mirrors-talking-to-terry-after-losing-the-translation";
    }
    return "enchanting-the-mirrors-talking-to-terry-after-delivering-his-translation";
  }

  function bartenderVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "after-completing-desert-treasure-i";
    if (stage < STAGE_AGREED) return null;
    if (stage <= STAGE_BANDITS) {
      if (has(player, BANDITS_BREW)) {
        if (stage < STAGE_BANDITS) quest.setStage(player, STAGE_BANDITS);
        return "enchanting-the-mirrors-talking-to-the-bartender-after-buying-a-drink";
      }
      return "enchanting-the-mirrors-talking-to-the-bartender";
    }
    if (stage <= STAGE_MIRRORS) {
      return "enchanting-the-mirrors-talking-to-the-bartender-after-asking-about-the-diamonds-and-before-talking-to-eblis";
    }
    return "enchanting-the-mirrors-talking-to-the-bartender-after-buying-a-drink";
  }

  /** Players whose last talk to Eblis handed some ingredients over (answers "If the player has some ingredients"). */
  const eblisTookSome = new WeakSet();

  /** Every ingredient is in: the stage moves on and the mirrors go up east of the camp. */
  function finishSupplies(player) {
    quest.setStage(player, STAGE_MIRRORS);
    syncWorldVarbits(player);
  }

  function eblisVariant(player, npcId) {
    const stage = quest.getStage(player);
    const atMirrors = EBLIS_MIRROR_IDS.has(npcId);
    if (stage >= STAGE_COMPLETE) {
      // Staff bought: his own page's talk (the ancient icon offer) replaces the quest page's short greeting.
      return attr(player, ATTR_STAFF_BOUGHT)
        ? { page: "Eblis", variant: "standard-dialogue-after-buying-the-ancient-staff" }
        : "post-quest-eblis";
    }
    if (stage >= STAGE_PLACED) return "the-ancient-pyramid-after-replacing-the-diamonds-before-going-inside-eblis";
    if (stage >= STAGE_HUNT) {
      if (hasAllDiamonds(player)) return "the-ancient-pyramid-talking-to-eblis-with-four-diamonds";
      const owned = DIAMOND_IDS.filter((itemId) => has(player, itemId)).length;
      if (owned === 1) return "the-ancient-pyramid-talking-to-eblis-with-one-diamond";
      if (owned === 2) return "the-ancient-pyramid-talking-to-eblis-with-two-diamonds";
      if (owned === 3) return "the-ancient-pyramid-talking-to-eblis-with-three-diamonds";
      return atMirrors
        ? "enchanting-the-mirrors-talking-to-eblis-at-the-mirrors"
        : "enchanting-the-mirrors-talking-to-eblis-again-after-giving-all-ingredients";
    }
    if (stage === STAGE_MIRRORS) {
      // Only Eblis at the mirrors starts the hunt; in the camp he sends the player east.
      if (!atMirrors) return "enchanting-the-mirrors-talking-to-eblis-again-after-giving-all-ingredients";
      quest.setStage(player, STAGE_HUNT);
      syncWorldVarbits(player);
      return "enchanting-the-mirrors-talking-to-eblis-at-the-mirrors";
    }
    if (stage === STAGE_MATERIALS) {
      // Whatever the player carries of the ingredients (noted too) is handed over; Eblis keeps count.
      eblisTookSome.delete(player);
      if (handOverAllSupplies(player)) eblisTookSome.add(player);
      if (allSuppliesGiven(player)) {
        finishSupplies(player);
        return "enchanting-the-mirrors-talking-to-eblis-after-giving-all-ingredients";
      }
      return "enchanting-the-mirrors-talking-to-eblis-after-agreeing-to-get-ingredients";
    }
    if (stage === STAGE_ASKED) {
      return "enchanting-the-mirrors-talking-to-eblis-after-asking-the-bartender-about-the-diamonds";
    }
    if (stage >= STAGE_BANDITS) {
      return "enchanting-the-mirrors-talking-to-eblis-before-asking-the-bartender-about-the-diamonds";
    }
    return null;
  }

  /** Players who asked Rasolo about the diamonds, so the next Yes/No answers his bargain. */
  const rasoloAsked = new WeakSet();

  function rasoloVariant(player) {
    // A question asked in an earlier talk is no longer pending: this talk's own Yes/No (his
    // wares) must not answer it.
    rasoloAsked.delete(player);
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-desert-treasure-i";
    if (stage < STAGE_HUNT) return null;
    if (has(player, SHADOW_DIAMOND)) return "shadow-diamond-talking-to-rasolo-again";
    if (stage < STAGE_PLACED && has(player, GILDED_CROSS) && attr(player, ATTR_RASOLO) !== RASOLO_TRADED) {
      take(player, GILDED_CROSS);
      if (!hasRingAnywhere(player)) give(player, RING_OF_VISIBILITY);
      setAttr(player, ATTR_RASOLO, RASOLO_TRADED);
      player.sendMessage("Rasolo trades you the Ring of Visibility.");
      return "shadow-diamond-returning-to-rasolo";
    }
    // Once the cross is traded he only asks how the hunt goes; a lost ring is replaced
    // inside that conversation ("Then by all means, take another.").
    const bargain = attr(player, ATTR_RASOLO);
    // Saves from before the bargain was recorded: a Damis kill means the ring was traded.
    if (bargain === RASOLO_TRADED || hasRingAnywhere(player) || attr(player, ATTR_SHADOW_KILLED)) return "shadow-diamond-talking-to-rasolo-again";
    if (bargain === RASOLO_AGREED) return "shadow-diamond-talking-to-rasolo-after-agreeing-to-help-him";
    if (bargain === RASOLO_DECLINED) {
      rasoloAsked.add(player); // this variant jumps straight to his bargain
      return "shadow-diamond-talking-to-rasolo-after-declining-to-help-him";
    }
    return "shadow-diamond-talking-to-rasolo";
  }

  /**
   * "I will take that silver pot from you as well, humans are not meant to possess such artefacts."
   * Wiki: Malak takes the pots from the bank too, and again when a lost diamond is reclaimed.
   */
  function confiscatePots(player) {
    const banks = (player.getBanks?.() ?? []).filter((bank, tab) => bank && tab !== Bank.BANK_SEARCH_TAB_INDEX);
    for (const potId of [SILVER_POT, ...BLESSED_POTS]) {
      const carried = player.getInventory().getAmount(potId);
      if (carried > 0) take(player, potId, carried);
      for (const bank of banks) {
        const banked = bank.getAmount?.(potId) ?? 0;
        if (banked > 0) bank.delete(potId, banked);
      }
    }
  }

  function malakVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-desert-treasure-i";
    if (stage < STAGE_HUNT) return null;
    if (has(player, BLOOD_DIAMOND)) return "blood-diamond-talking-to-malak-after-obtaining-the-blood-diamond";
    if (attr(player, ATTR_DESSOUS_KILLED)) {
      // `adds` never says whether the item fitted, so a full inventory used to lose the
      // handover while the message still played: it lands under the player instead.
      // Capture: the diamond lands with Malak's "Do not take that tone..." line; no game message.
      giveOrDrop(player, BLOOD_DIAMOND);
      confiscatePots(player);
      if (!attr(player, ATTR_BLOOD_CLAIMED)) {
        setAttr(player, ATTR_BLOOD_CLAIMED, 1);
        checkAllDiamondsEarned(player);
        return "blood-diamond-talking-to-malak-after-defeating-dessous";
      }
      // Wiki (Stranger): a reclaimed Blood diamond starts his timer.
      stranger.arm(player, "blood");
      return "blood-diamond-talking-to-malak-after-losing-the-blood-diamond";
    }
    if (has(player, BLESSED_POT) && !attr(player, ATTR_POT_BLOODED)) {
      malakTakesBlood(player);
      return "blood-diamond-talking-to-malak-with-the-blessed-pot";
    }
    if (attr(player, ATTR_MALAK_MET)) return "blood-diamond-talking-to-malak-after-agreeing-to-kill-dessous";
    setAttr(player, ATTR_MALAK_MET, 1);
    return "blood-diamond-talking-to-malak";
  }

  function highPriestVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE || stage < STAGE_HUNT || holyGrailActive(player)) return null;
    const deviousMindsStage = { player, key: "devious_minds", stage: 0 };
    api.emitCustomEvent("quest:get-stage", deviousMindsStage);
    if (deviousMindsStage.stage >= 6 && deviousMindsStage.stage < 9) return null;
    if (has(player, SILVER_POT)) {
      take(player, SILVER_POT);
      if (!has(player, BLESSED_POT)) give(player, BLESSED_POT);
      setAttr(player, ATTR_POT_BLOODED, 0);
      setAttr(player, ATTR_POT_GARLIC, 0);
      setAttr(player, ATTR_POT_SPICE, 0);
      player.sendMessage("The High Priest blesses your silver pot.");
      // Ruantun's pot comes empty: the "is that BLOOD?" variant is for a pot already holding blood,
      // which this quest's order (bless first, then Malak's blood) never makes.
      return "blood-diamond-talking-to-the-high-priest";
    }
    return "blood-diamond-talking-to-the-high-priest";
  }

  function trollChildVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-desert-treasure-i";
    if (stage < STAGE_HUNT) return null;
    if (has(player, ICE_DIAMOND)) return "ice-diamond-talking-to-the-troll-child-after-receiving-the-ice-diamond";
    if (iceDiamondGiven(player)) {
      giveOrDrop(player, ICE_DIAMOND);
      player.sendMessage("The troll child gives you another Diamond of Ice.");
      return "ice-diamond-talking-to-the-troll-child-after-losing-the-ice-diamond";
    }
    // Both parents freed, their talk cut short before he handed the diamond over: it plays again.
    if (bothParentsFreed(player)) return PARENTS_FREED_VARIANT;
    if (attr(player, ATTR_ICE_AGREED)) return "ice-diamond-talking-to-the-troll-child-after-agreeing-to-help";
    if (attr(player, ATTR_ICE_SWEET)) return "ice-diamond-talking-to-the-troll-child-after-giving-them-sweet-food";
    return "ice-diamond-talking-to-the-troll-child";
  }

  function trollParentVariant(player, npcId) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-desert-treasure-i";
    if (stage < STAGE_HUNT) return null;
    const freed = attr(player, ATTR_ICE_PARENTS) & (FATHER_FREED | MOTHER_FREED);
    if (!freed) return null;
    if (freed !== (FATHER_FREED | MOTHER_FREED)) {
      return npcId === TROLL_FATHER_ID
        ? "ice-diamond-talking-to-the-troll-father-before-freeing-the-troll-mother"
        : "ice-diamond-talking-to-the-troll-mother-before-freeing-the-troll-father";
    }
    // Once they have handed the diamond over they are at home, by the ice gate.
    if (iceDiamondGiven(player)) {
      return npcId === TROLL_FATHER_ID
        ? "ice-diamond-talking-to-the-troll-father-at-the-ice-gate"
        : "ice-diamond-talking-to-the-troll-mother-at-the-ice-gate";
    }
    // Their talk after the second block was cut short: it plays again (iceParentsLine hands the diamond over).
    return PARENTS_FREED_VARIANT;
  }

  const PARENTS_FREED_VARIANT = "ice-diamond-talking-to-the-troll-parents-after-freeing-them";

  /**
   * Wiki: "After freeing the troll parents, they will take you back outside the gate and give you
   * the ice diamond." Live (reviewer's recording): the talk starts on the second smash, the player
   * is moved beside the child, and he hands the diamond over on his "Here ya go!".
   */
  /** Continue on the father's line to the child's: 8848 to 8852 in the capture. */
  const TROLL_LIFT_PAUSE = 4;
  /** The move comes three ticks after Continue (8851); the fade is always taken down by the end. */
  const TROLL_LIFT_MOVE = 3;
  const TROLL_LIFT_CLEAR = 8;

  function liftToChild(player) {
    dt1.fade(player, true);
    dt1.later(player, TROLL_LIFT_MOVE, () => {
      if (died(player)) return;
      player.moveTo(TROLL_CHILD_LANDING.clone());
      icePath.checkBoots({ player });
    });
    dt1.later(player, TROLL_LIFT_CLEAR, () => dt1.closeFade(player));
  }

  function iceParentsLine(request) {
    const { player, text } = request;
    // Matched on the lines themselves (only this variant has them): a transcript the quest starts
    // itself (play) carries no `playing`.
    if (typeof text !== "string" || !player) return;
    if (quest.getStage(player) < STAGE_HUNT || quest.getStage(player) >= STAGE_COMPLETE) return;
    if (!bothParentsFreed(player) || iceDiamondGiven(player)) return;
    // Capture (ticks 8845-8852): the father's "Let's get out..." shows at 8845; Continue (8848)
    // closes the chat and fades the screen out; the player is beside the child at 8851 and the
    // child's first line shows at 8852, lifting the fade. Nothing starts until Continue, so a chat
    // closed on the father's line leaves the player on the bridge with the screen as it was; once
    // it has started, the move and a last close of the fade run on their own timers.
    if (text.startsWith("Let's get out of this terrible place")) {
      request.pauseTicks = TROLL_LIFT_PAUSE;
      request.after = () => liftToChild(player);
      return;
    }
    if (text.startsWith("Mommy! Daddy!")) {
      request.before = () => {
        dt1.fade(player, false);
        dt1.later(player, 2, () => dt1.closeFade(player));
      };
      return;
    }
    if (!text.startsWith("Here ya go")) return;
    request.before = () => {
      if (iceDiamondGiven(player)) return;
      giveOrDrop(player, ICE_DIAMOND);
      setAttr(player, ATTR_ICE_DIAMOND_GIVEN, 1);
      syncWorldVarbits(player);
      // Capture tick 8873: the diamond lands with the child's line, without a game message.
      stranger.arm(player, "ice");
      checkAllDiamondsEarned(player);
    };
  }

  function selectVariant({ npcId, player }) {
    if (ASGARNIA_IDS.has(npcId)) return asgarniaVariant(player);
    if (npcId === TERRY_NPC_ID) return terryVariant(player);
    if (npcId === BARTENDER_NPC_ID) return bartenderVariant(player);
    if (EBLIS_IDS.has(npcId)) return eblisVariant(player, npcId);
    if (npcId === RASOLO_NPC_ID) return rasoloVariant(player);
    if (npcId === MALAK_NPC_ID) return malakVariant(player);
    if (npcId === RUANTUN_NPC_ID) return selectRuantunVariant(player);
    if (HIGH_PRIEST_IDS.has(npcId)) return highPriestVariant(player);
    if (TROLL_CHILD_IDS.has(npcId)) return trollChildVariant(player);
    if (npcId === TROLL_FATHER_ID || npcId === TROLL_MOTHER_ID) return trollParentVariant(player, npcId);
    if (AZZANADRA_IDS.has(npcId)) {
      // The cache shows Azzanadra here only at stages 13-14 (multinpc 1973); once freed he
      // has left ("now I must leave you"), so the completion talk is never replayed.
      const stage = quest.getStage(player);
      return stage >= STAGE_PLACED && stage < STAGE_COMPLETE ? "the-ancient-pyramid-talking-to-azzanadra" : null;
    }
    return null;
  }

  function selectRuantunVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return { page: "Ruantun" };
    if (stage < STAGE_HUNT) return null;
    // Wiki: "Make sure to ask Malak how to kill Dessous before you go to Ruantun or he won't make
    // the silver pot for you." Until then he is his own page.
    if (!malakAsked(player)) return { page: "Ruantun" };
    // The bar becomes a pot when the transcript's "If the player has a silver bar." branch
    // plays (handleCondition), so the branch is chosen while the bar is still carried.
    return "blood-diamond-talking-to-ruantun";
  }

  function ruantunCraftsPot(player) {
    if (quest.getStage(player) < STAGE_HUNT || !has(player, SILVER_BAR) || !malakAsked(player)) return;
    if (has(player, SILVER_POT) || [...BLESSED_POTS].some((id) => has(player, id))) return;
    take(player, SILVER_BAR);
    give(player, SILVER_POT);
    setAttr(player, ATTR_POT_BLOODED, 0);
    setAttr(player, ATTR_POT_GARLIC, 0);
    setAttr(player, ATTR_POT_SPICE, 0);
    player.sendMessage("Ruantun crafts you a silver pot.");
  }

  // ==========================================================================
  // Prose conditions, choices and transcript actions
  // ==========================================================================

  function answerCondition({ player, npcId, text }) {
    if (!DIALOGUE_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    if (value.includes("without the required skill levels")) return !meetsPrerequisites(player);
    if (value.includes("650 coins")) {
      if (value.includes("doesn't")) return !has(player, COINS, 650);
      return has(player, COINS, 650);
    }
    if (value.includes("without all standing torches lit")) return (attr(player, ATTR_TORCHES) & 0xf) !== 0xf;
    if (value.includes("with all standing torches lit")) return (attr(player, ATTR_TORCHES) & 0xf) === 0xf;
    if (value.includes("without the warm key")) return !has(player, WARM_KEY);
    if (value.includes("with the warm key")) return has(player, WARM_KEY);
    if (value.includes("doesn't have the etchings") || value.includes("lost the etchings")) return !has(player, ETCHINGS);
    if (value.includes("etchings")) return has(player, ETCHINGS);
    if (value.includes("doesn't have the translation") || value.includes("lost the translation")) return !has(player, TRANSLATION);
    if (value.includes("translation")) return has(player, TRANSLATION);
    if (value.includes("has a silver bar")) return has(player, SILVER_BAR);
    if (value.includes("doesn't have a silver bar")) return !has(player, SILVER_BAR);
    if (value.includes("ring of visibility") && value.includes("inventory or bank")) {
      const hasRing = hasRingAnywhere(player);
      if (value.includes("does not have")) {
        const inventoryFull = player.getInventory().isFull?.() === true;
        return value.includes("inventory is full") ? !hasRing && inventoryFull : !hasRing && !inventoryFull;
      }
      return hasRing;
    }
    if (value.includes("lost the ring")) return !hasRingAnywhere(player);
    // Malak's opening: four branches on the Ring of Charos(a) worn and The Blood Moon Rises done.
    if (value.includes("ring of charos")) {
      const wearing = player.getEquipment().get(Equipment.RING_SLOT)?.getId?.() === RING_OF_CHAROS_A;
      const ringMatches = value.includes("not wearing") ? !wearing : wearing;
      return ringMatches && (!value.includes("blood moon rises") || questComplete(player, "the_blood_moon_rises"));
    }
    if (value.includes("blood moon rises")) {
      const done = questComplete(player, "the_blood_moon_rises");
      return value.includes("not completed") ? !done : done;
    }
    if (value.includes("has some ingredients")) return eblisTookSome.has(player);
    if (value.includes("does not have an ancient staff")) return !has(player, ANCIENT_STAFF);
    if (value.includes("has an ancient staff")) return has(player, ANCIENT_STAFF);
    if (value.includes("ancient icon is in")) return has(player, ANCIENT_ICON);
    // Eblis' ancient staff, after the quest.
    if (value.includes("enough gold")) {
      const affords = has(player, COINS, ANCIENT_STAFF_PRICE);
      return value.includes("doesn't") ? !affords : affords;
    }
    if (value.includes("vampyre slayer")) {
      if (value.includes("not completed")) return !questComplete(player, "vampyre_slayer");
      return questComplete(player, "vampyre_slayer");
    }
    if (value.includes("full inventory")) return player.getInventory().isFull?.() === true;
    return null;
  }

  function questComplete(player, key) {
    const handle = questHandle(key);
    return Boolean(handle && handle.isComplete(player));
  }

  function handleChoice({ player, npcId, option }) {
    const label = String(option ?? "");
    if (ASGARNIA_IDS.has(npcId)) {
      if (quest.getStage(player) === STAGE_TRANSLATION_DELIVERED && /help him/i.test(label)) {
        quest.setStage(player, STAGE_AGREED);
      }
      return;
    }
    if (EBLIS_IDS.has(npcId)) {
      if (/will go get those/i.test(label) && quest.getStage(player) === STAGE_ASKED) {
        quest.setStage(player, STAGE_MATERIALS);
      }
      return;
    }
    if (npcId === RASOLO_NPC_ID) {
      // His first menu has its own Yes/No (his wares); the bargain's Yes/No follows the diamond question.
      if (/diamonds of azzanadra/i.test(label)) {
        rasoloAsked.add(player);
      } else if (rasoloAsked.has(player) && /^(yes|no)$/i.test(label.trim()) && attr(player, ATTR_RASOLO) !== RASOLO_TRADED) {
        rasoloAsked.delete(player);
        setAttr(player, ATTR_RASOLO, /^yes$/i.test(label.trim()) ? RASOLO_AGREED : RASOLO_DECLINED);
      }
      return;
    }
    if (npcId === MALAK_NPC_ID) {
      // "How can I kill Dessous?" (first talk) / "How do I kill Dessous again?": his plan, the pot from Ruantun.
      if (/how (can|do) i kill dessous/i.test(label) && quest.getStage(player) >= STAGE_HUNT && !attr(player, ATTR_MALAK_ASKED)) {
        setAttr(player, ATTR_MALAK_ASKED, 1);
      }
      return;
    }
    if (BARTENDER_NPC_ID === npcId) {
      if (/four diamonds/i.test(label) && quest.getStage(player) === STAGE_BANDITS) {
        quest.setStage(player, STAGE_ASKED);
      }
      return;
    }
    if (TROLL_CHILD_IDS.has(npcId)) {
      if (/^yes/i.test(label) && attr(player, ATTR_ICE_SWEET) && quest.getStage(player) >= STAGE_HUNT) {
        setAttr(player, ATTR_ICE_AGREED, 1);
        sendVarbit(player, VARBIT_TROLL_CHILD, 2);
      }
      return;
    }
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!ASGARNIA_IDS.has(npcId) || hook !== START_HOOK) return;
    if (quest.getStage(player) < STAGE_STARTED) {
      if (!meetsPrerequisites(player)) {
        notifySkillRequirements(player);
        return;
      }
      setAttr(player, ATTR_STAGE_VERSION, 1);
      quest.setStage(player, STAGE_STARTED);
    }
  }

  /** A transcript condition was chosen: run the hand-in it represents. */
  function handleCondition({ player, npcId, text }) {
    const value = String(text ?? "");
    if (npcId === TERRY_NPC_ID && /has the etchings/i.test(value)) {
      take(player, ETCHINGS);
      if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_ETCHINGS_GIVEN);
      return;
    }
    if (npcId === RUANTUN_NPC_ID && /has a silver bar/i.test(value) && !/doesn't/i.test(value)) {
      ruantunCraftsPot(player);
      return;
    }
    if (EBLIS_IDS.has(npcId) && /has enough gold/i.test(value) && quest.getStage(player) >= STAGE_COMPLETE) {
      if (!has(player, COINS, ANCIENT_STAFF_PRICE)) return;
      take(player, COINS, ANCIENT_STAFF_PRICE);
      giveOrDrop(player, ANCIENT_STAFF);
      setAttr(player, ATTR_STAFF_BOUGHT, 1);
    }
  }

  /** Eblis' list of what he still needs: the transcript leaves the amounts as [X]. */
  function fillOwedAmounts(request) {
    if (!EBLIS_IDS.has(request.npcId) || typeof request.text !== "string" || !request.text.includes("[X]")) return;
    const [materials, spell] = owedLines(request.player);
    request.text = /magic logs/.test(request.text) ? materials : spell;
  }

  /**
   * Rasolo's lost-ring branch during the hunt ("shadow-diamond-talking-to-rasolo-again", condition
   * "If the player lost the ring of visibility:") is only his lines, with no hand-out step: the
   * transcript's "receive" step (RdQo2r) is in his post-quest page only. So the ring is handed over
   * on his "take another" line here, onto the floor when the inventory is full (that branch has no
   * full-inventory lines). Without this, a ring lost during the hunt (on death, say) could not be replaced.
   * Keyed on the stage, not the variant being played (not every way of starting a transcript names
   * it): the post-quest page, with its own hand-out, plays from STAGE_COMPLETE.
   */
  function replaceLostRing(request) {
    const { player, npcId, text } = request;
    if (npcId !== RASOLO_NPC_ID) return;
    const stage = quest.getStage(player);
    if (stage < STAGE_HUNT || stage >= STAGE_COMPLETE) return;
    if (typeof text !== "string" || !text.startsWith("Then by all means, take another.")) return;
    if (hasRingAnywhere(player)) return;
    giveOrDrop(player, RING_OF_VISIBILITY);
    player.sendMessage("Rasolo gives you another Ring of Visibility.");
  }

  function handleAction(actionEvent) {
    const { player, npcId, stepId } = actionEvent;
    // The quest page and Eblis' own page use different steps before and after the staff sale.
    if (stepId === "n9xTDe" || stepId === "ZyuH4y") {
      // "Eblis gives you a little signet.": one signet, and only into a pack with room. Already
      // carrying one, or a full pack: not told a hand-over happened — a short inferred line instead,
      // so the option does not end silently.
      if (has(player, ANCIENT_SIGNET)) {
        actionEvent.handled = true;
        player.sendMessage("You already have an Ancient signet.");
        return;
      }
      if (player.getInventory().isFull?.() === true) {
        actionEvent.handled = true;
        player.sendMessage("You haven't got enough room for it.");
        return;
      }
      give(player, ANCIENT_SIGNET);
      return;
    }
    if (stepId === "98G5-C") {
      // "You've been given an Ancient sceptre.": staff and icon combine, irreversibly.
      if (has(player, ANCIENT_STAFF) && has(player, ANCIENT_ICON)) {
        take(player, ANCIENT_STAFF);
        take(player, ANCIENT_ICON);
        give(player, ANCIENT_SCEPTRE);
      }
      actionEvent.handled = true;
      return;
    }
    if (stepId === "aHOat3") {
      // The transcript's own message plays; the pouring itself is pourPot's.
      if (has(player, COMPLETE_POT)) pourPot(player);
      return;
    }
    if (stepId === "7b8J8F") {
      player.sendMessage("There is nothing in the pot to pour onto the grave.");
      actionEvent.handled = true;
      return;
    }
    if (stepId === "cuuk36") {
      reclaimSmokeDiamond(player);
      actionEvent.handled = true;
      return;
    }
    if (stepId === "QDAL6X") {
      if (!has(player, SMOKE_DIAMOND)) {
        give(player, SMOKE_DIAMOND);
        player.sendMessage("You take the Diamond of Smoke from the ashes of the warrior.");
      }
      actionEvent.handled = true;
      return;
    }
    if (npcId === RASOLO_NPC_ID && stepId === "RdQo2r") {
      if (!hasRingAnywhere(player) && player.getInventory().isFull?.() !== true) {
        give(player, RING_OF_VISIBILITY);
        player.sendMessage("Rasolo gives you another Ring of Visibility.");
      }
      actionEvent.handled = true;
      return;
    }
    if (stepId === "n513zs" || stepId === "PoD0Nh") {
      if (!has(player, ETCHINGS)) give(player, ETCHINGS);
      actionEvent.handled = true;
      return;
    }
    if (stepId === "4k_Mh4" || stepId === "sAesSI") {
      if (!has(player, TRANSLATION)) give(player, TRANSLATION);
      if (quest.getStage(player) < STAGE_TRANSLATION_RECEIVED) {
        quest.setStage(player, STAGE_TRANSLATION_RECEIVED);
      }
      actionEvent.handled = true;
      return;
    }
    if (stepId === "PGjjqb") {
      // Capture ticks 460-475: "Read book" opens the translation; the player keeps it, and
      // Asgarnia asks again on the next talk ("Don't read book" hands it over). Nothing follows in
      // the transcript; `wait` closes the chatbox without the closing that would shut the book.
      actionEvent.handled = true;
      actionEvent.wait = () => readTranslation(player);
      return;
    }
    if (stepId === "SV5eWc") {
      if (has(player, TRANSLATION)) take(player, TRANSLATION);
      if (quest.getStage(player) < STAGE_TRANSLATION_DELIVERED) {
        quest.setStage(player, STAGE_TRANSLATION_DELIVERED);
      }
      actionEvent.handled = true;
      return;
    }
    if (stepId === "sRlaoo") {
      if (!has(player, BANDITS_BREW)) give(player, BANDITS_BREW);
      if (quest.getStage(player) < STAGE_BANDITS) quest.setStage(player, STAGE_BANDITS);
      actionEvent.handled = true;
      return;
    }
    if (stepId === "vIMkMd") {
      take(player, COINS, 650);
      actionEvent.handled = true;
      return;
    }
    if (stepId === COMPLETE_ACTION_ID && AZZANADRA_IDS.has(npcId)) {
      actionEvent.handled = true;
      if (quest.isComplete(player)) return;
      // Capture ticks 9953-9959: the scroll comes up after Azzanadra's last line, and the player's
      // line, the transcript's last, only once it is closed (completionScrollClosed). The chat
      // ends here: an open one would hold the scroll back.
      actionEvent.end = true;
      afterScroll.add(player);
      quest.complete(player);
    }
  }

  // ==========================================================================
  // Item hand-ins
  // ==========================================================================

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    const supply = supplyFor(itemId);
    if (EBLIS_IDS.has(npcId) && supply && quest.getStage(player) === STAGE_MATERIALS) {
      // Any amount, noted or not; Eblis keeps count across visits.
      event.handled = true;
      const index = EBLIS_SUPPLIES.indexOf(supply);
      const handed = handOverSupply(player, index);
      // Capture ticks 1216-1223: the last ingredient is thanked for like the others; Eblis takes
      // the stage on to the mirrors when he is next spoken to (eblisVariant).
      if (handed > 0) {
        // Capture ticks 1177-1217: one "You hand over ..." per item; the transcript's lines say it once.
        const line = handOverLine(supply);
        for (let more = 1; more < handed; more++) player.sendMessage(line);
        if (!play(player, supply.variant, npcId, event.npc)) player.sendMessage(line);
      } else if (allSuppliesGiven(player)) {
        finishSupplies(player);
        play(player, "enchanting-the-mirrors-talking-to-eblis-after-giving-all-ingredients", npcId, event.npc);
      } else {
        // He has enough of that one: he lists what is still missing.
        play(player, "enchanting-the-mirrors-talking-to-eblis-after-agreeing-to-get-ingredients", npcId, event.npc);
      }
      return;
    }
    if (TROLL_CHILD_IDS.has(npcId) && quest.getStage(player) >= STAGE_HUNT && quest.getStage(player) < STAGE_COMPLETE
      && !attr(player, ATTR_ICE_SWEET)) {
      event.handled = true;
      if (!SWEET_FOODS.has(itemId)) {
        if (!play(player, "ice-diamond-giving-the-troll-child-an-item-other-than-sweet-food", npcId, event.npc)) {
          player.sendMessage("It doesn't look like that will cheer him up at all...");
        }
        return;
      }
      take(player, itemId);
      setAttr(player, ATTR_ICE_SWEET, 1);
      sendVarbit(player, VARBIT_TROLL_CHILD, 1);
      play(player, "ice-diamond-giving-the-troll-child-sweet-food", npcId, event.npc);
      return;
    }
    if (npcId === RUANTUN_NPC_ID && itemId === SILVER_BAR && quest.getStage(player) >= STAGE_HUNT
      && quest.getStage(player) < STAGE_COMPLETE && malakAsked(player)
      && !has(player, SILVER_POT) && ![...BLESSED_POTS].some((id) => has(player, id))) {
      ruantunCraftsPot(player);
      event.handled = true;
      return;
    }
    if (HIGH_PRIEST_IDS.has(npcId) && itemId === SILVER_POT && quest.getStage(player) >= STAGE_HUNT) {
      take(player, SILVER_POT);
      if (!has(player, BLESSED_POT)) give(player, BLESSED_POT);
      setAttr(player, ATTR_POT_BLOODED, 0);
      setAttr(player, ATTR_POT_GARLIC, 0);
      setAttr(player, ATTR_POT_SPICE, 0);
      player.sendMessage("The High Priest blesses your silver pot.");
      event.handled = true;
      return;
    }
    if (npcId === MALAK_NPC_ID && itemId === BLESSED_POT && quest.getStage(player) >= STAGE_HUNT
      && !attr(player, ATTR_POT_BLOODED)) {
      malakTakesBlood(player, event.npc);
      event.handled = true;
    }
  }

  /** Malak's cut (capture ticks 6366-6367): his 1264 and sound 1484 with the message and the pot; the 5 damage the tick after. */
  const MALAK_CUT = { animation: 1264, sound: 1484, damage: 5, hurtSound: 521, hurtSoundDelay: 20 };

  function malakTakesBlood(player, npc = null) {
    take(player, BLESSED_POT);
    give(player, BLOOD_POT);
    setAttr(player, ATTR_POT_BLOODED, 1);
    player.sendMessage("Malak cuts you and pours some of your blood into the pot.");
    npc?.performAnimation?.(new Animation(MALAK_CUT.animation));
    sound(player, MALAK_CUT.sound);
    dt1.later(player, 1, () => {
      if (player.isRegistered?.() === false) return;
      player.getCombat?.()?.getHitQueue?.()?.addPendingDamage?.([new HitDamage(MALAK_CUT.damage, HitMask.RED)]);
      sound(player, MALAK_CUT.hurtSound, MALAK_CUT.hurtSoundDelay);
    });
  }

  const DIAMOND_PLACED_BITS = {
    [SMOKE_DIAMOND]: 1,
    [SHADOW_DIAMOND]: 2,
    [ICE_DIAMOND]: 4,
    [BLOOD_DIAMOND]: 8,
  };
  const DIAMOND_COLUMN_VARBITS = {
    [SMOKE_DIAMOND]: VARBIT_COLUMN_FIRE,
    [SHADOW_DIAMOND]: VARBIT_COLUMN_SHADOW,
    [ICE_DIAMOND]: VARBIT_COLUMN_ICE,
    [BLOOD_DIAMOND]: VARBIT_COLUMN_BLOOD,
  };
  const OBELISK_DIAMONDS = new Map([
    [6482, BLOOD_DIAMOND],
    [6485, SMOKE_DIAMOND],
    [6488, ICE_DIAMOND],
    [6491, SHADOW_DIAMOND],
  ]);

  function placedDiamondMask(player) {
    // Older saves recorded only a count; preserve it without inventing column identities.
    if (attr(player, ATTR_PLACED) >= 4 || quest.getStage(player) >= STAGE_PLACED) return 0xf;
    return attr(player, ATTR_PLACED_MASK);
  }

  /** Each player's raised bosses, by BOSS_* key; owner-only, removed when the player leaves or logs out. */
  const raisedBosses = new Map();
  /** Still in the world, dying included: while it dies, nothing new is raised in its place. */
  const isStanding = (npc) => !!npc && npc.isRegistered?.() !== false;
  /** Standing and not dying: only such a boss is taken away; a dying one is left to die. */
  const isLive = (npc) => isStanding(npc) && npc.isDyingFunction?.() !== true;

  function raisedBoss(player, key) {
    const npc = raisedBosses.get(player)?.get(key);
    return isStanding(npc) ? npc : null;
  }

  /** Raises `id` for `player` alone and sets it on them; null when theirs already stands. */
  function raiseBoss(player, key, id, tile) {
    if (raisedBoss(player, key)) return null;
    const npc = api.spawnNpc({
      id,
      x: tile.getX(),
      y: tile.getY(),
      z: tile.getZ(),
      owner: player,
      ownerOnly: true,
      wanderRadius: 0,
    });
    if (!npc) return null;
    let bosses = raisedBosses.get(player);
    if (!bosses) raisedBosses.set(player, (bosses = new Map()));
    bosses.set(key, npc);
    npc.getCombat?.()?.attack?.(player);
    if (key === BOSS_DAMIS_SECOND) bossRules.startDamisDrain(player, npc);
    return npc;
  }

  /** Takes a raised boss away (the player left its area); a dying one is left to die. */
  function dismissBoss(player, key) {
    const bosses = raisedBosses.get(player);
    const npc = bosses?.get(key);
    if (!npc) return;
    bosses.delete(key);
    if (isLive(npc)) api.removeNpc(npc);
  }

  function dismissBosses({ player }) {
    for (const key of [...(raisedBosses.get(player)?.keys() ?? [])]) dismissBoss(player, key);
    raisedBosses.delete(player);
  }

  /**
   * The blood is poured: the pot is kept, empty (Malak takes it later), so a failed fight
   * can be retried with fresh blood, and the player's own Dessous rises.
   */
  function pourPot(player) {
    take(player, COMPLETE_POT);
    give(player, BLESSED_POT);
    setAttr(player, ATTR_POT_BLOODED, 0);
    setAttr(player, ATTR_POT_GARLIC, 0);
    setAttr(player, ATTR_POT_SPICE, 0);
    spawnDessous(player);
  }

  /** Players whose Dessous is on his way up. */
  const dessousRising = new WeakSet();

  function spawnDessous(player) {
    if (raisedBoss(player, BOSS_DESSOUS) || dessousRising.has(player)) return;
    dessousRising.add(player);
    const area = player.getPrivateArea?.() ?? null;
    const tomb = api.core.MapObjects?.get?.(DESSOUS_TOMB_ID, DESSOUS_TOMB, area) ?? null;
    let opened = null;
    const stillThere = () => player.isRegistered?.() !== false && inArea(player.getLocation(), DESSOUS_GRAVEYARD_ZONE);
    const closeTomb = () => {
      if (!opened) return;
      ObjectManager.deregister(opened, true);
      opened = null;
      if (player.isRegistered?.() !== false) player.getPacketSender().sendObject?.(tomb);
    };
    dt1.later(player, DESSOUS_RISE.open, () => {
      if (!stillThere()) {
        dessousRising.delete(player);
        return;
      }
      if (tomb) {
        opened = new GameObject(DESSOUS_TOMB_OPEN_ID, tomb.getLocation().clone(), tomb.getType(), tomb.getFace(), area).setOwner(player);
        ObjectManager.register(opened, true);
      }
      const { from, projectile, startHeight, endHeight, speed } = DESSOUS_SPRAY;
      for (const [dx, dy] of DESSOUS_SPRAY_TARGETS) {
        const to = new Location(from.getX() + dx, from.getY() + dy, from.getZ());
        new Projectile(from, to, null, projectile, 0, speed, startHeight, endHeight, area).sendProjectile?.();
      }
      const jump = DESSOUS_SPRAY_JUMP;
      const jumpTo = new Location(from.getX() + jump.target[0], from.getY() + jump.target[1], from.getZ());
      new Projectile(from, jumpTo, null, jump.projectile, jump.delay, jump.speed, jump.startHeight, jump.endHeight, area).sendProjectile?.();
      sound(player, DESSOUS_SPRAY.sound);
    });
    dt1.later(player, DESSOUS_RISE.rise, () => {
      dessousRising.delete(player);
      if (!stillThere()) {
        closeTomb();
        return;
      }
      const dessous = raiseBoss(player, BOSS_DESSOUS, DESSOUS_NPC_ID, tileBeside(player, DESSOUS_RISE_OFFSETS));
      if (dessous) player.getPacketSender().sendEntityHint?.(dessous);
    });
    dt1.later(player, DESSOUS_RISE.close, closeTomb);
  }

  /** Players whose Kamil is on his way. */
  const kamilRising = new WeakSet();

  /**
   * Wiki (Kamil): he "will appear when the player walks past the central boulder". Capture ticks
   * 8335-8348: the message first, Kamil nine ticks on at 2856,3756, walking in on the player; he
   * closes to melee while he casts (combat:close-in), and swings from beside them.
   */
  function raiseKamil({ player }) {
    const stage = quest.getStage(player);
    if (stage < STAGE_HUNT || stage >= STAGE_COMPLETE || attr(player, ATTR_KAMIL_KILLED)) return;
    if (raisedBoss(player, BOSS_KAMIL) || kamilRising.has(player)) return;
    // Wiki: "You'll get a message saying "You can feel an evil presence nearby..." when you enter the area."
    player.sendMessage("You can feel an evil presence nearby...");
    kamilRising.add(player);
    dt1.later(player, KAMIL_RISE_TICKS, () => {
      kamilRising.delete(player);
      if (player.isRegistered?.() === false || !inArea(player.getLocation(), KAMIL_PATH_ZONE)) return;
      if (quest.getStage(player) >= STAGE_COMPLETE || attr(player, ATTR_KAMIL_KILLED)) return;
      raiseBoss(player, BOSS_KAMIL, KAMIL_NPC_ID, KAMIL_SPAWN)?.setFlag?.("combat:close-in", true);
    });
  }

  function dismissKamil({ player }) {
    dismissBoss(player, BOSS_KAMIL);
  }

  /**
   * Damis shows himself only to a player wearing the Ring of visibility, in the dungeon's
   * last area: the transcript's voice from the walls, then he attacks. After his first
   * form has died once, a return raises the second form straight away (Wiki).
   */
  /** Players whose Damis is on his way (the twelve ticks after the voice). */
  const damisRising = new WeakSet();

  function raiseDamis(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_HUNT || stage >= STAGE_COMPLETE || attr(player, ATTR_SHADOW_KILLED)) return;
    if (!wearingRing(player) || raisedBoss(player, BOSS_DAMIS) || raisedBoss(player, BOSS_DAMIS_SECOND) || damisRising.has(player)) return;
    if (attr(player, ATTR_DAMIS_FIRST_KILLED)) {
      raiseBoss(player, BOSS_DAMIS_SECOND, DAMIS_SECOND_NPC_ID, tileBeside(player, DAMIS_RISE_OFFSETS));
      return;
    }
    player.sendMessage("A voice seems to come from the walls around you;");
    player.sendMessage("'You... do not be... long in this... place...");
    player.sendMessage("Turn... back now, or... prepare... to meet your... doom...'");
    damisRising.add(player);
    dt1.later(player, DAMIS_RISE_TICKS, () => {
      damisRising.delete(player);
      if (player.isRegistered?.() === false || !wearingRing(player) || !inArea(player.getLocation(), DAMIS_LEASH_ZONE)) return;
      if (quest.getStage(player) >= STAGE_COMPLETE || attr(player, ATTR_SHADOW_KILLED) || attr(player, ATTR_DAMIS_FIRST_KILLED)) return;
      if (raisedBoss(player, BOSS_DAMIS) || raisedBoss(player, BOSS_DAMIS_SECOND)) return;
      raiseBoss(player, BOSS_DAMIS, DAMIS_FIRST_NPC_ID, tileBeside(player, DAMIS_RISE_OFFSETS))?.forceChat?.("You should... have listened to me!");
    });
  }

  const inArea = (location, zone) => !!location && location.getX() >= zone.minX && location.getX() <= zone.maxX
    && location.getY() >= zone.minY && location.getY() <= zone.maxY && zone.levels.includes(location.getZ());

  /** The first free tile at one of `offsets` from the player, or the first offset's tile when all are blocked. */
  function tileBeside(player, offsets) {
    const at = player.getLocation();
    const area = player.getPrivateArea?.() ?? null;
    for (const [dx, dy] of offsets) {
      const tile = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
      if (!RegionManager.blocked(tile, area)) return tile;
    }
    return new Location(at.getX() + offsets[0][0], at.getY() + offsets[0][1], at.getZ());
  }

  /** A sound for the player alone (the capture's SynthSound). */
  const sound = (player, id, delay = 0, loops = 1) => player.getPacketSender().sendSound?.(id, loops, delay);

  /** Wiki: "Un-equipping and re-equipping the ring of visibility may help": a ring put on inside his area shows him. */
  function handleEquipmentChanged({ player }) {
    if (!player || !wearingRing(player) || !inArea(player.getLocation?.(), SHADOW_DIAMOND_ZONE)) return;
    raiseDamis(player);
  }

  function dismissDamis({ player }) {
    dismissBoss(player, BOSS_DAMIS);
    dismissBoss(player, BOSS_DAMIS_SECOND);
  }

  function dismissFareed({ player }) {
    dismissBoss(player, BOSS_FAREED);
  }

  /** Wiki (Dessous): leaving the fight means a new pot of blood. */
  function dismissDessous({ player }) {
    dismissBoss(player, BOSS_DESSOUS);
  }

  /** `area`: the instance it lies in, theirs unless told; null is the open world. */
  function ensureGroundItem(player, itemId, position, area = player.getPrivateArea?.() ?? null) {
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation || !manager?.getGroundItem) return null;
    const existing = manager.getGroundItem(player.getUsername(), itemId, position, area);
    if (existing) return existing;
    return manager.registerLocation(player, new Item(itemId, 1), position, area);
  }

  function reclaimSmokeDiamond(player) {
    if (!attr(player, ATTR_SMOKE_KILLED) || has(player, SMOKE_DIAMOND)) return;
    ensureGroundItem(player, SMOKE_DIAMOND, SMOKE_DIAMOND_RECOVERY_TILE);
  }

  function reclaimShadowDiamond(player) {
    if (!attr(player, ATTR_SHADOW_KILLED) || has(player, SHADOW_DIAMOND)) return;
    ensureGroundItem(player, SHADOW_DIAMOND, SHADOW_DIAMOND_RECOVERY_TILE);
  }

  function handleFareedRoomEnter({ player }) {
    reclaimSmokeDiamond(player);
  }

  function handleShadowRoomEnter({ player }) {
    reclaimShadowDiamond(player);
    raiseDamis(player);
  }

  function torchBit(objectId) {
    return 1 << TORCH_BITS.indexOf(objectId);
  }

  const TORCH_BITS = TORCH_BITS_IDS;

  function handleItemOnObject(event) {
    const { player, objectId, itemId } = event;
    if (TORCH_IDS.has(objectId) && itemId === TINDERBOX) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_HUNT) return;
      const bit = torchBit(objectId);
      const mask = attr(player, ATTR_TORCHES) | bit;
      setAttr(player, ATTR_TORCHES, mask);
      sendVarbit(player, VARBIT_TORCH_FIRST + TORCH_BITS.indexOf(objectId), 1);
      player.sendMessage("You light the torch.");
      smokeDungeon.torchLit(player, TORCH_BITS.indexOf(objectId));
      if ((mask & 0xf) === 0xf) player.sendMessage("The path is lit, now claim the key...");
      return;
    }
    if (PYRAMID_OBELISK_IDS.has(objectId) && DIAMOND_IDS.includes(itemId)) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_HUNT) {
        player.sendMessage("The pillar seems to repel the diamond.");
        return;
      }
      if (player.getSkillManager().getCurrentLevel(Skill.MAGIC) < 50) {
        player.sendMessage("You are not a powerful enough mage to breach the protective aura.");
        player.sendMessage("You need a magic level of at least 50 to enter the Pyramid.");
        return;
      }
      const bit = DIAMOND_PLACED_BITS[itemId];
      if (OBELISK_DIAMONDS.get(objectId) !== itemId) {
        player.sendMessage("The diamond does not fit this pillar.");
        return;
      }
      const mask = placedDiamondMask(player);
      if ((mask & bit) !== 0) {
        player.sendMessage("There is already a diamond in this pillar.");
        return;
      }
      take(player, itemId);
      const placed = Math.min(4, attr(player, ATTR_PLACED) + 1);
      setAttr(player, ATTR_PLACED, placed);
      setAttr(player, ATTR_PLACED_MASK, mask | bit);
      player.getPacketSender().sendVarbit(DIAMOND_COLUMN_VARBITS[itemId], 1);
      player.sendMessage("The diamond is absorbed into the pillar...");
      // Stage 12 comes with the fourth diamond earned (checkAllDiamondsEarned), not the first placed.
      if (placed >= 4) {
        if (quest.getStage(player) < STAGE_PLACED) quest.setStage(player, STAGE_PLACED);
        player.sendMessage("The force preventing access to the Pyramid has now vanished.");
      }
      return;
    }
    if (objectId === DESSOUS_TOMB_ID && BLESSED_POTS.has(itemId)) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_HUNT) return;
      if (itemId !== COMPLETE_POT) {
        player.sendMessage("There is nothing in the pot to pour onto the grave.");
        return;
      }
      player.sendMessage("You pour the blood from the pot onto the tomb.");
      pourPot(player);
      return;
    }
    if (SMOKE_GATE_IDS.has(objectId) && itemId === WARM_KEY) {
      // The Wiki's way in ("Use the warm key on the gate"): the same entry as Open with the key,
      // which raises Fareed. This used to move the player in without him.
      event.handled = true;
      handleSmokeGate(player);
    }
  }

  function handleItemOnItem(event) {
    const ids = [event.usedItemId, event.usedWithItemId];
    if (ids.includes(GARLIC) && ids.includes(PESTLE_AND_MORTAR)) {
      const { player } = event;
      take(player, GARLIC);
      give(player, GARLIC_POWDER);
      player.sendMessage("You grind the garlic into a fine powder.");
      event.handled = true;
      return;
    }
    if (!ids.some((id) => BLESSED_POTS.has(id))) return;
    const { player } = event;
    const hasPot = (id) => has(player, id);
    if (ids.includes(GARLIC_POWDER)) {
      if (hasPot(BLOOD_POT)) {
        take(player, BLOOD_POT);
        give(player, GARLIC_POT);
      } else if (hasPot(SPICED_POT)) {
        take(player, SPICED_POT);
        give(player, COMPLETE_POT);
      } else {
        return;
      }
      take(player, GARLIC_POWDER);
      setAttr(player, ATTR_POT_GARLIC, 1);
      player.sendMessage("You add some crushed garlic to the pot.");
      event.handled = true;
      return;
    }
    if (ids.includes(SPICE)) {
      if (hasPot(GARLIC_POT)) {
        take(player, GARLIC_POT);
        give(player, COMPLETE_POT);
      } else if (hasPot(BLOOD_POT)) {
        take(player, BLOOD_POT);
        give(player, SPICED_POT);
      } else {
        return;
      }
      take(player, SPICE);
      setAttr(player, ATTR_POT_SPICE, 1);
      player.sendMessage("You add some spices to the pot.");
      event.handled = true;
    }
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function warnOfSmoke(player) {
    if (!play(player, "smoke-diamond-climbing-down-the-smokey-well")) {
      player.sendMessage("You can see a lot of foul looking smoke at the bottom of this well.");
      player.sendMessage("I don't think breathing it in directly would be very good for my health.");
    }
  }

  /**
   * During the hunt the smoke warning plays once, and the next climb goes down (Wiki: "if it stops
   * you with a warning about the air inside, just try to climb down again"; live: the warning,
   * then "You climb down the well.").
   */
  function climbSmokeyWell({ player }) {
    if (quest.getStage(player) < STAGE_HUNT) {
      warnOfSmoke(player);
      return false;
    }
    if (!attr(player, ATTR_WELL_WARNED)) {
      setAttr(player, ATTR_WELL_WARNED, 1);
      warnOfSmoke(player);
      return true;
    }
    player.sendMessage("You climb down the well.");
    player.moveTo(SMOKE_DUNGEON_LANDING.clone());
    return true;
  }

  function openBurntChest({ player }) {
    if (quest.getStage(player) < STAGE_HUNT) return false;
    if ((attr(player, ATTR_TORCHES) & 0xf) !== 0xf) {
      player.sendMessage("There seems to be no way to open this chest. Engraved where the keyhole should be is a message; 'Light the path, and find the key...'");
      return true;
    }
    // Wiki (Warm key): once it has opened the gate, "There is nothing inside the chest."
    if (fareedGateOpened(player)) {
      player.sendMessage("There is nothing inside the chest.");
      return true;
    }
    if (has(player, WARM_KEY)) {
      player.sendMessage("The chest is empty.");
      return true;
    }
    // Wiki: "If your inventory is full, the key will be dropped on the ground."
    player.sendMessage("You open the chest and take a key.");
    giveOrDrop(player, WARM_KEY);
    return true;
  }

  function goThroughIceGate(event) {
    const { player } = event;
    if (quest.getStage(player) < STAGE_HUNT) return false;
    // The child's crying froze the bars; once the player has promised to help, they can squeeze through.
    if (!attr(player, ATTR_ICE_AGREED)) {
      player.sendMessage("The bars are frozen tightly shut and a sturdy layer of ice prevents you from slipping through.");
      return true;
    }
    // Wiki: "Attempt to enter the Ice Gate, the Troll child will explain why it is frozen. Enter the
    // Ice Gate once more to squeeze through it." The first click is his lines alone.
    if (!attr(player, ATTR_ICE_GATE_ENTERED)) {
      setAttr(player, ATTR_ICE_GATE_ENTERED, 1);
      play(player, "ice-diamond-entering-the-ice-gate-for-the-first-time", NpcIdentifiers.TROLL_CHILD_2);
      return true;
    }
    player.sendMessage("You squeeze through the large icy bars of the gate.");
    squeezeThroughGate(player, event.location ?? { x: 2838, y: player.getLocation().getY() }, TROLL_GATE_SQUEEZE);
    return true;
  }

  /**
   * The squeeze through a gate's bars: no door opens; the player's walk set becomes the squeeze
   * (stand and turn, walk, no run) for the two steps through, onto the gate's tile on +1 and past it
   * on +3, with the bars' sound 2451 (3 loops, delay 10). The troll valley's gate (5043 at 2838,3739,
   * capture ticks 8035-8040): 753 as the squeeze starts, the set back on +5. The small gate up to
   * the bridge (6462 at 2853,3810, ticks 8721-8729): 758 (delay 20) on +5, the set back on +6 and
   * the move up onto the bridge on +8.
   */
  const SQUEEZE_SOUND = { id: 2451, loops: 3, delay: 10 };
  const TROLL_GATE_SQUEEZE = { walk: [757, 757, 756, 756, 756, 756, 756], sequence: { id: 753, tick: 1, delay: 0 }, restore: 5 };
  const PATH_GATE_SQUEEZE = { walk: [755, 755, 754, 754, 754, 754, 754], sequence: { id: 758, tick: 5, delay: 20 }, restore: 6,
    landing: { tick: 8, at: ICE_BRIDGE_LANDING } };
  const squeezing = new WeakSet();

  const SQUEEZE_WALK_SOURCE = "desert-treasure-i:squeeze";

  function squeezeThroughGate(player, gate, set) {
    if (squeezing.has(player)) return;
    squeezing.add(player);
    const onWay = onTheWay(player);
    const at = player.getLocation();
    const z = at.getZ();
    const row = Math.max(gate.y - 1, Math.min(gate.y + 1, at.getY()));
    const direction = at.getX() < gate.x ? 1 : -1;
    const through = new Location(gate.x, row, z);
    const beyond = new Location(gate.x + direction, row, z);
    const clippingBefore = player.hasFlag?.(IGNORE_CLIPPING_FLAG) === true;
    const appearance = () => player.getUpdateFlag?.()?.flag?.(api.core.Flag.APPEARANCE);
    const done = () => {
      squeezing.delete(player);
      if (!clippingBefore) player.removeFlag?.(IGNORE_CLIPPING_FLAG);
      player.setWalkOnly?.(SQUEEZE_WALK_SOURCE, false);
    };
    const steps = [
      [1, () => {
        player.setRenderAnimations?.(set.walk);
        appearance();
        player.setFlag?.(IGNORE_CLIPPING_FLAG, true);
        // A step a tick (capture): the squeeze set has no run.
        player.setWalkOnly?.(SQUEEZE_WALK_SOURCE, true);
        player.getMovementQueue().reset().addSteps(through);
        sound(player, SQUEEZE_SOUND.id, SQUEEZE_SOUND.delay, SQUEEZE_SOUND.loops);
      }],
      [3, () => player.getMovementQueue().reset().addSteps(beyond)],
      [set.sequence.tick, () => player.performAnimation?.(new Animation(set.sequence.id, set.sequence.delay))],
      [set.restore, () => {
        player.setRenderAnimations?.(null);
        appearance();
      }],
    ];
    if (set.landing) steps.push([set.landing.tick, () => { if (onWay()) player.moveTo(set.landing.at.clone()); }]);
    const last = Math.max(...steps.map(([tick]) => tick));
    let tick = 0;
    const task = new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        tick++;
        if (player.isRegistered?.() === false) {
          this.stop();
          done();
          return;
        }
        for (const [when, action] of steps) if (when === tick) action();
        if (tick >= last) {
          this.stop();
          done();
        }
      }
    })();
    TaskManager.submit(task);
  }

  function useIceLedge({ player }) {
    if (quest.getStage(player) < STAGE_HUNT) return false;
    const boots = player.getEquipment().get(Equipment.FEET_SLOT)?.getId?.();
    if (boots !== SPIKED_BOOTS) {
      if (!play(player, "ice-diamond-trying-to-climb-the-ice-ledge-without-wearing-spiked-boots")) {
        player.sendMessage("I don't think I'll make much headway along that icy slope without some spiked boots...");
      }
      return true;
    }
    if (player.getLocation().getZ() === 0) {
      player.moveTo(ICE_LEDGE_LANDING.clone());
    } else {
      player.moveTo(ICE_LEDGE_BOTTOM.clone());
    }
    return true;
  }

  function goThroughIcePathGate(event) {
    const { player } = event;
    if (quest.getStage(player) < STAGE_HUNT) return false;
    if (player.getLocation().getZ() !== 1) return false;
    player.sendMessage("You Squeeze through the large icy bars of the gate.");
    squeezeThroughGate(player, event.location ?? { x: 2853, y: player.getLocation().getY() }, PATH_GATE_SQUEEZE);
    return true;
  }

  /** The cave mouth thaws a step per ice troll killed (varbit 378); at five it can be entered. */
  function enterIceCave({ player }) {
    if (quest.getStage(player) < STAGE_HUNT || attr(player, ATTR_ICE_TROLLS) < ICE_CAVE_THAWED) {
      player.sendMessage("The entrance to the cave is covered in too much ice to get through.");
      return true;
    }
    player.moveTo(ICE_CAVE_FAR_SIDE.clone());
    return true;
  }

  function leaveIceCave({ player }) {
    player.moveTo(ICE_CAVE_NEAR_SIDE.clone());
    return true;
  }

  /** Azzanadra's altar does nothing until he has been freed (the transcript's line). */
  function claimPyramidAltar(event) {
    if (event.handled || event.objectId !== PYRAMID_ALTAR_ID || quest.getStage(event.player) >= STAGE_COMPLETE) return;
    event.handled = true;
    event.player.sendMessage("This altar seems to do nothing...");
  }

  /** The scrying mirrors (shown from stage 10). The scrying view itself is not modelled. */
  /** The view itself is the Mirrors unit's; during the hunt a look starts the Stranger's timer (Wiki, Mystical mirror). */
  function lookIntoMirror(event) {
    if (!mirrors.lookIntoMirror(event)) return false;
    stranger.arm(event.player, "mirrors");
    return true;
  }

  function stepOffIceLedge({ player }) {
    player.moveTo(ICE_LEDGE_BOTTOM.clone());
    return true;
  }

  function pyramidEntranceLeaf(objectId, location) {
    const leaf = PYRAMID_ENTRANCE_LEAVES.get(objectId);
    return leaf && location?.x === leaf.x && location.y === PYRAMID_ENTRANCE_Y && location.z === 0 ? leaf : null;
  }

  function restorePyramidLeaf(player, passage) {
    if (!passage.opened) return;
    ObjectManager.deregister(passage.opened, true);
    passage.opened = null;
    player.getPacketSender().sendObject(passage.object);
  }

  function cancelPyramidPassage({ player }) {
    const passage = pyramidPassages.get(player);
    if (!passage) return;
    pyramidPassages.delete(player);
    passage.task.stop();
    player.getMovementQueue().reset();
    restorePyramidLeaf(player, passage);
    if (passage.started && !passage.previousClipping) player.removeFlag(IGNORE_CLIPPING_FLAG);
  }

  /** Approach the clicked column from the current side, never through its closed solid tile. */
  function routePyramidEntrance(event) {
    const previous = pyramidPassages.get(event.player);
    cancelPyramidPassage(event);
    if (!PYRAMID_ENTRANCE_LEAVES.has(event.objectId)) return;
    const leaf = pyramidEntranceLeaf(event.objectId, event.object.getLocation());
    if (!leaf || event.clickType !== 1) return;
    const side = Math.sign(event.sourceLocation.y - PYRAMID_ENTRANCE_Y) || -(previous?.direction ?? -1);
    event.destination = { x: leaf.x, y: PYRAMID_ENTRANCE_Y + side, z: 0 };
  }

  /** RSProx3017/3020: ordinary walk onto the leaf, sound62, then exit and close two ticks later. */
  function openPyramidEntrance(event) {
    const { player, object, objectId, location } = event;
    const leaf = pyramidEntranceLeaf(objectId, location);
    if (!leaf) return false;
    event.handled = true;
    if (quest.getStage(player) < STAGE_PLACED) {
      player.sendMessage("A powerful force prevents you from entering the pyramid.");
      return;
    }
    const start = player.getLocation().clone();
    const direction = -Math.sign(start.getY() - PYRAMID_ENTRANCE_Y);
    if (start.getX() !== leaf.x || Math.abs(start.getY() - PYRAMID_ENTRANCE_Y) !== 1 || start.getZ() !== 0) return;
    cancelPyramidPassage(event);
    const passage = { object, direction, area: player.getPrivateArea(), started: false, opened: null,
      previousClipping: player.hasFlag(IGNORE_CLIPPING_FLAG) };
    let tick = 0;
    const task = new Task(1, passage, false);
    passage.task = task;
    task.execute = () => {
      const at = player.getLocation();
      const expectedY = tick === 0 ? start.getY() : tick < 3 ? PYRAMID_ENTRANCE_Y : PYRAMID_ENTRANCE_Y + direction;
      if (!player.isRegistered() || player.getPrivateArea() !== passage.area || at.getX() !== leaf.x
        || at.getY() !== expectedY || at.getZ() !== 0 || !player.getMovementQueue().getMobility().canMove() || tick === 3) {
        cancelPyramidPassage({ player });
        return;
      }
      if (tick === 0) {
        passage.started = true;
        player.setFlag(IGNORE_CLIPPING_FLAG, true);
        passage.opened = new GameObject(leaf.openedId, object.getLocation().clone(), object.getType(), object.getFace(), passage.area).setOwner(player);
        ObjectManager.register(passage.opened, true);
        Sounds.sendSound(player, Sound.DOOR_OPEN);
        player.getMovementQueue().reset().addSteps(new Location(leaf.x, PYRAMID_ENTRANCE_Y, 0));
      } else if (tick === 2) {
        player.getMovementQueue().reset().addSteps(new Location(leaf.x, PYRAMID_ENTRANCE_Y + direction, 0));
        restorePyramidLeaf(player, passage);
      }
      tick++;
    };
    pyramidPassages.set(player, passage);
    TaskManager.submit(task);
  }

  function handlePyramidObject({ player, objectId, location }) {
    if (!location) return false;
    if (objectId === PYRAMID_ENTRANCE_ID && location.x === 3233 && location.y === 2897 && location.z === 0) {
      if (quest.getStage(player) < STAGE_PLACED) {
        player.sendMessage("A powerful force prevents you from entering the pyramid.");
        return true;
      }
      player.moveTo(PYRAMID_ENTRANCE_LANDING.clone());
      if (quest.getStage(player) < STAGE_ENTERED) quest.setStage(player, STAGE_ENTERED);
      return true;
    }
    const ladder = PYRAMID_LADDER_DOWN.get(objectId) ?? PYRAMID_LADDER_UP.get(objectId);
    if (ladder && location.x === ladder.from[0] && location.y === ladder.from[1]
      && location.z === ladder.from[2]) {
      player.moveTo(ladder.to.clone());
      if (PYRAMID_LADDER_DOWN.has(objectId) && quest.getStage(player) >= STAGE_PLACED
        && quest.getStage(player) < STAGE_ENTERED) quest.setStage(player, STAGE_ENTERED);
      return true;
    }
    if (objectId === PYRAMID_DOOR_ID && location.x === 3234 && location.y === 9324 && location.z === 0) {
      player.moveTo(PYRAMID_DOOR_LANDING.clone());
      return true;
    }
    return false;
  }

  /** Claim the pyramid before Ladders guesses an adjacent-plane or underground destination. */
  function claimPyramidClimb(event) {
    if (event.handled || (event.objectId !== PYRAMID_ENTRANCE_ID
      && !PYRAMID_LADDER_DOWN.has(event.objectId) && !PYRAMID_LADDER_UP.has(event.objectId))) return;
    const location = event.object?.getLocation?.();
    if (!location) return;
    event.handled = handlePyramidObject({ ...event, location: { x: location.getX(), y: location.getY(), z: location.getZ() } });
  }

  /** The Smoke Dungeon's east gate is named "Gate", so Doors asks quests first. */
  function handleDoorToggle(event) {
    if (!SMOKE_GATE_IDS.has(event.objectId)) return;
    event.handled = true;
    handleSmokeGate(event.player);
  }

  /**
   * Fareed's gate. From outside (x 3304) the warm key lets the player in and Fareed rises
   * ("Fareed spawns and attacks the player.", then his line); from inside, where a click
   * stands on the gate's own tile (3305), it lets them out. It used to count 3305 as
   * outside and put the player back in, so the room could not be left.
   * Wiki (Warm key): it is "used to permanently unlock the gate" and "consumed upon use";
   * (Fareed) leaving the fight means you "will NOT need to get the Warm Key again".
   */
  function handleSmokeGate(player) {
    if (quest.getStage(player) < STAGE_HUNT) return;
    const location = player.getLocation();
    if (location.getX() >= FAREED_GATE_INSIDE_X) {
      player.moveTo(new Location(FAREED_GATE_OUTSIDE, location.getY(), location.getZ()));
      return;
    }
    if (!fareedGateOpened(player)) {
      if (!has(player, WARM_KEY)) {
        player.sendMessage("This gate is locked.");
        return;
      }
      take(player, WARM_KEY);
      setAttr(player, ATTR_FAREED_GATE, 1);
      player.sendMessage("You unlock the gate and enter the room.");
    }
    player.moveTo(new Location(FAREED_GATE_ENTERED, location.getY(), location.getZ()));
    reclaimSmokeDiamond(player);
    if (!attr(player, ATTR_SMOKE_KILLED) && quest.getStage(player) < STAGE_COMPLETE) {
      raiseBoss(player, BOSS_FAREED, FAREED_NPC_ID, FAREED_ARENA)?.forceChat?.("You dare trespass in my realm?");
    }
  }

  /**
   * Laheeb's chest, in the transcript's words: the booby-trap warning, "Try to open the
   * chest?", then the three locks, each rolled with the Wiki's chance (CHEST_LOCK_CHANCE_*).
   * Wiki: "Rasolo must be spoken to before the chest can be picked open."
   */
  function openSecureChest({ player }) {
    if (quest.getStage(player) < STAGE_HUNT) return false;
    // A Damis kill means Rasolo was met (saves from before the bargain was recorded).
    if (!attr(player, ATTR_RASOLO) && !attr(player, ATTR_SHADOW_KILLED) && !attr(player, ATTR_CHEST_UNLOCKED)) {
      // The Wiki's line for the chest without a reason to rob it (Secure chest); no source has one for the hunt.
      player.sendMessage("These bandits are hostile enough without me trying to rob them!");
      return true;
    }
    const crossTaken = has(player, GILDED_CROSS) || attr(player, ATTR_RASOLO) === RASOLO_TRADED;
    if (attr(player, ATTR_CHEST_UNLOCKED)) {
      if (crossTaken) {
        player.sendMessage("You find nothing of interest inside the chest.");
      } else if (player.getInventory().isFull?.() === true) {
        player.sendMessage("You don't have enough inventory space.");
      } else {
        give(player, GILDED_CROSS);
        player.sendMessage("Inside the chest, hidden under some rags, you find a Gilded Cross.");
      }
      return true;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.THIEVING) < 53) {
      player.sendMessage("You need a Thieving level of at least 53 to open this chest.");
      return true;
    }
    player.sendMessage("Your skill as a thief allows you to see some kind of elaborate booby trapped locking mechanism on this chest.");
    api.sendMultiChatboxPrompt(player, "Try to open the chest?", "Yes", () => pickSecureChest(player), "No", () => {});
    return true;
  }

  /** One lock's chance at the player's Thieving level (Wiki, Secure chest: 52/256 at 1 to 128/256 at 99). */
  function chestLockChance(player) {
    const level = Math.max(1, Math.min(99, player.getSkillManager().getCurrentLevel(Skill.THIEVING)));
    return (CHEST_LOCK_CHANCE_LOW + (CHEST_LOCK_CHANCE_HIGH - CHEST_LOCK_CHANCE_LOW) * (level - 1) / 98) / 256;
  }

  /** The trap (transcript "If unsuccessful"): the locks reset, the lockpick snaps, 2-3 damage, maybe poison. */
  function springChestTrap(player) {
    player.sendMessage("...and fail. The locking mechanism has reset itself.");
    const [low, high] = CHEST_TRAP_DAMAGE;
    const damage = low + Math.floor(random() * (high - low + 1));
    player.getCombat?.()?.getHitQueue?.()?.addPendingDamage?.([new HitDamage(damage, HitMask.RED)]);
    player.getPacketSender().sendGlobalGraphic?.(Graphic.delayed(CHEST_FAIL_GRAPHIC.id, 0, CHEST_FAIL_GRAPHIC.height), player.getLocation());
    sound(player, CHEST_SOUNDS.fail);
    if (random() < CHEST_TRAP_POISON_CHANCE) CombatFactory.poisonEntity?.(player, CHEST_TRAP_POISON_SEVERITY);
    take(player, LOCKPICK);
    player.sendMessage("Your lock pick snapped while attempting to pick the lock.");
  }

  function pickSecureChest(player) {
    if (!has(player, LOCKPICK)) {
      player.sendMessage("You will need a lockpick for this lock.");
      return;
    }
    if (player.getInventory().isFull?.() === true) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    if (pickingChest.has(player)) return;
    pickingChest.add(player);
    const chance = chestLockChance(player);
    let lock = 0;
    let tick = 0;
    let opened = -1;
    player.sendMessage(`You attempt to pick the ${CHEST_LOCKS[lock][0]} lock...`);
    const task = new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        tick++;
        if (player.isRegistered?.() === false) {
          this.stop();
          pickingChest.delete(player);
          return;
        }
        if (opened < 0) {
          if (tick % 2 === 1) {
            if (random() >= chance) {
              this.stop();
              pickingChest.delete(player);
              springChestTrap(player);
              return;
            }
            player.sendMessage(CHEST_LOCKS[lock][1]);
            lock++;
            if (lock < CHEST_LOCKS.length) return;
            opened = tick;
            sound(player, CHEST_SOUNDS.open);
            setAttr(player, ATTR_CHEST_UNLOCKED, 1);
            player.getSkillManager().addExperiences(Skill.THIEVING, CHEST_THIEVING_XP);
            return;
          }
          player.sendMessage(`You attempt to pick the ${CHEST_LOCKS[lock][0]} lock...`);
          return;
        }
        if (tick === opened + CHEST_LID_TICK) {
          player.performAnimation?.(new Animation(CHEST_LID_ANIMATION));
          sound(player, CHEST_SOUNDS.lid);
          return;
        }
        if (tick === opened + CHEST_CROSS_TICK) {
          this.stop();
          pickingChest.delete(player);
          give(player, GILDED_CROSS);
          player.sendMessage("Inside the chest, hidden under some rags, you find a Gilded Cross.");
        }
      }
    })();
    TaskManager.submit(task);
  }

  /** Players with a pick in a lock. */
  const pickingChest = new WeakSet();

  function climbShadowLadder({ player }) {
    if (!wearingRing(player)) {
      player.sendMessage("You cannot see a ladder there.");
      return true;
    }
    player.moveTo(SHADOW_DUNGEON_LANDING.clone());
    return true;
  }

  const isAt = (location, at) => location && location.getX() === at.getX() && location.getY() === at.getY()
    && location.getZ() === at.getZ();

  /**
   * The dungeons' own ways up (the Shadow Dungeon's ladder 6450, the Smoke Dungeon's rope
   * 6439) are plain "Ladder"/"Rope" locs, which the generic climb would send a plane up;
   * claim them before it guesses, as the pyramid's ladders are.
   */
  function claimDungeonExit(event) {
    if (event.handled) return;
    const location = event.object?.getLocation?.();
    let destination = null;
    if (event.objectId === SHADOW_EXIT_LADDER_ID && isAt(location, SHADOW_EXIT_LADDER)) destination = SHADOW_LADDER_STAND;
    else if (event.objectId === SMOKE_ROPE_ID && isAt(location, SMOKE_ROPE)) destination = SMOKE_SURFACE;
    if (!destination) return;
    event.handled = true;
    api.emitCustomEvent("ladders:climbUp", { player: event.player, destination: destination.clone() });
  }

  /** Azzanadra's portal out of the pyramid, there once he is freed. */
  function useAzzanadraPortal(player) {
    if (quest.getStage(player) < STAGE_COMPLETE) return false;
    player.moveTo(AZZANADRA_PORTAL_LANDING.clone());
    return true;
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (SARCOPHAGUS_IDS.has(objectId)) {
      event.handled = searchSarcophagus(event);
      return;
    }
    if (objectId === SMOKEY_WELL_ID) {
      // Its second option, Smoke, is the overlay's toggle (world/SmokeOverlay.plugin.js).
      if (event.clickType === 2) return;
      event.handled = true;
      climbSmokeyWell(event);
      return;
    }
    if (objectId === BURNT_CHEST_ID) {
      event.handled = openBurntChest(event) === true;
      return;
    }
    if (SMOKE_GATE_IDS.has(objectId)) {
      event.handled = true;
      handleSmokeGate(player);
      return;
    }
    if (ICE_GATE_IDS.has(objectId)) {
      event.handled = goThroughIceGate(event) === true;
      return;
    }
    if (ICE_PATH_GATE_IDS.has(objectId)) {
      event.handled = goThroughIcePathGate(event) === true;
      return;
    }
    if (objectId === ICE_LEDGE_ID) {
      event.handled = useIceLedge(event) === true;
      return;
    }
    if (objectId === ICE_LEDGE_TOP_ID) {
      event.handled = stepOffIceLedge(event) === true;
      return;
    }
    if (objectId === PYRAMID_ENTRANCE_ID || PYRAMID_LADDER_DOWN.has(objectId) || PYRAMID_LADDER_UP.has(objectId)
      || objectId === PYRAMID_DOOR_ID) {
      event.handled = handlePyramidObject(event);
      return;
    }
    if (objectId === BANDIT_CHEST_ID) {
      event.handled = openSecureChest(event) === true;
      return;
    }
    if (AZZANADRA_PORTAL_IDS.has(objectId)) {
      event.handled = useAzzanadraPortal(player) === true;
      return;
    }
    if (objectId === LADDER_OBJECT_ID && event.location.x === SHADOW_LADDER_SURFACE.getX()
      && event.location.y === SHADOW_LADDER_SURFACE.getY()) {
      event.handled = climbShadowLadder(event) === true;
      return;
    }
    if (objectId === ICE_CAVE_ID) {
      event.handled = enterIceCave(event) === true;
      return;
    }
    if (objectId === ICE_CAVE_EXIT_ID) {
      event.handled = leaveIceCave(event) === true;
      return;
    }
    if (MIRROR_IDS.has(objectId)) {
      event.handled = lookIntoMirror(event) === true;
    }
  }

  /** Which parent a frozen block holds: the spawned multinpc (1969/1970) or what it shows (706/707). */
  function frozenParentBit(npc, npcId) {
    for (const id of [npc?.getId?.(), npcId]) {
      if (FATHER_BLOCK_IDS.has(id)) return FATHER_FREED;
      if (MOTHER_BLOCK_IDS.has(id)) return MOTHER_FREED;
    }
    return 0;
  }

  /**
   * The blocks are world spawns of multinpcs with 10 hitpoints (Wiki, Ice block): Smash-ice is a
   * fight, as a spell on them is (capture ticks 8758-8787: two Fire Blasts each), and smashing one
   * flips this player's varbit, so the same NPC shows them the freed parent (1969 -> Troll father,
   * 1970 -> Troll mother). Kamil, who froze them, has to be dead first (Quest Helper: breaking the
   * ice needs fd_icewarrior_subquest >= 3, set by his death). No transcript line for trying sooner.
   */
  function smashIceBlock({ player, npc, npcId }) {
    const bit = frozenParentBit(npc, npcId);
    if (!bit || quest.getStage(player) < STAGE_HUNT) return false;
    if (!attr(player, ATTR_KAMIL_KILLED) || (attr(player, ATTR_ICE_PARENTS) & bit)) {
      player.sendMessage("Nothing interesting happens.");
      return true;
    }
    player.getCombat?.()?.attack?.(npc);
    return true;
  }

  /** A block of ice fights nobody back (capture: it stands still under the blasts). */
  const NO_RETALIATE_FLAG = "combat:no-retaliate";
  function passiveIceBlock({ npc }) {
    if (frozenParentBit(npc, npc?.getId?.())) npc.setFlag?.(NO_RETALIATE_FLAG);
  }

  /** An attack or a spell on a frozen troll: not before Kamil is dead, nor once this player has freed it. */
  function iceBlockAttack(event) {
    const { attacker, target } = event;
    const bit = frozenParentBit(target, target?.getId?.());
    if (!bit || attacker?.isPlayer?.() !== true) return;
    target.setFlag?.(NO_RETALIATE_FLAG);
    const player = attacker.getAsPlayer?.() ?? attacker;
    if (quest.getStage(player) >= STAGE_HUNT && attr(player, ATTR_KAMIL_KILLED) && !(attr(player, ATTR_ICE_PARENTS) & bit)) return;
    event.allow = false;
    event.message = "Nothing interesting happens.";
  }

  /**
   * A block's hitpoints gone: it stays, whole, for everyone else, and this player sees the parent it
   * held, who thanks them at once (capture 8762-8763: the block's last hit, the father's line the
   * tick after; 8786-8787 the mother's, and the parents' talk together).
   */
  function freeIceBlock(event) {
    const npc = event.npc;
    const bit = frozenParentBit(npc, npc?.getId?.());
    if (!bit || event.preventDeath) return;
    event.preventDeath = true;
    const combat = npc.getCombat?.();
    const player = combat?.getLastDamager?.() ?? combat?.getKiller?.(false) ?? null;
    CombatFactory.clearHitRollCache?.(npc);
    npc.setHitpoints?.(npc.getMaxHitpoints?.() ?? 10);
    combat?.reset?.(false);
    if (!player || quest.getStage(player) < STAGE_HUNT) return;
    player.getCombat?.()?.reset?.(false);
    if (attr(player, ATTR_ICE_PARENTS) & bit) return;
    setAttr(player, ATTR_ICE_PARENTS, attr(player, ATTR_ICE_PARENTS) | bit);
    syncWorldVarbits(player);
    const parentId = bit === FATHER_FREED ? TROLL_FATHER_ID : TROLL_MOTHER_ID;
    const variant = bothParentsFreed(player) && !iceDiamondGiven(player) ? PARENTS_FREED_VARIANT : trollParentVariant(player, parentId);
    if (variant) play(player, variant, parentId, npc);
  }

  function talkToFrozenTroll({ player, npc, npcId }) {
    if (!play(player, "ice-diamond-talking-to-a-frozen-troll", npcId, npc)) {
      player.sendMessage("There is a thick layer of ice covering this troll. You will have to find some way of shattering it.");
    }
    return true;
  }

  // ==========================================================================
  // NPC deaths
  // ==========================================================================

  /** The smoke/shadow diamonds drop on the kill; blood/ice are hand-ins. */
  function handleNpcDeath(event) {
    const player = event.killer ?? event.player;
    const { npcId } = event;
    if (!player || quest.getStage(player) < STAGE_HUNT) return;
    const killedId = npcId ?? event.npc?.getId?.();

    // The death event reports the player-resolved variant id; the spawned id is
    // matched too because rev-241 npc transforms can resolve some spawns elsewhere.
    if (ICE_TROLL_IDS.has(killedId) || ICE_TROLL_IDS.has(event.npc?.getId?.())) {
      const killed = attr(player, ATTR_ICE_TROLLS) + 1;
      setAttr(player, ATTR_ICE_TROLLS, killed);
      if (killed <= ICE_CAVE_THAWED) {
        player.sendMessage("A chunk of ice falls away from the cave entrance.");
        sendVarbit(player, VARBIT_ICE_CAVE, killed);
      }
      return;
    }

    if (killedId === DESSOUS_NPC_ID) {
      // Only the Dessous the player's own pot raised counts (the graveyard's world spawn does not).
      // Only the Dessous this player's pot raised counts.
      const raised = raisedBosses.get(player)?.get(BOSS_DESSOUS);
      if (!event.npc || (event.npc !== raised && event.npc.getOwner?.() !== player)) return;
      setAttr(player, ATTR_DESSOUS_KILLED, 1);
      stranger.arm(player, "dessous");
      if (!play(player, "blood-diamond-after-defeating-dessous")) {
        player.sendMessage("Well that's Dessous dead, but where is the Diamond he was supposed to have?");
      }
      return;
    }
    if (killedId === KAMIL_NPC_ID) {
      setAttr(player, ATTR_KAMIL_KILLED, 1);
      stranger.arm(player, "kamil");
      syncWorldVarbits(player);
      play(player, "ice-diamond-after-defeating-kamil");
      return;
    }
    if (killedId === DAMIS_FIRST_NPC_ID || event.npc?.getId?.() === DAMIS_FIRST_NPC_ID) {
      setAttr(player, ATTR_DAMIS_FIRST_KILLED, 1);
      return;
    }
    if (killedId === DAMIS_SECOND_NPC_ID || event.npc?.getId?.() === DAMIS_SECOND_NPC_ID) {
      setAttr(player, ATTR_SHADOW_KILLED, 1);
      checkAllDiamondsEarned(player);
      if (!has(player, SHADOW_DIAMOND)) {
        const deathTile = event.npc?.getLocation?.() ?? SHADOW_DIAMOND_RECOVERY_TILE;
        ensureGroundItem(player, SHADOW_DIAMOND,
          new Location(deathTile.getX(), deathTile.getY(), deathTile.getZ()), event.npc?.getPrivateArea?.() ?? null);
      }
      return;
    }
    if (killedId === FAREED_NPC_ID) {
      // Wiki: the smoke diamond appears in the inventory on the kill. A lost
      // one reappears on the chamber floor (handled by the room/gate zone).
      setAttr(player, ATTR_SMOKE_KILLED, 1);
      stranger.arm(player, "fareed");
      if (!has(player, SMOKE_DIAMOND) && !player.getInventory().isFull()) {
        give(player, SMOKE_DIAMOND);
        player.sendMessage("You take the Diamond of Smoke from the ashes of the warrior.");
      }
      checkAllDiamondsEarned(player);
    }
  }

  /**
   * Damis' first form does not die: with its hitpoints gone it becomes his second form where it
   * stands, whole again, with no death animation (capture 243/930043 ticks 4021-4024: the last
   * hit, the transform to 683 the tick after, "This armour..." on the next and "Now I show..."
   * with his swing on the one after). The same NPC goes on fighting the player it was raised for.
   */
  const damisBreaking = new WeakSet();
  function handleNpcBeforeDeath(event) {
    const npc = event.npc;
    if (npc?.getId?.() !== DAMIS_FIRST_NPC_ID || event.preventDeath) return;
    if (damisBreaking.has(npc)) {
      event.preventDeath = true;
      return;
    }
    const combat = npc.getCombat?.();
    const fighter = combat?.getLastDamager?.() ?? combat?.getKiller?.(false) ?? npc.getOwner?.() ?? null;
    if (!fighter?.isPlayer?.() && typeof fighter?.getUsername !== "function") return;
    const owner = npc.getOwner?.();
    if (owner && owner !== fighter) return;
    if (quest.getStage(fighter) < STAGE_HUNT || quest.getStage(fighter) >= STAGE_COMPLETE) return;
    event.preventDeath = true;
    damisBreaking.add(npc);
    setAttr(fighter, ATTR_DAMIS_FIRST_KILLED, 1);
    npc.setHitpoints?.(npc.getMaxHitpoints?.() ?? npc.getHitpoints?.());
    dt1.later(npc, 1, () => {
      damisBreaking.delete(npc);
      npc.setNpcTransformationId?.(DAMIS_SECOND_NPC_ID);
      CombatFactory.clearHitRollCache?.(npc);
      const bosses = raisedBosses.get(fighter);
      if (bosses) {
        bosses.delete(BOSS_DAMIS);
        bosses.set(BOSS_DAMIS_SECOND, npc);
      }
      bossRules.startDamisDrain(fighter, npc);
    });
    dt1.later(npc, 2, () => npc.forceChat?.("This armour... is for restraint, not... protection..."));
    dt1.later(npc, 3, () => {
      npc.forceChat?.("Now I show... you... my true... power!");
      combat?.attack?.(fighter);
    });
  }

  /** A save from before the stages took Quest Helper's values moves over, once. */
  function migrateStage(player) {
    if (attr(player, ATTR_STAGE_VERSION)) return;
    const moved = OLD_STAGES.get(quest.getStage(player));
    if (moved !== undefined) quest.setStage(player, moved);
    setAttr(player, ATTR_STAGE_VERSION, 1);
  }

  /** Every per-player varbit this quest drives, sent again from durable state. */
  function replayVarbits(player) {
    // The cave's thaw, the frozen trolls, the troll child, the mirrors, the torches and the
    // sub-quests are this player's varbits.
    syncWorldVarbits(player);
    // Obelisk transforms read sibling varbits inside varp 440; replay them from
    // the durable placement mask without touching the stage half of the varp.
    const placed = placedDiamondMask(player);
    for (const [itemId, bit] of Object.entries(DIAMOND_PLACED_BITS)) {
      const column = DIAMOND_COLUMN_VARBITS[itemId];
      if ((placed & bit) !== 0 && column !== undefined) {
        player.getPacketSender().sendVarbit(column, 1);
      }
    }
  }

  /**
   * Capture ticks 4322-4328: the player falls to Damis and "Damis has vanished once more into the
   * shadows..." as the death begins, before "Oh dear, you are dead!".
   */
  function damisOutlivesPlayer({ player }) {
    const damis = [BOSS_DAMIS, BOSS_DAMIS_SECOND].some((key) => isLive(raisedBoss(player, key)));
    dismissDamis({ player });
    if (damis) player.sendMessage("Damis has vanished once more into the shadows...");
  }

  /** The translation's eight pages, as Read shows them (capture ticks 464-470: book 392, "Translation Primer"). */
  function readTranslation(player) {
    const book = TRANSLATION_BOOK();
    if (book) openBook(player, book.title, bookPagesFromSpreads(book.spreads));
  }

  let translationBook;
  function TRANSLATION_BOOK() {
    translationBook ??= require("../../items/data/reading-books.json").Translation ?? null;
    return translationBook;
  }

  /**
   * The pyramid's sarcophagi (6512-6514): capture ticks 9500-9528, three searches during the quest, each
   * "You search the sarcophagus..." then, four ticks on, "You don't find anything interesting."
   */
  function searchSarcophagus({ player }) {
    if (quest.getStage(player) >= STAGE_COMPLETE) {
      player.sendMessage("It seems like someone has already looted this Sarcophagus...");
      return true;
    }
    player.sendMessage("You search the sarcophagus...");
    dt1.later(player, 4, () => player.sendMessage("You don't find anything interesting."));
    return true;
  }

  /** Players whose completion scroll is up: closing it brings the Ancient Magicks. */
  const awaitingWisdom = new WeakSet();
  /** Players owed the transcript's last line once their scroll closes. */
  const afterScroll = new WeakSet();
  const AFTER_SCROLL_LINE = "I should go and let Eblis know what's happened here...";
  /** The quest completion scroll (interface 153). */
  const COMPLETION_SCROLL_GROUP = 153;

  const QUEST_KEY = "desert_treasure_i";

  /** A completion that shows no scroll (a quest pack's, scroll: false) waits for none. */
  function questCompleted({ player, key, options }) {
    if (key === QUEST_KEY && player && options?.scroll !== false) awaitingWisdom.add(player);
  }

  /**
   * Capture ticks 9953-9959: closing the completion scroll switches the player to the Ancient
   * spellbook, "A strange wisdom has filled your mind...".
   */
  function completionScrollClosed({ player }) {
    // Only this quest's own scroll: another quest's closing leaves the switch waiting.
    if (completionScrollKey(player) !== QUEST_KEY || !awaitingWisdom.delete(player)) return;
    const { MagicSpellbook } = api.core;
    if (MagicSpellbook && player.getSpellbook?.() !== MagicSpellbook.ANCIENT) {
      MagicSpellbook.changeSpellbook(player, MagicSpellbook.ANCIENT, false, "A strange wisdom has filled your mind...");
    }
    if (afterScroll.delete(player)) {
      startDialogue(api, player, { npcId: NpcIdentifiers.AZZANADRA }, [{ player: [AFTER_SCROLL_LINE] }]);
    }
  }

  /** The scroll closed another way (Escape, a walk): the same as its close button. */
  function completionScrollGone(event) {
    if (event.interfaceId === COMPLETION_SCROLL_GROUP) completionScrollClosed(event);
  }

  function handleLogin({ player }) {
    migrateStage(player);
    checkAllDiamondsEarned(player);
    refreshQuestList(player);
    replayVarbits(player);
  }

  // The login bootstrap writes whole varps after the login hooks (QuestRuntime's
  // sendQuestVarps note), which put the obelisks' column bits in varp 440 back to 0:
  // send everything again once it is done.
  function handleBootstrapComplete({ player }) {
    if (player) replayVarbits(player);
  }

  // ==========================================================================
  // World objects the cache map lacks
  // ==========================================================================

  function ensureObject(id, location, type, face) {
    for (const object of ObjectManager.objectsAt(location)) {
      if (object.getId() === id) return;
    }
    ObjectManager.register(new GameObject(id, location.clone(), type, face, null), true);
  }

  function installQuestObjects() {
    ensureObject(LADDER_OBJECT_ID, SHADOW_LADDER_SURFACE, 10, 0);
  }

  quest = registerQuest(api, {
    combatNpcIds: () => [DAMIS_FIRST_NPC_ID, DAMIS_SECOND_NPC_ID, DESSOUS_NPC_ID, KAMIL_NPC_ID, FAREED_NPC_ID],
    key: "desert_treasure_i",
    name: "Desert Treasure I",
    varpId: VARP_DESERT_TREASURE,
    varbitId: VARBIT_DESERT_TREASURE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 125],
    scrollItemId: ANCIENT_STAFF,
    rewardText: ["3 Quest Points", "20,000 Magic XP", "Ability to use", "Ancient Magicks"],
    questPoints: 3,
    xpRewards: [{ skillId: Skill.MAGIC.getIndex(), amount: 20000, label: "Magic" }],
    otherRewards: [
      "Access to the Ancient Magicks spellbook",
      "The ability to purchase an Ancient staff",
      "Access to the Smoke Dungeon",
    ],
    buildJournal,
    onReward: grantReward,
  });

  api.persistAttribute(ATTR_MALAK_MET);
  api.persistAttribute(stranger.KILLED_ATTRIBUTE);
  api.persistAttribute(ATTR_POT_BLOODED);
  api.persistAttribute(ATTR_POT_GARLIC);
  api.persistAttribute(ATTR_POT_SPICE);
  api.persistAttribute(ATTR_ICE_SWEET);
  api.persistAttribute(ATTR_ICE_AGREED);
  api.persistAttribute(ATTR_ICE_TROLLS);
  api.persistAttribute(ATTR_ICE_PARENTS);
  api.persistAttribute(ATTR_TORCHES);
  api.persistAttribute(ATTR_PLACED);
  api.persistAttribute(ATTR_PLACED_MASK, 0);
  api.persistAttribute(ATTR_DESSOUS_KILLED, 0);
  api.persistAttribute(ATTR_BLOOD_CLAIMED, 0);
  api.persistAttribute(ATTR_KAMIL_KILLED, 0);
  api.persistAttribute(ATTR_SMOKE_KILLED, 0);
  api.persistAttribute(ATTR_SHADOW_KILLED, 0);
  api.persistAttribute(ATTR_EBLIS_GIVEN, 0);
  api.persistAttribute(ATTR_ICE_GATE_ENTERED, 0);
  api.persistAttribute(ATTR_RASOLO, 0);
  api.persistAttribute(ATTR_STAFF_BOUGHT, 0);
  api.persistAttribute(ATTR_CHEST_UNLOCKED, 0);
  api.persistAttribute(ATTR_DAMIS_FIRST_KILLED, 0);
  api.persistAttribute(ATTR_ICE_DIAMOND_GIVEN, 0);
  api.persistAttribute(ATTR_STAGE_VERSION, 0);
  api.persistAttribute(ATTR_MALAK_ASKED, 0);
  api.persistAttribute(ATTR_FAREED_GATE, 0);
  api.persistAttribute(ATTR_WELL_WARNED, 0);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:condition", handleCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("ladders:climb", claimPyramidClimb);
  api.onCustomEvent("ladders:climb", claimDungeonExit);
  api.onBeforeObjectInteraction(claimPyramidAltar);
  api.onCustomEvent("npc-dialogue:line", fillOwedAmounts);
  api.onCustomEvent("npc-dialogue:line", replaceLostRing);
  api.onCustomEvent("npc-dialogue:line", iceParentsLine);
  api.onCustomEvent("equipment:changed", handleEquipmentChanged);
  api.onNpcsInteraction(["Ice block"], { "Talk-to": talkToFrozenTroll });
  api.onNpcDeath(handleNpcDeath);
  api.onNpcBeforeDeath(handleNpcBeforeDeath);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnObject(handleItemOnObject);
  api.onAnyNpcInteraction({ "Smash-ice": smashIceBlock });
  // Smash-ice starts a fight, as Attack does (Wiki, Ice block: "smashing them does damage").
  api.registerNpcCombatOption?.("Smash-ice", [706, 707]);
  api.onCanAttack(iceBlockAttack);
  api.onCustomEvent("npc:added", passiveIceBlock);
  api.onNpcBeforeDeath(freeIceBlock);
  api.onCustomEvent("chill:drain", icePath.slipCheck);
  dessous.register();
  api.onPlayerLocationChange(traps.onMove);
  api.onObjectInteraction(handleObjectInteraction);
  api.onObjectInteraction("Pyramid entrance", { Open: openPyramidEntrance });
  api.onObjectRoute(routePyramidEntrance);
  api.onNpcRoute(cancelPyramidPassage);
  api.onWalkRoute(cancelPyramidPassage);
  api.onPlayerDisconnect(cancelPyramidPassage);
  api.onPlayerLogout(cancelPyramidPassage);
  api.onZoneEnter(FAREED_ROOM_ZONE, handleFareedRoomEnter);
  api.onZoneEnter(SHADOW_DIAMOND_ZONE, handleShadowRoomEnter);
  api.onZoneExit(DAMIS_LEASH_ZONE, dismissDamis);
  api.onZoneExit(FAREED_ROOM_ZONE, dismissFareed);
  api.onZoneEnter(KAMIL_ZONE, raiseKamil);
  api.onZoneExit(KAMIL_PATH_ZONE, dismissKamil);
  api.onZoneExit(DESSOUS_GRAVEYARD_ZONE, dismissDessous);
  api.onPlayerLogout(dismissBosses);
  api.onPlayerDisconnect(dismissBosses);
  api.onServerStartup(installQuestObjects);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrapComplete);
  api.onCustomEvent("quest:completed", questCompleted);
  api.onCustomEvent("quest:completed-scroll-closed", completionScrollClosed);
  api.onCustomEvent("interface:closed", completionScrollGone);
  api.onPlayerBeforeDeath(damisOutlivesPlayer);
  api.onPlayerBeforeDeath(mirrors.abandonView);
  // Smoke Dungeon: torches, smoke, Fareed.
  api.onServerStartup(smokeDungeon.startSmoke);
  api.onPlayerLogin(smokeDungeon.torchesAtLogin);
  api.onPlayerLogin(smokeDungeon.followSmoke);
  api.onZoneEnter(smokeDungeon.SMOKE_ZONE, smokeDungeon.enterSmoke);
  api.onZoneExit(smokeDungeon.SMOKE_ZONE, smokeDungeon.leaveSmoke);
  api.onCustomEvent("combat:damage-apply", smokeDungeon.smokeLands);
  api.onNpcImmune(smokeDungeon.FAREED_ID, smokeDungeon.fareedMagic);
  api.onCombatHitResolved(smokeDungeon.fareedHeat);
  // Ice Path: spiked boots.
  api.onCanEquip(icePath.canWearBoots);
  api.onZoneExit(icePath.ICE_PATH_ZONE, icePath.checkBoots);
  // Kamil and Damis.
  api.onNpcImmune(bossRules.KAMIL_ID, bossRules.kamilMagic);
  api.onCustomEvent("magic:hit-effects", bossRules.kamilMagicEffects);
  api.onCustomEvent("magic:utility-effect-check", bossRules.kamilMagicEffects);
  // The Stranger.
  api.onCombatHitPrepare(stranger.strangerAttacks);
  stranger.register();
  api.onNpcDeath(stranger.strangerDied);
  api.onPlayerLogout(smokeDungeon.leaveSmoke);
  api.onPlayerDisconnect(smokeDungeon.leaveSmoke);
  api.onPlayerLogout(smokeDungeon.forgetTorches);
  api.onPlayerDisconnect(smokeDungeon.forgetTorches);
  api.onPlayerLogout(mirrors.abandonView);
  api.onPlayerDisconnect(mirrors.abandonView);
  api.onPlayerLogout(stranger.forget);
  api.onPlayerDisconnect(stranger.forget);
};
