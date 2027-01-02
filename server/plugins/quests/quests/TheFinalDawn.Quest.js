/**
 * The Final Dawn (members).
 *
 * The words come from the "The Final Dawn" transcript page (OSRS Wiki); this
 * plugin supplies the variant selector for the quest's NPCs, the prose-condition
 * answers, the temple infiltration (robe check, sermon, passphrase, bed/drawer
 * key + canvas, painting passage, chest + Enforcer fight), the Janus safe-house
 * trap (dog, sack, blackjack), the Teumo basement drink puzzle, the Neypotzli
 * keystone hunt and twins fight, the Crypt of Tonali assault (cultists + Ennius),
 * the sun/moon chambers and the Mokhaiotl archive that completes the quest.
 *
 * Stage varbit: 16663 "vmq4" (varp 4737 "vmq4_primary", bits 0-6). Evidence:
 * scripts/lookup-gameval.ts varbit vmq4 -> varp=4737 bits=0-6; sibling varbits
 * (16664 temple_secret_room_found, 16666 canvas_drawer, 16667
 * temple_draw_unlocked, 16672 janus_sack_given, 16675 sun_puzzle_progress,
 * 16677 moon_puzzle_progress, 16694 lift_activated, 16695-16697 final-chamber
 * inspects) all live in varp 4737/4738, so quest progress is varbit 16663.
 * The stub varp 7945 was a placeholder and is not used.
 *
 * Walking into the temple in emissary robes starts the sermon, no click needed, in a
 * private copy of the temple (captures 3128 ticks 295-342 and 1162 from tick 8033).
 *
 * Stages (varbit 16663) match the captured sequence in transcripts/3128.txt:
 * 1 started, 3 Queen briefing, 4 temple sermon, 5 passphrase, 6 basement
 * cutscene (bed/key/canvas), 7 canvas placed, 8 Enforcer confiscates the scroll,
 * 9 Enforcer dead, 10 scroll read, 11 Queen sends you to the safe house,
 * 14 Vibia outside, 15 window forced, 16 inside, 17 dog calmed, 18 door opened,
 * 19 upstairs, 20 purse opened, 21 purse filled, 22 blackjack ready, 23 Janus
 * captured, 24 basement key, 25 Queen reveals Cam Torum, 27 travelling,
 * 28 Katlo cutscene, 29 Attala market, 30 Teumo's house, 31 Galna drunk,
 * 32 drinks solved, 34 lever pulled, 35 eavesdropping ends, 36 report,
 * 37 Neypotzli, 38 Eyatlalli, 39 fragment, 40 locate, 41 symbol, 43 twins,
 * 44 twins dead, 45 Attala leaves, 46 crypt attacked, 47 waves, 50 waves clear,
 * 51 Ennius, 52 Ennius dead, 53 descent fade, 54 lower crypt, 55 cavern, 60 both puzzles done, 61 doors,
 * 62 Metzli, 63 Metzli dead, 64 archive, 65 explore, 66 explore done,
 * 67 finale, 68 complete.
 *
 * Rewards per the OSRS Wiki: 3 Quest points, Arkan blade, 55,000 Thieving,
 * 25,000 Runecraft, 25,000 Fletching XP, an antique lamp (55,000 XP in any
 * combat skill), access to the Crypt of Tonali and the Doom of Mokhaiotl boss.
 *
 * Captured object ids used directly (3128.txt): 56534 bed, 56530-56533 drawers,
 * 56522 painting, 56537 chest, 56528 chamber entry, 56498 window, 56513 door,
 * 56470 plant, 56472 sand pot, 56487 shelf, 56490-56494 barrels, 56496
 * fireplace, 56478 passage, 56679/56682/56687 sun, 56690/56693/56697/56700/
 * 56703 moon, 56595 skeleton, 56600/56603 memorials, 56613 entrance,
 * 56642 final door. No synthetic loc copies are registered.
 *
 * Gaps / approximations:
 *  - Key captured camera/fade beats are implemented with QuestScenes at the
 *    Queen, temple, basement, safe-house, Cam Torum, Teumo, twins, crypt,
 *    Ennius, Metzli and archive hooks, with the backroom's two arc-and-rotate
 *    moves, the eavesdrop's and Ennius entry's timed moves, and the puzzle and
 *    ruins-door shakes as recorded (3128 and 1162);
 *    multi-speaker lines share the transcript NPC chathead.
 *  - The temple chest uses the shared captured four-pin lockpicking interface 811
 *    with real base-6 guesses and base-3 feedback; the sun puzzle uses Quest Helper's two altar orders and
 *    the player must tell Itzla where to stand; the moon puzzle uses the captured
 *    order-2 kindling counts (2, 6, 6); the crypt runs all six captured waves.
 *    The four boss fights (the Emissary Enforcer, Lucius and Chimalli, Ennius
 *    Tullus and Augur Metzli) are scripted from rsprox recordings 3128 and 1162
 *    in ../finaldawn/, each keyed on its NPC ids rather than the quest stage.
 *  - The safe-house window/door sequence and purse/branch steps use the captured
 *    stages and objects, and Janus walks into the trap in
 *    ../finaldawn/JanusTrap.TheFinalDawn.js; the potato sack, knife and
 *    purse are the captured ground pickups. The Enforcer patrol and detection
 *    are simulated from capture 3128; the Tonali agility shortcuts (stepping stone, log balance, ropes and
 *    the Mokhaiotl pillar) are in the shared agility/LocTeleports data.
 *  - The descent (stage 53) fades to the crypt's landing tile, stage 54 walks its lower floors (Strange
 *    Tiles here; stairs, ropes and lifts in Ladders and LocTeleports), and stage 55 arrives in the corridor
 *    south of the lift. The lift platform activates when inspected, as captured. Ours: a stage-54 player who
 *    logs out or dies before that corridor comes back at 55 with the chambers open, as walking it would.
 *  - Post-quest: Itzla sells a lost Arkan blade back for 250,000 coins only
 *    when none is carried, wielded or banked (one blade at a time, per the Wiki).
 *
 * Source: OSRS Wiki "The Final Dawn", its quick guide, transcript and journal;
 * every id via scripts/lookup-gameval.ts and the cache definitions.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const Letters = require("../finaldawn/Letters.TheFinalDawn");
const Cultists = require("../finaldawn/Cultists.TheFinalDawn");
const Enforcer = require("../finaldawn/Enforcer.TheFinalDawn");
const attachMetzliFight = require("../finaldawn/Metzli.TheFinalDawn");
const { died } = require("../../world/Landing");

module.exports = function registerTheFinalDawnQuest(api) {
  const {
    ActionDialogue,
    Animation,
    CountdownTask,
    DialogueChainBuilder,
    Equipment,
    GameObject,
    Graphic,
    Item,
    ItemDefinition,
    ItemIdentifiers,
    ItemStatementDialogue,
    Location,
    NpcIdentifiers,
    ObjectManager,
    RegionManager,
    Skill,
    StatementDialogue,
    TaskManager,
  } = api.core;
  const { registerQuest, startTranscript, loadTranscripts, refreshQuestList, giveReward } = require("../QuestRuntime");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { createQuestLockpicking } = require("../QuestLockpicking");

  const PAGE = "The Final Dawn";

  // Varp 4737 "vmq4_primary"; the stage is varbit 16663 "vmq4" (bits 0-6).
  const VARP_FINAL_DAWN = 4737;
  const STAGE_VARBIT = 16663;
  const FOV_CLAMP_VARBIT = 4606; // fov_clamp
  const HIDE_ROOFS_VARBIT = 17775; // option_hide_rooftops_override

  // Values below are the captured varbit 16663 values in transcripts 3128.txt.
  const STAGE_STARTED = 1;
  const STAGE_TASKED = 3; // Queen sends the player back to the temple
  const STAGE_SERMON = 4; // Metzli presents Itzla
  const STAGE_BASEMENT = 5; // correct passphrase
  const STAGE_BACKROOM = 6; // basement cutscene; bed/key/drawers share this stage
  const STAGE_KEY = 6;
  const STAGE_CANVAS = 6;
  const STAGE_SCROLL = 7; // canvas placed in the painting
  const STAGE_FIGHT = 8; // Enforcer confiscates the scroll
  const STAGE_ENFORCER = 9; // Enforcer dead, scroll on the floor
  const STAGE_REPORTED = 10; // scroll picked up/read
  const STAGE_SAFEHOUSE = 11; // Queen briefs the player
  const STAGE_VIBIA = 14; // Captain Vibia outside the house
  const STAGE_WINDOW = 15; // window cover forced open
  const STAGE_HOME = 16; // climbed inside
  const STAGE_DOG = 17; // dog calmed, door code revealed
  const STAGE_HOUSE_OPEN = 18; // door opened, Vibia inside
  const STAGE_UPSTAIRS = 19;
  const STAGE_PURSE_OPEN = 20;
  const STAGE_PURSE_SAND = 21;
  const STAGE_TRAP = 22; // blackjack ready; show the sack to Vibia
  const STAGE_JANUS = 23; // Janus knocked out
  const STAGE_BASEMENT_KEY = 24;
  const STAGE_QUEEN_CAM = 25; // Queen reveals Cam Torum and the crypt
  const STAGE_TRAVEL = 26; // the Queen's travel offer is open: from her menu until the group meets Katlo
  const STAGE_ARRIVED = 27; // accepted the Queen's teleport
  const STAGE_CAM_TORUM = 28; // Katlo cutscene ends
  const STAGE_MARKET = 29; // Attala in the market
  const STAGE_TEUMO = 30; // Teumo's house / Galna
  const STAGE_TEUMO_BASEMENT = 31; // Galna drunk
  const STAGE_PUZZLE = 32; // all five drinks placed
  const STAGE_LEVER = 34; // fireplace lever pulled
  const STAGE_EAVESDROP = 35; // eavesdropping cutscene ends
  const STAGE_REPORT2 = 36; // Attala/Servius report
  const STAGE_NEYPOTZLI_ENTRY = 37; // arrived at Neypotzli
  const STAGE_EYAT = 38; // Eyatlalli explains the keystone
  const STAGE_NEYPOTZLI = 39; // keystone fragment received
  const STAGE_LOCATE = 40; // entered Streambound
  const STAGE_SYMBOL = 41; // glowing symbol revealed
  const STAGE_TWINS_FIGHT = 43; // Lucius and Chimalli
  const STAGE_TWINS = 44; // twins defeated
  const STAGE_ATTALA_DONE = 45; // Attala departs
  const STAGE_CRYPT = 46; // Servius: crypt under attack
  const STAGE_WAVES = 47; // crypt defence
  const STAGE_WAVES_WON = 48; // the last wave is down, and Metzli breaks through
  const STAGE_TWINS_LEFT = 49; // the screen goes dark on the hall
  const STAGE_WAVES_END = 50; // beyond the doors, with the twins
  const STAGE_ENNIUS = 51; // Ennius fight
  const STAGE_ENNIUS_DEAD = 52;
  const STAGE_DESCEND = 53;
  const STAGE_LOWER_CRYPT = 54; // walking the crypt's lower floors after Itzla stays to fight the nagua
  const STAGE_CAVERN = 55; // sun and moon chambers are both available
  const STAGE_PUZZLES_DONE = 60; // both chambers finished
  const STAGE_DOORS = 61; // final doors opened
  const STAGE_METZLI = 62; // Metzli fight
  const STAGE_METZLI_DEAD = 63;
  const STAGE_ARCHIVE = 64; // post-Metzli dialogue, explore the ruins
  const STAGE_EXPLORE = 65; // Ralos/Ranul/door/skeleton inspection
  const STAGE_EXPLORE_DONE = 66;
  const STAGE_FINALE = 67;
  const STAGE_COMPLETE = 68;

  const START_HOOK = "quest:the-final-dawn:start";

  const PHRASE_WORDS = new Set(["Suffering.", "Dark.", "Light.", "Final.", "Rise.", "Dawn.", "Sacrifice.", "Eclipse."]);

  // ==========================================================================
  // Ids
  // ==========================================================================

  const SERVIUS_IDS = new Set([
    NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS, // 12652
    NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS_2, // 12899
    NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS_3, // 12900
    NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS_4, // 12901
    NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS_5, // 13694
    NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS_6, // 14307
    NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS_7, // 14374
    NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS_8, // 14377
    14054, // vmq3_servius_palace (captured start NPC)
    14249, // vmq4_servius_basement
    14307, // vmq4_servius_cs
    14308, // vmq4_servius_cam_torum_market
    14309, // vmq4_servius_tal_teklan
    14310, // vmq4_servius_teumo_house
    14311, // vmq4_servius_teumo_house_downstairs
    14374, // vmq4_servius_cutscene
    14376, // vmq4_servius_palace
  ]);
  const SERVIUS_BASEMENT_ID = 14311; // vmq4_servius_teumo_house_downstairs (captured Talk-to variant)
  const SERVIUS_CRYPT_ID = 14309; // vmq4_servius_tal_teklan (the cache shows him from stage 45)
  const QUEEN_IDS = new Set([
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN, // 11012
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_2, // 13695
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_3, // 14287
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_4, // 14288
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_5, // 14289
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_6, // 14290
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_7, // 14291
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_8, // 14292
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_9, // 14294
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_10, // 14296
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_11, // 14297
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_12, // 14373
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_13, // 14389
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_14, // 14396
    NpcIdentifiers.QUEEN_ZYANYI_ARKAN_15, // 14469
    14251, // vmq4_queen_basement
    14287, 14288, 14290, 14291, 14292, 14293, // vmq4_queen_*
    14373, 14389, 14396, 14469,
  ]);
  const QUEEN_TALK_ID = 14293; // vmq4_queen_palace
  const ITZLA_IDS = new Set([
    NpcIdentifiers.PRINCE_ITZLA_ARKAN, // 12650
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_2, // 12651
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_3, // 12896
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_4, // 12897
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_5, // 12898
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_6, // 13690
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_7, // 13691
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_8, // 13692
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_9, // 13693
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_17, // 14277
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_19, // 14279
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_20, // 14280
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_21, // 14281
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_22, // 14283 option variant
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_23, // 14284 moved option variant
    14282, // vmq4_itzla_crypt_puzzle_sun raw base
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_24, // 14286
  ]);
  const ITZLA_QUEST_ID = NpcIdentifiers.PRINCE_ITZLA_ARKAN_19; // 14279
  const SUN_PUZZLE_ITZLA_ID = 14282; // vmq4_itzla_crypt_puzzle_sun (raw base; 14283/14284 are option variants)
  const MOON_PUZZLE_ITZLA_ID = NpcIdentifiers.PRINCE_ITZLA_ARKAN_21; // 14281 vmq4_itzla_crypt_puzzle_moon
  const SUN_PUZZLE_ITZLA_TILE = { x: 1327, y: 9446, z: 1 }; // QH VMQ4_ITZLA_CRYPT_PUZZLE_SUN
  const MOON_PUZZLE_ITZLA_TILE = { x: 1298, y: 9446, z: 1 }; // QH VMQ4_ITZLA_CRYPT_PUZZLE_MOON
  // Only E/N/NW have captured/QH Itzla stand tiles; solved orders use only these three.
  // Other menu directions fall back to the cache altar tile, never an invented stand tile.
  const SUN_ITZLA_STAND_TILES = {
    1: [1338, 9446], // east
    6: [1324, 9452], // north-west
    7: [1330, 9454], // north
  };
  const SUN_ITZLA_IDS = new Set([14282, 14283, 14284]); // raw + resolved puzzle-sun variants
  const ATTALA_IDS = new Set([
    NpcIdentifiers.ATTALA, // 12861
    NpcIdentifiers.ATTALA_2, // 13099
    NpcIdentifiers.ATTALA_3, // 14336
    NpcIdentifiers.ATTALA_4, // 14339
    13415, 14337, 14338, 14340, 16669,
  ]);
  const ATTALA_TALK_ID = 13415; // cam_torum_attala (transcript metadata)
  const ATTALA_CHAMBER_ID = 14340; // vmq4_attala_keystone_chamber (the cache shows her at stage 44)
  const ATTALA_BASEMENT_ID = 14338; // vmq4_attala_teumo_house (captured basement Talk-to variant)
  const GALNA_ID = NpcIdentifiers.GALNA; // 14342
  const ATTALA_HOUSE_ID = 14337; // vmq4_attala_teumo_house
  const SERVIUS_HOUSE_ID = 14310; // vmq4_servius_teumo_house
  /** Who waits upstairs in Teumo's house at stages 29 and 30, where capture 3128 adds them (ticks 1351-1353). */
  const TEUMO_HOUSE_GROUP = {
    galna: [GALNA_ID, 1470, 9570],
    "attala-house": [ATTALA_HOUSE_ID, 1466, 9571],
    "servius-house": [SERVIUS_HOUSE_ID, 1468, 9568],
  };
  const VIBIA_OUTSIDE_ID = 14302; // vmq4_captain_vibia_outside_house
  const VIBIA_INSIDE_ID = 14303; // vmq4_captain_vibia_inside_house
  const VIBIA_IDS = new Set([
    NpcIdentifiers.CAPTAIN_VIBIA, // 14298
    NpcIdentifiers.CAPTAIN_VIBIA_2, // 14299
    NpcIdentifiers.CAPTAIN_VIBIA_3, // 14301
    VIBIA_OUTSIDE_ID,
    VIBIA_INSIDE_ID,
    14252, // vmq4_captain_vibia_basement
  ]);
  const EYATLALLI_IDS = new Set([
    NpcIdentifiers.EYATLALLI, // 12869
    NpcIdentifiers.EYATLALLI_2, // 12870
    NpcIdentifiers.EYATLALLI_3, // 14355
    14354, // vmq4_eyatlalli
  ]);
  const EYATLALLI_TALK_ID = 14354; // vmq4_eyatlalli
  const KATLO_IDS = new Set([
    NpcIdentifiers.HIGHLORD_KATLO, // 14346
    NpcIdentifiers.HIGHLORD_KATLO_2, // 14347
    NpcIdentifiers.HIGHLORD_KATLO_3, // 14348
    14347, 14348,
  ]);
  const KATLO_TALK_ID = 14347; // vmq4_highlord_katlo_cs
  const JANUS_TALK_ID = 14241; // vmq4_janus_house_janus
  const JANUS_UNCONSCIOUS_ID = NpcIdentifiers.FOREBEARER_JANUS_5; // 14243 [Search]
  // Capture 3128 basement interrogation cast and tiles after the trap capture.
  const JANUS_BASEMENT_ID = 14245; // vmq4_janus_basement_cs
  const QUEEN_INTERROGATION_ID = NpcIdentifiers.QUEEN_ZYANYI_ARKAN_6; // 14290 has Talk-to (14287 CS is actionless)
  const INTERROGATION_BOUNDS = [[1644, 1660, 9486, 9500, 0]];
  const INTERROGATION_PLAYER_TILE = { x: 1650, y: 9493, z: 0 };
  const INTERROGATION_CAST = [
    [14307, 1651, 9491, 1652, 9492], // Servius
    [JANUS_BASEMENT_ID, 1655, 9492, 1652, 9492], // Janus
    [QUEEN_INTERROGATION_ID, 1652, 9492, 1655, 9492], // Queen
    [14368, 1651, 9495, 1652, 9492], // Kualti scimitar
    [14367, 1649, 9490, 1652, 9492], // Kualti warhammer
    [14371, 1648, 9495, 1652, 9492], // Kualti hasta
    [NpcIdentifiers.CAPTAIN_VIBIA_2, 1652, 9490, 1652, 9492], // Vibia
  ];
  // Who stands there once the cutscene ends (3128 tick 1198): the basement's own forms, which can be talked to at stages 25
  // and 26. The cutscene copies above have no options. Each faces the way it is recorded.
  const INTERROGATION_WAITING_CAST = [
    [14249, 1653, 9494, 1652, 9493], // vmq4_servius_basement
    [14250, 1655, 9492, 1655, 9491], // vmq4_janus_dead_basement
    [14251, 1653, 9492, 1652, 9492], // vmq4_queen_basement
    [14252, 1652, 9490, 1652, 9491], // vmq4_captain_vibia_basement
    [14253, 1649, 9490, 1649, 9491], // vmq4_kualti_warhammer_basement
    [14254, 1651, 9495, 1651, 9494], // vmq4_kualti_scimitar_basement
    [14255, 1648, 9495, 1648, 9494], // vmq4_kualti_hasta_basement
    [14256, 1646, 9490, 1646, 9491], // vmq4_kualti_battleaxe_basement
  ];
  // The group at Cam Torum's gate, which the cache shows at stages 26 and 27. No recording has these forms; the tiles are
  // where the same people stand as the arrival cutscene opens (3128 tick 1228), all facing north.
  const CAM_TORUM_GROUP = {
    "gate-queen": [14261, 1439, 9520], // vmq4_queen_cam_torum_entrance
    "gate-servius": [14262, 1439, 9519], // vmq4_servius_cam_torum_entrance
    "gate-warhammer": [14257, 1442, 9520], // vmq4_kualti_warhammer_cam_torum
    "gate-scimitar": [14258, 1437, 9520], // vmq4_kualti_scimitar_cam_torum
    "gate-hasta": [14259, 1440, 9517], // vmq4_kualti_hasta_cam_torum
    "gate-battleaxe": [14260, 1439, 9517], // vmq4_kualti_battleaxe_cam_torum
  };
  const TRAVEL_OFFER = /Are you ready to go\?$|do you wish to travel with us to Cam Torum\?$/;
  const INTERROGATION_ZONE = { minX: 1644, maxX: 1660, minY: 9486, maxY: 9500, levels: [0] };
  const FURIA_TALK_ID = NpcIdentifiers.FURIA_TULLUS_10; // 14330 prisoner
  const EMISSARY_TEMPLE_ID = NpcIdentifiers.EMISSARY_ASCENDED; // 13706
  // Captured temple-family NPCs; 13744 is the visible transformed Ascended.
  const EMISSARY_TEMPLE_NPC_IDS = new Set([13706, 13707, 13708, 13709, 13710, 13711, 13712, 13713, 13720, 13721, 13744]);
  const GUARD_DOG_ID = 14236; // vmq4_janus_dog [Pet]
  const GUARD_DOG_IDS = new Set([GUARD_DOG_ID, 14237]); // calm/base + alert content id
  const ENFORCER_ID = NpcIdentifiers.EMISSARY_ENFORCER_3; // 14268
  const TEMPLE_PATROL_ID = 14266; // vmq4_temple_guard_boss_patrol
  const CHIMALLI_ID = NpcIdentifiers.CHIMALLI; // 14362
  const LUCIUS_ID = NpcIdentifiers.LUCIUS; // 14363
  const ENNIUS_BOSS_ID = NpcIdentifiers.ENNIUS_TULLUS_5; // 14331
  const METZLI_BOSS_ID = NpcIdentifiers.AUGUR_METZLI_2; // 14313

  const EMISSARY_SCROLL_ITEM = ItemIdentifiers.EMISSARY_SCROLL; // 30949
  const CANVAS_PIECE_ITEM = ItemIdentifiers.CANVAS_PIECE; // 30950
  const DRAWER_KEY_ITEM = ItemIdentifiers.KEY_37; // 30951
  const KUHU_ESSENCE_ITEM = ItemIdentifiers.KUHU_ESSENCE; // 30962
  const KNIFE_BLADE_ITEM = ItemIdentifiers.KNIFE_BLADE; // 30965
  const ANCIENT_ROOTS_ITEM = ItemIdentifiers.ANCIENT_ROOTS; // 30963
  const ROOT_KINDLING_ITEM = ItemIdentifiers.ROOT_KINDLING; // 30964
  const KEYSTONE_FRAGMENT_ITEM = ItemIdentifiers.KEYSTONE_FRAGMENT; // 30961
  const ARKAN_BLADE_ITEM = ItemIdentifiers.ARKAN_BLADE; // 30955
  const ANTIQUE_LAMP_ITEM = ItemIdentifiers.ANTIQUE_LAMP_37; // 30960
  const SANDY_COIN_PURSE_ITEM = ItemIdentifiers.SANDY_COIN_PURSE; // 30943
  const COIN_PURSE_ITEM = ItemIdentifiers.COIN_PURSE; // 30941
  const EMPTY_COIN_PURSE_ITEM = ItemIdentifiers.EMPTY_COIN_PURSE; // 30942
  const MAKESHIFT_BLACKJACK_ITEM = ItemIdentifiers.MAKESHIFT_BLACKJACK; // 30944
  const BRANCH_ITEM = ItemIdentifiers.BRANCH_4; // 30945
  const ALANS_BONES_ITEM = ItemIdentifiers.ALANS_BONES; // 30973
  const BONES_ITEM = ItemIdentifiers.BONES; // 526
  const BIG_BONES_ITEM = ItemIdentifiers.BIG_BONES; // 532
  const COOKED_MEAT_ITEM = ItemIdentifiers.COOKED_MEAT; // 2142
  const RAW_MEAT_IDS = new Set([
    ItemIdentifiers.RAW_BEEF, // 2132
    ItemIdentifiers.RAW_CHICKEN, // 2138
  ]);
  const KNIFE_ITEM = ItemIdentifiers.KNIFE; // 946
  const EMPTY_SACK_ITEM = ItemIdentifiers.EMPTY_SACK; // 5418
  const POTATO_ITEM = ItemIdentifiers.POTATO; // 1942
  const BEER_ITEM = ItemIdentifiers.BEER; // 1917
  const DWARVEN_STOUT_ITEM = ItemIdentifiers.DWARVEN_STOUT; // 1913
  const STEAMFORGE_BREW_ITEM = ItemIdentifiers.STEAMFORGE_BREW; // 29412
  const MIND_BOMB_ITEM = ItemIdentifiers.WIZARDS_MIND_BOMB; // 1907
  const BEER_GLASS_ITEM = ItemIdentifiers.BEER_GLASS; // 1919
  const COINS_ITEM = ItemIdentifiers.COINS; // 995
  const STONE_TABLET_ITEM = ItemIdentifiers.STONE_TABLET_12; // 30952
  const BLADE_PRICE = 250000;

  // Temple basement. Transcript 3128 clicks the base loc ids.
  const TEMPLE_BED_OBJECT = 56534; // vmq4_temple_bed_with_key
  const TEMPLE_DRAWERS = new Set([56530, 56531, 56532, 56533]); // closed/open north and south
  const TEMPLE_PAINTING_OBJECTS = new Set([56522, 56526]); // twilight_temple_metzli_painting
  const TEMPLE_CHEST_OBJECT = 56537; // vmq4_temple_metzli_chamber_chest_closed
  const TEMPLE_CHEST_LOCKPICK_VARBIT = 16693; // vmq4_temple_chest_lockpick_solved
  const TEMPLE_CHEST_SOLVED_ATTRIBUTE = "the-final-dawn:chest-lockpick-solved";
  const TEMPLE_PATROL_TILE = { x: 1684, y: 9706, z: 0 };
  const TEMPLE_PATROL_MAX_X = 1703;
  // Captures 3128 and 1162: a tile a tick, the next step four ticks after he reaches an end, or after the one before he shouts.
  const TEMPLE_PATROL_END_WAIT = 3;
  const TEMPLE_PATROL_SHOUT_WAIT = 2;
  const TEMPLE_PATROL_KICK_TILE = { x: 1679, y: 9698, z: 0 };
  const POTATO_SACK_ITEM = 5424; // sack_potato_3
  const TEMPLE_ENTRY_OBJECT = 56528; // twilight_temple_metzli_chamber_entry
  const TEMPLE_ENTRY_OBJECTS = new Set([TEMPLE_ENTRY_OBJECT, 56539, 56540]); // chamber entry and door
  const TEMPLE_STAIRS_OBJECT = 54518; // twilight_temple_stairs
  const TEMPLE_BASEMENT_STAIRS_OBJECT = 56518; // The basement's Climb-up staircase
  /** Where captures 3128 and 1162 stand to use the stairs from above. */
  const TEMPLE_STAIRS_TOP_TILE = { x: 1678, y: 3246, z: 0 };
  const TEMPLE_BASEMENT_ENTRY_TILE = { x: 1672, y: 9687, z: 0 };
  // Ours: the basement's extent; 1162 is refused at 1712,9707 and walks it from 1672,9687 to 1723,9714.
  const TEMPLE_BASEMENT_ZONE = { minX: 1664, maxX: 1727, minY: 9680, maxY: 9720, z: 0 };
  const KEEP_ROBES_ON_MESSAGE = "You should leave your robes on while you're in the temple."; // 1162 ticks 8387-8389

  // The sermon (captures 3128, 1162). Tiles are the real temple's; the scene plays in a copy of it.
  // Both captured runs faded out as the player walked in as far as x 1691.
  const SERMON_ZONE = { minX: 1688, maxX: 1691, minY: 3245, maxY: 3250, levels: [0] };
  const SERMON_SCENE = "temple-sermon";
  const SERMON_EXIT_ATTRIBUTE = "the-final-dawn:scene-exit";
  const SERMON_INSTANCE = { sourceChunk: [205, 399] };
  const SERMON_BOUNDS = [[1672, 1700, 3238, 3258, 0]];
  const SERMON_PLAYER_TILE = [1691, 3247, 0];
  const SERMON_WATCH_TILE = [1688, 3247, 0];
  /** Outside the walk-in tiles, so an interrupted sermon plays again on the way back in. */
  const SERMON_EXIT_TILE = [1692, 3247, 0];
  const SERMON_MUSIC = 809; // Emissaries of Twilight
  const SERMON_CAMERA = [[1693, 3245, 520], [1686, 3247, 519]];
  const WEST = -1;
  const EAST = 1;
  const SERMON_METZLI = [14319, 1684, 3247, EAST];
  /** [npc id, x, y, which way it faces]: the congregation faces the speakers at the west end. */
  const SERMON_CAST = [
    [13713, 1691, 3245, WEST], [13712, 1691, 3250, WEST], [13711, 1681, 3251, EAST], [13710, 1681, 3244, EAST],
    [14275, 1688, 3245, WEST], [14273, 1689, 3246, WEST], [14272, 1688, 3248, WEST], [14273, 1688, 3250, WEST],
    [14274, 1689, 3249, WEST], [14271, 1687, 3249, WEST], [14270, 1687, 3246, WEST], [14274, 1687, 3247, WEST],
    [14335, 1684, 3249, EAST], [14325, 1684, 3246, EAST],
  ];
  /** Itzla is marched round to stand beside Metzli, an emissary stopping a step behind. */
  const SERMON_PRISONER = { id: 14276, path: [[1678, 3245, 0], [1681, 3245, 0], [1681, 3248, 0], [1684, 3248, 0]] };
  const SERMON_ESCORT = { id: 14269, path: [[1678, 3245, 0], [1681, 3245, 0], [1681, 3248, 0], [1683, 3248, 0]] };
  const SERMON_PRISONER_START = [1678, 3246, 0];
  /** Ticks between "Bring out the prisoner!" being continued and the next line (3128 ticks 310-324). */
  const SERMON_PRISONER_TICKS = 14;
  // Janus safe house (captured base ids).
  const SAFEHOUSE_WINDOW_OBJECT = 56498;
  const SAFEHOUSE_DOOR_OBJECT = 56513;
  const SAFEHOUSE_DOOR_OPEN = 56514; // vmq4_janus_house_puzzle_door_open at (1648,3093) face3
  const SAFEHOUSE_FRONT_DOORS = new Set(["left", "right"].map((leaf) => api.core.CacheDefinitions.getLocId(`vmq4_janus_house_front_door_${leaf}`)));
  const FRONT_DOORS_LOCKED = "The doors are securely locked.";
  const LOCKED_SOUND = 2402; // locked
  const SAFEHOUSE_TRAPDOOR_OBJECT = 56512; // vmq4_janus_basement_entry, at 1643,3092
  const SAFEHOUSE_BASEMENT_STAIRS_OBJECT = 56511; // vmq4_janus_basement_stairs, at 1641,9492
  // No recording climbs either way, so these are the free tiles in front of each.
  const SAFEHOUSE_TRAPDOOR_TILE = { x: 1644, y: 3092, z: 0 };
  const SAFEHOUSE_BASEMENT_TILE = { x: 1644, y: 9492, z: 0 };
  const SAFEHOUSE_ZONE = { minX: 1643, maxX: 1655, minY: 3087, maxY: 3099, levels: [0, 1, 2] };
  const STRANGE_TILE_LINKS = new Map([
    ["1299,9455,1", [1304, 9446, 2]], ["1304,9446,2", [1299, 9455, 1]],
    ["1323,9443,1", [1316, 9446, 2]], ["1316,9446,2", [1323, 9443, 1]],
  ]);
  // The crypt's lower floors (#3828): the cache's sun (56669) and moon (56670) Strange Tiles
  // between floors 0 and 1, each landing on its partner. rsprox_transcripts/232/03128.txt and
  // 237/01162.txt (stage 54) and 234/03285.txt (after the quest) step on five pairs; the last
  // sun pair and moon pair are the only tiles of their kind left on each floor.
  const CRYPT_STRANGE_TILE_PAIRS = [
    [[1332, 9382, 0], [1328, 9379, 1]],
    [[1315, 9387, 0], [1319, 9384, 1]],
    [[1303, 9389, 0], [1298, 9383, 1]],
    [[1290, 9396, 0], [1293, 9394, 1]],
    [[1296, 9402, 0], [1292, 9409, 1]],
    [[1320, 9396, 0], [1325, 9397, 1]],
    [[1315, 9409, 0], [1322, 9407, 1]],
  ];
  const CRYPT_STRANGE_TILE_LINKS = new Map(CRYPT_STRANGE_TILE_PAIRS.flatMap(([a, b]) => [[a.join(","), b], [b.join(","), a]]));
  // Every Strange Tile: rsprox_transcripts/234/03285.txt moves the player two ticks after they step
  // on, with vmq4_sun_teleport_spotanim (3342) or vmq4_moon_teleport_spotanim (3344) and sound 4425.
  // The sun tiles are loc 56669 on the cache's map; the rest are moon tiles (56670).
  const STRANGE_TILE_DELAY = 2;
  const STRANGE_TILE_SOUND = 4425;
  const SUN_TELEPORT_SPOTANIM = 3342;
  const MOON_TELEPORT_SPOTANIM = 3344;
  const SUN_STRANGE_TILES = new Set([
    "1316,9446,2", "1323,9443,1",
    "1332,9382,0", "1328,9379,1", "1303,9389,0", "1298,9383,1",
    "1296,9402,0", "1292,9409,1", "1320,9396,0", "1325,9397,1",
  ]);
  // The lift between the cavern and the Tlati Rainforest's pit (#3828): Inspect on the
  // inactive platform turns varbit 16694 on, which shows the Use variant at both ends
  // (LocTeleports plays the ride). rsprox_transcripts/234/03285.txt and 232/03128.txt: arrive,
  // human_pickupfloor (827) two ticks later, then the varbit and the message box a tick after.
  const CRYPT_LIFT_OBJECT = 56647; // vmq4_crypt_lift
  const LIFT_ACTIVATED_VARBIT = 16694; // vmq4_lift_activated
  const LIFT_ACTIVATED_ATTRIBUTE = "the-final-dawn:lift-activated";
  const LIFT_TOUCH_ANIM = 827; // human_pickupfloor
  const LIFT_TOUCH_SOUND = 9740; // with the touch, 20 client cycles late
  const CRYPT_EXIT_OBJECT = 56637; // vmq4_crypt_of_tonali_exit
  const LIFT_ACTIVATED_MESSAGE = "You touch the platform and it seems to activate. It appears to be a lift to the surface.";
  const SAFEHOUSE_PLANT_OBJECT = 56470;
  const SAFEHOUSE_SAND_POT_OBJECT = 56472;
  const SAFEHOUSE_STAIRS_OBJECT = 52630;
  // What happens in the house is told in item boxes and, with nothing to show, message boxes, each with its sound on the
  // same tick (rsprox 232/3128 ticks 974-1151, a normal world; 237/1162 ticks 8552-8752, Leagues, the same).
  const BASEMENT_KEY_ITEM = api.core.CacheDefinitions.getObjId("vmq4_basement_key");
  const COINS_PICTURE = api.core.CacheDefinitions.getObjId("coins_5"); // the pile the opened purse's box draws
  const PURSE_COINS = 5;
  const PURSE_OPEN_SOUND = 10473;
  const PURSE_FILL_SOUND = 2584;
  const BRANCH_CUT_SOUND = 10468;
  const BLACKJACK_BIND_SOUND = 3769;
  const WINDOW_FORCE_ANIM = 3685; // human_throw_away
  const WINDOW_FORCE_SOUND = 2097; // 10 client cycles late
  const JANUS_SEARCH_ANIM = 827; // human_pickupfloor
  const SAFEHOUSE_INSPECTIONS = new Map([
    [SAFEHOUSE_PLANT_OBJECT, "This plant doesn't seem to be quite as healthy as the others. It has a few dead branches sprouting from it."],
    [SAFEHOUSE_SAND_POT_OBJECT, "This plant pot has been filled with sand."],
  ]);
  // Teumo's basement (Cam Torum, region ~1463-1471, 9560-9573).
  const TEUMO_SHELF_OBJECTS = new Set([56487, 56489]); // vmq4_teumo_basement_shelf[_op]
  const TEUMO_STAIRS_OBJECT = 56476; // vmq4_teumo_house_stairs_down
  const TEUMO_BARRELS = new Set([56490, 56491, 56492, 56493, 56494]); // barrel_1..5
  const FIREPLACE_OBJECT = 56496; // vmq4_teumo_basement_fire_out
  const HOLE_OBJECTS = new Set([56478, 56479, 56480, 56483]); // secret passage entry/opened/hole
  // Sun and moon rooms (captured base ids).
  const SUN_STATUE_OBJECT = 56679; // vmq4_sun_puzzle_statue
  const SUN_URN_OBJECT = 56682; // vmq4_sun_puzzle_urn
  const SUN_ALTAR_OBJECT = 56687; // vmq4_sun_altar
  const MOON_STATUE_OBJECT = 56690; // vmq4_moon_puzzle_statue
  const MOON_ROOTS_OBJECT = 56693; // vmq4_moon_puzzle_root
  const MOON_TOOLS_OBJECT = 56697; // vmq4_moon_puzzle_old_tools
  const MOON_PLATFORMS = new Set([56700, 56703]); // platform_1 / platform_2
  // Clockwise from the north-east altar, as Quest Helper and the capture use them.
  const SUN_ALTAR_TILES = [
    [1337, 9453], [1339, 9446], [1337, 9439], [1330, 9436],
    [1323, 9439], [1320, 9446], [1323, 9453], [1330, 9456],
  ];
  // The altars' loc tiles in the same order (cache placements of 56687); the grind sounds at each one's centre, +1,+1.
  const SUN_ALTAR_LOCS = [
    [1337, 9453], [1339, 9445], [1337, 9437], [1329, 9435],
    [1321, 9437], [1319, 9445], [1321, 9453], [1329, 9455],
  ];
  const SUN_WORDS = { 2: "Oma", 4: "Naui", 5: "Kuli", 6: "Chaki", 7: "Koma", 8: "Ueai" };
  // The backroom cutscene (captures 3128 ticks 465-518, 1162 ticks 8205-8244): the opening camera, then the two
  // arc-and-rotate moves on the player's lines, walks included. Metzli and Furia enter from the south room and
  // leave back through it; the player hides in the north room and re-enters from it, no door animation captured.
  const BACKROOM_SCENE = "temple-backroom";
  const BACKROOM_BOUNDS = [[1683, 1713, 9697, 9709, 0], [1709, 1713, 9710, 9715, 0]];
  const BACKROOM_START = [1706, 9706, 0];
  const BACKROOM_INTRO_CAMERA = [[1705, 9706, 1000], [1707, 9706, 680]];
  const BACKROOM_ARC_ONE = { centre: [1706, 9712], to: [1708, 9716], height: 1000, look: [1710, 9703], lookHeight: 10, cycles: 300 };
  const BACKROOM_ARC_TWO = { centre: [1710, 9715], to: [1711, 9713], height: 410, look: [1708, 9714], lookHeight: 900, cycles: 150 };
  const BACKROOM_HIDE_PAUSE = 6; // "Uh oh..."'s pause while Metzli and Furia walk in, as recorded (3128 ticks 492-500)
  const BACKROOM_END_TILE = { x: 1712, y: 9713, z: 0 };
  const BACKROOM_METZLI_ID = 14319; // vmq4_metzli_cs
  const BACKROOM_FURIA_ID = 14325; // vmq4_furia_cs
  // QH VMQ4_SUN_PUZZLE_ORDER: [Itzla altar, player altar], clockwise from NE.
  const SUN_ORDER_STEPS = {
    1: [[1, 5], [7, 3], [6, 4]],
    2: [[7, 3], [1, 5], [6, 4]],
  };
  // Capture 3128 moon order 2 accepts these three offerings.
  // The Teumo eavesdrop cutscene's recorded camera move (captures 3128, 1162): a fixed shot, then the timed move
  // on to the pull (1162 ticks 9065-9069, reset at tick 9108).
  const EAVESDROP_SCENE = "teumo-eavesdrop";
  const EAVESDROP_START = [1478, 9560, 0];
  const EAVESDROP_FURIA = [14324, 1487, 9550, 0]; // vmq4_furia_civilian_cs
  const EAVESDROP_ENNIUS = [14334, 1488, 9550, 0]; // vmq4_ennius_civilian_cs
  const EAVESDROP_TEUMO = [14344, 1487, 9548, 0]; // vmq4_teumo_cs_2
  const EAVESDROP_CAMERA = [[1487, 9550, 650], [1481, 9556, 20]];
  const EAVESDROP_TIMED_MOVE = { to: [1485, 9548], height: 650, look: [1490, 9557], lookHeight: 20, cycles: 180 };
  const MOON_KINDLING_NEEDS = [2, 6, 6];
  const DIRECTION_INDEX = { "North-east.": 0, "East.": 1, "South-east.": 2, "South.": 3, "South-west.": 4, "West.": 5, "North-west.": 6, "North.": 7 };
  // Neypotzli / Mokhaiotl (captured base ids).
  const GLOWING_SYMBOL_OBJECT = 56620; // vmq4_keystone_chamber_entrance
  const CHAMBER_EXIT_OBJECT = 56622; // vmq4_keystone_chamber_exit
  const NEYPOTZLI_ENTRY_OBJECT = 51375; // pmoon_telebox
  const STREAMBOUND_ENTRY_OBJECT = 51376; // pmoon_telebox_diagonal
  const EARTHBOUND_ENTRY_OBJECT = 51378; // pmoon_telebox_cave
  const ANCIENT_PRISON_ENTRY_OBJECT = 51377; // pmoon_telebox_3x3
  const CRYPT_ENTRY_OBJECT = 56636; // vmq4_crypt_of_tonali_entry
  const CRYPT_DOOR_OBJECTS = new Set([56642, 56643, 56644]); // vmq4_crypt_door_to_moki
  const RUINS_SKELETON_OBJECT = 56595; // vmq4_moki_skeleton_tablet
  const RUINS_RALOS_OBJECT = 56600; // vmq4_moki_memorial_ralos
  const RUINS_RANUL_OBJECTS = new Set([56602, 56603, 56604]); // vmq4_moki_memorial_ranul
  const RUINS_DOOR_OBJECTS = new Set([56613, 56614, 56615]); // moki_entrance_to_dom_boss[_noop|_inspect]

  const TEMPLE_CORRIDOR_TILE = { x: 1711, y: 9704, z: 0 };
  const TEMPLE_HIDDEN_ROOM_TILE = { x: 1723, y: 9708, z: 0 };
  /** Before the painting in the chamber; its back, in the hidden room, is at 1720. */
  const TEMPLE_PAINTING_TILE = { x: 1718, y: 9706, z: 0 };
  // Captures 3128 tick 649 and 1162 tick 8346: the fight starts with the player moved to the
  // chamber's middle and the Enforcer three tiles west of them.
  const TEMPLE_ENTRY_TILE = { x: 1706, y: 9706, z: 0 }; // the corridor's side; the door is on its east edge
  const TEMPLE_ENFORCER_TILE = { x: 1712, y: 9706, z: 0 };
  const TEMPLE_FIGHT_TILE = { x: 1715, y: 9706, z: 0 };
  const PALACE_TILE = { x: 1673, y: 3158, z: 2 }; // beside the Queen on the top floor, as the meeting ends (3128, 1162)
  const TEUMO_HOUSE_Z = 1;
  const TEUMO_BASEMENT_TILE = { x: 1468, y: 9572, z: 0 };
  const NEYPOTZLI_TILE = { x: 1439, y: 9600, z: 1 };
  const NEYPOTZLI_INTERIOR_TILE = { x: 1440, y: 9616, z: 1 };
  const STREAMBOUND_TILE = { x: 1481, y: 9669, z: 0 };
  const EARTHBOUND_TILE = { x: 1390, y: 9676, z: 0 };
  const ANCIENT_PRISON_TILE = { x: 1347, y: 9590, z: 0 };
  // Capture 3128 tick 1905: the twins appear on these tiles as the fight starts.
  const LUCIUS_TILE = { x: 1361, y: 9513, z: 0 };
  const CHIMALLI_TILE = { x: 1365, y: 9513, z: 0 };
  // 3128 tick 2054, 1162 tick 9437: Attala and three guards in the chamber once the twins are dead, until she leaves.
  const CHAMBER_GROUP = {
    "attala-chamber": [ATTALA_CHAMBER_ID, 1363, 9516],
    "chamber-guard-1": [14356, 1361, 9518],
    "chamber-guard-2": [14358, 1363, 9518],
    "chamber-guard-3": [14360, 1365, 9518],
  };
  const CHAMBER_TALK_TILE = { x: 1362, y: 9511, z: 0 }; // where 3128 tick 2054 puts the player
  const SYMBOL_OUTSIDE_TILE = { x: 1375, y: 9538, z: 0 }; // where both recordings touch the symbol from
  const TWINS_ARENA_LANDING = { x: 1363, y: 9518, z: 0 }; // capture 3128 after the twins cutscene
  // The descent (captures 3128 ticks 3105-3157, 1162 ticks 9837-9868): stage 54 stays behind to fight the nagua,
  // and stage 55 arrives in the corridor on the way to the chambers (3128 tick 3252).
  const DESCENT_LANDING_TILE = { x: 1330, y: 9368, z: 0 };
  const DESCENT_NAGUA_LINE = "Nagua! I'll deal with them. You go on ahead. Don't worry, I'll catch up.";
  const CAVERN_TRIGGER_ZONE = { minX: 1304, maxX: 1313, minY: 9436, maxY: 9440, levels: [2] };
  // Sun-puzzle feedback from the same captures (3128 and 1162): the runecraft cast on both altars is a grinding
  // sound with a small camera shake; a failed imbue also takes 5 damage (Wiki, Sun puzzle). The moon's failed and
  // accepted offerings, and the door's screech, sound and shake the same way (1162 t10348, t10592).
  const SUN_CAST_ANIM = 9361; // human_runecraft_walkmerge
  const SUN_CAST_GRAPHIC = 186; // runecrafting, height 92
  const SUN_CAST_SOUNDS = [2710, 10464];
  // An area sound at the centre of both altars of the pair, the clicked one first, the tick after
  // (3128 t3310/t3346/t3381, 1162 t10011/t10041/t10070).
  const SUN_GRIND_SOUND = 10475;
  const SUN_GRIND_RANGE = 10;
  const PUZZLE_REJECT_SOUNDS = [10477, 10476];
  const PUZZLE_REJECT_HISS = 1384;
  // Every accepted offering plays 10465; the final one adds 10462 (1162 t10212 and t10300, 3128 t3732).
  const PUZZLE_ACCEPT_SOUND = 10465;
  const PUZZLE_FINAL_ACCEPT_SOUND = 10462;
  const PUZZLE_ACCEPT_SPOTANIM = 3063; // league05_guardian_attack_magic_impactanim_01, delay 30 cycles, height 240
  const PUZZLE_FAIL_HITS = 5;
  const DOOR_SCRAPE_SOUND = 10279;
  const METZLI_CHAMBER_TILE = { x: 1311, y: 9497, z: 1 };
  /** 3128: the chamber's floor, the player's tile after the cutscene (3876), Itzla's when the fight starts (4083). */
  const METZLI_CHAMBER = { minX: 1304, maxX: 1318, minY: 9490, maxY: 9504, z: 1 };
  const METZLI_PLAYER_TILE = { x: 1310, y: 9493, z: 1 };
  const METZLI_ITZLA_TILE = { x: 1312, y: 9493, z: 1 };
  const ITZLA_COMBAT_ID = NpcIdentifiers.PRINCE_ITZLA_ARKAN_17; // 14277 vmq4_itzla_combat

  // Capture 3128 places these owner-only quest barrels over the decorative 56495 row.
  const TEUMO_BARREL_OBJECTS = [
    { id: 56490, x: 1469, y: 9571, face: 3 },
    { id: 56491, x: 1466, y: 9573, face: 1 },
    { id: 56492, x: 1464, y: 9568, face: 2 },
    { id: 56493, x: 1466, y: 9568, face: 3 },
    { id: 56494, x: 1471, y: 9567, face: 2 },
  ];
  const TEUMO_BASEMENT_ZONE = { minX: 1460, maxX: 1474, minY: 9563, maxY: 9576, levels: [0] };
  const TEUMO_FIRE_TILE = { x: 1463, y: 9571, z: 0, face: 3 };
  const TEUMO_FIRE_LIT_OBJECT = 56497;
  const TEUMO_FIRE_OUT_OBJECT = 56496;
  const DRINK_BY_BARREL = new Map([
    [56490, BEER_GLASS_ITEM],
    [56491, BEER_ITEM],
    [56492, STEAMFORGE_BREW_ITEM],
    [56493, DWARVEN_STOUT_ITEM],
    [56494, MIND_BOMB_ITEM],
  ]);
  const BARREL_INSPECT_MESSAGES = new Map([
    [56490, "The barrel seems to be empty."],
    [56491, "The barrel smells like a standard Gielinorian pub."],
    [56492, "A very small amount of steam seems to be coming out of the barrel."],
    [56493, "Parts of the barrel have been stained by some sort of black liquid."],
    [56494, "It sounds like whatever is in the barrel is bubbling a fair bit."],
  ]);
  const PLACED_DRINK_MESSAGES = new Map([
    [BEER_ITEM, "You place a glass of beer on the barrel and hear a clicking sound as you do so."],
    [DWARVEN_STOUT_ITEM, "You place a glass of dwarven stout on the barrel and hear a clicking sound as you do so."],
    [STEAMFORGE_BREW_ITEM, "You place a glass of steamforge brew on the barrel and hear a clicking sound as you do so."],
    [MIND_BOMB_ITEM, "You place a glass of wizard's mind bomb on the barrel and hear a clicking sound as you do so."],
    [BEER_GLASS_ITEM, "You place the empty beer glass on the barrel and hear a clicking sound as you do so."],
  ]);

  const BITS_ATTRIBUTE = "quest.the_final_dawn.bits";
  const SUN_ATTRIBUTE = "quest.the_final_dawn.sun";
  const MOON_ATTRIBUTE = "quest.the_final_dawn.moon";
  const FRAGMENT_ATTRIBUTE = "quest.the_final_dawn.fragment"; // legacy ladder, read-only migration
  const NEYPOTZLI_CHECKPOINT_ATTRIBUTE = "the-final-dawn:neypotzli-checkpoint";
  const NEYPOTZLI_CHECKPOINT_VARBIT = 16671; // vmq4_neypotzli_checkpoint
  const BARRELS_ATTRIBUTE = "quest.the_final_dawn.barrels";
  const SUN_ITZLA_ATTRIBUTE = "the-final-dawn:sun-itzla";
  const SUN_ORDER_ATTRIBUTE = "the-final-dawn:sun-order";
  const MOON_ORDER_ATTRIBUTE = "the-final-dawn:moon-order";
  const SUN_ORDER_VARBIT = 16676; // vmq4_sun_puzzle_order
  const MOON_ORDER_VARBIT = 16692; // vmq4_moon_puzzle_order
  // Quest Helper mirrors of captured progress. Only values produced by the
  // plugin's real actions/attributes are sent; route features it does not model
  // (drawer choice 16666) are left untouched.
  const BEER_GIVEN_VARBIT = 16670; // vmq4_teumo_wife_beer_given
  const TEMPLE_DRAW_UNLOCKED_VARBIT = 16667; // vmq4_temple_draw_unlocked
  const SUN_PROGRESS_VARBIT = 16675; // vmq4_sun_puzzle_progress
  const MOON_PROGRESS_VARBIT = 16677; // vmq4_moon_puzzle_progress
  const SUN_ITZLA_STATE_VARBIT = 16712; // vmq4_sun_puzzle_itzla_state
  const FINAL_RALOS_VARBIT = 16695; // vmq4_final_chamber_ralos_inspect
  const FINAL_RANUL_VARBIT = 16696; // vmq4_final_chamber_ranul_inspect
  const FINAL_TABLET_VARBIT = 16697; // vmq4_final_chamber_tablet_inspect
  const FINAL_DOOR_VARBIT = 16717; // vmq4_final_chamber_door_inspect
  // Set as her first talk in Janus's house comes to its last line (3128 tick 1019, 1162 tick 8590).
  const VIBIA_HOUSE_CHAT_VARBIT = 16715; // vmq4_vibia_house_chat
  // Set as the first Sun Chamber talk's last line shows (1162 tick 9986, 3128 tick 3285).
  const SUN_INTRO_VARBIT = 16706; // vmq4_itzla_puzzle_initial_chat
  const BETWEEN_CHAMBERS_TALK = "crypt-assault-talking-to-prince-itzla-arkan-in-the-area-between-the-sun-and-moon-chambers";
  // Live's last line of that talk (1162 tick 9986, 3128 tick 3285); the Wiki's ends "Let's have a look around...".
  const SUN_INTRO_LAST_LINE = {
    type: "line",
    speaker: "Prince Itzla Arkan",
    text: "Anyway, there hasn't been any sign of Metzli or Furia, but they must have come this way. I wonder if this room might play a role in finding a way forward...",
    speaker_ids: [SUN_PUZZLE_ITZLA_ID],
  };
  const SUN_INTRO_HEADS = [568, 576, 570, 569]; // chathap2, chatcon2, chathap4, chathap3 (1162 ticks 9982-9986)
  // The Moon Chamber Itzla (14281) has his own talk at stage 55 (1162 tick 10088: "Ah, the teleporter seems to have
  // separated us.", chatcon1); the rest of it is the Wiki's (Transcript:The Final Dawn, Moon Chamber).
  const MOON_CHAMBER_TALK = "crypt-assault-moon-chamber-talking-to-prince-itzla";
  const MOON_FIRST_LINE = "Ah, the teleporter seems to have separated us.";
  const MOON_FIRST_HEAD = 575; // chatcon1 (1162 tick 10088)
  // The last line of the Wiki's first-time branch. No recording reaches it, so when live sets
  // vmq4_itzla_moon_puzzle_initial_chat is not seen; ours sets it as this line shows, as the Sun Chamber's 16706 is.
  const MOON_INTRO_LAST_LINE = "Well, I might still be able to be of use from here. These look like pressure plates. I might be able to use them to help you in some way.";
  const MOON_INTRO_VARBIT = 16713; // vmq4_itzla_moon_puzzle_initial_chat
  const SERVIUS_DOWNSTAIRS_VARBIT = 16668; // vmq4_servius_palace_vis: 1 shows him on the palace's ground floor (14054)
  const WAVE_ATTRIBUTE = "the-final-dawn:wave";
  const SAFEHOUSE_ATTRIBUTE = "quest.the_final_dawn.safehouse-talked";
  const TEUMO_INTRO_ATTRIBUTE = "quest.the_final_dawn.teumo-intro";
  const POST_ATTALA_ATTRIBUTE = "quest.the_final_dawn.post-talk";
  const JESSAMINE_MET_ATTRIBUTE = "quest.the_final_dawn.jessamine-met";
  const BIT_DOG_CALMED = 1 << 0;
  const BIT_SACK_GIVEN = 1 << 1;
  const BIT_JANUS_CAPTURED = 1 << 2;
  const BIT_LEVER = 1 << 3;
  const BIT_TABLET_ONE = 1 << 4;
  const BIT_TABLET_TWO = 1 << 5;
  const BIT_RALOS = 1 << 6;
  const BIT_RANUL = 1 << 7;
  const BIT_BLADE_PENDING = 1 << 8;
  const BIT_HOLE_SEEN = 1 << 9;
  const BIT_DOOR = 1 << 10;
  const BIT_SUN_STATUE_READ = 1 << 11;
  const BIT_SUN_INTRO = 1 << 12;
  const BIT_MOON_INTRO = 1 << 13;
  const BIT_VIBIA_INSIDE = 1 << 14; // her first talk in the house was heard
  const EXPLORE_BITS = BIT_TABLET_ONE | BIT_TABLET_TWO | BIT_RALOS | BIT_RANUL | BIT_DOOR;

  // Condition step ids (page "The Final Dawn").
  const COND_NOT_ELIGIBLE = "8Zj1PE";
  const COND_ELIGIBLE = "K8OGHQ";
  const COND_NO_ROBES = "wxJxRs";
  const COND_ROBES = "wULtBo";
  const COND_BAD_PHRASE = "IeESHx";
  const COND_GOOD_PHRASE = "frNcbs";
  const COND_NO_SPACE_BRANCH = "5hwIng";
  const COND_SPACE_BRANCH = "GZ5Gg7";
  const COND_SACK_GIVEN = "9nEa5R";
  const COND_NO_SACK = "CBvjdi";
  const COND_HAS_EMPTY_SACK = "nT7qU3";
  const COND_HAS_BRANCH = "Sd5Thx";
  const COND_HAS_BLACKJACK = "Evghag";
  const COND_PUZZLE_UNSOLVED = "QMfGQr";
  const COND_PUZZLE_UNSOLVED_SERVIUS = "07bk2p";
  const COND_PUZZLE_SOLVED_SERVIUS = "_kun3N";
  const COND_LEVER_NOT_PULLED = "LrZDqN";
  const COND_LEVER_PULLED = "y941EW";
  const COND_SUN_FIRST = "52ox-c";
  const COND_SUN_PROGRESS = "QX5yBI";
  // Moon Chamber talk. Ours does not move the Moon Chamber Itzla between plates, so "moved" is read as "kindling
  // placed", which live only allows once he has been moved past the fires.
  const COND_MOON_NOT_MOVED = "39eDor";
  const COND_MOON_FIRST = "CWTpDI";
  const COND_MOON_SPOKEN = "iGEw8B";
  const COND_MOON_MOVED_NO_KINDLING = "q0hpP8";
  const COND_MOON_KINDLING = "bQpHGR";
  const COND_SUN_NO_ESSENCE = "SHgONb";
  const COND_SUN_ESSENCE = "7s3Ci4";
  const COND_SUN_OK = "fdj1r5";
  const COND_SUN_FIRST_OK = "aBwKM-";
  const COND_SUN_DONE_STEP = "6LdoIs";
  const COND_SUN_FAIL = "XtiIjZ";
  const COND_ONE_CHAMBER = "PZsbxy";
  const COND_BOTH_CHAMBERS = "2UJ3XG";
  const COND_ITZLA_IN_COMBAT = "FVFktT";
  const COND_ITZLA_IDLE = "C-MNGR";
  const COND_INV_FULL_BLADE = "B8vwDI";
  const COND_INV_SPACE_BLADE = "TIcAVX";
  const COND_BLADE_LOST = "W691bV";
  const COND_NOT_ENOUGH_MONEY = "eUjzBe";
  const COND_ENOUGH_MONEY = "bH7R4B";
  const COND_BLADE_STORED = "gx8OJj";
  const COND_AKD_NOT_DONE = "VHoYmf";
  const COND_AKD_DONE = "pNnvX8";

  // Action/message step ids.
  const ACTION_MEETING_OPENS = "8udrXG";
  const ACTION_MEETING_ENDS = "EPLBr8";
  const ACTION_SERMON_PRISONER = "wjmcOW";
  const ACTION_SERMON_ENDS = "dt9a48";
  const ACTION_BACKROOM_STARTS = "pyiN3N";
  const ACTION_BACKROOM_ENDS = "1cZjnd";
  const ACTION_CHEST_CUTSCENE = "eBkDUz";
  const ACTION_CHEST_FIGHT = "6XJh_e";
  const ACTION_SAFEHOUSE_ENTER = "y4Y42F";
  const VIBIA_INSIDE_LAST_LINE = /^No\. This cultist could be back at any moment/;
  const ACTION_SACK_GIVEN = "pghDpt";
  const ACTION_INTERROGATE_ARRIVE = "ZWqy3O";
  const ACTION_INTERROGATION_ENDS = "UUadRX";
  const ACTION_TRAVEL_CAM_TORUM = "U0zok7";
  const ACTION_ATTALA_DEPART = "Suwm5i";
  const ACTION_BEER_GIVEN = "FvNbYY";
  const ACTION_PULL_LEVER = "pRXkuK";
  const ACTION_EAVESDROP_STARTS = "P7wxgd";
  const ACTION_TEUMO_ARRIVES = "Hrn9xX";
  const ACTION_HIDDEN_ENDS = "oo0Amt";
  const ACTION_REPORT2_DEPART = "AxIldc";
  const ACTION_FRAGMENT_GIVEN = "PEbJCo";
  const ACTION_TWINS_ENDS = "maos4n";
  const ACTION_TWINS_DEFEATED = "pLwSTY";
  const ACTION_ATTALA_DEPARTS = "CyoNQR";
  const ACTION_DESCEND = "Lv4I-P";
  /** The house's transcript messages that show an item. Ours: the branch and Alan's bones, which no recording has. */
  const MESSAGE_ITEMS = new Map([
    [ACTION_SACK_GIVEN, EMPTY_SACK_ITEM],
    ["G1-QRD", BRANCH_ITEM],
    ["eybo3x", MAKESHIFT_BLACKJACK_ITEM],
    ["7FvRb5", BASEMENT_KEY_ITEM],
    ["ULlVbf", ALANS_BONES_ITEM],
  ]);
  const ACTION_DOORS_OPEN = "Harl6K";
  const METZLI_FIGHT_LINE = "Time to finish this.";
  const ACTION_COMPLETE = "P0uE8w";

  /** Transient passphrase selections, keyed per player. */
  const phraseWords = new WeakMap();
  const sermonStarting = new WeakSet();
  const loggedInAtSermon = new WeakSet();
  const patrolStates = new WeakMap();
  /** Per-player owner-only quest NPCs. */
  const trackedNpcs = new Map();
  const safehouseDoorNpcs = new WeakMap();
  const safehouseTopObjects = new WeakMap();
  const teumoBarrels = new WeakMap();
  const teumoFireplace = new WeakMap();
  const strangeTileArrivals = new WeakMap();
  const moonKindlingPrompt = new WeakMap();
  const Scenes = createQuestScenes(api, {
    recoveryAttribute: SERMON_EXIT_ATTRIBUTE,
    // rsprox 232/3128 and 237/1162: every cutscene sets and clears both with cutscene_status, the roofs to 2 except in the
    // arrival at Cam Torum (3128 ticks 1228-1292).
    cutsceneVarbits: (scene) => [[FOV_CLAMP_VARBIT, 3], [HIDE_ROOFS_VARBIT, scene?.rules.hideRoofs ?? 2]],
    onEnd: (player, scene, logout) => scene.rules.afterEnd?.(logout),
  });
  // Only their own lines lead to the end of the trap, which lets the player go, and of Janus' interrogation, which gives the
  // camera back: no other click may close one. The talk after the interrogation can be left as any other.
  holdSceneClicks(api, (player) => {
    const name = Scenes.get(player)?.name;
    return InnerDoor.holds(player) || JanusTrap.holds(player) || Assault.holds(player) || Archive.holds(player) || name === BACKROOM_SCENE || name === EAVESDROP_SCENE || (name === "janus-interrogation" && player.getMovementQueue().isMovementBlocked());
  });
  let quest;

  // ==========================================================================
  // Small helpers
  // ==========================================================================

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit, on = true) {
    player.setAttribute(BITS_ATTRIBUTE, on ? bits(player) | bit : bits(player) & ~bit);
  }

  function held(player, itemId) {
    return player.getInventory().getAmount(itemId) > 0;
  }

  /**
   * The safehouse sack in any fill: farming's Fill, Remove-one and use-potato change Potatoes(3) to another count,
   * and that sack must still stop the ground one respawning.
   */
  /** The bank only, every tab but the search view. */
  function banked(player, itemId) {
    return (player.getBanks?.() ?? []).some((bank, tab) =>
      tab !== api.core.Bank.BANK_SEARCH_TAB_INDEX && bank?.getAmount?.(itemId) > 0);
  }

  /** Only one Arkan blade may exist (Wiki): carried, wielded or banked all count. */
  function ownsBlade(player) {
    return held(player, ARKAN_BLADE_ITEM) || player.getEquipment().getAmount(ARKAN_BLADE_ITEM) > 0
      || banked(player, ARKAN_BLADE_ITEM);
  }

  /** Wiki: "any dropped blades are deleted upon repurchasing", so the player's own ground blades go. */
  function deleteDroppedBlades(player) {
    const manager = api.getItemOnGroundManager();
    for (const groundItem of manager.ownedBy(player.getUsername())) {
      if (groundItem.getItem().getId() === ARKAN_BLADE_ITEM) manager.deregister(groundItem);
    }
  }

  function heldPotatoSack(player) {
    for (let count = 1; count <= 10; count++) {
      const id = api.core.CacheDefinitions.getObjId(`sack_potato_${count}`);
      if (id != null && id >= 0 && held(player, id)) return true;
    }
    return false;
  }

  function freeSlots(player) {
    return player.getInventory().getFreeSlots();
  }

  function give(player, itemId, fullMessage) {
    if (freeSlots(player) <= 0) {
      if (fullMessage) player.sendMessage(fullMessage);
      return false;
    }
    player.getInventory().adds(itemId, 1);
    return true;
  }

  function showItem(player, itemId, text, sound) {
    if (sound) player.getPacketSender().sendSoundEffect(sound, 1, 0);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
  }

  function showStatement(player, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  }

  /** A gesture, and what comes of it a tick later. Ours: not for a player who is gone or has moved by then. */
  function gesture(player, animation, ready, action) {
    const from = player.getLocation().clone();
    player.performAnimation(new Animation(animation));
    Scenes.later(player, 1, () => {
      if (player.isRegistered() && player.getLocation().equals(from) && ready()) action();
    });
  }

  function questActive(player) {
    return quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player);
  }

  function questComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function twilightOwnsCrypt(player) {
    const request = { player, key: "twilights_promise", stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    return request.stage >= 8 && request.stage <= 12;
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    return (
      skills.getMaxLevel(Skill.THIEVING) >= 66 &&
      skills.getMaxLevel(Skill.RUNECRAFTING) >= 52 &&
      skills.getMaxLevel(Skill.FLETCHING) >= 52 &&
      questComplete(player, "the_heart_of_darkness") &&
      questComplete(player, "perilous_moons") &&
      questComplete(player, "twilights_promise") &&
      questComplete(player, "children_of_the_sun")
    );
  }

  function wearingEmissaryRobes(player) {
    const equipment = player.getEquipment();
    const body = equipment.get(Equipment.BODY_SLOT)?.getId?.();
    const legs = equipment.get(Equipment.LEG_SLOT)?.getId?.();
    return body === ItemIdentifiers.EMISSARY_ROBE_TOP && legs === ItemIdentifiers.EMISSARY_ROBE_BOTTOM;
  }

  const EMISSARY_ROBE_IDS = new Set([
    ItemIdentifiers.EMISSARY_HOOD,
    ItemIdentifiers.EMISSARY_ROBE_TOP,
    ItemIdentifiers.EMISSARY_ROBE_BOTTOM,
    ItemIdentifiers.EMISSARY_SANDALS,
  ]);

  function robedInBasement(player) {
    const location = player.getLocation();
    const { minX, maxX, minY, maxY, z } = TEMPLE_BASEMENT_ZONE;
    if (location.getZ() !== z || location.getX() < minX || location.getX() > maxX) return false;
    return location.getY() >= minY && location.getY() <= maxY && wearingEmissaryRobes(player);
  }

  /** 1162 ticks 8386-8389: in the temple's basement in robes, every piece of gear put on is refused, a line each. */
  function keepRobesOn(event) {
    if (EMISSARY_ROBE_IDS.has(event.item?.getId?.()) || !robedInBasement(event.player)) return;
    event.allow = false;
    if (!event.unprompted) event.player.sendMessage(KEEP_ROBES_ON_MESSAGE);
  }

  /**
   * The Wiki's Final Dawn guide: "While in the basement you will be unable to unequip your robes." No recording
   * shows the attempt. Ours: the line, reused from the equip refusal, as the Wiki gives no text.
   */
  function keepRobesOnWhenRemoving(event) {
    if (!EMISSARY_ROBE_IDS.has(event.item?.getId?.()) || !robedInBasement(event.player)) return;
    event.allow = false;
    event.player.sendMessage(KEEP_ROBES_ON_MESSAGE);
  }

  function play(player, npcId, variant, select, npc = null) {
    return startTranscript(api, player, npcId, PAGE, variant, select, npc);
  }

  function correctPassphrase(player) {
    const words = phraseWords.get(player) ?? [];
    return words.length === 2 && words[0] === "Final." && words[1] === "Dawn.";
  }

  /** Plays a captured camera move and resets it unless the scene replaces it first. */
  const cameraTokens = new WeakMap();

  function cameraBeat(player, move, look, resetTicks = 40) {
    const token = (cameraTokens.get(player) ?? 0) + 1;
    cameraTokens.set(player, token);
    Scenes.camera(player, move, look);
    Scenes.later(player, resetTicks, () => {
      if (player.isRegistered?.() === false || cameraTokens.get(player) !== token) return;
      player.getPacketSender().sendCameraReset();
    });
  }

  /** The capture's short fade-out/fade-in beat around a scene change. */
  function fadePulse(player) {
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      Scenes.fade(player, false);
      Scenes.later(player, 2, () => Scenes.closeFade(player));
    });
  }

  /** Fades to black, runs `action`, then fades back in on the captured 2-tick beat. */
  function fadedStep(player, action, holdTicks = 2) {
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    Scenes.later(player, holdTicks, () => {
      action();
      Scenes.fade(player, false);
      Scenes.later(player, 2, () => {
        Scenes.closeFade(player);
        Scenes.controls(player, false);
      });
    });
  }

  /** Runs `action` once the player's chatbox is clear, so a closing transcript cannot wipe it. */
  function whenIdle(player, action) {
    if (!TaskManager || !CountdownTask) {
      action();
      return;
    }
    TaskManager.submit(
      new CountdownTask(player, 2, () => {
        if (player.isRegistered?.() === false) return;
        const chatting =
          player.getDialogueManager?.()?.isActive?.() === true ||
          api.core.MultiChatboxPrompt?.getPending?.(player) != null;
        if (chatting) {
          whenIdle(player, action);
          return;
        }
        action();
      })
    );
  }

  function isEmissaryTempleNpc(npcId) {
    return EMISSARY_TEMPLE_NPC_IDS.has(npcId);
  }

  function npcIdOf(event) {
    return event.npcId ?? event.npc?.getId?.();
  }

  // ==========================================================================
  // Tracked owner-only NPC spawns
  // ==========================================================================

  function tracked(player, key) {
    return trackedNpcs.get(player)?.get(key) ?? null;
  }

  function syncTracked(player, key, definition) {
    const tracked = trackedNpcs.get(player) ?? new Map();
    trackedNpcs.set(player, tracked);
    const existing = tracked.get(key);
    if (!definition) {
      if (existing?.isRegistered?.()) api.removeNpc(existing);
      if (existing) tracked.delete(key);
      return null;
    }
    if (existing?.isRegistered?.() && existing.getId?.() === definition.id) {
      const at = existing.getLocation?.();
      if (at && !definition.patrols && (at.getX() !== definition.x || at.getY() !== definition.y || at.getZ() !== definition.z)) {
        existing.moveTo?.(new Location(definition.x, definition.y, definition.z));
      }
      return existing;
    }
    if (existing?.isRegistered?.()) api.removeNpc(existing);
    const npc = api.spawnNpc({ ...definition, owner: player, ownerOnly: true });
    if (npc) tracked.set(key, npc);
    return npc;
  }

  const SAFEHOUSE_LOOT = [
    { itemId: POTATO_SACK_ITEM, x: 1645, y: 3091, z: 0 },
    { itemId: KNIFE_ITEM, x: 1646, y: 3095, z: 0 },
    { itemId: ItemIdentifiers.BUCKET, x: 1644, y: 3093, z: 0 },
    { itemId: ItemIdentifiers.CHEESE, x: 1646, y: 3094, z: 0 },
  ];

  /** What ensureSafehouseLoot has put down, by username. */
  const safehouseLoot = new Map();

  /** The player's own loot that was put down outside `area` (every one without it) goes. */
  function clearSafehouseLoot(player, area) {
    const username = player.getUsername();
    const placed = (safehouseLoot.get(username) ?? []).filter((ground) => !ground.isPendingRemoval());
    const inside = (ground) => area !== undefined && ground.getPrivateArea() === area;
    for (const ground of placed) if (!inside(ground)) api.getItemOnGroundManager().deregister(ground);
    const kept = placed.filter(inside);
    if (kept.length) safehouseLoot.set(username, kept);
    else safehouseLoot.delete(username);
    return kept;
  }

  /**
   * Captured ground loot inside the Janus house; the purse appears upstairs. It lies where the player can take it:
   * once Vibia is let in that is the house's own copy, so nothing is put down before that is open. It is the player's
   * alone and stays (rsprox 232/3128 t980: 65534 ticks); the street's house has an ordinary knife as well (t941).
   */
  function ensureSafehouseLoot(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_HOME || stage > STAGE_JANUS || !inSafehouseZone(player)) return;
    if (stage >= STAGE_HOUSE_OPEN && Scenes.get(player)?.name !== "safehouse-door") return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const area = player.getPrivateArea?.() ?? null;
    const placed = clearSafehouseLoot(player, area);
    safehouseLoot.set(player.getUsername(), placed);
    // The purse is there again for a player whose blackjack is lost: another needs both parts.
    const purse = (stage >= STAGE_UPSTAIRS && stage <= STAGE_PURSE_SAND)
      || (stage === STAGE_TRAP && !ownsAnywhere(api, player, MAKESHIFT_BLACKJACK_ITEM));
    const loot = purse
      ? [...SAFEHOUSE_LOOT, { itemId: COIN_PURSE_ITEM, x: 1649, y: 3096, z: 1 }]
      : SAFEHOUSE_LOOT;
    for (const entry of loot) {
      if ([KNIFE_ITEM, ItemIdentifiers.BUCKET, ItemIdentifiers.CHEESE].includes(entry.itemId) && held(player, entry.itemId)) continue;
      if (entry.itemId === POTATO_SACK_ITEM &&
        (hasBit(player, BIT_SACK_GIVEN) || heldPotatoSack(player) || held(player, EMPTY_SACK_ITEM))) continue;
      if (entry.itemId === COIN_PURSE_ITEM &&
        (held(player, COIN_PURSE_ITEM) || held(player, EMPTY_COIN_PURSE_ITEM) || held(player, SANDY_COIN_PURSE_ITEM))) continue;
      const tile = new Location(entry.x, entry.y, entry.z);
      if (manager.getGroundItem?.(player.getUsername(), entry.itemId, tile, area)) continue;
      const options = { goesGlobal: false, despawnDelay: 65534 };
      placed.push(Scenes.prop(manager.registerLocation(player, new Item(entry.itemId, 1), tile, area, options)));
    }
  }

  /** A blackjack or purse destroyed in the house: the purse lies upstairs again at once, not at the next visit. */
  function replaceDestroyedPurse({ player, itemId }) {
    if (![MAKESHIFT_BLACKJACK_ITEM, COIN_PURSE_ITEM, EMPTY_COIN_PURSE_ITEM, SANDY_COIN_PURSE_ITEM].includes(itemId)) return;
    if (inSafehouseZone(player)) ensureSafehouseLoot(player);
  }

  /** Owner-only temple patrol from capture 3128; stops at the Enforcer fight. */
  function startTemplePatrol(player, npc) {
    if (patrolStates.has(player)) return;
    const state = { npc, x: npc.getLocation().getX(), direction: 1, wait: 0, key: {} };
    patrolStates.set(player, state);
    const step = () => {
      if (patrolStates.get(player) !== state || npc.isRegistered?.() === false) return;
      const location = player.getLocation();
      const guard = npc.getLocation?.();
      if (
        guard &&
        location.getZ() === TEMPLE_PATROL_TILE.z &&
        Math.abs(location.getX() - guard.getX()) <= 2 &&
        Math.abs(location.getY() - guard.getY()) <= 1
      ) {
        Lockpicking.cancel(player);
        player.getPacketSender().sendInterfaceRemoval();
        npc.forceChat?.("This area is off limits to you!");
        player.sendMessage("A guard spots you in a restricted area and kicks you out.");
        player.moveTo(new Location(TEMPLE_PATROL_KICK_TILE.x, TEMPLE_PATROL_KICK_TILE.y, TEMPLE_PATROL_KICK_TILE.z));
        state.wait = TEMPLE_PATROL_SHOUT_WAIT;
      } else if (state.wait > 0) {
        state.wait--;
      } else if (guard && !npc.isNeedsPlacement()) {
        // Walked, not placed: an NPC placed anew each tick is never sent to the player he throws out.
        state.x += state.direction;
        npc.getMovementQueue().addCheckpoint(new Location(state.x, TEMPLE_PATROL_TILE.y, TEMPLE_PATROL_TILE.z));
        if (state.x >= TEMPLE_PATROL_MAX_X || state.x <= TEMPLE_PATROL_TILE.x) {
          state.direction = state.x >= TEMPLE_PATROL_MAX_X ? -1 : 1;
          state.wait = TEMPLE_PATROL_END_WAIT;
        }
      }
      TaskManager.submit(new CountdownTask(state.key, 1, step));
    };
    TaskManager.submit(new CountdownTask(state.key, 1, step));
  }

  function stopTemplePatrol(player) {
    const state = patrolStates.get(player);
    if (!state) return;
    TaskManager.cancelTasks(state.key);
    patrolStates.delete(player);
  }

  function ensureQuestNpcs(player) {
    if (!player) return;
    const stage = quest.getStage(player);
    if (quest.isComplete(player)) return;
    const templePhase = stage >= STAGE_TASKED && stage < STAGE_REPORTED;
    syncTracked(player, "emissary-temple", templePhase
      ? { id: EMISSARY_TEMPLE_ID, x: 1676, y: 3244, z: 0, wanderRadius: 0 }
      : null);
    const patrolActive = stage >= STAGE_SERMON && stage < STAGE_FIGHT;
    const patrol = syncTracked(player, "temple-patrol", patrolActive
      ? { id: TEMPLE_PATROL_ID, ...TEMPLE_PATROL_TILE, wanderRadius: 0, patrols: true }
      : null);
    if (patrolActive && patrol) startTemplePatrol(player, patrol);
    else stopTemplePatrol(player);
    const homeInvasion = stage >= STAGE_REPORTED && stage <= STAGE_JANUS;
    syncTracked(player, "vibia-house", homeInvasion
      ? (stage >= STAGE_HOUSE_OPEN
        ? { id: VIBIA_INSIDE_ID, x: 1651, y: 3093, z: 0, face: 3, wanderRadius: 0 } // west (3128 tick 1008)
        : { id: VIBIA_OUTSIDE_ID, x: 1653, y: 3087, z: 0, wanderRadius: 0 })
      : null);
    syncTracked(player, "guard-dog", homeInvasion
      ? { id: GUARD_DOG_ID, x: stage === STAGE_JANUS ? 1650 : 1651, y: 3094, z: 0, wanderRadius: 0 }
      : null);
    syncTracked(player, "janus-captured", stage === STAGE_JANUS && hasBit(player, BIT_JANUS_CAPTURED)
      ? { id: JANUS_UNCONSCIOUS_ID, x: 1647, y: 3093, z: 0, wanderRadius: 0 }
      : null);
    const groupAtGate = stage === STAGE_TRAVEL || stage === STAGE_ARRIVED;
    for (const [key, [id, x, y]] of Object.entries(CAM_TORUM_GROUP)) {
      syncTracked(player, key, groupAtGate ? { id, x, y, z: 1, face: 1, wanderRadius: 0 } : null);
    }
    for (const [key, [id, x, y]] of Object.entries(TEUMO_HOUSE_GROUP)) {
      // Attala and Servius go down to the basement once it is open; Galna stays.
      const until = id === GALNA_ID ? STAGE_NEYPOTZLI : STAGE_TEUMO_BASEMENT;
      syncTracked(player, key, stage >= STAGE_MARKET && stage < until
        ? { id, x, y, z: TEUMO_HOUSE_Z, wanderRadius: 0 }
        : null);
    }
    const inTeumoBasement = stage >= STAGE_TEUMO_BASEMENT && stage < STAGE_NEYPOTZLI;
    syncTracked(player, "attala-basement", inTeumoBasement
      ? { id: ATTALA_BASEMENT_ID, x: 1466, y: 9571, z: 0, wanderRadius: 0 }
      : null);
    syncTracked(player, "servius-basement", inTeumoBasement
      ? { id: SERVIUS_BASEMENT_ID, x: 1467, y: 9570, z: 0, wanderRadius: 0 }
      : null);
    syncTracked(player, "eyatlalli", stage >= STAGE_NEYPOTZLI_ENTRY && stage < STAGE_LOCATE
      ? { id: EYATLALLI_TALK_ID, x: 1439, y: 9627, z: 1, wanderRadius: 0 }
      : null);
    if (stage === STAGE_TWINS_FIGHT) {
      spawnTwins(player);
    } else {
      syncTracked(player, "chimalli", null);
      syncTracked(player, "lucius", null);
    }
    for (const [key, [id, x, y]] of Object.entries(CHAMBER_GROUP)) {
      syncTracked(player, key, stage === STAGE_TWINS && !groupArriving.has(player) ? { id, x, y, z: 0, face: 1, wanderRadius: 0 } : null);
    }
    // A saved stage-62 fight resumes with the captured Metzli actor; spawnMetzli is idempotent.
    if (stage === STAGE_METZLI) spawnMetzli(player);
    syncTracked(player, "servius-teklan", stage === STAGE_ATTALA_DONE || stage === STAGE_CRYPT
      ? { id: SERVIUS_CRYPT_ID, x: 1236, y: 3105, z: 0, wanderRadius: 0 }
      : null);
    const itzlaTile = itzlaTileForStage(stage);
    const sunPuzzle = stage === STAGE_CAVERN;
    const sunStand = sunItzlaStandTile(player);
    syncTracked(player, "itzla", itzlaTile && !sunPuzzle
      ? { id: ITZLA_QUEST_ID, x: itzlaTile.x, y: itzlaTile.y, z: itzlaTile.z, wanderRadius: 0 }
      : null);
    syncTracked(player, "itzla-sun", sunPuzzle
      ? { id: SUN_PUZZLE_ITZLA_ID, x: sunStand[0], y: sunStand[1], z: SUN_PUZZLE_ITZLA_TILE.z, wanderRadius: 0 }
      : null);
    syncTracked(player, "itzla-moon", sunPuzzle
      ? { id: MOON_PUZZLE_ITZLA_ID, x: MOON_PUZZLE_ITZLA_TILE.x, y: MOON_PUZZLE_ITZLA_TILE.y, z: MOON_PUZZLE_ITZLA_TILE.z, wanderRadius: 0 }
      : null);
    ensureTeumoBarrels(player);
  }

  function itzlaTileForStage(stage) {
    if (stage >= STAGE_ENNIUS && stage <= STAGE_ENNIUS_DEAD) return { x: 1312, y: 9493, z: 1 };
    if (stage === STAGE_DESCEND || stage === STAGE_LOWER_CRYPT) return { x: 1324, y: 9371, z: 0 };
    if (stage === STAGE_CAVERN) return { x: 1327, y: 9446, z: 1 };
    if (stage >= STAGE_PUZZLES_DONE && stage <= STAGE_DOORS) return { x: 1311, y: 9464, z: 1 };
    // 3128 3846: in the confrontation Itzla stands by the doors (14278 at 1312,9490), Metzli on her own tile.
    if (stage === STAGE_METZLI) return { x: 1312, y: 9490, z: 1 };
    if (stage >= STAGE_METZLI_DEAD && stage <= STAGE_ARCHIVE) return { x: 1311, y: 9497, z: 1 };
    if (stage >= STAGE_EXPLORE) return { x: 1311, y: 9533, z: 1 };
    return null;
  }

  /** Mirror only the progress the plugin actually holds into Quest Helper's subvarbits. */
  function syncQuestVarbits(player) {
    const stage = quest.getStage(player);
    const flags = bits(player);
    const sun = Math.max(0, Math.min(3, Number(player.getAttribute(SUN_ATTRIBUTE)) || 0));
    const moon = Math.max(0, Math.min(3, Number(player.getAttribute(MOON_ATTRIBUTE)) || 0));
    const sender = player.getPacketSender();
    // He leaves the ground floor for good as the meeting upstairs ends (3128 tick 139, 1162 tick 7462).
    if (stage >= STAGE_TASKED) sender.sendVarbit(SERVIUS_DOWNSTAIRS_VARBIT, 0);
    sender.sendVarbit(BEER_GIVEN_VARBIT, stage >= STAGE_TEUMO_BASEMENT ? 1 : 0);
    // The key actually opening the drawers is only represented by its result:
    // the canvas was taken or has already been used on the painting.
    sender.sendVarbit(TEMPLE_DRAW_UNLOCKED_VARBIT,
      stage >= STAGE_BACKROOM && (held(player, CANVAS_PIECE_ITEM) || stage >= STAGE_SCROLL) ? 1 : 0);
    sender.sendVarbit(SUN_PROGRESS_VARBIT, sun);
    // The first engraving read sets it until the puzzle is solved (3128 t3265 to t3380); a placed Itzla also does.
    sender.sendVarbit(SUN_ITZLA_STATE_VARBIT, sun < 3 && (hasBit(player, BIT_SUN_STATUE_READ) || ensureSunItzla(player) !== -1) ? 1 : 0);
    sender.sendVarbit(MOON_PROGRESS_VARBIT, moon);
    sender.sendVarbit(FINAL_RALOS_VARBIT, flags & BIT_RALOS ? 1 : 0);
    sender.sendVarbit(FINAL_RANUL_VARBIT, flags & BIT_RANUL ? 1 : 0);
    sender.sendVarbit(FINAL_TABLET_VARBIT, flags & BIT_TABLET_ONE ? 1 : 0);
    sender.sendVarbit(FINAL_DOOR_VARBIT, flags & BIT_DOOR ? 1 : 0);
    sender.sendVarbit(VIBIA_HOUSE_CHAT_VARBIT, flags & BIT_VIBIA_INSIDE ? 1 : 0);
    sender.sendVarbit(SUN_INTRO_VARBIT, heardSunIntro(player) ? 1 : 0);
    sender.sendVarbit(MOON_INTRO_VARBIT, hasBit(player, BIT_MOON_INTRO) ? 1 : 0);
    sender.sendVarbit(LIFT_ACTIVATED_VARBIT, liftActivated(player) ? 1 : 0);
  }

  function liftActivated(player) {
    return Number(player.getAttribute(LIFT_ACTIVATED_ATTRIBUTE)) === 1;
  }

  /** Runs on the tick after arriving: the touch a tick later, the lift on the tick after that. */
  function activateLift(player) {
    Scenes.later(player, 1, () => {
      player.performAnimation(new Animation(LIFT_TOUCH_ANIM));
      player.getPacketSender().sendSound(LIFT_TOUCH_SOUND, 1, 20);
    });
    Scenes.later(player, 2, () => {
      if (!player.isRegistered() || liftActivated(player)) return; // logged out, or a second Inspect landed first
      player.setAttribute(LIFT_ACTIVATED_ATTRIBUTE, 1);
      player.getPacketSender().sendVarbit(LIFT_ACTIVATED_VARBIT, 1);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, LIFT_ACTIVATED_MESSAGE)));
    });
  }

  function handleBootstrap({ player }) {
    syncQuestVarbits(player);
  }

  function setStage(player, stage) {
    quest.setStage(player, stage);
    if (stage === STAGE_CAVERN) ensureSunItzla(player);
    ensureQuestNpcs(player);
    ensureSafehouseLoot(player);
    syncQuestVarbits(player);
  }

  // ==========================================================================
  // Quest scenery the cache maps only in its non-interactive variant
  // ==========================================================================

  // ==========================================================================
  // Talk-to handlers
  // ==========================================================================

  /** The meeting with the Queen, from the cutscene's opening on, out of the talk that starts the quest. */
  function meetingSteps() {
    const find = (steps) => {
      const opens = steps.findIndex((step) => step.id === ACTION_MEETING_OPENS);
      if (opens >= 0) return steps.slice(opens);
      for (const step of steps) {
        for (const branch of [step, ...(step.options ?? [])]) {
          const found = Array.isArray(branch.steps) ? find(branch.steps) : null;
          if (found) return found;
        }
      }
      return null;
    };
    return find(loadTranscripts(api)?.[PAGE]?.variants?.["infiltration-ii-talking-to-servius"] ?? []) ?? [];
  }

  function talkServius(event) {
    const npcId = npcIdOf(event);
    if (!SERVIUS_IDS.has(npcId)) return false;
    const { player } = event;
    if (waitsInTeumoHome(event, SERVIUS_HOUSE_ID) && talkInTeumoHome(player)) return true;
    // Yield only during Twilight's crypt conversation, preserving later quests'
    // post-quest dialogue when the earlier quest is already complete.
    if (npcId === NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS_2 && twilightOwnsCrypt(player)) return false;
    if (quest.isComplete(player)) {
      play(player, npcId, "post-quest-dialogue-talking-to-servius");
      return true;
    }
    if (!questActive(player)) {
      // Cache 14054 transforms to 13694 on varbit 16668: the palace Servius, who offers the start.
      if (!SERVIUS_IDS.has(npcId)) return false;
      // The Heart of Darkness owns Servius for its own stage-74 hand-in; only
      // offer the next quest's start once that quest is actually complete.
      if (!questComplete(player, "the_heart_of_darkness")) return false;
      play(player, npcId, "infiltration-ii-talking-to-servius");
      return true;
    }
    const stage = quest.getStage(player);
    if (stage < STAGE_TASKED) {
      // The transcript's next step only points back at the meeting, so play the meeting itself in its place.
      play(player, npcId, "infiltration-ii-talking-to-servius-talking-to-servius-again-before-going-to-meet-with-queen-zyanyi",
        (steps) => [...steps.filter((step) => step.type !== "jump"), ...meetingSteps()]);
      return true;
    }
    if (stage < STAGE_REPORTED) {
      play(player, npcId, "infiltration-ii-talking-to-servius-talking-to-servius-again-after-meeting-with-queen-zyanyi");
      return true;
    }
    if (stage === STAGE_REPORTED) {
      // The report is the same talk with either of them.
      play(player, npcId, "home-invasion-talking-to-queen-zyanyi-or-servius");
      setStage(player, STAGE_SAFEHOUSE);
      return true;
    }
    if (stage >= STAGE_SAFEHOUSE && stage < STAGE_QUEEN_CAM) {
      play(player, npcId, "home-invasion-talking-to-queen-zyanyi-or-servius-talking-to-servius-again");
      return true;
    }
    if (event.npc && event.npc === tracked(player, "gate-servius")) return meetAtGate(player);
    if (stage >= STAGE_QUEEN_CAM && stage < STAGE_CAM_TORUM) {
      play(player, npcId, "home-invasion-interrogating-janus-talking-to-servius-before-leaving-for-cam-torum");
      return true;
    }
    if (stage === STAGE_MARKET) {
      play(player, npcId, "dwarven-traitor-talking-to-servius-or-attala");
      return true;
    }
    if (stage === STAGE_TEUMO_BASEMENT || stage === STAGE_PUZZLE) {
      play(player, npcId, "dwarven-traitor-talking-to-servius-in-the-basement");
      return true;
    }
    if (stage >= STAGE_LEVER && stage <= STAGE_EAVESDROP) {
      play(player, npcId, "dwarven-traitor-talking-to-servius-or-attala-2");
      return true;
    }
    if (stage === STAGE_ATTALA_DONE) {
      play(player, npcId, "crypt-assault-talking-to-servius");
      setStage(player, STAGE_CRYPT);
      return true;
    }
    if (stage === STAGE_CRYPT) {
      play(player, npcId, "crypt-assault-talking-to-servius-talking-to-servius-again");
      return true;
    }
    return false;
  }

  /** For a player who made their own way, or whose meeting with Katlo was cut short: it plays from its start. */
  function meetAtGate(player) {
    if (![STAGE_TRAVEL, STAGE_ARRIVED].includes(quest.getStage(player))) return false;
    CamTorumArrival.begin(player);
    return true;
  }

  function talkQueen(event) {
    const npcId = npcIdOf(event);
    if (!QUEEN_IDS.has(npcId)) return false;
    const { player } = event;
    if (quest.isComplete(player)) {
      play(player, npcId, "post-quest-dialogue-talking-to-queen-zyanyi");
      return true;
    }
    const stage = quest.getStage(player);
    if (stage >= STAGE_STARTED && stage < STAGE_REPORTED) {
      play(player, npcId, "infiltration-ii-talking-to-servius-talking-to-queen-zyanyi-again");
      return true;
    }
    if (stage === STAGE_REPORTED) {
      play(player, npcId, "home-invasion-talking-to-queen-zyanyi-or-servius");
      setStage(player, STAGE_SAFEHOUSE);
      return true;
    }
    if (stage >= STAGE_SAFEHOUSE && stage < STAGE_QUEEN_CAM) {
      play(player, npcId, "home-invasion-talking-to-queen-zyanyi-or-servius-talking-to-queen-zyanyi-again");
      return true;
    }
    if (event.npc && event.npc === tracked(player, "gate-queen")) return meetAtGate(player);
    if (stage >= STAGE_QUEEN_CAM && stage < STAGE_CAM_TORUM) {
      play(player, npcId, "home-invasion-interrogating-janus-talking-to-the-queen-again-after-refusing-her-offer-to-travel-to-cam-torum");
      return true;
    }
    return false;
  }

  function talkItzla(event) {
    const npcId = npcIdOf(event);
    if (!ITZLA_IDS.has(npcId)) return false;
    const { player } = event;
    if (quest.isComplete(player)) {
      play(player, npcId, "post-quest-dialogue-talking-to-prince-itzla");
      return true;
    }
    const stage = quest.getStage(player);
    // 14281 stands only in the Moon Chamber, and only at stage 55.
    if (stage === STAGE_CAVERN && npcId === MOON_PUZZLE_ITZLA_ID) {
      play(player, npcId, MOON_CHAMBER_TALK, moonChamberSteps(player));
      return true;
    }
    if (stage === STAGE_CAVERN && inSunRoom(player)) {
      play(player, npcId, "crypt-assault-sun-chamber-talking-to-prince-itzla",
        heardSunIntro(player) ? undefined : (steps) => [...sunChamberIntro(), ...steps.filter((step) => step.type === "choice")]);
      return true;
    }
    if (stage >= STAGE_ENNIUS && stage <= STAGE_LOWER_CRYPT) {
      play(player, npcId, "crypt-assault-upon-entering-the-southern-area-of-the-tonali-cavern-after-the-cutscene");
      return true;
    }
    if (stage === STAGE_CAVERN || stage === STAGE_PUZZLES_DONE) {
      play(player, npcId, BETWEEN_CHAMBERS_TALK);
      return true;
    }
    // The archive is behind the entrance to the ruins (Archive.TheFinalDawn.js), not in his talk.
    if (stage === STAGE_METZLI_DEAD || stage === STAGE_ARCHIVE) {
      play(player, npcId, "crypt-assault-upon-defeating-metzli-talking-to-itzla-again");
      return true;
    }
    if (stage >= STAGE_EXPLORE_DONE && hasBit(player, BIT_BLADE_PENDING)) {
      play(player, npcId, "crypt-assault-upon-fully-exploring-the-area-talking-again-if-inventory-was-full");
      return true;
    }
    if (stage === STAGE_EXPLORE_DONE || stage === STAGE_FINALE) {
      play(player, npcId, "crypt-assault-upon-fully-exploring-the-area");
      return true;
    }
    return false;
  }

  /**
   * The first talk in the Sun Chamber (1162 ticks 9982-9987, 3128 ticks 3279-3286, both at stage 55): the Wiki's
   * between-chambers opening, ending on live's own last line, then straight to the chamber's menu, with the captured
   * heads. The talks after it are the Wiki's chamber talk: "I think we're making progress, [player name]." once an
   * altar is imbued (1162 ticks 10020 and 10045, 3128 ticks 3324 and 3360), else "This room is fascinating...",
   * which neither recording shows.
   */
  function sunChamberIntro() {
    const opening = loadTranscripts(api)[PAGE].variants[BETWEEN_CHAMBERS_TALK].slice(0, 3);
    return [...opening, SUN_INTRO_LAST_LINE].map((step, index) => ({ ...step, expression: SUN_INTRO_HEADS[index] }));
  }

  /**
   * The opening was heard: its last line has shown, or an altar is imbued. An imbue needs Itzla on the other altar,
   * which only the talk's menu asks for, so a save part way through the chamber had that talk already.
   */
  function heardSunIntro(player) {
    return hasBit(player, BIT_SUN_INTRO) || (Number(player.getAttribute(SUN_ATTRIBUTE)) || 0) > 0;
  }

  /**
   * The Moon Chamber talk with its first-time or spoken-before lines picked as it starts. The Wiki has them as sibling
   * conditions that each jump on to the shared tail, and the runtime judges the next sibling after a jump: the
   * first-time branch's last line sets the bit, so judged then, the spoken-before lines would follow it in one talk.
   */
  function moonChamberSteps(player) {
    const first = !hasBit(player, BIT_MOON_INTRO);
    const pick = (steps) => steps.flatMap((step) => {
      if (step.type !== "condition") return [step];
      if (step.id === COND_MOON_FIRST || step.id === COND_MOON_SPOKEN) {
        return (step.id === COND_MOON_FIRST) === first ? step.steps.filter((inner) => inner.type !== "jump") : [];
      }
      return [{ ...step, steps: pick(step.steps ?? []) }];
    });
    return pick;
  }

  /** Players for whom the screen is going dark after the twins' fight: Attala and her guards are not there yet. */
  const groupArriving = new WeakSet();

  function talkAttala(event) {
    const npcId = npcIdOf(event);
    if (!ATTALA_IDS.has(npcId)) return false;
    const { player } = event;
    if (waitsInTeumoHome(event, ATTALA_HOUSE_ID) && talkInTeumoHome(player)) return true;
    if (quest.isComplete(player)) {
      const talked = player.getAttribute(POST_ATTALA_ATTRIBUTE) === true;
      play(player, npcId, talked
        ? "post-quest-dialogue-talking-to-attala-subsequent-post-quest"
        : "post-quest-dialogue-talking-to-attala-initial-post-quest");
      player.setAttribute(POST_ATTALA_ATTRIBUTE, true);
      return true;
    }
    const stage = quest.getStage(player);
    if (stage === STAGE_CAM_TORUM || stage === STAGE_MARKET) {
      play(player, npcId, "dwarven-traitor-talking-to-servius-or-attala");
      return true;
    }
    if (stage === STAGE_TEUMO) {
      play(player, npcId, "dwarven-traitor-talking-to-attala-or-galna");
      return true;
    }
    if (stage === STAGE_TEUMO_BASEMENT) {
      play(player, npcId, "dwarven-traitor-talking-to-attala-in-the-basement");
      return true;
    }
    if (stage >= STAGE_LEVER && stage <= STAGE_EAVESDROP) {
      play(player, npcId, "dwarven-traitor-talking-to-servius-or-attala-2");
      return true;
    }
    // The chamber's own (a click on 14340 arrives as the form the player sees, 14339): Cam Torum's keeps her usual talk.
    if (stage === STAGE_TWINS && (npcId === ATTALA_CHAMBER_ID || npcId === NpcIdentifiers.ATTALA_4)) {
      // Talked to again she starts at "There you are" (1162 tick 9441), without the line about her arrival.
      play(player, ATTALA_CHAMBER_ID, "interlopers-in-neypotzli-upon-defeating-lucius-and-chimalli",
        (steps) => steps.filter((step) => step.id !== ACTION_TWINS_DEFEATED));
      return true;
    }
    return false;
  }

  function talkGalna(event) {
    return npcIdOf(event) === GALNA_ID && talkInTeumoHome(event.player);
  }

  /** The event names the shape shown (14377, 14339); who stands in the house is told by the NPC itself. */
  const waitsInTeumoHome = (event, id) => event.npc?.getId?.() === id;

  /** The three of them talk as one: whoever is spoken to first, the arrival plays and moves the quest on. */
  function talkInTeumoHome(player) {
    if (quest.getStage(player) === STAGE_MARKET) {
      play(player, GALNA_ID, "dwarven-traitor-entering-teumo-s-home");
      setStage(player, STAGE_TEUMO);
      player.setAttribute(TEUMO_INTRO_ATTRIBUTE, true);
      if (!held(player, BEER_ITEM)) player.getInventory().adds(BEER_ITEM, 1);
      return true;
    }
    if (quest.getStage(player) !== STAGE_TEUMO) return false;
    if (player.getAttribute(TEUMO_INTRO_ATTRIBUTE) === true) {
      play(player, GALNA_ID, "dwarven-traitor-talking-to-attala-or-galna");
      return true;
    }
    play(player, GALNA_ID, "dwarven-traitor-entering-teumo-s-home");
    player.setAttribute(TEUMO_INTRO_ATTRIBUTE, true);
    if (!held(player, BEER_ITEM)) player.getInventory().adds(BEER_ITEM, 1);
    return true;
  }

  function inTeumoBasement(player) {
    const location = player.getLocation();
    return location && location.getZ() === 0
      && location.getX() >= TEUMO_BASEMENT_ZONE.minX && location.getX() <= TEUMO_BASEMENT_ZONE.maxX
      && location.getY() >= TEUMO_BASEMENT_ZONE.minY && location.getY() <= TEUMO_BASEMENT_ZONE.maxY;
  }

  function clearTeumoBarrels(player) {
    for (const object of teumoBarrels.get(player) ?? []) ObjectManager.deregister(object, true);
    teumoBarrels.delete(player);
    const fire = teumoFireplace.get(player);
    if (fire) ObjectManager.deregister(fire, true);
    teumoFireplace.delete(player);
  }

  /** Owner-only Teumo puzzle barrels and the captured lit/out fireplace state. */
  function ensureTeumoBarrels(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_TEUMO_BASEMENT || stage > STAGE_PUZZLE || !inTeumoBasement(player)) {
      clearTeumoBarrels(player);
      return;
    }
    if (!teumoBarrels.has(player)) {
      const objects = [];
      for (const entry of TEUMO_BARREL_OBJECTS) {
        const object = new GameObject(entry.id, new Location(entry.x, entry.y, 0), 10, entry.face, null).setOwner(player);
        ObjectManager.register(object, true);
        objects.push(object);
      }
      teumoBarrels.set(player, objects);
    }
    const fireId = stage >= STAGE_PUZZLE ? TEUMO_FIRE_OUT_OBJECT : TEUMO_FIRE_LIT_OBJECT;
    const current = teumoFireplace.get(player);
    if (current?.getId?.() !== fireId) {
      if (current) ObjectManager.deregister(current, true);
      const fire = new GameObject(fireId, new Location(TEUMO_FIRE_TILE.x, TEUMO_FIRE_TILE.y, TEUMO_FIRE_TILE.z),
        10, TEUMO_FIRE_TILE.face, null).setOwner(player);
      ObjectManager.register(fire, true);
      teumoFireplace.set(player, fire);
    }
  }

  function clearSafehouseTopObjects(player) {
    const existing = safehouseTopObjects.get(player);
    if (!existing) return;
    ObjectManager.deregister(existing.plant, true);
    ObjectManager.deregister(existing.pot, true);
    safehouseTopObjects.delete(player);
  }

  function inSafehouseZone(player) {
    const l = player.getLocation();
    return l && SAFEHOUSE_ZONE.levels.includes(l.getZ())
      && l.getX() >= SAFEHOUSE_ZONE.minX && l.getX() <= SAFEHOUSE_ZONE.maxX
      && l.getY() >= SAFEHOUSE_ZONE.minY && l.getY() <= SAFEHOUSE_ZONE.maxY;
  }

  /** Captured dynamic top-floor blackjack objects; owner-only, no global map mutation. */
  function ensureSafehouseTopObjects(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_PURSE_OPEN || stage > STAGE_JANUS || !inSafehouseZone(player)) {
      clearSafehouseTopObjects(player);
      return;
    }
    if (safehouseTopObjects.has(player)) return;
    const area = player.getPrivateArea() ?? null;
    const plant = new GameObject(SAFEHOUSE_PLANT_OBJECT, new Location(1650, 3095, 2), 10, 1, area).setOwner(player);
    const pot = new GameObject(SAFEHOUSE_SAND_POT_OBJECT, new Location(1645, 3098, 2), 10, 0, area).setOwner(player);
    ObjectManager.register(plant, true);
    ObjectManager.register(pot, true);
    safehouseTopObjects.set(player, { plant, pot });
  }

  /** Owner-only open-door state at the captured west tile; global map door stays untouched. */
  function ensureSafehouseDoorState(player) {
    const stage = quest.getStage(player);
    const doorOpen = stage >= STAGE_HOUSE_OPEN && stage <= STAGE_TRAVEL; // the trapdoor behind it is used until the trip
    if (!doorOpen || !inSafehouseZone(player)) return;
    const current = Scenes.get(player);
    if (current?.name === "safehouse-door" || current?.name === "safehouse-trap") return;
    const scene = Scenes.open(player, "safehouse-door", [
      [SAFEHOUSE_ZONE.minX, SAFEHOUSE_ZONE.maxX, SAFEHOUSE_ZONE.minY, SAFEHOUSE_ZONE.maxY, 0],
      [SAFEHOUSE_ZONE.minX, SAFEHOUSE_ZONE.maxX, SAFEHOUSE_ZONE.minY, SAFEHOUSE_ZONE.maxY, 1],
      [SAFEHOUSE_ZONE.minX, SAFEHOUSE_ZONE.maxX, SAFEHOUSE_ZONE.minY, SAFEHOUSE_ZONE.maxY, 2],
    ], { beforeEnd: (owner, ending) => {
      for (const npc of safehouseDoorNpcs.get(owner) ?? []) ending.area?.leave(npc, false);
      safehouseDoorNpcs.delete(owner);
      clearSafehouseTopObjects(owner);
    } });
    // Hide the shared closed door for this owner and remove only its private collision copy.
    const closed = new GameObject(SAFEHOUSE_DOOR_OBJECT, new Location(1649, 3093, 0), 0, 0, scene.area);
    ObjectManager.deregister(closed, false); // Replay this private removal after scene rebuilds.
    RegionManager.removeObjectClipping(closed);
    player.getPacketSender().sendObjectRemoval(closed);
    Scenes.loc(scene, { id: SAFEHOUSE_DOOR_OPEN, x: 1648, y: 3093, z: 0, type: 0, face: 3 });
    const attached = [];
    for (const key of ["vibia-house", "guard-dog", "janus-captured"]) {
      const npc = tracked(player, key);
      if (npc) { scene.area.enter(npc); attached.push(npc); }
    }
    safehouseDoorNpcs.set(player, attached);
    ensureSafehouseLoot(player);
  }

  /** Where a Strange Tile takes the player at this stage, or null. */
  function strangeTileDestination(key, stage) {
    // The crypt's lower floors are open from the descent on, during the quest and after it.
    if (CRYPT_STRANGE_TILE_LINKS.has(key)) return stage >= STAGE_DESCEND ? CRYPT_STRANGE_TILE_LINKS.get(key) : null;
    // Sun and moon are both available from stage55; their mandatory Strange-Tile links
    // are what let the player reach the moon room and earn stage60.
    if (stage < STAGE_CAVERN || stage > STAGE_DOORS) return null;
    return STRANGE_TILE_LINKS.get(key) ?? null;
  }

  function handleStrangeTileStep({ player }) {
    const stage = quest.getStage(player);
    const location = player.getLocation();
    const key = `${location.getX()},${location.getY()},${location.getZ()}`;
    const landing = strangeTileArrivals.get(player);
    if (landing === key) {
      strangeTileArrivals.delete(player);
      return;
    }
    const destination = strangeTileDestination(key, stage);
    if (!destination) return;
    // Two ticks after stepping on, if still there: over to the partner tile with the tile's spotanim and sound.
    Scenes.later(player, STRANGE_TILE_DELAY, () => {
      const at = player.getLocation();
      if (!player.isRegistered() || died(player) || `${at.getX()},${at.getY()},${at.getZ()}` !== key) return;
      const [x, y, z] = destination;
      strangeTileArrivals.set(player, `${x},${y},${z}`);
      player.getMovementQueue().reset();
      player.moveTo(new Location(x, y, z));
      player.performGraphic(new Graphic(SUN_STRANGE_TILES.has(key) ? SUN_TELEPORT_SPOTANIM : MOON_TELEPORT_SPOTANIM));
      player.getPacketSender().sendSound(STRANGE_TILE_SOUND, 1, 0);
    });
  }

  function handleTeumoBasementEnter({ player }) {
    ensureTeumoBarrels(player);
  }

  function handleTeumoBasementExit({ player }) {
    clearTeumoBarrels(player);
  }

  function handleSafehouseZoneEnter({ player }) {
    const stage = quest.getStage(player);
    ensureSafehouseLoot(player);
    // Open while the trap is still to be sprung too: a player who left has to get back to Vibia, and to the plant.
    if (stage < STAGE_HOUSE_OPEN || stage > STAGE_TRAVEL) return;
    ensureQuestNpcs(player);
    ensureSafehouseDoorState(player);
    ensureSafehouseTopObjects(player);
  }

  function innerDoorReady(player) {
    return quest.getStage(player) === STAGE_DOG && hasBit(player, BIT_DOG_CALMED) && inSafehouseZone(player);
  }

  function openInnerDoor(player) {
    setStage(player, STAGE_HOUSE_OPEN);
    ensureSafehouseDoorState(player);
  }

  /** Her talk once she is in the house. `calledIn`: with the box that tells of it, as the screen comes back. */
  function talkVibiaInside(player, calledIn = false) {
    if (!calledIn && hasBit(player, BIT_VIBIA_INSIDE)) {
      return play(player, VIBIA_INSIDE_ID, "home-invasion-in-janus-safehouse-talking-to-vibia-again");
    }
    return play(player, VIBIA_INSIDE_ID, "home-invasion-in-janus-safehouse",
      (steps) => (calledIn ? steps : steps.filter((step) => step.id !== ACTION_SAFEHOUSE_ENTER)), tracked(player, "vibia-house"));
  }

  function trapReady(player) {
    return quest.getStage(player) === STAGE_TRAP && inSafehouseZone(player)
      && hasBit(player, BIT_SACK_GIVEN) && held(player, MAKESHIFT_BLACKJACK_ITEM);
  }

  /** Janus is down: the blackjack goes as the stage comes (3128 tick 1143, 1162 tick 8744). */
  function catchJanus(player) {
    player.getInventory().deleteNumber(MAKESHIFT_BLACKJACK_ITEM, 1);
    setBit(player, BIT_JANUS_CAPTURED);
    setStage(player, STAGE_JANUS);
  }

  const TRAP_CONDITION_STEPS = new Set([COND_HAS_EMPTY_SACK, COND_HAS_BRANCH, COND_HAS_BLACKJACK]);

  /** The captured repeat request when the trap still lacks a way to restrain Janus. */
  function trapRecoverySteps() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.["home-invasion-in-janus-safehouse-talking-to-vibia-again"];
    return Array.isArray(steps) && steps[0]?.type === "line" ? [steps[0]] : [];
  }

  /**
   * The captured stage-22 conversation checks the sack, branch and blackjack one
   * after another: with both the sack and the blackjack it gives the sack, then
   * continues into the blackjack show and Janus capture. The wiki dump stores
   * those checks as sibling conditions, which the shared flattener treats as
   * alternatives. Resolve this variant's checks in order instead.
   *
   * Janus needs both the sack and the blackjack: the blackjack branch is only
   * played once the sack is held or was already handed to Vibia. Otherwise the
   * canonical request to keep searching is shown and the stage stays at 22.
   */
  function selectTrapSteps(player, npcId) {
    return (steps) => {
      const out = [];
      const sackReady = hasBit(player, BIT_SACK_GIVEN) || held(player, EMPTY_SACK_ITEM);
      for (let index = 0; index < steps.length; index++) {
        const step = steps[index];
        if (step.type !== "condition") {
          out.push(step);
          continue;
        }
        const run = [step];
        while (steps[index + 1]?.type === "condition") run.push(steps[++index]);
        if (!run.every((condition) => TRAP_CONDITION_STEPS.has(condition.id))) {
          out.push(...run);
          continue;
        }
        for (const condition of run) {
          if (answerCondition({ player, npcId, stepId: condition.id }) === true) {
            out.push(...(condition.steps ?? []));
          }
        }
        if (!sackReady && held(player, MAKESHIFT_BLACKJACK_ITEM)) out.push(...trapRecoverySteps());
      }
      return out;
    };
  }

  function inInterrogationZone(player) {
    const location = player.getLocation();
    if (!location || location.getZ() !== 0) return false;
    const [[minX, maxX, minY, maxY]] = INTERROGATION_BOUNDS;
    return location.getX() >= minX && location.getX() <= maxX
      && location.getY() >= minY && location.getY() <= maxY;
  }

  /** Owner-only basement interrogation scene, reused by the capture action and login resume. */
  function openInterrogationScene(player, movePlayer) {
    if (Scenes.get(player)?.name === "janus-interrogation") return Scenes.get(player);
    Scenes.end(player, false);
    const scene = Scenes.open(player, "janus-interrogation", INTERROGATION_BOUNDS);
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    if (movePlayer) player.moveTo(new Location(INTERROGATION_PLAYER_TILE.x, INTERROGATION_PLAYER_TILE.y, INTERROGATION_PLAYER_TILE.z));
    Scenes.later(scene, 2, () => {
      for (const [id, x, y, faceX, faceY] of INTERROGATION_CAST) Scenes.actor(scene, id, [x, y, 0], [faceX, faceY]);
      Scenes.camera(player, [1650, 9485, 590], [1652, 9492, 130]);
      Scenes.fade(player, false);
    });
    return scene;
  }

  /** Players whose cutscene has made way for the waiting people. */
  const heardInterrogation = new WeakSet();

  /** The cutscene's copies make way for the people who wait with the player, who may now leave as from any place. */
  function placeWaitingCast(scene) {
    for (const npc of [...scene.actors]) Scenes.removeActor(scene, npc);
    for (const [id, x, y, faceX, faceY] of INTERROGATION_WAITING_CAST) Scenes.actor(scene, id, [x, y, 0], [faceX, faceY]);
    scene.rules = { canTeleport: () => null };
    heardInterrogation.add(scene.owner);
  }

  /** The cutscene ends (3128 ticks 1196-1202): out, the waiting cast the camera and the controls back two ticks later, in, the talk goes on. */
  function endInterrogationCutscene(player, resume) {
    const scene = Scenes.get(player);
    Scenes.fade(player, true);
    Scenes.later(scene, 2, () => {
      placeWaitingCast(scene);
      player.getPacketSender().sendCameraReset();
      Scenes.controls(player, false);
    });
    Scenes.later(scene, 4, () => Scenes.fade(player, false));
    Scenes.later(scene, 6, resume);
  }

  /** A player who left the basement without the Queen's trip finds them still waiting there. */
  function handleInterrogationZoneEnter({ player }) {
    if (![STAGE_QUEEN_CAM, STAGE_TRAVEL].includes(quest.getStage(player)) || Scenes.get(player)) return;
    placeWaitingCast(Scenes.open(player, "janus-interrogation", INTERROGATION_BOUNDS));
  }

  /**
   * Out of the basement before the offer's menu: who heard the interrogation finds the group at Cam Torum's gate, and
   * for anyone else the trapdoor leads to it again.
   */
  function leaveInterrogation(player) {
    const heard = heardInterrogation.delete(player);
    if (quest.getStage(player) === STAGE_QUEEN_CAM) setStage(player, heard ? STAGE_TRAVEL : STAGE_BASEMENT_KEY);
  }

  /** The part of the captured transcript after ZWqy3O, so login resumes at the Queen scene. */
  function interrogationContinuationSteps() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.["home-invasion-interrogating-janus"];
    if (!Array.isArray(steps)) return [];
    const arrival = steps.findIndex((step) => step.id === ACTION_INTERROGATE_ARRIVE);
    return arrival >= 0 ? steps.slice(arrival + 1) : [];
  }

  function restoreInterrogationControls(player) {
    if (![STAGE_QUEEN_CAM, STAGE_TRAVEL].includes(quest.getStage(player))) return;
    if (Scenes.get(player)?.name !== "janus-interrogation") return;
    Scenes.controls(player, false);
  }

  function resumeInterrogation(player, movePlayer = false) {
    openInterrogationScene(player, movePlayer);
    const continuation = interrogationContinuationSteps();
    if (continuation.length) {
      play(player, JANUS_UNCONSCIOUS_ID, "home-invasion-interrogating-janus", () => continuation);
    }
    whenIdle(player, () => restoreInterrogationControls(player));
  }

  /** Jessamine's one-time talk after the quest (Wiki: Transcript:Jessamine): the strange pair poking around, once only. */
  function selectJessamineVariant({ player, pages }) {
    if (!quest.isComplete(player)) return null;
    const page = pages?.find((entry) => entry.page === "Jessamine" && entry.variants?.includes("one-time-after-the-final-dawn"));
    if (!page || player.getAttribute(JESSAMINE_MET_ATTRIBUTE) === true) return null;
    player.setAttribute(JESSAMINE_MET_ATTRIBUTE, true);
    return { page: page.page, variant: "one-time-after-the-final-dawn" };
  }

  /** The Civitas Emissaries' post-quest talks about the Augur, once the quest is complete. */
  function selectEmissaryVariant({ player, pages }) {
    if (!quest.isComplete(player)) return null;
    const page = pages?.find((entry) => ["Emissary Acolyte", "Emissary Chosen", "Emissary Ascended"].includes(entry.page)
      && entry.variants?.includes("after-completing-the-final-dawn"));
    return page ? { page: page.page, variant: "after-completing-the-final-dawn" } : null;
  }

  function talkVibia(event) {
    const npcId = npcIdOf(event);
    if (!VIBIA_IDS.has(npcId)) return false;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage === STAGE_SAFEHOUSE) {
      play(player, npcId, "home-invasion-talking-to-captain-vibia");
      setStage(player, STAGE_VIBIA);
      return true;
    }
    if (stage >= STAGE_VIBIA && stage < STAGE_HOUSE_OPEN) {
      play(player, npcId, "home-invasion-giving-the-dog-bones-talking-to-captain-vibia-after-giving-the-dog-bones");
      return true;
    }
    if (stage === STAGE_HOUSE_OPEN) {
      talkVibiaInside(player);
      return true;
    }
    if (stage >= STAGE_TRAP && stage < STAGE_JANUS) {
      const blackjack = held(player, MAKESHIFT_BLACKJACK_ITEM);
      const newSack = !hasBit(player, BIT_SACK_GIVEN) && held(player, EMPTY_SACK_ITEM);
      if (!blackjack && !newSack && !held(player, BRANCH_ITEM)) {
        // Nothing to show: Vibia's request to keep searching instead of "Reckon we can use this?".
        play(player, npcId, "home-invasion-in-janus-safehouse-talking-to-vibia-again");
        return true;
      }
      play(player, npcId, "home-invasion-talking-to-captain-vibia-2", selectTrapSteps(player, npcId),
        tracked(player, "vibia-house"));
      return true;
    }
    if (stage >= STAGE_JANUS && stage < STAGE_CAM_TORUM) {
      play(player, npcId, "home-invasion-interrogating-janus-talking-to-captain-vibia-before-leaving-for-cam-torum");
      return true;
    }
    if (quest.isComplete(player)) {
      // Her own page's after-quest talk, not the quest page's variants above.
      return startTranscript(api, player, npcId, "Captain Vibia", "after-the-final-dawn");
    }
    return false;
  }

  function talkEyatlalli(event) {
    const npcId = npcIdOf(event);
    if (!EYATLALLI_IDS.has(npcId)) return false;
    const { player } = event;
    if (quest.isComplete(player)) {
      const talked = player.getAttribute(POST_ATTALA_ATTRIBUTE) === true;
      play(player, npcId, talked
        ? "post-quest-dialogue-talking-to-eyatlalli-subsequent-post-quest"
        : "post-quest-dialogue-talking-to-eyatlalli-initial-post-quest");
      player.setAttribute(POST_ATTALA_ATTRIBUTE, true);
      return true;
    }
    const stage = quest.getStage(player);
    if (stage === STAGE_NEYPOTZLI_ENTRY) {
      play(player, EYATLALLI_TALK_ID, "interlopers-in-neypotzli-upon-entering-neypotzli");
      setStage(player, STAGE_EYAT);
      return true;
    }
    // The fragment's canonical Destroy text says to ask Eyatlalli for another.
    // Replay her recorded handoff until it succeeds; the action keeps the
    // current Locate stage instead of regressing it.
    if ((stage === STAGE_EYAT || stage === STAGE_LOCATE) && !held(player, KEYSTONE_FRAGMENT_ITEM)) {
      play(player, EYATLALLI_TALK_ID, "interlopers-in-neypotzli-upon-entering-neypotzli");
      return true;
    }
    if (stage === STAGE_NEYPOTZLI) {
      if (!held(player, KEYSTONE_FRAGMENT_ITEM)) {
        play(player, EYATLALLI_TALK_ID, "interlopers-in-neypotzli-upon-entering-neypotzli");
        return true;
      }
      play(player, EYATLALLI_TALK_ID, "interlopers-in-neypotzli-upon-entering-neypotzli-talking-to-eyatlalli-again");
      return true;
    }
    return false;
  }

  function talkKatlo(event) {
    if (!KATLO_IDS.has(npcIdOf(event))) return false;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage >= STAGE_CAM_TORUM && stage < STAGE_REPORT2) {
      play(player, KATLO_TALK_ID, "dwarven-traitor-talking-to-highlord-katlo-in-his-chamber");
      return true;
    }
    return false;
  }

  function talkJanus(event) {
    const npcId = npcIdOf(event);
    if (npcId !== JANUS_TALK_ID) return false;
    if (quest.getStage(event.player) !== STAGE_JANUS) return false;
    play(event.player, npcId, "home-invasion-interrogating-janus-talking-to-servius-before-leaving-for-cam-torum");
    return true;
  }

  function searchJanus(event) {
    if (npcIdOf(event) !== JANUS_UNCONSCIOUS_ID) return false;
    const { player } = event;
    const ready = () => quest.getStage(player) === STAGE_JANUS && hasBit(player, BIT_JANUS_CAPTURED);
    if (!ready()) return false;
    // 3128 ticks 1151-1152, 1162 ticks 8751-8752.
    gesture(player, JANUS_SEARCH_ANIM, ready, () => {
      play(player, JANUS_UNCONSCIOUS_ID, "home-invasion-interrogating-janus");
      setStage(player, STAGE_BASEMENT_KEY);
      whenIdle(player, () => restoreInterrogationControls(player));
    });
    return true;
  }

  function talkFuria(event) {
    const npcId = npcIdOf(event);
    if (npcId !== FURIA_TALK_ID) return false;
    if (!quest.isComplete(event.player)) return false;
    play(event.player, npcId, "post-quest-dialogue-talking-to-furia");
    return true;
  }

  function talkEmissary(event) {
    const npcId = npcIdOf(event);
    if (!isEmissaryTempleNpc(npcId)) return false;
    const { player } = event;
    if (quest.isComplete(player)) return false;
    const stage = quest.getStage(player);
    if (stage === STAGE_TASKED) {
      enterTemple(player, npcId);
      return true;
    }
    if (stage === STAGE_SERMON) {
      askPassphrase(player, npcId);
      return true;
    }
    if (stage >= STAGE_BASEMENT && stage < STAGE_REPORTED) {
      play(player, npcId, "infiltration-ii-talking-to-an-emissary-ascended-chosen-or-acolyte");
      return true;
    }
    return false;
  }

  function petDog(event) {
    const npcId = npcIdOf(event);
    if (!GUARD_DOG_IDS.has(npcId)) return false;
    const { player } = event;
    if (!hasBit(player, BIT_DOG_CALMED)) {
      play(player, npcId, "home-invasion-attempting-to-open-the-safe-house-door-or-using-bones-raw-or-cooked-meat-on-the-guard-dog");
      return true;
    }
    play(player, npcId, "home-invasion-giving-the-dog-bones-petting-the-dog");
    return true;
  }

  // ==========================================================================
  // Item interactions
  // ==========================================================================

  function handleItemOnNpc(event) {
    const npcId = npcIdOf(event);
    const { player, itemId } = event;
    if (GUARD_DOG_IDS.has(npcId)) {
      const stage = quest.getStage(player);
      if (stage < STAGE_REPORTED || stage > STAGE_JANUS) return;
      if (![BONES_ITEM, BIG_BONES_ITEM, COOKED_MEAT_ITEM, ALANS_BONES_ITEM].includes(itemId) && !RAW_MEAT_IDS.has(itemId)) {
        return;
      }
      if (hasBit(player, BIT_DOG_CALMED)) return;
      event.handled = true;
      player.getInventory().deleteNumber(itemId, 1);
      setBit(player, BIT_DOG_CALMED);
      if (stage >= STAGE_HOME) setStage(player, STAGE_DOG);
      if (itemId === ALANS_BONES_ITEM) {
        play(player, GUARD_DOG_ID, "home-invasion-giving-the-dog-bones-giving-the-dog-alan-s-bones");
        return;
      }
      // Live's words for bones (1162 tick 8568) and big bones (3128 tick 989), not the Wiki's. Ours: the same for meat.
      const treat = ItemDefinition.forId(itemId).getName().toLowerCase();
      showItem(player, itemId, `The dog takes the ${treat}. He quickly calms down and gives your hand a little lick.`);
      return;
    }
    if (npcId === GALNA_ID && itemId === BEER_ITEM && quest.getStage(player) === STAGE_TEUMO) {
      event.handled = true;
      player.getInventory().deleteNumber(BEER_ITEM, 1);
      play(player, GALNA_ID, "dwarven-traitor-using-beer-on-galna");
    }
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (objectId === SAFEHOUSE_SAND_POT_OBJECT && itemId === EMPTY_COIN_PURSE_ITEM) {
      event.handled = true;
      // The sandy purse can be emptied at any stage, so it can be filled again until the blackjack is made.
      const stage = quest.getStage(player);
      if (stage < STAGE_PURSE_OPEN || stage > STAGE_TRAP || held(player, MAKESHIFT_BLACKJACK_ITEM)) return;
      // A second use in the same tick finds the purse already filled: nothing to fill, nothing to add.
      if (!held(player, EMPTY_COIN_PURSE_ITEM)) return;
      player.getInventory().deleteNumber(EMPTY_COIN_PURSE_ITEM, 1);
      player.getInventory().adds(SANDY_COIN_PURSE_ITEM, 1);
      if (stage === STAGE_PURSE_OPEN) setStage(player, STAGE_PURSE_SAND);
      showItem(player, SANDY_COIN_PURSE_ITEM, "You fill the coin purse with sand from the plant pot.", PURSE_FILL_SOUND);
      return;
    }
    if (objectId === SAFEHOUSE_PLANT_OBJECT && itemId === KNIFE_ITEM) {
      event.handled = true;
      // A lost branch can be cut again (Wiki, Branch (The Final Dawn): "You can obtain another from Janus' house") until the
      // blackjack is made. Wiki: the cut, the refusal and the second try are all item boxes with the branch.
      const stage = quest.getStage(player);
      if (stage < STAGE_PURSE_SAND || stage > STAGE_TRAP) return;
      const box = (text, sound) => showItem(player, BRANCH_ITEM, text, sound);
      if ([BRANCH_ITEM, MAKESHIFT_BLACKJACK_ITEM].some((id) => ownsAnywhere(api, player, id))) {
        box("You've already cut a dead branch from the plant.");
        return;
      }
      if (freeSlots(player) < 1) {
        box("You go to cut a dead branch from the plant, but realise you don't have room to hold it.");
        return;
      }
      player.getInventory().adds(BRANCH_ITEM, 1);
      if (stage === STAGE_PURSE_SAND) setStage(player, STAGE_TRAP);
      box("You cut a dead branch from the plant.", BRANCH_CUT_SOUND);
      return;
    }
    if (itemId === CANVAS_PIECE_ITEM && TEMPLE_PAINTING_OBJECTS.has(objectId)) {
      event.handled = true;
      if (quest.getStage(player) !== STAGE_CANVAS) return;
      player.getInventory().deleteNumber(CANVAS_PIECE_ITEM, 1);
      setStage(player, STAGE_SCROLL);
      play(player, EMISSARY_TEMPLE_ID, "infiltration-ii-entering-the-backroom-using-the-canvas-piece-on-the-drawing");
      return;
    }
    const wanted = DRINK_BY_BARREL.get(objectId);
    if (wanted === undefined) return;
    const stage = quest.getStage(player);
    if (stage < STAGE_TEUMO_BASEMENT || stage > STAGE_PUZZLE) return;
    event.handled = true;
    if (wanted !== itemId || !held(player, itemId)) return;
    const placed = Number(player.getAttribute(BARRELS_ATTRIBUTE)) || 0;
    if (placed >= 5) return;
    player.getInventory().deleteNumber(itemId, 1);
    player.sendMessage(PLACED_DRINK_MESSAGES.get(itemId));
    player.setAttribute(BARRELS_ATTRIBUTE, placed + 1);
    if (placed + 1 === 5) {
      setStage(player, STAGE_PUZZLE);
      cameraBeat(player, [1469, 9569, 690], [1463, 9571, 65], 30);
      player.sendMessage("With the last drink in place, the fireplace extinguishes, revealing a hidden lever.");
    }
  }

  function handleItemOnItem(event) {
    const { player } = event;
    const pair = new Set([event.usedItemId, event.usedWithItemId]);
    if (pair.has(BRANCH_ITEM) && pair.has(SANDY_COIN_PURSE_ITEM)) {
      event.handled = true;
      player.getInventory().deleteNumber(BRANCH_ITEM, 1);
      player.getInventory().deleteNumber(SANDY_COIN_PURSE_ITEM, 1);
      player.getInventory().adds(MAKESHIFT_BLACKJACK_ITEM, 1);
      showItem(player, MAKESHIFT_BLACKJACK_ITEM,
        "You bind the sand-filled purse to the end of the springy branch, creating a makeshift blackjack.", BLACKJACK_BIND_SOUND);
      return;
    }
    if (pair.has(KNIFE_BLADE_ITEM) && pair.has(ANCIENT_ROOTS_ITEM)) {
      event.handled = true;
      fletchAncientRoots(player);
    }
  }

  function fletchAncientRoots(player) {
    if (!held(player, KNIFE_BLADE_ITEM)) {
      player.sendMessage("You need a knife blade to fletch the ancient roots.");
      return false;
    }
    player.getInventory().deleteNumber(ANCIENT_ROOTS_ITEM, 1);
    player.getInventory().adds(ROOT_KINDLING_ITEM, 4);
    player.sendMessage("You fletch the ancient roots into root kindling.");
    return true;
  }

  function handleFletchAncientRoots(event) {
    if (event.itemId !== ANCIENT_ROOTS_ITEM || event.option !== "Fletch") return;
    event.handled = true;
    fletchAncientRoots(event.player);
  }

  /** The scroll's Read opens Janus's letter (note 291) and, at stage 9, reports (1162 tick 8375). */
  function readEmissaryScroll(event) {
    const { player, itemId, option } = event;
    if (itemId !== EMISSARY_SCROLL_ITEM || (option !== undefined && option !== "Read")) return;
    if (!held(player, EMISSARY_SCROLL_ITEM)) return;
    event.handled = true;
    Letters.openJanusLetter(player);
    if (quest.getStage(player) !== STAGE_ENFORCER) return;
    setStage(player, STAGE_REPORTED);
  }

  /** The tablet's Read opens Maria's letter (stoneplaque 748) and finishes the exploration (1162 tick 10603). */
  function readMokhaiotlTablet({ player, itemId, option }) {
    if (itemId !== STONE_TABLET_ITEM || (option !== undefined && option !== "Read")) return false;
    if (!held(player, STONE_TABLET_ITEM)) return false;
    Letters.openMariaTablet(player);
    if (quest.getStage(player) === STAGE_EXPLORE) {
      setBit(player, BIT_TABLET_ONE);
      setBit(player, BIT_TABLET_TWO);
      syncQuestVarbits(player);
      checkRuinsExplored(player);
    }
    return true;
  }

  const POTATOES_PER_SACK = 3;

  function emptyPotatoSack(event) {
    const { player, itemId, option } = event;
    // Outside the quest the sack is a plain Potatoes(3): return false so farming's Empty answers it (a name-based
    // action that returns anything else counts as handled).
    if (itemId !== POTATO_SACK_ITEM || option !== "Empty") return false;
    if (quest.getStage(player) < STAGE_HOME || quest.getStage(player) > STAGE_JANUS) return false;
    event.handled = true;
    // The empty sack takes the sack's slot; the three potatoes need three more, or they were lost.
    if (player.getInventory().getFreeSlots() < POTATOES_PER_SACK) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    player.getInventory().deleteNumber(POTATO_SACK_ITEM, 1);
    player.getInventory().adds(EMPTY_SACK_ITEM, 1);
    player.getInventory().adds(POTATO_ITEM, POTATOES_PER_SACK);
    player.sendMessage("You empty the sack of potatoes.");
  }

  function emptyCoinPurse(event) {
    const { player, itemId } = event;
    if (itemId !== SANDY_COIN_PURSE_ITEM && itemId !== COIN_PURSE_ITEM) return;
    event.handled = true;
    if (!held(player, itemId)) return;
    player.getInventory().deleteNumber(itemId, 1);
    player.getInventory().adds(EMPTY_COIN_PURSE_ITEM, 1);
    const first = quest.getStage(player) === STAGE_UPSTAIRS; // opening the purse is what ends this stage
    if (itemId === SANDY_COIN_PURSE_ITEM) showItem(player, EMPTY_COIN_PURSE_ITEM, "You empty the sand from the coin purse."); // the Wiki's box
    else if (first) {
      giveReward(player, COINS_ITEM, PURSE_COINS); // ours: with no room they fall at the player's feet
      showItem(player, COINS_PICTURE, "You open the coin purse and find a few coins inside.", PURSE_OPEN_SOUND);
    } else showItem(player, EMPTY_COIN_PURSE_ITEM, "You open the coin purse, but there is nothing inside."); // ours: a purse taken again for a lost one
    if (first) {
      setStage(player, STAGE_PURSE_OPEN);
      ensureSafehouseTopObjects(player);
    }
  }

  // ==========================================================================
  // Temple chest lockpick (interface 811, four pins)
  // ==========================================================================

  function finishTempleChestLockpick(player) {
    player.setEnteredAmountAction(null);
    if (!questActive(player) || quest.getStage(player) !== STAGE_SCROLL) return;
    if (player.getAttribute(TEMPLE_CHEST_SOLVED_ATTRIBUTE)) return;
    player.setAttribute(TEMPLE_CHEST_SOLVED_ATTRIBUTE, true);
    player.getPacketSender().sendInterfaceRemoval();
    player.getPacketSender().sendVarbit(TEMPLE_CHEST_LOCKPICK_VARBIT, 1);
    player.sendMessage("You picklock the chest and find a scroll inside.");
    stopTemplePatrol(player);
    syncTracked(player, "temple-patrol", null);
    searchTempleChest(player);
  }

  function searchTempleChest(player) {
    cameraBeat(player, [1719, 9710, 530], [1712, 9707, 529], 30);
    play(player, ENFORCER_ID, "infiltration-ii-entering-the-backroom-searching-the-chest");
  }

  const Lockpicking = createQuestLockpicking(api, {
    activePins: 4,
    target: 153, // captured [3,1,4,0,0,0], low digit first
    onSolved: finishTempleChestLockpick,
  });

  /** Let the real Ladders move happen, but advance the safehouse leg on its normal click. */
  function advanceSafehouseStairs(request) {
    if (!request || request.handled || request.objectId !== SAFEHOUSE_STAIRS_OBJECT) return;
    const { player } = request;
    if (!player || quest.getStage(player) !== STAGE_HOUSE_OPEN) return;
    const location = request.object?.getLocation?.();
    if (!location?.equals(new Location(1647, 3091, 0))) return;
    setStage(player, STAGE_UPSTAIRS);
  }

  /**
   * Claim the generic Ladders climb for the safe house's basement and the temple stairs: the temple's two staircases do not pair (the
   * basement is not 6400 tiles north), and the first way down is behind the passphrase.
   */
  function claimTempleStairs(request) {
    if (!request || request.handled || !request.player) return;
    const { player, objectId } = request;
    if (objectId === SAFEHOUSE_BASEMENT_STAIRS_OBJECT) {
      request.handled = true;
      climbSafehouse(player, "ladders:climbUp", SAFEHOUSE_TRAPDOOR_TILE);
      return;
    }
    if (objectId === TEMPLE_BASEMENT_STAIRS_OBJECT) {
      request.handled = true;
      climbTempleStairs(player, "ladders:climbUp", TEMPLE_STAIRS_TOP_TILE);
      return;
    }
    if (objectId !== TEMPLE_STAIRS_OBJECT) return;
    const stage = quest.getStage(player);
    if (stage < STAGE_SERMON) return;
    request.handled = true;
    if (stage === STAGE_SERMON) askPassphrase(player, EMISSARY_TEMPLE_ID);
    else climbTempleStairs(player, "ladders:climbDown", TEMPLE_BASEMENT_ENTRY_TILE);
  }

  /** Between the safe house and its basement. The place left behind ends, so that the other can open its own. */
  function climbSafehouse(player, event, { x, y, z }) {
    api.emitCustomEvent(event, {
      player, destination: new Location(x, y, z), animate: false, onArrival: () => Scenes.end(player, false),
    });
  }

  function climbTempleStairs(player, event, { x, y, z }) {
    api.emitCustomEvent(event, { player, destination: new Location(x, y, z), animate: false });
  }

  // ==========================================================================
  // Twilight Temple: the sermon and the passphrase
  // ==========================================================================

  /** In robes the sermon cutscene plays; without them the transcript's emissary objects. */
  function enterTemple(player, npcId = EMISSARY_TEMPLE_ID) {
    if (!player || quest.getStage(player) !== STAGE_TASKED) return;
    if (sermonStarting.has(player) || Scenes.get(player)?.name === SERMON_SCENE) return;
    if (!wearingEmissaryRobes(player)) {
      play(player, npcId, "infiltration-ii-entering-the-twilight-temple");
      return;
    }
    sermonStarting.add(player);
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => openSermon(player));
  }

  /**
   * A login on the walk-in tiles enters the zone too, while the client is still loading: it closes the chat
   * as it does, which loses the scene. That entry is skipped; walking back in or Talk-to plays it.
   */
  function handleSermonZoneEnter({ player }) {
    if (loggedInAtSermon.delete(player)) return;
    enterTemple(player);
  }

  function markSermonLogin(player) {
    const at = player.getLocation();
    const { minX, maxX, minY, maxY, levels } = SERMON_ZONE;
    if (at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY && levels.includes(at.getZ())) {
      loggedInAtSermon.add(player);
    }
  }

  function openSermon(player) {
    sermonStarting.delete(player);
    const scene = Scenes.open(player, SERMON_SCENE, SERMON_BOUNDS, { musicTrack: SERMON_MUSIC }, {
      instance: SERMON_INSTANCE, at: SERMON_PLAYER_TILE, exit: SERMON_EXIT_TILE,
    });
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    scene.metzli = sermonActor(scene, SERMON_METZLI);
    for (const member of SERMON_CAST) sermonActor(scene, member);
    Scenes.later(scene, 1, () => Scenes.camera(player, ...SERMON_CAMERA));
    Scenes.later(scene, 2, () => {
      Scenes.fade(player, false);
      player.getMovementQueue().setBlockMovement(false);
      Scenes.walk(player, SERMON_WATCH_TILE);
    });
    Scenes.later(scene, 4, () => Scenes.closeFade(player));
    Scenes.later(scene, 6, () => {
      player.getMovementQueue().setBlockMovement(true);
      play(player, EMISSARY_TEMPLE_ID, "infiltration-ii-entering-the-twilight-temple");
      whenIdle(player, () => abandonSermon(player, scene));
    });
  }

  function sermonActor(scene, [id, x, y, facing]) {
    return Scenes.actor(scene, id, [x, y, 0], [x + facing, y]);
  }

  /** The conversation was lost before the sermon ended: back outside, to hear it again. */
  function abandonSermon(player, scene) {
    if (Scenes.get(player) !== scene) return;
    Scenes.place(player, SERMON_EXIT_TILE);
    closeSermon(player);
    Scenes.closeFade(player);
  }

  function closeSermon(player) {
    Scenes.end(player, false);
    Scenes.restoreTabs(player);
  }

  /** Recorded arc-and-rotate camera moves, in scene tiles. */
  function arcBeat(player, scene, arc) {
    const sender = player.getPacketSender();
    const tile = (x, y) => Scenes.tileFor(scene, [x, y, 0]);
    const centre = tile(arc.centre[0], arc.centre[1]), to = tile(arc.to[0], arc.to[1]), look = tile(arc.look[0], arc.look[1]);
    sender.sendCameraMoveArc(centre.getX(), centre.getY(), to.getX(), to.getY(), arc.height, arc.cycles, "ease_in_out_sine", true);
    sender.sendCameraRotateToCoordinate(look.getX(), look.getY(), arc.lookHeight, arc.cycles, "ease_in_out_sine");
  }

  /** A timed move-to with easing, as the captures send it. */
  function timedCamera(player, scene, move) {
    const sender = player.getPacketSender();
    const dest = Scenes.tileFor(scene, [move.to[0], move.to[1], 0]);
    const look = Scenes.tileFor(scene, [move.look[0], move.look[1], 0]);
    const motion = { cycles: move.cycles, easing: "ease_in_out_sine", ignoreTerrain: true };
    sender.sendCameraMoveTo(dest.getX(), dest.getY(), move.height, motion);
    sender.sendCameraLookAt(look.getX(), look.getY(), move.lookHeight, motion);
  }

  /** Recorded puzzle feedback: a 2-5 shake on each axis, then the camera back. */
  function shakeCamera(player, resetTicks = 1, amounts = null) {
    const sender = player.getPacketSender();
    for (const axis of [0, 1, 2]) CameraShake.send(sender, "atmospheric", axis, amounts?.[axis] ?? 2 + Math.floor(Math.random() * 4));
    Scenes.later(player, resetTicks, () => {
      if (player.isRegistered?.() !== false) sender.sendCameraReset();
    });
  }

  function hurtPlayer(player, damage) {
    const queue = player.getCombat?.()?.getHitQueue?.();
    if (queue) queue.addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED)]);
  }

  // The backroom cutscene, a copy of the temple as the sermon is: the player at its door, Metzli and Furia
  // whole in the south room (3128 tick 467), then the recorded arc moves on the player's lines as the scene
  // plays. The doors open through it (sound 62) and their closed shapes and clipping go for this owner only.
  const BACKROOM_INSTANCE = { sourceChunk: [208, 1210] };

  function swapTempleDoor(player, scene, closedId, closedTile, closedRotation, openTile, openRotation) {
    const closed = new GameObject(closedId, Scenes.tileFor(scene, [closedTile[0], closedTile[1], 0]), 0, closedRotation, scene.area);
    ObjectManager.deregister(closed, false);
    RegionManager.removeObjectClipping(closed);
    player.getPacketSender().sendObjectRemoval(closed);
    Scenes.loc(scene, { id: 56540, x: openTile[0], y: openTile[1], z: 0, type: 0, face: openRotation });
    player.getPacketSender().sendSound(62, 1, 0);
  }

  /**
   * A scene's lines belong to it: moved out of its copy (a teleport, a forced move), the player loses the rest of them,
   * so the line that ends it can't give its stage outside it. Moved out while the screen is going black, the fade-in
   * in the scene's own tasks never runs, so the black overlay is taken down here.
   */
  function sceneRules(player, owner) {
    return {
      afterEnd: (logout) => {
        if (logout || owner.scene?.done) return;
        dropSceneLines(player);
        Scenes.closeFade(player);
      },
    };
  }

  function dropSceneLines(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** Stage 5's opening camera (3128 tick 468); the walk into the north room rides the first line's continue. */
  function openBackroom(player, resume) {
    if (!Scenes.get(player) && quest.getStage(player) !== STAGE_BASEMENT) { resume(); return; }
    if (Scenes.get(player)?.name !== BACKROOM_SCENE) {
      const owner = {};
      const opened = owner.scene = Scenes.open(player, BACKROOM_SCENE, BACKROOM_BOUNDS, sceneRules(player, owner), {
        instance: BACKROOM_INSTANCE, at: BACKROOM_START, exit: BACKROOM_START,
      });
      Scenes.controls(player, true, true);
      Scenes.hideTabs(player);
      opened.metzli = Scenes.actor(opened, BACKROOM_METZLI_ID, [1711, 9700, 0], [1711, 9707]);
      opened.furia = Scenes.actor(opened, BACKROOM_FURIA_ID, [1711, 9699, 0], [1711, 9706]);
      Scenes.camera(player, ...BACKROOM_INTRO_CAMERA);
      swapTempleDoor(player, opened, TEMPLE_ENTRY_OBJECT, [1706, 9706], 2, [1707, 9706], 3);
      Scenes.later(opened, 3, () => { // the long pull-back to the door's own frame (3128 tick 471)
        if (Scenes.get(player) !== opened) return;
        player.getMovementQueue().setBlockMovement(false);
        Scenes.walk(player, [1710, 9706, 0]);
        Scenes.later(opened, 2, () => player.getMovementQueue().setBlockMovement(true));
      });
      whenIdle(player, () => {
        if (Scenes.get(player) === opened && quest.getStage(player) === STAGE_BASEMENT) {
          opened.done = true;
          Scenes.end(player, false);
          Scenes.restoreTabs(player);
          Scenes.closeFade(player);
        }
      });
      // The first line lands as the walk east finishes (3128 tick 476).
      Scenes.later(opened, 6, () => { if (Scenes.get(player) === opened) resume(); });
      return;
    }
    resume();
  }

  /** The backroom's own lines: the first arc with the walk north, the second as Metzli and Furia enter. */
  function handleBackroomLine(event) {
    const { player, text } = event;
    const scene = Scenes.get(player);
    if (scene?.name !== BACKROOM_SCENE) return;
    if (text === "There must be something useful here...") {
      event.after = () => {
        if (Scenes.get(player) !== scene) return;
        arcBeat(player, scene, BACKROOM_ARC_ONE);
        swapTempleDoor(player, scene, 56539, [1711, 9711], 1, [1711, 9712], 2);
        Scenes.walk(player, [1712, 9714, 0]);
      };
      return;
    }
    if (text === "Uh oh...") {
      event.pauseTicks = BACKROOM_HIDE_PAUSE;
      event.after = () => {
        if (Scenes.get(player) !== scene) return;
        arcBeat(player, scene, BACKROOM_ARC_TWO);
        swapTempleDoor(player, scene, 56539, [1711, 9702], 3, [1711, 9701], 0);
        Scenes.walk(scene.metzli, [1711, 9707, 0]);
        Scenes.walk(scene.furia, [1711, 9706, 0]);
      };
    }
  }

  /** Stage 6 as the screen goes black (3128 tick 516); the player re-enters from the north room (1712,9713). */
  function endBackroom(player, resume) {
    const scene = Scenes.get(player);
    if (scene?.name !== BACKROOM_SCENE || quest.getStage(player) !== STAGE_BASEMENT) {
      dropSceneLines(player);
      return;
    }
    Scenes.walk(scene.metzli, [1708, 9707, 0]);
    Scenes.walk(scene.furia, [1708, 9706, 0]);
    Scenes.later(scene, 3, () => {
      if (Scenes.get(player) !== scene || quest.getStage(player) !== STAGE_BASEMENT) return;
      setStage(player, STAGE_BACKROOM);
      Scenes.fade(player, true);
    });
    Scenes.later(scene, 5, () => {
      if (Scenes.get(player) !== scene) return;
      Scenes.place(player, [BACKROOM_END_TILE.x, BACKROOM_END_TILE.y, BACKROOM_END_TILE.z]);
      scene.done = true;
      endBackroomScene(player, scene);
      Scenes.later(player, 2, () => Scenes.fade(player, false));
      Scenes.later(player, 4, () => { Scenes.closeFade(player); resume(); });
    });
  }

  function endBackroomScene(player, scene) {
    if (Scenes.get(player) !== scene) return;
    Scenes.end(player, false);
    Scenes.restoreTabs(player);
  }

  // The Teumo eavesdrop cutscene in a copy of the basement (3128 ticks 1520-1579, 1162 ticks 9055-9105): the player through the hole,
  // Furia and Ennius waiting whole, the timed camera pull on to the servant's arrival.
  const EAVESDROP_INSTANCE = { sourceChunk: [178, 1189] };

  function openEavesdrop(player, resume) {
    if (quest.getStage(player) < STAGE_LEVER || quest.getStage(player) > STAGE_EAVESDROP) { resume(); return; }
    const existing = Scenes.get(player);
    if (existing?.name === EAVESDROP_SCENE) { resume(); return; }
    const owner = {};
    const scene = owner.scene = Scenes.open(player, EAVESDROP_SCENE, [[1460, 1495, 9540, 9575, 0]], sceneRules(player, owner), {
      instance: EAVESDROP_INSTANCE, at: EAVESDROP_START, exit: [TEUMO_BASEMENT_TILE.x, TEUMO_BASEMENT_TILE.y, TEUMO_BASEMENT_TILE.z],
    });
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    Scenes.actor(scene, EAVESDROP_FURIA[0], [EAVESDROP_FURIA[1], EAVESDROP_FURIA[2], 0], [1487, 9551]);
    Scenes.actor(scene, EAVESDROP_ENNIUS[0], [EAVESDROP_ENNIUS[1], EAVESDROP_ENNIUS[2], 0], [1488, 9551]);
    Scenes.camera(player, ...EAVESDROP_CAMERA);
    Scenes.later(scene, 4, () => Scenes.fade(player, false));
    Scenes.later(scene, 6, () => {
      if (Scenes.get(player) === scene) timedCamera(player, scene, EAVESDROP_TIMED_MOVE);
    });
    Scenes.later(scene, 10, () => {
      if (Scenes.get(player) !== scene) return;
      Scenes.closeFade(player);
      Scenes.later(player, 1, () => { if (Scenes.get(player) === scene) resume(); });
    });
    whenIdle(player, () => {
      if (Scenes.get(player) === scene && !hasBit(player, BIT_HOLE_SEEN)) {
        scene.done = true;
        Scenes.place(player, [TEUMO_BASEMENT_TILE.x, TEUMO_BASEMENT_TILE.y, TEUMO_BASEMENT_TILE.z]);
        Scenes.end(player, false);
        Scenes.restoreTabs(player);
        Scenes.closeFade(player);
      }
    });
  }

  function teumoArrives(player, resume) {
    const scene = Scenes.get(player);
    if (scene?.name === EAVESDROP_SCENE && !scene.teumo) {
      scene.teumo = Scenes.actor(scene, EAVESDROP_TEUMO[0], [EAVESDROP_TEUMO[1], EAVESDROP_TEUMO[2], 0], [1487, 9549]);
    }
    resume();
  }

  /** Stage 35 as the screen goes black (3128 tick 1579); back to the basement tile beside Servius. */
  function endEavesdrop(player, resume) {
    const scene = Scenes.get(player);
    const stage = quest.getStage(player);
    if (scene?.name !== EAVESDROP_SCENE || stage < STAGE_LEVER || stage > STAGE_EAVESDROP) {
      dropSceneLines(player);
      return;
    }
    setBit(player, BIT_HOLE_SEEN);
    setStage(player, STAGE_EAVESDROP);
    Scenes.fade(player, true);
    Scenes.later(scene, 3, () => {
      if (Scenes.get(player) !== scene) return;
      Scenes.place(player, [TEUMO_BASEMENT_TILE.x, TEUMO_BASEMENT_TILE.y, TEUMO_BASEMENT_TILE.z]);
      scene.done = true;
      Scenes.end(player, false);
      Scenes.restoreTabs(player);
      Scenes.later(player, 2, () => Scenes.fade(player, false));
      Scenes.later(player, 4, () => { Scenes.closeFade(player); resume(); });
    });
  }

  /** The descent (3128 ticks 3105-3157): out of the assault copy to the cavern's landing, Itzla behind fighting. */
  function descend(player) {
    Scenes.fade(player, true);
    setStage(player, STAGE_DESCEND);
    Scenes.later(player, 2, () => {
      if (player.isRegistered?.() === false) return;
      if (Scenes.get(player)?.name === "crypt-assault") Scenes.end(player, false);
      player.moveTo(new Location(DESCENT_LANDING_TILE.x, DESCENT_LANDING_TILE.y, DESCENT_LANDING_TILE.z));
      setStage(player, STAGE_LOWER_CRYPT);
      tracked(player, "itzla")?.forceChat?.(DESCENT_NAGUA_LINE);
      Scenes.fade(player, false);
      Scenes.later(player, 2, () => Scenes.closeFade(player));
    });
  }

  /** In the corridor south of the lift the chambers open up (3128 tick 3252). */
  function handleCavernArrival({ player }) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_DESCEND && stage < STAGE_CAVERN) setStage(player, STAGE_CAVERN);
  }

  function bringOutPrisoner(player, resume) {
    const scene = Scenes.get(player);
    const march = ({ id, path }) => {
      const [x, y] = SERMON_PRISONER_START;
      const npc = Scenes.actor(scene, id, SERMON_PRISONER_START, [x, y - 1]);
      Scenes.later(scene, 1, () => {
        for (const tile of path) Scenes.walk(npc, tile);
      });
    };
    march(SERMON_PRISONER);
    Scenes.later(scene, 1, () => march(SERMON_ESCORT));
    Scenes.later(scene, SERMON_PRISONER_TICKS, resume);
  }

  /** Stage 4 as the screen goes black, the real temple three ticks on (3128 ticks 335-342). */
  function endSermon(player, resume) {
    const scene = Scenes.get(player);
    Scenes.later(scene, 3, () => {
      setStage(player, STAGE_SERMON);
      Scenes.fade(player, true);
    });
    Scenes.later(scene, 6, () => {
      closeSermon(player);
      Scenes.controls(player, true, true);
      Scenes.later(player, 2, () => Scenes.fade(player, false));
      Scenes.later(player, 4, () => {
        Scenes.closeFade(player);
        Scenes.controls(player, false);
        resume();
      });
    });
  }

  function askPassphrase(player, npcId) {
    phraseWords.delete(player);
    play(player, npcId, "infiltration-ii-attempting-to-climb-downstairs", passphraseSteps);
  }

  /**
   * The Wiki writes what follows a menu once, under its last option, so every option leads on to the same
   * steps. Both captures answer "Final." then "Dawn."; the other words are the Wiki's "was not Final Dawn" branch.
   */
  function passphraseSteps(steps) {
    const first = steps.find((step) => step.type === "choice");
    const opener = first?.options?.find((option) => option.steps?.length);
    const second = opener?.steps.find((step) => step.type === "choice");
    const verdict = second?.options?.find((option) => option.steps?.length);
    if (!verdict) return steps;
    const secondMenu = { ...second, options: second.options.map((option) => ({ ...option, steps: verdict.steps })) };
    const onward = opener.steps.map((step) => (step === second ? secondMenu : step));
    const firstMenu = { ...first, options: first.options.map((option) => ({ ...option, steps: onward })) };
    return steps.map((step) => (step === first ? firstMenu : step));
  }

  /** Fills the Wiki's blanks with the chosen words, and goes downstairs after the guard's last line. */
  function handlePassphraseLine(event) {
    const { player } = event;
    const [first, second] = (phraseWords.get(player) ?? []).map((word) => word.slice(0, -1));
    if (event.text === "[phrase 1]..." && first) event.text = `${first}...`;
    // Live says "Dawn...?" where the Wiki writes "[phrase 2]?".
    if (event.text === "[phrase 2]?" && second) event.text = `${second}...?`;
    if (event.text === "That's right. Go right ahead." && quest.getStage(player) === STAGE_BASEMENT) {
      event.after = () => fadedStep(player, () => player.moveTo(new Location(
        TEMPLE_BASEMENT_ENTRY_TILE.x, TEMPLE_BASEMENT_ENTRY_TILE.y, TEMPLE_BASEMENT_ENTRY_TILE.z)));
    }
  }

  /** Metzli turns to the prisoner to answer him, then back to the congregation (3128 ticks 326, 330). */
  function handleSermonLine(event) {
    const metzli = Scenes.get(event.player)?.metzli;
    if (!metzli) return;
    const [, x, y] = SERMON_METZLI;
    if (event.text.startsWith("People like you")) event.before = () => Scenes.face(metzli, [x, y + 1]);
    if (event.text.startsWith("Listen to the anger")) event.before = () => Scenes.face(metzli, [x + EAST, y]);
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  /**
   * The house's front doors, on the street, are locked (rsprox 243/923118 ticks 2110-2161 the left leaf, 243/975121
   * ticks 1037-1175 the right): the lock's sound and a message box together, on every Open. Both players had not started
   * the quest. Ours: the same answer at every stage and from inside. No recording has a player open them; they open only
   * for Janus as he comes home (JanusTrap.TheFinalDawn.js).
   */
  function rattleFrontDoors(player) {
    player.getPacketSender().sendSoundEffect(LOCKED_SOUND, 1, 0);
    showStatement(player, FRONT_DOORS_LOCKED);
  }

  function handleObject(event) {
    const { player, objectId } = event;
    const stage = quest.getStage(player);

    if (objectId === SAFEHOUSE_WINDOW_OBJECT) {
      if (stage < STAGE_VIBIA || stage > STAGE_TRAVEL) return;
      event.handled = true;
      if (stage === STAGE_VIBIA) {
        // 3128 ticks 973-974, 1162 ticks 8551-8552.
        player.getPacketSender().sendSoundEffect(WINDOW_FORCE_SOUND, 1, 10);
        gesture(player, WINDOW_FORCE_ANIM, () => quest.getStage(player) === STAGE_VIBIA, () => {
          setStage(player, STAGE_WINDOW);
          showStatement(player, "You manage to force open the window cover. Inside the room you see a dog roaming around.");
        });
      } else {
        // The window is the only way in from the street, so it stays one for a player who left the house.
        if (stage === STAGE_WINDOW) setStage(player, STAGE_HOME);
        player.moveTo(new Location(1651, 3094, 0));
      }
      return;
    }

    const inspection = SAFEHOUSE_INSPECTIONS.get(objectId);
    if (inspection) {
      event.handled = true;
      showStatement(player, inspection);
      return;
    }

    if (SAFEHOUSE_FRONT_DOORS.has(objectId)) {
      event.handled = true;
      rattleFrontDoors(player);
      return;
    }

    if (objectId === SAFEHOUSE_TRAPDOOR_OBJECT) {
      if (stage < STAGE_BASEMENT_KEY || stage > STAGE_TRAVEL) return;
      event.handled = true;
      if (stage === STAGE_BASEMENT_KEY) {
        // Janus was searched, but the talk was cut short before it reached the basement.
        setStage(player, STAGE_QUEEN_CAM);
        resumeInterrogation(player, true);
        return;
      }
      climbSafehouse(player, "ladders:climbDown", SAFEHOUSE_BASEMENT_TILE);
      return;
    }

    if (objectId === SAFEHOUSE_DOOR_OBJECT) {
      if (!innerDoorReady(player)) return;
      event.handled = true;
      InnerDoor.open(player);
      return;
    }

    if (objectId === SAFEHOUSE_STAIRS_OBJECT && stage === STAGE_HOUSE_OPEN) {
      setStage(player, STAGE_UPSTAIRS);
      return;
    }

    if (objectId === TEMPLE_BED_OBJECT) {
      event.handled = true;
      if (stage < STAGE_BACKROOM) return;
      if (held(player, DRAWER_KEY_ITEM)) {
        player.sendMessage("You have already taken the key.");
        return;
      }
      if (!give(player, DRAWER_KEY_ITEM, "You search the bed and find a key under one of the pillows, but you don't have enough room to take it.")) return;
      player.sendMessage("You search the bed and find a key under one of the pillows.");
      setStage(player, STAGE_KEY);
      return;
    }

    if (TEMPLE_DRAWERS.has(objectId)) {
      event.handled = true;
      if (stage < STAGE_KEY || !held(player, DRAWER_KEY_ITEM)) {
        player.sendMessage("The drawers are locked.");
        return;
      }
      if (held(player, CANVAS_PIECE_ITEM) || stage >= STAGE_SCROLL) {
        player.sendMessage("The drawers are empty.");
        return;
      }
      if (!give(player, CANVAS_PIECE_ITEM, "You search the drawers and find a piece of canvas, but you don't have enough room to take it.")) return;
      player.sendMessage("You search the drawers and find a piece of canvas.");
      setStage(player, STAGE_CANVAS);
      return;
    }

    if (objectId === TEMPLE_CHEST_OBJECT) {
      event.handled = true;
      if (stage === STAGE_ENFORCER && !held(player, EMISSARY_SCROLL_ITEM)) {
        if (give(player, EMISSARY_SCROLL_ITEM, "You have no room for the emissary scroll.")) {
          player.sendMessage("You recover the emissary scroll from the floor.");
        }
        return;
      }
      // The fight was left (dialogue closed, death, logout) before he fell: searching the chest replays
      // its own transcript, whose "Death." step starts the fight again. The "again" line ("You already
      // have the scroll from this chest.") doesn't fit a player who never got the scroll.
      if (stage === STAGE_FIGHT && !tracked(player, "enforcer")?.isRegistered?.()) {
        syncTracked(player, "enforcer", null);
        searchTempleChest(player);
        return;
      }
      if (stage >= STAGE_FIGHT || held(player, EMISSARY_SCROLL_ITEM)) {
        play(player, ENFORCER_ID, "infiltration-ii-entering-the-backroom-searching-the-chest-again");
        return;
      }
      if (stage !== STAGE_SCROLL) return;
      if (!player.getAttribute(TEMPLE_CHEST_SOLVED_ATTRIBUTE)) {
        Lockpicking.open(player);
        return;
      }
      searchTempleChest(player);
      return;
    }

    if (TEMPLE_PAINTING_OBJECTS.has(objectId)) {
      const at = player.getLocation();
      if (at.getX() > TEMPLE_PAINTING_TILE.x + 1 && at.getZ() === 0) {
        event.handled = true;
        player.moveTo(new Location(TEMPLE_PAINTING_TILE.x, TEMPLE_PAINTING_TILE.y, TEMPLE_PAINTING_TILE.z));
        return;
      }
      // The canvas opened the passage; walking through it again re-enters, once he is dead only for a scroll left behind.
      const scrollLeft = stage === STAGE_ENFORCER && !held(player, EMISSARY_SCROLL_ITEM);
      if (stage < STAGE_SCROLL || (stage >= STAGE_ENFORCER && !scrollLeft)) return;
      event.handled = true;
      player.moveTo(new Location(TEMPLE_HIDDEN_ROOM_TILE.x, TEMPLE_HIDDEN_ROOM_TILE.y, TEMPLE_HIDDEN_ROOM_TILE.z));
      return;
    }

    if (TEMPLE_ENTRY_OBJECTS.has(objectId)) {
      // Once seen inside, the entry lets through both ways (capture 3128 tick 471 has it stand open): a player who
      // died to the Enforcer or left has to get back to the chest.
      if (objectId === TEMPLE_ENTRY_OBJECT && stage >= STAGE_BACKROOM) {
        event.handled = true;
        const entering = player.getLocation().getX() <= TEMPLE_ENTRY_TILE.x;
        if (entering) leaveLostFight(player);
        player.moveTo(new Location(TEMPLE_ENTRY_TILE.x + (entering ? 1 : 0), TEMPLE_ENTRY_TILE.y, TEMPLE_ENTRY_TILE.z));
        return;
      }
      if (stage !== STAGE_BASEMENT) return;
      event.handled = true;
      // The cutscene puts the player at the door itself (openBackroom).
      if (Scenes.get(player)?.name !== BACKROOM_SCENE) play(player, EMISSARY_TEMPLE_ID, "infiltration-ii-entering-the-backroom");
      return;
    }

    if (
      objectId === NEYPOTZLI_ENTRY_OBJECT ||
      objectId === STREAMBOUND_ENTRY_OBJECT ||
      objectId === EARTHBOUND_ENTRY_OBJECT ||
      objectId === ANCIENT_PRISON_ENTRY_OBJECT
    ) {
      event.handled = true;
      if (objectId === NEYPOTZLI_ENTRY_OBJECT && stage === STAGE_NEYPOTZLI_ENTRY) {
        player.moveTo(new Location(NEYPOTZLI_INTERIOR_TILE.x, NEYPOTZLI_INTERIOR_TILE.y, NEYPOTZLI_INTERIOR_TILE.z));
        return;
      }
      if (objectId === STREAMBOUND_ENTRY_OBJECT && (stage === STAGE_NEYPOTZLI || stage === STAGE_LOCATE)) {
        setStage(player, STAGE_LOCATE);
        player.moveTo(new Location(STREAMBOUND_TILE.x, STREAMBOUND_TILE.y, STREAMBOUND_TILE.z));
        return;
      }
      if (objectId === EARTHBOUND_ENTRY_OBJECT && stage === STAGE_LOCATE && neypotzliCheckpoint(player) >= 1) {
        player.moveTo(new Location(EARTHBOUND_TILE.x, EARTHBOUND_TILE.y, EARTHBOUND_TILE.z));
        return;
      }
      if (objectId === ANCIENT_PRISON_ENTRY_OBJECT && stage === STAGE_LOCATE && neypotzliCheckpoint(player) >= 2) {
        player.moveTo(new Location(ANCIENT_PRISON_TILE.x, ANCIENT_PRISON_TILE.y, ANCIENT_PRISON_TILE.z));
        return;
      }
      return;
    }

    if (objectId === TEUMO_STAIRS_OBJECT) {
      if (stage < STAGE_TEUMO_BASEMENT || stage >= STAGE_NEYPOTZLI) return;
      event.handled = true;
      player.moveTo(new Location(TEUMO_BASEMENT_TILE.x, TEUMO_BASEMENT_TILE.y, TEUMO_BASEMENT_TILE.z));
      return;
    }

    if (TEUMO_SHELF_OBJECTS.has(objectId)) {
      event.handled = true;
      if (stage < STAGE_TEUMO_BASEMENT || stage > STAGE_PUZZLE) return;
      for (const itemId of [BEER_ITEM, DWARVEN_STOUT_ITEM, STEAMFORGE_BREW_ITEM, MIND_BOMB_ITEM, BEER_GLASS_ITEM]) {
        if (!held(player, itemId)) player.getInventory().adds(itemId, 1);
      }
      player.sendMessage("You take a selection of drinks from the cabinet.");
      return;
    }

    if (TEUMO_BARRELS.has(objectId)) {
      event.handled = true;
      player.sendMessage(BARREL_INSPECT_MESSAGES.get(objectId));
      return;
    }

    if (objectId === FIREPLACE_OBJECT) {
      event.handled = true;
      if (stage < STAGE_TEUMO_BASEMENT || stage > STAGE_PUZZLE) return;
      if ((Number(player.getAttribute(BARRELS_ATTRIBUTE)) || 0) < 5) {
        player.sendMessage("The fireplace is still lit. You need to extinguish it first.");
        return;
      }
      play(player, ATTALA_TALK_ID, "dwarven-traitor-inspecting-the-fireplace");
      return;
    }

    if (HOLE_OBJECTS.has(objectId)) {
      event.handled = true;
      if (stage < STAGE_LEVER || stage > STAGE_EAVESDROP || !hasBit(player, BIT_LEVER) || hasBit(player, BIT_HOLE_SEEN)) return;
      play(player, ATTALA_TALK_ID, "dwarven-traitor-hidden-entrance");
      return;
    }

    if (objectId === SUN_URN_OBJECT) {
      event.handled = true;
      if (stage < STAGE_CAVERN) return;
      if (held(player, KUHU_ESSENCE_ITEM)) {
        player.sendMessage("The urn appears to be empty.");
        return;
      }
      player.getInventory().adds(KUHU_ESSENCE_ITEM, 1);
      player.sendMessage("You find some strange essence inside the urn.");
      return;
    }

    if (objectId === SUN_STATUE_OBJECT) {
      event.handled = true;
      if (stage < STAGE_CAVERN) return;
      const [playerAltar, itzlaAltar] = sunPair(player, Number(player.getAttribute(SUN_ATTRIBUTE)) || 0);
      // The engraving as recorded (1162 tick 9968, 3128 tick 3265): Itzla's word, the player's, then -makti, in
      // the chat and then a message box.
      const engraving = `${SUN_WORDS[itzlaAltar + 1]} : ${SUN_WORDS[playerAltar + 1]}-makti`;
      setBit(player, BIT_SUN_STATUE_READ);
      syncQuestVarbits(player);
      player.sendMessage(`Statue engraving: <col=3366ff>${engraving}`);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0,
        `Light reflects off the statue, revealing some words engraved upon it:<br><col=0000b2>${engraving}`)));
      return;
    }

    if (objectId === SUN_ALTAR_OBJECT) {
      event.handled = true;
      imbueSunAltar(player, event.location);
      return;
    }

    if (objectId === MOON_STATUE_OBJECT) {
      event.handled = true;
      if (stage < STAGE_CAVERN || stage > STAGE_DOORS) return;
      openMoonKindling(player);
      return;
    }

    if (objectId === MOON_ROOTS_OBJECT) {
      event.handled = true;
      if (stage < STAGE_CAVERN) return;
      if (freeSlots(player) <= 0) {
        player.sendMessage("You need some space in your inventory to do that.");
        return;
      }
      player.getInventory().adds(ANCIENT_ROOTS_ITEM, 1);
      player.sendMessage("You pull up some roots.");
      return;
    }

    if (objectId === MOON_TOOLS_OBJECT) {
      event.handled = true;
      if (stage < STAGE_CAVERN) return;
      if (held(player, KNIFE_BLADE_ITEM)) return;
      if (freeSlots(player) <= 0) {
        player.sendMessage("You search the tools and find an old knife blade, but you don't have enough room to take it.");
        return;
      }
      player.getInventory().adds(KNIFE_BLADE_ITEM, 1);
      player.sendMessage("You search the tools and find an old knife blade.");
      return;
    }

    if (MOON_PLATFORMS.has(objectId)) {
      event.handled = true;
      if (stage < STAGE_CAVERN) return;
      play(player, ITZLA_QUEST_ID, "crypt-assault-moon-chamber-moving-prince-itzla");
      return;
    }

    if (objectId === RUINS_SKELETON_OBJECT) {
      event.handled = true;
      if (stage !== STAGE_EXPLORE) return;
      if (!held(player, STONE_TABLET_ITEM) && !give(player, STONE_TABLET_ITEM, "You search the skeleton and find a tablet, but you don't have enough room to take it.")) return;
      // 1162 t10600: an object box with the tablet.
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new ItemStatementDialogue(0, STONE_TABLET_ITEM, "You search the skeleton and find a tablet.")));
      return;
    }

    if (RUINS_DOOR_OBJECTS.has(objectId)) {
      event.handled = true;
      if (stage === STAGE_ARCHIVE) Archive.begin(player);
      if (stage !== STAGE_EXPLORE) return;
      setBit(player, BIT_DOOR);
      syncQuestVarbits(player);
      player.getPacketSender().sendSound(DOOR_SCRAPE_SOUND, 1, 0);
      player.sendMessage("You go to return to the chamber where you found Metzli, but hear a horrifying screeching sound coming from within. You decide it's probably best to remain here.");
      shakeCamera(player, 5, [4, 4, 2]);
      checkRuinsExplored(player);
      return;
    }

    if (objectId === RUINS_RALOS_OBJECT) {
      event.handled = true;
      if (stage !== STAGE_EXPLORE) return;
      player.sendMessage("The statue appears to be some sort of memorial. It has a single word engraved upon it: 'Ralos'");
      setBit(player, BIT_RALOS);
      syncQuestVarbits(player);
      checkRuinsExplored(player);
      return;
    }

    if (RUINS_RANUL_OBJECTS.has(objectId)) {
      event.handled = true;
      if (stage !== STAGE_EXPLORE) return;
      player.sendMessage("The statue appears to be some sort of memorial. It has a single word engraved upon it: 'Ranul'");
      setBit(player, BIT_RANUL);
      syncQuestVarbits(player);
      checkRuinsExplored(player);
      return;
    }

    // The inactive platform's Inspect; once on, its Use is LocTeleports' ride to the surface.
    if (objectId === CRYPT_LIFT_OBJECT && !liftActivated(player)) {
      event.handled = true;
      if (stage >= STAGE_DESCEND) activateLift(player);
      return;
    }

    // During the crypt assault the way out is shut: leaving would end the assault's scene, and the
    // passageway back in is the quest's until the descent.
    if (objectId === CRYPT_EXIT_OBJECT && stage >= STAGE_CRYPT && stage < STAGE_DESCEND) {
      event.handled = true;
      return;
    }

    if (objectId === CRYPT_ENTRY_OBJECT) {
      // From the descent on, the passageway is the captured way in (LocTeleports, #3828); the
      // crypt assault before it is the quest's.
      if (stage >= STAGE_DESCEND) return;
      event.handled = true;
      if (stage === STAGE_CRYPT) {
        cameraBeat(player, [1305, 9357, 500], [1316, 9352, 499], 90);
        fadePulse(player);
        player.moveTo(new Location(1331, 9353, 2));
        openCryptScene(player);
        play(player, QUEEN_TALK_ID, "crypt-assault-entering-the-temple");
        player.setAttribute(WAVE_ATTRIBUTE, 1);
        setStage(player, STAGE_WAVES);
        spawnCultistWave(player);
        return;
      }
      // Left in the middle of it (a death, a teleport): going back in takes the assault up again.
      if (stage > STAGE_CRYPT) {
        fadePulse(player);
        player.moveTo(new Location(1331, 9353, 2));
        resumeAssault(player);
      }
    }
  }

  function sunOrder(player) {
    const stored = Number(player.getAttribute(SUN_ORDER_ATTRIBUTE));
    const order = stored === 2 ? 2 : 1;
    if (stored !== order) {
      player.setAttribute(SUN_ORDER_ATTRIBUTE, order);
      player.getPacketSender().sendVarbit(SUN_ORDER_VARBIT, order);
    }
    return order;
  }

  /** QH/captured sun pair: returned as [player altar, Itzla altar]. */
  function sunPair(player, step) {
    const [itzlaAltar, playerAltar] = SUN_ORDER_STEPS[sunOrder(player)][step] ?? SUN_ORDER_STEPS[1][0];
    return [playerAltar, itzlaAltar];
  }

  function plainTile(location) {
    const x = typeof location?.getX === "function" ? location.getX() : location?.x;
    const y = typeof location?.getY === "function" ? location.getY() : location?.y;
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }

  function sunAltarIndex(location) {
    const tile = plainTile(location);
    if (!tile) return -1;
    let best = -1, distance = 5;
    SUN_ALTAR_TILES.forEach(([x, y], index) => {
      const d = Math.abs(tile.x - x) + Math.abs(tile.y - y);
      if (d < distance) { distance = d; best = index; }
    });
    return best;
  }

  function inSunRoom(player) {
    const l = player.getLocation();
    return l.getZ() === 1 && l.getX() >= 1318 && l.getX() <= 1345 && l.getY() >= 9433 && l.getY() <= 9458;
  }

  /** Itzla only moves when the player uses the captured altar prompt. */
  function ensureSunItzla(player) {
    const current = player.getAttribute(SUN_ITZLA_ATTRIBUTE);
    return current === undefined || current === null ? -1 : Number(current) || 0;
  }

  /** The saved prompt choice places the sun actor at its recorded stand tile on login. */
  function sunItzlaStandTile(player) {
    const index = Number(player.getAttribute(SUN_ITZLA_ATTRIBUTE));
    return Number.isInteger(index) && index >= 0 && index < 8
      ? (SUN_ITZLA_STAND_TILES[index] ?? SUN_ALTAR_TILES[index])
      : [SUN_PUZZLE_ITZLA_TILE.x, SUN_PUZZLE_ITZLA_TILE.y];
  }

  function moveSunItzla(player, index) {
    const itzla = tracked(player, "itzla-sun");
    if (!itzla) return;
    const [x, y] = SUN_ITZLA_STAND_TILES[index] ?? SUN_ALTAR_TILES[index] ?? [SUN_PUZZLE_ITZLA_TILE.x, SUN_PUZZLE_ITZLA_TILE.y];
    itzla.moveTo(new Location(x, y, SUN_PUZZLE_ITZLA_TILE.z));
  }



  function moonNeed(player, progress) {
    player.getPacketSender().sendVarbit(MOON_ORDER_VARBIT, 2);
    return MOON_KINDLING_NEEDS[progress] ?? MOON_KINDLING_NEEDS[0];
  }

  /**
   * Capture 3128: clicking the moon statue shows the burnt-kindling messagebox once before the
   * first successful offering, then opens the native numeric prompt
   * "How much kindling do you want to place on the statue? (1 - <held>)"
   * (meslayer_mode7 / resume_countdialog).
   */
  function cancelMoonKindlingPrompt(player) {
    const action = moonKindlingPrompt.get(player);
    if (action && player.getEnteredAmountAction?.() === action) player.setEnteredAmountAction(null);
    moonKindlingPrompt.delete(player);
  }

  function openMoonKindling(player) {
    cancelMoonKindlingPrompt(player);
    const progress = Number(player.getAttribute(MOON_ATTRIBUTE)) || 0;
    const held = player.getInventory().getAmount(ROOT_KINDLING_ITEM);
    if (progress >= 3 || held <= 0) {
      player.sendMessage("There looks to be a small amount of burnt kindling around the statue.");
      return;
    }
    moonNeed(player, progress);
    if (progress === 0) {
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new StatementDialogue(0, "There looks to be a small amount of burnt kindling around the statue."))
        .add(new ActionDialogue(1, { execute: () => startMoonKindlingPrompt(player, held) })));
      return;
    }
    startMoonKindlingPrompt(player, held);
  }

  function startMoonKindlingPrompt(player, held) {
    player.getDialogueManager().reset();
    const action = { execute: (amount) => handleMoonKindlingAmount(player, action, amount) };
    moonKindlingPrompt.set(player, action);
    player.setEnteredAmountAction(action);
    player.getPacketSender().sendEnterAmountPrompt(
      `How much kindling do you want to place on the statue? (1 - ${held})`
    );
  }

  function handleMoonKindlingAmount(player, action, amount) {
    if (moonKindlingPrompt.get(player) !== action) return;
    if (player.getEnteredAmountAction?.() !== action) return;
    cancelMoonKindlingPrompt(player);
    if (quest.getStage(player) < STAGE_CAVERN || quest.getStage(player) > STAGE_DOORS) return;
    const progress = Number(player.getAttribute(MOON_ATTRIBUTE)) || 0;
    if (progress >= 3) return;
    const held = player.getInventory().getAmount(ROOT_KINDLING_ITEM);
    if (!Number.isInteger(amount) || amount <= 0) return;
    if (held < amount) {
      player.sendMessage("You do not have that much kindling.");
      return;
    }
    const need = moonNeed(player, progress);
    player.getInventory().deleteNumber(ROOT_KINDLING_ITEM, amount);
    const sender = player.getPacketSender();
    if (amount !== need) {
      // Recorded rejection (1162 ticks 10154-10156): rockfall, the hiss, a shake, and 5 damage.
      player.sendMessage("<col=ff3045>The statue rejects the kindling and incinerates it.");
      player.performGraphic(api.core.Graphic.delayed(60, 30));
      for (const sound of PUZZLE_REJECT_SOUNDS) sender.sendSound(sound, 1, 0);
      sender.sendSound(PUZZLE_REJECT_HISS, 1, 45);
      shakeCamera(player);
      hurtPlayer(player, PUZZLE_FAIL_HITS);
      return;
    }
    const next = progress + 1;
    player.setAttribute(MOON_ATTRIBUTE, next);
    syncQuestVarbits(player);
    player.performGraphic(api.core.Graphic.delayed(PUZZLE_ACCEPT_SPOTANIM, 30, 240));
    sender.sendSound(PUZZLE_ACCEPT_SOUND, 1, 0);
    if (next >= 3) {
      sender.sendSound(PUZZLE_FINAL_ACCEPT_SOUND, 1, 0);
      player.sendMessage("<col=a53fff>The statue lights up with energy as it accepts your offering of kindling.");
      if ((Number(player.getAttribute(SUN_ATTRIBUTE)) || 0) >= 3) {
        setStage(player, STAGE_PUZZLES_DONE);
        player.sendMessage("<col=229628>The ruins shake as you activate the final statue.");
        shakeCamera(player, 3);
        const itzla = tracked(player, "itzla-moon");
        if (itzla) Scenes.later(player, 2, () => itzla.forceChat?.(`Nice work, ${player.getUsername()}! I think you did it!`));
      }
      return;
    }
    player.sendMessage("<col=a53fff>The statue seems to glow as it accepts your offering of kindling.");
    if (progress === 0) {
      const itzla = tracked(player, "itzla-moon");
      if (itzla) Scenes.later(player, 2, () => itzla.forceChat?.("Whatever you're doing seems to be working. Keep at it!"));
    }
  }

  /** The runecraft cast both put on (1162 tick 10010): anim and spotanim on the player, and on Itzla too. */
  function castSunImbue(player) {
    const cast = (mobile) => {
      mobile.performAnimation?.(new Animation(SUN_CAST_ANIM));
      mobile.performGraphic?.(api.core.Graphic.atHeight(SUN_CAST_GRAPHIC, 92));
    };
    cast(player);
    const itzla = tracked(player, "itzla-sun");
    if (itzla) cast(itzla);
  }

  /** Three successful imbues require the two engraved altars held by the player and Itzla, either way round. */
  function imbueSunAltar(player, location) {
    if (quest.getStage(player) < STAGE_CAVERN) return;
    const progress = Number(player.getAttribute(SUN_ATTRIBUTE)) || 0;
    if (progress >= 3) {
      player.sendMessage("The altar has already been imbued.");
      return;
    }
    if (!held(player, KUHU_ESSENCE_ITEM)) {
      player.sendMessage("You have nothing to imbue the altar with.");
      return;
    }
    const [playerAltar, itzlaAltar] = sunPair(player, progress);
    const clicked = sunAltarIndex(location);
    const itzla = ensureSunItzla(player);
    const held_pair = (clicked === playerAltar && itzla === itzlaAltar) || (clicked === itzlaAltar && itzla === playerAltar);
    if (!held_pair) {
      player.sendMessage("You imbue the altar, but it doesn't seem to work.");
      hurtPlayer(player, PUZZLE_FAIL_HITS);
      return;
    }
    player.getInventory().deleteNumber(KUHU_ESSENCE_ITEM, 1);
    castSunImbue(player);
    const sender = player.getPacketSender();
    for (const sound of SUN_CAST_SOUNDS) sender.sendSound(sound, 1, 0);
    for (const index of [clicked, itzla]) {
      const [x, y] = SUN_ALTAR_LOCS[index];
      Scenes.later(player, 1, () => player.getPacketSender().sendAreaSound(SUN_GRIND_SOUND, x + 1, y + 1,
        player.getLocation().getZ(), 1, 0, SUN_GRIND_RANGE));
    }
    shakeCamera(player);
    const next = progress + 1;
    player.setAttribute(SUN_ATTRIBUTE, next);
    if (next >= 3) {
      syncQuestVarbits(player);
      player.sendMessage("<col=ff8e32>You imbue the altar and the central statue lights up with energy.");
      const itzlaSun = tracked(player, "itzla-sun");
      if (itzlaSun) Scenes.later(player, 2, () => itzlaSun.forceChat?.(`I think that's it! Nice one, ${player.getUsername()}!`));
      if ((Number(player.getAttribute(MOON_ATTRIBUTE)) || 0) >= 3) setStage(player, STAGE_PUZZLES_DONE);
      return;
    }
    player.setAttribute(SUN_ITZLA_ATTRIBUTE, -1);
    syncQuestVarbits(player);
    player.sendMessage("<col=229628>You imbue the altar and hear a grinding sound coming from the central statue.");
    if (progress === 0) {
      const itzlaSun = tracked(player, "itzla-sun");
      if (itzlaSun) Scenes.later(player, 2, () => itzlaSun.forceChat?.("That seemed to do the trick! Keep it up."));
    }
  }

  function neypotzliCheckpoint(player) {
    const stored = Number(player.getAttribute(NEYPOTZLI_CHECKPOINT_ATTRIBUTE));
    const legacy = Number(player.getAttribute(FRAGMENT_ATTRIBUTE));
    const savedValue = player.getPacketSender?.().getVarbit?.(NEYPOTZLI_CHECKPOINT_VARBIT);
    const saved = Number.isFinite(savedValue) ? savedValue : 0;
    const stage = quest.getStage(player);
    const value = stage === STAGE_LOCATE || stage === STAGE_SYMBOL
      ? Math.max(stored || 0, legacy || 0, saved || 0)
      : 0;
    return Math.max(0, Math.min(2, value));
  }

  function setNeypotzliCheckpoint(player, value) {
    const checkpoint = Math.max(0, Math.min(2, value | 0));
    player.setAttribute(NEYPOTZLI_CHECKPOINT_ATTRIBUTE, checkpoint);
    player.getPacketSender().sendVarbit(NEYPOTZLI_CHECKPOINT_VARBIT, checkpoint);
  }

  function syncNeypotzliCheckpoint(player) {
    setNeypotzliCheckpoint(player, neypotzliCheckpoint(player));
  }

  function locateTileMatches(player, x, y) {
    const location = player.getLocation();
    return location.getX() === x && location.getY() === y && location.getZ() === 0;
  }

  /** The fragment's own Locate op; coordinates and varbit16671 are mandatory. */
  function handleLocateKeystone(event) {
    if (event.itemId !== KEYSTONE_FRAGMENT_ITEM || (event.option !== "Locate" && event.option !== "Touch")) return;
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) !== STAGE_LOCATE || !held(player, KEYSTONE_FRAGMENT_ITEM)) return;
    const checkpoint = neypotzliCheckpoint(player);
    if (checkpoint === 0 && locateTileMatches(player, 1511, 9702)) {
      setNeypotzliCheckpoint(player, 1);
      player.sendMessage("The fragment shakes and rises out of your hand, it then falls back into your palm, now pointing north east.");
      play(player, EYATLALLI_TALK_ID, "interlopers-in-neypotzli-the-first-fragment-checkpoint");
      return;
    }
    if (checkpoint === 1 && locateTileMatches(player, 1375, 9684)) {
      setNeypotzliCheckpoint(player, 2);
      player.sendMessage("The fragment shakes and rises out of your hand, it then falls back into your palm, now pointing south.");
      play(player, EYATLALLI_TALK_ID, "interlopers-in-neypotzli-the-second-fragment-checkpoint");
      return;
    }
    if (checkpoint === 2 && locateTileMatches(player, 1373, 9539)) {
      player.sendMessage("The fragment crumbles in your hand and the dust blows towards a nearby wall, causing a symbol to appear.");
      for (const axis of [0, 1, 2]) CameraShake.send(player.getPacketSender(), "atmospheric", axis, 5);
      Scenes.later(player, 2, () => player.getPacketSender().sendCameraReset());
      player.getInventory().deleteNumber(KEYSTONE_FRAGMENT_ITEM, 1);
      setStage(player, STAGE_SYMBOL);
      return;
    }
    player.sendMessage("The fragment doesn't react here.");
  }

  /** Perilous Moons owns the Neypotzli entrances; claim only the captured Dawn realm landings. */
  function handlePerilousTransport(request) {
    const { player, objectId, source } = request;
    if (!player || !source) return;
    const at = (x, y, z) => source.x === x && source.y === y && source.z === z;
    const stage = quest.getStage(player);
    // Any way into the Streambound (map square 23, 151): two entrances, the Earthbound's cave and two tunnels.
    if (stage === STAGE_NEYPOTZLI && request.destination?.x >> 6 === 23 && request.destination?.y >> 6 === 151) {
      setStage(player, STAGE_LOCATE);
      return;
    }
    if (objectId === EARTHBOUND_ENTRY_OBJECT && stage === STAGE_LOCATE
      && neypotzliCheckpoint(player) >= 1 && at(1521, 9720, 0)) {
      request.destination = { ...EARTHBOUND_TILE };
      return;
    }
    if (objectId === ANCIENT_PRISON_ENTRY_OBJECT && stage === STAGE_LOCATE
      && neypotzliCheckpoint(player) >= 2 && at(1373, 9664, 0)) {
      request.destination = { ...ANCIENT_PRISON_TILE };
    }
  }

  function handleGlowingSymbol(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    const tile = plainTile(event.location);
    if (event.objectId === CHAMBER_EXIT_OBJECT) {
      if (!tile || tile.x !== 1362 || tile.y !== 9521 || stage === STAGE_TWINS_FIGHT) return;
      event.handled = true;
      fadedStep(player, () => died(player) || player.moveTo(new Location(SYMBOL_OUTSIDE_TILE.x, SYMBOL_OUTSIDE_TILE.y, SYMBOL_OUTSIDE_TILE.z)), 2);
      return;
    }
    if (event.objectId !== GLOWING_SYMBOL_OBJECT) return;
    if (!tile || tile.x !== 1375 || tile.y !== 9537) return;
    event.handled = true;
    if (stage === STAGE_SYMBOL) {
      play(player, ENNIUS_BOSS_ID, "interlopers-in-neypotzli-confronting-the-twins");
      return;
    }
    // Saved stage43 outside the arena: the visible symbol remains the normal re-entry.
    if (stage === STAGE_TWINS_FIGHT) {
      fadedStep(player, () => enterTwinsArena(player), 2);
    }
    // Attala still waits inside for a player who left before her talk was over.
    if (stage === STAGE_TWINS) {
      fadedStep(player, () => player.moveTo(new Location(CHAMBER_TALK_TILE.x, CHAMBER_TALK_TILE.y, CHAMBER_TALK_TILE.z)), 2);
    }
  }

  function handleDoorToggle(request) {
    if (!request?.player) return;
    const { player, objectId } = request;
    if (TEMPLE_ENTRY_OBJECTS.has(objectId)) {
      if (quest.getStage(player) !== STAGE_BASEMENT) return;
      // The cutscene takes the player through the door (3128 ticks 465-471), so the click does not open it.
      request.handled = true;
      if (Scenes.get(player)?.name !== BACKROOM_SCENE) play(player, EMISSARY_TEMPLE_ID, "infiltration-ii-entering-the-backroom");
      return;
    }
    if (!CRYPT_DOOR_OBJECTS.has(objectId)) return;
    if ((Number(player.getAttribute(SUN_ATTRIBUTE)) || 0) < 3 || (Number(player.getAttribute(MOON_ATTRIBUTE)) || 0) < 3) return;
    request.handled = true;
    play(player, ITZLA_QUEST_ID, "crypt-assault-opening-the-final-doors");
  }

  function checkRuinsExplored(player) {
    if ((bits(player) & EXPLORE_BITS) === EXPLORE_BITS && quest.getStage(player) === STAGE_EXPLORE) {
      finishExploration(player);
    }
  }

  /** Runs once the last of the five ruin inspections lands: the tablet's Read, the door, or either memorial. */
  function finishExploration(player) {
    if (quest.getStage(player) !== STAGE_EXPLORE) return;
    setStage(player, STAGE_EXPLORE_DONE);
    play(player, ITZLA_QUEST_ID, "crypt-assault-upon-fully-exploring-the-area");
  }

  // ==========================================================================
  // Combat progression
  // ==========================================================================

  const CRYPT_SCENE_LOCS = [
    [56638, 1308, 9358, 3], [56638, 1307, 9357, 2], [56638, 1304, 9354, 1],
    [56638, 1310, 9358, 1], [56638, 1313, 9359, 0], [56638, 1316, 9357, 0],
    [56808, 1309, 9359, 1], [56808, 1306, 9355, 1], [56810, 1305, 9356, 0],
    [56808, 1318, 9357, 2], [56808, 1315, 9358, 2], [56808, 1308, 9351, 3],
  ];

  function spawnSceneNpc(player, definition) {
    const npc = api.spawnNpc(definition);
    const area = Scenes.get(player)?.area;
    if (npc && area) area.enter(npc);
    return npc;
  }

  const CRYPT_HALL = [1300, 1343, 9340, 9385, 2];

  function openCryptScene(player) {
    if (Scenes.get(player)) return;
    const scene = Scenes.open(player, "crypt-assault", [CRYPT_HALL]);
    for (const [id, x, y, face] of CRYPT_SCENE_LOCS) Scenes.loc(scene, { id, x, y, z: 2, face });
  }

  /**
   * The assault from where the quest stands, for a player in the hall (back through the entrance, or logged in there): the
   * wave they were on, the fight with Ennius, or the talk after either, which leads on. Ours: no recording leaves it.
   */
  function resumeAssault(player) {
    const stage = quest.getStage(player);
    openCryptScene(player);
    if (stage === STAGE_WAVES) {
      // By name, over every NPC: one left from before a login has the earlier Player for its owner.
      const username = player.getUsername?.();
      removeCultists(api.getWorld()?.getNpcs?.(), (owner) => owner === player || (username && owner?.getUsername?.() === username));
      spawnCultistWave(player);
    } else if (stage > STAGE_WAVES && stage <= STAGE_WAVES_END) {
      placeCryptKualti(player);
      Assault.begin(player);
    } else if (stage === STAGE_ENNIUS) {
      placeCryptKualti(player);
      syncTracked(player, "ennius-boss", null);
      spawnEnnius(player);
    } else if (stage === STAGE_ENNIUS_DEAD) {
      placeCryptKualti(player);
      play(player, QUEEN_TALK_ID, "crypt-assault-upon-killing-ennius");
    }
  }

  function inCryptHall(player) {
    const at = player.getLocation();
    const [minX, maxX, minY, maxY, z] = CRYPT_HALL;
    return at.getZ() === z && at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
  }

  /** The cultists among `npcs` whose owner is the player's: one left over would keep their wave from coming again. */
  function removeCultists(npcs, owns) {
    for (const npc of [...(npcs ?? [])]) {
      if (Cultists.IDS.has(npc?.getId?.()) && owns(npc.getOwner?.())) api.removeNpc(npc);
    }
  }

  // rsprox 237/01162 tick 9590 (Leagues VI world) and rsprox 232/03128 tick 2273 (world 367, a normal world): the hall's
  // defenders as the first wave comes, each facing its spawn angle. The kualti (14457-14459) hold the hall from before the
  // waves (03128 tick 2265) through the talk after them, the Ennius fight and the talk after it (03128 ticks 2511,
  // 2617-3104 and 3235), so a player who comes back at those stages finds them too; the Queen, Captain Vibia and the
  // four assault defenders (14397-14400) are there for the waves only. Ours: they stand, their fight with the cultists
  // (fake-combat NPCs live) is not played.
  const CRYPT_KUALTI = [[14457, 1309, 9361, 1310, 9361], [14458, 1312, 9366, 1311, 9366], [14459, 1306, 9358, 1306, 9359]];
  const CRYPT_WAVE_ALLIES = [
    [14396, 1314, 9353, 1315, 9353], [14395, 1313, 9355, 1314, 9355],
    [14397, 1309, 9356, 1310, 9356], [14398, 1315, 9355, 1314, 9355],
    [14399, 1312, 9357, 1312, 9356], [14400, 1316, 9353, 1315, 9353],
  ];
  const CRYPT_QUEEN_ID = 14396; // vmq4_crypt_assault_queen

  const placeCryptActor = (scene, [id, x, y, faceX, faceY]) => Scenes.actor(scene, id, [x, y, 2], [faceX, faceY]);

  /** The kualti, once per scene: from the first wave to the talk after Ennius. */
  function placeCryptKualti(player) {
    const scene = Scenes.get(player);
    if (!scene || scene.cryptKualti) return;
    scene.cryptKualti = CRYPT_KUALTI.map((ally) => placeCryptActor(scene, ally));
  }

  /** The kualti and, for the waves only, the Queen's party. */
  function placeCryptAllies(player) {
    placeCryptKualti(player);
    const scene = Scenes.get(player);
    if (!scene || scene.cryptAllies) return;
    scene.cryptAllies = CRYPT_WAVE_ALLIES.map((ally) => placeCryptActor(scene, ally));
  }

  /**
   * The last wave is down: the Queen, Vibia and the assault defenders go (rsprox 237/01162 ticks 9681-9682 and 232/03128
   * ticks 2510-2511: all leave, the kualti are back a tick later).
   */
  function dismissCryptAllies(player) {
    const scene = Scenes.get(player);
    for (const npc of scene?.cryptAllies ?? []) if (npc) Scenes.removeActor(scene, npc);
    if (scene) scene.cryptAllies = [];
  }

  function spawnCultistWave(player) {
    if (ownedNpcAlive(player, Cultists.IDS)) return;
    const wave = Math.min(6, Math.max(1, Number(player.getAttribute(WAVE_ATTRIBUTE)) || 1));
    placeCryptAllies(player);
    for (const [id, x, y] of Cultists.cultistsOf(wave)) {
      spawnSceneNpc(player, { id, x, y, z: 2, wanderRadius: 2, owner: player, ownerOnly: true });
    }
    // rsprox 237/01162 ticks 9592, 9611, 9624, 9634, 9649, 9660 and 232/03128 ticks 2275, 2308, 2332, 2365, 2412, 2447:
    // each wave opens with this line; the first with the Queen's shout.
    player.sendMessage(`<col=ff3045>Wave: ${wave}/6`);
    if (wave !== 1) return;
    // The name the player is shown by, not the account key (01162 tick 9592, 03128 tick 2275).
    const line = `Defend the warriors, ${player.getDisplayName()}! We can't let too many fall!`;
    const queen = Scenes.get(player)?.cryptAllies?.find((npc) => npc?.getId?.() === CRYPT_QUEEN_ID);
    queen?.forceChat?.(line);
    player.getPacketSender().sendTypedMessage(api.core.ChatType.NPC_SAY, line, "Queen Zyanyi Arkan");
  }

  function spawnTwins(player) {
    syncTracked(player, "chimalli", { id: CHIMALLI_ID, ...CHIMALLI_TILE, wanderRadius: 0 });
    syncTracked(player, "lucius", { id: LUCIUS_ID, ...LUCIUS_TILE, wanderRadius: 0 });
  }

  /** Capture 3128: fade out, land inside the twins arena, then release controls and fight. */
  function enterTwinsArena(player) {
    player.getPacketSender().sendCameraReset();
    player.moveTo(new Location(TWINS_ARENA_LANDING.x, TWINS_ARENA_LANDING.y, TWINS_ARENA_LANDING.z));
    spawnTwins(player);
    Scenes.controls(player, false);
  }

  /**
   * The fight was left (a death, a logout) and the Enforcer is gone: back to the stage before it. At the fight's own stage
   * the painting has no option in the cache (56525), so nobody could get back to the chest that starts it again.
   */
  function leaveLostFight(player) {
    if (quest.getStage(player) !== STAGE_FIGHT || tracked(player, "enforcer")?.isRegistered?.()) return;
    syncTracked(player, "enforcer", null);
    setStage(player, STAGE_SCROLL);
  }

  function spawnEnforcer(player) {
    if (tracked(player, "enforcer")) return;
    player.moveTo(new Location(TEMPLE_FIGHT_TILE.x, TEMPLE_FIGHT_TILE.y, TEMPLE_FIGHT_TILE.z));
    const enforcer = syncTracked(player, "enforcer", {
      id: ENFORCER_ID,
      x: TEMPLE_ENFORCER_TILE.x,
      y: TEMPLE_ENFORCER_TILE.y,
      z: TEMPLE_ENFORCER_TILE.z,
      wanderRadius: 0,
    });
    if (enforcer) Enforcer.engage(enforcer, player);
  }

  // Capture 3128 tick 2617: the player lands at 1334,9353 and Ennius at 1337,9353, with fires
  // closing the arena's west and north sides; he attacks 4 ticks later (2621). The fight itself
  // is ../finaldawn/Ennius.TheFinalDawn.js.
  const ENNIUS_PLAYER_TILE = { x: 1334, y: 9353, z: 2 };
  const ENNIUS_BOSS_TILE = { x: 1337, y: 9353, z: 2 };
  const ENNIUS_FIRST_ATTACK_TICKS = 4;
  const ENNIUS_ARENA_LOCS = [
    [56661, 1331, 9352], [56661, 1331, 9353], [56661, 1331, 9354], [56661, 1331, 9355], // vmq4_crypt_ennius_exit
    [56662, 1334, 9358], [56662, 1335, 9358], [56662, 1336, 9358], [56662, 1337, 9358], // vmq4_crypt_ennius_itzla_blockage
    [26209, 1335, 9359], [26209, 1336, 9359], // invisible_type8_blocking
  ];

  /** 1162 ticks 9834-9865: once he has fallen the fires are out, and the player walks north over 1336,9358 and 1336,9359. */
  function openEnniusArena(player) {
    const scene = Scenes.get(player);
    if (!scene) return;
    const closing = new Set(ENNIUS_ARENA_LOCS.map(([id]) => id));
    for (const object of scene.locs.filter((loc) => closing.has(loc.getId()))) {
      scene.locs.splice(scene.locs.indexOf(object), 1);
      api.core.ObjectManager.deregister(object, true);
    }
  }

  function spawnEnnius(player) {
    if (tracked(player, "ennius-boss")) return;
    const scene = Scenes.get(player);
    if (scene) for (const [id, x, y] of ENNIUS_ARENA_LOCS) Scenes.loc(scene, { id, x, y, z: ENNIUS_BOSS_TILE.z });
    player.moveTo(new Location(ENNIUS_PLAYER_TILE.x, ENNIUS_PLAYER_TILE.y, ENNIUS_PLAYER_TILE.z));
    const boss = syncTracked(player, "ennius-boss", { id: ENNIUS_BOSS_ID, ...ENNIUS_BOSS_TILE, wanderRadius: 0 });
    if (boss) {
      scene?.area?.enter(boss);
      boss.getCombat().attack(player);
      boss.getCombat().setAttackDelay(ENNIUS_FIRST_ATTACK_TICKS);
    }
    setStage(player, STAGE_ENNIUS);
  }

  function spawnMetzli(player) {
    if (tracked(player, "metzli-boss")?.isRegistered?.()) return;
    // 3128 4083: she stands on the chamber's middle tile.
    syncTracked(player, "metzli-boss", {
      id: METZLI_BOSS_ID,
      x: METZLI_CHAMBER_TILE.x,
      y: METZLI_CHAMBER_TILE.y,
      z: METZLI_CHAMBER_TILE.z,
      wanderRadius: 0,
    });
  }

  /**
   * Metzli.TheFinalDawn.js runs the fight; the quest only puts her and the fighting Itzla (14277, 3128 4083) in the
   * chamber and tells it to start.
   */
  function beginMetzliFight(player) {
    if (quest.getStage(player) !== STAGE_METZLI) return;
    spawnMetzli(player);
    const boss = tracked(player, "metzli-boss");
    const ally = syncTracked(player, "itzla", { id: ITZLA_COMBAT_ID, ...METZLI_ITZLA_TILE, wanderRadius: 0 });
    api.emitCustomEvent("final-dawn:metzli-fight", { player, boss, ally });
  }

  function inMetzliChamber(player) {
    const at = player.getLocation();
    return at.getZ() === METZLI_CHAMBER.z && at.getX() >= METZLI_CHAMBER.minX && at.getX() <= METZLI_CHAMBER.maxX
      && at.getY() >= METZLI_CHAMBER.minY && at.getY() <= METZLI_CHAMBER.maxY;
  }

  /** 3128 4065-4083: walking back into the chamber mid-fight, she starts again without the cutscene. */
  function handleMetzliChamberEnter({ player }) {
    // Not while the confrontation is playing: its last line starts the fight.
    if (player && quest.getStage(player) === STAGE_METZLI && !Scenes.chatOpen(player)) beginMetzliFight(player);
  }

  function handleMetzliDefeated({ player }) {
    if (!player || quest.getStage(player) !== STAGE_METZLI) return;
    syncTracked(player, "metzli-boss", null);
    setStage(player, STAGE_METZLI_DEAD);
    play(player, ITZLA_QUEST_ID, "crypt-assault-upon-defeating-metzli");
  }

  function ownedNpcAlive(player, ids) {
    const world = api.getWorld();
    if (!world?.getNpcs) return false;
    const username = player.getUsername?.();
    for (const npc of world.getNpcs()) {
      if (!ids.has(npc?.getId?.())) continue;
      if (npc.isRegistered?.() === false) continue;
      // The death event fires while the corpse is still in the world: a dying npc
      // must not count, or the last kill never clears the wave.
      if (npc.isDyingFunction?.() === true || (npc.getHitpoints?.() ?? 1) <= 0) continue;
      // Identity fails after a relog recreates the Player, so match the name too.
      // An ownerless npc never belongs to this wave.
      const owner = npc.getOwner?.();
      if (owner === player || (username && owner?.getUsername?.() === username)) return true;
    }
    return false;
  }

  function handleNpcDeath(event) {
    const npcId = event.npcId ?? event.npc?.getId?.();
    const player = event.killer?.isPlayer?.() ? event.killer : event.player;
    if (!player) return;
    const stage = quest.getStage(player);
    if (npcId === ENFORCER_ID) {
      if (stage !== STAGE_FIGHT) return;
      syncTracked(player, "enforcer", null);
      setStage(player, STAGE_ENFORCER);
      // With no room it stays behind: the chest gives it at this stage.
      if (give(player, EMISSARY_SCROLL_ITEM)) player.sendMessage("You pick up the emissary scroll.");
      // The fight happens in the walled-off room; leave it with the scroll.
      player.moveTo(new Location(TEMPLE_CORRIDOR_TILE.x, TEMPLE_CORRIDOR_TILE.y, TEMPLE_CORRIDOR_TILE.z));
      return;
    }
    if (Cultists.IDS.has(npcId)) {
      if (stage !== STAGE_WAVES) return;
      if (ownedNpcAlive(player, Cultists.IDS)) return;
      const wave = Number(player.getAttribute(WAVE_ATTRIBUTE)) || 1;
      if (wave < 6) {
        player.setAttribute(WAVE_ATTRIBUTE, wave + 1);
        spawnCultistWave(player);
        return;
      }
      // The camera of the way in no longer gives itself back: the cutscene does.
      cameraTokens.set(player, (cameraTokens.get(player) ?? 0) + 1);
      Assault.begin(player);
      return;
    }
    if (npcId === ENNIUS_BOSS_ID) {
      if (stage !== STAGE_ENNIUS) return;
      syncTracked(player, "ennius-boss", null);
      openEnniusArena(player);
      setStage(player, STAGE_ENNIUS_DEAD);
      play(player, QUEEN_TALK_ID, "crypt-assault-upon-killing-ennius");
      return;
    }
    if (npcId === METZLI_BOSS_ID) {
      handleMetzliDefeated({ player });
      return;
    }
    if (npcId === CHIMALLI_ID || npcId === LUCIUS_ID) {
      if (stage !== STAGE_TWINS_FIGHT) return;
      if (ownedNpcAlive(player, new Set([CHIMALLI_ID, LUCIUS_ID]))) return;
      // 3128 ticks 2051-2055, 1162 ticks 9434-9438: the box opens as the screen goes dark, the group and the player have
      // their places three ticks later, and a tick after that the screen clears and the box can be continued.
      // The stage is set at once, so nobody has to fight again after a logout in the dark.
      groupArriving.add(player);
      setStage(player, STAGE_TWINS);
      const fell = player.getHitpoints() <= 0;
      fadedStep(player, () => {
        groupArriving.delete(player);
        ensureQuestNpcs(player);
        // Nobody who fell with the last of the pair, or got out in the dark, is fetched back.
        const at = player.getLocation();
        if (fell || player.getHitpoints() <= 0) return;
        if (Math.abs(at.getX() - 1363) > 20 || Math.abs(at.getY() - 9515) > 20) {
          player.getPacketSender().sendInterfaceRemoval();
          return;
        }
        player.moveTo(new Location(CHAMBER_TALK_TILE.x, CHAMBER_TALK_TILE.y, CHAMBER_TALK_TILE.z));
      }, 3);
      if (!fell) play(player, ATTALA_CHAMBER_ID, "interlopers-in-neypotzli-upon-defeating-lucius-and-chimalli");
    }
  }

  // ==========================================================================
  // Transcript events
  // ==========================================================================

  /** Captured stage changes that ride on dialogue lines. */
  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (player && isEmissaryTempleNpc(npcId)) {
      handlePassphraseLine(event);
      handleSermonLine(event);
      handleBackroomLine(event);
    }
    // The offer's menu opens at stage 26 (3128 tick 1223).
    if (player && quest.getStage(player) === STAGE_QUEEN_CAM && TRAVEL_OFFER.test(String(text ?? ""))) {
      event.after = () => setStage(player, STAGE_TRAVEL);
    }
    // The cutscene's last line ("Time to finish this.") starts the fight.
    if (player && text === METZLI_FIGHT_LINE && quest.getStage(player) === STAGE_METZLI) {
      event.after = () => beginMetzliFight(player);
    }
    if (player && VIBIA_IDS.has(npcId) && VIBIA_INSIDE_LAST_LINE.test(String(text ?? ""))) {
      event.before = () => {
        setBit(player, BIT_VIBIA_INSIDE);
        player.getPacketSender().sendVarbit(VIBIA_HOUSE_CHAT_VARBIT, 1);
      };
    }
    if (!player || !ITZLA_IDS.has(npcId)) return;
    const line = String(text ?? "");
    // The line event fires as the chain is built, every line of the opening at once; `before` runs as this one shows.
    if (line === SUN_INTRO_LAST_LINE.text && quest.getStage(player) === STAGE_CAVERN) {
      const prior = event.before;
      event.before = () => {
        prior?.();
        setBit(player, BIT_SUN_INTRO);
        player.getPacketSender().sendVarbit(SUN_INTRO_VARBIT, 1);
      };
    }
    if (npcId === MOON_PUZZLE_ITZLA_ID && quest.getStage(player) === STAGE_CAVERN) {
      if (line === MOON_FIRST_LINE) event.expression = MOON_FIRST_HEAD;
      if (line === MOON_INTRO_LAST_LINE) {
        const prior = event.before;
        event.before = () => {
          prior?.();
          setBit(player, BIT_MOON_INTRO);
          player.getPacketSender().sendVarbit(MOON_INTRO_VARBIT, 1);
        };
      }
    }
    if (/Let's get after her/i.test(line) && quest.getStage(player) === STAGE_METZLI_DEAD) {
      setStage(player, STAGE_ARCHIVE);
    }
  }

  function handleHook(event) {
    if (event.hook !== START_HOOK) return;
    const { player } = event;
    if (quest.getStage(player) !== 0) return;
    if (!meetsRequirements(player)) {
      player.sendMessage("You do not meet all of the requirements to start The Final Dawn.");
      return;
    }
    setStage(player, STAGE_STARTED);
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (isEmissaryTempleNpc(npcId)) {
      if (PHRASE_WORDS.has(option)) {
        phraseWords.set(player, [...(phraseWords.get(player) ?? []), option].slice(-2));
      }
      if (option === "Enter the passage.") {
        player.moveTo(new Location(TEMPLE_HIDDEN_ROOM_TILE.x, TEMPLE_HIDDEN_ROOM_TILE.y, TEMPLE_HIDDEN_ROOM_TILE.z));
      }
      return;
    }
    const direction = DIRECTION_INDEX[option] ?? DIRECTION_INDEX[String(option)
      .replace(/north west/i, 'North-west').replace(/north east/i, 'North-east')
      .replace(/south west/i, 'South-west').replace(/south east/i, 'South-east')];
    if (SUN_ITZLA_IDS.has(npcId) && quest.getStage(player) === STAGE_CAVERN && inSunRoom(player)
      && direction !== undefined) {
      player.setAttribute(SUN_ITZLA_ATTRIBUTE, direction);
      moveSunItzla(player, direction);
      syncQuestVarbits(player);
    }
    if (VIBIA_IDS.has(npcId) && option === "I'll get searching.") {
      if (quest.getStage(player) !== STAGE_HOUSE_OPEN) return;
      ensureSafehouseLoot(player);
      return;
    }
    if (ITZLA_IDS.has(npcId) && quest.isComplete(player) && option === "Yes.") {
      if (ownsBlade(player)) return;
      if (player.getInventory().getAmount(COINS_ITEM) < BLADE_PRICE) return;
      // Paying exactly the price frees the coins' slot. The Wiki says dropped blades are deleted on
      // repurchase, so this refuses rather than drops. No capture of this: the wording is ours.
      if (freeSlots(player) < 1 && player.getInventory().getAmount(COINS_ITEM) > BLADE_PRICE) {
        player.sendMessage("You don't have enough inventory space.");
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(COINS_ITEM, BLADE_PRICE);
      deleteDroppedBlades(player);
      player.getInventory().adds(ARKAN_BLADE_ITEM, 1);
      player.sendMessage("You give Itzla 250,000 coins and he gives you the Arkan Blade in return.");
    }
  }

  function answerCondition(event) {
    const { player, npcId, stepId } = event;
    if (SERVIUS_IDS.has(npcId) && quest.getStage(player) === 0) {
      if (stepId === COND_NOT_ELIGIBLE) return !meetsRequirements(player);
      if (stepId === COND_ELIGIBLE) return meetsRequirements(player);
    }
    if (isEmissaryTempleNpc(npcId)) {
      if (stepId === COND_NO_ROBES) return !wearingEmissaryRobes(player);
      if (stepId === COND_ROBES) return wearingEmissaryRobes(player);
      if (stepId === COND_BAD_PHRASE || stepId === COND_GOOD_PHRASE) {
        return stepId === COND_GOOD_PHRASE ? correctPassphrase(player) : !correctPassphrase(player);
      }
    }
    if (ATTALA_IDS.has(npcId)) {
      if (stepId === COND_PUZZLE_UNSOLVED) return !hasBit(player, BIT_LEVER);
      if (stepId === COND_LEVER_NOT_PULLED) return !hasBit(player, BIT_LEVER);
      if (stepId === COND_LEVER_PULLED) return hasBit(player, BIT_LEVER);
    }
    if (npcId === SERVIUS_BASEMENT_ID) {
      if (stepId === COND_PUZZLE_UNSOLVED_SERVIUS) return !hasBit(player, BIT_LEVER);
      if (stepId === COND_PUZZLE_SOLVED_SERVIUS) return hasBit(player, BIT_LEVER);
    }
    if (VIBIA_IDS.has(npcId)) {
      if (stepId === COND_NO_SPACE_BRANCH) return freeSlots(player) <= 0;
      if (stepId === COND_SPACE_BRANCH) return freeSlots(player) > 0;
      if (stepId === COND_SACK_GIVEN) return hasBit(player, BIT_SACK_GIVEN);
      if (stepId === COND_NO_SACK) return !hasBit(player, BIT_SACK_GIVEN);
      if (stepId === COND_HAS_EMPTY_SACK) return !hasBit(player, BIT_SACK_GIVEN) && held(player, EMPTY_SACK_ITEM);
      if (stepId === COND_HAS_BRANCH) return held(player, BRANCH_ITEM) && !held(player, MAKESHIFT_BLACKJACK_ITEM);
      if (stepId === COND_HAS_BLACKJACK) {
        return held(player, MAKESHIFT_BLACKJACK_ITEM) && (hasBit(player, BIT_SACK_GIVEN) || held(player, EMPTY_SACK_ITEM));
      }
    }
    if (ITZLA_IDS.has(npcId)) {
      const sun = Number(player.getAttribute(SUN_ATTRIBUTE)) || 0;
      const moon = Number(player.getAttribute(MOON_ATTRIBUTE)) || 0;
      if (stepId === COND_SUN_FIRST) return sun === 0;
      if (stepId === COND_SUN_PROGRESS) return sun > 0;
      if (stepId === COND_MOON_NOT_MOVED) return moon === 0;
      // The talk itself takes these from moonChamberSteps as it starts; the answers agree with that pick.
      if (stepId === COND_MOON_FIRST) return !hasBit(player, BIT_MOON_INTRO);
      if (stepId === COND_MOON_SPOKEN) return hasBit(player, BIT_MOON_INTRO);
      if (stepId === COND_MOON_MOVED_NO_KINDLING) return false;
      if (stepId === COND_MOON_KINDLING) return moon > 0;
      if (stepId === COND_SUN_NO_ESSENCE) return !held(player, KUHU_ESSENCE_ITEM);
      if (stepId === COND_SUN_ESSENCE) return held(player, KUHU_ESSENCE_ITEM);
      if (stepId === COND_SUN_OK) return true;
      if (stepId === COND_SUN_FIRST_OK) return sun === 1;
      if (stepId === COND_SUN_DONE_STEP) return sun >= 3;
      if (stepId === COND_SUN_FAIL) return false;
      if (stepId === COND_ONE_CHAMBER) return sun >= 3 && moon < 3;
      if (stepId === COND_BOTH_CHAMBERS) return sun >= 3 && moon >= 3;
      if (stepId === COND_ITZLA_IN_COMBAT) return false;
      if (stepId === COND_ITZLA_IDLE) return true;
      if (stepId === COND_INV_FULL_BLADE) return freeSlots(player) < REWARD_SLOTS;
      if (stepId === COND_INV_SPACE_BLADE) return freeSlots(player) >= REWARD_SLOTS;
      if (stepId === COND_BLADE_LOST) return !ownsBlade(player);
      if (stepId === COND_BLADE_STORED) return ownsBlade(player);
      if (stepId === COND_NOT_ENOUGH_MONEY) return player.getInventory().getAmount(COINS_ITEM) < BLADE_PRICE;
      if (stepId === COND_ENOUGH_MONEY) return player.getInventory().getAmount(COINS_ITEM) >= BLADE_PRICE;
    }
    if (QUEEN_IDS.has(npcId)) {
      if (stepId === COND_AKD_NOT_DONE) return !questComplete(player, "a_kingdom_divided");
      if (stepId === COND_AKD_DONE) return questComplete(player, "a_kingdom_divided");
    }
    return null;
  }

  /** The chosen condition branch; side effects only (the branch answer lives in answerCondition). */
  function handleCondition(event) {
    const { player, npcId, stepId } = event;
    if (isEmissaryTempleNpc(npcId) && stepId === COND_GOOD_PHRASE) setStage(player, STAGE_BASEMENT);
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (MESSAGE_ITEMS.has(stepId)) event.box = { items: [MESSAGE_ITEMS.get(stepId)] };
    switch (stepId) {
      case ACTION_MEETING_OPENS:
        if (!SERVIUS_IDS.has(npcId)) return;
        cameraBeat(player, [1681, 3161, 560], [1670, 3157, 559], 60);
        return;
      case ACTION_MEETING_ENDS:
        if (!SERVIUS_IDS.has(npcId)) return;
        setStage(player, STAGE_TASKED);
        player.moveTo(new Location(PALACE_TILE.x, PALACE_TILE.y, PALACE_TILE.z));
        return;
      case ACTION_SERMON_PRISONER:
        if (!isEmissaryTempleNpc(npcId) || Scenes.get(player)?.name !== SERMON_SCENE) return;
        event.wait = (resume) => bringOutPrisoner(player, resume);
        return;
      case ACTION_SERMON_ENDS:
        if (!isEmissaryTempleNpc(npcId) || Scenes.get(player)?.name !== SERMON_SCENE) return;
        event.wait = (resume) => endSermon(player, resume);
        return;
      case ACTION_CHEST_CUTSCENE:
      case ACTION_CHEST_FIGHT:
        if (npcId !== ENFORCER_ID) return;
        setStage(player, STAGE_FIGHT);
        // The fight starts after "Death." (3128 tick 647-649), not while he is still talking.
        if (stepId === ACTION_CHEST_FIGHT) spawnEnforcer(player);
        return;
      case ACTION_BACKROOM_STARTS:
        if (!isEmissaryTempleNpc(npcId) || quest.getStage(player) !== STAGE_BASEMENT) return;
        event.wait = (resume) => openBackroom(player, resume);
        return;
      case ACTION_BACKROOM_ENDS:
        if (!isEmissaryTempleNpc(npcId) || quest.getStage(player) !== STAGE_BASEMENT) return;
        event.wait = (resume) => endBackroom(player, resume);
        return;
      case ACTION_SAFEHOUSE_ENTER:
        if (!VIBIA_IDS.has(npcId)) return;
        event.box = { statement: true };
        return;
      case ACTION_SACK_GIVEN:
        if (!VIBIA_IDS.has(npcId)) return;
        if (held(player, EMPTY_SACK_ITEM)) player.getInventory().deleteNumber(EMPTY_SACK_ITEM, 1);
        setBit(player, BIT_SACK_GIVEN);
        return;
      case ACTION_INTERROGATE_ARRIVE:
        if (npcId !== JANUS_UNCONSCIOUS_ID) return;
        openInterrogationScene(player, true);
        setStage(player, STAGE_QUEEN_CAM);
        return;
      case ACTION_INTERROGATION_ENDS:
        if (npcId !== JANUS_UNCONSCIOUS_ID || Scenes.get(player)?.name !== "janus-interrogation") return;
        event.wait = (resume) => endInterrogationCutscene(player, resume);
        return;
      case ACTION_TRAVEL_CAM_TORUM:
        if (npcId !== JANUS_UNCONSCIOUS_ID && !QUEEN_IDS.has(npcId)) return;
        Scenes.end(player, false);
        setStage(player, STAGE_TRAVEL);
        event.handled = true;
        event.end = true;
        CamTorumArrival.begin(player);
        return;
      case ACTION_ATTALA_DEPART:
        if (!ATTALA_IDS.has(npcId)) return;
        setStage(player, STAGE_MARKET);
        return;
      case ACTION_BEER_GIVEN:
        if (npcId !== GALNA_ID) return;
        setStage(player, STAGE_TEUMO_BASEMENT);
        player.moveTo(new Location(TEUMO_BASEMENT_TILE.x, TEUMO_BASEMENT_TILE.y, TEUMO_BASEMENT_TILE.z));
        return;
      case ACTION_PULL_LEVER:
        setBit(player, BIT_LEVER);
        setStage(player, STAGE_LEVER);
        return;
      case ACTION_EAVESDROP_STARTS:
        if (!ATTALA_IDS.has(npcId) || quest.getStage(player) < STAGE_LEVER || quest.getStage(player) > STAGE_EAVESDROP) return;
        event.wait = (resume) => openEavesdrop(player, resume);
        return;
      case ACTION_TEUMO_ARRIVES:
        if (!ATTALA_IDS.has(npcId) || Scenes.get(player)?.name !== EAVESDROP_SCENE) return;
        event.wait = (resume) => teumoArrives(player, resume);
        return;
      case ACTION_HIDDEN_ENDS:
        if (!ATTALA_IDS.has(npcId)) return;
        event.wait = (resume) => endEavesdrop(player, resume);
        return;
      case ACTION_REPORT2_DEPART:
        if (!ATTALA_IDS.has(npcId) && !SERVIUS_IDS.has(npcId)) return;
        setStage(player, STAGE_REPORT2);
        player.moveTo(new Location(NEYPOTZLI_TILE.x, NEYPOTZLI_TILE.y, NEYPOTZLI_TILE.z));
        setStage(player, STAGE_NEYPOTZLI_ENTRY);
        return;
      case ACTION_FRAGMENT_GIVEN:
        if (!EYATLALLI_IDS.has(npcId)) return;
        if (!give(player, KEYSTONE_FRAGMENT_ITEM, "Eyatlalli holds out the fragment, but you have no room for it.")) return;
        if (quest.getStage(player) < STAGE_NEYPOTZLI) setStage(player, STAGE_NEYPOTZLI);
        return;
      case ACTION_TWINS_ENDS:
        if (npcId !== ENNIUS_BOSS_ID) return;
        cameraBeat(player, [1371, 9520, 490], [1357, 9513, 390], 50);
        setStage(player, STAGE_TWINS_FIGHT);
        fadedStep(player, () => enterTwinsArena(player), 2);
        return;
      case ACTION_TWINS_DEFEATED:
        if (!ATTALA_IDS.has(npcId)) return;
        event.box = { statement: true, holdTicks: 4 }; // the stage is set as the last of the pair dies
        return;
      case ACTION_ATTALA_DEPARTS:
        if (!ATTALA_IDS.has(npcId)) return;
        // 3128 ticks 2067-2071: the box holds while the screen goes dark, and they are gone when it clears.
        event.box = { statement: true, holdTicks: 4 };
        fadedStep(player, () => setStage(player, STAGE_ATTALA_DONE), 3);
        return;
      case ACTION_DESCEND:
        if (!QUEEN_IDS.has(npcId)) return;
        descend(player);
        return;
      case ACTION_DOORS_OPEN:
        if (npcId !== ITZLA_QUEST_ID) return;
        cameraBeat(player, [1318, 9492, 460], [1305, 9498, 459], 80);
        setStage(player, STAGE_DOORS);
        player.moveTo(new Location(METZLI_PLAYER_TILE.x, METZLI_PLAYER_TILE.y, METZLI_PLAYER_TILE.z));
        setStage(player, STAGE_METZLI);
        spawnMetzli(player);
        play(player, ITZLA_QUEST_ID, "crypt-assault-confronting-metzli");
        return;
      case ACTION_COMPLETE:
        if (npcId !== ITZLA_QUEST_ID) return;
        player.getPacketSender().sendCameraReset();
        completeQuest(player);
        return;
      default:
        return;
    }
  }

  // The Arkan blade and the antique lamp each need a slot, so neither is dropped or skipped.
  const REWARD_SLOTS = 2;

  function completeQuest(player) {
    if (quest.isComplete(player)) return;
    if (freeSlots(player) < REWARD_SLOTS) {
      setBit(player, BIT_BLADE_PENDING);
      return;
    }
    setBit(player, BIT_BLADE_PENDING, false);
    setStage(player, STAGE_FINALE);
    quest.complete(player);
  }

  // ==========================================================================
  // Login
  // ==========================================================================

  /** Like a logout, a death before the corridor south of the lift would leave stage 54 for good. */
  function handlePlayerDeath({ player }) {
    if (player && quest.getStage(player) === STAGE_LOWER_CRYPT) setStage(player, STAGE_CAVERN);
  }

  function handleLogin({ player }) {
    if (quest.getStage(player) === 0 && questComplete(player, "the_heart_of_darkness")) {
      player.getPacketSender().sendVarbit(SERVIUS_DOWNSTAIRS_VARBIT, 1);
    }
    markSermonLogin(player);
    leaveLostFight(player);
    // Saves from before the offer had its own stage: outside the basement at 25, the player had left the group.
    if (quest.getStage(player) === STAGE_QUEEN_CAM && !inInterrogationZone(player)) setStage(player, STAGE_TRAVEL);
    // Stage 54 only ends in the corridor south of the lift; a logout before it opens the chambers (Ours, see header).
    if (quest.getStage(player) === STAGE_LOWER_CRYPT) setStage(player, STAGE_CAVERN);
    // A logout inside the descent's fade leaves the player at its landing, on the lower floor. Only a player
    // caught in the assault area was mid-fade; one saved at stage 53 elsewhere (the chamber) stays put.
    const at = player.getLocation();
    if (quest.getStage(player) === STAGE_DESCEND && at.getZ() === 2 && at.getX() >= 1300 && at.getX() <= 1343 && at.getY() >= 9340 && at.getY() <= 9385) {
      player.moveTo(new Location(DESCENT_LANDING_TILE.x, DESCENT_LANDING_TILE.y, DESCENT_LANDING_TILE.z));
      setStage(player, STAGE_LOWER_CRYPT);
    }
    ensureQuestNpcs(player);
    ensureSafehouseDoorState(player);
    ensureSafehouseLoot(player);
    ensureSafehouseTopObjects(player);
    syncNeypotzliCheckpoint(player);
    syncQuestVarbits(player);
    // Out of the hall the assault waits for them at the entrance.
    if (quest.getStage(player) >= STAGE_WAVES && quest.getStage(player) < STAGE_DESCEND && inCryptHall(player)) resumeAssault(player);
    if (quest.getStage(player) === STAGE_METZLI && inMetzliChamber(player)) beginMetzliFight(player);
    if (quest.getStage(player) === STAGE_QUEEN_CAM && inInterrogationZone(player)) resumeInterrogation(player);
    if (quest.getStage(player) === STAGE_TRAVEL && inInterrogationZone(player)) handleInterrogationZoneEnter({ player });
    refreshQuestList(player);
  }

  function clearTrackedNpcs(player) {
    const tracked = trackedNpcs.get(player);
    if (!tracked) return;
    for (const npc of tracked.values()) {
      if (npc?.isRegistered?.()) api.removeNpc(npc);
    }
    trackedNpcs.delete(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    cancelMoonKindlingPrompt(player);
    // A logout in the middle of the interrogation stays in the basement, where the login plays it again.
    if (heardInterrogation.has(player) || !inInterrogationZone(player)) leaveInterrogation(player);
    Scenes.end(player, true);
    stopTemplePatrol(player);
    clearSafehouseTopObjects(player);
    clearSafehouseLoot(player);
    clearTeumoBarrels(player);
    clearTrackedNpcs(player);
    // A login in the hall, or the entrance, starts the crypt's wave again (resumeAssault).
    // Their own NPCs only: this runs at every logout, whoever leaves.
    const world = api.getWorld();
    removeCultists(world?.getNpcsOwnedBy?.(player) ?? world?.getNpcs?.(), (owner) => owner === player);
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Servius asked for my help when the Twilight Emissaries</str>",
        "<str>took Prince Itzla, and Queen Zyanyi had me infiltrate</str>",
        "<str>the cult. I followed them through Civitas, Cam Torum,</str>",
        "<str>Neypotzli and the Crypt of Tonali, and Metzli fell at</str>",
        "<str>Mokhaiotl. Itzla gave me the Arkan blade.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage === 0) {
      return [
        "I can start this quest by talking to <col=800000>Servius, Teokan of Ralos</col>",
        "in the <col=800000>Sunrise Palace</col>.",
        "",
        "I need 66 Thieving, 52 Runecraft and 52 Fletching, and to",
        "have completed The Heart of Darkness, Twilight's Promise,",
        "Children of the Sun and Perilous Moons.",
      ];
    }
    const lines = [];
    if (stage < STAGE_TASKED) {
      lines.push("<col=800000>Queen Zyanyi</col> wants to speak with me. <col=800000>Servius</col> is waiting on the");
      lines.push("ground floor of the <col=800000>Sunrise Palace</col> to take me to her.");
    } else if (stage < STAGE_REPORTED) {
      lines.push("I have agreed to infiltrate the <col=800000>Twilight Emissaries</col>");
      lines.push("for Queen Zyanyi and find out what they are doing with Itzla.");
      if (stage >= STAGE_SERMON) lines.push("I watched Metzli present Itzla at the Twilight Temple.");
      if (stage >= STAGE_BASEMENT) lines.push("I gave the passphrase and entered the temple basement.");
      if (stage >= STAGE_BACKROOM) lines.push("I found a key under the pillows of the bed.");
      if (stage >= STAGE_BACKROOM) lines.push("I found a canvas piece in the drawers.");
      if (stage >= STAGE_SCROLL) lines.push("I opened the hidden chest behind the painting.");
      if (stage >= STAGE_ENFORCER) lines.push("I defeated the Emissary Enforcer and have the scroll to report.");
    } else if (stage === STAGE_REPORTED) {
      lines.push("I have read the Emissary scroll. I should tell <col=800000>Queen Zyanyi</col>");
      lines.push("what it says, on the top floor of the <col=800000>Sunrise Palace</col>.");
    } else if (stage < STAGE_CAM_TORUM) {
      lines.push("The scroll reveals the cult is using a safe house by the western bank.");
      lines.push("Captain Vibia is waiting there to help me capture Forebearer Janus.");
      if (stage >= STAGE_HOUSE_OPEN) lines.push("The house is secured and Vibia is inside.");
      if (stage >= STAGE_TRAP) lines.push("The trap is ready, we are waiting for Janus to return.");
      if (stage >= STAGE_JANUS) lines.push("Janus is captured. Next stop: Cam Torum.");
      if (stage === STAGE_QUEEN_CAM) lines.push("<col=800000>Queen Zyanyi</col> is in the basement of the safe house.");
      if (stage >= STAGE_TRAVEL) lines.push("<col=800000>Queen Zyanyi</col> and her guard are at the gate of Cam Torum.");
    } else if (stage < STAGE_NEYPOTZLI) {
      lines.push("I am in <col=800000>Cam Torum</col> hunting the cult's dwarven contact.");
      lines.push("Attala is helping with the investigation.");
      if (stage >= STAGE_MARKET) lines.push("Attala suspects Highseer Vandra's advisor, Teumo.");
      if (stage >= STAGE_TEUMO) lines.push("We are searching Teumo's house for clues.");
      if (stage >= STAGE_TEUMO_BASEMENT) lines.push("I befriended Galna and can search Teumo's basement.");
      if (stage >= STAGE_PUZZLE) lines.push("The basement puzzle is solved; the cult wants a Neypotzli keystone.");
      if (stage >= STAGE_REPORT2) lines.push("I should go to Neypotzli and stop the Tullus twins.");
    } else if (stage < STAGE_CRYPT) {
      lines.push("In <col=800000>Neypotzli</col> the Tullus twins are after the keystone.");
      if (stage >= STAGE_NEYPOTZLI) lines.push("Eyatlalli gave me a keystone fragment to track them.");
      if (stage >= STAGE_TWINS) lines.push("The twins escaped, but I defeated Lucius and Chimalli.");
      if (stage === STAGE_TWINS) lines.push("I should speak with <col=800000>Attala</col> in the keystone chamber.");
      if (stage === STAGE_ATTALA_DONE) lines.push("I should report to <col=800000>Servius</col> in <col=800000>Tal Teklan</col>.");
    } else if (stage < STAGE_CAVERN) {
      lines.push("The <col=800000>Crypt of Tonali</col> is under attack by the cult.");
      if (stage >= STAGE_WAVES) lines.push("I am holding the crypt against the cultists.");
      if (stage >= STAGE_ENNIUS_DEAD) lines.push("Ennius is dead; Itzla and I are descending into the caverns.");
    } else if (stage < STAGE_METZLI) {
      lines.push("Itzla and I are solving the sun and moon chambers of the Tonali cavern.");
      lines.push("Sun chamber: " + ((Number(player.getAttribute(SUN_ATTRIBUTE)) || 0) >= 3 ? "done" : "not done") + ".");
      lines.push("Moon chamber: " + ((Number(player.getAttribute(MOON_ATTRIBUTE)) || 0) >= 3 ? "done" : "not done") + ".");
    } else {
      lines.push("Itzla and I are hunting Metzli through the Ruins of Mokhaiotl.");
      if (stage === STAGE_ARCHIVE) lines.push("Metzli is injured. I should follow her into the <col=800000>entrance</col> at the end of the ruins.");
      if (stage >= STAGE_EXPLORE) lines.push("The archive is empty; Furia killed Metzli. I should explore the ruins.");
      if (stage >= STAGE_EXPLORE_DONE) lines.push("I have explored the ruins. I should return to the crypt.");
    }
    return lines;
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.THIEVING, 55000);
    skills.addExperiences(Skill.RUNECRAFTING, 25000);
    skills.addExperiences(Skill.FLETCHING, 25000);
    player.getInventory().adds(ANTIQUE_LAMP_ITEM, 1);
  }

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(SUN_ATTRIBUTE);
  api.persistAttribute(MOON_ATTRIBUTE);
  api.persistAttribute(BARRELS_ATTRIBUTE);
  api.persistAttribute(SUN_ITZLA_ATTRIBUTE, -1);
  api.persistAttribute(SUN_ORDER_ATTRIBUTE, 0);
  api.persistAttribute(MOON_ORDER_ATTRIBUTE, 2);
  api.persistAttribute(TEMPLE_CHEST_SOLVED_ATTRIBUTE, 0);
  api.persistAttribute(WAVE_ATTRIBUTE, 1);
  api.persistAttribute(NEYPOTZLI_CHECKPOINT_ATTRIBUTE, 0);
  api.persistAttribute(LIFT_ACTIVATED_ATTRIBUTE, 0);
  api.persistAttribute(SAFEHOUSE_ATTRIBUTE);
  api.persistAttribute(TEUMO_INTRO_ATTRIBUTE);
  api.persistAttribute(POST_ATTALA_ATTRIBUTE);
  api.persistAttribute(JESSAMINE_MET_ATTRIBUTE, false);

  quest = registerQuest(api, {
    key: "the_final_dawn",
    name: "The Final Dawn",
    varpId: VARP_FINAL_DAWN,
    varbitId: STAGE_VARBIT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 3,
    xpRewards: [
      { skillId: Skill.THIEVING.getIndex(), amount: 55000, label: "Thieving" },
      { skillId: Skill.FLETCHING.getIndex(), amount: 25000, label: "Fletching" },
      { skillId: Skill.RUNECRAFTING.getIndex(), amount: 25000, label: "Runecrafting" },
    ],
    rewardItemId: ARKAN_BLADE_ITEM,
    rewardItemLabel: "The Arkan Blade",
    otherRewards: ["Access to Mokhaiotl", "55,000 Combat XP Lamp"],
    rewardOrder: ["item", "other", "xp"], // rsprox 232/3128 tick 4531; leagues-vi rsprox 237/1162 tick 10655 shows the same
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcInteraction("Servius, Teokan of Ralos", { "Talk-to": talkServius });
  api.onNpcInteraction("Queen Zyanyi Arkan", { "Talk-to": talkQueen });
  api.onNpcInteraction("Prince Itzla Arkan", { "Talk-to": talkItzla });
  api.onNpcInteraction("Attala", { "Talk-to": talkAttala });
  api.onNpcInteraction("Galna", { "Talk-to": talkGalna });
  api.onNpcInteraction("Captain Vibia", { "Talk-to": talkVibia });
  api.onNpcDialogueVariant(selectEmissaryVariant);
  api.onNpcDialogueVariant(selectJessamineVariant);
  // Perilous Moons' selector runs first; it yields while this one-time greeting is due.
  api.onCustomEvent("final-dawn:jessamine-outstanding", (request) => {
    if (request?.player && quest.isComplete(request.player)
      && request.player.getAttribute(JESSAMINE_MET_ATTRIBUTE) !== true) {
      request.outstanding = true;
    }
  });
  api.onNpcInteraction("Eyatlalli", { "Talk-to": talkEyatlalli });
  api.onNpcInteraction("Highlord Katlo", { "Talk-to": talkKatlo });
  api.onNpcInteraction("Forebearer Janus", { "Talk-to": talkJanus, Search: searchJanus });
  api.onNpcInteraction("Furia Tullus", { "Talk-to": talkFuria });
  api.onNpcInteraction("Emissary Ascended", { "Talk-to": talkEmissary });
  api.onNpcInteraction("Dog", { Pet: petDog });
  api.onItemOnNpc(handleItemOnNpc, { noted: false });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(handleItemOnItem, { noted: false });
  api.onItemAction("Keystone fragment", { Locate: handleLocateKeystone, Touch: handleLocateKeystone });
  api.onItemAction("Ancient roots", { Fletch: handleFletchAncientRoots });
  api.onItemAction("Potatoes(3)", { Empty: emptyPotatoSack });
  api.onItemAction("Sandy coin purse", { Empty: emptyCoinPurse });
  api.onItemAction("Coin purse", { Open: emptyCoinPurse, Empty: emptyCoinPurse });
  api.onItemAction("Emissary scroll", { Read: readEmissaryScroll });
  api.onItemAction("Stone tablet", { Read: readMokhaiotlTablet });
  api.onObjectInteraction(handleObject);
  api.onObjectInteraction(handleGlowingSymbol);
  const CamTorumArrival = require("../finaldawn/CamTorumArrival.TheFinalDawn")(api, {
    Scenes, play, setStage, stages: { arrived: STAGE_ARRIVED, met: STAGE_CAM_TORUM },
  });
  const InnerDoor = require("../finaldawn/InnerDoor.TheFinalDawn")(api, {
    Scenes, inside: inSafehouseZone, ready: innerDoorReady, opened: openInnerDoor, talk: (player) => talkVibiaInside(player, true),
  });
  const JanusTrap = require("../finaldawn/JanusTrap.TheFinalDawn")(api, {
    Scenes, vibiaIds: VIBIA_IDS, ready: trapReady, caught: catchJanus, back: (player) => handleSafehouseZoneEnter({ player }),
  });
  const Assault = require("../finaldawn/Assault.TheFinalDawn")(api, {
    Scenes, play, talkId: QUEEN_TALK_ID, stage: (player) => quest.getStage(player), setStage, inHall: inCryptHall,
    stages: { attack: STAGE_WAVES_WON, twins: STAGE_TWINS_LEFT, left: STAGE_WAVES_END }, dismiss: dismissCryptAllies, fight: spawnEnnius,
  });
  const Archive = require("../finaldawn/Archive.TheFinalDawn")(api, {
    Scenes, play, talkId: ITZLA_QUEST_ID, ready: (player) => quest.getStage(player) === STAGE_ARCHIVE, explore: (player) => setStage(player, STAGE_EXPLORE),
  });
  Cultists.attach(api);
  require("../finaldawn/Ennius.TheFinalDawn")(api);
  api.onNpcDeath(handleNpcDeath);
  Enforcer.attach(api);
  api.onCanEquip(keepRobesOn);
  api.onCanUnequip(keepRobesOnWhenRemoving);
  // The twins' fight (Lucius and Chimalli) keys on their ids alone, so it lives in its own file.
  require("../finaldawn/Twins.TheFinalDawn")(api);
  api.onPlayerLogin(handleLogin);
  api.onPlayerDeath(handlePlayerDeath);
  api.onPlayerLogout(handleLogout);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleHook);
  api.onCustomEvent("npc-dialogue:condition", handleCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("final-dawn:metzli-defeated", handleMetzliDefeated);
  api.onZoneEnter({ ...METZLI_CHAMBER, levels: [METZLI_CHAMBER.z] }, handleMetzliChamberEnter);
  attachMetzliFight(api);
  api.onCustomEvent("perilous-moons:transport", handlePerilousTransport);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  for (const key of [...STRANGE_TILE_LINKS.keys(), ...CRYPT_STRANGE_TILE_LINKS.keys()]) {
    const [x, y, z] = key.split(",").map(Number);
    api.onZoneEnter({ minX: x, maxX: x, minY: y, maxY: y, levels: [z] }, handleStrangeTileStep);
  }
  api.onZoneEnter(SERMON_ZONE, handleSermonZoneEnter);
  api.onZoneEnter(CAVERN_TRIGGER_ZONE, handleCavernArrival);
  api.onZoneEnter(SAFEHOUSE_ZONE, handleSafehouseZoneEnter);
  api.onZoneEnter(INTERROGATION_ZONE, handleInterrogationZoneEnter);
  api.onZoneExit(INTERROGATION_ZONE, ({ player }) => leaveInterrogation(player));
  api.onZoneExit(SAFEHOUSE_ZONE, ({ player }) => clearSafehouseLoot(player));
  api.onZoneEnter(TEUMO_BASEMENT_ZONE, handleTeumoBasementEnter);
  api.onZoneExit(TEUMO_BASEMENT_ZONE, handleTeumoBasementExit);
  api.onCustomEvent("ladders:climb", advanceSafehouseStairs);
  api.onCustomEvent("destroy-item:destroyed", replaceDestroyedPurse);
  api.onCustomEvent("ladders:climb", claimTempleStairs);
};
