/**
 * Garden of Tranquillity (members).
 *
 * The words come from the "Garden of Tranquillity" transcript page in
 * data/definitions/npc-dialogues.json; this plugin supplies the NPC variant
 * selector, the prose-condition answers, the gardener tasks, the statue/trolley
 * hauling, the Edgeville well ring recovery, the palace garden planting and the
 * completion.
 *
 * Stages (varbit 961 "garden_quest", varp 553 bits 0-5; `lookup-gameval varbit
 * garden` and the cache shortcut checker script 7856 that tests >= 60):
 *   0 not started, 10 sent to the Wise Old Man, 20 told to bring the Ring of
 *   Charos, 30 took the diplomacy test, 40 building the garden,
 *   50 garden finished, fetch King Roald, 60 complete. The stage values follow
 *   the RuneLite quest-helper step map (0/10/20/30/40/50) and the >= 60
 *   completion check in cache script 7856 (Varrock palace trellis shortcut).
 *
 * Sub-state lives in the cache's own varbits so the client renders the quest
 * correctly (all confirmed in `lookup-gameval varbit garden`):
 *   962 cutscene, 963 Saradomin statue, 964 king statue, 965 trolley cargo,
 *   966 ring in well, 967 Elstan, 968 Lyra, 969/970 Lyra onion patches,
 *   971 Kragen, 972/973 Kragen cabbage patches, 974/975 cabbage patches,
 *   976 Dantaera, 977 Althric, 979/980/981 red/white/pink rosebush,
 *   982 delphiniums, 983 snowdrops, 984/986 pink/yellow orchid pots,
 *   985 white tree, 987 vine, 988 Bernald (the vines object's own transform).
 * Patch varbits: 0-3 unplanted, 4 planted, 7 fully grown (white tree 8); the
 * gameval transform tables for objects 9165/9174/9175/9176/9197/9198/9209/9223/
 * 9232 confirm the mapping.
 *
 * Rewards per the wiki/transcript completion step (SqRZd7): 2 Quest Points,
 * 5,000 Farming XP, the activated Ring of Charos, an acorn, an apple tree seed
 * and 5 guam seeds (the wiki also lists a compost potion(4), granted too).
 *
 * Recorded behaviour (the revision 243 recording GardenOfTraquility; facts and ticks in
 * docs/quests/garden-of-tranquillity/README.md) lives in the units under ../garden/:
 * Quiz (the shuffled diplomacy test, six of seven right passes), List, Patches
 * (the palace patches on Farming's clock), Statues (load, Push/Pull/Big-push,
 * the fade over the Lum or Falador's gate, Place, the Wiki's five-minute
 * recapture; a logout resets a haul, or finishes a Place under way), Well, Cures, and the Falador and Finale
 * cutscenes.
 *
 * Gaps/approximations:
 * - The five pay-gardeners (Elstan, Lyra, Kragen, Dantaera, Alain) are claimed
 *   at Talk-to once the garden phase starts, because Services.Farming owns
 *   their Talk-to for its protect menu; their Pay/Trade options still reach the
 *   farming service. Before stage 40 the hook falls through to it.
 * - Elstan/Lyra/Dantaera/Alain have no standard transcript page (their index
 *   pages carry no variants), so before the garden phase they play their
 *   quest first-talk variant with the "not wearing the ring" answer instead of
 *   the unnamed generic gardener dialogue.
 * - Elstan/Lyra/Kragen query Farming's actual grown patches and remember a
 *   successful harvest. Configured farming growth rates therefore apply to
 *   their requests too; elapsed wall-clock time alone never proves growth.
 * - The Wiki's "teleporting away after using the trolley can reset your
 *   progress" isn't modelled: only the recapture and a logout reset a haul.
 * - Locs' ops aren't hidden during the cutscenes (no server packet, #590).
 *
 * Source: OSRS Wiki (Garden of Tranquillity, Quick guide, Transcript:Garden of
 * Tranquillity); stage values from RuneLite quest-helper and cache script 7856;
 * ids from the cache gamevals.
 */
const Gardeners = require("../../skills/farming/Gardeners.Farming.js");

