/**
 * The Fremennik Exiles (members, grandmaster).
 *
 * The words come from the "The Fremennik Exiles" transcript page; this plugin supplies the
 * variant selection for Brundt the Chieftain, Freygerd, Reeso, Bardur, Baba Yaga, Peer the
 * Seer, the exiled-phase Fremenniks and the quest objects, the prose-condition answers and the
 * item hand-ins/consumption the wiki marks with stage directions.
 *
 * Stage varbit: 9459 "vikingexile" (varp 2595, bits 0-8). Captured 1768.bin (revision
 * 227.1) and RuneLite Quest Helper both pin the route values below; cache dbTable 0
 * row 55 stores endstate 130. The sand pit/rockslide/boxes multilocs gain Search at 15,
 * the geysers Inspect at 50, the boat Travel at 85 and the island cave changes at 95.
 *
 * Stages (varbit 9459): 5 started, 10 briefed, 15 investigating, 20 evidence handed to
 * Freygerd, 25/30 Brundt's report, 35 exiled, 40 briefed, 50 V's shield hunt, 55 shield
 * handed over, 60 kegs requested, 65 kegs delivered, 70/75/76 back in Rellekka, 77
 * invasion, 80 defending the market, 85 boat and Island of Stone, 90 door explained, 95
 * combination solved, 100 prison, 105 Typhor dead, 110 Jormungand phase, 115 Jormungand
 * dead, 120 celebration, 125 finishing, 130 complete.
 * The shared Brundt world spawns now use cache ids 9263/9266/9267; legacy ids are still
 * accepted for old saves.
 *
 * Rewards per the OSRS Wiki: 2 Quest points, 50,000 Slayer, 50,000 Crafting and 30,000
 * Runecraft XP, V's shield, access to the Island of Stone, Basilisk Knights as a Slayer task,
 * the Dräpare honorific.
 *
 * Sources: OSRS Wiki "The Fremennik Exiles" and its transcript, `Transcript:Unsealed letter`
 * for the letter body; the cache for every id, varbit and placement (scripts/lookup-gameval.ts
 * and the quest DB row).
 *
 * Gaps / approximations:
 *  - The door combination lock opens the cache interface 622 (puzzle_vikingexile) and drives
 *    its four rune selectors plus Go; wrong attempts and the solution persist across relog.
 *  - The Waterbirth Island Dungeon route uses the cache entrances and captured landings; its
 *    pressure-pad doors are plugins/areas/WaterbirthPressureDoors.plugin.js, and the rune
 *    thrownaxe special knocks down the three door-supports. Lower ladders come from the
 *    captured loc-teleport rows where present and the generic ladder mapper otherwise.
 *  - The market fight is a private multi-combat copy of Rellekka (13 x 13 chunks from (2600, 3616),
 *    as live's rebuild_region, rsprox_transcripts/227/01768.txt ticks 3464-3702) opened by QuestScenes. It
 *    opens with the 12 recorded basilisks, a new one follows each kill, and varbit 9466 counts 1 per
 *    basilisk and 3 per Monstrous Basilisk to 30 (stage 85, the fight stays up until the boat).
 *    Brundt at stage 77/80 enters it again. Guesses (ours, kept from the recording's silence): the foes
 *    that are not "huntplayer" fight the allies rather than wait for the player; a kill keeps its points
 *    when the fight is left; a reinforcement comes two ticks after the kill and none after 30; and the
 *    re-entry skips the cutscene. The allies and the basilisks fight each other as recorded (ticks
 *    3465-3674), the allies shouting the page's in-fight phrases: see
 *    fremennikexiles/MarketBattle.TheFremennikExiles.js. Jaws of the Basilisk is the scene's
 *    music track and is unlocked as it starts.
 *  - Stage 110 is entered on the first Jormungand hit. His glare and stone bind play as recorded
 *    (rsprox-1768 ticks 4263-4378): see fremennikexiles/Jormungand.TheFremennikExiles.js. The
 *    numbers are the Wiki walkthrough's (the recording's being Leagues): the gaze hits up to 50
 *    and drains 20 from each stat, the stone's explosion deals over 40.
 *  - The music tracks of the prison play as recorded, unlocked as they start: Fight of the
 *    Basilisk (31) three ticks after Brundt's "With me!" line in the prison entry (tick 4160),
 *    Reign of the Basilisk (199) three ticks after "You will not defeat us this day!" (tick 4248),
 *    and Ballad of the Basilisk (139) as the boat-home fade opens the celebration (tick 4398).
 *    Jaws (135) is the market scene's track, unlocked when its area plays it. As Jormungand's
 *    death animation starts the recording silences the music (147) under the "Jormungand
 *    defeated" jingle (277) and queues Reign of the Basilisk again the next tick; so is it here.
 *  - The exit lines: Bjorn and Eldgrim, and any other Rellekka townsfolk without an exile
 *    talk of their own, answer an exile from the quest page's variants, as the Wiki
 *    transcript has them; the townsfolk are the trials' after-quest list, minus the
 *    ferrymen and Peer (ours: their exile talks are not recorded). Maria and Mord Gunnars
 *    keep theirs at Neitiznot and Jatizso.
 *  - The unsealed letter reads on interface 95 (`messagescroll_handwriting_2`), any number
 *    of times; its first read sets varbit 9461.
 *  - Captured camera/fade/shake beats use QuestScenes: Rellekka invasion, the longhall
 *    celebration with Olaf (9274), the exile report restaging (ticks 1585-1635), the prison
 *    entry and the Typhor aftermath (ticks 4139-4251). The Island of Stone arrival has no
 *    shake; it fades out, lands two ticks later and fades back in two after that
 *    (227/01768.txt ticks 3700-3706). The prison stone-bind locs (26209/2639 over the
 *    Jormungand) are not restaged.
 *  - The Item Retrieval Service (qY-jfP, the island deathbank) is Retrieval.TheFremennikExiles.js:
 *    Brundt's Collect option and the dialogue's step open it.
 *  - Lunar ore smelting lives in Smithing's furnace recipes (Wiki: level 1, 6.2 XP, one
 *    lunar ore to a lunar bar), so the quest defers it there like any other bar.
 *  - The Dräpare honorific has no title system here. Varbit 9472 (Neitiznot faceguard story) belongs
 *    to the NeitiznotFaceguard plugin, not to this quest.
 */

