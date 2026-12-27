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
 * and RuneLite Quest Helper for the route; ids from the cache gameval dump. The invaded
 * palace monk's overhead shouts are rsprox recording 1636 (rev 226, ticks 3647-3707).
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
 * - until the second balcony's cutscene the base is the player's own copy, and the cutscenes
 *   play in copies with the recording's choreography (Scenes.DefenderOfVarrock.js);
 * - the red mist is captured object 50690, spawned where an armoured zombie dies; using an
 *   empty bottle on it consumes the object and fills the bottle. The captured base bottle
 *   spawns are normal reusable ground pickups. Both gates return the three empty bottles;
 * - Curse of Arrav replaces the trapdoor multiloc 50689 with a permanently open 50141 and
 *   owns its clicks, so a Defender of Varrock descent can be its teleport: handleBaseEnter
 *   (a base-zone hook) then runs the stage transition;
 * - the post-quest Elias lives in Curse of Arrav: varbit 9658 is 5 (the oasis) after completion,
 *   6 (the heist), 5 again and 7 (gone) as that quest goes on (eliasAfterQuest);
 * - the Dimintheis branches that depend on Family Pest read that quest's own state;
 * - prerequisites are enforced: 55 Smithing, 52 Hunter, Shield of Arrav (either gang),
 *   Temple of Ikov, Below Ice Mountain, Family Crest, Garden of Tranquillity, What Lies
 *   Below, Romeo & Juliet and Demon Slayer. Members gating is the quest list's job.
 */
