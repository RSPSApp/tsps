/**
 * Death on the Isle: RSProx 1695 (ticks 5884-7030), OSRS Wiki transcript/walkthrough,
 * and the cache's doti varbits and multi-NPCs. Evidence: docs/p2p-varlamore-group-2-parity.md.
 * The butler holds both containers with their slots/metadata; private accusation/stage actors
 * and the nonlethal fight recover their earned checkpoints on login.
 */

const createTalks = require("../deathontheisle/Talk.DeathOnTheIsle");
const { asRecorded } = require("../deathontheisle/Lines.DeathOnTheIsle");

module.exports = function registerDeathOnTheIsleQuest(api) {
  const {
    Area,
    Boundary,
    Equipment,
    CombatMethod,
    CombatType,
    Item,
    Animation,
    GameObject,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    Skill,
    DialogueChainBuilder,
    NpcDialogue,
    OptionDialogue,
  } = api.core;
  const { refreshQuestList, registerQuest, startTranscript, questStartMessage } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { shutRemoteSupplies } = require("../../interface/RemoteSupplies");
  const { createQuestScenes, holdSceneClicks } = require('../QuestScenes');
  const { staying, aboard } = require('../../world/Landing');
  const ObstacleRunner = require('../../skills/agility/ObstacleRunner.Agility');
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, ownHold: true });
  ObstacleRunner.init(api);
  const GEAR_ATTRIBUTE = 'death-on-the-isle:held-gear';
  const VILLA_GEAR_ATTRIBUTE = 'death-on-the-isle:villa-gear';
  const FINAL_FIGHT_ATTRIBUTE = 'death-on-the-isle:final-fight';
  const STAGE_VERSION_ATTRIBUTE = 'death-on-the-isle:stage-version';

  const PAGE = "Death on the Isle";
  const START_HOOK = "quest:death-on-the-isle:start";
  const Talk = createTalks(api, PAGE);

  // ==========================================================================
  // Ids (all from the generated cache identifiers unless noted)
  // ==========================================================================

  const PATZI = NpcIdentifiers.PATZI; // 13818, outside the villa
  const PATZI_PICKPOCKET = NpcIdentifiers.PATZI_2; // 13819
  const ADALA = NpcIdentifiers.ADALA; // 13820, masked inside
  const ADALA_NOMASK = NpcIdentifiers.ADALA_3; // 13822, outside
  const ADALA_PICKPOCKET = NpcIdentifiers.ADALA_4; // 13823, masked pickpocket
  const ADALA_BOSS = NpcIdentifiers.ADALA_5; // 13824, level 49
  const CONSTANTINIUS = NpcIdentifiers.CONSTANTINIUS; // 13825
  const CONSTANTINIUS_PICKPOCKET = NpcIdentifiers.CONSTANTINIUS_2; // 13826
  const COZYAC = NpcIdentifiers.COZYAC; // 13827
  const COZYAC_PICKPOCKET = NpcIdentifiers.COZYAC_2; // 13828
  const XOCOTLA = NpcIdentifiers.XOCOTLA; // 13829
  const XOCOTLA_PICKPOCKET = NpcIdentifiers.XOCOTLA_2; // 13830
  const PAVO = NpcIdentifiers.PAVO; // 13831
  const PAVO_PICKPOCKET = NpcIdentifiers.PAVO_2; // 13832
  const HEAD_BUTLER = NpcIdentifiers.HEAD_BUTLER; // 13833
  const STRADIUS = NpcIdentifiers.STRADIUS; // 13834
  const HUTZA = NpcIdentifiers.HUTZA; // 13835
  const HUTZA_2 = NpcIdentifiers.HUTZA_2; // 13836, interrupts the interrogation door
  const COSTUMER = NpcIdentifiers.COSTUMER; // 13837
  const NAIATLI = NpcIdentifiers.NAIATLI; // 13838
  const CLODIUS = NpcIdentifiers.CLODIUS; // 13839
  const WANDERING_GUARD = NpcIdentifiers.WANDERING_GUARD; // 13840
  const VILLA_GUARD = NpcIdentifiers.VILLA_GUARD; // 13871
  const LIVIUS_BODY = NpcIdentifiers.MAN_41; // 13872, "Man" Check-on
  const LIVIUS_NAMED = NpcIdentifiers.COL_00FFFF_LIVIUS_COL; // 13873, "Livius" Inspect

  const QUEST_NPC_IDS = new Set([
    PATZI, PATZI_PICKPOCKET, ADALA, ADALA_NOMASK, ADALA_PICKPOCKET, ADALA_BOSS,
    CONSTANTINIUS, CONSTANTINIUS_PICKPOCKET, COZYAC, COZYAC_PICKPOCKET,
    XOCOTLA, XOCOTLA_PICKPOCKET, PAVO, PAVO_PICKPOCKET, HEAD_BUTLER,
    STRADIUS, HUTZA, HUTZA_2, COSTUMER, NAIATLI, CLODIUS, WANDERING_GUARD,
    VILLA_GUARD, LIVIUS_BODY, LIVIUS_NAMED,
  ]);
  const GUEST_IDS = new Set([
    CONSTANTINIUS, CONSTANTINIUS_PICKPOCKET, COZYAC, COZYAC_PICKPOCKET,
    XOCOTLA, XOCOTLA_PICKPOCKET, PAVO, PAVO_PICKPOCKET,
  ]);
  const HEAD_BUTLER_IDS = new Set([HEAD_BUTLER]);

  // Cache items: the wardrobe gives the stolen uniform (29916/29918, capture
  // 1695); entering the villa wears its own pieces (29914/29915).
  const UNIFORM_TOP_VILLA = ItemIdentifiers.BUTLERS_UNIFORM; // 29914
  const UNIFORM_BOTTOM_VILLA = ItemIdentifiers.BUTLERS_UNIFORM_2; // 29915
  const UNIFORM_TOP = ItemIdentifiers.BUTLERS_UNIFORM_3; // 29916
  const UNIFORM_BOTTOM = ItemIdentifiers.BUTLERS_UNIFORM_5; // 29918
  const UNIFORM_TOPS = new Set([UNIFORM_TOP_VILLA, UNIFORM_TOP]);
  const UNIFORM_BOTTOMS = new Set([UNIFORM_BOTTOM_VILLA, UNIFORM_BOTTOM]);
  const UNIFORM_ITEMS = new Set([...UNIFORM_TOPS, ...UNIFORM_BOTTOMS]);
  const TRAY = ItemIdentifiers.BUTLERS_TRAY; // 29912, post-quest reward
  const VILLA_TRAY = ItemIdentifiers.BUTLERS_TRAY_3; // 30156, worn inside the party
  const MASKS = [
    ItemIdentifiers.RAM_MASK, // 29929
    ItemIdentifiers.WOLF_MASK_4, // 29930
    ItemIdentifiers.BIRD_MASK, // 29931
    ItemIdentifiers.JAGUAR_MASK, // 29932
    ItemIdentifiers.SNAKE_MASK, // 29933
  ];
  const CASE_FILE = ItemIdentifiers.CASE_FILE; // 29922
  const CHEST_KEY = ItemIdentifiers.CHEST_KEY_10; // 29923
  const DRINKING_FLASK = ItemIdentifiers.DRINKING_FLASK; // 29925
  const THREATENING_NOTE = ItemIdentifiers.THREATENING_NOTE; // 29926
  const SHIPPING_CONTRACT = ItemIdentifiers.SHIPPING_CONTRACT; // 29927
  const WINE_LABELS = ItemIdentifiers.WINE_LABELS; // 29928
  const COSTUME_NEEDLE = ItemIdentifiers.COSTUME_NEEDLE; // 29920
  const PROP_SWORD = ItemIdentifiers.PROP_SWORD_3; // 29911
  const ICON = ItemIdentifiers.ICON_5; // 29897, Icon (Aldarin)
  const WATER_RUNE = ItemIdentifiers.WATER_RUNE; // 555
  const EVIDENCE_ITEMS = [WINE_LABELS, THREATENING_NOTE, DRINKING_FLASK, SHIPPING_CONTRACT];

  const HOUSE_WINDOW = ObjectIdentifiers.HOUSE_WINDOW; // 54701
  const ANTIQUE_WINE = ObjectIdentifiers.ANTIQUE_WINE; // 54704, Investigate at stage>=18
  const JUG = ObjectIdentifiers.JUG; // 54708, clue1
  const BROKEN_POTTERY = ObjectIdentifiers.BROKEN_POTTERY; // 54709, clue2
  const WINE_STORAGE = ObjectIdentifiers.WINE_STORAGE; // 54710, clue3
  const SMALL_BOX = ObjectIdentifiers.SMALL_BOX; // 54711, clue4
  const BROKEN_STOOL = ObjectIdentifiers.BROKEN_STOOL_3; // 54712, clue5
  const CELLAR_STAIR_EXIT_VILLA = ObjectIdentifiers.STAIRS_289; // 54716
  const CELLAR_STAIR_EXIT_BACKSTAGE = ObjectIdentifiers.STAIRS_290; // 54717
  const COSTUME_RACK = ObjectIdentifiers.COSTUME_RACK; // 54718, Search
  const LOOSE_ROCKS_FIRST = ObjectIdentifiers.LOOSE_ROCKS_2; // 54720
  const LOOSE_ROCKS_SECOND = ObjectIdentifiers.LOOSE_ROCKS_3; // 54721
  const LOOSE_ROCKS_DOWN = ObjectIdentifiers.LOOSE_ROCKS_4; // 54722
  const WARDROBE_UNIFORM = ObjectIdentifiers.WARDROBE_59; // 54723, Take-uniform
  const WARDROBE_UNIFORM_TAKE = ObjectIdentifiers.WARDROBE_60; // 54724
  const BOOKSHELF_CLOSED = ObjectIdentifiers.BOOKSHELF_397; // 54726, Search
  const BOOKSHELF_OPEN = ObjectIdentifiers.BOOKSHELF_398; // 54727, Search
  const BOOKSHELF_PASSAGE = ObjectIdentifiers.BOOKSHELF_PASSAGE; // 54728, Enter
  // The generated identifiers omit the cache's changing-bookshelf multi-locs.
  const CHANGING_BOOKSHELF_BASE = 54735; // stage varbit 11210: bookshelf, then the post-quest passage
  const CHANGING_BOOKSHELF_IN = 54734; // clue varbit 11250: searchable closed/open bookshelf
  // The cache places the same multi-loc on both sides of the cellar wall (loc 54735 at
  // 1458,9331 rot 2 and 1461,9331 rot 0). Replacing only one left the other wall's
  // bookshelf with the map's optionless during-quest child.
  const CHANGING_BOOKSHELVES = [
    { tile: new Location(1458, 9331, 0), face: 2 },
    { tile: new Location(1461, 9331, 0), face: 0 },
  ];
  const CRATE_POISON = ObjectIdentifiers.CRATE_341; // 54731, Search
  const BACKSTAGE_ENTRANCE = ObjectIdentifiers.BACKSTAGE_ENTRANCE; // 54715, Enter
  const FANCY_CHEST = ObjectIdentifiers.FANCY_CHEST; // 54736, Open
  const FOUNTAIN = ObjectIdentifiers.FOUNTAIN_22; // 54738, plain
  const FOUNTAIN_SEARCH = ObjectIdentifiers.FOUNTAIN_23; // 54739, Search
  const ENTRYWAY = ObjectIdentifiers.ENTRYWAY; // 54707, guest entryway Pass-through
  const INTERROGATION_DOOR = ObjectIdentifiers.DOOR_748; // 54706, Open
  const CELLAR_ENTRANCE = ObjectIdentifiers.CELLAR_ENTRANCE; // 55047, Enter
  const VILLA_STAIRCASE_UP = ObjectIdentifiers.STAIRCASE_241; // 54713, Climb-up (1442,2931 and 1442,2935)
  const STATUE_INACTIVE = ObjectIdentifiers.STATUE_273; // 54553, Activate
  const QUEST_LOC_IDS = new Set([
    HOUSE_WINDOW, ANTIQUE_WINE, JUG, BROKEN_POTTERY, WINE_STORAGE, SMALL_BOX, BROKEN_STOOL, CELLAR_STAIR_EXIT_VILLA, CELLAR_STAIR_EXIT_BACKSTAGE,
    COSTUME_RACK, LOOSE_ROCKS_FIRST, LOOSE_ROCKS_SECOND, LOOSE_ROCKS_DOWN, WARDROBE_UNIFORM, WARDROBE_UNIFORM_TAKE, BOOKSHELF_CLOSED, BOOKSHELF_OPEN,
    BOOKSHELF_PASSAGE, CRATE_POISON, BACKSTAGE_ENTRANCE, FANCY_CHEST, FOUNTAIN, FOUNTAIN_SEARCH, ENTRYWAY, INTERROGATION_DOOR, CELLAR_ENTRANCE,
    VILLA_STAIRCASE_UP, STATUE_INACTIVE,
  ]);

  // ==========================================================================
  // Varbits / stages
  // ==========================================================================

  const STAGE_VARBIT = 11210; // doti
  // holding_inventory_location: 5 while the Head Butler holds the player's things (1106 t6102-7067, 1695 t6039-7019).
  const VARBIT_HOLDING_INVENTORY = 14283;
  const HELD_BY_BUTLER = 5;
  const VARBIT_FINAL_FIGHT = 11258; // doti_final_fight, varp 4402 bits 25-27
  const VARBIT_MET_XOCOTLA = 11211;
  const VARBIT_MET_COZYAC = 11212;
  const VARBIT_MET_PAVO = 11213;
  const VARBIT_MET_CONSTANTINIUS = 11214;
  const VARBIT_PICKPOCKET_XOCOTLA = 11215;
  const VARBIT_PICKPOCKET_COZYAC = 11216;
  const VARBIT_PICKPOCKET_PAVO = 11217;
  const VARBIT_CLUE1 = 11218;
  const VARBIT_CLUE2 = 11219;
  const VARBIT_CLUE3 = 11220;
  const VARBIT_CLUE4 = 11221;
  const VARBIT_CLUE5 = 11222;
  const VARBIT_BODYCHECK = 11223;
  const VARBIT_INVESTIGATED_XOCOTLA = 11224;
  const VARBIT_INVESTIGATED_COZYAC = 11225;
  const VARBIT_INVESTIGATED_PAVO = 11226;
  const VARBIT_INVESTIGATED_CONSTANTINIUS = 11227;
  const VARBIT_PICKPOCKET_ADALA = 11228;
  const VARBIT_ADALA_FIGHT_OUTCOME = 11229;
  const VARBIT_INITIAL_CONVERSATION = 11230;
  const VARBIT_MASK_ASSIGNMENT = 11231;
  const VARBIT_GIVEN_ITEMS = 11233;
  const VARBIT_INVESTIGATED_PATZI = 11234;
  const VARBIT_INVESTIGATED_FLASK = 11235;
  const VARBIT_INVESTIGATED_LABELS = 11236;
  const VARBIT_INVESTIGATED_LETTER = 11237;
  const VARBIT_INVESTIGATED_CONTRACT = 11238;
  const VARBIT_ACCUSED_COZYAC = 11239;
  const VARBIT_ACCUSED_CONSTANTINIUS = 11240;
  const VARBIT_ACCUSED_XOCOTLA = 11241;
  const VARBIT_ACCUSED_PAVO = 11242;
  const VARBIT_QUESTIONED_COZYAC = 11243;
  const VARBIT_QUESTIONED_CONSTANTINIUS = 11244;
  const VARBIT_QUESTIONED_XOCOTLA = 11245;
  const VARBIT_QUESTIONED_PAVO = 11246;
  const VARBIT_QUESTIONED_PATZI = 11247;
  const VARBIT_ACCUSED_PATZI = 11248;
  const VARBIT_BACKSTAGE_INTRO = 11249;
  const VARBIT_BOOKSHELF_CLUE = 11250;
  const VARBIT_POISON_CLUE = 11251;
  const VARBIT_CLOTHING_CLUE = 11252;
  const VARBIT_ACTORS_CHAT = 11253;
  const VARBIT_BOOKSHELF_CHAT = 11254;
  const VARBIT_POISON_CHAT = 11255;
  const VARBIT_CLOTHING_CHAT = 11256;
  const VARBIT_FINAL_ACCUSATION_INTRO = 11257;
  const VARBIT_ALDARIN_PENDANT = 11178; // pendant_of_ates_aldarin_found, drives the statue
  const VARBIT_ATES_PIECE_HUNT = 11232; // ates_piece_hunt, transforms the placed 54740 fountain

  const STAGE_STARTED = 2;
  const STAGE_WINDOW = 6;
  const STAGE_UNIFORM = 6;
  const STAGE_ADALA_INSIDE = 8;
  const STAGE_UNIFORM_WORN = 10;
  const STAGE_ENTERED = 14;
  const STAGE_PATZI_INSIDE = 15;
  const STAGE_MET_GUESTS = 15;
  const STAGE_WINE_REQUEST = 16;
  const STAGE_WINE_INVESTIGATED = 18;
  const STAGE_BODY_FOUND = 19;
  const STAGE_ARRESTED = 20;
  const STAGE_INTERROGATED = 21;
  const STAGE_CELLAR_DONE = 22;
  const STAGE_REPORTED = 24;
  const STAGE_PICKPOCKET = 26;
  const STAGE_EVIDENCE = 27;
  const STAGE_ACCUSATIONS = 28;
  const STAGE_ADALA_BEATEN = 32;
  const STAGE_ADALA_GONE = 33;
  const STAGE_ACCUSATION_DONE = 34;
  const STAGE_THEATRE = 36;
  const STAGE_THEATRE_GUARDS = 36;
  const STAGE_COSTUMER_MET = 38;
  const STAGE_BACKSTAGE_DONE = 40;
  const STAGE_NAIATLI_ACCUSED = 40;
  const STAGE_ON_STAGE = 42;
  const STAGE_STRUCK = 45;
  const STAGE_CASE_CLOSED = 49;
  const STAGE_COMPLETE = 50;

  const QUEST_KEYS = { the_fremennik_isles: "the_fremennik_isles" };

  // ==========================================================================
  // Tiles from RSProx 1695 (Villa Lucens/Aldarin)
  // ==========================================================================

  const HEAD_BUTLER_TILE = new Location(1426, 2919, 0);
  /** Where Naiatli stands after each step of the play, and Clodius waits (f56c6e47712843e9a9e87cd26aec2db0 t2494-2573, 38f9b57f0467402589c594a3266f8584 the same). */
  const NAIATLI_MARKS = [[1465, 2932], [1470, 2936], [1470, 2936], [1472, 2931]];
  const CLODIUS_TILE = [1473, 2937];

  const WINDOW_OUTSIDE = new Location(1401, 2966, 0);
  const WINDOW_INSIDE = new Location(1401, 2967, 0);
  const INSIDE_PARTY = new Location(1434, 2934, 0);
  const ROOM_OUTSIDE = new Location(1438, 2940, 0);
  const ROOM_INSIDE = new Location(1438, 2938, 0);
  const TOP_FLOOR = new Location(1444, 2935, 2);
  // Capture 1695: the cellar instance lands at 13781,673; clue locs 55380/55383 and
  // stair 54716 share the same translation, giving 1445,9337 in the main world.
  // Capture 1106 lands both cellar visits on 1446,9338 (instances B and D, from the clue
  // locs and 55379); 1695's instances resolve to the same tile.
  const CELLAR_INSIDE = new Location(1446, 9338, 0);
  // Stairs 54716 land on 1450,2938, the tile the cellar entrance was entered from (1106
  // tick 6383; 1695 tick 6366 at 11514,906 before walking south).
  const CELLAR_STAIR_OUT = new Location(1450, 2938, 0);
  const BACKSTAGE_INSIDE = new Location(1468, 9328, 0); // 1106 tick 6780, 1695 the same tile
  // Stairs 54717 land on 1478,2928 in both captures (1106 tick 6849, 1695 tick 6905), and the
  // player walks south from there. That tile is inside the backstage entrance's footprint in this
  // server's collision map, so the landing is 1478,2926, the next tile of the captured path.
  const THEATRE_OUTSIDE = new Location(1478, 2926, 0);
  const STAGE_LANDING = new Location(1470, 2931, 0);
  // The cliff-path rocks (cache: 54720 at 1469,2918, 54721 at 1470,2918, 54722 at 1474,2923).
  // 1106 ticks 6753/6761: exact moves 1468,2918 -> 1471,2918 facing east and 1474,2922 ->
  // 1474,2924 facing south, seq 4435, sound 2454 (3 then 2 loops). The way back is mirrored.
  const ROCKS_SEQ = 4435;
  const ROCKS_SOUND = 2454;
  const VILLA_CELLAR_FROM_PASSAGE = new Location(1457, 9331, 0); // west of the 1458 shelf
  const THEATRE_CELLAR_FROM_PASSAGE = new Location(1462, 9331, 0); // east of the 1461 shelf
  const GUEST_ENTRYWAY_TILE = new Location(1426, 2933, 0); // guarded during the party
  const FINAL_VILLA = new Location(1444, 2934, 0);
  const BOSS_TILE = new Location(1446, 2933, 2);
  const THEATRE_ENTRYWAY_X = 1454; // the second 54707 placement (1454,2934), guarded by the east Villa Guard
  const STAGE_TILE = new Location(1472, 2929, 0); // 1106 tick 6889, 1695 the same tile

  // ==========================================================================
  // Captured presentation (RSProx 1106; 1695 agrees)
  // ==========================================================================

  const WINDOW_MESSAGE = "It's a tight fit, but you manage to squeeze through the boards covering the window.";
  const WINDOW_SEQ = 828; // tick 6009, the move one tick later
  const WINDOW_SOUND = 9527;
  const WINDOW_XP = 1; // each way (rsprox.net 1695 t5944 and t5961, f56c6e47712843e9a9e87cd26aec2db0 the same)
  const WARDROBE_SOUND = 9529; // rsprox.net 1695 t5950
  const PICKPOCKET_SEQ = 881; // ticks 6474-6498: seq, sound and 10 Thieving XP per quest pickpocket
  const PICKPOCKET_SOUND = 2581;
  const PICKPOCKET_XP = 10;
  // The wine scene (tick 6212): the player's seq, the antique wine's loc anim and a map anim on its
  // tile, the shatter sound two ticks on, and the broken glass box three ticks on.
  const WINE_PLAYER_SEQ = 11591;
  const WINE_LOC_ANIM = 11590;
  const WINE_MAP_ANIM = 2952;
  const WINE_SOUND = 2589;
  const WINE_LOC = { tile: new Location(1439, 9314, 0), shape: 11, rotation: 0 };
  const BROKEN_GLASS = ItemIdentifiers.BROKEN_GLASS_2; // 1469
  const BOX_DELAY_WINE = 3;
  // The theatre exchanges: the player's swing, the target's block, and Naiatli's fall (ticks 6903-6940).
  const STAGE_SWING_SEQ = 390;
  // F1652-2009/B4497-4861 upstairs. F2494-2607/B5380-5497 on stage.
  const MUSIC_ACCUSATION = 810, MUSIC_STAGE = 242;
  const STAGE_BLOCK_SEQ = 425;
  const STAGE_FALL_SEQ = 9101;
  const STAGE_SWING_SOUND = 2500;
  const STAGE_HIT_SOUND = 513;
  const STAGE_FALL_SOUND = 512;
  // What each blow leaves on the bar, of 30: Naiatli 24, 10 and 2 (F2533, F2570, F2591; B5425, B5467, B5492), Clodius 5 (F2558, B5453).
  const STAGE_BAR = 30;
  const FINAL_STRIKE = 5, BRAVO = 6;
  const FINAL_STRIKE_ACTION = "SWcdkt";
  // The cast runs: Naiatli to her next mark, Clodius in at "Aha, villain!" and back off (B5432-5476). He goes the whole way in
  // whether or not he is struck, and a tick later faces 1474,2887 (rsprox.net 1695 t6976-6979; F2555-2558 and B5450-5453 strike him on the last step).
  const NAIATLI_RUNS = [[], [[1466, 2932], [1470, 2936]], [], [[1470, 2932], [1471, 2932], [1472, 2931]]];
  const CLODIUS_IN = [[1473, 2938], [1470, 2938], [1469, 2937]], CLODIUS_FACE = [1474, 2887];
  const CLODIUS_OFF = [[1470, 2938], [1473, 2938], CLODIUS_TILE];
  // The Adala fight: she has 60 HP and stops on her last hit point (1106 ends on 1, 1695's
  // overkill on 0); the onlookers take their op-less forms (tick 6639) and call out.
  const ADALA_YIELD_HP = 1;
  const SPECTATOR_FORMS = new Map([
    [PATZI, 13844], [CONSTANTINIUS, 13845], [COZYAC, 13846], [XOCOTLA, 13847],
    [PAVO, 13848], [STRADIUS, 13849], [HUTZA, 13850],
  ]);
  /** Where everyone stands upstairs (rsprox.net 1695 t6547), and where those who step back do. */
  const UPSTAIRS = new Map([
    [PATZI, [1446, 2934]], [ADALA, [1446, 2933]], [CONSTANTINIUS, [1446, 2931]], [COZYAC, [1442, 2929]],
    [XOCOTLA, [1444, 2928]], [PAVO, [1442, 2931]], [STRADIUS, [1442, 2933]], [HUTZA, [1442, 2935]],
  ]);
  const SPECTATOR_STEPS = new Map([[HUTZA, [1443, 2936]], [PAVO, [1441, 2931]], [COZYAC, [1442, 2930]], [XOCOTLA, [1444, 2929]]]);
  const YIELD_TICKS = 3;
  const BAR_FADE_AFTER_TICKS = 3;
  const SPECTATOR_LINES = [
    "What a show! Live entertainment is just the best.", "That was brutal!", "I felt that one from here!",
    "We might need to get some ice ready!", "Tetamo!", "Oh gosh...", "Ooh! That's going to hurt!",
    "Who do you think is going to win?", "Should we stop this? Or is it too entertaining?", "That's going to sting!",
  ];
  /** 9 calls over the 14 hits of 1106's fight; who calls out and when is not fixed. */
  const SPECTATOR_CHANCE = 0.6;
  /** A mesbox shown through a fade has no continue until the fade in (script 1508, then 229). */
  const FADE_BOX_HOLD = 4;

  /** The transcript's branches for a fight lost and won. */
  const FIGHT_ENDS = new Set(["wziBMm", "JPt8VE"]);
  const FIGHT_WON = 2;
  const FIGHT_LOST = 3;

  // ==========================================================================
  // Persisted flags
  // ==========================================================================

  const FLAG_BITS = {
    initial: VARBIT_INITIAL_CONVERSATION,
    "met.const": VARBIT_MET_CONSTANTINIUS,
    "met.cozyac": VARBIT_MET_COZYAC,
    "met.pavo": VARBIT_MET_PAVO,
    "met.xocotla": VARBIT_MET_XOCOTLA,
    "investigated.const": VARBIT_INVESTIGATED_CONSTANTINIUS,
    "investigated.cozyac": VARBIT_INVESTIGATED_COZYAC,
    "investigated.pavo": VARBIT_INVESTIGATED_PAVO,
    "investigated.xocotla": VARBIT_INVESTIGATED_XOCOTLA,
    "investigated.patzi": VARBIT_INVESTIGATED_PATZI,
    "questioned.const": VARBIT_QUESTIONED_CONSTANTINIUS,
    "questioned.cozyac": VARBIT_QUESTIONED_COZYAC,
    "questioned.pavo": VARBIT_QUESTIONED_PAVO,
    "questioned.xocotla": VARBIT_QUESTIONED_XOCOTLA,
    "questioned.patzi": VARBIT_QUESTIONED_PATZI,
    "accused.const": VARBIT_ACCUSED_CONSTANTINIUS,
    "accused.cozyac": VARBIT_ACCUSED_COZYAC,
    "accused.pavo": VARBIT_ACCUSED_PAVO,
    "accused.xocotla": VARBIT_ACCUSED_XOCOTLA,
    "accused.patzi": VARBIT_ACCUSED_PATZI,
    "pickpocket.const": null,
    "pickpocket.cozyac": VARBIT_PICKPOCKET_COZYAC,
    "pickpocket.pavo": VARBIT_PICKPOCKET_PAVO,
    "pickpocket.xocotla": VARBIT_PICKPOCKET_XOCOTLA,
    "pickpocket.adala": VARBIT_PICKPOCKET_ADALA,
    "inspected.flask": VARBIT_INVESTIGATED_FLASK,
    "inspected.labels": VARBIT_INVESTIGATED_LABELS,
    "inspected.letter": VARBIT_INVESTIGATED_LETTER,
    "inspected.contract": VARBIT_INVESTIGATED_CONTRACT,
    "clue.jug": VARBIT_CLUE1,
    "clue.pottery": VARBIT_CLUE2,
    "clue.storage": VARBIT_CLUE3,
    "clue.box": VARBIT_CLUE4,
    "clue.stool": VARBIT_CLUE5,
    body: VARBIT_BODYCHECK,
    "backstage.bookshelf": VARBIT_BOOKSHELF_CLUE,
    "backstage.poison": VARBIT_POISON_CLUE,
    "backstage.clothing": VARBIT_CLOTHING_CLUE,
    "chat.actors": VARBIT_ACTORS_CHAT,
    "chat.bookshelf": VARBIT_BOOKSHELF_CHAT,
    "chat.poison": VARBIT_POISON_CHAT,
    "chat.clothing": VARBIT_CLOTHING_CHAT,
    given: VARBIT_GIVEN_ITEMS,
    "backstage.intro": VARBIT_BACKSTAGE_INTRO,
    "accusation.intro": VARBIT_FINAL_ACCUSATION_INTRO,
  };
  const FLAG_NAMES = Object.keys(FLAG_BITS);
  const NON_BIT_FLAGS = [
    "fight.active",
    "fight.won",
    "fight.lost",
    "on.stage",
    "clodius.done",
    "chest.opened",
    "icon.found",
    "statue.activated",
    "statue.migrated",
    "wine",
  ];

  function flagKey(name) {
    return `quest.death_on_the_isle.${name}`;
  }

  function hasFlag(player, name) {
    return player.getAttribute(flagKey(name)) === true;
  }

  function setFlag(player, name, on = true) {
    player.setAttribute(flagKey(name), on === true);
    const varbit = FLAG_BITS[name];
    if (on && varbit !== undefined && varbit !== null) {
      player.getPacketSender().sendVarbit(varbit, 1);
    }
  }

  function statueActivated(player) {
    if (!hasFlag(player, "statue.migrated")) {
      // Old saves only recorded finding the icon; an absent icon was consumed at the statue.
      if (hasFlag(player, "icon.found") && !hasItem(player, ICON)
          && !player.getBanks().some(bank => bank?.getAmount(ICON) > 0)) setFlag(player, "statue.activated");
      setFlag(player, "statue.migrated");
    }
    return hasFlag(player, "statue.activated");
  }

  function maskAssignment(player) {
    const value = Number(player.getAttribute(flagKey("mask")));
    return Number.isInteger(value) && value >= 1 && value <= MASKS.length ? value : 1;
  }

  function setMaskAssignment(player, value) {
    player.setAttribute(flagKey("mask"), value | 0);
    player.getPacketSender().sendVarbit(VARBIT_MASK_ASSIGNMENT, value | 0);
  }

  function fightOutcome(player) {
    const value = Number(player.getAttribute(flagKey("fight.outcome")));
    return Number.isInteger(value) ? value : 0;
  }

  function setFightOutcome(player, value) {
    player.setAttribute(flagKey("fight.outcome"), value | 0);
    player.getPacketSender().sendVarbit(VARBIT_ADALA_FIGHT_OUTCOME, value === FIGHT_WON ? 1 : 0);
  }

  // ==========================================================================
  // Small helpers
  // ==========================================================================

  let quest;

  function stageOf(player) {
    return quest.getStage(player);
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    return (
      skills.getMaxLevel(Skill.THIEVING) >= 34 &&
      skills.getMaxLevel(Skill.AGILITY) >= 32 &&
      questComplete(player, "children_of_the_sun")
    );
  }

  function hasFollower(player) {
    const world = api.getWorld?.();
    if (!world?.getNpcs) return false;
    for (const npc of world.getNpcs()) {
      if (npc?.isPet?.() === true && npc.getOwner?.() === player) return true;
    }
    return false;
  }

  function hasItem(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function addItem(player, itemId, amount = 1) {
    player.getInventory().adds(itemId, amount);
  }

  function removeItems(player, itemId, amount = 1) {
    const have = player.getInventory().getAmount(itemId);
    if (have > 0) player.getInventory().deleteNumber(itemId, Math.min(have, amount));
  }

  function hasAnyUniform(player) {
    for (const id of UNIFORM_ITEMS) {
      if (player.getInventory().getAmount(id) > 0) return true;
    }
    return false;
  }

  function wearingUniform(player) {
    const equipment = player.getEquipment();
    const top = equipment.get(Equipment.BODY_SLOT)?.getId?.();
    const bottom = equipment.get(Equipment.LEG_SLOT)?.getId?.();
    return UNIFORM_TOPS.has(top) && UNIFORM_BOTTOMS.has(bottom);
  }

  function allMet(player) {
    return (
      hasFlag(player, "met.const") &&
      hasFlag(player, "met.cozyac") &&
      hasFlag(player, "met.pavo") &&
      hasFlag(player, "met.xocotla")
    );
  }

  function allQuestioned(player) {
    return (
      hasFlag(player, "questioned.const") &&
      hasFlag(player, "questioned.cozyac") &&
      hasFlag(player, "questioned.pavo") &&
      hasFlag(player, "questioned.xocotla")
    );
  }

  function allClues(player) {
    return (
      hasFlag(player, "clue.jug") &&
      hasFlag(player, "clue.pottery") &&
      hasFlag(player, "clue.storage") &&
      hasFlag(player, "clue.box") &&
      hasFlag(player, "clue.stool") &&
      hasFlag(player, "body")
    );
  }

  function allBackstage(player) {
    return (
      hasFlag(player, "backstage.bookshelf") &&
      hasFlag(player, "backstage.poison") &&
      hasFlag(player, "backstage.clothing")
    );
  }

  function allEvidence(player) {
    return (
      hasFlag(player, "pickpocket.adala") &&
      hasFlag(player, "pickpocket.cozyac") &&
      hasFlag(player, "pickpocket.pavo") &&
      hasFlag(player, "pickpocket.xocotla") &&
      hasFlag(player, "inspected.labels") &&
      hasFlag(player, "inspected.letter") &&
      hasFlag(player, "inspected.flask") &&
      hasFlag(player, "inspected.contract")
    );
  }

  /** The hand-in transcript consumes these from the inventory, not the bank. */
  function holdsEvidence(player) {
    return EVIDENCE_ITEMS.every(id => hasItem(player, id));
  }

  /** The quest's own talk: it has an owner, and ends with the player's stay where it began. */
  function playVariant(player, npcId, variant, select) {
    player.getMovementQueue().reset();
    const onStage = npcId === NAIATLI || npcId === CLODIUS;
    return Talk.play(player, npcId, variant, select, null, onStage ? () => stageOf(player) >= STAGE_CASE_CLOSED || admitted(player) : null);
  }

  function ownGear(player) { return !!player.getAttribute(GEAR_ATTRIBUTE); }
  function sendHeld(player) { player.getPacketSender().sendVarbit(VARBIT_HOLDING_INVENTORY, ownGear(player) ? HELD_BY_BUTLER : 0); }

  /** Save both containers, including slots and item metadata, before swapping the held gear. */
  function swapGear(player, outgoing, incoming, defaults) {
    const inventory = player.getInventory(), equipment = player.getEquipment();
    const save = container => container.getItems().map(item => [item.getId(), item.getAmount(), Item.cloneMeta(item.meta)]);
    const saved = player.getAttribute(incoming) ?? defaults;
    if (!saved) return false;
    player.setAttribute(outgoing, { inventory: save(inventory), equipment: save(equipment) });
    inventory.setItems(saved.inventory.map(([id, amount, meta]) => new Item(id, amount, meta)));
    equipment.setItems(saved.equipment.map(([id, amount, meta]) => new Item(id, amount, meta)));
    player.setAttribute(incoming, null);
    inventory.refreshItems(); equipment.refreshItems();
    sendHeld(player);
    return true;
  }

  /**
   * Every scene change in this quest is a fade (captures 1106 and 1695 send no camera packets):
   * fade out at T, the scene change at T+3 and the fade in at T+4 when a dialogue continue starts
   * it (1106: villa entry 6099 → 6102/6103, arrest 6237 → 6240/6241, the stage 6886 → 6889/6890).
   * A loc click handles a tick later, so its fades change at T+2 and fade in at T+3
   * (`LOC_FADE_TICKS`: cellar stairs 6381 → 6383/6384, backstage 6778 → 6780/6781).
   */
  const DIALOGUE_FADE_TICKS = 3;
  const LOC_FADE_TICKS = 2;

  /** The fade each player is in, and whether they are still where it has them. */
  const fading = new WeakMap(), clearing = new WeakMap();
  const FADE_SLOT = (161 << 16) | 1, FADE_GROUP = 174;

  function fadeMove(player, move, resume, { changeTick = DIALOGUE_FADE_TICKS, eligible = null } = {}) {
    letGo(player);
    if (eligible && !eligible()) return;
    const current = player.getPacketSender().getSubInterfaceAt(FADE_SLOT);
    if (current?.groupId === FADE_GROUP && current !== clearing.get(player)) return;
    const scene = { here: Talk.here(player), owner: Talk.owner(player) ?? player.getDialogueManager().getOwner() };
    const step = (ticks, run) => Scenes.later(player, ticks, () => { if (fading.get(player) === scene && inFade(player)) run(); });
    scene.eligible = eligible;
    scene.stage = stageOf(player);
    fading.set(player, scene);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.adopt(player);
    scene.hold = player.getMovementQueue().getBlockMovementGeneration();
    scene.mount = Scenes.fade(player, true);
    // interface:opened runs synchronously. Only now do we know which mount to close.
    if (fading.get(player) !== scene) return player.getPacketSender().closeSubInterfaceMount(scene.mount);
    if (!inFade(player)) return;
    step(1, () => {
      Scenes.controls(player, true);
      scene.hold = player.getMovementQueue().getBlockMovementGeneration();
    });
    step(changeTick, () => {
      // Equipment refreshes can mount the combat tab while the stage and tile are changing.
      scene.eligible = null;
      scene.moving = true;
      const moved = move();
      scene.moving = false;
      if (fading.get(player) !== scene) return;
      if (moved === false) return letGo(player);
      scene.stage = stageOf(player);
      scene.here = Talk.here(player);
      if (inFade(player)) Talk.carried({ player });
    });
    step(changeTick + 1, () => {
      fading.delete(player);
      clearing.set(player, Scenes.fade(player, false));
      Scenes.controls(player, false);
      resume?.();
    });
  }

  function inFade(player) {
    const scene = fading.get(player);
    if (!scene) return false;
    const sender = player.getPacketSender();
    const ownBox = sender.getChatboxGroupId() < 0 || (scene.owner && sender.getChatboxOwner() === scene.owner);
    // Mounting the overlay can itself emit interface:opened before fade() returns.
    const ours = !scene.mount || sender.getSubInterfaceAt(FADE_SLOT) === scene.mount;
    if (ours && (!scene.eligible || scene.eligible()) && scene.stage === stageOf(player) && scene.here() && ownBox && !Talk.covered(player)) return true;
    letGo(player);
    return false;
  }

  function coverFade({ player }) {
    const scene = fading.get(player);
    if (scene?.mount && !scene.moving) inFade(player);
  }

  /** The player was taken out of a fade, or something else opened over it: nothing more of it comes. */
  function letGo(player) {
    const scene = fading.get(player);
    if (!scene) return;
    fading.delete(player);
    const protectedByTravel = !Talk.settled(player) && player.isUntargetable();
    const sender = player.getPacketSender();
    const replaced = sender.getSubInterfaceAt(FADE_SLOT) !== scene.mount;
    if (scene.mount) sender.closeSubInterfaceMount(scene.mount);
    if (scene.owner) Talk.cancel(player, scene.owner);
    // A second cutscene has adopted the controls as well as the screen.
    const queue = player.getMovementQueue();
    if (replaced && queue.isMovementBlocked() && queue.getBlockMovementGeneration() !== scene.hold) return;
    Scenes.controls(player, false);
    // A death or a teleport keeps its own hold on them.
    if (protectedByTravel) player.setUntargetable(true);
  }

  /** A transcript step played as a fade: the conversation waits for the fade in, as live's does. */
  function fadeStep(event, move, options) {
    event.handled = true;
    event.wait = resume => fadeMove(event.player, move, resume, options);
  }

  function unequip(player, itemId) {
    const equipment = player.getEquipment();
    const slot = equipment.getItems().findIndex(item => item?.getId?.() === itemId);
    if (slot < 0) return;
    equipment.setItem(slot, new Item(-1, 0));
    equipment.refreshItems();
  }

  /** A variant sliced from its first top-level menu (wiki jump "above" tails). */
  function selectFromMenu(steps) {
    if (!Array.isArray(steps)) return steps;
    const index = steps.findIndex((step) => step?.type === "choice");
    return index === -1 ? steps : steps.slice(index);
  }

  function maybeClueStage(player) {
    if (stageOf(player) >= STAGE_INTERROGATED && allClues(player) && stageOf(player) < STAGE_CELLAR_DONE) {
      quest.setStage(player, STAGE_CELLAR_DONE);
    }
  }

  function syncVarbits(player) {
    const sender = player.getPacketSender();
    for (const [name, varbit] of Object.entries(FLAG_BITS)) {
      if (varbit) sender.sendVarbit(varbit, hasFlag(player, name) ? 1 : 0);
    }
    // Other content holds a player's things on the same varbit: at login each sends only its own hold.
    if (ownGear(player)) sendHeld(player);
    sender.sendVarbit(VARBIT_MASK_ASSIGNMENT, maskAssignment(player));
    sender.sendVarbit(VARBIT_FINAL_FIGHT, Number(player.getAttribute(FINAL_FIGHT_ATTRIBUTE)) || 0);
    if (quest.isComplete(player)) {
      sender.sendVarbit(VARBIT_ALDARIN_PENDANT, statueActivated(player) ? 1 : 0);
      sender.sendVarbit(
        VARBIT_ATES_PIECE_HUNT,
        hasFlag(player, "icon.found") ? 2 : hasFlag(player, "chest.opened") ? 1 : 0
      );
    }
  }

  // ==========================================================================
  // Per-player quest NPC spawns
  // ==========================================================================

  const trackedNpcs = new WeakMap();
  const changingBookshelfByPlayer = new WeakMap();

  function spawnTracked(player, key, definition) {
    const tracked = trackedNpcs.get(player) ?? new Map();
    trackedNpcs.set(player, tracked);
    if (tracked.get(key)) return tracked.get(key);
    const npc = api.spawnNpc({
      id: definition.id,
      x: definition.tile.getX(),
      y: definition.tile.getY(),
      z: definition.tile.getZ(),
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) {
      npc.__skipDefaultRespawn = true;
      if (definition.face) npc.setPositionToFace(definition.face);
      Scenes.get(player)?.area?.add(npc);
      tracked.set(key, npc);
    }
    return npc;
  }

  function removeTracked(player, key) {
    const tracked = trackedNpcs.get(player);
    const npc = tracked?.get(key);
    if (npc) {
      api.removeNpc(npc);
      tracked.delete(key);
    }
  }

  // The world's multi-NPCs handle visibility; only the stage's actors are private.
  function desiredSpawns(player) {
    if (!Scenes.get(player) || stageOf(player) < STAGE_ON_STAGE || stageOf(player) >= STAGE_CASE_CLOSED) return [];
    const step = fightStep(player), [x, y] = NAIATLI_MARKS[step];
    const [clodiusX, clodiusY] = step === 2 && finalFight(player) < 3 ? CLODIUS_IN.at(-1) : CLODIUS_TILE;
    return [
      { key: "naiatli", id: NAIATLI, tile: new Location(x, y, 0), face: new Location(x - 1, y, 0) },
      { key: "clodius", id: CLODIUS, tile: new Location(clodiusX, clodiusY, 0), face: new Location(clodiusX, clodiusY - 1, 0) },
    ];
  }

  function syncSpawns(player) {
    if (!player) return;
    const tracked = trackedNpcs.get(player) ?? new Map();
    trackedNpcs.set(player, tracked);
    const wanted = new Map(desiredSpawns(player).map((spawn) => [spawn.key, spawn]));
    for (const [key, npc] of tracked) {
      if (!wanted.has(key)) {
        api.removeNpc(npc);
        tracked.delete(key);
      }
    }
    for (const [key, spawn] of wanted) {
      const npc = tracked.get(key);
      if (npc?.isRegistered() && npc.getId() === spawn.id && npc.getArea() === Scenes.get(player)?.area) continue;
      if (npc) { api.removeNpc(npc); tracked.delete(key); }
      spawnTracked(player, key, spawn);
    }
    syncChangingBookshelf(player);
  }

  /** The map's changing bookshelf has no options during the quest; this player's copies are searchable. */
  function syncChangingBookshelf(player) {
    const stage = stageOf(player);
    const tracked = changingBookshelfByPlayer.get(player) ?? new Map();
    changingBookshelfByPlayer.set(player, tracked);
    const searchable = stage >= STAGE_THEATRE_GUARDS && stage < STAGE_NAIATLI_ACCUSED;
    for (const { tile, face } of CHANGING_BOOKSHELVES) {
      const key = `${tile.getX()},${tile.getY()},${tile.getZ()}`;
      const existing = tracked.get(key);
      const wantedId = searchable ? CHANGING_BOOKSHELF_IN : CHANGING_BOOKSHELF_BASE;
      if (existing?.getId() === wantedId) continue;
      if (existing) ObjectManager.deregister(existing, true);
      // Outside the backstage clue only revert a copy this plugin made; the map object
      // itself already resolves to its stage child (including the post-quest passage).
      if (!searchable && !existing) continue;
      const object = new GameObject(wantedId, tile.clone(), 10, face, null).setOwner(player);
      ObjectManager.register(object, true);
      tracked.set(key, object);
    }
  }

  function clearChangingBookshelf(player) {
    const tracked = changingBookshelfByPlayer.get(player);
    if (!tracked) return;
    for (const object of tracked.values()) ObjectManager.deregister(object, true);
    changingBookshelfByPlayer.delete(player);
  }

  function removeAllSpawns(player) {
    const tracked = trackedNpcs.get(player);
    if (!tracked) return;
    for (const npc of tracked.values()) api.removeNpc(npc);
    trackedNpcs.delete(player);
  }

  const OWNER_CULL_IDS = new Set([PATZI, PATZI_PICKPOCKET, HEAD_BUTLER]);

  function cullLeakedSpawns(player) {
    const world = api.getWorld?.();
    const username = player.getUsername?.();
    if (!world?.getNpcs || !username) return;
    for (const npc of [...world.getNpcs()]) {
      if (npc?.isOwnerOnly?.() !== true) continue;
      if (!OWNER_CULL_IDS.has(npc.getId?.())) continue;
      const owner = npc.getOwner?.();
      if (owner === player || owner?.getUsername?.() !== username) continue;
      api.removeNpc(npc);
    }
  }

  function handleStageChanged(event) {
    if (event?.key !== "death_on_the_isle" || !event.player) return;
    syncSpawns(event.player);
  }

  // ==========================================================================
  // Transcript variant selection
  // ==========================================================================

  const UNIFORM_TALK_WITH = "getting-a-uniform-talking-to-adala-or-patzi-with-a-uniform";

  function selectPatziVariant(player, npcId) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) return "post-quest-dialogue-talking-to-patzi";
    if (stage < STAGE_STARTED) return npcId === PATZI ? "starting-the-quest" : null;
    if (stage < STAGE_ADALA_INSIDE) {
      return hasAnyUniform(player) || wearingUniform(player) ? UNIFORM_TALK_WITH : "getting-a-uniform-talking-to-patzi-without-a-uniform";
    }
    if (stage < STAGE_ENTERED) return "getting-a-uniform-talking-to-patzi-after-adala-is-gone";
    if (stage < STAGE_WINE_REQUEST) {
      if (stage < STAGE_PATZI_INSIDE) return "inside-villa-lucens-talking-to-patzi";
      return allMet(player)
        ? "inside-villa-lucens-talking-to-patzi-after-talking-to-everyone-else"
        : "inside-villa-lucens-talking-to-patzi-talking-to-patzi-again";
    }
    if (stage < STAGE_INTERROGATED) return "inside-villa-lucens-talking-to-patzi-again";
    if (stage < STAGE_ACCUSATIONS) return "the-investigation-talking-to-adala-or-patzi";
    if (stage < STAGE_ADALA_GONE) return "the-accusation-adala-and-patzi";
    return null;
  }

  function selectAdalaVariant(player) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) return null;
    if (stage < STAGE_ADALA_INSIDE) {
      return hasAnyUniform(player) || wearingUniform(player) ? UNIFORM_TALK_WITH : "getting-a-uniform-talking-to-adala-without-a-uniform";
    }
    if (stage >= STAGE_INTERROGATED && stage < STAGE_ACCUSATIONS) {
      return "the-investigation-talking-to-adala-or-patzi";
    }
    if (stage >= STAGE_ACCUSATIONS && stage < STAGE_ADALA_GONE) {
      return "the-accusation-adala-and-patzi";
    }
    return null;
  }

  const GUEST_INFO = new Map([
    [CONSTANTINIUS, {
      key: "const",
      intro: "inside-villa-lucens-talking-to-constantinius",
      repeat: "inside-villa-lucens-talking-to-constantinius-talking-to-constantinius-again",
      investigate: "the-investigation-talking-to-constantinius",
      accuse: "the-accusation-constantinius",
      accused: "the-accusation-talking-to-constantinius-afterwards",
      post: "post-quest-dialogue-talking-to-constantinius",
    }],
    [COZYAC, {
      key: "cozyac",
      intro: "inside-villa-lucens-talking-to-cozyac",
      repeat: "inside-villa-lucens-talking-to-cozyac-talking-to-cozyac-again",
      investigate: "the-investigation-talking-to-cozyac",
      accuse: "the-accusation-cozyac",
      accused: "the-accusation-talking-to-cozyac-afterwards",
      post: "the-accusation-talking-to-cozyac-afterwards",
    }],
    [XOCOTLA, {
      key: "xocotla",
      intro: "inside-villa-lucens-talking-to-xocotla",
      repeat: "inside-villa-lucens-talking-to-xocotla-again",
      investigate: "the-investigation-talking-to-xocotla",
      accuse: "the-accusation-xocotla",
      accused: "the-accusation-talking-to-xocotla-afterwards",
      post: "the-accusation-talking-to-xocotla-afterwards",
    }],
    [PAVO, {
      key: "pavo",
      intro: "inside-villa-lucens-talking-to-pavo",
      repeat: "inside-villa-lucens-talking-to-pavo-again",
      investigate: "the-investigation-talking-to-pavo",
      accuse: "the-accusation-pavo",
      accused: "the-accusation-talking-to-pavo-afterwards",
      post: "the-accusation-talking-to-pavo-afterwards",
    }],
  ]);
  for (const pickpocketId of [CONSTANTINIUS_PICKPOCKET, COZYAC_PICKPOCKET, XOCOTLA_PICKPOCKET, PAVO_PICKPOCKET]) {
    const base = pickpocketId === CONSTANTINIUS_PICKPOCKET ? CONSTANTINIUS
      : pickpocketId === COZYAC_PICKPOCKET ? COZYAC
      : pickpocketId === XOCOTLA_PICKPOCKET ? XOCOTLA : PAVO;
    GUEST_INFO.set(pickpocketId, GUEST_INFO.get(base));
  }

  /** The line at which each guest counts as met, asked about Livius and questioned upstairs (rsprox.net 1695, f56c6e47712843e9a9e87cd26aec2db0 the same). */
  const GUEST_NOTES = {
    const: {
      met: "For example, I've sponsored tonight's lead actor, Livius, for some time. He's done very well for himself, and for me, though he's almost too expensive for me these days.",
      investigated: "I can only hope his understudy is capable of filling the gap that's going to be left. Livius always kept her in the shadows, though he did say that she was nearly ready for a leading role of her own...",
      questioned: "Hmm...",
    },
    cozyac: {
      investigated: "I'm an older man. I need a good early night to keep myself going. I am partial to a puzzle though, so solving this crime could keep me up all night!",
      questioned: "Hmm... An outstanding debt could be considered motive for murder...",
    },
    xocotla: {
      investigated: "I'm afraid I can't help you there. Good tip about the actors though. I'll have to visit the College of Bards next time I'm in Tempestus.",
      questioned: "Hmm... I see...",
    },
    pavo: {
      investigated: "Oh, that's a good point... In that case, I don't know...",
      questioned: "That remains to be seen...",
    },
  };

  function selectGuestVariant(player, npcId) {
    const info = GUEST_INFO.get(npcId);
    if (!info) return null;
    const stage = stageOf(player);
    if (quest.isComplete(player)) return info.post;
    if (stage >= STAGE_ACCUSATIONS && stage < STAGE_ADALA_GONE) {
      // The wiki "-again" menus are jump-only ("same as above") and would close
      // under this replay, so the full accusation menu is used until it is made.
      if (hasFlag(player, `accused.${info.key}`)) return info.accused;
      return info.accuse;
    }
    if (stage >= STAGE_INTERROGATED && stage < STAGE_EVIDENCE) return info.investigate;
    // Patzi has to be seen first inside the villa (Wiki transcript).
    if (stage === STAGE_ENTERED) return "inside-villa-lucens-attempting-to-speak-to-anyone-but-patzli";
    if (stage >= STAGE_PATZI_INSIDE && stage < STAGE_WINE_INVESTIGATED) {
      return hasFlag(player, `met.${info.key}`) ? info.repeat : info.intro;
    }
    return null;
  }

  const costumerRepeatTalk = new WeakSet();
  const COSTUMER_AGAIN_LINE = { type: "line", speaker: "Costumer", text: "Yes?", speaker_ids: [COSTUMER] };
  const COSTUMER_LEAVE_GET = "I'm going to get looking around.";
  const COSTUMER_LEAVE_KEEP = "I'm going to keep looking around.";

  /**
   * The Costumer's question menu as captured (1106 ticks 6813-6842): after a question it comes back
   * without the one just asked, and a repeat menu's exit reads "keep looking around" (the first, in
   * 1695 tick 6843, "get looking around").
   */
  function costumerMenu(notice) {
    const { player } = notice;
    if (notice.npcId !== COSTUMER || !player || quest.isComplete(player)) return;
    if (!notice.options?.some(option => option?.text === COSTUMER_LEAVE_GET)) return;
    const repeat = notice.via === "other" || costumerRepeatTalk.has(player);
    if (!repeat) return;
    notice.options = notice.options
      .filter(option => !(notice.via === "other" && option.text === notice.chosen))
      .map(option => option.text === COSTUMER_LEAVE_GET ? { ...option, text: COSTUMER_LEAVE_KEEP } : option);
  }

  function selectCostumerVariant(player) {
    if (quest.isComplete(player)) return "post-quest-dialogue-talking-to-the-costumer";
    if (stageOf(player) >= STAGE_THEATRE_GUARDS) return "the-backstage-talking-to-costumer";
    return null;
  }

  // Interrupted conversations resume from the tail of the transcript they died in.
  const ACCUSATION_AFTERMATH = "the-accusation-fighting-adala";
  const STAGE_WRAP_UP = "the-stage-attacking-naiatli-again";

  /** The steps after `stepId`, so a conversation cut short can be replayed. */
  function tailAfter(stepId) {
    return steps => {
      if (!Array.isArray(steps)) return steps;
      const index = steps.findIndex(step => step?.id === stepId);
      return index === -1 ? steps : steps.slice(index + 1);
    };
  }

  /** What everyone hears after either end of the fight, from "She may be telling the truth". */
  function afterFight(steps) {
    return Array.isArray(steps) ? steps.filter(step => !FIGHT_ENDS.has(step?.id)) : steps;
  }

  /** Only a member of this player’s upstairs scene can resume the interrupted aftermath. */
  function resumeAftermath(player, npc) {
    const scene = Scenes.get(player);
    if (scene?.name !== "doti-accusation" || !scene.actors.includes(npc)) return false;
    const stage = stageOf(player);
    if (stage < STAGE_ADALA_BEATEN || stage >= STAGE_ACCUSATION_DONE) return false;
    return playVariant(player, HUTZA, ACCUSATION_AFTERMATH, stage < STAGE_ADALA_GONE ? afterFight : tailAfter("k5CJTB"));
  }

  function selectGuardsVariant(player, npcId) {
    const stage = stageOf(player);
    const hutza = npcId === HUTZA || npcId === HUTZA_2;
    if (quest.isComplete(player)) {
      return hutza ? "post-quest-dialogue-talking-to-hutza" : "post-quest-dialogue-talking-to-stradius";
    }
    // The case was closed but the wrap-up was cut off: it still has to complete.
    if (stage >= STAGE_CASE_CLOSED) return STAGE_WRAP_UP;
    if (stage >= STAGE_ON_STAGE) {
      return performing(player)
        ? "the-stage-talking-to-hutza"
        : "the-stage-talking-to-hutza-or-stradius";
    }
    if (stage >= STAGE_BACKSTAGE_DONE) return "the-backstage-talking-to-hutza-or-stradius-after-investigating-the-backstage";
    if (stage >= STAGE_THEATRE_GUARDS) {
      return !hasFlag(player, 'backstage.intro') ? 'the-backstage-talking-to-hutza-or-stradius'
        : 'the-backstage-talking-to-hutza-or-stradius-without-investigating-the-backstage';
    }
    if (stage >= STAGE_THEATRE) {
      return "the-backstage-talking-to-hutza-or-stradius";
    }
    if (stage >= STAGE_ACCUSATIONS) {
      return hutza ? "the-accusation-talking-to-hutza" : "the-accusation-talking-to-stradius";
    }
    if (stage >= STAGE_EVIDENCE) {
      return allEvidence(player) && hasFlag(player, "given")
        ? "the-investigation-talking-to-hutza-or-stradius-after-giving-them-the-evidence"
        : "the-investigation-talking-to-hutza-or-stradius-after-pickpocketing-everyone";
    }
    if (stage >= STAGE_PICKPOCKET) {
      return allEvidence(player) && (hasFlag(player, "given") || holdsEvidence(player))
        ? "the-investigation-talking-to-hutza-or-stradius-after-pickpocketing-everyone"
        : "the-investigation-talking-to-hutza-or-stradius-without-pickpocketing-everyone";
    }
    if (stage >= STAGE_CELLAR_DONE) {
      if (allClues(player)) {
        return "the-investigation-talking-to-hutza-or-stradius-after-investigating-everything";
      }
      return "the-investigation-talking-to-hutza-or-stradius";
    }
    if (stage === STAGE_ARRESTED || stage === STAGE_BODY_FOUND) {
      return "inside-villa-lucens-talking-to-hutza-or-stradius-after-interrupting-conversation";
    }
    if (stage >= STAGE_INTERROGATED) return "the-investigation-talking-to-hutza-or-stradius";
    return null;
  }

  /** How far the play is: her first line, the trap, her second stand (Clodius beaten first) and her last. */
  function fightStep(player) {
    const stage = stageOf(player), final = finalFight(player);
    // The stage can lag the last hit. Keep later turns, but replay an unfinished opening at 42.
    const saved = Math.min(3, Number(player.getAttribute(flagKey("fight.step"))) || 0);
    if (stage < STAGE_STRUCK && saved <= 1 && final < 2) return 0;
    return Math.max(1, saved, final >= 4 ? 3 : final >= 2 ? 2 : 1);
  }

  const finalFight = (player) => Number(player.getAttribute(FINAL_FIGHT_ATTRIBUTE)) || 0;

  function selectNaiatliVariant(player) {
    const step = fightStep(player);
    // Clodius has his turn first (F2555-2558, B5450-5453).
    if (step === 2 && finalFight(player) < 3) return null;
    return ["the-stage-talking-to-naiatli", "the-stage-talking-to-naiatli-again", "the-stage-attacking-naiatli", STAGE_WRAP_UP][step];
  }

  // ==========================================================================
  // NPC Talk-to / pickpocket handling
  // ==========================================================================

  function talkPatzi(event) {
    const { player, npcId } = event;
    const variant = selectPatziVariant(player, npcId);
    if (!variant) return false;
    return playVariant(player, npcId, variant);
  }

  function talkAdala(event) {
    const { player, npcId } = event;
    if (stageOf(player) < STAGE_STARTED) {
      return startTranscript(api, player, npcId, "Adala", "standard-dialogue-before-starting-death-on-the-isle");
    }
    const variant = selectAdalaVariant(player);
    if (!variant) return false;
    return playVariant(player, npcId, variant);
  }

  function talkGuest(event) {
    const { player, npcId } = event;
    const info = GUEST_INFO.get(npcId);
    if (!info) return false;
    const variant = selectGuestVariant(player, npcId);
    if (!variant) return false;
    return playVariant(player, npcId, variant);
  }

  function talkGuards(event) {
    const { player, npcId } = event;
    const variant = selectGuardsVariant(player, npcId);
    if (!variant) return false;
    if (variant === 'the-investigation-talking-to-hutza-or-stradius-after-investigating-everything' && allClues(player)) {
      return playVariant(player, npcId, variant, steps => {
        const menu = steps.find(step => step.type === 'choice');
        const report = menu.options[0];
        const proceed = report.steps.find(step => step.type === 'choice').options[0].steps;
        return [steps[0], { ...menu, options: [{ ...report, steps: [report.steps[0], ...proceed] }, ...menu.options.slice(1)] }];
      });
    }
    if (variant === "the-investigation-talking-to-hutza-or-stradius-after-giving-them-the-evidence") {
      return playVariant(
        player,
        npcId,
        "the-investigation-talking-to-hutza-or-stradius-after-pickpocketing-everyone",
        selectFromMenu
      );
    }
    if (variant === STAGE_WRAP_UP) {
      return playVariant(player, npcId, variant, tailAfter("wdaiPu"));
    }
    return playVariant(player, npcId, variant);
  }

  // A theatre return can bypass staff entry. Forward the remaining personal slots to
  // the Butler's normal all-or-nothing claim, after any earlier hold has been returned.
  function queueVillaGear(player) {
    const villa = player.getAttribute(VILLA_GEAR_ATTRIBUTE);
    if (!villa || ownGear(player) || stageOf(player) < STAGE_CASE_CLOSED) return;
    const personal = slots => slots.map(slot => VILLA_ONLY_ITEMS.has(slot[0]) ? [-1, 0, null] : slot);
    const inventory = personal(villa.inventory), equipment = personal(villa.equipment);
    player.setAttribute(VILLA_GEAR_ATTRIBUTE, null);
    if (![...inventory, ...equipment].some(([id]) => id > 0)) return;
    player.setAttribute(GEAR_ATTRIBUTE, { inventory, equipment });
    sendHeld(player);
  }

  function talkHeadButler(event) {
    queueVillaGear(event.player);
    const { player, npcId, npc } = event;
    if (keptByButler(player)) return offerHeldGear(player, npcId);
    if (quest.isComplete(player) && !ownGear(player)) {
      return playVariant(player, npcId, "post-quest-dialogue-talking-to-the-head-butler");
    }
    // The staff-entrance Head Butler stands outside at 1426,2919; the one inside the party is at
    // 1427,2919 (1106 instance A) and the post-quest one in the kitchen.
    const own = npc?.getLocation?.().getX() === HEAD_BUTLER_TILE.getX() && npc.getLocation().getY() === HEAD_BUTLER_TILE.getY();
    if (own) {
      const stage = stageOf(player);
      if (stage >= STAGE_ENTERED) {
        return playVariant(player, npcId, "getting-inside-the-villa-talking-to-the-head-butler-again");
      }
      if (wearingUniform(player)) {
        return playVariant(
          player,
          npcId,
          "getting-inside-the-villa-talking-to-the-head-butler-with-the-butler-uniform-worn"
        );
      }
      return playVariant(
        player,
        npcId,
        "getting-inside-the-villa-talking-to-the-head-butler-without-the-butler-uniform-worn"
      );
    }
    if (stageOf(player) >= STAGE_UNIFORM_WORN) {
      return playVariant(player, npcId, "getting-inside-the-villa-exiting-via-staff-entrance");
    }
    return false;
  }

  function talkCostumer(event) {
    const { player, npcId } = event;
    const variant = selectCostumerVariant(player);
    if (!variant) return false;
    // 1106 tick 6807: a repeat talk opens with the Costumer's "Yes?" before the question menu.
    const again = !quest.isComplete(player) && stageOf(player) >= STAGE_COSTUMER_MET;
    if (again) costumerRepeatTalk.add(player);
    else costumerRepeatTalk.delete(player);
    return playVariant(player, npcId, variant, again
      ? steps => [COSTUMER_AGAIN_LINE, ...selectFromMenu(steps)]
      : null);
  }

  function admitted(player) {
    const stage = stageOf(player);
    return stage >= STAGE_ON_STAGE && stage < STAGE_CASE_CLOSED
      && hasFlag(player, "on.stage") && player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId() === PROP_SWORD;
  }

  /** Admitted and on the stage itself, not in the wings or the audience. */
  function performing(player) { return admitted(player) && PERFORMANCE.inside(player.getLocation()); }

  const castMember = (player, id) => trackedNpcs.get(player)?.get(id === NAIATLI ? "naiatli" : "clodius");

  function canPerform({ player, npc }) {
    return performing(player) && Talk.settled(player) && Scenes.get(player)?.name === "doti-stage"
      && !!npc?.isRegistered?.() && castMember(player, npc.getId()) === npc;
  }

  /** Ours: no recording tries the play without the sword or Hutza's word. */
  function notPerforming(player) {
    player.sendMessage(hasFlag(player, "on.stage") ? "You need to wield the prop sword to perform." : "You should ask Hutza to let you on stage first.");
    return false;
  }

  function talkNaiatli(event) {
    const { player, npcId } = event;
    if (!canPerform(event)) return notPerforming(player);
    if (locked.has(player)) return false;
    const variant = selectNaiatliVariant(player);
    if (!variant) return false;
    // F2591-2605 reopens on the unanswered line. The persisted attack already happened.
    const progress = finalFight(player);
    const resume = variant === STAGE_WRAP_UP && progress >= FINAL_STRIKE
      ? steps => tailAfter(FINAL_STRIKE_ACTION)(steps).slice(progress === BRAVO || fallen(player) ? 1 : 0)
      : undefined;
    return playVariant(player, npcId, variant, resume);
  }

  function attackClodius(event) {
    const { player, npcId } = event;
    if (!canPerform(event)) return notPerforming(player);
    if (locked.has(player) || fightStep(player) !== 2 || finalFight(player) >= 3) return false;
    setFlag(player, "clodius.done");
    return playVariant(player, npcId, "the-stage-attacking-clodius");
  }

  function checkMan(event) {
    const { player } = event;
    if (!hasFlag(player, "wine")) return false;
    return playVariant(player, STRADIUS, "inside-villa-lucens-investigating-the-man-on-the-floor");
  }

  function inspectLivius(event) {
    const { player } = event;
    if (stageOf(player) < STAGE_INTERROGATED) return false;
    const variant = hasFlag(player, "body")
      ? "the-investigation-inspecting-livius-again"
      : "the-investigation-inspecting-livius";
    return playVariant(player, LIVIUS_NAMED, variant);
  }

  function pickpocketAdala(event) {
    const { player, npcId } = event;
    if (stageOf(player) < STAGE_PICKPOCKET || stageOf(player) >= STAGE_EVIDENCE) return false;
    if (hasItem(player, WINE_LABELS)) {
      return playVariant(player, npcId, "the-investigation-pickpocketing-adala-again");
    }
    return playVariant(player, npcId, "the-investigation-pickpocketing-adala");
  }

  function pickpocketGuest(event) {
    const { player, npcId } = event;
    const info = GUEST_INFO.get(npcId);
    if (!info) return false;
    if (quest.isComplete(player)) {
      if (npcId !== CONSTANTINIUS_PICKPOCKET) return false;
      return playVariant(
        player,
        npcId,
        hasItem(player, CHEST_KEY)
          ? "post-quest-dialogue-pickpocketing-constantinius-pickpocketing-constantinius-while-already-having-the-key"
          : "post-quest-dialogue-pickpocketing-constantinius"
      );
    }
    const stage = stageOf(player);
    if (stage < STAGE_PICKPOCKET || stage >= STAGE_EVIDENCE) return false;
    const already = hasItem(player, { cozyac: THREATENING_NOTE, pavo: DRINKING_FLASK, xocotla: SHIPPING_CONTRACT }[info.key]);
    const variant = info.key === "const"
      ? "the-investigation-pickpocketing-constantinius"
      : already
        ? `the-investigation-pickpocketing-${info.key}-again`
        : `the-investigation-pickpocketing-${info.key}`;
    return playVariant(player, npcId, variant);
  }

  function pickpocketPatzi(event) {
    const { player, npcId } = event;
    if (stageOf(player) < STAGE_PICKPOCKET || stageOf(player) >= STAGE_EVIDENCE) return false;
    return playVariant(player, npcId, "the-investigation-pickpocketing-patzi");
  }

  function handleNpcInteraction(event) {
    const { player, npcId, clickType } = event;
    if (!player || !npcId) return;
    // Another chat opened on the way to them: it stays, and theirs waits for the next click.
    if (QUEST_NPC_IDS.has(npcId) && Talk.busy(player)) { event.handled = true; return; }
    const action = event.definition?.getActions?.()?.[clickType - 1];
    if (QUEST_NPC_IDS.has(npcId) && action === "Talk-to" && resumeAftermath(player, event.npc)) { event.handled = true; return; }
    if (GUEST_IDS.has(npcId)) {
      if (action === "Talk-to") talkGuest(event);
      else if (action === "Pickpocket") pickpocketGuest(event);
      else return;
      event.handled = true;
      return;
    }
    switch (npcId) {
      case PATZI:
      case PATZI_PICKPOCKET:
        if (action === "Talk-to") talkPatzi(event);
        else if (action === "Pickpocket") pickpocketPatzi(event);
        else return;
        break;
      case ADALA:
      case ADALA_NOMASK:
      case ADALA_PICKPOCKET:
        if (action === "Talk-to") talkAdala(event);
        else if (action === "Pickpocket") pickpocketAdala(event);
        else return;
        break;
      case HEAD_BUTLER:
        if (action !== "Talk-to") return;
        talkHeadButler(event);
        break;
      case STRADIUS:
      case HUTZA:
      case HUTZA_2:
        if (action !== "Talk-to" && action !== "Leave") return;
        talkGuards(event);
        break;
      case COSTUMER:
        if (action !== "Talk-to") return;
        talkCostumer(event);
        break;
      case NAIATLI:
        if (action !== "Talk-to" && action !== "Attack") return;
        talkNaiatli(event);
        break;
      case CLODIUS:
        if (action !== "Attack" && action !== "Talk-to") return;
        attackClodius(event);
        break;
      case LIVIUS_BODY:
        if (action !== "Check-on") return;
        checkMan(event);
        break;
      case LIVIUS_NAMED:
        if (action !== "Inspect") return;
        inspectLivius(event);
        break;
      default:
        return;
    }
    // Once one of the quest's own NPC ids is matched, the generic NpcDialogues
    // fallback must never replay an arbitrary page variant on it.
    event.handled = true;
  }

  // ==========================================================================
  // Conditions / choices / hooks / stage actions
  // ==========================================================================

  const NOT_QUESTIONED_CONDITIONS = new Set([
    "schJyj", "u6ubhU", "Mnv1nk", "QYv09w", "xhlA68", "A0FW9s",
  ]);
  const QUESTIONED_CONDITIONS = new Set([
    "bHTaru", "zZs-hy", "7bwOjA", "qqnBfK", "DlBJ9z", "AZe2y6",
  ]);

  function answerCondition(event) {
    const { player, stepId } = event;
    if (!player || !QUEST_NPC_IDS.has(event.npcId)) return null;
    switch (stepId) {
      case "wBmCn9":
        return !meetsRequirements(player);
      case "L0Lo69":
        return meetsRequirements(player);
      case "BJkOQT":
        return !hasFollower(player);
      case "2JnDDN":
        return hasFollower(player);
      case "vD-rj5":
        return !questComplete(player, QUEST_KEYS.the_fremennik_isles);
      case "Wago-m":
        return questComplete(player, QUEST_KEYS.the_fremennik_isles);
      case "0UuB8z":
      case "DuGw5u":
        return false;
      case "8P5Tr3":
        return true; // no player-owned houses exist in this repo
      case "wziBMm":
        return fightOutcome(player) === FIGHT_LOST;
      case "JPt8VE":
        return fightOutcome(player) === FIGHT_WON;
      // The Costumer's clue questions come only after that clue is found (1695 tick 6843: before
      // any clue the menu is "What can you tell me about the actors?" and "I'm going to get looking around.").
      case "7XZaiY":
      case "gG3NLs":
        return hasFlag(player, "backstage.poison");
      case "8Qe3cB":
      case "wYlPLN":
        return hasFlag(player, "backstage.clothing");
      case "4N708L":
      case "cGI66G":
        return hasFlag(player, "backstage.bookshelf");
      default:
        break;
    }
    if (NOT_QUESTIONED_CONDITIONS.has(stepId)) return !allQuestioned(player);
    if (QUESTIONED_CONDITIONS.has(stepId)) return allQuestioned(player);
    return null;
  }


  const ACCUSED_BY_NPC = new Map([
    [CONSTANTINIUS, "accused.const"],
    [CONSTANTINIUS_PICKPOCKET, "accused.const"],
    [COZYAC, "accused.cozyac"],
    [COZYAC_PICKPOCKET, "accused.cozyac"],
    [XOCOTLA, "accused.xocotla"],
    [XOCOTLA_PICKPOCKET, "accused.xocotla"],
    [PAVO, "accused.pavo"],
    [PAVO_PICKPOCKET, "accused.pavo"],
  ]);

  function handleChoice(event) {
    const { player, npcId, stepId, option } = event;
    if (!player || !event.pages?.some(page => page.page === PAGE) || Talk.endsAt(event)) return;
    if (option === "Accuse Patzi.") {
      setFlag(player, "accused.patzi");
      return;
    }
    if (option === "I am." && HEAD_BUTLER_IDS.has(npcId) && stageOf(player) >= STAGE_ENTERED) {
      enterVilla(player);
      return;
    }
    if (option === "Yes.") {
      const accusedFlag = ACCUSED_BY_NPC.get(npcId);
      if (accusedFlag) setFlag(player, accusedFlag);
    }
  }

  function handleHook(event) {
    if (event?.hook !== START_HOOK || !event.player || Talk.endsAt(event)) return;
    if (event.npcId !== PATZI && event.npcId !== PATZI_PICKPOCKET) return;
    const { player } = event;
    if (stageOf(player) !== 0 || !meetsRequirements(player)) return;
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, 1);
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, "Death on the Isle"));
  }

  /** State changes when the captured line appears, so cancelling a conversation keeps its work. */
  function handleLine(event) {
    if (!event.pages?.some(page => page.page === PAGE) || Talk.endsAt(event)) return;
    asRecorded(api, event);
    const { player, npcId } = event;
    const text = event.step?.text ?? event.step?.player ?? event.step?.npc ?? event.text;
    const at = (line, minimum, maximum, callback, when = 'before') => {
      if (text !== line) return;
      const previous = event[when];
      event[when] = () => { previous?.(); const value = stageOf(player); if (value >= minimum && value <= maximum) callback(); };
    };
    const advance = value => { if (stageOf(player) < value) quest.setStage(player, value); };
    at("Right... I guess I'm off to find a uniform then.", 2, 2, () => advance(4));
    at("I'll bet Adala went through it. You should've followed her! I think she headed somewhere along that hedgerow.", 8, 8, () => advance(10));
    at('Right, I think that covers everything. Are you ready to enter?', 10, 12, () => { if (stageOf(player) < 12) setMaskAssignment(player, 1 + Math.floor(Math.random() * MASKS.length)); advance(12); });
    at("No, no. I think you're doing more than enough right now, thank you.", 14, 14, () => { setFlag(player, 'initial'); advance(15); });
    at('Alright, one glass of wine coming right up.', 15, 15, () => { if (allMet(player)) advance(16); });
    at('Stradius...', 20, 20, () => advance(21));
    // Set for the pair as Patzi answers "Are you blaming Livius for his own murder?" (rsprox 1695 t6437; the talk opens at t6429).
    at("Of course not! I'm just ruing a missed chance to try that wine...", STAGE_INTERROGATED, STAGE_ACCUSATIONS - 1, () => setFlag(player, 'investigated.patzi'));
    at("What a convenient excuse...", STAGE_ACCUSATIONS, STAGE_ADALA_BEATEN - 1, () => setFlag(player, 'questioned.patzi'));
    at('A few cuts and scrapes... No stab wound... Poison perhaps?', STAGE_INTERROGATED, STAGE_ACCUSATIONS - 1, () => { setFlag(player, 'body'); maybeClueStage(player); });
    at('What if they hired someone to do it for them?', 22, 22, () => { if (allClues(player)) advance(24); });
    at('Hutza!', 24, 24, () => advance(26));
    if (text.startsWith('Alright, [player name], just let us know when you want everyone gathered')) at(text, 26, 26, () => advance(27));
    at("Murder! What a ridiculous assertion! I may be a thief, but I'd never kill someone!", 28, 28, () => advance(30));
    at('Go ahead.', 36, 36, () => advance(STAGE_COSTUMER_MET));
    if ([HUTZA, STRADIUS].includes(npcId)) at("Okay, I'll get to it.", 36, 38, () => setFlag(player, 'backstage.intro'));
    if (npcId === COSTUMER) {
      const flags = [
        ["I don't think so. I suppose I do get quite engrossed in my work sometimes, so it's not impossible. But I'm sure I'd have spotted someone going up the stairs...", 'chat.actors'],
        ['Ah, that was a gift from Constantinius. We were having a bit of a rat problem, so he gave us the poison to deal with them.', 'chat.poison'],
        ["Interesting...", 'chat.clothing'],
        ['This is an old villa. Apparently it once played a role in some smuggling operations a long time ago. I could see them having a few secrets to help them with that.', 'chat.bookshelf'],
      ];
      for (const [line, flag] of flags) at(line, 38, 40, () => { setFlag(player, flag); maybeBackstageStage(player); });
    }
    for (const [id, info] of GUEST_INFO) {
      if (id !== npcId) continue;
      const intro = require('../QuestRuntime').loadTranscripts(api)?.[PAGE]?.variants?.[info.intro] ?? [];
      const last = intro.filter(step => step.type === 'line').at(-1)?.text;
      const { met = last, investigated, questioned } = GUEST_NOTES[info.key];
      if (met) at(met, STAGE_ENTERED, STAGE_WINE_REQUEST, () => setFlag(player, `met.${info.key}`));
      at(investigated, STAGE_INTERROGATED, STAGE_ACCUSATIONS - 1, () => setFlag(player, `investigated.${info.key}`));
      at(questioned, STAGE_ACCUSATIONS, STAGE_ADALA_BEATEN - 1, () => setFlag(player, `questioned.${info.key}`));
    }
    at('But did you find anything that could tell us who did it?', 40, 41, () => setFlag(player, 'accusation.intro'));
    at("Well then we'll have to just speed things along a bit. I'm going out there!", 40, 41, () => { advance(42); openStage(player); });
    at('Argh! You\'re stronger than I thought... I need to regroup!', STAGE_ON_STAGE, STAGE_STRUCK - 1, () => { setFightStep(player, 1); advance(STAGE_STRUCK); });
    at('Aha, villain! This is where you fall!', STAGE_ON_STAGE, STAGE_CASE_CLOSED - 1, () => {
      advance(STAGE_STRUCK);
      setFinalFight(player, 2); setFightStep(player, 2);
      run(castMember(player, CLODIUS), CLODIUS_IN, CLODIUS_FACE);
    });
    if (text === "You're no match for me!") event.overheadTicks = 1;
    if (text === 'And so I take my leave from this mortal coil!') {
      // She falls once this is answered, and the applause comes two ticks after (F2605-2607, B5495-5497).
      event.pauseTicks = 2;
      const npc = castMember(player, NAIATLI);
      at(text, STAGE_ON_STAGE, STAGE_CASE_CLOSED - 1, () => {
        if (fallen(player) || !canPerform({ player, npc })) return;
        setFightStep(player, FALLEN);
        lockCast(player, 2);
        npc.setMobileInteraction(null); // F2605, B5495
        npc.performAnimation(new Animation(STAGE_FALL_SEQ));
        player.getPacketSender().sendSound(STAGE_FALL_SOUND, 1, 0);
      }, 'after');
    }
    if (text === 'Bravo!') at(text, STAGE_ON_STAGE, STAGE_CASE_CLOSED - 1, () => setFinalFight(player, BRAVO));
    at('You win some and you lose some I guess. All the best, [player name]!', 49, 49, () => quest.complete(player), 'after');
  }

  function setFinalFight(player, value) {
    player.setAttribute(FINAL_FIGHT_ATTRIBUTE, value);
    const id = api.core.CacheDefinitions.getVarbitId('doti_final_fight');
    if (id != null) player.getPacketSender().sendVarbit(id, value);
  }

  // Distinguish an accepted farewell from a line still waiting for Continue, even across logout.
  const FALLEN = 4;
  const fallen = player => player.getAttribute(flagKey("fight.step")) === FALLEN;
  const locked = new WeakSet(), released = new WeakMap();
  // Keep the normal red-X target and facing. A click on a masked actor during a
  // blow or fall must not close the pending line or walk into the next turn.
  function castClick(input) {
    const { player, packet } = input;
    if (packet?.type !== "npc_option") return;
    const scene = Scenes.get(player);
    if (scene?.name !== "doti-stage") return;
    // Tasks release the lock before processing the last turn's packets.
    const beat = locked.has(player) || released.get(player) === api.core.World.getProcessCycle();
    const clodius = castMember(player, CLODIUS);
    if (!beat) {
      // His option stays masked during applause. Only protect this transcript's own box.
      if (clodius?.getIndex() !== packet.index || clodius.getEnabledOps() !== 0 || finalFight(player) !== BRAVO) return;
      const owner = Talk.owner(player), manager = player.getDialogueManager();
      if (!owner || manager.getOwner() !== owner || player.getPacketSender().getChatboxOwner() !== owner
        || manager.getCurrent()?.getText?.() !== "Bravo!") return;
    }
    const hutza = beat && packet.clickType === 1 && scene.actors.find(npc => npc.getId() === HUTZA_2);
    const target = [castMember(player, NAIATLI), clodius, hutza].find(npc => npc && npc.getIndex() === packet.index);
    if (!target?.isRegistered() || !performing(player) || !Talk.settled(player)) return;
    player.setLastInteractedNpc(target);
    player.setPositionToFace(target.getLocation());
    input.handled = true;
  }

  function lockCast(player, ticks) {
    locked.add(player);
    for (const id of [NAIATLI, CLODIUS]) castMember(player, id)?.setEnabledOps(0);
    Scenes.later(Scenes.get(player), ticks, () => {
      locked.delete(player);
      released.set(player, api.core.World.getProcessCycle());
      if (Scenes.get(player)?.name === "doti-stage") direct(player);
    });
  }

  function setFightStep(player, step) { player.setAttribute(flagKey("fight.step"), step); }

  const TOP_FLOOR_BOUNDS = [1428, 1461, 2920, 2947, 2], THEATRE_BOUNDS = [THEATRE_ENTRYWAY_X + 1, 1485, 2915, 2947, 0];

  /** Everyone upstairs and in the theatre is the player's own: whoever comes back in, by the stairs or a login, finds them there. */
  function resumeScene(player) {
    if (Scenes.get(player) || inFade(player) || !Talk.settled(player)) return;
    const stage = stageOf(player), upstairs = player.getLocation().getZ() === TOP_FLOOR_BOUNDS[4];
    if (upstairs && stage >= STAGE_ACCUSATIONS && stage < STAGE_ACCUSATION_DONE) openAccusation(player);
    else if (!upstairs && stage >= STAGE_ON_STAGE && stage < STAGE_CASE_CLOSED) openStage(player);
  }

  class SceneRooms extends Area {
    process(mobile) { if (mobile.isPlayer()) resumeScene(mobile.getAsPlayer()); }
  }

  function openAccusation(player) {
    if (Scenes.get(player)?.name === 'doti-accusation') return;
    const scene = Scenes.open(player, 'doti-accusation', [TOP_FLOOR_BOUNDS], {
      multi: true,
      // Behind a fade the song waits for the light; Adala beaten, the villa's own comes back.
      get musicTrack() { return !fading.has(player) && stageOf(player) < STAGE_ADALA_BEATEN ? MUSIC_ACCUSATION : null; },
      process: (mobile) => mobile === player && watchFight(player),
      canAttack: (attacker, target) => target?.__dotiOwner === player || attacker?.__dotiOwner === player ? null : false,
    });
    // 1106 tick 6533 (instance E level 2), the same tiles as 1695.
    for (const [id, [x, y]] of UPSTAIRS) {
      if (id !== ADALA || stageOf(player) < STAGE_ADALA_GONE) Scenes.actor(scene, id, [x,y,2]);
    }
  }

  // The boards, with the tiles beside Naiatli and Clodius. The scene also holds the audience and the way to the stage door.
  const PERFORMANCE = new Boundary(1464, 1474, 2929, 2938, 0);

  function openStage(player) {
    if (Scenes.get(player)?.name === 'doti-stage') return;
    const scene = Scenes.open(player, 'doti-stage', [THEATRE_BOUNDS], {
      get musicTrack() { return performing(player) && finalFight(player) !== BRAVO ? MUSIC_STAGE : null; },
      process: (mobile) => mobile === player && direct(player),
      // No way out of the play by teleport, as before; elsewhere in the theatre the usual rules hold.
      canTeleport: () => performing(player) ? false : null,
    });
    // 1106 tick 6889 (instance H): the audience, Stradius by the wings, and Hutza (13836, "Leave") at the stage door.
    // They all watch the stage: Hutza north, the others east (F2494-2495, B5380-5381).
    for (const [id,x,y] of [[CONSTANTINIUS,1459,2938],[COZYAC,1458,2926],[PAVO,1457,2939],[XOCOTLA,1457,2932],[PATZI,1459,2929],[STRADIUS,1472,2925]]) Scenes.actor(scene, id, [x,y], [x + 1,y]);
    Scenes.actor(scene, HUTZA_2, [1472, 2928], [1472, 2929]);
    syncSpawns(player);
  }

  class StageCombat extends CombatMethod {
    type() { return CombatType.MELEE; }
    attackDistance() { return 1; }
    attackSpeed() { return 4; }
    start(player, npc) {
      player.getCombat().reset();
      const event = { player, npc, npcId: npc.getId() };
      // Attack is a talk here: she turns to the player as for Talk-to (F2546, F2581, B5439, B5481).
      if (event.npcId === NAIATLI && talkNaiatli(event)) npc.setMobileInteraction(player);
      if (event.npcId === CLODIUS) attackClodius(event);
    }
    hits() { return []; }
  }
  const stageCombat = new StageCombat();
  function resolveStageCombat(player) {
    return Scenes.get(player)?.name === 'doti-stage' ? stageCombat : null;
  }

  const arrivals = new WeakMap();
  /** The cast run to where the play has them, no longer turned to the player (F2539-2572, B5432-5473), and a tick after the last step face `face`. */
  function run(npc, path, face = null) {
    if (!npc?.isRegistered?.()) return;
    npc.setMobileInteraction(null);
    arrivals.set(npc, face && { face, stopped: null });
    npc.setMovementSteps(2);
    npc.getMovementQueue().reset();
    for (const [x, y] of path) npc.getMovementQueue().addSteps(new Location(x, y, 0));
  }

  /** On her mark she faces west, as her option comes on (F2542, F2575, B5435, B5476). */
  function runNaiatli(player) {
    const step = fightStep(player), [x, y] = NAIATLI_MARKS[step];
    run(castMember(player, NAIATLI), NAIATLI_RUNS[step], [x - 1, y]);
  }

  function arrive(npc) {
    const run = npc && arrivals.get(npc), cycle = api.core.World.getProcessCycle();
    if (!run || npc.getMovementQueue().size() > 0) return;
    run.stopped ??= cycle;
    if (run.stopped === cycle) return; // the last step is this tick's
    npc.forcePositionToFace(new Location(...run.face, 0));
    arrivals.delete(npc);
  }

  /**
   * Naiatli runs to her next mark once her line is answered or left (B5473, F2572). Only who has the next turn can be clicked:
   * Talk-to on her first line and her last, Attack between, and Clodius after his entry (enabled_ops F2494-2607, B5380-5497).
   */
  function direct(player) {
    for (const id of [NAIATLI, CLODIUS]) arrive(castMember(player, id));
    if (locked.has(player)) return;
    const npc = castMember(player, NAIATLI), step = fightStep(player), [x, y] = NAIATLI_MARKS[step];
    if (!npc) return;
    const there = npc.getLocation().getX() === x && npc.getLocation().getY() === y;
    // She lets go of a player who steps away from her (F2592-2593).
    if (npc.getInteractingMobile() === player && !npc.getLocation().isWithinDistance(player.getLocation(), 1)) npc.setMobileInteraction(null);
    if (!there && npc.getMovementQueue().size() === 0 && player.getPacketSender().getChatboxGroupId() < 0) runNaiatli(player);
    const clodius = step === 2 && finalFight(player) < 3;
    const talks = step === 0 || (step === 3 && finalFight(player) >= FINAL_STRIKE);
    npc.setEnabledOps(clodius || !there || arrivals.get(npc) ? 0 : talks ? 0b00001 : 0b00100);
    castMember(player, CLODIUS)?.setEnabledOps(clodius ? 0b00001 : 0);
  }

  /** The swing and the target's block. No combat formula, no XP. */
  function swing(player, npc, at = npc.getLocation()) {
    lockCast(player, 1);
    player.setPositionToFace(at);
    player.performAnimation(new Animation(STAGE_SWING_SEQ));
    npc.performAnimation(new Animation(STAGE_BLOCK_SEQ));
    player.getPacketSender().sendSound(STAGE_SWING_SOUND, 1, 0);
  }

  /** The hit with what it leaves on the actor's bar: scripted, so none of it comes off the actor's own hitpoints. */
  function land(player, npc, damage, left) {
    npc.showHitsplat?.(damage, { mine: 17, others: 17 }, { current: left, max: STAGE_BAR });
    player.getPacketSender().sendSound(STAGE_HIT_SOUND, 1, 0);
  }

  /** One of Naiatli's three blows: the hit, its state and her next line come together, a tick after the swing (F2532, F2569, F2590, B5424, B5466, B5491). */
  function stageStrike(event, damage, left, value, step = null) {
    const { player } = event, npc = castMember(player, NAIATLI);
    event.handled = true;
    if (!canPerform({ player, npc })) { event.end = true; return; }
    swing(player, npc);
    event.wait = resume => Scenes.later(player, 1, Talk.during(player, () => {
      if (!canPerform({ player, npc })) return;
      land(player, npc, damage, left);
      setFinalFight(player, value);
      if (step != null) setFightStep(player, step);
      resume();
    }));
  }

  /**
   * Clodius has had his turn from the swing on (F2557-2561, B5452-5456); he runs off by himself. Struck on his way in, he
   * is faced on his mark, and Naiatli is turned to the player.
   */
  function strikeClodius(event) {
    const { player } = event, npc = castMember(player, CLODIUS);
    event.handled = true;
    if (!canPerform({ player, npc })) { event.end = true; return; }
    swing(player, npc, new Location(...CLODIUS_IN.at(-1), 0));
    castMember(player, NAIATLI)?.setMobileInteraction(player);
    setFinalFight(player, 3);
    Scenes.later(player, 1, () => { if (canPerform({ player, npc })) land(player, npc, 5, 5); });
    Scenes.later(player, 2, () => run(npc, CLODIUS_OFF));
  }

  // The Butler serializes slots outside OwnedItems. Keep the source until equipment accepts the swap.
  function storedProp(player) {
    for (const key of [GEAR_ATTRIBUTE, VILLA_GEAR_ATTRIBUTE]) {
      const store = player.getAttribute(key);
      if (!store) continue;
      for (const kind of ["inventory", "equipment"]) {
        const slot = store[kind].findIndex(([id, amount]) => id === PROP_SWORD && amount > 0);
        if (slot >= 0) return { key, store, kind, slot };
      }
    }
  }

  /** The one prop sword goes into the player's hand from wherever it is; false when it can't. A new one only when there is none. */
  function wieldPropSword(player) {
    const gear = player.getEquipment(), bag = player.getInventory(), weapon = Equipment.WEAPON_SLOT;
    const held = gear.getItems()[weapon];
    if (held?.getId() === PROP_SWORD) return true;
    const packed = hasItem(player, PROP_SWORD) ? bag.getSlotForItemId(PROP_SWORD) : -1;
    // Ours, as is the space message below: no recording comes back with the sword elsewhere or a full pack.
    if (packed < 0 && ownsAnywhere(api, player, PROP_SWORD)) {
      player.sendMessage("You already have a prop sword. You'll need to fetch it before going on stage.");
      return false;
    }
    const source = packed < 0 && storedProp(player);
    const stow = held?.getId() > 0 && held.getId() !== VILLA_TRAY;
    const destination = !stow || packed >= 0 ? packed : bag.getItems().findIndex(item => item.getId() < 0);
    if (stow && destination < 0) {
      player.sendMessage("You need some free inventory space.");
      return false;
    }
    const sword = packed >= 0 ? bag.getItems()[packed] : source
      ? new Item(...source.store[source.kind][source.slot]) : new Item(PROP_SWORD, 1);
    gear.setItem(weapon, sword);
    if (gear.getItems()[weapon]?.getId() !== PROP_SWORD) {
      gear.setItem(weapon, held);
      return false;
    }
    if (source) {
      const { key, store, kind, slot } = source, slots = store[kind].slice();
      slots[slot] = [-1, 0, null];
      player.setAttribute(key, { ...store, [kind]: slots });
    }
    if (stow || packed >= 0) {
      bag.setItem(destination, stow ? held : new Item(-1, 0));
      bag.refreshItems();
    }
    gear.refreshItems();
    return true;
  }

  // ==========================================================================
  // Quest NPC hand-outs / teleports
  // ==========================================================================

  /** The Head Butler takes everything and the player goes in, all in the dark (rsprox.net 1695 t6036-6040). */
  function enterVilla(player) {
    if (stageOf(player) < 12 || Talk.covered(player)) return;
    fadeMove(player, () => {
      if (!ownGear(player)) takeGear(player);
      if (stageOf(player) < STAGE_ENTERED) quest.setStage(player, STAGE_ENTERED);
      player.moveTo(INSIDE_PARTY);
    }, null, { eligible: () => stageOf(player) >= STAGE_ENTERED || wearingUniform(player) });
  }

  function takeGear(player) {
    const blank = container => container.getItems().map(() => [-1, 0, null]);
    const equipment = blank(player.getEquipment());
    equipment[Equipment.BODY_SLOT] = [UNIFORM_TOP_VILLA, 1, null];
    equipment[Equipment.LEG_SLOT] = [UNIFORM_BOTTOM_VILLA, 1, null];
    equipment[Equipment.HEAD_SLOT] = [MASKS[maskAssignment(player) - 1], 1, null];
    equipment[Equipment.WEAPON_SLOT] = [VILLA_TRAY, 1, null];
    swapGear(player, GEAR_ATTRIBUTE, VILLA_GEAR_ATTRIBUTE, { inventory: blank(player.getInventory()), equipment });
  }

  /** The villa and its theatre, and the cellars below both. */
  const VILLA_BOUNDS = [[1395, 2915, 1485, 2975], [1420, 9300, 1485, 9345]];

  /** In the villa while the Head Butler holds the player's things: the Grand Exchange and the like stay shut. */
  function heldInVilla(player) {
    if (!ownGear(player)) return false;
    const location = player.getLocation(), x = location.getX(), y = location.getY();
    return VILLA_BOUNDS.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  }

  /** Everything the villa issues: it all stays behind when the held gear comes back (1106 tick 6955). */
  const VILLA_ONLY_ITEMS = new Set([
    UNIFORM_TOP_VILLA, UNIFORM_BOTTOM_VILLA, VILLA_TRAY, PROP_SWORD, CASE_FILE, ...MASKS, ...EVIDENCE_ITEMS,
  ]);

  /**
   * The case closed, the Head Butler's hold comes straight back: the villa outfit, mask, sword and
   * case file go and the player's own inventory and equipment return as they were (1695 tick 7019).
   * Anything else picked up inside stays where it is; when it sits where held things go, the Head
   * Butler keeps everything until asked (1106 tick 6955).
   */
  function returnHeldGear(player) {
    if (!ownGear(player)) return unequip(player, PROP_SWORD);
    for (const container of [player.getInventory(), player.getEquipment()]) {
      container.setItems(container.getItems().map(item => VILLA_ONLY_ITEMS.has(item?.getId?.()) ? new Item(-1, 0) : item));
      container.refreshItems();
    }
    if (!restoreHeldGear(player)) sendNoSpaceForHeld(player);
  }

  function sendNoSpaceForHeld(player) {
    player.sendMessage("The Head Butler could not return your items to you as you did not have inventory space for them.");
    player.sendMessage("You can claim them back by speaking to the Head Butler again.");
  }

  /** Stackable or noted: a second copy would sit in its own stack instead of merging. */
  function stacks(id) {
    const definition = new Item(id).getDefinition();
    return definition.isStackable() || definition.isNoted();
  }

  /**
   * Puts every held item back in its own slot. Ours: live's exact space rule is not captured; the
   * hold stays whole while anything occupies a slot a held item needs (1106 tick 6955: coins in
   * slot 2, where the held teleport crystal goes, kept a 26-item hold with 27 slots free). It also
   * stays whole when a stackable the player carries would end up as a second stack of a held one
   * (in 1106 both the hold and the pack had coins), or when a two-handed weapon would end up worn
   * with a shield.
   */
  function restoreHeldGear(player) {
    const held = player.getAttribute(GEAR_ATTRIBUTE);
    if (!held) return true;
    const pairs = [[player.getInventory(), held.inventory], [player.getEquipment(), held.equipment]];
    if (pairs.some(([container, saved]) => saved.some(([id], slot) => id > 0 && container.getItems()[slot]?.getId?.() > 0))) return false;
    if (pairs.some(([container, saved]) => saved.some(([id]) => id > 0 && stacks(id) && container.getItems().some(item => item?.getId?.() === id)))) return false;
    const worn = slot => held.equipment[slot]?.[0] > 0 ? held.equipment[slot][0] : player.getEquipment().getItems()[slot]?.getId?.() ?? -1;
    const weapon = worn(Equipment.WEAPON_SLOT);
    if (weapon > 0 && worn(Equipment.SHIELD_SLOT) > 0 && new Item(weapon).getDefinition().isDoubleHanded()) return false;
    for (const [container, saved] of pairs) {
      const items = container.getItems().slice();
      saved.forEach(([id, amount, meta], slot) => { if (id > 0) items[slot] = new Item(id, amount, meta); });
      container.setItems(items);
      container.refreshItems();
    }
    player.setAttribute(GEAR_ATTRIBUTE, null);
    sendHeld(player);
    return true;
  }

  /** Past the case's close the hold only remains when it could not come back. */
  function keptByButler(player) { return ownGear(player) && stageOf(player) >= STAGE_CASE_CLOSED; }

  /**
   * 1106 ticks 7059-7067: the Head Butler offers the kept items back; Yes. returns them all. It goes
   * through returnHeldGear so a player who went back into the villa after the case closed also
   * leaves the villa outfit behind instead of it blocking the claim.
   */
  function offerHeldGear(player, npcId) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new NpcDialogue(0, npcId, "I seem to still have some of your items. I assume you want them back?"))
      .add(new OptionDialogue(1, {
        executeOption(option) {
          player.getPacketSender().sendInterfaceRemoval();
          // Ours: a refused claim repeats the tick 6955 messages; no capture shows one.
          if (Number(option) === 1) returnHeldGear(player);
        },
      }, "Yes.", "No.").setTitle("Collect your items?")));
    return true;
  }

  /** The cellar crash (1106 ticks 6212-6215): the player starts, the jug spills, the glass breaks. */
  function playWineScene(player) {
    const sender = player.getPacketSender();
    player.performAnimation(new Animation(WINE_PLAYER_SEQ));
    sender.sendObjectAnimation(new GameObject(-1, WINE_LOC.tile.clone(), WINE_LOC.shape, WINE_LOC.rotation, null), new Animation(WINE_LOC_ANIM));
    sender.sendGlobalGraphic(api.core.Graphic.delayed(WINE_MAP_ANIM, 90, 200), WINE_LOC.tile.clone());
    Scenes.later(player, 2, Talk.during(player, () => sender.sendSound(WINE_SOUND, 1, 20)));
  }

  /** A quest pickpocket that works: the lift, its sound and 10 Thieving XP (1106 ticks 6474-6498). */
  function pickpocketEffects(player) {
    player.performAnimation(new Animation(PICKPOCKET_SEQ));
    player.getPacketSender().sendSound(PICKPOCKET_SOUND, 1, 10);
    player.getSkillManager().addExperiences(Skill.THIEVING, PICKPOCKET_XP);
  }

  /** Out by the staff entrance; the swap does nothing for a player whose own things are back already. */
  function leaveVilla(player) {
    const held = player.getAttribute(GEAR_ATTRIBUTE);
    fadeMove(player, () => {
      Scenes.end(player, false, { release: false });
      swapGear(player, VILLA_GEAR_ATTRIBUTE, GEAR_ATTRIBUTE);
      player.moveTo(HEAD_BUTLER_TILE);
    }, null, { eligible: () => player.getAttribute(GEAR_ATTRIBUTE) === held });
  }

  function accusationActor(player, id) {
    const scene = Scenes.get(player);
    return scene?.name === 'doti-accusation' ? scene.actors.find(npc => npc?.getId?.() === id) ?? null : null;
  }

  function removeAccusationActor(player, id) {
    const npc = accusationActor(player, id);
    if (npc) Scenes.removeActor(Scenes.get(player), npc);
  }

  /** The onlookers take their op-less forms for the fight, four of them a step back, and are as they were after it (rsprox.net 1695 t6661, t6705). */
  function setSpectators(player, watching) {
    // NPC.getId reports the form while transformed, so a watcher is found by either id.
    const names = new Map([...SPECTATOR_FORMS].map(([id, form]) => [form, id]));
    for (const npc of Scenes.get(player)?.actors ?? []) {
      const id = names.get(npc?.getId?.()) ?? npc?.getId?.();
      if (!SPECTATOR_FORMS.has(id)) continue;
      npc.setNpcTransformationId(watching ? SPECTATOR_FORMS.get(id) : -1);
      const [x, y] = (watching && SPECTATOR_STEPS.get(id)) || UPSTAIRS.get(id);
      const at = npc.getLocation();
      if (at.getX() !== x || at.getY() !== y) npc.moveTo(new Location(x, y, TOP_FLOOR_BOUNDS[4]));
    }
  }

  function spectatorCall(player) {
    if (Math.random() >= SPECTATOR_CHANCE) return;
    const forms = new Set(SPECTATOR_FORMS.values());
    const watchers = (Scenes.get(player)?.actors ?? []).filter(npc => forms.has(npc?.getId?.()));
    const npc = watchers[Math.floor(Math.random() * watchers.length)];
    npc?.forceChat(SPECTATOR_LINES[Math.floor(Math.random() * SPECTATOR_LINES.length)]);
  }

  /** Adala turns on the player where she stands (1106 tick 6638): her masked self steps aside for the fighter. */
  function startAdalaFight(player) {
    openAccusation(player); // always in a scene of its own
    setFlag(player, "fight.active");
    setFlag(player, "fight.won", false);
    setFlag(player, "fight.lost", false);
    setFightOutcome(player, 0);
    const masked = accusationActor(player, ADALA);
    const tile = masked?.getLocation?.().clone() ?? BOSS_TILE;
    removeAccusationActor(player, ADALA);
    setSpectators(player, true);
    const npc = spawnTracked(player, "adala-boss", { id: ADALA_BOSS, tile });
    if (!npc) return interruptFight(player);
    npc.__dotiOwner = player;
    api.emitCustomEvent("boss-hud:show", { player, npcId: ADALA_BOSS, current: npc.getHitpoints(), maximum: npc.getMaxHitpoints() });
    npc.getCombat().attack(player);
  }

  // A pursuit can stop against the furniture with a target still set. Allow 90 seconds without a resolved
  // hit for eating, repositioning or switching to range, then give the player a fresh accusation, without credit.
  const idleTicks = new WeakMap();
  function watchFight(player) {
    if (!hasFlag(player, "fight.active")) return;
    if (player.getForceMovement?.() || player.isTeleportingReturn()) return interruptFight(player);
    if (yielding.has(player)) return;
    const fighter = trackedNpcs.get(player)?.get("adala-boss");
    const idle = (idleTicks.get(player) ?? 0) + 1;
    if (!fighter?.isRegistered() || idle >= 150) return interruptFight(player);
    idleTicks.set(player, idle);
    syncBar(player);
  }

  function interruptFight(player) {
    Scenes.end(player, false, { release: false });
    if (Talk.settled(player)) openAccusation(player);
  }

  /** Her hitpoints on the bar at the top of the screen, each tick (rsprox.net 1695 t6661-6712). */
  function syncBar(player) {
    const boss = trackedNpcs.get(player)?.get("adala-boss");
    if (boss) api.emitCustomEvent("boss-hud:update", { player, npcId: ADALA_BOSS, current: boss.getHitpoints(), maximum: boss.getMaxHitpoints() });
  }

  const hideBar = (player, afterTicks) => api.emitCustomEvent("boss-hud:hide", { player, npcId: ADALA_BOSS, afterTicks });

  /** Players whose Adala has given in, for the moment before she says so. */
  const yielding = new WeakSet();

  /** She yields and stays to be escorted away; she never dies. Beaten, she says so three ticks later (rsprox.net 1695 t6702-6705). */
  function finishFight(player, outcome) {
    if (!hasFlag(player, "fight.active") || yielding.has(player)) return;
    const fighter = trackedNpcs.get(player)?.get("adala-boss");
    const tile = fighter?.getLocation?.().clone() ?? BOSS_TILE;
    if (outcome === FIGHT_WON) syncBar(player);
    removeTracked(player, "adala-boss");
    player.getCombat().reset();
    const scene = Scenes.get(player);
    if (scene?.name === 'doti-accusation') Scenes.actor(scene, ADALA_NOMASK, [tile.getX(), tile.getY(), tile.getZ()]);
    if (outcome !== FIGHT_WON || !scene) return endFight(player, outcome);
    yielding.add(player);
    const there = staying(player), stage = stageOf(player);
    Scenes.later(scene, YIELD_TICKS, () => {
      if (!there() || !Talk.settled(player) || stageOf(player) !== stage || !hasFlag(player, "fight.active")) {
        // Drop the surrendered actor too, so an interrupted accusation can be tried again.
        Scenes.end(player, false, { release: false });
        return;
      }
      endFight(player, outcome);
    });
  }

  function endFight(player, outcome) {
    if (!hasFlag(player, "fight.active")) return;
    idleTicks.delete(player);
    yielding.delete(player);
    setFlag(player, "fight.active", false);
    setFightOutcome(player, outcome);
    if (!outcome) {
      player.getCombat().reset();
      removeTracked(player, "adala-boss");
      hideBar(player, 0);
      return;
    }
    setFlag(player, outcome === FIGHT_WON ? "fight.won" : "fight.lost");
    const scene = Scenes.get(player);
    // The watchers go back a tick after her words (f56c6e47712843e9a9e87cd26aec2db0 t2010, 38f9b57f0467402589c594a3266f8584 t4862).
    if (scene) Scenes.later(scene, 1, () => setSpectators(player, false));
    if (scene) Scenes.later(scene, BAR_FADE_AFTER_TICKS, () => hideBar(player));
    else hideBar(player, 0);
    if (stageOf(player) < STAGE_ADALA_BEATEN) quest.setStage(player, STAGE_ADALA_BEATEN);
    // Taken, or at something else: the others upstairs go on with it when asked.
    if (!Talk.busy(player)) playVariant(player, ADALA_NOMASK, ACCUSATION_AFTERMATH);
  }

  /** The fight ends with its scene, however the player leaves it. */
  function sceneEnded(player, scene) {
    if (scene.name === "doti-stage") {
      locked.delete(player);
      released.delete(player);
    }
    if (scene.name !== 'doti-accusation') {
      for (const key of ["naiatli", "clodius"]) removeTracked(player, key);
      return;
    }
    // Scene teardown cancels the delayed hide even after surrender. The HUD checks the NPC id.
    if (hasFlag(player, "fight.active")) endFight(player, 0);
    else hideBar(player, 0);
  }

  function preventAdalaDeath(event) {
    const player = event.npc?.__dotiOwner;
    if (!player) return;
    // Also once she has given in: a second hit of the same tick lands on the fighter who is leaving.
    event.preventDeath = true;
    if (trackedNpcs.get(player)?.get("adala-boss") === event.npc) finishFight(player, FIGHT_WON);
  }

  function fightHit({ attacker, target }) {
    const player = target?.__dotiOwner ?? attacker?.__dotiOwner;
    if (!player || trackedNpcs.get(player)?.get("adala-boss") !== (target?.__dotiOwner ? target : attacker)) return;
    idleTicks.delete(player);
    spectatorCall(player);
  }

  /** The fight ends on the hit that takes either of them low, read once its damage is off (f56c6e47712843e9a9e87cd26aec2db0 t2006: 2 to 1). */
  function fightHitLanded({ target, hit }) {
    const player = target?.__dotiOwner ?? target;
    const fighter = trackedNpcs.get(player)?.get("adala-boss");
    if (!fighter) return;
    if (target === fighter) {
      if (target.getHitpoints() <= ADALA_YIELD_HP) finishFight(player, FIGHT_WON);
    } else if (hit?.getSource?.() === fighter && player.getHitpoints() <= 10) finishFight(player, FIGHT_LOST);
  }

  function handlePlayerBeforeDeath(event) {
    const { player } = event;
    if (!player || !hasFlag(player, "fight.active")) return;
    event.preventDeath = true;
    player.setHitpoints(10);
    finishFight(player, FIGHT_LOST);
  }

  /** The Items Kept on Death screen: the fight is a safe area. */
  function deathNotice(notice) {
    if (hasFlag(notice.player, "fight.active")) notice.safe = true;
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (!player || !stepId || !event.pages?.some(page => page.page === PAGE) || Talk.endsAt(event)) return;
    const boxes = {
      '0NeKgL': [UNIFORM_TOP, UNIFORM_BOTTOM],
      '5z2Lhi': [WINE_LABELS], SsD2Fw: [THREATENING_NOTE], Adb65_: [DRINKING_FLASK], XXxTM6: [SHIPPING_CONTRACT],
      // rsprox 226/01695.txt:124649-124651: the hand-over's objectbox_double shows doti_flask (29925) and doti_letter (29926).
      JwtSTS: [DRINKING_FLASK, THREATENING_NOTE], FTSXlx: [CHEST_KEY], '1XIQ80': [ICON],
    };
    // 1106 ticks 6500-6507: inspecting each piece of evidence shows it in an item box (193).
    const inspectBoxes = {
      RLaYIv: [WINE_LABELS], oaeiGo: [THREATENING_NOTE], '8zP_Pi': [DRINKING_FLASK], bnEZRK: [SHIPPING_CONTRACT],
    };
    if (inspectBoxes[stepId]) { event.handled = true; event.box = { items: inspectBoxes[stepId] }; return; }
    if (boxes[stepId]) { event.handled = true; event.box = { items: boxes[stepId] }; }
    if (boxes[stepId]?.some(id => EVIDENCE_ITEMS.includes(id)) && stepId !== 'JwtSTS' && player.getInventory().getFreeSlots() < 1) {
      event.handled = true; event.end = true; player.sendMessage('You need some free inventory space.'); return;
    }
    switch (stepId) {
      case "0NeKgL":
        if (stageOf(player) < STAGE_UNIFORM) quest.setStage(player, STAGE_UNIFORM);
        return;
      case "VOULZt":
        // Shows through the fade, then Patzi goes on (rsprox.net 1695 t5982-5988, f56c6e47712843e9a9e87cd26aec2db0 t431-439).
        event.box = { statement: true, holdTicks: FADE_BOX_HOLD };
        fadeMove(player, () => { if (stageOf(player) < STAGE_ADALA_INSIDE) quest.setStage(player, STAGE_ADALA_INSIDE); });
        return;
      case "wNdlW9":
        if (!hasFlag(player, "wine")) playWineScene(player);
        event.box = { items: [BROKEN_GLASS], delayTicks: BOX_DELAY_WINE };
        setFlag(player, "wine");
        if (stageOf(player) === STAGE_WINE_INVESTIGATED) quest.setStage(player, STAGE_BODY_FOUND);
        syncSpawns(player);
        return;
      case "5z2Lhi":
        pickpocketEffects(player);
        addItem(player, WINE_LABELS);
        setFlag(player, "pickpocket.adala");
        return;
      case "SsD2Fw":
        pickpocketEffects(player);
        addItem(player, THREATENING_NOTE);
        setFlag(player, "pickpocket.cozyac");
        return;
      case "Adb65_":
        pickpocketEffects(player);
        addItem(player, DRINKING_FLASK);
        setFlag(player, "pickpocket.pavo");
        return;
      case "XXxTM6":
        pickpocketEffects(player);
        addItem(player, SHIPPING_CONTRACT);
        setFlag(player, "pickpocket.xocotla");
        return;
      case "JwtSTS": {
        if (!hasFlag(player, 'given') && !EVIDENCE_ITEMS.every(id => hasItem(player, id))) {
          event.handled = true; event.end = true; player.sendMessage('You should recover the missing evidence first.'); return;
        }
        for (const itemId of EVIDENCE_ITEMS) removeItems(player, itemId);
        setFlag(player, "given");
        return;
      }
      case "BpumsX":
        // 1106 tick 6804: an item box (193) with the stained costume (29916).
        event.handled = true;
        event.box = { items: [UNIFORM_TOP] };
        setFlag(player, "backstage.clothing");
        maybeBackstageStage(player);
        return;
      case "SAM47H":
        // 1106 tick 6794: an item box (193) with poison (273).
        event.handled = true;
        event.box = { items: [ItemIdentifiers.POISON] };
        setFlag(player, "backstage.poison");
        maybeBackstageStage(player);
        return;
      case "nSxoFv":
        // 1106 tick 6799: a message box (229).
        event.handled = true;
        event.box = { statement: true };
        setFlag(player, "backstage.bookshelf");
        maybeBackstageStage(player);
        return;
      case "63uQ2F":
        // 1106 tick 6368: "You inspect the body..." is a message box (229), not a chat line.
        event.handled = true;
        event.box = { statement: true };
        return;
      case "_txlA4":
        event.handled = true;
        event.box = { statement: true };
        return;
      case "FTSXlx":
        if (!hasItem(player, CHEST_KEY)) addItem(player, CHEST_KEY);
        return;
      case "1XIQ80":
        setFlag(player, "icon.found");
        if (!hasItem(player, ICON)) {
          player.getInventory().forceAdd(player, new api.core.Item(ICON, 1));
        }
        player.getPacketSender().sendVarbit(VARBIT_ATES_PIECE_HUNT, 2);
        setFlag(player, "statue.migrated");
        return;
      case "Q8AJrp":
        api.getItemOnGroundManager().registerLocation(player, new Item(WATER_RUNE, 1), player.getLocation().clone());
        event.handled = true;
        return;
      case "pn24Ai":
        addItem(player, ItemIdentifiers.RAM_MASK);
        return;
      case "Jci-4K":
        addItem(player, ItemIdentifiers.WOLF_MASK_4);
        return;
      case "0IpxbG":
        addItem(player, ItemIdentifiers.BIRD_MASK);
        return;
      case "yy6sHr":
        addItem(player, ItemIdentifiers.JAGUAR_MASK);
        return;
      case "hklzpZ":
        addItem(player, ItemIdentifiers.SNAKE_MASK);
        return;
      case "82ODj5":
        addItem(player, TRAY);
        return;
      case "ajYdc-":
        addItem(player, COSTUME_NEEDLE);
        return;
      case "9kVMFj":
        event.handled = true;
        enterVilla(player);
        return;
      case "GMJFxO":
        event.handled = true;
        leaveVilla(player);
        return;
      case "GTGWOB":
        // 1106 tick 6240: the arrest takes the tray out of the player's hands.
        fadeStep(event, () => {
          if (stageOf(player) < STAGE_ARRESTED) quest.setStage(player, STAGE_ARRESTED);
          unequip(player, VILLA_TRAY);
          player.moveTo(ROOM_INSIDE);
        });
        return;
      case "YgkOvV":
        // The case file comes in a fade, which leaves the player outside the room (rsprox.net 1695 t6272, f56c6e47712843e9a9e87cd26aec2db0 t1115).
        fadeStep(event, () => {
          player.moveTo(ROOM_OUTSIDE);
          // Given once: with no room it lies by the player, outside too (ours: no public recording has a full pack).
          if (!hasItem(player, CASE_FILE)) player.getInventory().forceAdd(player, new api.core.Item(CASE_FILE, 1));
          if (stageOf(player) < STAGE_CELLAR_DONE) quest.setStage(player, STAGE_CELLAR_DONE);
        });
        return;
      case "saoG_F":
        fadeStep(event, () => {
          if (stageOf(player) < STAGE_ACCUSATIONS) quest.setStage(player, STAGE_ACCUSATIONS);
          player.moveTo(TOP_FLOOR);
          openAccusation(player);
        });
        return;
      case "fAjuOG":
        event.handled = true;
        startAdalaFight(player);
        return;
      case "k5CJTB":
        // "Adala is escorted away." shows through the fade (1106 ticks 6675-6679).
        event.box = { statement: true, holdTicks: FADE_BOX_HOLD };
        fadeMove(player, () => {
          removeTracked(player, "adala-boss");
          for (const id of [ADALA, ADALA_NOMASK]) removeAccusationActor(player, id);
          if (stageOf(player) < STAGE_ADALA_GONE) quest.setStage(player, STAGE_ADALA_GONE);
        });
        return;
      case "QJgNYI":
        event.box = { statement: true, holdTicks: FADE_BOX_HOLD };
        fadeMove(player, () => {
          if (stageOf(player) < STAGE_ACCUSATION_DONE) quest.setStage(player, STAGE_ACCUSATION_DONE);
          Scenes.end(player, false, { release: false });
        });
        return;
      case '33aVQJ':
        return stageStrike(event, 3, 24, 1);
      case '-7LlHY':
        return strikeClodius(event);
      case 'Ek_VQn':
        return stageStrike(event, 8, 10, 4, 3);
      case '_5FOD1': case 'PZ_3g5':
        event.handled = true;
        runNaiatli(player);
        return;
      case "lPk2UZ":
        if (stageOf(player) < 40) { event.handled = true; event.end = true; return; }
        // 1106 ticks 6886-6889: the fade to the stage, which hands the player the prop sword to wield.
        fadeStep(event, () => {
          if (!wieldPropSword(player)) return false;
          if (stageOf(player) < STAGE_ON_STAGE) quest.setStage(player, STAGE_ON_STAGE);
          setFlag(player, "on.stage");
          player.setAttribute(flagKey("fight.step"), 0);
          openStage(player);
          player.moveTo(STAGE_TILE);
        });
        return;
      case "FuqU1o":
        event.handled = true;
        setFlag(player, "on.stage", false);
        player.moveTo(BACKSTAGE_INSIDE);
        Talk.carried(event);
        return;
      case "_CJ2qe":
      case "-y3JVZ":
        event.handled = true;
        if (!wieldPropSword(player)) { event.end = true; return; }
        setFlag(player, "on.stage");
        openStage(player); // The first way on may have been broken off before its scene opened.
        player.moveTo(STAGE_LANDING);
        Talk.carried(event);
        return;
      case FINAL_STRIKE_ACTION:
        return stageStrike(event, 4, 2, FINAL_STRIKE);
      case "wdaiPu":
        // 1106 ticks 6952-6955: the fade back into the villa, where the held gear comes back.
        fadeStep(event, () => {
          setFlag(player, "on.stage", false);
          Scenes.end(player, false, { release: false });
          player.moveTo(FINAL_VILLA);
          Talk.carried(event); // Gear refresh can open interfaces before the fade callback returns.
          if (stageOf(player) < STAGE_CASE_CLOSED) quest.setStage(player, STAGE_CASE_CLOSED);
          queueVillaGear(player);
          returnHeldGear(player);
          queueVillaGear(player);
        }, { eligible: () => admitted(player) });
        return;
      case "-1VVkQ":
        removeItems(player, ICON);
        setFlag(player, "statue.activated");
        setFlag(player, "statue.migrated");
        player.getPacketSender().sendVarbit(VARBIT_ALDARIN_PENDANT, 1);
        api.emitCustomEvent("death-on-the-isle:statue-activated", { player });
        return;
      case "owpmxZ":
        event.handled = true;
        return;
      default:
        return;
    }
  }

  function maybeBackstageStage(player) {
    if (allBackstage(player) && ['chat.bookshelf','chat.clothing','chat.poison','chat.actors'].every(flag => hasFlag(player, flag)) && stageOf(player) < STAGE_BACKSTAGE_DONE) {
      quest.setStage(player, STAGE_BACKSTAGE_DONE);
    }
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  const INSPECT_ITEMS = new Map([
    [DRINKING_FLASK, { flag: "inspected.flask", variant: "the-investigation-inspecting-drinking-flask" }],
    [THREATENING_NOTE, { flag: "inspected.letter", variant: "the-investigation-inspecting-threatening-note" }],
    [SHIPPING_CONTRACT, { flag: "inspected.contract", variant: "the-investigation-inspecting-shipping-contract" }],
    [WINE_LABELS, { flag: "inspected.labels", variant: "the-investigation-inspecting-wine-labels" }],
  ]);

  function handleItemAction(event) {
    const { player, itemId, option } = event;
    if (!player || option !== "Inspect") return;
    const info = INSPECT_ITEMS.get(itemId);
    if (!info) return;
    event.handled = true;
    if (Talk.busy(player)) return;
    setFlag(player, info.flag);
    playVariant(player, STRADIUS, info.variant);
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function wanderingGuardNear(player) {
    const world = api.getWorld?.();
    if (!world?.getNpcs) return false;
    const location = player.getLocation();
    for (const npc of world.getNpcs()) {
      if (npc?.getId?.() !== WANDERING_GUARD) continue;
      const npcLocation = npc.getLocation?.();
      if (!npcLocation) continue;
      // The world spawn stands 6 tiles west of the window and never wanders
      // (npc-spawns.json wanderRadius 0), so only an in-your-face guard blocks.
      if (
        Math.abs(npcLocation.getX() - location.getX()) <= 4 &&
        Math.abs(npcLocation.getY() - location.getY()) <= 4
      ) {
        return true;
      }
    }
    return false;
  }

  function handleHouseWindow(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (quest.isComplete(player) || stage < STAGE_STARTED || stage >= STAGE_ENTERED) return;
    const inside =
      player.getLocation().getX() >= 1392 &&
      player.getLocation().getX() <= 1402 &&
      player.getLocation().getY() >= 2967 &&
      player.getLocation().getY() <= 2977;
    event.handled = true;
    if (inside) {
      squeezeThroughWindow(player, WINDOW_OUTSIDE);
      return;
    }
    if (wanderingGuardNear(player)) {
      playVariant(
        player,
        WANDERING_GUARD,
        "getting-a-uniform-attempting-to-enter-the-house-window-while-in-view-of-the-guard"
      );
      return;
    }
    squeezeThroughWindow(player, WINDOW_INSIDE);
  }

  /** The squeeze, then the move, its chat message and 1 Agility XP a tick later, both ways (rsprox.net 1695 t5943-5944, t5960-5961). */
  function squeezeThroughWindow(player, destination) {
    const here = Talk.here(player), stage = stageOf(player);
    player.getMovementQueue().reset();
    player.performAnimation(new Animation(WINDOW_SEQ));
    player.getPacketSender().sendSound(WINDOW_SOUND, 1, 0);
    Scenes.later(player, 1, () => {
      if (!here() || stageOf(player) !== stage || Talk.busy(player)) return;
      player.sendMessage(WINDOW_MESSAGE);
      if (destination === WINDOW_INSIDE && stageOf(player) < STAGE_WINDOW) quest.setStage(player, STAGE_WINDOW);
      player.moveTo(destination);
      player.getSkillManager().addExperiences(Skill.AGILITY, WINDOW_XP);
    });
  }

  function handleWardrobe(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (stage < STAGE_STARTED || stage >= STAGE_ENTERED) return;
    event.handled = true;
    if (hasAnyUniform(player)) {
      playVariant(player, PATZI, "getting-a-uniform-attempting-to-steal-another-uniform");
      return;
    }
    if (player.getInventory().getFreeSlots() < 2) { player.sendMessage('You need two free inventory spaces.'); return; }
    addItem(player, UNIFORM_TOP);
    addItem(player, UNIFORM_BOTTOM);
    player.getPacketSender().sendSound(WARDROBE_SOUND, 1, 0);
    playVariant(player, PATZI, "getting-a-uniform-stealing-a-uniform");
  }

  function handleCellarEntrance(event) {
    const { player } = event;
    const stage = stageOf(player);
    event.handled = true;
    if (stage < STAGE_WINE_REQUEST) {
      playVariant(player, PATZI, "inside-villa-lucens-attempting-to-enter-the-cellar-before-being-asked-to");
      return;
    }
    // The cellar multi-locs only offer their Investigate option from varbit 18
    // (55379's transform table), so entering the cellar is the "in the cellar"
    // checkpoint (Quest Helper's getWineStep sits on 18 too).
    if (stage < STAGE_WINE_INVESTIGATED) quest.setStage(player, STAGE_WINE_INVESTIGATED);
    fadeMove(player, () => player.moveTo(CELLAR_INSIDE), null, { changeTick: LOC_FADE_TICKS });
  }

  /** The cellar stairs keep the player below until the wine and the crash are dealt with (Wiki transcript). */
  function handleCellarStairs(event) {
    const { player } = event;
    const stage = stageOf(player);
    event.handled = true;
    if (stage === STAGE_WINE_INVESTIGATED && !hasFlag(player, "wine")) {
      playVariant(player, STRADIUS, "inside-villa-lucens-attempting-to-climb-the-stairs-before-investigating-the-wine");
      return;
    }
    if (stage === STAGE_BODY_FOUND) {
      playVariant(player, STRADIUS, "inside-villa-lucens-attempting-to-climb-the-stairs-after-investigating-the-wine");
      return;
    }
    fadeMove(player, () => player.moveTo(CELLAR_STAIR_OUT), null, {
      changeTick: LOC_FADE_TICKS, eligible: () => stage !== STAGE_WINE_INVESTIGATED || hasFlag(player, "wine"),
    });
  }

  /** The villa's upper floors are off limits until the guards take everyone up (Wiki transcript). */
  function handleVillaStaircase(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (quest.isComplete(player) || stage < STAGE_ENTERED || stage >= STAGE_ACCUSATIONS) return;
    event.handled = true;
    playVariant(player, STRADIUS, "inside-villa-lucens-attempting-to-enter-the-floornumber-uk-2");
  }

  function handleAntiqueWine(event) {
    const { player } = event;
    if (stageOf(player) < STAGE_WINE_REQUEST) return;
    event.handled = true;
    if (hasFlag(player, "wine")) {
      const variant = stageOf(player) >= STAGE_INTERROGATED
        ? "the-investigation-investigating-the-antique-wine"
        : "inside-villa-lucens-attempting-to-investigate-the-antique-wine-again";
      playVariant(player, STRADIUS, variant);
      return;
    }
    player.getMovementQueue().reset();
    Talk.play(player, STRADIUS, "inside-villa-lucens-investigating-the-antique-wine", null, null,
      () => stageOf(player) >= STAGE_WINE_REQUEST);
  }

  function handleClueObject(event, info) {
    const { player } = event;
    if (stageOf(player) < STAGE_INTERROGATED) return;
    event.handled = true;
    setFlag(player, info.flag);
    maybeClueStage(player);
    playVariant(player, STRADIUS, info.variant);
  }

  function handleLooseRocks(event, objectId) {
    const { player } = event;
    const stage = stageOf(player);
    if (stage < STAGE_ACCUSATION_DONE) {
      event.handled = true;
      playVariant(player, HUTZA, "the-backstage-attempting-to-climb-up-the-loose-rocks-before-being-asked-to");
      return;
    }
    event.handled = true;
    const here = player.getLocation();
    // 54720 is climbed eastward from 1468,2918 and 54721 back west; 54722 runs north-south.
    let destination, dir, loops;
    if (objectId === LOOSE_ROCKS_DOWN) {
      const north = here.getY() < 2923;
      destination = [1474, north ? 2924 : 2922]; dir = north ? "south" : "north"; loops = 2;
    } else {
      const east = objectId === LOOSE_ROCKS_FIRST;
      destination = [east ? 1471 : 1468, 2918]; dir = east ? "east" : "west"; loops = 3;
      // Live sets the theatre stage when the player reaches the rocks (1106 tick 6752).
      if (east && stage < STAGE_THEATRE) quest.setStage(player, STAGE_THEATRE);
    }
    const ticks = loops === 3 ? 2 : 1;
    // Keep the runner's logout landing, but never overwrite a newer forced move.
    // Stopping the run releases its exact move slot, so keep the replacement.
    const sameTrip = staying(player), sameTile = aboard(player);
    let climb;
    const crossing = ObstacleRunner.run({ player }, [
      { sound: ROCKS_SOUND, loops, delay: 5 },
      { move: destination, anim: ROCKS_SEQ, speed: [0, ticks * 30], dir, ticks: 0 },
      { run: () => { climb = player.getForceMovement(); } },
      { wait: ticks },
      { run: () => {
        const current = player.getForceMovement();
        const displaced = current && current !== climb;
        if (displaced || !sameTrip() || !sameTile() || stageOf(player) < STAGE_ACCUSATION_DONE) {
          crossing.stop();
          if (displaced) player.setForceMovement(current);
        }
      } },
      { land: destination },
    ], { agility: true });
  }

  function handleCrate(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (stage < STAGE_THEATRE_GUARDS || stage >= STAGE_NAIATLI_ACCUSED) return;
    event.handled = true;
    // 1106 tick 6793 and 1695 tick 6844 both search the crate first, straight after the Costumer's
    // talk, and find the poison: "other clues" can only mean that talk, not the bookshelf and rack.
    if (stage >= STAGE_COSTUMER_MET) {
      playVariant(player, COSTUMER, "the-backstage-searching-the-crate-after-investigating-other-clues");
      return;
    }
    playVariant(player, COSTUMER, "the-backstage-searching-the-crate-before-investigating-other-clues");
  }

  function handleBackstageEntrance(event) {
    const { player } = event;
    const stage = stageOf(player);
    event.handled = true;
    if (stage < STAGE_THEATRE_GUARDS || !hasFlag(player, 'backstage.intro')) {
      playVariant(
        player,
        STRADIUS,
        "the-backstage-attempting-to-enter-through-the-backstage-entrance-before-talking-to-hutza-or-stradius"
      );
      return;
    }
    fadeMove(player, () => player.moveTo(BACKSTAGE_INSIDE), null, {
      changeTick: LOC_FADE_TICKS, eligible: () => hasFlag(player, "backstage.intro"),
    });
  }

  /** The clicked loc's tile: event.location for real clicks, the object's location in tests. */
  function objectTile(event) {
    const location = event.location ?? event.object?.getLocation?.();
    if (!location) return null;
    const x = location.x ?? location.getX?.();
    const y = location.y ?? location.getY?.();
    const z = location.z ?? location.getZ?.();
    return typeof x === "number" && typeof y === "number" ? new Location(x, y, z ?? 0) : null;
  }

  /** The two cache bookshelf placements are either side of the cellar wall; cross to the far side. */
  function handleBookshelfPassage(event) {
    const { player } = event;
    event.handled = true;
    const tile = objectTile(event);
    const source = event.sourceLocation ?? player.getLocation();
    const sourceX = source.x ?? source.getX?.() ?? player.getLocation().getX();
    // Entered from the theatre cellar (east): arrive beside the west shelf, and the reverse.
    player.moveTo(tile && sourceX > tile.getX() ? VILLA_CELLAR_FROM_PASSAGE : THEATRE_CELLAR_FROM_PASSAGE);
  }

  function handleEntryway(event) {
    const { player } = event;
    const tile = objectTile(event);
    const x = tile?.getX() ?? GUEST_ENTRYWAY_TILE.getX();
    const y = tile?.getY() ?? GUEST_ENTRYWAY_TILE.getY();
    const z = tile?.getZ() ?? GUEST_ENTRYWAY_TILE.getZ();
    const source = event.sourceLocation ?? player.getLocation();
    const sourceX = source.x ?? source.getX?.() ?? player.getLocation().getX();
    const stage = stageOf(player);
    const refuse = variant => { event.handled = true; playVariant(player, VILLA_GUARD, variant); };
    // The Villa Guards hold both entryways while the quest is under way (Wiki transcript); before
    // and after it, each is a plain two-tile pass-through (1106 ticks 6983-7088).
    if (stage >= STAGE_ON_STAGE && stage < STAGE_CASE_CLOSED) {
      return refuse("the-stage-attempting-to-go-through-the-guest-entryway");
    }
    if (x === GUEST_ENTRYWAY_TILE.getX() && y === GUEST_ENTRYWAY_TILE.getY()
        && stage >= STAGE_STARTED && !quest.isComplete(player)) {
      return refuse(sourceX > x && stage >= STAGE_ENTERED
        ? "getting-inside-the-villa-exiting-via-guest-entrance"
        : "getting-inside-the-villa-attempting-to-enter-through-the-guest-entrance");
    }
    if (x === THEATRE_ENTRYWAY_X && sourceX < x && !quest.isComplete(player)
        && stage >= STAGE_ENTERED && stage < STAGE_ON_STAGE) {
      return refuse("inside-villa-lucens-attempting-to-enter-the-theatre");
    }
    event.handled = true;
    player.moveTo(new Location(sourceX <= x ? x + 1 : x - 1, y, z));
  }

  function passInterrogationDoor(event) {
    const { player } = event;
    const tile = objectTile(event);
    if (!tile) return;
    const here = player.getLocation();
    if (Math.abs(here.getX() - tile.getX()) > 1 || Math.abs(here.getY() - tile.getY()) > 1) return;
    event.handled = true;
    const inside = here.getY() <= tile.getY();
    player.moveTo(new Location(tile.getX(), inside ? tile.getY() + 1 : tile.getY(), tile.getZ()));
  }

  function handleFancyChest(event) {
    const { player } = event;
    event.handled = true;
    if (!quest.isComplete(player)) {
      if (stageOf(player) < STAGE_ADALA_GONE) {
        playVariant(player, STRADIUS, "inside-villa-lucens-attempting-to-open-the-fancy-chest");
      }
      return;
    }
    if (hasFlag(player, "chest.opened")) return;
    if (!hasItem(player, CHEST_KEY)) {
      playVariant(player, STRADIUS, "inside-villa-lucens-attempting-to-open-the-fancy-chest");
      return;
    }
    removeItems(player, CHEST_KEY);
    setFlag(player, "chest.opened");
    player.getPacketSender().sendVarbit(VARBIT_ATES_PIECE_HUNT, 1);
    playVariant(player, STRADIUS, "post-quest-dialogue-opening-the-chest");
  }

  function handleFountain(event) {
    const { player } = event;
    if (!quest.isComplete(player) || !hasFlag(player, "chest.opened") || hasFlag(player, "icon.found")) return;
    event.handled = true;
    playVariant(player, STRADIUS, "post-quest-dialogue-searching-the-south-western-fountain");
  }

  function handleStatue(event) {
    const { player } = event;
    if (!hasItem(player, ICON)) return;
    event.handled = true;
    playVariant(player, COSTUMER, "post-quest-dialogue-activating-the-aldarin-statue");
  }

  function handleObjectInteraction(event) {
    const { player } = event;
    if (!player) return;
    const objectId = event.definition?.id ?? event.objectId;
    if (QUEST_LOC_IDS.has(objectId) && Talk.busy(player)) { event.handled = true; return; }
    switch (objectId) {
      case HOUSE_WINDOW:
        return handleHouseWindow(event);
      case WARDROBE_UNIFORM:
      case WARDROBE_UNIFORM_TAKE:
        return handleWardrobe(event);
      case CELLAR_ENTRANCE:
        return handleCellarEntrance(event);
      case ANTIQUE_WINE:
        return handleAntiqueWine(event);
      case JUG:
        return handleClueObject(event, { flag: "clue.jug", variant: "the-investigation-investigating-jug" });
      case BROKEN_POTTERY:
        return handleClueObject(event, { flag: "clue.pottery", variant: "the-investigation-investigating-broken-pottery" });
      case WINE_STORAGE:
        return handleClueObject(event, { flag: "clue.storage", variant: "the-investigation-investigating-wine-storage" });
      case SMALL_BOX:
        return handleClueObject(event, { flag: "clue.box", variant: "the-investigation-investigating-small-box" });
      case BROKEN_STOOL:
        return handleClueObject(event, { flag: "clue.stool", variant: "the-investigation-investigating-broken-stool" });
      case CELLAR_STAIR_EXIT_VILLA:
        return handleCellarStairs(event);
      case CELLAR_STAIR_EXIT_BACKSTAGE:
        event.handled = true;
        fadeMove(player, () => player.moveTo(THEATRE_OUTSIDE), null, { changeTick: LOC_FADE_TICKS });
        return;
      case VILLA_STAIRCASE_UP:
        return handleVillaStaircase(event);
      case COSTUME_RACK:
        if (stageOf(player) < STAGE_THEATRE_GUARDS || stageOf(player) >= STAGE_NAIATLI_ACCUSED) return;
        event.handled = true;
        setFlag(player, "backstage.clothing");
        maybeBackstageStage(player);
        playVariant(player, COSTUMER, "the-backstage-searching-the-costume-rack");
        return;
      case BACKSTAGE_ENTRANCE:
        return handleBackstageEntrance(event);
      case LOOSE_ROCKS_FIRST:
      case LOOSE_ROCKS_SECOND:
      case LOOSE_ROCKS_DOWN:
        return handleLooseRocks(event, objectId);
      case BOOKSHELF_CLOSED:
      case BOOKSHELF_OPEN:
        if (stageOf(player) < STAGE_THEATRE_GUARDS || stageOf(player) >= STAGE_NAIATLI_ACCUSED) return;
        event.handled = true;
        setFlag(player, "backstage.bookshelf");
        maybeBackstageStage(player);
        playVariant(player, COSTUMER, "the-backstage-searching-the-bookshelf");
        return;
      case BOOKSHELF_PASSAGE:
        return handleBookshelfPassage(event);
      case CRATE_POISON:
        return handleCrate(event);
      case FANCY_CHEST:
        return handleFancyChest(event);
      case FOUNTAIN:
      case FOUNTAIN_SEARCH:
        return handleFountain(event);
      case STATUE_INACTIVE:
        return handleStatue(event);
      case ENTRYWAY:
        return handleEntryway(event);
      case INTERROGATION_DOOR:
        if (stageOf(player) === STAGE_ARRESTED) {
          event.handled = true;
          playVariant(player, HUTZA_2, "inside-villa-lucens-attempting-to-open-the-room-s-door-before-finishing-the-conversation");
          return;
        }
        // 1106 ticks 6296-6308: after the questioning the player walks out of the room on foot.
        // The live room is an instance with the doorway clear; the world door stays shut, so step through it.
        return passInterrogationDoor(event);
      default:
        return;
    }
  }

  // ==========================================================================
  // Login / logout
  // ==========================================================================

  function handleLogin({ player }) {
    cullLeakedSpawns(player);
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) !== 1) {
      player.setAttribute(STAGE_VERSION_ATTRIBUTE, 1);
      const mapped = { 4: 6, 10: 12, 12: 14, 14: 15, 21: 22, 32: 33, 33: 34, 34: 36, 38: 40 }[stageOf(player)];
      if (mapped != null) quest.setStage(player, mapped);
    }
    // An interrupted fight resumes from its earned checkpoint, without a free victory.
    endFight(player, 0);
    syncVarbits(player);
    syncSpawns(player);
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    letGo(player);
    clearChangingBookshelf(player);
    removeAllSpawns(player);
    Scenes.end(player, true); Scenes.cancel(player);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, handle) {
    const stage = handle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I posed as a butler at Villa Lucens and helped the guards</str>",
        "<str>investigate Livius' murder, proving it was Naiatli.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_ON_STAGE) {
      return [
        "<str>I searched the backstage area and deduced that Naiatli killed Livius.</str>",
        "I went on <col=800000>stage</col> to confront her. When it is done, I",
        "should discuss things with <col=800000>Stradius</col> and <col=800000>Hutza</col>.",
      ];
    }
    if (stage >= STAGE_BACKSTAGE_DONE) {
      return [
        "<str>I searched the backstage area and found the poison, the passage and</str>",
        "<str>Naiatli's wine-stained costume.</str>",
        "Tell <col=800000>Stradius</col> and <col=800000>Hutza</col> who I believe did it.",
      ];
    }
    if (stage >= STAGE_THEATRE) {
      return [
        "<str>The play went ahead and I took the cliff path to the theatre.</str>",
        "Search the <col=800000>backstage area</col> for any new clues.",
      ];
    }
    if (stage >= STAGE_ADALA_GONE) {
      return [
        "<str>I accused Adala of the murder; she admitted the theft, not the</str>",
        "<str>murder, and was escorted away.</str>",
        "Speak to <col=800000>Stradius</col> and <col=800000>Hutza</col> about what to do next.",
      ];
    }
    if (stage >= STAGE_ACCUSATIONS) {
      return [
        "<str>The guards gathered the suspects upstairs.</str>",
        "Question everyone, then decide who to <col=800000>accuse</col>.",
      ];
    }
    if (stage >= STAGE_EVIDENCE) {
      return [
        "<str>I gave the guards the note, contract, flask and labels.</str>",
        "Tell them I am ready to make an <col=800000>accusation</col>.",
      ];
    }
    if (stage >= STAGE_PICKPOCKET) {
      return [
        "<str>The guards let me pickpocket the suspects for evidence.</str>",
        "Pick the pockets and inspect what I find.",
      ];
    }
    if (stage >= STAGE_REPORTED) {
      return [
        "<str>I reported my cellar findings to the guards.</str>",
        "They suggested searching the suspects' <col=800000>pockets</col>.",
      ];
    }
    if (stage >= STAGE_CELLAR_DONE) {
      return [
        "<str>I examined the cellar crime scene and the body.</str>",
        "Tell <col=800000>Stradius</col> and <col=800000>Hutza</col> what I found.",
      ];
    }
    if (stage >= STAGE_INTERROGATED) {
      return [
        "<str>The guards let me help investigate Livius' murder.</str>",
        "Search the <col=800000>wine cellar</col> for clues.",
      ];
    }
    if (stage >= STAGE_ARRESTED) {
      return [
        "<str>I found a body in the wine cellar and was arrested.</str>",
        "Talk my way out of it with <col=800000>Stradius</col> and <col=800000>Hutza</col>.",
      ];
    }
    if (stage >= STAGE_BODY_FOUND) {
      return [
        "<str>I heard a crash in the cellar and found a body.</str>",
        "Check on the <col=800000>man</col> on the floor.",
      ];
    }
    if (stage >= STAGE_WINE_INVESTIGATED) {
      return [
        "<str>I found the Principum Red but spilled it at a crash.</str>",
        "Investigate the <col=800000>noise</col> in the cellar.",
      ];
    }
    if (stage >= STAGE_WINE_REQUEST) {
      return [
        "<str>Patzi asked me to fetch him a glass of Principum Red.</str>",
        "Find the <col=800000>wine</col> in the cellar.",
      ];
    }
    if (stage >= STAGE_MET_GUESTS) {
      return [
        "<str>I met the host and the guests for Patzi.</str>",
        "Tell <col=800000>Patzi</col> what I learnt.",
      ];
    }
    if (stage >= STAGE_PATZI_INSIDE) {
      return [
        "<str>I entered Villa Lucens as a butler.</str>",
        "Meet the <col=800000>host</col> and the <col=800000>guests</col>.",
      ];
    }
    if (stage >= STAGE_ENTERED) {
      return [
        "<str>I entered Villa Lucens as a butler.</str>",
        "Find <col=800000>Patzi</col> inside.",
      ];
    }
    if (stage >= STAGE_UNIFORM_WORN) {
      return [
        "<str>I have the butler's uniform.</str>",
        "Wear it and talk to the <col=800000>head butler</col> at the staff entrance.",
      ];
    }
    if (stage >= STAGE_ADALA_INSIDE) {
      return [
        "<str>I showed Patzi the uniform and Adala headed inside.</str>",
        "Follow the hedge to the <col=800000>staff entrance</col>.",
      ];
    }
    if (stage >= STAGE_UNIFORM) {
      return [
        "<str>I stole a butler's uniform from a villa to the north.</str>",
        "Return to <col=800000>Patzi</col>.",
      ];
    }
    if (stage >= STAGE_WINDOW) {
      return ["I broke into the villa through the window.", "Take a <col=800000>uniform</col> from the wardrobe."];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>Patzi asked me to help him sneak into Villa Lucens as a butler.</str>",
        "Find a spare <col=800000>butler's uniform</col> in the villa to the north.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Patzi</col> outside",
      "<col=800000>Villa Lucens</col> on <col=800000>Aldarin</col>.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.THIEVING, 10000);
    skills.addExperiences(Skill.AGILITY, 7500);
    skills.addExperiences(Skill.CRAFTING, 5000);
    removeItems(player, PROP_SWORD);
    player.getPacketSender().sendVarbit(VARBIT_ALDARIN_PENDANT, statueActivated(player) ? 1 : 0);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  for (const flag of [...FLAG_NAMES, ...NON_BIT_FLAGS, "mask", "fight.outcome", "fight.step"]) {
    api.persistAttribute(flagKey(flag));
  }

  api.persistAttribute(GEAR_ATTRIBUTE, null);
  api.persistAttribute(VILLA_GEAR_ATTRIBUTE, null);
  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, 0);
  api.persistAttribute(FINAL_FIGHT_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "death_on_the_isle",
    name: "Death on the Isle",
    varpId: 4401,
    varbitId: STAGE_VARBIT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    questPoints: 2,
    scrollItemId: MASKS[0],
    xpRewards: [
      { skillId: Skill.THIEVING.getIndex(), amount: 10000, label: "Thieving" },
      { skillId: Skill.AGILITY.getIndex(), amount: 7500, label: "Agility" },
      { skillId: Skill.CRAFTING.getIndex(), amount: 5000, label: "Crafting" },
    ],
    // The scroll's own lines (1106 tick 6964, interface 153).
    otherRewards: ["Ability to use a Costume", "Needle"],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcInteraction(handleNpcInteraction);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemAction(handleItemAction);
  api.onNpcDialogueCondition(answerCondition);
  shutRemoteSupplies(api, heldInVilla);
  api.onCustomEvent("npc-dialogue:menu", Talk.check);
  api.onCustomEvent("npc-dialogue:menu", costumerMenu);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", Talk.hold);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:line", Talk.hold);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("interface:opened", Talk.windowOpened);
  api.onCustomEvent("player:input", Talk.answered);
  api.onCustomEvent("player:input", castClick);
  api.onCustomEvent("interface:opened", coverFade);
  holdSceneClicks(api, inFade, letGo);
  api.onCustomEvent("death-on-the-isle:aldarin-statue", (request) => { request.found = statueActivated(request.player); });
  api.onCustomEvent("npc-dialogue:hook", handleHook);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onNpcBeforeDeath(preventAdalaDeath);
  api.onCombatHitResolved(fightHit);
  api.onCustomEvent("combat:hit-landed", fightHitLanded);
  // Outranks weapon resolvers (twin weapons, macuahuitl), which load earlier from plugins/combat and plugins/items.
  api.registerArea(new SceneRooms([TOP_FLOOR_BOUNDS, THEATRE_BOUNDS].map((bounds) => new Boundary(...bounds))));
  api.registerCombatMethodResolver({ resolve: resolveStageCombat, overridesWeapon: true });
  api.onPlayerBeforeDeath(handlePlayerBeforeDeath);
  api.onCustomEvent("items-kept-on-death:notice", deathNotice);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
