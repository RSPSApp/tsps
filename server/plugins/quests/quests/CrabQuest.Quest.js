/**
 * Crab Quest (members).
 *
 * The words come from the "Crab Quest" transcript page (OSRS Wiki); the places, ids, order and
 * timing from two full live runs: rsprox local 1003242 (revision 243, ticks 637-5073) and
 * 20261103T014803-ee79c12 (local 1002457, revision 241). A tick below 5100 is the first one's, a later one the second's.
 *
 * Stages (varbit 15842 "crab_main", varp 5739 bits 0-5), as live sends them and as
 * Quest Helper's loadSteps keys on them:
 *   0 not started, 5 drank from the bottle, 10/15/20 the crab's explanation,
 *   25 gathering shells, 30 seven shells handed in, 35/37 gathering the flotsam,
 *   40 instrument made, 45 instrument handed in, 47 instrument tuned and recruiting,
 *   50 the band is complete, 55 dance lesson, 60 ceremony, 63 complete.
 *
 * The bottle (loc 62438) is the only quest loc in the real map. Drinking from it puts the
 * player into a private copy of Dognose Island (Dream.CrabQuest.js), where live adds the
 * crab, the flotsam, the shells, the drums and the recruit scenery for the owner only.
 * Drinking again inside wakes the player on the real beach with progress kept; the dream's
 * "headache" (no boats, no teleports, no chest) is the instance. The dance lesson plays in the
 * dream (Dance.CrabQuest.js); the ceremony is its own instance (Ceremony.CrabQuest.js) and the
 * player wakes on the beach when it ends. ShellCollection.CrabQuest.js has the shells one can
 * play, Journal.CrabQuest.js the journal.
 *
 * Gaps: logout or death inside the dream wakes the player on the beach (TSPS policy: neither
 * capture shows it). A conversation closed halfway goes on from its stage (Ours). The crab
 * dance is not a quest reward: charting the Wintumber monument while ashore unlocks it, and the
 * dance conditions follow that unlock. The requirement refusal is a plain system message
 * because the transcript has none.
 */
