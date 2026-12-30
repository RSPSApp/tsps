/**
 * The Queen of Thieves (members).
 *
 * Words come from the "The Queen of Thieves" transcript page; this plugin supplies
 * the variant selector for Tomas Lawry (7904), Robert O'Reilly (7905), Devan Rutter
 * (7906), the Queen of Thieves (7908) and the poor-looking locals (6982-6985/7923),
 * the prose-condition answers, the start, the stew hand-in, the sewers manhole
 * and Warrens tent doorway, the non-combat murder of Conrad King (7907, "Murder"
 * option -> "Brutally."/"Softly." choice, no combat), the Councillor Hughes chest,
 * the letter hand-in and the Lady Shauna reward.
 *
 * Timings, messages, sounds and varbit values marked "capture" are from RSProx
 * capture 106155 (revision 242, 11 November 2026), a full run of the quest; tick
 * numbers are that capture's.
 *
 * Stages (varp 1672 "piscquest_main", varbit 6037 "piscquest" bits 0-5; the same
 * varp holds 6038 "piscquest_reward", 6039 "piscquest_favour", 12143
 * "sophia_hughes_vis", 12144 "tomas_lawry_location" and 12145
 * "piscquest_queen_vis"):
 *   0 not started, 1 Tomas accepted, 2 locals named Robert, 3 Robert asked for
 *   stew, 4 stew given (Warrens known), 5 Devan's task (kill Conrad King),
 *   6 Conrad killed, 7 queen impressed (go in), 8 queen revealed (search
 *   Hughes), 9 letter found, 10 letter handed to Tomas, 11 complete.
 * The durable stages above keep their old saves' meaning, but they are not the
 * values the cache reads. Live's varbit 6037 runs 1, 3, 4, 5, 6 ... 13 (capture
 * ticks 3738-4759; 2 is the locals' hint, which the recorded run skipped), and the
 * cache keys on it: Conrad's map NPC (7928) only shows at 6, Tomas's (7926) hides
 * at 13, quest DB row 113 completes at 13. stageWireValue maps the durable
 * stages: 5->6, 6->7, 7->8, 8->10, 9->11, 10->12, 11->13; 0-4 are unchanged.
 * Live's 5 (first climb down the manhole, tick 3842) and 9 (the Queen names
 * herself, tick 4193) are saved as flags beside the durable stage, so old saves
 * need no migration.
 * Varbit 6039 "piscquest_favour" is deliberately NOT set: the wiki's 10 January
 * 2024 change removed Kourend favour, and the capture's completion leaves it 0.
 *
 * Requirements (wiki): Client of Kourend complete, 20 Thieving, required to
 * start (not boostable). Rewards (wiki): 1 Quest point, 2,000 Thieving XP,
 * 2,000 coins, The Fisher's Flute (21764) page for Kharedst's memoirs, and the
 * Port Piscarilius graceful recolour.
 *
 * Source: https://oldschool.runescape.wiki/w/The_Queen_of_Thieves (+ quick guide).
 *
 * The cache map already places transform parents for Tomas, Conrad and the
 * Queen; the plugin does not add duplicate static children. The Hughes chest is
 * the map's own loc 10084, which the cache shows as "Picklock" (41760) for
 * everyone until A Kingdom Divided's varbit moves it on.
 * The letter-reading interface remains unimplemented.
 */
