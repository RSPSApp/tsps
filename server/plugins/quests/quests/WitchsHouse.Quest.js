/**
 * Witch's House (members).
 *
 * The words come from the "Witch's House" and "Boy" transcript pages; the Boy is
 * indexed, so this plugin selects his variant by stage, answers the combat-level
 * gate, runs the start hook and turns the final "Quest complete!" action into the
 * ball hand-in. The garden items (door key, magnet, shed key, diary) and the
 * shapeshifter are driven by object/item interactions.
 *
 * Stages (varp 226): 1 started, 2 magnet found, 3 back door unlocked, 5 diary
 * read, 6 experiment defeated, 7 complete.
 *
 * Live reference: RSProx capture 20261108T030409 (rev 242), the whole quest with four catches;
 * tick numbers below without a recording are from it. The public ones, named by their first eight characters, are listed in
 * docs/quests/witchs-house/README.md. The doors and the basement gate are Doors.plugin
 * pass-through gates; this plugin only refuses them (door:toggle) and spawns the shapeshifter on
 * the way into the shed. Nora is never seen to change the stage: a catch only costs the ball and
 * the shed key, and the hand-in takes only the ball.
 *
 * The diary (2408) and ball (2407) are world ground spawns from the data definitions; this
 * plugin only consumes/reads them. The basement boxes roll the Wiki's drop table (nothing,
 * cabbage, needle, thread, leather boots or leather gloves) whether or not gloves are held; the
 * east-room boxes are reachable straight after the ladder, so gloves can be found before the
 * electric gate.
 *
 * Nora walks the garden's middle row, 2904-2930 on y 3463, a tile a tick, turning at both ends
 * without a pause (turnarounds at ticks 90, 116, 461, 572). She sees a player at most 3 tiles away
 * when no tall hedge (a projectile-blocking tile) stands on the line between them, or between the
 * player and her row; the low hedge stretches don't hide anyone. That rule matches all 281 garden
 * ticks of the capture, the four catches included, whichever way she walks.
 *
 * The cache item is named SHED_KEY (4186) but the quest's shed key is 2411, exposed here as
 * ItemIdentifiers.KEY_9.
 */
