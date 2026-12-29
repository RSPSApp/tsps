/**
 * Forgettable Tale... (members).
 *
 * The words come from the "Forgettable Tale..." transcript page; this plugin supplies the
 * variant selectors, the prose-condition answers, the Kelda hops patch, the Kelda stout's place in
 * the Brewing plugin's Keldagrim vat, the Red Axe tunnel sequence, the memory-wipe cutscene and the
 * reward.
 *
 * Its talks end with their player (../forgettabletale/Talk.ForgettableTale.js) and have live's words where a recording has
 * other ones than the transcript (../forgettabletale/Lines.ForgettableTale.js).
 *
 * The stage numbers below are durable plugin stages. nativeProgress maps them to
 * the native cache phases; see docs/quests/native-quest-state-a.md.
 *
 * Stage varbit: 822 "forget_quest" (varp 521, bits 0-7). The value order below is this
 * plugin's own; no cache consumer of 822 exists beyond the quest list. The sibling bits of
 * varp 521 are driven the way the cache expects:
 *   823 forget_farming (0-3 weeds->raked, 4-7 growing, 8 grown), 825 forget_boarding_removed,
 *   826/827/828 forget_seed2/3/4_given (rowdy/Gauss/Khorvak), 829/830/831 ..._told (he has been asked),
 *   833/834/835 forget_room2_bookcase/paper1/paper2, 837 forget_region_status,
 *   838 forget_beer_given. The Keldagrim vat and barrel (736 brewing_vat_varbit_1, 738
 *   brewing_barrel_varbit_1) are the Brewing plugin's: the quest allows the Kelda hops in and gives
 *   their brew time ("brewing:quest-brew"), sends its line when the stout has brewed
 *   ("brewing:brewed") and moves on when it is in the barrel and poured ("brewing:valve",
 *   "brewing:poured"). A save from before that kept the vat in the quest's own attributes; the first
 *   login hands it to Brewing ("brewing:migrate").
 *
 * Stages (varbit 822): 1 started, 2 dwarf told, 3 beer given + first seed, 4 four seeds,
 * 5 Rind asked, 6 seeds planted, 7 hops harvested, 8 stout brewed, 9 stout collected,
 * 10 story heard, 11 Veldaban briefed, 12 boarding removed, 13 tunnel entered, 14 eavesdropped,
 * 15 archive searched, 16 memory wiped, 17 Veldaban told, 18 complete.
 *
 * Source: OSRS Wiki "Forgettable Tale...", its Quick guide and Transcript page; RuneLite
 * Quest Helper for tiles; the cache for every id and varbit.
 *
 * Gaps / approximations:
 *  - The tunnel's three chasms reuse one map square (the machinery, the start box and the cart as the map places
 *    them); the platforms' boxes and return carts are not on the map and are shown to the player on a platform
 *    (forgettabletale/Junctions.ForgettableTale.js has the puzzle, its sources and its Ours). The ride is a move
 *    straight to its end, without the track glide; a dead end or an unturned junction leaves the player at the
 *    start with the transcript's line. Room 3's swapped machinery and box, the junction locs turning and the
 *    camera pans are not shown. Ours: an emptied start box searched by a player short of the chasm's stones,
 *    carried or banked (a death), gives its stones again and fills the platform boxes back up, the old ones going
 *    from the inventory and bank; the machinery counts no more stones than the chasm's searched boxes gave.
 *  - Once the director has the boarding removed, the station's southern cart rides into the tunnel
 *    as recorded.
 *  - Cutscenes play their transcript lines and move the player; no camera/interface effects.
 *  - The Keldagrim pot and rake ground spawns are the world's; a beer glass must be brought
 *    (pouring the barrel needs one).
 *  - The King's Axe Inn barman's and the Laughing Miner barmaid's after-brewing talks are this quest's page, so
 *    this plugin sells their drinks there, at the prices of their own pages.
 *  - Kelda hops grow and the stout ferments in 15 minutes (the Wiki's 15-20); agent:advance-time
 *    moves both.
 */