module.exports = function registerGardenOfTranquillityQuest(api) {
  const {
    Animation,
    Bank,
    ChatType,
    CountdownTask,
    DialogueChainBuilder,
    Equipment,
    Item,
    ItemIdentifiers,
    ItemStatementDialogue,
    Location,
    MapObjects,
    NpcIdentifiers,
    ObjectIdentifiers,
    RegionManager,
    Skill,
    Task,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, loadTranscripts, questStartMessage } = require("../QuestRuntime");
  const createQuiz = require("../garden/Quiz.GardenOfTranquillity");
  const createList = require("../garden/List.GardenOfTranquillity");
  const createPatches = require("../garden/Patches.GardenOfTranquillity");
  const createStatues = require("../garden/Statues.GardenOfTranquillity");
  const { gone } = require("../../world/ScopedTalks");
  const createWell = require("../garden/Well.GardenOfTranquillity");
  const createCures = require("../garden/Cures.GardenOfTranquillity");
  const createFaladorScene = require("../garden/Falador.GardenOfTranquillity");
  const createFinaleScene = require("../garden/Finale.GardenOfTranquillity");

  // ==========================================================================
  // Ids
  // ==========================================================================

  const PAGE = "Garden of Tranquillity";
  const talks = require("../garden/Talk.GardenOfTranquillity")(api, PAGE);

  const VARP_GARDEN = 553;
  const VARBIT_GARDEN_QUEST = 961; // "garden_quest", varp 553 bits 0-5

  const STAGE_SENT_TO_WOM = 10;
  const STAGE_RING_WANTED = 20;
  const STAGE_TEST_TAKEN = 30;
  const STAGE_BUILDING = 40;
  const STAGE_FETCH_ROALD = 50;
  const STAGE_COMPLETE = 60;

  const VARBIT_SARADOMIN_STATUE = 963;
  const VARBIT_KING_STATUE = 964;
  const VARBIT_TROLLEY = 965;
  const VARBIT_RING_IN_WELL = 966;
  const VARBIT_CUTSCENE_SEEN = 962; // garden_cutscene_billybob
  const VARBIT_ELSTAN = 967;
  const VARBIT_LYRA = 968;
  const VARBIT_ONION_PATCH_7 = 969; // garden_patch_7_varbit, by the allotments' own numbers (farming_veg_patch_7)
  const VARBIT_ONION_PATCH_8 = 970;
  const VARBIT_KRAGEN = 971;
  const VARBIT_CABBAGE_PATCH_5 = 974;
  const VARBIT_CABBAGE_PATCH_6 = 975;
  const VARBIT_DANTAERA = 976;
  const VARBIT_ALTHRIC = 977;
  const VARBIT_ROSE_RED = 979;
  const VARBIT_ROSE_WHITE = 980;
  const VARBIT_ROSE_PINK = 981;
  const VARBIT_DELPHINIUM = 982;
  const VARBIT_SNOWDROP = 983;
  const VARBIT_ORCHID_PINK = 984;
  const VARBIT_WHITE_TREE = 985;
  const VARBIT_ORCHID_YELLOW = 986;
  const VARBIT_VINE = 987;
  const VARBIT_BERNALD = 988;

  // NPCs (NpcIdentifiers unless the id only exists as a QuestRuntime page).
  const ELLAMARIA_NPC_IDS = new Set([
    NpcIdentifiers.QUEEN_ELLAMARIA, // 1390
    NpcIdentifiers.QUEEN_ELLAMARIA_2, // 11025
  ]);
  const WISE_OLD_MAN_NPC_IDS = new Set([
    NpcIdentifiers.WISE_OLD_MAN, // 2108
    NpcIdentifiers.WISE_OLD_MAN_2, // 2110
    NpcIdentifiers.WISE_OLD_MAN_3, // 2111
    NpcIdentifiers.WISE_OLD_MAN_4, // 2112
    NpcIdentifiers.WISE_OLD_MAN_5, // 2113
    NpcIdentifiers.WISE_OLD_MAN_7, // 4306
    NpcIdentifiers.WISE_OLD_MAN_8, // 4307
    NpcIdentifiers.WISE_OLD_MAN_9, // 8052
    NpcIdentifiers.WISE_OLD_MAN_10, // 8154
    NpcIdentifiers.WISE_OLD_MAN_11, // 8162
    NpcIdentifiers.WISE_OLD_MAN_12, // 8170
    NpcIdentifiers.WISE_OLD_MAN_13, // 8407
    NpcIdentifiers.WISE_OLD_MAN_14, // 8409
    NpcIdentifiers.WISE_YOUNG_MAN, // 8410, shares the page
  ]);
  const KING_ROALD_NPC_IDS = new Set([
    NpcIdentifiers.KING_ROALD, // 1399
    NpcIdentifiers.KING_ROALD_3, // 5215 (the spawned Varrock king)
    NpcIdentifiers.KING_ROALD_5, // 8042
    NpcIdentifiers.KING_ROALD_6, // 11019
    NpcIdentifiers.KING_ROALD_7, // 12621
  ]);
  const BERNALD_NPC_ID = NpcIdentifiers.BERNALD; // 1389
  const BROTHER_ALTHRIC_NPC_ID = NpcIdentifiers.BROTHER_ALTHRIC; // 1397
  const ELSTAN_NPC_ID = NpcIdentifiers.ELSTAN; // 2663
  const DANTAERA_NPC_ID = NpcIdentifiers.DANTAERA; // 2664
  const KRAGEN_NPC_ID = NpcIdentifiers.KRAGEN; // 2665
  const LYRA_NPC_ID = NpcIdentifiers.LYRA; // 2666
  const ALAIN_NPC_ID = NpcIdentifiers.ALAIN; // 2678
  const GARDENER_NPC_IDS = new Set([
    ELSTAN_NPC_ID,
    DANTAERA_NPC_ID,
    KRAGEN_NPC_ID,
    LYRA_NPC_ID,
    ALAIN_NPC_ID,
  ]);
  const CUTSCENE_NPC_ID = NpcIdentifiers.BILLY_A_GUARD_OF_FALADOR; // 1395, chathead for the guard cutscene

  const TROLLEY_CONTENT_IDS = new Set([
    NpcIdentifiers.TROLLEY, // 1391, saradomin cargo
    NpcIdentifiers.TROLLEY_2, // 1392, king cargo
    NpcIdentifiers.TROLLEY_3, // 1393, empty
  ]);
  // 1394 "garden_trolley" multi-NPC (lookup-gameval npc trolley): varbit 965
  // picks 1393 empty / 1391 saradomin / 1392 king. No generated identifier.
  const GARDEN_TROLLEY_MULTI_NPC = 1394;

  // Objects. The placed base ids have no cache names (they are multi-locs), so
  // they have no generated constants; each was confirmed with
  // `lookup-gameval loc garden` and `dump:loc` (placements below).
  const DELPHINIUM_PATCH = 9165; // garden_delphinium_patch, varbit 982, 3225-3227,3474-3478
  const ROSE_PATCH_WHITE = 9174; // garden_rosebush_patch_white, varbit 980, 3232-3233,3471-3472
  const ROSE_PATCH_RED = 9175; // 3229-3230,3471-3472
  const ROSE_PATCH_PINK = 9176; // 3226-3227,3471-3472
  const ORCHID_POT_PINK = 9197; // garden_orchid_pink_patch, varbit 984, 3229,3486
  const ORCHID_POT_YELLOW = 9198; // garden_orchid_yellow_patch, varbit 986, 3231,3486
  const PATCH_WHITE_TREE = 9209; // garden_white_tree_patch, varbit 985, 3x3 at 3229,3474
  const PATCH_SNOWDROP = 9223; // garden_snowdrop_patch, varbit 983, 3232-3233,3479-3484
  const PATCH_VINE = 9232; // garden_vine_patch, varbit 987, 3227,3480-3488
  const FALADOR_STATUE = 9250; // garden_saradomin_statue, varbit 963, 2965,3381
  const LUMBRIDGE_STATUE = 9251; // garden_lumbridge_statue, varbit 964, 3231,3217
  const LUMBRIDGE_QUEEN_STATUE = 9292; // "Statue", 3231,3220: the transcript's "that looks like a QUEEN" (7rSFk_)
  const GARDEN_KING_STATUE = 9252; // garden_king_statue_multi, varbit 964, 3233,3487
  const GARDEN_SARADOMIN_STATUE = 9253; // garden_saradomin_statue_multi, varbit 963, 2x1 at 3229,3479
  const BURTHORPE_VINES = 9254; // garden_burthorpe_vines, varbit 988, 2913-2915,3534
  const EDGEVILLE_WELL = ObjectIdentifiers.WELL_2; // 884 at 3084,3502
  const ROSES_RED = ObjectIdentifiers.ROSES_3; // 9260 "Roses" Take-seed, 3048,3503-3506
  const ROSES_PINK = ObjectIdentifiers.ROSES_4; // 9261, 3050-3053,3506
  const ROSES_WHITE = ObjectIdentifiers.ROSES_5; // 9262, 3055,3503-3506
  const ICE_MOUNTAIN_WHITE_TREE = ObjectIdentifiers.WHITE_TREE; // 9263, 3007,3497

  // Items.
  const LIST = ItemIdentifiers.LIST; // 6479
  const TROLLEY = ItemIdentifiers.TROLLEY; // 6478
  const RING_OF_CHAROS = ItemIdentifiers.RING_OF_CHAROS; // 4202
  const RING_OF_CHAROS_A = ItemIdentifiers.RING_OF_CHAROS_A_; // 6465
  const PLANT_CURE = ItemIdentifiers.PLANT_CURE; // 6036
  const STRONG_PLANT_CURE = ItemIdentifiers.PLANT_CURE_3; // 6468
  const RUNE_ESSENCE = ItemIdentifiers.RUNE_ESSENCE; // 1436
  const PURE_ESSENCE = ItemIdentifiers.PURE_ESSENCE; // 7936
  const RUNE_SHARDS = ItemIdentifiers.RUNE_SHARDS; // 6466
  const RUNE_DUST = ItemIdentifiers.RUNE_DUST; // 6467
  const PESTLE_AND_MORTAR = ItemIdentifiers.PESTLE_AND_MORTAR; // 233
  const HAMMER = ItemIdentifiers.HAMMER; // 2347
  const SECATEURS = ItemIdentifiers.SECATEURS; // 5329
  const MAGIC_SECATEURS = ItemIdentifiers.MAGIC_SECATEURS; // 7409
  const MARIGOLD_SEED = ItemIdentifiers.MARIGOLD_SEED; // 5096
  const MARIGOLDS = ItemIdentifiers.MARIGOLDS; // 6010
  const ONION_SEED = ItemIdentifiers.ONION_SEED; // 5319
  const CABBAGE_SEED = ItemIdentifiers.CABBAGE_SEED; // 5324
  const DELPHINIUM_SEED = ItemIdentifiers.DELPHINIUM_SEED; // 6457
  const SNOWDROP_SEED = ItemIdentifiers.SNOWDROP_SEED; // 6460
  const ORCHID_PINK_SEED = ItemIdentifiers.ORCHID_SEED; // 6458
  const ORCHID_YELLOW_SEED = ItemIdentifiers.ORCHID_SEED_2; // 6459
  const ROSE_WHITE_SEED = ItemIdentifiers.WHITE_ROSE_SEED; // 6453
  const ROSE_RED_SEED = ItemIdentifiers.RED_ROSE_SEED; // 6454
  const ROSE_PINK_SEED = ItemIdentifiers.PINK_ROSE_SEED; // 6455
  const VINE_SEED = ItemIdentifiers.VINE_SEED; // 6456
  const WHITE_TREE_SHOOT = ItemIdentifiers.WHITE_TREE_SHOOT; // 6461
  const WHITE_TREE_SHOOT_POTTED = ItemIdentifiers.WHITE_TREE_SHOOT_2; // 6462
  const WHITE_TREE_SHOOT_WATERED = ItemIdentifiers.WHITE_TREE_SHOOT_W_; // 6463
  const WHITE_TREE_SAPLING = ItemIdentifiers.WHITE_TREE_SAPLING; // 6464
  const WHITE_TREE_FRUIT = ItemIdentifiers.WHITE_TREE_FRUIT; // 6469
  const FILLED_PLANT_POT = ItemIdentifiers.FILLED_PLANT_POT; // 5354
  const BUCKET = ItemIdentifiers.BUCKET; // 1925
  const FISHING_ROD = ItemIdentifiers.FISHING_ROD; // 307
  const FLY_FISHING_ROD = ItemIdentifiers.FLY_FISHING_ROD; // 309
  const OILY_FISHING_ROD = ItemIdentifiers.OILY_FISHING_ROD; // 1585
  const ACORN = ItemIdentifiers.ACORN; // 5312
  const APPLE_TREE_SEED = ItemIdentifiers.APPLE_TREE_SEED; // 5283
  const GUAM_SEED = ItemIdentifiers.GUAM_SEED; // 5291
  const COMPOST_POTION_4 = ItemIdentifiers.COMPOST_POTION_4_; // 6470

  const COMPOSTS = new Set([
    ItemIdentifiers.COMPOST, // 6032
    ItemIdentifiers.SUPERCOMPOST, // 6034
    ItemIdentifiers.ULTRACOMPOST, // 21483
  ]);
  const WATERING_CANS = new Set([
    ItemIdentifiers.WATERING_CAN, // 5331
    ItemIdentifiers.WATERING_CAN_2, // 5332
    ItemIdentifiers.WATERING_CAN_1_, // 5333
    ItemIdentifiers.WATERING_CAN_2_, // 5334
    ItemIdentifiers.WATERING_CAN_3_, // 5335
    ItemIdentifiers.WATERING_CAN_4_, // 5336
    ItemIdentifiers.WATERING_CAN_5_, // 5337
    ItemIdentifiers.WATERING_CAN_6_, // 5338
    ItemIdentifiers.WATERING_CAN_7_, // 5339
    ItemIdentifiers.WATERING_CAN_8_, // 5340
    ItemIdentifiers.GRICOLLERS_CAN, // 13353 (farming:use-water refuses it when dry)
  ]);
  const FISHING_RODS = new Set([FISHING_ROD, FLY_FISHING_ROD]);
  const SECATEURS_ITEMS = new Set([SECATEURS, MAGIC_SECATEURS]);
  const WHITE_TREE_SHOOT_ITEMS = new Set([
    WHITE_TREE_SHOOT,
    WHITE_TREE_SHOOT_POTTED,
    WHITE_TREE_SHOOT_WATERED,
    WHITE_TREE_SAPLING,
  ]);

  // ==========================================================================
  // Timing
  // ==========================================================================

  /** Post-quest the white tree holds four fruits and grows one more every five minutes. */
  const WHITE_TREE_GROWN = 8;
  const WHITE_TREE_MAX_FRUIT = 4;
  const PICK_SEQ = 2280; // picking_high
  const PICK_SOUND = 2437; // farming_pick
  const PICK_DELAY = 2;
  /** The server's 600 ms tick: five minutes is 500 ticks. */
  const TICK_MS = 600;
  const WHITE_TREE_FRUIT_TIMER = "wt"; // saves from before: when the fruit last changed, the next due 5 minutes on
  const WHITE_TREE_FRUIT_DUE = "wtd"; // the growth tick the next fruit comes on
  const WHITE_TREE_FRUIT_AREA = { x1: 3228, y1: 3473, x2: 3230, y2: 3475 };
  // Gardener crop readiness comes from Farming snapshots, not fixed growth timers.
  const SAPLING_GROWTH_MS = 5 * 60 * 1000; // potted, watered shoot -> sapling

  // ==========================================================================
  // The nine palace garden patches
  // ==========================================================================

  const GARDEN_PATCHES = [
    { key: "delphinium", varbit: VARBIT_DELPHINIUM, objectId: DELPHINIUM_PATCH, seed: DELPHINIUM_SEED, grown: 7, label: "delphiniums",
      tiles: [[3225, 3475], [3225, 3476], [3225, 3477], [3225, 3478], [3226, 3475], [3226, 3476], [3226, 3477], [3226, 3478], [3227, 3474], [3227, 3475], [3227, 3476]] },
    { key: "snowdrop", varbit: VARBIT_SNOWDROP, objectId: PATCH_SNOWDROP, seed: SNOWDROP_SEED, grown: 7, label: "snowdrops",
      tiles: [[3232, 3479], [3232, 3480], [3232, 3481], [3232, 3482], [3232, 3483], [3232, 3484], [3233, 3479], [3233, 3480], [3233, 3481], [3233, 3482], [3233, 3483], [3233, 3484]] },
    // Rose patches rake and plant like the rest (3 -> 4, RSProx GardenOfTraquility ticks 6126-6183); picking the
    // Edgeville seeds sets nothing. Saves from before kept a rose at 4 for the picked seeds (`legacyRose`).
    { key: "white_rose", varbit: VARBIT_ROSE_WHITE, objectId: ROSE_PATCH_WHITE, seed: ROSE_WHITE_SEED, legacyRose: true, grown: 7, label: "the white rosebush",
      tiles: [[3232, 3471], [3232, 3472], [3233, 3471], [3233, 3472]] },
    { key: "red_rose", varbit: VARBIT_ROSE_RED, objectId: ROSE_PATCH_RED, seed: ROSE_RED_SEED, legacyRose: true, grown: 7, label: "the red rosebush",
      tiles: [[3229, 3471], [3229, 3472], [3230, 3471], [3230, 3472]] },
    { key: "pink_rose", varbit: VARBIT_ROSE_PINK, objectId: ROSE_PATCH_PINK, seed: ROSE_PINK_SEED, legacyRose: true, grown: 7, label: "the pink rosebush",
      tiles: [[3226, 3471], [3226, 3472], [3227, 3471], [3227, 3472]] },
    { key: "pink_orchid", varbit: VARBIT_ORCHID_PINK, objectId: ORCHID_POT_PINK, seed: ORCHID_PINK_SEED, grown: 7, label: "the pink orchids",
      tiles: [[3229, 3486]] },
    { key: "yellow_orchid", varbit: VARBIT_ORCHID_YELLOW, objectId: ORCHID_POT_YELLOW, seed: ORCHID_YELLOW_SEED, grown: 7, label: "the yellow orchids",
      tiles: [[3231, 3486]] },
    { key: "white_tree", varbit: VARBIT_WHITE_TREE, objectId: PATCH_WHITE_TREE, seed: WHITE_TREE_SAPLING, grown: 8, label: "the white tree",
      tiles: [[3229, 3474]] },
    { key: "vine", varbit: VARBIT_VINE, objectId: PATCH_VINE, seed: VINE_SEED, grown: 7, label: "the Burthorpe vine",
      tiles: [[3227, 3480], [3227, 3481], [3227, 3482], [3227, 3483], [3227, 3484], [3227, 3485], [3227, 3486], [3227, 3487], [3227, 3488]] },
  ];
  const GARDEN_PATCH_BY_OBJECT = new Map(
    GARDEN_PATCHES.map((patch) => [patch.objectId, patch])
  );

  const BURTHORPE_VINE_TILES = [[2913, 3534], [2914, 3534], [2915, 3534]];
  const BURTHORPE_VINE_AREA = { x1: 2911, y1: 3532, x2: 2917, y2: 3536 };

  // The three "real" Farming patches the gardeners ask the player to use.
  const ELSTAN_PATCH_AREA = { x1: 3046, y1: 3302, x2: 3062, y2: 3316 };
  // Both allotments of each, by the corner they are placed on: the southern onions stand at y 3521, the southern cabbages at 3370.
  const LYRA_PATCH_AREA = { x1: 3595, y1: 3521, x2: 3609, y2: 3537 };
  const KRAGEN_PATCH_AREA = { x1: 2661, y1: 3370, x2: 2677, y2: 3385 };
  const EDGEVILLE_WELL_AREA = { x1: 3081, y1: 3499, x2: 3089, y2: 3507 };

  // Statue sites and destinations (source tiles and the garden plinths from
  // `dump:loc`; the trolley stops next to its plinth).
  const STATUE_SARADOMIN = {
    varbit: VARBIT_SARADOMIN_STATUE,
    sourceObject: FALADOR_STATUE,
    objectTile: { x: 2965, y: 3381 },
    source: { x: 2965, y: 3382 },
    plinthObject: GARDEN_SARADOMIN_STATUE,
    plinth: { x: 3229, y: 3479, width: 2 }, // 2x1 (dump:loc 9253)
    stop: { x: 3229, y: 3480 },
  };
  const STATUE_KING = {
    varbit: VARBIT_KING_STATUE,
    sourceObject: LUMBRIDGE_STATUE,
    objectTile: { x: 3231, y: 3217 },
    source: { x: 3231, y: 3218 },
    plinthObject: GARDEN_KING_STATUE,
    plinth: { x: 3233, y: 3487 },
    stop: { x: 3233, y: 3488 },
    useVariant: "pushing-the-statues-lumbridge-king",
  };
  const STATUE_BY_VARBIT = new Map([
    [1, STATUE_SARADOMIN],
    [2, STATUE_KING],
  ]);

  // ==========================================================================
  // Condition step ids (every prose condition on the page, so an unanswered one
  // defaults to false rather than playing its branch)
  // ==========================================================================

  const GARDEN_CONDITION_IDS = new Set([
    "gtIDel", "gtISnw", "gtIVin", "gtITre", "gtIRsP", "gtIRsR", "gtIRsW", "L1i0Z2", "LrmNsG",
    "-GHnLE", "-McVRu", "-O8CtU", "-T8hZe", "-_9mwd", "0NoXjB", "15eFr0", "1Jm_e8",
    "2SAIrr", "2bZE3g", "5m3Bor", "6Ke5IK", "6vva1d", "747GEi", "7BOj2X", "7O53gr",
    "7rSFk_", "82BstK", "8f8ovQ", "96Yxsb", "9jX7Nq", "A1V4Dc", "C2l964", "CEvbLN",
    "CLXY_i", "Ce3SnJ", "8BRNc0", "ED_1a4", "EF1-2N", "EjzGhc", "FE6n_t", "FGN0NU",
    "Fp6Zr0", "GtAu9-", "H6HCCk", "HAhsGB", "HEQTi0", "Heut9r", "HszfnZ", "INprox",
    "IZc3nv", "IdCT0T", "IvLJx8", "JNe-bm", "Jif1m0", "KSSVCU", "KfmZlX", "Ks4RFG",
    "Ks_-Uj", "L-9bWw", "L4AcaY", "MjQth1", "N0eqXG", "hncNtW", "NiHZvK", "Nj1EU9",
    "P5LnAu", "PBebcs", "PIfUWk", "PJG3SE", "PZVJvu", "PaXKoM", "Pex-hM", "Pgl-Rj",
    "Q2yvmr", "QM3nkf", "QQDbw9", "QbWR-k", "XwTZSa", "RV6jQC", "RlKECi", "RnF8Ar",
    "RoQujd", "S5Y6LF", "Sgr3kt", "T738F6", "TJBXD4", "UM_i91", "UWWBxf",
    "UjG13q", "UowjWN", "UvOYOt", "VfXvC_", "VsX4SB", "VzVPy7", "XHGLQ6", "XQepny",
    "XWelxT", "XaqLma", "Sge5aQ", "YRgczq", "Yi1jJz", "ZluqZI", "ZxgaO8", "ZyMUXw",
    "_lru_g", "aNbCRo", "biSWEe", "ciLJzE", "cjBRaq", "clXIIc", "coo4GB", "cvWn-w",
    "dnJymy", "dz2FuV", "e1a52L", "ewZkGk", "fPLMDi", "fmSO5r", "fuPeOB", "gdOmTD",
    "wx_3LL", "ie_X6K", "ixshUo", "4pRyBG", "l-NaJG", "lMEGU5", "lPU8xm", "lroBLx",
    "mALSSB", "mdKMdt", "n0vCAB", "7RruxQ", "s1WMt6", "p6_fVN", "KZliZs", "pg3jbd",
    "poFE0R", "r7-V0a", "rPj9J0", "rR0Uxm", "sXknco", "tr8vQ5", "uBaVsz",
    "uIAHcH", "ubdQWM", "IgOElB", "vIsD1i", "vKsv44", "vNPoP6", "w5P_6n", "wUCFpU", "wakmKJ",
    "xkbmtS", "xx4rzY", "xxLtip", "y15w5H", "yb-ee9", "ykJrJ-", "zPDfLG", "zxpkbw",
  ]);

  // Wiki annotations that should not surface in game.
  const SILENT_ACTION_IDS = new Set(["SOKMDa", "ASuVin"]);
  const SHOOT_CUT_STEP = "VrMQkw";
  const SHOOT_CUT_SEQ = 2570; // garden_cut_shoot
  const SHOOT_CUT_SOUND = 2440; // farming_prune
  const SHOOT_CUT_TICKS = 4;
  /** The diplomacy test: the action before the questions opens the quiz interface; the seven question messages stay silent. */
  const TEST_STEP_ID = "O-3q6x";
  const TEST_QUESTION_IDS = new Set(["zEAosK", "c5NiR_", "CACnaY", "mgBrN7", "J_FIik", "k6bbrY", "vHnass"]);
  /** The Wise Old Man's activation box: wearing the ring, or holding it. */
  const ACTIVATION_MESSAGE_IDS = new Set(["6vLrcE", "vOan_E"]);
  /** The gardeners' "... gives you some ... seeds." message steps -> the seed their item box shows. */
  const HANDOVER_BOXES = new Map([
    ["Raq_4r", DELPHINIUM_SEED], ["3FmHZQ", DELPHINIUM_SEED],
    ["IAsiew", ORCHID_PINK_SEED], ["hhLm4y", ORCHID_PINK_SEED],
    ["r0mWtP", SNOWDROP_SEED], ["wLOu67", SNOWDROP_SEED],
    ["v8VvTZ", VINE_SEED], ["gf5dNV", VINE_SEED],
  ]);
  const RETAKE_LINE = "Well, if you think it will do any good ... here goes then-";
  const WISE_OLD_MAN_VARIANT = "talking-to-the-wise-old-man";
  const RING_STORY_LINE = "Charos rose to power under the rule of Lord Drakan";
  // Heads on the recorded gardener routes. Use a line prefix so leaving and
  // re-entering a menu cannot advance an expression counter.
  const QUESTION = 554, HAPPY = 567, PLEASED = 569, SURPRISED = 574;
  const NEUTRAL = 588, THOUGHTFUL = 590, SAD = 612, TEARFUL = 613, ANGRY = 614, FURIOUS = 617;
  const CALM = 589, NEAR_TEARS = 598, DEFAULT_EXPRESSION = 591, DISTRESSED = 596;
  const ASK_VERDICT = 555, EVIL = 592, CONGRATULATIONS = 568;

  // ==========================================================================
  // Persisted state
  // ==========================================================================

  const STATE_ATTRIBUTE = "quest.garden_of_tranquillity.state";
  const stateCache = new WeakMap();
  const interaction = new WeakMap();
  const trolleys = new WeakMap();

  const jsonObject = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

  function stateOf(player) {
    let state = stateCache.get(player);
    if (state) return state;
    let parsed;
    try {
      parsed = jsonObject(JSON.parse(player.getAttribute(STATE_ATTRIBUTE) || "{}"));
    } catch {
      parsed = {};
    }
    state = { v: jsonObject(parsed.v), t: jsonObject(parsed.t), f: jsonObject(parsed.f) };
    stateCache.set(player, state);
    return state;
  }

  function saveState(player) {
    player.setAttribute(STATE_ATTRIBUTE, JSON.stringify(stateOf(player)));
  }

  function vget(player, varbit) {
    return Number(stateOf(player).v[varbit]) | 0;
  }

  function vset(player, varbit, value) {
    stateOf(player).v[varbit] = value | 0;
    saveState(player);
    player.getPacketSender().sendVarbit(varbit, value | 0);
  }

  function flag(player, key) {
    return stateOf(player).f[key] === true;
  }

  function setFlag(player, key, value) {
    stateOf(player).f[key] = value === true;
    saveState(player);
  }

  function timerOf(player, key) {
    return Number(stateOf(player).t[key]) || 0;
  }

  function setTimer(player, key, value) {
    stateOf(player).t[key] = value;
    saveState(player);
  }

  function elapsedSince(player, key, ms) {
    const at = timerOf(player, key);
    return at > 0 && Date.now() - at >= ms;
  }

  function patchTimer(player, objectId) {
    const gp = stateOf(player).t.gp;
    return (gp && Number(gp[objectId])) || 0;
  }

  function setPatchTimer(player, objectId, value) {
    const state = stateOf(player);
    state.t.gp = jsonObject(state.t.gp);
    state.t.gp[objectId] = value;
    saveState(player);
  }

  function ctxOf(player) {
    return interaction.get(player) || {};
  }

  function setCtx(player, ctx) {
    interaction.set(player, ctx);
  }

  // ==========================================================================
  // Small helpers
  // ==========================================================================

  let quest;
  let quiz;
  // A saved result is never authority to enchant a ring. Only this live verdict can do it.
  const passed = new WeakMap();
  let patches;
  let statues;
  let well;
  let cures;
  let falador;
  let finale;

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;
  /**
   * A gardener's seeds are lost: neither carried nor banked (a bank placeholder is not the seeds), nor in their palace
   * patch. The Wiki asks for lost seeds of Elstan and Lyra, and of Bernald's in "their inventory or bank".
   */
  const seedsLost = (player, seed, varbit) => !Bank.owns(player, seed) && vget(player, varbit) < 4;
  /** The kinds of Lyra's orchid seeds the player lacks; each takes a space of its own. */
  const orchidSeedsLacking = (player) => [[ORCHID_PINK_SEED, VARBIT_ORCHID_PINK], [ORCHID_YELLOW_SEED, VARBIT_ORCHID_YELLOW]]
    .filter(([seed, varbit]) => seedsLost(player, seed, varbit)).map(([seed]) => seed);
  const roomForOrchidSeeds = (player) => player.getInventory().getFreeSlots() >= orchidSeedsLacking(player).length;

  // Missing entries are the initial state. Never coerce a malformed saved value
  // into permission to consume an item or award a quest object.
  function gardenStep(player, id, max) {
    const values = stateOf(player).v;
    const saved = Object.hasOwn(values, id) ? values[id] : 0;
    const value = typeof saved === "string" && /^\d+$/.test(saved) ? Number(saved) : saved;
    return Number.isInteger(value) && value >= 0 && value <= max ? value : undefined;
  }

  const BUSY_VARBIT = 12393;
  const attempts = new WeakMap();
  const holds = new Map();
  let shutdown = 0;

  function cancelAttempt({ player }) {
    holds.get(player)?.();
    attempts.delete(player);
  }

  function closeAttempt({ player, packet }) {
    if (packet.type === "interface_close") cancelAttempt({ player });
  }

  function stopAttempts() {
    shutdown++;
    for (const release of holds.values()) release();
  }

  // Keep the exact non-stackable object used, even when another of the same
  // kind is put back in the slot before the result.
  function beginAttempt(player, slot, id, delay, removed = () => false, onLoss) {
    cancelAttempt({ player });
    const item = player.getInventory().getItems()[slot];
    const current = stage(player);
    if (!item || item.getId() !== id || item.getAmount() !== 1
      || ![STAGE_BUILDING, STAGE_FETCH_ROALD, STAGE_COMPLETE].includes(current)) return;
    const tile = player.getLocation().clone(), sender = player.getPacketSender();
    const serial = player.getTeleportSerial(), starts = player.getTeleportStarts();
    const modals = player.getInterfaceOpens(), opens = sender.getInterruptibleInterfaceOpens();
    let busy = sender.getBusyWrites();
    const map = sender.getMinimapStateWrites();
    const movement = player.getMovementQueue(), epoch = shutdown;
    const forced = player.getForceMovementGeneration?.();
    if (movement.isMovementBlocked() || sender.getVarbit(BUSY_VARBIT)) return;
    let blocks = movement.getBlockMovementGeneration();
    const valid = () => attempts.get(player) === valid && epoch === shutdown
      && !player.isLeavingWorld?.() && player.getForceMovementGeneration?.() === forced
      && !gone(player) && !player.isLoggingOut() && !api.core.World.getRemovePlayerQueue().includes(player) && stage(player) === current
      && tile.equals(player.getLocation()) && player.getTeleportSerial() === serial && player.getTeleportStarts() === starts
      && player.getInterfaceOpens() === modals && sender.getInterruptibleInterfaceOpens() === opens
      && !sender.hasInputPrompt() && sender.getBusyWrites() === busy && sender.getMinimapStateWrites() === map
      && player.getMovementQueue().getBlockMovementGeneration() === blocks
      && (removed() || (player.getInventory().getItems()[slot] === item && item.getId() === id && item.getAmount() === 1));
    attempts.set(player, valid);
    if (!valid()) {
      attempts.delete(player);
      return;
    }
    movement.setBlockMovement(true);
    blocks = movement.getBlockMovementGeneration();
    let claimed = false;
    function release(completed = false) {
      if (holds.get(player) !== release) return;
      holds.delete(player);
      if (movement.getBlockMovementGeneration() === blocks) {
        movement.setBlockMovement(false);
        blocks = movement.getBlockMovementGeneration();
      }
      if (claimed && sender.getBusyWrites() === busy) {
        sender.sendVarbit(BUSY_VARBIT, 0);
        busy = sender.getBusyWrites();
      }
      if (!completed && attempts.get(player) === valid) {
        attempts.delete(player);
        onLoss?.();
      }
    }
    holds.set(player, release);
    // A lost hold cannot become valid again when the interrupt ends.
    for (let tick = 1; tick <= delay; tick++) {
      TaskManager.submit(new CountdownTask(player, tick, () => {
        if (holds.get(player) !== release) return;
        if (!valid()) return release();
        if (tick === 1) {
          sender.sendVarbit(BUSY_VARBIT, 1);
          busy = sender.getBusyWrites();
          claimed = true;
        }
        if (tick === delay) release(true);
      }));
    }
    return valid;
  }

  function stage(player) {
    return quest.getStage(player);
  }

  function inArea(location, area) {
    return location && location.x >= area.x1 && location.x <= area.x2 &&
      location.y >= area.y1 && location.y <= area.y2;
  }

  function wearing(player, itemId) {
    return player.getEquipment().get(Equipment.RING_SLOT)?.getId?.() === itemId;
  }

  function hasAnyCharos(player, { wore, inventory, bank }) {
    if (wore && (wearing(player, RING_OF_CHAROS) || wearing(player, RING_OF_CHAROS_A))) return true;
    if (inventory && (held(player, RING_OF_CHAROS) || held(player, RING_OF_CHAROS_A))) return true;
    if (bank) {
      for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
        if (tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
        const container = player.getBank(tab);
        if (container?.getAmount?.(RING_OF_CHAROS) > 0 || container?.getAmount?.(RING_OF_CHAROS_A) > 0) return true;
      }
    }
    return false;
  }

  function hasRingEquippedOrHeld(player) {
    return hasAnyCharos(player, { wore: true, inventory: true, bank: false });
  }

  function hasCharosAnywhere(player) {
    return hasAnyCharos(player, { wore: true, inventory: true, bank: true });
  }

  function wearingCharosA(player) {
    return wearing(player, RING_OF_CHAROS_A);
  }

  function meetRequirements(player) {
    if (player.getSkillManager().getMaxLevel(Skill.FARMING) < 25) return false;
    const request = { player, key: "creature_of_fenkenstrain", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function activateRing(player) {
    const equipment = player.getEquipment();
    const equipped = equipment.get(Equipment.RING_SLOT);
    if (equipped?.getId?.() === RING_OF_CHAROS) {
      equipment.setItem(Equipment.RING_SLOT, new Item(RING_OF_CHAROS_A, 1));
      return;
    }
    if (equipped?.getId?.() === RING_OF_CHAROS_A) return;
    if (held(player, RING_OF_CHAROS)) {
      player.getInventory().deleteNumber(RING_OF_CHAROS, 1);
      player.getInventory().adds(RING_OF_CHAROS_A, 1);
      return;
    }
    if (held(player, RING_OF_CHAROS_A)) return;
    for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
      if (tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
      const bank = player.getBank(tab);
      if (bank?.getAmount?.(RING_OF_CHAROS) > 0) {
        bank.deleteNumber(RING_OF_CHAROS, 1);
        bank.adds(RING_OF_CHAROS_A, 1);
        return;
      }
      if (bank?.getAmount?.(RING_OF_CHAROS_A) > 0) return;
    }
    // A ring down the Edgeville well is theirs: fishing it back is the one they get.
    if (vget(player, VARBIT_RING_IN_WELL) === 1) return;
    player.getInventory().forceAdd(player, new Item(RING_OF_CHAROS_A, 1));
  }

  /** The four statuses of the potted white tree shoot. */
  function convertSapling(player) {
    if (timerOf(player, "sapling") > 0 && elapsedSince(player, "sapling", SAPLING_GROWTH_MS)) {
      setTimer(player, "sapling", 0);
      if (held(player, WHITE_TREE_SHOOT_WATERED)) {
        player.getInventory().deleteNumber(WHITE_TREE_SHOOT_WATERED, 1);
        player.getInventory().adds(WHITE_TREE_SAPLING, 1);
      }
    }
  }

  function hasWhiteTreeShoot(player) {
    for (const itemId of WHITE_TREE_SHOOT_ITEMS) if (Bank.owns(player, itemId)) return true;
    return false;
  }

  const CROP_TASKS = [
    { key: "elstan", crop: "MARIGOLD", area: ELSTAN_PATCH_AREA, varbit: VARBIT_ELSTAN, planted: {} },
    { key: "lyra", crop: "ONION", area: LYRA_PATCH_AREA, varbit: VARBIT_LYRA, planted: { 8556: VARBIT_ONION_PATCH_7, 8557: VARBIT_ONION_PATCH_8 } },
    { key: "kragen", crop: "CABBAGE", area: KRAGEN_PATCH_AREA, varbit: VARBIT_KRAGEN,
      planted: { 8554: VARBIT_CABBAGE_PATCH_5, 8555: VARBIT_CABBAGE_PATCH_6 } },
  ];
  // Varbit 967 once Elstan has asked (1): the marigold in the ground, then picked (Quest Helper: plantedMarigold, harvestedMarigold).
  const ELSTAN_PLANTED = 2;
  const ELSTAN_HARVESTED = 3;

  const cropTaskAt = (crop, patch) => CROP_TASKS.find(task => task.crop === crop && patch?.z === 0 && inArea(patch, task.area));

  /**
   * A crop task's seed has taken root ("farming:planted"): not the click, which the weeds or a missing dibber may refuse. Each
   * allotment has its own value (rsprox.com 7c14bf15a5ec4c39bda004c1607d6323: 8556 sets 969 at t1108, 8554 sets 974 at t1407).
   * Onions and cabbages planted before the gardener asks do not count (Wiki), so they are not told as planted either.
   */
  function plantedQuestCrop({ player, crop, patch }) {
    const task = cropTaskAt(crop, patch);
    if (!task || stage(player) < STAGE_BUILDING) return;
    if (task.planted[patch.id] && vget(player, task.varbit) >= 1) vset(player, task.planted[patch.id], 1);
    if (task.key === "elstan" && vget(player, VARBIT_ELSTAN) === 1) vset(player, VARBIT_ELSTAN, ELSTAN_PLANTED);
  }

  /** Older saves may hold an allotment's planted value from before its gardener asked. */
  function forgetEarlyCrops(player) {
    for (const task of CROP_TASKS) {
      if (vget(player, task.varbit) >= 1) continue;
      for (const varbit of Object.values(task.planted)) if (vget(player, varbit) !== 0) vset(player, varbit, 0);
    }
  }

  function cropTaskReady(player, task) {
    if (stage(player) < STAGE_BUILDING || vget(player, task.varbit) < 1) return false;
    if (flag(player, `${task.key}-grown`)) return true;
    // Old saves used the delivered onion/cabbage reminder as persistent growth credit.
    // Elstan has no corresponding reminder state.
    if (task.key !== "elstan" && vget(player, task.varbit) >= 2) return true;
    // Existing saves recorded sowing attempts, not agreement times. Keep that lower bound
    // for migration, but never treat elapsed time alone as evidence of a successful crop.
    const since = timerOf(player, `${task.key}-accepted`) || timerOf(player, task.key);
    if (!since) {
      // An old save may have missed the planting hook entirely. Establish a safe
      // lower bound so replanting can recover instead of permanently locking it.
      setTimer(player, `${task.key}-accepted`, Date.now());
      return false;
    }
    const request = { player, patches: [] };
    api.emitCustomEvent("farming:query-patches", request);
    // Growth can be recorded synchronously before Overgrown replants the patch.
    if (flag(player, `${task.key}-grown`)) return true;
    const grown = request.patches.some(patch => patch.crop === task.crop && patch.z === 0 &&
      inArea(patch, task.area) && patch.status === "grown" && patch.plantedAt >= since);
    if (grown) setFlag(player, `${task.key}-grown`, true);
    return grown;
  }

  function rememberGrownQuestCrop({ player, crop, patch, plantedAt }) {
    const task = cropTaskAt(crop, patch);
    if (!task || stage(player) < STAGE_BUILDING || vget(player, task.varbit) < 1) return;
    const since = timerOf(player, `${task.key}-accepted`) || timerOf(player, task.key);
    if (since > 0 && plantedAt >= since) setFlag(player, `${task.key}-grown`, true);
  }

  function harvestedQuestCrop({ player, crop, patch }) {
    const task = cropTaskAt(crop, patch);
    // Farming emits this after a successful pick, before clearing the final crop life.
    if (!task || !cropTaskReady(player, task)) return;
    if (task.key === "elstan" && vget(player, VARBIT_ELSTAN) < ELSTAN_HARVESTED) vset(player, VARBIT_ELSTAN, ELSTAN_HARVESTED);
  }

  function marigoldReady(player) {
    return cropTaskReady(player, CROP_TASKS[0]) && held(player, MARIGOLDS);
  }

  function onionsGrown(player) { return cropTaskReady(player, CROP_TASKS[1]); }
  function cabbagesGrown(player) { return cropTaskReady(player, CROP_TASKS[2]); }

  /** player -> the pending crop reminder. */
  const cropNotices = new WeakMap();

  /** Observe Farming's actual growth, including configured growth rates and harvests. */
  function scheduleCropNotice(player) {
    cropNotices.get(player)?.stop?.();
    cropNotices.delete(player);
    const pending = CROP_TASKS.some((task) => vget(player, task.varbit) === 1 &&
      (task.key !== "elstan" || !flag(player, `${task.key}-grown`)));
    if (!pending) return;
    const ticks = 1;
    const task = new CountdownTask(player, ticks, () => {
      if (cropNotices.get(player) !== task) return;
      cropNotices.delete(player);
      if (player.isRegistered?.() === false) return;
      for (const task of CROP_TASKS) cropTaskReady(player, task);
      noticeCrops(player);
      scheduleCropNotice(player);
    });
    cropNotices.set(player, task);
    TaskManager.submit(task);
  }

  /**
   * Once Lyra's onions or Kragen's cabbages have grown: the reminder and varbit 968/971 = 2 (recording ticks 4684,
   * 5678). Live sends it as the crops finish (32-38 minutes after planting there, on the farming clock); the Wiki's
   * readiness follows the Farming service rather than a separate wall-clock timer.
   */
  function noticeCrops(player) {
    if (vget(player, VARBIT_LYRA) === 1 && onionsGrown(player)) {
      player.sendMessage("Perhaps I should check the onions that I planted for Lyra...");
      vset(player, VARBIT_LYRA, 2);
    }
    if (vget(player, VARBIT_KRAGEN) === 1 && cabbagesGrown(player)) {
      player.sendMessage("Perhaps I should check the cabbages that I planted for Kragen...");
      vset(player, VARBIT_KRAGEN, 2);
    }
  }

  function gardenPatchGrown(player, patch) {
    return patches.grown(player, patch);
  }

  function unfinishedPatches(player) {
    return GARDEN_PATCHES.filter((patch) => !gardenPatchGrown(player, patch));
  }

  function statuesPlaced(player) {
    return vget(player, VARBIT_SARADOMIN_STATUE) >= 2 && vget(player, VARBIT_KING_STATUE) >= 2;
  }

  /** A List line is struck once its plant is in (planted or grown) or its statue is on the plinth. */
  function listLineDone(player, key) {
    if (stage(player) >= STAGE_COMPLETE) return true;
    if (key === "saradomin") return vget(player, VARBIT_SARADOMIN_STATUE) >= 2;
    if (key === "king") return vget(player, VARBIT_KING_STATUE) >= 2;
    const patch = GARDEN_PATCHES.find((entry) => entry.key === key);
    return !!patch && (patchTimer(player, patch.objectId) > 0 || vget(player, patch.varbit) >= patch.grown);
  }

  function hasList(player) {
    return held(player, LIST);
  }

  function refreshPatchObjects(player, objectId, tiles) {
    const sender = player.getPacketSender();
    for (const [x, y] of tiles) {
      const object = MapObjects.get(objectId, new Location(x, y, 0), player.getPrivateArea());
      if (!object) continue;
      sender.sendObjectRemoval(object);
      sender.sendObject(object);
    }
  }

  function refreshGrowth(player) {
    convertSapling(player);
    patches.refresh(player);
    refreshWhiteTreeFruit(player);
    ensureWhiteTreeFruitTask(player);
  }

  /** player -> the scheduled white-tree refill while the tree is below four fruits. */
  const whiteTreeFruitTasks = new WeakMap();

  /** Varbit 985: 8 is the bare grown tree, 9-12 are one to four fruits (the Wiki). */
  function whiteTreeFruitCount(player) {
    const value = vget(player, VARBIT_WHITE_TREE);
    return value >= WHITE_TREE_GROWN ? Math.min(WHITE_TREE_MAX_FRUIT, value - WHITE_TREE_GROWN) : 0;
  }

  function setWhiteTreeFruit(player, fruits) {
    vset(player, VARBIT_WHITE_TREE, WHITE_TREE_GROWN + fruits);
    refreshPatchObjects(player, PATCH_WHITE_TREE, [[3229, 3474]]);
  }

  /**
   * The quest's own growth stops at the bare tree (8). Once the quest is complete the tree grows a fruit on each
   * of the player's growth ticks, up to four (the Wiki: "one fruit approximately every 5 minutes"); live's first
   * came on the first growth tick after completing (RSProx GardenOfTraquility, complete at tick 8032, 8 -> 9 at
   * tick 8181).
   */
  function refreshWhiteTreeFruit(player) {
    if (stage(player) < STAGE_COMPLETE || vget(player, VARBIT_WHITE_TREE) < WHITE_TREE_GROWN) return;
    let fruits = whiteTreeFruitCount(player);
    if (fruits >= WHITE_TREE_MAX_FRUIT) {
      if (timerOf(player, WHITE_TREE_FRUIT_DUE) > 0) setTimer(player, WHITE_TREE_FRUIT_DUE, 0);
      return;
    }
    const now = Date.now();
    const due = nextFruitDue(player, now);
    const { period } = patches.clock(player, now);
    const grown = patches.ticksBy(due, now, period);
    if (grown <= 0) return;
    fruits = Math.min(WHITE_TREE_MAX_FRUIT, fruits + grown);
    setTimer(player, WHITE_TREE_FRUIT_DUE, fruits >= WHITE_TREE_MAX_FRUIT ? 0 : due + grown * period);
    setWhiteTreeFruit(player, fruits);
  }

  /** The next fruit's growth tick, started from now if nothing is counting (a save from before keeps its timer). */
  function nextFruitDue(player, now = Date.now()) {
    let due = timerOf(player, WHITE_TREE_FRUIT_DUE);
    if (due > 0) return due;
    const legacy = timerOf(player, WHITE_TREE_FRUIT_TIMER);
    due = legacy > 0 ? legacy + 5 * 60 * 1000 : patches.clock(player, now).nextAt;
    if (legacy > 0) setTimer(player, WHITE_TREE_FRUIT_TIMER, 0);
    setTimer(player, WHITE_TREE_FRUIT_DUE, due);
    return due;
  }

  /** Ticks until the next fruit is due; the task re-arms itself with this after each refill. */
  function whiteTreeNextFruitDelayTicks(player) {
    const now = Date.now();
    return Math.max(1, Math.ceil((nextFruitDue(player, now) - now) / TICK_MS));
  }

  /** Refills one fruit per Wiki interval while the player stays online and below four. */
  class WhiteTreeFruitTask extends Task {
    constructor(player, delay) {
      super(delay, player);
      this.player = player;
    }

    execute() {
      const player = this.player;
      if (!player?.isRegistered?.() || stage(player) < STAGE_COMPLETE) {
        whiteTreeFruitTasks.delete(player);
        this.stop();
        return;
      }
      refreshWhiteTreeFruit(player);
      if (whiteTreeFruitCount(player) >= WHITE_TREE_MAX_FRUIT) {
        whiteTreeFruitTasks.delete(player);
        this.stop();
        return;
      }
      this.setDelay(whiteTreeNextFruitDelayTicks(player));
    }
  }

  function stopWhiteTreeFruitTask(player) {
    const task = player ? whiteTreeFruitTasks.get(player) : null;
    if (!task) return;
    task.stop();
    whiteTreeFruitTasks.delete(player);
  }

  /** One live refill task per player; login, bootstrap, gardener talks and picks all reach here. */
  function ensureWhiteTreeFruitTask(player) {
    if (!player || stage(player) < STAGE_COMPLETE) {
      stopWhiteTreeFruitTask(player);
      return;
    }
    const current = whiteTreeFruitTasks.get(player);
    if (current?.isRunning?.()) return;
    if (whiteTreeFruitCount(player) >= WHITE_TREE_MAX_FRUIT || vget(player, VARBIT_WHITE_TREE) < WHITE_TREE_GROWN) {
      stopWhiteTreeFruitTask(player);
      return;
    }
    const task = new WhiteTreeFruitTask(player, whiteTreeNextFruitDelayTicks(player));
    whiteTreeFruitTasks.set(player, task);
    TaskManager.submit(task);
  }

  function pickWhiteTreeFruit(player, location) {
    if (stage(player) < STAGE_COMPLETE || !inArea(location, WHITE_TREE_FRUIT_AREA)) return;
    refreshWhiteTreeFruit(player);
    const fruits = whiteTreeFruitCount(player);
    if (fruits <= 0) {
      player.sendMessage("There are no fruits on the white tree.");
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory slot to pick a fruit.");
      return;
    }
    // picking_high, then two ticks later the fruit, its sound and the message (capture ticks 8328-8330).
    player.performAnimation(new Animation(PICK_SEQ));
    TaskManager.submit(new CountdownTask(player, PICK_DELAY, () => takeWhiteTreeFruit(player)));
  }

  function takeWhiteTreeFruit(player) {
    if (!player.isRegistered?.()) return;
    refreshWhiteTreeFruit(player);
    const fruits = whiteTreeFruitCount(player);
    if (fruits <= 0 || player.getInventory().isFull()) return;
    player.getInventory().adds(WHITE_TREE_FRUIT, 1);
    player.getSkillManager().addExperiences(Skill.FARMING, 12);
    setWhiteTreeFruit(player, fruits - 1);
    nextFruitDue(player);
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You pick a white fruit.");
    player.getPacketSender().sendSound(PICK_SOUND, 1, 0);
    ensureWhiteTreeFruitTask(player);
    api.emitCustomEvent("garden-of-tranquillity:white-tree-fruit", { player });
  }

  // ==========================================================================
  // NPC variant selection
  // ==========================================================================

  function ellamariaVariant(player) {
    const current = stage(player);
    if (current >= STAGE_COMPLETE) return "post-quest-dialogue-talking-to-queen-ellamaria";
    if (current >= STAGE_FETCH_ROALD) return "planting-the-seeds-talking-to-ellamaria-before-fetching-roald";
    if (current >= STAGE_BUILDING) {
      if (statuesPlaced(player)) return "planting-the-seeds-talking-to-ellamaria-after-planting-the-seeds";
      return "starting-off-talking-to-queen-ellamaria-again";
    }
    if (current >= STAGE_SENT_TO_WOM) return "starting-off-talking-to-queen-ellamaria-again";
    return "starting-off-talking-to-ellamaria";
  }

  function wiseOldManVariant(player) {
    const current = stage(player);
    // Post-quest the Wise Old Man belongs to other quests (Swan Song asks him for
    // runes at close range); yield like kingRoaldVariant so their pages play.
    if (current >= STAGE_COMPLETE) return null;
    if (current >= STAGE_BUILDING) {
      return "talking-to-the-wise-old-man-talking-to-the-wise-old-man-again-after-he-activates-the-ring-of-charos";
    }
    // Both lose their way back to the test ("jump above"); handleDialogueLine carries them on:
    // the retake's "here goes then-" into the test, the returned ring's story into the rest of it.
    if (current >= STAGE_TEST_TAKEN) {
      return "talking-to-the-wise-old-man-talking-to-the-wise-old-man-again-after-attempting-the-diplomacy-test";
    }
    if (current >= STAGE_RING_WANTED) {
      return "talking-to-the-wise-old-man-talking-to-the-wise-old-man-again-after-being-told-to-bring-him-the-ring-of-charos";
    }
    if (current >= STAGE_SENT_TO_WOM) return "talking-to-the-wise-old-man";
    return null;
  }

  function kingRoaldVariant(player) {
    const current = stage(player);
    if (current >= STAGE_COMPLETE) return null;
    if (current < STAGE_FETCH_ROALD) return null;
    return flag(player, "roald") ? "the-garden-of-tranquillity" : "talking-to-king-roald";
  }

  function althricVariant(player) {
    if (stage(player) < STAGE_BUILDING) return null;
    if (stage(player) >= STAGE_COMPLETE) return null;
    if (vget(player, VARBIT_ALTHRIC) < 1) return "talking-to-brother-althric";
    setCtx(player, { kind: "althric-talk" });
    return "talking-to-brother-althric-talking-to-brother-althric-again";
  }

  function bernaldVariant(player) {
    if (stage(player) < STAGE_BUILDING) return null;
    const value = vget(player, VARBIT_BERNALD);
    if (value === 0 || value === 1) return "talking-to-bernald";
    if (value === 2) return "talking-to-bernald-talking-to-bernald-after-trying-to-cure-the-vines";
    if (value <= 4) return "talking-to-alain-talking-to-bernald-with-the-stronger-plant-cure";
    return "talking-to-alain-subsequent-dialogue-with-bernald";
  }

  function elstanVariant(player) {
    const value = vget(player, VARBIT_ELSTAN);
    if (value >= 4) return ELSTAN_LATER;
    if (value >= 1) return "talking-to-elstan-talking-to-elstan-again";
    return "talking-to-elstan";
  }

  function lyraVariant(player) {
    const value = vget(player, VARBIT_LYRA);
    if (value >= 3) return "talking-to-lyra-subsequent-dialogue-with-lyra";
    if (value >= 1) return "talking-to-lyra-talking-to-lyra-again";
    return "talking-to-lyra";
  }

  function kragenVariant(player) {
    const value = vget(player, VARBIT_KRAGEN);
    if (stage(player) < STAGE_BUILDING) return null; // standard Kragen page
    if (value >= 3) return "talking-to-kragen-subsequent-dialogue-with-kragen";
    if (value >= 1) return "talking-to-kragen-talking-to-kragen-again";
    return "talking-to-kragen";
  }

  /**
   * After agreeing to take the cutting and before cutting it, Dantaera's gardener menu leads with "Can you remind me
   * what we agreed about the White Tree?" where it had "Do you know how I could grow a White Tree?" (recording ticks
   * 2155, 2261). The branch is the dump's gtDRem.
   */
  const DANTAERA_GROW_OPTION = "Do you know how I could grow a White Tree?";
  const DANTAERA_REMINDER = "gtDRem";
  let dantaeraReminder;
  function reminderOption() {
    if (dantaeraReminder !== undefined) return dantaeraReminder;
    const record = require("../../../data/definitions/npc-dialogues.json")[PAGE];
    const find = (steps) => {
      for (const step of steps ?? []) {
        if (step?.id === DANTAERA_REMINDER) return step;
        const inner = find(step?.steps) ?? (step?.options ?? []).map((option) => find(option.steps)).find(Boolean);
        if (inner) return inner;
      }
      return null;
    };
    const condition = Object.values(record?.variants ?? {}).map(find).find(Boolean);
    const first = condition?.steps?.find((step) => typeof step?.player === "string");
    dantaeraReminder = first ? { text: first.player, steps: condition.steps } : null;
    return dantaeraReminder;
  }

  function dantaeraMenu(notice) {
    const { player, npcId, options } = notice;
    if (npcId !== DANTAERA_NPC_ID || !Array.isArray(options) || vget(player, VARBIT_DANTAERA) !== 1) return;
    const index = options.findIndex((option) => option?.text === DANTAERA_GROW_OPTION);
    const reminder = reminderOption();
    if (index < 0 || !reminder) return;
    notice.options = options.map((option, i) => (i === index ? reminder : option));
  }

  const KRAGEN_MORE_SEEDS = "Can I have some more snowdrop seeds?";
  /** Ours: Kragen's page has no condition on his replacement seeds; as with the other gardeners they are for lost ones. */
  function kragenMenu(notice) {
    const { player, npcId, options } = notice;
    if (npcId !== KRAGEN_NPC_ID || !Array.isArray(options) || seedsLost(player, SNOWDROP_SEED, VARBIT_SNOWDROP)) return;
    if (options.some((option) => option?.text === KRAGEN_MORE_SEEDS)) {
      notice.options = options.filter((option) => option?.text !== KRAGEN_MORE_SEEDS);
    }
  }

  const ELSTAN_LATER = "talking-to-elstan-subsequent-dialogue-with-elstan";
  const ELSTAN_LOST_SEEDS = "xx4rzY";
  /**
   * Ours: Elstan's page has only the replacement seeds for the talks after his hand-over. They are the first option of
   * the gardener menu, as on Lyra's and Kragen's pages; without a loss the menu is the gardener's own four.
   */
  function elstanLaterMenu(steps) {
    const again = loadTranscripts(api)[PAGE].variants["talking-to-elstan-talking-to-elstan-again"];
    const own = again.find((step) => step.type === "choice").options.filter((option) => !option.condition);
    const lost = steps.find((step) => step.id === ELSTAN_LOST_SEEDS);
    return [{ type: "choice", options: [
      { text: lost.steps[0].player, condition: lost.text, condition_id: lost.id, steps: lost.steps }, ...own] }];
  }

  function dantaeraVariant(player) {
    const value = vget(player, VARBIT_DANTAERA);
    if (value >= 2) {
      if (hasWhiteTreeShoot(player)) return "talking-to-dantaera-getting-the-white-tree-shoot-talking-to-dantaera-again";
      if (vget(player, VARBIT_WHITE_TREE) < 4) return "talking-to-dantaera-getting-the-white-tree-shoot-talking-to-dantaera-again";
      return "talking-to-dantaera";
    }
    return "talking-to-dantaera";
  }

  /** The gardener Talk-to variant, shared by the index path and the direct claim. */
  function gardenerTalkVariant(player, npcId) {
    // Nothing of the quest is left to ask once it is done: the talk is Farming's again.
    if (stage(player) >= STAGE_COMPLETE) return null;
    if (npcId === ELSTAN_NPC_ID) return elstanVariant(player);
    if (npcId === LYRA_NPC_ID) return lyraVariant(player);
    if (npcId === KRAGEN_NPC_ID) return kragenVariant(player);
    if (npcId === DANTAERA_NPC_ID) return dantaeraVariant(player);
    if (npcId === ALAIN_NPC_ID) return "talking-to-alain"; // Alain has no page of his own
    return null;
  }

  function selectVariant({ npcId, player }) {
    refreshGrowth(player);
    // A new Talk-to starts with no transient interaction context.
    interaction.delete(player);
    if (ELLAMARIA_NPC_IDS.has(npcId)) return ellamariaVariant(player);
    if (WISE_OLD_MAN_NPC_IDS.has(npcId)) return wiseOldManVariant(player);
    if (KING_ROALD_NPC_IDS.has(npcId)) return kingRoaldVariant(player);
    if (npcId === BERNALD_NPC_ID) return bernaldVariant(player);
    if (npcId === BROTHER_ALTHRIC_NPC_ID) return althricVariant(player);
    if (GARDENER_NPC_IDS.has(npcId)) return gardenerTalkVariant(player, npcId);
    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  function evaluateCondition({ player, stepId }) {
    const state = stateOf(player);
    const ctx = ctxOf(player);
    const inventory = player.getInventory();
    const current = stage(player);
    switch (stepId) {
      // Start / Queen Ellamaria details.
      case "H6HCCk": return !meetRequirements(player);
      case "wUCFpU": return meetRequirements(player);
      case "wakmKJ": return inventory.isFull();
      case "Sgr3kt": return !inventory.isFull();
      // The trolley comes as soon as the quest is under way: live gave it at stage 10 (recording tick 159).
      case "1Jm_e8": return current >= STAGE_SENT_TO_WOM && inventory.isFull();
      case "rPj9J0": return current >= STAGE_SENT_TO_WOM && !inventory.isFull();
      case "cvWn-w": case "CEvbLN": return !hasList(player);
      case "gtHasL": return hasList(player);
      case "gtDRem": return vget(player, VARBIT_DANTAERA) === 1;
      case "gdOmTD": return !hasList(player) && inventory.isFull();
      case "XQepny": return !hasList(player) && !inventory.isFull();
      case "mdKMdt": return ctx.kind === "queen-use";
      case "QbWR-k": return ctx.kind === "inspect" && ctx.target === "south";
      case "ie_X6K": return ctx.kind === "inspect" && ctx.target === "north";
      case "ED_1a4": return ctx.kind === "inspect" && ctx.target === "east-pot";
      case "rR0Uxm": return ctx.kind === "inspect" && ctx.target === "west-pot";
      case "gtIDel": return ctx.kind === "inspect" && ctx.target === "delphinium";
      case "gtISnw": return ctx.kind === "inspect" && ctx.target === "snowdrop";
      case "gtIVin": return ctx.kind === "inspect" && ctx.target === "vine";
      case "gtITre": return ctx.kind === "inspect" && ctx.target === "white-tree";
      case "gtIRsP": return ctx.kind === "inspect" && ctx.target === "pink-rose";
      case "gtIRsR": return ctx.kind === "inspect" && ctx.target === "red-rose";
      case "gtIRsW": return ctx.kind === "inspect" && ctx.target === "white-rose";

      // Wise Old Man.
      case "IvLJx8": case "ykJrJ-": return hasAnyCharos(player, { wore: true, inventory: false, bank: false });
      case "15eFr0": case "HEQTi0": return hasAnyCharos(player, { wore: false, inventory: true, bank: false });
      case "vIsD1i": return !hasRingEquippedOrHeld(player) && hasAnyCharos(player, { wore: false, inventory: false, bank: true });
      case "vNPoP6": return !hasRingEquippedOrHeld(player) && !hasCharosAnywhere(player);
      case "IZc3nv": return !hasRingEquippedOrHeld(player);
      case "uIAHcH": case "KfmZlX": return hasRingEquippedOrHeld(player);
      case "RlKECi": return !hasCharosAnywhere(player);
      case "KSSVCU": return !hasRingEquippedOrHeld(player) && hasAnyCharos(player, { wore: false, inventory: false, bank: true });
      case "aNbCRo": return !hasCharosAnywhere(player);
      case "dz2FuV": return hasCharosAnywhere(player);
      case "INprox": return wearingCharosA(player);
      case "uBaVsz": return !passed.has(player);
      case "p6_fVN": return passed.has(player);

      // Elstan.
      case "PJG3SE": return !wearingCharosA(player);
      case "FE6n_t": return wearingCharosA(player);
      case "XHGLQ6": case "kCvVHW": return held(player, MARIGOLDS);
      case "w5P_6n": return !held(player, MARIGOLDS);
      case "L1i0Z2": return !marigoldReady(player);
      case "LrmNsG": return marigoldReady(player);
      case "n0vCAB": return false;
      case "xx4rzY": return seedsLost(player, DELPHINIUM_SEED, VARBIT_DELPHINIUM);
      case "-GHnLE": return inventory.isFull();
      case "tr8vQ5": return !inventory.isFull();

      // Lyra.
      case "8f8ovQ": return !wearingCharosA(player);
      case "XaqLma": return wearingCharosA(player);
      case "s1WMt6": return !onionsGrown(player);
      // "Can I have some more orchid seeds?" while a kind is neither held nor planted (Wiki, Lyra's later talk).
      case "vJTw2C": return vget(player, VARBIT_LYRA) >= 3 && orchidSeedsLacking(player).length > 0;
      case "wx_3LL": return onionsGrown(player);
      case "Sge5aQ": return !roomForOrchidSeeds(player);
      case "hncNtW": return roomForOrchidSeeds(player);
      case "Yi1jJz": return false;
      case "fPLMDi": return false;
      case "8BRNc0": return !roomForOrchidSeeds(player);
      case "KZliZs": return roomForOrchidSeeds(player);

      // Kragen.
      case "0NoXjB": return !wearingCharosA(player);
      case "6vva1d": return wearingCharosA(player);
      case "XwTZSa": return !cabbagesGrown(player);
      case "4pRyBG": return cabbagesGrown(player);
      case "IgOElB": return inventory.isFull();
      case "7RruxQ": return !inventory.isFull();
      case "Heut9r": return false;
      case "ZxgaO8": return false;
      case "747GEi": return inventory.isFull();
      case "VzVPy7": return !inventory.isFull();

      // Dantaera / white tree.
      case "5m3Bor": return !wearingCharosA(player);
      case "ciLJzE": return wearingCharosA(player);
      case "cjBRaq": return ctx.kind === "shoot" && ctx.result === "first";
      case "UWWBxf": return ctx.kind === "shoot" && ctx.result === "have";
      case "PZVJvu": return ctx.kind === "shoot" && ctx.result === "again";
      case "ewZkGk": return vget(player, VARBIT_DANTAERA) >= 2 && !hasWhiteTreeShoot(player);
      case "-O8CtU": return hasWhiteTreeShoot(player);

      // Brother Althric / the well.
      case "pg3jbd": return ctx.kind === "althric-ask" || !wearingCharosA(player);
      case "zPDfLG": return ctx.kind !== "althric-ask" && wearingCharosA(player);
      case "HszfnZ": return ctx.kind === "althric-talk";
      case "fmSO5r": return ctx.kind === "althric-pick" && carriesRing(player);
      case "Ks4RFG": return ctx.kind === "althric-pick" && !carriesRing(player);
      case "mALSSB": return ctx.kind === "althric-well" && ctx.use === "ring" && ctx.althric < 1;
      case "N0eqXG": return ctx.kind === "althric-well" && ctx.use === "ring" && ctx.althric >= 1 && ctx.inWell !== 1;
      case "96Yxsb": return ctx.kind === "althric-well" && ctx.use === "rod" && (ctx.althric < 1 || ctx.inWell !== 1);
      case "L-9bWw": return ctx.kind === "althric-well" && ctx.use === "oily";
      case "-T8hZe": return ctx.kind === "althric-well" && ctx.use === "rod" && ctx.inWell === 1;
      case "82BstK": return ctx.kind === "althric-well" && ctx.cast === true;
      case "r7-V0a": return ctx.kind === "althric-well" && ctx.cast === false;
      case "HAhsGB": return ctx.kind === "althric-pick" && ctx.bush === "red";
      case "Nj1EU9": return ctx.kind === "althric-pick" && ctx.bush === "white";
      case "RoQujd": return ctx.kind === "althric-pick" && ctx.bush === "pink";
      case "YRgczq": case "vKsv44": case "PIfUWk": return inventory.isFull();
      case "poFE0R": case "P5LnAu": case "GtAu9-": return !inventory.isFull();

      // Bernald / Alain.
      case "RV6jQC": return ctx.kind !== "bernald-cure" && !wearingCharosA(player);
      case "EjzGhc": return ctx.kind !== "bernald-cure" && wearingCharosA(player);
      case "FGN0NU": return vget(player, VARBIT_BERNALD) === 4 && ctx.kind !== "bernald-strong";
      case "IdCT0T": return vget(player, VARBIT_BERNALD) !== 4 && ctx.kind !== "bernald-strong";
      case "ZyMUXw": case "MjQth1": return inventory.isFull();
      case "2SAIrr": case "VsX4SB": return !inventory.isFull();
      case "XWelxT": return seedsLost(player, VINE_SEED, VARBIT_VINE);
      case "-_9mwd": return !seedsLost(player, VINE_SEED, VARBIT_VINE);

      // Planting the palace patches.
      case "6Ke5IK": return ctx.kind === "plant" && ctx.correct === true;
      case "A1V4Dc": return ctx.kind === "plant" && ctx.correct === false;
      case "biSWEe": return ctx.kind === "plant-water";
      case "QM3nkf": return ctx.kind === "plant-compost";
      case "2bZE3g": return ctx.kind === "plant-spade";
      case "UM_i91": return ctx.kind === "pot-soil";
      case "S5Y6LF": return ctx.kind === "pot-seeds-first";
      case "ZluqZI": return ctx.kind === "pot-wrong-seeds";

      // Ellamaria checks the garden.
      case "9jX7Nq": return unfinishedPatches(player).length >= 1;
      case "7BOj2X": return unfinishedPatches(player).length >= 2;
      case "e1a52L": return unfinishedPatches(player).length >= 3;
      case "sXknco": return unfinishedPatches(player).length >= 4;
      case "lroBLx": return unfinishedPatches(player).length >= 5;
      case "VfXvC_": return unfinishedPatches(player).length >= 6;
      case "QQDbw9": return unfinishedPatches(player).length >= 7;
      case "T738F6": return unfinishedPatches(player).length >= 8;
      case "dnJymy": return unfinishedPatches(player).length >= 9;
      case "yb-ee9": return unfinishedPatches(player).length === 0 && statuesPlaced(player);

      // Seeds used on Queen Ellamaria.
      case "coo4GB": return ctx.kind === "queen-seeds" && ctx.seed === "sapling";
      case "ubdQWM": return ctx.kind === "queen-seeds" && ctx.seed === "delphinium";
      case "_lru_g": return ctx.kind === "queen-seeds" && ctx.seed === "orchid";
      case "clXIIc": return ctx.kind === "queen-seeds" && ctx.seed === "vine";
      case "Fp6Zr0": return ctx.kind === "queen-seeds" && ctx.seed === "rose";
      case "zxpkbw": return ctx.kind === "queen-seeds" && ctx.seed === "snowdrop";

      // King Roald.
      case "lMEGU5": return !wearingCharosA(player);
      case "JNe-bm": return wearingCharosA(player);

      // Statues.
      case "NiHZvK": return ctx.kind === "statue" && ctx.site === "falador-north";
      case "fuPeOB": return ctx.kind === "statue" && ctx.site === "saradomin";
      case "7rSFk_": return ctx.kind === "statue" && ctx.site === "lumbridge-queen";
      case "TJBXD4": return ctx.kind === "statue" && ctx.site === "king";
      case "Ks_-Uj": case "l-NaJG": return ctx.kind === "statue-place" && ctx.result === "too-far";
      case "Pex-hM": case "Jif1m0": return ctx.kind === "statue-place" && ctx.result === "wrong";
      case "Q2yvmr": case "xxLtip": return ctx.kind === "statue-place" && ctx.result === "correct";

      default:
        return undefined;
    }
  }

  function answerCondition(event) {
    const answer = evaluateCondition(event);
    if (answer !== undefined) return answer;
    if (GARDEN_CONDITION_IDS.has(event.stepId)) return false;
    return null;
  }

  // ==========================================================================
  // Dialogue events
  // ==========================================================================

  /** Only m-VVpe reaches the handover. The no-room refusal leaves the quest unstarted. */
  function startQuest(player) {
    quest.setStage(player, STAGE_SENT_TO_WOM);
    player.sendMessage(questStartMessage(player, quest.name));
  }

  function handleConditionEvent(event) {
    const { player, stepId } = event;
    if (!GARDEN_CONDITION_IDS.has(stepId)) return;
    const current = stage(player);
    switch (stepId) {
      // Without the ring at hand he sends the player for it (stage 20); with it the story and the
      // test follow at once, and live goes from 10 to 30 (world 550 tick 953).
      case "vIsD1i": case "vNPoP6":
        if (current === STAGE_SENT_TO_WOM) quest.setStage(player, STAGE_RING_WANTED);
        return;
      case "PZVJvu":
        if (gardenStep(player, VARBIT_DANTAERA, 2) === 2 && !hasWhiteTreeShoot(player)
          && !player.getInventory().isFull()) give(player, WHITE_TREE_SHOOT, 1);
        return;
      case "yb-ee9":
        if (current < STAGE_FETCH_ROALD) quest.setStage(player, STAGE_FETCH_ROALD);
        return;
      default:
        void current;
        return;
    }
  }

  function handleDialogueChoice(choice) {
    if (choice.end) return;
    const { player, npcId, option } = choice;
    const text = String(option ?? "").toLowerCase();
    // The gardeners' own four options in this quest's talk: the Wiki gives them no lines here, as they are the
    // gardener's ordinary Farming talk, so it answers them (protection, the advice, the Farming Supplies shop). Only
    // in this page's talk: outside it the Farming talk owns its menu.
    const questTalk = (choice.pages ?? []).some((entry) => entry?.page === PAGE);
    if (questTalk && GARDENER_NPC_IDS.has(npcId) && GARDENER_OWN_OPTIONS.has(String(option))) {
      choice.end = true;
      const npc = choice.npc;
      if (!npc) return;
      if (String(option) === GARDENER_DONE) {
        Gardeners.play(player, npc, choice.definition, [{ player: GARDENER_DONE }]);
        return;
      }
      const name = choice.definition?.getName?.() ?? npc?.getDefinition?.()?.getName?.() ?? "";
      const own = Gardeners.menu(name)[0].options.find((entry) => entry.text === option);
      if (!own) return;
      // The advice returns to the menu, as the Farming talk does: here the quest's menu, with its own options.
      const variant = option === Gardeners.ADVICE ? gardenerTalkVariant(player, npcId) : null;
      if (variant && startTranscript(api, player, npcId, PAGE, variant, (raw) => {
        const menu = (variant === ELSTAN_LATER ? elstanLaterMenu(raw) : raw).find((step) => (step?.options ?? []).some((entry) => entry?.text === Gardeners.ADVICE));
        // The tip ends with a jump to the gardener page's first menu; here that menu is the quest's.
        const tip = own.steps.filter((step) => !(step?.type === "jump" && step.reference === "initial"));
        return menu ? [...tip, menu] : null;
      }, npc)) return;
      Gardeners.play(player, npc, choice.definition, own.steps);
      return;
    }
    // With the ring worn, "Can I have some rosebush seeds, please?" is the same as without it (the Wiki's lost "same
    // as above"): the question, his refusal, and the talk ends (recording ticks 2552-2553).
    if (npcId === BROTHER_ALTHRIC_NPC_ID && text === "can i have some rosebush seeds, please?" && vget(player, VARBIT_ALTHRIC) < 1) {
      choice.end = true;
      setCtx(player, { kind: "althric-ask" });
      startTranscript(api, player, npcId, PAGE, "talking-to-brother-althric", undefined, choice.npc);
      return;
    }
    if (npcId === BERNALD_NPC_ID && text.includes("i accept the deal")) {
      if (vget(player, VARBIT_BERNALD) === 0) vset(player, VARBIT_BERNALD, 1);
      return;
    }
    if (npcId === ELSTAN_NPC_ID && text.includes("grow you some marigolds")) {
      if (vget(player, VARBIT_ELSTAN) === 0) {
        setTimer(player, "elstan-accepted", Date.now());
        vset(player, VARBIT_ELSTAN, 1);
        scheduleCropNotice(player);
      }
      return;
    }
    if (npcId === LYRA_NPC_ID && text.includes("grow a patch of onions")) {
      if (vget(player, VARBIT_LYRA) === 0) {
        setTimer(player, "lyra-accepted", Date.now());
        vset(player, VARBIT_LYRA, 1);
        scheduleCropNotice(player);
      }
      return;
    }
    if (npcId === KRAGEN_NPC_ID && text.includes("cabbages are ready")) {
      if (vget(player, VARBIT_KRAGEN) === 0) {
        setTimer(player, "kragen-accepted", Date.now());
        vset(player, VARBIT_KRAGEN, 1);
        scheduleCropNotice(player);
      }
      return;
    }
    if (KING_ROALD_NPC_IDS.has(npcId) && text.includes("the queen asked me to bring you")) {
      setFlag(player, "roald", true);
    }
  }

  const GARDENER_DONE = "That's all, thanks.";
  const GARDENER_OWN_OPTIONS = new Set([Gardeners.LOOK_AFTER, Gardeners.ADVICE, Gardeners.SELL, GARDENER_DONE]);

  /** A hand-over: what doesn't fit goes to the ground, so nothing is lost (Lyra's two stacks into one free slot). */
  const give = (player, id, amount) => player.getInventory().forceAdd(player, new Item(id, amount));

  const PLANT_NAME_LINE = /\[plant name\]/;
  /** The Queen's unfinished-patch lines, first to ninth (the Wiki's conditions count them). */
  const UNFINISHED_LEADS = ["I see that", "Also,", "Thirdly,", "Oh look,", "To add to that,", "And what a surprise,",
    "Oh you are doing so well,", "To add insult to injury,", "And finally,"];
  /** The order and names live gives the unfinished patches in (recording ticks 6880-6897); true when plural. */
  const UNFINISHED_ORDER = [
    ["delphinium", "delphiniums", true], ["pink_orchid", "pink orchids", true], ["yellow_orchid", "yellow orchids", true],
    ["snowdrop", "snowdrops", true], ["vine", "Burthorpe Vine", false], ["white_rose", "white rosebush", false],
    ["pink_rose", "pink rosebush", false], ["red_rose", "red rosebush", false], ["white_tree", "White Tree", false],
  ];
  const ALTHRIC_NONSENSE = "Nonsense, you reek of this evil power!";
  const PATIENCE_LINE = "One suggests you learn a little patience.";

  /** Fills the wiki's bracketed blanks with the player's actual state. */
  function fillPlaceholders(player, raw) {
    let text = String(raw ?? "");
    if (PLANT_NAME_LINE.test(text)) {
      // One unfinished patch per line, the nth line naming the nth in live's order (recording ticks 6880-7439).
      const ordinal = UNFINISHED_LEADS.findIndex((lead) => text.startsWith(lead));
      const unfinished = new Set(unfinishedPatches(player).map((patch) => patch.key));
      const named = UNFINISHED_ORDER.filter(([key]) => unfinished.has(key))[Math.max(0, ordinal)];
      if (named) {
        text = text
          .replace(PLANT_NAME_LINE, named[1])
          .replace(/\[hasn't\/haven't\]/, named[2] ? "haven't" : "hasn't");
      }
    }
    if (text.includes("[3-4] seeds")) text = text.replace("[3-4]", "4");
    if (text.includes("[grapevine/delphinium/snowdrop/[white/red/yellow] rosebush/white tree]")) {
      const ctx = ctxOf(player);
      const planted = GARDEN_PATCHES.find((patch) => patch.key === ctx.patchKey)
        ?? GARDEN_PATCHES.find((patch) => patchTimer(player, patch.objectId) > 0);
      text = text.replace(
        "[grapevine/delphinium/snowdrop/[white/red/yellow] rosebush/white tree]",
        planted ? planted.label.replace(/^the /, "") : "plant"
      );
    }
    if (text.includes("[red/white/yellow] rosebush")) text = text.replace(/\[red\/white\/yellow\]/g, "rose");
    if (text.includes("[rune/pure essence]")) text = text.replace("[rune/pure essence]", "rune essence");
    if (text.includes("[rune/pure]")) text = text.replace(/\[rune\/pure\]/g, "rune");
    return text;
  }

  /** Roald's last line of the Charm branch: its continue starts the finale (recording tick 7831). */
  const ROALD_LEAD_ON = "Now that's a different matter. Lead on, peasant";

  const gardenHeads = new Map([
    [LYRA_NPC_ID, [
      ["That's a deal - I'll grow", NEUTRAL], ["Speak to me when they are fully grown", THOUGHTFUL],
    ]],
    [KRAGEN_NPC_ID, [
      ["Do you have any snowdrop", QUESTION], ["No I don't, as it happens", ANGRY],
      ["You seem to be a little", NEUTRAL], ["Oh, you think so", ANGRY],
      ["I don't like to see", NEUTRAL], ["I must say, you don't", CALM],
      ["So what ails you", NEUTRAL], ["All these people", SAD],
      ["Well, is there anything", NEUTRAL], ["Oh, that's very kind", PLEASED],
      ["So what can I do", NEUTRAL], ["I'd like just for once", THOUGHTFUL],
      ["How about some potatoes", NEUTRAL], ["Nah, there's a whole", THOUGHTFUL],
      ["Cabbages? Sounds good", CALM], ["Oh, in one of these", THOUGHTFUL],
      ["That's a deal - I'll let", CONGRATULATIONS],
    ]],
    [DANTAERA_NPC_ID, [
      ["Do so with my blessing", THOUGHTFUL], ["Here is the shoot", SAD],
    ]],
    [BROTHER_ALTHRIC_NPC_ID, [
      ["Nonsense, you reek", FURIOUS], ["Are you messing about", ANGRY],
      ["Er ... no", EVIL], ["Ah, I sense", DEFAULT_EXPRESSION],
      ["I threw it down", NEUTRAL], ["That is good", DEFAULT_EXPRESSION],
      ["I hope I haven't", NEUTRAL], ["Oh no, I definitely", EVIL],
    ]],
    [BERNALD_NPC_ID, [
      ["I accept the deal", NEUTRAL], ["Oh thank you", CONGRATULATIONS],
      ["My vines are cured", PLEASED], ["Yes, here you go", NEUTRAL],
    ]],
    [ALAIN_NPC_ID, [
      ["I need to ask you about strong", NEUTRAL], ["Well, you have come", THOUGHTFUL],
      ["Bernald up in Burthorpe", THOUGHTFUL], ["Ah, so is this", QUESTION],
      ["The very one", NEUTRAL], ["I'm afraid that my researches", TEARFUL],
      ["Er, I did have", EVIL], ["I see. Well, if it involves", THOUGHTFUL],
      ["Are you sure there's nothing", NEUTRAL], ["Well...", NEUTRAL],
      ["There is one thing", DEFAULT_EXPRESSION], ["Do you mean the rune", NEUTRAL],
      ["You know of that?!?", SURPRISED], ["Thank you Alain", HAPPY],
    ]],
  ]);

  function handleDialogueLine(event) {
    event.text = fillPlaceholders(event.player, event.text);
    if (event.npcId === LYRA_NPC_ID) event.text = event.text.replace(" \u2013 ", " - ");
    const head = gardenHeads.get(event.npcId)?.find(([prefix]) => event.text.startsWith(prefix));
    if (head) event.expression = head[1];
    // The Wiki writes some of her lines as "Ellamaria:"; live's name label is always "Queen Ellamaria" (e.g. tick 6880).
    if (event.step?.speaker === "Ellamaria") event.speakerName = "Queen Ellamaria";
    // The Wiki writes the Queen's "One suggests you learn a little patience" outside its conditions; live says it only
    // while something is unfinished (tick 6897) and goes from "One finds that hard to believe" to "Oh yes" once
    // everything is grown and placed (7690).
    if (String(event.text).startsWith(PATIENCE_LINE) && unfinishedPatches(event.player).length === 0 && statuesPlaced(event.player)) {
      event.skip = true;
      return;
    }
    if (event.npcId === ALAIN_NPC_ID && event.text.startsWith("You know of that?!?")) {
      event.before = () => {
        if (!event.player.isLeavingWorld?.() && gardenStep(event.player, VARBIT_BERNALD, 5) === 2) vset(event.player, VARBIT_BERNALD, 3);
      };
    }
    // The permission changes on Dantaera's blessing, after the player asks again.
    if (event.npcId === DANTAERA_NPC_ID && event.text.startsWith("Do so with my blessing")) {
      event.before = () => {
        if (!event.player.isLeavingWorld?.() && gardenStep(event.player, VARBIT_DANTAERA, 2) === 0) vset(event.player, VARBIT_DANTAERA, 1);
      };
    }
    // Brother Althric's varbit goes to 1 as his Charm answer shows (recording tick 2560).
    if (event.npcId === BROTHER_ALTHRIC_NPC_ID && String(event.text).startsWith(ALTHRIC_NONSENSE) && vget(event.player, VARBIT_ALTHRIC) < 1) {
      vset(event.player, VARBIT_ALTHRIC, 1);
      return;
    }
    if (KING_ROALD_NPC_IDS.has(event.npcId) && String(event.text).startsWith(ROALD_LEAD_ON) && stage(event.player) === STAGE_FETCH_ROALD) {
      const { player } = event;
      event.after = () => finale.play(player, finishQuest);
      return;
    }
    if (!WISE_OLD_MAN_NPC_IDS.has(event.npcId)) return;
    const { player, npcId, npc } = event;
    // Worlds 550 and 325, the story leading into interface 133 and the three verdict lines.
    if (event.text.startsWith("Fenkenstrain probably found the ring")) event.expression = CALM;
    else if (event.text.startsWith("So what you are telling me is that nobody")) event.expression = NEAR_TEARS;
    else if (event.text.startsWith("...he would naturally") || event.text.startsWith("I could activate the power")) event.expression = DEFAULT_EXPRESSION;
    else if (event.text.startsWith("Still - it doesn't inspire") || event.text === "Okay, go ahead...") event.expression = DISTRESSED;
    else if (event.text === "Okay, I've answered your questions - what's the verdict?") {
      event.expression = ASK_VERDICT;
      event.boxes = [event.text.replace("the verdict?", "the<br>verdict?")];
    } else if (event.text === "Mmmm, it was close but..") event.expression = EVIL;
    else if (event.text.startsWith("... Congratulations! You have clearly")) event.expression = CONGRATULATIONS;

    if (event.text === RETAKE_LINE) {
      event.after = () => talks.play(player, npcId, WISE_OLD_MAN_VARIANT, npc, { select: testSteps, diplomacy: true });
    } else if (stage(player) === STAGE_RING_WANTED && String(event.text).startsWith(RING_STORY_LINE)) {
      event.after = () => talks.play(player, npcId, WISE_OLD_MAN_VARIANT, npc, { select: storyAfterRing, diplomacy: true });
    }
  }

  // ==========================================================================
  // The diplomacy test
  // ==========================================================================

  /** The main conversation's steps from the test on: a retake replays them (the retake's own jump lost its target). */
  function testSteps(steps) {
    const find = (list) => {
      if (!Array.isArray(list)) return null;
      const at = list.findIndex((step) => step?.id === TEST_STEP_ID);
      if (at >= 0) return list.slice(at);
      for (const step of list) {
        const found = find(step?.steps) ?? (Array.isArray(step?.options) ? step.options.map((option) => find(option?.steps)).find(Boolean) : null);
        if (found) return found;
      }
      return null;
    };
    return find(steps) ?? steps;
  }

  /** The main conversation after its first line of the ring's story: the returned ring's story goes on there. */
  function storyAfterRing(steps) {
    const find = (list) => {
      if (!Array.isArray(list)) return null;
      const at = list.findIndex((step) => step?.type === "line" && String(step.text ?? "").startsWith(RING_STORY_LINE));
      if (at >= 0) return list.slice(at + 1);
      for (const step of list) {
        const found = find(step?.steps) ?? (Array.isArray(step?.options) ? step.options.map((option) => find(option?.steps)).find(Boolean) : null);
        if (found) return found;
      }
      return null;
    };
    return find(steps) ?? steps;
  }

  /** The last answer: both outcomes reach 30 before the verdict (worlds 550 and 325, ticks 953 and 837). */
  function finishTest(player, success) {
    if (success) passed.set(player, player.getDialogueManager().getOwner());
    else passed.delete(player);
    if (Object.hasOwn(stateOf(player).f, "quiz")) {
      delete stateOf(player).f.quiz;
      saveState(player);
    }
    if (stage(player) < STAGE_TEST_TAKEN) quest.setStage(player, STAGE_TEST_TAKEN);
  }

  // Wiki, Enchanting the Ring of Charos. Only the test consumes spare unenchanted
  // rings. Completion and later recovery use activateRing without this cleanup.
  function removeSpareRings(player) {
    const inventory = player.getInventory();
    const heldCount = inventory.getAmount(RING_OF_CHAROS);
    if (heldCount > 0) inventory.deleteNumber(RING_OF_CHAROS, heldCount);
    // Refresh only once, since reconfiguring a bank can renumber later tabs.
    let changed = false;
    for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
      if (tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
      const bank = player.getBank(tab);
      const count = bank.getAmount(RING_OF_CHAROS);
      if (count > 0) {
        bank.deleted(RING_OF_CHAROS, count, false);
        changed = true;
      }
    }
    if (changed) player.getBank(0).refreshItems();
  }

  /** The Wise Old Man passes his hand over the ring: it turns into the activated ring and the quest moves on. */
  function activateForPass(event) {
    const { player } = event;
    const owner = passed.get(player);
    passed.delete(player);
    if (!owner || player.getDialogueManager().getOwner() !== owner || !talks.consumeVerdict(player, owner)
      || stage(player) !== STAGE_TEST_TAKEN || !hasRingEquippedOrHeld(player)) {
      event.handled = true;
      event.end = true;
      return;
    }
    event.box = { items: [RING_OF_CHAROS_A] };
    const worn = wearing(player, RING_OF_CHAROS);
    quest.setStage(player, STAGE_BUILDING);
    activateRing(player);
    removeSpareRings(player);
    if (worn) player.getEquipment().refreshItems();
  }

  // ==========================================================================
  // Dialogue actions (receives, cutscene text, completion)
  // ==========================================================================

  function handleAction(event) {
    const { player, stepId, kind } = event;
    if (kind === "message" && event.step) {
      event.step.text = fillPlaceholders(player, event.step.text);
    }
    if (SILENT_ACTION_IDS.has(stepId) || TEST_QUESTION_IDS.has(stepId)) {
      event.handled = true;
      return;
    }
    if (stepId === TEST_STEP_ID) {
      event.handled = true;
      passed.delete(player);
      if (!eligibleForTest(player)) event.end = true;
      else event.wait = (resume) => quiz.start(player, resume);
      return;
    }
    if (ACTIVATION_MESSAGE_IDS.has(stepId)) {
      activateForPass(event);
      return;
    }
    // The gardeners' hand-overs are item boxes with their seeds (recording ticks 3632, 3770, 4748, 5744).
    const handedOver = HANDOVER_BOXES.get(stepId);
    if (handedOver !== undefined) event.box = { items: [handedOver === ORCHID_PINK_SEED ? orchidSeedsLacking(player)[0] ?? handedOver : handedOver] };
    // The White Tree's shoot (recording ticks 2441-2449): on continuing her line, garden_cut_shoot and
    // farming_prune; 4 ticks later the game message, varbit 976 and the shoot.
    if (stepId === SHOOT_CUT_STEP) {
      event.handled = true;
      event.end = true;
      const { slot, itemId, tool, result } = ctxOf(player);
      const inventory = player.getInventory();
      const eligible = () => gardenStep(player, VARBIT_DANTAERA, 2) === 1
        && stage(player) === STAGE_BUILDING && !hasWhiteTreeShoot(player) && !inventory.isFull();
      if (result !== "first" || !eligible() || inventory.getItems()[slot] !== tool) return;
      const valid = beginAttempt(player, slot, itemId, SHOOT_CUT_TICKS);
      if (!valid) return;
      player.performAnimation(new Animation(SHOOT_CUT_SEQ));
      player.getPacketSender().sendSound(SHOOT_CUT_SOUND, 1, 0);
      TaskManager.submit(new CountdownTask(player, SHOOT_CUT_TICKS, () => {
        if (!valid() || !eligible()) return;
        give(player, WHITE_TREE_SHOOT, 1);
        player.sendMessage("You cut a shoot from the White Tree.");
        vset(player, VARBIT_DANTAERA, 2);
      }));
      return;
    }
    switch (stepId) {
      case "m-VVpe":
        event.handled = true;
        if (stage(player) === 0) startQuest(player);
        if (!hasList(player)) give(player, LIST, 1);
        return;
      case "uPDn0-": case "tvi1Yf":
        event.handled = true;
        if (!hasList(player)) give(player, LIST, 1);
        return;
      case "16ihMw":
        event.handled = true;
        if (!held(player, TROLLEY)) give(player, TROLLEY, 1);
        setFlag(player, "trolley", true);
        return;
      case "StZldH": case "TrqkBK":
        event.handled = true;
        if (vget(player, VARBIT_ELSTAN) >= 4) return;
        // The current transcript's receive step follows the grown-in-this-patch branch.
        if (stepId === "TrqkBK" && !marigoldReady(player)) return;
        if (held(player, MARIGOLDS)) player.getInventory().deleteNumber(MARIGOLDS, 1);
        give(player, DELPHINIUM_SEED, 4);
        vset(player, VARBIT_ELSTAN, 4);
        return;
      case "Raq_4r":
        event.handled = true;
        give(player, DELPHINIUM_SEED, 4);
        return;
      case "xtrEsF": case "4ywXs4":
        event.handled = true;
        for (const seed of orchidSeedsLacking(player)) give(player, seed, 3);
        vset(player, VARBIT_LYRA, 3);
        return;
      case "3TZclu": case "G67zgV":
        event.handled = true;
        give(player, SNOWDROP_SEED, 4);
        vset(player, VARBIT_KRAGEN, 3);
        return;
      case "i06M8V": case "WFJQ9O":
        event.handled = true;
        give(player, VINE_SEED, 4);
        vset(player, VARBIT_BERNALD, 5);
        return;
      case "UV3jly":
        event.handled = true; // Statues.place hands the trolley back
        return;
      case "JSUqhR":
        event.handled = true; // complete() sends the same line once
        return;
      case "SqRZd7":
        event.handled = true;
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      default:
        void kind;
        return;
    }
  }

  // ==========================================================================
  // Trolley and statues
  // ==========================================================================

  function removeTrolley(player) {
    const npc = trolleys.get(player);
    if (npc) api.removeNpc(npc);
    trolleys.delete(player);
  }

  function spawnTrolley(player, x, y) {
    removeTrolley(player);
    const npc = api.spawnNpc({
      id: GARDEN_TROLLEY_MULTI_NPC,
      x,
      y,
      z: 0,
      owner: player,
      ownerOnly: true,
      wanderRadius: 0,
    });
    if (npc) {
      npc.setScriptedMovement?.(true);
      // A pulled trolley finishes on the player's tile. It obeys map clipping,
      // but is movable scenery rather than a monster blocked by other actors.
      npc.setFlag(api.core.NPC.WALK_THROUGH_ENTITIES_FLAG);
      trolleys.set(player, npc);
    }
    return npc;
  }

  function handleNpcInteraction(event) {
    const { player, npcId, npc } = event;
    const click = Number(event.clickType) | 0;
    // A finale cut short (a logout in it) plays again when the player talks to Roald.
    if (click === 1 && KING_ROALD_NPC_IDS.has(npcId) && flag(player, "roald") && stage(player) === STAGE_FETCH_ROALD
      && !finale.isPlaying(player)) {
      event.handled = true;
      finale.play(player, finishQuest);
      return;
    }
    const option = String(event.definition?.getActions?.()?.[click - 1] ?? "").toLowerCase();

    if (option === "talk-to" && npcId === BERNALD_NPC_ID && stage(player) >= STAGE_BUILDING) {
      if (player.isLeavingWorld?.()) {
        event.handled = true;
        return;
      }
      const variant = selectVariant(event);
      if (variant) {
        event.handled = true;
        talks.play(player, npcId, variant, npc, { garden: true });
      }
      return;
    }

    if (option === "talk-to" && WISE_OLD_MAN_NPC_IDS.has(npcId) && stage(player) < STAGE_BUILDING) {
      const variant = selectVariant(event);
      if (variant && talks.play(player, npcId, variant, npc, { diplomacy: true })) event.handled = true;
      return;
    }

    if (option === "talk-to" && ELLAMARIA_NPC_IDS.has(npcId) && stage(player) === 0) {
      const variant = selectVariant(event);
      if (talks.play(player, npcId, variant, npc)) event.handled = true;
      return;
    }

    if (TROLLEY_CONTENT_IDS.has(npcId)) {
      const cargo = vget(player, VARBIT_TROLLEY);
      if (cargo === 0) return;
      if (["push", "pull", "big-push"].includes(option)) {
        event.handled = true;
        statues.move(player, npc, option);
        return;
      }
      if (option !== "place") return;
      event.handled = true;
      // Placement is handled directly: the Saradomin variant nests its place
      // conditions after an END step inside the "-McVRu" branch, so the
      // transcript can never reach them.
      statues.place(player, npc);
      return;
    }

    // The Farming service claims Talk-to for every pay-gardener near a patch
    // (Elstan, Lyra, Kragen, Dantaera and Alain all advertise Pay), so during
    // the garden phase this quest takes the conversation first; before then the
    // hook falls through so the farming service still owns them for everyone
    // else.
    if (option !== "talk-to" || !GARDENER_NPC_IDS.has(npcId)) return;
    if (stage(player) < STAGE_BUILDING) return;
    const variant = gardenerTalkVariant(player, npcId);
    if (!variant) return;
    event.handled = true;
    interaction.delete(player);
    refreshGrowth(player);
    if (npcId !== ELSTAN_NPC_ID) {
      talks.play(player, npcId, variant, npc, { garden: true });
      return;
    }
    startTranscript(api, player, npcId, PAGE, variant, variant === ELSTAN_LATER ? elstanLaterMenu : undefined, npc ?? null);
  }

  function handleUseTrolleyOnStatue(event, site) {
    const { player } = event;
    event.handled = true;
    if (stage(player) < STAGE_BUILDING) return;
    if (vget(player, site.varbit) !== 0 || vget(player, VARBIT_TROLLEY) !== 0) return;
    if (!held(player, TROLLEY)) return;
    // The first time at Falador's statue the guards' cutscene plays and loads the trolley itself (recording ticks
    // 6513-6672); varbit 962 records it was seen, and a later load is the plain sequence (not recorded).
    if (site === STATUE_SARADOMIN && vget(player, VARBIT_CUTSCENE_SEEN) === 0) {
      falador.play(player, (loaded) => statues.loaded(loaded, site));
      return;
    }
    statues.load(player, site);
  }

  // ==========================================================================
  // Item on object
  // ==========================================================================

  function handleItemOnObject(event) {
    const { player, itemId, objectId, location } = event;
    convertSapling(player);
    if (itemId === TROLLEY) {
      if (objectId === FALADOR_STATUE) return handleUseTrolleyOnStatue(event, STATUE_SARADOMIN);
      if (objectId === LUMBRIDGE_STATUE) return handleUseTrolleyOnStatue(event, STATUE_KING);
      if (objectId === LUMBRIDGE_QUEEN_STATUE && stage(player) >= STAGE_BUILDING) {
        event.handled = true;
        setCtx(player, { kind: "statue", site: "lumbridge-queen" });
        startTranscript(api, player, CUTSCENE_NPC_ID, PAGE, STATUE_KING.useVariant);
      }
      return;
    }
    if (objectId === ICE_MOUNTAIN_WHITE_TREE) return cutWhiteTreeShoot(event);
    if (objectId === BURTHORPE_VINES && inArea(location, BURTHORPE_VINE_AREA)) {
      return useItemOnVines(event);
    }
    if (objectId === EDGEVILLE_WELL && inArea(location, EDGEVILLE_WELL_AREA)) {
      return useItemOnWell(event);
    }
    const patch = GARDEN_PATCH_BY_OBJECT.get(objectId);
    if (patch) return useItemOnGardenPatch(event, patch);
    // The three gardener crop tasks run on real Farming patches: record the
    // planting so the gardener conversations know it happened, and let the
    // Farming plugin do the actual planting.
    if (itemId === MARIGOLD_SEED && inArea(location, ELSTAN_PATCH_AREA)) {
      if (stage(player) >= STAGE_BUILDING && timerOf(player, "elstan") === 0) setTimer(player, "elstan", Date.now());
      return;
    }
    if (itemId === ONION_SEED && inArea(location, LYRA_PATCH_AREA)) {
      if (stage(player) >= STAGE_BUILDING && timerOf(player, "lyra") === 0) {
        setTimer(player, "lyra", Date.now());
        scheduleCropNotice(player);
      }
      return;
    }
    if (itemId === CABBAGE_SEED && inArea(location, KRAGEN_PATCH_AREA)) {
      if (stage(player) >= STAGE_BUILDING && timerOf(player, "kragen") === 0) {
        setTimer(player, "kragen", Date.now());
        scheduleCropNotice(player);
      }
      return;
    }
  }

  function showPlantingStep(player, kind) {
    setCtx(player, { kind });
    startTranscript(api, player, NpcIdentifiers.QUEEN_ELLAMARIA, PAGE, "planting-the-seeds");
  }

  function useItemOnGardenPatch(event, patch) {
    const { player, itemId } = event;
    event.handled = true;
    if (stage(player) < STAGE_BUILDING) return;

    if (patch.objectId === ORCHID_POT_PINK || patch.objectId === ORCHID_POT_YELLOW) {
      const expected = patch.objectId === ORCHID_POT_PINK ? ORCHID_PINK_SEED : ORCHID_YELLOW_SEED;
      const other = patch.objectId === ORCHID_POT_PINK ? ORCHID_YELLOW_SEED : ORCHID_PINK_SEED;
      if (COMPOSTS.has(itemId)) return patches.compostPot(player, patch, itemId);
      if (itemId === FILLED_PLANT_POT) return showPlantingStep(player, "pot-soil");
      if (itemId === other) return showPlantingStep(player, "pot-wrong-seeds");
      if (itemId === expected) {
        if (vget(player, patch.varbit) < 1) return showPlantingStep(player, "pot-seeds-first");
        return patches.plant(player, patch, itemId);
      }
      return;
    }
    if (WATERING_CANS.has(itemId)) return showPlantingStep(player, "plant-water");
    if (COMPOSTS.has(itemId)) return showPlantingStep(player, "plant-compost");
    if (itemId === ItemIdentifiers.SPADE) return showPlantingStep(player, "plant-spade");
    if (itemId === patch.seed) return patches.plant(player, patch, itemId);
    // The watered shoot turns into the sapling on the next item-on-object use;
    // the click still carries the watered id, so accept it once the conversion ran.
    if (patch.seed === WHITE_TREE_SAPLING && itemId === WHITE_TREE_SHOOT_WATERED &&
        held(player, WHITE_TREE_SAPLING)) {
      return patches.plant(player, patch, WHITE_TREE_SAPLING);
    }
  }

  function useItemOnVines(event) {
    const { player, itemId } = event;
    const value = gardenStep(player, VARBIT_BERNALD, 5);
    if (itemId === PLANT_CURE && value === 1) {
      event.handled = true;
      cures.treat(player, event.itemSlot ?? -1, false);
      return;
    }
    if (itemId === STRONG_PLANT_CURE && value === 3) {
      event.handled = true;
      cures.treat(player, event.itemSlot ?? -1, true);
    }
  }

  function cutWhiteTreeShoot(event) {
    const { player, itemId } = event;
    if (!SECATEURS_ITEMS.has(itemId)) return;
    if (stage(player) < STAGE_BUILDING) return;
    event.handled = true;
    const value = gardenStep(player, VARBIT_DANTAERA, 2);
    if (!value || stage(player) !== STAGE_BUILDING) return;
    const slot = event.itemSlot, tool = player.getInventory().getItems()[slot];
    if (tool?.getId() !== itemId) return;
    const result = hasWhiteTreeShoot(player) ? "have" : value === 2 ? "again" : "first";
    setCtx(player, { kind: "shoot", result, slot, tool, itemId });
    talks.play(player, DANTAERA_NPC_ID, "talking-to-dantaera-getting-the-white-tree-shoot", null, { garden: true });
  }

  /** The ring down the well and fishing it back play as recorded (Well unit); the refusals stay the Wiki's lines. */
  function useItemOnWell(event) {
    const { player, itemId } = event;
    const ring = itemId === RING_OF_CHAROS || itemId === RING_OF_CHAROS_A;
    if (!ring && !FISHING_RODS.has(itemId) && itemId !== OILY_FISHING_ROD) return;
    event.handled = true;
    const inWell = gardenStep(player, VARBIT_RING_IN_WELL, 1);
    const althric = gardenStep(player, VARBIT_ALTHRIC, 2);
    if (inWell === undefined || althric === undefined) return;
    const use = ring ? "ring" : itemId === OILY_FISHING_ROD ? "oily" : "rod";
    if (althric >= 1 && use === "ring" && !inWell) return well.throwRing(player, itemId, event.itemSlot);
    if (althric >= 1 && use === "rod" && inWell) return well.fish(player, event.itemSlot, itemId);
    setCtx(player, { kind: "althric-well", use, inWell, althric });
    startTranscript(api, player, BROTHER_ALTHRIC_NPC_ID, PAGE, "talking-to-brother-althric-the-edgeville-well");
  }

  /** The fished ring: into the pack, or onto the player's tile when it is full. */
  function deliverRing(player) {
    // One ring only: a player who has another (carried, worn or banked, as the quest's reward may have given) keeps that.
    if (!hasCharosAnywhere(player)) {
      player.getInventory().forceAdd(player, new Item(RING_OF_CHAROS_A, 1));
    }
  }

  // ==========================================================================
  // Item on item
  // ==========================================================================

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    const isPair = (a, b) => pair.has(a) && pair.has(b) && usedItemId !== usedWithItemId;

    if (cures.combine(event)) {
      event.handled = true;
      return;
    }
    // Potting and watering the shoot: a spam line each, the item swapped on the same tick (recording ticks 2454, 2457).
    if (isPair(WHITE_TREE_SHOOT, FILLED_PLANT_POT)) {
      event.handled = true;
      player.getInventory().deleteNumber(WHITE_TREE_SHOOT, 1);
      player.getInventory().deleteNumber(FILLED_PLANT_POT, 1);
      player.getInventory().adds(WHITE_TREE_SHOOT_POTTED, 1);
      player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You sow a White Tree shoot in the plantpot.<br>It needs watering before it will grow.");
      return;
    }
    const waterOnShoot =
      (usedItemId === WHITE_TREE_SHOOT_POTTED && WATERING_CANS.has(usedWithItemId)) ||
      (usedWithItemId === WHITE_TREE_SHOOT_POTTED && WATERING_CANS.has(usedItemId));
    if (waterOnShoot) {
      event.handled = true;
      // One charge from the can used, as Farming pours it (watering_can_8 -> 7 at tick 2457).
      const slot = usedItemId === WHITE_TREE_SHOOT_POTTED ? event.usedWithItemSlot : event.usedItemSlot;
      const pour = { player, slot, used: false };
      api.emitCustomEvent("farming:use-water", pour);
      if (!pour.used) {
        player.sendMessage("You need to fill the watering can first.");
        return;
      }
      player.getInventory().deleteNumber(WHITE_TREE_SHOOT_POTTED, 1);
      player.getInventory().adds(WHITE_TREE_SHOOT_WATERED, 1);
      player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You water the plantpot.");
      setTimer(player, "sapling", Date.now());
      return;
    }
  }

  // ==========================================================================
  // Item on NPC
  // ==========================================================================

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (!ELLAMARIA_NPC_IDS.has(npcId)) return;
    if (itemId === LIST || itemId === TROLLEY) {
      event.handled = true;
      setCtx(player, { kind: "queen-use" });
      startTranscript(api, player, npcId, PAGE, "starting-off-talking-to-queen-ellamaria-again");
      return;
    }
    let seed;
    if (itemId === WHITE_TREE_SAPLING) seed = "sapling";
    else if (itemId === DELPHINIUM_SEED) seed = "delphinium";
    else if (itemId === ORCHID_PINK_SEED || itemId === ORCHID_YELLOW_SEED) seed = "orchid";
    else if (itemId === VINE_SEED) seed = "vine";
    else if (itemId === ROSE_WHITE_SEED || itemId === ROSE_RED_SEED || itemId === ROSE_PINK_SEED) seed = "rose";
    else if (itemId === SNOWDROP_SEED) seed = "snowdrop";
    else return;
    event.handled = true;
    setCtx(player, { kind: "queen-seeds", seed });
    startTranscript(api, player, npcId, PAGE, "talking-to-ellamaria-with-the-seeds");
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function handleObjectInteraction(event) {
    const { player, objectId, clickType } = event;
    const option = String(event.definition?.getInteractions?.()?.[clickType - 1] ?? "").toLowerCase();
    // The client sends the patches' multiloc base: op1 rakes the weeds, op2 is Inspect (capture ticks 185, 5916-6177).
    const palacePatch = GARDEN_PATCH_BY_OBJECT.get(objectId);
    // The Queen's Inspect lines belong to the started quest (the Wiki's "Starting off"). Inspect outside it, raking
    // before the start and Take-seed before Brother Althric's part are not recorded: OSRS's default line answers them.
    const questOpen = stage(player) >= STAGE_SENT_TO_WOM && stage(player) < STAGE_COMPLETE;
    const unrecorded = () => {
      event.handled = true;
      player.sendMessage("Nothing interesting happens.");
    };
    if (palacePatch && clickType === 2 && !questOpen) return unrecorded();
    if (palacePatch && clickType === 1 && stage(player) < STAGE_SENT_TO_WOM) return unrecorded();
    if (palacePatch && clickType === 2) {
      event.handled = true;
      setCtx(player, { kind: "inspect", target: patches.INSPECT_TARGETS[palacePatch.key] });
      startTranscript(api, player, NpcIdentifiers.QUEEN_ELLAMARIA, PAGE, "starting-off-inspecting-the-plantpots");
      return;
    }
    // The grown White Tree's op1 is Pick-fruit; the client still sends the patch's base id (recording tick 8324).
    if (objectId === PATCH_WHITE_TREE && clickType === 1 && vget(player, VARBIT_WHITE_TREE) >= WHITE_TREE_GROWN) {
      const location = event.object?.getLocation?.() ?? new Location(event.x ?? 0, event.y ?? 0, 0);
      event.handled = true;
      pickWhiteTreeFruit(player, location);
      return;
    }
    if (palacePatch && clickType === 1 && !patches.POTS.has(palacePatch.key) && stage(player) >= STAGE_SENT_TO_WOM) {
      event.handled = true;
      patches.startRake(player, palacePatch);
      return;
    }
    if (objectId === GARDEN_SARADOMIN_STATUE || objectId === GARDEN_KING_STATUE) {
      if (option !== "inspect") return;
      event.handled = true;
      setCtx(player, { kind: "inspect", target: objectId === GARDEN_SARADOMIN_STATUE ? "south" : "north" });
      startTranscript(api, player, NpcIdentifiers.QUEEN_ELLAMARIA, PAGE, "starting-off-inspecting-the-statue-plinth");
      return;
    }
    if (objectId === ROSES_RED || objectId === ROSES_PINK || objectId === ROSES_WHITE) {
      if (option !== "take-seed") return;
      if (stage(player) < STAGE_BUILDING) return unrecorded();
      event.handled = true;
      pickRoseSeeds(player, objectId);
    }
  }

  /**
   * Take-seed on the Monastery's rosebushes (recording ticks 2688-2732): Brother Althric stops the
   * player while they still carry the ring (Wiki) and talks once after it is gone (down the well or destroyed);
   * after that, garden_picking on arrival and 2 ticks later four seeds, the pick sound and an item
   * box naming the bush's own colour (the Wiki transcript has red and pink swapped).
   */
  const ROSE_BUSHES = new Map([
    [ROSES_RED, ["red", ROSE_RED_SEED]],
    [ROSES_PINK, ["pink", ROSE_PINK_SEED]],
    [ROSES_WHITE, ["white", ROSE_WHITE_SEED]],
  ]);
  const ROSE_PICK_SEQ = 2577; // garden_picking
  const ROSE_PICK_SOUND = 2581; // pick
  const ROSE_PICK_DELAY = 2;
  const ROSE_SEEDS = 4;
  /** Brother Althric's varbit reaches 2 as he lets the player take seeds (recording tick 2695). */
  const ALTHRIC_PERMITS = 2;
  const roseTasks = new WeakMap();

  function carriesRing(player) {
    return [RING_OF_CHAROS, RING_OF_CHAROS_A].some((id) => held(player, id) || wearing(player, id));
  }

  function pickRoseSeeds(player, objectId) {
    if (stage(player) < STAGE_BUILDING || roseTasks.get(player)) return;
    const [bush, seed] = ROSE_BUSHES.get(objectId);
    // Holding this bush's seeds, the bush has none (recording ticks 3196, 3203: seeds held, the ring back, 977 = 2).
    // The recording can't tell this from "the ring back after permission"; the Wiki covers neither.
    if (player.getInventory().getAmount(seed) > 0) {
      player.sendMessage("There doesn't seem to be any seeds on this rosebush.");
      return;
    }
    // Before his Charm talk (977 = 1, recording tick 2560) Brother Althric hasn't been met: not recorded, the default line.
    if (vget(player, VARBIT_ALTHRIC) < 1) {
      player.sendMessage("Nothing interesting happens.");
      return;
    }
    // While the player carries the ring he warns them off (Wiki); once it is gone he talks once and permits.
    if (carriesRing(player) || vget(player, VARBIT_ALTHRIC) < ALTHRIC_PERMITS) {
      if (!carriesRing(player)) vset(player, VARBIT_ALTHRIC, ALTHRIC_PERMITS);
      setCtx(player, { kind: "althric-pick" });
      startTranscript(api, player, BROTHER_ALTHRIC_NPC_ID, PAGE, "talking-to-brother-althric-talking-to-brother-althric-again");
      return;
    }
    const inventory = player.getInventory();
    if (inventory.isFull()) {
      player.sendMessage("You don't have enough inventory space to do that.");
      return;
    }
    player.performAnimation(new Animation(ROSE_PICK_SEQ));
    const task = new CountdownTask(player, ROSE_PICK_DELAY, () => {
      roseTasks.delete(player);
      if (player.isRegistered?.() === false) return;
      inventory.adds(seed, ROSE_SEEDS);
      player.getPacketSender().sendSound(ROSE_PICK_SOUND, 1, 0);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new ItemStatementDialogue(0, seed, `You take some seeds from the ${bush} rosebush.`)));
    });
    roseTasks.set(player, task);
    TaskManager.submit(task);
  }

  // ==========================================================================
  // Login / timing
  // ==========================================================================

  function sendSubVarbits(player) {
    const sender = player.getPacketSender();
    for (const [id, value] of Object.entries(stateOf(player).v)) {
      const numeric = Number(id);
      if (Number.isFinite(numeric) && (value | 0) !== 0) sender.sendVarbit(numeric, value | 0);
    }
  }

  function handleLogin({ player }) {
    removeTrolley(player);
    refreshGrowth(player);
    const cargo = vget(player, VARBIT_TROLLEY);
    if (cargo !== 0) {
      const site = STATUE_BY_VARBIT.get(cargo);
      if (site) {
        // The Wiki says logging out resets an unfinished statue haul; Ellamaria
        // can issue a replacement trolley through the existing receipt action.
        vset(player, site.varbit, 0);
        vset(player, VARBIT_TROLLEY, 0);
        refreshPatchObjects(player, site.sourceObject, [[site.objectTile.x, site.objectTile.y]]);
      }
    }
    forgetEarlyCrops(player);
    sendSubVarbits(player);
    refreshQuestList(player);
    scheduleCropNotice(player);
  }

  /** The login bootstrap can clobber varps (553/554) that carry the sub-varbits. */
  function handleBootstrap({ player }) {
    sendSubVarbits(player);
    refreshGrowth(player);
  }

  function handleLogout({ player }) {
    passed.delete(player);
    talks.stop(player);
    statues.stop(player); // first: a statue going up still needs its trolley
    removeTrolley(player);
    cancelAttempt({ player });
    well.stop(player);
    stopWhiteTreeFruitTask(player);
    patches.stop(player);
    cropNotices.get(player)?.stop?.();
    cropNotices.delete(player);
    stateCache.delete(player);
    interaction.delete(player);
  }

  function handleDisconnect({ player }) {
    well.stop(player);
    cancelAttempt({ player });
    passed.delete(player);
    talks.stop(player);
    stopWhiteTreeFruitTask(player);
    patches.stop(player);
  }

  function handleAdvanceTime(event) {
    const { player, ms } = event;
    if (!player || !Number.isFinite(ms) || ms <= 0) return;
    const state = stateOf(player);
    let moved = false;
    const shift = (timers) => {
      for (const key of Object.keys(timers)) {
        const value = Number(timers[key]) || 0;
        if (value > 0) {
          timers[key] = Math.max(1, value - ms);
          moved = true;
        }
      }
    };
    shift(state.t);
    if (state.t.gp && typeof state.t.gp === "object") shift(state.t.gp);
    if (state.t.wk && typeof state.t.wk === "object") shift(state.t.wk);
    if (state.t.gd && typeof state.t.gd === "object") shift(state.t.gd);
    if (!moved) return;
    saveState(player);
    refreshGrowth(player);
    // The reminder was timed for the old clock: due now, it comes on the next tick.
    scheduleCropNotice(player);
    if (Array.isArray(event.handledBy)) event.handledBy.push("GardenOfTranquillity");
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function taskLine(done, open, closed) {
    return done ? `<str>${closed}</str>` : open;
  }

  function buildJournal(player, questHandle) {
    const current = questHandle.getStage(player);
    if (current >= STAGE_COMPLETE) {
      return [
        "<str>Queen Ellamaria asked me to build a garden of tranquillity in</str>",
        "<str>the garden of Varrock Palace.</str>",
        "<str>I gathered the plants and moved the two statues, and King Roald</str>",
        "<str>was delighted (after the Queen insisted).</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (current >= STAGE_FETCH_ROALD) {
      return [
        "<str>Queen Ellamaria asked me to build a garden of tranquillity in</str>",
        "<str>the garden of Varrock Palace.</str>",
        "",
        "I should bring <col=800000>King Roald</col> to see the finished garden.",
      ];
    }
    if (current >= STAGE_BUILDING) {
      const lines = [
        "<str>The Wise Old Man activated my Ring of Charos.</str>",
        "",
        "I need to help the gardeners, plant the palace patches and move",
        "the two statues into the garden:",
        taskLine(vget(player, VARBIT_ELSTAN) >= 4, "I still need to grow marigolds for Elstan.", "I have Elstan's delphinium seeds."),
        taskLine(vget(player, VARBIT_LYRA) >= 3, "I still need to grow onions for Lyra.", "I have Lyra's orchid seeds."),
        taskLine(vget(player, VARBIT_KRAGEN) >= 3, "I still need to grow cabbages for Kragen.", "I have Kragen's snowdrop seeds."),
        taskLine(vget(player, VARBIT_DANTAERA) >= 2, "I need a shoot from the White Tree.", "I have the White Tree shoot."),
        taskLine(vget(player, VARBIT_ALTHRIC) >= 2, "I need rose seeds from Brother Althric.", "I have the rose seeds."),
        taskLine(vget(player, VARBIT_BERNALD) >= 5, "I need to cure Bernald's vines.", "I have the Burthorpe vine seeds."),
        taskLine(statuesPlaced(player), "I still need to move the two statues to the garden.", "Both statues stand in the garden."),
      ];
      const notPlanted = GARDEN_PATCHES.filter((patch) => patchTimer(player, patch.objectId) === 0);
      if (notPlanted.length) {
        lines.push(taskLine(false, "I still need to plant the seed patches.", ""));
      } else {
        lines.push(taskLine(unfinishedPatches(player).length === 0, "The seed patches are still growing.", "All the palace plants are fully grown."));
      }
      return lines;
    }
    if (current >= STAGE_TEST_TAKEN) {
      return [
        "<str>Queen Ellamaria sent me to the Wise Old Man to learn persuasion.</str>",
        "",
        "I took his diplomacy test. I should speak to the Wise Old Man.",
      ];
    }
    if (current >= STAGE_RING_WANTED) {
      return [
        "<str>Queen Ellamaria sent me to the Wise Old Man to learn persuasion.</str>",
        "",
        "He wants to see the <col=800000>Ring of Charos</col> before he will help me.",
      ];
    }
    if (current >= STAGE_SENT_TO_WOM) {
      return [
        "<str>Queen Ellamaria gave me a list of the plants she wants growing</str>",
        "<str>in her new garden.</str>",
        "",
        "I should ask the <col=800000>Wise Old Man</col> in Draynor Village",
        "about diplomacy and persuasion.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Queen Ellamaria</col>",
      "in the garden of <col=800000>Varrock Palace</col>.",
      "",
      "I need level 25 Farming and to have completed <col=800000>Creature of</col>",
      "<col=800000>Fenkenstrain</col>.",
    ];
  }

  /** The finale's end: live completes the quest on the continue of the Queen's fourth line (recording tick 8032). */
  function finishQuest(player) {
    if (!quest.isComplete(player)) quest.complete(player);
  }

  function grantReward(player) {
    activateRing(player);
    // The tree is bare at completion; fruit starts on the next growth tick (capture ticks 8032, 8181).
    TaskManager.submit(new CountdownTask(player, 1, () => refreshGrowth(player)));
    player.getSkillManager().addExperiences(Skill.FARMING, 5000);
    const inventory = player.getInventory();
    inventory.forceAdd(player, new Item(ACORN, 1));
    inventory.forceAdd(player, new Item(APPLE_TREE_SEED, 1));
    inventory.forceAdd(player, new Item(GUAM_SEED, 5));
    inventory.forceAdd(player, new Item(COMPOST_POTION_4, 1));
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(STATE_ATTRIBUTE);

  function eligibleForTest(player) {
    return [STAGE_SENT_TO_WOM, STAGE_RING_WANTED, STAGE_TEST_TAKEN].includes(stage(player)) && hasRingEquippedOrHeld(player);
  }

  quiz = createQuiz(api, { talks, eligible: eligibleForTest, onFinish: finishTest });
  createList(api, { isDone: listLineDone });
  falador = createFaladorScene(api, {
    onSeen: (player) => vset(player, VARBIT_CUTSCENE_SEEN, 1),
    onTrolley: (player) => {
      const npc = spawnTrolley(player, STATUE_SARADOMIN.source.x, STATUE_SARADOMIN.source.y);
      if (npc) player.getInventory().deleteNumber(TROLLEY, 1);
    },
    // Cut short (a logout or death): the trolley NPC goes; Ellamaria hands out another trolley.
    onAbort: (player) => removeTrolley(player),
  });
  finale = createFinaleScene(api, { eligible: player => stage(player) === STAGE_FETCH_ROALD });
  cures = createCures(api, {
    beginAttempt, gardenStep, vset, VARBIT_BERNALD, refreshVines: (player) => refreshPatchObjects(player, BURTHORPE_VINES, BURTHORPE_VINE_TILES),
    items: {
      PLANT_CURE, STRONG_PLANT_CURE, VIAL: ItemIdentifiers.VIAL, RUNE_ESSENCE, PURE_ESSENCE, HAMMER, PESTLE_AND_MORTAR,
      RUNE_SHARDS, RUNE_DUST,
    },
  });
  well = createWell(api, { beginAttempt, gardenStep, VARBIT_ALTHRIC, vset, VARBIT_RING_IN_WELL, RING: RING_OF_CHAROS_A, deliverRing });
  statues = createStatues(api, {
    sites: { saradomin: STATUE_SARADOMIN, king: STATUE_KING, byCargo: (cargo) => STATUE_BY_VARBIT.get(cargo) },
    stage, statuesPlaced, vget, vset, held, refreshPatchObjects, spawnTrolley, removeTrolley, trolleyOf: (player) => trolleys.get(player),
    TROLLEY, VARBIT_TROLLEY,
  });
  patches = createPatches(api, {
    patches: GARDEN_PATCHES, stateOf, saveState, vget, vset, patchTimer, setPatchTimer, refreshPatchObjects, held,
    onGrowth: refreshGrowth,
  });
  api.onCustomEvent("player:world-input", cancelAttempt);
  api.onCustomEvent("player:interaction-cleared", cancelAttempt);
  api.onCustomEvent("player:input", closeAttempt);
  api.onServerShutdown(stopAttempts);
  api.onCustomEvent("player:world-input", patches.cancelRake);
  api.onCustomEvent("player:world-input", well.cancel);
  api.onCustomEvent("player:interaction-cleared", well.cancel);
  api.onCustomEvent("player:interaction-cleared", patches.cancelRake);

  quest = registerQuest(api, {
    key: "garden_of_tranquillity",
    name: "Garden of Tranquillity",
    varpId: VARP_GARDEN,
    varbitId: VARBIT_GARDEN_QUEST,
    startedValue: STAGE_SENT_TO_WOM,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [77, 128],
    questPoints: 2,
    xpRewards: [{ skillId: Skill.FARMING.getIndex(), amount: 5000, label: "Farming" }],
    // The scroll's own lines and model (recording tick 8032); the items are an acorn, an apple tree seed, 5 guam
    // seeds and supercompost_potion_4 (6470).
    otherRewards: ["An Activated Ring of Charos", "A Supercompost Potion", "Some Seeds"],
    scrollItemId: COMPOST_POTION_4,
    buildJournal,
    onReward: grantReward,
  });

  talks.register();
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:condition", handleConditionEvent);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", dantaeraMenu);
  api.onCustomEvent("npc-dialogue:menu", kragenMenu);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onCustomEvent("farming:planted", plantedQuestCrop);
  api.onCustomEvent("farming:harvested", harvestedQuestCrop);
  api.onCustomEvent("farming:crop-grown", rememberGrownQuestCrop);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcInteraction(handleNpcInteraction);
  api.onCustomEvent("agent:advance-time", handleAdvanceTime);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  // Creature of Fenkenstrain hands the ring back by pickpocket: activated once the Wise Old Man has
  // activated it (Wiki, Ring of Charos), and none while this quest keeps it in the Edgeville well.
  api.onCustomEvent("garden-of-tranquillity:ring", (request) => {
    if (!request?.player) return;
    request.activated = stage(request.player) >= STAGE_BUILDING;
    request.inWell = vget(request.player, VARBIT_RING_IN_WELL) === 1;
  });
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDisconnect(handleDisconnect);

  module.exports._test = {
    cropTaskReady, CROP_TASKS, marigoldReady, onionsGrown, cabbagesGrown,
    WHITE_TREE_MAX_FRUIT, takeWhiteTreeFruit, patches: () => patches,
    VARBIT_WHITE_TREE, WHITE_TREE_FRUIT_TIMER, WHITE_TREE_FRUIT_DUE, whiteTreeFruitCount, refreshWhiteTreeFruit,
    pickWhiteTreeFruit, whiteTreeNextFruitDelayTicks, ensureWhiteTreeFruitTask,
    stopWhiteTreeFruitTask, WhiteTreeFruitTask, refreshGrowth, whiteTreeFruitTasks,
    handleLogout, handleDisconnect, vget, vset, timerOf, setTimer, scheduleCropNotice, cropNotices,
    trolleyOf: (player) => trolleys.get(player), spawnTrolley, statues: () => statues, well: () => well,
  };
};