module.exports = function registerTheFremennikExilesQuest(api) {
  const {
    Bank,
    CacheDefinitions,
    Equipment,
    GameObject,
    Inventory,
    Item,
    ItemIdentifiers,
    Location,
    NpcDefinition,
    NpcIdentifiers,
    MapObjects,
    ObjectDefinition,
    ObjectIdentifiers,
    ObjectManager,
    Skill,
    Task,
    TaskManager,
    World,
  } = api.core;
  const { loadTranscripts, registerQuest, startTranscript } = require("../QuestRuntime");
  const { startDialogue } = require("../../npcs/NpcDialogues.plugin.js");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const { altarTalk } = require("../fremenniktrials/Altar.FremennikTrials");
  const createJormungand = require("../fremennikexiles/Jormungand.TheFremennikExiles");
  const createLetter = require("../fremennikexiles/Letter.TheFremennikExiles");
  const createMarketBattle = require("../fremennikexiles/MarketBattle.TheFremennikExiles");
  const Scenes = createQuestScenes(api, { onEnd: handleSceneEnd });

  const PAGE = "The Fremennik Exiles";

  // ==========================================================================
  // Ids
  // ==========================================================================

  const BRUNDT_THE_CHIEFTAIN = NpcIdentifiers.BRUNDT_THE_CHIEFTAIN; // 8048
  const BRUNDT_LONGHALL = NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_6; // 9263, the longhall spawn's transform
  const BRUNDT_SOUTH_EAST = NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_8; // 9266, the exile meeting place
  const BRUNDT_ISLAND_DOOR = NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_9; // 9267
  const BRUNDT_ISLAND_PRISON = NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_10; // 9268
  // Stale npc-spawns.json entries predate the current cache; accepting them keeps
  // existing worlds playable until the shared spawn data is corrected.
  const LEGACY_BRUNDT_LONGHALL = 3926;
  const LEGACY_BRUNDT_EXILED = 7318;
  const LEGACY_BRUNDT_ISLAND_DOOR = 9269;
  const BRUNDT_NPC_IDS = new Set([
    BRUNDT_THE_CHIEFTAIN,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_2, // 8145
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_3, // 8153
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_4, // 8161
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_5, // 8169
    BRUNDT_LONGHALL, // 9263
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_7, // 9265
    BRUNDT_SOUTH_EAST, // 9266
    BRUNDT_ISLAND_DOOR, // 9267
    BRUNDT_ISLAND_PRISON, // 9268
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_11, // 9278
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_12, // 9279
    LEGACY_BRUNDT_LONGHALL,
    LEGACY_BRUNDT_EXILED,
    LEGACY_BRUNDT_ISLAND_DOOR,
  ]);

  const FREYGERD = NpcIdentifiers.FREYGERD_2; // 3942
  const REESO = NpcIdentifiers.REESO; // 5388
  const ASKELADDEN = NpcIdentifiers.ASKELADDEN; // 8402
  const ASKELADDEN_NPC_IDS = new Set([
    ASKELADDEN,
    NpcIdentifiers.ASKELADDEN_2, // 8403
    NpcIdentifiers.ASKELADDEN_3, // 8404
    NpcIdentifiers.ASKELADDEN_4, // 8405
  ]);
  const BARDUR = NpcIdentifiers.BARDUR; // 2263
  const BABA_YAGA = NpcIdentifiers.BABA_YAGA; // 3837
  const PEER_THE_SEER = NpcIdentifiers.PEER_THE_SEER; // 3895
  const PEER_THE_SEER_2 = NpcIdentifiers.PEER_THE_SEER_2; // 8147
  const PEER_NPC_IDS = new Set([PEER_THE_SEER, PEER_THE_SEER_2]);
  const FOSSEGRIMEN = NpcIdentifiers.FOSSEGRIMEN; // 808
  const JARVALD = NpcIdentifiers.JARVALD; // 5937, spawned by this plugin while exiled
  const JARVALD_2 = NpcIdentifiers.JARVALD_2; // 7205
  const JARVALD_3 = NpcIdentifiers.JARVALD_3; // 10407, the Waterbirth dock spawn
  const TORFINN = NpcIdentifiers.TORFINN; // 8131
  const TORFINN_NPC_IDS = new Set([
    TORFINN,
    NpcIdentifiers.TORFINN_2, // 10403
    NpcIdentifiers.TORFINN_3, // 10404
    NpcIdentifiers.TORFINN_4, // 10405
    NpcIdentifiers.TORFINN_5, // 10406
  ]);
  const THORODIN_NPC_IDS = new Set([NpcIdentifiers.THORODIN, NpcIdentifiers.THORODIN_2]); // 1094, 5526
  const FALO_THE_BARD = NpcIdentifiers.FALO_THE_BARD; // 7306
  const MARIA_GUNNARS_NPC_IDS = new Set([
    NpcIdentifiers.MARIA_GUNNARS, // 1882
    NpcIdentifiers.MARIA_GUNNARS_2, // 1883
  ]);
  const MORD_GUNNARS_NPC_IDS = new Set([
    NpcIdentifiers.MORD_GUNNARS, // 1900
    NpcIdentifiers.MORD_GUNNARS_2, // 1940
  ]);
  const OLAF_THE_BARD = NpcIdentifiers.OLAF_THE_BARD; // 802
  const SAILOR = NpcIdentifiers.SAILOR; // 3680, the Miscellania dock
  const SAILOR_2 = NpcIdentifiers.SAILOR_2; // 3936, the Rellekka dock
  const SAILOR_NPC_IDS = new Set([SAILOR, SAILOR_2]);

  /**
   * Hands an ordinary crossing, chosen in a talk, to the Ferries plugin's captured trip; without it, the plain move.
   * The talk ends unless the player is under way.
   */
  function ferry(choice, route, fallback) {
    // Ferries answers for every route it has; the plain move is for a server without it.
    const request = { player: choice.player, npc: choice.npc, startedOn: choice.startedOn, route, handled: undefined };
    api.emitCustomEvent("ferries:travel", request);
    if (request.handled === undefined) choice.player.moveTo(fallback);
    if (request.handled === false || request.walking) choice.end = true;
  }
  const HASKELL_NPC_IDS = new Set([
    NpcIdentifiers.HASKELL, // 9270
    NpcIdentifiers.HASKELL_2, // 9271
    NpcIdentifiers.HASKELL_3, // 9272
  ]);
  const BASILISK_YOUNGLING = NpcIdentifiers.BASILISK_YOUNGLING; // 9282
  const MARKET_BASILISK_IDS = new Set([
    NpcIdentifiers.BASILISK, // 9283
    NpcIdentifiers.BASILISK_4, // 9284
    NpcIdentifiers.BASILISK_5, // 9285
    NpcIdentifiers.BASILISK_6, // 9286
  ]);
  const MARKET_MONSTROUS_IDS = new Set([
    NpcIdentifiers.MONSTROUS_BASILISK_2, // 9287
    NpcIdentifiers.MONSTROUS_BASILISK_3, // 9288
  ]);
  const TYPHOR = NpcIdentifiers.TYPHOR; // 9295
  const TYPHOR_2 = NpcIdentifiers.TYPHOR_2; // 9296
  const TYPHOR_NPC_IDS = new Set([TYPHOR, TYPHOR_2]);
  const THE_JORMUNGAND = NpcIdentifiers.THE_JORMUNGAND; // 9289
  const JORMUNGAND_NPC_IDS = new Set([
    THE_JORMUNGAND,
    NpcIdentifiers.THE_JORMUNGAND_2, // 9290
    NpcIdentifiers.THE_JORMUNGAND_3, // 9291
    NpcIdentifiers.THE_JORMUNGAND_4, // 9292
  ]);
  const BAKUNA = NpcIdentifiers.BAKUNA; // 9294
  const VRITRA = NpcIdentifiers.VRITRA; // 9297

  const DIALOGUE_NPC_IDS = new Set([
    ...BRUNDT_NPC_IDS,
    FREYGERD,
    REESO,
    ...ASKELADDEN_NPC_IDS,
    BARDUR,
    BABA_YAGA,
    ...PEER_NPC_IDS,
    FOSSEGRIMEN,
    JARVALD,
    JARVALD_2,
    JARVALD_3,
    ...TORFINN_NPC_IDS,
    ...THORODIN_NPC_IDS,
    FALO_THE_BARD,
    ...MARIA_GUNNARS_NPC_IDS,
    ...MORD_GUNNARS_NPC_IDS,
    OLAF_THE_BARD,
    ...SAILOR_NPC_IDS,
    NpcIdentifiers.HASKELL,
    NpcIdentifiers.HASKELL_2,
    NpcIdentifiers.HASKELL_3,
    THE_JORMUNGAND,
  ]);

  const FANG_ITEM = ItemIdentifiers.FANG; // 24254
  const VENOM_GLAND_ITEM = ItemIdentifiers.VENOM_GLAND; // 24255
  const UNSEALED_LETTER_ITEM = ItemIdentifiers.UNSEALED_LETTER; // 24256
  const UNSEALED_LETTER_2_ITEM = ItemIdentifiers.UNSEALED_LETTER_2; // 24257
  const V_SIGIL_ITEM = ItemIdentifiers.V_SIGIL; // 24258
  const V_SIGIL_E_ITEM = ItemIdentifiers.V_SIGIL_E_; // 24259
  const MOLTEN_GLASS_I_ITEM = ItemIdentifiers.MOLTEN_GLASS_I_; // 24260
  const LUNAR_GLASS_ITEM = ItemIdentifiers.LUNAR_GLASS; // 24261
  const POLISHING_ROCK_ITEM = ItemIdentifiers.POLISHING_ROCK; // 24262
  const VS_SHIELD_ITEM = ItemIdentifiers.VS_SHIELD_2; // 24266, the wieldable shield
  const PET_ROCK_ITEM = ItemIdentifiers.PET_ROCK; // 3695
  const FREMENNIK_SHIELD_ITEM = ItemIdentifiers.FREMENNIK_SHIELD; // 3758
  const FREMENNIK_SHIELD_2_ITEM = ItemIdentifiers.FREMENNIK_SHIELD_2; // 16759
  const MOLTEN_GLASS_ITEM = ItemIdentifiers.MOLTEN_GLASS; // 1775
  const GLASSBLOWING_PIPE_ITEM = ItemIdentifiers.GLASSBLOWING_PIPE; // 1785
  const HAMMER_ITEM = ItemIdentifiers.HAMMER; // 2347
  const LUNAR_BAR_ITEM = ItemIdentifiers.LUNAR_BAR; // 9077
  const ASTRAL_RUNE_ITEM = ItemIdentifiers.ASTRAL_RUNE; // 9075
  const ICE_GLOVES_ITEM = ItemIdentifiers.ICE_GLOVES; // 1580
  const SMITHS_GLOVES_I_ITEM = ItemIdentifiers.SMITHS_GLOVES_I_; // 27031
  const KEG_OF_BEER_ITEM = ItemIdentifiers.KEG_OF_BEER_2; // 3801, the tradeable keg
  const KEG_OF_BEER_2_ITEM = ItemIdentifiers.KEG_OF_BEER_3; // 3802
  const RING_OF_CHAROS_A_ITEM = ItemIdentifiers.RING_OF_CHAROS_A_; // 6465
  const COINS_ITEM = ItemIdentifiers.COINS; // 995
  const SHIELD_PRICE = 150000;
  const VS_SHIELD_PRICE = 50000;

  const UNSEALED_LETTER_ITEMS = new Set([UNSEALED_LETTER_ITEM, UNSEALED_LETTER_2_ITEM]);
  const FREMENNIK_SHIELD_ITEMS = new Set([FREMENNIK_SHIELD_ITEM, FREMENNIK_SHIELD_2_ITEM]);
  const VS_SHIELD_ITEMS = new Set([
    ItemIdentifiers.VS_SHIELD, // 24265
    VS_SHIELD_ITEM, // 24266
    ItemIdentifiers.VS_SHIELD_3, // 24267
  ]);
  const KEG_ITEMS = new Set([KEG_OF_BEER_ITEM, KEG_OF_BEER_2_ITEM]);
  const FISHING_ROD_ITEMS = new Set([
    ItemIdentifiers.FISHING_ROD, // 307
    ItemIdentifiers.FISHING_ROD_2, // 308
    ItemIdentifiers.FLY_FISHING_ROD, // 309
    ItemIdentifiers.FLY_FISHING_ROD_2, // 310
    ItemIdentifiers.BARBARIAN_ROD, // 11323
  ]);

  const SAND_PIT_IDS = new Set([
    ObjectIdentifiers.SAND_PIT_3, // 37391, the searchable state
    ObjectIdentifiers.SAND_PIT_4, // 37392
  ]);
  const ROCKSLIDE_IDS = new Set([
    ObjectIdentifiers.ROCKSLIDE_53, // 37395
    ObjectIdentifiers.ROCKSLIDE_54, // 37396
  ]);
  const BOXES_IDS = new Set([
    ObjectIdentifiers.BOXES_37, // 37398
    ObjectIdentifiers.BOXES_38, // 37399
  ]);
  const SMALL_GEYSER_IDS = new Set([
    ObjectIdentifiers.SMALL_GEYSER_2, // 37400
    ObjectIdentifiers.SMALL_GEYSER_3, // 37401
  ]);
  const LARGE_GEYSER_IDS = new Set([
    ObjectIdentifiers.LARGE_GEYSER_3, // 37402
    ObjectIdentifiers.LARGE_GEYSER_4, // 37403
  ]);
  const FREMENNIK_BOAT_IDS = new Set([
    ObjectIdentifiers.FREMENNIK_BOAT_6, // 37406
    ObjectIdentifiers.FREMENNIK_BOAT_7, // 37407
    ObjectIdentifiers.FREMENNIK_BOAT_8, // 37408, the Island of Stone side
  ]);
  const CAVE_IDS = new Set([
    ObjectIdentifiers.CAVE_74, // 37409
    ObjectIdentifiers.CAVE_75, // 37410
  ]);
  // Door-support NPC barricades: 2250 north, 2253 middle/west, 2256 south.
  const WATERBIRTH_SUPPORT_IDS = new Set([2250, 2253, 2256]);
  const WATERBIRTH_SUPPORT_MIDDLE = 2253;
  const WATERBIRTH_SUPPORT_TILE = new Location(2544, 10143, 0);
  const WATERBIRTH_SUPPORT_RANGE = 4;
  const WATERBIRTH_SUPPORT_RESPAWN_TICKS = 25; // cache NpcDefinition respawn; door restore is inferred
  const WATERBIRTH_CENTRAL_DOOR_ID = 8967;
  const WATERBIRTH_CENTRAL_DOOR_TILES = [
    new Location(2545, 10141, 0),
    new Location(2543, 10143, 0),
    new Location(2545, 10145, 0),
  ];
  // Nameless multiloc parents placed in the map; forPlayer resolves them to the 37391+ ids.
  const SAND_PIT_PARENT = 4373;
  const ROCKSLIDE_PARENT = 20091;
  const BOXES_PARENT = 20092;
  const SMALL_GEYSER_PARENT = 20093;
  const LARGE_GEYSER_PARENT = 20094;
  const FREMENNIK_BOAT_PARENT = 37432;
  const CAVE_PARENT = 37433;
  const STRANGE_ALTAR = ObjectIdentifiers.STRANGE_ALTAR; // 4141
  const ASTRAL_ALTAR = ObjectIdentifiers.ALTAR_57; // 34771, Lunar Isle
  const ANVIL_IDS = new Set([
    ObjectIdentifiers.ANVIL, // 2031
    ObjectIdentifiers.AN_EXPERIMENTAL_ANVIL, // 2672
  ]);
  // Shipped rev241 Varrock/Lumbridge anvils use these; quest objects keep their canonical
  // cache names, so ordinary smithing still falls through below.
  const CANONICAL_ANVIL_ID = 2097;

  function objectName(event) {
    return event.definition?.getName?.() ?? ObjectDefinition.forId(event.objectId)?.getName?.() ?? "";
  }

  function isAnvil(event) {
    return ANVIL_IDS.has(event.objectId) || event.objectId === CANONICAL_ANVIL_ID || objectName(event) === "Anvil";
  }

  // ==========================================================================
  // Varbits / stages / attributes
  // ==========================================================================

  const VARP_FREMENNIK_EXILES = 2595; // "vikingexile" parent
  const VARBIT_STAGE = 9459; // vikingexile, bits 0-8
  const VARBIT_YOUNGLING_KILLED = 9460;
  const VARBIT_LETTER_READ = 9461;
  const VARBIT_SHIELD_INFO = 9462;
  const VARBIT_GLASS_INFO = 9463;
  const VARBIT_ROCK_INFO = 9464;
  const VARBIT_SIGIL_INFO = 9465;
  const VARBIT_BASILISK_KILLS = 9466;
  const VARBIT_FREYGERD_TOLD = 9467;
  const VARBIT_YOUNGLING_FOUND = 9468;
  const VARBIT_BALLAD = 9469;
  const VARBIT_ROCK_GONE = 9470;
  const VARBIT_SHIELD_GIVEN = 9471;

  // Captured 1768.bin varbit 9459 route, cross-checked with RuneLite Quest Helper.
  const STAGE_STARTED = 5;
  const STAGE_BRIEFED = 10;
  const STAGE_INVESTIGATING = 15;
  const STAGE_REPORTED = 20;
  const STAGE_REPORT_ACK = 25;
  const STAGE_REPORT_EXPLAINED = 30;
  const STAGE_EXILED = 35;
  const STAGE_EXILED_BRIEFED = 40;
  const STAGE_COMPONENTS = 50;
  const STAGE_SHIELD_MADE = 50;
  const STAGE_SHIELD_GIVEN = 55;
  const STAGE_KEGS_REQUESTED = 60;
  const STAGE_KEGS_DRUNK = 65;
  const STAGE_MARKET = 70;
  const STAGE_MARKET_FIGHT = 77;
  const STAGE_INVASION = 80;
  const STAGE_BOAT = 85;
  const STAGE_MARKET_DONE = STAGE_BOAT;
  const STAGE_ISLAND = 85;
  const STAGE_DOOR_TOLD = 90;
  const STAGE_DOOR_OPEN = 95;
  const STAGE_PRISON = 100;
  const STAGE_TYPHOR_DEAD = 105;
  const STAGE_JORMUNGAND_PHASE = 110;
  const STAGE_JORMUNGAND_DEAD = 115;
  const STAGE_CELEBRATION = 120;
  const STAGE_FINISHING = 125;
  const STAGE_COMPLETE = 130;

  // Varbit 9466 counts the points. The messages are out of 30 (28 is 93%), and both recorded fights go from 28 to 31 with a
  // Monstrous Basilisk (rsprox 227/01768 tick 3671, 227/910302), so 30 ends it and the last kill may go past it.
  const BASILISK_POINTS = 1;
  const MONSTROUS_POINTS = 3;
  const BASILISK_TARGET = 30;
  const SECOND_KEG_LINE = "The chieftain quickly drinks the second keg and stumbles off.";
  const SECOND_KEG_STEP_ID = "F4atZx";
  const SEAL_OPTION = "Ask about a Seal of Passage.";
  const KEG_TAIL_VARIANT = "making-v-s-shield-making-the-shield-brundt-with-v-s-shield-without-two-kegs-of-beer-bringing-the-kegs-afterwards";

  const SCHEMA_ATTRIBUTE = "the-fremennik-exiles:schema";
  const SCHEMA_VERSION = 1;
  const LOCK_GROUP = 622;
  // The main modal of the modern (161) gameframe. 164:16 is the classic gameframe root and is
  // not mounted on the default layout, so the puzzle packet was ignored there.
  const LOCK_TARGET_UID = CacheDefinitions.getComponentId("toplevel_osrs_stretch:mainmodal") ?? ((161 << 16) | 16);
  const LOCK_SLOT_BUTTONS = [8, 15, 21, 27];
  const LOCK_GO_BUTTON = (LOCK_GROUP << 16) | 33;
  const LOCK_CLOSE_BUTTON = (LOCK_GROUP << 16) | 2;
  const LOCK_VARBIT_FIRST_SLOT = 9477;
  const LOCK_VARBIT_FEEDBACK_FIRST = 9482;
  const LOCK_VARBIT_ATTEMPTS = 9481;
  // Interface 622's hint enum 2637 draws 1 as a red check (right rune, wrong slot)
  // and 2 as a green check (right rune, right slot). 0 hides the check.
  const LOCK_HINT_WRONG_SLOT = 1;
  const LOCK_HINT_CORRECT = 2;
  // A slot cycles empty (varbit 0), then the six runes (1-6), then back to empty; saved as -1 for empty.
  const EMPTY_SLOT = -1;
  const EMPTY_GUESS = "-1,-1,-1,-1";

  const LETTER_READ_ATTRIBUTE = "quest.the_fremennik_exiles.letter-read";
  const FREYGERD_TOLD_ATTRIBUTE = "quest.the_fremennik_exiles.freygerd-told";
  const YOUNGLING_FOUND_ATTRIBUTE = "quest.the_fremennik_exiles.youngling-found";
  const YOUNGLING_KILLED_ATTRIBUTE = "quest.the_fremennik_exiles.youngling-killed";
  const SAND_SEARCHED_ATTRIBUTE = "quest.the_fremennik_exiles.sand-searched";
  const SHIELD_INFO_ATTRIBUTE = "quest.the_fremennik_exiles.shield-info";
  const GLASS_INFO_ATTRIBUTE = "quest.the_fremennik_exiles.glass-info";
  const ROCK_INFO_ATTRIBUTE = "quest.the_fremennik_exiles.rock-info";
  const SIGIL_INFO_ATTRIBUTE = "quest.the_fremennik_exiles.sigil-info";
  const BARDUR_GOT_ATTRIBUTE = "quest.the_fremennik_exiles.bardur-got";
  const ROCK_ATTEMPTED_ATTRIBUTE = "quest.the_fremennik_exiles.rock-attempted";
  const PEER_FORGOT_ATTRIBUTE = "quest.the_fremennik_exiles.peer-forgot";
  const ROCK_GONE_ATTRIBUTE = "quest.the_fremennik_exiles.rock-gone";
  const SHIELD_GIVEN_ATTRIBUTE = "quest.the_fremennik_exiles.shield-given";
  const BASILISK_KILLS_ATTRIBUTE = "quest.the_fremennik_exiles.basilisk-kills";
  const MARKET_STARTED_ATTRIBUTE = "quest.the_fremennik_exiles.market-started";
  const TYPHOR_DEAD_ATTRIBUTE = "quest.the_fremennik_exiles.typhor-dead";
  const JORMUNGAND_DEAD_ATTRIBUTE = "quest.the_fremennik_exiles.jormungand-dead";
  const PUZZLE_OPEN_ATTRIBUTE = "quest.the_fremennik_exiles.puzzle-open";
  const PUZZLE_SOLUTION_ATTRIBUTE = "quest.the_fremennik_exiles.puzzle-solution";
  const PUZZLE_ATTEMPTS_ATTRIBUTE = "quest.the_fremennik_exiles.puzzle-attempts";
  const PUZZLE_GUESS_ATTRIBUTE = "quest.the_fremennik_exiles.puzzle-guess";

  // Tiles (checked walkable against the cache map).
  const WATERBIRTH_LANDING = new Location(2545, 3760, 0);
  const RELLEKKA_JARVALD_PIER = new Location(2641, 3709, 0);
  // rsprox_transcripts/227/01768.txt ticks 3461-3482 (lines 62600-64400): the fade, a rebuild_region of 13 x 13 chunks from
  // (2600, 3616) with the player teleported to (2650, 3665), Brundt 9278 beside them at (2651, 3666), the camera at
  // (2649, 3663, 500) looking at (2645, 3673, 100), track 135, then stage 77 -> 80 as the cutscene ends.
  const MARKET_SCENE_NAME = "Fremennik Exiles market fight";
  const MARKET_SOURCE_CHUNK = [325, 452];
  const MARKET_BOUNDS = [[2600, 2703, 3616, 3719, 0]];
  const MARKET_ENTRY = [2650, 3665, 0];
  const MARKET_EXIT = [2659, 3665, 0];
  const MARKET_FACE = [2645, 3673];
  const MARKET_BRUNDT_TILE = [2651, 3666, 0];
  const MARKET_BRUNDT_FACE = [2650, 3667];
  const MARKET_CAMERA = [[2649, 3663, 500], [2645, 3673, 100]];
  const JAWS_OF_THE_BASILISK = 135;
  const FIGHT_OF_THE_BASILISK = 31;
  const REIGN_OF_THE_BASILISK = 199;
  const BALLAD_OF_THE_BASILISK = 139;
  const SONG_NO_FADES = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
  /** `midi.silence` and `jingle.jormungand_defeated_jingle`, sent as his death animation starts (tick 4378). */
  const SILENCE_TRACK = 147;
  const JORMUNGAND_DEFEATED_JINGLE = 277;
  /** Ticks from the prison lines below to their track (4160 after tick 4157; 4248 after 4245). */
  const PRISON_TRACK_TICKS = 3;
  const MARKET_BOAT_HINT = [2622, 3692, 0];
  /** The 12 foes of the opening (ticks 3464-3465): ids and tiles. */
  const MARKET_OPENING_FOES = [
    [NpcIdentifiers.MONSTROUS_BASILISK_2, 2630, 3670], [NpcIdentifiers.MONSTROUS_BASILISK_2, 2629, 3678], [NpcIdentifiers.MONSTROUS_BASILISK_2, 2640, 3676],
    [NpcIdentifiers.BASILISK_5, 2628, 3674], [NpcIdentifiers.BASILISK_5, 2635, 3676], [NpcIdentifiers.BASILISK_5, 2641, 3671], [NpcIdentifiers.BASILISK_5, 2642, 3680],
    [NpcIdentifiers.BASILISK, 2635, 3668], [NpcIdentifiers.BASILISK, 2639, 3683], [NpcIdentifiers.BASILISK, 2634, 3680], [NpcIdentifiers.BASILISK, 2644, 3675], [NpcIdentifiers.BASILISK, 2649, 3678],
  ];
  /** The Fremennik fighting beside Brundt in the same tick: Warriors, Thorvald, Koschei. */
  const MARKET_ALLIES = [
    [NpcIdentifiers.FREMENNIK_WARRIOR_2, 2629, 3674], [NpcIdentifiers.THORVALD_THE_WARRIOR_3, 2631, 3679], [NpcIdentifiers.FREMENNIK_WARRIOR, 2634, 3671],
    [NpcIdentifiers.FREMENNIK_WARRIOR, 2637, 3677], [NpcIdentifiers.FREMENNIK_WARRIOR, 2637, 3677], [NpcIdentifiers.FREMENNIK_WARRIOR_2, 2639, 3682],
    [NpcIdentifiers.FREMENNIK_WARRIOR, 2640, 3671], [NpcIdentifiers.KOSCHEI_THE_DEATHLESS_7, 2645, 3674], [NpcIdentifiers.FREMENNIK_WARRIOR, 2643, 3679],
    [NpcIdentifiers.FREMENNIK_WARRIOR_2, 2648, 3679],
  ];
  /** Where a fallen ally is replaced: the recorded warrior comes in at (2629, 3681) on the tick the old one goes (tick 3534). */
  const MARKET_ALLY_RESPAWN = [2629, 3681];
  /** Bjorn and Eldgrim, the longhall's drunks (3916, 3917), exiled-phase Talk-to's own lines. */
  const BJORN_EARLIER_NPC_IDS = new Set([NpcIdentifiers.BJORN, NpcIdentifiers.ELDGRIM]);
  /** Their page names, as the transcript spells the pair ("Bjorn/Eldgrim"). */
  const DRUNK_NAMES = new Set(["Bjorn", "Eldgrim"]);
  /**
   * Rellekka townsfolk without an exile talk of their own, answering an exile with the page's
   * "any other Fremennik" lines: the trials' after-quest list (Townsfolk.FremennikTrials.js)
   * minus those this quest already answers (Brundt, Bardur, Askeladden, Jarvald, Haskell,
   * Torfinn, Sailors, Maria and Mord Gunnars, Falo), minus Peer and the ferrymen, whose
   * exile talks are not recorded (ours). Names, so a transform's own talk stays reachable.
   */
  const EXILE_TOWNSFOLK_NAMES = [
    "Thora the Barkeep", "Sigli the Huntsman", "Inga", "Skulgrimen", "Thorvald the Warrior",
    "Sigmund The Merchant", "Agnar", "Yrsa", "Swensen the Navigator", "Olaf the Bard",
    "Fish monger", "Manni the Reveller", "Longhall Bouncer",
  ];
  const EXILE_TOWNSFOLK = new Set(EXILE_TOWNSFOLK_NAMES);
  /**
   * Rellekka, as the Fremennik Trials draw it (State.FremennikTrials.js inRellekka): the names are matched only here, as
   * "Fish monger" is also The Warrens' (7912, 1761,10145), with his own page.
   */
  const RELLEKKA = { minX: 2590, maxX: 2760, minY: 3610, maxY: 3710 };
  const inRellekka = (at) => !!at && at.getX() >= RELLEKKA.minX && at.getX() <= RELLEKKA.maxX
    && at.getY() >= RELLEKKA.minY && at.getY() <= RELLEKKA.maxY;
  const EXILE_VARIANTS = new Set(["being-exiled-bjorn-eldgrim", "being-exiled-any-other-fremennik-in-rellekka"]);

  /** Whether an NPC is one of the exile-phase townsfolk this quest answers by name. */
  function isTownsperson(npcId) {
    return EXILE_TOWNSFOLK.has(NpcDefinition.forId(npcId)?.getName?.() ?? "");
  }

  /** The exile variant being played, or null. */
  function playingVariant(event) {
    const variant = event?.playing?.variant ?? "";
    return EXILE_VARIANTS.has(variant) ? variant : null;
  }

  /**
   * A scene's own track: unlocked as it starts ("You have unlocked a new music track"), then played.
   * The recorded fades are the region-change defaults, except the ballad's, which is none.
   */
  function playSong(player, trackId, fades) {
    api.emitCustomEvent("music:unlock-track", { player, trackId });
    player.getPacketSender().sendSong?.(trackId, fades);
  }

  /** The exile-phase Talk-to for Bjorn/Eldgrim and the other townsfolk; the quest page's variants. */
  function talksToTownsfolk(event) {
    const player = event?.player;
    if (!player || event.handled) return false;
    const action = event.definition?.getActions?.()?.[event.clickType - 1];
    if (action != null && String(action).toLowerCase() !== "talk-to") return false;
    const npcId = contentNpcId(event);
    const name = event.definition?.getName?.() ?? NpcDefinition.forId(npcId)?.getName?.() ?? "";
    const isDrunk = BJORN_EARLIER_NPC_IDS.has(npcId) || DRUNK_NAMES.has(name);
    if (!isDrunk && !(EXILE_TOWNSFOLK.has(name) && inRellekka(event.npc?.getLocation?.()))) return false;
    if (!isExiled(player)) return false;
    const variant = isDrunk ? "being-exiled-bjorn-eldgrim" : "being-exiled-any-other-fremennik-in-rellekka";
    event.handled = true;
    api.emitCustomEvent("npc-dialogue:start", {
      player, npc: event.npc, npcId, variant: { page: PAGE, variant },
      select: (steps) => renameTownsfolkLines(steps, name),
    });
    return true;
  }

  /** The transcript's "Bjorn/Eldgrim" and "NPC" speakers take the clicked man's name. */
  function renameTownsfolkLines(steps, name) {
    const one = (step) =>
      step?.type === "line" && (step.speaker === "Bjorn/Eldgrim" || step.speaker === "NPC")
        ? { ...step, speaker: name }
        : step;
    return (steps ?? []).map((step) => {
      if (step?.type !== "random") return one(step);
      return {
        ...step,
        options: (step.options ?? []).map((option) => ({ ...option, steps: (option.steps ?? []).map(one) })),
      };
    });
  }

  const EXILES = { isTownsperson, playingVariant };
  /** The foes the recording adds after the first kills, in order (ticks 3500-3694), then round again. */
  const MARKET_REINFORCEMENTS = [
    [NpcIdentifiers.BASILISK_6, 2648, 3674], [NpcIdentifiers.BASILISK_5, 2632, 3681], [NpcIdentifiers.BASILISK_6, 2626, 3677], [NpcIdentifiers.BASILISK_6, 2643, 3671],
    [NpcIdentifiers.BASILISK_6, 2631, 3669], [NpcIdentifiers.BASILISK_5, 2626, 3677], [NpcIdentifiers.BASILISK_6, 2634, 3669], [NpcIdentifiers.BASILISK_5, 2643, 3678],
    [NpcIdentifiers.BASILISK_5, 2642, 3683], [NpcIdentifiers.BASILISK_4, 2626, 3678], [NpcIdentifiers.BASILISK_4, 2641, 3676], [NpcIdentifiers.BASILISK_5, 2634, 3669],
    [NpcIdentifiers.MONSTROUS_BASILISK_2, 2643, 3681], [NpcIdentifiers.BASILISK_5, 2628, 3671], [NpcIdentifiers.BASILISK_6, 2648, 3678], [NpcIdentifiers.BASILISK_5, 2634, 3669],
    [NpcIdentifiers.BASILISK_4, 2648, 3674], [NpcIdentifiers.BASILISK_4, 2642, 3672], [NpcIdentifiers.BASILISK, 2648, 3678], [NpcIdentifiers.MONSTROUS_BASILISK_3, 2628, 3676],
    [NpcIdentifiers.BASILISK_6, 2642, 3674], [NpcIdentifiers.MONSTROUS_BASILISK_2, 2637, 3682], [NpcIdentifiers.BASILISK_5, 2645, 3682], [NpcIdentifiers.BASILISK_5, 2639, 3684],
    [NpcIdentifiers.BASILISK_4, 2648, 3674], [NpcIdentifiers.BASILISK, 2642, 3677],
  ];
  /** The "huntplayer" forms come at the player the tick they appear. */
  const MARKET_HUNTERS = new Set([NpcIdentifiers.BASILISK_4, NpcIdentifiers.BASILISK_6, NpcIdentifiers.MONSTROUS_BASILISK_3]);
  /** A new foe two ticks after each kill, as recorded (ticks 3500-3694). */
  const MARKET_REINFORCE_TICKS = 2;
  /** Ticks from the fade to the copy (3461 -> 3464), the camera one tick on, the fade back in and the overlay closed. */
  const MARKET_OPEN_TICKS = 3;
  const MARKET_FADE_IN_TICKS = 5;
  const MARKET_CLOSE_FADE_TICKS = 8;
  /** The warrior's line pauses the conversation until the copy is up, so Brundt's overheads have an actor. */
  const MARKET_ENTRY_PAUSE_TICKS = 4;
  /** Ticks live's opening cutscene runs (3461-3482) as a backstop for a dialogue that never ends. */
  const MARKET_INTRO_LIMIT_TICKS = 40;
  // rsprox 227/01768 ticks 1585-1635: the report to Brundt fades out, restages the longhall in a copy
  // (Agnar 9273 runs in from (2659, 3659) to (2659, 3666), Brundt 9265 and five onlookers stand around
  // the player at (2658, 3670)), the camera holds on them, and the exile sentence ends it back at
  // (2658, 3669) on the real map.
  const EXILE_SCENE_NAME = "Fremennik Exiles exile report";
  const EXILE_PLAYER_TILE = [2658, 3670, 0];
  const EXILE_EXIT = [2658, 3669, 0];
  const EXILE_LAND_TICKS = 2;
  const EXILE_CAMERA_TICKS = 3;
  const EXILE_FADE_IN_TICKS = 4;
  const EXILE_FACE_TICKS = 7;
  const EXILE_CAMERA_TWO_TICKS = 9;
  const EXILE_RESUME_TICKS = 6;
  const EXILE_AGNAR_HOLD_TICKS = 10;
  const EXILE_END_DELAY_TICKS = 2;
  const EXILE_BACKSTOP_TICKS = 600;
  const EXILE_CAMERA = [[2659, 3665, 600], [2659, 3670, 100]];
  const EXILE_CAMERA_TWO_MOVE = [2655, 3670, 600];
  const EXILE_CAMERA_THREE = [[2659, 3675, 600], [2659, 3669, 100]];
  const EXILE_ONLOOKERS = [
    [NpcIdentifiers.THORA_THE_BARKEEP_2, 2662, 3673],
    [NpcIdentifiers.TORBRUND_2, 2658, 3679],
    [NpcIdentifiers.FRIDGEIR_2, 2659, 3678],
    [NpcIdentifiers.OSPAK_2, 2660, 3680],
    [NpcIdentifiers.STYRMIR_2, 2657, 3680],
  ];
  const EXILE_SCENE_PLAYERS = new WeakSet();
  const EXILE_AGNAR_HELD = new WeakSet();
  // rsprox 227/01768 ticks 4139-4145: entering the prison fades out, lands the player three ticks
  // later under cutscene controls, opens on the cast from (2466, 10385, 800) looking at
  // (2452, 10391, 400), then fades back in retargeted at (2452, 10380, 400) as the walk south starts.
  const PRISON_ENTRY_FADE_TICKS = 3;
  const PRISON_ENTRY_CONTROLS_TICKS = 2;
  const PRISON_ENTRY_CAMERA_TICKS = 1;
  const PRISON_ENTRY_CAMERA = [[2466, 10385, 800], [2452, 10391, 400]];
  const PRISON_ENTRY_LOOK = [2452, 10380, 400];
  const PRISON_ENTRY_MUSIC = 136; // Lair of the Basilisk (unlocked on entry, tick 4142)
  const PRISON_ENTRY_BACKSTOP_TICKS = 300;
  const PRISON_ENTRY_STAGED = new WeakSet();
  // rsprox 227/01768 ticks 4196-4251: after Typhor the screen fades out again and reopens from
  // (2454, 10390, 1200) looking at (2454, 10385, 200), retargeted at (2454, 10380, 200) before the
  // Jormungand's lines; controls come back as the fight phase opens.
  const TYPHOR_AFTERMATH_CAMERA = [[2454, 10390, 1200], [2454, 10385, 200]];
  const TYPHOR_AFTERMATH_LOOK = [2454, 10380, 200];
  const TYPHOR_AFTERMATH_STAGED = new WeakSet();
  // rsprox_transcripts/227/01768.txt tick 4142 (lines 80696-80709): the cave lands the player on (2455, 10393) facing
  // south and adds Brundt 9279 at (2453, 10393); ticks 4145-4152 both walk eight tiles south, to (2455, 10385) and
  // (2453, 10385), and Typhor's "Humans!" opens on tick 4153. Brundt keeps (2453, 10385) through the Typhor fight; the
  // tick-4199 cutscene walks him to (2453, 10380), where the tick-4357 rebuild after the Jormungand puts him again.
  const PRISON_LANDING = new Location(2455, 10393, 0);
  const PRISON_LANDING_FACING = new Location(2455, 10392, 0);
  const PRISON_WALK_TO = [2455, 10385, 0];
  const PRISON_BRUNDT_ID = NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_12; // 9279, vikingexile_brundt_boss (no options)
  const PRISON_BRUNDT_LANDING = new Location(2453, 10393, 0);
  const PRISON_BRUNDT = new Location(2453, 10385, 0);
  const PRISON_BRUNDT_JORMUNGAND = new Location(2453, 10380, 0);
  const PRISON_ENTRY_WALK_TICKS = 3; // first step on tick 4145, landing + 3
  const PRISON_ENTRY_SCENE_TICKS = 11;
  // rsprox_transcripts/227/01768.txt tick 4142 (the prison rebuild, rotation-0 copy of this map): Bakuna 9294 at
  // (2453, 10379), Typhor 9295 at (2455, 10382), Vritra 9297 at (2451, 10382); the tick-4199 copy repeats Bakuna and Vritra.
  const PRISON_BAKUNA = new Location(2453, 10379, 0);
  const PRISON_TYPHOR = new Location(2455, 10382, 0);
  const PRISON_VRITRA = new Location(2451, 10382, 0);
  // rsprox_transcripts/227/01768.txt: 9289/9290/9291 all stand at (2452, 10373) (size 5, on the walled-off tiles south of
  // the floor; the player fights him from (2455, 10380)).
  const PRISON_JORMUNGAND = new Location(2452, 10373, 0);
  const LONGHALL_LANDING = new Location(2659, 3665, 0);
  const RELLEKKA_PORT = new Location(2625, 3692, 0);
  /** Every recorded arrival lands here facing north (angle 1024): 227/01768.txt tick 3702, 01862, 910302, 910380, 910418, 910597. */
  const ISLAND_LANDING = new Location(2472, 3994, 0);
  const ISLAND_LANDING_FACING = new Location(2472, 3995, 0);

  const CELEBRATION_CAMERA = [[2659, 3671, 700], [2659, 3685, 200]];
  const CELEBRATION_CAMERA_TWO = [[2659, 3671, 700], [2659, 3674, 200]];
  const BALLAD_SINGER_ID = NpcIdentifiers.OLAF_THE_BARD_2; // 9274 during the celebration
  const BALLAD_SINGER_TILE = { x: 2659, y: 3683 };
  const CELEBRATION_START = new WeakSet();
  /** Players in the cutscene after Typhor dies, while Vritra and Bakuna are still to fall. */
  const TYPHOR_AFTERMATH = new WeakSet();
  /** Players whose aftermath timers have started (from Typhor's death animation, or his death at the latest). */
  const TYPHOR_AFTERMATH_TIMED = new WeakSet();
  /** Players walking into the prison with their run switched off for the walk: restored after it, or on logout. */
  const PRISON_WALK_RUN = new WeakSet();

  const RUNE_NAMES = ["Air", "Water", "Earth", "Fire", "Astral", "Cosmic"];
  const PUZZLE_SLOTS = 4;
  const PUZZLE_MAX_ATTEMPTS = 8;

  const QUEST_KEYS = {
    fremennik_trials: "fremennik_trials",
    the_fremennik_isles: "the_fremennik_isles",
    lunar_diplomacy: "lunar_diplomacy",
    mountain_daughter: "mountain_daughter",
    heroes_quest: "heroes_quest",
  };

  const startMenu = new WeakSet();
  /** Players on the boat to the Island of Stone, between the fade out and the fade back in. */
  const SAILING_TO_ISLAND = new WeakSet();
  /**
   * rsprox_transcripts/227/01768.txt ticks 3700-3706 (also 227/01862.txt 9628-9634, 227/910302.txt
   * 3981-3987 and 4442-4448): busy and the fade out on the click, the message and the teleport two
   * ticks later, the fade back in two ticks after that, the overlay closed two ticks on.
   */
  const ISLAND_TRAVEL_TICKS = 2;
  const ISLAND_FADE_IN_TICKS = 4;
  const ISLAND_CLOSE_FADE_TICKS = 6;
  const ISLAND_ARRIVAL_MESSAGE = "You board the boat and travel to the Island of Stone.";
  const trackedNpcs = new Map();
  /** Players in the market fight: { scene, foes, next, introDone }. */
  const marketFights = new Map();

  let quest;
  let retrieval;
  /** A line over an NPC's head and in the chatbox as its npc_say message, as recorded. */
  function say(npc, player, text) {
    if (!npc || !player) return;
    npc.forceChat?.(text);
    const name = npc.getCurrentDefinition?.()?.getName?.() ?? npc.getDefinition?.()?.getName?.() ?? "";
    player.getPacketSender().sendTypedMessage(api.core.ChatType.NPC_SAY, text, name);
  }

  function loadVariants() {
    return loadTranscripts(api)?.[PAGE]?.variants ?? {};
  }

  const jormungand = createJormungand(api, {
    inFight: (player) => fightingInPrison(player) && stageOf(player) >= STAGE_JORMUNGAND_PHASE,
    brundt: (player) => tracked(player, "brundt"),
    say,
    fremennikName: (player) => fremennikNameOf(player),
    Scenes,
    loadVariants,
  });
  let letter;
  const marketBattle = createMarketBattle(api, {
    Scenes,
    overhead: (npc, text) => npc.forceChat?.(text),
    loadVariants,
    reinforceTicks: MARKET_REINFORCE_TICKS,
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
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA_VERSION);
    syncVarbits(player);
    syncQuestNpcs(player);
  }

  /** Old saves used 1-130 values with several moved milestones. */
  function migrateStage(stage) {
    if (stage <= 0) return 0;
    if (stage <= 14) return STAGE_STARTED;
    if (stage <= 29) return STAGE_INVESTIGATING;
    if (stage <= 34) return STAGE_REPORTED;
    if (stage <= 49) return STAGE_EXILED;
    if (stage <= 60) return STAGE_COMPONENTS;
    if (stage <= 65) return STAGE_SHIELD_GIVEN;
    if (stage <= 79) return STAGE_MARKET;
    if (stage === 80) return STAGE_BOAT; // legacy 80 meant the invasion was survived
    if (stage <= 85) return STAGE_BOAT;
    if (stage <= 95) return STAGE_DOOR_TOLD;
    if (stage <= 99) return STAGE_DOOR_OPEN;
    if (stage <= 115) return STAGE_PRISON;
    if (stage <= 119) return STAGE_JORMUNGAND_DEAD;
    if (stage <= 129) return STAGE_CELEBRATION;
    return STAGE_COMPLETE;
  }

  function migrateSave(player) {
    if ((Number(player.getAttribute(SCHEMA_ATTRIBUTE)) || 0) >= SCHEMA_VERSION) return;
    const stage = quest.getStage(player);
    const migrated = migrateStage(stage);
    if (migrated !== stage) quest.setStage(player, migrated);
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA_VERSION);
  }

  function hasItem(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function hasAnyItem(player, itemIds, amount = 1) {
    for (const itemId of itemIds) {
      if (player.getInventory().getAmount(itemId) >= amount) return true;
    }
    return false;
  }

  /** In a bank tab. A placeholder (the id at amount 0) is not the item: live's is an object of its own (placeholder_v_shield 24267). */
  function inBank(player, itemId) {
    for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
      if (tab !== Bank.BANK_SEARCH_TAB_INDEX && player.getBank(tab)?.getAmount?.(itemId) > 0) return true;
    }
    return false;
  }

  function hasItemAnywhere(player, itemId) {
    return hasItem(player, itemId) || inBank(player, itemId);
  }

  function hasAnyItemAnywhere(player, itemIds) {
    for (const itemId of itemIds) {
      if (hasItemAnywhere(player, itemId)) return true;
    }
    return false;
  }

  function addItem(player, itemId, amount = 1) {
    player.getInventory().adds(itemId, amount);
  }

  function takeItem(player, itemId, amount = 1) {
    if (!hasItem(player, itemId)) return false;
    player.getInventory().deleteNumber(itemId, amount);
    return true;
  }

  function takeAnyItem(player, itemIds, amount = 1) {
    for (const itemId of itemIds) {
      if (player.getInventory().getAmount(itemId) >= amount) {
        player.getInventory().deleteNumber(itemId, amount);
        return true;
      }
    }
    return false;
  }

  function hasQuestCompleted(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    return (
      hasQuestCompleted(player, QUEST_KEYS.the_fremennik_isles) &&
      hasQuestCompleted(player, QUEST_KEYS.lunar_diplomacy) &&
      hasQuestCompleted(player, QUEST_KEYS.mountain_daughter) &&
      hasQuestCompleted(player, QUEST_KEYS.heroes_quest) &&
      skills.getMaxLevel(Skill.CRAFTING) >= 65 &&
      skills.getMaxLevel(Skill.SLAYER) >= 60 &&
      skills.getMaxLevel(Skill.SMITHING) >= 60 &&
      skills.getMaxLevel(Skill.FISHING) >= 60 &&
      skills.getMaxLevel(Skill.RUNECRAFTING) >= 55
    );
  }

  function hasLetter(player) {
    return hasAnyItem(player, UNSEALED_LETTER_ITEMS);
  }

  function letterRead(player) {
    return player.getAttribute(LETTER_READ_ATTRIBUTE) === true;
  }

  function younglingFound(player) {
    return player.getAttribute(YOUNGLING_FOUND_ATTRIBUTE) === true;
  }

  function younglingKilled(player) {
    return player.getAttribute(YOUNGLING_KILLED_ATTRIBUTE) === true;
  }

  function sandSearched(player) {
    return player.getAttribute(SAND_SEARCHED_ATTRIBUTE) === true;
  }

  function freygerdTold(player) {
    return Number(player.getAttribute(FREYGERD_TOLD_ATTRIBUTE)) || 0;
  }

  function hasFremennikShield(player) {
    return hasAnyItem(player, FREMENNIK_SHIELD_ITEMS);
  }

  /** Bardur's question later: "in their inventory, bank, or any item retrieval service" (Transcript:The Fremennik Exiles). */
  function fremennikShieldKept(player) {
    if (hasAnyItemAnywhere(player, FREMENNIK_SHIELD_ITEMS)) return true;
    const kept = { player, items: [] };
    api.emitCustomEvent("item-retrieval:items", kept);
    return kept.items.some((item) => FREMENNIK_SHIELD_ITEMS.has(item?.itemId) && item.amount > 0);
  }

  function hasGlovesEquipped(player) {
    const gloves = player.getEquipment().get(Equipment.HANDS_SLOT);
    const id = gloves?.getId?.();
    return id === ICE_GLOVES_ITEM || id === SMITHS_GLOVES_I_ITEM;
  }

  function hasGlovesInInventory(player) {
    return hasItem(player, ICE_GLOVES_ITEM) || hasItem(player, SMITHS_GLOVES_I_ITEM);
  }

  function hasFishingRod(player) {
    return hasAnyItem(player, FISHING_ROD_ITEMS);
  }

  function hasPetRock(player) {
    return hasItem(player, PET_ROCK_ITEM);
  }

  function rockGone(player) {
    return player.getAttribute(ROCK_GONE_ATTRIBUTE) === true;
  }

  function rockAttempted(player) {
    return player.getAttribute(ROCK_ATTEMPTED_ATTRIBUTE) === true;
  }

  /**
   * What the client is told of the pet rock: 1 asked Brundt, 2 could not boil it, 3 Peer cleared the
   * memories (rsprox 227/01768 ticks 1740, 3147 and 3209).
   */
  function rockInfo(player) {
    if (peerForgot(player)) return 3;
    if (rockAttempted(player)) return 2;
    return Number(player.getAttribute(ROCK_INFO_ATTRIBUTE)) || 0;
  }

  function peerForgot(player) {
    return player.getAttribute(PEER_FORGOT_ATTRIBUTE) === true;
  }

  function hasPolishingRockAnywhere(player) {
    return hasItemAnywhere(player, POLISHING_ROCK_ITEM);
  }

  function shieldMade(player) {
    return hasAnyItem(player, VS_SHIELD_ITEMS);
  }

  function hasVsShieldInBank(player) {
    for (const itemId of VS_SHIELD_ITEMS) {
      if (inBank(player, itemId)) return true;
    }
    return false;
  }

  function kegCount(player) {
    let count = 0;
    for (const itemId of KEG_ITEMS) count += player.getInventory().getAmount(itemId);
    return count;
  }

  function killPercent(player) {
    return Number(player.getAttribute(BASILISK_KILLS_ATTRIBUTE)) || 0;
  }

  function setKillPercent(player, value) {
    const capped = Math.max(0, Math.min(BASILISK_TARGET + MONSTROUS_POINTS - 1, value | 0));
    player.setAttribute(BASILISK_KILLS_ATTRIBUTE, capped);
    player.getPacketSender().sendVarbit(VARBIT_BASILISK_KILLS, capped);
    return capped;
  }

  function marketStarted(player) {
    return player.getAttribute(MARKET_STARTED_ATTRIBUTE) === true;
  }

  function setMarketStarted(player, value) {
    player.setAttribute(MARKET_STARTED_ATTRIBUTE, value === true);
  }

  function typhorDead(player) {
    return player.getAttribute(TYPHOR_DEAD_ATTRIBUTE) === true;
  }

  function jormungandDead(player) {
    return player.getAttribute(JORMUNGAND_DEAD_ATTRIBUTE) === true;
  }

  function puzzleOpen(player) {
    return player.getAttribute(PUZZLE_OPEN_ATTRIBUTE) === true;
  }

  function resolvedObjectId(event) {
    if (typeof event.definition?.getId === "function") {
      const resolved = api.core.ObjectDefinition.forPlayer(event.objectId, event.player);
      return resolved?.getId?.() ?? event.definition.getId();
    }
    return event.objectId;
  }

  function contentNpcId(event) {
    return event.npc?.getContentId?.(event.player) ?? event.npcId;
  }

  function isExiled(player) {
    const stage = stageOf(player);
    return stage >= STAGE_EXILED && stage < STAGE_MARKET;
  }

  // ==========================================================================
  // Varbit sync
  // ==========================================================================

  function syncVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_YOUNGLING_KILLED, younglingKilled(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_LETTER_READ, letterRead(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_SHIELD_INFO, Number(player.getAttribute(SHIELD_INFO_ATTRIBUTE)) || 0);
    sender.sendVarbit(VARBIT_GLASS_INFO, Number(player.getAttribute(GLASS_INFO_ATTRIBUTE)) || 0);
    sender.sendVarbit(VARBIT_ROCK_INFO, rockInfo(player));
    sender.sendVarbit(VARBIT_SIGIL_INFO, Number(player.getAttribute(SIGIL_INFO_ATTRIBUTE)) || 0);
    sender.sendVarbit(VARBIT_BASILISK_KILLS, killPercent(player));
    sender.sendVarbit(VARBIT_FREYGERD_TOLD, freygerdTold(player));
    sender.sendVarbit(VARBIT_YOUNGLING_FOUND, younglingFound(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_BALLAD, quest.isComplete(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_ROCK_GONE, rockGone(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_SHIELD_GIVEN, player.getAttribute(SHIELD_GIVEN_ATTRIBUTE) === true ? 1 : 0);
  }

  function handleLogin({ player }) {
    migrateSave(player);
    syncVarbits(player);
    syncQuestNpcs(player);
  }

  function handleBootstrap({ player }) {
    syncVarbits(player);
    syncQuestNpcs(player);
  }

  function handleStageChanged(event) {
    if (event?.key !== "the_fremennik_exiles" || !event.player) return;
    syncVarbits(event.player);
    syncQuestNpcs(event.player);
  }

  function handleLogout({ player }) {
    if (SAILING_TO_ISLAND.delete(player)) player.setUntargetable(false);
    Scenes.cancel(player);
    Scenes.closeFade(player);
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
    CELEBRATION_START.delete(player);
    jormungand.end(player);
    TYPHOR_AFTERMATH.delete(player);
    TYPHOR_AFTERMATH_TIMED.delete(player);
    EXILE_SCENE_PLAYERS.delete(player);
    PRISON_ENTRY_STAGED.delete(player);
    TYPHOR_AFTERMATH_STAGED.delete(player);
    // A logout during the prison walk would otherwise save the run setting switched off.
    if (PRISON_WALK_RUN.delete(player)) player.setRunning?.(true);
    const tracked = trackedNpcs.get(player);
    if (tracked) {
      for (const npc of tracked.values()) {
        if (npc?.isRegistered?.()) api.removeNpc(npc);
      }
      trackedNpcs.delete(player);
    }
    if (Scenes.get(player)?.name === MARKET_SCENE_NAME || Scenes.get(player)?.name === EXILE_SCENE_NAME) Scenes.end(player, true);
    marketFights.delete(player);
  }

  // ==========================================================================
  // Spawns
  // ==========================================================================

  function syncTracked(player, key, spawn) {
    const tracked = trackedNpcs.get(player) ?? new Map();
    trackedNpcs.set(player, tracked);
    const existing = tracked.get(key);
    if (!spawn) {
      if (existing?.isRegistered?.()) api.removeNpc(existing);
      if (existing) tracked.delete(key);
      return null;
    }
    if (existing?.isRegistered?.() && existing.getId?.() === spawn.id) return existing;
    if (existing?.isRegistered?.()) api.removeNpc(existing);
    const npc = api.spawnNpc({ ...spawn, owner: player, ownerOnly: true });
    if (npc) tracked.set(key, npc);
    return npc;
  }

  function tracked(player, key) {
    return trackedNpcs.get(player)?.get(key) ?? null;
  }

  function syncQuestNpcs(player) {
    if (!player) return;
    const stage = stageOf(player);
    syncTracked(player, "jarvald", isExiled(player)
      ? { id: JARVALD, ...RELLEKKA_JARVALD_PIER, z: 0, wanderRadius: 0 }
      : null);
    // Askeladden has no world spawn in this repo; the exiled player needs him for a pet rock.
    syncTracked(player, "askeladden", isExiled(player)
      ? { id: ASKELADDEN, x: 2663, y: 3654, z: 0, wanderRadius: 0 }
      : null);
    // Fossegrimen has no world spawn either; the sigil hand-in needs her at the lake.
    syncTracked(player, "fossegrimen", isExiled(player) && stage >= STAGE_COMPONENTS
      ? { id: FOSSEGRIMEN, x: 2626, y: 3598, z: 0, wanderRadius: 0 }
      : null);
    // The captured celebration singer stands in the longhall while the ballad plays.
    syncTracked(player, "ballad-singer", stage >= STAGE_CELEBRATION && stage < STAGE_COMPLETE
      ? { id: BALLAD_SINGER_ID, ...BALLAD_SINGER_TILE, z: 0, wanderRadius: 0 }
      : null);
    if (stage >= STAGE_PRISON && stage < STAGE_JORMUNGAND_DEAD && !typhorDead(player)) {
      ensurePrisonScene(player);
    } else if (stage >= STAGE_PRISON && stage < STAGE_JORMUNGAND_DEAD && typhorDead(player) && !jormungandDead(player)) {
      ensureJormungand(player);
    }
    // Brundt fights beside the player from the prison entry until the talk after the Jormungand (stage 115).
    if (stage < STAGE_PRISON || stage > STAGE_JORMUNGAND_DEAD) syncTracked(player, "brundt", null);
    else if (stage === STAGE_JORMUNGAND_DEAD) {
      // Only an old save (migrateStage) is left here: his talk's last line is handled as the talk opens, so in play the
      // quest is at STAGE_CELEBRATION before the first line shows. The recording's 9279 has no options, so that player
      // could never go on: the Brundt with Talk-to stands on the same tile (ours).
      syncTracked(player, "brundt", { id: BRUNDT_ISLAND_PRISON, ...PRISON_BRUNDT_JORMUNGAND, z: 0, wanderRadius: 0 });
    }
  }

  /** The prison Brundt; one already standing keeps his tile (he walks between the phases). */
  function ensurePrisonBrundt(player, tile) {
    return syncTracked(player, "brundt", { id: PRISON_BRUNDT_ID, ...tile, z: 0, wanderRadius: 0 });
  }

  function ensurePrisonScene(player) {
    syncTracked(player, "bakuna", { id: BAKUNA, ...PRISON_BAKUNA, z: 0, wanderRadius: 0 });
    syncTracked(player, "vritra", { id: VRITRA, ...PRISON_VRITRA, z: 0, wanderRadius: 0 });
    // 9295 is the non-attackable Typhor; 9296 carries the Attack option.
    syncTracked(player, "typhor", { id: TYPHOR_2, ...PRISON_TYPHOR, z: 0, wanderRadius: 0 });
    // The bound Jormungand (9289, no Attack option) stands over his generals until the aftermath
    // rebuilds him as the attackable 9291 (tick 4142; ensureJormungand swaps him in).
    syncTracked(player, "jormungand", { id: THE_JORMUNGAND, ...PRISON_JORMUNGAND, z: 0, wanderRadius: 0, face: 1 });
    ensurePrisonBrundt(player, PRISON_BRUNDT);
  }

  function ensureJormungand(player) {
    // Vritra and Bakuna fall during the cutscene after Typhor (startTyphorAftermath); otherwise they are gone.
    if (!TYPHOR_AFTERMATH.has(player)) {
      syncTracked(player, "bakuna", null);
      syncTracked(player, "vritra", null);
    }
    syncTracked(player, "typhor", null);
    ensurePrisonBrundt(player, PRISON_BRUNDT_JORMUNGAND);
    // 9289 is the non-attackable Jormungand; 9291 carries the Attack option.
    // Retail spawns him facing north (rsprox recording 1768, line 83192: angle 1024; NPC.ts angle 1024 is north).
    // Direction NORTH is id 1; without a face the spawn faces south, 180 degrees off.
    const jorm = syncTracked(player, "jormungand", { id: NpcIdentifiers.THE_JORMUNGAND_3, ...PRISON_JORMUNGAND, z: 0, wanderRadius: 0, face: 1 });
    jormungand.begin(player, jorm);
  }

  function marketFightOf(player) {
    return Scenes.get(player)?.name === MARKET_SCENE_NAME ? marketFights.get(player) ?? null : null;
  }

  /** A foe or ally in the copy; it joins the fight's set, and a huntplayer form comes at the player. */
  function spawnMarketNpc(player, fight, [id, x, y], isFoe) {
    const npc = Scenes.actor(fight.scene, id, [x, y, 0], null, { wanderRadius: 0 });
    if (!npc) return npc;
    marketBattle.enlist(player, fight, npc, isFoe, [x, y]);
    if (isFoe && MARKET_HUNTERS.has(id)) npc.getCombat().attack(player);
    return npc;
  }

  /** The ally who replaces a fallen one, on the recorded tile (tick 3534). */
  function spawnMarketAlly(player, fight, fallen, [x, y]) {
    const npc = Scenes.actor(fight.scene, fallen.getId(), [...MARKET_ALLY_RESPAWN, 0], null, { wanderRadius: 0 });
    marketBattle.enlist(player, fight, npc, false, MARKET_ALLY_RESPAWN);
    return npc;
  }

  function spawnMarketReinforcement(player) {
    const fight = marketFightOf(player);
    if (!fight || fight.done) return;
    spawnMarketNpc(player, fight, MARKET_REINFORCEMENTS[fight.next % MARKET_REINFORCEMENTS.length], true);
    fight.next++;
  }

  /**
   * Brundt's "Basilisks in the market!" starts the fight (the first time with the cutscene, stage 77), and at
   * stage 77/80 enters it again: live fades out, copies Rellekka (ticks 3461-3464) and fades back in.
   */
  function startMarketFight(player, intro = true) {
    if (Scenes.get(player)?.name === MARKET_SCENE_NAME) return;
    setMarketStarted(player, true);
    if (stageOf(player) < STAGE_MARKET_FIGHT) setStage(player, STAGE_MARKET_FIGHT);
    Scenes.fade(player, true);
    if (intro) Scenes.later(player, 2, () => Scenes.controls(player, true, true));
    Scenes.later(player, MARKET_OPEN_TICKS, () => openMarketScene(player, intro));
    Scenes.later(player, MARKET_FADE_IN_TICKS, () => Scenes.fade(player, false));
    Scenes.later(player, MARKET_CLOSE_FADE_TICKS, () => Scenes.closeFade(player));
  }

  function openMarketScene(player, intro) {
    const stage = stageOf(player);
    if (player.isDyingReturn?.() === true || stage < STAGE_MARKET_FIGHT || stage >= STAGE_MARKET_DONE) {
      Scenes.controls(player, false);
      return;
    }
    const fight = {
      scene: null, foes: new Set(), allies: new Set(), spawned: new Map(), hunters: MARKET_HUNTERS,
      next: 0, introDone: !intro, done: false, ended: false, brundt: null,
      finished: () => fight.done,
      reinforce: () => spawnMarketReinforcement(player),
      spawnAlly: (fallen, tile) => spawnMarketAlly(player, fight, fallen, tile),
    };
    const scene = Scenes.open(player, MARKET_SCENE_NAME, MARKET_BOUNDS, {
      multi: true,
      canTeleport: () => null,
      npcAggression: () => null,
      musicTrack: JAWS_OF_THE_BASILISK,
      canAttack: (attacker, target) => marketBattle.canFight(player, fight, attacker, target),
    }, { instance: { sourceChunk: MARKET_SOURCE_CHUNK, size: 13 }, at: MARKET_ENTRY, exit: MARKET_EXIT });
    fight.scene = scene;
    marketFights.set(player, fight);
    Scenes.face(player, MARKET_FACE);
    fight.brundt = Scenes.actor(scene, NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_11, MARKET_BRUNDT_TILE, MARKET_BRUNDT_FACE);
    for (const ally of MARKET_ALLIES) spawnMarketNpc(player, fight, ally, false);
    for (const foe of MARKET_OPENING_FOES) spawnMarketNpc(player, fight, foe, true);
    marketBattle.opened(player, fight);
    if (intro) {
      Scenes.controls(player, true, true);
      Scenes.later(scene, 1, () => Scenes.camera(player, MARKET_CAMERA[0], MARKET_CAMERA[1]));
      Scenes.later(scene, MARKET_INTRO_LIMIT_TICKS, () => endMarketIntro(player));
    } else if (stage === STAGE_MARKET_FIGHT) {
      setStage(player, STAGE_INVASION);
    }
  }

  /** Live ends the cutscene on the stage 77 -> 80 tick: controls and camera come back. */
  function endMarketIntro(player) {
    const fight = marketFightOf(player);
    if (!fight || fight.introDone) return;
    fight.introDone = true;
    if (stageOf(player) === STAGE_MARKET_FIGHT) setStage(player, STAGE_INVASION);
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
  }

  /** A real client player (a stub player's packets cannot carry a scene). */
  function realPlayer(player) {
    return typeof player?.getSession === "function";
  }

  /**
   * The exile report's cutscene (action 3GZ_6N): fade out, restage the longhall in a market copy with
   * Brundt 9265, Agnar 9273 and the onlookers, hold the captured cameras while the talk plays, then
   * fade out and land back on the real tile as the sentence ends (ticks 1585-1635).
   */
  function startExileCutscene(player, event) {
    if (!realPlayer(player) || EXILE_SCENE_PLAYERS.has(player)) return false;
    EXILE_SCENE_PLAYERS.add(player);
    Scenes.fade(player, true);
    event.wait = (resume) => {
      Scenes.later(player, EXILE_LAND_TICKS, () => openExileScene(player));
      Scenes.later(player, EXILE_CAMERA_TICKS, () => {
        if (Scenes.get(player)?.name === EXILE_SCENE_NAME) Scenes.camera(player, EXILE_CAMERA[0], EXILE_CAMERA[1]);
      });
      Scenes.later(player, EXILE_FADE_IN_TICKS, () => Scenes.fade(player, false));
      Scenes.later(player, EXILE_FACE_TICKS, () => faceExileCast(player));
      Scenes.later(player, EXILE_CAMERA_TWO_TICKS, () => cameraExileThree(player));
      Scenes.later(player, EXILE_RESUME_TICKS, resume);
    };
    return true;
  }

  function openExileScene(player) {
    if (player.isDyingReturn?.() === true) return;
    const scene = Scenes.open(player, EXILE_SCENE_NAME, MARKET_BOUNDS, {
      multi: false,
    }, { instance: { sourceChunk: MARKET_SOURCE_CHUNK, size: 13 }, at: EXILE_PLAYER_TILE, exit: EXILE_EXIT });
    Scenes.controls(player, true, true);
    Scenes.face(player, [2659, 3670]);
    const brundt = Scenes.actor(scene, NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_7, [2659, 3670, 0], [2657, 3670]);
    const agnar = Scenes.actor(scene, NpcIdentifiers.AGNAR_2, [2659, 3659, 0], [2659, 3674]);
    for (const [id, x, y] of EXILE_ONLOOKERS) Scenes.actor(scene, id, [x, y, 0], [x, y - 1]);
    scene.brundt = brundt;
    scene.agnar = agnar;
    Scenes.later(scene, 1, () => Scenes.walk(agnar, [2659, 3660, 0]));
    Scenes.later(scene, 6, () => Scenes.walk(agnar, [2659, 3666, 0]));
    Scenes.later(scene, EXILE_BACKSTOP_TICKS, () => endExileCutscene(player));
  }

  /** Tick 1592: the player and Brundt turn south as Agnar comes in; the camera slides west (move only). */
  function faceExileCast(player) {
    const scene = Scenes.get(player);
    if (scene?.name !== EXILE_SCENE_NAME) return;
    Scenes.face(player, [2658, 3669]);
    if (scene.brundt?.isRegistered?.()) Scenes.face(scene.brundt, [2659, 3669]);
    const move = Scenes.tileFor(player, [EXILE_CAMERA_TWO_MOVE[0], EXILE_CAMERA_TWO_MOVE[1], 0]);
    player.getPacketSender().sendCameraMoveTo(move.getX(), move.getY(), EXILE_CAMERA_TWO_MOVE[2], { rate: 9, rate2: 0 });
  }

  /** Tick 1594: the camera swings north of Agnar as he reaches the player. */
  function cameraExileThree(player) {
    if (Scenes.get(player)?.name !== EXILE_SCENE_NAME) return;
    Scenes.camera(player, EXILE_CAMERA_THREE[0], EXILE_CAMERA_THREE[1], { rate: 9, rate2: 0 });
  }

  /**
   * Past "Leave at once...": fade out, drop the staged longhall at the exit tile (2658, 3669), then
   * fade back in with the camera and controls restored (ticks 1632-1635).
   */
  function endExileCutscene(player) {
    if (!Scenes.get(player) || !EXILE_SCENE_PLAYERS.delete(player)) return;
    Scenes.fade(player, true);
    Scenes.later(player, EXILE_END_DELAY_TICKS, () => {
      if (Scenes.get(player)?.name !== EXILE_SCENE_NAME) return;
      Scenes.place(player, EXILE_EXIT);
      Scenes.end(player, false, { release: false });
      Scenes.controls(player, false);
      player.getPacketSender().sendCameraReset();
      Scenes.fade(player, false);
    });
  }

  /** 30 points: stage 85, Brundt calls for the boat and the arrow points at it; the fight stays up until then. */
  function finishMarketFight(player) {
    const fight = marketFightOf(player);
    setStage(player, STAGE_MARKET_DONE);
    if (!fight) return;
    fight.done = true;
    say(fight.brundt, player, `${fremennikNameOf(player)}! Get to the boat. It's time for us to go!`);
    const at = Scenes.tileFor(player, MARKET_BOAT_HINT);
    player.getPacketSender().sendPositionalHint(at, 4, 164, at.getZ());
  }

  function handleSceneEnd(player, scene, logout) {
    if (scene?.name === EXILE_SCENE_NAME) {
      EXILE_SCENE_PLAYERS.delete(player);
      Scenes.closeFade(player);
      return;
    }
    if (scene?.name !== MARKET_SCENE_NAME) return;
    marketFights.delete(player);
    marketBattle.ended(player);
    player.getPacketSender().clearHintArrow();
    Scenes.closeFade(player);
    const stage = stageOf(player);
    if (!logout && stage >= STAGE_MARKET_FIGHT && stage < STAGE_MARKET_DONE && player.isDyingReturn?.() !== true) {
      player.sendMessage("You leave the battle.");
    }
  }

  // ==========================================================================
  // Variant selection (transcript pages this plugin owns)
  // ==========================================================================

  function selectVariant(event) {
    const player = event?.player;
    if (!player) return null;
    const npcId = contentNpcId(event);
    const stage = stageOf(player);

    if (npcId === FREYGERD) return freygerdVariants(player, stage);
    if (npcId === REESO) return reesoVariants(player, stage);
    if (npcId === BARDUR) return bardurVariants(player, stage);
    if (npcId === BABA_YAGA) return babaYagaVariants(player, stage);
    if (npcId === JARVALD || npcId === JARVALD_2 || npcId === JARVALD_3) return jarvaldVariants(player, npcId, stage);
    if (TORFINN_NPC_IDS.has(npcId)) return exileOnly(player, "being-exiled-torfinn-before-dragon-slayer-ii", stage);
    if (THORODIN_NPC_IDS.has(npcId)) return exileOnly(player, "being-exiled-thorodin", stage);
    if (npcId === FALO_THE_BARD) return exileOnly(player, "being-exiled-falo-the-bard", stage);
    if (MARIA_GUNNARS_NPC_IDS.has(npcId)) return exileOnly(player, "being-exiled-maria-gunnars", stage);
    if (MORD_GUNNARS_NPC_IDS.has(npcId)) return exileOnly(player, "being-exiled-mord-gunnars", stage);
    if (HASKELL_NPC_IDS.has(npcId)) return haskellVariant(player, npcId, stage);
    return null;
  }

  function exileOnly(player, variant, stage) {
    return stage >= STAGE_EXILED && stage < STAGE_MARKET ? { page: PAGE, variant } : null;
  }

  function freygerdVariants(player, stage) {
    if (stage < STAGE_STARTED || stage >= STAGE_EXILED) return null;
    if (stage < STAGE_BRIEFED) setStage(player, STAGE_BRIEFED);
    if (stage < STAGE_INVESTIGATING) {
      setStage(player, STAGE_INVESTIGATING);
      return "investigating-the-disturbance-freygerd";
    }
    if (stage < STAGE_REPORTED) {
      if (hasLetter(player)) {
        takeAnyItem(player, UNSEALED_LETTER_ITEMS);
        takeItem(player, VENOM_GLAND_ITEM);
        takeItem(player, FANG_ITEM);
        player.setAttribute(FREYGERD_TOLD_ATTRIBUTE, 1);
        setStage(player, STAGE_REPORTED);
        return "investigating-the-disturbance-after-acquiring-the-unsealed-letter-freygerd";
      }
      return "investigating-the-disturbance-freygerd-again";
    }
    if (freygerdTold(player) >= 2) {
      return "investigating-the-disturbance-after-acquiring-the-unsealed-letter-freygerd-again-freygerd-after-telling-her-about-the-basilisk";
    }
    return "investigating-the-disturbance-after-acquiring-the-unsealed-letter-freygerd-again";
  }

  function reesoVariants(player, stage) {
    if (stage < STAGE_STARTED || stage >= STAGE_EXILED) return null;
    if (stage < STAGE_BRIEFED) setStage(player, STAGE_BRIEFED);
    if (stage < STAGE_INVESTIGATING) {
      setStage(player, STAGE_INVESTIGATING);
      return "investigating-the-disturbance-reeso";
    }
    if (stage >= STAGE_REPORTED) {
      return "investigating-the-disturbance-after-acquiring-the-unsealed-letter-reeso-again";
    }
    if (hasLetter(player)) {
      return "investigating-the-disturbance-after-acquiring-the-unsealed-letter-reeso";
    }
    return "investigating-the-disturbance-reeso-again";
  }

  function bardurVariants(player, stage) {
    // After the quest he apologises for his exile behaviour (Transcript:Bardur, "after-completing-the-fremennik-exiles");
    // without this the generic fallback plays his hostile pre-Trials talk.
    if (stage >= STAGE_COMPLETE) return { page: "Bardur", variant: "after-completing-the-fremennik-exiles" };
    if (stage < STAGE_EXILED || stage >= STAGE_MARKET) return null;
    if (stage < STAGE_COMPONENTS) return "being-exiled-bardur";
    if (player.getAttribute(BARDUR_GOT_ATTRIBUTE) === true) {
      return "making-v-s-shield-fremennik-shield-bardur-after-receiving-a-fremennik-shield-from-him";
    }
    return "making-v-s-shield-fremennik-shield-bardur";
  }

  function babaYagaVariants(player, stage) {
    if (stage < STAGE_COMPONENTS || stage >= STAGE_MARKET) return null;
    const info = Number(player.getAttribute(GLASS_INFO_ATTRIBUTE)) || 0;
    if (info >= 2) return "making-v-s-shield-lunar-glass-baba-yaga-again-after-she-imbues-the-molten-glass";
    if (info >= 1) return "making-v-s-shield-lunar-glass-baba-yaga-again";
    player.setAttribute(GLASS_INFO_ATTRIBUTE, 1);
    return "making-v-s-shield-lunar-glass-baba-yaga";
  }

  function jarvaldVariants(player, npcId, stage) {
    if (stage < STAGE_EXILED || stage >= STAGE_MARKET) return null;
    if (npcId === JARVALD) return "being-exiled-jarvald-rellekka";
    return "being-exiled-jarvald-waterbirth-island";
  }

  function haskellVariant(player, npcId, stage) {
    if (stage < STAGE_BOAT) return null;
    if (npcId === NpcIdentifiers.HASKELL) return "after-the-fremennik-exiles-rellekka";
    if (npcId === NpcIdentifiers.HASKELL_2) return "after-the-fremennik-exiles-rellekka";
    return "after-the-fremennik-exiles-island-of-stone";
  }

  // ==========================================================================
  // Prison scenes
  //
  // startTranscript flattens wiki speakers onto one chathead; the prison scenes
  // swap between Typhor/Bakuna/Vritra and the Jormungand, so play them through
  // NpcDialogues directly with the speaker -> NPC id map.
  // ==========================================================================

  const PRISON_SPEAKERS = new Map([
    ["Typhor", TYPHOR_2],
    ["Bakuna", BAKUNA],
    ["Vritra", VRITRA],
    ["The Jormungand", NpcIdentifiers.THE_JORMUNGAND_3],
    ["Brundt the Chieftain", BRUNDT_ISLAND_PRISON],
  ]);

  function playScene(player, npcId, variant, select = (all) => all) {
    const record = loadTranscripts(api)?.[PAGE];
    const steps = record?.variants?.[variant];
    if (!Array.isArray(steps) || steps.length === 0) return false;
    const definition = NpcDefinition.forId(npcId);
    const event = { player, npc: null, npcId, definition };
    startDialogue(api, event, select(steps), record.branches, {
      player,
      npc: null,
      npcId,
      definition,
      speakerIdByName: PRISON_SPEAKERS,
    });
    return true;
  }

  // ==========================================================================
  // Brundt / Peer / Askeladden / Sailor Talk-to overrides
  //
  // Fremennik Trials' variant selector claims these shared NPCs post-Trials, so the exiles
  // overrides them on the interaction hook and start the transcript themselves.
  // ==========================================================================

  function talksToMyQuest(event) {
    const player = event.player;
    if (!player) return false;
    const npcId = contentNpcId(event);
    const stage = stageOf(player);

    if (BRUNDT_NPC_IDS.has(npcId)) {
      const choice = brundtVariant(player, npcId, stage);
      const variant = typeof choice === "string" ? choice : choice?.variant;
      if (!variant) return false;
      event.handled = true;
      if (variant === "starting-out-brundt-the-chieftain") startMenu.add(player);
      // The prison scene swaps speakers, so give each line its own chathead.
      if (npcId === BRUNDT_ISLAND_PRISON) {
        playScene(player, npcId, variant);
        return true;
      }
      api.emitCustomEvent("npc-dialogue:start", {
        player,
        npc: event.npc,
        npcId,
        variant,
        select: typeof choice === "object" ? choice.select : undefined,
      });
      return true;
    }

    if (npcId === BABA_YAGA) {
      // Lunar Diplomacy's post-quest selector claims her; this specific hook runs
      // before the generic transcript resolver, so the shield hunt gets its menu.
      const variant = babaYagaVariants(player, stage);
      if (!variant) return false;
      event.handled = true;
      api.emitCustomEvent("npc-dialogue:start", { player, npc: event.npc, npcId, variant });
      return true;
    }

    if (PEER_NPC_IDS.has(npcId)) {
      if (!isExiled(player) || stage < STAGE_COMPONENTS) return false;
      if (!rockAttempted(player) || peerForgot(player)) return false;
      event.handled = true;
      api.emitCustomEvent("npc-dialogue:start", {
        player,
        npc: event.npc,
        npcId,
        variant: "making-v-s-shield-polishing-rock-peer-the-seer",
      });
      return true;
    }

    if (ASKELADDEN_NPC_IDS.has(npcId)) {
      if (!isExiled(player)) return false;
      event.handled = true;
      api.emitCustomEvent("npc-dialogue:start", {
        player,
        npc: event.npc,
        npcId,
        variant: "being-exiled-askeladden",
      });
      return true;
    }

    if (SAILOR_NPC_IDS.has(npcId)) {
      if (!isExiled(player)) return false;
      event.handled = true;
      api.emitCustomEvent("npc-dialogue:start", {
        player,
        npc: event.npc,
        npcId,
        variant: npcId === SAILOR_2 ? "being-exiled-sailor-rellekka" : "being-exiled-sailor-miscellania",
      });
      return true;
    }

    if (npcId === FOSSEGRIMEN) {
      if (!isExiled(player) || stage < STAGE_COMPONENTS) return false;
      event.handled = true;
      api.emitCustomEvent("npc-dialogue:start", {
        player,
        npc: event.npc,
        npcId,
        variant: "making-v-s-shield-v-sigil-fossegrimen",
        select: altarTalk,
      });
      return true;
    }

    return false;
  }

  function brundtVariant(player, npcId, stage) {
    if (stage === STAGE_KEGS_DRUNK &&
        (npcId === BRUNDT_SOUTH_EAST || npcId === BRUNDT_LONGHALL)) {
      return { variant: KEG_TAIL_VARIANT, select: () => kegTailSteps() };
    }
    if (npcId === BRUNDT_SOUTH_EAST) {
      if (stage < STAGE_EXILED || stage >= STAGE_MARKET) return null;
      if (stage < STAGE_EXILED_BRIEFED) {
        setStage(player, STAGE_EXILED_BRIEFED);
        return "undoing-the-exilement-brundt";
      }
      if (stage < STAGE_COMPONENTS) {
        return "undoing-the-exilement-brundt-again";
      }
      if (stage < STAGE_SHIELD_GIVEN) {
        if (hasVsShieldInBank(player)) {
          return "making-v-s-shield-making-the-shield-brundt-with-v-s-shield-in-the-bank";
        }
        if (!shieldMade(player)) return "undoing-the-exilement-brundt-again";
        return "making-v-s-shield-making-the-shield-brundt-with-v-s-shield-without-two-kegs-of-beer";
      }
      if (kegCount(player) >= 2) {
        // The with-kegs variant opens and closes on "same as above" jumps into a
        // menu elsewhere on the page (the last one is Fossegrimen's); neither
        // resolves standalone, so drop them and let the beer hand-over play.
        return {
          variant: "making-v-s-shield-making-the-shield-brundt-with-v-s-shield-and-two-kegs-of-beer",
          select: (steps) => [
            ...(Array.isArray(steps) ? steps.filter((step) => step.type !== "jump") : []),
            ...kegTailSteps(),
          ],
        };
      }
      return "making-v-s-shield-making-the-shield-brundt-with-v-s-shield-without-two-kegs-of-beer-bringing-the-kegs-afterwards";
    }
    if (npcId === BRUNDT_ISLAND_DOOR) {
      if (stage < STAGE_ISLAND || stage >= STAGE_PRISON) return null;
      if (stage < STAGE_DOOR_TOLD) {
        setStage(player, STAGE_DOOR_TOLD);
        return "island-of-stone-brundt";
      }
      if (stage < STAGE_DOOR_OPEN) return "island-of-stone-brundt-brundt-again";
      if (stage === STAGE_DOOR_OPEN) {
        return "island-of-stone-brundt-unlocking-the-door";
      }
      return "island-of-stone-brundt-again-after-unlocking-the-door";
    }
    if (npcId === BRUNDT_ISLAND_PRISON) {
      if (stage === STAGE_JORMUNGAND_DEAD) return "island-of-stone-after-killing-the-jormungand";
      if (stage < STAGE_PRISON || stage > STAGE_JORMUNGAND_DEAD) return null;
      return "island-of-stone-brundt-again-after-unlocking-the-door-going-into-jormungand-s-prison";
    }
    // The longhall Brundt.
    if (stage <= 0) {
      // Let Lunar Diplomacy reclaim a lost Seal of Passage before offering this quest.
      if (npcId === BRUNDT_LONGHALL &&
          hasQuestCompleted(player, QUEST_KEYS.lunar_diplomacy) &&
          sealLost(player)) return null;
      if (!meetsRequirements(player)) return null;
      return "starting-out-brundt-the-chieftain";
    }
    if (stage < STAGE_INVESTIGATING) {
      return "starting-out-brundt-the-chieftain-when-talked-to-again-before-going-to-investigate";
    }
    if (stage < STAGE_EXILED) {
      return "investigating-the-disturbance-after-acquiring-the-unsealed-letter-brundt";
    }
    if (stage < STAGE_MARKET) {
      return "being-exiled-brundt";
    }
    if (stage < STAGE_MARKET_DONE) {
      // Also after leaving that talk early (75, 76): only its end starts the fight.
      if (stage < STAGE_MARKET_FIGHT && !marketStarted(player)) {
        return "basilisks-in-the-market-brundt";
      }
      return "basilisks-in-the-market-brundt-again";
    }
    if (stage === STAGE_MARKET_DONE) {
      return "basilisks-in-the-market-brundt-again-after-killing-enough-basilisks";
    }
    if (stage >= STAGE_CELEBRATION && stage < STAGE_COMPLETE) {
      return "longhall-celebration";
    }
    if (stage >= STAGE_COMPLETE) {
      // Yield only when Lunar needs to replace a lost Seal; otherwise keep the
      // Exiles postquest page on Brundt.
      if (hasQuestCompleted(player, QUEST_KEYS.lunar_diplomacy) &&
          sealLost(player)) return null;
      return "standard-dialogue-after-the-fremennik-exiles";
    }
    return null;
  }

  // ==========================================================================
  // Prose condition answers
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId } = event;
    if (!player || !stepId) return null;
    const freeSlot = player.getInventory().getFreeSlots() > 0;
    switch (stepId) {
      // Inventory space (boxes, rockslide, sand pit).
      case "GCFS54":
      case "8Q-E67":
        return !freeSlot;
      case "KGOb__":
      case "c5H4CI":
        return freeSlot;
      // The unsealed letter.
      case "1QUfx_":
        return hasLetter(player);
      case "DYv8e2":
        return !hasLetter(player) && !freeSlot;
      case "1STYgW":
        return !hasLetter(player);
      case "eFLDx5":
        return !letterRead(player);
      case "IRogRM":
        return !hasLetter(player);
      case "C5vRKR":
        return letterRead(player);
      // The Jormungand's glare and binding attack: their lines are Brundt's shouts when the special
      // lands (fremennikexiles/Jormungand.TheFremennikExiles.js picks them from these two sets),
      // never a step of a talk.
      case "C6zHQ6":
      case "DLVETM":
        return false;
      // Fremennik shield.
      case "1dygsA":
        return hasFremennikShield(player);
      case "rNkcIz":
        return !hasFremennikShield(player);
      case "0Ac_mq":
        return fremennikShieldKept(player);
      case "3ppJYa":
        return !fremennikShieldKept(player);
      // Molten glass and molten glass (i).
      case "hia57h":
      case "L9f-vG":
      case "GNSB41":
        return !hasItem(player, MOLTEN_GLASS_ITEM);
      case "ffjoLb":
      case "tEOn3E":
      case "MaVS6z":
        return hasItem(player, MOLTEN_GLASS_ITEM);
      case "wh85o9":
        return !hasItem(player, MOLTEN_GLASS_I_ITEM);
      case "HVD0O6":
        return hasItem(player, MOLTEN_GLASS_I_ITEM) && !hasItem(player, ASTRAL_RUNE_ITEM, 100);
      case "Bsq0Q6":
        return hasItem(player, MOLTEN_GLASS_I_ITEM) && hasItem(player, ASTRAL_RUNE_ITEM, 100);
      case "WsrhhY":
        return hasItem(player, MOLTEN_GLASS_I_ITEM);
      case "rKorlT":
        return !hasItem(player, MOLTEN_GLASS_I_ITEM);
      case "JpJCRQ":
        return hasItemAnywhere(player, LUNAR_GLASS_ITEM);
      // Pet rock and the geyser.
      case "4wwkfk":
      case "upcKPL":
        return !hasPetRock(player);
      case "mZk-yK":
      case "tOBGEa":
        return hasPetRock(player);
      case "pqQg4L":
        return !rockGone(player);
      case "k6qIvx":
        return rockGone(player);
      // Gloves.
      case "G99VCG":
        return !hasGlovesEquipped(player);
      case "cvO2CX":
        return !hasGlovesInInventory(player);
      case "k4hbGi":
        return hasGlovesInInventory(player);
      case "rrj50Q":
        return hasGlovesEquipped(player);
      // Polishing rock.
      case "O4HyUr":
        return hasItem(player, POLISHING_ROCK_ITEM);
      case "gsF60N":
        return inBank(player, POLISHING_ROCK_ITEM);
      // Lunar bars and the V sigil.
      case "Q7HhQQ":
        return player.getInventory().getAmount(LUNAR_BAR_ITEM) < 3;
      case "C4wsVN":
        return player.getInventory().getAmount(LUNAR_BAR_ITEM) >= 3;
      case "zuvNDl":
        return !hasItem(player, V_SIGIL_ITEM);
      case "-DcC04":
        return hasItem(player, V_SIGIL_ITEM);
      // The glassblowing pipe.
      case "wOTBii":
        return !hasItem(player, GLASSBLOWING_PIPE_ITEM);
      case "3gyYTy":
        return hasItem(player, GLASSBLOWING_PIPE_ITEM);
      // Brundt sells a lost V's shield back after the quest (Transcript:Brundt the Chieftain).
      case "HRh1-m":
        return Bank.owns(player, [...VS_SHIELD_ITEMS]);
      case "afK7ic":
        return !Bank.owns(player, [...VS_SHIELD_ITEMS]);
      case "PiQzNz":
        return hasItem(player, COINS_ITEM, VS_SHIELD_PRICE);
      case "KviDgd":
        return !hasItem(player, COINS_ITEM, VS_SHIELD_PRICE);
      default:
        return null;
    }
  }

  // ==========================================================================
  // Transcript action/message handler
  // ==========================================================================

  function finishCelebration(player) {
    if (quest.isComplete(player)) return;
    if (stageOf(player) < STAGE_FINISHING) setStage(player, STAGE_FINISHING);
    quest.complete(player);
    player.getPacketSender().sendCameraReset();
    Scenes.controls(player, false);
  }

  function handleAction(event) {
    const { player } = event;
    if (!player) return;
    switch (event.stepId) {
      case "GlBLqd":
        if (!hasItem(player, VENOM_GLAND_ITEM)) addItem(player, VENOM_GLAND_ITEM);
        return;
      case "VS6v4T":
        if (!hasItem(player, FANG_ITEM)) addItem(player, FANG_ITEM);
        return;
      case "2ifb16":
        findYoungling(player);
        return;
      case "-FwZ36":
      case "7GSRhQ":
        if (!hasLetter(player)) addItem(player, UNSEALED_LETTER_ITEM);
        return;
      case "3GZ_6N":
        if (BRUNDT_NPC_IDS.has(event.npcId) && stageOf(player) < STAGE_EXILED) {
          setStage(player, STAGE_EXILED);
          // The staged longhall plays from here (ticks 1585-1635); a stub player keeps the plain talk.
          startExileCutscene(player, event);
        }
        return;
      case "0vNIwJ":
        buyFremennikShield(player, event);
        return;
      case "mNkzD7":
        if (quest.isComplete(player) && !Bank.owns(player, [...VS_SHIELD_ITEMS])) sellShield(player, event, VS_SHIELD_ITEM, VS_SHIELD_PRICE);
        return;
      case "rVPVWw":
        receiveCharmedShield(player);
        return;
      case "RavOEl":
        if (!hasPetRock(player) && !rockGone(player)) addItem(player, PET_ROCK_ITEM);
        return;
      case "jql-pN":
      case "EmHvKv":
      case "hsbo5w":
        if (takeItem(player, MOLTEN_GLASS_ITEM)) {
          addItem(player, MOLTEN_GLASS_I_ITEM);
          player.setAttribute(GLASS_INFO_ATTRIBUTE, 2);
          player.getPacketSender().sendVarbit(VARBIT_GLASS_INFO, 2);
        }
        return;
      case "ozZK9D":
        if (hasItem(player, ASTRAL_RUNE_ITEM, 100) && takeItem(player, MOLTEN_GLASS_I_ITEM)) {
          player.getInventory().deleteNumber(ASTRAL_RUNE_ITEM, 100);
          addItem(player, LUNAR_GLASS_ITEM);
        }
        return;
      case "E44eQ-":
        if (player.getInventory().getAmount(LUNAR_BAR_ITEM) >= 3) {
          player.getInventory().deleteNumber(LUNAR_BAR_ITEM, 3);
          if (!hasItem(player, V_SIGIL_ITEM)) addItem(player, V_SIGIL_ITEM);
        }
        return;
      case "6KqfTH":
      case "A8Q8So":
        dropPetRock(player);
        return;
      case "YkBPHX":
      case "RhgQ8J":
        collectPolishingRock(player);
        return;
      case "mOTzCI":
        makeShield(player);
        return;
      case "jcMyFM":
        handShieldToBrundt(player);
        return;
      case "CyJ-jx":
        drinkKegs(player);
        return;
      case "mSB9hO":
        // Given once (76), so no room puts it on the ground.
        if (stageOf(player) < 76 && !shieldMade(player)) player.getInventory().forceAdd(player, new Item(VS_SHIELD_ITEM, 1));
        if (stageOf(player) >= STAGE_MARKET && stageOf(player) < STAGE_MARKET_FIGHT) setStage(player, 76);
        return;
      case "M7J2_U":
        if (stageOf(player) >= STAGE_MARKET && stageOf(player) < STAGE_MARKET_FIGHT) startMarketFight(player);
        return;
      case "GciOqM":
        if (Scenes.get(player)?.name === MARKET_SCENE_NAME) Scenes.end(player, false);
        return;
      case "DwWDam":
        // "The Jormungand kills Bakuna in one hit", past "Good, for I have one final use of you...".
        if (player) jormungandDrainsBakuna(player);
        return;
      case "TxYAiw":
        player.getPacketSender().sendVarbit(VARBIT_BALLAD, 1);
        return;
      case "2pgrdA":
        finishCelebration(player);
        return;
      case SECOND_KEG_STEP_ID:
        if (stageOf(player) === STAGE_KEGS_DRUNK) setStage(player, STAGE_MARKET);
        return;
      default:
        return;
    }
  }

  function findYoungling(player) {
    if (tracked(player, "youngling")?.isRegistered?.()) return;
    syncTracked(player, "youngling", {
      id: BASILISK_YOUNGLING,
      x: 2668,
      y: 3706,
      z: 0,
      wanderRadius: 2,
    });
    player.setAttribute(YOUNGLING_FOUND_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_YOUNGLING_FOUND, 1);
  }

  /**
   * Why a shield can't be sold to the player now, or null. Worked out on a copy of the inventory, as paying with
   * the whole stack frees its slot. The no-room wording is ours; no capture shows a full inventory.
   */
  function shieldRefusal(player, shieldId, price) {
    if (!hasItem(player, COINS_ITEM, price)) return `You don't have ${price.toLocaleString("en-US")} coins.`;
    const plan = new Inventory(player).setItems(player.getInventory().getCopiedItems());
    plan.deleted(COINS_ITEM, price, false);
    return plan.getAddableAmount(new Item(shieldId, 1)) < 1
      ? "You don't have enough inventory space."
      : null;
  }

  /** Takes the price and gives the shield, or says why not and ends the talk. */
  function sellShield(player, event, shieldId, price) {
    const refusal = shieldRefusal(player, shieldId, price);
    if (refusal) {
      player.sendMessage(refusal);
      // Ends the transcript, so the seller doesn't go on to a sale that didn't happen.
      event.handled = true;
      event.end = true;
      return false;
    }
    player.getInventory().deleteNumber(COINS_ITEM, price);
    addItem(player, shieldId);
    return true;
  }

  function buyFremennikShield(player, event) {
    if (!sellShield(player, event, FREMENNIK_SHIELD_ITEM, SHIELD_PRICE)) return;
    player.setAttribute(BARDUR_GOT_ATTRIBUTE, true);
    player.setAttribute(SHIELD_INFO_ATTRIBUTE, 1);
    player.getPacketSender().sendVarbit(VARBIT_SHIELD_INFO, 1);
  }

  function receiveCharmedShield(player) {
    const ring = player.getEquipment().get(Equipment.RING_SLOT)?.getId?.();
    if (ring !== RING_OF_CHAROS_A_ITEM && !hasItem(player, RING_OF_CHAROS_A_ITEM)) {
      player.sendMessage("Bardur is not charmed - the Ring of Charos(a) would help.");
      return;
    }
    // He won't give another once this is remembered, so no room puts it on the ground.
    if (!hasFremennikShield(player)) player.getInventory().forceAdd(player, new Item(FREMENNIK_SHIELD_ITEM, 1));
    player.setAttribute(BARDUR_GOT_ATTRIBUTE, true);
    player.setAttribute(SHIELD_INFO_ATTRIBUTE, 1);
    player.getPacketSender().sendVarbit(VARBIT_SHIELD_INFO, 1);
  }

  function dropPetRock(player) {
    if (rockGone(player)) return;
    if (!takeItem(player, PET_ROCK_ITEM)) return;
    player.setAttribute(ROCK_GONE_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_ROCK_GONE, 1);
  }

  function collectPolishingRock(player) {
    if (!hasGlovesEquipped(player)) {
      player.sendMessage("The geyser is too hot to reach into without ice gloves.");
      return;
    }
    if (!hasFishingRod(player)) {
      player.sendMessage("You need a fishing rod to reach into the geyser.");
      return;
    }
    if (rockGone(player)) {
      player.setAttribute(ROCK_GONE_ATTRIBUTE, false);
      player.getPacketSender().sendVarbit(VARBIT_ROCK_GONE, 0);
    }
    if (!hasItem(player, POLISHING_ROCK_ITEM)) addItem(player, POLISHING_ROCK_ITEM);
  }

  function makeShield(player) {
    if (!hasItem(player, GLASSBLOWING_PIPE_ITEM)) {
      player.sendMessage("You need a glassblowing pipe to work the lunar glass.");
      return;
    }
    if (!hasItem(player, FREMENNIK_SHIELD_ITEM) && !hasItem(player, FREMENNIK_SHIELD_2_ITEM)) return;
    if (!takeAnyItem(player, FREMENNIK_SHIELD_ITEMS)) return;
    takeItem(player, LUNAR_GLASS_ITEM);
    takeItem(player, POLISHING_ROCK_ITEM);
    takeItem(player, V_SIGIL_E_ITEM);
    if (!hasItem(player, PET_ROCK_ITEM)) addItem(player, PET_ROCK_ITEM);
    addItem(player, VS_SHIELD_ITEM);
  }

  function handShieldToBrundt(player) {
    takeAnyItem(player, VS_SHIELD_ITEMS);
    player.setAttribute(SHIELD_GIVEN_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_SHIELD_GIVEN, 1);
    setStage(player, STAGE_SHIELD_GIVEN);
  }

  function drinkKegs(player) {
    if (stageOf(player) !== STAGE_KEGS_REQUESTED || kegCount(player) < 2) return;
    let remaining = 2;
    for (const itemId of KEG_ITEMS) {
      const take = Math.min(remaining, player.getInventory().getAmount(itemId));
      if (take > 0) {
        player.getInventory().deleteNumber(itemId, take);
        remaining -= take;
      }
    }
    setStage(player, STAGE_KEGS_DRUNK);
  }

  /** The shipped "bringing the kegs afterwards" branch from its Hey! tail. */
  function kegTailSteps() {
    const record = loadTranscripts(api)?.[PAGE];
    const raw = record?.variants?.[KEG_TAIL_VARIANT] ?? [];
    const start = raw.findIndex((step) => step?.player === "Hey!");
    if (start < 0) return [];
    return raw.slice(start).map((step) =>
      step?.id === SECOND_KEG_STEP_ID
        ? { ...step, type: "message", text: SECOND_KEG_LINE, box: { statement: true } }
        : step
    );
  }

  // ==========================================================================
  // Transcript choice handler
  // ==========================================================================

  function finishShieldQuestions(player) {
    const asked = [SHIELD_INFO_ATTRIBUTE, GLASS_INFO_ATTRIBUTE, ROCK_INFO_ATTRIBUTE, SIGIL_INFO_ATTRIBUTE]
      .every((key) => Number(player.getAttribute(key)) >= 1);
    if (asked && stageOf(player) === STAGE_EXILED_BRIEFED) setStage(player, STAGE_COMPONENTS);
  }

  /**
   * Not carried, worn, in a bank tab (a placeholder for it there counts: Wiki, Lunar Diplomacy), in the player's grave, with
   * Death or kept by an item retrieval service: the Seal of Passage has to be replaced. Lunar Diplomacy answers, so the longhall and the woods agree ("seal-of-passage:owned").
   */
  function sealLost(player) {
    const question = { player, owned: true };
    api.emitCustomEvent("seal-of-passage:owned", question);
    return question.owned === false;
  }

  /**
   * Brundt in the woods has the longhall's seal option while the seal is lost: an exile can't go in to ask him there, and
   * V's shield needs Lunar Isle. With the seal the menu has only his four questions and "Goodbye." (227/01768 t1706).
   * Offering it here is ours; the option and his lines are the longhall's (Transcript:Lunar Diplomacy).
   */
  function sealMenu(notice) {
    const { player, npcId, options } = notice;
    if (npcId !== BRUNDT_SOUTH_EAST || !player || !isExiled(player) || !Array.isArray(options)) return;
    const texts = options.map((option) => option.text);
    if (!texts.includes("Where can I find a Fremennik Shield?") || !texts.includes("Goodbye.") || !sealLost(player)) return;
    notice.options = [{ text: SEAL_OPTION, steps: [] }, ...options];
  }

  /** The longhall's lines for a lost seal, with or without room for another. */
  function sealSteps(player) {
    const menu = loadTranscripts(api)?.["Lunar Diplomacy"]?.variants
      ?.["getting-started-talking-to-brundt-the-chieftain-after-losing-the-seal-of-passage"]?.[0];
    const steps = menu?.options?.find(({ text }) => text === SEAL_OPTION)?.steps ?? [];
    const full = player.getInventory().getFreeSlots() === 0;
    return steps.flatMap((step) => step.type !== "condition" ? [step] : full ? step.steps : []);
  }

  function handleChoice(event) {
    const { player, option } = event;
    if (!player) return;
    const npcId = contentNpcId(event);

    if (npcId === BRUNDT_SOUTH_EAST && option === SEAL_OPTION) {
      event.steps = sealSteps(player);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId)) {
      if (startMenu.has(player)) {
        if (option === "Yes." || option === "No.") {
          startMenu.delete(player);
          if (option === "Yes.") {
            if (!meetsRequirements(player)) {
              player.sendMessage("You don't meet the requirements for this quest.");
              event.end = true;
            } else if (quest.getStage(player) === 0) {
              setStage(player, STAGE_STARTED);
            }
          }
        }
        return;
      }
      if (option === "Where can I find a Fremennik Shield?") {
        player.setAttribute(SHIELD_INFO_ATTRIBUTE, 1);
        player.getPacketSender().sendVarbit(VARBIT_SHIELD_INFO, 1);
        finishShieldQuestions(player);
        return;
      }
      if (option === "Where can I get Lunar Glass?") {
        player.setAttribute(GLASS_INFO_ATTRIBUTE, Math.max(1, Number(player.getAttribute(GLASS_INFO_ATTRIBUTE)) || 0));
        player.getPacketSender().sendVarbit(VARBIT_GLASS_INFO, Number(player.getAttribute(GLASS_INFO_ATTRIBUTE)) || 1);
        finishShieldQuestions(player);
        return;
      }
      if (option === "How do I make the Polishing Rock?") {
        player.setAttribute(ROCK_INFO_ATTRIBUTE, Math.max(1, Number(player.getAttribute(ROCK_INFO_ATTRIBUTE)) || 0));
        player.getPacketSender().sendVarbit(VARBIT_ROCK_INFO, rockInfo(player));
        finishShieldQuestions(player);
        return;
      }
      if (option === "How do I make V's Sigil?") {
        player.setAttribute(SIGIL_INFO_ATTRIBUTE, 1);
        player.getPacketSender().sendVarbit(VARBIT_SIGIL_INFO, 1);
        finishShieldQuestions(player);
        return;
      }
      return;
    }

    if (npcId === FREYGERD) {
      if (option === "Terrify her with all the details.") {
        player.setAttribute(FREYGERD_TOLD_ATTRIBUTE, 2);
        player.getPacketSender().sendVarbit(VARBIT_FREYGERD_TOLD, 2);
        return;
      }
      if (option === "Spare her the truth.") {
        player.setAttribute(FREYGERD_TOLD_ATTRIBUTE, Math.max(1, freygerdTold(player)));
        player.getPacketSender().sendVarbit(VARBIT_FREYGERD_TOLD, freygerdTold(player));
        return;
      }
    }

    if ((npcId === JARVALD || npcId === JARVALD_2 || npcId === JARVALD_3)) {
      if (npcId === JARVALD && option === "Please Jarvald, it's really important!") {
        ferry(event, "waterbirth", WATERBIRTH_LANDING);
        return;
      }
      if (npcId !== JARVALD && option === "Yes please.") {
        ferry(event, "waterbirth-back", RELLEKKA_JARVALD_PIER);
        return;
      }
    }

    if (SAILOR_NPC_IDS.has(npcId)) {
      if (npcId === SAILOR_2 && option === "Please, I must get to Miscellania.") {
        ferry(event, "miscellania", new Location(2581, 3847, 0));
        return;
      }
      if (npcId === SAILOR && option === "Let's go!") {
        ferry(event, "miscellania-back", RELLEKKA_JARVALD_PIER);
        return;
      }
    }

    if (HASKELL_NPC_IDS.has(npcId) && option === "Yes please.") {
      event.end = true;
      const action = () => (npcId === NpcIdentifiers.HASKELL_3 ? player.moveTo(RELLEKKA_PORT) : sailToIsland(player));
      const request = { player, npc: event.npc, startedOn: event.startedOn, action, handled: undefined };
      api.emitCustomEvent("ferries:beside", request);
      if (request.handled === undefined) action();
      return;
    }
  }

  // ==========================================================================
  // Transcript line handler
  // ==========================================================================

  /** The Fremennik name from The Fremennik Trials (its "fremennik-trials:name" event), else the display name. */
  function fremennikNameOf(player) {
    const request = { player, name: null };
    api.emitCustomEvent("fremennik-trials:name", request);
    return request.name ?? player.getDisplayName?.() ?? "";
  }

  function handleLine(event) {
    const { player, npcId } = event;
    if (!player || typeof event.text !== "string") return;
    const text = event.text;
    if (!DIALOGUE_NPC_IDS.has(npcId) && !EXILES.playingVariant(event) && !EXILES.isTownsperson(npcId)) return;
    if (EXILES.playingVariant(event)) event.speakerName = event.definition?.getName?.() ?? event.speakerName;

    if (text.includes("[Fremennik name]")) {
      event.text = text.split("[Fremennik name]").join(fremennikNameOf(player));
    }
    const gendered = [
      ["[He/She]", "He", "She"],
      ["[he/she]", "he", "she"],
      ["[him/her]", "him", "her"],
      ["[his/her]", "his", "her"],
    ];
    if (event.text.includes("[")) {
      const male = player.getAppearance?.()?.isMale?.() !== false;
      for (const [token, maleText, femaleText] of gendered) {
        if (event.text.includes(token)) {
          event.text = event.text.split(token).join(male ? maleText : femaleText);
        }
      }
    }

    if (npcId === FOSSEGRIMEN && text.startsWith("There you go! Go forth mighty warrior.")) {
      if (takeItem(player, V_SIGIL_ITEM)) {
        addItem(player, V_SIGIL_E_ITEM);
        player.setAttribute(SIGIL_INFO_ATTRIBUTE, 2);
        player.getPacketSender().sendVarbit(VARBIT_SIGIL_INFO, 2);
      }
      return;
    }
    // The prison tracks start three ticks after their lines (ticks 4160, 4248).
    if (text.startsWith("With me ") && text.endsWith("Let's kill these foul beasts!")) {
      Scenes.later(player, PRISON_TRACK_TICKS, () => playSong(player, FIGHT_OF_THE_BASILISK));
    }
    if (text.startsWith("You will not defeat us this day!")) {
      Scenes.later(player, PRISON_TRACK_TICKS, () => playSong(player, REIGN_OF_THE_BASILISK));
    }

    if (text.startsWith("You're right... I'll talk to Peer the Seer.")) {
      player.setAttribute(ROCK_ATTEMPTED_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_ROCK_INFO, rockInfo(player));
      return;
    }

    if (PEER_NPC_IDS.has(npcId) && text.startsWith("Thank you, Seer!")) {
      player.setAttribute(PEER_FORGOT_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_ROCK_INFO, rockInfo(player));
      return;
    }

    if (npcId === BRUNDT_SOUTH_EAST && text.startsWith("Then you had better take a replacement")) {
      if (isExiled(player) && sealLost(player) && player.getInventory().getFreeSlots() > 0) addItem(player, ItemIdentifiers.SEAL_OF_PASSAGE);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && text.includes("Freygerd and Reeso run the sandpit")) {
      if (stageOf(player) < STAGE_BRIEFED) setStage(player, STAGE_BRIEFED);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && stageOf(player) === STAGE_REPORTED && text.startsWith("Dalkar, I'm glad")) {
      setStage(player, STAGE_REPORT_ACK);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && stageOf(player) === STAGE_REPORT_ACK && text.startsWith("Exactly. Now the Moon Clan")) {
      setStage(player, STAGE_REPORT_EXPLAINED);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && stageOf(player) === STAGE_EXILED && text.startsWith("Keep in mind, now that you've been exiled")) {
      setStage(player, STAGE_EXILED_BRIEFED);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && stageOf(player) === STAGE_EXILED_BRIEFED && text.startsWith("Then you have the Polishing Rock")) {
      setStage(player, STAGE_COMPONENTS);
      return;
    }

    // The warrior's cry is the cutscene's start (first time) or the way back into the fight (stage 77/80).
    if (BRUNDT_NPC_IDS.has(npcId) && text.startsWith("Basilisks in the market!")) {
      const stage = stageOf(player);
      if (stage >= STAGE_MARKET && stage < STAGE_MARKET_DONE) {
        event.after = () => startMarketFight(player, stage < STAGE_MARKET_FIGHT);
        event.pauseTicks = MARKET_ENTRY_PAUSE_TICKS;
      }
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && text.startsWith("Kill them all!") && event.step?.presentation !== "overhead") {
      event.after = () => endMarketIntro(player);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && stageOf(player) === STAGE_MARKET && text.startsWith("Good to see you")) {
      setStage(player, 75);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && text.startsWith("Return to me with two beers")) {
      if (stageOf(player) >= STAGE_SHIELD_GIVEN && stageOf(player) < STAGE_KEGS_REQUESTED) {
        setStage(player, STAGE_KEGS_REQUESTED);
      }
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && text.startsWith("The chieftain quickly drinks the second keg")) {
      if (stageOf(player) < STAGE_MARKET) setStage(player, STAGE_MARKET);
      return;
    }

    if (BRUNDT_NPC_IDS.has(npcId) && text.startsWith("Leave at once. Do not attempt")) {
      if (stageOf(player) < STAGE_EXILED) setStage(player, STAGE_EXILED);
      if (Scenes.get(player)?.name === EXILE_SCENE_NAME) event.after = () => endExileCutscene(player);
      return;
    }

    // Agnar's first line arrives held, with no continue, while he runs in (ticks 1591-1601).
    if (text === "Chieftain Brundt!" && Scenes.get(player)?.name === EXILE_SCENE_NAME && !EXILE_AGNAR_HELD.has(player)) {
      EXILE_AGNAR_HELD.add(player);
      event.holdTicks = EXILE_AGNAR_HOLD_TICKS;
      return;
    }

    // The prison entry ends on Brundt's charge (tick 4157): controls and camera come back as the
    // stage turns to 100 and Typhor becomes attackable.
    if (text.startsWith("With me ") && text.includes("Let's kill these foul beasts!")) {
      if (PRISON_ENTRY_STAGED.has(player)) event.after = () => releasePrisonEntry(player);
      return;
    }

    // The aftermath ends on the Jormungand's challenge (tick 4245): the fight phase takes over.
    if (text.startsWith("You will not defeat us this day!")) {
      if (TYPHOR_AFTERMATH_STAGED.has(player)) event.after = () => releaseTyphorAftermath(player);
      return;
    }

    // RoyalTrouble's line handler substitutes "[Fremennik name]" before this runs.
    if (BRUNDT_NPC_IDS.has(npcId) && text.includes("Get to the boat")) {
      if (stageOf(player) === STAGE_MARKET_DONE) setStage(player, STAGE_BOAT);
      return;
    }

    if (npcId === BRUNDT_ISLAND_PRISON && stageOf(player) >= STAGE_JORMUNGAND_DEAD && text.startsWith("You worry too much")) {
      handleJormungandFinish(player);
      return;
    }

    // The celebration ends on the player's "Uh oh..." line, spoken with Brundt's
    // npc id (the transcript's Olaf lines belong to the cutscene).
    if (stageOf(player) >= STAGE_CELEBRATION && text.startsWith("T'was on a haughty winter")) {
      startCelebrationScene(player);
      return;
    }

    if (stageOf(player) >= STAGE_CELEBRATION && text.startsWith("Uh oh")) {
      if (stageOf(player) < STAGE_FINISHING) setStage(player, STAGE_FINISHING);
      // The wiki transcript puts its final completion action after an explicit
      // `end`, which the dialogue chain closes before reaching. Run the canonical
      // completion once the player continues past this final line instead.
      event.after = () => finishCelebration(player);
      return;
    }
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function handleObjectInteraction(event) {
    const { player } = event;
    if (!player) return;
    const objectId = resolvedObjectId(event);
    const rawId = event.objectId;

    if (SAND_PIT_IDS.has(objectId) || rawId === SAND_PIT_PARENT) {
      event.handled = true;
      searchSandPit(player);
      return;
    }
    if (ROCKSLIDE_IDS.has(objectId) || rawId === ROCKSLIDE_PARENT) {
      event.handled = true;
      searchRockslide(player);
      return;
    }
    if (BOXES_IDS.has(objectId) || rawId === BOXES_PARENT) {
      event.handled = true;
      searchBoxes(player);
      return;
    }
    if (SMALL_GEYSER_IDS.has(objectId) || rawId === SMALL_GEYSER_PARENT) {
      event.handled = true;
      inspectSmallGeyser(player);
      return;
    }
    if (LARGE_GEYSER_IDS.has(objectId) || rawId === LARGE_GEYSER_PARENT) {
      event.handled = true;
      inspectLargeGeyser(player);
      return;
    }
    if (FREMENNIK_BOAT_IDS.has(objectId) || rawId === FREMENNIK_BOAT_PARENT) {
      event.handled = true;
      travelFremennikBoat(player, objectId);
      return;
    }
    if (CAVE_IDS.has(objectId) || rawId === CAVE_PARENT) {
      if (enterIslandCave(player)) event.handled = true;
      return;
    }
    // The Waterbirth cave entrances (8929/8930) deliberately fall through to
    // LocTeleports, which plays their captured landings inside the real dungeon.
    // Craft-rune on the Astral Altar enchants the imbued glass (rsprox 227/01768: a plain first click,
    // nothing used on it). Someone short of astral runes can still bind the essence they carry.
    if (objectId === ASTRAL_ALTAR && String(event.option ?? "").toLowerCase() === "craft-rune"
      && hasItem(player, MOLTEN_GLASS_I_ITEM)
      && stageOf(player) >= STAGE_COMPONENTS && stageOf(player) < STAGE_MARKET
      && (hasItem(player, ASTRAL_RUNE_ITEM, 100) || ![ItemIdentifiers.PURE_ESSENCE, ItemIdentifiers.DAEYALT_ESSENCE].some((id) => hasItem(player, id)))) {
      event.handled = true;
      startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-lunar-glass-enchanting-the-molten-glass-i");
      return;
    }
    if (objectId === STRANGE_ALTAR || rawId === STRANGE_ALTAR) {
      if (summonFossegrimen(player)) event.handled = true;
    }
  }

  function inInvestigationStage(player) {
    const stage = stageOf(player);
    return stage >= STAGE_STARTED && stage < STAGE_EXILED;
  }

  function searchSandPit(player) {
    if (!inInvestigationStage(player)) return;
    if (younglingKilled(player) && !sandSearched(player)) {
      player.setAttribute(SAND_SEARCHED_ATTRIBUTE, true);
      startTranscript(api, player, FREYGERD, PAGE, "investigating-the-disturbance-searching-outside-the-house-sand-pit-after-killing-the-basilisk-youngling");
      return;
    }
    if (younglingKilled(player)) {
      startTranscript(api, player, FREYGERD, PAGE, "investigating-the-disturbance-searching-outside-the-house-sand-pit-search-the-sandpit-again-after-killing-the-basilisk-youngling");
      return;
    }
    startTranscript(api, player, FREYGERD, PAGE, "investigating-the-disturbance-searching-outside-the-house-sand-pit");
  }

  function searchRockslide(player) {
    if (!inInvestigationStage(player)) return;
    const variant = hasItem(player, FANG_ITEM)
      ? "investigating-the-disturbance-searching-outside-the-house-rockslide-inspecting-the-fang"
      : "investigating-the-disturbance-searching-outside-the-house-rockslide";
    startTranscript(api, player, FREYGERD, PAGE, variant);
  }

  function searchBoxes(player) {
    if (!inInvestigationStage(player)) return;
    const variant = hasItem(player, VENOM_GLAND_ITEM)
      ? "investigating-the-disturbance-searching-outside-the-house-box-inspecting-the-gland"
      : "investigating-the-disturbance-searching-outside-the-house-box";
    startTranscript(api, player, FREYGERD, PAGE, variant);
  }

  function inspectSmallGeyser(player) {
    const stage = stageOf(player);
    if (stage < STAGE_COMPONENTS || stage >= STAGE_MARKET) return;
    startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-small-geyser");
  }

  function inspectLargeGeyser(player) {
    const stage = stageOf(player);
    if (stage < STAGE_COMPONENTS || stage >= STAGE_MARKET) return;
    if (hasPolishingRockAnywhere(player)) {
      startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-inspecting-either-geyser-with-a-polishing-rock-in-the-player-s-inventory-or-bank");
      return;
    }
    if (rockGone(player)) {
      if (hasFishingRod(player)) {
        startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-large-geyser-after-the-player-has-forgotten-their-memories-with-their-pet-rock-with-a-fishing-rod");
      } else if (hasPetRock(player)) {
        startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-large-geyser-after-the-player-has-forgotten-their-memories-with-their-pet-rock-without-a-fishing-rod-inspecting-again-with-another-pet-rock");
      } else {
        startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-large-geyser-after-the-player-has-forgotten-their-memories-with-their-pet-rock-without-a-fishing-rod-inspecting-again");
      }
      return;
    }
    if (!hasPetRock(player)) {
      startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-large-geyser");
      return;
    }
    if (!peerForgot(player)) {
      if (!rockAttempted(player)) {
        startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-large-geyser");
      } else {
        startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-large-geyser-when-tried-again");
      }
      return;
    }
    if (hasFishingRod(player)) {
      startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-large-geyser-after-the-player-has-forgotten-their-memories-with-their-pet-rock-with-a-fishing-rod");
      return;
    }
    startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-polishing-rock-large-geyser-after-the-player-has-forgotten-their-memories-with-their-pet-rock-without-a-fishing-rod");
  }

  function travelFremennikBoat(player, objectId) {
    const stage = stageOf(player);
    if (stage < STAGE_BOAT) return;
    if (objectId === ObjectIdentifiers.FREMENNIK_BOAT_8) {
      player.moveTo(RELLEKKA_PORT);
      return;
    }
    if (stage < STAGE_ISLAND) setStage(player, STAGE_ISLAND);
    sailToIsland(player);
  }

  /**
   * Haskell's third option: "Island of Stone" on the Rellekka Haskell (haskell_travel 9271, recorded
   * as opnpc3 in rsprox_transcripts/227/01862.txt tick 9626 and 227/01770.txt, followed by the same
   * fade trip as the boat), "Rellekka" on the island one, the same moves as his "Yes please.".
   */
  function travelWithHaskell(event) {
    const player = event.player;
    if (!player) return false;
    const npcId = contentNpcId(event);
    if (!HASKELL_NPC_IDS.has(npcId) || stageOf(player) < STAGE_BOAT) return false;
    if (npcId === NpcIdentifiers.HASKELL_3) {
      player.moveTo(RELLEKKA_PORT);
    } else {
      sailToIsland(player);
    }
    return true;
  }

  /**
   * The fade to the Island of Stone. No camera shake: none of the six recorded arrivals
   * (rsprox_transcripts/227/01768.txt tick 3702, 227/01862.txt, 227/910302.txt, 227/910380.txt,
   * 227/910418.txt, 227/910597.txt) sends one. The 1/0/10/25 shake once copied here is Baba Yaga's
   * house (01768 tick 2622), which BabaYagasHouse.plugin.js plays.
   */
  function sailToIsland(player) {
    if (SAILING_TO_ISLAND.has(player)) return;
    SAILING_TO_ISLAND.add(player);
    const busy = CacheDefinitions.getVarbitId("busy");
    // Held and untargetable for the trip, as the ferries' fade trips (Voyages.Ferries.js hold()).
    player.getMovementQueue().reset().setBlockMovement(true);
    player.setUntargetable(true);
    if (busy != null) player.getPacketSender().sendVarbit(busy, 1);
    Scenes.fade(player, true);
    // A death already under way (a hit or poison from before the click) keeps the player at the dock:
    // the death drops there and its own respawn moves them, so the trip neither lands nor releases them.
    const dying = () => player.isDyingReturn?.() === true;
    Scenes.later(player, ISLAND_TRAVEL_TICKS, () => {
      if (dying()) return;
      // Out of the market copy first, keeping the held controls for the rest of the trip.
      if (Scenes.get(player)) Scenes.end(player, false, { release: false });
      player.sendMessage(ISLAND_ARRIVAL_MESSAGE);
      player.moveTo(ISLAND_LANDING);
      player.setPositionToFace(ISLAND_LANDING_FACING);
    });
    Scenes.later(player, ISLAND_FADE_IN_TICKS, () => {
      SAILING_TO_ISLAND.delete(player);
      if (busy != null) player.getPacketSender().sendVarbit(busy, 0);
      // The screen comes back either way; a dying player stays held by the death.
      Scenes.fade(player, false);
      if (dying()) return;
      player.getMovementQueue().setBlockMovement(false);
      player.setUntargetable(false);
    });
    Scenes.later(player, ISLAND_CLOSE_FADE_TICKS, () => Scenes.closeFade(player));
  }

  /** Whether the player is in the prison during the quest: its map square, stages Typhor and the Jormungand. */
  function fightingInPrison(player) {
    const stage = stageOf(player);
    const at = player.getLocation();
    return stage >= STAGE_PRISON && stage < STAGE_JORMUNGAND_DEAD && at.getZ() === PRISON_LANDING.getZ()
      && at.getX() >> 6 === PRISON_LANDING.getX() >> 6 && at.getY() >> 6 === PRISON_LANDING.getY() >> 6;
  }

  /**
   * The cave on the Island of Stone, during the quest. Once the Jormungand is dead the click is LocTeleports': the
   * prison stays open (Wiki, Jormungand's Prison), and at STAGE_JORMUNGAND_DEAD Brundt waits inside to be talked to.
   */
  function enterIslandCave(player) {
    if (retrieval.warn(player)) return true;
    const stage = stageOf(player);
    if (stage >= STAGE_JORMUNGAND_DEAD) return false;
    if (stage < STAGE_ISLAND) return true;
    if (!puzzleOpen(player) && stage < STAGE_DOOR_OPEN) {
      startDoorPuzzle(player);
      return true;
    }
    enterPrison(player);
    return true;
  }

  /** Whether the player still stands in the prison's map square (the landing square, walk included). */
  function inPrisonSquare(player) {
    const at = player.getLocation?.();
    return !!at && at.getZ() === PRISON_LANDING.getZ()
      && (at.getX() >> 6) === (PRISON_LANDING.getX() >> 6) && (at.getY() >> 6) === (PRISON_LANDING.getY() >> 6);
  }

  /** Whether the player is alive for a prison-entry step: not dying, and no death task running. */
  function prisonEntryAlive(player) {
    return player.isDyingReturn?.() !== true && player.isFinishingDeath?.() !== true
      && !(player.getHitpoints?.() <= 0);
  }

  /**
   * Cancels the staged prison entry: the fade overlay closes, the camera resets and the held
   * controls come back, so a player who died or teleported away is left where they woke or
   * landed, held by nothing of the entry.
   */
  function cancelPrisonEntry(player) {
    if (!PRISON_ENTRY_STAGED.delete(player)) return false;
    if (PRISON_WALK_RUN.delete(player)) player.setRunning?.(true);
    Scenes.closeFade(player);
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
    return true;
  }

  /**
   * Whether a delayed staged-entry step may still run: the scene's record is still there, the
   * player is alive, and they are where the step expects them — on the tile the cave was clicked
   * from before the landing (`from`), or in the prison after it. A step that finds otherwise
   * cancels the entry (releasing fade, camera and controls) instead of running.
   */
  function prisonEntryStepOk(player, from = null) {
    let ok = PRISON_ENTRY_STAGED.has(player) && prisonEntryAlive(player);
    if (ok && from) {
      const at = player.getLocation?.();
      ok = !at || (at.getX() === from.getX() && at.getY() === from.getY() && at.getZ() === from.getZ());
    } else if (ok) {
      ok = inPrisonSquare(player);
    }
    if (!ok) cancelPrisonEntry(player);
    return ok;
  }

  function enterPrison(player) {
    if (stageOf(player) < STAGE_PRISON) setStage(player, STAGE_PRISON);
    TYPHOR_AFTERMATH.delete(player);
    // The staged entry (ticks 4139-4145): fade out on the click, cutscene controls two ticks on,
    // landing on the third. A logout inside the fade leaves the player outside the cave at stage
    // 100, and entering again restages it.
    const staged = realPlayer(player) && !typhorDead(player) && !PRISON_ENTRY_STAGED.has(player);
    if (staged) {
      PRISON_ENTRY_STAGED.add(player);
      Scenes.fade(player, true);
      const from = player.getLocation?.()?.clone?.() ?? player.getLocation?.() ?? null;
      Scenes.later(player, PRISON_ENTRY_CONTROLS_TICKS, () => {
        if (prisonEntryStepOk(player, from)) Scenes.controls(player, true, true);
      });
      Scenes.later(player, PRISON_ENTRY_FADE_TICKS, () => {
        if (prisonEntryStepOk(player, from)) landInPrison(player, staged);
      });
    } else {
      Scenes.later(player, 0, () => landInPrison(player, staged));
    }
  }

  function landInPrison(player, staged) {
    player.moveTo(PRISON_LANDING);
    player.setPositionToFace(PRISON_LANDING_FACING);
    let brundt = null;
    if (!typhorDead(player)) {
      ensurePrisonScene(player);
      // Brundt comes in with the player and walks down beside them (PRISON_LANDING notes).
      brundt = tracked(player, "brundt");
      brundt?.moveTo?.(PRISON_BRUNDT_LANDING);
    } else if (!jormungandDead(player)) {
      ensureJormungand(player);
    }
    if (staged) {
      player.getPacketSender().sendSong(PRISON_ENTRY_MUSIC);
      Scenes.later(player, PRISON_ENTRY_CAMERA_TICKS, () => {
        if (prisonEntryStepOk(player)) Scenes.camera(player, PRISON_ENTRY_CAMERA[0], PRISON_ENTRY_CAMERA[1]);
      });
      Scenes.later(player, PRISON_ENTRY_WALK_TICKS, () => {
        if (!prisonEntryStepOk(player)) return;
        Scenes.fade(player, false);
        const sender = player.getPacketSender();
        sender.sendCameraLookAt(PRISON_ENTRY_LOOK[0], PRISON_ENTRY_LOOK[1], PRISON_ENTRY_LOOK[2], { rate: 1, rate2: 0 });
      });
      Scenes.later(player, PRISON_ENTRY_BACKSTOP_TICKS, () => releasePrisonEntry(player));
    }
    // The recorded walk is one tile a tick, so the player walks rather than runs, as the scene sets it.
    const wasRunning = player.isRunningReturn?.() === true;
    Scenes.later(player, PRISON_ENTRY_WALK_TICKS, () => {
      if (staged ? !prisonEntryStepOk(player) : (!prisonEntryAlive(player) || !inPrisonSquare(player))) return;
      if (wasRunning) PRISON_WALK_RUN.add(player);
      player.setRunning?.(false);
      player.getMovementQueue().reset();
      // The scene's own walk runs under the cutscene hold, as live's does (ticks 4145-4152).
      if (staged) player.getMovementQueue().setBlockMovement(false);
      Scenes.walk(player, PRISON_WALK_TO);
      if (brundt?.isRegistered?.()) Scenes.walk(brundt, [PRISON_BRUNDT.getX(), PRISON_BRUNDT.getY(), 0]);
    });
    Scenes.later(player, PRISON_ENTRY_SCENE_TICKS, () => {
      if (staged ? !prisonEntryStepOk(player) : (!prisonEntryAlive(player) || !inPrisonSquare(player))) return;
      if (PRISON_WALK_RUN.delete(player)) player.setRunning?.(true);
      if (staged) player.getMovementQueue().setBlockMovement(true);
      playScene(player, BRUNDT_ISLAND_PRISON, "island-of-stone-brundt-again-after-unlocking-the-door-going-into-jormungand-s-prison");
    });
  }

  /** The entry cutscene's end (tick 4163): camera and controls back, Typhor's Attack option with them. */
  function releasePrisonEntry(player) {
    if (!PRISON_ENTRY_STAGED.delete(player)) return;
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
  }

  /**
   * The aftermath rebuild (ticks 4196-4201): fade out as Typhor falls, reopen high over the cast,
   * then retarget at the bound Jormungand. Released by the Jormungand's last line or his first hit.
   */
  function stageTyphorAftermath(player) {
    if (!realPlayer(player) || TYPHOR_AFTERMATH_STAGED.has(player)) return;
    TYPHOR_AFTERMATH_STAGED.add(player);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      if (!TYPHOR_AFTERMATH_STAGED.has(player)) return;
      if (!fightingInPrison(player)) { releaseTyphorAftermath(player); return; }
      Scenes.controls(player, true, true);
      Scenes.camera(player, TYPHOR_AFTERMATH_CAMERA[0], TYPHOR_AFTERMATH_CAMERA[1]);
    });
    Scenes.later(player, 3, () => {
      if (!TYPHOR_AFTERMATH_STAGED.has(player)) return;
      if (!fightingInPrison(player)) { releaseTyphorAftermath(player); return; }
      Scenes.fade(player, false);
    });
    Scenes.later(player, 14, () => {
      if (!TYPHOR_AFTERMATH_STAGED.has(player)) return;
      if (!fightingInPrison(player)) { releaseTyphorAftermath(player); return; }
      const sender = player.getPacketSender();
      sender.sendCameraLookAt(TYPHOR_AFTERMATH_LOOK[0], TYPHOR_AFTERMATH_LOOK[1], TYPHOR_AFTERMATH_LOOK[2], { rate: 1, rate2: 0 });
    });
    Scenes.later(player, 400, () => releaseTyphorAftermath(player));
  }

  function releaseTyphorAftermath(player) {
    if (!TYPHOR_AFTERMATH_STAGED.delete(player)) return;
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
    Scenes.closeFade(player);
  }

  // ==========================================================================
  // Waterbirth dungeon: door-supports
  //
  // The supports are shared world NPCs: another player benefits from knocked-down
  // supports. They use the engine's canonical NPC death/respawn path (25 ticks).
  // The pressure-pad gates are plugins/areas/WaterbirthPressureDoors.plugin.js, for every player.
  // ==========================================================================

  function runeThrownaxeEquipped(player) {
    const weapon = player.getEquipment?.().get?.(Equipment.WEAPON_SLOT)?.getId?.();
    return weapon === ItemIdentifiers.RUNE_THROWNAXE || weapon === ItemIdentifiers.RUNE_THROWNAXE_2;
  }

  function isWaterbirthSupportDestroy(event) {
    const { player, npc } = event;
    if (!player || !npc) return false;
    if (!isExiled(player)) return false;
    const stage = stageOf(player);
    if (stage < STAGE_COMPONENTS || stage >= STAGE_MARKET) return false;
    const npcId = npc.getContentId?.(player) ?? event.npcId;
    if (npcId !== WATERBIRTH_SUPPORT_MIDDLE) return false;
    if (npc.getOwner?.() && npc.getOwner() !== player) return false;
    const action = event.definition?.getActions?.()?.[event.clickType - 1];
    if (String(action ?? "").toLowerCase() !== "destroy") return false;
    if (!runeThrownaxeEquipped(player) || player.getSpecialPercentage() < 10) return false;
    if (player.getLocation().getY() === WATERBIRTH_SUPPORT_TILE.getY()) return false;
    return player.getLocation().isWithinDistance(npc.getLocation(), WATERBIRTH_SUPPORT_RANGE);
  }

  /** Handler-side death step: remove the actual cache-map central doors and restore
   *  their original type/face with the support respawn. The door restore uses the cache
   *  support respawn (25 ticks); no recorded primary door timer exists, so this is an
   *  inference. */
  function openWaterbirthCentralDoors() {
    const removed = [];
    for (const tile of WATERBIRTH_CENTRAL_DOOR_TILES) {
      const object = MapObjects.get(WATERBIRTH_CENTRAL_DOOR_ID, tile, null)
        ?? (ObjectManager.objectsAt?.(tile) ?? []).find((entry) => entry.getId?.() === WATERBIRTH_CENTRAL_DOOR_ID);
      if (!object) continue;
      removed.push({ tile, type: object.getType(), face: object.getFace() });
      ObjectManager.deregister(object, true);
    }
    TaskManager.cancelTasks("waterbirth-central-doors");
    const task = new Task(WATERBIRTH_SUPPORT_RESPAWN_TICKS, "waterbirth-central-doors");
    task.execute = () => {
      task.stop();
      for (const { tile, type, face } of removed) {
        const present = MapObjects.get(WATERBIRTH_CENTRAL_DOOR_ID, tile, null)
          ?? (ObjectManager.objectsAt?.(tile) ?? []).find((entry) => entry.getId?.() === WATERBIRTH_CENTRAL_DOOR_ID);
        if (!present) ObjectManager.register(new GameObject(WATERBIRTH_CENTRAL_DOOR_ID, tile, type, face, null), true);
      }
    };
    TaskManager.submit(task);
  }

  function destroyWaterbirthSupport(event) {
    const { player } = event;
    if (!isWaterbirthSupportDestroy(event)) return;
    player.decrementSpecialPercentage(10);
    const nearby = World.getNpcsNear?.(WATERBIRTH_SUPPORT_TILE, 8, null) ?? [];
    for (const support of nearby) {
      const id = support?.getContentId?.(player) ?? support?.getId?.();
      if (WATERBIRTH_SUPPORT_IDS.has(id) && support?.isRegistered?.()) support.setHitpoints?.(0);
    }
    openWaterbirthCentralDoors();
    player.sendMessage("The rune thrownaxe bounces between the door-supports, knocking them all down.");
    event.handled = true;
  }

  /**
   * Wiki Exiles route: from the north/south path, use the Rune thrownaxe special on the
   * west/middle support (2253), not the door directly opposite. Real cache collision blocks
   * the ordinary projectile line, so this scoped route asks core for the quest-local ranged
   * clip exception; it must not perform the attack itself.
   */
  function routeWaterbirthSupport(event) {
    if (!isWaterbirthSupportDestroy(event)) return;
    event.range = WATERBIRTH_SUPPORT_RANGE;
    event.ignoreProjectileClip = true;
  }

  function summonFossegrimen(player) {
    if (!bringsSigil(player)) return false;
    startTranscript(api, player, FOSSEGRIMEN, PAGE, "making-v-s-shield-v-sigil-fossegrimen", altarTalk);
    return true;
  }

  function bringsSigil(player) {
    return isExiled(player) && stageOf(player) >= STAGE_COMPONENTS
      && (hasItem(player, V_SIGIL_ITEM) || hasItem(player, V_SIGIL_E_ITEM));
  }

  /** The altar's lyre charging uses the Fossegrimen this quest keeps there, and leaves Summon to it for the sigil. */
  function answerFossegrimenAtAltar(request) {
    const npc = tracked(request.player, "fossegrimen");
    if (npc?.isRegistered?.()) request.npc = npc;
    request.busy = bringsSigil(request.player);
  }

  // ==========================================================================
  // Door combination puzzle (cache interface 622, buttons 8/15/21/27 + 33)
  // ==========================================================================

  function startDoorPuzzle(player) {
    if (!puzzleSolution(player)) newPuzzle(player);
    if (!puzzleRunes(player).length) player.setAttribute(PUZZLE_GUESS_ATTRIBUTE, "0,0,0,0");
    // rsprox_transcripts/227/01768.txt: the lock opens with no chat line.
    sendLockInterface(player);
  }

  function newPuzzle(player) {
    const solution = [];
    for (let i = 0; i < PUZZLE_SLOTS; i++) solution.push(Math.floor(Math.random() * RUNE_NAMES.length));
    player.setAttribute(PUZZLE_SOLUTION_ATTRIBUTE, solution.join(","));
    player.setAttribute(PUZZLE_ATTEMPTS_ATTRIBUTE, 0);
    player.setAttribute(PUZZLE_GUESS_ATTRIBUTE, EMPTY_GUESS);
  }

  function puzzleSolution(player) {
    const raw = String(player.getAttribute(PUZZLE_SOLUTION_ATTRIBUTE) ?? "");
    const parts = raw.split(",").map((value) => Number(value));
    return parts.length === PUZZLE_SLOTS && parts.every((value) => Number.isInteger(value)) ? parts : null;
  }

  function puzzleRunes(player) {
    const parts = String(player.getAttribute(PUZZLE_GUESS_ATTRIBUTE) ?? "")
      .split(",").map((value) => Number(value));
    return parts.length === PUZZLE_SLOTS && parts.every((value) => Number.isInteger(value) && value >= EMPTY_SLOT && value < RUNE_NAMES.length)
      ? parts : [EMPTY_SLOT, EMPTY_SLOT, EMPTY_SLOT, EMPTY_SLOT];
  }

  function sendLockState(player) {
    const sender = player.getPacketSender();
    puzzleRunes(player).forEach((rune, slot) => sender.sendVarbit(LOCK_VARBIT_FIRST_SLOT + slot, rune + 1));
    const attempts = Number(player.getAttribute(PUZZLE_ATTEMPTS_ATTRIBUTE)) || 0;
    sender.sendVarbit(LOCK_VARBIT_ATTEMPTS, Math.max(0, Math.min(PUZZLE_MAX_ATTEMPTS, attempts)));
    // rsprox_transcripts/227/01768.txt [3940]: the board reopened after the reset also clears the hints (hint1 1 -> 0).
    if (attempts <= 0) {
      for (let slot = 0; slot < PUZZLE_SLOTS; slot++) sender.sendVarbit(LOCK_VARBIT_FEEDBACK_FIRST + slot, 0);
    }
  }

  /** Opens interface 622 with the saved slots and attempt count. */
  function sendLockInterface(player) {
    sendLockState(player);
    player.getPacketSender().sendSubInterface(LOCK_TARGET_UID, LOCK_GROUP, 0);
  }

  function cycleLockRune(player, slot, backwards) {
    const runes = puzzleRunes(player);
    const states = RUNE_NAMES.length + 1;
    runes[slot] = (runes[slot] + 1 + (backwards ? -1 : 1) + states) % states - 1;
    player.setAttribute(PUZZLE_GUESS_ATTRIBUTE, runes.join(","));
    player.getPacketSender().sendVarbit(LOCK_VARBIT_FIRST_SLOT + slot, runes[slot] + 1);
  }

  function handleLockButton(event) {
    const { player } = event;
    if (!player) return;
    if (event.buttonId === LOCK_CLOSE_BUTTON) {
      player.getPacketSender().closeInterface(LOCK_GROUP);
      return;
    }
    if (event.buttonId === LOCK_GO_BUTTON) {
      submitLockGuess(player);
      return;
    }
    const child = event.buttonId & 0xffff;
    const slot = LOCK_SLOT_BUTTONS.indexOf(child);
    if (slot !== -1) cycleLockRune(player, slot, event.action === 2);
  }

  /** The four checks, sorted: a green (2) per exact rune, a red (1) per right rune in the wrong slot, then none. */
  function lockHints(guess, solution, matches) {
    const remaining = solution.filter((_, slot) => !matches[slot]);
    let wrongSlot = 0;
    guess.forEach((rune, slot) => {
      if (matches[slot]) return;
      const at = remaining.indexOf(rune);
      if (at === -1) return;
      remaining.splice(at, 1);
      wrongSlot++;
    });
    const correct = matches.filter(Boolean).length;
    return Array.from({ length: PUZZLE_SLOTS }, (_, i) =>
      i < correct ? LOCK_HINT_CORRECT : i < correct + wrongSlot ? LOCK_HINT_WRONG_SLOT : 0);
  }

  function submitLockGuess(player) {
    const solution = puzzleSolution(player);
    if (!solution) return;
    const guess = puzzleRunes(player);
    // rsprox_transcripts/227/01768.txt: a submit with an empty slot is refused, with no attempt used.
    if (guess.includes(EMPTY_SLOT)) {
      player.sendMessage("You haven't filled in all of the slots yet.");
      return;
    }
    const matches = guess.map((rune, slot) => rune === solution[slot]);
    if (matches.every(Boolean)) {
      player.setAttribute(PUZZLE_OPEN_ATTRIBUTE, true);
      setStage(player, STAGE_DOOR_OPEN);
      player.getPacketSender().closeInterface(LOCK_GROUP);
      // rsprox_transcripts/227/01768.txt tick 4135: the solve closes the lock into "That's the door unlocked." and
      // Brundt's "Good work..." (the Wiki's unlocking-the-door lines), with no chat message.
      startTranscript(api, player, BRUNDT_ISLAND_DOOR, PAGE, "island-of-stone-brundt-unlocking-the-door");
      return;
    }
    const attempts = (Number(player.getAttribute(PUZZLE_ATTEMPTS_ATTRIBUTE)) || 0) + 1;
    // rsprox_transcripts/227/01768.txt: the ninth failure says this and only closes the lock; the board clears when it
    // is next opened. Wiki (The Fremennik Exiles): the puzzle "will reset and the solution will change".
    if (attempts > PUZZLE_MAX_ATTEMPTS) {
      newPuzzle(player);
      player.getPacketSender().closeInterface(LOCK_GROUP);
      player.sendMessage("You fail to open the doors and the lock resets.");
      return;
    }
    player.setAttribute(PUZZLE_ATTEMPTS_ATTRIBUTE, attempts);
    // Recorded (rsprox_transcripts/227/01768.txt): the hints say how many runes are right, not which: the checks go
    // to random slots, the attempt count follows (the interface copies that row), then the checks are sorted,
    // green first. A solved lock sends none.
    const hints = lockHints(guess, solution, matches);
    const shuffled = hints.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const sender = player.getPacketSender();
    shuffled.forEach((value, slot) => sender.sendVarbit(LOCK_VARBIT_FEEDBACK_FIRST + slot, value));
    sender.sendVarbit(LOCK_VARBIT_ATTEMPTS, attempts);
    hints.forEach((value, slot) => sender.sendVarbit(LOCK_VARBIT_FEEDBACK_FIRST + slot, value));
  }

  // ==========================================================================
  // Item interactions
  // ==========================================================================

  function readLetter(player) {
    if (!letterRead(player)) {
      player.setAttribute(LETTER_READ_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_LETTER_READ, 1);
    }
  }

  function interactPetRock(event) {
    const { player } = event;
    if (!isExiled(player)) return false;
    startTranscript(api, player, ASKELADDEN, PAGE, "being-exiled-pet-rock");
    return true;
  }

  function handleItemOnObject(event) {
    const { player, itemId } = event;
    if (!player) return;
    const objectId = resolvedObjectId(event);

    if (itemId === PET_ROCK_ITEM && (LARGE_GEYSER_IDS.has(objectId) || event.objectId === LARGE_GEYSER_PARENT)) {
      event.handled = true;
      inspectLargeGeyser(player);
      return;
    }
    if (itemId === MOLTEN_GLASS_I_ITEM && objectId === ASTRAL_ALTAR) {
      if (stageOf(player) < STAGE_COMPONENTS || stageOf(player) >= STAGE_MARKET) return;
      event.handled = true;
      startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-lunar-glass-enchanting-the-molten-glass-i");
      return;
    }
    if (itemId === LUNAR_BAR_ITEM && isAnvil(event)) {
      if (stageOf(player) < STAGE_COMPONENTS || stageOf(player) >= STAGE_MARKET) return;
      event.handled = true;
      if (!hasItem(player, HAMMER_ITEM)) {
        player.sendMessage("You need a hammer to work the lunar bars.");
        return;
      }
      startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-v-sigil-anvil");
      return;
    }
  }

  function handleItemOnItem(event) {
    const { player } = event;
    if (!player) return;
    const pair = new Set([event.usedItemId, event.usedWithItemId]);
    // Any two of the four parts will do: rsprox 227/01768 tick 3282 uses the sigil on the polishing rock.
    const part = (id) => id === LUNAR_GLASS_ITEM || id === POLISHING_ROCK_ITEM || id === V_SIGIL_E_ITEM
      || id === V_SIGIL_ITEM || [...FREMENNIK_SHIELD_ITEMS].includes(id);
    if (pair.size !== 2 || ![...pair].every(part)) return;
    if (![...FREMENNIK_SHIELD_ITEMS].some((id) => hasItem(player, id))) return;
    event.handled = true;
    if (!hasItem(player, GLASSBLOWING_PIPE_ITEM)) {
      player.sendMessage("You need a glassblowing pipe to work the lunar glass.");
      return;
    }
    if (!hasItem(player, LUNAR_GLASS_ITEM) || !hasItem(player, POLISHING_ROCK_ITEM)) {
      player.sendMessage("You need the lunar glass and the polishing rock as well.");
      return;
    }
    if (!hasItem(player, V_SIGIL_E_ITEM)) {
      player.sendMessage("The V sigil must be enchanted first.");
      return;
    }
    startTranscript(api, player, BABA_YAGA, PAGE, "making-v-s-shield-making-the-shield-using-the-items-on-each-other");
  }

  // ==========================================================================
  // NPC deaths
  // ==========================================================================

  function handleJormungandHit({ npc, hit }) {
    const player = hit?.getAttacker?.();
    if (!player?.isPlayer?.()) return;
    const npcId = npc?.getContentId?.(player) ?? npc?.getId?.();
    if (!JORMUNGAND_NPC_IDS.has(npcId)) return;
    if (stageOf(player) === STAGE_TYPHOR_DEAD) {
      // A fight begun before the cutscene finished: Vritra and Bakuna are gone by then (startTyphorAftermath).
      TYPHOR_AFTERMATH.delete(player);
      releaseTyphorAftermath(player);
      setStage(player, STAGE_JORMUNGAND_PHASE);
    }
    jormungand.begin(player, tracked(player, "jormungand"));
  }

  /**
   * rsprox_transcripts/227/01768.txt, the cutscene after Typhor (stage 105 on tick 4196, lines 81944-83120): Vritra
   * plays basilisk_knight_death (8501) on tick 4206 and goes on 4211; Brundt walks two tiles south on 4212-4213. The
   * continue past "Good, for I have one final use of you..." (tick 4231) has the Jormungand cast jormungand_magic (8511)
   * at Bakuna, who plays 8501 on 4234 and goes on 4239, as Brundt walks on to (2453, 10380) (4239-4241).
   */
  const VRITRA_FALLS_TICKS = 10;
  const VRITRA_GONE_TICKS = 15;
  const BRUNDT_STEPS_TICKS = 16;
  const BAKUNA_FALLS_TICKS = 3;
  const BAKUNA_GONE_TICKS = 8;
  const BASILISK_KNIGHT_DEATH_ANIM = 8501;
  const JORMUNGAND_MAGIC_ANIM = 8511;
  const BRUNDT_AFTERMATH_STEP = [2453, 10383, 0];

  function animate(npc, id) {
    if (npc?.isRegistered?.()) npc.performAnimation(new api.core.Animation(id));
  }

  function startTyphorAftermath(player) {
    if (TYPHOR_AFTERMATH_TIMED.has(player)) return;
    TYPHOR_AFTERMATH_TIMED.add(player);
    Scenes.later(player, VRITRA_FALLS_TICKS, () => animate(tracked(player, "vritra"), BASILISK_KNIGHT_DEATH_ANIM));
    Scenes.later(player, VRITRA_GONE_TICKS, () => syncTracked(player, "vritra", null));
    Scenes.later(player, BRUNDT_STEPS_TICKS, () => {
      const brundt = tracked(player, "brundt");
      if (brundt?.isRegistered?.()) Scenes.walk(brundt, BRUNDT_AFTERMATH_STEP);
    });
  }

  /**
   * The recording counts the cutscene from Typhor's death animation (tick 4196), which plays before the death hook
   * (NPCDeathTask: the death follows the animation by the NPC's death ticks), so its timers start here. It is also
   * where the market battle hears of its own dead: the death hook fires only for a player's kill, and the allies
   * and basilisks kill each other.
   */
  function handleNpcDeathAnimation({ npc, npcId }) {
    const player = npc?.getOwner?.();
    if (!player?.isPlayer?.()) return;
    if (marketBattle.died(player, npc)) return;
    if (stageOf(player) < STAGE_PRISON) return;
    if (JORMUNGAND_NPC_IDS.has(npcId) && tracked(player, "jormungand") === npc) {
      // Tick 4378 (lines 74997-75008): his death animation stops the specials; silence and the
      // "Jormungand defeated" jingle, and the fight's track queued back the next tick.
      jormungand.end(player);
      player.getPacketSender().sendSong?.(SILENCE_TRACK, SONG_NO_FADES);
      player.getPacketSender().sendJingle(JORMUNGAND_DEFEATED_JINGLE);
      Scenes.later(player, 1, () => player.getPacketSender().sendSong?.(REIGN_OF_THE_BASILISK, SONG_NO_FADES));
      return;
    }
    if (!TYPHOR_NPC_IDS.has(npcId) || tracked(player, "typhor") !== npc) return;
    TYPHOR_AFTERMATH.add(player);
    startTyphorAftermath(player);
  }

  function jormungandDrainsBakuna(player) {
    animate(tracked(player, "jormungand"), JORMUNGAND_MAGIC_ANIM);
    Scenes.later(player, BAKUNA_FALLS_TICKS, () => animate(tracked(player, "bakuna"), BASILISK_KNIGHT_DEATH_ANIM));
    Scenes.later(player, BAKUNA_GONE_TICKS, () => {
      TYPHOR_AFTERMATH.delete(player);
      syncTracked(player, "bakuna", null);
      syncTracked(player, "vritra", null);
      const brundt = tracked(player, "brundt");
      if (brundt?.isRegistered?.()) Scenes.walk(brundt, [PRISON_BRUNDT_JORMUNGAND.getX(), PRISON_BRUNDT_JORMUNGAND.getY(), 0]);
    });
  }

  function handleNpcDeath(event) {
    const player = event?.killer?.isPlayer?.() ? event.killer : null;
    if (!player) return;
    const npcId = event.npcId;

    if (npcId === BASILISK_YOUNGLING) {
      if (!inInvestigationStage(player)) return;
      player.setAttribute(YOUNGLING_KILLED_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_YOUNGLING_KILLED, 1);
      // The youngling's drop table already always drops the unsealed letter.
      syncTracked(player, "youngling", null);
      return;
    }

    if (MARKET_BASILISK_IDS.has(npcId) || MARKET_MONSTROUS_IDS.has(npcId)) {
      const stage = stageOf(player);
      if (stage < STAGE_MARKET || stage >= STAGE_MARKET_DONE) return;
      const points = MARKET_MONSTROUS_IDS.has(npcId) ? MONSTROUS_POINTS : BASILISK_POINTS;
      const total = setKillPercent(player, killPercent(player) + points);
      player.sendMessage(`You have defeated ${Math.min(100, Math.floor((total * 100) / BASILISK_TARGET))}% of the basilisks.`);
      if (total >= BASILISK_TARGET) {
        finishMarketFight(player);
      }
      return;
    }

    if (TYPHOR_NPC_IDS.has(npcId)) {
      if (stageOf(player) < STAGE_PRISON) return;
      TYPHOR_AFTERMATH.add(player);
      player.setAttribute(TYPHOR_DEAD_ATTRIBUTE, true);
      setStage(player, STAGE_TYPHOR_DEAD);
      ensureJormungand(player);
      stageTyphorAftermath(player);
      playScene(player, THE_JORMUNGAND, "island-of-stone-the-jormungand");
      startTyphorAftermath(player); // no-op when his death animation already started it
      TYPHOR_AFTERMATH_TIMED.delete(player);
      return;
    }

    if (JORMUNGAND_NPC_IDS.has(npcId)) {
      if (stageOf(player) < STAGE_PRISON) return;
      jormungand.end(player);
      player.setAttribute(JORMUNGAND_DEAD_ATTRIBUTE, true);
      syncTracked(player, "jormungand", null);
      setStage(player, STAGE_JORMUNGAND_DEAD);
      startTranscript(api, player, BRUNDT_ISLAND_PRISON, PAGE, "island-of-stone-after-killing-the-jormungand");
      return;
    }
  }

  function handleJormungandFinish(player) {
    setStage(player, STAGE_CELEBRATION);
    player.moveTo(LONGHALL_LANDING);
    playSong(player, BALLAD_OF_THE_BASILISK, SONG_NO_FADES);
  }

  /** Captured 73799-73878: frame the longhall while Olaf sings the ballad. */
  function startCelebrationScene(player) {
    if (CELEBRATION_START.has(player)) return;
    CELEBRATION_START.add(player);
    tracked(player, "ballad-singer")?.forceChat?.("T'was on a haughty winter,");
    Scenes.camera(player, CELEBRATION_CAMERA[0], CELEBRATION_CAMERA[1], { rate: 0, rate2: 100 });
    Scenes.later(player, 3, () => Scenes.camera(player, CELEBRATION_CAMERA_TWO[0], CELEBRATION_CAMERA_TWO[1], { rate: 1, rate2: 50 }));
    Scenes.later(player, 18, () => player.getPacketSender().sendCameraReset());
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, handle) {
    const stage = handle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I investigated the disturbance, was exiled and remade V's Shield.</str>",
        "<str>I fought beside Brundt at the market and on the Island of Stone,</str>",
        "<str>where I defeated Typhor and the Jormungand.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_CELEBRATION) {
      return [
        "<str>The Jormungand is defeated and the End of Things averted.</str>",
        "I should celebrate with <col=800000>Brundt</col> in the Rellekka longhall.",
      ];
    }
    if (stage >= STAGE_JORMUNGAND_DEAD) {
      return [
        "<str>The Jormungand has been defeated in his prison.</str>",
        "I should speak to <col=800000>Brundt</col> and return to Rellekka.",
      ];
    }
    if (stage >= STAGE_TYPHOR_DEAD) {
      return [
        "<str>Typhor has fallen. The Jormungand is loose in his prison.</str>",
        "Defeat <col=800000>the Jormungand</col>.",
      ];
    }
    if (stage >= STAGE_PRISON) {
      return [
        "<str>I entered Jormungand's Prison with Brundt.</str>",
        "Defeat <col=800000>Typhor</col> and then <col=800000>the Jormungand</col>.",
      ];
    }
    if (stage >= STAGE_DOOR_OPEN) {
      return [
        "<str>I solved the door's combination lock.</str>",
        "Enter the <col=800000>cave</col> and stop the basilisks.",
      ];
    }
    if (stage >= STAGE_ISLAND) {
      return [
        "<str>I reached the Island of Stone with Brundt.</str>",
        "Solve the <col=800000>combination lock</col> on the cave door.",
      ];
    }
    if (stage >= STAGE_INVASION && stage < STAGE_BOAT) {
      return [
        "<str>Basilisks are attacking Rellekka's market.</str>",
        "Fight beside <col=800000>Brundt</col> until the invasion is broken.",
      ];
    }
    if (stage >= STAGE_BOAT) {
      return [
        "<str>The basilisk invasion is broken; the council trusts me again.</str>",
        "Board the <col=800000>Fremennik boat</col> at the Rellekka dock and sail",
        "to the Island of Stone.",
      ];
    }
    if (stage === STAGE_MARKET_DONE) {
      return [
        "<str>I survived the basilisk invasion of the market.</str>",
        "Speak to <col=800000>Brundt</col> in the longhall.",
      ];
    }
    if (stage >= STAGE_MARKET) {
      return [
        "<str>The basilisks are invading Rellekka's market.</str>",
        "Wield <col=800000>V's shield</col> and fight beside Brundt until the",
        "invasion is broken.",
      ];
    }
    if (stage >= STAGE_SHIELD_GIVEN) {
      return [
        "<str>Brundt has V's Shield; he needs two kegs of beer for courage.</str>",
        "Bring him two <col=800000>kegs of beer</col>.",
      ];
    }
    if (stage >= STAGE_SHIELD_MADE) {
      return [
        "<str>I remade V's Shield from its four components.</str>",
        "Give it to <col=800000>Brundt</col> south-east of Rellekka.",
      ];
    }
    if (stage >= STAGE_COMPONENTS) {
      return [
        "<str>I must remake V's Shield to win back the council's trust.</str>",
        "Gather a <col=800000>Fremennik shield</col> (Bardur, Waterbirth Dungeon),",
        "<col=800000>lunar glass</col> (Baba Yaga, astral altar), a",
        "<col=800000>polishing rock</col> (Peer the Seer, Mountain Camp geyser)",
        "and an enchanted <col=800000>V sigil</col> (anvil, Fossegrimen).",
      ];
    }
    if (stage >= STAGE_EXILED) {
      return [
        "<str>I have been exiled from the Fremennik Province.</str>",
        "Meet <col=800000>Brundt</col> south-east of Rellekka.",
      ];
    }
    if (stage >= STAGE_REPORTED) {
      return [
        "<str>Freygerd sent the evidence ahead to Brundt.</str>",
        "Report to the <col=800000>Chieftain</col> in the longhall.",
      ];
    }
    if (stage >= STAGE_INVESTIGATING) {
      if (younglingKilled(player)) {
        return [
          "<str>I killed the basilisk youngling and found its letter.</str>",
          "Read the <col=800000>unsealed letter</col>, then take the evidence to",
          "<col=800000>Freygerd</col>.",
        ];
      }
      return [
        "<str>Something was seen outside Freygerd and Reeso's house.</str>",
        "Search the <col=800000>boxes</col>, the <col=800000>rockslide</col> and the",
        "<col=800000>sand pit</col> for clues.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>Brundt asked me to look into a disturbance by the sand pit.</str>",
        "Speak to <col=800000>Freygerd</col> north of Rellekka.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Brundt the Chieftain</col>",
      "in the Rellekka longhall.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SLAYER, 50000);
    skills.addExperiences(Skill.CRAFTING, 50000);
    skills.addExperiences(Skill.RUNECRAFTING, 30000);
    // One worn is still the player's: live gives a wearer no second (227/01768 t4431-4478).
    if (!Bank.owns(player, [...VS_SHIELD_ITEMS])) {
      player.getInventory().forceAdd(player, new Item(VS_SHIELD_ITEM, 1));
    }
    player.getPacketSender().sendVarbit(VARBIT_BALLAD, 1);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(LETTER_READ_ATTRIBUTE);
  api.persistAttribute(FREYGERD_TOLD_ATTRIBUTE);
  api.persistAttribute(YOUNGLING_FOUND_ATTRIBUTE);
  api.persistAttribute(YOUNGLING_KILLED_ATTRIBUTE);
  api.persistAttribute(SAND_SEARCHED_ATTRIBUTE);
  api.persistAttribute(SHIELD_INFO_ATTRIBUTE);
  api.persistAttribute(GLASS_INFO_ATTRIBUTE);
  api.persistAttribute(ROCK_INFO_ATTRIBUTE);
  api.persistAttribute(SIGIL_INFO_ATTRIBUTE);
  api.persistAttribute(BARDUR_GOT_ATTRIBUTE);
  api.persistAttribute(ROCK_ATTEMPTED_ATTRIBUTE);
  api.persistAttribute(PEER_FORGOT_ATTRIBUTE);
  api.persistAttribute(ROCK_GONE_ATTRIBUTE);
  api.persistAttribute(SHIELD_GIVEN_ATTRIBUTE);
  api.persistAttribute(BASILISK_KILLS_ATTRIBUTE);
  api.persistAttribute(MARKET_STARTED_ATTRIBUTE);
  api.persistAttribute(TYPHOR_DEAD_ATTRIBUTE);
  api.persistAttribute(JORMUNGAND_DEAD_ATTRIBUTE);
  api.persistAttribute(PUZZLE_OPEN_ATTRIBUTE);
  api.persistAttribute(PUZZLE_SOLUTION_ATTRIBUTE);
  api.persistAttribute(PUZZLE_ATTEMPTS_ATTRIBUTE);
  api.persistAttribute(PUZZLE_GUESS_ATTRIBUTE);
  api.persistAttribute(SCHEMA_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    combatNpcIds: () => [BASILISK_YOUNGLING, NpcIdentifiers.BASILISK, NpcIdentifiers.MONSTROUS_BASILISK_2, NpcIdentifiers.THE_JORMUNGAND_3],
    key: "the_fremennik_exiles",
    name: "The Fremennik Exiles",
    varpId: VARP_FREMENNIK_EXILES,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.SLAYER.getIndex(), amount: 50000, label: "Slayer" },
      { skillId: Skill.CRAFTING.getIndex(), amount: 50000, label: "Crafting" },
      { skillId: Skill.RUNECRAFTING.getIndex(), amount: 30000, label: "Runecraft" },
    ],
    scrollItemId: VS_SHIELD_ITEM,
    rewardItemLabel: "V's Shield", // rsprox 227/1768 tick 4431 (leagues-v): XP, then only the shield
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcInteraction("Brundt the Chieftain", { "Talk-to": talksToMyQuest, Collect: (event) => retrieval.collect(event) });
  api.onNpcInteraction("Baba Yaga", { "Talk-to": talksToMyQuest });
  api.onNpcInteraction("Peer the Seer", { "Talk-to": talksToMyQuest });
  api.onNpcInteraction("Askeladden", { "Talk-to": talksToMyQuest });
  api.onNpcInteraction("Sailor", { "Talk-to": talksToMyQuest });
  api.onCustomEvent("fossegrimen:at-altar", answerFossegrimenAtAltar);
  api.onNpcInteraction("Fossegrimen", { "Talk-to": talksToMyQuest });
  api.onNpcInteraction("Haskell", { "Island of Stone": travelWithHaskell, Rellekka: travelWithHaskell });
  api.onNpcInteraction("Door-support", { Destroy: destroyWaterbirthSupport });
  api.onNpcRoute(routeWaterbirthSupport);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", sealMenu);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  // The exile report, prison entry and Typhor aftermath go on only from their lines, so no
  // click may close one mid-scene. A death drops every staging record, as the logouts do, and
  // for the prison entry lets go of the fade, camera and controls as well.
  holdSceneClicks(api, (player) => EXILE_SCENE_PLAYERS.has(player) || PRISON_ENTRY_STAGED.has(player) || TYPHOR_AFTERMATH_STAGED.has(player), (player) => {
    EXILE_SCENE_PLAYERS.delete(player);
    cancelPrisonEntry(player);
    TYPHOR_AFTERMATH_STAGED.delete(player);
  });
  // A teleport that lands mid-entry ends it wherever it lands, including after the last step
  // that checks the place (Brundt's talk at the entry's end), so no camera or click hold is left.
  api.onCustomEvent("teleport:landed", ({ player } = {}) => { if (player) cancelPrisonEntry(player); });
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(handleItemOnItem);
  letter = createLetter(api, readLetter);
  api.onItemAction("Unsealed letter", { Read: (event) => letter.readItem(event) });
  // Before-phase: an exile's Talk-to is this quest's, ahead of the townsfolk's after-quest talks.
  api.onBeforeNpcInteraction(talksToTownsfolk);
  api.onItemAction("Pet rock", { Interact: interactPetRock });
  api.onInterfaceActionButton([
    ...LOCK_SLOT_BUTTONS.map((child) => (LOCK_GROUP << 16) | child),
    LOCK_GO_BUTTON,
    LOCK_CLOSE_BUTTON,
  ], handleLockButton);
  api.onNpcDeath(handleNpcDeath);
  api.onNpcDeathAnimation(handleNpcDeathAnimation);
  api.onNpcHitModify(handleJormungandHit);
  api.onCustomEvent("combat:attack-started", marketBattle.swung);
  api.onCustomEvent("player:world-input", jormungand.struggleInStone);
  api.onCanAttack(jormungand.refuseAttackInStone);
  api.onPlayerDeath(({ player }) => jormungand.end(player));
  api.onPlayerLogin(handleLogin);
  retrieval = require("./Retrieval.TheFremennikExiles")(api, {
    fighting: fightingInPrison,
    askJormungand: (player) => stageOf(player) >= STAGE_PRISON && stageOf(player) < STAGE_JORMUNGAND_DEAD,
    reachesIsland: (player) => stageOf(player) >= STAGE_BOAT,
    play: playScene,
  });
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
};
