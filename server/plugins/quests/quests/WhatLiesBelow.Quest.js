/**
 * What Lies Below (members).
 *
 * The words come from the "What Lies Below" transcript page in data/definitions/npc-dialogues.json;
 * this plugin picks the variant per stage, answers the page's conditions and runs everything the
 * page only describes. Flow, stages, animations, graphics, sounds, camera and both cutscenes follow
 * rsprox capture 105917 (rev 242, the whole quest played start to finish); post-quest Rat is
 * capture 3172. What the capture doesn't reach comes from the OSRS Wiki.
 *
 * Stages are varbit 3523 "surok_quest" (varp 992), live's own values:
 *   10 accepted, 20 folder handed in, 25 asked to carry a letter, 30 letter given,
 *   40 Surok burnt it, 45 agreed to hear him, 50 wand and diary, 55 wand infused,
 *   60 Surok's letter, 70 Rat read it, 71, 72, 80 sent to Zaff, 81 Zaff's briefing,
 *   110 ring and instructions, 115 arresting Surok, 120 fight, 140 Surok sealed, 150 complete.
 * The rest of varp 992 is sent as live sends it: 3525 folder pages, 3524/3529 the dug statue and
 * 9654 "surok_vis" (1 from stage 80: the library's multinpc 6186 shows Surok's second form; 2 once
 * Defender of Varrock's invasion lets him escape: it shows nobody).
 *
 * Saves from before this plugin used its own values (30 meant briefed, 140 complete); they are
 * converted once at login (STAGE_VERSION_ATTRIBUTE).
 *
 * Not from a capture: the ring used too soon, leaving the fight by its door, Surok throwing the
 * player out before Zaff, and which tiles the failed exits land on. The library bookcases'
 * search lines are rsprox 3222's (diary t950/t953, tome t1939, ants t1941).
 */
const { aboard, died } = require("../../world/Landing");
const HatOfTheEye = require("../../skills/runecrafting/HatOfTheEye.Runecrafting");