module.exports = function registerForgettableTaleQuest(api) {
  const { giveReward } = require("../QuestRuntime");
  const {
    Equipment,
    ItemIdentifiers,
    ItemDefinition,
    Location,
    MapObjects,
    NpcIdentifiers,
    ObjectDefinition,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const { registerQuest, loadTranscripts, startTranscript, questStartMessage } = require("../QuestRuntime");
  const Junctions = require("../forgettabletale/Junctions.ForgettableTale");
  const createPlantGrowth = require("../PlantGrowth.Quests");
  const { amountAnywhere } = require("../OwnedItems.Quests");
  const createTalks = require("../forgettabletale/Talk.ForgettableTale");
  const createLines = require("../forgettabletale/Lines.ForgettableTale");
  const { talkMaySetOff } = require("../../world/LastClick");

  const PAGE = "Forgettable Tale...";

  // ==========================================================================
  // Ids
  // ==========================================================================

  const COMMANDER_VELDABAN = NpcIdentifiers.COMMANDER_VELDABAN; // 2228
  const COMMANDER_VELDABAN_2 = NpcIdentifiers.COMMANDER_VELDABAN_2; // 6045, the Keldagrim spawn
  const VELDABAN_IDS = new Set([COMMANDER_VELDABAN, COMMANDER_VELDABAN_2]);
  const GIANT_DWARF_STAGE_ATTRIBUTE = "quest.giant_dwarf.stage";
  const BETWEEN_A_ROCK_STAGE_ATTRIBUTE = "quest.between_a_rock.stage";
  const BETWEEN_A_ROCK_ASSEMBLE_STAGE = 80; // from here Khorvak has schematics for it
  const GIANT_DWARF_PAGE = "The Giant Dwarf";
  const DIRECTOR_VARIANT = "the-head-of-a-dwarf-talking-to-a-company-director";
  const GIANT_STARTED_STAGE = 5;
  const GIANT_COMPLETE_STAGE = 50;

  const DRUNKEN_DWARF = NpcIdentifiers.DRUNKEN_DWARF; // 322, random-event twin
  const DRUNKEN_DWARF_2 = NpcIdentifiers.DRUNKEN_DWARF_2; // 2408
  const DRUNKEN_DWARF_4 = NpcIdentifiers.DRUNKEN_DWARF_4; // 2429, cutscene twin
  const DRUNKEN_DWARF_5 = NpcIdentifiers.DRUNKEN_DWARF_5; // 4305
  // dwarf_city_drunken_dwarf_multi, the NPC actually spawned in east Keldagrim.
  const DRUNKEN_DWARF_KELDAGRIM = 3198;
  const DRUNKEN_DWARF_IDS = new Set([
    DRUNKEN_DWARF,
    DRUNKEN_DWARF_2,
    DRUNKEN_DWARF_4,
    DRUNKEN_DWARF_5,
    DRUNKEN_DWARF_KELDAGRIM,
  ]);

  const RED_AXE_DIRECTOR_CUTSCENE = NpcIdentifiers.RED_AXE_DIRECTOR; // 2227
  const CUTSCENE_PATRON = 2425; // forget_cutscene_patron2

  const RIND = NpcIdentifiers.RIND_THE_GARDENER; // 2375
  const ELSTAN = NpcIdentifiers.ELSTAN; // 2663
  const BARMAID = NpcIdentifiers.BARMAID; // 2383, the Laughing Miner
  const BARMAN = NpcIdentifiers.BARMAN_2; // 2384, the King's Axe Inn
  const ROWDY_DWARF = NpcIdentifiers.ROWDY_DWARF; // 2393
  const ROWDY_DWARF_2 = NpcIdentifiers.ROWDY_DWARF_2; // 2430
  const ROWDY_IDS = new Set([ROWDY_DWARF, ROWDY_DWARF_2]);
  const GAUSS = NpcIdentifiers.GAUSS; // 2402
  const GAUSS_2 = NpcIdentifiers.GAUSS_2; // 2428
  const GAUSS_IDS = new Set([GAUSS, GAUSS_2]);
  const KHORVAK = NpcIdentifiers.KHORVAK_A_DWARVEN_ENGINEER; // 4895
  const CONDUCTOR_IDS = new Set([
    NpcIdentifiers.CART_CONDUCTOR, // 2385
    NpcIdentifiers.CART_CONDUCTOR_2, // 2386
    NpcIdentifiers.CART_CONDUCTOR_3, // 2387
    NpcIdentifiers.CART_CONDUCTOR_4, // 2388
    NpcIdentifiers.CART_CONDUCTOR_5, // 2389
    NpcIdentifiers.CART_CONDUCTOR_6, // 2390
    NpcIdentifiers.CART_CONDUCTOR_7, // 2391
    NpcIdentifiers.CART_CONDUCTOR_8, // 2392
  ]);
  const DIRECTOR_IDS = new Set([
    NpcIdentifiers.PURPLE_PEWTER_DIRECTOR_3, // 5998
    NpcIdentifiers.BLUE_OPAL_DIRECTOR_2, // 5999
    NpcIdentifiers.YELLOW_FORTUNE_DIRECTOR_2, // 6000
    NpcIdentifiers.GREEN_GEMSTONE_DIRECTOR_2, // 6021
    NpcIdentifiers.WHITE_CHISEL_DIRECTOR_2, // 6022
    NpcIdentifiers.SILVER_COG_DIRECTOR_2, // 6023
    NpcIdentifiers.BROWN_ENGINE_DIRECTOR_2, // 6024
  ]);
  const DIRECTOR_NAMES = [
    "Purple Pewter Director",
    "Blue Opal Director",
    "Yellow Fortune Director",
    "Green Gemstone Director",
    "White Chisel Director",
    "Silver Cog Director",
    "Brown Engine Director",
  ];

  /** The people whose Talk-to is the quest's while it has a line for them. */
  const OWN_TALKERS = [
    "Commander Veldaban", "Rind the gardener", "Elstan", "Rowdy dwarf", "Gauss", "Khorvak, a dwarven engineer", "Barmaid", "Barman",
    "Cart conductor", ...DIRECTOR_NAMES,
  ];

  const KELDA_SEED = ItemIdentifiers.KELDA_SEED; // 6112
  const KELDA_HOPS = ItemIdentifiers.KELDA_HOPS; // 6113
  const KELDA_STOUT = ItemIdentifiers.KELDA_STOUT; // 6118
  const SQUARE_STONE_YELLOW = ItemIdentifiers.SQUARE_STONE; // 6119, yellow marking
  const SQUARE_STONE_GREEN = ItemIdentifiers.SQUARE_STONE_2; // 6120, green marking
  const LETTER = ItemIdentifiers.LETTER_3; // 6121, for Elstan of Falador
  const BEER = ItemIdentifiers.BEER; // 1917
  const BEER_2 = ItemIdentifiers.BEER_2; // 1918
  const BEER_GLASS = ItemIdentifiers.BEER_GLASS; // 1919
  const QUEST_BEER_GLASS = ItemIdentifiers.BEER_GLASS_3; // 6123
  const DWARVEN_STOUT = ItemIdentifiers.DWARVEN_STOUT; // 1913
  const COINS = ItemIdentifiers.COINS; // 995
  const KEBAB = ItemIdentifiers.KEBAB; // 1971
  const RAKE = ItemIdentifiers.RAKE; // 5341
  const SEED_DIBBER = ItemIdentifiers.SEED_DIBBER; // 5343
  const MARRENTILL_SEED = ItemIdentifiers.MARRENTILL_SEED; // 5292
  const DWARVEN_STOUT_M = ItemIdentifiers.DWARVEN_STOUT_M_; // 5747
  const COMPOST_IDS = new Set([
    ItemIdentifiers.COMPOST,
    ItemIdentifiers.COMPOST_2,
    ItemIdentifiers.SUPERCOMPOST,
    ItemIdentifiers.SUPERCOMPOST_2,
  ]);

  const KELDA_PATCH_MULTILOC = 8877; // farming_hops_patch_keldagrim, varbit-823 multiloc
  const KELDA_PATCH_TRANSFORMS = new Set([
    ObjectIdentifiers.KELDA_HOPS_PATCH, // 8861
    ObjectIdentifiers.KELDA_HOPS_PATCH_2, // 8862
    ObjectIdentifiers.KELDA_HOPS_PATCH_3, // 8863
    ObjectIdentifiers.KELDA_HOPS_PATCH_4, // 8864
    ObjectIdentifiers.KELDA_HOPS, // 8865
    ObjectIdentifiers.KELDA_HOPS_2, // 8866
    ObjectIdentifiers.KELDA_HOPS_3, // 8867
    ObjectIdentifiers.KELDA_HOPS_4, // 8868
    ObjectIdentifiers.KELDA_HOPS_5, // 8869
  ]);

  const DWARVEN_MACHINERY = ObjectIdentifiers.DWARVEN_MACHINERY; // 8878, Control
  const ROOM_BOX = ObjectIdentifiers.BOX; // 8879, Search
  const PUZZLE_ENTRANCE = ObjectIdentifiers.CAVE_ENTRANCE_36; // 8881, Go-through
  const PUZZLE_EXIT = ObjectIdentifiers.CAVE_ENTRANCE_37; // 8882
  const STORY_EXIT_PREV = ObjectIdentifiers.CAVE_ENTRANCE_38; // 8883, Enter
  const STORY_EXIT_NEXT = ObjectIdentifiers.CAVE_ENTRANCE_39; // 8884, Enter
  const TUNNEL_CART = ObjectIdentifiers.TRAIN_CART_5; // 8924, Ride/Return
  const TUNNEL_RETURN_CART = ObjectIdentifiers.TRAIN_CART_6; // 8925, Ride
  const BOOKCASE = ObjectIdentifiers.BOOKCASE_37; // 8910, Search
  const CRATE_ADMIN = ObjectIdentifiers.CRATE_73; // 8914, Search
  const CRATE_LETTER = ObjectIdentifiers.CRATE_74; // 8915, Search
  const CRATE_REPORT = ObjectIdentifiers.CRATE_75; // 8916, Search
  const BOARDED_TUNNEL = 8885; // keldagrim_boardedupdoor_multi, varbit-825 multiloc

  // Every object this quest owns, so the global object handler can bail immediately.
  const QUEST_OBJECT_IDS = new Set([
    KELDA_PATCH_MULTILOC,
    ...[...KELDA_PATCH_TRANSFORMS],
    DWARVEN_MACHINERY,
    ROOM_BOX,
    PUZZLE_ENTRANCE,
    PUZZLE_EXIT,
    STORY_EXIT_PREV,
    STORY_EXIT_NEXT,
    TUNNEL_CART,
    TUNNEL_RETURN_CART,
    BOOKCASE,
    CRATE_ADMIN,
    CRATE_LETTER,
    CRATE_REPORT,
  ]);

  // ==========================================================================
  // Varbits, stages, state
  // ==========================================================================

  const VARP_FORGET = 521;
  const VARBIT_STAGE = 822; // forget_quest
  const VARBIT_FARMING = 823; // forget_farming
  const VARBIT_BOARDING = 825; // forget_boarding_removed
  const VARBIT_SEED2_GIVEN = 826; // rowdy dwarf
  const VARBIT_SEED3_GIVEN = 827; // Gauss
  const VARBIT_SEED4_GIVEN = 828; // Khorvak
  const VARBIT_SEED2_TOLD = 829;
  const VARBIT_SEED3_TOLD = 830;
  const VARBIT_SEED4_TOLD = 831;
  const VARBIT_ROOM_BOOKCASE = 833;
  const VARBIT_ROOM_PAPER1 = 834;
  const VARBIT_ROOM_PAPER2 = 835;
  const VARBIT_REGION_STATUS = 837;
  const VARBIT_BEER_GIVEN = 838;

  const STAGE_STARTED = 1;
  const STAGE_DWARF_TOLD = 2;
  const STAGE_BEER_GIVEN = 3;
  const STAGE_SEEDS_GATHERED = 4;
  const STAGE_RIND_ASKED = 5;
  const STAGE_PLANTED = 6;
  const STAGE_HOPS_HARVESTED = 7;
  const STAGE_BREWED = 8;
  const STAGE_STOUT_COLLECTED = 9;
  const STAGE_STORY_HEARD = 10;
  const STAGE_VELDABAN_BRIEFED = 11;
  const STAGE_TUNNEL_OPENED = 12;
  const STAGE_TUNNEL_ENTERED = 13;
  const STAGE_EAVESDROPPED = 14;
  const STAGE_LIBRARY_SEARCHED = 15;
  const STAGE_WITNESSED = 16;
  const STAGE_REPORTED = 17;
  const STAGE_COMPLETE = 18;

  // Where in the tunnel the player has got to. Rooms 1, 3 and 5 are the chasms.
  const ROOM_CHASM_1 = 1;
  const ROOM_LISTENING = 2;
  const ROOM_CHASM_3 = 3;
  const ROOM_LIBRARY = 4;
  const ROOM_CHASM_5 = 5;
  const ROOM_DONE = 6;
  const CHASM_OF_ROOM = new Map([[ROOM_CHASM_1, 1], [ROOM_CHASM_3, 3], [ROOM_CHASM_5, 5]]);
  // The chasm's boxes searched: forget_start_emptied (863), forget_box1_emptied (864), forget_box2_emptied (865).
  const BOX_START = 1;
  const VARBIT_START_EMPTIED = 863;
  // The exits recorded in rsprox.com 327b24a2 (Oks at lines 11004 and 22163), for a save from before the puzzle.
  const ROOM_1_EXIT = [2, 0, 2, 0, 0, 1, 1, 0];
  const ROOM_5_EXIT = [1, 1, 0, 2, 0, 1, 0, 2, 0, 0, 1, 0, 0, 2, 0, 0, 2, 0, 0];

  // The drinks the after-brewing talks sell (the barman's and the barmaid's own pages' prices) and their coin checks.
  const PUB_SALES = new Map([
    ["hJfg_e", [ItemIdentifiers.BEER, 1]],
    ["4vwQGf", [ItemIdentifiers.DWARVEN_STOUT, 2]],
    ["8XPkJA", [ItemIdentifiers.JUG_OF_WINE, 10]],
    ["S3CE3e", [ItemIdentifiers.BEER, 2]],
    ["XTQqay", [ItemIdentifiers.STEW, 20]],
  ]);
  /** step -> [coins, whether the step is "has at least"]. */
  const PUB_COIN_CHECKS = new Map([
    ["m-JhT4", [1, true]], ["XypKZr", [1, false]],
    ["hAn9RW", [2, true]], ["iGdSGN", [2, false]],
    ["ZwNKQH", [10, true]], ["qJqUrc", [10, false]],
    ["fCZQTE", [2, true]], ["zaeaii", [2, false]],
    ["-_vFfT", [20, true]], ["9cbQ2e", [20, false]],
  ]);
  // The tunnel's message steps live shows as a message box, not in the chat (rsprox.com 327b24a2, 3038ef54 and
  // 179baf67: message_game type=mesbox): the boxes' finds and the cart back.
  const MESBOX_STEPS = new Set([
    "RDcS9J", "E1ZcJb", "2VfjDw", // Room 1's boxes
    "4qqvrt", "e5qvSn", "s2dOeF", // Room 3's
    "zkoBxY", "TbLnAO", "b5aNy5", // Room 5's
    "VgFeiM", // "You take the minecart back to the start point."
  ]);

  // The Keldagrim vat's Kelda stout values (cache: brewing_vat_1's multiloc table).
  const VAT_WATER = 1;
  const VAT_MALT = 2;
  const VAT_HOPS = 68;
  const VAT_BREWED = 71;
  const BREWERY = "keldagrim";
  const KELDA_BREW = "kelda-stout";

  const SEED_BASE = 1;
  const SEED_ROWDY = 2;
  const SEED_GAUSS = 4;
  const SEED_KHORVAK = 8;
  const ALL_SEEDS = SEED_BASE | SEED_ROWDY | SEED_GAUSS | SEED_KHORVAK;

  const LIB_ADMIN = 1;
  const LIB_LETTER = 2;
  const LIB_REPORT = 4;
  const LIB_BOOK = 8;
  const LIB_ALL = LIB_ADMIN | LIB_LETTER | LIB_REPORT | LIB_BOOK;

  const LETTER_NONE = -1; // nothing saved: he has not asked, or has been told no
  const LETTER_OFFERED = 0; // the player has taken it on
  const LETTER_DELIVERED = 1;
  const LETTER_REFUSED = 2;
  const LETTER_REWARDED = 3;

  const SEEDS_ATTRIBUTE = "quest.forgettable_tale.seeds";
  const FARMING_ATTRIBUTE = "quest.forgettable_tale.farming";
  const PLANT_TIME_ATTRIBUTE = "quest.forgettable_tale.plant-time";
  /** Which of the three drinking buddies have been asked for their seed (their SEED_ bits). */
  const ASKED_ATTRIBUTE = "quest.forgettable_tale.seeds-asked";
  /** The drunken dwarf has his stout, and his tale has not been heard to its end. */
  const TALE_ATTRIBUTE = "quest.forgettable_tale.tale-begun";
  // A save from before Brewing kept the Keldagrim vat here; only read to hand it over (migrateBrewing).
  const VAT_ATTRIBUTE = "quest.forgettable_tale.vat";
  const VAT_WATER_ATTRIBUTE = "quest.forgettable_tale.vat-water";
  const VAT_MALT_ATTRIBUTE = "quest.forgettable_tale.vat-malt";
  const BREW_TIME_ATTRIBUTE = "quest.forgettable_tale.brew-time";
  const BARREL_ATTRIBUTE = "quest.forgettable_tale.barrel";
  const BOARDING_ATTRIBUTE = "quest.forgettable_tale.boarding";
  const BEER_ATTRIBUTE = "quest.forgettable_tale.beer-given";
  const LETTER_ATTRIBUTE = "quest.forgettable_tale.letter";
  const LIBRARY_ATTRIBUTE = "quest.forgettable_tale.library";
  // Before the junction puzzle: the tunnel's progress as one number (0-7); read once, to move a save on.
  const LEGACY_PUZZLE_ATTRIBUTE = "quest.forgettable_tale.puzzle";
  const ROOM_ATTRIBUTE = "quest.forgettable_tale.tunnel-room";
  const BOXES_ATTRIBUTE = "quest.forgettable_tale.tunnel-boxes";
  const REQUEST_ATTRIBUTE = "quest.forgettable_tale.item-request";
  const REQUEST_TIME_ATTRIBUTE = "quest.forgettable_tale.item-request-at";
  const STOUT_ATTRIBUTE = "quest.forgettable_tale.had-stout";
  const CONDUCTOR_ATTRIBUTE = "quest.forgettable_tale.conductor";
/** Set when the Red Axe scene has ended: live sends 105 while it plays and 110 after (rsprox 921059 ticks 15428 and 15556, 911712). */
const OVERHEARD_ATTRIBUTE = "quest.forgettable_tale.overheard";
const LISTENING_VARIANT = "exploring-the-closed-tunnel-room-2-listening-in-on-the-red-axe";
const DEEPER_VARIANT = "exploring-the-closed-tunnel-room-4-entering-the-next-room";

  const HOP_GROWTH_MS = 15 * 60 * 1000; // wiki: 15-20 minutes
  const BREW_TIME_MS = 15 * 60 * 1000; // wiki: 15-20 minutes

  // Wiki (Forgettable Tale..., revid 15413443): "wait a few minutes and talk to him again for a different request".
  const REQUEST_TIME_MS = 5 * 60 * 1000; // ours: the Wiki gives no number

  const PATCH_TILES = [];
  for (let x = 2853; x <= 2856; x++) {
    for (let y = 10203; y <= 10206; y++) PATCH_TILES.push([x, y]);
  }
  const BOARDING_TILE = [2926, 10158, 0];
  const DWARF_HOUSE_TILE = new Location(2913, 10224, 0);
  const ROOM1_TILE = new Location(1861, 4955, 1);
  const STATION_CART_TILE = new Location(1863, 4956, 1); // off the station's cart (rsprox 242/911712 ticks 6302-6305)
  const LISTENING_TILE = new Location(1888, 4982, 2); // floor beside the 8884 hole at 1889,4982
  const LIBRARY_TILE = new Location(1899, 4965, 2); // off the cart into the archive (rsprox.com 327b24a2 line 17134)
  const KELDAGRIM_RETURN_TILE = new Location(2922, 10161, 0);
  const EAST_PUB = { x1: 2905, y1: 10185, x2: 2932, y2: 10200 };
  const TUNNEL = { x1: 1856, y1: 4928, x2: 1919, y2: 4991 }; // the chasms' map square
  // The archive (plane 2): its bookcases, crates and exits as the map places them, 1897,4958 to 1914,4972.
  const ARCHIVE = { x1: 1896, y1: 4956, x2: 1915, y2: 4974 };
  // The listening room (plane 2): its walls, soil and the 8884 hole as the map places them, 1864,4976 to 1889,4991.
  const LISTENING = { x1: 1856, y1: 4976, x2: 1895, y2: 4991 };

  // The rowdy dwarf's random request: the Wiki's list (Forgettable Tale..., revid 15413443), its
  // "Toy horsey" read as the brown one the Keldagrim tasks list names, without the Ugthanki dung, which
  // this server gives only inside The Feud.
  const REQUEST_ITEMS = [
    ItemIdentifiers.POTION,
    ItemIdentifiers.AMULET_MOULD,
    ItemIdentifiers.ANCHOVY_PIZZA,
    ItemIdentifiers.ASHES,
    ItemIdentifiers.BANANA,
    ItemIdentifiers.BAT_BONES,
    ItemIdentifiers.BROKEN_GLASS_2,
    ItemIdentifiers.BURNT_CHICKEN,
    ItemIdentifiers.CABBAGE,
    ItemIdentifiers.RIGHT_EYE_PATCH,
    ItemIdentifiers.FAKE_BEARD,
    ItemIdentifiers.FLYER,
    ItemIdentifiers.KING_WORM,
    ItemIdentifiers.PINK_SKIRT,
    ItemIdentifiers.POTATO,
    ItemIdentifiers.RED_CAPE,
    ItemIdentifiers.SPINNING_PLATE,
    ItemIdentifiers.STUDDED_CHAPS,
    ItemIdentifiers.STEEL_DART,
    ItemIdentifiers.SWAMP_TAR,
    ItemIdentifiers.BROWN_TOY_HORSEY,
    ItemIdentifiers.VAMPYRE_DUST,
    ItemIdentifiers.WHITE_APRON,
  ];

  const COMPANY_NAMES = new Map([
    [1, "Purple Pewter"],
    [2, "Yellow Fortune"],
    [3, "Blue Opal"],
    [4, "Green Gemstone"],
    [5, "White Chisel"],
    [6, "Silver Cog"],
    [7, "Brown Engine"],
  ]);
  const COMPANY_ATTRIBUTE = "quest.giant_dwarf.company";

  const QUEST_NPC_IDS = new Set([
    ...[...VELDABAN_IDS],
    ...[...DRUNKEN_DWARF_IDS],
    ...[...ROWDY_IDS],
    ...[...GAUSS_IDS],
    ...[...CONDUCTOR_IDS],
    ...[...DIRECTOR_IDS],
    RIND,
    ELSTAN,
    KHORVAK,
    BARMAID,
    BARMAN,
    RED_AXE_DIRECTOR_CUTSCENE,
    CUTSCENE_PATRON,
  ]);

  let quest;

  // ==========================================================================
  // State helpers
  // ==========================================================================

  function numberAttribute(player, key) {
    const value = Number(player.getAttribute(key));
    return Number.isFinite(value) ? value | 0 : 0;
  }

  /** A saved timestamp: whole milliseconds, which `| 0` would wrap to 32 bits. */
  function timeAttribute(player, key) {
    const value = Number(player.getAttribute(key));
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
  }

  function seeds(player) {
    return numberAttribute(player, SEEDS_ATTRIBUTE);
  }

  function hasSeed(player, bit) {
    return (seeds(player) & bit) !== 0;
  }

  const SEED_VARBITS = [
    [SEED_ROWDY, VARBIT_SEED2_TOLD, VARBIT_SEED2_GIVEN],
    [SEED_GAUSS, VARBIT_SEED3_TOLD, VARBIT_SEED3_GIVEN],
    [SEED_KHORVAK, VARBIT_SEED4_TOLD, VARBIT_SEED4_GIVEN],
  ];

  /** Whether its owner has been asked for the seed. A save from before kept that for the rowdy dwarf alone, as his request. */
  function hasAsked(player, bit) {
    return (numberAttribute(player, ASKED_ATTRIBUTE) & bit) !== 0 || hasSeed(player, bit)
      || (bit === SEED_ROWDY && requestedItemId(player) !== null);
  }

  function noteAsked(player, bit) {
    player.setAttribute(ASKED_ATTRIBUTE, numberAttribute(player, ASKED_ATTRIBUTE) | bit);
    sendSeedVarbits(player);
  }

  function sendSeedVarbits(player) {
    const sender = player.getPacketSender();
    for (const [bit, asked, given] of SEED_VARBITS) {
      sender.sendVarbit(asked, hasAsked(player, bit) ? 1 : 0);
      sender.sendVarbit(given, hasSeed(player, bit) ? 1 : 0);
    }
  }

  function addSeed(player, bit) {
    if (hasSeed(player, bit)) return false;
    player.setAttribute(SEEDS_ATTRIBUTE, seeds(player) | bit);
    giveReward(player, KELDA_SEED, 1);
    sendSeedVarbits(player);
    if (seeds(player) === ALL_SEEDS && quest.getStage(player) < STAGE_SEEDS_GATHERED) {
      quest.setStage(player, STAGE_SEEDS_GATHERED);
    }
    return true;
  }

  function seedCount(player) {
    const expected =
      (hasSeed(player, SEED_BASE) ? 1 : 0) +
      (hasSeed(player, SEED_ROWDY) ? 1 : 0) +
      (hasSeed(player, SEED_GAUSS) ? 1 : 0) +
      (hasSeed(player, SEED_KHORVAK) ? 1 : 0);
    return { expected, held: player.getInventory().getAmount(KELDA_SEED) };
  }

  function lostSeeds(player) {
    // The first seed is owed once the beer is taken, even if the talk was left before he handed it over.
    if (!hasSeed(player, SEED_BASE) && stageOf(player) >= STAGE_BEER_GIVEN) return true;
    const { expected } = seedCount(player);
    return expected > 0 && amountAnywhere(api, player, KELDA_SEED) < expected;
  }

  function farming(player) {
    return numberAttribute(player, FARMING_ATTRIBUTE);
  }

  function setFarming(player, value) {
    player.setAttribute(FARMING_ATTRIBUTE, value | 0);
    player.getPacketSender().sendVarbit(VARBIT_FARMING, value | 0);
  }

  /** Neither carried nor kept or dropped anywhere else. */
  const lost = (player, itemId) => amountAnywhere(api, player, itemId) === 0;

  const taleBegun = (player) => player.getAttribute(TALE_ATTRIBUTE) === true;

  function boardingRemoved(player) {
    return player.getAttribute(BOARDING_ATTRIBUTE) === true;
  }

  function setBoardingRemoved(player) {
    player.setAttribute(BOARDING_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_BOARDING, 1);
  }

  function beerGiven(player) {
    return player.getAttribute(BEER_ATTRIBUTE) === true;
  }

  function setBeerGiven(player) {
    player.setAttribute(BEER_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_BEER_GIVEN, 1);
  }

  function letterState(player) {
    return player.getAttribute(LETTER_ATTRIBUTE) == null ? LETTER_NONE : numberAttribute(player, LETTER_ATTRIBUTE);
  }

  function setLetterState(player, value) {
    player.setAttribute(LETTER_ATTRIBUTE, value | 0);
  }

  function library(player) {
    return numberAttribute(player, LIBRARY_ATTRIBUTE);
  }

  function setLibrary(player, value) {
    player.setAttribute(LIBRARY_ATTRIBUTE, value | 0);
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_ROOM_BOOKCASE, (value & LIB_BOOK) !== 0 ? 1 : 0);
    sender.sendVarbit(VARBIT_ROOM_PAPER1, (value & LIB_LETTER) !== 0 ? 1 : 0);
    sender.sendVarbit(VARBIT_ROOM_PAPER2, (value & LIB_REPORT) !== 0 ? 1 : 0);
    if ((value & LIB_ALL) === LIB_ALL && quest.getStage(player) < STAGE_LIBRARY_SEARCHED && !quest.isComplete(player)) {
      quest.setStage(player, STAGE_LIBRARY_SEARCHED);
    }
  }

  /** The tunnel room the player has got to (0 before the tunnel). A save from before the junction puzzle moves on here. */
  function tunnelRoom(player) {
    const room = numberAttribute(player, ROOM_ATTRIBUTE);
    if (room !== 0 || stageOf(player) < STAGE_TUNNEL_ENTERED) return room;
    return migrateTunnel(player);
  }

  /**
   * The save's one number: 1/2 Room 1's stones found/set, 3 past Room 1, 4-6 the last chasm's box searched, stones
   * found, set, 7 at the last conversation. Stones set then were used up, so their chasm keeps its recorded exit set.
   * Past Room 1 the old code crawled the listening room's hole straight into the archive with no state of its own, so
   * a player found there (or with anything in it searched) is in the archive. One with archive progress who stands in
   * the listening room (the old southern cart left every such player there) goes on to the archive's landing, as the
   * listening room's hole now leads to Room 3 instead; the archive's search bits are kept.
   */
  function migrateTunnel(player) {
    const legacy = numberAttribute(player, LEGACY_PUZZLE_ATTRIBUTE);
    const stage = stageOf(player);
    let room = ROOM_CHASM_1;
    if (legacy >= 7) room = ROOM_DONE;
    else if (legacy >= 4) room = ROOM_CHASM_5;
    else if (legacy === 3 || stage >= STAGE_EAVESDROPPED) {
      const at = player.getLocation();
      const inArchive = within(at, ARCHIVE, 2);
      room = inArchive || library(player) !== 0 || stage >= STAGE_LIBRARY_SEARCHED ? ROOM_LIBRARY : ROOM_LISTENING;
      if (room === ROOM_LIBRARY && within(at, LISTENING, 2)) player.moveTo(LIBRARY_TILE);
    }
    setTunnelRoom(player, room);
    player.setAttribute(BOXES_ATTRIBUTE, [1, 2, 5, 6].includes(legacy) ? BOX_START : 0);
    if (legacy === 2) Junctions.setSettings(player, ROOM_1_EXIT);
    if (legacy === 6) Junctions.setSettings(player, ROOM_5_EXIT);
    player.setAttribute(LEGACY_PUZZLE_ATTRIBUTE, 0);
    return room;
  }

  function within(at, area, z) {
    return at.getZ() === z && at.getX() >= area.x1 && at.getX() <= area.x2 && at.getY() >= area.y1 && at.getY() <= area.y2;
  }

  function setTunnelRoom(player, room) {
    player.setAttribute(ROOM_ATTRIBUTE, room);
  }

  function boxesSearched(player) {
    return numberAttribute(player, BOXES_ATTRIBUTE);
  }

  /** Bit 0 the start box, bit n platform box n (forget_start_emptied and forget_boxN_emptied). */
  function setBoxesSearched(player, value) {
    player.setAttribute(BOXES_ATTRIBUTE, value | 0);
    const sender = player.getPacketSender();
    for (let bit = 0; bit < 3; bit++) sender.sendVarbit(VARBIT_START_EMPTIED + bit, (value >> bit) & 1);
  }

  /** The Keldagrim vat's value, from the Brewing plugin (0 without it). */
  function vat(player) {
    const request = { player, brewery: BREWERY, vat: 0, barrel: 0 };
    api.emitCustomEvent("brewing:vat-state", request);
    return request.vat | 0;
  }

  function conductorSpoken(player) {
    return player.getAttribute(CONDUCTOR_ATTRIBUTE) === true;
  }

  function requestedItemId(player) {
    const value = numberAttribute(player, REQUEST_ATTRIBUTE);
    // A request saved for the Digsite's glass asks for the common one: the 690s "were replaced on players' accounts
    // by the regular broken glass on 27 September 2006" (Wiki: Broken glass (unobtainable item), revid 15352230).
    if (value === ItemIdentifiers.BROKEN_GLASS) return ItemIdentifiers.BROKEN_GLASS_2;
    return value > 0 ? value : null;
  }

  function drawRequestedItem(player) {
    const current = requestedItemId(player);
    const items = REQUEST_ITEMS.filter((itemId) => itemId !== current);
    player.setAttribute(REQUEST_ATTRIBUTE, items[Math.floor(Math.random() * items.length)]);
    player.setAttribute(REQUEST_TIME_ATTRIBUTE, Date.now());
  }

  function ensureRequestedItem(player) {
    if (requestedItemId(player) === null) drawRequestedItem(player);
    return requestedItemId(player);
  }

  /** Whether the player carries the item, as a banknote too. */
  function carries(player, itemId) {
    const noteId = ItemDefinition.forId(itemId).getNoteId();
    return held(player, itemId) || (noteId > 0 && held(player, noteId));
  }

  /**
   * Draws another item once the request is old enough. Ours: a player who carries the item keeps the request, or he would
   * refuse what he asked for. One in the bank does not count. A request saved without its time counts as old.
   */
  function renewRequestedItem(player) {
    const itemId = ensureRequestedItem(player);
    if (!carries(player, itemId) && Date.now() - timeAttribute(player, REQUEST_TIME_ATTRIBUTE) >= REQUEST_TIME_MS) drawRequestedItem(player);
    return requestedItemId(player);
  }

  function companyName(player) {
    return COMPANY_NAMES.get(numberAttribute(player, COMPANY_ATTRIBUTE)) ?? "your company";
  }

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function hasBeer(player) {
    return held(player, BEER) || held(player, BEER_2);
  }

  function hasStout(player) {
    return held(player, KELDA_STOUT);
  }

  function hasBeerGlass(player) {
    return held(player, BEER_GLASS) || held(player, QUEST_BEER_GLASS);
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function questActive(player) {
    return quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player);
  }

  function stageOf(player) {
    return quest.getStage(player);
  }

  const Talks = createTalks(api, PAGE);
  const Lines = createLines(api.core);

  /** A talk of the quest's page, which is over once its player is taken out of it. */
  function play(player, npcId, variant, { npc = null, select } = {}) {
    return Talks.play(player, npcId, variant, { npc, select });
  }

  // A wiki "Continues below at ..." stage direction names the line the shared tail
  // resumes at; the tail itself is the matching branch further down the variant.
  function continuationSteps(variant, marker) {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
    const walk = (list) => {
      for (let index = 0; index < (list?.length ?? 0); index++) {
        const step = list[index];
        const text = step.text ?? step.npc ?? step.player ?? "";
        if (text.startsWith(marker)) return list.slice(index);
        const nested = walk(step.steps);
        if (nested) return nested;
        for (const option of step.options ?? []) {
          const branch = walk(option.steps);
          if (branch) return branch;
        }
      }
      return null;
    };
    return walk(steps) ?? [];
  }

  // ==========================================================================
  // Map object refresh (varbit multilocs do not re-render from the varbit alone)
  // ==========================================================================

  function refreshObject(player, objectId, x, y, z) {
    const object = MapObjects.get(objectId, new Location(x, y, z), player.getPrivateArea());
    if (!object) return;
    const sender = player.getPacketSender();
    sender.sendObjectRemoval(object);
    sender.sendObject(object);
  }

  function refreshPatch(player) {
    for (const [x, y] of PATCH_TILES) refreshObject(player, KELDA_PATCH_MULTILOC, x, y, 0);
  }

  // ==========================================================================
  // Growth / brewing timers
  // ==========================================================================

  /** When the planted hops are grown; 0 with nothing growing. */
  function hopsDueAt(player) {
    const value = farming(player);
    const at = timeAttribute(player, PLANT_TIME_ATTRIBUTE);
    return value >= 4 && value < 8 && at ? at + HOP_GROWTH_MS : 0;
  }

  const hopGrowth = createPlantGrowth(api.core, { dueAt: hopsDueAt, grow: settleGrowth });

  function settleGrowth(player) {
    const at = hopsDueAt(player);
    if (!at || Date.now() < at) return false;
    setFarming(player, 8);
    refreshPatch(player);
    player.sendMessage("Perhaps I should take a look and see if my Kelda hops have grown...");
    return true;
  }

  function handleAdvanceTime(event) {
    const { player, ms } = event;
    if (!player || !Number.isFinite(ms) || ms <= 0) return;
    const shift = (key) => {
      const value = timeAttribute(player, key);
      if (value > 0) player.setAttribute(key, Math.max(1, value - ms));
    };
    shift(PLANT_TIME_ATTRIBUTE);
    shift(REQUEST_TIME_ATTRIBUTE);
    settleGrowth(player);
    hopGrowth.start(player);
  }

  // ==========================================================================
  // Login / bootstrap sync
  // ==========================================================================

  function syncVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_FARMING, farming(player));
    sender.sendVarbit(VARBIT_BOARDING, boardingRemoved(player) ? 1 : 0);
    sendSeedVarbits(player);
    sender.sendVarbit(VARBIT_ROOM_BOOKCASE, (library(player) & LIB_BOOK) !== 0 ? 1 : 0);
    sender.sendVarbit(VARBIT_ROOM_PAPER1, (library(player) & LIB_LETTER) !== 0 ? 1 : 0);
    sender.sendVarbit(VARBIT_ROOM_PAPER2, (library(player) & LIB_REPORT) !== 0 ? 1 : 0);
    sender.sendVarbit(VARBIT_REGION_STATUS, stageOf(player) >= STAGE_TUNNEL_ENTERED ? 1 : 0);
    sender.sendVarbit(VARBIT_BEER_GIVEN, beerGiven(player) ? 1 : 0);
    const boxes = boxesSearched(player);
    for (let bit = 0; bit < 3; bit++) sender.sendVarbit(VARBIT_START_EMPTIED + bit, (boxes >> bit) & 1);
  }

  /**
   * A save from before Brewing owned the vat: its Kelda stout goes to Brewing's Keldagrim vat, once. A
   * vat left with one of its two buckets or malts counts as filled (Ours: so nothing a mid-quest player
   * put in is lost). From the brewed stage on only the barrel goes: the stout has left the vat, which
   * the old code left at 71 after the valve and the glass.
   */
  function migrateBrewing(player) {
    const keys = [VAT_ATTRIBUTE, VAT_WATER_ATTRIBUTE, VAT_MALT_ATTRIBUTE, BREW_TIME_ATTRIBUTE, BARREL_ATTRIBUTE];
    if (keys.every((key) => !Number(player.getAttribute(key)))) return;
    let value = numberAttribute(player, VAT_ATTRIBUTE);
    const water = numberAttribute(player, VAT_WATER_ATTRIBUTE);
    const malt = numberAttribute(player, VAT_MALT_ATTRIBUTE);
    const barrelValue = numberAttribute(player, BARREL_ATTRIBUTE);
    if (value < VAT_WATER && water > 0) value = VAT_WATER;
    if (value === VAT_WATER && malt > 0) value = VAT_MALT;
    if (stageOf(player) >= STAGE_BREWED) value = 0;
    if (value || barrelValue) {
      const request = { player, brewery: BREWERY, vat: value, barrel: barrelValue,
        startedAt: timeAttribute(player, BREW_TIME_ATTRIBUTE), durationMs: BREW_TIME_MS, handled: false };
      api.emitCustomEvent("brewing:migrate", request);
      if (!request.handled) return;
    }
    for (const key of keys) player.setAttribute(key, 0);
  }

  function handleLogin({ player }) {
    settleGrowth(player);
    hopGrowth.start(player);
    migrateBrewing(player);
    if (questActive(player)) tunnelRoom(player);
    syncVarbits(player);
    // Ours: the platforms' return carts are shown only to a player who rode there, so one who logged out on a
    // platform starts again at the chasm's start.
    if (within(player.getLocation(), TUNNEL, 3)) player.moveTo(STATION_CART_TILE);
  }

  function handleLogout({ player }) {
    hopGrowth.stop(player);
    Junctions.clearPlatform(player);
  }

  /** The platform's locs are the player's own: a death leaves none behind. */
  function handleDeath({ player }) {
    Junctions.clearPlatform(player);
  }

  function handleBootstrap({ player }) {
    syncVarbits(player);
  }

  // ==========================================================================
  // Variant selectors
  // ==========================================================================

  function veldabanVariant(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE) return "post-quest-talking-to-veldaban";
    if (stage === 0) {
      return questComplete(player, "fishing_contest")
        ? "starting-out-talking-to-commander-veldaban"
        : "starting-out-without-fishing-contest-completed";
    }
    if (stage >= STAGE_REPORTED) return "finishing-up-talking-to-veldaban-again";
    if (stage >= STAGE_WITNESSED) return "finishing-up-talking-to-veldaban";
    if (stage >= STAGE_STORY_HEARD) {
      if (boardingRemoved(player)) {
        return "exploring-the-closed-tunnel-before-entering-the-tunnel-talking-to-veldaban-after-talking-to-the-company-director";
      }
      if (conductorSpoken(player)) {
        return "exploring-the-closed-tunnel-before-entering-the-tunnel-talking-to-veldaban-after-speaking-to-the-cart-conductor";
      }
      return "brewing-talking-to-veldaban-after-hearing-the-drunken-dwarf-s-story";
    }
    return "starting-out-talking-to-commander-veldaban-again";
  }

  /** Inactive Forgettable Tale yields to the prerequisite quest's Veldaban dialogue. */
  function giantOwnsVeldaban(player) {
    const stage = Number(player.getAttribute(GIANT_DWARF_STAGE_ATTRIBUTE)) || 0;
    return stage >= GIANT_STARTED_STAGE && stage < GIANT_COMPLETE_STAGE;
  }

  function drunkDwarfVariant(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_STOUT_COLLECTED && stage < STAGE_STORY_HEARD) {
      return "brewing-talking-to-the-drunken-dwarf-after-collecting-the-kelda-stout";
    }
    if (stage >= STAGE_PLANTED && stage < STAGE_STOUT_COLLECTED) {
      return "brewing-talking-to-the-drunken-dwarf-after-harvesting-the-kelda-hops";
    }
    // A seed lost before planting is replaced, after Rind has been asked too.
    if (stage === STAGE_SEEDS_GATHERED || (stage === STAGE_RIND_ASKED && lostSeeds(player))) {
      return "starting-out-talking-to-the-drunken-dwarf-again-after-giving-him-a-beer";
    }
    if (stage >= STAGE_RIND_ASKED) {
      return "brewing-talking-to-the-drunken-dwarf-after-harvesting-the-kelda-hops";
    }
    if (stage >= STAGE_BEER_GIVEN) {
      return "starting-out-talking-to-the-drunken-dwarf-again-after-giving-him-a-beer";
    }
    if (stage >= STAGE_DWARF_TOLD) return "starting-out-talking-to-the-drunken-dwarf-again";
    return "starting-out-talking-to-the-drunken-dwarf";
  }

  function rindVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_SEEDS_GATHERED || quest.isComplete(player)) return null;
    if (stage === STAGE_SEEDS_GATHERED) return "brewing-talking-to-rind";
    const keldaVat = vat(player);
    if (stage >= STAGE_BREWED || keldaVat === VAT_BREWED) {
      return "brewing-speaking-to-rind-after-the-kelda-stout-has-finished-brewing";
    }
    if (keldaVat >= VAT_HOPS) return "brewing-speaking-to-rind-while-the-kelda-stout-is-brewing";
    if (stage >= STAGE_HOPS_HARVESTED) {
      return lost(player, KELDA_HOPS)
        ? "brewing-speaking-to-rind-after-losing-the-kelda-hops"
        : "brewing-speaking-to-rind-after-harvesting-the-kelda-hops";
    }
    if (held(player, LETTER)) return LETTER_ASKED_VARIANT;
    switch (letterState(player)) {
      case LETTER_OFFERED: return LETTER_ASKED_VARIANT;
      case LETTER_DELIVERED: return "brewing-talking-to-rind-after-delivering-his-letter";
      case LETTER_REFUSED:
      case LETTER_REWARDED: return "brewing-talking-to-rind-after-finishing-or-refusing-his-letter-delivery";
      default: return "brewing-talking-to-rind-again";
    }
  }

  function rowdyVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_BEER_GIVEN || stage >= STAGE_RIND_ASKED) return null;
    if (hasSeed(player, SEED_ROWDY)) return null;
    return requestedItemId(player) !== null
      ? "getting-the-seeds-talking-to-the-rowdy-dwarf-again"
      : "getting-the-seeds-talking-to-the-rowdy-dwarf";
  }

  /** The Keldagrim tasks ask whether this quest owns a giver's Talk-to: the rowdy dwarf, as rowdyVariant answers. */
  function keldagrimGiverHeld(event) {
    if (event.giver === "Rowdy dwarf" && rowdyVariant(event.player)) event.held = true;
  }

  /** Players whose pick is not this quest's: the cart conductor's own talk, or Khorvak's for Between a Rock.... */
  const askingElse = new WeakSet();
  const SCHEMATICS_OPTION = "Talk about multicannon schematics.";

  const GAUSS_VARIANT = "getting-the-seeds-talking-to-gauss";
  const GAUSS_AGAIN_VARIANT = "getting-the-seeds-talking-to-gauss-again";
  const KHORVAK_VARIANT = "getting-the-seeds-talking-to-khorvak";
  const KHORVAK_AGAIN_VARIANT = "getting-the-seeds-talking-to-khorvak-again-before-obtaining-his-seed";

  function gaussVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_BEER_GIVEN || stage >= STAGE_RIND_ASKED) return null;
    if (hasSeed(player, SEED_GAUSS)) return null;
    return hasAsked(player, SEED_GAUSS) ? GAUSS_AGAIN_VARIANT : GAUSS_VARIANT;
  }

  function khorvakVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_BEER_GIVEN || stage >= STAGE_RIND_ASKED) return null;
    if (hasSeed(player, SEED_KHORVAK)) return null;
    if (askingElse.has(player)) return null;
    return hasAsked(player, SEED_KHORVAK) ? KHORVAK_AGAIN_VARIANT : KHORVAK_VARIANT;
  }

  function barmaidVariant(player) {
    if (stageOf(player) !== STAGE_STOUT_COLLECTED || taleBegun(player)) return null;
    return "brewing-talking-to-the-laughing-miner-barmaid-after-brewing-kelda-stout";
  }

  function barmanVariant(player) {
    if (stageOf(player) !== STAGE_STOUT_COLLECTED || taleBegun(player)) return null;
    return "brewing-talking-to-the-king-s-axe-inn-barman-after-brewing-kelda-stout";
  }

  function conductorVariant(player) {
    const stage = stageOf(player);
    // The dwarf's story is enough, without a word with Veldaban first (rsprox 921059 ticks 14886-14970, 911712).
    if (stage < STAGE_STORY_HEARD || stage >= STAGE_TUNNEL_ENTERED || quest.isComplete(player)) {
      return null;
    }
    // Once the tunnel is open its own cart goes in (rideIntoTunnel): he has nothing more to say about it.
    if (boardingRemoved(player) || askingElse.has(player)) return null;
    return conductorSpoken(player)
      ? "exploring-the-closed-tunnel-before-entering-the-tunnel-talking-to-the-cart-conductor-again"
      : "exploring-the-closed-tunnel-before-entering-the-tunnel-talking-to-the-cart-conductor";
  }

  function directorVariant(player) {
    const stage = stageOf(player);
    return stage >= STAGE_STORY_HEARD && stage < STAGE_TUNNEL_OPENED
      ? "exploring-the-closed-tunnel-before-entering-the-tunnel-talking-to-the-company-director"
      : null; // the normal director dialogue
  }

  function selectVariant(event) {
    const { npcId, player } = event;
    if (VELDABAN_IDS.has(npcId)) {
      if (!questActive(player) && giantOwnsVeldaban(player)) return null;
      return veldabanVariant(player);
    }
    if (npcId === RIND) return rindVariant(player);
    if (npcId === ELSTAN) {
      return held(player, LETTER) && letterState(player) === LETTER_OFFERED ? "brewing-talking-to-elstan" : null;
    }
    if (ROWDY_IDS.has(npcId)) return rowdyVariant(player);
    if (GAUSS_IDS.has(npcId)) return gaussVariant(player);
    if (npcId === KHORVAK) return khorvakVariant(player);
    if (npcId === BARMAID) return barmaidVariant(player);
    if (npcId === BARMAN) return barmanVariant(player);
    if (DIRECTOR_IDS.has(npcId)) return directorVariant(player);
    if (npcId === DRUNKEN_DWARF_2 || npcId === DRUNKEN_DWARF_KELDAGRIM) return drunkDwarfVariant(player);
    if (CONDUCTOR_IDS.has(npcId)) return conductorVariant(player);
    return null;
  }

  /** "Same as above" after Gauss's question is what follows it the first time he asks. */
  function gaussAsksAgain(steps) {
    const first = loadTranscripts(api)[PAGE].variants[GAUSS_VARIANT];
    const ask = first.findIndex((step) => step.text?.startsWith("Have a toast to our good health"));
    return [...steps.filter((step) => step.type !== "jump"), ...first.slice(ask + 1)];
  }

  const LETTER_ASKED_VARIANT = "brewing-talking-to-rind-after-offering-to-deliver-his-letter";

  /**
   * "No, sorry, I've lost your letter." is one more answer to Rind's question, for a player who has lost it: the transcript has it in
   * a menu of its own after the others, which neither of them leads to.
   */
  function withLostLetter(steps) {
    const [asks, after] = steps.filter((step) => step.type === "choice"), lostIf = steps.find((step) => step.type === "condition");
    const answers = after.options.map((option) => ({ ...option, condition: lostIf.text, condition_id: lostIf.id }));
    return steps.filter((step) => step !== after && step !== lostIf)
      .map((step) => (step === asks ? { ...step, options: [...step.options, ...answers] } : step));
  }

  /** Variants whose steps are put right as they are played. */
  const SELECT = { [GAUSS_AGAIN_VARIANT]: gaussAsksAgain, [LETTER_ASKED_VARIANT]: withLostLetter };

  /**
   * The quest plays its own people's talks, so that each ends with its player. Named Talk-to hooks count as handled unless
   * they return false: anything the quest has no line for is the NPC's own talk.
   */
  function talkToOwn(event) {
    const { player, npc, npcId } = event;
    if (event.handled) return false;
    const variant = selectVariant({ npcId, player });
    if (typeof variant !== "string") return false;
    event.handled = play(player, npcId, variant, { npc, select: SELECT[variant] });
    return event.handled ? undefined : false;
  }

  // ==========================================================================
  // Prose-condition answers
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId } = event;
    if (!QUEST_NPC_IDS.has(event.npcId)) return null;
    switch (stepId) {
      case "hJML4Q":
        return beerGiven(player) || hasBeer(player);
      case "w19V3O":
        return !beerGiven(player) && !hasBeer(player);
      case "MQ6lYP":
        return !lostSeeds(player) && seedCount(player).expected < 4;
      case "hXLJvV":
        return lostSeeds(player);
      case "dAdMmP":
        return !lostSeeds(player) && seedCount(player).expected >= 4;
      case "qDq4Oo": {
        const itemId = ensureRequestedItem(player);
        return itemId !== null && held(player, itemId);
      }
      case "R0247e": {
        const itemId = ensureRequestedItem(player);
        return itemId === null || !held(player, itemId);
      }
      case "ZcKAPm":
        return held(player, DWARVEN_STOUT);
      case "DBXhTl":
        return !held(player, DWARVEN_STOUT);
      case "N6-Lzw":
        return hasBeer(player) || hasBeerGlass(player);
      case "xnlH60":
        return !hasBeer(player) && !hasBeerGlass(player);
      case "qG7LM-":
        return letterState(player) === LETTER_OFFERED && lost(player, LETTER);
      case "bCP3fB":
        return !lost(player, KELDA_STOUT);
      case "591Xrj":
        return player.getAttribute(STOUT_ATTRIBUTE) === true && lost(player, KELDA_STOUT);
      case "Qou1Ch":
        return !hasStout(player);
      case "pmJ0UH":
        return hasStout(player);
      default: {
        // The after-brewing pub talks' coin checks (their own pages' prices).
        const check = event.playing?.page === PAGE ? PUB_COIN_CHECKS.get(stepId) : null;
        if (!check) return null;
        const enough = player.getInventory().getAmount(COINS) >= check[0];
        return check[1] ? enough : !enough;
      }
    }
  }

  // ==========================================================================
  // Dialogue line / choice / action handlers
  // ==========================================================================

  /**
   * What comes with a line, by how it begins: live moves the quest on as the line shows (rsprox.com A
   * 3038ef54154c46ea9989051591be23bb, C 327b24a21c014aa1ae5d4efdccc117b8; B f0da29f3acf84751a16bf9cf54d3e906 has the seeds' alike).
   */
  const WITH_LINE = [
    // forget_quest 20: A t1603
    ["I'll shtop, right after you get me", (player) => advance(player, STAGE_STARTED, STAGE_DWARF_TOLD)],
    // forget_seed2_told: A t1753, B t10678
    ["I might... oh yeah, I jusht might", (player) => noteAsked(player, SEED_ROWDY)],
    // forget_seed4_told: A t2284, B t11145
    ["Oh, I've got a sheed you might like to borrow!", (player) => noteAsked(player, SEED_KHORVAK)],
    // forget_seed3_told: A t2557, B t11406. The other answer is ours by it.
    ["Drinking is bad for you, but I'll make an exception", (player) => noteAsked(player, SEED_GAUSS)],
    ["I don't have anything suitable to toast with.", (player) => noteAsked(player, SEED_GAUSS)],
    // forget_quest 40: A t2640, B t11483
    ["Thank you! Your advice is much appreciated!", (player) => advance(player, STAGE_SEEDS_GATHERED, STAGE_RIND_ASKED)],
    // forget_quest 70: C t285, A t6010
    ["If you shay sho... I just want to smash up shome shtuff now.", taleHeard],
    // forget_quest 100 and forget_boarding_removed: C t465
    ["Thanks! I'll investigate the tunnel immediately!", openTunnel],
    ["That's a little clumsy, ", (player) => {
      if (letterState(player) === LETTER_OFFERED && lost(player, LETTER)) giveReward(player, LETTER, 1);
    }],
    ["Happy to hear that, [player name]! Please go", (player) => advance(player, STAGE_STORY_HEARD, STAGE_VELDABAN_BRIEFED)],
    // forget_quest 130: C t1865
    ["Watch out kebabs, I come for you!", (player) => advance(player, STAGE_WITNESSED, STAGE_REPORTED)],
  ];
  /** What follows a line, as the player continues past it. */
  const AFTER_LINE = [
    // forget_quest 80 as the talk closes: C t357, A t6094
    ["I don't know. Perhaps you have an influential friend?", (player) => {
      player.setAttribute(CONDUCTOR_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_STAGE, nativeProgress(stageOf(player), player));
    }],
    // The player's closing line ends the scene: live moves the progress on from 105 to 110 after it.
    ["Pesky human, huh?", (player) => {
      if (stageOf(player) !== STAGE_EAVESDROPPED) return;
      player.setAttribute(OVERHEARD_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_STAGE, nativeProgress(STAGE_EAVESDROPPED, player));
    }],
  ];

  /** From one stage to the next, and never back. */
  function advance(player, from, to) {
    if (stageOf(player) === from) quest.setStage(player, to);
  }

  function taleHeard(player) {
    if (stageOf(player) !== STAGE_STOUT_COLLECTED || !taleBegun(player)) return;
    player.setAttribute(TALE_ATTRIBUTE, false);
    quest.setStage(player, STAGE_STORY_HEARD);
  }

  function openTunnel(player) {
    if (stageOf(player) < STAGE_STORY_HEARD || stageOf(player) >= STAGE_TUNNEL_OPENED) return;
    setBoardingRemoved(player);
    quest.setStage(player, STAGE_TUNNEL_OPENED);
    refreshObject(player, BOARDED_TUNNEL, BOARDING_TILE[0], BOARDING_TILE[1], BOARDING_TILE[2]);
  }

  function handleLine(event) {
    const { player, npcId, definition, step } = event;
    if (!QUEST_NPC_IDS.has(npcId) || event.playing?.page !== PAGE) return;
    // The transcript's own words: The Giant Dwarf has filled in the directors' names by now.
    const raw = String(step.text ?? step.player ?? step.npc ?? ""), found = (table) => table.find(([start]) => raw.startsWith(start))?.[1];
    const during = found(WITH_LINE), after = found(AFTER_LINE);
    if (during) event.before = () => during(player);
    if (after) event.after = () => after(player);
    // The line that asks comes once per talk and before his question for the item, so the request only changes here.
    Lines.dress(event, { request: () => (raw.includes("[item]") ? renewRequestedItem(player) : requestedItemId(player)), company: companyName(player) });
    // The page has one director for all seven: the one spoken to says it.
    if (DIRECTOR_IDS.has(npcId) && step.speaker) Object.assign(event, { speakerId: npcId, speakerName: definition?.getName?.() });
  }

  /** Khorvak starts on the seeds unless Between a Rock... has something for him too (A t2272, B t11133: no menu). */
  function handleMenu(event) {
    if (![KHORVAK_VARIANT, KHORVAK_AGAIN_VARIANT].includes(event.playing?.variant) || event.playing.page !== PAGE) return;
    const seedsOption = event.options.find((option) => option.text === "Talk about Kelda hop seeds.");
    if (seedsOption && !betweenARockAsksKhorvak(event.player)) event.select = seedsOption;
  }

  function betweenARockAsksKhorvak(player) {
    return (Number(player.getAttribute(BETWEEN_A_ROCK_STAGE_ATTRIBUTE)) || 0) >= BETWEEN_A_ROCK_ASSEMBLE_STAGE
      && !questComplete(player, "between_a_rock");
  }

  /**
   * Two options of the director's menu are his usual ones, which the quest's page leaves to his own. His tasks are The Giant
   * Dwarf's to give, and stay with it.
   */
  function directorsUsual(option) {
    if (option !== "It's an honour to meet you!" && option !== "Thank you for your time.") return undefined;
    const usual = loadTranscripts(api)[GIANT_DWARF_PAGE].variants[DIRECTOR_VARIANT].find((step) => step.type === "choice");
    return usual?.options.find((entry) => entry.text === option)?.steps;
  }

  function handleChoice(event) {
    const { player, npc, npcId, option } = event;
    // The archive's way on (rsprox.com 327b24a2 line 17781: "Yes." then Room 5's chasm).
    if (event.playing?.variant === DEEPER_VARIANT) {
      if (option === "Yes." && tunnelRoom(player) === ROOM_LIBRARY && (library(player) & LIB_ALL) === LIB_ALL) {
        event.end = true;
        enterChasm(player, ROOM_CHASM_5, "exploring-the-closed-tunnel-room-5-entering-the-room");
      }
      return;
    }
    if (event.playing?.page === PAGE && ((CONDUCTOR_IDS.has(npcId) && option === "Ask any other question.") || (npcId === KHORVAK && option === SCHEMATICS_OPTION))) {
      event.end = true;
      askingElse.add(player);
      api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, handled: false });
      askingElse.delete(player);
    }
    if (DIRECTOR_IDS.has(npcId) && event.playing?.page === PAGE) event.steps = directorsUsual(option);
  }

  /** Wiki: 22 Cooking and 17 Farming. */
  const REQUIRED_SKILLS = [
    { skill: Skill.COOKING, level: 22, label: "Cooking" },
    { skill: Skill.FARMING, level: 17, label: "Farming" },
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

  /** As the pubs' own pages sell (DialogueHandouts): the price, then the drink; without either the talk ends. */
  function sellDrink(event, [itemId, price]) {
    const { player } = event;
    const inventory = player.getInventory();
    event.handled = true;
    if (inventory.getAmount(COINS) < price) {
      player.sendMessage("You don't have enough coins.");
      return Talks.finish(event);
    }
    // Paying with the last coins frees their slot.
    if (inventory.getFreeSlots() === 0 && inventory.getAmount(COINS) !== price) {
      player.sendMessage("You don't have enough inventory space.");
      return Talks.finish(event);
    }
    inventory.deleteNumber(COINS, price);
    inventory.adds(itemId, 1);
  }

  function handleAction(event) {
    const { player, stepId } = event;
    const sale = event.playing?.page === PAGE ? PUB_SALES.get(stepId) : null;
    if (sale) return sellDrink(event, sale);
    if (event.kind === "message" && event.playing?.page === PAGE && MESBOX_STEPS.has(stepId)) {
      event.box = { statement: true };
      return;
    }
    switch (stepId) {
      case "oYdSOU": // "Continues below": resume at the shared start-prompt tail.
        event.handled = true;
        event.steps = continuationSteps(
          "starting-out-talking-to-commander-veldaban",
          "But he seems to know something about the Red Axe"
        );
        return;
      case "KmAed5":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        if (stageOf(player) === 0) {
          if (missingSkillRequirements(player).length > 0) {
            notifySkillRequirements(player);
            return Talks.finish(event);
          }
          if (!questComplete(player, "giant_dwarf")) {
            player.sendMessage("You must complete The Giant Dwarf to start this quest.");
            return Talks.finish(event);
          }
          if (!questComplete(player, "fishing_contest")) {
            player.sendMessage("You must complete Fishing Contest to start this quest.");
            return Talks.finish(event);
          }
          quest.setStage(player, STAGE_STARTED);
          player.sendMessage(questStartMessage(player, quest.name));
        }
        player.moveTo(DWARF_HOUSE_TILE);
        return;
      case "7E9t4X":
        event.handled = true;
        // The stage waits for the seed (A t1625, t1685): a player who leaves before it need not bring another beer (ours).
        if (beerGiven(player)) return;
        if (!hasBeer(player)) return Talks.finish(event);
        player.getInventory().deleteNumber(held(player, BEER) ? BEER : BEER_2, 1);
        setBeerGiven(player);
        return;
      case "l3edsC":
        event.handled = true;
        addSeed(player, SEED_BASE);
        if (stageOf(player) < STAGE_BEER_GIVEN) quest.setStage(player, STAGE_BEER_GIVEN);
        return;
      case "5-Cvcz":
        event.handled = true;
        if (lostSeeds(player) && !addSeed(player, SEED_BASE)) giveReward(player, KELDA_SEED, 1);
        return;
      case "CNN_hK": {
        event.handled = true;
        const itemId = ensureRequestedItem(player);
        if (!held(player, itemId) || hasSeed(player, SEED_ROWDY)) return Talks.finish(event);
        player.getInventory().deleteNumber(itemId, 1);
        return;
      }
      case "LG4J0x":
        event.handled = true;
        addSeed(player, SEED_ROWDY);
        return;
      case "1Ss_fy":
        event.handled = true;
        if (!held(player, DWARVEN_STOUT) || hasSeed(player, SEED_KHORVAK)) return Talks.finish(event);
        player.getInventory().deleteNumber(DWARVEN_STOUT, 1);
        return;
      case "81z3Dh":
      case "D41l86":
        event.handled = true;
        addSeed(player, SEED_KHORVAK);
        return;
      case "EtDfVN":
        event.handled = true;
        addSeed(player, SEED_GAUSS);
        return;
      case "Xk9onS":
        event.handled = true;
        if (lost(player, LETTER)) giveReward(player, LETTER, 1);
        setLetterState(player, LETTER_OFFERED);
        return;
      case "9EYwOK":
        event.handled = true;
        if (held(player, LETTER)) player.getInventory().deleteNumber(LETTER, 1);
        setLetterState(player, LETTER_REFUSED);
        return;
      case "rn9wc4":
        event.handled = true;
        if (!held(player, LETTER)) return Talks.finish(event);
        player.getInventory().deleteNumber(LETTER, 1);
        setLetterState(player, LETTER_DELIVERED);
        return;
      case "QDUHsY":
        event.handled = true;
        if (letterState(player) !== LETTER_DELIVERED) return;
        giveReward(player, MARRENTILL_SEED, 2);
        setLetterState(player, LETTER_REWARDED);
        return;
      case "oKT26B":
        event.handled = true;
        if (lost(player, KELDA_HOPS)) giveReward(player, KELDA_HOPS, 1);
        if (stageOf(player) < STAGE_HOPS_HARVESTED) quest.setStage(player, STAGE_HOPS_HARVESTED);
        return;
      case "Z9bb9f":
        event.handled = true;
        if (lost(player, KELDA_STOUT)) giveReward(player, KELDA_STOUT, 1);
        player.setAttribute(STOUT_ATTRIBUTE, true);
        if (stageOf(player) < STAGE_STOUT_COLLECTED) quest.setStage(player, STAGE_STOUT_COLLECTED);
        return;
      case "2auRCe":
        event.handled = true;
        if (!held(player, KELDA_STOUT)) return Talks.finish(event);
        player.getInventory().deleteNumber(KELDA_STOUT, 1);
        player.setAttribute(TALE_ATTRIBUTE, true);
        player.getPacketSender().sendVarbit(VARBIT_STAGE, nativeProgress(stageOf(player), player)); // 65: C t191, A t5906
        return;
      case "YiJ1SP":
        event.handled = true;
        quest.setStage(player, STAGE_WITNESSED);
        player.moveTo(KELDAGRIM_RETURN_TILE);
        return;
      case "Y-itLl":
        event.handled = true;
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Drunken dwarf
  // ==========================================================================

  /** The rest of his tale, for a player who has given him the stout and left before its end (ours). */
  const restOfTale = () => continuationSteps("brewing-talking-to-the-drunken-dwarf-after-collecting-the-kelda-stout", "The Red Axe? You want to know about them");

  function talkDrunkenDwarf(event) {
    const { player, npc, npcId } = event;
    // Interactions carry the resolved content id (2408); 3198 is only the spawn id.
    if (npcId !== DRUNKEN_DWARF_KELDAGRIM && npcId !== DRUNKEN_DWARF_2) return;
    // 3198's cache name is "null", so it has no indexed page: this handler owns it.
    event.handled = true;
    if (stageOf(player) === 0) {
      startTranscript(api, player, npcId, "Drunken Dwarf (Keldagrim)", "standard-dialogue-initial-dialogue");
      return;
    }
    const tale = stageOf(player) === STAGE_STOUT_COLLECTED && taleBegun(player);
    play(player, npcId, drunkDwarfVariant(player), { npc, select: tale ? restOfTale : undefined });
  }

  // ==========================================================================
  // Tunnel entry, puzzles and the archive
  // ==========================================================================

  function tunnelReached(player, at) {
    quest.setStage(player, STAGE_TUNNEL_ENTERED);
    enterRoom(player, ROOM_CHASM_1);
    player.moveTo(at);
    player.getPacketSender().sendVarbit(VARBIT_REGION_STATUS, 1);
  }

  function tunnelSeen(player) {
    play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-entering-the-tunnel");
  }

  /** The station's southern cart goes in by itself, with no word to the conductor (rsprox.com 3038ef54154c46ea9989051591be23bb tick 6275). */
  function rideIntoTunnel(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (stage < STAGE_STORY_HEARD || stage >= STAGE_WITNESSED || !boardingRemoved(player)) return;
    // Back in after a teleport or a death: to the room they had got to, with what they had done kept.
    event.entry = stage < STAGE_TUNNEL_ENTERED
      ? { land: () => tunnelReached(player, STATION_CART_TILE), arrived: () => tunnelSeen(player) }
      : { land: () => returnToTunnel(player), arrived() {} };
  }

  function returnToTunnel(player) {
    const room = tunnelRoom(player);
    Junctions.clearPlatform(player);
    player.moveTo(room === ROOM_LISTENING ? LISTENING_TILE : room === ROOM_LIBRARY ? LIBRARY_TILE : STATION_CART_TILE);
  }

  /** A new room: the last chasm's stones go (rsprox.com 327b24a2 line 11573), its boxes and junctions start over. */
  function enterRoom(player, room) {
    setTunnelRoom(player, room);
    removeStones(player);
    setBoxesSearched(player, 0);
    Junctions.setSettings(player);
    Junctions.clearPlatform(player);
  }

  /** Room 3 from the listening room's hole, Room 5 from the archive (each one's camera pan line at the cart). */
  function enterChasm(player, room, variant) {
    enterRoom(player, room);
    player.moveTo(STATION_CART_TILE);
    play(player, RED_AXE_DIRECTOR_CUTSCENE, variant);
  }

  /** Every square stone the player has, carried or banked in any tab (the search tab holds copies). */
  function ownedStones(player, itemId) {
    const banked = player.getBanks().reduce((sum, bank, tab) =>
      (bank && tab !== api.core.Bank.BANK_SEARCH_TAB_INDEX ? sum + bank.getAmount(itemId) : sum), 0);
    return player.getInventory().getAmount(itemId) + banked;
  }

  function removeStones(player) {
    const inventory = player.getInventory();
    for (const itemId of [SQUARE_STONE_GREEN, SQUARE_STONE_YELLOW]) {
      const amount = inventory.getAmount(itemId);
      if (amount > 0) inventory.deleteNumber(itemId, amount);
      player.getBanks().forEach((bank, tab) => {
        const banked = tab === api.core.Bank.BANK_SEARCH_TAB_INDEX ? 0 : Number(bank?.getAmount(itemId) ?? 0);
        if (banked > 0) bank.deleteNumber(itemId, banked);
      });
    }
  }

  /**
   * The junctions take the stones carried (Junctions.ForgettableTale), but never more than this chasm's searched boxes
   * gave: stones kept back (a bank, a grave) while the start box gave them again count once.
   */
  function machineryInteraction(event) {
    const { player } = event;
    event.handled = true;
    if (stageOf(player) < STAGE_TUNNEL_ENTERED || quest.isComplete(player)) return;
    const chasm = CHASM_OF_ROOM.get(tunnelRoom(player));
    const inventory = player.getInventory();
    const gave = chasm ? stonesGiven(Junctions.CHASMS[chasm], boxesSearched(player)) : { green: 0, yellow: 0 };
    const green = Math.min(inventory.getAmount(SQUARE_STONE_GREEN), gave.green);
    const yellow = Math.min(inventory.getAmount(SQUARE_STONE_YELLOW), gave.yellow);
    if (!chasm || green + yellow === 0) {
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-attempting-to-control-the-dwarven-machinery-without-any-square-stones");
      return;
    }
    Junctions.openMachinery(player, chasm, green, yellow);
  }

  /**
   * Room for every [itemId, amount] together (`adds` drops what has none, and the box moves the puzzle on as it
   * gives): a stack needs one slot unless held, anything else a slot each. Without it, the inventory's own message.
   */
  function roomFor(player, items) {
    const inventory = player.getInventory();
    const slots = items.reduce((total, [itemId, amount]) => total
      + (ItemDefinition.forId(itemId)?.isStackable?.() ? (inventory.contains(itemId) ? 0 : 1) : amount), 0);
    if ((inventory.getFreeSlots?.() ?? slots) >= slots) return true;
    inventory.full?.();
    return false;
  }

  /**
   * The chasm's start box, or a platform box by its tile: each gives its stones once (rsprox.com 327b24a2:
   * forget_start_emptied and forget_boxN_emptied set as they are searched), then "nothing more inside".
   */
  function roomBoxInteraction(event) {
    const { player } = event;
    event.handled = true;
    if (stageOf(player) < STAGE_TUNNEL_ENTERED || quest.isComplete(player)) return;
    const chasm = CHASM_OF_ROOM.get(tunnelRoom(player));
    if (!chasm) {
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-searching-a-box-again");
      return;
    }
    const data = Junctions.CHASMS[chasm];
    const index = Junctions.boxAt(chasm, event.location);
    const box = index < 0 ? data.start : data.boxes[index];
    const bit = 1 << (index + 1);
    const searched = boxesSearched(player);
    // Ours: stones lost (a death) come back at the start box, and the platform boxes fill up again.
    const refill = (searched & bit) !== 0 && index < 0 && shortOfStones(player, data, searched);
    if ((searched & bit) !== 0 && !refill) {
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-searching-a-box-again");
      return;
    }
    const items = [[SQUARE_STONE_GREEN, box.green], [SQUARE_STONE_YELLOW, box.yellow]].filter(([, amount]) => amount > 0);
    if (!roomFor(player, items)) return;
    if (refill) removeStones(player);
    for (const [itemId, amount] of items) player.getInventory().adds(itemId, amount);
    setBoxesSearched(player, (refill ? 0 : searched) | bit);
    play(player, RED_AXE_DIRECTOR_CUTSCENE, box.variant);
  }

  /** The stones this chasm's searched boxes gave (bit 0 the start box, bit n platform box n). */
  function stonesGiven(data, searched) {
    let green = (searched & BOX_START) !== 0 ? data.start.green : 0;
    let yellow = (searched & BOX_START) !== 0 ? data.start.yellow : 0;
    data.boxes.forEach((box, index) => {
      if ((searched & (1 << (index + 1))) === 0) return;
      green += box.green;
      yellow += box.yellow;
    });
    return { green, yellow };
  }

  /** Fewer stones owned, carried or banked, than the chasm's searched boxes gave: placing one does not use it up. */
  function shortOfStones(player, data, searched) {
    const gave = stonesGiven(data, searched);
    return ownedStones(player, SQUARE_STONE_GREEN) < gave.green || ownedStones(player, SQUARE_STONE_YELLOW) < gave.yellow;
  }

  function handsFree(player) {
    const equipment = player.getEquipment();
    if (equipment.isSlotFree(Equipment.WEAPON_SLOT) && equipment.isSlotFree(Equipment.SHIELD_SLOT)) return true;
    player.sendMessage("You need both hands free to ride the cart.");
    return false;
  }

  /** The start's cart follows the junctions (Junctions.ForgettableTale); a wrong turn leaves the player at the start. */
  function cartInteraction(event, option) {
    const { player } = event;
    event.handled = true;
    if (stageOf(player) < STAGE_TUNNEL_ENTERED || quest.isComplete(player)) return;
    if (!handsFree(player)) return;
    if (option === "Return") {
      player.moveTo(ROOM1_TILE);
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-returning-to-keldagrim-on-the-cart");
      return;
    }
    const room = tunnelRoom(player);
    // Again for a player who left the last conversation before its end: only that moves the quest on.
    if (room === ROOM_DONE && stageOf(player) < STAGE_WITNESSED) {
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-6");
      return;
    }
    const chasm = CHASM_OF_ROOM.get(room);
    const ride = chasm ? Junctions.route(player, chasm) : { end: Junctions.BLOCKED };
    if (ride.end === Junctions.BLOCKED) {
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-riding-the-cart-before-the-junction-is-switched");
    } else if (ride.end === Junctions.DEAD_END) {
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-riding-the-cart-to-a-dead-end");
    } else if (ride.end === Junctions.TOP_BOX) {
      play(player, RED_AXE_DIRECTOR_CUTSCENE, Junctions.CHASMS[chasm].topBox);
    } else if (ride.end === Junctions.EXIT) {
      leaveChasm(player, room);
    } else {
      Junctions.showPlatform(player, chasm, ride.platform);
      player.moveTo(Junctions.landingOf(chasm, ride.platform));
    }
  }

  /** The platform's cart back (rsprox.com 327b24a2 tick 659: its message, then the start's landing). */
  function returnCartInteraction(event) {
    const { player } = event;
    event.handled = true;
    if (stageOf(player) < STAGE_TUNNEL_ENTERED || quest.isComplete(player)) return;
    if (!handsFree(player)) return;
    Junctions.clearPlatform(player);
    player.moveTo(STATION_CART_TILE);
    play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-riding-the-cart-back-to-the-start");
  }

  /** Room 1's way out is the listening room, Room 3's the archive (rsprox.com 327b24a2 line 17134), Room 5's the last. */
  function leaveChasm(player, room) {
    if (room === ROOM_CHASM_1) {
      enterRoom(player, ROOM_LISTENING);
      player.setAttribute(OVERHEARD_ATTRIBUTE, false);
      if (stageOf(player) < STAGE_EAVESDROPPED) quest.setStage(player, STAGE_EAVESDROPPED);
      player.getPacketSender().sendVarbit(VARBIT_STAGE, nativeProgress(STAGE_EAVESDROPPED, player));
      player.moveTo(LISTENING_TILE);
      play(player, RED_AXE_DIRECTOR_CUTSCENE, LISTENING_VARIANT);
      return;
    }
    if (room === ROOM_CHASM_3) {
      enterRoom(player, ROOM_LIBRARY);
      player.moveTo(LIBRARY_TILE);
      return;
    }
    enterRoom(player, ROOM_DONE);
    play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-6");
  }

  function bookcaseInteraction(event) {
    const { player } = event;
    event.handled = true;
    if (stageOf(player) < STAGE_TUNNEL_ENTERED || quest.isComplete(player)) return;
    const state = library(player);
    if ((state & LIB_BOOK) === 0) {
      setLibrary(player, state | LIB_BOOK);
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-4-searching-the-bookcase");
      return;
    }
    play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-4-searching-the-bookcase-again");
  }

  function crateInteraction(event, objectId) {
    const { player } = event;
    event.handled = true;
    if (stageOf(player) < STAGE_TUNNEL_ENTERED || quest.isComplete(player)) return;
    const state = library(player);
    if (objectId === CRATE_ADMIN) {
      if ((state & LIB_ADMIN) === 0) {
        setLibrary(player, state | LIB_ADMIN);
        play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-4-searching-the-crate-with-administrative-info");
      } else {
        play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-searching-a-box-again");
      }
      return;
    }
    if (objectId === CRATE_LETTER) {
      if ((state & LIB_LETTER) === 0) {
        setLibrary(player, state | LIB_LETTER);
        play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-4-searching-the-crate-with-the-boatman-s-letter");
      } else {
        play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-searching-a-box-again");
      }
      return;
    }
    if ((state & LIB_REPORT) === 0) {
      setLibrary(player, state | LIB_REPORT);
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-4-searching-the-third-crate");
    } else {
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-searching-a-box-again");
    }
  }

  function caveEntranceInteraction(event, objectId) {
    const { player } = event;
    const location = event.location ?? {};
    if (stageOf(player) < STAGE_TUNNEL_ENTERED || quest.isComplete(player)) return;
    event.handled = true;
    if (objectId === PUZZLE_ENTRANCE) {
      player.moveTo(ROOM1_TILE);
      return;
    }
    if (objectId === PUZZLE_EXIT) return;
    if (objectId === STORY_EXIT_PREV) {
      player.moveTo(ROOM1_TILE);
      return;
    }
    // STORY_EXIT_NEXT. The archive exit (x >= 1900) asks to go deeper (handleChoice); the other one is the
    // listening room's hole into Room 3's chasm (rsprox.com 327b24a2 line 12501).
    if ((location.x ?? 0) >= 1900) {
      if ((library(player) & LIB_ALL) !== LIB_ALL) {
        play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-4-attempting-to-enter-the-next-room-without-inspecting-everything");
        return;
      }
      if (tunnelRoom(player) === ROOM_LIBRARY) play(player, RED_AXE_DIRECTOR_CUTSCENE, DEEPER_VARIANT);
      return;
    }
    if (tunnelRoom(player) === ROOM_LISTENING) {
      enterChasm(player, ROOM_CHASM_3, "exploring-the-closed-tunnel-room-3-entering-the-room");
    }
  }

  // ==========================================================================
  // Farming patch
  // ==========================================================================

  function patchInteraction(event, option) {
    const { player } = event;
    if (stageOf(player) < STAGE_RIND_ASKED || quest.isComplete(player)) return;
    event.handled = true;
    settleGrowth(player);
    const value = farming(player);
    if (option === "Rake") {
      if (!held(player, RAKE)) {
        player.sendMessage("You need a rake to do that.");
        return;
      }
      if (value < 3) {
        setFarming(player, value + 1);
        refreshPatch(player);
        player.sendMessage("You rake the weeds from the patch.");
      } else {
        player.sendMessage("The patch is already clear.");
      }
      return;
    }
    if (option === "Harvest") {
      if (value === 8) {
        if (!roomFor(player, [[KELDA_HOPS, 1]])) return;
        setFarming(player, 3);
        player.getInventory().adds(KELDA_HOPS, 1);
        refreshPatch(player);
        if (stageOf(player) < STAGE_HOPS_HARVESTED) quest.setStage(player, STAGE_HOPS_HARVESTED);
        player.sendMessage("You pick the kelda hops.");
      } else {
        player.sendMessage("The kelda hops aren't ready to harvest yet.");
      }
      return;
    }
    // Inspect.
    if (value === 8) {
      play(player, RIND, "brewing-inspecting-the-fully-grown-kelda-hops");
    } else if (value >= 4) {
      player.sendMessage("The kelda hops are still growing.");
    } else {
      player.sendMessage("The patch is empty.");
    }
  }

  function plantSeeds(player) {
    if (stageOf(player) < STAGE_RIND_ASKED) {
      play(player, RIND, "brewing-attempting-to-plant-kelda-seeds-before-asking-for-permission");
      return;
    }
    if (stageOf(player) >= STAGE_HOPS_HARVESTED) {
      player.sendMessage("You don't need to grow any more kelda hops.");
      return;
    }
    if (farming(player) !== 3) {
      player.sendMessage("The hops patch needs raking first.");
      return;
    }
    if (!held(player, KELDA_SEED, 4)) {
      player.sendMessage("You need four kelda seeds to plant the patch.");
      return;
    }
    if (!held(player, SEED_DIBBER)) {
      player.sendMessage("You need a seed dibber to do that.");
      return;
    }
    player.getInventory().deleteNumber(KELDA_SEED, 4);
    setFarming(player, 4);
    player.setAttribute(PLANT_TIME_ATTRIBUTE, Date.now());
    hopGrowth.start(player);
    quest.setStage(player, STAGE_PLANTED);
    refreshPatch(player);
    player.sendMessage("You plant the kelda seeds in the patch.");
  }

  // ==========================================================================
  // Brewing
  // ==========================================================================

  /**
   * The Kelda hops in a vat: only Keldagrim's (the transcript's line for another brewery) and only after
   * Rind has asked and before the quest is complete; they brew in 15 minutes (the Wiki's 15-20).
   */
  function questBrew(request) {
    if (request.brew !== KELDA_BREW) return;
    const { player } = request;
    if (stageOf(player) < STAGE_RIND_ASKED || quest.isComplete(player)) return;
    if (request.brewery !== BREWERY) {
      request.refusal = "These special hops need to be brewed in the Keldagrim brewery. Oh well...";
      return;
    }
    request.allow = true;
    request.durationMs = BREW_TIME_MS;
  }

  function stoutBrewed({ player, brew }) {
    if (brew !== KELDA_BREW || !questActive(player)) return;
    player.sendMessage("Perhaps I should have a look and see if my Kelda Stout has brewed...");
  }

  function stoutInBarrel({ player, brew }) {
    if (brew !== KELDA_BREW || !questActive(player)) return;
    if (stageOf(player) < STAGE_BREWED) quest.setStage(player, STAGE_BREWED);
  }

  function stoutPoured({ player, brew }) {
    if (brew !== KELDA_BREW || !questActive(player)) return;
    player.setAttribute(STOUT_ATTRIBUTE, true);
    if (stageOf(player) < STAGE_STOUT_COLLECTED) quest.setStage(player, STAGE_STOUT_COLLECTED);
  }

  // ==========================================================================
  // Object / item interactions
  // ==========================================================================

  function resolvedObject(event) {
    const base = event.objectId;
    return ObjectDefinition.forPlayer(base, event.player) ?? event.definition ?? null;
  }

  function optionOf(event, object) {
    const actions = object?.getActions?.() ?? event.definition?.getActions?.() ?? null;
    return actions?.[event.clickType - 1] ?? null;
  }

  function handleObjectInteraction(event) {
    const { objectId } = event;
    if (!QUEST_OBJECT_IDS.has(objectId)) return;
    const object = resolvedObject(event);
    const resolvedId = object?.getId?.() ?? objectId;
    if (resolvedId === KELDA_PATCH_MULTILOC || KELDA_PATCH_TRANSFORMS.has(resolvedId)) {
      return patchInteraction(event, optionOf(event, object));
    }
    if (objectId === DWARVEN_MACHINERY) return machineryInteraction(event);
    if (objectId === ROOM_BOX) return roomBoxInteraction(event);
    if (objectId === TUNNEL_CART) return cartInteraction(event, optionOf(event, object));
    if (objectId === TUNNEL_RETURN_CART) return returnCartInteraction(event);
    if (objectId === BOOKCASE) return bookcaseInteraction(event);
    if (objectId === CRATE_ADMIN || objectId === CRATE_LETTER || objectId === CRATE_REPORT) {
      return crateInteraction(event, objectId);
    }
    if (
      objectId === PUZZLE_ENTRANCE ||
      objectId === PUZZLE_EXIT ||
      objectId === STORY_EXIT_PREV ||
      objectId === STORY_EXIT_NEXT
    ) {
      return caveEntranceInteraction(event, objectId);
    }
  }

  function handleItemOnObject(event) {
    const { player, itemId } = event;
    if (!QUEST_OBJECT_IDS.has(event.objectId)) return;
    const object = resolvedObject(event);
    const resolvedId = object?.getId?.() ?? event.objectId;
    if (KELDA_PATCH_TRANSFORMS.has(resolvedId) || event.objectId === KELDA_PATCH_MULTILOC) {
      event.handled = true;
      if (itemId === KELDA_SEED) return plantSeeds(player);
      if (COMPOST_IDS.has(itemId)) {
        player.sendMessage("The soil in this patch is very rich - it's doesn't need compost.");
      }
      return;
    }
  }

  function handleItemAction(event) {
    const { player, itemId, option } = event;
    if (itemId === KELDA_STOUT && option === "Drink") {
      event.handled = true;
      play(player, DRUNKEN_DWARF_KELDAGRIM, "brewing-attempting-to-drink-the-kelda-stout");
      return;
    }
    if ((itemId === SQUARE_STONE_GREEN || itemId === SQUARE_STONE_YELLOW) && option === "Drop") {
      event.handled = true;
      play(player, RED_AXE_DIRECTOR_CUTSCENE, "exploring-the-closed-tunnel-room-1-attempting-to-drop-a-square-stone");
    }
  }

  // Food and Potions swallow first-click Eat/Drink in onItemFirstAction (and close any open
  // interface), so the final pub cutscene is claimed at the can-use gate that runs before
  // them; the bite/drink is consumed here to keep it a real one.
  function interceptPubMeal(event) {
    const { player, itemId, option } = event;
    if (event.action !== "action" || (option !== "Eat" && option !== "Drink")) return;
    if (itemId !== KEBAB && itemId !== BEER && itemId !== BEER_2) return;
    if (stageOf(player) !== STAGE_REPORTED) return;
    const location = player.getLocation();
    if (
      location.getX() < EAST_PUB.x1 || location.getX() > EAST_PUB.x2 ||
      location.getY() < EAST_PUB.y1 || location.getY() > EAST_PUB.y2
    ) {
      return;
    }
    event.allow = false;
    player.getInventory().deleteNumber(itemId, 1);
    if (itemId === BEER || itemId === BEER_2) player.getInventory().adds(BEER_GLASS, 1);
    play(player, DRUNKEN_DWARF_4, "finishing-up-final-cutscene");
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function seedLine(player, bit, label) {
    return hasSeed(player, bit)
      ? `<str>I have the ${label} Kelda seed.</str>`
      : `I don't have the ${label} Kelda seed yet.`;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Commander Veldaban asked me to find out what the Red Axe</str>",
        "<str>is up to after they left Keldagrim.</str>",
        "<str>I brewed Kelda stout, followed the drunken dwarf's tale into a</str>",
        "<str>hidden tunnel and saw the Red Axe's chaos dwarf army.</str>",
        "<str>Grunsh wiped my memory, but Veldaban promised to keep looking.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_REPORTED) {
      return [
        "<str>I saw the Red Axe's chaos dwarf army, but Grunsh wiped my memory.</str>",
        "I have a strange craving for a beer and a kebab. I should have",
        "a beer and a kebab in the <col=800000>Laughing Miner</col> in east Keldagrim.",
      ];
    }
    if (stage >= STAGE_WITNESSED) {
      return [
        "Hi hi hi ha ha ha ha.",
        "Lalalalalalalalala.",
        "Rock hot nice butterfly bad wolf sing song down the river.",
        "I saw... I saw... I saw kebabs? Wearing silly hats! Yes!",
        "<col=800000>AHAHAHAHA, I've gone totally mad! AHAHAHAHA!</col>",
      ];
    }
    if (stage >= STAGE_TUNNEL_ENTERED) {
      const lines = [
        "<str>Commander Veldaban asked me to find out what the Red Axe is up to.</str>",
        "<str>I brewed Kelda stout and heard the drunken dwarf's tale of a</str>",
        "<str>boarded up mine tunnel; the company director had it opened.</str>",
        "",
      ];
      if (stage === STAGE_EAVESDROPPED || stage === STAGE_LIBRARY_SEARCHED) {
        lines.push("I overheard the Red Axe plotting in the closed tunnel.");
        lines.push("I should explore the rest of the mines.");
      } else {
        lines.push("I should search the box, set the dwarven machinery and");
        lines.push("ride the cart across the chasm.");
      }
      return lines;
    }
    if (stage >= STAGE_TUNNEL_OPENED) {
      return [
        "<str>Commander Veldaban asked me to find out what the Red Axe is up to.</str>",
        "<str>I brewed Kelda stout and heard the drunken dwarf's tale of a</str>",
        "<str>boarded up tunnel south of the cart station.</str>",
        "",
        "The director had the boarding removed. I should talk to the",
        "<col=800000>cart conductor</col> and ride into the tunnel.",
      ];
    }
    if (stage >= STAGE_STORY_HEARD) {
      return [
        "<str>Commander Veldaban asked me to find out what the Red Axe is up to.</str>",
        "<str>I brewed Kelda stout for the drunken dwarf and heard his tale</str>",
        "<str>about a boarded up mine tunnel south of the cart station.</str>",
        "",
        "I should tell <col=800000>Commander Veldaban</col> what I heard.",
      ];
    }
    if (stage >= STAGE_STOUT_COLLECTED) {
      return [
        "<str>I gathered four Kelda seeds and grew them into hops.</str>",
        "<str>I brewed the hops into Kelda stout at the Keldagrim brewery.</str>",
        "",
        "I should take the <col=800000>Kelda stout</col> to the <col=800000>drunken dwarf</col>",
        "in east Keldagrim.",
      ];
    }
    if (stage >= STAGE_HOPS_HARVESTED) {
      return [
        "<str>I gathered four Kelda seeds and grew them into hops.</str>",
        "",
        "I should brew the <col=800000>Kelda hops</col> into stout at the brewery",
        "upstairs in the <col=800000>Laughing Miner</col>.",
      ];
    }
    if (stage >= STAGE_PLANTED) {
      const lines = [
        "<str>I gathered four Kelda seeds and Rind let me use the palace patch.</str>",
        "",
      ];
      if (farming(player) >= 8) lines.push("My <col=800000>Kelda hops</col> are fully grown - I should harvest them.");
      else lines.push("My kelda seeds are growing in the palace garden patch.");
      return lines;
    }
    if (stage >= STAGE_SEEDS_GATHERED) {
      return [
        "The drunken dwarf wants 'the REALLY good stuff' - Kelda stout.",
        "I have all four <col=800000>Kelda seeds</col>. I should ask",
        "<col=800000>Rind the gardener</col> in west Keldagrim how to grow them.",
      ];
    }
    const seedLines = [
      seedLine(player, SEED_BASE, "first"),
      seedLine(player, SEED_ROWDY, "rowdy dwarf's"),
      seedLine(player, SEED_GAUSS, "Gauss's"),
      seedLine(player, SEED_KHORVAK, "Khorvak's"),
    ];
    if (stage >= STAGE_BEER_GIVEN) {
      return [
        "<str>Commander Veldaban asked me to spy on the Red Axe.</str>",
        "<str>I gave the drunken dwarf a beer; he wants Kelda stout.</str>",
        "",
        "I need <col=800000>four Kelda seeds</col> from his drinking buddies,",
        "then I must grow them into hops.",
        ...seedLines,
      ];
    }
    if (stage >= STAGE_DWARF_TOLD) {
      return [
        "<str>Commander Veldaban asked me to spy on the Red Axe.</str>",
        "",
        "The <col=800000>drunken dwarf</col> in east Keldagrim will talk for a",
        "beer. I should buy one at the Laughing Miner or the King's Axe Inn.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>Commander Veldaban asked me to spy on the Red Axe.</str>",
        "",
        "I should talk to the <col=800000>drunken dwarf</col> in his house in",
        "east Keldagrim.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Commander Veldaban</col>",
      "in the Black Guard headquarters in <col=800000>Keldagrim</col>.",
    ];
  }

  // ==========================================================================
  // Rewards
  // ==========================================================================

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.COOKING, 5000);
    player.getSkillManager().addExperiences(Skill.FARMING, 5000);
    giveReward(player, DWARVEN_STOUT_M, 1); // registerQuest adds the first
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(SEEDS_ATTRIBUTE);
  api.persistAttribute(FARMING_ATTRIBUTE);
  api.persistAttribute(PLANT_TIME_ATTRIBUTE);
  api.persistAttribute(VAT_ATTRIBUTE, 0);
  api.persistAttribute(VAT_WATER_ATTRIBUTE, 0);
  api.persistAttribute(VAT_MALT_ATTRIBUTE, 0);
  api.persistAttribute(BREW_TIME_ATTRIBUTE, 0);
  api.persistAttribute(BARREL_ATTRIBUTE, 0);
  api.persistAttribute(BOARDING_ATTRIBUTE);
  api.persistAttribute(BEER_ATTRIBUTE);
  api.persistAttribute(LETTER_ATTRIBUTE);
  api.persistAttribute(LIBRARY_ATTRIBUTE);
  api.persistAttribute(LEGACY_PUZZLE_ATTRIBUTE, 0);
  api.persistAttribute(ROOM_ATTRIBUTE, 0);
  api.persistAttribute(BOXES_ATTRIBUTE, 0);
  api.persistAttribute(REQUEST_ATTRIBUTE);
  api.persistAttribute(REQUEST_TIME_ATTRIBUTE);
  api.persistAttribute(STOUT_ATTRIBUTE);
  api.persistAttribute(CONDUCTOR_ATTRIBUTE);
  api.persistAttribute(OVERHEARD_ATTRIBUTE);

  // QH 06da90's forget_quest brewing/tunnel/memory phases; cache DB completes at 140.
  // The authored compact stages and existing side-varbit saves remain unchanged.
  function nativeProgress(stage, player) {
    stage |= 0;
    if ((stage === STAGE_STORY_HEARD || stage === STAGE_VELDABAN_BRIEFED) && player.getAttribute(CONDUCTOR_ATTRIBUTE)) return 80;
    if (stage === STAGE_STOUT_COLLECTED) return player.getAttribute(TALE_ATTRIBUTE) === true ? 65 : 60;
    // 105 while the Red Axe scene plays, 110 once it has ended (and in saves from before, which had 105 throughout).
    if (stage === STAGE_EAVESDROPPED) return player.getAttribute(OVERHEARD_ATTRIBUTE) ? 110 : 105;
    const phases = [0, 10, 20, 30, 30, 40, 40, 50, 50, 60, 70, 70, 100, 100, 105, 118, 120, 130, 140];
    return phases[Math.max(0, Math.min(stage, STAGE_COMPLETE))];
  }

  quest = registerQuest(api, {
    key: "forgettable_tale",
    name: "Forgettable Tale...",
    varpId: VARP_FORGET,
    varbitId: VARBIT_STAGE,
    varbitValue: nativeProgress,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [74, 128],
    scrollTitle: "You have completed Forgettable Tale...",
    scrollItemId: KELDA_HOPS,
    rewardText: ["2 Quest Points", "5,000 Farming XP", "5,000 Cooking XP", "2 Mature Dwarven Stouts"],
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.COOKING.getIndex(), amount: 5000, label: "Cooking" },
      { skillId: Skill.FARMING.getIndex(), amount: 5000, label: "Farming" },
    ],
    rewardItemId: DWARVEN_STOUT_M,
    rewardItemLabel: "2 x Dwarven stout(m)",
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  // A talk that is over does nothing more: asked first, and what its lines and boxes carry is held last.
  for (const name of ["hook", "choice", "action", "menu"]) api.onCustomEvent(`npc-dialogue:${name}`, Talks.endsAt);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:line", Talks.hold);
  api.onCustomEvent("npc-dialogue:action", Talks.hold);
  api.onCustomEvent("interface:opened", Talks.windowOpened);
  api.onCustomEvent("player:input", Talks.answered);
  api.onCustomEvent("keldagrim-tasks:giver-held", keldagrimGiverHeld);
  api.onCustomEvent("agent:advance-time", handleAdvanceTime);
  api.onCustomEvent("brewing:quest-brew", questBrew);
  api.onCustomEvent("brewing:brewed", stoutBrewed);
  api.onCustomEvent("brewing:valve", stoutInBarrel);
  api.onCustomEvent("brewing:poured", stoutPoured);
  api.onNpcInteraction(talkDrunkenDwarf);
  for (const name of OWN_TALKERS) api.onNpcInteraction(name, { "Talk-to": talkToOwn });
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("minecarts:closed-tunnel", rideIntoTunnel);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemAction(handleItemAction);
  api.onCanUseItem(interceptPubMeal);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(handleDeath);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  Junctions.attach(api);
};
