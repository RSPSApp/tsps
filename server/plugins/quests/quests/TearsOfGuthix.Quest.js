/**
 * Tears of Guthix (members).
 *
 * Words come from the "Tears of Guthix" transcript page; this plugin supplies the
 * variant selector for Juna (Quest Helper models her as a loc, and so does the
 * cache: the placed multiloc 3193), the start hook, the prose-condition answers
 * and the magic-stone/stone-bowl crafting.
 *
 * Stages (canonical varbit 451 "TOG_JUNA_BOWL", bits 0-1 of shared varp 449;
 * cache quest row 145 completes at 2): 0 not started, 1 told Juna a story /
 * make the bowl, 2 complete. Stage changes write the varbit, never the whole
 * varp, because the minigame's stories/counters are sibling varbits (452+).
 *
 * Flow: talk to Juna (43 Quest Points); the first time she goes straight into her introduction ->
 * "Okay..." / "Yes." checks the requirements -> the camera pan step sets stage 1 -> cross the chasm
 * on a light creature with the lit sapphire lantern -> mine Magical rocks (20 Mining, pickaxe) ->
 * chisel the Magic stone into a Stone bowl -> climb back up the south rocks and talk to Juna with
 * the bowl ("returning-with-a-stone-bowl") -> the completion action takes the bowl and completes
 * (1 QP, 1000 Crafting XP, minigame access).
 *
 * The timings, messages, animations and sounds come from two rev 242 rsprox recordings of the
 * whole quest (local 1001964 and 1002071; see docs/quests/tears-of-guthix/README.md) and sit with
 * the constants that use them.
 *
 * The minigame after the quest (Juna's eligibility, the cave and the tears) is
 * plugins/minigames/TearsOfGuthix.plugin.js, and the chasm's drifting light creatures are its
 * Chasm.TearsOfGuthix.js. This file routes Juna's loc to her transcripts, keeps varbit 451 (her
 * multiloc: "Story" appears once the quest is done) in step with the stage, and plays the random
 * story she is told, out of the stories for quests the player has completed.
 *
 * Source: https://github.com/GregHib/void/blob/2b8e267836a8469757c73694ea4d57f2f1c28458/game/src/main/kotlin/content/area/misthalin/lumbridge/swamp/chams_of_tears/Juna.kt
 * (plus quest/member/tears_of_guthix/TearsOfGuthix.kt) for the refusal lines the recordings do
 * not cover. Temple of Ikov does not track the Lucien choice, so both Lucien story conditions
 * answer false. The surface Dark hole's rope entry belongs to shared world travel.
 *
 * Chasm of Tears (cache region 12948, plane 2), from the cache and the shared
 * world data:
 * - The tunnel 6659 (swamp surface) drops into the chasm floor at 3219,9532,2.
 * - Juna is the placed multiloc 3193 at 3252,9516,2: it resolves to the cache
 *   locs 28928/28929 ("Juna", Talk-to, and Story once the quest is done) by
 *   varbit 451, the quest's own stage varbit, so she is on the chasm floor
 *   with the player and the Talk-to handler matches her resolved name. (NPC
 *   5785 also exists but the shared spawn has it a floor up and the cache
 *   gives that NPC no menu option; Juna is talked to as the loc.)
 * - The pool between the ledges is clipped. The light creatures float over it;
 *   both the Attract option and the lantern use reach one from the ledge
 *   (LANTERN_APPROACH_TILES, ATTRACT_APPROACH_TILES, the lantern only in sight), and the crossing
 *   lands on the far side (3224,9504 from the north; 3224,9530 from the south).
 * - The chasm's rocks (6672 on the south shelf, 6673 by the north ledge) move
 *   the player to the tile beyond the rock (rock x +- 1); 6672 only goes down.
 */
const { onTheWay, taken } = require("../../world/Landing");
const Talk = require("../tearsofguthix/Talk.TearsOfGuthix");

