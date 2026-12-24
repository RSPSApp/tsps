/**
 * The Giant Dwarf (members).
 *
 * The words come from the "The Giant Dwarf" transcript page; this plugin supplies
 * the variant selector for the boatman, Veldaban, Blasidar, Riki, Vermundi, Hugi,
 * Saro, Dromund, Santiri, Reldo and Thurgo, the prose-condition answers, the
 * clothes/boots/axe gathering chains, the Riki hand-in, the consortium errand
 * loop and the Veldaban meeting that completes the quest.
 *
 * Stages (varbit 571 "giantdwarf_quest", varp 482 "giantdwarf_main"; values are
 * the cache's own, from cache dbTable 0 row 63: column 19 completion = 50, and
 * RuneLite's quest helper steps map 0/5/10/20/30/40): 0 not started, 5 boat ride
 * done and Veldaban has asked for help, 10 Veldaban's task accepted (go to
 * Blasidar), 20 Blasidar's item list (boots/clothes/axe), 30 items handed to Riki
 * and Blasidar told (Consortium head decision), 40 joined a company and promised
 * support at the meeting, 50 complete.
 *
 * Sibling varbits of varp 482, from cache 571-584/2781-2782: 576 model_state bits
 * 11-14 (Riki's model: 1 clothes, 2 boots, 4 axe - the spawn 3197 transforms on
 * it), 577 original_company / 578 current_company bits 15-22 (company ids 1-8 per
 * RuneLite quest helper), 580 pie_given, 584 vermundi_givenbook, 2781 had the axe
 * fully fixed, 2782 got the boot pair.
 *
 * Source: OSRS Wiki "The Giant Dwarf", its transcript page and quick guide (not
 * the pre-9-November-2022 gender variants, which are never selected); RuneLite
 * quest-helper for the stage values and consortium scoring (75 points -> director,
 * 100 -> join); the cache for every id, varbit and item state.
 *
 * Route cross-check: RuneLite Quest Helper "The Giant Dwarf" (Zoinkwiz/quest-helper
 * pinned 06da90f982518a093f2fe1c9cfac5547fa7053d3) for the mandatory step order,
 * requirements and consortium scoring; the recorded transcript provides the words.
 *
 * Requirements enforced at the start: 12 Crafting, 16 Firemaking, 33 Magic,
 * 14 Thieving and the standard spellbook (Quest Helper's list).
 * Item weights are cache grams, so the bookcase compares carried weight against
 * 30,000g. The current Varrock Reldo (22428) is handled explicitly. Company
 * secretaries/directors use canonical named Talk-to bindings; the shared
 * ForgettableTale director hook must return false when it defers (see
 * jobs/varrock-keldagrim.shared.md) or it claims Talk-to before this plugin.
 * A declined Veldaban task can be re-offered.
 *
 * Gaps / approximations:
 *  - Dromund is static, so both boot pickups use a 50% "he is not looking" roll.
 *    The probability is an inference: the transcript and Quest Helper show both
 *    outcomes but no capture establishes the chance. The right boot supports the
 *    real Telekinetic Grab event; rejected grabs restore the ground item so it
 *    stays reclaimable. Picking it up by hand plays the cat branch (6GAow8).
 *  - The consortium loop tracks one task at a time; +20 per ore delivery, +12 per bar
 *    delivery, -2 for cancelling or failing, +20 once for the Purple Pewter H.A.M. headstart.
 *    Wiki time limits: ore 10 minutes plus 1 a requested item, bars 10 plus 2 an item. Ours:
 *    the limit is wall-clock time from "I'll take it." (the Wiki does not say whether time
 *    logged out counts); a task past it is cleared silently with the -2 on the next Talk-to with
 *    a secretary or director (no source gives a message). Talking to another company's
 *    secretary with a task taken or on offer cancels it (-2 to the old company) and switches;
 *    the Wiki only says "Progress is not shared between companies".
 *  - The opening uses the Wiki's event order, dedicated cache151/152/172 and
 *    integrated model7023/sequence2138 in a private copy. Camera/reading times are
 *    authored, not captured retail choreography. Recordings3278/70 show optional
 *    Skip only; the current server's optional Skip policy is retained. Later
 *    statue/council scenes remain transcript prose.
 */
