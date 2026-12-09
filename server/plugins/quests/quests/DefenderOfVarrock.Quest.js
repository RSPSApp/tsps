/**
 * Defender of Varrock (members).
 *
 * The words come from the "Defender of Varrock" transcript page; this plugin
 * supplies the Elias White variant selector, the start (the transcript's own
 * offer choice, since it has no hook step), the prose-condition answers for the
 * tracking trail and the red-mist gates, the descendant roll and its candidate
 * conversations, the cutscenes and the moves between them.
 *
 * Source: the user's revision 243 RSProx recording of a full run (DefenderOfVarrock.bin),
 * the OSRS Wiki (Defender of Varrock, its Quick guide and Transcript:Defender of Varrock)
 * and RuneLite Quest Helper for the route; ids from the cache gameval dump.
 *
 * Stage (varbit 9655 "dov", varp 4093 bits 0-8), where the recording sets each value:
 * 2 "Yes.", 4 Elias follows, 6/8/10 after the first, fourth and sixth clue (the clues
 * also live in varbits 9659-9664), 12 the trapdoor is clicked, 14 the base is entered,
 * 16 Elias's "Then let's look around and find out!", 18 the end of the first balcony's
 * cutscene (the trail varbits clear and Elias leaves), 20 the first gate absorbs the
 * mist, 22/24 Arrav's scene and its end, 26 the second gate, 28 the end of the second
 * balcony's cutscene, 30 "You head upstairs with Elias." (a fade to 3203,3495,2), 32 the
 * player's "Not quite..." in Rovin's briefing, 34 Ramarno's "Head to the mines...",
 * 36 the end of the Dream Theatre, 38 the first arrival in the invaded palace, 40 Rovin
 * hands over the shield, 42 "That's perfect! Thanks, Reldo.", 44 the list of elders,
 * 46 the census, 48 the rolled candidate's Fitzharmon line, 50 the shield passed to
 * Dimintheis, 52 the army's end, 54 "Elias departs.", 56 complete.
 *
 * Elias is the cache's multi-NPCs on varbit 9658 (see ELIAS_FOLLOWER); the follower
 * (12754, varp 447) is the player's own spawn and stops on "I need to do something
 * else." or when the trail is left. The invaded palace is a second copy of central
 * Varrock in the map (Invasion.DefenderOfVarrock.js), its people spawned in
 * data/definitions/npc-spawns.json; the journal is the recording's text
 * (Journal.DefenderOfVarrock.js).
 *
 * Gaps / approximations:
 * - cutscenes run on the real map with owner-only actors at the recording's tiles, not in
 *   instances; the zombie formations seen in the base views are the base's own zombies;
 * - the red mist is captured object 50690, spawned where an armoured zombie dies; using an
 *   empty bottle on it consumes the object and fills the bottle. The captured base bottle
 *   spawns are normal reusable ground pickups. Both gates return the three empty bottles;
 * - the monk of Zamorak's overhead chatter (a random "upon arrival" line) is not shouted;
 * - Curse of Arrav replaces the trapdoor multiloc 50689 with a permanently open 50141 and
 *   owns its clicks, so a Defender of Varrock descent can be its teleport: handleBaseEnter
 *   (a base-zone hook) then runs the stage transition;
 * - the post-quest Elias lives in Curse of Arrav, so varbit 9658 is 5 after completion;
 * - the Dimintheis branches that depend on Family Pest read that quest's own state;
 * - prerequisites are enforced: 55 Smithing, 52 Hunter, Shield of Arrav (either gang),
 *   Temple of Ikov, Below Ice Mountain, Family Crest, Garden of Tranquillity, What Lies
 *   Below, Romeo & Juliet and Demon Slayer. Members gating is the quest list's job.
 */