module.exports = function registerWhatLiesBelowQuest(api) {
  const {
    ActionDialogue,
    Animation,
    Bank,
    DialogueChainBuilder,
    Equipment,
    Graphic,
    Item,
    ItemIdentifiers,
    Location,
    NpcDialogue,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    PlayerDialogue,
    Projectile,
    Skill,
    StatementDialogue,
  } = api.core;
  const {
    registerQuest, startTranscript, openBook, openLongScroll, bookPagesFromSpreads, questStartMessage,
  } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const BOOKS = require("../data/what-lies-below-books.json");

  const PAGE = "What Lies Below";
  const QUEST_KEY = "what_lies_below";

  const VARP_SUROK_MAIN = 992;
  const VARBIT_SUROK_QUEST = 3523;
  const VARBIT_TUNNEL_CHECK = 3524; // statue 23096: 0 Excavate, 1 Enter
  const VARBIT_FOLDER_CHECK = 3525; // pages in Rat's folder
  const VARBIT_PORTAL = 3529; // set with 3524 by the dig
  const VARBIT_SUROK_VIS = 9654; // npc 6186
  const SUROK_FIRST_FORM = 0;
  const SUROK_SECOND_FORM = 1;
  const SUROK_GONE = 2;
  const DEFENDER_OF_VARROCK_KEY = "defender_of_varrock";
  const DEFENDER_STAGE_INVASION = 38; // its first arrival in the invaded palace

  const STAGE_STARTED = 10;
  const STAGE_PAGES_RETURNED = 20;
  const STAGE_LETTER_OFFERED = 25;
  const STAGE_LETTER_GIVEN = 30;
  const STAGE_LETTER_BURNT = 40;
  const STAGE_SECRET = 45;
  const STAGE_BRIEFED = 50;
  const STAGE_INFUSED = 55;
  const STAGE_SUROK_LETTER = 60;
  const STAGE_RAT_READ = 70;
  const STAGE_RAT_SECRET = 71;
  const STAGE_RAT_PLAN = 72;
  const STAGE_SEE_ZAFF = 80;
  const STAGE_ZAFF_BRIEFING = 81;
  const STAGE_ARREST = 110;
  const STAGE_ARRESTING = 115;
  const STAGE_FIGHT = 120;
  const STAGE_SEALED = 140;
  const STAGE_COMPLETE = 150;

  /** Stage values saved before STAGE_VERSION 2, to their live equivalents. */
  const OLD_STAGES = new Map([
    [20, STAGE_LETTER_GIVEN], [30, STAGE_BRIEFED], [70, STAGE_SEE_ZAFF], [80, STAGE_ARREST],
    [110, STAGE_ARREST], [120, STAGE_SEALED], [140, STAGE_COMPLETE],
  ]);
  const STAGE_VERSION = 2;

  const RUNECRAFT_LEVEL = 35;
  const PAPERS_NEEDED = 5;
  const RUNES_NEEDED = 15;

  const RAT_NPC_ID = NpcIdentifiers.RAT_BURGISS; // 4158
  const SUROK_PARENT_NPC_ID = 6186; // multinpc: 4159, then 4160 from stage 80
  const SUROK_NPC_ID = NpcIdentifiers.SUROK_MAGIS; // 4159
  const ZAFF_NPC_ID = NpcIdentifiers.ZAFF; // 2880
  const ZAFF_CUTSCENE_NPC_ID = NpcIdentifiers.ZAFF_2; // 4161
  const ANNA_NPC_ID = NpcIdentifiers.ANNA_JONES; // 4162
  const FIGHT_KING_NPC_ID = NpcIdentifiers.KING_ROALD_2; // 4163, level 47, 75 hp

  const SUROK_NPC_IDS = new Set([NpcIdentifiers.SUROK_MAGIS, NpcIdentifiers.SUROK_MAGIS_2]);
  const ZAFF_NPC_IDS = new Set([NpcIdentifiers.ZAFF, NpcIdentifiers.ZAFF_2]);
  const KING_ROALD_NPC_IDS = new Set([
    NpcIdentifiers.KING_ROALD, NpcIdentifiers.KING_ROALD_3, NpcIdentifiers.KING_ROALD_5,
    NpcIdentifiers.KING_ROALD_6, NpcIdentifiers.KING_ROALD_7,
  ]);
  const WLB_NPC_IDS = new Set([RAT_NPC_ID, ...SUROK_NPC_IDS, ...ZAFF_NPC_IDS, ANNA_NPC_ID, ...KING_ROALD_NPC_IDS]);
  const OUTLAW_NPC_IDS = new Set([
    NpcIdentifiers.OUTLAW, NpcIdentifiers.OUTLAW_2, NpcIdentifiers.OUTLAW_3, NpcIdentifiers.OUTLAW_4,
    NpcIdentifiers.OUTLAW_5, NpcIdentifiers.OUTLAW_6, NpcIdentifiers.OUTLAW_7, NpcIdentifiers.OUTLAW_8,
    NpcIdentifiers.OUTLAW_9, NpcIdentifiers.OUTLAW_10,
  ]);

  const HISTORY_ITEM_ID = ItemIdentifiers.DAGONHAI_HISTORY; // 11001
  const DIARY_ITEM_ID = ItemIdentifiers.SINKETHS_DIARY;
  const EMPTY_FOLDER_ITEM_ID = ItemIdentifiers.AN_EMPTY_FOLDER;
  const USED_FOLDER_ITEM_ID = ItemIdentifiers.USED_FOLDER;
  const FULL_FOLDER_ITEM_ID = ItemIdentifiers.FULL_FOLDER;
  const PAPER_ITEM_ID = ItemIdentifiers.RATS_PAPER;
  const LETTER_TO_SUROK_ITEM_ID = ItemIdentifiers.LETTER_TO_SUROK;
  const LETTER_TO_SUROK_INTERFACE = 249; // cache surok_letter1, including its unreadable-script font
  const SUROKS_LETTER_ITEM_ID = ItemIdentifiers.SUROKS_LETTER;
  const INSTRUCTIONS_ITEM_ID = ItemIdentifiers.ZAFFS_INSTRUCTIONS;
  const WAND_ITEM_ID = ItemIdentifiers.WAND;
  const INFUSED_WAND_ITEM_ID = ItemIdentifiers.INFUSED_WAND;
  const BEACON_RING_ITEM_ID = ItemIdentifiers.BEACON_RING;
  const BRONZE_PICKAXE_ITEM_ID = ItemIdentifiers.BRONZE_PICKAXE;
  const BOWL_ITEM_ID = ItemIdentifiers.BOWL;
  const CHAOS_RUNE_ITEM_ID = ItemIdentifiers.CHAOS_RUNE;
  const TUNNEL_PASSES = [
    ItemIdentifiers.CHAOS_TALISMAN, ItemIdentifiers.CHAOS_TIARA,
    ItemIdentifiers.CATALYTIC_TIARA, ItemIdentifiers.RUNECRAFT_CAPE,
  ];

  const STATUE_PARENT_OBJECT_ID = 23096; // surok_statuebase: the multiloc on the map
  const STATUE_OBJECT_ID = ObjectIdentifiers.STATUE_80; // 23057, Excavate
  const OPEN_STATUE_OBJECT_ID = 23058; // "Open statue", Enter
  const TUNNEL_PORTAL_OBJECT_ID = ObjectIdentifiers.PORTAL_60; // 23095
  const CHAOS_ALTAR_OBJECT_ID = ObjectIdentifiers.ALTAR_55; // 34769
  const FIGHT_DOOR_OBJECT_ID = 23056; // surok_newdoor, only in the fight's copy
  const HISTORY_BOOKCASE_OBJECT_ID = 23091; // surok_bookcase: the western of the north-east pair
  const DIARY_BOOKCASE_OBJECT_ID = 23092; // surok_bookcase2: the eastern of the north-east pair

  const STATUE_SOUND_TILE = { x: 3283, y: 3467 };
  const TUNNEL_ENTRY_TILE = { x: 3179, y: 5191, z: 0 };
  const CHAOS_MAZE_TILE = { x: 2270, y: 4836, z: 1 };
  const ZAFF_SHOP_TILE = { x: 3204, y: 3434, z: 0 };
  const VARROCK_SOUTH_TILE = { x: 3222, y: 3380, z: 0 };
  const VARROCK_CENTRE = { x: 3212, y: 3425 };
  const RING_ZAFF_RANGE = 9;
  const RING_FAR_BLOCKS = 100;
  const LOW_KING_HITPOINTS = 5; // the ring works below this. Transcript: "less than 5 hitpoints"; quick guide: 2 or less
  const KING_LAST_HITPOINT = 1; // no hit takes him below it
  const SUMMON_ZAFF_MESSAGE = "Now would be a good time to summon Zaff!";
  const RAT_PAPER_DROP_MESSAGE = "<col=ef1020>Untradeable drop: Rat's paper</col>";
  const BATTLESTAFF_MESSAGE = "Zaff will now sell you battlestaves in his store, as a thank you for your help.";

  // The fight's copy of the palace library: live's rebuild_region of (3200,3480)-(3231,3503).
  const LIBRARY_SCENE = "what-lies-below-library";
  const LIBRARY_INSTANCE = { sourceChunk: [400, 435], size: [4, 3] };
  const LIBRARY_BOUNDS = [[3200, 3231, 3480, 3503, 0]];
  const FIGHT_START = [3210, 3495, 0];
  const LIBRARY_EXIT = [3210, 3496, 0];
  const LIBRARY_RETURN = { x: 3208, y: 3496, z: 0 };
  const KING_START = [3210, 3490, 0];
  const SUROK_START = [3209, 3496, 0];
  const ZAFF_START = [3209, 3493, 0];
  const MOVED_DESK = { x: 3209, y: 3493 };
  const FIGHT_LOCS = [
    { id: FIGHT_DOOR_OBJECT_ID, x: 3210, y: 3490, type: 0, face: 3 },
    { id: 7178, x: 3211, y: 3490, type: 10, face: 1 }, // fai_varrock_posh_bookcase_short2
    { id: 7440, x: 3210, y: 3496, type: 10, face: 1 }, // fai_varrock_posh_desk_untidy
  ];
  const SUROKS_THEME = 250;
  const SHOUT_TICKS = 25;
  const DARK_AGAIN_MESSAGE = "The room grows dark again and you sense objects moving...";
  // 3250b988 ticks 17160-17162. Live waits for the client to rebuild the map: 38f9b57f took 6 ticks (2274-2280).
  const LIGHT_RETURNS_TICKS = 2;
  const EVIL_KING_LINE = "Uh oh! King Roald looks evil!";
  const PLAYER_CHATBOX = 217; // chat_right
  const VARBIT_MINIMAP_STATE = 6719;
  const MINIMAP_OFF = 2;
  // The quests the transcript's conditional fight shouts name.
  const KING_SHOUT_QUESTS = new Map([
    ["If the player has completed Shield of Arrav:", "shield_of_arrav"],
    ["If the player has completed Garden of Tranquillity:", "garden_of_tranquillity"],
    ["If the player has completed Darkness of Hallowvale:", "darkness_of_hallowvale"],
  ]);

  const RAT_START_VARIANT = "starting-the-quest-before-the-quest-is-started";
  const RAT_START_AGAIN_VARIANT = "starting-the-quest-talking-to-rat-burgiss-again";
  const RAT_PAPERS_VARIANT = "collecting-the-pages-using-the-folder-and-pages-on-rat-burgiss";
  const RAT_FOLDER_HANDIN_VARIANT = "handing-the-completed-folder-over-to-rat";
  const RAT_LOST_LETTER_VARIANT = "handing-the-completed-folder-over-to-rat-talking-to-rat-burgiss-again";
  const RAT_AFTER_LETTER_VARIANT = "talking-to-rat-burgiss-after-handing-the-letter-to-surok-magis";
  const RAT_SUROK_LETTER_VARIANT = "giving-the-letter-to-rat-burgiss";
  const RAT_SEE_ZAFF_VARIANT = "giving-the-letter-to-rat-burgiss-talking-to-rat-burgiss-again";
  const RAT_RING_VARIANT = "talking-to-rat-burgiss";
  const RAT_FINISH_VARIANT = "after-surok-has-been-defeated-talking-to-rat-burgiss";
  const RAT_POST_VARIANT = "post-quest-dialogue-talking-to-rat-burgiss";
  const SUROK_FIRST_VARIANT = "talking-to-surok-magis";
  const SUROK_AGAIN_VARIANT = "talking-to-surok-magis-talking-to-surok-magis-again";
  const SUROK_ITEM_VARIANT = "talking-to-surok-magis-talking-to-surok-magis-again-using-the-wand-or-diary-on-surok-magis";
  const SUROK_MISSING_VARIANT = "talking-to-surok-after-imbuing-the-wand-missing-items";
  const SUROK_DELIVER_VARIANT = "talking-to-surok-after-imbuing-the-wand-delivering-the-items";
  const SUROK_LETTER_VARIANT = "talking-to-surok-after-imbuing-the-wand-talking-to-surok-magis-again";
  const SUROK_CONFRONT_VARIANT = "confronting-surok-magis";
  const SUROK_ARREST_VARIANT = "confronting-surok-magis-2";
  const SUROK_DEFEATED_VARIANT = "after-surok-has-been-defeated-talking-to-surok";
  const ZAFF_INTRO_VARIANT = "talking-to-zaff";
  const ZAFF_AGAIN_VARIANT = "talking-to-zaff-talking-to-zaff-again";
  const ZAFF_RING_VARIANT = "talking-to-zaff-talking-to-zaff-again-operating-the-ring";
  const ZAFF_INSTRUCTIONS_VARIANT = "talking-to-zaff-talking-to-zaff-again-interacting-with-zaff-s-instructions";
  const ZAFF_TOO_SOON_VARIANT = "while-fighting-king-roald-talking-to-zaff-if-the-player-operates-the-ring-too-soon";
  const ZAFF_DEFEATED_VARIANT = "after-surok-has-been-defeated-talking-to-zaff";
  const RING_SPENT_VARIANT = "after-surok-has-been-defeated";
  const FIGHT_VARIANT = "while-fighting-king-roald";
  const READING_VARIANT = "collecting-the-pages-reading-the-documents";
  const ANNA_STOP_VARIANT = "statue-of-saradomin-attempting-to-dig-the-statue-of-saradomin-before-talking-to-anna-jones";
  const ANNA_GIVE_VARIANT = "statue-of-saradomin-talking-to-anna-jones-before-digging-the-statue-of-saradomin";
  const ANNA_EXCAVATED_VARIANT = "statue-of-saradomin-talking-to-anna-jones-before-digging-the-statue-of-saradomin-excavating-the-statue-after-talking-to-anna-jones";
  const KING_LETTER_VARIANT = "talking-to-surok-after-imbuing-the-wand-talking-to-king-roald-with-surok-s-letter-in-their-inventory";
  const INFUSE_VARIANT = "imbuing-the-wand-at-the-chaos-altar";
  const INFUSED_ON_RAT_VARIANT = "imbuing-the-wand-at-the-chaos-altar-talking-to-rat-burgiss-with-the-infused-wand-diary";

  // Lines that live ties a hand-over or a stage change to.
  const RAT_KILL_LINE = "Kill the outlaws and get those papers back";
  const RAT_NO_ROOM_LINE = "Oh, wait a minute. I was going to give you a folder";
  const RAT_LIKED_LINE = "Now, I liked the way you handled yourself";
  const RAT_JOB_LINE = "Yes, well, I'm sure that may be the case.";
  const GOT_IT_LINE = "Letter. Wizard. Varrock. Library. Got it!";
  const RAT_TREASON_LINE = "This letter is treasonous!";
  const RAT_SECRET_LINE = "I'm just getting to that.";
  const RAT_PLAN_LINE = "Okay, here's what I need you to do.";
  const RAT_ZAFF_LINE = "His name is Zaff.";
  const SUROK_HERE_LINE = "Here it is!";
  const SUROK_ANGER_LINE = "Of all the luck!";
  const SUROK_SECRET_LINE = "My secret is this.";
  const SUROK_RESEARCH_LINE = "In my research, I have uncovered";
  const SUROK_GOLD_LINE = "Now I am ready to use the spell";
  const SUROK_WAND_LINE = "Take this metal wand.";
  const SUROK_THANKS_LINE = "Excellent! Well done!";
  const SUROK_GUARD_LINE = "So! You're with the Secret Guard";
  const SUROK_FIGHT_LINE = "I am a Dagon'hai! I run from nothing.";
  const ZAFF_PLAN_LINE = "Okay, so what do I do now?";
  const ZAFF_RING_LINE = "Take this beacon ring and some instructions.";
  const ZAFF_THANKS_LINE = "Okay, thanks, Zaff!";
  const WAND_REPLACED_LINE = "Here you are. Try not to lose this one!";
  const WAND_SPARE_LINE = "Hmph! In the meantime, here's another metal wand.";
  const START_PROMPT = "Start the What Lies Below quest?";
  const ACCUSE_OPTION = "Yes, and you have some explaining to do!";

  // Prose condition ids on the page.
  const COND_NO_RUNECRAFT = "0ANaEM";
  const COND_HAS_RUNECRAFT = "6PAV30";
  const COND_HAS_SPACE = "TtRxLP";
  const COND_NO_SPACE = "qptQTm";
  const COND_FOLDER_NO_SPACE = "c2lR7V";
  const COND_HAS_FOLDER = "_6Lthx";
  const COND_LOST_FOLDER = "L6kB_b";
  const COND_FOLDER_ON_RAT = "DkisA2";
  const COND_PAPER_ON_RAT = "Y-C-DS";
  const COND_USED_FOLDER_ON_RAT = "QXdII1";
  const COND_READ_EMPTY_FOLDER = "QTx0ro";
  const COND_READ_PAPER = "uOJ9Jd";
  const COND_LOST_LETTER_TO_SUROK = "qvwssm";
  const COND_LETTER_NO_SPACE = "CGePP_";
  const COND_NO_LETTER = "J91fkB";
  const COND_HAS_LETTER = "931sqF";
  const COND_HAS_WAND = "tQTE1L";
  const COND_WAND_IN_BANK = "4iW4CH";
  const COND_WAND_NO_SPACE = "IelRHo";
  const COND_WAND_SPACE = "DXabfu";
  const COND_HAS_DIARY = "TvVDiA";
  const COND_NO_DIARY = "f8S0Sx";
  const COND_WAND_ON_SUROK = "LhAzRW";
  const COND_DIARY_ON_SUROK = "DyhUGq";
  const COND_NO_BRONZE_PICKAXE = "94DEdF";
  const COND_HAS_BRONZE_PICKAXE = "L6FzLy";
  const COND_NO_42_MINING = "It3z_b";
  const COND_42_MINING = "GWl36e";
  const COND_TALKED_ANNA = "Brj0EL";
  const COND_NO_15_RUNES = "kzTnNi";
  const COND_15_RUNES = "w4CP7z";
  const COND_INFUSED_ON_RAT = "VuJsV1";
  const COND_DIARY_ON_RAT = "J8y7Bj";
  const COND_LOST_INFUSED = "rCFqEp";
  const COND_SPARE_WAND = "1Uud23";
  const COND_NO_BOWL = "-hmr_B";
  const COND_HAS_BOWL = "9pz6Xf";
  const COND_LETTER_DESTROYED = "au4yB2";
  const COND_LETTER_SPACE = "hT-QmA";
  const COND_LETTER_NO_ROOM = "b69y5y";
  const COND_LETTER_DESTROYED_READ = "ku3VvI";
  const COND_ZAFF_ONE_SPACE = "rvvSum";
  const COND_ZAFF_TWO_SPACES = "6_-P3t";
  const COND_ZAFF_HAS_RING = "hPduM1";
  const COND_ZAFF_BANKED_RING = "S2p6HZ";
  const COND_ZAFF_NO_ROOM = "xgclJB";
  const COND_HAS_RING = "tM4ikL";
  const COND_LOST_RING = "YD6w5n";
  const COND_RING_NO_SPACE = "7ohqD8";
  const COND_RING_SPACE = "lLdK13";
  const COND_HAS_INSTRUCTIONS = "IW31Z7";
  const COND_INSTRUCTIONS_NO_SPACE = "-Ar5Ko";
  const COND_INSTRUCTIONS_SPACE = "sX3iUH";
  const COND_RING_NEAR_ZAFF = "teFD_r";
  const COND_RING_AWAY = "osSTCy";
  const COND_RING_TOO_FAR = "74PA03";
  const COND_RING_ON_SUROK = "mlSs9c";
  const COND_INSTRUCTIONS_ON_SUROK = "Q0_EIR";
  const COND_INSTRUCTIONS_ON_RAT = "-qKxFI";
  const COND_RING_ON_RAT = "NrY1wQ";
  const COND_RAT_TALK = "1iEx2D";
  const COND_KING_LOW = "n9LDe2";
  const COND_RING_TOO_SOON = "zssjAg";
  const COND_RING_SUCCESS = "N8-M5H";
  const COND_TALK_SUROK_FIGHT = "gfTK6F";
  const COND_RING_ON_SUROK_FIGHT = "bFWrLD";
  const COND_LEFT_BY_DOOR = "1-Sc21";
  const COND_RING_SPENT = "8Iu-H7";

  // Action and message step ids.
  const ACTION_GIVE_FOLDER = "9OiX8O";
  const ACTION_GIVE_FOLDER_AGAIN = "1zlpyj";
  const ACTION_TAKE_FOLDER = "hNHQSL";
  const ACTION_GIVE_LETTER = "PtkroE";
  const ACTION_GIVE_LETTER_AGAIN = "FIIVR6";
  const ACTION_GIVE_WAND = "fO5C1F";
  const ACTION_GIVE_DIARY = "XFp_i-";
  const ACTION_GIVE_PICKAXE = "nPRrax";
  const ACTION_TELEPORT_OUT = "jqX-BV";
  const ACTION_GIVE_SUROKS_LETTER = "PepH7r";
  const ACTION_GIVE_SUROKS_LETTER_AGAIN = "pRyGCh";
  const ACTION_RAT_TAKES_LETTER = "T1DY8H";
  const ACTION_GIVE_RING = "ZpM2H-";
  const ACTION_GIVE_RING_AGAIN = "fdFTWH";
  const ACTION_GIVE_INSTRUCTIONS_AGAIN = "4w2LWG";
  const ACTION_RING_ZAFF_APPEARS = "St0EOa";
  const ACTION_RING_FAIL_TELEPORT = "5eaQx8";
  const ACTION_COMPLETE = "ZJvcFu";
  const ACTION_POST_QUEST_RING = "-qkbDJ";
  /** Message steps live shows in a message box. */
  const BOXED_MESSAGES = new Set(["24Bsbw", "-7Corj", "YIsrvp"]);

  const STAGE_VERSION_ATTRIBUTE = "what-lies-below:stage-version";
  const PAPERS_ATTRIBUTE = "what-lies-below:papers";
  const TUNNEL_ATTRIBUTE = "what-lies-below:tunnel";
  const READ_LETTER_ATTRIBUTE = "what-lies-below:read-letter";
  const FAILED_ATTRIBUTE = "what-lies-below:failed";
  const SCENE_EXIT_ATTRIBUTE = "what-lies-below:scene-exit";
  const RUNE_MYSTERIES_KEY = "rune_mysteries";

  /** player -> what an item use or ring operation told the transcript. */
  const interaction = new WeakMap();
  /** player -> { scene, king, surok, zaff, phase, hinted, sealed } while in the library copy. */
  const fights = new Map();
  /** Players mid-excavation. */
  const digging = new WeakSet();

  let quest;
  const Scenes = createQuestScenes(api, { onEnd: handleSceneEnd, recoveryAttribute: SCENE_EXIT_ATTRIBUTE });

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const contextOf = (player) => interaction.get(player) || {};
  const isPlayer = (value) => typeof value?.getInventory === "function";
  const nameOf = (player) => player.getDisplayName?.() ?? player.getUsername();

  function hasCompleted(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    if (player.getSkillManager().getMaxLevel(Skill.RUNECRAFTING) < RUNECRAFT_LEVEL) return false;
    return hasCompleted(player, RUNE_MYSTERIES_KEY);
  }

  /** In a bank tab; a placeholder (amount 0) is not the item. */
  function inBank(player, itemId) {
    for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
      if (tab !== Bank.BANK_SEARCH_TAB_INDEX && player.getBank(tab)?.getAmount?.(itemId) > 0) return true;
    }
    return false;
  }

  function giveItem(player, itemId, message) {
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You need a free inventory space.");
      return false;
    }
    player.getInventory().adds(itemId, 1);
    if (message) player.sendMessage(message);
    return true;
  }

  function take(player, itemId) {
    if (held(player, itemId)) player.getInventory().deleteNumber(itemId, 1);
  }

  function setStageFrom(player, from, to) {
    const stage = quest.getStage(player);
    if (stage >= from && stage < to) quest.setStage(player, to);
  }

  // ==========================================================================
  // Varp 992's other bits
  // ==========================================================================

  function papersInFolder(player) {
    return Number(player.getAttribute(PAPERS_ATTRIBUTE)) || 0;
  }

  function setPapers(player, count) {
    player.setAttribute(PAPERS_ATTRIBUTE, count);
    player.getPacketSender().sendVarbit(VARBIT_FOLDER_CHECK, count);
  }

  function tunnelIsOpen(player) {
    return (Number(player.getAttribute(TUNNEL_ATTRIBUTE)) || 0) === 1;
  }

  function sendTunnelBits(player) {
    const open = tunnelIsOpen(player) ? 1 : 0;
    player.getPacketSender().sendVarbit(VARBIT_PORTAL, open);
    player.getPacketSender().sendVarbit(VARBIT_TUNNEL_CHECK, open);
  }

  /**
   * He escapes in Defender of Varrock: rsprox.net 1636 tick 3534 sends 2 with that quest's 38, and 3172 and 482 have 2 at
   * login with it complete.
   */
  function surokVis(player) {
    const request = { player, key: DEFENDER_OF_VARROCK_KEY, stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    if (Number(request.stage) >= DEFENDER_STAGE_INVASION) return SUROK_GONE;
    return quest.getStage(player) >= STAGE_SEE_ZAFF ? SUROK_SECOND_FORM : SUROK_FIRST_FORM;
  }

  function sendSurokVis(player) {
    player.getPacketSender().sendVarbit(VARBIT_SUROK_VIS, surokVis(player));
  }

  function handleStageChanged({ player, key }) {
    if (key === QUEST_KEY || key === DEFENDER_OF_VARROCK_KEY) sendSurokVis(player);
  }

  function migrateStages(player) {
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) === STAGE_VERSION) return;
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
    const mapped = OLD_STAGES.get(quest.getStage(player));
    if (mapped !== undefined) quest.setStage(player, mapped);
  }

  function hasFolder(player) {
    return held(player, EMPTY_FOLDER_ITEM_ID) || held(player, USED_FOLDER_ITEM_ID) || held(player, FULL_FOLDER_ITEM_ID);
  }

  function hasBankedFolder(player) {
    return [EMPTY_FOLDER_ITEM_ID, USED_FOLDER_ITEM_ID, FULL_FOLDER_ITEM_ID].some((itemId) => inBank(player, itemId));
  }

  function giveFolder(player) {
    if (hasFolder(player) || hasBankedFolder(player)) return;
    if (giveItem(player, EMPTY_FOLDER_ITEM_ID)) setPapers(player, 0);
  }

  function ownsBeaconRing(player) {
    return held(player, BEACON_RING_ITEM_ID)
      || player.getEquipment().get(Equipment.RING_SLOT)?.getId?.() === BEACON_RING_ITEM_ID;
  }

  function hasBronzePickaxe(player) {
    return held(player, BRONZE_PICKAXE_ITEM_ID)
      || player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === BRONZE_PICKAXE_ITEM_ID;
  }

  // ==========================================================================
  // Transcript variants
  // ==========================================================================

  function ratVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return RAT_POST_VARIANT;
    if (stage >= STAGE_SEALED) return RAT_FINISH_VARIANT;
    if (stage >= STAGE_ARREST) return RAT_RING_VARIANT;
    if (stage >= STAGE_SEE_ZAFF) return RAT_SEE_ZAFF_VARIANT;
    if (stage >= STAGE_SUROK_LETTER) return RAT_SUROK_LETTER_VARIANT;
    if (stage >= STAGE_LETTER_BURNT) return RAT_AFTER_LETTER_VARIANT;
    if (stage >= STAGE_LETTER_GIVEN) return RAT_LOST_LETTER_VARIANT;
    if (stage >= STAGE_STARTED && held(player, FULL_FOLDER_ITEM_ID)) return RAT_FOLDER_HANDIN_VARIANT;
    if (stage >= STAGE_STARTED) return RAT_START_AGAIN_VARIANT;
    return RAT_START_VARIANT;
  }

  function surokVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return null; // his own page
    if (stage >= STAGE_SEALED) return SUROK_DEFEATED_VARIANT;
    if (stage >= STAGE_ARREST) return SUROK_ARREST_VARIANT;
    if (stage >= STAGE_SEE_ZAFF) return SUROK_CONFRONT_VARIANT;
    if (stage >= STAGE_SUROK_LETTER) return SUROK_LETTER_VARIANT;
    if (stage >= STAGE_INFUSED) {
      return held(player, INFUSED_WAND_ITEM_ID) ? SUROK_DELIVER_VARIANT : SUROK_MISSING_VARIANT;
    }
    if (stage >= STAGE_BRIEFED) return SUROK_AGAIN_VARIANT;
    if (stage >= STAGE_LETTER_GIVEN) return SUROK_FIRST_VARIANT;
    return null;
  }

  function zaffVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return { page: "Zaff", variant: "standard-dialogue-members-worlds" };
    if (stage >= STAGE_SEALED) return ZAFF_DEFEATED_VARIANT;
    if (stage >= STAGE_ARREST) {
      return player.getAttribute(FAILED_ATTRIBUTE) === 1 ? ZAFF_TOO_SOON_VARIANT : ZAFF_AGAIN_VARIANT;
    }
    if (stage >= STAGE_SEE_ZAFF) return ZAFF_INTRO_VARIANT;
    return null; // shop dialogue
  }

  function annaVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) {
      return tunnelIsOpen(player) ? { page: "Anna Jones", variant: "after-excavating-the-statue" }
        : { page: "Anna Jones", variant: "after-completing-what-lies-below-while-the-statue-is-intact" };
    }
    if (stage < STAGE_BRIEFED) return null;
    if (tunnelIsOpen(player)) {
      interaction.set(player, { annaTalk: true });
      return ANNA_EXCAVATED_VARIANT;
    }
    return ANNA_GIVE_VARIANT;
  }

  function selectVariant({ npcId, player }) {
    if (!WLB_NPC_IDS.has(npcId)) return null;
    interaction.delete(player);
    const stage = quest.getStage(player);
    if (npcId === RAT_NPC_ID) return ratVariant(player, stage);
    if (SUROK_NPC_IDS.has(npcId)) return surokVariant(player, stage);
    if (ZAFF_NPC_IDS.has(npcId)) return zaffVariant(player, stage);
    if (npcId === ANNA_NPC_ID) return annaVariant(player, stage);
    return null;
  }

  const lineOf = (step) => String(step?.player ?? step?.npc ?? step?.text ?? "");
  const branchesOf = (step) => [step?.steps, ...(step?.options ?? []).map((option) => option.steps)];

  /** The steps from the first one whose line starts with `prefix`, wherever it is nested. */
  function stepsFrom(steps, prefix) {
    for (let index = 0; index < (steps?.length ?? 0); index++) {
      if (lineOf(steps[index]).startsWith(prefix)) return steps.slice(index);
      for (const child of branchesOf(steps[index])) {
        const found = stepsFrom(child, prefix);
        if (found) return found;
      }
    }
    return null;
  }

  /** The same steps with everything after the line starting with `prefix` removed (a cutscene follows it). */
  function stepsUpTo(steps, prefix) {
    const result = [];
    for (const step of steps) {
      if (lineOf(step).startsWith(prefix)) {
        result.push(step);
        break;
      }
      const copy = { ...step };
      if (step.steps) copy.steps = stepsUpTo(step.steps, prefix);
      if (step.options) {
        copy.options = step.options.map((option) => ({ ...option, steps: stepsUpTo(option.steps ?? [], prefix) }));
      }
      result.push(copy);
    }
    return result;
  }

  /**
   * Rat's other two openings end "same as above" for the acceptance menu written under the first
   * option; the page's jump would replay the first option instead (live asks the menu: capture 105917).
   */
  function withStartMenu(steps) {
    const menus = [];
    (function find(list) {
      for (const step of list ?? []) {
        if (step.type === "choice" && step.prompt === START_PROMPT) menus.push(step);
        branchesOf(step).forEach(find);
      }
    })(steps);
    if (!menus.length) return steps;
    return (function replace(list) {
      return list.map((step) => {
        if (step.type === "jump" && /^above/i.test(String(step.reference ?? ""))) return menus[0];
        if (step === menus[0]) return step;
        const copy = { ...step };
        if (step.steps) copy.steps = replace(step.steps);
        if (step.options) copy.options = step.options.map((option) => ({ ...option, steps: replace(option.steps ?? []) }));
        return copy;
      });
    })(steps);
  }

  const from = (prefix) => (steps) => stepsFrom(steps, prefix) ?? steps;

  /**
   * Live follows "In my research..." with "Now I am ready to use the spell..." whichever way his secret was asked for
   * (3250b988 tick 15872, 38f9b57f tick 745); the page has the line only under "Is it a BIG secret?".
   */
  function withGoldLine(steps) {
    const goldLine = stepsFrom(steps, SUROK_GOLD_LINE)?.[0];
    if (!goldLine) return steps;
    return (function fill(list) {
      return list.flatMap((step, index) => {
        const copy = { ...step };
        if (step.steps) copy.steps = fill(step.steps);
        if (step.options) copy.options = step.options.map((option) => ({ ...option, steps: fill(option.steps ?? []) }));
        const missing = lineOf(step).startsWith(SUROK_RESEARCH_LINE) && !lineOf(list[index + 1]).startsWith(SUROK_GOLD_LINE);
        return missing ? [copy, goldLine] : [copy];
      });
    })(steps);
  }

  /** Conversations picked up where an interrupted one stopped, or cut where a scene takes over. */
  function talkRoute(player, npcId, stage) {
    if (npcId === RAT_NPC_ID) {
      if (stage === 0) return { variant: RAT_START_VARIANT, select: withStartMenu };
      if (stage === STAGE_PAGES_RETURNED) return { variant: RAT_FOLDER_HANDIN_VARIANT, select: from(RAT_LIKED_LINE) };
      if (stage === STAGE_LETTER_OFFERED) return { variant: RAT_FOLDER_HANDIN_VARIANT, select: from(RAT_JOB_LINE) };
      if (stage === STAGE_RAT_READ) return { variant: RAT_SUROK_LETTER_VARIANT, select: from(RAT_TREASON_LINE) };
      if (stage === STAGE_RAT_SECRET) return { variant: RAT_SUROK_LETTER_VARIANT, select: from(RAT_SECRET_LINE) };
      if (stage === STAGE_RAT_PLAN) return { variant: RAT_SUROK_LETTER_VARIANT, select: from(RAT_PLAN_LINE) };
      return null;
    }
    if (SUROK_NPC_IDS.has(npcId)) {
      if (stage === STAGE_LETTER_GIVEN) return { variant: SUROK_FIRST_VARIANT, select: withGoldLine };
      if (stage === STAGE_LETTER_BURNT) return { variant: SUROK_FIRST_VARIANT, select: (steps) => from(SUROK_ANGER_LINE)(withGoldLine(steps)) };
      if (stage === STAGE_SECRET) return { variant: SUROK_FIRST_VARIANT, select: (steps) => from(SUROK_SECRET_LINE)(withGoldLine(steps)) };
      if (stage >= STAGE_ARREST && stage < STAGE_SEALED) {
        return { variant: SUROK_ARREST_VARIANT, select: (steps) => stepsUpTo(steps, SUROK_FIGHT_LINE) };
      }
      return null;
    }
    if (npcId === ZAFF_NPC_ID && stage === STAGE_ZAFF_BRIEFING) {
      if (held(player, INSTRUCTIONS_ITEM_ID) && ownsBeaconRing(player)) {
        quest.setStage(player, STAGE_ARREST);
        return null;
      }
      return {
        variant: ZAFF_INTRO_VARIANT,
        select: (steps) => stepsFrom(steps, ZAFF_PLAN_LINE) ?? steps,
      };
    }
    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  function answerCondition(event) {
    const { npcId, player, stepId } = event;
    if (!WLB_NPC_IDS.has(npcId)) return null;
    const ctx = contextOf(player);
    const stage = quest.getStage(player);
    const inventory = player.getInventory();
    const readLetter = player.getAttribute(READ_LETTER_ATTRIBUTE) === 1;
    const lostSuroksLetter = stage >= STAGE_SUROK_LETTER && stage < STAGE_RAT_READ && !held(player, SUROKS_LETTER_ITEM_ID);

    switch (stepId) {
      case COND_NO_RUNECRAFT: return !meetsRequirements(player);
      case COND_HAS_RUNECRAFT: return meetsRequirements(player);
      case COND_HAS_SPACE: return !inventory.isFull();
      case COND_NO_SPACE: return inventory.isFull();
      case COND_FOLDER_NO_SPACE: return !hasFolder(player) && !hasBankedFolder(player) && !inventory.isFull();
      case COND_HAS_FOLDER: return hasFolder(player);
      case COND_LOST_FOLDER: return !hasFolder(player) && !hasBankedFolder(player);
      case COND_ZAFF_HAS_RING: return ownsBeaconRing(player);
      case COND_ZAFF_BANKED_RING: return inBank(player, BEACON_RING_ITEM_ID);
      case COND_ZAFF_NO_ROOM: return inventory.isFull();
      case COND_FOLDER_ON_RAT: return ctx.item === "folder-on-rat" && held(player, EMPTY_FOLDER_ITEM_ID);
      case COND_PAPER_ON_RAT: return ctx.item === "paper-on-rat" && held(player, PAPER_ITEM_ID);
      case COND_USED_FOLDER_ON_RAT: return ctx.item === "used-folder-on-rat" && held(player, USED_FOLDER_ITEM_ID);
      case COND_READ_EMPTY_FOLDER: return ctx.read === "empty";
      case COND_READ_PAPER: return ctx.read === "paper";
      case COND_LOST_LETTER_TO_SUROK:
        return stage >= STAGE_LETTER_GIVEN && stage < STAGE_LETTER_BURNT && !held(player, LETTER_TO_SUROK_ITEM_ID);
      case COND_LETTER_NO_SPACE: return inventory.isFull();
      case COND_NO_LETTER: return !held(player, LETTER_TO_SUROK_ITEM_ID);
      case COND_HAS_LETTER: return held(player, LETTER_TO_SUROK_ITEM_ID);
      case COND_HAS_WAND: return held(player, WAND_ITEM_ID);
      case COND_WAND_IN_BANK: return inBank(player, WAND_ITEM_ID);
      case COND_WAND_NO_SPACE: return inventory.isFull();
      case COND_WAND_SPACE: return !inventory.isFull();
      case COND_HAS_DIARY: return held(player, DIARY_ITEM_ID);
      case COND_NO_DIARY: return !held(player, DIARY_ITEM_ID);
      case COND_WAND_ON_SUROK: return ctx.item === "wand-on-surok";
      case COND_DIARY_ON_SUROK: return ctx.item === "diary-on-surok";
      case COND_NO_BRONZE_PICKAXE: return !held(player, BRONZE_PICKAXE_ITEM_ID);
      // Not the branch to take once this conversation has just handed one over.
      case COND_HAS_BRONZE_PICKAXE: return ctx.pickaxeGiven !== true && held(player, BRONZE_PICKAXE_ITEM_ID);
      case COND_NO_42_MINING: return false; // 42 Mining is only recommended since 9 November 2022
      case COND_42_MINING: return ctx.annaTalk !== true;
      case COND_TALKED_ANNA: return ctx.annaTalk === true;
      case COND_NO_15_RUNES: return ctx.infusion === "fail";
      case COND_15_RUNES: return ctx.infusion === "ok";
      case COND_INFUSED_ON_RAT: return ctx.item === "infused-on-rat";
      case COND_DIARY_ON_RAT: return ctx.item === "diary-on-rat";
      case COND_LOST_INFUSED:
        return stage >= STAGE_INFUSED && stage < STAGE_SUROK_LETTER && !held(player, INFUSED_WAND_ITEM_ID);
      case COND_SPARE_WAND: return held(player, WAND_ITEM_ID) && held(player, INFUSED_WAND_ITEM_ID);
      case COND_NO_BOWL: return !held(player, BOWL_ITEM_ID);
      case COND_HAS_BOWL: return held(player, BOWL_ITEM_ID);
      case COND_LETTER_DESTROYED: return lostSuroksLetter && !readLetter;
      case COND_LETTER_SPACE: return !inventory.isFull();
      case COND_LETTER_NO_ROOM: return inventory.isFull();
      case COND_LETTER_DESTROYED_READ: return lostSuroksLetter && readLetter;
      case COND_ZAFF_ONE_SPACE: return inventory.getFreeSlots() < 2;
      case COND_ZAFF_TWO_SPACES: return inventory.getFreeSlots() >= 2;
      case COND_HAS_RING: return held(player, BEACON_RING_ITEM_ID);
      case COND_LOST_RING: return !held(player, BEACON_RING_ITEM_ID);
      case COND_RING_NO_SPACE: return inventory.isFull();
      case COND_RING_SPACE: return !inventory.isFull();
      case COND_HAS_INSTRUCTIONS: return held(player, INSTRUCTIONS_ITEM_ID);
      case COND_INSTRUCTIONS_NO_SPACE: return !held(player, INSTRUCTIONS_ITEM_ID) && inventory.isFull();
      case COND_INSTRUCTIONS_SPACE: return !held(player, INSTRUCTIONS_ITEM_ID) && !inventory.isFull();
      case COND_RING_NEAR_ZAFF: return ctx.ring === "near";
      case COND_RING_AWAY: return ctx.ring === "far";
      case COND_RING_TOO_FAR: return ctx.ring === "nowhere";
      case COND_RING_ON_SUROK: return ctx.ring === "on-surok";
      case COND_INSTRUCTIONS_ON_SUROK: return ctx.item === "instructions-on-surok";
      case COND_INSTRUCTIONS_ON_RAT: return ctx.item === "instructions-on-rat";
      case COND_RING_ON_RAT: return ctx.item === "ring-on-rat";
      case COND_RAT_TALK: return ctx.item === undefined;
      case COND_KING_LOW: return false; // sent by the hit hook
      case COND_RING_TOO_SOON: return ctx.ring === "too-soon";
      case COND_RING_SUCCESS: return false; // the cure scene is run here
      case COND_TALK_SUROK_FIGHT: return ctx.talkDuringFight === true;
      case COND_RING_ON_SUROK_FIGHT: return ctx.ring === "on-surok-during-fight";
      case COND_LEFT_BY_DOOR: return false; // sent by the door
      case COND_RING_SPENT: return ctx.ring === "after";
      default: return null;
    }
  }

  // ==========================================================================
  // Dialogue lines, menus and actions
  // ==========================================================================

  function startQuest(player) {
    if (quest.getStage(player) !== 0) return;
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, quest.name));
  }

  function acceptQuest(player) {
    startQuest(player);
    giveFolder(player);
  }

  function ratLine(player, text, event) {
    if (text.startsWith(RAT_KILL_LINE)) event.before = () => acceptQuest(player);
    else if (text.startsWith(RAT_NO_ROOM_LINE)) event.before = () => startQuest(player);
    else if (text.startsWith(RAT_LIKED_LINE)) {
      event.before = () => setStageFrom(player, STAGE_STARTED, STAGE_PAGES_RETURNED);
    } else if (text.startsWith(RAT_JOB_LINE)) {
      event.before = () => setStageFrom(player, STAGE_PAGES_RETURNED, STAGE_LETTER_OFFERED);
    } else if (text === GOT_IT_LINE) event.before = () => receiveLetterToSurok(player);
    else if (text.startsWith(RAT_TREASON_LINE)) event.before = () => ratReadsLetter(player);
    else if (text.startsWith(RAT_SECRET_LINE)) {
      event.before = () => setStageFrom(player, STAGE_RAT_READ, STAGE_RAT_SECRET);
    } else if (text.startsWith(RAT_PLAN_LINE)) {
      event.before = () => setStageFrom(player, STAGE_RAT_READ, STAGE_RAT_PLAN);
    } else if (text.startsWith(RAT_ZAFF_LINE)) {
      event.before = () => setStageFrom(player, STAGE_RAT_READ, STAGE_SEE_ZAFF);
    }
  }

  function receiveLetterToSurok(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_PAGES_RETURNED || stage >= STAGE_LETTER_GIVEN) return;
    if (!held(player, LETTER_TO_SUROK_ITEM_ID) && !giveItem(player, LETTER_TO_SUROK_ITEM_ID)) return;
    quest.setStage(player, STAGE_LETTER_GIVEN);
  }

  function ratReadsLetter(player) {
    if (quest.getStage(player) !== STAGE_SUROK_LETTER || !held(player, SUROKS_LETTER_ITEM_ID)) return;
    take(player, SUROKS_LETTER_ITEM_ID);
    quest.setStage(player, STAGE_RAT_READ);
  }

  /** The letter goes up in flames in Surok's hands (seq 6096, spotanim 1037, synth 3523). */
  function burnPaper(player, surok) {
    surok?.performAnimation?.(new Animation(6096));
    surok?.performGraphic?.(Graphic.atHeight(1037, 5));
    player.getPacketSender().sendSoundEffect?.(3523, 1, 0, 255);
  }

  function handSurokTheLetter(player, surok) {
    if (quest.getStage(player) !== STAGE_LETTER_GIVEN || !held(player, LETTER_TO_SUROK_ITEM_ID)) return;
    take(player, LETTER_TO_SUROK_ITEM_ID);
    quest.setStage(player, STAGE_LETTER_BURNT);
    Scenes.later(player, 2, () => burnPaper(player, surok));
  }

  function giveBriefingItems(player) {
    if (quest.getStage(player) !== STAGE_SECRET) return;
    if (!held(player, WAND_ITEM_ID) && !giveItem(player, WAND_ITEM_ID)) return;
    if (!held(player, DIARY_ITEM_ID)) giveDiary(player);
    quest.setStage(player, STAGE_BRIEFED);
  }

  function giveDiary(player) {
    if (player.getInventory().getFreeSlots() > 0) {
      player.getInventory().adds(DIARY_ITEM_ID, 1);
      return;
    }
    api.getItemOnGroundManager().registerLocation(player, new Item(DIARY_ITEM_ID, 1), player.getLocation().clone());
  }

  function deliverToSurok(player) {
    if (quest.getStage(player) !== STAGE_INFUSED) return;
    if (!held(player, INFUSED_WAND_ITEM_ID) || !held(player, BOWL_ITEM_ID)) return;
    take(player, INFUSED_WAND_ITEM_ID);
    take(player, BOWL_ITEM_ID);
    player.getInventory().adds(SUROKS_LETTER_ITEM_ID, 1);
    player.setAttribute(READ_LETTER_ATTRIBUTE, 0);
    quest.setStage(player, STAGE_SUROK_LETTER);
  }

  function replaceWand(player) {
    if (held(player, WAND_ITEM_ID) || held(player, INFUSED_WAND_ITEM_ID)) return;
    if (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(WAND_ITEM_ID, 1);
  }

  function surokLine(player, text, event) {
    if (text === SUROK_HERE_LINE) {
      event.after = () => handSurokTheLetter(player, event.npc);
      event.pauseTicks = 6;
    } else if (text.startsWith(SUROK_RESEARCH_LINE)) event.before = () => burnPaper(player, event.npc);
    else if (text.startsWith(SUROK_SECRET_LINE)) {
      event.before = () => setStageFrom(player, STAGE_LETTER_BURNT, STAGE_SECRET);
    } else if (text.startsWith(SUROK_WAND_LINE)) event.before = () => giveBriefingItems(player);
    else if (text.startsWith(SUROK_THANKS_LINE)) event.before = () => deliverToSurok(player);
    else if (text.startsWith(SUROK_GUARD_LINE)) {
      event.before = () => setStageFrom(player, STAGE_ARREST, STAGE_ARRESTING);
    } else if (text.startsWith(SUROK_FIGHT_LINE)) {
      event.before = () => setStageFrom(player, STAGE_ARREST, STAGE_FIGHT);
      event.after = () => startFight(player);
    } else if (text === WAND_REPLACED_LINE || text.startsWith(WAND_SPARE_LINE)) {
      event.before = () => replaceWand(player);
    }
  }

  function receiveRing(player) {
    if (quest.getStage(player) !== STAGE_ZAFF_BRIEFING) return;
    if (player.getInventory().getFreeSlots() < 2) return;
    if (!ownsBeaconRing(player)) player.getInventory().adds(BEACON_RING_ITEM_ID, 1);
    if (!held(player, INSTRUCTIONS_ITEM_ID)) player.getInventory().adds(INSTRUCTIONS_ITEM_ID, 1);
  }

  function zaffLine(player, text, event) {
    if (text === ZAFF_PLAN_LINE) {
      event.before = () => setStageFrom(player, STAGE_SEE_ZAFF, STAGE_ZAFF_BRIEFING);
    } else if (text === ZAFF_RING_LINE) event.before = () => receiveRing(player);
    else if (text === ZAFF_THANKS_LINE) {
      event.before = () => {
        if (quest.getStage(player) === STAGE_ZAFF_BRIEFING && ownsBeaconRing(player)) {
          player.setAttribute(FAILED_ATTRIBUTE, 0);
          quest.setStage(player, STAGE_ARREST);
        }
      };
    }
  }

  function handleDialogueLine(event) {
    const { player, npcId } = event;
    const text = String(event.text ?? "");
    if (!player) return;
    if (npcId === RAT_NPC_ID) ratLine(player, text, event);
    else if (SUROK_NPC_IDS.has(npcId)) surokLine(player, text, event);
    else if (ZAFF_NPC_IDS.has(npcId)) zaffLine(player, text, event);
    else if (npcId === ANNA_NPC_ID && quest.isComplete(player) && !tunnelIsOpen(player)
      && text.endsWith("I have a bronze pickaxe here for you!")) {
      // Her own post-quest transcript has the offer, unlike the quest page's explicit action.
      // Hand it over as that line is continued, before the player thanks her.
      event.after = () => giveItem(player, BRONZE_PICKAXE_ITEM_ID);
    }
  }

  /** Live only offers to accuse Rat once Surok's letter has been read. */
  function handleDialogueMenu(event) {
    const { player, npcId } = event;
    if (npcId !== RAT_NPC_ID || player.getAttribute(READ_LETTER_ATTRIBUTE) === 1) return;
    if (!event.options?.some?.((option) => option.text === ACCUSE_OPTION)) return;
    event.options = event.options.filter((option) => option.text !== ACCUSE_OPTION);
  }

  function handleDialogueAction(event) {
    const { player, npcId, stepId } = event;
    if (!player || stepId === undefined) return;
    if (event.kind === "message" && BOXED_MESSAGES.has(stepId)) {
      event.box = { statement: true };
      return;
    }
    switch (stepId) {
      case ACTION_POST_QUEST_RING:
        if (!ZAFF_NPC_IDS.has(npcId) || !quest.isComplete(player)) return;
        event.handled = true;
        if (!ownsBeaconRing(player) && !inBank(player, BEACON_RING_ITEM_ID)) giveItem(player, BEACON_RING_ITEM_ID);
        return;
      case ACTION_GIVE_FOLDER:
      case ACTION_GIVE_FOLDER_AGAIN:
        event.handled = true;
        giveFolder(player);
        return;
      case ACTION_TAKE_FOLDER:
        event.handled = true;
        take(player, FULL_FOLDER_ITEM_ID);
        if (held(player, PAPER_ITEM_ID)) {
          player.getInventory().deleteNumber(PAPER_ITEM_ID, player.getInventory().getAmount(PAPER_ITEM_ID));
        }
        setPapers(player, 0);
        setStageFrom(player, STAGE_STARTED, STAGE_PAGES_RETURNED);
        return;
      // Handed over with the line live gives them on.
      case ACTION_GIVE_LETTER:
      case ACTION_GIVE_WAND:
      case ACTION_GIVE_SUROKS_LETTER:
      case ACTION_RAT_TAKES_LETTER:
      case ACTION_GIVE_RING:
      case ACTION_RING_ZAFF_APPEARS:
        if (WLB_NPC_IDS.has(npcId)) event.handled = true;
        return;
      case ACTION_GIVE_LETTER_AGAIN:
        event.handled = true;
        giveItem(player, LETTER_TO_SUROK_ITEM_ID);
        return;
      case ACTION_GIVE_DIARY:
        event.handled = true;
        giveDiary(player);
        return;
      case ACTION_GIVE_PICKAXE:
        event.handled = true;
        if (giveItem(player, BRONZE_PICKAXE_ITEM_ID)) interaction.set(player, { ...contextOf(player), pickaxeGiven: true });
        return;
      case ACTION_TELEPORT_OUT:
        event.handled = true;
        player.moveTo(new Location(VARROCK_SOUTH_TILE.x, VARROCK_SOUTH_TILE.y, VARROCK_SOUTH_TILE.z));
        return;
      case ACTION_GIVE_SUROKS_LETTER_AGAIN:
        event.handled = true;
        if (giveItem(player, SUROKS_LETTER_ITEM_ID)) player.setAttribute(READ_LETTER_ATTRIBUTE, 0);
        return;
      case ACTION_GIVE_RING_AGAIN:
        event.handled = true;
        giveItem(player, BEACON_RING_ITEM_ID);
        return;
      case ACTION_GIVE_INSTRUCTIONS_AGAIN:
        event.handled = true;
        giveItem(player, INSTRUCTIONS_ITEM_ID);
        return;
      case ACTION_RING_FAIL_TELEPORT:
        event.handled = true;
        leaveFight(player, ZAFF_SHOP_TILE);
        return;
      case ACTION_COMPLETE:
        event.handled = true;
        event.end = true;
        if (!quest.isComplete(player)) quest.complete(player);
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // The library fight (instanced, capture 105917 ticks 16976-17167)
  // ==========================================================================

  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect?.(id, 1, delay, 255);
  const animate = (mobile, id, delay = 0) => mobile?.performAnimation?.(new Animation(id, delay));
  const gfx = (mobile, id, height = 0, delay = 0) => mobile?.performGraphic?.(Graphic.atHeight(id, height, delay));
  const say = (mobile, text) => mobile?.forceChat?.(text);

  function face(mobile, other) {
    if (mobile && other) mobile.setPositionToFace(other.getLocation().clone());
  }

  /** A projectile between two of the scene's actors; heights as captured (the packet sends them x4). */
  function projectile(scene, source, target, id, startCycle, endCycle, height) {
    if (!source || !target || !Projectile) return;
    new Projectile(source.getLocation(), target.getLocation(), target, id, startCycle, endCycle,
      height / 4, height / 4, scene.area)
      .withSource(source).withAngle(1).withProgress(128).sendProjectile();
  }

  /** An empty-continue message box while a scene plays. */
  function holdMessage(player, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(player, text, false) }, true),
    ));
  }

  function closeChat(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /**
   * A cutscene line: `next` runs when the player continues. A closed chatbox would stall the
   * scene, so the line comes back until it has been continued.
   */
  function cutsceneLine(player, fight, speaker, text, expression, next) {
    let done = false;
    const show = () => {
      const chain = new DialogueChainBuilder();
      chain.add(speaker
        ? new NpcDialogue(0, speaker.id, text, speaker.name, expression)
        : new PlayerDialogue(0, text, expression));
      chain.add(new ActionDialogue(1, { execute: () => {
        if (done) return;
        done = true;
        closeChat(player);
        next();
      } }));
      player.getDialogueManager().startDialogues(chain);
    };
    const watch = () => Scenes.later(fight.scene, 3, () => {
      if (done || fights.get(player) !== fight) return;
      if (!Scenes.chatOpen(player)) show();
      watch();
    });
    show();
    watch();
  }

  function startFight(player) {
    if (fights.has(player) || quest.getStage(player) !== STAGE_FIGHT) return;
    const fight = { scene: null, king: null, surok: null, zaff: null, phase: "intro", hinted: false, sealed: false };
    fights.set(player, fight);
    player.setAttribute(FAILED_ATTRIBUTE, 0);
    holdMessage(player, "The room grows dark and you sense objects moving...");
    player.getPacketSender().sendSong?.(SUROKS_THEME);
    api.emitCustomEvent("music:unlock-track", { player, trackId: SUROKS_THEME });
    Scenes.fade(player, true);
    Scenes.controls(player, true);
    const stillThere = aboard(player);
    Scenes.later(player, 3, () => endFade(player, fight, stillThere));
  }

  function endFade(player, fight, stillThere) {
    if (fights.get(player) !== fight) return;
    // A death or teleport holds the player until it finishes, so nothing is opened or given back before then.
    if (died(player) || player.isTeleportingReturn?.()) Scenes.later(player, 1, () => endFade(player, fight, stillThere));
    else if (stillThere()) openLibrary(player, fight);
    else abandonFade(player);
  }

  /** The player died or was moved while the screen went dark: no fight, and the screen and controls come back. */
  function abandonFade(player) {
    fights.delete(player);
    if (quest.getStage(player) === STAGE_FIGHT) quest.setStage(player, STAGE_ARREST);
    closeChat(player);
    Scenes.closeFade(player);
    Scenes.controls(player, false);
  }

  function openLibrary(player, fight) {
    if (fights.get(player) !== fight) return;
    const scene = Scenes.open(player, LIBRARY_SCENE, LIBRARY_BOUNDS, {
      canTeleport: () => null,
      npcAggression: () => false,
      musicTrack: SUROKS_THEME,
      // The King only fights, and can only be fought, between the two cutscenes.
      canAttack: (attacker, target) => ((attacker === fight.king || target === fight.king) && fight.phase !== "combat" ? false : null),
    }, { instance: LIBRARY_INSTANCE, at: FIGHT_START, exit: LIBRARY_EXIT });
    fight.scene = scene;
    Scenes.controls(player, true);
    for (const spec of FIGHT_LOCS) Scenes.loc(scene, spec);
    const desk = scene.area?.getTemplateObject?.(Scenes.tileFor(scene, [MOVED_DESK.x, MOVED_DESK.y, 0]), 10);
    if (desk) ObjectManager.deregister(desk, true);
    Scenes.later(scene, 2, () => castMindControl(player, fight));
  }

  function castMindControl(player, fight) {
    const { scene } = fight;
    fight.king = Scenes.actor(scene, FIGHT_KING_NPC_ID, KING_START, [3210, 3495]);
    fight.surok = Scenes.actor(scene, SUROK_PARENT_NPC_ID, SUROK_START, [3210, 3495]);
    Scenes.camera(player, [3210, 3490, 450], [3209, 3497, 350]);
    Scenes.fade(player, false);
    const { king, surok } = fight;
    Scenes.later(scene, 2, () => {
      face(surok, king);
      gfx(surok, 1009, 30);
      animate(surok, 1084);
      say(surok, "Annach Narh Hin Dei!");
      projectile(scene, surok, king, 1010, 61, 100, 30);
      sound(player, 3530);
    });
    Scenes.later(scene, 5, () => {
      face(king, surok);
      gfx(king, 1011, 30, 55);
      say(king, "What's going on...?");
      Scenes.camera(player, [3210, 3499, 450], [3210, 3488, 350], { rate: 12, rate2: 10 }, { rate: 20, rate2: 10 });
      sound(player, 3528, 55);
    });
    Scenes.later(scene, 9, () => {
      face(king, player);
      animate(king, 860);
      say(king, `I... must ...kill... ${nameOf(player)}!`);
    });
    Scenes.later(scene, 13, () => {
      player.getPacketSender().sendCameraReset();
      say(player, EVIL_KING_LINE);
      // The King waits until this line closes, and his shouts count from it (3250b988 ticks 16994-17044, 38f9b57f 2159-2209).
      fight.phase = "waiting";
      Scenes.controls(player, false);
      player.getPacketSender().sendVarbit(VARBIT_MINIMAP_STATE, MINIMAP_OFF); // off until the library lights up again
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new PlayerDialogue(0, EVIL_KING_LINE, 571))
        .add(new ActionDialogue(1, { execute: () => closeChat(player) })));
      shout(player, fight);
    });
  }

  /** "Uh oh!" ends with its continue or any click that closes it: e091c3bf ticks 1709-1711 attack the King at once. */
  function handleInterfaceClosed({ player, interfaceId }) {
    const fight = fights.get(player);
    if (fight?.phase !== "waiting" || interfaceId !== PLAYER_CHATBOX || died(player)) return;
    fight.phase = "combat";
    Scenes.closeFade(player);
    Scenes.later(fight.scene, 1, () => {
      if (fight.phase === "combat") fight.king?.getCombat?.().attack(player);
    });
  }

  /** On through Zaff's cure, until the King is gone (4a6117eb tick 2303, 28f8b7c0 tick 2185, 5d4fad13 tick 12670). */
  function shout(player, fight) {
    Scenes.later(fight.scene, SHOUT_TICKS, () => {
      if (!fight.king || fight.phase === "retreat") return;
      if (fight.phase !== "waiting") {
        const lines = kingShouts(player);
        say(fight.king, lines[Math.floor(Math.random() * lines.length)]);
      }
      shout(player, fight);
    });
  }

  /** The transcript's overheads for the fight, less those about quests the player hasn't done. */
  function kingShouts(player) {
    const [{ options }] = require("../../../data/definitions/npc-dialogues.json")[PAGE].variants[FIGHT_VARIANT];
    return options
      .filter(({ condition }) => !condition || hasCompleted(player, KING_SHOUT_QUESTS.get(condition)))
      .map(({ steps }) => steps[0].text);
  }

  /** Ring operated with the King on his last legs: Zaff cures him and seals Surok in. */
  function cureKing(player, fight) {
    const { scene, king, surok } = fight;
    fight.phase = "cure";
    king.setUntargetable(true); // stops an active Arceuus thrall and any thrall shot in flight
    for (const mobile of [king, player]) {
      mobile.getCombat().getHitQueue().clearIncoming(); // no blow lands in the middle of the cure
      mobile.getCombat().reset();
    }
    const later = (ticks, callback) => Scenes.later(scene, ticks, callback);
    later(1, () => {
      Scenes.controls(player, true, true);
      Scenes.hideTabs(player);
      fight.tabsHidden = true;
      fight.zaff = Scenes.actor(scene, ZAFF_CUTSCENE_NPC_ID, ZAFF_START, null);
      face(fight.zaff, king);
      face(king, fight.zaff);
      gfx(fight.zaff, 110, 124);
      sound(player, 3537);
    });
    later(4, () => {
      gfx(fight.zaff, 1006, 30);
      animate(fight.zaff, 5633);
      say(fight.zaff, "Sin danna nim borha!!");
      projectile(scene, fight.zaff, king, 1007, 61, 100, 30);
      sound(player, 3529);
    });
    later(7, () => {
      gfx(king, 1008, 30);
      animate(king, 6099, 20);
      sound(player, 3528);
    });
    later(9, () => say(king, "Wh...!"));
    later(11, () => {
      gfx(king, 110, 124, 80);
      gfx(fight.zaff, 108, 92);
      animate(fight.zaff, 1819, 15);
      projectile(scene, fight.zaff, king, 109, 61, 100, 124);
      sound(player, 199);
      sound(player, 3537, 80);
    });
    later(14, () => {
      Scenes.removeActor(scene, king);
      fight.king = null;
      face(player, fight.zaff);
      const zaff = { id: ZAFF_CUTSCENE_NPC_ID, name: "Zaff" };
      const magis = { id: SUROK_PARENT_NPC_ID, name: "Surok Magis" };
      cutsceneLine(player, fight, zaff,
        "The king's mind has been restored to him and he has been teleported away to safety. Now, to deal with Surok!", 616, () => {
          face(player, surok);
          cutsceneLine(player, fight, magis, "No! All is lost! I must escape!", 614, () => {
            face(player, fight.zaff);
            cutsceneLine(player, fight, zaff, "You will not escape justice this time, Surok!", 614,
              () => stopSurok(player, fight, zaff, magis));
          });
        });
    });
  }

  function cinematicFight(player) {
    const fight = fights.get(player);
    return fight && fight.phase !== "combat" && fight.phase !== "waiting" ? fight : null;
  }

  /** Routing clicks must not replace the walk the scene owns while its queue is unblocked. */
  function protectSceneInput(event) {
    if (cinematicFight(event.player)) event.handled = true;
  }

  function protectSceneKeyboard({ player, packet }) {
    if (cinematicFight(player)) packet.active = false;
  }

  /** interaction_stop precedes a native walk click and clears the queue before the veto. */
  function resumeSceneWalk({ player }) {
    const target = cinematicFight(player)?.playerWalkTarget;
    if (target) Scenes.walk(player, target);
  }

  function walkInScene(mobile, tile) {
    mobile.getMovementQueue().setBlockMovement(false);
    Scenes.walk(mobile, tile);
  }

  /** From the player's continue: 3250b988 ticks 17121-17139 and 38f9b57f ticks 2239-2257. */
  function stopSurok(player, fight, zaff, magis) {
    const { scene, surok } = fight;
    const later = (ticks, callback) => Scenes.later(scene, ticks, callback);
    later(1, () => {
      fight.playerWalkTarget = [3208, 3494, 0];
      walkInScene(player, fight.playerWalkTarget);
      walkInScene(fight.zaff, [3210, 3494, 0]);
    });
    later(5, () => Scenes.camera(player, [3210, 3488, 450], [3208, 3494, 350], { rate: 10, rate2: 10 }));
    later(7, () => {
      fight.playerWalkTarget = null;
      player.getMovementQueue().reset().setBlockMovement(true);
      face(player, surok);
      face(surok, fight.zaff);
    });
    later(8, () => face(fight.zaff, surok));
    later(10, () => {
      player.sendMessage("Surok looks like he's trying to teleport away.");
      gfx(surok, 108, 92);
      animate(surok, 1084);
      say(surok, "Mirra din namus!!");
      sound(player, 3538);
    });
    later(12, () => {
      face(surok, fight.zaff);
      gfx(surok, 345, 124, 80);
      gfx(fight.zaff, 108, 92);
      animate(fight.zaff, 1819, 15);
      say(fight.zaff, "Stop!!");
      projectile(scene, fight.zaff, surok, 109, 51, 90, 124);
      projectile(scene, fight.zaff, surok, 1299, 61, 80, 124);
      sound(player, 202);
      sound(player, 203, 80);
    });
    later(14, () => {
      animate(surok, 6098);
      say(surok, "Noooooooo!!");
      sound(player, 3536);
    });
    later(18, () => {
      face(player, fight.zaff);
      cutsceneLine(player, fight, zaff,
        "Your teleport spell has been corrupted, Surok! I have placed a magic block on this room. You will remain here, under guard, in the library from now on.", 616,
        () => later(1, () => sealSurok(player, fight, zaff, magis)));
    });
  }

  function sealSurok(player, fight, zaff, magis) {
    fight.sealed = true;
    setStageFrom(player, STAGE_ARREST, STAGE_SEALED);
    player.sendMessage(BATTLESTAFF_MESSAGE);
    cutsceneLine(player, fight, magis, "No! My plans have been ruined! I was so close to success!", 615, () => {
      cutsceneLine(player, fight, zaff,
        `Thank you for your help, ${nameOf(player)}. I will put the room back in order and then I must leave. Surok is defeated and will be no more trouble for us. We will guard him more closely from now on!`, 570,
        () => Scenes.later(fight.scene, 1, () => leaveSealedLibrary(player, fight)));
    });
  }

  function leaveSealedLibrary(player, fight) {
    const { scene } = fight;
    holdMessage(player, DARK_AGAIN_MESSAGE);
    gfx(fight.zaff, 108, 92);
    animate(fight.zaff, 1819);
    sound(player, 199);
    Scenes.fade(player, true);
    Scenes.later(scene, 1, () => {
      gfx(fight.zaff, 110, 124);
      sound(player, 3537);
    });
    const inTheDark = aboard(player);
    const leaveDark = () => {
      if (died(player) || player.isTeleportingReturn?.()) {
        Scenes.later(scene, 1, leaveDark); // a respawn or a landing outside the copy ends the scene, and this with it
        return;
      }
      if (!inTheDark()) { // moved within the copy, which does not end the scene by itself
        Scenes.end(player, false);
        return;
      }
      fight.leavingDark = true;
      leaveFight(player, LIBRARY_RETURN, { release: false });
      const stillThere = aboard(player);
      Scenes.later(player, LIGHT_RETURNS_TICKS, () => returnLight(player, stillThere));
    };
    Scenes.later(scene, 2, leaveDark);
  }

  /**
   * The library lights up again behind the same message, now with its continue; the tabs, minimap, camera and movement
   * come back on this tick (e091c3bf tick 1830, 38f9b57f tick 2280).
   */
  function returnLight(player, stillThere) {
    if (died(player) || player.isTeleportingReturn?.()) {
      Scenes.later(player, 1, () => returnLight(player, stillThere)); // the death or teleport holds them until it finishes
      return;
    }
    closeChat(player);
    Scenes.restoreTabs(player);
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
    if (!stillThere()) {
      Scenes.closeFade(player);
      return;
    }
    Scenes.fade(player, false);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, DARK_AGAIN_MESSAGE)));
  }

  /** Ring operated while the King can still fight: Zaff pulls both out (Wiki; not captured). */
  function retreat(player, fight) {
    fight.phase = "retreat";
    fight.king?.setUntargetable?.(true);
    fight.king?.getCombat?.().reset();
    player.getCombat?.().reset();
    player.setAttribute(FAILED_ATTRIBUTE, 1);
    const at = Scenes.toSource(player);
    fight.zaff = Scenes.actor(fight.scene, ZAFF_CUTSCENE_NPC_ID, [at.getX() - 1, at.getY(), 0], null);
    face(fight.zaff, player);
    gfx(fight.zaff, 110, 124);
    sound(player, 3537);
    // A blow already on its way would close the chatbox, so the words wait for it to land.
    Scenes.later(fight.scene, 3, () => explainRetreat(player, fight));
  }

  /** Zaff's lines end by teleporting both out; they come back if the chatbox is closed first. */
  function explainRetreat(player, fight) {
    if (fights.get(player) !== fight) return;
    if (!Scenes.chatOpen(player)) {
      interaction.set(player, { ring: "too-soon" });
      startTranscript(api, player, ZAFF_CUTSCENE_NPC_ID, PAGE, FIGHT_VARIANT,
        (steps) => steps.filter((step) => step.id === COND_RING_TOO_SOON));
    }
    Scenes.later(fight.scene, 3, () => explainRetreat(player, fight));
  }

  /** Ends the fight's scene and puts the player on `tile`; an unfinished fight goes back to the arrest. */
  function leaveFight(player, tile, { release = true } = {}) {
    const fight = fights.get(player);
    if (fight) {
      fight.letOut = true;
      Scenes.end(player, false, { release });
    }
    player.moveTo(new Location(tile.x, tile.y, tile.z));
  }

  function handleSceneEnd(player, scene, logout) {
    const fight = fights.get(player);
    if (!fight || (fight.scene && fight.scene !== scene)) return;
    fights.delete(player);
    if (!fight.sealed && quest.getStage(player) === STAGE_FIGHT) quest.setStage(player, STAGE_ARREST);
    if (logout || fight.leavingDark) return; // returnLight gives the screen back
    if (!fight.letOut) closeChat(player); // a line of the scene left open would play it on around a player who has left
    if (fight.tabsHidden) Scenes.restoreTabs(player);
    Scenes.closeFade(player);
  }

  function handleLogout({ player }) {
    digging.delete(player);
    if (!fights.has(player)) return;
    Scenes.end(player, true);
    // A logout during the fade has no scene yet.
    if (fights.delete(player) && quest.getStage(player) === STAGE_FIGHT) quest.setStage(player, STAGE_ARREST);
  }

  function handlePlayerDeath({ player }) {
    const fight = fights.get(player);
    if (!fight) return;
    if (fight.scene) Scenes.end(player, false);
    else abandonFade(player);
  }

  function fightOwnerOf(npc) {
    for (const [player, fight] of fights) {
      if (fight.king === npc) return { player, fight };
    }
    return null;
  }

  function hintSummon(player, fight) {
    if (fight.hinted || fight.phase !== "combat") return;
    fight.hinted = true;
    player.sendMessage(SUMMON_ZAFF_MESSAGE);
  }

  /** The King can't die; Zaff has to cure him. */
  function handleNpcBeforeDeath(event) {
    const owned = fightOwnerOf(event.npc);
    if (!owned) return;
    event.preventDeath = true;
    event.npc.setHitpoints(KING_LAST_HITPOINT);
    hintSummon(owned.player, owned.fight);
  }

  /**
   * No hit shows more than what leaves the King on his last hitpoint: 0 once he is there, which pays no Hitpoints XP.
   * The message comes with the attack that will leave him on it, before its hit lands (recordings 3250b988 tick 17089,
   * 38f9b57f 2207, e091c3bf 1750, fe9462fb 5995, 4a6117eb 2290; a hit that left him 3 had none).
   */
  function stopAtLastHitpoint(king, hit) {
    const owned = fightOwnerOf(king);
    if (!owned) return;
    let room = Math.max(0, king.getHitpoints() - KING_LAST_HITPOINT);
    for (const part of hit.getHits()) {
      part.capTo(room);
      room -= part.getDamage();
    }
    hit.updateTotalDamage();
    if (room === 0) hintSummon(owned.player, owned.fight);
  }

  /** "combat:hit-queued": a player's hit on the attack's tick, before its XP. */
  function handleHitQueued({ target, hit }) {
    stopAtLastHitpoint(target, hit);
  }

  /** "combat:damage-apply": what is dealt straight to him, such as a thrall's hit, passes neither hook above. */
  function handleDamageApply({ target, hit }) {
    const owned = fightOwnerOf(target);
    if (!owned) return;
    const room = Math.max(0, target.getHitpoints() - KING_LAST_HITPOINT);
    hit.capTo(room);
    if (room === hit.getDamage()) hintSummon(owned.player, owned.fight);
  }

  /** The landing, for hits that were on their way together. */
  function handleNpcHitModify({ npc, hit }) {
    if (hit) stopAtLastHitpoint(npc, hit);
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function usePaperOnFolder(player) {
    const count = papersInFolder(player) + 1;
    const inventory = player.getInventory();
    inventory.deleteNumber(PAPER_ITEM_ID, 1);
    const folder = held(player, EMPTY_FOLDER_ITEM_ID) ? EMPTY_FOLDER_ITEM_ID : USED_FOLDER_ITEM_ID;
    const next = count >= PAPERS_NEEDED ? FULL_FOLDER_ITEM_ID : USED_FOLDER_ITEM_ID;
    if (folder !== next) {
      inventory.deleteNumber(folder, 1);
      inventory.adds(next, 1);
    }
    setPapers(player, count);
    player.sendMessage("You add the page to the folder that Rat gave to you.");
    if (count >= PAPERS_NEEDED) {
      player.sendMessage("You add the last page to Rat's folder. You should take this back to Rat as soon as possible.");
      return;
    }
    const remaining = PAPERS_NEEDED - count;
    player.sendMessage(`You need to find ${remaining} more page${remaining === 1 ? "" : "s"}.`);
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (usedItemId !== PAPER_ITEM_ID && usedWithItemId !== PAPER_ITEM_ID) return;
    const folderId = usedItemId === PAPER_ITEM_ID ? usedWithItemId : usedItemId;
    if (folderId !== EMPTY_FOLDER_ITEM_ID && folderId !== USED_FOLDER_ITEM_ID) return;
    event.handled = true;
    if (quest.isComplete(player) || papersInFolder(player) >= PAPERS_NEEDED) return;
    usePaperOnFolder(player);
  }

  /** Wand on the Chaos Altar (capture ticks 16236-16241). */
  function infuseWand(player) {
    if (quest.getStage(player) < STAGE_BRIEFED) return;
    if (player.getInventory().getAmount(CHAOS_RUNE_ITEM_ID) < RUNES_NEEDED) {
      interaction.set(player, { infusion: "fail" });
      startTranscript(api, player, SUROK_NPC_ID, PAGE, INFUSE_VARIANT);
      return;
    }
    player.getInventory().deleteNumber(CHAOS_RUNE_ITEM_ID, RUNES_NEEDED);
    take(player, WAND_ITEM_ID);
    player.getInventory().adds(INFUSED_WAND_ITEM_ID, 1);
    setStageFrom(player, STAGE_BRIEFED, STAGE_INFUSED);
    player.performAnimation?.(new Animation(6104));
    player.performGraphic?.(Graphic.atHeight(1038, 0));
    const at = player.getLocation();
    player.getPacketSender().sendAreaSound?.(3524, at.getX(), at.getY(), at.getZ(), 1, 0, 10);
    Scenes.later(player, 3, () => {
      interaction.set(player, { infusion: "ok" });
      startTranscript(api, player, SUROK_NPC_ID, PAGE, INFUSE_VARIANT);
    });
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (itemId === BRONZE_PICKAXE_ITEM_ID && objectId === STATUE_PARENT_OBJECT_ID && !tunnelIsOpen(player)) {
      event.handled = true;
      excavate(player);
      return;
    }
    if (itemId !== WAND_ITEM_ID || objectId !== CHAOS_ALTAR_OBJECT_ID) return;
    event.handled = true;
    infuseWand(player);
  }

  function ratItem(player, variant, context, select) {
    interaction.set(player, context);
    startTranscript(api, player, RAT_NPC_ID, PAGE, variant, select);
  }

  const RAT_ITEMS = new Map([
    [PAPER_ITEM_ID, [RAT_PAPERS_VARIANT, { item: "paper-on-rat" }]],
    [EMPTY_FOLDER_ITEM_ID, [RAT_START_AGAIN_VARIANT, { item: "folder-on-rat" },
      (steps) => steps.filter((step) => step.id === COND_FOLDER_ON_RAT)]],
    [USED_FOLDER_ITEM_ID, [RAT_PAPERS_VARIANT, { item: "used-folder-on-rat" }]],
    [INFUSED_WAND_ITEM_ID, [INFUSED_ON_RAT_VARIANT, { item: "infused-on-rat" }]],
    [DIARY_ITEM_ID, [INFUSED_ON_RAT_VARIANT, { item: "diary-on-rat" }]],
    [INSTRUCTIONS_ITEM_ID, [RAT_RING_VARIANT, { item: "instructions-on-rat" }]],
    [BEACON_RING_ITEM_ID, [RAT_RING_VARIANT, { item: "ring-on-rat" }]],
  ]);

  function surokItem(event) {
    const { player, itemId, npcId } = event;
    if (itemId === WAND_ITEM_ID || itemId === DIARY_ITEM_ID) {
      event.handled = true;
      interaction.set(player, { item: itemId === WAND_ITEM_ID ? "wand-on-surok" : "diary-on-surok" });
      startTranscript(api, player, npcId, PAGE, SUROK_ITEM_VARIANT);
      return;
    }
    if (itemId === INSTRUCTIONS_ITEM_ID) {
      event.handled = true;
      interaction.set(player, { item: "instructions-on-surok" });
      startTranscript(api, player, npcId, PAGE, ZAFF_INSTRUCTIONS_VARIANT);
      return;
    }
    if (itemId !== BEACON_RING_ITEM_ID) return;
    event.handled = true;
    const stage = quest.getStage(player);
    if (stage >= STAGE_SEALED) {
      interaction.set(player, { ring: "after" });
      startTranscript(api, player, ZAFF_NPC_ID, PAGE, RING_SPENT_VARIANT);
    } else if (fights.has(player)) {
      interaction.set(player, { ring: "on-surok-during-fight" });
      startTranscript(api, player, npcId, PAGE, FIGHT_VARIANT, (steps) => steps.filter((step) => step.id === COND_RING_ON_SUROK_FIGHT));
    } else {
      interaction.set(player, { ring: "on-surok" });
      startTranscript(api, player, ZAFF_NPC_ID, PAGE, ZAFF_RING_VARIANT);
    }
  }

  function handleItemOnNpc(event) {
    const { player, itemId, npcId } = event;
    if (npcId === RAT_NPC_ID) {
      const route = RAT_ITEMS.get(itemId);
      if (!route) return;
      event.handled = true;
      ratItem(player, ...route);
      return;
    }
    if (SUROK_NPC_IDS.has(npcId)) return surokItem(event);
    if (KING_ROALD_NPC_IDS.has(npcId) && itemId === SUROKS_LETTER_ITEM_ID) {
      event.handled = true;
      interaction.set(player, {});
      startTranscript(api, player, npcId, PAGE, KING_LETTER_VARIANT);
    }
  }

  function operateRing(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_SEALED) {
      interaction.set(player, { ring: "after" });
      startTranscript(api, player, ZAFF_NPC_ID, PAGE, RING_SPENT_VARIANT);
      return;
    }
    const fight = fights.get(player);
    if (fight) {
      if (fight.phase !== "combat" || !fight.king) return;
      // From the message on, though the hit that leaves him on 1 may still be on its way (71635062 ticks 2247-2248).
      if (fight.hinted || fight.king.getHitpoints() < LOW_KING_HITPOINTS) cureKing(player, fight);
      else retreat(player, fight);
      return;
    }
    const location = player.getLocation();
    const distance = (tile) => Math.max(Math.abs(location.getX() - tile.x), Math.abs(location.getY() - tile.y));
    let ring = "far";
    if (location.getZ() !== 0 || distance(VARROCK_CENTRE) > RING_FAR_BLOCKS) ring = "nowhere";
    else if (distance(ZAFF_SHOP_TILE) <= RING_ZAFF_RANGE) ring = "near";
    interaction.set(player, { ring });
    startTranscript(api, player, ZAFF_NPC_ID, PAGE, ZAFF_RING_VARIANT);
  }

  function readBook(player, book) {
    openBook(player, book.title, bookPagesFromSpreads(book.spreads));
  }

  function readSuroksLetter(player) {
    player.setAttribute(READ_LETTER_ATTRIBUTE, 1);
    openLongScroll(player, "", [
      "To My Business Partner,", "", "All is well here, my friend.", "", "I will continue with my work. You do",
      "not need to worry. They suspect", "nothing, the fools! In three days there", "will be a new King in Varrock!",
      "", "Surok Magis",
    ]);
  }

  function readInstructions(player) {
    openLongScroll(player, "Instructions for Beacon Ring", [
      "", "Use this ring when you are ready to summon me", "to your aid. It is a daunting task, yet you must",
      "battle the king to allow me to remove the spell", "from him. When the king is almost dead, use this",
      "ring and I will teleport to your aid. Be warned -", "Though I am skilled with magic, I am no fighter!",
      "Should you summon me too early I will have to", "teleport us out of danger! When our mission is",
      "completed, I will remove the summon ability from", "this ring, but you may keep it for protection.", "", "Zaff",
    ]);
  }

  function readDocument(player, read) {
    interaction.set(player, { read });
    startTranscript(api, player, RAT_NPC_ID, PAGE, READING_VARIANT);
  }

  const READERS = new Map([
    [DIARY_ITEM_ID, (player) => readBook(player, BOOKS.diary)],
    [HISTORY_ITEM_ID, (player) => readBook(player, BOOKS.history)],
    [LETTER_TO_SUROK_ITEM_ID, (player) => player.getPacketSender().sendInterface(LETTER_TO_SUROK_INTERFACE)],
    [SUROKS_LETTER_ITEM_ID, readSuroksLetter],
    [INSTRUCTIONS_ITEM_ID, readInstructions],
    [EMPTY_FOLDER_ITEM_ID, (player) => readDocument(player, "empty")],
    [USED_FOLDER_ITEM_ID, (player) => readDocument(player, "paper")],
    [FULL_FOLDER_ITEM_ID, (player) => readDocument(player, "paper")],
    [PAPER_ITEM_ID, (player) => readDocument(player, "paper")],
  ]);

  function handleItemAction(event) {
    const { player, itemId } = event;
    const option = String(event.option).toLowerCase();
    if (itemId === BEACON_RING_ITEM_ID && option === "operate") {
      event.handled = true;
      operateRing(player);
      return;
    }
    if (option !== "read" || !READERS.has(itemId)) return;
    event.handled = true;
    READERS.get(itemId)(player);
  }

  // ==========================================================================
  // NPC and loc interactions
  // ==========================================================================

  function handleNpcInteraction(event) {
    const { player, npcId, npc } = event;
    if (!WLB_NPC_IDS.has(npcId)) return;
    const click = Number(event.clickType) | 0;
    const option = String(event.definition?.getActions?.()?.[click - 1] ?? "");
    if (option.toLowerCase() !== "talk-to") return;
    if (SUROK_NPC_IDS.has(npcId) && fights.has(player)) {
      event.handled = true;
      interaction.set(player, { talkDuringFight: true });
      startTranscript(api, player, npcId, PAGE, FIGHT_VARIANT, (steps) => steps.filter((step) => step.id === COND_TALK_SUROK_FIGHT), npc);
      return;
    }
    const route = talkRoute(player, npcId, quest.getStage(player));
    if (route) {
      event.handled = true;
      interaction.delete(player);
      startTranscript(api, player, npcId, PAGE, route.variant, route.select, npc);
      return;
    }
    // The cache spells Anna Jones's and the second Surok's option "Talk-To", which the shared
    // transcript player (keyed on "Talk-to") never answers.
    if (option === "Talk-to") return;
    const request = { player, npc, npcId, variant: selectVariant({ npcId, player }) ?? undefined, handled: false };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (request.handled) event.handled = true;
  }

  /** What the dig does on its later ticks. */
  const DIG_STEPS = new Map([
    [9, (player) => {
      player.performAnimation(new Animation(857));
      player.forceChat?.("Hmmm...");
    }],
    [12, (player) => {
      player.performAnimation(new Animation(6102));
      sound(player, 3535);
    }],
    [17, openTunnel],
  ]);

  /** One tick of the dig; it lets go of a player who has died or been moved from the statue. */
  function dig(player, stillThere, tick) {
    if (!digging.has(player)) return;
    if (!stillThere() || player.isTeleportingReturn?.()) {
      digging.delete(player);
      if (!died(player) && !player.isTeleportingReturn?.()) player.getMovementQueue().setBlockMovement(false); // a death or teleport holds them itself
      return;
    }
    DIG_STEPS.get(tick)?.(player);
    if (digging.has(player)) Scenes.later(player, 1, () => dig(player, stillThere, tick + 1));
  }

  /** Digging out the tunnel under the statue (capture ticks 16068-16088). */
  function excavate(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_BRIEFED) {
      startTranscript(api, player, ANNA_NPC_ID, "Anna Jones", "before-what-lies-below-attempting-to-excavate-the-statue");
      return;
    }
    if (!hasBronzePickaxe(player)) {
      startTranscript(api, player, ANNA_NPC_ID, PAGE, ANNA_STOP_VARIANT);
      return;
    }
    if (digging.has(player) || tunnelIsOpen(player)) return;
    digging.add(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    const at = STATUE_SOUND_TILE;
    player.performAnimation(new Animation(625));
    player.getPacketSender().sendAreaSound?.(3526, at.x, at.y, 0, 1, 0, 10);
    const stillThere = aboard(player);
    Scenes.later(player, 1, () => dig(player, stillThere, 1));
  }

  function openTunnel(player) {
    if (!digging.delete(player)) return;
    player.getMovementQueue().setBlockMovement(false);
    player.setAttribute(TUNNEL_ATTRIBUTE, 1);
    sendTunnelBits(player);
    player.sendMessage("The tunnel shudders as you carefully dig away enough of the crumbling rock to make an entrance big enough to climb through.");
    startTranscript(api, player, ANNA_NPC_ID, "Anna Jones", "excavating-the-statue");
  }

  function enterTunnel(player) {
    const stillThere = aboard(player);
    player.performAnimation(new Animation(6103, 20));
    Scenes.later(player, 2, () => {
      if (!stillThere() || player.isTeleportingReturn()) return;
      player.performAnimation(new Animation(65535));
      player.moveTo(new Location(TUNNEL_ENTRY_TILE.x, TUNNEL_ENTRY_TILE.y, TUNNEL_ENTRY_TILE.z));
    });
  }

  function useTunnelPortal(player) {
    const passes = TUNNEL_PASSES.some((itemId) => held(player, itemId)
      || player.getEquipment().contains?.(itemId));
    const attunedHat = TUNNEL_PASSES.includes(HatOfTheEye.attunedTiara(player))
      && [...HatOfTheEye.HAT_IDS].some((itemId) => held(player, itemId)
        || player.getEquipment().contains?.(itemId));
    if (!passes && !attunedHat) {
      player.sendMessage("You need a chaos talisman or a chaos tiara to pass through this portal.");
      return;
    }
    player.moveTo(new Location(CHAOS_MAZE_TILE.x, CHAOS_MAZE_TILE.y, CHAOS_MAZE_TILE.z));
  }

  function searchHistoryBookcase(player) {
    if (quest.getStage(player) < STAGE_BRIEFED || inBank(player, HISTORY_ITEM_ID)) {
      player.sendMessage("You search the bookcase but find nothing of interest.");
      return;
    }
    if (held(player, HISTORY_ITEM_ID)) {
      // rsprox 3222 t1941: the second search finds only the ants.
      player.sendMessage("You see a little family of ants climbing up the spine of a book called 'I Conquered White Wolf Mountain', but nothing else of interest.");
      return;
    }
    if (giveItem(player, HISTORY_ITEM_ID)) player.sendMessage("You find a musty old tome.");
  }

  /** The eastern bookcase: Sin'keth's diary first (rsprox 3222 t950), then its titles (t953). Before the briefing it searches as any bookcase. */
  function searchDiaryBookcase(player) {
    if (quest.getStage(player) < STAGE_BRIEFED) return false;
    // Banked counts as already found, as the history bookcase's banked branch above; no
    // recording searches it with the diary banked.
    if (inBank(player, DIARY_ITEM_ID)) {
      player.sendMessage("You search the bookcase but find nothing of interest.");
      return true;
    }
    if (held(player, DIARY_ITEM_ID)) {
      player.sendMessage("'The King of Varrock and I', 'Moby Richard the Pirate', 'A Series of Catastrophic and Highly Unpredictable Occurrences', 'Found', 'Conan the Librarian'. Nothing here that interests you...");
      return true;
    }
    if (giveItem(player, DIARY_ITEM_ID)) player.sendMessage("You find an old diary.");
    return true;
  }

  function leaveByDoor(player) {
    player.sendMessage("As you touch the door, your hand tingles and room seems to grow dim. You can hear Surok muttering a spell behind you...");
    leaveFight(player, VARROCK_SOUTH_TILE);
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    const resolved = event.definition?.id ?? objectId;
    if (resolved === STATUE_OBJECT_ID) {
      event.handled = true;
      excavate(player);
    } else if (resolved === OPEN_STATUE_OBJECT_ID) {
      event.handled = true;
      enterTunnel(player);
    } else if (objectId === TUNNEL_PORTAL_OBJECT_ID) {
      event.handled = true;
      useTunnelPortal(player);
    } else if (objectId === HISTORY_BOOKCASE_OBJECT_ID) {
      event.handled = true;
      searchHistoryBookcase(player);
    } else if (objectId === DIARY_BOOKCASE_OBJECT_ID) {
      if (searchDiaryBookcase(player)) event.handled = true;
    } else if (objectId === FIGHT_DOOR_OBJECT_ID && fights.has(player)) {
      event.handled = true;
      leaveByDoor(player);
    }
  }

  // ==========================================================================
  // Deaths, login, rewards and the journal
  // ==========================================================================

  /** The quest owns this guaranteed page; keep the generated Outlaw row from adding another. */
  function withholdTablePaper(request) {
    if (OUTLAW_NPC_IDS.has(request.npcId) && request.itemId === PAPER_ITEM_ID) request.allowed = false;
  }

  /** Each outlaw drops one page until the folder and inventory together have five. */
  function handleNpcDeath(event) {
    const { killer, npc, npcId } = event;
    if (!OUTLAW_NPC_IDS.has(npcId) || !isPlayer(killer) || !npc) return;
    if (quest.getStage(killer) !== STAGE_STARTED) return;
    if (papersInFolder(killer) + killer.getInventory().getAmount(PAPER_ITEM_ID) >= PAPERS_NEEDED) return;
    const location = npc.getLocation?.() ?? npc.getSpawnLocation?.();
    if (!location) return;
    api.getItemOnGroundManager().registerLocation(killer, new Item(PAPER_ITEM_ID, 1), location, npc.getPrivateArea?.());
    killer.sendMessage(RAT_PAPER_DROP_MESSAGE);
  }

  function handleLogin({ player }) {
    migrateStages(player);
    player.getPacketSender().sendVarbit(VARBIT_FOLDER_CHECK, papersInFolder(player));
    sendTunnelBits(player);
    sendSurokVis(player);
  }

  function grantRewards(player) {
    player.getSkillManager().addExperiences(Skill.RUNECRAFTING, 8000);
    player.getSkillManager().addExperiences(Skill.DEFENCE, 2000);
  }

  const JOURNAL = [
    [STAGE_SEALED, ["Zaff cured King Roald and sealed Surok in the library.", "",
      "I should report back to <col=800000>Rat Burgiss</col> for my reward."]],
    [STAGE_ARREST, ["Zaff gave me a <col=800000>beacon ring</col> and instructions.", "",
      "I should arrest <col=800000>Surok Magis</col>. When <col=800000>King Roald</col> is nearly",
      "defeated I must use the ring to summon Zaff."]],
    [STAGE_SEE_ZAFF, ["Rat is the commander of the Varrock Palace Secret Guard.", "",
      "I should visit <col=800000>Zaff</col> at his staff shop in Varrock."]],
    [STAGE_SUROK_LETTER, ["Surok gave me a letter for Rat.", "",
      "I should take it to <col=800000>Rat Burgiss</col>, south of Varrock."]],
    [STAGE_BRIEFED, ["Surok gave me a wand and Sin'keth's diary.", "",
      "I need to use the wand on the <col=800000>Chaos Altar</col> with 15",
      "<col=800000>chaos runes</col>, then bring it and a <col=800000>bowl</col> to Surok."]],
    [STAGE_LETTER_GIVEN, ["I should take Rat's letter to <col=800000>Surok Magis</col> in the",
      "<col=800000>Varrock Palace Library</col>."]],
    [STAGE_PAGES_RETURNED, ["I should speak to <col=800000>Rat Burgiss</col> again."]],
  ];

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Rat Burgiss asked me to recover his papers from the outlaws.</str>",
        "<str>I carried letters between him and Surok Magis.</str>",
        "<str>With Zaff's help I cured King Roald and sealed Surok in the library.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_PAGES_RETURNED) {
      const lines = JOURNAL.find(([minimum]) => stage >= minimum)?.[1] ?? [];
      return ["<str>Rat Burgiss asked me to recover his papers from the outlaws.</str>", "", ...lines];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<col=800000>Rat Burgiss</col> asked me to recover his papers.",
        "",
        "I need to kill <col=800000>outlaws</col> in their camp north-west of",
        "Varrock and put the pages they drop into <col=800000>Rat's folder</col>.",
        `I have collected ${papersInFolder(player)}/${PAPERS_NEEDED} pages.`,
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Rat Burgiss</col>,",
      "south of <col=800000>Varrock</col>.",
      "",
      "I need level 35 Runecraft and to have completed <col=800000>Rune</col>",
      "<col=800000>Mysteries</col>.",
    ];
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  quest = registerQuest(api, {
    key: QUEST_KEY,
    name: "What Lies Below",
    varpId: VARP_SUROK_MAIN,
    varbitId: VARBIT_SUROK_QUEST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.RUNECRAFTING.getIndex(), amount: 8000, label: "Runecraft" },
      { skillId: Skill.DEFENCE.getIndex(), amount: 2000, label: "Defence" },
    ],
    // Zaff hands the ring out during the quest; the scroll only lists it.
    rewardItemLabel: "A Beacon Ring",
    scrollItemId: BEACON_RING_ITEM_ID,
    scrollItemZoom: 400, // 3250b988 tick 17373
    scrollItemPosition: [78, 128],
    buildJournal,
    onReward: grantRewards,
  });

  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, 0);
  api.persistAttribute(PAPERS_ATTRIBUTE, 0);
  api.persistAttribute(TUNNEL_ATTRIBUTE, 0);
  api.persistAttribute(READ_LETTER_ATTRIBUTE, 0);
  api.persistAttribute(FAILED_ATTRIBUTE, 0);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction(handleNpcInteraction);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:menu", handleDialogueMenu);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemAction(handleItemAction);
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcDeath(handleNpcDeath);
  api.onCustomEvent("npc-drops:quest-item", withholdTablePaper);
  api.onCustomEvent("player:world-input", protectSceneInput);
  api.onCustomEvent("player:movement-input", protectSceneKeyboard);
  api.onCustomEvent("player:interaction-stop", resumeSceneWalk);
  api.onCustomEvent("interface:closed", handleInterfaceClosed);
  api.onNpcBeforeDeath(handleNpcBeforeDeath);
  api.onNpcHitModify(handleNpcHitModify);
  api.onCustomEvent("combat:hit-queued", handleHitQueued);
  api.onCustomEvent("combat:damage-apply", handleDamageApply);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(handlePlayerDeath);
};