module.exports = function registerCrabQuestQuest(api) {
  const {
    Animation,
    Graphic,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    Skill,
  } = api.core;
  const { questClosed, completionScrollKey, loadTranscripts, registerQuest, refreshQuestList, startTranscript } =
    require("../QuestRuntime");
  const { startDialogue } = require("../../npcs/NpcDialogues.plugin.js");
  const { createQuestScenes } = require("../QuestScenes");
  const Scenes = createQuestScenes(api);
  const Dream = require("../crab/Dream.CrabQuest")(api, { onLeave: dreamClosed, onTick: dreamTick });
  const Ceremony = require("../crab/Ceremony.CrabQuest")(api);
  const Dance = require("../crab/Dance.CrabQuest")(api, { Dream, Scenes, flyPenguin, restart: restartVariant, onReturn: syncDream, onEnd: askForHelp });
  const Shells = require("../crab/ShellCollection.CrabQuest")(api);
  const buildCrabQuestJournal = require("../crab/Journal.CrabQuest");
  // The chathead animation of every captured line, and the heads and side that differ from the speaker's usual ones.
  const CHATHEADS = require("../crab/data/chatheads.json");
  // The ceremony variant hands over to the captured cutscene at this message.
  const CEREMONY_START_STEP = "dTDVEF";
  const CEREMONY_VARIANT = "crab-rave-the-ceremony";

  // The bottle's sips (transcript message ids): the first, back to reality, back to the dream,
  // and each one's "...and immediately black out." that the instance change hangs on.
  const FIRST_BLACKOUT_STEP = "Cc5OQV";
  const REALITY_BLACKOUT_STEP = "51SJsJ";
  const DREAM_BLACKOUT_STEP = "H_lEXB";
  const BLACKOUT_TEXT = "...and immediately black out.";
  const BOTTLE_VARIANTS = new Map([
    [FIRST_BLACKOUT_STEP, "drinking-from-bottle"],
    [REALITY_BLACKOUT_STEP, "drinking-from-bottle-drinking-from-the-bottle-again-to-go-back-to-reality"],
    [DREAM_BLACKOUT_STEP, "drinking-from-bottle-drinking-from-the-bottle-again-to-go-back-to-the-dream"],
  ]);
  // "Against your better judgement..." and the messages of waking up: spam messages, as live types them.
  const SIP_STEPS = new Set(["A8M5CK", "_Hk79X", "ON9Mp-"]);
  const WAKE_STEPS = new Set(["AZhYMo", "4v4afK"]);
  const SECOND_DOSE_STEP = "ZzrmY3";
  const SIP_ANIMATION = 14510;
  const FALL_ANIMATION = 836; // human_death
  // Capture ticks after the sip: black-out message and fade 2, instance 4, fade-in with the
  // dizzy spotanim 9, getting up 13, the first line 14.
  const BLACKOUT_DELAY = 2;
  const INSTANCE_DELAY = 2;
  const FADE_IN_DELAY = 5;
  const GET_UP_DELAY = 4;
  const RESUME_DELAY = 1;
  const DIZZY_GRAPHIC = 245; // stunned_thieving, height 124
  const DIZZY_HEIGHT = 124;
  const GET_UP_ANIMATION = 7330; // human_death_reverse
  const BEACH_TILE = { x: 3056, y: 2639 }; // where the ceremony ends, and a session that ended in the dream
  const CRAB_NET_VARBIT = 15888; // "crab_net": the player brought a net of their own
  const DREAM_BOAT_REFUSAL =
    "The headache from drinking from the bottle on the beach makes it difficult to find your boat. You feel that swigging from that bottle again would fix it.";
  const DREAM_TELEPORT_REFUSAL =
    "The headache from drinking from the bottle stops you from remembering how to teleport. Drinking from the bottle again may help with this.";

  const STAGE_VERSION_ATTRIBUTE = "crab-quest:stage-version";
  const STAGE_VERSION = 2;
  const PAGE = "Crab Quest";

  // The values live sends and Quest Helper's loadSteps use (CrabQuest capture):
  // intro 5/10/15/20, shells 25, instrument 30/35/37/40, recruiting 45/47,
  // ceremony 50/55/60, complete 63. The old 0-8 ladder never matched the varbit.
  const STAGE_VARBIT = 15842; // "crab_main"
  const CRAB_SEASHELL_VARBIT = 15844; // "crab_seashell_1"..'_7'
  const CRAB_FLOATSAM_HIDDEN_VARBIT = 15852; // 0..3, 3 = no floatsam left
  const CRAB_BANDMATE_VARBIT = 15853; // "crab_bandmate_1"..'_11'
  const CRAB_SHY_VARBIT = 15865; // 1 = met/blushing, 2 = scuttered away
  const CRAB_KICKED_PENGUIN_VARBIT = 15867;
  const CRAB_INSTANCE_VARBIT = 15868;
  const CRAB_RECRUITED_BANDMATE_VARBIT = 15869; // "crab_recruited_bandmate_1"..'_11'
  const CRAB_GIRL_CONFUSION_VARBIT = 15866;
  const CRAB_PARTIAL_COMPLETE_VARBIT = 15881;
  const CRAB_TOLD_COMMOTION_VARBIT = 15882;
  const CRAB_TOLD_GIRL_VARBIT = 15883;
  const CRAB_TOTAL_COMPLETE_VARBIT = 15884;
  // crab_bassname (varp 5739 bits 6-7): the name the player gave the instrument, in the
  // options' order (capture tick 6209: "A disaster." is sub=1 and sets 1). crab_bass (varp
  // 5741 bits 0-7) is crab_main + 64 * crab_bassname, as live sends it at every stage change
  // (ticks 5953-7046: 45 -> 109 with the name, then 111, 114, 119, 124, 127). Its value
  // dresses the bass loc 62459 beside the practising crab (cache: Thing 62455, Disaster
  // 62458, Bass guitar 62456, Banjo 62457), so without it the crab has no instrument.
  const CRAB_BASSNAME_VARBIT = 15843;
  const CRAB_BASS_VARBIT = 15887;
  const INSTRUMENT_NAME_VALUES = new Map([["disaster", 1], ["bass", 2], ["banjo", 3]]);
  const STAGE_NOT_STARTED = 0;
  const STAGE_START = 5;
  const STAGE_LEARN = 10;
  const STAGE_STORY = 15;
  const STAGE_PLEA = 20;
  const STAGE_SHELLS = 25;
  const STAGE_INSTRUMENT = 30;
  const STAGE_MATERIALS = 35;
  const STAGE_MATERIALS_READY = 37;
  const STAGE_INSTRUMENT_MADE = 40;
  const STAGE_RECRUITING = 45;
  const STAGE_TUNING = 47;
  const STAGE_ALL_LEADERS = 50;
  const STAGE_DANCE_READY = 55;
  const STAGE_CEREMONY = 60;
  const STAGE_COMPLETE = 63;

  const SAILING_REQUIREMENT = 40;
  const FISHING_REQUIREMENT = 30;
  const WOODCUTTING_LEADER_REQUIREMENT = 75;
  const ALL_LEADER_COUNT = 11;
  const SIX_LEADER_COUNT = 6;
  const REQUIREMENTS_MESSAGE =
    "You need a Sailing level of 40, a Fishing level of 30 and Pandemonium completed to start this quest.";

  // Spawn the cache's raw parents; their stage varbit transform selects the
  // visible/content child. 16469 covers stages 5-40 (16471/16472), 16470 covers
  // 45-60 (16473/16474); 16471/16474 remain the dialogue-head ids.
  const MAIN_CRAB_RAW_NPC_ID = 16469; // crab_maincrab
  const MAIN_CRAB_PRACTISING_RAW_NPC_ID = 16470; // crab_maincrab_practising
  const MAIN_CRAB_NPC_ID = NpcIdentifiers.CRAB_9; // 16471, "Crab", Talk-to
  const MAIN_CRAB_END_NPC_ID = 16474; // captured crab_maincrab_end, Talk-to in the dance/ceremony scene
  const SHY_CRAB_NPC_ID = 16484; // crab_shycrab parent, multinpc Crab
  const BAND_CRAB_NPC_ID = 16483; // resolved crab_bandcrab transform (QH/capture chathead)
  const SHY_CRAB_CONTENT_ID = BAND_CRAB_NPC_ID;
  const PENGUIN_CRAB_NPC_ID = NpcIdentifiers.CRAB_18; // 16485, "'Crab'"
  // Raw packet ids and every cache-resolved content id for the main crab.
  const MAIN_CRAB_NPC_IDS = new Set([
    MAIN_CRAB_RAW_NPC_ID,
    MAIN_CRAB_PRACTISING_RAW_NPC_ID,
    16472, // blushing (stage 20)
    16473, // practising (stage 45)
    MAIN_CRAB_NPC_ID,
    MAIN_CRAB_END_NPC_ID,
  ]);
  const CRAB_NPC_IDS = new Set([...MAIN_CRAB_NPC_IDS, PENGUIN_CRAB_NPC_ID, BAND_CRAB_NPC_ID, SHY_CRAB_NPC_ID]);
  // Interface 216 slot 54 (cache enum 1001 -> sprite 5248) is the real Sit emote;
  // the capture's op=1 plays emote_sit_loop 10061.
  const SIT_EMOTE_SLOT = 54;
  // The coax: Sit next to the hiding place sends "And now, you wait..." as a game message, and the
  // "A crab appears!" box opens 4, 8 or 12 ticks later (1003242 has 4, 8 and 12, 1002457 12) and 20 by
  // the magic tree, which the Wiki says "will take considerably longer". Ours: an even chance of each.
  const SIT_WAIT_TEXT = "And now, you wait...";
  const SIT_WAITS = [4, 8, 12];
  const MAGIC_TREE_SIT_WAITS = [20];
  // The recruits' narration is a message box: every one the capture has (ticks 6215-6519:
  // the appearances, the too-scared line, the western palm's claw-clicking, the scutters) is
  // type=mesbox, and "And now, you wait..." is the one game message among them. Ours: the
  // lines no recording reached ("The crab pokes at your foot." ...) follow them.
  const RECRUIT_APPEARS_TEXT = "A crab appears!";
  const PENGUIN_APPEARS_TEXT = "A 'crab' appears!";
  // The crab that comes out is added on its spot's tile (`crabTile`) as the box opens, and the
  // player steps beside it when the box is continued. Ours: the one spot no recording has a tile
  // for adds it on the player's own tile.
  // The penguin's exit (capture ticks 6266-6277): the player kicks it as "Likewise!" is
  // continued; next tick it flies 20 tiles north into the sea; the tick after, crab_kicked_penguin
  // is set; ten ticks after that the real crab appears.
  const PENGUIN_KICK_STEP = "S6fPkj";
  const PENGUIN_KICK_ANIMATION = 423; // human_unarmedkick
  const PENGUIN_KICK_SOUND = 2565;
  const PENGUIN_FLY_PROJECTILE = 4022; // crab_flyingpenguin
  const PENGUIN_FLY_CYCLES = 250;
  const PENGUIN_FLY_ANGLE = 35;
  const PENGUIN_FLY_TILES = 20;
  const PENGUIN_SPLASH_GRAPHIC = 68; // watersplash
  const PENGUIN_FLY_SOUND = 12111;
  const PENGUIN_SPLASH_SOUND = 2496;
  const PENGUIN_SPLASH_SOUND_DELAY = 220;
  const PENGUIN_CRAB_DELAY = 11;
  const KICKED_PENGUIN_ATTRIBUTE = "quest.crab_quest.kicked-penguin";
  // The shy crab's narration, also message boxes (capture ticks 6228, 6238, 6250).
  const SHY_CRAB_OUT_STEP = "shy-crab-out";
  const SHY_CRAB_OUT_TEXT = "A crab comes out shyly.";
  const SHY_CRAB_BLUSH_TEXT = "The crab appears to turn bright red.";
  const SHY_CRAB_SCUTTER_TEXT = "The crab scutters away.";
  const SHY_CRAB_GONE_TEXT = "The crab that was in this tree has wandered off.";
  // A crab scuttering off: a 15-cycle fade out as the line before is continued, the rest a tick later.
  const SCUTTER_FADE_CYCLES = 15;
  const SCUTTER_DELAY = 1;
  // The band at practice: every crab plays every five ticks, counted from its own arrival.
  const PRACTICE_TICKS = 5;
  const CRAB_PRACTICE_ANIMATION = 14501; // horror_crab_dance
  const BAND_PRACTICE_ANIMATIONS = [1312, 1313]; // horror_crab_attack, horror_crab_defend
  const CRAB_NAME = "Crab";
  const PENGUIN_NAME = "'Crab'";
  // The dream's one floatsam: its multi parent and the forms crab_floatsam_hidden picks.
  // crab_flotsam_multi (crab_floatsam_multi 16478 in the revision 241 capture); its
  // crab_floatsam_hidden varbit picks the form.
  const FLOATSAM_RAW_NPC_ID = 16820;
  const FLOATSAM_NPC_IDS = new Set([
    // Rev 242 renamed Floatsam (16475-16478) to Flotsam under new ids; the multi parent's
    // crab_floatsam_hidden form is one of these.
    FLOATSAM_RAW_NPC_ID, // 16820, crab_flotsam_multi
    NpcIdentifiers.FLOTSAM, // 16817, "Net"
    NpcIdentifiers.FLOTSAM_2, // 16818
    NpcIdentifiers.FLOTSAM_3, // 16819
  ]);

  // Items from the 2026 quest, absent from the generated ItemIdentifiers.
  const SHELL_ITEM_IDS = [34575, 34576, 34577, 34578, 34579, 34580, 34581];
  const BAD_SHELL_ITEM_IDS = [34582, 34583];
  const ALL_SHELL_ITEM_IDS = [...SHELL_ITEM_IDS, ...BAD_SHELL_ITEM_IDS];
  const SHELL_COUNT = SHELL_ITEM_IDS.length;
  const PLANK_ITEM_ID = 34584; // Weathered rosewood plank
  const BARREL_ITEM_ID = 34585; // Battered barrel
  const BOWSTRING_ITEM_ID = 34586; // Sea-soaked bowstring
  const INSTRUMENT_ITEM_ID = 34587; // Instrument
  const SHELL_COLLECTION_ITEM_ID = 34589; // Shell collection
  const COMPLETION_SCROLL_GROUP = 153; // questscroll
  const COMPLETION_JINGLE = 152; // quest complete 1 (rsprox local 1003242, tick 4894)
  /** The player's first line in the dream. */
  const FIRST_WORDS = "I feel like I've just been kicked off Entrana.";
  const BIG_FISHING_NET_ITEM_ID = ItemIdentifiers.BIG_FISHING_NET; // 305
  const LYRE_ITEM_ID = ItemIdentifiers.LYRE; // 3689
  const ENCHANTED_LYRE_ITEM_IDS = new Set([
    ItemIdentifiers.ENCHANTED_LYRE, // 3690
    ItemIdentifiers.ENCHANTED_LYRE_1_, // 3691
    ItemIdentifiers.ENCHANTED_LYRE_2_, // 6125
    ItemIdentifiers.ENCHANTED_LYRE_3_, // 6126
    ItemIdentifiers.ENCHANTED_LYRE_4_, // 6127
  ]);

  // Objects from the 2026 quest, absent from the generated ObjectIdentifiers (capture gamevals).
  const CRAB_BOTTLE_RAW_OBJECT_ID = 62438; // crab_bottle_multi; cache shows 62439/62440
  const CRAB_BOTTLE_OBJECT_ID = 62439; // "Bottle", Drink
  const CRAB_BOTTLE_POST_OBJECT_ID = 62440; // "Bottle", Reminisce
  const CRAB_PALM_OBJECT_ID = 62470; // crab_palm_update01, Investigate
  const CRAB_PALM_2_OBJECT_ID = 62471; // crab_palm_update02
  const CRAB_PALM_3_OBJECT_ID = 62472; // crab_palm_update03 (the shy crab's palm is one)
  const CRAB_MAGIC_TREE_OBJECT_ID = 62473; // crab_magictree, Investigate
  const CRAB_MAGIC_TREE_NOOP_OBJECT_ID = 62474; // crab_magictree_noop, before recruiting
  const CRAB_TREE_OBJECT_ID = 62475; // crab_avium_tree_1
  const CRAB_TREE_2_OBJECT_ID = 62476; // crab_avium_tree_2
  const CRAB_PLANT_OBJECT_ID = 62477; // crab_groundcover_plant4_withered
  const CRAB_BUSH_OBJECT_ID = 62478; // crab_enakh_leaflessbush

  // crab_maincrab 16469 until the instrument is handed in, then crab_maincrab_practising 16470.
  // Until then he wanders between 3054,2635 and 3058,2639 (ticks 643-1849).
  const MAIN_CRAB_TILE = { x: 3056, y: 2637, face: [3056, 2636], wanderRadius: 2 };
  const MAIN_CRAB_PRACTISING_TILE = { x: 3056, y: 2637, face: [3057, 2638] };
  const SHY_CRAB_TILE = { x: 3045, y: 2653 };
  const SHY_CRAB_RELOCATED_TILE = { x: 3055, y: 2650 };
  const NET_TILE = { x: 3061, y: 2646 };
  // The flotsam moves between these every 391-559 ticks (654-4908), with two splashes at the tile it leaves.
  const FLOATSAM_TILES = [[3048, 2632], [3051, 2632], [3053, 2632], [3057, 2633]];
  const FLOATSAM_STAY_TICKS = [390, 560];
  const FLOATSAM_SWIM_SOUND = 2601; // fish_swim
  const FLOATSAM_SWIM_RADIUS = 5;
  // A shell taken is back on its tile 20 ticks later (or 40, or 60: ticks 1049, 1327, 1455, 1499, 6095); a good one
  // only when the player no longer holds it.
  const SHELL_RESPAWN_TICKS = 20;
  // Each shell item's tile, in ALL_SHELL_ITEM_IDS order (capture obj_add_specific).
  const SHELL_TILES = [
    { x: 3059, y: 2648 }, // crab_shell_1
    { x: 3044, y: 2652 }, // crab_shell_2
    { x: 3051, y: 2634 }, // crab_shell_3
    { x: 3036, y: 2643 }, // crab_shell_4
    { x: 3050, y: 2655 }, // crab_shell_5
    { x: 3063, y: 2642 }, // crab_shell_6
    { x: 3040, y: 2636 }, // crab_shell_7
    { x: 3048, y: 2645 }, // crab_shell_bad1
    { x: 3055, y: 2654 }, // crab_shell_bad2
  ];
  // The dream's own locs from the moment it is built: three invisible markers, the seven
  // shell, bass and drum multilocs the crab's varbits dress, and the magic tree without ops.
  const DREAM_LOCS = [
    { id: 13723, x: 3059, y: 2639, shape: 22 }, { id: 13723, x: 3061, y: 2644, shape: 22 },
    { id: 13723, x: 3055, y: 2635, shape: 22 },
    { id: 62442, x: 3057, y: 2637 }, { id: 62444, x: 3057, y: 2638 }, { id: 62446, x: 3056, y: 2638 },
    { id: 62454, x: 3056, y: 2636 }, { id: 62448, x: 3055, y: 2638 }, { id: 62450, x: 3055, y: 2637 },
    { id: 62452, x: 3055, y: 2636 },
    { id: 62459, x: 3056, y: 2637, rotation: 3 }, // crab_bass_multi_quest
    { id: 62468, x: 3056, y: 2639, rotation: 3 }, { id: 62469, x: 3057, y: 2639, rotation: 3 },
    { id: 62466, x: 3054, y: 2637, rotation: 2 }, { id: 62467, x: 3054, y: 2638, rotation: 2 },
  ];
  const MAGIC_TREE_NOOP_LOC = { id: CRAB_MAGIC_TREE_NOOP_OBJECT_ID, x: 3043, y: 2640, rotation: 1 };
  // Practice tiles: six captured recruits (bandmates 3, 4, 5, 7, 10, 11), and the five other
  // tiles the complete band takes at stage 50, in bandmate order for the rest.
  const BANDMATE_PRACTICE_TILES = [
    [3057, 2637], [3057, 2638], [3056, 2638], [3055, 2638], [3055, 2637], [3056, 2636],
    [3055, 2636], [3054, 2637], [3054, 2638], [3056, 2639], [3057, 2639],
  ];

  // Message step ids that mean "this crab joined the practice" and its bit.
  const JOINED_STEP_BITS = new Map([
    ["5WiO-g", 1 << 0], // magic tree
    ["OrHsAs", 1 << 1], // palm south of the magic tree
    ["uxsvrh", 1 << 2], // quiz tree, "101"
    ["NQTJwM", 1 << 2], // quiz tree, "210"
    ["pyykYg", 1 << 2], // quiz tree, "I don't know"
    ["XBEBvy", 1 << 3], // western-most palm
    ["XffNTB", 1 << 4], // palm directly east
    ["MVf-5E", 1 << 5], // palm directly north-east
    ["yUuVKM", 1 << 6], // northern-most palm ("'Crab'" penguin)
    ["nJXHcW", 1 << 7], // north-western-most tree
    ["ByoUzK", 1 << 8], // plant
    ["UtfH3c", 1 << 9], // western bush
    ["beb_BL", 1 << 10], // eastern bush ("Dipper")
  ]);

  // Quest Helper's bandmate numbering (bandmate_1..11) in this file's join-bit
  // order: crabOne palm, crabTwo east bush, crabThree NW palm, crabFour plant,
  // crabFive western palm, crabSix magic tree, crabSeven penguin palm,
  // crabEight west bush, crabNine avium tree, crabTen north avium, crabEleven
  // east palm.
  const BANDMATE_JOIN_BITS = [
    1 << 1, 1 << 10, 1 << 5, 1 << 8, 1 << 3, 1 << 0,
    1 << 6, 1 << 9, 1 << 2, 1 << 7, 1 << 4,
  ];
  const PENGUIN_JOIN_BIT = 1 << 6; // northern-most palm ("'Crab'" penguin)
  const QUIZ_JOIN_BIT = 1 << 2; // tree north-west of the magic tree
  const RED_SHELL_JOIN_BIT = 1 << 5; // palm directly north-east: "the crab at the red shell", "girl"
  const COCONUT_JOIN_BIT = 1 << 7; // north-western-most tree: "the crab playing coconut next to me"
  const PLANT_JOIN_BIT = 1 << 8;

  // Talk-to on a recruited crab at practice: the Wiki transcript's "talking to the crab at
  // practice" line for its hiding place, by join bit. A crab at practice that the player did
  // not recruit (the band completed by waiting) answers with the main crab's conversation and
  // chathead instead (capture tick 6547: bandmate 8 at 3054,2637 at stage 50).
  const PRACTICE_VARIANTS = new Map([
    [1 << 0, "crab-hunting-investigating-the-magic-tree-talking-to-the-crab-at-practice"],
    [1 << 1, "crab-hunting-investigating-the-palm-south-of-the-magic-tree-talking-to-the-crab-at-practice"],
    [1 << 2, "crab-hunting-investigating-the-tree-north-west-of-the-magic-tree-talking-to-the-crab-at-practice"],
    [1 << 3, "crab-hunting-investigating-the-western-most-palm-talking-to-the-crab-at-practise"],
    [1 << 4, "crab-hunting-investigating-the-palm-directly-east-of-the-western-most-palm-talking-to-the-crab-at-practise"],
    [1 << 5, "crab-hunting-investigating-the-palm-directly-north-east-of-the-western-most-palm-talking-to-the-crab-at-practise"],
    [1 << 6, "crab-hunting-investigating-the-northern-most-palm-talking-to-the-crab-at-practice"],
    [1 << 7, "crab-hunting-investigating-the-north-western-most-tree-talking-to-the-crab-at-practise"],
    [1 << 8, "crab-hunting-investigating-the-plant-talking-to-the-crab-at-practise"],
    [1 << 9, "crab-hunting-investigating-the-western-bush-talking-to-the-crab-at-practise"],
    [1 << 10, "crab-hunting-investigating-the-eastern-bush-talking-to-the-crab-at-practise"],
  ]);
  // The shy crab once she has scuttered to the chest (Wiki transcript).
  const SHY_CRAB_CHEST_VARIANT =
    "crab-hunting-investigating-the-palm-directly-north-of-the-magic-tree-talking-to-the-crab-next-to-the-chest";

  const MAGIC_TREE_STEP = "5WiO-g";
  const DIPPER_STEP = "beb_BL";
  const KID_CRAB_STEP = "ByoUzK";
  const CRAB_VOICE_TRAILS_STEP = "Rp9LU6";
  const INSTRUMENT_GIVEN_STEP = "YAKnYw";
  const INSTRUMENT_ONE_NOTE_STEP = "IJKINA";
  const INSTRUMENT_TUNED_STEP = "zUZGcG";
  const DANCE_BEGINS_STEP = "uZozUI";
  const DANCE_ENDS_STEP = "UOa-Sd";
  const CEREMONY_COMPLETE_STEP = "Wk9imR";
  const COLLECTION_FOUND_STEP = "J10uT1";
  const COLLECTION_HINT_STEP = "JKrIn7";
  const NEXT_SHELL_STEP = "crab-next-shell";
  const SHELL_REACTION_STEP = "crab-shell-reaction";
  const DUPLICATE_SHELLS_BRANCH = "fP3Phx";
  const HAND_IN_INSTRUMENT_VARIANT = "making-the-string-instrument-handing-in-the-instrument";
  const COMMOTION_VARIANT = "crab-hunting-talking-to-the-main-crab-before-finding-the-penguin";
  const GIRL_LEADERS_VARIANT = "crab-hunting-returning-to-the-main-crab-before-finding-the-main-crab-s-crush";
  const EVERY_LEADER_VARIANT = "crab-hunting-after-finding-every-crab-to-join-practise";
  const BAND_COMPLETE_VARIANT = `${EVERY_LEADER_VARIANT}-talking-to-the-main-crab`;
  const SIX_LEADERS_VARIANT = "crab-hunting-after-finding-all-six-leaders-to-join-practise";

  const DISASTER_NAME = "A disaster.";
  const BASS_NAME = "A bass.";
  const BANJO_NAME = "I don't actually know.";
  /** The quiz crab's answers, had from the crab on the beach after failing the quiz (ticks 3089-3094). */
  const QUIZ_HINT_STEPS = [
    { player: "Actually, I need a bit of help convincing one of the crabs. Could you remind me a little bit about the ceremony?" },
    { type: "line", speaker: CRAB_NAME, text: "Alright. Every year we have a ceremony where we go to the beach, perform a dance and find a mate. During those, ceremonial leaders play the ceremonial rhythm. Every 100 years, the ceremony is bigger." },
    { player: "Great! And for no reason whatsoever, can you remind me how to count?" },
    { type: "message", id: "crab-quiz-look", text: "The crab gives you a look." },
    { type: "line", speaker: CRAB_NAME, text: "1, 2, 3, 10, 11, 12, 13, 20, 21..." },
    { player: "Thank you!" },
  ];

  const SHY_CRAB_ATTRIBUTE = "crab-quest:shy-met"; // legacy boolean, migrated to progress
  const SHY_CRAB_PROGRESS_ATTRIBUTE = "crab-quest:shy-progress";
  const SHY_CRAB_HIDDEN = 0;
  const SHY_CRAB_FOUND = 1;
  const SHY_CRAB_BLUSHING = 2;
  const SHY_CRAB_SCUTTERED = 3;
  const SHY_CRAB_BLUSH_STEP = "shy-crab-blush";
  const SHY_CRAB_SCUTTER_STEP = "shy-crab-scutter";
  // Captured CrabQuest.txt conversation; blush and scutter are the only native
  // 15865 transitions (0->1 mid-conversation, 1->2 after the last line).
  const SHY_CRAB_LINES = [
    { player: "Hey there! I'm looking for ceremonial leaders to help my friend on the beach." },
    { npc: "Oh. Sorry. You've come to the wrong crab!" },
    { player: "How comes?" },
    { npc: "First, I'm a girl and girls are never ceremonial leaders. Besides, I get very nervous standing in front of others... I'm afraid to mess up." },
    { player: "What if you do? Messing up is a part of life. You fall and pick yourself back up again." },
    { npc: "I know that, and yet I can't help it. I have this uneasy feeling that I don't belong... But I just really want to be accepted." },
    { player: "I hear you." },
    { npc: "If only I could be more like..." },
    { type: "message", id: SHY_CRAB_BLUSH_STEP, text: "" },
    { npc: "You see, there's this one crab... He's kind and funny... and handsome! When he's around I feel like everything is going to be okay. But unfortunately, I can't even look at him!" },
    { player: "Why not?" },
    { npc: "For a start. I... get all red. In fact I get all red just thinking about him!" },
    { npc: "It's really confusing how he makes me feel at ease yet so nervous at the same time. If I was a ceremonial leader and I spotted him... I would mess up for sure." },
    { npc: "No, the only way I can ever look at him is to steal some side glances..." },
    { player: "Wait. Since you walk sideways, which way IS a side glance?" },
    { npc: "The way I'm walking! Which means if I try to walk towards him, I can't even look where I'm going!" },
    { npc: "So I look at him from afar when he doesn't know I'm around. Yet among a thousand crabs on the beach, he's the only one I see." },
    { player: "Awww. I don't know which crab is the one that caught your eye, but you obviously like him. Hey, maybe he's a ceremonial leader this year?" },
    { npc: "I already can't handle how awesome he is. If he was a ceremonial leader as well, how could I possibly approach him? I already can't!" },
    { player: "I clearly can't convince you to join, but the leaders will be practising on the beach if you wanted to check in advance whether the crab of your dreams will be playing." },
    { player: "And if he is, that might be your chance! Who knows! Maybe 'that crab you can't look at' only wants one thing: for you to look at him!" },
    { npc: "Very unlikely! But maybe I will take a peek. The good thing about being pessimistic is that you're happy when you're wrong!" },
    { type: "message", id: SHY_CRAB_SCUTTER_STEP, text: "" },
  ];

  const DONE_JOINED_VARIANT = "crab-hunting-investigating-a-tree-plant-or-bush-after-the-crab-goes-to-practice";
  const WHILE_OUT_VARIANT = "crab-hunting-investigating-a-tree-plant-or-bush-while-the-crab-is-out";
  const NEED_NET_TEXT = "You need a big net to gather items from this flotsam.";
  const NO_SPACE_TEXT = "You can't carry any more flotsam.";
  const NOTHING_LEFT_TEXT = "There is nothing left here.";
  const CRAFT_MESSAGE_TEXT = "You fashion a makeshift string instrument out of the flotsam.";
  const SHELL_COLLECTION_RECOVERY_TEXT =
    "As you look at the bottle, you notice familiar shells nearby. You collect them.";
  const REMINISCE_TEXT = "The bottle is empty... You feel a sense of longing.";
  const COLLECTION_HELD_TEXT = "You already have a collection of shells in your inventory.";
  const COLLECTION_HINT_TEXT =
    "If lost, you can collect your shell collection from the bottle, here, on Dognose Island.";
  const COLLECTION_NO_SPACE_TEXT = "You don't have enough inventory space to collect your shells."; // Ours
  const DUPLICATE_SHELL_TEXT = "Actually, I've already got that one. You can keep it.";
  const PICK_UP_ANIMATION = 6840;
  const WAKE_ANIMATION = 4191; // quest_lunar_stand_from_face_down
  const WAKING_ANIMATIONS = [4713, 857, 2113]; // with the player's three closing lines
  const CRAFT_SOUND = 3768;
  const HAND_OVER_BOX_DELAY = 4;
  const NEED_MATERIALS_TEXT =
    "To make a string instrument, you'll also need a sound box to amplify the sound and a frame or fretboard to tense the string.";

  const RECRUITED_ATTRIBUTE = "quest.crab_quest.recruited";
  const SCARED_ATTRIBUTE = "quest.crab_quest.scared";
  const MET_ATTRIBUTE = "quest.crab_quest.met";
  const SHELLS_HANDED_ATTRIBUTE = "quest.crab_quest.shells-handed";
  const SHELLS_HANDED_MASK_ATTRIBUTE = "crab-quest:shells-handed-mask";
  const NET_PICKED_ATTRIBUTE = "quest.crab_quest.net-picked";
  const OWN_NET_ATTRIBUTE = "crab-quest:own-net";
  const QUIZ_FAILED_ATTRIBUTE = "crab-quest:quiz-failed";
  const TOLD_COMMOTION_ATTRIBUTE = "crab-quest:told-commotion";
  const TOLD_GIRLS_ATTRIBUTE = "crab-quest:told-girls";
  const MATERIALS_FISHED_ATTRIBUTE = "quest.crab_quest.materials-fished"; // legacy: all three caught
  const FLOATSAM_CAUGHT_ATTRIBUTE = "crab-quest:floatsam-caught"; // 0..3, crab_floatsam_hidden
  // "Wait for leaders to turn up.": the rest of the band joins (live sets every bandmate bit).
  const BAND_COMPLETE_ATTRIBUTE = "crab-quest:band-complete";
  // Set while the player is in the dream or the ceremony, so a session that ends without a
  // normal logout (a crash, a restart) still logs back in on the real beach.
  const IN_INSTANCE_ATTRIBUTE = "crab-quest:in-instance";
  const INSTRUMENT_MADE_ATTRIBUTE = "quest.crab_quest.instrument-made";
  const INSTRUMENT_NAME_ATTRIBUTE = "quest.crab_quest.instrument-name";
  const MAGIC_TREE_MET_ATTRIBUTE = "quest.crab_quest.magic-tree-met";
  const DIPPER_MET_ATTRIBUTE = "quest.crab_quest.dipper-met";
  const KID_CRAB_MET_ATTRIBUTE = "quest.crab_quest.kid-crab-met";
  // crab_girl_confusion: the plant crab mistaken for the red-shell crab, its "First time" practice talk.
  const PLANT_PRACTICE_TALKED_ATTRIBUTE = "quest.crab_quest.plant-practice-talked";

  // Correct shell item -> the transcript message the crab hands it over with.
  const SHELL_MESSAGE_VARIANTS = new Map([
    [34575, "handing-in-seashells-large-rose-shell"],
    [34576, "handing-in-seashells-black-and-white-shell"],
    [34577, "handing-in-seashells-vivid-orange-shell"],
    [34578, "handing-in-seashells-bright-yellow-shell"],
    [34579, "handing-in-seashells-exotic-looking-shell"],
    [34580, "handing-in-seashells-unassuming-cream-shell"],
    [34581, "handing-in-seashells-tiny-white-shell"],
  ]);
  const SHELL_REACTION_VARIANTS = [
    "handing-in-seashells-first-correct-shell",
    "handing-in-seashells-second-correct-shell",
    "handing-in-seashells-third-correct-shell",
    "handing-in-seashells-fourth-correct-shell",
    "handing-in-seashells-fifth-correct-shell",
    "handing-in-seashells-sixth-correct-shell",
  ];
  const LAST_SHELL_VARIANT = "handing-in-seashells-last-correct-shell";

  const MATERIAL_ITEM_IDS = new Set([PLANK_ITEM_ID, BARREL_ITEM_ID, BOWSTRING_ITEM_ID]);

  /**
   * The investigation spots, with the loc live adds there once recruiting starts (capture
   * tick 6215: id, tile and rotation). `first` is the "too scared" line (missing when the crab
   * comes straight out), `variant` is the conversation, and `joinBit` marks a spot whose end
   * message recruits a band member. A spot with `first` needs the Sit coax: any tile beside the loc
   * counts (besideSpot). `crabTile` is where live adds the crab that comes out (see showRecruit). The order is the saved SCARED/MET bit order: keep it.
   */
  const SPOTS = [
    {
      objectId: CRAB_MAGIC_TREE_OBJECT_ID, x: 3043, y: 2640, rotation: 1,
      crabTile: { x: 3042, y: 2639 },
      first: "crab-hunting-investigating-the-magic-tree",
      variant: "crab-hunting-investigating-the-magic-tree-sitting-by-the-magic-tree",
      joinBit: 1 << 0,
    },
    {
      objectId: CRAB_PALM_OBJECT_ID, x: 3042, y: 2637, rotation: 0,
      crabTile: { x: 3041, y: 2637 },
      first: "crab-hunting-investigating-the-palm-south-of-the-magic-tree",
      variant: "crab-hunting-investigating-the-palm-south-of-the-magic-tree-sitting-by-the-palm",
      joinBit: 1 << 1,
    },
    {
      objectId: CRAB_PALM_OBJECT_ID, x: 3038, y: 2637, rotation: 1,
      crabTile: { x: 3038, y: 2638 },
      variant: "crab-hunting-investigating-the-palm-south-west-of-the-magic-tree",
    },
    {
      objectId: CRAB_TREE_OBJECT_ID, x: 3036, y: 2644, rotation: 2,
      crabTile: { x: 3038, y: 2644 },
      first: "crab-hunting-investigating-the-tree-north-west-of-the-magic-tree",
      variant: "crab-hunting-investigating-the-tree-north-west-of-the-magic-tree-sitting-by-the-palm",
      joinBit: 1 << 2,
    },
    {
      objectId: CRAB_PALM_2_OBJECT_ID, x: 3037, y: 2647, rotation: 2,
      crabTile: { x: 3037, y: 2646 }, // capture tick 6507
      variant: "crab-hunting-investigating-the-western-most-palm",
      joinBit: 1 << 3,
    },
    {
      objectId: CRAB_PALM_3_OBJECT_ID, x: 3039, y: 2647, rotation: 0,
      crabTile: { x: 3040, y: 2647 }, // capture tick 6486
      variant: "crab-hunting-investigating-the-palm-directly-east-of-the-western-most-palm",
      joinBit: 1 << 4,
    },
    {
      objectId: CRAB_PALM_OBJECT_ID, x: 3040, y: 2649, rotation: 3,
      crabTile: { x: 3041, y: 2649 }, // capture tick 6473
      variant: "crab-hunting-investigating-the-palm-directly-north-east-of-the-western-most-palm",
      joinBit: 1 << 5,
    },
    {
      objectId: CRAB_PALM_OBJECT_ID, x: 3048, y: 2658, rotation: 3,
      crabTile: { x: 3049, y: 2658 }, // capture ticks 6256 (the penguin) and 6277
      variant: "crab-hunting-investigating-the-northern-most-palm",
      joinBit: 1 << 6,
      chathead: PENGUIN_CRAB_NPC_ID,
    },
    {
      // The shy crab's palm: placed and handled by investigateShyCrabPalm, kept here only
      // so the saved bit order stays the same.
      objectId: CRAB_PALM_3_OBJECT_ID, x: 3044, y: 2653, rotation: 3, place: false,
      variant: "crab-hunting-investigating-the-palm-directly-north-of-the-magic-tree",
    },
    {
      objectId: CRAB_TREE_OBJECT_ID, x: 3046, y: 2656, rotation: 2,
      crabTile: { x: 3047, y: 2655 }, // capture tick 6381
      first: "crab-hunting-investigating-the-north-western-most-tree",
      variant: "crab-hunting-investigating-the-north-western-most-tree-sitting-by-the-tree",
      joinBit: 1 << 7,
    },
    {
      objectId: CRAB_TREE_2_OBJECT_ID, x: 3050, y: 2657, rotation: 0,
      first: "crab-hunting-investigating-the-north-eastern-most-tree",
      variant: "crab-hunting-investigating-the-north-eastern-most-tree-sitting-by-the-tree",
    },
    {
      objectId: CRAB_PLANT_OBJECT_ID, x: 3054, y: 2656, rotation: 3,
      crabTile: { x: 3053, y: 2656 }, // capture tick 6292
      variant: "crab-hunting-investigating-the-plant",
      joinBit: 1 << 8,
    },
    {
      objectId: CRAB_BUSH_OBJECT_ID, x: 3049, y: 2635, rotation: 3,
      variant: "crab-hunting-investigating-the-western-bush",
      crabTile: { x: 3051, y: 2636 },
      opensWith: RECRUIT_APPEARS_TEXT,
      joinBit: 1 << 9,
    },
    {
      objectId: CRAB_BUSH_OBJECT_ID, x: 3057, y: 2640, rotation: 0,
      crabTile: { x: 3056, y: 2640 },
      variant: "crab-hunting-investigating-the-eastern-bush",
      joinBit: 1 << 10,
    },
  ];

  const PENGUIN_SPOT = SPOTS.find((spot) => spot.joinBit === PENGUIN_JOIN_BIT);

  // The flotsam's catches in order (capture: one cast, a catch every 3/6/6 ticks).
  const FLOATSAM_ITEMS = [
    { itemId: BOWSTRING_ITEM_ID, text: "You catch a sea-soaked bowstring." },
    { itemId: BARREL_ITEM_ID, text: "You catch a small battered barrel." },
    { itemId: PLANK_ITEM_ID, text: "You catch a weathered rosewood plank." },
  ];
  const FLOATSAM_CAST_TEXT = "You cast out your net...";
  const FLOATSAM_CATCH_XP = 1;
  const FLOATSAM_CATCH_DELAYS = [3, 6, 6];
  const NET_ANIMATION = 620; // human_largenet

  const MINIMAP_STATE_VARBIT = 6719;
  const MINIMAP_OFF = 2;

  let quest;
  /** Players netting the floatsam now; the token stops a stale cast. */
  const netting = new Map();

  // ==========================================================================
  // State helpers
  // ==========================================================================

  function flags(player, attribute) {
    return Number(player.getAttribute(attribute)) || 0;
  }

  function hasFlag(player, attribute, bit) {
    return (flags(player, attribute) & bit) !== 0;
  }

  function setFlag(player, attribute, bit) {
    player.setAttribute(attribute, flags(player, attribute) | bit);
  }

  function popcount(mask) {
    let count = 0;
    let value = mask;
    while (value) {
      count += value & 1;
      value >>>= 1;
    }
    return count;
  }

  function hasItem(player, itemId) {
    return player.getInventory().getAmount(itemId) > 0;
  }



  function hasAnyShell(player) {
    for (const itemId of ALL_SHELL_ITEM_IDS) if (hasItem(player, itemId)) return true;
    return false;
  }

  function shellCount(player) {
    let count = 0;
    for (const itemId of ALL_SHELL_ITEM_IDS) count += player.getInventory().getAmount(itemId);
    return count;
  }

  function handedShellCount(player) {
    return Number(player.getAttribute(SHELLS_HANDED_ATTRIBUTE)) || 0;
  }

  function handedShellMask(player) {
    return Number(player.getAttribute(SHELLS_HANDED_MASK_ATTRIBUTE)) || 0;
  }

  function shyCrabProgress(player) {
    return Number(player.getAttribute(SHY_CRAB_PROGRESS_ATTRIBUTE)) || 0;
  }

  function hasAllMaterials(player) {
    return (
      hasItem(player, PLANK_ITEM_ID) &&
      hasItem(player, BARREL_ITEM_ID) &&
      hasItem(player, BOWSTRING_ITEM_ID)
    );
  }

  /** How many of the floatsam's three items have been netted (an old save's flag is all three). */
  function floatsamCaught(player) {
    if (player.getAttribute(MATERIALS_FISHED_ATTRIBUTE) === true) return FLOATSAM_ITEMS.length;
    return Math.min(FLOATSAM_ITEMS.length, Number(player.getAttribute(FLOATSAM_CAUGHT_ATTRIBUTE)) || 0);
  }

  function materialsFished(player) {
    return floatsamCaught(player) >= FLOATSAM_ITEMS.length;
  }

  function bandIsComplete(player) {
    return player.getAttribute(BAND_COMPLETE_ATTRIBUTE) === true || quest.getStage(player) >= STAGE_ALL_LEADERS;
  }

  function instrumentMade(player) {
    return player.getAttribute(INSTRUMENT_MADE_ATTRIBUTE) === true;
  }

  function instrumentName(player) {
    return player.getAttribute(INSTRUMENT_NAME_ATTRIBUTE) ?? null;
  }

  function leaderCount(player) {
    return popcount(flags(player, RECRUITED_ATTRIBUTE));
  }

  /**
   * Publishes the quest's saved sub-state to the client varp bits Quest Helper
   * reads. sendVarbit writes only these bits, so the stage and sibling bits in
   * varps 5739/5740 are preserved.
   */
  function syncVarbits(player) {
    const sender = player.getPacketSender();
    const stage = quest.getStage(player);
    const handedMask = handedShellMask(player);
    for (let index = 0; index < SHELL_COUNT; index++) {
      sender.sendVarbit(CRAB_SEASHELL_VARBIT + index, handedMask & (1 << index) ? 1 : 0);
    }
    sender.sendVarbit(CRAB_FLOATSAM_HIDDEN_VARBIT, floatsamCaught(player));
    // crab_bandmate_N: at practice (all of them once the band is complete); crab_recruited_
    // bandmate_N: the player talked them into it (capture tick 6544).
    const bandComplete = bandIsComplete(player);
    BANDMATE_JOIN_BITS.forEach((bit, index) => {
      const recruited = hasFlag(player, RECRUITED_ATTRIBUTE, bit) ? 1 : 0;
      sender.sendVarbit(CRAB_BANDMATE_VARBIT + index, recruited || bandComplete ? 1 : 0);
      sender.sendVarbit(CRAB_RECRUITED_BANDMATE_VARBIT + index, recruited);
    });
    const shyProgress = shyCrabProgress(player);
    sender.sendVarbit(
      CRAB_SHY_VARBIT,
      shyProgress >= SHY_CRAB_SCUTTERED ? 2 : shyProgress >= SHY_CRAB_BLUSHING ? 1 : 0
    );
    sender.sendVarbit(CRAB_KICKED_PENGUIN_VARBIT, penguinKicked(player) ? 1 : 0);
    const told = (attribute) => (player.getAttribute(attribute) === true ? 1 : 0);
    sender.sendVarbit(CRAB_GIRL_CONFUSION_VARBIT, told(PLANT_PRACTICE_TALKED_ATTRIBUTE));
    sender.sendVarbit(CRAB_TOLD_COMMOTION_VARBIT, told(TOLD_COMMOTION_ATTRIBUTE));
    sender.sendVarbit(CRAB_TOLD_GIRL_VARBIT, told(TOLD_GIRLS_ATTRIBUTE));
    // crab_put_back_in_instance: the player is in the dream (capture 5953, 7046). crab_net: they brought a net
    // of their own into it (set in 1002457, whose player had one; never in 1003242).
    const dreaming = Dream.active(player) || Ceremony.active(player);
    sender.sendVarbit(CRAB_INSTANCE_VARBIT, dreaming ? 1 : 0);
    sender.sendVarbit(CRAB_NET_VARBIT, dreaming ? told(OWN_NET_ATTRIBUTE) : 0);
    sender.sendVarbit(CRAB_PARTIAL_COMPLETE_VARBIT, enoughLeaders(player) ? 1 : 0);
    sender.sendVarbit(CRAB_TOTAL_COMPLETE_VARBIT, everyLeader(player) ? 1 : 0);
    const bassName = INSTRUMENT_NAME_VALUES.get(instrumentName(player)) ?? 0;
    sender.sendVarbit(CRAB_BASSNAME_VARBIT, bassName);
    sender.sendVarbit(CRAB_BASS_VARBIT, (quest.isComplete(player) ? STAGE_COMPLETE : stage) + 64 * bassName);
  }

  function pandemoniumComplete(player) {
    const request = { player, key: "pandemonium", complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    return (
      !questClosed(api, player, "crab_quest") &&
      skills.getMaxLevel(Skill.SAILING) >= SAILING_REQUIREMENT &&
      skills.getMaxLevel(Skill.FISHING) >= FISHING_REQUIREMENT &&
      pandemoniumComplete(player)
    );
  }

  function setStage(player, stage) {
    if (quest.getStage(player) >= stage) return;
    quest.setStage(player, stage);
    syncVarbits(player);
    syncDream(player);
  }

  function penguinKicked(player) {
    return player.getAttribute(KICKED_PENGUIN_ATTRIBUTE) === true || hasFlag(player, RECRUITED_ATTRIBUTE, PENGUIN_JOIN_BIT);
  }

  /** The shy crab has told her story and gone to the chest. */
  function shyCrabMet(player) {
    return shyCrabProgress(player) >= SHY_CRAB_SCUTTERED;
  }

  /**
   * crab_partial_complete: six leaders are enough only with the penguin gone and the shy crab met. In rsprox
   * local 1003242 the sixth recruit sets nothing; the varbit follows the shy crab's scutter.
   */
  function enoughLeaders(player) {
    return leaderCount(player) >= SIX_LEADER_COUNT && penguinKicked(player) && shyCrabMet(player);
  }

  /** crab_total_complete: all eleven leaders, and the shy crab met. */
  function everyLeader(player) {
    return leaderCount(player) >= ALL_LEADER_COUNT && shyCrabMet(player);
  }

  // ==========================================================================
  // Transcript helpers
  // ==========================================================================

  function transcriptRecord() {
    return loadTranscripts(api)?.[PAGE] ?? null;
  }

  function variantSteps(name) {
    const raw = transcriptRecord()?.variants?.[name];
    return Array.isArray(raw) ? raw : [];
  }

  function conditionSteps(variantName, conditionId) {
    const raw = variantSteps(variantName);
    const found = raw.find((step) => step.type === "condition" && step.id === conditionId);
    return Array.isArray(found?.steps) ? found.steps : [];
  }

  /** Wiki multi-speaker lines -> generic NPC lines so one chathead renders them; `crabSpeaker` keeps who says it. */
  function flattenSpeakers(steps) {
    if (!Array.isArray(steps)) return [];
    return steps.map((step) => {
      const copy = { ...step };
      if (copy.type === "line" && typeof copy.speaker === "string") {
        copy.npc = copy.text;
        copy.crabSpeaker = copy.speaker;
        delete copy.speaker;
      }
      if (Array.isArray(copy.steps)) copy.steps = flattenSpeakers(copy.steps);
      if (Array.isArray(copy.options)) {
        copy.options = copy.options.map((option) => ({
          ...option,
          steps: flattenSpeakers(option.steps),
        }));
      }
      return copy;
    });
  }

  /** One box in the chat; `after` runs once it is continued. */
  function showBox(player, dialogue, after) {
    const chain = new api.core.DialogueChainBuilder().add(dialogue);
    if (after) {
      chain.add(new api.core.ActionDialogue(1, { execute: () => {
        player.getPacketSender().sendInterfaceRemoval();
        after();
      } }));
    }
    player.getDialogueManager().startDialogues(chain);
  }

  /** A message box (mesbox), as live sends "There is nothing left here.". */
  function mesbox(player, text, after) {
    showBox(player, new api.core.StatementDialogue(0, text), after);
  }

  function itemBox(player, itemId, text) {
    showBox(player, new api.core.ItemStatementDialogue(0, itemId, text));
  }

  /** Plays a composed list of raw transcript steps with one NPC's chathead. */
  function playSteps(player, npcId, steps) {
    if (!Array.isArray(steps) || steps.length === 0) return false;
    const { NpcDefinition } = api.core;
    const definition = NpcDefinition.forId(npcId);
    const event = { player, npcId, npc: null, definition };
    const context = { player, npc: null, npcId, definition, pages: [{ page: PAGE, variants: [] }] };
    startDialogue(api, event, flattenSpeakers(steps), transcriptRecord()?.branches, context);
    return true;
  }

  // ==========================================================================
  // The dream
  // ==========================================================================

  /** What the dream shows for the quest's state; re-run after every change, idempotent. */
  function syncDream(player) {
    const dream = Dream.get(player);
    if (!dream) return;
    const stage = quest.getStage(player);
    for (const loc of DREAM_LOCS) Dream.loc(player, loc);
    if (stage >= STAGE_TUNING) {
      for (const spot of SPOTS) Dream.loc(player, { id: spot.objectId, x: spot.x, y: spot.y, rotation: spot.rotation });
    } else {
      Dream.loc(player, MAGIC_TREE_NOOP_LOC);
    }
    const crab = stage >= STAGE_RECRUITING
      ? { id: MAIN_CRAB_PRACTISING_RAW_NPC_ID, ...MAIN_CRAB_PRACTISING_TILE }
      : { id: MAIN_CRAB_RAW_NPC_ID, ...MAIN_CRAB_TILE };
    if (!Dance.active(player)) Dream.npc(player, "main-crab", crab);
    if (floatsamCaught(player) < FLOATSAM_ITEMS.length) {
      const [x, y] = dream.floatsamTile;
      if (!Dream.npcFor(player, "floatsam")) Dream.npc(player, "floatsam", { id: FLOATSAM_RAW_NPC_ID, x, y });
    } else {
      Dream.removeNpc(player, "floatsam");
    }
    BANDMATE_JOIN_BITS.forEach((bit, index) => {
      const key = `bandmate-${index + 1}`;
      if (atPractice(player, bit)) {
        const [x, y] = BANDMATE_PRACTICE_TILES[index];
        Dream.npc(player, key, { id: BAND_CRAB_NPC_ID, x, y, face: [x, y - 1] });
      } else {
        Dream.removeNpc(player, key);
      }
    });
    // A crab still out by a hiding place has come to practice with the rest of the band.
    for (const spot of SPOTS) if (crabHasLeft(player, spot)) Dream.removeNpc(player, recruitKey(spot));
    const shy = shyCrabProgress(player);
    if (stage >= STAGE_TUNING && shy >= SHY_CRAB_FOUND) {
      const tile = shy >= SHY_CRAB_SCUTTERED ? SHY_CRAB_RELOCATED_TILE : SHY_CRAB_TILE;
      Dream.npc(player, "shy-crab", { id: SHY_CRAB_NPC_ID, ...tile, face: [tile.x, tile.y - 1] });
    } else {
      Dream.removeNpc(player, "shy-crab");
    }
    if (stage >= STAGE_INSTRUMENT) for (const itemId of ALL_SHELL_ITEM_IDS) Dream.removeGroundItem(player, itemId);
  }

  /** Whether a shell belongs on its tile: not once handed in, and a good one not while it is held. */
  function shellIsOut(player, index) {
    const itemId = ALL_SHELL_ITEM_IDS[index];
    return quest.getStage(player) < STAGE_INSTRUMENT && !alreadyHanded(player, itemId)
      && (BAD_SHELL_ITEM_IDS.includes(itemId) || !hasItem(player, itemId));
  }

  /** The shells and the big net as the dream is built. */
  function layGroundItems(player) {
    ALL_SHELL_ITEM_IDS.forEach((itemId, index) => { if (shellIsOut(player, index)) Dream.groundItem(player, itemId, SHELL_TILES[index]); });
    // Ours (never recorded): a net carried in is the player's own, also one carried out of an earlier
    // dream. They may have swapped it since, and the ending must not take a net that is theirs.
    player.setAttribute(OWN_NET_ATTRIBUTE, hasItem(player, BIG_FISHING_NET_ITEM_ID));
    player.setAttribute(NET_PICKED_ATTRIBUTE, 0);
    Dream.groundItem(player, BIG_FISHING_NET_ITEM_ID, NET_TILE);
  }

  function enterDream(player) {
    player.setAttribute(IN_INSTANCE_ATTRIBUTE, true);
    const at = player.getLocation();
    const dream = Dream.enter(player, { x: at.getX(), y: at.getY() });
    dream.shellsTaken = new Map();
    dream.floatsamTile = FLOATSAM_TILES[Math.floor(Math.random() * FLOATSAM_TILES.length)];
    dream.floatsamMoves = floatsamStay();
    layGroundItems(player);
    syncVarbits(player);
    syncDream(player);
  }

  function floatsamStay() {
    const [least, most] = FLOATSAM_STAY_TICKS;
    return least + Math.floor(Math.random() * (most - least + 1));
  }

  /** The dream's own clock: the practice, the flotsam drifting about and the shells washing up again. */
  function dreamTick(player, dream) {
    const { clock } = dream;
    const crab = Dream.npcFor(player, "main-crab");
    if (crab?.__crabDreamSpawn.id === MAIN_CRAB_PRACTISING_RAW_NPC_ID && (clock - crab.__crabDreamSpawn.clock) % PRACTICE_TICKS === 1) {
      crab.performAnimation(new Animation(CRAB_PRACTICE_ANIMATION));
    }
    for (let number = 1; number <= ALL_LEADER_COUNT; number++) {
      const mate = Dream.npcFor(player, `bandmate-${number}`);
      if (!mate || (clock - mate.__crabDreamSpawn.clock) % PRACTICE_TICKS !== 1) continue;
      mate.performAnimation(new Animation(BAND_PRACTICE_ANIMATIONS[Math.floor(Math.random() * BAND_PRACTICE_ANIMATIONS.length)]));
    }
    for (const [index, taken] of dream.shellsTaken) {
      if (clock === taken || (clock - taken) % SHELL_RESPAWN_TICKS !== 0) continue;
      if (quest.getStage(player) >= STAGE_INSTRUMENT || alreadyHanded(player, ALL_SHELL_ITEM_IDS[index])) dream.shellsTaken.delete(index);
      else if (shellIsOut(player, index)) {
        dream.shellsTaken.delete(index);
        Dream.groundItem(player, ALL_SHELL_ITEM_IDS[index], SHELL_TILES[index]);
      }
    }
    // It waits for a cast to finish. Ours: the recordings never cast on the tick it leaves.
    if (clock >= dream.floatsamMoves && !netting.has(player)) driftFloatsam(player, dream);
    Dance.tick(player);
  }

  /** The flotsam swims off to another of its four places. */
  function driftFloatsam(player, dream) {
    dream.floatsamMoves = dream.clock + floatsamStay();
    const elsewhere = FLOATSAM_TILES.filter((tile) => tile !== dream.floatsamTile);
    dream.floatsamTile = elsewhere[Math.floor(Math.random() * elsewhere.length)];
    const flotsam = Dream.npcFor(player, "floatsam");
    if (!flotsam) return;
    const from = flotsam.getLocation();
    for (let splash = 0; splash < 2; splash++) {
      player.getPacketSender().sendAreaSound(FLOATSAM_SWIM_SOUND, from.getX(), from.getY(), from.getZ(), 1, 0, FLOATSAM_SWIM_RADIUS);
    }
    flotsam.telejump(Dream.tile(player, ...dream.floatsamTile));
  }

  /** The dream closed (woken, logged out or moved elsewhere): its varbits follow. */
  function dreamClosed(player, logout) {
    Dance.abandon(player, logout);
    plantFirstTalk.delete(player);
    netting.delete(player);
    sitWaits.delete(player);
    handIns.delete(player);
    if (!Ceremony.active(player)) player.setAttribute(IN_INSTANCE_ATTRIBUTE, false);
    if (logout) {
      // Saved on the real beach, never on an instance tile.
      player.setLocation?.(new Location(BEACH_TILE.x, BEACH_TILE.y, 0));
      return;
    }
    if (player.isRegistered?.() === false) return;
    syncVarbits(player);
  }

  /** Steps after `stepId` in the list that holds it (the rest of a bottle sip). */
  function stepsAfter(steps, stepId) {
    if (!Array.isArray(steps)) return null;
    const index = steps.findIndex((step) => step?.id === stepId);
    if (index >= 0) return steps.slice(index + 1);
    for (const step of steps) {
      const nested = stepsAfter(step?.steps, stepId)
        ?? (Array.isArray(step?.options) ? step.options.map((option) => stepsAfter(option.steps, stepId)).find(Boolean) : null);
      if (nested) return nested;
    }
    return null;
  }

  /**
   * A sip's black-out: the transcript stops at "...and immediately black out." and the
   * capture's timing takes over (fade, instance change, fade-in, getting up) before the rest
   * of the variant plays. Waking up on the real beach runs the same.
   */
  function blackOut(player, stepId) {
    const first = stepId === FIRST_BLACKOUT_STEP && quest.getStage(player) === STAGE_NOT_STARTED;
    if (first && !meetsRequirements(player)) {
      player.sendMessage(REQUIREMENTS_MESSAGE);
      return;
    }
    const rest = stepsAfter(variantSteps(BOTTLE_VARIANTS.get(stepId)), stepId) ?? [];
    const intoDream = stepId !== REALITY_BLACKOUT_STEP;
    const sender = player.getPacketSender();
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.later(player, BLACKOUT_DELAY, () => {
      sender.sendTypedMessage(api.core.ChatType.SPAM, BLACKOUT_TEXT);
      player.performAnimation(new Animation(FALL_ANIMATION));
      Scenes.fade(player, true);
      Scenes.later(player, 1, () => sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF));
      Scenes.later(player, INSTANCE_DELAY, () => {
        if (intoDream) enterDream(player);
        else Dream.leave(player);
        Scenes.later(player, FADE_IN_DELAY, () => {
          Scenes.fade(player, false);
          sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
          player.performGraphic(Graphic.atHeight(DIZZY_GRAPHIC, DIZZY_HEIGHT));
          Scenes.later(player, GET_UP_DELAY, () => {
            player.performAnimation(new Animation(GET_UP_ANIMATION));
            Scenes.later(player, RESUME_DELAY, () => {
              // 7330's last frame holds for 669 ticks and blocks movement in the client: the
              // player stood frozen with the camera while the server walked them (issue 6670).
              // Live stops it on the first line's tick (capture 20261103T014803, ticks 5962-5963).
              player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
              player.getMovementQueue().setBlockMovement(false);
              if (first) setStage(player, STAGE_START);
              // Back in the dream the crab carries on where he was at once (tick 1230).
              const more = stepId === DREAM_BLACKOUT_STEP && quest.getStage(player) < STAGE_INSTRUMENT ? shellTalkSteps(player) : [];
              playSteps(player, MAIN_CRAB_NPC_ID, [...rest, ...more]);
              if (more.length > 0) walkUpToCrab(player);
            });
          });
        });
      });
    });
  }

  // ==========================================================================
  // The dance lesson (Dance.CrabQuest.js) and the ceremony (Ceremony.CrabQuest.js)
  // ==========================================================================

  /** The steps from a line on, also one inside a condition: the rest of that condition, then what follows it. */
  function stepsFromLine(steps, line) {
    for (const [index, step] of steps.entries()) {
      if ((step.player ?? step.text) === line) return steps.slice(index);
      const nested = Array.isArray(step.steps) ? stepsFromLine(step.steps, line) : null;
      if (nested) return [...nested, ...steps.slice(index + 1)];
    }
    return null;
  }

  /** Plays a variant from its start, or again from its last line for a chatbox that was lost. */
  function restartVariant(player, variant, fromLine) {
    const steps = variantSteps(variant);
    playSteps(player, MAIN_CRAB_END_NPC_ID, (fromLine === null ? null : stepsFromLine(steps, fromLine)) ?? steps);
  }

  /** The lesson is over: the crab asks for help with the ceremony (tick 4547). */
  function askForHelp(player) {
    if (Dream.active(player) && quest.getStage(player) === STAGE_CEREMONY) {
      startTranscript(api, player, MAIN_CRAB_END_NPC_ID, PAGE, CEREMONY_VARIANT);
    }
  }

  /** The ceremony cutscene; its end is the end of the quest, on the real beach (ticks 4888-4894). */
  function startCeremony(player) {
    if (Ceremony.active(player) || !Dream.active(player)) return;
    Ceremony.play(player, {
      enter: (who) => Dream.leave(who),
      exitTile: BEACH_TILE,
      done: (who, logout, played) => {
        who.setAttribute(IN_INSTANCE_ATTRIBUTE, false);
        syncVarbits(who);
        if (logout || !played) return;
        // Back behind the last fade: up off the sand, then the scroll.
        Scenes.later(who, 2, () => {
          who.getPacketSender().sendVarbit(STAGE_VARBIT, STAGE_COMPLETE);
          who.performAnimation(new Animation(WAKE_ANIMATION));
          Scenes.fade(who, false);
        });
        Scenes.later(who, 4, () => {
          who.getMovementQueue().setBlockMovement(false);
          takeBackDreamItems(who);
          if (!quest.isComplete(who)) quest.complete(who);
          syncVarbits(who);
        });
      },
    });
  }

  /** The dream's net and a spare instrument do not come out of it (tick 4890); the player's own net does. */
  function takeBackDreamItems(player) {
    const inventory = player.getInventory();
    if (hasItem(player, INSTRUMENT_ITEM_ID)) inventory.deleteNumber(INSTRUMENT_ITEM_ID, inventory.getAmount(INSTRUMENT_ITEM_ID));
    const own = player.getAttribute(OWN_NET_ATTRIBUTE) === true ? 1 : 0;
    if (hasFlag(player, NET_PICKED_ATTRIBUTE, 1) && inventory.getAmount(BIG_FISHING_NET_ITEM_ID) > own) {
      inventory.deleteNumber(BIG_FISHING_NET_ITEM_ID, 1);
    }
  }

  // ==========================================================================
  // Bottle and reminiscing
  // ==========================================================================

  function drinkFromBottle(player) {
    if (quest.isComplete(player)) {
      reminisce(player);
      return;
    }
    if (quest.getStage(player) === STAGE_NOT_STARTED && !Dream.active(player)) {
      if (!meetsRequirements(player)) {
        player.sendMessage(REQUIREMENTS_MESSAGE);
        return;
      }
      startTranscript(api, player, MAIN_CRAB_NPC_ID, PAGE, "drinking-from-bottle");
      return;
    }
    // Inside the dream the bottle wakes the player; on the real beach it sends them back.
    const variant = BOTTLE_VARIANTS.get(Dream.active(player) ? REALITY_BLACKOUT_STEP : DREAM_BLACKOUT_STEP);
    startTranscript(api, player, MAIN_CRAB_NPC_ID, PAGE, variant);
  }

  /**
   * The empty bottle, and the collection again for a player without one (ticks 5047-5073). Ours: loose shells
   * do not count, so a player who lost one of the seven is not left with a set that never packs up.
   */
  function reminisce(player) {
    mesbox(player, REMINISCE_TEXT, () => {
      if (hasItem(player, SHELL_COLLECTION_ITEM_ID)) {
        player.sendMessage(COLLECTION_HELD_TEXT);
        return;
      }
      if (!takeCollection(player)) return;
      itemBox(player, SHELL_COLLECTION_ITEM_ID, SHELL_COLLECTION_RECOVERY_TEXT);
    });
  }

  /** The player picks the collection up off the sand; false when they have no room for it. */
  function takeCollection(player) {
    if (hasItem(player, SHELL_COLLECTION_ITEM_ID)) return true;
    if (player.getInventory().getFreeSlots() === 0) {
      player.sendMessage(COLLECTION_NO_SPACE_TEXT);
      return false;
    }
    player.performAnimation(new Animation(PICK_UP_ANIMATION));
    player.getInventory().adds(SHELL_COLLECTION_ITEM_ID, 1);
    return true;
  }

  /** Players whose completion scroll is still to be closed. */
  const asleep = new WeakSet();

  /** The completion scroll is closed: the player wakes up among some familiar shells (ticks 4908-4925). */
  function wakeUp({ player }) {
    if (completionScrollKey(player) !== quest.key || !asleep.delete(player)) return;
    const found = takeCollection(player);
    player.sendMessage(COLLECTION_HINT_TEXT);
    const steps = stepsAfter(variantSteps(CEREMONY_VARIANT), CEREMONY_COMPLETE_STEP) ?? [];
    playSteps(player, MAIN_CRAB_END_NPC_ID, steps.filter((step) => step.id !== COLLECTION_HINT_STEP && (found || step.id !== COLLECTION_FOUND_STEP)));
  }

  /** The scroll closed another way (Escape, a walk): the same as its close button. */
  function completionScrollGone(event) {
    if (event.interfaceId === COMPLETION_SCROLL_GROUP) wakeUp(event);
  }

  // ==========================================================================
  // Main crab: the shells
  // ==========================================================================

  /** The hand-in being talked through: `item` is the shell on offer, `done` what this talk already took. */
  const handIns = new Map();

  function shellsHeld(player) {
    return player.getInventory().getItems().map((item) => item?.getId?.() ?? -1).filter((itemId) => ALL_SHELL_ITEM_IDS.includes(itemId));
  }

  function alreadyHanded(player, itemId) {
    const index = SHELL_ITEM_IDS.indexOf(itemId);
    return index >= 0 && (handedShellMask(player) & (1 << index)) !== 0;
  }

  /** The steps of a hand-in: the crab's greeting, then one shell at a time in inventory order (nextShell). */
  function shellHandInSteps(player) {
    const shells = shellsHeld(player);
    if (shells.length === 0) return null;
    const greeting = conditionSteps("handing-in-seashells", shells.length === 1 ? "mp1abt" : "6eoFGP").filter((step) => step.type === "line");
    if (shells.every((itemId) => alreadyHanded(player, itemId))) {
      // One: the recorded line (tick 1077). Several: the Wiki's.
      const keep = shells.length === 1
        ? [{ type: "line", speaker: CRAB_NAME, text: DUPLICATE_SHELL_TEXT }]
        : transcriptRecord()?.branches?.[DUPLICATE_SHELLS_BRANCH] ?? [];
      return [...greeting, ...keep];
    }
    handIns.set(player, { item: undefined, taken: false });
    return [...greeting, { type: "action", id: NEXT_SHELL_STEP }];
  }

  /** Offers the next shell he can use; the conversation ends when there is none. A shell he already has is kept. */
  function nextShell(player, event) {
    event.handled = true;
    const handIn = handIns.get(player);
    const itemId = handIn && shellsHeld(player).find((held) => !alreadyHanded(player, held));
    if (itemId === undefined) {
      handIns.delete(player);
      event.end = true;
      return;
    }
    handIn.item = itemId;
    handIn.taken = false;
    event.steps = SHELL_ITEM_IDS.includes(itemId)
      ? [...variantSteps(SHELL_MESSAGE_VARIANTS.get(itemId)).filter((step) => step.type === "message"), { type: "action", id: SHELL_REACTION_STEP }]
      : [...variantSteps("handing-in-seashells-bad-shell"), { type: "action", id: NEXT_SHELL_STEP }];
  }

  /** The item box is continued: the shell changes claws, and the seventh moves the quest on. */
  function takeShell(player) {
    const handIn = handIns.get(player);
    if (!handIn || !hasItem(player, handIn.item) || alreadyHanded(player, handIn.item)) return;
    player.getInventory().deleteNumber(handIn.item, 1);
    handIn.taken = true;
    player.setAttribute(SHELLS_HANDED_MASK_ATTRIBUTE, handedShellMask(player) | (1 << SHELL_ITEM_IDS.indexOf(handIn.item)));
    player.setAttribute(SHELLS_HANDED_ATTRIBUTE, handedShellCount(player) + 1);
    if (handedShellCount(player) >= SHELL_COUNT) {
      // The bad shells go too, held or on the sand (tick 1595).
      for (const bad of BAD_SHELL_ITEM_IDS) player.getInventory().deleteNumber(bad, player.getInventory().getAmount(bad));
      setStage(player, STAGE_INSTRUMENT);
    }
    syncVarbits(player);
  }

  function shellReaction(player, event) {
    event.handled = true;
    const handIn = handIns.get(player);
    if (!handIn?.taken) {
      handIns.delete(player);
      event.end = true;
      return;
    }
    const count = handedShellCount(player);
    event.steps = count >= SHELL_COUNT
      ? variantSteps(LAST_SHELL_VARIANT)
      : [...variantSteps(SHELL_REACTION_VARIANTS[count - 1]), { type: "action", id: NEXT_SHELL_STEP }];
  }

  /** "Yeet!": the bad shell on offer goes as the crab says so. */
  function tossBadShell(player) {
    const itemId = handIns.get(player)?.item;
    if (BAD_SHELL_ITEM_IDS.includes(itemId) && hasItem(player, itemId)) player.getInventory().deleteNumber(itemId, 1);
  }

  const line = (text) => ({ type: "line", speaker: CRAB_NAME, text });

  /** What the crab says to a player with no shell to give, by how many he has (ticks 984, 1046, 1068, 1330, 1372, 1419). */
  function shellReminderSteps(player) {
    switch (handedShellCount(player)) {
      case 0: return conditionSteps("handing-in-seashells", "K-qe1w");
      case 1: return [line("I'm going to try this shell out while you look for some more.")];
      case 2: return [line("Keep at it! We're going to need quite a few more.")];
      case 3: return [line("We've got 3 notes so far. There's got to be some more shells out there.")];
      case 4: return [line("We've got 10 different notes. That beats the last ceremony but we can do better still."), ...variantSteps(SHELL_REACTION_VARIANTS[3]).slice(1)];
      case 5: return [line("We have... 11 notes. I reckon a couple more might be enough.")];
      default: return [line("We've almost got enough to make a tune. One more?")]; // Ours: not recorded
    }
  }

  /** The opening conversation from where the stage left it, for a player who closed it. Ours: no recording does. */
  function introSteps(player) {
    const intro = stepsAfter(variantSteps("drinking-from-bottle"), FIRST_BLACKOUT_STEP) ?? [];
    const from = (text) => intro.slice(Math.max(0, intro.findIndex((step) => (step.player ?? step.text) === text)));
    switch (quest.getStage(player)) {
      case STAGE_LEARN: return from("Listen, you can rest here for a little while, but we'll be needing the beach back very soon for the ceremony.");
      case STAGE_STORY: return from("You don't sound convinced.");
      case STAGE_PLEA: return stepsAfter(intro, CRAB_VOICE_TRAILS_STEP) ?? [];
      default: return from("Hey there, little guy! Aww, look at you! You're so cute!");
    }
  }

  /** The conversation up to the shells: the introduction, a hand-in or a reminder. */
  function shellTalkSteps(player) {
    if (quest.getStage(player) < STAGE_SHELLS) return introSteps(player);
    return shellHandInSteps(player) ?? shellReminderSteps(player);
  }

  // ==========================================================================
  // Main crab
  // ==========================================================================

  function talkToMainCrab(player) {
    const start = (variant, npcId = MAIN_CRAB_NPC_ID) => startTranscript(api, player, npcId, PAGE, variant);
    const stage = quest.getStage(player);
    if (stage < STAGE_INSTRUMENT) return void playSteps(player, MAIN_CRAB_NPC_ID, shellTalkSteps(player));
    if (stage < STAGE_MATERIALS) {
      // Ours: the talk about the instrument was closed; it goes on from the shells.
      return void playSteps(player, MAIN_CRAB_NPC_ID, variantSteps(LAST_SHELL_VARIANT).slice(1));
    }
    // The transcript's own conditions cover a missing instrument and allow remaking it.
    if (stage < STAGE_RECRUITING) return void start(HAND_IN_INSTRUMENT_VARIANT);
    if (stage < STAGE_TUNING) return void playSteps(player, MAIN_CRAB_NPC_ID, namingSteps(player));
    if (stage < STAGE_ALL_LEADERS) return void talkDuringRecruiting(player);
    if (stage === STAGE_ALL_LEADERS) return void start(BAND_COMPLETE_VARIANT);
    if (stage === STAGE_DANCE_READY) {
      // A lesson cut short (a logout) starts over with its scene, which plays the lines.
      if (!Dance.active(player)) Dance.start(player);
      return;
    }
    if (stage === STAGE_CEREMONY) return void start(CEREMONY_VARIANT, MAIN_CRAB_END_NPC_ID);
  }

  /** Ours: the naming or tuning was closed; the crab asks again from there. */
  function namingSteps(player) {
    const steps = stepsAfter(conditionSteps(HAND_IN_INSTRUMENT_VARIANT, "Mu0yhy"), INSTRUMENT_GIVEN_STEP) ?? [];
    if (instrumentName(player) === null) return steps;
    return steps.slice(Math.max(0, steps.findIndex((step) => step.text === "How do you play it?")));
  }

  /** The main crab while the player looks for leaders: which talk he has depends on who is still missing. */
  function talkDuringRecruiting(player) {
    const start = (variant) => startTranscript(api, player, MAIN_CRAB_NPC_ID, PAGE, variant);
    if (everyLeader(player)) return start(BAND_COMPLETE_VARIANT);
    if (enoughLeaders(player)) return start(`${SIX_LEADERS_VARIANT}-talking-to-the-main-crab`);
    if (leaderCount(player) >= SIX_LEADER_COUNT) return start(penguinKicked(player) ? GIRL_LEADERS_VARIANT : COMMOTION_VARIANT);
    const steps = variantSteps("crab-hunting-talking-to-the-crab-again");
    if (player.getAttribute(QUIZ_FAILED_ATTRIBUTE) !== true || hasFlag(player, RECRUITED_ATTRIBUTE, QUIZ_JOIN_BIT)) {
      return start("crab-hunting-talking-to-the-crab-again");
    }
    // The quiz crab turned the player away: the ceremony and the counting once more (ticks 3089-3094).
    const where = steps.findIndex((step) => step.player === "Any idea where to look?");
    return playSteps(player, MAIN_CRAB_NPC_ID, [...steps.slice(0, where), ...QUIZ_HINT_STEPS, ...steps.slice(where)]);
  }

  function handleNpcInteraction(event) {
    const { player, npcId, clickType, definition } = event;
    const action = definition?.getActions?.()[clickType - 1];
    // The shy crab is told apart by the NPC itself, before the ids: she resolves (crab_shy 15865)
    // to crab_bandcrab 16483 at first and to crab_maincrab_blushing 16472 once she blushes or has
    // scuttered, and those ids are also every bandmate and the main crab.
    const shyNpc = Dream.npcFor(player, "shy-crab");
    const shyCrab = (event.npc && shyNpc && event.npc === shyNpc)
      || npcId === SHY_CRAB_NPC_ID
      || (npcId === SHY_CRAB_CONTENT_ID && !event.npc);
    if (!shyCrab && MAIN_CRAB_NPC_IDS.has(npcId)) {
      if (action !== "Talk-to") return;
      event.handled = true;
      talkToMainCrab(player);
      return;
    }
    if (shyCrab) {
      if (action !== "Talk-to") return;
      const progress = shyCrabProgress(player);
      if (progress === SHY_CRAB_FOUND || progress === SHY_CRAB_BLUSHING) {
        event.handled = true;
        playSteps(player, SHY_CRAB_NPC_ID, [...SHY_CRAB_LINES, REMARK]);
      } else if (progress === SHY_CRAB_SCUTTERED) {
        event.handled = true;
        startTranscript(api, player, SHY_CRAB_NPC_ID, PAGE, SHY_CRAB_CHEST_VARIANT);
      }
      return;
    }
    if ((npcId === BAND_CRAB_NPC_ID || npcId === PENGUIN_CRAB_NPC_ID) && action === "Talk-to") {
      const index = bandmateIndex(player, event.npc);
      if (index >= 0) {
        event.handled = true;
        talkToBandmate(player, BANDMATE_JOIN_BITS[index]);
        return;
      }
      const spot = event.npc && SPOTS.find((entry) => Dream.npcFor(player, recruitKey(entry)) === event.npc);
      if (spot) {
        event.handled = true;
        talkToRecruit(player, spot);
      }
      return;
    }
    if (FLOATSAM_NPC_IDS.has(npcId)) {
      if (action !== "Net") return;
      event.handled = true;
      netFloatsam(player, event.npc);
    }
  }

  /** Which practice bandmate (bandmate-N, 0-based) the clicked crab is, or -1. */
  function bandmateIndex(player, npc) {
    if (!npc) return -1;
    return BANDMATE_JOIN_BITS.findIndex((_bit, index) => Dream.npcFor(player, `bandmate-${index + 1}`) === npc);
  }

  // The plant crab's talk being played is its first one (answers D5DXe_ / _ooOVB).
  const plantFirstTalk = new Map();

  function talkToBandmate(player, bit) {
    if (!hasFlag(player, RECRUITED_ATTRIBUTE, bit)) {
      talkToMainCrab(player);
      return;
    }
    if (bit === PLANT_JOIN_BIT) {
      plantFirstTalk.set(player, player.getAttribute(PLANT_PRACTICE_TALKED_ATTRIBUTE) !== true && atPractice(player, RED_SHELL_JOIN_BIT));
    }
    startTranscript(api, player, BAND_CRAB_NPC_ID, PAGE, PRACTICE_VARIANTS.get(bit));
  }

  /** A bandmate stands at practice: recruited, or every one once the band is complete. */
  function atPractice(player, bit) {
    return bandIsComplete(player) || hasFlag(player, RECRUITED_ATTRIBUTE, bit);
  }

  function investigateShyCrabPalm(player) {
    if (quest.getStage(player) < STAGE_TUNING) return;
    const progress = shyCrabProgress(player);
    if (progress >= SHY_CRAB_SCUTTERED || quest.isComplete(player)) {
      mesbox(player, SHY_CRAB_GONE_TEXT);
      return;
    }
    if (progress >= SHY_CRAB_FOUND) {
      startTranscript(api, player, SHY_CRAB_NPC_ID, PAGE, WHILE_OUT_VARIANT);
      return;
    }
    player.setAttribute(SHY_CRAB_PROGRESS_ATTRIBUTE, SHY_CRAB_FOUND);
    syncDream(player);
    syncVarbits(player);
    playSteps(player, SHY_CRAB_NPC_ID, [{ type: "message", id: SHY_CRAB_OUT_STEP, text: SHY_CRAB_OUT_TEXT }, ...SHY_CRAB_LINES, REMARK]);
  }

  /**
   * The flotsam: one cast, then the bowstring, the barrel and the plank, a catch every
   * 3/6/6 ticks with the net animation and 1 Fishing XP each time; the last one empties it
   * (rsprox local 1003242, ticks 1728-1744).
   */
  function netFloatsam(player, npc) {
    // The flotsam is the dream's own; nothing on the real beach changes the quest.
    if (!Dream.active(player)) return;
    if (quest.getStage(player) < STAGE_MATERIALS) {
      playSteps(player, MAIN_CRAB_NPC_ID, variantSteps("drinking-from-bottle-interacting-with-the-flotsam"));
      return;
    }
    if (!hasItem(player, BIG_FISHING_NET_ITEM_ID)) {
      mesbox(player, NEED_NET_TEXT);
      return;
    }
    if (materialsFished(player)) {
      mesbox(player, NOTHING_LEFT_TEXT);
      return;
    }
    if (player.getInventory().getFreeSlots() < FLOATSAM_ITEMS.length - floatsamCaught(player)) {
      mesbox(player, NO_SPACE_TEXT);
      return;
    }
    if (netting.has(player)) return;
    const casting = {};
    netting.set(player, casting);
    if (npc) player.setPositionToFace(npc.getLocation());
    player.getMovementQueue().reset();
    const from = player.getLocation();
    const stillNetting = () => netting.get(player) === casting && Dream.active(player) && player.isRegistered?.() !== false
      && player.getLocation().getX() === from.getX() && player.getLocation().getY() === from.getY();
    const stop = () => { if (netting.get(player) === casting) netting.delete(player); };
    const spamLine = (text) => player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, text);
    spamLine(FLOATSAM_CAST_TEXT);
    player.performAnimation(new Animation(NET_ANIMATION));
    const catchNext = () => {
      const caught = floatsamCaught(player);
      const next = FLOATSAM_ITEMS[caught];
      if (!next) return stop();
      Scenes.later(player, FLOATSAM_CATCH_DELAYS[caught], () => {
        if (!stillNetting()) return stop();
        if (player.getInventory().getFreeSlots() === 0) {
          stop();
          return void mesbox(player, NO_SPACE_TEXT);
        }
        if (!hasItem(player, next.itemId)) player.getInventory().adds(next.itemId, 1);
        player.setAttribute(FLOATSAM_CAUGHT_ATTRIBUTE, caught + 1);
        spamLine(next.text);
        player.performAnimation(new Animation(NET_ANIMATION));
        player.getSkillManager().addExperiences(Skill.FISHING, FLOATSAM_CATCH_XP);
        if (caught + 1 >= FLOATSAM_ITEMS.length) {
          stop();
          setStage(player, STAGE_MATERIALS_READY);
          syncVarbits(player);
          syncDream(player);
          Scenes.later(player, 1, () => {
            player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
            mesbox(player, NOTHING_LEFT_TEXT);
          });
          return;
        }
        syncVarbits(player);
        catchNext();
      });
    };
    catchNext();
  }

  /** The makings or the instrument were lost: the flotsam is back, with all three to fish again (tick 1834). */
  function returnFloatsam(player) {
    player.setAttribute(MATERIALS_FISHED_ATTRIBUTE, false);
    player.setAttribute(FLOATSAM_CAUGHT_ATTRIBUTE, 0);
    syncVarbits(player);
    syncDream(player);
  }

  // ==========================================================================
  // Conditions, choices and stage directions
  // ==========================================================================

  /** The emote from charting the Wintumber monument ashore (emotes:unlock saves this name). */
  function crabDanceUnlocked(player) {
    const saved = player.getAttribute("emotes:unlocked");
    if (Array.isArray(saved) && saved.includes("emote_crab")) return true;
    const id = api.core.CacheDefinitions.getVarbitId("emote_crab");
    return id != null && player.getPacketSender().getVarbit(id) >= 1;
  }

  function answerCondition(event) {
    const { player, npcId, stepId } = event;
    if (!CRAB_NPC_IDS.has(npcId)) return null;
    switch (stepId) {
      case "xfDRD_":
        return true; // this server has no attack-options setting; play the enabled branch
      case "l8tRCh":
        return false;
      case "K-qe1w":
        return !hasAnyShell(player);
      case "mp1abt":
        return shellCount(player) === 1;
      case "6eoFGP":
        return shellCount(player) > 1;
      case "TuN4Gx":
      case "389Shq":
        return false; // the hand-in's own steps answer a shell he already has (shellHandInSteps)
      case "iDnqb8":
        return hasItem(player, LYRE_ITEM_ID);
      case "0nXch7":
        for (const itemId of ENCHANTED_LYRE_ITEM_IDS) if (hasItem(player, itemId)) return true;
        return false;
      case "ISkxDT":
        return !hasItem(player, BIG_FISHING_NET_ITEM_ID);
      case "vB3BuV":
        return player.getInventory().getFreeSlots() === 0;
      case "N8bbIk":
        return !materialsFished(player) && !hasAllMaterials(player) && !instrumentMade(player);
      case "6TbVF9":
        return hasAllMaterials(player);
      case "OmiT2d":
        return materialsFished(player) && !hasAllMaterials(player) && !instrumentMade(player);
      case "YefR4I":
        return instrumentMade(player) && !hasItem(player, INSTRUMENT_ITEM_ID);
      case "58Th_3":
        return hasAllMaterials(player);
      case "_-d3Em":
        return !hasAllMaterials(player);
      case "Mu0yhy":
        return hasItem(player, INSTRUMENT_ITEM_ID);
      case "rjtSkq":
        return player.getSkillManager().getMaxLevel(Skill.WOODCUTTING) >= WOODCUTTING_LEADER_REQUIREMENT;
      case "8TCO7P":
        return player.getSkillManager().getMaxLevel(Skill.WOODCUTTING) < WOODCUTTING_LEADER_REQUIREMENT;
      case "rXHyu1":
        return player.getAttribute(KID_CRAB_MET_ATTRIBUTE) === true;
      case "suOAJW":
        return instrumentName(player) === "disaster";
      case "_VgJ7G":
        return instrumentName(player) === "bass";
      case "Bb9j57":
        return instrumentName(player) === "banjo";
      case "mLyYVn":
        return player.getAttribute(DIPPER_MET_ATTRIBUTE) === true;
      case "Cx3vIK":
        return player.getAttribute(MAGIC_TREE_MET_ATTRIBUTE) === true;
      case "aBWf-c":
        return player.getAttribute(MAGIC_TREE_MET_ATTRIBUTE) !== true;
      case "xTNJly":
        return leaderCount(player) >= ALL_LEADER_COUNT;
      case "Z9b5Dj":
        return leaderCount(player) < ALL_LEADER_COUNT;
      case "U-Ic3c":
      case "sL_fYT":
        return crabDanceUnlocked(player);
      case "foHwur":
        return !crabDanceUnlocked(player);
      case "hdDZkC":
        return quest.isComplete(player) && !hasItem(player, SHELL_COLLECTION_ITEM_ID);
      // The practice talks: "the crab playing coconut" stands next to the red-shell crab.
      case "GC7Wza":
        return !atPractice(player, COCONUT_JOIN_BIT);
      case "BHU5Nd":
        return atPractice(player, COCONUT_JOIN_BIT);
      case "YYDbAn":
        return atPractice(player, RED_SHELL_JOIN_BIT);
      case "D5DXe_":
        return plantFirstTalk.get(player) === true;
      case "_ooOVB":
        return plantFirstTalk.get(player) !== true;
      default:
        return null;
    }
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (npcId !== MAIN_CRAB_NPC_ID) return;
    if (option === DISASTER_NAME) nameInstrument(player, "disaster");
    else if (option === BASS_NAME) nameInstrument(player, "bass");
    // "I don't actually know." answers the name first, then how to play it.
    else if (option === BANJO_NAME && instrumentName(player) === null) nameInstrument(player, "banjo");
  }

  /**
   * "Wait for leaders to turn up.": the screen goes dark on the player's answer, and four ticks later the
   * whole band is at practice at stage 50, the recruited bits kept (ticks 6540-6544).
   */
  function waitForLeaders(player) {
    if (quest.getStage(player) !== STAGE_TUNING || !enoughLeaders(player)) return;
    const sender = player.getPacketSender();
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    Scenes.later(player, 1, () => sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF));
    Scenes.later(player, 4, () => {
      player.setAttribute(BAND_COMPLETE_ATTRIBUTE, true);
      setStage(player, STAGE_ALL_LEADERS);
      sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
      Scenes.fade(player, false);
      player.getMovementQueue().setBlockMovement(false);
    });
  }

  function nameInstrument(player, name) {
    player.setAttribute(INSTRUMENT_NAME_ATTRIBUTE, name);
    syncVarbits(player);
  }

  /**
   * What the quest does as a line shows (`before`) or as the player continues past it (`after`): live moves
   * the stage on the packet of the line itself (rsprox local 1003242: 10 at tick 798, 15 at 860, 25 at 963,
   * 35 at 1657, 50 at 4377).
   */
  const LINE_SHOWN = new Map([
    ["Are you learning, though? Because I am learning nothing from this.", (player) => setStage(player, STAGE_LEARN)],
    ["Yeah...", (player) => { if (quest.getStage(player) === STAGE_LEARN) setStage(player, STAGE_STORY); }],
    ["See ya!", (player) => setStage(player, STAGE_SHELLS)],
    ["I'll see what I can do.", (player) => setStage(player, STAGE_MATERIALS)],
    ["That one sounds absolutely awful. Yeet!", tossBadShell],
    ["Don't worry, flotsam never stays away from this island for very long. Yep, there it is!", returnFloatsam],
    ["Luckily, the rubbish didn't stay away from our island for long. Maybe you can just fish the materials for another one.", returnFloatsam],
    ["I didn't notice anything, but I will go and check.", (player) => remember(player, TOLD_COMMOTION_ATTRIBUTE)],
    ["Hmm-mmm! I got you!", (player) => remember(player, TOLD_GIRLS_ATTRIBUTE)],
    ["I can't tell you apart. That's really embarrassing.", (player) => remember(player, PLANT_PRACTICE_TALKED_ATTRIBUTE)],
    ["That's none of your business!", (player) => setStage(player, STAGE_ALL_LEADERS)],
    // The quiz crab turning the player away: the crab on the beach then offers to go over the ceremony again.
    ["That's ridiculous, I won't hear another word from you.", (player) => remember(player, QUIZ_FAILED_ATTRIBUTE)],
    ["No. You don't know enough about my kin. Begone.", (player) => remember(player, QUIZ_FAILED_ATTRIBUTE)],
    ["And you want me to listen to you? No. Begone.", (player) => remember(player, QUIZ_FAILED_ATTRIBUTE)],
    ["That was some strong stuff...", (player) => player.performAnimation(new Animation(WAKING_ANIMATIONS[0]))],
    ["The crabs... Was it all a dream or did it actually happen?", (player) => player.performAnimation(new Animation(WAKING_ANIMATIONS[1]))],
    ["I guess I will never know...", (player) => player.performAnimation(new Animation(WAKING_ANIMATIONS[2]))],
  ]);
  const QUIZ_WRONG_SUM = "I haven't figured out how to solve it, but I don't know what"; // his answer to "142."
  const LINE_CONTINUED = new Map([
    ["I've done enough talking. I'll wait here.", waitForLeaders],
    ["I will experiment, then!", (player) => setStage(player, STAGE_TUNING)],
  ]);

  function remember(player, attribute) {
    player.setAttribute(attribute, true);
    syncVarbits(player);
  }

  function handleLine(event) {
    const { player, npcId, text } = event;
    if (!CRAB_NPC_IDS.has(npcId) || typeof text !== "string") return;
    dressLine(event);
    const shown = LINE_SHOWN.get(text)
      ?? (text.startsWith(QUIZ_WRONG_SUM) ? (who) => remember(who, QUIZ_FAILED_ATTRIBUTE) : undefined);
    const continued = LINE_CONTINUED.get(text);
    if (shown) event.before = () => shown(player);
    if (continued) event.after = () => continued(player);
    Dance.line(event);
  }

  /** The head, side and animation live gives the line. */
  function dressLine(event) {
    const { player, npcId, step, text } = event;
    const byPlayer = typeof step?.player === "string";
    const animation = CHATHEADS[byPlayer ? "player" : "npc"][text];
    if (animation !== undefined) event.expression ??= animation;
    if (text === FIRST_WORDS) event.after = () => walkUpToCrab(player);
    if (byPlayer) return;
    const penguin = (step?.crabSpeaker ?? step?.speaker) === PENGUIN_NAME;
    event.speakerId = CHATHEADS.heads[text] ?? (penguin ? PENGUIN_CRAB_NPC_ID : crabHead(player, npcId));
    event.speakerName = penguin ? PENGUIN_NAME : CRAB_NAME;
    if (CHATHEADS.right.includes(text)) event.side = "right";
  }

  /** Whose head speaks for an NPC id: the main crab's form follows the quest, the penguin's double is a crab. */
  function crabHead(player, npcId) {
    if (npcId === PENGUIN_CRAB_NPC_ID) return BAND_CRAB_NPC_ID;
    if (!MAIN_CRAB_NPC_IDS.has(npcId)) return npcId;
    if (Dance.active(player)) return MAIN_CRAB_END_NPC_ID;
    return quest.getStage(player) >= STAGE_RECRUITING ? MAIN_CRAB_PRACTISING_RAW_NPC_ID : MAIN_CRAB_RAW_NPC_ID;
  }

  function spam(player, event) {
    event.handled = true;
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, event.text);
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (!CRAB_NPC_IDS.has(npcId) || !stepId) return;
    if (SIP_STEPS.has(stepId)) {
      spam(player, event);
      player.performAnimation(new Animation(SIP_ANIMATION));
      return;
    }
    if (WAKE_STEPS.has(stepId)) return spam(player, event);
    if (BOTTLE_VARIANTS.has(stepId) && !quest.isComplete(player)) {
      // Into the dream needs to be out of it, and back to reality needs to be in it.
      if ((stepId === REALITY_BLACKOUT_STEP) === Dream.active(player)) {
        event.handled = true;
        event.end = true;
        blackOut(player, stepId);
      }
      return;
    }
    if (stepId === SECOND_DOSE_STEP) {
      event.box = { statement: true };
      return;
    }
    if (stepId === NEXT_SHELL_STEP) return nextShell(player, event);
    if (stepId === SHELL_REACTION_STEP) return shellReaction(player, event);
    if (stepId === REMARK.id) return makeRemark(player, event);
    if (event.kind === "message" && handIns.get(player)?.item !== undefined && event.text.startsWith("You hand in ")) {
      // An item box with that shell; it goes when the box is continued.
      event.box = { items: [handIns.get(player).item] };
      event.after = () => takeShell(player);
      return;
    }
    if (stepId === SHY_CRAB_OUT_STEP || stepId === SHY_CRAB_BLUSH_STEP || stepId === SHY_CRAB_SCUTTER_STEP) {
      shyCrabNarration(player, event);
      return;
    }
    if (Dance.action(event)) return;
    if (stepId === PENGUIN_KICK_STEP) {
      event.handled = true;
      event.wait = (resume) => kickPenguin(player, resume);
      return;
    }
    const joinedBit = JOINED_STEP_BITS.get(stepId);
    if (joinedBit !== undefined) {
      recruitLeaves(player, event, joinedBit);
      return;
    }
    if (event.kind === "message" && (event.text === RECRUIT_APPEARS_TEXT || event.text === PENGUIN_APPEARS_TEXT)) showRecruit(player, event);
    if (stepId === INSTRUMENT_GIVEN_STEP) {
      event.box = { items: [INSTRUMENT_ITEM_ID], delayTicks: HAND_OVER_BOX_DELAY };
      handOverInstrument(player);
      return;
    }
    if (stepId === INSTRUMENT_ONE_NOTE_STEP || stepId === INSTRUMENT_TUNED_STEP) setStage(player, STAGE_TUNING);
    if (stepId === CRAB_VOICE_TRAILS_STEP) setStage(player, STAGE_PLEA);
    if (stepId === DANCE_BEGINS_STEP) {
      event.handled = true;
      event.end = true;
      setStage(player, STAGE_DANCE_READY);
      Dance.start(player);
      return;
    }
    if (stepId === DANCE_ENDS_STEP) {
      event.handled = true;
      event.end = true;
      setStage(player, STAGE_CEREMONY);
      Dance.end(player);
      return;
    }
    if (stepId === CEREMONY_START_STEP) {
      event.handled = true;
      event.end = true;
      startCeremony(player);
      return;
    }
    if (stepId === COLLECTION_FOUND_STEP) {
      event.box = { items: [SHELL_COLLECTION_ITEM_ID] };
      return;
    }
    // Everything else the quest narrates is a message box, but for the wait, which is a game message.
    if (event.kind === "message" && event.text !== SIT_WAIT_TEXT) event.box ??= { statement: true };
  }

  /** The shy crab's three boxes; she comes out beside her palm and the player steps up to her (tick 6230). */
  function shyCrabNarration(player, event) {
    if (event.npcId !== SHY_CRAB_NPC_ID && event.npcId !== SHY_CRAB_CONTENT_ID) return;
    event.handled = true;
    event.box = { statement: true };
    if (event.stepId === SHY_CRAB_OUT_STEP) {
      event.text = SHY_CRAB_OUT_TEXT;
      const shy = Dream.npcFor(player, "shy-crab");
      if (shy) player.setPositionToFace(shy.getLocation());
      event.after = () => stepBeside(player, Dream.npcFor(player, "shy-crab"));
      return;
    }
    if (event.stepId === SHY_CRAB_BLUSH_STEP) {
      player.setAttribute(SHY_CRAB_PROGRESS_ATTRIBUTE, SHY_CRAB_BLUSHING);
      event.text = SHY_CRAB_BLUSH_TEXT;
      syncVarbits(player);
      return;
    }
    event.text = SHY_CRAB_SCUTTER_TEXT;
    scutter(player, event, () => {
      player.setAttribute(SHY_CRAB_PROGRESS_ATTRIBUTE, SHY_CRAB_SCUTTERED);
      syncDream(player);
    });
  }

  /** A recruit is won over: it leaves its hiding place for the practice. */
  function recruitLeaves(player, event, joinedBit) {
    event.box = { statement: true };
    const spot = SPOTS.find((entry) => entry.joinBit === joinedBit);
    scutter(player, event, () => {
      Dream.removeNpc(player, recruitKey(spot));
      if (hasFlag(player, RECRUITED_ATTRIBUTE, joinedBit)) return;
      setFlag(player, RECRUITED_ATTRIBUTE, joinedBit);
      if (event.stepId === MAGIC_TREE_STEP) player.setAttribute(MAGIC_TREE_MET_ATTRIBUTE, true);
      if (event.stepId === DIPPER_STEP) player.setAttribute(DIPPER_MET_ATTRIBUTE, true);
      if (event.stepId === KID_CRAB_STEP) player.setAttribute(KID_CRAB_MET_ATTRIBUTE, true);
      syncDream(player);
    });
  }

  /**
   * A crab scutters away: a quick fade out and, a tick later, `move` with the fade back in and the box. The
   * player's own remark follows the box when it was the one that made the band big enough, or all there is.
   */
  function scutter(player, event, move) {
    const had = { enough: enoughLeaders(player), every: everyLeader(player) };
    event.box.delayTicks = SCUTTER_DELAY;
    Scenes.fade(player, true, SCUTTER_FADE_CYCLES);
    Scenes.later(player, SCUTTER_DELAY, () => {
      move();
      syncVarbits(player);
      Scenes.fade(player, false, SCUTTER_FADE_CYCLES);
    });
    event.after = () => {
      if (quest.getStage(player) >= STAGE_ALL_LEADERS) return;
      if (everyLeader(player) && !had.every) remarks.set(player, EVERY_LEADER_VARIANT);
      else if (enoughLeaders(player) && !had.enough) remarks.set(player, SIX_LEADERS_VARIANT);
    };
  }

  /** The remark a scutter left to make, said by the step that closes every hiding place's conversation. */
  const remarks = new Map();
  const REMARK = { type: "action", id: "crab-leaders-remark" };

  function makeRemark(player, event) {
    event.handled = true;
    const variant = remarks.get(player);
    remarks.delete(player);
    if (variant) event.steps = variantSteps(variant);
    else event.end = true;
  }

  /** The instrument changes claws in the dark (ticks 1847-1851). */
  function handOverInstrument(player) {
    const sender = player.getPacketSender();
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    Scenes.later(player, 1, () => sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF));
    Scenes.later(player, 2, () => {
      player.getInventory().deleteNumber(INSTRUMENT_ITEM_ID, 1);
      setStage(player, STAGE_RECRUITING);
      sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
      Scenes.fade(player, false);
    });
    Scenes.later(player, HAND_OVER_BOX_DELAY, () => player.getMovementQueue().setBlockMovement(false));
  }

  // ==========================================================================
  // Investigations
  // ==========================================================================

  function spotAt(objectId, location) {
    return (
      SPOTS.find(
        (spot) => spot.objectId === objectId && spot.x === location.x && spot.y === location.y
      ) ?? null
    );
  }

  function spotBit(spot) {
    return 1 << SPOTS.indexOf(spot);
  }

  function chatheadFor(spot) {
    return spot.chathead ?? BAND_CRAB_NPC_ID;
  }

  /** A hiding place's conversation from the crab coming out; the penguin's starts at the real crab once it is gone. */
  function spotSteps(player, spot) {
    const steps = [...variantSteps(spot.variant), REMARK];
    if (spot === PENGUIN_SPOT && penguinKicked(player)) return stepsAfter(steps, PENGUIN_KICK_STEP) ?? [];
    // The western bush: live opens with "A crab appears!", which the transcript leaves out.
    return spot.opensWith ? [{ type: "message", id: `crab-appears-${SPOTS.indexOf(spot)}`, text: spot.opensWith }, ...steps] : steps;
  }

  function investigateSpot(player, spot) {
    talkingSpot.set(player, spot);
    // Investigating while sitting stands the player up, and the crab keeps hiding.
    if (sitWaits.has(player)) standUp(player);
    const head = chatheadFor(spot);
    if (quest.isComplete(player) || crabHasLeft(player, spot)) {
      startTranscript(api, player, head, PAGE, DONE_JOINED_VARIANT);
      return;
    }
    if (Dream.npcFor(player, recruitKey(spot))) {
      startTranscript(api, player, head, PAGE, WHILE_OUT_VARIANT);
      return;
    }
    if (spot.first) {
      // The too-scared line until the player sits; the crab only comes out on the real Sit emote (handleEmote).
      setFlag(player, SCARED_ATTRIBUTE, spotBit(spot));
      startTranscript(api, player, head, PAGE, spot.first);
      return;
    }
    setFlag(player, MET_ATTRIBUTE, spotBit(spot));
    playSteps(player, head, spotSteps(player, spot));
  }

  /**
   * Whether a source tile touches the spot's loc (diagonals included) without being on it.
   * Live coaxed the 2x2 avium tree at 3046,2656 from 3047,2655 (Quest Helper's tile is
   * 3046,2655), and Quest Helper sits by the 1x1 palm at 3042,2637 from the diagonal 3041,2638.
   * Ours: any such tile counts; no recording sits further away.
   */
  function besideSpot(spot, at) {
    const definition = api.core.ObjectDefinition?.forId?.(spot.objectId);
    const turned = spot.rotation === 1 || spot.rotation === 3;
    const width = (turned ? definition?.getSizeY?.() : definition?.getSizeX?.()) ?? 1;
    const length = (turned ? definition?.getSizeX?.() : definition?.getSizeY?.()) ?? 1;
    const inside = at.x >= spot.x && at.x < spot.x + width && at.y >= spot.y && at.y < spot.y + length;
    return at.z === 0 && !inside
      && at.x >= spot.x - 1 && at.x <= spot.x + width && at.y >= spot.y - 1 && at.y <= spot.y + length;
  }

  // A sit waiting for its crab, per player: the spot, the source tile and a token for the timer.
  const sitWaits = new Map();

  /** The captured coax: after the too-scared line, Sit beside the hiding place and wait. */
  function handleEmote(event) {
    const { player, slot } = event;
    if (!player) return;
    // Any other emote stands the player up; the crab stays hidden.
    if (slot !== SIT_EMOTE_SLOT) {
      sitWaits.delete(player);
      return;
    }
    const spot = coaxableSpot(player);
    if (!spot) {
      sitWaits.delete(player);
      return;
    }
    // The spots are in source coordinates; in the dream the player stands on instance tiles.
    const here = Dream.toSource(player, player.getLocation());
    const current = sitWaits.get(player);
    if (current?.spot === spot && current.x === here.x && current.y === here.y) return; // still sitting here
    const waits = spot.objectId === CRAB_MAGIC_TREE_OBJECT_ID ? MAGIC_TREE_SIT_WAITS : SIT_WAITS;
    const wait = { spot, x: here.x, y: here.y, ticks: waits[Math.floor(Math.random() * waits.length)] };
    sitWaits.set(player, wait);
    player.sendMessage(SIT_WAIT_TEXT);
    waitForCrab(player, wait);
  }

  /** One tick of the wait: a step off the tile stands the player up and ends it. */
  function waitForCrab(player, wait) {
    Scenes.later(player, 1, () => {
      if (sitWaits.get(player) !== wait) return;
      const here = Dream.toSource(player, player.getLocation());
      if (here.x !== wait.x || here.y !== wait.y) {
        sitWaits.delete(player);
        return;
      }
      if (--wait.ticks > 0) waitForCrab(player, wait);
      else crabAppears(player, wait);
    });
  }

  /** The player stops sitting (the emote's loop never ends by itself). */
  function standUp(player) {
    sitWaits.delete(player);
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  }

  /** The scared crab still in hiding that the player is sitting beside, if any. */
  function coaxableSpot(player) {
    // The hiding places are the dream's own locs; the real island has none to sit by.
    if (!Dream.active(player) || quest.isComplete(player) || quest.getStage(player) < STAGE_TUNING) return null;
    const here = Dream.toSource(player, player.getLocation());
    for (const spot of SPOTS) {
      if (!spot.first || !hasFlag(player, SCARED_ATTRIBUTE, spotBit(spot))) continue;
      if (crabHasLeft(player, spot) || Dream.npcFor(player, recruitKey(spot))) continue;
      if (besideSpot(spot, here)) return spot;
    }
    return null;
  }

  /** The wait is over: the crab comes out if it is still waiting to be coaxed. */
  function crabAppears(player, wait) {
    sitWaits.delete(player);
    if (coaxableSpot(player) !== wait.spot) return;
    talkingSpot.set(player, wait.spot);
    setFlag(player, MET_ATTRIBUTE, spotBit(wait.spot));
    const steps = spotSteps(player, wait.spot);
    const waitIndex = steps.findIndex((step) => step?.type === "message" && step.text === SIT_WAIT_TEXT);
    playSteps(player, chatheadFor(wait.spot), steps.slice(waitIndex + 1));
  }

  // The spot whose crab the player last investigated, coaxed or talked to.
  const talkingSpot = new Map();

  /** The dream NPC key of the crab that is out by a hiding place: several can be out at once. */
  function recruitKey(spot) {
    return `recruit-${SPOTS.indexOf(spot)}`;
  }

  /** The crab of a hiding place is at practice: talked into it, or come by itself with the whole band. */
  function crabHasLeft(player, spot) {
    return spot.joinBit !== undefined && atPractice(player, spot.joinBit);
  }

  /**
   * "A crab appears!" (or the penguin's "A 'crab' appears!"): the crab is added by its hiding
   * place as the box opens, the player turns to it, and steps beside it once the box is continued.
   * It stays out until it scutters off, so one that would not join is still there to talk to.
   */
  function showRecruit(player, event) {
    const spot = talkingSpot.get(player);
    if (!spot || !Dream.active(player)) return;
    const id = event.text === PENGUIN_APPEARS_TEXT ? PENGUIN_CRAB_NPC_ID : BAND_CRAB_NPC_ID;
    const tile = spot.crabTile ?? Dream.toSource(player, player.getLocation());
    const crab = Dream.npc(player, recruitKey(spot), { id, x: tile.x, y: tile.y });
    if (!crab) return;
    player.setPositionToFace(crab.getLocation());
    event.after = () => {
      if (spot.first) standUp(player);
      stepBeside(player, crab);
    };
  }

  /** Talk-to on a crab that is out by its hiding place: its conversation again, without its coming out (tick 3967 on). */
  function talkToRecruit(player, spot) {
    talkingSpot.set(player, spot);
    const steps = spotSteps(player, spot);
    const out = steps.findIndex((step) => step.text === RECRUIT_APPEARS_TEXT || step.text === PENGUIN_APPEARS_TEXT);
    playSteps(player, chatheadFor(spot), steps.slice(out + 1));
  }

  /**
   * The player steps straight beside the crab: the first free tile west, east, south or north
   * of it that is one step away; no step when they already stand straight beside it. That is
   * every captured case: off the crab's tile west (3047,2655, 3053,2656) or east past a palm
   * (3041,2649, 3040,2647, 3037,2646), and from a diagonal to its south (3049,2657, 3045,2652).
   */
  function stepBeside(player, crab) {
    if (!crab?.isRegistered?.()) return;
    const at = crab.getLocation();
    const here = player.getLocation();
    const queue = player.getMovementQueue();
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const stepX = at.getX() + dx - here.getX();
      const stepY = at.getY() + dy - here.getY();
      if (Math.abs(stepX) > 1 || Math.abs(stepY) > 1) continue;
      if (stepX === 0 && stepY === 0) break;
      if (queue?.canWalk?.(stepX, stepY)) {
        queue.walkStep(stepX, stepY);
        break;
      }
    }
    player.setPositionToFace(at);
  }

  /** The player goes over to the main crab as the talk starts (ticks 660-661 and 1230). */
  function walkUpToCrab(player) {
    const crab = Dream.npcFor(player, "main-crab");
    if (!crab?.isRegistered?.()) return;
    api.core.PathFinder.calculateEntityRoute(player, crab, 1);
    player.setPositionToFace(crab.getLocation());
  }

  /** The penguin flies 20 tiles north into the sea (both recordings, here and in the dance). */
  function flyPenguin(player, from) {
    const sender = player.getPacketSender();
    const to = new Location(from.getX(), from.getY() + PENGUIN_FLY_TILES, from.getZ());
    sender.sendProjectile(from, to, 0, PENGUIN_FLY_CYCLES, PENGUIN_FLY_PROJECTILE, 0, 0, null, 0, PENGUIN_FLY_ANGLE, 0);
    sender.sendGraphic(Graphic.delayed(PENGUIN_SPLASH_GRAPHIC, PENGUIN_FLY_CYCLES), to);
  }

  /** The penguin's exit (capture ticks 6266-6277), then the conversation carries on with the crab. */
  function kickPenguin(player, resume) {
    const sender = player.getPacketSender();
    const key = recruitKey(PENGUIN_SPOT);
    // The penguin this kick is for: a re-investigate on the next tick spawns a new one it must not take.
    const penguin = Dream.npcFor(player, key);
    player.performAnimation(new Animation(PENGUIN_KICK_ANIMATION));
    sender.sendSound(PENGUIN_KICK_SOUND, 1, 10);
    Scenes.later(player, 1, () => {
      if (penguin && Dream.npcFor(player, key) === penguin) {
        const from = penguin.getLocation();
        Dream.removeNpc(player, key);
        flyPenguin(player, from);
      }
      sender.sendSound(PENGUIN_FLY_SOUND, 1, 0);
      Scenes.later(player, 1, () => {
        player.setAttribute(KICKED_PENGUIN_ATTRIBUTE, true);
        syncVarbits(player);
        sender.sendSound(PENGUIN_SPLASH_SOUND, 1, PENGUIN_SPLASH_SOUND_DELAY);
      });
    });
    Scenes.later(player, PENGUIN_CRAB_DELAY, () => {
      // Another place investigated meanwhile: the crab waits here until this one is investigated again.
      if (talkingSpot.get(player) === PENGUIN_SPOT) resume();
    });
  }


  // ==========================================================================
  // Items, ground items and interactions
  // ==========================================================================

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (!MATERIAL_ITEM_IDS.has(usedItemId) || !MATERIAL_ITEM_IDS.has(usedWithItemId)) return;
    event.handled = true;
    // The makings can be fished again as long as the ceremony has not been played.
    if (quest.getStage(player) < STAGE_INSTRUMENT || quest.isComplete(player)) return;
    if (!hasAllMaterials(player)) {
      player.sendMessage(NEED_MATERIALS_TEXT);
      return;
    }
    player.getInventory().deleteNumber(PLANK_ITEM_ID, 1);
    player.getInventory().deleteNumber(BARREL_ITEM_ID, 1);
    player.getInventory().deleteNumber(BOWSTRING_ITEM_ID, 1);
    player.getInventory().adds(INSTRUMENT_ITEM_ID, 1);
    player.setAttribute(INSTRUMENT_MADE_ATTRIBUTE, true);
    player.getPacketSender().sendSound(CRAFT_SOUND, 1, 0);
    setStage(player, STAGE_INSTRUMENT_MADE);
    itemBox(player, INSTRUMENT_ITEM_ID, CRAFT_MESSAGE_TEXT);
  }

  /** Using the net on the flotsam is its Net option (tick 1296). */
  function handleItemOnNpc(event) {
    if (event.itemId !== BIG_FISHING_NET_ITEM_ID || !FLOATSAM_NPC_IDS.has(event.npcId)) return;
    event.handled = true;
    netFloatsam(event.player, event.target);
  }

  function handleObjectInteraction(event) {
    const { player, objectId, clickType, location, definition } = event;
    const action = definition?.getActions?.()?.[clickType - 1];
    if (
      objectId === CRAB_BOTTLE_RAW_OBJECT_ID ||
      objectId === CRAB_BOTTLE_OBJECT_ID ||
      objectId === CRAB_BOTTLE_POST_OBJECT_ID
    ) {
      if (action !== "Drink" && action !== "Reminisce") return;
      event.handled = true;
      drinkFromBottle(player);
      return;
    }
    if (!Dream.active(player)) return;
    const at = Dream.toSource(player, location);
    const spot = spotAt(objectId, at);
    if (!spot) {
      if (Shells.playSandShell(player, objectId, new Location(location.x, location.y, location.z ?? 0))) event.handled = true;
      return;
    }
    if (action !== "Investigate") return;
    event.handled = true;
    if (spot.place === false) investigateShyCrabPalm(player);
    else investigateSpot(player, spot);
  }

  /** A shell taken off its own tile comes back there; the dream's net is noted, as it is not the player's to keep. */
  function handleGroundItemPickup(event) {
    const { player, groundItemId } = event;
    const dream = Dream.get(player);
    if (!dream) return;
    const location = Dream.toSource(player, event.location);
    const shellIndex = ALL_SHELL_ITEM_IDS.indexOf(groundItemId);
    if (shellIndex >= 0) {
      const tile = SHELL_TILES[shellIndex];
      if (tile.x === location.x && tile.y === location.y) dream.shellsTaken.set(shellIndex, dream.clock);
      return;
    }
    if (groundItemId === BIG_FISHING_NET_ITEM_ID && location.x === NET_TILE.x && location.y === NET_TILE.y) {
      setFlag(player, NET_PICKED_ATTRIBUTE, 1);
    }
  }

  /** Maps the old 1..8 ladder onto the live 5..63 values once. */
  function migrateStage({ player }) {
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) === STAGE_VERSION) return;
    const old = quest.getStage(player);
    const migrated = { 1: 25, 2: 30, 3: 45, 4: 47, 5: 50, 6: 55, 7: 60, 8: 63 }[old];
    if (migrated !== undefined) quest.setStage(player, migrated);
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
  }

  /**
   * Fills sub-state that older saves could not record. A handed-in count of
   * seven proves all seven colours were consumed; partial counts prove nothing
   * about which colours, so they are left at 0 rather than guessed.
   */
  function migrateSubState(player) {
    if (handedShellCount(player) >= SHELL_COUNT) {
      player.setAttribute(SHELLS_HANDED_MASK_ATTRIBUTE, (1 << SHELL_COUNT) - 1);
    }
    // The old plugin only knew "met"; that proves the crab was found, not that
    // the captured blush/scutter conversation ran.
    if (shyCrabProgress(player) === SHY_CRAB_HIDDEN && player.getAttribute(SHY_CRAB_ATTRIBUTE) === true) {
      player.setAttribute(SHY_CRAB_PROGRESS_ATTRIBUTE, SHY_CRAB_FOUND);
    }
  }

  /** Login is always on the real beach: the dream and the ceremony end with the session. */
  function handleLogin({ player }) {
    if (player.getAttribute(IN_INSTANCE_ATTRIBUTE) === true) {
      player.setAttribute(IN_INSTANCE_ATTRIBUTE, false);
      player.moveTo(new Location(BEACH_TILE.x, BEACH_TILE.y, 0));
    }
    refreshQuestList(player);
    migrateSubState(player);
    syncVarbits(player);
  }

  function handleBootstrap({ player }) {
    if (!player) return;
    migrateStage({ player });
    migrateSubState(player);
    syncVarbits(player);
  }

  function handleLogout({ player }) {
    // Before the rebuild tick the player is still in the dream, so the ceremony's area cannot
    // end it: stop it here, or it would build and play for an offline player.
    Ceremony.end(player, true);
    netting.delete(player);
    sitWaits.delete(player);
    talkingSpot.delete(player);
    handIns.delete(player);
    remarks.delete(player);
    Scenes.cancel(player);
    Scenes.closeFade(player);
  }

  /** The dream's headache: no boat, no teleport, no chest, until the bottle wakes the player. */
  function canBoardDream(event) {
    if (event.allow === false || !Dream.active(event.player)) return;
    event.allow = false;
    event.reason = null; // live answers with a message box, not a chat message
    mesbox(event.player, DREAM_BOAT_REFUSAL);
  }

  function canTeleportDream(event) {
    if (!Dream.active(event.player)) return;
    event.allow = false;
    event.player.sendMessage(DREAM_TELEPORT_REFUSAL);
  }

  function canPicklockDream(event) {
    if (event.allow === false || !Dream.active(event.player)) return;
    event.allow = false;
    playSteps(event.player, MAIN_CRAB_NPC_ID, variantSteps("drinking-from-bottle-attempting-to-picklock-the-rusty-chest"));
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    return buildCrabQuestJournal({
      stage: questHandle.isComplete(player) ? STAGE_COMPLETE : questHandle.getStage(player),
      dreaming: Dream.active(player),
      instrument: instrumentName(player),
      enoughLeaders: leaderCount(player) >= SIX_LEADER_COUNT,
      leadersReady: enoughLeaders(player),
      commotion: player.getAttribute(TOLD_COMMOTION_ATTRIBUTE) === true,
      penguin: penguinKicked(player),
      girls: player.getAttribute(TOLD_GIRLS_ATTRIBUTE) === true,
      crush: shyCrabProgress(player) >= SHY_CRAB_SCUTTERED,
    });
  }

  function grantReward(player, _quest, options = {}) {
    // Without a scroll to wake up from (::quest, a league's completed quests) the collection comes at once.
    if (options.scroll === false) takeCollection(player);
    else asleep.add(player);
    player.getSkillManager().addExperiences(Skill.SAILING, 10000);
    player.getSkillManager().addExperiences(Skill.FISHING, 3000);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(RECRUITED_ATTRIBUTE);
  api.persistAttribute(KICKED_PENGUIN_ATTRIBUTE, false);
  api.persistAttribute(SCARED_ATTRIBUTE);
  api.persistAttribute(MET_ATTRIBUTE);
  api.persistAttribute(SHELLS_HANDED_ATTRIBUTE);
  api.persistAttribute(SHELLS_HANDED_MASK_ATTRIBUTE, 0);
  api.persistAttribute(NET_PICKED_ATTRIBUTE);
  api.persistAttribute(OWN_NET_ATTRIBUTE, false);
  api.persistAttribute(MATERIALS_FISHED_ATTRIBUTE);
  api.persistAttribute(FLOATSAM_CAUGHT_ATTRIBUTE, 0);
  api.persistAttribute(BAND_COMPLETE_ATTRIBUTE, false);
  api.persistAttribute(IN_INSTANCE_ATTRIBUTE, false, { boundToPlace: true });
  api.persistAttribute(INSTRUMENT_MADE_ATTRIBUTE);
  api.persistAttribute(INSTRUMENT_NAME_ATTRIBUTE);
  api.persistAttribute(MAGIC_TREE_MET_ATTRIBUTE);
  api.persistAttribute(DIPPER_MET_ATTRIBUTE);
  api.persistAttribute(KID_CRAB_MET_ATTRIBUTE);
  api.persistAttribute(PLANT_PRACTICE_TALKED_ATTRIBUTE);
  api.persistAttribute(QUIZ_FAILED_ATTRIBUTE, false);
  api.persistAttribute(TOLD_COMMOTION_ATTRIBUTE, false);
  api.persistAttribute(TOLD_GIRLS_ATTRIBUTE, false);
  api.persistAttribute(SHY_CRAB_ATTRIBUTE, false);
  api.persistAttribute(SHY_CRAB_PROGRESS_ATTRIBUTE, 0);
  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "crab_quest",
    name: "Crab Quest",
    varpId: 5739,
    varbitId: STAGE_VARBIT,
    startedValue: STAGE_START,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    // The scroll's own lines and model (rsprox local 1003242, tick 4894).
    rewardText: [
      "1 Quest Point",
      "10,000 Sailing XP",
      "3,000 Fishing XP",
      "Some colourful seashells",
      "A nagging doubt that you",
      "might have just dreamt all of",
      "this",
    ],
    completionJingleId: COMPLETION_JINGLE,
    scrollItemId: INSTRUMENT_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("sailing:can-board", canBoardDream);
  api.onCustomEvent("teleport:can-start", canTeleportDream);
  api.onCustomEvent("thieving:can-picklock-chest", canPicklockDream);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("player:emote", handleEmote);
  api.onCustomEvent("quest:completed-scroll-closed", wakeUp);
  api.onCustomEvent("interface:closed", completionScrollGone);
  api.onNpcInteraction(handleNpcInteraction);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onGroundItemPickup(handleGroundItemPickup);
  api.onPlayerLogin(migrateStage);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onPlayerLogout(handleLogout);
};
