/**
 * Grim Tales (members).
 *
 * The words come from the "Grim Tales" transcript page (research pack
 * /tmp/tsps-quest-dumps/GrimTales.page.json); this plugin supplies the variant
 * selection for Sylas, Grimgnash, Rupert and Miazrqa, the prose-condition
 * answers, the missing quest scenery, the item/object interactions and the reward.
 *
 * Stages (varbit 2783 "grim_quest", varp 1016; confirmed with
 * `./node_modules/.bin/ts-node scripts/lookup-gameval.ts varbit grim`):
 *   0 not started
 *   1 Sylas asked for the griffin feather and Rupert's helmet
 *   2 feather given to Sylas
 *   3 met Rupert in the tower (he asks you to speak to Miazrqa)
 *   4 Miazrqa asked for her pendant; door key available
 *   5 pendant taken from the mouse hole
 *   6 pendant returned; Rupert freed and gave his helmet
 *   7 helmet given to Sylas; magic beans and the golden goblin story received
 *   8 beans planted in the earth mound
 *   9 beanstalk grown (watering-can stage done)
 *  10 Glod defeated; golden goblin on the ground
 *  11 golden goblin given to Sylas; he asks for the beanstalk to be cut down
 *  12 beanstalk shrunk with shrink-me-quick
 *  13 beanstalk chopped down
 *  14 complete
 *
 * Source: OSRS Wiki (https://oldschool.runescape.wiki/w/Grim_Tales, /Quick_guide
 * and /Transcript:Grim_Tales), plus the cache dumps for ids and placements.
 *
 * Gaps / approximations:
 * - the beard is the cache map's own multilocs 24776 (foot) and 24774 (the window Rupert leans out
 *   of), shown by varbit 3710; the plugin registers only the music stand, on first login. The pendant is the cache map's own multiloc 24886
 *   (varbit 3721: Pendant 24780 / Rock 24781), answered by its shown child;
 * - the beanstalk is the cache map's own multiloc 24884 at 2921,3424 (varbit 3714: Earth Mound
 *   24730, Bean Mound 24731, Beanstalk 24733 and, shrunk, 24735, Beanstump 24738), so each player
 *   sees their own. The climbs and Glod's fight are in Glod.GrimTales.js;
 * - the witch's gramophone (multiloc 24882 on varbit 3700) winds up stuck, is kicked
 *   to its full tune and turns off, exactly as rsprox 3246 (rev 233) ticks 1149-1198
 *   records; it is available with no quest requirement (Wiki: Gramophone, quest None).
 * - the piano is the cache's interface 535 (grim_piano), played as rsprox 3246
 *   (rev 233, a finished account) ticks 3263-4982 plays it: Play resets grim_pianotrack and
 *   silences the music (song 147), every key always answers "Play a(n) <note>" with its synth
 *   sound, a wrong note resets the track, the Demo button plays its melody over song 147, and
 *   its X says "You decide to leave the piano alone." with jingle 266 before the area's song
 *   comes back. The right tune leaves the track at 10, and on the pendant task opens the
 *   compartment. Ours: finishing the tune shows the compartment layers the way that capture
 *   shows them on opening; any other close restores the music without the line;
 * - the music sheet is given silently (the transcript page has no line for
 *   searching the music stand);
 * - Grimgnash's lash-out drains 20% of current hitpoints (wiki) but is floored
 *   at 1 hitpoint so the chat cannot kill;
 * - drinking shrink-me-quick, the way into the mouse hole, is in Shrinking.GrimTales.js, which says what no
 *   recording shows. The mouse-hole exits teleport back to the witch's house cellar;
 * - the tower door and the trapdoor are shown locked for the whole quest (the
 *   princess cut-scene is flavour); the crumbling wall's Thieving and the
 *   beard's Agility checks use current (boostable) levels;
 * - start requirements (Witch's House and the five skills) are checked in the
 *   transcript's requirement condition;
 * - Miazrqa's pendant menu "jump above"/"previous" jumps re-enter the branch they
 *   are in, so stage 3's variant is preprocessed (fixPendantSteps) to keep the
 *   "I need a key for the house." branch reachable;
 * - the import sends the right answer to Grimgnash into the next answer's attack, so his
 *   first conversation is preprocessed too (joinBedtimeStory).
 */
