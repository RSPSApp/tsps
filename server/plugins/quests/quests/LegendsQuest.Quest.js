/**
 * Legends' Quest (members).
 *
 * The words come from the "Legends' Quest" transcript page; this plugin supplies
 * the variant selector for the Legends' guards, Radimus Erkle, the jungle
 * foresters, Gujuo, Ungadulu, Viyeldi, San Tojalon, Irvig Senay, Ranalph Devere
 * and Echned Zekin, answers the wiki prose conditions, runs the start hook, and
 * drives the item/object/NPC gameplay around them.
 *
 * Stages (real OSRS varp 139, mirroring LostCity quest_legends constant values):
 *   0 not started, 1 started (Radimus notes), 2 jungle mapped, 3 got bullroarer,
 *   4 swung bullroarer (met Gujuo), 5 agreed to free Ungadulu, 6 found cave
 *   entrance, 7 spoke Ungadulu, 8 Gujuo told of sacred water, 10 sacred water in
 *   the bowl, 11 Binding Book used, 12 Nezikchened beaten at the fire wall,
 *   13 seeds germinated, 14 sacred pool dried up, 15 learned the bravery potion,
 *   16 entered the lower caves, 17 crystal fused into the heart crystal,
 *   18 heart crystal in the recess, 19 boulder pushed, 20 dark dagger received,
 *   22 Nezikchened beaten at the spring, 25 sacred water collected,
 *   30 Yommi totem carved, 32 final Nezikchened summoned, 35 final Nezikchened
 *   beaten, 40 totem replaced, 45 gilded totem received, 50 returned to Radimus,
 *   55/60/65/70 guild training, 70 complete.
 *
 * Requirements: 107 quest points, Family Crest, Heroes' Quest, Shilo Village,
 * Underground Pass and 10 skills at 50 (Agility, Crafting, Herblore, Magic,
 * Mining, Prayer, Smithing, Strength, Thieving, Woodcutting).
 *
 * Source: Live OSRS rev 243.1 capture (world 346, ticks 0-8848) for the full
 * quest flow (gem room, Charge Orb magic gate, winch re-entry, Viyeldi hat,
 * underground boulder/spring, Yommi tree growth/rot/healing timers, guild
 * doors at stage 50, trial XP and completion); LostCityRS/Content
 * scripts/quests/quest_legends (pinned in issue #196) and GregHib/void
 * LegendsQuest.kt (pinned) for legacy transcript/helper structure.
 *
 * Remaining simplifications (documented gaps):
 *  - Hero crystals use the NPC drop table. Its quest and ownership conditions
 *    are not enforced yet.
 *  - Nezikchened, Echned Zekin, Viyeldi and Gujuo are spawned owner-only when
 *    the quest reaches them (they are not cache map spawns in this server).
 *  - Radimus Erkle's world spawn ids (10712/10713) are not in the dialogue
 *    index, so his Talk-to/item-on-NPC paths start the "Legends' Quest" page
 *    directly through startTranscript.
 *  - The requirement check reads quest points, the five prerequisite quests
 *    (Family Crest, Heroes' Quest, Shilo Village, Underground Pass, Waterfall
 *    Quest) and the ten required skills from the shared player attributes.
 *  - Radimus's four training rewards are granted from the guild training menu
 *    (30,000 XP each, the post-2022 value); the completion scroll lists them as
 *    an other-reward.
 */
