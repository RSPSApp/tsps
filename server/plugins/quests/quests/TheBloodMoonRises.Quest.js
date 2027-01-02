/**
 * The Blood Moon Rises (members, Myreque #6). Dialogue and action ids are
 * taken from the current OSRS Wiki transcript export in npc-dialogues.json;
 * quest state uses the cache's myq6 varbit (15464 in varp 5618).
 *
 * Gaps:
 * - Veliaf's castle supplies: once the kitchen chest's lock melts, live greets with "I found a few supplies. Let me know
 *   if you want them." and offers "Could I have those supplies you found?" (rsprox 4288 lines 73591, 73628; varbit
 *   15565 set at 73133, which is kept). No recording or Wiki transcript shows the hand-over, so neither the greeting
 *   nor the option is played: his talk is the transcript's "talking to Veliaf again".
 */
module.exports = function registerTheBloodMoonRises(api) {
  const { Animation, Boundary, Equipment, Graphic, HitDamage, HitMask, Item, ItemIdentifiers, Location, NpcIdentifiers, ObjectDefinition, ObjectIdentifiers, PrayerHandler, PrivateArea, Skill, World } = api.core;

  /** Room for one more of `itemId` (`adds` never reports a failure); a slotless stand-in falls back to free slots. */
  function hasRoom(inventory, itemId) {
    if (typeof inventory.getAddableAmount === "function") return inventory.getAddableAmount(new Item(itemId, 1)) >= 1;
    return (inventory.getFreeSlots?.() ?? 1) > 0;
  }
  const { registerQuest, loadTranscripts, startTranscript } = require("../QuestRuntime");
  const { createCombinationLock, COMBINATION_DATASET_ALPHABETIC, COMBINATION_DATASET_NUMERIC,
    COMBINATION_DATASET_SYMBOLIC } = require("../QuestPuzzleLocks");
  const { createQuestScenes } = require("../QuestScenes");
const { maySetOff, talkMaySetOff, placeOf } = require("../../world/LastClick");
const { reachableTiles } = require("../../bosses/Reachable.Bosses");
const { rewardSlot } = require("../../interface/RewardItem");
  const { handleDrakanDodgeRoll } = require("../bmr/DrakanDodgeRoll.TheBloodMoonRises");
  const createLowerniel = require("../bmr/Lowerniel.TheBloodMoonRises");
  const createLowernielEarly = require("../bmr/LowernielEarly.TheBloodMoonRises");
  const calledOffDeath = require("../bmr/Death.TheBloodMoonRises");
  const refinery = require("../bmr/Refinery.TheBloodMoonRises")(api, stage);
  require("../bmr/FinalCastleDeposit.TheBloodMoonRises")(api);
  require("../bmr/CastleMap.TheBloodMoonRises")(api);
  require("../bmr/Unbankable.TheBloodMoonRises")(api);
  const boxes = require("../bmr/CastleBoxes.TheBloodMoonRises")(api);
  const PAGE = "The Blood Moon Rises";
  // The courtyard trip is the quest's instance scene: a save while it plays (a server stop) comes back to the hideout.
  const Scenes = createQuestScenes(api, { recoveryAttribute: "quest.the_blood_moon_rises.scene-exit", onEnd: handleSceneEnd });
  const enterPortal = require("../bmr/Portal.TheBloodMoonRises")({ api, Scenes });
  const routes = require("../bmr/RouteScenes.TheBloodMoonRises")({ api, Scenes, castleArrived: (player) => { player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.LOBBY); syncCastleRoom(player); syncCastleActors(player); publishHelperVarbits(player); }, siegeStart: (player) => { if (!preparationReady(player)) { player.sendMessage("Before the siege, finish your preparations with Ivan, Veliaf, Vanescula and Sugadinti, and bring the Hallowed flail and blisterwood stakes."); return; } player.setAttribute(PREP_COMPLETE, true); advance(player, STAGE.SIEGE); bridge.start(player); } });
  const shots = require("../bmr/Shots.TheBloodMoonRises")({ api, Scenes });
  const START_HOOK = "quest:the-blood-moon-rises:start";
  const START_DIALOGUE_COMPLETE = "the-blood-moon-rises:start-dialogue-complete";
  const HIDEOUT_CUTSCENE_STARTED = "the-blood-moon-rises:hideout-cutscene-started";
  const TOME_ID = ItemIdentifiers.TOME_OF_EXPERIENCE_3;
  const PREP_ATTRIBUTE = "quest.the_blood_moon_rises.preparations";
  // Quest Helper's actual sub-progress varbits (primary-captured, not hints).
  const IVAN_GIVEN_PICKAXE_VARBIT = 15469;
  const IVAN_HIDEOUT_PROGRESS_VARBIT = 15473;
  // myq6_sarius_guile_vis: Sarius shows at the Slepe graveyard while the start runs to the hideout search (p1 ticks 239-240).
  const SARIUS_VIS_VARBIT = 15466;
  // myq6_ivan_mentioned_pickaxe: Ivan's spare-pickaxe line at the tomb blockage (p1 tick 2013).
  const IVAN_MENTIONED_PICKAXE_VARBIT = 15486;
  const VELIAF_HIDEOUT_PROGRESS_VARBIT = 15474;
  const SANGVESTI_SUPPLY_WARNING_VARBIT = 15481;
  const IN_VAMPYRIUM_VARBIT = 15482;
  const THRONE_PUZZLE_ATTRIBUTE = "quest.the_blood_moon_rises.castle-throne-puzzle";
  const THRONE_BUST_VARBITS = Object.freeze([15539, 15540, 15541, 15542]);
  const BASIN_PUZZLE_ATTRIBUTE = "quest.the_blood_moon_rises.castle-basin-puzzle";
  // castle_drakan_puzzle_chapel_*_basin, one per basin tile: 1 once its potion is poured (p1 ticks 5724-5744).
  const CHAPEL_BASIN_VARBITS = Object.freeze({ "2380,7384": 15527, "2387,7389": 15528, "2380,7389": 15529, "2387,7384": 15530 });
  const SOLID_KEY_ATTRIBUTE = "quest.the_blood_moon_rises.castle-solid-key-puzzle";
  const CLOCK_ATTRIBUTE = "quest.the_blood_moon_rises.castle-clocks";
  const GALLERY_CHEST_ATTRIBUTE = "quest.the_blood_moon_rises.gallery-chest";
  const REFINER_ATTRIBUTE = "quest.the_blood_moon_rises.castle-refiner";
  // castle_drakan_puzzle_lab_basin: the panel's haemalchemic potential; castle_drakan_refiner_item_1: what waits in the
  // refiner's first slot (rsprox 4288 ticks 14032-14264).
  const LAB_BASIN_VARBIT = 15534;
  const REFINER_SLOT_VARBIT = 15544;
  const LAB_BASIN_TARGET = 53;
  // The throne room and the gallery chest, as rsprox 4288 changes them (lines 49349-50120 and 68241). Accounts that had finished
  // the castle log in with 3 and 1 (2, 4267-4270).
  const CASTLE_PUZZLE_VARBITS = Object.freeze({ throneRoom: 15508, galleryChest: 15512 });
  const CASTLE_LAB_NOTES = ItemIdentifiers.LAB_NOTES;
  // castle_drakan_poem_scroll: live drops it on this dining-room tile when the castle loads
  // there (rsprox recording 4288, tick 3124). Read is in items/ReadingBooks.plugin.js.
  const CASTLE_POEM_SCROLL = ItemIdentifiers.POEM_SCROLL;
  const CASTLE_POEM_SCROLL_TILE = Object.freeze({ x: 2337, y: 7365, z: 0 });
  // rsprox 239/04288: mysterious jerky (33802) lies in the dining room with the poem scroll.
  const CASTLE_DINING_JERKY_TILE = Object.freeze({ x: 2353, y: 7362, z: 0 });
  // rsprox 239/04288 line 50705: the west dining room's glinting crate, and its box with too little room (line 50724).
  const WEST_DINING_CRATE = Object.freeze({ x: 2331, y: 7394, z: 0 });
  const WEST_DINING_JERKY = 2;
  const WEST_DINING_CRATE_FULL = "You search the crate and find some mysterious jerky, but there's two of them in total and you don't have enough room for them both.";
  const HUNT_ATTRIBUTE = "quest.the_blood_moon_rises.blood-hunt";
  const HUNT_FOOD_SHOP_DOOR_VARBIT = 15583;
  const HUNT_DOOR_VARBITS = Object.freeze({
    viturManorDoor: 15580,
    foodShopDoorUnlocked: HUNT_FOOD_SHOP_DOOR_VARBIT,
    chainCut: 15586,
    pubDoorUnlocked: 15571,
    shadumDoorUnlocked: 15578,
    bankDoorUnlocked: 15575,
    innerBankDoorUnlocked: 15576,
    trapdoorUnlocked: 15585,
    jovkaiDoorUnlocked: 15569,
    fancyHouseDoorUnlocked: 15588,
    chapelBackDoorUnlocked: 15591,
    chapelPuzzleSolved: 15596,
  });
  const HUNT_CRANK_PROGRESS_VARBIT = 15594;
  const HUNT_CRANK_PROGRESS_CACHED_VARBIT = 15595;
  const BLOOD_HUNT_SCENE_ARRIVAL = Object.freeze({ x: 2576, y: 7838, z: 0 });
  const BLOOD_HUNT_PARTY_ARRIVAL = Object.freeze({ x: 2633, y: 7827, z: 0 });
  const BLOOD_HUNT_PARTY = Object.freeze([
    ["ivan", NpcIdentifiers.IVAN_STROM_13, 2635, 7825],
    ["veliaf", NpcIdentifiers.VELIAF_HURTZ_15, 2633, 7828],
    ["vanescula", NpcIdentifiers.VANESCULA_DRAKAN_10, 2633, 7830],
    ["safalaan", NpcIdentifiers.SAFALAAN_HALLOW_12, 2635, 7828],
  ]);
  const BLOOD_HUNT_ACTORS = new Map();
  const BLOOD_HUNT_PURSUER_ACTORS = new WeakMap();
  const BLOOD_HUNT_PURSUER_OWNERS = new WeakMap();
  let bloodHuntPursuitArea;
  const BLOOD_HUNT_PURSUER_ID = NpcIdentifiers.LOWERNIEL_DRAKAN_21;
  const BLOOD_HUNT_CRANK_HEADBAR_ID = 16228;
  const HIDEOUT_IVAN_VARBIT = 15467;
  const HIDEOUT_SHRINE_INSPECTED = "quest.the_blood_moon_rises.hideout-shrine-inspected";
  // Back in the hideout to look for Ivan (rsprox 4288 tick 291: "Hmm... Looks like Ivan isn't here.", myq6 4 -> 6).
  const HIDEOUT_SEARCHED = "quest.the_blood_moon_rises.hideout-searched";
  // Ivan has packed for Darkmeyer ("Just give me a moment..."): live sets myq6 to 10 here, before "I'm ready." (rsprox 4288 tick 365).
  const HIDEOUT_IVAN_PACKED = "quest.the_blood_moon_rises.hideout-ivan-packed";
  const HIDEOUT_DEFENSE_COMPLETE = "quest.the_blood_moon_rises.hideout-defense-complete";
  const SLEPE_STORY_ATTRIBUTE = "quest.the_blood_moon_rises.slepe-story";
  const SLEPE_NATIVE_STAGE_ATTRIBUTE = "the-blood-moon-rises:slepe-native-stage";
  const CASTLE_SHRINE_ATTRIBUTE = "quest.the_blood_moon_rises.castle-shrine-prayed";
  const CASTLE_SHRINE_VARBIT = 15470;
  const CASTLE_DUNGEON_STAIRS = Object.freeze({ id: 61208, x: 3147, y: 7585, z: 0 });
  const CASTLE_LOBBY_LANDING = Object.freeze({ x: 3150, y: 7717, z: 0 });
  const CASTLE_ROOM_ATTRIBUTE = "quest.the_blood_moon_rises.castle-room";
  /** { room: 1 been there, 2 nothing left }: bmr/CastleRooms.TheBloodMoonRises.js. */
  const CASTLE_ROOMS_ATTRIBUTE = "quest.the_blood_moon_rises.castle-rooms";
  const CASTLE_FLOOR_ATTRIBUTE = "quest.the_blood_moon_rises.castle-floor";
  const CASTLE_FACING_ATTRIBUTE = "quest.the_blood_moon_rises.castle-facing";
  // castle_drakan_world_map_floor (15489) follows the map square: bmr/CastleMap.TheBloodMoonRises.js.
  const CASTLE_LAST_ROOM_VARBIT = 15499;
  // castle_drakan_last_floor (15549) also follows the map square (CastleMap): the map marks the
  // player's room only when it equals castle_drakan_world_map_floor.
  const CASTLE_LAST_FACING_VARBIT = 15500;
  const CASTLE_VENATOR_HEAD_VARBIT = 15523;
  const CASTLE_GIBBOUS_DISPLAY_CASE_VARBIT = 15563;
  const CASTLE_GIBBOUS_PORTAL_VARBIT = 15532;
  const CASTLE_CHAPEL_PORTAL_VARBIT = 15533;
  const CASTLE_GROUND_FLOOR = 1;
  const CASTLE_OUTER_LIBRARY_PORTAL_VARBIT = 15531;
  const CASTLE_VANESCULA_EMBLEM_VARBIT = 15504;
  const CASTLE_RANIS_PARLOUR_EMBLEM_VARBIT = 15505;
  const CASTLE_RANIS_EMBLEM_VARBIT = 15506;
  const CASTLE_NORTH_CHAPEL_EMBLEM_VARBIT = 15502;
  const CASTLE_GALLERY_EMBLEM_VARBIT = 15501;
  const CASTLE_THIRD_EMBLEM_RECEPTACLE_VARBIT = 15507;
  const CASTLE_THIRD_EMBLEM_FOUND_VARBIT = 15567;
  const CASTLE_THIRD_EMBLEM_RECEPTACLE = Object.freeze({ id: 61637, x: 2486, y: 7421, z: 0 });
  const CASTLE_VANESCULA_WALL_VARBIT = 15511;
  const CASTLE_VANESCULA_WALL = Object.freeze({ id: 61611, crackedId: 61613, holeId: 61614, x: 2492, y: 7364, z: 0 });
  const CASTLE_VANESCULA_STUDY_EMBLEM_VARBIT = 15503;
  const CASTLE_VANESCULA_STUDY_RECEPTACLE = Object.freeze({ id: 61633, x: 2476, y: 7367, z: 0 });
  const CASTLE_VANESCULA_EMBLEM_RECEPTACLE = Object.freeze({ id: 61634, x: 2469, y: 7408, z: 0 });
  const CASTLE_RANIS_EMBLEM_RECEPTACLE = Object.freeze({ id: 61636, x: 2476, y: 7410, z: 0 });
  const CASTLE_RANIS_PARLOUR_EMBLEM_RECEPTACLE = Object.freeze({ id: 61635, x: 2486, y: 7404, z: 0 });
  const CASTLE_NORTH_CHAPEL_EMBLEM_RECEPTACLE = Object.freeze({ id: 61632, x: 2371, y: 7410, z: 0 });
  const CASTLE_GALLERY_EMBLEM_RECEPTACLE = Object.freeze({ id: 61631, x: 2370, y: 7383, z: 0 });
  const CASTLE_OUTER_LIBRARY_LEVER = Object.freeze({ id: 61774, x: 2473, y: 7421, z: 0 });
  const CASTLE_OUTER_LIBRARY_PORTAL = Object.freeze({ id: 61768, x: 2473, y: 7419, z: 0,
    destination: [2361, 7382, 0] });
  const CASTLE_CHAPEL_LEVER = Object.freeze({ id: 61778, x: 2393, y: 7372, z: 0 });
  const CASTLE_NATIVE_STAGE_ATTRIBUTE = "quest.the_blood_moon_rises.castle-native-stage";
  const CASTLE_STORY_ATTRIBUTE = "quest.the_blood_moon_rises.castle-story";
  const CASTLE_UNLOCKED_PASSAGES_ATTRIBUTE = "quest.the_blood_moon_rises.castle-unlocked-passages";
  const KITCHEN_SANGUIDAE = Object.freeze([
    { key: "kitchen-sanguidae-west", tile: [2312, 7412] },
    { key: "kitchen-sanguidae-north", tile: [2311, 7408] },
    { key: "kitchen-sanguidae-south", tile: [2309, 7414] },
  ]);
  const CASTLE_BOOK_PUZZLE_ATTRIBUTE = "quest.the_blood_moon_rises.castle-book-puzzle";
  const CASTLE_TRANSITION_PENDING_ATTRIBUTE = "quest.the_blood_moon_rises.castle-transition-pending";
  const CASTLE_BOOK_VARBITS = Object.freeze([15550, 15551, 15552, 15553, 15554, 15555, 15556, 15557]);
  const CASTLE_GILDED_BOOKCASE_VARBIT = 15525;
  // 61698 Empty mount -> 61700 Mounted shield (Search) via varbit 15526.
  const CASTLE_SHIELD_MOUNT_VARBIT = 15526;
  const CASTLE_BOOKCASE_INTERFACE = 962;
  // The dining room's clocks (rsprox 239/04288 ticks 3316-4206): castle_drakan_clock (963) draws the clock that
  // castle_drakan_puzzle_current_clock names, and its four arrows turn the hands an hour at a time.
  const CASTLE_CLOCK_INTERFACE = 963;
  const CASTLE_MAP_INTERFACE = 964;
  const CASTLE_CURRENT_CLOCK_VARBIT = 15520;
  const CASTLE_CLOCKS = Object.freeze({
    west: { index: 0, missing: "small", item: ItemIdentifiers.SMALL_CLOCK_HAND, installed: 15509, small: 15513, large: 15514 },
    east: { index: 1, missing: "large", item: ItemIdentifiers.LARGE_CLOCK_HAND, installed: 15510, small: 15515, large: 15517 },
  });
  const CASTLE_CLOCK_ARROWS = Object.freeze({ 10: ["large", 1], 11: ["large", -1], 14: ["small", 1], 15: ["small", -1] });
  // The eight books (962:5, slots 0-7) only have a Drag option: each can be dragged onto another
  // (IF_SETEVENTS_V2 0x120000 with op 1, rsprox 4288, ticks 11252 and 11331).
  const CASTLE_BOOKS_UID = (CASTLE_BOOKCASE_INTERFACE << 16) | 5;
  const CASTLE_BOOKS_DRAG_FLAGS = (1 << 17) | (1 << 20);
  const CASTLE_BOOK_ITEMS = Object.freeze({ gilded: 33767, vampyre: 33768, fullMoonKey: ItemIdentifiers.FULL_MOON_KEY,
    mysteryJerky: ItemIdentifiers.MYSTERIOUS_JERKY,
    halfMoonKey: ItemIdentifiers.HALF_MOON_KEY, crescentMoonKey: ItemIdentifiers.CRESCENT_MOON_KEY,
    newMoonKey: ItemIdentifiers.NEW_MOON_KEY, gibbousMoonKey: ItemIdentifiers.GIBBOUS_MOON_KEY });
  const CASTLE_KEY_ITEMS = Object.freeze({
    plug: ItemIdentifiers.SINK_PLUG,
    pipe: ItemIdentifiers.BROKEN_PIPE,
    knife: ItemIdentifiers.SHARP_KNIFE,
    tongs: ItemIdentifiers.TONGS,
    needle: ItemIdentifiers.SYRINGE_NEEDLE,
    barrel: ItemIdentifiers.SYRINGE_BARREL,
    plunger: ItemIdentifiers.SYRINGE_PLUNGER,
    emptySyringe: ItemIdentifiers.EMPTY_SYRINGE,
    fullSyringe: ItemIdentifiers.FULL_SYRINGE,
    stomach: ItemIdentifiers.VENATOR_STOMACH,
    leftCrest: ItemIdentifiers.LEFT_CREST_HALF,
    rightCrest: ItemIdentifiers.RIGHT_CREST_HALF,
    fullCrest: ItemIdentifiers.FULL_CREST,
    sword: ItemIdentifiers.SWORD,
    spear: ItemIdentifiers.SPEAR_2,
    axe: ItemIdentifiers.BATTLEAXE,
    mace: ItemIdentifiers.MACE_3,
    congealedBlood: ItemIdentifiers.JAR_OF_CONGEALED_BLOOD,
    chunkyPotion1: ItemIdentifiers.FOUL_CHUNKY_POTION_1_,
    chunkyPotion2: ItemIdentifiers.FOUL_CHUNKY_POTION_2_,
    chunkyPotion3: ItemIdentifiers.FOUL_CHUNKY_POTION_3_,
    chunkyPotion4: ItemIdentifiers.FOUL_CHUNKY_POTION_4_,
  });
  // Visible Castle Drakan loc ids from the current client cache gamevals.
  const CASTLE_KEY_LOC_IDS = Object.freeze({
    searchableCrate: 61751,
    kitchenSink: [61719, 61720, 61721],
    larderSink: [61722, 61723, 61724, 61725],
    larderCabinet: 61726,
    kitchenCorpse: [61727, 61728, 61729],
    kitchenChest: [61683, 61684],
    armouryChest: [61685, 61686],
    weaponCase: 61741,
    statue1: 61742,
    statue2: 61743,
    statue3: 61744,
    statue4: 61745,
    unarmedStatue: 61746,
    swordStatue: 61747,
    maceStatue: 61749,
    axeStatue: 61750,
    armedStatues: [61747, 61748, 61749, 61750],
    studyFireplace: [61665, 61666, 61667],
  });
  const CASTLE_KEY_OBJECTS = Object.freeze({
    crate: new Set([CASTLE_KEY_LOC_IDS.searchableCrate]),
    kitchenSink: new Set(CASTLE_KEY_LOC_IDS.kitchenSink),
    larderSink: new Set(CASTLE_KEY_LOC_IDS.larderSink),
    larderCabinet: new Set([CASTLE_KEY_LOC_IDS.larderCabinet]),
    corpse: new Set(CASTLE_KEY_LOC_IDS.kitchenCorpse),
    kitchenChest: new Set(CASTLE_KEY_LOC_IDS.kitchenChest),
    weaponCase: new Set([CASTLE_KEY_LOC_IDS.weaponCase]),
    armouryChest: new Set(CASTLE_KEY_LOC_IDS.armouryChest),
    statues: new Set([CASTLE_KEY_LOC_IDS.statue1, CASTLE_KEY_LOC_IDS.statue2,
      CASTLE_KEY_LOC_IDS.statue3, CASTLE_KEY_LOC_IDS.statue4, CASTLE_KEY_LOC_IDS.unarmedStatue,
      CASTLE_KEY_LOC_IDS.swordStatue, CASTLE_KEY_LOC_IDS.maceStatue, CASTLE_KEY_LOC_IDS.axeStatue]),
    studyFireplace: new Set(CASTLE_KEY_LOC_IDS.studyFireplace),
  });
  const CASTLE_KEY_VARBITS = Object.freeze({ sinkEmptied: 15536, larderSink: 15537,
    corpseOpened: 15538, kitchenChest: 15518, fireplace: 15535,
    statue1: 15545, statue2: 15546, statue3: 15547, statue4: 15548 });
  const CASTLE_GILDED_BOOKCASE_IDS = new Set([61692, 61693, 61694, 61695]);
  const CASTLE_LIBRARY = Object.freeze({ z: 0, minX: 2448, maxX: 2461, minY: 7384, maxY: 7398,
    gildedBookcase: [2455, 7395], vampyreBookcase: [2458, 7388],
    westernBookcase: [2451, 7391], passage: [2455, 7386], secretKey: [2433, 7416] });
  const CASTLE_ACTORS = new Map();
  const openClocks = new WeakMap(); // player -> the side whose clock window is open
  const CASTLE_ACTOR_OWNERS = new Map();
  // Cache gamevals from client/runelite/api/gameval/NpcID.ts. These Castle
  // variants have quest actions that are absent from the generic NPC IDs.
  const CASTLE_NPC = Object.freeze({
    IVAN_LIBRARY: 15845,
    IVAN_ENTRY_HALL: 15846,
    VELIAF_GALLERY: 15867,
    VELIAF_FOLLOWER: 15877,
    VELIAF_ENTRY_HALL: 15869,
    SAFALAAN_PRISON: 15888,
    VANESCULA_PRISON: 15903,
    VANESCULA_CASTLE: 15907,
    LOWERNIEL_CUTSCENE_NO_WING: 15924,
    SANGUIDAE: 16223,
    CROW: 16226,
    VENATOR: 16213,
    VENATOR_5: 16217,
    VENATOR_GIBBOUS: 16216,
  });
  // The castle's Venators 16213-16217 (combat 195, 160 hitpoints in the cache and on the Wiki's "Venator (The
  // Blood Moon Rises)" page). That page leaves max hit and attack speed empty, so the imported definition has
  // neither: rsprox_transcripts/239/04288.txt has their melee land every 5 ticks (4716, 4721, 4726, 4731 on
  // 16215), and 21 is the standard NPC formula for strength 200 with no strength bonus (the highest hit
  // recorded is 18).
  const CASTLE_VENATOR_IDS = [16213, 16214, 16215, 16216, 16217];
  const CASTLE_VENATOR_COMBAT = Object.freeze({ maxHit: 21, attackSpeed: 5 });
  require("../bmr/VenatorScreech.TheBloodMoonRises")({ api, venatorIds: CASTLE_VENATOR_IDS });
  // The castle Sanguidae's bleed at 4 damage taken from them (bmr/Sanguidae.TheBloodMoonRises).
  require("../bmr/Sanguidae.TheBloodMoonRises")({ api });
  const { CASTLE_ROOM, CASTLE_DOOR_TRANSITIONS } = require("../bmr/CastleDoors.TheBloodMoonRises")(ItemIdentifiers);
  const castleRooms = require("../bmr/CastleRooms.TheBloodMoonRises")(CASTLE_ROOM);
  // Where the prisoners' scene leaves the player, inside the cell room (rsprox 4288 ticks 6531-6580).
  const CASTLE_PRISON_TILE = Object.freeze({ x: 2570, y: 7395, z: 0 });
  const CASTLE_EMBLEM_IDS = Object.freeze([ItemIdentifiers.DRAKAN_EMBLEM, ItemIdentifiers.DRAKAN_EMBLEM_2,
    ItemIdentifiers.DRAKAN_EMBLEM_3]);
  // Quest Helper locates the Castle Drakan shrine at (3168, 7707) and the
  // Vampyrium entry portal at (3161, 7710). The medallion's Castle Drakan option lands between them (rsprox 239/4269,
  // ticks 52-55: IF_SUBOP 3, the fourth destination); the entry portal then moves the player beside the return portal
  // in the Vampyrium castle.
  const CASTLE_TELEPORT_TILE = Object.freeze({ x: 3166, y: 7711, z: 0 });
  const CASTLE_VAMPYRIUM_ENTRY = Object.freeze({ id: 61216, visibleId: 61214, x: 3161, y: 7710, z: 0 });
  const CASTLE_VAMPYRIUM_ARRIVAL = Object.freeze({ x: 2322, y: 7370, z: 0 });
  // Captured RSProx landing for returning from the public Castle shrine once
  // the siege hall has been earned. This is an explicit portal transition;
  // login/death recovery never moves a player here automatically.
  const CASTLE_SIEGE_HALL_ARRIVAL = Object.freeze({ x: 3168, y: 7857, z: 1 });
  const SIEGE_HALL_CHECKPOINT = Object.freeze({ x: 3168, y: 7837, z: 1 });
  // Bridge's captured 62144 entrance landing; used as the safe current-chapter
  // return when a prepared player uses the Castle Drakan lobby portal again.
  const CASTLE_PALACE_ENTRANCE_ARRIVAL = Object.freeze({ x: 3168, y: 7859, z: 1 });
  // Where the portal leads once the quest is over (rsprox 239/4269, tick 125): outside the Vampyrium castle.
  const CASTLE_VAMPYRIUM_FINISHED_ARRIVAL = Object.freeze({ x: 2527, y: 7838, z: 0 });
  const CASTLE_VAMPYRIUM_RETURN = Object.freeze({ id: 61221, x: 2323, y: 7370, z: 0 });
  // The portal in the courtyard, which only a finished player is shown (varbit 15464 at 178), and the lobby tile beside
  // the portal there. No recording has a click on it: the Wiki calls it "the portal back to Gielinor" and the landing is
  // Shortest Path's (teleportation_portals.tsv); the swirl is the way in's.
  const COURTYARD_PORTAL = Object.freeze({ id: 61223, x: 2526, y: 7837, z: 0 });
  const CASTLE_LOBBY_PORTAL_ARRIVAL = Object.freeze({ x: 3162, y: 7711, z: 0 });
  const REFINERY_COMPLETED_EVENT = "bmr:refinery-completed";
  const SLEPE_PLINTH_VARBITS = [15496, 15492, 15491, 15493, 15495, 15494];
  // A shelf names its books in this order, and `phrase` is how a sentence names one (rsprox 4288 lines 38365-39743:
  // "A couple of the books on the shelf catch your eye: Scruffy notebook and Essiandar's notes.", "You put the
  // scruffy notebook on the plinth."). `shelfName` is the shelf's own wording where it differs from the item's name:
  // "Pious proceedings" in the shelf box, the take menu and the take box (rsprox 4288).
  const SLEPE_BOOKS = [
    { id: ItemIdentifiers.SCRUFFY_NOTEBOOK, name: "Scruffy notebook", phrase: "the scruffy notebook", varbitValue: 3, shelf: [3409, 3488] },
    { id: ItemIdentifiers.ESSIANDARS_NOTES, name: "Essiandar's notes", varbitValue: 6, shelf: [3409, 3488] },
    { id: ItemIdentifiers.SARLS_JOURNAL, name: "Sarl's journal", varbitValue: 2, shelf: [3414, 3491] },
    { id: ItemIdentifiers.FROM_MISTHALIN_TO_MORYTANIA, name: "From Misthalin to Morytania", varbitValue: 1, shelf: [3411, 3492] },
    { id: ItemIdentifiers.THE_LIFE_OF_FRIAR, name: "The Life of Friar", varbitValue: 5, shelf: [3414, 3491] },
    { id: ItemIdentifiers.PIOUS_PROCEEDINGS, name: "Pious Proceedings", shelfName: "Pious proceedings", varbitValue: 4, shelf: [3411, 3491] },
  ];
  // myq6_bookcase_paterdomus_1-5; the one at (3414, 3492) never holds a book.
  const SLEPE_BOOKCASE_IDS = Object.freeze([61302, 61303, 61304, 61305, 61306]);
  // The quest's own full-inventory line (Blood_moon_rises_p1.txt line 124666); used where a box needs room.
  const NO_ROOM = "You don't have enough inventory space.";
  const CASTLE_GIBBOUS_LIBRARY_DOOR_VARBIT = 15519;
  // Lowerniel's room shows a symbol, not a number: graphics 8412 (banner), 8413 (shield) and 8417 (brazier),
  // each 40 x 52, in a graphicbox (rsprox 4288 lines 96320-105062).
  const SYMBOL_GRAPHICS = Object.freeze({ banner: 8412, shield: 8413, brazier: 8417 });
  // Reading the grid note opens the Polybius square: interface 960, no server text (rsprox 4288 lines 94584, 103974, 107998).
  const CASTLE_POLYBIUS_INTERFACE = 960;
  // rsprox 4288 ticks 2362 and 2404: human_pickuptable, and a sound each for taking a book off and putting one on.
  const PLINTH_ANIMATION = 832, PLINTH_TAKE_SOUND = 2582, PLINTH_PUT_SOUND = 2739;
  const SLEPE_PLINTHS = [
    { x: 3409, y: 3483, window: "Essiandar", itemId: ItemIdentifiers.ESSIANDARS_NOTES },
    { x: 3408, y: 3485, window: "Sarl", itemId: ItemIdentifiers.SARLS_JOURNAL },
    { x: 3409, y: 3487, window: "Iriandul", itemId: ItemIdentifiers.FROM_MISTHALIN_TO_MORYTANIA },
    { x: 3409, y: 3490, window: "Derygull", itemId: ItemIdentifiers.SCRUFFY_NOTEBOOK },
    { x: 3408, y: 3492, window: "Friar", itemId: ItemIdentifiers.THE_LIFE_OF_FRIAR },
    { x: 3409, y: 3494, window: "Erysail", itemId: ItemIdentifiers.PIOUS_PROCEEDINGS },
  ];
  // P1 tick 1740 (30205-30217): Ivan 15863 plus two each 16154/16155/16156 at the captured
  // tiles; the 16271/16272 walkers (28371/29985) are world 3484/3485 morphs on varbit 15464.
  const PATERDOMUS_BATTLE_SPAWNS = Object.freeze([
    { id: NpcIdentifiers.IVAN_STROM_21, x: 3409, y: 3488, face: 1536 },
    { id: NpcIdentifiers.MONK_OF_ZAMORAK_12, x: 3413, y: 3489 },
    { id: NpcIdentifiers.MONK_OF_ZAMORAK_13, x: 3411, y: 3492 },
    { id: NpcIdentifiers.MONK_OF_ZAMORAK_14, x: 3415, y: 3491 },
    { id: NpcIdentifiers.MONK_OF_ZAMORAK_12, x: 3410, y: 3485 },
    { id: NpcIdentifiers.MONK_OF_ZAMORAK_13, x: 3414, y: 3484 },
    { id: NpcIdentifiers.MONK_OF_ZAMORAK_14, x: 3417, y: 3486 },
  ]);
  const PATERDOMUS_BATTLE_TARGET = Object.freeze({ x: 3408, y: 3488, z: 0 });
  const PATERDOMUS_ESCAPE_DOORS = Object.freeze([
    { id: ObjectIdentifiers.LARGE_DOOR_110, x: 3408, y: 3489 },
    { id: ObjectIdentifiers.LARGE_DOOR_111, x: 3408, y: 3488 },
  ]);
  const paterdomusBattles = new Map();
  const SLEPE_WINDOW_ROUTES = new Map([
    [61280, { x: 3408, y: 3485, destination: { x: 3409, y: 3485, z: 1 } }],
    [61282, { x: 3408, y: 3485, destination: { x: 3409, y: 3485, z: 1 } }],
    [61289, { x: 3408, y: 3492, destination: { x: 3409, y: 3491, z: 1 } }],
    [61291, { x: 3408, y: 3492, destination: { x: 3409, y: 3491, z: 1 } }],
    [61292, { x: 3409, y: 3483, destination: { x: 3409, y: 3484, z: 1 } }],
    [61294, { x: 3409, y: 3483, destination: { x: 3409, y: 3484, z: 1 } }],
    [61277, { x: 3409, y: 3487, destination: { x: 3409, y: 3486, z: 1 } }],
    [61279, { x: 3409, y: 3487, destination: { x: 3409, y: 3486, z: 1 } }],
    [61283, { x: 3409, y: 3490, destination: { x: 3410, y: 3489, z: 1 } }],
    [61285, { x: 3409, y: 3490, destination: { x: 3410, y: 3489, z: 1 } }],
    [61286, { x: 3409, y: 3494, destination: { x: 3409, y: 3493, z: 1 } }],
    [61288, { x: 3409, y: 3494, destination: { x: 3409, y: 3493, z: 1 } }],
  ]);
  const HIDEOUT_SHRINE_IDS = new Set([61174, ObjectIdentifiers.MAKESHIFT_SHRINE, ObjectIdentifiers.MAKESHIFT_SHRINE_2]);
  const HIDEOUT_SHRINE_TILE = { x: 3601, y: 9614, z: 0 };
  const HIDEOUT_CHEST_ID = ObjectIdentifiers.CLOSED_CHEST_37;
  const HIDEOUT_CHEST_TILE = { x: 3600, y: 9617, z: 0 };
  const VYRE_NOBLE_OUTFIT = [ItemIdentifiers.VYRE_NOBLE_TOP, ItemIdentifiers.VYRE_NOBLE_LEGS, ItemIdentifiers.VYRE_NOBLE_SHOES];
  // The formula gives him 69 from the cache's strength; the highest of the 26 hits recorded in the chase is 26
  // (rsprox 4288, ticks 18159-18347; hit by hit, as two often land in one tick).
  const BLOOD_HUNT_PURSUER_COMBAT = Object.freeze({ maxHit: 26 });
  const HUNT_TRAPDOOR_ID = 61848;
  const TRAPDOOR_UNLOCK_SOUND = 2419;
  // rsprox 4288, ticks 15616-15618: the message and a fade out, the chapel behind the bank on the next tick, a fade in.
  const HUNT_TRAPDOOR_CROSSING = Object.freeze({ to: [2581, 7844, 0], tick: 2, sound: 2453, soundDelay: 10, fade: true,
    message: "You climb through the long, dark tunnel." });
  // altar_drakan01_chapel01_usable in the Sangvesti chapel; praying drains Prayer (rsprox 4288 ticks 15701-15704:
  // human_pray 645, sound 2672 and the red line on the answer's tick, Prayer 94 -> 71).
  const HUNT_CHAPEL_ALTAR_ID = 61446;
  const HUNT_CHAPEL_ALTAR_PRAY = Object.freeze({ anim: 645, sound: 2672,
    message: "<col=ff3045>You pray to the altar, but your faith isn't strong enough for this desolate place and your Prayer Points deplete." });
  // Raw cache loc at the Sangvesti drawbridge; 61804 transforms to 61805/61806.
  const HUNT_DRAWBRIDGE_MECHANISM_ID = 61804;
  const HUNT_DRAWBRIDGE_MECHANISM_TILE = Object.freeze({ x: 2633, y: 7831, z: 0 });
  const HUNT_FOUND_COG_VARBIT = 15485;
  const HUNT_ITEMS = {
    crank: ItemIdentifiers.CRANK_WHEEL, dustyBook: ItemIdentifiers.DUSTY_BOOK, viturKey: ItemIdentifiers.VITUR_KEY,
    boltCutters: ItemIdentifiers.BOLT_CUTTERS, toothHalf: ItemIdentifiers.TOOTH_HALF_OF_KEY_6,
    loopHalf: ItemIdentifiers.LOOP_HALF_OF_KEY_6, myrmelKey: ItemIdentifiers.MYRMEL_KEY,
    bucket: ItemIdentifiers.BUCKET, bucketWater: ItemIdentifiers.BUCKET_OF_WATER,
    shadumKey: ItemIdentifiers.SHADUM_KEY, trapdoorKey: ItemIdentifiers.TRAPDOOR_KEY,
    jovkaiKey: ItemIdentifiers.JOVKAI_KEY, oldCog: ItemIdentifiers.OLD_COG,
  };
  const PREP = {
    leaves: ItemIdentifiers.AMITIRE_LEAVES,
    stew: ItemIdentifiers.AMITIRE_STEW,
    bowl: ItemIdentifiers.BOWL,
    bowlWater: ItemIdentifiers.BOWL_OF_WATER,
    potato: ItemIdentifiers.POTATO,
    incompleteStew: ItemIdentifiers.INCOMPLETE_STEW,
    rawMeat: ItemIdentifiers.RAW_IMPALER_MEAT,
    uncookedStew: ItemIdentifiers.UNCOOKED_STEW,
    cookedStew: ItemIdentifiers.STEW,
    hammer: ItemIdentifiers.HAMMER,
    chisel: ItemIdentifiers.CHISEL,
    knife: ItemIdentifiers.KNIFE,
    logs: ItemIdentifiers.BLISTERWOOD_LOGS,
    blessedSickle: ItemIdentifiers.SILVER_SICKLE_B_,
    diamond: ItemIdentifiers.DIAMOND,
    diamondTablet: ItemIdentifiers.ENCHANT_DIAMOND,
    diamondSickle: ItemIdentifiers.DIAMOND_SICKLE_B_,
    enchantedSickle: ItemIdentifiers.ENCHANTED_DIAMOND_SICKLE_B_,
    enhancedSickle: ItemIdentifiers.BLISTERWOOD_SICKLE_E_,
    marks: ItemIdentifiers.HALLOWED_MARKS,
    blisterwoodFlail: ItemIdentifiers.BLISTERWOOD_FLAIL,
    flail: ItemIdentifiers.HALLOWED_FLAIL,
    stakes: ItemIdentifiers.BLISTERWOOD_STAKE,
  };
  // The preparations' message steps that live shows beside their item (rsprox 4288 ticks 21529-22627).
  const PREP_STEP_ITEMS = {
    "8hlDPX": ItemIdentifiers.DAEYALT_ORE,
    "IvJJou": PREP.leaves,
    "wX7s_0": PREP.bowl,
    "vCEJ7Z": PREP.stew,
    "XQRMuK": PREP.stew,
    "jKSpFJ": PREP.marks,
    "EA_8Lj": PREP.marks,
    "Dlii8g": PREP.diamond,
    "DibQ72": PREP.blessedSickle,
    "g4yT3S": PREP.logs,
    "pvFOFT": PREP.diamondTablet,
    "tVHoyN": PREP.flail,
  };
  const ATTRIBUTE = "quest.the_blood_moon_rises.tome-uses";
  const STAGE = {
    NOT_STARTED: 0,
    STARTED: 10,
    HIDEOUT: 20,
    RETURNED: 25,
    SLEPE: 30,
    CASTLE: 40,
    ESCAPE: 45,
    BLOOD_HUNT: 50,
    PREPARATIONS: 60,
    SIEGE: 70,
    THEATRE: 80,
    WYRDS: 90,
    WYRD_DEFEATED: 95,
    FENCE_FOUND: 96,
    FINAL: 100,
    COMPLETE: 110,
  };
  const WYRD_AREA_ATTRIBUTE = "quest.the_blood_moon_rises.wyrd-area";
  const WYRD_DEFEATED_ATTRIBUTE = "quest.the_blood_moon_rises.wyrd-defeated";
  const WYRD_CUTSCENE_ATTRIBUTE = "quest.the_blood_moon_rises.wyrd-cutscene-active";
  // Outside the old lab: a death in the fight wakes the player within two tiles of here (rsprox 239/4288, ticks 28016
  // and 28895), and the way back in is beside it.
  const OLD_LAB_OUTSIDE = Object.freeze({ x: 3541, y: 3257, z: 0 });
  const OLD_LAB_ENTRY = Object.freeze({ id: 61254, x: 3543, y: 3257, z: 0 });
  // RSProx 4288 records the stage-150 return from the inspected fence to this
  // walkable Burgh tile (the player then walks south into the pub scene).
  const WYRD_BURGH_RETURN = Object.freeze({ x: 3490, y: 9631, z: 0 });
  const DRAKAN_AREA_ATTRIBUTE = "quest.the_blood_moon_rises.drakan-area";
  const FIRST_BLOOD_AREA_ATTRIBUTE = "quest.the_blood_moon_rises.first-blood-area";
  const FIRST_BLOOD_ARENA = Object.freeze({ minX: 2688, maxX: 2735, minY: 7810, maxY: 7880, z: 0 });
  const DRAKAN_ENCOUNTER_COMPLETE = "quest.the_blood_moon_rises.drakan-defeated";
  const DRAKAN_DEATH_CONFIRMED = "quest.the_blood_moon_rises.drakan-death-confirmed";
  /** The player's hands were full when Lowerniel dropped the Sunspear: Efaritay has it for them after the quest. */
  const SUNSPEAR_OWED = "quest.the_blood_moon_rises.sunspear-owed";
  const FINAL_NATIVE_STAGE_ATTRIBUTE = "quest.the_blood_moon_rises.final-native-stage";
  const DRAKAN_SUPPLY_ATTRIBUTE = "quest.the_blood_moon_rises.final-drakan-supplies";
  const FIRST_BLOOD_DEFEATED_ATTRIBUTE = "quest.the_blood_moon_rises.first-blood-defeated";
  const FINAL_PORTAL_OPEN_ATTRIBUTE = "quest.the_blood_moon_rises.final-portal-open";
  const FINAL_PORTAL_USED_ATTRIBUTE = "quest.the_blood_moon_rises.final-portal-used";
  const FINAL_DRAKAN_ID = NpcIdentifiers.LOWERNIEL_DRAKAN_17;
  const FINAL_EFARITAY_ID = NpcIdentifiers.EFARITAY_HALLOW_3;
  const FINAL_EFARITAY_CUTSCENE_ID = NpcIdentifiers.EFARITAY_HALLOW_5;
  const FINAL_WYRD_ID = NpcIdentifiers.WYRD_4;
  // Wiki Efaritay's Supplies page: location Castle Drakan, run by Efaritay
  // "after the completion of The Blood Moon Rises", map x=3163 y=7717 plane=0.
  // Cache 15943 is the named Efaritay with the Trade option.
  const POST_QUEST_EFARITAY = Object.freeze({ id: NpcIdentifiers.EFARITAY_HALLOW_3, x: 3163, y: 7717, z: 0 });
  const TOME_RECLAIM_PAGE = "Efaritay Hallow";
  const TOME_RECLAIM_VARIANT = "if-the-tome-of-experience-was-destroyed";
  // Night of the Blood Moon gathering (native stages 152-164): the captured
  // castle scene and its Lowerniel combat_3 encounter before Efaritay opens
  // the Vampyrium portal.
  const BLOOD_MOON_SCENE = Object.freeze({ x: 3570, y: 3351, z: 0 });
  // RSProx P1: Ivan's escape teleports the party to (3599,9615,0) and spawns
  // the hideout Ivan at (3597,9614,0).
  const HIDEOUT_ESCAPE_LANDING = Object.freeze({ x: 3599, y: 9615, z: 0 });
  const LOWERNIEL_SPEECH_ID = 15919; // myq6_lowerniel_cutscene, the speaker of the courtyard speech (4288 tick 544)
  const HIDEOUT_DEFENSE_COURTYARD = Object.freeze({ minX: 3561, maxX: 3589, minY: 3347, maxY: 3367, z: 0 });
  const BLOOD_MOON_DRAKAN_ID = NpcIdentifiers.LOWERNIEL_DRAKAN_18;
  const BLOOD_MOON_ALLIES = Object.freeze([NpcIdentifiers.IVAN_STROM_23,
    NpcIdentifiers.SUGADINTI_VITUR_6, NpcIdentifiers.ARANEI_92]);
  const BLOOD_MOON_FIGHT_ATTRIBUTE = "the-blood-moon-rises:gathering-fight";
  // The party in Burgh de Rott's cellar before the gathering: Ivan and Sugadinti show at 150-152, Veliaf, too hurt to
  // come along, at 150-156 (the cache's own transforms on varbit 15464). Their tiles are the ones of their earlier
  // meeting there.
  const GATHERING_PARTY = Object.freeze([[15850, 3492, 9626, 0], [15873, 3493, 9628, 0], [15955, 3494, 9627, 0]]);
  // From 158 to 162 Veliaf waits on there for a player who left the castle. That is ours: 15873 shows nobody by then, so
  // this is the Veliaf it showed until 156.
  const GATHERING_VELIAF = Object.freeze([[NpcIdentifiers.VELIAF_HURTZ_17, 3493, 9628, 0]]);
  // Our own wording: I found no line for this on the Wiki, rsprox.net or rsprox.com.
  const GATHERING_WAKE = "Veliaf can take you back to the castle when you're ready.";
  const BLOOD_MOON_SCENE_ATTRIBUTE = "the-blood-moon-rises:gathering-scene-started";
  const BLOOD_MOON_DRAKAN_MAX_HP = 3000;
  // RSProx 4288: the scripted Safalaan intervention fires when the hp bar is 879.
  const BLOOD_MOON_DRAKAN_THRESHOLD = 900;
  // Cache loc 61215 becomes Enterable child 61217 at native stage 166–171.
  const FINAL_PORTAL = Object.freeze({ id: 61215, visibleId: 61217, x: 3703, y: 3185, z: 0 });
  const FINAL_CASTLE_ARRIVAL = Object.freeze({ x: 2507, y: 7383, z: 0 });
  const FINAL_DRAKAN_DEATH_SPREAD = 2;
  const FINAL_GRAVEYARD_AFTER_FIGHT = Object.freeze({ x: 3731, y: 3220, z: 0 });
  const FINAL_EFARITAY_TILE = Object.freeze({ x: 3706, y: 3211, z: 0 });
  // The stage-164 graveyard Efaritay is the captured 3700,3185 actor; the
  // post-fight 174 scene keeps its own 3706,3211 cutscene tiles.
  const FINAL_EFARITAY_GRAVEYARD_TILE = Object.freeze({ x: 3700, y: 3185, z: 0 });
  // RSProx: the gathering threshold conversation ends at the castle landing with
  // Ivan 15852 (transform parent of 15855) waiting beside the player.
  const GATHERING_CASTLE_LANDING = Object.freeze({ x: 2846, y: 7391, z: 0 });
  const FOLLOWER_VARP = 447; // follower_npc: id << 16 | index, -1 for none
const IVAN_FOLLOWER_NPC = 15854; // myq6_ivan_follower
const GATHERING_CASTLE_IVAN = Object.freeze({ id: 15852, x: 2845, y: 7387, z: 0 });
  const GATHERING_CASTLE_SUGADINTI = Object.freeze({ id: 15957, x: 2846, y: 7389, z: 0 });
  // Cache loc 61764 becomes child 61765 (Take-supplies) during native stages 168–170.
  const FINAL_DRAKAN_SUPPLY_CHEST = Object.freeze({ id: 61764, x: 2503, y: 7386, z: 0 });
  // Cache DB row 16873: vampyrium_consumable_shop (omnishop_main 819 / side 806).
  const FINAL_SUPPLY_SHOP_ROW = 16873;
  const VELIAF_GALLERY_TILE = Object.freeze([2379, 7367]);
  // Where the quest means the player to restock before a big fight (Wiki: "before each major fight, there is an object
  // (e.g. a tent or table, which can be looted for an unlimited number of the supplies)").
  const SHELTER_REMAINS = 61941;
  const SUPPLY_TABLE = 62068;
  const FINAL_DRAKAN_ROOF_DOOR = Object.freeze({ id: 61628, x: 2506, y: 7387, z: 0 });
  const SIEGE_DRAKAN_AREA_ATTRIBUTE = "quest.the_blood_moon_rises.siege-drakan-area";
  const SIEGE_DRAKAN_COMPLETE = "quest.the_blood_moon_rises.siege-drakan-defeated";
  const SIEGE_DEFENCE_ATTRIBUTE = "quest.the_blood_moon_rises.siege-defence";
  const TOB_CHALLENGE_ATTRIBUTE = "quest.the_blood_moon_rises.tob-challenge";
  const THEATRE_NATIVE_STAGE_ATTRIBUTE = "quest.the_blood_moon_rises.theatre-native-stage";
  const PREP_COMPLETE = "quest.the_blood_moon_rises.preparations-complete";
  const wyrdEncounters = new Map();
  const enteringOldLab = new WeakSet();
  const slepeIvans = new Map();
  const slepeRoys = new Map();
  const paterdomusIvans = new Map();
  /** Players in the Crombwick Manor fight: { scene, foes, allies, trapdoor }. */
  const manorFights = new Map();
  // rsprox_transcripts/239/04288.txt ticks 1491-1654 (myq6 20 -> 26): the ladder's climb (828) and fade (948, alpha 200),
  // a rebuild_region of 13 x 13 chunks, unturned, from (3672, 3304) and the player on (3725, 3356, 0), the foes and Ivan and
  // Veliaf at the tiles below, the corpse and trapdoor locs, track 504; 22 with the copy, 24 and track 557 with the last
  // Vyrewatch down, the allies' change to their talkable forms five ticks on, 26 as the "Ivan departs." box fades.
  const MANOR_SCENE_NAME = "Crombwick Manor fight";
  const MANOR_SOURCE_CHUNK = [459, 413];
  const MANOR_BOUNDS = [[3705, 3745, 3345, 3375, 0], [3705, 3745, 3345, 3375, 1]];
  const MANOR_ENTRY = [3725, 3356, 0];
  /** The tunnel tile under the ladder and the trapdoor (loc-teleports.json: the trapdoor's landing). */
  const MANOR_EXIT = [3727, 9756, 1];
  const MANOR_LADDER = { id: 32642, x: 3726, y: 9756, z: 1 };
  const MANOR_TRAPDOOR_ESCAPE = 61186; // "Escape" / "Quick-escape", there until the manor is clear
  const MANOR_TRAPDOOR_OPEN = 32641; // "Climb-down", from the clear on
  const MANOR_TRAPDOOR_TILE = [3726, 3356, 0];
  const CLIMB_UP_ANIMATION = 828;
  const CLIMB_DOWN_ANIMATION = 827;
  const MANOR_LADDER_FADE_ALPHA = 200;
  const MANOR_FADE_CYCLES = 50;
  const MANOR_FIGHT_TRACK = 504;
  const MANOR_CLEARED_TRACK = 557;
  /** Ticks from the click's handling: the climb and fade out, the minimap off, the copy, the fade back in (tick 1495-1498). */
  const MANOR_TRIP_TICKS = { climb: 1, minimap: 2, move: 3, fadeIn: 4 };
  /** Veliaf's overhead comes two ticks after the copy (1499). */
  const MANOR_ENTRY_LINE_TICKS = 2;
  const MANOR_VYREWATCH = [
    [NpcIdentifiers.VYREWATCH_84, 3727, 3354], [NpcIdentifiers.VYREWATCH_82, 3730, 3357], [NpcIdentifiers.VYREWATCH_83, 3733, 3359],
    [NpcIdentifiers.VYREWATCH_86, 3734, 3356], [NpcIdentifiers.VYREWATCH_85, 3727, 3361],
  ];
  /** The one that goes for the player live: down past the corpse to here first (1498-1501), then along the gap Ivan has left. */
  const MANOR_HUNTER = { id: NpcIdentifiers.VYREWATCH_85, walk: [3727, 3357] };
  /**
   * The tick after the landing (1497) on which each goes for the player; until then it stands where it was placed. From the
   * recording: 82's step is on 1498, 84 leaves its tile on 1505 and 83 comes back in from 1520. Ours: 86, which stood
   * beside Veliaf until it died there (1579), comes with 83, and all of them go for the player and not for Ivan or Veliaf.
   */
  const MANOR_ATTACK_TICKS = [
    [NpcIdentifiers.VYREWATCH_82, 1], [MANOR_HUNTER.id, 5], [NpcIdentifiers.VYREWATCH_84, 8],
    [NpcIdentifiers.VYREWATCH_83, 23], [NpcIdentifiers.VYREWATCH_86, 23],
  ];
  /**
   * The quest's Vyrewatch (16125-16129), here and in the refinery. The monster data has them as the level 87 ones; the cache
   * gives these 90 hitpoints and 105/86/75, each took 90 damage in the recording and swung every 4 ticks. Ours: the max hit,
   * the standard formula for Strength 86, as the Wiki has for the Vyrewatch with that Strength.
   */
  const VYREWATCH_COMBAT = Object.freeze({ hitpoints: 90, attackSpeed: 4, maxHit: 10 });
  const VYREWATCH_LEVELS = [105, 86, 75, 105, 105];
  /**
   * Ivan and Veliaf: fighting form and tile, where they walk from the tick after the landing (1498-1500), the two teleports
   * after the clear (1590, 1591), then the talkable form. Ivan's first tile is the only way to the player's landing tile.
   */
  const MANOR_ALLIES = [
    { combat: NpcIdentifiers.IVAN_STROM_21, at: [3726, 3357], walk: [[3728, 3357]], steps: [[3730, 3357], [3730, 3358]], done: NpcIdentifiers.IVAN_STROM_22 },
    { combat: NpcIdentifiers.VELIAF_HURTZ_21, at: [3731, 3359], walk: [[3731, 3358], [3733, 3356]], steps: [[3731, 3358], [3731, 3359]], done: NpcIdentifiers.VELIAF_HURTZ_22 },
  ];
  const MANOR_ALLIES_TRANSFORM_TICKS = 5;
  /** Corpse locs of the copy: id, tile, rotation. */
  const MANOR_CORPSES = [
    [61235, 3725, 3358, 1], [61242, 3723, 3355, 0], [61246, 3721, 3358, 2], [61237, 3728, 3352, 1], [61245, 3730, 3355, 3],
    [61230, 3729, 3362, 1], [61236, 3724, 3362, 0], [61232, 3716, 3356, 3], [61228, 3736, 3357, 0],
  ];
  /** The "Ivan departs." box (transcript step gzCVlH): fade out on it, 26 and Ivan gone three ticks on, back in a tick later (1637-1641). */
  const IVAN_DEPARTS_STEP = "gzCVlH";
  const IVAN_DEPARTS_TICKS = { minimap: 1, depart: 3, fadeIn: 4 };
  const MINIMAP_STATE_VARBIT = 6719;
  const MINIMAP_OFF = 2;
  const drakanEncounters = new Map();
  const lowerniel = createLowerniel({ api, hit: (fight, amount) => fight.area.hit(fight.player, fight.boss, amount, "") });
  const lowernielEarly = createLowernielEarly({ api, hit: (fight, amount) => fight.area.hit(fight.player, fight.boss, amount, "") });
  const finalEfaritays = new Map();
  const postQuestEfaritays = new Map();
  const finalCutsceneActors = new Map();
  const siegeDrakanEncounters = new Map();
  const siegeAranei = new Map();
  const theatreActors = new Map();
  const gatheringCastleIvans = new Map();
  const gatheringCastleSugadintis = new Map();
  function preparationStoryReady(player) {
    const prep = player?.getAttribute(PREP_ATTRIBUTE) ?? {};
    return prep.introComplete && prep.stewFed && prep.safalaanAnswered && prep.preparationsDiscussed &&
      prep.flail && prep.stakes && prep.stakesConversationComplete && prep.veliafFirstTalkComplete &&
      prep.vanesculaTalkComplete && prep.veliafFollowupComplete;
  }
  function preparationReady(player) {
    return preparationStoryReady(player) && Boolean(player?.getAttribute(PREP_ATTRIBUTE)?.sugadintiReady) &&
      (hasItem(player, PREP.flail) || player?.getEquipment?.()?.contains?.(PREP.flail)) && hasItem(player, PREP.stakes);
  }

  // Publish Quest Helper's captured hideout/preparation sub-progress from the
  // state the quest already models. No stage or hint progress is forced.
  function publishHelperVarbits(player) {
    if (!player) return;
    const sender = player.getPacketSender?.();
    if (typeof sender?.sendVarbit !== "function") return;
    const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
    const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    const refineryProgress = refinery.progress(player);
    const ivanProgress = prep.sugadintiReady || prep.veliafFollowupComplete ||
      prep.vanesculaTalkComplete || prep.veliafFirstTalkComplete || prep.ivanStakesComplete ? 3
      : prep.stakes ? 2 : prep.stakesConversationComplete ? 1 : 0;
    const veliafProgress = prep.veliafFollowupComplete ? 3
      : prep.vanesculaTalkComplete ? 2 : prep.veliafFirstTalkComplete ? 1 : 0;
    const inVampyrium = isInVampyriumRealm(player);
    sender.sendVarbit(IVAN_GIVEN_PICKAXE_VARBIT, refineryProgress.borrowedPickaxe ? 1 : 0);
    // Sarius Guile shows at the graveyard through the start (native stages 2 and 4) and is gone from
    // the hideout search on (6): p1 tick 240 sets 15464 4->6 with 15466 1->0 on the same tick. TSPS
    // spawns the visible child (15839) directly, which has no multivar, so this never hides him here.
    sender.sendVarbit(SARIUS_VIS_VARBIT,
      stage(player) === STAGE.STARTED && nativeStage(STAGE.STARTED, player) < 6 ? 1 : 0);
    // Ivan has mentioned his spare pickaxe only if his line at the tomb blockage actually played
    // (recorded in the refinery progress at the line; p1 tick 2013). Later phases alone do not prove
    // it: bringing your own pickaxe reaches "mined" without the line ever showing.
    sender.sendVarbit(IVAN_MENTIONED_PICKAXE_VARBIT, refineryProgress.mentionedPickaxe ? 1 : 0);
    sender.sendVarbit(IVAN_HIDEOUT_PROGRESS_VARBIT, ivanProgress);
    sender.sendVarbit(VELIAF_HIDEOUT_PROGRESS_VARBIT, veliafProgress);
    sender.sendVarbit(SANGVESTI_SUPPLY_WARNING_VARBIT, hunt.suppliesClaimed ? 1 : 0);
    sender.sendVarbit(IN_VAMPYRIUM_VARBIT, inVampyrium ? 1 : 0);
  }

  function publishHelperVarbitsOnLogin({ player } = {}) {
    publishHelperVarbits(player);
  }

  function publishHelperVarbitsOnStageChange({ player } = {}) {
    publishHelperVarbits(player);
  }
  const hideoutDefense = require("../bmr/HideoutDefense.TheBloodMoonRises")({ api, Scenes, stage: player => stage(player),
    hideoutStage: STAGE.HIDEOUT,
    speech: (player) => startTranscript(api, player, LOWERNIEL_SPEECH_ID, PAGE, "starting-out-lowerniel-s-speech"),
    // The fade after the speech (4288 tick 758) is myq6 12.
    speechOver: (player) => {
      player.setAttribute(HIDEOUT_CUTSCENE_STARTED, true);
      player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.HIDEOUT, player));
    },
    // The landing in the hideout (1068) is myq6 14.
    done: (player) => {
      player.setAttribute(HIDEOUT_DEFENSE_COMPLETE, true);
      advance(player, STAGE.RETURNED);
    },
    // 1072: back in the hideout the player opens the talk with Ivan by themself ("Are you okay, Ivan?").
    landed: (player) => {
      if (stage(player) !== STAGE.RETURNED || player.getDialogueManager?.().getCurrent?.()) return;
      startTranscript(api, player, NpcIdentifiers.IVAN_STROM_13, PAGE, "starting-out-back-at-the-hideout");
    } });
  const CHAPTERS = [
    [STAGE.STARTED, "starting-out"],
    [STAGE.HIDEOUT, "starting-out-in-the-myreque-hideout"],
    [STAGE.RETURNED, "starting-out"],
    [STAGE.SLEPE, "the-truth-hurtz"],
    [STAGE.CASTLE, "escape-from-castle-drakan"],
    [STAGE.ESCAPE, "blood-hunt"],
    [STAGE.BLOOD_HUNT, "blood-hunt"],
    [STAGE.PREPARATIONS, "hallowed-preparations"],
    [STAGE.SIEGE, "drakan-s-siege"],
    [STAGE.THEATRE, "another-night-at-the-theatre"],
    [STAGE.WYRDS, "fighting-wyrds"],
    [STAGE.FINAL, "night-of-the-blood-moon"],
  ];
  const REQUIRED_QUESTS = [
    ["sins_of_the_father", "Sins of the Father"],
    ["a_night_at_the_theatre", "A Night at the Theatre"],
  ];
  const REQUIRED_SKILLS = [
    [Skill.SLAYER, 74, "Slayer"], [Skill.WOODCUTTING, 74, "Woodcutting"],
    [Skill.SMITHING, 72, "Smithing"], [Skill.COOKING, 72, "Cooking"],
    [Skill.FLETCHING, 70, "Fletching"], [Skill.MINING, 66, "Mining"],
    [Skill.HUNTER, 65, "Hunter"], [Skill.CRAFTING, 64, "Crafting"],
    [Skill.HERBLORE, 64, "Herblore"], [Skill.MAGIC, 57, "Magic"],
  ];
  let quest;

  // Private ground-floor fight. As in the other quest fights, the area is at the live temple
  // coordinates: entering it drops the main-world 3484/3485 morphs from the owner's NPC view
  // and exposes only the battle actors. The front-door threshold is included so stepping back
  // one tile does not end the fight.
  class PaterdomusBattleArea extends PrivateArea {
    constructor(owner) {
      super([new Boundary(3408, 3418, 3483, 3494, 0)]);
      this.owner = owner;
    }
    isMulti() { return true; }
    canAttack(attacker, target) {
      const attackerHere = attacker?.getArea?.() === this;
      const targetHere = target?.getArea?.() === this;
      if (attackerHere || targetHere) return attackerHere && targetHere;
      return null;
    }
  }

  /** In the fight, by tile too: NPCs act before a player who has just teleported is taken out of its area. */
  function standsIn(player, area) {
    return player.getArea?.() === area && area.getBoundaries().some(boundary => boundary.inside(player.getLocation()));
  }

  class WyrdEncounterArea extends PrivateArea {
    constructor(owner) {
      super([new Boundary(2944, 3007, 7424, 7487, 0)]);
      this.owner = owner;
    }

    isMulti() { return true; }

    canAttack(attacker, target) {
      const attackerHere = attacker?.getArea?.() === this;
      const targetHere = target?.getArea?.() === this;
      if (attackerHere || targetHere) return attackerHere && targetHere;
      return null;
    }

    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      if (this.isDestroyed()) wyrdEncounters.delete(this);
    }

    process(mobile) {
      if (!mobile?.isNpc?.()) return;
      const encounter = wyrdEncounters.get(this);
      if (!encounter || mobile !== encounter.boss || encounter.finished) return;
      if (mobile.getHitpoints() <= 0 && !encounter.pendingEnding) return;
      const now = World.getProcessCycle();
      if (encounter.lastCycle === now) return;
      encounter.lastCycle = now;
      mobile.setScriptedMovement(true);
      mobile.getCombat().getLastAttack().reset();
      const player = encounter.player;
      if (!standsIn(player, this) || player.getHitpoints() <= 0) return;
      // The Wyrd breaks free several dialogue lines before the opening scene
      // ends. Keep the encounter dormant until the player's final line lands.
      if (!encounter.introComplete) { playWyrdOpening(player, mobile.getId()); return; }

      // Never start or consume a threshold while another conversation owns the
      // chatbox: actual QA shows a walk/attack click cancelling the mandatory
      // 10% scene when it was started underneath the intro.
      if (player.getDialogueManager?.()?.isActive?.()) return;
      // Ours: ticks the fight sat out (a talk on screen) move every waiting event along with them,
      // so the slams and the next attack keep their gaps instead of landing on one tick.
      if (encounter.lastActive && now - encounter.lastActive > 1) shiftWyrdEvents(encounter, now - encounter.lastActive - 1);
      encounter.lastActive = now;
      if (encounter.pendingEnding || encounter.ending) {
        // The 10% scene is mandatory. If a movement/attack cancelled its chatbox
        // before dJZbqF advanced the chapter, reopen it on the next free tick.
        if (stage(player) === STAGE.WYRDS) startWyrdEnding(encounter);
        return;
      }
      const hpPercent = mobile.getHitpoints() / mobile.getMaxHitpoints();
      if (hpPercent <= 0.1) {
        startWyrdEnding(encounter);
        return;
      }

      const loc = player.getLocation();
      const px = loc.getX();
      const py = loc.getY();
      const bx = mobile.getLocation().getX();
      const by = mobile.getLocation().getY();
      const meleeDistance = Math.max(0, bx - px, px - (bx + 2), by - py, py - (by + 2));
      const protection = player.getPrayerActive?.() ?? [];
      const overheadActive = [PrayerHandler.PROTECT_FROM_MAGIC, PrayerHandler.PROTECT_FROM_MISSILES,
        PrayerHandler.PROTECT_FROM_MELEE].some((id) => protection[id] === true);
      const inPools = encounter.poolTiles?.has(`${px},${py}`) === true;

      // Bloody screech pools remain hazardous until the blast clears them. A player
      // who stands on one is hit every cycle, matching the fast repeat damage in-game.
      if (inPools) wyrdDamage(player, mobile, 10 + Math.floor(Math.random() * 11));
      if (encounter.bloodyBlast) {
        const separation = Math.max(0, bx - px, px - (bx + 2), by - py, py - (by + 2));
        if (separation <= encounter.blastRadius) wyrdDamage(player, mobile, 6 + Math.floor(Math.random() * 9));
        if (now >= encounter.blastEndsAt) {
          clearWyrdPools(encounter, false);
          encounter.bloodyBlast = false;
        } else {
          encounter.blastRadius = Math.min(7, encounter.blastRadius + 1);
          clearWyrdLightningLane(encounter, player);
        }
      }

      // Events already started by an earlier attack, each on its captured tick.
      if (encounter.playerLineAt && now >= encounter.playerLineAt) {
        // Two ticks after the Wyrd's threshold shout: the player answers and it
        // throws a harmless tantrum (rsprox_transcripts/239/4288.txt tick 28701).
        player.forceChat?.(encounter.playerLine);
        mobile.performAnimation(new Animation(14021));
        encounter.playerLineAt = 0;
      }
      if (encounter.wallMessageAt && now >= encounter.wallMessageAt) {
        player.sendMessage("You hit the wall behind you painfully.");
        encounter.wallMessageAt = 0;
      }
      if (encounter.wallHitAt && now >= encounter.wallHitAt) {
        // Ours: 6-9 is the range the captures show for the wall hit, a tick after the message.
        wyrdDamage(player, mobile, 6 + Math.floor(Math.random() * 4));
        encounter.wallHitAt = 0;
      }
      if (encounter.bloodyScreechAt && now >= encounter.bloodyScreechAt) {
        // The bloody screech follows its tantrum a tick later (Blood_moon_rises_p5 ticks 412-413).
        encounter.bloodyScreechAt = 0;
        spawnWyrdPools(encounter);
        mobile.performAnimation(new Animation(14025));
        encounter.warning = "bloody-screech";
        encounter.impactAt = now + 3;
      }
      if (encounter.impactAt && now >= encounter.impactAt) {
        const warning = encounter.warning;
        encounter.impactAt = 0;
        encounter.warning = null;
        // Every screech lands three ticks after its animation, and only hurts a
        // player still praying an overhead (Blood_moon_rises_p4 ticks 1623-1626, 1670-1673, 1688-1691).
        if (overheadActive) wyrdScreechHit(encounter, true);
        // 14024 roars twice and hits again a tick later if the overhead is still on
        // (rsprox_transcripts/239/4288.txt ticks 27801-27805).
        if (warning === "double-screech") encounter.secondImpactAt = now + 1;
        if (warning === "bloody-screech") {
          encounter.bloodyBlast = true;
          encounter.blastRadius = 0;
          encounter.blastEndsAt = now + 10;
        }
      }
      if (encounter.secondImpactAt && now >= encounter.secondImpactAt) {
        encounter.secondImpactAt = 0;
        if (overheadActive) wyrdScreechHit(encounter, false);
      }
      for (const slam of encounter.slams) {
        if (!slam.shown && now >= slam.at) {
          // The slam's wave is drawn on its tick and hurts whoever stands on it a tick later
          // (114 slams in rsprox_transcripts/239/4288.txt, Blood_moon_rises_p4 and p5).
          slam.shown = true;
          mobile.performAnimation(new Animation(slam.arm === "right" ? 14022 : 14021));
          slam.caught = wyrdSlamWave(encounter, slam.arm);
        }
        if (now >= slam.at + 1 && slam.caught) {
          // The 17-35 damage is the range of the 52 slam hits the captures show.
          wyrdDamage(player, mobile, 17 + Math.floor(Math.random() * 19));
        }
      }
      encounter.slams = encounter.slams.filter(slam => now < slam.at + 1);

      wyrdAttack(encounter, mobile, player, now, hpPercent, meleeDistance);
      // The Wyrd walks after the player whenever it is not standing for a screech, a slam or lightning.
      if (now >= encounter.standUntil) chaseWyrdTarget(mobile, player, meleeDistance);
      else mobile.getMovementQueue?.()?.reset?.();
    }
  }

  /** The punch gap: 5 ticks, 4 after the 80% shout and 3 after the 55% one. */
  function wyrdPunchGap(encounter) {
    return encounter.thresholdsSeen.has(55) ? 3 : encounter.thresholdsSeen.has(80) ? 4 : 5;
  }

  function wyrdAttack(encounter, mobile, player, now, hpPercent, meleeDistance) {
    if (now < encounter.nextAttackAt) return;
    const step = encounter.sequenceStep;

    // Thresholds are only checked where a half of the cycle begins, on every tick the attack is due:
    // the shout replaces that half, and the cycle starts again with silent punches.
    if (step === 0) {
      const shout = hpPercent <= 0.55 && !encounter.thresholdsSeen.has(55)
        ? { seen: 55, wyrd: "Your blood... I... Hunger!", player: "You can beat this Safalaan!" }
        : hpPercent <= 0.8 && !encounter.thresholdsSeen.has(80)
          ? { seen: 80, wyrd: `${player.getDisplayName?.() ?? player.getUsername()}... Leave!`, player: "No! Safalaan, stay with me!" }
          : null;
      if (shout) {
        if (shout.seen === 55) encounter.thresholdsSeen.add(80);
        encounter.thresholdsSeen.add(shout.seen);
        mobile.performAnimation(new Animation(14023));
        // Over its head and, on the same tick, in the chatbox as its npc_say line, as other bosses' shouts
        // (rsprox_transcripts/239/4288.txt ticks 27865 and 27964; Blood_moon_rises_p4 ticks 1655 and 1821).
        mobile.forceChat?.(shout.wyrd);
        player.getPacketSender?.()?.sendTypedMessage?.(api.core.ChatType.NPC_SAY, shout.wyrd, "Wyrd");
        encounter.playerLine = shout.player;
        encounter.playerLineAt = now + 2;
        encounter.half = "A";
        encounter.arms = [];
        // The next attack is due 6 ticks later (Blood_moon_rises_p4 ticks 1655-1661, 1821-1827).
        encounter.nextAttackAt = now + 6;
        return;
      }
    }

    const bloody = step === 2 && encounter.half === "A" && hpPercent <= 0.5;
    if ((step < 2 || bloody) && meleeDistance > 1) {
      // Out of reach the Wyrd keeps walking for up to 4 ticks after its attack is due, and punches if it
      // gets there. Otherwise it strikes with lightning, which does not count as a punch: the next attack is
      // due after the normal gap (rsprox_transcripts/239/4288.txt ticks 28623-28657: punch, lightning at
      // 28632, 28641 and 28650, punch at 28657). The bloody screech waits for reach the same way (ticks 27981-28006).
      if (now < encounter.nextAttackAt + 4) return;
      mobile.performAnimation(new Animation(14021));
      mobile.performGraphicInSlot?.(2, new Graphic(3852));
      player.performGraphicInSlot?.(2, Graphic.delayed(3866, 10));
      // Ours: 29 is the highest of the 66 lightning hits the captures show.
      queueWyrdCombatHit(encounter, api.core.CombatType.MAGIC, 29);
      // It stands on the lightning's tick and the next (ticks 27860-27862, 28632-28634). Each standUntil is a tick
      // before the first step: the route set on that tick is walked at the start of the next NPC tick.
      encounter.standUntil = now + 1;
      encounter.nextAttackAt = now + (step < 2 ? wyrdPunchGap(encounter) : 5);
      return;
    }

    if (step < 2) {
      const rightArm = Math.random() < 0.5;
      mobile.performAnimation(new Animation(rightArm ? 14018 : 14019));
      // Only the second half's punches come with a shout: "Grah!" with the
      // right arm, "Ragh!" with the left (Blood_moon_rises_p4 ticks 1526-1575).
      if (encounter.half === "B") {
        mobile.forceChat?.(rightArm ? "Grah!" : "Ragh!");
        encounter.arms.push(rightArm ? "right" : "left");
      }
      const meleeProtected = (player.getPrayerActive?.() ?? [])[PrayerHandler.PROTECT_FROM_MELEE] === true;
      queueWyrdCombatHit(encounter, api.core.CombatType.MELEE, 30, meleeProtected ? 1 / 3 : 1);
      if (!stepPlayerBack(player, mobile)) {
        encounter.wallMessageAt = now + 1;
        encounter.wallHitAt = now + 2;
      }
      encounter.sequenceStep++;
      // A screech comes 5 ticks after the second punch.
      encounter.nextAttackAt = now + (encounter.sequenceStep === 2 ? 5 : wyrdPunchGap(encounter));
      return;
    }

    encounter.sequenceStep = 0;
    if (encounter.half === "A") {
      encounter.half = "B";
      encounter.arms = [];
      if (bloody) {
        // At half health the first half ends in a bloody screech instead. The Wyrd stands until
        // 14 ticks after its tantrum (Blood_moon_rises_p5 ticks 412-426).
        mobile.performAnimation(new Animation(14021));
        encounter.bloodyScreechAt = now + 1;
        encounter.nextAttackAt = now + 21;
        encounter.standUntil = now + 13;
      } else {
        // It stands for 7 ticks after 14024 (rsprox_transcripts/239/4288.txt ticks 27801-27808).
        mobile.performAnimation(new Animation(14024));
        encounter.warning = "double-screech";
        encounter.impactAt = now + 3;
        encounter.nextAttackAt = now + 9;
        encounter.standUntil = now + 6;
      }
      return;
    }
    // The second half ends in a screech and a double slam. The slams use the arms of the two shouted
    // punches in order, 14018 giving 14022 and 14019 giving 14021 (57 of 57 double slams in
    // rsprox_transcripts/239/4288.txt, Blood_moon_rises_p4 and p5). The Wyrd stands until 11 ticks
    // after the screech (ticks 27821-27832).
    encounter.half = "A";
    mobile.performAnimation(new Animation(14023));
    encounter.warning = "screech";
    encounter.impactAt = now + 3;
    const arms = encounter.arms;
    encounter.arms = [];
    [7, 9].forEach((delay, index) => {
      // Ours: an arm the cycle lost (none shouted) is picked at random.
      const arm = arms[index] ?? (Math.random() < 0.5 ? "left" : "right");
      encounter.slams.push({ at: now + delay, arm, shown: false, caught: false });
    });
    encounter.nextAttackAt = now + 13;
    encounter.standUntil = now + 10;
  }

  /** A fresh route to the player every tick, round the block in the middle of the room; none once in reach. */
  function chaseWyrdTarget(boss, player, meleeDistance) {
    const queue = boss.getMovementQueue?.();
    if (!queue) return;
    queue.reset();
    if (meleeDistance > 1) api.core.PathFinder.calculateSmartPursuit(boss, player);
  }

  /** Ours: ticks the fight sat out move every waiting event along with them. */
  function shiftWyrdEvents(encounter, ticks) {
    for (const key of ["nextAttackAt", "impactAt", "secondImpactAt", "playerLineAt", "wallMessageAt", "wallHitAt",
      "bloodyScreechAt", "standUntil", "blastEndsAt"]) {
      if (encounter[key] && encounter[key] !== Number.MAX_SAFE_INTEGER) encounter[key] += ticks;
    }
    for (const slam of encounter.slams) slam.at += ticks;
  }

  /**
   * A screech hit on a player praying an overhead: 18-23 damage, Prayer drained by half the hit rounded down, and
   * 13948 on each hit (rsprox_transcripts/239/4288.txt ticks 27804-27805: 20 and 18 take 10 and 9 points;
   * Blood_moon_rises_p4 tick 1691 and p5 tick 223: 23 takes 11). The 16 at p5 tick 1020 (8 Prayer) is not one of
   * these hits, and it was not cut by the Hitpoints left (29 after tick 1019): it is the bloody screech's next
   * pulse a tick after its first hit, with 13948 and no message (14025 at tick 1016, 21 with the message at 1019).
   */
  function wyrdScreechHit(encounter, first) {
    const { player, boss } = encounter;
    // The 18-23 damage is the range of the screech hits the captures show
    // (rsprox_transcripts/239/4288.txt ticks 27804-27805, Blood_moon_rises_p4 ticks 1626, 1673, 1691), the bloody
    // screech's first hit included (p5 ticks 1019, 1296 and 1346: 21, 23 and 22).
    let damage = 18 + Math.floor(Math.random() * 6);
    if (hasWyrdEarProtection(player)) damage = Math.ceil(damage / 2);
    wyrdDamage(player, boss, damage);
    player.getSkillManager?.()?.decreaseCurrentLevel?.(Skill.PRAYER, Math.floor(damage / 2), 0);
    player.performAnimation?.(new Animation(13948));
    if (!first) return;
    player.sendMessage("<col=ff0000>The Wyrd's screech disrupts your concentration!");
    player.getCombat()?.setAttackDelay?.(3);
  }

  function wyrdDamage(player, source, damage) {
    if (damage <= 0) return;
    player.getCombat().getHitQueue().addPendingDamage([
      new HitDamage(damage, HitMask.RED).setSource(source),
    ]);
  }

  function allowWyrdHitThroughPrayer(event) {
    const { attacker, target } = event ?? {};
    const area = attacker?.getArea?.();
    const encounter = area && wyrdEncounters.get(area);
    if (encounter?.boss === attacker && encounter.player === target) event.bypassProtectionPrayer = true;
  }

  /**
   * A combat-engine hit from the Wyrd, rolled as usual. A punch is the melee attack's own hit. The lightning is the magic
   * attack's roll without a spell's flight: it lands a tick after the strike however far away the player stands
   * (66 of 66 strikes in rsprox_transcripts/239/4288.txt and Blood_moon_rises_p5, e.g. 4288 ticks 27860-27861 at 4 tiles
   * and 29216-29217 at 6).
   */
  function queueWyrdCombatHit(encounter, type, maxDamage, multiplier = 1) {
    const { boss, player } = encounter;
    const hit = type === api.core.CombatType.MAGIC
      ? new api.core.PendingHit(boss, player, api.core.CombatFactory.MAGIC_COMBAT,
        { delay: 1, handleAfterHitEffects: true, ordinary: true })
      : api.core.CombatFactory.MELEE_COMBAT.hits(boss, player)[0];
    if (!hit) return;
    hit.changeRolls((rolled) => Math.min(maxDamage, rolled) * multiplier);
    api.core.CombatFactory.addPendingHit(hit);
  }

  function inWyrdFight(player) {
    const area = player.getAttribute(WYRD_AREA_ATTRIBUTE);
    return area != null && player.getArea?.() === area;
  }

  function hasWyrdEarProtection(player) {
    const head = player.getEquipment?.()?.get?.(Equipment.HEAD_SLOT)?.getId?.();
    if (Object.entries(ItemIdentifiers).some(([name, id]) =>
      id === head && (name.includes("EARMUFFS") || name.includes("SLAYER_HELMET")))) return true;
    const helmet = { player, worn: null }; // a league relic's helmet, unworn
    api.emitCustomEvent("slayer:helmet", helmet);
    return helmet.worn !== null;
  }

  /**
   * The way the Wyrd turns to a player, from the middle of its 3x3: along the axis the player is further out on. On a
   * diagonal it turns along y when the player is north-east or south-west of it, and along x when north-west or
   * south-east. That gives all 266 punch pushes in rsprox_transcripts/239/4288.txt, Blood_moon_rises_p4 and p5
   * (north-east pushed north: 4288 ticks 27842, 28657, 28869, p5 252, 857; south-east pushed east: 4288 tick 27874,
   * p4 2522) and the facing of all 114 slams, read from where the player stood before their own step that tick
   * (p4 tick 2232: south to a player south-west; p5 742: north to one north-east; p5 2255: east to one south-east).
   * Ours: east for a player on the middle tile; no push from the south-west or north-west corner is recorded.
   */
  function wyrdFacing(boss, x, y) {
    const rx = x - (boss.getLocation().getX() + 1);
    const ry = y - (boss.getLocation().getY() + 1);
    const alongY = Math.abs(ry) > Math.abs(rx) || (Math.abs(ry) === Math.abs(rx) && rx * ry > 0);
    return alongY ? [0, Math.sign(ry)] : [Math.sign(rx) || 1, 0];
  }

  /**
   * A punch pushes the player one tile straight away from the Wyrd, never diagonally (wyrdFacing). The push is
   * taken in the Wyrd's turn, ahead of the player's own: they stand on the new tile on the punch's tick, and the
   * route they are walking, or click that tick, goes on from it on the next (rsprox_transcripts/239/4288.txt ticks
   * 29006-29007 and 29011-29012).
   */
  function stepPlayerBack(player, boss) {
    const [dx, dy] = wyrdFacing(boss, player.getLocation().getX(), player.getLocation().getY());
    const queue = player.getMovementQueue?.();
    if (!queue?.canWalk?.(dx, dy)) return false;
    player.setLocation(player.getLocation().transform(dx, dy));
    queue.holdStepsFor(1);
    return true;
  }

  function sendWyrdGraphic(player, id, x, y, z) {
    player.getPacketSender?.()?.sendGraphic?.(new Graphic(id), new Location(x, y, z));
  }

  function spawnWyrdPools(encounter) {
    const { boss, player } = encounter;
    const bx = boss.getLocation().getX();
    const by = boss.getLocation().getY();
    const z = boss.getLocation().getZ();
    encounter.poolTiles = new Set();
    // Five visible layers surround the Wyrd; the two-tile gap keeps the
    // footprint and its immediately adjacent attack tiles clear.
    for (let radius = 2; radius <= 6; radius++) {
      const minX = bx - radius;
      const maxX = bx + 2 + radius;
      const minY = by - radius;
      const maxY = by + 2 + radius;
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          if (x !== minX && x !== maxX && y !== minY && y !== maxY) continue;
          const key = `${x},${y}`;
          encounter.poolTiles.add(key);
          sendWyrdGraphic(player, 3856, x, y, z);
        }
      }
    }
  }

  function clearWyrdLightningLane(encounter, player) {
    const { boss } = encounter;
    const bx = boss.getLocation().getX();
    const by = boss.getLocation().getY();
    const z = boss.getLocation().getZ();
    const px = player.getLocation().getX();
    const py = player.getLocation().getY();
    // The lightning opens a lane away from the player's side of the Wyrd,
    // which is the escape route shown in the quest guide's bloody-screech clip.
    const dx = Math.sign(px - (bx + 1));
    const dy = Math.sign(py - (by + 1));
    for (let step = 2; step <= 6; step++) {
      const x = Math.abs(px - (bx + 1)) >= Math.abs(py - (by + 1))
        ? (dx < 0 ? bx - step : bx + 2 + step) : bx + 1;
      const y = Math.abs(px - (bx + 1)) >= Math.abs(py - (by + 1))
        ? by + 1 : (dy < 0 ? by - step : by + 2 + step);
      const key = `${x},${y}`;
      if (!encounter.poolTiles.delete(key)) continue;
      sendWyrdGraphic(player, 3861, x, y, z);
    }
  }

  function clearWyrdPools(encounter, animate = true) {
    if (!encounter.poolTiles) return;
    const z = encounter.boss.getLocation().getZ();
    for (const tile of encounter.poolTiles) {
      const [x, y] = tile.split(",").map(Number);
      if (animate) sendWyrdGraphic(encounter.player, 3860, x, y, z);
    }
    encounter.poolTiles.clear();
  }

  /**
   * One slam's wave: the 3x3 and every open tile on the arm's side of the Wyrd, seen the way it faces the player,
   * up to 6 tiles from its middle, the centre line included. 14022 is the right arm, 14021 the left. The wave is
   * drawn with spotanim 3588, 5 client cycles later per tile of distance (rsprox_transcripts/239/4288.txt tick 27828).
   * The hit reaches the whole half of the room on that side: in 109 of the 114 slams in 4288, Blood_moon_rises_p4 and p5
   * that rule says who was hit a tick later, at up to 10 tiles (4288 tick 27960); the other 5 had the player level with the
   * Wyrd's middle, where it is not clear which way it faced. Returns whether the player is caught.
   * Ours: the wave is drawn up to 6 tiles, as in 102 of the 114; the other 12 drew 7-19 tiles by a rule not known.
   */
  function wyrdSlamWave(encounter, arm) {
    const { boss, player } = encounter;
    const bx = boss.getLocation().getX();
    const by = boss.getLocation().getY();
    const z = boss.getLocation().getZ();
    const cx = bx + 1;
    const cy = by + 1;
    const px = player.getLocation().getX();
    const py = player.getLocation().getY();
    const facing = wyrdFacing(boss, px, py);
    const right = [facing[1], -facing[0]];
    const side = arm === "right" ? right : [-right[0], -right[1]];
    const area = boss.getArea?.() ?? null;
    for (let x = cx - 6; x <= cx + 6; x++) {
      for (let y = cy - 6; y <= cy + 6; y++) {
        const distance = Math.abs(x - cx) + Math.abs(y - cy);
        const inside = Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1;
        if (!inside && (distance > 6 || (x - cx) * side[0] + (y - cy) * side[1] < 0)) continue;
        const tile = new Location(x, y, z);
        if (!inside && api.core.RegionManager?.blocked?.(tile, area)) continue;
        const delay = inside ? (distance === 0 ? 0 : 2) : distance * 5;
        player.getPacketSender?.()?.sendGraphic?.(delay ? Graphic.delayed(3588, delay) : new Graphic(3588), tile);
      }
    }
    const underWyrd = Math.abs(px - cx) <= 1 && Math.abs(py - cy) <= 1;
    return underWyrd || (px - cx) * side[0] + (py - cy) * side[1] >= 0;
  }

  class DrakanEncounterArea extends PrivateArea {
    constructor(owner, mode = "final", player = null) {
      // The final arena, plus the column the four eastern portals (2x2, at x 2515) stand in: an NPC outside every
      // boundary leaves the private area and the player stops seeing it.
      super(mode === "first-blood"
        ? [new Boundary(FIRST_BLOOD_ARENA.minX, FIRST_BLOOD_ARENA.maxX,
          FIRST_BLOOD_ARENA.minY, FIRST_BLOOD_ARENA.maxY, FIRST_BLOOD_ARENA.z)]
        : [new Boundary(2495, 2514, 7823, 7853, 3), new Boundary(2515, 2516, 7832, 7845, 3)]);
      this.owner = owner;
      this.mode = mode;
      this.player = player;
    }
    isMulti() { return true; }
    canAttack(attacker, target) {
      if (firstBloodEscapeDue(this.player)) return false; // Vanescula has him bound: nobody fights on
      if (drakanEncounters.get(this)?.lw?.untargetable) return false;
      const attackerHere = attacker?.getArea?.() === this;
      const targetHere = target?.getArea?.() === this;
      if (attackerHere || targetHere) return attackerHere && targetHere;
      return null;
    }
    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      if (this.isDestroyed()) drakanEncounters.delete(this);
    }
    process(mobile) {
      if (!mobile?.isNpc?.()) return;
      const fight = drakanEncounters.get(this);
      if (!fight || mobile !== fight.boss || fight.finished || mobile.getHitpoints() <= 0) return;
      const now = World.getProcessCycle();
      if (fight.lastCycle === now) return;
      fight.lastCycle = now;
      if (fight.mode !== "first-blood") mobile.setScriptedMovement(true);
      mobile.getCombat().getLastAttack().reset();
      const player = fight.player;
      if (!standsIn(player, this) || player.getHitpoints() <= 0 || fight.ending) return;
      if (fight.mode === "first-blood") {
        if (mobile.getHitpoints() <= fight.thresholdHp && !fight.thresholdStarted) {
          fight.thresholdStarted = true;
          fight.ending = true;
          const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
          player.setAttribute(HUNT_ATTRIBUTE, { ...hunt, firstBloodThresholdReached: true, nativeStage: 92 });
          player.getPacketSender()?.sendVarbit?.(15464, 92);
          // A blow already on its way would close the talk.
          player.getCombat?.()?.getHitQueue?.()?.clear?.();
          player.getCombat?.()?.reset?.();
          playFirstBloodEscape(player);
          return;
        }
        lowernielEarly.process(fight, now);
        return;
      }
      lowerniel.process(fight, now);
    }
    hit(player, source, damage, message) {
      if (message) player.sendMessage(message);
      player.getCombat().getHitQueue().addPendingDamage([
        new HitDamage(damage, HitMask.RED).setSource(source),
      ]);
    }
  }

  class SiegeDrakanArea extends PrivateArea {
    constructor(owner) {
      super([new Boundary(3155, 3181, 7823, 7863, 1)]);
      this.owner = owner;
    }
    isMulti() { return true; }
    canAttack(attacker, target) {
      const attackerHere = attacker?.getArea?.() === this;
      const targetHere = target?.getArea?.() === this;
      if (attackerHere || targetHere) return attackerHere && targetHere;
      return null;
    }
    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      if (this.isDestroyed()) siegeDrakanEncounters.delete(this);
    }
    process(mobile) {
      if (!mobile?.isNpc?.()) return;
      const fight = siegeDrakanEncounters.get(this);
      if (!fight || mobile !== fight.boss || fight.finished || mobile.getHitpoints() <= 0) return;
      const now = World.getProcessCycle();
      if (fight.lastCycle === now) return;
      fight.lastCycle = now;
      mobile.setScriptedMovement(true);
      mobile.getCombat().getLastAttack().reset();
      const player = fight.player;
      if (!standsIn(player, this) || player.getHitpoints() <= 0) return;
      if (fight.ending || mobile.getHitpoints() <= fight.thresholdHp) {
        fight.ending = true;
        playSiegeDrakanEnding(player, mobile.getId());
        return;
      }
      lowernielEarly.process(fight, now);
    }
    hit(player, source, damage, message) {
      if (message) player.sendMessage(message);
      player.getCombat().getHitQueue().addPendingDamage([
        new HitDamage(damage, HitMask.RED).setSource(source),
      ]);
    }
  }

  function startDrakanBattle(player) {
    if (stage(player) !== STAGE.FINAL || player.getAttribute(DRAKAN_DEATH_CONFIRMED) ||
      player.getAttribute(DRAKAN_ENCOUNTER_COMPLETE)) return false;
    shots.stop(player);
    // The roof monologue shot ends here: its staging actor goes and the camera resets.
    const existing = player.getAttribute(DRAKAN_AREA_ATTRIBUTE);
    if (existing && existing.isDestroyed?.() !== true) return true;
    const area = new DrakanEncounterArea(player.getUsername?.());
    const boss = api.spawnNpc({ id: FINAL_DRAKAN_ID, x: 2511, y: 7838, z: 3,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!boss) { player.sendMessage("Lowerniel could not be reached. Return to the northern chamber door."); return false; }
    boss.setMultiCombat?.(true);
    boss.setMaxHitpoints(3000);
    boss.setHitpoints(3000);
    area.enter(player);
    area.enter(boss);
    player.setAttribute(DRAKAN_AREA_ATTRIBUTE, area);
    player.moveTo(new Location(2502, 7838, 3));
    drakanEncounters.set(area, { area, boss, player, phase: 1, special: null, lastCycle: -1,
      impactAt: 0, warning: null, markedX: 2502, markedY: 7838, lungeIndex: 0, lungeCycles: 0,
      deathConfirmed: false, ending: false, finished: false });
    return true;
  }

  function handleFinalDrakanDodgeRoute(event) {
    const area = event?.player?.getArea?.();
    const fight = area && drakanEncounters.get(area);
    const siegeFight = area && siegeDrakanEncounters.get(area);
    return handleDrakanDodgeRoll(event, fight, api.core) || lowerniel.onWalkRoute(event, fight) ||
      lowernielEarly.onWalkRoute(event, fight) || lowernielEarly.onWalkRoute(event, siegeFight);
  }

  function openFinalSupplyShop(player) {
    if (!player || stage(player) !== STAGE.FINAL) return false;
    // The supply chest is the cache-owned vampyrium consumables omnishop. This
    // flag records that the player has checked/opened the supplies for the roof
    // warning; it never blocks opening the shop again or buying more.
    player.setAttribute(DRAKAN_SUPPLY_ATTRIBUTE, true);
    const request = { player, shop: FINAL_SUPPLY_SHOP_ROW, handled: false };
    api.emitCustomEvent("omnishop:open", request);
    return request.handled === true;
  }

  function openVampyriumSupplies(player) {
    if (stage(player) === STAGE.FINAL) return openFinalSupplyShop(player);
    const request = { player, shop: FINAL_SUPPLY_SHOP_ROW, handled: false };
    api.emitCustomEvent("omnishop:open", request);
    return request.handled === true;
  }

  /**
   * The tent of the forest camp and of the first fight with Lowerniel (rsprox 4288): Search asks what to do (ticks
   * 19131, 19547, 19576), Take-supplies opens the shop at once (ticks 18940, 19561). 4288 is the only
   * recording of it I found, and Deposit isn't used in it: it opens the deposit box, as Search's second answer does.
   */
  function handleShelterRemains(event) {
    const player = event?.player;
    if (!player || event.objectId !== SHELTER_REMAINS) return false;
    event.handled = true;
    const option = String(event.option ?? "").toLowerCase();
    if (option === "take-supplies") openVampyriumSupplies(player);
    else if (option === "deposit") api.emitCustomEvent("bank:open-deposit-box", { player });
    else startTranscript(api, player, 0, PAGE, "night-of-the-blood-moon-searching-the-supply-chest");
    return true;
  }

  /**
   * The palace kitchen's table (rsprox 4288): "You should collect some supplies from the kitchen if needed" is
   * Sugadinti's last line before the siege, and until then it only says so (ticks 21665, 21812, 22619, 22940). The shop
   * opens after that talk (22983) and during the siege (24589, 24998 and 25457).
   */
  function handleSupplyTable(event) {
    const player = event?.player;
    if (!player || event.objectId !== SUPPLY_TABLE) return false;
    event.handled = true;
    const sent = stage(player) === STAGE.PREPARATIONS && player.getAttribute(PREP_ATTRIBUTE)?.sugadintiReady;
    if (sent || stage(player) === STAGE.SIEGE) { openVampyriumSupplies(player); return true; }
    const { DialogueChainBuilder, DoubleItemStatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new DoubleItemStatementDialogue(0,
      ItemIdentifiers.PUTRID_STICKY_POTION_4_, ItemIdentifiers.MYSTERIOUS_JERKY,
      "There are various supplies on the table, but you leave them as you don't need them right now.")));
    return true;
  }

  function handleFinalDrakanSupplyChest(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const ids = [event?.objectId, event?.definition?.id];
    const option = String(event?.option ?? "").toLowerCase();
    if (!player || !ids.some(id => id === FINAL_DRAKAN_SUPPLY_CHEST.id || id === 61765) ||
      x !== FINAL_DRAKAN_SUPPLY_CHEST.x || y !== FINAL_DRAKAN_SUPPLY_CHEST.y || z !== FINAL_DRAKAN_SUPPLY_CHEST.z ||
      !["search", "take-supplies"].includes(option)) return false;
    event.handled = true;
    if (quest.isComplete(player) || stage(player) !== STAGE.FINAL) {
      player.sendMessage("The chest's Vampyrium supplies are only for the final pursuit of Lowerniel.");
      return true;
    }
    if (option === "search") {
      // Captured oploc1: Search opens the two-option useful-supplies menu and
      // sets the final-fight supply warning bit before the choice is made.
      player.setAttribute(DRAKAN_SUPPLY_ATTRIBUTE, true);
      player.getPacketSender?.().sendVarbit?.(15480, 1);
      startTranscript(api, player, 0, PAGE, "night-of-the-blood-moon-searching-the-supply-chest");
      return true;
    }
    // Captured oploc2: Take-supplies opens the real omnishop directly.
    openFinalSupplyShop(player);
    return true;
  }

  function handleFinalDrakanRoofDoor(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const ids = [event?.objectId, event?.definition?.id];
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.FINAL ||
      !ids.includes(FINAL_DRAKAN_ROOF_DOOR.id) || x !== FINAL_DRAKAN_ROOF_DOOR.x ||
      y !== FINAL_DRAKAN_ROOF_DOOR.y || z !== FINAL_DRAKAN_ROOF_DOOR.z ||
      String(event?.option ?? "").toLowerCase() !== "enter") return false;
    event.handled = true;
    if (!player.getAttribute(DRAKAN_SUPPLY_ATTRIBUTE)) {
      startTranscript(api, player, 0, PAGE,
        "night-of-the-blood-moon-attempting-to-enter-the-northern-door-without-searching-the-supply-chest");
      return true;
    }
    if (!hasItem(player, ItemIdentifiers.HALLOWED_FLAIL) &&
      !player.getEquipment?.()?.contains?.(ItemIdentifiers.HALLOWED_FLAIL)) {
      player.sendMessage("The Hallowed flail Efaritay gave you is needed to fight Lowerniel in Vampyrium.");
      return true;
    }
    startTranscript(api, player, 0, PAGE, "night-of-the-blood-moon-entering-the-northern-door");
    shots.playBeat(player, "roofMonologue");
    return true;
  }

  function handleFinalDrakanHit(event) {
    const npc = event?.npc;
    const fight = npc && drakanEncounters.get(npc.getArea?.());
    const hit = event?.hit;
    if (!fight || fight.mode === "first-blood" || npc !== fight.boss || fight.ending || !hit) return;
    // After a perfect follow-up dodge the player's next damaging hit lands the punish (Wiki: 155/80);
    // another attacker's hit, or a miss, does not spend it. Unspent punish clears at phase-out.
    if ((fight.lw?.punish ?? 0) > 0 && hit.getAttacker?.() === fight.player) {
      const part = (hit.getHits?.() ?? [])[0];
      if (part && (part.getDamage?.() ?? 0) > 0) { part.setDamage(fight.lw.punish); fight.lw.punish = 0; hit.updateTotalDamage?.(); return; }
    }
    // The Wiki records a 26–28 damage ceiling per hit in the final duel.
    for (const part of hit.getHits?.() ?? []) {
      const damage = part.getDamage?.() ?? 0;
      if (damage > 28) part.setDamage(28);
    }
    hit.updateTotalDamage?.();
  }

  function handleFirstBloodHit(event) {
    const npc = event?.npc;
    const hit = event?.hit;
    const attacker = hit?.getAttacker?.();
    const fight = npc && drakanEncounters.get(npc.getArea?.());
    if (!fight || fight.mode !== "first-blood" || fight.ending || !hit) return;
    if (npc !== fight.boss) {
      // Ours: rsprox 4288 shows his hits landing on Vanescula and her apparently healed back. Keeping them at
      // zero keeps her up without modelling that.
      if (!fight.damageUnlocked && fight.allies?.includes(npc) && attacker === fight.boss) {
        for (const part of hit.getHits?.() ?? []) part.setDamage(0);
        hit.updateTotalDamage?.();
      }
      return;
    }
    if (!fight.damageUnlocked && attacker?.isPlayer?.()) {
      for (const part of hit.getHits?.() ?? []) if ((part.getDamage?.() ?? 0) > 0) part.setDamage(0);
      hit.updateTotalDamage?.();
      return;
    }
    // The recorded First Blood escape begins at 2,550 HP after 450 damage.
    // Clamp the final hit so a high-damage roll cannot skip that cutscene.
    let remaining = Math.max(0, npc.getHitpoints() - fight.thresholdHp);
    for (const part of hit.getHits?.() ?? []) {
      const damage = part.getDamage?.() ?? 0;
      if (damage <= 0) continue;
      const allowed = Math.min(remaining, damage);
      if (allowed < damage) part.setDamage(allowed);
      remaining -= allowed;
    }
    hit.updateTotalDamage?.();
  }

  function setBloodHuntNativeStage(player, value) {
    const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    player.setAttribute(HUNT_ATTRIBUTE, { ...hunt, nativeStage: value });
    player.getPacketSender()?.sendVarbit?.(15464, value);
  }

  function startFirstBloodEncounter(player) {
    if (!player || stage(player) !== STAGE.BLOOD_HUNT ||
      !player.getAttribute(HUNT_ATTRIBUTE)?.drawbridgeRepaired ||
      player.getAttribute(FIRST_BLOOD_DEFEATED_ATTRIBUTE)) return false;
    const existing = player.getAttribute(FIRST_BLOOD_AREA_ATTRIBUTE);
    if (existing && existing.isDestroyed?.() !== true) return true;
    const area = new DrakanEncounterArea(player.getUsername?.(), "first-blood", player);
    const boss = api.spawnNpc({ id: NpcIdentifiers.LOWERNIEL_DRAKAN_20,
      x: 2710, y: 7840, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!boss) {
      player.sendMessage("Lowerniel could not be reached. Speak to Vanescula to begin the crossing again.");
      return false;
    }
    boss.setMultiCombat?.(true);
    boss.setFlag?.("combat:no-retaliate", true);
    boss.setMaxHitpoints(3000);
    boss.setHitpoints(3000);
    const vanescula = api.spawnNpc({ id: NpcIdentifiers.VANESCULA_DRAKAN_20,
      x: 2709, y: 7840, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    const veliaf = api.spawnNpc({ id: NpcIdentifiers.VELIAF_HURTZ_25,
      x: 2709, y: 7841, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    area.enter(player);
    area.enter(boss);
    if (vanescula) area.enter(vanescula);
    if (veliaf) area.enter(veliaf);
    player.setAttribute(FIRST_BLOOD_AREA_ATTRIBUTE, area);
    player.moveTo(new Location(2712, 7840, 0));
    const fight = { mode: "first-blood", area, boss, player, veliaf, allies: [vanescula, veliaf].filter(Boolean),
      thresholdHp: 2550, thresholdStarted: false, damageUnlocked: false, lungesDodged: 0,
      lastCycle: -1, ending: false, finished: false };
    drakanEncounters.set(area, fight);
    boss.getCombat?.()?.attack?.(vanescula ?? player);
    for (const ally of fight.allies) ally.getCombat?.()?.attack?.(boss);
    setBloodHuntNativeStage(player, 90);
    return true;
  }

  function cleanupFirstBloodEncounter({ player }) {
    const area = player?.getAttribute(FIRST_BLOOD_AREA_ATTRIBUTE);
    const fight = area && drakanEncounters.get(area);
    if (!fight || fight.mode !== "first-blood") {
      if (area && player.getArea?.() === area) area.leave(player, false); // the talk alone, after a login
      if (player) player.setAttribute(FIRST_BLOOD_AREA_ATTRIBUTE, null);
      return;
    }
    fight.finished = true;
    lowernielEarly.cleanup(fight);
    for (const actor of [fight.boss, ...(fight.allies ?? [])]) if (actor) api.removeNpc(actor);
    area.leave(player, false);
    drakanEncounters.delete(area);
    player.setAttribute(FIRST_BLOOD_AREA_ATTRIBUTE, null);
  }

  /** Lowerniel is hurt enough and bound, and the group has not fled into the forest yet. */
  function firstBloodEscapeDue(player) {
    if (!player || stage(player) !== STAGE.BLOOD_HUNT) return false;
    const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    return Boolean(hunt.firstBloodThresholdReached) && !hunt.firstBloodDefeated;
  }

  /** The player lives, isn't teleporting away and has no talk open: one that is the only way on may open again. */
  function talkClosed(player) {
    return player.getHitpoints() > 0 && !player.isTeleportingReturn?.() && !player.getDialogueManager?.()?.isActive?.();
  }

  /** "Now's our chance!": the only way on, so it opens again whenever it closes before its last line. */
  function playFirstBloodEscape(player) {
    if (!firstBloodEscapeDue(player) || player.getDialogueManager?.()?.isActive?.()) return;
    startTranscript(api, player, NpcIdentifiers.LOWERNIEL_DRAKAN_2, PAGE, "blood-hunt-after-dealing-enough-damage-to-lowerniel");
  }

  /** Out of the forest, and the ambush there has not been played to its last step. */
  function forestAmbushDue(player) {
    if (!player || stage(player) !== STAGE.BLOOD_HUNT || sotfaForest.state(player)) return false;
    const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    return Boolean(hunt.firstBloodThresholdReached && hunt.firstBloodDefeated) && !hunt.firstBloodFleeDialogueComplete;
  }

  function playForestAmbush(player) {
    return startTranscript(api, player, NpcIdentifiers.LOWERNIEL_DRAKAN_2, PAGE, "blood-hunt-fleeing-through-the-woods");
  }

  /** The bridge has fallen: its doors stay shut, and this talk is what leads back into the hall. */
  function resumeFallBack(player) {
    if (stage(player) !== STAGE.SIEGE || hallDefenceState(player).phase !== "fall-back") return;
    routes.bridgeFallback(player);
    startTranscript(api, player, NpcIdentifiers.SAREI_5, PAGE, "drakan-s-siege-upon-reaching-0-defender-integrity");
  }

  /** The talks in Vampyrium that are the only way on: each opens again whenever something closes it before its last step. */
  function processVampyriumTalks({ player }) {
    if (!player || ![STAGE.BLOOD_HUNT, STAGE.PREPARATIONS, STAGE.SIEGE].includes(stage(player))) return;
    if (!talkClosed(player) || !isInVampyriumRealm(player)) return;
    if (firstBloodEscapeDue(player)) playFirstBloodEscape(player);
    else if (forestAmbushDue(player)) playForestAmbush(player);
    else if (stage(player) === STAGE.PREPARATIONS) resumePreparationIntro({ player });
    else resumeFallBack(player);
  }

  /** After a login in the arena's woods the talk gets the arena back, out of the feral vyres' reach (live plays it as a cutscene). */
  function enterFirstBloodEscape(player) {
    const { x, y, z } = eventTile({ location: player.getLocation() }), arena = FIRST_BLOOD_ARENA;
    const existing = player.getAttribute(FIRST_BLOOD_AREA_ATTRIBUTE);
    if (z !== arena.z || x < arena.minX || x > arena.maxX || y < arena.minY || y > arena.maxY ||
      (existing && existing.isDestroyed?.() !== true)) return;
    const area = new DrakanEncounterArea(player.getUsername?.(), "first-blood", player);
    area.enter(player);
    player.setAttribute(FIRST_BLOOD_AREA_ATTRIBUTE, area);
  }

  function recoverFirstBloodEncounter({ player }) {
    if (!player || stage(player) !== STAGE.BLOOD_HUNT) return;
    const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    if (hunt.firstBloodThresholdReached) {
      if (!hunt.firstBloodDefeated) {
        enterFirstBloodEscape(player);
        playFirstBloodEscape(player);
      } else if (sotfaForest.resume(player)) {
        return;
      } else if (forestAmbushDue(player)) {
        // The threshold transcript ends in a second, separately-started scene.
        // Resume it if a logout or a death came after cleanup, up to its last line (native 98).
        playForestAmbush(player);
      }
      return;
    }
    if (Number(hunt.nativeStage) === 90) {
      setBloodHuntNativeStage(player, 86);
      player.moveTo(new Location(BLOOD_HUNT_PARTY_ARRIVAL.x, BLOOD_HUNT_PARTY_ARRIVAL.y,
        BLOOD_HUNT_PARTY_ARRIVAL.z));
      syncBloodHuntActors(player);
    }
  }

  /** The mysterious woman's talk outside the hideout, or its second half once she has led the player into the palace. */
  function beginPreparationIntro(player) {
    if (!player || stage(player) !== STAGE.PREPARATIONS) return false;
    const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
    if (prep.introComplete) return false;
    player.setAttribute(PREP_ATTRIBUTE, { ...prep, introStarted: true });
    player.getPacketSender()?.sendVarbit?.(15464, 98);
    if (!prep.introInside) player.moveTo(new Location(2987, 7699, 0));
    return startTranscript(api, player, NpcIdentifiers.MYSTERIOUS_WOMAN, PAGE, "hallowed-preparations-talking-to-the-mysterious-woman",
      prep.introInside && (steps => steps.slice(steps.findIndex(step => step.id === "P8i6Tl"))));
  }

  function resumePreparationIntro({ player }) {
    if (!player || stage(player) !== STAGE.PREPARATIONS) return;
    const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
    if (!prep.introComplete && !player.getDialogueManager?.()?.getCurrent?.()) beginPreparationIntro(player);
  }

  function finishDrakanEncounter(player) {
    const area = player.getAttribute(DRAKAN_AREA_ATTRIBUTE);
    const fight = area && drakanEncounters.get(area);
    if (!player.getAttribute(DRAKAN_DEATH_CONFIRMED) &&
      (!fight || !fight.deathConfirmed || fight.boss.getHitpoints() > 0)) return false;
    if (fight) {
      fight.finished = true;
      lowerniel.cleanup(fight);
      api.removeNpc(fight.boss);
      area.leave(player, false);
      drakanEncounters.delete(area);
    }
    player.setAttribute(DRAKAN_AREA_ATTRIBUTE, null);
    player.setAttribute(DRAKAN_ENCOUNTER_COMPLETE, true);
    return true;
  }

  function setFinalNativeStage(player, value) {
    player.setAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(15464, value);
    if (stage(player) === STAGE.FENCE_FOUND) syncTheatreActors(player);
  }

  /** How far the gathering has come: 150 in the cellar, 152 on the way, 154 in the fight, 156 once Safalaan ends it, 158+ in the castle. */
  function gatheringNativeStage(player) {
    const saved = Number(player?.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE));
    return Number.isInteger(saved) && saved >= 150 && saved < 164 ? saved : 150;
  }

  /**
   * Lowerniel is dead and the quest is not over: a login, or anything else that closed the closing talk, plays it again,
   * from his death, from the graveyard once the player got there (174) or from Efaritay's leave (176). Nobody else can
   * start that talk.
   */
  function resumeFinalDrakanVictory({ player }) {
    if (!player || stage(player) !== STAGE.FINAL || !player.getAttribute(DRAKAN_DEATH_CONFIRMED) ||
      quest.isComplete(player) || player.getHitpoints() <= 0 || player.getDialogueManager?.()?.isActive?.()) return;
    const native = Math.max(172, Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) || 0);
    setFinalNativeStage(player, native);
    const from = native >= 176 ? "I_SfUV" : player.getAttribute(DRAKAN_ENCOUNTER_COMPLETE) ? "HNA3XS" : null;
    startTranscript(api, player, FINAL_DRAKAN_ID, PAGE, "night-of-the-blood-moon-upon-killing-lowerniel-drakan",
      from && (steps => steps.slice(Math.max(0, steps.findIndex(step => step.id === from)))));
  }

  function cleanupFinalDrakanFight(player) {
    const area = player?.getAttribute(DRAKAN_AREA_ATTRIBUTE);
    const fight = area && drakanEncounters.get(area);
    if (!fight) {
      if (player) player.setAttribute(DRAKAN_AREA_ATTRIBUTE, null);
      return;
    }
    fight.finished = true;
    lowerniel.cleanup(fight);
    api.removeNpc(fight.boss);
    area.leave(player, false);
    drakanEncounters.delete(area);
    player.setAttribute(DRAKAN_AREA_ATTRIBUTE, null);
  }

  function handleFinalDrakanLogout({ player }) {
    const area = player?.getAttribute(DRAKAN_AREA_ATTRIBUTE);
    if (!area) return;
    cleanupFinalDrakanFight(player);
    if (stage(player) === STAGE.FINAL && !player.getAttribute(DRAKAN_DEATH_CONFIRMED)) {
      player.moveTo(new Location(FINAL_CASTLE_ARRIVAL.x, FINAL_CASTLE_ARRIVAL.y, FINAL_CASTLE_ARRIVAL.z));
    }
  }

  function recoverFinalDrakanLanding({ player }) {
    if (!player || stage(player) !== STAGE.FINAL || player.getAttribute(DRAKAN_DEATH_CONFIRMED)) return;
    const location = player.getLocation?.();
    if (location?.getZ?.() === 3 && location.getX() >= 2495 && location.getX() <= 2514 &&
      location.getY() >= 7823 && location.getY() <= 7853) {
      cleanupFinalDrakanFight(player);
      player.moveTo(new Location(FINAL_CASTLE_ARRIVAL.x, FINAL_CASTLE_ARRIVAL.y, FINAL_CASTLE_ARRIVAL.z));
    }
  }

  /**
   * A death wakes the player on any tile within two of the arrival one: (2509,7382), (2505,7384), (2509,7383),
   * (2507,7385) and (2506,7381) (rsprox 239/4272 t1018, 239/4288 t31464, t32333, t33629 and t34838).
   */
  function finalDrakanDeathTile() {
    const { x, y, z } = FINAL_CASTLE_ARRIVAL;
    const arrival = new Location(x, y, z);
    const tiles = reachableTiles(api.core, arrival,
      (tx, ty) => Math.max(Math.abs(tx - x), Math.abs(ty - y)) <= FINAL_DRAKAN_DEATH_SPREAD);
    return tiles.length > 0 ? tiles[Math.floor(Math.random() * tiles.length)] : arrival;
  }

  function handleFinalDrakanBeforeDeath(event) {
    const player = event?.player;
    const area = player?.getAttribute(DRAKAN_AREA_ATTRIBUTE);
    const fight = area && drakanEncounters.get(area);
    if (!player || !fight || fight.player !== player || fight.deathConfirmed || fight.finished) return;
    event.preventDeath = true;
    player.setHitpoints(player.getSkillManager().getMaxLevel(Skill.HITPOINTS));
    player.getSkillManager().setCurrentLevel(Skill.PRAYER,
      player.getSkillManager().getMaxLevel(Skill.PRAYER), true);
    fight.finished = true;
    lowerniel.cleanup(fight);
    calledOffDeath(api, player);
    api.removeNpc(fight.boss);
    area.leave(player, false);
    drakanEncounters.delete(area);
    player.setAttribute(DRAKAN_AREA_ATTRIBUTE, null);
    setFinalNativeStage(player, 170);
    player.moveTo(finalDrakanDeathTile());
    player.sendMessage("Oh dear, you are dead!");
  }

  function beginBloodMoonGathering(player) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND) return false;
    if (gatheringNativeStage(player) >= 152) return false;
    setFinalNativeStage(player, 152);
    return true;
  }

  function inCourtyard(player) {
    const location = player.getLocation?.();
    const [x, y, z] = [location?.getX?.() ?? location?.x, location?.getY?.() ?? location?.y, location?.getZ?.() ?? location?.z];
    const { minX, maxX, minY, maxY, z: plane } = HIDEOUT_DEFENSE_COURTYARD;
    return z === plane && x >= minX && x <= maxX && y >= minY && y <= maxY;
  }

  function inGatheringFight(player) {
    return Boolean(player.getAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE)) && stage(player) === STAGE.FENCE_FOUND && inCourtyard(player);
  }

  /** The fight stops when the player is gone: one who teleports out finds Veliaf, who takes them back to a new one. */
  function leaveGatheringFight({ player }) {
    if (player?.getAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE) && !inCourtyard(player)) cleanupGatheringDrakan(player);
  }

  /**
   * The cellar's talks before the gathering, and the way back to it: "if you die during this fight, you will respawn by
   * Veliaf. Players who die or teleport out can return to the fight by talking to him" (Wiki, The Blood Moon Rises
   * 15436903). "I'll go now." is the answer Quest Helper marks for him at 154 and 156; I found the rest neither in the
   * transcript nor on rsprox.net or rsprox.com, so the question and the refusal are ours. So is his offer from 158 on, to
   * a player who left the castle before Ivan and Sugadinti were done: nothing else leads back to them.
   */
  function talkGatheringParty(event, npcName) {
    const { player } = event;
    const native = gatheringNativeStage(player);
    // Others of the same names stand elsewhere in Morytania.
    if (!theatreActors.get(player)?.includes(event.npc)) return false;
    const variant = "fighting-wyrds-inspecting-the-broken-fence";
    if (native >= 154) {
      if (npcName !== "veliaf hurtz") return false;
      api.sendMultiChatboxPrompt(player, "Return to Castle Drakan?",
        "I'll go now.", () => returnToGathering(player),
        "I need more time to prepare.", () => {});
      return true;
    }
    if (npcName === "sugadinti vitur") {
      return startTranscript(api, player, event.npcId, PAGE, variant, steps => {
        const menu = steps.findIndex(step => step?.type === "choice");
        return menu > 0 ? steps.slice(menu - 1) : null;
      });
    }
    const talk = { "ivan strom": "fighting-wyrds-talking-to-ivan", "veliaf hurtz": "fighting-wyrds-talking-to-veliaf" }[npcName];
    return talk ? startTranscript(api, player, event.npcId, PAGE, talk) : false;
  }

  function returnToGathering(player) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND) return false;
    const native = gatheringNativeStage(player);
    if (native < 154) return false;
    cleanupGatheringDrakan(player);
    if (native >= 158) {
      enterGatheringCastle(player);
      return true;
    }
    player.moveTo(new Location(BLOOD_MOON_SCENE.x, BLOOD_MOON_SCENE.y, BLOOD_MOON_SCENE.z));
    return native === 156 ? playGatheringEnd(player) : startGatheringDrakanFight(player);
  }

  /** The talk that ends the gathering: the only way on, so it opens again whenever it closes before its last line. */
  function playGatheringEnd(player) {
    if (player.getDialogueManager?.()?.isActive?.()) return false;
    return startTranscript(api, player, BLOOD_MOON_DRAKAN_ID, PAGE, "night-of-the-blood-moon-upon-lowerniel-reaching-30-hp");
  }

  /**
   * The gathering's first talk holds the player as a cutscene, and nothing else starts the fight: closed, it opens again
   * too. A player taken out of the courtyard is let go, and Sugadinti can lead them there again.
   */
  function processGatheringTalks({ player }) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND) return;
    const native = gatheringNativeStage(player);
    if (native === 152 && player.getAttribute(BLOOD_MOON_SCENE_ATTRIBUTE)) {
      if (!inCourtyard(player)) resetBloodMoonScene(player);
      else if (talkClosed(player)) playGatheringOpening(player);
    } else if (native === 156 && inCourtyard(player) && talkClosed(player)) playGatheringEnd(player);
  }

  function playGatheringOpening(player) {
    return startTranscript(api, player, 0, PAGE, "night-of-the-blood-moon");
  }

  function sceneReady(player) {
    return typeof player?.getMovementQueue === "function" && typeof player?.getPacketSender === "function";
  }

  function resetBloodMoonScene(player) {
    if (!player) return;
    player.setAttribute(BLOOD_MOON_SCENE_ATTRIBUTE, null);
    // A route scene (bmr/RouteScenes) begun earlier in this login owns the hold and the
    // player's scheduled steps; this gathering reset must not release or cancel either.
    // (handleSiegeLogin starts the fall-back scene on login, before this reset runs.)
    if (routes.inScene(player)) return;
    Scenes.cancel(player);
    if (!sceneReady(player)) return;
    Scenes.closeFade(player);
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
  }

  function resetBloodMoonSceneOnLogin({ player } = {}) {
    resetBloodMoonScene(player);
    recoverGatheringFightOnLogin(player);
    recoverHideoutEscapeLanding({ player });
  }

  function recoverHideoutEscapeLanding({ player } = {}) {
    if (!player || stage(player) !== STAGE.RETURNED) return;
    // Only the stranded courtyard save is repaired; stage 25 elsewhere is left alone.
    if (!inCourtyard(player)) return;
    resetBloodMoonScene(player);
    player.moveTo(new Location(HIDEOUT_ESCAPE_LANDING.x, HIDEOUT_ESCAPE_LANDING.y,
      HIDEOUT_ESCAPE_LANDING.z));
    player.sendMessage("Ivan's teleport sets you down in the Myreque hideout.");
  }

  function recoverGatheringFightOnLogin(player) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND) return;
    const fight = player.getAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE);
    if (fight?.boss?.getHitpoints?.() > 0) return;
    // No live gathering fight survives a restart: clear the stale scene/fight
    // markers, so the party in the cellar can take the player there again.
    cleanupGatheringDrakan(player);
    player.setAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE, null);
    if (Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) >= 152 &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) < 158) {
      // 158+ means the threshold conversation already moved the group to the
      // castle; keep that earned landing and let the login sync spawn Ivan.
      player.moveTo(new Location(WYRD_BURGH_RETURN.x, WYRD_BURGH_RETURN.y, WYRD_BURGH_RETURN.z));
      if (gatheringNativeStage(player) >= 154) player.sendMessage(GATHERING_WAKE);
    }
  }

  function startGatheringScene(player) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND ||
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) !== 152 ||
      player.getAttribute(BLOOD_MOON_SCENE_ATTRIBUTE)) return false;
    player.setAttribute(BLOOD_MOON_SCENE_ATTRIBUTE, true);
    player.moveTo(new Location(BLOOD_MOON_SCENE.x, BLOOD_MOON_SCENE.y, BLOOD_MOON_SCENE.z));
    // RSProx P1 t358-406: fade in over the gathering then pan/rise over the crowd.
    if (sceneReady(player)) {
      Scenes.fade(player, true);
      Scenes.controls(player, true, true);
      Scenes.camera(player, [3594, 3358, 120], [3566, 3355, 180]);
      Scenes.later(player, 2, () => {
        Scenes.camera(player, [3581, 3358, 120], [3566, 3355, 180]);
        Scenes.fade(player, false);
      });
      Scenes.later(player, 6, () => Scenes.camera(player, [3571, 3350, 360], [3566, 3355, 180]));
    }
    return playGatheringOpening(player);
  }

  function failGatheringFight(player, message) {
    cleanupGatheringDrakan(player);
    resetBloodMoonScene(player);
    player.setAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE, null);
    wakeInBurghCellar(player);
    player.sendMessage(message);
    return false;
  }

  function wakeInBurghCellar(player) {
    if (stage(player) !== STAGE.FENCE_FOUND) return;
    player.moveTo(new Location(WYRD_BURGH_RETURN.x, WYRD_BURGH_RETURN.y, WYRD_BURGH_RETURN.z));
    syncTheatreActors(player);
  }

  function startGatheringDrakanFight(player) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND || ![152, 154].includes(gatheringNativeStage(player))) return false;
    const existing = player.getAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE);
    if (existing && existing.boss?.getHitpoints?.() > 0) return true;
    const boss = api.spawnNpc({ id: BLOOD_MOON_DRAKAN_ID, x: 3570, y: 3352, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!boss) {
      return failGatheringFight(player,
        "Lowerniel could not be reached. Speak to the Myreque to try again.");
    }
    boss.setMultiCombat?.(true);
    boss.setMaxHitpoints(BLOOD_MOON_DRAKAN_MAX_HP);
    boss.setHitpoints(BLOOD_MOON_DRAKAN_MAX_HP);
    const allies = BLOOD_MOON_ALLIES.map((id, index) => api.spawnNpc({ id, x: 3571 + index, y: 3355, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true })).filter(Boolean);
    for (const ally of allies) ally.getCombat?.().attack?.(boss);
    boss.getCombat?.().attack?.(player);
    player.setAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE, { boss, allies, ending: false });
    setFinalNativeStage(player, 154);
    player.sendMessage("Lowerniel fights in the open. Keep your defences up; Safalaan's intervention ends the clash at the story threshold.");
    return true;
  }

  function finishGatheringDrakanClash(player, npc) {
    const fight = player?.getAttribute?.(BLOOD_MOON_FIGHT_ATTRIBUTE);
    if (!fight || fight.ending || fight.boss !== npc) return false;
    fight.ending = true;
    api.removeNpc(npc);
    // Keep Ivan and the aranei for the captured post-fight conversations.
    player.setAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE, { boss: null, allies: fight.allies ?? [], ending: true });
    setFinalNativeStage(player, 156);
    playGatheringEnd(player);
    return true;
  }

  function handleGatheringDrakanHit(event) {
    const npc = event?.npc;
    const fight = npc?.getOwner?.()?.getAttribute?.(BLOOD_MOON_FIGHT_ATTRIBUTE);
    if (!npc || npc.getId?.() !== BLOOD_MOON_DRAKAN_ID || !fight || fight.boss !== npc || fight.ending || !event?.hit) return;
    for (const part of event.hit.getHits?.() ?? []) {
      const damage = part.getDamage?.() ?? 0;
      if (npc.getHitpoints() - damage < BLOOD_MOON_DRAKAN_THRESHOLD) {
        part.setDamage(Math.max(0, npc.getHitpoints() - BLOOD_MOON_DRAKAN_THRESHOLD));
      }
    }
    event.hit.updateTotalDamage?.();
    const remaining = (event.hit.getHits?.() ?? []).reduce((hp, part) => hp - (part.getDamage?.() ?? 0), npc.getHitpoints());
    if (remaining <= BLOOD_MOON_DRAKAN_THRESHOLD) finishGatheringDrakanClash(fight.boss.getOwner?.(), npc);
  }

  function handleGatheringDrakanBeforeDeath(event) {
    const npc = event?.npc;
    const player = npc?.getOwner?.()?.isPlayer?.() ? npc.getOwner() : event?.killer;
    if (!npc || npc.getId?.() !== BLOOD_MOON_DRAKAN_ID || !player?.isPlayer?.() ||
      stage(player) !== STAGE.FENCE_FOUND || Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) !== 154) return;
    const fight = player.getAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE);
    if (!fight || fight.boss !== npc || event.preventDeath) return;
    event.preventDeath = true;
    finishGatheringDrakanClash(player, npc);
  }

  function cleanupGatheringDrakan(player) {
    const fight = player?.getAttribute?.(BLOOD_MOON_FIGHT_ATTRIBUTE);
    if (!fight) return;
    for (const npc of [fight.boss, ...(fight.allies ?? [])]) if (npc) api.removeNpc(npc);
    player.setAttribute(BLOOD_MOON_FIGHT_ATTRIBUTE, null);
  }

  function cleanupGatheringDrakanOnLogout({ player } = {}) {
    cleanupGatheringDrakan(player);
  }

  function spawnGatheringCastleIvan(player) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND) return null;
    const native = Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE));
    if (!(native >= 158 && native < 164)) return null;
    const existing = gatheringCastleIvans.get(player);
    if (existing && !existing.isDestroyed?.() && existing.getHitpoints?.() > 0) return existing;
    const npc = api.spawnNpc({ id: GATHERING_CASTLE_IVAN.id, x: GATHERING_CASTLE_IVAN.x,
      y: GATHERING_CASTLE_IVAN.y, z: GATHERING_CASTLE_IVAN.z,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return null;
    npc.setScriptedMovement?.(true);
    gatheringCastleIvans.set(player, npc);
    return npc;
  }

  function spawnGatheringCastleSugadinti(player) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND) return null;
    const native = Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE));
    if (!(native >= 160 && native < 164)) return null;
    const existing = gatheringCastleSugadintis.get(player);
    if (existing && !existing.isDestroyed?.() && existing.getHitpoints?.() > 0) return existing;
    const npc = api.spawnNpc({ id: GATHERING_CASTLE_SUGADINTI.id,
      x: GATHERING_CASTLE_SUGADINTI.x, y: GATHERING_CASTLE_SUGADINTI.y,
      z: GATHERING_CASTLE_SUGADINTI.z, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return null;
    npc.setScriptedMovement?.(true);
    gatheringCastleSugadintis.set(player, npc);
    return npc;
  }

  function syncGatheringCastleActors(player) {
    spawnGatheringCastleIvan(player);
    spawnGatheringCastleSugadinti(player);
  }

  function cleanupGatheringCastleActors({ player } = {}) {
    const ivan = player && gatheringCastleIvans.get(player);
    if (ivan) api.removeNpc(ivan);
    const sugadinti = player && gatheringCastleSugadintis.get(player);
    if (sugadinti) api.removeNpc(sugadinti);
    if (player) {
      gatheringCastleIvans.delete(player);
      gatheringCastleSugadintis.delete(player);
    }
  }

  // The threshold transcript is a real conversation; only leave the gathering
  // scene after its final canonical line. gaf5Xw ("Efaritay flies away.") is a
  // mid-transcript action, so it must not move the player.
  function finishGatheringThresholdConversation(player) {
    if (!player || stage(player) !== STAGE.FENCE_FOUND ||
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) !== 156) return;
    cleanupGatheringDrakan(player);
    resetBloodMoonScene(player);
    player.setAttribute(BLOOD_MOON_SCENE_ATTRIBUTE, null);
    setFinalNativeStage(player, 158);
    enterGatheringCastle(player);
  }

  function enterGatheringCastle(player) {
    player.moveTo(new Location(GATHERING_CASTLE_LANDING.x, GATHERING_CASTLE_LANDING.y,
      GATHERING_CASTLE_LANDING.z));
    syncGatheringCastleActors(player);
  }

  function syncGatheringCastleActorsOnLogin({ player } = {}) {
    if (player) syncGatheringCastleActors(player);
  }

  function syncFinalEfaritay(player) {
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.FINAL ||
      player.getAttribute(DRAKAN_ENCOUNTER_COMPLETE) || player.getAttribute(FINAL_PORTAL_USED_ATTRIBUTE)) return;
    const existing = finalEfaritays.get(player);
    if (existing && existing.getHitpoints?.() > 0) return existing;
    const npc = api.spawnNpc({ id: FINAL_EFARITAY_ID, x: FINAL_EFARITAY_GRAVEYARD_TILE.x,
      y: FINAL_EFARITAY_GRAVEYARD_TILE.y, z: FINAL_EFARITAY_GRAVEYARD_TILE.z,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return null;
    npc.setScriptedMovement?.(true);
    finalEfaritays.set(player, npc);
    return npc;
  }

  function cleanupFinalEfaritay({ player }) {
    const npc = player && finalEfaritays.get(player);
    if (!npc) return;
    api.removeNpc(npc);
    finalEfaritays.delete(player);
  }

  function syncPostQuestEfaritay({ player } = {}) {
    if (!player) return null;
    if (!quest.isComplete(player)) {
      cleanupPostQuestEfaritay({ player });
      return null;
    }
    const existing = postQuestEfaritays.get(player);
    if (existing && !existing.isDestroyed?.() && existing.getHitpoints?.() > 0) return existing;
    const npc = api.spawnNpc({ id: POST_QUEST_EFARITAY.id, x: POST_QUEST_EFARITAY.x,
      y: POST_QUEST_EFARITAY.y, z: POST_QUEST_EFARITAY.z, wanderRadius: 0,
      owner: player, ownerOnly: true });
    if (!npc) return null;
    npc.setScriptedMovement?.(true);
    postQuestEfaritays.set(player, npc);
    return npc;
  }

  function cleanupPostQuestEfaritay({ player } = {}) {
    const npc = player && postQuestEfaritays.get(player);
    if (!npc) return;
    api.removeNpc(npc);
    postQuestEfaritays.delete(player);
  }

  function spawnFinalCutsceneActors(player) {
    cleanupFinalEfaritay({ player });
    cleanupFinalCutsceneActors({ player });
    const actors = [];
    for (const [id, tile] of [[FINAL_EFARITAY_CUTSCENE_ID, [3706, 3211, 0]],
      [FINAL_WYRD_ID, [3708, 3211, 0]]]) {
      const npc = api.spawnNpc({ id, x: tile[0], y: tile[1], z: tile[2],
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (npc) {
        npc.setScriptedMovement?.(true);
        actors.push(npc);
      }
    }
    finalCutsceneActors.set(player, actors);
  }

  function transformFinalWyrdForCutscene(player) {
    const actors = finalCutsceneActors.get(player) ?? [];
    for (const npc of actors) {
      if ((npc.getId?.() ?? npc.id) === FINAL_WYRD_ID) api.removeNpc(npc);
    }
    const wyrd = api.spawnNpc({ id: NpcIdentifiers.WYRD_7, x: 3708, y: 3211, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (wyrd) {
      wyrd.setScriptedMovement?.(true);
      actors.push(wyrd);
    }
    finalCutsceneActors.set(player, actors.filter(npc => (npc.getId?.() ?? npc.id) !== FINAL_WYRD_ID));
  }

  function spawnFinalArrivalActors(player) {
    cleanupFinalCutsceneActors({ player });
    const actors = [];
    for (const [id, x, y] of [[FINAL_EFARITAY_CUTSCENE_ID, 2505, 7383], [FINAL_WYRD_ID, 2509, 7383]]) {
      const npc = api.spawnNpc({ id, x, y, z: FINAL_CASTLE_ARRIVAL.z,
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (npc) {
        npc.setScriptedMovement?.(true);
        actors.push(npc);
      }
    }
    finalCutsceneActors.set(player, actors);
  }

  function cleanupFinalCutsceneActors({ player }) {
    const actors = player && finalCutsceneActors.get(player);
    for (const npc of actors ?? []) api.removeNpc(npc);
    if (player) finalCutsceneActors.delete(player);
  }

  function syncFinalEfaritayOnLogin({ player }) {
    const location = player?.getLocation?.();
    // Older earned saves used the fence's clipped scene marker as their landing.
    if (player && [STAGE.WYRD_DEFEATED, STAGE.FENCE_FOUND, STAGE.FINAL].includes(stage(player)) &&
      player.getAttribute(WYRD_DEFEATED_ATTRIBUTE) && !player.getAttribute(FINAL_PORTAL_USED_ATTRIBUTE) &&
      location?.getX?.() === 3562 && location?.getY?.() === 3323 && location?.getZ?.() === 0) {
      player.moveTo(new Location(3562, 3322, 0));
      player.sendMessage("You step clear of the broken fence and can continue toward the graveyard.");
    }
    if (player && stage(player) === STAGE.FINAL) {
      player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.FINAL, player));
    }
    syncFinalEfaritay(player);
  }

  function openFinalPortal(player) {
    if (!player || stage(player) !== STAGE.FINAL) return false;
    shots.stop(player);
    player.setAttribute(FINAL_PORTAL_OPEN_ATTRIBUTE, true);
    setFinalNativeStage(player, 166);
    syncFinalEfaritay(player);
    return true;
  }

  function handleFinalPortal(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.FINAL ||
      ![event?.objectId, event?.definition?.id].some(id => id === FINAL_PORTAL.id || id === FINAL_PORTAL.visibleId) ||
      x !== FINAL_PORTAL.x || y !== FINAL_PORTAL.y || z !== FINAL_PORTAL.z ||
      String(event?.option ?? "").toLowerCase() !== "enter") return false;
    if (!player.getAttribute(FINAL_PORTAL_OPEN_ATTRIBUTE)) {
      event.handled = true;
      player.sendMessage("Efaritay must open a portal with her blood first.");
      return true;
    }
    const started = startTranscript(api, player, FINAL_EFARITAY_ID, PAGE,
      "night-of-the-blood-moon-entering-the-portal");
    if (started) event.handled = true;
    return started;
  }

  function handleFinalCastleReturnPortal(event) {
    const player = event?.player;
    const tile = event?.location;
    const id = event?.definition?.id ?? event?.objectId;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.FINAL ||
      id !== CASTLE_VAMPYRIUM_RETURN.id || x !== CASTLE_VAMPYRIUM_RETURN.x ||
      y !== CASTLE_VAMPYRIUM_RETURN.y || z !== CASTLE_VAMPYRIUM_RETURN.z ||
      String(event?.option ?? "").toLowerCase() !== "enter") return false;
    event.handled = true;
    if (player.getAttribute(DRAKAN_AREA_ATTRIBUTE)) {
      player.sendMessage("You cannot abandon the duel while Lowerniel is attacking.");
      return true;
    }
    player.setAttribute(FINAL_PORTAL_USED_ATTRIBUTE, false);
    setFinalNativeStage(player, 168);
    player.moveTo(new Location(FINAL_PORTAL.x, FINAL_PORTAL.y, FINAL_PORTAL.z));
    syncFinalEfaritay(player);
    return true;
  }

  function handleDrakanDeath(event) {
    const npc = event?.npc;
    const area = npc?.getArea?.();
    const fight = area && drakanEncounters.get(area);
    if (!fight || npc !== fight.boss || fight.finished || fight.deathConfirmed) return false;
    if (npc.getHitpoints() > 0) return false;
    fight.ending = true;
    fight.deathConfirmed = true;
    fight.player.setAttribute(DRAKAN_DEATH_CONFIRMED, true);
    // RSProx 4272: death01 animation, camera over the roof, then stage 172.
    npc.performAnimation?.(new Animation(14339));
    fight.player.getPacketSender()?.sendCameraMoveTo?.(2497, 7838, 250, { rate: 232, rate2: 100 });
    fight.player.getPacketSender()?.sendCameraLookAt?.(2512, 7838, 100, { rate: 232, rate2: 100 });
    setFinalNativeStage(fight.player, 172);
    startTranscript(api, fight.player, npc.getId(), PAGE, "night-of-the-blood-moon-upon-killing-lowerniel-drakan");
    return true;
  }

  function startSiegeDrakanBattle(player) {
    const existing = player.getAttribute(SIEGE_DRAKAN_AREA_ATTRIBUTE);
    if (existing && existing.isDestroyed?.() !== true) return true;
    if (stage(player) !== STAGE.SIEGE || hallDefenceState(player).phase !== "breach") return false;
    const area = new SiegeDrakanArea(player.getUsername?.());
    const boss = api.spawnNpc({ id: NpcIdentifiers.LOWERNIEL_DRAKAN_19, x: 3168, y: 7853, z: 1,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!boss) {
      player.sendMessage("Lowerniel could not be reached. Pass through the barricade into the palace hall and try again.");
      return false;
    }
    boss.setMultiCombat?.(true);
    boss.setMaxHitpoints(3000);
    boss.setHitpoints(2550);
    // myq6_efaritay_combat stands in the hall for the recorded siege (rsprox 4288: 3167,7851,1).
    const efaritay = api.spawnNpc({ id: NpcIdentifiers.EFARITAY_HALLOW_10, x: 3167, y: 7851, z: 1,
      wanderRadius: 0, owner: player, ownerOnly: true });
    area.enter(player);
    area.enter(boss);
    if (efaritay) area.enter(efaritay);
    player.setAttribute(SIEGE_DRAKAN_AREA_ATTRIBUTE, area);
    player.setAttribute(SIEGE_DRAKAN_COMPLETE, false);
    siegeDrakanEncounters.set(area, { mode: "siege", area, boss, player, efaritay, thresholdHp: 1740, lastCycle: -1,
      ending: false, finished: false });
    return true;
  }

  /** Lowerniel at 58%: the only way out of the hall, so it opens again whenever it closes before its last step. */
  function playSiegeDrakanEnding(player, npcId) {
    if (!talkClosed(player)) return;
    startTranscript(api, player, npcId, PAGE, "drakan-s-siege-fighting-lowerniel-upon-lowerniel-reaching-58-hp");
  }

  function finishSiegeDrakanBattle(player) {
    const area = player.getAttribute(SIEGE_DRAKAN_AREA_ATTRIBUTE);
    const fight = area && siegeDrakanEncounters.get(area);
    if (!fight || fight.player !== player) return false;
    fight.finished = true;
    api.removeNpc(fight.boss);
    if (fight.efaritay) api.removeNpc(fight.efaritay);
    lowernielEarly.cleanup(fight);
    area.leave(player, false);
    player.setAttribute(SIEGE_DRAKAN_AREA_ATTRIBUTE, null);
    player.setAttribute(SIEGE_DRAKAN_COMPLETE, true);
    siegeDrakanEncounters.delete(area);
    setTheatreNativeStage(player, 124);
    advance(player, STAGE.THEATRE);
    // The cutscene sends the party to the Haunted Woods; this is its canonical
    // post-scene checkpoint from the Quest Helper route.
    player.moveTo(new Location(3605, 3416, 0));
    shots.playBeat(player, "hauntedWoods");
    syncTheatreActors(player);
    player.getPacketSender()?.sendVarbit?.(15464, nativeStage(STAGE.THEATRE, player));
    return true;
  }

  const SIEGE_HALL = {
    hammerCrate: ObjectIdentifiers.CRATE_OF_HAMMERS_2,
    potionCrate: ObjectIdentifiers.CRATE_OF_POTIONS,
    damagedPillar: ObjectIdentifiers.DAMAGED_PILLAR_2,
    pillar: ObjectIdentifiers.PILLAR_150,
    damagedWindow: ObjectIdentifiers.DAMAGED_WINDOW,
    window: ObjectIdentifiers.WINDOW_20,
    barricade: ObjectIdentifiers.BARRICADE_61,
    hammer: ItemIdentifiers.HAMMER,
    healingPotion: ItemIdentifiers.HEALING_POTION,
    healingPotions: 40,
    injuredAranei: [NpcIdentifiers.ARANEI_108, NpcIdentifiers.ARANEI_109, NpcIdentifiers.ARANEI_110,
      NpcIdentifiers.ARANEI_111, NpcIdentifiers.ARANEI_112, NpcIdentifiers.ARANEI_113],
    aranei: [
      { normal: NpcIdentifiers.ARANEI_102, injured: NpcIdentifiers.ARANEI_108, x: 3161, y: 7854 },
      { normal: NpcIdentifiers.ARANEI_103, injured: NpcIdentifiers.ARANEI_109, x: 3163, y: 7855 },
      { normal: NpcIdentifiers.ARANEI_104, injured: NpcIdentifiers.ARANEI_110, x: 3165, y: 7855 },
      { normal: NpcIdentifiers.ARANEI_105, injured: NpcIdentifiers.ARANEI_111, x: 3171, y: 7855 },
      { normal: NpcIdentifiers.ARANEI_106, injured: NpcIdentifiers.ARANEI_112, x: 3173, y: 7855 },
      { normal: NpcIdentifiers.ARANEI_107, injured: NpcIdentifiers.ARANEI_113, x: 3175, y: 7854 },
    ],
    repairLocations: new Map([
      ["3174,7855", [ObjectIdentifiers.DAMAGED_PILLAR_2, ObjectIdentifiers.PILLAR_150]],
      ["3162,7855", [ObjectIdentifiers.DAMAGED_PILLAR_2, ObjectIdentifiers.PILLAR_150]],
      ["3176,7858", [ObjectIdentifiers.DAMAGED_WINDOW, ObjectIdentifiers.WINDOW_20]],
      ["3172,7858", [ObjectIdentifiers.DAMAGED_WINDOW, ObjectIdentifiers.WINDOW_20]],
      ["3174,7858", [ObjectIdentifiers.DAMAGED_WINDOW, ObjectIdentifiers.WINDOW_20]],
      ["3160,7858", [ObjectIdentifiers.DAMAGED_WINDOW, ObjectIdentifiers.WINDOW_20]],
      ["3162,7858", [ObjectIdentifiers.DAMAGED_WINDOW, ObjectIdentifiers.WINDOW_20]],
      ["3164,7858", [ObjectIdentifiers.DAMAGED_WINDOW, ObjectIdentifiers.WINDOW_20]],
    ]),
  };

  // Captured P3: the hall opens at 650 with a 300-tick timer. Loss per tick is
  // exactly 2 per damaged pillar plus 1 per injured Aranei; windows are
  // cosmetic. Timer expiry does not change the formula. Repairs remove the
  // pillar/window source and heals revert one Aranei; neither raises the meter.
  // shortcut: the only detail the capture does not decode is the attack cadence
  // (when pillars/windows break and Aranei fall); the intervals below follow the
  // observed acceleration without replaying the recorded timeline.
  const HALL_STATE_VERSION = 1;
  const HALL_INTEGRITY_MAX = 650;
  const HALL_SIEGE_TICKS = 300;
  const HALL_PILLAR_DAMAGE = 2;
  const HALL_ARANEI_DAMAGE = 1;
  const HALL_FIRST_PILLAR_TICK = 28;
  const HALL_FIRST_WINDOW_TICK = 14;
  const HALL_FIRST_ARANEI_TICK = 43;
  const HALL_INTEGRITY_OVERLAY_UID = (161 << 16) | 8;
  const HALL_INTEGRITY_INTERFACE = 968;
  const HALL_INTEGRITY_SCRIPT = 9674;
  const HALL_PILLAR_KEYS = [...SIEGE_HALL.repairLocations]
    .filter(([, ids]) => ids[0] === SIEGE_HALL.damagedPillar).map(([key]) => key);
  const HALL_WINDOW_KEYS = [...SIEGE_HALL.repairLocations]
    .filter(([, ids]) => ids[0] === SIEGE_HALL.damagedWindow).map(([key]) => key);
  const hallHuds = new WeakSet();

  function freshHallState() {
    return { version: HALL_STATE_VERSION, phase: "hall", integrity: HALL_INTEGRITY_MAX,
      timer: HALL_SIEGE_TICKS, elapsed: 0, damaged: {}, injured: {},
      nextPillarTick: HALL_FIRST_PILLAR_TICK, nextWindowTick: HALL_FIRST_WINDOW_TICK,
      nextAraneiTick: HALL_FIRST_ARANEI_TICK };
  }

  function hallDefenceState(player) {
    const raw = player.getAttribute(SIEGE_DEFENCE_ATTRIBUTE) ?? { phase: "bridge", integrity: 100 };
    if (raw.phase !== "hall" || raw.version === HALL_STATE_VERSION) return raw;
    // Legacy saves used a 0-100 bar, a participation gate and a permanent
    // repaired list; the capture replaced all three.
    const migrated = { ...freshHallState(),
      integrity: Math.max(0, Math.min(HALL_INTEGRITY_MAX,
        Math.round((Number(raw.integrity) || 0) * (HALL_INTEGRITY_MAX / 100)))) };
    // A qualified legacy defence had already survived the old 20-minute holdout,
    // so its 300-tick story timer cannot still be running after the migration.
    if (raw.qualified) migrated.timer = 0;
    return migrated;
  }

  function publishHallIntegrity(player, state) {
    const sender = player.getPacketSender?.();
    if (!sender || state.phase !== "hall") return;
    if (!hallHuds.has(player)) {
      hallHuds.add(player);
      sender.sendSubInterface?.(HALL_INTEGRITY_OVERLAY_UID, HALL_INTEGRITY_INTERFACE, 1);
      sender.sendString?.("Hideout Integrity", (HALL_INTEGRITY_INTERFACE << 16) | 6);
    }
    sender.sendClientScript?.(HALL_INTEGRITY_SCRIPT, state.integrity, HALL_INTEGRITY_MAX,
      state.timer, HALL_SIEGE_TICKS);
  }

  function closeHallIntegrity(player) {
    if (!hallHuds.delete(player)) return;
    player.getPacketSender?.()?.closeSubInterface?.(HALL_INTEGRITY_OVERLAY_UID);
  }

  function hallDamage(state) {
    const pillars = HALL_PILLAR_KEYS.filter(key => state.damaged?.[key]).length;
    const injured = Object.values(state.injured ?? {}).filter(Boolean).length;
    return pillars * HALL_PILLAR_DAMAGE + injured * HALL_ARANEI_DAMAGE;
  }

  function hallDamageChanged(previous, next) {
    const keys = new Set([...Object.keys(previous.damaged ?? {}), ...Object.keys(next.damaged ?? {})]);
    for (const key of keys) {
      if (Boolean(previous.damaged?.[key]) !== Boolean(next.damaged?.[key])) return true;
    }
    return false;
  }

  function advanceHallDefence(state) {
    const next = { ...state, elapsed: (state.elapsed ?? 0) + 1,
      damaged: { ...(state.damaged ?? {}) }, injured: { ...(state.injured ?? {}) } };
    next.timer = Math.max(0, state.timer - 1);
    if (next.elapsed >= next.nextPillarTick) {
      const key = HALL_PILLAR_KEYS.find(target => !next.damaged[target]);
      if (key) next.damaged[key] = true;
      next.nextPillarTick += Math.max(20, 70 - Math.floor(next.elapsed / 8));
    }
    if (next.elapsed >= next.nextWindowTick) {
      const key = HALL_WINDOW_KEYS.find(target => !next.damaged[target]);
      if (key) next.damaged[key] = true;
      next.nextWindowTick += Math.max(12, 40 - Math.floor(next.elapsed / 15));
    }
    if (next.elapsed >= next.nextAraneiTick) {
      const index = SIEGE_HALL.aranei.findIndex((_, i) => !next.injured[i]);
      if (index >= 0) next.injured[index] = true;
      next.nextAraneiTick += Math.max(5, 14 - Math.floor(next.elapsed / 35));
    }
    next.integrity = Math.max(0, state.integrity - hallDamage(next));
    return next;
  }

  function syncSiegeAranei(player, state) {
    const npcs = siegeAranei.get(player.getUsername?.() ?? player.getIndex?.());
    if (!npcs) return;
    SIEGE_HALL.aranei.forEach((def, index) => {
      const npc = npcs.get(index);
      if (!npc) return;
      const id = state.injured?.[index] ? def.injured : def.normal;
      if ((npc.getNpcTransformationId?.() ?? npc.getId?.()) !== id) npc.setNpcTransformationId?.(id);
    });
  }

  /**
   * The defence starts with a hammer and 40 healing potions in the pack (rsprox 4288, tick 23891), one used per heal,
   * and the potions left over are taken as the hall falls (tick 24216). I found no failure on rsprox.net or rsprox.com,
   * so the restart is ours: it tops them up again, and a pack with no room can still use the crates.
   */
  function stockHallDefender(player) {
    const inventory = player.getInventory();
    if (!inventory.contains(SIEGE_HALL.hammer)) inventory.adds(SIEGE_HALL.hammer, 1);
    const missing = SIEGE_HALL.healingPotions - inventory.getAmount(SIEGE_HALL.healingPotion);
    if (missing > 0) inventory.adds(SIEGE_HALL.healingPotion, missing);
  }

  function failHallDefence(player) {
    player.sendMessage("You failed to defend the hideout!");
    const state = freshHallState();
    player.setAttribute(SIEGE_DEFENCE_ATTRIBUTE, state);
    stockHallDefender(player);
    hall.refresh?.(player);
    syncSiegeAranei(player, state);
    publishHallIntegrity(player, state);
  }

  function breachHallDefence(player, state) {
    const updated = { ...state, phase: "breach", integrity: 0 };
    player.setAttribute(SIEGE_DEFENCE_ATTRIBUTE, updated);
    const inventory = player.getInventory();
    const unused = inventory.getAmount(SIEGE_HALL.healingPotion);
    if (unused > 0) inventory.deleteNumber(SIEGE_HALL.healingPotion, unused);
    closeHallIntegrity(player);
    quest.setStage(player, STAGE.SIEGE);
    startTranscript(api, player, NpcIdentifiers.LOWERNIEL_DRAKAN_19, PAGE,
      "drakan-s-siege-upon-reaching-0-hideout-integrity");
    shots.playBeat(player, "shieldDoor");
  }

  function processSiegeDefence({ player }) {
    if (!player || stage(player) !== STAGE.SIEGE) return;
    const state = hallDefenceState(player);
    if (state.phase !== "hall") return;
    const updated = advanceHallDefence(state);
    player.setAttribute(SIEGE_DEFENCE_ATTRIBUTE, updated);
    if (hallDamageChanged(state, updated)) hall.refresh?.(player);
    syncSiegeAranei(player, updated);
    publishHallIntegrity(player, updated);
    if (updated.integrity > 0) return;
    // P2 primary: reaching 0 before the timer shows "You failed to defend the
    // hideout!" and restarts a fresh 650/300 defence.
    if (updated.timer > 0) failHallDefence(player);
    else breachHallDefence(player, updated);
  }

  function spawnSiegeAranei(player) {
    const state = hallDefenceState(player);
    if (state.phase !== "hall") return;
    const key = player.getUsername?.() ?? player.getIndex?.();
    let npcs = siegeAranei.get(key);
    if (!npcs) siegeAranei.set(key, npcs = new Map());
    SIEGE_HALL.aranei.forEach((def, index) => {
      const injured = Boolean(state.injured?.[index]);
      const old = npcs.get(index);
      if (old?.isRegistered?.()) {
        const id = injured ? def.injured : def.normal;
        if ((old.getNpcTransformationId?.() ?? old.getId?.()) !== id) old.setNpcTransformationId?.(id);
        return;
      }
      const npc = api.spawnNpc({ id: injured ? def.injured : def.normal, x: def.x, y: def.y, z: 1,
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (npc) { player.getPrivateArea?.()?.enter(npc); npcs.set(index, npc); }
    });
  }

  function removeSiegeAranei(player) {
    const key = player.getUsername?.() ?? player.getIndex?.();
    for (const npc of siegeAranei.get(key)?.values() ?? []) api.removeNpc(npc);
    siegeAranei.delete(key);
  }

  function handleSiegeLogin({ player }) {
    if (!player || stage(player) !== STAGE.SIEGE) return;
    const state = hallDefenceState(player);
    if (state.phase === "fall-back") {
      // The logout removed the bridge session. Resume the captured fall-back
      // conversation instead of skipping to phase hall; stage stays 118 until
      // the player really finishes vqg4qO.
      if (!player.getDialogueManager?.()?.getCurrent?.()) resumeFallBack(player);
      return;
    }
    hall.enter(player);
    if (state.phase === "hall") {
      player.setAttribute(SIEGE_DEFENCE_ATTRIBUTE, state);
      publishHallIntegrity(player, state);
    }
    spawnSiegeAranei(player);
  }

  /**
   * Where a death in Vampyrium wakes the player (rsprox 239/4288): within two tiles of the group in the hunt (ticks 18247
   * and 18354) and of 3168,7837 in the hall once Lowerniel has broken in (24576, 24986, 25447), beside the palace's
   * supplies. No recording has the others: the castle's lobby and the palace doors, where the portal leads at those
   * stages. The Wyrd fight's is outside the old lab, and the gathering's in Burgh de Rott beside Veliaf. The first fight's own checkpoint, the camp by the forest (18930),
   * has no way back to the fight here. A talk the death closed starts again, as at a login, and a scene that opened while
   * they were dying opens anew.
   */
  function wakeInVampyrium(player) {
    const move = ({ x, y, z }) => player.moveTo(new Location(x, y, z));
    const current = stage(player);
    if (current === STAGE.WYRDS) {
      cleanupWyrdEncounter({ player });
      move(OLD_LAB_OUTSIDE);
    } else if (current === STAGE.FENCE_FOUND && [154, 156].includes(gatheringNativeStage(player))) {
      cleanupGatheringDrakan(player);
      wakeInBurghCellar(player);
      player.sendMessage(GATHERING_WAKE);
    } else if (current === STAGE.CASTLE) {
      move(CASTLE_VAMPYRIUM_ARRIVAL);
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.LOBBY);
      player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, CASTLE_GROUND_FLOOR);
      syncCastleRoom(player);
    } else if (current === STAGE.ESCAPE || current === STAGE.BLOOD_HUNT) {
      cleanupFirstBloodEncounter({ player });
      if (sotfaForest.sceneOf(player)) Scenes.end(player, false);
      move(BLOOD_HUNT_PARTY_ARRIVAL);
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, null);
      syncBloodHuntActors(player);
      recoverFirstBloodEncounter({ player });
    } else if (current === STAGE.SIEGE) {
      endSiegeDrakanBattle(player);
      bridge.sessions.get(player)?.leave(player, false);
      move(["hall", "breach"].includes(hallDefenceState(player).phase) ? SIEGE_HALL_CHECKPOINT : CASTLE_PALACE_ENTRANCE_ARRIVAL);
      handleSiegeLogin({ player });
    } else if (current === STAGE.PREPARATIONS) {
      move(CASTLE_PALACE_ENTRANCE_ARRIVAL);
      palace.sync(player);
      resumePreparationIntro({ player });
    } else {
      move(FINAL_CASTLE_ARRIVAL);
    }
    publishHelperVarbits(player);
  }

  function endSiegeDrakanBattle(player) {
    const area = player.getAttribute(SIEGE_DRAKAN_AREA_ATTRIBUTE);
    const fight = area && siegeDrakanEncounters.get(area);
    if (fight) {
      fight.finished = true;
      api.removeNpc(fight.boss);
      if (fight.efaritay) api.removeNpc(fight.efaritay);
      lowernielEarly.cleanup(fight);
      area.leave(player, false);
      siegeDrakanEncounters.delete(area);
    }
    player.setAttribute(SIEGE_DRAKAN_AREA_ATTRIBUTE, null);
  }

  function handleSiegeLogout({ player }) {
    if (!player) return;
    closeHallIntegrity(player);
    removeSiegeAranei(player);
  }

  function handleSiegeHallObject(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.SIEGE) return;
    const objectId = event.definition?.id ?? event.objectId;
    const { x, y, z } = event.location ?? {};
    const state = hallDefenceState(player);
    const inventory = player.getInventory();
    if (!["hall", "breach"].includes(state.phase) || event.object?.getPrivateArea?.() !== hall.sessions.get(player)) return;

    if (objectId === SIEGE_HALL.hammerCrate || objectId === SIEGE_HALL.potionCrate) {
      event.handled = true;
      const item = objectId === SIEGE_HALL.hammerCrate ? SIEGE_HALL.hammer : SIEGE_HALL.healingPotion;
      const hammer = item === SIEGE_HALL.hammer;
      if (inventory.contains(item)) {
        player.sendMessage(`You already have ${hammer ? "a hammer" : "healing potions"}.`);
        return;
      }
      const before = inventory.getAmount(item);
      inventory.adds(item, hammer ? 1 : SIEGE_HALL.healingPotions);
      if (inventory.getAmount(item) === before) {
        player.sendMessage("You have no room in your inventory.");
        return;
      }
      player.sendMessage(`You take ${hammer ? "a hammer" : "some healing potions"} from the crate.`);
      return;
    }

    if (objectId === SIEGE_HALL.barricade && x === 3167 && y === 7844 && z === 1) {
      event.handled = true;
      if (state.phase === "breach") { startSiegeDrakanBattle(player); return; }
      player.sendMessage("The reinforced door is still holding. Keep repairing the hall and helping the Aranei until Lowerniel breaks through.");
      return;
    }

    if (z !== 1 || state.phase !== "hall") return;
    const repairKey = `${x},${y}`;
    const repair = SIEGE_HALL.repairLocations.get(repairKey);
    if (!repair || objectId !== repair[0]) return;
    event.handled = true;
    if (!inventory.contains(SIEGE_HALL.hammer)) {
      player.sendMessage("You need a hammer from the crate in the hall to repair this.");
      return;
    }
    if (!state.damaged?.[repairKey]) {
      player.sendMessage("You have already repaired this part of the hall.");
      return;
    }
    const damaged = { ...state.damaged };
    delete damaged[repairKey];
    player.setAttribute(SIEGE_DEFENCE_ATTRIBUTE, { ...state, damaged });
    hall.refresh?.(player);
    player.getPacketSender().sendTypedMessage?.(api.core.ChatType.SPAM,
      repair[0] === SIEGE_HALL.damagedPillar ? "You repair the pillar." : "You repair the window.");
  }

  function routeSiegeHallWindowRepair(event) {
    const player = event?.player;
    const object = event?.object;
    const tile = object?.getLocation?.();
    if (!player || stage(player) !== STAGE.SIEGE || hallDefenceState(player).phase !== "hall" ||
      !tile || tile.getZ() !== 1 || object.getPrivateArea?.() !== hall.sessions.get(player)) return;
    const visibleId = event.definition?.id ?? event.objectId;
    const repair = SIEGE_HALL.repairLocations.get(`${tile.getX()},${tile.getY()}`);
    const option = event.definition?.getInteractions?.()?.[event.clickType - 1]?.toLowerCase();
    if (repair?.[0] !== SIEGE_HALL.damagedWindow ||
      (visibleId !== SIEGE_HALL.damagedWindow && event.objectId !== SIEGE_HALL.damagedWindow) || option !== "repair") return;

    // The north-wall windows are clipped from the outside; cache collision keeps
    // the interior tile directly south of each window reachable for its action.
    event.destination = { x: tile.getX(), y: tile.getY() - 1, z: tile.getZ() };
  }

  function healSiegeAranei(event) {
    const player = event?.player;
    const npc = event?.npc ?? event?.target;
    const npcId = event?.npcId ?? npc?.getId?.();
    if (!player || !npc || !SIEGE_HALL.injuredAranei.includes(npcId) ||
      stage(player) !== STAGE.SIEGE || hallDefenceState(player).phase !== "hall") return false;
    if (npc.getOwner?.() !== player || npc.getArea?.() !== hall.sessions.get(player)) return false;
    event.handled = true;
    const index = SIEGE_HALL.aranei.findIndex(def => def.injured === npcId);
    const state = hallDefenceState(player);
    const inventory = player.getInventory();
    if (!inventory.contains(SIEGE_HALL.healingPotion)) {
      player.sendMessage("The Aranei needs a healing potion from the crate in the hall.");
      return;
    }
    inventory.deleteNumber(SIEGE_HALL.healingPotion, 1);
    npc.setNpcTransformationId?.(SIEGE_HALL.aranei[index].normal);
    const injured = { ...(state.injured ?? {}) };
    delete injured[index];
    player.setAttribute(SIEGE_DEFENCE_ATTRIBUTE, { ...state, injured });
    player.getPacketSender().sendTypedMessage?.(api.core.ChatType.SPAM, "You heal the aranei.");
  }

  function handleSiegeDrakanHit(event) {
    const npc = event?.npc;
    const hit = event?.hit;
    const fight = npc && siegeDrakanEncounters.get(npc.getArea?.());
    if (!fight || npc !== fight.boss || fight.ending || !hit) return;
    let remaining = Math.max(0, npc.getHitpoints() - fight.thresholdHp);
    for (const part of hit.getHits?.() ?? []) {
      const damage = part.getDamage?.() ?? 0;
      if (damage <= 0) continue;
      const allowed = Math.min(remaining, damage);
      if (allowed < damage) part.setDamage(allowed);
      remaining -= allowed;
    }
    hit.updateTotalDamage?.();
  }

  function handleSiegeDrakanDeath(event) {
    const npc = event?.npc;
    const fight = npc && siegeDrakanEncounters.get(npc.getArea?.());
    if (!fight || npc !== fight.boss || fight.finished) return false;
    // The story exits at 58% health; never let the combat hit skip its cutscene.
    npc.setHitpoints(Math.max(1, fight.thresholdHp));
    fight.ending = true;
    playSiegeDrakanEnding(fight.player, npc.getId());
    return true;
  }

  function startWyrdBattle(player) {
    const existing = player.getAttribute(WYRD_AREA_ATTRIBUTE);
    if (existing && existing.isDestroyed?.() !== true) return true;
    // The cutscene is not resumed from its middle after a relog or failed
    // instance. Re-entering the fight returns native progress to its 144 step.
    if (player.getAttribute(WYRD_CUTSCENE_ATTRIBUTE)) {
      player.setAttribute(WYRD_CUTSCENE_ATTRIBUTE, false);
      Scenes.controls(player, false);
      quest.setStage(player, STAGE.WYRDS);
    }
    const area = new WyrdEncounterArea(player.getUsername?.());
    // Live starts the Wyrd at (2972, 7455) and the player at (2968, 7455) (rsprox_transcripts/239/4288.txt tick 27784).
    const boss = api.spawnNpc({ id: NpcIdentifiers.WYRD_8, x: 2972, y: 7455, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!boss) {
      player.sendMessage("The Wyrd could not be reached. Return to Veliaf and try again.");
      return false;
    }
    boss.setMultiCombat?.(true);
    boss.setMaxHitpoints(1100);
    boss.setHitpoints(1100);
    area.enter(player);
    area.enter(boss);
    player.setAttribute(WYRD_AREA_ATTRIBUTE, area);
    player.moveTo(new Location(2968, 7455, 0));
    wyrdEncounters.set(area, { area, boss, player, phase: 1, lastCycle: -1, introComplete: false,
      nextAttackAt: Number.MAX_SAFE_INTEGER,
      impactAt: 0, secondImpactAt: 0, warning: null, sequenceStep: 0, half: "A", arms: [], slams: [], playerLineAt: 0, playerLine: null,
      standUntil: 0, lastActive: 0,
      wallMessageAt: 0, wallHitAt: 0, bloodyScreechAt: 0, poolTiles: new Set(), bloodyBlast: false, blastRadius: 0, blastEndsAt: 0, finished: false,
      ending: false, thresholdsSeen: new Set() });
    return true;
  }

  /** The Wyrd breaking free, from there to its last line: it stays bound until then, so the talk opens again whenever it closes. */
  function playWyrdOpening(player, npcId) {
    if (!talkClosed(player)) return;
    startTranscript(api, player, npcId, PAGE, "fighting-wyrds-talking-to-veliaf-outside-the-ruins",
      steps => steps.slice(steps.findIndex(step => step.id === "4G5OZg") + 1));
  }

  function activateWyrdEncounter(player) {
    const area = player?.getAttribute?.(WYRD_AREA_ATTRIBUTE);
    const encounter = area && wyrdEncounters.get(area);
    if (!encounter || encounter.player !== player || encounter.finished || encounter.introComplete) return false;
    encounter.introComplete = true;
    encounter.nextAttackAt = World.getProcessCycle() + 4;
    return true;
  }

  function startWyrdEnding(encounter) {
    const { player, boss } = encounter;
    if (encounter.finished || stage(player) !== STAGE.WYRDS) return false;
    if (player.getDialogueManager?.()?.isActive?.()) return false;
    // Native 146 marks the held 10% scene and is published before its first line.
    player.setAttribute(WYRD_CUTSCENE_ATTRIBUTE, true);
    quest.setStage(player, STAGE.WYRDS);
    if (!startTranscript(api, player, boss.getId(), PAGE, "fighting-wyrds-upon-reaching-10-hp")) {
      player.setAttribute(WYRD_CUTSCENE_ATTRIBUTE, false);
      return false;
    }
    encounter.ending = true;
    encounter.pendingEnding = false;
    encounter.thresholdsSeen.add(10);
    // The 10% scene is mandatory: stop autoattacks, pending targets and movement.
    player.getCombat().reset();
    boss.getCombat().reset();
    Scenes.controls(player, true, true);
    shots.playBeat(player, "wyrdTenPercent");
    return true;
  }

  function handleWyrdDeath(event) {
    if (handleSiegeDrakanDeath(event)) return;
    if (handleDrakanDeath(event)) return;
    const npc = event?.npc;
    const area = npc?.getArea?.();
    const encounter = area && wyrdEncounters.get(area);
    if (!encounter || npc !== encounter.boss || encounter.finished || event?.killer !== encounter.player) return;
    // A lethal hit can skip over 10% between NPC processing ticks. Keep the same
    // story outcome as the threshold trigger: Safalaan knocks the player out and flees.
    encounter.pendingEnding = true;
    startWyrdEnding(encounter);
  }

  function handleWyrdBeforeDeath(event) {
    const npc = event?.npc;
    const area = npc?.getArea?.();
    const encounter = area && wyrdEncounters.get(area);
    if (!encounter || npc !== encounter.boss || encounter.finished || event.preventDeath) return;
    // The story cutscene happens at 10% health, not after the NPC's death task.
    // Preserve the boss at that threshold when one large hit would otherwise kill it.
    event.preventDeath = true;
    npc.setHitpoints(110);
    encounter.pendingEnding = true;
    startWyrdEnding(encounter);
  }

  function cleanupWyrdEncounter({ player } = {}) {
    if (!player) return;
    const area = player.getAttribute(WYRD_AREA_ATTRIBUTE);
    const encounter = area && wyrdEncounters.get(area);
    if (encounter) {
      encounter.finished = true;
      clearWyrdPools(encounter, false);
      api.removeNpc(encounter.boss);
      Scenes.controls(player, false);
      area.leave(player, false);
      wyrdEncounters.delete(area);
    }
    player.setAttribute(WYRD_AREA_ATTRIBUTE, null);
  }

  function recoverWyrdEncounterOnLogin({ player } = {}) {
    if (!player || stage(player) !== STAGE.WYRDS) return;
    const location = player.getLocation?.();
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    const z = location?.getZ?.() ?? location?.z;
    // The Wyrd's combat room is process-local. A restart can restore the saved
    // instance tile without its NPC/area, so return only that unfinished stage
    // to the ruins' entrance, which starts it again.
    if (z !== 0 || x < 2944 || x > 3007 || y < 7424 || y > 7487) return;
    const area = player.getAttribute(WYRD_AREA_ATTRIBUTE);
    if (area && area.isDestroyed?.() !== true) return;
    player.setAttribute(WYRD_AREA_ATTRIBUTE, null);
    player.moveTo(new Location(OLD_LAB_OUTSIDE.x, OLD_LAB_OUTSIDE.y, OLD_LAB_OUTSIDE.z));
    player.sendMessage("The Wyrd is no longer here. Enter the ruins to try again.");
  }

  /**
   * Back into the old lab once the fight has begun (rsprox 239/4288, ticks 28608-28614): the screen fades out, the player
   * is inside two ticks later and it fades in, with no words: the Wyrd is loose already.
   */
  function enterOldLab(event) {
    const { player, objectId, location } = event ?? {};
    if (objectId !== OLD_LAB_ENTRY.id || location?.x !== OLD_LAB_ENTRY.x || location?.y !== OLD_LAB_ENTRY.y ||
      !player || quest.isComplete(player) || stage(player) !== STAGE.WYRDS) return false;
    event.handled = true;
    if (enteringOldLab.has(player)) return true;
    enteringOldLab.add(player);
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      if (player.getHitpoints() > 0 && startWyrdBattle(player)) activateWyrdEncounter(player);
    });
    Scenes.later(player, 4, () => {
      enteringOldLab.delete(player);
      Scenes.controls(player, false);
      Scenes.fade(player, false);
    });
    return true;
  }

  function inspectWyrdFence(event) {
    const player = event?.player;
    const name = String(event?.definition?.getName?.() ?? "").toLowerCase();
    const objectId = event?.objectId ?? event?.definition?.id ?? event?.definition?.getId?.();
    // The transcript calls this scenery the broken fence; the cache exposes Fence
    // parents 61264/61268 and their Inspect children 61265/61269. Accept either the
    // object option or the legacy Examine path, restricted to the recorded tile.
    if (!player || !player.getAttribute(WYRD_DEFEATED_ATTRIBUTE) ||
      (!["broken fence", "fence"].includes(name) && ![61264, 61265, 61268, 61269].includes(objectId))) return false;
    const location = event.location ?? player.getLocation?.();
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    if (x == null || y == null || Math.max(Math.abs(x - 3562), Math.abs(y - 3323)) > 2) return false;
    event.handled = true;
    const startedFence = startTranscript(api, player, 0, PAGE, "fighting-wyrds-inspecting-the-broken-fence");
    if (startedFence) shots.playBeat(player, "brokenFence");
    return startedFence;
  }

  function recoverWyrdBurghLandingOnLogin({ player } = {}) {
    if (!player || ![STAGE.FENCE_FOUND, STAGE.FINAL].includes(stage(player)) ||
      !player.getAttribute(WYRD_DEFEATED_ATTRIBUTE) || player.getAttribute(FINAL_PORTAL_USED_ATTRIBUTE)) return;
    const location = player.getLocation?.();
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    const z = location?.getZ?.() ?? location?.z;
    // Migrate saves made by the earlier broken-fence handler, which advanced
    // through the Burgh return but left the player at the swamp fence.
    if (z === 0 && x === 3562 && [3322, 3323].includes(y)) {
      player.moveTo(new Location(WYRD_BURGH_RETURN.x, WYRD_BURGH_RETURN.y, WYRD_BURGH_RETURN.z));
    }
  }

  const SLEPE_REFINERY_NATIVE_STAGES = Object.freeze({
    route: 48, tomb: 50, pickaxe: 52, mined: 54, tunnel: 56,
    fight: 58, cleared: 60, freed: 62, escaped: 64,
  });

  function slepeNativeStage(player) {
    const phase = player?.getAttribute("the-blood-moon-rises:refinery-progress")?.phase;
    if (phase) {
      // Once the refinery route reaches the castle lobby, later native stages
      // (66+) must win over the refinery's own escaped stage 64.
      if (phase === "escaped" && Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) >= 66) {
        return Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE));
      }
      return SLEPE_REFINERY_NATIVE_STAGES[phase] ?? 48;
    }
    return derivedSlepeNativeStage(player?.getAttribute(SLEPE_STORY_ATTRIBUTE) ?? {});
  }

  function nativeStage(value, player) {
    if (value === STAGE.SLEPE) return slepeNativeStage(player);
    if (value === STAGE.WYRDS) return player?.getAttribute(WYRD_CUTSCENE_ATTRIBUTE) ? 146 : 144;
    if (value === STAGE.WYRD_DEFEATED) return 148;
    // A login publishes the gathering's own steps: the people in the cellar and in the castle only show at theirs.
    if (value === STAGE.FENCE_FOUND) return gatheringNativeStage(player);
    if (value === STAGE.COMPLETE) return 178;
    if (value === STAGE.STARTED) {
      // Captured start: accepting Sarius sets 2, the closing line sets 4, coming down
      // into the hideout sets 6, the shrine sets 8, and Ivan packing sets 10.
      if (player?.getAttribute(HIDEOUT_IVAN_PACKED)) return 10;
      if (player?.getAttribute(HIDEOUT_SHRINE_INSPECTED)) return 8;
      if (player?.getAttribute(HIDEOUT_SEARCHED)) return 6;
      return player?.getAttribute(START_DIALOGUE_COMPLETE) ? 4 : 2;
    }
    if (value === STAGE.RETURNED) return 14;
    if (value === STAGE.HIDEOUT) {
      // "I'm ready." arms the trip (10); the Lowerniel cutscene opens at 12.
      return player?.getAttribute(HIDEOUT_CUTSCENE_STARTED) ? 12 : 10;
    }
    if (value === STAGE.CASTLE) return Number(player?.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70;
    if (value === STAGE.ESCAPE) {
      return player?.getAttribute(HUNT_ATTRIBUTE)?.finalDialogueComplete ? 84 : 82;
    }
    if (value === STAGE.BLOOD_HUNT) {
      const huntStage = Number(player?.getAttribute(HUNT_ATTRIBUTE)?.nativeStage);
      return Number.isInteger(huntStage) && huntStage >= 84 && huntStage <= 100 ? huntStage : 84;
    }

    if (value === STAGE.PREPARATIONS) {
      const prep = player?.getAttribute(PREP_ATTRIBUTE) ?? {};
      if (prep.introStarted && !prep.introComplete) return 98;
      if (prep.flail && prep.stakes) return 114;
      if (prep.flail) return 112;
      if (prep.preparationsDiscussed) return 110;
      if (prep.safalaanAnswered) return 108;
      if (prep.stewFed) return 106;
      if (player?.getInventory?.().contains(PREP.stew)) return 104;
      if (prep.gatherStarted) return 102;
      return prep.introComplete ? 100 : 102;
    }
    if (value === STAGE.SIEGE) {
      const phase = player?.getAttribute(SIEGE_DEFENCE_ATTRIBUTE)?.phase;
      return ({ 'fall-back': 118, hall: 120, breach: 122 })[phase] ?? 116;
    }
    if (value === STAGE.THEATRE) {
      const saved = Number(player?.getAttribute(THEATRE_NATIVE_STAGE_ATTRIBUTE));
      return Number.isInteger(saved) && saved >= 124 && saved <= 162 ? saved : 124;
    }
    if (value === STAGE.FINAL) {
      const saved = Number(player?.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE));
      if (Number.isInteger(saved) && saved >= 164 && saved <= 176) return saved;
      if (player?.getAttribute(DRAKAN_ENCOUNTER_COMPLETE)) return 174;
      if (player?.getAttribute(DRAKAN_DEATH_CONFIRMED)) return 172;
      if (player?.getAttribute(FINAL_PORTAL_USED_ATTRIBUTE)) return 168;
      if (player?.getAttribute(FINAL_PORTAL_OPEN_ATTRIBUTE)) return 166;
      return 164;
    }
    return value;
  }

  function setTheatreNativeStage(player, value) {
    if (!player || !Number.isInteger(value) || value < 124 || value > 162) return;
    player.setAttribute(THEATRE_NATIVE_STAGE_ATTRIBUTE, value);
    player.getPacketSender?.().sendVarbit?.(15464, value);
    syncTheatreActors(player);
  }

  function cleanupTheatreActors(player) {
    const actors = theatreActors.get(player);
    if (!actors) return;
    for (const npc of actors) api.removeNpc(npc);
    theatreActors.delete(player);
  }

  function syncTheatreActors(player) {
    if (!player) return;
    // Ivan keeps watch outside the old lab while the Wyrd fight is on (rsprox 239/4288, tick 28016).
    const watching = stage(player) === STAGE.WYRDS;
    const gathering = stage(player) === STAGE.FENCE_FOUND;
    if (stage(player) !== STAGE.THEATRE && !watching && !gathering) {
      cleanupTheatreActors(player);
      return;
    }
    let native = Number(player.getAttribute(THEATRE_NATIVE_STAGE_ATTRIBUTE)) || 124;
    const location = player.getLocation?.();
    if (!gathering && native === 130 && location?.getZ?.() === 0 &&
      location.getX() >= 3640 && location.getX() <= 3690 &&
      location.getY() >= 3200 && location.getY() <= 3245) {
      // A saved stage-130 player who already travelled by the medallion is at
      // the recorded destination; finish the missed native travel update.
      player.setAttribute(THEATRE_NATIVE_STAGE_ATTRIBUTE, 132);
      player.getPacketSender?.().sendVarbit?.(15464, 132);
      native = 132;
    }
    const actors = theatreActors.get(player) ?? [];
    const party = gatheringNativeStage(player) < 158 ? GATHERING_PARTY : GATHERING_VELIAF;
    const desired = gathering ? party : watching ? [[15851, 3541, 3260, 0]] : native < 128
      ? [[NpcIdentifiers.IVAN_STROM_13, 3606, 3416, 0]]
      : native < 132
        ? [[15855, 3492, 9626, 0], [15872, 3493, 9628, 0], [15955, 3494, 9627, 0]]
        // The native recording places Sugadinti just west of the Theatre entrance.
        : native >= 132 && native <= 136
          ? [[15956, 3670, 3219, 0]]
          // RSProx places the post-Theatre Veliaf and Ivan outside the old lab.
          // 15874/15851 are transform parents that resolve to their Talk-to
          // children (15878/15855) on native 140-142.
          : native >= 140 && native <= 142
            ? [[15874, 3541, 3257, 0], [15851, 3541, 3260, 0]]
            : [];
    if (actors.length === desired.length && actors.every((npc, index) =>
      !npc.isDestroyed?.() && npc.getId?.() === desired[index][0])) return;
    cleanupTheatreActors(player);
    const spawned = desired.map(([id, x, y, z]) => api.spawnNpc({ id, x, y, z,
      wanderRadius: 0, owner: player, ownerOnly: true })).filter(Boolean);
    if (spawned.length) theatreActors.set(player, spawned);
  }

  function syncHideoutIvan(event) {
    const player = event?.player;
    if (!player || (event.key && event.key !== "the_blood_moon_rises" && event.key !== "sins_of_the_father")) return;
    const value = stage(player);
    // Cache NPC 5049 is invisible at 0, becomes the ordinary blisterwood Ivan
    // at 1, and the trade/disguise variant at 2.
    // He is away from the start until he has packed for Darkmeyer (rsprox 4288 ticks 197, 365).
    // After Sins of the Father he trades there until this quest takes him elsewhere, and after it.
    const afterSins = (value < STAGE.STARTED || value >= STAGE.COMPLETE) && hasQuest(player, "sins_of_the_father");
    const packed = value === STAGE.STARTED && player.getAttribute(HIDEOUT_IVAN_PACKED);
    // Back from Darkmeyer he is there to talk to (3, tick 1068), and still while he is expected in Slepe (4, tick 1124).
    // Both show the Ivan without Trade. Live's 5 and 6 show him in Slepe and Paterdomus only, where this quest spawns its own.
    const variant = packed || value === STAGE.HIDEOUT || afterSins ? 2
      : value === STAGE.RETURNED ? 3
      : value === STAGE.SLEPE && derivedSlepeNativeStage(slepeStory(player)) === 16 ? 4 : 0;
    player.getPacketSender().sendVarbit(HIDEOUT_IVAN_VARBIT, variant);
  }

  function inMyrequeHideout(player) {
    const at = player.getLocation();
    return at.getX() >> 6 === 56 && at.getY() >> 6 === 150;
  }

  /** Looking for Ivan: the trapdoor's fade clears, then the player finds the hideout empty (rsprox 4288 ticks 288-291). */
  function lookForIvan({ player }) {
    const looking = () => stage(player) === STAGE.STARTED && player.getAttribute(START_DIALOGUE_COMPLETE) &&
      !player.getAttribute(HIDEOUT_SEARCHED) && !player.getAttribute(HIDEOUT_SHRINE_INSPECTED) && inMyrequeHideout(player);
    if (!player || !looking()) return;
    api.core.TaskManager.submit(new api.core.CountdownTask(player, 3, () => {
      if (!player.isRegistered() || !looking()) return;
      player.setAttribute(HIDEOUT_SEARCHED, true);
      player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.STARTED, player));
      // p1 tick 240: 15464 4->6 and myq6_sarius_guile_vis 1->0 on the same tick, before Ivan's empty hideout line.
      player.getPacketSender().sendVarbit(SARIUS_VIS_VARBIT, 0);
      startTranscript(api, player, NpcIdentifiers.IVAN_STROM_13, PAGE, "starting-out-in-the-myreque-hideout");
    }));
  }

  // follower_npc: live's follower is myq6_ivan_follower (15854), the multi of the Ivan we spawn. 239/04288 has it from "In that case,
  // lead on." to the manor stairs, and again from Paterdomus's mausoleum to the fight with the monks.
  function showIvanFollowing(player, npc) {
    const sender = player.getPacketSender();
    const current = sender.getVarp(FOLLOWER_VARP) | 0;
    const own = current > 0 && current >>> 16 === IVAN_FOLLOWER_NPC;
    const value = npc ? (IVAN_FOLLOWER_NPC << 16) | npc.getIndex() : -1;
    // A pet keeps the slot it has.
    if (current === value || (!own && (!npc || current > 0))) return;
    sender.sendConfig(FOLLOWER_VARP, value);
  }

  function followPlayer(npc, player) {
    const from = npc.getLocation(), to = player.getLocation();
    if (from.getZ() !== to.getZ() || from.getDistance(to) > 12) {
      npc.moveTo(new Location(to.getX() - 1, to.getY(), to.getZ()));
    } else if (from.getDistance(to) > 1) {
      api.core.PathFinder.calculateWalkRoute(npc, to.getX(), to.getY());
    }
  }

  function removeSlepeIvan(player) {
    const npc = slepeIvans.get(player);
    if (npc) { showIvanFollowing(player, null); api.removeNpc(npc); }
    slepeIvans.delete(player);
  }

  function cleanupSlepeIvan({ player }) {
    if (!player) return;
    removeSlepeIvan(player);
    const paterdomusIvan = paterdomusIvans.get(player);
    if (paterdomusIvan?.npc) api.removeNpc(paterdomusIvan.npc);
    paterdomusIvans.delete(player);
    const roy = slepeRoys.get(player);
    if (roy) api.removeNpc(roy);
    slepeRoys.delete(player);
  }

  function cleanupSlepeStory(event) {
    if (event?.player && stage(event.player) !== STAGE.SLEPE && manorFightOf(event.player)) leaveManor(event.player);
  }

  function inSlepe(player) {
    const location = player?.getLocation?.();
    if (!location) return false;
    const x = location.getX(), y = location.getY(), z = location.getZ();
    return z === 0 && x >= 3648 && x <= 3791 && y >= 3232 && y <= 3407;
  }

  function syncSlepeIvan(event) {
    const player = event?.player;
    if (!player) return;
    const along = slepeStory(player).ivanFollowing && inSlepeTunnel(player);
    // From the manor he goes on to Paterdomus by himself.
    if (stage(player) !== STAGE.SLEPE || !(inSlepe(player) || along) || slepeStory(player).manorComplete) { removeSlepeIvan(player); return; }
    if (slepeIvans.get(player)) return;
    const story = player.getAttribute(SLEPE_STORY_ATTRIBUTE) ?? {};
    const location = player.getLocation();
    const x = story.ivanFollowing ? Math.max(3727, location.getX() - 1) : 3729;
    const y = story.ivanFollowing ? location.getY() : 3308;
    const npc = api.spawnNpc({ id: NpcIdentifiers.IVAN_STROM_4, x, y, z: location.getZ(),
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    npc.setScriptedMovement?.(true);
    slepeIvans.set(player, npc);
  }

  function syncSlepeRoy(event) {
    const player = event?.player;
    if (!player) return;
    if (stage(player) !== STAGE.SLEPE || !inSlepe(player)) {
      const npc = slepeRoys.get(player);
      if (npc) api.removeNpc(npc);
      slepeRoys.delete(player);
      return;
    }
    if (slepeRoys.has(player)) return;
    const roy = api.spawnNpc({ id: NpcIdentifiers.ROY, x: 3750, y: 3296, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!roy) return;
    roy.setScriptedMovement?.(true);
    slepeRoys.set(player, roy);
  }

  function processSlepeIvan({ player }) {
    if (!player) return;
    syncSlepeIvan({ player });
    syncSlepeRoy({ player });
    const npc = slepeIvans.get(player);
    if (!npc || stage(player) !== STAGE.SLEPE) return;
    const story = player.getAttribute(SLEPE_STORY_ATTRIBUTE) ?? {};
    if (!story.ivanFollowing) return;
    showIvanFollowing(player, npc);
    followPlayer(npc, player);
  }

  /** The tunnel from the church to the manor: a follower comes along (rsprox 239/04288 clears it only on the manor's stairs). */
  function inSlepeTunnel(player) {
    const location = player?.getLocation?.();
    return Boolean(location) && location.getX() >= 3700 && location.getX() <= 3775 && location.getY() >= 9680 && location.getY() <= 9775;
  }
  /** The ladder to Crombwick Manor opens the fight for a player on the pub clue, and its clear until Ivan has gone. */
  function manorOpenFor(player) {
    const story = slepeStory(player);
    return stage(player) === STAGE.SLEPE && story.royClue === true && !story.manorComplete &&
      (story.ivanFollowing === true || story.manorEnemiesDefeated === true);
  }

  function manorFightOf(player) {
    return Scenes.get(player)?.name === MANOR_SCENE_NAME ? manorFights.get(player) ?? null : null;
  }

  /** Ladder 32642 into the copy (it plays as the map's ladder for anyone else), and the trapdoor out of it. */
  function handleManorObject(event) {
    const { player, objectId, clickType } = event;
    if (!player || event.handled) return;
    if (manorFightOf(player)) {
      const escape = objectId === MANOR_TRAPDOOR_ESCAPE && (clickType === 1 || clickType === 2);
      if (!escape && !(objectId === MANOR_TRAPDOOR_OPEN && clickType === 1)) return;
      event.handled = true;
      // "Quick-escape" is the way out with no climb (a guess: the recording never uses either).
      if (escape && clickType === 2) leaveManor(player);
      else manorTrip(player, CLIMB_DOWN_ANIMATION, 255, () => leaveManor(player));
      return;
    }
    const at = event.object?.getLocation?.();
    if (objectId !== MANOR_LADDER.id || clickType !== 1 || at?.getX() !== MANOR_LADDER.x || at?.getY() !== MANOR_LADDER.y ||
      at?.getZ() !== MANOR_LADDER.z || !manorOpenFor(player) || Scenes.get(player)) return;
    event.handled = true;
    manorTrip(player, CLIMB_UP_ANIMATION, MANOR_LADDER_FADE_ALPHA, () => openManorScene(player));
  }

  /** The climb, fade out, minimap off, `arrive` and the fade back in, on the recorded ticks (239/04288 1495-1498). */
  function manorTrip(player, animation, alpha, arrive) {
    const start = player.getLocation().clone();
    const movement = player.getMovementQueue();
    let aborted = false;
    // One who has been moved away or has died meanwhile is not brought along.
    const gone = () => !player.getLocation().equals(start) || player.getHitpoints() <= 0;
    movement.reset().setBlockMovement(true);
    const settle = () => {
      movement.setBlockMovement(false);
      player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, 0);
    };
    Scenes.later(player, MANOR_TRIP_TICKS.climb, () => {
      if (gone()) {
        aborted = true;
        settle();
        return;
      }
      player.performAnimation(new Animation(animation));
      Scenes.fade(player, true, MANOR_FADE_CYCLES, alpha);
    });
    Scenes.later(player, MANOR_TRIP_TICKS.minimap, () => {
      if (!aborted) player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF);
    });
    Scenes.later(player, MANOR_TRIP_TICKS.move, () => {
      if (aborted) return;
      if (!gone()) { arrive(); return; }
      aborted = true;
      settle();
      Scenes.closeFade(player);
    });
    Scenes.later(player, MANOR_TRIP_TICKS.fadeIn, () => {
      if (aborted) return;
      settle();
      Scenes.fade(player, false, MANOR_FADE_CYCLES, alpha);
    });
  }

  /** At startup, as the monster data is loaded after the plugins register. */
  function setVyrewatchCombat() {
    for (const [id] of MANOR_VYREWATCH) {
      const definition = api.core.NpcDefinition.forId(id);
      Object.assign(definition, VYREWATCH_COMBAT, { stats: [...VYREWATCH_LEVELS, ...definition.getStats().slice(VYREWATCH_LEVELS.length)] });
    }
  }

  /** Out of the copy to the tunnel under the trapdoor. */
  function leaveManor(player) {
    Scenes.end(player, false);
    player.moveTo(new Location(...MANOR_EXIT));
  }

  function openManorScene(player) {
    const story = slepeStory(player);
    const cleared = story.manorEnemiesDefeated === true;
    const scene = Scenes.open(player, MANOR_SCENE_NAME, MANOR_BOUNDS, {
      multi: true,
      canTeleport: () => null,
      npcAggression: () => null,
      musicTrack: cleared ? MANOR_CLEARED_TRACK : MANOR_FIGHT_TRACK,
    }, { instance: { sourceChunk: MANOR_SOURCE_CHUNK, size: 13 }, at: MANOR_ENTRY, exit: MANOR_EXIT });
    const fight = { scene, foes: new Set(), allies: [], trapdoor: null };
    manorFights.set(player, fight);
    removeSlepeIvan(player);
    for (const [id, x, y, face] of MANOR_CORPSES) Scenes.loc(scene, { id, x, y, z: 0, face });
    placeManorTrapdoor(fight, cleared ? MANOR_TRAPDOOR_OPEN : MANOR_TRAPDOOR_ESCAPE);
    for (const ally of MANOR_ALLIES) {
      const [x, y] = cleared ? ally.steps.at(-1) : ally.at;
      fight.allies.push(Scenes.actor(scene, cleared ? ally.done : ally.combat, [x, y, 0], null));
    }
    if (cleared) return;
    for (const [id, x, y] of MANOR_VYREWATCH) {
      const npc = Scenes.actor(scene, id, [x, y, 0], null);
      if (!npc) continue;
      fight.foes.add(npc);
    }
    // An attack on the tick the player lands is dropped, as they are still being placed.
    Scenes.later(scene, 1, () => {
      MANOR_ALLIES.forEach((ally, index) => {
        for (const [x, y] of ally.walk) Scenes.walk(fight.allies[index], [x, y, 0]);
      });
      for (const npc of fight.foes) if (npc.getId() === MANOR_HUNTER.id) Scenes.walk(npc, [...MANOR_HUNTER.walk, 0]);
    });
    for (const [id, tick] of MANOR_ATTACK_TICKS) {
      Scenes.later(scene, tick, () => {
        for (const npc of fight.foes) if (npc.getId() === id) npc.getCombat?.().attack?.(player);
      });
    }
    if (!story.manorEntered) {
      player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, manorEntered: true });
      syncSlepeNativeStage(player);
    }
    Scenes.later(scene, MANOR_ENTRY_LINE_TICKS, () =>
      startTranscript(api, player, NpcIdentifiers.VELIAF_HURTZ, PAGE, "the-truth-hurtz-upon-entering-crombwick-manor"));
  }

  /** The trapdoor on its tile: the escape one while Vyrewatch stand, the open one from the clear. */
  function placeManorTrapdoor(fight, id) {
    if (fight.trapdoor) {
      api.core.ObjectManager.deregister(fight.trapdoor, true);
      fight.scene.locs.splice(fight.scene.locs.indexOf(fight.trapdoor), 1);
    }
    const [x, y, z] = MANOR_TRAPDOOR_TILE;
    fight.trapdoor = Scenes.loc(fight.scene, { id, x, y, z, face: 0 });
  }

  /** Last Vyrewatch down (1589): 24, the open trapdoor and track 557; the allies step to their places and change form. */
  function finishManorFight(player, fight) {
    const { scene } = fight;
    player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...slepeStory(player), manorEnemiesDefeated: true });
    syncSlepeNativeStage(player);
    scene.rules.musicTrack = MANOR_CLEARED_TRACK;
    placeManorTrapdoor(fight, MANOR_TRAPDOOR_OPEN);
    for (const step of [0, 1]) {
      Scenes.later(scene, step + 1, () => MANOR_ALLIES.forEach((ally, index) => {
        const [x, y] = ally.steps[step];
        fight.allies[index]?.moveTo(Scenes.tileFor(scene, [x, y, 0]));
      }));
    }
    Scenes.later(scene, MANOR_ALLIES_TRANSFORM_TICKS, () => MANOR_ALLIES.forEach((ally, index) => {
      const [x, y] = ally.steps.at(-1);
      if (fight.allies[index]) Scenes.removeActor(scene, fight.allies[index]);
      fight.allies[index] = Scenes.actor(scene, ally.done, [x, y, 0], null);
    }));
  }

  function handleManorDeath(event) {
    const npc = event?.npc;
    const owner = npc?.__questSceneOwner;
    const fight = owner && manorFightOf(owner);
    if (!fight || !fight.foes.delete(npc) || fight.foes.size > 0) return;
    finishManorFight(owner, fight);
  }

  /** The "Ivan departs." box (1637-1641): the screen fades, 26 and Ivan gone on the third tick, the fade back in with the box's continue. */
  function ivanDeparts(player, event) {
    event.box = { statement: true, holdTicks: IVAN_DEPARTS_TICKS.fadeIn };
    Scenes.fade(player, true, MANOR_FADE_CYCLES, MANOR_LADDER_FADE_ALPHA);
    Scenes.later(player, IVAN_DEPARTS_TICKS.minimap, () => player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF));
    Scenes.later(player, IVAN_DEPARTS_TICKS.depart, () => {
      player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...slepeStory(player), manorComplete: true });
      syncSlepeNativeStage(player);
      const fight = manorFightOf(player);
      if (fight?.allies[0]) Scenes.removeActor(fight.scene, fight.allies[0]);
    });
    Scenes.later(player, IVAN_DEPARTS_TICKS.fadeIn, () => {
      player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, 0);
      Scenes.fade(player, false, MANOR_FADE_CYCLES, MANOR_LADDER_FADE_ALPHA);
    });
  }

  /** A scene that ends (a teleport, a death, a logout): its fight state goes. */
  function handleSceneEnd(player, scene) {
    if (scene?.name !== MANOR_SCENE_NAME) return;
    manorFights.delete(player);
    Scenes.closeFade(player);
  }

  function handleSlepeJournalCondition({ player, stepId }) {
    if (!player || !["eNc25m", "lq2B7i"].includes(stepId)) return null;
    const hasSpace = player.getInventory().getFreeSlots() > 0;
    return stepId === "eNc25m" ? hasSpace : !hasSpace;
  }

  function readSlepeJournal(event) {
    const player = event?.player;
    if (!player || event.itemId !== ItemIdentifiers.SQUIRES_JOURNAL) return;
    event.handled = true;
    // rsprox 4288 tick 1828: the first Read turns myq6 28 -> 30 as the book opens.
    const story = slepeStory(player);
    if (stage(player) === STAGE.SLEPE && story.journalGiven && !story.journalRead) {
      player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, journalRead: true });
      syncSlepeNativeStage(player);
    }
    books.read(player, "squires_journal");
  }

  function slepeStory(player) { return player?.getAttribute(SLEPE_STORY_ATTRIBUTE) ?? {}; }

  function paterdomusLocation(player) {
    const loc = player?.getLocation?.();
    if (!loc) return null;
    return { x: loc.getX(), y: loc.getY(), z: loc.getZ() };
  }

  function inPaterdomusCellar(player) {
    const { x, y, z } = paterdomusLocation(player) ?? {};
    return z === 0 && x >= 3434 && x <= 3450 && y >= 9880 && y <= 9910;
  }

  function nearPaterdomusTemple(player) {
    const { x, y } = paterdomusLocation(player) ?? {};
    return x >= 3396 && x <= 3432 && y >= 3470 && y <= 3510;
  }

  function inPaterdomusTemple(player, plane) {
    const { x, y, z } = paterdomusLocation(player) ?? {};
    return z === plane && x >= 3408 && x <= 3419 && y >= 3483 && y <= 3494;
  }

  function spawnPaterdomusIvan(player, tile) {
    const key = `${tile.x},${tile.y},${tile.z}`;
    const existing = paterdomusIvans.get(player);
    if (existing?.key === key && existing.npc?.isRegistered?.() !== false) return existing.npc;
    if (existing?.npc) api.removeNpc(existing.npc);
    const ivan = api.spawnNpc({ id: NpcIdentifiers.IVAN_STROM_4, ...tile,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (ivan) {
      ivan.setScriptedMovement?.(true);
      paterdomusIvans.set(player, { npc: ivan, key });
    }
    return ivan;
  }

  // Quest Helper's varbit map runs 16-44 through the Slepe and Paterdomus
  // chapters; the castle refinery owns 48-64 after "Lead the way". Mirror those
  // cache stages as the story flags change so NPC/object morphs see real progress.
  // rsprox 239/04288: 18 as Ivan asks where to start, 20 after Roy, 22 entering the manor, 24 with it cleared, 26 as Ivan departs,
  // 28 with the journal in hand, 30 once read, 32 when the monks are to be cleared out and 34 as that fight begins.
  // 36 with the monks dead, 38 as the search for the writings starts, 40 with the six books placed, 42 with the writings in
  // hand, 44 once read and 46 back in the mausoleum before choosing how to reach the tomb.
  function derivedSlepeNativeStage(story) {
    if (story.returnedToMausoleum || story.tombRouteStarted) return 46;
    if (story.writingsRead) return 44;
    if (story.writingsGiven) return 42;
    if (story.booksPlaced) return 40;
    if (story.monksCleared) return story.upstairsTalked ? 38 : 36;
    if (story.monksRequested) return story.monksBattleStarted ? 34 : 32;
    if (story.upstairsTalked) return 30;
    if (story.journalRead) return 30;
    if (story.journalGiven) return 28;
    if (story.manorComplete) return 26;
    if (story.manorEnemiesDefeated) return 24;
    if (story.manorEntered) return 22;
    if (story.royClue) return 20;
    if (story.ivanMet || story.ivanFollowing) return 18;
    return 16;
  }

  function syncSlepeNativeStage(player) {
    if (!player || stage(player) !== STAGE.SLEPE) return;
    // The refinery owns 48-64 while its route is active.
    if (player.getAttribute("the-blood-moon-rises:refinery-progress")?.phase) return;
    const value = derivedSlepeNativeStage(slepeStory(player));
    if (Number(player.getAttribute(SLEPE_NATIVE_STAGE_ATTRIBUTE)) === value) return;
    player.setAttribute(SLEPE_NATIVE_STAGE_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(15464, value);
    syncHideoutIvan({ player });
  }

  // Quest Helper's ground floor for this scene: the front-door threshold plus the
  // temple interior (3409-3418, 3483-3494). The captured 32 -> 34 transition happens
  // on the tick after the player steps through the opened 3489/3490 doors.
  function inPaterdomusBattleZone(player) {
    const { x, y, z } = paterdomusLocation(player) ?? {};
    return z === 0 && x >= 3409 && x <= 3418 && y >= 3483 && y <= 3494;
  }

  function inPaterdomusBattleBounds(player) {
    const { x, y, z } = paterdomusLocation(player) ?? {};
    return z === 0 && x >= 3408 && x <= 3418 && y >= 3483 && y <= 3494;
  }

  function cleanupPaterdomusBattle(player) {
    const battle = player && paterdomusBattles.get(player);
    if (!battle) return;
    paterdomusBattles.delete(player);
    for (const npc of battle.actors) if (npc?.isRegistered?.() !== false) api.removeNpc(npc);
    for (const object of battle.locs) player.getPacketSender?.().sendObjectRemoval?.(object);
    if (battle.area && player.getArea?.() === battle.area) battle.area.leave(player, false);
  }

  function cleanupPaterdomusBattleOnLogout({ player } = {}) {
    cleanupPaterdomusBattle(player);
  }

  function startPaterdomusBattle(player) {
    if (!player || paterdomusBattles.has(player)) return;
    const story = slepeStory(player);
    if (stage(player) !== STAGE.SLEPE || !story.monksRequested || story.monksCleared) return;
    const area = new PaterdomusBattleArea(player);
    const battle = { area, actors: [], monks: new Set(), locs: [] };
    paterdomusBattles.set(player, battle);
    area.enter(player);
    const target = new Location(PATERDOMUS_BATTLE_TARGET.x, PATERDOMUS_BATTLE_TARGET.y, PATERDOMUS_BATTLE_TARGET.z);
    for (const spawn of PATERDOMUS_BATTLE_SPAWNS) {
      const npc = api.spawnNpc({ id: spawn.id, x: spawn.x, y: spawn.y, z: 0, wanderRadius: 0,
        owner: player, ownerOnly: true, ...(spawn.face === undefined ? {} : { face: spawn.face }) });
      if (!npc) continue;
      battle.actors.push(npc);
      area.enter(npc);
      if (spawn.id === NpcIdentifiers.IVAN_STROM_21) continue;
      npc.setMultiCombat?.(true);
      npc.setPositionToFace?.(target);
      npc.getCombat?.().attack?.(player);
      battle.monks.add(npc);
    }
    for (const door of PATERDOMUS_ESCAPE_DOORS) {
      const object = new api.core.GameObject(door.id, new Location(door.x, door.y, 0), 0, 2, area);
      area.add(object);
      api.core.ObjectManager.register(object, true);
      battle.locs.push(object);
    }
    const expectedMonks = PATERDOMUS_BATTLE_SPAWNS.length - 1;
    if (battle.monks.size !== expectedMonks) {
      cleanupPaterdomusBattle(player);
      return;
    }
    if (!story.monksBattleStarted) {
      player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, monksBattleStarted: true });
      syncSlepeNativeStage(player);
    }
  }

  function processPaterdomusBattle(player) {
    const story = slepeStory(player);
    if (stage(player) !== STAGE.SLEPE || !story.monksRequested || story.monksCleared) {
      cleanupPaterdomusBattle(player);
      return;
    }
    const battle = paterdomusBattles.get(player);
    if (battle) {
      // AreaManager also leaves the scene at its bounds; cleaning up here keeps the
      // captured exit prompt and covers a direct move/logout between area ticks.
      if (player.getArea?.() !== battle.area || !inPaterdomusBattleBounds(player)) {
        cleanupPaterdomusBattle(player);
      }
      return;
    }
    if (inPaterdomusBattleZone(player)) startPaterdomusBattle(player);
  }

  function processSlepeProgress({ player }) {
    if (!player || stage(player) !== STAGE.SLEPE) return;
    syncSlepeNativeStage(player);
    const story = slepeStory(player);
    if (!story.manorComplete) return;
    processPaterdomusBattle(player);
    if (story.monksCleared && inPaterdomusTemple(player, 1)) {
      spawnPaterdomusIvan(player, { x: 3417, y: 3487, z: 1 });
      return;
    }
    if (!story.monksRequested && inPaterdomusCellar(player)) {
      spawnPaterdomusIvan(player, { x: 3441, y: 9897, z: 0 });
      return;
    }
    if (story.monksRequested && !story.monksBattleStarted && (inPaterdomusCellar(player) || nearPaterdomusTemple(player))) {
      const following = paterdomusIvans.get(player);
      const at = player.getLocation();
      const npc = following?.npc && following.npc.isRegistered?.() !== false ? following.npc
        : spawnPaterdomusIvan(player, { x: at.getX() - 1, y: at.getY(), z: at.getZ() });
      if (npc) { showIvanFollowing(player, npc); followPlayer(npc, player); }
      return;
    }
    const current = paterdomusIvans.get(player);
    if (current?.npc) { showIvanFollowing(player, null); api.removeNpc(current.npc); }
    paterdomusIvans.delete(player);
  }

  function syncPaterdomusBookPuzzle({ player }) {
    if (!player || stage(player) !== STAGE.SLEPE) return;
    const story = slepeStory(player);
    const placements = story.booksPlaced ? {} : (story.bookPlacements ?? {});
    SLEPE_PLINTHS.forEach((plinth, index) => {
      const book = SLEPE_BOOKS.find(({ id }) => id === placements[`${plinth.x},${plinth.y}`]);
      player.getPacketSender?.().sendVarbit(SLEPE_PLINTH_VARBITS[index], book?.varbitValue ?? 0);
    });
  }

  function resolveObjectInteraction(event) {
    const definition = event?.definition ?? ObjectDefinition?.forPlayer?.(event?.objectId, event?.player);
    const option = event?.option ?? definition?.getInteractions?.()?.[(event?.clickType ?? 1) - 1] ?? "";
    return { definition, option: String(option).toLowerCase() };
  }

  function eventTile(event) {
    const loc = event?.location;
    if (!loc) return null;
    return { x: typeof loc.getX === "function" ? loc.getX() : loc.x,
      y: typeof loc.getY === "function" ? loc.getY() : loc.y,
      z: typeof loc.getZ === "function" ? loc.getZ() : loc.z ?? 0 };
  }

  function bookOnShelf(player, book, shelf) {
    const story = slepeStory(player);
    if (story.bookPlacements && Object.values(story.bookPlacements).includes(book.id)) return false;
    return book.shelf[0] === shelf.x && book.shelf[1] === shelf.y &&
      player.getInventory().getAmount(book.id) === 0;
  }

  /**
   * A library bookcase (rsprox 4288 lines 38352-38815, Blood_moon_rises_p1.txt 31471-32525): the books still on it catch
   * the eye in a box with them, then a menu takes them; an emptied shelf has nothing worth reading.
   */
  function offerBooksFromShelf(player, shelf) {
    const books = SLEPE_BOOKS.filter((book) => bookOnShelf(player, book, shelf));
    if (!books.length) {
      boxes.box(player, "You search the bookcase, but don't find anything worth reading.");
      return;
    }
    const take = (chosen) => {
      if (stage(player) !== STAGE.SLEPE || !chosen.every((book) => bookOnShelf(player, book, shelf))) return;
      const inventory = player.getInventory();
      if (chosen.length > inventory.getFreeSlots()) {
        player.sendMessage(NO_ROOM);
        return;
      }
      for (const book of chosen) inventory.adds(book.id, 1);
      boxes.box(player, `You take ${chosen.map(inSentence).join(" and ")} from the shelf.`,
        chosen.map((book) => book.id));
    };
    if (books.length === 1) {
      const [book] = books;
      boxes.box(player, `One of the books on the shelf catches your eye: ${onShelf(book)}.`, [book.id], () =>
        api.sendMultiChatboxPrompt(player, `Take ${onShelf(book)}?`, "Yes.", () => take(books), "No.", () => {}));
      return;
    }
    boxes.box(player, `A couple of the books on the shelf catch your eye: ${books.map(onShelf).join(" and ")}.`,
      books.map((book) => book.id), () => api.sendMultiChatboxPrompt(player, "Which book would you like to take?",
        ...books.flatMap((book) => [`${onShelf(book)}.`, () => take([book])]),
        "Both.", () => take(books), "Neither.", () => {}));
  }

  /** How a shelf names a book. */
  function onShelf(book) {
    return book.shelfName ?? book.name;
  }

  /** How a sentence names a book. */
  function inSentence(book) {
    return book.phrase ?? onShelf(book);
  }

  function routePaterdomusWindows(event) {
    const player = event?.player;
    const route = SLEPE_WINDOW_ROUTES.get(event?.definition?.id ?? event?.objectId);
    const loc = event?.object?.getLocation?.();
    const tile = loc && { x: loc.getX(), y: loc.getY(), z: loc.getZ() };
    const story = player && slepeStory(player);
    if (!player || stage(player) !== STAGE.SLEPE || !story.monksCleared || !story.journalRead ||
      !story.upstairsTalked || !route || tile?.x !== route.x || tile?.y !== route.y || tile?.z !== 1) return;
    event.destination = route.destination;
  }

  function handlePaterdomusObject(event) {
    const player = event?.player;
    if (!player || stage(player) !== STAGE.SLEPE) return;
    const story = slepeStory(player);
    if (!story.monksCleared || !story.journalRead || !story.upstairsTalked) return;
    const tile = eventTile(event);
    if (!tile || tile.z !== 1) return;
    const { definition } = resolveObjectInteraction(event);
    const option = String(event?.option ?? "").toLowerCase();
    const objectName = String(definition?.getName?.() ?? "");
    const ids = [event?.objectId, definition?.id];
    if (option === "search" && SLEPE_BOOKCASE_IDS.some((id) => ids.includes(id))) {
      event.handled = true;
      offerBooksFromShelf(player, tile);
      return;
    }
    const plinth = SLEPE_PLINTHS.find(({ x, y }) => x === tile.x && y === tile.y);
    if (option === "inspect" && /window|glass/i.test(objectName)) {
      const portrait = SLEPE_PLINTHS.find(({ x, y }) => x === tile.x && y === tile.y);
      if (!portrait) return;
      event.handled = true;
      startTranscript(api, player, 0, PAGE,
        `the-truth-hurtz-inspecting-the-stained-glass-windows-${portrait.window.toLowerCase()}`);
      return;
    }
    if (!plinth || objectName !== "Plinth") return;
    if (option !== "inspect") return;
    event.handled = true;
    const book = bookOnPlinth(player, plinth);
    if (!book) startTranscript(api, player, 0, PAGE, "the-truth-hurtz-inspecting-the-plinths");
    else inspectPlinthBook(player, plinth, book);
  }

  function bookOnPlinth(player, plinth) {
    const placed = slepeStory(player).bookPlacements?.[`${plinth.x},${plinth.y}`];
    return SLEPE_BOOKS.find(({ id }) => id === placed) ?? null;
  }

  function bookBox(player, book, text) {
    const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
    return new DialogueChainBuilder().add(new ItemStatementDialogue(0, book.id, text));
  }

  /** A plinth with a book on it says which, then offers it: rsprox 4288 ticks 2359-2362 (Sarl's journal). */
  function inspectPlinthBook(player, plinth, book) {
    const { ActionDialogue } = api.core;
    player.getDialogueManager().startDialogues(bookBox(player, book, `On the plinth is a book: ${onShelf(book)}.`)
      .add(new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, "What would you like to do?",
        `Take ${onShelf(book)}.`, () => takePlinthBook(player, plinth, book),
        `Read ${onShelf(book)}.`, () => describePaterdomusBook(player, book),
        "Do nothing.", () => {}) })));
  }

  function takePlinthBook(player, plinth, book) {
    const story = slepeStory(player);
    if (story.booksPlaced || bookOnPlinth(player, plinth) !== book) return;
    if (player.getInventory().getFreeSlots() <= 0 || !player.getInventory().adds(book.id, 1)) {
      player.sendMessage("Make room in your inventory before taking the book.");
      return;
    }
    const placements = { ...story.bookPlacements };
    delete placements[`${plinth.x},${plinth.y}`];
    player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, bookPlacements: placements });
    player.getPacketSender().sendVarbit(SLEPE_PLINTH_VARBITS[SLEPE_PLINTHS.indexOf(plinth)], 0);
    player.performAnimation(new api.core.Animation(PLINTH_ANIMATION));
    player.getPacketSender().sendSound(PLINTH_TAKE_SOUND, 1, 0);
    player.getDialogueManager().startDialogues(bookBox(player, book, `You take ${inSentence(book)} from the plinth.`));
  }

  function handlePaterdomusItemOnObject(event) {
    const player = event?.player;
    if (!player || stage(player) !== STAGE.SLEPE) return;
    const story = slepeStory(player);
    if (!story.monksCleared || !story.journalRead || !story.upstairsTalked || story.booksPlaced) return;
    const tile = eventTile(event);
    if (!tile || tile.z !== 1) return;
    const plinth = SLEPE_PLINTHS.find(({ x, y }) => x === tile.x && y === tile.y);
    const book = SLEPE_BOOKS.find(({ id }) => id === event.itemId);
    if (!plinth || !book) return;
    event.handled = true;
    if (!player.getInventory().contains(event.itemId)) return;
    const placements = { ...(story.bookPlacements ?? {}) };
    const key = `${plinth.x},${plinth.y}`;
    if (placements[key] === book.id) {
      player.sendMessage("That book is already on this plinth.");
      return;
    }
    // The held book goes onto the plinth first: its slot then takes the plinth's book, even in a full inventory.
    player.getInventory().deleteNumber(event.itemId, 1);
    if (placements[key]) {
      player.getInventory().adds(placements[key], 1);
      const swapped = SLEPE_BOOKS.find(({ id }) => id === placements[key]);
      player.sendMessage(`You take ${swapped ? inSentence(swapped) : "the misplaced book"} from the plinth.`);
    }
    placements[key] = book.id;
    const complete = SLEPE_PLINTHS.every((spot) =>
      placements[`${spot.x},${spot.y}`] === spot.itemId);
    player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, bookPlacements: placements, ...(complete ? { booksPlaced: true } : {}) });
    player.getPacketSender().sendVarbit(SLEPE_PLINTH_VARBITS[SLEPE_PLINTHS.indexOf(plinth)], book.varbitValue);
    player.performAnimation(new api.core.Animation(PLINTH_ANIMATION));
    player.getPacketSender().sendSound(PLINTH_PUT_SOUND, 1, 0);
    if (!complete) {
      player.getDialogueManager().startDialogues(bookBox(player, book, `You put ${inSentence(book)} on the plinth.`));
      return;
    }
    for (const varbit of SLEPE_PLINTH_VARBITS) player.getPacketSender().sendVarbit(varbit, 0);
    player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, booksPlaced: true, bookPlacements: {} });
    startTranscript(api, player, NpcIdentifiers.IVAN_STROM_4, PAGE, "the-truth-hurtz-upon-completing-the-book-puzzle");
  }

  function handlePaterdomusBattleDeath(event) {
    const player = event?.killer;
    const npc = event?.npc;
    if (!player?.isPlayer?.() || !npc || stage(player) !== STAGE.SLEPE) return;
    const battle = paterdomusBattles.get(player);
    if (!battle?.monks.has(npc)) return;
    battle.monks.delete(npc);
    if (battle.monks.size > 0) return;
    const story = slepeStory(player);
    if (!story.monksRequested || story.monksCleared) return;
    player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, monksCleared: true });
    const ivan = battle.actors.find((actor) => actor?.getId?.() === NpcIdentifiers.IVAN_STROM_21);
    battle.outroPending = true;
    syncSlepeNativeStage(player);
    player.sendMessage("The Zamorakian monks are defeated. Ivan is waiting upstairs in the temple.");
    if (ivan) {
      startTranscript(api, player, NpcIdentifiers.IVAN_STROM_4, PAGE,
        "the-truth-hurtz-upon-killing-the-monks-of-zamorak", undefined, ivan);
    } else {
      cleanupPaterdomusBattle(player);
    }
  }

  function readPaterdomusBook(event) {
    const player = event?.player;
    const book = SLEPE_BOOKS.find(({ id }) => id === event?.itemId);
    if (!player || !book) return;
    event.handled = true;
    describePaterdomusBook(player, book);
  }

  /** Read from the inventory or from a plinth's "Read" option (rsprox 4288 lines 39400-39532). */
  function describePaterdomusBook(player, book) {
    if (book.id === ItemIdentifiers.SARLS_JOURNAL) {
      books.readSarlsJournal(player);
      return;
    }
    books.read(player, {
      [ItemIdentifiers.ESSIANDARS_NOTES]: "essiandars_notes",
      [ItemIdentifiers.FROM_MISTHALIN_TO_MORYTANIA]: "from_misthalin",
      [ItemIdentifiers.SCRUFFY_NOTEBOOK]: "scruffy_notebook",
      [ItemIdentifiers.THE_LIFE_OF_FRIAR]: "life_of_friar",
      [ItemIdentifiers.PIOUS_PROCEEDINGS]: "pious_proceedings",
    }[book.id]);
  }

  function readIvandisWritings(event) {
    const player = event?.player;
    if (!player || event?.itemId !== ItemIdentifiers.IVANDIS_WRITINGS) return;
    event.handled = true;
    // rsprox 4288 tick 2470: the first Read turns myq6 42 -> 44 as the book opens.
    const story = slepeStory(player);
    if (stage(player) === STAGE.SLEPE && story.writingsGiven && !story.writingsRead) {
      player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, writingsRead: true });
      syncSlepeNativeStage(player);
    }
    books.read(player, "ivandis_writings");
  }

  function inspectHideoutShrine(event) {
    const player = event?.player;
    if (!player || !HIDEOUT_SHRINE_IDS.has(event.objectId) || stage(player) !== STAGE.STARTED) return;
    const at = player.getLocation?.();
    const x = typeof at?.getX === "function" ? at.getX() : at?.x;
    const y = typeof at?.getY === "function" ? at.getY() : at?.y;
    const z = typeof at?.getZ === "function" ? at.getZ() : at?.z;
    if (z !== HIDEOUT_SHRINE_TILE.z || Math.abs(x - HIDEOUT_SHRINE_TILE.x) > 2 || Math.abs(y - HIDEOUT_SHRINE_TILE.y) > 2) return;
    event.handled = true;
    player.setAttribute(HIDEOUT_SHRINE_INSPECTED, true);
    // The shrine objectbox opens at native stage 6; its first line advances to 8.
    player.getPacketSender().sendVarbit(15464, 6);
    startTranscript(api, player, 9531, PAGE, "starting-out-inspecting-the-shrine");
    shots.playBeat(player, "hideout");
  }

  function hideoutOutfitWorn(player) {
    const equipment = player.getEquipment();
    return equipment.get(Equipment.BODY_SLOT)?.getId?.() === VYRE_NOBLE_OUTFIT[0] &&
      equipment.get(Equipment.LEG_SLOT)?.getId?.() === VYRE_NOBLE_OUTFIT[1] &&
      equipment.get(Equipment.FEET_SLOT)?.getId?.() === VYRE_NOBLE_OUTFIT[2];
  }

  function answerHideoutCondition({ player, stepId }) {
    if (!player || !["nMuybV", "wAGF9J", "ysow_0"].includes(stepId)) return null;
    const outfitWorn = hideoutOutfitWorn(player);
    const hasOutfit = outfitWorn || VYRE_NOBLE_OUTFIT.every((id) => player.getInventory().contains(id));
    if (stepId === "nMuybV") return !hasOutfit;
    if (stepId === "wAGF9J") return hasOutfit && !outfitWorn;
    return outfitWorn;
  }

  function answerPreparationStakesCondition({ player, stepId }) {
    if (!player || !["sqIM75", "cv4yCk"].includes(stepId) || stage(player) !== STAGE.PREPARATIONS) return null;
    const hasStakes = Boolean((player.getAttribute(PREP_ATTRIBUTE) ?? {}).stakes && hasItem(player, PREP.stakes));
    return stepId === "sqIM75" ? !hasStakes : hasStakes;
  }

  function openHideoutChest(event) {
    const player = event?.player;
    const visibleId = event?.definition?.id ?? event?.objectId;
    if (!player || visibleId !== HIDEOUT_CHEST_ID || ![STAGE.STARTED, STAGE.HIDEOUT].includes(stage(player))) return false;
    const location = event.location ?? event.object?.getLocation?.();
    const x = typeof location?.getX === "function" ? location.getX() : location?.x;
    const y = typeof location?.getY === "function" ? location.getY() : location?.y;
    const z = typeof location?.getZ === "function" ? location.getZ() : location?.z;
    if (x !== HIDEOUT_CHEST_TILE.x || y !== HIDEOUT_CHEST_TILE.y || z !== HIDEOUT_CHEST_TILE.z ||
      String(event.option ?? "").toLowerCase() !== "open") return false;
    event.handled = true;
    if (VYRE_NOBLE_OUTFIT.every((id) => player.getInventory().contains(id))) {
      player.sendMessage("The chest contains no more of the disguise.");
      return true;
    }
    const inventory = player.getInventory();
    const freeSlots = typeof inventory.getFreeSlots === "function" ? inventory.getFreeSlots() : inventory.isFull() ? 0 : 28;
    const missing = VYRE_NOBLE_OUTFIT.filter((id) => !inventory.contains(id));
    if (freeSlots < missing.length) {
      player.sendMessage("You need more inventory space to take the vyre noble disguise.");
      return true;
    }
    for (const id of missing) inventory.adds(id, 1);
    player.sendMessage("You open the chest and take a vyre noble disguise.");
    return true;
  }

  function stage(player) { return quest.getStage(player); }

  function isInVampyriumRealm(player) {
    if (!player) return false;
    const currentStage = stage(player);
    const location = player.getLocation?.();
    const x = location?.getX?.(), y = location?.getY?.(), z = location?.getZ?.();
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const castleRoom = Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE));
    const castleFloor = Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE));
    const inCastle = (currentStage === STAGE.CASTLE || currentStage === STAGE.ESCAPE) &&
      Object.values(CASTLE_ROOM).includes(castleRoom) &&
      (castleFloor === 1 || castleFloor === 2) && (z === 0 || z === 1) &&
      x >= 2300 && x <= 2600 && y >= 7300 && y <= 7440;
    const inTown = [STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(currentStage) &&
      x >= 2560 && x <= 2660 && y >= 7780 && y <= 7900;
    const inFirstBlood = [STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(currentStage) &&
      x >= FIRST_BLOOD_ARENA.minX && x <= FIRST_BLOOD_ARENA.maxX &&
      y >= FIRST_BLOOD_ARENA.minY && y <= FIRST_BLOOD_ARENA.maxY && z === FIRST_BLOOD_ARENA.z;
    // QH inResupplyZone/refuge and the palace approach remain Vampyrium.
    const inRefuge = [STAGE.ESCAPE, STAGE.BLOOD_HUNT, STAGE.PREPARATIONS, STAGE.SIEGE].includes(currentStage) &&
      x >= 2830 && x <= 3060 && y >= 7630 && y <= 7930;
    const inPalace = [STAGE.PREPARATIONS, STAGE.SIEGE].includes(currentStage) &&
      x >= 3154 && x <= 3183 && y >= 7823 && y <= 7861;
    const drakanArea = player.getAttribute(DRAKAN_AREA_ATTRIBUTE);
    const inFinalEncounter = currentStage === STAGE.FINAL && drakanArea != null &&
      player.getArea?.() === drakanArea;
    const inFinalStaging = currentStage === STAGE.FINAL &&
      Boolean(player.getAttribute(FINAL_PORTAL_USED_ATTRIBUTE)) && z === 0 &&
      x >= 2500 && x <= 2516 && y >= 7378 && y <= 7390;
    return inCastle || inTown || inFirstBlood || inRefuge || inPalace ||
      inFinalEncounter || inFinalStaging;
  }

  /** A stamina potion that only works in Vampyrium, with its own drink line (Wiki; rsprox 239/4288 tick 18157). */
  function registerStickyPotion() {
    api.emitCustomEvent("potions:register", {
      name: "Putrid sticky potion",
      chains: [[ItemIdentifiers.PUTRID_STICKY_POTION_4_, ItemIdentifiers.PUTRID_STICKY_POTION_3_,
        ItemIdentifiers.PUTRID_STICKY_POTION_2_, ItemIdentifiers.PUTRID_STICKY_POTION_1_]],
      emptyItemId: null,
      area: "vampyrium",
      drink: { messages: () => ["You drink the putrid sticky potion. You feel oddly energetic."] },
      effect: player => api.emitCustomEvent("potions:apply-stamina", { player }),
    });
  }

  function handleVampyriumPotionArea(request) {
    if (request?.area !== "vampyrium" || !request.player) return;
    const player = request.player;
    const currentStage = stage(player);
    const location = player.getLocation?.();
    const x = location?.getX?.(), y = location?.getY?.(), z = location?.getZ?.();
    const castleRoom = Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE));
    const castleFloor = Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE));
    const inCastle = (currentStage === STAGE.CASTLE || currentStage === STAGE.ESCAPE) &&
      Object.values(CASTLE_ROOM).includes(castleRoom) &&
      (castleFloor === 1 || castleFloor === 2) && (z === 0 || z === 1) &&
      x >= 2300 && x <= 2600 && y >= 7300 && y <= 7440;
    const inBloodHunt = (currentStage === STAGE.ESCAPE || currentStage === STAGE.BLOOD_HUNT) && z === 0 &&
      x >= 2565 && x <= 2630 && y >= 7790 && y <= 7880;
    const drakanArea = player.getAttribute(DRAKAN_AREA_ATTRIBUTE);
    const inFinalEncounter = currentStage === STAGE.FINAL && drakanArea != null && player.getArea?.() === drakanArea;
    const inFinalStaging = currentStage === STAGE.FINAL && player.getAttribute(FINAL_PORTAL_USED_ATTRIBUTE) === true &&
      z === 0 && x >= 2500 && x <= 2516 && y >= 7378 && y <= 7390;
    // Other plugins may already have said the player is inside (the Maggot King's lair): never take that back.
    request.inside = request.inside === true || Boolean(inCastle || inBloodHunt || inFinalStaging || inFinalEncounter);
  }
  function isAtSinsMedallionHideout(event) {
    const location = event?.location ?? event?.npc?.getLocation?.();
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    const z = location?.getZ?.() ?? location?.z;
    return z === 0 && Math.abs(x - 3598) <= 12 && Math.abs(y - 9613) <= 12;
  }
  function advance(player, value) {
    if (stage(player) < value) quest.setStage(player, value);
  }
  function hasQuest(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }
  function meetsRequirements(player) {
    return REQUIRED_QUESTS.every(([key]) => hasQuest(player, key)) &&
      REQUIRED_SKILLS.every(([skill, level]) => player.getSkillManager().getMaxLevel(skill) >= level);
  }
  function explainRequirements(player) {
    for (const [key, name] of REQUIRED_QUESTS) {
      if (!hasQuest(player, key)) player.sendMessage(`You must have completed ${name} to start this quest.`);
    }
    for (const [skill, level, name] of REQUIRED_SKILLS) {
      if (player.getSkillManager().getMaxLevel(skill) < level) player.sendMessage(`You need ${level} ${name} to start this quest.`);
    }
  }
  function currentChapter(value) {
    let selected = CHAPTERS[0][1];
    for (const [threshold, chapter] of CHAPTERS) if (value >= threshold) selected = chapter;
    return selected;
  }

  // Only Ivan is proven safe for a Blood Moon post-quest greeting across the
  // shared pages. Other shared NPCs (notably King Roald) can still need a
  // fresh start conversation from another quest at stage 0, so they are left
  // to their canonical index/default selection.
  const IVAN_POST_QUEST_VARIANT = "post-quest-dialogue-ivan";
  // After Ivan leaves the hideout (Wiki, Transcript:Old Man Ral): the same talk now offers his
  // supplies shop, the tomes Ivan left with him and another Drakan's medallion. He resolves to
  // form 15775 once this quest is complete, which no earlier Myreque selector claims, so generic
  // selection played his trapdoor line instead.
  const RAL_BMR_VARIANT = "standard-dialogue-after-ivan-leaves-the-myreque-hideout-in-the-blood-moon-rises";
  const IVAN_SHARED_QUEST_KEYS = Object.freeze([
    "in_search_of_the_myreque", "in_aid_of_the_myreque",
    "darkness_of_hallowvale", "sins_of_the_father", "a_night_at_the_theatre",
  ]);

  function questStage(player, key) {
    const request = { player, key, stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    return Number.isInteger(request.stage) ? request.stage : null;
  }

  function questActive(player, key) {
    const current = questStage(player, key);
    if (current === null || current <= 0) return false;
    const complete = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", complete);
    return complete.complete !== true;
  }

  function ivanSharedQuestActive(player) {
    return IVAN_SHARED_QUEST_KEYS.some((key) => questActive(player, key));
  }

  function selectVariant(event) {
    const player = event?.player;
    if (!player) return null;
    if (quest.isComplete(player)) {
      const npcName = String(event.definition?.getName?.() ?? "").toLowerCase();
      if (npcName === "efaritay hallow") {
        const efaritayPage = event.pages?.find((entry) => entry.page === TOME_RECLAIM_PAGE);
        if (!efaritayPage?.variants?.includes(TOME_RECLAIM_VARIANT)) return null;
        return !hasTome(player) && tomeUses(player) < 6
          ? { page: TOME_RECLAIM_PAGE, variant: TOME_RECLAIM_VARIANT } : null;
      }
      if (npcName === "drezel") {
        const drezelPage = event.pages?.find((entry) => entry.page === "Drezel");
        return drezelPage?.variants?.includes("standard-dialogue-after-priest-in-peril-after-the-blood-moon-rises")
          ? { page: "Drezel", variant: "standard-dialogue-after-priest-in-peril-after-the-blood-moon-rises" } : null;
      }
      if (npcName === "old man ral") {
        const ralPage = event.pages?.find((entry) => entry.page === "Old Man Ral");
        return ralPage?.variants?.includes(RAL_BMR_VARIANT)
          ? { page: "Old Man Ral", variant: RAL_BMR_VARIANT } : null;
      }
      if (npcName !== "ivan strom" || ivanSharedQuestActive(player)) return null;
      const page = event.pages?.find((entry) => entry.page === PAGE);
      return page?.variants?.includes(IVAN_POST_QUEST_VARIANT)
        ? { page: PAGE, variant: IVAN_POST_QUEST_VARIANT } : null;
    }
    const page = event.pages?.find((entry) => entry.page === PAGE);
    if (!page) return null;
    const value = stage(player);
    if (value === STAGE.SLEPE && event.definition?.getName?.() === "Ivan Strom" && isAtSinsMedallionHideout(event)) {
      const sinsPage = event.pages.find((entry) => entry.page === "Ivan Strom");
      const sinsVariant = "standard-dialogue-after-completing-sins-of-the-father";
      if (hasQuest(player, "sins_of_the_father") && sinsPage?.variants.includes(sinsVariant)) {
        return { page: sinsPage.page, variant: sinsVariant };
      }
      return null;
    }
    if (value === STAGE.RETURNED) {
      if (event.definition?.getName?.() !== "Ivan Strom") return null;
      return page.variants.includes("starting-out-back-at-the-hideout")
        ? { page: PAGE, variant: "starting-out-back-at-the-hideout" } : null;
    }
    if (value === STAGE.NOT_STARTED) {
      if (event.definition?.getName?.() !== "Sarius Guile" || !meetsRequirements(player)) return null;
      return page.variants.includes("starting-out") ? { page: PAGE, variant: "starting-out" } : null;
    }
    const chapter = currentChapter(value);
    const candidates = page.variants.filter((variant) => variant.startsWith(`${chapter}-`));
    if (!candidates.length) return null;
    const useful = candidates.filter((variant) => !variant.includes("again"));
    return { page: PAGE, variant: (useful[0] ?? candidates[0]) };
  }

  function onStartHook(event) {
    if (event?.hook !== START_HOOK || !event.player) return;
    if (!meetsRequirements(event.player)) { explainRequirements(event.player); return; }
    advance(event.player, STAGE.STARTED);
  }

  function prayAtCastleShrine(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const name = String(event?.definition?.getName?.() ?? "").toLowerCase();
    const objectId = event?.definition?.id ?? event?.objectId;
    const atShrine = [[3168, 7707], [3168, 7713]].some(([sx, sy]) => x === sx && y === sy && z === 0);
    if (!player || stage(player) < STAGE.SLEPE || !slepeStory(player).refineryComplete ||
      !atShrine || (objectId !== 61225 && objectId !== 61226 && name !== "shrine") ||
      String(event?.option ?? "").toLowerCase() !== "pray-to") return false;
    event.handled = true;
    if (!player.getAttribute(CASTLE_SHRINE_ATTRIBUTE)) {
      player.setAttribute(CASTLE_SHRINE_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(CASTLE_SHRINE_VARBIT, 1);
      boxes.box(player, "You pray to the odd shrine, and a strange sensation washes over you. You feel that your Drakan's Medallion can now bring you back here."); // Blood_moon_rises_p1 t3303
      player.getPacketSender().sendSound(2655, 1, 0); // Blood_moon_rises_p1 t3303, with the box
    }
    return true;
  }

  /** Players with a castle portal departure already pending, keyed by that departure's token: a repeat
   * click starts no second one, and only the current departure's callbacks clear pending or release
   * the movement lock (an aborted departure's late callback must not unlock a newer one). */
  const portalDepartures = new WeakMap();
  let portalDepartureSeq = 0;

  /**
   * A castle way through (Blood_moon_rises_p1): two ticks after the player arrives at the door or stair,
   * the screen fades out with its synth (56 delay 20 for doors, 11977 delay 15 for stairs); the player is
   * through a tick later and the screen fades back in on the next. One moved away or dead meanwhile is
   * not taken through, and the controls are given back.
   */
  function castleFadeTrip(player, destination, sound, soundDelay, afterMove) {
    const start = player.getLocation().clone();
    const movement = player.getMovementQueue();
    let aborted = false;
    const gone = () => !player.getLocation().equals(start) || player.getHitpoints() <= 0;
    movement.reset().setBlockMovement(true);
    const settle = () => movement.setBlockMovement(false);
    Scenes.later(player, 2, () => {
      if (gone()) { aborted = true; settle(); return; }
      player.getPacketSender().sendSoundEffect(sound, 1, soundDelay);
      Scenes.fade(player, true, 15);
    });
    Scenes.later(player, 3, () => {
      if (aborted) return;
      if (gone()) { aborted = true; settle(); Scenes.closeFade(player); return; }
      player.moveTo(destination);
      afterMove?.();
    });
    Scenes.later(player, 4, () => {
      if (aborted) return;
      settle();
      Scenes.fade(player, false, 15);
    });
  }

  function handleCastleLobbyStairs(request) {
    const player = request?.player;
    const location = request?.object?.getLocation?.();
    if (!player || request?.handled || request.clickType !== 1) return false;
    if (stage(player) === STAGE.SLEPE) {
      if (!slepeStory(player).refineryComplete ||
        player.getAttribute("the-blood-moon-rises:refinery-progress")?.phase !== "escaped" ||
        request.objectId !== CASTLE_DUNGEON_STAIRS.id ||
        location?.getX?.() !== CASTLE_DUNGEON_STAIRS.x ||
        location?.getY?.() !== CASTLE_DUNGEON_STAIRS.y ||
        location?.getZ?.() !== CASTLE_DUNGEON_STAIRS.z) return false;
      request.handled = true;
      setCastleNativeStage(player, 66);
      api.emitCustomEvent("ladders:climbUp", {
        player,
        destination: new Location(CASTLE_LOBBY_LANDING.x, CASTLE_LOBBY_LANDING.y, CASTLE_LOBBY_LANDING.z),
      });
      return true;
    }

    if (stage(player) < STAGE.CASTLE || stage(player) > STAGE.ESCAPE) return false;
    const x = location?.getX?.(), y = location?.getY?.(), z = location?.getZ?.();
    const transition = CASTLE_DOOR_TRANSITIONS.find((entry) =>
      entry.id === request.objectId && entry.x === x && entry.y === y && entry.z === z && entry.action !== "Enter");
    if (!transition || Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== transition.from) return false;
    const currentFloor = Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) || CASTLE_GROUND_FLOOR;
    // A prior generic climb can leave a saved ground-lobby player marked as
    // floor 2. The exact ground stair plus room and physical plane identify
    // this recoverable mismatch; the normal paired climb restores floor 2.
    const recoveredGroundFloor = transition.from === CASTLE_ROOM.LOBBY && transition.toFloor === 2 && z === 0 &&
      player.getLocation?.()?.getZ?.() === 0 && currentFloor === 2;
    if (currentFloor !== transition.fromFloor && !recoveredGroundFloor) return false;
    request.handled = true;
    // The destination room and floor commit only when the fade trip actually lands: a trip cancelled
    // by moving away or dying leaves the source room and floor untouched (rsprox 4288: the room
    // varbit changes on the transition tick, after the fade out).
    castleFadeTrip(player, new Location(...transition.landing), 11977, 15, () => {
      if (recoveredGroundFloor) {
        player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, CASTLE_GROUND_FLOOR);
        syncCastleRoom(player);
      }
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, transition.to);
      player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, transition.toFloor);
      syncCastleRoom(player, transition.facing);
      syncCastleActors(player);
    });
    return true;

  }

  function syncCastleLobbyOnLogin({ player }) {
    if (!player || stage(player) !== STAGE.SLEPE ||
      player.getAttribute("the-blood-moon-rises:refinery-progress")?.phase !== "escaped") return;
    const nativeStage = Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) >= 66 ?
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) : 64;
    player.getPacketSender().sendVarbit(15464, nativeStage);
  }

  function syncCastleShrine({ player }) {
    if (!player || stage(player) < STAGE.SLEPE) return;
    player.getPacketSender().sendVarbit(CASTLE_SHRINE_VARBIT,
      player.getAttribute(CASTLE_SHRINE_ATTRIBUTE) ? 1 : 0);
  }

  /** The rooms of a save from before they were kept, by what its puzzles say was taken; an item not used yet counts while it is owned. */
  function castleRoomsFromStory(player) {
    const story = castleStory(player), key = story.newMoon ?? {}, clock = player.getAttribute(CLOCK_ATTRIBUTE) ?? {};
    const symbol = player.getAttribute(BASIN_PUZZLE_ATTRIBUTE)?.symbol, solid = player.getAttribute(SOLID_KEY_ATTRIBUTE) ?? {};
    const taken = [[CASTLE_ROOM.DINING, clock.emblem], [CASTLE_ROOM.THRONE, player.getAttribute(THRONE_PUZZLE_ATTRIBUTE)?.keyClaimed],
      [CASTLE_ROOM.SOUTH_OF_THRONE, clock.west?.installed || ownsAny(player, ItemIdentifiers.SMALL_CLOCK_HAND)], [CASTLE_ROOM.VANESCULA_STUDY, clock.east?.installed || ownsAny(player, ItemIdentifiers.LARGE_CLOCK_HAND)],
      [CASTLE_ROOM.EMBLEM_ROOM, clock.firstEmblemClaimed], [CASTLE_ROOM.EXPLOSIVE_ROOM, story.vanesculaWallBlown || ownsAny(player, ItemIdentifiers.EXPLOSIVE_BARREL)],
      [CASTLE_ROOM.VENATOR_ROOM, story.thirdEmblemClaimed], [CASTLE_ROOM.GALLERY, player.getAttribute(GALLERY_CHEST_ATTRIBUTE)?.key],
      [CASTLE_ROOM.LARDER, key.kitchenChestUnlocked], [CASTLE_ROOM.KITCHEN, key.leftCrestClaimed],
      [CASTLE_ROOM.BASEMENT_VENATOR, key.rightCrestClaimed], [CASTLE_ROOM.STUDY, key.newMoonKeyClaimed],
      [CASTLE_ROOM.BASEMENT_PRISON, story.gibbousKeyClaimed], [CASTLE_ROOM.ORNATE_KNIFE, story.gibbous.knifeClaimed],
      [CASTLE_ROOM.VENATOR_LIBRARY, story.gibbous.mysteriousBookClaimed], [CASTLE_ROOM.RANIS_PARLOUR, story.gibbous.skullClaimed],
      [CASTLE_ROOM.VENATOR_PUZZLE, story.gibbous.caseItems?.includes("hourglass") || ownsAny(player, ItemIdentifiers.ORNATE_HOURGLASS)], [CASTLE_ROOM.DISPLAY_ROOM, story.gibbous.gildedKeyClaimed],
      [CASTLE_ROOM.IVAN_ROOM, story.bookPuzzleComplete], [CASTLE_ROOM.SECRET_ROOM, story.fullMoonKeyClaimed],
      [CASTLE_ROOM.BOTTLE_ROOM, symbol], [CASTLE_ROOM.ABOVE_STUDY, solid.shield], [CASTLE_ROOM.SOLID_KEY_ROOM, solid.key],
      [CASTLE_ROOM.LABORATORY, player.getAttribute(REFINER_ATTRIBUTE)?.total === LAB_BASIN_TARGET], [CASTLE_ROOM.STOCKPILE_STORAGE, story.stockpileDestroyed]];
    return castleRooms.emptied({}, ...taken.filter(([, done]) => done).map(([room]) => room));
  }

  function saveCastleRooms(player, change) {
    const rooms = change(player.getAttribute(CASTLE_ROOMS_ATTRIBUTE) ?? castleRoomsFromStory(player));
    player.setAttribute(CASTLE_ROOMS_ATTRIBUTE, rooms);
    for (const [varp, value] of castleRooms.values(rooms)) player.getPacketSender().sendConfig(varp, value);
  }

  /** Taken: what was left in the room (CastleRooms.EMPTIED_BY). */
  function castleRoomEmptied(player, ...rooms) {
    if (stage(player) === STAGE.CASTLE) saveCastleRooms(player, (kept) => castleRooms.emptied(kept, ...rooms));
  }

  function syncCastleRoom(player, facing, duringSiege = false) {
    if (!player || (stage(player) !== STAGE.CASTLE && !(duringSiege && stage(player) === STAGE.SIEGE))) return;
    const room = Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) || CASTLE_ROOM.LOBBY;
    const floor = Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) || CASTLE_GROUND_FLOOR;
    player.setAttribute(CASTLE_ROOM_ATTRIBUTE, room);
    player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, floor);
    player.getPacketSender().sendVarbit(CASTLE_LAST_ROOM_VARBIT, room);
    saveCastleRooms(player, (kept) => castleRooms.entered(
      room !== CASTLE_ROOM.LOBBY && kept[CASTLE_ROOM.LOBBY] ? castleRooms.emptied(kept, CASTLE_ROOM.LOBBY) : kept, room));
    const story = castleStory(player);
    player.getPacketSender().sendVarbit(CASTLE_VANESCULA_WALL_VARBIT, story.vanesculaWallBlown ? 1 : 0);
    player.getPacketSender().sendVarbit(CASTLE_VANESCULA_EMBLEM_VARBIT, story.vanesculaEmblemPlaced
      ? castleEmblemVarbitValue(story.vanesculaEmblemId ?? ItemIdentifiers.DRAKAN_EMBLEM) : 0);
    player.getPacketSender().sendVarbit(CASTLE_RANIS_PARLOUR_EMBLEM_VARBIT, story.ranisParlourEmblemPlaced
      ? castleEmblemVarbitValue(story.ranisParlourEmblemId ?? ItemIdentifiers.DRAKAN_EMBLEM_2) : 0);
    player.getPacketSender().sendVarbit(CASTLE_RANIS_EMBLEM_VARBIT, story.ranisHallwayEmblemPlaced
      ? castleEmblemVarbitValue(story.ranisHallwayEmblemId ?? ItemIdentifiers.DRAKAN_EMBLEM_2) : 0);
    player.getPacketSender().sendVarbit(CASTLE_NORTH_CHAPEL_EMBLEM_VARBIT, story.northChapelHallwayEmblemPlaced
      ? castleEmblemVarbitValue(story.northChapelHallwayEmblemId ?? ItemIdentifiers.DRAKAN_EMBLEM_2) : 0);
    player.getPacketSender().sendVarbit(CASTLE_GALLERY_EMBLEM_VARBIT, story.galleryHallwayEmblemPlaced
      ? castleEmblemVarbitValue(story.galleryHallwayEmblemId ?? ItemIdentifiers.DRAKAN_EMBLEM_2) : 0);
    player.getPacketSender().sendVarbit(CASTLE_VANESCULA_STUDY_EMBLEM_VARBIT, story.vanesculaStudyEmblemPlaced
      ? castleEmblemVarbitValue(story.vanesculaStudyEmblemId ?? ItemIdentifiers.DRAKAN_EMBLEM) : 0);
    if (Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) >= 72) {
      player.getPacketSender().sendVarbit(CASTLE_THIRD_EMBLEM_RECEPTACLE_VARBIT,
        story.thirdEmblemClaimed && thirdEmblemKept(player, story) ? 0 : 3);
      player.getPacketSender().sendVarbit(CASTLE_THIRD_EMBLEM_FOUND_VARBIT, story.thirdEmblemClaimed ? 1 : 0);
    }
    if (Number.isInteger(facing)) player.setAttribute(CASTLE_FACING_ATTRIBUTE, facing);
    const lastFacing = Number(player.getAttribute(CASTLE_FACING_ATTRIBUTE));
    if (Number.isInteger(lastFacing) && lastFacing >= 0 && lastFacing <= 7) {
      player.getPacketSender().sendVarbit(CASTLE_LAST_FACING_VARBIT, lastFacing);
    }
    syncCastleExplosiveBarrel(player);
    if (room === CASTLE_ROOM.KITCHEN) syncCastleSyringeBarrel(player);
    syncCastleLabNotes(player);
    syncCastlePoemScroll(player);
    syncCastleDiningJerky(player);
  }

  // Ours: live shows one drop and one pickup; it is put back on a later visit while the player
  // does not carry it, the lab notes' rule.
  function syncCastlePoemScroll(player) {
    if (!player || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.DINING ||
      (Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) || CASTLE_GROUND_FLOOR) !== CASTLE_GROUND_FLOOR ||
      hasItem(player, CASTLE_POEM_SCROLL) || clocksSolved(clockState(player))) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const { x, y, z } = CASTLE_POEM_SCROLL_TILE;
    const tile = new Location(x, y, z);
    if (!manager.getGroundItem?.(player.getUsername?.(), CASTLE_POEM_SCROLL, tile, player.getPrivateArea?.() ?? null)) {
      manager.registerLocation(player, new Item(CASTLE_POEM_SCROLL, 1), tile);
    }
  }

  // rsprox 239/04288 tick 3124: the jerky is added with the poem scroll as the castle loads (2353,7362), and taken
  // once (tick 3153, no message). Ours: it stays until picked up, then is gone for good, the library jerky's rule.
  function syncCastleDiningJerky(player) {
    if (!player || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.DINING ||
      (Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) || CASTLE_GROUND_FLOOR) !== CASTLE_GROUND_FLOOR ||
      castleStory(player).diningJerkyClaimed) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const { x, y, z } = CASTLE_DINING_JERKY_TILE;
    const tile = new Location(x, y, z);
    if (!manager.getGroundItem?.(player.getUsername?.(), CASTLE_BOOK_ITEMS.mysteryJerky, tile, player.getPrivateArea?.() ?? null)) {
      manager.registerLocation(player, new Item(CASTLE_BOOK_ITEMS.mysteryJerky, 1), tile);
    }
  }

  function syncCastleLabNotes(player) {
    if (!player || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.LABORATORY ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 78 || hasItem(player, CASTLE_LAB_NOTES)) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const tile = new Location(2524, 7378, 0);
    const privateArea = player.getPrivateArea?.() ?? null;
    if (!manager.getGroundItem?.(player.getUsername?.(), CASTLE_LAB_NOTES, tile, privateArea)) {
      manager.registerLocation(player, new Item(CASTLE_LAB_NOTES, 1), tile);
    }
  }

  function syncCastleRoomOnLogin({ player }) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    repairCastleRoom(player);
    reconcileCastleLobbyFloor(player);
    syncCastleRoom(player);
    player.getPacketSender().sendVarbit(CASTLE_OUTER_LIBRARY_PORTAL_VARBIT,
      castleStory(player).parlourPortalUnlocked ? 1 : 0);
    if (stage(player) === STAGE.CASTLE) {
      syncCastleChapelPortal(player);
      player.getPacketSender().sendVarbit(15464,
        Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70);
      player.getPacketSender().sendVarbit(15543, castleStory(player).gibbous.fireplaceLit ? 1 : 0);
      player.getPacketSender().sendVarbit(CASTLE_GIBBOUS_LIBRARY_DOOR_VARBIT,
        castleStory(player).gibbousSpearDoorUnlocked ? 1 : 0);
      syncCastleVenatorHead(player);
      syncCastleGibbousDisplayCase(player);
      syncCastleGibbousPortal(player);
    }
    syncCastleActors(player);
    const bookPuzzle = bookPuzzleState(player);
    if (stage(player) === STAGE.CASTLE && Array.isArray(bookPuzzle.positions)) {
      player.setAttribute(CASTLE_BOOK_PUZZLE_ATTRIBUTE, { ...bookPuzzle, open: false });
      writeBookPuzzlePositions(player, bookPuzzle.positions);
    }
    if (stage(player) === STAGE.CASTLE) {
      player.getPacketSender().sendVarbit(CASTLE_GILDED_BOOKCASE_VARBIT,
        castleStory(player).bookPuzzleComplete || bookPuzzle.solved ? 2 : bookPuzzle.prepared ? 1 : 0);
    }
    syncCastleKeyVarbits(player);
    syncGalleryChestVarbit(player);
    syncCastleClocks(player);
    syncCastleBookKey(player);
    syncCastleGibbousKey(player);
    syncCastleSyringeBarrel(player);
  }

  function syncCastleChapelPortal(player) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    player.getPacketSender().sendVarbit(CASTLE_CHAPEL_PORTAL_VARBIT,
      castleStory(player).chapelPortalOpened ? 1 : 0);
  }

  function syncCastleChapelPortalOnLogin({ player }) {
    syncCastleChapelPortal(player);
  }

  function reconcileCastleLobbyFloor(player) {
    if (!player || Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.LOBBY) return;
    const z = player.getLocation?.()?.getZ?.();
    const expectedFloor = z === 1 ? 2 : z === 0 ? CASTLE_GROUND_FLOOR : null;
    if (expectedFloor !== null && Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== expectedFloor) {
      player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, expectedFloor);
    }
  }

  function syncCastleLobbyFloorOnMapSquareChange({ player }) {
    if (!player || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.LOBBY) return;
    const floor = Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE));
    reconcileCastleLobbyFloor(player);
    if (Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== floor) syncCastleRoom(player);
  }

  const CASTLE_DOOR_FRONTS = new Map(CASTLE_DOOR_TRANSITIONS.map((door) => [door.front.join(), door]));

  /** The rooms a player can walk to a door of from where they stand, nearest first. */
  function castleRoomsAround(location) {
    const { RegionManager } = api.core;
    const z = location.getZ(), tiles = [[location.getX(), location.getY()]], seen = new Set([tiles[0].join()]), rooms = [];
    // No room of the castle has more tiles than this.
    for (let next = 0; next < tiles.length && next < 1500; next++) {
      const [x, y] = tiles[next];
      // At login the map around the player may not be read yet, and an unread map lets nobody through.
      RegionManager.loadMapFiles(x, y);
      const door = CASTLE_DOOR_FRONTS.get(`${x},${y},${z}`);
      if (door) rooms.push({ room: door.from, floor: door.fromFloor });
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${y + dy}`;
        if (seen.has(key) || !RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, null)) continue;
        seen.add(key);
        tiles.push([x + dx, y + dy]);
      }
    }
    return rooms;
  }

  /**
   * Older builds left players inside a wall, or in a room under another room's name, where no door answers. Someone who
   * can walk to a door is in that door's room; anyone else is put in front of a door of the room they were in.
   */
  function repairCastleRoom(player) {
    const location = player.getLocation?.();
    if (!location || location.getX() < 2300 || location.getX() > 2600 || location.getY() < 7355 || location.getY() > 7430) return;
    const room = Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) || CASTLE_ROOM.LOBBY;
    const floor = Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) || CASTLE_GROUND_FLOOR;
    const around = castleRoomsAround(location);
    if (around.some((found) => found.room === room && found.floor === floor)) return;
    const door = around[0] ? null : CASTLE_DOOR_TRANSITIONS.find((entry) => entry.from === room && entry.fromFloor === floor) ??
      CASTLE_DOOR_TRANSITIONS.find((entry) => entry.from === room);
    if (door) player.moveTo(new Location(...door.front));
    else if (!around[0]) return;
    player.setAttribute(CASTLE_ROOM_ATTRIBUTE, around[0]?.room ?? door.from);
    player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, around[0]?.floor ?? door.fromFloor);
  }

  function castleStory(player) {
    const saved = player.getAttribute(CASTLE_STORY_ATTRIBUTE) ?? {};
    return { defeated: [], talkedToVeliaf: false, prisonersFound: false, talkedToIvan: false,
      bookPuzzleComplete: false, stockpileDestroyed: false, ...saved,
      defeated: Array.isArray(saved.defeated) ? saved.defeated : [], gibbous: saved.gibbous ?? {} };
  }

  function bookPuzzleState(player) {
    return player?.getAttribute(CASTLE_BOOK_PUZZLE_ATTRIBUTE) ?? { open: false, positions: null, solved: false };
  }

  function writeBookPuzzlePositions(player, positions) {
    CASTLE_BOOK_VARBITS.forEach((varbit, slot) => player.getPacketSender().sendVarbit(varbit, positions[slot]));
  }

  function openCastleBookPuzzle(player) {
    const state = bookPuzzleState(player);
    if (!state.positions) {
      const cached = CASTLE_BOOK_VARBITS.map(varbit => player.getPacketSender().getVarbit?.(varbit));
      const validCacheOrder = cached.length === 8 && cached.every(Number.isInteger) &&
        [...cached].sort((a, b) => a - b).every((value, index) => value === index + 1) &&
        !cached.every((value, index) => value === index + 1);
      // The cache puzzle exposes the active order through these eight varbits.
      // Its initial permutation is cache/client-generated; the stable fallback
      // below is only used when this server has no valid initial cache values.
      state.positions = validCacheOrder ? cached : [4, 1, 7, 2, 8, 3, 5, 6];
    }
    player.setAttribute(CASTLE_BOOK_PUZZLE_ATTRIBUTE, { ...state, open: true });
    writeBookPuzzlePositions(player, state.positions);
    player.getPacketSender().sendInterface(CASTLE_BOOKCASE_INTERFACE);
    player.getPacketSender().sendInterfaceFlagsRange(CASTLE_BOOKS_UID, 0, CASTLE_BOOK_VARBITS.length - 1,
      CASTLE_BOOKS_DRAG_FLAGS, 1);
  }

  /** rsprox 4288 line 79477 (p1): after the gilded book goes in, "Inspect the books?" opens the bookcase. */
  function startCastleBookPuzzlePrompt(player) {
    api.sendMultiChatboxPrompt(player, "Inspect the books?",
      "Yes.", () => {
        if (stage(player) === STAGE.CASTLE && !bookPuzzleState(player).solved) openCastleBookPuzzle(player);
      },
      "No.", () => {});
  }

  function handleCastleBookWidgetAction(event) {
    const player = event?.player;
    const packet = event?.packet;
    const state = bookPuzzleState(player);
    if (!player || !packet || packet.type !== "widget_drag" || packet.sourceWidgetId !== CASTLE_BOOKS_UID ||
      stage(player) !== STAGE.CASTLE || !state.open || state.solved || !Array.isArray(state.positions)) return;
    event.handled = true;
    const { sourceSlot: from, targetSlot: to } = packet;
    if (packet.targetWidgetId !== CASTLE_BOOKS_UID || from === to ||
      ![from, to].every(slot => Number.isInteger(slot) && slot >= 0 && slot < state.positions.length)) return;
    // A book dropped on another swaps places with it (rsprox 4288, ticks 11343-11386).
    const positions = [...state.positions];
    [positions[from], positions[to]] = [positions[to], positions[from]];
    const solved = positions.every((value, index) => value === index + 1);
    player.setAttribute(CASTLE_BOOK_PUZZLE_ATTRIBUTE, { ...state, open: !solved, positions, solved });
    writeBookPuzzlePositions(player, positions);
    if (solved) {
      const story = castleStory(player);
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, bookPuzzleComplete: true });
      castleRoomEmptied(player, CASTLE_ROOM.IVAN_ROOM);
      player.getPacketSender().sendVarbit(CASTLE_GILDED_BOOKCASE_VARBIT, 2);
      player.getPacketSender().sendInterfaceRemoval();
      // rsprox 4288, tick 11386: the click, and the book of the houses is gone.
      player.getPacketSender().sendSound(2419, 1, 0);
      player.getInventory().deleteNumber(CASTLE_BOOK_ITEMS.vampyre, player.getInventory().getAmount(CASTLE_BOOK_ITEMS.vampyre));
      boxes.box(player, "You hear a click and a nearby bookcase moves to reveal a hidden passage.");
      syncCastleBookKey(player);
    }
  }

  function syncCastleBookKey(player) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    const story = castleStory(player);
    if (!story.bookPuzzleComplete) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const privateArea = player.getPrivateArea?.() ?? null;
    if (!hasItem(player, CASTLE_BOOK_ITEMS.fullMoonKey)) {
      const keyTile = new Location(...CASTLE_LIBRARY.secretKey, CASTLE_LIBRARY.z);
      if (!manager.getGroundItem?.(player.getUsername?.(), CASTLE_BOOK_ITEMS.fullMoonKey, keyTile, privateArea)) {
        manager.registerLocation(player, new Item(CASTLE_BOOK_ITEMS.fullMoonKey, 1), keyTile);
      }
    }
    if (!story.mysteryJerkyClaimed && !hasItem(player, CASTLE_BOOK_ITEMS.mysteryJerky)) {
      const jerkyTile = new Location(2433, 7415, CASTLE_LIBRARY.z);
      if (!manager.getGroundItem?.(player.getUsername?.(), CASTLE_BOOK_ITEMS.mysteryJerky, jerkyTile, privateArea)) {
        manager.registerLocation(player, new Item(CASTLE_BOOK_ITEMS.mysteryJerky, 1), jerkyTile);
      }
    }
  }

  function syncCastleGibbousKey(player) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    const story = castleStory(player);
    if (!story.prisonersFound || hasItem(player, CASTLE_BOOK_ITEMS.gibbousMoonKey)) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const tile = new Location(2573, 7395, 0); // the bench (rsprox 4288 tick 6581)
    if (!manager.getGroundItem?.(player.getUsername?.(), CASTLE_BOOK_ITEMS.gibbousMoonKey, tile,
      player.getPrivateArea?.() ?? null)) {
      manager.registerLocation(player, new Item(CASTLE_BOOK_ITEMS.gibbousMoonKey, 1), tile);
    }
  }

  function syncCastleRanisParlourSkull(player) {
    if (!player) return;
    const gibbous = castleStory(player).gibbous;
    if (stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 72 ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.RANIS_PARLOUR ||
      !castleStory(player).ranisParlourEmblemPlaced || gibbous.caseItems?.includes("skull") ||
      ownsAny(player, ItemIdentifiers.ORNATE_SKULL)) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const tile = new Location(2471, 7384, 0);
    if (!manager.getGroundItem?.(player.getUsername?.(), ItemIdentifiers.ORNATE_SKULL, tile,
      player.getPrivateArea?.() ?? null)) {
      manager.registerLocation(player, new Item(ItemIdentifiers.ORNATE_SKULL, 1), tile);
    }
  }

  function syncCastleVenatorHead(player) {
    const gibbous = castleStory(player).gibbous;
    player.getPacketSender().sendVarbit(CASTLE_VENATOR_HEAD_VARBIT,
      gibbous.secondGemPlaced ? 3 : gibbous.firstGemPlaced ? 2 : 0);
  }

  function syncCastleGibbousDisplayCase(player) {
    const placed = new Set(castleStory(player).gibbous.caseItems ?? []);
    const value = (placed.has("skull") ? 1 : 0) | (placed.has("knife") ? 2 : 0) |
      (placed.has("hourglass") ? 4 : 0);
    player.getPacketSender().sendVarbit(CASTLE_GIBBOUS_DISPLAY_CASE_VARBIT, value);
  }

  function syncCastleGibbousPortal(player) {
    player.getPacketSender().sendVarbit(CASTLE_GIBBOUS_PORTAL_VARBIT,
      castleStory(player).gibbousGuestPortalOpened ? 1 : 0);
  }

  function syncCastleSyringeBarrel(player) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    const story = castleStory(player);
    if (!story.defeated.includes("kitchen-sanguidae") || castleKeyItemSpent(player, "barrel")) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const tile = new Location(2315, 7418, 0);
    if (!manager.getGroundItem?.(player.getUsername?.(), CASTLE_KEY_ITEMS.barrel, tile,
      player.getPrivateArea?.() ?? null)) {
      manager.registerLocation(player, new Item(CASTLE_KEY_ITEMS.barrel, 1), tile);
    }
  }

  function syncGibbousPuzzleClues(player) {
    if (!player || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 76 ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VENATOR_PUZZLE) return;
    const story = castleStory(player).gibbous;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const area = player.getPrivateArea?.() ?? null;
    for (const [itemId, tile] of [
      [ItemIdentifiers.ANCESTRAL_DAGGER, [2527, 7368, 0]],
      [ItemIdentifiers.GRID_NOTE_2, [2522, 7366, 0]],
    ]) {
      const location = new Location(...tile);
      // A pickup hook can run before core rejects it for a full inventory. Re-create
      // an unowned clue item even if an earlier attempt persisted its claim flag.
      if (!hasItem(player, itemId) && !manager.getGroundItem?.(player.getUsername?.(), itemId, location, area)) {
        manager.registerLocation(player, new Item(itemId, 1), location);
      }
    }
  }

  function updateGibbousStory(player, changes) {
    const story = castleStory(player);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, {
      ...story, gibbous: { ...story.gibbous, ...changes },
    });
  }

  /*
   * Lowerniel's two combination locks open like live does (rsprox 4288 lines 95127, 96896, 103628 and 109079).
   * The lockbox takes three symbols; the code 426 names the symbols its head, banners, shields and braziers show,
   * and the player solved it as 237,000 (lines 119808-119809). The library door takes the five letters the
   * Polybius square makes of the dagger's 43 35 15 11 42, solved as 111,300 (line 109078).
   *
   * NOTE(fidelity): the lockbox's 237 is reproduced, not derived - no cache dataset read in this change explains
   * why 426 maps to 237, so if 426 is wrong for another player this lock needs the dataset before it trusts 237.
   */
  // A wrong code reopens the lockbox with its dials kept (rsprox 4288 lines 103644, 112961).
  const lockboxLock = createCombinationLock(api, { digits: [2, 3, 7], datasetRow: COMBINATION_DATASET_SYMBOLIC, failureMessage: "That didn't seem to work.", reopenOnFailure: true, onSolved(player) {
    const gibbous = castleStory(player).gibbous;
    if (gibbous.firstGemPlaced || ownsAny(player, ItemIdentifiers.FANCY_GEM)) return;
    if (castleKeyGiveBox(player, ItemIdentifiers.FANCY_GEM, "You open the lockbox and find a fancy gem inside.")) {
      player.getInventory().deleteNumber(ItemIdentifiers.LOCKBOX, 1);
      updateGibbousStory(player, { lockboxOpened: true });
    }
  } });
  const libraryDoorLock = createCombinationLock(api, { digits: [1, 1, 1, 3, 0], datasetRow: COMBINATION_DATASET_ALPHABETIC, failureMessage: "That didn't seem to work.", onSolved(player) {
    if (castleStory(player).gibbousSpearDoorUnlocked) return;
    updateGibbousStory(player, { spearDoorUnlocked: true });
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...castleStory(player), gibbousSpearDoorUnlocked: true });
    player.getPacketSender().sendVarbit(CASTLE_GIBBOUS_LIBRARY_DOOR_VARBIT, 1);
    player.sendMessage("You unlock the door.");
  } });
  /*
   * The Sangvesti hunt's two locks are the same 809 lock (Blood_moon_rises_p1.txt lines 94364 and 99297): the shed
   * takes five letters of dataset 2340 and opened on the dials 8 2 9 1 2 (line 94413, 829,120); the altar chest takes
   * five digits of dataset 2339 and opened on 3 5 1 5 8 (line 99442, 351,580). Ours: neither wrong code is recorded,
   * so a wrong code closes the lock with the castle locks' own line.
   */
  const huntShedLock = createCombinationLock(api, { digits: [8, 2, 9, 1, 2], datasetRow: COMBINATION_DATASET_ALPHABETIC,
    failureMessage: "That didn't seem to work.", onSolved(player) {
      const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
      player.setAttribute(HUNT_ATTRIBUTE, { ...hunt, shedOpen: true });
      if (player.getInventory().contains(HUNT_ITEMS.boltCutters)) return;
      castleKeyGiveBox(player, HUNT_ITEMS.boltCutters,
        "You unlock the shed. Amongst some other tools inside, you find a pair of bolt cutters. You take them."); // p1 line 94422
    } });
  const huntChestLock = createCombinationLock(api, { digits: [3, 5, 1, 5, 8], datasetRow: COMBINATION_DATASET_NUMERIC,
    failureMessage: "That didn't seem to work.", onSolved(player) {
      const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
      player.setAttribute(HUNT_ATTRIBUTE, { ...hunt, chestOpen: true, chapelPuzzleSolved: true });
      player.getPacketSender().sendVarbit(HUNT_DOOR_VARBITS.chapelPuzzleSolved, 1);
      if (player.getInventory().contains(HUNT_ITEMS.jovkaiKey)) return;
      castleKeyGiveBox(player, HUNT_ITEMS.jovkaiKey, "You unlock the chest and find a key. You take it."); // p1 line 99449
    } });

  /** The head's compartment once both eyes are back: the hourglass, once (rsprox 4288 line 119966, p1 76740). */
  function searchVenatorHeadCompartment(player) {
    const gibbous = castleStory(player).gibbous;
    if (stage(player) !== STAGE.CASTLE || !gibbous.firstGemPlaced || !gibbous.secondGemPlaced) return;
    if (gibbous.caseItems?.includes("hourglass") || ownsAny(player, ItemIdentifiers.ORNATE_HOURGLASS)) return;
    if (castleKeyGiveBox(player, ItemIdentifiers.ORNATE_HOURGLASS,
      "You search the mounted head and find an ornate hourglass. You take it.")) castleRoomEmptied(player, CASTLE_ROOM.VENATOR_PUZZLE);
  }

  function handleCastleGibbousObjects(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const id = event?.definition?.id ?? event?.objectId;
    const isObject = (...ids) => ids.includes(id) || ids.includes(event?.objectId);
    const option = String(event?.option ?? "").toLowerCase();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 76 || z !== 0) return;
    const room = Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE));
    const gibbous = castleStory(player).gibbous;
    if (room === CASTLE_ROOM.ORNATE_KNIFE && isObject(61776) && x === 2449 && y === 7371 && option === "pull") {
      event.handled = true;
      const story = castleStory(player);
      if (!story.gibbousGuestPortalOpened) {
        player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, gibbousGuestPortalOpened: true });
        syncCastleGibbousPortal(player);
        boxes.box(player, "You pull the lever and a portal appears.");
      }
      return;
    }
    if (room === CASTLE_ROOM.ORNATE_KNIFE && isObject(61751) && x === 2454 && y === 7372 && option === "search") {
      event.handled = true;
      if (gibbous.caseItems?.includes("knife") || ownsAny(player, ItemIdentifiers.ORNATE_KNIFE)) {
        player.sendMessage("You search the crate, but find nothing of interest.");
        return;
      }
      if (castleKeyGiveBox(player, ItemIdentifiers.ORNATE_KNIFE,
        "You search the crate and find an ornate knife. You take it.")) {
        updateGibbousStory(player, { knifeClaimed: true });
        castleRoomEmptied(player, CASTLE_ROOM.ORNATE_KNIFE);
      }
      return;
    }
    if (room === CASTLE_ROOM.VENATOR_PUZZLE && (id === 61730 || event?.objectId === 61730) &&
      x === 2521 && y === 7371 && option === "light") {
      event.handled = true;
      if (!gibbous.fireplaceLit) {
        updateGibbousStory(player, { fireplaceLit: true });
        player.getPacketSender?.().sendVarbit?.(15543, 1);
        boxes.box(player, "You light the fire and hear a click come from the nearby chest.", [ItemIdentifiers.TINDERBOX]);
      }
      return;
    }
    if (room === CASTLE_ROOM.VENATOR_PUZZLE && isObject(61734) && x === 2526 && y === 7371 && option === "search") {
      event.handled = true;
      if (!gibbous.fireplaceLit) {
        boxes.box(player, "The chest is securely locked. You can't see any obvious way to open it.");
        return;
      }
      if (gibbous.lockboxOpened) {
        boxes.box(player, "You open the chest, but there is nothing of interest inside.");
        return;
      }
      if (gibbous.firstGemPlaced || ownsAny(player, ItemIdentifiers.LOCKBOX, ItemIdentifiers.FANCY_GEM)) return;
      castleKeyGiveBox(player, ItemIdentifiers.LOCKBOX, "You open the chest and find a small lockbox. You take it.");
      return;
    }
    if (room === CASTLE_ROOM.VENATOR_PUZZLE && isObject(61687) && x === 2531 && y === 7367 && option === "inspect") {
      event.handled = true;
      // rsprox 4288 lines 103335 (both eyes missing) and 109721 (one). No recording inspects it with both eyes back;
      // Ours: it then offers the compartment the second gem opened, with that recorded prompt (line 119953).
      if (gibbous.firstGemPlaced && gibbous.secondGemPlaced) {
        api.sendMultiChatboxPrompt(player, "Search the compartment?",
          "Yes.", () => searchVenatorHeadCompartment(player), "No.", () => {});
        return;
      }
      const missing = !gibbous.firstGemPlaced && !gibbous.secondGemPlaced ? "both of the eyes are missing"
        : "one of the eyes is missing";
      boxes.box(player, `It's a venator head mounted on the wall. However, ${missing}. You notice the number 426 has been engraved below the head.`);
      return;
    }
    if (room === CASTLE_ROOM.VENATOR_PUZZLE && isObject(61687) && x === 2531 && y === 7367 && option === "search") {
      event.handled = true;
      searchVenatorHeadCompartment(player);
      return;
    }
    const bannerTiles = new Map([['2516,7365', [61739, 'banner-1']], ['2516,7370', [61739, 'banner-2']],
      ['2528,7364', [61738, 'banner-3']], ['2528,7371', [61737, 'banner-4']]]);
    const shieldTiles = new Map([['2531,7365', [61736, 'shield-1']], ['2531,7370', [61736, 'shield-2']]]);
    const brazierTiles = new Map([['2520,7364', [61740, 'brazier-1']], ['2520,7371', [61740, 'brazier-2']],
      ['2524,7364', [61740, 'brazier-3']], ['2524,7371', [61740, 'brazier-4']],
      ['2527,7366', [61740, 'brazier-5']], ['2527,7369', [61740, 'brazier-6']]]);
    const tileKey = `${x},${y}`;
    const clue = option === "inspect" && room === CASTLE_ROOM.VENATOR_PUZZLE
      ? [bannerTiles, shieldTiles, brazierTiles].map(tiles => tiles.get(tileKey))
        .find(value => value && isObject(value[0]))?.[1]
      : null;
    if (clue) {
      event.handled = true;
      boxes.symbol(player, clue.startsWith("banner") ? SYMBOL_GRAPHICS.banner : clue.startsWith("shield")
        ? SYMBOL_GRAPHICS.shield : SYMBOL_GRAPHICS.brazier, clue.startsWith("banner")
        ? "You take a closer look at the banner and notice an odd symbol on it."
        : clue.startsWith("shield") ? "You take a closer look at the shield and notice an odd symbol on it."
          : "You take a closer look at the brazier and notice an odd symbol on it.");
      return;
    }
  }

  function handleCastleGibbousItemAction(event) {
    const player = event?.player;
    const id = event?.itemId;
    const option = String(event?.option ?? "").toLowerCase();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 76) return;
    const story = castleStory(player);
    if (id === ItemIdentifiers.LOCKBOX && option === "open") {
      if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VENATOR_PUZZLE) return;
      event.handled = true;
      if (castleStory(player).gibbous.lockboxOpened) return;
      lockboxLock.open(player);
      return;
    }
    if (id === ItemIdentifiers.ANCESTRAL_DAGGER && ["inspect", "check", "read"].includes(option)) {
      event.handled = true;
      updateGibbousStory(player, { daggerRead: true });
      // rsprox 4288 line 106401: the box breaks the numbers onto two lines.
      boxes.box(player, "You inspect the dagger and notice a set of numbers engraved into it:<br>43 35 15 11 42",
        [ItemIdentifiers.ANCESTRAL_DAGGER]);
      return;
    }
    if (id === ItemIdentifiers.GRID_NOTE_2 && ["read", "check"].includes(option)) {
      event.handled = true;
      updateGibbousStory(player, { gridNoteRead: true });
      // Reading the grid note opens the Polybius square (interface 960; rsprox 4288 lines 94584, 103974 and 107998).
      if (player.getInterfaceId?.() === CASTLE_POLYBIUS_INTERFACE) return;
      player.getPacketSender().sendInterface(CASTLE_POLYBIUS_INTERFACE);
      return;
    }
    if (id === ItemIdentifiers.MYSTERIOUS_BOOK && option === "open") {
      event.handled = true;
      if (story.gibbous.secondGemPlaced || !hasItem(player, ItemIdentifiers.MYSTERIOUS_BOOK)) return;
      if (castleKeyGiveBox(player, ItemIdentifiers.FANCY_GEM_2, "You open the book and find a fancy gem hidden inside.")) {
        player.getInventory().deleteNumber(ItemIdentifiers.MYSTERIOUS_BOOK, 1);
        updateGibbousStory(player, { bookRead: true });
      }
    }
  }

  function handleCastleGibbousItemOnObject(event) {
    const player = event?.player;
    const id = event?.definition?.id ?? event?.objectId;
    const item = event?.itemId;
    const x = event?.location?.x ?? event?.location?.getX?.();
    const y = event?.location?.y ?? event?.location?.getY?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 76 || x !== 2531 || y !== 7367 ||
      (id !== 61687 && event?.objectId !== 61687) ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VENATOR_PUZZLE) return;
    event.handled = true;
    const gibbous = castleStory(player).gibbous;
    const gem = item === ItemIdentifiers.FANCY_GEM ? "firstGemPlaced"
      : item === ItemIdentifiers.FANCY_GEM_2 ? "secondGemPlaced" : null;
    if (!gem) return;
    if (gibbous[gem]) return;
    if (!player.getInventory().contains(item)) return;
    player.getInventory().deleteNumber(item, 1);
    const bothPlaced = Boolean(gibbous.firstGemPlaced || gem === "firstGemPlaced") && Boolean(gibbous.secondGemPlaced || gem === "secondGemPlaced");
    updateGibbousStory(player, { [gem]: true });
    syncCastleVenatorHead(player);
    if (!bothPlaced) {
      boxes.box(player, "You slot the gem into one of the empty eye sockets on the venator head. It fits perfectly.", [item]);
    } else {
      boxes.box(player, "You slot the gem into the empty eye socket on the venator head. A hidden compartment beneath it opens as you do.",
        [item], () => api.sendMultiChatboxPrompt(player, "Search the compartment?", "Yes.", () => {
          if (player.getDialogueManager?.()?.getCurrent?.()) return;
          searchVenatorHeadCompartment(player);
        }, "No.", () => {}));
    }
  }

  function handleCastleDisplayCaseItem(event) {
    const player = event?.player;
    const id = event?.definition?.id ?? event?.objectId;
    const item = event?.itemId;
    const x = event?.location?.x ?? event?.location?.getX?.();
    const y = event?.location?.y ?? event?.location?.getY?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 76 || (id !== 61672 && event?.objectId !== 61672) ||
      x !== 2497 || y !== 7374 ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.DISPLAY_ROOM) return;
    const slot = new Map([[ItemIdentifiers.ORNATE_SKULL, "skull"], [ItemIdentifiers.ORNATE_KNIFE, "knife"],
      [ItemIdentifiers.ORNATE_HOURGLASS, "hourglass"]]).get(item);
    if (!slot) return;
    event.handled = true;
    const state = castleStory(player).gibbous;
    const placed = new Set(state.caseItems ?? []);
    if (placed.has(slot) || !player.getInventory().contains(item)) return;
    player.getInventory().deleteNumber(item, 1);
    placed.add(slot); updateGibbousStory(player, { caseItems: [...placed] });
    syncCastleGibbousDisplayCase(player);
    const boxText = placed.size === 3
      ? `You place the ${slot} in the display case and a hidden compartment beneath it opens.`
      : `You place the ${slot} in the display case.`;
    boxes.box(player, boxText, [item], placed.size === 3 ? () => api.sendMultiChatboxPrompt(player,
      "Search the compartment?", "Yes.", () => {
        if (stage(player) !== STAGE.CASTLE || player.getDialogueManager?.()?.getCurrent?.()) return;
        searchGibbousDisplayCase({ player, definition: { id: 61672 }, objectId: 61672,
          location: { x: 2497, y: 7374 }, option: "search" });
      }, "No.", () => {}) : null);
  }

  function searchGibbousDisplayCase(event) {
    const player = event?.player;
    const x = event?.location?.x ?? event?.location?.getX?.();
    const y = event?.location?.y ?? event?.location?.getY?.();
    const id = event?.definition?.id ?? event?.objectId;
    if (!player || (id !== 61672 && event?.objectId !== 61672) || x !== 2497 || y !== 7374 ||
      String(event.option).toLowerCase() !== "search" ||
      stage(player) !== STAGE.CASTLE || Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 76 ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.DISPLAY_ROOM) return;
    event.handled = true;
    if (!new Set(castleStory(player).gibbous.caseItems ?? []).size ||
      new Set(castleStory(player).gibbous.caseItems ?? []).size < 3) {
      boxes.box(player, "It's a fancy display case. It doesn't have anything in it, but there are three spaces where it looks like items were once placed.");
      return;
    }
    if (hasItem(player, ItemIdentifiers.GILDED_KEY)) return;
    if (castleKeyGiveBox(player, ItemIdentifiers.GILDED_KEY, "You search the display case and find a gilded key. You take it.")) {
      updateGibbousStory(player, { gildedKeyClaimed: true });
      castleRoomEmptied(player, CASTLE_ROOM.DISPLAY_ROOM);
    }
  }

  /**
   * The glinting crate in the west dining room (rsprox 239/04288 tick 3337, line 50705, stage 72, one free slot): its
   * box names two mysterious jerky and refuses both while they don't fit (line 50724), taking nothing. Ours: with two
   * free slots the find and take boxes are the castle's other jerky crate's, and the emptied crate has nothing left.
   */
  function searchWestDiningCrate(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const id = event?.definition?.id ?? event?.objectId;
    if (!player || id !== CASTLE_KEY_LOC_IDS.searchableCrate || x !== WEST_DINING_CRATE.x || y !== WEST_DINING_CRATE.y ||
      z !== WEST_DINING_CRATE.z || String(event.option).toLowerCase() !== "search" || quest.isComplete(player) ||
      stage(player) !== STAGE.CASTLE || Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.WEST_DINING) return;
    event.handled = true;
    const jerky = CASTLE_BOOK_ITEMS.mysteryJerky;
    if (castleStory(player).westDiningJerkyClaimed) {
      boxes.box(player, "You search the crate, but find nothing of interest.");
      return;
    }
    if (player.getInventory().getFreeSlots() < WEST_DINING_JERKY) {
      boxes.box(player, WEST_DINING_CRATE_FULL, [jerky]);
      return;
    }
    boxes.box(player, "You search the crate and find some mysterious jerky.", [jerky], () => {
      const current = castleStory(player);
      if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE || current.westDiningJerkyClaimed) return;
      const inventory = player.getInventory();
      if (inventory.getFreeSlots() < WEST_DINING_JERKY) {
        boxes.box(player, WEST_DINING_CRATE_FULL, [jerky]);
        return;
      }
      inventory.adds(jerky, WEST_DINING_JERKY);
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...current, westDiningJerkyClaimed: true });
      boxes.box(player, "You take some mysterious jerky from the crate.", [jerky]);
    });
  }

  function syncCastleKeyVarbits(player) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    const story = castleStory(player);
    const state = story.newMoon ?? {};
    const vars = player.getPacketSender();
    vars.sendVarbit(CASTLE_KEY_VARBITS.sinkEmptied, state.sinkPlugClaimed ? 1 : 0);
    vars.sendVarbit(CASTLE_KEY_VARBITS.larderSink, state.larderSinkCollapsed ? 2 : state.larderSinkPlugged ? 1 : 0);
    vars.sendVarbit(CASTLE_KEY_VARBITS.corpseOpened, state.corpseOpened ? 1 : 0);
    vars.sendVarbit(CASTLE_KEY_VARBITS.kitchenChest, state.kitchenChestUnlocked ? 1 : 0);
    vars.sendVarbit(CASTLE_KEY_VARBITS.fireplace, state.fullCrestInFireplace ? 1 : 0);
    ["statue1", "statue2", "statue3", "statue4"].forEach((key, index) => {
      vars.sendVarbit(CASTLE_KEY_VARBITS[key], state.weaponPuzzle?.[index] ? 1 : 0);
    });
  }

  /**
   * The kitchen's puzzle items can be found again while they are still needed: each one's destroy text says "You might be
   * able to find another within Castle Drakan." (Wiki). What an item was made into counts as having it.
   */
  function castleKeyItemSpent(player, name) {
    const key = castleStory(player).newMoon ?? {};
    const made = (...names) => ownsAny(player, ...names.map(entry => CASTLE_KEY_ITEMS[entry]));
    const syringe = () => Boolean(key.kitchenChestUnlocked) || made("emptySyringe", "fullSyringe");
    switch (name) {
      case "plug": return Boolean(key.larderSinkPlugged) || made("plug");
      case "pipe": return Boolean(key.corpseOpened) || made("pipe", "knife");
      case "knife": return Boolean(key.corpseOpened) || made("knife");
      case "tongs": return syringe() || made("tongs", "needle");
      case "needle": case "barrel": case "plunger": return syringe() || made(name);
      case "stomach": return Boolean(key.kitchenChestUnlocked) || made("stomach", "fullSyringe");
      case "leftCrest": case "rightCrest": return Boolean(key.fullCrestInFireplace) || made(name, "fullCrest");
      default: return true;
    }
  }

  /** The third emblem is in the player's hands or bank, or in one of the castle's receptacles. */
  function thirdEmblemKept(player, story = castleStory(player)) {
    return ownsAny(player, ItemIdentifiers.DRAKAN_EMBLEM_3) || ["vanesculaEmblem", "ranisParlourEmblem", "ranisHallwayEmblem",
      "northChapelHallwayEmblem", "galleryHallwayEmblem", "vanesculaStudyEmblem"].some(place =>
      story[`${place}Placed`] && story[`${place}Id`] === ItemIdentifiers.DRAKAN_EMBLEM_3);
  }

  function updateCastleKeyStory(player, changes) {
    const story = castleStory(player);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, newMoon: { ...(story.newMoon ?? {}), ...changes } });
    syncCastleKeyVarbits(player);
    const emptied = [["kitchenChestUnlocked", CASTLE_ROOM.LARDER], ["leftCrestClaimed", CASTLE_ROOM.KITCHEN],
      ["rightCrestClaimed", CASTLE_ROOM.BASEMENT_VENATOR], ["newMoonKeyClaimed", CASTLE_ROOM.STUDY]].filter(([name]) => changes[name]);
    if (emptied.length) castleRoomEmptied(player, ...emptied.map(([, room]) => room));
  }

  function castleKeyGive(player, itemId, message) {
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() <= 0 || !inventory.adds(itemId, 1)) {
      player.sendMessage("You don't have enough inventory space.");
      return false;
    }
    if (message) player.sendMessage(message);
    return true;
  }

  /** castleKeyGive, but the line shows in an objectbox beside the item (rsprox 4288's castle clicks). */
  function castleKeyGiveBox(player, itemId, message, then = null) {
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() <= 0 || !inventory.adds(itemId, 1)) {
      player.sendMessage("You don't have enough inventory space.");
      return false;
    }
    boxes.box(player, message, [itemId], then);
    return true;
  }

  function confirmCastleKeyAction(player, prompt, accept) {
    api.sendMultiChatboxPrompt(player, prompt,
      "Yes.", () => {
        if (player.isRegistered?.() === false || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
        accept();
      },
      "No.", () => {});
  }

  function handleCastleKeyPickup(event) {
    const player = event?.player;
    const id = event?.groundItemId;
    if (!player || stage(player) !== STAGE.CASTLE || id !== CASTLE_KEY_ITEMS.barrel) return;
    const location = event.location;
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    const z = location?.getZ?.() ?? location?.z;
    const story = castleStory(player);
    if (x !== 2315 || y !== 7418 || z !== 0) return;
    if (!story.defeated.includes("kitchen-sanguidae")) {
      event.handled = true;
      player.sendMessage("The other Sanguidae are still defending the syringe barrel.");
      return;
    }
    if (event.casting) return;
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, syringeBarrelClaimed: true });
    player.sendMessage("You take the syringe barrel left by the kitchen aranei.");
  }

  function handleCastleKeyObjects(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      (Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70) < 74) return;
    const tile = event.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (z !== 0) return;
    const id = event.definition?.id ?? event.objectId;
    const option = String(event.option ?? "").toLowerCase();
    const story = castleStory(player);
    const key = story.newMoon ?? {};

    if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) === CASTLE_ROOM.BEDROOM &&
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) === 2 &&
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) >= 78 && option === "search") {
      if (id === CASTLE_KEY_LOC_IDS.searchableCrate && x === 2450 && y === 7362) {
        event.handled = true;
        const claimed = Number(story.bedroomChunkyPotionsClaimed) || 0;
        if (claimed >= 2) {
          boxes.box(player, "You search the crate, but find nothing of interest.");
          return;
        }
        // rsprox 4288 lines 151314-151431: the find box, then Continue takes them, like the castle's other crates.
        boxes.box(player, "You search the crate and find some foul chunky potions.", [CASTLE_KEY_ITEMS.chunkyPotion1], () => {
          const current = castleStory(player);
          const currentClaimed = Number(current.bedroomChunkyPotionsClaimed) || 0;
          if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
            Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.BEDROOM ||
            Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2 || currentClaimed >= 2) return;
          if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.chunkyPotion1, "You take some foul chunky potions from the crate.")) {
            player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...current, bedroomChunkyPotionsClaimed: currentClaimed + 1 });
          }
        });
        return;
      }
      if (id === 61752 && x === 2449 && y === 7363) {
        event.handled = true;
        if (story.bedroomJerkyClaimed) {
          boxes.box(player, "You search the shelves, but find nothing of interest.");
          return;
        }
        // rsprox 4288 lines 151364-151391: the find box, then Continue takes it.
        boxes.box(player, "You search the shelves and find some mysterious jerky.", [CASTLE_BOOK_ITEMS.mysteryJerky], () => {
          const current = castleStory(player);
          if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
            Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.BEDROOM ||
            Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2 || current.bedroomJerkyClaimed) return;
          if (castleKeyGiveBox(player, CASTLE_BOOK_ITEMS.mysteryJerky, "You take some mysterious jerky from the shelves.")) {
            player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...current, bedroomJerkyClaimed: true });
          }
        });
        return;
      }
    }

    if (id === CASTLE_KEY_LOC_IDS.searchableCrate && x === 2461 && y === 7421 && option === "search" &&
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) === CASTLE_ROOM.NORTH_LOBBY_HALL &&
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) === 2 &&
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) >= 78) {
      event.handled = true;
      if (story.northLobbyJerkyClaimed) {
        boxes.box(player, "You search the crate, but find nothing of interest.");
        return;
      }
      // rsprox 4288 lines 141027-141074: the find box, then Continue takes it.
      boxes.box(player, "You search the crate and find some mysterious jerky.", [CASTLE_BOOK_ITEMS.mysteryJerky], () => {
        const current = castleStory(player);
        if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
          Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.NORTH_LOBBY_HALL ||
          Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2 || current.northLobbyJerkyClaimed) return;
        if (castleKeyGiveBox(player, CASTLE_BOOK_ITEMS.mysteryJerky, "You take some mysterious jerky from the crate.")) {
          player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...current, northLobbyJerkyClaimed: true });
        }
      });
      return;
    }

    // The armoury supply crates (rsprox 4288 lines 74737-75044): search shows the find, Continue takes it;
    // searched again, the crate has nothing left (line 75040).
    const supplyCrates = {
      "2588,7388": { field: "armouryBloodClaimed", item: CASTLE_KEY_ITEMS.congealedBlood,
        find: "You search the crate and find a jar of congealed blood.",
        take: "You take a jar of congealed blood from the crate." },
      "2592,7379": { field: "armouryPotionClaimed", item: CASTLE_KEY_ITEMS.chunkyPotion1,
        find: "You search the crate and find a foul chunky potion.",
        take: "You take a foul chunky potion from the crate." },
      "2557,7368": { field: "basementStickyClaimed", item: ItemIdentifiers.PUTRID_STICKY_POTION_1_,
        find: "You search the crate and find some putrid sticky potions.",
        take: "You take some putrid sticky potions from the crate." },
      "2513,7394": { field: "gibbousJerkyClaimed", item: CASTLE_BOOK_ITEMS.mysteryJerky,
        find: "You search the crate and find some mysterious jerky.",
        take: "You take some mysterious jerky from the crate." },
    };
    // The second tinderbox crate (rsprox 4288 line 95880): the storage-room one is handleCastleClocks' own.
    if (id === 61691 && option === "search" && x === 2517 && y === 7396) {
      event.handled = true;
      boxes.box(player, "You search the crate, but find nothing of interest.");
      return;
    }
    const supply = supplyCrates[`${x},${y}`];
    if (supply && id === CASTLE_KEY_LOC_IDS.searchableCrate && option === "search") {
      event.handled = true;
      if (story[supply.field]) {
        boxes.box(player, "You search the crate, but find nothing of interest.");
        return;
      }
      boxes.box(player, supply.find, [supply.item], () => {
        const current = castleStory(player);
        if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE || current[supply.field]) return;
        if (castleKeyGiveBox(player, supply.item, supply.take)) {
          player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...current, [supply.field]: true });
        }
      });
      return;
    }
    if (CASTLE_KEY_OBJECTS.crate.has(id) && x === 2315 && y === 7408 && option === "search") {
      event.handled = true;
      if (!story.syringeBarrelClaimed) {
        player.sendMessage("The kitchen insects are still guarding the tools; take the syringe barrel first.");
        return;
      }
      if (key.stomachClaimed && castleKeyItemSpent(player, "stomach")) {
        boxes.box(player, "You search the crate, but find nothing of interest.");
        return;
      }
      if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.stomach, "You search the crate and find a stomach. You take it.")) {
        updateCastleKeyStory(player, { stomachClaimed: true });
      }
      return;
    }
    if (CASTLE_KEY_OBJECTS.kitchenSink.has(id) && x === 2308 && y === 7411 && option === "inspect") {
      event.handled = true;
      // rsprox 4288 line 71026: the full sink asks before the plug comes out; line 71048 is its box.
      if (key.sinkPlugClaimed && castleKeyItemSpent(player, "plug")) {
        player.sendMessage("The sink is empty."); // Ours: no recording clicks it again after the plug came out.
        return;
      }
      api.sendMultiChatboxPrompt(player, "The sink is full of blood.", "Remove the plug.", () => {
        if (player.isRegistered?.() === false || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
        const current = castleStory(player).newMoon ?? {};
        if (current.sinkPlugClaimed && castleKeyItemSpent(player, "plug")) return;
        if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.plug,
          "You remove the plug from the sink and the blood drains out. You notice something wedged in the drain, but you're unable to reach it.")) {
          updateCastleKeyStory(player, { sinkPlugClaimed: true });
        }
      }, "Leave it.", () => {});
      return;
    }
    if (CASTLE_KEY_OBJECTS.larderSink.has(id) && x === 2356 && y === 7400 && option === "inspect") {
      event.handled = true;
      if (key.larderSinkCollapsed) {
        if (key.pipeClaimed && castleKeyItemSpent(player, "pipe")) {
          player.sendMessage("There is nothing left behind the damaged sink."); // Ours: no recording clicks it again.
          return;
        }
        confirmCastleKeyAction(player, "Take the pipe?", () => {
          if (castleStory(player).newMoon?.pipeClaimed && castleKeyItemSpent(player, "pipe")) return;
          if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.pipe,
            "You take a long broken pipe from behind the damaged sink.")) {
            updateCastleKeyStory(player, { pipeClaimed: true });
          }
        });
        return;
      }
      // rsprox 4288 lines 71326-71447: the tap menu, then the collapse when the plugged drain gives way.
      api.sendMultiChatboxPrompt(player,
        key.larderSinkPlugged ? "The sink is empty and the drain is plugged." : "The sink is empty.",
        "Turn the tap on.", () => {
          const current = castleStory(player).newMoon ?? {};
          if (current.larderSinkCollapsed) return;
          if (!current.larderSinkPlugged) {
            boxes.box(player, "You turn the tap on, but the water just goes stright down the drain. You turn it off again.");
            return;
          }
          updateCastleKeyStory(player, { larderSinkCollapsed: true });
          boxes.box(player,
            "You turn the tap on and the sink fills up, but the weight of the water causes it to collapse. A long pipe also breaks away from behind it.",
            [], () => confirmCastleKeyAction(player, "Take the pipe?", () => {
              if (castleStory(player).newMoon?.pipeClaimed && castleKeyItemSpent(player, "pipe")) return;
              if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.pipe,
                "You take a long broken pipe from behind the damaged sink.")) {
                updateCastleKeyStory(player, { pipeClaimed: true });
              }
            }));
        },
        "Leave it.", () => {});
      return;
    }
    if (CASTLE_KEY_OBJECTS.larderCabinet.has(id) && x === 2360 && y === 7403 && option === "inspect") {
      event.handled = true;
      // rsprox 4288 line 71663 (oploc1, the cache's Inspect): sealed, with the knife wedged behind it.
      boxes.box(player, "The cabinet is sealed shut. You notice something wedged behind it, but you're unable to reach it.");
      return;
    }
    if (CASTLE_KEY_OBJECTS.crate.has(id) && x === 2358 && y === 7397 && option === "search") {
      event.handled = true;
      if (!key.larderSinkCollapsed) { player.sendMessage("The crate is wedged behind the intact sink."); return; }
      if (key.plungerClaimed && castleKeyItemSpent(player, "plunger")) {
        boxes.box(player, "You search the crate, but find nothing of interest.");
        return;
      }
      if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.plunger, "You search the crate and find a syringe plunger. You take it.")) {
        updateCastleKeyStory(player, { plungerClaimed: true });
      }
      return;
    }
    if (CASTLE_KEY_OBJECTS.corpse.has(id) && x === 2311 && y === 7417 &&
      ["inspect", "search"].includes(option)) {
      event.handled = true;
      // The opened corpse still holds the tongs while the syringe needs them: one lost, or never taken by a save from
      // when the corpse was cut open before its tongs were taken.
      // Ours: no recording loses them; the line is this server's own from before the transcripts.
      if (key.corpseOpened && !castleKeyItemSpent(player, "tongs")) {
        if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.tongs, "You search the opened corpse and take the tongs.")) {
          updateCastleKeyStory(player, { tongsClaimed: true });
        }
        return;
      }
      // The stitched corpse plays from the transcript variants (npc-dialogues.json, escape-from-...-venator-corpse).
      const variant = !key.corpseOpened
        ? "escape-from-castle-drakan-venator-corpse-inspecting-the-corpse"
        : "escape-from-castle-drakan-venator-corpse-inspecting-the-cut-open-corpse";
      startTranscript(api, player, 0, PAGE, variant);
      return;
    }
    if (CASTLE_KEY_OBJECTS.kitchenChest.has(id) && x === 2308 && y === 7415 && option === "search") {
      event.handled = true;
      if (!key.kitchenChestUnlocked) {
        // rsprox 4288 line 73090.
        boxes.box(player, "The chest is sealed shut. There is a lock on it, but it's heavily corroded.");
        return;
      }
      if (key.leftCrestClaimed && castleKeyItemSpent(player, "leftCrest")) {
        boxes.box(player, "You open the chest, but there is nothing of interest inside.");
        return;
      }
      confirmCastleKeyAction(player, "Open the chest?", () => {
        if (castleStory(player).newMoon?.leftCrestClaimed && castleKeyItemSpent(player, "leftCrest")) return;
        if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.leftCrest,
          "You open the chest and find the left half of a crest. You take it.")) {
          updateCastleKeyStory(player, { leftCrestClaimed: true });
        }
      });
      return;
    }
    if (CASTLE_KEY_OBJECTS.armouryChest.has(id) && x === 2570 && y === 7380 && option === "search") {
      event.handled = true;
      if (!story.defeated.includes("first-venator")) { player.sendMessage("The venator still guards the armoury."); return; }
      if (!Array.isArray(key.weaponPuzzle) || key.weaponPuzzle.length !== 4 || !key.weaponPuzzle.every(Boolean)) {
        // rsprox 4288 line 77166.
        boxes.box(player, "The chest is securely locked. You can't see any obvious way to open it.");
        return;
      }
      if (castleKeyItemSpent(player, "rightCrest")) {
        boxes.box(player, "You open the chest, but there is nothing of interest inside.");
        return;
      }
      if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.rightCrest,
        "You open the chest and find the right half of a crest. You take it.")) {
        updateCastleKeyStory(player, { rightCrestClaimed: true });
      }
      return;
    }
    if (CASTLE_KEY_OBJECTS.weaponCase.has(id) && x === 2579 && y === 7382 && option === "search") {
      event.handled = true;
      if (!story.defeated.includes("first-venator")) {
        player.sendMessage("The venator still guards the armoury.");
        return;
      }
      startCastleWeaponChoice(player);
      return;
    }
    if (CASTLE_KEY_OBJECTS.studyFireplace.has(id) && x === 2358 && y === 7386 &&
      ["inspect", "search"].includes(option)) {
      event.handled = true;
      if (!key.fullCrestInFireplace) { player.sendMessage("The fireplace's hidden lock needs the full crest."); return; }
      if (hasItem(player, CASTLE_BOOK_ITEMS.newMoonKey)) {
        player.sendMessage("You already have the new moon key.");
        return;
      }
      confirmCastleKeyAction(player, "Search the fireplace?", () => {
        if (hasItem(player, CASTLE_BOOK_ITEMS.newMoonKey)) return;
        if (castleKeyGiveBox(player, CASTLE_BOOK_ITEMS.newMoonKey,
          "You search the fireplace and find a key with the symbol of a new moon on it. You take it.")) {
          updateCastleKeyStory(player, { newMoonKeyClaimed: true });
        }
      });
    }
  }

  function startCastleWeaponChoice(player) {
    // rsprox 4288 line 77560: the menu title and its five options; each take is its own box (lines 77591-77736).
    const choices = [
      ["Take a sword.", CASTLE_KEY_ITEMS.sword, "You take a sword from the weapons rack."],
      ["Take a spear.", CASTLE_KEY_ITEMS.spear, "You take a spear from the weapons rack."],
      ["Take a mace.", CASTLE_KEY_ITEMS.mace, "You take a mace from the weapons rack."],
      ["Take a battleaxe.", CASTLE_KEY_ITEMS.axe, "You take a battleaxe from the weapons rack."],
      ["Take nothing.", null, ""],
    ];
    api.sendMultiChatboxPrompt(player, "There are various weapons on the rack.",
      ...choices.flatMap(([label, id, message]) => [label, () => {
        if (id) castleKeyGiveBox(player, id, message);
      }]));
  }

  function handleCastleKeyItemOnObject(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      (Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70) < 74) return;
    const tile = event.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const id = event.definition?.id ?? event.objectId;
    const item = event.itemId;
    if (z !== 0) return;
    const story = castleStory(player);
    const key = story.newMoon ?? {};
    const inv = player.getInventory();
    if (CASTLE_KEY_OBJECTS.larderSink.has(id) && x === 2356 && y === 7400 && item === CASTLE_KEY_ITEMS.plug) {
      event.handled = true;
      // rsprox 4288 line 71392. A plugged or collapsed sink cannot take it again.
      if (key.larderSinkPlugged || key.larderSinkCollapsed || !inv.contains(CASTLE_KEY_ITEMS.plug)) {
        player.sendMessage("The sink is empty and the drain is plugged."); // Ours: unrecorded case, reusing the menu's own words.
        return;
      }
      inv.deleteNumber(CASTLE_KEY_ITEMS.plug, 1);
      updateCastleKeyStory(player, { larderSinkPlugged: true });
      boxes.box(player, "You plug the drain of the sink.", [CASTLE_KEY_ITEMS.plug]);
      return;
    }
    if (CASTLE_KEY_OBJECTS.larderCabinet.has(id) && x === 2360 && y === 7403 && item === CASTLE_KEY_ITEMS.pipe) {
      event.handled = true;
      if (!key.larderSinkCollapsed || !key.pipeClaimed || !inv.contains(CASTLE_KEY_ITEMS.pipe)) {
        player.sendMessage("You need the broken pipe from the collapsed larder sink."); return;
      }
      if (key.knifeClaimed && castleKeyItemSpent(player, "knife")) { player.sendMessage("You already took the knife from behind the cabinet."); return; }
      // rsprox 4288 line 72077 shows pipe and knife together; p1 line 65567 is the full-bag refusal.
      if (inv.getFreeSlots() <= 0) {
        boxes.box(player, "You go to use the pipe to reach the item behind the cabinet, but you're unable to as you don't have enough room for it.");
        return;
      }
      inv.deleteNumber(CASTLE_KEY_ITEMS.pipe, 1);
      if (castleKeyGive(player, CASTLE_KEY_ITEMS.knife)) {
        updateCastleKeyStory(player, { knifeClaimed: true });
      }
      boxes.box(player, "You use the pipe to reach the item behind the cabinet. It turns out to be a sharp kitchen knife.",
        [CASTLE_KEY_ITEMS.pipe, CASTLE_KEY_ITEMS.knife]);
      return;
    }
    if (CASTLE_KEY_OBJECTS.corpse.has(id) && x === 2311 && y === 7417 && item === CASTLE_KEY_ITEMS.knife) {
      event.handled = true;
      if (!key.knifeClaimed || !inv.contains(CASTLE_KEY_ITEMS.knife)) { player.sendMessage("You need the sharp kitchen knife."); return; }
      if (key.corpseOpened) {
        startTranscript(api, player, 0, PAGE, "escape-from-castle-drakan-venator-corpse-inspecting-the-cut-open-corpse");
        return;
      }
      // rsprox 4288 line 72283, played from the transcript variant; its step hook adds the knife/tongs box.
      // A full bag leaves the corpse stitched: the tongs are claimed before the corpse is marked open.
      if (!castleKeyItemSpent(player, "tongs")) {
        if (!castleKeyGive(player, CASTLE_KEY_ITEMS.tongs)) return;
        updateCastleKeyStory(player, { tongsClaimed: true });
      }
      updateCastleKeyStory(player, { corpseOpened: true });
      startTranscript(api, player, 0, PAGE, "escape-from-castle-drakan-venator-corpse-cutting-open-the-corpse");
      return;
    }
    if (CASTLE_KEY_OBJECTS.kitchenSink.has(id) && x === 2308 && y === 7411 && item === CASTLE_KEY_ITEMS.tongs) {
      event.handled = true;
      if (!key.corpseOpened || !key.tongsClaimed) { player.sendMessage("Open the venator corpse and take its tongs first."); return; }
      if (key.needleClaimed && castleKeyItemSpent(player, "needle")) { player.sendMessage("You have already taken the syringe needle."); return; }
      // rsprox 4288 line 72465: tongs and needle together. The tongs stay in the bag.
      if (inv.getFreeSlots() <= 0) {
        player.sendMessage("You don't have enough inventory space.");
        return;
      }
      if (castleKeyGive(player, CASTLE_KEY_ITEMS.needle)) {
        updateCastleKeyStory(player, { needleClaimed: true });
      }
      boxes.box(player, "You use the tongs to remove the item from the sink drain. It turns out to be a syringe needle.",
        [CASTLE_KEY_ITEMS.tongs, CASTLE_KEY_ITEMS.needle]);
      return;
    }
    if (CASTLE_KEY_OBJECTS.kitchenChest.has(id) && x === 2308 && y === 7415 && item === CASTLE_KEY_ITEMS.fullSyringe) {
      event.handled = true;
      if (!inv.contains(CASTLE_KEY_ITEMS.fullSyringe)) return;
      if (key.kitchenChestUnlocked) { player.sendMessage("The kitchen chest is already unlocked."); return; }
      inv.deleteNumber(CASTLE_KEY_ITEMS.fullSyringe, 1);
      updateCastleKeyStory(player, { kitchenChestUnlocked: true });
      // rsprox 4288 line 73134 (reaching the kitchen also sets vampyrium_ally_give_supplies, line 73133).
      player.getPacketSender()?.sendVarbit?.(15565, 1);
      boxes.box(player, "You use the syringe of stomach acid to melt the lock off the chest.", [CASTLE_KEY_ITEMS.fullSyringe],
        () => confirmCastleKeyAction(player, "Open the chest?", () => {
          if (castleStory(player).newMoon?.leftCrestClaimed && castleKeyItemSpent(player, "leftCrest")) return;
          if (castleKeyGiveBox(player, CASTLE_KEY_ITEMS.leftCrest,
            "You open the chest and find the left half of a crest. You take it.")) {
            updateCastleKeyStory(player, { leftCrestClaimed: true });
          }
        }));
      return;
    }
    if (CASTLE_KEY_OBJECTS.studyFireplace.has(id) && x === 2358 && y === 7386 && item === CASTLE_KEY_ITEMS.fullCrest) {
      event.handled = true;
      if (!inv.contains(CASTLE_KEY_ITEMS.fullCrest) || key.fullCrestInFireplace) return;
      inv.deleteNumber(CASTLE_KEY_ITEMS.fullCrest, 1);
      updateCastleKeyStory(player, { fullCrestInFireplace: true });
      // rsprox 4288 line 80534, then the "Search the fireplace?" menu (80577).
      boxes.box(player, "You place the crest in the slot above the fireplace and hear a clicking sound come from the fireplace itself.",
        [CASTLE_KEY_ITEMS.fullCrest], () => confirmCastleKeyAction(player, "Search the fireplace?", () => {
          if (hasItem(player, CASTLE_BOOK_ITEMS.newMoonKey)) return;
          if (castleKeyGiveBox(player, CASTLE_BOOK_ITEMS.newMoonKey,
            "You search the fireplace and find a key with the symbol of a new moon on it. You take it.")) {
            updateCastleKeyStory(player, { newMoonKeyClaimed: true });
          }
        }));
      return;
    }
    const statuePlacements = [
      { id: CASTLE_KEY_LOC_IDS.statue2, x: 2577, y: 7380, item: CASTLE_KEY_ITEMS.axe, slot: 1, name: "battleaxe" },
      { id: CASTLE_KEY_LOC_IDS.statue3, x: 2569, y: 7386, item: CASTLE_KEY_ITEMS.mace, slot: 2, name: "mace" },
      { id: CASTLE_KEY_LOC_IDS.statue4, x: 2569, y: 7380, item: CASTLE_KEY_ITEMS.mace, slot: 3, name: "mace" },
      { id: CASTLE_KEY_LOC_IDS.statue1, x: 2565, y: 7386, item: CASTLE_KEY_ITEMS.sword, slot: 0, name: "sword" },
    ];
    // `definition` is the shape the player sees (an unarmed or an armed statue), so a statue is told by its own id.
    const rackWeapons = [CASTLE_KEY_ITEMS.sword, CASTLE_KEY_ITEMS.spear, CASTLE_KEY_ITEMS.mace, CASTLE_KEY_ITEMS.axe];
    if (CASTLE_KEY_LOC_IDS.armedStatues.includes(event?.definition?.id) && rackWeapons.includes(item)) {
      event.handled = true;
      boxes.box(player, "That statue already has a weapon."); // rsprox 4288 line 78249
      return;
    }
    const placement = statuePlacements.find(target => castleEventHasObjectId(event, target.id) &&
      x === target.x && y === target.y && item === target.item);
    if (!placement) return;
    event.handled = true;
    const puzzle = [...(key.weaponPuzzle ?? [false, false, false, false])];
    if (puzzle[placement.slot]) { boxes.box(player, "That statue already has a weapon."); return; }
    if (!inv.contains(item)) return;
    inv.deleteNumber(item, 1);
    puzzle[placement.slot] = true;
    updateCastleKeyStory(player, { weaponPuzzle: puzzle });
    // rsprox 4288, ticks 6104-6150. The last one also takes the weapons left over: a spear there.
    const armed = puzzle.every(Boolean);
    player.getPacketSender().sendSound(31, 1, 0);
    if (armed) {
      player.getPacketSender().sendSound(2419, 1, 10);
      for (const id of rackWeapons) inv.deleteNumber(id, inv.getAmount(id));
    }
    boxes.box(player, armed
      ? `You give the statue a ${placement.name} and hear a click come from the nearby chest as you do so.`
      : `You give the statue a ${placement.name}.`, [item]);
  }

  function handleVanesculaEmblemReceptacle(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE || !castleEventHasObjectId(event, 61634) ||
      x !== 2469 || y !== 7408 || z !== 0 || !CASTLE_EMBLEM_IDS.includes(event?.itemId)) return;
    event.handled = true;
    const inventory = player.getInventory();
    if (!inventory.contains(event.itemId)) return;
    const story = castleStory(player);
    if (story.vanesculaEmblemPlaced) {
      player.sendMessage("An emblem already rests in the receptacle.");
      return;
    }
    inventory.deleteNumber(event.itemId, 1);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, vanesculaEmblemPlaced: true,
      vanesculaEmblemId: event.itemId });
    player.getPacketSender().sendVarbit(CASTLE_VANESCULA_EMBLEM_VARBIT, castleEmblemVarbitValue(event.itemId));
    boxes.box(player, "You place an emblem into the receptacle and hear a click come from the nearby door as you do so.", [event.itemId]); // rsprox 4288 line 122932
  }

  function handleVanesculaStudyEmblemReceptacle(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      !castleEventHasObjectId(event, CASTLE_VANESCULA_STUDY_RECEPTACLE.id) ||
      x !== CASTLE_VANESCULA_STUDY_RECEPTACLE.x || y !== CASTLE_VANESCULA_STUDY_RECEPTACLE.y ||
      z !== CASTLE_VANESCULA_STUDY_RECEPTACLE.z || !CASTLE_EMBLEM_IDS.includes(event?.itemId)) return;
    event.handled = true;
    if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VANESCULA_STUDY ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2) {
      player.sendMessage("This receptacle belongs to another part of the castle.");
      return;
    }
    const inventory = player.getInventory();
    if (!inventory.contains(event.itemId)) return;
    const story = castleStory(player);
    if (story.vanesculaStudyEmblemPlaced) {
      player.sendMessage("An emblem already rests in the receptacle.");
      return;
    }
    inventory.deleteNumber(event.itemId, 1);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, vanesculaStudyEmblemPlaced: true,
      vanesculaStudyEmblemId: event.itemId });
    player.getPacketSender().sendVarbit(CASTLE_VANESCULA_STUDY_EMBLEM_VARBIT,
      castleEmblemVarbitValue(event.itemId));
    boxes.box(player, "You place an emblem into the receptacle and hear a click come from the nearby door as you do so.", [event.itemId]);
  }

  function handleRanisEmblemReceptacle(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      !castleEventHasObjectId(event, CASTLE_RANIS_EMBLEM_RECEPTACLE.id) ||
      x !== CASTLE_RANIS_EMBLEM_RECEPTACLE.x || y !== CASTLE_RANIS_EMBLEM_RECEPTACLE.y ||
      z !== CASTLE_RANIS_EMBLEM_RECEPTACLE.z || !CASTLE_EMBLEM_IDS.includes(event?.itemId)) return;
    event.handled = true;
    if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VANESCULA_HALL ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2) {
      player.sendMessage("This receptacle belongs to another part of the castle.");
      return;
    }
    const inventory = player.getInventory();
    if (!inventory.contains(event.itemId)) return;
    const story = castleStory(player);
    if (story.ranisHallwayEmblemPlaced) {
      player.sendMessage("An emblem already rests in the receptacle.");
      return;
    }
    inventory.deleteNumber(event.itemId, 1);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, ranisHallwayEmblemPlaced: true,
      ranisHallwayEmblemId: event.itemId });
    player.getPacketSender().sendVarbit(CASTLE_RANIS_EMBLEM_VARBIT, castleEmblemVarbitValue(event.itemId));
    boxes.box(player, "You place an emblem into the receptacle and hear a click come from the nearby door as you do so.", [event.itemId]);
  }

  function handleRanisParlourEmblemReceptacle(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      !castleEventHasObjectId(event, CASTLE_RANIS_PARLOUR_EMBLEM_RECEPTACLE.id) ||
      x !== CASTLE_RANIS_PARLOUR_EMBLEM_RECEPTACLE.x ||
      y !== CASTLE_RANIS_PARLOUR_EMBLEM_RECEPTACLE.y || z !== CASTLE_RANIS_PARLOUR_EMBLEM_RECEPTACLE.z ||
      !CASTLE_EMBLEM_IDS.includes(event?.itemId)) return;
    event.handled = true;
    if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.RANIS_HALL ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2) {
      player.sendMessage("This receptacle belongs to another part of the castle.");
      return;
    }
    const inventory = player.getInventory();
    if (!inventory.contains(event.itemId)) return;
    const story = castleStory(player);
    if (story.ranisParlourEmblemPlaced) {
      player.sendMessage("An emblem already rests in the receptacle.");
      return;
    }
    inventory.deleteNumber(event.itemId, 1);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, ranisParlourEmblemPlaced: true,
      ranisParlourEmblemId: event.itemId });
    player.getPacketSender().sendVarbit(CASTLE_RANIS_PARLOUR_EMBLEM_VARBIT, castleEmblemVarbitValue(event.itemId));
    boxes.box(player, "You place an emblem into the receptacle and hear a click come from the nearby door as you do so.", [event.itemId]);
  }

  function handleCastleLowerEmblemReceptacle(event, receptacle, room, storyFlag, itemKey, varbit) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      !castleEventHasObjectId(event, receptacle.id) || x !== receptacle.x || y !== receptacle.y || z !== receptacle.z ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== room ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 1 ||
      String(event?.option ?? "").toLowerCase() !== "place-item") return;
    event.handled = true;
    const story = castleStory(player);
    if (story[storyFlag]) {
      player.sendMessage("An emblem already rests in this receptacle.");
      return;
    }
    const itemId = CASTLE_EMBLEM_IDS.find(candidate => player.getInventory().contains(candidate));
    if (!itemId) {
      boxes.box(player, "It looks like something could be placed into this receptacle, but you aren't carrying anything that would fit into it."); // rsprox 4288 line 122455
      return;
    }
    player.getInventory().deleteNumber(itemId, 1);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, [storyFlag]: true, [itemKey]: itemId });
    player.getPacketSender().sendVarbit(varbit, castleEmblemVarbitValue(itemId));
    boxes.box(player, "You place an emblem into the receptacle and hear a click come from the nearby door as you do so.", [itemId]);
  }

  function handleNorthChapelEmblemReceptacle(event) {
    handleCastleLowerEmblemReceptacle(event, CASTLE_NORTH_CHAPEL_EMBLEM_RECEPTACLE,
      CASTLE_ROOM.NORTH_CHAPEL, "northChapelHallwayEmblemPlaced", "northChapelHallwayEmblemId",
      CASTLE_NORTH_CHAPEL_EMBLEM_VARBIT);
  }

  function handleGalleryEmblemReceptacle(event) {
    handleCastleLowerEmblemReceptacle(event, CASTLE_GALLERY_EMBLEM_RECEPTACLE,
      CASTLE_ROOM.WEST_CHAPEL, "galleryHallwayEmblemPlaced", "galleryHallwayEmblemId",
      CASTLE_GALLERY_EMBLEM_VARBIT);
  }

  function castleEmblemVarbitValue(itemId) {
    const index = CASTLE_EMBLEM_IDS.indexOf(itemId);
    return index < 0 ? 0 : index + 1;
  }

  function castleEventHasObjectId(event, id) {
    return event?.objectId === id || event?.definition?.id === id;
  }

  function handleCastleEmblemReceptaclePlacement(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      String(event?.option ?? "").toLowerCase() !== "place-item") return;
    const placements = [
      [CASTLE_NORTH_CHAPEL_EMBLEM_RECEPTACLE, handleNorthChapelEmblemReceptacle],
      [CASTLE_GALLERY_EMBLEM_RECEPTACLE, handleGalleryEmblemReceptacle],
      [CASTLE_VANESCULA_EMBLEM_RECEPTACLE, handleVanesculaEmblemReceptacle],
      [CASTLE_VANESCULA_STUDY_RECEPTACLE, handleVanesculaStudyEmblemReceptacle],
      [CASTLE_RANIS_EMBLEM_RECEPTACLE, handleRanisEmblemReceptacle],
      [CASTLE_RANIS_PARLOUR_EMBLEM_RECEPTACLE, handleRanisParlourEmblemReceptacle],
    ];
    const placement = placements.find(([receptacle]) => castleEventHasObjectId(event, receptacle.id) && receptacle.x === x &&
      receptacle.y === y && receptacle.z === z);
    if (!placement) return;
    event.handled = true;
    const itemId = CASTLE_EMBLEM_IDS.find(candidate => player.getInventory().contains(candidate));
    if (!itemId) {
      boxes.box(player, "It looks like something could be placed into this receptacle, but you aren't carrying anything that would fit into it.");
      return;
    }
    placement[1]({ ...event, itemId, handled: false });
  }

  function handleCastleEmblemReceptacleRemoval(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      String(event?.option ?? "").toLowerCase() !== "remove-emblem") return;
    const receptacle = [
      { ...CASTLE_NORTH_CHAPEL_EMBLEM_RECEPTACLE, storyFlag: "northChapelHallwayEmblemPlaced",
        itemKey: "northChapelHallwayEmblemId", room: CASTLE_ROOM.NORTH_CHAPEL, floor: 1,
        varbit: CASTLE_NORTH_CHAPEL_EMBLEM_VARBIT, fallbackItem: ItemIdentifiers.DRAKAN_EMBLEM_2 },
      { ...CASTLE_GALLERY_EMBLEM_RECEPTACLE, storyFlag: "galleryHallwayEmblemPlaced",
        itemKey: "galleryHallwayEmblemId", room: CASTLE_ROOM.WEST_CHAPEL, floor: 1,
        varbit: CASTLE_GALLERY_EMBLEM_VARBIT, fallbackItem: ItemIdentifiers.DRAKAN_EMBLEM_2 },
      { ...CASTLE_VANESCULA_EMBLEM_RECEPTACLE, storyFlag: "vanesculaEmblemPlaced", itemKey: "vanesculaEmblemId",
        room: CASTLE_ROOM.VANESCULA_HALL, varbit: CASTLE_VANESCULA_EMBLEM_VARBIT,
        fallbackItem: ItemIdentifiers.DRAKAN_EMBLEM },
      { ...CASTLE_RANIS_EMBLEM_RECEPTACLE, storyFlag: "ranisHallwayEmblemPlaced", itemKey: "ranisHallwayEmblemId",
        room: CASTLE_ROOM.VANESCULA_HALL, varbit: CASTLE_RANIS_EMBLEM_VARBIT,
        fallbackItem: ItemIdentifiers.DRAKAN_EMBLEM_2 },
      { ...CASTLE_RANIS_PARLOUR_EMBLEM_RECEPTACLE, storyFlag: "ranisParlourEmblemPlaced",
        itemKey: "ranisParlourEmblemId", room: CASTLE_ROOM.RANIS_HALL,
        varbit: CASTLE_RANIS_PARLOUR_EMBLEM_VARBIT, fallbackItem: ItemIdentifiers.DRAKAN_EMBLEM_2 },
      { ...CASTLE_VANESCULA_STUDY_RECEPTACLE, storyFlag: "vanesculaStudyEmblemPlaced",
        itemKey: "vanesculaStudyEmblemId", room: CASTLE_ROOM.VANESCULA_STUDY,
        varbit: CASTLE_VANESCULA_STUDY_EMBLEM_VARBIT, fallbackItem: ItemIdentifiers.DRAKAN_EMBLEM },
    ].find(value => castleEventHasObjectId(event, value.id) && value.x === x && value.y === y && value.z === z);
    if (!receptacle) return;
    event.handled = true;
    const story = castleStory(player);
    if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== receptacle.room ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== (receptacle.floor ?? 2) || !story[receptacle.storyFlag]) {
      player.sendMessage("There is no emblem here to take.");
      return;
    }
    const itemId = story[receptacle.itemKey] ?? receptacle.fallbackItem;
    if (hasItem(player, itemId)) {
      player.sendMessage("You are already carrying that emblem.");
      return;
    }
    if (!giveInventoryItem(player, itemId, "Make room in your inventory before taking the emblem.")) return;
    const nextStory = { ...story, [receptacle.storyFlag]: false };
    delete nextStory[receptacle.itemKey];
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, nextStory);
    player.getPacketSender().sendVarbit(receptacle.varbit, 0);
    boxes.box(player, "You take the emblem from the receptacle.", [itemId]); // rsprox 4288 line 122709
  }

  function handleCastleThirdEmblemReceptacle(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      (Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70) < 72 ||
      String(event?.option ?? "").toLowerCase() !== "remove-emblem" ||
      !castleEventHasObjectId(event, CASTLE_THIRD_EMBLEM_RECEPTACLE.id) ||
      x !== CASTLE_THIRD_EMBLEM_RECEPTACLE.x || y !== CASTLE_THIRD_EMBLEM_RECEPTACLE.y ||
      z !== CASTLE_THIRD_EMBLEM_RECEPTACLE.z) return;
    event.handled = true;
    if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VENATOR_ROOM ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2) {
      player.sendMessage("There is no emblem here to take.");
      return;
    }
    const story = castleStory(player);
    if (!story.defeated?.includes("crescent-venator")) {
      player.sendMessage("The Venator still guards the emblem.");
      return;
    }
    if (thirdEmblemKept(player, story)) {
      player.sendMessage("You have already taken this emblem.");
      return;
    }
    if (!giveInventoryItem(player, ItemIdentifiers.DRAKAN_EMBLEM_3,
      "Make room in your inventory before taking the emblem.")) return;
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, thirdEmblemClaimed: true });
    castleRoomEmptied(player, CASTLE_ROOM.VENATOR_ROOM);
    player.getPacketSender().sendVarbit(CASTLE_THIRD_EMBLEM_RECEPTACLE_VARBIT, 0);
    player.getPacketSender().sendVarbit(CASTLE_THIRD_EMBLEM_FOUND_VARBIT, 1);
    boxes.box(player, "You take the emblem from the receptacle.", [ItemIdentifiers.DRAKAN_EMBLEM_3]);
  }

  function handleCastleVanesculaWall(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      x !== CASTLE_VANESCULA_WALL.x || y !== CASTLE_VANESCULA_WALL.y || z !== CASTLE_VANESCULA_WALL.z ||
      (!castleEventHasObjectId(event, CASTLE_VANESCULA_WALL.id) &&
        !castleEventHasObjectId(event, CASTLE_VANESCULA_WALL.crackedId) &&
        !castleEventHasObjectId(event, CASTLE_VANESCULA_WALL.holeId))) return;
    const option = String(event?.option ?? "").toLowerCase();
    const story = castleStory(player);
    if (option === "inspect" && !story.vanesculaWallBlown) {
      event.handled = true;
      player.sendMessage("The wall is cracked. An explosive barrel could break through it.");
      return;
    }
    if (option !== "enter" || !story.vanesculaWallBlown) return;
    if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VANESCULA_CHAMBER ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2) {
      player.sendMessage("There is no opening here.");
      return;
    }
    event.handled = true;
    player.moveTo(new Location(2483, 7412, 0)); // rsprox 4288 tick 4813
    player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.VENATOR_ROOM);
    player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, 2);
    syncCastleRoom(player, 2);
    syncCastleActors(player);
  }

  function handleCastleVanesculaWallItem(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      x !== CASTLE_VANESCULA_WALL.x || y !== CASTLE_VANESCULA_WALL.y || z !== CASTLE_VANESCULA_WALL.z ||
      (!castleEventHasObjectId(event, CASTLE_VANESCULA_WALL.id) &&
        !castleEventHasObjectId(event, CASTLE_VANESCULA_WALL.crackedId) &&
        !castleEventHasObjectId(event, CASTLE_VANESCULA_WALL.holeId)) ||
      event?.itemId !== ItemIdentifiers.EXPLOSIVE_BARREL) return;
    event.handled = true;
    if (Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VANESCULA_CHAMBER ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2) return;
    const story = castleStory(player);
    if (story.vanesculaWallBlown) {
      player.sendMessage("The wall is already broken open.");
      return;
    }
    if (!hasItem(player, ItemIdentifiers.TINDERBOX)) {
      player.sendMessage("You need a tinderbox to light the barrel.");
      return;
    }
    if (!hasItem(player, ItemIdentifiers.EXPLOSIVE_BARREL)) {
      player.sendMessage("You need an explosive barrel.");
      return;
    }
    player.getInventory().deleteNumber(ItemIdentifiers.EXPLOSIVE_BARREL, 1);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, vanesculaWallBlown: true });
    player.getPacketSender().sendVarbit(CASTLE_VANESCULA_WALL_VARBIT, 1);
    player.sendMessage("You wedge the explosive barrel into the crack and light it. The wall collapses.");
  }

  function inspectRanisCrackedWall(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      !castleEventHasObjectId(event, 61612) || x !== 2482 || y !== 7412 || z !== 0) return;
    const option = String(event?.option ?? "").toLowerCase();
    // The wall shares castle_drakan_wall_destroyed with Vanescula's: still cracked, Inspect reads it (rsprox 4288 tick 4683).
    if (option === "inspect" && !castleStory(player).vanesculaWallBlown) {
      event.handled = true;
      boxes.box(player, "The wall has a large crack in it. It might be possible to get through it, though it would take something rather strong to do so.");
      return;
    }
    if (!["enter", "inspect"].includes(option) ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.VENATOR_ROOM ||
      !castleStory(player).thirdEmblemClaimed) return;
    event.handled = true;
    player.moveTo(new Location(2491, 7364, 0));
    player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.VANESCULA_CHAMBER);
    player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, 2);
    syncCastleRoom(player, 6);
  }

  function handleCastleKeyItemOnItem(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const used = event.usedItemId;
    const withItem = event.usedWithItemId;
    const pair = [used, withItem];
    const inv = player.getInventory();
    const syringeParts = [CASTLE_KEY_ITEMS.barrel, CASTLE_KEY_ITEMS.plunger, CASTLE_KEY_ITEMS.needle];
    if (pair.some(id => syringeParts.includes(id))) {
      event.handled = true;
      for (const id of syringeParts) {
        if (!inv.contains(id)) { player.sendMessage("You need the syringe barrel, plunger and needle together."); return; }
      }
      syringeParts.forEach(id => inv.deleteNumber(id, 1));
      // rsprox 4288 line 72515.
      castleKeyGive(player, CASTLE_KEY_ITEMS.emptySyringe);
      boxes.box(player, "You combine the components to make a syringe.", [CASTLE_KEY_ITEMS.emptySyringe]);
      return;
    }
    if (pair.includes(CASTLE_KEY_ITEMS.emptySyringe) && pair.includes(CASTLE_KEY_ITEMS.stomach)) {
      event.handled = true;
      if (!inv.contains(CASTLE_KEY_ITEMS.emptySyringe) || !inv.contains(CASTLE_KEY_ITEMS.stomach)) return;
      inv.deleteNumber(CASTLE_KEY_ITEMS.emptySyringe, 1);
      inv.deleteNumber(CASTLE_KEY_ITEMS.stomach, 1);
      // rsprox 4288 line 72993.
      castleKeyGive(player, CASTLE_KEY_ITEMS.fullSyringe);
      boxes.box(player, "You fill the syringe with acid from the venator stomach.", [CASTLE_KEY_ITEMS.fullSyringe]);
      return;
    }
    if (pair.includes(CASTLE_KEY_ITEMS.leftCrest) && pair.includes(CASTLE_KEY_ITEMS.rightCrest)) {
      event.handled = true;
      if (!inv.contains(CASTLE_KEY_ITEMS.leftCrest) || !inv.contains(CASTLE_KEY_ITEMS.rightCrest)) return;
      inv.deleteNumber(CASTLE_KEY_ITEMS.leftCrest, 1);
      inv.deleteNumber(CASTLE_KEY_ITEMS.rightCrest, 1);
      // rsprox 4288 line 79063.
      castleKeyGive(player, CASTLE_KEY_ITEMS.fullCrest);
      boxes.box(player, "The crest halves perfectly join together to make a full crest.", [CASTLE_KEY_ITEMS.fullCrest]);
    }
  }

  function processCastleDialogueTransition({ player }) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    const pending = player.getAttribute(CASTLE_TRANSITION_PENDING_ATTRIBUTE);
    if (pending !== "free-prisoners" || player.getDialogueManager?.()?.getCurrent?.()) return;
    const story = castleStory(player);
    if (!story.prisonersFound) {
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, prisonersFound: true });
      setCastleNativeStage(player, 76);
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.BASEMENT_PRISON);
      player.moveTo(new Location(CASTLE_PRISON_TILE.x, CASTLE_PRISON_TILE.y, CASTLE_PRISON_TILE.z));
      syncCastleActors(player);
      syncCastleGibbousKey(player);
    }
    player.setAttribute(CASTLE_TRANSITION_PENDING_ATTRIBUTE, null);
  }

  function handleCastleCellDoor(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const id = event?.definition?.id ?? event?.objectId;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) !== 74 ||
      ![61584, 61585].includes(id) || ![2570, 2579].includes(x) || y !== 7369 || z !== 0 ||
      String(event?.option ?? "").toLowerCase() !== "enter") return;
    event.handled = true;
    if (!hasItem(player, CASTLE_BOOK_ITEMS.newMoonKey)) {
      player.sendMessage("The north cell door needs the new moon key from the castle fireplace.");
      return;
    }
    if (castleStory(player).prisonersFound) return;
    if (!startTranscript(api, player, 0, PAGE, "escape-from-castle-drakan-upon-finding-safalaan-and-vanescula")) {
      event.handled = false;
      return;
    }
    player.setAttribute(CASTLE_TRANSITION_PENDING_ATTRIBUTE, "free-prisoners");
    shots.playBeat(player, "safalaanCells");
  }

  function handleCastleBookPickup(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.getX?.() ?? tile?.x;
    const y = tile?.getY?.() ?? tile?.y;
    const z = tile?.getZ?.() ?? tile?.z;
    if (player && event?.groundItemId === ItemIdentifiers.ORNATE_SKULL && stage(player) === STAGE.CASTLE &&
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) === CASTLE_ROOM.RANIS_PARLOUR &&
      x === 2471 && y === 7384 && z === 0) {
      if ((player.getInventory?.()?.getFreeSlots?.() ?? 1) < 1) return;
      updateGibbousStory(player, { skullClaimed: true });
      castleRoomEmptied(player, CASTLE_ROOM.RANIS_PARLOUR);
      player.sendMessage("You pick up the ornate skull from the floor.");
      return;
    }
    if (player && event?.groundItemId === ItemIdentifiers.EXPLOSIVE_BARREL && stage(player) === STAGE.CASTLE &&
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) === CASTLE_ROOM.EXPLOSIVE_ROOM && x === 2439 && y === 7388 && z === 0) {
      if ((player.getInventory?.()?.getFreeSlots?.() ?? 1) >= 1) castleRoomEmptied(player, CASTLE_ROOM.EXPLOSIVE_ROOM);
      return;
    }
    if (player && stage(player) === STAGE.CASTLE && z === 0 &&
      ((event?.groundItemId === ItemIdentifiers.ANCESTRAL_DAGGER && x === 2527 && y === 7368) ||
       (event?.groundItemId === ItemIdentifiers.GRID_NOTE_2 && x === 2522 && y === 7366))) {
      if ((player.getInventory?.()?.getFreeSlots?.() ?? 1) < 1) return;
      const story = castleStory(player);
      const dagger = event.groundItemId === ItemIdentifiers.ANCESTRAL_DAGGER;
      updateGibbousStory(player, { [dagger ? "daggerClaimed" : "gridNoteClaimed"]: true });
      player.sendMessage(dagger ? "You take the ancestral dagger." : "You take the grid note.");
      return;
    }
    if (player && event?.groundItemId === CASTLE_BOOK_ITEMS.mysteryJerky && stage(player) === STAGE.CASTLE &&
      x === CASTLE_DINING_JERKY_TILE.x && y === CASTLE_DINING_JERKY_TILE.y && z === CASTLE_DINING_JERKY_TILE.z) {
      if ((player.getInventory?.()?.getFreeSlots?.() ?? 1) < 1) return;
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...castleStory(player), diningJerkyClaimed: true });
      return;
    }
    if (player && event?.groundItemId === CASTLE_BOOK_ITEMS.mysteryJerky && stage(player) === STAGE.CASTLE &&
      x === 2433 && y === 7415 && z === CASTLE_LIBRARY.z && castleStory(player).bookPuzzleComplete) {
      const story = castleStory(player);
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, mysteryJerkyClaimed: true });
      player.sendMessage("You take some mysterious jerky from the table.");
      return;
    }
    if (player && event?.groundItemId === CASTLE_BOOK_ITEMS.gibbousMoonKey && stage(player) === STAGE.CASTLE &&
      x === 2573 && y === 7395 && z === 0 && castleStory(player).prisonersFound) {
      const story = castleStory(player);
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, gibbousKeyClaimed: true });
      castleRoomEmptied(player, CASTLE_ROOM.BASEMENT_PRISON);
      player.sendMessage("You pick up the gibbous moon key from the bench.");
      return;
    }
    if (!player || event?.groundItemId !== CASTLE_BOOK_ITEMS.fullMoonKey || stage(player) !== STAGE.CASTLE ||
      x !== CASTLE_LIBRARY.secretKey[0] || y !== CASTLE_LIBRARY.secretKey[1] ||
      z !== CASTLE_LIBRARY.z || !castleStory(player).bookPuzzleComplete) return;
    const story = castleStory(player);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, fullMoonKeyClaimed: true });
    castleRoomEmptied(player, CASTLE_ROOM.SECRET_ROOM);
    player.sendMessage("You take the full moon key from the table.");
  }

  function setCastleNativeStage(player, value) {
    player.setAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(15464, value);
  }

  function castleActors(player) {
    let actors = CASTLE_ACTORS.get(player);
    if (!actors) {
      actors = new Map();
      CASTLE_ACTORS.set(player, actors);
    }
    return actors;
  }

  function spawnCastleActor(player, key, id, tile, hostile = false) {
    const actors = castleActors(player);
    const existing = actors.get(key);
    if (existing && existing.getHitpoints?.() > 0 &&
      (existing.getId?.() ?? existing.id) === id) return existing;
    if (existing) removeCastleActor(player, key);
    if (CASTLE_VENATOR_IDS.includes(id)) Object.assign(api.core.NpcDefinition.forId(id), CASTLE_VENATOR_COMBAT);
    const npc = api.spawnNpc({ id, x: tile[0], y: tile[1], z: tile[2] ?? 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return null;
    if (hostile) npc.setMultiCombat?.(true);
    else npc.setScriptedMovement?.(true);
    actors.set(key, npc);
    CASTLE_ACTOR_OWNERS.set(npc, { player, key });
    return npc;
  }

  function removeCastleActor(player, key) {
    const actors = CASTLE_ACTORS.get(player);
    const npc = actors?.get(key);
    if (!npc) return;
    CASTLE_ACTOR_OWNERS.delete(npc);
    api.removeNpc(npc);
    actors.delete(key);
    if (actors.size === 0) CASTLE_ACTORS.delete(player);
  }

  function syncCastleActors(player) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    const progress = Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70;
    const room = Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) || CASTLE_ROOM.LOBBY;
    let story = castleStory(player);
    const defeated = story.defeated ?? [];
    if (defeated.includes("kitchen-sanguidae") &&
      !KITCHEN_SANGUIDAE.some(({ key }) => defeated.includes(key))) {
      // Older builds saved the whole swarm as defeated after killing the one
      // Sanguidae they spawned. Retain that kill against the nearest recorded
      // anchor and let the remaining two live enemies finish the chapter.
      story = { ...story, defeated: [...defeated.filter(key => key !== "kitchen-sanguidae"), "kitchen-sanguidae-south"] };
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, story);
    }
    if (progress >= 72 && progress < 76) {
      // The captured quest uses the follower variant after the first
      // conversation. Keep him available through the prison stage so a relog
      // or an interrupted conversation cannot remove the supplies dialogue.
      // He waits in the emblem gallery, by the chest that needs solving first
      // (Quest Helper's CastleDrakan step, 2379,7367; the Wiki's quick guide).
      spawnCastleActor(player, "veliaf-gallery",
        story.talkedToVeliaf ? CASTLE_NPC.VELIAF_FOLLOWER : CASTLE_NPC.VELIAF_GALLERY,
        VELIAF_GALLERY_TILE);
    } else {
      removeCastleActor(player, "veliaf-gallery");
    }
    if (progress >= 72) {
      if (room === CASTLE_ROOM.BASEMENT_VENATOR && !story.defeated.includes("first-venator"))
        spawnCastleActor(player, "first-venator", CASTLE_NPC.VENATOR_5, [2568, 7383], true);
      else removeCastleActor(player, "first-venator");
      if (room === CASTLE_ROOM.VENATOR_ROOM && !story.defeated.includes("crescent-venator"))
        // QH points at the emblem holder in this room; the adjacent floor tile
        // is the nearest collision-clear combat anchor.
        spawnCastleActor(player, "crescent-venator", CASTLE_NPC.VENATOR, [2486, 7420], true);
      else removeCastleActor(player, "crescent-venator");
      if (room === CASTLE_ROOM.KITCHEN && !story.defeated.includes("kitchen-sanguidae")) {
        for (const { key, tile } of KITCHEN_SANGUIDAE) {
          if (!story.defeated.includes(key)) spawnCastleActor(player, key, CASTLE_NPC.SANGUIDAE, tile, true);
        }
      } else {
        for (const { key } of KITCHEN_SANGUIDAE) removeCastleActor(player, key);
      }
      if (room === CASTLE_ROOM.BASEMENT_STORAGE) {
        spawnCastleActor(player, "storage-sanguidae-east", CASTLE_NPC.SANGUIDAE, [2590, 7385], true);
        spawnCastleActor(player, "storage-sanguidae-north", CASTLE_NPC.SANGUIDAE, [2593, 7382], true);
      } else {
        removeCastleActor(player, "storage-sanguidae-east");
        removeCastleActor(player, "storage-sanguidae-north");
      }
    }
    if (progress >= 72 && Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) === CASTLE_ROOM.RANIS_HALL &&
      !story.defeated.includes("ranis-sanguidae")) {
      spawnCastleActor(player, "ranis-sanguidae", CASTLE_NPC.SANGUIDAE, [2488, 7403], true);
    }
    // The parlour needs an emblem and nothing else, and the skull is taken on the way to Veliaf's gallery
    // (Quest Helper's CastleDrakan route) or after the prison (rsprox 4288 tick 10720).
    if (progress >= 72 && room === CASTLE_ROOM.RANIS_PARLOUR && story.ranisParlourEmblemPlaced) {
      spawnCastleActor(player, "ranis-parlour-crow-west", CASTLE_NPC.CROW, [2475, 7385]);
      spawnCastleActor(player, "ranis-parlour-crow-east", CASTLE_NPC.CROW, [2469, 7382]);
      syncCastleRanisParlourSkull(player);
    } else {
      removeCastleActor(player, "ranis-parlour-crow-west");
      removeCastleActor(player, "ranis-parlour-crow-east");
    }
    if (progress >= 76 && story.prisonersFound) {
      // Keep the captured pickup tile (2573, 7396) clear so the key on the bench
      // can be reached and picked up normally.
      spawnCastleActor(player, "safalaan-prison", CASTLE_NPC.SAFALAAN_PRISON, [2571, 7397]);
      spawnCastleActor(player, "vanescula-prison", CASTLE_NPC.VANESCULA_PRISON, [2576, 7396]);
    }
    if (progress >= 76 && room === CASTLE_ROOM.VENATOR_PUZZLE) {
      syncGibbousPuzzleClues(player);
      if (!story.defeated.includes("gibbous-venator"))
        spawnCastleActor(player, "gibbous-venator", CASTLE_NPC.VENATOR_GIBBOUS, [2521, 7368], true);
    } else {
      removeCastleActor(player, "gibbous-venator");
    }
    if (progress >= 76 && room === CASTLE_ROOM.IVAN_ROOM) {
      if (!story.defeated.includes("library-venator"))
        spawnCastleActor(player, "library-venator", CASTLE_NPC.VENATOR, [2455, 7391], true);
      if (story.defeated.includes("library-venator") && !story.bookPuzzleComplete)
        spawnCastleActor(player, "ivan-library", CASTLE_NPC.IVAN_LIBRARY, [2455, 7389]);
      else removeCastleActor(player, "ivan-library");
    } else {
      removeCastleActor(player, "library-venator");
      removeCastleActor(player, "ivan-library");
    }
    if (progress >= 78) {
      spawnCastleActor(player, "ivan-entry-hall", CASTLE_NPC.IVAN_ENTRY_HALL, [2313, 7371]);
      spawnCastleActor(player, "veliaf-entry-hall", CASTLE_NPC.VELIAF_ENTRY_HALL, [2313, 7372]);
    }
  }

  function cleanupCastleActors({ player }) {
    const actors = CASTLE_ACTORS.get(player);
    if (!actors) return;
    for (const npc of actors.values()) {
      CASTLE_ACTOR_OWNERS.delete(npc);
      api.removeNpc(npc);
    }
    CASTLE_ACTORS.delete(player);
  }

  function handleCastleNpcDeath(event) {
    const npc = event?.npc;
    const owner = CASTLE_ACTOR_OWNERS.get(npc);
    const player = event?.killer?.isPlayer?.() ? event.killer : null;
    if (!owner || owner.player !== player || stage(player) !== STAGE.CASTLE) return;
    const story = castleStory(player);
    if (["first-venator", "crescent-venator", "gibbous-venator", "library-venator", "ranis-sanguidae"].includes(owner.key)) {
      const defeated = [...new Set([...story.defeated, owner.key])];
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, defeated });
      removeCastleActor(player, owner.key);
      if (owner.key === "library-venator") syncCastleActors(player);
    } else if (owner.key.startsWith("kitchen-sanguidae-")) {
      const defeated = [...new Set([...story.defeated, owner.key])];
      if (KITCHEN_SANGUIDAE.every(({ key }) => defeated.includes(key))) defeated.push("kitchen-sanguidae");
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, defeated });
      removeCastleActor(player, owner.key);
      syncCastleSyringeBarrel(player);
    }
  }

  function talkCastleNpc(event, npcName) {
    const player = event?.player;
    const npc = event?.npc;
    if (!player || !npc || stage(player) !== STAGE.CASTLE || !CASTLE_ACTOR_OWNERS.has(npc)) return false;
    const owner = CASTLE_ACTOR_OWNERS.get(npc);
    if (owner.player !== player) return false;
    const progress = Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70;
    const story = castleStory(player);
    let variant = null;
    if (npcName === "veliaf hurtz" && owner.key === "veliaf-gallery") {
      if (!player.getAttribute(GALLERY_CHEST_ATTRIBUTE)?.key) {
        player.sendMessage("The emblem-gallery chest is still locked.");
        event.handled = true;
        return true;
      }
      variant = story.talkedToVeliaf
        ? "escape-from-castle-drakan-talking-to-veliaf-again"
        : "escape-from-castle-drakan-finding-veliaf";
    } else if ((npcName === "safalaan hallow" && owner.key === "safalaan-prison") ||
      (npcName === "vanescula drakan" && owner.key === "vanescula-prison")) {
      if (progress < 76 || !story.prisonersFound) return false;
      variant = "escape-from-castle-drakan-upon-finding-safalaan-and-vanescula";
    } else if (npcName === "ivan strom" && owner.key === "ivan-library") {
      if (!story.defeated.includes("library-venator")) {
        player.sendMessage("The venator is still guarding Ivan.");
        event.handled = true;
        return true;
      }
      variant = story.bookPuzzleComplete
        ? "escape-from-castle-drakan-talking-to-ivan-again-after-solving-the-bookshelf-puzzle"
        : story.talkedToIvan
          ? "escape-from-castle-drakan-talking-to-ivan-again"
          : "escape-from-castle-drakan-talking-to-ivan-after-defeating-the-venator";
    }
    if (!variant) return false;
    const started = startTranscript(api, player, event.npcId, PAGE, variant);
    if (!started) return false;
    event.handled = true;
    return true;
  }

  // A separate read-only catalogue includes the canonical landing without quest/player checks.
  function describeCastleMedallionDestination({ destinations }) {
    destinations.push({ label: "Castle Drakan", tile: { ...CASTLE_TELEPORT_TILE } });
  }

  function addCastleMedallionDestination(event) {
    const player = event?.player;
    // The medallion's Castle Drakan option is unlocked by inspecting the
    // shrine and stays available after the quest, so completed players can
    // walk from the medallion landing to the post-quest Efaritay normally.
    if (!player || !Array.isArray(event.destinations) || stage(player) < STAGE.SLEPE ||
      !slepeStory(player).refineryComplete || !player.getAttribute(CASTLE_SHRINE_ATTRIBUTE)) return;
    event.destinations.push({
      label: "Castle Drakan.",
      tile: CASTLE_TELEPORT_TILE,
    });
  }

  /**
   * Using the Castle Drakan portal while a route scene holds the player (the forest ambush after a
   * logout put them back in it): the scene is interrupted here, before the click's walk, so its
   * actors go and the controls come back; the portal's own arrival then replays the talk it cut.
   * Without this the hold makes the walk-to-object gate drop the click and the handler never runs.
   */
  function routeCastlePortalScene(event) {
    const player = event?.player;
    if (!player || !routes.inScene(player)) return;
    const id = event?.objectId ?? event?.definition?.id;
    const tile = event?.object?.getLocation?.();
    if ((id === CASTLE_VAMPYRIUM_ENTRY.id || id === CASTLE_VAMPYRIUM_ENTRY.visibleId) &&
      tile?.getX?.() === CASTLE_VAMPYRIUM_ENTRY.x && tile?.getY?.() === CASTLE_VAMPYRIUM_ENTRY.y &&
      tile?.getZ?.() === CASTLE_VAMPYRIUM_ENTRY.z) routes.reset(player);
  }

  function enterVampyriumPortal(event) {
    const player = event?.player;
    const idMatches = [event?.objectId, event?.definition?.id].some(id =>
      id === CASTLE_VAMPYRIUM_ENTRY.id || id === CASTLE_VAMPYRIUM_ENTRY.visibleId);
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const currentStage = player && stage(player);
    if (!player || !idMatches || x !== CASTLE_VAMPYRIUM_ENTRY.x ||
      y !== CASTLE_VAMPYRIUM_ENTRY.y || z !== CASTLE_VAMPYRIUM_ENTRY.z ||
      String(event.option ?? "").toLowerCase() !== "enter") return false;
    if (quest.isComplete(player)) {
      event.handled = true;
      enterPortal(player, CASTLE_VAMPYRIUM_FINISHED_ARRIVAL);
      return true;
    }
    // The shrine only unlocks the medallion's teleport: a player who never prayed there walks back to this portal
    // through the tomb (the Wiki: "If you didn't already unlock the Castle Drakan teleport, you must return the same way").
    if (currentStage < STAGE.SLEPE || currentStage > STAGE.SIEGE || !slepeStory(player).refineryComplete) return false;
    event.handled = true;
    if (currentStage === STAGE.SLEPE) {
      advance(player, STAGE.CASTLE);
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.LOBBY);
      player.setAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE, 70);
      syncCastleRoom(player);
      startTranscript(api, player, 0, PAGE, "escape-from-castle-drakan-entering-the-portal",
        steps => steps.filter(step => step.type !== "unavailable"));
    } else if (currentStage === STAGE.CASTLE &&
      (Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70) === 70) {
      startTranscript(api, player, 0, PAGE, "escape-from-castle-drakan-entering-the-portal",
        steps => steps.filter(step => step.type !== "unavailable"));
    } else if (currentStage === STAGE.CASTLE) {
      player.moveTo(new Location(CASTLE_VAMPYRIUM_ARRIVAL.x, CASTLE_VAMPYRIUM_ARRIVAL.y,
        CASTLE_VAMPYRIUM_ARRIVAL.z));
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.LOBBY);
      syncCastleRoom(player);
    } else if (currentStage === STAGE.ESCAPE || currentStage === STAGE.BLOOD_HUNT) {
      // The Wiki lets a player teleport out of the hunt and come back, not where they land: this is the group's own
      // tile, out of Lowerniel's reach. From the first fight on, the story goes on as it does after a logout.
      enterPortal(player, BLOOD_HUNT_PARTY_ARRIVAL, () => {
        player.setAttribute(CASTLE_ROOM_ATTRIBUTE, null);
        syncBloodHuntActors(player);
        recoverFirstBloodEncounter({ player });
        publishHelperVarbits(player);
      });
    } else if (currentStage === STAGE.SIEGE && !["hall", "breach"].includes(hallDefenceState(player).phase)) {
      // The bridge is not held yet: back inside its doors, where a logout from the bridge leads too.
      player.moveTo(new Location(CASTLE_PALACE_ENTRANCE_ARRIVAL.x,
        CASTLE_PALACE_ENTRANCE_ARRIVAL.y, CASTLE_PALACE_ENTRANCE_ARRIVAL.z));
      handleSiegeLogin({ player });
    } else if (currentStage === STAGE.PREPARATIONS) {
      // QH returnToVampyrium* proves the lobby portal is the bank/resupply
      // return. The exact resume tile is uncaptured; reuse the recorded normal
      // palace entrance landing (Bridge 62144 -> 3168,7859,1), preserving stage,
      // progress and inventory.
      player.moveTo(new Location(CASTLE_PALACE_ENTRANCE_ARRIVAL.x,
        CASTLE_PALACE_ENTRANCE_ARRIVAL.y, CASTLE_PALACE_ENTRANCE_ARRIVAL.z));
      palace.sync(player);
    } else if (currentStage === STAGE.SIEGE) {
      const existing = player.getAttribute(SIEGE_DRAKAN_AREA_ATTRIBUTE);
      if (existing && existing.isDestroyed?.() !== true) {
        player.sendMessage("Lowerniel is still attacking inside. Finish or escape the fight before using the portal.");
        return true;
      }
      // A destroyed encounter can be left behind as a session-only reference
      // after death. Clear that actor handle, but retain all earned defence
      // flags, integrity and qualification state for the normal retry.
      if (existing) player.setAttribute(SIEGE_DRAKAN_AREA_ATTRIBUTE, null);
      player.moveTo(new Location(CASTLE_SIEGE_HALL_ARRIVAL.x, CASTLE_SIEGE_HALL_ARRIVAL.y,
        CASTLE_SIEGE_HALL_ARRIVAL.z));
      if (!hall.enter(player)) return false;
      spawnSiegeAranei(player);
      player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.SIEGE, player));
    }
    publishHelperVarbits(player);
    return true;
  }

  /** After the quest, the portal outside the Vampyrium castle leads back to Castle Drakan's lobby. */
  function leaveVampyrium(event) {
    const { player, location } = event;
    if (event.objectId !== COURTYARD_PORTAL.id || location?.x !== COURTYARD_PORTAL.x || location.y !== COURTYARD_PORTAL.y ||
      location.z !== COURTYARD_PORTAL.z || String(event.option ?? "").toLowerCase() !== "enter" || !quest.isComplete(player)) return false;
    event.handled = true;
    enterPortal(player, CASTLE_LOBBY_PORTAL_ARRIVAL, undefined, null);
    return true;
  }

  function tryCastleReturnPortal(event) {
    const player = event?.player;
    const id = event?.definition?.id ?? event?.objectId;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      id !== CASTLE_VAMPYRIUM_RETURN.id || x !== CASTLE_VAMPYRIUM_RETURN.x ||
      y !== CASTLE_VAMPYRIUM_RETURN.y || z !== CASTLE_VAMPYRIUM_RETURN.z ||
      String(event.option ?? "").toLowerCase() !== "enter" ||
      (Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70) !== 80) return false;
    const started = startTranscript(api, player, 0, PAGE,
      "escape-from-castle-drakan-attempting-to-head-back-to-the-foyer");
    if (!started) return false;
    event.handled = true;
    return true;
  }

  // Transcript cutscenes mark the major route changes. The separate object,
  // puzzle and boss handlers below remain responsible for the actual mechanics.
  function onTranscriptAction(event) {
    const player = event?.player;
    if (!player) return;
    routes.step(player, event.stepId);
    if (event.kind === "message" && PREP_STEP_ITEMS[event.stepId]) event.box = { items: [PREP_STEP_ITEMS[event.stepId]] };
    // The corpse-cut message step shows knife and tongs (rsprox 4288 line 72283); the altar step shows the symbol.
    if (event.kind === "message" && event.stepId === "hrxHDb" && stage(player) === STAGE.CASTLE) {
      event.box = { items: [CASTLE_KEY_ITEMS.knife, CASTLE_KEY_ITEMS.tongs] };
    }
    if (event.kind === "message" && event.stepId === "U-gVTZ" && stage(player) === STAGE.CASTLE) {
      event.box = { items: [ItemIdentifiers.ANCIENT_SYMBOL_3] };
    }
    // The fruitless altar search is a mesbox in the captures (rsprox 4288), not a plain game message.
    if (event.kind === "message" && event.stepId === "0ZpdDF" && stage(player) === STAGE.CASTLE) {
      event.box = { statement: true };
    }
    if (quest.isComplete(player)) {
      if (event.stepId === "AQ2vIe") {
        // Ral's Drakan's medallion reclaim (Wiki): one at a time, as Ivan's post-Sins reclaim.
        event.handled = true;
        ralMedallions.delete(player);
        if (hasItem(player, ItemIdentifiers.DRAKANS_MEDALLION)) {
          player.sendMessage("You already have a Drakan's medallion.");
          return;
        }
        if ((player.getInventory().getFreeSlots?.() ?? 0) < 1) {
          player.sendMessage("You need an empty inventory slot to reclaim a Drakan's medallion.");
          return;
        }
        if (player.getInventory().adds(ItemIdentifiers.DRAKANS_MEDALLION, 1) !== false) ralMedallions.set(player, 1);
        return;
      }
      if (event.stepId === "zysH8P") {
        // Canonical post-quest Efaritay recovery for a lost/destroyed tome.
        // The shared completion add cannot place it in a full inventory, so
        // this is the normal route to reclaim it without duplicating a held,
        // equipped, banked or fully-read copy.
        event.handled = true;
        if (hasTome(player) || tomeUses(player) >= 6) {
          event.end = true;
          return;
        }
        const inventory = player.getInventory();
        if ((inventory.getFreeSlots?.() ?? 0) < 1 || inventory.adds(TOME_ID, 1) === false) {
          player.sendMessage("You need an empty inventory slot to reclaim the tome of experience.");
          event.end = true;
          return;
        }
      }
      return;
    }
    if (event.kind === "message" && event.stepId === IVAN_DEPARTS_STEP && stage(player) === STAGE.SLEPE) ivanDeparts(player, event);
    if (event.stepId === "O3RVAV") {
      // Refinery runs first and owns the actual grant; publish from its state.
      publishHelperVarbits(player);
    }
    if (event.stepId === "1JPVz5" && stage(player) === STAGE.THEATRE) {
      setTheatreNativeStage(player, 126);
    }
    if (event.kind === "message" && event.stepId === "gEkhma" && stage(player) === STAGE.THEATRE) {
      setTheatreNativeStage(player, 130);
    }
    // The captured Ivan handout is four inventory slots: two individual jerky,
    // one chunky potion (3), and one sticky potion (2). Keep the availability
    // varbit set until all four items fit and are actually awarded.
    if (event.kind === "message" && event.stepId === "lvEeSL" && stage(player) === STAGE.BLOOD_HUNT) {
      event.handled = true;
      const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
      if (hunt.suppliesClaimed) {
        event.end = true;
        player.sendMessage("Ivan has already given you the supplies he found.");
        return;
      }
      const inventory = player.getInventory();
      if (typeof inventory.getFreeSlots === "function" && inventory.getFreeSlots() < 4) {
        event.end = true;
        player.sendMessage("Make room for Ivan's four supplies before asking him to hand them over.");
        return;
      }
      const supplies = [ItemIdentifiers.MYSTERIOUS_JERKY, ItemIdentifiers.MYSTERIOUS_JERKY,
        ItemIdentifiers.FOUL_CHUNKY_POTION_3_, ItemIdentifiers.PUTRID_STICKY_POTION_2_];
      const given = [];
      for (const id of supplies) {
        if (inventory.adds(id, 1) === false) {
          for (const added of given) inventory.deleteNumber(added, 1);
          event.end = true;
          player.sendMessage("Make room for Ivan's four supplies before asking him to hand them over.");
          return;
        }
        given.push(id);
      }
      player.setAttribute(HUNT_ATTRIBUTE, { ...hunt, suppliesClaimed: true });
      player.getPacketSender()?.sendVarbit?.(15565, 0);
      publishHelperVarbits(player);
      event.box = { items: [ItemIdentifiers.MYSTERIOUS_JERKY, ItemIdentifiers.FOUL_CHUNKY_POTION_3_] };
      return;
    }
    // The captured stage-90 Veliaf transcripts hand over the quest flail in a
    // message step (both the first conversation and its repeat-before-entry
    // variant). Message steps are dispatched once with kind "message".
    if (event.kind === "message" && ["zPvWqR", "S_PhrW"].includes(event.stepId) &&
      stage(player) === STAGE.WYRDS) {
      event.handled = true;
      const inventory = player.getInventory();
      if (hasItem(player, ItemIdentifiers.HALLOWED_FLAIL)) return;
      if (typeof inventory.getFreeSlots === "function" && inventory.getFreeSlots() < 1) {
        player.sendMessage("Make room in your inventory before taking the Hallowed flail.");
        event.end = true;
        return;
      }
      if (inventory.adds(ItemIdentifiers.HALLOWED_FLAIL, 1) === false) {
        player.sendMessage("Make room in your inventory before taking the Hallowed flail.");
        event.end = true;
        return;
      }
      event.box = { items: [ItemIdentifiers.HALLOWED_FLAIL] };
      return;
    }
    if (event.stepId === "lKvIyH" && stage(player) === STAGE.ESCAPE &&
      !player.getAttribute(HUNT_ATTRIBUTE)?.drawbridgeRepaired) {
      event.handled = true;
      event.end = true;
      player.sendMessage("The group cannot cross until you fit the old cog to the Sangvesti drawbridge.");
      return;
    }
    if (event.stepId === "lKvIyH" && stage(player) === STAGE.BLOOD_HUNT) {
      // Captured P1: fitting the cog lowers the bridge and advances 86 -> 88.
      setBloodHuntNativeStage(player, 88);
    }
    if (event.stepId === "D5qF0g" && stage(player) === STAGE.BLOOD_HUNT) {
      setBloodHuntNativeStage(player, 88);
    }
    if (event.stepId === "sw9z49" && stage(player) === STAGE.BLOOD_HUNT) {
      setBloodHuntNativeStage(player, 90);
      startFirstBloodEncounter(player);
      // A fast click-through can reach the fight while the bridge shot still runs:
      // stop it, or its hold would freeze the player inside the live fight.
      shots.stop(player);
    }
    if (event.stepId === "Ysx_tX" && stage(player) === STAGE.BLOOD_HUNT &&
      !player.getAttribute(HUNT_ATTRIBUTE)?.firstBloodThresholdReached) {
      event.handled = true;
      event.end = true;
      player.sendMessage("Lowerniel is still fighting. Drive him back before the group can escape.");
      return;
    }
    if (event.stepId === "OD8Uux" && stage(player) === STAGE.BLOOD_HUNT) {
      cleanupFirstBloodEncounter({ player });
      setBloodHuntNativeStage(player, 94);
      player.setAttribute(FIRST_BLOOD_DEFEATED_ATTRIBUTE, true);
      player.setAttribute(HUNT_ATTRIBUTE, { ...(player.getAttribute(HUNT_ATTRIBUTE) ?? {}),
        firstBloodDefeated: true, nativeStage: 94 });
      // rsprox 4288 (ticks 19501-19510): the player's "Ivan?" and "Veliaf?" play on, then the flight through the
      // Sotfa Forest starts at the ruined camp (the "Veliaf?" line hook below); its last door starts Lowerniel's ambush.
      shots.playBeat(player, "firstBloodEscape");
      sotfaForest.prepare(player);
      return;
    }
    if (event.stepId === "iPqujl" && stage(player) === STAGE.BLOOD_HUNT) {
      setBloodHuntNativeStage(player, 96);
      // rsprox 4288 (tick 21153): the ambush plays at the forest's far end, not at the camp.
      player.moveTo(new Location(2991, 7828, 0));
    }
    if (event.stepId === "kfvYPl" && stage(player) === STAGE.BLOOD_HUNT) {
      setBloodHuntNativeStage(player, 98);
    }
    if (event.stepId === "0I1l4O" && stage(player) === STAGE.BLOOD_HUNT) {
      player.setAttribute(HUNT_ATTRIBUTE, { ...(player.getAttribute(HUNT_ATTRIBUTE) ?? {}),
        firstBloodFleeDialogueComplete: true, nativeStage: 98 });
      player.setAttribute(PREP_ATTRIBUTE, { ...(player.getAttribute(PREP_ATTRIBUTE) ?? {}), introStarted: true });
      // in_sotfa_forest_instance goes back to 0 as the hideout loads (rsprox 4288, tick 21573).
      player.getPacketSender()?.sendVarbit?.(sotfaForest.IN_FOREST_VARBIT, 0);
      advance(player, STAGE.PREPARATIONS);
      beginPreparationIntro(player);
      event.handled = true;
      event.end = true;
      return;
    }
    if (event.stepId === "P8i6Tl" && stage(player) === STAGE.PREPARATIONS) {
      player.setAttribute(PREP_ATTRIBUTE, { ...(player.getAttribute(PREP_ATTRIBUTE) ?? {}), introInside: true });
      player.moveTo(new Location(3168, 7830, 1));
    }
    if (event.stepId === "ikSyAR" && stage(player) === STAGE.CASTLE) {
      // The arrival state lands with the step, as it always has; the portal-through scene
      // (bmr/RouteScenes) stages the swirl and actors around it and re-syncs at its end.
      player.moveTo(new Location(CASTLE_VAMPYRIUM_ARRIVAL.x, CASTLE_VAMPYRIUM_ARRIVAL.y,
        CASTLE_VAMPYRIUM_ARRIVAL.z));
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.LOBBY);
      syncCastleRoom(player);
      setCastleNativeStage(player, 72);
      syncCastleActors(player);
      publishHelperVarbits(player);
    }
    if (event.stepId === "LTAe0k" && stage(player) === STAGE.CASTLE) {
      const refiner = player.getAttribute(REFINER_ATTRIBUTE) ?? {};
      if (!refiner.destroyed) {
        event.handled = true;
        player.sendMessage("Destroy the blood stockpile before trying to leave Castle Drakan.");
        return;
      }
      const story = castleStory(player);
      player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, stockpileDestroyed: true });
      setCastleNativeStage(player, 80);
    }
    // The question closes first (rsprox 4288, tick 19578): a conversation that ends by itself would shut what it opened.
    if (event.stepId === "huhOGU") {
      event.handled = true;
      player.getPacketSender().sendInterfaceRemoval();
      openVampyriumSupplies(player);
      return;
    }
    if (event.stepId === "5E6Et6") {
      event.handled = true;
      player.getPacketSender().sendInterfaceRemoval();
      api.emitCustomEvent("bank:open-deposit-box", { player });
      return;
    }
    if (event.stepId === "W2h12S" && stage(player) === STAGE.FINAL) {
      event.handled = true;
      if (!openFinalPortal(player)) {
        player.sendMessage("The portal is open, but the passage has not appeared. Speak to Efaritay again.");
        event.end = true;
      }
      return;
    }
    if (event.stepId === "R8kt3U" && stage(player) === STAGE.FINAL &&
      player.getAttribute(FINAL_PORTAL_OPEN_ATTRIBUTE)) {
      event.handled = true;
      player.setAttribute(FINAL_PORTAL_USED_ATTRIBUTE, true);
      setFinalNativeStage(player, 168);
      publishHelperVarbits(player);
      cleanupFinalEfaritay({ player });
      player.moveTo(new Location(FINAL_CASTLE_ARRIVAL.x, FINAL_CASTLE_ARRIVAL.y, FINAL_CASTLE_ARRIVAL.z));
      spawnFinalArrivalActors(player);
      return;
    }
    if (event.stepId === "t7FMNM" && stage(player) === STAGE.FINAL) {
      cleanupFinalCutsceneActors({ player });
    }
    if (event.kind === "message" && event.stepId === "RldbTP" && stage(player) === STAGE.FINAL) {
      event.handled = true;
      const inventory = player.getInventory();
      if (hasItem(player, ItemIdentifiers.HALLOWED_FLAIL)) return;
      if (inventory.getFreeSlots() < 1 || !inventory.adds(ItemIdentifiers.HALLOWED_FLAIL, 1)) {
        player.sendMessage("Make room in your inventory before taking the Hallowed flail from Efaritay.");
        event.end = true;
        return;
      }
      event.box = { items: [ItemIdentifiers.HALLOWED_FLAIL] };
      return;
    }
    if (event.stepId === "RkdJSc" && stage(player) === STAGE.CASTLE) {
      const loc = player.getLocation();
      spawnCastleActor(player, "stockpile-venator", CASTLE_NPC.VENATOR,
        [loc.getX() + 1, loc.getY(), loc.getZ()], true);
    }
    if (event.stepId === "iutH3M" && stage(player) === STAGE.CASTLE) {
      removeCastleActor(player, "stockpile-venator");
      const loc = player.getLocation();
      spawnCastleActor(player, "vanescula-escape", CASTLE_NPC.VANESCULA_CASTLE,
        [loc.getX() + 1, loc.getY(), loc.getZ()]);
    }
    if (event.stepId === "ERoU4N" && stage(player) === STAGE.CASTLE) {
      removeCastleActor(player, "ivan-library");
      removeCastleActor(player, "veliaf-gallery");
      const loc = player.getLocation();
      spawnCastleActor(player, "ivan-escape", CASTLE_NPC.IVAN_ENTRY_HALL,
        [loc.getX() - 1, loc.getY(), loc.getZ()]);
      spawnCastleActor(player, "veliaf-escape", CASTLE_NPC.VELIAF_ENTRY_HALL,
        [loc.getX() + 1, loc.getY(), loc.getZ()]);
    }
    if (event.stepId === "KaZlum" && stage(player) === STAGE.CASTLE) {
      const loc = player.getLocation();
      spawnCastleActor(player, "lowerniel-cutscene", CASTLE_NPC.LOWERNIEL_CUTSCENE_NO_WING,
        [loc.getX() + 2, loc.getY(), loc.getZ()]);
    }
    if (event.stepId === "pvorJI" && stage(player) === STAGE.CASTLE) {
      setCastleNativeStage(player, 82);
    }
    if (event.stepId === "UgyYUc" && stage(player) === STAGE.SLEPE &&
      player.getAttribute(SLEPE_STORY_ATTRIBUTE)?.manorComplete) {
      const inventory = player.getInventory();
      if (inventory.getFreeSlots() <= 0 || !inventory.adds(ItemIdentifiers.SQUIRES_JOURNAL, 1)) {
        event.handled = true;
        player.sendMessage("Make room for the squire's journal before taking it.");
        return;
      }
      event.handled = true;
      event.box = { items: [ItemIdentifiers.SQUIRES_JOURNAL] };
      player.setAttribute(SLEPE_STORY_ATTRIBUTE,
        { ...player.getAttribute(SLEPE_STORY_ATTRIBUTE), journalGiven: true });
      return;
    }
    if (event.stepId === "OW0EIY" && stage(player) === STAGE.SLEPE &&
      player.getAttribute(SLEPE_STORY_ATTRIBUTE)?.booksPlaced) {
      const inventory = player.getInventory();
      if (inventory.getFreeSlots() <= 0 || !inventory.adds(ItemIdentifiers.IVANDIS_WRITINGS, 1)) {
        event.handled = true;
        player.sendMessage("Make room in your inventory for Ivandis' writings.");
        return;
      }
      event.handled = true;
      event.box = { items: [ItemIdentifiers.IVANDIS_WRITINGS] };
      player.setAttribute(SLEPE_STORY_ATTRIBUTE,
        { ...player.getAttribute(SLEPE_STORY_ATTRIBUTE), writingsGiven: true });
      return;
    }
    if (event.kind === "message" && event.stepId === "iMhd0L" && stage(player) === STAGE.SLEPE) {
      const story = slepeStory(player);
      if (story.writingsRead && !story.returnedToMausoleum) {
        player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, returnedToMausoleum: true });
        syncSlepeNativeStage(player);
      }
      return;
    }
    if (event.stepId === "y37Yph" && stage(player) === STAGE.SLEPE &&
      player.getAttribute(SLEPE_STORY_ATTRIBUTE)?.tombRouteStarted) {
      if (!talkMaySetOff(event)) return;
      // The Wiki gives no exact landing tile; this walkable tile is beside the cache blockage.
      player.moveTo(new Location(3507, 9860, 0));
      return;
    }
    if (event.stepId === "fiqzZ7" && !player.getAttribute(HIDEOUT_DEFENSE_COMPLETE)) {
      player.sendMessage("Keep the vyrewatch away from Ivan and let him complete the spell before escaping.");
      return;
    }
    if (event.stepId === "fiqzZ7") {
      resetBloodMoonScene(player);
      // Captured escape landing (P1): hideout, beside Ivan.
      player.moveTo(new Location(HIDEOUT_ESCAPE_LANDING.x, HIDEOUT_ESCAPE_LANDING.y,
        HIDEOUT_ESCAPE_LANDING.z));
    }
    const next = ACTION_STAGE[event.stepId];
    if (event.stepId === "vqg4qO") {
      if (stage(player) !== STAGE.SIEGE || !bridge.finish(player)) return;
      const state = freshHallState();
      player.setAttribute(SIEGE_DEFENCE_ATTRIBUTE, state);
      quest.setStage(player, STAGE.SIEGE);
      stockHallDefender(player);
      hall.enter(player);
      publishHallIntegrity(player, state);
      spawnSiegeAranei(player);
    }
    if (event.stepId === "4RPoGA") {
      if (!preparationReady(player)) {
        player.sendMessage("Before the siege, finish your preparations with Ivan, Veliaf, Vanescula and Sugadinti, and bring the Hallowed flail and blisterwood stakes.");
        return;
      }
      // The bridge incineration scene (bmr/RouteScenes) calls siegeStart at its end,
      // which sets PREP_COMPLETE, advances to the siege and starts the bridge.
    }
    if (event.stepId === "XqVfhB" && !player.getAttribute(THRONE_PUZZLE_ATTRIBUTE)?.keyClaimed) {
      player.sendMessage("Solve the throne-room bust puzzle and take the half moon key before leaving the castle.");
      return;
    }
    if (event.stepId === "XqVfhB" && stage(player) === STAGE.CASTLE &&
      !player.getAttribute(REFINER_ATTRIBUTE)?.destroyed) {
      player.sendMessage("Destroy the blood stockpile before leaving Castle Drakan.");
      return;
    }
    if (event.stepId === "XqVfhB" && stage(player) === STAGE.CASTLE) {
      // The stockpile shot's timed cuts must not outrun this talk: once the group
      // cuts to the ruined village here, stop the shot where it stands (no move
      // back) so a fast reader is not dragged through the castle afterwards.
      shots.stop(player, { moveBack: false });
      cleanupCastleActors({ player });
      player.moveTo(new Location(BLOOD_HUNT_SCENE_ARRIVAL.x, BLOOD_HUNT_SCENE_ARRIVAL.y,
        BLOOD_HUNT_SCENE_ARRIVAL.z));
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, null);
      publishHelperVarbits(player);
    }
    if (next) advance(player, next);
    if (event.stepId === "4G5OZg") { shots.stop(player); startWyrdBattle(player); }
    if (event.stepId === "t7FMNM" && stage(player) === STAGE.FINAL) {
      event.handled = true;
      if (!player.getAttribute(DRAKAN_SUPPLY_ATTRIBUTE) ||
        (!hasItem(player, ItemIdentifiers.HALLOWED_FLAIL) &&
          !player.getEquipment?.()?.contains?.(ItemIdentifiers.HALLOWED_FLAIL))) {
        player.sendMessage("Prepare at the Vampyrium supply chest and bring the Hallowed flail before fighting Lowerniel.");
        event.end = true;
        return;
      }
      setFinalNativeStage(player, 170);
      startDrakanBattle(player);
    }
    if (event.stepId === "BzMe5D") finishDrakanEncounter(player);
    const finalDrakanArea = player.getAttribute(DRAKAN_AREA_ATTRIBUTE);
    const finalDrakanFight = finalDrakanArea && drakanEncounters.get(finalDrakanArea);
    if (event.stepId === "YweyKw" &&
      (player.getAttribute(DRAKAN_ENCOUNTER_COMPLETE) || player.getAttribute(DRAKAN_DEATH_CONFIRMED) ||
        finalDrakanFight?.deathConfirmed)) {
      const inventory = player.getInventory();
      event.handled = true;
      if (!hasItem(player, ItemIdentifiers.SUNSPEAR)) {
        // The ending goes on without room for it (the Wiki's changes, 8 July 2026: "Players who completed the quest with a full
        // inventory can now claim a free sunspear from Efaritay Hallow").
        if (!hasRoom(inventory, ItemIdentifiers.SUNSPEAR)) { player.setAttribute(SUNSPEAR_OWED, true); return; }
        inventory.adds(ItemIdentifiers.SUNSPEAR, 1);
      }
      event.box = { items: [ItemIdentifiers.SUNSPEAR] };
    }
    if (event.stepId === "HNA3XS" &&
      (player.getAttribute(DRAKAN_DEATH_CONFIRMED) || finalDrakanFight?.deathConfirmed)) {
      if (!finishDrakanEncounter(player)) {
        event.handled = true;
        player.sendMessage("The return portal cannot open until Lowerniel's defeat has settled.");
        event.end = true;
        return;
      }
      setFinalNativeStage(player, 174);
      player.moveTo(new Location(FINAL_GRAVEYARD_AFTER_FIGHT.x,
        FINAL_GRAVEYARD_AFTER_FIGHT.y, FINAL_GRAVEYARD_AFTER_FIGHT.z));
      publishHelperVarbits(player);
      spawnFinalCutsceneActors(player);
      // RSProx 4272 t2507: fade into the graveyard with Efaritay and the Wyrd.
      if (sceneReady(player)) {
        Scenes.fade(player, true);
        Scenes.controls(player, true, true);
        Scenes.camera(player, [3715, 3210, 345], [3707, 3211, 65]);
        Scenes.later(player, 2, () => Scenes.fade(player, false));
      }
    }
    if (event.stepId === "NrSBWo" && stage(player) === STAGE.FINAL) {
      transformFinalWyrdForCutscene(player);
    }
    if (event.stepId === "I_SfUV" && stage(player) === STAGE.FINAL) {
      if (sceneReady(player)) {
        Scenes.fade(player, true);
        Scenes.later(player, 1, () => {
          setFinalNativeStage(player, 176);
          player.moveTo(new Location(FINAL_GRAVEYARD_AFTER_FIGHT.x,
            FINAL_GRAVEYARD_AFTER_FIGHT.y, FINAL_GRAVEYARD_AFTER_FIGHT.z));
          cleanupFinalCutsceneActors({ player });
          resetBloodMoonScene(player);
          Scenes.fade(player, false);
        });
      } else {
        setFinalNativeStage(player, 176);
        player.moveTo(new Location(FINAL_GRAVEYARD_AFTER_FIGHT.x,
          FINAL_GRAVEYARD_AFTER_FIGHT.y, FINAL_GRAVEYARD_AFTER_FIGHT.z));
        cleanupFinalCutsceneActors({ player });
      }
    }
    if (event.stepId === "OF-fKO" && stage(player) === STAGE.FENCE_FOUND &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) === 160) {
      setFinalNativeStage(player, 162);
    }
    if (event.stepId === "Xz7d4O") startSiegeDrakanBattle(player);
    if (event.stepId === "zPiZ9c") finishSiegeDrakanBattle(player);
    if (event.stepId === "1Z5SGt" && stage(player) === STAGE.THEATRE) {
      const challenge = player.getAttribute(TOB_CHALLENGE_ATTRIBUTE);
      if (!challenge?.started && !challenge?.completed) {
        player.setAttribute(TOB_CHALLENGE_ATTRIBUTE, { started: true, completed: false });
        api.emitCustomEvent("tob:bmr-start", { player });
      }
    }
    if (event.stepId === "dJZbqF") {
      const area = player.getAttribute(WYRD_AREA_ATTRIBUTE);
      const encounter = area && wyrdEncounters.get(area);
      if (encounter) {
        encounter.finished = true;
        clearWyrdPools(encounter);
        api.removeNpc(encounter.boss);
        area.leave(player, false);
      }
      player.setAttribute(WYRD_AREA_ATTRIBUTE, null);
      player.setAttribute(WYRD_CUTSCENE_ATTRIBUTE, false);
      Scenes.controls(player, false);
      shots.stop(player);
      player.setAttribute(WYRD_DEFEATED_ATTRIBUTE, true);
      advance(player, STAGE.WYRD_DEFEATED);
      player.moveTo(new Location(3562, 3322, 0));
    }
    if (event.stepId === "xt3dPV" && player.getAttribute(WYRD_DEFEATED_ATTRIBUTE)) {
      advance(player, STAGE.FENCE_FOUND);
      player.moveTo(new Location(WYRD_BURGH_RETURN.x, WYRD_BURGH_RETURN.y, WYRD_BURGH_RETURN.z));
    }
    if (event.stepId === "2QgFZA" && player.getAttribute(WYRD_DEFEATED_ATTRIBUTE) &&
      String(event.kind ?? "action") !== "message") {
      // "I'm ready." walks the party out to the Blood Moon gathering (native
      // 152); Efaritay's portal only opens after its fight and conversations.
      beginBloodMoonGathering(player);
    }
    if (event.stepId === "BzMe5D" && stage(player) === STAGE.FINAL
      && player.getAttribute(DRAKAN_ENCOUNTER_COMPLETE)) {
      cleanupFinalCutsceneActors({ player });
      cleanupFinalEfaritay({ player });
      quest.complete(player);
      syncPostQuestEfaritay({ player });
      if (sceneReady(player)) {
        Scenes.fade(player, true);
        Scenes.later(player, 2, () => {
          resetBloodMoonScene(player);
          Scenes.fade(player, false);
        });
      }
    }
  }

  function onBloodMoonTobCompleted(event) {
    const player = event?.player;
    const challenge = player?.getAttribute(TOB_CHALLENGE_ATTRIBUTE);
    if (!player || stage(player) !== STAGE.THEATRE || !challenge?.started || challenge.completed) return;
    player.setAttribute(TOB_CHALLENGE_ATTRIBUTE, { ...challenge, completed: true });
    // Captured order after the last Theatre boss: 138 while Sugadinti and the
    // aranei explain Vanescula's location, 140 once that scene closes, 142 when
    // Veliaf leads the way at the ruins, 144 when the Wyrd fight begins.
    setTheatreNativeStage(player, 138);
    startTranscript(api, player, NpcIdentifiers.SUGADINTI_VITUR_6, PAGE,
      "another-night-at-the-theatre-after-killing-the-nylocas-vasilias");
  }

  function onRefineryCompleted(event) {
    const player = event?.player;
    const story = slepeStory(player);
    if (!player || stage(player) !== STAGE.SLEPE || !story.tombRouteStarted || story.refineryComplete) return;
    player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, refineryComplete: true });
    player.sendMessage("The tunnel through the refinery is clear. Return to the passage into Castle Drakan.");
  }

  function onChoice(event) {
    if (!event?.player) return;
    const player = event.player;
    if (event.option === "I'm ready." && stage(player) === STAGE.THEATRE &&
      Number(player.getAttribute(THEATRE_NATIVE_STAGE_ATTRIBUTE)) >= 136) {
      const challenge = player.getAttribute(TOB_CHALLENGE_ATTRIBUTE);
      if (challenge?.started && !challenge.completed) {
        api.emitCustomEvent("tob:bmr-start", { player });
        return;
      }
    }
    // Either answer opens the tomb; only "Lead the way." goes on to the step (y37Yph) that takes the player there.
    if (["Lead the way.", "I'll make my own way there."].includes(event.option) && stage(player) === STAGE.SLEPE &&
      player.getAttribute(SLEPE_STORY_ATTRIBUTE)?.writingsRead) {
      const story = player.getAttribute(SLEPE_STORY_ATTRIBUTE) ?? {};
      player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...story, tombRouteStarted: true });
      api.emitCustomEvent("bmr:refinery-start", { player });
      return;
    }
    if (event.option === "Yes." && stage(player) === STAGE.NOT_STARTED &&
      event.definition?.getName?.() === "Sarius Guile" && meetsRequirements(player)) {
      advance(player, STAGE.STARTED);
    } else if (event.option === "I'm ready." && stage(player) === STAGE.STARTED &&
      player.getAttribute(HIDEOUT_SHRINE_INSPECTED) && hideoutOutfitWorn(player)) {
      advance(player, STAGE.HIDEOUT);
    } else if (event.option === "I'll get back to it." && stage(player) === STAGE.ESCAPE &&
      atBloodHuntParty(player)) {
      player.setAttribute(HUNT_ATTRIBUTE, { ...(player.getAttribute(HUNT_ATTRIBUTE) ?? {}),
        finalDialogueComplete: true, talkedToVanescula: true });
      quest.setStage(player, STAGE.ESCAPE);
    }
  }

  function atBloodHuntParty(player) {
    const location = player?.getLocation?.();
    const x = location?.getX?.();
    const y = location?.getY?.();
    const z = location?.getZ?.();
    return z === BLOOD_HUNT_PARTY_ARRIVAL.z && Math.abs(x - BLOOD_HUNT_PARTY_ARRIVAL.x) <= 12 &&
      Math.abs(y - BLOOD_HUNT_PARTY_ARRIVAL.y) <= 12;
  }

  function bloodHuntActors(player) {
    let actors = BLOOD_HUNT_ACTORS.get(player);
    if (!actors) {
      actors = new Map();
      BLOOD_HUNT_ACTORS.set(player, actors);
    }
    return actors;
  }

  function syncBloodHuntActors(player) {
    if (!player || ![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player)) || !atBloodHuntParty(player)) return;
    const actors = bloodHuntActors(player);
    for (const [key, id, x, y] of BLOOD_HUNT_PARTY) {
      const existing = actors.get(key);
      if (existing && existing.isDestroyed?.() !== true) continue;
      const npc = api.spawnNpc({ id, x, y, z: BLOOD_HUNT_PARTY_ARRIVAL.z,
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (!npc) continue;
      npc.setScriptedMovement?.(true);
      actors.set(key, npc);
    }
  }

  function inBloodHuntPursuitBounds(player) {
    const location = player?.getLocation?.();
    if (!location) return false;
    const x = location.getX(), y = location.getY();
    return location.getZ() === 0 && x >= 2560 && x <= 2660 && y >= 7780 && y <= 7900;
  }

  function inBloodHuntPartySafeZone(player) {
    const location = player?.getLocation?.();
    if (!location || location.getZ() !== BLOOD_HUNT_PARTY_ARRIVAL.z) return false;
    return BLOOD_HUNT_PARTY.some(([, , x, y]) =>
      Math.max(Math.abs(location.getX() - x), Math.abs(location.getY() - y)) <= 4);
  }

  function cleanupBloodHuntPursuer(player) {
    const actors = player && BLOOD_HUNT_PURSUER_ACTORS.get(player);
    if (!actors) return;
    for (const npc of actors) {
      BLOOD_HUNT_PURSUER_OWNERS.delete(npc);
      bloodHuntPursuitArea?.leave(npc, false);
      api.removeNpc(npc);
    }
    BLOOD_HUNT_PURSUER_ACTORS.delete(player);
  }

  function syncBloodHuntPursuer(player) {
    if (!player) return;
    if (![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player)) || !inBloodHuntPursuitBounds(player)) {
      cleanupBloodHuntPursuer(player);
      return;
    }
    let hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    if (inBloodHuntPartySafeZone(player)) {
      if (hunt.pursuitStarted) {
        hunt = { ...hunt, pursuitStarted: false, pursuitSpawn: null };
        player.setAttribute(HUNT_ATTRIBUTE, hunt);
        player.getPacketSender?.().sendVarbit(15603, 0);
      }
      cleanupBloodHuntPursuer(player);
      return;
    }
    if (!hunt.pursuitStarted) {
      cleanupBloodHuntPursuer(player);
      return;
    }
    let actors = BLOOD_HUNT_PURSUER_ACTORS.get(player);
    if (!actors || !actors[0] || actors[0].isDestroyed?.() === true) {
      actors = [];
      const fromBlacksmith = hunt.pursuitSpawn === "blacksmith";
      Object.assign(api.core.NpcDefinition.forId(BLOOD_HUNT_PURSUER_ID) ?? {}, BLOOD_HUNT_PURSUER_COMBAT);
      const pursuer = api.spawnNpc({ id: BLOOD_HUNT_PURSUER_ID,
        x: fromBlacksmith ? 2594 : 2599, y: fromBlacksmith ? 7808 : 7853, z: 0,
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (pursuer) {
        pursuer.setMovementSteps?.(fromBlacksmith ? 2 : 1);
        pursuer.setScriptedMovement?.(true);
        // He hunts the player all over Sangvesti: the distance at which an NPC gives up and walks home isn't his.
        pursuer.setFlag?.("combat:no-retreat");
        BLOOD_HUNT_PURSUER_OWNERS.set(pursuer, player);
        bloodHuntPursuitArea?.enter(pursuer);
        actors.push(pursuer);
      }
      if (!fromBlacksmith) {
        const headbar = api.spawnNpc({ id: BLOOD_HUNT_CRANK_HEADBAR_ID, x: 2588, y: 7855, z: 0,
          wanderRadius: 0, owner: player, ownerOnly: true });
        if (headbar) {
          headbar.setScriptedMovement?.(true);
          headbar.setMaxHitpoints?.(60);
          bloodHuntPursuitArea?.enter(headbar);
          actors.push(headbar);
        }
      }
      BLOOD_HUNT_PURSUER_ACTORS.set(player, actors);
    }
    const [pursuer, headbar] = actors;
    const progress = hunt.bankCrankStarted ? hunt.bankCrankTurns : hunt.crankTurns;
    if (headbar && !headbar.isDestroyed?.()) {
      headbar.setHitpoints?.(Math.max(6, Math.min(60, (Number(progress) || 1) * 6)));
    }
    if (pursuer && !pursuer.isDestroyed?.()) {
      const from = pursuer.getLocation?.(), to = player.getLocation?.();
      const combat = pursuer.getCombat?.();
      const target = combat?.getTarget?.();
      if (target === player) {
        pursuer.setScriptedMovement?.(false);
      } else if (from && to && from.getZ() === to.getZ() && from.getDistance(to) > 1) {
        pursuer.setScriptedMovement?.(true);
        api.core.PathFinder.calculateWalkRoute(pursuer, to.getX(), to.getY());
      } else if (from && to && from.getZ() === to.getZ()) {
        // The captured chase becomes a normal attack when Drakan catches the player.
        // Scripted movement disables NPC combat, so hand movement back to Combat here.
        pursuer.setScriptedMovement?.(false);
        if (target !== player) combat?.attack?.(player);
      }
    }
  }

  function handleBloodHuntPursuerDeath({ npc }) {
    const owner = npc && BLOOD_HUNT_PURSUER_OWNERS.get(npc);
    if (!owner) return;
    BLOOD_HUNT_PURSUER_OWNERS.delete(npc);
    bloodHuntPursuitArea?.leave(npc, false);
    const actors = BLOOD_HUNT_PURSUER_ACTORS.get(owner) ?? [];
    for (const actor of actors) {
      if (actor === npc) continue;
      BLOOD_HUNT_PURSUER_OWNERS.delete(actor);
      bloodHuntPursuitArea?.leave(actor, false);
      api.removeNpc(actor);
    }
    BLOOD_HUNT_PURSUER_ACTORS.delete(owner);
  }

  class BloodHuntPursuitArea extends api.core.Area {
    constructor() { super([new Boundary(2560, 2660, 7780, 7900, 0)]); }
    getName() { return "Blood Moon Sangvesti Pursuit"; }
    process(member) {
      if (member?.isPlayer?.()) {
        const player = member.getAsPlayer();
        syncBloodHuntActors(player);
        syncBloodHuntPursuer(player);
      }
    }
    postLeave(member) {
      if (member?.isPlayer?.()) cleanupBloodHuntPursuer(member.getAsPlayer());
    }
    canAttack(attacker, target) {
      const targetOwner = target && BLOOD_HUNT_PURSUER_OWNERS.get(target);
      const attackerOwner = attacker && BLOOD_HUNT_PURSUER_OWNERS.get(attacker);
      if (!targetOwner && !attackerOwner) return null;
      const player = attacker.getAsPlayer?.() ?? attacker;
      const victim = target.getAsPlayer?.() ?? target;
      const ownerIsSafe = (owner) => inBloodHuntPartySafeZone(owner);
      if (targetOwner) return player === targetOwner && !ownerIsSafe(targetOwner) &&
        [STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(targetOwner));
      return victim === attackerOwner && !ownerIsSafe(attackerOwner) &&
        [STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(attackerOwner));
    }
  }

  function cleanupBloodHuntActors({ player }) {
    const actors = player && BLOOD_HUNT_ACTORS.get(player);
    for (const npc of actors?.values?.() ?? []) api.removeNpc(npc);
    if (player) BLOOD_HUNT_ACTORS.delete(player);
    cleanupBloodHuntPursuer(player);
  }

  function recoverBloodHuntLanding({ player }) {
    if (!player || stage(player) !== STAGE.ESCAPE ||
      !castleStory(player).stockpileDestroyed ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.STOCKPILE_STORAGE) return;
    const location = player.getLocation?.();
    if (!location || location.getX() < 2528 || location.getX() > 2542 ||
      location.getY() < 7376 || location.getY() > 7394 || location.getZ() !== 0) return;
    // Earlier builds saved after the cutscene advanced the chapter but before its
    // captured teleport reached the Sangvesti party. Repair only that stale room save.
    player.moveTo(new Location(BLOOD_HUNT_PARTY_ARRIVAL.x, BLOOD_HUNT_PARTY_ARRIVAL.y,
      BLOOD_HUNT_PARTY_ARRIVAL.z));
    player.setAttribute(CASTLE_ROOM_ATTRIBUTE, null);
    syncBloodHuntActors(player);
  }

  function syncBloodHuntPartyOnLogin({ player }) {
    if (player) syncBloodHuntActors(player);
  }

  function syncBloodHuntPartyOnStageChange(event) {
    if (event?.key === "the_blood_moon_rises" && event.player) syncBloodHuntActors(event.player);
  }

  function startHideoutDeparture(player) {
    if (stage(player) !== STAGE.HIDEOUT) return false;
    if (!hideoutOutfitWorn(player)) {
      player.sendMessage("Wear the vyre noble outfit before leaving for Castle Drakan.");
      return false;
    }
    // The courtyard speech and fight, as rsprox 4288 plays them (bmr/HideoutDefense). A retry starts at 10 again.
    if (!hideoutDefense.depart(player)) return false;
    player.setAttribute(HIDEOUT_CUTSCENE_STARTED, false);
    player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.HIDEOUT, player));
    return true;
  }

  // Line steps have no stable id in the transcript export, so scope them to
  // this quest page, the exact variant, the raw (unformatted) text and speaker.
  // request.text is the wiki source with placeholders such as "[player name]".
  function isQuestLine(request, variant, text, speaker = undefined) {
    if (!request?.pages?.some(page => page.page === PAGE && page.variants?.includes(variant))) return false;
    if (request.text !== text) return false;
    return speaker === undefined || request.step?.speaker === speaker;
  }

  function onBloodMoonDialogueLine(request) {
    const player = request?.player;
    if (!player) return;
    // Captured camera shots for these dialogue beats (bmr/Shots.TheBloodMoonRises): each
    // opens on the scene's first line, as the capture's cutscene_status does.
    if (isQuestLine(request, "the-truth-hurtz-talking-to-roy",
      "Good day, [sir/madam]. Could I interest you in one of our finest Bloody Bracers? It's a local speciality.", "Roy")) {
      shots.playBeat(player, "royPub");
    } else if (isQuestLine(request, "escape-from-castle-drakan-destroying-the-blood-stockpile",
      "This must be it.", "Ivan Strom")) {
      shots.playBeat(player, "stockpile");
    } else if (isQuestLine(request, "blood-hunt-crossing-the-bridge",
      "We shouldn't waste any more time here.", "Vanescula Drakan")) {
      shots.playBeat(player, "bridge");
    } else if (isQuestLine(request, "drakan-s-siege-fighting-lowerniel-upon-lowerniel-reaching-58-hp",
      "The portal is ready, my lady! You must fall back!", "Aranei")) {
      shots.playBeat(player, "portalReady");
    } else if (stage(player) === STAGE.THEATRE &&
      isQuestLine(request, "another-night-at-the-theatre-talking-to-veliaf-and-sugadinti-in-burgh-de-rott",
        "The situation here in Hallowvale is... delicate, my child. To avoid attention, I would suggest we travel to Ver Sinhaza separately.", "Sugadinti Vitur")) {
      shots.playBeat(player, "theatrePlan");
    } else if (isQuestLine(request, "another-night-at-the-theatre-after-killing-the-nylocas-vasilias",
      "Excellent work, my child. I'm pleased to confirm that after some initial... disagreements, we have managed to agree to arrangements that I think will suit all parties nicely.", "Sugadinti Vitur")) {
      shots.playBeat(player, "excellentWork");
    } else if (isQuestLine(request, "fighting-wyrds-talking-to-veliaf-outside-the-ruins",
      "[player name]. You made it.", "Veliaf Hurtz")) {
      shots.playBeat(player, "labReveal");
    } else if (isQuestLine(request, "fighting-wyrds-inspecting-the-broken-fence",
      "Is it... true?", "Razvan")) {
      shots.playBeat(player, "razvan");
    } else if (isQuestLine(request, "night-of-the-blood-moon",
      "No matter, Sugadinti. I do not require her to be able to kill you.", "Lowerniel Drakan")) {
      shots.playBeat(player, "gatheringArc");
    } else if (stage(player) === STAGE.FINAL &&
      isQuestLine(request, "night-of-the-blood-moon-talking-to-efaritay",
        "You... Are you sure?", "Efaritay Hallow")) {
      shots.playBeat(player, "efaritaySure");
    }
    if (stage(player) === STAGE.STARTED) {
      if (!player.getAttribute(START_DIALOGUE_COMPLETE) &&
        isQuestLine(request, "starting-out", "Good luck, [player name].", "Sarius Guile")) {
        player.setAttribute(START_DIALOGUE_COMPLETE, true);
        player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.STARTED, player));
      } else if (player.getAttribute(HIDEOUT_SHRINE_INSPECTED) &&
        isQuestLine(request, "starting-out-inspecting-the-shrine", "[player name].", "Ivan Strom")) {
        player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.STARTED, player));
      } else if (player.getAttribute(HIDEOUT_SHRINE_INSPECTED) &&
        isQuestLine(request, "starting-out-inspecting-the-shrine", "Alright... Just give me a moment to get a few things together...", "Ivan Strom")) {
        // Continued (4288 tick 365, the line shown at 364).
        request.after = () => {
          player.setAttribute(HIDEOUT_IVAN_PACKED, true);
          player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.STARTED, player));
          syncHideoutIvan({ player });
        };
      }
    }
    // Ivan mentioning his spare pickaxe sets myq6_ivan_mentioned_pickaxe (15486) on the line's tick,
    // just before the line shows (p1 tick 2013), and records the mention in the refinery progress so
    // the login publisher sends the same value instead of deriving it from the phase (which the
    // bring-your-own-pickaxe route also reaches, without this line).
    if (isQuestLine(request, "the-truth-hurtz-investigating-the-blockage",
      "Good job I brought one then! Just come grab it if you need it.", "Ivan Strom")) {
      const beforeLine = request.before;
      request.before = () => {
        beforeLine?.();
        player.setAttribute("the-blood-moon-rises:refinery-progress",
          { ...(player.getAttribute("the-blood-moon-rises:refinery-progress") ?? {}), mentionedPickaxe: true });
        player.getPacketSender().sendVarbit(IVAN_MENTIONED_PICKAXE_VARBIT, 1);
      };
    }
    if (stage(player) === STAGE.BLOOD_HUNT && sotfaForest.state(player)?.pending &&
      isQuestLine(request, "blood-hunt-after-dealing-enough-damage-to-lowerniel", "Veliaf?")) {
      // Continued at 4288 tick 19505-19506; the camp loads at 19508-19510.
      request.after = () => sotfaForest.begin(player);
      return;
    }
    if (stage(player) === STAGE.RETURNED &&
      isQuestLine(request, "starting-out-back-at-the-hideout", "What is it?")) {
      advance(player, STAGE.SLEPE);
      return;
    }
    if (stage(player) === STAGE.FENCE_FOUND &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) === 152 &&
      isQuestLine(request, "night-of-the-blood-moon", "I suppose we're about to find out...", "Sugadinti Vitur")) {
      // Release the held gathering camera controls before the fight itself.
      request.after = () => {
        Scenes.controls(player, false);
        shots.stop(player);
        startGatheringDrakanFight(player);
      };
      return;
    }
    if (stage(player) === STAGE.FENCE_FOUND &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) === 152 &&
      isQuestLine(request, "fighting-wyrds-inspecting-the-broken-fence", "Myreque prevail.")) {
      request.after = () => startGatheringScene(player);
      return;
    }
    if (stage(player) === STAGE.FENCE_FOUND &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) === 156 &&
      isQuestLine(request, "night-of-the-blood-moon-upon-lowerniel-reaching-30-hp",
        "I promise you, we will discuss this matter properly, but first, the crowd needs to be placated. I must address them. Please, wait for me inside the castle...",
        "Sugadinti Vitur")) {
      // The conversation ends here; only now does the captured script move the
      // group to the castle and leave Ivan waiting inside.
      request.after = () => finishGatheringThresholdConversation(player);
      return;
    }
    if (stage(player) === STAGE.FENCE_FOUND &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) === 158 &&
      isQuestLine(request, "night-of-the-blood-moon-talking-to-ivan",
        "My children, I'm sorry for rushing you inside. Time was of the essence in gaining control of the vampyres. However, I have promising news. It seems that for now at least, most are willing to accept me as their ruler.",
        "Sugadinti Vitur")) {
      setFinalNativeStage(player, 160);
      syncGatheringCastleActors(player);
    }
    if (stage(player) === STAGE.FENCE_FOUND &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) >= 160 &&
      isQuestLine(request, "night-of-the-blood-moon-talking-to-ivan",
        "Thank you, and good luck, my child.", "Sugadinti Vitur")) {
      cleanupGatheringDrakan(player);
      cleanupGatheringCastleActors({ player });
      resetBloodMoonScene(player);
      player.setAttribute(BLOOD_MOON_SCENE_ATTRIBUTE, null);
      setFinalNativeStage(player, 164);
      advance(player, STAGE.FINAL);
      syncFinalEfaritay(player);
      player.moveTo(new Location(FINAL_EFARITAY_GRAVEYARD_TILE.x, FINAL_EFARITAY_GRAVEYARD_TILE.y, FINAL_EFARITAY_GRAVEYARD_TILE.z));
    }
    if (stage(player) === STAGE.THEATRE &&
      isQuestLine(request, "another-night-at-the-theatre-after-killing-the-nylocas-vasilias",
        "Go quick, my child. I wish you good luck.", "Sugadinti Vitur")) {
      setTheatreNativeStage(player, 140);
    }
    if (stage(player) === STAGE.WYRDS && request.step?.speaker === "Wyrd"
      && request.text === "Then stay... Stay and die!") {
      request.after = () => activateWyrdEncounter(player);
    }
    if (stage(player) === STAGE.THEATRE && request.text === "We'd better get over there then." &&
      request.step?.speaker === "Ivan Strom") {
      request.after = () => {
        if (stage(player) !== STAGE.THEATRE ||
          (Number(player.getAttribute(THEATRE_NATIVE_STAGE_ATTRIBUTE)) || 0) < 126) return;
        if (!maySetOff(player, placeOf(request))) return;
        player.moveTo(new Location(3491, 9628, 0));
        setTheatreNativeStage(player, 128);
      };
      return;
    }
    const theatreMilestone = stage(player) === STAGE.THEATRE && ({
      "The situation here in Hallowvale is... delicate, my child. To avoid attention, I would suggest we travel to Ver Sinhaza separately.": 132,
      "Alright. I can do that.": 134,
      "Then let us begin, my child.": 136,
    })[request.text];
    if (theatreMilestone) {
      request.after = () => {
        if (stage(player) === STAGE.THEATRE) setTheatreNativeStage(player, theatreMilestone);
      };
    }
    if (stage(player) === STAGE.PREPARATIONS) {
      const prepProgress = [
        ["I hope so too. We're going to need all the", "stakesConversationComplete"],
        ["Well, if you want to try getting something out of her, be my guest.", "veliafFirstTalkComplete"],
        ["Now, as fun as all this has been, my brother will almost certainly be upon you and your new friends soon.", "vanesculaTalkComplete"],
        ["Best you go and get ready, [player name]. Won't be long until Drakan is here.", "veliafFollowupComplete"],
        ["I will see that it is. Now, my disciples are gathering on the bridge outside.", "sugadintiReady"],
      ].find(([text]) => request.text === text || request.text?.startsWith(text));
      if (prepProgress) {
        request.after = () => {
          if (stage(player) !== STAGE.PREPARATIONS) return;
          const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
          const updated = { ...prep, [prepProgress[1]]: true };
          if (prepProgress[1] === "stakesConversationComplete" && prep.stakes) {
            updated.ivanStakesComplete = true;
          }
          player.setAttribute(PREP_ATTRIBUTE, updated);
          publishHelperVarbits(player);
        };
        return;
      }
    }
    if (stage(player) === STAGE.PREPARATIONS && !(player.getAttribute(PREP_ATTRIBUTE) ?? {}).ivanSareiIntroComplete &&
      ((request.step?.player && request.text === "I'll get to it.") ||
        (request.step?.speaker === "Sarei" &&
          request.text?.startsWith("As for what those plans are, as I say, you'll need to ask Father Sugadinti")))) {
      request.after = () => {
        if (stage(player) === STAGE.PREPARATIONS) {
          player.setAttribute(PREP_ATTRIBUTE, { ...(player.getAttribute(PREP_ATTRIBUTE) ?? {}), ivanSareiIntroComplete: true });
        }
      };
      return;
    }
    if (stage(player) === STAGE.PREPARATIONS && request.step?.speaker === "Efaritay Hallow" &&
      request.text?.endsWith("Now, let us get to work.")) {
      request.after = () => {
        if (stage(player) !== STAGE.PREPARATIONS) return;
        player.setAttribute(PREP_ATTRIBUTE, { ...(player.getAttribute(PREP_ATTRIBUTE) ?? {}), introComplete: true });
        player.getPacketSender()?.sendVarbit?.(15464, 100);
      };
      return;
    }
    if (stage(player) === STAGE.PREPARATIONS && request.step?.player &&
      request.text === "Alright, I'll get to it.") {
      request.after = () => {
        const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
        if (stage(player) !== STAGE.PREPARATIONS || !prep.introComplete || prep.gatherStarted) return;
        player.setAttribute(PREP_ATTRIBUTE, { ...prep, gatherStarted: true });
        quest.setStage(player, STAGE.PREPARATIONS);
      };
      return;
    }
    if (stage(player) === STAGE.PREPARATIONS && request.step?.player && request.text === "Never.") {
      request.after = () => {
        const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
        if (stage(player) !== STAGE.PREPARATIONS || !prep.stewFed || prep.safalaanAnswered) return;
        player.setAttribute(PREP_ATTRIBUTE, { ...prep, safalaanAnswered: true });
        quest.setStage(player, STAGE.PREPARATIONS);
      };
      return;
    }
    if (stage(player) === STAGE.PREPARATIONS && request.step?.speaker === "Efaritay Hallow" &&
      request.text?.startsWith("Let me know if you need a hand with anything")) {
      request.after = () => {
        const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
        if (stage(player) !== STAGE.PREPARATIONS || !prep.safalaanAnswered || prep.preparationsDiscussed) return;
        player.setAttribute(PREP_ATTRIBUTE, { ...prep, preparationsDiscussed: true });
        quest.setStage(player, STAGE.PREPARATIONS);
      };
      return;
    }
    if ([STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player)) && request.step?.player &&
      request.text === "We don't have time for this. Whatever we do next, we can't stay here. Let's get across that bridge." &&
      !player.getAttribute(HUNT_ATTRIBUTE)?.drawbridgeRepaired) {
      // This conversation only reports that the cog was found (captured varbit
      // 15485). Fitting it to the mechanism at 2633,7831 is the mandatory next
      // interaction; do not repair or consume it during the dialogue.
      request.after = () => {
        const state = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
        if (state.cogFound || state.drawbridgeRepaired) return;
        if (!player.getInventory().contains(HUNT_ITEMS.oldCog)) {
          player.sendMessage("The drawbridge still needs the old cog from the Jovkai smithy.");
          return;
        }
        player.setAttribute(HUNT_ATTRIBUTE, { ...state, cogFound: true });
        player.getPacketSender().sendVarbit(HUNT_FOUND_COG_VARBIT, 1);
      };
      return;
    }
    if (stage(player) === STAGE.ESCAPE && request.step?.player &&
      request.text === "Then I'll just have to avoid him." && castleStory(player).stockpileDestroyed) {
      request.after = () => {
        if (stage(player) !== STAGE.ESCAPE || !castleStory(player).stockpileDestroyed) return;
        player.setAttribute(HUNT_ATTRIBUTE, { ...(player.getAttribute(HUNT_ATTRIBUTE) ?? {}),
          finalDialogueComplete: true });
        quest.setStage(player, STAGE.ESCAPE);
        player.moveTo(new Location(BLOOD_HUNT_PARTY_ARRIVAL.x, BLOOD_HUNT_PARTY_ARRIVAL.y,
          BLOOD_HUNT_PARTY_ARRIVAL.z));
        player.setAttribute(CASTLE_ROOM_ATTRIBUTE, null);
        syncBloodHuntActors(player);
      };
      return;
    }
    if (stage(player) === STAGE.CASTLE &&
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) === CASTLE_ROOM.IVAN_ROOM &&
      request.step?.player && request.text === "Let's go." &&
      !castleStory(player).talkedToIvan && castleStory(player).defeated.includes("library-venator")) {
      request.after = () => {
        const story = castleStory(player);
        if (stage(player) !== STAGE.CASTLE ||
          Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.IVAN_ROOM ||
          story.talkedToIvan || !story.defeated.includes("library-venator")) return;
        player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, talkedToIvan: true });
        setCastleNativeStage(player, 78);
        removeCastleActor(player, "ivan-library");
        syncCastleActors(player);
      };
      return;
    }
    if (stage(player) === STAGE.CASTLE && request.step?.speaker === "Veliaf Hurtz" &&
      request.text === "Hmm... Best we keep progressing on then." && !castleStory(player).talkedToVeliaf) {
      request.after = () => {
        const story = castleStory(player);
        if (story.talkedToVeliaf || stage(player) !== STAGE.CASTLE) return;
        player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, talkedToVeliaf: true });
        setCastleNativeStage(player, 74);
        syncCastleActors(player);
      };
      return;
    }
    if (stage(player) !== STAGE.HIDEOUT) return;
    if (request.step?.speaker === "Ivan Strom" && request.text === "Alright... To Darkmeyer then.") {
      request.after = () => startHideoutDeparture(player);
      return;
    }
    if (!request.pages?.some((page) => page.page === PAGE && page.variants?.includes("starting-out-lowerniel-s-speech"))) return;
    hideoutDefense.speechLine(player, request.step?.speaker, request.text);
    if (request.step?.speaker === "Lowerniel Drakan" &&
      request.text === "As a starting point, you may wish to deal with the two humans that stand among you, unless of course you've all become so weak that you can't even do that anymore...") {
      // Continued (4288 tick 755): the crowd turns, the screen fades and the fight begins.
      request.after = () => hideoutDefense.speechEnded(player);
    }
  }

  function onSlepeDialogueLine(request) {
    const player = request?.player;
    if (!player || stage(player) !== STAGE.SLEPE) return;
    if (isQuestLine(request, "the-truth-hurtz-upon-killing-the-monks-of-zamorak",
      "Nice job, [player name]. Let's check upstairs.", "Ivan Strom")) {
      request.after = () => {
        if (paterdomusBattles.get(player)?.outroPending) cleanupPaterdomusBattle(player);
      };
      return;
    }
    if (request.step?.player && request.text === "Sounds like a plan! Let's do it!") {
      request.after = () => player.setAttribute(SLEPE_STORY_ATTRIBUTE,
        { ...slepeStory(player), monksRequested: true });
      return;
    }
    if (request.step?.speaker === "Ivan Strom" && request.text === "And you. So where do we start?") {
      request.after = () => player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...slepeStory(player), ivanMet: true });
      return;
    }
    if (request.step?.speaker === "Ivan Strom" && request.text === "Sounds good.") {
      request.after = () => player.setAttribute(SLEPE_STORY_ATTRIBUTE,
        { ...slepeStory(player), upstairsTalked: true });
      return;
    }
    if (request.step?.speaker === "Ivan Strom" &&
      ["In that case, lead on.", "I'm right behind you.", "The truth is that I don't think I'll know until we do, so we may as well get to it."].includes(request.text)) {
      request.after = () => {
        player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...(player.getAttribute(SLEPE_STORY_ATTRIBUTE) ?? {}), ivanFollowing: true });
        syncSlepeIvan({ player });
      };
    } else if (request.step?.speaker === "Ivan Strom" && request.text.startsWith("Alright, I'll meet you back outside the church.")) {
      request.after = () => {
        player.setAttribute(SLEPE_STORY_ATTRIBUTE, { ...slepeStory(player), ivanFollowing: false });
        removeSlepeIvan(player);
        syncSlepeIvan({ player });
      };
    } else if (request.step?.speaker === "Roy" &&
      request.text === "That, I do not. However, I did hear that there was some commotion up at Crombwick Manor soon afterwards.") {
      request.after = () => player.setAttribute(SLEPE_STORY_ATTRIBUTE,
        { ...(player.getAttribute(SLEPE_STORY_ATTRIBUTE) ?? {}), royClue: true });
    } else if (request.text?.includes("Now, I'd better get to Paterdomus.") &&
      (request.step?.player || request.step?.speaker === "Veliaf Hurtz")) {
      return;
    }
  }

  function resumeHideoutEscape({ player }) {
    if (!player || stage(player) !== STAGE.HIDEOUT || !player.getAttribute(HIDEOUT_DEFENSE_COMPLETE)) return;
    if (player.getDialogueManager?.()?.getCurrent?.()) return;
    startTranscript(api, player, NpcIdentifiers.IVAN_STROM_13, PAGE, "starting-out-escaping-the-vampyres");
  }

  function claimNightLamps(player) {
    const request = { player, handled: false };
    api.emitCustomEvent("night-at-the-theatre:claim-lamps", request);
    if (!request.handled) player.sendMessage("There are no unused Hallowed lamps to reclaim.");
  }

  /**
   * Talking to Ivan again after the shrine: live greets ("[player name]." / "Hey, Ivan.") and reopens the shrine
   * talk's menu, its first option now asked as "Are you ready to go to Darkmeyer?" (rsprox 4288 ticks 471-474).
   */
  function ivanAfterShrine(steps) {
    const menu = steps.find((step) => step?.type === "choice");
    const greeting = steps.find((step) => step?.type === "line" && step.text === "[player name].");
    if (!menu || !greeting) return null;
    const options = menu.options.map((option, index) => index === 0
      ? { ...option, text: "Are you ready to go to Darkmeyer?" } : option);
    return [greeting, { player: "Hey, Ivan." }, { ...menu, options }];
  }

  /**
   * The Sunspear a full inventory left behind. I found no words for it on the Wiki, rsprox.net or rsprox.com: these are
   * the tome of experience's, ours for the spear.
   */
  function claimSunspear(event) {
    const { player } = event;
    if (!player.getAttribute(SUNSPEAR_OWED)) return false;
    if (!hasRoom(player.getInventory(), ItemIdentifiers.SUNSPEAR)) {
      player.sendMessage("You need an empty inventory slot to take the Sunspear from Efaritay.");
      return false;
    }
    player.setAttribute(SUNSPEAR_OWED, null);
    player.getInventory().adds(ItemIdentifiers.SUNSPEAR, 1);
    event.handled = true;
    return startTranscript(api, player, event.npcId, TOME_RECLAIM_PAGE, TOME_RECLAIM_VARIANT, () => [
      { npc: "I have the Sunspear here for you, [player name]. Use it well." }, { player: "Thank you." }]);
  }

  function talkQuestNpc(event) {
    const player = event?.player;
    if (!player) return false;
    const npcName = String(event.definition?.getName?.() ?? "").toLowerCase();
    if (stage(player) === STAGE.CASTLE) {
      const started = talkCastleNpc(event, npcName);
      if (started) return true;
    }
    // Night at the Theatre owns this same Stranger until its story is complete.
    // Once Night is done, preserve its lamp reclaim service while Blood Moon is active.
    if (npcName === "mysterious stranger") {
      if (!hasQuest(player, "a_night_at_the_theatre")) return false;
      api.sendMultiChatboxPrompt(player, "What would you like to do?",
        "Claim unused Hallowed lamps", () => claimNightLamps(player),
        "I'm off", () => {});
      event.handled = true;
      return true;
    }
    if (quest.isComplete(player)) return npcName === "efaritay hallow" && claimSunspear(event);
    if (stage(player) === STAGE.RETURNED && npcName === "ivan strom") {
      event.handled = true;
      return startTranscript(api, player, event.npcId, PAGE, "starting-out-back-at-the-hideout");
    }
    if (stage(player) === STAGE.STARTED && npcName === "ivan strom" && player.getAttribute(HIDEOUT_SHRINE_INSPECTED)) {
      event.handled = true;
      return startTranscript(api, player, event.npcId, PAGE, "starting-out-inspecting-the-shrine", ivanAfterShrine);
    }
    if (stage(player) === STAGE.HIDEOUT && npcName === "ivan strom") {
      event.handled = true;
      api.sendMultiChatboxPrompt(player, "Are you ready to go to Darkmeyer?",
        "I'm ready.", () => startHideoutDeparture(player),
        "I need more time to prepare.", () => {});
      return true;
    }
    if (stage(player) === STAGE.FINAL && npcName === "efaritay hallow") {
      event.handled = true;
      const variant = player.getAttribute(FINAL_PORTAL_USED_ATTRIBUTE)
        ? "night-of-the-blood-moon-entering-the-portal-talking-to-efaritay-again"
        : "night-of-the-blood-moon-talking-to-efaritay";
      return startTranscript(api, player, event.npcId, PAGE, variant);
    }
    if (stage(player) === STAGE.FENCE_FOUND && talkGatheringParty(event, npcName)) {
      event.handled = true;
      return true;
    }
    if (stage(player) === STAGE.FENCE_FOUND &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) >= 158 && npcName === "ivan strom") {
      event.handled = true;
      setFinalNativeStage(player, 158);
      return startTranscript(api, player, event.npcId, PAGE, "night-of-the-blood-moon-talking-to-ivan");
    }
    if (stage(player) === STAGE.FENCE_FOUND &&
      Number(player.getAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE)) >= 160 && npcName === "sugadinti vitur") {
      event.handled = true;
      return startTranscript(api, player, event.npcId, PAGE, "night-of-the-blood-moon-talking-to-ivan");
    }
    if (stage(player) === STAGE.WYRDS && npcName === "ivan strom") {
      event.handled = true;
      return startTranscript(api, player, event.npcId, PAGE,
        "fighting-wyrds-talking-to-veliaf-outside-the-ruins-talking-to-ivan-strom-outside-after-entering-the-ruins");
    }
    if (stage(player) === STAGE.THEATRE) {
      const native = Number(player.getAttribute(THEATRE_NATIVE_STAGE_ATTRIBUTE)) || 124;
      if (native < 128 && npcName === "ivan strom") {
        event.handled = true;
        return startTranscript(api, player, event.npcId, PAGE, "another-night-at-the-theatre");
      }
      if (native >= 128 && native < 132 && ["veliaf hurtz", "sugadinti vitur"].includes(npcName)) {
        event.handled = true;
        return startTranscript(api, player, event.npcId, PAGE,
          "another-night-at-the-theatre-talking-to-veliaf-and-sugadinti-in-burgh-de-rott");
      }
      if (native >= 130 && native <= 136 && npcName === "sugadinti vitur" &&
        !player.getAttribute(TOB_CHALLENGE_ATTRIBUTE)?.started) {
        event.handled = true;
        return startTranscript(api, player, event.npcId, PAGE,
          "another-night-at-the-theatre-talking-to-sugadinti-outside-the-theatre");
      }
      if (native >= 140 && ["veliaf hurtz", "ivan strom"].includes(npcName)) {
        event.handled = true;
        setTheatreNativeStage(player, 142);
        return startTranscript(api, player, event.npcId, PAGE,
          "fighting-wyrds-talking-to-veliaf-outside-the-ruins");
      }
      if (native >= 136 && native <= 138 && npcName === "sugadinti vitur" &&
        player.getAttribute(TOB_CHALLENGE_ATTRIBUTE)?.started &&
        !player.getAttribute(TOB_CHALLENGE_ATTRIBUTE)?.completed) {
        event.handled = true;
        return startTranscript(api, player, event.npcId, PAGE,
          "another-night-at-the-theatre-talking-to-sugadinti-outside-the-theatre-talking-to-sugadinti-outside-the-theatre-after-leaving");
      }
    }
    // The Sins of the Father reclaim dialogue also belongs to Ivan in this
    // hideout. SLEPE's later story variant is only relevant at its own scene;
    // let the completed Sins transcript win here instead of hijacking Talk-to.
    if (stage(player) === STAGE.SLEPE && npcName === "ivan strom" &&
      isAtSinsMedallionHideout(event)) {
      // Before they meet in Slepe he says he is on his way (rsprox 4288 tick 1156).
      if (derivedSlepeNativeStage(slepeStory(player)) === 16) {
        event.handled = true;
        return startTranscript(api, player, event.npcId, PAGE, "starting-out-talking-to-ivan-in-the-hideout-again");
      }
      return false;
    }
    if (stage(player) === STAGE.PREPARATIONS && npcName === "efaritay hallow" &&
      (player.getAttribute(PREP_ATTRIBUTE) ?? {}).preparationsDiscussed &&
      !hasItem(player, PREP.blisterwoodFlail) && !hasItem(player, PREP.flail) &&
      !player.getEquipment?.()?.contains?.(PREP.blisterwoodFlail) &&
      !player.getEquipment?.()?.contains?.(PREP.flail)) {
      const started = startTranscript(api, player, event.npcId, "Efaritay Hallow", "standard-dialogue");
      if (started) event.handled = true;
      return started;
    }
    if (stage(player) === STAGE.PREPARATIONS && ["ivan strom", "sarei"].includes(npcName)) {
      event.handled = true;
      const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
      const variant = prep.ivanSareiIntroComplete
        ? "hallowed-preparations-talking-to-ivan-and-sarei-talking-to-them-again"
        : "hallowed-preparations-talking-to-ivan-and-sarei";
      return startTranscript(api, player, event.npcId, PAGE, variant);
    }
    if (stage(player) === STAGE.PREPARATIONS && ["veliaf hurtz", "vanescula drakan", "sugadinti vitur"].includes(npcName)) {
      const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
      const hasFlail = hasItem(player, PREP.flail) || player.getEquipment?.()?.contains?.(PREP.flail);
      const hasStakes = hasItem(player, PREP.stakes);
      event.handled = true;
      if (npcName === "sugadinti vitur") {
        const variant = preparationStoryReady(player)
          ? "hallowed-preparations-talking-to-sugadinti-after-finishing-preparations"
          : "hallowed-preparations-talking-to-sugadinti";
        return startTranscript(api, player, event.npcId, PAGE, variant);
      }
      if (!prep.stakesConversationComplete || !hasFlail || !hasStakes) {
        player.sendMessage("Finish the Hallowed flail and blisterwood stakes, then speak with Ivan and Sarei about them.");
        return true;
      }
      if (npcName === "veliaf hurtz") {
        if (prep.vanesculaTalkComplete) {
          return startTranscript(api, player, event.npcId, PAGE,
            "hallowed-preparations-talking-to-veliaf-after-talking-to-vanescula");
        }
        if (prep.veliafFirstTalkComplete) {
          player.sendMessage("I should hear what Vanescula has to say before returning to Veliaf.");
          return true;
        }
        return startTranscript(api, player, event.npcId, PAGE, "hallowed-preparations-talking-to-veliaf");
      }
      if (!prep.veliafFirstTalkComplete) {
        player.sendMessage("I should speak to Veliaf before questioning Vanescula.");
        return true;
      }
      return startTranscript(api, player, event.npcId, PAGE, prep.vanesculaTalkComplete
        ? "hallowed-preparations-talking-to-vanescula-trying-to-talk-to-her-again"
        : "hallowed-preparations-talking-to-vanescula");
    }
    if (stage(player) === STAGE.SLEPE) {
      const story = player.getAttribute(SLEPE_STORY_ATTRIBUTE) ?? {};
      let variant = null;
      if (npcName === "ivan strom") {
        if (story.monksCleared) {
          variant = !story.upstairsTalked
            ? "the-truth-hurtz-talking-to-ivan-upstairs"
            : story.booksPlaced
              ? story.writingsRead
                ? "the-truth-hurtz-talking-to-ivan-after-reading-ivandis-writings"
                : "the-truth-hurtz-talking-to-ivan-after-solving-the-book-puzzle"
              : "the-truth-hurtz-talking-to-ivan-again-3";
        } else if (story.manorComplete) {
          variant = story.journalRead
            ? "the-truth-hurtz-talking-to-ivan-and-drezel-after-reading-the-journal"
            : story.journalGiven
              ? "the-truth-hurtz-talking-to-ivan-or-drezel-again-before-reading-the-journal"
              : "the-truth-hurtz-talking-to-ivan-and-drezel-in-the-mausoleum";
        } else if (story.manorEnemiesDefeated) {
          variant = "the-truth-hurtz-talking-to-veliaf-inside-crombwick-manor";
        } else if (story.royClue) {
          variant = "the-truth-hurtz-talking-to-ivan-again";
        } else {
          variant = story.ivanFollowing
            ? "the-truth-hurtz-talking-to-ivan-while-he-is-following-the-player"
            : "the-truth-hurtz-talking-to-ivan-in-slepe";
        }
      } else if (npcName === "roy") {
        if (!story.ivanFollowing) {
          player.sendMessage("I should find Ivan by the church and bring him to the pub.");
          event.handled = true;
          return true;
        }
        variant = story.royClue
          ? "the-truth-hurtz-talking-to-roy-talking-to-roy-again"
          : "the-truth-hurtz-talking-to-roy";
      } else if (npcName === "veliaf hurtz") {
        if (story.manorComplete) variant = "the-truth-hurtz-talking-to-veliaf-again";
        else if (story.manorEnemiesDefeated) variant = "the-truth-hurtz-talking-to-veliaf-inside-crombwick-manor";
        else {
          player.sendMessage("The Vyrewatch are still fighting in the manor.");
          event.handled = true;
          return true;
        }
      } else if (npcName === "drezel") {
        if (!story.manorComplete) return false;
        variant = story.journalRead
          ? "the-truth-hurtz-talking-to-ivan-and-drezel-after-reading-the-journal"
          : story.journalGiven
            ? "the-truth-hurtz-talking-to-ivan-or-drezel-again-before-reading-the-journal"
            : "the-truth-hurtz-talking-to-ivan-and-drezel-in-the-mausoleum";
      }
      if (variant) {
        event.handled = true;
        // "Ivan in the Paterdomus Mausoleum should be able to give it back." (the journal's destroy text, Wiki)
        const lostJournal = npcName === "ivan strom" && story.manorComplete && story.journalGiven && !story.journalRead &&
          !story.monksCleared && !ownsAny(player, ItemIdentifiers.SQUIRES_JOURNAL);
        return lostJournal
          ? startTranscript(api, player, event.npcId, PAGE, "the-truth-hurtz-talking-to-ivan-and-drezel-in-the-mausoleum",
            steps => steps.slice(Math.max(0, steps.findLastIndex(step => step?.speaker === "Ivan Strom"))))
          : startTranscript(api, player, event.npcId, PAGE, variant);
      }
    }
    if ([STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player)) && npcName === "vanescula drakan") {
      const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
      const variant = hunt.drawbridgeRepaired
        ? "blood-hunt-crossing-the-bridge"
        : hasItem(player, HUNT_ITEMS.oldCog)
          ? "blood-hunt-after-finding-the-cog"
          : "blood-hunt-talking-to-vanescula-in-the-town";
      event.handled = true;
      return startTranscript(api, player, event.npcId, PAGE, variant);
    }
    if (stage(player) === STAGE.NOT_STARTED) {
      if (npcName !== "sarius guile") return false;
      if (!meetsRequirements(player)) { explainRequirements(player); return true; }
      return startTranscript(api, player, event.npcId, PAGE, "starting-out");
    }
    const chapter = currentChapter(stage(player));
    const alias = ({
      "king roald": "king-roald",
      "the nylocas queen": "nylocas-queen",
      "ivan strom": "ivan",
      "safalaan hallow": "safalaan",
      "efaritay hallow": "efaritay",
      "vanescula drakan": "vanescula",
      // The transcript uses Veliaf's given name in chapter variant IDs.
      "veliaf hurtz": "veliaf",
    })[npcName] ?? npcName.replace(/[^a-z0-9]+/g, "-");
    const variants = Object.keys(loadTranscripts(api)[PAGE]?.variants ?? {});
    const candidates = variants.filter((variant) => variant.startsWith(`${chapter}-`) && variant.includes(alias));
    const selected = candidates.find((variant) => variant.includes("talking-to") && !variant.includes("again")) ??
      candidates.find((variant) => variant.includes("talking-to")) ?? candidates[0];
    return selected ? startTranscript(api, player, event.npcId, PAGE, selected) : false;
  }

  function buildJournal(player) {
    return books.journal(player);
  }

  /** This server's own lines, shown under the recorded journal only for a step no recording shows the wording of. */
  function keptJournalLines(player) {
    const value = stage(player);
    if (value >= STAGE.FINAL) return ["The Myreque have set out for Castle Drakan.", "I must follow them and stop Lowerniel Drakan."];
    if (value >= STAGE.FENCE_FOUND) return ["Safalaan escaped toward Castle Drakan.", "I should join the Myreque in Burgh de Rott and prepare to pursue him."];
    if (value >= STAGE.WYRD_DEFEATED) return ["The Wyrd knocked me unconscious and fled north.", "I should inspect the broken fence beyond Barrows and follow Safalaan's trail."];
    if (value >= STAGE.THEATRE) return ["Safalaan is becoming a wyrd.", "I must help Veliaf defeat him before he loses himself."];
    if (value >= STAGE.SIEGE) return ["The aranei hideout is under attack.", "I must help defend the bridge and protect the portal."];
    if (value >= STAGE.PREPARATIONS) return ["Sugadinti's followers are preparing to face Lowerniel.", "I should speak to Veliaf when I am ready."];
    if (value >= STAGE.BLOOD_HUNT) return ["I have escaped into Vampyrium.", "I must find the group and survive the hunt."];
    if (value >= STAGE.ESCAPE) return ["I am fleeing Castle Drakan with the others.", "I must escape the vampyres and get clear of the castle."];
    if (value >= STAGE.CASTLE) return ["I am trapped inside Castle Drakan.", "I must find the others and escape."];
    if (value >= STAGE.SLEPE) return ["I need to investigate the events in Slepe and Castle Drakan.", "I should follow Ivan's leads."];
    if (value >= STAGE.HIDEOUT) return ["Ivan has agreed to help me reach Castle Drakan.", "I should make sure we are both disguised before we leave."];
    return ["Sarius Guile told me Lowerniel Drakan has taken Safalaan.", "I should find Ivan in the Myreque hideout."];
  }

  function readTome({ player, itemId, item, slot }) {
    if (itemId !== TOME_ID || !quest.isComplete(player) || player.getInventory().get(slot) !== item) return false;
    if ((Number(player.getAttribute(ATTRIBUTE)) || 0) >= 6) return true;
    api.emitCustomEvent("xpreward:open", {
      player,
      minLevel: 70,
      title: "Choose the stat you wish to be advanced!",
      onConfirm: (skill, name) => {
        const now = rewardSlot(player, item, TOME_ID);
        if (now < 0) return null;
        // A chapter is only spent when its XP lands (an XP lock or an area's gate keeps the tome as it was).
        const skills = player.getSkillManager();
        const before = skills.getExperience(skill);
        skills.addExperience(skill, 30000, true);
        if (skills.getExperience(skill) === before) return null;
        const used = (Number(player.getAttribute(ATTRIBUTE)) || 0) + 1;
        player.setAttribute(ATTRIBUTE, used);
        if (used >= 6) player.getInventory().deleteAtSlot(now, 1);
        return `You have been awarded 30,000 ${name} XP!`;
      },
    });
    return true;
  }

  /** Carried, worn or banked: a lost quest item is given again, one that is only put away is not. */
  function ownsAny(player, ...itemIds) {
    return itemIds.some(itemId => hasItem(player, itemId) || (player.getBanks?.() && api.core.Bank.owns(player, itemId)));
  }

  function hasItem(player, itemId) {
    return player.getInventory().contains(itemId) || player.getEquipment?.().contains?.(itemId) === true;
  }

  function tomeUses(player) {
    return Number(player?.getAttribute?.(ATTRIBUTE)) || 0;
  }

  // The tome is unbankable in OSRS, but a stale/manual bank copy still counts as
  // owned so the reclaim can never duplicate it. A bank placeholder is not a copy.
  function hasTome(player) {
    return api.core.Bank.owns(player, TOME_ID);
  }

  /** A lost tome with chapters left: Efaritay reclaims it, and Ral holds the one Ivan left him (Wiki). */
  function tomeToReclaim(player) {
    return !hasTome(player) && tomeUses(player) < 6;
  }

  /** Medallions Ral has handed over in the talk now open, keyed by player: his reclaim lines name the count. */
  const ralMedallions = new WeakMap();

  /**
   * Old Man Ral's post-quest prose conditions (Transcript:Old Man Ral, "After Ivan leaves...").
   * TSPS holds at most one tome and reclaims one medallion at a time, as Ivan does after Sins of
   * the Father, so his multiple-tomes and multiple-medallions branches never play here.
   */
  function answerRalCondition({ player, stepId }) {
    if (!player) return null;
    if (stepId === "yDEL10") return !tomeToReclaim(player);
    if (stepId === "jqpKa5") return tomeToReclaim(player);
    if (stepId === "HnNQop") return false;
    if (stepId === "LfsVfX") return (player.getInventory().getFreeSlots?.() ?? 0) < 1;
    if (stepId === "AFfUvB") return (ralMedallions.get(player) ?? 0) === 1;
    if (stepId === "_B39WW") return (ralMedallions.get(player) ?? 0) > 1;
    return null;
  }

  /** As Ral's tome line shows, Ivan's deposited tome changes hands (Wiki: "Take them with you..."). */
  function handleRalTomeLine(event) {
    const { player, text } = event ?? {};
    if (!player || typeof text !== "string" || !quest.isComplete(player)) return;
    if (!text.startsWith("Oh, it's you. That lad left a tome here for you")) return;
    if (!tomeToReclaim(player)) return;
    const previous = event.before;
    event.before = () => {
      previous?.();
      if (!tomeToReclaim(player)) return;
      const inventory = player.getInventory();
      if ((inventory.getFreeSlots?.() ?? 0) < 1 || inventory.adds(TOME_ID, 1) === false) {
        player.sendMessage("You need an empty inventory slot to reclaim the tome of experience.");
      }
    };
  }

  function giveInventoryItem(player, itemId, fullMessage = "Make room in your inventory before taking that item.") {
    const inventory = player.getInventory();
    if (inventory.contains(itemId)) return true;
    if (typeof inventory.getFreeSlots === "function" && inventory.getFreeSlots() <= 0) {
      player.sendMessage(fullMessage);
      return false;
    }
    inventory.adds(itemId, 1);
    return true;
  }

  function replaceItems(player, required, removed, added) {
    const inventory = player.getInventory();
    if (!required.every((itemId) => inventory.contains(itemId))) return false;
    for (const itemId of removed) inventory.deleteNumber(itemId, 1);
    for (const [itemId, amount] of added) inventory.adds(itemId, amount);
    return true;
  }

  function prepAction(player, variant, npcId = 0) {
    return startTranscript(api, player, npcId, PAGE, variant);
  }

  function prepObjectAt(event, x, y, z) {
    const tile = event?.location;
    return tile?.x === x && tile?.y === y && tile?.z === z;
  }

  function syncThroneBustVarbits(player) {
    if (!player || stage(player) < STAGE.CASTLE || stage(player) > STAGE.ESCAPE) return;
    const state = player.getAttribute(THRONE_PUZZLE_ATTRIBUTE) ?? {};
    THRONE_BUST_VARBITS.forEach((varbit, index) => {
      // The cache keeps each bust inert until the throne reveals the levers. The
      // first/second transformed children are the two lever positions.
      const value = state.started ? (state.pulled?.[index] ? 2 : 1) : 0;
      player.getPacketSender().sendVarbit(varbit, value);
    });
    // 0 not begun, 1 the busts are to be pulled, 2 the half moon key is to be taken, 3 done.
    player.getPacketSender().sendVarbit(CASTLE_PUZZLE_VARBITS.throneRoom,
      state.keyClaimed ? 3 : state.solved ? 2 : state.started ? 1 : 0);
  }

  function syncGalleryChestVarbit(player) {
    if (!player || stage(player) !== STAGE.CASTLE) return;
    player.getPacketSender().sendVarbit(CASTLE_PUZZLE_VARBITS.galleryChest, player.getAttribute(GALLERY_CHEST_ATTRIBUTE)?.solved ? 1 : 0);
  }

  function syncThroneBustsOnLogin({ player }) {
    syncThroneBustVarbits(player);
  }

  function handleCastleOuterLibraryLever(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    // The oploc packet and the cache varbit are keyed by the placed loc id. Its
    // resolved definition can be a different lever model, so match either ID.
    const ids = [event?.objectId, event?.definition?.id];
    if (!player || !ids.includes(CASTLE_OUTER_LIBRARY_LEVER.id) || x !== CASTLE_OUTER_LIBRARY_LEVER.x ||
      y !== CASTLE_OUTER_LIBRARY_LEVER.y || z !== CASTLE_OUTER_LIBRARY_LEVER.z ||
      String(event?.option ?? "").toLowerCase() !== "pull") return false;
    event.handled = true;
    const story = castleStory(player);
    if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.NORTH_LOBBY_HALL ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2) {
      player.sendMessage("The lever does not respond from this side of the castle.");
      return;
    }
    if (story.parlourPortalUnlocked) {
      player.sendMessage("The portal is already open.");
      return;
    }
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, parlourPortalUnlocked: true });
    player.getPacketSender().sendVarbit(CASTLE_OUTER_LIBRARY_PORTAL_VARBIT, 1);
    player.sendMessage("You pull the lever and a portal appears.");
  }

  function handleCastleOuterLibraryPortal(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const ids = [event?.objectId, event?.definition?.id];
    if (!player || !ids.includes(CASTLE_OUTER_LIBRARY_PORTAL.id) || x !== CASTLE_OUTER_LIBRARY_PORTAL.x ||
      y !== CASTLE_OUTER_LIBRARY_PORTAL.y || z !== CASTLE_OUTER_LIBRARY_PORTAL.z ||
      String(event?.option ?? "").toLowerCase() !== "enter") return false;
    event.handled = true;
    if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE || !castleStory(player).parlourPortalUnlocked ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.NORTH_LOBBY_HALL ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2) {
      player.sendMessage("The portal is not ready for you to enter.");
      return;
    }
    player.setAttribute(CASTLE_ROOM_ATTRIBUTE, CASTLE_ROOM.STUDY);
    player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, CASTLE_GROUND_FLOOR);
    syncCastleRoom(player, 2);
    player.moveTo(new Location(...CASTLE_OUTER_LIBRARY_PORTAL.destination));
  }

  /** The way through the castle that a clicked loc is, by its placed or its visible id. */
  function castleDoorAt(ids, x, y, z, option) {
    return CASTLE_DOOR_TRANSITIONS.find((door) => door.x === x && door.y === y && door.z === z && ids.includes(door.id) &&
      door.action.toLowerCase() === String(option ?? "").toLowerCase());
  }

  function handleCastleDoorEnter(event) {
    const player = event?.player;
    const { x, y, z } = event?.location ?? {};
    const currentStage = player && stage(player);
    if (!player || quest.isComplete(player) || currentStage < STAGE.CASTLE || currentStage > STAGE.ESCAPE) return false;
    const transition = castleDoorAt([event.definition?.id, event.objectId], x, y, z, event.option);
    if (!transition) return false;
    event.handled = true;
    // A door stays open from both sides and by both halves once its key has turned (rsprox 4288: ticks 3327-3502).
    const unlockedPassages = player.getAttribute(CASTLE_UNLOCKED_PASSAGES_ATTRIBUTE) ?? [];
    const unlocked = unlockedPassages.some((saved) => transition.passage.locs.includes(saved.slice(0, saved.lastIndexOf(":"))));
    if (transition.key && !unlocked && !hasItem(player, transition.key)) {
      // rsprox 4288: the solid door (line 138013), the moon doors (lines 75200, 95528) and the gilded door (61627,
      // line 61751) name what is on them; the other moon doors follow the same words (Ours).
      const line = transition.keyName === "solid key"
        ? "The door is locked. You notice the door looks especially solid."
        : transition.keyName === "gilded key"
          ? "The door is locked. You notice the door is gilded and quite ornate."
          : `The door is locked. You notice the door is decorated with a ${transition.keyName.replace(/ key$/, "")}.`;
      boxes.box(player, line);
      return;
    }
    if (transition.requiresStory && !castleStory(player)[transition.requiresStory]) {
      if (transition.requiresStory === "gibbousSpearDoorUnlocked") {
        // rsprox 4288 lines 96815-96897: a click on the door opens its lock; the dagger was only inspected later (106401).
        libraryDoorLock.open(player);
      } else if (transition.requiresStory === "chapelPortalOpened") {
        player.sendMessage("The chapel lever must be pulled before the portal appears.");
      } else {
        boxes.box(player, "The door seems to be locked, but it doesn't have a keyhole."); // rsprox 4288 line 122498; Ours for the other emblem doors
      }
      return;
    }
    const currentRoom = Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) || CASTLE_ROOM.LOBBY;
    const currentFloor = Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) || CASTLE_GROUND_FLOOR;
    if (currentRoom !== transition.from || currentFloor !== transition.fromFloor) {
      player.sendMessage("That doorway does not lead onward from this part of the castle.");
      return;
    }
    // Remember only this one door: a solved puzzle or a key claimed long ago does not open every door with that moon.
    if (transition.key && !unlocked) {
      // The unlock line is a chat message (rsprox 4288 gamemessages). The gibbous key turns plainly three times
      // (4288 lines 92602, 95710, 100130; p1 72429, 73264, 73387) and breaks on the fourth, the last of its four
      // doors (4288 line 101358, p1 83396). The half moon key breaks on the third and last of its doors, after two plain
      // unlocks, and the full moon key on the sixth and last of its doors, after five (4288). The gilded key breaks in
      // its one lock (4288 line 126579); the solid key breaks too (p1 85817) and its door also consumes it by table.
      // The crescent and new moon keys never break in a recording. The secret-room door takes the full moon key with a
      // plain unlock (rsprox 4288 lines 130101, p1 79997) and is not one of its six.
      const SECRET_ROOM_DOOR = "61572:2438,7419,0";
      const plainUnlock = transition.passage.locs.includes(SECRET_ROOM_DOOR);
      const keyPassages = new Set(CASTLE_DOOR_TRANSITIONS
        .filter((door) => door.key === transition.key && !door.passage.locs.includes(SECRET_ROOM_DOOR))
        .map((door) => door.passage));
      const openPassages = [...keyPassages].filter((passage) => passage === transition.passage ||
        unlockedPassages.some((saved) => passage.locs.includes(saved.slice(0, saved.lastIndexOf(":")))));
      const lastDoorBreaks = ["gibbous moon key", "half moon key", "full moon key"].includes(transition.keyName) &&
        !plainUnlock && openPassages.length === keyPassages.size;
      const breaks = lastDoorBreaks || transition.keyName === "gilded key" || transition.keyName === "solid key";
      player.sendMessage(plainUnlock ? "You unlock the door." : `You use the ${transition.keyName} to unlock the door.${breaks ? " It breaks in the lock as you do so." : ""}`);
      if (transition.consumesKey || breaks)
        player.getInventory().deleteNumber(transition.key, 1);
      player.setAttribute(CASTLE_UNLOCKED_PASSAGES_ATTRIBUTE,
        [...unlockedPassages, `${transition.id}:${x},${y},${z}:${transition.from}->${transition.to}`]);
    }
    // The kitchen's north door greets its first opening from the kitchen side with a plain unlock (rsprox 4288 line 72687).
    if (!transition.key && transition.passage.locs.includes("61577:2314,7403,0") &&
      currentRoom === CASTLE_ROOM.KITCHEN && !unlockedPassages.some((saved) => transition.passage.locs.includes(saved.slice(0, saved.lastIndexOf(":"))))) {
      player.sendMessage("You unlock the door.");
      player.setAttribute(CASTLE_UNLOCKED_PASSAGES_ATTRIBUTE,
        [...unlockedPassages, `${transition.id}:${x},${y},${z}:${transition.from}->${transition.to}`]);
    }
    const afterMove = () => {
      // The destination room and floor commit only now, when the move succeeds: a fade trip
      // cancelled by moving away or dying leaves the source room and floor untouched (rsprox 4288:
      // the room varbit changes on the transition tick, after the fade out).
      player.setAttribute(CASTLE_ROOM_ATTRIBUTE, transition.to);
      player.setAttribute(CASTLE_FLOOR_ATTRIBUTE, transition.toFloor);
      syncCastleRoom(player, transition.facing);
      syncCastleActors(player);
      if (transition.to === CASTLE_ROOM.SECRET_ROOM) syncCastleBookKey(player);
      // First entry to the throne room sets castle_drakan_worldmap_notification and shows the hint box
      // (rsprox 4288 tick 3178, p1 tick 3504, both on the dining-to-throne door).
      if (transition.to === CASTLE_ROOM.THRONE && !castleStory(player).worldmapHintShown &&
        (Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70) < 76) {
        player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...castleStory(player), worldmapHintShown: true });
        player.getPacketSender().sendVarbit(15566, 1);
        boxes.box(player, "While exploring Castle Drakan, you can use your world map to track where you've been and what you've done.");
      }
    };
    // The castle portals depart with no fade: synth 3952 a tick after arrival, then through with the
    // blood teleport spotanim (Blood_moon_rises_p1 ticks 5049-5052 and 5801-5803). One moved away or
    // dead meanwhile is not taken through (ours; no recording leaves mid-departure).
    if ([61771, 61772, 61773].includes(transition.id)) {
      if (portalDepartures.has(player)) return;
      const token = ++portalDepartureSeq;
      portalDepartures.set(player, token);
      const current = () => portalDepartures.get(player) === token;
      const start = player.getLocation().clone();
      const movement = player.getMovementQueue();
      let aborted = false;
      const gone = () => !player.getLocation().equals(start) || player.getHitpoints() <= 0;
      movement.reset().setBlockMovement(true);
      Scenes.later(player, 1, () => {
        if (!current()) return;
        if (gone()) { aborted = true; portalDepartures.delete(player); movement.setBlockMovement(false); return; }
        player.getPacketSender().sendSoundEffect(3952, 1, 0);
      });
      Scenes.later(player, 2, () => {
        if (!current()) return;
        portalDepartures.delete(player);
        movement.setBlockMovement(false);
        if (aborted || gone()) return;
        player.moveTo(new Location(...transition.landing));
        player.performGraphic(new Graphic(3808));
        afterMove();
      });
      return;
    }
    // The bookcase passage keeps the plain move until its departure is recorded (p1 t5545-5567 shows
    // only its reveal; no pinned timing for the crossing itself).
    if ([61615, 61619].includes(transition.id)) {
      player.moveTo(new Location(...transition.landing));
      afterMove();
      return;
    }
    // Doors fade through with synth 56 (p1 ticks 3983-3988).
    castleFadeTrip(player, new Location(...transition.landing), 56, 20, afterMove);
  }

  /** A moon key tried in the solid door: it does not fit, and the door is solid (rsprox 4288 line 144478). */
  function handleCastleDoorWrongKey(event) {
    const player = event?.player;
    const { x, y, z } = event?.location ?? {};
    const currentStage = player && stage(player);
    if (!player || quest.isComplete(player) || currentStage < STAGE.CASTLE || currentStage > STAGE.ESCAPE) return;
    if (![61574, 61575].includes(event.definition?.id ?? event.objectId) || z !== 0) return;
    if (x !== 2503 || ![7400, 7401].includes(y)) return;
    const moonKeys = [ItemIdentifiers.NEW_MOON_KEY, ItemIdentifiers.HALF_MOON_KEY, ItemIdentifiers.GIBBOUS_MOON_KEY,
      ItemIdentifiers.FULL_MOON_KEY, ItemIdentifiers.CRESCENT_MOON_KEY, ItemIdentifiers.GILDED_KEY];
    if (!moonKeys.includes(event.itemId)) return;
    event.handled = true;
    boxes.box(player,
      "That key doesn't seem to fit into the keyhole on the door. However, you notice the door looks especially solid.",
      [event.itemId]);
  }

  function handleCastleBookObjects(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    if (z !== CASTLE_LIBRARY.z) return;
    const id = event?.definition?.id ?? event?.objectId;
    const rawId = event?.objectId;
    const option = String(event?.option ?? "").toLowerCase();
    const name = String(event?.definition?.getName?.() ?? "").toLowerCase();
    const story = castleStory(player);
    const progress = Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70;
    if (progress >= 76 && Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) === CASTLE_ROOM.VENATOR_LIBRARY &&
      (id === 61757 || rawId === 61757) && x === 2549 && y === 7381 && option === "search") {
      event.handled = true;
      if (!story.gibbous.spearDoorUnlocked && !story.gibbousSpearDoorUnlocked) {
        player.sendMessage("The library door is still locked."); return;
      }
      if (story.gibbous.secondGemPlaced ||
        ownsAny(player, ItemIdentifiers.MYSTERIOUS_BOOK, ItemIdentifiers.FANCY_GEM_2)) {
        boxes.box(player, "You search the bookcase, but find nothing of interest."); // rsprox 4288 line 109334
        return;
      }
      if (castleKeyGiveBox(player, ItemIdentifiers.MYSTERIOUS_BOOK,
        "You search the bookcase and find an oddly weighted book. You take it.")) {
        updateGibbousStory(player, { mysteriousBookClaimed: true });
        castleRoomEmptied(player, CASTLE_ROOM.VENATOR_LIBRARY);
      }
      return;
    }
    if ([61615, 61616, 61617, 61618].includes(id) && x === CASTLE_LIBRARY.passage[0] &&
      y === CASTLE_LIBRARY.passage[1] && option === "enter") {
      if (!story.bookPuzzleComplete) {
        event.handled = true;
        player.sendMessage("The hidden passage remains sealed until you arrange the Vampyric Houses alphabetically.");
        return;
      }
      syncCastleBookKey(player);
      return;
    }
    const puzzle = bookPuzzleState(player);
    if (CASTLE_GILDED_BOOKCASE_IDS.has(id) && x === CASTLE_LIBRARY.westernBookcase[0] &&
      y === CASTLE_LIBRARY.westernBookcase[1] && option === "search" && puzzle.prepared && !puzzle.solved) {
      event.handled = true;
      startCastleBookPuzzlePrompt(player);
      return;
    }
    // The gilded bookcase before its eighth book (rsprox 4288 line 128163) and once solved (line 129542).
    if (CASTLE_GILDED_BOOKCASE_IDS.has(id) && x === CASTLE_LIBRARY.westernBookcase[0] &&
      y === CASTLE_LIBRARY.westernBookcase[1] && option === "search" && (!puzzle.prepared || puzzle.solved)) {
      event.handled = true;
      boxes.box(player, puzzle.solved || story.bookPuzzleComplete
        ? "The bookcase has a set of ornate gilded books, but you have no need for any of them."
        : "The bookcase has a shelf of seven gilded books, but there is room for an eighth.");
      return;
    }
    const gildedShelf = id === 61756 && x === CASTLE_LIBRARY.gildedBookcase[0] && y === CASTLE_LIBRARY.gildedBookcase[1];
    const vampyreShelf = id === 61757 && x === CASTLE_LIBRARY.vampyreBookcase[0] && y === CASTLE_LIBRARY.vampyreBookcase[1];
    if (option !== "search" || !/bookcase|bookshelf/.test(name) || (!gildedShelf && !vampyreShelf) ||
      progress < 78 || !story.talkedToIvan || !story.defeated.includes("library-venator")) return;
    event.handled = true;
    const inventory = player.getInventory();
    if (gildedShelf) {
      if (inventory.contains(CASTLE_BOOK_ITEMS.gilded)) {
        player.sendMessage("You already have the gilded book from this shelf.");
        return;
      }
      if (inventory.getFreeSlots() <= 0 || !inventory.adds(CASTLE_BOOK_ITEMS.gilded, 1)) {
        player.sendMessage("You don't have enough inventory space.");
        return;
      }
      boxes.box(player, "You search the bookcase and find a gilded book. You take it.", [CASTLE_BOOK_ITEMS.gilded]); // rsprox 4288 line 128475
      return;
    }
    if (inventory.contains(CASTLE_BOOK_ITEMS.vampyre)) {
      player.sendMessage("You have already taken a book about the Vampyric Houses from this shelf.");
      return;
    }
    if (inventory.getFreeSlots() <= 0 || !inventory.adds(CASTLE_BOOK_ITEMS.vampyre, 1)) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    boxes.box(player, "You search the bookcase and find a book on vampyres. You take it.", [CASTLE_BOOK_ITEMS.vampyre]); // rsprox 4288 line 128089
  }

  function handleCastleSecretRoomObjects(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const id = event?.definition?.id ?? event?.objectId;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) < 78 ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.SECRET_ROOM ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== 2 || z !== CASTLE_LIBRARY.z ||
      id !== 61752 || x !== 2433 || y !== 7411 || String(event?.option ?? "").toLowerCase() !== "search") return false;
    event.handled = true;
    const story = castleStory(player);
    const potion = CASTLE_KEY_ITEMS.chunkyPotion1;
    if (story.secretRoomPotionClaimed || hasItem(player, potion)) {
      boxes.box(player, "You search the shelves, but find nothing of interest.");
      return true;
    }
    // rsprox 4288 lines 129935-130000: the find box, then Continue takes it.
    boxes.box(player, "You search the shelves and find a foul chunky potion.", [potion], () => {
      if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
        Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.SECRET_ROOM ||
        castleStory(player).secretRoomPotionClaimed || hasItem(player, potion)) return;
      if (castleKeyGiveBox(player, potion, "You take a foul chunky potion from the shelves.")) {
        player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...castleStory(player), secretRoomPotionClaimed: true });
      }
    });
    return true;
  }

  function handleCastleChunkyPotionCombine(event) {
    const player = event?.player;
    const oneDose = CASTLE_KEY_ITEMS.chunkyPotion1;
    const room = Number(player?.getAttribute(CASTLE_ROOM_ATTRIBUTE));
    const floor = Number(player?.getAttribute(CASTLE_FLOOR_ATTRIBUTE));
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      ![CASTLE_ROOM.SECRET_ROOM, CASTLE_ROOM.BEDROOM].includes(room) ||
      (room === CASTLE_ROOM.BEDROOM && floor !== 2) ||
      event.usedItemId !== oneDose || event.usedWithItemId !== oneDose) return false;
    event.handled = true;
    const inventory = player.getInventory();
    if (event.usedItemSlot === event.usedWithItemSlot || inventory.getAmount(oneDose) < 2 ||
      !inventory.deleteNumber(oneDose, 2) || inventory.adds(CASTLE_KEY_ITEMS.chunkyPotion2, 1) === false) {
      player.sendMessage("You need two separate one-dose foul chunky potions to combine them.");
      return true;
    }
    player.sendMessage("You combine the potion into two doses.");
    return true;
  }

  function handleCastleBookOnObject(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const objectId = event?.definition?.id ?? event?.objectId;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      (Number(player.getAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE)) || 70) < 78 || !castleStory(player).talkedToIvan ||
      event?.itemId !== CASTLE_BOOK_ITEMS.gilded || !CASTLE_GILDED_BOOKCASE_IDS.has(objectId) ||
      x !== CASTLE_LIBRARY.westernBookcase[0] || y !== CASTLE_LIBRARY.westernBookcase[1] || z !== CASTLE_LIBRARY.z) return;
    event.handled = true;
    const inventory = player.getInventory();
    if (!inventory.contains(CASTLE_BOOK_ITEMS.vampyre)) {
      player.sendMessage("The book asks for the Vampyric Houses volume from the south-eastern bookcase before it can be arranged.");
      return;
    }
    const state = bookPuzzleState(player);
    if (state.solved || castleStory(player).bookPuzzleComplete) {
      player.sendMessage("The books are already arranged in alphabetical order.");
      return;
    }
    inventory.deleteNumber(CASTLE_BOOK_ITEMS.gilded, 1);
    player.setAttribute(CASTLE_BOOK_PUZZLE_ATTRIBUTE, { ...state, prepared: true });
    player.getPacketSender().sendVarbit(CASTLE_GILDED_BOOKCASE_VARBIT, 1);
    player.getPacketSender().sendSound(1413, 1, 0); // rsprox 4288, tick 11248
    // rsprox 4288 lines 128555-128581: the box beside the book, then "Inspect the books?".
    boxes.box(player, "You place the gilded book on the bookshelf alongside seven other similar ones.",
      [CASTLE_BOOK_ITEMS.gilded], () => startCastleBookPuzzlePrompt(player));
  }

  /** A castle door or stair is used from the tile in front of it, as live players do on every one of them. */
  function routeCastleDoorEnter(event) {
    const player = event?.player;
    const tile = event?.object?.getLocation?.();
    const currentStage = player && stage(player);
    if (!tile || quest.isComplete(player) || currentStage < STAGE.CASTLE || currentStage > STAGE.ESCAPE) return;
    const door = castleDoorAt([event.definition?.id, event.objectId], tile.getX(), tile.getY(), tile.getZ(),
      event.definition?.getInteractions?.()?.[event.clickType - 1]);
    if (!door) return;
    const [x, y, z] = door.front;
    event.destination = { x, y, z };
  }

  function handleCastleThronePuzzle(event) {
    const player = event?.player;
    const value = player && stage(player);
    if (!player || quest.isComplete(player) || value < STAGE.CASTLE || value > STAGE.ESCAPE) return;
    const tile = event.location;
    const x = tile?.x ?? tile?.getX?.();
    const y = tile?.y ?? tile?.getY?.();
    const z = tile?.z ?? tile?.getZ?.();
    const name = String(event.definition?.getName?.() ?? "").toLowerCase();
    const state = player.getAttribute(THRONE_PUZZLE_ATTRIBUTE) ?? { step: 0, solved: false, keyClaimed: false, pulled: [] };
    // The loc is placed at y=7391 and covers y=7391–7392. The Quest Helper
    // highlights the southern footprint tile (7392), while normal object
    // packets resolve to the cache anchor (7391).
    if (name.includes("throne") && x === 2313 && [7391, 7392].includes(y) && z === 0) {
      event.handled = true;
      const throneOption = String(event.option ?? "").toLowerCase();
      if (["investigate", "search"].includes(throneOption) && !state.started && !state.solved) {
        const next = { ...state, started: true, pulled: [false, false, false, false] };
        player.setAttribute(THRONE_PUZZLE_ATTRIBUTE, next);
        syncThroneBustVarbits(player);
        boxes.box(player, "You inspect the throne and find a small button under it. You press it and hear a click come from the nearby busts."); // p1 line 55444
        return;
      }
      const hasKey = hasItem(player, ItemIdentifiers.HALF_MOON_KEY);
      if (state.solved && !hasKey && ["search", "take", "investigate"].includes(throneOption)) {
        if (!giveInventoryItem(player, ItemIdentifiers.HALF_MOON_KEY, "Make room before taking the half moon key.")) return;
        player.setAttribute(THRONE_PUZZLE_ATTRIBUTE, { ...state, keyClaimed: true });
        castleRoomEmptied(player, CASTLE_ROOM.THRONE);
        syncThroneBustVarbits(player);
        boxes.box(player, "You search the throne and find a key with the symbol of a half moon on it. You take it.", [ItemIdentifiers.HALF_MOON_KEY]); // p1 line 55928
        return;
      }
      player.sendMessage(state.solved ? "The throne's hidden compartment is empty." : "There is nothing more to learn from the throne yet.");
      return;
    }
    const leverRow = x === 2317 && [7393, 7392, 7391, 7390].indexOf(y);
    if (!name.includes("bust") || !name.includes("lever") || z !== 0 || leverRow < 0) return;
    event.handled = true;
    if (!state.started) {
      player.sendMessage("Investigate the throne first; the busts must be part of its mechanism.");
      return;
    }
    if (state.solved) {
      player.sendMessage("The busts are already set in the correct order.");
      return;
    }
    // The OSRS puzzle order is the third bust, fourth, first, then second.
    const order = [2, 3, 0, 1];
    const pulled = [...(state.pulled ?? [false, false, false, false])];
    pulled[leverRow] = !pulled[leverRow];
    if (leverRow !== order[state.step]) {
      player.setAttribute(THRONE_PUZZLE_ATTRIBUTE, { ...state, step: 0, pulled });
      syncThroneBustVarbits(player);
      player.sendMessage("The mechanism clicks back into place. The bust sequence has reset.");
      return;
    }
    const step = state.step + 1;
    const solved = step === order.length;
    player.setAttribute(THRONE_PUZZLE_ATTRIBUTE, { ...state, step, solved, pulled });
    syncThroneBustVarbits(player);
    // p1 lines 55580-55833: each lever up is a box; the last one clicks from the throne.
    boxes.box(player, solved ? "You pull the lever up and hear a click come from the nearby throne." : "You pull the lever up.");
  }

  function handleCastleBasinPuzzle(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const { x, y, z } = event.location ?? {};
    const name = String(event.definition?.getName?.() ?? "").toLowerCase();
    if (name !== "shelves" || x !== 2380 || y !== 7396 || z !== 0) return;
    event.handled = true;
    const inventory = player.getInventory();
    // rsprox 4288 lines 134776-135692: the menu, then one take box a potion.
    const potions = [
      ["Take a cloudy grey potion.", ItemIdentifiers.CLOUDY_GREY_POTION, "You take a cloudy grey potion from the shelves."],
      ["Take a weightless black potion.", ItemIdentifiers.WEIGHTLESS_BLACK_POTION, "You take a weightless black potion from the shelves."],
      ["Take a thick red potion.", ItemIdentifiers.THICK_RED_POTION, "You take a thick red potion from the shelves."],
      ["Take a cold bluish-white potion.", ItemIdentifiers.COLD_BLUISH_WHITE_POTION, "You take a cold bluish-white potion from the shelves."],
    ];
    // The basin each potion belongs to (below). Ours: a potion is offered again once it is no longer held and its
    // basin is still unfilled, since the potions can be destroyed and the puzzle must not soft-lock; no recording
    // shows a shelf visited with a potion missing.
    const basinOf = new Map([
      [ItemIdentifiers.THICK_RED_POTION, "2380,7389"], [ItemIdentifiers.WEIGHTLESS_BLACK_POTION, "2387,7389"],
      [ItemIdentifiers.CLOUDY_GREY_POTION, "2380,7384"], [ItemIdentifiers.COLD_BLUISH_WHITE_POTION, "2387,7384"],
    ]);
    api.sendMultiChatboxPrompt(player, "There are various potions on the shelves.",
      ...potions.flatMap(([label, id, message]) => [label, () => {
        if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
        const current = player.getAttribute(BASIN_PUZZLE_ATTRIBUTE) ?? { basins: {}, symbol: false };
        if (inventory.contains(id) || current.basins[basinOf.get(id)]) return;
        castleKeyGiveBox(player, id, message);
      }]),
      "Take nothing.", () => {});
  }

  // The four basins' inscriptions, played from the transcript variants (npc-dialogues.json, basin-puzzle-inspecting-*).
  const BASIN_INSCRIPTIONS = Object.freeze({
    61704: "escape-from-castle-drakan-basin-puzzle-inspecting-the-blood-basin",
    61703: "escape-from-castle-drakan-basin-puzzle-inspecting-the-shadow-basin",
    61702: "escape-from-castle-drakan-basin-puzzle-inspecting-the-smoke-basin",
    61705: "escape-from-castle-drakan-basin-puzzle-inspecting-the-ice-basin",
  });

  function handleBasinInspect(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const variant = BASIN_INSCRIPTIONS[event.definition?.id ?? event.objectId];
    if (!variant || String(event.option ?? "").toLowerCase() !== "inspect") return;
    event.handled = true;
    startTranscript(api, player, 0, PAGE, variant); // rsprox 4288 lines 135131-135371
  }

  function handleBasinPotion(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const { x, y, z } = event.location ?? {};
    if (z !== 0) return;
    const basin = `${x},${y}`;
    const correctBasin = new Map([
      [ItemIdentifiers.THICK_RED_POTION, "2380,7389"], // north-west: blood
      [ItemIdentifiers.WEIGHTLESS_BLACK_POTION, "2387,7389"], // north-east: shadow
      [ItemIdentifiers.CLOUDY_GREY_POTION, "2380,7384"], // south-west: smoke
      [ItemIdentifiers.COLD_BLUISH_WHITE_POTION, "2387,7384"], // south-east: ice
    ]);
    const expected = correctBasin.get(event.itemId);
    if (!expected || !["61702", "61703", "61704", "61705"].includes(String(event.objectId))) return;
    // Ours: no recording pours a potion into another basin; that is left to the engine's default answer.
    if (basin !== expected) return;
    const state = player.getAttribute(BASIN_PUZZLE_ATTRIBUTE) ?? { basins: {}, symbol: false };
    // Ours: a filled basin, like a wrong one, is left to the engine's default answer.
    if (state.basins[basin]) return;
    event.handled = true;
    if (!player.getInventory().contains(event.itemId)) return;
    player.getInventory().deleteNumber(event.itemId, 1);
    const basins = { ...state.basins, [basin]: true };
    player.setAttribute(BASIN_PUZZLE_ATTRIBUTE, { ...state, basins });
    player.getPacketSender().sendVarbit(CHAPEL_BASIN_VARBITS[basin], 1);
    // rsprox 4288 lines 135831-136158: the fourth pour clicks from the altar.
    boxes.box(player, Object.keys(basins).length === 4
      ? "You pour the potion into the basin and hear a click come from the nearby altar as you do so."
      : "You pour the potion into the basin and hear a click as you do so.", [event.itemId]);
  }

  function handleBasinAltar(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const { x, y, z } = event.location ?? {};
    const name = String(event.definition?.getName?.() ?? "").toLowerCase();
    if (name !== "altar" || x !== 2382 || y !== 7393 || z !== 0) return;
    event.handled = true;
    const state = player.getAttribute(BASIN_PUZZLE_ATTRIBUTE) ?? { basins: {}, symbol: false };
    const solved = Object.keys(state.basins).length === 4;
    // Ours: a symbol no longer held can be taken again while the shield is still unassembled (it can be destroyed).
    const unassembled = !player.getAttribute(SOLID_KEY_ATTRIBUTE)?.assembled;
    if (!solved || CASTLE_SYMBOL_IDS.some((id) => player.getInventory().contains(id)) || !unassembled) {
      // Plays "You search the altar, but find nothing of interest." (rsprox 4288 lines 133846, 135036).
      startTranscript(api, player, 0, PAGE, "escape-from-castle-drakan-basin-puzzle-searching-the-altar");
      return;
    }
    // The castle's own symbol is castle_drakan_ancient_symbol (33737; rsprox 4288 line 136258), not the older quest's 11181.
    if (!giveInventoryItem(player, ItemIdentifiers.ANCIENT_SYMBOL_3, "You don't have enough inventory space.")) return;
    player.setAttribute(BASIN_PUZZLE_ATTRIBUTE, { ...state, symbol: true });
    castleRoomEmptied(player, CASTLE_ROOM.BOTTLE_ROOM);
    // Plays "You search the altar and find an ancient symbol. You take it." (4288 line 136242; its step hook adds the box).
    startTranscript(api, player, 0, PAGE, "escape-from-castle-drakan-basin-puzzle-searching-the-altar-after-the-puzzle");
  }

  function handleCastleChapelLever(event) {
    const player = event?.player;
    const location = event?.location;
    const x = location?.x ?? location?.getX?.();
    const y = location?.y ?? location?.getY?.();
    const z = location?.z ?? location?.getZ?.();
    const ids = [event?.objectId, event?.definition?.id];
    if (!player || !ids.includes(CASTLE_CHAPEL_LEVER.id) || x !== CASTLE_CHAPEL_LEVER.x ||
      y !== CASTLE_CHAPEL_LEVER.y || z !== CASTLE_CHAPEL_LEVER.z ||
      String(event?.option ?? "").toLowerCase() !== "pull") return false;
    event.handled = true;
    if (quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.CHAPEL_LIBRARY ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== CASTLE_GROUND_FLOOR) {
      player.sendMessage("The lever does not respond from this side of the castle.");
      return true;
    }
    const basin = player.getAttribute(BASIN_PUZZLE_ATTRIBUTE) ?? { basins: {}, symbol: false };
    if (!basin.symbol || !CASTLE_SYMBOL_IDS.some((id) => hasItem(player, id))) {
      player.sendMessage("The lever remains still. The ancient symbol from the four basins is needed first.");
      return true;
    }
    const story = castleStory(player);
    if (story.chapelPortalOpened) {
      player.sendMessage("The portal is already open.");
      return true;
    }
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, chapelPortalOpened: true });
    syncCastleChapelPortal(player);
    player.sendMessage("You pull the lever and a portal appears.");
    return true;
  }

  function giveMountedShieldSolidKey(player) {
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const state = player.getAttribute(SOLID_KEY_ATTRIBUTE) ?? { shield: false, mounted: false, key: false };
    if (player.getInventory().contains(ItemIdentifiers.SOLID_KEY)) {
      player.sendMessage("You already have the solid key.");
      return;
    }
    if (!giveInventoryItem(player, ItemIdentifiers.SOLID_KEY,
      "Make room in your inventory before taking the solid key.")) return;
    player.setAttribute(SOLID_KEY_ATTRIBUTE, { ...state, key: true });
    castleRoomEmptied(player, CASTLE_ROOM.SOLID_KEY_ROOM);
    boxes.box(player, "You search the mounted shield and find a solid looking key. You take it.", [ItemIdentifiers.SOLID_KEY]); // p1 line 85224
  }

  /** p1 lines 85185-85224: "Search the compartment?" Yes./No., then the key's box. */
  function promptMountedShieldCompartment(player) {
    api.sendMultiChatboxPrompt(player, "Search the compartment?",
      "Yes.", () => giveMountedShieldSolidKey(player),
      "No.", () => {});
  }

  function handleSolidKeyObjects(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const { x, y, z } = event.location ?? {};
    if (z !== 0) return;
    const name = String(event.definition?.getName?.() ?? "").toLowerCase();
    const option = String(event.option ?? "").toLowerCase();
    const basinState = player.getAttribute(BASIN_PUZZLE_ATTRIBUTE) ?? { basins: {}, symbol: false };
    const state = player.getAttribute(SOLID_KEY_ATTRIBUTE) ?? { shield: false, mounted: false, key: false };
    if (name === "crate" && x === 2439 && y === 7378) {
      event.handled = true;
      if (!basinState.symbol || !CASTLE_SYMBOL_IDS.some((id) => player.getInventory().contains(id))) {
        player.sendMessage("The ancient shield's room lies beyond the chapel. Find the ancient symbol first.");
        return;
      }
      if (!giveInventoryItem(player, ItemIdentifiers.ANCIENT_SHIELD, "You don't have enough inventory space.")) return;
      player.setAttribute(SOLID_KEY_ATTRIBUTE, { ...state, shield: true });
      castleRoomEmptied(player, CASTLE_ROOM.ABOVE_STUDY);
      boxes.box(player, "You search the crate and find an ancient shield. You take it.", [ItemIdentifiers.ANCIENT_SHIELD]); // p1 line 84045
      return;
    }
    // The empty mount (rsprox 4288 line 143494).
    if (x === 2543 && y === 7361 && !state.mounted && option === "inspect") {
      event.handled = true;
      boxes.box(player, "It looks like something could be mounted here.");
      return;
    }
    if (x !== 2543 || y !== 7361) return;
    const visibleId = event.definition?.id ?? event.objectId;
    if (!state.mounted || (visibleId !== 61700 && name !== "mounted shield") || option !== "search") return;
    event.handled = true;
    if (player.getInventory().contains(ItemIdentifiers.SOLID_KEY)) {
      player.sendMessage("You already have the solid key.");
      return;
    }
    promptMountedShieldCompartment(player);
  }

  function syncCastleExplosiveBarrel(player) {
    if (!player || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.EXPLOSIVE_ROOM ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== CASTLE_GROUND_FLOOR ||
      !hasItem(player, ItemIdentifiers.TINDERBOX) || hasItem(player, ItemIdentifiers.EXPLOSIVE_BARREL)) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const tile = new Location(2439, 7388, 0);
    if (!manager.getGroundItem?.(player.getUsername?.(), ItemIdentifiers.EXPLOSIVE_BARREL, tile,
      player.getPrivateArea?.() ?? null)) {
      manager.registerLocation(player, new Item(ItemIdentifiers.EXPLOSIVE_BARREL, 1), tile);
    }
  }

  function handleCastleExplosiveBarrelPickup(event) {
    const player = event?.player;
    const tile = event?.location;
    const x = tile?.getX?.() ?? tile?.x;
    const y = tile?.getY?.() ?? tile?.y;
    const z = tile?.getZ?.() ?? tile?.z;
    if (!player || event?.groundItemId !== ItemIdentifiers.EXPLOSIVE_BARREL || stage(player) !== STAGE.CASTLE ||
      Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) !== CASTLE_ROOM.EXPLOSIVE_ROOM ||
      Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) !== CASTLE_GROUND_FLOOR ||
      x !== 2439 || y !== 7388 || z !== 0 || hasItem(player, ItemIdentifiers.TINDERBOX)) return;
    event.handled = true;
    player.sendMessage("The explosive barrel needs a tinderbox before you can take it.");
  }

  const { ActionDialogue, DialogueChainBuilder, ItemStatementDialogue, StatementDialogue } = api.core;

  function clockState(player) {
    return player.getAttribute(CLOCK_ATTRIBUTE) ?? { west: {}, east: {}, emblem: false };
  }

  function clocksSolved(state) {
    return Boolean(state.solved) || (state.west?.installed && state.east?.installed && state.west.large === 11 &&
      state.west.small === 9 && (state.east.large ?? 0) === 0 && state.east.small === 4);
  }

  /** The client draws the fitted hands and their times from these. */
  function syncCastleClocks(player) {
    const state = clockState(player);
    for (const [side, clock] of Object.entries(CASTLE_CLOCKS)) {
      player.getPacketSender().sendVarbit(clock.installed, state[side]?.installed ? 1 : 0);
      for (const hand of ["small", "large"]) player.getPacketSender().sendVarbit(clock[hand], state[side]?.[hand] ?? 0);
    }
  }

  function promptClock(player, side) {
    api.sendMultiChatboxPrompt(player, "Change the time on the clock?",
      "Yes.", () => {
        openClocks.set(player, side);
        syncCastleClocks(player);
        player.getPacketSender().sendVarbit(CASTLE_CURRENT_CLOCK_VARBIT, CASTLE_CLOCKS[side].index);
        player.getPacketSender().sendInterface(CASTLE_CLOCK_INTERFACE);
      },
      "No.", () => {});
  }

  function turnClockHand(event) {
    const { player } = event;
    const uid = Number(event.buttonId ?? 0);
    if (!player || (event.groupId ?? (uid >>> 16)) !== CASTLE_CLOCK_INTERFACE) return;
    const arrow = CASTLE_CLOCK_ARROWS[event.childId ?? (uid & 0xffff)];
    const side = openClocks.get(player);
    if (!arrow || !side || stage(player) !== STAGE.CASTLE || player.getInterfaceId() !== CASTLE_CLOCK_INTERFACE) return;
    event.handled = true;
    const [hand, step] = arrow;
    const before = clockState(player);
    const value = ((before[side]?.[hand] ?? 0) + step + 12) % 12;
    const state = { ...before, [side]: { ...before[side], [hand]: value } };
    const solvedNow = !clocksSolved(before) && clocksSolved(state);
    player.setAttribute(CLOCK_ATTRIBUTE, solvedNow ? { ...state, solved: true } : state);
    player.getPacketSender().sendVarbit(CASTLE_CLOCKS[side][hand], value);
    if (!solvedNow) return;
    // Tick 4173: the window closes, the poem scroll is used up and the fireplace clicks.
    openClocks.delete(player);
    player.getPacketSender().sendInterfaceRemoval();
    player.getInventory().deleteNumber(CASTLE_POEM_SCROLL, player.getInventory().getAmount(CASTLE_POEM_SCROLL));
    player.getPacketSender().sendSound(2193, 1, 0);
    player.getPacketSender().sendSound(2419, 1, 40);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new StatementDialogue(0, "You hear a click come from the nearby fireplace.")));
  }

  function searchDiningFireplace(player) {
    const state = clockState(player);
    if (!clocksSolved(state)) {
      boxes.box(player, "You search the fireplace, but find nothing of interest."); // rsprox 4288 line 79791
      return;
    }
    if (!giveInventoryItem(player, ItemIdentifiers.DRAKAN_EMBLEM_2, "Make room in your inventory before taking the Drakan emblem.")) return;
    player.setAttribute(CLOCK_ATTRIBUTE, { ...state, solved: true, emblem: true });
    castleRoomEmptied(player, CASTLE_ROOM.DINING);
    player.getPacketSender().sendSound(2582, 1, 0);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0,
      ItemIdentifiers.DRAKAN_EMBLEM_2, "You search the fireplace and find an emblem of House Drakan. You take it.")));
  }
  function handleCastleClocks(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const { x, y, z } = event.location ?? {};
    if (z !== 0) return;
    const state = player.getAttribute(CLOCK_ATTRIBUTE) ?? { west: {}, east: {}, emblem: false };
    const room = Number(player.getAttribute(CASTLE_ROOM_ATTRIBUTE)) || CASTLE_ROOM.LOBBY;
    const floor = Number(player.getAttribute(CASTLE_FLOOR_ATTRIBUTE)) || CASTLE_GROUND_FLOOR;
    const visibleId = event.definition?.id ?? event.objectId;
    if (visibleId === 61691 && x === 2344 && y === 7387) {
      event.handled = true;
      if (room !== CASTLE_ROOM.STORAGE || floor !== CASTLE_GROUND_FLOOR) {
        player.sendMessage("The sparkling crate belongs to the storage room below the explosive-barrel chamber.");
        return;
      }
      if (!giveInventoryItem(player, ItemIdentifiers.TINDERBOX,
        "Make room in your inventory before taking the tinderbox.")) return;
      player.setAttribute(CLOCK_ATTRIBUTE, { ...state, tinderboxClaimed: true });
      boxes.box(player, "You search the crate and find a tinderbox. You take it.", [ItemIdentifiers.TINDERBOX]); // p1 line 58050
      return;
    }
    if (visibleId === 61751 && x === 2454 && y === 7378) {
      event.handled = true;
      if (room !== CASTLE_ROOM.EMBLEM_ROOM || floor !== CASTLE_GROUND_FLOOR ||
        !hasItem(player, ItemIdentifiers.TINDERBOX) || !hasItem(player, ItemIdentifiers.EXPLOSIVE_BARREL)) {
        player.sendMessage("The crate is in the room south of the explosive-barrel chamber. First take the tinderbox and barrel.");
        return;
      }
      if (!giveInventoryItem(player, ItemIdentifiers.DRAKAN_EMBLEM,
        "Make room in your inventory before taking the Drakan emblem.")) return;
      player.setAttribute(CLOCK_ATTRIBUTE, { ...state, firstEmblemClaimed: true });
      castleRoomEmptied(player, CASTLE_ROOM.EMBLEM_ROOM);
      boxes.box(player, "You search the crate and find an emblem of House Drakan. You take it.", [ItemIdentifiers.DRAKAN_EMBLEM]); // p1 line 58358
      return;
    }
    if (event.objectId === 61752 && x === 2323 && y === 7386) {
      event.handled = true;
      if (!giveInventoryItem(player, ItemIdentifiers.SMALL_CLOCK_HAND, "Make room in your inventory before taking the small clock hand.")) return;
      castleRoomEmptied(player, CASTLE_ROOM.SOUTH_OF_THRONE);
      boxes.box(player, "You search the shelves and find a small clock hand. You take it.", [ItemIdentifiers.SMALL_CLOCK_HAND]); // p1 line 56166
      return;
    }
    if (event.objectId === 61751 && x === 2466 && y === 7370) {
      event.handled = true;
      if (!giveInventoryItem(player, ItemIdentifiers.LARGE_CLOCK_HAND, "Make room in your inventory before taking the large clock hand.")) return;
      castleRoomEmptied(player, CASTLE_ROOM.VANESCULA_STUDY);
      boxes.box(player, "You search the crate and find a large clock hand. You take it.", [ItemIdentifiers.LARGE_CLOCK_HAND]); // p1 line 59306
      return;
    }
    const side = event.objectId === 61656 && x === 2344 && y === 7372 ? "west" :
      event.objectId === 61657 && x === 2350 && y === 7372 ? "east" : null;
    if (side) {
      event.handled = true;
      if (state[side]?.installed) promptClock(player, side);
      else player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0,
        `It's a very old and ornate grandfather clock, but the ${CASTLE_CLOCKS[side].missing} hand is missing.`)));
      return;
    }
    if (event.objectId === 61662 && x === 2346 && y === 7372) {
      event.handled = true;
      api.sendMultiChatboxPrompt(player, "A large map hangs above the fireplace.",
        "Inspect the map.", () => player.getPacketSender().sendInterface(CASTLE_MAP_INTERFACE),
        "Search the fireplace.", () => searchDiningFireplace(player));
    }
  }
  function handleClockHandOnClock(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE || event.location?.z !== 0) return;
    const side = event.objectId === 61656 && event.location.x === 2344 && event.location.y === 7372 ? "west" :
      event.objectId === 61657 && event.location.x === 2350 && event.location.y === 7372 ? "east" : null;
    const itemId = event.itemId;
    const expectedItem = side === "west" ? ItemIdentifiers.SMALL_CLOCK_HAND :
      side === "east" ? ItemIdentifiers.LARGE_CLOCK_HAND : null;
    if (!side || itemId !== expectedItem) return;
    event.handled = true;
    const inventory = player.getInventory();
    if (!inventory.contains(itemId)) return;
    const state = player.getAttribute(CLOCK_ATTRIBUTE) ?? { west: {}, east: {}, emblem: false };
    if (state[side]?.installed) {
      player.sendMessage("A clock hand is already fitted there.");
      return;
    }
    inventory.deleteNumber(itemId, 1);
    player.setAttribute(CLOCK_ATTRIBUTE, { ...state, [side]: { ...(state[side] ?? {}), installed: true } });
    syncCastleClocks(player);
    player.getPacketSender().sendSound(50, 1, 0);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, itemId, "You replace the missing clock hand."))
      .add(new ActionDialogue(1, { execute: () => promptClock(player, side) })));
  }

  function promptGalleryChest(player) {
    const state = player.getAttribute(GALLERY_CHEST_ATTRIBUTE) ?? { step: 0, solved: false, key: false };
    const solution = ["right", "down", "right", "left", "left"];
    if (state.step >= solution.length) {
      player.setAttribute(GALLERY_CHEST_ATTRIBUTE, { ...state, solved: true });
      syncGalleryChestVarbit(player);
      player.sendMessage("The chest's arrow mechanism clicks open. Search it for the crescent moon key.");
      return;
    }
    const options = ["Up", "Right", "Down", "Left"];
    const callbacks = options.map((label) => () => {
      const direction = label.toLowerCase();
      const current = player.getAttribute(GALLERY_CHEST_ATTRIBUTE) ?? { step: 0, solved: false, key: false };
      if (direction !== solution[current.step]) {
        player.setAttribute(GALLERY_CHEST_ATTRIBUTE, { ...current, step: 0, solved: false });
        player.sendMessage("The arrows click back to their starting positions. The chest puzzle resets.");
        return;
      }
      const step = current.step + 1;
      player.setAttribute(GALLERY_CHEST_ATTRIBUTE, { ...current, step, solved: step === solution.length });
      syncGalleryChestVarbit(player);
      if (step === solution.length) {
        player.sendMessage("The chest's arrow mechanism clicks open. Search it for the crescent moon key.");
      } else {
        player.sendMessage(`One arrow locks into place (${step} of ${solution.length}).`);
        promptGalleryChest(player);
      }
    });
    const pairs = [];
    options.forEach((label, index) => pairs.push(label, callbacks[index]));
    api.sendMultiChatboxPrompt(player, `Chest arrows (${state.step + 1} of ${solution.length})`, ...pairs);
  }

  function handleGalleryChest(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      event.objectId !== 61681 || event.location?.x !== 2379 || event.location?.y !== 7372 || event.location?.z !== 0) return;
    event.handled = true;
    const state = player.getAttribute(GALLERY_CHEST_ATTRIBUTE) ?? { step: 0, solved: false, key: false };
    if (!state.solved) {
      promptGalleryChest(player);
      return;
    }
    if (hasItem(player, ItemIdentifiers.CRESCENT_MOON_KEY)) {
      player.sendMessage("You already have the crescent moon key.");
      return;
    }
    if (!giveInventoryItem(player, ItemIdentifiers.CRESCENT_MOON_KEY, "Make room in your inventory before taking the crescent moon key.")) return;
    player.setAttribute(GALLERY_CHEST_ATTRIBUTE, { ...state, key: true });
    castleRoomEmptied(player, CASTLE_ROOM.GALLERY);
    boxes.box(player, "You unlock the chest and find a key with the symbol of a crescent moon on it. You take it.", [ItemIdentifiers.CRESCENT_MOON_KEY]); // p1 line 64066
  }

  /**
   * The old cog stays behind when the player teleports out before the drawbridge is repaired (Wiki, The Blood Moon Rises);
   * it lies where it was found again (rsprox 239/4288, tick 18490), and the doors on the way there stay unlocked.
   */
  function leaveCogBehind({ player }) {
    if (!player || ![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player)) || isInVampyriumRealm(player)) return;
    const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    if (hunt.drawbridgeRepaired || !hunt.chapelPuzzleSolved || !hunt.jovkaiDoorUnlocked) return;
    const inventory = player.getInventory();
    inventory.deleteNumber(HUNT_ITEMS.oldCog, inventory.getAmount(HUNT_ITEMS.oldCog));
  }

  function syncHuntGroundItems(event) {
    const player = event?.player ?? event;
    if (!player ||
      ![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player))) return;
    const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    const manager = api.getItemOnGroundManager();
    if (!manager?.registerLocation) return;
    const area = player.getPrivateArea?.() ?? null;
    const drops = [
      { id: HUNT_ITEMS.crank, tile: new Location(2603, 7847, 0), claimed: hunt.bankCrank || ownsAny(player, HUNT_ITEMS.crank) },
      { id: HUNT_ITEMS.toothHalf, tile: new Location(2600, 7845, 0), claimed: hasItem(player, HUNT_ITEMS.myrmelKey) },
      { id: HUNT_ITEMS.loopHalf, tile: new Location(2588, 7816, 0), claimed: hasItem(player, HUNT_ITEMS.myrmelKey) },
      { id: HUNT_ITEMS.bucket, tile: new Location(2596, 7833, 0), claimed: hasItem(player, HUNT_ITEMS.bucket) || hasItem(player, HUNT_ITEMS.bucketWater) },
      { id: HUNT_ITEMS.trapdoorKey, tile: new Location(2619, 7812, 0), claimed: hunt.trapdoorUnlocked || hasItem(player, HUNT_ITEMS.trapdoorKey) },
      { id: HUNT_ITEMS.oldCog, tile: new Location(2582, 7817, 0), claimed: hunt.drawbridgeRepaired || hasItem(player, HUNT_ITEMS.oldCog), enabled: hunt.chapelPuzzleSolved === true },
    ];
    for (const { id, tile, claimed, enabled = true } of drops) {
      if (!enabled) continue;
      if (claimed || hasItem(player, id) || manager.getGroundItem(player.getUsername(), id, tile, area)) continue;
      manager.registerLocation(player, new Item(id, 1), tile);
    }
  }

  function handleBloodHuntDoorToggle(event) {
    const player = event?.player;
    const { x, y, z } = event?.location ?? {};
    if (!player || quest.isComplete(player) || ![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player)) ||
      z !== 0) return;
    const state = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    const inventory = player.getInventory();
    const id = event.objectId;
    const doors = [
      { x: 2612, y: 7853, ids: [ObjectIdentifiers.VITUR_DOOR], item: HUNT_ITEMS.viturKey, flag: "viturManorDoor", varbit: HUNT_DOOR_VARBITS.viturManorDoor, name: "The Vitur manor is locked. Find the key in the bookcase north-west of the crank." },
      { x: 2612, y: 7852, ids: [ObjectIdentifiers.VITUR_DOOR_2], item: HUNT_ITEMS.viturKey, flag: "viturManorDoor", varbit: HUNT_DOOR_VARBITS.viturManorDoor, name: "The door is locked. You need the Vitur key." },
      { x: 2598, y: 7843, ids: [ObjectIdentifiers.VITUR_DOOR_4], item: HUNT_ITEMS.viturKey, flag: "foodShopDoorUnlocked", varbit: HUNT_DOOR_VARBITS.foodShopDoorUnlocked, name: "The door is locked. You need the Vitur key." },
      { x: 2590, y: 7818, ids: [61840, ObjectIdentifiers.CHAINED_DOOR], item: HUNT_ITEMS.boltCutters, flag: "chainCut", varbit: HUNT_DOOR_VARBITS.chainCut, consume: true, name: "The clothes-shop door is chained shut. You need bolt cutters.", success: ["You cut the chain on the door using the bolt cutters.", "Seeing no further use for the bolt cutters, you discard them."] },
      { x: 2599, y: 7826, ids: [ObjectIdentifiers.MYRMEL_DOOR], item: HUNT_ITEMS.myrmelKey, flag: "pubDoorUnlocked", varbit: HUNT_DOOR_VARBITS.pubDoorUnlocked, name: "The pub door is locked. Join the two halves of the key to make a Myrmel key." },
      { x: 2614, y: 7814, ids: [ObjectIdentifiers.SHADUM_DOOR_3], item: HUNT_ITEMS.shadumKey, flag: "shadumDoorUnlocked", varbit: HUNT_DOOR_VARBITS.shadumDoorUnlocked, name: "The house is locked. The barrel in the Myrmel pub may hold a key." },
      { x: 2580, y: 7812, ids: [ObjectIdentifiers.JOVKAI_DOOR], item: HUNT_ITEMS.jovkaiKey, flag: "jovkaiDoorUnlocked", varbit: HUNT_DOOR_VARBITS.jovkaiDoorUnlocked, name: "The smithy is locked. Search the altar chest for its key." },
      { x: 2580, y: 7835, ids: [ObjectIdentifiers.MYRMEL_DOOR_3], item: HUNT_ITEMS.myrmelKey, flag: "bankDoorUnlocked", varbit: HUNT_DOOR_VARBITS.bankDoorUnlocked, name: "The bank door needs the Myrmel key." },
      { x: 2580, y: 7832, ids: [61854, 61855], flag: "innerBankDoorUnlocked", varbit: HUNT_DOOR_VARBITS.innerBankDoorUnlocked, name: "The bank gate is securely locked. Operate the crank base inside first.", extra: () => Boolean(state.bankCrank) },
      { x: 2579, y: 7830, ids: [HUNT_TRAPDOOR_ID], item: HUNT_ITEMS.trapdoorKey, flag: "trapdoorUnlocked", varbit: HUNT_DOOR_VARBITS.trapdoorUnlocked, consume: true, name: "The trapdoor is locked. Find its key and operate the bank crank.", extra: () => Boolean(state.bankCrank) },
      // rsprox 4288 tick 14760: a chat line while the crank has not released it.
      { x: 2587, y: 7857, ids: [ObjectIdentifiers.DOOR_839], flag: "fancyHouseDoorUnlocked", varbit: HUNT_DOOR_VARBITS.fancyHouseDoorUnlocked, name: "The door is securely locked, but perhaps you can find some way nearby to unlock it.", extra: () => Number(state.crankTurns) >= 10 },
      { x: 2581, y: 7842, ids: [ObjectIdentifiers.DOOR_842], flag: "chapelBackDoorUnlocked", varbit: HUNT_DOOR_VARBITS.chapelBackDoorUnlocked, name: "The chapel door is locked. Solve the chest puzzle first.", extra: () => Boolean(state.chapelPuzzleSolved), success: "You unlock the door." },
    ];
    const door = doors.find((entry) => entry.x === x && entry.y === y && entry.ids.includes(id));
    if (!door) return;
    if (state[door.flag]) return;
    if ((door.item !== undefined && !inventory.contains(door.item)) || (door.extra && !door.extra())) {
      event.handled = true;
      player.sendMessage(door.name);
      return;
    }
    if (door.consume && door.item !== undefined) inventory.deleteNumber(door.item, 1);
    player.setAttribute(HUNT_ATTRIBUTE, { ...state, [door.flag]: true });
    player.getPacketSender().sendVarbit(door.varbit, 1);
    if (door.flag === "trapdoorUnlocked") {
      // rsprox 4288, tick 15614: this click only unlocks it. The next one climbs through (tick 15616).
      event.handled = true;
      player.sendMessage("You unlock the trapdoor using the trapdoor key.");
      player.sendMessage("Seeing no further use for the trapdoor key, you discard it.");
      player.getPacketSender().sendSound?.(TRAPDOOR_UNLOCK_SOUND, 1, 0);
    } else if (door.success) { for (const line of [].concat(door.success)) player.sendMessage(line); }
    else if (door.item !== undefined) player.sendMessage(`You unlock the door using the ${door.flag === "viturManorDoor" || door.flag === "foodShopDoorUnlocked" ? "Vitur" : door.flag === "pubDoorUnlocked" || door.flag === "bankDoorUnlocked" ? "Myrmel" : door.flag === "shadumDoorUnlocked" ? "Shadum" : "Jovkai"} key.`);
  }

  function syncBloodHuntDoorOnLogin(event) {
    const player = event?.player ?? event;
    if (!player) return;
    const state = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    // Early versions recorded the chain as cut before the scene varbit was updated and
    // left the single-use cutters in the backpack. Reconcile that saved state to the
    // captured result (the chain is gone and the cutters are discarded).
    if (state.chainCut) {
      const inventory = player.getInventory?.();
      if (inventory?.contains?.(HUNT_ITEMS.boltCutters)) inventory.deleteNumber(HUNT_ITEMS.boltCutters, 1);
    }
    for (const [flag, varbit] of Object.entries(HUNT_DOOR_VARBITS)) {
      player.getPacketSender().sendVarbit(varbit, state[flag] ? 1 : 0);
    }
    const savedCrankTurns = state.bankCrankStarted ? state.bankCrankTurns : state.crankTurns;
    player.getPacketSender().sendVarbit(HUNT_CRANK_PROGRESS_VARBIT, Math.min(10, Number(savedCrankTurns) || 0));
    player.getPacketSender().sendVarbit(HUNT_CRANK_PROGRESS_CACHED_VARBIT, Math.min(10, Number(savedCrankTurns) || 0));
    player.getPacketSender().sendVarbit(HUNT_DOOR_VARBITS.innerBankDoorUnlocked, state.bankCrank ? 1 : 0);
    player.getPacketSender().sendVarbit(15485, state.drawbridgeRepaired ? 1 : 0);
    player.getPacketSender().sendVarbit(15603, state.pursuitStarted ? 1 : 0);
    if ([STAGE.BLOOD_HUNT, STAGE.PREPARATIONS].includes(stage(player))) {
      player.getPacketSender().sendVarbit(15565, state.suppliesClaimed ? 0 : 1);
    } else if (stage(player) === STAGE.CASTLE) {
      // Set when the kitchen chest's lock melts (rsprox 4288 line 73133) and held through the castle: 4288 only
      // clears it at the hunt's hand-over (line 202275).
      player.getPacketSender().sendVarbit(15565, castleStory(player).newMoon?.kitchenChestUnlocked ? 1 : 0);
    }
    if (stage(player) === STAGE.BLOOD_HUNT) {
      player.getPacketSender().sendVarbit(15464, nativeStage(STAGE.BLOOD_HUNT, player));
    }
  }


  function handleBloodHuntObjects(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player)) return;
    const { x, y, z } = event.location ?? {};
    if (z !== 0) return;
    const ids = [event.objectId, event.definition?.id];
    const isTrapdoor = x === 2579 && y === 7830 && ids.includes(HUNT_TRAPDOOR_ID);
    const huntActive = [STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player));
    if (!huntActive) {
      if (isTrapdoor) {
        event.handled = true;
        player.sendMessage("The tunnel is sealed. The Blood Hunt is not underway.");
      }
      return;
    }
    const state = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    const inventory = player.getInventory();
    const has = (itemId) => inventory.contains(itemId);
    const locked = (message) => { event.handled = true; player.sendMessage(message); };
    if (x === 2612 && y === 7853 && !has(HUNT_ITEMS.viturKey)) return locked("The Vitur manor is locked. Find the key in the bookcase north-west of the crank.");
    if ((x === 2612 && y === 7852 || x === 2598 && y === 7843) && !has(HUNT_ITEMS.viturKey)) return locked("The door is locked. You need the Vitur key.");
    if (x === 2599 && y === 7826 && !has(HUNT_ITEMS.myrmelKey)) return locked("The pub door is locked. Join the two halves of the key to make a Myrmel key.");
    if (x === 2614 && y === 7814 && !has(HUNT_ITEMS.shadumKey)) return locked("The house is locked. The barrel in the Myrmel pub may hold a key.");
    if (x === 2580 && y === 7812 && !has(HUNT_ITEMS.jovkaiKey)) return locked("The smithy is locked. Search the altar chest for its key.");
    if (x === 2580 && y === 7835 && !has(HUNT_ITEMS.myrmelKey)) return locked("The bank door needs the Myrmel key.");
    if (x === 2582 && y === 7834) {
      const ids = [event.objectId, event.definition?.id];
      if (!ids.includes(ObjectIdentifiers.CRANK_BASE_2) ||
        (event.option !== undefined && String(event.option).toLowerCase() !== "operate")) return;
      event.handled = true;
      if (state.bankCrank) { player.sendMessage("The bank crank has already released the inner gate."); return; }
      if (!has(HUNT_ITEMS.trapdoorKey)) { player.sendMessage("The bank crank needs the trapdoor key from the Shadum house."); return; }
      let turns = Number(state.bankCrankTurns) || 0;
      if (!state.bankCrankStarted) {
        if (!has(HUNT_ITEMS.crank)) { player.sendMessage("The bank crank needs its wheel."); return; }
        turns = 0;
      }
      turns = Math.min(10, turns + 1);
      const complete = turns === 10;
      player.setAttribute(HUNT_ATTRIBUTE, { ...state, bankCrankStarted: true,
        bankCrankTurns: turns, bankCrank: complete,
        ...(complete ? { innerBankDoorUnlocked: true } : {}) });
      if (complete) inventory.deleteNumber(HUNT_ITEMS.crank, 1);
      player.getPacketSender().sendVarbit(HUNT_CRANK_PROGRESS_VARBIT, turns);
      player.getPacketSender().sendVarbit(HUNT_CRANK_PROGRESS_CACHED_VARBIT, turns);
      if (complete) {
        player.getPacketSender().sendVarbit(HUNT_DOOR_VARBITS.innerBankDoorUnlocked, 1);
        // p1 lines 98876-98878: two chat lines, as recorded.
        player.sendMessage("The crank wheel won't budge any further and you hear a click as something nearby unlocks.");
        player.sendMessage("Seeing no further use for the crank wheel, you discard it.");
      } else if (turns === 1) player.sendMessage("<col=ff3045>You insert the crank wheel and start turning it... Better keep cranking!</col>"); // p1 line 98778
      syncBloodHuntPursuer(player);
      return;
    }
    if (x === 2579 && y === 7830) {
      if (!isTrapdoor || String(event.option ?? "").toLowerCase() !== "climb-through") return;
      if (!state.bankCrank || !state.trapdoorUnlocked) return locked("The trapdoor is locked. Find its key and finish operating the bank crank.");
      event.handled = true;
      const crossing = { player, entry: HUNT_TRAPDOOR_CROSSING, handled: false };
      api.emitCustomEvent("loc-teleports:travel", crossing);
      if (!crossing.handled) player.moveTo(new Location(...HUNT_TRAPDOOR_CROSSING.to));
      return;
    }
    if (x === 2588 && y === 7855) {
      const ids = [event.objectId, event.definition?.id];
      if (!ids.includes(ObjectIdentifiers.CRANK_BASE) ||
        (event.option !== undefined && String(event.option).toLowerCase() !== "operate")) return;
      event.handled = true;
      if (!inventory.contains(HUNT_ITEMS.crank)) { player.sendMessage("The crank base needs its wheel."); return; }
      const turns = Math.min(10, (Number(state.crankTurns) || 0) + 1);
      const unlocked = turns === 10;
      player.setAttribute(HUNT_ATTRIBUTE, { ...state, crankStarted: true, crankTurns: turns,
        ...(unlocked ? { fancyHouseDoorUnlocked: true } : {}) });
      player.getPacketSender().sendVarbit(HUNT_CRANK_PROGRESS_VARBIT, turns);
      player.getPacketSender().sendVarbit(HUNT_CRANK_PROGRESS_CACHED_VARBIT, turns);
      if (unlocked) {
        player.getPacketSender().sendVarbit(HUNT_DOOR_VARBITS.fancyHouseDoorUnlocked, 1);
        player.sendMessage("The crank wheel won't budge any further and you hear a click as something nearby unlocks.");
      } else if (turns === 1) {
        player.setAttribute(HUNT_ATTRIBUTE, { ...player.getAttribute(HUNT_ATTRIBUTE), pursuitStarted: true,
          pursuitSpawn: "crank" });
        player.getPacketSender().sendVarbit(15603, 1);
        player.sendMessage("<col=ff3045>You insert the crank wheel and start turning it... Better keep cranking!</col>"); // p1 line 91898
      }
      syncBloodHuntPursuer(player);
      return;
    }
    if (x === 2585 && y === 7861) {
      event.handled = true;
      if (inventory.contains(HUNT_ITEMS.viturKey) || inventory.contains(HUNT_ITEMS.dustyBook)) {
        boxes.box(player, "There's nothing more to find here."); // rsprox 4288 tick 14901
        return;
      }
      if (inventory.getFreeSlots() < 1) {
        player.sendMessage(NO_ROOM);
        return;
      }
      inventory.adds(HUNT_ITEMS.dustyBook, 1);
      boxes.box(player, "The bookshelf contains a number of dusty looking books, one of which catches your eye. You take the book from the shelf.", [HUNT_ITEMS.dustyBook]); // p1 line 92550
      return;
    }
    if (x === 2580 && y === 7848 && ids.includes(HUNT_CHAPEL_ALTAR_ID)) {
      event.handled = true;
      api.sendMultiChatboxPrompt(player, "This altar seems dedicated to a very specific type of prayer...",
        "Pray to the altar.", () => prayAtHuntChapelAltar(player),
        "Do nothing.", () => {});
      return;
    }
    if (x === 2616 && y === 7855) {
      event.handled = true;
      if (!inventory.contains(HUNT_ITEMS.viturKey)) { player.sendMessage("The shed lock needs the Vitur key."); return; }
      // p1 lines 94330-94363: the lock line, then the lock itself.
      if (!state.shedOpen) boxes.box(player, "The shed has a combination lock holding it shut...", [], () => huntShedLock.open(player));
      else if (!inventory.contains(HUNT_ITEMS.boltCutters)) inventory.adds(HUNT_ITEMS.boltCutters, 1);
      return;
    }
    if (x === 2591 && y === 7825) {
      if (!event.itemId && !event.usedItemId) return;
      const itemId = event.itemId ?? event.usedItemId;
      if (itemId !== HUNT_ITEMS.bucket) return;
      event.handled = true;
      if (!inventory.contains(HUNT_ITEMS.bucket)) return;
      inventory.deleteNumber(HUNT_ITEMS.bucket, 1);
      inventory.adds(HUNT_ITEMS.bucketWater, 1);
      player.sendMessage("You fill the bucket with water from the well.");
      return;
    }
    if (x === 2592 && y === 7833 && event.itemId === HUNT_ITEMS.bucketWater) {
      event.handled = true;
      if (!inventory.contains(HUNT_ITEMS.bucketWater)) return;
      inventory.deleteNumber(HUNT_ITEMS.bucketWater, 1);
      inventory.adds(HUNT_ITEMS.shadumKey, 1);
      boxes.box(player, "You fill the barrel with water. As the water rises, a key floats to the top. You take it.", [HUNT_ITEMS.shadumKey]); // p1 line 97661
      return;
    }
    if (x === 2576 && y === 7846) {
      event.handled = true;
      if (!state.trapdoorUnlocked || !state.bankCrank) { player.sendMessage("The chest is below the bank. Operate the crank and enter through the unlocked trapdoor first."); return; }
      if (!state.chestOpen) huntChestLock.open(player);
      else if (!inventory.contains(HUNT_ITEMS.jovkaiKey)) inventory.adds(HUNT_ITEMS.jovkaiKey, 1);
      return;
    }
  }

  /** Ours: the one recording drains 94 -> 71 points, taken here as a quarter of the points left, rounded down. */
  function prayAtHuntChapelAltar(player) {
    const skills = player.getSkillManager();
    const points = skills.getCurrentLevel(Skill.PRAYER);
    skills.setCurrentLevel(Skill.PRAYER, points - Math.floor(points / 4), true);
    player.performAnimation(new Animation(HUNT_CHAPEL_ALTAR_PRAY.anim));
    player.getPacketSender().sendSound(HUNT_CHAPEL_ALTAR_PRAY.sound, 1, 0);
    player.sendMessage(HUNT_CHAPEL_ALTAR_PRAY.message);
  }

  function routeBloodHuntObjects(event) {
    const player = event?.player;
    if (!player || ![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player))) return;
    const location = event.object?.getLocation?.() ?? event.object?.location ?? {};
    const x = location.getX?.() ?? location.x;
    const y = location.getY?.() ?? location.y;
    const z = location.getZ?.() ?? location.z;
    if (z !== 0) return;
    const source = event.sourceLocation ?? player.getLocation?.();
    const sourceX = source?.getX?.() ?? source?.x;
    const sourceY = source?.getY?.() ?? source?.y;
    const ids = [event.objectId, event.definition?.id];
    const hunt = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
    if (ids.includes(HUNT_TRAPDOOR_ID) && x === 2579 && y === 7830 &&
      hunt.trapdoorUnlocked && hunt.bankCrank &&
      Number.isFinite(sourceX) && Number.isFinite(sourceY) &&
      Math.max(Math.abs(sourceX - x), Math.abs(sourceY - y)) <= 1) {
      // The tunnel destination is blocked; resolve the gated climb from an adjacent tile.
      event.destination = { x: sourceX, y: sourceY, z: 0 };
      return;
    }
    if (ids.includes(ObjectIdentifiers.DOOR_839) && x === 2587 && y === 7857 &&
      sourceY < y && Number(hunt.crankTurns) >= 10 && hunt.pursuitStarted) {
      player.setAttribute(HUNT_ATTRIBUTE, { ...hunt, pursuitStarted: false, pursuitSpawn: null });
      player.getPacketSender?.().sendVarbit(15603, 0);
      cleanupBloodHuntPursuer(player);
      return;
    }
    if (ids.includes(ObjectIdentifiers.JOVKAI_DOOR) && x === 2580 && [7811, 7812].includes(y) &&
      Number.isFinite(sourceX) && Number.isFinite(sourceY) &&
      Math.max(Math.abs(sourceX - x), Math.abs(sourceY - y)) <= 1 &&
      hasItem(player, HUNT_ITEMS.oldCog)) {
      player.setAttribute(HUNT_ATTRIBUTE, { ...hunt, pursuitStarted: true, pursuitSpawn: "blacksmith" });
      player.getPacketSender?.().sendVarbit(15603, 1);
      syncBloodHuntPursuer(player);
      shots.playBeat(player, "blacksmith");
      return;
    }
    if (event.objectId === 61818 && x === 2585 && y === 7861) {
      event.destination = { x: 2584, y: 7862, z: 0 };
    }
  }

  function handleBloodHuntItemOnObject(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || ![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player))) return;
    const { x, y, z } = event.location ?? {};
    if (z !== 0) return;
    const itemId = event.itemId;
    const inventory = player.getInventory();
    if (x === HUNT_DRAWBRIDGE_MECHANISM_TILE.x && y === HUNT_DRAWBRIDGE_MECHANISM_TILE.y &&
      [event.objectId, event.definition?.id].includes(HUNT_DRAWBRIDGE_MECHANISM_ID) &&
      itemId === HUNT_ITEMS.oldCog) {
      event.handled = true;
      const state = player.getAttribute(HUNT_ATTRIBUTE) ?? {};
      if (state.drawbridgeRepaired) {
        player.sendMessage("The drawbridge mechanism is already repaired.");
        return;
      }
      if (!inventory.contains(HUNT_ITEMS.oldCog)) return;
      inventory.deleteNumber(HUNT_ITEMS.oldCog, 1);
      player.setAttribute(HUNT_ATTRIBUTE, { ...state, drawbridgeRepaired: true, cogHandedIn: true });
      player.getPacketSender().sendVarbit(HUNT_FOUND_COG_VARBIT, 1);
      startTranscript(api, player, NpcIdentifiers.VANESCULA_DRAKAN_10, PAGE,
        "blood-hunt-crossing-the-bridge");
      return;
    }
    if (x === 2591 && y === 7825 && itemId === HUNT_ITEMS.bucket) {
      handleBloodHuntObjects({ ...event, player, itemId });
    } else if (x === 2592 && y === 7833 && itemId === HUNT_ITEMS.bucketWater) {
      handleBloodHuntObjects({ ...event, player, itemId });
    }
  }

  function handleBloodHuntItemOnItem(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || ![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player))) return;
    const pair = new Set([event.usedItemId, event.usedWithItemId]);
    const inventory = player.getInventory();
    if (pair.has(HUNT_ITEMS.toothHalf) && pair.has(HUNT_ITEMS.loopHalf)) {
      event.handled = true;
      if (!inventory.contains(HUNT_ITEMS.toothHalf) || !inventory.contains(HUNT_ITEMS.loopHalf)) return;
      inventory.deleteNumber(HUNT_ITEMS.toothHalf, 1);
      inventory.deleteNumber(HUNT_ITEMS.loopHalf, 1);
      inventory.adds(HUNT_ITEMS.myrmelKey, 1);
      boxes.box(player, "You join the two halves of the key together.", [HUNT_ITEMS.myrmelKey]); // p1 line 95641
    }
  }

  function readDustyBook(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || ![STAGE.ESCAPE, STAGE.BLOOD_HUNT].includes(stage(player)) ||
      event.itemId !== HUNT_ITEMS.dustyBook) return;
    event.handled = true;
    if (!player.getInventory().contains(HUNT_ITEMS.dustyBook)) return;
    player.getInventory().deleteNumber(HUNT_ITEMS.dustyBook, 1);
    if (!player.getInventory().contains(HUNT_ITEMS.viturKey)) {
      player.getInventory().adds(HUNT_ITEMS.viturKey, 1);
    } else {
      player.sendMessage("You already have the key marked with the Vitur crest.");
      return;
    }
    player.setAttribute(HUNT_ATTRIBUTE, { ...(player.getAttribute(HUNT_ATTRIBUTE) ?? {}), readBook: true });
    boxes.box(player, "As you open the book, a key falls out. With the pages looking too far aged to read anyway, you discard the book in favour of the key.", [HUNT_ITEMS.dustyBook, HUNT_ITEMS.viturKey]); // p1 line 92648
  }

  function readCastleLabNotes(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      event.itemId !== CASTLE_LAB_NOTES || !hasItem(player, CASTLE_LAB_NOTES)) return;
    event.handled = true;
    const packet = player.getPacketSender();
    const lines = [
      "", "", "", "New development: Appears pretty much all substances",
      "have some level of haemalchemic potential. Will refer to",
      "this as HP. Value is negligible for most substances, but",
      "small number of magical materials offer potential.",
      "Further tests needed. Will prepare suitable devices.", "", "", "", "",
    ];
    packet.sendInterface(291);
    lines.forEach((line, index) => packet.sendString(line, (291 << 16) | (5 + index)));
  }

  // The castle's ancient symbol, plus the older 11181 symbol saves may already hold from before this change.
  const CASTLE_SYMBOL_IDS = Object.freeze([ItemIdentifiers.ANCIENT_SYMBOL_3, ItemIdentifiers.ANCIENT_SYMBOL]);

  /** The bare symbol on the empty mount: wrong size, but its prongs line up (rsprox 4288 line 143536). */
  function handleSymbolOnMount(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      !CASTLE_SYMBOL_IDS.includes(event.itemId)) return;
    const { x, y, z } = event.location ?? {};
    if (x !== 2543 || y !== 7361 || z !== 0) return;
    event.handled = true;
    boxes.box(player,
      "You try to place the symbol on the mount, but it's completely the wrong size. However, some prongs on the back of the symbol do appear to line up with some slots in the mount itself.",
      [event.itemId]);
  }

  /** The bare ancient shield on the empty mount: near enough to try, not enough to sit (rsprox 4288 ticks 13914, 13921; the "bit" is live's). */
  function handleBareShieldOnMount(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      event.itemId !== ItemIdentifiers.ANCIENT_SHIELD) return;
    const { x, y, z } = event.location ?? {};
    if (x !== 2543 || y !== 7361 || z !== 0) return;
    // The mount itself (multiloc 61698, placed empty form 61699), not any other object on that tile.
    const mountId = event.objectId ?? event.object?.getId?.() ?? event.definition?.id;
    if (mountId !== 61698 && mountId !== 61699) return;
    if (player.getAttribute(SOLID_KEY_ATTRIBUTE)?.mounted) return;
    event.handled = true;
    boxes.box(player,
      "You try to place the shield on the mount. It almost fits, bit it doesn't quite sit in place properly.",
      [event.itemId]);
  }

  function handleAncientShieldAssembly(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const pair = new Set([event.usedItemId, event.usedWithItemId]);
    const symbolId = CASTLE_SYMBOL_IDS.find((id) => pair.has(id));
    if (!symbolId || !pair.has(ItemIdentifiers.ANCIENT_SHIELD)) return;
    event.handled = true;
    const inventory = player.getInventory();
    const heldSymbol = CASTLE_SYMBOL_IDS.find((id) => inventory.contains(id));
    if (!heldSymbol || !inventory.contains(ItemIdentifiers.ANCIENT_SHIELD)) return;
    inventory.deleteNumber(heldSymbol, 1);
    inventory.deleteNumber(ItemIdentifiers.ANCIENT_SHIELD, 1);
    if (!inventory.adds(ItemIdentifiers.SHIELD_WITH_SYMBOL, 1)) {
      inventory.adds(heldSymbol, 1);
      inventory.adds(ItemIdentifiers.ANCIENT_SHIELD, 1);
      player.sendMessage("Make room for the shield with symbol.");
      return;
    }
    player.setAttribute(SOLID_KEY_ATTRIBUTE, { ...(player.getAttribute(SOLID_KEY_ATTRIBUTE) ?? {}), assembled: true });
    boxes.box(player, "The symbol perfectly attaches to the shield.", [ItemIdentifiers.SHIELD_WITH_SYMBOL]); // p1 line 84086
  }

  function handleMountShield(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      event.itemId !== ItemIdentifiers.SHIELD_WITH_SYMBOL) return;
    const { x, y, z } = event.location ?? {};
    if (x !== 2543 || y !== 7361 || z !== 0) return;
    event.handled = true;
    const state = player.getAttribute(SOLID_KEY_ATTRIBUTE) ?? { shield: false, mounted: false, key: false };
    if (state.mounted) {
      player.sendMessage("The shield is already mounted.");
      return;
    }
    if (!state.assembled || !player.getInventory().contains(ItemIdentifiers.SHIELD_WITH_SYMBOL)) {
      player.sendMessage("The shield is missing its ancient symbol.");
      return;
    }
    player.getInventory().deleteNumber(ItemIdentifiers.SHIELD_WITH_SYMBOL, 1);
    player.setAttribute(SOLID_KEY_ATTRIBUTE, { ...state, mounted: true });
    player.getPacketSender().sendVarbit(CASTLE_SHIELD_MOUNT_VARBIT, 1);
    // p1 lines 85174-85185: Continue on the box asks to search the compartment.
    boxes.box(player, "You place the shield on the mount and a hidden compartment beneath it opens.", [ItemIdentifiers.SHIELD_WITH_SYMBOL],
      () => { if (!player.getInventory().contains(ItemIdentifiers.SOLID_KEY)) promptMountedShieldCompartment(player); });
  }

  function syncSolidKeyMountOnLogin({ player } = {}) {
    if (!player) return;
    const state = player.getAttribute(SOLID_KEY_ATTRIBUTE) ?? {};
    player.getPacketSender()?.sendVarbit?.(CASTLE_SHIELD_MOUNT_VARBIT, state.mounted ? 1 : 0);
  }

  function handleRefiner(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const { x, y, z } = event.location ?? {};
    const name = String(event.definition?.getName?.() ?? "").toLowerCase();
    if (name === "shelves" && x === 2513 && y === 7387 && z === 0) {
      event.handled = true;
      if (String(event.option ?? "").toLowerCase() !== "search") return;
      // p1 line 85945: the menu title and its five options; each take is its own box (lines 85960-86486).
      api.sendMultiChatboxPrompt(player, "There are various items on the shelves.",
        "Take a vial of water.", () => takeCastleLabSupply(player, ItemIdentifiers.VIAL_OF_WATER_6, 2,
          "You take a vial of water from the shelves."),
        "Take a vial of blood.", () => takeCastleLabSupply(player, ItemIdentifiers.VIAL_OF_BLOOD_5, 3,
          "You take a vial of blood from the shelves."),
        "Take a piece of pure essence.", () => takeCastleLabSupply(player, ItemIdentifiers.PURE_ESSENCE_4, 3,
          "You take a piece of pure essence from the shelves."),
        "Take a chunk of daeyalt ore.", () => takeCastleLabSupply(player, ItemIdentifiers.DAEYALT_ORE_3, 1,
          "You take a chunk of daeyalt ore from the shelves."),
        "Take nothing.", () => {});
      return;
    }
    if (name === "refiner" && x === 2520 && y === 7385 && z === 0) {
      if (String(event.option ?? "").toLowerCase() !== "inspect") return;
      event.handled = true;
      // rsprox 4288 tick 14029.
      boxes.box(player, "The equipment here looks to be for refining chemicals. There are two slots that you can presumably put things into.");
      return;
    }
    if (name !== "blood stockpile" || x !== 2535 || y !== 7385 || z !== 0) return;
    event.handled = true;
    const state = player.getAttribute(REFINER_ATTRIBUTE) ?? {};
    if (Number(state.total) !== LAB_BASIN_TARGET) {
      // Ours: live opens the way to the stockpile only at 53 (the door's click); no recording reaches it sooner.
      player.sendMessage("The stockpile is protected by the refiner. Bring the panel by the basin to 53 haemalchemic potential.");
      return;
    }
    player.setAttribute(REFINER_ATTRIBUTE, { ...state, destroyed: true });
    castleRoomEmptied(player, CASTLE_ROOM.STOCKPILE_STORAGE);
    const story = castleStory(player);
    player.setAttribute(CASTLE_STORY_ATTRIBUTE, { ...story, stockpileDestroyed: true });
    startTranscript(api, player, 0, PAGE, "escape-from-castle-drakan-destroying-the-blood-stockpile");
  }

  function takeCastleLabSupply(player, itemId, maximum, message) {
    const inventory = player.getInventory();
    const amount = inventory.getAmount?.(itemId) ?? (inventory.contains(itemId) ? 1 : 0);
    if (amount >= maximum) {
      player.sendMessage("You already have all you need from these shelves.");
      return;
    }
    if (!hasRoom(inventory, itemId)) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    inventory.adds(itemId, 1);
    boxes.box(player, message, [itemId]);
  }

  /**
   * The refiner's ingredients: how live names them and the value castle_drakan_refiner_item_1 shows while one waits in
   * the first slot (4288 ticks 14032-14264, p1 ticks 6087-6111; daeyalt ore is never placed first in a recording,
   * so its 4 is Ours).
   */
  const REFINER_INGREDIENTS = new Map([
    [ItemIdentifiers.VIAL_OF_WATER_6, { name: "a vial of water", slot: 1 }],
    [ItemIdentifiers.VIAL_OF_BLOOD_5, { name: "a vial of blood", slot: 2 }],
    [ItemIdentifiers.PURE_ESSENCE_4, { name: "a piece of pure essence", slot: 3 }],
    [ItemIdentifiers.DAEYALT_ORE_3, { name: "a chunk of daeyalt ore", slot: 4 }],
  ]);
  /** The pairs the recordings make and the haemalchemic potential each vial pours (the panel's steps). */
  const REFINER_MIXTURES = [
    [[ItemIdentifiers.VIAL_OF_WATER_6, ItemIdentifiers.PURE_ESSENCE_4], 6], // 4288 ticks 14036, 14161, 14264; p1 tick 6111
    [[ItemIdentifiers.VIAL_OF_BLOOD_5, ItemIdentifiers.VIAL_OF_WATER_6], 13], // 4288 tick 14259; p1 tick 6104
    [[ItemIdentifiers.VIAL_OF_BLOOD_5, ItemIdentifiers.PURE_ESSENCE_4], 17], // 4288 ticks 14217, 14222; p1 ticks 6092, 6098
    [[ItemIdentifiers.VIAL_OF_BLOOD_5, ItemIdentifiers.DAEYALT_ORE_3], 42], // 4288 tick 14040, poured 6 -> 48 on tick 14085
  ];
  const refinerMixture = (first, second) => REFINER_MIXTURES.find(([pair]) => pair.includes(first) && pair.includes(second) &&
    first !== second)?.[1];

  /**
   * An ingredient on the refiner: the first waits in its slot, a second one it mixes with comes back out as a chemical
   * vial. Ours: a pair no recording makes (water or essence with the ore) is left to the engine's default answer.
   */
  function handleRefinerMixture(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE || event.objectId !== 61709) return;
    const { x, y, z } = event.location ?? {};
    const ingredient = REFINER_INGREDIENTS.get(event.itemId);
    if (x !== 2520 || y !== 7385 || z !== 0 || !ingredient) return;
    const inventory = player.getInventory();
    if (!inventory.contains(event.itemId)) return;
    const state = player.getAttribute(REFINER_ATTRIBUTE) ?? {};
    const waiting = state.slot ?? 0;
    if (!waiting) {
      event.handled = true;
      inventory.deleteNumber(event.itemId, 1);
      player.setAttribute(REFINER_ATTRIBUTE, { ...state, slot: event.itemId });
      player.getPacketSender().sendVarbit(REFINER_SLOT_VARBIT, ingredient.slot);
      player.getPacketSender().sendSoundEffect(9499, 1, 0); // p1 tick 6085: on the place tick, with the box
      boxes.box(player, `You place ${ingredient.name} into the refiner.`, [event.itemId]);
      return;
    }
    if (waiting === event.itemId) {
      event.handled = true;
      // 4288 tick 14158 (water); the other ingredients' refusal follows its words (Ours).
      boxes.box(player, `You've already placed ${ingredient.name} into the refiner.`);
      return;
    }
    const value = refinerMixture(waiting, event.itemId);
    if (value === undefined) return;
    event.handled = true;
    inventory.deleteNumber(event.itemId, 1);
    inventory.adds(ItemIdentifiers.CHEMICAL_VIAL, 1);
    player.setAttribute(REFINER_ATTRIBUTE, { ...state, slot: 0, mixtures: [...(state.mixtures ?? []), value] });
    player.getPacketSender().sendVarbit(REFINER_SLOT_VARBIT, 0);
    player.getPacketSender().sendSoundEffect(9499, 1, 0); // p1 tick 6092
    player.getPacketSender().sendSoundEffect(2195, 1, 20); // p1 tick 6092, delay 20
    boxes.box(player, `You place ${ingredient.name} into the refiner. After a moment, a slot opens with a chemical vial in it. You take it.`,
      [event.itemId, ItemIdentifiers.CHEMICAL_VIAL]);
  }

  /**
   * A chemical vial on the lab basin adds its potential to the panel: 53 clicks the door, past 53 it overflows back to 0
   * (4288 ticks 14065-14270, p1 ticks 6118-6129). Ours: the vials pour in the order they were made, since every chemical
   * vial is one item here (live keeps each one's value; p1 pours them out of order).
   */
  function handleRefinerVial(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE ||
      event.itemId !== ItemIdentifiers.CHEMICAL_VIAL || event.objectId !== 61707) return;
    const { x, y, z } = event.location ?? {};
    if (x !== 2518 || y !== 7389 || z !== 0) return;
    const state = player.getAttribute(REFINER_ATTRIBUTE) ?? {};
    const queued = state.mixtures ?? [];
    const current = Number(state.total) || 0;
    if (!queued.length || current === LAB_BASIN_TARGET || !player.getInventory().contains(ItemIdentifiers.CHEMICAL_VIAL)) return;
    event.handled = true;
    player.getInventory().deleteNumber(ItemIdentifiers.CHEMICAL_VIAL, 1);
    const [value, ...mixtures] = queued;
    const poured = current + value;
    const total = poured > LAB_BASIN_TARGET ? 0 : poured;
    player.setAttribute(REFINER_ATTRIBUTE, { ...state, mixtures, total });
    // The overflow shows the sum for a moment before the reset, both on one tick (4288 tick 14167).
    if (poured > LAB_BASIN_TARGET) player.getPacketSender().sendVarbit(LAB_BASIN_VARBIT, poured);
    player.getPacketSender().sendVarbit(LAB_BASIN_VARBIT, total);
    if (total === LAB_BASIN_TARGET) castleRoomEmptied(player, CASTLE_ROOM.LABORATORY);
    boxes.box(player, poured > LAB_BASIN_TARGET
      ? `You pour the potion into the basin, but it violently overflows and the panel next to it updates to read 0/${LAB_BASIN_TARGET} HP.`
      : total === LAB_BASIN_TARGET
        ? "You pour the potion into the basin and hear a click come from the nearby door as you do so."
        : `You pour the potion into the basin and the panel next to it updates to read ${total}/${LAB_BASIN_TARGET} HP.`,
      [ItemIdentifiers.CHEMICAL_VIAL]);
  }

  /** The lab's panel, the refiner's slot and the chapel's basins, as the saved puzzles left them. */
  function syncCastlePuzzleVarbitsOnLogin({ player } = {}) {
    if (!player || quest.isComplete(player) || stage(player) !== STAGE.CASTLE) return;
    const sender = player.getPacketSender();
    const refiner = player.getAttribute(REFINER_ATTRIBUTE) ?? {};
    sender.sendVarbit(LAB_BASIN_VARBIT, Number(refiner.total) || 0);
    sender.sendVarbit(REFINER_SLOT_VARBIT, REFINER_INGREDIENTS.get(refiner.slot)?.slot ?? 0);
    const basins = player.getAttribute(BASIN_PUZZLE_ATTRIBUTE)?.basins ?? {};
    for (const [tile, varbit] of Object.entries(CHAPEL_BASIN_VARBITS)) sender.sendVarbit(varbit, basins[tile] ? 1 : 0);
  }

  function handlePrepObject(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) < STAGE.PREPARATIONS || stage(player) >= STAGE.SIEGE) return;
    const name = String(event.definition?.getName?.() ?? "").toLowerCase();
    const option = String(event.option ?? "").toLowerCase();
    const inventory = player.getInventory();
    let variant = null;
    let changed = false;
    if (name === "amitire plant" && prepObjectAt(event, 2982, 7679, 0) && !hasItem(player, PREP.leaves)) {
      changed = takeOne(player, PREP.leaves);
      variant = "hallowed-preparations-picking-the-amitire-plant";
    } else if (name === "shelves" && prepObjectAt(event, 3159, 7824, 1) && !hasItem(player, PREP.bowl)) {
      changed = takeOne(player, PREP.bowl);
      variant = "hallowed-preparations-searching-the-shelves";
    } else if (name === "cupboard" && prepObjectAt(event, 3155, 7832, 1)) {
      event.handled = true;
      api.sendMultiChatboxPrompt(player, "What would you like to take?",
        "Potato.", () => takePrepItem(player, PREP.potato, "You take a potato from the cupboard."),
        "Raw meat.", () => takePrepItem(player, PREP.rawMeat, "You take some raw meat from the cupboard."),
        "Nothing.", () => {});
      return;
    } else if (name === "workbench" && prepObjectAt(event, 3176, 7841, 1)) {
      event.handled = true;
      api.sendMultiChatboxPrompt(player, "What would you like to take?",
        "Hammer.", () => takePrepItem(player, PREP.hammer, "You take a hammer from the workbench."),
        "Chisel.", () => takePrepItem(player, PREP.chisel, "You take a chisel from the workbench."),
        "Knife.", () => takePrepItem(player, PREP.knife, "You take a knife from the workbench."),
        "Nothing.", () => {});
      return;
    } else if ((name.includes("crate") || name.includes("blisterwood")) && prepObjectAt(event, 3177, 7843, 1) && !hasItem(player, PREP.logs)) {
      changed = takeOne(player, PREP.logs);
      variant = "hallowed-preparations-searching-the-blisterwood-crate";
    } else if ((name.includes("crate") || name.includes("sickle")) && prepObjectAt(event, 3181, 7841, 1) && !hasItem(player, PREP.blessedSickle)) {
      changed = takeOne(player, PREP.blessedSickle);
      variant = "hallowed-preparations-searching-the-sickle-crate";
    } else if (name === "chest" && !hasItem(player, PREP.diamond) && hasItem(player, PREP.blessedSickle) &&
      prepObjectAt(event, 3181, 7835, 1)) {
      changed = takeOne(player, PREP.diamond);
      variant = "hallowed-preparations-searching-the-workshop-s-eastern-chest";
    } else if (name === "chest" && !hasItem(player, PREP.diamondTablet) && hasItem(player, PREP.diamondSickle) &&
      prepObjectAt(event, 3175, 7836, 1)) {
      changed = takeOne(player, PREP.diamondTablet);
      variant = "hallowed-preparations-searching-the-workshop-s-western-chest";
    } else if (name === "anvil" && prepObjectAt(event, 3179, 7842, 1) && inventory.contains(PREP.enhancedSickle) && inventory.contains(PREP.marks) &&
      inventory.contains(PREP.blisterwoodFlail) && inventory.contains(PREP.hammer) &&
      player.getSkillManager().getMaxLevel(Skill.SMITHING) >= 72) {
      event.handled = true;
      api.sendMultiChatboxPrompt(player, "Upgrade your flail?", "Yes.", () => {
        if (stage(player) !== STAGE.PREPARATIONS || player.getSkillManager().getMaxLevel(Skill.SMITHING) < 72) return;
        if (replaceItems(player, [PREP.enhancedSickle, PREP.marks, PREP.blisterwoodFlail, PREP.hammer],
          [PREP.enhancedSickle, PREP.marks, PREP.blisterwoodFlail], [[PREP.flail, 1]])) {
          player.setAttribute(PREP_ATTRIBUTE, { ...(player.getAttribute(PREP_ATTRIBUTE) ?? {}), flail: true });
          quest.setStage(player, STAGE.PREPARATIONS);
          boxes.box(player, "You upgrade your flail by swapping out the sickle and shortening the shaft before enhancing it with pure silvthrill.",
            [PREP.flail]); // rsprox 4288 tick 22145
        }
      }, "No.", () => {});
      return;
    } else if (name === "anvil" && prepObjectAt(event, 3179, 7842, 1) &&
      !(inventory.contains(PREP.enhancedSickle) && inventory.contains(PREP.marks) &&
        inventory.contains(PREP.blisterwoodFlail) && inventory.contains(PREP.hammer))) {
      // Without the full flail set the hideout anvil never falls through to generic smithing: live
      // answers with this mesbox (Blood_moon_rises_p2 tick 1420, after the click at 1416).
      event.handled = true;
      boxes.box(player, "To create an upgraded flail, you'll need a blisterwood flail, an enhanced blisterwood sickle, some hallowed marks and a hammer.");
      return;
    }
    if (changed === null) {
      event.handled = true;
      return;
    }
    if (!changed) return;
    event.handled = true;
    if (variant) prepAction(player, variant);
    else player.sendMessage(`You ${option === "search" ? "search" : "use"} the ${name}.`);
  }

  /**
   * The stew's wrong orders (rsprox_transcripts/239/4288.txt ticks 21758-21851). Filling the bowl, the potato, the
   * meat and cooking are Cooking's own (plugins/world/WaterSources, plugins/skills/cooking), with Cooking's lines.
   */
  function prepStewRefusal(pair) {
    if (pair.has(PREP.rawMeat) && (pair.has(PREP.bowl) || pair.has(PREP.bowlWater) || pair.has(PREP.incompleteStew))) {
      return "You need to precook the meat.";
    }
    if (pair.has(PREP.leaves) && pair.has(PREP.incompleteStew)) return "You need to finish the stew first.";
    if (pair.has(PREP.leaves) && pair.has(PREP.uncookedStew)) return "You need to cook the stew first.";
    return null;
  }

  function handlePrepItemOnItem(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || stage(player) < STAGE.PREPARATIONS) return;
    const pair = new Set([event.usedItemId, event.usedWithItemId]);
    const stakesRecipe = pair.has(PREP.logs) && pair.has(PREP.knife);
    const currentStage = stage(player);
    const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
    // Stakes are consumed during the later Wyrd encounter. Once the player has
    // completed the original recipe, allow them to make replacement batches
    // from real logs and a knife without reopening the preparation chapter.
    if (currentStage !== STAGE.PREPARATIONS && !(stakesRecipe && prep.stakes)) return;
    if (currentStage >= STAGE.SIEGE && !stakesRecipe) return;
    const inventory = player.getInventory();
    let recipe = null;
    const refusal = currentStage === STAGE.PREPARATIONS ? prepStewRefusal(pair) : null;
    if (refusal) {
      event.handled = true;
      player.sendMessage(refusal);
      return;
    }
    if (pair.has(PREP.cookedStew) && pair.has(PREP.leaves)) {
      recipe = [[PREP.cookedStew, PREP.leaves], [PREP.cookedStew, PREP.leaves], [[PREP.stew, 1]]];
    } else if (pair.has(PREP.diamondSickle) && pair.has(PREP.diamondTablet)) {
      recipe = [[PREP.diamondSickle, PREP.diamondTablet], [PREP.diamondSickle, PREP.diamondTablet], [[PREP.enchantedSickle, 1]]];
    } else if (pair.has(PREP.enchantedSickle) && pair.has(PREP.logs)) {
      recipe = [[PREP.enchantedSickle, PREP.logs], [PREP.enchantedSickle, PREP.logs], [[PREP.enhancedSickle, 1]]];
    } else if (pair.has(PREP.logs) && pair.has(PREP.knife)) {
      recipe = [[PREP.logs, PREP.knife], [PREP.logs], [[PREP.stakes, 5]]];
    }
    if (!recipe) return;
    event.handled = true;
    if (pair.has(PREP.enchantedSickle)) {
      api.sendMultiChatboxPrompt(player, "Craft an enhanced blisterwood sickle?",
        "Yes.", () => craftPrepRecipe(player, recipe, pair), "No.", () => {});
    } else craftPrepRecipe(player, recipe, pair);
  }

  function takePrepItem(player, id, message) {
    if (stage(player) !== STAGE.PREPARATIONS || hasItem(player, id)) return;
    if (takeOne(player, id)) boxes.box(player, message, [id]); // rsprox 4288 ticks 21741, 22063
  }

  /** One of `id`, or null (with the inventory's own full message) when there is no room: `adds` never says. */
  function takeOne(player, id) {
    const inventory = player.getInventory();
    if (!hasRoom(inventory, id)) {
      inventory.full?.();
      return null;
    }
    inventory.adds(id, 1);
    return true;
  }

  /** The diamond on a silver sickle (b) (Crafting's gem sickles) belongs to the preparations. */
  function allowDiamondSickle(request) {
    if (request.product !== PREP.diamondSickle || quest.isComplete(request.player)) return;
    if (stage(request.player) === STAGE.PREPARATIONS) request.allowed = true;
  }

  /** A diamond sickle made: the preparations' helper varbits follow the inventory, as after any prep recipe. */
  function diamondSickleMade({ player, product }) {
    if (product === PREP.diamondSickle && !quest.isComplete(player) && stage(player) === STAGE.PREPARATIONS) {
      quest.setStage(player, STAGE.PREPARATIONS);
    }
  }

  function craftPrepRecipe(player, recipe, pair) {
    const currentStage = stage(player);
    const stakesRecipe = pair.has(PREP.logs) && pair.has(PREP.knife);
    const prep = player.getAttribute(PREP_ATTRIBUTE) ?? {};
    if (currentStage !== STAGE.PREPARATIONS && !(stakesRecipe && prep.stakes)) return;
    if (!replaceItems(player, ...recipe)) return;
    if (stakesRecipe) {
      player.setAttribute(PREP_ATTRIBUTE, { ...(player.getAttribute(PREP_ATTRIBUTE) ?? {}), stakes: true });
      publishHelperVarbits(player);
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You carefully cut the wood into some stakes.");
    } else if (pair.has(PREP.diamondSickle)) {
      player.sendMessage("You enchant the diamond sickle.");
    } else if (pair.has(PREP.enchantedSickle)) {
      boxes.box(player, "You enhance the diamond sickle with blisterwood, making an enhanced blisterwood sickle.",
        [PREP.enhancedSickle]); // rsprox 4288 tick 22117
      player.setAttribute(PREP_ATTRIBUTE, { ...(player.getAttribute(PREP_ATTRIBUTE) ?? {}), sickle: true });
    } else if (pair.has(PREP.cookedStew)) {
      prepAction(player, "hallowed-preparations-making-the-amitire-stew");
    } else player.sendMessage("You combine the ingredients.");
    if (currentStage === STAGE.PREPARATIONS) quest.setStage(player, STAGE.PREPARATIONS);
  }

  function feedSafalaan(event) {
    const player = event?.player;
    const targetName = String((event?.definition ?? event?.target?.getDefinition?.())?.getName?.() ?? event?.target?.getName?.() ?? "").toLowerCase();
    if (!player || !targetName.includes("safalaan") || event.itemId !== PREP.stew || stage(player) < STAGE.PREPARATIONS || stage(player) >= STAGE.SIEGE) return;
    event.handled = true;
    if (!player.getInventory().contains(PREP.stew)) return;
    player.getInventory().deleteNumber(PREP.stew, 1);
    player.getInventory().adds(PREP.marks, 1);
    player.setAttribute(PREP_ATTRIBUTE, { ...(player.getAttribute(PREP_ATTRIBUTE) ?? {}), stewFed: true });
    quest.setStage(player, STAGE.PREPARATIONS);
    prepAction(player, "hallowed-preparations-feeding-safalaan-the-stew", event.npcId);
  }

  const ACTION_STAGE = {
    "gzCVlH": STAGE.SLEPE,
    "fiqzZ7": STAGE.RETURNED,
    "XqVfhB": STAGE.ESCAPE,
    "D5qF0g": STAGE.BLOOD_HUNT,
    "sw9z49": STAGE.BLOOD_HUNT,
    "lKvIyH": STAGE.BLOOD_HUNT,
    "4RPoGA": STAGE.SIEGE,
    "vqg4qO": STAGE.SIEGE,
    "1JPVz5": STAGE.THEATRE,
    "4G5OZg": STAGE.WYRDS,
  };
  const books = require("../bmr/Books.TheBloodMoonRises")({ api, quest: () => quest, stage, STAGE,
    myq6: player => nativeStage(stage(player), player), prep: player => player.getAttribute(PREP_ATTRIBUTE) ?? {},
    kept: keptJournalLines });

  quest = registerQuest(api, {
    key: "the_blood_moon_rises",
    name: PAGE,
    varpId: 5618,
    varbitId: 15464,
    // shortcut: other chapter native stages need their cache morphs validated before mapping.
    varpValue: nativeStage,
    varbitValue: nativeStage,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 4,
    rewardItemId: TOME_ID,
    rewardItemLabel: "A Tome of Experience",
    otherRewards: ["The Sunspear", "Access to Vampyrium"],
    rewardOrder: ["other", "item"], // rsprox 239/4272 tick 2593
    buildJournal,
  });
  api.persistAttribute(START_DIALOGUE_COMPLETE, false);
  api.persistAttribute(HIDEOUT_CUTSCENE_STARTED, false);
  api.persistAttribute(HIDEOUT_SHRINE_INSPECTED);
  api.persistAttribute(HIDEOUT_SEARCHED);
  api.persistAttribute(HIDEOUT_IVAN_PACKED);
  api.persistAttribute(SLEPE_STORY_ATTRIBUTE);
  api.persistAttribute(SLEPE_NATIVE_STAGE_ATTRIBUTE, 16);
  api.persistAttribute(CASTLE_SHRINE_ATTRIBUTE);
  api.persistAttribute(CASTLE_UNLOCKED_PASSAGES_ATTRIBUTE);
  const hall = require("../bmr/Hall.TheBloodMoonRises")({ api, state: hallDefenceState,
    process: processSiegeDefence, cleanup: handleSiegeLogout, scenery: player => {
      const damaged = hallDefenceState(player).damaged ?? {};
      // P3 4336-4348: the four crates, barricade and windows at their exact
      // captured tiles, shapes and rotations.
      return [[SIEGE_HALL.hammerCrate, 3173, 7847, 10, 1],
        [SIEGE_HALL.hammerCrate, 3162, 7849, 10, 0],
        [SIEGE_HALL.potionCrate, 3174, 7848, 11, 0],
        [SIEGE_HALL.potionCrate, 3163, 7847, 11, 3],
        [SIEGE_HALL.barricade, 3167, 7844, 10, 2],
        ...[...SIEGE_HALL.repairLocations].map(([key, ids]) => {
          const [x, y] = key.split(',').map(Number);
          return [ids[damaged[key] ? 0 : 1], x, y,
            ids[0] === SIEGE_HALL.damagedWindow ? 0 : 10,
            ids[0] === SIEGE_HALL.damagedWindow ? 3 : 0];
        })];
    } });
  const palace = require("../bmr/Palace.TheBloodMoonRises")({ api, stage,
    preparationAttribute: PREP_ATTRIBUTE, processHall: ({ player }) => hall.enter(player) });
  function syncPalaceActorsOnLogin({ player }) {
    if (player) palace.sync(player);
  }
  function syncPalaceActorsAfterBootstrap({ player }) {
    if (player) palace.sync(player);
  }
  function syncTheatreActorsOnStageChange({ player }) {
    if (player) syncTheatreActors(player);
  }
  function syncTheatreActorsAfterBootstrap({ player }) {
    if (player) syncTheatreActors(player);
  }
  function cleanupPalaceActors({ player }) {
    if (player) palace.cleanup(player);
  }
  const sotfaForest = require("../bmr/SotfaForest.TheBloodMoonRises")({ api, stage, STAGE, nativeStage: setBloodHuntNativeStage, Scenes,
    startAmbush: playForestAmbush, shots });
  const bridge = require("../bmr/Bridge.TheBloodMoonRises")({ api, stage, attribute: SIEGE_DEFENCE_ATTRIBUTE,
    sync: player => quest.setStage(player, STAGE.SIEGE),
    ready: preparationReady,
    play: (player, npc, variant) => { if (variant === "drakan-s-siege-upon-reaching-0-defender-integrity") routes.bridgeFallback(player); return startTranscript(api, player, npc, PAGE, variant); } });
  api.persistAttribute(ATTRIBUTE);
  api.persistAttribute(THEATRE_NATIVE_STAGE_ATTRIBUTE);
  api.onCustomEvent("npc-dialogue:hook", onStartHook);
  api.onCustomEvent("potions:area", handleVampyriumPotionArea);
  api.onCustomEvent("food:area", handleVampyriumPotionArea);
  // "vampyrium:inside" { player, inside }: everywhere in_vampyrium is set, the siege hall too; food and potions have their own areas.
  api.onCustomEvent("vampyrium:inside", request => { if (isInVampyriumRealm(request.player)) request.inside = true; });
  api.onWalkRoute(handleFinalDrakanDodgeRoute);
  api.onCustomEvent("npc-dialogue:action", onTranscriptAction);
  api.onCustomEvent("quest:stage-changed", syncHideoutIvan);
  api.onCustomEvent("quest:stage-changed", syncSlepeIvan);
  api.onCustomEvent("quest:stage-changed", syncSlepeRoy);
  api.onCustomEvent("quest:stage-changed", cleanupSlepeStory);
  api.onCustomEvent("quest:stage-changed", syncTheatreActorsOnStageChange);
  api.onCustomEvent("quest:stage-changed", publishHelperVarbitsOnStageChange);
  api.onCustomEvent("quest:stage-changed", syncBloodHuntPartyOnStageChange);
  api.onCustomEvent("ladders:climb", handleCastleLobbyStairs);
  api.onCustomEvent("player:bootstrap-complete", syncPalaceActorsAfterBootstrap);
  api.onCustomEvent("player:bootstrap-complete", syncTheatreActorsAfterBootstrap);
  api.onObjectInteraction(prayAtCastleShrine);
  api.onObjectInteraction(enterVampyriumPortal);
  api.onObjectRoute(routeCastlePortalScene);
  api.onObjectInteraction(leaveVampyrium);
  api.onObjectInteraction(tryCastleReturnPortal);
  api.onObjectInteraction(handleFinalPortal);
  api.onObjectInteraction(handleFinalCastleReturnPortal);
  api.onObjectInteraction(handleFinalDrakanSupplyChest);
  api.onObjectInteraction(handleShelterRemains);
  api.onObjectInteraction(handleSupplyTable);
  api.onObjectInteraction(handleFinalDrakanRoofDoor);
  api.onCustomEvent("drakan-medallion:destinations", addCastleMedallionDestination);
  api.onCustomEvent("drakan-medallion:catalogue", describeCastleMedallionDestination);
  api.onCustomEvent("world:object-examine", inspectHideoutShrine);
  // The shipped loc 61177 exposes Inspect (not Examine): use the named object hook.
  api.onObjectInteraction("Makeshift shrine", { Inspect: inspectHideoutShrine });
  api.onNpcDialogueCondition(answerRalCondition);
  api.onCustomEvent("npc-dialogue:line", handleRalTomeLine);
  api.onNpcDialogueCondition(handleSlepeJournalCondition);
  api.onNpcDialogueCondition(answerHideoutCondition);
  api.onNpcDialogueCondition(answerPreparationStakesCondition);
  api.onCustomEvent("npc-dialogue:choice", onChoice);
  api.onCustomEvent("npc-dialogue:line", onBloodMoonDialogueLine);
  api.onCustomEvent("npc-dialogue:line", onSlepeDialogueLine);
  api.onCustomEvent("tob:bmr-completed", onBloodMoonTobCompleted);
  api.onCustomEvent(REFINERY_COMPLETED_EVENT, onRefineryCompleted);
  api.onNpcDialogueVariant(selectVariant);
  api.onAnyNpcInteraction({ "Talk-to": talkQuestNpc });
  // Claim Ivan after Sins of the Father and In Aid of the Myreque decline him,
  // before their generic completed-quest transcript can answer for this stage.
  api.onNpcInteraction("Ivan Strom", { "Talk-to": talkQuestNpc });
  api.onNpcInteraction("Sarei", { "Talk-to": talkQuestNpc });
  api.onNpcInteraction("Sugadinti Vitur", { "Talk-to": talkQuestNpc });
  api.onNpcInteraction("Roy", { "Talk-to": talkQuestNpc });
  api.onNpcInteraction("Veliaf Hurtz", { "Talk-to": talkQuestNpc });
  api.onNpcInteraction("Safalaan Hallow", { "Talk-to": talkQuestNpc });
  api.onNpcInteraction("Vanescula Drakan", { "Talk-to": talkQuestNpc });
  api.onNpcInteraction("Drezel", { "Talk-to": talkQuestNpc });
  api.onNpcInteraction("Efaritay Hallow", { "Talk-to": talkQuestNpc });
  api.onObjectInteraction(handlePaterdomusObject);
  api.onObjectRoute(routePaterdomusWindows);
  api.onItemOnObject(handlePaterdomusItemOnObject, { noted: false });
  api.onObjectInteraction(openHideoutChest);
  api.onObjectInteraction(handleSiegeHallObject);
  api.onObjectRoute(routeSiegeHallWindowRepair);
  api.onObjectInteraction(inspectWyrdFence);
  api.onObjectInteraction(enterOldLab);
  api.onObjectInteraction(handleCastleThronePuzzle);
  api.onObjectInteraction(handleCastleCellDoor);
  api.onObjectInteraction(handleCastleOuterLibraryLever);
  api.onObjectInteraction("Lever", { Pull: handleCastleOuterLibraryLever });
  api.onObjectInteraction(handleCastleOuterLibraryPortal);
  api.onObjectInteraction("Teleporter", { Enter: handleCastleOuterLibraryPortal });
  api.onObjectInteraction(handleCastleDoorEnter);
  api.onObjectInteraction("Door", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction("Half moon door", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction("Crescent moon door", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction("New moon door", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction("Gibbous moon door", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction("Full moon door", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction("Stairs", { "Climb-up": handleCastleDoorEnter, "Climb-down": handleCastleDoorEnter });
  api.onObjectInteraction("Spiral staircase", { "Climb-up": handleCastleDoorEnter, "Climb-down": handleCastleDoorEnter });
  api.onObjectInteraction("Gilded door", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction("Solid door", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction("Teleporter", { Enter: handleCastleDoorEnter });
  api.onObjectInteraction(handleCastleBookObjects);
  api.onObjectInteraction(handleCastleSecretRoomObjects);
  api.onObjectInteraction(handleCastleGibbousObjects);
  api.onObjectInteraction(searchGibbousDisplayCase);
  api.onObjectInteraction(searchWestDiningCrate);
  api.onObjectInteraction(handleCastleKeyObjects);
  api.onItemOnObject(handleCastleBookOnObject, { noted: false });
  api.onItemOnObject(handleCastleGibbousItemOnObject, { noted: false });
  api.onItemOnObject(handleCastleDisplayCaseItem, { noted: false });
  api.onItemOnObject(handleCastleKeyItemOnObject, { noted: false });
  api.onItemOnObject(handleVanesculaEmblemReceptacle, { noted: false });
  api.onItemOnObject(handleRanisEmblemReceptacle, { noted: false });
  api.onItemOnObject(handleRanisParlourEmblemReceptacle, { noted: false });
  api.onObjectInteraction(handleCastleEmblemReceptaclePlacement);
  api.onObjectInteraction(handleCastleEmblemReceptacleRemoval);
  api.onObjectInteraction(handleCastleThirdEmblemReceptacle);
  api.onObjectInteraction(handleCastleVanesculaWall);
  api.onItemOnObject(handleCastleVanesculaWallItem, { noted: false });
  api.onObjectInteraction(inspectRanisCrackedWall);
  api.onItemOnItem(handleCastleKeyItemOnItem);
  api.onItemOnItem(handleCastleChunkyPotionCombine, { noted: false });
  api.onCustomEvent("player:widget-action", handleCastleBookWidgetAction);
  api.onGroundItemPickup(handleCastleBookPickup);
  api.onItemAction(handleCastleGibbousItemAction);
  api.onGroundItemPickup(handleCastleKeyPickup, { atCast: true });
  api.onGroundItemPickup(handleCastleExplosiveBarrelPickup, { atCast: true });
  api.onObjectRoute(routeCastleDoorEnter);
  api.onObjectInteraction(handleCastleBasinPuzzle);
  api.onObjectInteraction(handleBasinAltar);
  api.onObjectInteraction(handleBasinInspect);
  api.onObjectInteraction(handleCastleChapelLever);
  api.onObjectInteraction(handleSolidKeyObjects);
  api.onObjectInteraction(handleCastleClocks);
  api.onInterfaceActionClick(turnClockHand);
  api.onObjectInteraction(handleGalleryChest);
  bloodHuntPursuitArea = new BloodHuntPursuitArea();
  api.registerArea(bloodHuntPursuitArea);
  api.onObjectInteraction(handleBloodHuntObjects);
  api.onObjectRoute(routeBloodHuntObjects);
  api.onItemOnObject(handleBasinPotion, { noted: false });
  api.onItemOnObject(handleMountShield, { noted: false });
  api.onItemOnObject(handleSymbolOnMount, { noted: false });
  api.onItemOnObject(handleBareShieldOnMount, { noted: false });
  api.onItemOnObject(handleCastleDoorWrongKey, { noted: false });
  api.onItemOnObject(handleClockHandOnClock, { noted: false });
  api.onItemOnObject(handleRefinerVial, { noted: false });
  api.onObjectInteraction(handlePrepObject);
  api.onObjectInteraction(handleRefiner);
  api.onItemOnObject(handleRefinerMixture, { noted: false });
  api.onItemOnObject(handleBloodHuntItemOnObject, { noted: false });
  api.onItemOnItem(handleAncientShieldAssembly);
  api.onItemOnItem(handlePrepItemOnItem);
  api.onCustomEvent("crafting:gem-sickle-allowed", allowDiamondSickle);
  api.onCustomEvent("crafting:gem-sickle-made", diamondSickleMade);
  api.onItemOnItem(handleBloodHuntItemOnItem);
  api.onItemOnNpc(feedSafalaan);
  api.onItemAction("Dusty book", { Read: readDustyBook });
  api.onItemAction("Lab notes", { Read: readCastleLabNotes });
  api.onItemAction("Squire's journal", { Read: readSlepeJournal });
  for (const book of SLEPE_BOOKS) api.onItemAction(book.name, { Read: readPaterdomusBook });
  api.onItemAction("Ivandis' writings", { Read: readIvandisWritings });
  api.onNpcInteraction("Aranei", { Heal: healSiegeAranei });
  api.onPlayerProcess(syncHuntGroundItems);
  api.onCustomEvent("teleport:landed", leaveCogBehind);
  api.onCustomEvent("teleport:landed", leaveGatheringFight);
  api.onCustomEvent("door:toggle", handleBloodHuntDoorToggle);
  api.onPlayerProcess(processSlepeIvan);
  api.onPlayerProcess(processSlepeProgress);
  api.onPlayerProcess(processVampyriumTalks);
  api.onPlayerProcess(processGatheringTalks);
  api.onPlayerProcess(resumeFinalDrakanVictory);
  api.onPlayerProcess(processCastleDialogueTransition);
  api.onPlayerMapSquareChange(syncCastleLobbyFloorOnMapSquareChange);
  api.onPlayerMapSquareChange(lookForIvan);
  api.onPlayerLogin(handleSiegeLogin);
  api.onPlayerLogin(recoverWyrdEncounterOnLogin);
  api.onPlayerLogin(syncPalaceActorsOnLogin);
  api.onPlayerLogin(recoverWyrdBurghLandingOnLogin);
  api.onPlayerLogin(syncHideoutIvan);
  api.onPlayerLogin(lookForIvan);
  api.onPlayerLogin(syncSlepeIvan);
  api.onPlayerLogin(syncSlepeRoy);
  api.onPlayerLogin(syncPaterdomusBookPuzzle);
  api.onCustomEvent("player:bootstrap-complete", syncPaterdomusBookPuzzle);
  api.onPlayerLogin(resumeHideoutEscape);
  api.onPlayerLogin(syncCastleShrine);
  api.onPlayerLogin(recoverBloodHuntLanding);
  api.onPlayerLogin(syncBloodHuntDoorOnLogin);
  api.onPlayerLogin(syncBloodHuntPartyOnLogin);
  api.onPlayerLogin(recoverFirstBloodEncounter);
  api.onPlayerLogin(resumePreparationIntro);
  api.onPlayerLogin(syncCastleLobbyOnLogin);
  api.onPlayerLogin(resetBloodMoonSceneOnLogin);
  api.onPlayerLogin(syncCastleRoomOnLogin);
  api.onPlayerLogin(syncCastleChapelPortalOnLogin);
  api.onPlayerLogin(syncSolidKeyMountOnLogin);
  api.onPlayerLogin(syncCastlePuzzleVarbitsOnLogin);
  api.onPlayerLogin(recoverFinalDrakanLanding);
  api.onPlayerLogin(syncFinalEfaritayOnLogin);
  api.onPlayerLogin(syncGatheringCastleActorsOnLogin);
  api.onPlayerLogin(syncPostQuestEfaritay);
  api.onPlayerLogin(publishHelperVarbitsOnLogin);
  api.onPlayerLogin(resumeFinalDrakanVictory);
  api.onPlayerLogout(cleanupCastleActors);
  api.onPlayerLogout(cleanupPalaceActors);
  api.onPlayerLogout(({ player }) => cleanupTheatreActors(player));
  api.onPlayerLogout(cleanupBloodHuntActors);
  api.onPlayerLogout(cleanupFirstBloodEncounter);
  api.onPlayerLogout(cleanupGatheringDrakanOnLogout);
  api.onPlayerLogout(cleanupGatheringCastleActors);
  api.onPlayerLogout(cleanupPaterdomusBattleOnLogout);
  api.onPlayerLogout(({ player } = {}) => { if (player) Scenes.cancel(player); });
  api.onPlayerLogout(cleanupFinalEfaritay);
  api.onPlayerLogout(cleanupPostQuestEfaritay);
  api.onPlayerLogout(cleanupFinalCutsceneActors);
  api.onPlayerLogout(handleFinalDrakanLogout);
  api.onPlayerLogout(handleSiegeLogout);
  api.onPlayerLogout(cleanupWyrdEncounter);
  api.onPlayerLogout(cleanupSlepeIvan);
  api.onNpcDeath(handleWyrdDeath);
  api.onNpcBeforeDeath(handleWyrdBeforeDeath);
  api.onNpcBeforeDeath(handleGatheringDrakanBeforeDeath);
  module.exports._test = { hasWyrdEarProtection, quest, syncCastleActors, stepPlayerBack, wyrdSlamWave };
  api.onCombatHitRoll(allowWyrdHitThroughPrayer);
  api.onCustomEvent("world:object-examine", inspectWyrdFence);
  api.onObjectInteraction("Fence", { Inspect: inspectWyrdFence });
  api.onNpcDeath(handleManorDeath);
  api.onServerStartup(setVyrewatchCombat);
  api.onServerStartup(registerStickyPotion);
  api.onBeforeObjectInteraction(handleManorObject);
  api.onNpcDeath(handlePaterdomusBattleDeath);
  api.onNpcDeath(handleCastleNpcDeath);
  api.onNpcDeath(handleBloodHuntPursuerDeath);
  api.onPlayerBeforeDeath(handleFinalDrakanBeforeDeath);
  require("../bmr/VampyriumDeaths.TheBloodMoonRises")({ api, wake: wakeInVampyrium, finished: (player) => quest.isComplete(player),
    inVampyrium: (player) => !quest.isComplete(player) && stage(player) >= STAGE.CASTLE &&
      (isInVampyriumRealm(player) || inWyrdFight(player) || inGatheringFight(player)) });
  api.persistAttribute(HIDEOUT_DEFENSE_COMPLETE);
  api.onNpcHitModify(handleSiegeDrakanHit);
  api.onNpcHitModify(handleGatheringDrakanHit);
  api.onNpcHitModify(handleFirstBloodHit);
  api.onNpcHitModify(handleFinalDrakanHit);
  api.persistAttribute(WYRD_DEFEATED_ATTRIBUTE);
  api.persistAttribute(WYRD_CUTSCENE_ATTRIBUTE);
  api.persistAttribute(DRAKAN_ENCOUNTER_COMPLETE);
  api.persistAttribute(DRAKAN_DEATH_CONFIRMED);
  api.persistAttribute(SUNSPEAR_OWED);
  api.persistAttribute(FINAL_NATIVE_STAGE_ATTRIBUTE);
  api.persistAttribute(FINAL_PORTAL_OPEN_ATTRIBUTE);
  api.persistAttribute(FINAL_PORTAL_USED_ATTRIBUTE);
  api.persistAttribute(DRAKAN_SUPPLY_ATTRIBUTE);
  api.persistAttribute(FIRST_BLOOD_DEFEATED_ATTRIBUTE);
  api.persistAttribute(SIEGE_DRAKAN_COMPLETE);
  api.persistAttribute(SIEGE_DEFENCE_ATTRIBUTE);
  api.persistAttribute(TOB_CHALLENGE_ATTRIBUTE);
  api.persistAttribute(PREP_ATTRIBUTE);
  api.persistAttribute(PREP_COMPLETE);
  api.persistAttribute(THRONE_PUZZLE_ATTRIBUTE);
  api.persistAttribute(CASTLE_ROOM_ATTRIBUTE);
  api.persistAttribute(CASTLE_ROOMS_ATTRIBUTE);
  api.persistAttribute(CASTLE_FLOOR_ATTRIBUTE);
  api.persistAttribute(CASTLE_FACING_ATTRIBUTE);
  api.persistAttribute(CASTLE_NATIVE_STAGE_ATTRIBUTE);
  api.persistAttribute(CASTLE_STORY_ATTRIBUTE);
  api.persistAttribute(CASTLE_BOOK_PUZZLE_ATTRIBUTE);
  api.persistAttribute(CASTLE_TRANSITION_PENDING_ATTRIBUTE);
  api.onPlayerLogin(syncThroneBustsOnLogin);
  api.persistAttribute(BASIN_PUZZLE_ATTRIBUTE);
  api.persistAttribute(SOLID_KEY_ATTRIBUTE);
  api.persistAttribute(CLOCK_ATTRIBUTE);
  api.persistAttribute(GALLERY_CHEST_ATTRIBUTE);
  api.persistAttribute(REFINER_ATTRIBUTE);
  api.persistAttribute(HUNT_ATTRIBUTE);
  // Cache item 33715 is named exactly "Tome of experience". Named item-action
  // hooks compare that cache name case-sensitively.
  api.onItemAction("Tome of experience", { Read: readTome });
};
