/**
 * Scrambled! (members).
 *
 * Route, stages, timings and presentation from RSProx captures 3072 (rev 231) and 1106 (rev 237),
 * words from the OSRS Wiki transcript. Cutscenes are in Scenes.Scrambled.js, the egg's shifting
 * names in Names.Scrambled.js.
 *
 * varbit 16758 "scrambled" runs 0,2,4,6,8,10,12,14,16,18,19,20,22,24,26,28,30. Its siblings in
 * varp 4748 drive the cache's own NPC and loc forms, so Alan, the egg, the three men and the
 * eggs on show are ordinary world spawns and the quest only sets the varbits:
 *   16759/16764/16765  Nezketi/Kauayotl/Acatzin: 1 asked, 2 agreed, 3 task done or set,
 *                      4 whetstone repaired (Acatzin), 7 gone to the temple
 *   16766/16769/16770  jaguar/dragon/chicken egg: 1 to find, 2 guardian out, 3 guardian dead,
 *                      4 set up for judging, 5 broken
 *   16994              the egg on the wall is there (before the fall, and after until taken)
 *   16995              workbench nails taken
 *
 * The egg jigsaw is interface 922, opened with varp 4756 = dbrow 5397. The cache's own scripts
 * build the 26 pieces, handle drag/rotate and send IF_TRIGGEROPLOCAL each time a piece is dropped or
 * rotated. This plugin locks a piece (script 7970, varp 4749) once it is upright on its spot.
 */
const Saws = require("../../items/Saws");
const Hammers = require("../../items/Hammers");
const createEggNames = require("./Names.Scrambled");
const createScrambledScenes = require("./Scenes.Scrambled");
const { triggerInts } = require("../../interface/widgetGroup");