module.exports = function registerLegendsQuest(api) {
  const {
    Skill,
    HitDamage,
    HitMask,
    Location,
    GameObject,
    ObjectManager,
    RegionManager,
    CountdownTask,
    TaskManager,
    Item,
    ItemOnGroundManager,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  let obstacleRunnerReady = false;

  let quest;

  const VARP_LEGENDS_QUEST = 139; // OSRS varp 139 (RuneLite VarPlayerID.LEGENDSQUEST)
  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 1;
  const STAGE_MAPPED = 2;
  const STAGE_GOT_BULLROARER = 3;
  const STAGE_SWUNG_BULLROARER = 4;
  const STAGE_ACCEPTED = 5;
  const STAGE_FOUND_ENTRANCE = 6;
  const STAGE_SPOKE_UNGADULU = 7;
  const STAGE_ASKED_HOLY_WATER = 8;
  const STAGE_FILLED_BOWL = 10;
  const STAGE_SUMMONED_FIRE = 11;
  const STAGE_DEFEATED_FIRE = 12;
  const STAGE_GERMINATED = 13;
  const STAGE_POOL_DRIED = 14;
  const STAGE_TALK_GUJUO_POOL = 15;
  const STAGE_ENTER_LOWER = 16;
  const STAGE_CRYSTAL_SMELTED = 17;
  const STAGE_HEART_IN_RECESS = 18;
  const STAGE_PUSHED_BOULDER = 19;
  const STAGE_RECEIVED_DAGGER = 20;
  const STAGE_DEFEATED_WATER = 22;
  const STAGE_SACRED_WATER = 25;
  const STAGE_COLLECTED_TOTEM = 30;
  const STAGE_SPAWNED_FINAL = 32;
  const STAGE_DEFEATED_FINAL = 35;
  const STAGE_REPLACED_TOTEM = 40;
  const STAGE_GOT_GILDED = 45;
  const STAGE_RETURNED = 50;
  const STAGE_TRAINING_4 = 70;
  const STAGE_COMPLETE = 70;

  const PAGE = "Legends' Quest";

  const RADIMUS_IDS = new Set([
    NpcIdentifiers.RADIMUS_ERKLE, // 3953 indexed transcript id
    10712, // spawned Radimus Erkle (npc-spawns.json, unindexed)
    10713, // spawned Radimus Erkle
  ]);
  const GUARD_IDS = new Set([NpcIdentifiers.LEGENDS_GUARD, NpcIdentifiers.LEGENDS_GUARD_2]);
  const FORESTER_IDS = new Set([NpcIdentifiers.JUNGLE_FORESTER, NpcIdentifiers.JUNGLE_FORESTER_2]);
  const GUJUO_ID = NpcIdentifiers.GUJUO;
  const UNGADULU_IDS = new Set([NpcIdentifiers.UNGADULU, NpcIdentifiers.UNGADULU_2]);
  const VIYELDI_ID = NpcIdentifiers.VIYELDI;
  const HERO_IDS = new Map([
    [NpcIdentifiers.SAN_TOJALON, { itemId: ItemIdentifiers.CHUNK_OF_CRYSTAL, label: "chunk" }],
    [NpcIdentifiers.IRVIG_SENAY, { itemId: ItemIdentifiers.HUNK_OF_CRYSTAL, label: "hunk" }],
    [NpcIdentifiers.RANALPH_DEVERE, { itemId: ItemIdentifiers.LUMP_OF_CRYSTAL, label: "lump" }],
  ]);
  const ECHNED_ID = NpcIdentifiers.ECHNED_ZEKIN;
  const NEZIKCHENED_ID = NpcIdentifiers.NEZIKCHENED;
  const BOULDER_NPC_ID = NpcIdentifiers.BOULDER_3; // 3967 (boulder_legends)

  const RADIMUS_NOTES = ItemIdentifiers.RADIMUS_NOTES; // 714
  const RADIMUS_NOTES_2 = ItemIdentifiers.RADIMUS_NOTES_2; // 715 completed map
  const BULLROARER = ItemIdentifiers.BULLROARER; // 716
  const SCRAWLED_NOTE = ItemIdentifiers.SCRAWLED_NOTE; // 717
  const A_SCRIBBLED_NOTE = ItemIdentifiers.A_SCRIBBLED_NOTE; // 718
  const SCRUMPLED_NOTE = ItemIdentifiers.SCRUMPLED_NOTE; // 719
  const SKETCH = ItemIdentifiers.SKETCH; // 720
  const GOLD_BOWL = ItemIdentifiers.GOLD_BOWL; // 721 empty
  const BLESSED_GOLD_BOWL = ItemIdentifiers.BLESSED_GOLD_BOWL; // 722 blessed empty
  const GOLDEN_BOWL = ItemIdentifiers.GOLDEN_BOWL; // 723 water
  const GOLDEN_BOWL_2 = ItemIdentifiers.GOLDEN_BOWL_2; // 724 pure
  const GOLDEN_BOWL_3 = ItemIdentifiers.GOLDEN_BOWL_3; // 725 blessed water
  const GOLDEN_BOWL_4 = ItemIdentifiers.GOLDEN_BOWL_4; // 726 blessed pure
  const HOLLOW_REED = ItemIdentifiers.HOLLOW_REED; // 727
  const HOLLOW_REED_2 = ItemIdentifiers.HOLLOW_REED_2; // 728 soggy
  const SHAMANS_TOME = ItemIdentifiers.SHAMANS_TOME; // 729
  const BINDING_BOOK = ItemIdentifiers.BINDING_BOOK; // 730
  const ENCHANTED_VIAL = ItemIdentifiers.ENCHANTED_VIAL; // 731
  const HOLY_WATER = ItemIdentifiers.HOLY_WATER; // 732
  const YOMMI_TREE_SEEDS = ItemIdentifiers.YOMMI_TREE_SEEDS; // 735
  const YOMMI_TREE_SEEDS_2 = ItemIdentifiers.YOMMI_TREE_SEEDS_2; // 736 germinated
  const SNAKEWEED_MIXTURE = ItemIdentifiers.SNAKEWEED_MIXTURE; // 737
  const ARDRIGAL_MIXTURE = ItemIdentifiers.ARDRIGAL_MIXTURE; // 738
  const BRAVERY_POTION = ItemIdentifiers.BRAVERY_POTION; // 739
  const CHUNK_OF_CRYSTAL = ItemIdentifiers.CHUNK_OF_CRYSTAL; // 741
  const HUNK_OF_CRYSTAL = ItemIdentifiers.HUNK_OF_CRYSTAL; // 742
  const LUMP_OF_CRYSTAL = ItemIdentifiers.LUMP_OF_CRYSTAL; // 743
  const HEART_CRYSTAL = ItemIdentifiers.HEART_CRYSTAL; // 744
  const HEART_CRYSTAL_2 = ItemIdentifiers.HEART_CRYSTAL_2; // 745 glowing
  const DARK_DAGGER = ItemIdentifiers.DARK_DAGGER; // 746
  const GLOWING_DAGGER = ItemIdentifiers.GLOWING_DAGGER; // 747
  const HOLY_FORCE = ItemIdentifiers.HOLY_FORCE; // 748
  const YOMMI_TOTEM = ItemIdentifiers.YOMMI_TOTEM; // 749
  const GILDED_TOTEM = ItemIdentifiers.GILDED_TOTEM; // 750
  const PAPYRUS = ItemIdentifiers.PAPYRUS; // 970
  const CHARCOAL = ItemIdentifiers.CHARCOAL; // 973
  const MACHETE = ItemIdentifiers.MACHETE; // 975
  const KNIFE = ItemIdentifiers.KNIFE; // 946
  const ROPE = ItemIdentifiers.ROPE; // 954
  const VIAL = ItemIdentifiers.VIAL; // 229
  const VIAL_OF_WATER = ItemIdentifiers.VIAL_OF_WATER; // 227
  const SNAKE_WEED = ItemIdentifiers.SNAKE_WEED; // 1526
  const ARDRIGAL = ItemIdentifiers.ARDRIGAL; // 1528
  const GOLD_BAR = ItemIdentifiers.GOLD_BAR; // 2357
  const HAMMER = ItemIdentifiers.HAMMER; // 2347
  const SOUL_RUNE = ItemIdentifiers.SOUL_RUNE; // 566
  const MIND_RUNE = ItemIdentifiers.MIND_RUNE; // 558
  const EARTH_RUNE = ItemIdentifiers.EARTH_RUNE; // 557
  const LAW_RUNE = ItemIdentifiers.LAW_RUNE; // 563
  const LOCKPICK = ItemIdentifiers.LOCKPICK; // 1523
  const COINS = ItemIdentifiers.COINS; // 995
  const RUNE_AXE = ItemIdentifiers.RUNE_AXE; // 1359
  const YOMMI_AXES = new Set([
    ItemIdentifiers.RUNE_AXE, // 1359
    ItemIdentifiers.DRAGON_AXE, // 6739
    ItemIdentifiers.INFERNAL_AXE, // 13241
    ItemIdentifiers._3RD_AGE_AXE, // 20011
    ItemIdentifiers.GILDED_AXE, // 23279
    ItemIdentifiers.CRYSTAL_AXE, // 23673
  ]);
  const ALL_AXES = new Set([
    ItemIdentifiers.BRONZE_AXE,
    ItemIdentifiers.IRON_AXE,
    ItemIdentifiers.STEEL_AXE,
    ItemIdentifiers.BLACK_AXE,
    ItemIdentifiers.MITHRIL_AXE,
    ItemIdentifiers.ADAMANT_AXE,
    ...YOMMI_AXES,
  ]);
  const MACHETES = new Set([
    ItemIdentifiers.MACHETE, // 975
    ItemIdentifiers.OPAL_MACHETE, // 6313
    ItemIdentifiers.JADE_MACHETE, // 6315
    ItemIdentifiers.RED_TOPAZ_MACHETE, // 6317
  ]);
  const LOGS = ItemIdentifiers.LOGS; // 1511
  const BLUE_HAT = ItemIdentifiers.BLUE_HAT_3; // 740 (viyeldihat)
  const UNPOWERED_ORB = ItemIdentifiers.UNPOWERED_ORB; // 567
  const SAPPHIRE = ItemIdentifiers.SAPPHIRE; // 1607
  const DIAMOND = ItemIdentifiers.DIAMOND; // 1601
  const RUBY = ItemIdentifiers.RUBY; // 1603
  const RED_TOPAZ = ItemIdentifiers.RED_TOPAZ; // 1613
  const JADE = ItemIdentifiers.JADE; // 1611
  const EMERALD = ItemIdentifiers.EMERALD; // 1605
  const OPAL = ItemIdentifiers.OPAL; // 1609
  const CUT_GEM_NAMES = new Map([
    [SAPPHIRE, "sapphire"],
    [DIAMOND, "diamond"],
    [RUBY, "ruby"],
    [RED_TOPAZ, "red topaz"],
    [JADE, "jade"],
    [EMERALD, "emerald"],
    [OPAL, "opal"],
  ]);
  // Live OSRS rev 243.1 capture (ticks 2319-2438): the seven carved rocks in the gem room.
  const GEM_ROCKS = [
    { x: 2781, y: 9291, bit: 1, itemId: SAPPHIRE, name: "sapphire" },
    { x: 2774, y: 9287, bit: 2, itemId: DIAMOND, name: "diamond" },
    { x: 2767, y: 9289, bit: 4, itemId: RUBY, name: "ruby" },
    { x: 2772, y: 9295, bit: 8, itemId: RED_TOPAZ, name: "red topaz" },
    { x: 2771, y: 9303, bit: 16, itemId: JADE, name: "jade" },
    { x: 2757, y: 9297, bit: 32, itemId: EMERALD, name: "emerald" },
    { x: 2764, y: 9309, bit: 64, itemId: OPAL, name: "opal" },
  ];
  const ALL_GEMS_MASK = 0x7f;
  const BOOK_OF_BINDING_TILE = { x: 2765, y: 9297, z: 0 };
  const GEM_ROOM_CENTER = { x: 2764, y: 9296, z: 0 };
  const VIYELDI_HAT_TILE = { x: 2379, y: 4712, z: 0 };

  const ENTRANCE_ROCKS = new Set([
    ObjectIdentifiers.MOSSY_ROCK, // 2900 lgshamancaverock1
    ObjectIdentifiers.MOSSY_ROCK_2, // 2901 lgshamancaverock2
    ObjectIdentifiers.ROCKS_6, // 2902 lgshamancaverock3
  ]);
  const CAVE_EXITS = new Set([
    ObjectIdentifiers.CAVE_ENTRANCE_15, // 2903
    ObjectIdentifiers.CAVE_ENTRANCE_16, // 2904
  ]);
  const FIRE_WALLS = new Set([ObjectIdentifiers.FIRE_WALL, ObjectIdentifiers.FIRE_WALL_2]); // 2908/2909
  const OUTER_GATES = new Set([ObjectIdentifiers.ANCIENT_GATE, ObjectIdentifiers.ANCIENT_GATE_2]); // 2912/2913
  const MINING_BOULDERS = new Set([
    ObjectIdentifiers.BOULDER, // 2919
    ObjectIdentifiers.BOULDER_2, // 2920
    ObjectIdentifiers.BOULDER_3, // 2921
  ]);
  const STRENGTH_GATES = new Set([
    ObjectIdentifiers.ANCIENT_GATE_3, // 2922
    ObjectIdentifiers.ANCIENT_GATE_4, // 2923
    ObjectIdentifiers.ANCIENT_GATE_5, // 2924
    ObjectIdentifiers.ANCIENT_GATE_6, // 2925
  ]);
  const MAGIC_GATES = new Set([ObjectIdentifiers.ANCIENT_GATE_7, ObjectIdentifiers.ANCIENT_GATE_8]); // 2930/2931
  const CLIMB_OVER_ROCKS = new Set([
    ObjectIdentifiers.ROCKY_LEDGE, // 2959
    ObjectIdentifiers.ROCKY_LEDGE_2, // 2960
    ObjectIdentifiers.ROCKY_LEDGE_3, // 2961
    ObjectIdentifiers.ROCKS_7, // 2962
    ObjectIdentifiers.ROCKS_8, // 2963
    ObjectIdentifiers.ROCKS_9, // 2964
  ]);
  const SEARCH_TABLE = ObjectIdentifiers.TABLE_36; // 2906
  const SEARCH_CRATE = ObjectIdentifiers.CRATE_22; // 2905
  const SEARCH_BED = ObjectIdentifiers.BED_20; // 2907
  const SEARCH_DESK = ObjectIdentifiers.DESK; // 2910
  const SEARCH_BOOKCASE = ObjectIdentifiers.BOOKCASE_12; // 2911 (eastern bookcase, hides the trial crevice)
  const TRIAL_CREVICE = ObjectIdentifiers.CREVICE_6; // 2918 (cave side of the bookcase crevice)
  const TUNNEL_CREVICE = ObjectIdentifiers.CREVICE_52; // 53242 (entry tunnel shortcut to the shaman room)
  const JAGGED_WALL = ObjectIdentifiers.JAGGED_WALL; // 2926 (LostCity crumbled wall)
  const MARKED_WALL = ObjectIdentifiers.MARKED_WALL; // 2927 (LostCity lgancientwalldoor)
  const CARVED_ROCK = ObjectIdentifiers.CARVED_ROCK; // 2928
  const BURIED_SKELETON = ObjectIdentifiers.BURIED_SKELETON_3; // 2929
  const WINCH_NO_ROPE = ObjectIdentifiers.WINCH_5; // 2934
  const WINCH_ROPE = ObjectIdentifiers.WINCH_6; // 2935
  const CORRUPT_TOTEMS = new Set([ObjectIdentifiers.TOTEM_POLE_2, ObjectIdentifiers.TOTEM_POLE_4]); // 2936/2938
  const GOOD_TOTEM = ObjectIdentifiers.TOTEM_POLE_3; // 2937
  const UNDERGROUND_WATER_POOL = ObjectIdentifiers.SACRED_WATER; // 2941 (lgwaterpool, revealed under Boulder)
  const KHARAZI_TREES = new Set([ObjectIdentifiers.JUNGLE_TREE_2, ObjectIdentifiers.JUNGLE_TREE_3]); // 2889, 2890
  const KHARAZI_BUSHES = new Set([ObjectIdentifiers.JUNGLE_BUSH, ObjectIdentifiers.JUNGLE_BUSH_2]); // 2892, 2893
  const KHARAZI_JUNGLE_STUMP = ObjectIdentifiers.TREE_STUMP_21; // 2891
  const KHARAZI_STUMP = ObjectIdentifiers.TREE_STUMP_13; // 1353
  const KHARAZI_SLASHED_BUSH = ObjectIdentifiers.SLASHED_BUSH; // 2894
  const SACRED_POOL = ObjectIdentifiers.WATER_POOL; // 2942 (LostCity sacred_water)
  const POLLUTED_POOL = ObjectIdentifiers.POLLUTED_WATER; // 2943
  const REEDS = ObjectIdentifiers.TALL_REEDS; // 2944
  const YOMMI_BABY = ObjectIdentifiers.YOMMI_TREE_BABY; // 2945
  const YOMMI_SAPLING = ObjectIdentifiers.YOMMI_TREE_SAPLING; // 2946
  const YOMMI_SAPLING_DEAD = ObjectIdentifiers.DEAD_YOMMI_SAPLING; // 2947
  const YOMMI_ADULT = ObjectIdentifiers.ADULT_YOMMI_TREE; // 2948
  const YOMMI_ADULT_DEAD = ObjectIdentifiers.DEAD_YOMMI; // 2949
  const YOMMI_FELLED = ObjectIdentifiers.FELLED_YOMMI_TREE; // 2950
  const YOMMI_FELLED_ROTTEN = ObjectIdentifiers.ROTTEN_YOMMI; // 2951
  const YOMMI_TRIMMED = ObjectIdentifiers.TRIMMED_YOMMI; // 2952
  const YOMMI_TRIMMED_ROTTEN = ObjectIdentifiers.ROTTEN_YOMMI_TREE; // 2953
  const YOMMI_TOTEM_OBJECT = ObjectIdentifiers.TOTEM_POLE_6; // 2954
  const YOMMI_TOTEM_ROTTEN = ObjectIdentifiers.ROTTEN_TOTEM_POLE; // 2955
  const YOMMI_DEAD_OBJECTS = new Set([
    YOMMI_SAPLING_DEAD,
    YOMMI_ADULT_DEAD,
    YOMMI_FELLED_ROTTEN,
    YOMMI_TRIMMED_ROTTEN,
    YOMMI_TOTEM_ROTTEN,
  ]);
  const DAMAGED_EARTH = ObjectIdentifiers.DAMAGED_EARTH; // 2957
  const FERTILE_SOIL = ObjectIdentifiers.FERTILE_SOIL; // 2956
  const CLIMBING_ROPE = ObjectIdentifiers.CLIMBING_ROPE_2; // 2958
  const DRAGONS_EYE_ROCK = ObjectIdentifiers.MOSSY_ROCK_3; // 2965
  const LEGENDS_FURNACE = ObjectIdentifiers.FURNACE_2; // 2966
  const RECESS_EMPTY = ObjectIdentifiers.RECESS; // 2969
  const RECESS_FULL = ObjectIdentifiers.FILLED_RECESS; // 2970
  const SHIMMERING_FIELD = ObjectIdentifiers.SHIMMERING_FIELD; // 2971
  // RSProx 20261121T071043 (rev 242, ticks 56-58 gate, 140-143 doors): both leaves are walls on the north
  // edge of their tile. On the click both become inviswall 38848, the open leaves stand one tile north
  // (rotations 0 and 2), the player steps one tile across and the leaves are restored two ticks later.
  const GUILD_ENTRANCES = [
    // The grounds gate needs only the quest's quest points and prerequisite quests; the building's
    // doors need Legends' Quest complete.
    { closed: [2391, 2392], open: [1573, 1574], y: 3349, sound: 71,
      message: "The guards salute you as you walk past.", shout: "Legends Guild Member Approaching!",
      allowed: (player) => questStage(player) >= STAGE_COMPLETE || meetsQuestRequirements(player),
      // shortcut: uncaptured refusal; replace with the guards' real lines when a capture has them.
      refusal: "You need 107 quest points and to have completed Family Crest, Heroes' Quest, Shilo Village, Underground Pass and Waterfall Quest to enter." },
    { closed: [ObjectIdentifiers.LEGENDS_GUILD_DOOR, ObjectIdentifiers.LEGENDS_GUILD_DOOR_2], open: [2898, 2899], y: 3373, sound: 46,
      message: "You push the huge Legends' Guild doors open.",
      // Live rev 243.1 tick 8309: stage 50 (after turning in the gilded totem) enters the main hall for training.
      allowed: (player) => questStage(player) >= STAGE_RETURNED,
      refusal: "You need to complete the Legends' quest before you can enter the Legends' Guild." },
  ];
  const GUILD_ENTRANCE_XS = [2728, 2729];
  const GUILD_INVISWALL = 38848;
  const GUILD_TOTEM = 2638;
  const crossingGuild = new WeakSet();

  const START_HOOK = "quest:legends-quest:start";
  const COMPLETE_ACTION_ID = "7BEgA_"; // "Congratulations! Quest complete!"
  const HAND_IN_TOTEM_ACTION_ID = "ESPQzk"; // Radimus takes the totem/map
  const SKETCH_MESSAGE_ID = "PkIGcg"; // Gujuo draws the bowl sketch
  const BOWL_BLESSED_MESSAGE_ID = "fV9en4";
  const FORESTER_BULLROARER_MESSAGE_IDS = new Set(["RvfARj", "-SsmZ2"]);
  const ECHNED_DAGGER_MESSAGE_ID = "ZqAjeH"; // Echned gives the dark dagger
  const ECHNED_TAKES_DAGGER_MESSAGE_ID = "O5P-3-";
  const GILDED_TOTEM_MESSAGE_ID = "PrLJcc"; // Gujuo offers the gilded totem
  const GUIDE_TELEPORT_ACTION_ID = "Ss9xRo";
  const DAGGER_THROW_MESSAGE_ID = "_pGLCQ";
  const TRAINING_XP_MESSAGE_ID = "2kh5We"; // "The training increases your [skill] experience."

  const MAP_ATTRIBUTE = "quest.legends_quest.map"; // 1 west, 2 middle, 4 east
  const BOWL_USES_ATTRIBUTE = "quest.legends_quest.bowl_uses";
  const RUNES_ATTRIBUTE = "quest.legends_quest.runes";
  const ROPE_ATTRIBUTE = "quest.legends_quest.winch_rope";
  const BRAVERY_ATTRIBUTE = "quest.legends_quest.bravery";
  const VIYELDI_ATTRIBUTE = "quest.legends_quest.viyeldi";
  const CRYSTALS_ATTRIBUTE = "quest.legends_quest.crystals"; // 1 chunk, 2 hunk, 4 lump
  const SOAKED_ATTRIBUTE = "quest.legends_quest.soaked";
  const GEMS_ATTRIBUTE = "quest.legends_quest.gems"; // 7-bit mask for the gem room rocks

  const KHARAZI = { minX: 2720, maxX: 2980, minY: 2880, maxY: 2938, levels: [0] };
  // OSRS Shaman cave crevice drop (LostCity 0_43_145_21_61); the cave floor west
  // of the entry tunnel. (2797,9341) is a wall tile and strands the player.
  const SHAMAN_CAVE_ENTRANCE = { x: 2773, y: 9341, z: 0 };
  const SHAMAN_CAVE_EXIT = { x: 2781, y: 2934, z: 0 };
  const LOWER_CAVES = { x: 2377, y: 4712, z: 0 };
  const CLIMB_BACK = { x: 2760, y: 9328, z: 0 };
  // The bookcase squeeze the trial route starts from (0_43_145_47_61).
  const TRIAL_ENTRY = { x: 2799, y: 9341, z: 0 };
  const TRIAL_RETURN = { x: 2796, y: 9338, z: 0 };
  // The magic gate blows the player between the gem room and the winch room
  // (0_43_145_11_40 / 0_43_145_11_32).
  const MAGIC_GATE_LANDING = { x: 2763, y: 9320, z: 0 };
  const MAGIC_GATE_RETURN = { x: 2763, y: 9312, z: 0 };
  const BARRIER_DESTINATION = { x: 2421, y: 4690, z: 0 };
  const JUNGLE_EDGE = { x: 2865, y: 2941, z: 0 };
  const RUNE_ORDER = [SOUL_RUNE, MIND_RUNE, EARTH_RUNE, LAW_RUNE, LAW_RUNE];
  const RUNE_LETTERS = [
    { name: "Soul Rune", ordinal: "first", letter: "S" },
    { name: "Mind Rune", ordinal: "second", letter: "M" },
    { name: "Earth Rune", ordinal: "third", letter: "E" },
    { name: "Law Rune", ordinal: "fourth", letter: "L" },
    { name: "Law Rune", ordinal: "fifth", letter: "L" },
  ];
  const CHARGE_ORB_GATE_SPELLS = [
    { name: "charge water orb", level: 56, xp: 66, spotanim: 149, sound: 118, runes: [[ItemIdentifiers.COSMIC_RUNE, 3], [ItemIdentifiers.WATER_RUNE, 30]] },
    { name: "charge earth orb", level: 60, xp: 70, spotanim: 151, sound: 115, runes: [[ItemIdentifiers.COSMIC_RUNE, 3], [ItemIdentifiers.EARTH_RUNE, 30]] },
    { name: "charge fire orb", level: 63, xp: 73, spotanim: 152, sound: 117, runes: [[ItemIdentifiers.COSMIC_RUNE, 3], [ItemIdentifiers.FIRE_RUNE, 30]] },
    { name: "charge air orb", level: 66, xp: 76, spotanim: 150, sound: 116, runes: [[ItemIdentifiers.COSMIC_RUNE, 3], [ItemIdentifiers.AIR_RUNE, 30]] },
  ];
  let magicGateSpells = null;

  /** Wiki: 50 in most skills, 52 Mining, 56 Magic, 45 Herblore and 42 Prayer. */
  const REQUIRED_SKILLS = [
    [Skill.AGILITY, 50, "Agility"],
    [Skill.CRAFTING, 50, "Crafting"],
    [Skill.HERBLORE, 45, "Herblore"],
    [Skill.MAGIC, 56, "Magic"],
    [Skill.MINING, 52, "Mining"],
    [Skill.PRAYER, 42, "Prayer"],
    [Skill.SMITHING, 50, "Smithing"],
    [Skill.STRENGTH, 50, "Strength"],
    [Skill.THIEVING, 50, "Thieving"],
    [Skill.WOODCUTTING, 50, "Woodcutting"],
  ];
  const REQUIRED_QUEST_POINTS = 107;
  const REQUIRED_QUESTS = [
    ["quest.family_crest.stage", 11, "Family Crest"],
    ["quest.heroes_quest.stage", 15, "Heroes' Quest"],
    ["quest.shilo_village.stage", 15, "Shilo Village"],
    ["quest.underground_pass.stage", 11, "Underground Pass"],
  ];

  const TRAINING_SKILLS = [
    ["attack", "Attack", Skill.ATTACK],
    ["defence", "Defence", Skill.DEFENCE],
    ["strength", "Strength", Skill.STRENGTH],
    ["hitpoints", "Hitpoints", Skill.HITPOINTS],
    ["prayer", "Prayer", Skill.PRAYER],
    ["magic", "Magic", Skill.MAGIC],
    ["woodcutting", "Woodcutting", Skill.WOODCUTTING],
    ["crafting", "Crafting", Skill.CRAFTING],
    ["smithing", "Smithing", Skill.SMITHING],
    ["herblore", "Herblore", Skill.HERBLORE],
    ["agility", "Agility", Skill.AGILITY],
    ["thieving", "Thieving", Skill.THIEVING],
  ];

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const give = (player, itemId, amount = 1) => player.getInventory().adds(itemId, amount);
  const take = (player, itemId, amount = 1) => player.getInventory().deleteNumber(itemId, amount);
  const hasAny = (player, itemIds) => itemIds.some((itemId) => held(player, itemId));
  const skillLevel = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
  const questStage = (player) => quest.getStage(player);

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function"
      ? inventory.getFreeSlots()
      : inventory.isFull()
        ? 0
        : 28;
  }

  function inKharazi(player) {
    const location = player.getLocation();
    const x = location.getX();
    const y = location.getY();
    const z = location.getZ();
    return x >= KHARAZI.minX && x <= KHARAZI.maxX && y >= KHARAZI.minY && y <= KHARAZI.maxY && (!z || KHARAZI.levels.includes(z));
  }

  function mapSectionAt(player) {
    const x = player.getLocation().getX();
    if (x < 2810) return { bit: 1, name: "Western" };
    if (x < 2880) return { bit: 2, name: "Middle" };
    return { bit: 4, name: "Eastern" };
  }

  function mapBits(player) {
    return Number(player.getAttribute(MAP_ATTRIBUTE)) || 0;
  }

  function allMapped(player) {
    return (mapBits(player) & 7) === 7;
  }

  function runeCount(player) {
    return Number(player.getAttribute(RUNES_ATTRIBUTE)) || 0;
  }

  function crystalBits(player) {
    return Number(player.getAttribute(CRYSTALS_ATTRIBUTE)) || 0;
  }

  function gemBits(player) {
    return Number(player.getAttribute(GEMS_ATTRIBUTE)) || 0;
  }

  function gemRockAt(location) {
    const x = Number(location?.getX?.() ?? location?.x);
    const y = Number(location?.getY?.() ?? location?.y);
    return GEM_ROCKS.find((rock) => rock.x === x && rock.y === y) ?? null;
  }

  function hasYommiAxe(player) {
    for (const axeId of YOMMI_AXES) {
      if (held(player, axeId)) return true;
      if (player.getEquipment?.()?.contains?.(axeId)) return true;
    }
    return false;
  }

  function hasAnyTool(player, toolSet) {
    for (const id of toolSet) {
      if (held(player, id)) return true;
      if (player.getEquipment?.()?.contains?.(id)) return true;
    }
    return false;
  }

  // RSProx 2951, 2952 and local 1002695: repeated swings for trees. No guaranteed
  // wood or XP. The occasional bonus roll is deferred until its chance is known.
  const { findBestUsableAxe } = require("../../skills/Woodcutting.plugin.js");
  const hackingKharazi = new WeakMap();

  function kharaziLandingTile(x, y, z) {
    if (standableTile(x, y, z)) return true;
    // Live OSRS rev 243.1 ticks 6061 & 6072: the Kharazi Jungle border strip has map
    // flag 0x200000 (blocked floor), so hacking steps 2 tiles onto the next jungle tile.
    const objs = api.core.MapObjects?.getObjectsAt?.(new Location(x, y, z), null) ?? [];
    return objs.some((o) => {
      const id = o.getId?.();
      return KHARAZI_TREES.has(id) || KHARAZI_BUSHES.has(id) || id === KHARAZI_JUNGLE_STUMP || id === KHARAZI_STUMP || id === KHARAZI_SLASHED_BUSH;
    });
  }

  function canNavigateJungle(player) {
    return quest.isComplete(player) || (questStage(player) >= STAGE_STARTED && hasAny(player, [RADIMUS_NOTES, RADIMUS_NOTES_2]));
  }

  function hackKharaziObstacle(player, object, isTree) {
    if (!object || hackingKharazi.get(player)?.isRunning()) return;
    if (!canNavigateJungle(player)) {
      player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder()
        .add(new api.core.StatementDialogue(0, "You'll get lost in this jungle without a map. You decide not to go any further."))
        .add(new api.core.EndDialogue(1)));
      return;
    }
    // Both dense jungle obstacles require the full tool kit, including a usable axe.
    const axe = findBestUsableAxe(player);
    if (!axe) {
      player.sendMessage("You need an axe you can use to cut through the jungle.");
      return;
    }
    if (!hasAnyTool(player, MACHETES)) {
      player.sendMessage("You need a machete to hack through this jungle bush.");
      return;
    }
    const origId = object.getId();
    const loc = object.getLocation();
    const ox = loc.getX();
    const oy = loc.getY();
    const oz = loc.getZ();
    const px = player.getLocation().getX();
    const py = player.getLocation().getY();
    if (player.getLocation().getZ() !== oz || Math.abs(ox - px) > 1 || Math.abs(oy - py) > 1) {
      player.sendMessage("I can't reach that!");
      return;
    }
    const dx = Math.sign(ox - px);
    const dy = Math.sign(oy - py);
    player.sendMessage(isTree ? "You swing your axe at the tree." : "You swing your machete at the jungle plant.");
    const start = player.getLocation().clone();
    const stillHacking = () => player.isRegistered() && player.getLocation().equals(start) &&
      object.getId() === origId && api.core.MapObjects.exists(object) && canNavigateJungle(player) &&
      hasAnyTool(player, MACHETES) && findBestUsableAxe(player)?.id === axe.id;
    const swing = () => player.performAnimation(new api.core.Animation(isTree ? axe.animationId : 910));
    swing();

    const finish = () => {
      hackingKharazi.delete(player);
      if (!stillHacking()) return;
      const stump = origId === ObjectIdentifiers.JUNGLE_TREE_2 ? KHARAZI_JUNGLE_STUMP : KHARAZI_STUMP;
      const cleared = replaceObject(object, isTree ? stump : KHARAZI_SLASHED_BUSH);
      if (cleared && TaskManager && CountdownTask) {
        TaskManager.submit(new CountdownTask(cleared, 7, () => {
          if (api.core.MapObjects.exists(cleared)) replaceObject(cleared, origId);
        }));
      }
      player.getPacketSender?.()?.sendSound?.(2736, 1, 0);
      player.sendMessage(isTree ? "You hack your way through the tree." : "You hack your way through the jungle bush.");
      const farX = ox + dx;
      const farY = oy + dy;
      if ((dx !== 0 || dy !== 0) && kharaziLandingTile(farX, farY, oz)) {
        player.sendMessage("You move deeper into the jungle.");
        if (!obstacleRunnerReady) {
          ObstacleRunner.init(api);
          obstacleRunnerReady = true;
        }
        ObstacleRunner.run({ player }, [{ walk: [[farX, farY]], traversalType: 1 }]);
      } else {
        player.sendMessage("This way is blocked off, no chance to get through here!");
      }
    };

    const task = new CountdownTask(player, isTree ? 10 : 2, finish);
    task.onTick = () => {
      if (!task.isRunning()) return;
      if (!stillHacking()) {
        task.stop();
        hackingKharazi.delete(player);
        return;
      }
      const left = task.getRemainingTicks();
      if (isTree && (left === 6 || left === 2)) swing();
    };
    hackingKharazi.set(player, task);
    TaskManager.submit(task);
  }

  function spawnBookOfBinding(player) {
    if (!ItemOnGroundManager || !Item) {
      if (!held(player, BINDING_BOOK)) give(player, BINDING_BOOK, 1);
      return;
    }
    const existing = api.core.World?.getItems?.()?.some?.((groundItem) =>
      !groundItem.isPendingRemoval?.() &&
      groundItem.getOwner?.() === player.getUsername?.() &&
      groundItem.getItem?.()?.getId?.() === BINDING_BOOK &&
      groundItem.getPosition?.()?.getX?.() === BOOK_OF_BINDING_TILE.x &&
      groundItem.getPosition?.()?.getY?.() === BOOK_OF_BINDING_TILE.y
    );
    if (existing) return;
    ItemOnGroundManager.registerLocation(
      player,
      new Item(BINDING_BOOK, 1),
      new Location(BOOK_OF_BINDING_TILE.x, BOOK_OF_BINDING_TILE.y, BOOK_OF_BINDING_TILE.z)
    );
  }

  function waterfallQuestComplete(player) {
    const request = { player, key: "waterfall_quest", complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    for (const [skill, level] of REQUIRED_SKILLS) {
      if (player.getSkillManager().getMaxLevel(skill) < level) return false;
    }
    return meetsQuestRequirements(player);
  }

  /** The quest points and prerequisite quests, without the skills: what the guild gate asks for. */
  function meetsQuestRequirements(player) {
    if ((Number(player.getAttribute("quest.points")) || 0) < REQUIRED_QUEST_POINTS) return false;
    if (!waterfallQuestComplete(player)) return false;
    for (const [attribute, completeAt] of REQUIRED_QUESTS) {
      if ((Number(player.getAttribute(attribute)) || 0) < completeAt) return false;
    }
    return true;
  }

  function missingRequirementText(player) {
    const missing = REQUIRED_SKILLS
      .filter(([skill, level]) => player.getSkillManager().getMaxLevel(skill) < level)
      .map(([skill, level, label]) => `${label} ${level}`);
    const lines = ["You need to complete more quests and have 107 quest points before you may start this quest."];
    lines.push("You also need these quests: Family Crest, Heroes' Quest, Shilo Village, Underground Pass and Waterfall Quest.");
    if (missing.length) lines.push(`You need: ${missing.join(", ")}.`);
    return lines;
  }

  function damage(player, amount) {
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(amount, HitMask.RED)]);
  }

  /**
   * Teleports a tick later. Object clicks first walk the player to the object
   * (walkToObject); moving inside the same tick is reverted when that walk
   * finishes, so the move has to be deferred.
   */
  function deferredMove(player, x, y, z) {
    if (!TaskManager || !CountdownTask) {
      player.moveTo(new Location(x, y, z));
      return;
    }
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (player.isRegistered?.() === false) return;
      player.moveTo(new Location(x, y, z));
    }));
  }

  /** Steps the player to the far side of a blocking object (quest trial doors/rocks). */
  function moveAcross(player, objectLocation, distance = 1) {
    const location = player.getLocation();
    const px = location.getX();
    const py = location.getY();
    const ox = Number(objectLocation?.x ?? objectLocation?.getX?.());
    const oy = Number(objectLocation?.y ?? objectLocation?.getY?.());
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) return;
    const dx = px - ox;
    const dy = py - oy;
    if (Math.abs(dx) > Math.abs(dy)) {
      deferredMove(player, ox + (dx <= 0 ? distance : -distance), py, location.getZ());
    } else {
      deferredMove(player, px, oy + (dy <= 0 ? distance : -distance), location.getZ());
    }
  }

  /**
   * True when a tile can be stood on. The old check only tested the unloaded
   * bit, so a solid loc's own tile (e.g. a 2x2 boulder, clip 0x20100) passed
   * and the click route walked the player onto it, where the route never
   * resolved. Test the route finder's floor mask instead: solid loc (0x100),
   * ground decor (0x40000), unknown (0x80000), blocked tile (0x200000) and
   * unloaded chunk (0x1000000).
   */
  function standableTile(x, y, z) {
    RegionManager.loadMapFiles?.(x, y);
    const clip = RegionManager.getRegion?.(x, y)?.getClip?.(x, y, z);
    return typeof clip === "number" && (clip & RegionManager.BLOCKED_MASK) === 0;
  }

  /**
   * The Viyeldi-caves rock ledges: cross to the first standable tile on the far
   * side, trying the straight line first and then 45-degree landings. The
   * collapsed cave is a 2D approximation of OSRS's descents, so some rocks need
   * the diagonal landing to make the ledge chain walkable.
   */
  function climbOverRocks(player, objectLocation) {
    const location = player.getLocation();
    const px = location.getX();
    const py = location.getY();
    const z = location.getZ();
    const ox = Number(objectLocation?.x ?? objectLocation?.getX?.());
    const oy = Number(objectLocation?.y ?? objectLocation?.getY?.());
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) return;
    const dx = Math.sign(ox - px);
    const dy = Math.sign(oy - py);
    if (dx === 0 && dy === 0) return;
    const dirs = [[dx, dy]];
    if (dx !== 0 && dy !== 0) dirs.push([dx, 0], [0, dy]);
    else if (dx !== 0) dirs.push([dx, 1], [dx, -1]);
    else dirs.push([1, dy], [-1, dy]);
    for (const [mx, my] of dirs) {
      if (standableTile(ox + mx, oy + my, z)) {
        deferredMove(player, ox + mx, oy + my, z);
        player.sendMessage("You climb confidently over the rocks and hold your balance well.");
        return;
      }
    }
  }

  function replaceObject(object, newId) {
    if (!object) return null;
    const location = object.getLocation();
    const replacement = new GameObject(
      newId,
      new Location(location.getX(), location.getY(), location.getZ()),
      object.getType(),
      object.getFace(),
      object.getPrivateArea() ?? null
    );
    ObjectManager.deregister(object, true);
    ObjectManager.register(replacement, true);
    return replacement;
  }

  // Per-tile timer for Yommi tree growth, 50-tick rot and damaged-earth healing.
  const yommiTimers = new Map();
  const YOMMI_ROT_TICKS = 50;
  const YOMMI_HEAL_DEAD_TICKS = 50;
  const YOMMI_HEAL_TOTEM_TICKS = 9;

  function yommiKey(location) {
    return `${location.getX()},${location.getY()},${location.getZ()}`;
  }

  function cancelYommiTimer(location) {
    const key = yommiKey(location);
    const active = yommiTimers.get(key);
    if (active) {
      active.stop?.();
      yommiTimers.delete(key);
    }
  }

  function scheduleYommiTransition(object, ticks, nextId, onRun) {
    const loc = object.getLocation();
    const key = yommiKey(loc);
    cancelYommiTimer(loc);
    if (!TaskManager || !CountdownTask) {
      const next = replaceObject(object, nextId);
      onRun?.(next);
      return;
    }
    const task = new CountdownTask(object, ticks, () => {
      if (yommiTimers.get(key) === task) yommiTimers.delete(key);
      const next = replaceObject(object, nextId);
      onRun?.(next);
    });
    yommiTimers.set(key, task);
    TaskManager.submit(task);
  }

  function bowlUses(player) {
    return Number(player.getAttribute(BOWL_USES_ATTRIBUTE)) || 0;
  }

  function setBowlUses(player, value) {
    player.setAttribute(BOWL_USES_ATTRIBUTE, value | 0);
  }

  /** Splash/drink one of the blessed bowl's water doses; empties it on the tenth. */
  function useBowlDose(player) {
    const uses = bowlUses(player);
    if (uses >= 9) {
      setBowlUses(player, 0);
      take(player, GOLDEN_BOWL_4, 1);
      give(player, BLESSED_GOLD_BOWL, 1);
      player.sendMessage("The pure water in the golden bowl has run out...");
    } else {
      setBowlUses(player, uses + 1);
    }
  }

  // ==========================================================================
  // Spawned NPC tracking (Gujuo, Nezikchened, Echned Zekin, Viyeldi)
  // ==========================================================================

  const spawnedByPlayer = new Map();

  function trackSpawn(player, npc) {
    if (!npc) return npc;
    const set = spawnedByPlayer.get(player) ?? new Set();
    set.add(npc);
    spawnedByPlayer.set(player, set);
    return npc;
  }

  /**
   * The live spawned NPC of an id, dropping entries the world already removed
   * (a killed Nezikchened otherwise blocks the next summon until relog).
   */
  function findSpawn(player, npcId) {
    const set = spawnedByPlayer.get(player);
    if (!set) return null;
    let found = null;
    for (const npc of [...set]) {
      if (npc?.isRegistered?.() === false) {
        set.delete(npc);
        continue;
      }
      if (npc?.getId?.() === npcId) found = npc;
    }
    return found;
  }

  function spawnNear(player, npcId, dx, dy, wanderRadius = 0) {
    const location = player.getLocation();
    return trackSpawn(
      player,
      api.spawnNpc({
        id: npcId,
        x: location.getX() + dx,
        y: location.getY() + dy,
        z: location.getZ(),
        wanderRadius,
        owner: player,
        ownerOnly: true,
      })
    );
  }

  function clearSpawns(player) {
    const set = spawnedByPlayer.get(player);
    if (set) for (const npc of set) api.removeNpc(npc);
    spawnedByPlayer.delete(player);
  }

  function despawn(player, npcId) {
    const set = spawnedByPlayer.get(player);
    if (!set) return;
    for (const npc of [...set]) {
      if (npc?.getId?.() === npcId) {
        api.removeNpc(npc);
        set.delete(npc);
      }
    }
  }

  function spawnGujuo(player) {
    const existing = findSpawn(player, GUJUO_ID);
    if (existing) {
      const pLoc = player.getLocation();
      const nLoc = existing.getLocation?.();
      if (nLoc && nLoc.getZ() === pLoc.getZ() && Math.max(Math.abs(nLoc.getX() - pLoc.getX()), Math.abs(nLoc.getY() - pLoc.getY())) <= 6) {
        return;
      }
      despawn(player, GUJUO_ID);
    }
    spawnNear(player, GUJUO_ID, 1, 0, 0);
  }

  function ensureEchnedAndViyeldi(player) {
    if (!findSpawn(player, ECHNED_ID)) spawnNear(player, ECHNED_ID, 1, 1, 0);
    if (!findSpawn(player, VIYELDI_ID)) spawnNear(player, VIYELDI_ID, 3, 3, 0);
  }

  function spawnNezikchened(player, radius = 2) {
    return findSpawn(player, NEZIKCHENED_ID) ?? spawnNear(player, NEZIKCHENED_ID, 1, 1, radius);
  }

  // ==========================================================================
  // Stage gameplay
  // ==========================================================================

  function noteStage(player, stage) {
    if (questStage(player) < stage) quest.setStage(player, stage);
  }

  function startQuest(player) {
    if (!meetsRequirements(player)) {
      for (const line of missingRequirementText(player)) player.sendMessage(line);
      return;
    }
    noteStage(player, STAGE_STARTED);
    if (!hasAny(player, [RADIMUS_NOTES, RADIMUS_NOTES_2]) && freeSlots(player) >= 1) {
      give(player, RADIMUS_NOTES, 1);
    }
  }

  function mapJungle(player) {
    if (!inKharazi(player)) {
      player.sendMessage("You're not even in the Kharazi Jungle yet. You need to get to the Southern end of Karamja before you can start mapping.");
      return;
    }
    if (!held(player, PAPYRUS) || !held(player, CHARCOAL)) {
      player.sendMessage("You'll need papyrus and charcoal to complete this map.");
      return;
    }
    if (skillLevel(player, Skill.CRAFTING) < 50) {
      player.sendMessage("Mapping the Kharazi Jungle is a difficult task. You need a Crafting level of at least 50.");
      return;
    }
    const section = mapSectionAt(player);
    if (mapBits(player) & section.bit) {
      player.sendMessage("You have already completed this part of the map.");
      return;
    }
    take(player, PAPYRUS, 1);
    if (Math.random() < 0.25) {
      player.sendMessage("You make a mess of the map, but you think you can reuse this papyrus.");
      return;
    }
    player.setAttribute(MAP_ATTRIBUTE, mapBits(player) | section.bit);
    player.sendMessage("You use your Crafting skill to neatly add a new section to your map.");
    if (!allMapped(player)) {
      player.sendMessage("You still have some sections of the map to complete.");
      return;
    }
    take(player, RADIMUS_NOTES, 1);
    give(player, RADIMUS_NOTES_2, 1);
    noteStage(player, STAGE_MAPPED);
    player.sendMessage("Well done! You have finished mapping the Kharazi Jungle. Radimus Erkle will be pleased.");
  }

  function useBullroarer(player) {
    if (api.core.Animation) player.performAnimation(new api.core.Animation(908));
    if (api.core.Graphic && api.core.GraphicHeight) {
      player.performGraphic(new api.core.Graphic(81, 0, api.core.GraphicHeight.MIDDLE));
    }
    player.getPacketSender?.()?.sendSound?.(1640, 1, 0);
    player.sendMessage("You swing the bullroarer above your head.");
    player.sendMessage("You feel a bit silly at first, but soon it makes an interesting sound.");
    if (!inKharazi(player)) {
      player.sendMessage("Nothing much seems to happen, though.");
      return;
    }
    if (questStage(player) < STAGE_GOT_BULLROARER) {
      player.sendMessage("Nothing much seems to happen, though.");
      return;
    }
    player.sendMessage("You see some movement in the trees...");
    player.sendMessage("...and a tall, dark, charismatic-looking man approaches you.");
    noteStage(player, STAGE_SWUNG_BULLROARER);
    spawnGujuo(player);
  }

  function blessBowl(player) {
    let blessed = false;
    if (held(player, GOLD_BOWL)) {
      take(player, GOLD_BOWL, 1);
      give(player, BLESSED_GOLD_BOWL, 1);
      blessed = true;
    } else if (held(player, GOLDEN_BOWL)) {
      take(player, GOLDEN_BOWL, 1);
      give(player, GOLDEN_BOWL_3, 1);
      blessed = true;
    } else if (held(player, GOLDEN_BOWL_2)) {
      take(player, GOLDEN_BOWL_2, 1);
      give(player, GOLDEN_BOWL_4, 1);
      blessed = true;
    }
    if (blessed) player.sendMessage("The bowl is blessed!");
  }

  function emptyBowl(player, itemId) {
    if (itemId === GOLDEN_BOWL_4 || itemId === GOLDEN_BOWL_2) {
      take(player, itemId, 1);
      give(player, GOLD_BOWL, 1);
      player.sendMessage("You empty the pure water out of the golden bowl.");
    } else if (itemId === GOLDEN_BOWL_3 || itemId === GOLDEN_BOWL) {
      take(player, itemId, 1);
      give(player, GOLD_BOWL, 1);
      player.sendMessage("You empty the water out of the golden bowl.");
    } else if (itemId === BLESSED_GOLD_BOWL) {
      player.sendMessage("The golden bowl is already empty.");
    }
  }

  const GOLD_BOWL_SMITHING_XP = 30;
  const GOLD_BOWL_FORGE_TICKS = 5;
  /** A player's bowl on the anvil, so a second click does not start another (a cancelled task frees it). */
  const forgingBowl = new WeakMap();

  function smithGoldenBowl(player) {
    // Wiki (Gold bowl, Sketch): the sketch is needed during the quest only. The Wiki's failure chance
    // (with or without the sketch) has no published rate, so it is still not modelled.
    if (!quest.isComplete(player) && !held(player, SKETCH)) {
      player.sendMessage("You don't know what vessel to make. Gujuo could draw you a sketch.");
      return;
    }
    if (skillLevel(player, Skill.SMITHING) < 50) {
      player.sendMessage("You need a Smithing level of at least 50 to work gold.");
      return;
    }
    if (!held(player, HAMMER)) {
      player.sendMessage("You need a hammer to work the metal with.");
      return;
    }
    if (!held(player, GOLD_BAR, 2)) {
      player.sendMessage("You need two gold bars to make a bowl.");
      return;
    }
    if (forgingBowl.get(player)?.isRunning?.()) return;
    // Wiki (Gold bowl, Creation): the forge takes 5 ticks at the anvil; a success uses both bars and gives
    // 30 Smithing XP. The bars are taken as the bowl is made, so a walk away or logout first keeps them.
    const at = player.getLocation().clone();
    const sequence = api.core.CacheDefinitions.getSeqId("human_smithing");
    if (sequence != null) player.performAnimation(new api.core.Animation(sequence));
    const forge = new CountdownTask(player, GOLD_BOWL_FORGE_TICKS, () => {
      forgingBowl.delete(player);
      if (player.isRegistered?.() === false || !player.getLocation().equals(at)) return;
      if (!held(player, HAMMER) || !held(player, GOLD_BAR, 2)) return;
      take(player, GOLD_BAR, 2);
      give(player, GOLD_BOWL, 1);
      player.getSkillManager().addExperiences(Skill.SMITHING, GOLD_BOWL_SMITHING_XP);
      player.sendMessage("You forge a beautiful bowl from solid gold.");
    });
    forgingBowl.set(player, forge);
    TaskManager.submit(forge);
  }

  function cutReed(player) {
    if (!held(player, KNIFE) && !held(player, MACHETE)) {
      player.sendMessage("You need a sharp blade to cut the reeds.");
      return;
    }
    if (api.core.Animation) player.performAnimation(new api.core.Animation(910));
    give(player, HOLLOW_REED, 1);
    player.sendMessage("You cut down a hollow reed.");
  }

  function scoopSacredWater(player) {
    const stage = questStage(player);
    if (stage >= STAGE_GERMINATED && stage < STAGE_DEFEATED_WATER) {
      if (stage === STAGE_GERMINATED) quest.setStage(player, STAGE_POOL_DRIED);
      player.sendMessage("It looks as if this pool has dried up. A thick black sludge has replaced the sparkling pure water.");
      return;
    }
    if (!held(player, HOLLOW_REED)) {
      player.sendMessage("The water is too awkward to get to, the gap to the water is too narrow to reach with this item.");
      return;
    }
    if (held(player, BLESSED_GOLD_BOWL)) {
      take(player, BLESSED_GOLD_BOWL, 1);
      take(player, HOLLOW_REED, 1);
      give(player, GOLDEN_BOWL_4, 1);
      setBowlUses(player, 0);
      if (stage === STAGE_ASKED_HOLY_WATER) quest.setStage(player, STAGE_FILLED_BOWL);
      if (stage === STAGE_DEFEATED_WATER) quest.setStage(player, STAGE_SACRED_WATER);
      player.sendMessage("You use the cut reed plant to syphon some water from the pool into your blessed golden bowl.");
      return;
    }
    if (held(player, ENCHANTED_VIAL)) {
      take(player, ENCHANTED_VIAL, 1);
      take(player, HOLLOW_REED, 1);
      give(player, HOLY_WATER, 1);
      player.sendMessage("You use the cut reed plant to syphon some water from the pool into your enchanted vial.");
      return;
    }
    if (held(player, GOLD_BOWL)) {
      take(player, GOLD_BOWL, 1);
      take(player, HOLLOW_REED, 1);
      give(player, GOLDEN_BOWL_2, 1);
      player.sendMessage("You use the cut reed plant to syphon some water from the pool into your golden bowl.");
      return;
    }
    player.sendMessage("You have nothing suitable to put the water in.");
  }

  function germinateSeeds(player) {
    if (!hasAny(player, [YOMMI_TREE_SEEDS, YOMMI_TREE_SEEDS_2])) {
      player.sendMessage("You have no Yommi tree seeds to germinate.");
      return;
    }
    if (!held(player, GOLDEN_BOWL_4)) {
      player.sendMessage("The seeds need to be germinated in pure sacred water.");
      return;
    }
    const seeds = player.getInventory().getAmount(YOMMI_TREE_SEEDS);
    take(player, YOMMI_TREE_SEEDS, seeds);
    give(player, YOMMI_TREE_SEEDS_2, seeds);
    take(player, GOLDEN_BOWL_4, 1);
    give(player, BLESSED_GOLD_BOWL, 1);
    if (questStage(player) === STAGE_DEFEATED_FIRE) quest.setStage(player, STAGE_GERMINATED);
    player.sendMessage("You place the seeds into the golden bowl of pure sacred water.");
    player.sendMessage("You start to see little shoots growing on the seeds. They're germinating!");
  }

  function plantYommiTree(player, object) {
    if (!held(player, YOMMI_TREE_SEEDS_2)) return;
    if (skillLevel(player, Skill.HERBLORE) < 45 || skillLevel(player, Skill.WOODCUTTING) < 50) {
      player.sendMessage("You need 45 Herblore and 50 Woodcutting to grow the Yommi tree.");
      return;
    }
    if (!held(player, GOLDEN_BOWL_4)) {
      player.sendMessage("You'll need some pure sacred water to feed the tree when it starts growing.");
      return;
    }
    take(player, YOMMI_TREE_SEEDS_2, 1);
    const baby = replaceObject(object, YOMMI_BABY);
    player.sendMessage("You plant the Yommi tree seed in the soil.");
    // Live rev 243.1 ticks 7717->7719->7721->7774: baby -> sapling (+4t) -> dead sapling (+50t).
    if (TaskManager && CountdownTask) {
      TaskManager.submit(new CountdownTask(player, 2, () => {
        if (player.isRegistered?.() !== false) player.sendMessage("It starts to grow at a remarkable rate.");
      }));
    } else {
      player.sendMessage("It starts to grow at a remarkable rate.");
    }
    scheduleYommiTransition(baby, 4, YOMMI_SAPLING, (sapling) => {
      if (player.isRegistered?.() !== false) player.sendMessage("It looks as if this Yommi tree needs to be watered.");
      if (sapling) scheduleYommiTransition(sapling, YOMMI_ROT_TICKS, YOMMI_SAPLING_DEAD);
    });
  }

  function waterYommiTree(player, object) {
    if (!held(player, GOLDEN_BOWL_4)) {
      player.sendMessage("You need pure sacred water to water the Yommi tree.");
      return;
    }
    take(player, GOLDEN_BOWL_4, 1);
    give(player, BLESSED_GOLD_BOWL, 1);
    setBowlUses(player, 0);
    player.sendMessage("You water the Yommi tree from the Golden Bowl...");
    // Live rev 243.1 ticks 7887->7889->7891->7893: grows over 4 ticks to adult, then rots after 50 ticks.
    if (TaskManager && CountdownTask) {
      TaskManager.submit(new CountdownTask(player, 2, () => {
        if (player.isRegistered?.() !== false) player.sendMessage("It grows at a remarkable rate...");
      }));
    } else {
      player.sendMessage("It grows at a remarkable rate...");
    }
    scheduleYommiTransition(object, 4, YOMMI_ADULT, (adult) => {
      if (player.isRegistered?.() !== false) {
        player.sendMessage("Soon the tree stops growing.");
        player.sendMessage("It looks tall enough now to make a good-sized totem pole.");
      }
      if (adult) scheduleYommiTransition(adult, YOMMI_ROT_TICKS, YOMMI_ADULT_DEAD);
    });
  }

  // Yommi tree main drops: a miss ends all remaining rolls.
  // Live rev 243 (930077 tick 7820): one "You get some logs." per log received.
  function rollYommiLogs(player) {
    for (let i = 0; i < 3 && freeSlots(player) > 0; i++) {
      const roll = api.core.Misc.random(0, 9);
      if (roll >= 5) break;
      give(player, roll === 0 ? ItemIdentifiers.MAGIC_LOGS : LOGS, 1);
      player.sendMessage("You get some logs.");
      // tracking_logs_chopped counts each log (243/930077 tick 7820: 9839 -> 9840 -> 9841).
      api.emitCustomEvent("woodcutting:count-log", { player });
    }
  }

  function chopYommiTree(player, object, expectedId, nextId, rottenId, preMessage, message) {
    if (expectedId !== undefined && object?.getId?.() !== expectedId) return false;
    if (!hasYommiAxe(player)) {
      player.sendMessage("You need a better axe than that.");
      return true;
    }
    if (api.core.Animation) player.performAnimation(new api.core.Animation(867));
    if (preMessage) player.sendMessage(preMessage);
    scheduleYommiTransition(object, 2, nextId, (nextObj) => {
      if (player.isRegistered?.() !== false) {
        player.sendMessage(message);
        if (nextObj && expectedId === YOMMI_ADULT) rollYommiLogs(player);
      }
      if (nextObj && rottenId) scheduleYommiTransition(nextObj, YOMMI_ROT_TICKS, rottenId);
    });
    return true;
  }

  function chopDeadYommi(player, object) {
    if (!hasYommiAxe(player)) {
      player.sendMessage("You need a better axe than that.");
      return;
    }
    if (api.core.Animation) player.performAnimation(new api.core.Animation(867));
    const label = object?.getId?.() === YOMMI_SAPLING_DEAD ? "dead sapling Yommi tree" : "rotten Yommi tree";
    player.sendMessage(`You use your axe on the ${label}.`);
    rollYommiLogs(player);
    const damaged = replaceObject(object, DAMAGED_EARTH);
    // Live rev 243.1 ticks 7820->7869 (~50 ticks): damaged earth heals back to fertile soil.
    if (damaged) scheduleYommiTransition(damaged, YOMMI_HEAL_DEAD_TICKS, FERTILE_SOIL);
  }

  function carveTotem(player, object) {
    if (!hasYommiAxe(player)) {
      player.sendMessage("You need a better axe than that.");
      return;
    }
    if (api.core.Animation) player.performAnimation(new api.core.Animation(867));
    player.sendMessage("You professionally wield your axe...");
    scheduleYommiTransition(object, 2, YOMMI_TOTEM_OBJECT, (totem) => {
      if (player.isRegistered?.() !== false) {
        player.sendMessage("as you carve a wonderful totem pole from the Yommi tree trunk.");
      }
      if (totem) scheduleYommiTransition(totem, YOMMI_ROT_TICKS, YOMMI_TOTEM_ROTTEN);
    });
  }

  function pickUpTotem(player, object) {
    if (freeSlots(player) < 1) {
      player.sendMessage("You don't have enough space for this in your inventory.");
      return;
    }
    if (api.core.Animation) player.performAnimation(new api.core.Animation(827));
    give(player, YOMMI_TOTEM, 1);
    const damaged = replaceObject(object, DAMAGED_EARTH);
    // Live rev 243.1 ticks 7922->7931 (9 ticks): fertile soil recovers after lifting the totem.
    if (damaged) scheduleYommiTransition(damaged, YOMMI_HEAL_TOTEM_TICKS, FERTILE_SOIL);
    noteStage(player, STAGE_COLLECTED_TOTEM);
    player.sendMessage("This totem pole looks very heavy....");
    player.sendMessage("But you manage to lift it.");
  }

  function makeBraveryPotion(player, firstId = ARDRIGAL_MIXTURE, secondId = SNAKEWEED_MIXTURE) {
    if (questStage(player) < STAGE_TALK_GUJUO_POOL) {
      player.sendMessage("You're not sure what mixing these two things together would do. You decide against experimenting.");
      return;
    }
    take(player, firstId, 1);
    take(player, secondId, 1);
    give(player, BRAVERY_POTION, 1);
    player.sendMessage("You mix the two ingredients together.");
    player.sendMessage("It makes a heady brew. This must be what Gujuo was talking about.");
  }

  function drinkBraveryPotion(player) {
    take(player, BRAVERY_POTION, 1);
    give(player, VIAL, 1);
    player.setAttribute(BRAVERY_ATTRIBUTE, 1);
    player.sendMessage("You bravely swig down the entire contents of the vial. After a few seconds, you realise that you actually feel quite okay.");
  }

  function tieWinchRope(player, object) {
    if (Number(player.getAttribute(ROPE_ATTRIBUTE)) === 1) {
      player.sendMessage("You have already thrown a rope around this wooden beam.");
      return;
    }
    take(player, ROPE, 1);
    player.setAttribute(ROPE_ATTRIBUTE, 1);
    replaceObject(object, WINCH_ROPE);
    player.sendMessage("You throw a rope around the winch.");
  }

  function climbDownWinch(player, object) {
    if (Number(player.getAttribute(ROPE_ATTRIBUTE)) !== 1) {
      player.sendMessage("You see nothing special about this... perhaps with a rope, it might be a bit more functional.");
      return;
    }
    // Live rev 243.1 tick 6674-6675: clicking the ropeless winch after tying a rope restores the rope visual.
    if (object?.getId?.() === WINCH_NO_ROPE) {
      replaceObject(object, WINCH_ROPE);
      player.sendMessage("You search the wooden beams and find the rope you attached.");
      return;
    }
    if (Number(player.getAttribute(BRAVERY_ATTRIBUTE)) !== 1) {
      player.sendMessage("You prepare to climb down the rope.");
      player.sendMessage("But a terrible fear grips you... and you can go no further.");
      return;
    }
    player.sendMessage("You prepare to climb down the rope.");
    player.sendMessage("Although fear stabs at your heart... you shimmy down the rope and into the darkness.");
    if (questStage(player) === STAGE_TALK_GUJUO_POOL) quest.setStage(player, STAGE_ENTER_LOWER);
    player.moveTo(new Location(LOWER_CAVES.x, LOWER_CAVES.y, LOWER_CAVES.z));
  }

  function getMagicGateSpells() {
    if (magicGateSpells) return magicGateSpells;
    const { Spell, CacheDefinitions } = api.core;
    if (!Spell || !CacheDefinitions) return new Map();
    class GateChargeOrbSpell extends Spell {
      constructor(entry) {
        super();
        this.entry = entry;
        this.members = true;
        this.runeItems = entry.runes.map(([id, amount]) => new Item(id, amount));
        const widget = CacheDefinitions.getSpellByName(entry.name);
        this.id = widget?.widgetId ?? -1;
      }
      spellId() { return this.id; }
      levelRequired() { return this.entry.level; }
      baseExperience() { return this.entry.xp; }
      itemsRequired() { return this.runeItems; }
      equipmentRequired() { return []; }
      startCast() {}
    }
    magicGateSpells = new Map(CHARGE_ORB_GATE_SPELLS.map((entry) => [entry.name, new GateChargeOrbSpell(entry)]));
    return magicGateSpells;
  }

  /**
   * Live rev 243.1 ticks 6660-6674: casting Charge Water/Earth/Fire/Air Orb on the
   * magic trial gate (2930) consumes an unpowered orb + spell runes, awards Magic XP,
   * opens the gate (2930 -> 2931) for 9 ticks and pulls the player to (2763, 9320, 0).
   */
  function handleSpellOnObject(event) {
    const { player, objectId, object } = event;
    if (!player || !MAGIC_GATES.has(objectId)) return;
    const spellName = api.core.CacheDefinitions?.getSpellName?.(event.spellWidget, event.spellItemId)?.trim().toLowerCase();
    const spell = getMagicGateSpells().get(spellName);
    if (!spell) return;
    event.handled = true;
    if (!held(player, UNPOWERED_ORB)) {
      player.sendMessage("You need an unpowered orb to cast this spell.");
      return;
    }
    if (!spell.canCast(player, true)) return;
    take(player, UNPOWERED_ORB, 1);
    player.getSkillManager().addExperiences(Skill.MAGIC, spell.baseExperience());
    if (api.core.Animation) player.performAnimation(new api.core.Animation(726));
    if (api.core.Graphic && api.core.GraphicHeight) {
      player.performGraphic(new api.core.Graphic(spell.entry.spotanim, 0, api.core.GraphicHeight.HIGH));
    }
    player.getPacketSender?.()?.sendSound?.(spell.entry.sound, 1, 0);
    const opened = object?.getId?.() === ObjectIdentifiers.ANCIENT_GATE_7
      ? replaceObject(object, ObjectIdentifiers.ANCIENT_GATE_8)
      : null;
    if (opened && TaskManager && CountdownTask) {
      TaskManager.submit(new CountdownTask(opened, 9, () => {
        replaceObject(opened, ObjectIdentifiers.ANCIENT_GATE_7);
      }));
    }
    player.sendMessage("The gate changes!");
    player.sendMessage("The orb attached to the door glows brightly as you charge it. The illusory doors glow, then fade away. Before you know it, you're sucked through the door and into a different part of the cave system.");
    deferredMove(player, MAGIC_GATE_LANDING.x, MAGIC_GATE_LANDING.y, MAGIC_GATE_LANDING.z);
  }

  /**
   * Live rev 243.1 ticks 4811-4815 / 6695-6700: picking up Viyeldi's blue hat
   * at (2379, 4712, 0) animates Viyeldi instead of adding the hat to inventory.
   */
  function handleGroundItemPickup(event) {
    const { player, groundItemId, location } = event;
    if (!player || groundItemId !== BLUE_HAT) return;
    const x = Number(location?.getX?.() ?? location?.x);
    const y = Number(location?.getY?.() ?? location?.y);
    if (x !== VIYELDI_HAT_TILE.x || y !== VIYELDI_HAT_TILE.y) return;
    event.handled = true;
    const viyeldi = findSpawn(player, VIYELDI_ID) ?? trackSpawn(
      player,
      api.spawnNpc({
        id: VIYELDI_ID,
        x: VIYELDI_HAT_TILE.x,
        y: VIYELDI_HAT_TILE.y,
        z: VIYELDI_HAT_TILE.z,
        wanderRadius: 0,
        owner: player,
        ownerOnly: true,
      })
    );
    const variant = held(player, DARK_DAGGER)
      ? "the-source-of-the-spring-killing-viyeldi-dark-path"
      : "into-the-viyeldi-caves-picking-up-the-blue-hat";
    startTranscript(api, player, viyeldi?.getId?.() ?? VIYELDI_ID, PAGE, variant);
  }

  /**
   * Live rev 243.1 ticks 5441-5446 & 7126-7193: pushing the underground Boulder
   * (3967) summons Echned Zekin before Nezikchened is beaten at the spring, and
   * reveals the temporary sacred water pool (2941) afterward.
   */
  function handleUndergroundBoulder(player, npc) {
    const stage = questStage(player);
    if (api.core.Animation) player.performAnimation(new api.core.Animation(810));
    player.sendMessage("You attempt to push the boulder out of the way.");
    if (stage < STAGE_DEFEATED_WATER) {
      if (stage === STAGE_HEART_IN_RECESS) quest.setStage(player, STAGE_PUSHED_BOULDER);
      const echned = findSpawn(player, ECHNED_ID) ?? spawnNear(player, ECHNED_ID, 1, 1, 0);
      const variant = selectVariant({ npcId: ECHNED_ID, player }) ?? "the-source-of-the-spring";
      startTranscript(api, player, echned?.getId?.() ?? ECHNED_ID, PAGE, variant);
      return;
    }
    const loc = npc?.getLocation?.() ?? player.getLocation();
    const poolLoc = new Location(loc.getX(), loc.getY(), loc.getZ());
    const alreadyOpen = ObjectManager.objectsAt?.(poolLoc)?.some?.((o) => o.getId?.() === UNDERGROUND_WATER_POOL);
    if (!alreadyOpen) {
      const pool = new GameObject(UNDERGROUND_WATER_POOL, poolLoc, 10, 0, player.getPrivateArea?.() ?? null);
      ObjectManager.register(pool, true);
      if (TaskManager && CountdownTask) {
        TaskManager.submit(new CountdownTask(pool, 30, () => {
          ObjectManager.deregister(pool, true);
        }));
      }
    }
    player.sendMessage("You push the boulder out of the way.");
  }

  function scoopUndergroundPool(player, object, itemId) {
    const stage = questStage(player);
    if (itemId === BLESSED_GOLD_BOWL) {
      take(player, BLESSED_GOLD_BOWL, 1);
      give(player, GOLDEN_BOWL_4, 1);
      setBowlUses(player, 0);
      if (stage === STAGE_DEFEATED_WATER) quest.setStage(player, STAGE_SACRED_WATER);
      player.sendMessage("You scoop some sacred water into the golden blessed bowl.");
      if (object) ObjectManager.deregister(object, true);
      return;
    }
    if (itemId === ENCHANTED_VIAL) {
      take(player, ENCHANTED_VIAL, 1);
      give(player, HOLY_WATER, 1);
      player.sendMessage("You scoop some sacred water into the enchanted vial.");
      if (object) ObjectManager.deregister(object, true);
      return;
    }
    if (itemId === GOLD_BOWL) {
      take(player, GOLD_BOWL, 1);
      give(player, GOLDEN_BOWL_2, 1);
      player.sendMessage("You scoop some sacred water into the golden bowl.");
      if (object) ObjectManager.deregister(object, true);
    }
  }

  function placeCrystalInFurnace(player, itemId) {
    const bit = itemId === CHUNK_OF_CRYSTAL ? 1 : itemId === HUNK_OF_CRYSTAL ? 2 : 4;
    if (crystalBits(player) & bit) {
      player.sendMessage("You have already placed that piece of crystal into the furnace.");
      return;
    }
    take(player, itemId, 1);
    player.setAttribute(CRYSTALS_ATTRIBUTE, crystalBits(player) | bit);
    player.sendMessage("You place the piece of crystal into a specially-shaped compartment of the furnace.");
    if (crystalBits(player) !== 7) {
      if (api.core.Animation) player.performAnimation(new api.core.Animation(832));
      player.sendMessage("The compartment looks like it needs more pieces.");
      return;
    }
    if (api.core.Animation) player.performAnimation(new api.core.Animation(899));
    player.getPacketSender?.()?.sendSound?.(2655, 1, 0);
    give(player, HEART_CRYSTAL, 1);
    if (questStage(player) === STAGE_ENTER_LOWER) quest.setStage(player, STAGE_CRYSTAL_SMELTED);
    player.sendMessage("The heat in the furnace slowly rises and soon fuses the parts together. As soon as the item cools, you pick it up.");
    player.sendMessage("As the crystal touches your hands a voice inside of your head says... Bring life to the dragons eye.");
  }

  function chargeHeartCrystal(player) {
    if (!held(player, HEART_CRYSTAL)) return;
    if (api.core.Animation) player.performAnimation(new api.core.Animation(832));
    take(player, HEART_CRYSTAL, 1);
    give(player, HEART_CRYSTAL_2, 1);
    player.sendMessage("You carefully place the dragon crystal on the rock. The rocks seem to vibrate and hum and the crystal starts to glow.");
  }

  function placeHeartInRecess(player, object) {
    if (!held(player, HEART_CRYSTAL_2)) return;
    if (api.core.Animation) player.performAnimation(new api.core.Animation(832));
    player.getPacketSender?.()?.sendSound?.(2414, 1, 0);
    const rLoc = object?.getLocation?.();
    if (rLoc && api.core.Graphic && api.core.GraphicHeight) {
      player.getPacketSender?.()?.sendGraphic?.(new api.core.Graphic(68, 0, api.core.GraphicHeight.HIGH), rLoc);
    }
    take(player, HEART_CRYSTAL_2, 1);
    replaceObject(object, RECESS_FULL);
    if (questStage(player) < STAGE_HEART_IN_RECESS) quest.setStage(player, STAGE_HEART_IN_RECESS);
    player.sendMessage("You carefully place the glowing heart shaped crystal into the depression. It slots in perfectly and glows even brighter.");
  }

  function passBarrier(player) {
    if (questStage(player) < STAGE_HEART_IN_RECESS) {
      player.sendMessage("You walk into an invisible barrier... Some kind of magical force will not allow you to pass into the cavern.");
      return;
    }
    // Live rev 243.1 ticks 5420 & 5583: barrier sits on the north edge of y=4690
    // (x=2420..2421); north side is y=4691, south side is y=4690.
    const loc = player.getLocation();
    const goingSouth = loc.getY() >= 4691;
    const x = Math.max(2420, Math.min(2421, loc.getX()));
    const destY = goingSouth ? 4690 : 4691;
    player.moveTo(new Location(x, destY, loc.getZ()));
    if (goingSouth) {
      player.sendMessage("You walk carefully through the magical barrier and into the darkness of the cavern.");
    } else {
      player.sendMessage("You walk back through the magical barrier.");
    }
  }

  function useBindingBook(player, target) {
    const stage = questStage(player);
    if (stage >= STAGE_DEFEATED_FIRE) {
      player.sendMessage("The demon is already banished from the shaman.");
      return;
    }
    if (stage < STAGE_FILLED_BOWL) {
      player.sendMessage("The book has no effect. Perhaps you should deal with the flames first.");
      return;
    }
    if (stage < STAGE_SUMMONED_FIRE) quest.setStage(player, STAGE_SUMMONED_FIRE);
    startTranscript(api, player, target?.getContentId?.(player) ?? target?.getId?.() ?? NpcIdentifiers.UNGADULU, PAGE, "book-of-binding-using-the-binding-book-on-ungadulu");
    spawnNezikchened(player, 1);
  }

  function useHolyWaterOnUngadulu(player, target) {
    take(player, HOLY_WATER, 1);
    player.setAttribute(SOAKED_ATTRIBUTE, 1);
    startTranscript(api, player, target?.getContentId?.(player) ?? target?.getId?.() ?? NpcIdentifiers.UNGADULU, PAGE, "book-of-binding-hitting-ungadulu-while-he-is-possessed-with-holy-water");
  }

  function giveHolyForce(player, target) {
    if (held(player, HOLY_FORCE)) {
      take(player, DARK_DAGGER, 1);
      player.sendMessage("Use the Holy Force spell that I gave you earlier to defeat this spirit.");
      return;
    }
    take(player, DARK_DAGGER, 1);
    give(player, HOLY_FORCE, 1);
    startTranscript(api, player, target?.getContentId?.(player) ?? target?.getId?.() ?? NpcIdentifiers.UNGADULU, PAGE, "the-source-of-the-spring-using-the-dark-dagger-on-ungadulu-light-path");
  }

  function stabViyeldi(player, target) {
    take(player, DARK_DAGGER, 1);
    give(player, GLOWING_DAGGER, 1);
    player.setAttribute(VIYELDI_ATTRIBUTE, 1);
    startTranscript(api, player, target?.getContentId?.(player) ?? target?.getId?.() ?? VIYELDI_ID, PAGE, "the-source-of-the-spring-killing-viyeldi-dark-path");
  }

  function castHolyForce(player, target) {
    take(player, HOLY_FORCE, 1);
    startTranscript(api, player, target?.getContentId?.(player) ?? target?.getId?.() ?? ECHNED_ID, PAGE, "the-source-of-the-spring-using-the-holy-force-spell-on-echned-light-path");
    spawnNezikchened(player);
  }

  function giveGlowingDagger(player, target) {
    take(player, GLOWING_DAGGER, 1);
    startTranscript(api, player, target?.getContentId?.(player) ?? target?.getId?.() ?? ECHNED_ID, PAGE, "the-source-of-the-spring-talking-to-echned-with-the-glowing-dagger-dark-path");
    spawnNezikchened(player);
  }

  function placeYommiTotem(player, object) {
    const stage = questStage(player);
    if (stage >= STAGE_REPLACED_TOTEM) {
      player.sendMessage("You have already replaced the evil totem pole with your own. You feel a great sense of accomplishment.");
      return;
    }
    if (stage >= STAGE_DEFEATED_FINAL) {
      take(player, YOMMI_TOTEM, 1);
      replaceObject(object, GOOD_TOTEM);
      quest.setStage(player, STAGE_REPLACED_TOTEM);
      spawnGujuo(player);
      player.sendMessage("You remove the evil totem pole and replace it with the one you carved yourself.");
      return;
    }
    if (stage < STAGE_COLLECTED_TOTEM) return;
    if (stage < STAGE_SPAWNED_FINAL) quest.setStage(player, STAGE_SPAWNED_FINAL);
    player.sendMessage("You attempt to replace the evil totem pole. A black cloud emanates from the evil totem pole and slowly forms into the dread demon Nezikchened.");
    spawnNezikchened(player);
  }

  const lastTrainingSkill = new Map();

  function claimGuildTraining(player, option) {
    const stage = questStage(player);
    if (stage < STAGE_RETURNED || stage >= STAGE_TRAINING_4) return false;
    const key = String(option ?? "").replace(/^\s*\*+\s*|\s*\*+\s*$/g, "").trim().toLowerCase();
    const entry = TRAINING_SKILLS.find(([name]) => name === key);
    if (!entry) return false;
    const [, label, skill] = entry;
    lastTrainingSkill.set(player, label);
    player.getSkillManager().addExperiences(skill, 30000);
    player.sendMessage(`The training increases your ${label} experience.`);
    // The fourth claim is the quest completion: quest.complete() is the only path
    // that grants the 4 quest points, the jingle and the completion scroll.
    if (stage + 5 >= STAGE_TRAINING_4) quest.complete(player);
    else quest.setStage(player, stage + 5);
    return true;
  }

  // ==========================================================================
  // Transcript selection
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    if (!quest || !player) return null;
    const stage = quest.getStage(player);
    if (GUARD_IDS.has(npcId)) {
      // Talk-to after the quest (capture tick 87); the gate variant is only the overhead shout.
      if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-legends-quest";
      if (stage >= STAGE_RETURNED) return "when-going-through-the-legends-guild-s-gates-during-the-quest";
      if (stage >= STAGE_STARTED) return "starting-off-talking-to-a-guard-or-entering-exiting-the-guild-after-starting-the-quest";
      return "starting-off";
    }
    if (RADIMUS_IDS.has(npcId)) {
      if (stage >= STAGE_RETURNED) return "finishing-up-talking-to-radimus-inside-the-guild";
      if (stage >= STAGE_GOT_GILDED) return "finishing-up-returning-to-radimus-erkle";
      if (stage >= STAGE_STARTED) return "starting-off-talking-to-radimus-again";
      return "starting-off-talking-to-radimus-erkle";
    }
    if (FORESTER_IDS.has(npcId)) {
      return stage >= STAGE_STARTED && stage < STAGE_COMPLETE
        ? "mapping-the-jungle-talking-to-a-jungle-forester"
        : null;
    }
    if (npcId === GUJUO_ID) {
      if (stage >= STAGE_GOT_GILDED) return "finishing-up-talking-to-gujuo-again";
      if (stage >= STAGE_REPLACED_TOTEM) return "finishing-up";
      if (stage >= STAGE_DEFEATED_FINAL) return "growing-the-yommi-tree-talking-to-gujuo-after-making-a-new-totem-pole";
      if (stage >= STAGE_COLLECTED_TOTEM) return "growing-the-yommi-tree-talking-to-gujuo";
      if (stage >= STAGE_DEFEATED_WATER) return "growing-a-yommi-tree-talking-to-gujou-again-after-learning-how-to-make-a-bravery-potion";
      if (stage === STAGE_POOL_DRIED || stage === STAGE_TALK_GUJUO_POOL) return "growing-a-yommi-tree-talking-to-gujuo";
      if (stage === STAGE_GERMINATED) return "growing-a-yommi-tree-talking-to-gujuo-after-germinating-the-seeds";
      if (stage === STAGE_DEFEATED_FIRE) return "growing-a-yommi-tree-talking-to-gujou";
      if (stage >= STAGE_ASKED_HOLY_WATER && hasAny(player, [GOLD_BOWL, BLESSED_GOLD_BOWL, GOLDEN_BOWL, GOLDEN_BOWL_2])) {
        return "metal-of-the-sun-talking-to-gujou-with-a-golden-bowl";
      }
      if (stage >= STAGE_SPOKE_UNGADULU) return "metal-of-the-sun";
      if (stage >= STAGE_ACCEPTED) return "contacting-the-kharazi-tribe-talking-to-gujuo-after-agreeing-to-help-find-ungadulu";
      return "contacting-the-kharazi-tribe-swinging-the-bullroarer-inside-the-kharazi-jungle";
    }
    if (UNGADULU_IDS.has(npcId)) {
      if (stage >= STAGE_REPLACED_TOTEM) return "finishing-up-talking-to-ungadulu";
      if (stage >= STAGE_COLLECTED_TOTEM) return "growing-the-yommi-tree-talking-to-ungadulu-after-making-a-new-totem-pole";
      if (stage >= STAGE_DEFEATED_WATER) return "growing-the-yommi-tree-talking-to-ungadulu";
      if (stage >= STAGE_TALK_GUJUO_POOL) return "the-source-of-the-spring-talking-to-ungadulu-after-reaching-the-source";
      if (stage >= STAGE_GERMINATED) return "growing-a-yommi-tree-talking-to-ungadulu";
      if (stage >= STAGE_DEFEATED_FIRE) return "growing-a-yommi-tree";
      if (stage >= STAGE_FOUND_ENTRANCE) {
        if (stage < STAGE_SPOKE_UNGADULU) quest.setStage(player, STAGE_SPOKE_UNGADULU);
        return "metal-of-the-sun-talking-to-ungadulu";
      }
      return null;
    }
    if (npcId === VIYELDI_ID) {
      if (held(player, DARK_DAGGER)) return "the-source-of-the-spring-killing-viyeldi-dark-path";
      return "into-the-viyeldi-caves-picking-up-the-blue-hat";
    }
    if (HERO_IDS.has(npcId)) return null; // heroes are attacked, not talked to
    if (npcId === ECHNED_ID) {
      if (stage >= STAGE_DEFEATED_WATER) return null;
      if (held(player, HOLY_FORCE)) return "the-source-of-the-spring-talking-to-echned-with-the-holy-force-spell-light-path";
      if (held(player, GLOWING_DAGGER)) return "the-source-of-the-spring-talking-to-echned-with-the-glowing-dagger-dark-path";
      if (held(player, DARK_DAGGER)) return "the-source-of-the-spring-talking-to-echned-again-after-agreeing-to-kill-viyeldi";
      return "the-source-of-the-spring";
    }
    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  function answerCondition({ player, text, stepId, pages }) {
    if (!pages?.some(entry => entry.page === PAGE)) return null;
    if (!player) return null;
    const value = String(text ?? "").toLowerCase();
    const has = (needle) => value.includes(needle);
    const stage = quest.getStage(player);

    switch (stepId) {
      // Identical prose is shared by the three crystal heroes.
      case "iHt2J9": return !held(player, LUMP_OF_CRYSTAL);
      case "OHfmhD": return held(player, LUMP_OF_CRYSTAL);
      case "rozy7q": return !held(player, HUNK_OF_CRYSTAL);
      case "KE35C4": return held(player, HUNK_OF_CRYSTAL);
      case "nrumZS": return !held(player, CHUNK_OF_CRYSTAL);
      case "mB0sPi": return held(player, CHUNK_OF_CRYSTAL);
      case "N3PgtM": return stage < STAGE_TRAINING_4;
      case "eqVGZN": return stage >= STAGE_TRAINING_4;
      case "FY1B9t": return !allMapped(player);
      case "WjqI-D": return allMapped(player);
      case "UIM5Xz": return allMapped(player);
      default: break;
    }

    // Talk-to always goes through a guard; the gate only ever contributes when a
    // future gate interaction starts the transcript. Check the guard first, or the
    // gate branch shadows it (the parser emits both conditions as a run).
    if (has("interacting with a guard")) return true;
    if (has("interacting with the gate")) return false;
    if (has("not met all the requirements to start")) return !meetsRequirements(player);
    if (has("met all the requirements to start")) return meetsRequirements(player);
    if (has("doesn't have 30 coins")) return !held(player, COINS, 30);
    if (has("area has not been mapped yet")) return !allMapped(player);
    if (has("all areas have been mapped")) return allMapped(player);
    if (has("area has been mapped")) return allMapped(player);
    if (has("if successful")) return true;
    if (has("if unsuccessful")) return false;
    if (has("inside the fire wall")) return !has("unsuccessful");
    if (has("outside the fire wall")) return true;
    if (has("gets burnt")) return false;
    if (has("avoids getting burnt")) return true;
    if (has("doesn't have the sketch")) return !held(player, SKETCH);
    if (has("has the sketch")) return held(player, SKETCH);
    if (has("with only 1 gold bar")) return player.getInventory().getAmount(GOLD_BAR) === 1;
    if (has("with 2 gold bars")) return held(player, GOLD_BAR, 2);
    if (has("less than 42 prayer")) return skillLevel(player, Skill.PRAYER) < 42;
    if (has("at least 42 prayer")) return skillLevel(player, Skill.PRAYER) >= 42;
    if (has("before agreeing to help ungadulu")) return stage < STAGE_ACCEPTED;
    if (has("first time searching the rocks")) return stage === STAGE_ACCEPTED;
    if (has("looking at the crevice")) return true;
    if (has("searching the crevice")) return true;
    if (has("going further into the cave")) return true;
    if (has("one of the following is picked")) return true;
    if (has("soaked ungadulu with holy water")) return Number(player.getAttribute(SOAKED_ATTRIBUTE)) === 1;
    if (has("already has some seeds")) return hasAny(player, [YOMMI_TREE_SEEDS, YOMMI_TREE_SEEDS_2]);
    if (has("lost all their seeds")) return !hasAny(player, [YOMMI_TREE_SEEDS, YOMMI_TREE_SEEDS_2]);
    if (has("first interaction")) return Number(player.getAttribute(VIYELDI_ATTRIBUTE)) !== 1;
    if (has("subsequent interactions")) return Number(player.getAttribute(VIYELDI_ATTRIBUTE)) === 1;
    if (has("going up the slope")) return true;
    if (has("going down the slope")) return false;
    if (has("hold onto the ledge")) return true;
    if (has("fall down and don't take damage")) return false;
    if (has("fall down and take light damage")) return false;
    if (has("fall down and take major damage")) return false;
    if (has("without having the lump of crystal")) return !hasAny(player, [LUMP_OF_CRYSTAL, HUNK_OF_CRYSTAL, CHUNK_OF_CRYSTAL]);
    if (has("while having the lump of crystal")) return hasAny(player, [LUMP_OF_CRYSTAL, HUNK_OF_CRYSTAL, CHUNK_OF_CRYSTAL]);
    if (has("upon beginning to fight him")) return true;
    if (has("defeating him while not having")) return true;
    if (has("defeating him while already having")) return false;
    if (has("doesn't have the dark dagger")) return !held(player, DARK_DAGGER);
    if (has("has the dark dagger")) return held(player, DARK_DAGGER);
    if (has("if it misses")) return false;
    if (has("if it hits")) return true;
    if (has("from the wrong angle")) return false;
    if (has("from the correct angle")) return true;
    if (has("after it has already been pushed")) return stage >= STAGE_PUSHED_BOULDER;
    if (has("if there are still experience rewards to claim")) return stage < STAGE_TRAINING_4;
    if (has("if the final experience reward has been claimed")) return stage >= STAGE_TRAINING_4;
    return null;
  }

  // ==========================================================================
  // Hooks, choices and actions
  // ==========================================================================

  function handleStartHook({ player, hook }) {
    if (hook !== START_HOOK) return;
    if (quest.getStage(player) !== STAGE_NOT_STARTED) return;
    startQuest(player);
  }

  function handleChoice({ player, npcId, option }) {
    if (!player) return;
    const text = String(option ?? "").toLowerCase();
    if (RADIMUS_IDS.has(npcId)) {
      claimGuildTraining(player, option);
      return;
    }
    if (npcId === GUJUO_ID) {
      if (text.includes("go find ungadulu")) {
        noteStage(player, STAGE_ACCEPTED);
        despawn(player, GUJUO_ID);
      }
      if (text.includes("been sent by the legends")) noteStage(player, STAGE_SWUNG_BULLROARER);
      if (text.includes("i need some pure water")) noteStage(player, STAGE_ASKED_HOLY_WATER);
      if (text.includes("in search of the source") || text.includes("could you help me")) noteStage(player, STAGE_TALK_GUJUO_POOL);
      if (text.includes("bless") && skillLevel(player, Skill.PRAYER) >= 42) blessBowl(player);
      if (text.includes("lost the totem") && !held(player, GILDED_TOTEM)) give(player, GILDED_TOTEM, 1);
      return;
    }
    if (npcId === ECHNED_ID) {
      const accepts = text.includes("do what i must") || (text.startsWith("ok") && text.includes("do it"));
      if (accepts && questStage(player) < STAGE_RECEIVED_DAGGER) {
        if (!held(player, DARK_DAGGER) && !held(player, GLOWING_DAGGER)) give(player, DARK_DAGGER, 1);
        quest.setStage(player, STAGE_RECEIVED_DAGGER);
      }
      return;
    }
    if (UNGADULU_IDS.has(npcId)) {
      if (text.includes("yommi tree seeds") && !hasAny(player, [YOMMI_TREE_SEEDS, YOMMI_TREE_SEEDS_2])) {
        give(player, YOMMI_TREE_SEEDS, 3);
        player.sendMessage("Ungadulu gives you some more seeds.");
      }
      return;
    }
    if (FORESTER_IDS.has(npcId)) {
      if (text.includes("make a copy") && !held(player, BULLROARER)) {
        give(player, BULLROARER, 1);
        noteStage(player, STAGE_GOT_BULLROARER);
      }
    }
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (!player) return;
    if (stepId === COMPLETE_ACTION_ID) {
      if (!quest.isComplete(player)) quest.complete(player);
      event.handled = true;
      event.end = true;
      return;
    }
    if (stepId === HAND_IN_TOTEM_ACTION_ID) {
      if (questStage(player) >= STAGE_GOT_GILDED) {
        take(player, GILDED_TOTEM, 1);
        take(player, RADIMUS_NOTES_2, 1);
        quest.setStage(player, STAGE_RETURNED);
      }
      event.handled = true;
      return;
    }
    if (stepId === SKETCH_MESSAGE_ID) {
      if (!held(player, SKETCH) && freeSlots(player) >= 1) give(player, SKETCH, 1);
      noteStage(player, STAGE_ASKED_HOLY_WATER);
      return;
    }
    if (stepId === BOWL_BLESSED_MESSAGE_ID) {
      blessBowl(player);
      return;
    }
    if (FORESTER_BULLROARER_MESSAGE_IDS.has(stepId)) {
      if (!held(player, BULLROARER)) give(player, BULLROARER, 1);
      noteStage(player, STAGE_GOT_BULLROARER);
      return;
    }
    if (stepId === ECHNED_DAGGER_MESSAGE_ID) {
      if (!held(player, DARK_DAGGER) && !held(player, GLOWING_DAGGER)) give(player, DARK_DAGGER, 1);
      noteStage(player, STAGE_RECEIVED_DAGGER);
      return;
    }
    if (stepId === ECHNED_TAKES_DAGGER_MESSAGE_ID) {
      take(player, GLOWING_DAGGER, 1);
      return;
    }
    if (stepId === GILDED_TOTEM_MESSAGE_ID) {
      if (!held(player, GILDED_TOTEM)) give(player, GILDED_TOTEM, 1);
      noteStage(player, STAGE_GOT_GILDED);
      return;
    }
    if (stepId === GUIDE_TELEPORT_ACTION_ID) {
      player.moveTo(new Location(JUNGLE_EDGE.x, JUNGLE_EDGE.y, JUNGLE_EDGE.z));
      despawn(player, GUJUO_ID);
      return;
    }
    if (stepId === DAGGER_THROW_MESSAGE_ID) {
      if (Math.random() < 0.25) {
        player.sendMessage("But you neatly manage to dodge the attack.");
      } else {
        damage(player, 7 + Math.floor(Math.random() * 12));
      }
      return;
    }
    if (stepId === TRAINING_XP_MESSAGE_ID) {
      const label = lastTrainingSkill.get(player) ?? "chosen";
      player.sendMessage(`The training increases your ${label} experience.`);
      event.handled = true;
      return;
    }
  }

  /** Fills the wiki's "[four/three/two/one] skill[s]" blanks from the remaining claims. */
  function handleDialogueLine(event) {
    if (!event?.player || typeof event.text !== "string") return;
    if (!event.text.includes("[four/three/two/one]")) return;
    const remaining = Math.max(1, Math.min(4, Math.round((STAGE_TRAINING_4 - questStage(event.player)) / 5)));
    event.text = event.text
      .replace("[four/three/two/one]", ["one", "two", "three", "four"][remaining - 1])
      .replace("skill[s]", remaining === 1 ? "skill" : "skills");
  }

  /** The Viyeldi-caves rope is a plain "Climb" object handled by the Ladders plugin;
   * claim it there so the Climb up/down prompt doesn't swallow the click. */
  function handleLaddersClimb(event) {
    if (!event?.player || event.objectId !== CLIMBING_ROPE) return;
    event.player.sendMessage("You climb back up the rope to the Shaman Caves.");
    event.player.moveTo(new Location(CLIMB_BACK.x, CLIMB_BACK.y, CLIMB_BACK.z));
    event.handled = true;
  }

  const ROUTED_TRIAL_OBJECTS = new Set([
    ...OUTER_GATES,
    ...MINING_BOULDERS,
    ...STRENGTH_GATES,
    JAGGED_WALL,
    ...FIRE_WALLS,
    TUNNEL_CREVICE,
    ...KHARAZI_TREES,
    ...KHARAZI_BUSHES,
  ]);

  /** The tiles a multi-tile object occupies (solid locs rotate with their face). */
  function objectFootprint(object) {
    const definition = object?.getDefinition?.();
    const sizeX = definition?.getSizeX?.() ?? 1;
    const sizeY = definition?.getSizeY?.() ?? 1;
    const face = object?.getFace?.();
    const width = face === 1 || face === 3 ? sizeY : sizeX;
    const length = face === 1 || face === 3 ? sizeX : sizeY;
    const x = object.getLocation().getX();
    const y = object.getLocation().getY();
    return { x0: x, y0: y, x1: x + width - 1, y1: y + length - 1 };
  }

  /**
   * The trial gates, boulders, wall and tunnel crevice have no usable route of
   * their own (some are solid 2x2 locs), and the click route used to walk the
   * player onto the object tile, where moveAcross then cannot tell which side
   * they came from. Route to the standable tile in front of the object instead
   * (as ErnestTheChicken does for its closet door), so a normal click walks up
   * to the near side and the crossing then mirrors through to the far side. A
   * 2x2 boulder fills its corridor, so that front tile is often the one the
   * player already stands on, and the click resolves without a walk.
   */
  function routeTrialObject(event) {
    if (!ROUTED_TRIAL_OBJECTS.has(event.objectId) || !event.object?.getLocation) return;
    const tile = event.object.getLocation();
    const from = event.sourceLocation ?? event.player.getLocation();
    const fx = Number(from?.x ?? from?.getX?.());
    const fy = Number(from?.y ?? from?.getY?.());
    if (!Number.isFinite(fx) || !Number.isFinite(fy)) return;
    const z = tile.getZ();
    const isKharaziBorder = KHARAZI_TREES.has(event.objectId) || KHARAZI_BUSHES.has(event.objectId);
    if (isKharaziBorder) {
      const ox = tile.getX();
      const oy = tile.getY();
      // Live OSRS rev 243.1 ticks 484, 491, 698, 847, 3080: only chop when adjacent to
      // the obstacle's anchor tile; if already adjacent (including on a 0x200000 border tile),
      // stay put, otherwise walk to an adjacent standable tile or let the engine reject it.
      if (Math.abs(fx - ox) <= 1 && Math.abs(fy - oy) <= 1) {
        event.destination = { x: fx, y: fy, z };
        return;
      }
      const adj = [
        { x: ox, y: oy + 1, z },
        { x: ox, y: oy - 1, z },
        { x: ox + 1, y: oy, z },
        { x: ox - 1, y: oy, z },
      ].filter((c) => standableTile(c.x, c.y, z));
      if (adj.length) {
        adj.sort((a, b) => Math.hypot(a.x - fx, a.y - fy) - Math.hypot(b.x - fx, b.y - fy));
        event.destination = adj[0];
      }
      return;
    }
    const { x0, y0, x1, y1 } = objectFootprint(event.object);
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const north = { x: clamp(fx, x0, x1), y: y1 + 1, z };
    const south = { x: clamp(fx, x0, x1), y: y0 - 1, z };
    const east = { x: x1 + 1, y: clamp(fy, y0, y1), z };
    const west = { x: x0 - 1, y: clamp(fy, y0, y1), z };
    const dx = fx - (x0 + x1) / 2;
    const dy = fy - (y0 + y1) / 2;
    const candidates = Math.abs(dy) >= Math.abs(dx)
      ? [dy >= 0 ? north : south, dx >= 0 ? east : west]
      : [dx >= 0 ? east : west, dy >= 0 ? north : south];
    for (const candidate of candidates) {
      if (standableTile(candidate.x, candidate.y, z)) {
        event.destination = candidate;
        return;
      }
    }
    // No clean front tile (e.g. a wall edge); cross from where the player is.
    event.destination = { x: fx, y: fy, z };
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemAction(event) {
    const { player, itemId, option } = event;
    if (!player) return;
    const text = String(option ?? "").toLowerCase();
    if (itemId === BULLROARER) {
      useBullroarer(player);
      event.handled = true;
      return;
    }
    if (itemId === RADIMUS_NOTES && (text.includes("mapping") || text.includes("complete"))) {
      mapJungle(player);
      event.handled = true;
      return;
    }
    if (itemId === BRAVERY_POTION && text.includes("drink")) {
      drinkBraveryPotion(player);
      event.handled = true;
      return;
    }
    if (itemId === GOLDEN_BOWL_4 || itemId === GOLDEN_BOWL_3 || itemId === GOLDEN_BOWL_2 || itemId === GOLDEN_BOWL) {
      if (text.includes("empty")) {
        emptyBowl(player, itemId);
        event.handled = true;
      }
      return;
    }
    if (itemId === RADIMUS_NOTES_2 && text.includes("read")) {
      player.sendMessage("The map of the Kharazi Jungle is complete! Radimus Erkle will be pleased.");
      event.handled = true;
    }
  }

  function handleItemOnItem(event) {
    const { player } = event;
    if (!player) return;
    const ids = [event.usedItemId, event.usedWithItemId];
    const isPair = (a, b) => (ids[0] === a && ids[1] === b) || (ids[0] === b && ids[1] === a);

    if (isPair(GOLDEN_BOWL_4, YOMMI_TREE_SEEDS)) {
      germinateSeeds(player);
      event.handled = true;
      return;
    }
    if (isPair(BINDING_BOOK, VIAL)) {
      if (skillLevel(player, Skill.MAGIC) < 10 || skillLevel(player, Skill.PRAYER) < 10) {
        player.sendMessage("You need level 10 Magic and Prayer to cast this enchantment.");
      } else {
        take(player, VIAL, 1);
        give(player, ENCHANTED_VIAL, 1);
        player.sendMessage("You enchant a vial!");
      }
      event.handled = true;
      return;
    }
    if (isPair(ARDRIGAL, VIAL_OF_WATER)) {
      take(player, ARDRIGAL, 1);
      take(player, VIAL_OF_WATER, 1);
      give(player, ARDRIGAL_MIXTURE, 1);
      player.sendMessage("You mix the Ardrigal into the Vial of Water.");
      event.handled = true;
      return;
    }
    if (isPair(SNAKE_WEED, VIAL_OF_WATER)) {
      take(player, SNAKE_WEED, 1);
      take(player, VIAL_OF_WATER, 1);
      give(player, SNAKEWEED_MIXTURE, 1);
      player.sendMessage("You mix the snake weed into the Vial of Water.");
      event.handled = true;
      return;
    }
    if (isPair(ARDRIGAL_MIXTURE, SNAKE_WEED)) {
      makeBraveryPotion(player, ARDRIGAL_MIXTURE, SNAKE_WEED);
      event.handled = true;
      return;
    }
    if (isPair(SNAKEWEED_MIXTURE, ARDRIGAL)) {
      makeBraveryPotion(player, SNAKEWEED_MIXTURE, ARDRIGAL);
      event.handled = true;
      return;
    }
    if (isPair(ARDRIGAL_MIXTURE, SNAKEWEED_MIXTURE)) {
      makeBraveryPotion(player, ARDRIGAL_MIXTURE, SNAKEWEED_MIXTURE);
      event.handled = true;
    }
  }

  function handleItemOnNpc(event) {
    const { player, itemId } = event;
    const target = event.target;
    const npcId = event.npcId ?? target?.getId?.();
    if (!player || npcId === undefined) return;

    if (RADIMUS_IDS.has(npcId)) {
      if (itemId === RADIMUS_NOTES_2 && questStage(player) >= STAGE_GOT_GILDED) {
        startTranscript(api, player, npcId, PAGE, "finishing-up-returning-to-radimus-erkle");
      } else {
        startTranscript(api, player, npcId, PAGE, "starting-off-talking-to-radimus-again");
      }
      event.handled = true;
      return;
    }
    if (FORESTER_IDS.has(npcId) && itemId === RADIMUS_NOTES_2) {
      const variant = held(player, BULLROARER)
        ? "mapping-the-jungle-using-the-completed-notes-on-a-jungle-forester-using-the-completed-notes-on-a-jungle-forester-again"
        : "mapping-the-jungle-using-the-completed-notes-on-a-jungle-forester";
      startTranscript(api, player, npcId, PAGE, variant);
      event.handled = true;
      return;
    }
    if (npcId === GUJUO_ID) {
      const variant = hasAny(player, [GOLD_BOWL, BLESSED_GOLD_BOWL, GOLDEN_BOWL, GOLDEN_BOWL_2])
        ? "metal-of-the-sun-using-a-golden-bowl-on-gujou"
        : "metal-of-the-sun-using-any-other-item-on-gujou";
      startTranscript(api, player, npcId, PAGE, variant);
      event.handled = true;
      return;
    }
    if (UNGADULU_IDS.has(npcId)) {
      if (itemId === BINDING_BOOK) {
        useBindingBook(player, target);
        event.handled = true;
        return;
      }
      if (itemId === HOLY_WATER) {
        useHolyWaterOnUngadulu(player, target);
        event.handled = true;
        return;
      }
      if (itemId === DARK_DAGGER) {
        giveHolyForce(player, target);
        event.handled = true;
      }
      return;
    }
    if (npcId === VIYELDI_ID && itemId === DARK_DAGGER) {
      stabViyeldi(player, target);
      event.handled = true;
      return;
    }
    if (npcId === ECHNED_ID) {
      if (itemId === HOLY_FORCE) {
        castHolyForce(player, target);
        event.handled = true;
        return;
      }
      if (itemId === GLOWING_DAGGER) {
        giveGlowingDagger(player, target);
        event.handled = true;
        return;
      }
      if (itemId === DARK_DAGGER) {
        startTranscript(api, player, npcId, PAGE, "the-source-of-the-spring-using-the-dark-dagger-on-echned");
        event.handled = true;
      }
    }
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (!player) return;

    // These named anvils are restricted to their own specialist work (Wiki: Anvil).
    if (itemId === GOLD_BAR && questStage(player) >= STAGE_ASKED_HOLY_WATER && event.object) {
      const specialAnvils = ["chasm_anvil", "ds2_ac_forge_anvil"].map(name => api.core.CacheDefinitions.getLocId(name));
      const definition = api.core.ObjectDefinition.forPlayer(objectId, player);
      if (specialAnvils.every(Number.isInteger) && definition?.getName() === "Anvil"
          && !specialAnvils.includes(objectId) && !specialAnvils.includes(definition.id)) {
        event.handled = true;
        const access = { player, object: event.object, denied: false };
        api.emitCustomEvent("smithing:anvil-access", access);
        if (!access.denied) smithGoldenBowl(player);
        return;
      }
    }

    if (FIRE_WALLS.has(objectId)) {
      if (itemId === GOLDEN_BOWL_4) {
        useBowlDose(player);
        if (api.core.Animation) player.performAnimation(new api.core.Animation(832));
        if (api.core.Graphic && api.core.GraphicHeight) {
          const fwLoc = event.object?.getLocation?.() ?? event.location;
          if (fwLoc && player.getPacketSender?.()?.sendGraphic) {
            player.getPacketSender().sendGraphic(new api.core.Graphic(86, 0, api.core.GraphicHeight.MIDDLE), fwLoc);
          } else {
            player.performGraphic(new api.core.Graphic(86, 0, api.core.GraphicHeight.MIDDLE));
          }
        }
        player.sendMessage("You splash some sacred water on the flames.");
        // The doused section lets the player step through into the octagram where
        // Ungadulu is held (LostCity legends_fire_wall_walk); without this the
        // first fight cannot be reached on foot.
        deferredMove(player, 2792, 9328, player.getLocation().getZ());
        event.handled = true;
      } else if (itemId === GOLDEN_BOWL_3 || itemId === GOLDEN_BOWL_2 || itemId === GOLDEN_BOWL) {
        player.sendMessage("The water evaporates in a cloud of steam... before it gets anywhere near the flames.");
        emptyBowl(player, itemId);
        event.handled = true;
      }
      return;
    }
    if (objectId === FERTILE_SOIL && itemId === YOMMI_TREE_SEEDS_2) {
      plantYommiTree(player, event.object);
      event.handled = true;
      return;
    }
    if (objectId === DAMAGED_EARTH && itemId === YOMMI_TREE_SEEDS_2) {
      player.sendMessage("This soil doesn't contain any nutrients at the moment.");
      player.sendMessage("Come back later, when mother nature will have healed it.");
      event.handled = true;
      return;
    }
    if ((objectId === YOMMI_BABY || objectId === YOMMI_SAPLING) && itemId === GOLDEN_BOWL_4) {
      waterYommiTree(player, event.object);
      event.handled = true;
      return;
    }
    if (objectId === YOMMI_ADULT && YOMMI_AXES.has(itemId)) {
      chopYommiTree(player, event.object, YOMMI_ADULT, YOMMI_FELLED, YOMMI_FELLED_ROTTEN, "You prepare to chop the Yommi tree.", "You chop the Yommi tree down.");
      event.handled = true;
      return;
    }
    if (objectId === YOMMI_FELLED && YOMMI_AXES.has(itemId)) {
      chopYommiTree(player, event.object, YOMMI_FELLED, YOMMI_TRIMMED, YOMMI_TRIMMED_ROTTEN, "You professionally wield your axe...", "and trim the branches from the Yommi Tree.");
      event.handled = true;
      return;
    }
    if (objectId === YOMMI_TRIMMED && YOMMI_AXES.has(itemId)) {
      carveTotem(player, event.object);
      event.handled = true;
      return;
    }
    if (YOMMI_DEAD_OBJECTS.has(objectId) && YOMMI_AXES.has(itemId)) {
      chopDeadYommi(player, event.object);
      event.handled = true;
      return;
    }
    if (KHARAZI_TREES.has(objectId) && ALL_AXES.has(itemId)) {
      hackKharaziObstacle(player, event.object, true);
      event.handled = true;
      return;
    }
    if (KHARAZI_BUSHES.has(objectId) && MACHETES.has(itemId)) {
      hackKharaziObstacle(player, event.object, false);
      event.handled = true;
      return;
    }
    if (REEDS === objectId && (itemId === KNIFE || itemId === MACHETE)) {
      cutReed(player);
      event.handled = true;
      return;
    }
    if (SACRED_POOL === objectId && itemId === HOLLOW_REED) {
      scoopSacredWater(player);
      event.handled = true;
      return;
    }
    if (UNDERGROUND_WATER_POOL === objectId && (itemId === BLESSED_GOLD_BOWL || itemId === GOLD_BOWL || itemId === ENCHANTED_VIAL)) {
      scoopUndergroundPool(player, event.object, itemId);
      event.handled = true;
      return;
    }
    if (WINCH_NO_ROPE === objectId && itemId === ROPE) {
      tieWinchRope(player, event.object);
      event.handled = true;
      return;
    }
    if (LEGENDS_FURNACE === objectId && (itemId === CHUNK_OF_CRYSTAL || itemId === HUNK_OF_CRYSTAL || itemId === LUMP_OF_CRYSTAL)) {
      placeCrystalInFurnace(player, itemId);
      event.handled = true;
      return;
    }
    if (DRAGONS_EYE_ROCK === objectId && itemId === HEART_CRYSTAL) {
      chargeHeartCrystal(player);
      event.handled = true;
      return;
    }
    if (RECESS_EMPTY === objectId && itemId === HEART_CRYSTAL_2) {
      placeHeartInRecess(player, event.object);
      event.handled = true;
      return;
    }
    if (CORRUPT_TOTEMS.has(objectId) && itemId === YOMMI_TOTEM) {
      placeYommiTotem(player, event.object);
      event.handled = true;
      return;
    }
    if (MARKED_WALL === objectId && RUNE_ORDER.includes(itemId)) {
      const count = runeCount(player);
      if (count >= RUNE_ORDER.length) {
        player.sendMessage("The wall already hangs open.");
        event.handled = true;
        return;
      }
      if (itemId !== RUNE_ORDER[count]) {
        player.sendMessage("The rune burns red hot in your hand!");
        damage(player, 5);
        event.handled = true;
        return;
      }
      take(player, itemId, 1);
      if (api.core.Animation) player.performAnimation(new api.core.Animation(832));
      player.setAttribute(RUNES_ATTRIBUTE, count + 1);
      event.handled = true;
      const meta = RUNE_LETTERS[count];
      player.sendMessage(`You slide the ${meta.name} into the ${meta.ordinal} depression. It glows slightly and then merges with the wall. The letter '${meta.letter}' appears where the ${meta.name} merged with the wall.`);
      if (count + 1 < RUNE_ORDER.length) return;
      // Live rev 243.1 ticks 2281-2288: enters the gem room; Book of Binding is earned from the 7 carved rocks.
      player.sendMessage("You place the last rune and the illusory wall fades away, revealing a door.");
      player.sendMessage("You walk through the magical doorway...");
      player.sendMessage("...and emerge in a large cavern filled with pools of water.");
      deferredMove(player, 2774, 9301, 0);
      return;
    }
    if (CARVED_ROCK === objectId && CUT_GEM_NAMES.has(itemId)) {
      event.handled = true;
      const rock = gemRockAt(event.location ?? event.object?.getLocation?.());
      if (!rock) return;
      const current = gemBits(player);
      if (current & rock.bit) {
        player.sendMessage(`You have already placed a ${rock.name} in this rock.`);
        return;
      }
      if (itemId !== rock.itemId) {
        player.sendMessage(`You carefully move the gem closer to the rock. But nothing happens.`);
        return;
      }
      take(player, itemId, 1);
      if (api.core.Animation) player.performAnimation(new api.core.Animation(832));
      const updated = current | rock.bit;
      player.setAttribute(GEMS_ATTRIBUTE, updated);
      player.sendMessage("You carefully move the gem closer to the rock.");
      player.sendMessage(`The ${rock.name} glows and starts spinning as it hovers above the rock.`);
      player.sendMessage("The gem soon begins to fade.");
      if ((updated & ALL_GEMS_MASK) === ALL_GEMS_MASK) {
        // Live rev 243.1 ticks 2438-2481: pulls player to the center and spawns Book of Binding on the floor.
        if (api.core.Animation) player.performAnimation(new api.core.Animation(735));
        player.sendMessage("You feel a powerful force picking you up....");
        deferredMove(player, GEM_ROOM_CENTER.x, GEM_ROOM_CENTER.y, GEM_ROOM_CENTER.z);
        const finish = () => {
          if (player.isRegistered?.() === false) return;
          player.sendMessage("All the gems suddenly appear again...");
          player.sendMessage("Suddenly the room is lit up with a brilliant light...");
          player.sendMessage("...Strangely a book appears near the middle of the room.");
          if (api.core.Graphic && api.core.GraphicHeight) {
            player.getPacketSender?.()?.sendGraphic?.(
              new api.core.Graphic(198, 0, api.core.GraphicHeight.HIGH),
              new Location(BOOK_OF_BINDING_TILE.x, BOOK_OF_BINDING_TILE.y, BOOK_OF_BINDING_TILE.z)
            );
          }
          spawnBookOfBinding(player);
        };
        if (TaskManager && CountdownTask) {
          TaskManager.submit(new CountdownTask(player, 4, finish));
        } else {
          finish();
        }
      }
    }
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (!player) return;

    if (KHARAZI_TREES.has(objectId)) {
      event.handled = true;
      hackKharaziObstacle(player, event.object, true);
      return;
    }
    if (KHARAZI_BUSHES.has(objectId)) {
      event.handled = true;
      hackKharaziObstacle(player, event.object, false);
      return;
    }
    if (ENTRANCE_ROCKS.has(objectId)) {
      event.handled = true;
      const stage = questStage(player);
      if (stage < STAGE_ACCEPTED) {
        player.sendMessage("You search the rocks but you see nothing significant.");
        return;
      }
      if (stage === STAGE_ACCEPTED) quest.setStage(player, STAGE_FOUND_ENTRANCE);
      if (skillLevel(player, Skill.AGILITY) < 50) {
        player.sendMessage("You need an Agility level of at least 50 to attempt to crawl through the crevice.");
        return;
      }
      player.sendMessage("You see that there is a small crevice that you may be able to crawl through.");
      player.sendMessage("You adroitly squeeze, serpent-like, into the crevice.");
      player.moveTo(new Location(SHAMAN_CAVE_ENTRANCE.x, SHAMAN_CAVE_ENTRANCE.y, SHAMAN_CAVE_ENTRANCE.z));
      return;
    }
    if (CAVE_EXITS.has(objectId)) {
      event.handled = true;
      player.sendMessage("You crawl back out from the cavern...");
      player.moveTo(new Location(SHAMAN_CAVE_EXIT.x, SHAMAN_CAVE_EXIT.y, SHAMAN_CAVE_EXIT.z));
      return;
    }
    if (FIRE_WALLS.has(objectId)) {
      event.handled = true;
      const optText = String(event.option ?? "").toLowerCase();
      if (optText.includes("investigate") && questStage(player) < STAGE_DEFEATED_FIRE) {
        if (questStage(player) >= STAGE_FOUND_ENTRANCE && questStage(player) < STAGE_SPOKE_UNGADULU) {
          quest.setStage(player, STAGE_SPOKE_UNGADULU);
        }
        startTranscript(api, player, NpcIdentifiers.UNGADULU, PAGE, "metal-of-the-sun-talking-to-ungadulu");
        return;
      }
      if (questStage(player) >= STAGE_DEFEATED_FIRE) {
        player.sendMessage("You feel completely fine to walk through these flames. The magic of Ungadulu's spell protects you.");
        moveAcross(player, event.location);
        return;
      }
      player.sendMessage("You approach the supernatural flames. They give off an incredibly intense heat.");
      if (Math.random() < 0.33) {
        player.sendMessage("You get too close and the intense heat burns you!");
        damage(player, 4);
      } else {
        player.sendMessage("You get close, but step back just in time to avoid getting burned.");
      }
      return;
    }
    if (OUTER_GATES.has(objectId)) {
      event.handled = true;
      if (!held(player, LOCKPICK) || skillLevel(player, Skill.THIEVING) < 50) {
        player.sendMessage("The doors have a huge locking mechanism. You need a lockpick and 50 Thieving.");
        return;
      }
      if (api.core.Animation) player.performAnimation(new api.core.Animation(832));
      player.getPacketSender?.()?.sendSound?.(71, 1, 0);
      player.getSkillManager().addExperiences(Skill.THIEVING, 10);
      player.sendMessage("You tumble the lock mechanism and the door opens easily.");
      moveAcross(player, event.location);
      return;
    }
    if (MINING_BOULDERS.has(objectId)) {
      event.handled = true;
      if (skillLevel(player, Skill.MINING) < 52) {
        player.sendMessage("You need a Mining level of 52 to mine your way through this rock.");
        return;
      }
      if (api.core.Animation) player.performAnimation(new api.core.Animation(624));
      player.getSkillManager().addExperiences(Skill.MINING, 35);
      player.sendMessage("You manage to smash the rock to bits.");
      player.sendMessage("Another boulder drops down behind you.");
      moveAcross(player, event.location, 2);
      return;
    }
    if (STRENGTH_GATES.has(objectId)) {
      event.handled = true;
      if (skillLevel(player, Skill.STRENGTH) < 50) {
        player.sendMessage("You'll need a Strength level of 50 to force these huge metal doors.");
        return;
      }
      if (api.core.Animation) player.performAnimation(new api.core.Animation(810));
      player.getPacketSender?.()?.sendSound?.(71, 1, 0);
      player.sendMessage("You push and push... and you just manage to force the doors open slightly, just enough to force yourself through.");
      moveAcross(player, event.location);
      return;
    }
    if (JAGGED_WALL === objectId) {
      event.handled = true;
      if (skillLevel(player, Skill.AGILITY) < 50) {
        player.sendMessage("You need an Agility level of 50 to jump this wall.");
        return;
      }
      if (api.core.Animation) player.performAnimation(new api.core.Animation(741));
      if (Math.random() < 0.7) {
        player.sendMessage("You take a good run up and sail majestically over the wall.");
      } else {
        player.sendMessage("You fail to jump the wall properly and clip it with your leg.");
        damage(player, 5);
      }
      // The two wall locs lie at the end of the two corridor ledges; the jump is
      // between (2791,9295) and (2788,9296), so land on the far ledge's tile.
      if (player.getLocation().getX() <= 2789) {
        deferredMove(player, 2791, 9295, player.getLocation().getZ());
      } else {
        deferredMove(player, 2788, 9296, player.getLocation().getZ());
      }
      return;
    }
    if (MARKED_WALL === objectId) {
      event.handled = true;
      if (runeCount(player) >= RUNE_ORDER.length) {
        const ox = Number(event.location?.getX?.() ?? event.location?.x ?? 2779);
        player.sendMessage("You walk through the magical doorway...");
        if (ox <= 2777) {
          player.sendMessage("You appear in a small walled cavern.");
          player.sendMessage("There seems to be an exit to the south east.");
          deferredMove(player, 2780, 9306, 0);
        } else {
          player.sendMessage("...and emerge in a large cavern filled with pools of water.");
          deferredMove(player, 2774, 9301, 0);
        }
        return;
      }
      if (event.clickType === 1) {
        player.sendMessage("You don't see any way to use that.");
        player.sendMessage("Perhaps you should search the door?");
        return;
      }
      player.sendMessage("You search the wall.");
      player.sendMessage("You find five slightly round depressions and some strange markings.");
      player.sendMessage("'Place five stones of magical power - but place them wrong, and your fate will sour.'");
      return;
    }
    if (CARVED_ROCK === objectId) {
      event.handled = true;
      const rock = gemRockAt(event.location ?? event.object?.getLocation?.());
      if (event.clickType === 1) {
        player.sendMessage("It's meant to look like a stalagmite, but there's something unnatural about it. Looking carefully, you notice a strange carving on the rocky surface.");
        return;
      }
      player.sendMessage("You see a faded inscription.");
      player.sendMessage("You see a faded inscription on the rock. 'Once there were crystals to make the pool shine. Ordered in stature to retrieve what's mine.'");
      if (rock && (gemBits(player) & rock.bit)) {
        player.sendMessage(`A barely visible ${rock.name} becomes visible again, spinning above the rock.`);
        player.sendMessage("The gem soon begins to fade.");
      }
      if ((gemBits(player) & ALL_GEMS_MASK) === ALL_GEMS_MASK && !held(player, BINDING_BOOK)) {
        player.sendMessage("...Strangely a book appears near the middle of the room.");
        spawnBookOfBinding(player);
      }
      return;
    }
    if (BURIED_SKELETON === objectId) {
      event.handled = true;
      player.sendMessage("It looks as if some poor unfortunate soul died here.");
      return;
    }
    if (SEARCH_TABLE === objectId || SEARCH_CRATE === objectId || SEARCH_BED === objectId || SEARCH_DESK === objectId) {
      event.handled = true;
      searchShamanRoom(player, objectId);
      return;
    }
    if (SEARCH_BOOKCASE === objectId) {
      event.handled = true;
      if (api.core.Animation) player.performAnimation(new api.core.Animation(844));
      player.sendMessage("You search the bookcase, it looks fairly old...");
      player.sendMessage("After a while you notice that there is a small crevice in the back. You might just be able to force your way through.");
      player.moveTo(new Location(TRIAL_ENTRY.x, TRIAL_ENTRY.y, TRIAL_ENTRY.z));
      player.sendMessage("You squeeze through the crevice into a small tunnel.");
      return;
    }
    if (TRIAL_CREVICE === objectId) {
      event.handled = true;
      if (api.core.Animation) player.performAnimation(new api.core.Animation(844));
      player.moveTo(new Location(TRIAL_RETURN.x, TRIAL_RETURN.y, TRIAL_RETURN.z));
      player.sendMessage("You squeeze back through the crevice into the shaman's room.");
      return;
    }
    if (TUNNEL_CREVICE === objectId) {
      event.handled = true;
      if (api.core.Animation) player.performAnimation(new api.core.Animation(844));
      player.moveTo(new Location(TRIAL_RETURN.x, TRIAL_RETURN.y, TRIAL_RETURN.z));
      player.sendMessage("You squeeze your way through the crevice.");
      return;
    }
    if (CLIMB_OVER_ROCKS.has(objectId)) {
      event.handled = true;
      climbOverRocks(player, event.location);
      return;
    }
    if (MAGIC_GATES.has(objectId)) {
      event.handled = true;
      if (player.getLocation().getY() > Number(event.location?.getY?.() ?? event.location?.y ?? 0)) {
        player.sendMessage("The gate shimmers and changes as you approach.");
        player.sendMessage("You feel yourself being pulled through the portal.");
        deferredMove(player, MAGIC_GATE_RETURN.x, MAGIC_GATE_RETURN.y, MAGIC_GATE_RETURN.z);
      } else {
        player.sendMessage("This door is fused with rock, it doesn't seem possible to open it. But it does look slightly strange in some way.");
      }
      return;
    }
    if (SACRED_POOL === objectId) {
      event.handled = true;
      if (questStage(player) >= STAGE_GERMINATED && questStage(player) < STAGE_DEFEATED_WATER) {
        player.sendMessage("It looks as if this pool has dried up. A thick black sludge has replaced the sparkling pure water.");
      } else {
        player.sendMessage("A pretty babbling spring. The water bubbles with a strange effervescence.");
      }
      return;
    }
    if (POLLUTED_POOL === objectId) {
      event.handled = true;
      player.sendMessage("It looks as if this pool has dried up. A thick black sludge has replaced the sparkling pure water.");
      return;
    }
    if (REEDS === objectId) {
      event.handled = true;
      player.sendMessage("These tall reeds look nice and long with a tube for a stem.");
      return;
    }
    if (objectId === YOMMI_TOTEM_OBJECT) {
      event.handled = true;
      pickUpTotem(player, event.object);
      return;
    }
    if (YOMMI_DEAD_OBJECTS.has(objectId)) {
      event.handled = true;
      chopDeadYommi(player, event.object);
      return;
    }
    if (UNDERGROUND_WATER_POOL === objectId) {
      event.handled = true;
      player.sendMessage("You see some sparkling effervescent water, it looks somehow similar to the water above ground.");
      return;
    }
    if (WINCH_NO_ROPE === objectId || WINCH_ROPE === objectId) {
      event.handled = true;
      climbDownWinch(player, event.object);
      return;
    }
    if (CLIMBING_ROPE === objectId) {
      event.handled = true;
      player.sendMessage("You climb back up the rope to the Shaman Caves.");
      player.moveTo(new Location(CLIMB_BACK.x, CLIMB_BACK.y, CLIMB_BACK.z));
      return;
    }
    if (LEGENDS_FURNACE === objectId) {
      event.handled = true;
      player.sendMessage("This is an ancient looking furnace. Inside there is a compartment with strangely shaped sections.");
      return;
    }
    if (SHIMMERING_FIELD === objectId) {
      event.handled = true;
      passBarrier(player);
      return;
    }
    if (RECESS_EMPTY === objectId) {
      event.handled = true;
      player.sendMessage("You see a heart-shaped depression in the wall. A message reads... 'Place your full true heart within, and proceed...'");
      return;
    }
    if (RECESS_FULL === objectId) {
      event.handled = true;
      player.sendMessage("You see a magical, glowing crystal shape in the wall. It grants access to the cavern.");
      return;
    }
    if (CORRUPT_TOTEMS.has(objectId)) {
      event.handled = true;
      player.sendMessage("This totem pole looks corrupted. You don't like to look at it for too long.");
      return;
    }
    if (GUILD_TOTEM === objectId) {
      // RSProx 20261121T080414 tick 69-71: the guild's totem (morphs to 31878/31879) opens a statement box.
      event.handled = true;
      player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder()
        .add(new api.core.StatementDialogue(0, "This totem pole is truly awe inspiring. It depicts powerful Karamjan animals. It is very well carved and brings a sense of power and spiritual fulfillment to anyone who looks at it."))
        .add(new api.core.EndDialogue(1)));
      return;
    }
    if (GOOD_TOTEM === objectId) {
      event.handled = true;
      player.sendMessage("This totem pole is truly awe inspiring. It depicts powerful Karamja jungle animals.");
      return;
    }
    if (clickGuildEntrance(event)) event.handled = true;
  }

  /** The guild gate and doors; also claimed from Doors' "door:toggle", which reaches the gate first. */
  function clickGuildEntrance(event) {
    const { player, objectId, location } = event;
    if (!player || event.handled) return false;
    // 2391/2392 are shared gate ids, so match the guild's own tiles too.
    const ox = Number(location?.getX?.() ?? location?.x);
    const oy = Number(location?.getY?.() ?? location?.y);
    const entrance = GUILD_ENTRANCES.find((e) => e.closed.includes(objectId) && e.y === oy && GUILD_ENTRANCE_XS.includes(ox));
    if (!entrance) return false;
    if (!entrance.allowed(player)) {
      player.sendMessage(entrance.refusal);
    } else {
      crossGuildEntrance(player, entrance);
    }
    event.handled = true;
    return true;
  }

  function guildEntranceObjects(entrance, opening) {
    return GUILD_ENTRANCE_XS.flatMap((x, i) => {
      const at = new Location(x, entrance.y, 0);
      if (!opening) return [new GameObject(entrance.closed[i], at, 0, 1, null)];
      return [
        new GameObject(GUILD_INVISWALL, at, 0, 1, null),
        new GameObject(entrance.open[i], new Location(x, entrance.y + 1, 0), 0, i === 0 ? 0 : 2, null),
      ];
    });
  }

  /** Shows the entrance swinging to everyone nearby; the server keeps its clipping shut. */
  function swingGuildEntrance(entrance, opening) {
    const from = guildEntranceObjects(entrance, !opening);
    const to = guildEntranceObjects(entrance, opening);
    api.core.World.forEachNetworkPlayer((viewer) => {
      if (!viewer.getSession().isTileInScene(GUILD_ENTRANCE_XS[0], entrance.y, 0)) return;
      const sender = viewer.getPacketSender();
      for (const object of from) sender.sendObjectRemoval(object);
      for (const object of to) sender.sendObject(object);
    });
  }

  function crossGuildEntrance(player, entrance) {
    // Lazy: the runner needs the real core, which unit tests' stub APIs lack at registration.
    if (!obstacleRunnerReady) {
      ObstacleRunner.init(api);
      obstacleRunnerReady = true;
    }
    const at = player.getLocation();
    const x = at.getX();
    if (crossingGuild.has(player) || ObstacleRunner.isBusy(player) || !GUILD_ENTRANCE_XS.includes(x)) return;
    const target = at.getY() > entrance.y ? entrance.y : entrance.y + 1;
    crossingGuild.add(player);
    player.sendMessage(entrance.message);
    player.getPacketSender().sendSound(entrance.sound, 1, 0);
    swingGuildEntrance(entrance, true);
    // Live sends the step at walk speed (TemporaryMoveSpeed 1) even with run on.
    ObstacleRunner.run({ player }, [{ walk: [[x, target]], traversalType: 1 }]);
    // shortcut: only members get a shout; the during-quest "I hope the quest is going well" is not sent.
    if (entrance.shout && questStage(player) >= STAGE_COMPLETE) {
      // Either guard (3951 or 3952) announces, evenly.
      const guards = api.core.World.getNpcsNear(at, 6).filter((npc) => GUARD_IDS.has(npc.getId()));
      guards[Math.floor(Math.random() * guards.length)]?.forceChat(entrance.shout);
    }
    // The swing is shared by nearby viewers and must finish even if its opener logs out.
    TaskManager.submit(new CountdownTask(entrance, 2, () => swingGuildEntrance(entrance, false)));
    TaskManager.submit(new CountdownTask(player, 2, () => crossingGuild.delete(player)));
  }

  function searchShamanRoom(player, objectId) {
    if (objectId === SEARCH_TABLE && !held(player, A_SCRIBBLED_NOTE)) {
      give(player, A_SCRIBBLED_NOTE, 1);
      player.sendMessage("You find a scrap of paper with what looks like nonsense written on it.");
      return;
    }
    if (objectId === SEARCH_CRATE && !held(player, SCRAWLED_NOTE)) {
      give(player, SCRAWLED_NOTE, 1);
      player.sendMessage("After some time you find a scrumpled up piece of paper. It looks like rubbish.");
      return;
    }
    if (objectId === SEARCH_BED && !held(player, SCRUMPLED_NOTE)) {
      give(player, SCRUMPLED_NOTE, 1);
      player.sendMessage("You find a scrap of paper with spidery writing on it.");
      return;
    }
    if (objectId === SEARCH_DESK && !held(player, SHAMANS_TOME)) {
      give(player, SHAMANS_TOME, 1);
      player.sendMessage("You find an interesting tome. It looks heavy and very unique.");
      return;
    }
    player.sendMessage("You cannot find anything else in here.");
  }

  // ==========================================================================
  // NPC death and interaction
  // ==========================================================================

  function handleNpcDeath(event) {
    const player = event.killer ?? event.player;
    if (!player) return;
    const npcId = event.npcId;
    const stage = questStage(player);
    if (npcId === NEZIKCHENED_ID) {
      if (stage >= STAGE_SUMMONED_FIRE && stage < STAGE_DEFEATED_FIRE) {
        quest.setStage(player, STAGE_DEFEATED_FIRE);
        player.sendMessage("The demon vanishes, leaving nothing but a pile of ashes where he stood.");
        return;
      }
      if (stage >= STAGE_RECEIVED_DAGGER && stage < STAGE_DEFEATED_WATER) {
        quest.setStage(player, STAGE_DEFEATED_WATER);
        player.sendMessage("And its unearthly frame crumbles to dust.");
        return;
      }
      if (stage >= STAGE_SPAWNED_FINAL && stage < STAGE_DEFEATED_FINAL) {
        quest.setStage(player, STAGE_DEFEATED_FINAL);
        player.sendMessage("You deliver the final killing blow to the foul demon.");
        player.sendMessage("Nezikchened's unearthly frame crumbles into dust.");
        return;
      }
      return;
    }
    if (npcId === VIYELDI_ID && stage >= STAGE_RECEIVED_DAGGER && !held(player, GLOWING_DAGGER)) {
      give(player, GLOWING_DAGGER, 1);
      player.setAttribute(VIYELDI_ATTRIBUTE, 1);
      player.sendMessage("The dagger glows brightly as Viyeldi crumples to the floor.");
      return;
    }
    const hero = HERO_IDS.get(npcId);
    if (hero && stage >= STAGE_ENTER_LOWER) {
      player.sendMessage(`A ${hero.label} of crystal forms mid-air and falls to the floor.`);
    }
  }

  function handleNpcInteraction(event) {
    const { player, npcId, clickType } = event;
    if (!player || clickType !== 1) return;
    if (npcId === BOULDER_NPC_ID) {
      handleUndergroundBoulder(player, event.npc);
      event.handled = true;
      return;
    }
    // RSProx 20261121T080414 ticks 32, 46, 222: a member's Talk-to opens with the salute line.
    if (GUARD_IDS.has(npcId) && questStage(player) >= STAGE_COMPLETE) {
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "The guards salute you as you walk past.");
      return;
    }
    if (!RADIMUS_IDS.has(npcId) || npcId === NpcIdentifiers.RADIMUS_ERKLE) return;
    // The spawned Radimus ids are not in the dialogue index; play his quest page directly.
    const stage = questStage(player);
    let variant;
    if (stage >= STAGE_RETURNED) variant = "finishing-up-talking-to-radimus-inside-the-guild";
    else if (stage >= STAGE_GOT_GILDED && held(player, GILDED_TOTEM) && held(player, RADIMUS_NOTES_2)) {
      variant = "finishing-up-returning-to-radimus-erkle";
    } else if (stage >= STAGE_STARTED) variant = "starting-off-talking-to-radimus-again";
    else variant = "starting-off-talking-to-radimus-erkle";
    if (startTranscript(api, player, npcId, PAGE, variant)) event.handled = true;
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    if (player) {
      crossingGuild.delete(player);
      hackingKharazi.get(player)?.stop();
      hackingKharazi.delete(player);
      clearSpawns(player);
    }
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Radimus Erkle set me the task of mapping the</str>",
        "<str>Kharazi Jungle and befriending the Kharazi tribe.</str>",
        "<str>I freed the shaman Ungadulu, defeated the demon</str>",
        "<str>Nezikchened and replaced the corrupted totem pole.</str>",
        "",
        "<str>I am now a member of the Legends' Guild.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_GOT_GILDED) {
      return [
        "Gujuo gave me a gilded totem pole as a token of friendship.",
        "I should take it, and the completed map, to <col=800000>Radimus Erkle</col>.",
      ];
    }
    if (stage >= STAGE_REPLACED_TOTEM) {
      return ["I replaced the corrupted totem pole.", "I should speak to <col=800000>Gujuo</col> for a token of friendship."];
    }
    if (stage >= STAGE_DEFEATED_FINAL) {
      return ["I defeated Nezikchened for the final time.", "I should replace the corrupted totem pole with my Yommi totem."];
    }
    if (stage >= STAGE_COLLECTED_TOTEM) {
      return ["I carved a Yommi totem pole.", "I must replace a corrupted totem pole somewhere in the Kharazi Jungle."];
    }
    if (stage >= STAGE_SACRED_WATER) {
      return [
        "I collected sacred water from the source.",
        "I should germinate the Yommi tree seeds and grow the sacred tree.",
      ];
    }
    if (stage >= STAGE_DEFEATED_WATER) {
      return ["I defeated Nezikchened at the source of the spring.", "I should fill my golden bowl with sacred water."];
    }
    if (stage >= STAGE_RECEIVED_DAGGER) {
      return [
        "A spirit called Echned Zekin gave me a dark dagger",
        "in return for killing Viyeldi. I should find Viyeldi.",
      ];
    }
    if (stage >= STAGE_HEART_IN_RECESS) {
      return ["I placed the glowing heart crystal in the recess.", "The way to the source lies through the shimmering barrier."];
    }
    if (stage >= STAGE_ENTER_LOWER) {
      return [
        "I climbed down the winch into the Viyeldi caves.",
        "I need three crystal pieces from the ancient heroes to make a heart crystal.",
      ];
    }
    if (stage >= STAGE_TALK_GUJUO_POOL) {
      return [
        "The sacred pool has dried up. Gujuo says the source",
        "lies deep underground, guarded by undead spirits.",
        "I need a bravery potion to climb down the winch.",
      ];
    }
    if (stage >= STAGE_POOL_DRIED) {
      return ["The sacred pool has dried up.", "I should ask <col=800000>Gujuo</col> what has happened."];
    }
    if (stage >= STAGE_DEFEATED_FIRE) {
      if (stage >= STAGE_GERMINATED) {
        return ["I germinated the Yommi tree seeds in sacred water.", "I should plant them in fertile soil in the Kharazi Jungle."];
      }
      return ["I freed Ungadulu from Nezikchened.", "I should ask him for Yommi tree seeds."];
    }
    if (stage >= STAGE_ASKED_HOLY_WATER) {
      return [
        "Ungadulu is trapped in a wall of fire.",
        "Gujuo told me I need pure water in a blessed golden vessel.",
        "I should make a golden bowl and have Gujuo bless it.",
      ];
    }
    if (stage >= STAGE_FOUND_ENTRANCE) {
      return ["I found the cave where Ungadulu is held.", "I should speak to him and find a way past the flames."];
    }
    if (stage >= STAGE_ACCEPTED) {
      return [
        "Gujuo asked me to free <col=800000>Ungadulu</col>.",
        "His cave is in the north west of the Kharazi Jungle,",
        "marked by three rocks and a palm.",
      ];
    }
    if (stage >= STAGE_SWUNG_BULLROARER) {
      return ["I met Gujuo of the Kharazi tribe.", "I should find out how to help his people."];
    }
    if (stage >= STAGE_GOT_BULLROARER) {
      return ["The jungle forester gave me a bullroarer.", "I should swing it inside the Kharazi Jungle to attract natives."];
    }
    if (stage >= STAGE_MAPPED) {
      return ["I completed the map of the Kharazi Jungle.", "I should show it to a jungle forester."];
    }
    if (stage >= STAGE_STARTED) {
      const bits = mapBits(player);
      return [
        "Radimus Erkle wants me to map the Kharazi Jungle",
        "and bring back a token from the Kharazi tribe.",
        "",
        `Eastern Kharazi Jungle - ${bits & 4 ? "mapped" : "not mapped"}`,
        `Middle Kharazi Jungle - ${bits & 2 ? "mapped" : "not mapped"}`,
        `Western Kharazi Jungle - ${bits & 1 ? "mapped" : "not mapped"}`,
      ];
    }
    return [
      "I can start this quest by speaking to <col=800000>Radimus Erkle</col>",
      "at the Legends' Guild north of Ardougne.",
      "",
      "I need 107 Quest Points, 50 in ten skills, and the",
      "following quests: Family Crest, Heroes' Quest,",
      "Shilo Village and Underground Pass.",
    ];
  }

  quest = registerQuest(api, {
    key: "legends_quest",
    name: "Legends' Quest",
    varpId: VARP_LEGENDS_QUEST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    // Keep persisted gameplay stages; publish the cache quest state, including its final reward phase.
    varpValue: stage => stage >= STAGE_COMPLETE ? 75 : stage,
    questPoints: 4,
    xpRewards: [],
    otherRewards: [
      "Access to the Legends' Guild",
      "30,000 XP in four skills of your choice",
    ],
    buildJournal,
    onReward: () => {},
  });

  api.persistAttribute(MAP_ATTRIBUTE);
  api.persistAttribute(BOWL_USES_ATTRIBUTE);
  api.persistAttribute(RUNES_ATTRIBUTE);
  api.persistAttribute(ROPE_ATTRIBUTE);
  api.persistAttribute(BRAVERY_ATTRIBUTE);
  api.persistAttribute(VIYELDI_ATTRIBUTE);
  api.persistAttribute(CRYSTALS_ATTRIBUTE);
  api.persistAttribute(SOAKED_ATTRIBUTE);
  api.persistAttribute(GEMS_ATTRIBUTE, 0);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("ladders:climb", handleLaddersClimb);
  api.onObjectRoute(routeTrialObject);
  api.onItemAction(handleItemAction);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onSpellOnObject(handleSpellOnObject);
  api.onGroundItemPickup(handleGroundItemPickup);
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("door:toggle", clickGuildEntrance);
  api.onNpcInteraction(handleNpcInteraction);
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