module.exports = function registerWitchsHouseQuest(api) {
  const {
    Skill,
    Item,
    Location,
    Area,
    Boundary,
    Animation,
    Graphic,
    Projectile,
    Sound,
    Sounds,
    HitDamage,
    HitMask,
    GameObject,
    ObjectManager,
    CountdownTask,
    RegionManager,
    TaskManager,
    ItemStatementDialogue,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    World,
  } = api.core;
  const { settleAtShutdown } = require("../QuestShutdown");
  const { registerQuest, refreshQuestList, openBook, questStartMessage } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { onTheWay, taken } = require("../../world/Landing");
  const createTalks = require("../witchshouse/Talk.WitchsHouse");
  const { refuseTelegrab } = require("../../items/NoTelegrab");

  const PAGE = "Witch's House";
  const BOY_NPC_ID = NpcIdentifiers.BOY; // 3994
  const MOUSE_NPC_ID = NpcIdentifiers.MOUSE; // 4000
  const EXPERIMENT_NPC_IDS = [
    NpcIdentifiers.WITCHS_EXPERIMENT,
    NpcIdentifiers.WITCHS_EXPERIMENT_SECOND_FORM_,
    NpcIdentifiers.WITCHS_EXPERIMENT_THIRD_FORM_,
    NpcIdentifiers.WITCHS_EXPERIMENT_FOURTH_FORM_,
  ];

  const VARP_WITCHS_HOUSE = 226;
  const STAGE_STARTED = 1;
  const STAGE_FOUND_MAGNET = 2;
  const STAGE_UNLOCKED_BACK_DOOR = 3;
  const STAGE_READ_DIARY = 5;
  const STAGE_DEFEATED_EXPERIMENT = 6;
  const STAGE_COMPLETE = 7;

  const BALL_ITEM_ID = ItemIdentifiers.BALL;
  const DIARY_ITEM_ID = ItemIdentifiers.DIARY;
  const DOOR_KEY_ITEM_ID = ItemIdentifiers.DOOR_KEY;
  const MAGNET_ITEM_ID = ItemIdentifiers.MAGNET;
  const SHED_KEY_ITEM_ID = ItemIdentifiers.KEY_9; // 2411 (SHED_KEY is 4186)
  const CHEESE_ITEM_ID = ItemIdentifiers.CHEESE;
  const GLOVES_ITEM_ID = ItemIdentifiers.LEATHER_GLOVES;

  /** Wiki (Gate (witch's house)): the gloves that open it; Void knight gloves are recorded doing so (rsprox.net 3246 t2312, t2497). */
  const INSULATING_GLOVES = new Set([
    "BUNNY_PAWS", "CLUE_HUNTER_GLOVES", "CORMORANTS_GLOVE", "CORMORANTS_GLOVE_2", "EXPERT_MINING_GLOVES",
    "FREMENNIK_GLOVES", "GHOSTLY_GLOVES", "GLOVES_OF_SILENCE", "GREY_GLOVES", "HAM_GLOVES", "HOLY_WRAPS",
    "LEATHER_GLOVES", "MINING_GLOVES", "MOURNER_GLOVES", "ORNATE_GLOVES", "PENANCE_GLOVES", "PENANCE_GLOVES_2", "PURPLE_GLOVES",
    "RED_GLOVES", "ROCK_SHELL_GLOVES", "SKELETAL_GLOVES", "SNOW_IMP_COSTUME_GLOVES_2", "SPINED_GLOVES",
    "SPOOKIER_GLOVES", "SUPERIOR_MINING_GLOVES", "TEAL_GLOVES", "WHITE_GLOVES", "VOID_KNIGHT_GLOVES",
    "VOID_KNIGHT_GLOVES_L_", "VOID_KNIGHT_GLOVES_OR_", "VOID_KNIGHT_GLOVES_L_OR_", "YELLOW_GLOVES", "ICE_GLOVES",
  ].map((name) => ItemIdentifiers[name]));

  const FRONT_DOOR_LOC_ID = ObjectIdentifiers.DOOR_102;
  const BACK_DOOR_LOC_ID = ObjectIdentifiers.DOOR_103;
  const SHED_DOOR_LOC_ID = ObjectIdentifiers.DOOR_104;
  const FOUNTAIN_LOC_ID = ObjectIdentifiers.FOUNTAIN_4;
  const GATE_LOC_IDS = new Set([ObjectIdentifiers.GATE_66, ObjectIdentifiers.GATE_67]);
  const POTTED_PLANT_LOC_ID = ObjectIdentifiers.POTTED_PLANT_3;
  const CUPBOARD_SHUT_LOC_ID = ObjectIdentifiers.CUPBOARD_24; // magnetcbshut: Open
  const CUPBOARD_OPEN_LOC_ID = ObjectIdentifiers.CUPBOARD_25; // magnetcbopen: Search, Shut
  // 2870 has no ObjectIdentifiers constant; the other two are named.
  const MOUSE_HOLE_LOC_IDS = new Set([2870, ObjectIdentifiers.MOUSE_HOLE, ObjectIdentifiers.MOUSE_HOLE_2]);
  const LADDER_DOWN_LOC_ID = ObjectIdentifiers.LADDER_322;
  const LADDER_UP_LOC_ID = ObjectIdentifiers.LADDER_321;
  const BOXES_LOC_ID = 24692; // Boxes; no ObjectIdentifiers entry.
  const DRAWERS_SHUT_LOC_ID = ObjectIdentifiers.DRAWERS_33; // grim_witch_house_drawers: Open
  const DRAWERS_OPEN_LOC_ID = ObjectIdentifiers.DRAWERS_34; // grim_witch_house_drawers_open: Search, Close
  /** The drawers at 2901,3471 shut themselves 100 ticks after opening (ticks 271 -> 371). */
  const SHUT_BY_ITSELF_TICKS = 100;
  const FULL_INVENTORY_MESSAGE = "You couldn't hold all those items.";
  const BOXES_NOTHING = "You search the boxes but find nothing.";
  /** Wiki (Boxes (witch's house)), estimated from 750 searches: nothing 1/2, cabbage 1/6.67, needle 1/7, thread 1/12, boots 1/10, gloves 1/26. */
  const BOXES_TABLE = [
    { itemId: null, weight: 1 / 2 },
    { itemId: ItemIdentifiers.CABBAGE, name: "an old cabbage", weight: 1 / 6.67 },
    { itemId: ItemIdentifiers.NEEDLE, name: "a sewing needle", weight: 1 / 7 },
    { itemId: ItemIdentifiers.THREAD, name: "some sewing thread", weight: 1 / 12 },
    { itemId: ItemIdentifiers.LEATHER_BOOTS, name: "a pair of leather boots", weight: 1 / 10 },
    { itemId: GLOVES_ITEM_ID, name: "a pair of leather gloves", weight: 1 / 26 },
  ];
  /**
   * Cache Boxes (24692) placements: six in the witch's house basement and, per the Wiki's map
   * (Boxes (witch's house)), "two found the tunnels underneath the manhole near the house".
   */
  const BASEMENT_BOXES = [
    { x: 2899, y: 9871 }, // west room, behind the electric gate
    { x: 2899, y: 9872 },
    { x: 2900, y: 9872 },
    { x: 2905, y: 9872 }, // east room, the ladder drops into it
    { x: 2906, y: 9872 },
    { x: 2908, y: 9873 },
    { x: 2908, y: 9867 }, // the tunnels under the manhole
    { x: 2914, y: 9861 },
  ];
  /** The basement's two rooms (2897-2909, 9870-9878) and the manhole tunnels' walkable span (2898-2924, 9861-9867). */
  const BASEMENT = { minX: 2897, maxX: 2909, minY: 9870, maxY: 9878 };
  const TUNNELS = { minX: 2897, maxX: 2925, minY: 9860, maxY: 9868 };
  const inBounds = (x, y, b) => x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
  /** The gate column splits the basement; the west room holds the cupboard. The tunnels are apart from both. */
  const basementRoom = (x, y) => (inBounds(x, y, TUNNELS) ? "tunnels" : x <= 2902 ? "west" : "east");

  /** Live tiles: the front door's outside is west of x 2901, the garden south of y 3466, the shed east of x 2933. */
  const HOUSE_INSIDE_MIN_X = 2901;
  const GARDEN_MAX_Y = 3465;
  const SHED_INSIDE_MIN_X = 2934;
  const SHED = { minX: SHED_INSIDE_MIN_X, maxX: 2937, minY: 3459, maxY: 3467 };

  const MOUSE_TILE = { x: 2903, y: 3466, z: 0 };
  /** The room with the hole and the back door. */
  const MOUSE_ROOM = { minX: 2901, maxX: 2903, minY: 3466, maxY: 3467 };
  const EXPERIMENT_TILE = { x: 2935, y: 3462, z: 0 };
  const FORM_CHANGE_DELAY = 1;
  /** What each form after the first comes out with: the spider's attack, the bear's and the wolf's cries. */
  const FORM_SOUNDS = [null, 537, 300, 2181];
  const FORM_SOUND_RADIUS = 10;
  /** It wanders the shed (2935,3462 -> 2934,3462 -> 2934,3464, ticks 657-662) until the glare. */
  const EXPERIMENT_WANDER_RADIUS = 2;
  const BALL_SPAWN_TILE = { x: 2935, y: 3460, z: 0 };
  /** Ladder landings (ticks 189 and 263). */
  const BASEMENT_TILE = { x: 2906, y: 9876, z: 0 };
  const GROUND_FLOOR_TILE = { x: 2906, y: 3476, z: 0 };

  /** Live animations and sounds (gamevals in comments). */
  const PICKUP_FLOOR_ANIMATION = 827; // human_pickupfloor: plant pot (132), cheese on the hole (307)
  const OPEN_CUPBOARD_ANIMATION = 542; // human_openhighcupboard (222)
  const REACH_DELAY = 5; // what the pot, the cheese and the open cupboard's reach carry
  const CUPBOARD_OPEN_SOUND = 58; // cupboard_open (222)
  const GATE_SHOCK_SOUND = 575; // killerwatt_ball_attack (204)
  /** The shock lands a tick after the message (204 -> 205): 13 at 69 Hitpoints here, 19 at 99 in rev 233. */
  const GATE_SHOCK_DELAY = 1;
  const GATE_SHOCK_FRACTION = 0.2;
  const CUPBOARD_OPEN_DELAY = 1;
  /** [sound, delay]: put_down and rat_attack as the mouse comes; lever and eyeglo_repair_machine as it takes the magnet (442). */
  const CHEESE_SOUNDS = [[2739, 0], [710, 10]];
  const MAGNET_SOUNDS = [[2400, 10], [2940, 15]];
  /** The mouse runs out a tick after the cheese goes down (307 -> 308). */
  const MOUSE_DELAY = 1;
  /** The glare drains 1 + 6% of the current Attack, Strength and Defence (78/75/71 -> 73/70/66, 72/69/65 -> 67/64/61). */
  const GLARE_DRAIN_BASE = 1;
  const GLARE_DRAIN_PERCENT = 6;

  const NORA_NPC_ID = NpcIdentifiers.NORA_T_HAGG;
  const NORA_ROW = 3463;
  const NORA_WEST_X = 2904;
  const NORA_EAST_X = 2930;
  const NORA_SIGHT = 3;
  /** Catch (ticks 409-415, 513-519, 952-958, 1010-1016): shout, cast two ticks later, teleport four after that. */
  const CAUGHT_CAST_TICKS = 2;
  const CAUGHT_HOLD_TICKS = 5;
  const CAUGHT_TELEPORT_TICKS = 6;
  const NORA_CAST_GRAPHIC = 108; // curse_casting, height 92
  const NORA_CAST_GRAPHIC_HEIGHT = 92;
  const NORA_CURSE_PROJECTILE = 109; // curse_travel
  const NORA_CURSE_START = 61;
  const NORA_CURSE_END = 100;
  const NORA_CURSE_ANGLE = 16;
  const NORA_CURSE_PROGRESS = 128;
  /** Projectile heights are in quarter units here (the packet sends them x4): 124 on the wire. */
  const NORA_CURSE_PROJECTILE_HEIGHT = 31;
  const NORA_CURSE_IMPACT_HEIGHT = 124;
  const NORA_CURSE_IMPACT_GRAPHIC = 110; // curse_impact, delay 100, height 124
  const NORA_CAST_SOUND = 127; // curse_cast_and_fire, area range 10
  const NORA_HIT_SOUND = 126; // curse_hit, delay 100
  const NORA_SOUND_RADIUS = 10;
  /** Beside the Boy (2928,3456). */
  const CAUGHT_TILE = { x: 2929, y: 3456, z: 0 };

  /** Witches' Diary: the book 392 spreads as captured (ticks 357-361), keyed by text component. */
  const DIARY_TITLE = "Witches' Diary";
  const DIARY_PAGES = [
    {
      44: "<col=ff0000>2nd of Pentember", 45: "Experiment is growing larger", 46: "daily. Making excellent",
      47: "progress now. I am", 48: "currently feeding it on a", 49: "mixture of fungus, tar and", 50: "clay.",
      51: "It seems to like this", 52: "combination a lot!",
      60: "<col=ff0000>3rd of Pentember", 61: "Experiment still going", 62: "extremely well. Moved it to",
      63: "the wooden garden shed; it", 64: "does too much damage in the", 65: "house! It is getting very",
      66: "strong now, but", 67: "unfortunately is not too", 68: "intelligent yet. It has a really",
      69: "mean stare too!", 70: "<col=ff0000>4th of Pentember", 71: "Sausages for dinner tonight!",
      72: "Lovely!", 74: "<col=ff0000>5th of Pentember",
    },
    {
      44: "A guy called Professor", 45: "Oddenstein installed a new", 46: "security system for me in",
      47: "the basement. He seems to", 48: "have a lot of good security", 49: "ideas.",
      60: "<col=ff0000>6th of Pentember", 61: "Don't want people getting", 62: "into my back garden to see",
      63: "the experiment. Professor", 64: "Oddenstein is fitting me a", 65: "new security system, after",
      66: "his successful installation in", 67: "the cellar.",
    },
    {
      44: "<col=ff0000>7th of Pentember", 45: "That pesky kid keeps kicking", 46: "his ball into my garden. I",
      47: "swear, if he does it AGAIN,", 48: "I'm going to lock his ball", 49: "away in the shed.",
      51: "<col=ff0000>8th of Pentember", 52: "The security system is done.", 53: "By Zamorak! Wow, is it",
      54: "contrived! Now, to open my", 55: "own back door, I lure a", 56: "mouse out of a hole in the",
      57: "back porch, I fit a magic", 58: "curved piece of metal to the",
      60: "harness on its back, the", 61: "mouse goes back in the hole,", 62: "and the door unlocks! The",
      63: "prof tells me that this is", 64: "cutting edge technology! As", 65: "an added precaution I have",
      66: "hidden the key to the shed in", 67: "a secret compartment of the", 68: "fountain in the garden. No",
      69: "one will ever look there!", 71: "<col=ff0000>9th of Pentember", 72: "Still can't think of a good",
      73: "name for 'The Experiment'.", 74: "Leaning towards 'Fritz'...",
    },
    { 44: "Although am considering", 45: "Lucy as it reminds me of", 46: "my mother!" },
  ];

  const NOT_YET_HEAD = 610; // chatsad1

  /**
   * Lines the Wiki has as messages and live shows in a box: "The boy sobs.", "A mouse runs out of the hole.", the magnet
   * attached, "You give the ball back." (bbe608fb t309, t438, t442, t968), and with them, by inference, the two in the
   * Boy's talk no recording has.
   */
  const BOXED_LINES = new Set(["Osk-AC", "YwIPjJ", "atpdcG", "aC5-Kg", "m8cdWl", "NTiGh1"]);

  const START_HOOK = "quest:witch-s-house:start";
  const COMPLETE_ACTION_ID = "uyv8q6";

  /** Live objectbox (193) lines, each with the item it shows. */
  const FOUND_DOOR_KEY = "You find a key hidden under the flower pot.";
  const FOUND_MAGNET = "You find a magnet in the cupboard.";
  const FOUND_SHED_KEY = "You search for the secret compartment mentioned in the diary. Inside it you find a small key. You take the key.";
  /** Before the diary is read (b02447e6 t5831). */
  const FOUND_SHED_KEY_UNREAD = "You search the fountain and find a secret compartment! Inside it you find a small key. You take the key.";
  /** The Wiki's game messages. */
  const POT_NOTHING = "You don't find anything interesting.";
  const WRONG_MAGNET = "This doesn't seem to be the right magnet to open this door...";
  const DOOR_ALREADY_UNLOCKED = "You have already unlocked this door.";
  /** With the magnet found already, where the Wiki has other words (4dfe341f t539, b02447e6 t5676, bf3f07c4 t17367). */
  const NOTHING_ELSE = "You don't find anything else that you need.";
  const HAVE_SHED_KEY = "You already have the key that was in the secret compartment in this fountain.";
  /** Game messages as each form dies (ticks 712, 775, 823, 886). */
  const FORM_MESSAGES = [
    ["The shapeshifters' body begins to deform!", "The shapeshifter turns into a spider!"],
    ["The shapeshifters' body begins to twist!", "The shapeshifter turns into a bear!"],
    ["The shapeshifters' body pulses!", "The shapeshifter turns into a wolf!"],
    ["You finally kill the shapeshifter once and for all."],
  ];

  const talks = createTalks(api, { npcId: BOY_NPC_ID, page: PAGE });
  let quest;
  let itemOnGroundManager;
  const experimentByPlayer = new Map();
  const mouseByPlayer = new Map();
  /** Forms without Hitpoints left: turning into the next, or dying. */
  const spentForms = new WeakSet();

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  /** A cormorant's glove is worn as a weapon, the rest on the hands. */
  const wearingGloves = (player) => [api.core.Equipment.HANDS_SLOT, api.core.Equipment.WEAPON_SLOT]
    .some((slot) => INSULATING_GLOVES.has(player.getEquipment().get(slot)?.getId?.()));
  /** In the pack, worn, the bank, a grave or Death's Office. One on the ground doesn't count: duplicates can be had (Wiki). */
  const keeps = (player, itemId) => ownsAnywhere(api, player, itemId, { ground: false });
  /** A death, a teleport or a forced move has the player. */
  const leaving = (player) => taken(player) || player.getForceMovement?.() != null;

  function later(key, ticks, fn) {
    TaskManager.submit(new CountdownTask(key, ticks, fn));
  }

  /**
   * The same for a step of the player's own: only if they are still there, alive and not on their way out, and
   * `stays()` still holds.
   */
  function soon(player, ticks, fn, stays = () => true) {
    const here = onTheWay(player);
    later(player, ticks, () => {
      if (player.isRegistered?.() !== false && !leaving(player) && here() && stays()) fn();
    });
  }

  /** For `soon`: a player who walks off before the step comes gets nothing of it. */
  function standing(player) {
    const from = player.getLocation().clone();
    return () => from.equals(player.getLocation());
  }

  const reach = (player, animation, delay = 0) => player.performAnimation(new Animation(animation, delay));

  const objectBox = (player, itemId, text) => talks.showBox(player, new ItemStatementDialogue(0, itemId, text));

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage <= 0) {
      return [
        "I can start this quest by speaking to the <col=800000>little boy</col>",
        "standing by the long garden just <col=800000>north of Taverley</col>.",
        "",
        "I must be able to defeat a <col=800000>level 53 enemy</col>.",
      ];
    }
    const history = [
      "<str>A small boy kicked his ball into the nearby garden.</str>",
      "<str>I agreed to retrieve it for him.</str>",
      "",
    ];
    if (stage === STAGE_STARTED) {
      return [...history, "I should find a way into the <col=800000>garden</col> where the ball is."];
    }
    if (stage === STAGE_FOUND_MAGNET) {
      return [...history, "I found a <col=800000>magnet</col> in a basement cupboard."];
    }
    if (stage >= STAGE_UNLOCKED_BACK_DOOR && stage < STAGE_DEFEATED_EXPERIMENT) {
      return [
        ...history,
        "<str>I found a magnet in a basement cupboard.</str>",
        "<str>I worked out how to unlock the back door to the garden.</str>",
        "",
        "The boy's ball is locked in the <col=800000>garden shed</col>.",
      ];
    }
    if (stage === STAGE_DEFEATED_EXPERIMENT) {
      return [
        ...history,
        "Now the <col=800000>shapeshifter</col> is dead, I should return the boy's <col=800000>ball</col>.",
      ];
    }
    return [
      ...history,
      "<str>I defeated the witch's strange experiment.</str>",
      "<str>I returned the child's ball to him.</str>",
      "",
      "<col=ff0000>QUEST COMPLETE!</col>",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.HITPOINTS, 6325);
  }

  function selectVariant({ npcId, player }) {
    if (npcId !== BOY_NPC_ID) return null;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return { page: "Boy", variant: "after-witch-s-house" };
    if (stage >= STAGE_STARTED && held(player, BALL_ITEM_ID)) return "finishing-up";
    if (stage >= STAGE_STARTED) return "getting-started-talking-to-him-again";
    return "getting-started";
  }

  /** "Talk-to" on the Boy; false for the other NPCs of that name. */
  function talkToBoy({ player, npcId, npc }) {
    return npcId === BOY_NPC_ID && talks.play(player, selectVariant({ player, npcId }), npc);
  }

  /** Below combat 10 a box comes before "Start the Witch's House quest?", and the player can still say yes. */
  function warnBeforeStart(event) {
    if (String(event.prompt).includes("Start the Witch's House quest") &&
        (event.player.getSkillManager().getCombatLevel?.() ?? 10) < 10) {
      event.warning = "Before starting this quest, be aware that your combat level is lower than the recommended level of 35.";
    }
  }

  function answerCondition({ player, npcId, text }) {
    const value = String(text).toLowerCase();
    // The start menu shows this as a box (warnBeforeStart), so the transcript's line is skipped.
    if (npcId === BOY_NPC_ID && value.includes("below level 10 combat")) return false;
    return null;
  }

  /** "Not yet." has a head of its own here (rsprox.com b02447e6 t6043); the shared table has another quest's. */
  function handleLine(event) {
    if (event.npcId === BOY_NPC_ID && event.step?.player === "Not yet.") event.expression = NOT_YET_HEAD;
  }

  /** The stage and the message come with "Ok, I'll see what I can do." (rsprox.com bbe608fb t327). */
  function handleStartHook({ player, npcId, hook, end }) {
    if (end || npcId !== BOY_NPC_ID || hook !== START_HOOK || quest.getStage(player) >= STAGE_STARTED) return;
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, PAGE));
  }

  function handleMessage(event) {
    if (event.playing?.page === PAGE && event.kind === "message" && BOXED_LINES.has(event.stepId)) event.box = { statement: true };
  }

  /** The speech's "Quest complete!" action takes the ball only; the keys and diary stay (tick 1253). */
  function handleAction({ player, npcId, stepId, end }) {
    if (end || npcId !== BOY_NPC_ID || stepId !== COMPLETE_ACTION_ID) return;
    if (!held(player, BALL_ITEM_ID) || quest.isComplete(player)) return;
    player.getInventory().deleteNumber(BALL_ITEM_ID, 1);
    quest.complete(player);
  }

  /**
   * With a full bag the key lands on the player's own tile instead (tick 144). Wiki (Door key): nothing is found before
   * the quest has started, or with the key kept elsewhere.
   */
  function searchPottedPlant(event) {
    const { player } = event;
    if (held(player, DOOR_KEY_ITEM_ID)) {
      reach(player, PICKUP_FLOOR_ANIMATION, REACH_DELAY);
      player.sendMessage("You already have the key, and there's nothing else interesting here."); // rsprox.net 3246 t682
      return;
    }
    if (quest.getStage(player) < STAGE_STARTED || keeps(player, DOOR_KEY_ITEM_ID)) {
      player.sendMessage(POT_NOTHING);
      return;
    }
    reach(player, PICKUP_FLOOR_ANIMATION, REACH_DELAY);
    if (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(DOOR_KEY_ITEM_ID, 1);
    else itemOnGroundManager?.registerLocation(player, new Item(DOOR_KEY_ITEM_ID, 1), player.getLocation().clone());
    objectBox(player, DOOR_KEY_ITEM_ID, FOUND_DOOR_KEY);
  }

  /**
   * QH: "If you don't have gloves, search the nearby boxes until you get a pair."
   * Cache Boxes (24692) placements in the basement: 2899,9871 / 2899,9872 / 2900,9872
   * sit in the west room behind the electric gate, while 2905,9872 / 2906,9872 /
   * 2908,9873 sit in the east room the ladder drops into, so the pair can be found
   * before the gate; 2908,9867 / 2914,9861 are in the tunnels under the manhole. Only the room
   * the player is standing in can be searched. Each search
   * rolls the Wiki table (BOXES_TABLE) with or without gloves held; a full inventory finds nothing.
   */
  function searchBoxes(event) {
    if (event.objectId !== BOXES_LOC_ID) return;
    const { player, location } = event;
    if (location.z !== 0) return;
    if (!BASEMENT_BOXES.some((box) => box.x === location.x && box.y === location.y)) return;
    const at = player.getLocation();
    if (at.getZ() !== 0) return;
    if (!inBounds(at.getX(), at.getY(), BASEMENT) && !inBounds(at.getX(), at.getY(), TUNNELS)) return;
    if (basementRoom(at.getX(), at.getY()) !== basementRoom(location.x, location.y)) return;
    event.handled = true;
    // Wiki (Boxes (witch's house)): not a quest-only search; "Searching the boxes with a full inventory will always
    // yield nothing." The rest is its table, with the recorded lines (233/03246.txt:15693-18881).
    if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage(BOXES_NOTHING);
      return;
    }
    const found = rollBoxes(Math.random());
    if (!found) {
      player.sendMessage(BOXES_NOTHING);
      return;
    }
    player.getInventory().adds(found.itemId, 1);
    player.sendMessage(`You find ${found.name} in the bottom of one of the boxes!`);
  }

  /** One roll on the boxes' table: null for nothing. */
  function rollBoxes(roll) {
    const total = BOXES_TABLE.reduce((sum, row) => sum + row.weight, 0);
    let at = roll * total;
    for (const row of BOXES_TABLE) {
      if (at < row.weight) return row.itemId === null ? null : row;
      at -= row.weight;
    }
    return null;
  }

  /** The clicked menu option, lower-case (the object-click packet sends it so). */
  const clickedOption = (event) =>
    String(event.option ?? event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "").toLowerCase();

  /** Open furniture by tile, so a manual shut cancels the shut-by-itself timer. */
  const openFurniture = new Map();
  const furnitureKey = (at) => `${at.getX()},${at.getY()},${at.getZ()}`;

  function replaceObject(object, newId) {
    if (!object?.getLocation) return null;
    const at = object.getLocation();
    ObjectManager.deregister(object, true);
    const next = new GameObject(newId, new Location(at.getX(), at.getY(), at.getZ()),
      object.getType(), object.getFace(), object.getPrivateArea?.() ?? null);
    ObjectManager.register(next, true);
    return next;
  }

  /** Swaps in the open loc and shuts it again by itself, unless someone shuts it first. */
  function openFurnitureLoc(object, openId, shutId) {
    const opened = replaceObject(object, openId);
    if (!opened) return;
    const key = furnitureKey(opened.getLocation());
    const token = {};
    openFurniture.set(key, token);
    later(opened, SHUT_BY_ITSELF_TICKS, () => {
      if (openFurniture.get(key) !== token) return;
      openFurniture.delete(key);
      replaceObject(opened, shutId);
    });
  }

  function shutFurnitureLoc(object, shutId) {
    if (object?.getLocation) openFurniture.delete(furnitureKey(object.getLocation()));
    replaceObject(object, shutId);
  }

  /** The house's drawers open on arrival and hold nothing (ticks 271-282). */
  function handleDrawers(event) {
    const option = clickedOption(event);
    if (event.objectId === DRAWERS_SHUT_LOC_ID) {
      openFurnitureLoc(event.object, DRAWERS_OPEN_LOC_ID, DRAWERS_SHUT_LOC_ID);
      return;
    }
    if (option === "close") {
      shutFurnitureLoc(event.object, DRAWERS_SHUT_LOC_ID);
      return;
    }
    event.player.sendMessage("The drawers are empty.");
  }

  /**
   * The magnet comes from opening the cupboard (ticks 222-223), unless the player has one: the reach animation and sound, the
   * open cupboard in its place, then the item box. A full bag must not advance the durable stage:
   * the magnet is only found once it is actually in the inventory, so the player can retry later.
   */
  function takeMagnet(player) {
    if (keeps(player, MAGNET_ITEM_ID)) {
      player.sendMessage(NOTHING_ELSE);
      return false;
    }
    if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage(FULL_INVENTORY_MESSAGE);
      return false;
    }
    player.getInventory().adds(MAGNET_ITEM_ID, 1);
    if (!held(player, MAGNET_ITEM_ID)) {
      player.sendMessage(FULL_INVENTORY_MESSAGE);
      return false;
    }
    if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_FOUND_MAGNET);
    objectBox(player, MAGNET_ITEM_ID, FOUND_MAGNET);
    return true;
  }

  /** The reach and sound first; a second reach, the open cupboard and what is found a tick later (bbe608fb t396-397, rsprox.net 3246 t3158-3159). */
  function openCupboard(event) {
    const { player, object } = event;
    reach(player, OPEN_CUPBOARD_ANIMATION);
    Sounds.sendSound(player, new Sound(CUPBOARD_OPEN_SOUND, 1, 0, 0));
    soon(player, CUPBOARD_OPEN_DELAY, () => {
      reach(player, OPEN_CUPBOARD_ANIMATION, REACH_DELAY);
      openFurnitureLoc(object, CUPBOARD_OPEN_LOC_ID, CUPBOARD_SHUT_LOC_ID);
      takeMagnet(player);
    }, standing(player));
  }

  function searchOpenCupboard(event) {
    reach(event.player, OPEN_CUPBOARD_ANIMATION, REACH_DELAY);
    takeMagnet(event.player);
  }

  function handleCupboard(event) {
    const option = clickedOption(event);
    if (event.objectId === CUPBOARD_SHUT_LOC_ID) {
      openCupboard(event);
      return;
    }
    if (option === "shut") {
      shutFurnitureLoc(event.object, CUPBOARD_SHUT_LOC_ID);
      return;
    }
    searchOpenCupboard(event);
  }

  function searchFountain(event) {
    const { player } = event;
    if (caught.has(player)) return;
    if (keeps(player, SHED_KEY_ITEM_ID)) {
      objectBox(player, SHED_KEY_ITEM_ID, HAVE_SHED_KEY);
      return;
    }
    if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage(FULL_INVENTORY_MESSAGE);
      return;
    }
    player.getInventory().adds(SHED_KEY_ITEM_ID, 1);
    if (!held(player, SHED_KEY_ITEM_ID)) return;
    const unread = quest.getStage(player) === STAGE_UNLOCKED_BACK_DOOR;
    objectBox(player, SHED_KEY_ITEM_ID, unread ? FOUND_SHED_KEY_UNREAD : FOUND_SHED_KEY);
  }

  /** Every form comes out on the shed's middle tile, wherever the one before it fell (see turnInto). */
  function spawnForm(player, index) {
    const npc = api.spawnNpc({
      id: EXPERIMENT_NPC_IDS[index],
      x: EXPERIMENT_TILE.x,
      y: EXPERIMENT_TILE.y,
      z: EXPERIMENT_TILE.z,
      wanderRadius: EXPERIMENT_WANDER_RADIUS,
      owner: player,
      ownerOnly: true,
    });
    if (!npc) return null;
    // Quest spawn: without this its death queues the definition's own respawn,
    // leaving an untracked shapeshifter behind in the shed.
    npc.__skipDefaultRespawn = true;
    experimentByPlayer.set(player, npc);
    return npc;
  }

  /** Every way in brings out a fresh shapeshifter, the old one gone, even once it has been beaten (ticks 652, 900, 1150). */
  function enterShed(player) {
    if (quest.getStage(player) >= STAGE_COMPLETE) return;
    beatExperiment(player);
    const old = experimentByPlayer.get(player);
    if (old) api.removeNpc(old);
    experimentByPlayer.delete(player);
    spawnForm(player, 0);
  }

  /** On the crate, where the shed's own ball lies. */
  function dropBall(player) {
    itemOnGroundManager?.registerLocation(
      player,
      new Item(BALL_ITEM_ID, 1),
      new Location(BALL_SPAWN_TILE.x, BALL_SPAWN_TILE.y, BALL_SPAWN_TILE.z),
      null
    );
  }

  /** The shed's ball is a ground spawn (back 92 ticks after a pickup); only drop one if it is gone. */
  function ballSpawnPresent() {
    return World.getItems().some((ground) => {
      if (ground?.getItem?.().getId?.() !== BALL_ITEM_ID) return false;
      const position = ground.getPosition?.();
      return position?.getX?.() === BALL_SPAWN_TILE.x &&
        position?.getY?.() === BALL_SPAWN_TILE.y &&
        position?.getZ?.() === BALL_SPAWN_TILE.z;
    });
  }

  /** The glare (ticks 665, 793, 840, 909): 1 + 6% off the current Attack, Strength and Defence. */
  function weaken(player) {
    const skills = player.getSkillManager();
    for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) {
      const level = skills.getCurrentLevel(skill);
      const drain = GLARE_DRAIN_BASE + Math.floor((level * GLARE_DRAIN_PERCENT) / 100);
      skills.setCurrentLevel(skill, Math.max(0, level - drain), true);
    }
  }

  /** Within its walls, for the player; `inShed` is about its ball. */
  const insideShed = (at) => at.getZ() === 0 && inBounds(at.getX(), at.getY(), SHED);

  const inShed = ({ x, y, z }) =>
    Math.abs(x - BALL_SPAWN_TILE.x) <= 2 && Math.abs(y - BALL_SPAWN_TILE.y) <= 2 && z === BALL_SPAWN_TILE.z;

  /** Whether the player has a ball already, the shed's own aside: in the pack, bank, a grave or on the ground elsewhere. */
  function hasBall(player) {
    return keeps(player, BALL_ITEM_ID)
      || itemOnGroundManager.ownedBy(player.getUsername()).some((ground) => {
        const at = ground.getPosition();
        return ground.getItem().getId() === BALL_ITEM_ID && !inShed({ x: at.getX(), y: at.getY(), z: at.getZ() });
      });
  }

  /** Wiki (Ball): one ball a player, and none after the quest. One dropped elsewhere can be picked up again, for want of another. */
  function handleBallPickup(event) {
    const { player } = event;
    if (event.groundItemId !== BALL_ITEM_ID) return;
    const stage = quest.getStage(player), fromShed = inShed(event.location ?? {});
    if (stage >= STAGE_COMPLETE) {
      event.handled = true;
      player.sendMessage("Another ball! The witch must have found another one. You decide to leave this one here.");
    } else if (fromShed && stage < STAGE_DEFEATED_EXPERIMENT) {
      event.handled = true;
      guardBall(player);
    } else if (fromShed ? hasBall(player) : keeps(player, BALL_ITEM_ID)) {
      event.handled = true;
      player.sendMessage("You already have the boys ball..."); // the Wiki's spelling, marked [sic]
    }
  }

  /**
   * Taking the shed's ball before the experiment is beaten leaves it where it is: the glare weakens the player and turns
   * the experiment on them (faces 666, attacks 668). With none there (a relog in the shed) one comes out, with the
   * Wiki's line for that; whether live also moves the player or drains them then is not recorded.
   */
  function guardBall(player) {
    const there = experimentByPlayer.get(player);
    if (there) {
      player.sendMessage("The shapeshifter glares at you. You feel slightly weakened.");
      weaken(player);
    } else {
      player.sendMessage("A shapeshifter appears, and knocks you back from the ball!");
    }
    const experiment = there ?? spawnForm(player, 0);
    if (experiment && !spentForms.has(experiment)) experiment.getCombat?.().attack(player);
  }

  /**
   * The wolf is beaten as its body goes, not as it falls (bbe608fb t800-806, b02447e6 t5988-5994): the stage, the message
   * and, if the shed's own is gone, the ball. Leaving the game or coming back into the shed before that counts too (ours).
   */
  function beatExperiment(owner, npc = experimentByPlayer.get(owner)) {
    if (!npc || !spentForms.has(npc) || npc.getId() !== EXPERIMENT_NPC_IDS.at(-1) || experimentByPlayer.get(owner) !== npc) return;
    experimentByPlayer.delete(owner);
    if (quest.getStage(owner) < STAGE_DEFEATED_EXPERIMENT) quest.setStage(owner, STAGE_DEFEATED_EXPERIMENT);
    owner.sendMessage(FORM_MESSAGES.at(-1)[0]);
    if (!ballSpawnPresent()) dropBall(owner);
  }

  /** For a death nobody is credited with, which no death event tells of. */
  function awaitBody(owner, npc) {
    later({}, 1, () => {
      if (experimentByPlayer.get(owner) !== npc) return;
      if (npc.isRegistered()) awaitBody(owner, npc);
      else beatExperiment(owner, npc);
    });
  }

  function handleExperimentDeath({ npc }) {
    const owner = npc.getOwner?.();
    if (owner) beatExperiment(owner, npc);
  }

  /** Each shapeshifter form dies into the next; the fourth one stays dead. */
  function handleExperimentBeforeDeath(event) {
    const npc = event?.npc;
    if (!npc) return;
    const index = EXPERIMENT_NPC_IDS.indexOf(npc.getId?.());
    if (index === -1) return;
    const owner = npc.getOwner?.();
    if (!owner || experimentByPlayer.get(owner) !== npc) return;

    if (index === EXPERIMENT_NPC_IDS.length - 1) {
      if (!spentForms.has(npc)) awaitBody(owner, npc);
      spentForms.add(npc);
      return;
    }

    event.preventDeath = true;
    if (spentForms.has(npc)) return;
    spentForms.add(npc);
    npc.getCombat?.().reset?.();
    later({}, FORM_CHANGE_DELAY, () => turnInto(owner, npc, index + 1));
  }

  /**
   * The tick after a form's last hit (bbe608fb t689-690, b02447e6 t5912-5913) the next one stands on the shed's middle tile
   * and goes for the player. In six recorded changes it is seen a step from there towards a player to the south, in three
   * on the tile itself beside one to the north; its sound always comes from the tile. The last form's hold on the player
   * (single-way combat) makes it give up again, so it waits until it is attacked. For a player who has left the shed, died
   * or is in a forced move on that tick none comes (ours): their next way in brings out the first form.
   */
  function turnInto(owner, npc, index) {
    if (experimentByPlayer.get(owner) !== npc) return;
    api.removeNpc(npc);
    experimentByPlayer.delete(owner);
    if (!owner.isRegistered() || leaving(owner) || !insideShed(owner.getLocation())) return;
    spawnForm(owner, index)?.getCombat?.().attack(owner);
    const { x, y, z: level } = EXPERIMENT_TILE;
    Sounds.playAreaSound({ soundId: FORM_SOUNDS[index], x, y, level, radius: FORM_SOUND_RADIUS });
    for (const line of FORM_MESSAGES[index - 1]) owner.sendMessage(line);
  }

  function grimTalesStarted(player) {
    const request = { player, key: "grim_tales", started: false };
    api.emitCustomEvent("quest:is-started", request);
    return request.started === true;
  }

  /**
   * The front door wants the door key going in (tick 129). After the quest the house is closed until Grim Tales
   * sends the player back in, and open from then on (Wiki, "Witch's house (location)"): RSProx 3246 (rev 233), both
   * quests done, t954 without the key, t1039 with it. Leaving is always free.
   */
  function refuseFrontDoor(player) {
    if (player.getLocation().getX() >= HOUSE_INSIDE_MIN_X) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || (stage >= STAGE_COMPLETE && !grimTalesStarted(player))) {
      player.sendMessage("It would be rude to break into this house.");
      return true;
    }
    if (!held(player, DOOR_KEY_ITEM_ID)) {
      player.sendMessage("This door is locked.");
      return true;
    }
    if (stage >= STAGE_COMPLETE) player.sendMessage("You hear an unlocking sound to your right as you enter the house.");
    return false;
  }

  /**
   * The back door stays locked until the mouse carries the magnet (tick 295), and shut again once the ball is
   * returned (RSProx 3246, rev 233, t5479-5480).
   */
  function refuseBackDoor(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      player.sendMessage("You have already returned the boy's ball.");
      return true;
    }
    if (stage >= STAGE_UNLOCKED_BACK_DOOR) return false;
    player.sendMessage("The door is locked.");
    talks.play(player, "the-witch-s-house-attempting-to-open-the-garden-door-without-unlocking-it");
    return true;
  }

  /** The shed door wants the shed key on every way in, the experiment beaten or not (ticks 646, 1092). */
  function refuseShedDoor(player) {
    if (player.getLocation().getX() >= SHED_INSIDE_MIN_X) return false;
    if (held(player, SHED_KEY_ITEM_ID)) return false;
    player.sendMessage("The shed door is locked.");
    return true;
  }

  /** Without them: the message, then a fifth of the Hitpoints the player has (Wiki) a tick later (ticks 204-205). */
  function shock(player) {
    player.sendMessage("As your hands touch the gate you feel a shock.");
    Sounds.sendSound(player, new Sound(GATE_SHOCK_SOUND, 1, 0, 0));
    const damage = Math.floor(player.getSkillManager().getCurrentLevel(Skill.HITPOINTS) * GATE_SHOCK_FRACTION);
    soon(player, GATE_SHOCK_DELAY, () => {
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
    });
  }

  /**
   * Doors.plugin asks here before opening a door (door:toggle); a refusal is handled here and an
   * allowed crossing is left to its pass-through gate, which walks the player across.
   */
  function handleDoorToggle(event) {
    const { player, objectId } = event;
    if (objectId === FRONT_DOOR_LOC_ID) {
      if (refuseFrontDoor(player)) event.handled = true;
      return;
    }
    if (objectId === BACK_DOOR_LOC_ID) {
      if (player.getLocation().getY() > GARDEN_MAX_Y && refuseBackDoor(player)) event.handled = true;
      return;
    }
    if (objectId === SHED_DOOR_LOC_ID) {
      if (refuseShedDoor(player)) {
        event.handled = true;
        return;
      }
      if (player.getLocation().getX() < SHED_INSIDE_MIN_X) enterShed(player);
      return;
    }
    if (GATE_LOC_IDS.has(objectId) && !wearingGloves(player)) {
      event.handled = true;
      shock(player);
    }
  }

  /**
   * The basement ladders land where live does (ticks 189, 263), not on the map's other end: Ladders
   * asks first (ladders:climb), then climbs with its animation and timing to the given tile.
   */
  function claimBasementLadder(request) {
    if (request.handled) return;
    const down = request.objectId === LADDER_DOWN_LOC_ID;
    if (!down && request.objectId !== LADDER_UP_LOC_ID) return;
    request.handled = true;
    const tile = down ? BASEMENT_TILE : GROUND_FLOOR_TILE;
    api.emitCustomEvent(down ? "ladders:climbDown" : "ladders:climbUp", {
      player: request.player,
      destination: new Location(tile.x, tile.y, tile.z),
    });
  }

  /** All the object interactions in and around the house; the doors, gate and ladders go through their plugins. */
  function handleObjectInteraction(event) {
    const { objectId } = event;
    if (objectId === BOXES_LOC_ID) {
      searchBoxes(event);
      return;
    }
    if (objectId === POTTED_PLANT_LOC_ID) {
      event.handled = true;
      searchPottedPlant(event);
      return;
    }
    if (objectId === DRAWERS_SHUT_LOC_ID || objectId === DRAWERS_OPEN_LOC_ID) {
      event.handled = true;
      handleDrawers(event);
      return;
    }
    if (objectId === CUPBOARD_SHUT_LOC_ID || objectId === CUPBOARD_OPEN_LOC_ID) {
      event.handled = true;
      handleCupboard(event);
      return;
    }
    if (objectId === FOUNTAIN_LOC_ID) {
      event.handled = true;
      searchFountain(event);
      return;
    }
  }

  /**
   * Cheese on a mouse hole, or dropped beside it (4dfe341f t575, b02447e6 t5714, bf3f07c4 t17404): the player bends down,
   * and a tick later the cheese is gone and the (owner-only) mouse is out. It is the cheese in the clicked slot: moved or
   * gone by then, as after a second click on it, no other is taken.
   */
  function putCheeseDown(player, slot) {
    const inventory = player.getInventory(), cheese = inventory.getItems()[slot];
    reach(player, PICKUP_FLOOR_ANIMATION, REACH_DELAY);
    soon(player, MOUSE_DELAY, () => {
      if (inventory.getItems()[slot] !== cheese || cheese?.getId() !== CHEESE_ITEM_ID || cheese.getAmount() <= 0) return;
      inventory.deleteAtSlot(slot, 1);
      bringOutMouse(player);
      for (const [sound, delay] of CHEESE_SOUNDS) Sounds.sendSound(player, new Sound(sound, 1, delay, 0));
      const box = () => talks.play(player, "the-witch-s-house-after-dropping-cheese-in-front-of-the-mouse-hole");
      if (!makeRoomForMouse(player)) box();
      else soon(player, MOUSE_DELAY, box, () => inBounds(player.getLocation().getX(), player.getLocation().getY(), MOUSE_ROOM));
    }, standing(player));
  }

  function bringOutMouse(player) {
    const tracked = mouseByPlayer.get(player);
    if (tracked) api.removeNpc(tracked);
    const mouse = api.spawnNpc({
      id: MOUSE_NPC_ID,
      x: MOUSE_TILE.x,
      y: MOUSE_TILE.y,
      z: MOUSE_TILE.z,
      wanderRadius: 1,
      owner: player,
      ownerOnly: true,
    });
    if (mouse) mouseByPlayer.set(player, mouse);
  }

  /** A player on the mouse's own tile steps west as it comes, and their box waits a tick (4dfe341f t576-577). */
  function makeRoomForMouse(player) {
    const at = player.getLocation();
    if (at.getX() !== MOUSE_TILE.x || at.getY() !== MOUSE_TILE.y) return false;
    player.getMovementQueue().walkStep(-1, 0);
    return true;
  }

  function useCheeseOnHole(event) {
    event.handled = true;
    putCheeseDown(event.player, event.itemSlot);
  }

  /** Wiki: "Drop your cheese or use it on the mouse hole." Before and after the quest it is dropped like any other. */
  function dropCheese(event) {
    const { player } = event;
    const stage = quest.getStage(player), at = player.getLocation();
    if (event.handled || event.itemId !== CHEESE_ITEM_ID || event.dropToGround === false) return;
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE) return;
    if (at.getZ() !== 0 || !inBounds(at.getX(), at.getY(), MOUSE_ROOM)) return;
    event.handled = true;
    event.dropToGround = false;
    putCheeseDown(player, event.slot);
  }

  /** The shed key on the shed door opens it like Open with the key held. */
  function useShedKeyOnDoor(event) {
    const { player } = event;
    event.handled = true;
    if (player.getLocation().getX() < SHED_INSIDE_MIN_X) enterShed(player);
    api.emitCustomEvent("door:open", { player, object: event.object, handled: false });
  }

  function handleItemOnObject(event) {
    if (event.itemId === SHED_KEY_ITEM_ID && event.objectId === SHED_DOOR_LOC_ID) {
      useShedKeyOnDoor(event);
      return;
    }
    if (event.itemId === CHEESE_ITEM_ID && MOUSE_HOLE_LOC_IDS.has(event.objectId)) useCheeseOnHole(event);
  }

  function handleItemOnNpc(event) {
    if (event.itemId !== MAGNET_ITEM_ID) return;
    const { player } = event;
    const tracked = mouseByPlayer.get(player);
    if (!tracked || event.target !== tracked) return;
    event.handled = true;
    const stage = quest.getStage(player);
    if (stage >= STAGE_UNLOCKED_BACK_DOOR) {
      player.sendMessage(DOOR_ALREADY_UNLOCKED);
      return;
    }
    if (stage < STAGE_FOUND_MAGNET) {
      player.sendMessage(WRONG_MAGNET);
      return;
    }
    player.getInventory().deleteAtSlot(event.slot, 1); // the one used: a dropped magnet can be had twice
    api.removeNpc(tracked);
    mouseByPlayer.delete(player);
    quest.setStage(player, STAGE_UNLOCKED_BACK_DOOR);
    for (const [sound, delay] of MAGNET_SOUNDS) Sounds.sendSound(player, new Sound(sound, 1, delay, 0));
    talks.play(player, "the-witch-s-house-using-a-magnet-on-the-mouse");
  }

  /** Reading the diary opens the book and counts as read straight away (tick 357). */
  function handleItemAction(event) {
    if (event.itemId !== DIARY_ITEM_ID) return;
    if (event.option && !/read/i.test(event.option)) return;
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) === STAGE_UNLOCKED_BACK_DOOR) quest.setStage(player, STAGE_READ_DIARY);
    openBook(player, DIARY_TITLE, DIARY_PAGES);
  }

  // --- Nora and the garden

  const noraPatrol = { direction: 1, wait: 0 };
  /** Player -> { hold }: caught, and the movement lock the catch itself has put on them, if any yet. */
  const caught = new WeakMap();

  /**
   * Her own patrol, every tick: the area may never see her enter (she spawns inside it), so the
   * wander and walk-home logic is switched off here, and a step that cannot be taken, or a tile off
   * her row, is dropped and walked back from rather than left to stall the patrol for good.
   */
  function walkNora(npc) {
    npc.setScriptedMovement(true);
    if (noraPatrol.wait > 0) {
      noraPatrol.wait--;
      return;
    }
    const queue = npc.getMovementQueue();
    if (queue.isStepBlocked?.()) queue.reset();
    if (npc.getLocation().getY() !== NORA_ROW) {
      stepBackToRow(npc, queue);
      return;
    }
    if (queue.size() > 0) return;
    const x = npc.getLocation().getX();
    if (x >= NORA_EAST_X) noraPatrol.direction = -1;
    else if (x <= NORA_WEST_X) noraPatrol.direction = 1;
    queue.walkStep(noraPatrol.direction, 0);
  }

  /**
   * Off her row, she heads for its nearest patrol tile one walkable step at a time: straight at it,
   * else along one axis. (2903,3463) beside her west end is the statue, so from 2903,3462 the way
   * back is east first, then north.
   */
  function stepBackToRow(npc, queue) {
    queue.reset();
    const at = npc.getLocation();
    const dx = Math.sign(Math.max(NORA_WEST_X, Math.min(NORA_EAST_X, at.getX())) - at.getX());
    const dy = Math.sign(NORA_ROW - at.getY());
    for (const [x, y] of [[dx, dy], [dx, 0], [0, dy], [-1, 0], [1, 0]]) {
      if ((x !== 0 || y !== 0) && queue.canWalk(x, y)) {
        queue.walkStep(x, y);
        return;
      }
    }
  }

  /** Only a player on the quest's way through the garden; the back door opens at this stage. */
  function noraHunts(player) {
    const stage = quest.getStage(player);
    return stage >= STAGE_UNLOCKED_BACK_DOOR && stage < STAGE_COMPLETE;
  }

  const tallHedge = (x, y, z) => (RegionManager.getClipping(x, y, z, null) & RegionManager.PROJECTILE_TILE_BLOCKED) !== 0;

  /** The tiles strictly between two tiles, along the straight line from one to the other. */
  function tilesBetween(fromX, fromY, toX, toY) {
    const steps = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY));
    const tiles = [];
    for (let i = 1; i < steps; i++) {
      tiles.push([Math.round(fromX + ((toX - fromX) * i) / steps), Math.round(fromY + ((toY - fromY) * i) / steps)]);
    }
    return tiles;
  }

  /** Within 3 tiles, with no tall hedge between the player and her, nor between the player and her row. */
  function noraSees(npc, player) {
    const from = npc.getLocation();
    const to = player.getLocation();
    const z = to.getZ();
    if (from.getZ() !== z) return false;
    if (Math.max(Math.abs(to.getX() - from.getX()), Math.abs(to.getY() - from.getY())) > NORA_SIGHT) return false;
    const towardRow = Math.sign(from.getY() - to.getY());
    for (let y = to.getY() + towardRow; towardRow !== 0 && y !== from.getY(); y += towardRow) {
      if (tallHedge(to.getX(), y, z)) return false;
    }
    return !tilesBetween(to.getX(), to.getY(), from.getX(), from.getY()).some(([x, y]) => tallHedge(x, y, z));
  }

  function takeBallAndKey(player) {
    for (const itemId of [BALL_ITEM_ID, SHED_KEY_ITEM_ID]) {
      player.getInventory().deleteNumber(itemId, player.getInventory().getAmount(itemId));
    }
  }

  function castCurse(npc, player) {
    npc.forceChat("Klarata... Sepptento... Valkan!");
    const cast = new Graphic(NORA_CAST_GRAPHIC);
    cast.height = NORA_CAST_GRAPHIC_HEIGHT;
    npc.performGraphic(cast);
    Projectile.createProjectile(npc, player, NORA_CURSE_PROJECTILE, NORA_CURSE_START, NORA_CURSE_END,
      NORA_CURSE_PROJECTILE_HEIGHT, NORA_CURSE_PROJECTILE_HEIGHT)
      .withAngle(NORA_CURSE_ANGLE)
      .withProgress(NORA_CURSE_PROGRESS)
      .sendProjectile();
    // (id, delay, height): a two-argument Graphic reads 100 as a height.
    player.performGraphic(new Graphic(NORA_CURSE_IMPACT_GRAPHIC, NORA_CURSE_END, NORA_CURSE_IMPACT_HEIGHT));
    const at = npc.getLocation();
    const target = player.getLocation();
    Sounds.playAreaSound({ soundId: NORA_CAST_SOUND, x: at.getX(), y: at.getY(), level: at.getZ(), radius: NORA_SOUND_RADIUS, source: npc });
    Sounds.playAreaSound({ soundId: NORA_HIT_SOUND, x: target.getX(), y: target.getY(), level: target.getZ(), delay: NORA_CURSE_END, radius: NORA_SOUND_RADIUS, source: npc });
  }

  /**
   * She stops for the whole catch and walks on the tick after the teleport. The player's own walk goes on past the
   * curse (cc7613ae t18586-18590, 4dfe341f t668-671); it is held after the last step recorded.
   */
  function catchPlayer(npc, player) {
    caught.set(player, { hold: null });
    noraPatrol.wait = CAUGHT_TELEPORT_TICKS;
    npc.getMovementQueue().reset();
    npc.setPositionToFace(player.getLocation());
    npc.forceChat("Stop! Thief!");
    goOnWithCatch(npc, player, onTheWay(player), 1);
  }

  /** A tick of the catch at a time. A death, a teleport or a forced move takes the player out of her hands. */
  function goOnWithCatch(npc, player, here, tick) {
    const held = caught.get(player);
    later({}, 1, () => {
      if (caught.get(player) !== held) return;
      if (leaving(player) || !here()) return endCatch(player);
      if (tick === CAUGHT_CAST_TICKS) castCurse(npc, player);
      if (tick === CAUGHT_HOLD_TICKS) {
        const queue = player.getMovementQueue();
        queue.setBlockMovement(true).reset();
        held.hold = queue.getBlockMovementGeneration();
      }
      if (tick === CAUGHT_TELEPORT_TICKS) return putOut(player);
      return goOnWithCatch(npc, player, here, tick + 1);
    });
  }

  /**
   * One rule for every end of a catch, ours but for her own teleport: whoever she has caught loses the ball and the shed
   * key, by a death, a teleport, a forced move or a logout too, so no way out carries the ball past her. A lock that a
   * death or a teleport has put on the player since is theirs to lift.
   */
  function endCatch(player) {
    const held = caught.get(player), queue = player.getMovementQueue();
    caught.delete(player);
    takeBallAndKey(player);
    if (held.hold === queue.getBlockMovementGeneration() && !taken(player)) queue.setBlockMovement(false);
  }

  /** Out next to the Boy; the stage stays (b02447e6 t6034). */
  function putOut(player) {
    endCatch(player);
    player.moveTo(new Location(CAUGHT_TILE.x, CAUGHT_TILE.y, CAUGHT_TILE.z));
  }

  class WitchsGarden extends Area {
    constructor() {
      // The row Nora walks and the paths around its hedges, as far as the shed door.
      super([new Boundary(2901, 2933, 3460, 3466, 0)]);
    }

    getName() {
      return "WitchsGarden";
    }

    /** A player whom a death, a teleport or a forced move already has is not caught. */
    process(mobile) {
      if (!mobile.isNpc?.() || mobile.getId() !== NORA_NPC_ID) return;
      const npc = mobile.getAsNpc();
      walkNora(npc);
      for (const player of this.getPlayers()) {
        if (caught.has(player) || leaving(player) || !noraHunts(player) || !noraSees(npc, player)) continue;
        catchPlayer(npc, player);
        break;
      }
    }
  }

  /** What a logout or a server stop settles before the save: a catch ends by the Boy, unless something else has the player. */
  function settle(player) {
    if (caught.has(player)) (leaving(player) ? endCatch : putOut)(player);
    beatExperiment(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    settle(player);
    const experiment = experimentByPlayer.get(player);
    if (experiment) api.removeNpc(experiment);
    const mouse = mouseByPlayer.get(player);
    if (mouse) api.removeNpc(mouse);
    experimentByPlayer.delete(player);
    mouseByPlayer.delete(player);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  itemOnGroundManager = api.getItemOnGroundManager();

  quest = registerQuest(api, {
    combatNpcIds: () => EXPERIMENT_NPC_IDS,
    key: "witchs_house",
    name: "Witch's House",
    varpId: VARP_WITCHS_HOUSE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 4,
    xpRewards: [{ skillId: Skill.HITPOINTS.getIndex(), amount: 6325, label: "Hitpoints" }],
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemId: BALL_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    buildJournal,
    onReward: grantReward,
  });

  api.registerArea(new WitchsGarden());
  talks.register();
  api.onNpcInteraction("Boy", { "Talk-to": talkToBoy });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", warnBeforeStart);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleMessage);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("ladders:climb", claimBasementLadder);
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcBeforeDeath(handleExperimentBeforeDeath);
  api.onNpcDeath(handleExperimentDeath);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemDropPolicy(dropCheese);
  api.onItemAction(handleItemAction);
  api.onGroundItemPickup(handleBallPickup);
  // Wiki (Ball): the spell never reaches the one in the shed.
  refuseTelegrab(api, (_player, groundItem) => {
    const at = groundItem.getPosition();
    return groundItem.getItem().getId() === BALL_ITEM_ID && inShed({ x: at.getX(), y: at.getY(), z: at.getZ() });
  }, "I can't reach that!");
  api.onPlayerLogout(handleLogout);
  settleAtShutdown(api, settle);
  api.onPlayerLogin(handleLogin);
};