module.exports = function registerGiantDwarfQuest(api) {
  const { ActionDialogue, DialogueChainBuilder, Item, ItemIdentifiers, Location, MagicSpellbook,
    NpcIdentifiers, ObjectIdentifiers, Skill, StatementDialogue } = api.core;
  const { registerQuest, startTranscript, loadTranscripts } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const { maySetOff, talkMaySetOff, placeOf } = require("../../world/LastClick");
  const { aboard } = require("../../world/Landing");
  const { journal } = require("../giantdwarf/Journal.GiantDwarf");

  // ==========================================================================
  // Page, variants
  // ==========================================================================

  const PAGE = "The Giant Dwarf";
  const FADE_UID = (161 << 16) | 1;
  // Matching cache242: centered 512x334 mainmodal, separate from the ordinary chatbox.
  const BOAT_SCENE_UID = (161 << 16) | 16;
  const BOAT_STORY_GROUP = 151;
  const BOAT_TITLES_GROUP = 152;
  const BOAT_CRASH_GROUP = 172;
  // Actual7023 skins/base205/7518 frames link both the boat assembly and statue
  // breakup to this native sequence.172:2 is parchment and172:3 the planar map.
  const BOAT_INTEGRATED_MODEL_UID = (BOAT_CRASH_GROUP << 16) | 4;
  const BOAT_CRASH_SEQUENCE = 2138;
  // 310 +65*7 +6*5 graphics cycles before the final20001 hold: nominal15.9s.
  //27world ticks is our authored schedule, not observed retail/client timing.
  const BOAT_CRASH_TICKS = 27;
  const BOAT_GUARD_ID = NpcIdentifiers.BLACK_GUARD_BERSERKER;
  const BOAT_VELDABAN_ID = NpcIdentifiers.COMMANDER_VELDABAN;
  const BOAT_TITLE_PARENTS = [0, 3, 6];
  const BOAT_STORY_LINES = 9;
  const BOAT_SCENE_RECOVERY_ATTRIBUTE = "giant-dwarf:boat-scene-exit";

  const BOATMAN_START_VARIANT = "starting-off-talking-to-dwarven-boatman";
  const VELDABAN_AGAIN_VARIANT = "starting-off-talking-to-veldaban-again-after-agreeing-to-help";
  const VELDABAN_MEETING_VARIANT = "art-by-committee-talking-to-commander-veldaban";
  const MEETING_VARIANT = "art-by-committee-the-consortium-meeting";
  const BLASIDAR_START_VARIANT = "starting-off-talking-to-blasidar-the-sculptor";
  const BLASIDAR_DECLINED_VARIANT =
    "starting-off-talking-to-blasidar-the-sculptor-talking-to-blasidar-after-declining-to-help";
  const BLASIDAR_ITEMS_VARIANT = "the-head-of-a-dwarf-talking-to-blasidar-the-sculptor-before-giving-the-items-to-riki";
  const BLASIDAR_AFTER_ITEMS_VARIANT =
    "the-head-of-a-dwarf-talking-to-blasidar-the-sculptor-after-giving-the-items-to-riki";
  const BLASIDAR_AGAIN_VARIANT = "the-head-of-a-dwarf-talking-to-blasidar-the-sculptor-again";
  const RIKI_BEFORE_VARIANT = "starting-off-talking-to-riki-before-agreeing-to-help";
  const RIKI_AFTER_TALK_VARIANT = "the-head-of-a-dwarf-talking-to-riki-the-sculptor-s-model-after-talking-to-blasidar";
  const RIKI_AFTER_GIVING_VARIANT =
    "the-head-of-a-dwarf-talking-to-riki-the-sculptor-s-model-after-giving-all-items-to-him";
  const RIKI_ALL_VARIANT = "the-head-of-a-dwarf-talking-to-riki-the-sculptor-s-model-with-all-items";
  const RIKI_TWO_VARIANT = "the-head-of-a-dwarf-talking-to-riki-the-sculptor-s-model-with-two-items-left";
  const RIKI_ONE_VARIANT = "the-head-of-a-dwarf-talking-to-riki-the-sculptor-s-model-with-one-item-left";
  const RIKI_CLOTHES_VARIANT = "the-head-of-a-dwarf-talking-to-riki-the-sculptor-s-model-with-clothes-but-not-other-items";
  const RIKI_AXE_VARIANT = "the-head-of-a-dwarf-talking-to-riki-the-sculptor-s-model-with-the-battleaxe-but-not-other-items";
  const RIKI_NOTHING_VARIANT = "the-head-of-a-dwarf-talking-to-riki-the-sculptor-s-model-before-giving-him-anything";
  const VERMUNDI_FIRST_VARIANT = "clothes-fit-for-a-king-talking-to-vermundi";
  const VERMUNDI_RETURN_VARIANT = "clothes-fit-for-a-king-returning-to-vermundi";
  const VERMUNDI_BOOK_VARIANT = "clothes-fit-for-a-king-talking-to-vermundi-after-giving-her-the-book";
  const BOOK_VARIANT = "clothes-fit-for-a-king-retrieving-the-book";
  const LIGHT_AGAIN_VARIANT =
    "clothes-fit-for-a-king-attempting-to-light-the-spinning-machine-after-it-is-already-lit";
  const WEARING_CLOTHES_VARIANT = "clothes-fit-for-a-king-wearing-the-clothes";
const CLOTHES_PICKUP_VARIANT = "clothes-fit-for-a-king-attempting-to-pick-up-exquisite-clothes-when-you-already-have-some";
const AXE_PICKUP_VARIANT = "an-axe-fit-for-a-king-talking-to-santiri-again-trying-to-pick-up-the-axe-while-already-having-one";
  const SARO_FIRST_VARIANT = "boots-fit-for-a-king-talking-to-saro";
  const SARO_AGAIN_VARIANT = "boots-fit-for-a-king-talking-to-saro-again";
  const DROMUND_FIRST_VARIANT = "boots-fit-for-a-king-talking-to-dromund";
  const DROMUND_AGAIN_VARIANT = "boots-fit-for-a-king-talking-to-dromund-again";
  const BOOT_BEFORE_VARIANT = "boots-fit-for-a-king-trying-to-take-the-boots-before-talking-to-dromund";
  const LEFT_BOOT_VARIANT = "boots-fit-for-a-king-taking-the-left-boot";
  const RIGHT_BOOT_VARIANT = "boots-fit-for-a-king-taking-the-right-boot";
  const SIMILAR_BOOT_VARIANT = "boots-fit-for-a-king-trying-to-pick-up-a-boot-while-already-having-one-that-looks-similar";
  const BOOTS_DONE_VARIANT =
    "boots-fit-for-a-king-trying-to-pick-up-the-left-or-right-boot-while-already-having-the-exquisite-boots";
  const WEARING_BOOTS_VARIANT = "boots-fit-for-a-king-wearing-the-boots";
  const DROPPING_BOOTS_VARIANT = "boots-fit-for-a-king-dropping-the-boots";
  const SANTIRI_FIRST_VARIANT = "an-axe-fit-for-a-king-talking-to-santiri";
  const SANTIRI_AGAIN_VARIANT = "an-axe-fit-for-a-king-talking-to-santiri-again";
  const SANTIRI_SAPPHIRES_BEFORE_VARIANT =
    "an-axe-fit-for-a-king-using-sapphires-on-the-axe-before-having-thurgo-repair-it";
  const SANTIRI_SAPPHIRES_AFTER_VARIANT =
    "an-axe-fit-for-a-king-using-the-sapphires-on-the-axe-after-having-thurgo-repair-it";
  const WIELD_RESTORED_AXE_VARIANT = "an-axe-fit-for-a-king-trying-to-wield-the-restored-axe";
  const HUGI_LIBRARY_OPTION = "Can you tell me more about the library?";
  const HUGI_CLOTHES_VARIANT = "clothes-fit-for-a-king-talking-to-hugi";
  const HUGI_IMCANDO_VARIANT = "an-axe-fit-for-a-king-talking-to-hugi-with-the-knight-s-sword-incomplete";
  const RELDO_IMCANDO_VARIANT = "an-axe-fit-for-a-king-talking-to-reldo-with-the-knight-s-sword-incomplete";
  const THURGO_REPAIRED_VARIANT = "an-axe-fit-for-a-king-talking-to-thurgo-after-he-has-repaired-the-axe";
  const THURGO_AXE_VARIANT = "an-axe-fit-for-a-king-talking-to-thurgo";
  const THURGO_IRON_BAR_VARIANT = "an-axe-fit-for-a-king-talking-to-thurgo-after-being-asked-for-an-iron-bar";
  const THURGO_REPAIR_OPTION = "Can you repair that axe now?";
  const SECRETARY_VARIANT = "the-head-of-a-dwarf-talking-to-a-company-secretary";
  const SECRETARY_OWN_OPTIONS = new Set(["Who are you?", "Where am I?", "I have to go!"]);
  const SECRETARY_WORK_OPTION = "Is there anything I can help you with?";
  const SECRETARY_TURN_IN_VARIANT = "the-head-of-a-dwarf-talking-to-a-company-secretary-turning-in-items";
  const RED_AXE_SECRETARY_VARIANT = "the-head-of-a-dwarf-talking-to-a-company-secretary-talking-to-the-red-axe-secretary";
  const DIRECTOR_VARIANT = "the-head-of-a-dwarf-talking-to-a-company-director";
  const DIRECTOR_TURN_IN_VARIANT = "the-head-of-a-dwarf-talking-to-a-company-director-turning-in-items";
  const RED_AXE_DIRECTOR_VARIANT = "the-head-of-a-dwarf-talking-to-a-company-director-talking-to-the-red-axe-director";

  // ==========================================================================
  // Ids
  // ==========================================================================

  const BOATMAN_NPC_IDS = new Set([
    NpcIdentifiers.DWARVEN_BOATMAN, // 2433, the city dock
    NpcIdentifiers.DWARVEN_BOATMAN_3, // 7725, at the mine before the ride
    NpcIdentifiers.DWARVEN_BOATMAN_4, // 7726, after the quest is started
  ]);
  const CITY_BOATMAN_NPC_ID = NpcIdentifiers.DWARVEN_BOATMAN;
  // Matching cache 242: the mine's spawned 2432 transforms into 7725/7726 for its viewer.
  const MINES_BOATMAN_ROOT_ID = 2432;
  const BOATMAN_MINES_VARIANT = "standard-dialogue-mines";
  const BOATMAN_CITY_VARIANT = "standard-dialogue-keldagrim";
  const BOATMAN_RETURN_REPLY = "Yes, please take me.";
  // Live's landing tiles for the repeat ride (local 1002261 ticks 4688, 5040, 510; local 1002271
  // tick 474; local 1001613 tick 2619): every ride to the mines and to the city lands on these.
  const MINES_BOAT_LANDING = new Location(2838, 10127, 0);
  const CITY_BOAT_LANDING = new Location(2892, 10225, 0);
  // The ride as captured: fade out at once, busy the next tick, the message and the move 3 ticks
  // in, the fade back 1 tick later and the overlay closed (busy cleared) 3 ticks after that.
  const BOAT_RIDE_BUSY_TICKS = 1;
  const BOAT_RIDE_MOVE_TICKS = 3;
  const BOAT_RIDE_FADE_IN_TICKS = 4;
  const BOAT_RIDE_CLOSE_TICKS = 7;
  const VELDABAN_NPC_IDS = new Set([
    NpcIdentifiers.COMMANDER_VELDABAN, // 2228
    NpcIdentifiers.COMMANDER_VELDABAN_2, // 6045
  ]);
  const BLASIDAR_NPC_ID = NpcIdentifiers.BLASIDAR_THE_SCULPTOR; // 2347
  const RIKI_NPC_IDS = new Set([
    NpcIdentifiers.RIKI_THE_SCULPTORS_MODEL, // 2348
    NpcIdentifiers.RIKI_THE_SCULPTORS_MODEL_2, // 2349
    NpcIdentifiers.RIKI_THE_SCULPTORS_MODEL_3, // 2350
    NpcIdentifiers.RIKI_THE_SCULPTORS_MODEL_4, // 2351
    NpcIdentifiers.RIKI_THE_SCULPTORS_MODEL_5, // 2352
    NpcIdentifiers.RIKI_THE_SCULPTORS_MODEL_6, // 2353
    NpcIdentifiers.RIKI_THE_SCULPTORS_MODEL_7, // 2354
    NpcIdentifiers.RIKI_THE_SCULPTORS_MODEL_8, // 2355
  ]);
  const SANTIRI_NPC_ID = NpcIdentifiers.SANTIRI; // 2357
  const SARO_NPC_ID = NpcIdentifiers.SARO; // 2358
  const VERMUNDI_NPC_ID = NpcIdentifiers.VERMUNDI; // 2367
  const LIBRARIAN_NPC_ID = NpcIdentifiers.LIBRARIAN; // 2370
  const DROMUND_NPC_ID = NpcIdentifiers.DROMUND; // 2374
  const RELDO_NPC_IDS = new Set([NpcIdentifiers.RELDO, NpcIdentifiers.RELDO_2, 22428]); // 4242/4243 + current Varrock Reldo
  const THURGO_NPC_ID = NpcIdentifiers.THURGO; // 4733
  const RED_AXE_SECRETARY_NPC_ID = NpcIdentifiers.RED_AXE_SECRETARY; // 5997
  const RED_AXE_DIRECTOR_NPC_ID = NpcIdentifiers.RED_AXE_DIRECTOR_4; // 6025

  const PURPLE_PEWTER_COMPANY = 1;
  const COMPANIES = [
    {
      id: PURPLE_PEWTER_COMPANY,
      name: "Purple Pewter",
      secretaryName: "Purple Pewter Secretary",
      directorName: "Purple Pewter Director",
      secretary: NpcIdentifiers.PURPLE_PEWTER_SECRETARY, // 5990
      director: NpcIdentifiers.PURPLE_PEWTER_DIRECTOR_3, // 5998
    },
    {
      id: 2,
      name: "Yellow Fortune",
      secretaryName: "Yellow Fortune Secretary",
      directorName: "Yellow Fortune Director",
      secretary: NpcIdentifiers.YELLOW_FORTUNE_SECRETARY, // 5991
      director: NpcIdentifiers.YELLOW_FORTUNE_DIRECTOR_2, // 6000
    },
    {
      id: 3,
      name: "Blue Opal",
      secretaryName: "Blue Opal Secretary",
      directorName: "Blue Opal Director",
      secretary: NpcIdentifiers.BLUE_OPAL_SECRETARY, // 5992
      director: NpcIdentifiers.BLUE_OPAL_DIRECTOR_2, // 5999
    },
    {
      id: 4,
      name: "Green Gemstone",
      secretaryName: "Green Gemstone Secretary",
      directorName: "Green Gemstone Director",
      secretary: NpcIdentifiers.GREEN_GEMSTONE_SECRETARY, // 5993
      director: NpcIdentifiers.GREEN_GEMSTONE_DIRECTOR_2, // 6021
    },
    {
      id: 5,
      name: "White Chisel",
      secretaryName: "White Chisel Secretary",
      directorName: "White Chisel Director",
      secretary: NpcIdentifiers.WHITE_CHISEL_SECRETARY, // 5994
      director: NpcIdentifiers.WHITE_CHISEL_DIRECTOR_2, // 6022
    },
    {
      id: 6,
      name: "Silver Cog",
      secretaryName: "Silver Cog Secretary",
      directorName: "Silver Cog Director",
      secretary: NpcIdentifiers.SILVER_COG_SECRETARY, // 5995
      director: NpcIdentifiers.SILVER_COG_DIRECTOR_2, // 6023
    },
    {
      id: 7,
      name: "Brown Engine",
      secretaryName: "Brown Engine Secretary",
      directorName: "Brown Engine Director",
      secretary: NpcIdentifiers.BROWN_ENGINE_SECRETARY, // 5996
      director: NpcIdentifiers.BROWN_ENGINE_DIRECTOR_2, // 6024
    },
  ];
  const COMPANY_BY_ID = new Map(COMPANIES.map((company) => [company.id, company]));
  const SECRETARY_COMPANY_BY_ID = new Map(COMPANIES.map((company) => [company.secretary, company]));
  const DIRECTOR_COMPANY_BY_ID = new Map(COMPANIES.map((company) => [company.director, company]));
  const SECRETARY_NPC_IDS = new Set(COMPANIES.map((company) => company.secretary));
  const DIRECTOR_NPC_IDS = new Set(COMPANIES.map((company) => company.director));
  const SECRETARY_NAMES = [...COMPANIES.map((company) => company.secretaryName), "Red Axe Secretary"];
  const DIRECTOR_NAMES = [...COMPANIES.map((company) => company.directorName), "Red Axe Director"];

  const BOOK_ITEM = ItemIdentifiers.BOOK_ON_COSTUMES; // 5065
  const CLOTHES_ITEM = ItemIdentifiers.EXQUISITE_CLOTHES; // 5067
  const EXQUISITE_BOOTS_ITEM = ItemIdentifiers.EXQUISITE_BOOTS; // 5064
  const LEFT_BOOT_ITEM = ItemIdentifiers.LEFT_BOOT; // 5062
  const RIGHT_BOOT_ITEM = ItemIdentifiers.RIGHT_BOOT; // 5063
  const MEETING_NOTES_ITEM = ItemIdentifiers.MEETING_NOTES; // 5066
  const AXE_ITEM = ItemIdentifiers.DWARVEN_BATTLEAXE; // 5056, rusty
  const AXE_SHARPENED_ITEM = ItemIdentifiers.DWARVEN_BATTLEAXE_2; // 5057, blade fixed
  const AXE_SAPPHIRES_ITEM = ItemIdentifiers.DWARVEN_BATTLEAXE_3; // 5058, sapphires set
  const AXE_RESTORED_ITEM = ItemIdentifiers.DWARVEN_BATTLEAXE_4; // 5059, fully restored
  const AXE_ITEM_IDS = new Set([AXE_ITEM, AXE_SHARPENED_ITEM, AXE_SAPPHIRES_ITEM, AXE_RESTORED_ITEM]);
  const COINS_ITEM = ItemIdentifiers.COINS; // 995
  const SAPPHIRE_ITEM = ItemIdentifiers.SAPPHIRE; // 1607
  const COAL_ITEM = ItemIdentifiers.COAL; // 453
  // Vermundi's machine takes any ordinary logs (Wiki: not arctic pine, redwood or coloured logs).
  const LOG_ITEMS = [
    ItemIdentifiers.LOGS, ItemIdentifiers.OAK_LOGS, ItemIdentifiers.WILLOW_LOGS, ItemIdentifiers.TEAK_LOGS,
    ItemIdentifiers.MAPLE_LOGS, ItemIdentifiers.MAHOGANY_LOGS, ItemIdentifiers.YEW_LOGS, ItemIdentifiers.MAGIC_LOGS,
    ItemIdentifiers.ACHEY_TREE_LOGS,
  ];
  const TINDERBOX_ITEM = ItemIdentifiers.TINDERBOX; // 590
  const IRON_BAR_ITEM = ItemIdentifiers.IRON_BAR; // 2351
  const REDBERRY_PIE_ITEM = ItemIdentifiers.REDBERRY_PIE; // 2325
  const CLOTHES_PRICE = 200;
  const SAPPHIRES_REQUIRED = 3;
  const HAM_ITEM_IDS = new Set([
    ItemIdentifiers.HAM_HOOD, // 4302
    ItemIdentifiers.HAM_SHIRT, // 4298
    ItemIdentifiers.HAM_ROBE, // 4300
    ItemIdentifiers.HAM_CLOAK, // 4304
    ItemIdentifiers.HAM_GLOVES, // 4308
    ItemIdentifiers.HAM_BOOTS, // 4310
  ]);

  const ORES = [
    { id: ItemIdentifiers.COPPER_ORE, name: "copper ore" }, // 436
    { id: ItemIdentifiers.TIN_ORE, name: "tin ore" }, // 438
    { id: ItemIdentifiers.CLAY, name: "clay" }, // 434
    { id: ItemIdentifiers.IRON_ORE, name: "iron ore" }, // 440
    { id: ItemIdentifiers.SILVER_ORE, name: "silver ore" }, // 442
    { id: ItemIdentifiers.COAL, name: "coal" }, // 453
    { id: ItemIdentifiers.GOLD_ORE, name: "gold ore" }, // 444
    { id: ItemIdentifiers.MITHRIL_ORE, name: "mithril ore" }, // 447
  ];
  const BARS = [
    { id: ItemIdentifiers.BRONZE_BAR, name: "bronze bar" }, // 2349
    { id: ItemIdentifiers.IRON_BAR, name: "iron bar" }, // 2351
    { id: ItemIdentifiers.STEEL_BAR, name: "steel bar" }, // 2353
    { id: ItemIdentifiers.SILVER_BAR, name: "silver bar" }, // 2355
    { id: ItemIdentifiers.GOLD_BAR, name: "gold bar" }, // 2357
    { id: ItemIdentifiers.MITHRIL_BAR, name: "mithril bar" }, // 2359
  ];
  const ORE_BY_ID = new Map(ORES.map((entry) => [entry.id, entry.name]));
  const BAR_BY_ID = new Map(BARS.map((entry) => [entry.id, entry.name]));

  const SPINNING_MACHINE_OBJECT = ObjectIdentifiers.SPINNING_MACHINE; // 6080, at 2885,10188
  const BOOKCASE_LADDER_OBJECT = ObjectIdentifiers.BOOKCASE_19; // 6092, "Climb" in the library

  // ==========================================================================
  // Varbits / stages / attributes / tiles
  // ==========================================================================

  const VARP_GIANT_DWARF = 482; // "giantdwarf_main"
  const VARBIT_STAGE = 571; // "giantdwarf_quest", bits 0-6
  const VARBIT_VELDABAN_INTRODUCED = 572; // bit 7
  const VARBIT_SCULPTOR_INTRODUCED = 573; // bit 8
  const VARBIT_STATUE_INVIS = 575; // bit 10, the broken statue is gone until Riki's model is finished
  const VARBIT_MODEL_STATE = 576; // "giantdwarf_model_state", bits 11-14
  const VARBIT_ORIGINAL_COMPANY = 577; // "giantdwarf_original_company", bits 15-18
  const VARBIT_CURRENT_COMPANY = 578; // "giantdwarf_current_company", bits 19-22
  const VARBIT_PIE_GIVEN = 580; // "giantdwarf_pie_given", bit 24
  const VARBIT_RED_TRADERS_GONE = 581; // bit 25
  const VARBIT_RED_AXE_GONE = 582; // bit 26
  const VARBIT_VERMUNDI_BOOK = 584; // "giantdwarf_vermundi_givenbook", bit 28
  const VARBIT_FIXED_AXE = 2781; // bit 29, fully restored the axe at least once
  const VARBIT_GOT_PAIR = 2782; // bit 30, obtained the boot pair
  const COMPANY_OUTSIDER = 9; // the "no company"/outsider value the game sets on the boat ride

  const STAGE_STARTED = 5;
  const STAGE_BLASIDAR = 10;
  const STAGE_ITEMS = 20;
  const STAGE_CONSORTIUM = 30;
  const STAGE_VELDABAN = 40;
  const STAGE_COMPLETE = 50;

  const CLOTHES_NONE = 0;
  const CLOTHES_TOLD = 1; // Vermundi explained, bring the book
  const CLOTHES_BOOK = 2; // book handed over, the machine needs fuel
  const CLOTHES_DONE = 5; // clothes received
  const MACHINE_EMPTY = 0;
  const MACHINE_LOADED = 1;
  const MACHINE_LIT = 2;
  const BOOTS_NONE = 0;
  const BOOTS_SARO = 1;
  const BOOTS_DROMUND = 2;
  const MODEL_CLOTHES = 1;
  const MODEL_BOOTS = 2;
  const MODEL_AXE = 4;
  const MODEL_ALL = MODEL_CLOTHES | MODEL_BOOTS | MODEL_AXE;
  const SECRETARY_TASK_POINTS = 20;
  const DIRECTOR_TASK_POINTS = 12;
  const CANCEL_POINTS = 2;
  const DIRECTOR_POINTS = 75;
  const JOIN_POINTS = 100;
  const HAM_HEADSTART_POINTS = 20;
  const LIGHT_LEVEL = 16;
  const SAPPHIRE_CRAFT_LEVEL = 12;
  const BOOT_THIEVING_LEVEL = 14;
  const TELEGRAB_LEVEL = 33;
  const UNDER_WEIGHT_LIMIT = 30_000; // item weights are stored in grams
  const RIGHT_BOOT_TILE = new Location(2836, 10226, 0);

  const CLOTHES_ATTRIBUTE = "quest.giant_dwarf.clothes";
  const LIBRARIAN_ATTRIBUTE = "quest.giant_dwarf.librarian";
  const MACHINE_ATTRIBUTE = "quest.giant_dwarf.machine";
  const BOOTS_ATTRIBUTE = "quest.giant_dwarf.boots";
  const AXE_STARTED_ATTRIBUTE = "quest.giant_dwarf.axe-started";
  const AXE_LIBRARIAN_ATTRIBUTE = "quest.giant_dwarf.axe-librarian";
  const AXE_RELDO_ATTRIBUTE = "quest.giant_dwarf.axe-reldo";
  const PIE_ATTRIBUTE = "quest.giant_dwarf.pie";
  const BOOK_GIVEN_ATTRIBUTE = "quest.giant_dwarf.book-given";
  const MODEL_ATTRIBUTE = "quest.giant_dwarf.model";
  const PAIR_ATTRIBUTE = "quest.giant_dwarf.pair";
  const AXE_REPAIRED_ATTRIBUTE = "quest.giant_dwarf.axe-repaired";
  const FIXED_AXE_ATTRIBUTE = "quest.giant_dwarf.fixed-axe";
  const DECLINED_ATTRIBUTE = "quest.giant_dwarf.declined";
  const VELDABAN_INTRODUCED_ATTRIBUTE = "quest.giant_dwarf.veldaban-introduced";
  const COMPANY_ATTRIBUTE = "quest.giant_dwarf.company";
  const POINTS_ATTRIBUTE = "quest.giant_dwarf.points";
  const COMPANY_POINTS_ATTRIBUTE = "giant-dwarf:company-points";
  const JOINED_ATTRIBUTE = "quest.giant_dwarf.joined";
  const HAM_BONUS_ATTRIBUTE = "quest.giant_dwarf.ham-bonus";
  const TASK_KIND_ATTRIBUTE = "quest.giant_dwarf.task-kind";
  const TASK_ITEM_ATTRIBUTE = "quest.giant_dwarf.task-item";
  const TASK_AMOUNT_ATTRIBUTE = "quest.giant_dwarf.task-amount";
  const TASK_ACTIVE_ATTRIBUTE = "quest.giant_dwarf.task-active";
  const TASK_DEADLINE_ATTRIBUTE = "giant-dwarf:task-deadline"; // epoch ms
  const MINUTE_MS = 60_000;

  const BLACK_GUARD_HQ_TILE = new Location(2827, 10214, 0);
  const BLASIDAR_HOUSE_TILE = new Location(2907, 10206, 0);

  // Current cache placement roots7031/7040/7042 all originate at2878,10177,
  // type10/rotation0, effectiveplanes2/1/0. Use their concrete intact children
  // privately instead of changing577/575 or the real city's quest state.
  const BOAT_STATUE_PARTS = [
    { id: ObjectIdentifiers.GIANT_DWARF_4, x: 2878, y: 10177, z: 2, type: 10, face: 0 },
    { id: ObjectIdentifiers.GIANT_DWARF_12, x: 2878, y: 10177, z: 1, type: 10, face: 0 },
    { id: ObjectIdentifiers.GIANT_DWARF_13, x: 2878, y: 10177, z: 0, type: 10, face: 0 },
  ];
  const BOAT_CITY_DOCK = [2888, 10226, 0];
  const BOAT_GUARD_TILES = [[2887, 10226, 0], [2889, 10226, 0]];
  const BOAT_SCENE_SOURCE_CHUNK = [350, 1266];
  const BOAT_SCENE_CHUNKS = 13;
  const BOAT_SCENE_BOUNDS = [[2800, 2903, 10128, 10231, 0]];
  const BOAT_SAFE_EXIT = [2827, 10214, 0];
  // Palace polygon/statue map pin from Wiki; views are authored inside the copied map.
  const BOAT_PALACE_VIEW = [[2888, 10212, 1000], [2880, 10201, 400]];
  const BOAT_CITY_VIEW = [[2854, 10217, 900], [2849, 10205, 200]];
  const BOAT_STATUE_VIEW = [[2885, 10192, 1100], [2879, 10179, 500]];
  const BOAT_DOCK_VIEW = [[2894, 10231, 700], [2888, 10226, 150]];

  const BETWEEN_A_ROCK = "between_a_rock";
  const KNIGHTS_SWORD = "the_knights_sword";

  /** Transient, never persisted. */
  const watchState = new WeakMap(); // player -> Dromund is looking
  const bootCase = new WeakMap(); // player -> "inside" | "los" | "clear"
  const lightingState = new WeakMap(); // player -> lighting succeeded
  const LIGHT_SOUND = 2594; // strike_and_light
  const LIGHT_SEQ = 2143; // keldagrim_ignite_machine
  const BUSY_VARBIT = 12393;
  const LIGHT_TRY_TICKS = 2;
  const LIGHT_TRIES = 6;
  const LIGHT_TASK_UNIT = "giant-dwarf:light-machine";

  // Nine recorded attempts (local 1001573/1001613/1001788/1002149/1002180/1002207): on the
  // click tick seq 2143, synth 2594 and "You bend down to light the logs..."; busy (12393) set the
  // next tick; sequence + sound repeat and a roll is made every 2 ticks; success lands at +4/+8/+10,
  // and after the sixth failed roll (+12) both failure lines, even at 40 and 47 Firemaking.
  // The per-roll chance is not recorded: (32 + level)/256 is inferred to fit those runs.
  function lightChance(player) {
    return Math.min(1, (32 + skillLevel(player, Skill.FIREMAKING)) / 256);
  }

  function lightTry(player) {
    player.performAnimation(new api.core.Animation(LIGHT_SEQ, 30));
    player.getPacketSender().sendSound(LIGHT_SOUND, 1, 0);
  }

  function lightMachine(player) {
    const { TaskManager, CountdownTask } = api.core;
    const key = { player, unit: LIGHT_TASK_UNIT };
    const mq = player.getMovementQueue();
    mq.setBlockMovement(true).reset();
    // Our own hold only: a teleport cast in the window takes its own and must keep it.
    const hold = mq.getBlockMovementGeneration();
    const at = player.getLocation();
    const tile = { x: at.getX(), y: at.getY(), z: at.getZ() };
    const finish = () => {
      lightingState.delete(player);
      if (mq.getBlockMovementGeneration() === hold) mq.setBlockMovement(false);
      player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    };
    lightingState.set(player, true);
    player.sendMessage("You bend down to light the logs...");
    lightTry(player);
    TaskManager.submit(new CountdownTask(key, 1, () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 1)));
    const roll = (attempt) => TaskManager.submit(new CountdownTask(key, LIGHT_TRY_TICKS, () => {
      try {
        // Teleporting (its own hold replaced ours) or moved off: stop without a result.
        if (player.isRegistered?.() === false || mq.getBlockMovementGeneration() !== hold
          || !Location.isSameTile(player.getLocation(), tile)) return finish();
        if (skillLevel(player, Skill.FIREMAKING) >= LIGHT_LEVEL && Math.random() < lightChance(player)) {
          finish();
          setMachineState(player, MACHINE_LIT);
          player.sendMessage("...and successfully start the engine!");
          return;
        }
        if (attempt >= LIGHT_TRIES) {
          finish();
          player.sendMessage("...but fail miserably.");
          player.sendMessage("Perhaps you should improve your firemaking skill? Or just try again...");
          return;
        }
        lightTry(player);
        roll(attempt + 1);
      } catch (err) {
        finish();
        throw err;
      }
    }));
    roll(1);
  }
  const skipReturnState = new WeakSet(); // player chose "Explore the area..."
  const meetingCompany = new WeakMap(); // player -> company id during the meeting

  let quest;
  const BoatScenes = createQuestScenes(api, {
    onEnd: onBoatSceneEnd,
    recoveryAttribute: BOAT_SCENE_RECOVERY_ATTRIBUTE,
  });

  // ==========================================================================
  // Small state helpers
  // ==========================================================================

  function stageOf(player) {
    return quest.getStage(player);
  }

  function setStage(player, value) {
    if (quest.getStage(player) === value) return;
    quest.setStage(player, value);
    syncVarbits(player);
  }

  function numberAttribute(player, key) {
    return Number(player.getAttribute(key)) || 0;
  }

  function flag(player, key) {
    return player.getAttribute(key) === true;
  }

  function hasItem(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function questStarted(player, key) {
    const request = { player, key, started: false };
    api.emitCustomEvent("quest:is-started", request);
    return request.started === true;
  }

  function isMale(player) {
    return player.getAppearance?.().isMale?.() !== false;
  }

  function skillLevel(player, skill) {
    return player.getSkillManager().getCurrentLevel(skill);
  }

  /** Quest Helper's explicit requirements for The Giant Dwarf. */
  function missingRequirements(player) {
    const skills = player.getSkillManager();
    const missing = [];
    if (skills.getMaxLevel(Skill.CRAFTING) < SAPPHIRE_CRAFT_LEVEL) missing.push(`${SAPPHIRE_CRAFT_LEVEL} Crafting`);
    if (skills.getMaxLevel(Skill.FIREMAKING) < LIGHT_LEVEL) missing.push(`${LIGHT_LEVEL} Firemaking`);
    if (skills.getMaxLevel(Skill.MAGIC) < TELEGRAB_LEVEL) missing.push(`${TELEGRAB_LEVEL} Magic`);
    if (skills.getMaxLevel(Skill.THIEVING) < BOOT_THIEVING_LEVEL) missing.push(`${BOOT_THIEVING_LEVEL} Thieving`);
    if (player.getSpellbook?.() !== MagicSpellbook.NORMAL) missing.push("the standard spellbook");
    return missing;
  }

  function wearingHamRobes(player) {
    let pieces = 0;
    for (const item of player.getEquipment().getItems()) {
      if (item && HAM_ITEM_IDS.has(item.getId?.())) pieces++;
    }
    return pieces >= 3;
  }

  function clothesState(player) {
    return numberAttribute(player, CLOTHES_ATTRIBUTE);
  }

  function setClothesState(player, value) {
    player.setAttribute(CLOTHES_ATTRIBUTE, value | 0);
  }

  /** The clothes were made and are no longer carried, and Riki has not been given them. */
  function lostClothes(player) {
    return clothesState(player) >= CLOTHES_DONE && !hasItem(player, CLOTHES_ITEM) && !hasModelBit(player, MODEL_CLOTHES);
  }

  function machineState(player) {
    return numberAttribute(player, MACHINE_ATTRIBUTE);
  }

  function setMachineState(player, value) {
    player.setAttribute(MACHINE_ATTRIBUTE, value | 0);
  }

  function bootsState(player) {
    return numberAttribute(player, BOOTS_ATTRIBUTE);
  }

  function setBootsState(player, value) {
    player.setAttribute(BOOTS_ATTRIBUTE, value | 0);
  }

  function modelState(player) {
    return numberAttribute(player, MODEL_ATTRIBUTE);
  }

  function hasModelBit(player, bit) {
    return (modelState(player) & bit) !== 0;
  }

  function setModelBit(player, bit) {
    const next = modelState(player) | bit;
    player.setAttribute(MODEL_ATTRIBUTE, next);
    player.getPacketSender().sendVarbit(VARBIT_MODEL_STATE, next);
  }

  function axeStarted(player) {
    return flag(player, AXE_STARTED_ATTRIBUTE);
  }

  function hasAnyAxe(player) {
    for (const itemId of AXE_ITEM_IDS) if (hasItem(player, itemId)) return true;
    return false;
  }

  function hasOneBoot(player) {
    return hasItem(player, LEFT_BOOT_ITEM) !== hasItem(player, RIGHT_BOOT_ITEM);
  }

  /** Thurgo has repaired it, before or after the sapphires went on. */
  function axeRepaired(player) {
    return flag(player, AXE_REPAIRED_ATTRIBUTE) || flag(player, FIXED_AXE_ATTRIBUTE);
  }

  /** Lost after the repair: Santiri sends the player back to Thurgo, who has found it on the beach. */
  function lostRepairedAxe(player) {
    return axeRepaired(player) && !hasAnyAxe(player) && !hasModelBit(player, MODEL_AXE);
  }

  function companyId(player) {
    return numberAttribute(player, COMPANY_ATTRIBUTE);
  }

  function points(player, npcId) {
    const company = companyForNpc(npcId);
    const current = companyId(player);
    if (company && company.id !== current) {
      const scores = player.getAttribute(COMPANY_POINTS_ATTRIBUTE) ?? {};
      if (Object.hasOwn(scores, company.id)) return Number(scores[company.id]) || 0;
      // Older saves could receive the Purple Pewter bonus before choosing a company.
      if (!current && company.id === PURPLE_PEWTER_COMPANY && flag(player, HAM_BONUS_ATTRIBUTE)) {
        return numberAttribute(player, POINTS_ATTRIBUTE);
      }
      return 0;
    }
    return numberAttribute(player, POINTS_ATTRIBUTE);
  }

  // Keep the old score as the current company's score for existing saves.
  function switchCompany(player, company) {
    const current = companyId(player);
    if (!current || current === company.id) return true;
    if (joined(player)) return false;
    // Switching cancels a task taken or on offer: the cancel's -2 goes to the old company.
    if (taskActive(player) || pendingTask(player)) failTask(player);
    const scores = { ...(player.getAttribute(COMPANY_POINTS_ATTRIBUTE) ?? {}) };
    scores[current] = points(player);
    player.setAttribute(COMPANY_POINTS_ATTRIBUTE, scores);
    player.setAttribute(COMPANY_ATTRIBUTE, company.id);
    player.setAttribute(POINTS_ATTRIBUTE, Number(scores[company.id]) || 0);
    syncVarbits(player);
    return true;
  }

  function addPoints(player, amount) {
    player.setAttribute(POINTS_ATTRIBUTE, Math.max(0, points(player) + amount));
  }

  function joined(player) {
    return flag(player, JOINED_ATTRIBUTE);
  }

  function taskActive(player) {
    return flag(player, TASK_ACTIVE_ATTRIBUTE);
  }

  function taskKind(player) {
    return String(player.getAttribute(TASK_KIND_ATTRIBUTE) ?? "");
  }

  function taskFromAttributes(player) {
    const itemId = numberAttribute(player, TASK_ITEM_ATTRIBUTE);
    if (!itemId) return null;
    const kind = taskKind(player);
    const name = (kind === "bar" ? BAR_BY_ID : ORE_BY_ID).get(itemId);
    if (!name) return null;
    return { kind, itemId, name, amount: numberAttribute(player, TASK_AMOUNT_ATTRIBUTE) };
  }

  function activeTask(player) {
    return taskActive(player) ? taskFromAttributes(player) : null;
  }

  function pendingTask(player) {
    return taskActive(player) ? null : taskFromAttributes(player);
  }

  function clearTask(player) {
    player.setAttribute(TASK_ACTIVE_ATTRIBUTE, false);
    player.setAttribute(TASK_DEADLINE_ATTRIBUTE, 0);
    player.setAttribute(TASK_ITEM_ATTRIBUTE, 0);
    player.setAttribute(TASK_AMOUNT_ATTRIBUTE, 0);
    player.setAttribute(TASK_KIND_ATTRIBUTE, "");
  }

  /** Wiki: ore tasks 10 minutes plus 1 an item, bar tasks 10 plus 2 an item. */
  function taskMinutes(task) {
    return task.kind === "bar" ? 10 + task.amount * 2 : 10 + task.amount;
  }

  /** The current company's task is cancelled or failed: -2 (Wiki), then cleared. */
  function failTask(player) {
    addPoints(player, -CANCEL_POINTS);
    clearTask(player);
  }

  /** A taken task past its time limit fails silently. A task taken before the timer existed starts it now. */
  function expireTask(player) {
    const task = activeTask(player);
    if (!task) return;
    const deadline = numberAttribute(player, TASK_DEADLINE_ATTRIBUTE);
    if (!deadline) {
      player.setAttribute(TASK_DEADLINE_ATTRIBUTE, Date.now() + taskMinutes(task) * MINUTE_MS);
      return;
    }
    if (Date.now() > deadline) failTask(player);
  }

  function hasTaskItems(player) {
    const task = activeTask(player);
    return Boolean(task) && hasItem(player, task.itemId, task.amount);
  }

  function companyForNpc(npcId) {
    return SECRETARY_COMPANY_BY_ID.get(npcId) ?? DIRECTOR_COMPANY_BY_ID.get(npcId) ?? null;
  }

  // ==========================================================================
  // Varbit sync
  // ==========================================================================

  // Capture 105545 (a full retail run) shows varp 482 at every step: 572 is set by
  // Veldaban's task offer, 573 by Blasidar's commission, 575 is 1 from the start until
  // the model is finished (stage 30), and completion clears 576/2781/2782 and sets 581/582.
  function syncVarbits(player) {
    const sender = player.getPacketSender();
    const stage = stageOf(player);
    const complete = stage >= STAGE_COMPLETE;
    sender.sendVarbit(VARBIT_VELDABAN_INTRODUCED, stage >= STAGE_BLASIDAR || flag(player, VELDABAN_INTRODUCED_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_SCULPTOR_INTRODUCED, stage >= STAGE_ITEMS || flag(player, DECLINED_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_STATUE_INVIS, stage >= STAGE_STARTED && stage < STAGE_CONSORTIUM ? 1 : 0);
    sender.sendVarbit(VARBIT_RED_TRADERS_GONE, complete ? 1 : 0);
    sender.sendVarbit(VARBIT_RED_AXE_GONE, complete ? 1 : 0);
    sender.sendVarbit(VARBIT_MODEL_STATE, complete ? 0 : modelState(player));
    sender.sendVarbit(VARBIT_ORIGINAL_COMPANY, stage >= STAGE_STARTED ? COMPANY_OUTSIDER : 0);
    // The company counts from joining it, not from running errands for it: Quest Helper takes any company here as joined
    // and sent the player to the director after the secretary's first task.
    const company = joined(player) || complete ? companyId(player) : 0;
    sender.sendVarbit(VARBIT_CURRENT_COMPANY, company || (stage >= STAGE_STARTED ? COMPANY_OUTSIDER : 0));
    sender.sendVarbit(VARBIT_PIE_GIVEN, flag(player, PIE_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_VERMUNDI_BOOK, flag(player, BOOK_GIVEN_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_FIXED_AXE, !complete && flag(player, FIXED_AXE_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(VARBIT_GOT_PAIR, !complete && flag(player, PAIR_ATTRIBUTE) ? 1 : 0);
  }

  function handleLogin({ player }) {
    syncVarbits(player);
  }

  function handleBootstrap({ player }) {
    syncVarbits(player);
  }

  // ==========================================================================
  // NPC variant selector
  // ==========================================================================

  function selectVariant(event) {
    const { npcId, player } = event;
    const stage = stageOf(player);

    if (BOATMAN_NPC_IDS.has(npcId) || npcId === MINES_BOATMAN_ROOT_ID) {
      if (stage === 0) return npcId === CITY_BOATMAN_NPC_ID ? null : BOATMAN_START_VARIANT;
      return { page: "Dwarven Boatman", variant: npcId === CITY_BOATMAN_NPC_ID ? BOATMAN_CITY_VARIANT : BOATMAN_MINES_VARIANT };
    }
    if (VELDABAN_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE || stage < STAGE_STARTED) return null;
      if (stage >= STAGE_VELDABAN) return VELDABAN_MEETING_VARIANT;
      return VELDABAN_AGAIN_VARIANT;
    }
    if (npcId === BLASIDAR_NPC_ID) {
      if (stage >= STAGE_COMPLETE || stage < STAGE_STARTED) return null;
      if (stage >= STAGE_CONSORTIUM) return BLASIDAR_AGAIN_VARIANT;
      if (stage >= STAGE_ITEMS) {
        return modelState(player) === MODEL_ALL ? BLASIDAR_AFTER_ITEMS_VARIANT : BLASIDAR_ITEMS_VARIANT;
      }
      return flag(player, DECLINED_ATTRIBUTE) ? BLASIDAR_DECLINED_VARIANT : BLASIDAR_START_VARIANT;
    }
    if (RIKI_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) return null;
      if (stage >= STAGE_CONSORTIUM) return RIKI_AFTER_TALK_VARIANT;
      if (stage < STAGE_ITEMS) return RIKI_BEFORE_VARIANT;
      if (modelState(player) === MODEL_ALL) return RIKI_AFTER_GIVING_VARIANT;
      return rikiItemVariant(player);
    }
    if (npcId === SANTIRI_NPC_ID) {
      if (stage < STAGE_ITEMS || stage >= STAGE_COMPLETE) return null;
      return axeStarted(player) ? SANTIRI_AGAIN_VARIANT : SANTIRI_FIRST_VARIANT;
    }
    if (npcId === SARO_NPC_ID) {
      if (stage < STAGE_ITEMS || stage >= STAGE_COMPLETE) return null;
      if (hasModelBit(player, MODEL_BOOTS) || hasItem(player, EXQUISITE_BOOTS_ITEM)) return null;
      return bootsState(player) >= BOOTS_SARO ? SARO_AGAIN_VARIANT : SARO_FIRST_VARIANT;
    }
    if (npcId === VERMUNDI_NPC_ID) {
      if (stage < STAGE_ITEMS || stage >= STAGE_COMPLETE) return null;
      const clothes = clothesState(player);
      // Lost clothes (dropped, destroyed, left behind): the OSRS Wiki says Vermundi makes them again for
      // 200 coins. The machine stays lit, so her "started the engine" branch, the one with the payment, answers.
      if (clothes >= CLOTHES_DONE) return lostClothes(player) ? VERMUNDI_BOOK_VARIANT : null;
      if (clothes >= CLOTHES_BOOK) return VERMUNDI_BOOK_VARIANT;
      if (clothes >= CLOTHES_TOLD) return VERMUNDI_RETURN_VARIANT;
      return VERMUNDI_FIRST_VARIANT;
    }
    if (npcId === LIBRARIAN_NPC_ID) return selectLibrarianVariant(player);
    if (npcId === DROMUND_NPC_ID) {
      if (stage < STAGE_ITEMS || stage >= STAGE_COMPLETE) return null;
      if (hasModelBit(player, MODEL_BOOTS) || hasItem(player, EXQUISITE_BOOTS_ITEM)) return null;
      return bootsState(player) >= BOOTS_DROMUND ? DROMUND_AGAIN_VARIANT : DROMUND_FIRST_VARIANT;
    }
    if (RELDO_NPC_IDS.has(npcId)) {
      if (stage < STAGE_ITEMS || stage >= STAGE_COMPLETE) return null;
      if (questComplete(player, KNIGHTS_SWORD)) return null;
      if (!flag(player, AXE_LIBRARIAN_ATTRIBUTE) || flag(player, AXE_RELDO_ATTRIBUTE)) return null;
      return RELDO_IMCANDO_VARIANT;
    }
    if (npcId === THURGO_NPC_ID) {
      if (stage < STAGE_ITEMS || stage >= STAGE_COMPLETE) return null;
      // He has had his pie and waits for the iron bar: no second pie (Wiki transcript).
      const unrepaired = hasItem(player, AXE_ITEM) || hasItem(player, AXE_SAPPHIRES_ITEM);
      if (unrepaired && flag(player, PIE_ATTRIBUTE)) return THURGO_IRON_BAR_VARIANT;
      const repairable =
        hasItem(player, AXE_ITEM) || hasItem(player, AXE_SHARPENED_ITEM) || hasItem(player, AXE_SAPPHIRES_ITEM);
      if (repairable) return THURGO_AXE_VARIANT;
      return lostRepairedAxe(player) ? THURGO_REPAIRED_VARIANT : null;
    }
    return null;
  }

  /** The Keldagrim tasks ask whether this quest owns a giver's Talk-to: Santiri and Saro, as selectVariant answers. */
  function keldagrimGiverHeld(event) {
    const npcId = event.giver === "Santiri" ? SANTIRI_NPC_ID : event.giver === "Saro" ? SARO_NPC_ID : null;
    if (npcId !== null && selectVariant({ npcId, player: event.player })) event.held = true;
  }

  function selectLibrarianVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_ITEMS || stage >= STAGE_COMPLETE) return null;
    const needsImcando =
      axeStarted(player) &&
      !questComplete(player, KNIGHTS_SWORD) &&
      !flag(player, AXE_LIBRARIAN_ATTRIBUTE);
    if (needsImcando) return HUGI_IMCANDO_VARIANT;
    if (clothesState(player) <= CLOTHES_TOLD && !flag(player, LIBRARIAN_ATTRIBUTE)) return HUGI_CLOTHES_VARIANT;
    return null;
  }

  /**
   * Between a Rock... picks Hugi's talk from its start onwards, also once complete, so this
   * quest's question joins that menu instead of waiting for a talk that never comes.
   */
  /** "npc-dialogue:menu": the "[company name]" blank in a director's option label. */
  function fillCompanyOptions(notice) {
    if (!notice.options?.some((option) => option.text?.includes("[company name]"))) return;
    notice.options = notice.options.map((option) => ({ ...option, text: fillPlaceholders(notice.player, notice.npcId, option.text) }));
  }

  function addLibrarianQuestion(notice) {
    if (notice.npcId !== LIBRARIAN_NPC_ID) return;
    const options = notice.options ?? [];
    if (!options.some((option) => option.text === HUGI_LIBRARY_OPTION)) return;
    const variant = selectLibrarianVariant(notice.player);
    if (!variant) return;
    const steps = loadTranscripts(api)[PAGE]?.variants?.[variant] ?? [];
    const own = steps.find((step) => step.type === "choice")?.options ?? [];
    const missing = own.filter((option) => !options.some((shown) => shown.text === option.text));
    if (missing.length) notice.options = [...options, ...missing];
  }

  function rikiItemVariant(player) {
    const clothes = hasItem(player, CLOTHES_ITEM) && !hasModelBit(player, MODEL_CLOTHES);
    const boots = hasItem(player, EXQUISITE_BOOTS_ITEM) && !hasModelBit(player, MODEL_BOOTS);
    const axe = hasItem(player, AXE_RESTORED_ITEM) && !hasModelBit(player, MODEL_AXE);
    const count = [clothes, boots, axe].filter(Boolean).length;
    if (count === 3) return RIKI_ALL_VARIANT;
    if (count === 2) return RIKI_TWO_VARIANT;
    if (count === 1) {
      if (clothes) return RIKI_CLOTHES_VARIANT;
      if (axe) return RIKI_AXE_VARIANT;
      return RIKI_ONE_VARIANT;
    }
    return RIKI_NOTHING_VARIANT;
  }

  // ==========================================================================
  // Condition answers
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId } = event;
    switch (stepId) {
      // Myndill: "If the player is partway through The Giant Dwarf:" / "Otherwise:" (re-fetched Wiki).
      case "rw1oCs":
        return stageOf(player) >= STAGE_STARTED && stageOf(player) < STAGE_COMPLETE;
      case "XY4BDM":
        return !(stageOf(player) >= STAGE_STARTED && stageOf(player) < STAGE_COMPLETE);
      // Commander Veldaban's Between a Rock... branches and the meeting.
      case "N3znPB":
        return questComplete(player, BETWEEN_A_ROCK);
      case "9Rn-rN":
        return questStarted(player, BETWEEN_A_ROCK) && !questComplete(player, BETWEEN_A_ROCK);
      case "QdoL7y":
        return !questStarted(player, BETWEEN_A_ROCK);
      case "M0J4St":
        return !questComplete(player, BETWEEN_A_ROCK);
      case "-yx6aT":
        return questComplete(player, BETWEEN_A_ROCK);

      // Clothes fit for a king.
      case "ttjvy8":
        return !flag(player, LIBRARIAN_ATTRIBUTE) && !hasItem(player, BOOK_ITEM);
      case "QaXKTZ":
        return !hasItem(player, BOOK_ITEM) && player.getCarriedWeightGrams() > UNDER_WEIGHT_LIMIT;
      case "QoVouj":
        return !hasItem(player, BOOK_ITEM) && player.getCarriedWeightGrams() <= UNDER_WEIGHT_LIMIT;
      case "4DpV4g":
        return hasItem(player, BOOK_ITEM);
      case "1rEz3k":
        return !flag(player, LIBRARIAN_ATTRIBUTE);
      case "IBBd2G":
        return (
          flag(player, LIBRARIAN_ATTRIBUTE) && !hasItem(player, BOOK_ITEM) && !flag(player, BOOK_GIVEN_ATTRIBUTE)
        );
      case "Lj6XV-":
        return hasItem(player, BOOK_ITEM);
      case "cNtTV7":
        return lightingState.has(player) ? lightingState.get(player) === true : null;
      case "Cw1YG2":
        return lightingState.has(player) ? lightingState.get(player) === false : null;
      case "zBQbfw":
        return machineState(player) < MACHINE_LOADED && clothesState(player) < CLOTHES_DONE;
      case "yrtfGJ":
        return hasItem(player, COAL_ITEM) && LOG_ITEMS.some((id) => hasItem(player, id));
      case "29VfFc":
        return machineState(player) === MACHINE_LOADED && clothesState(player) < CLOTHES_DONE;
      case "C3OZ1G":
        return machineState(player) >= MACHINE_LIT || clothesState(player) >= CLOTHES_DONE;

      // Boots fit for a king.
      case "oVsHBb":
        return watchState.has(player) ? watchState.get(player) === true : null;
      case "JMNr1p":
        return watchState.has(player) ? watchState.get(player) === false : null;
      case "6GAow8":
        return bootCase.get(player) === "inside";
      case "iXgjbD":
        return false; // no Telekinetic Grab hook: the inside house branch is the cat
      case "EiiuPN":
        return bootCase.get(player) === "los";
      case "tFYZ8M":
        return bootCase.get(player) === "clear";
      case "vl8wAf":
        return hasOneBoot(player);
      case "vaffGf":
        return hasItem(player, LEFT_BOOT_ITEM) && hasItem(player, RIGHT_BOOT_ITEM);
      case "k_3nAW":
        return hasItem(player, EXQUISITE_BOOTS_ITEM);

      // An axe fit for a king.
      case "pvB8bs": {
        const level = skillLevel(player, Skill.SMITHING);
        return level >= 1 && level <= 29;
      }
      case "TCZDxp": {
        const level = skillLevel(player, Skill.SMITHING);
        return level >= 30 && level <= 74;
      }
      case "LEwBqL": {
        const level = skillLevel(player, Skill.SMITHING);
        return level >= 75 && level <= 98;
      }
      case "TjCJmD":
        return skillLevel(player, Skill.SMITHING) >= 99;
      case "4ue8O5":
      case "Jw2WnN":
      case "krV4vt":
        return !questComplete(player, KNIGHTS_SWORD);
      case "LDHm8p":
      case "a4sPGm":
      case "0m9UNv":
        return questComplete(player, KNIGHTS_SWORD);
      case "sQb13v":
        return hasAnyAxe(player);
      case "qL1UIV":
        return axeStarted(player) && !hasAnyAxe(player) && !axeRepaired(player);
      case "qFX6T8":
      case "gugFNR":
        return lostRepairedAxe(player);
      case "eZxzb6":
        return hasAnyAxe(player);
      case "ejl4Ta":
        return hasItem(player, AXE_SAPPHIRES_ITEM);
      case "Cm7FiC":
        return hasItem(player, AXE_SHARPENED_ITEM);
      case "lQLlvm":
        return hasItem(player, AXE_RESTORED_ITEM);
      case "lHXWsz":
        return hasModelBit(player, MODEL_AXE) || stageOf(player) >= STAGE_CONSORTIUM;
      case "xlM8LZ":
      case "NUr5wo":
        return !hasItem(player, IRON_BAR_ITEM);
      case "stP52K":
      case "__w9gF":
        return hasItem(player, IRON_BAR_ITEM);
      case "WfgzWH":
      case "UH-MbK":
        return hasAnyAxe(player) && !hasItem(player, AXE_SAPPHIRES_ITEM) && !hasItem(player, AXE_RESTORED_ITEM);
      case "-w28Ah":
      case "09akPM":
        return hasItem(player, AXE_SAPPHIRES_ITEM) || hasItem(player, AXE_RESTORED_ITEM);
      case "en_Hhv":
      case "WnLsAs":
      case "HEWDLB":
        return hasItem(player, REDBERRY_PIE_ITEM);

      // The head of a dwarf (Blasidar's item progress).
      case "FQow_g":
        return !hasModelBit(player, MODEL_BOOTS) && !hasItem(player, EXQUISITE_BOOTS_ITEM) && !hasOneBoot(player);
      case "vle8ye":
        return !hasModelBit(player, MODEL_BOOTS) && !hasItem(player, EXQUISITE_BOOTS_ITEM) && hasOneBoot(player);
      case "CZdTAG":
        return hasItem(player, EXQUISITE_BOOTS_ITEM);
      case "Oc0Nou":
        return (
          (hasModelBit(player, MODEL_BOOTS) || hasItem(player, EXQUISITE_BOOTS_ITEM)) &&
          !hasModelBit(player, MODEL_CLOTHES) &&
          !hasItem(player, CLOTHES_ITEM)
        );
      case "tiFuDD":
        return (
          !hasModelBit(player, MODEL_BOOTS) &&
          !hasItem(player, EXQUISITE_BOOTS_ITEM) &&
          !hasModelBit(player, MODEL_CLOTHES) &&
          !hasItem(player, CLOTHES_ITEM)
        );
      case "bKTj1I":
        return hasItem(player, CLOTHES_ITEM);
      case "kH-fYV":
        return hasModelBit(player, MODEL_BOOTS) && hasModelBit(player, MODEL_CLOTHES);
      case "0SWTvT":
        return !(hasModelBit(player, MODEL_BOOTS) && hasModelBit(player, MODEL_CLOTHES));
      case "hCNaGR":
        return !hasModelBit(player, MODEL_AXE) && !hasItem(player, AXE_RESTORED_ITEM);
      case "_CrNlB":
        return (
          !hasModelBit(player, MODEL_AXE) &&
          (hasItem(player, AXE_ITEM) || hasItem(player, AXE_SHARPENED_ITEM) || hasItem(player, AXE_SAPPHIRES_ITEM))
        );
      case "SmGxa5":
        return !hasModelBit(player, MODEL_AXE) && hasItem(player, AXE_RESTORED_ITEM);

      // Joining the consortium.
      case "Mzu06u":
      case "AlJWQd":
      case "lWcEhC":
      case "waIrdt":
      case "TRnN0M":
      case "Oto6R9":
        return points(player, event.npcId) < 20;
      case "jzxdAM":
      case "358NnA":
      case "WG1P6M":
      case "tRKFXE":
      case "OsZ4_q":
        return points(player, event.npcId) >= 20;
      case "j33FhT":
        return points(player, event.npcId) >= 20 && points(player, event.npcId) < DIRECTOR_POINTS;
      case "5mNpjN":
      case "Rx8A7A":
      case "nhMUz4":
        return stepId === "nhMUz4" ? points(player, event.npcId) < DIRECTOR_POINTS : points(player, event.npcId) >= DIRECTOR_POINTS;
      case "pMsir8":
        return points(player, event.npcId) >= DIRECTOR_POINTS;
      case "OG9Fvx":
        return taskActive(player) && taskKind(player) === "ore";
      case "b2W2BJ":
        return taskActive(player) && taskKind(player) === "bar";
      case "Phv0rC":
        return !taskActive(player);
      case "DaQDI6":
        return !joined(player);
      case "RBg-Mt":
      case "m5t76w":
        return points(player, event.npcId) < JOIN_POINTS;
      case "wJzWen":
      case "yyCqHp":
        return points(player, event.npcId) >= JOIN_POINTS;
      case "idYwU6":
        return !joined(player);
      case "98Qh1k":
        return joined(player);
      case "cLQHFI": // the same remark on the Purple Pewter Secretary's own page
        return wearingHamRobes(player);
      case "eQt6ua": {
        const wearing = event.npcId === NpcIdentifiers.PURPLE_PEWTER_SECRETARY && wearingHamRobes(player);
        if (wearing && !flag(player, HAM_BONUS_ATTRIBUTE)) {
          if (companyId(player)) {
            addPoints(player, HAM_HEADSTART_POINTS);
          } else {
            const scores = { ...(player.getAttribute(COMPANY_POINTS_ATTRIBUTE) ?? {}) };
            scores[PURPLE_PEWTER_COMPANY] = points(player, event.npcId) + HAM_HEADSTART_POINTS;
            player.setAttribute(COMPANY_POINTS_ATTRIBUTE, scores);
          }
          player.setAttribute(HAM_BONUS_ATTRIBUTE, true);
        }
        return wearing;
      }

      // Gender branches of the pre-9-November-2022 variants (never selected).
      case "pqsFsD":
      case "eybqmz":
      case "Vuq-ee":
      case "IeYyES":
        return isMale(player);
      case "GrF58C":
      case "NMMhMX":
      case "0XIHHh":
      case "wQvUKU":
        return !isMale(player);
      case "3LEU5t":
      case "JzxMzW":
        return false;

      // Cutscene room availability: a room is always available here.
      case "sftv2b":
      case "voELv5":
        return false;
      case "SIqHdO":
      case "8vyjs_":
        return true;

      default:
        return null;
    }
  }

  // ==========================================================================
  // Line handler: placeholders, item hand-outs, task hand-ins
  // ==========================================================================

  function handleLine(event) {
    const { player, npcId, text } = event;
    if (typeof text !== "string" || text.length === 0) return;
    const boatScene = BoatScenes.get(player);
    if (boatScene?.phase === "dock" && event.step?.presentation === "overhead" && text === "Halt!") {
      event.actors = boatScene.guards;
    }
    if (BOATMAN_NPC_IDS.has(npcId) && text === BOATMAN_RETURN_REPLY && stageOf(player) >= STAGE_STARTED) {
      // Keep the actual affirmative player line, and travel only once it is continued.
      const after = event.after;
      event.after = () => {
        after?.();
        if (maySetOff(player, placeOf(event))) boatmanJourney(player, npcId);
      };
      return;
    }
    if (
      npcId === VERMUNDI_NPC_ID &&
      text.startsWith("A book, how wonderful!") &&
      hasItem(player, BOOK_ITEM)
    ) {
      // The wiki's book-less ending line sits before the book hand-in branch;
      // with the book in hand, drop it and its end step so the hand-in plays.
      event.skip = true;
      if (event.step) event.step.steps = [];
      return;
    }
    // The invitation is for a player the director would now accept, not for every delivery.
    if (DIRECTOR_NPC_IDS.has(npcId) && text.startsWith("Have you ever considered joining") &&
      (points(player, npcId) < JOIN_POINTS || joined(player))) {
      event.skip = true;
      return;
    }
    applyLineEffects(player, npcId, text);
    const speaker = event.step?.speaker;
    if (speaker?.includes("[company name]")) event.speakerName = fillPlaceholders(player, npcId, speaker);
    const filled = fillPlaceholders(player, npcId, text);
    if (filled !== text) event.text = filled;
  }

  function applyLineEffects(player, npcId, text) {
    if (npcId === SANTIRI_NPC_ID) {
      if (
        text.startsWith("I will entrust you with King Alvis' battleaxe") ||
        text.startsWith("I found it, actually")
      ) {
        giveAxe(player);
      }
      return;
    }
    if (npcId === THURGO_NPC_ID && text.startsWith("I did find something washed up on the beach.")) {
      if (lostRepairedAxe(player)) {
        // The OSRS Wiki's "The Giant Dwarf" page: Thurgo supplies another axe if lost, but the three sapphires
        // have to be set again. Even after a full restoration it is the sharpened axe he gives back.
        player.getInventory().adds(AXE_SHARPENED_ITEM, 1);
      }
      return;
    }
    if (npcId === DROMUND_NPC_ID && text.startsWith("Get out you pesky human!")) {
      setBootsState(player, BOOTS_DROMUND);
      return;
    }
    if (npcId === VERMUNDI_NPC_ID && text.startsWith("Great, thanks a lot, I'll check out the library!")) {
      setClothesState(player, CLOTHES_TOLD);
      return;
    }
    if (SECRETARY_NPC_IDS.has(npcId)) {
      if (text.startsWith("I've completed your task! Here is your ore!")) completeTask(player, "ore");
      else if (text.startsWith("We need ")) ensurePendingTask(player, "ore");
      return;
    }
    if (DIRECTOR_NPC_IDS.has(npcId)) {
      if (text.startsWith("I've completed your task! Here are your bars!")) completeTask(player, "bar");
      else if (text.startsWith("We need ")) ensurePendingTask(player, "bar");
      else if (text.startsWith("It is agreed then!")) joinCompanyForNpc(player, npcId);
    }
  }

  function fillPlaceholders(player, npcId, text) {
    let out = text;
    // Company task counts must never fill another NPC's [number] placeholders
    // (for example the ghost disciple's ecto-token payout line).
    const task = SECRETARY_NPC_IDS.has(npcId) || DIRECTOR_NPC_IDS.has(npcId)
      ? activeTask(player) ?? pendingTask(player) : null;
    if (task) {
      if (out.includes("in the next [number] minutes")) {
        const minutes = taskMinutes(task);
        out = out.replace("in the next [number] minutes", `in the next ${minutes} minutes`);
      }
      out = out.split("[number]").join(String(task.amount));
      out = out.replace("[copper ore/tin ore/clay/iron ore/silver ore/coal/gold ore/mithril ore]", task.name);
      out = out.replace("[bronze/iron/steel/silver/gold/mithril]", task.name.replace(/ bar$/, ""));
    }
    const company =
      companyForNpc(npcId) ?? (VELDABAN_NPC_IDS.has(npcId) ? COMPANY_BY_ID.get(companyId(player)) : null);
    if (company) out = out.split("[company name]").join(company.name);
    const chosenId = meetingCompany.get(player) ?? companyId(player);
    if (chosenId && out.includes("[chosen company name]")) {
      out = out.replace("[chosen company name]", COMPANY_BY_ID.get(chosenId)?.name ?? "");
    }
    if (out.includes("[He deserves/She deserves/They deserve]")) {
      out = out.replace("[He deserves/She deserves/They deserve]", isMale(player) ? "He deserves" : "She deserves");
    }
    return out;
  }

  function giveAxe(player) {
    if (hasAnyAxe(player)) return;
    player.getInventory().adds(AXE_ITEM, 1);
    player.setAttribute(AXE_STARTED_ATTRIBUTE, true);
  }

  function completeTask(player, kind) {
    const task = activeTask(player);
    if (!task || task.kind !== kind) return;
    if (!hasItem(player, task.itemId, task.amount)) return;
    player.getInventory().deleteNumber(task.itemId, task.amount);
    addPoints(player, kind === "bar" ? DIRECTOR_TASK_POINTS : SECRETARY_TASK_POINTS);
    clearTask(player);
  }

  function ensurePendingTask(player, kind) {
    if (taskActive(player) || pendingTask(player)) return;
    if (companyId(player) !== 0 && joined(player)) return;
    const table = kind === "bar" ? BARS : ORES;
    const entry = table[Math.floor(Math.random() * table.length)];
    const amount = kind === "bar" ? 2 + Math.floor(Math.random() * 3) : 3 + Math.floor(Math.random() * 3);
    player.setAttribute(TASK_KIND_ATTRIBUTE, kind);
    player.setAttribute(TASK_ITEM_ATTRIBUTE, entry.id);
    player.setAttribute(TASK_AMOUNT_ATTRIBUTE, amount);
  }

  function promoteTask(player, npcId) {
    const task = pendingTask(player);
    if (!task) return;
    player.setAttribute(TASK_ACTIVE_ATTRIBUTE, true);
    player.setAttribute(TASK_DEADLINE_ATTRIBUTE, Date.now() + taskMinutes(task) * MINUTE_MS);
    const company = companyForNpc(npcId);
    if (company && companyId(player) === 0) {
      const scores = { ...(player.getAttribute(COMPANY_POINTS_ATTRIBUTE) ?? {}) };
      if (flag(player, HAM_BONUS_ATTRIBUTE) && !Object.hasOwn(scores, PURPLE_PEWTER_COMPANY)) {
        scores[PURPLE_PEWTER_COMPANY] = numberAttribute(player, POINTS_ATTRIBUTE);
        player.setAttribute(COMPANY_POINTS_ATTRIBUTE, scores);
      }
      const score = points(player, npcId);
      player.setAttribute(COMPANY_ATTRIBUTE, company.id);
      player.setAttribute(POINTS_ATTRIBUTE, score);
    }
  }

  function cancelPending(player, npcId) {
    if (!pendingTask(player)) return;
    const company = companyForNpc(npcId);
    if (company && company.id !== companyId(player)) {
      const scores = { ...(player.getAttribute(COMPANY_POINTS_ATTRIBUTE) ?? {}) };
      scores[company.id] = Math.max(0, points(player, npcId) - CANCEL_POINTS);
      player.setAttribute(COMPANY_POINTS_ATTRIBUTE, scores);
    } else {
      addPoints(player, -CANCEL_POINTS);
    }
    clearTask(player);
  }

  function joinCompanyForNpc(player, npcId) {
    const company = companyForNpc(npcId);
    if (!company) return;
    player.setAttribute(JOINED_ATTRIBUTE, true);
    player.setAttribute(COMPANY_ATTRIBUTE, company.id);
    syncVarbits(player);
  }

  // ==========================================================================
  // Transcript action handler
  // ==========================================================================

  function meetingSteps() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[MEETING_VARIANT];
    return Array.isArray(steps) ? steps : null;
  }

  function blasidarOfferRemainder() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[BLASIDAR_START_VARIANT];
    if (!Array.isArray(steps)) return null;
    const index = steps.findIndex((step) => step?.player === "So what did you need doing?");
    return index === -1 ? null : steps.slice(index + 1);
  }

  function transcriptTailAfter(steps, stepId, { inclusive = false } = {}) {
    if (!Array.isArray(steps)) return null;
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      if (step?.id === stepId) return steps.slice(inclusive ? index : index + 1);
      for (const branch of [step?.steps, ...(step?.options ?? []).map((option) => option.steps)]) {
        const tail = transcriptTailAfter(branch, stepId, { inclusive });
        if (tail) return tail;
      }
    }
    return null;
  }

  /** What follows the boat ride's arrival action: Veldaban's task offer. */
  function veldabanOfferRemainder() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[BOATMAN_START_VARIANT];
    return transcriptTailAfter(steps, "TWPrRb");
  }

  function repairAxe(player) {
    if (!hasItem(player, IRON_BAR_ITEM)) return;
    player.getInventory().deleteNumber(IRON_BAR_ITEM, 1);
    if (hasItem(player, AXE_SAPPHIRES_ITEM)) {
      player.getInventory().deleteNumber(AXE_SAPPHIRES_ITEM, 1);
      player.getInventory().adds(AXE_RESTORED_ITEM, 1);
      player.setAttribute(FIXED_AXE_ATTRIBUTE, true);
      return;
    }
    if (hasItem(player, AXE_ITEM)) {
      player.getInventory().deleteNumber(AXE_ITEM, 1);
      player.getInventory().adds(AXE_SHARPENED_ITEM, 1);
      player.setAttribute(AXE_REPAIRED_ATTRIBUTE, true);
    }
  }

  function fade(player, out) {
    player.getPacketSender().sendSubInterface(FADE_UID, 174, 1, {
      postScripts: [{ scriptId: 948, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }],
    });
  }

  /** A held chain is replaced only by this scene's next canonical transcript phase. */
  function boatSceneHold(scene) {
    const player = scene.owner, sender = player.getPacketSender();
    const owner = Object.freeze({});
    scene.dialogueOwner = owner;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => sender.withChatboxOwner(owner,
        () => StatementDialogue.send(player, "", false)) }, true)
    ), owner);
    scene.heldDialogue = player.getDialogueManager().getCurrent();
  }

  function closeBoatOverlay(scene) {
    if (scene.overlay) scene.owner.getPacketSender().closeSubInterfaceMount(scene.overlay);
    scene.overlay = null;
  }

  function boatOverlay(scene, group) {
    if (!retainBoatScene(scene)) return false;
    const sender = scene.owner.getPacketSender();
    // Even a same-group reopen must really close/unload its old animation frames first.
    closeBoatOverlay(scene);
    const mounted = sender.mountSubInterface(BOAT_SCENE_UID, group, 1);
    // interface:opened runs synchronously and may replace this mount or end the scene.
    if (BoatScenes.get(scene.owner) !== scene) {
      sender.closeSubInterfaceMount(mounted);
      return false;
    }
    scene.overlay = mounted;
    return retainBoatScene(scene);
  }

  function boatSceneTitle(scene, parent) {
    if (!boatOverlay(scene, BOAT_TITLES_GROUP)) return false;
    const sender = scene.owner.getPacketSender();
    for (const layer of BOAT_TITLE_PARENTS) {
      sender.sendInterfaceDisplayState((BOAT_TITLES_GROUP << 16) | layer, layer !== parent);
    }
    return true;
  }

  function boatSceneStory(scene, after) {
    if (!boatOverlay(scene, BOAT_STORY_GROUP)) return;
    const sender = scene.owner.getPacketSender();
    for (let line = 0; line < BOAT_STORY_LINES; line++) {
      sender.sendInterfaceDisplayState((BOAT_STORY_GROUP << 16) | line, true);
      boatSceneLater(scene, line * 3 + 1, () => {
        sender.sendInterfaceDisplayState((BOAT_STORY_GROUP << 16) | line, false);
      });
    }
    // Authored reading time. Reveal the cache's hidden PARENTS, not just text children9..17.
    boatSceneLater(scene, 32, after);
  }

  function resumeBoatTranscript(scene, stepId, npcId) {
    if (!retainBoatScene(scene)) return;
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[BOATMAN_START_VARIANT];
    const tail = transcriptTailAfter(steps, stepId);
    if (!tail) throw new Error(`Missing canonical Giant Dwarf scene continuation ${stepId}`);
    const player = scene.owner, sender = player.getPacketSender();
    const previousOwner = scene.dialogueOwner;
    if (!startTranscript(api, player, npcId, PAGE, BOATMAN_START_VARIANT, () => tail, null, { scoped: true })) {
      throw new Error(`Cannot resume Giant Dwarf scene continuation ${stepId}`);
    }
    const manager = player.getDialogueManager();
    scene.dialogueOwner = manager.getOwner();
    scene.heldDialogue = null;
    if (!scene.dialogueOwner) throw new Error("Giant Dwarf scene transcript has no scoped owner");
    // An initial timed overhead has not opened a new chatbox yet. Transfer only our
    // preceding held presentation to its new canonical owner, never a foreign replacement.
    if (manager.getCurrent() instanceof ActionDialogue && sender.getChatboxOwner() === previousOwner) {
      sender.withChatboxOwner(scene.dialogueOwner, () => StatementDialogue.send(player, "", false));
    }
  }

  function onBoatSceneEnd(player, scene, logout) {
    closeBoatOverlay(scene);
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
    if (scene.dialogueOwner) {
      sender.closeChatboxFor(scene.dialogueOwner);
      // The visible chatbox may now belong to another feature while our old chain
      // still exists. Stop that chain without closing the foreign presentation.
      if (manager.getOwner() === scene.dialogueOwner) manager.reset();
    }
    // QuestScenes removes the private map/actors and restores controls/camera. A forced
    // boundary exit must not leave a player just outside the destroyed allocation.
    if (!scene.finished && !logout) player.moveTo(BLACK_GUARD_HQ_TILE.clone());
    // The normal completion caller alone resumes Veldaban; interruption never offers a task.
  }

  function cancelBoatScene(player) {
    BoatScenes.end(player, false);
  }

  function ownsBoatScene(scene) {
    const player = scene.owner;
    if (BoatScenes.get(player) !== scene) return false;
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
    return !!scene.dialogueOwner && manager.isActive() && manager.getOwner() === scene.dialogueOwner
      && (!scene.heldDialogue || manager.getCurrent() === scene.heldDialogue)
      && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() === scene.dialogueOwner
      && (!scene.overlay || sender.getSubInterfaceAt(BOAT_SCENE_UID) === scene.overlay);
  }

  function retainBoatScene(scene) {
    if (ownsBoatScene(scene)) return true;
    // A stale callback must not cancel a different, newer scene.
    if (BoatScenes.get(scene.owner) === scene) cancelBoatScene(scene.owner);
    return false;
  }

  function boatSceneLater(scene, ticks, callback) {
    BoatScenes.later(scene, ticks, () => {
      // Global tasks run BEFORE area processing. Check before every deferred camera,
      // widget/loc/actor write or transcript handoff, not merely at the end of the tick.
      if (retainBoatScene(scene)) callback();
    });
  }

  function boatSceneProcess(player, mobile) {
    if (mobile !== player) return;
    const scene = BoatScenes.get(player);
    if (scene) retainBoatScene(scene);
  }

  function startBoatOpening(player) {
    if (stageOf(player) !== STAGE_STARTED || BoatScenes.get(player) || player.busy()
      || player.getPrivateArea?.() || player.getPacketSender().getSubInterfaceAt(BOAT_SCENE_UID)) return false;
    const scene = BoatScenes.open(player, "giant-dwarf-boat", BOAT_SCENE_BOUNDS, {
      barsFollowers: true, allowSummonPet: false, process: mobile => boatSceneProcess(player, mobile),
    }, {
      instance: { sourceChunk: BOAT_SCENE_SOURCE_CHUNK, size: BOAT_SCENE_CHUNKS },
      at: BOAT_CITY_DOCK, exit: BOAT_SAFE_EXIT,
    });
    scene.phase = "palace";
    BoatScenes.controls(player, true, true);
    boatSceneHold(scene);
    scene.statueParts = BOAT_STATUE_PARTS.map(part => BoatScenes.loc(scene, part));
    BoatScenes.camera(player, ...BOAT_PALACE_VIEW);
    if (!boatSceneTitle(scene, 0)) return false;
    boatSceneLater(scene, 6, () => {
      scene.phase = "story";
      boatSceneStory(scene, () => {
        scene.phase = "city";
        BoatScenes.camera(player, ...BOAT_CITY_VIEW);
        if (!boatSceneTitle(scene, 3)) return;
        boatSceneLater(scene, 6, () => {
          scene.phase = "statue";
          BoatScenes.camera(player, ...BOAT_STATUE_VIEW);
          if (!boatSceneTitle(scene, 6)) return;
          boatSceneLater(scene, 6, () => {
            if (!boatOverlay(scene, BOAT_CRASH_GROUP)) return;
            scene.phase = "map";
            // Fresh close/unload before mount, then pause in the same turn. Reusing
            //2138 alone cannot reset client modelFrame/modelFrameCycle counters.
            player.getPacketSender().sendInterfaceAnimation(BOAT_INTEGRATED_MODEL_UID, -1);
            resumeBoatTranscript(scene, "RKXHvp", NpcIdentifiers.DWARVEN_BOATMAN_3);
          });
        });
      });
    });
    return true;
  }

  function crashBoatOpening(player) {
    const scene = BoatScenes.get(player);
    if (!scene || scene.phase !== "map" || !retainBoatScene(scene)) return false;
    scene.phase = "crash";
    boatSceneHold(scene);
    // The native integrated animation moves its boat and breaks its statue;
    // moving the separate parchment/map widgets would move the wrong geometry.
    player.getPacketSender().sendInterfaceAnimation(BOAT_INTEGRATED_MODEL_UID, BOAT_CRASH_SEQUENCE);
    boatSceneLater(scene, BOAT_CRASH_TICKS, () => {
      if (player.getPacketSender().getSubInterfaceAt(BOAT_SCENE_UID) !== scene.overlay) {
        cancelBoatScene(player);
        return;
      }
      // Remove only this copy's intact presentation after the native breakup.
      // The real city and its quest-controlled transforms remain untouched.
      for (const part of scene.statueParts.splice(0)) api.core.ObjectManager.deregister(part, true);
      closeBoatOverlay(scene);
      scene.phase = "dock";
      BoatScenes.camera(player, ...BOAT_DOCK_VIEW);
      scene.guards = BOAT_GUARD_TILES.map(at => BoatScenes.actor(scene, BOAT_GUARD_ID, at, BOAT_CITY_DOCK));
      if (scene.guards.some(npc => !npc)) { cancelBoatScene(player); return; }
      // World builds the owner's local NPC view after tasks and before flushing.
      // Explicit overhead actors must already be in that view: speaking in this
      // spawn callback would reject the guards and cancel an otherwise valid scene.
      // Keep the held owner until the next tick; the guarded callback also refuses
      // Escape, logout or a foreign presentation during this visibility boundary.
      boatSceneLater(scene, 1, () => resumeBoatTranscript(scene, "2B7gDn", BOAT_GUARD_ID));
    });
    return true;
  }

  function finishBoatOpening(player) {
    const scene = BoatScenes.get(player);
    if (!scene || scene.phase !== "dock" || !retainBoatScene(scene)) return false;
    scene.finished = true;
    BoatScenes.end(player, false);
    player.moveTo(BLACK_GUARD_HQ_TILE.clone());
    const remainder = veldabanOfferRemainder(), sender = player.getPacketSender();
    // A synchronous close hook may have opened another feature during teardown.
    if (remainder && !player.getDialogueManager().isActive() && sender.getChatboxGroupId() < 0
      && !sender.getSubInterfaceAt(BOAT_SCENE_UID)) {
      startTranscript(api, player, BOAT_VELDABAN_ID, PAGE, BOATMAN_START_VARIANT, () => remainder);
    }
    return true;
  }

  function handleAction(event) {
    const { player, stepId } = event;
    switch (stepId) {
      case "RV7CMp":
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        if (!startBoatOpening(player)) event.end = true;
        return;
      case "2B7gDn":
        event.handled = true;
        if (!crashBoatOpening(player)) event.end = true;
        return;
      case "rbNSPj": {
        // Retain the existing optional Skip policy; it is not a universal retail-world claim.
        event.handled = true;
        if (stageOf(player) !== STAGE_STARTED) { event.end = true; return; }
        if (!talkMaySetOff(event)) return;
        player.moveTo(BLACK_GUARD_HQ_TILE.clone());
        const remainder = veldabanOfferRemainder();
        if (remainder) event.steps = remainder;
        return;
      }
      case "TWPrRb":
        event.handled = true;
        if (!finishBoatOpening(player)) event.end = true;
        return;
      case "GVSGRf": {
        event.handled = true;
        const remainder = blasidarOfferRemainder();
        if (remainder) event.steps = remainder;
        return;
      }
      case "3nitJs":
        // message step: keep the prose, just hand over the book
        if (!hasItem(player, BOOK_ITEM)) player.getInventory().adds(BOOK_ITEM, 1);
        return;
      case "pJyVnt":
        event.handled = true;
        if (hasItem(player, BOOK_ITEM)) player.getInventory().deleteNumber(BOOK_ITEM, 1);
        player.setAttribute(BOOK_GIVEN_ATTRIBUTE, true);
        setClothesState(player, CLOTHES_BOOK);
        syncVarbits(player);
        return;
      case "23dies":
        // message step: keep the prose, just mark the machine lit
        setMachineState(player, MACHINE_LIT);
        return;
      case "xcf363":
        event.handled = true;
        if (!hasItem(player, COINS_ITEM, CLOTHES_PRICE)) {
          player.sendMessage(`You need ${CLOTHES_PRICE} coins to pay Vermundi.`);
          return;
        }
        // Spending exactly the fee empties the coin slot; a larger stack keeps
        // the bag full and the clothes would be lost after payment.
        if (!hasItem(player, CLOTHES_ITEM) && player.getInventory().getFreeSlots() < 1 &&
            player.getInventory().getAmount(COINS_ITEM) > CLOTHES_PRICE) {
          player.sendMessage("You couldn't hold all those items.");
          return;
        }
        player.getInventory().deleteNumber(COINS_ITEM, CLOTHES_PRICE);
        if (!hasItem(player, CLOTHES_ITEM)) player.getInventory().adds(CLOTHES_ITEM, 1);
        setClothesState(player, CLOTHES_DONE);
        return;
      case "TtgU-I":
        event.handled = true;
        pairBoots(player);
        return;
      case "zNGGt4":
        event.handled = true;
        repairAxe(player);
        syncVarbits(player);
        return;
      case "e14etm":
        // message step: keep the prose, just take the pie
        if (hasItem(player, REDBERRY_PIE_ITEM)) player.getInventory().deleteNumber(REDBERRY_PIE_ITEM, 1);
        player.setAttribute(PIE_ATTRIBUTE, true);
        syncVarbits(player);
        return;
      case "e1zjyh": // "Return to Keldagrim immediately.": the fade to Blasidar's house
        event.handled = true;
        event.end = true;
        if (skipReturnState.has(player)) {
          skipReturnState.delete(player);
          return;
        }
        if (talkMaySetOff(event)) player.moveTo(BLASIDAR_HOUSE_TILE);
        return;
      case "hd3pA-":
        event.handled = true;
        setStage(player, STAGE_CONSORTIUM);
        return;
      case "hp1hc7":
        // message step: keep the "visit Veldaban" line, mark the support promised
        setStage(player, STAGE_VELDABAN);
        return;
      case "LsMtIf": {
        event.handled = true;
        const chosen = companyId(player);
        if (chosen) meetingCompany.set(player, chosen);
        const steps = meetingSteps();
        if (steps) event.steps = steps;
        return;
      }
      case "lEFN0h":
        event.handled = true;
        event.end = true;
        meetingCompany.delete(player);
        if (!quest.isComplete(player)) quest.complete(player);
        syncVarbits(player);
        return;
      case "IZ752f":
        event.handled = true;
        if (!hasItem(player, MEETING_NOTES_ITEM)) player.getInventory().adds(MEETING_NOTES_ITEM, 1);
        meetingCompany.delete(player);
        if (!quest.isComplete(player) && stageOf(player) >= STAGE_VELDABAN) quest.complete(player);
        syncVarbits(player);
        return;
      case "n9xSMg":
      case "vjghj9":
        event.handled = true;
        if (hasItem(player, CLOTHES_ITEM)) player.getInventory().deleteNumber(CLOTHES_ITEM, 1);
        setModelBit(player, MODEL_CLOTHES);
        return;
      case "LnIhkv":
        event.handled = true;
        if (hasItem(player, EXQUISITE_BOOTS_ITEM)) player.getInventory().deleteNumber(EXQUISITE_BOOTS_ITEM, 1);
        setModelBit(player, MODEL_BOOTS);
        return;
      case "JeBfp-":
      case "RPHNH1":
        event.handled = true;
        if (hasItem(player, AXE_RESTORED_ITEM)) player.getInventory().deleteNumber(AXE_RESTORED_ITEM, 1);
        setModelBit(player, MODEL_AXE);
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Transcript hook and choice handler
  // ==========================================================================

  /** The steps of a named option anywhere in a variant's transcript tree. */
  function findOptionSteps(steps, text) {
    for (const step of steps ?? []) {
      if (!step || typeof step !== "object") continue;
      if (step.type === "choice") {
        const option = (step.options ?? []).find((entry) => entry.text === text);
        if (option) return option.steps ?? [];
      }
      for (const value of Object.values(step)) {
        if (Array.isArray(value)) {
          const found = findOptionSteps(value, text);
          if (found) return found;
        }
      }
    }
    return null;
  }

  /**
   * The turn-in transcript's "Do you have another task for me?" is a wiki {{tact|above}} whose
   * target the dump lost. It continues into the standard secretary option "Is there anything I can
   * help you with?" after that option's own player line (issue #5741).
   */
  function anotherTaskOffer(event) {
    const { player, npcId, option } = event;
    if (!SECRETARY_NPC_IDS.has(npcId) || option !== "Do you have another task for me?") return false;
    const stage = stageOf(player);
    if (stage < STAGE_CONSORTIUM || stage >= STAGE_VELDABAN) return false;
    const offer = findOptionSteps(loadTranscripts(api)[PAGE]?.variants?.[SECRETARY_VARIANT], "Is there anything I can help you with?");
    if (!offer?.length) return false;
    // Replace the ending turn-in chain; the option's own player line is repeated below.
    event.end = true;
    const body = typeof offer[0]?.player === "string" ? offer.slice(1) : offer;
    startTranscript(api, player, npcId, PAGE, SECRETARY_VARIANT, () => [
      { player: "Do you have another task for me?" },
      ...body,
    ]);
    return true;
  }

  /**
   * Thurgo with the iron bar: "Hand me the axe and I'll get to work." ends in a wiki {{tact|above}} whose target
   * the dump lost (rr8NT0). It goes on as the first conversation does after that line, from the repair itself.
   */
  function thurgoRepairSteps() {
    const variants = loadTranscripts(api)[PAGE]?.variants;
    const repair = transcriptTailAfter(variants?.[THURGO_AXE_VARIANT], "zNGGt4", { inclusive: true });
    const own = findOptionSteps(variants?.[THURGO_IRON_BAR_VARIANT], THURGO_REPAIR_OPTION);
    if (!repair || !own) return null;
    const join = (steps) => steps.map((step) => step.id === "rr8NT0" ? { ...step, steps: repair }
      : Array.isArray(step.steps) ? { ...step, steps: join(step.steps) } : step);
    return join(own);
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (anotherTaskOffer(event)) return;
    if (npcId === THURGO_NPC_ID && option === THURGO_REPAIR_OPTION) {
      const steps = thurgoRepairSteps();
      if (steps) event.steps = steps;
      return;
    }
    if (SECRETARY_NPC_IDS.has(npcId) && SECRETARY_OWN_OPTIONS.has(option)) {
      event.steps = secretaryAnswer(npcId, option);
      return;
    }
    if ((VELDABAN_NPC_IDS.has(npcId) || BOATMAN_NPC_IDS.has(npcId)) && option === "No, I can't be bothered.") {
      player.setAttribute(VELDABAN_INTRODUCED_ATTRIBUTE, true);
      syncVarbits(player);
    }
    if (VELDABAN_NPC_IDS.has(npcId)) {
      if (option === "Yes, I will do this." && stageOf(player) < STAGE_BLASIDAR) setStage(player, STAGE_BLASIDAR);
      return;
    }
    if (BOATMAN_NPC_IDS.has(npcId)) {
      // The transcript has no hook step for the start; its "Start The Giant
      // Dwarf quest?" choice is the real acceptance point.
      if (option === "Yes." && stageOf(player) === 0) {
        const missing = missingRequirements(player);
        if (missing.length > 0) {
          player.sendMessage(`You need ${missing.join(", ")} to start The Giant Dwarf.`);
          event.end = true; // Do not offer Skip/Play after a refused start.
          return;
        }
        setStage(player, STAGE_STARTED);
        syncVarbits(player);
        return;
      }
      if (option === "Yes, I will do this." && stageOf(player) < STAGE_BLASIDAR) setStage(player, STAGE_BLASIDAR);
      return;
    }
    if (npcId === BLASIDAR_NPC_ID) {
      if (option === "Yes, I will do this.") {
        player.setAttribute(DECLINED_ATTRIBUTE, false);
        if (stageOf(player) < STAGE_ITEMS) setStage(player, STAGE_ITEMS);
      } else if (option === "No, I can't be bothered.") {
        player.setAttribute(DECLINED_ATTRIBUTE, true);
        syncVarbits(player);
      }
      return;
    }
    if (npcId === VERMUNDI_NPC_ID) {
      if (option === "Yes, I'm looking for some special clothes." && clothesState(player) === CLOTHES_NONE) {
        setClothesState(player, CLOTHES_TOLD);
      }
      return;
    }
    if (npcId === LIBRARIAN_NPC_ID) {
      if (option === "Do you know anything about King Alvis' clothes?") {
        player.setAttribute(LIBRARIAN_ATTRIBUTE, true);
      } else if (option === "Can you help me find an Imcando dwarf?") {
        player.setAttribute(AXE_LIBRARIAN_ATTRIBUTE, true);
      }
      return;
    }
    if (RELDO_NPC_IDS.has(npcId)) {
      if (option === "What do you know about the Imcando dwarves?") player.setAttribute(AXE_RELDO_ATTRIBUTE, true);
      return;
    }
    if (npcId === SARO_NPC_ID) {
      if (option === "Yes, I'm looking for a pair of special boots." && bootsState(player) === BOOTS_NONE) {
        setBootsState(player, BOOTS_SARO);
      }
      return;
    }
    if (npcId === THURGO_NPC_ID) {
      if (option === "Explore the area before returning.") skipReturnState.add(player);
      return;
    }
    if (SECRETARY_NPC_IDS.has(npcId)) {
      if (option === "I'll take it.") promoteTask(player, npcId);
      else if (option === "No thanks.") cancelPending(player, npcId);
      return;
    }
    if (DIRECTOR_NPC_IDS.has(npcId)) {
      if (option === "I'll take it.") promoteTask(player, npcId);
      else if (option === "No thanks.") cancelPending(player, npcId);
      else if (option === "I'd like to officially join your company." && points(player) >= JOIN_POINTS) {
        joinCompanyForNpc(player, npcId);
      }
    }
  }

  // ==========================================================================
  // NPC interactions (the consortium floors are not in the transcript index)
  // ==========================================================================

  function npcOption(event) {
    const actions = event.definition?.getActions?.() ?? event.definition?.getInteractions?.();
    const action = actions?.[event.clickType - 1];
    // Some transformed director NPCs arrive without a cached definition; their
    // first option is still Talk-to.
    if (action) return action;
    return event.clickType === 1 ? "Talk-to" : undefined;
  }

  /** The free repeat service, not the opening film, the ore hauler, or the paid ferryman. */
  function boatmanJourney(player, npcId) {
    if (!BOATMAN_NPC_IDS.has(npcId) || stageOf(player) < STAGE_STARTED
      || player.busy?.() || player.getMovementQueue?.().isMovementBlocked?.()) return false;
    const toMines = npcId === CITY_BOATMAN_NPC_ID;
    boatRide(player, toMines ? MINES_BOAT_LANDING : CITY_BOAT_LANDING,
      toMines ? "The dwarf ferries you to the Mines." : "The dwarf ferries you to Keldagrim.");
    return true;
  }

  /** The faded ferry ride; the player is held from the click until the overlay closes. */
  function boatRide(player, destination, message) {
    const { TaskManager, CountdownTask } = api.core;
    const key = { player, unit: "giant-dwarf-boat-ride" };
    const sender = player.getPacketSender();
    const mq = player.getMovementQueue();
    mq.setBlockMovement(true).reset();
    const hold = mq.getBlockMovementGeneration();
    const here = () => player.isRegistered?.() !== false;
    const stillAboard = aboard(player);
    fade(player, true);
    TaskManager.submit(new CountdownTask(key, BOAT_RIDE_BUSY_TICKS, () => here() && sender.sendVarbit(BUSY_VARBIT, 1)));
    TaskManager.submit(new CountdownTask(key, BOAT_RIDE_MOVE_TICKS, () => {
      // A death or teleport that took its own hold ends the ride where the player is.
      if (!here() || mq.getBlockMovementGeneration() !== hold || !stillAboard()) return;
      player.sendMessage(message);
      player.moveTo(destination.clone());
    }));
    TaskManager.submit(new CountdownTask(key, BOAT_RIDE_FADE_IN_TICKS, () => here() && fade(player, false)));
    TaskManager.submit(new CountdownTask(key, BOAT_RIDE_CLOSE_TICKS, () => {
      // A teleport that took its own hold keeps it.
      if (mq.getBlockMovementGeneration() === hold) mq.setBlockMovement(false);
      if (!here()) return;
      sender.sendVarbit(BUSY_VARBIT, 0);
      sender.closeSubInterface(FADE_UID);
    }));
  }

  function travelWithBoatman({ player, npcId }) {
    return boatmanJourney(player, npcId);
  }

  /** A declined task leaves stage 5 with no transcript hook; offer it again. */
  function talkToVeldaban(event) {
    const { player } = event;
    if (!player || npcOption(event) !== "Talk-to") return false;
    if (stageOf(player) !== STAGE_STARTED) return false;
    const remainder = veldabanOfferRemainder();
    if (!remainder) return false;
    event.handled = true;
    startTranscript(api, player, event.npcId, PAGE, BOATMAN_START_VARIANT, () => remainder);
    return true;
  }

  /** The steps of one condition of the director's quest talk (transcript, "Talking to a company director"). */
  function directorSteps(conditionId) {
    return (steps) => steps.find((step) => step.id === conditionId)?.steps;
  }

  /** The company part of the quest is on, and this is a company the player may still work for. */
  function companyWorkOpen(player, npcId) {
    const stage = stageOf(player);
    if (stage < STAGE_CONSORTIUM || stage >= STAGE_VELDABAN) return false;
    return !joined(player) || companyForNpc(npcId)?.id === companyId(player);
  }

  /**
   * A company director with no company business for the player. Transcript, "Talking to a company director": one of
   * four greetings for a member, one of seven for a supporter who has done the tasks and promised to speak up without
   * joining, one of ten brush-offs before enough tasks are done. After the quest a director the player is no member
   * of has a longer talk on their own page (return false).
   */
  function directorAside(player, npcId) {
    const own = companyForNpc(npcId)?.id === companyId(player);
    const member = own && joined(player);
    if (!member && quest.isComplete(player)) return false;
    const supporter = own && stageOf(player) >= STAGE_VELDABAN;
    startTranscript(api, player, npcId, PAGE, DIRECTOR_VARIANT, directorSteps(member ? "ry23iY" : supporter ? "pMsir8" : "nhMUz4"));
    return true;
  }

  /** What a secretary answers to an option of their own page, which the quest page's menus leave without lines. */
  function secretaryAnswer(npcId, option) {
    return findOptionSteps(loadTranscripts(api)[companyForNpc(npcId).secretaryName]?.steps, option);
  }

  /**
   * "npc-dialogue:menu": the secretaries' own pages lead "Is there anything I can help you with?" into the quest's
   * task offer, so the question is there only while the company has quest work.
   */
  function hideCompanyWork(notice) {
    if (!SECRETARY_NPC_IDS.has(notice.npcId) || companyWorkOpen(notice.player, notice.npcId)) return;
    notice.options = (notice.options ?? []).filter((option) => option.text !== SECRETARY_WORK_OPTION);
  }

  /**
   * Named Talk-to handler for every company secretary and director. Named hooks count as handled unless they return
   * false, which here means the NPC's own page.
   */
  function handleConsortiumNpc(event) {
    const { player, npcId } = event;
    if (!companyWorkOpen(player, npcId)) return DIRECTOR_NPC_IDS.has(npcId) ? directorAside(player, npcId) : false;
    expireTask(player);
    if (npcId === RED_AXE_SECRETARY_NPC_ID) {
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, RED_AXE_SECRETARY_VARIANT);
      return;
    }
    if (npcId === RED_AXE_DIRECTOR_NPC_ID) {
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, RED_AXE_DIRECTOR_VARIANT);
      return;
    }
    if (SECRETARY_NPC_IDS.has(npcId)) {
      const company = companyForNpc(npcId);
      if (!switchCompany(player, company)) return false;
      event.handled = true;
      const variant =
        taskActive(player) && taskKind(player) === "ore" && hasTaskItems(player)
          ? SECRETARY_TURN_IN_VARIANT
          : SECRETARY_VARIANT;
      startTranscript(api, player, npcId, PAGE, variant);
      return;
    }
    if (DIRECTOR_NPC_IDS.has(npcId)) {
      const company = companyForNpc(npcId);
      if (companyId(player) !== company.id) return directorAside(player, npcId);
      event.handled = true;
      const variant =
        taskActive(player) && taskKind(player) === "bar" && hasTaskItems(player)
          ? DIRECTOR_TURN_IN_VARIANT
          : DIRECTOR_VARIANT;
      startTranscript(api, player, npcId, PAGE, variant);
    }
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (objectId !== SPINNING_MACHINE_OBJECT) return;
    // Vermundi: "Some coal and logs should do it! ... put them in the machine". Either item
    // used on the machine loads both; any other order used to fall through silently.
    if (itemId === COAL_ITEM || LOG_ITEMS.includes(itemId)) {
      if (stageOf(player) < STAGE_ITEMS || clothesState(player) < CLOTHES_BOOK) return;
      event.handled = true;
      if (machineState(player) >= MACHINE_LOADED) {
        player.sendMessage("The spinning machine already has coal and logs in it.");
        return;
      }
      const logs = LOG_ITEMS.includes(itemId) ? itemId : LOG_ITEMS.find((id) => hasItem(player, id));
      if (!hasItem(player, COAL_ITEM) || !logs || !hasItem(player, logs)) {
        player.sendMessage("You need both some coal and some logs to fuel the spinning machine.");
        return;
      }
      player.getInventory().deleteNumber(COAL_ITEM, 1);
      player.getInventory().deleteNumber(logs, 1);
      setMachineState(player, MACHINE_LOADED);
      player.sendMessage("You load the spinning machine with coal and logs.");
      return;
    }
    if (itemId === TINDERBOX_ITEM) {
      if (stageOf(player) < STAGE_ITEMS || clothesState(player) < CLOTHES_BOOK) return;
      if (machineState(player) >= MACHINE_LIT) {
        event.handled = true;
        startTranscript(api, player, VERMUNDI_NPC_ID, PAGE, LIGHT_AGAIN_VARIANT);
        return;
      }
      if (machineState(player) !== MACHINE_LOADED) {
        event.handled = true;
        player.sendMessage("There is nothing in the spinning machine to light. It needs coal and logs first.");
        return;
      }
      event.handled = true;
      if (lightingState.has(player)) return; // already bending down to light it
      lightMachine(player);
    }
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(SAPPHIRE_ITEM)) return;
    const axeId = usedItemId === SAPPHIRE_ITEM ? usedWithItemId : usedItemId;
    if (!AXE_ITEM_IDS.has(axeId)) return;
    event.handled = true;
    if (!axeStarted(player)) return;
    if (axeId === AXE_SAPPHIRES_ITEM || axeId === AXE_RESTORED_ITEM) return;
    if (skillLevel(player, Skill.CRAFTING) < SAPPHIRE_CRAFT_LEVEL) {
      player.sendMessage(`You need a Crafting level of ${SAPPHIRE_CRAFT_LEVEL} to set the sapphires.`);
      return;
    }
    if (!hasItem(player, SAPPHIRE_ITEM, SAPPHIRES_REQUIRED)) {
      player.sendMessage(`You need ${SAPPHIRES_REQUIRED} cut sapphires.`);
      return;
    }
    player.getInventory().deleteNumber(SAPPHIRE_ITEM, SAPPHIRES_REQUIRED);
    if (axeId === AXE_ITEM) {
      player.getInventory().deleteNumber(AXE_ITEM, 1);
      player.getInventory().adds(AXE_SAPPHIRES_ITEM, 1);
      startTranscript(api, player, SANTIRI_NPC_ID, PAGE, SANTIRI_SAPPHIRES_BEFORE_VARIANT);
      return;
    }
    player.getInventory().deleteNumber(AXE_SHARPENED_ITEM, 1);
    player.getInventory().adds(AXE_RESTORED_ITEM, 1);
    player.setAttribute(FIXED_AXE_ATTRIBUTE, true);
    syncVarbits(player);
    startTranscript(api, player, SANTIRI_NPC_ID, PAGE, SANTIRI_SAPPHIRES_AFTER_VARIANT);
  }

  function handleItemAction(event) {
    const { player, itemId } = event;
    if (itemId === LEFT_BOOT_ITEM || itemId === RIGHT_BOOT_ITEM) {
      if (event.option === "Wear") {
        event.handled = true;
        startTranscript(api, player, DROMUND_NPC_ID, PAGE, WEARING_BOOTS_VARIANT);
        return;
      }
      if (event.option === "Drop") {
        if (hasItem(player, LEFT_BOOT_ITEM) && hasItem(player, RIGHT_BOOT_ITEM)) {
          player.getInventory().deleteNumber(itemId === LEFT_BOOT_ITEM ? RIGHT_BOOT_ITEM : LEFT_BOOT_ITEM, 1);
        }
        startTranscript(api, player, DROMUND_NPC_ID, PAGE, DROPPING_BOOTS_VARIANT);
        return;
      }
      return;
    }
    if (itemId === CLOTHES_ITEM && event.option === "Wear") {
      event.handled = true;
      startTranscript(api, player, VERMUNDI_NPC_ID, PAGE, WEARING_CLOTHES_VARIANT);
      return;
    }
    if (itemId === AXE_RESTORED_ITEM && event.option === "Wield") {
      event.handled = true;
      startTranscript(api, player, SANTIRI_NPC_ID, PAGE, WIELD_RESTORED_AXE_VARIANT);
    }
  }

  // ==========================================================================
  // Ground items (the boots, and a second set of clothes or a second axe)
  // ==========================================================================

  function handleGroundItemPickup(event) {
    const { player, groundItemId } = event;
    // The OSRS Wiki's transcript of The Giant Dwarf has both refusals: the clothes (Exquisite clothes are not taken
    // again while a set is carried) and the axe (any of the four, while one is carried).
    if (groundItemId === CLOTHES_ITEM && hasItem(player, CLOTHES_ITEM)) {
      event.handled = true;
      startTranscript(api, player, VERMUNDI_NPC_ID, PAGE, CLOTHES_PICKUP_VARIANT);
      return;
    }
    if (AXE_ITEM_IDS.has(groundItemId) && [...AXE_ITEM_IDS].some((id) => hasItem(player, id))) {
      event.handled = true;
      startTranscript(api, player, SANTIRI_NPC_ID, PAGE, AXE_PICKUP_VARIANT);
      return;
    }
    if (groundItemId !== LEFT_BOOT_ITEM && groundItemId !== RIGHT_BOOT_ITEM) return;
    // The spell on the right boot is handleTelekineticGrab's.
    if (groundItemId === RIGHT_BOOT_ITEM && event.source === "telegrab") return;
    // The cat guards only the boot on its table; one dropped elsewhere is an ordinary pickup.
    const at = event.location;
    if (groundItemId === RIGHT_BOOT_ITEM && (at?.x !== RIGHT_BOOT_TILE.getX() || at?.y !== RIGHT_BOOT_TILE.getY())) {
      joinBootsAfterPickup(player);
      return;
    }
    if (hasModelBit(player, MODEL_BOOTS) || hasItem(player, EXQUISITE_BOOTS_ITEM)) {
      event.handled = true;
      startTranscript(api, player, DROMUND_NPC_ID, PAGE, BOOTS_DONE_VARIANT);
      return;
    }
    if (stageOf(player) < STAGE_ITEMS || bootsState(player) < BOOTS_SARO) {
      event.handled = true;
      startTranscript(api, player, DROMUND_NPC_ID, PAGE, BOOT_BEFORE_VARIANT);
      return;
    }
    if (groundItemId === LEFT_BOOT_ITEM && hasItem(player, LEFT_BOOT_ITEM)) {
      event.handled = true;
      startTranscript(api, player, DROMUND_NPC_ID, PAGE, SIMILAR_BOOT_VARIANT);
      return;
    }
    if (event.casting) return;
    if (groundItemId === LEFT_BOOT_ITEM) {
      if (skillLevel(player, Skill.THIEVING) < BOOT_THIEVING_LEVEL) {
        event.handled = true;
        player.sendMessage(`You need a Thieving level of ${BOOT_THIEVING_LEVEL} to steal this boot.`);
        return;
      }
      const watching = Math.random() < 0.5;
      watchState.set(player, watching);
      if (watching) event.handled = true;
      startTranscript(api, player, DROMUND_NPC_ID, PAGE, LEFT_BOOT_VARIANT);
      watchState.delete(player);
      if (!watching) joinBootsAfterPickup(player);
      return;
    }
    // The right boot never comes by hand: the cat guards it, only Telekinetic Grab through the window gets it.
    event.handled = true;
    bootCase.set(player, "inside");
    startTranscript(api, player, DROMUND_NPC_ID, PAGE, RIGHT_BOOT_VARIANT);
    bootCase.delete(player);
  }

  function pairBoots(player) {
    player.getInventory().deleteNumber(LEFT_BOOT_ITEM, 1);
    player.getInventory().deleteNumber(RIGHT_BOOT_ITEM, 1);
    if (!hasItem(player, EXQUISITE_BOOTS_ITEM)) player.getInventory().adds(EXQUISITE_BOOTS_ITEM, 1);
    player.setAttribute(PAIR_ATTRIBUTE, true);
    syncVarbits(player);
  }

  /** "After obtaining both boots, they automatically turn into exquisite boots" (Wiki: Left boot). */
  function joinBoots(player) {
    if (!hasItem(player, LEFT_BOOT_ITEM) || !hasItem(player, RIGHT_BOOT_ITEM)) return;
    pairBoots(player);
    player.sendMessage("You now have the perfect pair of boots to bring to the sculptor's model!");
  }

  /** The pickup itself comes after this event, with its own sound and reach: the pair is made on the next tick. */
  function joinBootsAfterPickup(player) {
    const { TaskManager, CountdownTask } = api.core;
    TaskManager.submit(new CountdownTask({}, 1, () => joinBoots(player)));
  }

  /** Return a boot the telekinetic grab should not have awarded. */
  function restoreRightBoot(player) {
    const manager = api.getItemOnGroundManager?.();
    if (manager) manager.registerLocation(player, new Item(RIGHT_BOOT_ITEM, 1), RIGHT_BOOT_TILE.clone());
  }

  /**
   * Telekinetic Grab deregisters the ground item and awards it before this
   * event fires. A grab that is too early, duplicated or spotted by Dromund
   * must hand the boot back and restore the ground item so it stays retryable.
   * The 50% "spotted" roll is an inference: the capture and Quest Helper show
   * the two outcomes but do not expose the probability.
   */
  function handleTelekineticGrab(event) {
    const { player, itemId } = event;
    if (!player || itemId !== RIGHT_BOOT_ITEM) return;
    const reject = (variant, message) => {
      if (hasItem(player, RIGHT_BOOT_ITEM)) player.getInventory().deleteNumber(RIGHT_BOOT_ITEM, 1);
      restoreRightBoot(player);
      if (message) player.sendMessage(message);
      startTranscript(api, player, DROMUND_NPC_ID, PAGE, variant);
      bootCase.delete(player);
    };
    if (hasModelBit(player, MODEL_BOOTS) || hasItem(player, EXQUISITE_BOOTS_ITEM)) {
      return reject(BOOTS_DONE_VARIANT);
    }
    if (stageOf(player) < STAGE_ITEMS || bootsState(player) < BOOTS_SARO) {
      return reject(BOOT_BEFORE_VARIANT);
    }
    // The core already added the boot; a second one would duplicate it.
    if (player.getInventory().getAmount(RIGHT_BOOT_ITEM) > 1) {
      return reject(SIMILAR_BOOT_VARIANT);
    }
    const watching = Math.random() < 0.5;
    bootCase.set(player, watching ? "los" : "clear");
    if (watching) {
      return reject(RIGHT_BOOT_VARIANT, "Dromund spots you and snatches the boot back.");
    }
    startTranscript(api, player, DROMUND_NPC_ID, PAGE, RIGHT_BOOT_VARIANT);
    bootCase.delete(player);
    joinBoots(player);
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (objectId !== BOOKCASE_LADDER_OBJECT) return;
    const stage = stageOf(player);
    if (stage < STAGE_BLASIDAR || stage >= STAGE_CONSORTIUM) return;
    event.handled = true;
    startTranscript(api, player, LIBRARIAN_NPC_ID, PAGE, BOOK_VARIANT);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, handle) {
    const stage = handle.getStage(player);
    if (stage >= STAGE_COMPLETE) return journal("complete");
    if (stage >= STAGE_VELDABAN) return journal("veldaban");
    if (stage >= STAGE_CONSORTIUM) return journal("consortium");
    if (stage >= STAGE_ITEMS) {
      return journal("items", { boots: bootsPart(player), clothes: clothesPart(player), axe: axePart(player) });
    }
    if (stage >= STAGE_BLASIDAR) return journal("blasidar");
    if (stage >= STAGE_STARTED) return journal("started");
    return [
      "I can start this quest by talking to the",
      "<col=800000>Dwarven Boatman</col> by the River Kelda, east of Rellekka.",
    ];
  }

  function bootsPart(player) {
    if (hasModelBit(player, MODEL_BOOTS)) return "given";
    if (hasItem(player, EXQUISITE_BOOTS_ITEM)) return "pair";
    if (hasItem(player, LEFT_BOOT_ITEM) || hasItem(player, RIGHT_BOOT_ITEM)) return "one";
    if (bootsState(player) >= BOOTS_DROMUND) return "dromund";
    return bootsState(player) >= BOOTS_SARO ? "saro" : "none";
  }

  function clothesPart(player) {
    if (hasModelBit(player, MODEL_CLOTHES)) return "given";
    const state = clothesState(player);
    if (hasItem(player, CLOTHES_ITEM)) return "made";
    // Lost clothes: Vermundi makes them again, so the journal is back at "ask Vermundi for the clothes".
    if (state >= CLOTHES_DONE) return "lit";
    if (state >= CLOTHES_BOOK) {
      return machineState(player) >= MACHINE_LIT ? "lit" : machineState(player) >= MACHINE_LOADED ? "loaded" : "book-given";
    }
    if (hasItem(player, BOOK_ITEM)) return "book";
    if (flag(player, LIBRARIAN_ATTRIBUTE)) return "librarian";
    return state >= CLOTHES_TOLD ? "vermundi" : "none";
  }

  function axePart(player) {
    // What the player carries decides the lines: a lost axe is back at "find King Alvis' axe" (Santiri, or
    // Thurgo for one that was repaired, hands it back), and the sapphires and the sharpened blade show only on
    // an axe that has them.
    const carried = hasAnyAxe(player);
    return {
      state: hasModelBit(player, MODEL_AXE) ? "given"
        : hasItem(player, AXE_RESTORED_ITEM) ? "restored" : carried ? "started" : "none",
      sapphires: hasItem(player, AXE_SAPPHIRES_ITEM),
      sharpened: hasItem(player, AXE_SHARPENED_ITEM),
      librarian: flag(player, AXE_LIBRARIAN_ATTRIBUTE),
      reldo: flag(player, AXE_RELDO_ATTRIBUTE),
      thurgo: flag(player, PIE_ATTRIBUTE),
      knightsSword: questComplete(player, KNIGHTS_SWORD),
    };
  }

  const REWARD_XP = [
    { skill: Skill.MINING, amount: 2500, label: "Mining" },
    { skill: Skill.SMITHING, amount: 2500, label: "Smithing" },
    { skill: Skill.CRAFTING, amount: 2500, label: "Crafting" },
    { skill: Skill.MAGIC, amount: 1500, label: "Magic" },
    { skill: Skill.THIEVING, amount: 1500, label: "Thieving" },
    { skill: Skill.FIREMAKING, amount: 1500, label: "Firemaking" },
  ];

  function grantReward(player) {
    const skills = player.getSkillManager();
    for (const reward of REWARD_XP) skills.addExperiences(reward.skill, reward.amount);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  for (const key of [
    CLOTHES_ATTRIBUTE,
    LIBRARIAN_ATTRIBUTE,
    MACHINE_ATTRIBUTE,
    BOOTS_ATTRIBUTE,
    AXE_STARTED_ATTRIBUTE,
    AXE_LIBRARIAN_ATTRIBUTE,
    AXE_RELDO_ATTRIBUTE,
    PIE_ATTRIBUTE,
    BOOK_GIVEN_ATTRIBUTE,
    MODEL_ATTRIBUTE,
    PAIR_ATTRIBUTE,
    AXE_REPAIRED_ATTRIBUTE,
    FIXED_AXE_ATTRIBUTE,
    DECLINED_ATTRIBUTE,
    VELDABAN_INTRODUCED_ATTRIBUTE,
    COMPANY_ATTRIBUTE,
    POINTS_ATTRIBUTE,
    JOINED_ATTRIBUTE,
    HAM_BONUS_ATTRIBUTE,
    TASK_KIND_ATTRIBUTE,
    TASK_ITEM_ATTRIBUTE,
    TASK_AMOUNT_ATTRIBUTE,
    TASK_ACTIVE_ATTRIBUTE,
  ]) {
    api.persistAttribute(key);
  }
  api.persistAttribute(TASK_DEADLINE_ATTRIBUTE, 0);

  api.persistAttribute(COMPANY_POINTS_ATTRIBUTE, {});

  quest = registerQuest(api, {
    key: "giant_dwarf",
    name: "The Giant Dwarf",
    varpId: VARP_GIANT_DWARF,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: REWARD_XP.map((reward) => ({
      skillId: reward.skill.getIndex(),
      amount: reward.amount,
      label: reward.label,
    })),
    otherRewards: ["Ability to do more delivery tasks for the company you joined"],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", addLibrarianQuestion);
  api.onCustomEvent("npc-dialogue:menu", fillCompanyOptions);
  api.onCustomEvent("npc-dialogue:menu", hideCompanyWork);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("keldagrim-tasks:giver-held", keldagrimGiverHeld);
  api.onNpcsInteraction(SECRETARY_NAMES, { "Talk-to": handleConsortiumNpc });
  api.onNpcsInteraction(DIRECTOR_NAMES, { "Talk-to": handleConsortiumNpc });
  api.onNpcInteraction("Commander Veldaban", { "Talk-to": talkToVeldaban });
  api.onNpcInteraction("Dwarven Boatman", { Travel: travelWithBoatman });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(handleItemOnItem);
  api.onItemAction(handleItemAction);
  api.onGroundItemPickup(handleGroundItemPickup, { atCast: true });
  api.onCustomEvent("magic:telekinetic-grab", handleTelekineticGrab);
  api.onObjectInteraction(handleObjectInteraction);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
};