module.exports = function registerScrambledQuest(api) {
  const {
    Animation, ChatType, DialogueChainBuilder, Item, ItemIdentifiers, ItemStatementDialogue,
    Location, NpcDialogue, NpcIdentifiers, Skill, Sound, Sounds, StatementDialogue,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");

  const PAGE = "Scrambled!";
  const EGG_PAGE = "Humphrey Dumphrey";

  const VARBIT_STAGE = 16758;
  const VARP_SCRAMBLED = 4748;

  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 2;
  const STAGE_CONFIRMED = 4;
  const STAGE_EGG_FELL = 6;
  const STAGE_INSPECTED = 8;
  const STAGE_KING_POINTED = 10;
  const STAGE_KING_BRIEFED = 12;
  const STAGE_MEN = 14;
  const STAGE_GATHERED = 16;
  const STAGE_PLAN = 18;
  const STAGE_FIRST_EGG = 19;
  const STAGE_GIVEN = 20;
  const STAGE_JUDGED = 22;
  const STAGE_FIXING = 24;
  const STAGE_FIXED = 26;
  const STAGE_FINALE = 28;
  const STAGE_COMPLETE = 30;

  const VARBIT_EGG_VISIBLE = 16994;
  const VARBIT_NAILS = 16995;

  const ASKED = 1;
  const AGREED = 2;
  const TASKED = 3;
  const WHETSTONE_REPAIRED = 4;
  const DEPARTED = 7;

  const EGG_TO_FIND = 1;
  const EGG_GUARDED = 2;
  const EGG_UNGUARDED = 3;
  const EGG_SET_UP = 4;
  const EGG_BROKEN = 5;

  const MAN_NEZKETI = "nezketi";
  const MAN_KAUAYOTL = "kauayotl";
  const MAN_ACATZIN = "acatzin";
  const MEN = new Map([
    [MAN_NEZKETI, { varbit: 16759, npcId: NpcIdentifiers.NEZKETI, name: "Nezketi" }],
    [MAN_KAUAYOTL, { varbit: 16764, npcId: NpcIdentifiers.KAUAYOTL, name: "Kauayotl" }],
    [MAN_ACATZIN, { varbit: 16765, npcId: NpcIdentifiers.ACATZIN, name: "Acatzin" }],
  ]);
  const MAN_BY_NPC = new Map([...MEN].map(([key, man]) => [man.npcId, key]));

  const EGGS = [
    {
      key: "chicken",
      varbit: 16770,
      itemId: ItemIdentifiers.LARGE_EGG,
      locIds: [56926, 56927], // scr_eggs_chicken and its searchable form
      guardianId: NpcIdentifiers.LARGE_CHICKEN,
      guardianTile: { x: 1240, y: 3138 },
      warning: "A nearby chicken doesn't take kindly to you trying to take one of its eggs.",
      taken: "You find a nice large egg. You take it.",
      noRoom: "You find a nice large egg, but you don't have enough room to take it.",
      giveNpc: MAN_ACATZIN,
      setupStep: "0pMMZD",
      giveVariant: "after-collecting-the-three-eggs-talking-to-acatzin",
      giveAgainVariant: "after-collecting-the-three-eggs-talking-to-acatzin-talking-to-acatzin-again",
    },
    {
      key: "jaguar",
      varbit: 16766,
      itemId: ItemIdentifiers.JAGUAR_EGG,
      locIds: [56932, 56933],
      guardianId: NpcIdentifiers.BLACK_JAGUAR_2,
      guardianTile: { x: 1332, y: 3124 },
      // Recordings 3072 and 1106 both say "one of the eggs"; the Wiki transcript says "its eggs", which the
      // project's conflict rule keeps until a maintainer accepts the recorded line.
      warning: "A nearby jaguar doesn't take kindly to you trying to take one of its eggs.",
      taken: "You find an egg. You're not convinced a jaguar laid it, but you take it anyway.",
      noRoom: "You find an egg, but you don't have enough room to take it.",
      giveNpc: MAN_NEZKETI,
      setupStep: "NXRXMq",
      giveVariant: "after-collecting-the-three-eggs-nezketi",
      giveAgainVariant: "after-collecting-the-three-eggs-nezketi-talking-to-nezketi-again",
    },
    {
      key: "dragon",
      varbit: 16769,
      itemId: ItemIdentifiers.DRAGON_EGG,
      locIds: [56929, 56930],
      guardianId: NpcIdentifiers.RED_DRAGON_9,
      guardianTile: { x: 1254, y: 9480 },
      warning: "A nearby dragon doesn't take kindly to you trying to take one of its eggs.",
      taken: "You find a dragon egg. You take it.",
      noRoom: "You find a dragon egg, but you don't have enough room to take it.",
      giveNpc: MAN_KAUAYOTL,
      setupStep: "teOflj",
      giveVariant: "after-collecting-the-three-eggs-kauayotl",
      giveAgainVariant: "after-collecting-the-three-eggs-kauayotl-talking-to-kauayotl-again",
    },
  ];
  const EGG_BY_LOC = new Map(EGGS.flatMap((egg) => egg.locIds.map((id) => [id, egg])));
  const EGG_BY_SETUP_STEP = new Map(EGGS.map((egg) => [egg.setupStep, egg]));
  const EGG_BY_GUARDIAN = new Map(EGGS.map((egg) => [egg.guardianId, egg]));
  /** How far a guardian stays out before it gives up and goes back to its eggs. */
  const GUARDIAN_LEASH = 30;
  const GUARDIAN_CHECK_TICKS = 5;

  const ALAN_NPC_ID = NpcIdentifiers.ALAN_2;
  const KING_NPC_ID = NpcIdentifiers.KING;
  const BLACKSMITH_NPC_ID = NpcIdentifiers.BLACKSMITH_4;
  const FARMER_NPC_ID = NpcIdentifiers.FARMER_34;
  const EGG_NPC_ID = NpcIdentifiers.HUMPHREY_DUMPHREY; // 14487, Talk-to
  const BROKEN_EGG_NPC_ID = NpcIdentifiers.HUMPHREY_DUMPHREY_2; // 14488, Inspect
  const FIX_EGG_NPC_ID = NpcIdentifiers.HUMPHREY_DUMPHREY_3; // 14489, Fix
  /** The world spawns that show an egg: on the wall, fallen, and moved aside. */
  const EGG_SPAWN_IDS = new Set([14478, 14479, 14480]);
  /** Alan and the three men (village and temple): they wander, but stand still once spoken to. */
  const WANDERING_CAST_SPAWN_IDS = new Set([14474, 14497, 14498, 14499, 14500, 14501, 14502]);
  const CITIZEN_NPC_IDS = new Set([
    NpcIdentifiers.CITIZEN_125, NpcIdentifiers.CITIZEN_126, NpcIdentifiers.CITIZEN_127,
    NpcIdentifiers.CITIZEN_128, NpcIdentifiers.CITIZEN_129, NpcIdentifiers.CITIZEN_130,
    NpcIdentifiers.CITIZEN_131, NpcIdentifiers.CITIZEN_132, FARMER_NPC_ID,
  ]);

  const QUEST_ZONE = { minX: 1190, maxX: 1300, minY: 3070, maxY: 3190, levels: [0] };
  const BONES_TILE = new Location(1247, 3156, 0);
  /**
   * The cart and whetstone's tools, laid out privately while the quest wants them (they are not world
   * spawns here: ground-items.json is the dumper's, and it leaves quest rows out). Tiles from capture 3072.
   */
  const PLANK_TILE = new Location(1238, 3076, 0);
  const HAMMER_TILE = new Location(1207, 3108, 0);
  const SAW_TILE = new Location(1212, 3093, 0);

  const WHETSTONE_OBJECT_IDS = new Set([56936, 56938, 56939]);
  const WORKBENCH_OBJECT_ID = 56945;
  const DAMIANA_OBJECT_ID = 56935;

  const PET_EGG_ITEM_ID = ItemIdentifiers.EGG_4; // 30970
  const SCRAMBLED_EGG_SCROLL_ITEM_ID = 30972; // SCRAMBLED_EGG_DUMMY, the scroll's icon
  const ALANS_BONES_ITEM_ID = ItemIdentifiers.ALANS_BONES;
  const DAMIANA_LEAVES_ITEM_ID = ItemIdentifiers.DAMIANA_LEAVES;
  const DAMIANA_WATER_ITEM_ID = ItemIdentifiers.DAMIANA_WATER;
  const DAMIANA_TEA_BOWL_ITEM_ID = ItemIdentifiers.DAMIANA_TEA;
  const DAMIANA_TEA_CUP_ITEM_ID = ItemIdentifiers.CUP_OF_TEA_22;
  const DAMAGED_AXE_ITEM_ID = ItemIdentifiers.ACATZINS_AXE;
  const FIXED_AXE_ITEM_ID = ItemIdentifiers.ACATZINS_AXE_2;
  const EMPTY_CUP_ITEM_ID = ItemIdentifiers.EMPTY_CUP;
  const BOWL_ITEM_ID = ItemIdentifiers.BOWL;
  const BOWL_OF_WATER_ITEM_ID = ItemIdentifiers.BOWL_OF_WATER;
  const BOWL_OF_HOT_WATER_ITEM_ID = ItemIdentifiers.BOWL_OF_HOT_WATER;
  const CUP_OF_TEA_ITEM_ID = ItemIdentifiers.CUP_OF_TEA_2;
  const PLANK_ITEM_ID = ItemIdentifiers.PLANK;
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER;
  const SAW_ITEM_ID = ItemIdentifiers.SAW;
  const IRON_NAILS_ITEM_ID = ItemIdentifiers.IRON_NAILS;
  /** "six nails of any kind", in the order they are used up. */
  const NAIL_ITEM_IDS = [
    ItemIdentifiers.BRONZE_NAILS, IRON_NAILS_ITEM_ID, ItemIdentifiers.STEEL_NAILS, ItemIdentifiers.BLACK_NAILS,
    ItemIdentifiers.MITHRIL_NAILS, ItemIdentifiers.ADAMANTITE_NAILS, ItemIdentifiers.RUNE_NAILS,
  ];
  const CART_PLANKS = 2;
  const CART_NAILS = 6;
  const WORKBENCH_NAILS = 20;
  const TEA_COOKING_XP = 68;

  const BUILD_ANIMATION = 3676;
  const CART_SOUND = 938;
  const WHETSTONE_SOUND = 2721;
  const AXE_ANIMATION = 12328;
  const AXE_SOUND = 1485;
  const WHETSTONE_SPARKS_ANIMATION = 2998;
  const WHETSTONE_SPIN_ANIMATION = 2997;
  const PICK_ANIMATION = 10094;
  const PICK_SOUND = 2581;
  const TAKE_SOUND = 2582;
  const LEAVES_SOUND = 2211;
  const BOIL_ANIMATION = 896;
  const BOIL_SOUND = 2577;
  const POUR_SOUND = 2401;
  const DRINK_ANIMATION = 829;
  const TAKE_ANIMATION = 827;
  const JIGSAW_DONE_SOUND = 2655;
  const TEA_OVERHEAD = "Aaah, nothing like a nice cuppa tea!";

  const V_START = "starting-off";
  const V_EGG_INSPECT = "starting-off-the-great-fall";
  const V_CITIZEN = "starting-off-the-great-fall-talking-to-the-nearby-farmer-or-citizen";
  const V_KING_CITIZEN = "starting-off-the-great-fall-talking-to-the-king-the-bartender";
  const V_KING_DIRECT = "starting-off-the-great-fall-talking-to-king-first-without-talking-to-anyone-else";
  const V_KING_AGAIN = "starting-off-the-great-fall-talking-to-king-again";
  const V_KING_MEN = "talking-to-king-after-gathering-all-her-men";
  const V_KING_POST = "post-quest-dialogue-king";

  const V_ACATZIN_INTRO = "all-the-king-s-men-talking-to-acatzin";
  const V_ACATZIN_REFUSED = "all-the-king-s-men-talking-to-acatzin-talking-to-acatzin-after-refusing-to-talk-to-the-blacksmith";
  const V_ACATZIN_AGAIN = "all-the-king-s-men-talking-to-acatzin-subsequent-dialogue-with-acatzin";
  const V_ACATZIN_AXE = "all-the-king-s-men-talking-to-the-blacksmith-talking-to-acatzin-after-receiving-the-axe";
  const V_ACATZIN_POST = "post-quest-dialogue-acatzin";
  const V_BS_INTRO = "all-the-king-s-men-talking-to-the-blacksmith";
  const V_BS_AGAIN = "all-the-king-s-men-talking-to-the-blacksmith-talking-to-the-blacksmith-again-before-repairing-the-whetstone";
  const V_BS_AFTER = "all-the-king-s-men-talking-to-the-blacksmith-talking-to-the-blacksmith-after-repairing-the-whetstone";
  const V_WHETSTONE = "all-the-king-s-men-talking-to-the-blacksmith-repairing-the-whetstone";

  const V_NEZKETI_INTRO = "all-the-king-s-men-talking-to-nezketi";
  const V_NEZKETI_REFUSED = "all-the-king-s-men-talking-to-nezketi-talking-to-nezketi-after-refusing-to-give-him-tea";
  const V_NEZKETI_AGAIN = "all-the-king-s-men-talking-to-nezketi-subsequent-dialogue-with-nezketi";
  const V_NEZKETI_MAKING_TEA = "all-the-king-s-men-talking-to-nezketi-making-the-tea";
  const V_NEZKETI_TEA = "all-the-king-s-men-talking-to-nezketi-talking-to-nezketi-with-brewed-tea";
  const V_NEZKETI_POST = "post-quest-dialogue-nezketi";

  const V_KAUAYOTL_INTRO = "all-the-king-s-men-talking-to-kauayotl";
  const V_KAUAYOTL_REFUSED = "all-the-king-s-men-talking-to-kauayotl-talking-to-kauayotl-again-after-refusing-to-help";
  const V_KAUAYOTL_AGAIN = "all-the-king-s-men-talking-to-kauayotl-subsequent-dialogue-with-kauayotl";
  const V_CART = "all-the-king-s-men-talking-to-kauayotl-fixing-the-cart";
  const V_KAUAYOTL_AFTER = "all-the-king-s-men-talking-to-kauayotl-talking-to-kauayotl-after-fixing-the-cart";
  const V_KAUAYOTL_POST = "post-quest-dialogue-kauayotl";

  const V_TEMPLE_PLAN = "talking-to-king-after-gathering-all-her-men-talking-to-any-of-king-s-men-at-the-temple";
  const V_REMIND = {
    [MAN_ACATZIN]: "talking-to-king-after-gathering-all-her-men-talking-to-king-s-men-again-talking-to-acatzin",
    [MAN_NEZKETI]: "talking-to-king-after-gathering-all-her-men-talking-to-king-s-men-again-talking-to-nezketi",
    [MAN_KAUAYOTL]: "talking-to-king-after-gathering-all-her-men-talking-to-king-s-men-again-talking-to-kauayotl",
  };
  const V_ALL_EGGS = "after-collecting-the-three-eggs-after-placing-all-of-the-eggs-to-be-judged";
  const V_JUDGE = "judging-the-eggs";
  const V_FIX = "judging-the-eggs-talking-to-any-of-king-s-men-before-putting-humphrey-dumphrey-back-together";
  const V_EGG_TAKE = "standard-dialogue-before-picking-up-the-egg";
  const V_EGG_INTERACT = "standard-dialogue-interact-option-on-the-egg-in-the-inventory";

  const EGG_BROKEN_LINE = "The egg is well and truly broken. You cannot see any way to put him back together again.";
  const AFTER_JUDGING_LINE = "What are we going to do now?";
  const JUDGING_CROWD = "King's men and the Player";

  const PROFANITY_ON_IDS = new Set(["XIV3xs", "8wyNJx", "HpBDKB"]);
  const PROFANITY_OFF_IDS = new Set(["31iRqs", "7O2bIU", "4D6mHx"]);
  const EGG_INTERACT_CONDITION_ID = "nqU4Qn";
  /** Jatziri's egg option, gated by the Wiki's own words rather than a step id. */
  const DURING_QUEST_CONDITION = "During Scrambled!";

  const INTRO_SCENE_STEP = "KvvDVx";
  const EGG_FALLS_STEP = "2DUXLf";
  const ALL_EGGS_FALL_STEP = "dPmRwZ";
  const FIX_ATTEMPT_STEP = "QzLEE2";
  const ALAN_RETURNS_STEP = "R85gy5";
  const ALAN_DIES_STEP = "Txl_sf";
  const WHETSTONE_FIXED_STEP = "RjBq3R";
  const AXE_GIVEN_STEP = "Y9EqBN";
  const AXE_ICON_STEP = "cXz59o";
  const AXE_HANDED_STEP = "vP_T1a";
  const ACATZIN_LEAVES_STEP = "Ycv_sH";
  const CUP_GIVEN_STEPS = new Set(["MKmsN9", "GZ5xmp"]);
  const TEA_HANDED_STEP = "mLipel";
  const CART_FIXED_STEP = "hRq_q5";
  const KAUAYOTL_DEPARTED_STEP = "i-UzgE";
  const EGG_BROKEN_STEP = "pR1dDX";
  const EGG_TAKEN_STEP = "3f4U7h";
  const EGG_NO_ROOM_STEP = "U8jOKE";

  // Cache jigsaw (interface 922). The onLoad scripts build the 26 pieces from dbrow 5397;
  // dragging/rotating calls if_triggeroplocal, and script 7970 locks a solved piece.
  const JIGSAW_GROUP = 922;
  const JIGSAW_PIECES_CHILD = 7;
  const JIGSAW_PIECES_UID = (JIGSAW_GROUP << 16) | JIGSAW_PIECES_CHILD;
  const JIGSAW_DBROW = 5397;
  const JIGSAW_VARP = 4756;
  const JIGSAW_PROGRESS_VARP = 4749;
  const JIGSAW_LOCK_SCRIPT = 7970;
  const JIGSAW_PIECE_COUNT = 26;
  const JIGSAW_SCRIPT_TRIGGER = 1 << 23;
  /**
   * A drop (script 7967) and a click on Rotate (7969) both send [piece, x, y, angle]. Live locks a
   * piece only upright (angle 0) and within 10 px of its spot on each axis: captures 3072 and 1106
   * locked all 52 pieces at angle 0 and at most (9, 4) and (-5, -10) off, and left drops at
   * (2, -11), (0, 11), (13, 9) and (-15, -4), and every piece on another angle.
   */
  const JIGSAW_SNAP_DISTANCE = 10;
  // Target positions from Quest Helper's EggSolver, in piece order (the tiles captures 3072 and 1106 lock to).
  const JIGSAW_POSITIONS = [
    [194, 121], [217, 27], [260, 22], [250, 41], [175, 58], [198, 60],
    [288, 71], [231, 71], [231, 99], [257, 113], [273, 115], [306, 119],
    [243, 149], [309, 160], [269, 177], [297, 217], [252, 213], [244, 255],
    [199, 248], [222, 199], [187, 210], [149, 179], [209, 160], [165, 141],
    [157, 103], [196, 105],
  ];

  const STATE_PREFIX = "scrambled:";
  const VERSION_ATTRIBUTE = "scrambled:version";
  const VERSION = 2;
  const JIGSAW_ATTRIBUTE = "scrambled:jigsaw";
  const OLD_STAGE_MAP = new Map([[1, 6], [2, 8], [3, 14], [4, 16], [5, 18], [6, 20], [7, 24], [8, 30]]);
  const BITS_ATTRIBUTE = "quest.scrambled.bits";
  const BIT_CITIZEN_MET = 1;
  const BIT_PET_EGG_TAKEN = 1 << 2;

  /** The tea-making condition matching a just-performed item use. */
  const teaAction = new WeakMap();
  /** The guardian each player has out. */
  const guardians = new WeakMap();
  /** Players part-way through a timed piece of work (picking, hammering). */
  const working = new WeakSet();
  const names = createEggNames(api);

  let quest;
  let scenes;

  // ==========================================================================
  // State helpers
  // ==========================================================================

  const bits = (player) => Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  const hasBit = (player, bit) => (bits(player) & bit) !== 0;
  const setBit = (player, bit) => player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
  const clearBit = (player, bit) => player.setAttribute(BITS_ATTRIBUTE, bits(player) & ~bit);

  const stateKey = (kind, key) => `${STATE_PREFIX}${kind}-${key}`;
  const readState = (player, kind, key) => Number(player.getAttribute(stateKey(kind, key))) || 0;

  function writeState(player, varbit, value, kind, key) {
    player.setAttribute(stateKey(kind, key), value | 0);
    player.getPacketSender().sendVarbit(varbit, value | 0);
  }

  const man = (player, key) => readState(player, "man", key);
  const setMan = (player, key, value) => writeState(player, MEN.get(key).varbit, value, "man", key);
  const eggValue = (player, egg) => readState(player, "egg", egg.key);
  const setEgg = (player, egg, value) => writeState(player, egg.varbit, value, "egg", egg.key);
  /**
   * A hand-over saves its state in the tick it takes the item and shows it when the screen blinks back,
   * so a logout or a death inside the blink loses neither (the login sends what is saved).
   */
  const recordMan = (player, key, value) => player.setAttribute(stateKey("man", key), value | 0);
  const recordEgg = (player, egg, value) => player.setAttribute(stateKey("egg", egg.key), value | 0);
  const nailsTaken = (player) => readState(player, "misc", "nails") > 0;
  const setNailsTaken = (player) => writeState(player, VARBIT_NAILS, 1, "misc", "nails");

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const full = (player) => player.getInventory().getFreeSlots() < 1;
  const take = (player, itemId, amount = 1) => {
    if (held(player, itemId, amount)) player.getInventory().deleteNumber(itemId, amount);
  };
  const during = (player) => quest.isStarted(player) && !quest.isComplete(player);

  function ownsAnywhere(player, itemId) {
    if (held(player, itemId)) return true;
    if (player.getEquipment?.().getItems?.().some((item) => item?.getId?.() === itemId)) return true;
    return (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(itemId) ?? 0) > 0);
  }

  function eggOnWall(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_EGG_FELL) return true;
    return stage >= STAGE_FINALE && !hasBit(player, BIT_PET_EGG_TAKEN);
  }

  function sendEggOnWall(player) {
    player.getPacketSender().sendVarbit(VARBIT_EGG_VISIBLE, eggOnWall(player) ? 1 : 0);
  }

  function setStage(player, stage) {
    if (quest.getStage(player) === stage) return;
    quest.setStage(player, stage);
    sendEggOnWall(player);
    ensureTools(player);
  }

  const hasAnyTea = (player) =>
    [DAMIANA_TEA_BOWL_ITEM_ID, DAMIANA_TEA_CUP_ITEM_ID, CUP_OF_TEA_ITEM_ID].some((id) => held(player, id));
  const nailCount = (player) => NAIL_ITEM_IDS.reduce((sum, id) => sum + player.getInventory().getAmount(id), 0);
  const hasAllCartItems = (player) => held(player, PLANK_ITEM_ID, CART_PLANKS) && nailCount(player) >= CART_NAILS
    && Hammers.holdsHammer(api.core, player) && Saws.holdsSaw(api.core, player);

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function requirementsMissing(player) {
    const missing = [];
    if (!questComplete(player, "children_of_the_sun")) {
      missing.push("You must have completed Children of the Sun to start this quest.");
    }
    const skills = player.getSkillManager();
    for (const [skill, name, level] of [[Skill.CONSTRUCTION, "Construction", 38], [Skill.COOKING, "Cooking", 36], [Skill.SMITHING, "Smithing", 35]]) {
      if (skills.getMaxLevel(skill) < level) missing.push(`You need a ${name} level of at least ${level} to start this quest.`);
    }
    return missing;
  }

  // ==========================================================================
  // Presentation
  // ==========================================================================

  const spam = (player, text) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  const sound = (player, id, delay = 0) => Sounds.sendSound(player, new Sound(id, 1, delay, 0));
  const animate = (mobile, id) => mobile.performAnimation(new Animation(id));
  const showBox = (player, entry) => player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(entry));
  const mesbox = (player, text) => showBox(player, new StatementDialogue(0, text));
  const itemBox = (player, itemId, text) => showBox(player, new ItemStatementDialogue(0, itemId, text));
  const later = (player, ticks, callback) => scenes.later(player, ticks, callback);

  function play(player, npcId, variant, select, page = PAGE) {
    return startTranscript(api, player, npcId, page, variant, select);
  }

  // ==========================================================================
  // Transcript routing
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    if (npcId === ALAN_NPC_ID) return quest.getStage(player) < STAGE_EGG_FELL ? V_START : null;
    if (npcId === KING_NPC_ID) return selectKingVariant(player);
    if (npcId === BLACKSMITH_NPC_ID) return selectBlacksmithVariant(player);
    const key = MAN_BY_NPC.get(npcId);
    if (!key) return null;
    if (quest.isComplete(player)) {
      return { [MAN_ACATZIN]: V_ACATZIN_POST, [MAN_NEZKETI]: V_NEZKETI_POST, [MAN_KAUAYOTL]: V_KAUAYOTL_POST }[key];
    }
    if (man(player, key) >= DEPARTED || quest.getStage(player) >= STAGE_GATHERED) return selectGatherVariant(player, key);
    if (quest.getStage(player) < STAGE_MEN) return null;
    if (key === MAN_ACATZIN) return selectAcatzinVariant(player);
    if (key === MAN_NEZKETI) return selectNezketiVariant(player);
    return selectKauayotlVariant(player);
  }

  function selectKingVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return V_KING_POST;
    if (stage >= STAGE_GATHERED) return V_KING_MEN;
    if (stage >= STAGE_MEN) return V_KING_AGAIN;
    if (stage >= STAGE_INSPECTED) return hasBit(player, BIT_CITIZEN_MET) ? V_KING_CITIZEN : V_KING_DIRECT;
    return null;
  }

  function selectBlacksmithVariant(player) {
    const state = man(player, MAN_ACATZIN);
    if (!during(player) || state < AGREED || state >= DEPARTED) return null;
    if (state === AGREED) return V_BS_INTRO;
    if (state === TASKED) return V_BS_AGAIN;
    // With the axe in hand the blacksmith is back to his everyday words.
    return held(player, DAMAGED_AXE_ITEM_ID) || held(player, FIXED_AXE_ITEM_ID) ? null : V_BS_AFTER;
  }

  function selectAcatzinVariant(player) {
    if (man(player, MAN_ACATZIN) === 0) return V_ACATZIN_INTRO;
    if (man(player, MAN_ACATZIN) === ASKED) return V_ACATZIN_REFUSED;
    if (held(player, FIXED_AXE_ITEM_ID) || held(player, DAMAGED_AXE_ITEM_ID)) return V_ACATZIN_AXE;
    return V_ACATZIN_AGAIN;
  }

  function selectNezketiVariant(player) {
    if (man(player, MAN_NEZKETI) === 0) return V_NEZKETI_INTRO;
    if (man(player, MAN_NEZKETI) === ASKED) return V_NEZKETI_REFUSED;
    return hasAnyTea(player) ? V_NEZKETI_TEA : V_NEZKETI_AGAIN;
  }

  function selectKauayotlVariant(player) {
    if (man(player, MAN_KAUAYOTL) === 0) return V_KAUAYOTL_INTRO;
    if (man(player, MAN_KAUAYOTL) === ASKED) return V_KAUAYOTL_REFUSED;
    if (man(player, MAN_KAUAYOTL) >= TASKED) return V_KAUAYOTL_AFTER;
    return V_KAUAYOTL_AGAIN;
  }

  /** The temple conversations: the plan, the hand-ins and the broken eggs. */
  function selectGatherVariant(player, key) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_FIXING) return V_FIX;
    if (stage >= STAGE_JUDGED) return V_JUDGE;
    if (stage >= STAGE_GIVEN) return V_ALL_EGGS;
    if (stage < STAGE_PLAN) return stage >= STAGE_GATHERED ? V_TEMPLE_PLAN : null;
    const egg = EGGS.find((entry) => entry.giveNpc === key);
    if (eggValue(player, egg) >= EGG_SET_UP) return egg.giveAgainVariant;
    if (held(player, egg.itemId)) return egg.giveVariant;
    return V_REMIND[key];
  }

  /** After the judging, and from the finished jigsaw on, the transcript is picked up part-way. */
  function talkToMan(event) {
    const { player, npcId } = event;
    if (!MAN_BY_NPC.has(npcId)) return false;
    const stage = quest.getStage(player);
    if (stage === STAGE_JUDGED) {
      play(player, npcId, V_JUDGE, (steps) => steps.slice(steps.findIndex((step) => step.player === AFTER_JUDGING_LINE)));
    } else if (stage === STAGE_FIXED) {
      startFinale(player);
    } else {
      return false;
    }
    event.handled = true;
    return true;
  }

  function answerCondition({ player, stepId, text }) {
    if (text === DURING_QUEST_CONDITION) return during(player);
    if (!stepId) return null;
    if (PROFANITY_ON_IDS.has(stepId)) return false;
    if (PROFANITY_OFF_IDS.has(stepId)) return true;
    const level = (skill) => player.getSkillManager().getMaxLevel(skill);
    const answers = {
      [EGG_INTERACT_CONDITION_ID]: () => true,
      // Jatziri, "If (not) during Scrambled!".
      CWFSsV: () => during(player),
      KJGL5i: () => !during(player),
      // Repairing the whetstone.
      jd3uiy: () => level(Skill.SMITHING) < 35,
      sX4CDu: () => level(Skill.SMITHING) >= 35,
      iqpELc: () => !Hammers.holdsHammer(api.core, player),
      "81aaOL": () => Hammers.holdsHammer(api.core, player),
      // The axe.
      wJL8nr: () => full(player),
      bq8dgW: () => !full(player),
      DRj_is: () => held(player, DAMAGED_AXE_ITEM_ID),
      j7DTpN: () => held(player, FIXED_AXE_ITEM_ID),
      // The tea cup, and what is used on what.
      m0_j_t: () => full(player),
      "0GmlhG": () => held(player, EMPTY_CUP_ITEM_ID),
      nFi8iD: () => !held(player, EMPTY_CUP_ITEM_ID),
      WjYKqn: () => full(player),
      "1cNTsz": () => teaAction.get(player) === "leaves-on-cup",
      "oZjb1-": () => teaAction.get(player) === "leaves-on-bowl",
      jHtr8H: () => false,
      _4z3lk: () => teaAction.get(player) === "leaves-on-hot",
      SINu3i: () => false,
      aLq4lu: () => held(player, DAMIANA_TEA_BOWL_ITEM_ID),
      "2Lt2Ms": () => held(player, CUP_OF_TEA_ITEM_ID),
      Xng0jB: () => held(player, DAMIANA_TEA_CUP_ITEM_ID),
      // The cart.
      SAFyQ6: () => level(Skill.CONSTRUCTION) < 38,
      YBtv6Z: () => level(Skill.CONSTRUCTION) >= 38,
      L_ogIR: () => !hasAllCartItems(player),
      "5uVvuD": () => hasAllCartItems(player),
      // The egg on the wall.
      GEzqaa: () => full(player),
      VvfXls: () => !full(player),
    };
    return Object.hasOwn(answers, stepId) ? answers[stepId]() : null;
  }

  function handleChoice({ player, npcId, option }) {
    const stage = quest.getStage(player);
    if (npcId === ALAN_NPC_ID) {
      if (option === "Yes." && stage === STAGE_NOT_STARTED) startQuest(player);
      else if (option === "Of course!" && stage === STAGE_STARTED) setStage(player, STAGE_CONFIRMED);
      return;
    }
    const key = MAN_BY_NPC.get(npcId);
    if (!key || man(player, key) >= AGREED || stage < STAGE_MEN) return;
    if (
      (key === MAN_ACATZIN && option === "I can talk to the blacksmith.") ||
      (key === MAN_NEZKETI && option === "I can get you some tea.") ||
      (key === MAN_KAUAYOTL && option === "I see. Well, maybe I can help out with that?")
    ) {
      setMan(player, key, AGREED);
    }
  }

  function startQuest(player) {
    const missing = requirementsMissing(player);
    if (missing.length) {
      for (const message of missing) player.sendMessage(message);
      return;
    }
    player.setAttribute(VERSION_ATTRIBUTE, VERSION);
    setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, "Scrambled!"));
  }

  /** The line a man says as he asks for help, before the player answers. */
  const ASKING_LINES = [
    [MAN_NEZKETI, "I'm going to need some tea."],
    [MAN_KAUAYOTL, "so I need to get that sorted."],
    [MAN_ACATZIN, "As soon as I get my axe back."],
  ];

  /** Stage moves and scene beats carried by exact transcript lines. */
  function handleDialogueLine(event) {
    const { player, npcId, step } = event;
    const speaker = step?.speaker;
    if (speaker === JUDGING_CROWD) {
      // Said overhead by the cutscene itself.
      event.skip = true;
      return;
    }
    const line = String(event.text);
    // The egg's silences carry its own chathead, not that of whoever opened the talk.
    if (speaker === "Egg" && npcId === ALAN_NPC_ID) event.speakerId = EGG_NPC_ID;
    // Alan's names for the egg are his own and never change.
    if (speaker !== "Alan") event.text = names.fill(player, line);

    const scene = scenes.kind(player);
    if (scene) handleSceneLine(event, scene, line);
    const stage = quest.getStage(player);

    if (stage === STAGE_INSPECTED && line.startsWith("King? Okay, I'll try and find her.")) {
      setBit(player, BIT_CITIZEN_MET);
      setStage(player, STAGE_KING_POINTED);
    } else if (npcId === KING_NPC_ID && stage >= STAGE_INSPECTED && stage < STAGE_KING_BRIEFED && line.includes("They'll be up to the task")) {
      setStage(player, STAGE_KING_POINTED);
      setStage(player, STAGE_KING_BRIEFED);
    } else if (npcId === KING_NPC_ID && stage === STAGE_KING_BRIEFED && line.includes("Nezketi should be in the temple just south of here")) {
      setStage(player, STAGE_MEN);
    } else if (stage === STAGE_EGG_FELL && line.startsWith("This isn't good. I'd better head into town")) {
      setStage(player, STAGE_INSPECTED);
    } else if (stage === STAGE_MEN && ASKING_LINES.some(([key, words]) => npcId === MEN.get(key).npcId && line.includes(words))) {
      const key = MAN_BY_NPC.get(npcId);
      if (man(player, key) === 0) setMan(player, key, ASKED);
    } else if (npcId === BLACKSMITH_NPC_ID && line.includes("I guess I can try and fix the whetstone")) {
      if (man(player, MAN_ACATZIN) === AGREED) setMan(player, MAN_ACATZIN, TASKED);
    } else if (stage === STAGE_GATHERED && MAN_BY_NPC.has(npcId) && line.includes("I'll be back once I have some eggs")) {
      setStage(player, STAGE_PLAN);
      for (const egg of EGGS) if (eggValue(player, egg) === 0) setEgg(player, egg, EGG_TO_FIND);
    } else if (stage === STAGE_GIVEN && line.startsWith("That's the last one.")) {
      // Whoever took the last egg says it.
      const key = MAN_BY_NPC.get(npcId);
      if (key) {
        event.speakerId = npcId;
        event.speakerName = MEN.get(key).name;
      }
      event.after = () => startJudging(player);
    } else if (stage === STAGE_JUDGED && line.startsWith("No, it's necessary")) {
      event.after = () => {
        setStage(player, STAGE_FIXING);
        later(player, 1, () => {
          if (quest.getStage(player) === STAGE_FIXING) openJigsaw(player);
        });
      };
    }
  }

  const JUDGING_SHOT_LINES = [
    ["First up, the chicken egg.", 0],
    ["Well, what about the dragon egg?", 1],
    ["The jaguar egg then?", 2],
    ["Kuani! Good work everyone.", undefined],
  ];

  function handleSceneLine(event, scene, line) {
    const { player } = event;
    if (scene === "intro" && line.startsWith("Right, time for me to get going.")) {
      event.pauseTicks = 8;
      event.after = () => scenes.alanLeaves(player);
    } else if (scene === "intro" && (line === "Bollocks." || line === "********.")) {
      event.after = () => scenes.introEnds(player, () => eggFell(player));
    } else if (scene === "judging") {
      const shot = JUDGING_SHOT_LINES.find(([words]) => line.startsWith(words));
      if (shot) event.before = () => scenes.judgingShot(player, shot[1]);
    } else if (scene === "finale" && line.startsWith("Wonderful! I'm so glad to hear it.")) {
      event.pauseTicks = 8;
      event.after = () => scenes.alanPoses(player);
    } else if (scene === "finale" && (line === "Bollocks." || line === "********.")) {
      event.after = () => endFinale(player);
    }
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (!stepId) return;
    if (event.kind === "message" || MESSAGE_STEPS.has(stepId) || EGG_BY_SETUP_STEP.has(stepId)) {
      handleMessage(event);
      return;
    }
    switch (stepId) {
      case INTRO_SCENE_STEP:
        if (quest.getStage(player) === STAGE_CONFIRMED) {
          event.wait = (resume) => scenes.intro(player, resume, () => introShut(player));
        } else {
          event.handled = true;
        }
        return;
      case EGG_FALLS_STEP:
        if (scenes.kind(player) === "intro") event.wait = (resume) => scenes.eggFalls(player, resume);
        else event.handled = true;
        return;
      case ALL_EGGS_FALL_STEP:
        event.wait = (resume) => scenes.eggsFall(player, resume, () => eggsBroke(player));
        return;
      case FIX_ATTEMPT_STEP:
        // The jigsaw is the attempt; the rest of this talk plays once it is solved.
        event.handled = true;
        event.end = true;
        if (quest.getStage(player) === STAGE_FIXING) later(player, 1, () => openJigsaw(player));
        return;
      case ALAN_RETURNS_STEP:
        event.wait = (resume) => scenes.alanReturns(player, resume);
        return;
      case ALAN_DIES_STEP:
        event.wait = (resume) => scenes.alanFalls(player, resume);
        return;
      case AXE_ICON_STEP:
      case ACATZIN_LEAVES_STEP:
        event.handled = true;
        return;
      case EGG_NO_ROOM_STEP:
        event.handled = true;
        player.sendMessage("You don't have enough room to take the egg.");
        return;
      default:
    }
  }

  // ==========================================================================
  // Boxes and hand-overs
  // ==========================================================================

  const MESSAGE_STEPS = new Set([
    EGG_BROKEN_STEP, AXE_GIVEN_STEP, AXE_HANDED_STEP, TEA_HANDED_STEP, CART_FIXED_STEP, KAUAYOTL_DEPARTED_STEP,
    WHETSTONE_FIXED_STEP, EGG_TAKEN_STEP, ...CUP_GIVEN_STEPS,
  ]);

  /** A transcript message live shows as a box, with what happens behind it. */
  function handleMessage(event) {
    const { player, stepId } = event;
    const asBox = (box) => {
      event.handled = true;
      event.box = box;
    };
    const egg = EGG_BY_SETUP_STEP.get(stepId);
    if (egg) {
      if (!held(player, egg.itemId) || eggValue(player, egg) >= EGG_SET_UP) {
        event.handled = true;
        return;
      }
      take(player, egg.itemId);
      recordEgg(player, egg, EGG_SET_UP);
      asBox({ items: [egg.itemId], holdTicks: scenes.handOver(player, () => showEggSetUp(player, egg)) });
      // The box closes this talk, so the remark about the last egg opens its own a tick later.
      event.after = () => later(player, 1, () => {
        if (quest.getStage(player) === STAGE_GIVEN) play(player, MEN.get(egg.giveNpc).npcId, V_ALL_EGGS);
      });
      return;
    }
    if (CUP_GIVEN_STEPS.has(stepId)) {
      if (man(player, MAN_NEZKETI) < AGREED) setMan(player, MAN_NEZKETI, AGREED);
      if (!full(player) && !held(player, EMPTY_CUP_ITEM_ID)) player.getInventory().adds(EMPTY_CUP_ITEM_ID, 1);
      asBox({ items: [EMPTY_CUP_ITEM_ID] });
      return;
    }
    switch (stepId) {
      case EGG_BROKEN_STEP:
        asBox({ statement: true });
        return;
      case AXE_GIVEN_STEP:
        if (!held(player, DAMAGED_AXE_ITEM_ID)) player.getInventory().adds(DAMAGED_AXE_ITEM_ID, 1);
        asBox({ items: [DAMAGED_AXE_ITEM_ID] });
        return;
      case AXE_HANDED_STEP:
        take(player, FIXED_AXE_ITEM_ID);
        recordMan(player, MAN_ACATZIN, DEPARTED);
        asBox({ items: [FIXED_AXE_ITEM_ID], holdTicks: scenes.handOver(player, () => showDeparture(player, MAN_ACATZIN)) });
        return;
      case TEA_HANDED_STEP: {
        take(player, DAMIANA_TEA_CUP_ITEM_ID);
        recordMan(player, MAN_NEZKETI, DEPARTED);
        const nezketi = event.npc;
        later(player, 1, () => {
          if (nezketi) {
            animate(nezketi, DRINK_ANIMATION);
            nezketi.forceChat(TEA_OVERHEAD);
          }
          sound(player, POUR_SOUND);
        });
        asBox({ items: [DAMIANA_TEA_CUP_ITEM_ID], holdTicks: scenes.handOver(player, () => showDeparture(player, MAN_NEZKETI), 3) });
        return;
      }
      case KAUAYOTL_DEPARTED_STEP:
        recordMan(player, MAN_KAUAYOTL, DEPARTED);
        asBox({ statement: true, holdTicks: scenes.handOver(player, () => showDeparture(player, MAN_KAUAYOTL)) });
        return;
      case CART_FIXED_STEP:
        asBox({ statement: true, delayTicks: 8 });
        hammerCart(player);
        return;
      case WHETSTONE_FIXED_STEP:
        asBox({ statement: true, delayTicks: 3 });
        animate(player, BUILD_ANIMATION);
        sound(player, WHETSTONE_SOUND);
        later(player, 3, () => {
          if (man(player, MAN_ACATZIN) === TASKED) setMan(player, MAN_ACATZIN, WHETSTONE_REPAIRED);
        });
        return;
      case EGG_TAKEN_STEP:
        if (full(player)) return;
        player.getInventory().adds(PET_EGG_ITEM_ID, 1);
        setBit(player, BIT_PET_EGG_TAKEN);
        sendEggOnWall(player);
        asBox({ items: [PET_EGG_ITEM_ID] });
        return;
      default:
    }
  }

  function showDeparture(player, key) {
    player.getPacketSender().sendVarbit(MEN.get(key).varbit, man(player, key));
    reconcileProgress(player);
  }

  function showEggSetUp(player, egg) {
    player.getPacketSender().sendVarbit(egg.varbit, eggValue(player, egg));
    reconcileProgress(player);
  }

  /** The stage follows what the hand-overs have saved: the men all gone, then each egg set up. */
  function reconcileProgress(player) {
    const stage = quest.getStage(player);
    if (stage === STAGE_MEN && [...MEN.keys()].every((key) => man(player, key) >= DEPARTED)) {
      setStage(player, STAGE_GATHERED);
    }
    if (stage >= STAGE_PLAN && stage <= STAGE_FIRST_EGG) {
      const given = EGGS.filter((egg) => eggValue(player, egg) >= EGG_SET_UP).length;
      if (given === EGGS.length) setStage(player, STAGE_GIVEN);
      else if (given > 0) setStage(player, STAGE_FIRST_EGG);
    }
  }

  // ==========================================================================
  // Cutscene outcomes
  // ==========================================================================

  function eggFell(player) {
    if (quest.getStage(player) === STAGE_CONFIRMED) setStage(player, STAGE_EGG_FELL);
  }

  function introShut(player) {
    scenes.cancel(player);
    eggFell(player);
  }

  function startJudging(player) {
    if (quest.getStage(player) !== STAGE_GIVEN || scenes.kind(player)) return;
    scenes.judging(player, () => play(player, MEN.get(MAN_NEZKETI).npcId, V_JUDGE), () => {
      scenes.cancel(player);
      eggsBroke(player);
    });
  }

  function eggsBroke(player) {
    if (quest.getStage(player) !== STAGE_GIVEN) return;
    for (const egg of EGGS) setEgg(player, egg, EGG_BROKEN);
    setStage(player, STAGE_JUDGED);
  }

  function startFinale(player) {
    if (quest.getStage(player) !== STAGE_FIXED || scenes.kind(player)) return;
    const afterAttempt = (steps) => steps.slice(steps.findIndex((step) => step.id === FIX_ATTEMPT_STEP) + 1);
    scenes.finale(player, () => play(player, MEN.get(MAN_NEZKETI).npcId, V_FIX, afterAttempt), () => scenes.cancel(player));
  }

  /** Behind the black screen: the world is put back as it will be left. */
  function settleFinale(player) {
    setStage(player, STAGE_FINALE);
    for (const key of MEN.keys()) setMan(player, key, 0);
    for (const egg of EGGS) setEgg(player, egg, 0);
    sendEggOnWall(player);
  }

  function layBones(player) {
    const ground = api.getItemOnGroundManager();
    if (!ground.getGroundItem(player.getUsername(), ALANS_BONES_ITEM_ID, BONES_TILE)) {
      ground.registerLocation(player, new Item(ALANS_BONES_ITEM_ID, 1), BONES_TILE);
    }
  }

  function arriveAfterFinale(player) {
    player.sendMessage("<col=ef1020>Untradeable drop: Alan's bones</col>");
    layBones(player);
  }

  function endFinale(player) {
    if (quest.getStage(player) !== STAGE_FIXED) return;
    scenes.finaleEnds(player, () => settleFinale(player), () => arriveAfterFinale(player), () => quest.complete(player));
  }

  // ==========================================================================
  // World interactions
  // ==========================================================================

  /** A farmer or citizen points the player at King after the egg breaks. */
  function talkToCitizen(event) {
    const { player, npcId } = event;
    if (!CITIZEN_NPC_IDS.has(npcId) || quest.getStage(player) !== STAGE_INSPECTED) return false;
    event.handled = true;
    play(player, npcId, V_CITIZEN);
    return true;
  }

  function inspectEgg(event) {
    const { player, npcId } = event;
    if (npcId !== BROKEN_EGG_NPC_ID || !during(player)) return false;
    event.handled = true;
    if (quest.getStage(player) === STAGE_EGG_FELL) play(player, BROKEN_EGG_NPC_ID, V_EGG_INSPECT);
    else mesbox(player, EGG_BROKEN_LINE);
    return true;
  }

  function fixEgg(event) {
    const { player, npcId } = event;
    if (npcId !== FIX_EGG_NPC_ID) return false;
    const stage = quest.getStage(player);
    if (stage === STAGE_FIXING) openJigsaw(player);
    else if (stage === STAGE_FIXED) startFinale(player);
    else return false;
    event.handled = true;
    return true;
  }

  /** The egg on the wall: its own silence, until the quest is done and it can be taken along. */
  function talkToEgg(event) {
    const { player, npcId } = event;
    if (npcId !== EGG_NPC_ID) return false;
    event.handled = true;
    if (quest.isComplete(player) && !hasBit(player, BIT_PET_EGG_TAKEN)) play(player, EGG_NPC_ID, V_EGG_TAKE, undefined, EGG_PAGE);
    else showBox(player, new NpcDialogue(0, EGG_NPC_ID, "...", "Egg"));
    return true;
  }

  function interactWithPetEgg(event) {
    if (event.itemId !== PET_EGG_ITEM_ID) return false;
    play(event.player, EGG_NPC_ID, V_EGG_INTERACT, undefined, EGG_PAGE);
    return true;
  }

  /** A dropped egg does not lie on the floor: it waits on its wall again. */
  function dropPetEgg(event) {
    if (event.itemId !== PET_EGG_ITEM_ID) return;
    const { player } = event;
    event.handled = true;
    event.dropToGround = false;
    take(player, PET_EGG_ITEM_ID);
    forgetPetEgg(player);
  }

  function forgetPetEgg(player) {
    clearBit(player, BIT_PET_EGG_TAKEN);
    sendEggOnWall(player);
  }

  /** An egg that is nowhere any more is back on its wall. */
  function recoverPetEgg(player) {
    if (hasBit(player, BIT_PET_EGG_TAKEN) && !ownsAnywhere(player, PET_EGG_ITEM_ID)) forgetPetEgg(player);
  }

  function searchWorkbench(event) {
    const { player, objectId } = event;
    if (objectId !== WORKBENCH_OBJECT_ID) return false;
    event.handled = true;
    if (!during(player) || quest.getStage(player) < STAGE_MEN || nailsTaken(player)) {
      player.sendMessage("You find nothing of interest.");
      return true;
    }
    api.sendMultiChatboxPrompt(player, "There are some iron nails on the workbench.",
      "Take the nails.", () => takeNails(player), "Do nothing.", () => {});
    return true;
  }

  function takeNails(player) {
    if (nailsTaken(player)) return;
    if (full(player) && !held(player, IRON_NAILS_ITEM_ID)) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    setNailsTaken(player);
    player.getInventory().adds(IRON_NAILS_ITEM_ID, WORKBENCH_NAILS);
    sound(player, TAKE_SOUND);
    itemBox(player, IRON_NAILS_ITEM_ID, "You take some iron nails from the workbench.");
  }

  function repairWhetstone(event) {
    const { player, objectId } = event;
    if (!WHETSTONE_OBJECT_IDS.has(objectId) || man(player, MAN_ACATZIN) !== TASKED) return false;
    event.handled = true;
    play(player, BLACKSMITH_NPC_ID, V_WHETSTONE);
    return true;
  }

  function repairCart(event) {
    const { player } = event;
    if (man(player, MAN_KAUAYOTL) !== AGREED || working.has(player)) return false;
    event.handled = true;
    play(player, MEN.get(MAN_KAUAYOTL).npcId, V_CART);
    return true;
  }

  /**
   * The cart's nails, cheapest kind first. Not `takeNails`: a second function of that name replaced the
   * workbench's one, so "Take the nails." took nothing (#8253).
   */
  function spendNails(player, amount) {
    for (let left = amount; left > 0; left--) {
      const id = NAIL_ITEM_IDS.find((nail) => held(player, nail));
      if (id === undefined) return;
      player.getInventory().deleteNumber(id, 1);
    }
  }

  /** One nail a tick, the hammer ringing on every other one. */
  function hammerCart(player) {
    working.add(player);
    const hit = (tick) => {
      animate(player, BUILD_ANIMATION);
      if (tick % 2 === 0) sound(player, CART_SOUND);
    };
    const useNail = () => spam(player, "You use a nail.");
    if (!hasAllCartItems(player)) {
      working.delete(player);
      return;
    }
    // The planks and nails go and the repair is saved now, so a logout or death mid-hammer can neither keep
    // them nor lose the repair; the cart itself mends, and the nails are counted off, as the hammering goes.
    take(player, PLANK_ITEM_ID, CART_PLANKS);
    spendNails(player, CART_NAILS);
    recordMan(player, MAN_KAUAYOTL, TASKED);
    later(player, 1, () => hit(0));
    for (let tick = 1; tick <= CART_NAILS; tick++) {
      later(player, tick + 1, () => {
        useNail();
        if (tick < CART_NAILS) hit(tick);
      });
    }
    later(player, CART_NAILS + 2, () => {
      working.delete(player);
      player.getPacketSender().sendVarbit(MEN.get(MAN_KAUAYOTL).varbit, man(player, MAN_KAUAYOTL));
    });
  }

  /** The damaged axe goes to the repaired whetstone. */
  function repairAxe(event) {
    const { player, objectId, object } = event;
    if (!WHETSTONE_OBJECT_IDS.has(objectId) || man(player, MAN_ACATZIN) < WHETSTONE_REPAIRED) return false;
    if (!held(player, DAMAGED_AXE_ITEM_ID)) return false;
    event.handled = true;
    api.sendMultiChatboxPrompt(player, "Repair the axe?", "Yes.", () => grindAxe(player, object), "No.", () => {});
    return true;
  }

  function grindAxe(player, object) {
    if (!held(player, DAMAGED_AXE_ITEM_ID)) return;
    const spin = (id) => object && player.getPacketSender().sendObjectAnimation(object, new Animation(id));
    animate(player, AXE_ANIMATION);
    sound(player, AXE_SOUND);
    spin(WHETSTONE_SPARKS_ANIMATION);
    later(player, 1, () => {
      spin(WHETSTONE_SPIN_ANIMATION);
      if (!held(player, DAMAGED_AXE_ITEM_ID)) return;
      player.getInventory().deleteNumber(DAMAGED_AXE_ITEM_ID, 1);
      player.getInventory().adds(FIXED_AXE_ITEM_ID, 1);
      itemBox(player, FIXED_AXE_ITEM_ID, "You use the whetstone to repair the axe.");
    });
  }

  function useAxeOnWhetstone(event) {
    if (event.itemId !== DAMAGED_AXE_ITEM_ID) return;
    repairAxe(event);
  }

  /** The damaged axe is only "Inspect"; this is the repaired one, which cannot be worn. */
  function refuseToWieldAxe(event) {
    if (event.itemId !== FIXED_AXE_ITEM_ID) return false;
    itemBox(event.player, FIXED_AXE_ITEM_ID, "This axe feels a little much for unfamiliar hands to wield it.");
    return true;
  }

  function pickDamiana(event) {
    const { player, objectId } = event;
    if (objectId !== DAMIANA_OBJECT_ID) return false;
    event.handled = true;
    if (working.has(player)) return true;
    if (full(player)) {
      player.sendMessage("You don't have enough inventory space.");
      return true;
    }
    working.add(player);
    animate(player, PICK_ANIMATION);
    later(player, 1, () => sound(player, PICK_SOUND, 15));
    later(player, 2, () => {
      working.delete(player);
      if (full(player)) return;
      player.getInventory().adds(DAMIANA_LEAVES_ITEM_ID, 1);
      itemBox(player, DAMIANA_LEAVES_ITEM_ID, "You pick some leaves from the shrub.");
    });
    return true;
  }

  /** Damiana tea: leaves into water, boil, pour into the cup. */
  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const ids = new Set([usedItemId, usedWithItemId]);
    if (ids.has(DAMIANA_LEAVES_ITEM_ID)) {
      const other = usedItemId === DAMIANA_LEAVES_ITEM_ID ? usedWithItemId : usedItemId;
      if (other === BOWL_OF_WATER_ITEM_ID) {
        event.handled = true;
        take(player, DAMIANA_LEAVES_ITEM_ID);
        take(player, BOWL_OF_WATER_ITEM_ID);
        player.getInventory().adds(DAMIANA_WATER_ITEM_ID, 1);
        sound(player, LEAVES_SOUND);
        spam(player, "You place the damiana leaves into the bowl of water.");
        return;
      }
      const action = { [EMPTY_CUP_ITEM_ID]: "leaves-on-cup", [BOWL_ITEM_ID]: "leaves-on-bowl", [BOWL_OF_HOT_WATER_ITEM_ID]: "leaves-on-hot" }[other];
      if (!action) return;
      event.handled = true;
      teaAction.set(player, action);
      play(player, MEN.get(MAN_NEZKETI).npcId, V_NEZKETI_MAKING_TEA);
      teaAction.delete(player);
      return;
    }
    if (ids.has(DAMIANA_TEA_BOWL_ITEM_ID) && ids.has(EMPTY_CUP_ITEM_ID)) {
      event.handled = true;
      take(player, DAMIANA_TEA_BOWL_ITEM_ID);
      take(player, EMPTY_CUP_ITEM_ID);
      player.getInventory().adds(DAMIANA_TEA_CUP_ITEM_ID, 1);
      player.getInventory().adds(BOWL_ITEM_ID, 1);
      sound(player, POUR_SOUND);
    }
  }

  function boilDamianaWater(event) {
    const { player } = event;
    if (!held(player, DAMIANA_WATER_ITEM_ID)) return false;
    event.handled = true;
    take(player, DAMIANA_WATER_ITEM_ID);
    player.getInventory().adds(DAMIANA_TEA_BOWL_ITEM_ID, 1);
    animate(player, BOIL_ANIMATION);
    sound(player, BOIL_SOUND);
    spam(player, "You boil the water and make damiana tea.");
    player.getSkillManager().addExperiences(Skill.COOKING, TEA_COOKING_XP);
    return true;
  }

  // ==========================================================================
  // Guardians
  // ==========================================================================

  /** Search a pile: the first search wakes its guardian, one after the kill takes the egg. */
  function searchEggPile(event) {
    const { player, objectId } = event;
    const egg = EGG_BY_LOC.get(objectId);
    const stage = quest.getStage(player);
    if (!egg || stage < STAGE_PLAN || stage >= STAGE_JUDGED) return false;
    event.handled = true;
    const value = eggValue(player, egg);
    if (value === EGG_UNGUARDED) {
      takeEgg(player, egg);
    } else if (player.getCombat?.().getAttacker?.()) {
      player.sendMessage("You can't do that while you're under attack!");
    } else if (value === EGG_TO_FIND) {
      wakeGuardian(player, egg);
    }
    return true;
  }

  function takeEgg(player, egg) {
    if (working.has(player)) return;
    if (ownsAnywhere(player, egg.itemId)) {
      player.sendMessage("You find nothing of interest.");
      return;
    }
    working.add(player);
    animate(player, TAKE_ANIMATION);
    later(player, 1, () => {
      working.delete(player);
      if (full(player)) {
        mesbox(player, egg.noRoom);
        return;
      }
      player.getInventory().adds(egg.itemId, 1);
      sound(player, TAKE_SOUND);
      itemBox(player, egg.itemId, egg.taken);
    });
  }

  function wakeGuardian(player, egg) {
    dismissGuardian(player);
    const { x, y } = egg.guardianTile;
    const npc = api.spawnNpc({ id: egg.guardianId, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    guardians.set(player, { npc, egg });
    setEgg(player, egg, EGG_GUARDED);
    player.sendMessage(egg.warning);
    player.getPacketSender().clearHintArrow().sendEntityHint(npc);
    npc.getCombat().attack(player);
    watchGuardian(player, npc);
  }

  /** A guardian left behind goes back to its eggs. */
  function watchGuardian(player, npc) {
    later(player, GUARDIAN_CHECK_TICKS, () => {
      if (guardians.get(player)?.npc !== npc) return;
      const here = player.getLocation();
      const there = npc.getLocation();
      const away = here.getZ() !== there.getZ()
        || Math.max(Math.abs(here.getX() - there.getX()), Math.abs(here.getY() - there.getY())) > GUARDIAN_LEASH;
      if (away) dismissGuardian(player);
      else watchGuardian(player, npc);
    });
  }

  function dismissGuardian(player) {
    const out = guardians.get(player);
    if (!out) return;
    guardians.delete(player);
    api.removeNpc(out.npc);
    player.getPacketSender().clearHintArrow();
    if (eggValue(player, out.egg) === EGG_GUARDED) setEgg(player, out.egg, EGG_TO_FIND);
  }

  function handleNpcDeath(event) {
    const { npcId, killer, npc } = event;
    const egg = EGG_BY_GUARDIAN.get(npcId);
    if (!egg || !killer?.setAttribute) return;
    if (guardians.get(killer)?.npc === npc) guardians.delete(killer);
    killer.getPacketSender().clearHintArrow();
    if (eggValue(killer, egg) === EGG_GUARDED) setEgg(killer, egg, EGG_UNGUARDED);
  }

  // ==========================================================================
  // Jigsaw
  // ==========================================================================

  const jigsawMask = (player) => Number(player.getAttribute(JIGSAW_ATTRIBUTE)) || 0;
  const jigsawComplete = (player) => jigsawMask(player) === (1 << JIGSAW_PIECE_COUNT) - 1;

  function openJigsaw(player) {
    const sender = player.getPacketSender();
    if (sender.isSubInterfaceOpen?.(JIGSAW_GROUP)) return;
    sender.sendConfig(JIGSAW_VARP, JIGSAW_DBROW);
    sender.sendSubInterface((161 << 16) | 16, JIGSAW_GROUP, 0);
    sender.sendInterfaceFlagsRange(JIGSAW_PIECES_UID, 0, JIGSAW_PIECE_COUNT - 1, JIGSAW_SCRIPT_TRIGGER);
    sender.sendConfig(JIGSAW_PROGRESS_VARP, jigsawMask(player));
    // Re-lock pieces already solved before a logout/reopen.
    for (let piece = 0; piece < JIGSAW_PIECE_COUNT; piece++) {
      if ((jigsawMask(player) & (1 << piece)) !== 0) sendJigsawLock(sender, piece);
    }
    if (jigsawComplete(player)) finishJigsaw(player);
  }

  function sendJigsawLock(sender, piece) {
    const [x, y] = JIGSAW_POSITIONS[piece];
    sender.sendInterfaceScript(JIGSAW_LOCK_SCRIPT, [JIGSAW_DBROW, piece, x, y]);
  }

  /** `args` is the trigger's [piece, x, y, angle]: upright and close enough to its spot to snap. */
  function jigsawPieceInPlace(piece, args) {
    if (args.length < 4) return false;
    const [, x, y, angle] = args;
    const [targetX, targetY] = JIGSAW_POSITIONS[piece];
    return (angle & 2047) === 0
      && Math.abs(x - targetX) <= JIGSAW_SNAP_DISTANCE
      && Math.abs(y - targetY) <= JIGSAW_SNAP_DISTANCE;
  }

  function handleJigsawTrigger(event) {
    const { player } = event;
    if (!event.scriptTrigger || event.groupId !== JIGSAW_GROUP || event.childId !== JIGSAW_PIECES_CHILD) return;
    if (quest.getStage(player) !== STAGE_FIXING) return;
    const piece = Number(event.slot);
    if (!Number.isInteger(piece) || piece < 0 || piece >= JIGSAW_PIECE_COUNT) return;
    event.handled = true;
    const mask = jigsawMask(player);
    if ((mask & (1 << piece)) !== 0) return;
    if (!jigsawPieceInPlace(piece, triggerInts(event.argsData))) return;
    const next = mask | (1 << piece);
    player.setAttribute(JIGSAW_ATTRIBUTE, next);
    const sender = player.getPacketSender();
    sender.sendConfig(JIGSAW_PROGRESS_VARP, next);
    sendJigsawLock(sender, piece);
    if (next === (1 << JIGSAW_PIECE_COUNT) - 1) finishJigsaw(player);
  }

  function finishJigsaw(player) {
    player.getPacketSender().closeInterface(JIGSAW_GROUP);
    setStage(player, STAGE_FIXED);
    sound(player, JIGSAW_DONE_SOUND);
    startFinale(player);
  }

  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  /**
   * Version 1 used stages 0..8 for the same route (1 started, 2 inspected, ... 8 complete).
   * Version 2 uses the captured 0..30 scale. Saves without the version marker are v1.
   */
  function migrate(player) {
    if ((Number(player.getAttribute(VERSION_ATTRIBUTE)) || 0) >= VERSION) return;
    const mapped = OLD_STAGE_MAP.get(quest.getStage(player));
    if (mapped !== undefined) quest.setStage(player, mapped);
    player.setAttribute(VERSION_ATTRIBUTE, VERSION);
  }

  function sendStateVarbits(player) {
    const sender = player.getPacketSender();
    for (const [key, config] of MEN) sender.sendVarbit(config.varbit, man(player, key));
    for (const egg of EGGS) sender.sendVarbit(egg.varbit, eggValue(player, egg));
    sender.sendVarbit(VARBIT_NAILS, nailsTaken(player) ? 1 : 0);
    sendEggOnWall(player);
  }

  function handleLogin({ player }) {
    migrate(player);
    // A relog during the egg-fall cutscene resumes just after it: the egg has fallen.
    if (quest.getStage(player) === STAGE_CONFIRMED) quest.setStage(player, STAGE_EGG_FELL);
    // No guardian outlives a logout.
    for (const egg of EGGS) if (eggValue(player, egg) === EGG_GUARDED) setEgg(player, egg, EGG_TO_FIND);
    recoverPetEgg(player);
    sendStateVarbits(player);
    reconcileProgress(player);
    player.getPacketSender().sendConfig(JIGSAW_PROGRESS_VARP, jigsawMask(player));
    if (quest.getStage(player) === STAGE_FIXING && jigsawComplete(player)) quest.setStage(player, STAGE_FIXED);
    // The ending had played out; only the scroll, and perhaps the bones, were missing.
    if (quest.getStage(player) === STAGE_FINALE) {
      layBones(player);
      quest.complete(player);
    }
    ensureTools(player);
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    scenes.cancel(player, true);
    working.delete(player);
    dismissGuardian(player);
  }

  function handleDeath({ player } = {}) {
    if (!player) return;
    scenes.cancel(player);
    working.delete(player);
    dismissGuardian(player);
    // The dropped blink's apply would have shown what was saved; show it now.
    sendStateVarbits(player);
    reconcileProgress(player);
  }

  function ensureTools(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_INSPECTED || stage >= STAGE_PLAN) return;
    const ground = api.getItemOnGroundManager();
    const lay = (itemId, tile) => {
      if (!ground.getGroundItem(player.getUsername(), itemId, tile)) ground.registerLocation(player, new Item(itemId, 1), tile);
    };
    if (!Hammers.holdsHammer(api.core, player)) lay(HAMMER_ITEM_ID, HAMMER_TILE);
    if (!Saws.holdsSaw(api.core, player)) lay(SAW_ITEM_ID, SAW_TILE);
    if (stage >= STAGE_MEN && !held(player, PLANK_ITEM_ID, CART_PLANKS)) lay(PLANK_ITEM_ID, PLANK_TILE);
  }

  function handleZoneEnter({ player }) {
    if (!player) return;
    recoverPetEgg(player);
    ensureTools(player);
  }

  function handleNpcAdded({ npc }) {
    const id = npc?.getId?.();
    if (EGG_SPAWN_IDS.has(id)) names.start(npc);
    else if (WANDERING_CAST_SPAWN_IDS.has(id)) npc.setFlag(api.core.NPC.HELD_WHEN_SPOKEN_TO_FLAG);
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function manLine(player, key, label) {
    return man(player, key) >= DEPARTED
      ? `<str>${label} has gone to the temple.</str>`
      : `${label} still needs my help.`;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Alan left me to look after his egg while he gathered food,</str>",
        "<str>but it fell from the wall and smashed. I rallied King's men,</str>",
        "<str>gathered replacement eggs and put Alan's egg back together.</str>",
        "<str>Alan finally found himself, then had a great fall of his own.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_FIXED) {
      return [
        "<str>I rallied King's men and rebuilt the broken egg.</str>",
        "",
        "I should speak to one of <col=800000>King's men</col> at the temple.",
      ];
    }
    if (stage >= STAGE_FIXING) {
      return [
        "<str>All of the replacement eggs broke, so the only option is to</str>",
        "<str>put Humphrey Dumphrey back together again.</str>",
        "",
        "I should fix the <col=800000>broken egg</col> at the temple.",
      ];
    }
    if (stage >= STAGE_JUDGED) {
      return [
        "<str>I gathered eggs from a large chicken, a red dragon and a jaguar,</str>",
        "<str>but every replacement broke too.</str>",
        "",
        "I should speak to one of <col=800000>King's men</col> at the temple.",
      ];
    }
    if (stage >= STAGE_GIVEN) {
      return [
        "<str>King's men have prepared all three replacement eggs.</str>",
        "",
        "I should speak to one of <col=800000>King's men</col> at the temple.",
      ];
    }
    if (stage >= STAGE_PLAN) {
      const eggLine = (key, line) => {
        const egg = EGGS.find((entry) => entry.key === key);
        return eggValue(player, egg) >= EGG_UNGUARDED ? `<str>${line}</str>` : line;
      };
      return [
        "<str>There is no way to put the broken egg back together, so King's</str>",
        "<str>men want to find a replacement egg to judge.</str>",
        "",
        eggLine("chicken", "A large chicken egg from the farm on the outskirts of <col=800000>Tal Teklan</col>."),
        eggLine("dragon", "A dragon egg from the <col=800000>Dragon Nest</col> to the south east."),
        eggLine("jaguar", "A jaguar egg from the camp site by the mine east of town."),
      ];
    }
    if (stage >= STAGE_GATHERED) {
      return [
        "<str>King's men have all agreed to help.</str>",
        "",
        "I should meet them at the temple of <col=800000>Tal Teok</col>.",
      ];
    }
    if (stage >= STAGE_MEN) {
      return [
        "King asked me to rally her men to help the broken egg:",
        "",
        manLine(player, MAN_ACATZIN, "Acatzin (in the inn)"),
        manLine(player, MAN_NEZKETI, "Nezketi (in the temple south of the inn)"),
        manLine(player, MAN_KAUAYOTL, "Kauayotl (at the eastern entrance)"),
      ];
    }
    if (stage >= STAGE_INSPECTED) {
      return [
        "<str>Alan left me to look after his egg while he gathered food,</str>",
        "<str>but it fell from the wall and smashed.</str>",
        "",
        "I should look for help in <col=800000>Tal Teklan</col>.",
      ];
    }
    if (stage >= STAGE_EGG_FELL) {
      return [
        "<str>Alan left me to look after his egg while he gathered food,</str>",
        "<str>but it fell from the wall and smashed.</str>",
        "",
        "I should inspect the <col=800000>broken egg</col>.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Alan</col> at the",
      "temple of <col=800000>Tal Teok</col>, north of Tal Teklan.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.CONSTRUCTION, 5000);
    player.getSkillManager().addExperiences(Skill.COOKING, 5000);
    player.getSkillManager().addExperiences(Skill.SMITHING, 5000);
  }

  api.persistAttribute(BITS_ATTRIBUTE, 0);
  api.persistAttribute(VERSION_ATTRIBUTE, 0);
  api.persistAttribute(JIGSAW_ATTRIBUTE, 0);
  for (const key of MEN.keys()) api.persistAttribute(stateKey("man", key), 0);
  for (const egg of EGGS) api.persistAttribute(stateKey("egg", egg.key), 0);
  api.persistAttribute(stateKey("misc", "nails"), 0);

  quest = registerQuest(api, {
    key: "scrambled",
    name: "Scrambled!",
    varpId: VARP_SCRAMBLED,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    completionJingleId: 154,
    xpRewards: [
      { skillId: Skill.CONSTRUCTION.getIndex(), amount: 5000, label: "Construction" },
      { skillId: Skill.COOKING.getIndex(), amount: 5000, label: "Cooking" },
      { skillId: Skill.SMITHING.getIndex(), amount: 5000, label: "Smithing" },
    ],
    scrollItemId: SCRAMBLED_EGG_SCROLL_ITEM_ID,
    rewardItemLabel: "Your very own egg",
    otherRewards: [],
    buildJournal,
    onReward: grantReward,
  });
  scenes = createScrambledScenes(api, { names });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc:added", handleNpcAdded);
  api.onInterfaceActionClick(handleJigsawTrigger);
  api.onNpcInteraction("Citizen", { "Talk-to": talkToCitizen });
  api.onNpcInteraction("Farmer", { "Talk-to": talkToCitizen });
  for (const { name } of MEN.values()) api.onNpcInteraction(name, { "Talk-to": talkToMan });
  api.onNpcInteraction("Humphrey Dumphrey", { Inspect: inspectEgg, Fix: fixEgg, "Talk-to": talkToEgg });
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnObject("Damiana water", "Oven", boilDamianaWater);
  api.onItemOnObject("Damiana water", "Stove", boilDamianaWater);
  api.onItemOnObject("Damiana water", "Range", boilDamianaWater);
  api.onItemOnObject("Damiana water", "Fire", boilDamianaWater);
  api.onItemOnObject(useAxeOnWhetstone);
  api.onObjectInteraction("Damiana", { Pick: pickDamiana });
  api.onObjectInteraction("Workbench", { Search: searchWorkbench });
  api.onObjectInteraction("Broken whetstone", { Repair: repairWhetstone });
  api.onObjectInteraction("Whetstone", { Use: repairAxe });
  api.onObjectInteraction("Cart", { Repair: repairCart });
  api.onObjectInteraction("Eggs", { Search: searchEggPile });
  api.onItemAction("Egg", { Interact: interactWithPetEgg });
  api.onItemDropPolicy(dropPetEgg);
  api.onItemAction("Acatzin's axe", { Wield: refuseToWieldAxe });
  api.onNpcDeath(handleNpcDeath);
  api.onZoneEnter(QUEST_ZONE, handleZoneEnter);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(handleDeath);
};