module.exports = function registerGrimTalesQuest(api) {
  const {
    Animation,
    CountdownTask,
    Equipment,
    GameObject,
    ItemDefinition,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    Skill,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, loadTranscripts } = require("../QuestRuntime");
  const Herblore = require("../../skills/herblore/Common.Herblore");
  const { taken } = require("../../world/Landing");

  const PAGE = "Grim Tales";

  // Chatheads (the indexed transcript pages), used for every replay.
  const SYLAS_NPC_ID = NpcIdentifiers.SYLAS; // 5118
  const GRIMGNASH_NPC_ID = NpcIdentifiers.GRIMGNASH; // 5119
  const RUPERT_NPC_ID = NpcIdentifiers.RUPERT_THE_BEARD; // 5120, tower spawn
  const RUPERT_NPC_IDS = new Set([
    NpcIdentifiers.RUPERT_THE_BEARD, // 5120
    NpcIdentifiers.RUPERT_THE_BEARD_2, // 5121
    NpcIdentifiers.RUPERT_THE_BEARD_3, // 5123
    NpcIdentifiers.RUPERT_THE_BEARD_4, // 5124
  ]);
  const MIAZRQA_NPC_ID = NpcIdentifiers.MIAZRQA; // 5125
  const MIAZRQA_PENDANT_VARIANT = "looking-for-miazrqa-s-pendant";
  const DWARF_OPTION_PREFIX = "I see there is an embarrassed-looking dwarf";
  const GLOD_NPC_ID = NpcIdentifiers.GLOD; // 5129
  const DRAIN_PIPE_NPC_ID = 5122; // "Drain pipe"; no generated identifier (cache dump)
  const GRIM_DIALOGUE_NPC_IDS = new Set([
    SYLAS_NPC_ID,
    GRIMGNASH_NPC_ID,
    RUPERT_NPC_ID,
    MIAZRQA_NPC_ID,
    DRAIN_PIPE_NPC_ID,
  ]);

  const VARP_GRIM_TALES = 1016; // "grim_quest" sits at bits 0-7
  const VARBIT_GRIM_TALES = 2783;

  const STAGE_STARTED = 1;
  const STAGE_FEATHER_GIVEN = 2;
  const STAGE_RUPERT_MET = 3;
  const STAGE_PENDANT_TASK = 4;
  const STAGE_PENDANT_FOUND = 5;
  const STAGE_RUPERT_FREED = 6;
  const STAGE_BEANS_OBTAINED = 7;
  const STAGE_BEAN_PLANTED = 8;
  const STAGE_BEANSTALK_GROWN = 9;
  const STAGE_GOBLIN_OBTAINED = 10;
  const STAGE_GOBLIN_GIVEN = 11;
  const STAGE_STALK_SHRUNK = 12;
  const STAGE_STALK_CUT = 13;
  const STAGE_COMPLETE = 14;
  // Native completion floor: cache DB row 68 column 19, read by script 4024/4029.
  // Quest Helper's last loadSteps key is 50; the cache requires grim_quest >= 60.
  const COMPLETION_VARBIT_VALUE = 60;
  const QH_VARBITS = {
    griffinAsleep: 3717,
    dwarfQuest: 3694,
    dwarfVisible: 3701,
    stalkState: 3714,
    giantDead: 3715,
    headFound: 3716,
    pianoTrack: 3697,
    pianoUsed: 3698,
    beardClimb: 3710,
    featherGiven: 3719,
    pendantHeld: 3721,
  };

  // Items (ItemIdentifiers.ts).
  const GRIFFIN_FEATHER_ITEM_ID = ItemIdentifiers.GRIFFIN_FEATHER; // 11196
  const MIAZRQAS_PENDANT_ITEM_ID = ItemIdentifiers.MIAZRQAS_PENDANT; // 11197
  const MUSIC_SHEET_ITEM_ID = ItemIdentifiers.MUSIC_SHEET; // 11198
  const RUPERTS_HELMET_ITEM_ID = ItemIdentifiers.RUPERTS_HELMET; // 11199
  const DWARVEN_HELMET_ITEM_ID = ItemIdentifiers.DWARVEN_HELMET; // 11200
  const SHRINKING_RECIPE_ITEM_ID = ItemIdentifiers.SHRINKING_RECIPE; // 11202
  const TO_DO_LIST_ITEM_ID = ItemIdentifiers.TO_DO_LIST; // 11203
  const SHRINK_ME_QUICK_ITEM_ID = ItemIdentifiers.SHRINK_ME_QUICK; // 11204
  const SHRUNK_OGLEROOT_ITEM_ID = ItemIdentifiers.SHRUNK_OGLEROOT; // 11205
  const GOLDEN_GOBLIN_ITEM_ID = ItemIdentifiers.GOLDEN_GOBLIN; // 11210
  const MAGIC_BEANS_ITEM_ID = ItemIdentifiers.MAGIC_BEANS; // 11211
  const DOOR_KEY_ITEM_ID = ItemIdentifiers.DOOR_KEY; // 2409, "a key to the Witch's house's front door"
  const SEED_DIBBER_ITEM_ID = ItemIdentifiers.SEED_DIBBER; // 5343
  const TARROMIN_POTION_UNF_ITEM_IDS = new Set([
    ItemIdentifiers.TARROMIN_POTION_UNF_, // 95
    ItemIdentifiers.TARROMIN_POTION_UNF__2, // 96
  ]);
  // Full watering can -> next dose down; 5331 is the empty can.
  const WATERING_CAN_DOSES = new Map([
    [ItemIdentifiers.WATERING_CAN_8_, ItemIdentifiers.WATERING_CAN_7_],
    [ItemIdentifiers.WATERING_CAN_7_, ItemIdentifiers.WATERING_CAN_6_],
    [ItemIdentifiers.WATERING_CAN_6_, ItemIdentifiers.WATERING_CAN_5_],
    [ItemIdentifiers.WATERING_CAN_5_, ItemIdentifiers.WATERING_CAN_4_],
    [ItemIdentifiers.WATERING_CAN_4_, ItemIdentifiers.WATERING_CAN_3_],
    [ItemIdentifiers.WATERING_CAN_3_, ItemIdentifiers.WATERING_CAN_2_],
    [ItemIdentifiers.WATERING_CAN_2_, ItemIdentifiers.WATERING_CAN_1_],
    [ItemIdentifiers.WATERING_CAN_1_, ItemIdentifiers.WATERING_CAN],
  ]);
  const GRICOLLERS_CAN_ITEM_ID = ItemIdentifiers.GRICOLLERS_CAN; // 13353, its water is Farming's to keep

  // Objects (ObjectIdentifiers.ts).
  const TOWER_DOOR_OBJECT_ID = ObjectIdentifiers.DOOR_500; // 24759
  const CRUMBLING_WALL_OBJECT_IDS = new Set([
    ObjectIdentifiers.CRUMBLING_WALL_4, // 24749
    ObjectIdentifiers.CRUMBLING_WALL_5, // 24880
  ]);
  const DRAIN_PIPE_OBJECT_ID = ObjectIdentifiers.DRAIN_PIPE; // 24723
  const BEARD_OBJECT_ID = ObjectIdentifiers.BEARD; // 24767, shown by the multiloc 24776 at the tower's foot
  const TOWER_WINDOW_OBJECT_ID = 24774; // multiloc at 2968,3467,2: Window, or Rupert (Talk-to, Climb-down)
  const TOWER_TRAPDOOR_OBJECT_ID = ObjectIdentifiers.TRAPDOOR_63; // 15523
  const FEATHERS_OBJECT_ID = ObjectIdentifiers.FEATHERS; // 24841
  const MOUND_SIGNPOST_OBJECT_ID = ObjectIdentifiers.SIGNPOST_28; // 15522, by the earth mound
  const PIANO_OBJECT_ID = ObjectIdentifiers.PIANO_5; // 24721, Play
  const PIANO_OPEN_OBJECT_ID = ObjectIdentifiers.PIANO_6; // 24722, Play + Search
  const MUSIC_STAND_OBJECT_ID = ObjectIdentifiers.MUSIC_STAND; // 24728
  const EARTH_MOUND_OBJECT_ID = ObjectIdentifiers.EARTH_MOUND; // 24730
  const BEAN_MOUND_OBJECT_ID = ObjectIdentifiers.BEAN_MOUND; // 24731
  const BEANSTALK_OBJECT_ID = ObjectIdentifiers.BEANSTALK_2; // 24733, Climb + Chop
  const SHRUNK_BEANSTALK_OBJECT_ID = ObjectIdentifiers.BEANSTALK_4; // 24735, Chop
  const BEANSTUMP_OBJECT_ID = ObjectIdentifiers.BEANSTUMP; // 24738
  const CLOUD_BEANSTALK_OBJECT_ID = ObjectIdentifiers.BEANSTALK_7; // 24819, Climb-down
  const PENDANT_OBJECT_ID = ObjectIdentifiers.PENDANT; // 24780
  const MOUSE_HOLE_OBJECT_ID = ObjectIdentifiers.MOUSE_HOLE_3; // 24799
  const GRATE_OBJECT_ID = ObjectIdentifiers.GRATE; // 24802
  const NAILS_UP_OBJECT_ID = ObjectIdentifiers.NAILS; // 24795
  const NAILS_DOWN_OBJECT_ID = ObjectIdentifiers.NAILS_2; // 24796
  const BEANSTALK_OBJECT_IDS = new Set([BEANSTALK_OBJECT_ID, SHRUNK_BEANSTALK_OBJECT_ID]);
  const PIANO_OBJECT_IDS = new Set([PIANO_OBJECT_ID, PIANO_OPEN_OBJECT_ID]);
  // Multiloc 24882 (grim_grammaphone) on varbit 3700 (grim_gramma_check): the morphs are
  // 0 static 24724 (Wind-up), 1 windup 24726 (Kick), 2 ready 24725 (Turn-Off), 3 kicked 24727 (no op).
  const GRAMOPHONE_OBJECT_ID = 24882;
  const GRAMOPHONE_CHILD_IDS = new Set([
    ObjectIdentifiers.GRAMOPHONE, // 24724 static
    ObjectIdentifiers.GRAMOPHONE_2, // 24725 ready
    ObjectIdentifiers.GRAMOPHONE_3, // 24726 windup
    ObjectIdentifiers.GRAMOPHONE_4, // 24727 kicked
  ]);

  // World tiles (wiki pins; the mound/beanstalk objects come from the cache map
  // signpost and the "Earth Mound" page: x=2921 y=3424 pin, 3x3 object).
  const EARTH_MOUND_TILE = { x: 2921, y: 3424, z: 0 }; // multiloc 24884, 3x3
  const BEARD_GROUND_TILE = { x: 2968, y: 3464, z: 0 };
  const TOWER_TOP_TILE = { x: 2969, y: 3467, z: 2 };
  const BEARD_CLIMB_ANIMATION = 828; // human_reachforladder
  const BEARD_CLIMB_DELAY = 25;
  const BUSY_VARBIT = 12393;
  const TOWER_TOP_AREA = { minX: 2965, maxX: 2971, minY: 3466, maxY: 3472 };
  const PIANO_TILE = { x: 2907, y: 9870, z: 0 }; // cache parent 24881, 2x1 piano
  const GRAMOPHONE_TILE = { x: 2904, y: 3474, z: 0 }; // cache multiloc 24882, witch's house ground floor
  const MUSIC_STAND_TILE = { x: 2900, y: 9875, z: 0 };
  const PENDANT_TILE = { x: 2279, y: 5555, z: 3 }; // cache multiloc 24886 (varbit 3721)
  /**
   * In front of the mouse hole (24799 at 2275,5528), as live (rsprox.com fa746e61c0834004a78ca44d04ed3a17, revision 243, normal
   * world 512, tick 11053); the tiles beside the hole are solid.
   */
  const MOUSE_HOLE_ENTRY_TILE = { x: 2276, y: 5528, z: 0 };
  /** Where the potion used to put the player, inside the wall: someone who logged out there is still on it. */
  const OLD_MOUSE_HOLE_ENTRY_TILE = { x: 2275, y: 5530, z: 0 };
  /** The mouse hole's map square, with its floors above. */
  const MOUSE_HOLE = { minX: 2240, maxX: 2303, minY: 5504, maxY: 5567 };
  const CELLAR_TILE = { x: 2907, y: 9876, z: 0 };

  /** The room with the mouse hole in the witch's house, on the ground floor: its six tiles between its two doors. */
  const MOUSE_HOLE_ROOM = { minX: 2901, maxX: 2903, minY: 3466, maxY: 3467, levels: [0] };
  const AURA_MESSAGE_ID = "L8_Hq5"; // "You sense a strange magical aura around you as you enter this room."

  // Piano (interface 535, grim_piano): the wiki tune is E F E D C (right hand), then A E G A
  // (left hand). Components 68-81 are the keys (lower C..B then upper C..B), 82 the Demo
  // button, 84 Open compartment and 86 Search compartment. Every press is in rsprox 3246
  // (rev 233) ticks 3263-4014: "Play a(n) <note>" and that key's synth sound, grim_pianotrack
  // counting the tune and a wrong note putting it back to 0; the finished account there logs
  // in with the track at 10 and the compartment open.
  const PIANO_TUNE = ["upper-e", "upper-f", "upper-e", "upper-d", "upper-c", "a", "e", "g", "a"];
  const PIANO_INTERFACE_ID = 535;
  const pianoKey = (child, note, message, sound) => [(PIANO_INTERFACE_ID << 16) | child, { note, message, sound }];
  const PIANO_BUTTON_NOTES = new Map([
    pianoKey(68, "c", "Play a C", 3696),
    pianoKey(69, "d", "Play a D", 3698),
    pianoKey(70, "e", "Play an E", 3700),
    pianoKey(71, "f", "Play an F", 3702),
    pianoKey(72, "g", "Play a G", 3704),
    pianoKey(73, "a", "Play an A", 3692),
    pianoKey(74, "b", "Play a B", 3694),
    pianoKey(75, "upper-c", "Play an Upper C", 3697),
    pianoKey(76, "upper-d", "Play an Upper D", 3699),
    pianoKey(77, "upper-e", "Play an Upper E", 3701),
    pianoKey(78, "upper-f", "Play an Upper F", 3703),
    pianoKey(79, "upper-g", "Play an Upper G", 3705),
    pianoKey(80, "upper-a", "Play an Upper A", 3693),
    pianoKey(81, "upper-b", "Play an Upper B", 3695),
  ]);
  const PIANO_DEMO_BUTTON = (PIANO_INTERFACE_ID << 16) | 82;
  const PIANO_OPEN_BUTTON = (PIANO_INTERFACE_ID << 16) | 84;
  const PIANO_SEARCH_BUTTON = (PIANO_INTERFACE_ID << 16) | 86;
  const PIANO_OPEN_LAYER = (PIANO_INTERFACE_ID << 16) | 2;
  const PIANO_OPEN_COMPARTMENT_LAYER = (PIANO_INTERFACE_ID << 16) | 83;
  const PIANO_SEARCH_LAYER = (PIANO_INTERFACE_ID << 16) | 85;
  const PIANO_TRACK_DONE = 10;
  const PIANO_PROGRESS_ATTRIBUTE = "grim-tales:piano-progress";
  const PIANO_OPEN_MESSAGE_ID = "j_cFAe";
  const PIANO_PLAY_MESSAGE = "You decide to play on the piano."; // rsprox 3246 tick 3263
  const PIANO_DEMO_MESSAGE = "The piano plays a nice melody..."; // rsprox 3246 tick 3921
  const PIANO_DEMO_JINGLE_ID = 262; // the Demo button's 32,000 ms midi_jingle (rsprox 3246 tick 3921)
  const PIANO_CLOSE_JINGLE_ID = 266; // the 1,000 ms "silence" jingle of leaving the piano (rsprox 3246 tick 4982)
  const PIANO_LEAVE_MESSAGE = "You decide to leave the piano alone."; // rsprox 3246 tick 4982
  const PIANO_CLOSE_BUTTON = (PIANO_INTERFACE_ID << 16) | 66;
  /** The area track playing before the piano silenced it, to start again when the piano closes. */
  const pianoSavedTracks = new WeakMap();
  /** Who closed the piano with its own X (535:66), which alone sends the leaving line and jingle. */
  const pianoClosedByButton = new WeakSet();
  // rsprox 3246 tick 3263: the area's song, then 147 fading out at 50, and the window's "Now playing" blanked.
  const PIANO_SILENCE_FADES = { fadeOutDelay: 0, fadeOutSpeed: 50, fadeInDelay: 0, fadeInSpeed: 0 };
  const SONG_NO_FADES = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
  const PIANO_SPACE_MESSAGE = "You need more inventory space to search the piano.";
  // The found-piano copies, rsprox 3246 tick 4008 (the transcript's first search merges these).
  const PIANO_RECIPE_LINE = "You find another copy of the Shrinking Potion Recipe sealed in a small part of the piano.";
  const PIANO_TODOLIST_LINE = "There is another copy of the Witch's To-Do List attached to the back of the panel door.";

  const BITS_ATTRIBUTE = "quest.grim_tales.bits";
  const RUPERT_HELMET_GIVEN_ATTRIBUTE = "grim-tales:rupert-helmet-given";
  const BIT_RUPERT_SPOKEN = 1 << 0;
  const BIT_RUPERT_INTRO = 1 << 1;
  const BIT_BEARD_DOWN = 1 << 2;
  const BIT_STORY_INTRO = 1 << 3;
  const BIT_GRIFFIN_ASLEEP = 1 << 4;
  const BIT_PIANO_OPEN = 1 << 5;
  const BIT_PIANO_SEARCHED = 1 << 6;
  const BIT_RUPERT_SEEN = 1 << 7; // talked to at his window

  const GOBLIN_VARIANT = "the-final-battle-speaking-to-sylas-after-defeating-glod";
  const GREETING_OPTION = "I heard you were a great and mighty Griffin!";
  const STORY_VARIANT = "obtaining-grimgnash-s-feather-putting-grimgnash-to-sleep";
  // The Grimgnash story's "fast asleep" endings (message step ids).
  const GRIFFIN_SLEEP_STEP_IDS = new Set(["iJPYA9", "S259BU", "0aew0m", "aXvQHi"]);
  // The wrong-story lash-outs (action step ids).
  const GRIFFIN_LASH_STEP_IDS = new Set([
    "uTkcMa", "GWj6Rg", "rUuvyP", "5CqreZ", "EsUIwu", "9QZfVO", "qEadwe", "BmYTAz",
    "zZV-ZZ", "V0aEhm", "newYLJ", "kHapTe", "gzBAli", "rEGCdb", "JNKFvr", "c1fukz", "oIhtkX",
  ]);

  let quest;
  let worldInstalled = false;
  let messageIndex = null;
  const installedObjects = [];
  /** Glod is fought until his goblin is owned: once lost, it is won again from him (Wiki, Golden goblin). */
  const glod = require("./Glod.GrimTales")(api, {
    fights: (player) => quest.getStage(player) === STAGE_BEANSTALK_GROWN
      || (quest.getStage(player) === STAGE_GOBLIN_OBTAINED && !api.core.Bank.owns(player, GOLDEN_GOBLIN_ITEM_ID)),
  });
  const shrinking = require("./Shrinking.GrimTales")(api, {
    potion: SHRINK_ME_QUICK_ITEM_ID,
    vial: ItemIdentifiers.VIAL,
    hole: [MOUSE_HOLE_ENTRY_TILE.x, MOUSE_HOLE_ENTRY_TILE.y, MOUSE_HOLE_ENTRY_TILE.z],
    inHole: (location) => within(location, MOUSE_HOLE),
  });

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  /** Carried or in a bank tab (Bank.owns: not a placeholder or the search tab): a banked pendant is still the player's, so none is taken again. */
  const ownsPendant = (player) => api.core.Bank.owns(player, MIAZRQAS_PENDANT_ITEM_ID);

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
    syncQuestHelperState(player);
  }

  function pianoProgress(player) {
    return Math.max(0, Math.min(PIANO_TRACK_DONE, Number(player.getAttribute(PIANO_PROGRESS_ATTRIBUTE)) || 0));
  }

  function questHelperStageValue(stage, player) {
    if (stage >= STAGE_COMPLETE) return COMPLETION_VARBIT_VALUE;
    if (stage >= STAGE_STALK_CUT) return 50;
    if (stage >= STAGE_GOBLIN_GIVEN) return 40;
    if (stage >= STAGE_BEANSTALK_GROWN) return 30;
    if (stage >= STAGE_BEANS_OBTAINED) return 20;
    if (stage === STAGE_RUPERT_FREED && player?.getAttribute(RUPERT_HELMET_GIVEN_ATTRIBUTE)) return 19;
    if (stage >= STAGE_STARTED) return 10;
    return 0;
  }

  /**
   * grim_beard_climb (3710): 1 once Rupert has spoken through the pipe, 2 with the beard down, 3 once
   * met at the window, 4 when he is free and the beard is gone (rsprox_transcripts/243/972856.txt).
   * Someone who is still up there keeps 3, or the window would have no way down.
   */
  function beardClimbValue(player, stage) {
    const upstairs = player.getLocation().getZ() === TOWER_TOP_TILE.z && nearArea(player, TOWER_TOP_AREA);
    if (stage >= STAGE_RUPERT_FREED) return upstairs ? 3 : 4;
    if (stage >= STAGE_RUPERT_MET || hasBit(player, BIT_RUPERT_SEEN)) return 3;
    if (hasBit(player, BIT_BEARD_DOWN)) return 2;
    return Number(hasBit(player, BIT_RUPERT_SPOKEN));
  }

  function syncQuestHelperState(player) {
    if (!quest) return;
    const stage = quest.getStage(player);
    let dwarfQuest = 0;
    // Finished accounts log in with grim_dwarfquest = 30 (rsprox_transcripts/241/900028.txt and
    // 233/03243.txt, tick 0, normal worlds). No recording shows the step that sets it, so 30 is sent
    // from completion only.
    if (stage >= STAGE_COMPLETE) dwarfQuest = 30;
    else if (stage >= STAGE_RUPERT_FREED) dwarfQuest = 25;
    else if (stage >= STAGE_PENDANT_TASK) dwarfQuest = 20;
    else if (stage >= STAGE_RUPERT_MET) dwarfQuest = 15;
    else if (hasBit(player, BIT_BEARD_DOWN)) dwarfQuest = 10;
    else if (hasBit(player, BIT_RUPERT_SPOKEN)) dwarfQuest = 5;
    const stalkState = stage >= STAGE_STALK_CUT ? 4
      : stage >= STAGE_STALK_SHRUNK ? 3
      : stage >= STAGE_BEANSTALK_GROWN ? 2
       : stage >= STAGE_BEAN_PLANTED ? 1 : 0;
    player.getPacketSender()
      .sendVarbit(VARBIT_GRIM_TALES, questHelperStageValue(stage, player))
      .sendVarbit(QH_VARBITS.griffinAsleep, Number(hasBit(player, BIT_GRIFFIN_ASLEEP)))
      .sendVarbit(QH_VARBITS.dwarfQuest, dwarfQuest)
      .sendVarbit(QH_VARBITS.dwarfVisible, Number(stage >= STAGE_RUPERT_FREED))
      .sendVarbit(QH_VARBITS.stalkState, stalkState)
      .sendVarbit(QH_VARBITS.giantDead, Number(stage >= STAGE_GOBLIN_OBTAINED))
      .sendVarbit(QH_VARBITS.headFound, Number(hasBit(player, BIT_PIANO_SEARCHED)))
      .sendVarbit(QH_VARBITS.pianoTrack, pianoProgress(player))
      .sendVarbit(QH_VARBITS.pianoUsed, Number(hasBit(player, BIT_PIANO_OPEN)))
      .sendVarbit(QH_VARBITS.beardClimb, beardClimbValue(player, stage))
      .sendVarbit(QH_VARBITS.featherGiven, Number(stage >= STAGE_FEATHER_GIVEN))
      // Stays 1 after the hand-in: finished accounts log in with grim_have_pendant = 1
      // (rsprox_transcripts/241/900028.txt and 233/03243.txt, tick 0, normal worlds).
      .sendVarbit(QH_VARBITS.pendantHeld, Number(stage >= STAGE_RUPERT_FREED
        || (stage === STAGE_PENDANT_FOUND && ownsPendant(player))));
  }

  /** Destroying the pendant shows it at the mouse-hole spot again (grim_have_pendant = 0). */
  function handleItemDestroyed({ player, itemId }) {
    if (itemId === MIAZRQAS_PENDANT_ITEM_ID && player) syncQuestHelperState(player);
  }

  function handleQuestStageChanged({ player, key }) {
    if (key === "grim_tales") syncQuestHelperState(player);
  }

  function playVariant(player, npcId, variant, select) {
    return startTranscript(api, player, npcId, PAGE, variant, select);
  }

  /** Text of a message step on the Grim Tales page, so replays stay on the wiki words. */
  function pageMessage(stepId) {
    if (!messageIndex) {
      messageIndex = new Map();
      const walk = (steps) => {
        for (const step of steps ?? []) {
          if (step.type === "message" && step.id) messageIndex.set(step.id, step.text);
          for (const option of step.options ?? []) walk(option.steps);
          walk(step.steps);
        }
      };
      const record = loadTranscripts(api)?.[PAGE];
      for (const steps of Object.values(record?.variants ?? {})) walk(steps);
    }
    return messageIndex.get(stepId);
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    if (skills.getCurrentLevel(Skill.FARMING) < 45) return false;
    if (skills.getCurrentLevel(Skill.HERBLORE) < 52) return false;
    if (skills.getCurrentLevel(Skill.THIEVING) < 58) return false;
    if (skills.getCurrentLevel(Skill.AGILITY) < 59) return false;
    if (skills.getCurrentLevel(Skill.WOODCUTTING) < 71) return false;
    const request = { player, key: "witchs_house", complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function isAxe(itemId) {
    const name = String(ItemDefinition.forId(itemId)?.getName?.() ?? "");
    // "Dragon axe", "Rune axe", ... but not "Dragon battleaxe" or "Rune pickaxe".
    return /(^| )axe$/i.test(name);
  }

  function hasAxe(player) {
    const inventory = player.getInventory();
    for (let slot = 0; slot < 28; slot++) {
      const item = inventory.get(slot);
      if (item && isAxe(item.getId())) return true;
    }
    const weapon = player.getEquipment().get(Equipment.WEAPON_SLOT);
    return Boolean(weapon && isAxe(weapon.getId()));
  }

  /** Uses one watering-can dose; false when no can carries water. */
  function useWateringCan(player, itemId, itemSlot) {
    const inventory = player.getInventory();
    if (itemId === GRICOLLERS_CAN_ITEM_ID) {
      const pour = { player, slot: itemSlot, used: false };
      api.emitCustomEvent("farming:use-water", pour);
      return pour.used;
    }
    for (const [canId, nextId] of WATERING_CAN_DOSES) {
      if (held(player, canId)) {
        inventory.deleteNumber(canId, 1);
        inventory.adds(nextId, 1);
        return true;
      }
    }
    return false;
  }

  /** Mirror the player one tile across a wall object (ClockTower's step-through). */
  function stepThrough(player, location) {
    const current = player.getLocation();
    const dx = current.getX() - location.x;
    const dy = current.getY() - location.y;
    const destination =
      Math.abs(dx) >= Math.abs(dy)
        ? new Location(location.x - (dx >= 0 ? 1 : -1), location.y, current.getZ())
        : new Location(location.x, location.y - (dy >= 0 ? 1 : -1), current.getZ());
    player.moveTo(destination);
  }

  function within(position, area) {
    return (
      position.getX() >= area.minX &&
      position.getX() <= area.maxX &&
      position.getY() >= area.minY &&
      position.getY() <= area.maxY
    );
  }

  function nearArea(player, area) {
    return within(player.getLocation(), area);
  }

  // ---------------------------------------------------------------------------
  // World setup (scenery the cache maps do not place)
  // ---------------------------------------------------------------------------

  function sameTile(location, tile) {
    return location.getX() === tile.x && location.getY() === tile.y && location.getZ() === tile.z;
  }

  /** Event locations are plain { x, y, z } objects (sameTile takes a Location). */
  function atTile(location, tile) {
    return Boolean(location) && location.x === tile.x && location.y === tile.y && location.z === tile.z;
  }

  function registerQuestObject(objectId, tile, type = 10) {
    const object = new GameObject(objectId, new Location(tile.x, tile.y, tile.z), type, 0, null);
    ObjectManager.register(object, true);
    installedObjects.push(object);
    return object;
  }

  function installWorld() {
    if (worldInstalled) return;
    worldInstalled = true;
    // The cache piano transforms per player from varbit 3698; do not register
    // a shared replacement object when one player solves the tune.
    registerQuestObject(MUSIC_STAND_OBJECT_ID, MUSIC_STAND_TILE);
    // Grimgnash is already a cache spawn (6274, transformed to 5119 by grim_griffin_asleep).
    // Spawning 5119 here produced a second griffin at a different tile.
  }

  // ---------------------------------------------------------------------------
  // Dialogue: variant selection, conditions, lines, choices, actions
  // ---------------------------------------------------------------------------

  function sylasVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return { page: "Sylas", variant: "after-grim-tales" };
    if (stage === 0) return "getting-started";
    if (stage === STAGE_STARTED) {
      return held(player, GRIFFIN_FEATHER_ITEM_ID)
        ? "obtaining-grimgnash-s-feather-giving-sylas-the-feather"
        : "getting-started-speaking-to-sylas-again";
    }
    if (stage === STAGE_RUPERT_FREED) {
      return held(player, RUPERTS_HELMET_ITEM_ID)
        || player.getAttribute(RUPERT_HELMET_GIVEN_ATTRIBUTE)
        ? "getting-sylas-magic-bean-returning-to-sylas"
        : "getting-started-speaking-to-sylas-again";
    }
    if (stage === STAGE_BEANS_OBTAINED && !held(player, MAGIC_BEANS_ITEM_ID)) {
      // No separate reclaim wording is present in the transcript. Reuse only its
      // canonical bean receipt tail, avoiding the false helmet hand-in conversation.
      return {
        variant: "getting-sylas-magic-bean-returning-to-sylas",
        select: selectBeanReceiptSteps,
      };
    }
    if (stage <= STAGE_PENDANT_FOUND) return "getting-started-speaking-to-sylas-again";
    if (stage <= STAGE_BEAN_PLANTED) return "getting-sylas-magic-bean-asking-sylas-about-the-bean-again";
    if (stage === STAGE_BEANSTALK_GROWN || stage === STAGE_GOBLIN_OBTAINED) {
      if (stage === STAGE_GOBLIN_OBTAINED && held(player, GOLDEN_GOBLIN_ITEM_ID)) {
        return GOBLIN_VARIANT;
      }
      return "the-final-battle-talking-to-sylas-after-growing-the-beanstalk";
    }
    if (stage <= STAGE_STALK_SHRUNK) return "the-final-battle-asking-sylas-how-to-cut-down-the-stock";
    if (stage === STAGE_STALK_CUT) {
      return player.getInventory().isFull()
        ? "finishing-the-quest-talking-to-sylas-without-a-free-inventory-space"
        : "finishing-the-quest-finishing-up";
    }
    return null;
  }

  /**
   * "Excellent work, Player!": the one line on this page that kept the RuneScape Wiki's stand-in for the player's
   * name, which the others write as "[player name]".
   */
  function namePlayer(steps) {
    return steps.map((step) => (step.speaker === "Sylas" && step.text?.startsWith("Excellent work, Player!")
      ? { ...step, text: step.text.replace("Player", "[player name]") }
      : step));
  }

  /** The goblin's hand-in uses the player's name; every other talk keeps the page-context path. */
  function talkToSylas(event) {
    const { player, npc, npcId } = event;
    if (npcId !== SYLAS_NPC_ID || sylasVariant(player, quest.getStage(player)) !== GOBLIN_VARIANT) return false;
    event.handled = true;
    api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: GOBLIN_VARIANT, select: namePlayer });
    return true;
  }

  function selectBeanReceiptSteps(steps) {
    const lineIndex = steps.findIndex((step) =>
      step.type === "line" && step.speaker === "Sylas" && step.text === "Here are the beans as promised.");
    const actionIndex = steps.findIndex((step, index) =>
      index > lineIndex && step.type === "action" && step.id === "4ncaBB");
    if (lineIndex < 0 || actionIndex !== lineIndex + 1) return [];
    return steps.slice(lineIndex, actionIndex + 1);
  }

  function miazrqaVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return { page: "Miazrqa", variant: "standard-dialogue-after-completion-of-grim-tales" };
    if (stage <= STAGE_FEATHER_GIVEN) {
      return hasBit(player, BIT_RUPERT_SPOKEN)
        ? "entering-the-tower-speaking-with-miazrqa-after-first-dialogue-with-rupert"
        : "entering-the-tower-talking-to-miazrqa-before-speaking-with-rupert";
    }
    if (stage === STAGE_RUPERT_MET) return "looking-for-miazrqa-s-pendant";
    if (stage === STAGE_PENDANT_TASK) return "looking-for-miazrqa-s-pendant-talking-to-miazrqa-again-before-leaving";
    if (stage === STAGE_PENDANT_FOUND && held(player, MIAZRQAS_PENDANT_ITEM_ID)) return "looking-for-miazrqa-s-pendant-returning-miazrqa-s-pendant";
    if (stage === STAGE_PENDANT_FOUND) return "looking-for-miazrqa-s-pendant-talking-to-miazrqa-again-before-leaving";
    return "looking-for-miazrqa-s-pendant-talking-to-miazrqa-again";
  }

  /**
   * The cousin-guess menu's wiki "jump above" resolves back into the option it is
   * in, so the runtime's jump_to replays the same wrong guess until MAX_JUMPS and
   * "I need a key for the house." is never reached. Fold the guesses back onto
   * the menu, let the correct guess continue into the question menu the
   * "first-cousin" answer reaches, and make the question menu's "previous"
   * jumps replay itself rather than the guess menu.
   */
  function fixPendantSteps(steps) {
    const clone = JSON.parse(JSON.stringify(steps));
    const walk = (list) => {
      for (const step of list ?? []) {
        if (step.type === "choice" && Array.isArray(step.options)) {
          const continuation = step.options.find((option) =>
            String(option.text ?? "").startsWith("Your first-cousin, once removed?")
          );
          const correct = step.options.find((option) =>
            String(option.text ?? "").startsWith("Your second-cousin, twice removed?")
          );
          const questions = continuation?.steps?.[continuation.steps.length - 1];
          if (correct && questions) {
            for (const option of step.options) {
              const jump = (option.steps ?? []).findIndex((entry) => entry.type === "jump");
              if (jump === -1) continue;
              if (option === correct) option.steps.splice(jump, 1, JSON.parse(JSON.stringify(questions)));
              else option.steps[jump] = { type: "jump", reference: "other" };
            }
          }
          for (const option of step.options) {
            for (const entry of option.steps ?? []) {
              if (entry.type === "jump" && entry.reference === "previous") entry.reference = "other";
            }
          }
        }
        walk(step.steps);
        for (const option of step.options ?? []) walk(option.steps);
      }
    };
    walk(clone);
    return clone;
  }

  /** Stage 3's pendant menu needs its looping wiki jumps rewritten; other stages keep the page-context path. */
  function talkToMiazrqa(event) {
    const { player, npc, npcId } = event;
    if (npcId !== MIAZRQA_NPC_ID || quest.getStage(player) !== STAGE_RUPERT_MET) return false;
    event.handled = true;
    api.emitCustomEvent("npc-dialogue:start", {
      player,
      npc,
      npcId,
      variant: MIAZRQA_PENDANT_VARIANT,
      select: fixPendantSteps,
    });
    return true;
  }

  function rupertVariant(player, stage) {
    if (stage < STAGE_FEATHER_GIVEN) return null; // pre-quest: the tower page's own variant
    if (stage === STAGE_FEATHER_GIVEN) return "entering-the-tower-speaking-to-rupert-in-the-tower";
    if (stage === STAGE_RUPERT_MET) return "entering-the-tower-speaking-to-rupert-again-2";
    if (stage === STAGE_PENDANT_TASK) return "looking-for-miazrqa-s-pendant-talking-to-rupert-before-looking-for-miazrqa-s-pendant";
    if (stage === STAGE_PENDANT_FOUND) return "looking-for-miazrqa-s-pendant-talking-to-rupert-the-beard-before-handing-the-pendant";
    if (stage === STAGE_RUPERT_FREED && !held(player, RUPERTS_HELMET_ITEM_ID)) {
      return "looking-for-miazrqa-s-pendant-speaking-with-rupert";
    }
    return { page: "Rupert the Beard", variant: "after-grim-tales" };
  }

  function grimgnashVariant(player, stage) {
    if (hasBit(player, BIT_GRIFFIN_ASLEEP)) return "obtaining-grimgnash-s-feather-trying-to-talk-to-grimgnash-after-he-s-asleep";
    if (stage >= STAGE_STARTED && stage < STAGE_COMPLETE) {
      return hasBit(player, BIT_STORY_INTRO)
        ? STORY_VARIANT
        : { variant: "obtaining-grimgnash-s-feather-initial-conversation-with-grimgnash", select: joinBedtimeStory };
    }
    return { page: "Grimgnash", variant: "before-grim-tales" };
  }

  function selectVariant({ npcId, player }) {
    if (!player) return null;
    const stage = quest.getStage(player);
    if (npcId === SYLAS_NPC_ID) return sylasVariant(player, stage);
    if (npcId === MIAZRQA_NPC_ID) return miazrqaVariant(player, stage);
    if (RUPERT_NPC_IDS.has(npcId)) return rupertVariant(player, stage);
    if (npcId === GRIMGNASH_NPC_ID) return grimgnashVariant(player, stage);
    return null;
  }

  /**
   * The transcript's "below" after GREETING_OPTION is the bedtime story, but the import points that jump at the menu's
   * next option, where he attacks. The RuneScape Wiki's transcript prints the reply in place: his "Hmm. When Grimgnash
   * little grifflet", then the story as told on a later visit.
   */
  function joinBedtimeStory(steps) {
    const story = loadTranscripts(api)?.[PAGE]?.variants?.[STORY_VARIANT] ?? [];
    const from = story.findIndex((step) => step.speaker === "Grimgnash" && step.text?.startsWith("Hmm. When Grimgnash little grifflet"));
    if (from < 0) return steps;
    const joined = (option) => {
      const jump = option.text === GREETING_OPTION ? option.steps.findIndex((step) => step.type === "jump") : -1;
      return jump < 0 ? option : { ...option, steps: [...option.steps.slice(0, jump), ...story.slice(from)] };
    };
    return steps.map((step) => (step.type === "choice" ? { ...step, options: step.options.map(joined) } : step));
  }

  /** Grimgnash's cache option is "Talk-To" (capital T), so he has no generic Talk-to. */
  function talkToGrimgnash(event) {
    const { player } = event;
    const choice = grimgnashVariant(player, quest.getStage(player));
    const variant = typeof choice === "string" ? choice : choice.variant;
    const page = typeof choice === "object" && choice.page ? choice.page : PAGE;
    startTranscript(api, player, GRIMGNASH_NPC_ID, page, variant, choice.select);
    event.handled = true;
  }

  function answerCondition(event) {
    const { npcId, player, stepId } = event;
    if (!player || !stepId || !GRIM_DIALOGUE_NPC_IDS.has(npcId)) return null;
    switch (stepId) {
      case "7a_R6r": // If the player does not have the requirements to begin the quest
        return !meetsRequirements(player);
      case "KTNiA9": // If the player already owns a Griffin feather
        return held(player, GRIFFIN_FEATHER_ITEM_ID);
      case "g_ZNbn": // If the player hasn't spoken to Rupert before starting the quest
        return !hasBit(player, BIT_RUPERT_SPOKEN);
      case "MDKJT6": // If the player has previously spoken to Rupert before starting the quest
        return hasBit(player, BIT_RUPERT_SPOKEN);
      case "TpT0Oe": // If the player doesn't own the Door key
        return !held(player, DOOR_KEY_ITEM_ID);
      case "IwfacL": // If the player already has the key
        return held(player, DOOR_KEY_ITEM_ID);
      default:
        return null;
    }
  }

  function handleDialogueChoice(event) {
    const { player, npcId, option } = event;
    if (!player || typeof option !== "string") return;
    if (npcId === GRIMGNASH_NPC_ID && option === GREETING_OPTION) {
      setBit(player, BIT_STORY_INTRO);
      return;
    }
    if (
      npcId === MIAZRQA_NPC_ID &&
      option.startsWith(DWARF_OPTION_PREFIX) &&
      quest.getStage(player) === STAGE_RUPERT_MET
    ) {
      quest.setStage(player, STAGE_PENDANT_TASK);
    }
  }

  // World 512 rev 243 fa746e61c0834004a78ca44d04ed3a17, t12404–12460.
  // Keep the transcript wording and the player's name. Each break follows the listed words.
  const epilogue = [
    ["Have you cut down", 567],
    ["Yes, it's done.", 567],
    ["Good work,", 569, "We've", "a great"],
    ["I'm glad I could help.", 567],
    ["Now, let me reward", 568, "wondered"],
    ["It did indeed", 567],
    ["Ah, yes! However", 569, "a tiny", "made by a"],
    ["Not knowing", 568, "tucked it"],
    ["Not more potions", 575],
    ["Relax, my friend", 568, "It is"],
    ["Oh! Well,", 567],
    ["Yes, indeed!", 569, "never", "Poor"],
    ["Anyway, I have removed", 570, "you may", "Don't worry,", "you in"],
  ];

  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (!player || typeof text !== "string") return;
    const stage = quest.getStage(player);
    if (npcId === SYLAS_NPC_ID) {
      if (event.playing?.page === PAGE && event.playing.variant === "finishing-the-quest-finishing-up") {
        const line = epilogue.find(([start]) => text.startsWith(start));
        if (line) {
          event.expression = line[1];
          for (const end of line.slice(2)) event.text = event.text.replace(end + " ", end + "<br>");
        }
        return;
      }
      if (stage === 0 && text.startsWith("Ahhh, good day young adventurer. A good day indeed!")) {
        quest.setStage(player, STAGE_STARTED);
        return;
      }
      if (stage === STAGE_STARTED && text.startsWith("Ah! Good work. Let me take that from you then.")) {
        if (held(player, GRIFFIN_FEATHER_ITEM_ID)) player.getInventory().deleteNumber(GRIFFIN_FEATHER_ITEM_ID, 1);
        quest.setStage(player, STAGE_FEATHER_GIVEN);
        return;
      }
      if (stage === STAGE_GOBLIN_OBTAINED && text.startsWith("First, let me take that goblin from you.")) {
        if (!held(player, GOLDEN_GOBLIN_ITEM_ID)) return;
        player.getInventory().deleteNumber(GOLDEN_GOBLIN_ITEM_ID, 1);
        quest.setStage(player, STAGE_GOBLIN_GIVEN);
        return;
      }
      return;
    }
    if (RUPERT_NPC_IDS.has(npcId) && stage === STAGE_FEATHER_GIVEN && text.startsWith("Ah! Straight to the point, eh, what?")) {
      quest.setStage(player, STAGE_RUPERT_MET);
    }
  }

  function lashOut(event) {
    const { player } = event;
    const skills = player.getSkillManager();
    const hitpoints = skills.getCurrentLevel(Skill.HITPOINTS);
    const damage = Math.max(1, Math.ceil(hitpoints * 0.2));
    skills.setCurrentLevel(Skill.HITPOINTS, Math.max(1, hitpoints - damage), true);
  }

  function givePianoLoot(player) {
    if (hasBit(player, BIT_PIANO_SEARCHED)) return;
    const inventory = player.getInventory();
    const missingSlots = [SHRINKING_RECIPE_ITEM_ID, TO_DO_LIST_ITEM_ID]
      .filter((itemId) => !held(player, itemId)).length;
    const rootsStack = ItemDefinition.forId(SHRUNK_OGLEROOT_ITEM_ID).isStackable();
    const missingRoots = Math.max(0, 2 - inventory.getAmount(SHRUNK_OGLEROOT_ITEM_ID));
    const rootSlots = rootsStack
      ? Number(!held(player, SHRUNK_OGLEROOT_ITEM_ID))
      : missingRoots;
    if (missingSlots + rootSlots > inventory.getFreeSlots()) {
      player.sendMessage(PIANO_SPACE_MESSAGE);
      return;
    }
    if (!held(player, SHRINKING_RECIPE_ITEM_ID)) inventory.adds(SHRINKING_RECIPE_ITEM_ID, 1);
    if (!held(player, TO_DO_LIST_ITEM_ID)) inventory.adds(TO_DO_LIST_ITEM_ID, 1);
    if (missingRoots > 0) inventory.adds(SHRUNK_OGLEROOT_ITEM_ID, missingRoots);
    setBit(player, BIT_PIANO_SEARCHED);
  }

  function handleDialogueAction(event) {
    const { player, npcId, stepId } = event;
    if (!player || !stepId || !GRIM_DIALOGUE_NPC_IDS.has(npcId)) return;
    if (GRIFFIN_SLEEP_STEP_IDS.has(stepId)) {
      setBit(player, BIT_GRIFFIN_ASLEEP);
      return;
    }
    if (GRIFFIN_LASH_STEP_IDS.has(stepId)) {
      lashOut(event);
      return;
    }
    switch (stepId) {
      case "aLgFIp": // Rupert's beard is let down.
        setBit(player, BIT_BEARD_DOWN);
        break;
      case "CzhK4D": // You quickly take a feather while Grimgnash is sleeping.
        if (!held(player, GRIFFIN_FEATHER_ITEM_ID)) player.getInventory().adds(GRIFFIN_FEATHER_ITEM_ID, 1);
        break;
      case "Q0UzpC": // receive Door key
        if (!held(player, DOOR_KEY_ITEM_ID)) player.getInventory().adds(DOOR_KEY_ITEM_ID, 1);
        if (quest.getStage(player) === STAGE_RUPERT_MET) quest.setStage(player, STAGE_PENDANT_TASK);
        break;
      case "1fP9ED": // receive Shrinking recipe, To-do list and 2 Shrunk ogleroot
        givePianoLoot(player);
        break;
      case "kF0r9w": // receive Rupert's helmet
        if (!held(player, RUPERTS_HELMET_ITEM_ID)) player.getInventory().adds(RUPERTS_HELMET_ITEM_ID, 1);
        break;
      case "scnFAs": // give Rupert's helmet
        if (held(player, RUPERTS_HELMET_ITEM_ID)) {
          player.getInventory().deleteNumber(RUPERTS_HELMET_ITEM_ID, 1);
          if (quest.getStage(player) === STAGE_RUPERT_FREED) {
            player.setAttribute(RUPERT_HELMET_GIVEN_ATTRIBUTE, 1);
            syncQuestHelperState(player);
          }
        }
        break;
      case "4ncaBB": // receive Magic beans
        if (!held(player, MAGIC_BEANS_ITEM_ID)) {
          const inventory = player.getInventory();
          if (inventory.getFreeSlots() < 1) return;
          inventory.adds(MAGIC_BEANS_ITEM_ID, 1);
          if (!held(player, MAGIC_BEANS_ITEM_ID)) return;
        }
        if (quest.getStage(player) === STAGE_RUPERT_FREED) {
          player.setAttribute(RUPERT_HELMET_GIVEN_ATTRIBUTE, 0);
          quest.setStage(player, STAGE_BEANS_OBTAINED);
        }
        break;
      case "6CrztP": // You hand over the pendant.
        if (!held(player, MIAZRQAS_PENDANT_ITEM_ID)) return;
        player.getInventory().deleteNumber(MIAZRQAS_PENDANT_ITEM_ID, 1);
        if (quest.getStage(player) === STAGE_PENDANT_FOUND) quest.setStage(player, STAGE_RUPERT_FREED);
        break;
      case "kDhVWf": // Congratulations! Quest complete!
        if (quest.getStage(player) !== STAGE_STALK_CUT) return;
        if (player.getInventory().isFull()) {
          player.getInventory().full();
          return;
        }
        quest.complete(player);
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // The griffin's feather
  // ---------------------------------------------------------------------------

  function takeFeather(event) {
    const { player } = event;
    event.handled = true;
    if (!quest.isStarted(player)) {
      startTranscript(api, player, GRIMGNASH_NPC_ID, "Grimgnash", "before-grim-tales-trying-to-take-from-the-pile-of-feathers");
      return;
    }
    if (!hasBit(player, BIT_GRIFFIN_ASLEEP)) {
      startTranscript(api, player, GRIMGNASH_NPC_ID, "Grimgnash", "before-grim-tales-trying-to-take-from-the-pile-of-feathers");
      return;
    }
    if (held(player, GRIFFIN_FEATHER_ITEM_ID)) {
      const message = pageMessage("z2qI_4");
      if (message) player.sendMessage(message);
      return;
    }
    playVariant(player, GRIMGNASH_NPC_ID, "obtaining-grimgnash-s-feather-taking-the-griffin-feather");
  }

  function handleItemOnNpc(event) {
    const { player, itemId, npcId } = event;
    if (npcId === GRIMGNASH_NPC_ID) {
      event.handled = true;
      if (!quest.isStarted(player)) {
        startTranscript(api, player, GRIMGNASH_NPC_ID, "Grimgnash", "before-grim-tales-using-an-item-on-grimgnash");
        return;
      }
      playVariant(player, GRIMGNASH_NPC_ID, "obtaining-grimgnash-s-feather-using-any-item-on-grimgnash");
      return;
    }
    if (npcId === MIAZRQA_NPC_ID) {
      event.handled = true;
      playVariant(player, MIAZRQA_NPC_ID, "entering-the-tower-using-any-item-on-miazrqa");
    }
  }

  // ---------------------------------------------------------------------------
  // The tower (Rupert and Miazrqa)
  // ---------------------------------------------------------------------------

  function talkIntoPipe(event) {
    const { player } = event;
    event.handled = true;
    const firstIntro = !hasBit(player, BIT_RUPERT_INTRO);
    if (firstIntro) setBit(player, BIT_RUPERT_INTRO);
    if (hasBit(player, BIT_BEARD_DOWN)) {
      playVariant(player, DRAIN_PIPE_NPC_ID, "entering-the-tower-speaking-to-rupert-through-the-drain-pipe-after-he-let-down-his-beard");
    } else if (firstIntro) {
      playVariant(player, DRAIN_PIPE_NPC_ID, "entering-the-tower-speaking-to-rupert-through-the-pipe");
    } else {
      playVariant(player, DRAIN_PIPE_NPC_ID, "entering-the-tower-speaking-to-rupert-again");
    }
    setBit(player, BIT_RUPERT_SPOKEN);
  }

  /** The beard hangs from the moment Rupert lets it down until he is free. */
  const beardHangs = (player) => hasBit(player, BIT_BEARD_DOWN) && quest.getStage(player) < STAGE_RUPERT_FREED;

  /** Both ways (rsprox 243/972856 ticks 10461 and 10581): the reach at once, busy a tick on, there with its line after two. */
  function scaleBeard(player, variant, { x, y, z }) {
    const movement = player.getMovementQueue(), start = player.getLocation().clone();
    if (movement.isMovementBlocked()) return;
    movement.reset().setBlockMovement(true);
    player.performAnimation(new Animation(BEARD_CLIMB_ANIMATION, BEARD_CLIMB_DELAY));
    const climb = {}; // its own key: a cancelled task would leave the player held
    const still = () => player.isRegistered() && player.getHitpoints() > 0 && player.getLocation().equals(start);
    TaskManager.submit(new CountdownTask(climb, 1, () => { if (still()) player.getPacketSender().sendVarbit(BUSY_VARBIT, 1); }));
    TaskManager.submit(new CountdownTask(climb, 2, () => {
      movement.setBlockMovement(false);
      player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
      if (!still()) return;
      playVariant(player, RUPERT_NPC_ID, variant);
      player.moveTo(new Location(x, y, z));
      syncQuestHelperState(player);
    }));
  }

  function climbBeard(event) {
    const { player, location } = event;
    event.handled = true;
    if (location.z >= 1) return scaleBeard(player, "entering-the-tower-climbing-down-rupert-s-beard", BEARD_GROUND_TILE);
    if (!beardHangs(player)) return;
    if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < 59) {
      player.sendMessage("You need an Agility level of 59 to climb up here.");
      return;
    }
    scaleBeard(player, "entering-the-tower-climbing-up-rupert-s-beard", TOWER_TOP_TILE);
  }

  /** Rupert at his window: the recorded tower has no Rupert to talk to but this object (Talk-to, Climb-down). */
  function useTowerWindow(event) {
    const { player } = event;
    if (event.clickType === 3) {
      climbBeard(event);
      return;
    }
    if (event.clickType !== 1) return;
    event.handled = true;
    if (beardHangs(player)) setBit(player, BIT_RUPERT_SEEN); // the varbit goes to 3 with his first line (tick 10467)
    const choice = rupertVariant(player, quest.getStage(player)) ?? { page: "Rupert the Beard", variant: "before-grim-tales" };
    const { page, variant } = typeof choice === "string" ? { page: PAGE, variant: choice } : choice;
    startTranscript(api, player, RUPERT_NPC_ID, page, variant);
  }

  function climbCrumblingWall(event) {
    const { player } = event;
    event.handled = true;
    if (player.getSkillManager().getCurrentLevel(Skill.THIEVING) < 58) {
      playVariant(player, MIAZRQA_NPC_ID, "entering-the-tower-trying-to-climb-the-crumbled-wall-without-the-thieving-level");
      return;
    }
    stepThrough(player, event.location);
  }

  function enterTowerDoor(event) {
    const { player } = event;
    if (quest.isComplete(player)) return; // let Doors.plugin handle it after the quest
    event.handled = true;
    playVariant(player, MIAZRQA_NPC_ID, "entering-the-tower-attempting-to-enter-the-tower-door");
  }

  function openTowerTrapdoor(event) {
    event.handled = true;
    playVariant(event.player, RUPERT_NPC_ID, "entering-the-tower-attempting-to-leave-the-tower-through-the-trapdoor");
  }

  // ---------------------------------------------------------------------------
  // Miazrqa's pendant (witch's house and mouse hole)
  // ---------------------------------------------------------------------------

  /**
   * Outside the piano step the Witch's House lines answer instead, as game messages (Witch's
   * House capture 20261108T030409 ticks 197 and 231, Grim Tales not started).
   */
  const PIANO_IDLE_MESSAGE = "You decide not to attract the attention of the witch by playing on the piano.";
  const MUSIC_STAND_IDLE_MESSAGE = "You can't see anything of interest on the stand.";

  function searchMusicStand(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) !== STAGE_PENDANT_TASK || held(player, MUSIC_SHEET_ITEM_ID)) {
      player.sendMessage(MUSIC_STAND_IDLE_MESSAGE);
      return;
    }
    player.getInventory().adds(MUSIC_SHEET_ITEM_ID, 1);
  }

  function showPianoMenu(player) {
    const sender = player.getPacketSender();
    const opened = hasBit(player, BIT_PIANO_OPEN);
    sender.sendInterface(PIANO_INTERFACE_ID);
    // The cache hides all three layers by default; a piano already played shows its open
    // compartment model and the Search compartment button (rsprox 3246 tick 3263).
    sender.sendInterfaceDisplayState(PIANO_OPEN_LAYER, !opened);
    sender.sendInterfaceDisplayState(PIANO_SEARCH_LAYER, !opened);
    sender.sendInterfaceDisplayState(PIANO_OPEN_COMPARTMENT_LAYER, true);
  }

  /** The tune's end: the compartment is there to open, its button in the keys' place. */
  function showPianoCompartment(player) {
    const sender = player.getPacketSender();
    sender.sendInterfaceDisplayState(PIANO_OPEN_COMPARTMENT_LAYER, false);
    sender.sendInterfaceDisplayState(PIANO_SEARCH_LAYER, true);
  }

  function pressPianoNote(player, key) {
    player.sendMessage(key.message);
    player.getPacketSender().sendSoundEffect(key.sound, 1, 0);
    const progress = pianoProgress(player);
    if (PIANO_TUNE[progress] !== key.note) {
      player.setAttribute(PIANO_PROGRESS_ATTRIBUTE, 0);
      syncQuestHelperState(player);
      return;
    }
    const next = progress + 1;
    if (next >= PIANO_TUNE.length) {
      player.setAttribute(PIANO_PROGRESS_ATTRIBUTE, PIANO_TRACK_DONE);
      // The compartment opens only on the pendant task; after it every key still sounds (rsprox 3246,
      // a finished account, ticks 3266-4001: messages, sounds and the track counting and resetting).
      if (quest.getStage(player) !== STAGE_PENDANT_TASK || hasBit(player, BIT_PIANO_OPEN)) {
        syncQuestHelperState(player);
        return;
      }
      setBit(player, BIT_PIANO_OPEN);
      const opened = pageMessage(PIANO_OPEN_MESSAGE_ID);
      if (opened) player.sendMessage(opened);
      showPianoCompartment(player);
      return;
    }
    player.setAttribute(PIANO_PROGRESS_ATTRIBUTE, next);
    syncQuestHelperState(player);
  }

  /** Silence under the piano (rsprox 3246 ticks 3263 and 4982: song 147 both ways), with no current track for its
   *  jingles to bring back; the saved track restores the music when the window closes. */
  function silenceForPiano(player) {
    const session = player.getSession();
    const silence = api.core.Music.SILENCE_TRACK;
    pianoSavedTracks.set(player, session.getCurrentMusicTrack());
    player.getPacketSender().sendSong(silence, PIANO_SILENCE_FADES);
    session.setCurrentMusicTrack(-1);
  }

  /** The piano closed, by its X or any other way (rsprox 3246 tick 4982): the area's music starts again. */
  function handlePianoClosed({ player, interfaceId }) {
    if (interfaceId !== PIANO_INTERFACE_ID || !player) return;
    const closedByButton = pianoClosedByButton.has(player);
    pianoClosedByButton.delete(player);
    if (closedByButton) {
      player.sendMessage(PIANO_LEAVE_MESSAGE);
      player.getPacketSender().sendJingle(PIANO_CLOSE_JINGLE_ID, 1000);
    }
    const track = pianoSavedTracks.get(player);
    pianoSavedTracks.delete(player);
    if (!Number.isInteger(track) || track < 0) return;
    // The session silenced itself under the piano; put the area's track back there first, so the song sent next gets
    // its end time (noteSongSent times only the session's current track) and a second Play does not save -1.
    player.getSession().setCurrentMusicTrack(track);
    player.getPacketSender().sendSong(track, SONG_NO_FADES);
  }

  // The witch's gramophone (multiloc 24882, varbit 3700 grim_gramma_check), rsprox 3246
  // (rev 233, normal world 367): the wind-up click's animation lands as the player steps
  // in (t1151) and the start-up line with song 147, stuck jingle 261 and varbit 1 follow
  // two ticks later (t1153); the kick plays its animation, synth 2565, song 147 and jingle
  // 260 at once (t1184), the varbit to kicked 3 with its line two ticks later (t1186) and
  // to ready 2 three ticks after that (t1189); turning it off animates (t1195), then sets
  // varbit 0 with its line, song 147 and the 1,000 ms jingle 266 (t1197), and the area's
  // song starts again the next tick (t1198).
  const GRAMOPHONE_VARBIT = 3700;
  const GRAMOPHONE_WINDUP_ANIMATION = 6527; // grim_player_gramaphone_windup
  const GRAMOPHONE_KICK_ANIMATION = 6528; // grim_player_kicking_gramaphone
  const GRAMOPHONE_OFF_ANIMATION = 547; // human_opendoor, as recorded at t1195
  const GRAMOPHONE_ANIMATION_DELAY = 15;
  const GRAMOPHONE_KICK_SOUND_ID = 2565;
  const GRAMOPHONE_STUCK_JINGLE_ID = 261; // 240,000 ms (t1153)
  const GRAMOPHONE_KICKED_JINGLE_ID = 260; // 33,000 ms (t1184)
  const GRAMOPHONE_OFF_JINGLE_ID = 266; // 1,000 ms (t1197), the piano close's jingle
  const GRAMOPHONE_START_MESSAGE = "The gramophone starts up..."; // t1153
  const GRAMOPHONE_KICK_MESSAGE = "You kick the gramophone and it stops jumping. It plays an interesting melody."; // t1186
  const GRAMOPHONE_OFF_MESSAGE = "You turn the gramophone off. You can't seem to get that tune out of your head..."; // t1197
  /** The area track silenced under the gramophone, restored when it is turned off. */
  const gramophoneSavedTracks = new WeakMap();
  /** Music-tab state (mode + playlist) at wind-up. The gramophone's own silence also leaves
   *  the session at -1, so a change from this baseline with the session still silenced is
   *  the tab deliberately stopping playback (an empty playlist), not the gramophone's doing. */
  const GRAMOPHONE_MUSIC_MODE_VARP = 18; // musicplay: 0 Area, 1 Shuffle, 2 Single (Music.plugin)
  const GRAMOPHONE_MUSIC_PLAYLIST_SHIFT = 14; // playlist field of the music settings varp (Music.plugin)
  const gramophoneMusicBaselines = new WeakMap();

  function gramophoneMusicState(player) {
    const settings = player.getAudioSettings?.();
    return {
      mode: settings?.[GRAMOPHONE_MUSIC_MODE_VARP] ?? 0,
      playlist: api.core.Music.setting(settings, GRAMOPHONE_MUSIC_PLAYLIST_SHIFT, 4),
    };
  }

  /** Playback decision resolved just before the gramophone's own silence (kick/turn-off):
   *  the track to resume, or -1 for a deliberate Music-tab stop, tagged with the music
   *  state it was resolved under so a later tab change supersedes it. */
  const gramophoneResumeDecisions = new WeakMap();

  function gramophoneMusicChangedSince(player, baseline) {
    if (!baseline) return false;
    const now = gramophoneMusicState(player);
    return now.mode !== baseline.mode || now.playlist !== baseline.playlist;
  }
  /** Mid-sequence (wind-up, kick or turn-off): a rapid second click answers nothing. */
  const gramophoneBusy = new WeakSet();

  function gramophoneState(player) {
    return player.getPacketSender().getVarbit(GRAMOPHONE_VARBIT);
  }

  /** Song 147 under the gramophone's jingle, as recorded at t1153/t1184/t1197. Saving the
   *  area track is the start-up's alone: at the kick the session is already silenced. */
  function silenceForGramophone(player, saveTrack) {
    if (saveTrack) {
      gramophoneSavedTracks.set(player, player.getSession().getCurrentMusicTrack());
      gramophoneMusicBaselines.set(player, gramophoneMusicState(player));
      gramophoneResumeDecisions.delete(player);
    }
    else {
      // Resolve the playback decision now, before this silence overwrites the session slot:
      // a track already playing is the player's Music-tab choice, and a silenced session
      // after a mode/playlist change is the tab deliberately stopping (empty playlist).
      // Re-deriving it at restore would mistake the choice's own mode switch (Area -> Single
      // on Play) for a request to stop.
      const current = player.getSession().getCurrentMusicTrack();
      const state = gramophoneMusicState(player);
      if (Number.isInteger(current) && current >= 0) {
        gramophoneResumeDecisions.set(player, { track: current, state });
        gramophoneSavedTracks.set(player, current);
      } else {
        // Silenced session: only a Music-tab action since the last gramophone silence can
        // supersede the decision that silence resolved (e.g. Play before the kick, resolved
        // at the kick, must survive the turn-off silence when nothing changed since). With
        // no surviving decision, a tab change since wind-up is a deliberate stop.
        const previous = gramophoneResumeDecisions.get(player);
        const superseded = !previous || previous.state.mode !== state.mode || previous.state.playlist !== state.playlist;
        if (superseded && gramophoneMusicChangedSince(player, gramophoneMusicBaselines.get(player))) {
          gramophoneResumeDecisions.set(player, { track: -1, state });
        } else if (superseded) {
          gramophoneResumeDecisions.delete(player);
        }
      }
    }
    player.getPacketSender().sendSong(api.core.Music.SILENCE_TRACK, SONG_NO_FADES);
    player.getSession().setCurrentMusicTrack(-1);
  }

  /** The track to resume after the gramophone: a Music-tab choice already playing
   *  (session track >= 0) wins; next the decision resolved at the last gramophone
   *  silence, while the music state still matches the one it was resolved under; a
   *  mode/playlist change since wind-up with the session silenced is the tab
   *  deliberately stopping playback (empty playlist), so nothing resumes (-1);
   *  otherwise the area track saved at wind-up. */
  function gramophoneResumeTrack(player) {
    const current = player.getSession()?.getCurrentMusicTrack?.();
    if (Number.isInteger(current) && current >= 0) return current;
    const now = gramophoneMusicState(player);
    const decision = gramophoneResumeDecisions.get(player);
    if (decision && decision.state.mode === now.mode && decision.state.playlist === now.playlist) return decision.track;
    if (gramophoneMusicChangedSince(player, gramophoneMusicBaselines.get(player))) return -1;
    return gramophoneSavedTracks.get(player);
  }

  /** The area's song again (t1198), as the piano's close restores it. */
  function restoreGramophoneMusic(player) {
    const current = player.getSession().getCurrentMusicTrack();
    if (Number.isInteger(current) && current >= 0) {
      gramophoneSavedTracks.delete(player);
      gramophoneMusicBaselines.delete(player);
      gramophoneResumeDecisions.delete(player);
      return;
    }
    const track = gramophoneResumeTrack(player);
    gramophoneSavedTracks.delete(player);
    gramophoneMusicBaselines.delete(player);
    gramophoneResumeDecisions.delete(player);
    if (!Number.isInteger(track) || track < 0) return;
    player.getSession().setCurrentMusicTrack(track);
    player.getPacketSender().sendSong(track, SONG_NO_FADES);
  }

  /** A client-only toggle: logout (and login) leave the gramophone at varbit 0 with no
   *  sequence running and the silenced session track put back where it was. */
  function resetGramophone(player) {
    if (!player) return;
    const wasBusy = gramophoneBusy.has(player);
    gramophoneBusy.delete(player);
    const track = gramophoneResumeTrack(player);
    gramophoneSavedTracks.delete(player);
    gramophoneMusicBaselines.delete(player);
    gramophoneResumeDecisions.delete(player);
    if (Number.isInteger(track) && track >= 0) player.getSession()?.setCurrentMusicTrack?.(track);
    if (wasBusy || Number.isInteger(track) || gramophoneState(player) !== 0) {
      player.getPacketSender().sendVarbit(GRAMOPHONE_VARBIT, 0);
    }
  }

  function gramophoneStill(player, expected) {
    return player.isRegistered() && player.getHitpoints() > 0 && gramophoneState(player) === expected;
  }

  function windUpGramophone(player) {
    gramophoneBusy.add(player);
    player.performAnimation(new Animation(GRAMOPHONE_WINDUP_ANIMATION, GRAMOPHONE_ANIMATION_DELAY));
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (!gramophoneBusy.has(player)) return; // a death/logout/login reset already cleared this sequence
      gramophoneBusy.delete(player);
      if (!gramophoneStill(player, 0)) return;
      const sender = player.getPacketSender();
      sender.sendVarbit(GRAMOPHONE_VARBIT, 1);
      player.sendMessage(GRAMOPHONE_START_MESSAGE);
      silenceForGramophone(player, true);
      sender.sendJingle(GRAMOPHONE_STUCK_JINGLE_ID, 240000);
    }));
  }

  function kickGramophone(player) {
    gramophoneBusy.add(player);
    player.performAnimation(new Animation(GRAMOPHONE_KICK_ANIMATION, GRAMOPHONE_ANIMATION_DELAY));
    const sender = player.getPacketSender();
    sender.sendSoundEffect(GRAMOPHONE_KICK_SOUND_ID, 1, 20);
    silenceForGramophone(player, false);
    sender.sendJingle(GRAMOPHONE_KICKED_JINGLE_ID, 33000);
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (!gramophoneBusy.has(player)) return; // a death/logout/login reset already cleared this sequence
      if (!gramophoneStill(player, 1)) { gramophoneBusy.delete(player); return; }
      sender.sendVarbit(GRAMOPHONE_VARBIT, 3);
      player.sendMessage(GRAMOPHONE_KICK_MESSAGE);
    }));
    TaskManager.submit(new CountdownTask(player, 5, () => {
      if (!gramophoneBusy.has(player)) return; // a death/logout/login reset already cleared this sequence
      gramophoneBusy.delete(player);
      if (!gramophoneStill(player, 3)) return;
      sender.sendVarbit(GRAMOPHONE_VARBIT, 2);
    }));
  }

  function turnOffGramophone(player) {
    gramophoneBusy.add(player);
    player.performAnimation(new Animation(GRAMOPHONE_OFF_ANIMATION, GRAMOPHONE_ANIMATION_DELAY));
    const sender = player.getPacketSender();
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (!gramophoneBusy.has(player)) return; // a death/logout/login reset already cleared this sequence
      if (!gramophoneStill(player, 2)) { gramophoneBusy.delete(player); return; }
      sender.sendVarbit(GRAMOPHONE_VARBIT, 0);
      player.sendMessage(GRAMOPHONE_OFF_MESSAGE);
      silenceForGramophone(player, false);
      sender.sendJingle(GRAMOPHONE_OFF_JINGLE_ID, 1000);
    }));
    TaskManager.submit(new CountdownTask(player, 3, () => {
      if (!gramophoneBusy.has(player)) return; // a death/logout/login reset already cleared this sequence
      gramophoneBusy.delete(player);
      if (!player.isRegistered() || player.getHitpoints() <= 0) return;
      restoreGramophoneMusic(player);
    }));
  }

  /** The shown morph names the op (24724 Wind-up, 24726 Kick, 24725 Turn-Off); the varbit
   *  must agree, so a click while the kicked morph (state 3, no op) is settling, or a
   *  forged second click mid-sequence, does nothing. */
  function useGramophone(event) {
    const { player } = event;
    const shownId = event.definition?.id ?? event.objectId;
    if (event.objectId !== GRAMOPHONE_OBJECT_ID && !GRAMOPHONE_CHILD_IDS.has(shownId)) return false;
    if (!atTile(event.location, GRAMOPHONE_TILE)) return false;
    event.handled = true;
    if (gramophoneBusy.has(player)) return true;
    const state = gramophoneState(player);
    if (state === 0 && event.option === "wind-up") windUpGramophone(player);
    else if (state === 1 && event.option === "kick") kickGramophone(player);
    else if (state === 2 && event.option === "turn-off") turnOffGramophone(player);
    return true;
  }

  function playPiano(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) < STAGE_PENDANT_TASK) {
      player.sendMessage(PIANO_IDLE_MESSAGE);
      return;
    }
    player.setAttribute(PIANO_PROGRESS_ATTRIBUTE, 0);
    syncQuestHelperState(player);
    player.sendMessage(PIANO_PLAY_MESSAGE);
    silenceForPiano(player);
    showPianoMenu(player);
  }

  /** `fromButton`: the interface's Search compartment, whose repeat answers are game messages (rsprox 3246 ticks 4010-4014). */
  function searchPianoCompartment(player, fromButton = false) {
    if (!hasBit(player, BIT_PIANO_OPEN)) return;
    if (!hasBit(player, BIT_PIANO_SEARCHED)) {
      playVariant(player, MIAZRQA_NPC_ID, "looking-for-miazrqa-s-pendant-searching-the-piano");
      return;
    }
    const missing = [];
    if (!held(player, SHRINKING_RECIPE_ITEM_ID)) missing.push(SHRINKING_RECIPE_ITEM_ID);
    if (!held(player, TO_DO_LIST_ITEM_ID)) missing.push(TO_DO_LIST_ITEM_ID);
    if (!missing.length) {
      const empty = fromButton ? pageMessage("YC422s") : null;
      if (empty) player.sendMessage(empty);
      else playVariant(player, MIAZRQA_NPC_ID, "looking-for-miazrqa-s-pendant-searching-the-piano-again");
      return;
    }
    if (missing.length > player.getInventory().getFreeSlots()) {
      player.sendMessage(PIANO_SPACE_MESSAGE);
      return;
    }
    // A found copy of each list, in rsprox 3246 tick 4008's order; the ogleroot line is the
    // transcript's searching-the-piano-again message.
    if (missing.includes(SHRINKING_RECIPE_ITEM_ID)) player.sendMessage(PIANO_RECIPE_LINE);
    if (missing.includes(TO_DO_LIST_ITEM_ID)) player.sendMessage(PIANO_TODOLIST_LINE);
    const empty = pageMessage("YC422s");
    if (empty) player.sendMessage(empty);
    for (const itemId of missing) player.getInventory().adds(itemId, 1);
  }

  function searchPiano(event) {
    const { player } = event;
    event.handled = true;
    searchPianoCompartment(player);
  }

  function handlePianoButton({ player, buttonId, handled = false }) {
    // Only an open piano answers: a forged button would otherwise search the compartment from anywhere.
    if (handled || !player || player.getInterfaceId() !== PIANO_INTERFACE_ID) return;
    if (buttonId === PIANO_DEMO_BUTTON) {
      player.sendMessage(PIANO_DEMO_MESSAGE);
      // rsprox 3246 tick 3921: the silent track under the jingle, as under the piano.
      player.getPacketSender().sendSong(api.core.Music.SILENCE_TRACK, SONG_NO_FADES).sendJingle(PIANO_DEMO_JINGLE_ID, 32000);
      return;
    }
    if (buttonId === PIANO_CLOSE_BUTTON) {
      pianoClosedByButton.add(player);
      return;
    }
    if (buttonId === PIANO_OPEN_BUTTON) {
      const sender = player.getPacketSender();
      sender.sendInterfaceDisplayState(PIANO_OPEN_COMPARTMENT_LAYER, true);
      sender.sendInterfaceDisplayState(PIANO_SEARCH_LAYER, false);
      sender.sendInterfaceDisplayState(PIANO_OPEN_LAYER, false);
      return;
    }
    if (buttonId === PIANO_SEARCH_BUTTON) {
      searchPianoCompartment(player, true);
      return;
    }
    const key = PIANO_BUTTON_NOTES.get(buttonId);
    if (!key) return;
    pressPianoNote(player, key);
  }

  /** Why shrink-me-quick isn't drunk (Wiki: Shrink-me-quick): away from the mouse hole, or with a cat following. A carried cat is fine. */
  function shrinkRefusal(player) {
    if (player.getLocation().getZ() !== 0 || !nearArea(player, MOUSE_HOLE_ROOM)) {
      return "It smells absolutely vile. You don't want to drink it unless you're somewhere you can make use of it.";
    }
    const request = { player, cats: [] };
    api.emitCustomEvent("pets:cats", request);
    return request.cats.some((cat) => cat.npc) ? "Being mouse-sized with a cat around may not be such a good idea..." : null;
  }

  /**
   * The line of the room with the mouse hole, a tick after the step in, on each entry (rsprox.com fa746e61c0834004a78ca44d04ed3a17,
   * revision 243, normal world 512, tick 11019, grim_quest 10) and after the quest too (rsprox.net 3246, revision 233, normal world
   * 367, ticks 5480 and 5879, grim_quest 60). It doesn't come to someone still on Witch's House, who can't have started this quest
   * (rsprox.com ef3ac9a6ee9245f6afdce40dcc6918ac, revision 243, normal world 388, in at ticks 402, 437 and 882). Ours: it starts
   * with the quest, a login in the room counts as an entry, and the return from the potion's scene of someone who dies or teleports
   * doesn't.
   */
  function enterMouseHoleRoom({ player }) {
    if (quest.getStage(player) < STAGE_STARTED || taken(player)) return;
    const message = pageMessage(AURA_MESSAGE_ID);
    if (message) TaskManager.submit(new CountdownTask(player, 1, () => player.sendMessage(message)));
  }

  /**
   * In a game of Barbarian Assault the potion is kept and this animation plays instead (Wiki: Shrink-me-quick, and the file page of its
   * clip for the id). The Wiki names no message there, so none is sent.
   */
  const BARBARIAN_ASSAULT_DRINK_ANIMATION = 6525; // grim_spitting

  function drinkShrinkPotion(event) {
    const { player } = event;
    event.handled = true;
    if (player.getArea()?.pluginName === "BarbarianAssault") {
      player.performAnimation(new Animation(BARBARIAN_ASSAULT_DRINK_ANIMATION));
      return;
    }
    const refusal = shrinkRefusal(player);
    if (refusal) player.sendMessage(refusal);
    else shrinking.start(player, event.slot);
  }

  /** Wiki (Shrink-me-quick): 52 Herblore, boostable, 6 experience when made. */
  const SHRINK_ME_QUICK_HERBLORE_LEVEL = 52;
  const SHRINK_ME_QUICK_HERBLORE_XP = 6;
  /**
   * Level refusal: neither the Wiki nor the quest's transcripts give a line for this potion, so this is the Herblore
   * skill's own combine message (rsprox captures; Mixing.Herblore.js COMBINE_LEVEL_MESSAGE), not shrink-me-quick-sourced.
   */
  const SHRINK_ME_QUICK_LEVEL_MESSAGE = `You need a Herblore level of ${SHRINK_ME_QUICK_HERBLORE_LEVEL} to combine those.`;

  /**
   * Tarromin potion (unf) + shrunk ogleroot -> shrink-me-quick: 52 Herblore (boosts count, as the skill's own level()
   * does) and 6 Herblore XP. Like the quest step it mixes only; it emits no herblore:made / skills:produced.
   */
  function mixShrinkPotion(event) {
    const { player } = event;
    const first = event.usedItemId;
    const second = event.usedWithItemId;
    const root = first === SHRUNK_OGLEROOT_ITEM_ID ? second : second === SHRUNK_OGLEROOT_ITEM_ID ? first : null;
    if (root === null || !TARROMIN_POTION_UNF_ITEM_IDS.has(root)) return;
    event.handled = true;
    if (!held(player, SHRUNK_OGLEROOT_ITEM_ID) || !held(player, root)) return;
    if (Herblore.level(player) < SHRINK_ME_QUICK_HERBLORE_LEVEL) {
      // The Herblore skill's combine refusal: a messagebox with its mesbox chat line.
      Herblore.mesbox(player, SHRINK_ME_QUICK_LEVEL_MESSAGE);
      return;
    }
    player.getInventory().deleteNumber(SHRUNK_OGLEROOT_ITEM_ID, 1);
    player.getInventory().deleteNumber(root, 1);
    player.getInventory().adds(SHRINK_ME_QUICK_ITEM_ID, 1);
    Herblore.addXp(player, SHRINK_ME_QUICK_HERBLORE_XP);
    const message = pageMessage("d4Ft0u");
    if (message) player.sendMessage(message);
  }

  function takePendant(event) {
    const { player } = event;
    event.handled = true;
    // Wiki (Miazrqa's pendant, destroy text): "You will need to try and find another pendant in the mouse hole if
    // you destroy this." So a player at stage 5 without the pendant takes it again.
    const stage = quest.getStage(player);
    if ((stage !== STAGE_PENDANT_TASK && stage !== STAGE_PENDANT_FOUND) || ownsPendant(player)) return;
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You need a free inventory space to take the pendant.");
      return;
    }
    player.getInventory().adds(MIAZRQAS_PENDANT_ITEM_ID, 1);
    quest.setStage(player, STAGE_PENDANT_FOUND);
    playVariant(player, MIAZRQA_NPC_ID, "looking-for-miazrqa-s-pendant-taking-the-pendant");
  }

  function climbMouseNails(event) {
    const { player, objectId, location } = event;
    event.handled = true;
    const delta = objectId === NAILS_UP_OBJECT_ID ? 1 : -1;
    player.moveTo(new Location(location.x, location.y, location.z + delta));
  }

  function leaveMouseHole(event) {
    event.handled = true;
    event.player.moveTo(new Location(CELLAR_TILE.x, CELLAR_TILE.y, CELLAR_TILE.z));
  }

  // ---------------------------------------------------------------------------
  // The beanstalk and Glod
  // ---------------------------------------------------------------------------

  function readMoundSignpost(event) {
    const { player, location } = event;
    if (Math.abs(location.x - EARTH_MOUND_TILE.x) > 2 || Math.abs(location.y - EARTH_MOUND_TILE.y) > 2) return;
    event.handled = true;
    playVariant(player, SYLAS_NPC_ID, "the-final-battle-reading-the-signpost-next-to-the-earth-mound");
  }

  /** The map's multiloc is clicked by its own id and shows the child the player's varbit picks. */
  function shownObjectId(event) {
    return event.definition?.id ?? event.objectId;
  }

  function plantBeans(event) {
    const { player, itemId } = event;
    const objectId = shownObjectId(event);
    if (itemId !== MAGIC_BEANS_ITEM_ID || objectId !== EARTH_MOUND_OBJECT_ID) return;
    if (quest.getStage(player) !== STAGE_BEANS_OBTAINED) return;
    if (!held(player, SEED_DIBBER_ITEM_ID)) return;
    event.handled = true;
    player.getInventory().deleteNumber(MAGIC_BEANS_ITEM_ID, 1);
    // World 512, rev 243, fa746e61c0834004a78ca44d04ed3a17: mound and dibber at 11907, box at 11911.
    quest.setStage(player, STAGE_BEAN_PLANTED);
    const origin = player.getLocation().clone();
    const planting = new Animation(6584);
    player.performAnimation(planting);
    TaskManager.submit(new CountdownTask(player.getIndex(), 4, () => {
      if (!player.isRegistered() || player.busy() || player.getDialogueManager().isActive() ||
          !player.getLocation().equals(origin) || !player.isLastAppliedAnimation(planting) ||
          quest.getStage(player) !== STAGE_BEAN_PLANTED) return;
      const line = pageMessage("8GrLdn").replace("give them", "give<br>them");
      player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder()
        .add(new api.core.StatementDialogue(0, line)));
    }));
  }

  // World 512, rev 243, fa746e61c0834004a78ca44d04ed3a17 t11934/12305/12350.
  // Play the private growth, shrinking and fall cues at our instant transitions.
  function waterMound(event) {
    const { player, itemId, itemSlot } = event;
    const objectId = shownObjectId(event);
    if (objectId === BEAN_MOUND_OBJECT_ID) {
      if (quest.getStage(player) !== STAGE_BEAN_PLANTED || !useWateringCan(player, itemId, itemSlot)) return;
      event.handled = true;
      playVariant(player, SYLAS_NPC_ID, "the-final-battle-watering-the-bean-mound");
      quest.setStage(player, STAGE_BEANSTALK_GROWN);
      player.getPacketSender().sendSoundEffect(3677, 4, 0);
      return;
    }
    if (objectId !== EARTH_MOUND_OBJECT_ID) return;
    if (!useWateringCan(player, itemId, itemSlot)) return;
    event.handled = true;
    playVariant(player, SYLAS_NPC_ID, "the-final-battle-watering-the-mound-before-planting-the-bean");
  }

  function climbBeanstalk(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) < STAGE_BEANSTALK_GROWN || quest.isComplete(player)) return;
    if (quest.getStage(player) >= STAGE_GOBLIN_GIVEN) {
      playVariant(player, SYLAS_NPC_ID, "finishing-the-quest-trying-to-climb-back-up");
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < 59) {
      player.sendMessage("You need an Agility level of 59 to climb up here.");
      return;
    }
    glod.climbUp(player);
  }

  function climbDownBeanstalk(event) {
    event.handled = true;
    glod.climbDown(event.player);
  }

  function shrinkBeanstalk(event) {
    const { player, itemId } = event;
    if (itemId !== SHRINK_ME_QUICK_ITEM_ID || shownObjectId(event) !== BEANSTALK_OBJECT_ID) return;
    if (quest.getStage(player) !== STAGE_GOBLIN_GIVEN) return;
    event.handled = true;
    if (!held(player, SHRINK_ME_QUICK_ITEM_ID)) return;
    player.getInventory().deleteNumber(SHRINK_ME_QUICK_ITEM_ID, 1);
    // The recording in Shrinking.GrimTales.js, tick 12295.
    player.getInventory().adds(ItemIdentifiers.VIAL, 1);
    playVariant(player, SYLAS_NPC_ID, "finishing-the-quest-shrinking-the-beanstalk");
    quest.setStage(player, STAGE_STALK_SHRUNK);
    player.getPacketSender().sendSoundEffect(3675, 1, 0);
  }

  function chopBeanstalk(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) < STAGE_GOBLIN_GIVEN) return;
    if (quest.getStage(player) < STAGE_STALK_SHRUNK) {
      playVariant(player, SYLAS_NPC_ID, "finishing-the-quest-chopping-the-beanstalk-without-shrinking-it");
      return;
    }
    if (!hasAxe(player)) {
      playVariant(player, SYLAS_NPC_ID, "finishing-the-quest-trying-to-chop-down-the-stalk-without-an-axe");
      return;
    }
    playVariant(player, SYLAS_NPC_ID, "finishing-the-quest-chopping-down-the-beanstalk");
    quest.setStage(player, STAGE_STALK_CUT);
    player.getPacketSender().sendSoundEffect(3676, 1, 0);
  }

  function handleItemOnBeanstalk(event) {
    const { player, itemId } = event;
    const objectId = shownObjectId(event);
    if (!BEANSTALK_OBJECT_IDS.has(objectId) && objectId !== BEANSTUMP_OBJECT_ID) return;
    if (itemId === SHRINK_ME_QUICK_ITEM_ID) {
      shrinkBeanstalk(event);
      return;
    }
    if (isAxe(itemId)) {
      event.handled = true;
      if (objectId === BEANSTUMP_OBJECT_ID || quest.getStage(player) >= STAGE_STALK_CUT) {
        playVariant(player, SYLAS_NPC_ID, "finishing-the-quest-using-axe-on-the-stalk-after-it-s-chopped");
        return;
      }
      chopBeanstalk(event);
      return;
    }
    event.handled = true;
    playVariant(player, SYLAS_NPC_ID, "finishing-the-quest-using-any-item-besides-axe-on-the-stalk");
  }

  /** The golden goblin itself is a row of his drop table (npc-drops.json). */
  function handleNpcDeath({ killer, npc, npcId }) {
    if (npcId !== GLOD_NPC_ID || !killer || !glod.killed(killer, npc)) return;
    if (quest.getStage(killer) === STAGE_BEANSTALK_GROWN) quest.setStage(killer, STAGE_GOBLIN_OBTAINED);
  }

  // ---------------------------------------------------------------------------
  // Object interactions
  // ---------------------------------------------------------------------------

  function handleObjectInteraction(event) {
    const { objectId, player } = event;
    if (objectId === FEATHERS_OBJECT_ID) {
      takeFeather(event);
      return;
    }
    if (objectId === TOWER_DOOR_OBJECT_ID) {
      enterTowerDoor(event);
      return;
    }
    if (CRUMBLING_WALL_OBJECT_IDS.has(objectId)) {
      climbCrumblingWall(event);
      return;
    }
    if (objectId === DRAIN_PIPE_OBJECT_ID) {
      if (event.clickType === 3) {
        if (beardHangs(player)) climbBeard(event);
        else if (quest.isComplete(player)) {
          // After the quest Rupert is gone and the beard with him: the rusty pipe takes no climb
          // (rsprox 3243 t1178, the click's own tick; grim_quest 60, grim_beard_climb 4 at login).
          event.handled = true;
          api.core.StatementDialogue.send(player, "The drain pipe is much too old and rusty to climb. You decide not to risk using it.");
        }
        return;
      }
      if (quest.isComplete(player)) {
        // After the quest there is nobody to talk to (rsprox 3243: click t1117, line t1119).
        event.handled = true;
        player.sendMessage("You talk into the drain pipe. You feel a bit silly.");
        return;
      }
      talkIntoPipe(event);
      return;
    }
    if (shownObjectId(event) === BEARD_OBJECT_ID) {
      climbBeard(event);
      return;
    }
    if (objectId === TOWER_WINDOW_OBJECT_ID) {
      useTowerWindow(event);
      return;
    }
    if (objectId === TOWER_TRAPDOOR_OBJECT_ID) {
      openTowerTrapdoor(event);
      return;
    }
    if (objectId === MOUND_SIGNPOST_OBJECT_ID && event.clickType === 1) {
      readMoundSignpost(event);
      return;
    }
    if (PIANO_OBJECT_IDS.has(event.definition?.id ?? objectId) && atTile(event.location, PIANO_TILE)) {
      if (event.clickType === 3) searchPiano(event);
      else playPiano(event);
      return;
    }
    // The gramophone is multiloc 24882 on varbit 3700: match its shown morph at its tile.
    if (useGramophone(event)) {
      return;
    }
    // The cache stand is multiloc 24883 (grim_music_stand_multi): match its shown child, as the piano does.
    if ((event.definition?.id ?? objectId) === MUSIC_STAND_OBJECT_ID && atTile(event.location, MUSIC_STAND_TILE)) {
      searchMusicStand(event);
      return;
    }
    const shownId = shownObjectId(event);
    if (shownId === BEANSTALK_OBJECT_ID && event.clickType === 1) {
      climbBeanstalk(event);
      return;
    }
    if (objectId === CLOUD_BEANSTALK_OBJECT_ID) {
      climbDownBeanstalk(event);
      return;
    }
    if (shownId === BEANSTALK_OBJECT_ID || shownId === SHRUNK_BEANSTALK_OBJECT_ID) {
      chopBeanstalk(event);
      return;
    }
    // The cache map places multiloc 24886 (varbit 3721): answer the shown child at its tile.
    if ((event.definition?.id ?? objectId) === PENDANT_OBJECT_ID && atTile(event.location, PENDANT_TILE)) {
      takePendant(event);
      return;
    }
    if (objectId === MOUSE_HOLE_OBJECT_ID || objectId === GRATE_OBJECT_ID) {
      leaveMouseHole(event);
      return;
    }
    if (objectId === NAILS_UP_OBJECT_ID || objectId === NAILS_DOWN_OBJECT_ID) {
      climbMouseNails(event);
    }
  }

  function handleItemOnObject(event) {
    const { itemId } = event;
    const objectId = shownObjectId(event);
    if ((WATERING_CAN_DOSES.has(itemId) || itemId === GRICOLLERS_CAN_ITEM_ID) && (objectId === EARTH_MOUND_OBJECT_ID || objectId === BEAN_MOUND_OBJECT_ID)) {
      waterMound(event);
      return;
    }
    if (itemId === MAGIC_BEANS_ITEM_ID) {
      plantBeans(event);
      return;
    }
    handleItemOnBeanstalk(event);
  }

  // ---------------------------------------------------------------------------
  // Journal and reward
  // ---------------------------------------------------------------------------

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I collected a griffin feather and Rupert the Beard's helmet for Sylas.</str>",
        "<str>I found Miazrqa's pendant and freed Rupert from the tower.</str>",
        "<str>I grew a beanstalk, defeated the cloud giant Glod and took the</str>",
        "<str>golden goblin, then chopped the beanstalk down.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage === 0) {
      return [
        "I can start this quest by speaking to <col=800000>Sylas</col> in <col=800000>Taverley</col>.",
        "",
        "I must have completed <col=800000>Witch's House</col>, and have",
        "<col=800000>45 Farming</col>, <col=800000>52 Herblore</col>, <col=800000>58 Thieving</col>,",
        "<col=800000>59 Agility</col> and <col=800000>71 Woodcutting</col>.",
      ];
    }
    const lines = [];
    if (stage === STAGE_STARTED) {
      lines.push(
        "<str>I agreed to find two rare items for Sylas the collector:</str>",
        "<str>a feather from the griffin Grimgnash, and Rupert the Beard's helmet.</str>",
        "",
        "Grimgnash lairs on <col=800000>White Wolf Mountain</col>."
      );
      return lines;
    }
    lines.push("<str>I gave Sylas Grimgnash's feather.</str>");
    if (stage === STAGE_FEATHER_GIVEN) {
      lines.push(
        "",
        "I still need <col=800000>Rupert the Beard's helmet</col> from the tower",
        "south of the <col=800000>Mind Altar</col>."
      );
      return lines;
    }
    if (stage === STAGE_RUPERT_MET) {
      lines.push(
        "<str>I met Rupert the Beard in the tower and agreed to help him.</str>",
        "",
        "I should speak to <col=800000>Princess Miazrqa</col> north of the tower."
      );
      return lines;
    }
    if (stage === STAGE_PENDANT_TASK) {
      lines.push(
        "<str>Miazrqa will free Rupert if I find her pendant,</str>",
        "<str>lost in her cousin's house in Taverley.</str>",
        "",
        "I should search the <col=800000>witch's house</col> for the pendant."
      );
      return lines;
    }
    if (stage === STAGE_PENDANT_FOUND) {
      lines.push(
        "<str>I found Miazrqa's pendant in the mouse hole.</str>",
        "",
        "I should return it to <col=800000>Princess Miazrqa</col>."
      );
      return lines;
    }
    lines.push("<str>Miazrqa freed Rupert and I have his helmet.</str>");
    if (stage === STAGE_RUPERT_FREED) {
      lines.push("", "I should take <col=800000>Rupert's helmet</col> back to Sylas.");
      return lines;
    }
    lines.push("<str>Sylas gave me magic beans to plant on the earth mound</str>", "<str>south-east of Taverley.</str>");
    if (stage === STAGE_BEANS_OBTAINED) {
      lines.push("", "I need a <col=800000>seed dibber</col> and a <col=800000>watering can</col>.");
      return lines;
    }
    if (stage === STAGE_BEAN_PLANTED) {
      lines.push("", "<str>I planted the beans; they need watering.</str>");
      return lines;
    }
    lines.push("<str>The beanstalk grew!</str>");
    if (stage === STAGE_BEANSTALK_GROWN) {
      lines.push("", "I should climb the <col=800000>beanstalk</col> and find the golden goblin.");
      return lines;
    }
    lines.push("<str>I defeated Glod and have the golden goblin.</str>");
    if (stage === STAGE_GOBLIN_OBTAINED) {
      lines.push("", "I should take it to <col=800000>Sylas</col>.");
      return lines;
    }
    lines.push("<str>Sylas took the golden goblin and wants the beanstalk cut down.</str>");
    if (stage <= STAGE_STALK_SHRUNK) {
      lines.push(
        "",
        "I need to shrink the <col=800000>beanstalk</col> with a shrinking potion,",
        "then chop it with an <col=800000>axe</col>."
      );
      return lines;
    }
    lines.push("", "<str>I chopped down the beanstalk.</str>", "", "I should speak to <col=800000>Sylas</col>.");
    return lines;
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.WOODCUTTING, 60000);
    skills.addExperiences(Skill.AGILITY, 25000);
    skills.addExperiences(Skill.THIEVING, 25000);
    skills.addExperiences(Skill.HERBLORE, 15000);
    skills.addExperiences(Skill.FARMING, 10000);
    skills.addExperiences(Skill.HITPOINTS, 5000);
  }

  function enterMouseHole(player) {
    player.moveTo(new Location(MOUSE_HOLE_ENTRY_TILE.x, MOUSE_HOLE_ENTRY_TILE.y, MOUSE_HOLE_ENTRY_TILE.z));
  }

  function handleLogin({ player }) {
    installWorld();
    resetGramophone(player);
    shrinking.login(player);
    const { x, y, z } = OLD_MOUSE_HOLE_ENTRY_TILE;
    if (player.getLocation().equals(new Location(x, y, z))) enterMouseHole(player);
    glod.begin(player);
    syncQuestHelperState(player);
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    resetGramophone(player);
    glod.logout(player);
    shrinking.logout(player);
  }

  /** Dying mid-sequence (e.g. in the kick's varbit-3 morph, which offers no op) clears the
   *  sequence back to the static morph, so the gramophone is usable again without relogging. */
  function handlePlayerDeath({ player }) {
    resetGramophone(player);
  }

  // ---------------------------------------------------------------------------
  // Registration (attach-only)
  // ---------------------------------------------------------------------------

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(RUPERT_HELMET_GIVEN_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    combatNpcIds: () => [GLOD_NPC_ID],
    key: "grim_tales",
    name: "Grim Tales",
    varpId: VARP_GRIM_TALES,
    varbitId: VARBIT_GRIM_TALES,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    varbitValue: questHelperStageValue,
    questPoints: 1,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    xpRewards: [
      { skillId: Skill.WOODCUTTING.getIndex(), amount: 60000, label: "Woodcutting" },
      { skillId: Skill.AGILITY.getIndex(), amount: 25000, label: "Agility" },
      { skillId: Skill.THIEVING.getIndex(), amount: 25000, label: "Thieving" },
      { skillId: Skill.HERBLORE.getIndex(), amount: 15000, label: "Herblore" },
      { skillId: Skill.FARMING.getIndex(), amount: 10000, label: "Farming" },
      { skillId: Skill.HITPOINTS.getIndex(), amount: 5000, label: "Hitpoints" },
    ],
    // t12468: Continue runs kDhVWf. The scroll shows Rupert's helmet, the pack gets the wearable one.
    scrollItemId: RUPERTS_HELMET_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    rewardText: [
      "1 Quest Point", "60,000 Woodcutting XP", "25,000 Agility & Thieving XP",
      "15,000 Herblore XP", "10,000 Farming XP", "5,000 Hitpoints XP", "A Dwarven Helmet",
    ],
    rewardItemId: DWARVEN_HELMET_ITEM_ID,
    rewardItemLabel: "Dwarven helmet",
    otherRewards: ["Glod is now available in the Nightmare Zone."],
    buildJournal,
    onReward: grantReward,
  });

  api.onServerStartup(installWorld);
  api.onCustomEvent("quest:stage-changed", handleQuestStageChanged);
  api.onCustomEvent("destroy-item:destroyed", handleItemDestroyed);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(handlePlayerDeath);
  api.onInterfaceActionButton([...PIANO_BUTTON_NOTES.keys(), PIANO_DEMO_BUTTON, PIANO_OPEN_BUTTON, PIANO_SEARCH_BUTTON, PIANO_CLOSE_BUTTON], handlePianoButton);
  api.onCustomEvent("interface:closed", handlePianoClosed);
  api.persistAttribute(PIANO_PROGRESS_ATTRIBUTE, 0);
  api.onNpcInteraction("Grimgnash", { "Talk-To": talkToGrimgnash });
  api.onNpcInteraction("Miazrqa", { "Talk-to": talkToMiazrqa });
  api.onNpcInteraction("Sylas", { "Talk-to": talkToSylas });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(mixShrinkPotion);
  api.onItemAction("Shrink-me-quick", { Drink: drinkShrinkPotion });
  api.onZoneEnter(MOUSE_HOLE_ROOM, enterMouseHoleRoom);
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcDeath(handleNpcDeath);
};