module.exports = function registerQueenOfThievesQuest(api) {
  const {
    Skill,
    Location,
    GameObject,
    MapObjects,
    ObjectManager,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    Animation,
    ChatType,
    TaskManager,
    CountdownTask,
    Task,
    TimedObjectReplacementTask,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");
  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  const { afterArrival, ignoreInputWhenDue } = require("../../objects/ArriveDelay");

  const PAGE = "The Queen of Thieves";

  const VARP_PISCQUEST = 1672; // piscquest_main
  const VARBIT_PISCQUEST_STAGE = 6037; // piscquest, bits 0-5
  const VARBIT_QUEEN_VISIBLE = 12145; // piscquest_queen_vis
  const VARBIT_MEMOIR_PAGE_ADDED = 7921; // kourend_diary_pisc_teleport
  const VARBIT_PISCQUEST_REWARD = 6038; // piscquest_reward, bit 6
  // Set with the reward (capture tick 4759: varp 1672 gains 256, 512 and 64): the map's Sophia
  // Hughes (7930) shows at 1, and Tomas leaves the bank for the castle (7927 shows at 1).
  const VARBIT_SOPHIA_HUGHES_VISIBLE = 12143; // sophia_hughes_vis, bit 8
  const VARBIT_TOMAS_LOCATION = 12144; // tomas_lawry_location, bits 9-11
  const TOMAS_AT_CASTLE = 1;
  // 6039 piscquest_favour: unused, Kourend favour was removed in January 2024.

  const THIEVING_REQUIREMENT = 20;
  const THIEVING_XP = 2000;
  const COINS_REWARD = 2000;
  const CLIENT_OF_KOUREND_KEY = "client_of_kourend";
  const KINGDOM_DIVIDED_HOUSES_STAGE = 110;

  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 1;
  const STAGE_ASKED_LOCALS = 2;
  const STAGE_TOLD_STEW = 3;
  const STAGE_STEW_GIVEN = 4;
  const STAGE_CONRAD_TASK = 5;
  const STAGE_CONRAD_KILLED = 6;
  const STAGE_QUEEN_VIS = 7;
  const STAGE_QUEEN_REVEALED = 8;
  const STAGE_LETTER_FOUND = 9;
  const STAGE_LETTER_GIVEN = 10;
  const STAGE_COMPLETE = 11;

  // Varbit 6037 as live sends it (capture). The cache's completion threshold is 13
  // (quest DB row 113, script 4029).
  const WIRE_IN_WARRENS = 5;
  const WIRE_CONRAD_TASK = 6;
  const WIRE_CONRAD_KILLED = 7;
  const WIRE_QUEEN_VIS = 8;
  const WIRE_QUEEN_NAMED = 9;
  const WIRE_QUEEN_REVEALED = 10;
  const WIRE_LETTER_FOUND = 11;
  const WIRE_LETTER_GIVEN = 12;
  const WIRE_COMPLETE = 13;

  /** Saved beside the stage: the player has climbed down into the Warrens (live's 5, at durable stage 4). */
  const WARRENS_ENTERED_ATTRIBUTE = "the-queen-of-thieves:warrens-entered";
  /** Saved beside the stage: the Queen has named herself but not finished (live's 9, at durable stage 7). */
  const QUEEN_NAMED_ATTRIBUTE = "the-queen-of-thieves:queen-named";

  const flagged = (player, key) => !!player && Number(player.getAttribute(key)) === 1;

  /** Durable stage (old saves keep their meaning) -> the varbit value live sends. */
  function stageWireValue(stage, player) {
    if (stage >= STAGE_COMPLETE) return WIRE_COMPLETE;
    if (stage === STAGE_LETTER_GIVEN) return WIRE_LETTER_GIVEN;
    if (stage === STAGE_LETTER_FOUND) return WIRE_LETTER_FOUND;
    if (stage === STAGE_QUEEN_REVEALED) return WIRE_QUEEN_REVEALED;
    if (stage === STAGE_QUEEN_VIS) return flagged(player, QUEEN_NAMED_ATTRIBUTE) ? WIRE_QUEEN_NAMED : WIRE_QUEEN_VIS;
    if (stage === STAGE_CONRAD_KILLED) return WIRE_CONRAD_KILLED;
    if (stage === STAGE_CONRAD_TASK) return WIRE_CONRAD_TASK;
    if (stage === STAGE_STEW_GIVEN && flagged(player, WARRENS_ENTERED_ATTRIBUTE)) return WIRE_IN_WARRENS;
    return stage; // 0-4 are live's own values
  }

  /** Sets one of the two flags above and resends the varbit it changes. */
  function raiseFlag(player, key) {
    if (flagged(player, key)) return;
    player.setAttribute(key, 1);
    player.getPacketSender().sendVarbit(VARBIT_PISCQUEST_STAGE, stageWireValue(quest.getStage(player), player));
    syncAppearance(player);
    refreshQuestList(player);
  }

  const TOMAS_LAWRY_NPC_ID = NpcIdentifiers.TOMAS_LAWRY; // 7904
  const ROBERT_OREILLY_NPC_ID = NpcIdentifiers.ROBERT_OREILLY; // 7905
  const DEVAN_RUTTER_NPC_ID = NpcIdentifiers.DEVAN_RUTTER; // 7906
  const CONRAD_KING_NPC_ID = NpcIdentifiers.CONRAD_KING; // 7907
  const LADY_SHAUNA_NPC_ID = NpcIdentifiers.LADY_SHAUNA_PISCARILIUS; // 7909
  const THE_QUEEN_OF_THIEVES_NPC_ID = NpcIdentifiers.THE_QUEEN_OF_THIEVES; // 7908
  const POOR_LOOKING_NPC_IDS = new Set([
    NpcIdentifiers.POOR_LOOKING_MAN, // 6982
    NpcIdentifiers.POOR_LOOKING_MAN_2, // 6983
    NpcIdentifiers.POOR_LOOKING_WOMAN, // 6984
    NpcIdentifiers.POOR_LOOKING_WOMAN_2, // 6985
    NpcIdentifiers.POOR_LOOKING_WOMAN_3, // 7923
  ]);

  /** The speaker of a poor looking man's or woman's lines on the transcript page. */
  const POOR_LOOKING_SPEAKER = "Poor looking man/woman";

  const STEW_ITEM_ID = ItemIdentifiers.STEW; // 2003
  const STEW_ITEM_ID_2 = ItemIdentifiers.STEW_2; // 2004
  const LETTER_ITEM_ID = ItemIdentifiers.LETTER_7; // 21774 Letter (The Queen of Thieves)
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const FISHERS_FLUTE_ITEM_ID = ItemIdentifiers.THE_FISHERS_FLUTE; // 21764

  const MANHOLE_CLOSED_OBJECT_ID = ObjectIdentifiers.MANHOLE_7; // 31706 piscquest_manhole_closed
  const MANHOLE_OPEN_OBJECT_ID = ObjectIdentifiers.MANHOLE_8; // 31707 piscquest_manhole_open
  const MANHOLE_LADDER_OBJECT_ID = ObjectIdentifiers.LADDER_367; // 31708 piscquest_manhole_ladder
  const TENT_DOOR_OBJECT_ID = ObjectIdentifiers.DOORWAY_10; // 31709 piscquest_tentdoor
  // The map's chest in Councillor Hughes' house: a multiloc on A Kingdom Divided's varbit 12296
  // whose first nine forms are 41760 "Picklock". The click arrives with the map id (capture tick
  // 4449: OpLoc 10084, op 1).
  const HUGHES_CHEST_OBJECT_ID = 10084;
  const CHEST_OPEN_OBJECT_ID = ObjectIdentifiers.CHEST_110; // 31711, the open chest live shows for two ticks
  const CHEST_PICKLOCK_OPTION = "picklock";
  const CHEST_TILE = { x: 1681, y: 3677, z: 1 };
  // The placed 10084 chest is shape 10 rotation 0 (dump:loc; the capture's LocAddChange agrees).
  const CHEST_TYPE = 10;
  const CHEST_FACE = 0;
  /**
   * The one-click picklock, in ticks from human_lockedchest (537) and "You attempt to picklock the
   * chest.": two on "You manage to unlock the chest." and synth 52; two more human_openchest (536),
   * "You steal an important looking letter.", the letter, varbit 11 and the open chest; synth 51
   * (delay 15) a tick later; the closed chest back a tick after that, and the player is free. The
   * attempt waits live's arrive delay (../../objects/ArriveDelay.js): two ticks after the last step
   * (capture ticks 4450-4452), at once for a player already there (rsprox.com 186dbc79 tick 2284).
   * The busy varbit goes on with the attempt after a walk, a tick later without one, and off as the
   * chest closes (217b60fc ticks 1044-1050, 186dbc79 ticks 2285-2290).
   */
  const PICKLOCK = {
    attemptAnimation: 537, attemptMessage: "You attempt to picklock the chest.",
    unlockTicks: 2, unlockMessage: "You manage to unlock the chest.", unlockSound: 52,
    stealTicks: 4, stealAnimation: 536, stealMessage: "You steal an important looking letter.",
    openSoundTicks: 5, openSound: 51, openSoundDelay: 15,
    openForTicks: 2,
    freeTicks: 6,
    // The lock can hold: the player is free again at once (rsprox 242/920019 ticks 2277-2279, 243/920669 ticks 1642-1644).
    // Two of the seven recorded tries, at Thieving 30 to 66; whether the level counts is unknown.
    failMessage: "You fail to picklock the chest.", failSound: 2402, tries: 7, failures: 2,
  };
  const BUSY_VARBIT = 12393; // busy

  const MANHOLE_TILE = { x: 1813, y: 3745, z: 0 };
  // Capture ticks 3994 and 4324: the ladder puts the player west of the manhole.
  const MANHOLE_SURFACE_LANDING = { x: 1812, y: 3745, z: 0 };
  // Capture ticks 3843 and 4076: down the manhole lands on the ladder's own tile.
  const WARRENS_LANDING = { x: 1813, y: 10145, z: 0 };
  const MANHOLE_OPEN_MESSAGE = "You pull back the cover from over the manhole."; // capture tick 3839
  const MANHOLE_OPEN_SOUND = 54;
  const MANHOLE_DOWN_MESSAGE = "You climb down through the manhole."; // capture tick 3842
  const LADDER_UP_MESSAGE = "You climb up the ladder."; // capture tick 3993
  // The doorway is on the tent's south edge: the player stands on its tile outside and one tile
  // north of it inside (capture ticks 4119-4124 going in, 4275-4276 coming out).
  const TENT_DOOR_TILE = { x: 1765, y: 10149, z: 0 };
  const TENT_ENTER_MESSAGE = "You enter the tent.";
  const TENT_EXIT_MESSAGE = "You exit the tent.";
  // Where the Queen stands (capture: NPC 7929 at 1764,10158).
  const QUEEN_TILE = { x: 1764, y: 10158, z: 0 };
  const QUEEN_EARSHOT_TILES = 10;

  /**
   * Conrad's murder (capture ticks 4035-4040): the box without a continue; a tick later
   * human_unarmedpunch (422) and synth 2566; a tick later Conrad's human_death (836), his shout
   * and synth 512; varbit 7 four ticks after the box, which takes him off the map; the box
   * again with its continue a tick after that.
   */
  const MURDER = {
    punchTicks: 1, punchAnimation: 422, punchSound: 2566,
    deathTicks: 2, deathAnimation: 836, deathSound: 512,
    stageTicks: 4, boxTicks: 5,
  };
  // The Wiki's four (Conrad King, Trivia), with the capture's wording for the one it recorded: "Oh wow!" (rsprox
  // 243/923730, line 14576), not the Wiki's "Oh, wow!".
  const CONRAD_LAST_WORDS = ["I'm coming Elizabeth!", "Here I go!", "Not like this!", "Oh wow!"];
  const COMPLETION_JINGLE = 152; // capture tick 4759
  // The scroll shows the letter, placed by if_setposition (capture tick 4759).
  const SCROLL_ITEM_POSITION = [78, 128];
  const REWARD_TEXT = ["1 Quest Point", "2,000 Coins", "2,000 Thieving XP", "A Memoir Page"];
  const FAREWELL_LINE = "Why are you still here?";
  // Her own page, for what follows that line.
  const SHAUNA_PAGE = "Lady Shauna Piscarilius";
  const SHAUNA_MENU_VARIANT = "standard-dialogue";

  // Variant keys on the "The Queen of Thieves" page.
  const TOMAS_START_VARIANT = "a-bit-of-tomas-and-lawry-talking-to-tomas";
  const TOMAS_DURING_VARIANT = "a-bit-of-tomas-and-lawry-talking-to-tomas-again";
  const TOMAS_LETTER_VARIANT = "bringing-down-the-law-ry-returning-to-tomas";
  const TOMAS_AFTER_VARIANT = "bringing-down-the-law-ry-returning-to-tomas-talking-to-tomas-again";
  const POOR_LOOKING_FIRST_VARIANT = "questioning-the-locals-talking-to-the-poor-looking-man-woman";
  const POOR_LOOKING_AGAIN_VARIANT = "questioning-the-locals-talking-to-the-poor-looking-man-woman-again";
  const ROBERT_PREFIX = "i-ll-stew-over-it-talking-to-robert";
  const ROBERT_FIRST_VARIANT = ROBERT_PREFIX;
  const ROBERT_OWN_PAGE = { page: "Robert O'Reilly", variant: "after-queen-of-thieves" };
  const ROBERT_AGAIN_VARIANT = `${ROBERT_PREFIX}-again-before-giving-him-stew`;
  const ROBERT_AFTER_VARIANT = `${ROBERT_PREFIX}-again-after-giving-him-stew`;
  const DEVAN_PREFIX = "stewing-in-the-sewers-talking-to-devan";
  const DEVAN_FIRST_VARIANT = DEVAN_PREFIX;
  const DEVAN_AGAIN_VARIANT = `${DEVAN_PREFIX}-again`;
  const DEVAN_RETURN_VARIANT = "revelation-of-a-redhead-returning-to-devan";
  const DEVAN_AFTER_VARIANT = "revelation-of-a-redhead-talking-to-devan-again";
  const CONRAD_KILL_VARIANT = "revelation-of-a-redhead-killing-conrad-king";
  const QUEEN_REVEAL_VARIANT = "revelation-of-a-redhead-talking-to-the-queen-of-thieves";
  const QUEEN_INTERRUPTED_VARIANT = "revelation-of-a-redhead-interrupting-the-queen-of-thieves-after-she-reveals-who-she-is";
  const QUEEN_AGAIN_VARIANT = "revelation-of-a-redhead-talking-to-the-queen-of-thieves-again";
  const QUEEN_REWARD_VARIANT = "bringing-down-the-law-ry-returning-to-lady-piscarilius";

  // Prose-condition step ids on the "The Queen of Thieves" page.
  const NO_REQUIREMENTS_STEP_IDS = new Set(["3yrKMF", "vvd2A9"]);
  const HAS_REQUIREMENTS_STEP_IDS = new Set(["iIjtNv", "uYbU9d"]);
  const NO_STEW_STEP_IDS = new Set(["T-CKQt", "16-sWy"]);
  const HAS_STEW_STEP_IDS = new Set(["3xoB3Z", "QqVuJ4"]);
  // Action/message step ids.
  const STEW_GIVEN_MESSAGE_ID = "SuV2zA"; // "You give Robert O'Reilly some stew."
  // Brutal / "softly" murder.
  const CONRAD_KILLED_MESSAGE_IDS = new Set(["We79QI", "bjKEMf"]);
  const LETTER_TAKEN_MESSAGE_ID = "CI6IE4"; // "Tomas takes the letter."
  const QUEST_COMPLETE_ACTION_ID = "4FEXH_"; // "Congratulations! Quest complete!"

  let quest;
  /** Players in the middle of the picklock or the murder: a second click does nothing. */
  const busy = new WeakSet();
  /** Players Devan is letting into the tent once his line is continued. */
  const enteringTent = new WeakSet();
  /** Players whose completion scroll is up: closing it brings Lady Shauna's last line. */
  const awaitingFarewell = new WeakSet();

  const spam = (player, text) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  const later = (player, ticks, run) => TaskManager.submit(new CountdownTask(player, ticks, run));

  /** Adds `run` to a dialogue step's `before` or `after`, keeping one another handler set. */
  function chain(event, key, run) {
    const previous = event[key];
    event[key] = () => {
      previous?.();
      run();
    };
  }

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const hasStew = (player) => held(player, STEW_ITEM_ID) || held(player, STEW_ITEM_ID_2);
  const hasLetter = (player) => held(player, LETTER_ITEM_ID);

  // The chat animation live sends with each line, by speaker and words: five public rsprox.com recordings
  // (docs/quests/the-queen-of-thieves/README.md), which agree on every line they show. A line repeated in a talk
  // none of them shows gets the same head there (inferred).
  const CHATHEADS = require("../data/queen-of-thieves-chatheads.json");

  /** Only for this quest's page: the player says "Hello." or "Okay." with another head elsewhere. */
  function recordedHead({ playing, step, definition }) {
    if (playing?.page !== PAGE) return undefined;
    if (typeof step.player === "string") return CHATHEADS.player[step.player];
    return CHATHEADS[step.speaker ?? definition?.getName?.()]?.[step.npc ?? step.text];
  }

  function takeStew(player) {
    if (held(player, STEW_ITEM_ID)) {
      player.getInventory().deleteNumber(STEW_ITEM_ID, 1);
    } else {
      player.getInventory().deleteNumber(STEW_ITEM_ID_2, 1);
    }
  }

  function clientOfKourendComplete(player) {
    const request = { player, key: CLIENT_OF_KOUREND_KEY, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    if (typeof request.complete === "boolean") return request.complete;
    return Number(player.getAttribute(`quest.${CLIENT_OF_KOUREND_KEY}.stage`)) >= 2;
  }

  function meetsRequirements(player) {
    return (
      player.getSkillManager().getMaxLevel(Skill.THIEVING) >= THIEVING_REQUIREMENT &&
      clientOfKourendComplete(player)
    );
  }

  function advance(player, stage) {
    if (quest.getStage(player) < stage) quest.setStage(player, stage);
  }

  /** Which transcript variant each quest NPC plays, by stage. */
  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === TOMAS_LAWRY_NPC_ID || npcId === 7926 || npcId === 7927) {
      if (quest.isComplete(player)) {
        // At the castle now: his own page's after-quest talk (Transcript:Tomas Lawry), not the
        // bank farewell. Once A Kingdom Divided is done his ruined talk there is that quest's.
        const akd = { player, key: "a_kingdom_divided", complete: null };
        api.emitCustomEvent("quest:is-complete", akd);
        if (akd.complete === true) return null;
        return { page: "Tomas Lawry", variant: "after-the-queen-of-thieves-and-before-a-kingdom-divided" };
      }
      if (npcId !== TOMAS_LAWRY_NPC_ID) return null;
      if (stage >= STAGE_LETTER_GIVEN) return TOMAS_AFTER_VARIANT;
      if (stage >= STAGE_LETTER_FOUND && hasLetter(player)) return TOMAS_LETTER_VARIANT;
      if (stage >= STAGE_STARTED) return TOMAS_DURING_VARIANT;
      return TOMAS_START_VARIANT;
    }
    if (npcId === ROBERT_OREILLY_NPC_ID) {
      if (quest.isComplete(player)) return null; // "Robert O'Reilly" post-quest page
      // Before the quest he has nothing to sell: his own page's brush-off, not the stew talk.
      if (stage < STAGE_STARTED) return ROBERT_OWN_PAGE;
      if (stage >= STAGE_STEW_GIVEN) return ROBERT_AFTER_VARIANT;
      if (stage >= STAGE_TOLD_STEW) return ROBERT_AGAIN_VARIANT;
      return ROBERT_FIRST_VARIANT;
    }
    if (npcId === DEVAN_RUTTER_NPC_ID) {
      if (quest.isComplete(player)) return null; // "Devan Rutter" post-quest page
      if (stage >= STAGE_QUEEN_VIS) return DEVAN_AFTER_VARIANT;
      if (stage >= STAGE_CONRAD_KILLED) return DEVAN_RETURN_VARIANT;
      if (stage >= STAGE_CONRAD_TASK) return DEVAN_AGAIN_VARIANT;
      return DEVAN_FIRST_VARIANT;
    }
    if (npcId === THE_QUEEN_OF_THIEVES_NPC_ID || npcId === LADY_SHAUNA_NPC_ID) {
      if (quest.isComplete(player)) return lostMemoirPage(player)
        ? { page: "Lady Shauna Piscarilius", variant: "if-the-player-lost-the-memoir-page-before-using-it-on-the-memoir" } : null; // Lady Shauna's standard dialogue
      if (stage >= STAGE_LETTER_GIVEN) return QUEEN_REWARD_VARIANT;
      if (stage >= STAGE_QUEEN_REVEALED) return QUEEN_AGAIN_VARIANT;
      if (stage === STAGE_QUEEN_VIS) {
        return flagged(player, QUEEN_NAMED_ATTRIBUTE) ? QUEEN_INTERRUPTED_VARIANT : QUEEN_REVEAL_VARIANT;
      }
      return QUEEN_AGAIN_VARIANT; // no dedicated pre-task variant in the transcript
    }
    return null;
  }

  /** Answer the start-requirement and stew prose conditions. */
  function answerCondition({ player, stepId }) {
    if (NO_REQUIREMENTS_STEP_IDS.has(stepId)) return !meetsRequirements(player);
    if (HAS_REQUIREMENTS_STEP_IDS.has(stepId)) return meetsRequirements(player);
    if (NO_STEW_STEP_IDS.has(stepId)) return !hasStew(player);
    if (HAS_STEW_STEP_IDS.has(stepId)) return hasStew(player);
    return null;
  }

  /**
   * Stage changes on the line live makes them on. The event arrives as the conversation is
   * built, so each change waits in the line's `before`, which runs as the line comes up.
   */
  function handleDialogueLine(event) {
    const text = String(event.text ?? "");
    const player = event.player;
    event.expression = recordedHead(event) ?? event.expression;
    const queen = [THE_QUEEN_OF_THIEVES_NPC_ID, LADY_SHAUNA_NPC_ID].includes(event.npcId);
    if (queen && text === "Looking for your reward, idiot? Take it and get lost." && lostMemoirPage(player)) {
      chain(event, "after", () => {
        if (!lostMemoirPage(player)) return;
        if (player.getInventory().getFreeSlots() < 1) {
          player.sendMessage("You need a free inventory space.");
          return;
        }
        player.getInventory().adds(FISHERS_FLUTE_ITEM_ID, 1);
      });
    }
    if (event.npcId === TOMAS_LAWRY_NPC_ID) {
      // Live starts the quest on this line, once "Absolutely." is continued, not on "Yes." (rsprox.com 217b60fc
      // ticks 342-345, and four more recordings).
      if (/^Excellent\. The Saviours of Kourend must have their headquarters somewhere nearby\./.test(text)) {
        chain(event, "before", () => {
          if (quest.getStage(player) !== STAGE_NOT_STARTED || !meetsRequirements(player)) return;
          quest.setStage(player, STAGE_STARTED);
          player.sendMessage(questStartMessage(player, PAGE));
        });
      }
      return;
    }
    if (POOR_LOOKING_NPC_IDS.has(event.npcId)) {
      // The transcript's one label for both; live names the one spoken to ("Poor looking woman", 217b60fc tick 383).
      if (event.step?.speaker === POOR_LOOKING_SPEAKER) event.speakerName = event.definition.getName();
      // Live: varbit 2 as Robert is named (217b60fc tick 393, d1745173 tick 419), not on Talk-to.
      if (/^However, word on the streets is that Robert O'Reilly/.test(text)) {
        chain(event, "before", () => {
          if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_ASKED_LOCALS);
        });
      }
      return;
    }
    if (event.npcId === ROBERT_OREILLY_NPC_ID) {
      // Capture tick 3783: varbit 3 as Robert names his price, stew in the inventory or not.
      if (/Bring me a nice stew/i.test(text)) {
        chain(event, "before", () => {
          const stage = quest.getStage(player);
          if (stage === STAGE_STARTED || stage === STAGE_ASKED_LOCALS) quest.setStage(player, STAGE_TOLD_STEW);
        });
      }
      return;
    }
    if (event.npcId === DEVAN_RUTTER_NPC_ID) {
      // Both answers name Conrad: "Good. You'll find..." (capture tick 3949) and, after "I don't
      // think I can do it.", "If you change your mind, you'll find..." (Wiki). Either way Conrad
      // is there to be found, so both set the task; only from Robert's directions.
      if (/you'll find Conrad King south of the Piscarilius Foodhall/i.test(text)) {
        chain(event, "before", () => {
          if (quest.getStage(player) === STAGE_STEW_GIVEN) quest.setStage(player, STAGE_CONRAD_TASK);
        });
        return;
      }
      if (/queen is impressed/i.test(text)) {
        // Capture tick 4120, on the line itself.
        chain(event, "before", () => {
          if (quest.getStage(player) === STAGE_CONRAD_KILLED) quest.setStage(player, STAGE_QUEEN_VIS);
        });
        // From the doorway he lets the player in as the line is continued (tick 4124).
        if (enteringTent.has(player)) {
          chain(event, "after", () => {
            if (!enteringTent.delete(player)) return;
            if (quest.getStage(player) >= STAGE_QUEEN_VIS && atTentDoor(player)) passTentDoor(player, true);
          });
        }
      }
      return;
    }
    if (!queen) return;
    if (text === FAREWELL_LINE && event.playing?.page === PAGE) {
      chain(event, "after", () => startTranscript(api, player, LADY_SHAUNA_NPC_ID, SHAUNA_PAGE, SHAUNA_MENU_VARIANT,
        (steps) => steps.slice(steps.findIndex((step) => step.type === "choice"))));
      return;
    }
    if (/^Okay, you've got my attention\./.test(text)) {
      // Capture tick 4193: varbit 9 and piscquest_queen_vis 1 on the player's line; the next
      // line is Lady Shauna's.
      chain(event, "before", () => {
        if (quest.getStage(player) === STAGE_QUEEN_VIS) raiseFlag(player, QUEEN_NAMED_ATTRIBUTE);
      });
      return;
    }
    if (/^Once you have the evidence/.test(text)) {
      // Capture tick 4260: varbit 10 two lines before she is done.
      chain(event, "before", () => {
        if (quest.getStage(player) === STAGE_QUEEN_VIS) quest.setStage(player, STAGE_QUEEN_REVEALED);
      });
    }
  }

  /** Wiki message/action steps that hand items over or finish the quest. */
  function handleDialogueAction(event) {
    const { player, stepId } = event;
    if (stepId === STEW_GIVEN_MESSAGE_ID) {
      const stage = quest.getStage(player);
      if (!hasStew(player) || stage < STAGE_STARTED || stage >= STAGE_STEW_GIVEN) return;
      // Capture tick 3804: the stew goes, varbit 4, and the words are an object box of the stew.
      event.box = { items: [STEW_ITEM_ID] };
      takeStew(player);
      advance(player, STAGE_STEW_GIVEN);
      return;
    }
    if (CONRAD_KILLED_MESSAGE_IDS.has(stepId)) {
      murder(event);
      return;
    }
    if (stepId === LETTER_TAKEN_MESSAGE_ID) {
      if (!hasLetter(player)) return;
      // Capture tick 4615: the letter goes, varbit 12, in an object box of the letter.
      event.box = { items: [LETTER_ITEM_ID] };
      player.getInventory().deleteNumber(LETTER_ITEM_ID, 1);
      advance(player, STAGE_LETTER_GIVEN);
      return;
    }
    if (stepId === QUEST_COMPLETE_ACTION_ID) {
      event.handled = true;
      // Capture tick 4759: the chatbox closes for the scroll; her last line waits for it to close.
      event.end = true;
      if (quest.getStage(player) < STAGE_LETTER_GIVEN || quest.isComplete(player)) return;
      awaitingFarewell.add(player);
      quest.complete(player);
    }
  }

  const near = (player, tile, distance) => {
    const at = player.getLocation();
    return at.getZ() === tile.z && Math.max(Math.abs(at.getX() - tile.x), Math.abs(at.getY() - tile.y)) <= distance;
  };

  /**
   * Closing the completion scroll beside Lady Shauna brings "Why are you still here?" (capture tick 4763). Continuing
   * it opens her usual menu, without its "What do you want?" (rsprox.com 217b60fc tick 1306, d1745173 tick 1240).
   */
  function closeCompletedScroll({ player }) {
    if (!awaitingFarewell.delete(player)) return;
    if (!near(player, QUEEN_TILE, QUEEN_EARSHOT_TILES)) return;
    startTranscript(api, player, LADY_SHAUNA_NPC_ID, PAGE, QUEEN_REWARD_VARIANT,
      (steps) => steps.filter((step) => step.text === FAREWELL_LINE));
  }

  /** The poor-looking locals are unindexed for the quest page, so claim Talk-to. */
  function talkPoorLooking(event) {
    const { player } = event;
    // false, as a bare return counts as handled: before and after the quest their own page answers.
    if (!POOR_LOOKING_NPC_IDS.has(event.npcId)) return false;
    if (quest.isComplete(player) || quest.getStage(player) < STAGE_STARTED) return false;
    event.handled = true;
    if (quest.getStage(player) >= STAGE_ASKED_LOCALS) {
      startTranscript(api, player, event.npcId, PAGE, POOR_LOOKING_AGAIN_VARIANT);
      return;
    }
    startTranscript(api, player, event.npcId, PAGE, POOR_LOOKING_FIRST_VARIANT);
  }

  /** The transcript's steps without Conrad's overhead line: his shout is timed by the murder itself. */
  function withoutOverhead(steps) {
    return steps
      .filter((step) => step.presentation !== "overhead")
      .map((step) => ({
        ...step,
        ...(Array.isArray(step.steps) ? { steps: withoutOverhead(step.steps) } : {}),
        ...(Array.isArray(step.options) ? { options: withoutOverhead(step.options) } : {}),
      }));
  }

  /** Conrad is killed through his non-combat "Murder" option, not a fight. */
  function murderConrad(event) {
    const { player } = event;
    event.handled = true;
    if (busy.has(player)) return;
    if (quest.getStage(player) !== STAGE_CONRAD_TASK) {
      player.sendMessage(
        quest.getStage(player) > STAGE_CONRAD_TASK
          ? "You have already dealt with Conrad King."
          : "You have no reason to kill this man."
      );
      return;
    }
    startTranscript(api, player, CONRAD_KING_NPC_ID, PAGE, CONRAD_KILL_VARIANT, withoutOverhead, event.npc ?? null);
  }

  /** The murder itself, under the box that tells it (see MURDER). */
  function murder(event) {
    const { player, npc } = event;
    if (quest.getStage(player) !== STAGE_CONRAD_TASK || busy.has(player)) return;
    busy.add(player);
    event.box = { statement: true, holdTicks: MURDER.boxTicks };
    player.getMovementQueue().reset().setBlockMovement(true);
    later(player, MURDER.punchTicks, () => {
      player.performAnimation(new Animation(MURDER.punchAnimation));
      player.getPacketSender().sendSound(MURDER.punchSound, 1, 0);
    });
    later(player, MURDER.deathTicks, () => {
      npc?.performAnimation?.(new Animation(MURDER.deathAnimation));
      npc?.forceChat?.(CONRAD_LAST_WORDS[Math.floor(Math.random() * CONRAD_LAST_WORDS.length)]);
      player.getPacketSender().sendSound(MURDER.deathSound, 1, 0);
    });
    later(player, MURDER.stageTicks, () => {
      advance(player, STAGE_CONRAD_KILLED);
      // Leagues' "Brutally murder Conrad King": both murder options end in the brutal killing.
      api.emitCustomEvent("queen-of-thieves:conrad-murdered", { player });
      // Everyone on the task sees the same map NPC, so he stands back up for them.
      npc?.performAnimation?.(new Animation(-1));
    });
    later(player, MURDER.boxTicks, () => {
      busy.delete(player);
      player.getMovementQueue().setBlockMovement(false);
    });
  }

  function replaceObject(object, newId) {
    const location = object.getLocation();
    ObjectManager.deregister(object, true);
    ObjectManager.register(
      new GameObject(
        newId,
        new Location(location.getX(), location.getY(), location.getZ()),
        object.getType(),
        object.getFace(),
        object.getPrivateArea() ?? null
      ),
      true
    );
  }

  /**
   * The chest keeps "Picklock" for the whole quest, and one click does it all (see PICKLOCK). It
   * gives the letter again to a player who has lost it before the hand-in (the letter's destroy
   * text: "You can reobtain this from the chest in Councillor Hughes' house.").
   */
  function picklockChest(player, chest) {
    if (!canPicklock(player)) return;
    const walkedUp = player.getMovementQueue().didMovePreviousCycle();
    // Asked again after the delay: a second click in the same tick, or an item picked up meanwhile.
    afterArrival(api.core, player, () => {
      if (canPicklock(player)) startPicklock(player, chest, walkedUp);
    });
  }

  function canPicklock(player) {
    if (busy.has(player)) return false;
    const stage = quest.getStage(player);
    // No capture or Wiki line covers these three refusals; the wording is ours.
    if (stage < STAGE_QUEEN_REVEALED || stage >= STAGE_LETTER_GIVEN) {
      player.sendMessage("You have no reason to pick the lock on this chest.");
      return false;
    }
    if (hasLetter(player)) {
      player.sendMessage("The chest is empty.");
      return false;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space.");
      return false;
    }
    return true;
  }

  function startPicklock(player, chest, walkedUp) {
    const sender = player.getPacketSender();
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const generation = movement.getBlockMovementGeneration();
    const start = player.getLocation().clone();
    const area = player.getPrivateArea();
    busy.add(player);
    if (walkedUp) sender.sendVarbit(BUSY_VARBIT, 1);
    player.performAnimation(new Animation(PICKLOCK.attemptAnimation));
    player.sendMessage(PICKLOCK.attemptMessage);
    const free = () => {
      busy.delete(player);
      if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
      sender.sendVarbit(BUSY_VARBIT, 0);
    };
    // Not keyed by the player: whatever cancels a player's tasks would leave them held.
    let ticks = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        ticks++;
        const here = player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0
          && player.getLocation().equals(start) && player.getPrivateArea() === area;
        if (!here || ticks >= PICKLOCK.freeTicks) {
          this.stop();
          free();
          return;
        }
        if (ticks === 1 && !walkedUp) sender.sendVarbit(BUSY_VARBIT, 1);
        if (ticks === PICKLOCK.unlockTicks && api.core.Misc.getRandom(PICKLOCK.tries - 1) < PICKLOCK.failures) {
          this.stop();
          player.sendMessage(PICKLOCK.failMessage);
          sender.sendSound(PICKLOCK.failSound, 1, 0);
          free();
          return;
        }
        if (ticks === PICKLOCK.unlockTicks) {
          player.sendMessage(PICKLOCK.unlockMessage);
          sender.sendSound(PICKLOCK.unlockSound, 1, 0);
        }
        if (ticks === PICKLOCK.stealTicks) stealLetter(player, chest);
        if (ticks === PICKLOCK.openSoundTicks) sender.sendSound(PICKLOCK.openSound, 1, PICKLOCK.openSoundDelay);
      }
    })(1));
  }

  function stealLetter(player, chest) {
    player.performAnimation(new Animation(PICKLOCK.stealAnimation));
    player.sendMessage(PICKLOCK.stealMessage);
    player.getInventory().adds(LETTER_ITEM_ID, 1);
    advance(player, STAGE_LETTER_FOUND);
    // The swap is in place and puts the map's own chest back, so its clipping never lapses.
    const open = new GameObject(CHEST_OPEN_OBJECT_ID,
      new Location(CHEST_TILE.x, CHEST_TILE.y, CHEST_TILE.z), CHEST_TYPE, CHEST_FACE, chest.getPrivateArea?.() ?? null);
    TaskManager.submit(new TimedObjectReplacementTask(chest, open, PICKLOCK.openForTicks, true));
  }

  const atTentDoor = (player) => {
    const at = player.getLocation();
    return at.getX() === TENT_DOOR_TILE.x && at.getY() === TENT_DOOR_TILE.y && at.getZ() === TENT_DOOR_TILE.z;
  };

  /** One step across the tent's south wall, with live's message. */
  function passTentDoor(player, entering) {
    spam(player, entering ? TENT_ENTER_MESSAGE : TENT_EXIT_MESSAGE);
    const target = TENT_DOOR_TILE.y + (entering ? 1 : 0);
    const step = target - player.getLocation().getY();
    if (step === 0) return;
    // Live walks the one tile through the doorway (capture ticks 4124 and 4276).
    ObstacleRunner.run({ player }, [{ walk: [[TENT_DOOR_TILE.x, target]] }]);
  }

  /**
   * Devan keeps the doorway. With Conrad dead he says the Queen is impressed and lets the player
   * in as the line is continued (capture ticks 4117-4124); after that the doorway is open both
   * ways. Before it he answers as he does to Talk-to and nobody goes in: no capture shows that
   * click, so it is our reading of the same script.
   */
  function goThroughTentDoor(event) {
    const { player } = event;
    if (player.getLocation().getY() > TENT_DOOR_TILE.y) {
      passTentDoor(player, false);
      return;
    }
    const stage = quest.getStage(player);
    if (stage >= STAGE_QUEEN_VIS) {
      passTentDoor(player, true);
      return;
    }
    const variant = selectVariant({ npcId: DEVAN_RUTTER_NPC_ID, player });
    if (stage === STAGE_CONRAD_KILLED) enteringTent.add(player);
    else enteringTent.delete(player);
    startTranscript(api, player, DEVAN_RUTTER_NPC_ID, PAGE, variant);
  }

  /** Down the manhole: live's 5 the first time it is climbed with Robert's directions (capture tick 3842). */
  function climbDownManhole(event) {
    const { player } = event;
    api.emitCustomEvent("ladders:climbDown", {
      player,
      object: event.object,
      location: event.location ?? event.object?.getLocation?.(),
      animate: true,
      // Live climbs down the tick after the last step (427e2a86 ticks 4074-4075, and five more walks up to it).
      arriveDelay: false,
      onStart: () => {
        spam(player, MANHOLE_DOWN_MESSAGE);
        if (quest.getStage(player) === STAGE_STEW_GIVEN) raiseFlag(player, WARRENS_ENTERED_ATTRIBUTE);
      },
      destination: new Location(WARRENS_LANDING.x, WARRENS_LANDING.y, WARRENS_LANDING.z),
    });
  }

  /**
   * Back up the Warrens ladder; the manhole above is left open. It has the arrive delay the manhole lacks, and its
   * message comes with the climb (427e2a86 ticks 3991-3993, and five more walks up to it). All six also have the busy
   * varbit on with the climb and off as the player lands; a climb from beside the ladder has none (217b60fc tick 976).
   */
  function climbUpLadder(event) {
    const { player } = event;
    const walkedUp = player.getMovementQueue().didMovePreviousCycle();
    api.emitCustomEvent("ladders:climbUp", {
      player,
      object: event.object,
      location: event.location ?? event.object?.getLocation?.(),
      onStart: () => {
        spam(player, LADDER_UP_MESSAGE);
        if (walkedUp) {
          player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
          // On the landing's tick, but not in onArrival: a player moved or killed first never arrives. Not keyed by the
          // player either, as whatever cancels their tasks would leave it on.
          TaskManager.submit(new CountdownTask(null, 1, () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 0)));
        }
        const surfaceManhole = MapObjects.get(MANHOLE_CLOSED_OBJECT_ID, new Location(MANHOLE_TILE.x, MANHOLE_TILE.y, MANHOLE_TILE.z), null);
        if (surfaceManhole) replaceObject(surfaceManhole, MANHOLE_OPEN_OBJECT_ID);
      },
      destination: new Location(MANHOLE_SURFACE_LANDING.x, MANHOLE_SURFACE_LANDING.y, MANHOLE_SURFACE_LANDING.z),
    });
  }

  /**
   * The open manhole and the ladder under it. The generic ladder plugin offers every climb to
   * its owner first (ladders:climb), so this answers both that and a direct object click.
   */
  function useManhole(event) {
    const { objectId } = event;
    if (objectId === MANHOLE_LADDER_OBJECT_ID) {
      climbUpLadder(event);
      return true;
    }
    if (objectId !== MANHOLE_OPEN_OBJECT_ID) return false;
    const option = event.object?.getDefinition?.()?.getInteractions?.()?.[event.clickType - 1];
    if (option === "Close") replaceObject(event.object, MANHOLE_CLOSED_OBJECT_ID);
    else climbDownManhole(event);
    return true;
  }

  function claimManholeClimb(request) {
    if (request.handled) return;
    request.handled = useManhole(request);
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (objectId === MANHOLE_CLOSED_OBJECT_ID) {
      event.handled = true;
      spam(player, MANHOLE_OPEN_MESSAGE);
      player.getPacketSender().sendSound(MANHOLE_OPEN_SOUND, 1, 0);
      replaceObject(event.object, MANHOLE_OPEN_OBJECT_ID);
      return;
    }
    if (objectId === MANHOLE_OPEN_OBJECT_ID || objectId === MANHOLE_LADDER_OBJECT_ID) {
      event.handled = useManhole(event);
      return;
    }
    if (objectId === TENT_DOOR_OBJECT_ID) {
      event.handled = true;
      goThroughTentDoor(event);
      return;
    }
    if (objectId === HUGHES_CHEST_OBJECT_ID && event.option === CHEST_PICKLOCK_OPTION
      && event.location?.x === CHEST_TILE.x && event.location?.y === CHEST_TILE.y && event.location?.z === CHEST_TILE.z) {
      event.handled = true;
      picklockChest(player, event.object);
    }
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (questHandle.isComplete(player)) {
      return [
        "<str>I helped Tomas Lawry investigate the Saviours of</str>",
        "<str>Kourend, infiltrating the gang and killing Conrad King.</str>",
        "<str>Their leader, the Queen of Thieves, turned out to be</str>",
        "<str>Lady Shauna Piscarilius, and I gave Tomas proof of</str>",
        "<str>Councillor Hughes' corruption.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_LETTER_GIVEN) {
      return [
        "<str>I infiltrated the Saviours of Kourend and found out their</str>",
        "<str>leader, the Queen of Thieves, is Lady Shauna Piscarilius.</str>",
        "<str>I found a letter in Councillor Hughes' chest and gave it</str>",
        "<str>to Tomas Lawry.</str>",
        "",
        "I should return to <col=800000>Lady Shauna Piscarilius</col> for my reward.",
      ];
    }
    if (stage >= STAGE_LETTER_FOUND) {
      return [
        "<str>I infiltrated the Saviours of Kourend and found out that</str>",
        "<str>the Queen of Thieves is Lady Shauna Piscarilius.</str>",
        "<str>I found a letter in Councillor Hughes' chest.</str>",
        "",
        "I should take the <col=800000>letter</col> to <col=800000>Tomas Lawry</col>.",
      ];
    }
    if (stage >= STAGE_QUEEN_REVEALED) {
      return [
        "<str>I infiltrated the Saviours of Kourend and the Queen of</str>",
        "<str>Thieves revealed herself to be Lady Shauna Piscarilius.</str>",
        "",
        "I need to search <col=800000>Councillor Hughes' chest</col> for",
        "proof of her corruption, in her house in <col=800000>Kingstown</col>.",
      ];
    }
    if (stage >= STAGE_QUEEN_VIS) {
      return [
        "<str>I proved myself to the Saviours of Kourend by killing</str>",
        "<str>Conrad King.</str>",
        "",
        "Devan Rutter says the <col=800000>queen</col> is impressed and",
        "wants to see me in the <col=800000>tent</col> in the Warrens.",
      ];
    }
    if (stage >= STAGE_CONRAD_KILLED) {
      return [
        "<str>Devan Rutter wants me to kill Conrad King to prove</str>",
        "<str>myself. I have killed Conrad King south of the</str>",
        "<str>Piscarilius Foodhall.</str>",
        "",
        "I should return to <col=800000>Devan Rutter</col> in the Warrens.",
      ];
    }
    if (stage >= STAGE_CONRAD_TASK) {
      return [
        "<str>I found the Saviours of Kourend in the Warrens</str>",
        "<str>beneath the sewers.</str>",
        "",
        "<col=800000>Devan Rutter</col> wants me to kill <col=800000>Conrad King</col>",
        "to prove my worth. He is south of the",
        "<col=800000>Piscarilius Foodhall</col>.",
      ];
    }
    if (stage >= STAGE_STEW_GIVEN) {
      return [
        "<str>I gave Robert O'Reilly some stew and he told me the</str>",
        "<str>Saviours of Kourend make their home in the Warrens.</str>",
        "",
        "I should climb down the <col=800000>manhole</col> to reach the Warrens.",
      ];
    }
    if (stage >= STAGE_TOLD_STEW) {
      return [
        "<str>The locals say Robert O'Reilly has been working</str>",
        "<str>with the gang.</str>",
        "",
        "I should bring <col=800000>Robert O'Reilly</col> a <col=800000>stew</col>",
        "so he will tell me where the Saviours of Kourend are.",
      ];
    }
    if (stage >= STAGE_ASKED_LOCALS) {
      return [
        "<str>I agreed to help Tomas Lawry find the Queen of Thieves.</str>",
        "",
        "The locals say <col=800000>Robert O'Reilly</col> has been working with",
        "the gang. He lives in the middle of <col=800000>Port Piscarilius</col>.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>I agreed to help Tomas Lawry investigate the</str>",
        "<str>Saviours of Kourend.</str>",
        "",
        "He wants me to infiltrate the gang and apprehend the",
        "<col=800000>Queen of Thieves</col>. I should ask around",
        "<col=800000>Port Piscarilius</col> to find their headquarters.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Tomas Lawry</col>",
      "outside the <col=800000>Port Piscarilius</col> bank.",
    ];
  }

  function ownsItem(player, itemId) {
    return held(player, itemId) || (player.getBanks?.() ?? []).some(bank => (bank?.getAmount(itemId) ?? 0) > 0)
      || (player.getBank?.()?.getAmount?.(itemId) ?? 0) > 0
      || (player.getEquipment?.()?.getItems?.() ?? []).some(item => item?.getId?.() === itemId);
  }

  function pageAdded(player) {
    return player.getPacketSender().getVarbit(VARBIT_MEMOIR_PAGE_ADDED) !== 0;
  }

  function lostMemoirPage(player) {
    if (!quest.isComplete(player) || ownsItem(player, FISHERS_FLUTE_ITEM_ID) || pageAdded(player)) return false;
    return !api.core.World.getItems().some(item => !item.isPendingRemoval()
      && item.getOwner() === player.getUsername() && item.getItem().getId() === FISHERS_FLUTE_ITEM_ID);
  }

  function kingdomStageOf(player) {
    const kingdom = { player, key: "a_kingdom_divided", stage: null };
    api.emitCustomEvent("quest:get-stage", kingdom);
    return kingdom.stage ?? Number(player.getAttribute("quest.a_kingdom_divided.stage") ?? 0);
  }

  function syncAppearance(player) {
    const sender = player.getPacketSender();
    // AKD also owns this transform: 1 is Shauna, 2/3 hide the sewer actor.
    const named = quest.getStage(player) >= STAGE_QUEEN_REVEALED || flagged(player, QUEEN_NAMED_ATTRIBUTE);
    if ((named || kingdomStageOf(player) >= KINGDOM_DIVIDED_HOUSES_STAGE)
      && sender.getVarbit(VARBIT_QUEEN_VISIBLE) === 0) {
      sender.sendVarbit(VARBIT_QUEEN_VISIBLE, 1);
    }
  }

  /** The three varbits live sets with the reward (capture tick 4759), re-sent from the saved stage. */
  function syncRewardFlag(player) {
    if (!quest.isComplete(player)) return;
    const sender = player.getPacketSender();
    if (sender.getVarbit(VARBIT_PISCQUEST_REWARD) !== 1) sender.sendVarbit(VARBIT_PISCQUEST_REWARD, 1);
    if (sender.getVarbit(VARBIT_SOPHIA_HUGHES_VISIBLE) !== 1) sender.sendVarbit(VARBIT_SOPHIA_HUGHES_VISIBLE, 1);
    // A Kingdom Divided owns Tomas once started, including location 0 while he is away.
    if (kingdomStageOf(player) === 0 && sender.getVarbit(VARBIT_TOMAS_LOCATION) === 0) {
      sender.sendVarbit(VARBIT_TOMAS_LOCATION, TOMAS_AT_CASTLE);
    }
  }

  function handleAppearanceStageChanged({ player, key }) {
    if (key === "the_queen_of_thieves" || key === "a_kingdom_divided") syncAppearance(player);
  }

  function handleAppearanceBootstrap({ player }) {
    syncAppearance(player);
    syncRewardFlag(player);
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.THIEVING, THIEVING_XP);
    player.getInventory().forceAdd(player, new api.core.Item(COINS_ITEM_ID, COINS_REWARD));
    syncRewardFlag(player);
  }

  function handleLogin({ player }) {
    syncAppearance(player);
    syncRewardFlag(player);
    refreshQuestList(player);
  }

  api.persistAttribute(WARRENS_ENTERED_ATTRIBUTE, 0);
  api.persistAttribute(QUEEN_NAMED_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "the_queen_of_thieves",
    name: "The Queen of Thieves",
    varpId: VARP_PISCQUEST,
    varbitId: VARBIT_PISCQUEST_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.THIEVING.getIndex(), amount: THIEVING_XP, label: "Thieving" }],
    rewardItemId: FISHERS_FLUTE_ITEM_ID,
    rewardText: REWARD_TEXT,
    scrollItemId: LETTER_ITEM_ID,
    scrollItemPosition: SCROLL_ITEM_POSITION,
    completionJingleId: COMPLETION_JINGLE,
    buildJournal,
    onReward: grantReward,
    varbitValue: stageWireValue,
  });

  api.onCustomEvent("quest:stage-changed", handleAppearanceStageChanged);
  api.onCustomEvent("player:bootstrap-complete", handleAppearanceBootstrap);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onNpcInteraction("Conrad King", { Murder: murderConrad });
  api.onNpcInteraction("Poor looking man", { "Talk-to": talkPoorLooking });
  api.onNpcInteraction("Poor looking woman", { "Talk-to": talkPoorLooking });
  ObstacleRunner.init(api);
  ignoreInputWhenDue(api);
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("ladders:climb", claimManholeClimb);
  api.onCustomEvent("quest:completed-scroll-closed", closeCompletedScroll);
  api.onPlayerLogin(handleLogin);
};
