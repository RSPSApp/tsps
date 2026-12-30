/**
 * Song of the Elves (members, Elf series #8). The Wiki transcript is the source
 * for dialogue and cutscene ids; quest state mirrors the cache's sote varbit.
 */
const { hammerIds, holdsHammer } = require("../../items/Hammers");
const Saws = require("../../items/Saws");
const StoryVarbits = require("../songoftheelves/StoryVarbits.SongOfTheElves");

module.exports = function registerSongOfTheElves(api) {
  const { Area, Boundary, Equipment, GameObject, HitDamage, HitMask, ItemIdentifiers, Location, NpcIdentifiers, ObjectIdentifiers, ObjectManager, PrivateArea, Skill, World } = api.core;
  const { registerQuest, loadTranscripts, startTranscript } = require("../QuestRuntime");
  const { talkMaySetOff } = require("../../world/LastClick");
  const { findBestPickaxe } = require("../../skills/Mining.plugin.js");
  const { findBestUsableAxe } = require("../../skills/Woodcutting.plugin.js");
  const PAGE = "Song of the Elves";
  const FRAGMENT_BASIC_ATTACK_MAX = 12;
  const START_HOOK = "quest:song-of-the-elves:start";
  const CHEMICAL_CHOICE = "quest.song_of_the_elves.chemical-choice";
  const TABARD_PAID = "quest.song_of_the_elves.tabard-paid";
  /** How far the tabard is, as varbit sote (9016) tells the client: asked for, its materials handed over, made (rsprox 236/911323). */
  const TABARD_PROGRESS = "quest.song_of_the_elves.tabard-progress";
  const TABARD = { asked: 12, paid: 14, made: 16 };
  const FALLS_PILLARS = "quest.song_of_the_elves.falls-pillars";
  const FALLS_ORDER = "quest.song_of_the_elves.falls-order";
  const INCITEMENTS = "quest.song_of_the_elves.incitements";
  const RESISTANCE_MEMBERS = "quest.song_of_the_elves.resistance-members";
  const RESISTANCE_BRIEFING = "quest.song_of_the_elves.resistance-briefing";
  const HEADQUARTERS_WARNING_HEARD = "song-of-the-elves:headquarters-warning-heard";
  const HEADQUARTERS_DOOR = 2036, HEADQUARTERS_TRAPDOOR = ObjectIdentifiers.TRAPDOOR_38;
  const BATTLE_TRAPDOOR = ObjectIdentifiers.TRAPDOOR_95; // mourning_hideout_trap_door_battle
  const WEST_BATTLE_KILLS = "quest.song_of_the_elves.west-battle-kills";
  const KING_SCENE_PROGRESS = "song-of-the-elves:king-scene-progress";
  const FIRST_MEETING_PROGRESS = "song-of-the-elves:first-meeting-progress";
  const FALLS_DEPARTURE = "song-of-the-elves:falls-departure";
  const FALLS_BOOK_READ = "song-of-the-elves:falls-book-read";
  const FALLS_ACTORS = new Map();
  const FALLS_KEY = ItemIdentifiers.KEY_18; // cache waterfall quest key, 298
  const FALLS_INTRODUCTION = "song-of-the-elves:falls-introduction";
  const PREPARATION_PROGRESS = "song-of-the-elves:preparation-progress";
  const PREPARATION_ELDERS = "song-of-the-elves:preparation-elders";
  const TRAHAEARN_REPAIRED = "song-of-the-elves:trahaearn-repaired";
  const TRAHAEARN_CREVICE = "song-of-the-elves:trahaearn-crevice";
  const PREPARATION_ACTORS = new Map();
  const TRAHAEARN_CREVICE_VARBIT = 9018;
  const TRAHAEARN_CREVICE_LOC = 37271; // cache sote_well_cave transform parent
  const EARLY_STORY_ACTORS = new Map();
  const EAST_BATTLE_KILLS = "quest.song_of_the_elves.east-battle-kills";
  const BATTLE_AREA = "quest.song_of_the_elves.battle-area";
  const LATE_CHAPTER = "quest.song_of_the_elves.late-chapter";
  const WAR_END_ARIANWYN_DONE = "quest.song_of_the_elves.war-end-arianwyn-done";
  const VALLEY_FIGURE = "quest.song_of_the_elves.valley-figure";
  /** Where the enchanted seed lands, and the Mysterious Figure two tiles up from there (rev 236 capture, 4507). */
  // Where Lord Amlodd's teleport from the valley lands (rsprox 236/911323 tick 4544).
  const LLETYA_LANDING = [2333, 3172, 0];
  const VALLEY_LANDING = [3050, 4484, 0], VALLEY_FIGURE_TILE = { x: 3051, y: 4486 };
  const FIGURE_VARIANT = "preparing-to-enter-prifddinas-a-mysterious-figure";
  const LIBRARY_INSTANCE = "quest.song_of_the_elves.library-instance";
  const LIBRARY_SEALS = "quest.song_of_the_elves.library-seals";
  const LIBRARY_MEMORY_ACTORS = new WeakMap();
  /** The seal whose memory is speaking: its bit, and the line it counts from. */
  const PENDING_SEALS = new WeakMap();
  const RECRUITED_ELDERS = "quest.song_of_the_elves.recruited-elders";
  const REVELATIONS_MEETING_STARTED = "quest.song_of_the_elves.revelations-meeting-started";
  const CRWYS_CLUE_HEARD = "quest.song_of_the_elves.crwys-clue-heard";
  // Cache transform for the Crwys disguise: hidden tree, chop-able tree, revealed elf.
  const CRWYS_TREE_TRANSFORM_VARBIT = 9022;
  const HEFIN_CLUE_HEARD = "quest.song_of_the_elves.hefin-clue-heard";
  const HEFIN_REVEALED = "song-of-the-elves:hefin-revealed";
  const AMLODD_REVEALED = "song-of-the-elves:amlodd-revealed";
  // -1: Baxtorian has sent the player to Elena; 0: she has told them of the trail; then the clues found, and 7 at its end.
  const YSGAWYN_TRACK_STEP = "quest.song_of_the_elves.ysgawyn-track-step";
  const YSGAWYN_CLEARING_NPC = "quest.song_of_the_elves.ysgawyn-clearing-npc";
  // Inspected in this order (rsprox 236/911325 t1258-1359).
  const YSGAWYN_TRACKS = [
    { id: 37292, x: 2302, y: 3195, clue: "The mushrooms have been disturbed recently." },
    { id: 37297, x: 2291, y: 3187, clue: "The rocks have been disturbed recently." },
    { id: 37296, x: 2277, y: 3184, clue: "The rock has been disturbed recently." },
    { id: 37301, x: 2269, y: 3164, clue: "The lamp has been disturbed recently." },
    { id: 37299, x: 2259, y: 3158, clue: "The mushrooms have been disturbed recently." },
    { id: 37297, x: 2244, y: 3170, clue: "The rocks have been disturbed recently." },
  ];
  const INSPECT_TRACK_ANIMATION = 5216; // hunting_searching_bushes
  const HEFIN_CROSSING = "quest.song_of_the_elves.hefin-crossing";
  const HEFIN_JUMP_ANIMATION = 769; // human_steppingstonejump
  const HEFIN_STONE_ROUTE = [
    [2299, 3114], [2299, 3113], [2299, 3110], [2302, 3110], [2302, 3107], [2302, 3104],
    [2299, 3104], [2299, 3101], [2299, 3098], [2302, 3098], [2302, 3095], [2302, 3092],
    [2299, 3092], [2299, 3089], [2296, 3089], [2293, 3089], [2293, 3092], [2290, 3092],
    [2290, 3095], [2287, 3095], [2284, 3095], [2284, 3092], [2280, 3092],
  ];
  const MEILYR_CLUE = "quest.song_of_the_elves.meilyr-clue";
  const MEILYR_CLUE_ITEMS_MIGRATED = "song-of-the-elves:meilyr-clue-items-migrated";
  const MEILYR_CLUE_ITEMS = [ItemIdentifiers.CLUE_SCROLL_2, ItemIdentifiers.CLUE_SCROLL_3,
    ItemIdentifiers.CLUE_SCROLL_4, ItemIdentifiers.CLUE_SCROLL_5];
  const MEILYR_CLUE_TEXT = [
    "Dig south-east of Port Tyras near the yew tree, four tiles south of the triple mushroom cluster.",
    "Dig on the east side of the northernmost hut in Zul-Andra, two steps north of the hole.",
    "DEAD ROASTING UPSHIFTS. Dig one square north of the north-eastern elven lamp at Prifddinas's south gates.",
    "Spin outside the Underground Pass entrance in eastern Isafdar with nothing equipped.",
  ];
  const ITHELL_SYMBOLS = "quest.song_of_the_elves.ithell-symbols";
  const ITHELL_STATUE = "quest.song_of_the_elves.ithell-statue";
  const ITHELL_CLUE_STAGE = "quest.song_of_the_elves.ithell-clue-stage";
  const ITHELL_RECRUITED = "quest.song_of_the_elves.ithell-recruited";
  const ITHELL_KELYN_NPC = "quest.song_of_the_elves.ithell-kelyn-npc";
  const MEILYR_FFION_NPC = "quest.song_of_the_elves.meilyr-ffion-npc";
  const ITHELL_VARBIT = 9035;
  const MEILYR_VARBIT = 9036;
  const ITHELL_SYMBOL_VARBITS = [9041, 9039, 9040, 9038, 9037];
  const ITHELL_SYMBOLS_BY_TILE = [
    { id: 37307, x: 2349, y: 3161, z: 0 }, // Lletya bank
    { id: 37305, x: 2322, y: 3163, z: 0 }, // north of Elena
    { id: 37306, x: 2340, y: 3181, z: 0 }, // general store, ground floor
    { id: 37304, x: 2334, y: 3183, z: 1 }, // general store, upper floor
    { id: 37303, x: 2351, y: 3172, z: 1 }, // altar
  ];
  const ITHELL_WELL_IDS = new Set([37308, 37309, 37310, 35880, 35881, 35882, 35883, 35884]);
  const ITHELL_EXAMINE_MARKERS = [
    new Set([37307, 1189, 10529]), new Set([37305, 8773]), new Set([37306]),
    new Set([37304, 8744]), new Set([37303, 35878, 35879]),
  ].map((markers) => new Set([...markers, 35878, 35879]));
  const MEILYR_DIG_SPOTS = [
    { x: 2225, y: 3133, message: "You dig up a clue scroll pointing to Zul-Andra." },
    { x: 2203, y: 3061, message: "You dig up a clue scroll pointing to Prifddinas's southern gate." },
    { x: 2240, y: 3269, message: "You dig up the final clue scroll. Read it to learn what to do next." },
  ];
  const LLETYA_GUIDE_NPC = "song-of-the-elves:lletya-guide-npc";
  const LLETYA_BAXTORIAN_NPC = "quest.song_of_the_elves.lletya-baxtorian-npc";
  const HEFIN_GUIDE_SPAWNED = "quest.song_of_the_elves.hefin-guide-spawned";
  const LLETYA_ARIANWYN_NPC = "quest.song_of_the_elves.lletya-arianwyn-npc";
  const LLETYA_MAWRTH_NPC = "song-of-the-elves:lletya-mawrth-npc";
  // The attack is on the cache's own copy of the village, 576 east and 3008 north of it (rsprox 236/911325 t1446-1750).
  const BURNING_LLETYA = { west: 2880, east: 2943, south: 6144, north: 6207 };
  const BURNING_LLETYA_ENTRY = [2910, 6174, 0];
  const LLETYA_CHILDREN = "quest.song_of_the_elves.lletya-children";
  const LLETYA_TRAITOR_REVEALED = "quest.song_of_the_elves.lletya-traitor-revealed";
  const LLETYA_ARIANWYN_CONFRONTED = "quest.song_of_the_elves.lletya-arianwyn-confronted";
  const LLETYA_BOSS = "quest.song_of_the_elves.lletya-boss";
  const FRAGMENT_DEFEATED = "quest.song_of_the_elves.fragment-defeated";
  // Set once her quest fight has begun: the scout's cave only asks to go back to it after that (returnToBattle).
  const FRAGMENT_FOUGHT = "quest.song_of_the_elves.fragment-fought";
  const ORB_CAVE_AREA = "quest.song_of_the_elves.orb-cave-area";
  const ORB_CAVE_ENTRY_PENDING = "song-of-the-elves:orb-cave-entry-pending";
  const YSGAWYN_RETURN_MEETING = "quest.song_of_the_elves.ysgawyn-return-meeting";
  const ELENA_PRE_MEETING_RESPONSE = "quest.song_of_the_elves.elena-pre-meeting-response";
  const CAMP_AREA = "quest.song_of_the_elves.camp-area";
  const CAMP_HOLES = "quest.song_of_the_elves.camp-holes";
  // This is the stackable Song of the Elves item. EXPLOSIVE_POTION (4045) is
  // the older, non-stackable Castle Wars barricade potion.
  const CAMP_EXPLOSIVE_ITEM = ItemIdentifiers.EXPLOSIVE_POTION_3;
  const CAMP_EXPLOSIVES = "quest.song_of_the_elves.camp-explosives";
  // Set by Baxtorian's chapter 17 talk at the camp. Elena hands out the
  // explosive potions only after it (236/911325: Baxtorian t3225-3240, Elena t3247).
  const CAMP_BAXTORIAN_BRIEFED = "quest.song_of_the_elves.camp-baxtorian-briefed";
  const CAMP_DEFENSE = "quest.song_of_the_elves.camp-defense";
  const CAMP_DEFENSE_COMPLETE = "quest.song_of_the_elves.camp-defense-complete";
  const CAMP_BATTLE = "quest.song_of_the_elves.camp-battle";
  const CAMP_ARRIVAL_STARTED = "quest.song_of_the_elves.camp-arrival-started";
  const TEMPLE_CUTSCENE_STARTED = "quest.song_of_the_elves.temple-cutscene-started";
  const CAMP_MEETING_HEARD = "song-of-the-elves:camp-meeting-heard";
  const CAMP_CAVE_ID = ObjectIdentifiers.CAVE_STAIRS_2;
  // The bits of CAMP_HOLES in order: the cache's holes 7 to 1 (locs 37317 to 37311).
  const CAMP_HOLE_TILES = [[2439, 6126], [2444, 6129], [2450, 6127], [2452, 6122], [2456, 6119], [2459, 6114], [2457, 6109]];
  const CAMP_CENTER = new Location(2445, 6092, 0);
  // rsprox 236/911325 t3178: where the Underground Pass scout's cave lands in the camp.
  const CAMP_CAVE_LANDING = new Location(2464, 6082, 0);
  const LIBRARY_SEAL_DATA = [
    { name: "ithell", id: ObjectIdentifiers.SEAL_OF_ITHELL, mapId: 36730, memory: NpcIdentifiers.MEMORY_OF_SEREN_2, tile: [2676, 6101, 1], tileRotation: 1 },
    { name: "cadarn", id: ObjectIdentifiers.SEAL_OF_CADARN, mapId: 36725, memory: NpcIdentifiers.MEMORY_OF_SEREN_3, tile: [2622, 6097, 0], tileRotation: 2 },
    { name: "crwys", id: ObjectIdentifiers.SEAL_OF_CRWYS, mapId: 36726, memory: NpcIdentifiers.MEMORY_OF_SEREN_4, tile: [2576, 6171, 1], tileRotation: 3 },
    { name: "amlodd", id: ObjectIdentifiers.SEAL_OF_AMLODD, mapId: 36727, memory: NpcIdentifiers.MEMORY_OF_SEREN_5, tile: [2614, 6157, 0], tileRotation: 1 },
    { name: "meilyr", id: ObjectIdentifiers.SEAL_OF_MEILYR, mapId: 36731, memory: NpcIdentifiers.MEMORY_OF_SEREN_6, tile: [2580, 6163, 2], tileRotation: 0 },
    { name: "hefin", id: ObjectIdentifiers.SEAL_OF_HEFIN, mapId: 36728, memory: NpcIdentifiers.MEMORY_OF_SEREN_7, tile: [2562, 6129, 2], tileRotation: 3 },
    { name: "trahaearn", id: ObjectIdentifiers.SEAL_OF_TRAHAEARN, mapId: 36732, memory: NpcIdentifiers.MEMORY_OF_SEREN_8, tile: [2646, 6143, 2], tileRotation: 3 },
    { name: "iorwerth", id: ObjectIdentifiers.SEAL_OF_IORWERTH, mapId: 36729, memory: NpcIdentifiers.MEMORY_OF_SEREN_9, tile: [2650, 6167, 1], tileRotation: 2 },
  ];
  // The cache's seal destination anchors are blocked object tiles. Land on
  // the adjacent clear floor so the player can approach the seal normally.
  const LIBRARY_MEMORY_ARRIVALS = [
    [2675, 6102, 1], [2623, 6098, 0], [2577, 6172, 1],
    [2613, 6158, 0], [2581, 6162, 2], [2563, 6130, 2],
    [2647, 6144, 2], [2651, 6168, 1],
  ];
  const PILLAR_ITEMS = [
    [ItemIdentifiers.NATURE_RUNE,"Nature rune",[]],
    [ItemIdentifiers.IRIT_LEAF,"Irit leaf",[ItemIdentifiers.GRIMY_IRIT_LEAF,
      ItemIdentifiers.ASSORTED_FLOWERS,ItemIdentifiers.BLACK_FLOWERS,ItemIdentifiers.BLUE_FLOWERS,
      ItemIdentifiers.MIXED_FLOWERS,ItemIdentifiers.ORANGE_FLOWERS,ItemIdentifiers.PURPLE_FLOWERS,
      ItemIdentifiers.RED_FLOWERS,ItemIdentifiers.WHITE_FLOWERS,ItemIdentifiers.YELLOW_FLOWERS]],
    [ItemIdentifiers.BLACK_DAGGER,"Black dagger",[ItemIdentifiers.BLACK_DAGGER_P_,ItemIdentifiers.BLACK_DAGGER_P_PLUS_,
      ItemIdentifiers.BLACK_DAGGER_P_PLUS_PLUS_,ItemIdentifiers.BLACK_KNIFE,ItemIdentifiers.BLACK_KNIFE_P_,
      ItemIdentifiers.BLACK_KNIFE_P_PLUS_,ItemIdentifiers.BLACK_KNIFE_P_PLUS_PLUS_]],
    [ItemIdentifiers.WINE_OF_ZAMORAK,"Wine of Zamorak",[ItemIdentifiers.ZAMORAK_BREW_4_]],
    [ItemIdentifiers.ADAMANT_CHAINBODY,"Adamant chainbody",[]],
    [ItemIdentifiers.CABBAGE,"Cabbage",[]],
  ];
  const FALLS_PILLAR_LOCATIONS = [
    [2600,9909,0],[2600,9911,0],[2600,9913,0],
    [2607,9911,0],[2607,9913,0],[2607,9909,0],
  ];
  const CHEMICALS = [ItemIdentifiers.BLUE_LIQUID, ItemIdentifiers.GREEN_POWDER, ItemIdentifiers.CLEAR_LIQUID, ItemIdentifiers.RED_POWDER];
  const ELENA_CABINET = ObjectIdentifiers.CABINET_23; // sote_chemical_cabinet
  /** A game message on the tick of the search (rsprox 242/900272, a normal world, tick 398: before Biohazard). */
  const ELENA_CABINET_NOTHING = "You search the cabinet but find nothing of interest.";
  const DISGUISE_BRIEFED = "song-of-the-elves:disguise-briefed";
  const ELENA_ESCAPE_PROGRESS = "song-of-the-elves:elena-escape-progress";
  const PRISON_ENTRY = 35791;
  const PRISON_EXIT = 35792;
  const PRISON_ELENA_BASE = 1150; // Cache multiloc NPC controlled by the quest stage.
  const DISGUISE = {
    STEEL_HELM: ItemIdentifiers.STEEL_FULL_HELM,
    STEEL_BODY: ItemIdentifiers.STEEL_PLATEBODY,
    STEEL_LEGS: ItemIdentifiers.STEEL_PLATELEGS,
    RED_DYE: ItemIdentifiers.RED_DYE,
    PURPLE_DYE: ItemIdentifiers.PURPLE_DYE,
    SILK: ItemIdentifiers.SILK,
    HELM: ItemIdentifiers.ARDOUGNE_KNIGHT_HELM,
    BODY: ItemIdentifiers.ARDOUGNE_KNIGHT_PLATEBODY,
    LEGS: ItemIdentifiers.ARDOUGNE_KNIGHT_PLATELEGS,
    TABARD: ItemIdentifiers.ARDOUGNE_KNIGHT_TABARD,
  };
  const MOURNER_OUTFIT = [
    [Equipment.HEAD_SLOT, ItemIdentifiers.GAS_MASK],
    [Equipment.BODY_SLOT, ItemIdentifiers.MOURNER_TOP],
    [Equipment.LEG_SLOT, ItemIdentifiers.MOURNER_TROUSERS],
    [Equipment.HANDS_SLOT, ItemIdentifiers.MOURNER_GLOVES],
    [Equipment.FEET_SLOT, ItemIdentifiers.MOURNER_BOOTS],
    [Equipment.CAPE_SLOT, ItemIdentifiers.MOURNER_CLOAK],
  ];
  const FLYING_HORSE_BARTENDER = 1319;
  const CITIZEN_SUPPORT = {
    "Priest": 6, "Nurse Sarah": 6, Chadwell: 4,
    "Silk merchant": 2, "Western baker": 4, "Eastern baker": 4,
    "Silver merchant": 2, "Gem merchant": 2, "Fur trader": 2,
    "Spice seller": 2, "Town Crier": 8, Zenesha: 3, Probita: 2,
    "Estate agent": 2, Aemad: 4, Kortan: 4,
    "Doctor Orbon": 6, Richard: 4, Bartender: 6,
  };
  const RESISTANCE_VARBITS = {
    "fire:AWdFbp": 9058, "fire:y9pqh3": 9059, "fire:Nn3EkA": 9060,
    "fire:east-farm": 9061, "fire:east-docks": 9062,
    "npc:west:nurse sarah": 9063, "npc:east:doctor orbon": 9064,
    "npc:west:chadwell": 9065, "npc:east:general-store": 9066,
    "npc:east:probita": 9067, "npc:east:zenesha": 9068,
    "npc:east:silk merchant": 9069, "npc:east:spice seller": 9070,
    "npc:east:fur trader": 9071, "npc:east:gem merchant": 9072,
    "npc:east:western baker": 9073, "npc:east:silver merchant": 9074,
    "npc:east:town crier": 9075, "npc:east:bartender": 9076,
    "npc:east:richard": 9077, "npc:east:priest": 9078,
    "npc:west:priest": 9079, "npc:east:estate agent": 9080,
    "npc:east:eastern baker": 9081,
  };
  const RESISTANCE_NEEDED = 80;
  const FIRE_SUPPORT = { "y9pqh3": 8, "Nn3EkA": 8, "AWdFbp": 8 };
  const STAGE = { NOT_STARTED: 0, STARTED: 10, COMPLETE: 200 };
  const IORWERTH_CAMP_TELEPORT_IDS = new Set([
    ItemIdentifiers.IORWERTH_CAMP_TELEPORT,
    ItemIdentifiers.IORWERTH_CAMP_TELEPORT_2,
  ]);
  const CHAPTERS = [
    "starting-out", "making-a-knightly-disguise", "freeing-elena",
    "meet-the-ardougne-resistance", "causing-an-insurrection",
    "vive-la-ardougne-r-volution", "battle-of-two-ardougnes",
    "face-to-face-with-lord-iorwerth", "retreating-to-lletya",
    "the-first-meeting", "visiting-baxtorian-falls",
    "preparing-to-enter-prifddinas", "the-grand-library-of-prifddinas",
    "reporting-back-after-the-revelations", "recovering-the-orb",
    "attack-on-lletya", "after-the-attack", "preparations-at-the-dwarf-camp",
    "sealing-the-underground-pass", "the-fragment-of-seren", "the-war-s-end",
  ];
  // Talk that follows Essyllt's death. A chapter number alone does not mean he is dead: 18 begins before the
  // siege, and 19 as soon as he arrives.
  const AFTER_ESSYLLT = new Set([
    "sealing-the-underground-pass-attack-of-the-iorwerth-upon-killing-essyllt",
    "the-fragment-of-seren-the-fragment-freed-at-last",
  ]);
  // Shared named NPCs whose generic transcript picker would otherwise stop at an
  // older "standard" variant after this quest. Keyed by cache NPC name; the page
  // and variant must both exist in the cross-page dialogue index.
  const POST_QUEST_DIALOGUE = {
    Edmond: ["Edmond", "standard-dialogue-after-the-song-of-the-elves-quest"],
    Elena: ["Elena", "after-song-of-the-elves"],
    Alrena: ["Alrena", "standard-dialogue-after-song-of-the-elves"],
    Eluned: ["Eluned", "standard-dialogue-after-song-of-the-elves"],
    "Councillor Halgrive": ["Councillor Halgrive", "standard-dialogue-after-song-of-the-elves"],
    "Martha Rehnison": ["Martha Rehnison", "standard-dialogue-after-song-of-the-elves"],
    "Ted Rehnison": ["Ted Rehnison", "standard-dialogue-after-song-of-the-elves"],
    "Milli Rehnison": ["Milli Rehnison", "standard-dialogue-after-song-of-the-elves"],
    Jethick: ["Jethick", "standard-dialogue-after-getting-rid-of-the-mourners-during-song-of-the-elves"],
  };
  const PLAGUE_CITY_KEY = "plague_city";
  const REQUIRED_QUESTS = [
    ["mournings_end_part_ii", "Mourning's End Part II"],
    ["making_history", "Making History"],
    ["druidic_ritual", "Druidic Ritual"],
  ];
  const REQUIRED_SKILLS = [
    [Skill.AGILITY, "Agility"], [Skill.CONSTRUCTION, "Construction"],
    [Skill.FARMING, "Farming"], [Skill.HERBLORE, "Herblore"],
    [Skill.HUNTER, "Hunter"], [Skill.MINING, "Mining"],
    [Skill.SMITHING, "Smithing"], [Skill.WOODCUTTING, "Woodcutting"],
  ];
  const REWARD_SKILLS = [
    [Skill.AGILITY, "Agility"], [Skill.CONSTRUCTION, "Construction"],
    [Skill.FARMING, "Farming"], [Skill.HERBLORE, "Herblore"],
    [Skill.HUNTER, "Hunter"], [Skill.MINING, "Mining"],
    [Skill.SMITHING, "Smithing"], [Skill.WOODCUTTING, "Woodcutting"],
  ];
  let quest;
  let retrieval;
  const battleInstances = new Map();
  const arianwynInstances = new Map();
  const libraryInstances = new Map();
  const fragmentInstances = new Map();
  const warEndActors = new Map();
  const campInstances = new Map();
  const orbCaveInstances = new Map();
  let ithellSymbolsInstalled = false;

  class LletyaStoryArea extends Area {
    postLeave(mobile) { if(mobile?.isPlayer?.() && mobile.getAsPlayer().getAttribute(VALLEY_FIGURE)!==true)clearPreparationActors(mobile.getAsPlayer()); }
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      if (quest.isComplete(player)) return;
      if (currentChapter(player) === 15) {
        player.moveTo(new Location(...BURNING_LLETYA_ENTRY));
        return;
      }
      if (currentChapter(player) === 16 && (Number(player.getAttribute(ITHELL_CLUE_STAGE)) || 0) > 0) {
        ensureIthellSymbolObjects();
      }
      const currentGuide=player.getAttribute(LLETYA_GUIDE_NPC);
      if(currentChapter(player)===12 && !currentGuide?.isRegistered?.()) {
        const guide=api.spawnNpc({id:NpcIdentifiers.LORD_IEUAN_AMLODD_2,x:2353,y:3179,z:0,wanderRadius:0,owner:player,ownerOnly:true});
        if(guide)player.setAttribute(LLETYA_GUIDE_NPC,guide);
      } else if(currentChapter(player)!==12 && currentGuide) {
        api.removeNpc(currentGuide);player.setAttribute(LLETYA_GUIDE_NPC,null);
      }
      // Lletya's map NPC is a cache scenery variant (5292) with no Talk-to
      // action. Use the cache's actual Talk-to Arianwyn variant for this chapter.
      const arianwynCurrent = player.getAttribute(LLETYA_ARIANWYN_NPC);
      if (currentChapter(player) === 13 && !arianwynCurrent?.isRegistered?.()) {
        const arianwyn = api.spawnNpc({ id: NpcIdentifiers.ARIANWYN_6, x: 2353, y: 3173, z: 0,
          wanderRadius: 0, owner: player, ownerOnly: true });
        if (arianwyn) player.setAttribute(LLETYA_ARIANWYN_NPC, arianwyn);
      }
      if (currentChapter(player) !== 13) {
        const arianwyn = player.getAttribute(LLETYA_ARIANWYN_NPC);
        if (arianwyn) api.removeNpc(arianwyn);
        player.setAttribute(LLETYA_ARIANWYN_NPC, null);
      }
      const baxtorian = player.getAttribute(LLETYA_BAXTORIAN_NPC);
      const chapter = currentChapter(player);
      if ([8,9].includes(chapter)) ensureFirstMeetingActors(player);
      if (chapter===11)ensurePreparationActors(player);
      const campRetry = chapter === 19 && player.getAttribute(CAMP_DEFENSE_COMPLETE) === true &&
        player.getAttribute(FRAGMENT_DEFEATED) !== true;
      if (([16, 17].includes(chapter) || campRetry) && !baxtorian?.isRegistered?.()) {
        const npc = api.spawnNpc({ id: NpcIdentifiers.BAXTORIAN, x: 2352, y: 3170, z: 0,
          wanderRadius: 0, owner: player, ownerOnly: true });
        if (npc) player.setAttribute(LLETYA_BAXTORIAN_NPC, npc);
      } else if (!([16, 17].includes(chapter) || campRetry) && baxtorian) {
        api.removeNpc(baxtorian);
        player.setAttribute(LLETYA_BAXTORIAN_NPC, null);
      }
      const kelyn = player.getAttribute(ITHELL_KELYN_NPC);
      const awaitingKelyn = currentChapter(player) === 16 && player.getAttribute(ITHELL_STATUE) === true &&
        player.getAttribute(ITHELL_RECRUITED) !== true;
      if (awaitingKelyn && !kelyn?.isRegistered?.()) {
        const npc = api.spawnNpc({ id: NpcIdentifiers.LADY_KELYN_ITHELL, x: 2334, y: 3169, z: 0,
          wanderRadius: 0, owner: player, ownerOnly: true });
        if (npc) player.setAttribute(ITHELL_KELYN_NPC, npc);
      } else if (!awaitingKelyn && kelyn) {
        api.removeNpc(kelyn);
        player.setAttribute(ITHELL_KELYN_NPC, null);
      }
    }
  }

  /** The village under attack, for the whole of chapter 15: Mawrth until the orb is taken, then Arianwyn. */
  class BurningLletyaArea extends Area {
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      if (quest.isComplete(player) || currentChapter(player) !== 15) {
        player.moveTo(new Location(2353, 3172, 0));
        return;
      }
      const revealed = player.getAttribute(LLETYA_TRAITOR_REVEALED) === true;
      this.keep(player, LLETYA_MAWRTH_NPC, !revealed && { id: NpcIdentifiers.MAWRTH_2, x: 2911, y: 6175 });
      this.keep(player, LLETYA_ARIANWYN_NPC, revealed && { id: NpcIdentifiers.ARIANWYN_6, x: 2906, y: 6179 });
    }

    keep(player, key, wanted) {
      const npc = player.getAttribute(key);
      if (!wanted) {
        if (npc) api.removeNpc(npc);
        if (npc) player.setAttribute(key, null);
      } else if (!npc?.isRegistered?.()) {
        player.setAttribute(key, api.spawnNpc({ ...wanted, z: 0, wanderRadius: 0, owner: player, ownerOnly: true }));
      }
    }

    postLeave(mobile) {
      if (!mobile?.isPlayer?.()) return;
      this.keep(mobile.getAsPlayer(), LLETYA_MAWRTH_NPC, null);
      this.keep(mobile.getAsPlayer(), LLETYA_ARIANWYN_NPC, null);
    }
  }

  class MeilyrPassArea extends Area {
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      const existing = player.getAttribute(MEILYR_FFION_NPC);
      if (quest.isComplete(player) || currentChapter(player) !== 16 ||
        (Number(player.getAttribute(MEILYR_CLUE)) || 0) < 4) {
        if (existing) api.removeNpc(existing);
        player.setAttribute(MEILYR_FFION_NPC, null);
        return;
      }
      ensureMeilyrAtPass(player);
    }
  }

  class YsgawynClearingArea extends Area {
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      const existing = player.getAttribute(YSGAWYN_CLEARING_NPC);
      if (quest.isComplete(player) || currentChapter(player) !== 14 ||
        Number(player.getAttribute(YSGAWYN_TRACK_STEP) ?? 0) < YSGAWYN_TRACKS.length + 1) {
        if (existing) api.removeNpc(existing);
        player.setAttribute(YSGAWYN_CLEARING_NPC, null);
        return;
      }
      if (existing?.isRegistered?.()) return;
      const ysgawyn = api.spawnNpc({ id: NpcIdentifiers.YSGAWYN, x: 2256, y: 3168, z: 0,
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (ysgawyn) player.setAttribute(YSGAWYN_CLEARING_NPC, ysgawyn);
    }
  }

  class HefinStoryArea extends Area {
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      if (quest.isComplete(player) || currentChapter(player) !== 14 ||
        player.getAttribute(HEFIN_CLUE_HEARD) !== true) return;
      const existing = player.getAttribute(HEFIN_GUIDE_SPAWNED);
      if (existing?.isRegistered?.()) return;
      const hermit = api.spawnNpc({ id: NpcIdentifiers.ELF_HERMIT, x: 2277, y: 3093, z: 0,
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (hermit) player.setAttribute(HEFIN_GUIDE_SPAWNED, hermit);
    }
  }

  class ArdougneBattleArea extends PrivateArea {
    constructor(battle, owner) {
      const bounds = battle === "west"
        ? [new Boundary(2504, 2568, 3256, 3336, 0), new Boundary(2024, 2056, 4616, 4664, 0)]
        : [new Boundary(2568, 2615, 3268, 3340, 0), new Boundary(2568, 2615, 3268, 3340, 1)];
      super(bounds);
      this.battle = battle;
      this.owner = owner;
    }

    canAttack(attacker, target) {
      const attackerInBattle = attacker?.getArea?.() === this;
      const targetInBattle = target?.getArea?.() === this;
      if ([NpcIdentifiers.ELENA_3, NpcIdentifiers.COUNCILLOR_HALGRIVE_3, NpcIdentifiers.ESSYLLT_2].includes(target?.getId?.())) return false;
      if (attackerInBattle || targetInBattle) return attackerInBattle && targetInBattle;
      return null;
    }

    isMulti() {
      return true;
    }

    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      // The logout step below puts back only a player who logs out in the battle, not one who died or teleported out.
      if (mobile?.isPlayer?.() && mobile.getAttribute(BATTLE_AREA) === this
        && !(logout && this.getBoundaries().some((boundary) => boundary.inside(mobile.getLocation())))) {
        mobile.setAttribute(BATTLE_AREA, null);
      }
      if (this.isDestroyed?.()) battleInstances.delete(this);
    }
  }

  class OrbSupplyArea extends PrivateArea {
    constructor(owner) {
      super([new Boundary(2194, 2208, 9674, 9686, 0)]);
      this.owner = owner;
    }
    isMulti() { return true; }
    canAttack(attacker, target) {
      const attackerHere = attacker?.getArea?.() === this;
      const targetHere = target?.getArea?.() === this;
      if (attackerHere || targetHere) {
        const state = orbCaveInstances.get(this);
        if (state && !state.ambushStarted) return false;
        return attackerHere && targetHere;
      }
      return null;
    }
    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      if (this.isDestroyed()) orbCaveInstances.delete(this);
    }
  }

  class GrandLibraryArea extends PrivateArea {
    constructor(owner) {
      super([
        new Boundary(2548, 2690, 6078, 6220, 0),
        new Boundary(2548, 2690, 6078, 6220, 1),
        new Boundary(2548, 2690, 6078, 6220, 2),
      ]);
      this.owner = owner;
    }

    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      if (this.isDestroyed()) libraryInstances.delete(this.owner);
    }

    resolveObject(id, location) {
      return this.getObjects().find((object) => object.getId() === id &&
        object.getLocation().equals(location)) ?? null;
    }
  }

  // rsprox 20261212T122409 (rematch, ticks 638 and 819): REBUILD_REGION copies only chunks 408-415 x 736-743
  // of level 1 to level 0 and leaves every other chunk empty, so the client draws black around the arena.
  const FRAGMENT_SOURCE_CHUNK_X = 408;
  const FRAGMENT_SOURCE_CHUNK_Y = 736;
  const FRAGMENT_CHUNKS = 8;

  class FragmentArea extends api.core.TemplatedInstanceArea {
    constructor(owner) {
      super(FRAGMENT_CHUNKS, FRAGMENT_CHUNKS);
      this.copySquare(FRAGMENT_CHUNKS, FRAGMENT_SOURCE_CHUNK_X, FRAGMENT_SOURCE_CHUNK_Y, 1, 0, 0, 0, 0);
      this.owner = owner;
    }

    /** The instance's copy of a level-1 tile of the real arena. */
    arenaTile(x, y) {
      return this.tile(x - FRAGMENT_SOURCE_CHUNK_X * 8, y - FRAGMENT_SOURCE_CHUNK_Y * 8, 0);
    }

    isMulti() { return true; }

    npcAggression(player, npc) {
      const state = fragmentInstances.get(this);
      return state && state.player === player && (npc === state.boss ||
        state.clones.includes(npc) || state.beams.has(npc)) ? false : null;
    }

    canAttack(attacker, target) {
      const attackerHere = attacker?.getArea?.() === this;
      const targetHere = target?.getArea?.() === this;
      if (attackerHere || targetHere) return attackerHere && targetHere;
      return null;
    }

    postLeave(mobile, logout) {
      // A logout saves the player where they stand: off the copy, which is gone on relog, to the rematch's
      // return tile or the passage west of the real chamber.
      const player = mobile?.isPlayer?.() ? mobile.getAsPlayer() : null;
      if (logout && player?.getAttribute(FRAGMENT_AREA) === this) {
        player.moveTo(player.getAttribute(FRAGMENT_REMATCH) ? REMATCH_RETURN : FRAGMENT_QUEST_EXIT);
      }
      super.postLeave(mobile, logout);
      if (!this.isDestroyed()) return;
      const state = fragmentInstances.get(this);
      if (!state) return;
      state.finished = true;
      if (state.player.getAttribute(FRAGMENT_AREA) === this) {
        state.player.setAttribute(FRAGMENT_AREA, null);
        state.player.setAttribute(FRAGMENT_REMATCH, false); // left by any route
      }
      state.player.setAttribute(TEMPLE_CUTSCENE_STARTED, false);
      fragmentInstances.delete(this);
    }

    process(mobile) {
      if (!mobile?.isNpc?.()) return;
      const state = fragmentInstances.get(this);
      if (!state || state.finished || (mobile !== state.boss &&
        !state.clones.includes(mobile) && !state.beams.has(mobile))) return;
      if (mobile === state.boss && mobile.getHitpoints() <= 0) return;
      mobile.setScriptedMovement(true);
      mobile.getCombat().getLastAttack().reset();
      if (mobile !== state.boss) return;
      const now = World.getProcessCycle();
      if (state.lastCycle === now) return;
      state.lastCycle = now;
      if (!state.introStarted) {
        state.introStarted = true;
        startTranscript(api, state.player, NpcIdentifiers.FRAGMENT_OF_SEREN, PAGE,
          "the-fragment-of-seren-the-fragment-enraged");
      }
      if (!state.introFinished) {
        if (state.player.getDialogueManager?.()?.isActive?.()) {
          state.nextAttackAt = now + 4;
          return;
        }
        state.introFinished = true;
      }
      runFragmentTick(this, state, now);
    }
  }

  class LletyaArianwynArea extends PrivateArea {
    constructor(owner) {
      super([new Boundary(BURNING_LLETYA.west, BURNING_LLETYA.east, BURNING_LLETYA.south, BURNING_LLETYA.north, 0)]);
      this.owner = owner;
    }
    isMulti() { return true; }
    canAttack(attacker, target) {
      const a = attacker?.getArea?.() === this;
      const t = target?.getArea?.() === this;
      if (a || t) return a && t;
      return null;
    }
    process(mobile) {
      const state = arianwynInstances.get(this);
      if (!state || mobile !== state.player || state.finished) return;
      const cycle = World.getProcessCycle();
      if (state.lastCycle === cycle) return;
      state.lastCycle = cycle;
      // This fight uses normal hit queues but drives its warning specials from
      // the private-area tick. Refresh engagement between player attack cycles.
      state.boss.getCombat().getLastAttack().reset();
      if (state.boss.getHitpoints() <= 60) {
        finishArianwynEncounter(this, state);
        return;
      }
      if (state.bomb && cycle >= state.bomb.impactAt) {
        const loc = state.player.getLocation();
        if (loc.getX() === state.bomb.x && loc.getY() === state.bomb.y) {
          const damage = 18 + Math.floor(Math.random() * 19);
          state.player.getCombat().getHitQueue().addPendingDamage([
            new HitDamage(damage, HitMask.RED).setSource(state.boss),
          ]);
          state.player.sendMessage("The orange arrow explodes beneath you.");
        } else {
          state.player.sendMessage("You avoid the orange arrow's blast.");
        }
        state.bomb = null;
      }
      if (cycle < state.nextSpecialAt) return;
      state.nextSpecialAt = cycle + 9;
      if (state.specialCount++ % 2 === 0) {
        api.core.PrayerHandler.deactivatePrayers(state.player);
        state.player.sendMessage("Arianwyn's purple arrow disables your prayers!");
      } else {
        const loc = state.player.getLocation();
        state.bomb = { x: loc.getX(), y: loc.getY(), impactAt: cycle + 2 };
        state.player.sendMessage("An orange arrow lands at your feet. Move before it explodes!");
      }
    }
    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      if (this.isDestroyed()) arianwynInstances.delete(this);
    }
  }

  class FragmentThresholdArea extends Area {
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      if (currentChapter(player) !== 19 || player.getAttribute(CAMP_BATTLE) !== true ||
        player.getAttribute(FRAGMENT_DEFEATED) === true || player.getAttribute(FRAGMENT_AREA)) return;
      if (player.getAttribute(TEMPLE_CUTSCENE_STARTED) === true) {
        if (player.getDialogueManager?.()?.isActive?.()) return;
        player.setAttribute(TEMPLE_CUTSCENE_STARTED, false);
      }
      player.setAttribute(TEMPLE_CUTSCENE_STARTED, true);
      startTranscript(api, player, NpcIdentifiers.LORD_IORWERTH_2, PAGE,
        "the-fragment-of-seren-the-fragment-freed-at-last");
    }
  }

  class DwarvenCampArea extends PrivateArea {
    constructor(owner) {
      super([new Boundary(2424, 2472, 6078, 6142, 0)]);
      this.owner = owner;
    }
    isMulti() { return true; }
    canAttack(attacker, target) {
      const a = attacker?.getArea?.() === this;
      const t = target?.getArea?.() === this;
      const state = campInstances.get(this);
      if (state?.essylltPending && (a || t)) return false;
      if (state?.arrivalActors?.has(attacker) || state?.arrivalActors?.has(target)) return false;
      if (a || t) return a && t;
      return null;
    }
    process(mobile) {
      const state = campInstances.get(this);
      if (!state) return;
      // Drive the siege from its owner so it keeps advancing after the last
      // add dies; relying on an NPC tick can strand the timer when the Set
      // still contains a dead or despawned attacker.
      if (mobile !== state.player) return;
      const cycle = World.getProcessCycle();
      if (state.lastCycle === cycle) return;
      state.lastCycle = cycle;
      if (state.pendingArrivalAt && cycle >= state.pendingArrivalAt) {
        state.pendingArrivalAt = 0;
        state.arrivalTranscriptStarted = true;
        state.player.setAttribute(CAMP_ARRIVAL_STARTED, true);
        startTranscript(api, state.player, NpcIdentifiers.ELENA_3, PAGE,
          "sealing-the-underground-pass-attack-of-the-iorwerth-upon-killing-essyllt");
        return;
      }
      if (state.pendingEssylltAt && cycle >= state.pendingEssylltAt) {
        state.pendingEssylltAt = 0;
        startTranscript(api, state.player, NpcIdentifiers.ELENA_3, PAGE,
          "sealing-the-underground-pass-attack-of-the-iorwerth-upon-successfully-defending-the-dwarf-camp");
        return;
      }
      if (!state.defending || state.finished) return;
      for (const npc of state.attackers) {
        if (npc.getHitpoints?.() <= 0 || npc.getArea?.() !== this) state.attackers.delete(npc);
      }
      if (cycle >= state.endsAt) finishCampDefense(this, state);
      else if (cycle >= state.nextWaveAt && state.attackers.size < 3) spawnCampAttacker(this, state);
    }
    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      if (this.isDestroyed()) campInstances.delete(this);
    }
  }

  class DwarvenCampAccessArea extends Area {
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      if (currentChapter(player) < 17 || currentChapter(player) > 19 || quest.isComplete(player)) return;
      if (player.getArea?.() instanceof DwarvenCampArea) return;
      ensureDwarvenCamp(player);
    }
  }

  /**
   * Plague City done but the scroll unread (stage 30 is Plague City's): Edmond's own dialogue first,
   * a new scroll when none is carried and his thanks when one is (Plague City capture
   * 20261110T113734-5ab63b4 tick 889, scroll carried).
   */
  function needsEdmondScroll(player) {
    const request = { player, key: PLAGUE_CITY_KEY, stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    const READ_SCROLL_STAGE = 30;
    return Number(request.stage) < READ_SCROLL_STAGE;
  }

  function hasQuest(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }
  function requirementsMet(player) {
    return REQUIRED_QUESTS.every(([key]) => hasQuest(player, key)) &&
      REQUIRED_SKILLS.every(([skill]) => player.getSkillManager().getMaxLevel(skill) >= 70);
  }
  function explainRequirements(player) {
    for (const [key, name] of REQUIRED_QUESTS) if (!hasQuest(player, key)) {
      player.sendMessage(`You must have completed ${name} to start this quest.`);
    }
    for (const [skill, name] of REQUIRED_SKILLS) if (player.getSkillManager().getMaxLevel(skill) < 70) {
      player.sendMessage(`You need 70 ${name} to start this quest.`);
    }
  }
  function onStart(event) {
    if (event?.hook !== START_HOOK || !event.player || quest.isStarted(event.player)) return;
    if (!requirementsMet(event.player)) { explainRequirements(event.player); return; }
    quest.setStage(event.player, STAGE.STARTED);
  }
  function chapterFor(variant) {
    return CHAPTERS.findIndex((chapter) => variant === chapter || variant.startsWith(`${chapter}-`));
  }
  function postQuestVariant(event) {
    const entry = POST_QUEST_DIALOGUE[event?.definition?.getName?.()];
    if (!entry) return null;
    const [page, variant] = entry;
    const record = event.pages?.find((candidate) => candidate.page === page);
    return record?.variants?.includes(variant) ? { page, variant } : null;
  }
  /** Jethick's town-square form in West Ardougne (5312 resolves to it while he is in town);
   * the Rehnison basement spawn (3983 -> 8806) keeps the resistance talks. */
  const JETHICK_TOWN_FORM = 8974;
  const JETHICK_MOURNERS_VARIANT = "standard-dialogue-after-getting-rid-of-the-mourners-during-song-of-the-elves";

  /**
   * Jethick back in West Ardougne after the insurrection chapters, when the mourners have
   * been driven out, greets the player as a friend (Wiki: Transcript:Jethick). Plague City's
   * selector answers before this quest's for him, so Talk-to in town starts his variant
   * exactly; the basement form and earlier chapters keep their own talks.
   */
  function talkJethick(event) {
    const { player, npc, npcId } = event;
    if (!player || npcId !== JETHICK_TOWN_FORM || currentChapter(player) < 4) return false;
    event.handled = true;
    const request = {
      player, npc, npcId,
      variant: { page: "Jethick", variant: JETHICK_MOURNERS_VARIANT },
      exact: true, handled: false,
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    return true;
  }

  function selectVariant(event) {
    const player = event?.player;
    if (!player) return null;
    if (quest.isComplete(player)) return postQuestVariant(event);
    // Jethick back in West Ardougne after the insurrection chapters (his town form is
    // hidden while he is with the resistance): the mourners-gone greeting.
    if (event.npcId === JETHICK_TOWN_FORM && currentChapter(player) >= 4) {
      const record = event.pages?.find((entry) => entry.page === "Jethick");
      if (record?.variants?.includes(JETHICK_MOURNERS_VARIANT)) return { page: "Jethick", variant: JETHICK_MOURNERS_VARIANT };
    }
    // Arvel's own talk after the attack on Lletya (chapter 16 on), on his page.
    if (event.definition?.getName?.() === "Arvel" && currentChapter(player) >= 16) {
      const variant = "during-song-of-the-elves-after-the-attack-on-lletya";
      const arvelPage = event.pages?.find((entry) => entry.page === "Arvel");
      if (arvelPage?.variants?.includes(variant)) return { page: "Arvel", variant };
    }
    const page = event.pages?.find((entry) => entry.page === PAGE);
    if (!page) return null;
    const value = quest.getStage(player);
    if (value === STAGE.NOT_STARTED) {
      if (event.definition?.getName?.() !== "Edmond" || !requirementsMet(player)) return null;
      return page.variants.includes("starting-out-talking-to-edmond")
        ? { page: PAGE, variant: "starting-out-talking-to-edmond" } : null;
    }
    const candidates = page.variants.map((variant) => ({ variant, chapter: chapterFor(variant) }))
      .filter((entry) => entry.chapter >= 0);
    if (!candidates.length) return null;
    let current = candidates.filter((entry) => entry.chapter === currentChapter(player));
    if (player.getAttribute(CAMP_BATTLE) !== true && current.some((entry) => AFTER_ESSYLLT.has(entry.variant))) {
      current = current.filter((entry) => !AFTER_ESSYLLT.has(entry.variant));
      // Nothing else for this chapter: their talk at the dwarf camp, if they have one.
      if (!current.length) {
        current = candidates.filter((entry) => entry.variant.startsWith("preparations-at-the-dwarf-camp-talking-to-") && !entry.variant.endsWith("-at-lletya"));
      }
    }
    const selected = current.find((entry) => !entry.variant.includes("again")) ?? current[0] ?? candidates[0];
    return { page: PAGE, variant: selected.variant };
  }
  function currentChapter(player) {
    if (quest.isComplete(player)) return CHAPTERS.length - 1;
    const lateChapter = Number(player.getAttribute(LATE_CHAPTER));
    if (Number.isInteger(lateChapter) && lateChapter >= 19) return Math.min(lateChapter, 20);
    const value = quest.getStage(player);
    if (value >= STAGE.COMPLETE) return 18;
    // Stage is advanced by the transcript milestones below; cap it to the final chapter.
    return Math.min(CHAPTERS.length - 1, Math.max(0, Math.floor((value - STAGE.STARTED) / 10)));
  }
  function clearWarEndActors(player) {
    for (const npc of warEndActors.get(player) ?? []) api.removeNpc(npc);
    warEndActors.delete(player);
  }
  function ensureWarEndActors(player) {
    const done = player.getAttribute(WAR_END_ARIANWYN_DONE) === true;
    const actors = warEndActors.get(player) ?? [];
    if (actors.some(npc => npc.isRegistered?.())) return;
    clearWarEndActors(player);
    const definitions = done
      ? [
        { id: NpcIdentifiers.BAXTORIAN, x: 2240, y: 3265, z: 0 },
        { id: NpcIdentifiers.ELENA, x: 2242, y: 3265, z: 0 },
      ]
      : [{ id: NpcIdentifiers.ARIANWYN_6, x: 2242, y: 3265, z: 0 }];
    const spawned = definitions.map(definition => api.spawnNpc({ ...definition, wanderRadius: 0,
      owner: player, ownerOnly: true })).filter(Boolean);
    warEndActors.set(player, spawned);
  }
  function finishWarEndArianwynLine(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 20 || player.getAttribute(WAR_END_ARIANWYN_DONE) === true ||
      event.text !== "And I you. Farewell friend.") return;
    event.after = () => {
      player.setAttribute(WAR_END_ARIANWYN_DONE, true);
      clearWarEndActors(player);
      ensureWarEndActors(player);
    };
  }
  /** The tabard gets one step further; it never goes back (another tabard is asked for and paid for the same way). */
  function advanceTabard(player, to) {
    if (currentChapter(player) !== 1 || (Number(player.getAttribute(TABARD_PROGRESS)) || 0) >= to) return;
    player.setAttribute(TABARD_PROGRESS, to);
    sendProgress(player);
  }
  function askForTabardMaterials(event) {
    if (event?.player && event.npcId === NpcIdentifiers.ALRENA && event.text?.includes("Could you bring me some silk and some purple dye")) {
      event.before = () => advanceTabard(event.player, TABARD.asked);
    }
  }
  const EDMOND_TOLD = [["Well... She's right. The plague is a lie.", 6], ["All the mourners are actually Iorwerth elves", 8]];
  function finishDisguiseBriefing(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 1 || ![NpcIdentifiers.EDMOND, NpcIdentifiers.EDMOND_2].includes(event.npcId)) return;
    // His first talk shows how far it is (rsprox 236/911323 ticks 1196 and 1218). Broken off, it starts again from 4.
    const told = EDMOND_TOLD.find(([line]) => event.text?.startsWith(line));
    if (told && player.getAttribute(DISGUISE_BRIEFED) !== true) {
      event.before = () => player.getPacketSender().sendVarbit(9016, told[1]);
    } else if (event.text?.startsWith("My wife should be able to help you with the tabard.")) {
      event.before = () => {
        player.setAttribute(DISGUISE_BRIEFED, true);
        sendProgress(player);
      };
    } else if (wearingDisguise(player) && event.text?.includes("Now get yourself down to the prison")) {
      event.after = () => setChapter(player, 2);
    }
  }
  function onPlayerLogout(event) {
    const player = event?.player;
    if (!player) return;
    if (inRematch(player)) endRematch(player);
    clearWarEndActors(player);
    clearEarlyStoryActors(player);
    clearFallsActors(player);
    clearPreparationActors(player);
    for (const key of [LLETYA_GUIDE_NPC, LLETYA_MAWRTH_NPC, LLETYA_ARIANWYN_NPC, LLETYA_BAXTORIAN_NPC, ITHELL_KELYN_NPC,
      MEILYR_FFION_NPC, YSGAWYN_CLEARING_NPC, HEFIN_GUIDE_SPAWNED]) {
      const npc = player.getAttribute(key);
      if (npc) api.removeNpc(npc);
      player.setAttribute(key, null);
    }
    const area = player.getAttribute(BATTLE_AREA);
    if (area instanceof ArdougneBattleArea) {
      if (!area.isDestroyed()) area.leave(player, true);
      player.setAttribute(BATTLE_AREA, null);
      player.moveTo(new Location(2537, 9745, 0));
    }
  }
  function onAction(event) {
    finishIncitement(event);
    if (handleEarlyStoryAction(event)) return;
    if (handlePreparationAction(event)) return;
    const player = event?.player;
    if (!player || quest.isComplete(player)) return;
    if (event.kind === "message" && event.stepId === "zc7ehX" && currentChapter(player) === 14) {
      player.setAttribute(YSGAWYN_RETURN_MEETING, true);
    }
    if (inLibrary(player) && event.action === "open_interface" && event.target === "An") {
      event.handled = true;
      const { CountdownTask, TaskManager } = api.core;
      TaskManager.submit(new CountdownTask(player, 1, () => {
        if (player.isRegistered?.() !== false && inLibrary(player)) openLibraryTeleportMenu(player);
      }));
      return;
    }
    if (inLibrary(player) && event.action === "teleport" &&
      event.text === "The player is teleported to the central chamber.") {
      event.handled = true;
      player.moveTo(new Location(2623, 6117, 1)); // rsprox 236/911323 t5771
      return;
    }
    const inventory = player.getInventory();
    if (event.stepId === "_moa2Q" && hasItems(player, [DISGUISE.STEEL_HELM, DISGUISE.RED_DYE])) {
      inventory.deleteNumber(DISGUISE.STEEL_HELM, 1);
      inventory.deleteNumber(DISGUISE.RED_DYE, 1);
      inventory.adds(DISGUISE.HELM, 1);
    } else if (event.stepId === "I5Jusz" && hasItems(player, [DISGUISE.STEEL_BODY, DISGUISE.TABARD])) {
      inventory.deleteNumber(DISGUISE.STEEL_BODY, 1);
      inventory.deleteNumber(DISGUISE.TABARD, 1);
      inventory.adds(DISGUISE.BODY, 1);
    } else if (["tNiXqt", "0nVxB-"].includes(event.stepId)) {
      // A tabard already paid for (the player logged out before it was given) is given now, not paid for again.
      if (player.getAttribute(TABARD_PAID) === true) {
        event.handled = true;
        if (inventory.getFreeSlots() < 1) {
          event.end = true;
          player.sendMessage("Make room in your inventory for the tabard.");
        }
        return;
      }
      // Alrena makes the tabard from the silk and purple dye handed over here: without them there is no tabard, and
      // the conversation ends here (`handled` alone only hides this line; her "Here you go" would still follow).
      if (!hasItems(player, [DISGUISE.SILK, DISGUISE.PURPLE_DYE])) {
        event.handled = true;
        event.end = true;
        player.sendMessage("You need some silk and some purple dye for Alrena to make the tabard.");
        return;
      }
      inventory.deleteNumber(DISGUISE.SILK, 1);
      inventory.deleteNumber(DISGUISE.PURPLE_DYE, 1);
      player.setAttribute(TABARD_PAID, true);
      advanceTabard(player, TABARD.paid);
    } else if (["Y45282", "bGd6H8"].includes(event.stepId)) {
      // Only the tabard paid for at the step before; the silk and dye were taken there, not a second set here.
      if (player.getAttribute(TABARD_PAID) !== true) return;
      const held = inventory.getAmount(DISGUISE.TABARD);
      inventory.adds(DISGUISE.TABARD, 1);
      if (inventory.getAmount(DISGUISE.TABARD) === held) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.setAttribute(TABARD_PAID, false);
      advanceTabard(player, TABARD.made);
    } else if (["QMXa3C", "taCC98"].includes(event.stepId)) {
      if (!CHEMICALS.some(id => inventory.getAmount(id) > 0) && inventory.getFreeSlots() < 1) {
        event.handled = true;
        player.sendMessage("Make room in your inventory before taking a chemical.");
        return;
      }
      if (event.stepId === "taCC98") {
        for (const id of CHEMICALS) inventory.deleteNumber(id, inventory.getAmount(id));
      }
      const chemical = Number(player.getAttribute(CHEMICAL_CHOICE)) || ItemIdentifiers.CLEAR_LIQUID;
      if (inventory.getAmount(chemical) === 0) inventory.adds(chemical, 1);
      player.setAttribute(CHEMICAL_CHOICE, 0);
      event.box = { items: [chemical] }; // rsprox 236/911323, tick 1511; the box for a swapped chemical is ours
      // Only from 22: at 20 she has not asked for it yet, and at 26 she has hers already.
      if (chemical === ItemIdentifiers.CLEAR_LIQUID && currentChapter(player) === 2
        && Number(player.getAttribute(ELENA_ESCAPE_PROGRESS)) === 22) {
        player.setAttribute(ELENA_ESCAPE_PROGRESS, 24);
        player.getPacketSender().sendVarbit(9016, 24);
      }
    } else if (event.stepId === "UKZF0V") {
      event.box = { items: [chemicalShown(player)] }; // rsprox 236/911323, tick 1591; the box for a wrong chemical is ours
    } else if (event.stepId === "PZ3EOG") {
      event.box = { items: [chemicalShown(player)] }; // tick 1597
      inventory.deleteNumber(ItemIdentifiers.CLEAR_LIQUID, 1);
      player.setAttribute(ELENA_ESCAPE_PROGRESS, 26);
      player.getPacketSender().sendVarbit(9016, 26);
    }
    if (FIRE_SUPPORT[event.stepId] && currentChapter(player) === 4 && wearingMourner(player)) {
      addResistanceSupport(player, FIRE_SUPPORT[event.stepId], `fire:${event.stepId}`, event);
    }
    if (event.kind === "message") {
      const itemByMessage = {
        "5Ndx0y": ItemIdentifiers.ODE_TO_ETERNITY,
        "eS601c": ItemIdentifiers.CRYSTAL_SEED_3,
        "0lNCRc": ItemIdentifiers.ELDER_CADANTINE,
        "edE31_": ItemIdentifiers.CRYSTAL_5,
        "_Q1RaJ": ItemIdentifiers.ORB_OF_LIGHT_5,
      };
      const itemId = itemByMessage[event.stepId];
      if (itemId) {
        if (inventory.getFreeSlots() > 0 && inventory.getAmount(itemId) === 0) {
          inventory.adds(itemId, 1);
          event.box = { items: [itemId] };
          if (itemId === ItemIdentifiers.ORB_OF_LIGHT_5 && currentChapter(player) === 14) {
            player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
          }
          syncStory(player);
          if (itemId === ItemIdentifiers.ODE_TO_ETERNITY) {
            if (!player.getAttribute(FALLS_ORDER)) randomizeFallsOrder(player);
          }
        } else if (inventory.getFreeSlots() === 0) {
          event.handled = true;
          player.sendMessage("You need an empty inventory slot before you can take that.");
        }
      }
      if (event.stepId === "vh7Q_s") giveMeilyrClue(player, event);
      if (event.stepId === "ITn7ep") {
        if(currentChapter(player)===11 && player.getAttribute(TRAHAEARN_REPAIRED)!==true){
          inventory.deleteNumber(ItemIdentifiers.RUNITE_BAR,1);player.setAttribute(TRAHAEARN_REPAIRED,true);
          player.setAttribute(TRAHAEARN_CREVICE,5);player.getPacketSender().sendVarbit(TRAHAEARN_CREVICE_VARBIT,5);
        }
      }
      if (event.stepId === "koxQh3") player.setAttribute(REVELATIONS_MEETING_STARTED, true);
      if (event.stepId === "XhOxpi") {
        setChapter(player, 15);
        player.moveTo(new Location(...BURNING_LLETYA_ENTRY));
        startTranscript(api, player, NpcIdentifiers.MAWRTH_3, PAGE, "attack-on-lletya-a-village-on-fire");
      }
      if (event.stepId === "UNrb5z") recordElder(player, 1);
      if (event.stepId === "K9K0W4") recordElder(player, 2);
      const messageChapter = ACTION_CHAPTER[event.stepId];
      if (messageChapter !== undefined) setChapter(player, messageChapter);
      if (event.stepId === "U-Vihn") {
        player.setAttribute(ITHELL_RECRUITED, true);
        recordElder(player, 4);
        sendIthellMeilyrVarbits(player);
      }
      if (event.stepId === "S3ME_F") {
        inventory.deleteNumber(meilyrClueItem(player), 1);
        recordElder(player, 8);
        sendIthellMeilyrVarbits(player);
      }
      if (event.stepId === "gBRsQm") {
        if (inventory.getAmount(CAMP_EXPLOSIVE_ITEM) === 0 && inventory.getFreeSlots() < 1) {
          event.handled = true;
          player.sendMessage("You need one empty inventory slot for Elena's stackable explosive potions.");
          return;
        }
        if (inventory.getAmount(CAMP_EXPLOSIVE_ITEM) === 0) inventory.adds(CAMP_EXPLOSIVE_ITEM, 7);
        event.box = { items: [CAMP_EXPLOSIVE_ITEM] };
        openCampHoles(player);
        player.sendMessage("You take seven explosive potions from Elena.");
      }
      return;
    }
    const chapter = ACTION_CHAPTER[event.stepId];
    if (chapter !== undefined && (event.stepId !== "jtPiC1" || wearingDisguise(player))) {
      setChapter(player, chapter);
    }
    if (event.stepId === "v3r3p_") player.moveTo(new Location(2353, 3172, 0));
    if (event.stepId === "D1wXY6") {
      player.setAttribute(VALLEY_FIGURE, false);
      player.moveTo(new Location(...LLETYA_LANDING));
    }
    if (event.stepId === "o4CmGU") {
      // Baxtorian hands the Orb over during this narrated action. It is no
      // longer in the player's possession once Lord Iorwerth takes it.
      inventory.deleteNumber(ItemIdentifiers.ORB_OF_LIGHT_5, inventory.getAmount(ItemIdentifiers.ORB_OF_LIGHT_5));
      setChapter(player, 15);
    }
    if (event.stepId === "whAnp6") {
      // The chapter was already entered earlier in this transcript, so its
      // stage write can be a no-op. Sync the newly earned native milestone now.
      player.setAttribute(LLETYA_TRAITOR_REVEALED, true);
      setChapter(player, 15);
      player.getPacketSender?.()?.sendVarbit(9016, nativeEarlyProgress(160, player));
    }
    if (event.stepId === "9yLw8T") setChapter(player, 15);
    if (event.stepId === "6nBDUf") setChapter(player, 16);
    if (event.stepId === "xfnkES") {
      event.handled = true;
      setChapter(player, 19);
      if (!startFragmentBattle(player)) player.setAttribute(TEMPLE_CUTSCENE_STARTED, false);
    }
    if (event.stepId === "SCHkko") {
      event.handled = true;
      beginEssylltEncounter(player);
    }
    if (event.stepId === "vdBzNa") spawnPostEssylltArrival(player);
    if (event.stepId === "FK0kOz") {
      setChapter(player, 19);
      player.sendMessage("Lord Iorwerth and Arianwyn have entered the Temple of Light. Follow them through the Underground Pass.");
    }
    if (event.stepId === "yR9ETJ" && player.getAttribute(FRAGMENT_DEFEATED) === true) {
      setChapter(player, 20);
      player.moveTo(new Location(2241, 3266, 0));
      ensureWarEndActors(player);
      event.handled = true;
      event.steps = loadTranscripts(api)[PAGE]?.variants?.["the-war-s-end-arianwyn-atones"] ?? [];
    }
    if (event.stepId === "eOtNFO") setChapter(player, 12);
    if (event.stepId === "W-ainS") {
      if (player.getAttribute(FRAGMENT_DEFEATED) !== true || currentChapter(player) !== 20 ||
        player.getAttribute(WAR_END_ARIANWYN_DONE) !== true) {
        event.handled = true;
        player.sendMessage("Finish Arianwyn's farewell before speaking with Baxtorian to end the quest.");
        return;
      }
      quest.complete(player);
    }
  }

  function hefinPathIndex(point, goal = false) {
    if (point.x <= 2279 && point.y >= 3088 && point.y <= 3100) return HEFIN_STONE_ROUTE.length - 1;
    let best = -1;
    let distance = Infinity;
    for (let index = 0; index < HEFIN_STONE_ROUTE.length; index++) {
      const [x, y] = HEFIN_STONE_ROUTE[index];
      const next = Math.max(Math.abs(point.x - x), Math.abs(point.y - y));
      if (next < distance) {
        best = index;
        distance = next;
      }
    }
    return distance <= 1 ? best : -1;
  }

  function routeToLadyHefin(event) {
    const { player, destination } = event;
    if (quest.isComplete(player) || currentChapter(player) !== 14 ||
      player.getAttribute(HEFIN_CLUE_HEARD) !== true || player.getAttribute(HEFIN_CROSSING) === true) return;
    const source = player.getLocation();
    const from = hefinPathIndex({ x: source.getX(), y: source.getY() });
    const to = hefinPathIndex(destination, true);
    if (from < 0 || to < 0 || from === to) return;

    const { Animation, CountdownTask, TaskManager } = api.core;
    if (!CountdownTask || !TaskManager || !Animation) return;
    event.handled = true;
    player.setAttribute(HEFIN_CROSSING, true);
    const movement = player.getMovementQueue();
    movement.reset();
    movement.walkToReset();
    movement.setBlockMovement(true);
    const direction = Math.sign(to - from);
    let index = from;
    const step = () => {
      if (player.isRegistered?.() === false || player.getHitpoints() <= 0) {
        player.setAttribute(HEFIN_CROSSING, false);
        movement.setBlockMovement(false);
        return;
      }
      if (index === to) {
        player.setAttribute(HEFIN_CROSSING, false);
        movement.setBlockMovement(false);
        movement.requestWalk(new Location(destination.x, destination.y, destination.z));
        return;
      }
      const [x, y] = HEFIN_STONE_ROUTE[index + direction];
      player.setPositionToFace(new Location(x, y, 0));
      player.performAnimation(new Animation(HEFIN_JUMP_ANIMATION));
      TaskManager.submit(new CountdownTask(player, 1, () => {
        if (player.isRegistered?.() === false || player.getHitpoints() <= 0) {
          player.setAttribute(HEFIN_CROSSING, false);
          movement.setBlockMovement(false);
          return;
        }
        player.moveTo(new Location(x, y, 0));
        index += direction;
        TaskManager.submit(new CountdownTask(player, 1, step));
      }));
    };
    step();
  }

  function recordElder(player, bit) {
    const recruited = (Number(player.getAttribute(RECRUITED_ELDERS)) || 0) | bit;
    player.setAttribute(RECRUITED_ELDERS, recruited);
    sendProgress(player);
    syncStory(player);
    syncCrwysTree(player);
    if ((recruited & 3) === 3 && currentChapter(player) === 14) {
      const arianwyn = player.getAttribute(LLETYA_ARIANWYN_NPC);
      if (arianwyn) api.removeNpc(arianwyn);
      player.setAttribute(LLETYA_ARIANWYN_NPC, null);
      setChapter(player, 14);
      player.sendMessage("Lord Crwys and Lady Hefin are on their way to Lletya. Return to Baxtorian for the next part of the plan.");
    }
    if ((recruited & 15) === 15 && currentChapter(player) === 16) {
      setChapter(player, 17);
      player.sendMessage("The clan elders are reunited. Return to Baxtorian and help the dwarves prepare to seal the Pass.");
    }
  }

  function sendIthellMeilyrVarbits(player) {
    const sender = player?.getPacketSender?.();
    if (!sender) return;
    const symbols = Number(player.getAttribute(ITHELL_SYMBOLS)) || 0;
    const ithell = player.getAttribute(ITHELL_RECRUITED) === true ? 4 :
      player.getAttribute(ITHELL_STATUE) === true ? 3 :
      symbols === 31 ? 2 : Number(player.getAttribute(ITHELL_CLUE_STAGE)) || 0;
    sender.sendVarbit(ITHELL_VARBIT, ithell);
    sender.sendVarbit(MEILYR_VARBIT, Number(player.getAttribute(MEILYR_CLUE)) || 0);
    for (let index = 0; index < ITHELL_SYMBOL_VARBITS.length; index++) {
      sender.sendVarbit(ITHELL_SYMBOL_VARBITS[index], symbols & (1 << index) ? 2 : ithell > 0 ? 1 : 0);
    }
  }

  function handleIthellSymbolExamine(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 16 || (Number(player.getAttribute(ITHELL_CLUE_STAGE)) || 0) < 1) return;
    // The client sends only the object ID for Examine. Validate it against the
    // nearby mapped symbol/marker and the player's current tile before using
    // that packet, so an Examine packet from elsewhere cannot grant a clue.
    const location = player.getLocation();
    const x = location?.getX?.();
    const y = location?.getY?.();
    const z = location?.getZ?.();
    const index = ITHELL_SYMBOLS_BY_TILE.findIndex((tile, i) => tile.z === z &&
      ITHELL_EXAMINE_MARKERS[i].has(event.objectId) &&
      Math.max(Math.abs(tile.x - x), Math.abs(tile.y - y)) <= 1);
    if (index < 0) return;
    // Older scenes may still expose the inactive symbol or only its wall marker.
    // Keep their nearby Examine fallback alongside the native active Touch loc.
    const proxyEvent = { player, objectId: ITHELL_SYMBOLS_BY_TILE[index].id,
      location: ITHELL_SYMBOLS_BY_TILE[index], option: "Touch", handled: false };
    if (touchIthellSymbol(proxyEvent)) {
      event.handled = true;
      player.sendMessage("You trace the glowing symbol on the wall and absorb its knowledge.");
    }
  }

  function ensureIthellSymbolObjects() {
    if (ithellSymbolsInstalled) return;
    ithellSymbolsInstalled = true;
    for (const symbol of ITHELL_SYMBOLS_BY_TILE) {
      const location = new Location(symbol.x, symbol.y, symbol.z);
      if (ObjectManager.objectsAt(location).some((object) =>
        object.getId() === symbol.id && !object.getPrivateArea?.())) continue;
      // The map export has none of the five quest locs. Add the cache-backed
      // Touch locs at the official Wiki/Quest Helper positions; each remains
      // gated by its own chapter-16 varbit and can only be absorbed once.
      ObjectManager.register(new GameObject(symbol.id, location, 10, 0, null), true);
    }
  }

  function meilyrClueItem(player) {
    const step = Number(player.getAttribute(MEILYR_CLUE)) || 1;
    return MEILYR_CLUE_ITEMS[Math.max(0, Math.min(3, step - 1))];
  }

  function restoreLegacyMeilyrClue({ player }) {
    if (currentChapter(player) !== 16 || !(Number(player.getAttribute(MEILYR_CLUE)) > 0) ||
      player.getAttribute(MEILYR_CLUE_ITEMS_MIGRATED) === true) return;
    const inventory = player.getInventory();
    if (inventory.getAmount(ItemIdentifiers.CLUE_SCROLL_HARD_) > 0 &&
      !MEILYR_CLUE_ITEMS.some((id) => inventory.getAmount(id) > 0)) {
      // Earlier saves used a generic hard clue for this earned quest item.
      inventory.deleteNumber(ItemIdentifiers.CLUE_SCROLL_HARD_, 1);
      inventory.adds(meilyrClueItem(player), 1);
    }
    player.setAttribute(MEILYR_CLUE_ITEMS_MIGRATED, true);
  }

  function readMeilyrClue(event) {
    const { player, itemId } = event;
    if (currentChapter(player) !== 16 || !MEILYR_CLUE_ITEMS.includes(itemId) ||
      player.getInventory().getAmount(itemId) === 0) return false;
    event.handled = true;
    // shortcut: the native paper-clue interface is not mapped; expose the
    // Wiki's landmark directions through the real cache item's Read action.
    player.sendMessage(MEILYR_CLUE_TEXT[MEILYR_CLUE_ITEMS.indexOf(itemId)]);
    return true;
  }

  function giveMeilyrClue(player, event) {
    if (currentChapter(player) !== 16) return;
    const inventory = player.getInventory();
    const itemId = meilyrClueItem(player);
    if (inventory.getAmount(itemId) === 0) {
      if (inventory.getFreeSlots() < 1) {
        if (event) event.handled = true;
        player.sendMessage("You need an empty inventory slot before you can take the clue scroll.");
        return false;
      }
      inventory.adds(itemId, 1);
      if (event) event.box = { items: [itemId] };
    }
    player.setAttribute(MEILYR_CLUE, Math.max(1, Number(player.getAttribute(MEILYR_CLUE)) || 0));
    player.setAttribute(MEILYR_CLUE_ITEMS_MIGRATED, true);
    sendIthellMeilyrVarbits(player);
    return true;
  }

  function touchIthellSymbol(event) {
    const player = event?.player;
    if (!player || String(event.option ?? "").toLowerCase() !== "touch" || quest.isComplete(player) || currentChapter(player) !== 16 ||
      (Number(player.getAttribute(ITHELL_CLUE_STAGE)) || 0) < 1) return false;
    const location = event.location ?? event.object?.getLocation?.();
    const x = location?.x ?? location?.getX?.();
    const y = location?.y ?? location?.getY?.();
    const z = location?.z ?? event.sourceLocation?.z ?? location?.getZ?.();
    const symbol = ITHELL_SYMBOLS_BY_TILE.find((entry) => entry.x === x && entry.y === y && entry.z === z &&
      (entry.id === event.objectId || [35878, 35879].includes(event.objectId)));
    if (!symbol) return false;
    event.handled = true;
    const index = ITHELL_SYMBOLS_BY_TILE.indexOf(symbol);
    const bit = 1 << index;
    const mask = Number(player.getAttribute(ITHELL_SYMBOLS)) || 0;
    if ((mask & bit) !== 0) {
      player.sendMessage("You have already absorbed the knowledge from this symbol.");
      return true;
    }
    const next = mask | bit;
    player.setAttribute(ITHELL_SYMBOLS, next);
    if (next === 31) {
      player.setAttribute(ITHELL_CLUE_STAGE, 2);
      startTranscript(api, player, 0, PAGE, "after-the-attack-finding-lady-ithell-touching-the-final-symbol");
    } else {
      startTranscript(api, player, 0, PAGE, "after-the-attack-finding-lady-ithell-touching-the-symbols");
    }
    sendIthellMeilyrVarbits(player);
    return true;
  }

  function buildIthellStatue(event) {
    const player = event?.player;
    const location = event?.location;
    const x = location?.x ?? location?.getX?.();
    const y = location?.y ?? location?.getY?.();
    const z = location?.z ?? location?.getZ?.();
    if (!player || !["build", "construct"].includes(String(event.option ?? "").toLowerCase()) || currentChapter(player) !== 16 ||
      (Number(player.getAttribute(ITHELL_CLUE_STAGE)) || 0) < 2 || !ITHELL_WELL_IDS.has(event.objectId) ||
      x !== 2337 || ![3170, 3171].includes(y) || z !== 0) return false;
    event.handled = true;
    if (player.getAttribute(ITHELL_STATUE) === true) {
      player.sendMessage("The statue is already complete.");
      return true;
    }
    const inventory = player.getInventory();
    if (inventory.getAmount(ItemIdentifiers.LIMESTONE_BRICK) < 8 ||
      !Saws.holdsSaw(api.core, player) || !holdsHammer(api.core, player)) {
      player.sendMessage("You need a saw, a hammer, and eight limestone bricks to build Lady Ithell's statue.");
      return true;
    }
    inventory.deleteNumber(ItemIdentifiers.LIMESTONE_BRICK, 8);
    player.setAttribute(ITHELL_STATUE, true);
    sendIthellMeilyrVarbits(player);
    const area = player.getArea?.();
    if (area instanceof LletyaStoryArea) area.process(player);
    player.sendMessage("You build Lady Ithell's statue from the plans. Speak to Kelyn.");
    return true;
  }

  function handleMeilyrDig(event) {
    const player = event?.player;
    if (!player || event.itemId !== ItemIdentifiers.SPADE || quest.isComplete(player) ||
      currentChapter(player) !== 16 || player.getInventory().getAmount(meilyrClueItem(player)) === 0) return false;
    const location = player.getLocation();
    const x = location?.getX?.();
    const y = location?.getY?.();
    const step = Number(player.getAttribute(MEILYR_CLUE)) || 0;
    const spot = MEILYR_DIG_SPOTS[step - 1];
    if (!spot || x !== spot.x || y !== spot.y || location?.getZ?.() !== 0) return false;
    event.handled = true;
    const dig = new api.core.Animation(831);
    player.performAnimation?.(dig);
    // It digs on for over a minute by itself; live ends a clue's dig six ticks in (rsprox 370 t112-118).
    api.core.TaskManager.submit(new api.core.CountdownTask(player, 6, () => player.cancelOwnedAnimation?.(dig)));
    const next = Math.min(4, step + 1);
    player.getInventory().deleteNumber(meilyrClueItem(player), 1);
    player.setAttribute(MEILYR_CLUE, next);
    player.getInventory().adds(meilyrClueItem(player), 1);
    sendIthellMeilyrVarbits(player);
    player.sendMessage(spot.message);
    return true;
  }

  function handleMeilyrSpin(event) {
    const player = event?.player;
    if (!player || event.sequence !== 2107 || currentChapter(player) !== 16 || (Number(player.getAttribute(MEILYR_CLUE)) || 0) < 4 ||
      player.getInventory().getAmount(meilyrClueItem(player)) === 0) return;
    const loc = player.getLocation();
    if (Math.abs(loc.getX() - 2309) > 1 || Math.abs(loc.getY() - 3215) > 1 || loc.getZ() !== 0) return;
    if (player.getEquipment().getItems().some((item) => item && item.getId() > 0 && item.getAmount() > 0)) {
      player.sendMessage("You need to remove all your equipment before following the final clue.");
      return;
    }
    player.setAttribute(MEILYR_CLUE, 5);
    sendIthellMeilyrVarbits(player);
    ensureMeilyrAtPass(player);
    player.sendMessage("You spin by the Underground Pass entrance and hear a voice answer the final clue.");
    return true;
  }

  function ensureMeilyrAtPass(player) {
    const npc = player.getAttribute(MEILYR_FFION_NPC);
    if (npc?.isRegistered?.()) return npc;
    const ffion = api.spawnNpc({ id: NpcIdentifiers.LADY_FFION_MEILYR, x: 2311, y: 3215, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (ffion) player.setAttribute(MEILYR_FFION_NPC, ffion);
    return ffion;
  }

  function sendProgress(player) {
    player.getPacketSender?.()?.sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
  }

  function syncStory(player) {
    const chapter = currentChapter(player);
    const done = quest.isComplete(player);
    const past = (last) => done || chapter > last;
    const has = (id) => (player.getInventory?.()?.getAmount?.(id) ?? 0) > 0;
    const children = player.getAttribute(LLETYA_CHILDREN) ?? {};
    const holes = Number(player.getAttribute(CAMP_HOLES)) || 0;
    const amlodd = past(11) || (Number(player.getAttribute(PREPARATION_ELDERS)) & 1) ? 4 : chapter < 11 ? 0
      : player.getAttribute(AMLODD_REVEALED) === true ? 3
      : player.getAttribute(VALLEY_FIGURE) === true || has(ItemIdentifiers.CRYSTAL_SEED_5) ? 2
      : has(ItemIdentifiers.CRYSTAL_SEED_3) ? 1 : 0;
    const hefin = past(14) || (chapter === 14 && Number(player.getAttribute(RECRUITED_ELDERS)) & 2) ? 3
      : chapter !== 14 || player.getAttribute(HEFIN_CLUE_HEARD) !== true ? 0
      : player.getAttribute(HEFIN_REVEALED) === true ? 2 : 1;
    StoryVarbits.send(player, {
      amlodd, hefin,
      trail: !done && chapter === 14 ? Number(player.getAttribute(YSGAWYN_TRACK_STEP)) || 0 : 0,
      eoin: past(15) || (chapter === 15 && children.eoin), iona: past(15) || (chapter === 15 && children.iona),
      holes: CAMP_HOLE_TILES.map((_, index) => holes & (1 << index)).reverse(),
      holesOpen: chapter === 17 && player.getAttribute(CAMP_EXPLOSIVES) != null,
      holesGone: past(18) || (chapter === 18 && campMeetingHeard(player)),
    });
  }

  /** Baxtorian's last talk before the siege; saves already in the siege have had it. */
  function campMeetingHeard(player) {
    return player?.getAttribute(CAMP_MEETING_HEARD) === true || Number(player?.getAttribute(CAMP_DEFENSE)) > 0 ||
      player?.getAttribute(CAMP_DEFENSE_COMPLETE) === true;
  }

  function openCampHoles(player) {
    player.setAttribute(CAMP_EXPLOSIVES, 7);
    sendProgress(player);
    syncStory(player);
  }

  /** Changes live makes as a line comes up, rather than when it is answered. */
  function followStoryLine(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || !event.pages?.some((page) => page.page === PAGE)) return;
    const chapter = currentChapter(player);
    const text = event.text ?? "";
    const flag = (key) => () => player.setAttribute(key, true);
    let change = null;
    if (chapter === 11 && player.getAttribute(VALLEY_FIGURE) === true && text === "So you are Lord Amlodd?") change = flag(AMLODD_REVEALED);
    else if (chapter === 14 && text.startsWith("The Hefin clan are our religious leaders.")) change = flag(HEFIN_CLUE_HEARD);
    else if (chapter === 14 && text.startsWith("Baxtorian? I see. Then I have good news for you human")) change = flag(HEFIN_REVEALED);
    else if (chapter === 14 && text.startsWith("I'm afraid not. Elena said she saw him leaving though")) {
      change = () => { if (player.getAttribute(YSGAWYN_TRACK_STEP) == null) player.setAttribute(YSGAWYN_TRACK_STEP, -1); };
    } else if (chapter === 14 && text.startsWith("He only left recently, maybe you can pick up his trail.")) {
      change = () => { if (!(Number(player.getAttribute(YSGAWYN_TRACK_STEP)) > 0)) player.setAttribute(YSGAWYN_TRACK_STEP, 0); };
    } else if (chapter === 17 && text === "Here's the explosives. If you need more just let me know.") {
      // A full pack gets no potions, and so no holes to fill.
      change = () => { if (canTakeExplosives(player)) player.setAttribute(CAMP_EXPLOSIVES, 7); };
    } else if (chapter === 18 && text.startsWith("Thank you friend. Now, Lord Iorwerth is unlikely to be patient")) change = flag(CAMP_MEETING_HEARD);
    else if (PENDING_SEALS.get(player)?.line === text) change = () => receiveSealMemory(player);
    if (!change) return;
    const earlier = event.before;
    event.before = () => {
      earlier?.();
      change();
      sendProgress(player);
      syncStory(player);
    };
  }

  function setChapter(player, chapter) {
    writeChapter(player, chapter);
    syncStory(player);
  }
  function writeChapter(player, chapter) {
    if (chapter < currentChapter(player)) return;
    if (chapter >= 19) {
      // Stage 200 is the cache completion value; retain stage 190 through the
      // final battle and store its late chapters separately.
      player.setAttribute(LATE_CHAPTER, chapter);
      quest.setStage(player, 190);
      return;
    }
    player.setAttribute(LATE_CHAPTER, 0);
    quest.setStage(player, Math.max(10, STAGE.STARTED + chapter * 10));
  }
  function claimArianwynAfterLibrary(event) {
    const player = event?.player;
    if (!player) return false;
    const chapter = currentChapter(player);
    if ([8,9,10,11].includes(chapter)) {
      event.handled=true;
      return onTalk({...event,definition:{getName:()=> "Arianwyn"}});
    }
    if (chapter === 15) {
      event.handled = true;
      if (player.getAttribute(LLETYA_TRAITOR_REVEALED) !== true) {
        player.sendMessage("You need to find Eoin and Iona and learn why Lord Iorwerth has come to Lletya.");
        return true;
      }
      if (player.getAttribute(LLETYA_ARIANWYN_CONFRONTED) === true) {
        if (retrieval.warn(player, "lletya")) return true;
        player.sendMessage("Arianwyn stands in your way. Prepare to fight.");
        return startArianwynBattle(player);
      }
      return startTranscript(api, player, event.npcId, PAGE, "attack-on-lletya-confronting-the-traitor");
    }
    if (chapter !== 13) return false;
    event.handled = true;
    return startTranscript(api, player, event.npcId, PAGE,
      "reporting-back-after-the-revelations-the-curse-of-seren");
  }

  function searchLletyaChild(event) {
    const player = event?.player;
    const { objectId, location } = event ?? {};
    if (!player || currentChapter(player) !== 15 || !location || String(event.option ?? "").toLowerCase() !== "search") return false;
    const children = { ...(player.getAttribute(LLETYA_CHILDREN) ?? {}) };
    if (objectId === 35873 && location.x === 2916 && location.y === 6166 && location.z === 0) {
      event.handled = true;
      if (children.eoin) {
        player.sendMessage("Eoin has already escaped from the table.");
        return true;
      }
      if (startTranscript(api, player, NpcIdentifiers.EOIN_2, PAGE, "attack-on-lletya-a-village-on-fire-finding-eoin")) {
        children.eoin = true;
        player.setAttribute(LLETYA_CHILDREN, children);
        sendProgress(player);
        syncStory(player);
      }
      return true;
    }
    const isIonaPot = location.z === 1 && ((objectId === 35875 && location.x === 2915 && location.y === 6164) ||
      (objectId === 35876 && location.x === 2914 && location.y === 6165));
    if (!isIonaPot) return false;
    event.handled = true;
    if (!children.eoin) {
      player.sendMessage("You hear movement in the pots upstairs, but should search the table downstairs first.");
      return true;
    }
    if (children.iona) {
      player.sendMessage("Iona has already climbed out of the cooking pots.");
      return true;
    }
    if (startTranscript(api, player, NpcIdentifiers.IONA_2, PAGE, "attack-on-lletya-a-village-on-fire-finding-iona")) {
      children.iona = true;
      player.setAttribute(LLETYA_CHILDREN, children);
      sendProgress(player);
      syncStory(player);
      player.sendMessage("Take the children back to Mawrth in the village square.");
    }
    return true;
  }

  /** The burning village's tree gates lead out where Lletya's own do. */
  function leaveBurningLletya(event) {
    const { player, location } = event;
    if (location?.x !== 2881 || ![6199, 6203].includes(location.y)) return false;
    event.handled = true;
    player.moveTo(new Location(2304, location.y === 6199 ? 3192 : 3195, 0));
    return true;
  }

  function handleLletyaConfrontationLine(event) {
    if (!event?.player || currentChapter(event.player) !== 15 || event.text !== "So be it." ||
      String(event.definition?.getName?.() ?? "").toLowerCase() !== "arianwyn") return;
    event.after = () => {
      const player = event.player;
      if (currentChapter(player) !== 15 || player.getAttribute(LLETYA_TRAITOR_REVEALED) !== true ||
        player.getAttribute(LLETYA_ARIANWYN_CONFRONTED) === true) return;
      player.setAttribute(LLETYA_ARIANWYN_CONFRONTED, true);
      startArianwynBattle(player);
    };
  }

  function cleanupTransferredOrb({ player } = {}) {
    if (!player || currentChapter(player) < 15 || player.getAttribute(LLETYA_TRAITOR_REVEALED) !== true) return;
    const inventory = player.getInventory?.();
    const amount = inventory?.getAmount?.(ItemIdentifiers.ORB_OF_LIGHT_5) ?? 0;
    if (amount > 0) inventory.deleteNumber(ItemIdentifiers.ORB_OF_LIGHT_5, amount);
  }

  function canTakeExplosives(player) {
    return player.getInventory().getAmount(CAMP_EXPLOSIVE_ITEM) > 0 || player.getInventory().getFreeSlots() > 0;
  }

  function campElenaSupplySteps(player, steps) {
    const canTake = canTakeExplosives(player);
    return steps.flatMap(step => {
      // Resolve these two branches before another quest's global inventory-prose hook can claim them.
      if (["P2yzxj", "eU_IkG"].includes(step.id)) {
        return (step.id === "eU_IkG") === canTake ? campElenaSupplySteps(player, step.steps ?? []) : [];
      }
      const copy = { ...step };
      if (step.steps) copy.steps = campElenaSupplySteps(player, step.steps);
      if (step.options) copy.options = step.options.map(option => ({ ...option,
        steps: campElenaSupplySteps(player, option.steps ?? []) }));
      return [copy];
    });
  }

  /**
   * Iestin's Prifddinas forms (4556, 4557) are not in the dialogue index: 4556 gets no talk at all and
   * 4557 none after the quest, though his chapter talks and post-quest talk are on the pages above. His
   * definition name is null, so the name-keyed Talk-to hooks never reach him; claim Talk-to by id here.
   */
  function talkToUnindexedIestin(event) {
    const { player, npc, definition, clickType } = event;
    const npcId = npc?.getId?.();
    // The multinpc bases carry no actions of their own; their forms' first option is Talk-to.
    if (!player || ![4556, 4557].includes(npcId) || clickType !== 1) return;
    if (quest.getStage(player) === STAGE.NOT_STARTED) return;
    if (quest.isComplete(player)) {
      event.handled = true;
      const steps = loadTranscripts(api)?.["Lord Iestin Iorwerth"]?.steps;
      if (steps) api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, steps });
      return;
    }
    const variant = currentChapter(player) === 16 ? "after-the-attack-talking-to-iestin"
      : currentChapter(player) === 17 ? "preparations-at-the-dwarf-camp-talking-to-iestin" : null;
    if (!variant) return;
    event.handled = true;
    startTranscript(api, player, npcId, PAGE, variant, undefined, npc);
  }

  function onTalk(event) {
    const player = event?.player;
    if (!player) return false;
    const npcName = resistanceCitizenName(event).toLowerCase();
    if (quest.getStage(player) === STAGE.NOT_STARTED) {
      if (npcName !== "edmond") return false;
      // Edmond starts Plague City too; leave him to that quest until it is complete.
      if (!hasQuest(player, PLAGUE_CITY_KEY)) return false;
      // ...and while the player still needs his teleport scroll: Plague City's dialogue hands out a new one.
      if (needsEdmondScroll(player)) return false;
      if (!requirementsMet(player)) { explainRequirements(player); return true; }
      return startTranscript(api, player, event.npcId, PAGE, "starting-out-talking-to-edmond");
    }
    if (quest.isComplete(player)) return false;
    if (player.getArea?.() instanceof ArdougneBattleArea && ["elena", "councillor halgrive"].includes(npcName)) {
      player.sendMessage("Defeat the enemy soldiers before continuing with the resistance.");
      return true;
    }
    if (currentChapter(player) === 15 && npcName === "mawrth") {
      const children = player.getAttribute(LLETYA_CHILDREN) ?? {};
      if (!children.eoin || !children.iona) {
        return startTranscript(api, player, event.npcId, PAGE, "attack-on-lletya-a-village-on-fire");
      }
      if (player.getAttribute(LLETYA_TRAITOR_REVEALED) === true) return false;
      return startTranscript(api, player, NpcIdentifiers.LORD_IORWERTH_2, PAGE,
        "attack-on-lletya-lord-iorwerth-arrives");
    }
    if (currentChapter(player) === 15 && npcName === "arianwyn") {
      if (player.getAttribute(LLETYA_TRAITOR_REVEALED) !== true) {
        player.sendMessage("You need to find Eoin and Iona and learn why Lord Iorwerth has come to Lletya.");
        return true;
      }
      if (player.getAttribute(LLETYA_ARIANWYN_CONFRONTED) === true) {
        if (retrieval.warn(player, "lletya")) return true;
        player.sendMessage("Arianwyn stands in your way. Prepare to fight.");
        return startArianwynBattle(player);
      }
      return startTranscript(api, player, event.npcId, PAGE, "attack-on-lletya-confronting-the-traitor");
    }
    const camp = player.getArea?.() instanceof DwarvenCampArea ? player.getArea() : null;
    const campState = camp && campInstances.get(camp);
    if (npcName === "elena" && campState?.finished) {
      if (player.getAttribute(CAMP_BATTLE) === true) {
        if (player.getAttribute(CAMP_ARRIVAL_STARTED) !== true && !campState.arrivalTranscriptStarted && !campState.pendingArrivalAt) {
          campState.pendingArrivalAt = World.getProcessCycle() + 2;
        } else if (player.getAttribute(CAMP_ARRIVAL_STARTED) === true || campState.arrivalTranscriptStarted) {
          player.sendMessage("The elven leaders have gone into the Temple of Light. Follow them through the Underground Pass.");
        }
        return true;
      }
      return startTranscript(api, player, event.npcId, PAGE,
        "sealing-the-underground-pass-attack-of-the-iorwerth-upon-successfully-defending-the-dwarf-camp");
    }
    if (currentChapter(player) === 13 && npcName === "arianwyn") {
      return startTranscript(api, player, event.npcId, PAGE,
        "reporting-back-after-the-revelations-the-curse-of-seren");
    }
    if (currentChapter(player) === 13 && npcName === "baxtorian") {
      const afterMeeting = player.getAttribute(REVELATIONS_MEETING_STARTED) === true;
      if (afterMeeting) setChapter(player, 14);
      const variant = afterMeeting
        ? "reporting-back-after-the-revelations-talking-to-baxtorian-after-the-meeting"
        : "reporting-back-after-the-revelations-dialogue-with-npcs-post-library-visit-talking-to-baxtorian";
      return startTranscript(api, player, event.npcId, PAGE, variant);
    }
    if (currentChapter(player) === 14 && npcName === "lord piquan crwys" &&
      player.getAttribute(CRWYS_CLUE_HEARD) === true) {
      // The chop has already revealed him: a talk closed half-way starts again from him.
      if (player.getPacketSender().getVarbit(CRWYS_TREE_TRANSFORM_VARBIT) === 2 &&
        !(Number(player.getAttribute(RECRUITED_ELDERS)) & 1)) {
        return startTranscript(api, player, event.npcId, PAGE, "reporting-back-after-the-revelations-finding-lord-crwys");
      }
      player.sendMessage("Chop the tree at the end of the old trail to reveal Lord Crwys.");
      return true;
    }
    if (currentChapter(player) === 14 && ["elf hermit", "lady carys hefin"].includes(npcName) &&
      player.getAttribute(HEFIN_CLUE_HEARD) === true &&
      Math.abs((event.location?.x ?? 0) - 2276) <= 5 && Math.abs((event.location?.y ?? 0) - 3093) <= 5) {
      return startTranscript(api, player, event.npcId, PAGE,
        "reporting-back-after-the-revelations-finding-lady-hefin");
    }
    if (currentChapter(player) === 14 && npcName === "baxtorian") {
      // The meeting advances the quest into chapter 14 before its two clue
      // choices are made. If a player closes the dialogue at that point,
      // resume those choices instead of skipping straight to the orb chapter.
      if (player.getAttribute(CRWYS_CLUE_HEARD) !== true ||
        player.getAttribute(HEFIN_CLUE_HEARD) !== true) {
        return startTranscript(api, player, event.npcId, PAGE,
          "reporting-back-after-the-revelations-talking-to-baxtorian-after-the-meeting");
      }
      const hasOrb = player.getInventory().getAmount(ItemIdentifiers.ORB_OF_LIGHT_5) > 0;
      return startTranscript(api, player, event.npcId, PAGE, hasOrb
        ? "recovering-the-orb-talking-to-baxtorian-after-getting-the-orb"
        : "recovering-the-orb-ysgawyn-returns");
    }
    if (currentChapter(player) === 14 && npcName === "elena" &&
      player.getInventory().getAmount(ItemIdentifiers.ORB_OF_LIGHT_5) > 0) {
      if (player.getAttribute(YSGAWYN_TRACK_STEP) == null) player.setAttribute(YSGAWYN_TRACK_STEP, -1);
      player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
      return startTranscript(api, player, event.npcId, PAGE, "recovering-the-orb-talking-to-elena");
    }
    if (currentChapter(player) === 14 && npcName === "ysgawyn" &&
      player.getInventory().getAmount(ItemIdentifiers.ORB_OF_LIGHT_5) > 0) {
      if (Number(player.getAttribute(YSGAWYN_TRACK_STEP) ?? 0) < 7) {
        player.sendMessage("Follow the trail from the mushrooms, rocks and lamp before confronting Ysgawyn.");
        return true;
      }
      return startTranscript(api, player, event.npcId, PAGE, "recovering-the-orb-confronting-ysgawyn");
    }
    if (npcName === "baxtorian" && currentChapter(player) === 17) {
      const wasAtCamp = player.getArea?.() instanceof DwarvenCampArea;
      ensureDwarvenCamp(player);
      if (wasAtCamp) player.setAttribute(CAMP_BAXTORIAN_BRIEFED, true);
      sendProgress(player);
      return startTranscript(api, player, event.npcId, PAGE, wasAtCamp
        ? "preparations-at-the-dwarf-camp-talking-to-baxtorian"
        : "preparations-at-the-dwarf-camp-talking-to-baxtorian-at-lletya");
    }
    if (npcName === "baxtorian" && currentChapter(player) === 19 &&
      player.getAttribute(CAMP_DEFENSE_COMPLETE) === true &&
      player.getAttribute(FRAGMENT_DEFEATED) !== true && !(player.getArea?.() instanceof DwarvenCampArea)) {
      if (retrieval.warn(player, "pass")) return true;
      ensureDwarvenCamp(player);
      player.sendMessage("Baxtorian leads you back to the dwarven camp to face Essyllt.");
      return true;
    }
    if (npcName === "elena" && currentChapter(player) === 17 && player.getArea?.() instanceof DwarvenCampArea) {
      // Saves from before the flag already have potions out or placed: count them as briefed.
      const briefed = player.getAttribute(CAMP_BAXTORIAN_BRIEFED) === true ||
        player.getAttribute(CAMP_EXPLOSIVES) != null || (Number(player.getAttribute(CAMP_HOLES)) || 0) > 0 ||
        player.getInventory().getAmount(CAMP_EXPLOSIVE_ITEM) > 0;
      if (!briefed) {
        return startTranscript(api, player, event.npcId, PAGE, "preparations-at-the-dwarf-camp-talking-to-elena-before-talking-to-baxtorian");
      }
      if (!player.getInventory().getAmount(CAMP_EXPLOSIVE_ITEM)) {
        if (player.getInventory().getFreeSlots() < 1) {
          player.sendMessage("Make one inventory space so Elena can hand you the stackable explosive potions.");
          return true;
        }
      }
      return startTranscript(api, player, event.npcId, PAGE, "preparations-at-the-dwarf-camp-talking-to-elena-after-talking-to-baxtorian",
        steps => campElenaSupplySteps(player, steps));
    }
    // Wherever she is met during the siege; her only other chapter 18 talk follows Essyllt's death.
    if (npcName === "elena" && currentChapter(player) === 18 && player.getAttribute(CAMP_BATTLE) !== true) {
      return startTranscript(api, player, event.npcId, PAGE,
        "preparations-at-the-dwarf-camp-talking-to-elena-after-placing-the-explosives");
    }
    if (npcName === "baxtorian" && currentChapter(player) === 18 && player.getArea?.() instanceof DwarvenCampArea) {
      if ((Number(player.getAttribute(CAMP_HOLES)) || 0) !== 127) {
        player.sendMessage("Fill all seven holes with Elena's explosive potions before the final meeting.");
        return true;
      }
      return startTranscript(api, player, event.npcId, PAGE, "preparations-at-the-dwarf-camp-a-final-meeting");
    }
    if (npcName === "lord ieuan amlodd" && player.getArea?.() instanceof GrandLibraryArea) {
      leaveLibrary(player, [2353, 3172, 0]);
      player.sendMessage("Lord Ieuan guides you back to Lletya. You can return to the library when you are ready.");
      return true;
    }
    if (["elena", "councillor halgrive"].includes(npcName) && [4, 5].includes(currentChapter(player))) {
      const enoughSupport = resistanceSupport(player) >= 80;
      return startTranscript(api, player, event.npcId, PAGE, enoughSupport
        ? "vive-la-ardougne-r-volution-talking-to-elena-or-councillor-halgrive"
        : "meet-the-ardougne-resistance-planning-a-revolution-talking-to-elena-before-recruiting-enough-people",
        steps => steps.map(step => ({ ...step, text: step.text?.replace("[number]", String(resistanceSupport(player))).replace("[number]", String(80 - resistanceSupport(player))) })));

    }
    if ((npcName === "elena" || npcName === "councillor halgrive") && currentChapter(player) === 6 &&
      (Number(player.getAttribute(WEST_BATTLE_KILLS)) || 0) >= 21) {
      return startTranscript(api, player, event.npcId, PAGE, "battle-of-two-ardougnes-west-ardougne-returning-to-base");
    }
    // The bar taxed is East Ardougne's, the Flying Horse Inn's (npc:east:bartender); every other bar's bartender keeps
    // their own talk.
    if (currentChapter(player) === 4 && Object.keys(CITIZEN_SUPPORT).some((name) => name.toLowerCase() === npcName)
      && (npcName !== "bartender" || event.npcId === FLYING_HORSE_BARTENDER)) {
      const aliases = {
        "nurse sarah": "retraining-nurse-sarah",
        chadwell: "taxing-chadwell-the-general-store-owner",
        "town crier": "talking-to-the-town-crier",
        bartender: "taxing-the-bar",
        probita: "taxing-the-pet-insurance-bureau",
        "doctor orbon": "retraining-doctor-orbon",
        "silk merchant": "taxing-the-silk-merchant",
        "western baker": "taxing-the-western-baker",
        "eastern baker": "taxing-the-eastern-baker",
        "silver merchant": "taxing-the-silver-merchant",
        "gem merchant": "taxing-the-gem-merchant",
        "fur trader": "taxing-the-fur-merchant",
        "spice seller": "taxing-the-spice-seller",
        zenesha: "taxing-zenesha-the-armour-store-owner",
        aemad: "taxing-aemad-or-kortan-the-general-store-owners",
        kortan: "taxing-aemad-or-kortan-the-general-store-owners",
        richard: "taxing-richard",
        "priest": event.npc?.getLocation?.()?.getX?.() >= 2570
          ? "east-ardougne-taxing-the-priest" : "west-ardougne-taxing-the-priest",
      };
      const match = aliases[npcName] ?? (npcName === "estate agent"
        ? "taxing-the-estate-agent" : `taxing-${npcName.replace(/[^a-z0-9]+/g, "-")}`);
      const variant = Object.keys(loadTranscripts(api)[PAGE]?.variants ?? {})
        .find((name) => name.startsWith("causing-an-insurrection-") && name.endsWith(match));
      if (variant) return startTranscript(api, player, event.npcId, PAGE, variant,
        steps => incitementSteps(steps, variant.includes("-west-ardougne-")));
    }
    if (npcName === "king thoros" && quest.getStage(player) === STAGE.STARTED) {
      // In this world state Thoros occupies the post-quest castle throne room;
      // use the Lathas transcript only while the player is beginning SOTE.
      quest.setStage(player, 20);
      return startTranscript(api, player, event.npcId, PAGE, "talking-to-the-king");
    }
    if (npcName === "king lathas") {
      const variant = quest.getStage(player) === STAGE.STARTED
        ? "talking-to-the-king"
        : "talking-to-the-king-talking-to-him-again";
      if (quest.getStage(player) === STAGE.STARTED) quest.setStage(player, 20);
      return startTranscript(api, player, event.npcId, PAGE, variant);
    }
    if (npcName === "elena" && currentChapter(player) === 2) {
      if (Number(player.getAttribute(ELENA_ESCAPE_PROGRESS)) === 26) {
        return startTranscript(api, player, event.npcId, PAGE, ELENA_HAND_OVER, elenaEscapeReminder);
      }
      const inventory = player.getInventory();
      // A chemical taken before she asked for one doesn't skip her first talk (ours: no recording takes it early).
      const hasChemical = Number(player.getAttribute(ELENA_ESCAPE_PROGRESS)) >= 22 && CHEMICALS.some((id) => inventory.getAmount(id) > 0);
      if (hasChemical) return startTranscript(api, player, event.npcId, PAGE, ELENA_HAND_OVER, elenaHandOverSteps);
      return startTranscript(api, player, event.npcId, PAGE,
        Number(player.getAttribute(ELENA_ESCAPE_PROGRESS)) >= 22
          ? "freeing-elena-talking-to-elena-again" : "freeing-elena-talking-to-elena");
    }
    if(currentChapter(player)===11 && npcName==="lady tangwen trahaearn" && player.getAttribute(TRAHAEARN_REPAIRED)===true && !(Number(player.getAttribute(PREPARATION_ELDERS))&2))return startTranscript(api,player,event.npcId,PAGE,"preparing-to-enter-prifddinas-finding-lady-trahaearn-repairing-the-exoskeleton",steps=>steps.slice(1));
    if(currentChapter(player)===11 && ["elena","arianwyn","baxtorian","eluned"].includes(npcName))return talkPreparation(event,npcName);
    if (currentChapter(player) === 20 && npcName === "arianwyn" && player.getAttribute(WAR_END_ARIANWYN_DONE) === true) {
      player.sendMessage("Arianwyn has left the elven lands. Baxtorian is waiting by the gates of Prifddinas.");
      return true;
    }
    if (currentChapter(player) === 20 && npcName === "baxtorian" &&
      player.getAttribute(FRAGMENT_DEFEATED) === true &&
      player.getAttribute(WAR_END_ARIANWYN_DONE) === true) {
      return startTranscript(api, player, event.npcId, PAGE, "the-war-s-end-prifddinas-reformed");
    }
    if (currentChapter(player) === 16 && npcName === "lady ffion meilyr") {
      if (!player.getInventory().getAmount(meilyrClueItem(player))) {
        player.sendMessage("Ask Baxtorian for Lady Meilyr's clue scroll before following it.");
        return true;
      }
      if ((Number(player.getAttribute(MEILYR_CLUE)) || 0) < 5) {
        player.sendMessage("Follow the three marked locations, then spin by the Underground Pass entrance.");
        return true;
      }
      return startTranscript(api, player, event.npcId, PAGE, "after-the-attack-finding-lady-meilyr");
    }
    if (currentChapter(player) === 16 && npcName === "lady kelyn ithell") {
      if (player.getAttribute(ITHELL_STATUE) !== true) {
        player.sendMessage("Finish the statue using the five symbols' design before speaking to Kelyn.");
        return true;
      }
      if (player.getAttribute(ITHELL_RECRUITED) === true) {
        player.sendMessage("Lady Ithell is already on her way to the Underground Pass.");
        return true;
      }
      return startTranscript(api, player, event.npcId, PAGE, "after-the-attack-finding-lady-ithell-her-greatest-work");
    }
    if (currentChapter(player) === 16 && npcName === "baxtorian") {
      const variant = player.getInventory().getAmount(meilyrClueItem(player)) > 0
        ? "after-the-attack-talking-to-baxtorian-talking-to-baxtorian-again"
        : "after-the-attack-talking-to-baxtorian";
      return startTranscript(api, player, event.npcId, PAGE, variant);
    }
    if (event.npcId === NpcIdentifiers.MYSTERIOUS_FIGURE && currentChapter(player) === 11 && player.getAttribute(VALLEY_FIGURE) === true) {
      // The page's first step is the seed's teleport, which has brought the player here.
      return startTranscript(api, player, event.npcId, PAGE, FIGURE_VARIANT, (steps) => steps.filter((step) => step.id !== "UeAKgA"), event.npc);
    }
    if (npcName === "edmond" && currentChapter(player) >= 3) {
      return startTranscript(api, player, event.npcId, PAGE,
        "freeing-elena-telling-edmond-the-good-news-talking-to-him-again");
    }
    if (npcName === "edmond" && currentChapter(player) === 2) {
      if (Number(player.getAttribute(ELENA_ESCAPE_PROGRESS)) !== 26) {
        return startTranscript(api, player, event.npcId, PAGE,
          "making-a-knightly-disguise-talking-to-edmond-after-completing-the-disguise-talking-to-him-again-2");
      }
      quest.setStage(player, STAGE.STARTED + 30);
      return startTranscript(api, player, event.npcId, PAGE, "freeing-elena-telling-edmond-the-good-news");
    }
    if ((npcName === "knight of ardougne" || npcName === "ardougne knight" || npcName === "guard") && currentChapter(player) === 2) {
      const variant = "freeing-elena-talking-to-the-knight-of-ardougne";
      return startTranscript(api, player, event.npcId, PAGE, variant);
    }
    if ((npcName === "knight of ardougne" || npcName === "ardougne knight" || npcName === "guard") && currentChapter(player) === 1) {
      if (!wearingDisguise(player)) {
        return startTranscript(api, player, event.npcId, PAGE,
          "talking-to-the-king-talking-to-the-knight-of-ardougne-talking-to-knight-without-knight-armour");
      }
      quest.setStage(player, STAGE.STARTED + 20);
      return startTranscript(api, player, event.npcId, PAGE, "freeing-elena-upon-entering-the-prison");
    }
    if (["martha rehnison", "ted rehnison", "milli rehnison"].includes(npcName) && currentChapter(player) === 3) {
      const variants = {
        "martha rehnison": "meet-the-ardougne-resistance-the-rehnisons-talking-to-martha-or-ted-rehnison",
        "ted rehnison": "meet-the-ardougne-resistance-the-rehnisons-talking-to-martha-or-ted-rehnison-again",
        "milli rehnison": "meet-the-ardougne-resistance-the-rehnisons-talking-to-milli-rehnison",
      };
      return startTranscript(api, player, event.npcId, PAGE, variants[npcName]);
    }
    if (["elena", "councillor halgrive"].includes(npcName) && currentChapter(player) === 3 &&
      player.getLocation().getY() > 9700) {
      return startTranscript(api, player, event.npcId, PAGE,
        "meet-the-ardougne-resistance-planning-a-revolution-entering-the-hidden-basement");
    }
    if (currentChapter(player) === 7 && Number(player.getAttribute(EAST_BATTLE_KILLS)) === 15 &&
      ["elena", "councillor halgrive"].includes(npcName)) {
      const scene = Number(player.getAttribute(KING_SCENE_PROGRESS)) || 0;
      if (scene===0) ensureCapturedKing(player);
      return startTranscript(api, player, event.npcId, PAGE, scene === 2 ? "face-to-face-with-lord-iorwerth"
        : scene === 1 ? "battle-of-two-ardougnes-killing-of-a-king" : "battle-of-two-ardougnes-it-s-treason-then",
        scene === 0 ? kingQuestionSteps : undefined);
    }
    if (currentChapter(player) === 8 && npcName === "arianwyn") {
      if (Number(player.getAttribute(FIRST_MEETING_PROGRESS)) > 0) {
        player.sendMessage("Fetch Ysgawyn from the upper platforms and Elena from the pond for Arianwyn's meeting.");
        return true;
      }
      return startTranscript(api, player, event.npcId, PAGE, "retreating-to-lletya");
    }
    if (currentChapter(player) === 8 && npcName === "ysgawyn") {
      if (Number(player.getAttribute(FIRST_MEETING_PROGRESS)) < 1) return false;
      return startTranscript(api, player, event.npcId, PAGE, "retreating-to-lletya-fetching-ysgawyn");
    }
    if (currentChapter(player) === 8 && npcName === "elena") {
      if (Number(player.getAttribute(FIRST_MEETING_PROGRESS)) < 2) {
        player.sendMessage("Fetch Ysgawyn for the meeting first.");
        return true;
      }
      return startTranscript(api, player, event.npcId, PAGE, "retreating-to-lletya-fetching-elena");
    }
    if (currentChapter(player) === 9 && npcName === "arianwyn") {
      return startTranscript(api, player, event.npcId, PAGE, "the-first-meeting-the-first-meeting-begins");
    }
    if (currentChapter(player)===10 && npcName==="arianwyn" && player.getLocation().getY()<4000) {
      return startTranscript(api,player,event.npcId,PAGE,"the-first-meeting-talking-to-arianwyn-after-the-meeting");
    }
    if (currentChapter(player)===10 && npcName==="baxtorian") {
      if (Number(player.getAttribute(FALLS_PILLARS))!==63) return false;
      return startTranscript(api,player,event.npcId,PAGE,"visiting-baxtorian-falls-baxtorian-lives");
    }
    const chapterName = CHAPTERS[currentChapter(player)];
    if (npcName === "edmond" && currentChapter(player) === 1) {
      const hasDisguise = wearingDisguise(player);
      if (player.getAttribute(DISGUISE_BRIEFED) !== true) {
        return startTranscript(api, player, event.npcId, PAGE,
          "making-a-knightly-disguise-talking-to-edmond-after-completing-the-disguise");
      }
      const variant = hasDisguise
        ? "making-a-knightly-disguise-talking-to-edmond-after-completing-the-disguise-2"
        : "making-a-knightly-disguise-talking-to-edmond-after-completing-the-disguise-talking-to-him-again";
      return startTranscript(api, player, event.npcId, PAGE,
        variant);
    }
    const alias = ({ "king lathas": "king", "ted rehnison": "martha-or-ted", "martha rehnison": "martha-or-ted" })[npcName] ?? npcName.replace(/[^a-z0-9]+/g, "-");
    const variants = Object.keys(loadTranscripts(api)[PAGE]?.variants ?? {});
    const candidates = variants.filter((variant) => variant.startsWith(`${chapterName}-`) && variant.includes(alias));
    const selected = candidates.find((variant) => variant.includes("talking-to") && !variant.includes("again")) ??
      candidates.find((variant) => variant.includes("talking-to")) ?? candidates[0];
    return selected ? startTranscript(api, player, event.npcId, PAGE, selected) : false;
  }

  /** Inspect on the next clue of Ysgawyn's trail: a search of two ticks, then its line and the footprints to the next. */
  function inspectYsgawynTrack(event) {
    const player = event?.player;
    if (!player || String(event.option ?? "").toLowerCase() !== "inspect" || quest.isComplete(player) || currentChapter(player) !== 14) return false;
    const step = Number(player.getAttribute(YSGAWYN_TRACK_STEP) ?? -1);
    const clue = YSGAWYN_TRACKS[step];
    if (!clue || event.objectId !== clue.id || event.location?.x !== clue.x || event.location.y !== clue.y || event.location.z !== 0) return false;
    event.handled = true;
    const { Animation, CountdownTask, TaskManager } = api.core;
    const movement = player.getMovementQueue();
    movement.reset();
    movement.setBlockMovement(true);
    player.performAnimation(new Animation(INSPECT_TRACK_ANIMATION));
    TaskManager.submit(new CountdownTask(player, 2, () => {
      movement.setBlockMovement(false);
      if (player.getAttribute(YSGAWYN_TRACK_STEP) !== step || currentChapter(player) !== 14) return;
      player.setAttribute(YSGAWYN_TRACK_STEP, step + 1);
      sendProgress(player);
      syncStory(player);
      player.sendMessage(`${clue.clue} Someone came this way.`);
    }));
    return true;
  }

  function processYsgawynTrail({ player }) {
    if (!player || quest.isComplete(player) || currentChapter(player) !== 14 ||
      Number(player.getAttribute(YSGAWYN_TRACK_STEP) ?? 0) !== YSGAWYN_TRACKS.length) return;
    const location = player.getLocation();
    if (location.getZ() !== 0 || location.getX() < 2253 || location.getX() > 2258 ||
      location.getY() < 3166 || location.getY() > 3170) return;
    player.setAttribute(YSGAWYN_TRACK_STEP, YSGAWYN_TRACKS.length + 1);
    player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
    player.sendMessage("You follow the final tracks through the tripwire and find Ysgawyn in the clearing.");
  }

  function routeYsgawynLeafTrap(event) {
    const player = event?.player;
    if (!player || quest.isComplete(player) || currentChapter(player) !== 14 ||
      player.getInventory().getAmount(ItemIdentifiers.ORB_OF_LIGHT_5) <= 0 ||
      ![3923, 3924, 3925].includes(event.objectId)) return;
    const option = event.definition?.getInteractions?.()?.[event.clickType - 1]?.toLowerCase();
    if (option !== "jump") return;
    const source = event.sourceLocation;
    if (!source) return;
    const inside = source.x >= 2273 && source.x <= 2275 && source.y >= 3173 && source.y <= 3175;
    const beside = source.x >= 2271 && source.x <= 2277 && source.y >= 3171 && source.y <= 3177;
    if (inside || !beside) return;
    // Keep the normal Regicide Jump handler's source side intact. Without this
    // route stop, pathfinding walks onto the multi-tile trap before its Agility
    // handler runs, so it cannot tell which edge the player approached.
    event.destination = { x: source.x, y: source.y, z: source.z };
  }

  function onCrwysTreeInteraction(event) {
    const player = event?.player;
    const action = event?.definition?.getActions?.()?.[event.clickType - 1];
    const npc = event?.npc;
    const spawn = npc?.getSpawnPosition?.();
    const spawnX = spawn?.getX?.() ?? event?.location?.x;
    const spawnY = spawn?.getY?.() ?? event?.location?.y;
    const id = npc?.getContentId?.(player) ?? event?.npcId;
    if (!player || currentChapter(player) !== 14 ||
      player.getAttribute(CRWYS_CLUE_HEARD) !== true ||
      id !== NpcIdentifiers.COL_00FFFF_TREE_COL_2 ||
      !/^(chop down|chop)$/i.test(String(action ?? "")) ||
      Math.abs((spawnX ?? 0) - 2176) > 2 || Math.abs((spawnY ?? 0) - 3211) > 2) return false;
    event.handled = true;
    if (!findBestUsableAxe(player)) {
      player.sendMessage("You need an axe to chop through Lord Crwys's tree disguise.");
      return true;
    }
    player.getPacketSender().sendVarbit(CRWYS_TREE_TRANSFORM_VARBIT, 2);
    return startTranscript(api, player, NpcIdentifiers.LORD_PIQUAN_CRWYS, PAGE,
      "reporting-back-after-the-revelations-finding-lord-crwys");
  }

  function syncCrwysTree(player) {
    if (!player?.getPacketSender) return;
    const recruited = Number(player.getAttribute(RECRUITED_ELDERS)) || 0;
    const transform = (recruited & 1) !== 0 ? 2 :
      currentChapter(player) === 14 && player.getAttribute(CRWYS_CLUE_HEARD) === true ? 1 : 0;
    player.getPacketSender().sendVarbit(CRWYS_TREE_TRANSFORM_VARBIT, transform);
  }

  function hasItems(player, ids) {
    const inventory = player.getInventory();
    return ids.every((id) => inventory.getAmount(id) > 0);
  }

  function equippedId(player, slot) {
    return player.getEquipment().get(slot)?.getId?.();
  }

  function wearingDisguise(player) {
    return equippedId(player, Equipment.HEAD_SLOT) === DISGUISE.HELM &&
      equippedId(player, Equipment.BODY_SLOT) === DISGUISE.BODY &&
      [DISGUISE.STEEL_LEGS, DISGUISE.LEGS].includes(equippedId(player, Equipment.LEG_SLOT));
  }

  function wearingMourner(player) {
    return MOURNER_OUTFIT.every(([slot, id]) => equippedId(player, slot) === id);
  }

  function resistanceSupport(player) {
    return Number(player.getAttribute(RESISTANCE_MEMBERS)) || 0;
  }

  function addResistanceSupport(player, amount, key, dialogue) {
    const completed = new Set(String(player.getAttribute(INCITEMENTS) ?? "").split(",").filter(Boolean));
    if (completed.has(key)) return;
    completed.add(key);
    player.setAttribute(INCITEMENTS, [...completed].join(","));
    const before = resistanceSupport(player);
    const members = Math.min(RESISTANCE_NEEDED, before + amount);
    player.setAttribute(RESISTANCE_MEMBERS, members);
    syncResistanceProgress(player);
    if (before >= RESISTANCE_NEEDED || currentChapter(player) !== 4) return;
    // rsprox 236/911323 ticks 2500 and 2517: the count with each recruit, and sote on to 42 with the last.
    if (members >= RESISTANCE_NEEDED) player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
    const missing = RESISTANCE_NEEDED - members;
    player.sendMessage(`<col=dc143c>${amount} new people have been recruited into the Ardougne Resistance.<br><col=dc143c>The Ardougne Resistance now has ${
      missing > 0 ? `${members} members. ${missing} more members are needed.` : `the required ${RESISTANCE_NEEDED} members.`}`);
    if (missing === 0) {
      const variant = "causing-an-insurrection-once-enough-people-have-been-recruited";
      if (!dialogue) return startTranscript(api, player, 0, PAGE, variant);
      const reminder = loadTranscripts(api)[PAGE].variants[variant];
      // Keep the fire message and the following conversation without triggering its reward again.
      dialogue.steps = dialogue.kind === "message" ? [{ type: "message", text: dialogue.text }, ...reminder] : reminder;
    }
  }

  function resistanceCitizenName(event) {
    const name = String(event.definition?.getName?.() ?? "");
    if (name !== "Baker") return name;
    if (event.npcId === NpcIdentifiers.BAKER_2) return "Western baker";
    if (event.npcId === NpcIdentifiers.BAKER_3) return "Eastern baker";
    return name;
  }
  function incitementSteps(steps, west) {
    return steps.map(step => {
      if (step.type === "choice") return { ...step, options: step.options.map(option => ({ ...option,
        steps: incitementSteps(option.steps ?? [], west) })) };
      if (step.type !== "condition") return step;
      const correctOutfit = step.text.startsWith("If the player is wearing ") && step.text.includes(west ? "wearing a mourner's outfit" : "wearing Knight of Ardougne armour");
      return { ...step, steps: correctOutfit ? [
        ...step.steps.filter(entry => entry.type !== "end"),
        { type: "action", action: "recruit-resistance" }, { type: "end" },
      ] : step.steps };
    });
  }
  function recordIncitement(event) {
    const text = String(event.text ?? "");
    if (text.includes("not wearing a mourner's outfit")) return !wearingMourner(event.player);
    if (text.includes("wearing Knight of Ardougne armour")) return wearingDisguise(event.player);
    if (text.includes("wearing a mourner's outfit")) return wearingMourner(event.player);
    if (text.includes("not wearing either")) return !wearingDisguise(event.player) && !wearingMourner(event.player);
    return null;
  }
  function finishIncitement(event) {
    const player = event?.player;
    if (event.action !== "recruit-resistance" || !player || currentChapter(player) !== 4) return;
    event.handled = true;
    const name = resistanceCitizenName(event);
    const loc = event.npc?.getSpawnPosition?.() ?? event.npc?.getLocation?.() ?? player.getLocation();
    const x = loc.getX(), y = loc.getY(), west = x < 2570;
    if (x < 2430 || x > 2700 || y < 3250 || y > 3400 || !(west ? wearingMourner(player) : wearingDisguise(player))) return;
    const amount = CITIZEN_SUPPORT[name];
    if (!amount) return;
    const citizen = ["Aemad", "Kortan"].includes(name) ? "general-store" : name.toLowerCase();
    addResistanceSupport(player, amount, `npc:${west ? "west" : "east"}:${citizen}`, event);
  }

  /** A chemical from the cabinet that isn't the acid Elena asked for, if the player holds one. */
  function wrongChemical(player) {
    return CHEMICALS.find((id) => id !== ItemIdentifiers.CLEAR_LIQUID && player.getInventory().getAmount(id) > 0);
  }
  /** What Elena is shown: a wrong chemical first, as her answer judges it first. */
  function chemicalShown(player) {
    return wrongChemical(player) ?? ItemIdentifiers.CLEAR_LIQUID;
  }

  function disguiseCondition(event) {
    if (event.stepId === "H43Lmv") return wearingDisguise(event.player);
    if (event.stepId === "H5jIPU") return event.player.getSkillManager().getMaxLevel(Skill.DEFENCE) >= 5;
    if (event.stepId === "bQLjI3") return event.player.getSkillManager().getMaxLevel(Skill.DEFENCE) < 5;
    if (event.stepId === "kiR0oJ") {
      return event.player.getAttribute(TABARD_PAID) === true || hasItems(event.player, [DISGUISE.SILK, DISGUISE.PURPLE_DYE]);
    }
    if (event.stepId === "Ne_wSN") {
      // Not A Night at the Theatre's "Sulphuric acid", which is another quest's item.
      return event.player.getInventory().getAmount(ItemIdentifiers.CLEAR_LIQUID) > 0;
    }
    if (event.stepId === "IqvKw7") return wrongChemical(event.player) !== undefined;
    if (event.stepId === "3T9hP1") {
      return CHEMICALS.every((id) => event.player.getInventory().getAmount(id) === 0);
    }
    if (event.stepId === "_iv2oi") {
      return CHEMICALS.some((id) => event.player.getInventory().getAmount(id) > 0);
    }
    return null;
  }

  function handleDialogueChoice(event) {
    if (!event?.player) return;
    const player = event.player;
    const npcName = String(event.definition?.getName?.() ?? "").toLowerCase();
    if (currentChapter(player) === 8 && npcName === "elena") {
      if (event.option === "Go ahead.") player.setAttribute(ELENA_PRE_MEETING_RESPONSE, "asked");
      else if (event.option === "Maybe later.") player.setAttribute(ELENA_PRE_MEETING_RESPONSE, "later");
      else if (player.getAttribute(ELENA_PRE_MEETING_RESPONSE) === "asked" && [
        "I care about helping people.", "People reward me for helping them.",
        "I need to fix my mistakes.", "It's my duty to help people.", "I don't know.",
      ].includes(event.option)) player.setAttribute(ELENA_PRE_MEETING_RESPONSE, "full");
    }
    if (player.getAttribute(ORB_CAVE_ENTRY_PENDING) === true && currentChapter(player) === 14 &&
      event.npcId === NpcIdentifiers.IORWERTH_WARRIOR_9) {
      if (event.option === "No.") {
        player.setAttribute(ORB_CAVE_ENTRY_PENDING, null);
        return;
      }
      if (event.option === "Yes.") {
        player.setAttribute(ORB_CAVE_ENTRY_PENDING, null);
        enterOrbSupplyCaveAfterConfirmation(player);
        return;
      }
    }
    if(currentChapter(event.player)===11 && event.option==="How do I find Lady Trahaearn?") {
      event.player.setAttribute(TRAHAEARN_CREVICE,1);event.player.getPacketSender().sendVarbit(TRAHAEARN_CREVICE_VARBIT,1);
    }
    if (event.option === "Yes" && currentChapter(event.player) === 12 &&
      String(event.definition?.getName?.() ?? "").toLowerCase() === "lord ieuan amlodd") {
      if (event.player.getInventory().getFreeSlots() < 6) {
        event.player.sendMessage("You need at least six free inventory spaces before entering the Grand Library.");
        return;
      }
      const player = event.player;
      ensureLibraryInstance(player);
      player.moveTo(new Location(2623, 6089, 1)); // rsprox 236/911323 t5125
      player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
      return;
    }
    if (currentChapter(event.player) === 14 &&
      String(event.definition?.getName?.() ?? "").toLowerCase() === "baxtorian") {
      if (event.option === "How do I find Lord Crwys?") {
        event.player.setAttribute(CRWYS_CLUE_HEARD, true);
        syncCrwysTree(event.player);
      }
    }
    if (currentChapter(event.player) === 16 &&
      String(event.definition?.getName?.() ?? "").toLowerCase() === "baxtorian") {
      if (event.option === "What's Lady Ithell's clue?") {
        event.player.setAttribute(ITHELL_CLUE_STAGE, Math.max(1, Number(event.player.getAttribute(ITHELL_CLUE_STAGE)) || 0));
        sendIthellMeilyrVarbits(event.player);
      } else if (event.option === "What's Lady Meilyr's clue?") {
        // The message action gives the scroll, and this exact choice is a safe
        // fallback for clients that don't forward the nested message action.
        giveMeilyrClue(event.player);
      }
    }
    if (event.option === "I'm ready." && currentChapter(event.player) === 18 &&
      String(event.definition?.getName?.() ?? "").toLowerCase() === "baxtorian") {
      const player = event.player;
      const area = ensureDwarvenCamp(player);
      const holes = Number(player.getAttribute(CAMP_HOLES)) || 0;
      if (holes !== 127) {
        player.sendMessage(`The dwarves are not ready. You have filled ${holes} of the seven explosive holes.`);
        return;
      }
      spawnCampNpc(area, NpcIdentifiers.LORD_IORWERTH_2, 2448, 6110);
      const state = campInstances.get(area);
      if (state) state.meetingPending = true;
      return;
    }
    if (event.option === "Climb through it." && [3, 4, 5, 6].includes(currentChapter(event.player))) {
      const loc = event.player.getLocation();
      if (loc.getX() >= 2522 && loc.getX() <= 2541 && loc.getY() >= 3320 && loc.getY() <= 3344) {
        event.player.moveTo(new Location(2537, 9745, 0));
        if (currentChapter(event.player) === 3) event.player.setAttribute(RESISTANCE_BRIEFING, true);
        event.player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(event.player), event.player));
      }
      return;
    }
    const chemical = {
      "The thin blue liquid.": ItemIdentifiers.BLUE_LIQUID,
      "The light green powder.": ItemIdentifiers.GREEN_POWDER,
      "The thick clear liquid.": ItemIdentifiers.CLEAR_LIQUID,
      "The dark red powder.": ItemIdentifiers.RED_POWDER,
    }[event.option];
    if (!chemical || currentChapter(event.player) !== 2) return;
    event.player.setAttribute(CHEMICAL_CHOICE, chemical);
  }

  function ensureLibraryInstance(player) {
    const current = player.getArea?.();
    if (current instanceof GrandLibraryArea && !current.isDestroyed()) {
      ensureLibraryMemories(player, current);
      return current;
    }
    const username = player.getUsername?.();
    const area = new GrandLibraryArea(username);
    libraryInstances.set(username, area);
    player.setAttribute(LIBRARY_INSTANCE, area);
    area.enter(player);
    const guide = api.spawnNpc({ id: NpcIdentifiers.LORD_IEUAN_AMLODD, x: 2625, y: 6144, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (guide) area.enter(guide);
    ensureLibraryMemories(player, area);
    library.sendBeams(player);
    return area;
  }

  function syncLibraryLogin({ player }) {
    if (!player || quest.isComplete(player) || ![12, 13].includes(currentChapter(player))) return;
    const location = player.getLocation();
    if (location.getX() < 2548 || location.getX() > 2690 ||
      location.getY() < 6078 || location.getY() > 6220 ||
      location.getZ() < 0 || location.getZ() > 2) return;
    ensureLibraryInstance(player);
    player.getPacketSender?.()?.sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
  }

  function inLibrary(player) {
    return player?.getArea?.() instanceof GrandLibraryArea;
  }

  function librarySealMask(player) {
    return Number(player?.getAttribute(LIBRARY_SEALS)) || 0;
  }

  function hasForgottenMemory(player) {
    const mask = librarySealMask(player);
    // Preserve older legitimate saves where another seal bit was already set
    // before the Forgotten-seal gate was enforced.
    return (mask & 1) !== 0 || (mask & ~1) !== 0;
  }

  function leaveLibrary(player, tile) {
    player.getArea().leave(player, false);
    player.setAttribute(LIBRARY_INSTANCE, null);
    player.moveTo(new Location(...tile));
  }

  function ensureLibraryMemories(player, area) {
    const mask = librarySealMask(player) | (PENDING_SEALS.get(player)?.bit ?? 0);
    if (!area || !mask) return;
    let actors = LIBRARY_MEMORY_ACTORS.get(player);
    if (!actors) LIBRARY_MEMORY_ACTORS.set(player, actors = new Map());
    const unlocked = [{ id: NpcIdentifiers.MEMORY_OF_SEREN, tile: [2623, 6135, 1], bit: 0 },
      ...LIBRARY_SEAL_DATA.map((seal, index) => ({ id: seal.memory, tile: seal.tile, bit: index + 1 }))]
      .filter(({ bit }) => (mask & (1 << bit)) !== 0);
    for (const { id, tile } of unlocked) {
      const existing = actors.get(id);
      if (existing?.area === area) continue;
      const npc = api.spawnNpc({ id, x: tile[0], y: tile[1], z: tile[2],
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (!npc) continue;
      area.enter(npc);
      actors.set(id, npc);
    }
  }

  function talkToLibraryMemory({ player, npcId }) {
    if (!player || !inLibrary(player) || !hasForgottenMemory(player)) return false;
    let name = "the-forgotten";
    if (npcId !== NpcIdentifiers.MEMORY_OF_SEREN) {
      const index = LIBRARY_SEAL_DATA.findIndex((seal) => seal.memory === npcId);
      if (index < 0 || !(librarySealMask(player) & (1 << (index + 1)))) return false;
      name = LIBRARY_SEAL_DATA[index].name;
    }
    const variant = `the-grand-library-of-prifddinas-the-seal-of-${name}`;
    const memory = loadTranscripts(api)[PAGE].variants[variant]
      .filter(step => step.type === "line" && step.text.startsWith("'"));
    // The export loses this jump's target; generic "Yes please" matching loops back into itself.
    return startTranscript(api, player, npcId, PAGE,
      `${variant}-talking-to-the-memory-again`, steps => steps.map(step => step.type !== "choice" ? step : {
        ...step, options: step.options.map(option => option.text !== "Yes please." ? option : {
          ...option, steps: option.steps.flatMap(entry => entry.type === "jump" && entry.reference === "above" ? memory : [entry]),
        }),
      }));
  }

  function openLibraryTeleportMenu(player, offset = 0) {
    const destinations = [{ name: "The Forgotten seal", tile: [2623, 6135, 1], arrival: [2623, 6134, 1], bit: 0 },
      ...LIBRARY_SEAL_DATA.map((seal, index) => ({
        name: `The Seal of ${seal.name[0].toUpperCase()}${seal.name.slice(1)}`,
        tile: seal.tile, arrival: LIBRARY_MEMORY_ARRIVALS[index], bit: index + 1,
      }))];
    const visible = destinations.slice(offset, offset + 3);
    const choices = visible.flatMap((destination) => [destination.name, () => {
      if (!(librarySealMask(player) & (1 << destination.bit))) {
        player.sendMessage("I can only take you to a seal which has already been broken.");
        return;
      }
      const area = ensureLibraryInstance(player);
      area.enter(player);
      player.moveTo(new Location(...destination.arrival));
      player.sendMessage("The Memory of Seren carries you to the unlocked seal.");
    }]);
    if (offset + visible.length < destinations.length) choices.push("More...", () => openLibraryTeleportMenu(player, offset + 3));
    choices.push("Stay here.", () => {});
    api.sendMultiChatboxPrompt(player, "Where would you like to go?", ...choices);
  }

  const library = require("../songoftheelves/Library.SongOfTheElves")(api, {
    seals: LIBRARY_SEAL_DATA, inLibrary,
    currentSeal: (player) => {
      const index = currentLibrarySeal(player);
      return index < 0 && hasForgottenMemory(player) ? LIBRARY_SEAL_DATA.length : index;
    },
    sendProgress: (player) => player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player)),
  });

  function currentLibrarySeal(player) {
    if (!hasForgottenMemory(player)) return -1;
    const completed = librarySealMask(player);
    return LIBRARY_SEAL_DATA.findIndex((_, index) => !(completed & (1 << (index + 1))));
  }

  /** The memory speaks first: the seal counts from the line live raises the progress at. */
  function hearSealMemory(player, bit, memory, name, lineOf) {
    const variant = `the-grand-library-of-prifddinas-the-seal-of-${name}`;
    const line = lineOf((loadTranscripts(api)[PAGE]?.variants?.[variant] ?? []).filter((step) => step.type === "line")
      .map((step) => step.text));
    PENDING_SEALS.set(player, { bit, line });
    ensureLibraryMemories(player, player.getArea());
    if (!line || !startTranscript(api, player, memory, PAGE, variant)) receiveSealMemory(player);
    return true;
  }

  function receiveSealMemory(player) {
    const { bit } = PENDING_SEALS.get(player);
    PENDING_SEALS.delete(player);
    const mask = librarySealMask(player) | bit;
    player.setAttribute(LIBRARY_SEALS, mask);
    if (LIBRARY_SEAL_DATA.every((_, index) => mask & (1 << (index + 1)))) setChapter(player, 13);
    sendProgress(player);
  }

  /** Not recorded: where the portal leads (a logout in the library ends at this tile, 911324 t0) and the pack's words. */
  function useLibraryExit(event) {
    if (!inLibrary(event.player)) return false;
    event.handled = true;
    leaveLibrary(event.player, [2351, 3181, 0]);
    return true;
  }

  function searchLibraryPack(event) {
    const { player } = event;
    if (!inLibrary(player)) return false;
    event.handled = true;
    const { DialogueChainBuilder, ItemStatementDialogue, StatementDialogue } = api.core;
    const inventory = player.getInventory();
    const wheel = ItemIdentifiers.COLOUR_WHEEL; // the Wiki: the pack by the dispenser has one, also to replace a lost one
    const found = inventory.getAmount(wheel) < 1 && inventory.getFreeSlots() > 0;
    if (found) inventory.adds(wheel, 1);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(found
      ? new ItemStatementDialogue(0, wheel, "You search the pack and find a colour wheel.")
      : new StatementDialogue(0, inventory.getAmount(wheel) > 0 ? "You find nothing of interest."
        : "You don't have enough inventory space.")));
    return true;
  }

  function touchLibrarySeal(event) {
    const player = event?.player;
    if (!player || !inLibrary(player)) return false;
    const completed = Number(player.getAttribute(LIBRARY_SEALS)) || 0;
    if (event.objectId === ObjectIdentifiers.SEAL_OF_THE_FORGOTTEN) {
      if (completed & 1) return startTranscript(api, player, NpcIdentifiers.MEMORY_OF_SEREN, PAGE,
        "the-grand-library-of-prifddinas-the-seal-of-the-forgotten-talking-to-the-memory-again");
      return hearSealMemory(player, 1, NpcIdentifiers.MEMORY_OF_SEREN, "the-forgotten",
        (lines) => lines.find((text) => text.startsWith("Start with the Seal of Ithell")));
    }
    const index = LIBRARY_SEAL_DATA.findIndex((seal) => seal.id === event.objectId || seal.mapId === event.objectId);
    if (index < 0) return false;
    if (!hasForgottenMemory(player)) {
      event.handled = true;
      player.sendMessage("The Forgotten seal's memory must be received first.");
      return true;
    }
    const seal = LIBRARY_SEAL_DATA[index];
    if (completed & (1 << (index + 1))) {
      return startTranscript(api, player, seal.memory, PAGE, `the-grand-library-of-prifddinas-the-seal-of-${seal.name}`);
    }
    if (currentLibrarySeal(player) !== index || !library.isLit(player, index)) {
      player.sendMessage("The seal remains dark. Direct every beam of light to it first.");
      return true;
    }
    return hearSealMemory(player, 1 << (index + 1), seal.memory, seal.name, (lines) => lines.findLast((text) => text.startsWith("'")));
  }

  function enterOrbSupplyCave(event) {
    const player = event?.player;
    const name = String(event?.definition?.getName?.() ?? "").toLowerCase();
    const x = event?.location?.x ?? event?.location?.getX?.();
    const y = event?.location?.y ?? event?.location?.getY?.();
    if (!player || quest.isComplete(player) || currentChapter(player) !== 14 ||
      (Number(player.getAttribute(RECRUITED_ELDERS)) & 3) !== 3 ||
      !hasYsgawynReturnMeeting(player) ||
      x !== 2200 || y !== 3262 || !(event.objectId === ObjectIdentifiers.CAVE_69 || name === "cave")) return false;
    event.handled = true;
    player.setAttribute(ORB_CAVE_ENTRY_PENDING, true);
    if (startTranscript(api, player, NpcIdentifiers.IORWERTH_WARRIOR_9, PAGE,
      "recovering-the-orb-entering-the-iorwerth-camp-s-supply-cave")) return true;
    player.setAttribute(ORB_CAVE_ENTRY_PENDING, null);
    return false;
  }

  function enterOrbSupplyCaveAfterConfirmation(player) {
    let area = player.getAttribute(ORB_CAVE_AREA);
    let state = area && orbCaveInstances.get(area);
    if (!state || area.isDestroyed?.()) {
      area = new OrbSupplyArea(player.getUsername?.());
      state = { area, player, guards: new Set(), defeated: false, ambushStarted: false };
      orbCaveInstances.set(area, state);
      const chest = new GameObject(ObjectIdentifiers.CHEST_122, new Location(2200, 9681, 0), 10, 2, area);
      area.add(chest);
      ObjectManager.register(chest, true);
      for (const [id, gx] of [[NpcIdentifiers.IORWERTH_ARCHER_7, 2199], [NpcIdentifiers.IORWERTH_WARRIOR_9, 2202]]) {
        const guard = api.spawnNpc({ id, x: gx, y: 9678, z: 0, wanderRadius: 2, owner: player, ownerOnly: true });
        if (guard) { area.enter(guard); state.guards.add(guard); }
      }
      if (!state.guards.size) {
        orbCaveInstances.delete(area);
        player.sendMessage("The cave guards are missing. Try entering the Iorwerth supply cave again.");
        return;
      }
      player.setAttribute(ORB_CAVE_AREA, area);
    }
    area.enter(player);
    player.moveTo(new Location(2198, 9677, 0));
  }

  function hasYsgawynReturnMeeting(player) {
    if (player.getAttribute(YSGAWYN_RETURN_MEETING) === true) return true;
    // Older legitimate saves do not carry the new checkpoint. An Orb in the
    // player's inventory or a started trail proves the return meeting passed.
    const hasOrb = player.getInventory?.()?.getAmount(ItemIdentifiers.ORB_OF_LIGHT_5) > 0;
    const trailStarted = player.getAttribute(YSGAWYN_TRACK_STEP) != null;
    if (hasOrb || trailStarted) {
      player.setAttribute(YSGAWYN_RETURN_MEETING, true);
      return true;
    }
    return false;
  }

  function fillOrbCavePlayerName(event) {
    if (!event?.player || typeof event.text !== "string" || !event.text.includes("[Tim/Sue/Sam]") ||
      currentChapter(event.player) !== 14 ||
      (event.player.getAttribute(ORB_CAVE_ENTRY_PENDING) !== true && !(event.player.getArea?.() instanceof OrbSupplyArea))) return;
    event.text = event.text.replaceAll("[Tim/Sue/Sam]", "Sam");
  }

  function elenaPreMeetingCondition(event) {
    if (!event?.player || !["KmA1ih", "SGwqUW"].includes(event.stepId) ||
      !event.pages?.some((page) => page.page === PAGE)) return null;
    const response = event.player.getAttribute(ELENA_PRE_MEETING_RESPONSE);
    if (event.stepId === "KmA1ih") return response !== "later";
    if (event.stepId === "SGwqUW") return response === "later";
    return null;
  }

  function syncYsgawynReturnMeeting({ player }) {
    if (player && currentChapter(player) === 14) hasYsgawynReturnMeeting(player);
  }

  function startOrbCaveAmbush(event) {
    const player = event?.player;
    if (!player || event.text !== "Uh oh..." || currentChapter(player) !== 14) return;
    const area = player.getArea?.();
    const state = area && orbCaveInstances.get(area);
    if (!state || state.player !== player || state.ambushStarted) return;
    event.after = () => {
      if (state.ambushStarted || state.guards.size === 0) return;
      state.ambushStarted = true;
      for (const guard of state.guards) guard.getCombat?.()?.attack?.(player);
    };
  }

  function searchOrbChest(event) {
    const player = event?.player;
    const area = player?.getArea?.();
    const state = area && orbCaveInstances.get(area);
    const name = String(event?.definition?.getName?.() ?? "").toLowerCase();
    const x = event?.location?.x ?? event?.location?.getX?.();
    const y = event?.location?.y ?? event?.location?.getY?.();
    if (!state || state.player !== player || x !== 2200 || y !== 9681 ||
      !(event.objectId === ObjectIdentifiers.CHEST_122 || name === "chest")) return false;
    event.handled = true;
    if (state.guards.size) {
      player.sendMessage("The Iorwerth guards still protect the chest.");
      return true;
    }
    state.defeated = true;
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You need an empty inventory slot to take the Orb of Light.");
      return true;
    }
    if (player.getInventory().getAmount(ItemIdentifiers.ORB_OF_LIGHT_5) > 0) {
      player.sendMessage("You already have the Orb of Light. Return to Baxtorian in Lletya.");
      return true;
    }
    return startTranscript(api, player, 0, PAGE, "recovering-the-orb-entering-the-iorwerth-camp-s-supply-cave-searching-the-chest");
  }

  function handleOrbCaveDeath(event) {
    const npc = event?.npc;
    const area = npc?.getArea?.();
    const state = area && orbCaveInstances.get(area);
    if (!state || !state.guards.delete(npc)) return false;
    if (event.killer === state.player && state.guards.size === 0) {
      state.player.sendMessage("The supply cave guards are defeated. Search the chest for the orb.");
    }
    return true;
  }

  function handleLibraryObject(event) {
    const player = event?.player;
    if (!player || !inLibrary(player)) return false;
    if (event.objectId === ObjectIdentifiers.CRYSTAL_DISPENSER_3) {
      event.handled = true;
      library.openTray(player);
      return true;
    }
    if (event.objectId === ObjectIdentifiers.SEAL_OF_THE_FORGOTTEN ||
      LIBRARY_SEAL_DATA.some((seal) => seal.id === event.objectId || seal.mapId === event.objectId)) return touchLibrarySeal(event);
    return false;
  }

  function crossLibraryFloatingBooks(event) {
    const player = event?.player;
    const location = event?.location;
    if (!player || !inLibrary(player) || !location || location.z !== 2 ||
      player.getSkillManager().getMaxLevel(Skill.AGILITY) < 70) return false;
    // The cache models the two ends of the top-floor handhold as separate
    // climbable objects. Crossing the books is an Agility shortcut, not a
    // ground collision bypass: land on the matching far-end cache tile.
    const endpoints = new Map([
      ["2598,6173", [2606, 6173]], ["2606,6173", [2598, 6173]],
      ["2640,6101", [2648, 6101]], ["2648,6101", [2640, 6101]],
    ]);
    const destination = endpoints.get(`${location.x},${location.y}`);
    if (!destination) return false;
    event.handled = true;
    player.moveTo(new Location(destination[0], destination[1], 2));
    player.sendMessage("You cross the floating books to the other side of the library.");
    return true;
  }

  function enterTemplePassage(event) {
    const player = event?.player;
    const location = event?.location;
    const x = location?.x ?? location?.getX?.();
    const y = location?.y ?? location?.getY?.();
    if (!player || event.objectId !== CAMP_CAVE_ID || x !== 2464 || y !== 6081 ||
      !(player.getArea?.() instanceof DwarvenCampArea) || currentChapter(player) !== 19 ||
      player.getAttribute(CAMP_BATTLE) !== true) return false;
    event.handled = true;
    if (player.getAttribute(FRAGMENT_DEFEATED) === true) {
      player.moveTo(CAMP_CENTER);
      player.sendMessage("You return through the passage to the dwarven camp.");
      return true;
    }
    player.setAttribute(TEMPLE_CUTSCENE_STARTED, false);
    // The cache's Ascend cave is the passage the elves used to enter the temple.
    // The tunnel lands west of the Fragment chamber; the player still walks in.
    player.moveTo(FRAGMENT_QUEST_EXIT);
    player.sendMessage("You climb through the crack and follow the old passage toward the Temple of Light.");
    return true;
  }

  function ensureDwarvenCamp(player) {
    const existing = player.getAttribute(CAMP_AREA);
    if (existing && !existing.isDestroyed?.()) {
      existing.enter(player);
      return existing;
    }
    const area = new DwarvenCampArea(player.getUsername?.());
    player.setAttribute(CAMP_AREA, area);
    area.enter(player);
    const atFinalBattle = (player.getAttribute(CAMP_DEFENSE_COMPLETE) === true || currentChapter(player) >= 19) &&
      player.getAttribute(FRAGMENT_DEFEATED) !== true;
    const postEssyllt = atFinalBattle && player.getAttribute(CAMP_BATTLE) === true;
    const retryingEssyllt = atFinalBattle && !postEssyllt;
    campInstances.set(area, { player, attackers: new Set(), nextWaveAt: 0, endsAt: 0,
      lastCycle: -1, defending: false, finished: atFinalBattle, essyllt: null,
      pendingArrivalAt: postEssyllt && player.getAttribute(CAMP_ARRIVAL_STARTED) !== true
        ? World.getProcessCycle() + 2 : 0,
      pendingEssylltAt: retryingEssyllt ? World.getProcessCycle() + 2 : 0 });
    for (const [id, x, y] of [
      [NpcIdentifiers.BAXTORIAN_2, 2444, 6092], [NpcIdentifiers.ELENA_3, 2454, 6091],
      [NpcIdentifiers.NILOOF_2, 2437, 6084], [NpcIdentifiers.KAMEN_2, 2453, 6087],
      [NpcIdentifiers.THORGEL_2, 2441, 6083], [NpcIdentifiers.KLANK_2, 2451, 6094],
      [NpcIdentifiers.GENERAL_HINING_2, 2446, 6094], [NpcIdentifiers.LORD_IEUAN_AMLODD, 2437, 6092],
      [NpcIdentifiers.LADY_CARYS_HEFIN, 2440, 6088], [NpcIdentifiers.LADY_TANGWEN_TRAHAEARN_2, 2442, 6087],
      [NpcIdentifiers.LADY_KELYN_ITHELL_2, 2444, 6097], [NpcIdentifiers.LADY_FFION_MEILYR_2, 2452, 6090],
      [NpcIdentifiers.LORD_PIQUAN_CRWYS_2, 2450, 6084], [NpcIdentifiers.ISLWYN_4, 2438, 6110],
      [NpcIdentifiers.ELUNED_4, 2448, 6089], [NpcIdentifiers.IESTIN_3, 2459, 6089],
    ]) {
      const npc = api.spawnNpc({ id, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
      if (npc) area.enter(npc);
    }
    player.moveTo(CAMP_CENTER);
    player.sendMessage("You follow the winding pass to the dwarven camp. The clan elders and resistance are gathering there.");
    return area;
  }

  function spawnCampNpc(area, id, x, y) {
    const state = campInstances.get(area);
    if (!state) return null;
    const npc = api.spawnNpc({ id, x, y, z: 0, wanderRadius: 0, owner: state.player, ownerOnly: true });
    if (npc) area.enter(npc);
    return npc;
  }

  function placeCampExplosive(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 17 || (event.itemId !== undefined && event.itemId !== CAMP_EXPLOSIVE_ITEM)) return false;
    const area = player.getArea?.();
    if (!(area instanceof DwarvenCampArea) || area.owner !== player.getUsername?.()) return false;
    const targetLocation = event.location ?? event.object?.getLocation?.();
    const x = targetLocation?.x ?? targetLocation?.getX?.();
    const y = targetLocation?.y ?? targetLocation?.getY?.();
    const index = CAMP_HOLE_TILES.findIndex(([hx, hy]) => hx === x && hy === y);
    if (index < 0) return false;
    event.handled = true;
    const placed = Number(player.getAttribute(CAMP_HOLES)) || 0;
    if (placed & (1 << index)) {
      player.sendMessage("This hole has already been filled with an explosive potion.");
      return true;
    }
    const inventory = player.getInventory();
    if (inventory.getAmount(CAMP_EXPLOSIVE_ITEM) < 1) {
      player.sendMessage("You need one of Elena's explosive potions to fill this hole.");
      return true;
    }
    inventory.deleteNumber(CAMP_EXPLOSIVE_ITEM, 1);
    player.setAttribute(CAMP_HOLES, placed | (1 << index));
    if (player.getAttribute(CAMP_EXPLOSIVES) == null) player.setAttribute(CAMP_EXPLOSIVES, 7);
    const { Animation, DialogueChainBuilder, ItemStatementDialogue } = api.core;
    player.performAnimation(new Animation(827)); // human_pickupfloor
    player.getPacketSender().sendSound(2738, 1, 0);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, CAMP_EXPLOSIVE_ITEM, "You place the potion in the hole and gently cover the top with dirt.")));
    if ((placed | (1 << index)) === 127) {
      setChapter(player, 18);
      player.sendMessage("All seven charges are in place. Return to Baxtorian and report that the camp is ready.");
    }
    sendProgress(player);
    syncStory(player);
    return true;
  }

  function finishCampMeetingLine(event) {
    const player = event?.player;
    const area = player?.getArea?.();
    const state = area && campInstances.get(area);
    if (!state?.meetingPending || currentChapter(player) !== 18) return;
    if (event.text === "Then we will leave at once.") {
      event.after = () => {
        if (state.meetingPending && player.getArea?.() === area && currentChapter(player) === 18) {
          startTranscript(api, player, NpcIdentifiers.LORD_IORWERTH_2, PAGE, "sealing-the-underground-pass-meeting-with-lord-iorwerth");
        }
      };
      return;
    }
    if (event.text !== "As am I.") return;
    event.after = () => {
      if (!state.meetingPending || player.getArea?.() !== area || currentChapter(player) !== 18) return;
      state.meetingPending = false;
      beginCampDefense(player, area);
    };
  }

  function beginCampDefense(player, area) {
    if (!area) return;
    const state = campInstances.get(area);
    if (!state || state.defending || state.finished) return;
    state.defending = true;
    state.endsAt = World.getProcessCycle() + 400; // 240 seconds at the 600ms world tick.
    state.nextWaveAt = World.getProcessCycle();
    state.lastCycle = -1;
    player.setAttribute(CAMP_DEFENSE, state.endsAt);
    player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
    player.sendMessage("Iorwerth's forces attack the barricade. Hold the camp for four minutes; draw their warriors and archers away from the barrier.");
    spawnCampAttacker(area, state);
  }

  function spawnCampAttacker(area, state) {
    const cycle = World.getProcessCycle();
    state.nextWaveAt = cycle + 7;
    const ranged = Math.random() < 0.45;
    const index = state.attackers.size;
    const npc = api.spawnNpc({ id: ranged ? NpcIdentifiers.IORWERTH_ARCHER_10 : NpcIdentifiers.IORWERTH_WARRIOR_12,
      // The statue line north of the camp blocks direct melee routes. Keep the
      // spawned raiders on the open approach beside the player's barricade.
      x: 2444 + (index % 2), y: 6105 + (index % 3), z: 0, wanderRadius: 0,
      owner: state.player, ownerOnly: true });
    if (!npc) return;
    npc.setMultiCombat?.(true);
    area.enter(npc);
    state.attackers.add(npc);
    npc.getCombat().attack(state.player);
  }

  function finishCampDefense(area, state) {
    if (state.finished) return;
    state.defending = false;
    state.finished = true;
    state.player.setAttribute(CAMP_DEFENSE_COMPLETE, true);
    for (const npc of state.attackers) api.removeNpc(npc);
    state.attackers.clear();
    state.player.setAttribute(CAMP_DEFENSE, 0);
    state.player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(state.player), state.player));
    state.player.sendMessage("The dwarves finish sealing the tunnel. The camp has held for four minutes.");
    state.rebel = spawnCampNpc(area, NpcIdentifiers.REBEL_WARRIOR_8, 2444, 6096);
    state.player.sendMessage("Elena has an urgent message after the siege. Speak to her.");
  }

  function beginEssylltEncounter(player) {
    const area = player.getAttribute(CAMP_AREA);
    const state = area && campInstances.get(area);
    if (!state || !state.finished) return;
    // The core can remove the boss on player death before our area state sees
    // that death. Clear a dead/unregistered reference so the retry transcript
    // can start the encounter again.
    if (state.essyllt && state.essyllt.isRegistered?.() !== false && state.essyllt.getHitpoints?.() > 0) return;
    if (state.essyllt) {
      api.removeNpc(state.essyllt);
      state.essyllt = null;
      for (const npc of state.essylltAdds ?? []) api.removeNpc(npc);
      state.essylltAdds?.clear();
    }
    const boss = api.spawnNpc({ id: NpcIdentifiers.ESSYLLT_5, x: 2454, y: 6092, z: 0, wanderRadius: 0,
      owner: player, ownerOnly: true });
    if (!boss) {
      player.sendMessage("Essyllt could not be reached in the chaos. Speak to Elena to draw him out again.");
      return;
    }
    boss.setMultiCombat?.(true);
    boss.setScriptedMovement?.(true);
    area.enter(boss);
    state.essyllt = boss;
    state.essylltPending = true;
    setChapter(player, 19);
    for (const [id, x, y] of [[NpcIdentifiers.IORWERTH_WARRIOR_12, 2446, 6117],
      [NpcIdentifiers.IORWERTH_WARRIOR_12, 2449, 6117]]) {
      const guard = api.spawnNpc({ id, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
      if (!guard) continue;
      guard.setMultiCombat?.(true);
      guard.setScriptedMovement?.(true);
      area.enter(guard);
      (state.essylltAdds ??= new Set()).add(guard);
    }
  }

  function finishEssylltChallengeLine(event) {
    const player = event?.player;
    const area = player?.getArea?.();
    const state = area && campInstances.get(area);
    if (!state?.essylltPending || currentChapter(player) !== 19 || event.text !== "Oh I'm going to enjoy this...") return;
    event.after = () => {
      if (!state.essylltPending || player.getArea?.() !== area || !state.essyllt?.isRegistered?.()) return;
      state.essylltPending = false;
      for (const npc of [state.essyllt, ...(state.essylltAdds ?? [])]) {
        npc.setScriptedMovement?.(false);
        npc.getCombat().attack(player);
      }
    };
  }

  function spawnPostEssylltArrival(player) {
    const area = player.getAttribute(CAMP_AREA);
    const state = area && campInstances.get(area);
    if (!state || state.arrivals) return;
    state.arrivals = true;
    for (const [id, x, y] of [[NpcIdentifiers.LORD_IORWERTH_2, 2448, 6110],
      [NpcIdentifiers.ARIANWYN_2, 2447, 6112], [NpcIdentifiers.IORWERTH_WARRIOR_12, 2446, 6112],
      [NpcIdentifiers.IORWERTH_WARRIOR_12, 2449, 6112], [NpcIdentifiers.IORWERTH_ARCHER_10, 2445, 6113],
      [NpcIdentifiers.IORWERTH_ARCHER_10, 2450, 6113]]) {
      const npc = spawnCampNpc(area, id, x, y);
      if (!npc) continue;
      // These nearby NPCs are the post-fight story tableau, not another wave.
      // Keep their cache combat options from turning the dialogue into an
      // accidental aggro encounter or letting the player attack a cutscene actor.
      npc.setScriptedMovement?.(true);
      (state.arrivalActors ??= new Set()).add(npc);
    }
  }

  function handleCampDeath(event) {
    const npc = event?.npc;
    const area = npc?.getArea?.();
    const state = area && campInstances.get(area);
    if (!state || !state.player || event?.killer !== state.player) return false;
    if (state.attackers.delete(npc)) return true;
    if (state.essylltAdds?.delete(npc)) return true;
    if (npc !== state.essyllt) return false;
    state.essyllt = null;
    state.player.setAttribute(CAMP_BATTLE, true);
    // Let the death animation and combat cleanup finish before the cutscene
    // replaces the active dialogue manager. Its first action owns the arrivals.
    state.pendingArrivalAt = World.getProcessCycle() + 2;
    return true;
  }

  /** Whose battle a death now is in, for the Rebel Scouts (Retrieval.SongOfTheElves.js); the rematch loses nothing. */
  function retrievedBattle(player) {
    const area = player.getPrivateArea?.();
    if (area instanceof LletyaArianwynArea) return "lletya";
    if (area instanceof DwarvenCampArea) return "pass";
    return area instanceof FragmentArea && !inRematch(player) ? "pass" : null;
  }

  /**
   * The cave by the Underground Pass scout (3222) leads back to the battle once the scout has nothing of the player's.
   * After a fight with the Fragment it asks to go back to her (rsprox 236/911325 t5443-5449: Yes goes straight into her
   * arena); before the first one it isn't asked (the same recording meets her through Iorwerth's scene, t4176-4189).
   * Otherwise, from chapter 17 until she is beaten, it leads down to the dwarven camp, by its cave: the recording does
   * so while the charges are still to be placed (t3170-3178, the first at t3275), and the Wiki's way back after a
   * death at the camp is the Underground Pass. True when it did.
   */
  function returnToBattle(player) {
    const chapter = currentChapter(player);
    if (quest.isComplete(player) || chapter < 17 || chapter > 19 || player.getAttribute(FRAGMENT_DEFEATED) === true) return false;
    if (chapter === 19 && player.getAttribute(CAMP_BATTLE) === true && player.getAttribute(FRAGMENT_FOUGHT) === true) {
      api.sendMultiChatboxPrompt(player, "Return to the Temple of Light?", "Yes.", () => startFragmentBattle(player, true), "No.", () => {});
      return true;
    }
    ensureDwarvenCamp(player);
    player.moveTo(CAMP_CAVE_LANDING);
    return true;
  }

  function handleQuestPlayerDeath(event) {
    const player = event?.player;
    if (!player) return;
    // The rematch is only fought once the quest is complete.
    if (inRematch(player)) {
      event.handled = true;
      return endRematch(player);
    }
    if (quest.isComplete(player)) return;
    const aArea = player.getAttribute(LLETYA_BOSS);
    const aState = aArea && arianwynInstances.get(aArea);
    if (aState) {
      api.removeNpc(aState.boss);
      aState.finished = true;
      arianwynInstances.delete(aArea);
      aArea.leave(player, false);
      player.setAttribute(LLETYA_BOSS, null);
      player.sendMessage("Arianwyn is still waiting in Lletya. Recover and speak to him to continue the fight.");
    }
    const camp = player.getAttribute(CAMP_AREA);
    const campState = camp && campInstances.get(camp);
    if (campState?.essyllt) {
      api.removeNpc(campState.essyllt);
      campState.essyllt = null;
      for (const npc of campState.essylltAdds ?? []) api.removeNpc(npc);
      campState.essylltAdds?.clear();
      campState.pendingEssylltAt = World.getProcessCycle() + 4;
    }
    const area = player.getAttribute(FRAGMENT_AREA);
    const state = area && fragmentInstances.get(area);
    if (!state || state.player !== player || state.finished) return;
    // The player then stands up at their usual respawn (rsprox 236/911325 t4333).
    state.finished = true;
    for (const npc of [...state.beams, ...state.clones, state.boss]) api.removeNpc(npc);
    state.beams.clear();
    state.clones = [];
    fragmentInstances.delete(area);
    area.leave(player, false);
    player.setAttribute(FRAGMENT_AREA, null);
    player.setAttribute(TEMPLE_CUTSCENE_STARTED, false);
  }

  class FallsStoryArea extends Area {
    process(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player=mobile.getAsPlayer();
      if (currentChapter(player)===10 && player.getAttribute(FALLS_DEPARTURE)===true) ensureFallsActors(player);
      else clearFallsActors(player);
    }
  }
  function clearFallsActors(player) {
    for (const npc of FALLS_ACTORS.get(player) ?? []) api.removeNpc(npc);
    FALLS_ACTORS.delete(player);
  }
  function ensureFallsActors(player) {
    const actors=FALLS_ACTORS.get(player) ?? [];
    const specs=[{id:NpcIdentifiers.ARIANWYN_6,x:2603,y:9905,z:0}];
    if (Number(player.getAttribute(FALLS_PILLARS))===63) specs.push({id:NpcIdentifiers.BAXTORIAN,x:2605,y:9915,z:0});
    for (const spec of specs) {
      if (actors.some(npc=>npc.getId?.()===spec.id && npc.isRegistered?.())) continue;
      const npc=api.spawnNpc({...spec,wanderRadius:0,owner:player,ownerOnly:true});if(npc)actors.push(npc);
    }
    FALLS_ACTORS.set(player,actors);
  }
  function preparationProgress(player) { return Number(player.getAttribute(PREPARATION_PROGRESS)) || 72; }
  function setPreparationProgress(player,value) {
    player.setAttribute(PREPARATION_PROGRESS,value);
    player.getPacketSender().sendVarbit(9016,value);
  }
  function clearPreparationActors(player) {
    for(const npc of PREPARATION_ACTORS.get(player) ?? [])api.removeNpc(npc);
    PREPARATION_ACTORS.delete(player);
  }
  function ensurePreparationActors(player) {
    if(currentChapter(player)!==11)return;
    const from=player.getLocation();
    const old=PREPARATION_ACTORS.get(player) ?? [];
    if(old.some(n=>n.isRegistered?.()))return;
    const specs=[];
    if(from.getX()>=2320 && from.getX()<=2390 && from.getY()>=3150 && from.getY()<=3210) {
      const elders=Number(player.getAttribute(PREPARATION_ELDERS))||0;
      if(elders&1)specs.push({id:NpcIdentifiers.LORD_IEUAN_AMLODD_2,x:2349,y:3171});
      if(elders&2)specs.push({id:NpcIdentifiers.LADY_TANGWEN_TRAHAEARN,x:2348,y:3172});
    }
    if(player.getAttribute(VALLEY_FIGURE)===true && from.getX()>=3040 && from.getX()<=3060 && from.getY()>=4475 && from.getY()<=4495)specs.push({id:NpcIdentifiers.MYSTERIOUS_FIGURE,...VALLEY_FIGURE_TILE});
    if(specs.length)PREPARATION_ACTORS.set(player,specs.map(spec=>api.spawnNpc({...spec,z:0,wanderRadius:0,owner:player,ownerOnly:true})).filter(Boolean));
  }
  class PreparationStoryArea extends Area {
    process(mobile) { if(mobile?.isPlayer?.())ensurePreparationActors(mobile.getAsPlayer()); }
    postLeave(mobile) { if(mobile?.isPlayer?.())clearPreparationActors(mobile.getAsPlayer()); }
  }
  function preparationCondition(event) {
    const player=event?.player;
    if(!player || currentChapter(player)!==11 || !event.pages?.some(p=>p.page===PAGE))return null;
    const free=player.getInventory().getFreeSlots();
    if(["7LTpqE","DiZSIi","QCeWgy"].includes(event.stepId))return free<1;
    if(["67SlRZ","XuyA41","mX1Kjz"].includes(event.stepId))return free>0;
    if(event.stepId==="KWY6vh")return player.getInventory().getAmount(ItemIdentifiers.CADANTINE_SEED)>0;
    if(event.stepId==="LuXLRK")return player.getInventory().getAmount(ItemIdentifiers.CADANTINE_SEED)<1;
    if(event.stepId==="uCIMMt")return true;
    if(event.stepId==="s5MEWd")return false;
    return null;
  }
  function handlePreparationAction(event) {
    const player=event?.player;if(!player || currentChapter(player)!==11)return false;
    const inventory=player.getInventory(),id=event.stepId;
    if(id==="iNVHlg")setPreparationProgress(player,74);
    else if(id==="D1wXY6" && !talkMaySetOff(event))return true;
    else if(id==="rlWDAM") {
      if(inventory.getAmount(ItemIdentifiers.CRYSTAL_SEED_3)<1 && inventory.getAmount(ItemIdentifiers.CRYSTAL_SEED_5)<1 && inventory.getFreeSlots()>0)inventory.adds(ItemIdentifiers.CRYSTAL_SEED_3,1);
    } else if(id==="eS601c") {
      if(inventory.getAmount(ItemIdentifiers.CRYSTAL_SEED_3)>0){inventory.deleteNumber(ItemIdentifiers.CRYSTAL_SEED_3,1);inventory.adds(ItemIdentifiers.CRYSTAL_SEED_5,1);}
    } else if(id==="D1wXY6" || id==="EMxiFg") {
      if(id==="D1wXY6")player.setAttribute(VALLEY_FIGURE,false);
      else {player.setAttribute(TRAHAEARN_CREVICE,6);player.getPacketSender().sendVarbit(TRAHAEARN_CREVICE_VARBIT,6);}
      player.setAttribute(PREPARATION_ELDERS,(Number(player.getAttribute(PREPARATION_ELDERS))||0)|(id==="D1wXY6"?1:2));
      if((Number(player.getAttribute(PREPARATION_ELDERS))&3)===3)setPreparationProgress(player,84);
      else if(id==="D1wXY6")setPreparationProgress(player,82);
      clearPreparationActors(player);if(id==="D1wXY6")player.moveTo(new Location(...LLETYA_LANDING));ensurePreparationActors(player);
    } else if(id==="ZYvQiu") {
      if((Number(player.getAttribute(PREPARATION_ELDERS))&3)!==3)return true;
    } else if(id==="0lNCRc") {
      if(preparationProgress(player)>=84 && inventory.getFreeSlots()>0 && inventory.getAmount(ItemIdentifiers.ELDER_CADANTINE)<1){inventory.adds(ItemIdentifiers.ELDER_CADANTINE,1);setPreparationProgress(player,86);}
    } else if(id==="eOtNFO") {
      if(preparationProgress(player)<88 && inventory.getAmount(ItemIdentifiers.INVERSION_POTION)<1)return true;
      if(inventory.getAmount(ItemIdentifiers.INVERSION_POTION)>0)inventory.deleteNumber(ItemIdentifiers.INVERSION_POTION,1);
      setPreparationProgress(player,88);
    }
    else if(id==="_2-0Qk") {clearPreparationActors(player);setChapter(player,12);}
    else return false;
    syncStory(player);
    event.handled=true;return true;
  }
  function finishPreparationLine(event) {
    const player=event?.player;if(!player || currentChapter(player)!==11)return;
    if(event.text==="Great. The patch is all prepared so just plant it when you're ready." || event.text==="Indeed. When you're ready, go ahead and plant the seed." || event.text==="Will do, I'll be back soon.")event.after=()=>setPreparationProgress(player,76);
    if(event.text?.endsWith(", myself and Baxtorian will continue to work on deciphering these clues. While we do, it would be of great help if you could find Lord Amlodd and Lady Trahaearn for us."))event.after=()=>setPreparationProgress(player,80);
  }
  function talkPreparation(event,name) {
    const player=event.player,p=preparationProgress(player),inv=player.getInventory();let variant;
    if(name==="elena")variant=p===74?"talking-to-elena":p===76?"talking-to-elena-talking-to-elena-"+(inv.getAmount(ItemIdentifiers.CADANTINE_SEED)>0?"after":"before")+"-getting-a-cadantine-seed":p>=84?"making-the-inversion-potion-talking-to-elena"+(inv.getAmount(ItemIdentifiers.ELDER_CADANTINE)>0||inv.getAmount(ItemIdentifiers.ELDER_CADANTINE_POTION_UNF_)>0?"-again":""):"the-second-meeting-talking-to-arianwyn-again";
    if(name==="arianwyn")variant=p===88?"making-the-inversion-potion-talking-to-arianwyn-after-finishing-the-potion":p===72?"the-second-meeting":p<78?"the-second-meeting-talking-to-arianwyn-again":p===78?"talking-to-arianwyn-and-baxtorian":p>=84?"making-the-inversion-potion-talking-to-arianwyn"+(inv.getAmount(ItemIdentifiers.CRYSTAL_5)>0||inv.getAmount(ItemIdentifiers.CRYSTAL_DUST)>0?"-again":""):"talking-to-arianwyn-and-baxtorian-talking-to-arianwyn-again";
    if(name==="baxtorian")variant=p<78?"talking-to-baxtorian":p===78?"talking-to-arianwyn-and-baxtorian":p>=84?"finding-lady-trahaearn-talking-to-baxtorian-once-amlodd-and-trahaearn-are-in-lletya":"talking-to-arianwyn-and-baxtorian-talking-to-baxtorian-again";
    if(name==="eluned" && inv.getAmount(ItemIdentifiers.CRYSTAL_SEED_3)>0)variant="finding-lord-amlodd-talking-to-eluned";
    if(name==="arianwyn" && inv.getAmount(ItemIdentifiers.INVERSION_POTION)>0) {variant="making-the-inversion-potion-talking-to-arianwyn-after-finishing-the-potion";}
    return variant?startTranscript(api,player,event.npcId,PAGE,"preparing-to-enter-prifddinas-"+variant):false;
  }
  function syncPreparationLogin({player}) {
    syncStory(player);
    player.getPacketSender().sendVarbit(TRAHAEARN_CREVICE_VARBIT,Number(player.getAttribute(TRAHAEARN_CREVICE))||0);
    if(player.getAttribute(VALLEY_FIGURE)===true)ensurePreparationActors(player);
  }
  function routeTrahaearnCrevice(event) {
    const player=event?.player,loc=event.object?.getLocation?.();
    if(!player || currentChapter(player)!==11 || loc?.getZ()!==0)return;
    if(event.objectId===TRAHAEARN_CREVICE_LOC && loc.getX()===2341 && loc.getY()===9616)event.destination={x:2341,y:9618,z:0};
  }
  function useTrahaearnCrevice(event) {
    const player=event?.player,loc=event?.location,option=String(event?.option??event?.definition?.getInteractions?.()?.[event.clickType-1]??"").toLowerCase();
    if(!player || currentChapter(player)!==11 || loc?.z!==0)return false;
    if(loc.x===2334 && loc.y===9580 && option==="enter") {event.handled=true;clearPreparationActors(player);player.moveTo(new Location(2341,9618,0));return true;}
    if(loc.x!==2341 || loc.y!==9616)return false;
    if(event.itemId!==undefined && !/pickaxe$/i.test(api.core.CacheDefinitions.getItem(event.itemId)?.name ?? ""))return false;
    event.handled=true;const progress=Number(player.getAttribute(TRAHAEARN_CREVICE))||0;
    if(progress<1){player.sendMessage("Ask Baxtorian about Lady Trahaearn's clue first.");return true;}
    if(option==="inspect" && progress===1){player.setAttribute(TRAHAEARN_CREVICE,2);player.getPacketSender().sendVarbit(TRAHAEARN_CREVICE_VARBIT,2);player.sendMessage("The crevice has been blocked. A pickaxe could clear it.");return true;}
    if(option==="mine" || event.itemId!==undefined) {
      if(!findBestPickaxe(player)){player.sendMessage("You need a pickaxe to clear the blocked crevice.");return true;}
      if(progress>=3){player.sendMessage("The crevice is already clear.");return true;}
      player.setAttribute(TRAHAEARN_CREVICE,3);player.getPacketSender().sendVarbit(TRAHAEARN_CREVICE_VARBIT,3);player.sendMessage("You clear the blocked crevice with your pickaxe.");return true;
    }
    if(option==="enter" && progress>=3){clearPreparationActors(player);player.moveTo(new Location(2334,9573,0));ensurePreparationActors(player);return true;}
    return true;
  }
  function inspectTrahaearn(event) {
    const player=event?.player;if(!player || currentChapter(player)!==11)return false;
    event.handled=true;player.setAttribute(TRAHAEARN_CREVICE,4);player.getPacketSender().sendVarbit(TRAHAEARN_CREVICE_VARBIT,4);
    return startTranscript(api,player,event.npcId,PAGE,"preparing-to-enter-prifddinas-finding-lady-trahaearn-inspecting-the-elderly-elf");
  }
  function fixTrahaearn(event) { return handleItemOnNpc({...event,itemId:ItemIdentifiers.HAMMER,target:event.npc}); }
  const herbPatch = require("../songoftheelves/HerbPatch.SongOfTheElves")(api, {
    inChapter: (player) => currentChapter(player) === 11,
    progress: preparationProgress,
    record: (player, value) => player.setAttribute(PREPARATION_PROGRESS, value),
    show: (player) => player.getPacketSender().sendVarbit(9016, preparationProgress(player)),
    talk: (player, variant) => startTranscript(api, player, NpcIdentifiers.ELENA_3, PAGE, variant),
  });
  const inversionPotion = require("../songoftheelves/InversionPotion.SongOfTheElves")(api, {
    inChapter: (player) => currentChapter(player) === 11,
  });
  function randomizeFallsOrder(player) {
    const order=PILLAR_ITEMS.map((_,i)=>i);
    for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
    if(order.join(",")===player.getAttribute(FALLS_ORDER))order.push(order.shift());
    player.setAttribute(FALLS_ORDER,order.join(","));
  }
  function fallsInventoryCondition(event) {
    const player=event?.player;
    if(!player || currentChapter(player)!==10 || !event.pages?.some(entry=>entry.page===PAGE))return null;
    if(event.stepId==="KjzbLu")return player.getInventory().getFreeSlots()<1;
    if(event.stepId==="nAc44D")return player.getInventory().getFreeSlots()>0;
    return null;
  }
  function readFallsOde(event) {
    const player=event?.player;if(!player || currentChapter(player)!==10 || player.getInventory().getAmount(ItemIdentifiers.ODE_TO_ETERNITY)<1)return false;
    event.handled=true;player.setAttribute(FALLS_BOOK_READ,true);
    player.sendMessage("Ode to eternity numbers the offerings: 1 Nature rune, 2 Flowers or irit, 3 Black knife or dagger, 4 Wine of Zamorak, 5 Adamant chainbody, 6 Cabbage.");
    return true;
  }
  function searchFallsKey(event) {
    const player=event?.player,loc=event?.location;
    if(!player || currentChapter(player)!==10 || loc?.x!==2589 || loc?.y!==9888 || loc?.z!==0)return false;
    event.handled=true;const inv=player.getInventory();
    if(inv.getAmount(FALLS_KEY)>0)player.sendMessage("You already have the key to the waterfall doors.");
    else if(inv.getFreeSlots()<1)player.sendMessage("Make room for the waterfall key.");
    else {inv.adds(FALLS_KEY,1);player.sendMessage("You find a small key among the crates.");}
    return true;
  }
  function boardFallsRaft(event) {
    const player=event?.player,loc=event?.location;
    if (!player || currentChapter(player)!==10 || loc?.x!==2509 || loc?.y!==3493 || loc?.z!==0)return false;
    event.handled=true;
    // shortcut: Wiki route with cache-clear arrivals; animation timing awaits an OSRS capture.
    player.moveTo(new Location(2512,3480,0));player.sendMessage("The log raft breaks up, leaving you on Hudon's island.");return true;
  }
  function routeFallsDoors(event) {
    const player=event?.player,loc=event?.object?.getLocation?.();
    if(!player || ![10,11].includes(currentChapter(player)) || event.objectId!==ObjectIdentifiers.DOOR_48 || loc?.getZ()!==0)return;
    if(loc.getX()===2568 && loc.getY()===9893)event.destination={x:2568,y:player.getLocation().getY()<=9893?9892:9894,z:0};
    if(loc.getX()===2566 && loc.getY()===9901)event.destination={x:2566,y:9900,z:0};
    if(loc.getX()===2604 && loc.getY()===9900)event.destination={x:2604,y:9902,z:0};
  }
  function routeFallsRope(event) {
    const player=event?.player,loc=event?.object?.getLocation?.(),from=event?.sourceLocation;
    if (!player || currentChapter(player)!==10 || !loc || from?.z!==0)return;
    if(event.objectId===ObjectIdentifiers.ROCK && loc.getX()===2512 && loc.getY()===3468 && from.y>=3476 && from.y<=3482)
      event.destination={x:2512,y:3476,z:0};
    if(event.objectId===ObjectIdentifiers.DEAD_TREE_15 && loc.getX()===2512 && loc.getY()===3465 && from.y>=3465 && from.y<=3475)
      event.destination={x:2513,y:3466,z:0};
  }
  function useFallsRope(event) {
    const player=event?.player,loc=event?.location,from=player?.getLocation?.();
    if(!player || currentChapter(player)!==10 || player.getInventory().getAmount(ItemIdentifiers.ROPE)<1 || loc?.z!==0)return false;
    if(loc.x!==2512)return false;
    if(event.objectId===ObjectIdentifiers.ROCK && loc.y===3468 && from.getY()>=3476 && from.getY()<=3482) {
      player.moveTo(new Location(2513,3468,0));player.sendMessage("You use the rope to cross to the rock's island.");return true;
    }
    if(event.objectId===ObjectIdentifiers.DEAD_TREE_15 && loc.y===3465 && from.getY()>=3465 && from.getY()<=3475) {
      player.moveTo(new Location(2511,3463,0));player.sendMessage("You lower yourself from the dead tree to the waterfall ledge.");return true;
    }
    return false;
  }
  function guardFallsDoors(event) {
    const player=event?.player,loc=event?.location;
    if(player && currentChapter(player)===10 && event.objectId===ObjectIdentifiers.DOOR_6 && loc?.x===2511 && loc?.y===3464 && loc?.z===0) {
      event.handled=true;player.moveTo(new Location(2574,9864,0));player.sendMessage("You enter the Waterfall Dungeon.");return;
    }
    if(player && [10,11].includes(currentChapter(player)) && loc?.x===2604 && loc?.y===9900 && loc?.z===0) {
      event.handled=true;player.moveTo(new Location(2566,9900,0));return;
    }
    if(player && currentChapter(player)===10 && loc?.x===2566 && loc?.y===9901 && loc?.z===0 && player.getInventory().getAmount(FALLS_KEY)>0) {
      // The cache holds the SOTE Baxtorian chamber in the adjacent copied room.
      event.handled=true;player.moveTo(new Location(2604,9902,0));return;
    }
    if(!player || currentChapter(player)!==10 || loc?.z!==0 || ![[2568,9893],[2566,9901]].some(([x,y])=>loc.x===x&&loc.y===y))return;
    if(player.getInventory().getAmount(FALLS_KEY)>0) {
      // These scripted key doors have no Close variant in the cache door catalog.
      if(loc.x===2568 && loc.y===9893) {
        event.handled=true;player.moveTo(new Location(2568,player.getLocation().getY()<=9893?9894:9892,0));
      }
      return;
    }
    event.handled=true;player.sendMessage("The waterfall door is locked. Search the eastern chamber's crate for its key.");
  }

  function clearEarlyStoryActors(player) {
    for (const npc of EARLY_STORY_ACTORS.get(player) ?? []) api.removeNpc(npc);
    EARLY_STORY_ACTORS.delete(player);
  }
  function ensureCapturedKing(player) {
    if ((EARLY_STORY_ACTORS.get(player) ?? []).some(npc=>npc.isRegistered?.())) return;
    clearEarlyStoryActors(player);
    const king=api.spawnNpc({id:NpcIdentifiers.KING_LATHAS_2,x:2541,y:9745,z:0,wanderRadius:0,owner:player,ownerOnly:true});
    if (king) EARLY_STORY_ACTORS.set(player,[king]);
  }
  function ensureFirstMeetingActors(player) {
    const old = EARLY_STORY_ACTORS.get(player) ?? [];
    if (old.some(npc=>npc.isRegistered?.())) return;
    clearEarlyStoryActors(player);
    // QH marks the upper platform's wall; the adjacent clear tile is reachable.
    const spawned = [
      { id: NpcIdentifiers.YSGAWYN, x:2334,y:3167,z:1 },
    ].map(spec=>api.spawnNpc({...spec,wanderRadius:0,owner:player,ownerOnly:true})).filter(Boolean);
    EARLY_STORY_ACTORS.set(player, spawned);
  }
  function resumeEarlyStory({player}) {
    if (quest.isComplete(player)) return;
    if (currentChapter(player) === 7 && Number(player.getAttribute(EAST_BATTLE_KILLS)) === 15) {
      const scene=Number(player.getAttribute(KING_SCENE_PROGRESS)) || 0;
      if (scene===0) { player.moveTo(new Location(2537,9745,0)); ensureCapturedKing(player); }
      else startTranscript(api,player,NpcIdentifiers.ELENA_3,PAGE,scene===1
        ? "battle-of-two-ardougnes-killing-of-a-king" : "face-to-face-with-lord-iorwerth");
    }
  }
  function kingQuestionSteps(steps) {
    return steps.map(step => step.type !== "choice" ? step : {...step,options:step.options.map(option =>
      option.text === "We're done here, take him away." ? {...option,steps:[{player:option.text},
        {type:"action",action:"take-lathas-away"}]} : option)});
  }
  function handleEarlyStoryAction(event) {
    const player=event?.player;
    if (!player || quest.isComplete(player)) return false;
    if (event.action==="take-lathas-away" && currentChapter(player)===7 && Number(player.getAttribute(EAST_BATTLE_KILLS))===15) {
      player.setAttribute(KING_SCENE_PROGRESS,1);
      player.getPacketSender().sendVarbit(9016,52);
      event.handled=true;event.steps=loadTranscripts(api)[PAGE].variants["battle-of-two-ardougnes-killing-of-a-king"];
      return true;
    }
    if (event.stepId==="Rc0W1H" && currentChapter(player)===7 && Number(player.getAttribute(KING_SCENE_PROGRESS))===1) {
      player.setAttribute(KING_SCENE_PROGRESS,2);
      player.getPacketSender().sendVarbit(9016,54);
      // shortcut: dialogue and cache-clear arrival represent the narrated capture;
      // cinematic camera choreography needs a live OSRS packet capture.
      player.moveTo(new Location(2198,3252,0));
      clearEarlyStoryActors(player);
      EARLY_STORY_ACTORS.set(player,[
        {id:NpcIdentifiers.LORD_IORWERTH,x:2196,y:3252,z:0},
        {id:NpcIdentifiers.ELENA_3,x:2199,y:3252,z:0},
        {id:NpcIdentifiers.ESSYLLT_2,x:2200,y:3252,z:0},
        {id:NpcIdentifiers.ARIANWYN_6,x:2197,y:3251,z:0},
      ].map(spec=>api.spawnNpc({...spec,wanderRadius:0,owner:player,ownerOnly:true})).filter(Boolean));
      event.handled=true;event.steps=loadTranscripts(api)[PAGE].variants["face-to-face-with-lord-iorwerth"];
      return true;
    }
    if (event.stepId==="v3r3p_" && currentChapter(player)===7 && Number(player.getAttribute(KING_SCENE_PROGRESS))===2) {
      clearEarlyStoryActors(player);setChapter(player,8);player.moveTo(new Location(2353,3172,0));ensureFirstMeetingActors(player);
      return true;
    }
    if (event.kind==="message" && ["leoR43","DN2yV0","HhCkbH","NuOcWI","GkCxQQ"].includes(event.stepId) && currentChapter(player)===8 && Number(player.getAttribute(FIRST_MEETING_PROGRESS))===2) {
      player.setAttribute(FIRST_MEETING_PROGRESS,3);setChapter(player,9);return true;
    }
    if (event.stepId==="5Ndx0y" && currentChapter(player)===10 && (player.getInventory().getFreeSlots()>0 || player.getInventory().getAmount(ItemIdentifiers.ODE_TO_ETERNITY)>0)) {
      player.setAttribute(FALLS_INTRODUCTION,true);
      player.getPacketSender().sendVarbit(9016,68);
    }
    return false;
  }
  function finishEarlyStoryLine(event) {
    const player=event?.player;if (!player || quest.isComplete(player)) return;
    if (currentChapter(player)===8 && event.text==="Okay, I'll be back soon.") {
      event.after=()=>{player.setAttribute(FIRST_MEETING_PROGRESS,1);player.getPacketSender().sendVarbit(9016,58);};
    } else if (currentChapter(player)===8 && Number(player.getAttribute(FIRST_MEETING_PROGRESS))===1 && event.text==="Well... he was nice.") {
      event.after=()=>{player.setAttribute(FIRST_MEETING_PROGRESS,2);player.getPacketSender().sendVarbit(9016,60);};
    } else if (currentChapter(player)===10 && player.getLocation().getY()<4000 && event.text==="Sounds good, see you there.") {
      event.after=()=>{player.setAttribute(FALLS_DEPARTURE,true);player.getPacketSender().sendVarbit(9016,66);};
    } else if (currentChapter(player)===9 && event.text==="Well in that case, I'll meet you there.") {
      event.after=()=>{setChapter(player,10);clearEarlyStoryActors(player);};
    }
  }

  function finishArdougneBattleBriefing(event) {
    const player = event?.player;
    if (!player) return;
    const chapter = currentChapter(player);
    if ([4, 5].includes(chapter) && resistanceSupport(player) >= 80 &&
      event.text?.startsWith("This is it! The plague of West Ardougne")) {
      event.after = () => {
        setChapter(player, 5);
        startBattle(player, "west");
      };
    } else if (chapter === 6 && Number(player.getAttribute(WEST_BATTLE_KILLS)) >= 21 &&
      event.text === "Let's show him what it means to cross the people of Ardougne!") {
      event.after = () => startBattle(player, "east");
    }
  }
  function spawnBattleWave(player, area, wave) {
    const ground = [[2544,3314],[2546,3314],[2548,3314],[2550,3314],
      [2544,3316],[2546,3316],[2548,3316],[2550,3316],[2543,3318],[2545,3318]];
    const basement = [[2035,4635],[2037,4635],[2039,4635],[2041,4635],[2043,4635],
      [2035,4636],[2037,4636],[2039,4636],[2041,4636],[2043,4636],[2040,4637]];
    const west = (wave === 0 ? ground : basement).map(([x,y], i) => ({ x, y, z: 0,
      id: i < 3 ? NpcIdentifiers.MOURNER_2 : i < (wave === 0 ? 8 : 7) ? NpcIdentifiers.MOURNER_3 : NpcIdentifiers.MOURNER_4 }));
    const east = [
      ...[[2581,3286],[2582,3286],[2583,3286],[2582,3287],[2584,3288]].map(([x,y])=>({id:NpcIdentifiers.KNIGHT_OF_ARDOUGNE_6,x,y,z:0})),
      ...[[2585,3289],[2586,3290],[2587,3290],[2586,3291],[2587,3291],[2588,3291]].map(([x,y])=>({id:NpcIdentifiers.PALADIN_5,x,y,z:0})),
      ...[[2576,3293],[2577,3293]].map(([x,y])=>({id:NpcIdentifiers.KNIGHT_OF_ARDOUGNE_7,x,y,z:1})),
      ...[[2578,3293],[2578,3294]].map(([x,y])=>({id:NpcIdentifiers.PALADIN_6,x,y,z:1})),
    ];
    const waveNpcs = area.battle === "west" ? west : east;
    const enemies = new Set();
    for (const spawn of waveNpcs) {
      const npc = api.spawnNpc({ ...spawn, wanderRadius: 0, owner: player, ownerOnly: true });
      if (!npc) continue;
      npc.setMultiCombat?.(true);
      area.enter(npc);
      enemies.add(npc);
    }
    const companions = battleInstances.get(area)?.companions ?? [];
    battleInstances.set(area, { player, battle: area.battle, wave, kills: 0, target: waveNpcs.length, enemies, companions });
  }
  function enterArdougneBattleBasement(event) {
    const player = event?.player, area = player?.getArea?.(), state = area && battleInstances.get(area);
    if (!(area instanceof ArdougneBattleArea) || area.battle !== "west" || state?.player !== player ||
      event.location?.x !== 2542 || event.location?.y !== 3327 ||
      (event.objectId !== HEADQUARTERS_TRAPDOOR && event.objectId !== BATTLE_TRAPDOOR && event.definition?.getId?.() !== BATTLE_TRAPDOOR &&
        !api.core.CacheDefinitions.getObject(event.objectId)?.transforms?.includes(BATTLE_TRAPDOOR))) return false;
    event.handled = true;
    if (Number(player.getAttribute(WEST_BATTLE_KILLS)) < 10) {
      player.sendMessage("Defeat the mourners on the ground floor before heading downstairs.");
      return true;
    }
    api.emitCustomEvent("ladders:climbDown", { player, destination: new Location(2039, 4637, 0) });
    if (state.wave === 0 && !state.awaitingBasement) beginHeadquartersBasement(player, area);
    return true;
  }
  function beginHeadquartersBasement(player, area) {
    let state = battleInstances.get(area);
    if (!state) {
      state = { player, battle: "west", wave: 0, kills: 10, target: 10, enemies: new Set(), companions: [] };
      battleInstances.set(area, state);
    }
    for (const [i, npc] of state.companions.entries()) npc.moveTo(new Location(2044, 4636 - i, 0));
    if (player.getAttribute(HEADQUARTERS_WARNING_HEARD) === true) return spawnBattleWave(player, area, 1);
    state.awaitingBasement = true;
    const warning = api.spawnNpc({ id: NpcIdentifiers.ESSYLLT_2, x: 2043, y: 4637, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (warning) area.enter(warning);
    state.warning = warning;
    startTranscript(api, player, NpcIdentifiers.ESSYLLT_2, PAGE, "battle-of-two-ardougnes-west-ardougne-upon-entering-the-basement");
  }
  function finishHeadquartersWarning(event) {
    const player = event?.player, area = player?.getArea?.(), state = area && battleInstances.get(area);
    if (!state?.awaitingBasement || event.npcId !== NpcIdentifiers.ESSYLLT_2 ||
      !event.text?.includes("Lord Iorwerth will learn of your betrayal!")) return;
    event.after = () => {
      player.setAttribute(HEADQUARTERS_WARNING_HEARD, true);
      if (state.warning) api.removeNpc(state.warning);
      spawnBattleWave(player, area, 1);
    };
  }
  /**
   * The headquarters in the battle (rsprox 911323 tick 2724): the front door is an invisible wall that is
   * walked through, the back one a door without options. In the town both stay as they are, with Biohazard's mourner behind them.
   */
  const HEADQUARTERS_BATTLE_DOORS = [
    { x: 2551, y: 3320, face: 1, id: 27122 }, // inviswall_active
    { x: 2551, y: 3328, face: 3, id: 34932 }, // poordoor_noop. Ours: which door without options it is
  ];
  function openHeadquarters(area) {
    for (const { x, y, face, id } of HEADQUARTERS_BATTLE_DOORS) {
      const at = new Location(x, y, 0);
      ObjectManager.deregister(new GameObject(HEADQUARTERS_DOOR, at, 0, face, area), true);
      ObjectManager.register(new GameObject(id, at, 0, face, area), true);
    }
  }
  function startBattle(player, battle) {
    const existing = player.getAttribute(BATTLE_AREA);
    if (existing && existing.isDestroyed?.() !== true) return;
    const area = new ArdougneBattleArea(battle, player.getUsername?.());
    player.setAttribute(BATTLE_AREA, area);
    area.enter(player);
    if (battle === "west") openHeadquarters(area);
    const wave = battle === "west" && Number(player.getAttribute(WEST_BATTLE_KILLS)) >= 10 ? 1 : 0;
    const start = battle === "west" ? (wave === 0 ? new Location(2547,3314,0) : new Location(2039,4637,0)) : new Location(2583,3287,0);
    player.moveTo(start);
    if (wave === 1) beginHeadquartersBasement(player, area);
    else spawnBattleWave(player, area, wave);
    const state = battleInstances.get(area);
    const spots = battle === "east" ? [[2587,3292],[2588,3292]] : wave === 1 ? [[2044,4636],[2044,4635]] : [[2546,3313],[2548,3313]];
    for (const [i, id] of [NpcIdentifiers.ELENA_3, NpcIdentifiers.COUNCILLOR_HALGRIVE_3].entries()) {
      const npc = api.spawnNpc({ id, x: spots[i][0], y: spots[i][1], z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
      if (npc) { area.enter(npc); state.companions.push(npc); }
    }
    player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
    player.sendMessage(battle === "west"
      ? (wave === 0 ? "The resistance storms the Mourner headquarters. Defeat the mourners on the ground floor." : "The resistance returns to the headquarters basement. Defeat the remaining mourners.")
      : "The resistance storms East Ardougne. Defeat the paladins and knights protecting the castle.");
  }

  function handleBattleDeath(event) {
    if (handleOrbCaveDeath(event)) return;
    if (handleArianwynDeath(event)) return;
    if (handleFragmentDeath(event)) return;
    if (handleCampDeath(event)) return;
    const player = event?.killer;
    const npc = event?.npc;
    if (!player || !npc || quest.isComplete(player)) return;
    const area = npc.getArea?.();
    const instance = area && battleInstances.get(area);
    if (instance && instance.player === player && instance.enemies.delete(npc)) {
      instance.kills++;
      if (instance.kills < instance.target) return;
      if (instance.battle === "west" && instance.wave === 0) {
        player.sendMessage("The mourners on the ground floor have fallen. Continue into the basement.");
        player.setAttribute(WEST_BATTLE_KILLS, 10);
        player.getPacketSender().sendVarbit(9016, 45);
        startTranscript(api, player, 0, PAGE, "battle-of-two-ardougnes-west-ardougne-after-killing-10-mourners-on-the-ground-level");
        return;
      }
      if (instance.battle === "west") {
        player.setAttribute(WEST_BATTLE_KILLS, 21);
        quest.setStage(player, STAGE.STARTED + 60);
        player.sendMessage("The Mourner headquarters is clear. Return to Elena and Councillor Halgrive.");
        startTranscript(api, player, 0, PAGE, "battle-of-two-ardougnes-west-ardougne-after-killing-11-mourners-in-the-basement");
        area.leave(player, false);
        player.setAttribute(BATTLE_AREA, null);
        player.moveTo(new Location(2537, 9745, 0));
        return;
      }
      player.setAttribute(EAST_BATTLE_KILLS, 15);
      quest.setStage(player, STAGE.STARTED + 70);
      player.sendMessage("The paladins and knights have fallen. King Lathas is exposed.");
      startTranscript(api, player, 0, PAGE, "battle-of-two-ardougnes-east-ardougne-after-killing-15-paladins-and-knights");
      area.leave(player, false);
      player.setAttribute(BATTLE_AREA, null);
      player.moveTo(new Location(2537, 9745, 0));
      return;
    }
  }

  /** A rematch skips the quest's intro transcript: OSRS goes straight from the fade to the fight. */
  function startFragmentBattle(player, rematch = false) {
    const existing = player.getAttribute(FRAGMENT_AREA);
    if (existing && existing.isDestroyed?.() !== true) return true;
    const area = new FragmentArea(player.getUsername?.());
    // rsprox 20261212T122409 tick 638: the Fragment on 3294,5918 and the player on 3295,5914 (arena copies).
    const bossTile = area.arenaTile(3294, 5918);
    const spawn = area.arenaTile(3295, 5914);
    const boss = api.spawnNpc({ id: NpcIdentifiers.FRAGMENT_OF_SEREN, x: bossTile.getX(), y: bossTile.getY(),
      z: bossTile.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
    if (!boss) {
      area.destroy();
      player.sendMessage("The Fragment of Seren could not be reached. Return to Arianwyn and try again.");
      return false;
    }
    boss.setMultiCombat?.(true);
    boss.setMaxHitpoints(1000);
    boss.setHitpoints(1000);
    // This encounter owns the Fragment's attack cycle. Prevent the cached NPC
    // combat AI from adding a second attack beside the prayer-aware scripted hit.
    boss.setScriptedMovement(true);
    boss.setFlag?.("interaction:keep");
    boss.setMobileInteraction?.(player);
    area.enter(player);
    area.enter(boss);
    player.setAttribute(FRAGMENT_AREA, area);
    player.setAttribute(FRAGMENT_DEFEATED, false);
    player.setAttribute(FRAGMENT_FOUGHT, true);
    player.moveTo(spawn);
    fragmentInstances.set(area, {
      // Captured: her first cast four ticks after she appears.
      player, boss, area, lastCycle: -1, nextAttackAt: World.getProcessCycle() + 4, events: [],
      volleys: 0, specialIndex: 0, lineIndex: 0, echoing: false,
      clones: [], beams: new Set(), introStarted: rematch, introFinished: rematch, finished: false,
    });
    if (!rematch) player.sendMessage("The Fragment of Seren emerges. Watch for its teleport, true echo, healing whirlwinds, and devastating blast.");
    return true;
  }

  const FRAGMENT_AREA = "quest.song_of_the_elves.fragment-area";
  // The cache's Ascend cave lands here, west of the real Fragment chamber.
  const FRAGMENT_QUEST_EXIT = new Location(3278, 5918, 1);

  // Wiki "Memoriam Device": the Fragment again once the quest is done, a death there being safe.
  const FRAGMENT_REMATCH = "quest.song_of_the_elves.fragment-rematch";
  // rsprox 20261212T122409 ticks 819 and 1229: from and back to 3264,6075 on the Tower of Voices' top floor.
  const REMATCH_RETURN = new Location(3264, 6075, 2);

  function startRematch({ player }) {
    if (!quest.isComplete(player)) return player.sendMessage("The device does nothing you understand.");
    if (!startFragmentBattle(player, true)) return;
    player.setAttribute(FRAGMENT_DEFEATED, true);
    player.setAttribute(FRAGMENT_REMATCH, true);
    player.sendMessage("Your mind becomes consumed by the darkness.");
  }

  const inRematch = (player) => Boolean(player?.getAttribute?.(FRAGMENT_REMATCH)) && player.getArea?.() instanceof FragmentArea;
  /** A safe death (Wiki: Memoriam Device): nothing drops, no bones. */
  function keepRematchItems(event) {
    if (inRematch(event.player)) event.shouldDrop = false;
  }
  function noRematchBones(event) {
    if (inRematch(event.player)) event.allow = false;
  }
  /** Wiki, Ring of life (2 March 2022): its effect works in the replay for a Hardcore Group Ironman. */
  function limitRingOfLife(request) {
    if (inRematch(request.player)) request.hardcoreGroupOnly = true;
  }
  function endRematch(player) {
    player.setAttribute(FRAGMENT_REMATCH, false);
    const area = player.getAttribute(FRAGMENT_AREA);
    const state = area && fragmentInstances.get(area);
    if (state) {
      state.finished = true;
      for (const npc of [...state.beams, ...state.clones, state.boss]) api.removeNpc(npc);
      fragmentInstances.delete(area);
    }
    area?.leave(player, false);
    player.setAttribute(FRAGMENT_AREA, null);
    player.moveTo(REMATCH_RETURN);
  }

  function startArianwynBattle(player) {
    const existing = player.getAttribute(LLETYA_BOSS);
    if (existing && !existing.isDestroyed?.()) return true;
    if (player.getAttribute(LLETYA_TRAITOR_REVEALED) !== true || currentChapter(player) !== 15) return false;
    const area = new LletyaArianwynArea(player.getUsername?.());
    const boss = api.spawnNpc({ id: NpcIdentifiers.ARIANWYN_2, x: 2906, y: 6179, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true });
    if (!boss) {
      player.sendMessage("Arianwyn cannot be reached in the chaos. Speak to him again to try.");
      return false;
    }
    boss.setMultiCombat?.(true);
    boss.setScriptedMovement?.(true);
    area.enter(player);
    area.enter(boss);
    player.setAttribute(LLETYA_BOSS, area);
    player.moveTo(new Location(2910, 6179, 0)); // rsprox 236/911325 t1700
    arianwynInstances.set(area, {
      player, boss, finished: false, lastCycle: -1, nextSpecialAt: World.getProcessCycle() + 8,
      specialCount: 0, bomb: null,
    });
    boss.getCombat().attack(player);
    player.sendMessage("Arianwyn attacks with a bow. Protect from Range blocks his normal arrows; avoid the orange arrow's marked tile.");
    return true;
  }

  function finishArianwynEncounter(area, state) {
    if (state.finished) return;
    state.finished = true;
    api.removeNpc(state.boss);
    state.player.setAttribute(LLETYA_BOSS, null);
    state.player.setAttribute(LLETYA_ARIANWYN_NPC, null);
    area.leave(state.player, false);
    state.player.moveTo(new Location(2353, 3172, 0));
    arianwynInstances.delete(area);
    // shortcut: the Wiki says the cutscene begins when Arianwyn is near death
    // but gives no exact hitpoint threshold; 20% of his cached 300 HP starts it.
    startTranscript(api, state.player, NpcIdentifiers.ISLWYN, PAGE, "after-the-attack-a-rebellion-divided");
  }

  function handleArianwynDeath(event) {
    const npc = event?.npc;
    const area = npc?.getArea?.();
    const state = area && arianwynInstances.get(area);
    if (!state || npc !== state.boss || event?.killer !== state.player) return false;
    finishArianwynEncounter(area, state);
    return true;
  }

  // The Fragment's fight as rsprox 20261212T122409 (rev 243) shows it, one kill over ticks 819-1229. Every
  // three attack volleys she casts the next special in a fixed order: teleport and melee, echoes, healing
  // whirlwinds, teleport and blast; each special opens with the next of twelve npc_say lines, in order.
  const { Animation, Graphic } = api.core;
  const SEREN_ANIM = {
    attack: 8377, special: 8376, despawn: 8373, spawn: 8374, whirlwinds: 8378, melee: 8379, blast: 8380,
  };
  // Wire heights (the packet's, PacketSender multiplies by 4) and client-cycle timing, as captured.
  const SEREN_PROJECTILE = {
    rangedFirst: { id: 1698, delay: 15, end: 80, startHeight: 362, endHeight: 124, angle: 0, progress: 64 },
    rangedSecond: { id: 1699, delay: 55, end: 120, startHeight: 362, endHeight: 124, angle: 0, progress: 64 },
    teleport: { id: 1694, delay: 75, end: 150, startHeight: 362, endHeight: 124, angle: 0, progress: 64 },
    blast: { id: 1700, delay: 255, end: 270, startHeight: 42, endHeight: 124, angle: 32, progress: 64 },
    heal: { id: 1696, delay: 0, end: 30, startHeight: 220, endHeight: 290, angle: 2, progress: 0 },
  };
  const SEREN_TELEPORT_SPOTANIM = 1695;
  const SEREN_HEAL_SPLAT = 6;
  const SEREN_ATTACK_TICKS = 7;
  const SEREN_VOLLEYS_PER_SPECIAL = 3;
  const SEREN_LINES = [
    "She acted like I was a monster! Come... look upon her monster!",
    "She left me, like I wasn't real! But I know what's real, do you?",
    "Did she think I would rot here? I am eternal, unlike you!",
    "She feared my power, and she was right to! Let me show you...",
    "Look at me! Look at what she made me! Do you see?",
    "She treated me like I was less than her, but I'm so much more!",
    "I won't let her destroy me! She doesn't get to decide that!",
    "This power, she gave it to me! It's her power too! Feel it!",
    "I just wanted her to love me, but she wouldn't even look at me!",
    "She tried to forget me, but everywhere she looked she saw me!",
    "I have more power than she ever did! I will survive!",
    "Do you know pain? I do! She made sure of that! I'll show you...",
  ];
  /** Level-1 arena tiles (the instance copies them), by phase: two, three, then four of each. */
  const SEREN_CENTRE = [3294, 5918];
  const SEREN_MELEE_TILE = [3295, 5917];
  const SEREN_BLAST_TILE = [3295, 5915];
  const SEREN_ECHO_TILES = {
    // Captured: phase one splits opposite pairs (E/W, N/S, NE/SW); phase two spreads around the 8-point ring.
    2: [
      [[3302, 5918], [3286, 5918]],
      [[3294, 5926], [3294, 5910]],
      [[3300, 5924], [3288, 5912]],
    ],
    3: [
      [[3300, 5924], [3288, 5924], [3294, 5910]],
      [[3294, 5926], [3288, 5912], [3300, 5912]],
      [[3294, 5926], [3300, 5912], [3286, 5918]],
    ],
    4: [[[3300, 5924], [3288, 5924], [3288, 5912], [3300, 5912]]],
  };
  const SEREN_WHIRLWIND_TILES = {
    2: [[3295, 5924], [3295, 5914]],
    3: [[3291, 5923], [3291, 5915], [3300, 5919]],
    4: [[3295, 5924], [3295, 5914], [3290, 5919], [3300, 5919]],
  };

  /** Wiki: phases at 666 and 333 hitpoints, with more echoes and whirlwinds and a quicker melee. */
  function fragmentPhase(hitpoints) {
    // Melee: ticks from the teleport to the swing (captured 3, 2, 1).
    if (hitpoints > 666) return { adds: 2, meleeDelay: 3 };
    if (hitpoints > 333) return { adds: 3, meleeDelay: 2 };
    return { adds: 4, meleeDelay: 1 };
  }

  const fragmentLater = (state, at, run) => state.events.push({ at, run });

  function fragmentSay(state, npc, line, chat = true) {
    npc.forceChat(line);
    if (chat) state.player.getPacketSender().sendTypedMessage(api.core.ChatType.NPC_SAY, line, "Fragment of Seren");
  }

  function fragmentProjectile(area, from, to, spec) {
    const { Projectile } = api.core;
    new Projectile(Projectile.centreOf(from), Projectile.centreOf(to), to, spec.id, spec.delay, spec.end,
      spec.startHeight / 4, spec.endHeight / 4, area)
      .withSource(from)
      .withAngle(spec.angle)
      .withProgress(spec.progress)
      .sendProjectile();
  }

  /** The tick-by-tick driver, run from the boss's own area process once per cycle. */
  function runFragmentTick(area, state, now) {
    for (let due = state.events.findIndex(event => event.at <= now); due >= 0;
      due = state.events.findIndex(event => event.at <= now)) {
      const [event] = state.events.splice(due, 1);
      event.run();
      if (state.finished) return;
    }
    if (now < state.nextAttackAt) return;
    // shortcut: no capture leaves the echoes up past two volleys, so they keep shooting and hold the special back.
    if (state.volleys >= SEREN_VOLLEYS_PER_SPECIAL && !state.clones.length) {
      startFragmentSpecial(area, state, now);
      return;
    }
    state.volleys += 1;
    state.nextAttackAt = now + SEREN_ATTACK_TICKS;
    // Wiki: if standing beside her, she may do her 5-tick melee attack (up to 10/hit, avoidable by stepping away).
    if (!state.echoing && fragmentBesideBoss(state) && Math.random() < 0.5) {
      state.boss.performAnimation(new Animation(SEREN_ANIM.melee));
      fragmentLater(state, now + 1, () => fragmentMelee(state, now + 1, 5));
      return;
    }
    for (const npc of [state.boss, ...state.clones]) fragmentVolley(area, state, npc, now);
  }

  /**
   * Two projectiles two ticks after the cast, landing on the fourth and sixth. Wiki: the first does 0-12, the
   * second the same or 1 less (0-3 each under the prayer).
   */
  function fragmentVolley(area, state, npc, now) {
    npc.performAnimation(new Animation(SEREN_ANIM.attack));
    fragmentLater(state, now + 2, () => {
      if (npc !== state.boss && (npc.vanishing || !state.clones.includes(npc))) return;
      fragmentProjectile(area, npc, state.player, SEREN_PROJECTILE.rangedFirst);
      fragmentProjectile(area, npc, state.player, SEREN_PROJECTILE.rangedSecond);
      const first = Math.floor(Math.random() * (FRAGMENT_BASIC_ATTACK_MAX + 1));
      const second = Math.max(0, first - (Math.random() < 0.5 ? 0 : 1));
      fragmentLater(state, now + 4, () => fragmentRangedHit(state, first));
      fragmentLater(state, now + 6, () => fragmentRangedHit(state, second));
    });
  }

  function fragmentRangedHit(state, damage) {
    const { player } = state;
    // Wiki: Protect from Missiles holds each projectile to 3 at most.
    if (api.core.PrayerHandler.isActivated(player, api.core.PrayerHandler.PROTECT_FROM_MISSILES)) damage = Math.floor(damage / 4);
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).setSource(state.boss)]);
  }

  function startFragmentSpecial(area, state, now) {
    const special = state.specialIndex;
    state.specialIndex = (special + 1) % 4;
    state.volleys = 0;
    state.nextAttackAt = Infinity; // the special sets the next volley
    const line = SEREN_LINES[state.lineIndex++ % SEREN_LINES.length];
    const phase = fragmentPhase(state.boss.getHitpoints());
    if (special === 1) return fragmentEchoes(area, state, now, phase, line);
    fragmentSay(state, state.boss, line);
    if (special === 2) return fragmentWhirlwinds(area, state, now, phase);
    return fragmentTeleport(area, state, now, phase, special === 3);
  }

  /** Cast (8376 and 1694), the player pulled beside her five ticks later, then the melee swing or the blast. */
  function fragmentTeleport(area, state, now, phase, blast) {
    const { boss, player } = state;
    boss.performAnimation(new Animation(SEREN_ANIM.special));
    fragmentProjectile(area, boss, player, SEREN_PROJECTILE.teleport);
    fragmentLater(state, now + 5, () => {
      player.moveTo(area.arenaTile(...(blast ? SEREN_BLAST_TILE : SEREN_MELEE_TILE)));
      player.performGraphic(new Graphic(SEREN_TELEPORT_SPOTANIM));
      // Captured: during the blast she freezes the player from the teleport (+5) until the blast lands (+15),
      // with no chat message (paralyze sound 154 on +6..+14, player runs on +15).
      if (blast) api.core.CombatFactory.freezeTicks(player, 10, null, boss);
    });
    if (blast) {
      // shortcut: whirlwinds the player left standing go with the blast; no capture leaves one up that long.
      removeFragmentBeams(state);
      fragmentLater(state, now + 6, () => {
        boss.performAnimation(new Animation(SEREN_ANIM.blast));
        fragmentProjectile(area, boss, player, SEREN_PROJECTILE.blast);
      });
      fragmentLater(state, now + 15, () => {
        queueFragmentBlast(state);
        state.nextAttackAt = now + 22;
      });
      return;
    }
    // Captured: the swing 3, 2 or 1 ticks after the move. Wiki: the damage 4, 3 or 2 ticks after it, so from the next tick.
    const swing = now + 5 + phase.meleeDelay;
    fragmentLater(state, swing, () => {
      boss.performAnimation(new Animation(SEREN_ANIM.melee));
      state.nextAttackAt = swing + SEREN_ATTACK_TICKS;
    });
    fragmentLater(state, swing + 1, () => fragmentMelee(state, swing + 1, 5));
  }

  /** Wiki: five hits of up to 10 while the player stays beside her; stepping out skips that tick, stepping back resumes. */
  function fragmentMelee(state, at, hitsLeft) {
    if (!hitsLeft) return;
    if (fragmentBesideBoss(state)) {
      const damage = Math.floor(Math.random() * 11);
      state.player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).setSource(state.boss)]);
    }
    fragmentLater(state, at + 1, () => fragmentMelee(state, at + 1, hitsLeft - 1));
  }

  function clearFragmentLock(state) {
    const combat = state.player.getCombat();
    if (combat.getTarget() === state.boss) combat.clearInteraction();
  }

  function fragmentBesideBoss(state) {
    const player = state.player.getLocation();
    const boss = state.boss.getLocation();
    const size = state.boss.getSize?.() ?? 3;
    const dx = player.getX() - boss.getX();
    const dy = player.getY() - boss.getY();
    return player.getZ() === boss.getZ() && dx >= -1 && dx <= size && dy >= -1 && dy <= size &&
      !(dx >= 0 && dx < size && dy >= 0 && dy < size);
  }

  /**
   * She vanishes (8373) and comes back the next tick as one of two to four echoes (8374): herself, 8917, and
   * phantoms, 8918. Captured: a struck phantom vanishes with no hitsplat. Wiki: striking the true echo (her)
   * vanishes the false ones. Either way, once the last phantom is gone she vanishes and is back in the middle
   * two ticks later. She takes no damage as an echo.
   */
  function fragmentEchoes(area, state, now, phase, line) {
    const { boss } = state;
    fragmentSay(state, boss, line);
    boss.performAnimation(new Animation(SEREN_ANIM.despawn));
    state.echoing = true;
    fragmentLater(state, now + 1, () => {
      const layouts = SEREN_ECHO_TILES[phase.adds];
      const tiles = layouts[Math.floor(Math.random() * layouts.length)];
      const real = Math.floor(Math.random() * tiles.length);
      boss.moveTo(area.arenaTile(...tiles[real]));
      clearFragmentLock(state);
      boss.setMobileInteraction?.(state.player);
      boss.performAnimation(new Animation(SEREN_ANIM.spawn));
      fragmentSay(state, boss, line, false);
      state.clones = spawnFragmentAdds(area, NpcIdentifiers.FRAGMENT_OF_SEREN_2, tiles.filter((_, index) => index !== real));
      for (const clone of state.clones) {
        clone.setFlag?.("interaction:keep");
        clone.setMobileInteraction?.(state.player);
        clone.performAnimation(new Animation(SEREN_ANIM.spawn));
        fragmentSay(state, clone, line, false);
      }
      if (!state.clones.length) state.echoing = false; // no phantom could be placed
      state.nextAttackAt = now + 5;
    });
  }

  function vanishFragmentPhantom(state, phantom) {
    if (phantom.vanishing) return;
    phantom.vanishing = true;
    phantom.performAnimation(new Animation(SEREN_ANIM.despawn));
    const now = World.getProcessCycle();
    fragmentLater(state, now + 1, () => {
      state.clones = state.clones.filter(clone => clone !== phantom);
      api.removeNpc(phantom);
      if (state.clones.length) return;
      fragmentLater(state, now + 2, () => state.boss.performAnimation(new Animation(SEREN_ANIM.despawn)));
      fragmentLater(state, now + 3, () => {
        const centre = state.area.arenaTile(...SEREN_CENTRE);
        const at = state.player.getLocation();
        const dx = at.getX() - centre.getX();
        const dy = at.getY() - centre.getY();
        if (at.getZ() === centre.getZ() && dx >= 0 && dx < 3 && dy >= 0 && dy < 3) {
          // Captured (T1162): standing inside her 3x3 centre when she returns teleports you out beside her.
          state.player.moveTo(state.area.arenaTile(3297, 5920));
          state.player.performGraphic(new Graphic(SEREN_TELEPORT_SPOTANIM));
        }
        state.boss.moveTo(centre);
        clearFragmentLock(state);
        state.boss.setMobileInteraction?.(state.player);
        state.boss.performAnimation(new Animation(SEREN_ANIM.spawn));
        state.echoing = false;
        state.nextAttackAt = now + 6;
      });
    });
  }

  /** 8378 and the whirlwinds; each sends a heal (1696) every four ticks, healing 4-8 a tick later. */
  function fragmentWhirlwinds(area, state, now, phase) {
    state.boss.performAnimation(new Animation(SEREN_ANIM.whirlwinds));
    removeFragmentBeams(state);
    const beams = spawnFragmentAdds(area, NpcIdentifiers.COL_00FFFF_CRYSTAL_WHIRLWIND_COL, SEREN_WHIRLWIND_TILES[phase.adds]);
    state.beams = new Set(beams);
    beams.forEach((beam, index) => fragmentHeal(area, state, beam, now + 3 + (index % 2)));
    state.nextAttackAt = now + SEREN_ATTACK_TICKS;
  }

  function fragmentHeal(area, state, beam, at) {
    fragmentLater(state, at, () => {
      if (!state.beams.has(beam) || beam.getHitpoints() <= 0) return;
      fragmentProjectile(area, beam, state.boss, SEREN_PROJECTILE.heal);
      fragmentLater(state, at + 1, () => {
        const { boss } = state;
        if (boss.getHitpoints() <= 0) return;
        const heal = 4 + Math.floor(Math.random() * 5);
        boss.setHitpoints(Math.min(boss.getMaxHitpoints(), boss.getHitpoints() + heal));
        boss.showHitsplat?.(heal, { mine: SEREN_HEAL_SPLAT, others: SEREN_HEAL_SPLAT });
      });
      fragmentHeal(area, state, beam, at + 4);
    });
  }

  function spawnFragmentAdds(area, id, points) {
    const state = fragmentInstances.get(area);
    if (!state) return [];
    const spawned = [];
    for (const point of points) {
      const tile = area.arenaTile(...point);
      const npc = api.spawnNpc({ id, x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0,
        owner: state.player, ownerOnly: true });
      if (!npc) continue;
      npc.setMultiCombat?.(true);
      npc.setScriptedMovement?.(true);
      area.enter(npc);
      spawned.push(npc);
    }
    return spawned;
  }

  function removeFragmentBeams(state) {
    for (const beam of state.beams) api.removeNpc(beam);
    state.beams.clear();
  }

  /** No hitsplat at all (a struck phantom, or her while the echoes are up), as captured. */
  function dropHit(hit) {
    hit.getHits?.().splice(0);
    hit.updateTotalDamage?.();
  }

  function zeroHit(hit) {
    for (const part of hit?.getHits?.() ?? []) part.setDamage(0);
    hit?.updateTotalDamage?.();
  }

  function forceFragmentSpecialHit(event) {
    const target = event?.target;
    const area = target?.getArea?.();
    const state = area && fragmentInstances.get(area);
    if (state && !state.finished && event.attacker === state.player && state.beams.has(target)) {
      event.forceAccurate = true;
    }
  }

  function handleFragmentHit(event) {
    const npc = event?.npc;
    const hit = event?.hit;
    const state = npc && fragmentInstances.get(npc.getArea?.());
    if (!state || state.finished || !hit) return;
    const attacker = hit.getAttacker?.();
    if (!attacker?.isPlayer?.() || attacker.getUsername?.() !== state.player.getUsername?.()) {
      zeroHit(hit);
      return;
    }
    if (state.beams.has(npc)) {
      // Captured: every struck whirlwind takes exactly its 5 hitpoints.
      const parts = hit.getHits?.() ?? [];
      if (parts.length) {
        parts[0].setDamage(npc.getHitpoints?.() ?? 5);
        for (const part of parts.slice(1)) part.setDamage(0);
        hit.updateTotalDamage?.();
      }
      return;
    }
    if (state.clones.includes(npc)) {
      dropHit(hit);
      vanishFragmentPhantom(state, npc);
      return;
    }
    if (npc !== state.boss) return;
    if (state.echoing) {
      dropHit(hit);
      for (const phantom of [...state.clones]) vanishFragmentPhantom(state, phantom);
      return;
    }
    // Wiki: a hit over 24 is reduced to 22-24 (the capture's 24 splat is one of these).
    for (const part of hit.getHits?.() ?? []) {
      if (part.getDamage() > 24) part.setDamage(22 + Math.floor(Math.random() * 3));
    }
    hit.updateTotalDamage?.();
  }

  function queueFragmentBlast(state) {
    const player = state.player;
    const max = player.getSkillManager().getMaxLevel(Skill.HITPOINTS);
    const bossHp = state.boss.getHitpoints();
    // Wiki: max hitpoints less 5, 3 then 1 by phase (captured 96 and 98 on 99 hitpoints).
    const remainder = bossHp <= 333 ? 1 : bossHp <= 666 ? 3 : 5;
    const damage = Math.max(1, max - remainder);
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).setSource(state.boss)]);
  }

  function handleFragmentDeath(event) {
    const npc = event?.npc;
    const state = npc && fragmentInstances.get(npc.getArea?.());
    if (!state || state.finished) return false;
    if (state.beams.delete(npc)) return true;
    if (state.clones.includes(npc)) return true;
    if (npc !== state.boss) return false;
    if (state.player.getAttribute(FRAGMENT_REMATCH)) {
      const { player } = state;
      endRematch(player);
      api.emitCustomEvent("song-of-the-elves:memory-of-seren-defeated", { player });
      return true;
    }
    state.finished = true;
    state.player.setAttribute(FRAGMENT_DEFEATED, true);
    removeFragmentBeams(state);
    for (const add of state.clones) api.removeNpc(add);
    state.clones = [];
    const area = npc.getArea?.();
    area?.leave(state.player, false);
    state.player.setAttribute(FRAGMENT_AREA, null);
    fragmentInstances.delete(area);
    state.player.moveTo(FRAGMENT_QUEST_EXIT);
    startTranscript(api, state.player, NpcIdentifiers.LORD_IORWERTH, PAGE, "the-fragment-of-seren-the-fragment-defeated");
    return true;
  }

  function chemicalCabinetSteps(steps) {
    // The Wiki's other chemical options say "above"; all four share the first option's handout. Each of its branches ends
    // the search: the second, for a player who holds a chemical, would otherwise be judged again with the one just taken.
    return steps.map(step => step.type === "choice" ? { ...step,
      prompt: "Which would you like to take?", // rsprox 236/911323, tick 1508
      options: step.options.map((option, index) => index < CHEMICALS.length
        ? { ...option, steps: step.options[0].steps.map((branch) => ({ ...branch, steps: [...branch.steps, { type: "end" }] })) }
        : option),
    } : step);
  }
  /** Elena's cabinet at 2590,3337: her chemicals while she is to be freed, nothing at any other time. */
  function searchElenaCabinet(event) {
    const player = event?.player;
    if (!player || event.objectId !== ELENA_CABINET) return false;
    if (currentChapter(player) !== 2 || quest.isComplete(player)) {
      player.sendMessage(ELENA_CABINET_NOTHING);
      return true;
    }
    return startTranscript(api, player, 0, PAGE, "freeing-elena-searching-her-cabinet", chemicalCabinetSteps);
  }

  function resistanceBedSteps(steps) {
    const briefing = loadTranscripts(api)[PAGE].variants[
      "meet-the-ardougne-resistance-planning-a-revolution-entering-the-hidden-basement"];
    return steps.map(step => step.type === "choice" ? { ...step,
      options: step.options.map(option => option.text === "Climb through it."
        ? { ...option, steps: briefing } : option),
    } : step);
  }
  function finishResistanceBriefing(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 3 || player.getAttribute(RESISTANCE_BRIEFING) !== true ||
      player.getLocation().getY() < 9700 || event.text !== "Good luck.") return;
    event.after = () => {
      player.setAttribute(RESISTANCE_BRIEFING, false);
      setChapter(player, 4);
    };
  }
  function searchRehnisonBed(event) {
    const player = event?.player;
    if (!player || ![3, 4, 5, 6].includes(currentChapter(player)) || quest.isComplete(player)) return false;
    const loc = event.location;
    if (loc && (loc.x < 2522 || loc.x > 2541 || loc.y < 3320 || loc.y > 3344)) return false;
    return startTranscript(api, player, 0, PAGE, "meet-the-ardougne-resistance-planning-a-revolution-searching-the-bed",
      currentChapter(player) === 3 ? resistanceBedSteps : undefined);
  }

  function enterResistanceBasement(event) {
    const player = event?.player;
    const loc = event?.location;
    if (!player || !loc || ![3, 4, 5, 6].includes(currentChapter(player)) || quest.isComplete(player) ||
      loc.x < 2522 || loc.x > 2541 || loc.y < 3320 || loc.y > 3344) return false;
    event.handled = true;
    player.moveTo(new api.core.Location(2537, 9745, 0));
    if (currentChapter(player) === 3) {
      player.setAttribute(RESISTANCE_BRIEFING, true);
      startTranscript(api, player, 0, PAGE, "meet-the-ardougne-resistance-planning-a-revolution-entering-the-hidden-basement");
    }
  }

  function enterPrison(event) {
    const player = event?.player, loc = event?.location;
    if (!player || !loc || loc.x !== 2569 || loc.y !== 3295 || currentChapter(player) > 2 || currentChapter(player) < 1) return false;
    event.handled = true;
    if (!wearingDisguise(player)) {
      player.sendMessage("Only Knights of Ardougne are allowed in the prison.");
      return true;
    }
    const firstEntry = (Number(player.getAttribute(ELENA_ESCAPE_PROGRESS)) || 0) < 20;
    player.setAttribute(ELENA_ESCAPE_PROGRESS, Math.max(20, Number(player.getAttribute(ELENA_ESCAPE_PROGRESS)) || 0));
    setChapter(player, 2);
    api.emitCustomEvent("ladders:climbDown", { player, destination: new Location(2565, 9709, 0) });
    if (firstEntry) startTranscript(api, player, NpcIdentifiers.KNIGHT_OF_ARDOUGNE_3, PAGE, "freeing-elena-upon-entering-the-prison");
    return true;
  }
  function nativeEarlyProgress(value, player) {
    if (value === 10) return 2;
    if (value === 20) return player?.getAttribute(DISGUISE_BRIEFED) === true ? Math.max(10, Number(player.getAttribute(TABARD_PROGRESS)) || 0) : 4;
    if (value === 30) {
      const progress = Number(player?.getAttribute(ELENA_ESCAPE_PROGRESS)) || 18;
      // Existing saves may have taken the clear liquid before its menu updated the native stage.
      return progress === 22 && player?.getInventory?.()?.getAmount?.(ItemIdentifiers.CLEAR_LIQUID) > 0 ? 24 : progress;
    }
    if (value === 40) return player?.getAttribute(RESISTANCE_BRIEFING) === true ? 32 : 28;
    if (value === 50) return player && resistanceSupport(player) >= RESISTANCE_NEEDED ? 42 : 40;
    if (value === 60) return Number(player?.getAttribute(WEST_BATTLE_KILLS)) >= 10 ? 45 : 44;
    if (value === 70) return player?.getAttribute(BATTLE_AREA)?.battle === "east" ? 48 : 46;
    if (value === 80) return [50,52,54][Number(player?.getAttribute(KING_SCENE_PROGRESS)) || 0];
    if (value === 90) return [56,58,60][Math.min(2,Number(player?.getAttribute(FIRST_MEETING_PROGRESS)) || 0)];
    if (value === 100) return 62;
    if (value === 120) return preparationProgress(player);
    if (value === 130) {
      if (!hasForgottenMemory(player)) {
        const location = player?.getLocation?.();
        const inside = inLibrary(player) || location && location.getX() >= 2548 && location.getX() <= 2690 &&
          location.getY() >= 6078 && location.getY() <= 6220 && location.getZ() <= 2;
        return inside ? 92 : 90;
      }
      const index = currentLibrarySeal(player);
      if (index < 0) return 110;
      return 94 + index * 2 + (library.isLit(player, index) ? 1 : 0);
    }
    if (value === 110) return Number(player?.getAttribute(FALLS_PILLARS))===63 ? 70 : player?.getAttribute(FALLS_INTRODUCTION) === true ? 68 : player?.getAttribute(FALLS_DEPARTURE) === true ? 66 : 64;
    if (value === 140) return 110;
    if (value === 150) {
      const recruited = Number(player?.getAttribute(RECRUITED_ELDERS)) || 0;
      if (player?.getInventory?.()?.getAmount?.(ItemIdentifiers.ORB_OF_LIGHT_5) > 0 &&
        player?.getAttribute(YSGAWYN_TRACK_STEP) == null) return 130;
      if (player?.getAttribute(YSGAWYN_TRACK_STEP) != null) {
        const step = Number(player.getAttribute(YSGAWYN_TRACK_STEP)) || 0;
        if (step >= YSGAWYN_TRACKS.length + 1) return 140;
        return step > 0 ? 138 : step === 0 ? 136 : 134;
      }
      if ((recruited & 3) === 3) return 120;
      if (recruited & 2) return 116;
      if (recruited & 1) return 118;
      return 112;
    }
    if (value === 160) {
      const children = player?.getAttribute(LLETYA_CHILDREN) ?? {};
      if (player?.getAttribute(LLETYA_ARIANWYN_CONFRONTED) === true) return 152;
      if (player?.getAttribute(LLETYA_TRAITOR_REVEALED) === true) return 150;
      if (children.eoin && children.iona) return 146;
      if (children.eoin) return 144;
      return 142;
    }
    if (value === 170) return (Number(player?.getAttribute(RECRUITED_ELDERS)) & 12) === 12 ? 164 : 160;
    if (value === 180) {
      if (player?.getAttribute(CAMP_EXPLOSIVES) != null || Number(player?.getAttribute(CAMP_HOLES)) > 0) return 167;
      return player?.getAttribute(CAMP_BAXTORIAN_BRIEFED) === true ? 166 : 164;
    }
    if (value === 190) {
      const late = Number(player?.getAttribute(LATE_CHAPTER)) || 0;
      if (late === 19) return player?.getAttribute(FRAGMENT_DEFEATED) === true ? 188 : 186;
      if (late >= 20) return player?.getAttribute(WAR_END_ARIANWYN_DONE) === true ? 192 : 190;
      if (player?.getAttribute(CAMP_DEFENSE_COMPLETE) === true) return 184;
      if ((Number(player?.getAttribute(CAMP_DEFENSE)) || 0) > 0) return 182;
      return campMeetingHeard(player) ? 170 : 168;
    }
    return value;
  }
  const ELENA_HAND_OVER = "freeing-elena-returning-to-elena";
  const CHATQUIZ1 = 554, CHATHAP1 = 567, CHATHAP2 = 568, CHATNEU1 = 588, CHATANG1 = 614; // chathead animations
  /** The heads of the hand-over talk (rsprox 236/911323, ticks 1587-1599). Her other answers aren't recorded and keep the default. */
  const HAND_OVER_HEADS = {
    "What do you want?": CHATANG1,
    "It's okay Elena, it's me again.": CHATNEU1,
    "Ah [player name], thank goodness. How's it going?": CHATQUIZ1,
    "Is this what you needed?": CHATQUIZ1,
    "Yes that's it! Hand it over please.": CHATHAP1,
    "Here you go.": CHATHAP1,
    "Right, probably best you're not here when I escape. You should head back to my father.": CHATHAP2,
    "Will do. Good luck Elena. I'll see you soon.": CHATHAP1,
  };
  /** Elena's hand-over menu, titled as live (rsprox 236/911323, tick 1594). */
  function elenaHandOverSteps(steps) {
    return steps.map((step) => step.id !== "Ne_wSN" ? step : { ...step,
      steps: step.steps.map((inner) => inner.type === "choice" ? { ...inner, prompt: "Give Elena the chemical?" } : inner) });
  }
  function elenaEscapeReminder(steps) {
    const correctChemical = steps.find(step => step.id === "Ne_wSN");
    const handover = correctChemical.steps.find(step => step.type === "choice").options.find(option => option.text === "Yes.");
    return handover.steps.slice(-2);
  }
  function finishElenaPrisonLine(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 2 || ![PRISON_ELENA_BASE, NpcIdentifiers.ELENA_2, NpcIdentifiers.ELENA_4].includes(event.npcId)) return;
    if (event.playing?.variant === ELENA_HAND_OVER) {
      event.expression = HAND_OVER_HEADS[event.step.player ?? event.step.text] ?? event.expression;
    }
    // She asks for the acid (rsprox 236/911323 tick 1407).
    if (event.text?.startsWith("Thankfully it's pretty much essential") && Number(player.getAttribute(ELENA_ESCAPE_PROGRESS)) === 20) {
      event.before = () => {
        player.setAttribute(ELENA_ESCAPE_PROGRESS, 22);
        player.getPacketSender().sendVarbit(9016, nativeEarlyProgress(quest.getStage(player), player));
      };
    }
  }

  function claimCastleThroneStairs(event) {
    const tile = event?.object?.getLocation?.();
    const x = tile?.getX?.();
    const y = tile?.getY?.();
    const z = event?.player?.getLocation?.()?.getZ?.();
    if (event.objectId === PRISON_ENTRY && x === 2569 && y === 3295 && z === 0) {
      if (enterPrison({ ...event, location: { x, y, z } })) event.handled = true;
      return;
    }
    if (event.objectId === PRISON_EXIT && x === 2564 && y === 9710 && z === 0) {
      api.emitCustomEvent("ladders:climbUp", { player: event.player, destination: new Location(2571, 3293, 0) });
      event.handled = true;
      return;
    }
    // The castle's main staircase (15645/15648 at 2571,3295) is the shared climb-links pair:
    // used from 2571,3298 and landing on 2571,3294 upstairs, as for everyone else.
  }

  function handleItemOnItem(event) {
    if (!event?.player || quest.getStage(event.player) < 20 || quest.isComplete(event.player)) return;
    const pair = [event.usedItemId, event.usedWithItemId];
    if (inversionPotion.useItems(event)) return;
    const isHelm = pair.includes(DISGUISE.RED_DYE) && pair.includes(DISGUISE.STEEL_HELM);
    const isBody = pair.includes(DISGUISE.TABARD) && pair.includes(DISGUISE.STEEL_BODY);
    if (!isHelm && !isBody) return;
    event.handled = true;
    const variant = isHelm
      ? "making-a-knightly-disguise-dying-the-steel-full-helm"
      : "making-a-knightly-disguise-using-tabard-on-steel-platebody";
    startTranscript(api, event.player, 0, PAGE, variant);
  }

  function handleItemOnNpc(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 11 || quest.isComplete(player)) return;
    const npcName = String(event.target?.getName?.() ?? event.target?.getCurrentDefinition?.(player)?.getName?.() ?? "");
    if (!/^Elderly Elf$/i.test(npcName) || ![...hammerIds(api.core), ItemIdentifiers.RUNITE_BAR].includes(event.itemId)) return;
    event.handled = true;
    if(!holdsHammer(api.core,player)||!hasItems(player,[ItemIdentifiers.RUNITE_BAR])){player.sendMessage("You need a hammer and a runite bar to repair the exoskeleton.");return;}
    startTranscript(api, player, event.npcId, PAGE, "preparing-to-enter-prifddinas-finding-lady-trahaearn-repairing-the-exoskeleton");
  }

  function handleCrystalSeedAction(event) {
    const player = event?.player;
    if (!player || event.itemId !== ItemIdentifiers.CRYSTAL_SEED_5 || String(event.option).toLowerCase()!=="rub" || currentChapter(player) !== 11 || quest.isComplete(player)) return;
    if(player.getInventory().getAmount(ItemIdentifiers.CRYSTAL_SEED_5)<1)return;
    event.handled = true;
    // The standard teleport, and no talk on landing: the figure waits to be spoken to (rev 236 capture, 4504-4513).
    const { TeleportHandler, TeleportType } = api.core, valley = new Location(...VALLEY_LANDING);
    if (!TeleportHandler.checkReqs(player, valley)) return;
    TeleportHandler.confirm(player, valley, () => TeleportHandler.teleport(player, valley, TeleportType.NORMAL, false, () => {
      clearPreparationActors(player);
      // Once found, Lord Amlodd is in Lletya and the valley is empty.
      if (!((Number(player.getAttribute(PREPARATION_ELDERS)) || 0) & 1)) player.setAttribute(VALLEY_FIGURE, true);
      ensurePreparationActors(player);
      player.setPositionToFace(new Location(valley.getX(), valley.getY() + 1, 0));
    }), 20, { item: event.itemId });
  }

  function useIorwerthCampTeleport(event) {
    if (!event?.player || !IORWERTH_CAMP_TELEPORT_IDS.has(event.itemId) || String(event.option).toLowerCase() !== "teleport") return;
    event.handled = true;
    // Cache map location confirmed against the Wiki. The old coordinate landed
    // on the Cave object's blocked footprint and trapped the player.
    const destination = new Location(2194, 3258, 0);
    if (!api.core.TeleportHandler.checkReqs(event.player, destination)) return;
    api.core.TeleportHandler.confirm(event.player, destination, () => {
      event.player.getInventory().deleteNumber(event.itemId, 1);
      api.core.TeleportHandler.teleport(event.player, destination, api.core.TeleportType.NORMAL, false);
    }, 20, { item: event.itemId });
  }

  function placeFallsPillarItem(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 10 || quest.isComplete(player)) return false;
    const index = PILLAR_ITEMS.findIndex(([id,,alternatives]) => id === event.itemId || alternatives.filter(Number.isInteger).includes(event.itemId));
    if (index < 0) return false;
    const location = event.location ?? event.object?.getLocation?.();
    const x = location?.x ?? location?.getX?.();
    const y = location?.y ?? location?.getY?.();
    const z = location?.z ?? location?.getZ?.();
    const pillarIndex = FALLS_PILLAR_LOCATIONS.findIndex(([px, py, pz]) => px === x && py === y && pz === z);
    if (pillarIndex < 0) return false;
    const inventory = player.getInventory();
    if (inventory.getAmount(event.itemId) < 1) return false;
    event.handled=true;
    if (player.getAttribute(FALLS_BOOK_READ)!==true) {
      player.sendMessage("Read Ode to eternity before placing the offerings.");return true;
    }
    const order = String(player.getAttribute(FALLS_ORDER) ?? "").split(",").map(Number);
    if (order.length !== PILLAR_ITEMS.length || order.some((value) => !Number.isInteger(value))) {
      player.sendMessage("The riddle in Ode to Eternity is incomplete. Speak to Arianwyn for another copy.");
      return true;
    }
    const bit = 1 << pillarIndex;
    const placed = Number(player.getAttribute(FALLS_PILLARS)) || 0;
    if (placed & bit) {
      player.sendMessage("You have already placed that item on a pillar.");
      return true;
    }
    if (order[pillarIndex] !== index) {
      inventory.deleteNumber(event.itemId, 1);
      player.setAttribute(FALLS_PILLARS,0);randomizeFallsOrder(player);
      player.sendMessage("The pillar rejects the offering. Its numbered clues change; inspect the pillars again.");
      return true;
    }
    inventory.deleteNumber(event.itemId, 1);
    player.setAttribute(FALLS_PILLARS, placed | bit);
    player.sendMessage(`The ${PILLAR_ITEMS[index][1]} disappears into the numbered pillar.`);
    if ((placed | bit) === (1 << PILLAR_ITEMS.length) - 1) {
      player.getPacketSender().sendVarbit(9016,70);
      ensureFallsActors(player);
      player.sendMessage("The stone statue becomes Baxtorian. Speak to him beside the plinth.");
    }
    return true;
  }

  function searchFallsPillar(event) {
    const player = event?.player;
    if (!player || currentChapter(player) !== 10 || quest.isComplete(player)) return false;
    const location = event.location ?? event.object?.getLocation?.();
    const index = FALLS_PILLAR_LOCATIONS.findIndex(([x, y, z]) =>
      x === (location?.x ?? location?.getX?.()) && y === (location?.y ?? location?.getY?.()) && z === (location?.z ?? location?.getZ?.()));
    if (index < 0) return false;
    event.handled = true;
    const order = String(player.getAttribute(FALLS_ORDER) ?? "").split(",").map(Number);
    if (order.length !== PILLAR_ITEMS.length) {
      player.sendMessage("The markings are too faint to read without Ode to Eternity.");
      return true;
    }
    const clueIndices=[0,5,1,3,2,4];
    const clues=["I am the","I am not opposite the","I am next to the","I am not next to the","I am opposite the","I am not the"];
    player.sendMessage(`${clues[index]} ${["1st","2nd","3rd","4th","5th","6th"][order[clueIndices[index]]]}.`);
    return true;
  }

  function claimFallsPillarLocation(event) {
    const location = event?.location;
    if (FALLS_PILLAR_LOCATIONS.some(([x, y, z]) =>
      x === location?.x && y === location?.y && z === location?.z)) event.claimed = true;
  }

  function syncResistanceProgress(player) {
    const burned = new Set(String(player.getAttribute(INCITEMENTS) ?? "").split(","));
    for (const [key, varbit] of Object.entries(RESISTANCE_VARBITS)) {
      player.getPacketSender().sendVarbit(varbit, burned.has(key) ? 1 : 0);
    }
  }
  function syncResistanceLogin({ player }) {
    if (quest.isStarted(player)) syncResistanceProgress(player);
  }
  function lightWestArdougneSacks(event) {
    const player = event?.player;
    const loc = event?.location;
    if (!player || !loc || currentChapter(player) !== 4 || quest.isComplete(player)) return false;
    if (loc.x >= 2628 && loc.x <= 2637 && loc.y >= 3384 && loc.y <= 3388) return lightEastFarmSacks(event);
    const variant = loc.x >= 2524 && loc.x <= 2526 && loc.y >= 3285 && loc.y <= 3288
      ? "causing-an-insurrection-west-ardougne-setting-the-grain-sacks-inside-the-church-on-fire"
      : loc.x >= 2467 && loc.x <= 2469 && loc.y >= 3287 && loc.y <= 3289
        ? "causing-an-insurrection-west-ardougne-setting-the-grain-sacks-outside-the-general-store-on-fire"
        : loc.x >= 2517 && loc.x <= 2521 && loc.y >= 3312 && loc.y <= 3316
          ? "causing-an-insurrection-west-ardougne-setting-the-grain-sacks-in-the-central-civic-office-on-fire"
          : null;
    if (!variant) return false;
    event.handled = true;
    if (!wearingMourner(player)) {
      player.sendMessage("You should wear your mourner disguise before setting the sacks on fire.");
      return true;
    }
    return startTranscript(api, player, 0, PAGE, variant);
  }

  function lightEastFarmSacks(event) {
    const player = event?.player;
    const { x, y } = event?.location ?? {};
    if (!player || currentChapter(player) !== 4 || x < 2628 || x > 2637 || y < 3384 || y > 3388) return false;
    event.handled = true;
    if (!wearingDisguise(player)) {
      player.sendMessage("You should wear your Knight of Ardougne disguise before setting the sacks on fire.");
      return true;
    }
    addResistanceSupport(player, 4, "fire:east-farm");
    player.sendMessage("You set the grain sacks on fire, upsetting the farmers.");
    return true;
  }

  function lightEastDockBarrels(event) {
    const player = event?.player;
    const { x, y } = event?.location ?? {};
    if (!player || currentChapter(player) !== 4 || x < 2600 || x > 2700 || y < 3200 || y > 3400) return false;
    event.handled = true;
    if (!wearingDisguise(player)) {
      player.sendMessage("You should wear your Knight of Ardougne disguise before setting the fish barrels on fire.");
      return true;
    }
    addResistanceSupport(player, 4, "fire:east-docks");
    player.sendMessage("You set the fish barrels on fire, upsetting the dock workers.");
    return true;
  }
  function buildJournal(player) {
    if (quest.isComplete(player)) return ["Prifddinas has been restored.", "The war against the Iorwerth Clan is over."];
    if (!quest.isStarted(player)) return ["I can start this quest by talking to <col=800000>Edmond</col> at his home in <col=800000>East Ardougne</col>, north of the <col=800000>Flying Horse Inn</col>."];
    const chapter = currentChapter(player);
    const names = [
      "Free Elena from the Ardougne prison.", "Disguise yourself as a Knight of Ardougne.",
      "Free Elena from the Ardougne prison.", "Meet the Ardougne resistance.",
      "Turn the people against King Lathas.", "Help the resistance overthrow the king.",
      "Fight the battle for East and West Ardougne.", "Confront Lord Iorwerth.",
      "Retreat to Lletya.", "Attend the first meeting.", "Visit Baxtorian Falls.",
      "Prepare to enter Prifddinas.", "Explore the Grand Library.",
      "Report back after the revelations.", "Recover the orb.",
      "Defend Lletya from the Iorwerth Clan.", "Help reunite the elven clans.",
      "Prepare at the dwarf camp.", "Seal the Underground Pass.",
      "Defeat the Fragment of Seren.", "Help rebuild Prifddinas.",
    ];
    const objective = names[Math.max(0, chapter)] ?? names[0];
    return chapter === 4 ? [`${objective} (${resistanceSupport(player)}/80 recruited)`] : [objective];
  }

  const ACTION_CHAPTER = {
    "jtPiC1": 2, "LeWWCS": 3,
    "Rc0W1H": 7,
    "x04RMY": 11, "D1wXY6": 11, "EMxiFg": 11,
    "ycGZ1J": 12, "koxQh3": 13, "FoLVmk": 14,
    "XhOxpi": 15, "SCHkko": 19, "FK0kOz": 19,
  };
  quest = registerQuest(api, {
    key: "song_of_the_elves",
    name: PAGE,
    varpId: 2305,
    varbitId: 9016,
    varbitValue: nativeEarlyProgress,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 4,
    otherRewards: [
      "40,000 XP in Agility, Construction, Farming, Herblore, Hunter, Mining, Smithing and Woodcutting",
      "Access to Prifddinas",
      "Ability to change your respawn point to Prifddinas",
    ],
    buildJournal,
    onReward(player) {
      for (const [skill] of REWARD_SKILLS) player.getSkillManager().addExperience(skill, 40000, true);
    },
  });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcInteraction("Jethick", { "Talk-to": talkJethick });
  api.onNpcDialogueCondition(fallsInventoryCondition);
  api.onNpcDialogueCondition(preparationCondition);
  // Before the quest's own login hooks, so they run after the scouts' reminder.
  retrieval = require("./Retrieval.SongOfTheElves")(api, { battle: retrievedBattle, back: returnToBattle });
  api.onPlayerLogin(syncPreparationLogin);
  library.register(); // before the library's own login, which shows what it moved over from an old save
  api.onPlayerLogin(syncLibraryLogin);
  api.onPlayerLogin(syncYsgawynReturnMeeting);
  api.onItemOnObject(useTrahaearnCrevice, {noted:false});
  api.onObjectInteraction("Blocked Crevice", {Inspect:useTrahaearnCrevice,Mine:useTrahaearnCrevice});
  api.onObjectInteraction("Crevice", {Enter:useTrahaearnCrevice});
  api.onNpcInteraction("Elderly Elf", {Investigate:inspectTrahaearn,"Fix-exoskeleton":fixTrahaearn});
  api.onCustomEvent("npc-dialogue:line", finishCampMeetingLine);
  api.onCustomEvent("npc-dialogue:line", finishEssylltChallengeLine);
  api.onCustomEvent("npc-dialogue:line", finishPreparationLine);
  api.onCustomEvent("npc-dialogue:line", followStoryLine);
  api.onItemOnObject("Cadantine seed", "Farming patch", herbPatch.useSeed, {noted:false});
  api.onCustomEvent("npc-dialogue:line", herbPatch.setHead);
  api.onCustomEvent("interface:closed", herbPatch.chatClosed);
  api.persistAttribute(PREPARATION_PROGRESS);
  api.persistAttribute(PREPARATION_ELDERS);
  api.persistAttribute(TRAHAEARN_CREVICE);
  api.persistAttribute(TRAHAEARN_REPAIRED);
  api.onObjectRoute(routeTrahaearnCrevice);
  api.onPlayerLogin(syncResistanceLogin);
  api.onPlayerLogin(resumeEarlyStory);
  api.onPlayerLogin(cleanupTransferredOrb);
  api.onPlayerLogin(restoreLegacyMeilyrClue);
  api.onPlayerLogin(({ player }) => {
    syncCrwysTree(player);
    sendIthellMeilyrVarbits(player);
    if (currentChapter(player) === 19 && player.getAttribute(FRAGMENT_DEFEATED) === true &&
      !player.getDialogueManager?.()?.isActive?.()) {
      startTranscript(api, player, NpcIdentifiers.LORD_IORWERTH, PAGE, "the-fragment-of-seren-the-fragment-defeated");
    } else if (currentChapter(player) === 20 && player.getAttribute(FRAGMENT_DEFEATED) === true &&
      !quest.isComplete(player)) {
      ensureWarEndActors(player);
      if (player.getAttribute(WAR_END_ARIANWYN_DONE) !== true && !player.getDialogueManager?.()?.isActive?.()) {
        player.moveTo(new Location(2241, 3266, 0));
        startTranscript(api, player, NpcIdentifiers.ARIANWYN_6, PAGE, "the-war-s-end-arianwyn-atones");
      }
    }
  });
  api.onPlayerLogout(onPlayerLogout);
  api.onCustomEvent("memoriam-device:challenge", startRematch);
  api.onNpcDialogueCondition((event) => {
    if (!event?.player) return null;
    const elenaResponse = elenaPreMeetingCondition(event);
    if (elenaResponse !== null) return elenaResponse;
    const answer = disguiseCondition(event);
    if (answer !== null) return answer;
    const incitement = recordIncitement(event);
    if (incitement !== null) return incitement;
    // Prose conditions are shared across every transcript. This fallback is only
    // meaningful on Song of the Elves pages; otherwise an unqualified quest
    // prerequisite check can suppress a different quest's dialogue branches.
    if (event.pages?.some((page) => page.page === PAGE)
      && event.text?.startsWith("If the player") && !requirementsMet(event.player)) return false;
    return null;
  });
  api.onCustomEvent("npc-dialogue:hook", onStart);
  api.persistAttribute(DISGUISE_BRIEFED);
  api.persistAttribute(ELENA_ESCAPE_PROGRESS);
  api.onCustomEvent("npc-dialogue:line", finishElenaPrisonLine);
  api.onCustomEvent("npc-dialogue:line", finishResistanceBriefing);
  api.onCustomEvent("npc-dialogue:line", finishArdougneBattleBriefing);
  api.onCustomEvent("npc-dialogue:line", finishHeadquartersWarning);
  api.onCustomEvent("npc-dialogue:line", finishDisguiseBriefing);
  api.onCustomEvent("npc-dialogue:line", askForTabardMaterials);
  api.onCustomEvent("npc-dialogue:line", finishWarEndArianwynLine);
  api.onCustomEvent("npc-dialogue:line", startOrbCaveAmbush);
  api.onCustomEvent("npc-dialogue:line", fillOrbCavePlayerName);
  api.onCustomEvent("npc-dialogue:line", finishEarlyStoryLine);
  api.onCustomEvent("npc-dialogue:line", handleLletyaConfrontationLine);
  api.onCustomEvent("world:object-examine", handleIthellSymbolExamine);
  api.onCustomEvent("quest-song-of-the-elves:claim-arianwyn", claimArianwynAfterLibrary);
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("player:emote", handleMeilyrSpin);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject("Explosive potion", "Hole", placeCampExplosive, { noted: false });
  api.onItemAction("Ode to eternity", { Read: readFallsOde });
  api.onItemAction("Spade", { Dig: handleMeilyrDig });
  api.onItemAction("Clue scroll", { Read: readMeilyrClue });
  api.onItemAction((event) => {
    handleCrystalSeedAction(event);
    useIorwerthCampTeleport(event);
  });
  api.onObjectInteraction(handleLibraryObject);
  api.onObjectInteraction("Portal", { Use: useLibraryExit });
  api.onObjectInteraction("Pack", { Search: searchLibraryPack });
  api.onObjectInteraction("Tree", { Pass: leaveBurningLletya });
  api.onObjectInteraction("Hole", { Fill: placeCampExplosive });
  api.onObjectInteraction(inspectYsgawynTrack);
  api.onObjectInteraction(touchIthellSymbol);
  api.onObjectInteraction(buildIthellStatue);
  api.onObjectInteraction("Table", { Search: searchLletyaChild });
  api.onObjectInteraction("Cooking Pots", { Search: searchLletyaChild });
  api.onObjectInteraction(enterOrbSupplyCave);
  api.onObjectInteraction(searchOrbChest);
  api.onObjectInteraction("Floating Book", { Climb: crossLibraryFloatingBooks });
  api.onObjectInteraction("Cave", { Ascend: enterTemplePassage });
  api.persistAttribute(CHEMICAL_CHOICE);
  api.persistAttribute(REVELATIONS_MEETING_STARTED);
  api.persistAttribute(CRWYS_CLUE_HEARD);
  api.persistAttribute(HEFIN_CLUE_HEARD);
  api.persistAttribute(HEFIN_REVEALED, false);
  api.persistAttribute(AMLODD_REVEALED, false);
  api.persistAttribute(CAMP_MEETING_HEARD, false);
  api.persistAttribute(YSGAWYN_TRACK_STEP);
  api.persistAttribute(YSGAWYN_RETURN_MEETING);
  api.persistAttribute(ELENA_PRE_MEETING_RESPONSE);
  api.persistAttribute(FALLS_PILLARS);
  // Paid but not yet given: a logout between the two keeps the tabard owed.
  api.persistAttribute(TABARD_PAID);
  api.persistAttribute(TABARD_PROGRESS);
  api.persistAttribute(FALLS_ORDER);
  api.persistAttribute(INCITEMENTS);
  api.persistAttribute(RESISTANCE_MEMBERS);
  api.persistAttribute(RESISTANCE_BRIEFING);
  api.persistAttribute(WEST_BATTLE_KILLS);
  api.persistAttribute(HEADQUARTERS_WARNING_HEARD);
  api.persistAttribute(EAST_BATTLE_KILLS);
  api.persistAttribute(KING_SCENE_PROGRESS);
  api.persistAttribute(FIRST_MEETING_PROGRESS);
  api.persistAttribute(FALLS_INTRODUCTION);
  api.persistAttribute(FALLS_DEPARTURE);
  api.persistAttribute(FALLS_BOOK_READ);
  api.onObjectInteraction("Pillar", { Inspect: searchFallsPillar });
  api.onObjectInteraction("Crate", { Search: searchFallsKey });
  api.onCustomEvent("door:toggle", guardFallsDoors);
  api.onObjectInteraction("Log raft", { Board: boardFallsRaft });
  api.onObjectRoute(routeFallsRope);
  api.onObjectRoute(routeFallsDoors);
  api.onItemOnObject("Rope", "Rock", useFallsRope, {noted:false});
  api.onItemOnObject("Rope", "Dead Tree", useFallsRope, {noted:false});
  api.persistAttribute(LATE_CHAPTER);
  api.persistAttribute(WAR_END_ARIANWYN_DONE);
  api.persistAttribute(VALLEY_FIGURE);
  api.persistAttribute(LIBRARY_SEALS);
  api.persistAttribute(RECRUITED_ELDERS);
  api.persistAttribute(MEILYR_CLUE);
  api.persistAttribute(MEILYR_CLUE_ITEMS_MIGRATED);
  api.persistAttribute(ITHELL_SYMBOLS);
  api.persistAttribute(ITHELL_STATUE);
  api.persistAttribute(ITHELL_CLUE_STAGE);
  api.persistAttribute(ITHELL_RECRUITED);
  api.persistAttribute(CAMP_HOLES);
  api.persistAttribute(CAMP_EXPLOSIVES);
  api.persistAttribute(CAMP_BAXTORIAN_BRIEFED);
  api.persistAttribute(CAMP_DEFENSE);
  api.persistAttribute(CAMP_DEFENSE_COMPLETE);
  api.persistAttribute(CAMP_BATTLE);
  api.persistAttribute(CAMP_ARRIVAL_STARTED);
  api.persistAttribute(TEMPLE_CUTSCENE_STARTED);
  api.persistAttribute(FRAGMENT_DEFEATED);
  api.persistAttribute(FRAGMENT_FOUGHT);
  api.persistAttribute(LLETYA_CHILDREN);
  api.persistAttribute(LLETYA_TRAITOR_REVEALED);
  api.persistAttribute(LLETYA_ARIANWYN_CONFRONTED);
  api.onItemOnObject(placeFallsPillarItem, { noted: false });
  api.onItemOnObject("Tinderbox", "Sacks", lightWestArdougneSacks, { noted: false });
  api.onItemOnObject("Tinderbox", "Grain sacks", lightWestArdougneSacks, { noted: false });
  api.onItemOnObject("Tinderbox", "Barrel of fish", lightEastDockBarrels, { noted: false });
  api.onObjectInteraction("Pillar of Light", { Search: searchFallsPillar });
  api.onObjectInteraction("Cabinet", { Search: searchElenaCabinet });
  api.onObjectInteraction("Bed", { Search: searchRehnisonBed });
  api.onObjectInteraction("Trapdoor", { Open: enterResistanceBasement, "Climb-down": enterResistanceBasement });
  api.onObjectInteraction("Trapdoor", { Open: enterArdougneBattleBasement, "Climb-down": enterArdougneBattleBasement });
  api.onCustomEvent("ladders:climb", enterArdougneBattleBasement);
  api.onObjectInteraction("Staircase", { "Climb-down": enterPrison });
  api.onWalkRoute(routeToLadyHefin);
  api.onObjectRoute(routeYsgawynLeafTrap);
  api.onCustomEvent("ladders:climb", claimCastleThroneStairs);
  api.onCustomEvent("song-of-the-elves:claims-light-pillar", claimFallsPillarLocation);
  api.registerArea(new LletyaStoryArea([
    new Boundary(2320, 2390, 3150, 3210, 0), new Boundary(2320, 2390, 3150, 3210, 1),
  ]));
  api.registerArea(new BurningLletyaArea([0, 1].map((z) =>
    new Boundary(BURNING_LLETYA.west, BURNING_LLETYA.east, BURNING_LLETYA.south, BURNING_LLETYA.north, z))));
  api.registerArea(new FallsStoryArea([new Boundary(2598,2609,9904,9918,0)]));
  api.registerArea(new PreparationStoryArea([new Boundary(2330,2338,9570,9580,0)]));
  api.registerArea(new MeilyrPassArea([new Boundary(2298, 2320, 3202, 3222, 0)]));
  api.registerArea(new YsgawynClearingArea([new Boundary(2248, 2268, 3159, 3180, 0)]));
  api.registerArea(new HefinStoryArea([new Boundary(2270, 2308, 3087, 3117, 0)]));
  api.registerArea(new DwarvenCampAccessArea([new Boundary(2424, 2472, 6078, 6142, 0)]));
  api.registerArea(new FragmentThresholdArea([new Boundary(3282, 3307, 5906, 5930, 1)]));
  api.onNpcInteraction("Alrena", { "Talk-to": onTalk });
  api.onNpcInteraction("Memory of Seren", { "Talk-to": talkToLibraryMemory });
  api.onPlayerProcess(processYsgawynTrail);
  api.onNpcInteraction("Edmond", { "Talk-to": onTalk });
  api.onNpcInteraction("Elena", { "Talk-to": onTalk });
  api.onNpcInteraction("Knight of Ardougne", { "Talk-to": onTalk });
  for (const name of ["Eluned", "King Lathas", "King Thoros", "Councillor Halgrive", "Arianwyn", "Baxtorian", "Ysgawyn", "Mawrth", "Lord Ieuan Amlodd", "Lord Iorwerth", "General Hining", "Essyllt", "Lord Piquan Crwys", "Lady Carys Hefin", "Elf Hermit"]) {
    api.onNpcInteraction(name, { "Talk-to": onTalk });
  }
  api.onNpcInteraction(onCrwysTreeInteraction);
  api.onNpcsInteraction([...Object.keys(CITIZEN_SUPPORT), "Baker"], { "Talk-to": onTalk });
  api.onAnyNpcInteraction({ "Talk-to": onTalk });
  api.onBeforeNpcInteraction(talkToUnindexedIestin);
  api.onNpcDeath(handleBattleDeath);
  api.onPlayerDeath(handleQuestPlayerDeath);
  api.onShouldDropItemsOnDeath(keepRematchItems);
  api.onCustomEvent("player:death-bones", noRematchBones);
  api.onCustomEvent("ring-of-life:can-escape", limitRingOfLife);
  api.onCombatHitRoll(forceFragmentSpecialHit);
  api.onNpcHitModify(handleFragmentHit);
};