module.exports = function registerDefenderOfVarrockQuest(api) {
  const {
    GameObject,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectDefinition,
    ObjectIdentifiers,
    ObjectManager,
    RegionManager,
    Skill,
  } = api.core;
  const { loadTranscripts, registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { setCutsceneInterface } = require("../QuestScenes");
  const invasion = require("./Invasion.DefenderOfVarrock");
  const journal = require("./Journal.DefenderOfVarrock");

  const PAGE = "Defender of Varrock";

  // ==========================================================================
  // Varp / varbits / stages
  // ==========================================================================

  const VARP_DOV = 4093; // "dov_primary"
  const VARBIT_DOV = 9655; // "dov", stage bits 0-8

  const VARBIT_ELIAS_VIS = 9658; // "elias_white_vis" placeholder transform
  const VARBIT_TRAIL = [9659, 9660, 9661, 9662, 9663, 9664]; // dov_hunting_trail_1-6
  const VARBIT_READ_CENSUS = 9668; // "dov_read_census"
  const VARBIT_CENSUS_PAGE = 9667; // "dov_censuspage", bits 19-21
  const CENSUS_INTERFACE = 245; // Cache group 245: Citizen's Name / Profession
  const CENSUS_NEXT_PAGE_BUTTON = (CENSUS_INTERFACE << 16) | 9; // "Next page"
  const CENSUS_PREVIOUS_PAGE_BUTTON = (CENSUS_INTERFACE << 16) | 8; // "Previous page"
  const CENSUS_PAGES = 5;
  const CENSUS_PAGE_ATTRIBUTE = "quest.defender_of_varrock.census-page";

  // Every value is where the user's revision 243 recording sets it (see the header).
  const STAGE_STARTED = 2;
  const STAGE_FOLLOWING = 4;
  const STAGE_TRACK_MAX = 12; // the trapdoor is opened
  const STAGE_ENTERED_BASE = 14;
  const STAGE_EXPLORING = 16; // "Then let's look around and find out!"
  const STAGE_FIRST_BOTTLES = 18; // the first balcony's cutscene is over, Elias has left
  const STAGE_GATE_1 = 20; // the first gate absorbed the mist
  const STAGE_ARRAV = 22;
  const STAGE_SECOND_BOTTLES = 24;
  const STAGE_GATE_2 = 26;
  const STAGE_PALACE = 28; // the second balcony's cutscene is over: off to Varrock
  const STAGE_UPSTAIRS = 30; // "You head upstairs with Elias."
  const STAGE_BRIEFED = 32; // Rovin sends the player to Ramarno
  const STAGE_RAMARNO = 34; // Ramarno explains the imbued barronite
  const STAGE_DREAM = 36; // the Dream Theatre has ended
  const STAGE_INVASION = 38; // first arrival in the invaded palace
  const STAGE_SHIELD = 40;
  const STAGE_RELDO = 42; // Reldo points you at the scrolls
  const STAGE_LIST = 44; // the elder list is in hand
  const STAGE_CANDIDATES = 46; // the census is read
  const STAGE_DIMINTHEIS = 48;
  const STAGE_CUTSCENE = 50;
  const STAGE_VICTORY = 52;
  const STAGE_ELIAS_DEPARTS = 54;
  const STAGE_COMPLETE = 56;

  const BITS_ATTRIBUTE = "quest.defender_of_varrock.bits";
  const KEY_ATTRIBUTE = "quest.defender_of_varrock.key";
  const DESCENDANT_ATTRIBUTE = "quest.defender_of_varrock.descendant";
  const SCHEMA_ATTRIBUTE = "defender-of-varrock:schema";
  const FOLLOWING_ATTRIBUTE = "defender-of-varrock:elias-following";
  const SCHEMA_VERSION = 4;

  // The Wiki requires Shield of Arrav completion, regardless of the gang joined.
  const REQUIRED_QUESTS = [
    "temple_of_ikov",
    "below_ice_mountain",
    "family_crest",
    "garden_of_tranquillity",
    "what_lies_below",
    "romeo_and_juliet",
    "demon_slayer",
  ];
  const SHIELD_OF_ARRAV_KEY = "shield_of_arrav";
  const FAMILY_PEST_KEY = "family_pest";

  const BIT_ENTERED_BASE = 1 << 0;
  const BIT_TRAPDOOR_UNLOCKED = 1 << 7;
  const BIT_GATE_1 = 1 << 1;
  const BIT_GATE_2 = 1 << 2;
  const BIT_BALCONY_1 = 1 << 3;
  const BIT_BALCONY_2 = 1 << 4;
  const BIT_BOTTLES_1 = 1 << 5;
  // The shield passed to a candidate, for the journal's checklist (bits 8-13).
  const CANDIDATE_GIVEN_BIT = {
    roald: 1 << 8,
    aeonisig: 1 << 9,
    prysin: 1 << 10,
    horvik: 1 << 11,
    romeo: 1 << 12,
    haig: 1 << 13,
  };

  // ==========================================================================
  // Ids
  // ==========================================================================

  const ELIAS = NpcIdentifiers.ELIAS_WHITE; // 12610, "Elias White" Talk-to
  // 12611 shares the chathead; playing our transcripts on it keeps the shared
  // 12610-scoped Curse of Arrav dialogue handlers out of Defender of Varrock.
  const ELIAS_CHATHEAD = NpcIdentifiers.ELIAS_WHITE_2; // 12611
  // Elias is five world multi-NPCs on varbit 9658 "elias_white_vis" (data/definitions/
  // npc-spawns.json): 6958 at the Jolly Boar Inn (0), 12750 at the base landing (2), 12751 in the
  // palace (3), 12752 upstairs and 12753 in the invaded palace (4). 12754 is his follower (1),
  // spawned for the player as live does. Each resolves to 12610 while it is shown.
  const ELIAS_FOLLOWER = 12754; // dov_elias_white_follower
  const VIS_INN = 0;
  const VIS_FOLLOWING = 1;
  const VIS_BASE = 2;
  const VIS_PALACE = 3;
  const VIS_UPSTAIRS = 4;
  const VIS_GONE = 5;
  const VIS_DEPARTED = 7;
  const VARP_FOLLOWER = 447; // follower_npc = id << 16 | index, -1 for none
  const FOLLOWER_LEASH = 12;
  // Owner-only cutscene actors, at the tiles the recording adds them.
  const SHARATHTEERK_CUTSCENE = 12617; // dov_sharathteerk_cutscene
  const ZEMOUREGAL_DREAM = 12616; // dov_zemouregal_cutscene_3_inactive
  const CHAOS_MONK_CUTSCENE = 12619; // dov_chaosmonk_cutscene
  const ELLAMARIA_CUTSCENE = 12625; // dov_ellamaria_cutscene
  // The invaded palace's own people (spawned in npc-spawns.json at the copy's tiles).
  const DOV_ROVIN = 12627;
  const DOV_RELDO = 12626;
  const DOV_ELLAMARIA = 12624;
  const DOV_FERRNOOK = 12623;
  const DOV_ROALD = 12621;
  const DOV_AEONISIG = 12620;
  const DOV_PRYSIN = 12622;
  const ROVIN = NpcIdentifiers.CAPTAIN_ROVIN; // 5085 (upstairs, 3204,3496,2)
  const RELDO = NpcIdentifiers.RELDO; // 4242 (library, 3209,3495)
  const RAMARNO = NpcIdentifiers.RAMARNO_2; // 10684 (Talk-to + Exchange)
  const RAMARNO_ENTRANCE = NpcIdentifiers.RAMARNO_3; // 10685 (Talk-to)
  const DIMINTHEIS = NpcIdentifiers.DIMINTHEIS; // 4984
  const DIMINTHEIS_CUTSCENE = NpcIdentifiers.DIMINTHEIS_2; // 12629 (chathead)
  const ARRAV_CUTSCENE = NpcIdentifiers.ARRAV; // 12612 (chathead)
  const ZEMOUREGAL_CUTSCENE = NpcIdentifiers.ZEMOUREGAL; // 12614 (chathead)
  const ARMOURED_ZOMBIE = NpcIdentifiers.ARMOURED_ZOMBIE; // 12720 (chathead)

  const ARMOURED_ZOMBIE_IDS = new Set([
    NpcIdentifiers.ARMOURED_ZOMBIE, // 12720
    NpcIdentifiers.ARMOURED_ZOMBIE_2,
    NpcIdentifiers.ARMOURED_ZOMBIE_3,
    NpcIdentifiers.ARMOURED_ZOMBIE_4,
    NpcIdentifiers.ARMOURED_ZOMBIE_5,
    NpcIdentifiers.ARMOURED_ZOMBIE_6,
    NpcIdentifiers.ARMOURED_ZOMBIE_7,
    NpcIdentifiers.ARMOURED_ZOMBIE_8,
    NpcIdentifiers.ARMOURED_ZOMBIE_9,
    NpcIdentifiers.ARMOURED_ZOMBIE_10,
    NpcIdentifiers.ARMOURED_ZOMBIE_11,
    NpcIdentifiers.ARMOURED_ZOMBIE_12,
    NpcIdentifiers.ARMOURED_ZOMBIE_13,
    NpcIdentifiers.ARMOURED_ZOMBIE_14,
    NpcIdentifiers.ARMOURED_ZOMBIE_15, // 12734
  ]);

  const GRUBBY_KEY_ITEM = ItemIdentifiers.GRUBBY_KEY_4; // 28803
  const BOTTLE_ITEM = ItemIdentifiers.BOTTLE; // 28804
  const BOTTLE_OF_MIST_ITEM = ItemIdentifiers.BOTTLE_OF_MIST; // 28805
  const IMBUED_BARRONITE_ITEM = ItemIdentifiers.IMBUED_BARRONITE; // 28806
  const SHIELD_OF_ARRAV_ITEM = ItemIdentifiers.SHIELD_OF_ARRAV; // 28807
  const LIST_OF_ELDERS_ITEM = ItemIdentifiers.LIST_OF_ELDERS; // 28808
  const CHAOS_CORE_ITEM = ItemIdentifiers.CHAOS_CORE; // 25700
  const BARRONITE_DEPOSIT_ITEM = ItemIdentifiers.BARRONITE_DEPOSIT; // 25684

  // Tracking clues are placed as null-named varbit multilocs (50662-50670) that
  // resolve per player to the op/no-op children 50082-50097. No identifiers are
  // generated for the base ids.
  const HUNTING_PLANT_INITIAL = 50662; // "Plant" north of the Jolly Boar Inn
  const HUNTING_SIGN = 50663; // "Wilderness Sign" decoy
  const HUNTING_BOULDER_1 = 50664; // "Rocks"
  const HUNTING_BOULDER_2 = 50665; // "Rocks" decoy
  const HUNTING_TREE_STUMP = 50666; // "Tree stump" decoy
  const HUNTING_BUSH_1 = 50667; // "Bush" by the Silvarea gate
  const HUNTING_BUSH_2 = 50668; // "Bush" further east
  const HUNTING_PLANT_1 = 50669; // "Plant", the one with the grubby key
  const HUNTING_PLANT_2 = 50670; // "Bush" south of the statue
  const HUNTING_BASE_IDS = new Set([
    HUNTING_PLANT_INITIAL,
    HUNTING_SIGN,
    HUNTING_BOULDER_1,
    HUNTING_BOULDER_2,
    HUNTING_TREE_STUMP,
    HUNTING_BUSH_1,
    HUNTING_BUSH_2,
    HUNTING_PLANT_1,
    HUNTING_PLANT_2,
  ]);
  // Shadowed loc ids the client sends for those varbit multilocs. The same
  // planted plant uses 50094/50095 for both the initial plant and the key plant,
  // so the initial tile disambiguates that pair.
  const HUNTING_CHILD_TO_BASE = new Map([
    [50082, HUNTING_SIGN], [50083, HUNTING_SIGN],
    [50084, HUNTING_BOULDER_1], [50085, HUNTING_BOULDER_1],
    [50086, HUNTING_BOULDER_2], [50087, HUNTING_BOULDER_2],
    [50088, HUNTING_TREE_STUMP], [50089, HUNTING_TREE_STUMP],
    [50090, HUNTING_BUSH_1], [50091, HUNTING_BUSH_1],
    [50092, HUNTING_BUSH_2], [50093, HUNTING_BUSH_2],
    [50094, HUNTING_PLANT_1], [50095, HUNTING_PLANT_1],
    [50096, HUNTING_PLANT_2], [50097, HUNTING_PLANT_2],
  ]);
  const HUNTING_CHILD_IDS = new Set(HUNTING_CHILD_TO_BASE.keys());
  const HUNTING_PLANT_INITIAL_TILE = { x: 3280, y: 3516 };
  const HUNTING_DECOY_IDS = new Set([HUNTING_SIGN, HUNTING_BOULDER_2, HUNTING_TREE_STUMP]);
  // The correct order (QuestHelper's walkthrough): plant, rocks, plant, plant (key),
  // bush by the gate, small bush.
  const V_CLUE_PLANT = "organised-zombies-inspecting-the-plant-north-of-the-jolly-boar-inn";
  const V_CLUE_KEY = "organised-zombies-inspecting-the-plant-with-the-grubby-key";
  // The correct order is the recording's (ticks 260-381): the key is in the fourth clue.
  const CLUE_SEQUENCE = [
    HUNTING_PLANT_INITIAL,
    HUNTING_BOULDER_1,
    HUNTING_PLANT_1,
    HUNTING_PLANT_2,
    HUNTING_BUSH_1,
    HUNTING_BUSH_2,
  ];

  const TRAPDOOR_BASE = 50689; // placed multiloc (Curse of Arrav replaces it)
  const TRAPDOOR_OP_IDS = new Set([
    TRAPDOOR_BASE,
    ObjectIdentifiers.TRAPDOOR_99, // 50140
    ObjectIdentifiers.TRAPDOOR_100, // 50141 Open
    ObjectIdentifiers.TRAPDOOR_101, // 50142 Enter
  ]);
  const GATE_OPEN = api.core.CacheDefinitions.getLocId("dov_base_gate_open");
  const GATE_1 = ObjectIdentifiers.GATE_290; // 50149 at 3536,4571
  const GATE_2 = ObjectIdentifiers.GATE_291; // 50150 at 3540,4597
  const BALCONY_1_IDS = new Set([ObjectIdentifiers.BALCONY, ObjectIdentifiers.BALCONY_2]); // 50154/50155
  const BALCONY_2_IDS = new Set([ObjectIdentifiers.BALCONY_5, ObjectIdentifiers.BALCONY_6]); // 50159/50160
  const LADDER_EXIT = ObjectIdentifiers.LADDER_445; // 50143 at 3559,4552
  const CENSUS_OBJECT = ObjectIdentifiers.VARROCK_CENSUS; // 50116, also in the invaded library
  const SCROLLS_OBJECT = ObjectIdentifiers.SCROLLS_5; // 50118, the invaded library (3920,4968)
  const LOCKED_DOOR = 50152; // the base's north-east door (3576,4604)
  const SACRED_FORGE_MULTI = 41411; // bim_ruins_wallkit_sacred_forge_multi
  const SACRED_FORGE_OBJECT = ObjectIdentifiers.SACRED_FORGE; // 41412 Fuel/Check/Empty
  const RED_MIST_OBJECT = 50690; // spawned where an armoured zombie dies (capture 1636)
  const RED_MIST_PARENT_OBJECT = 50146; // the client-visible parent of 50690
  const RED_MIST_OBJECT_IDS = new Set([RED_MIST_OBJECT, RED_MIST_PARENT_OBJECT]);

  const DOV_OBJECT_IDS = new Set([
    ...HUNTING_BASE_IDS,
    ...HUNTING_CHILD_IDS,
    ...TRAPDOOR_OP_IDS,
    GATE_1,
    GATE_2,
    GATE_OPEN,
    ...BALCONY_1_IDS,
    ...BALCONY_2_IDS,
    CENSUS_OBJECT,
    SCROLLS_OBJECT,
    LOCKED_DOOR,
    ...RED_MIST_OBJECT_IDS,
  ]);

  const TRAPDOOR_TILE = { x: 3343, y: 3515 };
  // Capture 1636: gate 1 is crossed east -> west (3539,4571 -> 3535,4571),
  // gate 2 is crossed west -> east (3535,4597 -> 3544,4598). A later return
  // uses the opposite landing; never force one side.
  const GATE_1_TILE = { x: 3536, y: 4571 };
  const GATE_2_TILE = { x: 3540, y: 4597 };
  const GATE_1_WEST_LANDING = { x: 3535, y: 4571 };
  const GATE_1_EAST_LANDING = { x: 3539, y: 4571 };
  const GATE_2_WEST_LANDING = { x: 3535, y: 4597 };
  const GATE_2_EAST_LANDING = { x: 3544, y: 4598 };
  const BASE_ENTRY_LANDING = { x: 3560, y: 4552 };
  const BASE_EXIT_LANDING = { x: 3342, y: 3515 }; // recording: the ladder jumps to (3342,3515)
  const BASE_ELIAS_TILE = { x: 3560, y: 4551 };
  // Where the recording puts the player for each base cutscene (and leaves them after it).
  const BALCONY_1_STAND = { x: 3563, y: 4570, z: 0 };
  const ARRAV_STAND = { x: 3535, y: 4571, z: 0 };
  const BALCONY_2_STAND = { x: 3562, y: 4592, z: 0 };
  const PALACE_UPSTAIRS_STAND = { x: 3203, y: 3495, z: 2 };
  const DREAM_THEATRE_STAND = { x: 2081, y: 5344, z: 1 };
  const DREAM_RETURN_STAND = { x: 2958, y: 5809, z: 0 };
  const FINALE_STAND = { x: 3920, y: 4951, z: 0 };
  const FINALE_WALL_STAND = { x: 3917, y: 4981, z: 0 };
  const DREAM_JINGLE = 304;
  const ZEMOUREGAL_APPEAR_SPOTANIM = 2655;
  const ZEMOUREGAL_APPEAR_SEQ = 9880;
  const FADE_TICKS = 3;
  /** Ticks a scene may go without its chat before it counts as closed early. */
  const SCENE_IDLE_TICKS = 2;
  // Owner-only actors for each scene (id, tile, facing as an npc-spawns direction:
  // 1 S, 3 W, 4 E, 6 N), from the recording's npc adds.
  const ACTORS_BALCONY_1 = [
    { id: ELIAS_CHATHEAD, x: 3563, y: 4569, z: 0, face: 4 },
    { id: SHARATHTEERK_CUTSCENE, x: 3567, y: 4572, z: 0, face: 4 },
    { id: NpcIdentifiers.ZEMOUREGAL, x: 3572, y: 4566, z: 0, face: 6 },
    { id: NpcIdentifiers.ARRAV, x: 3569, y: 4565, z: 0, face: 6 },
  ];
  const ACTORS_ARRAV = [{ id: NpcIdentifiers.ARRAV, x: 3525, y: 4571, z: 0, face: 4 }];
  const ACTORS_BALCONY_2 = [
    { id: NpcIdentifiers.ZEMOUREGAL, x: 3564, y: 4582, z: 0, face: 4 },
    { id: SHARATHTEERK_CUTSCENE, x: 3567, y: 4582, z: 0, face: 3 },
  ];
  const ACTORS_DREAM = [
    { id: NpcIdentifiers.ARRAV, x: 2081, y: 5355, z: 1, face: 1 },
    { id: ZEMOUREGAL_DREAM, x: 2080, y: 5354, z: 1, face: 1 },
  ];
  const ACTORS_FINALE = [
    { id: NpcIdentifiers.DIMINTHEIS_2, x: 3917, y: 4928, z: 0, face: 6 },
    { id: CHAOS_MONK_CUTSCENE, x: 3918, y: 4948, z: 0, face: 4 },
    { id: ELLAMARIA_CUTSCENE, x: 3934, y: 4950, z: 0, face: 6 },
    { id: NpcIdentifiers.ZEMOUREGAL, x: 3915, y: 4988, z: 0, face: 1 },
    { id: SHARATHTEERK_CUTSCENE, x: 3908, y: 4988, z: 0, face: 4 },
  ];
  const FACE_OFFSET = { 1: [0, -1], 3: [-1, 0], 4: [1, 0], 6: [0, 1] };
  // Capture 1636 lines 29589-29596: eight individual Bottle (28804) floor spawns.
  const BOTTLE_SPAWN_TILES = [
    { x: 3534, y: 4595 }, { x: 3531, y: 4600 }, { x: 3542, y: 4569 }, { x: 3540, y: 4569 },
    { x: 3537, y: 4572 }, { x: 3536, y: 4600 }, { x: 3547, y: 4568 }, { x: 3544, y: 4573 },
  ];
  const BASE_ZONE = { minX: 3490, maxX: 3620, minY: 4530, maxY: 4630, levels: [0] };
  const JOLLY_BOAR_ELIAS_TILE = { x: 3283, y: 3501, z: 0 };
  const PALACE_ELIAS_TILE = { x: 3209, y: 3476, z: 0 };
  const UPSTAIRS_ELIAS_TILE = { x: 3203, y: 3496, z: 2 };
  const INVADED_ELIAS_TILE = { x: 3905, y: 4968, z: 2 };
  // The trail between the inn and the trapdoor; leaving it while Elias follows sends him back.
  // Recording: the clues run from (3260,3514) to (3349,3495) and the bush south of the statue is at
  // (3293,3463); the player walked as far as (3261,3510) and (3292,3464) with Elias following.
  // The box keeps a few tiles of margin around every clue and the trapdoor.
  const TRACKING_ZONE = { minX: 3250, maxX: 3360, minY: 3452, maxY: 3540, levels: [0] };

  // Camera positions captured in 1636 for the four scripted views.
  const CAMERA_OPTIONS = { rate: 232, rate2: 100, heightRelative: false };
  const CAMERA_BALCONY_1 = { move: { x: 3563, y: 4570, h: 820 }, look: { x: 3569, y: 4572, h: 100 } };
  // Recording tick 516, on Elias's "I see it's just as I suspected...".
  const CAMERA_BALCONY_1_ELIAS = { move: { x: 3569, y: 4571, h: 810 }, look: { x: 3560, y: 4569, h: 110 } };
  const CAMERA_ARRAV = { move: { x: 3526, y: 4566, h: 530 }, look: { x: 3534, y: 4572, h: 330 } };
  const CAMERA_BALCONY_2 = { move: { x: 3561, y: 4592, h: 850 }, look: { x: 3565, y: 4584, h: 170 } };
  const CAMERA_DREAM = { move: { x: 2081, y: 5344, h: 670 }, look: { x: 2081, y: 5358, h: 660 } };
  const CAMERA_INVASION = { move: { x: 3925, y: 4938, h: 490 }, look: { x: 3914, y: 4928, h: 190 } };
  const CAMERA_INVASION_2 = { move: { x: 3924, y: 4946, h: 425 }, look: { x: 3919, y: 4946, h: 300 } };
  const CAMERA_INVASION_3 = { move: { x: 3937, y: 4953, h: 320 }, look: { x: 3933, y: 4950, h: 220 } };
  const CAMERA_INVASION_4 = { move: { x: 3915, y: 4996, h: 520 }, look: { x: 3915, y: 4985, h: 500 } };
  // The four captured cuts play at these dialogue boundaries (capture 1636,
  // ticks 3808/3821/3835/3846; reset at 3858).
  const INVASION_CUTS = [
    { text: "Die, zombie scum!", view: CAMERA_INVASION },
    { text: "Hurrah! Free at last.", view: CAMERA_INVASION_2 },
    { text: "Stay back! I won't let you eat me!", view: CAMERA_INVASION_3 },
    { text: "Zemouregal... The forces... What do we do?", view: CAMERA_INVASION_4 },
  ];

  // ==========================================================================
  // Transcript variants
  // ==========================================================================

  const V_START = "organised-zombies-talking-to-elias-white";
  const V_STARTED_AGAIN = "organised-zombies-talking-to-elias-white-after-starting-the-quest-talking-to-elias-again";
  const V_FOLLOWING = "organised-zombies-talking-to-elias-white-while-he-is-following-the-player";
  const V_FOLLOWING_KEY = "organised-zombies-talking-to-elias-white-while-he-is-following-the-player-after-finding-the-key";
  const V_FOOTPRINTS = "organised-zombies-talking-to-elias-white-after-discovering-the-footprints";
  const V_LEAVING = "organised-zombies-talking-to-elias-white-after-starting-the-quest-leaving-the-tracking-area";
  const V_TRAPDOOR = "organised-zombies-opening-the-trapdoor";
  const V_TRAPDOOR_ELIAS = "organised-zombies-opening-the-trapdoor-talking-to-elias-after-opening-the-trapdoor";
  const V_TRAPDOOR_ALONE = "organised-zombies-attempting-to-enter-the-trapdoor-without-elias";
  const V_TRAPDOOR_INN = "organised-zombies-talking-to-elias-white-in-the-jolly-boar-inn-after-opening-the-trapdoor";
  const V_TRAPDOOR_OPEN = "organised-zombies-entering-the-open-trapdoor-while-elias-is-following";
  const V_DOOR = "the-infamous-necromancer-opening-the-door";
  const V_UPSTAIRS = "the-sacred-forge-talking-to-elias-white-or-captain-rovin-after-moving-upstairs";
  const V_ARRIVAL = "the-true-descendant-talking-to-npcs-upon-arrival-";
  const V_AFTER_RELDO = "the-true-descendant-talking-to-elias-or-rovin-after-talking-to-reldo";
  const V_ROVIN_DEPARTED = "the-true-descendant-talking-to-captain-rovin-after-elias-departs";
  const V_BASE_ENTER = "the-infamous-necromancer-upon-entering-zemouregal-s-base";
  const V_BASE_ELIAS = "the-infamous-necromancer-talking-to-elias-after-entering-the-dungeon";
  const V_BALCONY_1 = "the-infamous-necromancer-looking-over-the-first-balcony";
  const V_BALCONY_1_DONE = "the-infamous-necromancer-looking-over-the-balcony-after-finishing-the-cutscene";
  const V_BALCONY_2 = "the-infamous-necromancer-looking-over-the-second-balcony";
  const V_GATE = "the-infamous-necromancer-opening-the-first-gate";
  const V_ARRAV = "the-infamous-necromancer-upon-entering-the-first-gate";
  const V_PALACE_ELIAS = "the-sacred-forge-talking-to-elias-white";
  const V_PALACE_ELIAS_AGAIN = "the-sacred-forge-talking-to-elias-white-or-captain-rovin-after-moving-upstairs-talking-to-elias-again";
  const V_ROVIN_AGAIN = "the-sacred-forge-talking-to-elias-white-or-captain-rovin-after-moving-upstairs-talking-to-captain-rovin-again";
  const V_RAMARNO = "the-sacred-forge-talking-to-ramarno";
  const V_RAMARNO_AGAIN = "the-sacred-forge-talking-to-ramarno-talking-to-ramarno-again";
  const V_RAMARNO_IMBUED = "the-sacred-forge-talking-to-ramarno-after-getting-the-imbued-barronite";
  const V_RAMARNO_DONE = "the-sacred-forge-talking-to-ramarno-after-the-cutscene";
  const V_IMBUE = "the-sacred-forge-imbuing-the-barronite";
  const V_DREAM = "the-sacred-forge-inside-the-dream-theatre";
  const V_SHIELD = "the-true-descendant-returning-to-elias-or-rovin";
  const V_SHIELD_AGAIN = "the-true-descendant-returning-to-elias-or-rovin-talking-to-elias-or-rovin-again";
  const V_RELDO = "the-true-descendant-talking-to-reldo";
  const V_RELDO_AGAIN = "the-true-descendant-talking-to-reldo-talking-to-reldo-again";
  const V_RELDO_LIST = "the-true-descendant-talking-to-reldo-after-finding-the-list";
  const V_SCROLLS = "the-true-descendant-searching-the-scrolls";
  const V_ROVIN_LIST = "the-true-descendant-talking-to-elias-or-rovin-after-finding-the-list";
  const V_DIMINTHEIS = "the-true-descendant-talking-to-dimintheis-fitzharmon";
  const V_DIMINTHEIS_CUTSCENE = "the-true-descendant-talking-to-dimintheis-before-completing-the-cutscene";
  const V_ARMY = "the-true-descendant-defeating-the-zombie-army";
  const V_FINISH = "the-true-descendant-talking-to-elias-or-rovin";
  const V_POST_ROVIN = "post-quest-dialogue-captain-rovin";

  const CANDIDATES = {
    aeonisig: { variant: "the-true-descendant-searching-for-the-descendant-talking-to-aeonisig-raispher" },
    prysin: { variant: "the-true-descendant-searching-for-the-descendant-talking-to-enhtor-prysin" },
    horvik: { variant: "the-true-descendant-searching-for-the-descendant-talking-to-horvik-ravitz" },
    romeo: { variant: "the-true-descendant-searching-for-the-descendant-talking-to-romeo-gontamue" },
    haig: { variant: "the-true-descendant-searching-for-the-descendant-talking-to-haig-halen" },
  };
  const CANDIDATE_KEYS = Object.keys(CANDIDATES);
  // Raised when a candidate is asked; none of these by itself advances the quest.
  const CANDIDATE_VARBIT = {
    roald: 9669,
    aeonisig: 9670,
    prysin: 9671,
    horvik: 9672,
    romeo: 9673,
    haig: 9676,
  };
  const ROALD_VARIANT = "the-true-descendant-searching-for-the-descendant-talking-to-roald-remanis";

  // Condition step ids on the page, answered from player state.
  const CONDITION_IDS = new Set([
    "FTHrni", "xBrF47", "vJY99z", "kHTVHb",
    "42fdrZ", "vHD1wW",
    "tAWHOk", "fc_OHv",
    "EhDRp6", "ZMNc1M", "m6VWtf",
    "Zhg91s", "2wRzsx", "OISO0L",
    "ZRUkBI", "ZO3mnK", "x_6_H0", "TbCubA", "wndMT9",
    "sjUxDR", "vLC2pb", "2sNLo-",
    "qdSnbF", "B8haC9", "xyDd-U", "WhsZv7", "AnQkfd",
    "mGcA4h", "DZqAWt", "Cm9iBG", "eyo5lV", "8CsRv3", "1UENq_",
    "SwoZS-", "vGNLNb", "ot05V8", "PKPnSn",
    "VhCg_L", "DkbWkx", "9mJsd9", "QTK2JK",
  ]);

  // Action / message step ids we react to.
  const ACTION_FOLLOW = "SH3bFy"; // "(Elias begins to follow the player.)"
  const ACTION_KEY_TAKEN_BY_ELIAS = "LEtYmg";
  const ACTION_KEY_FOUND = "dNPSQl";
  const ACTION_TRAPDOOR_UNLOCKED_PLAYER = "KgpKon";
  const ACTION_TRAPDOOR_UNLOCKED_ELIAS = "_VAC2e";
  const ACTION_PALACE_UPSTAIRS = "BebI-p";
  const ACTION_DREAM_ZEMOUREGAL = "G03nAS"; // "The vision of Arrav transforms into Zemouregal."
  const ACTION_DREAM_END = "f7q7yU";
  // "You pass the shield to <candidate>, but nothing happens."
  const CANDIDATE_PASS = new Map([
    ["jNknxY", "roald"],
    ["xupRMh", "aeonisig"],
    ["goeMTX", "prysin"],
    ["p35LxS", "horvik"],
    ["mwgnSZ", "romeo"],
    ["27pTh7", "haig"],
  ]);
  const ACTION_SHIELD_GIVEN_1 = "dC8HMf";
  const ACTION_SHIELD_GIVEN_2 = "FwITlv";
  const ACTION_SHIELD_GIVEN_3 = "N-7VVK";
  const ACTION_SHIELD_GIVEN_4 = "btrLbe";
  const ACTION_CUTSCENE_1 = "eUroT0";
  const ACTION_CUTSCENE_2 = "8eNIJz"; // "talking to Dimintheis before completing the cutscene"
  const ACTION_ARMY_END = "5CmvoK";
  const ACTION_COMPLETE = "_NZz-1"; // "Congratulations! Quest complete!"
  const ACTION_SCROLLS_FOUND = "jiqhlV";
  const ACTION_SHIELD_PASSED = "eRxQvK";
  const ACTION_ELIAS_DEPARTS = "QJMciX";

  const ACTION_IDS = new Set([
    ACTION_FOLLOW,
    ACTION_KEY_TAKEN_BY_ELIAS,
    ACTION_KEY_FOUND,
    ACTION_TRAPDOOR_UNLOCKED_PLAYER,
    ACTION_TRAPDOOR_UNLOCKED_ELIAS,
    ACTION_PALACE_UPSTAIRS,
    ACTION_DREAM_ZEMOUREGAL,
    ACTION_DREAM_END,
    ...CANDIDATE_PASS.keys(),
    ACTION_SHIELD_GIVEN_1,
    ACTION_SHIELD_GIVEN_2,
    ACTION_SHIELD_GIVEN_3,
    ACTION_SHIELD_GIVEN_4,
    ACTION_CUTSCENE_1,
    ACTION_CUTSCENE_2,
    ACTION_ARMY_END,
    ACTION_COMPLETE,
    ACTION_SCROLLS_FOUND,
    ACTION_SHIELD_PASSED,
    ACTION_ELIAS_DEPARTS,
  ]);

  // Dialogue lines whose follow-up the transcript does not spell out as an
  // action step (bottle hand-outs and the Reldo lead).
  const LINE_EXPLORING = "Then let's look around and find out!";
  const LINE_BALCONY_ELIAS = "I see it's just as I suspected.";
  const LINE_BALCONY_DONE = "Very well. I'll meet you in the palace";
  const LINE_ARRAV_DONE = "I'm sorry, he calls to me";
  const LINE_BALCONY_2_DONE = "This isn't good. I'd better get to Varrock right away!";
  const LINE_BRIEFED = "Not quite. There are still a few out there";
  const LINE_BRIEFING_START = "About time, adventurer.";
  const LINE_RAMARNO = "Head to the mines and mine yourself a barronite deposit.";
  const LINE_RELDO_DONE = "That's perfect! Thanks, Reldo.";
  const LINE_MEET_AT_INN = "I'll meet you back at the Jolly Boar Inn";
  const LINE_FITZHARMON = "Fitzharmon";
  const CHOICE_STOP_FOLLOWING = "I need to do something else.";
  const FOLLOWER_VARIANTS = new Set([V_FOLLOWING, V_FOOTPRINTS, V_FOLLOWING_KEY, V_TRAPDOOR_ELIAS, V_BASE_ELIAS]);
  const CANDIDATE_VARIANT_OF = { roald: ROALD_VARIANT, ...Object.fromEntries(Object.entries(CANDIDATES).map(([key, entry]) => [key, entry.variant])) };
  const CANDIDATE_VARIANTS = new Set(Object.values(CANDIDATE_VARIANT_OF));

  // ==========================================================================
  // State helpers
  // ==========================================================================

  let quest;
  const followerByPlayer = new Map();
  const actorsByPlayer = new Map();
  const inScene = new WeakSet();
  /** The scene a player is in: { kind, busy (fades under way), idle (ticks with no chat), origin }. */
  const sceneState = new WeakMap();
  const dialogueContext = new WeakMap();
  const mistObjects = new WeakMap();
  const fading = new WeakMap();
  const bottleRespawnPending = new WeakSet();

  function stageOf(player) {
    return quest.getStage(player);
  }

  function questActive(player) {
    return quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player);
  }

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function freeSlots(player) {
    return player.getInventory().getFreeSlots();
  }

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
  }

  /** Never rewinds a quest; milestones can be reached out of order. */
  function ensureStage(player, value) {
    if (quest.getStage(player) < value && !quest.isComplete(player)) {
      quest.setStage(player, value);
    }
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function missingRequirements(player) {
    const skills = player.getSkillManager();
    const missing = [];
    if (skills.getMaxLevel(Skill.SMITHING) < 55) missing.push("55 Smithing");
    if (skills.getMaxLevel(Skill.HUNTER) < 52) missing.push("52 Hunter");
    if (!questComplete(player, SHIELD_OF_ARRAV_KEY)) {
      missing.push("Shield of Arrav");
    }
    for (const key of REQUIRED_QUESTS) {
      if (!questComplete(player, key)) missing.push(questName(key));
    }
    return missing;
  }

  function questName(key) {
    return String(key).split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  }

  function meetsRequirements(player) {
    return missingRequirements(player).length === 0;
  }

  function sendCamera(player, view) {
    const sender = player.getPacketSender();
    sender.sendCameraMoveTo(view.move.x, view.move.y, view.move.h, CAMERA_OPTIONS);
    sender.sendCameraLookAt(view.look.x, view.look.y, view.look.h, CAMERA_OPTIONS);
  }

  function keyHolder(player) {
    return String(player.getAttribute(KEY_ATTRIBUTE) ?? "");
  }

  function setKeyHolder(player, value) {
    player.setAttribute(KEY_ATTRIBUTE, value);
  }

  function trapdoorUnlocked(player) {
    return hasBit(player, BIT_TRAPDOOR_UNLOCKED);
  }

  /** The key must actually be in hand, or Elias must be carrying it. */
  function hasTrapdoorKey(player) {
    const holder = keyHolder(player);
    return (holder === "player" && held(player, GRUBBY_KEY_ITEM)) || holder === "elias";
  }

  function canEnterBase(player) {
    return trapdoorUnlocked(player) || hasTrapdoorKey(player);
  }

  function descendant(player) {
    let value = String(player.getAttribute(DESCENDANT_ATTRIBUTE) ?? "");
    if (!CANDIDATE_KEYS.includes(value)) {
      value = CANDIDATE_KEYS[Math.floor(Math.random() * CANDIDATE_KEYS.length)];
      player.setAttribute(DESCENDANT_ATTRIBUTE, value);
    }
    return value;
  }

  function trailCount(player) {
    let count = 0;
    for (const bit of VARBIT_TRAIL) {
      if (Number(player.getAttribute(`quest.defender_of_varrock.trail.${bit}`)) === 1) count++;
    }
    return count;
  }

  function setTrailBit(player, index) {
    player.setAttribute(`quest.defender_of_varrock.trail.${VARBIT_TRAIL[index]}`, 1);
    player.getPacketSender().sendVarbit(VARBIT_TRAIL[index], 1);
  }

  function sendTrailVarbits(player) {
    const sender = player.getPacketSender();
    for (const bit of VARBIT_TRAIL) {
      sender.sendVarbit(bit, Number(player.getAttribute(`quest.defender_of_varrock.trail.${bit}`)) === 1 ? 1 : 0);
    }
  }

  /** Live clears all six trail varbits as the first balcony's cutscene ends (stage 18). */
  function clearTrail(player) {
    for (const bit of VARBIT_TRAIL) player.setAttribute(`quest.defender_of_varrock.trail.${bit}`, 0);
    sendTrailVarbits(player);
  }

  function inBase(player) {
    const location = player.getLocation();
    return (
      location.getX() >= BASE_ZONE.minX &&
      location.getX() <= BASE_ZONE.maxX &&
      location.getY() >= BASE_ZONE.minY &&
      location.getY() <= BASE_ZONE.maxY
    );
  }

  function nearTile(location, tile, radius = 8) {
    if (!location || !tile) return false;
    return Math.abs(location.getX() - tile.x) <= radius && Math.abs(location.getY() - tile.y) <= radius;
  }

  function objectResolvedId(event) {
    if (typeof event.definition?.getId === "function") return event.definition.getId();
    const resolved = ObjectDefinition.forPlayer(event.objectId, event.player);
    return resolved?.getId?.() ?? event.objectId;
  }

  /** Mirror the player to the first free tile on the far side of an object. */
  function stepAcross(player, location) {
    const current = player.getLocation();
    const dx = current.getX() - location.x;
    const dy = current.getY() - location.y;
    if (Math.abs(dx) >= Math.abs(dy)) {
      const step = dx >= 0 ? -1 : 1;
      for (let n = 1; n <= 3; n++) {
        const tile = new Location(location.x + step * n, current.getY(), current.getZ());
        if (!RegionManager.blocked(tile, null)) {
          player.moveTo(tile);
          return true;
        }
      }
      return false;
    }
    const step = dy >= 0 ? -1 : 1;
    for (let n = 1; n <= 3; n++) {
      const tile = new Location(current.getX(), location.y + step * n, current.getZ());
      if (!RegionManager.blocked(tile, null)) {
        player.moveTo(tile);
        return true;
      }
    }
    return false;
  }

  /** Runs `action` once the current chatbox has closed (a tick later). */
  function afterDialogue(player, action) {
    const { CountdownTask, TaskManager } = api.core;
    if (!CountdownTask || !TaskManager) {
      action();
      return;
    }
    TaskManager.submit(
      new CountdownTask(player, 1, () => {
        if (player.isRegistered?.() === false) return;
        if (player.getDialogueManager?.()?.isActive?.()) {
          afterDialogue(player, action);
          return;
        }
        action();
      })
    );
  }

  function loadedVariant(variant) {
    return loadTranscripts(api)?.[PAGE]?.variants?.[variant] ?? null;
  }

  function play(player, npcId, variant, select) {
    dialogueContext.set(player, { npcId, variant });
    return startTranscript(api, player, npcId, PAGE, variant, select);
  }

  // ==========================================================================
  // World install, Elias and the scenes
  // ==========================================================================

  function following(player) {
    return Number(player.getAttribute(FOLLOWING_ATTRIBUTE)) === 1;
  }

  function setFollowing(player, value) {
    if (value && !ownsFollowerSlot(player)) {
      player.sendMessage("Please pick up your pet before asking Elias to follow you.");
      return false;
    }
    player.setAttribute(FOLLOWING_ATTRIBUTE, value ? 1 : 0);
    syncElias(player);
  }

  /** Which of Elias's multi-NPCs the player sees (varbit 9658), as the recording sets it. */
  function eliasVis(player) {
    if (quest.isComplete(player)) return VIS_GONE;
    const stage = stageOf(player);
    if (stage < STAGE_FOLLOWING) return VIS_INN;
    if (stage < STAGE_ENTERED_BASE) return following(player) ? VIS_FOLLOWING : VIS_INN;
    if (stage < STAGE_EXPLORING) return VIS_BASE;
    if (stage < STAGE_FIRST_BOTTLES) return following(player) ? VIS_FOLLOWING : VIS_BASE;
    if (stage < STAGE_PALACE) return VIS_DEPARTED;
    if (stage < STAGE_UPSTAIRS) return VIS_PALACE;
    if (stage < STAGE_ELIAS_DEPARTS) return VIS_UPSTAIRS;
    return VIS_GONE;
  }

  function syncElias(player) {
    if (following(player) && !ownsFollowerSlot(player)) player.setAttribute(FOLLOWING_ATTRIBUTE, 0);
    const vis = eliasVis(player);
    player.getPacketSender().sendVarbit(VARBIT_ELIAS_VIS, vis);
    if (vis === VIS_FOLLOWING && !inScene.has(player)) placeFollower(player);
    else removeFollower(player);
  }

  function ownsFollowerSlot(player) {
    const current = player.getPacketSender().getVarp?.(VARP_FOLLOWER);
    const id = (current ?? -1) >>> 16;
    return current === undefined || current === -1 || current === 0 || id === ELIAS_FOLLOWER || id === 65535;
  }

  /** The follower is spawned beside the player (the recording spawns it at the inn Elias's tile). */
  function placeFollower(player) {
    let npc = followerByPlayer.get(player);
    const at = player.getLocation();
    if (!npc?.isRegistered?.()) {
      npc = api.spawnNpc({ id: ELIAS_FOLLOWER, x: at.getX() + 1, y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
      if (!npc) return;
      followerByPlayer.set(player, npc);
      watchFollower(player, npc);
    } else if (!nearTile(npc.getLocation(), { x: at.getX(), y: at.getY() }, FOLLOWER_LEASH) || npc.getLocation().getZ() !== at.getZ()) {
      npc.moveTo(new Location(at.getX() + 1, at.getY(), at.getZ()));
    }
    if (!ownsFollowerSlot(player)) return;
    npc.setMovementSteps(player.getMovementQueue().isRunToggled() ? 2 : 1);
    npc.setFollowing(player);
    npc.setMobileInteraction(player);
    player.getPacketSender().sendConfig(VARP_FOLLOWER, (ELIAS_FOLLOWER << 16) | (npc.getIndex() & 0xffff));
  }

  function removeFollower(player) {
    const npc = followerByPlayer.get(player);
    if (!npc) return;
    followerByPlayer.delete(player);
    npc.setFollowing(null);
    api.removeNpc(npc);
    const current = player.getPacketSender().getVarp?.(VARP_FOLLOWER);
    if (current === undefined || (current >>> 16) === ELIAS_FOLLOWER) player.getPacketSender().sendConfig(VARP_FOLLOWER, -1);
  }

  /** Keeps the follower at the player's side across stairs and teleports while it exists. */
  function watchFollower(player, npc) {
    later(player, 1, () => {
      if (followerByPlayer.get(player) !== npc || !npc.isRegistered()) return;
      if (eliasVis(player) !== VIS_FOLLOWING) {
        removeFollower(player);
        return;
      }
      if (!ownsFollowerSlot(player)) {
        setFollowing(player, false);
        return;
      }
      npc.setMovementSteps(player.getMovementQueue().isRunToggled() ? 2 : 1);
      const at = player.getLocation();
      const here = npc.getLocation();
      if (npc.getFollowing() !== player || here.getZ() !== at.getZ() ||
          Math.max(Math.abs(here.getX() - at.getX()), Math.abs(here.getY() - at.getY())) > FOLLOWER_LEASH) {
        placeFollower(player);
      }
      watchFollower(player, npc);
    });
  }

  function later(player, ticks, action) {
    const { CountdownTask, TaskManager } = api.core;
    if (!CountdownTask || !TaskManager) return;
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() === false) return;
      action();
    }));
  }

  function moveTo(player, tile) {
    player.moveTo(new Location(tile.x, tile.y, tile.z ?? 0));
  }

  function inDreamTheatre(player) {
    const at = player.getLocation();
    return at.getZ() === DREAM_THEATRE_STAND.z && nearTile(at, DREAM_THEATRE_STAND, 16);
  }

  /** The invaded palace copy, where the finale starts, or the army's field it fades to. */
  function inFinaleArea(player) {
    const at = player.getLocation();
    return invasion.inCopy(player) || (at.getZ() === FINALE_STAND.z && nearTile(at, FINALE_STAND, 64));
  }

  /**
   * World clicks are refused while a scene plays: live hides the options (recording tick 453),
   * and here any click would close the scene's chat before its handler ran.
   */
  function holdSceneInput(event) {
    if (inScene.has(event.player) || fading.has(event.player)) event.handled = true;
  }

  function inCutscene(player) {
    return inScene.has(player);
  }

  function spawnActors(player, actors) {
    clearActors(player);
    const spawned = [];
    for (const actor of actors) {
      const npc = api.spawnNpc({ id: actor.id, x: actor.x, y: actor.y, z: actor.z, wanderRadius: 0, owner: player, ownerOnly: true });
      if (!npc) continue;
      const [dx, dy] = FACE_OFFSET[actor.face] ?? [0, -1];
      npc.setPositionToFace?.(new Location(actor.x + dx, actor.y + dy, actor.z));
      spawned.push(npc);
    }
    actorsByPlayer.set(player, spawned);
    return spawned;
  }

  function clearActors(player) {
    for (const npc of actorsByPlayer.get(player) ?? []) api.removeNpc(npc);
    actorsByPlayer.delete(player);
  }

  /** A base scene: the player stands where live puts them, the actors and camera are set. */
  /**
   * A scene is not a fight: the base and the invaded palace are full of aggressive zombies, and
   * a hit closes the chat (CombatFactory), so the player is untargetable while a scene plays.
   */
  function shelter(player, on) {
    player.setUntargetable?.(on);
    if (on) player.getCombat?.()?.clearInteraction?.();
  }

  /**
   * The player's side of a scene: held in place, out of combat, and the options, side tabs and
   * minimap hidden, as live does (recording ticks 453, 1616 and 1959).
   */
  function holdForScene(player, on) {
    shelter(player, on);
    const movement = player.getMovementQueue();
    movement.reset();
    movement.setBlockMovement?.(on);
    setCutsceneInterface(player, on);
  }

  /**
   * Starts a scene of `kind` (balcony-1, balcony-2, arrav, dream or finale). Its last line or
   * action ends it (endScene); if its chat closes before then (the chat's close button, or a
   * teleport), the watch below winds it back so it can be played again.
   */
  function openScene(player, kind) {
    inScene.add(player);
    sceneState.set(player, { kind, busy: 0, idle: 0, origin: player.getLocation() });
    removeFollower(player);
    holdForScene(player, true);
    watchScene(player);
  }

  function watchScene(player) {
    const { CountdownTask, TaskManager } = api.core;
    if (!CountdownTask || !TaskManager) return;
    later(player, 1, () => {
      const state = sceneState.get(player);
      if (!state || !inScene.has(player) || state.aborting) return;
      // A death closes the chat too: the scene waits for the respawn, then lets the player go.
      const dead = (player.getHitpoints?.() ?? 1) <= 0;
      if (dead || state.busy > 0 || player.getDialogueManager?.()?.isActive?.()) state.idle = 0;
      else if (++state.idle >= SCENE_IDLE_TICKS) {
        abortScene(player);
        return;
      }
      watchScene(player);
    });
  }

  /**
   * A scene whose chat closed early: the base scenes end where they are (the balcony or gate
   * plays them again), the dream returns the player to the forge with the barronite still
   * held, and the finale returns them beside Dimintheis, who starts it again.
   */
  function abortScene(player) {
    const state = sceneState.get(player);
    if (!state || state.aborting) return;
    state.aborting = true;
    // A player who left the scene's area (a death's respawn) stays where they are.
    if (state.kind === "dream" && !inDreamTheatre(player)) {
      endScene(player);
      return;
    }
    if (state.kind === "finale" && !inFinaleArea(player)) {
      invasion.clearTint(player);
      endScene(player);
      return;
    }
    if (state.kind === "dream") {
      fadeMove(player, DREAM_RETURN_STAND, () => endScene(player));
      return;
    }
    if (state.kind === "finale") {
      fadeMove(player, state.origin ? { x: state.origin.getX(), y: state.origin.getY(), z: state.origin.getZ() } : PALACE_UPSTAIRS_STAND, () => {
        invasion.clearTint(player);
        endScene(player);
      });
      return;
    }
    endScene(player);
  }

  function beginScene(player, stand, actors, view, kind) {
    openScene(player, kind);
    if (stand) moveTo(player, stand);
    spawnActors(player, actors);
    if (view) sendCamera(player, view);
  }

  function endScene(player) {
    const wasInScene = inScene.delete(player);
    sceneState.delete(player);
    if (wasInScene) holdForScene(player, false);
    else shelter(player, false);
    clearActors(player);
    player.getPacketSender().sendCameraReset();
    syncElias(player);
  }

  /**
   * Fades out, moves the player after three ticks (recording: Dream Theatre, the palace
   * stairs, the finale) and fades back in; `then` runs once they stand on the new tile.
   * A scene's watch waits while a fade is under way.
   */
  function fadeMove(player, tile, then) {
    const token = {};
    fading.set(player, token);
    const state = sceneState.get(player);
    if (state) state.busy++;
    invasion.fade(player, true);
    later(player, FADE_TICKS, () => {
      if (state) state.busy--;
      if (tile) moveTo(player, tile);
      invasion.fade(player, false);
      then?.();
      // The fade-in lasts 50 client cycles too. Do not accept queued continues under it.
      later(player, 2, () => { if (fading.get(player) === token) fading.delete(player); });
    });
  }

  function holdFadeContinue(event) {
    if (fading.has(event.player)) event.handled = true;
  }

  /**
   * Saves before schema 4 used the earlier stage map: 16 for the first balcony, 30 briefed,
   * 32 Ramarno, 34 the forge in use (schema 3 and older). Each old value is mapped once from
   * what it was; values at or above completion are left alone.
   */
  function migrate(player) {
    const schema = Number(player.getAttribute(SCHEMA_ATTRIBUTE)) || 0;
    if (schema >= SCHEMA_VERSION) return;
    if (!quest.isComplete(player)) {
      const stage = quest.getStage(player);
      const remap = { 16: STAGE_FIRST_BOTTLES, 30: STAGE_BRIEFED, 32: STAGE_RAMARNO, 34: STAGE_DREAM };
      if (schema < 3 && stage === 42) quest.setStage(player, STAGE_LIST);
      else if (remap[stage] !== undefined) quest.setStage(player, remap[stage]);
      // The old second balcony set 26 and its bit, and the exit ladder 28; the ladder no longer
      // moves the quest, so a save between the two is past the balcony already.
      else if (stage === STAGE_GATE_2 && hasBit(player, BIT_BALCONY_2)) quest.setStage(player, STAGE_PALACE);
      // Saves from the early stage-12 gate had not necessarily inspected the
      // last two clues; keep them moving rather than trapping them on the surface.
      if (stage === STAGE_TRACK_MAX && trailCount(player) < CLUE_SEQUENCE.length) {
        for (let index = 0; index < CLUE_SEQUENCE.length; index++) setTrailBit(player, index);
      }
      if (quest.getStage(player) >= STAGE_FIRST_BOTTLES) clearTrail(player);
    }
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA_VERSION);
  }

  function sendCandidateVarbits(player) {
    const sender = player.getPacketSender();
    for (const [key, bit] of Object.entries(CANDIDATE_GIVEN_BIT)) sender.sendVarbit(CANDIDATE_VARBIT[key], hasBit(player, bit) ? 1 : 0);
  }

  function handleLogin({ player }) {
    migrate(player);
    // A scene cut short by a logout ends where its tile is (it is replayed from its object).
    player.getPacketSender().sendCameraReset();
    if (stageOf(player) === STAGE_CUTSCENE || stageOf(player) === STAGE_VICTORY) {
      // The finale is not resumable: put the player back upstairs, where Rovin finishes it.
      if (invasion.inCopy(player)) moveTo(player, PALACE_UPSTAIRS_STAND);
    }
    // A dream cut short by a logout: back to the forge, where the barronite starts it again.
    if (stageOf(player) < STAGE_DREAM && inDreamTheatre(player)) moveTo(player, DREAM_RETURN_STAND);
    invasion.placeOnLogin(player);
    // A save from the end of the dream that logged out in the palace has not arrived yet (38).
    if (stageOf(player) === STAGE_DREAM && invasion.inCopy(player)) later(player, 1, () => invasion.arrive(player));
    ensureBottleSource(player);
    syncElias(player);
    sendTrailVarbits(player);
    sendCandidateVarbits(player);
    syncCensusPage(player);
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    fading.delete(player);
    removeFollower(player);
    clearActors(player);
    if (inScene.delete(player)) {
      shelter(player, false);
      player.getMovementQueue().setBlockMovement?.(false);
    }
    sceneState.delete(player);
    clearMistObjects(player);
    player.getPacketSender().sendCameraReset();
  }

  function handleStageChanged(event) {
    if (event.key !== "defender_of_varrock" || !event.player) return;
    if (!questActive(event.player)) syncCensusPage(event.player);
    syncElias(event.player);
  }

  /**
   * In the base Elias follows only until the first balcony (18); leaving the base before then
   * leaves him at his spot by the ladder, where he joins the player again.
   */
  function handleBaseExit({ player }) {
    if (!player || !following(player) || inBase(player)) return;
    if (stageOf(player) < STAGE_ENTERED_BASE) return;
    setFollowing(player, false);
  }

  /** Leaving the trail while Elias follows sends him back to the inn (not the trapdoor's drop). */
  function handleTrackingExit({ player }) {
    if (!player || !following(player) || stageOf(player) >= STAGE_ENTERED_BASE || inBase(player)) return;
    setFollowing(player, false);
    play(player, ELIAS_CHATHEAD, V_LEAVING);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    const complete = stage >= STAGE_COMPLETE;
    return journal.buildJournal(stage, complete, (key) => hasBit(player, CANDIDATE_GIVEN_BIT[key]));
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SMITHING, 15000);
    skills.addExperiences(Skill.HUNTER, 15000);
  }

  // ==========================================================================
  // Dialogue variants
  // ==========================================================================

  /** Which Elias was clicked: all of his multi-NPCs resolve to 12610, so his tile tells. */
  function eliasAt(event, player) {
    const npc = event.npc;
    if (npc && followerByPlayer.get(player) === npc) return "follower";
    const location = npc?.getLocation?.();
    if (!location) return null;
    const on = (tile) => location.getZ() === (tile.z ?? 0) && nearTile(location, tile, 2);
    if (on(JOLLY_BOAR_ELIAS_TILE)) return "inn";
    if (on(BASE_ELIAS_TILE)) return "base";
    if (on(PALACE_ELIAS_TILE)) return "palace";
    if (on(UPSTAIRS_ELIAS_TILE)) return "upstairs";
    if (on(INVADED_ELIAS_TILE)) return "invaded";
    return null;
  }

  function selectEliasVariant(player, where) {
    const stage = stageOf(player);
    if (where === "inn") {
      if (stage < STAGE_STARTED) return V_START;
      if (stage < STAGE_TRACK_MAX) return V_STARTED_AGAIN;
      return V_TRAPDOOR_INN;
    }
    if (where === "follower") {
      if (stage === STAGE_ENTERED_BASE) return V_BASE_ENTER;
      if (stage > STAGE_ENTERED_BASE) return V_BASE_ELIAS;
      if (stage >= STAGE_TRACK_MAX) return V_TRAPDOOR_ELIAS;
      if (keyHolder(player) !== "" || trailCount(player) >= 3) return V_FOLLOWING_KEY;
      return trailCount(player) > 0 ? V_FOOTPRINTS : V_FOLLOWING;
    }
    // An entry cut short (a hit closes the chat) left the stage at 14: his entry lines finish it.
    if (where === "base") return stage === STAGE_ENTERED_BASE ? V_BASE_ENTER : V_BASE_ELIAS;
    if (where === "palace") return V_PALACE_ELIAS;
    return palaceVariant(player, false);
  }

  /** Elias upstairs (or in the invaded palace) and Captain Rovin share their conversations. */
  function palaceVariant(player, rovin) {
    const stage = stageOf(player);
    if (stage >= STAGE_ELIAS_DEPARTS) return rovin ? V_ROVIN_DEPARTED : null;
    if (stage >= STAGE_CUTSCENE) return V_FINISH;
    if (stage >= STAGE_LIST) return V_ROVIN_LIST;
    if (stage >= STAGE_RELDO) return V_AFTER_RELDO;
    if (stage >= STAGE_SHIELD) return V_SHIELD_AGAIN;
    if (stage >= STAGE_INVASION) return V_SHIELD;
    if (stage >= STAGE_BRIEFED) return rovin ? V_ROVIN_AGAIN : V_PALACE_ELIAS_AGAIN;
    if (stage >= STAGE_UPSTAIRS) return V_UPSTAIRS;
    return null;
  }

  /** Elias at the inn, on the trail, in the base, in the palace or the invaded palace. */
  function talkToElias(event) {
    const { player } = event;
    if (event.npcId !== ELIAS && event.npcId !== ELIAS_CHATHEAD && event.npcId !== ELIAS_FOLLOWER) return false;
    if (!player || quest.isComplete(player)) return false;
    const where = eliasAt(event, player);
    if (!where) return false;
    const variant = selectEliasVariant(player, where);
    if (!variant) return false;
    playPalace(player, ELIAS_CHATHEAD, variant);
    return true;
  }

  /**
   * The transcript's "after moving upstairs" is only Rovin's first line. A briefing cut short
   * at 30 plays the whole briefing again from that line, so its "Not quite..." reaches 32.
   */
  function playPalace(player, npcId, variant) {
    if (variant !== V_UPSTAIRS) return play(player, npcId, variant);
    return play(player, npcId, V_PALACE_ELIAS, (steps) => {
      const from = steps.findIndex((step) => String(step.text ?? "").startsWith(LINE_BRIEFING_START));
      return from >= 0 ? steps.slice(from) : steps;
    });
  }

  function talkToRovin(event) {
    const { player } = event;
    if ((event.npcId !== ROVIN && event.npcId !== DOV_ROVIN) || !player) return false;
    if (quest.isComplete(player)) {
      if (event.npcId !== ROVIN) return false;
      play(player, ROVIN, V_POST_ROVIN);
      return true;
    }
    if (!questActive(player)) return false;
    const variant = palaceVariant(player, true);
    if (!variant) return false;
    playPalace(player, ROVIN, variant);
    return true;
  }

  /** The invaded palace's people before the shield hunt (the transcript's "upon arrival"). */
  function playArrival(event, name) {
    const { player } = event;
    if (!player || !questActive(player)) return false;
    const stage = stageOf(player);
    if (stage < STAGE_INVASION || stage >= STAGE_CUTSCENE) return false;
    play(player, event.npcId, `${V_ARRIVAL}${name}`);
    return true;
  }

  function talkToEllamaria(event) {
    return event.npcId === DOV_ELLAMARIA && playArrival(event, "queen-ellamaria");
  }

  function talkToFerrnook(event) {
    return event.npcId === DOV_FERRNOOK && playArrival(event, "ambassador-ferrnook");
  }

  function talkToReldo(event) {
    const { player } = event;
    if ((event.npcId !== RELDO && event.npcId !== NpcIdentifiers.RELDO_3 && event.npcId !== DOV_RELDO) || !player) return false;
    if (!questActive(player)) return false;
    const stage = stageOf(player);
    if (stage >= STAGE_CUTSCENE) return false;
    if (stage >= STAGE_LIST) {
      play(player, event.npcId, V_RELDO_LIST);
      return true;
    }
    if (stage >= STAGE_RELDO) {
      play(player, event.npcId, V_RELDO_AGAIN);
      return true;
    }
    if (stage >= STAGE_SHIELD) {
      play(player, event.npcId, V_RELDO);
      return true;
    }
    if (stage >= STAGE_INVASION) return playArrival(event, "reldo");
    return false;
  }

  function talkToRamarno(event) {
    const { player } = event;
    if ((event.npcId !== RAMARNO && event.npcId !== RAMARNO_ENTRANCE) || !player) return false;
    if (!questActive(player)) return false;
    const stage = stageOf(player);
    if (stage >= STAGE_DREAM && stage < STAGE_SHIELD) {
      play(player, event.npcId, V_RAMARNO_DONE);
      return true;
    }
    if (stage >= STAGE_RAMARNO && stage < STAGE_DREAM) {
      play(player, event.npcId, held(player, IMBUED_BARRONITE_ITEM) ? V_RAMARNO_IMBUED : V_RAMARNO_AGAIN);
      return true;
    }
    if (stage >= STAGE_BRIEFED && stage < STAGE_RAMARNO) {
      play(player, event.npcId, V_RAMARNO);
      return true;
    }
    return false;
  }

  function talkToDimintheis(event) {
    const { player } = event;
    if ((event.npcId !== DIMINTHEIS && event.npcId !== DIMINTHEIS_CUTSCENE) || !player) return false;
    if (!questActive(player)) return false;
    const stage = stageOf(player);
    if (stage >= STAGE_CUTSCENE && stage < STAGE_COMPLETE) {
      play(player, event.npcId, V_DIMINTHEIS_CUTSCENE);
      return true;
    }
    if (stage >= STAGE_DIMINTHEIS) {
      play(player, event.npcId, V_DIMINTHEIS);
      return true;
    }
    return false;
  }

  /**
   * The descendant candidates share one handler. Each is marked asked on the last line of
   * their shield conversation, and the rolled one's "Fitzharmon" line is stage 48
   * (handleDialogueLine).
   */
  function talkToCandidate(event, key, arrival) {
    const { player } = event;
    if (!player || !questActive(player)) return false;
    const stage = stageOf(player);
    if (arrival && stage >= STAGE_INVASION && stage < STAGE_LIST) return playArrival(event, arrival);
    // Recording: Prysin's Fitzharmon line sets 48 (tick 3918), and Romeo, Horvik and Haig still
    // take the shield after it (ticks 4021, 4097, 4136); the cutscene at 50 ends the search.
    if (stage < STAGE_LIST || stage >= STAGE_CUTSCENE) return false;
    // Asked already: live has no shield conversation for them any more (ticks 3921-4139). Romeo,
    // Horvik and Haig talk as usual; the palace's three get their invasion talk.
    if (hasBit(player, CANDIDATE_GIVEN_BIT[key])) return arrival ? playArrival(event, arrival) : false;
    play(player, event.npcId, CANDIDATE_VARIANT_OF[key]);
    return true;
  }

  /**
   * The last line of each candidate's shield conversation (either answer), where the recording
   * raises their varbit (ticks 3868, 3882, 3918, 4021, 4097, 4136).
   */
  let candidateLastLines = null;
  function candidateLastLine(variant, text) {
    if (!candidateLastLines) {
      candidateLastLines = new Map();
      const passIds = new Set(CANDIDATE_PASS.keys());
      const textOf = (step) => step?.text ?? step?.player ?? null;
      const lastOf = (steps) => [...steps].reverse().map(textOf).find((value) => value);
      const visit = (steps, key) => {
        const at = steps.findIndex((step) => passIds.has(step.id));
        if (at >= 0) {
          const rest = steps.slice(at + 1);
          const branches = rest.filter((step) => step.type === "condition" && Array.isArray(step.steps));
          for (const branch of branches.length ? branches.map((step) => step.steps) : [rest]) {
            const last = lastOf(branch);
            if (last) candidateLastLines.set(`${key}|${last}`, key);
          }
          return;
        }
        for (const step of steps) {
          if (Array.isArray(step.steps)) visit(step.steps, key);
          for (const option of step.options ?? []) if (Array.isArray(option.steps)) visit(option.steps, key);
        }
      };
      for (const [key, variant] of Object.entries(CANDIDATE_VARIANT_OF)) visit(loadedVariant(variant) ?? [], key);
    }
    const key = Object.keys(CANDIDATE_VARIANT_OF).find((name) => CANDIDATE_VARIANT_OF[name] === variant);
    return key ? candidateLastLines.get(`${key}|${text}`) ?? null : null;
  }

  function markCandidateAsked(player, key) {
    setBit(player, CANDIDATE_GIVEN_BIT[key]);
    player.getPacketSender().sendVarbit(CANDIDATE_VARBIT[key], 1);
  }

  function talkToRoald(event) {
    return talkToCandidate(event, "roald", event.npcId === DOV_ROALD ? "king-roald" : null);
  }

  function talkToPrysin(event) {
    return talkToCandidate(event, "prysin", event.npcId === DOV_PRYSIN ? "sir-prysin" : null);
  }

  function talkToAeonisig(event) {
    return talkToCandidate(event, "aeonisig", event.npcId === DOV_AEONISIG ? "aeonisig-raispher" : null);
  }

  function talkToHorvik(event) {
    return talkToCandidate(event, "horvik");
  }

  function talkToRomeo(event) {
    return talkToCandidate(event, "romeo");
  }

  function talkToHaig(event) {
    return talkToCandidate(event, "haig");
  }

  // ==========================================================================
  // Conditions
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId } = event;
    if (!player || !CONDITION_IDS.has(stepId)) return null;
    switch (stepId) {
      // The Uzer Oasis meeting with Elias is the Curse of Arrav prologue.
      case "FTHrni":
      case "vJY99z":
        return true;
      case "xBrF47":
      case "kHTVHb":
        return false;
      case "42fdrZ":
        return !meetsRequirements(player);
      case "vHD1wW":
        return meetsRequirements(player);
      case "tAWHOk":
        return freeSlots(player) < 1;
      case "fc_OHv":
        return freeSlots(player) >= 1;
      case "EhDRp6":
        return keyHolder(player) === "player" && held(player, GRUBBY_KEY_ITEM);
      case "ZMNc1M":
        return keyHolder(player) === "elias";
      case "m6VWtf":
        return keyHolder(player) === "elias";
      case "Zhg91s":
        return !held(player, BOTTLE_OF_MIST_ITEM);
      case "2wRzsx":
        return player.getInventory().getAmount(BOTTLE_OF_MIST_ITEM) < 3;
      case "OISO0L":
        return player.getInventory().getAmount(BOTTLE_OF_MIST_ITEM) >= 3;
      // The Shield of Arrav hand-outs.
      case "ZRUkBI":
      case "x_6_H0":
      case "sjUxDR":
      case "xyDd-U":
        return !held(player, SHIELD_OF_ARRAV_ITEM);
      case "ZO3mnK":
      case "TbCubA":
      case "vLC2pb":
      case "WhsZv7":
      case "B8haC9":
        return freeSlots(player) < 1;
      case "wndMT9":
      case "2sNLo-":
      case "AnQkfd":
        return held(player, SHIELD_OF_ARRAV_ITEM);
      case "qdSnbF":
        return held(player, LIST_OF_ELDERS_ITEM);
      // The descendant candidates; one of them was rolled per player.
      case "mGcA4h":
        return descendant(player) !== "prysin";
      case "DZqAWt":
        return descendant(player) === "prysin";
      case "Cm9iBG":
        return descendant(player) !== "aeonisig";
      case "eyo5lV":
        return descendant(player) === "aeonisig";
      case "8CsRv3":
        return descendant(player) !== "horvik";
      case "1UENq_":
        return descendant(player) === "horvik";
      case "SwoZS-":
        return descendant(player) !== "haig";
      case "vGNLNb":
        return descendant(player) === "haig";
      case "ot05V8":
        return descendant(player) !== "romeo";
      case "PKPnSn":
        return descendant(player) === "romeo";
      // Dimintheis' Family Pest branches: "not completed" and "completed" (the quest is Family Pest's own).
      case "VhCg_L":
      case "9mJsd9":
        return !questComplete(player, FAMILY_PEST_KEY);
      case "DkbWkx":
      case "QTK2JK":
        return questComplete(player, FAMILY_PEST_KEY);
      default:
        return null;
    }
  }

  // ==========================================================================
  // Hooks, choices, lines and actions
  // ==========================================================================

  function handleDialogueChoice(event) {
    const { player, option } = event;
    const context = player ? dialogueContext.get(player) : null;
    if (!context) return;
    const choice = String(option);
    // The transcript has no hook step for the start, so its offer menu is the
    // acceptance point. Roll the hidden descendant here, as the hook would.
    if (context.variant === V_START && choice === "Yes." && stageOf(player) === 0) {
      const missing = missingRequirements(player);
      if (missing.length > 0) {
        player.sendMessage(`You need ${missing.join(", ")} to start Defender of Varrock.`);
        return;
      }
      descendant(player);
      player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA_VERSION);
      quest.setStage(player, STAGE_STARTED);
      return;
    }
    if (context.variant === V_TRAPDOOR || context.variant === V_TRAPDOOR_OPEN) {
      if (!choice.startsWith("Let's do it")) return;
      dialogueContext.delete(player);
      if (!canEnterBase(player)) {
        player.sendMessage("You need the grubby key before you can enter the trapdoor.");
        return;
      }
      afterDialogue(player, () => {
        if (questActive(player)) descendToBase(player);
      });
      return;
    }
    // The stage-2 re-talk has no action step of its own; its "Let's get going."
    // choice is the same as accepting the quest's initial follow action.
    if (context.variant === V_STARTED_AGAIN && choice.startsWith("Let's get going")) {
      handleDialogueAction({ player, stepId: ACTION_FOLLOW });
      return;
    }
    // Elias waiting at the base landing joins the player again.
    if (context.variant === V_BASE_ELIAS && choice.startsWith("Let's get going") && !following(player)) {
      afterDialogue(player, () => setFollowing(player, true));
      return;
    }
    // Recording: "I need to do something else." ends the follow; Elias walks back.
    if (FOLLOWER_VARIANTS.has(context.variant) && choice === CHOICE_STOP_FOLLOWING && following(player)) {
      afterDialogue(player, () => setFollowing(player, false));
    }
  }

  /**
   * Lines are emitted while a conversation is built, so the recording's line-timed changes
   * go in `before` (as the line shows) or `after` (once it is continued).
   */
  function handleDialogueLine(event) {
    const { player, text } = event;
    if (!player) return;
    const value = String(text ?? "");
    const variant = dialogueContext.get(player)?.variant;
    if (variant === V_ARMY) {
      const cut = INVASION_CUTS.find((entry) => value.startsWith(entry.text));
      if (!cut) return;
      const wall = cut === INVASION_CUTS[INVASION_CUTS.length - 1];
      event.before = () => {
        // Recording: the player is moved north to the broken wall for the last cut.
        if (wall) moveTo(player, FINALE_WALL_STAND);
        sendCamera(player, cut.view);
      };
      return;
    }
    if (value.startsWith(LINE_EXPLORING)) {
      event.after = () => {
        ensureStage(player, STAGE_EXPLORING);
        setFollowing(player, true);
      };
      return;
    }
    if (variant === V_BALCONY_1 && value.startsWith(LINE_BALCONY_ELIAS)) {
      event.before = () => sendCamera(player, CAMERA_BALCONY_1_ELIAS);
      return;
    }
    if (value.startsWith(LINE_BALCONY_DONE)) {
      event.after = () => finishFirstBalcony(player);
      return;
    }
    if (value.startsWith(LINE_ARRAV_DONE)) {
      event.after = () => {
        if (stageOf(player) >= STAGE_ARRAV) ensureStage(player, STAGE_SECOND_BOTTLES);
        endScene(player);
        ensureBottleSource(player);
      };
      return;
    }
    if (value.startsWith(LINE_BALCONY_2_DONE)) {
      event.after = () => {
        setBit(player, BIT_BALCONY_2);
        ensureStage(player, STAGE_PALACE);
        endScene(player);
      };
      return;
    }
    if (value.startsWith(LINE_BRIEFED)) {
      event.after = () => ensureStage(player, STAGE_BRIEFED);
      return;
    }
    if (value.startsWith(LINE_RAMARNO)) {
      event.after = () => ensureStage(player, STAGE_RAMARNO);
      return;
    }
    if (value.startsWith(LINE_RELDO_DONE)) {
      event.after = () => ensureStage(player, STAGE_RELDO);
      return;
    }
    if (value.includes(LINE_MEET_AT_INN) && stageOf(player) < STAGE_ENTERED_BASE) {
      event.after = () => setFollowing(player, false);
      return;
    }
    if (CANDIDATE_VARIANTS.has(variant)) {
      const asked = candidateLastLine(variant, value);
      const fitzharmon = value.includes(LINE_FITZHARMON);
      if (!asked && !fitzharmon) return;
      event.after = () => {
        if (fitzharmon) ensureStage(player, STAGE_DIMINTHEIS);
        if (asked) markCandidateAsked(player, asked);
      };
    }
  }

  /** The first balcony's cutscene ends: stage 18, the trail varbits clear and Elias has gone. */
  function finishFirstBalcony(player) {
    setBit(player, BIT_BALCONY_1);
    ensureStage(player, STAGE_FIRST_BOTTLES);
    clearTrail(player);
    player.setAttribute(FOLLOWING_ATTRIBUTE, 0);
    giveBottles(player, BIT_BOTTLES_1);
    endScene(player);
  }

  /**
   * Hand-outs the recording shows as item boxes (interface 193 with the item), not chat:
   * the key (ticks 322, 402), Rovin's shield (3607, 3695), the list (3746) and every
   * "You pass the shield to ..." (3863-4208).
   */
  const ITEM_BOXES = [
    ["While inspecting the plant, you find a key.", GRUBBY_KEY_ITEM],
    ["You unlock the trapdoor using the key", GRUBBY_KEY_ITEM],
    ["Captain Rovin gives you the Shield of Arrav.", SHIELD_OF_ARRAV_ITEM],
    ["You find a fragment of a document", LIST_OF_ELDERS_ITEM],
    ["You pass the shield to ", SHIELD_OF_ARRAV_ITEM],
  ];

  function showItemBox(event) {
    if (event.kind !== "message" || event.box || !event.player || !questActive(event.player)) return;
    const text = String(event.text ?? "");
    const match = ITEM_BOXES.find(([start]) => text.startsWith(start));
    if (match) event.box = { items: [match[1]] };
  }

  function handleDialogueAction(event) {
    const { player, stepId } = event;
    if (!player || !stepId || !ACTION_IDS.has(stepId)) return;
    // "You pass the shield to ...": the candidate is marked asked on their last line.
    if (CANDIDATE_PASS.has(stepId)) return;
    switch (stepId) {
      case ACTION_FOLLOW:
        ensureStage(player, STAGE_FOLLOWING);
        setFollowing(player, true);
        return;
      case ACTION_KEY_FOUND:
        if (!held(player, GRUBBY_KEY_ITEM) && keyHolder(player) !== "elias") {
          player.getInventory().adds(GRUBBY_KEY_ITEM, 1);
          setKeyHolder(player, "player");
        }
        return;
      case ACTION_KEY_TAKEN_BY_ELIAS:
        setKeyHolder(player, "elias");
        return;
      case ACTION_TRAPDOOR_UNLOCKED_PLAYER:
      case ACTION_TRAPDOOR_UNLOCKED_ELIAS:
        // Recording: 12 comes with the "You unlock the trapdoor" box (tick 402), not the click (393).
        setBit(player, BIT_TRAPDOOR_UNLOCKED);
        ensureStage(player, STAGE_TRACK_MAX);
        if (keyHolder(player) === "player" && held(player, GRUBBY_KEY_ITEM)) {
          player.getInventory().deleteNumber(GRUBBY_KEY_ITEM, 1);
        }
        return;
      case ACTION_PALACE_UPSTAIRS:
        // Recording: the message shows, the screen fades and Elias and the player stand upstairs.
        fadeMove(player, PALACE_UPSTAIRS_STAND, () => ensureStage(player, STAGE_UPSTAIRS));
        return;
      case ACTION_DREAM_ZEMOUREGAL:
        dreamTransforms(player);
        return;
      case ACTION_DREAM_END:
        event.wait = (resume) => fadeMove(player, DREAM_RETURN_STAND, () => {
          if (stageOf(player) < STAGE_DREAM && held(player, IMBUED_BARRONITE_ITEM)) {
            player.getInventory().deleteNumber(IMBUED_BARRONITE_ITEM, 1);
          }
          ensureStage(player, STAGE_DREAM);
          endScene(player);
          resume();
        });
        return;
      case ACTION_SHIELD_GIVEN_1:
      case ACTION_SHIELD_GIVEN_2:
      case ACTION_SHIELD_GIVEN_3:
      case ACTION_SHIELD_GIVEN_4:
        if (!held(player, SHIELD_OF_ARRAV_ITEM)) player.getInventory().adds(SHIELD_OF_ARRAV_ITEM, 1);
        ensureStage(player, STAGE_SHIELD);
        return;
      case ACTION_SHIELD_PASSED:
        if (held(player, SHIELD_OF_ARRAV_ITEM)) player.getInventory().deleteNumber(SHIELD_OF_ARRAV_ITEM, 1);
        ensureStage(player, STAGE_CUTSCENE);
        return;
      case ACTION_CUTSCENE_1:
      case ACTION_CUTSCENE_2:
        ensureStage(player, STAGE_CUTSCENE);
        afterDialogue(player, () => startFinale(player));
        return;
      case ACTION_ARMY_END:
        // Recording: the army is gone (52), the screen fades and the player is upstairs in the
        // real palace, where Rovin and Elias's conversation starts by itself.
        event.wait = () => fadeMove(player, PALACE_UPSTAIRS_STAND, () => {
          ensureStage(player, STAGE_VICTORY);
          invasion.clearTint(player);
          endScene(player);
          play(player, ROVIN, V_FINISH);
        });
        return;
      case ACTION_ELIAS_DEPARTS:
        fadeMove(player, null, () => ensureStage(player, STAGE_ELIAS_DEPARTS));
        return;
      case ACTION_COMPLETE:
        event.handled = true;
        event.end = true;
        player.getPacketSender().sendCameraReset();
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      case ACTION_SCROLLS_FOUND:
        if (!held(player, LIST_OF_ELDERS_ITEM) && freeSlots(player) >= 1) {
          player.getInventory().adds(LIST_OF_ELDERS_ITEM, 1);
        }
        ensureStage(player, STAGE_LIST);
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Dream Theatre and the finale
  // ==========================================================================

  /** The imbued barronite on the forge: a fade into the Dream Theatre (2081,5344,1), jingle 304. */
  function startDream(player) {
    openScene(player, "dream");
    fadeMove(player, DREAM_THEATRE_STAND, () => {
      spawnActors(player, ACTORS_DREAM);
      player.getPacketSender().sendJingle(DREAM_JINGLE);
      sendCamera(player, CAMERA_DREAM);
      play(player, ARRAV_CUTSCENE, V_DREAM);
    });
  }

  /** "The vision of Arrav transforms into Zemouregal.": spotanim 2655 and seq 9880 on him. */
  function dreamTransforms(player) {
    const [arrav, zemouregal] = actorsByPlayer.get(player) ?? [];
    if (arrav) {
      api.removeNpc(arrav);
      actorsByPlayer.get(player).splice(0, 1);
    }
    if (!zemouregal) return;
    const { Animation, Graphic } = api.core;
    zemouregal.setNpcTransformationId?.(NpcIdentifiers.ZEMOUREGAL);
    zemouregal.performGraphic(new Graphic(ZEMOUREGAL_APPEAR_SPOTANIM));
    zemouregal.performAnimation(new Animation(ZEMOUREGAL_APPEAR_SEQ));
  }

  /**
   * "(Cutscene begins.)": the screen fades and the player stands in the invaded palace's
   * grounds (3920,4951) with Dimintheis, the monk, the queen and the retreating Mahjarrat.
   */
  function startFinale(player) {
    if (!questActive(player)) return;
    openScene(player, "finale");
    fadeMove(player, FINALE_STAND, () => {
      spawnActors(player, ACTORS_FINALE);
      play(player, ZEMOUREGAL_CUTSCENE, V_ARMY);
    });
  }

  // ==========================================================================
  // Tracking trail
  // ==========================================================================

  /** Resolve a clicked shadow loc back to the base varbit multiloc. */
  function huntingBaseId(event) {
    const mapped = HUNTING_CHILD_TO_BASE.get(event.objectId);
    if (!mapped) return event.objectId;
    const at = event.location;
    if (mapped === HUNTING_PLANT_1 && at?.x === HUNTING_PLANT_INITIAL_TILE.x && at?.y === HUNTING_PLANT_INITIAL_TILE.y) {
      return HUNTING_PLANT_INITIAL;
    }
    return mapped;
  }

  function handleHunting(event) {
    const { player } = event;
    if (!questActive(player)) return;
    event.handled = true;
    // The trail is followed from 4 until the base is entered (the key plant can be searched
    // again before then); live clears it at 18.
    if (stageOf(player) < STAGE_FOLLOWING || stageOf(player) >= STAGE_ENTERED_BASE) return;
    player.performAnimation(new api.core.Animation(api.core.CacheDefinitions.getSeqId("hunting_searching_bushes")));
    const clue = huntingBaseId(event);
    const index = trailCount(player);
    // Recovery: the key plant can be searched again if the key was dropped or a
    // migrated stage-12 save never kept it. This hands over the key, not a stage.
    if (clue === HUNTING_PLANT_2 && index >= 4 && !trapdoorUnlocked(player) &&
        keyHolder(player) !== "elias" && !held(player, GRUBBY_KEY_ITEM)) {
      playKeyPlant(player);
      return;
    }
    if (HUNTING_DECOY_IDS.has(clue)) {
      play(player, ELIAS_CHATHEAD, "organised-zombies-inspecting-any-incorrect-clue");
      return;
    }
    if (index >= CLUE_SEQUENCE.length || clue !== CLUE_SEQUENCE[index]) {
      play(player, ELIAS_CHATHEAD, "organised-zombies-inspecting-any-incorrect-clue");
      return;
    }
    setTrailBit(player, index);
    // The capture only reaches stage 8 after the fourth clue and 10 after the
    // sixth; stage 12 is the trapdoor unlock, so it is granted there.
    ensureStage(player, index === CLUE_SEQUENCE.length - 1
      ? STAGE_TRACK_MAX - 2
      : STAGE_FOLLOWING + (index >= 3 ? 4 : 2));
    if (index === 0) {
      play(player, ELIAS_CHATHEAD, "organised-zombies-inspecting-the-plant-north-of-the-jolly-boar-inn");
      return;
    }
    if (index === 1) {
      play(player, ELIAS_CHATHEAD, "organised-zombies-inspecting-correct-rocks");
      return;
    }
    if (index === 2 || (index === 3 && keyHolder(player) !== "")) {
      playPlantMessage(player);
      return;
    }
    if (index === 3) {
      playKeyPlant(player);
      return;
    }
    play(player, ELIAS_CHATHEAD, "organised-zombies-inspecting-the-correct-bush");
  }

  /**
   * Both recordings (ticks 302 and 322) show only the plant's "disturbed" message at the third
   * clue; the transcript keeps it with Elias's footprints line, so the message is played alone.
   */
  function playPlantMessage(player) {
    play(player, ELIAS_CHATHEAD, V_CLUE_PLANT, (steps) => steps.slice(0, 1));
  }

  /** The fourth clue: the plant's message, then the key box and Elias's line (recording tick 322). */
  function playKeyPlant(player) {
    const plant = loadedVariant(V_CLUE_PLANT)?.[0];
    play(player, ELIAS_CHATHEAD, V_CLUE_KEY, (steps) => (plant ? [plant, ...steps] : steps));
  }

  // ==========================================================================
  // Trapdoor and the base
  // ==========================================================================

  /**
   * Recording: the trapdoor drops the player on (3560,4552) beside Elias's base spot; on the
   * first visit Elias (varbit 9658 at 2) says his lines, and at their end he follows again.
   */
  function descendToBase(player) {
    player.moveTo(new Location(BASE_ENTRY_LANDING.x, BASE_ENTRY_LANDING.y, 0));
    const first = !hasBit(player, BIT_ENTERED_BASE);
    setBit(player, BIT_ENTERED_BASE);
    setBit(player, BIT_TRAPDOOR_UNLOCKED);
    ensureStage(player, STAGE_ENTERED_BASE);
    syncElias(player);
    if (!first && stageOf(player) !== STAGE_ENTERED_BASE) return;
    afterDialogue(player, () => {
      if (player.isRegistered?.() === false || !questActive(player)) return;
      play(player, ELIAS_CHATHEAD, V_BASE_ENTER);
    });
  }

  function handleTrapdoor(event) {
    const { player } = event;
    const location = event.location;
    if (!location || location.x !== TRAPDOOR_TILE.x || location.y !== TRAPDOOR_TILE.y) return;
    event.handled = true;
    if (!questActive(player)) return;
    if (stageOf(player) >= STAGE_ENTERED_BASE) {
      descendToBase(player);
      return;
    }
    if (trailCount(player) < CLUE_SEQUENCE.length) {
      player.sendMessage("You don't have any reason to go down there yet.");
      return;
    }
    // Elias has to be there to go down, whether the trapdoor is opened yet or not.
    if (!following(player)) {
      play(player, ELIAS_CHATHEAD, V_TRAPDOOR_ALONE);
      return;
    }
    if (trapdoorUnlocked(player)) {
      ensureStage(player, STAGE_TRACK_MAX);
      play(player, ELIAS_CHATHEAD, V_TRAPDOOR_OPEN);
      return;
    }
    if (!hasTrapdoorKey(player)) {
      player.sendMessage("You need the grubby key. Search the plant where you found it.");
      return;
    }
    play(player, ELIAS_CHATHEAD, V_TRAPDOOR);
  }

  /**
   * Curse of Arrav owns the trapdoor object (it replaces the 50689 multiloc with
   * a permanently open 50141 when it installs its world), so a Defender of
   * Varrock player's first descent can land here instead of in handleTrapdoor.
   */
  function handleBaseEnter({ player }) {
    if (!player) return;
    ensureBottleSource(player);
    if (!questActive(player) || hasBit(player, BIT_ENTERED_BASE)) return;
    // Curse of Arrav owns the placed trapdoor and can teleport first. Validate the
    // Defender trail and the real key here too, so a lost key cannot bypass entry.
    if (stageOf(player) < STAGE_TRACK_MAX) {
      if (trailCount(player) < CLUE_SEQUENCE.length) return;
      ensureStage(player, STAGE_TRACK_MAX);
    }
    if (!canEnterBase(player)) return;
    descendToBase(player);
  }

  function crossGate(player, gate2, then) {
    const gate = gate2 ? GATE_2_TILE : GATE_1_TILE;
    const id = gate2 ? GATE_2 : GATE_1;
    const object = api.core.MapObjects.getPrivateArea(player, id, new Location(gate.x, gate.y, 0))
      ?? api.core.MapObjects.getPrivateArea(player, GATE_OPEN, new Location(gate.x - 1, gate.y, 0));
    if (!object) return;
    const from = player.getLocation().clone();
    const destinationX = from.getX() < gate.x ? gate.x : gate.x - 1;
    const area = player.getPrivateArea();
    const request = { player, object, handled: false };
    api.emitCustomEvent("door:open", request);
    if (request.handled && request.crossingAccepted !== false && then) {
      const waitForCrossing = (remaining) => later(player, 1, () => {
        if (!questActive(player) || player.getHitpoints() <= 0 || player.getPrivateArea() !== area) return;
        const at = player.getLocation();
        if (at.getZ() === 0 && at.getY() === gate.y && at.getX() === destinationX) then();
        else if (remaining > 0 && at.getZ() === 0 && at.getY() === gate.y && Math.abs(at.getX() - gate.x) <= 2) waitForCrossing(remaining - 1);
      });
      waitForCrossing(6);
    }
  }

  function gateIdAt(objectId, location) {
    if (objectId === GATE_1 || objectId === GATE_2) return objectId;
    if (objectId !== GATE_OPEN || (location?.z ?? 0) !== 0) return null;
    if (location?.x === GATE_1_TILE.x - 1 && location?.y === GATE_1_TILE.y) return GATE_1;
    if (location?.x === GATE_2_TILE.x - 1 && location?.y === GATE_2_TILE.y) return GATE_2;
    return null;
  }

  function handleGate(event) {
    const { player } = event;
    if (!player) return;
    const objectId = gateIdAt(event.objectId, event.location);
    if (objectId !== GATE_1 && objectId !== GATE_2) return;
    event.handled = true;
    if (!questActive(player)) return;
    const gate2 = objectId === GATE_2;
    const stage = stageOf(player);
    if (gate2 ? stage < STAGE_SECOND_BOTTLES : stage < STAGE_FIRST_BOTTLES) {
      play(player, ELIAS_CHATHEAD, V_GATE);
      return;
    }
    const passedBit = gate2 ? BIT_GATE_2 : BIT_GATE_1;
    if (!hasBit(player, passedBit)) {
      if (player.getInventory().getAmount(BOTTLE_OF_MIST_ITEM) < 3) {
        play(player, ELIAS_CHATHEAD, V_GATE);
        return;
      }
      setBit(player, passedBit);
      // Play first: the transcript's mist conditions read the bottles synchronously.
      play(player, ELIAS_CHATHEAD, V_GATE);
      player.getInventory().deleteNumber(BOTTLE_OF_MIST_ITEM, 3);
      // Capture 1636: both gates return the three empty bottles to the inventory.
      player.getInventory().adds(BOTTLE_ITEM, 3);
      // Recording: the stage moves as the gate absorbs the mist (tick 1612), before the crossing.
      ensureStage(player, gate2 ? STAGE_GATE_2 : STAGE_GATE_1);
      afterDialogue(player, () => {
        if (player.isRegistered?.() === false || !questActive(player)) return;
        // A second toggle before this ran has already crossed and started the scene.
        if (inCutscene(player) || (!gate2 && stageOf(player) >= STAGE_ARRAV)) return;
        crossGate(player, gate2, () => {
          if (gate2) ensureBottleSource(player);
          else if (!inCutscene(player)) playArravScene(player);
        });
      });
      return;
    }
    // Arrav's scene cut short (a closed chat, a logout) plays again from the first gate.
    if (!gate2 && stage < STAGE_SECOND_BOTTLES) {
      if (!inCutscene(player)) {
        ensureStage(player, STAGE_GATE_1);
        playArravScene(player);
      }
      return;
    }
    crossGate(player, gate2);
  }

  /** Recording: Arrav walks up to the player, who stands just west of the first gate. */
  function playArravScene(player) {
    ensureStage(player, STAGE_ARRAV);
    beginScene(player, ARRAV_STAND, ACTORS_ARRAV, CAMERA_ARRAV, "arrav");
    play(player, ARRAV_CUTSCENE, V_ARRAV);
  }

  /**
   * Doors.plugin.js matches the gates by name ("Gate"/Open) and asks via door:toggle
   * before toggling, so the mist cost and cutscene have to run from here. The object
   * hook above stays as a fallback for when the Doors plugin is absent.
   */
  function claimGateToggle(request) {
    if (request.handled) return;
    const { objectId } = request;
    if (objectId === LOCKED_DOOR) {
      request.handled = true;
      if (request.player) play(request.player, ELIAS_CHATHEAD, V_DOOR);
      return;
    }
    if (!gateIdAt(objectId, request.location)) return;
    request.handled = true;
    handleGate(request);
  }

  /**
   * Each balcony plays its cutscene once, from the tile the recording stands the player on;
   * the scene's last line moves the quest on (handleDialogueLine). Afterwards, and for anyone
   * without the quest, the view is the transcript's "not a lot going on down there".
   */
  function handleBalcony(event) {
    const { player, objectId } = event;
    if (!player || !inBase(player)) return;
    if (!BALCONY_1_IDS.has(objectId) && !BALCONY_2_IDS.has(objectId)) return;
    event.handled = true;
    if (inCutscene(player)) return;
    const stage = stageOf(player);
    const first = BALCONY_1_IDS.has(objectId);
    const ready = questActive(player) && (first
      ? stage >= STAGE_ENTERED_BASE && !hasBit(player, BIT_BALCONY_1)
      : stage >= STAGE_GATE_2 && !hasBit(player, BIT_BALCONY_2));
    if (!ready) {
      play(player, ZEMOUREGAL_CUTSCENE, V_BALCONY_1_DONE);
      return;
    }
    if (first) {
      beginScene(player, BALCONY_1_STAND, ACTORS_BALCONY_1, CAMERA_BALCONY_1, "balcony-1");
      ensureStage(player, STAGE_EXPLORING);
      play(player, ZEMOUREGAL_CUTSCENE, V_BALCONY_1);
      return;
    }
    beginScene(player, BALCONY_2_STAND, ACTORS_BALCONY_2, CAMERA_BALCONY_2, "balcony-2");
    play(player, ZEMOUREGAL_CUTSCENE, V_BALCONY_2);
  }

  /** The captured base bottle pickups are normal reusable floor spawns. */
  function bottleRecoveryActive(player) {
    return questActive(player) && stageOf(player) >= STAGE_FIRST_BOTTLES &&
      !hasBit(player, BIT_GATE_2) && stageOf(player) < STAGE_GATE_2;
  }

  function ownBottleSources(player) {
    return (api.getWorld?.()?.getItems?.() ?? []).filter((item) =>
      !item.isPendingRemoval?.() && item.getOwner?.() === player.getUsername() && item.getItem?.()?.getId?.() === BOTTLE_ITEM);
  }

  /**
   * Capture 1636 spawns eight normal single Bottle (28804) floor items. Keep any
   * missing ones present while a gate still needs bottles; they are static,
   * owner-only pickups, not an inventory grant or a total-owned cap.
   */
  function ensureBottleSource(player) {
    if (!bottleRecoveryActive(player) || bottleRespawnPending.has(player)) return;
    const manager = api.getItemOnGroundManager?.();
    if (!manager) return;
    const present = new Set(ownBottleSources(player).map((item) => {
      const at = item.getPosition?.();
      return `${at?.getX?.()},${at?.getY?.()}`;
    }));
    if (present.size > 0) return; // respawning missing ones is the 4-tick task's job
    for (const spawn of BOTTLE_SPAWN_TILES) {
      const ground = manager.registerLocation(player, new Item(BOTTLE_ITEM, 1), new Location(spawn.x, spawn.y, 0));
      if (ground) {
        ground.staticSpawn = true;
        ground.respawnTimer = 4; // capture 1636: picked bottle returns after four ticks
      }
    }
  }

  /** Lifecycle only seeds missing sources; the 4-tick ground respawn handles pickups. */
  function handleBottlePickup(event) {
    const { player, groundItemId, location } = event;
    if (!player || groundItemId !== BOTTLE_ITEM) return;
    if (!BOTTLE_SPAWN_TILES.some((spawn) => spawn.x === location?.x && spawn.y === location?.y)) return;
    bottleRespawnPending.add(player);
    const { CountdownTask, TaskManager } = api.core;
    if (CountdownTask && TaskManager) {
      TaskManager.submit(new CountdownTask(player, 4, () => bottleRespawnPending.delete(player)));
    } else {
      setTimeout(() => bottleRespawnPending.delete(player), 2400);
    }
  }

  function giveBottles(player, bit) {
    if (hasBit(player, bit)) return;
    setBit(player, bit);
    ensureBottleSource(player);
  }

  function handleNpcDeath(event) {
    const { npcId, killer, npc } = event;
    if (!ARMOURED_ZOMBIE_IDS.has(npcId)) return;
    const player = killer?.isPlayer?.() ? killer : null;
    if (!player || !questActive(player) || !inBase(player)) return;
    const stage = stageOf(player);
    if (stage < STAGE_FIRST_BOTTLES || stage >= STAGE_GATE_2) return;
    const at = npc?.getLocation?.() ?? player.getLocation();
    const object = new GameObject(RED_MIST_OBJECT, new Location(at.getX(), at.getY(), at.getZ()), 10, 3, null);
    ObjectManager.register(object, true);
    const spawned = mistObjects.get(player) ?? [];
    spawned.push(object);
    mistObjects.set(player, spawned);
    player.sendMessage("A strange red mist rises from the dying zombie.");
  }

  function clearMistObjects(player) {
    for (const object of mistObjects.get(player) ?? []) ObjectManager.deregister(object, true);
    mistObjects.delete(player);
  }

  function takeMistObject(player, object) {
    const spawned = mistObjects.get(player) ?? [];
    const index = spawned.indexOf(object);
    if (index >= 0) spawned.splice(index, 1);
  }

  function fillBottleFromMist(player, object) {
    if (!questActive(player)) return false;
    const stage = stageOf(player);
    if (stage < STAGE_FIRST_BOTTLES || stage >= STAGE_GATE_2) return false;
    if (!held(player, BOTTLE_ITEM)) {
      player.sendMessage("You need an empty bottle to collect the mist.");
      return true;
    }
    if (player.getInventory().getAmount(BOTTLE_OF_MIST_ITEM) >= 3) {
      player.sendMessage("You already have enough bottles of mist.");
      return true;
    }
    player.getInventory().deleteNumber(BOTTLE_ITEM, 1);
    player.getInventory().adds(BOTTLE_OF_MIST_ITEM, 1);
    ObjectManager.deregister(object, true);
    takeMistObject(player, object);
    player.sendMessage("You fill the bottle with mist.");
    return true;
  }

  /** The base exit ladder; Ladders asks owners before guessing a destination. */
  function handleClimbRequest(request) {
    if (request.objectId !== LADDER_EXIT) return;
    request.handled = true;
    if (!request.player) return;
    api.emitCustomEvent("ladders:climbUp", {
      player: request.player,
      destination: new Location(BASE_EXIT_LANDING.x, BASE_EXIT_LANDING.y, 0),
    });
  }

  // ==========================================================================
  // Library, forge and objects
  // ==========================================================================

  function handleCensus(event) {
    const { player } = event;
    if (!player) return;
    event.handled = true;
    if (!questActive(player)) return;
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_READ_CENSUS, 1);
    sender.sendVarbit(VARBIT_CENSUS_PAGE, censusPage(player));
    sender.sendInterface(CENSUS_INTERFACE);
    if (stageOf(player) >= STAGE_LIST) ensureStage(player, STAGE_CANDIDATES);
  }

  function censusPage(player) {
    return Math.max(0, Math.min(CENSUS_PAGES, Number(player.getAttribute(CENSUS_PAGE_ATTRIBUTE)) || 0));
  }

  function syncCensusPage(player) {
    if (!questActive(player)) player.setAttribute(CENSUS_PAGE_ATTRIBUTE, 0);
    player.getPacketSender().sendVarbit(VARBIT_CENSUS_PAGE, censusPage(player));
  }

  /**
   * Capture 1636: each "Next page" advances dov_censuspage 1-5; the revision 243 run turns back
   * with "Previous page" (ticks 3776, 3784-3790), down to page 1.
   */
  function handleCensusPage(event) {
    const { player } = event;
    if (!player || (event.buttonId >> 16) !== CENSUS_INTERFACE) return;
    event.handled = true;
    if (!questActive(player)) return;
    const page = censusPage(player);
    const next = event.buttonId === CENSUS_PREVIOUS_PAGE_BUTTON ? (page > 1 ? page - 1 : page) : Math.min(CENSUS_PAGES, page + 1);
    if (next === page) return;
    player.setAttribute(CENSUS_PAGE_ATTRIBUTE, next);
    player.getPacketSender().sendVarbit(VARBIT_CENSUS_PAGE, next);
  }

  function handleScrolls(event) {
    const { player } = event;
    if (!player) return;
    event.handled = true;
    if (!questActive(player) || stageOf(player) < STAGE_SHIELD) return;
    play(player, RELDO, V_SCROLLS);
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (!player || !DOV_OBJECT_IDS.has(objectId)) return;
    if (HUNTING_BASE_IDS.has(objectId) || HUNTING_CHILD_IDS.has(objectId)) return handleHunting(event);
    if (TRAPDOOR_OP_IDS.has(objectId)) return handleTrapdoor(event);
    if (objectId === GATE_1 || objectId === GATE_2) return handleGate(event);
    if (BALCONY_1_IDS.has(objectId) || BALCONY_2_IDS.has(objectId)) return handleBalcony(event);
    if (objectId === CENSUS_OBJECT) return handleCensus(event);
    if (objectId === SCROLLS_OBJECT) return handleScrolls(event);
    if (objectId === LOCKED_DOOR) {
      event.handled = true;
      play(player, ELIAS_CHATHEAD, V_DOOR);
      return;
    }
    if (RED_MIST_OBJECT_IDS.has(objectId)) {
      event.handled = true;
      fillBottleFromMist(player, event.object ?? null);
    }
  }

  // Testing note: a modal interface (e.g. 90, opened by ::quest) swallows object and
  // item clicks client-side, so close it before using the barronite on the forge.
  function handleItemOnObject(event) {
    const { player, itemId } = event;
    if (!player) return;
    if (RED_MIST_OBJECT_IDS.has(event.objectId)) {
      event.handled = true;
      if (itemId === BOTTLE_ITEM) fillBottleFromMist(player, event.object ?? null);
      return;
    }
    if (itemId !== IMBUED_BARRONITE_ITEM) return;
    const resolved = objectResolvedId(event);
    if (resolved !== SACRED_FORGE_OBJECT && event.objectId !== SACRED_FORGE_MULTI) return;
    event.handled = true;
    if (!questActive(player) || stageOf(player) < STAGE_RAMARNO || stageOf(player) >= STAGE_DREAM) return;
    if (inCutscene(player)) return;
    // The barronite is spent when the dream ends (36), so a dream cut short keeps it.
    startDream(player);
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(CHAOS_CORE_ITEM) || !pair.has(BARRONITE_DEPOSIT_ITEM)) return;
    event.handled = true;
    if (!questActive(player) || stageOf(player) < STAGE_RAMARNO) return;
    if (held(player, IMBUED_BARRONITE_ITEM)) return;
    player.getInventory().deleteNumber(CHAOS_CORE_ITEM, 1);
    player.getInventory().deleteNumber(BARRONITE_DEPOSIT_ITEM, 1);
    player.getInventory().adds(IMBUED_BARRONITE_ITEM, 1);
    play(player, RAMARNO, V_IMBUE);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(KEY_ATTRIBUTE);
  api.persistAttribute(DESCENDANT_ATTRIBUTE);
  api.persistAttribute(SCHEMA_ATTRIBUTE, 0);
  api.persistAttribute(CENSUS_PAGE_ATTRIBUTE, 0);
  api.persistAttribute(FOLLOWING_ATTRIBUTE, 0);
  for (const bit of VARBIT_TRAIL) api.persistAttribute(`quest.defender_of_varrock.trail.${bit}`);

  quest = registerQuest(api, {
    key: "defender_of_varrock",
    name: "Defender of Varrock",
    varpId: VARP_DOV,
    varbitId: VARBIT_DOV,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.SMITHING.getIndex(), amount: 15000, label: "Smithing" },
      { skillId: Skill.HUNTER.getIndex(), amount: 15000, label: "Hunter" },
    ],
    otherRewards: [
      "Access to Zemouregal's Base",
      "5 Kudos and an antique lamp from Historian Minas",
    ],
    buildJournal,
    onReward: grantReward,
  });
  invasion.init(api, {
    quest,
    STAGE_DREAM,
    STAGE_INVASION,
    STAGE_CUTSCENE,
    ensureStage,
    play,
    ELIAS_CHATHEAD,
    inCutscene,
  });

  function readElders(event) {
    if (event.itemId !== LIST_OF_ELDERS_ITEM) return;
    event.handled = true;
    event.player.getPacketSender()
      .sendString((203 << 16) | 2, "... and so, the Council of Avarrocka gathered to discuss the matter of Arrav. There was Tarrlo Remanis, Khom Prysin, Dathero Raispher, Marv Halen, Ramone Ravitz and Laris Gontamue. It was clear to all that the dream was the most dire of signs. Something had to be done about it...")
      .sendInterface(203);
  }

  require("./Base.DefenderOfVarrock")(api, { stageOf, inCutscene, minimumStage: STAGE_FIRST_BOTTLES });
  api.onItemAction("List of elders", { Read: readElders });
  api.onInterfaceActionClick(holdFadeContinue);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onGroundItemPickup(handleBottlePickup);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:action", showItemBox);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("ladders:climb", handleClimbRequest);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction("Elias White", { "Talk-to": talkToElias });
  api.onNpcInteraction("Captain Rovin", { "Talk-to": talkToRovin });
  api.onNpcInteraction("Reldo", { "Talk-to": talkToReldo });
  api.onNpcInteraction("Ramarno", { "Talk-to": talkToRamarno });
  api.onNpcInteraction("Dimintheis", { "Talk-to": talkToDimintheis });
  api.onNpcInteraction("King Roald", { "Talk-to": talkToRoald });
  api.onNpcInteraction("Sir Prysin", { "Talk-to": talkToPrysin });
  api.onNpcInteraction("Aeonisig Raispher", { "Talk-to": talkToAeonisig });
  api.onNpcInteraction("Horvik", { "Talk-to": talkToHorvik });
  api.onNpcInteraction("Romeo", { "Talk-to": talkToRomeo });
  api.onNpcInteraction("Curator Haig Halen", { "Talk-to": talkToHaig });
  api.onNpcInteraction("Queen Ellamaria", { "Talk-to": talkToEllamaria });
  api.onNpcInteraction("Ambassador Ferrnook", { "Talk-to": talkToFerrnook });
  api.onObjectInteraction(handleObjectInteraction);
  api.onInterfaceActionButton([CENSUS_NEXT_PAGE_BUTTON, CENSUS_PREVIOUS_PAGE_BUTTON], handleCensusPage);
  api.onCustomEvent("door:toggle", claimGateToggle);
  api.onCustomEvent("player:world-input", holdSceneInput);
  api.onItemOnObject(handleItemOnObject);
  api.onItemOnItem(handleItemOnItem);
  api.onNpcDeath(handleNpcDeath);
  api.onZoneEnter(BASE_ZONE, handleBaseEnter);
  api.onZoneExit(TRACKING_ZONE, handleTrackingExit);
  invasion.attach(api);
  api.onZoneExit(BASE_ZONE, handleBaseExit);
};