module.exports = function registerTearsOfGuthixQuest(api) {
  const { Animation, Flag, ForceMovement, Skill, ItemIdentifiers, NpcIdentifiers,
    ObjectIdentifiers, Location, Task, TaskManager } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, getRegisteredQuests, loadTranscripts,
    questStartMessage } = require("../QuestRuntime");
  const mining = require("../../skills/Mining.plugin.js");
  const { holdSceneClicks } = require("../QuestScenes");
  const Chasm = require("../../minigames/tearsofguthix/Chasm.TearsOfGuthix");
  const Juna = require("../../minigames/tearsofguthix/Juna.TearsOfGuthix");

  const JUNA_NPC_ID = NpcIdentifiers.JUNA;
  const PAGE = Talk.QUEST_PAGE;
  const CHATHEADS = require("../data/tears-of-guthix-chatheads.json");

  const VARP_TEARS_OF_GUTHIX = 449;
  const STAGE_NOT_STARTED = 0;
  const STAGE_STONE_BOWL = 1;
  const STAGE_COMPLETE = 2;

  const MIN_QUEST_POINTS = 43;
  const MIN_MINING_LEVEL = 20;
  const MIN_CRAFTING_LEVEL = 20;

  const MAGIC_STONE_ITEM_ID = ItemIdentifiers.MAGIC_STONE;
  const STONE_BOWL_ITEM_ID = ItemIdentifiers.STONE_BOWL;
  const CHISEL_ITEM_ID = ItemIdentifiers.CHISEL;
  const LIT_SAPPHIRE_LANTERN_ITEM_ID = ItemIdentifiers.SAPPHIRE_LANTERN_3;

  const MAGICAL_ROCK_IDS = new Set([
    ObjectIdentifiers.MAGICAL_ROCKS,
    ObjectIdentifiers.MAGICAL_ROCKS_2,
    ObjectIdentifiers.MAGICAL_ROCKS_3,
  ]);
  /** Juna is a loc; her name carries the cache's colour tags. */
  const JUNA_LOC_NAME = "<col=ffff00>Juna</col>";
  /** tog_juna_bowl: the quest stage as Juna's multiloc reads it (bits 0-1 of varp 449). */
  const JUNA_BOWL_VARBIT = 451;
  /**
   * The chasm's light creatures are tog_light_creature (401), which varbit 451 shows as the
   * Attract-able 5435 from stage 1: interaction events carry that resolved id.
   */
  const LIGHT_CREATURE_NPC_ID = NpcIdentifiers.LIGHT_CREATURE_4;
  /** The two chasm slopes: 6672 (tog_climbing_rocks_down) on the south shelf, 6673 (tog_climbing_rocks_up) by the north ledge. */
  const SOUTH_ROCKS_ID = ObjectIdentifiers.ROCKS_27;
  const CHASM_ROCK_IDS = new Set([SOUTH_ROCKS_ID, ObjectIdentifiers.ROCKS_28]);
  /**
   * rsprox local 1001964/1002071 and 1696/1698: the climb moves the player at once to the tile
   * beyond the rock (rock x +-1) with an exact move from the tile they left over 100 client cycles,
   * facing west, and climbing_loop (2454, 5 loops). Going east (down the slope) the player first turns their back to it
   * (1001964 ticks 19354, 19638) and it is tog_climb_slope_down (2050) two ticks after their last step
   * (1001964 ticks 19353 -> 19355, 19637 -> 19639); going west, up 6673, tog_climb_slope_up (2049) one tick after (19482
   * -> 19483). 6672 only goes down: from its east side the player turns to it and gets the
   * message a tick after the last step (1696 tick 326). The interaction itself runs a tick after
   * the last step here, so the delays below count from it.
   */
  const CLIMB_DOWN_ANIMATION = 2050;
  const CLIMB_UP_ANIMATION = 2049;
  const CLIMB_DOWN_DELAY_TICKS = 1;
  const CLIMB_UP_DELAY_TICKS = 0;
  const CLIMB_CYCLES = 100;
  const CLIMBING_LOOP_SOUND = 2454;
  const CLIMBING_LOOP_COUNT = 5;
  const TOO_UNEVEN_MESSAGE = "You could climb down here, but it is too uneven to climb up.";
  /** ForceMovement directions (PlayerSession: 0 north, 1 east, 2 south, 3 west). */
  const FACE_NORTH = 0;
  const FACE_SOUTH = 2;
  const FACE_WEST = 3;
  const TICK_CYCLES = 30;
  /** Recorded landings: the magical-rock shelf, and the north edge by the creature spawns. */
  const ROCK_SIDE_LANDING = [3224, 9504, 2];
  const JUNA_SIDE_LANDING = [3224, 9530, 2];

  const CHASM_PLANE = 2;
  /**
   * A creature this near sees a lantern used on it: 8 tiles is taken (rsprox.com 100229f7 t462), 9 is refused
   * (100229f7 t455, 97d9f5be t575).
   */
  const LANTERN_SIGHT_TILES = 8;
  /**
   * How near the player walks before the lantern's use is answered. Inferred: from farther off they run and are
   * answered at 10 (97d9f5be t569-571, 117ff6dd t16031, t16039), nearer without a step (100229f7 t455, 97d9f5be t575,
   * rsprox.net 1698 t6848). They also walk until the creature is in sight: 6 tiles from one that is not, they run
   * two tiles first (117ff6dd t16046); every other recorded click is answered with it in sight.
   */
  const LANTERN_APPROACH_TILES = 10;
  /**
   * Ours: Attract walks this near and is then taken. Live takes it where the lantern is refused, 9 tiles away and
   * 8 on the next tick (rsprox.net 3308 t435); no recording shows a refused Attract.
   */
  const ATTRACT_APPROACH_TILES = 8;
  /** South of this y is the magical-rock shelf; north of it is the Juna-side ledge. */
  const CHASM_MIDDLE_Y = 9515;
  /**
   * The approach (rsprox local 1001964 tick 19492, 1002071 tick 5774): with the attract line the
   * creature comes one tile a tick onto the player's tile, diagonally until in line and then
   * straight (1001964: 3228,9522 to 3231,9527 from the next tick; 1002071: 3234,9524 to 3231,9529),
   * and the player floats up two ticks after it arrives. Ours: a creature that has not arrived in
   * 20 ticks gives up. With no creature to come (a second player's crossing) the float waits the
   * seven ticks 1001964 took in all.
   */
  const TOG_FLOAT_AFTER_ARRIVAL_TICKS = 2;
  const FACE_AHEAD_TILES = 10;
  const LIGHT_CREATURE_APPROACH_LIMIT = 20;
  const TOG_FLOAT_DELAY_TICKS = 7;
  /**
   * The float (both recordings): tog_player_float_up (2046) with a still exact move of 50 cycles
   * facing south; from the fourth tick the player moves a tile a tick (four tiles straight south,
   * then diagonally until in line with the landing, then straight: 1001964 3231,9527 to 9523,
   * 3224,9516, 3224,9504 at tick 19525), and tog_player_float_down (2047) two ticks after the last
   * step, when the float has lasted the path's length + 5 ticks (28 from y 9527, 30 from 9529).
   * The player can move again the tick after.
   */
  const TOG_FLOAT_UP_ANIMATION = 2046;
  const TOG_FLOAT_DOWN_ANIMATION = 2047;
  const TOG_FLOAT_HOLD_CYCLES = 50;
  const TOG_FLOAT_POSE_TICKS = 5;
  const TOG_CARRY_FIRST_STEP_TICK = 4;
  /**
   * From the float-up tick to the float-down's, every stance is tog_player_float_across, with none to run
   * (all eight crossings: 55eb9510 t5780-5810, 100229f7 t471-496, 97d9f5be t585-613, effb0007 t20433-20462).
   */
  const TOG_FLOAT_ACROSS_ANIMATION = 2048;
  const FLOATING_STANCES = [...Array(6).fill(TOG_FLOAT_ACROSS_ANIMATION), -1];
  /**
   * The creature carries the player (1001964 and 1002071 agree): on the float-up tick it telejumps
   * to the tile south-west of the player, plays light_creature_grow and becomes
   * tog_light_creature_transition, with synth light_creature_up; the next tick it becomes
   * tog_light_creature_carrying, and from the fourth tick it moves a tile a tick under the player,
   * a tile south-west of them. On the float-down tick it plays light_creature_shrink with synth
   * light_creature_down. The next tick it is the plain creature again, hops two tiles north-east
   * (3223,9503 to 3225,9505) and drifts off north.
   */
  const LIGHT_CREATURE_GROW_ANIMATION = "light_creature_grow";
  const LIGHT_CREATURE_SHRINK_ANIMATION = "light_creature_shrink";
  const LIGHT_CREATURE_TRANSITION_NPC = "tog_light_creature_transition";
  const LIGHT_CREATURE_CARRYING_NPC = "tog_light_creature_carrying";
  const LIGHT_CREATURE_UP_SOUND = 1799; // light_creature_up
  const LIGHT_CREATURE_DOWN_SOUND = 1792; // light_creature_down
  const LIGHT_CREATURE_STRAIGHT_STEPS = 4;
  const LIGHT_CREATURE_RELEASE_HOP = 2;
  /**
   * Down into the chasm (While Guthix Sleeps): over CHASM_DROP, one tile straight on and then as the crossing goes, and
   * the screen goes black the tick after the last step (rsprox 226/1696 t412-425, 227/552 t14218-14226, 227/1754
   * t19414-19423, 227/910655 t2860-2884 from the south shelf, 234/3308 t450-458). The rest is wgs/Descent.
   */
  const CHASM_DROP = [3224, 9524, 2];
  const CHASM_DROP_STRAIGHT_STEPS = 1;
  /** The two ways, in the menu a player who can go down gets on the lantern's tick, or a tick after Attract. */
  const ACROSS_OPTION = "Travel across the chasm.";
  const INTO_OPTION = "Travel into the chasm.";
  const ATTRACT_MENU_DELAY_TICKS = 1;
  const ATTRACT_MESSAGE = "The light creature is attracted to your beam and comes towards you...";
  const TOO_FAR_MESSAGE = "That light creature is too far away to see you clearly.";
  const NO_LANTERN_MESSAGE = "You don't have anything to attract the light creature with.";

  /**
   * Mining the magical rocks (rsprox local 1001964 tick 19605, 1002071 tick 5812): a tick after
   * the last step (when the interaction runs here), "You swing your pick at the rock." with the
   * pickaxe's animation; five ticks later the stone, "You manage to mine some stone." and the
   * animation stops. No Mining XP.
   */
  const MINE_SWING_DELAY_TICKS = 0;
  const MINE_STONE_DELAY_TICKS = 5;
  const MINE_SWING_MESSAGE = "You swing your pick at the rock.";
  const MINE_STONE_MESSAGE = "You manage to mine some stone.";
  /** The chisel on the stone (1001964 tick 19618): human_opalcutting and synth chisel on the same tick. */
  const CHISEL_ANIMATION = "human_opalcutting";
  const CHISEL_SOUND = 2586;

  const START_HOOK = "quest:tears-of-guthix:start";
  const COMPLETE_ACTION_ID = "BitWHU";
  /**
   * "The camera pans south ..." (between "But first you will need to make a bowl" and "There is a
   * cave on the south side"). Live starts the quest here, not at "Yes." (1001964 tick 19454:
   * varbit 451 0 -> 1, the start message and cam_moveto 3232,9507 height 700 rates 5/3 with the
   * line), and resets the camera when the conversation closes after "Mine some stone ..." (19473).
   */
  const CAMERA_PAN_STEP_ID = "ZFn96I";
  const CAMERA_PAN = { x: 3232, y: 9507, height: 700, rate: 5, rate2: 3 };
  const LAST_START_LINE = "Mine some stone from that cave, make it into a bowl, and bring it to me, and then I will let you catch the Tears.";
  /**
   * Juna's first Talk-to goes straight to "A story?" with no opening menu, and her introduction's
   * last line sets varbit 452 (1001964 ticks 19369-19407, 1002071 ticks 5699-5719); once she has
   * introduced herself the menu shows (every later recorded Talk-to).
   */
  const STORY_OPTION = "A story?";
  const INTRO_LAST_LINE = "Then you can drink of the power of balance, which will make you stronger in whatever area you are weakest.";
  /** "(A random story is selected from below.)" in the quest, and Juna's own "List of stories". */
  const RANDOM_STORY_STEP_IDS = new Set(["s6cYli", "nBzoOC"]);
  /** Juna's "You tell Juna some stories of your adventures." box, which the export lost. */
  const TELL_STORIES_STEP_ID = "0upJBS";
  /** The quest's own copy of it is a statement box (1001964 tick 19414), and so is hers (133b499a t25, 303ae327 t28, 8d970671 t26). */
  const QUEST_TELL_STORIES_STEP_ID = "zK1Z1j";
  const TELL_STORIES_MESSAGE = "You tell Juna some stories of your adventures.";
  const RANDOM_STORIES_VARIANT = "starting-off-random-stories";

  const SCROLL_BOWL_ZOOM = 400;
  const SCROLL_BOWL_POSITION = [78, 128];
  const QUEST_COMPLETE_1_JINGLE = 152;

  const SIDE_CARNILLEAN = 0;
  const SIDE_HAZEEL = 1;

  let quest;
  /** Players with a crossing coming or in flight ({ key, destination, carrying, at: the float's tile }), so a second click does not chain one. */
  const crossings = new WeakMap();
  /** Light creatures coming for or carrying a player now; a second player crosses without one. */
  const carriers = new WeakSet();
  /** Players whose camera the start pan holds. */
  const panned = new WeakSet();
  /** Each player's magical-rock swing (its task key), so a new click replaces it. */
  const swings = new WeakMap();

  const has = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  function questPoints(player) {
    return Number(player.getAttribute("quest.points")) || 0;
  }

  /** Query another quest through QuestRuntime's public cross-plugin contract. */
  function otherQuestComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function hazeelSide(player) {
    const request = { player, side: null };
    api.emitCustomEvent("hazeel-cult:get-side", request);
    return request.side;
  }

  /** Ours: Escape, the run orb, an emote or a side tab does nothing to a player on the way across. */
  function isCarried(player) {
    const crossing = crossings.get(player);
    return crossing?.carrying === true && player.getLocation().equals(crossing.at);
  }

  function hasBowl(player) {
    return has(player, STONE_BOWL_ITEM_ID);
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      const status = { player, lines: [] };
      api.emitCustomEvent("tears-of-guthix:journal", status);
      return [
        "<str>I met Juna the serpent in a deep chasm beneath the</str>",
        "<str>Lumbridge Swamp Caves. I made a bowl out of magical stone in</str>",
        "<str>order to catch the Tears of Guthix.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
        "",
        "Now Juna will let me into the cave to collect the Tears if I",
        "tell her stories of my adventures.",
        "",
        ...status.lines,
      ];
    }
    if (stage >= STAGE_STONE_BOWL) {
      if (hasBowl(player)) {
        return [
          "<str>I met Juna the serpent in a deep chasm beneath the</str>",
          "<str>Lumbridge Swamp Caves.</str>",
          "I made a bowl out of <col=800000>magical stone</col> in order to catch",
          "the <col=800000>Tears of Guthix</col>.",
          "",
          "I should take the bowl to Juna.",
        ];
      }
      return [
        "<str>I met Juna the serpent in a deep chasm beneath the</str>",
        "<str>Lumbridge Swamp Caves.</str>",
        "I must mine <col=800000>magical stone</col> south of the chasm and",
        "use a <col=800000>chisel</col> to make a stone bowl for Juna.",
      ];
    }
    return [
      "I can start this quest by speaking to <col=800000>Juna the serpent</col>",
      "deep in the <col=800000>Lumbridge Swamp Caves</col>.",
      "",
      "I need 43 Quest Points to tell her a story worth hearing.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.CRAFTING, 1000);
  }

  /** Which transcript variant Juna plays, by quest stage. */
  function selectVariant({ npcId, player }) {
    if (npcId !== JUNA_NPC_ID) return null;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return null; // post-quest minigame words are not on the page
    // After the Fractured Archive her first talk is the post-archive one, which the minigame's
    // Juna selector answers (minigames/tearsofguthix/Juna.TearsOfGuthix); yield to it once.
    const archive = { player, key: "the_fractured_archive", complete: false };
    api.emitCustomEvent("quest:is-complete", archive);
    if (archive.complete === true && player.getAttribute("tears-of-guthix:juna-tfa-talked") !== true) return null;
    if (stage >= STAGE_STONE_BOWL) {
      return hasBowl(player)
        ? "returning-with-a-stone-bowl"
        : "starting-off-talking-to-her-before-making-the-stone-bowl";
    }
    return "starting-off";
  }

  /** Answer Juna's story-picker prose conditions. */
  function answerCondition({ npcId, player, text }) {
    if (npcId !== JUNA_NPC_ID) return null;
    const story = storyCondition(player, text);
    if (story !== null) return story;
    const value = String(text).toLowerCase();
    if (value.includes("stopped the cultists")) {
      return (
        otherQuestComplete(player, "hazeel_cult") &&
        hazeelSide(player) === SIDE_CARNILLEAN
      );
    }
    if (value.includes("helped the cultists")) {
      return (
        otherQuestComplete(player, "hazeel_cult") &&
        hazeelSide(player) === SIDE_HAZEEL
      );
    }
    if (value.includes("has not completed making friends with my arm")) {
      return !otherQuestComplete(player, "making_friends_with_my_arm");
    }
    if (value.includes("has finished making friends with my arm")) {
      return otherQuestComplete(player, "making_friends_with_my_arm");
    }
    if (value.includes("has not finished dragon slayer ii")) {
      return !otherQuestComplete(player, "dragon_slayer_ii");
    }
    if (value.includes("has finished dragon slayer ii")) {
      return otherQuestComplete(player, "dragon_slayer_ii");
    }
    if (value.includes("has not completed a kingdom divided")) {
      return !otherQuestComplete(player, "a_kingdom_divided");
    }
    if (value.includes("completed a kingdom divided")) {
      return otherQuestComplete(player, "a_kingdom_divided");
    }
    // Temple of Ikov stores no side flag, so neither ending is claimed.
    if (value.includes("killed lucien") || value.includes("helped lucien")) return false;
    return null;
  }

  /*
   * Wiki (Tears_of_Guthix, requirements): 43 Quest Points is the only start requirement
   * ("Questreqstart|yes"); 49 Firemaking, 20 Crafting and 20 Mining are "Boostable|yes",
   * "Questreqstart|no". Mining and Crafting are checked against the boostable current level
   * where they are used (the rock and the bowl); Firemaking lights the lantern.
   */

  /** "Yes." to "Start the Tears of Guthix quest?": a player who cannot start it hears no story. */
  function handleStartHook(hook) {
    const { player, npcId } = hook;
    if (npcId !== JUNA_NPC_ID || hook.hook !== START_HOOK || Talk.endsAt(hook)) return;
    if (quest.getStage(player) !== STAGE_NOT_STARTED) return;
    if (questPoints(player) < MIN_QUEST_POINTS) {
      player.sendMessage(`You need at least ${MIN_QUEST_POINTS} Quest Points to start this quest.`);
      hook.end = true;
    }
  }

  /** The camera pan (CAMERA_PAN_STEP_ID): the quest starts here, with the start message and the pan. */
  function startQuest(player) {
    if (quest.getStage(player) !== STAGE_NOT_STARTED) return;
    if (questPoints(player) < MIN_QUEST_POINTS) return;
    quest.setStage(player, STAGE_STONE_BOWL);
    player.sendMessage(questStartMessage(player, quest.name));
    player.getPacketSender().sendCameraMoveTo(CAMERA_PAN.x, CAMERA_PAN.y, CAMERA_PAN.height,
      { rate: CAMERA_PAN.rate, rate2: CAMERA_PAN.rate2, heightRelative: false });
    panned.add(player);
    // Ours: a conversation that closes early (walked away), gives way to another box or loses its player gives the camera
    // back too. Another box, whoever opened it, is left alone.
    const here = onTheWay(player);
    const talk = player.getDialogueManager().getOwner();
    const herBox = () => talk !== undefined && player.getDialogueManager().getOwner() === talk &&
      player.getPacketSender().getChatboxOwner() === talk;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        if (!panned.has(player)) return this.stop();
        if (here() && herBox()) return;
        this.stop();
        resetCamera(player);
      }
    })());
  }

  function resetCamera(player) {
    if (!panned.delete(player)) return;
    player.getPacketSender().sendCameraReset();
  }

  /**
   * Juna's lines: her introduction's last line marks it heard, so does the first of her story of the light
   * creatures, and the quest's last start line gives the camera back, each once the player continues past it.
   */
  function handleJunaLine(request) {
    if (request.npcId !== JUNA_NPC_ID) return;
    const { player } = request;
    if (request.text === INTRO_LAST_LINE && !Juna.introHeard(player)) {
      request.after = () => Juna.markIntroHeard(player);
    } else if (request.text === Juna.LIGHT_CREATURES_LINE) {
      request.after = () => Juna.markLightCreaturesHeard(player);
    } else if (request.text === LAST_START_LINE) {
      request.after = () => resetCamera(player);
    }
  }

  /** The recorded head of each line of the talks with Juna (../data/tears-of-guthix-chatheads.json). */
  function animateHead(event) {
    const { npcId, playing, step } = event;
    if (npcId !== JUNA_NPC_ID || !step || (playing?.page !== PAGE && playing?.page !== Talk.JUNA_PAGE)) return;
    const head = typeof step.player === "string" ? CHATHEADS.player[step.player] : CHATHEADS.npc[step.npc ?? step.text];
    if (head !== undefined) event.expression = head;
  }

  /** "Congratulations! Quest complete!" from the returning-with-a-stone-bowl variant. */
  function handleAction(event) {
    if (Talk.endsAt(event)) return;
    if (event.npcId === JUNA_NPC_ID && event.stepId === CAMERA_PAN_STEP_ID) {
      startQuest(event.player);
      event.handled = true;
      return;
    }
    if (event.stepId !== COMPLETE_ACTION_ID || event.npcId !== JUNA_NPC_ID) return;
    const { player } = event;
    if (quest.getStage(player) !== STAGE_STONE_BOWL || !hasBowl(player)) return;
    player.getInventory().deleteNumber(STONE_BOWL_ITEM_ID, 1);
    quest.complete(player);
    event.handled = true;
    event.end = true;
  }

  function mineMagicStone(event) {
    if (!MAGICAL_ROCK_IDS.has(event.objectId)) return;
    const { player } = event;
    event.handled = true;
    if (quest.isComplete(player)) {
      player.sendMessage("You no longer have any need for this stone.");
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.MINING) < MIN_MINING_LEVEL) {
      player.sendMessage(`You need a Mining level of at least ${MIN_MINING_LEVEL} to mine this rock.`);
      return;
    }
    const pickaxe = mining.findBestPickaxe(player);
    if (!pickaxe) {
      player.sendMessage("You don't have a pickaxe which you can use.");
      return;
    }
    if (has(player, MAGIC_STONE_ITEM_ID)) {
      player.sendMessage("You already have a piece of magic stone.");
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space to mine the stone.");
      return;
    }
    swingAtRock(player, pickaxe);
  }

  /** The mining and chisel lines are spam-type (filterable) in both recordings (1001964 ticks 19608-19618). */
  function spam(player, text) {
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, text);
  }

  /** An inventory action or an attack replaces the swing, as it does any mining. */
  function interruptSwing({ player }) {
    const key = swings.get(player);
    if (!key) return;
    swings.delete(player);
    TaskManager.cancelTasks(key);
  }

  /** The swing and the stone, timed as recorded (MINE_SWING_DELAY_TICKS); moving off stops it. */
  function swingAtRock(player, pickaxe) {
    const previous = swings.get(player);
    if (previous) TaskManager.cancelTasks(previous);
    const key = {};
    swings.set(player, key);
    const at = player.getLocation().clone();
    const swing = () => {
      spam(player, MINE_SWING_MESSAGE);
      player.performAnimation(pickaxe.animation);
    };
    if (MINE_SWING_DELAY_TICKS === 0) swing();
    let tick = 0;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, key, false); }
      execute() {
        tick++;
        if (player.isRegistered?.() === false || !player.getLocation().equals(at) || swings.get(player) !== key) {
          this.stop();
          return;
        }
        // Ours: a death or a teleport on the way gives no stone.
        if (taken(player)) {
          this.stop();
          swings.delete(player);
          return;
        }
        if (tick === MINE_SWING_DELAY_TICKS) {
          swing();
          return;
        }
        if (tick < MINE_SWING_DELAY_TICKS + MINE_STONE_DELAY_TICKS) return;
        this.stop();
        swings.delete(player);
        player.performAnimation(new Animation(-1));
        if (has(player, MAGIC_STONE_ITEM_ID) || player.getInventory().isFull()) return;
        player.getInventory().adds(MAGIC_STONE_ITEM_ID, 1);
        spam(player, MINE_STONE_MESSAGE);
      }
    })());
  }

  /** Chisel a magic stone into a bowl once Juna has asked for one. */
  function handleChiselOnStone(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = (a, b) =>
      (usedItemId === a && usedWithItemId === b) || (usedItemId === b && usedWithItemId === a);
    if (!pair(CHISEL_ITEM_ID, MAGIC_STONE_ITEM_ID)) return;
    event.handled = true;
    if (quest.getStage(player) !== STAGE_STONE_BOWL) {
      player.sendMessage("You should speak to Juna about the Tears of Guthix first.");
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.CRAFTING) < MIN_CRAFTING_LEVEL) {
      player.sendMessage(`You need a Crafting level of at least ${MIN_CRAFTING_LEVEL} to make a stone bowl.`);
      return;
    }
    player.getInventory().deleteNumber(MAGIC_STONE_ITEM_ID, 1);
    player.getInventory().adds(STONE_BOWL_ITEM_ID, 1);
    spam(player, "You make a stone bowl.");
    player.performAnimation(new Animation(api.core.CacheDefinitions.getSeqId(CHISEL_ANIMATION)));
    player.getPacketSender().sendSound(CHISEL_SOUND, 1, 0);
  }

  /** Using a magic stone on Juna has its own wiki variant. */
  function handleStoneOnJuna(event) {
    if (event.itemId !== MAGIC_STONE_ITEM_ID) return;
    const npcId = event.npcId ?? event.target?.getId?.();
    if (npcId !== JUNA_NPC_ID) return;
    event.handled = true;
    startTranscript(api, event.player, JUNA_NPC_ID, PAGE, "starting-off-using-the-magic-stone-on-juna");
  }

  /**
   * Where the light creatures take a player: While Guthix Sleeps answers `menu` (both ways), `into` (down, unasked) or
   * `refusal`; without it they only cross, and only in this quest. Null: no journey.
   */
  function journeyFor(player) {
    const request = { player, menu: false, into: false, refusal: null };
    api.emitCustomEvent("tears-of-guthix:journey", request);
    if (request.menu || request.into || request.refusal) return request;
    return quest.getStage(player) === STAGE_STONE_BOWL ? request : null;
  }

  /** The lit sapphire lantern attracts a Chasm light creature: across to the far side, or down into the chasm. */
  function crossChasm(player, npcLocation, creature = null, { usesLantern = false, menuDelay = 0 } = {}) {
    if (!isChasmLightCreature(npcLocation)) return false;
    const journey = journeyFor(player);
    if (!journey) return false;
    if (!has(player, LIT_SAPPHIRE_LANTERN_ITEM_ID)) {
      player.sendMessage(NO_LANTERN_MESSAGE);
      return true;
    }
    if (crossings.has(player)) return true;
    if (usesLantern && !creatureSeesLantern(player.getLocation(), npcLocation)) {
      player.sendMessage(TOO_FAR_MESSAGE);
      return true;
    }
    if (journey.refusal) player.sendMessage(journey.refusal);
    else if (journey.menu) askJourney(player, creature, { usesLantern, menuDelay });
    else attractCreature(player, creature, { into: journey.into, quest: !journey.into });
    return true;
  }

  /**
   * The menu; the creatures drift on while it is up (226/1696 t401-403), and closing it does nothing (ours). After the
   * lantern the distance is checked again on the choice (ours). Attract's choice is taken at 10 tiles (234/3308 t439).
   */
  function askJourney(player, creature, { usesLantern, menuDelay }) {
    const at = player.getLocation().clone();
    const onTheirWay = onTheWay(player);
    const gone = () => crossings.has(player) || taken(player) || !onTheirWay() || !player.getLocation().equals(at);
    later(player, menuDelay, () => {
      if (player.isRegistered?.() === false || gone()) return;
      // Ours: a box that has opened since the click is left alone.
      if (menuDelay > 0 && player.getPacketSender().getChatboxGroupId() >= 0) return;
      const go = (into) => () => {
        if (gone()) return;
        if (!has(player, LIT_SAPPHIRE_LANTERN_ITEM_ID)) player.sendMessage(NO_LANTERN_MESSAGE);
        else if (usesLantern && creature && !creatureSeesLantern(at, creature.getLocation())) player.sendMessage(TOO_FAR_MESSAGE);
        else attractCreature(player, creature, { into });
      };
      api.sendMultiChatboxPrompt(player, "Select an option", ACROSS_OPTION, go(false), INTO_OPTION, go(true));
    });
  }

  /**
   * The creature comes and carries the player off. Picked from the menu, or down in While Guthix Sleeps, it takes its
   * first step with the message (226/1696 t404-412, 226/1698 t6858-6864, 227/910655 t2859); `quest`: this quest's own
   * crossing starts a tick later (1001964). Both turn to face the way they go the tick after it arrives, in this quest
   * too (55eb9510 t5779, 100229f7 t470, 97d9f5be t584, effb0007 t20432). The player is busy from the tick after the
   * message to the tick after the landing (242/911949 t19493-19528, 242/912056 t5775-5811), so they are held here too.
   */
  function attractCreature(player, creature, { into = false, quest: inQuest = false } = {}) {
    const southSide = player.getLocation().getY() <= CHASM_MIDDLE_Y;
    const destination = into ? CHASM_DROP : southSide ? JUNA_SIDE_LANDING : ROCK_SIDE_LANDING;
    const start = player.getLocation().clone();
    const key = {};
    const carrier = canCarry(creature) ? creature : null;
    crossings.set(player, { key, destination, carrying: false, carrier, into, start });
    player.sendMessage(ATTRACT_MESSAGE);
    const movement = player.getMovementQueue();
    movement.reset();
    movement.setBlockMovement(true);
    const hold = movement.getBlockMovementGeneration();
    if (carrier) {
      carriers.add(carrier);
      carrier.setScriptedMovement(true);
      carrier.getMovementQueue?.().reset();
    }
    // A player who dies or is moved before the float is left alone, and the creature drifts off again. Only this hold is
    // let go: a death's or a teleport's own stays. A teleport they choose is refused while they are held, with nothing
    // used up (ours: no recording shows one tried).
    const abandon = () => {
      TaskManager.cancelTasks(key);
      crossings.delete(player);
      if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
      sendBusy(player, false);
      if (carrier) releaseCreature(carrier, false);
    };
    let arrivedTick = carrier ? -1 : 0;
    let tick = 0;
    // The creature comes a tile a tick onto the player's tile (diagonally until in line).
    const approach = () => {
      const at = carrier.getLocation();
      const dx = Math.sign(start.getX() - at.getX());
      const dy = Math.sign(start.getY() - at.getY());
      // Live sends each tile as an in-place teleport (1001964 ticks 19493-19497), which telejump keeps in view.
      if (dx || dy) carrier.telejump(new Location(at.getX() + dx, at.getY() + dy, at.getZ()));
      if (carrier.getLocation().getX() === start.getX() && carrier.getLocation().getY() === start.getY()) arrivedTick = tick;
    };
    if (carrier && !inQuest) approach();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, key, false); }
      execute() {
        tick++;
        if (player.isRegistered?.() === false || taken(player) || !player.getLocation().equals(start)) {
          this.stop();
          abandon();
          return;
        }
        if (tick === 1) sendBusy(player, true);
        if (arrivedTick < 0) {
          approach();
          if (tick > LIGHT_CREATURE_APPROACH_LIMIT) {
            this.stop();
            abandon();
          }
          return;
        }
        const waited = carrier ? tick - arrivedTick : tick;
        if (carrier && waited === 1) {
          const ahead = new Location(start.getX(), start.getY() + (southSide ? FACE_AHEAD_TILES : -FACE_AHEAD_TILES), start.getZ());
          player.setPositionToFace(ahead);
          carrier.setPositionToFace(ahead);
        }
        if (waited < (carrier ? TOG_FLOAT_AFTER_ARRIVAL_TICKS : TOG_FLOAT_DELAY_TICKS)) return;
        this.stop();
        carry(player, carrier, start, destination);
      }
    })());
  }

  function sendBusy(player, busy) {
    player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId("busy"), busy ? 1 : 0);
  }

  /** A live creature that is not already carrying or coming for someone; a second player crosses without one. */
  function canCarry(creature) {
    return !!creature && typeof creature.setNpcTransformationId === "function" && !carriers.has(creature) &&
      creature.isScriptedMovement?.() !== true;
  }

  /**
   * The tiles the player passes, one a tick: four straight on y first, then diagonally until in
   * line with the landing, then straight on (both recordings; see TOG_CARRY_FIRST_STEP_TICK).
   */
  function carryPath(from, destination, straightSteps = LIGHT_CREATURE_STRAIGHT_STEPS) {
    const path = [];
    let x = from.getX();
    let y = from.getY();
    while (x !== destination[0] || y !== destination[1]) {
      const stepY = Math.sign(destination[1] - y);
      const stepX = path.length < straightSteps && stepY !== 0 ? 0 : Math.sign(destination[0] - x);
      x += stepX;
      y += stepY;
      path.push([x, y]);
    }
    return path;
  }

  /** The stances of the float, or the ones the player had before it. */
  function setFloating(player, floating) {
    const crossing = crossings.get(player);
    if (floating) crossing.stances = player.getRenderAnimations();
    else if (player.getRenderAnimations() !== FLOATING_STANCES) return;
    player.setRenderAnimations(floating ? FLOATING_STANCES : crossing?.stances ?? null);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  /** The float: up, across a tile a tick with the creature beneath, and down (see the constants). */
  function carry(player, carrier, from, destination) {
    const crossing = crossings.get(player);
    if (!crossing) return;
    crossing.carrying = true;
    crossing.at = from.clone();
    const { key, into } = crossing;
    const z = from.getZ();
    const path = into ? carryPath(from, destination, CHASM_DROP_STRAIGHT_STEPS) : carryPath(from, destination);
    const floatTicks = path.length + TOG_FLOAT_POSE_TICKS;
    const movement = player.getMovementQueue();
    movement.reset();
    movement.setBlockMovement(true);
    player.performAnimation(new Animation(TOG_FLOAT_UP_ANIMATION));
    // The way down is While Guthix Sleeps' own, and its recordings were not read for this.
    if (!into) setFloating(player, true);
    // Live sends a still exact move with the float (to1 = to2 = the player's tile, 50 cycles, facing south).
    // North from the shelf (227/910655 t2860, on the way down).
    const facing = destination[1] > from.getY() ? FACE_NORTH : FACE_SOUTH;
    player.setForceMovement(new ForceMovement(from.clone(), new Location(0, 0), 0, TOG_FLOAT_HOLD_CYCLES, facing, 0));
    if (carrier) {
      const cache = api.core.CacheDefinitions;
      carrier.telejump(new Location(from.getX() - 1, from.getY() - 1, z));
      carrier.performAnimation(new Animation(cache.getSeqId(LIGHT_CREATURE_GROW_ANIMATION)));
      carrier.setNpcTransformationId(cache.getNpcId(LIGHT_CREATURE_TRANSITION_NPC));
      player.getPacketSender().sendSound(LIGHT_CREATURE_UP_SOUND, 1, 0);
    }
    let tick = 0;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, key, false); }
      execute() {
        tick++;
        // Gone, or taken elsewhere mid-float (a teleport): the float ends where they are.
        if (player.isRegistered?.() === false || !player.getLocation().equals(crossing.at)) {
          this.stop();
          setFloating(player, false);
          crossings.delete(player);
          player.setForceMovement(null);
          movement.setBlockMovement(false);
          sendBusy(player, false);
          if (carrier) releaseCreature(carrier, false);
          return;
        }
        // Ours: the dead are carried no further across; the respawn takes them, and frees the creature above. The way
        // down answers for its own dead.
        if (!into && taken(player)) {
          player.setForceMovement(null);
          if ((player.getHitpoints?.() ?? 1) <= 0) {
            if (crossing.carrying) sendBusy(player, false);
            crossing.carrying = false;
            setFloating(player, false);
          }
          return;
        }
        if (tick === 1) {
          player.setForceMovement(null);
          if (carrier) carrier.setNpcTransformationId(api.core.CacheDefinitions.getNpcId(LIGHT_CREATURE_CARRYING_NPC));
        }
        const step = path[tick - TOG_CARRY_FIRST_STEP_TICK];
        if (step) {
          const at = player.getLocation().clone();
          const next = new Location(step[0], step[1], z);
          player.moveTo(next);
          crossing.at = next;
          player.setForceMovement(new ForceMovement(at, new Location(step[0] - at.getX(), step[1] - at.getY()), 0,
            TICK_CYCLES, facing, 0));
          if (carrier) carrier.telejump(new Location(step[0] - 1, step[1] - 1, z));
        } else if (tick > TOG_CARRY_FIRST_STEP_TICK) {
          player.setForceMovement(null);
          // Over the drop, still held and busy: the way down takes the player, and frees the creature once they are gone.
          if (into) {
            this.stop();
            crossings.delete(player);
            api.emitCustomEvent("tears-of-guthix:chasm-drop", {
              player, exit: crossing.start, release: () => { if (carrier) releaseCreature(carrier, false); },
            });
            return;
          }
        }
        if (tick === floatTicks) {
          setFloating(player, false);
          player.performAnimation(new Animation(TOG_FLOAT_DOWN_ANIMATION));
          if (carrier) {
            carrier.performAnimation(new Animation(api.core.CacheDefinitions.getSeqId(LIGHT_CREATURE_SHRINK_ANIMATION)));
            player.getPacketSender().sendSound(LIGHT_CREATURE_DOWN_SOUND, 1, 0);
          }
          return;
        }
        if (tick > floatTicks) {
          this.stop();
          movement.setBlockMovement(false);
          sendBusy(player, false);
          crossings.delete(player);
          if (carrier) releaseCreature(carrier, true);
        }
      }
    })());
  }

  /**
   * Back to the plain creature, which drifts again (Chasm.TearsOfGuthix.js). After a landing it
   * first hops two tiles north-east, still the carrying creature, and is the plain one heading
   * north the tick after (1001964 ticks 19528 and 19529: 3223,9503 to 3225,9505, then north).
   */
  function releaseCreature(creature, landed) {
    const free = () => {
      creature.setNpcTransformationId(-1);
      creature.setScriptedMovement(false);
      carriers.delete(creature);
    };
    if (!landed) return free();
    const at = creature.getLocation();
    // Ours: after the unrecorded northbound landing the hop is mirrored (south-east), back into the chasm.
    const north = at.getY() + LIGHT_CREATURE_RELEASE_HOP > Chasm.BOUNDS.y1;
    const hopY = north ? -LIGHT_CREATURE_RELEASE_HOP : LIGHT_CREATURE_RELEASE_HOP;
    creature.telejump(new Location(at.getX() + LIGHT_CREATURE_RELEASE_HOP, at.getY() + hopY, at.getZ()));
    Chasm.setHeading(creature, 0, north ? -1 : 1);
    TaskManager.submit(new api.core.CountdownTask(creature, 1, free));
  }

  /** The cache's only light-creature option is Attract; it crosses as the lantern use does, from its own distance. */
  function attractLightCreature(event) {
    const { player, npc } = event;
    if ((event.npcId ?? npc?.getId?.()) !== LIGHT_CREATURE_NPC_ID) return false;
    const handled = crossChasm(player, npc?.getLocation?.() ?? event.location, npc,
      { menuDelay: ATTRACT_MENU_DELAY_TICKS });
    if (handled) event.handled = true;
    return handled;
  }

  /** The lit sapphire lantern, used on a Chasm light creature. */
  function handleLanternOnLightCreature(event) {
    if (event.itemId !== LIT_SAPPHIRE_LANTERN_ITEM_ID) return;
    const npcId = event.npcId ?? event.target?.getId?.();
    if (npcId !== LIGHT_CREATURE_NPC_ID) return;
    event.handled = crossChasm(event.player, event.target?.getLocation?.() ?? event.location, event.target,
      { usesLantern: true });
  }

  function isChasmLightCreature(location) {
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    const z = location?.getZ?.() ?? location?.z;
    const bounds = Chasm.BOUNDS;
    return Number(z) === CHASM_PLANE &&
      Number(x) >= bounds.x0 && Number(x) <= bounds.x1 && Number(y) >= bounds.y0 && Number(y) <= bounds.y1;
  }

  function creatureSeesLantern(from, npcLocation) {
    const dx = Math.abs(from.getX() - (npcLocation.getX?.() ?? npcLocation.x));
    const dy = Math.abs(from.getY() - (npcLocation.getY?.() ?? npcLocation.y));
    return Math.max(dx, dy) <= LANTERN_SIGHT_TILES;
  }

  /** Both the lantern use and the Attract option target the creature from the ledge. */
  function routeLanternToLightCreature(event) {
    const npcId = event.npcId ?? event.npc?.getId?.();
    if (npcId !== LIGHT_CREATURE_NPC_ID ||
      (event.itemId !== undefined && event.itemId !== LIT_SAPPHIRE_LANTERN_ITEM_ID) ||
      !isChasmLightCreature(event.npc?.getLocation?.() ?? event.location) || !journeyFor(event.player)) return;
    const attract = event.itemId === undefined;
    event.range = attract ? ATTRACT_APPROACH_TILES : LANTERN_APPROACH_TILES;
    event.ignoreProjectileClip = attract;
  }

  /**
   * Both chasm slopes are climbed one tile east or west over the rock, as the source's
   * exact move does; the south rocks used to teleport the player to the north ledge.
   */
  function climbTogRocks(event) {
    if (!CHASM_ROCK_IDS.has(event.objectId)) return;
    // The packet listener lower-cases the option before dispatching it, so the
    // canonical option is compared case-insensitively.
    const option = String(
      event.option || event.definition?.getInteractions()?.[event.clickType - 1] || ""
    ).toLowerCase();
    if (option !== "climb") return;
    const rock = event.object?.getLocation?.() ?? event.location;
    if (!rock) return;
    const rockX = rock.getX?.() ?? rock.x;
    const rockY = rock.getY?.() ?? rock.y;
    const rockZ = rock.getZ?.() ?? rock.z;
    const { player } = event;
    const from = player.getLocation().clone();
    const east = from.getX() < rockX;
    event.handled = true;
    if (!east && event.objectId === SOUTH_ROCKS_ID) {
      later(player, CLIMB_UP_DELAY_TICKS, () => {
        player.setPositionToFace(new Location(rockX, rockY, rockZ));
        player.sendMessage(TOO_UNEVEN_MESSAGE);
      });
      return;
    }
    const to = new Location(rockX + (east ? 1 : -1), rockY, rockZ);
    player.getMovementQueue().reset();
    if (east) player.setPositionToFace(new Location(from.getX() - 1, from.getY(), from.getZ()));
    later(player, east ? CLIMB_DOWN_DELAY_TICKS : CLIMB_UP_DELAY_TICKS, () => {
      if (player.isRegistered?.() === false || taken(player) || !player.getLocation().equals(from)) return;
      climbOver(player, from, to, east ? CLIMB_DOWN_ANIMATION : CLIMB_UP_ANIMATION);
    });
  }

  /** Runs `action` now for 0 ticks, else that many ticks later. */
  function later(player, ticks, action) {
    if (ticks <= 0) return action();
    TaskManager.submit(new api.core.CountdownTask(player, ticks, action));
  }

  /** On the far tile at once, sliding there from `from` as the recorded exact move does. */
  function climbOver(player, from, to, animation) {
    const slide = new ForceMovement(from, new Location(to.getX() - from.getX(), to.getY() - from.getY()), 0,
      CLIMB_CYCLES, FACE_WEST, animation);
    player.moveTo(to);
    player.setForceMovement(slide);
    player.performAnimation(new Animation(animation));
    player.getPacketSender().sendSoundEffect(CLIMBING_LOOP_SOUND, CLIMBING_LOOP_COUNT, 0);
    TaskManager.submit(new api.core.CountdownTask(player, 1, () => {
      if (player.getForceMovement() === slide) player.setForceMovement(null);
    }));
  }

  /**
   * Talk-to on Juna's loc plays her transcript; the variant selectors pick the
   * page. Juna refuses a player without 43 Quest Points, and the generated page
   * has no refusal variant, so the refusal is a system line and her acceptance
   * lines stay unplayed for someone who cannot start the quest.
   */
  function talkToJuna({ player }) {
    const stage = quest.getStage(player);
    if (stage === STAGE_NOT_STARTED && questPoints(player) < MIN_QUEST_POINTS) {
      player.sendMessage(`You need at least ${MIN_QUEST_POINTS} Quest Points to start this quest.`);
      return;
    }
    Juna.wake();
    const firstMeeting = stage === STAGE_NOT_STARTED && !Juna.introHeard(player);
    api.emitCustomEvent("npc-dialogue:start", { player, npcId: JUNA_NPC_ID, ...(firstMeeting ? { select: introduction } : {}) });
  }

  /** The first meeting: her opening line, then the "A story?" branch without the menu before it. */
  function introduction(steps) {
    const menu = steps.find((step) => step.type === "choice");
    const story = menu?.options?.find((option) => option.text === STORY_OPTION);
    if (!story?.steps?.length) return steps;
    return [...steps.slice(0, steps.indexOf(menu)), ...story.steps];
  }

  /** "If Animal Magnetism is completed:" guards each of the stories Juna can be told. */
  function storyCondition(player, text) {
    const match = /^If (.+?) is complete(?:d?:| \()/.exec(String(text));
    if (!match) return null;
    const told = getRegisteredQuests().find((registered) => registered.name === match[1]);
    return told ? told.isComplete(player) : false;
  }

  /** The random story the player tells, and the box the export lost before it. */
  function handleStoryActions(event) {
    if (event.npcId !== JUNA_NPC_ID || Talk.endsAt(event)) return;
    if (event.stepId === TELL_STORIES_STEP_ID) {
      event.steps = [{ type: "message", id: QUEST_TELL_STORIES_STEP_ID, text: TELL_STORIES_MESSAGE }];
      event.handled = true;
      return;
    }
    if (event.stepId === QUEST_TELL_STORIES_STEP_ID && event.kind === "message") {
      event.box = { statement: true };
      return;
    }
    if (!RANDOM_STORY_STEP_IDS.has(event.stepId)) return;
    const stories = loadTranscripts(api)?.[PAGE]?.variants?.[RANDOM_STORIES_VARIANT];
    event.steps = Array.isArray(stories) ? stories : [];
    event.handled = true;
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  /** One who dies mid-float (poison) leaves their grave on the ledge they left, not over the pool. */
  function graveOnLedge(request) {
    const crossing = crossings.get(request.player);
    if (!crossing?.at) return;
    request.tile = { x: crossing.start.getX(), y: crossing.start.getY(), z: crossing.start.getZ() };
  }

  /** A player who logs out mid-float is saved on the far side, not over the pool; on the way down, where they left. */
  function handleLogout({ player }) {
    const crossing = crossings.get(player);
    if (!crossing) return;
    setFloating(player, false);
    crossings.delete(player);
    TaskManager.cancelTasks(crossing.key);
    player.setForceMovement(null);
    player.getMovementQueue().setBlockMovement(false);
    sendBusy(player, false);
    if (crossing.carrier) releaseCreature(crossing.carrier, false);
    // One the respawn or something else has moved off the float stays where they are.
    if (crossing.at && player.getLocation().equals(crossing.at)) player.setLocation(crossing.into ? crossing.start.clone() : new Location(...crossing.destination));
  }

  quest = registerQuest(api, {
    key: "tears_of_guthix",
    name: "Tears of Guthix",
    varpId: VARP_TEARS_OF_GUTHIX,
    varbitId: JUNA_BOWL_VARBIT,
    startedValue: STAGE_STONE_BOWL,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.CRAFTING.getIndex(), amount: 1000, label: "Crafting" }],
    otherRewards: ["Access to the Tears of Guthix"],
    // The scroll shows the bowl (1001964 tick 19677: questscroll:quest_model tog_bowl), at this zoom and place, with
    // jingle "quest complete 1" (100229f7 t563, 97d9f5be t679, 38b2f7d2 t4378, e03768d8 t13398, effb0007 t20598).
    scrollItemId: STONE_BOWL_ITEM_ID,
    scrollItemZoom: SCROLL_BOWL_ZOOM,
    scrollItemPosition: SCROLL_BOWL_POSITION,
    completionJingleId: QUEST_COMPLETE_1_JINGLE,
    completionJingleLengthMs: 6325,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onItemOnItem(handleChiselOnStone);
  api.onItemOnNpc(handleStoneOnJuna);
  api.onItemOnNpc(handleLanternOnLightCreature);
  api.onNpcInteraction("Light creature", { Attract: attractLightCreature });
  api.onNpcRoute(routeLanternToLightCreature);
  api.onObjectInteraction(climbTogRocks);
  api.onCustomEvent("npc-dialogue:action", handleStoryActions);
  api.onCustomEvent("npc-dialogue:line", animateHead);
  api.onCustomEvent("npc-dialogue:line", handleJunaLine);
  api.onCustomEvent("npc-dialogue:line", Talk.holdLine);
  api.onCustomEvent("npc-dialogue:choice", Talk.endsAt);
  api.onCustomEvent("npc-dialogue:menu", Talk.holdMenu);
  api.onObjectInteraction(JUNA_LOC_NAME, { "Talk-to": talkToJuna });
  api.onObjectInteraction("Magical rocks", { Mine: mineMagicStone });
  api.onCustomEvent("player:interaction-cleared", interruptSwing);
  api.persistAttribute(Juna.INTRO_ATTRIBUTE, false);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("gravestones:grave-location", graveOnLedge);
  holdSceneClicks(api, isCarried);
};