module.exports = function registerDefenderOfVarrockQuest(api) {
  const {
    Animation,
    Graphic,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectDefinition,
    ObjectIdentifiers,
    ObjectManager,
    Skill,
  } = api.core;
  const { loadTranscripts, registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { createScenes } = require("./Scenes.DefenderOfVarrock");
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
  const CURSE_OF_ARRAV_KEY = "curse_of_arrav";
  const CURSE_ELIAS_DEPARTS = 42; // its "Elias departs."
  const CURSE_CAUGHT = 52; // from the heart on: Zemouregal has caught the player (53)
  const CURSE_ELIAS_RETURNS = 56; // he brings the player back to the oasis after the heist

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
  const VIS_OASIS = 5; // coa_elias_white_oasis (14123), The Curse of Arrav's
  const VIS_HEIST = 6; // coa_elias_white_base (14124), the same
  const VIS_DEPARTED = 7;
  const VARP_FOLLOWER = 447; // follower_npc = id << 16 | index, -1 for none
  const FOLLOWER_LEASH = 12;
  // The invaded palace's own people (spawned in npc-spawns.json at the copy's tiles).
  const DOV_ROVIN = 12627;
  const DOV_RELDO = 12626;
  const DOV_ELLAMARIA = 12624;
  const DOV_FERRNOOK = 12623;
  const DOV_ROALD = 12621;
  const DOV_AEONISIG = 12620;
  const DOV_PRYSIN = 12622;
  const DOV_CHAOS_MONK = 12618; // dov_chaosmonk, the invaded palace's Monk of Zamorak
  // Recording 1636 (rev 226): he shouts a random "upon arrival" line overhead every 12 ticks
  // (ticks 3647, 3659, 3671, 3683, 3695, 3707), repeats allowed.
  const MONK_SHOUT_TICKS = 12;
  const ROVIN = NpcIdentifiers.CAPTAIN_ROVIN; // 5085 (upstairs, 3204,3496,2)
  const RELDO = NpcIdentifiers.RELDO; // 4242 (library, 3209,3495)
  const RAMARNO = NpcIdentifiers.RAMARNO_2; // 10684 (Talk-to + Exchange)
  const RAMARNO_ENTRANCE = NpcIdentifiers.RAMARNO_3; // 10685 (Talk-to)
  const DIMINTHEIS = NpcIdentifiers.DIMINTHEIS; // 4984
  const DIMINTHEIS_CUTSCENE = NpcIdentifiers.DIMINTHEIS_2; // 12629 (chathead)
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
  const GATE_1 = ObjectIdentifiers.GATE_290; // 50149 at 3536,4571
  const GATE_2 = ObjectIdentifiers.GATE_291; // 50150 at 3540,4597
  const BALCONY_1_IDS = new Set([ObjectIdentifiers.BALCONY, ObjectIdentifiers.BALCONY_2]); // 50154/50155
  const BALCONY_2_IDS = new Set([ObjectIdentifiers.BALCONY_5, ObjectIdentifiers.BALCONY_6]); // 50159/50160
  const LADDER_EXIT = ObjectIdentifiers.LADDER_445; // 50143 at 3559,4552
  const CENSUS_OBJECT = ObjectIdentifiers.VARROCK_CENSUS; // 50116, also in the invaded library
  const SCROLLS_OBJECT = ObjectIdentifiers.SCROLLS_5; // 50118, the invaded library (3920,4968)
  const LOCKED_DOOR = 50152; // the base's north-east door (3576,4604), answered on door:toggle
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
    ...BALCONY_1_IDS,
    ...BALCONY_2_IDS,
    CENSUS_OBJECT,
    SCROLLS_OBJECT,
    ...RED_MIST_OBJECT_IDS,
  ]);

  const TRAPDOOR_TILE = { x: 3343, y: 3515 };
  const BASE_ENTRY_LANDING = { x: 3560, y: 4552 };
  const BASE_EXIT_LANDING = { x: 3342, y: 3515 }; // recording: the ladder jumps to (3342,3515)
  const BASE_ELIAS_TILE = { x: 3560, y: 4551 };
  const PALACE_UPSTAIRS_STAND = { x: 3203, y: 3495, z: 2 };
  const DREAM_THEATRE_STAND = { x: 2081, y: 5344, z: 1 };
  const DREAM_RETURN_STAND = { x: 2958, y: 5809, z: 0 };
  /** Ticks from a fade out to the move behind it (recording ticks 2102-2105, 4297-4300). */
  const FADE_TICKS = 3;
  // Recording ticks 258-260 and 276-278: the player bends over a clue (seq 5216,
  // hunting_searching_bushes) and its answer comes two ticks later.
  const INSPECT_SEQ = 5216;
  const INSPECT_TICKS = 2;
  // Recording tick 1612: the gate takes the mist with sound 2419 (unlock).
  const GATE_UNLOCK_SOUND = 2419;
  // Recording tick 4208: spotanim 2656 (dov_dimintheis_receive_shield_spotanim) on Dimintheis
  // and sound 6847 with "You pass the shield to Dimintheis...".
  const SHIELD_RESPONDS_SPOTANIM = 2656;
  const SHIELD_RESPONDS_SOUND = 6847;
  // Recording tick 3751: Read opens interface 203 (trail_cluetext) with the list on component 2.
  const LIST_INTERFACE = 203;
  const LIST_TEXT = "... and so, the Council of Avarrocka gathered to discuss the matter of Arrav. There was Tarrlo Remanis, "
    + "Khom Prysin, Dathero Raispher, Marv Halen, Ramone Ravitz and Laris Gontamue. It was clear to all that the dream "
    + "was the most dire of signs. Something had to be done about it...";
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
    ACTION_DREAM_END,
    ...CANDIDATE_PASS.keys(),
    ACTION_SHIELD_GIVEN_1,
    ACTION_SHIELD_GIVEN_2,
    ACTION_SHIELD_GIVEN_3,
    ACTION_SHIELD_GIVEN_4,
    ACTION_CUTSCENE_1,
    ACTION_CUTSCENE_2,
    ACTION_COMPLETE,
    ACTION_SCROLLS_FOUND,
    ACTION_SHIELD_PASSED,
    ACTION_ELIAS_DEPARTS,
  ]);

  // Dialogue lines whose follow-up the transcript does not spell out as an
  // action step (bottle hand-outs and the Reldo lead).
  const LINE_EXPLORING = "Then let's look around and find out!";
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
  /** The base's copy and the cutscenes (Scenes.DefenderOfVarrock.js), made at registration. */
  let scenes;
  const followerByPlayer = new Map();
  const dialogueContext = new WeakMap();
  /** Players bent over a clue of the trail (the two ticks before its answer). */
  const inspecting = new WeakSet();
  // Climbing the exit ladder: the ticks in which the base's zone hook must not open a new copy.
  const climbingOut = new WeakSet();
  const CLIMB_OUT_TICKS = 4;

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

  /** In the base: the player's own copy of it, or the real map's (after the second balcony). */
  function inBase(player) {
    if (scenes.inBase(player)) return true;
    return inRealBase(player);
  }

  function inRealBase(player) {
    const location = player.getLocation();
    return (
      location.getX() >= BASE_ZONE.minX &&
      location.getX() <= BASE_ZONE.maxX &&
      location.getY() >= BASE_ZONE.minY &&
      location.getY() <= BASE_ZONE.maxY
    );
  }

  /** The base is the player's own copy from the first descent until the second balcony's cutscene. */
  function baseIsCopy(player) {
    return questActive(player) && stageOf(player) < STAGE_PALACE;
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

  /** `npc`, the NPC talked to, reaches the dialogue's action events (Dimintheis's spotanim). */
  function play(player, npcId, variant, select, npc = null) {
    dialogueContext.set(player, { npcId, variant });
    return startTranscript(api, player, npcId, PAGE, variant, select, npc);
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
    if (quest.isComplete(player)) return eliasAfterQuest(player);
    const stage = stageOf(player);
    if (stage < STAGE_FOLLOWING) return VIS_INN;
    if (stage < STAGE_ENTERED_BASE) return following(player) ? VIS_FOLLOWING : VIS_INN;
    if (stage < STAGE_EXPLORING) return VIS_BASE;
    if (stage < STAGE_FIRST_BOTTLES) return following(player) ? VIS_FOLLOWING : VIS_BASE;
    if (stage < STAGE_PALACE) return VIS_DEPARTED;
    if (stage < STAGE_UPSTAIRS) return VIS_PALACE;
    if (stage < STAGE_ELIAS_DEPARTS) return VIS_UPSTAIRS;
    return VIS_OASIS;
  }

  /**
   * Where The Curse of Arrav has him: the Uzer Oasis until "Elias departs." (its stage 42), then the
   * heist, nowhere from Zemouregal's catching the player on, the oasis again after the rescue (Quest Helper: "Talk to Elias to finish the quest." at
   * 3505,3037), and nowhere once it is complete ("I intend to go to ground for this one."). In the rsprox
   * recordings all 88 accounts that had finished it have 7, and 120 of 122 that had not started it have 5.
   */
  function eliasAfterQuest(player) {
    const curse = { player, key: CURSE_OF_ARRAV_KEY, stage: 0, complete: false };
    api.emitCustomEvent("quest:is-complete", curse);
    if (curse.complete) return VIS_DEPARTED;
    api.emitCustomEvent("quest:get-stage", curse);
    if (curse.stage < CURSE_ELIAS_DEPARTS || curse.stage >= CURSE_ELIAS_RETURNS) return VIS_OASIS;
    return curse.stage < CURSE_CAUGHT ? VIS_HEIST : VIS_DEPARTED;
  }

  function syncElias(player) {
    const vis = eliasVis(player);
    player.getPacketSender().sendVarbit(VARBIT_ELIAS_VIS, vis);
    if (vis === VIS_FOLLOWING && !scenes.inCutscene(player)) placeFollower(player);
    else removeFollower(player);
  }

  function ownsFollowerSlot(player) {
    const current = player.getPacketSender().getVarp?.(VARP_FOLLOWER);
    const id = (current ?? -1) >>> 16;
    return current === undefined || current === -1 || current === 0 || id === ELIAS_FOLLOWER || id === 65535;
  }

  /**
   * The follower is spawned beside the player (the recording spawns it at the inn Elias's tile)
   * and runs to keep up, as the recording's does (its steps are run steps whenever the player's are).
   */
  function placeFollower(player) {
    if (!ownsFollowerSlot(player)) {
      player.setAttribute(FOLLOWING_ATTRIBUTE, 0);
      removeFollower(player);
      player.getPacketSender().sendVarbit(VARBIT_ELIAS_VIS, eliasVis(player));
      return;
    }
    let npc = followerByPlayer.get(player);
    const at = player.getLocation();
    // One left behind by a ladder, a teleport or the base's copy is replaced, not dragged across.
    if (npc?.isRegistered?.() &&
        (!nearTile(npc.getLocation(), { x: at.getX(), y: at.getY() }, FOLLOWER_LEASH) || npc.getLocation().getZ() !== at.getZ())) {
      npc.setFollowing(null);
      api.removeNpc(npc);
      npc = null;
    }
    if (!npc?.isRegistered?.()) {
      npc = api.spawnNpc({ id: ELIAS_FOLLOWER, x: at.getX() + 1, y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
      if (!npc) return;
      npc.setMovementSteps?.(2);
      scenes.adopt(player, npc);
      followerByPlayer.set(player, npc);
      watchFollower(player, npc);
    }
    if (!ownsFollowerSlot(player)) return;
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
      if (!ownsFollowerSlot(player)) {
        setFollowing(player, false);
        return;
      }
      if (eliasVis(player) !== VIS_FOLLOWING) {
        removeFollower(player);
        return;
      }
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

  function inCutscene(player) {
    return scenes.inCutscene(player);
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
      // An old save left in the invaded palace's copy: upstairs. A finale cut short comes back at
      // Dimintheis, who plays it again; Rovin also finishes the quest from here.
      if (invasion.inCopy(player)) moveTo(player, PALACE_UPSTAIRS_STAND);
    }
    // A dream cut short by a logout: back to the forge, where the barronite starts it again.
    if (stageOf(player) < STAGE_DREAM && inDreamTheatre(player)) moveTo(player, DREAM_RETURN_STAND);
    invasion.placeOnLogin(player);
    // A save from the end of the dream that logged out in the palace has not arrived yet (38).
    if (stageOf(player) === STAGE_DREAM && invasion.inCopy(player)) later(player, 1, () => invasion.arrive(player));
    // Elias follows in the base only inside its copy, which a logout leaves by the trapdoor.
    if (following(player) && stageOf(player) >= STAGE_ENTERED_BASE) player.setAttribute(FOLLOWING_ATTRIBUTE, 0);
    // A save from before the base was a copy, logged out on the real map's base.
    if (baseIsCopy(player) && stageOf(player) >= STAGE_ENTERED_BASE && inRealBase(player)) {
      const at = player.getLocation();
      scenes.enterBase(player, [at.getX(), at.getY(), 0]);
    }
    syncElias(player);
    sendTrailVarbits(player);
    sendCandidateVarbits(player);
    syncCensusPage(player);
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    removeFollower(player);
    player.getPacketSender().sendCameraReset();
  }

  function handleStageChanged(event) {
    if (event.key === CURSE_OF_ARRAV_KEY && event.player && quest.isComplete(event.player)) return syncElias(event.player);
    if (event.key !== "defender_of_varrock" || !event.player) return;
    if (!questActive(event.player)) syncCensusPage(event.player);
    syncElias(event.player);
  }

  /**
   * In the base Elias follows only until the first balcony (18); leaving the copy before then
   * (the ladder, a teleport, a death) leaves him at his spot by the ladder, where he joins the
   * player again.
   */
  function leftBase(player, logout) {
    removeFollower(player);
    if (following(player) && stageOf(player) >= STAGE_ENTERED_BASE) player.setAttribute(FOLLOWING_ATTRIBUTE, 0);
    if (!logout) syncElias(player);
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
    // In the base's copy his tile is read as the real map's.
    const location = npc?.getLocation?.() ? scenes.source(player, npc.getLocation()) : null;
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

  /**
   * The invaded palace's Monk of Zamorak shouts one of his random "upon arrival" overhead
   * lines on his own (recording 1636, ticks 3647-3707, every 12 ticks), whether or not anyone
   * talks to him; he has no Talk-to option. The lines are the variant's, played overhead rather
   * than through the dialogue manager.
   */
  let monkShoutLinesCache = null;
  function monkShoutLines() {
    if (monkShoutLinesCache) return monkShoutLinesCache;
    const variant = loadedVariant(`${V_ARRIVAL}monk-of-zamorak`) ?? [];
    const random = variant.find((step) => step?.type === "random");
    monkShoutLinesCache = (random?.options ?? []).map((option) => option.steps?.[0]?.text).filter(Boolean);
    return monkShoutLinesCache;
  }

  function shoutMonk() {
    const lines = monkShoutLines();
    if (!lines.length) return;
    for (const npc of api.core.World.getActiveNpcsForUpdate()) {
      if (npc?.getId?.() !== DOV_CHAOS_MONK || !npc.isRegistered?.()) continue;
      npc.forceChat?.(lines[Math.floor(Math.random() * lines.length)]);
    }
  }

  function startMonkShouts() {
    const { Task, TaskManager } = api.core;
    TaskManager.submit(new (class extends Task {
      constructor() { super(MONK_SHOUT_TICKS, null, false); }
      execute() { shoutMonk(); }
    })());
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
      play(player, event.npcId, V_DIMINTHEIS_CUTSCENE, undefined, event.npc);
      return true;
    }
    if (stage >= STAGE_DIMINTHEIS) {
      play(player, event.npcId, V_DIMINTHEIS, undefined, event.npc);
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
    if (value.startsWith(LINE_EXPLORING)) {
      event.after = () => {
        ensureStage(player, STAGE_EXPLORING);
        setFollowing(player, true);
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
    setBit(player, BIT_BOTTLES_1);
  }

  /** What follows a cutscene once its fade has gone: Ramarno's question, Rovin's report. */
  function afterScene(player, kind) {
    syncElias(player);
    if (kind === "dream") {
      play(player, RAMARNO, V_DREAM, (steps) => steps.slice(steps.findIndex((step) => step.id === ACTION_DREAM_END) + 1));
    } else if (kind === "finale") {
      play(player, ROVIN, V_FINISH);
    }
  }

  /**
   * "You head upstairs with Elias." and "Elias departs." (recording ticks 2102-2106 and
   * 4297-4301): the box shows without its continue as the screen fades out, `behind` happens
   * three ticks later and the box gains its continue as the screen fades back in, so the next
   * line cannot be reached while the screen is dark (issue 7614 point 10).
   */
  function fadeBehindBox(event, behind) {
    const { player } = event;
    event.box = { statement: true, holdTicks: FADE_TICKS + 1 };
    scenes.fade(player, true);
    later(player, FADE_TICKS, () => behind());
    later(player, FADE_TICKS + 1, () => scenes.fade(player, false));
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
        fadeBehindBox(event, () => {
          moveTo(player, PALACE_UPSTAIRS_STAND);
          ensureStage(player, STAGE_UPSTAIRS);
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
        event.npc?.performGraphic?.(new Graphic(SHIELD_RESPONDS_SPOTANIM));
        player.getPacketSender().sendSound(SHIELD_RESPONDS_SOUND, 1, 0);
        return;
      case ACTION_CUTSCENE_1:
      case ACTION_CUTSCENE_2:
        ensureStage(player, STAGE_CUTSCENE);
        afterDialogue(player, () => { if (questActive(player)) scenes.playFinale(player); });
        return;
      case ACTION_ELIAS_DEPARTS:
        fadeBehindBox(event, () => ensureStage(player, STAGE_ELIAS_DEPARTS));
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
        // Recording ticks 3746-3751: the quest moves on when the list is read, not when it is found.
        return;
      default:
        return;
    }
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
    if (inspecting.has(player)) return;
    const clue = huntingBaseId(event);
    inspecting.add(player);
    player.performAnimation(new Animation(INSPECT_SEQ));
    // Keyed on its own object: a cancel of the player's tasks must not leave the guard set.
    const { CountdownTask, TaskManager } = api.core;
    TaskManager.submit(new CountdownTask({}, INSPECT_TICKS, () => {
      inspecting.delete(player);
      if (player.isRegistered?.() === false) return;
      if (questActive(player) && stageOf(player) >= STAGE_FOLLOWING && stageOf(player) < STAGE_ENTERED_BASE) inspectClue(player, clue);
    }));
  }

  function inspectClue(player, clue) {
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
    if (baseIsCopy(player)) {
      // The follower joins the copy when syncElias places him again below.
      removeFollower(player);
      scenes.enterBase(player);
    } else {
      player.moveTo(new Location(BASE_ENTRY_LANDING.x, BASE_ENTRY_LANDING.y, 0));
    }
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
    if (!player || scenes.inBase(player) || climbingOut.has(player)) return;
    if (!questActive(player)) return;
    if (hasBit(player, BIT_ENTERED_BASE)) {
      // Back down by a way that is not ours (Curse of Arrav's trapdoor): into the copy, on the same tile.
      if (baseIsCopy(player)) {
        const at = player.getLocation();
        removeFollower(player);
        scenes.enterBase(player, [at.getX(), at.getY(), 0]);
        syncElias(player);
      }
      return;
    }
    // Curse of Arrav owns the placed trapdoor and can teleport first. Validate the
    // Defender trail and the real key here too, so a lost key cannot bypass entry.
    if (stageOf(player) < STAGE_TRACK_MAX) {
      if (trailCount(player) < CLUE_SEQUENCE.length) return;
      ensureStage(player, STAGE_TRACK_MAX);
    }
    if (!canEnterBase(player)) return;
    descendToBase(player);
  }

  /**
   * The mist gates (recording ticks 1612-1615 and 1938-1940). A gate is locked until its three
   * bottles of mist are carried up to it: it takes the mist (the stage, the message, sound 2419)
   * and opens. Opening is Doors.plugin.js's walk-through (inviswall on the gate's tile, the open
   * leaf 50147 on the tile west, sound 71, shut two ticks later), so this only says whether the
   * gate stays shut. Two ticks after the first gate first opens the screen fades for Arrav's scene.
   */
  function gateStaysShut(player, gate2) {
    // Wiki: after the quest the gates are passed without more mist.
    if (quest.isComplete(player)) return false;
    if (!questActive(player) || inCutscene(player)) return true;
    const stage = stageOf(player);
    if (gate2 ? stage < STAGE_SECOND_BOTTLES : stage < STAGE_FIRST_BOTTLES) {
      play(player, ELIAS_CHATHEAD, V_GATE);
      return true;
    }
    const passedBit = gate2 ? BIT_GATE_2 : BIT_GATE_1;
    if (!hasBit(player, passedBit)) {
      if (player.getInventory().getAmount(BOTTLE_OF_MIST_ITEM) < 3) {
        play(player, ELIAS_CHATHEAD, V_GATE);
        return true;
      }
      setBit(player, passedBit);
      // Play first: the transcript's mist conditions read the bottles synchronously.
      play(player, ELIAS_CHATHEAD, V_GATE);
      player.getInventory().deleteNumber(BOTTLE_OF_MIST_ITEM, 3);
      // Capture 1636: both gates return the three empty bottles to the inventory.
      player.getInventory().adds(BOTTLE_ITEM, 3);
      // Recording: the stage moves as the gate absorbs the mist (tick 1612), before the crossing.
      ensureStage(player, gate2 ? STAGE_GATE_2 : STAGE_GATE_1);
      player.getPacketSender().sendSound(GATE_UNLOCK_SOUND, 1, 0);
    }
    // Arrav's scene follows the first gate, and plays again from it if it was cut short (a logout).
    if (!gate2 && stageOf(player) < STAGE_SECOND_BOTTLES) {
      later(player, 2, () => {
        if (questActive(player) && stageOf(player) < STAGE_SECOND_BOTTLES && !inCutscene(player)) scenes.playArrav(player);
      });
    }
    return false;
  }

  /**
   * Doors.plugin.js owns the gates' Open and asks here first (door:toggle): a request left
   * unhandled opens the gate.
   */
  function claimGateToggle(request) {
    if (request.handled) return;
    const { objectId } = request;
    if (objectId === LOCKED_DOOR) {
      // The Curse of Arrav's Base key opens it, never during this quest.
      const inner = { player: request.player, opens: false };
      if (request.player && !questActive(request.player)) api.emitCustomEvent("curse-of-arrav:inner-door", inner);
      if (inner.opens) return;
      request.handled = true;
      if (request.player) play(request.player, ELIAS_CHATHEAD, V_DOOR);
      return;
    }
    if (objectId !== GATE_1 && objectId !== GATE_2) return;
    if (!request.player || gateStaysShut(request.player, objectId === GATE_2)) request.handled = true;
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
    const ready = questActive(player) && scenes.inBase(player) && (first
      ? stage >= STAGE_ENTERED_BASE && !hasBit(player, BIT_BALCONY_1)
      : stage >= STAGE_GATE_2 && !hasBit(player, BIT_BALCONY_2));
    if (!ready) {
      play(player, ZEMOUREGAL_CUTSCENE, V_BALCONY_1_DONE);
      return;
    }
    if (first) {
      ensureStage(player, STAGE_EXPLORING);
      scenes.playBalcony1(player);
      return;
    }
    scenes.playBalcony2(player);
  }

  function handleNpcDeath(event) {
    const { npcId, killer, npc } = event;
    if (!ARMOURED_ZOMBIE_IDS.has(npcId)) return;
    scenes.zombieDied(npc);
    const player = killer?.isPlayer?.() ? killer : null;
    if (!player || !questActive(player) || !scenes.inBase(player)) return;
    const stage = stageOf(player);
    if (stage < STAGE_FIRST_BOTTLES || stage >= STAGE_GATE_2) return;
    scenes.mist(player, npc?.getLocation?.() ?? player.getLocation(), RED_MIST_OBJECT);
    player.sendMessage("A strange red mist rises from the dying zombie.");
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
    if (!scenes.takeMist(player, object) && object) ObjectManager.deregister(object, true);
    player.sendMessage("You fill the bottle with mist.");
    return true;
  }

  /** The base exit ladder; Ladders asks owners before guessing a destination. */
  function handleClimbRequest(request) {
    if (request.objectId !== LADDER_EXIT) return;
    request.handled = true;
    if (!request.player) return;
    // Out of the copy first: the climb starts from the real map's ladder. That tile is in the
    // base's zone, so the zone hook is told not to open a new copy under the climb.
    const climber = request.player;
    climbingOut.add(climber);
    later(climber, CLIMB_OUT_TICKS, () => climbingOut.delete(climber));
    scenes.leaveBase(climber);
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
    if (BALCONY_1_IDS.has(objectId) || BALCONY_2_IDS.has(objectId)) return handleBalcony(event);
    if (objectId === CENSUS_OBJECT) return handleCensus(event);
    if (objectId === SCROLLS_OBJECT) return handleScrolls(event);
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
    scenes.playDream(player);
  }

  /**
   * Reading the list (recording ticks 3750-3751): the page opens and, the first time, the
   * quest moves to 44.
   */
  function readList(event) {
    const { player } = event;
    if (!player) return false;
    if (questActive(player) && stageOf(player) >= STAGE_SHIELD) ensureStage(player, STAGE_LIST);
    player.getPacketSender().sendInterface(LIST_INTERFACE).sendString(LIST_TEXT, (LIST_INTERFACE << 16) | 2);
    return true;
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
    otherRewards: ["Zemouregal's Base Access"],
    rewardOrder: ["other", "xp"], // rsprox_transcripts/226/1636.txt tick 57277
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
  scenes = createScenes(api, {
    PAGE,
    V_BALCONY_1,
    V_ARRAV,
    V_BALCONY_2,
    V_DREAM,
    V_ARMY,
    STAGE_FIRST_BOTTLES,
    STAGE_SECOND_BOTTLES,
    STAGE_PALACE,
    BOTTLE_ITEM,
    stageOf,
    leftBase,
    beforeScene: removeFollower,
    afterScene,
    finishBalcony1: finishFirstBalcony,
    startArrav: (player) => ensureStage(player, STAGE_ARRAV),
    finishArrav: (player) => ensureStage(player, STAGE_SECOND_BOTTLES),
    finishBalcony2: (player) => {
      setBit(player, BIT_BALCONY_2);
      ensureStage(player, STAGE_PALACE);
    },
    // The barronite is spent when the dream ends (36), so a dream cut short keeps it.
    finishDream: (player) => {
      if (stageOf(player) < STAGE_DREAM && held(player, IMBUED_BARRONITE_ITEM)) player.getInventory().deleteNumber(IMBUED_BARRONITE_ITEM, 1);
      ensureStage(player, STAGE_DREAM);
    },
    finishFinale: (player) => ensureStage(player, STAGE_VICTORY),
  });

  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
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
  api.onItemAction("List of elders", { Read: readList });
  api.onItemOnObject(handleItemOnObject);
  api.onItemOnItem(handleItemOnItem);
  api.onNpcDeath(handleNpcDeath);
  api.onZoneEnter(BASE_ZONE, handleBaseEnter);
  api.onZoneExit(TRACKING_ZONE, handleTrackingExit);
  invasion.attach(api);
  api.onServerStartup(startMonkShouts);
};
