/**
 * Hazeel Cult (members).
 *
 * The words come from the "Hazeel Cult" transcript page. This plugin supplies the
 * variant selector for Ceril, Clivet, Alomone, Butler Jones, the mansion guard,
 * Henryeta and the cultists; the lines the stages move with; the prose-condition
 * answers; the poison-on-range, evidence cupboard and Alomone death; the sewer
 * valves / raft; the Hazeel-side crate key, secret wall, hidden ladder and scroll
 * chest; and the two completion actions.
 *
 * Stages (varp 223): 2 started, 3 spoke to Clivet, 4 chose a side, 5 poisoned the
 * food, 6 finished the side task, 7 returned the armour / found the scroll,
 * 9 complete (the cache DB row's completion threshold). The chosen side is kept
 * in a player attribute (0 Carnillean, 1 Hazeel); the wiki's 225 varp is not read
 * by this runtime.
 */
module.exports = function registerHazeelCultQuest(api) {
  const { Item, Skill, Location, Animation, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, CountdownTask, TaskManager, GameObject,
    TimedObjectReplacementTask, ChatTextLayout } = api.core;
  const ArriveDelay = require("../../objects/ArriveDelay");
  const PassThroughLoc = require("../../objects/PassThroughLoc");
  const { registerQuest, refreshQuestList, restoreAtCompletion, QUEST_POINTS_ATTRIBUTE } = require("../QuestRuntime");
  const { onTheWay } = require("../../world/Landing");

  const CERIL_IDS = new Set([NpcIdentifiers.CERIL_CARNILLEAN]);
  const CLIVET_IDS = new Set([NpcIdentifiers.CLIVET, NpcIdentifiers.CLIVET_2]);
  const ALOMONE_IDS = new Set([
    NpcIdentifiers.ALOMONE,
    NpcIdentifiers.ALOMONE_2,
    NpcIdentifiers.ALOMONE_3,
  ]);
  const JONES_IDS = new Set([NpcIdentifiers.BUTLER_JONES]);
  const GUARD_IDS = new Set([
    NpcIdentifiers.GUARD_180,
    NpcIdentifiers.GUARD_181,
    NpcIdentifiers.GUARD_182,
  ]);
  // 1202 is the id the world spawn actually uses; 12101 is the post-quest variant.
  const HENRYETA_IDS = new Set([NpcIdentifiers.HENRYETA_CARNILLEAN, NpcIdentifiers.HENRYETA_CARNILLEAN_2]);
  const PHILIPE_IDS = new Set([NpcIdentifiers.PHILIPE_CARNILLEAN]);
  const CLAUS_IDS = new Set([NpcIdentifiers.CLAUS_THE_CHEF]);
  const CULTIST_IDS = new Set([
    NpcIdentifiers.HAZEEL_CULTIST,
    NpcIdentifiers.HAZEEL_CULTIST_2,
    NpcIdentifiers.HAZEEL_CULTIST_3,
    NpcIdentifiers.HAZEEL_CULTIST_4,
    NpcIdentifiers.HAZEEL_CULTIST_5,
  ]);

  const POISON_RANGE_ID = ObjectIdentifiers.RANGE;
  const SOUP_SOUND = 3120;
  const SOUP_SOUND_LOOPS = 3;
  const POUR_SOUND = 2401;
  const EVIDENCE_CUPBOARD_IDS = [ObjectIdentifiers.CUPBOARD_22, ObjectIdentifiers.CUPBOARD_23];
  const VALVE_IDS = [
    ObjectIdentifiers.SEWER_VALVE,
    ObjectIdentifiers.SEWER_VALVE_2,
    ObjectIdentifiers.SEWER_VALVE_3,
    ObjectIdentifiers.SEWER_VALVE_4,
    ObjectIdentifiers.SEWER_VALVE_5,
  ];
  const RAFT_ID = ObjectIdentifiers.RAFT;
  const CAVE_ENTRANCE_ID = ObjectIdentifiers.CAVE_ENTRANCE_14; // 2852
  const SEWER_STAIRS_ID = ObjectIdentifiers.STAIRS_14; // 2853
  const MANSION_BASEMENT_LADDER_ID = ObjectIdentifiers.LADDER_428; // 46717
  const BASEMENT_LADDER_ID = ObjectIdentifiers.LADDER_427; // 46716
  const HIDEOUT_CHEST_ID = ObjectIdentifiers.CHEST_178; // 46713
  // Both chests, live: the reach and its sound, and a tick later the find, with the open chest for two ticks.
  const CHEST_REACH = new Animation(536, 10);
  const CHEST_OPEN_TICKS = 2;
  const HIDEOUT_CHEST_OPEN_ID = ObjectIdentifiers.CHEST_179; // 46714
  const SCROLL_CHEST_OPEN_ID = 2857; // carnilleanopenchest, a transform parent without a name
  const CHEST_OPEN_SOUND = 52;
  const CHEST_CLOSE_SOUND = 51;
  const ITEM_FOUND_SOUND = 2582;
  const MANSION_STAIRS_UP_ID = ObjectIdentifiers.STAIRCASE_203; // 46704
  const MANSION_STAIRS_DOWN_ID = ObjectIdentifiers.STAIRCASE_204; // 46705
  const CRATE_ID = ObjectIdentifiers.CRATE_21; // 2858
  // These four ids have no ObjectIdentifier constants in this cache dump. The
  // transform parents are what the map actually places; 46902 resolves to the
  // Knock-at wall 46707 and 46903 resolves to the Search chest 46710.
  const SECRET_WALL_IDS = new Set([46707, 46902]);
  const SCROLL_CHEST_IDS = new Set([46710, 46712, 46903]);
  const HIDDEN_LADDER_UP_ID = 16683;
  const HIDDEN_LADDER_DOWN_ID = 16679;
  const HIDDEN_LADDER_TILE = { x: 2573, y: 3271, z: 1 };
  const HIDDEN_ROOM_TILE = { x: 2572, y: 3271, z: 1 };
  const WALL_TILE = { x: 2572, y: 3270, z: 1 };
  const WALL_ID = 46902; // carnilleanbookcase
  const WALL_OPEN_ID = 38848;
  const WALL_TURNED_ID = 2855; // inaccarnilleanbookcase
  const WALL_OPEN_TICKS = 2;
  const WALL_SOUND = 62;
  const WALL_KNOCK_MESSAGE_ID = "lfAXf4";
  const HIDDEN_LADDER_TOP_TILE = { x: 2573, y: 3271, z: 2 };
  const HIDEOUT_TILE = { x: 2606, y: 9692, z: 0 };
  const CAVE_RAFT_TILE = { x: 2567, y: 9679, z: 0 };
  const RAFT_RETURN_TILE = { x: 2567, y: 9680, z: 0 }; // rsprox.com d4cf049a51874054b417a1a712bddfcc [2172]
  // Island landings from the original Hazeel Cult flow. The current transcript
  // labels three correct valves "fourth" and four correct "third", so counts 3
  // and 4 use those islands rather than the earlier 2004 third/fourth order.
  // The 2004 third-island tile (2599,9712) is blocked in this cache; the
  // walkable landing east of the raft is (2600,9711).
  const RAFT_STOPS = {
    1: { name: "first", tile: { x: 2578, y: 9687, z: 0 } },
    2: { name: "second", tile: { x: 2593, y: 9694, z: 0 } },
    3: { name: "fourth", tile: { x: 2616, y: 9725, z: 0 } },
    4: { name: "third", tile: { x: 2600, y: 9711, z: 0 } },
  };
  // Capture 1694 tick [6564]: cave 2852 lands beside the raft at (2570,9682),
  // not the disconnected Clock Tower landing (2584,9633).
  const SEWER_LANDING = { x: 2570, y: 9682, z: 0 };
  // Standable north edge of cave 2852's active-cache 4x4 footprint.
  const SEWER_STAIRS_SURFACE = { x: 2587, y: 3237, z: 0 };
  const MANSION_BASEMENT = { x: 2544, y: 9695, z: 0 };
  const MANSION_FROM_BASEMENT = { x: 2570, y: 3268, z: 0 };

  // Both staircase objects sit in collision, so neither is reached by a plain
  // click. The up route walks to the walkable tiles by the ground-floor base
  // (y 3271) and climbs to the first-floor landing (y 3267): captures 106134
  // tick [18076] and 106251 tick [4278] both land there, two ticks after the click.
  // It is two tiles wide and the player keeps their column: 2568 in five public
  // recordings, 2569 in d4cf049a51874054b417a1a712bddfcc [2301-2302]. Climbing down mirrors it.
  const STAIRS_WEST_COLUMN = 2568;
  const STAIRS_EAST_COLUMN = 2569;
  const STAIRS_BASE = { y: 3271, z: 0 };
  const STAIRS_TOP = { y: 3267, z: 1 };
  const stairsColumn = (player) => player.getLocation().getX() >= STAIRS_EAST_COLUMN ? STAIRS_EAST_COLUMN : STAIRS_WEST_COLUMN;
  const CAVE_ENTER = new Animation(2796);
  const CAVE_ENTER_SOUND = 2454;
  const CAVE_ENTER_SOUND_LOOPS = 2;
  const CAVE_ENTER_SOUND_DELAY = 4;

  // The placed old ids resolve to Fight Arena actors (1198/1203/1204/1206).
  // Current HC transform parents 11972/11974/11976 are not placed in npc-spawns.json.
  // These owner-only actors therefore supply the actual HC conversations.
  const CERIL_TILE = { x: 2565, y: 3271, z: 0 };
  // Six public recordings have Jones in Ceril's room and, once he has been refused, Clivet in the hideout, each walking
  // about these tiles (docs/quests/hazeel-cult/README.md); the middle of their walk is taken for their place (inferred).
  const JONES_TILE = { x: 2566, y: 3269, z: 0 };
  const CLIVET_TILE = { x: 2566, y: 9683, z: 0 };
  const CLIVET_HIDEOUT_TILE = { x: 2603, y: 9681, z: 0 };
  const PACING_RADIUS = 1;
  const ALOMONE_TILE = { x: 2609, y: 9673, z: 0 }; // capture 106134 [17787]
  const MANSION_ZONE = { minX: 2555, maxX: 2585, minY: 3258, maxY: 3285, levels: [0, 1] };
  const SEWER_ZONE = { minX: 2540, maxX: 2630, minY: 9615, maxY: 9725, levels: [0] };
  const npcsByPlayer = new Map();

  // The fake "reward" shown when the armour is handed in: same scroll, no point.
  const PARTIAL_SCROLL_MESSAGE_ID = "o-fWjz";
  const PARTIAL_SCROLL_REWARD = 5;
  // Both scrolls, the same in every public recording that shows them: the model, its zoom and place, and each one's jingle.
  const SCROLL_VALVE = 25127; // sewervalve_obj, which has no ItemIdentifiers name
  const SCROLL_VALVE_ZOOM = 400;
  const SCROLL_VALVE_POSITION = [78, 128];
  const COMPLETION_JINGLE = 152;
  const PARTIAL_SCROLL_JINGLE = 89;
  const COMPLETED_GROUP = 153;
  const COMPLETED_TITLE_CHILD = 3;
  const COMPLETED_NAME_CHILD = 4;
  const COMPLETED_REWARD_ITEM_CHILD = 5;
  const COMPLETED_POINTS_CHILD = 6;
  const COMPLETED_FIRST_LINE_CHILD = 8;
  const COMPLETED_LINE_COUNT = 8;
  const COMPLETED_CLOSE_CHILD = 16;

  // Every line's chat head in the eight public recordings (docs/quests/hazeel-cult), which agree. A line repeated in a
  // talk none of them shows gets the same head there (inferred).
  const CHATHEADS = require("../data/hazeel-cult-chatheads.json");
  const NAME_PLACEHOLDER = "[player name]";
  const CHATHEAD_ROWS_WITH_NAME = 2; // the recorded rows of the one line that names the player

  const VARP_HAZEEL_CULT = 223;
  const SIDE_CARNILLEAN = 0;
  const SIDE_HAZEEL = 1;

  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 2;
  const STAGE_SPOKEN_TO_CLIVET = 3;
  const STAGE_CHOSEN_SIDE = 4;
  const STAGE_POISONED_FOOD = 5;
  const STAGE_FINISHED_SIDE_TASK = 6;
  const STAGE_RETURNED_ARMOUR = 7;
  const STAGE_COMPLETE = 9;

  const SIDE_ATTR = "quest.hazeel_cult.side";
  // One bit per sewervalve1..5: 1 = right, 0 = left. The native start has
  // sewervalve3 right and the rest left; the target is right, right, left,
  // right, right (OSRS Wiki Quick guide and Quest Helper's ObjectIDs).
  const VALVES_ATTR = "quest.hazeel_cult.valve-directions";
  const VALVE_RIGHT = 1;
  const VALVE_INITIAL = 1 << 2;
  const VALVE_TARGET = (1 << 0) | (1 << 1) | (1 << 3) | (1 << 4);

  const POISON = ItemIdentifiers.POISON;
  const ARMOUR = ItemIdentifiers.CARNILLEAN_ARMOUR;
  const HAZEEL_SCROLL = ItemIdentifiers.HAZEEL_SCROLL;
  const CHEST_KEY = ItemIdentifiers.CHEST_KEY_3;
  const HAZEEL_MARK = ItemIdentifiers.HAZEELS_MARK;
  const COINS = ItemIdentifiers.COINS;

  // Transcript message ids whose canonical effect is handing the player an item.
  const MESSAGE_ITEMS = new Map([
    ["dWE8Mb", POISON], ["PNetGb", POISON], ["wpWRaW", POISON],
    ["6FjnaM", HAZEEL_MARK], ["OreiUm", HAZEEL_MARK], ["DHANak", HAZEEL_MARK], ["H1owA_", HAZEEL_MARK],
    ["k4IIqS", CHEST_KEY],
    ["4avyol", HAZEEL_SCROLL],
  ]);

  // A transcript message that live shows as an item box (capture 106134): the cupboard find
  // [18096] (11 with 273 and 2406).
  const MESSAGE_BOX_ITEMS = new Map([
    ["IX61mv", [POISON, HAZEEL_MARK]],
  ]);
  // "Clivet jumps onto the nearby raft..." [17540-17544]: the box without its continue
  // under a fade out, varp 223 = 4 and Clivet gone three ticks later, then the fade
  // back in with the box continuable a tick after that.
  const CLIVET_LEAVES_MESSAGE_ID = "sTL_Dc";
  const CLIVET_LEAVES_HOLD_TICKS = 4;
  const CLIVET_LEAVES_REMOVE_TICKS = 3;

  const TRANSCRIPT_PAGE = "Hazeel Cult";
  const CARNILLEAN_COMPLETE_ACTION = "LtuQhV";
  const HAZEEL_COMPLETE_ACTION = "O8EM1e";

  const SCROLL_GIVEN_ATTRIBUTE = "hazeel-cult:scroll-given";
  const SCROLL_BOX_ID = "hazeel-cult:give-scroll";
  const SCROLL_OFFER = "Yes, I have it right here.";
  const LINES_BEFORE_SCROLL_BOX = new Set(["Hello, Alomone.", "Have you brought the scroll of restoration?", SCROLL_OFFER]);

  // Handing the armour in: the box takes it, and the last box pays once it is continued. Saved between the two, so a player
  // who leaves there has their pay when they talk to Ceril again (ours: no recording leaves the talk).
  const ARMOUR_GIVEN_ATTRIBUTE = "hazeel-cult:armour-given";
  const ARMOUR_BOX_ID = "ht4uSq";
  const LINES_BEFORE_ARMOUR_BOX = new Set(["You're back. Have you had any luck yet?", "Look! I've recovered your armour!",
    "Well done! I must say I am very impressed! Come on, hand it over."]);

  let quest;

  const attr = (player, key) => Number(player.getAttribute(key)) || 0;
  const setAttr = (player, key, value) => player.setAttribute(key, value);
  const side = (player) => attr(player, SIDE_ATTR);
  function answerPublicSideQuery(request) {
    if (request?.player) request.side = side(request.player);
  }
  const has = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const scrollGiven = (player) => side(player) === SIDE_HAZEEL && player.getAttribute(SCROLL_GIVEN_ATTRIBUTE) === true;
  const armourGiven = (player) => player.getAttribute(ARMOUR_GIVEN_ATTRIBUTE) === true;
  const take = (player, itemId, amount = 1) => player.getInventory().deleteNumber(itemId, amount);
  const give = (player, itemId, amount = 1) => player.getInventory().adds(itemId, amount);
  const actionOf = (event) =>
    String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "").toLowerCase();

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I uncovered the plot surrounding the Carnillean family.</str>",
        side(player) === SIDE_HAZEEL
          ? "<str>I helped the cult resurrect Lord Hazeel.</str>"
          : "<str>I stopped the cult and exposed Butler Jones.</str>",
        "<col=ff0000>Quest complete!",
      ];
    }
    if (stage < STAGE_STARTED) {
      return [
        "I can start this quest by speaking to",
        "<col=800000>Ceril Carnillean<col=000080> south-west of Ardougne.",
      ];
    }
    const lines = ["<str>Ceril asked me to recover his stolen family armour.</str>"];
    if (stage < STAGE_SPOKEN_TO_CLIVET) {
      lines.push("I should investigate the cave near the Clock Tower.");
      return lines;
    }
    lines.push("<str>Clivet told me the cult's version of the mansion's history.</str>");
    if (stage < STAGE_CHOSEN_SIDE) {
      lines.push("I must decide whether to help the Carnilleans or the cult.");
      return lines;
    }
    if (side(player) === SIDE_HAZEEL) {
      if (stage < STAGE_POISONED_FOOD) lines.push("I must pour Clivet's poison into the mansion's range.");
      else if (stage < STAGE_FINISHED_SIDE_TASK) lines.push("I should return to Clivet, then meet Alomone in the hideout.");
      else if (stage < STAGE_RETURNED_ARMOUR) lines.push("I must find the Hazeel scroll hidden inside the mansion.");
      else lines.push("I should take the Hazeel scroll to Alomone.");
    } else if (stage < STAGE_FINISHED_SIDE_TASK) {
      lines.push("I must defeat Alomone and recover the Carnillean armour.");
    } else if (stage < STAGE_RETURNED_ARMOUR) {
      lines.push("I should return the Carnillean armour to Ceril.");
    } else {
      lines.push("Jones escaped Ceril's suspicion. I need evidence from the upstairs cupboard.");
    }
    return lines;
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.THIEVING, 1500);
    // What does not fit lands under the player, as every quest reward does.
    player.getInventory().forceAdd(player, new Item(COINS, 2000));
  }

  // Semantic Gameval IDs in the active cache; QH's old numeric comments differ.
  const VARBIT_CLIVET_LOCATION = 14769;
  const VARBIT_ALOMONE_VIS = 14770;
  const VARBIT_ALOMONE_MET = 14771;
  const VARBIT_GIVEN_ARMOUR = 14772;
  const VARBIT_JONES_CUTSCENE = 14773;
  const VARBIT_JONES_LOCATION = 14774;
  const VARBIT_POISON_SUCCESS = 14775;
  const VARBIT_GIVEN_AMULET = 14776;
  // Scruffy (0), nothing (1), or his grave in place of the potted flower (2): NPC 11979 and loc 46904 go by it.
  const VARBIT_SCRUFFY = 14779;
  const VARBIT_FOUND_ARMOUR = 14778;
  const VARBIT_GIVEN_SCROLL = 14780;
  const VARBIT_HAZEEL_CUTSCENE = 14781;
  const VARBIT_GIVEN_POISON = 14782;
  const VARBIT_SEWER_CHAT = 14777;
  const MARK_GIVEN_ATTRIBUTE = "hazeel-cult:mark-given";
  const SEWER_CHAT_ATTRIBUTE = "hazeel-cult:sewer-chat";
  const TOLD_OF_DOG_ATTRIBUTE = "hazeel-cult:told-of-dog";
  /** The lines that set one, as they are shown (d4cf049a51874054b417a1a712bddfcc [2073, 1821]). */
  const LINE_ATTRIBUTES = new Map([
    ["For that, you'll need this.", SEWER_CHAT_ATTRIBUTE],
    ["Your dog got poisoned? That's not right.", TOLD_OF_DOG_ATTRIBUTE],
  ]);
  // The Wiki's page leaves the guard's last line open-ended; and it writes Philipe's greeting both ways, one of them live's.
  const GUARD_OPEN_END_ID = "Dwfnnw";
  const PHILIPE_SECOND_GREETING = "Hello.";
  const ALOMONE_HOSTILE_ATTRIBUTE = "hazeel-cult:alomone-hostile";
  const ALOMONE_THREAT = "Well you won't live long enough";
  const ALOMONE_STRIKE_TICKS = 2;
  const ALOMONE_REACH = 10; // ours: he does not strike at a player who has gone meanwhile

  function syncAuxiliaryState(player) {
    const stage = quest.getStage(player);
    const carnillean = side(player) === SIDE_CARNILLEAN;
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_CLIVET_LOCATION, carnillean && stage >= STAGE_CHOSEN_SIDE ? 1 : 0);
    sender.sendVarbit(VARBIT_ALOMONE_VIS, carnillean && stage >= STAGE_FINISHED_SIDE_TASK ? 2
      : carnillean && alomoneHostile(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_ALOMONE_MET, carnillean && (alomoneHostile(player) || stage >= STAGE_FINISHED_SIDE_TASK) ? 1 : 0);
    sender.sendVarbit(VARBIT_GIVEN_ARMOUR, carnillean && (stage >= STAGE_RETURNED_ARMOUR || armourGiven(player)) ? 1 : 0);
    sender.sendVarbit(VARBIT_FOUND_ARMOUR, carnillean && (stage >= STAGE_RETURNED_ARMOUR || armourGiven(player) || has(player, ARMOUR)) ? 1 : 0);
    sender.sendVarbit(VARBIT_JONES_CUTSCENE, carnillean && stage >= STAGE_COMPLETE ? 1 : 0);
    sender.sendVarbit(VARBIT_JONES_LOCATION, carnillean && stage >= STAGE_COMPLETE ? 1 : 0);
    sender.sendVarbit(VARBIT_POISON_SUCCESS, !carnillean && player.getAttribute(TOLD_OF_DOG_ATTRIBUTE) === true ? 1 : 0);
    sender.sendVarbit(VARBIT_GIVEN_AMULET, player.getAttribute(MARK_GIVEN_ATTRIBUTE) === true || has(player, HAZEEL_MARK) ? 1 : 0);
    sender.sendVarbit(VARBIT_SEWER_CHAT, !carnillean && (player.getAttribute(SEWER_CHAT_ATTRIBUTE) === true
      || player.getAttribute(MARK_GIVEN_ATTRIBUTE) === true) ? 1 : 0);
    sender.sendVarbit(VARBIT_SCRUFFY, carnillean || stage < STAGE_POISONED_FOOD ? 0 : stage < STAGE_FINISHED_SIDE_TASK ? 1 : 2);
    sender.sendVarbit(VARBIT_GIVEN_SCROLL, !carnillean && (stage >= STAGE_COMPLETE || scrollGiven(player)) ? 1 : 0);
    sender.sendVarbit(VARBIT_HAZEEL_CUTSCENE, !carnillean && stage >= STAGE_COMPLETE ? 1 : 0);
    sender.sendVarbit(VARBIT_GIVEN_POISON, !carnillean && (stage >= STAGE_POISONED_FOOD || has(player, POISON)) ? 1 : 0);
  }

  function setStage(player, stage) {
    quest.setStage(player, stage);
    syncAuxiliaryState(player);
  }

  function cerilVariant(player) {
    const stage = quest.getStage(player);
    if (stage === STAGE_NOT_STARTED) return "starting-off";
    if (side(player) === SIDE_HAZEEL) {
      if (stage >= STAGE_COMPLETE) {
        return { page: "Ceril Carnillean", variant: "after-hazeel-cult-sided-with-hazeel" };
      }
      if (stage >= STAGE_RETURNED_ARMOUR) return "the-scroll-talking-to-ceril-after-obtaining-the-scroll";
      if (stage >= STAGE_FINISHED_SIDE_TASK) return "the-scroll-talking-to-ceril";
      if (stage >= STAGE_POISONED_FOOD) {
        return player.getAttribute(TOLD_OF_DOG_ATTRIBUTE) === true
          ? "joining-the-hazeel-side-talking-to-ceril-again-after-the-poisoning"
          : "joining-the-hazeel-side-talking-to-ceril-after-the-poisoning";
      }
      return "joining-the-hazeel-side-talking-to-ceril";
    }
    if (stage >= STAGE_COMPLETE) return "after-quest-completion-talking-to-ceril";
    if (stage === STAGE_FINISHED_SIDE_TASK && (has(player, ARMOUR) || armourGiven(player))) {
      return "joining-the-carnillean-side-returning-the-armour";
    }
    if (stage >= STAGE_RETURNED_ARMOUR) return "joining-the-carnillean-side-returning-the-armour-talking-to-cecil";
    return "starting-off-talking-to-ceril-again";
  }

  function clivetVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) return null;
    if (stage === STAGE_STARTED) return "confronting-the-hazeel-cult";
    if (stage === STAGE_SPOKEN_TO_CLIVET) {
      return "confronting-the-hazeel-cult-talking-to-clivet-again-before-joining";
    }
    if (side(player) === SIDE_HAZEEL) {
      if (stage >= STAGE_COMPLETE) {
        return { page: "Clivet", variant: "after-hazeel-cult-sided-with-hazeel" };
      }
      if (stage < STAGE_POISONED_FOOD) return "joining-the-hazeel-side-talking-to-clivet-again";
      const given = player.getAttribute(MARK_GIVEN_ATTRIBUTE) === true;
      if (!given && player.getAttribute(SEWER_CHAT_ATTRIBUTE) !== true) return "the-scroll-talking-to-clivet";
      if (!given) return "the-scroll-talking-to-clivet-if-the-player-did-not-have-enough-space-for-the-amulet";
      if (!has(player, HAZEEL_MARK)) return "the-scroll-reclaiming-a-lost-amulet";
      return stage < STAGE_FINISHED_SIDE_TASK ? "the-scroll-talking-to-clivet-again" : "the-scroll-talking-to-clivet-again-2";
    }
    return "joining-the-carnillean-side-talking-to-clivet";
  }

  function alomoneVariant(player) {
    const stage = quest.getStage(player);
    if (side(player) === SIDE_HAZEEL) {
      if (stage >= STAGE_COMPLETE) return { page: "Alomone", variant: "after-hazeel-cult" };
      if (stage >= STAGE_RETURNED_ARMOUR) return "the-scroll-talking-to-alomone-after-obtaining-the-scroll";
      if (stage >= STAGE_FINISHED_SIDE_TASK) return "the-scroll-talking-to-alomone-again";
      if (stage >= STAGE_POISONED_FOOD) return "the-scroll-talking-to-alomone";
      return null;
    }
    if (stage >= STAGE_FINISHED_SIDE_TASK) return "joining-the-carnillean-side-if-alomone-is-alive";
    if (stage >= STAGE_CHOSEN_SIDE) return "joining-the-carnillean-side-talking-to-alomone";
    return null;
  }

  function jonesVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) return null;
    if (stage === STAGE_STARTED) return "starting-off-talking-to-butler-jones";
    if (side(player) === SIDE_HAZEEL) {
      if (stage >= STAGE_COMPLETE) return { page: "Butler Jones", variant: "after-hazeel-cult" };
      if (stage >= STAGE_RETURNED_ARMOUR) return "the-scroll-talking-to-jones-after-obtaining-the-scroll";
      if (stage >= STAGE_FINISHED_SIDE_TASK) return "the-scroll-talking-to-butler-jones"; // d4cf049a51874054b417a1a712bddfcc [2246]
      if (stage >= STAGE_POISONED_FOOD) return "joining-the-hazeel-side-talking-to-butler-jones-after-the-poisoning";
      return "joining-the-hazeel-side-talking-to-butler-jones";
    }
    if (stage >= STAGE_COMPLETE) return null;
    if (stage >= STAGE_RETURNED_ARMOUR) return "joining-the-carnillean-side-returning-the-armour-talking-to-butler-jones";
    // Alomone gave him away (27244c3571ca431f87a34e7dd54baf61 [6199-6225], before the armour is handed in).
    if (stage >= STAGE_FINISHED_SIDE_TASK || alomoneHostile(player)) return "joining-the-carnillean-side-talking-to-butler-jones";
    return "starting-off-talking-to-butler-jones";
  }

  /**
   * The rest of the household, by the Wiki transcript's own sections (no public recording talks to them): before the quest,
   * while the player looks for the cult, once Ceril has turned on them, with Hazeel, after the poisoning, with the scroll,
   * and after either ending. No `before` is the NPC's own page.
   */
  const HOUSEHOLD = [
    [GUARD_IDS, {
      before: "starting-off-talking-to-the-guard",
      looking: "starting-off-talking-to-the-guard",
      accused: "joining-the-carnillean-side-returning-the-armour-talking-to-the-guard",
      hazeel: "joining-the-hazeel-side-talking-to-the-guard",
      poisoned: "joining-the-hazeel-side-talking-to-the-guard-again",
      scroll: "the-scroll-talking-to-the-guard-after-obtaining-the-scroll",
      carnilleanEnding: "after-quest-completion-talking-to-guard",
      hazeelEnding: { page: "Guard (Carnillean)", variant: "after-hazeel-cult-sided-with-hazeel" },
    }],
    [HENRYETA_IDS, {
      before: "starting-off-talking-to-henryeta",
      looking: "starting-off-talking-to-henryeta",
      accused: "joining-the-carnillean-side-returning-the-armour-talking-to-henryeta",
      hazeel: "joining-the-hazeel-side-talking-to-henryeta",
      poisoned: "joining-the-hazeel-side-talking-to-henryeta-after-the-poisoning",
      scroll: "the-scroll-talking-to-hentryeta-after-obtaining-the-scroll",
      carnilleanEnding: "after-quest-completion-talking-to-henryeta",
      hazeelEnding: { page: "Henryeta Carnillean", variant: "after-hazeel-cult-sided-with-hazeel" },
    }],
    [PHILIPE_IDS, {
      looking: "starting-off-talking-to-philipe",
      accused: "joining-the-carnillean-side-returning-the-armour-talking-to-philipe",
      hazeel: "joining-the-hazeel-side-talking-to-philipe",
      poisoned: "joining-the-hazeel-side-talking-to-philipe-again",
      scroll: "the-scroll-talking-to-philipe-after-obtaining-the-scroll",
      carnilleanEnding: "after-quest-completion-talking-to-philipe",
      hazeelEnding: "the-scroll-talking-to-philipe-after-obtaining-the-scroll",
    }],
    [CLAUS_IDS, {
      looking: "starting-off-talking-to-claus",
      accused: "joining-the-carnillean-side-returning-the-armour-talking-to-claus-the-chef",
      hazeel: "joining-the-hazeel-side-talking-to-claus",
      poisoned: "joining-the-hazeel-side-talking-to-claus-after-the-poisoning",
      scroll: "the-scroll-talking-to-claus-after-obtaining-the-scroll",
      carnilleanEnding: "after-quest-completion-talking-to-claus",
      hazeelEnding: { page: "Claus the Chef", variant: "after-hazeel-cult-sided-with-hazeel" },
    }],
  ];

  function householdVariant(player, talks) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) return talks.before ?? null;
    const withHazeel = side(player) === SIDE_HAZEEL;
    if (stage >= STAGE_COMPLETE) return withHazeel ? talks.hazeelEnding : talks.carnilleanEnding;
    if (!withHazeel) return stage >= STAGE_RETURNED_ARMOUR ? talks.accused : talks.looking;
    if (stage >= STAGE_RETURNED_ARMOUR) return talks.scroll;
    return stage >= STAGE_POISONED_FOOD ? talks.poisoned : talks.hazeel;
  }

  function selectVariant({ npcId, player }) {
    if (CERIL_IDS.has(npcId)) return cerilVariant(player);
    if (CLIVET_IDS.has(npcId)) return clivetVariant(player);
    if (ALOMONE_IDS.has(npcId)) return alomoneVariant(player);
    if (JONES_IDS.has(npcId)) return jonesVariant(player);
    const stage = quest.getStage(player);
    const household = HOUSEHOLD.find(([npcIds]) => npcIds.has(npcId));
    if (household) return householdVariant(player, household[1]);
    if (CULTIST_IDS.has(npcId)) {
      if (stage < STAGE_CHOSEN_SIDE) return null;
      return side(player) === SIDE_HAZEEL
        ? "the-scroll-talking-to-a-hazeel-cultist"
        : "joining-the-carnillean-side-talking-to-hazeel-cultist";
    }
    return null;
  }

  function answerCondition({ player, npcId, text, playing }) {
    // Secrets of the North has the same household and words of its own ("has no inventory space").
    if (playing?.page === "Secrets of the North") return null;
    if (![CERIL_IDS, CLIVET_IDS, ALOMONE_IDS, JONES_IDS, GUARD_IDS, HENRYETA_IDS, PHILIPE_IDS, CLAUS_IDS, CULTIST_IDS].some(ids => ids.has(npcId))) return null;
    const value = String(text).toLowerCase();
    const full = player.getInventory().isFull?.() === true;
    if (value.includes("below level 10 combat")) {
      return (player.getSkillManager?.().getCombatLevel?.() ?? 0) < 10;
    }
    if (value.includes("full inventory")) return full;
    if (value.includes("inventory space") || value.includes("enough space") || value.includes("enough room")) return !full;
    // Alomone's page tests "has the scroll" and then "does not have the scroll" as two
    // separate conditions; the first hands the scroll in and completes the quest, so
    // the second must not then play "Nope, sorry." after Hazeel's return.
    if (value.includes("does not have the scroll") || value.includes("without the scroll")) {
      return !has(player, HAZEEL_SCROLL) && !scrollGiven(player) && !quest.isComplete(player);
    }
    if (value.includes("has the scroll")) return has(player, HAZEEL_SCROLL) || scrollGiven(player);
    if (value.includes("does not have the amulet") || value.includes("lost that amulet") || value.includes("does not have hazeel's mark")) {
      return !has(player, HAZEEL_MARK);
    }
    if (value.includes("has poison")) return has(player, POISON);
    if (value.includes("no poison")) return !has(player, POISON);
    return null;
  }

  /**
   * The line each stage moves with, as it is shown (docs/quests/hazeel-cult/README.md, "Stages"): who says it, how it
   * begins, the stage before and after, and the side it settles. A refusal moves with Clivet's raft instead (clivetLeaves).
   */
  const LINE_STAGES = [
    [CERIL_IDS, "No, it's okay. Jones, a replacement", STAGE_NOT_STARTED, STAGE_STARTED, SIDE_CARNILLEAN],
    [CLIVET_IDS, "Help us bring about the return of Lord Hazeel", STAGE_STARTED, STAGE_SPOKEN_TO_CLIVET, SIDE_CARNILLEAN],
    [CLIVET_IDS, "Here, take this poison and pour it", STAGE_SPOKEN_TO_CLIVET, STAGE_CHOSEN_SIDE, SIDE_HAZEEL],
    [ALOMONE_IDS, "Now, go with haste.", STAGE_POISONED_FOOD, STAGE_FINISHED_SIDE_TASK, SIDE_HAZEEL],
  ];

  function markWithLine(request) {
    const { player, playing, text, before } = request;
    if (!player || playing?.page !== TRANSCRIPT_PAGE) return;
    if (PHILIPE_IDS.has(request.npcId) && text === PHILIPE_SECOND_GREETING) request.skip = true;
    const attribute = LINE_ATTRIBUTES.get(text);
    if (!attribute) return;
    request.before = () => {
      before?.();
      player.setAttribute(attribute, true);
      syncAuxiliaryState(player);
    };
  }

  /** A talk's lines are all announced before they are shown, so the stage waits for the line itself. */
  function moveStageWithLine(request) {
    const { player, npcId, playing, text } = request;
    if (!player || playing?.page !== TRANSCRIPT_PAGE) return;
    const moved = LINE_STAGES.find(([npcIds, words]) => npcIds.has(npcId) && String(text).startsWith(words));
    if (!moved) return;
    const [, , from, to, chosen] = moved;
    const { before } = request;
    request.before = () => {
      before?.();
      if (quest.getStage(player) !== from) return;
      setAttr(player, SIDE_ATTR, chosen);
      setStage(player, to);
    };
  }

  function takeArmour(player) {
    if (armourGiven(player)) return true;
    if (!has(player, ARMOUR)) return false;
    take(player, ARMOUR);
    player.setAttribute(ARMOUR_GIVEN_ATTRIBUTE, true);
    syncAuxiliaryState(player);
    return true;
  }

  /** Jones's smirk continued: the stage, the five coins and the mock scroll, all on that tick. */
  function payForArmour(player) {
    if (quest.getStage(player) !== STAGE_FINISHED_SIDE_TASK || !armourGiven(player)) return;
    player.setAttribute(ARMOUR_GIVEN_ATTRIBUTE, false);
    setStage(player, STAGE_RETURNED_ARMOUR);
    player.getInventory().forceAdd(player, new Item(COINS, PARTIAL_SCROLL_REWARD));
    showPartialCompletionScroll(player);
  }

  /** Back with Ceril after leaving once the armour was his: the talk goes on from there. */
  function skipToAfterArmour(request) {
    if (CERIL_IDS.has(request.npcId) && request.player && armourGiven(request.player)
      && quest.getStage(request.player) === STAGE_FINISHED_SIDE_TASK && LINES_BEFORE_ARMOUR_BOX.has(request.text)) request.skip = true;
  }

  function handleAction(event) {
    const { player, npcId, stepId, kind } = event;
    if (kind === "message" && stepId === SCROLL_BOX_ID) return giveScroll(event);
    if (kind === "message" && stepId === ARMOUR_BOX_ID) {
      if (armourGiven(player)) event.handled = true;
      else if (takeArmour(player)) event.box = { items: [ARMOUR] };
      else event.end = true;
      return;
    }
    if (kind === "message" && MESSAGE_BOX_ITEMS.has(stepId)) {
      event.box = { items: MESSAGE_BOX_ITEMS.get(stepId) };
      return;
    }
    if (kind === "message" && stepId === WALL_KNOCK_MESSAGE_ID) {
      event.box = { statement: true };
      return;
    }
    if (kind === "message" && stepId === CLIVET_LEAVES_MESSAGE_ID) {
      clivetLeaves(player);
      event.box = { statement: true, holdTicks: CLIVET_LEAVES_HOLD_TICKS };
      return;
    }
    if (kind === "message" && MESSAGE_ITEMS.has(stepId)) {
      const itemId = MESSAGE_ITEMS.get(stepId);
      if (!has(player, itemId) && player.getInventory().isFull?.() === true) {
        // Only the amulet offered again has no condition of its own for this; the words are its first offer's.
        player.sendMessage("Clivet tries to give you an amulet, but you don't have enough room to take it.");
        event.end = true;
        return;
      }
      // Every one of them is an item box (rsprox.com d4cf049a51874054b417a1a712bddfcc [1701, 2076]).
      event.box = { items: [itemId] };
      if (!has(player, itemId) && player.getInventory().isFull?.() !== true) {
        give(player, itemId);
        if (itemId === HAZEEL_MARK && has(player, HAZEEL_MARK)) {
          setAttr(player, MARK_GIVEN_ATTRIBUTE, true);
          syncAuxiliaryState(player);
        }
        if (itemId === POISON) syncAuxiliaryState(player);
        if (itemId === HAZEEL_SCROLL && side(player) === SIDE_HAZEEL
          && !quest.isComplete(player) && quest.getStage(player) < STAGE_RETURNED_ARMOUR) {
          setStage(player, STAGE_RETURNED_ARMOUR);
        }
      }
      return;
    }
    if (stepId === GUARD_OPEN_END_ID) {
      event.handled = true;
      return;
    }
    if (stepId === "w_5wEv") {
      if (side(player) === SIDE_HAZEEL && quest.getStage(player) >= STAGE_FINISHED_SIDE_TASK) {
        passWall(player, HIDDEN_ROOM_TILE);
      }
      return;
    }
    if (quest.isComplete(player)) return;
    if (stepId === PARTIAL_SCROLL_MESSAGE_ID && kind === "message" && CERIL_IDS.has(npcId)) {
      event.box = { statement: true };
      event.after = () => payForArmour(player);
      return;
    }
    if (stepId === CARNILLEAN_COMPLETE_ACTION && CERIL_IDS.has(npcId) && side(player) === SIDE_CARNILLEAN) {
      completeQuest(player);
      return;
    }
    const rite = ALOMONE_IDS.has(npcId) && scrollGiven(player) ? RITE[stepId] : null;
    if (rite) event.wait = (resume) => rite(player, resume);
  }

  /** Hazeel's return: the transcript's action steps, played as a scene (hazeelcult/Return.HazeelCult.js). */
  const Return = require("../hazeelcult/Return.HazeelCult")(api, {
    cutsceneSeen: (player) => player.getPacketSender().sendVarbit(VARBIT_HAZEEL_CUTSCENE, 1),
    reward: (player) => {
      if (scrollGiven(player)) completeQuest(player);
    },
  });
  const RITE = { S9lT8T: Return.begin, JCSYyQ: Return.rise, [HAZEEL_COMPLETE_ACTION]: Return.leave };

  /**
   * The scroll goes in a box of its own that the Wiki's page leaves out, and the chest key with it
   * (d4cf049a51874054b417a1a712bddfcc [2450-2453]). A
   * player who left after it is on record as having given it, and the talk goes on from there.
   */
  function giveScrollLine(request) {
    const { player, npcId, playing, text } = request;
    if (!player || !ALOMONE_IDS.has(npcId) || playing?.page !== TRANSCRIPT_PAGE || quest.getStage(player) !== STAGE_RETURNED_ARMOUR) return;
    if (scrollGiven(player) && LINES_BEFORE_SCROLL_BOX.has(text)) request.skip = true;
    else if (text === SCROLL_OFFER) request.steps = [{ type: "message", id: SCROLL_BOX_ID, text: "You give the scroll to Alomone." }];
  }

  function giveScroll(event) {
    const { player } = event;
    if (!has(player, HAZEEL_SCROLL)) {
      event.end = true;
      return;
    }
    take(player, HAZEEL_SCROLL);
    if (has(player, CHEST_KEY)) take(player, CHEST_KEY);
    player.setAttribute(SCROLL_GIVEN_ATTRIBUTE, true);
    syncAuxiliaryState(player);
    event.box = { items: [HAZEEL_SCROLL] };
  }

  /** Pouring the poison into the mansion range advances the Hazeel side (d4cf049a51874054b417a1a712bddfcc [1779-1780]). */
  function handlePoisonRange(event) {
    if (event.objectId !== POISON_RANGE_ID || event.itemId !== POISON) return;
    event.handled = true;
    const { player } = event;
    if (side(player) === SIDE_HAZEEL && quest.getStage(player) >= STAGE_POISONED_FOOD) {
      player.sendMessage("You've already done enough poisoning.");
      return;
    }
    if (side(player) !== SIDE_HAZEEL || quest.getStage(player) !== STAGE_CHOSEN_SIDE) {
      player.sendMessage("You decide not to put poison in the food.");
      return;
    }
    ArriveDelay.afterArrival(api.core, player, () => pourPoison(player));
  }

  /** Claus minds his range: anything but the poison used on it (Wiki transcript, Hazeel Cult). */
  function handleClausRange(event) {
    if (event.objectId !== POISON_RANGE_ID || event.itemId === POISON) return;
    event.handled = true;
    const { DialogueChainBuilder, NpcDialogue } = api.core;
    event.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new NpcDialogue(0, NpcIdentifiers.CLAUS_THE_CHEF, "Oi - I don't want people messing around with my range!")));
  }

  /** Inspect on the range (Wiki transcript, Hazeel Cult); on Hazeel's side, with the poison in hand, the offer to pour it. */
  function inspectRange(event) {
    if (event.objectId !== POISON_RANGE_ID || !actionOf(event).includes("inspect")) return;
    event.handled = true;
    const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = api.core;
    const { player } = event;
    const chain = new DialogueChainBuilder().add(new StatementDialogue(0, "A pot of soup is bubbling away on the range."));
    if (side(player) === SIDE_HAZEEL && quest.getStage(player) === STAGE_CHOSEN_SIDE && has(player, POISON)) {
      chain.add(new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, "Pour the poison into the pot?",
        "Yes.", () => pourPoison(player), "No.", () => {}) }));
    }
    player.getDialogueManager().startDialogues(chain);
  }

  function pourPoison(player) {
    if (side(player) !== SIDE_HAZEEL || quest.getStage(player) !== STAGE_CHOSEN_SIDE || !has(player, POISON)) return;
    take(player, POISON);
    setStage(player, STAGE_POISONED_FOOD);
    player.getPacketSender().sendSoundEffect(SOUP_SOUND, SOUP_SOUND_LOOPS, 0).sendSoundEffect(POUR_SOUND, 1, 0);
    const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, POISON, "You pour the poison into the pot and it dissolves into the soup.")));
  }

  /**
   * Jones's cupboard upstairs. Open and Shut are loc-swaps.json rows (capture 106134 [18090-18093]);
   * searching it after the armour exposes Jones.
   */
  function handleEvidenceCupboard(event) {
    if (!EVIDENCE_CUPBOARD_IDS.includes(event.objectId)) return;
    const { player } = event;
    if (!actionOf(event).includes("search")) return;
    event.handled = true;
    // Live hides loc ops for the scene; there is no hidelocops packet here, so refuse the click instead.
    if (Scenes.get(player)) return;
    if (side(player) === SIDE_HAZEEL || quest.getStage(player) !== STAGE_RETURNED_ARMOUR) {
      player.sendMessage("You search the cupboard but find nothing of interest.");
      return;
    }
    const { startTranscript } = require("../QuestRuntime");
    arrestPending.add(player);
    startTranscript(api, player, NpcIdentifiers.CERIL_CARNILLEAN, "Hazeel Cult",
      "joining-the-carnillean-side-accusing-the-butler");
  }

  /*
   * Jones's arrest, from capture 106134 ticks [18104-18168] (also 106251). Live rebuilds a copy of
   * the upstairs whose zone table maps source (2568,3264) to (10560,15864), i.e. +7992/+12600; every
   * tile here is the capture's tile less that offset, and the scene plays on the real first floor
   * with owner-only actors. "Ceril!": fade out under a held blank box; two ticks on the cutscene
   * state, the player moved to (2574,3269), the camera west of the cupboard; Ceril (12086) walks in
   * from the stairs, Jones (12091) follows. "Guard!": the guard (12088) comes up. Jones's last line:
   * fade out, two ticks on everyone gone and the player downstairs beside Ceril, the fade in two
   * ticks after that, and Ceril carries on. Any other way out (the chat closed or replaced, logout,
   * leaving the floor) ends the scene through QuestScenes' end.
   */
  const arrestPending = new WeakSet();
  const ARREST_SCENE = "hazeel-arrest";
  const ARREST_BOUNDS = [[2560, 2583, 3260, 3279, 1]];
  const ARREST_CERIL_ID = NpcIdentifiers.CERIL_CARNILLEAN_2;
  const ARREST_JONES_ID = NpcIdentifiers.BUTLER_JONES_2;
  const ARREST_GUARD_ID = NpcIdentifiers.GUARD_182;
  const ARREST_ENTRY = [2569, 3267, 1];
  const ARREST_PLAYER = [2574, 3269, 1];
  const ARREST_CERIL_STOP = [2573, 3268, 1];
  const ARREST_JONES_STOP = [2570, 3268, 1];
  const ARREST_CAMERA = [2567, 3273, 1400];
  const ARREST_LOOK = [2571, 3268, 100];
  const ARREST_AFTER_TILE = { x: 2566, y: 3269, z: 0 };
  const ARREST_OPEN_PAUSE_TICKS = 13;
  const ARREST_CLOSE_PAUSE_TICKS = 6;
  const ARREST_GUARD_PAUSE_TICKS = 2;

  const { createQuestScenes } = require("../QuestScenes");
  const Scenes = createQuestScenes(api, { onEnd: arrestEnded });

  function arrestScene(player) {
    const scene = Scenes.get(player);
    return scene?.name === ARREST_SCENE ? scene : null;
  }

  function arrestActor(scene, id, stop) {
    const npc = Scenes.actor(scene, id, ARREST_ENTRY);
    if (npc && stop) Scenes.later(scene, 1, () => Scenes.walk(npc, stop));
    return npc;
  }

  /** While the scene plays its conversation must stay up; closing or replacing it ends the scene. */
  function watchArrestChat(scene) {
    Scenes.later(scene, 1, () => {
      if (!Scenes.chatOpen(scene.owner)) {
        Scenes.end(scene.owner, false);
        return;
      }
      watchArrestChat(scene);
    });
  }

  function beginArrest(player) {
    if (!arrestPending.has(player)) return;
    Scenes.fade(player, true);
    holdBlankBox(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.later(player, 2, () => {
      if (!arrestPending.has(player) || !Scenes.chatOpen(player)) {
        // The chat went in the first two ticks: no scene to end, so just give the controls back.
        arrestPending.delete(player);
        player.getMovementQueue().setBlockMovement(false);
        Scenes.closeFade(player);
        return;
      }
      const scene = Scenes.open(player, ARREST_SCENE, ARREST_BOUNDS);
      scene.jones = null;
      Scenes.controls(player, true, true);
      Scenes.hideTabs(player);
      Scenes.place(player, ARREST_PLAYER);
      Scenes.face(player, [ARREST_JONES_STOP[0], ARREST_JONES_STOP[1]]);
      // From the fade out (106134 [18107], 106251 [4309]): scene +2, camera +3, fade in +4,
      // Ceril +7, Jones +10; Ceril's line comes at +13.
      Scenes.later(scene, 1, () => Scenes.camera(player, ARREST_CAMERA, ARREST_LOOK));
      Scenes.later(scene, 2, () => Scenes.fade(player, false));
      Scenes.later(scene, 5, () => arrestActor(scene, ARREST_CERIL_ID, ARREST_CERIL_STOP));
      Scenes.later(scene, 8, () => { scene.jones = arrestActor(scene, ARREST_JONES_ID, ARREST_JONES_STOP); });
      watchArrestChat(scene);
    });
  }

  /**
   * Live keeps a blank box with no continue under each fade (capture 106134 [18107]). The line's
   * pause closes the chatbox after `after` runs, so the box goes up a tick later, without a new
   * conversation (that would replace the one the pause is holding).
   */
  function holdBlankBox(player) {
    Scenes.later(player, 1, () => {
      if (arrestPending.has(player) && Scenes.chatOpen(player)) api.core.StatementDialogue.send(player, "", false);
    });
  }

  function endArrest(player) {
    const scene = arrestScene(player);
    if (!scene) return;
    player.getPacketSender().sendVarbit(VARBIT_JONES_CUTSCENE, 1).sendVarbit(VARBIT_JONES_LOCATION, 1); // with the fade (27244c35 [6417])
    Scenes.fade(player, true);
    holdBlankBox(player);
    Scenes.later(scene, 2, () => {
      scene.completed = true;
      removeTracked(player, "jones");
      // Ends the scene (actors, camera, controls) through QuestScenes.
      player.moveTo(new Location(ARREST_AFTER_TILE.x, ARREST_AFTER_TILE.y, ARREST_AFTER_TILE.z));
      Scenes.end(player, false);
      Scenes.later(player, 2, () => Scenes.fade(player, false));
    });
  }

  function arrestEnded(player, scene, logout) {
    if (scene.name !== ARREST_SCENE) return;
    arrestPending.delete(player);
    if (logout) return;
    Scenes.restoreTabs(player);
    player.getMovementQueue().setBlockMovement(false);
    if (!scene.completed) {
      // Cut short: put the conversation and the fade away; the player stays where they stand.
      Scenes.closeFade(player);
      player.getPacketSender().sendInterfaceRemoval?.();
    }
  }

  /** Paces the arrest against its lines; only while this player's arrest is playing. */
  function handleArrestLine(request) {
    const { player, step } = request;
    if (!player || !arrestPending.has(player)) return;
    const text = String(request.text ?? "");
    if (typeof step?.player === "string" && text === "Ceril!") {
      request.after = () => beginArrest(player);
      request.pauseTicks = ARREST_OPEN_PAUSE_TICKS;
    } else if (step?.speaker === "Ceril Carnillean" && text === "Guard!") {
      // Live holds a blank box a tick before the next line (106134 [18152-18154]).
      request.after = () => {
        const scene = arrestScene(player);
        // The guard comes up a tick after the continue (106134 [18153]).
        if (scene) Scenes.later(scene, 1, () => arrestActor(scene, ARREST_GUARD_ID, null));
        holdBlankBox(player);
      };
      request.pauseTicks = ARREST_GUARD_PAUSE_TICKS;
    } else if (step?.speaker === "Butler Jones" && text.startsWith("Don't think this is over")) {
      request.after = () => endArrest(player);
      request.pauseTicks = ARREST_CLOSE_PAUSE_TICKS;
    }
  }

  /** Crate in the mansion kitchen: the Hazeel-side chest key. */
  function handleCrate(event) {
    if (event.objectId !== CRATE_ID) return;
    if (!actionOf(event).includes("search")) return;
    event.handled = true;
    const { player } = event;
    if (side(player) !== SIDE_HAZEEL || quest.getStage(player) < STAGE_FINISHED_SIDE_TASK
      || quest.isComplete(player) || has(player, CHEST_KEY)) {
      player.sendMessage("You search the crate but find nothing of interest.");
      return;
    }
    if (player.getInventory().isFull?.() === true) {
      player.sendMessage("You search the crate and find an old key hidden at the bottom, but you don't have enough room to take it.");
      return;
    }
    ArriveDelay.afterArrival(api.core, player, () => {
      if (has(player, CHEST_KEY) || player.getInventory().isFull?.() === true) return;
      give(player, CHEST_KEY);
      player.getPacketSender().sendSound(ITEM_FOUND_SOUND, 1, 0);
      const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new ItemStatementDialogue(0, CHEST_KEY, "You search the crate and find an old key hidden at the bottom.")));
    });
  }

  const standsOn = (player, { x, y, z }) => player.getLocation().equals(new Location(x, y, z));

  /**
   * The false wall turns, the player walks a tile through it, and it is back two ticks later: in on the answer, out on the
   * click (rsprox.com d4cf049a51874054b417a1a712bddfcc [2319-2321, 2350-2352]).
   */
  function passWall(player, to) {
    const { x, y, z } = WALL_TILE;
    const at = player.getLocation();
    // The answer comes after a box and a menu: only a player still at the wall goes in.
    if (at.getZ() !== z || Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) > 1) return;
    const close = PassThroughLoc.swapLocs(api.core, [[WALL_ID, x, y, z]],
      [[WALL_OPEN_ID, x, y, z, 0, 1], [WALL_TURNED_ID, HIDDEN_ROOM_TILE.x, HIDDEN_ROOM_TILE.y, HIDDEN_ROOM_TILE.z, 0, 2]]);
    // Not the player's task: the wall closes whatever becomes of them.
    TaskManager.submit(new CountdownTask({}, WALL_OPEN_TICKS, close));
    player.getPacketSender().sendSoundEffect(WALL_SOUND, 1, 0);
    const steps = to === HIDDEN_ROOM_TILE && !standsOn(player, WALL_TILE) ? [WALL_TILE, to] : [to];
    PassThroughLoc.walk(api, player, steps.map((step) => [step.x, step.y, step.z]));
  }

  /** Hidden wall on the first floor; knocking opens the ladder room. */
  function handleSecretWall(event) {
    if (!SECRET_WALL_IDS.has(event.objectId)) return;
    if (!actionOf(event).includes("knock")) return;
    const { player } = event;
    if (quest.isComplete(player)) return;
    event.handled = true;
    if (side(player) !== SIDE_HAZEEL || quest.getStage(player) < STAGE_FINISHED_SIDE_TASK) {
      player.sendMessage("You knock on the wall but hear nothing unusual.");
      return;
    }
    if (standsOn(player, HIDDEN_ROOM_TILE)) return void passWall(player, WALL_TILE);
    const { startTranscript } = require("../QuestRuntime");
    startTranscript(api, player, NpcIdentifiers.CERIL_CARNILLEAN, "Hazeel Cult",
      "the-scroll-using-the-knock-at-wall");
  }

  /** Chest in the hidden room: the Hazeel scroll, opened with the crate key. */
  function handleScrollChest(event) {
    if (!SCROLL_CHEST_IDS.has(event.objectId)) return;
    if (event.itemId !== undefined && event.itemId !== CHEST_KEY) return;
    const option = actionOf(event);
    if (event.itemId === undefined && !option.includes("search") && !option.includes("open")) return;
    event.handled = true;
    const { player } = event;
    if (side(player) !== SIDE_HAZEEL || quest.getStage(player) < STAGE_FINISHED_SIDE_TASK
      || quest.isComplete(player) || scrollGiven(player)) {
      player.sendMessage("You search the chest but find nothing.");
      return;
    }
    if (has(player, HAZEEL_SCROLL)) {
      player.sendMessage("You already have the scroll from this chest.");
      return;
    }
    if (!has(player, CHEST_KEY)) {
      player.sendMessage("The chest is locked. It looks like it needs a key.");
      return;
    }
    searchChest(event, {
      openId: SCROLL_CHEST_OPEN_ID,
      itemId: HAZEEL_SCROLL,
      found: "You unlock the chest and find a scroll inside.",
      ready: () => quest.getStage(player) >= STAGE_FINISHED_SIDE_TASK && !quest.isComplete(player) && !scrollGiven(player)
        && has(player, CHEST_KEY),
      taken: () => { if (quest.getStage(player) < STAGE_RETURNED_ARMOUR) setStage(player, STAGE_RETURNED_ARMOUR); },
    });
  }

  /**
   * A chest with something in it (rsprox.com 27244c3571ca431f87a34e7dd54baf61 [6101-6104], d4cf049a51874054b417a1a712bddfcc
   * [2337-2340]): the reach, and a tick later the item with its box, unless the player has left or no longer qualifies.
   */
  function searchChest({ player, object }, { openId, itemId, found, ready, taken }) {
    ArriveDelay.afterArrival(api.core, player, () => {
      const start = player.getLocation().clone();
      player.performAnimation(CHEST_REACH);
      player.getPacketSender().sendSound(CHEST_OPEN_SOUND, 1, 10);
      TaskManager.submit(new CountdownTask(player, 1, () => {
        if (player.isRegistered?.() === false || player.getHitpoints() <= 0 || !player.getLocation().equals(start)
          || !ready() || has(player, itemId)) return;
        openChest(object, openId);
        player.getPacketSender().sendSound(CHEST_CLOSE_SOUND, 1, 45);
        const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
        const box = (text) => player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
        // The Wiki's words for a full pack; no recording has one.
        if (player.getInventory().isFull?.() === true) return void box(`${found.slice(0, -1)}, but you don't have enough room to take it.`);
        give(player, itemId);
        taken?.();
        player.getPacketSender().sendSound(ITEM_FOUND_SOUND, 1, 0);
        box(found);
      }));
    });
  }

  /** Chests standing open, by their loc id: two players at one chest open it once. */
  const openChests = new Set();
  function openChest(object, openId) {
    if (!object?.getType || openChests.has(openId)) return;
    openChests.add(openId);
    const open = new GameObject(openId, object.getLocation(), object.getType(), object.getFace(), object.getPrivateArea());
    TaskManager.submit(new TimedObjectReplacementTask(object, open, CHEST_OPEN_TICKS, true));
    TaskManager.submit(new CountdownTask(open, CHEST_OPEN_TICKS, () => openChests.delete(openId)));
  }

  /**
   * The dead Alomone leaves the world: the stage moves on that tick, with no chat line (capture 106134 [17850]).
   * "npc:respawn-ticks" comes with every death, whoever or whatever killed him.
   */
  function alomoneDied({ npc }) {
    if (!ALOMONE_IDS.has(npc?.getId())) return;
    const player = npc.getOwner?.();
    const entry = player && npcsByPlayer.get(player);
    if (entry?.alomone !== npc) return;
    delete entry.alomone;
    if (side(player) === SIDE_CARNILLEAN && quest.getStage(player) === STAGE_CHOSEN_SIDE) setStage(player, STAGE_FINISHED_SIDE_TASK);
  }

  const alomoneHostile = (player) => player.getAttribute(ALOMONE_HOSTILE_ATTRIBUTE) === true;

  /**
   * Alomone's threat: with the line he turns attackable, and two ticks after it is continued he strikes first (rsprox.com
   * 27244c3571ca431f87a34e7dd54baf61 [6074-6080]). A player who leaves before that can still come back and fight him.
   */
  function handleAlomoneLine(request) {
    const { npc, npcId, text, player } = request;
    if (!ALOMONE_IDS.has(npcId) || !player || !npc?.setNpcTransformationId) return;
    if (!String(text ?? "").startsWith(ALOMONE_THREAT)) return;
    request.before = () => {
      npc.setNpcTransformationId(NpcIdentifiers.ALOMONE_2);
      setAttr(player, ALOMONE_HOSTILE_ATTRIBUTE, true);
      syncAuxiliaryState(player);
    };
    request.after = () => TaskManager.submit(new CountdownTask(player, ALOMONE_STRIKE_TICKS, () => alomoneStrikes(player, npc)));
  }

  function alomoneStrikes(player, npc) {
    if (player.isRegistered?.() === false || player.getHitpoints() <= 0 || !npc.isRegistered() || npc.getHitpoints() <= 0) return;
    const at = player.getLocation();
    if (at.getZ() !== npc.getLocation().getZ() || at.getDistance(npc.getLocation()) > ALOMONE_REACH) return;
    npc.getCombat().attack(player);
  }

  /** Cave entrance, sewer stairs and the mansion basement ladder travel. */
  // Captures 106134 [17418, 17552, 18073] and 106251 [3781, 3792, 4274]: the cave, the
  // sewer stairs and the mansion staircase send no chat line.
  function handleTravel(event) {
    const option = actionOf(event);
    const { player } = event;
    const objectPoint = event.object?.getLocation?.() ?? event.location;
    const objectTile = objectPoint
      ? (typeof objectPoint.getX === "function"
        ? { x: objectPoint.getX(), y: objectPoint.getY(), z: objectPoint.getZ() }
        : objectPoint)
      : null;
    const atHiddenLadder = objectTile
      && objectTile.x === HIDDEN_LADDER_TILE.x
      && objectTile.y === HIDDEN_LADDER_TILE.y;
    const atHiddenLadderBottom = atHiddenLadder && (objectTile.z ?? 0) === HIDDEN_LADDER_TILE.z;
    const atHiddenLadderTop = atHiddenLadder && (objectTile.z ?? 0) === HIDDEN_LADDER_TOP_TILE.z;
    const hazeelHiddenRoom = side(player) === SIDE_HAZEEL
      && quest.getStage(player) >= STAGE_FINISHED_SIDE_TASK;
    if (event.objectId === CAVE_ENTRANCE_ID && option.includes("enter")) {
      ArriveDelay.afterArrival(api.core, player, () => enterCave(player));
    } else if (event.objectId === SEWER_STAIRS_ID && option.includes("climb-up")) {
      player.moveTo(new Location(SEWER_STAIRS_SURFACE.x, SEWER_STAIRS_SURFACE.y, SEWER_STAIRS_SURFACE.z));
    } else if (event.objectId === HIDDEN_LADDER_UP_ID && option.includes("climb-up")
      && atHiddenLadderBottom && hazeelHiddenRoom) {
      player.moveTo(new Location(HIDDEN_LADDER_TOP_TILE.x, HIDDEN_LADDER_TOP_TILE.y, HIDDEN_LADDER_TOP_TILE.z));
      player.sendMessage("You climb up into the hidden room.");
    } else if (event.objectId === HIDDEN_LADDER_DOWN_ID && option.includes("climb-down")
      && atHiddenLadderTop && hazeelHiddenRoom) {
      player.moveTo(new Location(HIDDEN_LADDER_TILE.x, HIDDEN_LADDER_TILE.y, HIDDEN_LADDER_TILE.z));
      player.sendMessage("You climb down the ladder.");
    } else {
      return;
    }
    event.handled = true;
  }

  /**
   * Crawling in (rsprox.com 27244c3571ca431f87a34e7dd54baf61 [5646-5647] and five more): the crouch and its sound, and in the
   * sewer a tick later. The controls come back however that tick goes.
   */
  function enterCave(player) {
    const movement = player.getMovementQueue();
    if (movement.isMovementBlocked()) return;
    const start = player.getLocation().clone();
    movement.setBlockMovement(true).reset();
    player.performAnimation(CAVE_ENTER);
    player.getPacketSender().sendSoundEffect(CAVE_ENTER_SOUND, CAVE_ENTER_SOUND_LOOPS, CAVE_ENTER_SOUND_DELAY);
    TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(1, player, false); }
      execute() {
        if (player.isRegistered() && player.getHitpoints() > 0 && player.getLocation().equals(start)) {
          player.moveTo(new Location(SEWER_LANDING.x, SEWER_LANDING.y, SEWER_LANDING.z));
        }
        this.stop();
      }
      stop() {
        movement.setBlockMovement(false);
        super.stop();
      }
    })());
  }

  /**
   * The staircase tiles are blocked from every side (accessMask 27/30), so a plain
   * object click cannot route to them. Route to a walkable neighbour first; the
   * interaction then fires there and the ladders:climb claim below moves the player.
   */
  function routeMansionStairs(event) {
    // Not in Secrets of the North's copy of the upstairs, where these tiles are elsewhere.
    if (northOwnsStairs(event.player)) return;
    const location = event.player.getLocation();
    if (event.objectId === MANSION_STAIRS_UP_ID && location.getZ() === 0) {
      event.destination = { x: stairsColumn(event.player), ...STAIRS_BASE };
    } else if (event.objectId === MANSION_STAIRS_DOWN_ID && location.getZ() === 1) {
      event.destination = { x: stairsColumn(event.player), ...STAIRS_TOP };
    }
  }

  /** While Secrets of the North's guard is upstairs, the stairs lead into that quest's crime scene. */
  function northOwnsStairs(player) {
    const request = { player, key: "secrets_of_the_north", stage: 0 };
    api.emitCustomEvent("quest:get-stage", request);
    return request.stage >= 4 && request.stage <= 14;
  }

  /** Claims the mansion staircase click before Ladders' generic fallback guesses a landing. */
  function claimMansionStairs(request) {
    if (request.handled || northOwnsStairs(request.player)) return;
    const location = request.player.getLocation();
    if (request.objectId === MANSION_STAIRS_UP_ID && location.getZ() === 0) {
      request.player.moveTo(new Location(stairsColumn(request.player), STAIRS_TOP.y, STAIRS_TOP.z));
      request.handled = true;
    } else if (request.objectId === MANSION_STAIRS_DOWN_ID && location.getZ() === 1) {
      request.player.moveTo(new Location(stairsColumn(request.player), STAIRS_BASE.y, STAIRS_BASE.z));
      request.handled = true;
    }
  }

  /**
   * The basement ladder is also a blocked-click loc. Capture 1694 tick [6698]
   * shows a plain Climb-down from (2569,3271) through (2570,3268) to the
   * basement; Ladders would otherwise guess a surface landing and preempt
   * handleTravel. Claim only the two mansion tiles; the climb itself is the shared
   * one (sequences 827 and 828, d4cf049a51874054b417a1a712bddfcc [1770-1771, 1793-1794]).
   */
  function claimMansionBasementLadder(request) {
    if (request.handled) return;
    const { player, objectId, object } = request;
    const location = object?.getLocation?.();
    if (!player || !location) return;
    if (objectId === MANSION_BASEMENT_LADDER_ID
      && location.getX() === 2570 && location.getY() === 3267 && location.getZ() === 0) {
      api.emitCustomEvent("ladders:climbDown", { player, destination: new Location(MANSION_BASEMENT.x, MANSION_BASEMENT.y, MANSION_BASEMENT.z) });
      request.handled = true;
    } else if (objectId === BASEMENT_LADDER_ID
      && location.getX() === 2544 && location.getY() === 9694 && location.getZ() === 0) {
      api.emitCustomEvent("ladders:climbUp", { player, destination: new Location(MANSION_FROM_BASEMENT.x, MANSION_FROM_BASEMENT.y, MANSION_FROM_BASEMENT.z) });
      request.handled = true;
    }
  }

  /** Looting the hideout chest after Alomone's death recovers the family armour. */
  function handleHideoutChest(event) {
    if (event.objectId !== HIDEOUT_CHEST_ID) return;
    const option = actionOf(event);
    if (!option.includes("search") && !option.includes("open")) return;
    event.handled = true;
    const { player } = event;
    if (
      side(player) !== SIDE_CARNILLEAN ||
      quest.getStage(player) < STAGE_FINISHED_SIDE_TASK ||
      quest.isComplete(player) ||
      has(player, ARMOUR) ||
      armourGiven(player)
    ) {
      player.sendMessage("You search the chest but find nothing.");
      return;
    }
    searchChest(event, {
      openId: HIDEOUT_CHEST_OPEN_ID,
      itemId: ARMOUR,
      found: "You find some armour in the chest.",
      ready: () => side(player) === SIDE_CARNILLEAN && quest.getStage(player) >= STAGE_FINISHED_SIDE_TASK && !quest.isComplete(player)
        && !armourGiven(player),
      taken: () => syncAuxiliaryState(player),
    });
  }

  /** Clivet rides off on the raft after the player refuses him; he does not come back. */
  function clivetLeaves(player) {
    raftFade(player, true);
    TaskManager.submit(new CountdownTask(player, CLIVET_LEAVES_REMOVE_TICKS, () => {
      if (player.isRegistered?.() === false) return;
      if (side(player) === SIDE_CARNILLEAN && quest.getStage(player) < STAGE_CHOSEN_SIDE) setStage(player, STAGE_CHOSEN_SIDE);
      ensureQuestNpcs(player);
    }));
    TaskManager.submit(new CountdownTask(player, CLIVET_LEAVES_HOLD_TICKS, () => {
      if (player.isRegistered?.() !== false) raftFade(player, false);
    }));
    TaskManager.submit(new CountdownTask(player, RAFT_CLOSE_OVERLAY_TICKS + 1, () => {
      if (player.isRegistered?.() !== false) player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
    }));
  }

  function correctValves(value) {
    let correct = 0;
    while (correct < VALVE_IDS.length
      && ((value >> correct) & 1) === ((VALVE_TARGET >> correct) & 1)) correct++;
    return correct;
  }

  function objectTileOf(event) {
    const point = event.object?.getLocation?.() ?? event.location;
    if (!point) return null;
    return typeof point.getX === "function"
      ? { x: point.getX(), y: point.getY(), z: point.getZ() }
      : point;
  }

  function handleValve(event) {
    const index = VALVE_IDS.indexOf(event.objectId);
    if (index === -1) return;
    const { player } = event;
    const right = ((attr(player, VALVES_ATTR) >> index) & 1) === VALVE_RIGHT;
    const direction = right ? "right" : "left";
    const turn = right ? "left" : "right";
    api.sendMultiChatboxPrompt(
      player,
      `The valve is currently turned to the ${direction}.`,
      `Turn it to the ${turn}.`,
      () => {
        const value = attr(player, VALVES_ATTR);
        setAttr(player, VALVES_ATTR, right ? value & ~(1 << index) : value | (1 << index));
        player.getPacketSender().sendSoundEffect(RAFT_SOUND, 1, 0);
        raftBox(player, `You turn the valve to the ${turn}. Beneath your feet you hear the sudden sound of rushing water.`);
      },
      "Do nothing.",
      () => raftBox(player, "You leave the valve alone.")
    );
    event.handled = true;
  }

  // The raft's lines are message boxes (Wiki Transcript:Hazeel Cult has them as {{tbox}}), each with its
  // mesbox chat line. rsprox 226/01694.txt ticks 6569-6575: the box, with no "Click here to continue",
  // and the fade out (fade_overlay, 174) with synth 2372 delay 30; the teleport three ticks later (6572);
  // the fade back in with the box again, now continuable, a tick after that (6573); the overlay closes
  // two ticks later.
  const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
  const FADE_OVERLAY = 174;
  const FADE_SCRIPT = 948;
  const FADE_CYCLES = 50;
  const RAFT_SOUND = 2372;
  const RAFT_MOVE_TICKS = 3;
  const RAFT_FADE_IN_TICKS = 4;
  const RAFT_CLOSE_OVERLAY_TICKS = 6;

  function raftBox(player, text, canContinue = true) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    if (canContinue) player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
    else StatementDialogue.send(player, text, false);
  }

  function raftFade(player, out) {
    const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
    player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
  }

  function rideRaft(player, tile, text) {
    raftBox(player, text, false);
    raftFade(player, true);
    player.getPacketSender().sendSound(RAFT_SOUND, 1, 30);
    const movement = player.getMovementQueue();
    movement.setBlockMovement(true).reset();
    const aboard = onTheWay(player);
    let ticks = 0;
    let landed = false;
    TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(1, player, false); }
      execute() {
        ticks++;
        if (!player.isRegistered()) return void this.stop();
        if (ticks === RAFT_MOVE_TICKS && aboard()) {
          player.moveTo(new Location(tile.x, tile.y, tile.z));
          landed = true;
        }
        if (ticks === RAFT_FADE_IN_TICKS) {
          movement.setBlockMovement(false);
          raftFade(player, false);
          if (landed) raftBox(player, text);
          else player.getPacketSender().sendInterfaceRemoval();
        }
        if (ticks >= RAFT_CLOSE_OVERLAY_TICKS) this.stop();
      }
      /** The ride's end, and any cancelled ride's: the player can move and see again. */
      stop() {
        movement.setBlockMovement(false);
        if (player.isRegistered()) player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
        super.stop();
      }
    })());
  }

  function handleRaft(event) {
    if (event.objectId !== RAFT_ID) return;
    const { player } = event;
    event.handled = true;
    // Wiki Transcript:Hazeel Cult, "Trying to use the raft": before the player has chosen a side.
    if (quest.getStage(player) < STAGE_CHOSEN_SIDE) {
      api.emitCustomEvent("npc-dialogue:start", { player, npcId: NpcIdentifiers.CLIVET, variant: "starting-off-trying-to-use-the-raft" });
      return;
    }
    const tile = objectTileOf(event);
    const atCave = tile && tile.x === CAVE_RAFT_TILE.x && tile.y === CAVE_RAFT_TILE.y
      && (tile.z ?? 0) === CAVE_RAFT_TILE.z;
    if (!atCave) {
      rideRaft(player, RAFT_RETURN_TILE, "The raft flows back to the cave entrance.");
      return;
    }
    const correct = correctValves(attr(player, VALVES_ATTR));
    if (correct === 0) {
      raftBox(player, "The current is flowing against the raft. It won't move.");
    } else if (correct === VALVE_IDS.length) {
      rideRaft(player, HIDEOUT_TILE, "The raft washes up the sewer until it reaches the end of the passage.");
    } else {
      const stop = RAFT_STOPS[correct];
      rideRaft(player, stop.tile, `The raft washes up the sewer and stops at the ${stop.name} island. You'll need to find the right combination of the five sewer valves above if you want to go further.`);
    }
  }

  /**
   * Spawns one owner-only NPC per key for the player, if that key is not already tracked.
   * Only actors tracked by this plugin are removed; SOTN's marked copies belong to it.
   */
  function spawnTracked(player, key, id, tile, wanderRadius = 0) {
    const entry = npcsByPlayer.get(player) ?? {};
    if (!entry[key]) {
      const npc = api.spawnNpc({ ...tile, id, owner: player, ownerOnly: true, wanderRadius });
      if (npc) {
        npc.__skipDefaultRespawn = true;
        entry[key] = npc;
      }
    }
    npcsByPlayer.set(player, entry);
  }

  /** Sir Ceril is murdered as Secrets of the North starts. */
  function cerilMurdered(player) {
    const request = { player, key: "secrets_of_the_north", stage: 0 };
    api.emitCustomEvent("quest:get-stage", request);
    return request.stage > 0;
  }

  function removeTracked(player, key) {
    const entry = npcsByPlayer.get(player);
    if (!entry?.[key]) return;
    api.removeNpc(entry[key]);
    delete entry[key];
  }

  /** Hazeel allies retain their living contacts; killed Alomone and arrested Jones do not return. */
  function ensureQuestNpcs(player) {
    if (!player) return;
    if (cerilMurdered(player)) removeTracked(player, "ceril");
    else spawnTracked(player, "ceril", NpcIdentifiers.CERIL_CARNILLEAN, CERIL_TILE);
    // Capture 106134: Clivet leaves on the raft [17543]; from then on he is in the hideout.
    if (side(player) === SIDE_CARNILLEAN && quest.getStage(player) >= STAGE_CHOSEN_SIDE) {
      removeTracked(player, "clivet");
      spawnTracked(player, "hideoutClivet", NpcIdentifiers.CLIVET_2, CLIVET_HIDEOUT_TILE, PACING_RADIUS);
    } else spawnTracked(player, "clivet", NpcIdentifiers.CLIVET, CLIVET_TILE);
    if (quest.isComplete(player) && side(player) === SIDE_CARNILLEAN) return;
    spawnTracked(player, "jones", NpcIdentifiers.BUTLER_JONES, JONES_TILE, PACING_RADIUS);
    const alomoneDead = side(player) === SIDE_CARNILLEAN && quest.getStage(player) >= STAGE_FINISHED_SIDE_TASK;
    if (!alomoneDead) {
      spawnTracked(player, "alomone", NpcIdentifiers.ALOMONE, ALOMONE_TILE);
      if (side(player) === SIDE_CARNILLEAN && alomoneHostile(player)) npcsByPlayer.get(player).alomone?.setNpcTransformationId?.(NpcIdentifiers.ALOMONE_2);
    } else {
      const entry = npcsByPlayer.get(player);
      if (entry?.alomone) api.removeNpc(entry.alomone);
      if (entry) delete entry.alomone;
    }
  }

  function handleSharedStageChanged({ player, key }) {
    if (key === "secrets_of_the_north") ensureQuestNpcs(player);
  }

  function clearNpcs(player) {
    const entry = npcsByPlayer.get(player);
    if (!entry) return;
    for (const npc of Object.values(entry)) api.removeNpc(npc);
    npcsByPlayer.delete(player);
  }

  /** Completion rebuilds only the contacts who remain alive on the chosen branch. */
  function completeQuest(player) {
    if (!quest.complete(player)) return;
    syncAuxiliaryState(player);
    clearNpcs(player);
    ensureQuestNpcs(player);
  }

  /**
   * The animation live gives a line's chat head. Its last digit counts the rows the words take on every recorded line
   * (554 to 557 for one to four), so the line that names the player goes by the rows their name makes.
   */
  function setRecordedHead(request) {
    const { player, playing, step } = request;
    if (playing?.page !== TRANSCRIPT_PAGE) return;
    const words = step?.player ?? step?.text ?? step?.npc;
    const speaker = step?.player === undefined ? step?.speaker ?? request.definition?.getName?.() : "player";
    const head = CHATHEADS[speaker]?.[words];
    if (head === undefined) return;
    request.expression = words.includes(NAME_PLACEHOLDER)
      ? head + ChatTextLayout.wrap(words.replaceAll(NAME_PLACEHOLDER, player.getDisplayName())).length - CHATHEAD_ROWS_WITH_NAME
      : head;
  }

  /** Fills the wiki transcript's "[player name]" blank in Ceril's start. */
  function fillPlayerName(request) {
    if (!request?.player || typeof request.text !== "string") return;
    if (!CERIL_IDS.has(request.npcId)) return;
    if (!request.text.includes("[player name]")) return;
    request.text = request.text.replace(/\[player name\]/gi, request.player.getDisplayName());
  }

  /** The armour hand-in's fake reward scroll (5 coins, no quest point), per the wiki. */
  function openPartialCompletionScroll(player) {
    const packet = player.getPacketSender();
    const updater = player.getFrameUpdater?.();
    const setText = (uid, text) => {
      updater?.clear?.(uid);
      packet.sendString(String(text ?? ""), uid);
    };
    packet.sendInterfaceRemoval();
    restoreAtCompletion(api, player);
    packet.sendJingle(PARTIAL_SCROLL_JINGLE, 5418);
    packet.sendInterface(COMPLETED_GROUP);
    packet.sendInterfaceFlagsRange((COMPLETED_GROUP << 16) | COMPLETED_CLOSE_CHILD, -1, -1, 1 << 1);
    setText((COMPLETED_GROUP << 16) | COMPLETED_TITLE_CHILD, "Congratulations!");
    setText((COMPLETED_GROUP << 16) | COMPLETED_NAME_CHILD, "You have... kind of... completed Hazeel Cult!");
    const model = (COMPLETED_GROUP << 16) | COMPLETED_REWARD_ITEM_CHILD;
    packet.sendItemOnInterfaces(model, SCROLL_VALVE, SCROLL_VALVE_ZOOM);
    packet.sendInterfacePosition?.(model, ...SCROLL_VALVE_POSITION);
    const points = Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0;
    setText((COMPLETED_GROUP << 16) | COMPLETED_POINTS_CHILD, `Total Quest Points: ${points}`);
    const lines = ["You are awarded:", `${PARTIAL_SCROLL_REWARD} Coins`];
    for (let i = 0; i < COMPLETED_LINE_COUNT; i++) {
      setText((COMPLETED_GROUP << 16) | (COMPLETED_FIRST_LINE_CHILD + i), lines[i] ?? "");
    }
  }

  /** The chat closes as its last box is continued; the scroll opens once it has, that same tick. */
  function showPartialCompletionScroll(player) {
    player.getPacketSender().afterInterfaceRemoval(() => {
      if (player.isRegistered?.() !== false) openPartialCompletionScroll(player);
    });
  }

  function handleBootstrapComplete({ player }) {
    syncAuxiliaryState(player);
  }

  function handleLogin({ player }) {
    if (has(player, HAZEEL_MARK)) setAttr(player, MARK_GIVEN_ATTRIBUTE, true);
    syncAuxiliaryState(player);
    ensureQuestNpcs(player);
    refreshQuestList(player);
  }

  function handleZoneEnter({ player }) {
    ensureQuestNpcs(player);
  }

  function handleLogout({ player }) {
    if (player) arrestPending.delete(player);
    if (player) Return.forget(player);
    if (player) clearNpcs(player);
  }

  quest = registerQuest(api, {
    key: "hazeel_cult",
    name: "Hazeel Cult",
    varpId: VARP_HAZEEL_CULT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.THIEVING.getIndex(), amount: 1500, label: "Thieving" }],
    scrollItemId: SCROLL_VALVE,
    scrollItemZoom: SCROLL_VALVE_ZOOM,
    scrollItemPosition: SCROLL_VALVE_POSITION,
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 6325,
    rewardItemLabel: "2,000 Coins",
    buildJournal,
    onReward: grantReward,
  });

  api.onCustomEvent("player:bootstrap-complete", handleBootstrapComplete);
  api.persistAttribute(MARK_GIVEN_ATTRIBUTE, false);
  api.persistAttribute(SEWER_CHAT_ATTRIBUTE, false);
  api.persistAttribute(TOLD_OF_DOG_ATTRIBUTE, false);
  api.persistAttribute(ALOMONE_HOSTILE_ATTRIBUTE, false);
  api.persistAttribute(ARMOUR_GIVEN_ATTRIBUTE, false);
  api.persistAttribute(SCROLL_GIVEN_ATTRIBUTE, false);
  api.persistAttribute(SIDE_ATTR);
  api.persistAttribute(VALVES_ATTR, VALVE_INITIAL);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", moveStageWithLine);
  api.onCustomEvent("npc-dialogue:line", markWithLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", skipToAfterArmour);
  api.onCustomEvent("npc-dialogue:line", giveScrollLine);
  api.onCustomEvent("npc-dialogue:line", setRecordedHead);
  api.onCustomEvent("npc-dialogue:line", handleAlomoneLine);
  api.onCustomEvent("npc-dialogue:line", fillPlayerName);
  api.onCustomEvent("npc-dialogue:line", handleArrestLine);
  api.onCustomEvent("hazeel-cult:get-side", answerPublicSideQuery);
  api.onCustomEvent("quest:stage-changed", handleSharedStageChanged);
  api.onCustomEvent("ladders:climb", claimMansionStairs);
  api.onCustomEvent("ladders:climb", claimMansionBasementLadder);
  api.onItemOnObject(handlePoisonRange, { noted: false });
  api.onItemOnObject(handleClausRange);
  api.onObjectInteraction(inspectRange);
  api.onItemOnObject(handleScrollChest, { noted: false });
  api.onObjectRoute(routeMansionStairs);
  api.onObjectInteraction(handleEvidenceCupboard);
  api.onObjectInteraction(handleCrate);
  api.onObjectInteraction(handleSecretWall);
  api.onObjectInteraction(handleScrollChest);
  api.onObjectInteraction(handleValve);
  api.onObjectInteraction(handleRaft);
  api.onObjectInteraction(handleTravel);
  api.onObjectInteraction(handleHideoutChest);
  ArriveDelay.ignoreInputWhenDue(api);
  api.onCustomEvent("npc:respawn-ticks", alomoneDied);
  api.onZoneEnter(MANSION_ZONE, handleZoneEnter);
  api.onZoneEnter(SEWER_ZONE, handleZoneEnter);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDisconnect(handleLogout);
};
