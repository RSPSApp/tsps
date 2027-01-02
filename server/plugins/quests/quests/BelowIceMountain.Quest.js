/**
 * Below Ice Mountain. Captures 1636 and local 1001343 supply quest variables, interaction order,
 * montage timing and messages; docs/below-ice-mountain.md records the evidence.
 * The five saved story stages remain compatible with existing characters; the
 * cache receives OSRS's separate main, recruitment, reward and emote varbits.
 */
const { landing, staying, taken } = require("../../world/Landing");
const CameraShake = require("../../interface/CameraShake.plugin");
const { setCutsceneInterface } = require("../QuestScenes");
const { createSandwiches } = require("../belowicemountain/Sandwich.BelowIceMountain");

module.exports = function registerBelowIceMountainQuest(api) {
  const {
    Animation,
    CountdownTask,
    CreationMenu,
    DialogueChainBuilder,
    NpcDialogue,
    StatementDialogue,
    TaskManager,
    TemplatedInstanceArea,
    rotateChunkTile,
    ForceMovement,
    ForceMovementTask,
    GameObject,
    Graphic,
    HitDamage,
    HitMask,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    Skill,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, QUEST_POINTS_ATTRIBUTE, questStartMessage } = require("../QuestRuntime");

  const PAGE = "Below Ice Mountain";
  const ATLAS_PAGE = "Atlas";
  const SCENES = require("../data/below-ice-mountain-scenes.json");
  const CAPTURE_TEMPLATES = require("../data/below-ice-mountain-templates.json").rebuilds;
  const MAIN_VARBIT = 12063;
  const MARLEY_VARBIT = 12064;
  const CHECKAL_VARBIT = 12065;
  const BURNTOF_VARBIT = 12066;
  const REWARD_VARBIT = 12067;
  const FLEX_VARBIT = 12062;
  const WORKOUT_VARBIT = 12131;
  const RAMARNO_MOVED_VARBIT = 12068;
  const QUEST_POINTS_REQUIRED = 16;
  const MAIN_PROGRESS_ATTRIBUTE = "below-ice-mountain:progress";
  const CHECKAL_PROMPT_ATTRIBUTE = "below-ice-mountain:flex-requested";
  const REWARD_PENDING_ATTRIBUTE = "below-ice-mountain:reward-pending";
  const STORY_SCENE_ATTRIBUTE = "below-ice-mountain:scene";
  const TRAINING_ATTRIBUTE = "below-ice-mountain:training";
  // Templated instances sit at tile 8192 and beyond.
  const FIRST_INSTANCE_X = 8192;
  const FADE_TARGET_UID = (161 << 16) | 1;
  const FADE_GROUP = 174;
  const FADE_SCRIPT = 948;

  // NPCs.
  const WILLOW_NPC_ID = NpcIdentifiers.WILLOW; // 10655
  const MARLEY_NPC_ID = NpcIdentifiers.MARLEY; // 10656
  const CHECKAL_NPC_ID = NpcIdentifiers.CHECKAL; // 10657
  const ATLAS_NPC_ID = NpcIdentifiers.ATLAS; // 10658
  const BURNTOF_NPC_ID = NpcIdentifiers.BURNTOF; // 10659
  const BURNTOF_2_NPC_ID = NpcIdentifiers.BURNTOF_2; // 10660
  const RAMARNO_NPC_ID = NpcIdentifiers.RAMARNO_2; // 10684, named Ramarno chathead
  const RAMARNO_RESOLVED_NPC_ID = NpcIdentifiers.RAMARNO_3; // 10685, the world spawn's resolved click id
  const RAMARNO_WORLD_NPC_ID = 10702; // world spawn in npc-spawns.json at (2951,5779)
  const RAMARNO_WORLD_NPC_IDS = new Set([RAMARNO_WORLD_NPC_ID, RAMARNO_RESOLVED_NPC_ID]);
  const RAMARNO_NPC_IDS = new Set([RAMARNO_NPC_ID, ...RAMARNO_WORLD_NPC_IDS]);
  const ANCIENT_GUARDIAN_NPC_ID = NpcIdentifiers.ANCIENT_GUARDIAN; // 10654
  const COOK_NPC_ID = NpcIdentifiers.COOK_2; // 2895, Cook (Blue Moon Inn)
  const CHARLIE_NPC_ID = NpcIdentifiers.CHARLIE_THE_TRAMP; // 5209
  const DIALOGUE_NPC_IDS = new Set([
    WILLOW_NPC_ID,
    MARLEY_NPC_ID,
    CHECKAL_NPC_ID,
    ATLAS_NPC_ID,
    BURNTOF_NPC_ID,
    BURNTOF_2_NPC_ID,
    ...RAMARNO_NPC_IDS,
    COOK_NPC_ID,
    CHARLIE_NPC_ID,
  ]);

  // Items.
  const KNIFE_ITEM_ID = ItemIdentifiers.KNIFE; // 946 (all "Knife" variants share the name)
  const BREAD_ITEM_ID = ItemIdentifiers.BREAD; // 2309
  const COOKED_MEAT_ITEM_ID = ItemIdentifiers.COOKED_MEAT; // 2142
  const STEAK_SANDWICH_ITEM_ID = ItemIdentifiers.STEAK_SANDWICH; // 25631
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const COINS_PILE_OBJ_ID = 1003; // Unnamed coin-pile model on the bag's item box (capture 1636, 2228).
  const BEER_ITEM_ID = ItemIdentifiers.BEER; // 1917
  const ASGARNIAN_ALE_ITEM_ID = ItemIdentifiers.ASGARNIAN_ALE; // 1905
  const DWARVEN_STOUT_ITEM_ID = ItemIdentifiers.DWARVEN_STOUT; // 1913
  const WIZARDS_MIND_BOMB_ITEM_ID = ItemIdentifiers.WIZARDS_MIND_BOMB; // 1907
  const ALCOHOL_ITEM_IDS = [
    BEER_ITEM_ID,
    ASGARNIAN_ALE_ITEM_ID,
    DWARVEN_STOUT_ITEM_ID,
    WIZARDS_MIND_BOMB_ITEM_ID,
  ];

  // Objects (cache names in brackets; "Enter"/"Exit"/"Investigate"/"Mine" ops from the
  // object definitions; placements dumped with output/scripts/dump-loc.ts).
  const RUINS_ENTRANCE_BASE_OBJECT_ID = 41357; // bim_entrance: cache morph driven by the main varbit
  const RUINS_ENTRANCE_OBJECT_ID = ObjectIdentifiers.RUINS_ENTRANCE; // 41439 [bim_door]
  const RUINS_EXIT_OBJECT_ID = ObjectIdentifiers.RUINS_EXIT; // 41446 [bim_exit]
  const WILLOWS_BAG_OBJECT_ID = ObjectIdentifiers.WILLOWS_BAG; // 41448
  const STRUCTURAL_PILLAR_OBJECT_ID = ObjectIdentifiers.STRUCTURAL_PILLAR; // 41458 [bim_boss_rock]
  const BROKEN_PILLAR_OBJECT_ID = ObjectIdentifiers.BROKEN_PILLAR_3; // 41459 [bim_boss_rock_mined]

  // Flex emote: Emotes.plugin.js row { sequence: 8917, loop: 12064 } and cache seq
  // gameval 12064 "emote_flex_loop".
  const FLEX_ANIMATION_ID = 8917;
  const SCENE_PILLAR_OBJECT_ID = ObjectIdentifiers.STRUCTURAL_PILLAR_2; // 41460
  const PILLAR_OBJECT_IDS = new Set([STRUCTURAL_PILLAR_OBJECT_ID, BROKEN_PILLAR_OBJECT_ID, SCENE_PILLAR_OBJECT_ID]);
  const EXPLOSION_OBJECT_ID = 20246; // Capture-only invisible explosion loc; no cache identifier name.
  const ROCK_FALL_GRAPHIC_ID = 60;
  // Structural pillars (local 1001343, ticks 2793-2877).
  const PILLAR_SWING_MESSAGE = "You swing your pick at the pillar.";
  const PILLAR_MINING_XP = 10;
  const PILLAR_ROCKFALL_SOUND = 1384;
  const GUARDIAN_HIT_SOUND = 4971;
  const PILLAR_CAMERA_RESET_TICKS = 6;
  // The recording shakes each axis by 5-8 (12 axis shakes over four pillars).
  const PILLAR_SHAKE_MIN = 5, PILLAR_SHAKE_MAX = 8;
  // Ours: the Wiki says only that the pillars "damage" the Guardian and that the fourth defeats it.
  // The recording's first three dealt 12, 12 and 10, so a pillar deals 10-12 and the last one the rest.
  const PILLAR_DAMAGE_MIN = 10, PILLAR_DAMAGE_MAX = 12;
  // Ours: each tick after the swing the pillar comes down at even odds. The recording's four came
  // down 1, 2, 3 and 2 ticks after the swing, and one more swing went 3 ticks without it.
  const PILLAR_COLLAPSE_CHANCE = 0.5;

  // Sequences and sounds from capture 1636.
  const MARLEY_EAT_SEQ = 829;
  const MARLEY_EAT_SOUND = 2393;
  const BURNTOF_PLANT_SEQ = 7205;
  const CHECKAL_CLEAR_SEQ = 827;
  const TRAP_DISABLE_SEQ = 881;
  const TRIPWIRE_STEP_SEQ = 1236;
  const DISARM_SEQ = 827;
  const BAG_LOOK_SEQ = 857;
  const BAG_RUMMAGE_SEQ = 6840;
  const BAG_PICKUP_SEQ = 827;
  const FUSE_HISS_TICKS = 3;
  const SCENE_LINE_HOLD_TICKS = 2;
  // Crew order in the exterior scene's actor list.
  const CREW_CHECKAL = 0, CREW_BURNTOF = 1, CREW_WILLOW = 2, CREW_MARLEY = 3;

  // These inside-the-ruins lines show without "Click here to continue" for two ticks
  // (capture 1636, each box 2059-2103 is re-sent with it two ticks later). The player's
  // lines there do the same, but PlayerDialogue has no held form, so they show at once.
  const HELD_SCENE_LINES = [
    "You're impressed?", "Thrilled?", "Of course it's about the money", "We're not a team",
    "Yep, and you were", "But your usefulness", "I can't risk you",
  ];
  // Burntof's overhead asides speak as the named line opens (2067, 2077, 2086, 2101), not
  // as a pause of their own between boxes; the transcript lists them as separate lines.
  const BURNTOF_ASIDES = [
    ["You don't find it exciting?", "Yaaa*hic*aawn"],
    ["It's not about the money", "Hmm..."],
    ["We're not a team", "Theshe markings look familiar..."],
    ["I can't risk you", "I've sheen thish before..."],
  ];

  // Stage values.
  const STAGE_STARTED = 1;
  const STAGE_RECRUITED = 2;
  const STAGE_GUARDIAN = 3;
  const STAGE_GUARDIAN_DEAD = 4;
  const STAGE_COMPLETE = 5;

  // Member sub-states.
  const MEMBER_NONE = 0;
  const MEMBER_IN_PROGRESS = 5;
  const MARLEY_FED = 35;
  const MEMBER_RECRUITED = 40;

  // Persisted attributes.
  const CHECKAL_ATTRIBUTE = "quest.below_ice_mountain.checkal";
  const MARLEY_ATTRIBUTE = "quest.below_ice_mountain.marley";
  const BURNTOF_ATTRIBUTE = "quest.below_ice_mountain.burntof";
  const BURNTOF_ASKED_ATTRIBUTE = "quest.below_ice_mountain.burntof-asked";
  const ATLAS_SESSIONS_ATTRIBUTE = "quest.below_ice_mountain.atlas-sessions";
  const ATLAS_DECLINED_ATTRIBUTE = "quest.below_ice_mountain.atlas-declined";
  const FLEX_UNLOCKED_ATTRIBUTE = "quest.below_ice_mountain.flex-unlocked";
  const COOK_TALKED_ATTRIBUTE = "quest.below_ice_mountain.cook-talked";
  const SANDWICH_MADE_ATTRIBUTE = "quest.below_ice_mountain.sandwich-made";
  const MET_RAMARNO_ATTRIBUTE = "quest.below_ice_mountain.met-ramarno";
  const PILLARS_MINED_ATTRIBUTE = "quest.below_ice_mountain.pillars-mined";

  // Condition step ids on the "Below Ice Mountain" page.
  const CONDITION_STRENGTH_99 = "CdEohS";
  const CONDITION_STRENGTH_NOT_99 = "YEdgkU";
  const CONDITION_ATLAS_HAS_COINS = "-zuNtr";
  const CONDITION_ATLAS_NO_COINS = "Z_TXng";
  const CONDITION_ATLAS_POST_HAS_COINS = "tZJWhS";
  const CONDITION_ATLAS_POST_NO_COINS = "oZ-Dub";
  const CONDITION_NOT_LAST_RECRUIT = "p3MZVl";
  const CONDITION_LAST_RECRUIT = "RPjNZ9";
  const CONDITION_BURNTOF_NO_DRINK = "EX9T0U";
  const CONDITION_BURNTOF_HAS_DRINK = "L2PHG2";
  const CONDITION_BURNTOF_NO_DRINK_AGAIN = "CXxHKd";
  const CONDITION_BURNTOF_HAS_DRINK_AGAIN = "kZrigp";
  const CONDITION_BURNTOF_STOUT = "gHbQLF";
  const CONDITION_BURNTOF_ALE = "uzDIC-";
  const CONDITION_BURNTOF_BOMB = "OsDb1T";
  const CONDITION_BURNTOF_NOT_LAST = "h3U6R5";
  const CONDITION_BURNTOF_LAST = "_wuChA";
  const CONDITION_MARLEY_NOT_LAST = "Yky2FJ";
  const CONDITION_MARLEY_LAST = "mVCBES";

  // Action / message / branch step ids.
  const ACTION_TRAIN_START = "_RwWTk";
  const ACTION_FLEX_UNLOCK = "q4GQkU";
  const ACTION_TRAIN_END = "Ajwwje";
  const ACTION_ATLAS_PAY_PROMPT = "YGoPl5";
  const ACTION_ATLAS_PAY_PROMPT_2 = "isCXxq";
  const ACTION_ATLAS_REPLAY_TRAINING = "zwa0Ry";
  const ACTION_ATLAS_POST_REPLAY_TRAINING = "U56LV2";
  const ATLAS_POST_PAYMENT_PROMPTS = new Set(["ljmUv4", "vnhTCu", "_Mpl1T"]);
  const ACTION_CHECKAL_FLEX = "pPaqOe";
  const ACTION_CHECKAL_FLEX_AGAIN = "7_PDqd";
  const ACTION_BURNTOF_DRINK = "vaTm6G";
  const ACTION_BURNTOF_DRINK_AGAIN = "EW_TIu";
  const ACTION_RPS_START = "Lv8k9i";
  const ACTION_RPS_ROUND_1 = "yRUinL";
  const ACTION_RPS_ROUND_2 = "jyevbC";
  const ACTION_RPS_ROUND_3 = "QWyd4M";
  const ACTION_RPS_CHEAT = "OMpRy5";
  const ACTION_RPS_TINA = "wuLdBo";
  const ACTION_RPS_END = "CU6FG0";
  const ACTION_MARLEY_HANDOVER = "jgz4nU";
  const ACTION_CUTSCENE_BEGIN = "fOQUgc";
  const ACTION_CUTSCENE_INSIDE = "1Pscfp";
  const ACTION_GUARDIAN_WAKES = "wWX1Ws";
  const ACTION_CUTSCENE_END = "6g-zlD";
  const ACTION_BAG_RUMMAGE = "zy3NHn";
  const ACTION_DOORS_OPEN = "D1Y7Rh";
  const ACTION_RAMARNO_DEPARTS = "i5wpmS";
  // Steps this plugin injects into the transcript's flow.
  const MARLEY_EATS_STEP = "below-ice-mountain:marley-eats";
  const BAG_WALK_STEP = "below-ice-mountain:bag-walk";
  const BAG_PICKUP_STEP = "below-ice-mountain:bag-pickup";
  const BAG_RUMMAGE_MESSAGE = { type: "message", text: "You rummage through Willow's bag...", id: "below-ice-mountain:statement" };
  const BAG_COINS_MESSAGE = { type: "message", text: "You find a pile of coins!", id: "below-ice-mountain:coins-found" };
  const BAG_PICKUP_ACTION = { type: "action", id: BAG_PICKUP_STEP };
  // Mid-scene markers whose branch should simply carry on.
  const BRANCH_CONTINUE_IDS = new Set(["W0vwlg", "KNloP7", "_siJEW"]);
  const DIALOGUE_STEP_IDS = new Set([
    ACTION_TRAIN_START,
    ACTION_FLEX_UNLOCK,
    ACTION_TRAIN_END,
    ACTION_ATLAS_PAY_PROMPT,
    ACTION_ATLAS_PAY_PROMPT_2,
    ACTION_ATLAS_REPLAY_TRAINING,
    ACTION_ATLAS_POST_REPLAY_TRAINING,
    ...ATLAS_POST_PAYMENT_PROMPTS,
    ACTION_CHECKAL_FLEX,
    ACTION_CHECKAL_FLEX_AGAIN,
    ACTION_BURNTOF_DRINK,
    ACTION_BURNTOF_DRINK_AGAIN,
    ACTION_RPS_START,
    ACTION_RPS_ROUND_1,
    ACTION_RPS_ROUND_2,
    ACTION_RPS_ROUND_3,
    ACTION_RPS_CHEAT,
    ACTION_RPS_TINA,
    ACTION_RPS_END,
    ACTION_MARLEY_HANDOVER,
    ACTION_CUTSCENE_BEGIN,
    ACTION_CUTSCENE_INSIDE,
    ACTION_GUARDIAN_WAKES,
    ACTION_CUTSCENE_END,
    ACTION_BAG_RUMMAGE,
    ACTION_DOORS_OPEN,
    ACTION_RAMARNO_DEPARTS,
    "tVCp4g", "eFwiMS", "Gu5UTk", "SISipN", "mjLSh6", "bR-g2A", "JSFicf", "_xHt7N", "RDp8vn", "9cN7I_", "yEp2qP", "bxSVrN",
    ...BRANCH_CONTINUE_IDS,
  ]);

  // Tiles (npc-spawns.json coordinates and dump-loc.ts placements).
  const CHECKAL_TILE = { x: 3087, y: 3415 };
  const ATLAS_HALL_TILE = { x: 3075, y: 3440 };
  const ENDING_TILE = { x: 2950, y: 5769 };
  const ENTRANCE_ARRIVAL_TILE = { x: 2996, y: 3494 };
  const RUINS_ARRIVAL_TILE = { x: 2951, y: 5770 };
  const PILLAR_TILES = [
    { x: 2947, y: 5771, face: 3 },
    { x: 2947, y: 5778, face: 3 },
    { x: 2958, y: 5771, face: 1 },
    { x: 2958, y: 5778, face: 1 },
  ];

  // Rock-paper-scissors: the transcript script has Burntof declare the player the
  // winner and the player "cheat" on the last round; the wiki fills the sign
  // placeholders per pick, so they are resolved from the stored pick.
  const BEATS = { Rock: "Paper", Paper: "Scissors", Scissors: "Rock" };
  const LOSES = { Rock: "Scissors", Paper: "Rock", Scissors: "Paper" };
  const RPS_SIGNS = new Set(Object.keys(BEATS));


  const guardians = new Map(); // player -> owner-only Ancient Guardian
  const rpsPicks = new WeakMap(); // player -> "Rock" | "Paper" | "Scissors"
  const arenas = new Map();
  const training = new Map();
  const mining = new WeakMap();
  const storyScenes = new Map();
  const offeredDrinks = new WeakMap();
  const marleyMeals = new WeakMap();
  const leavingRecruits = new WeakSet(); // players whose recruit is fading out
  let quest;

  // ==========================================================================
  // Small helpers
  // ==========================================================================

  function memberState(player, attribute) {
    const value = Number(player.getAttribute(attribute)) || 0;
    // Old saves used 1 for an errand and 2 for a recruit.
    if (value === 2) return MEMBER_RECRUITED;
    if (value === 1) {
      if (attribute === CHECKAL_ATTRIBUTE && attrFlag(player, ATLAS_SESSIONS_ATTRIBUTE)) return 15;
      if (attribute === MARLEY_ATTRIBUTE && attrFlag(player, COOK_TALKED_ATTRIBUTE)) return 10;
      return MEMBER_IN_PROGRESS;
    }
    return value;
  }

  function setMemberState(player, attribute, value) {
    player.setAttribute(attribute, value);
    syncVariables(player);
  }

  function mainProgress(stage, player) {
    if (stage >= STAGE_COMPLETE) return 120;
    if (stage === STAGE_GUARDIAN_DEAD) return 40;
    if (stage === STAGE_GUARDIAN) return attrFlag(player, MAIN_PROGRESS_ATTRIBUTE) === 30 ? 30 : 35;
    if (stage === STAGE_RECRUITED) return attrFlag(player, MAIN_PROGRESS_ATTRIBUTE) === 25 ? 25 : 20;
    if (stage === STAGE_STARTED) {
      if ([CHECKAL_ATTRIBUTE, MARLEY_ATTRIBUTE, BURNTOF_ATTRIBUTE].some((key) => memberState(player, key) >= 40)) return 15;
      return attrFlag(player, MAIN_PROGRESS_ATTRIBUTE) || 10;
    }
    return 0;
  }

  function setMainProgress(player, value) {
    player.setAttribute(MAIN_PROGRESS_ATTRIBUTE, value);
    syncVariables(player);
  }

  function syncVariables(player) {
    const stage = quest.getStage(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(MAIN_VARBIT, mainProgress(stage, player));
    for (const [attribute, varbit] of [[MARLEY_ATTRIBUTE, MARLEY_VARBIT], [CHECKAL_ATTRIBUTE, CHECKAL_VARBIT], [BURNTOF_ATTRIBUTE, BURNTOF_VARBIT]]) {
      const value = stage >= STAGE_GUARDIAN ? mainProgress(stage, player) >= 35 ? 50 : 45 : memberState(player, attribute);
      sender.sendVarbit(varbit, value);
    }
    sender.sendVarbit(FLEX_VARBIT, attrFlag(player, FLEX_UNLOCKED_ATTRIBUTE) || attrFlag(player, ATLAS_SESSIONS_ATTRIBUTE) > 0 ? 1 : 0);
    sender.sendVarbit(WORKOUT_VARBIT, Math.max(0, attrFlag(player, ATLAS_SESSIONS_ATTRIBUTE) - 1));
    sender.sendVarbit(REWARD_VARBIT, stage >= STAGE_COMPLETE ? 1 : 0);
    // Finished without the flag (a save from before it, a completed-by-staff quest): he still stands at his forge. While the reward
    // is up he waits at the entrance, and goes once he has said so (rsprox 226/01636 t2253-t2285).
    const atForge = stage >= STAGE_COMPLETE && !attrFlag(player, REWARD_PENDING_ATTRIBUTE) ? 1 : 0;
    sender.sendVarbit(RAMARNO_MOVED_VARBIT, Math.max(atForge, attrFlag(player, MET_RAMARNO_ATTRIBUTE)));
  }

  function attrFlag(player, attribute) {
    return Number(player.getAttribute(attribute)) || 0;
  }

  /** Wiki (Update: Leagues IV - Post-Launch): the Flex emote unlocks with the Desert in Trailblazer Reloaded. */
  function desertUnlocked({ player, league, area }) {
    if (league !== 4 || area !== 6) return;
    setFlag(player, FLEX_UNLOCKED_ATTRIBUTE, true);
    syncVariables(player);
  }

  function setFlag(player, attribute, on = true) {
    player.setAttribute(attribute, on ? 1 : 0);
  }

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function coins(player) {
    return player.getInventory().getAmount(COINS_ITEM_ID);
  }

  function hasAlcohol(player) {
    return ALCOHOL_ITEM_IDS.some((itemId) => held(player, itemId));
  }

  function takeAlcohol(player) {
    const preferred = offeredDrinks.get(player);
    offeredDrinks.delete(player);
    for (const itemId of preferred ? [preferred, ...ALCOHOL_ITEM_IDS.filter((id) => id !== preferred)] : ALCOHOL_ITEM_IDS) {
      if (held(player, itemId)) {
        player.getInventory().deleteNumber(itemId, 1);
        return itemId;
      }
    }
    return false;
  }

  function strengthLevel(player) {
    return player.getSkillManager().getCurrentLevel(Skill.STRENGTH);
  }

  function allRecruited(player) {
    return memberState(player, CHECKAL_ATTRIBUTE) >= MEMBER_RECRUITED
      && memberState(player, MARLEY_ATTRIBUTE) >= MEMBER_RECRUITED
      && memberState(player, BURNTOF_ATTRIBUTE) >= MEMBER_RECRUITED;
  }

  /**
   * The last/not-last lines are resolved before the speaker's own state moves to
   * 40, so ask whether everyone *else* is already recruited.
   */
  function finalRecruit(player, npcId) {
    const current = npcId === CHECKAL_NPC_ID ? CHECKAL_ATTRIBUTE
      : npcId === MARLEY_NPC_ID ? MARLEY_ATTRIBUTE
      : npcId === BURNTOF_NPC_ID || npcId === BURNTOF_2_NPC_ID ? BURNTOF_ATTRIBUTE
      : null;
    if (!current) return false;
    return [CHECKAL_ATTRIBUTE, MARLEY_ATTRIBUTE, BURNTOF_ATTRIBUTE]
      .every((attribute) => attribute === current || memberState(player, attribute) >= MEMBER_RECRUITED);
  }

  function moveTo(player, tile) {
    player.moveTo(new Location(tile.x, tile.y, 0));
  }

  function resetQuestState(player) {
    setMemberState(player, CHECKAL_ATTRIBUTE, MEMBER_NONE);
    setMemberState(player, MARLEY_ATTRIBUTE, MEMBER_NONE);
    setMemberState(player, BURNTOF_ATTRIBUTE, MEMBER_NONE);
    setFlag(player, BURNTOF_ASKED_ATTRIBUTE, false);
    setFlag(player, ATLAS_DECLINED_ATTRIBUTE, false);
    setFlag(player, COOK_TALKED_ATTRIBUTE, false);
    setFlag(player, SANDWICH_MADE_ATTRIBUTE, false);
    setFlag(player, MET_RAMARNO_ATTRIBUTE, false);
    player.setAttribute(ATLAS_SESSIONS_ATTRIBUTE, 0);
    player.setAttribute(PILLARS_MINED_ATTRIBUTE, 0);
  }

  /** Third recruit in: the story moves to the ruins entrance. */
  function checkAllRecruited(player) {
    syncVariables(player);
    if (quest.getStage(player) === STAGE_STARTED && allRecruited(player)) {
      quest.setStage(player, STAGE_RECRUITED);
    }
  }

  // ==========================================================================
  // Transcript variant selection
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    if (!DIALOGUE_NPC_IDS.has(npcId)) return null;
    if (npcId === WILLOW_NPC_ID) return selectWillowVariant(player);
    if (npcId === MARLEY_NPC_ID) return selectMarleyVariant(player);
    if (npcId === CHECKAL_NPC_ID) return selectCheckalVariant(player);
    if (npcId === ATLAS_NPC_ID) return selectAtlasVariant(player);
    if (npcId === BURNTOF_NPC_ID || npcId === BURNTOF_2_NPC_ID) return selectBurntofVariant(player);
    if (npcId === COOK_NPC_ID) return selectCookVariant(player);
    if (npcId === CHARLIE_NPC_ID) return selectCharlieVariant(player);
    if (RAMARNO_NPC_IDS.has(npcId)) return selectRamarnoVariant(player);
    return null;
  }

  function selectWillowVariant(player) {
    const stage = quest.getStage(player);
    if (stage === 0) return "willow-the-archaeologist-talking-to-willow";
    if (stage === STAGE_STARTED) return mainProgress(stage, player) < 10
      ? "willow-the-archaeologist-talking-to-willow" : "willow-the-archaeologist-talking-to-willow-again";
    if (stage === STAGE_RECRUITED) return mainProgress(stage, player) === 25
      ? "the-ruins-of-camdozaal-talking-to-willow-talking-to-willow-again-if-the-player-chose-no"
      : "the-ruins-of-camdozaal-talking-to-willow";
    if (stage >= STAGE_COMPLETE) return "post-quest-dialogue-willow";
    return null;
  }

  function selectMarleyVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) return null;
    if (stage >= STAGE_COMPLETE) return "post-quest-dialogue-marley";
    const state = memberState(player, MARLEY_ATTRIBUTE);
    if (state === MEMBER_NONE) {
      return "marley-the-thief-talking-to-marley";
    }
    if (state < MEMBER_RECRUITED && held(player, STEAK_SANDWICH_ITEM_ID)) {
      return "marley-the-thief-returning-to-marley";
    }
    if (state === MARLEY_FED) return "marley-the-thief-returning-to-marley";
    if (state < MEMBER_RECRUITED) return "marley-the-thief-talking-to-marley-talking-to-marley-again";
    return "marley-the-thief-returning-to-marley-talking-to-marley-at-ice-mountain";
  }

  function selectCheckalVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) return null;
    if (stage >= STAGE_COMPLETE) return "post-quest-dialogue-checkal";
    const state = memberState(player, CHECKAL_ATTRIBUTE);
    if (state === MEMBER_NONE) {
      return "checkal-the-strongman-talking-to-checkal";
    }
    if (state < MEMBER_RECRUITED) {
      if (state >= 20) return "checkal-the-strongman-talking-to-checkal-again-before-showing-muscles";
      if (state < 15 && !attrFlag(player, ATLAS_SESSIONS_ATTRIBUTE)) return "checkal-the-strongman-talking-to-checkal-talking-to-checkal-again";
      return "checkal-the-strongman-talking-to-checkal-after-completing-atlas-training";
    }
    return "checkal-the-strongman-talking-to-checkal-again-before-showing-muscles-talking-to-checkal-at-ice-mountain";
  }

  function selectAtlasVariant(player) {
    const stage = quest.getStage(player);
    const sessions = attrFlag(player, ATLAS_SESSIONS_ATTRIBUTE);
    if (stage >= STAGE_COMPLETE) {
      if (sessions === 0) return null;
      if (sessions === 1) return "after-the-completion-of-below-ice-mountain-first-workout";
      if (sessions === 2) return "after-the-completion-of-below-ice-mountain-second-workout";
      return "after-the-completion-of-below-ice-mountain-subsequent-workouts";
    }
    if (stage < STAGE_STARTED || memberState(player, CHECKAL_ATTRIBUTE) === MEMBER_NONE) return null;
    const checkal = memberState(player, CHECKAL_ATTRIBUTE);
    if (checkal < 15 && sessions === 0) {
      if (attrFlag(player, ATLAS_DECLINED_ATTRIBUTE)) {
        return "checkal-the-strongman-talking-to-atlas-again-if-the-player-said-no-to-training-session";
      }
      return "checkal-the-strongman-talking-to-atlas";
    }
    if (sessions <= 1) return "checkal-the-strongman-talking-to-atlas-again-after-first-training-session";
    if (sessions === 2) return "checkal-the-strongman-talking-to-atlas-again-after-second-training-session";
    return "checkal-the-strongman-subsequent-training-sessions";
  }

  function selectBurntofVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) return null;
    if (stage >= STAGE_COMPLETE) return "post-quest-dialogue-burntof";
    const state = memberState(player, BURNTOF_ATTRIBUTE);
    if (state === MEMBER_NONE) {
      if (attrFlag(player, BURNTOF_ASKED_ATTRIBUTE)) {
        return "burntof-master-of-explosives-talking-to-burntof-again-before-he-gets-a-beer";
      }
      return "burntof-master-of-explosives-talking-to-burntof";
    }
    if (state < 10) return "burntof-master-of-explosives-talking-to-burntof-again-before-he-gets-a-beer";
    if (state < MEMBER_RECRUITED) return "burntof-master-of-explosives-rock-paper-scissors";
    return "burntof-master-of-explosives-talking-to-burntof-at-ice-mountain";
  }

  const COOK_FIRST_VARIANT = "marley-the-thief-making-the-steak-sandwich-talking-to-the-cook";
  const COOK_GREETING = "What do you want? I'm busy!";

  function selectCookVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE) return null;
    if (memberState(player, MARLEY_ATTRIBUTE) < MEMBER_IN_PROGRESS || memberState(player, MARLEY_ATTRIBUTE) >= MEMBER_RECRUITED) return null;
    if (attrFlag(player, SANDWICH_MADE_ATTRIBUTE)) {
      return "marley-the-thief-making-the-steak-sandwich-talking-to-the-cook-after-managing-to-make-yourself-a-steak-sandwich";
    }
    if (attrFlag(player, COOK_TALKED_ATTRIBUTE)) {
      return "marley-the-thief-making-the-steak-sandwich-talking-to-the-cook-again";
    }
    return COOK_FIRST_VARIANT;
  }

  function selectCharlieVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE) return null;
    return "marley-the-thief-talking-to-charlie-the-tramp";
  }

  function selectRamarnoVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_COMPLETE) return null;
    if (!attrFlag(player, MET_RAMARNO_ATTRIBUTE)) return "post-quest-dialogue-ramarno";
    return null; // Own "Ramarno" page: subsequent/forge dialogue.
  }

  /**
   * The world spawn 10702 resolves its clicks to 10685, so route both through the
   * quest variant selector before NpcDialogues takes them, and play through the
   * named 10684 chathead (10702 has no name for its speaker head). Before
   * completion and after meeting him (null) the generic "Ramarno" page plays,
   * exactly as it does for 10684.
   */
  function handleRamarnoTalk(event) {
    if (!RAMARNO_WORLD_NPC_IDS.has(event.npcId) || event.clickType !== 1) return;
    // Ramarno is also the Whisperer chapter's guide in Desert Treasure II.
    // Let that quest's named handler own the interaction while it is active;
    // otherwise this generic post-quest transcript consumes the click first.
    const dt2Stage = Number(event.player.getAttribute("quest.desert_treasure_ii.stage")) || 0;
    if (dt2Stage > 0 && dt2Stage < 12) return;
    const variant = selectRamarnoVariant(event.player);
    if (!variant) return;
    event.handled = true;
    startTranscript(api, event.player, RAMARNO_NPC_ID, PAGE, variant);
  }

  // ==========================================================================
  // Prose-condition answers
  // ==========================================================================

  function answerCondition({ npcId, player, stepId }) {
    if (!DIALOGUE_NPC_IDS.has(npcId)) return null;
    switch (stepId) {
      case CONDITION_STRENGTH_99:
        return strengthLevel(player) >= 99;
      case CONDITION_STRENGTH_NOT_99:
        return strengthLevel(player) < 99;
      case CONDITION_ATLAS_HAS_COINS:
      case CONDITION_ATLAS_POST_HAS_COINS:
        return coins(player) >= 25000;
      case CONDITION_ATLAS_NO_COINS:
      case CONDITION_ATLAS_POST_NO_COINS:
        return coins(player) < 25000;
      case CONDITION_NOT_LAST_RECRUIT:
      case CONDITION_BURNTOF_NOT_LAST:
      case CONDITION_MARLEY_NOT_LAST:
        return !finalRecruit(player, npcId);
      case CONDITION_LAST_RECRUIT:
      case CONDITION_BURNTOF_LAST:
      case CONDITION_MARLEY_LAST:
        return finalRecruit(player, npcId);
      case CONDITION_BURNTOF_NO_DRINK:
      case CONDITION_BURNTOF_NO_DRINK_AGAIN:
        return !hasAlcohol(player);
      case CONDITION_BURNTOF_HAS_DRINK:
      case CONDITION_BURNTOF_HAS_DRINK_AGAIN:
        return hasAlcohol(player);
      case CONDITION_BURNTOF_STOUT:
        return held(player, DWARVEN_STOUT_ITEM_ID);
      case CONDITION_BURNTOF_ALE:
        return held(player, ASGARNIAN_ALE_ITEM_ID);
      case CONDITION_BURNTOF_BOMB:
        return held(player, WIZARDS_MIND_BOMB_ITEM_ID);
      default:
        return null;
    }
  }

  // ==========================================================================
  // Choice / line / action handling
  // ==========================================================================

  function normaliseOption(option) {
    return String(option ?? "").trim().toLowerCase().replace(/[.!]+$/, "");
  }

  function handleChoice({ player, npcId, option }) {
    const pick = normaliseOption(option);
    if (npcId === WILLOW_NPC_ID && pick === "yes" && quest.getStage(player) === 0) {
      if ((Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) < QUEST_POINTS_REQUIRED) return;
      resetQuestState(player);
      player.setAttribute(MAIN_PROGRESS_ATTRIBUTE, 5);
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, "Below Ice Mountain"));
      return;
    }
    if (npcId === ATLAS_NPC_ID) {
      if (pick === "no" && memberState(player, CHECKAL_ATTRIBUTE) === MEMBER_IN_PROGRESS) {
        setFlag(player, ATLAS_DECLINED_ATTRIBUTE, true);
      }
      if (pick === "yes") setFlag(player, ATLAS_DECLINED_ATTRIBUTE, false);
      return;
    }
    if ((npcId === BURNTOF_NPC_ID || npcId === BURNTOF_2_NPC_ID)) {
      const sign = pick.charAt(0).toUpperCase() + pick.slice(1);
      if (RPS_SIGNS.has(sign)) rpsPicks.set(player, sign);
    }
  }

  function statement(player, text) {
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, text));
    player.getDialogueManager().startDialogues(chain);
  }

  function handleWillowTalk(event) {
    const { player } = event;
    if (quest.getStage(player) === STAGE_RECRUITED && mainProgress(STAGE_RECRUITED, player) === 25) {
      event.handled = true;
      startTranscript(api, player, WILLOW_NPC_ID, PAGE, ENTRANCE_VARIANT, (steps) => [
        { type: "line", speaker: "Willow", text: "Are you finally ready to crack these ruins open?" }, steps.at(-1),
      ]);
      return true;
    }
    if (quest.getStage(player) !== 0 || (Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) >= QUEST_POINTS_REQUIRED) return false;
    player.sendMessage("You need 16 Quest points to start Below Ice Mountain.");
    event.handled = true;
    return true;
  }

  function handleAtlasTalk(event) {
    const { player } = event;
    const variant = selectAtlasVariant(player);
    if (!variant) return false;
    event.handled = true;
    if (quest.isComplete(player)) return startTranscript(api, player, ATLAS_NPC_ID, ATLAS_PAGE, variant);
    return startTranscript(api, player, ATLAS_NPC_ID, PAGE, variant, ATLAS_REPEAT_VARIANTS.has(variant) ? atlasRepeatSteps : undefined);
  }

  // The second and later mid-quest workouts' "Yes" only says "same as above"; on this shared quest page the generic
  // resolution found Willow's quest-offer "Yes". "Above" is the first repeat's paid "Yes" (coin check, then training).
  const ATLAS_REPEAT_VARIANTS = new Set([
    "checkal-the-strongman-talking-to-atlas-again-after-second-training-session",
    "checkal-the-strongman-subsequent-training-sessions",
  ]);

  function atlasRepeatSteps(steps) {
    const first = require("../QuestRuntime").loadTranscripts(api)[PAGE]
      .variants["checkal-the-strongman-talking-to-atlas-again-after-first-training-session"];
    const paid = first.find((step) => step.type === "choice")?.options.find((option) => option.text === "Yes")?.steps;
    return steps.map((step) => step.type !== "choice" ? step : { ...step, options: step.options.map((option) =>
      option.text === "Yes" && paid ? { ...option, steps: paid } : option) });
  }

  function handleStageChanged({ player, key }) {
    if (key === "below_ice_mountain") syncVariables(player);
  }

  function handleFlex({ player, sequence }) {
    if (sequence !== FLEX_ANIMATION_ID && sequence !== 12064) return;
    if (!attrFlag(player, CHECKAL_PROMPT_ATTRIBUTE)) return;
    if (quest.getStage(player) !== STAGE_STARTED || memberState(player, CHECKAL_ATTRIBUTE) !== 20) return;
    const tile = player.getLocation();
    if (tile.getZ() !== 0 || Math.max(Math.abs(tile.getX() - CHECKAL_TILE.x), Math.abs(tile.getY() - CHECKAL_TILE.y)) > 3) return;
    setFlag(player, CHECKAL_PROMPT_ATTRIBUTE, false);
    TaskManager.submit(new CountdownTask(player, 3, () => {
      if (player.isRegistered?.() === false || memberState(player, CHECKAL_ATTRIBUTE) !== 20) return;
      startTranscript(api, player, CHECKAL_NPC_ID, PAGE,
        "checkal-the-strongman-talking-to-checkal-after-completing-atlas-training",
        (steps) => steps.slice(5));
    }));
  }

  function handleRewardClosed({ player, interfaceId }) {
    if (interfaceId !== 153 || !quest.isComplete(player) || !attrFlag(player, REWARD_PENDING_ATTRIBUTE) || attrFlag(player, MET_RAMARNO_ATTRIBUTE)) return;
    setFlag(player, REWARD_PENDING_ATTRIBUTE, false);
    startTranscript(api, player, RAMARNO_NPC_ID, PAGE, "post-quest-dialogue-ramarno");
    return true;
  }

  function setSceneTemplate(scene, template) {
    if (scene.template === template) return;
    scene.template = template;
    scene.sourceChunks = new Map();
    for (let plane = 0; plane < 4; plane++) {
      for (let x = 0; x < scene.widthChunks; x++) {
        for (let y = 0; y < scene.heightChunks; y++) scene.setChunk(plane, x, y, null);
      }
      template.palette[plane].forEach((column, x) => column.forEach((packed, y) => {
        if (packed === -1) return;
        const chunk = { sourcePlane: packed >>> 24 & 3, sourceChunkX: packed >>> 14 & 1023,
          sourceChunkY: packed >>> 3 & 2047, rotation: packed >>> 1 & 3 };
        const toX = template.center[0] - 6 + x - template.base[0];
        const toY = template.center[1] - 6 + y - template.base[1];
        scene.setChunk(plane, toX, toY, chunk);
        scene.sourceChunks.set(`${chunk.sourcePlane}:${chunk.sourceChunkX}:${chunk.sourceChunkY}`,
          { x: toX, y: toY, plane, rotation: chunk.rotation });
      }));
    }
  }

  function sourceSceneTile(scene, x, y, plane = 0) {
    const chunk = scene.sourceChunks.get(`${plane}:${x >> 3}:${y >> 3}`);
    if (!chunk) throw new Error(`Below Ice Mountain tile ${x},${y},${plane} is not in capture template ${scene.template.tick}`);
    const [localX, localY] = rotateChunkTile(x & 7, y & 7, chunk.rotation);
    return scene.tile(chunk.x * 8 + localX, chunk.y * 8 + localY, chunk.plane);
  }

  const WORKOUT_TRACK = 689; // Barbarian Workout
  /** The songs at the ruins' entrance: they play on until the crew is inside (rsprox 47c392ab 1832, 1975 and 2017). */
  const entranceTracks = (player) => api.core.Music.tracksAt(ENTRANCE_ARRIVAL_TILE.x, ENTRANCE_ARRIVAL_TILE.y, 0,
    api.core.Music.classic(player.getAudioSettings?.()));

  class TrainingScene extends TemplatedInstanceArea {
    constructor(player, name = "Barbarian Workout", sourcePlane = 0) {
      super(18, 13);
      this.owner = player;
      this.sceneName = name;
      this.sourcePlane = sourcePlane;
    }
    getName() { return this.sceneName; }
    sourceTile(x, y) { return sourceSceneTile(this, x, y, this.sourcePlane); }
    setSource(template) { setSceneTemplate(this, template); }
    // The workout's one song, not those of the parts of Varrock it is built from; inside the entrance, the mountain's plays on.
    getMusicTrack() { return training.get(this.owner) === this ? WORKOUT_TRACK : null; }
    getMusicTracks() { return this.musicTracks ?? null; }
    canTeleport() { return false; }
    canAttack() { return false; }
    postLeave(actor, logout) {
      super.postLeave(actor, logout);
      if (actor === this.owner) {
        // Still the scene that is playing: a death took the player out, and the step that ends it no longer comes.
        if (training.get(actor) === this || storyScenes.get(actor) === this) {
          cutscene(actor, false);
          dropScene(actor, logout);
        }
        if (training.get(actor) === this) training.delete(actor);
        if (storyScenes.get(actor) === this) storyScenes.delete(actor);
        if (this.leavingBlack) return; // the way out holds the player and the fade until the place behind it shows
        holdPlayer(actor, false);
        actor.getPacketSender().closeSubInterface(FADE_TARGET_UID);
      }
    }
    destroy() {
      if (this.isDestroyed()) return;
      for (const actor of [...this.entities]) if (actor.isNpc?.()) api.removeNpc(actor);
      super.destroy();
    }
  }

  /** What a scene that was cut short leaves on its player: the camera, Marley's looks, and the mark that it was playing. */
  function dropScene(player, logout) {
    player.getPacketSender().sendCameraReset();
    player.setNpcTransformationId?.(-1);
    if (logout) return; // the save keeps the mark, and the login reads it
    player.setAttribute(STORY_SCENE_ATTRIBUTE, 0);
    player.setAttribute(TRAINING_ATTRIBUTE, 0);
  }

  function sceneActor(player, scene, id, x, y, face) {
    const tile = scene.sourceTile(x, y);
    const actor = api.spawnNpc({ id, x: tile.getX(), y: tile.getY(), z: tile.getZ(), face, owner: player, ownerOnly: true, wanderRadius: 0 });
    if (actor) scene.add(actor);
    return actor;
  }

  function sceneCamera(player, scene, camera, look) {
    const sender = player.getPacketSender();
    if (camera) {
      const tile = scene.sourceTile(camera[0], camera[1]);
      sender.sendCameraMoveTo(tile.getX(), tile.getY(), camera[2], { rate: camera[3] ?? 232, rate2: camera[4] ?? 232 });
    }
    if (look) {
      const tile = scene.sourceTile(look[0], look[1]);
      sender.sendCameraLookAt(tile.getX(), tile.getY(), look[2], { rate: look[3] ?? 232, rate2: look[4] ?? 232 });
    }
  }

  /** The fade each player was last sent, to close that one and no other. */
  const fadeMounts = new WeakMap();
  function sceneFade(player, out, cycles = 50) {
    const sender = player.getPacketSender();
    sender.sendSubInterface(FADE_TARGET_UID, FADE_GROUP, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, cycles] : [0, 0, 0, 255, cycles] }],
    });
    fadeMounts.set(player, sender.getSubInterfaceAt?.(FADE_TARGET_UID));
  }

  /** The fade in that ends a scene: the overlay is closed once it is clear (rsprox 47c392ab 915 -> 917, 2170 -> 2172), unless another took its place. */
  function lastFadeIn(player) {
    const sender = player.getPacketSender();
    sceneFade(player, false);
    const mount = fadeMounts.get(player);
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (mount && player.isRegistered?.() !== false) sender.closeSubInterfaceMount(mount);
    }));
  }

  function transitionFade(player, scene, fadeInTick, fadeOutTick = 0) {
    if (fadeOutTick) sceneLater(player, scene, fadeOutTick, () => sceneFade(player, true));
    else sceneFade(player, true);
    sceneLater(player, scene, fadeInTick, () => sceneFade(player, false));
  }

  /** Ticks from a scene's fade out to its room (rsprox 47c392ab 670 -> 673, 1571 -> 1574, 1829 -> 1832; 6e92e721 and 1636 the same), and from one room of the entrance to the next (1973 -> 1975, 2013 -> 2015). */
  const ROOM_TICKS = 3, NEXT_ROOM_TICKS = 2;
  /** Players who wait in the black for a scene's room -> that wait. */
  const entering = new WeakMap();

  /**
   * The way into a scene: the player waits where they are, held, in the black and behind an empty box, and `enter` opens the
   * room under it. One who dies, leaves or is moved meanwhile is let go, and so is one who trades by then (or is at a
   * bank, a shop or a duel), or whom `enter` refuses (false).
   */
  function enterUnderBlack(player, enter) {
    const stays = staying(player), wait = {};
    const there = () => stays() && player.isRegistered?.() !== false && player.getForceMovement?.() == null;
    if (entering.has(player) || !there()) return;
    const sender = player.getPacketSender(), movement = player.getMovementQueue();
    entering.set(player, wait);
    movement.reset();
    holdPlayer(player, true);
    const hold = movement.getBlockMovementGeneration?.();
    player.getDialogueManager().reset();
    sender.withChatboxOwner(wait, () => StatementDialogue.send(player, "", false));
    sceneFade(player, true);
    const fade = fadeMounts.get(player);
    const step = (left) => later(player, 1, () => {
      if (entering.get(player) !== wait) return;
      const here = there();
      if (here && left > 1) return step(left - 1);
      entering.delete(player);
      const occupied = player.getStatus != null && player.getStatus() !== api.core.PlayerStatus.NONE;
      if (here && !occupied && enter() !== false) return;
      // A death or a teleport holds and frees the player itself.
      if (movement.getBlockMovementGeneration?.() === hold) movement.setBlockMovement(false);
      if (!taken(player)) player.setUntargetable(false);
      sender.closeChatboxFor(wait);
      if (fade) sender.closeSubInterfaceMount(fade);
    });
    step(ROOM_TICKS);
  }

  /** From one room of the entrance to the next, under the black; not for a player who has died or been moved since. */
  function openNextRoom(event, scene, open) {
    const { player } = event, stays = staying(player);
    emptyBox(event);
    sceneFade(player, true);
    sceneLater(player, scene, NEXT_ROOM_TICKS, () => { if (stays()) open(); });
  }

  function sceneTail(steps, stepId) {
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].id === stepId) return steps.slice(i + 1);
      for (const option of steps[i].options ?? []) {
        const found = sceneTail(option.steps ?? [], stepId);
        if (found) return found;
      }
      if (steps[i].steps) {
        const found = sceneTail(steps[i].steps, stepId);
        if (found) return found;
      }
    }
    return null;
  }

  function emptyBox(event) {
    event.player.getDialogueManager().reset();
    StatementDialogue.send(event.player, "", false);
    event.handled = true;
  }

  function pauseSceneAction(event, ...rest) {
    emptyBox(event);
    return resumeTalk(event, ...rest);
  }

  /** The talk goes on after the event's step in `ticks`, for a player who is still in the room they are in now. */
  function resumeTalk(event, variant, ticks, beforeResume, prefix = [], tailStepId = event.stepId) {
    const { player, npcId } = event;
    const area = player.getPrivateArea();
    const resume = new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() === false || player.getPrivateArea() !== area) return;
      beforeResume?.();
      startTranscript(api, player, npcId, PAGE, variant, (steps) => [...prefix, ...(sceneTail(steps, tailStepId) ?? [])]);
    });
    TaskManager.submit(resume);
    return resume;
  }

  function startRpsScene(event) {
    const { player } = event;
    event.handled = true;
    enterUnderBlack(player, () => {
      const scene = new TrainingScene(player, "Rock, paper, scissors", 1);
      scene.setSource(CAPTURE_TEMPLATES.find(template => template.tick === 903));
      storyScenes.set(player, scene);
      player.setAttribute(STORY_SCENE_ATTRIBUTE, 1);
      scene.enter(player);
      player.moveTo(scene.sourceTile(2956, 3369));
      cutscene(player, true);
      scene.burntof = sceneActor(player, scene, NpcIdentifiers.BURNTOF_3, 2956, 3370);
      player.setPositionToFace(scene.sourceTile(2956, 3370));
      // 1571 out, 1574 the room, 1576 in, 1577 first line (rsprox 47c392ab; 6e92e721 the same from 1424).
      sceneLater(player, scene, 2, () => {
        sceneCamera(player, scene, [2961, 3369, 400], [2955, 3369, 180]);
        sceneFade(player, false);
      });
      resumeTalk(event, "burntof-master-of-explosives-rock-paper-scissors", 3);
    });
  }

  function endStoryScene(player, tile) {
    const scene = storyScenes.get(player);
    if (!scene) return;
    storyScenes.delete(player);
    cutscene(player, false);
    player.setAttribute(STORY_SCENE_ATTRIBUTE, 0);
    player.setNpcTransformationId?.(-1);
    player.setForceMovement(null);
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable(false);
    player.getPacketSender().sendCameraReset();
    moveTo(player, tile);
    scene.destroy();
  }

  const ENTRANCE_VARIANT = "the-ruins-of-camdozaal-talking-to-willow";

  function sourceObject(player, scene, id, x, y, face = 0, type = 10) {
    const object = new GameObject(id, scene.sourceTile(x, y), type, face, scene);
    ObjectManager.register(object, true);
    return object;
  }

  function sceneLater(player, scene, ticks, action) {
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() !== false && player.getPrivateArea() === scene) action();
    }));
  }

  function sceneRun(player, scene, x, y, ticks) {
    const start = player.getLocation().clone(), end = scene.sourceTile(x, y);
    const dx = end.getX() - start.getX(), dy = end.getY() - start.getY();
    const direction = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 1 : 3 : dy > 0 ? 0 : 2;
    TaskManager.submit(landing(new ForceMovementTask(player, ticks, new ForceMovement(start,
      new Location(dx, dy, 0), 0, ticks * 30, direction, 824)), player));
  }

  function sceneWalk(actor, scene, path) {
    const queue = actor?.getMovementQueue?.();
    path.forEach(([x, y], index) => {
      if (index === 0) queue?.addFirstStep(scene.sourceTile(x, y));
      else queue?.addSteps?.(scene.sourceTile(x, y));
    });
  }

  function placeCrew(scene, tiles) {
    tiles.forEach(([member, x, y, faceX, faceY]) => {
      const actor = scene.crew?.[member];
      actor?.moveTo(scene.sourceTile(x, y));
      actor?.faceTile(scene.sourceTile(faceX, faceY));
    });
  }

  /** The fuse hisses every three ticks (1964-1979), the last time two ticks into the run. */
  function fuseHiss(player, scene) {
    if (!scene.fuse || scene.fuseSpent) return;
    scene.fuse.forceChat?.("Tsssss...");
    sceneLater(player, scene, FUSE_HISS_TICKS, () => fuseHiss(player, scene));
  }

  /**
   * A recruit leaves behind a fade: Checkal 604 out, 608 in, 609 line; Marley 838 out,
   * 841 in, 843 line. The conversation resumes after the line that ended it. The chatbox is closed meanwhile, and
   * the client hears of the recruit under the black: Checkal 2 ticks after the fade out, Marley 3 (rsprox 47c392ab
   * 995 -> 997, 1365 -> 1368). The save has it at once.
   */
  function recruitExit(player, npcId, variant, lineText, { attribute, recruitTicks, fadeInTicks, lineTicks }) {
    const sender = player.getPacketSender();
    player.setAttribute(attribute, MEMBER_RECRUITED);
    leavingRecruits.add(player);
    sceneFade(player, true);
    player.getDialogueManager().reset();
    sender.closeChatboxFor(sender.getChatboxOwner());
    TaskManager.submit(new CountdownTask(player, recruitTicks, () => checkAllRecruited(player)));
    TaskManager.submit(new CountdownTask(player, fadeInTicks, () => {
      if (player.isRegistered?.() !== false) lastFadeIn(player);
    }));
    TaskManager.submit(new CountdownTask(player, lineTicks, () => {
      leavingRecruits.delete(player);
      if (player.isRegistered?.() === false) return;
      startTranscript(api, player, npcId, PAGE, variant, (steps) => steps.slice(steps.findIndex((step) => step.text === lineText) + 1));
    }));
  }

  function fallingRocks(player, scene, falls) {
    for (const [x, y, delay] of falls) {
      const graphic = new Graphic(ROCK_FALL_GRAPHIC_ID);
      graphic.delay = delay;
      player.getPacketSender().sendGraphic(graphic, scene.sourceTile(x, y));
    }
  }

  function startEntranceScene(event) {
    const { player } = event;
    event.handled = true;
    enterUnderBlack(player, () => {
      const scene = new TrainingScene(player, "Opening Camdozaal");
      scene.setSource(CAPTURE_TEMPLATES.find(template => template.tick === 1943));
      storyScenes.set(player, scene);
      player.setAttribute(STORY_SCENE_ATTRIBUTE, 2);
      scene.enter(player);
      player.moveTo(scene.sourceTile(2995, 3495));
      cutscene(player, true);
      // 1829 out, 1832 the room, 1834 the crew and in, 1836 Willow (rsprox 47c392ab; 6e92e721 the same from 1653).
      sceneLater(player, scene, 2, () => {
        scene.crew = [sceneActor(player, scene, NpcIdentifiers.CHECKAL_2, 2994, 3494, 4), sceneActor(player, scene, NpcIdentifiers.BURNTOF_3, 2996, 3492, 2),
          sceneActor(player, scene, NpcIdentifiers.WILLOW_2, 2997, 3494, 3), sceneActor(player, scene, NpcIdentifiers.MARLEY_2, 2996, 3496, 7)];
        scene.crew.forEach((actor, index) => actor?.faceTile(scene.sourceTile(index === CREW_WILLOW ? 2996 : 2997, 3494)));
        player.setPositionToFace(scene.sourceTile(2997, 3494));
        sceneCamera(player, scene, [2990, 3490, 600], [2997, 3494, 400]);
        sceneFade(player, false);
      });
      resumeTalk(event, ENTRANCE_VARIANT, 4);
    });
  }

  function handleEntranceSceneAction(event) {
    const { player, stepId } = event;
    const scene = storyScenes.get(player);
    if (!scene) return false;
    event.handled = true;
    if (stepId === "tVCp4g") {
      const burntof = scene.crew?.[CREW_BURNTOF];
      sceneWalk(burntof, scene, [[2997, 3493], [2998, 3493], [2998, 3494]]);
      burntof?.performAnimation?.(new Animation(BURNTOF_PLANT_SEQ));
      sceneLater(player, scene, 3, () => burntof?.performAnimation?.(new Animation(BURNTOF_PLANT_SEQ)));
      sceneLater(player, scene, 8, () => {
        sceneCamera(player, scene, [2989, 3501, 700], [2997, 3494, 350]);
        // 1961: everyone else has run for cover; the fuse is in place.
        placeCrew(scene, [[CREW_CHECKAL, 2993, 3500, 2993, 3498], [CREW_WILLOW, 2997, 3488, 2994, 3493], [CREW_MARLEY, 2996, 3500, 2996, 3499]]);
        scene.fuse = sceneActor(player, scene, NpcIdentifiers.COL_00FFFF_FUSE_COL, 2999, 3494);
      });
      sceneLater(player, scene, 6, () => sceneFade(player, true, 15)); // 1953 run, 1959 fade, 1961 line.
      pauseSceneAction(event, ENTRANCE_VARIANT, 8);
    } else if (stepId === "eFwiMS") {
      player.getPacketSender().sendSound(4977, 1, 0);
      sceneFade(player, false); // 1967, then Burntof speaks at 1970.
      pauseSceneAction(event, ENTRANCE_VARIANT, 3);
    } else if (stepId === "Gu5UTk") {
      sceneRun(player, scene, 2991, 3501, 4);
      player.forceChat?.("Aaah!");
      sceneLater(player, scene, 2, () => {
        sceneCamera(player, scene, [2991, 3500, 800, 1, 1], [2997, 3494, 400]);
        scene.fuse?.moveTo(scene.sourceTile(3000, 3494));
        scene.fuse?.forceChat?.("Tsssss...");
        scene.fuseSpent = true;
      });
      sceneLater(player, scene, 6, () => CameraShake.send(player.getPacketSender(), "atmospheric", 0, 75));
      // Three blasts and the end of the last (rsprox 47c392ab 1903-1909 and 1636 1983-1989, runs at 1897 and 1977).
      let blasts = [];
      for (const [ticks, rows, sound, soundX, soundY] of [[6, [3493], 4984, 2996, 3493], [8, [3494], 4995, 2995, 3492], [10, [3492, 3493, 3494]], [12, []]]) {
        sceneLater(player, scene, ticks, () => {
          for (const blast of blasts) ObjectManager.deregister(blast, true);
          blasts = rows.map((y) => sourceObject(player, scene, EXPLOSION_OBJECT_ID, 2998, y));
          if (!sound) return;
          const at = scene.sourceTile(soundX, soundY);
          player.getPacketSender().sendAreaSound(sound, at.getX(), at.getY(), at.getZ(), 1, 5, 15);
        });
      }
      sceneLater(player, scene, 11, () => {
        if (scene.fuse) api.removeNpc(scene.fuse);
        scene.fuse = null;
      });
      transitionFade(player, scene, 16, 11); // 1977 run, 1988 out, 1993 in, 1995 line.
      sceneLater(player, scene, 16, () => {
        player.getPacketSender().sendCameraReset();
        sceneCamera(player, scene, [2990, 3490, 600], [2997, 3494, 400]);
        placeCrew(scene, [[CREW_CHECKAL, 2994, 3493, 2995, 3491], [CREW_BURNTOF, 2995, 3491, 2996, 3494], [CREW_WILLOW, 2997, 3492, 2995, 3493], [CREW_MARLEY, 2995, 3495, 2995, 3493]]);
      });
      pauseSceneAction(event, ENTRANCE_VARIANT, 18, () => {
        player.moveTo(scene.sourceTile(2996, 3496));
        sourceObject(player, scene, ObjectIdentifiers.RUINS_ENTRANCE_2, 2999, 3493, 1);
        scene.rubble = sourceObject(player, scene, ObjectIdentifiers.RUBBLE_52, 2998, 3493, 1);
      });
    } else if (stepId === "SISipN") {
      // 2002-2016: Checkal carries rubble in three trips.
      const checkal = scene.crew?.[CREW_CHECKAL];
      const heave = () => checkal?.performAnimation?.(new Animation(CHECKAL_CLEAR_SEQ));
      sceneWalk(checkal, scene, [[2995, 3494], [2996, 3494], [2997, 3494]]);
      sceneLater(player, scene, 4, heave);
      sceneLater(player, scene, 6, () => sceneWalk(checkal, scene, [[2996, 3494], [2995, 3494], [2994, 3494]]));
      sceneLater(player, scene, 9, heave);
      sceneLater(player, scene, 11, () => sceneWalk(checkal, scene, [[2995, 3493], [2996, 3493], [2997, 3493]]));
      sceneLater(player, scene, 14, heave);
      sceneLater(player, scene, 14, () => sceneFade(player, true, 15)); // 2002 work, 2016 fade, 2018 box.
      pauseSceneAction(event, ENTRANCE_VARIANT, 16);
    } else if (stepId === "mjLSh6") {
      event.steps = [{ type: "message", text: "Checkal sets to work clearing out the rubble...", id: "below-ice-mountain:statement" }];
    } else if (stepId === "bR-g2A") {
      sceneLater(player, scene, 1, () => sceneFade(player, false)); // Continue 2022, in 2023, line 2024.
      pauseSceneAction(event, ENTRANCE_VARIANT, 2, () => {
        if (scene.rubble) ObjectManager.deregister(scene.rubble, true);
      });
    } else if (stepId === "JSFicf") {
      // 1973 out, 1975 inside, 1977 the wires and in, 1979 Marley (rsprox 47c392ab; 6e92e721 the same from 1789).
      openNextRoom(event, scene, () => {
        for (const actor of scene.crew ?? []) api.removeNpc(actor);
        scene.musicTracks = entranceTracks(player);
        scene.setSource(CAPTURE_TEMPLATES.find(template => template.tick === 2031));
        player.setNpcTransformationId?.(NpcIdentifiers.MARLEY_2);
        player.moveTo(scene.sourceTile(2952, 5763));
        sceneLater(player, scene, 2, () => {
          scene.tripwires = [sourceObject(player, scene, ObjectIdentifiers.TRIPWIRE_4, 2952, 5766), sourceObject(player, scene, ObjectIdentifiers.TRIPWIRE_4, 2953, 5766)];
          player.setPositionToFace(scene.sourceTile(2952, 5765));
          sceneCamera(player, scene, [2954, 5771, 500], [2952, 5764, 250]);
          sceneFade(player, false);
        });
        resumeTalk(event, ENTRANCE_VARIANT, 4);
      });
    } else if (stepId === "_xHt7N") {
      player.performAnimation(new Animation(TRAP_DISABLE_SEQ));
      player.getPacketSender().sendSound(4981, 1, 0);
      pauseSceneAction(event, ENTRANCE_VARIANT, 1);
    } else if (stepId === "RDp8vn") {
      // 2043: a one-tile step over the tripwire (exact move, 20 to 50 cycles); 2046 next line.
      TaskManager.submit(landing(new ForceMovementTask(player, 2, new ForceMovement(player.getLocation().clone(),
        new Location(0, 1, 0), 20, 50, 0, TRIPWIRE_STEP_SEQ)), player));
      pauseSceneAction(event, ENTRANCE_VARIANT, 3);
    } else if (stepId === "9cN7I_") {
      const burntof = scene.crew?.[0];
      burntof?.getMovementQueue?.().addFirstStep(scene.sourceTile(2953, 5775));
      player.getPacketSender().sendSound(2400, 1, 0);
    } else if (stepId === "yEp2qP") {
      CameraShake.send(player.getPacketSender(), "atmospheric", 0, 50);
      player.getPacketSender().sendSound(4988, 1, 0);
      fallingRocks(player, scene, [[2950, 5775, 50], [2950, 5772, 90], [2957, 5772, 160], [2956, 5776, 0], [2953, 5777, 180]]);
      sceneLater(player, scene, 4, () => {
        fallingRocks(player, scene, [[2950, 5772, 50], [2950, 5775, 90], [2956, 5776, 0]]);
        CameraShake.send(player.getPacketSender(), "atmospheric", 0, 20);
      });
      pauseSceneAction(event, ENTRANCE_VARIANT, 8);
    } else if (stepId === "bxSVrN") {
      // The last rocks answer "Whats happening?!", and it is over 4 ticks on (rsprox 47c392ab 2130-2134, 1636 2151-2155).
      fallingRocks(player, scene, [[2957, 5772, 50], [2953, 5777, 0]]);
      CameraShake.send(player.getPacketSender(), "atmospheric", 0, 5);
      pauseSceneAction(event, ENTRANCE_VARIANT, 4, () => {
        player.getPacketSender().sendCameraReset();
        sceneCamera(player, scene, [2946, 5768, 700], [2953, 5774, 100]);
      });
    } else return false;
    return true;
  }

  function trainingAction(player, scene, event) {
    if (training.get(player) !== scene || player.isRegistered?.() === false) return;
    scene.setSource(CAPTURE_TEMPLATES.findLast(template => template.tick <= 345 + event.tick && template.tick <= 548));
    if (event.origin) {
      for (const actor of scene.getNpcs()) api.removeNpc(actor);
      scene.workoutActors.clear();
    }
    if (event.position) {
      player.setForceMovement(null);
      player.moveTo(scene.sourceTile(...event.position));
    }
    if (event.actor) {
      const cue = event.actor;
      let actor = scene.workoutActors.get(cue.key);
      if (cue.remove && actor) {
        api.removeNpc(actor);
        scene.workoutActors.delete(cue.key);
      } else {
        if (cue.id !== undefined) {
          if (actor) api.removeNpc(actor);
          actor = sceneActor(player, scene, cue.id, ...cue.position, cue.face);
          if (actor) scene.workoutActors.set(cue.key, actor);
        } else if (actor && cue.position) actor.moveTo(scene.sourceTile(...cue.position));
        if (actor && cue.walk) actor.getMovementQueue().addFirstStep(scene.sourceTile(...cue.walk));
        if (actor && cue.animation !== undefined) actor.performAnimation(new Animation(cue.animation));
        if (actor && cue.chat !== undefined) actor.forceChat(cue.chat);
        if (actor && cue.graphic) actor.performGraphic(new Graphic(cue.graphic[0], 0, cue.graphic[1]));
      }
    }
    if (event.cameraReset) player.getPacketSender().sendCameraReset();
    if (event.fade) player.getPacketSender().sendSubInterface(FADE_TARGET_UID, FADE_GROUP, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: event.fade }],
    });
    if (event.clearDialogue) {
      player.getDialogueManager().reset();
      StatementDialogue.send(player, "", false);
    }
    if (event.tileGraphic) {
      const cue = event.tileGraphic, graphic = new Graphic(cue.id);
      graphic.delay = cue.delay;
      player.getPacketSender().sendGraphic(graphic, scene.sourceTile(...cue.position));
    }
    if (event.projectile) {
      const cue = event.projectile;
      player.getPacketSender().sendProjectile(scene.sourceTile(...cue.source), scene.sourceTile(...cue.target),
        0, cue.end, cue.id, cue.startHeight, cue.endHeight, null, cue.start, cue.angle, cue.progress);
    }
    for (const [id, delay] of event.sounds ?? []) player.getPacketSender().sendSound(id, 1, delay);
    if (event.animation !== undefined) {
      const animation = new Animation(event.animation);
      // Animation's numeric priority overload otherwise consumes captured delay 2.
      animation.delay = event.animationDelay ?? 0;
      player.performAnimation(animation);
    }
    if (event.walk) {
      const [x, y, ticks] = event.walk;
      const tile = scene.sourceTile(x, y);
      const start = player.getLocation().clone();
      const dx = tile.getX() - start.getX(), dy = tile.getY() - start.getY();
      const direction = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 1 : 3 : dy > 0 ? 0 : 2;
      TaskManager.submit(landing(new ForceMovementTask(player, ticks, new ForceMovement(
        start, new Location(dx, dy, 0), 0, ticks * 30, direction, 824
      )), player));
    }
    if (event.camera) {
      const [x, y, height, rate, rate2] = event.camera;
      const tile = scene.sourceTile(x, y);
      player.getPacketSender().sendCameraMoveTo(tile.getX(), tile.getY(), height, { rate, rate2 });
    }
    if (event.look) {
      const [x, y, height, rate, rate2] = event.look;
      const tile = scene.sourceTile(x, y);
      player.getPacketSender().sendCameraLookAt(tile.getX(), tile.getY(), height, { rate, rate2 });
    }
    if (event.line !== undefined) {
      const steps = require("../QuestRuntime").loadTranscripts(api)[PAGE].variants["checkal-the-strongman-talking-to-atlas"];
      const line = steps.at(-1).options[0].steps[event.line];
      const text = String(line.text).replaceAll("[strongman/strongwoman]", player.getAppearance?.().isMale?.() === false ? "strongwoman" : "strongman");
      const chain = new DialogueChainBuilder();
      chain.add(new NpcDialogue(0, ATLAS_NPC_ID, text));
      player.getDialogueManager().startDialogues(chain);
      player.getPacketSender().sendInterfaceFlagsRange((231 << 16) | 5, -1, -1, 0);
    }
  }

  /** `pay`: what the session costs, taken as the room opens, so that a start cut short costs nothing; false when it is gone. */
  function startTraining(player, pay) {
    if (training.has(player) || entering.has(player)) return;
    player.getPacketSender().sendInterfaceRemoval();
    enterUnderBlack(player, () => {
      if (pay?.() === false) return false;
      const scene = new TrainingScene(player);
      scene.workoutActors = new Map();
      scene.setSource(CAPTURE_TEMPLATES[0]);
      // Back where the talk was (rsprox 1636 345 -> 565, 47c392ab 673 -> 912, 6e92e721 652 -> 889).
      scene.hallTile = { x: player.getLocation().getX(), y: player.getLocation().getY() };
      training.set(player, scene);
      player.setAttribute(TRAINING_ATTRIBUTE, 1);
      scene.enter(player);
      cutscene(player, true);
      api.emitCustomEvent("music:unlock-track", { player, trackId: WORKOUT_TRACK });
      // The timeline is 1636's, whose room shows a tick after it opens; in revision 243 that is 2 (6e92e721 649 out, 652 the
      // room, 654 the actors and in, 656 first line).
      for (const event of SCENES.workout) {
        if (event.tick === 0) trainingAction(player, scene, event);
        else later(player, event.tick + 1, () => trainingAction(player, scene, event));
      }
      later(player, 207, () => finishTraining(player, scene));
    });
  }

  function finishTraining(player, scene) {
    if (training.get(player) !== scene || player.isRegistered?.() === false) return;
    if (memberState(player, CHECKAL_ATTRIBUTE) < 15) setMemberState(player, CHECKAL_ATTRIBUTE, 15);
    setFlag(player, FLEX_UNLOCKED_ATTRIBUTE, true);
    player.setAttribute(ATLAS_SESSIONS_ATTRIBUTE, Math.min(attrFlag(player, ATLAS_SESSIONS_ATTRIBUTE) + 1, 65536));
    setFlag(player, ATLAS_DECLINED_ATTRIBUTE, false);
    syncVariables(player);
    startTranscript(api, player, ATLAS_NPC_ID, PAGE, "checkal-the-strongman-talking-to-atlas",
      (steps) => steps.at(-1).options[0].steps.slice(7));
  }

  function stopTraining(player, returnToHall) {
    const scene = training.get(player);
    if (!scene) return;
    training.delete(player);
    cutscene(player, false);
    player.setAttribute(TRAINING_ATTRIBUTE, 0);
    player.setForceMovement(null);
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable(false);
    player.getPacketSender().sendCameraReset();
    if (!scene.leavingBlack) player.getPacketSender().closeSubInterface(FADE_TARGET_UID);
    for (const npc of scene.getNpcs()) api.removeNpc(npc);
    if (returnToHall) moveTo(player, scene.hallTile);
    scene.destroy();
  }

  /**
   * The workout's end (rsprox 47c392ab 910-917): out to black behind an empty box, back in the hall at 2, faded in
   * with the chatbox closed at 5, and the overlay gone at 7. The player is held until the hall shows, and its song
   * starts with the fade in (47c392ab 912 -> 915, 6e92e721 889 -> 892).
   */
  function leaveWorkout(player) {
    const scene = training.get(player);
    if (!scene) return;
    player.getDialogueManager().reset();
    player.getPacketSender().withChatboxOwner(scene, () => StatementDialogue.send(player, "", false));
    sceneFade(player, true);
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (training.get(player) !== scene || player.isRegistered?.() === false) return;
      scene.leavingBlack = true;
      player.setAttribute(api.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, true);
      stopTraining(player, true);
      holdPlayer(player, true);
      TaskManager.submit(new CountdownTask(player, 3, () => {
        player.setAttribute(api.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, null);
        holdPlayer(player, false);
        if (player.isRegistered?.() === false) return;
        player.getPacketSender().closeChatboxFor(scene);
        lastFadeIn(player);
      }));
    }));
  }

  function holdPlayer(player, held) {
    player.getMovementQueue().setBlockMovement(held);
    player.setUntargetable(held);
  }

  function handleLine(event) {
    const { player, npcId, text } = event;
    if (typeof text !== "string") return;
    // Live opens her first sandwich talk on the menu, with no greeting (rsprox 47c392ab 1197).
    if (npcId === COOK_NPC_ID && event.playing?.variant === COOK_FIRST_VARIANT && text === COOK_GREETING) {
      event.skip = true;
      return;
    }
    const after = (action) => { event.after = action; };
    const scene = storyScenes.get(player) ?? arenas.get(player);
    const before = (action) => {
      const previous = event.before;
      event.before = () => { previous?.(); action(); };
    };
    if (scene) {
      if (event.step?.presentation === "overhead") { event.skip = true; return; }
      if (HELD_SCENE_LINES.some((start) => text.startsWith(start))) event.holdTicks = SCENE_LINE_HOLD_TICKS;
      const aside = BURNTOF_ASIDES.find(([start]) => text.startsWith(start))?.[1];
      if (aside) before(() => scene.crew?.[0]?.forceChat?.(aside));
      const sound = (id) => player.getPacketSender().sendSound(id, 1, 0);
      if (text.startsWith("Jusht got to plashe")) before(() => sound(4980));
      if (text.startsWith("... little bit of dyn")) before(() => { sound(4990); fuseHiss(player, scene); });
      if (text === "... and there we go!") before(() => sound(4992));
      if (text === "Now we light the fushe!") before(() => sound(4987));
      if (text.startsWith("Everyone'sh ran for cover")) before(() => scene.fuse?.moveTo(scene.sourceTile(3000, 3494)));
      if (text.startsWith("Clock'sh ticking")) before(() => {
        sound(4973);
        scene.fuse?.moveTo(scene.sourceTile(3000, 3493));
        sceneWalk(scene.crew?.[CREW_BURNTOF], scene, [[2997, 3493], [2996, 3492], [2995, 3491], [2994, 3490], [2994, 3489]]);
      });
      if (text === "Right, let's see what hidden surprises you have in store for me.") after(() => {
        sceneCamera(player, scene, null, [2952, 5764, 250, 1, 1]);
        sceneCamera(player, scene, [2954, 5772, 500, 1, 1]);
        sceneRun(player, scene, 2952, 5764, 1);
      });
      if (text === "That would have been nasty.") after(() => sceneLater(player, scene, 1, () => {
        sceneCamera(player, scene, null, [2952, 5766, 250, 1, 1]);
        sceneCamera(player, scene, [2954, 5773, 500, 1, 1]);
        sceneRun(player, scene, 2952, 5766, 2);
      }));
      const disarm = (...sounds) => before(() => {
        player.performAnimation(new Animation(DISARM_SEQ));
        sounds.forEach(sound);
      });
      if (text === "Now to disarm it...") disarm(4982);
      if (text === "Maybe this will work?") disarm(4978);
      if (text === "That got it!") {
        disarm(4991, 4981);
        before(() => {
          for (const wire of scene.tripwires ?? []) ObjectManager.deregister(wire, true);
          scene.tripwires = [];
        });
        // 2051: the main and crew varbits move as this line is continued, before Marley's call.
        after(() => {
          if (quest.getStage(player) === STAGE_RECRUITED) quest.setStage(player, STAGE_GUARDIAN);
          setMainProgress(player, 30);
        });
      }
      if (text.startsWith("Looks like Willow left a bag behind")) before(() => {
        player.setPositionToFace(scene.sourceTile(2950, 5769));
        player.performAnimation(new Animation(BAG_LOOK_SEQ));
      });
      if (text === "You're impressed? There's nothing here but dust and fallen rocks.") before(() => {
        sceneLater(player, scene, 2, () => sceneCamera(player, scene, [2959, 5768, 800, 2, 2]));
      });
      if (text.startsWith("Thrilled?")) before(() => sceneWalk(scene.crew?.[0], scene, [[2949, 5773], [2949, 5774], [2949, 5775]]));
      if (text.startsWith("Of course it's about the money")) before(() => sceneWalk(scene.crew?.[0], scene, [[2950, 5776], [2951, 5777], [2951, 5778]]));
      if (text.startsWith("We're not a team")) before(() => scene.crew?.[0]?.faceTile(scene.sourceTile(2951, 5779)));
      if (text.startsWith("But your usefulness")) before(() => sceneWalk(scene.crew?.[0], scene, [[2951, 5777], [2951, 5776], [2951, 5775]]));
      if (text.startsWith("I can't risk you")) before(() => {
        sceneWalk(scene.crew?.[0], scene, [[2950, 5775]]);
        sceneLater(player, scene, 3, () => sceneWalk(scene.crew?.[0], scene, [[2951, 5775], [2952, 5775], [2953, 5775]]));
      });
      if (text.startsWith("It's not about the money though, right?")) before(() => {
        scene.crew?.[0]?.faceTile(scene.sourceTile(2947, 5775));
        sceneCamera(player, scene, [2952, 5763, 800, 2, 2], [2952, 5773, 70, 1, 1]);
      });
      if (text === "What was that noise?") before(() => {
        scene.crew?.[3]?.faceTile(scene.sourceTile(2953, 5775));
        sceneCamera(player, scene, [2946, 5768, 700, 5, 5], [2953, 5774, 100, 5, 5]);
      });
      if (text === "Uh... it wasn't me!") before(() => {
        scene.crew?.[0]?.faceTile(scene.sourceTile(2953, 5771));
        scene.crew?.[1]?.faceTile(scene.sourceTile(2953, 5775));
        scene.crew?.[2]?.faceTile(scene.sourceTile(2953, 5775));
      });
      if (text.startsWith("Holy Zamorak!")) before(() => scene.crew?.[3]?.faceTile(scene.sourceTile(2952, 5778)));
      // He comes out as this line is continued (rsprox 47c392ab 2274, 1636 2235).
      if (text.startsWith("What was that noise? Please don't be")) after(() => {
        const ramarno = sceneActor(player, scene, NpcIdentifiers.RAMARNO, 2952, 5778);
        sceneLater(player, scene, 1, () => ramarno?.faceTile(scene.sourceTile(2951, 5769)));
      });
      if (text === "What the!") after(() => sceneLater(player, scene, 1, () => {
        sceneCamera(player, scene, [2955, 5772, 450, 2, 2], [2952, 5778, 250, 5, 5]);
      }));
    }
    if (npcId === WILLOW_NPC_ID) {
      if (text === "What happened?" && quest.getStage(player) === STAGE_STARTED && mainProgress(STAGE_STARTED, player) < 7) after(() => setMainProgress(player, 7));
      if (text.startsWith("I have no idea where he is these days") && quest.getStage(player) === STAGE_STARTED) after(() => setMainProgress(player, 10));
      if (text.startsWith("Exactly. So who are you to judge?")) after(() => setMainProgress(player, 25));
    }
    if (npcId === CHECKAL_NPC_ID) {
      if (text.startsWith("If you can survive his rigorous")) after(() => setMemberState(player, CHECKAL_ATTRIBUTE, 5));
      if (text === "Thank you my friend, I will meet you there.") after(() => {
        recruitExit(player, CHECKAL_NPC_ID, "checkal-the-strongman-talking-to-checkal-after-completing-atlas-training", text,
          { attribute: CHECKAL_ATTRIBUTE, recruitTicks: 2, fadeInTicks: 4, lineTicks: 5 });
      });
    }
    if (npcId === ATLAS_NPC_ID && text === "My work is done. Return to Checkal and show him your new-found muscles.") after(() => leaveWorkout(player));
    if (npcId === ATLAS_NPC_ID && text === "That's a lot of money!") after(() => setMemberState(player, CHECKAL_ATTRIBUTE, 10));
    if (text === "I can't believe they ran so quickly. I suppose I should take care of this thing.") after(() => {
      const area = arenas.get(player);
      if (!area || quest.getStage(player) !== STAGE_GUARDIAN) return;
      for (const actor of area.crew ?? []) api.removeNpc(actor);
      if (area.awakening) api.removeNpc(area.awakening);
      // Resume 2165 behind an empty box, the cutscene over 2167, the fight 2170 (rsprox 47c392ab; 1636 2171-2176).
      player.getDialogueManager().reset();
      player.getPacketSender().withChatboxOwner(area, () => StatementDialogue.send(player, "", false));
      sceneLater(player, area, 2, () => {
        player.getPacketSender().sendCameraReset();
        cutscene(player, false);
      });
      sceneLater(player, area, 5, () => {
        storyScenes.delete(player);
        area.sceneHolds = false;
        player.getPacketSender().closeChatboxFor(area);
        player.setAttribute(STORY_SCENE_ATTRIBUTE, 0);
        player.setUntargetable(false);
        player.getMovementQueue().setBlockMovement(false);
        setPillars(area, STRUCTURAL_PILLAR_OBJECT_ID);
        lastFadeIn(player);
        spawnGuardian(player)?.getCombat?.().attack(player);
      });
    });
    if (npcId === MARLEY_NPC_ID) {
      if (text.startsWith("Don't be like that!")) after(() => setMemberState(player, MARLEY_ATTRIBUTE, 5));
      if (text === "Excellent! I'll be on my way then.") after(() => {
        recruitExit(player, MARLEY_NPC_ID, "marley-the-thief-returning-to-marley", text,
          { attribute: MARLEY_ATTRIBUTE, recruitTicks: 3, fadeInTicks: 3, lineTicks: 5 });
      });
      if (memberState(player, MARLEY_ATTRIBUTE) === MARLEY_FED && ["Hey Marley. I've managed to get your Steak sandwich.", "Ah, just in time for my afternoon snack. Pass it over."].includes(text)) event.skip = true;
    }
    // 742: recipe learned as the first recipe line is continued; the second keeps its old hook.
    if (npcId === COOK_NPC_ID && (text.startsWith("To start, you need") || text.startsWith("Then, you take some bread."))) after(() => {
      setFlag(player, COOK_TALKED_ATTRIBUTE, true); setMemberState(player, MARLEY_ATTRIBUTE, 10);
    });
    if (npcId === BURNTOF_NPC_ID || npcId === BURNTOF_2_NPC_ID) {
      if (text === "Are you Burntof?") after(() => {
        setFlag(player, BURNTOF_ASKED_ATTRIBUTE, true); setMemberState(player, BURNTOF_ATTRIBUTE, 5);
      });
      if (text.includes("have the game upshtairs away from everyone.")) after(() => startTranscript(api, player, BURNTOF_NPC_ID, PAGE, "burntof-master-of-explosives-rock-paper-scissors"));
      if (text === "Hmmm... *hic*") after(() => setMemberState(player, BURNTOF_ATTRIBUTE, 15));
      if (text === "Are you okay Burntof? I clearly beat you. Check my hand again.") after(() => {
        setMemberState(player, BURNTOF_ATTRIBUTE, 40); checkAllRecruited(player);
      });
    }
    if (RAMARNO_NPC_IDS.has(npcId) && text === "Bless my beard..." && quest.getStage(player) === STAGE_GUARDIAN_DEAD) after(() => {
      const area = arenas.get(player);
      // Resume 2285, out 2288, back in the ruins with the cutscene over 2290, complete and in 2293 (rsprox 47c392ab;
      // 6e92e721 the same from 2072). The player is held until then; leaving early keeps the ending to do again.
      sceneLater(player, area, 3, () => sceneFade(player, true));
      TaskManager.submit(new CountdownTask(player, 5, () => {
        if (quest.getStage(player) !== STAGE_GUARDIAN_DEAD || player.getPrivateArea() !== area) return;
        if (area) area.sceneHolds = false; // held and black until the reward, below
        moveTo(player, ENDING_TILE);
        area?.destroy();
        cutscene(player, false);
        player.getPacketSender().sendCameraReset();
        holdPlayer(player, true);
        TaskManager.submit(new CountdownTask(player, 3, () => {
          holdPlayer(player, false);
          if (player.isRegistered?.() === false || quest.getStage(player) !== STAGE_GUARDIAN_DEAD) return;
          lastFadeIn(player);
          quest.complete(player);
        }));
      }));
    });
    // 3169: 12068 goes from 1 (moved to the workshop) to 2 once he has explained the barronite errand.
    if (RAMARNO_NPC_IDS.has(npcId) && text.startsWith("So I find barronite in the ruins")) after(() => {
      player.setAttribute(MET_RAMARNO_ATTRIBUTE, 2);
      syncVariables(player);
    });
    if (RAMARNO_NPC_IDS.has(npcId) && text.startsWith("The player will automatically speak")) {
      event.skip = true;
      return;
    }
    if (npcId === ATLAS_NPC_ID && text.includes("[times done]")) {
      event.text = text.replace("[times done]", String(attrFlag(player, ATLAS_SESSIONS_ATTRIBUTE)));
    }
    // Burntof's RPS lines carry "[chosen sign]"-style blanks; fill them too.
    event.text = fillRpsSigns(player, event.text);
  }

  function fillRpsSigns(player, text) {
    const pick = rpsPicks.get(player) ?? "Rock";
    // The first/last rounds show the winning sign; the second shows the losing sign.
    const burntofs = BEATS[pick];
    return String(text)
      .replace(/\[winning sign\]/g, BEATS[pick].toLowerCase())
      .replace(/\[losing sign\]/g, LOSES[pick].toLowerCase())
      .replace(/\[chosen sign\]/g, pick.toLowerCase())
      .replace(/\[sign that gets beaten by Burntof's\]/g, LOSES[LOSES[pick]].toLowerCase())
      .replace(/\[sign that beats Burntof's\]/g, BEATS[burntofs].toLowerCase());
  }

  /** Fires for every quest step, scoped by the step ids on this quest's page. */
  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (stepId === "below-ice-mountain:statement") {
      event.handled = true; event.box = { statement: true }; return;
    }
    if (stepId === "below-ice-mountain:coins-found") {
      event.handled = true; event.box = { items: [COINS_PILE_OBJ_ID] }; return;
    }
    if (stepId === "below-ice-mountain:drink") {
      event.handled = true; event.box = { items: [event.step.itemId] }; return;
    }
    if (stepId === MARLEY_EATS_STEP) {
      // 826-832: Marley eats three bites behind a blank box, then speaks.
      const marley = event.npc;
      const bite = () => {
        marley?.performAnimation?.(new Animation(MARLEY_EAT_SEQ));
        player.getPacketSender().sendSound(MARLEY_EAT_SOUND, 1, 0);
      };
      bite();
      TaskManager.submit(new CountdownTask(player, 2, bite));
      TaskManager.submit(new CountdownTask(player, 4, bite));
      const resume = pauseSceneAction(event, "marley-the-thief-returning-to-marley", 6,
        () => marleyMeals.delete(player), [], ACTION_MARLEY_HANDOVER);
      marleyMeals.set(player, resume);
      return;
    }
    if (stepId === BAG_WALK_STEP) {
      // 2218 walk to the bag (four tiles), 2224 "Hmm...", the rummage and its statement.
      const area = arenas.get(player);
      if (area) {
        sceneRun(player, area, 2951, 5769, 4);
        sceneLater(player, area, 5, () => player.setPositionToFace(area.sourceTile(2950, 5769)));
      }
      pauseSceneAction(event, "finishing-up", 6, () => {
        player.forceChat?.("Hmm...");
        player.performAnimation(new Animation(BAG_RUMMAGE_SEQ));
      }, [BAG_RUMMAGE_MESSAGE, BAG_PICKUP_ACTION, BAG_COINS_MESSAGE], ACTION_BAG_RUMMAGE);
      return;
    }
    if (stepId === BAG_PICKUP_STEP) {
      // 2225 continue, 2226 pick-up, 2228 the coin box.
      TaskManager.submit(new CountdownTask(player, 1, () => player.performAnimation(new Animation(BAG_PICKUP_SEQ))));
      pauseSceneAction(event, "finishing-up", 3, null, [BAG_COINS_MESSAGE], ACTION_BAG_RUMMAGE);
      return;
    }
    if (stepId === "below-ice-mountain:sandwich") {
      event.handled = true; event.box = { items: [STEAK_SANDWICH_ITEM_ID] }; return;
    }
    if (typeof stepId !== "string" || !DIALOGUE_STEP_IDS.has(stepId)) return;
    if (stepId === ACTION_CHECKAL_FLEX || stepId === ACTION_CHECKAL_FLEX_AGAIN) {
      if (npcId !== CHECKAL_NPC_ID || memberState(player, CHECKAL_ATTRIBUTE) < 15) return;
      event.handled = true;
      event.end = true;
      setMemberState(player, CHECKAL_ATTRIBUTE, 20);
      setFlag(player, CHECKAL_PROMPT_ATTRIBUTE, true);
      statement(player, "Show your strength by <col=ef1020>flexing</col> your muscles.");
      return;
    }
    if (stepId === ACTION_TRAIN_START) {
      event.handled = true;
      startTraining(player);
      return;
    }
    if (stepId === ACTION_FLEX_UNLOCK) {
      event.handled = true;
      setFlag(player, FLEX_UNLOCKED_ATTRIBUTE, true);
      syncVariables(player);
      player.performAnimation(new Animation(FLEX_ANIMATION_ID));
      // 555 flex, 561 the unlock statement.
      pauseSceneAction(event, "checkal-the-strongman-talking-to-atlas", 6, null,
        [{ type: "message", text: "You have unlocked the <col=ef1020>flex</col> emote!", id: "below-ice-mountain:statement" }]);
      return;
    }
    if (stepId === ACTION_TRAIN_END) {
      event.handled = true;
      return;
    }
    if (stepId === ACTION_ATLAS_PAY_PROMPT || stepId === ACTION_ATLAS_PAY_PROMPT_2 || ATLAS_POST_PAYMENT_PROMPTS.has(stepId)) {
      event.handled = true; // The following Yes/No menu is the real prompt.
      return;
    }
    if (stepId === ACTION_ATLAS_REPLAY_TRAINING || stepId === ACTION_ATLAS_POST_REPLAY_TRAINING) {
      event.handled = true;
      if (training.has(player) || !held(player, COINS_ITEM_ID, 25000)) return;
      startTraining(player, () => {
        if (!held(player, COINS_ITEM_ID, 25000)) return false;
        player.getInventory().deleteNumber(COINS_ITEM_ID, 25000);
        // Leagues IV's "Pay Atlas to re-train you".
        api.emitCustomEvent("league:complete-task", { player, id: "pay-atlas-to-re-train-you" });
      });
      return;
    }
    if (stepId === ACTION_BURNTOF_DRINK || stepId === ACTION_BURNTOF_DRINK_AGAIN) {
      if (npcId !== BURNTOF_NPC_ID && npcId !== BURNTOF_2_NPC_ID) return;
      event.handled = true;
      const drink = takeAlcohol(player);
      if (!drink) { event.end = true; return; }
      setMemberState(player, BURNTOF_ATTRIBUTE, 10);
      startTranscript(api, player, BURNTOF_NPC_ID, PAGE, "burntof-master-of-explosives-talking-to-burntof", (steps) => {
        const tail = sceneTail(steps, ACTION_BURNTOF_DRINK);
        const remark = drink === DWARVEN_STOUT_ITEM_ID ? "Ah! A [lad/lass] of fhine taste *hic*. I love Dwarven shtout!"
          : drink === WIZARDS_MIND_BOMB_ITEM_ID ? "No messhing around with you! Only the strong stuff, I like it!" : "That'sh good shtuff.";
        return [{ type: "message", text: "You give Burntof the drink.", id: "below-ice-mountain:drink", itemId: drink }, { ...tail[0], text: remark }, ...tail.slice(1)];
      });
      return;
    }
    if (stepId === ACTION_RPS_START) {
      startRpsScene(event);
      return;
    }
    if (stepId === ACTION_RPS_TINA) {
      const scene = storyScenes.get(player);
      if (scene) {
        const tina = sceneActor(player, scene, NpcIdentifiers.TINA_2, 2956, 3373);
        tina?.getMovementQueue?.().addFirstStep(scene.sourceTile(2955, 3373));
        tina?.getMovementQueue?.().addSteps(scene.sourceTile(2955, 3371));
        tina?.getMovementQueue?.().addSteps(scene.sourceTile(2956, 3371));
        sceneLater(player, scene, 7, () => {
          scene.burntof?.faceTile(scene.sourceTile(2956, 3371));
          tina?.faceTile(scene.sourceTile(2956, 3370));
        });
      }
      pauseSceneAction(event, "burntof-master-of-explosives-rock-paper-scissors", 8);
      return;
    }
    if (stepId === ACTION_RPS_ROUND_1 || stepId === ACTION_RPS_ROUND_2 || stepId === ACTION_RPS_ROUND_3 || stepId === ACTION_RPS_CHEAT) {
      const scene = storyScenes.get(player);
      if (stepId !== ACTION_RPS_CHEAT) { // The cheat itself plays nothing (956).
        player.performAnimation(new Animation(8928));
        player.forceChat?.("Rock, paper, scissors!");
        scene?.burntof?.performAnimation?.(new Animation(8921));
        scene?.burntof?.forceChat?.("Rock, paper, uhm... scissors!");
      }
      const message = { type: "message", text: fillRpsSigns(player, event.text ?? ""), id: "below-ice-mountain:statement" };
      pauseSceneAction(event, "burntof-master-of-explosives-rock-paper-scissors", stepId === ACTION_RPS_CHEAT ? 2 : 5, null, [message]);
      return;
    }
    if (stepId === ACTION_RPS_END) {
      const scene = storyScenes.get(player);
      player.getPacketSender().sendSound(2401, 1, 0); // 976: Burntof drinks.
      // 976 departure, 979 out, 981 back in the inn with the cutscene over, 984 in and final line (47c392ab 1680-1688).
      event.handled = true;
      if (!scene) return;
      player.getDialogueManager().reset();
      player.getPacketSender().withChatboxOwner(scene, () => StatementDialogue.send(player, "", false));
      sceneLater(player, scene, 3, () => sceneFade(player, true));
      sceneLater(player, scene, 5, () => {
        scene.leavingBlack = true;
        endStoryScene(player, { x: 2956, y: 3368 });
        holdPlayer(player, true);
        TaskManager.submit(new CountdownTask(player, 3, () => {
          holdPlayer(player, false);
          if (player.isRegistered?.() === false) return;
          player.getPacketSender().closeChatboxFor(scene);
          lastFadeIn(player);
          startTranscript(api, player, npcId, PAGE, "burntof-master-of-explosives-rock-paper-scissors", (steps) => sceneTail(steps, ACTION_RPS_END) ?? []);
        }));
      });
      return;
    }
    if (stepId === ACTION_MARLEY_HANDOVER) {
      if (npcId !== MARLEY_NPC_ID) return;
      event.handled = true;
      // Restarting the conversation runs this action again even when the offer lines were skipped.
      if (memberState(player, MARLEY_ATTRIBUTE) >= MARLEY_FED) return;
      if (held(player, STEAK_SANDWICH_ITEM_ID)) {
        player.getInventory().deleteNumber(STEAK_SANDWICH_ITEM_ID, 1);
        setMemberState(player, MARLEY_ATTRIBUTE, MARLEY_FED);
        event.steps = [{ type: "message", text: "You give the steak sandwich to Marley.", id: "below-ice-mountain:sandwich" }, { type: "action", id: MARLEY_EATS_STEP }];
      }
      return;
    }
    if (stepId === ACTION_CUTSCENE_BEGIN) {
      startEntranceScene(event);
      return;
    }
    if (handleEntranceSceneAction(event)) return;
    if (stepId === ACTION_CUTSCENE_INSIDE) {
      const old = storyScenes.get(player);
      if (quest.getStage(player) === STAGE_RECRUITED) quest.setStage(player, STAGE_GUARDIAN);
      setMainProgress(player, 30);
      // 1829 out, 1831 the hall, 1832 the crew, 1834 in, 1836 first line (rsprox 6e92e721; 1636 the same from 2052).
      openNextRoom(event, old ?? null, () => {
        storyScenes.delete(player);
        if (old) old.leavingBlack = true;
        player.setNpcTransformationId?.(-1);
        const arena = enterArena(player);
        arena.musicTracks = entranceTracks(player);
        arena.sceneHolds = true;
        setPillars(arena, SCENE_PILLAR_OBJECT_ID);
        storyScenes.set(player, arena);
        old?.destroy();
        player.moveTo(arena.sourceTile(2953, 5769));
        sceneLater(player, arena, 1, () => {
          arena.guardianRubble = sceneActor(player, arena, NpcIdentifiers.COL_00FFFF_RUBBLE_COL, 2952, 5778, 6); // until it wakes: 47c392ab 2017 to 2138
          arena.crew = [sceneActor(player, arena, NpcIdentifiers.BURNTOF_3, 2950, 5772, 7), sceneActor(player, arena, NpcIdentifiers.CHECKAL_2, 2956, 5770, 3),
            sceneActor(player, arena, NpcIdentifiers.MARLEY_2, 2952, 5772, 7), sceneActor(player, arena, NpcIdentifiers.WILLOW_2, 2953, 5771, 6)];
          arena.crew.forEach((actor, index) => actor?.faceTile(arena.sourceTile(2953, index === 1 ? 5771 : 5770)));
          player.setPositionToFace(arena.sourceTile(2953, 5771));
          sceneCamera(player, arena, [2952, 5761, 200], [2952, 5768, 50]);
          api.emitCustomEvent("music:unlock-track", { player, trackId: 691 });
          arena.musicTracks = null;
        });
        sceneLater(player, arena, 3, () => {
          sceneCamera(player, arena, [2952, 5763, 800, 2, 2], [2952, 5771, 50, 1, 1]);
          sceneFade(player, false);
        });
        resumeTalk(event, ENTRANCE_VARIANT, 5);
      });
      return;
    }
    if (stepId === ACTION_GUARDIAN_WAKES) {
      event.handled = true;
      const area = arenas.get(player);
      if (area) {
        if (area.guardianRubble) api.removeNpc(area.guardianRubble);
        area.awakening = sceneActor(player, area, NpcIdentifiers.ANCIENT_GUARDIAN_2, 2952, 5778);
        area.awakening?.performAnimation?.(new Animation(8944));
        area.awakening?.faceTile(area.sourceTile(2953, 5769));
        sceneCamera(player, area, [2948, 5771, 700, 1, 1], [2953, 5778, 100, 1, 1]);
        CameraShake.send(player.getPacketSender(), "atmospheric", 0, 5);
        sceneLater(player, area, 2, () => {
          player.getPacketSender().sendCameraReset();
          sceneCamera(player, area, [2948, 5771, 700], [2952, 5778, 150, 2, 2]);
        });
        player.getPacketSender().sendSound(4972, 1, 0);
      }
      setMainProgress(player, 35);
      if (!area) spawnGuardian(player);
      pauseSceneAction(event, ENTRANCE_VARIANT, 5);
      return;
    }
    if (stepId === ACTION_CUTSCENE_END) {
      sceneFade(player, true, 15); // 2167 out, 2169 line; its Continue starts combat at +5.
      pauseSceneAction(event, ENTRANCE_VARIANT, 2);
      return;
    }
    if (stepId === ACTION_BAG_RUMMAGE) {
      event.handled = true;
      if (quest.getStage(player) === STAGE_GUARDIAN_DEAD) {
        setFlag(player, REWARD_PENDING_ATTRIBUTE, true);
        const area = arenas.get(player);
      if (area) {
        sceneCamera(player, area, [2955, 5772, 450, 2, 2], [2951, 5769, 300, 2, 2]);
      }
        event.steps = [{ type: "action", id: BAG_WALK_STEP }, BAG_RUMMAGE_MESSAGE, BAG_PICKUP_ACTION, BAG_COINS_MESSAGE];
      }
      return;
    }
    if (stepId === ACTION_DOORS_OPEN) {
      event.handled = true;
      const area = arenas.get(player);
      if (area) {
        sourceObject(player, area, ObjectIdentifiers.BIG_DOOR_5, 2951, 5780);
        sourceObject(player, area, ObjectIdentifiers.BIG_DOOR_6, 2954, 5780);
        player.setPositionToFace(area.sourceTile(2952, 5778));
      }
      CameraShake.send(player.getPacketSender(), "atmospheric", 0, 15);
      sceneLater(player, area, 3, () => {
        player.getPacketSender().sendCameraReset();
        sceneCamera(player, area, [2955, 5772, 450], [2951, 5769, 300]);
      });
      player.getPacketSender().sendSound(67, 1, 0);
      player.getPacketSender().sendSound(4994, 1, 0);
      pauseSceneAction(event, "finishing-up", 3);
      return;
    }
    if (stepId === ACTION_RAMARNO_DEPARTS) {
      event.handled = true;
      sceneFade(player, true);
      event.steps = [{ type: "message", text: "Ramarno departs for his workshop.", id: "below-ice-mountain:statement" }];
      TaskManager.submit(new CountdownTask(player, 3, () => {
        if (player.isRegistered?.() === false) return;
        setFlag(player, MET_RAMARNO_ATTRIBUTE, true);
        syncVariables(player);
        sceneFade(player, false);
      })); // 2283 departure/out, 2286 workshop morph/in.
      return;
    }
    if (BRANCH_CONTINUE_IDS.has(stepId)) {
      // A wiki "unavailable" marker mid-scene (the entrance cutscene's, the bag's, the
      // cook's): let the branch carry on instead of closing.
      event.handled = true;
      return;
    }
  }

  // ==========================================================================
  // World: NPC/object spawns and the Guardian fight
  // ==========================================================================

  class GuardianArena extends TemplatedInstanceArea {
    constructor(owner) {
      super(13, 13);
      this.owner = owner;
      setSceneTemplate(this, CAPTURE_TEMPLATES.find(template => template.tick === 2054));
      this.mined = new Set();
    }
    getName() { return "Below Ice Mountain"; }
    contains(location) {
      // Retain the original three-by-three chunk playable room; template holes also stay blocked.
      const x = location.getX() - this.getBaseX() - 40, y = location.getY() - this.getBaseY() - 40;
      return x >= 0 && x < 24 && y >= 0 && y < 24 && location.getZ() >= 0 && location.getZ() < 4;
    }
    sourceTile(x, y) { return sourceSceneTile(this, x, y); }
    getMusicTracks() { return this.musicTracks ?? null; }
    // The tabs are back three ticks before the fight, and the player held: leaving then would keep the hold and the black.
    canTeleport() { return storyScenes.get(this.owner) === this ? false : null; }
    canAttack(attacker, target) {
      return (attacker === this.owner && target === guardians.get(this.owner))
        || (target === this.owner && attacker === guardians.get(this.owner));
    }
    postLeave(actor, logout) {
      super.postLeave(actor, logout);
      if (actor === this.owner) {
        const npc = guardians.get(actor);
        if (npc) api.removeNpc(npc);
        guardians.delete(actor);
        arenas.delete(actor);
        mining.delete(actor);
        cutscene(actor, false);
        if (storyScenes.get(actor) === this) storyScenes.delete(actor); // else a later logout sends them to the entrance
        // Out in the middle of a scene (a death, a teleport under way as the Guardian fell): its next step no longer comes.
        if (this.sceneHolds) {
          dropScene(actor, logout);
          holdPlayer(actor, false);
          const sender = actor.getPacketSender(), fade = fadeMounts.get(actor);
          sender.closeChatboxFor(this);
          if (fade) sender.closeSubInterfaceMount(fade);
        }
      }
    }
  }

  function enterArena(player) {
    let area = arenas.get(player);
    if (!area || area.isDestroyed()) {
      area = new GuardianArena(player);
      area.sceneHolds = quest.getStage(player) === STAGE_GUARDIAN_DEAD; // back for the finish: its shots and fade end as they leave
      arenas.set(player, area);
      setPillars(area, quest.getStage(player) === STAGE_GUARDIAN ? STRUCTURAL_PILLAR_OBJECT_ID : SCENE_PILLAR_OBJECT_ID);
    }
    area.enter(player);
    player.moveTo(area.sourceTile(RUINS_ARRIVAL_TILE.x, RUINS_ARRIVAL_TILE.y));
    return area;
  }

  /** The pillars can be mined only during the fight: the scenes before and after it have whole ones without the option. */
  function setPillars(area, objectId) {
    for (const object of [...area.getObjects()]) {
      if (PILLAR_OBJECT_IDS.has(object.getId())) ObjectManager.deregister(object, true);
    }
    for (const tile of PILLAR_TILES) ObjectManager.register(new GameObject(
      objectId, area.sourceTile(tile.x, tile.y), 10, tile.face, area
    ), true);
  }

  function spawnGuardian(player) {
    const existing = guardians.get(player);
    if (existing && existing.isRegistered?.() !== false) return existing;
    const area = arenas.get(player) ?? enterArena(player);
    const tile = area.sourceTile(2952, 5778);
    const npc = api.spawnNpc({ id: ANCIENT_GUARDIAN_NPC_ID,
      x: tile.getX(), y: tile.getY(), z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (npc) {
      npc.setFlag("combat:no-regen");
      area.add(npc);
      guardians.set(player, npc);
    }
    return npc;
  }

  function positionForFinishingScene(player, area) {
    player.moveTo(area.sourceTile(2952, 5773));
    player.setPositionToFace(area.sourceTile(2952, 5774));
    player.performAnimation(new Animation(-1));
  }

  function defeatGuardian(player) {
    if (quest.getStage(player) !== STAGE_GUARDIAN) return;
    quest.setStage(player, STAGE_GUARDIAN_DEAD);
    guardians.delete(player);
    player.getCombat?.().reset();
    player.getMovementQueue().setBlockMovement(true);
    player.setUntargetable(true);
    const area = arenas.get(player);
    if (area) area.sceneHolds = true;
    transitionFade(player, area, 7, 1); // 2197 death, 2198 out, 2204 in, 2206 first line.
    sceneLater(player, area, 6, () => {
      positionForFinishingScene(player, area);
      cutscene(player, true);
      player.getPacketSender().sendCameraReset();
    });
    sceneLater(player, area, 7, () => {
      setPillars(area, SCENE_PILLAR_OBJECT_ID);
      sceneCamera(player, area, [2957, 5777, 450], [2952, 5773, 300]);
    });
    TaskManager.submit(new CountdownTask(player, 9, () => {
      if (quest.getStage(player) === STAGE_GUARDIAN_DEAD && player.getPrivateArea() === area) {
        startTranscript(api, player, RAMARNO_NPC_ID, PAGE, "finishing-up");
      }
    }));
  }

  function handleNpcDeath(event) {
    if (event.npcId !== ANCIENT_GUARDIAN_NPC_ID) return;
    const player = event.killer?.isPlayer?.() ? event.killer : null;
    if (!player || guardians.get(player) !== event.npc) return;
    defeatGuardian(player);
  }

  // Talk-to at 1342, 1344 and 1346 in 47c392ab leaves the blank box up until 1347; at 671 and 673, in the black before a
  // scene's room, it goes unanswered too (also 1572 to 1574, 1830 and 1832).
  function protectSceneBox(input) {
    const { player, packet } = input;
    const waits = entering.has(player);
    if (!waits && !marleyMeals.get(player)?.isRunning()) return;
    let index;
    if (packet.type === "npc_option" && packet.clickType === 1) index = packet.index;
    else if (packet.type === "item_on_npc") index = packet.targetIndex;
    else if (packet.type === "inventory_use_on" && packet.target.kind === "npc") index = packet.target.id;
    else return;
    if (waits || api.core.World.getNpcs().get(index)?.getContentId(player) === MARLEY_NPC_ID) input.handled = true;
  }

  function handlePlayerLogout({ player }) {
    marleyMeals.delete(player);
    entering.delete(player);
    inCutscene.delete(player); // a new login starts with the client's own state
    const npc = guardians.get(player);
    if (npc) {
      guardians.delete(player);
      api.removeNpc(npc);
    }
    // Before the arena goes, which forgets its scene.
    const scene = storyScenes.get(player);
    if (scene) endStoryScene(player, attrFlag(player, STORY_SCENE_ATTRIBUTE) === 1 ? { x: 2956, y: 3368 } : ENTRANCE_ARRIVAL_TILE);
    const arena = arenas.get(player);
    arenas.delete(player);
    arena?.destroy();
    stopTraining(player, true);
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function handleEntrance(event) {
    if (event.objectId !== RUINS_ENTRANCE_OBJECT_ID && event.objectId !== RUINS_ENTRANCE_BASE_OBJECT_ID) return;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_RECRUITED) {
      event.handled = true;
      player.sendMessage("The way is blocked.");
      return;
    }
    event.handled = true;
    if (stage === STAGE_RECRUITED) {
      startTranscript(api, player, WILLOW_NPC_ID, PAGE, "the-ruins-of-camdozaal-talking-to-willow");
      return;
    }
    if (stage >= STAGE_COMPLETE) {
      moveTo(player, { x: 2952, y: 5762 });
      return;
    }
    enterArena(player);
    if (stage === STAGE_GUARDIAN) {
      player.setAttribute(PILLARS_MINED_ATTRIBUTE, 0);
      spawnGuardian(player)?.getCombat?.().attack(player);
    }
  }

  function handleExit(event) {
    if (event.objectId !== RUINS_EXIT_OBJECT_ID) return;
    event.handled = true;
    moveTo(event.player, ENTRANCE_ARRIVAL_TILE);
  }

  function handleObjectInteraction(event) {
    if (event.clickType !== 1) return; // op 1: Enter / Exit / Mine; leave Examine alone
    if (event.objectId === RUINS_ENTRANCE_OBJECT_ID || event.objectId === RUINS_ENTRANCE_BASE_OBJECT_ID) return handleEntrance(event);
    if (event.objectId === RUINS_EXIT_OBJECT_ID) return handleExit(event);
    if (event.objectId === STRUCTURAL_PILLAR_OBJECT_ID) return handlePillarMine(event);
  }

  function handleWillowsBag(event) {
    if (event.objectId !== WILLOWS_BAG_OBJECT_ID || quest.getStage(event.player) !== STAGE_GUARDIAN_DEAD) {
      return;
    }
    event.handled = true;
    const area = arenas.get(event.player);
    if (area && event.player.getPrivateArea() === area) positionForFinishingScene(event.player, area);
    startTranscript(api, event.player, RAMARNO_NPC_ID, PAGE, "finishing-up");
  }

  /**
   * Live's cutscene client state around each of the quest's four scenes (local 1001343: the workout
   * 837-1068, rock-paper-scissors 2038-2174, the entrance to the crew fleeing 2335-2782 and the
   * finish 2876-2939): cutscene_status, the minimap off, NPC menus hidden and the side tabs closed,
   * all back as the scene ends.
   */
  const FOV_CLAMP_VARBIT = 4606, DRAW_DISTANCE_OVERRIDE_VARBIT = 18141;
  const AREA_SOUNDS_OVERRIDE_VARP = 5588, AREA_SOUNDS_VOLUME_VARP = 5589, SCRIPT_SET_DRAW_DISTANCE = 6021;
  const inCutscene = new WeakSet();
  function cutscene(player, on) {
    if (on === inCutscene.has(player)) return;
    if (on) inCutscene.add(player);
    else inCutscene.delete(player);
    setCutsceneInterface(player, on);
    // Its view goes with it (rsprox 47c392ab 673 and 912, 1574 and 1685, 1832 and 2167, 2231 and 2290).
    player.getPacketSender().sendVarbit(FOV_CLAMP_VARBIT, on ? 1 : 0).sendVarbit(DRAW_DISTANCE_OVERRIDE_VARBIT, on ? 1 : 0)
      .sendConfig(AREA_SOUNDS_VOLUME_VARP, on ? 25 : 0).sendConfig(AREA_SOUNDS_OVERRIDE_VARP, on ? 1 : 0)
      .sendInterfaceScript(SCRIPT_SET_DRAW_DISTANCE);
  }

  function later(player, ticks, action) {
    TaskManager.submit(new CountdownTask(player, ticks, action));
  }

  function guardianAlive(guardian) {
    return Boolean(guardian) && guardian.isRegistered?.() !== false && guardian.getHitpoints() > 0
      && guardian.isDyingFunction?.() !== true;
  }

  /**
   * Mining a structural pillar, as local 1001343 recorded it (ticks 2793-2877, four pillars and
   * five interrupted or retried swings): the click sends the spam message and the pickaxe swing,
   * and the pillar comes down 1, 2, 3 and 2 ticks later. Walking off stops it.
   */
  function handlePillarMine(event) {
    if (event.objectId !== STRUCTURAL_PILLAR_OBJECT_ID) return;
    const { player } = event;
    if (quest.getStage(player) !== STAGE_GUARDIAN) return;
    event.handled = true;
    const area = arenas.get(player);
    if (!area || player.getPrivateArea() !== area) return;
    const location = event.object?.getLocation() ?? new Location(event.location.x, event.location.y, 0);
    const index = PILLAR_TILES.findIndex((tile) => area.sourceTile(tile.x, tile.y).equals(location));
    if (index < 0 || area.mined.has(index)) return;
    // Wiki (Structural pillar): Mining 10, boostable (Below Ice Mountain, requirements).
    if (player.getSkillManager().getCurrentLevel(Skill.MINING) < 10) {
      player.sendMessage("You need a Mining level of at least 10 to mine this rock.");
      return;
    }
    const request = { player, pickaxe: null };
    api.emitCustomEvent("mining:best-pickaxe", request);
    if (!request.pickaxe) {
      player.sendMessage("You don't have a pickaxe which you can use.");
      return;
    }
    const key = {};
    mining.set(player, key);
    const from = player.getLocation();
    const canSwing = () => {
      const again = { player, pickaxe: null };
      api.emitCustomEvent("mining:best-pickaxe", again);
      return Boolean(again.pickaxe) && player.getSkillManager().getCurrentLevel(Skill.MINING) >= 10;
    };
    const still = () => mining.get(player) === key && player.isRegistered?.() !== false
      && player.getPrivateArea() === area && quest.getStage(player) === STAGE_GUARDIAN
      && !area.mined.has(index) && player.getLocation().equals(from) && canSwing();
    player.sendMessage(PILLAR_SWING_MESSAGE);
    player.performAnimation(request.pickaxe.animation);
    const swing = () => later(player, 1, () => {
      if (!still()) {
        if (mining.get(player) === key) mining.delete(player);
        return;
      }
      if (Math.random() >= PILLAR_COLLAPSE_CHANCE) return swing();
      mining.delete(player);
      collapsePillar(player, area, index, location);
    });
    swing();
  }

  /**
   * One pillar coming down onto the Guardian (local 1001343, ticks 2805, 2825, 2845 and 2862): on
   * that tick the swing stops, the pillar becomes the mined loc, the Mining XP drops, rocks fall on
   * the Guardian (rockfall 60, area sound 1384) and the camera shakes; a tick later it growls, a
   * tick after that the rocks hit it as someone else's damage (splat 17, area sound 4971), and the
   * camera resets six ticks after the fall. The killing pillar's damage goes through the Guardian's
   * ordinary death, as the combat route's does.
   */
  function collapsePillar(player, area, index, location) {
    area.mined.add(index);
    player.performAnimation(new Animation(-1));
    const pillar = area.getObjects().find((object) => object.getId() === STRUCTURAL_PILLAR_OBJECT_ID && object.getLocation().equals(location));
    if (pillar) ObjectManager.deregister(pillar, true);
    ObjectManager.register(new GameObject(BROKEN_PILLAR_OBJECT_ID, location, 10, PILLAR_TILES[index].face, area), true);
    // Wiki (Structural pillar): 10 Mining XP per pillar.
    player.getSkillManager().addExperiences(Skill.MINING, PILLAR_MINING_XP);
    const sender = player.getPacketSender();
    for (let axis = 0; axis < 3; axis++) {
      CameraShake.send(sender, "atmospheric", axis, PILLAR_SHAKE_MIN + Math.floor(Math.random() * (PILLAR_SHAKE_MAX - PILLAR_SHAKE_MIN + 1)));
    }
    later(player, PILLAR_CAMERA_RESET_TICKS, () => {
      if (player.isRegistered?.() !== false && player.getPrivateArea() === area) sender.sendCameraReset();
    });
    const guardian = guardians.get(player);
    if (!guardianAlive(guardian)) return;
    const at = (npc) => npc.getLocation();
    guardian.performGraphic(Graphic.delayed(ROCK_FALL_GRAPHIC_ID, 20, 10));
    sender.sendAreaSound(PILLAR_ROCKFALL_SOUND, at(guardian).getX(), at(guardian).getY(), at(guardian).getZ(), 1, 35, 10);
    later(player, 1, () => { if (guardianAlive(guardian)) guardian.forceChat("Grrr!"); });
    later(player, 2, () => {
      if (!guardianAlive(guardian) || guardians.get(player) !== guardian) return;
      const damage = Math.min(guardian.getHitpoints(), area.mined.size >= PILLAR_TILES.length
        ? guardian.getHitpoints()
        : PILLAR_DAMAGE_MIN + Math.floor(Math.random() * (PILLAR_DAMAGE_MAX - PILLAR_DAMAGE_MIN + 1)));
      player.getPacketSender().sendAreaSound(GUARDIAN_HIT_SOUND, at(guardian).getX(), at(guardian).getY(), at(guardian).getZ(), 1, 0, 10);
      // The miner is credited so the Guardian's own death reaches handleNpcDeath; the splat stays
      // the "other" type live shows, as the damage has no source.
      guardian.getCombat().addDamage(player, damage);
      guardian.addTickHit(new HitDamage(damage, HitMask.RED));
      guardian.setHitpoints(guardian.getHitpoints() - damage);
    });
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function knowsSandwich(player) {
    return quest.isComplete(player) || memberState(player, MARLEY_ATTRIBUTE) >= 10;
  }

  const sandwiches = createSandwiches({
    core: api.core, knows: knowsSandwich, onMade: (player) => setFlag(player, SANDWICH_MADE_ATTRIBUTE, true),
  });

  function handleKnifeSandwich(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (!knowsSandwich(player)) return false;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(KNIFE_ITEM_ID) || !pair.has(BREAD_ITEM_ID) && !pair.has(COOKED_MEAT_ITEM_ID)) return false;
    if (!held(player, KNIFE_ITEM_ID)) return false;
    event.handled = true;
    const selected = { [usedItemId]: event.usedItemSlot, [usedWithItemId]: event.usedWithItemSlot };
    if (pair.has(COOKED_MEAT_ITEM_ID)) {
      sandwiches.make(player, selected);
      return true;
    }
    if (!held(player, BREAD_ITEM_ID)) return true;
    // Breadcrumbs exist only for Pirate Pete's fishcake. Without them there is nothing to choose,
    // and live makes the sandwich at once (local 1001343, tick 1435); 1636, mid-way through Pirate
    // Pete, gets the make menu with both.
    const breadcrumbs = { player, available: false };
    api.emitCustomEvent("recipe-for-disaster:breadcrumbs", breadcrumbs);
    if (!breadcrumbs.available) {
      if (!held(player, COOKED_MEAT_ITEM_ID)) {
        event.handled = false; // nothing to make: the ordinary knife-on-bread answer stands
        return false;
      }
      sandwiches.make(player, selected);
      return true;
    }
    // Bread used on the knife preserves its ordinary breadcrumbs action.
    if (usedItemId === BREAD_ITEM_ID) {
      sandwiches.makeBreadcrumbs(player, selected, 1);
      return true;
    }
    player.getPacketSender().sendCreationMenu(new CreationMenu("How many do you wish to make?",
      [ItemIdentifiers.BREADCRUMBS, STEAK_SANDWICH_ITEM_ID], {
        execute(itemId, amount) {
          if (itemId === STEAK_SANDWICH_ITEM_ID) sandwiches.make(player, selected, amount);
          else if (itemId === ItemIdentifiers.BREADCRUMBS) sandwiches.makeBreadcrumbs(player, selected, amount);
        },
      }, { labels: ["Breadcrumbs", "Steak sandwich"], mode: 0, maxAmount: player.getInventory().getAmount(BREAD_ITEM_ID), lastAmount: 1 }));
    return true;
  }

  function handleItemOnCrew(event) {
    const { player, npcId, itemId } = event;
    if (quest.getStage(player) !== STAGE_STARTED) return;
    if ((npcId === BURNTOF_NPC_ID || npcId === BURNTOF_2_NPC_ID) && ALCOHOL_ITEM_IDS.includes(itemId)
      && memberState(player, BURNTOF_ATTRIBUTE) < 10 && held(player, itemId)) {
      event.handled = true;
      offeredDrinks.set(player, itemId);
      handleAction({ player, npcId: BURNTOF_NPC_ID, stepId: ACTION_BURNTOF_DRINK });
    } else if (npcId === MARLEY_NPC_ID && itemId === STEAK_SANDWICH_ITEM_ID
      && memberState(player, MARLEY_ATTRIBUTE) >= MEMBER_IN_PROGRESS && memberState(player, MARLEY_ATTRIBUTE) < MEMBER_RECRUITED && held(player, itemId)) {
      event.handled = true;
      startTranscript(api, player, MARLEY_NPC_ID, PAGE, "marley-the-thief-returning-to-marley");
    }
  }

  function handleItemOnRamarno(event) {
    if (!RAMARNO_NPC_IDS.has(event.npcId)) return;
    const { player } = event;
    if (quest.getStage(player) < STAGE_COMPLETE || attrFlag(player, MET_RAMARNO_ATTRIBUTE)) return;
    event.handled = true;
    player.sendMessage("Ramarno still looks shocked. Perhaps you should talk to him first.");
  }

  // ==========================================================================
  // Journal and reward
  // ==========================================================================

  // The journal as live writes it (local 1001343: opened at main varbit 10, three times at 15 with
  // different recruits, at 20 and after completion). Struck paragraphs are the same story in the
  // past tense, without colours.
  const NAVY = "<col=000080>", MAROON = "<col=800000>";
  const JOURNAL_INTRO = [
    `${NAVY}I spoke to an archaeologist called ${MAROON}Willow${NAVY} near ${MAROON}Ice Mountain${NAVY}.`,
    `${NAVY}She asked me to help her find a way into some ${MAROON}Ancient Ruins${NAVY}`,
    `${NAVY}beneath the mountain. To do this, she wants me to gather her`,
    `${NAVY}old crew together.`,
  ];
  const JOURNAL_INTRO_STRUCK = [
    "<str>I spoke to an archaeologist called Willow near Ice Mountain.",
    "<str>She asked me to help her find a way into some Ancient Ruins",
    "<str>beneath the mountain. To do this, she wanted me to gather",
    "<str>her old crew together.",
  ];
  const JOURNAL_BURNTOF = [
    `${NAVY}I need to recruit ${MAROON}Burntof${NAVY}. I can find him in the ${MAROON}Rising Sun Inn${NAVY} in`,
    `${NAVY}${MAROON}Falador${NAVY}.`,
  ];
  const JOURNAL_BURNTOF_DRINK = [
    `${NAVY}I need to recruit ${MAROON}Burntof${NAVY} from the ${MAROON}Rising Sun Inn${NAVY} in ${MAROON}Falador${NAVY}.`,
    `${NAVY}However, he wants me to bring him a ${MAROON}Beer${NAVY} before he speaks to`,
    `${NAVY}me.`,
  ];
  const JOURNAL_CHECKAL = [
    `${NAVY}I need to recruit ${MAROON}Checkal${NAVY}. I can find him in ${MAROON}Barbarian Village${NAVY}.`,
  ];
  const JOURNAL_MARLEY = [
    `${NAVY}I need to recruit ${MAROON}Marley${NAVY}. ${MAROON}Willow${NAVY} doesn't know where he is but`,
    `${NAVY}suggested I ask ${MAROON}Charlie${NAVY}, who can be found near the ${MAROON}Blue Moon`,
    `${MAROON}Inn${NAVY} in ${MAROON}Varrock${NAVY}.`,
  ];
  const JOURNAL_MARLEY_SANDWICH = [
    `${NAVY}I need to recruit ${MAROON}Marley${NAVY} from the ${MAROON}Edgeville Ruins${NAVY}. However, he`,
    `${NAVY}wants me to bring him a ${MAROON}Steak Sandwich${NAVY} before he agrees to`,
    `${NAVY}help ${MAROON}Willow${NAVY}. To make a ${MAROON}Steak Sandwich${NAVY}, I'll need a ${MAROON}Knife${NAVY}, some`,
    `${NAVY}${MAROON}Bread${NAVY} and some ${MAROON}Cooked Meat${NAVY}.`,
  ];
  const JOURNAL_RECRUITED = [
    `${NAVY}I spoke with ${MAROON}Burntof${NAVY}, ${MAROON}Checkal${NAVY} and ${MAROON}Marley${NAVY}. It took some`,
    `${NAVY}convincing, but they've all agreed to work with ${MAROON}Willow${NAVY} again. I`,
    `${NAVY}should meet up with them all at the entrance to the ${MAROON}Ancient`,
    `${MAROON}Ruins${NAVY} on the west side of ${MAROON}Ice Mountain${NAVY}.`,
  ];
  const JOURNAL_RECRUITED_STRUCK = [
    "<str>I spoke with Burntof, Checkal and Marley. It took some",
    "<str>convincing, but they all agreed to work with Willow again.",
  ];
  const JOURNAL_ENTERED_STRUCK = [
    "<str>With the help of her crew, Willow managed to gain entry into",
    "<str>the Ancient Ruins.",
  ];
  const JOURNAL_GUARDIAN_STRUCK = [
    "<str>Inside the Ancient Ruins, Willow revealed herself to be a",
    "<str>graverobber rather than an archaeologist. She tried to kill me,",
    "<str>but was interrupted by an Ancient Guardian activating. Willow",
    "<str>and her crew fled, leaving me with the Ancient Guardian.",
  ];
  const JOURNAL_COMPLETE_STRUCK = [
    "<str>I managed to defeat the Ancient Guardian. With Willow gone, I",
    "<str>claimed my reward from a bag she left behind. Now that no",
    "<str>one else is trying to kill me, I can explore the Ancient Ruins at",
    "<str>my leisure.",
  ];

  /**
   * A recruit's paragraph. Live recorded each one before its errand, and Burntof waiting for his
   * drink and Marley waiting for his sandwich. Ours: Checkal's errand (Atlas and the Flex),
   * Burntof once he has his drink, and Marley before the cook keep the nearest recorded paragraph.
   */
  function recruitParagraph(player, attribute, name) {
    const state = memberState(player, attribute);
    if (state >= MEMBER_RECRUITED) return [`<str>I have recruited ${name}.`];
    if (attribute === BURNTOF_ATTRIBUTE) return state >= MEMBER_IN_PROGRESS ? JOURNAL_BURNTOF_DRINK : JOURNAL_BURNTOF;
    if (attribute === MARLEY_ATTRIBUTE) return state >= MEMBER_IN_PROGRESS ? JOURNAL_MARLEY_SANDWICH : JOURNAL_MARLEY;
    return JOURNAL_CHECKAL;
  }

  function buildJournal(player, handle) {
    const stage = handle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [...JOURNAL_INTRO_STRUCK, ...JOURNAL_RECRUITED_STRUCK, ...JOURNAL_ENTERED_STRUCK,
        ...JOURNAL_GUARDIAN_STRUCK, ...JOURNAL_COMPLETE_STRUCK, "", "<col=ff0000>QUEST COMPLETE!"];
    }
    if (stage === 0) {
      // Plain text: the quest list reads its start sentence from these lines and opens the overview.
      return [
        "I can start this quest by talking to <col=800000>Willow</col>",
        "on the path south of <col=800000>Ice Mountain</col>.",
      ];
    }
    if (stage === STAGE_STARTED) {
      return [...JOURNAL_INTRO,
        "", ...recruitParagraph(player, BURNTOF_ATTRIBUTE, "Burntof"),
        "", ...recruitParagraph(player, CHECKAL_ATTRIBUTE, "Checkal"),
        "", ...recruitParagraph(player, MARLEY_ATTRIBUTE, "Marley")];
    }
    if (stage === STAGE_RECRUITED) return [...JOURNAL_INTRO_STRUCK, ...JOURNAL_RECRUITED];
    // Ours: no recording opens the journal inside the ruins, so it shows what the completed
    // journal says has happened by then, with no current task.
    const lines = [...JOURNAL_INTRO_STRUCK, ...JOURNAL_RECRUITED_STRUCK, ...JOURNAL_ENTERED_STRUCK];
    if (mainProgress(stage, player) >= 35) lines.push(...JOURNAL_GUARDIAN_STRUCK);
    return lines;
  }

  function grantReward(player) {
    // registerQuest supplies the final coin; the bag holds the other 1,999. Coins
    // stack, so forceAdd merges into an existing stack or drops the overflow at the
    // reward tile instead of losing it to a full inventory.
    player.getInventory().forceAdd(player, new Item(COINS_ITEM_ID, 1999));
  }

  function syncBootstrap({ player }) { syncVariables(player); }

  function handleLogin({ player }) {
    // Logged out with the reward up: its talk at the entrance does not come again.
    // He has gone to his forge by then, so a finished save talks to him there as one who has met him.
    if (quest.isComplete(player)) {
      setFlag(player, REWARD_PENDING_ATTRIBUTE, false);
      if (!attrFlag(player, MET_RAMARNO_ATTRIBUTE)) setFlag(player, MET_RAMARNO_ATTRIBUTE, true);
    }
    checkAllRecruited(player); // the third recruit, when the player left as they faded out
    // Saved in one of the quest's private copies: someone who died in it is back at their respawn instead.
    const inCopy = player.getLocation().getX() >= FIRST_INSTANCE_X;
    if (attrFlag(player, STORY_SCENE_ATTRIBUTE) && quest.getStage(player) < STAGE_GUARDIAN) {
      if (inCopy) moveTo(player, attrFlag(player, STORY_SCENE_ATTRIBUTE) === 1 ? { x: 2956, y: 3368 } : ENTRANCE_ARRIVAL_TILE);
      player.setAttribute(STORY_SCENE_ATTRIBUTE, 0);
    }
    if (attrFlag(player, TRAINING_ATTRIBUTE)) {
      player.setAttribute(TRAINING_ATTRIBUTE, 0);
      player.getMovementQueue().setBlockMovement(false);
      player.setUntargetable(false);
      if (inCopy) moveTo(player, ATLAS_HALL_TILE);
    }
    // Nobody else stands on the ending's tile with the quest unfinished: they left between the room and the reward.
    const inEnding = quest.getStage(player) === STAGE_GUARDIAN_DEAD && player.getLocation().getX() === ENDING_TILE.x && player.getLocation().getY() === ENDING_TILE.y;
    if (inEnding || inCopy && (quest.getStage(player) === STAGE_GUARDIAN || quest.getStage(player) === STAGE_GUARDIAN_DEAD)) {
      enterArena(player);
      if (quest.getStage(player) === STAGE_GUARDIAN) spawnGuardian(player)?.getCombat?.().attack(player);
    }
    refreshQuestList(player);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  // The 3 November 2026 update's quest XP (Wiki: Update:Quest Month Kick Off, TFA Tweaks & More),
  // paid on completion; held back for a completion not played through (experience: false).
  const COMPLETION_XP = [[api.core.Skill.MINING, 1200, "Mining"]];
  function grantCompletionXp(player, _quest, options = {}) {
    if (options.experience === false) return;
    for (const [skill, amount] of COMPLETION_XP) player.getSkillManager().addExperiences(skill, amount);
  }

  function rewardOnCompletion(player, completed, options) {
    grantReward(player, completed, options);
    grantCompletionXp(player, completed, options);
  }

  quest = registerQuest(api, {
    combatNpcIds: () => [ANCIENT_GUARDIAN_NPC_ID],
    key: "below_ice_mountain",
    name: "Below Ice Mountain",
    varpId: 2951,
    varbitId: MAIN_VARBIT,
    varbitValue: mainProgress,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: COMPLETION_XP.map(([skill, amount, label]) => ({ skillId: skill.getIndex(), amount, label })),
    rewardItemId: COINS_ITEM_ID,
    rewardItemLabel: "2,000 Coins",
    scrollItemId: STEAK_SANDWICH_ITEM_ID,
    scrollItemZoom: 400,
    journalAsSent: true,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemPosition: [78, 128],
    // The capture's scroll wraps this reward over two rows and lists nothing else (2253).
    otherRewards: ["Access to the Ruins of", "Camdozaal"],
    buildJournal,
    onReward: rewardOnCompletion,
  });

  api.persistAttribute(CHECKAL_ATTRIBUTE, 0);
  api.persistAttribute(MARLEY_ATTRIBUTE, 0);
  api.persistAttribute(BURNTOF_ATTRIBUTE, 0);
  api.persistAttribute(BURNTOF_ASKED_ATTRIBUTE, 0);
  api.persistAttribute(ATLAS_SESSIONS_ATTRIBUTE, 0);
  api.persistAttribute(ATLAS_DECLINED_ATTRIBUTE, 0);
  api.persistAttribute(FLEX_UNLOCKED_ATTRIBUTE, 0);
  api.persistAttribute(COOK_TALKED_ATTRIBUTE, 0);
  api.persistAttribute(SANDWICH_MADE_ATTRIBUTE, 0);
  api.persistAttribute(MET_RAMARNO_ATTRIBUTE, 0);
  api.persistAttribute(PILLARS_MINED_ATTRIBUTE, 0);

  api.persistAttribute(MAIN_PROGRESS_ATTRIBUTE, 0);
  api.persistAttribute(CHECKAL_PROMPT_ATTRIBUTE, 0);
  api.persistAttribute(REWARD_PENDING_ATTRIBUTE, 0);
  api.persistAttribute(TRAINING_ATTRIBUTE, 0, { boundToPlace: true });
  api.persistAttribute(STORY_SCENE_ATTRIBUTE, 0, { boundToPlace: true });
  api.onNpcInteraction("Willow", { "Talk-to": handleWillowTalk });
  api.onNpcInteraction("Atlas", { "Talk-to": handleAtlasTalk });
  api.onCustomEvent("player:emote", handleFlex);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("player:bootstrap-complete", syncBootstrap);
  api.onCustomEvent("league:area-unlocked", desertUnlocked);
  api.onCustomEvent("interface:closed", handleRewardClosed);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handlePlayerLogout);
  api.onCustomEvent("player:world-input", protectSceneBox);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction(handleRamarnoTalk);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onNpcDeath(handleNpcDeath);
  api.onObjectInteraction(handleObjectInteraction);
  api.onObjectInteraction("Willow's bag", { Investigate: handleWillowsBag });
  // A level-up box would take the place of the recruit's last line.
  api.onCustomEvent("skill-level-up:hold", (request) => { if (leavingRecruits.has(request.player)) request.hold = true; });
  api.onCustomEvent("below-ice-mountain:knows-sandwich", (request) => { if (knowsSandwich(request.player)) request.known = true; });
  api.onItemOnItem("Knife", "Bread", handleKnifeSandwich);
  api.onItemOnItem("Knife", "Cooked meat", handleKnifeSandwich);
  api.onItemOnItem("Bread", "Cooked meat", sandwiches.combine);
  api.onCustomEvent("player:death-began", ({ player }) => sandwiches.stop(player));
  api.onItemOnNpc(handleItemOnCrew);
  api.onItemOnNpc(handleItemOnRamarno);
};
