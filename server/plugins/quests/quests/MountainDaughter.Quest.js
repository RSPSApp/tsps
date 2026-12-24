/**
 * Mountain Daughter (members).
 *
 * The words come from the "Mountain Daughter" transcript page; this plugin
 * supplies the per-stage variant selectors for Hamal, Jokul, Ragnar, Svidi,
 * the camp dwellers and the Mountain Camp guards, the shared Brundt Talk-to
 * (The Fremennik Trials owns his default variant selector), the prose-condition
 * answers, the lake crossing (mud/tree/clump/flat stones), the diplomacy and
 * food chains, the Kendal's lair (talk, fight, corpse pickup and burial) and
 * the completion reward.
 *
 * Stages: varp 423 "mdaughter_var", varbit 260 "mdaughter_quest_var" bits 0-7
 * (scripts/lookup-gameval.ts; the sibling varbits 261-274 name the relations,
 * food, mud, burial and bear state). QuestHelper's stage map (0/10/20/30/40/50/
 * 60) fixes the milestone values; live completes at 70 (rsprox 105827 rev 242
 * t24421, varp 423 = 0xcfda7946). Stage map:
 *   0 not started, 10 Hamal allows a search, 20 Asleif's two tasks active,
 *   30 tasks done - find the creature that killed her, 40 the Kendal showed the corpse,
 *   50 the Kendal dead, 60 Hamal asked for the burial, 70 complete (cairn built).
 * Sibling state lives in persisted "mountain-daughter:*" attributes and is sent
 * to the client as varp 423's other varbits (261-274), as live sends them; the
 * client draws Asleif's burial mound and cairn from varbit 273 (loc 5861).
 *
 * Requirements (OSRS Wiki): 20 Agility (not required to start; 10 Agility to
 * enter the camp initially, checked against visible Agility at the rope boulder),
 * rope, pickaxe, axe, plank, a staff/pole and gloves.
 * Rewards: 2 Quest Points, 2,000 Prayer XP, 1,000 Attack XP, the Bearhead
 * (collected from the Kendal's corpse) and Mountain Camp access.
 *
 * Ids confirmed in the cache: objects 5842 Boulder (rope), 5847 Rockslide,
 * 5848 Tall tree, 5849 Clump of rocks, 5850/5851 Flat stones, 5856 Thorny
 * bushes, 5857 Cave entrance, 5858/5859 Cave exits, 5862 Burial mound, 5863
 * Burial cairn, 5883 Mud, 5895 Ancient Rock, 5897 Shining pool, 5902-5904 Dead
 * trees (blocking; the shared Woodcutting plugin already chops them); NPCs
 * 1371/1372 guards, 1373 Hamal, 1374 Ragnar, 1375 Svidi, 1376 Jokul,
 * 2019 The Kendal in his cave (shared spawn, drawn as 1377 until varbit 269 hides him), 1378 the one
 * who fights, 1379-1383 camp dwellers, 9263/9266-9268
 * Brundt's transform ids; items 4484 safety guarantee, 4485 white pearl,
 * 4486 seed, 4487 half a rock, 4488 corpse of woman, 4489 necklace, 4490 mud,
 * 4492 muddy rock, 4494 pole, 4496 broken pole, 4502 bearhead.
 *
 * Gaps/approximations:
 * - The transcript's "another corpse" and "rock already split" flavour steps
 *   are unreachable (one corpse and one rock are issued, and re-taking after a
 *   drop would otherwise soft-lock); a dropped half a rock can be mined again.
 * - The lake, rope and rockslide crossings are in mountaindaughter/Crossings.MountainDaughter.js.
 *   Both lair exits return to the surface cave mouth.
 * - The crossings' messages are live's; the wiki transcript's 'tree bar' and 'plant your staff'
 *   differ and need a dumper fix.
 * - Other skill requirements are not enforced (no failed-check dialogue exists
 *   in the transcript). The rope-entry refusal uses local descriptive wording.
 * - Journal lines are written here (the wiki publishes no journal text).
 */
const { died } = require("../../world/Landing");

module.exports = function registerMountainDaughterQuest(api) {
  const {
    Equipment,
    Item,
    ItemDefinition,
    ItemIdentifiers,
    Location,
    Animation,
    CountdownTask,
    TaskManager,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
    GameObject,
    ObjectManager,
    MapObjects,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, giveReward } = require("../QuestRuntime");
  const Woodcutting = require("../../skills/Woodcutting.plugin");
  const crossings = require("../mountaindaughter/Crossings.MountainDaughter")(api);
  const scenes = require("../mountaindaughter/Scenes.MountainDaughter")(api);

  // ==========================================================================
  // Ids and tiles
  // ==========================================================================

  const VARP_MOUNTAIN_DAUGHTER = 423; // "mdaughter_var"
  const VARBIT_STAGE = 260; // mdaughter_quest_var, bits 0-7

  const STAGE_STARTED = 10;
  const STAGE_HELPING = 20;
  const STAGE_KENDAL = 30;
  const STAGE_FIGHT = 40;
  const STAGE_CORPSE = 50;
  const STAGE_BURIAL = 60;
  const STAGE_COMPLETE = 70;

  const PAGE = "Mountain Daughter";
  const GUARD_PAGE = "Guard (Mountain Camp)";
  const FREMENNIK_TRIALS_KEY = "fremennik_trials";
  const THRONE_OF_MISCELLANIA_KEY = "throne_of_miscellania";
  /** Chathead placeholder for scenery transcripts; they only carry message/player lines. */
  const SCENERY_SPEAKER_NPC_ID = NpcIdentifiers.HAMAL_THE_CHIEFTAIN;

  const GUARD_ENTRANCE_NPC_ID = NpcIdentifiers.GUARD_21; // 1371, outside the rockslide
  const GUARD_CAMP_NPC_ID = NpcIdentifiers.GUARD_22; // 1372, inside the camp
  const HAMAL_NPC_ID = NpcIdentifiers.HAMAL_THE_CHIEFTAIN; // 1373
  const RAGNAR_NPC_ID = NpcIdentifiers.RAGNAR; // 1374
  const SVIDI_NPC_ID = NpcIdentifiers.SVIDI; // 1375
  const JOKUL_NPC_ID = NpcIdentifiers.JOKUL; // 1376
  const KENDAL_NPC_ID = NpcIdentifiers.THE_KENDAL; // 1377, what the client draws for the shared 2019 until varbit 269
  const KENDAL_SHARED_NPC_ID = 2019; // the cave's own spawn, unnamed in the cache
  const KENDAL_FIGHTING_NPC_ID = NpcIdentifiers.THE_KENDAL_2; // 1378, attackable
  const CAMP_DWELLER_NPC_IDS = new Set([
    NpcIdentifiers.CAMP_DWELLER, // 1379
    NpcIdentifiers.CAMP_DWELLER_2, // 1380
    NpcIdentifiers.CAMP_DWELLER_3, // 1381
    NpcIdentifiers.CAMP_DWELLER_4, // 1382
    NpcIdentifiers.CAMP_DWELLER_5, // 1383
  ]);
  // Brundt is spawned as a transforming base id; the content id resolves to one
  // of these, so scope by the whole family.
  const BRUNDT_NPC_IDS = new Set([
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_2,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_3,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_4,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_5,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_6,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_7,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_8,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_9,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_10,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_11,
    NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_12,
  ]);
  const BRUNDT_NPC_ID = NpcIdentifiers.BRUNDT_THE_CHIEFTAIN;

  const ROPE_ITEM_ID = ItemIdentifiers.ROPE; // 954
  const PLANK_ITEM_ID = ItemIdentifiers.PLANK; // 960
  const MUD_ITEM_ID = ItemIdentifiers.MUD; // 4490
  const MUDDY_ROCK_ITEM_ID = ItemIdentifiers.MUDDY_ROCK; // 4492
  const HALF_A_ROCK_ITEM_ID = ItemIdentifiers.HALF_A_ROCK; // 4487
  const SAFETY_GUARANTEE_ITEM_ID = ItemIdentifiers.SAFETY_GUARANTEE; // 4484
  const WHITE_PEARL_ITEM_ID = ItemIdentifiers.WHITE_PEARL; // 4485
  const WHITE_PEARL_SEED_ITEM_ID = ItemIdentifiers.WHITE_PEARL_SEED; // 4486
  const CORPSE_ITEM_ID = ItemIdentifiers.CORPSE_OF_WOMAN; // 4488
  const NECKLACE_ITEM_ID = ItemIdentifiers.ASLEIFS_NECKLACE; // 4489
  const BEARHEAD_ITEM_ID = ItemIdentifiers.BEARHEAD; // 4502
  const BROKEN_POLE_ITEM_IDS = new Set([
    ItemIdentifiers.BROKEN_POLE, // 4496
    ItemIdentifiers.BROKEN_POLE_2, // 4497
  ]);

  const BOULDER_OBJECT_ID = ObjectIdentifiers.BOULDER_7; // 5842
  const ROCKSLIDE_OBJECT_ID = ObjectIdentifiers.ROCKSLIDE_2; // 5847
  const TALL_TREE_OBJECT_ID = ObjectIdentifiers.TALL_TREE; // 5848
  const CLUMP_OF_ROCKS_OBJECT_ID = ObjectIdentifiers.CLUMP_OF_ROCKS; // 5849
  const FLAT_STONE_OBJECT_ID = ObjectIdentifiers.FLAT_STONE; // 5850, crossing to the island
  const FLAT_STONE_RETURN_OBJECT_ID = ObjectIdentifiers.FLAT_STONE_2; // 5851, back to the north shore
  const THORNY_BUSHES_OBJECT_ID = ObjectIdentifiers.THORNY_BUSHES; // 5856
  const CAVE_ENTRANCE_OBJECT_ID = ObjectIdentifiers.CAVE_ENTRANCE_28; // 5857
  const CAVE_EXIT_OBJECT_IDS = new Set([
    ObjectIdentifiers.CAVE_EXIT_14, // 5858
    ObjectIdentifiers.CAVE_EXIT_15, // 5859
  ]);
  const BURIAL_SITE_MULTILOC_OBJECT_ID = 5861; // unnamed in the cache, so no generated identifier
  // 5861 is the multiloc on the island that the client shows as nothing, the Burial mound
  // (5862) or the Burial cairn (5863) from varbit 273; live targets 5861 (rsprox 105827 t24416).
  const BURIAL_SITE_OBJECT_IDS = new Set([
    ObjectIdentifiers.BURIAL_MOUND, // 5862
    ObjectIdentifiers.BURIAL_CAIRN, // 5863
    BURIAL_SITE_MULTILOC_OBJECT_ID,
  ]);
  /**
   * The two dead trees (2802,3703 and 2807,3703) on the path to the Kendal's cave: live swings
   * the axe for two ticks, splinters the wood and steps the player directly across the stump. The
   * tree turns into its stump (5905, Step-over) for 11 ticks; no logs or experience are given
   * (rsprox 105827 t23477-t23493, t23794-t23806).
   */
  const PASSAGE_DEAD_TREE_OBJECT_ID = ObjectIdentifiers.DEAD_TREE_20; // 5904
  const PASSAGE_TREE_STUMP_OBJECT_ID = ObjectIdentifiers.TREE_STUMP_28; // 5905
  const PASSAGE_TREE_RESPAWN_TICKS = 11; // rsprox 105827: stump t23482, tree back t23493
  /** The pond's mud and the roots along its edge, which the Wiki's guide and Quest Helper send players to. */
  const MUD_OBJECT_IDS = new Set([
    ObjectIdentifiers.MUD_2, // 5883, "Dig-up"
    ObjectIdentifiers.ROOTS_22, // 5885, "Dig-below"
  ]);
  /** The two flaps of the southern tent, where the Ancient Rock stands: "Go-through", in the wall on their tile's edge. Each with its open form. */
  const TENT_DOORS = new Map([
    [ObjectIdentifiers.TENT_DOOR_6, 5892], // 5891, mdaughter_rocktent_door(_open)
    [ObjectIdentifiers.TENT_DOOR_7, 5894], // 5893, mdaughter_rocktent_doorl, mdaughter_rocktent_door_openl
  ]);
  const TENT_DOOR_X = { [ObjectIdentifiers.TENT_DOOR_6]: 2799, [ObjectIdentifiers.TENT_DOOR_7]: 2800 };
  const TENT_GUARD_NPC_ID = 1371; // the camp's Guard
  const LEAVE_TENT_STEP = "leave-tent";
  const CLIMB_ROCKSLIDE_STEP = "climb-rockslide";
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping"; // MovementQueue.IGNORE_CLIPPING_FLAG
  /** The flap a player is on the way out through, while the guard talks. */
  const leavingTent = new WeakMap();
  /** The tile past a wall object, by its facing. */
  const WALL_SIDES = [[-1, 0], [0, 1], [1, 0], [0, -1]];
  const ANCIENT_ROCK_OBJECT_ID = ObjectIdentifiers.ANCIENT_ROCK; // 5895
  const SHINING_POOL_OBJECT_IDS = new Set([
    ObjectIdentifiers.SHINING_POOL, // 5855
    ObjectIdentifiers.SHINING_POOL_2, // 5897
  ]);

  const CAIRN_ROCKS = 5;

  // Landing tiles are the recorder's tiles in rsprox 105827 (rev 242, 2026-11-06).
  const ROCKSLIDE_TILE = new Location(2760, 3658, 0);
  const CAMP_ENTRY_AGILITY_LEVEL = 10;
  /** Back to shore over the flat stones with a plank: t20976 lands on 2772,3678. */
  const SHORE_TILE = new Location(2772, 3678, 0);
  /** The clump of rocks (2773,3688) stands in the lake: the north end of island one is two tiles off, with water between. */
  const CLUMP_APPROACH_RANGE = 2;
  const CORPSE_TILE = new Location(2784, 10078, 0);
  /** Cave entrance 2809,3703 -> 2807,10104 (t23496); cave exit -> 2808,3703 (t23790). */
  const LAIR_ENTRY_TILE = new Location(2807, 10104, 0);
  const CAVE_MOUTH_TILE = new Location(2808, 3703, 0);

  // Animations seen in rsprox 105827.
  // The white pearl eaten (rsprox.com a9ef97797f5b42799d7db87cf93980b7 t96, ef167fcf0e574c6e8a2779b2f3f738b0 t112).
  const EAT_SEQ = 829;
  const EAT_SOUND = 2393;
  const WHITE_PEARL_HEALS = 2; // Wiki, White pearl

  // Varp 423's other varbits (cache: 261-274 share it with the stage, 260). Live sets them
  // through the quest (rsprox 105827 t20719-t24421); the client draws the burial site from 273.
  const VARBIT_MUD_ON_TREE = 261;
  const VARBIT_RELATIONS = 262;
  const VARBIT_FOOD = 263;
  const VARBIT_HAMAL_BRIEFED = 264;
  const VARBIT_HAMAL_TOLD_PEACE = 266;
  const VARBIT_KENDAL_ADVICE = 267;
  const VARBIT_KENDAL_CHALLENGED = 268;
  const VARBIT_KENDAL_ATTACKED = 269;
  const VARBIT_HAMAL_CONVINCED = 270;
  const VARBIT_NECKLACE = 271;
  const VARBIT_BURIAL = 273; // 0 nothing, 1 mound, 2 cairn
  const VARBIT_KENDAL_MET = 274;

  /**
   * Message steps live shows as a statement box (MessageGame type 115) rather than a chat line:
   * the voice in the centre pool (t20820-t20954, t23359-t23438), the ancient rock (t21651)
   * and the burial without her necklace (as the other two; no recording has it).
   */
  const STATEMENT_BOX_STEP_IDS = new Set(["zff_6e", "rJwhi8"]);
  const STATEMENT_BOX_VARIANTS = [
    "crisis-using-the-mud-on-the-tree-listening-to-the-center-shining-pool",
    "crisis-using-the-mud-on-the-tree-talking-to-asleif-again",
    "fighting-the-kendal-shining-pool-talking-to-asleif-again",
    "fighting-the-kendal-shining-pool",
    "fighting-the-kendal-talking-to-shining-pool-before-hamal",
    "fighting-the-kendal-listening-to-the-shining-pool-before-laying-asleif-to-rest",
    "fighting-the-kendal-listening-to-the-shining-pool-before-building-the-cairn",
  ];
  const LAIR_ZONE = { minX: 2746, maxX: 2828, minY: 10047, maxY: 10118, levels: [0] };
  /** Island three (centre of the pool) bounds from QuestHelper's zone. */
  const ISLAND_ZONE = { minX: 2776, maxX: 2787, minY: 3688, maxY: 3698 };

  // ==========================================================================
  // Persisted sibling state
  // ==========================================================================

  const RELATIONS_ATTRIBUTE = "mountain-daughter:relations"; // 0/10/20/30/40/50/60
  const FOOD_ATTRIBUTE = "mountain-daughter:food"; // 0/10/20
  const MUD_ATTRIBUTE = "mountain-daughter:mud-on-tree";
  const NECKLACE_ATTRIBUTE = "mountain-daughter:has-necklace";
  const KENDAL_DEAD_ATTRIBUTE = "mountain-daughter:kendal-dead";
  const BURIAL_TASK_ATTRIBUTE = "mountain-daughter:burial-task";
  const BURIED_ATTRIBUTE = "mountain-daughter:buried";
  const CAIRN_ATTRIBUTE = "mountain-daughter:cairn-built";
  const KENDAL_MET_ATTRIBUTE = "mountain-daughter:kendal-met"; // varbit 274
  const KENDAL_UNMASKED_ATTRIBUTE = "mountain-daughter:kendal-unmasked"; // varbit 267
  const KENDAL_CHALLENGED_ATTRIBUTE = "mountain-daughter:kendal-challenged"; // varbit 268
  const HAMAL_BRIEFED_ATTRIBUTE = "mountain-daughter:hamal-briefed"; // varbit 264
  const HAMAL_TOLD_PEACE_ATTRIBUTE = "mountain-daughter:hamal-told-peace"; // varbit 266
  const HAMAL_CONVINCED_ATTRIBUTE = "mountain-daughter:hamal-convinced"; // varbit 270

  /** The first swing comes three ticks after he appears (rsprox.com a9ef9779 t691-t694 and three more). */
  const KENDAL_FIRST_SWING_TICKS = 3;
  /** Asleif lies there again 6 to 8 ticks after she is taken (a9ef9779 t719-t725, 53fafec2 t23757-t23765). */
  const CORPSE_RESPAWN_TICKS = 7;
  /** The talk resumes after this step of the transcript once he has given himself away. */
  const KENDAL_RESUME_STEP_ID = "NUJeEx";

  /** Message step ids of the pool variants plus the single boxed steps (see STATEMENT_BOX_VARIANTS). */
  const STATEMENT_BOX_STEPS = collectMessageSteps(STATEMENT_BOX_VARIANTS, STATEMENT_BOX_STEP_IDS);

  function collectMessageSteps(variants, extra) {
    const ids = new Set(extra);
    const page = require("../../../data/definitions/npc-dialogues.json")[PAGE];
    const walk = (steps) => {
      for (const step of Array.isArray(steps) ? steps : []) {
        if (step?.type === "message" && step.id) ids.add(step.id);
        walk(step?.steps);
        for (const option of step?.options ?? []) walk(option?.steps);
      }
    };
    for (const name of variants) walk(page?.variants?.[name]);
    return ids;
  }

  // ==========================================================================
  // Transient dialogue context (WeakMap so a logout sheds it)
  // ==========================================================================

  /** "ok" | "broken" | "bad": the item used on the clump of rocks. */
  const clumpUse = new WeakMap();
  /** The Ancient Rock a player is about to swing at, once the box before it is continued. */
  const pickingRock = new WeakMap();
  /** The rockslide climb a player is about to make, while the guard talks. */
  const climbing = new WeakMap();

  // ==========================================================================
  // The Kendal each player is fighting
  // ==========================================================================

  const kendalByPlayer = new Map();
  /** The player each of them fights. */
  const challengers = new WeakMap();

  let quest;

  // ==========================================================================
  // Small helpers
  // ==========================================================================

  const state = (player, key) => Number(player.getAttribute(key)) || 0;
  const flag = (player, key) => player.getAttribute(key) === true || player.getAttribute(key) === 1;
  const relationsOf = (player) => state(player, RELATIONS_ATTRIBUTE);
  const foodOf = (player) => state(player, FOOD_ATTRIBUTE);

  function setFlag(player, key, value) {
    player.setAttribute(key, value === true);
    sendNativeVarbits(player);
  }

  function setRelations(player, value) {
    player.setAttribute(RELATIONS_ATTRIBUTE, Math.max(relationsOf(player), value | 0));
    sendNativeVarbits(player);
  }

  function setFood(player, value) {
    player.setAttribute(FOOD_ATTRIBUTE, Math.max(foodOf(player), value | 0));
    sendNativeVarbits(player);
  }

  /**
   * Varp 423's sibling varbits, from the saved state. A save from before 264, 266 to 270 and 274 were
   * recorded has them from the stage that comes after them; at completion the varp is 0xcfda7946, as live sends it (t24421).
   */
  function sendNativeVarbits(player) {
    const sender = player.getPacketSender?.();
    if (!sender?.sendVarbit || !quest) return;
    const stage = quest.getStage(player);
    const complete = stage >= STAGE_COMPLETE;
    const bit = (value) => (value ? 1 : 0);
    sender.sendVarbit(VARBIT_MUD_ON_TREE, bit(flag(player, MUD_ATTRIBUTE) || complete));
    sender.sendVarbit(VARBIT_RELATIONS, complete ? 60 : relationsOf(player));
    sender.sendVarbit(VARBIT_FOOD, complete ? 20 : foodOf(player));
    sender.sendVarbit(VARBIT_HAMAL_BRIEFED, bit(hamalBriefed(player)));
    sender.sendVarbit(VARBIT_HAMAL_TOLD_PEACE, bit(stage >= STAGE_KENDAL || flag(player, HAMAL_TOLD_PEACE_ATTRIBUTE)));
    sender.sendVarbit(VARBIT_KENDAL_MET, bit(stage >= STAGE_FIGHT || flag(player, KENDAL_MET_ATTRIBUTE)));
    sender.sendVarbit(VARBIT_KENDAL_ADVICE, bit(kendalUnmasked(player)));
    sender.sendVarbit(VARBIT_KENDAL_CHALLENGED, bit(stage >= STAGE_CORPSE || kendalChallenged(player)));
    // Hides the shared Kendal (2019) from this player while the one who fights stands in his place, and for good once he is dead.
    sender.sendVarbit(VARBIT_KENDAL_ATTACKED, bit(stage >= STAGE_CORPSE || kendalByPlayer.has(player)));
    sender.sendVarbit(VARBIT_HAMAL_CONVINCED, bit(stage >= STAGE_BURIAL || flag(player, HAMAL_CONVINCED_ATTRIBUTE)));
    sender.sendVarbit(VARBIT_NECKLACE, bit(flag(player, NECKLACE_ATTRIBUTE) || complete));
    sender.sendVarbit(VARBIT_BURIAL, complete || flag(player, CAIRN_ATTRIBUTE) ? 2 : flag(player, BURIED_ATTRIBUTE) ? 1 : 0);
  }

  function animate(player, seq) {
    player.performAnimation?.(new Animation(seq));
  }

  function later(player, ticks, action) {
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() !== false) action();
    }));
  }

  /**
   * Live sets busy for these delayed moves and drops walk clicks until they end (rsprox 105827
   * t21600). Movement is blocked for the window, and the move is skipped if the player was
   * teleported away meanwhile.
   */
  /** Blocks movement and returns the hold's generation, for `unlockMovement`. */
  function lockMovement(player) {
    return player.getMovementQueue().reset().setBlockMovement(true).getBlockMovementGeneration();
  }

  /** Releases only our own hold, never one another system took inside the window. */
  function unlockMovement(player, generation) {
    const movement = player.getMovementQueue();
    if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
  }

  /** Wiki, Tree stump (Mountain Daughter): stepping over always lands directly across. */
  function acrossFrom(from, middle) {
    return new Location(2 * middle.getX() - from.getX(), 2 * middle.getY() - from.getY(), from.getZ());
  }

  function stillAt(player, tile) {
    return !died(player) && player.getLocation().equals(tile);
  }

  const has = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const guaranteeBanked = (player) => (player.getBanks?.() ?? [])
    .some((bank) => Number(bank?.getAmount?.(SAFETY_GUARANTEE_ITEM_ID) ?? 0) > 0);
  const guaranteeLost = (player) => !has(player, SAFETY_GUARANTEE_ITEM_ID) && !guaranteeBanked(player);
  const rockCount = (player) => player.getInventory().getAmount(MUDDY_ROCK_ITEM_ID);

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function"
      ? inventory.getFreeSlots()
      : inventory.isFull()
        ? 0
        : 28;
  }

  function give(player, itemId, amount = 1) {
    if (freeSlots(player) <= 0) {
      player.getInventory().full();
      return false;
    }
    player.getInventory().adds(itemId, amount);
    return true;
  }

  /** One item in the other's inventory slot, as live hands the guarantee over for the half rock. */
  function swapItem(player, from, to) {
    const inventory = player.getInventory(), slot = inventory.getSlotForItemId(from);
    if (slot < 0) return false;
    inventory.setItem(slot, new Item(to, 1)).refreshItems();
    return true;
  }

  function itemName(itemId) {
    return String(ItemDefinition.forId(itemId)?.getName?.() ?? "");
  }

  const isPlank = (itemId) => itemId === PLANK_ITEM_ID || /plank/i.test(itemName(itemId));
  const isPickaxe = (itemId) => /pickaxe/i.test(itemName(itemId));
  const isBrokenPole = (itemId) => BROKEN_POLE_ITEM_IDS.has(itemId) || /broken/i.test(itemName(itemId));

  function isPoleOrStaff(itemId) {
    const name = itemName(itemId);
    if (/dramen|broken|rat pole/i.test(name)) return false;
    return /staff|pole|battlestaff/i.test(name);
  }

  function wearingGloves(player) {
    const gloves = player.getEquipment().get(Equipment.HANDS_SLOT);
    const itemId = gloves?.getId?.();
    if (!Number.isInteger(itemId) || itemId < 0) return false;
    const name = itemName(itemId);
    if (/slayer|ranger|moonclan|lunar|mystic|vambrace|infinity/i.test(name)) return false;
    return /gloves|gauntlets/i.test(name);
  }

  function wearingBearhead(player) {
    return player.getEquipment().get(Equipment.HEAD_SLOT)?.getId?.() === BEARHEAD_ITEM_ID;
  }

  /** Carried or banked: one dropped and lost must be there to fetch again. */
  const hasCorpse = (player) => has(player, CORPSE_ITEM_ID)
    || (player.getBanks?.() ?? []).some((bank) => Number(bank?.getAmount?.(CORPSE_ITEM_ID) ?? 0) > 0);
  const carryingCorpse = (player) => has(player, CORPSE_ITEM_ID);
  const hasNecklace = (player) => has(player, NECKLACE_ITEM_ID);
  const kendalDead = (player) => flag(player, KENDAL_DEAD_ATTRIBUTE);
  // Saves from before these were recorded have the stage alone.
  const kendalUnmasked = (player) => flag(player, KENDAL_UNMASKED_ATTRIBUTE) || quest.getStage(player) >= STAGE_FIGHT;
  const kendalChallenged = (player) => flag(player, KENDAL_CHALLENGED_ATTRIBUTE);
  const hamalBriefed = (player) => flag(player, HAMAL_BRIEFED_ATTRIBUTE)
    || relationsOf(player) >= 10 || quest.getStage(player) >= STAGE_KENDAL;

  function hasQuest(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function playVariant(player, npcId, variant) {
    startTranscript(api, player, npcId, PAGE, variant);
  }

  function insideLair(location) {
    return location.getX() >= LAIR_ZONE.minX && location.getX() <= LAIR_ZONE.maxX &&
      location.getY() >= LAIR_ZONE.minY && location.getY() <= LAIR_ZONE.maxY;
  }

  function onIsland(player) {
    const location = player.getLocation();
    return location.getX() >= ISLAND_ZONE.minX && location.getX() <= ISLAND_ZONE.maxX &&
      location.getY() >= ISLAND_ZONE.minY && location.getY() <= ISLAND_ZONE.maxY;
  }

  // ==========================================================================
  // Variant selectors
  // ==========================================================================

  function hamalVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return "talking-to-hamal-after-quest-completion";
    if (stage >= STAGE_CORPSE) return "fighting-the-kendal-talking-to-hamal-about-the-kendal-for-the-first-time";
    if (stage >= STAGE_KENDAL) return "fighting-the-kendal-talking-to-hamal-before-fighting-the-kendal";
    // From STAGE_HELPING to STAGE_KENDAL he answers from one menu, and once convinced he talks on: Talks.MountainDaughter.js.
    if (stage >= STAGE_STARTED) return "hamal-s-daughter-talking-to-hamal-again";
    return "hamal-s-daughter";
  }

  function jokulVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return null; // own post-quest page
    if (stage < STAGE_HELPING) return "crisis-jokul";
    if (foodOf(player) >= 20) return "finding-food-talking-to-jokul-after-giving-hamal-the-white-pearl-seed";
    if (has(player, WHITE_PEARL_ITEM_ID) || has(player, WHITE_PEARL_SEED_ITEM_ID)) {
      return "finding-food-talking-to-jokul-after-obtaining-the-white-pearl";
    }
    if (foodOf(player) >= 10) return "finding-food-talking-to-jokkul-again";
    return "finding-food-talking-to-jokul";
  }

  function ragnarVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) return null; // own post-quest page
    if (stage >= STAGE_BURIAL) {
      return needsNecklace(player) ? "fighting-the-kendal-talking-to-ragnar-again" : null;
    }
    if (stage >= STAGE_CORPSE) return "fighting-the-kendal-talking-to-ragnar-before-hamal";
    if (stage >= STAGE_HELPING) return "crisis-speaking-with-ragnar-again";
    if (stage >= STAGE_STARTED) return "crisis-ragnar";
    return null;
  }

  function svidiVariant(player) {
    const stage = quest.getStage(player);
    const relations = relationsOf(player);
    if (stage >= STAGE_COMPLETE) return { page: "Svidi", variant: "after-mountain-daughter" };
    if (relations >= 60) return "making-peace-talking-to-svidi-again";
    if (relations >= 50) return "making-peace-returning-to-svidi-with-the-safety-guarantee";
    if (has(player, HALF_A_ROCK_ITEM_ID)) return "making-peace-talking-to-svidi-with-half-a-rock";
    if (relations >= 20) return "making-peace-talking-to-svidi-before-receiving-the-safety-guarantee";
    if (stage >= STAGE_HELPING) return "making-peace-svidi";
    return null;
  }

  function guardVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) {
      return "guard-at-entrance-to-mountain-camp-talking-to-guard-after-mountain-daughter-quest";
    }
    if (stage >= STAGE_STARTED) {
      return "guard-at-entrance-to-mountain-camp-talking-to-guard-during-mountain-daughter-quest";
    }
    return null;
  }

  function campDwellerVariant(player, stage) {
    if (stage >= STAGE_STARTED && stage < STAGE_COMPLETE) return "crisis-camp-dwellers";
    return null;
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === HAMAL_NPC_ID) return hamalVariant(player, stage);
    if (npcId === JOKUL_NPC_ID) return jokulVariant(player, stage);
    if (npcId === RAGNAR_NPC_ID) return ragnarVariant(player, stage);
    if (npcId === SVIDI_NPC_ID) return svidiVariant(player);
    if (npcId === KENDAL_NPC_ID) return "fighting-the-kendal-the-kendal-talking-to-him";
    if (npcId === GUARD_ENTRANCE_NPC_ID) return guardVariant(player, stage);
    if (npcId === GUARD_CAMP_NPC_ID) return "guard-in-the-mountain-camp";
    if (CAMP_DWELLER_NPC_IDS.has(npcId)) return campDwellerVariant(player, stage);
    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  function answerCondition({ player, stepId }) {
    switch (stepId) {
      // The Fremennik Trials state (Hamal, Ragnar, Brundt, the post-quest menu, the guard at the rockslide).
      case "r3V1Co":
      case "KMyoRo":
      case "Vlftst":
      case "_ItCLB":
      case "03ta-g":
      case "VH-IKj":
      case "EhwZoV":
      case "k7aov_":
      case "SbH3xA":
        return hasQuest(player, FREMENNIK_TRIALS_KEY);
      case "Du9HrG":
      case "Eeyk_-":
      case "sONtGs":
      case "Zk_it4":
      case "AdDojf":
      case "hmwc7E":
        return !hasQuest(player, FREMENNIK_TRIALS_KEY);
      // Brundt's first answer to a Fremennik is missing from the page: Talks.MountainDaughter.js has it.
      case "hJKpGK":
        return false;
      case "QR9Kpc":
        return true;
      // Asleif's reminder of what is still to do.
      case "Y7lx2R":
        return foodOf(player) < 20;
      case "LK73FF":
        return relationsOf(player) < 60;
      case "Cw8Ces":
      case "i5opnr":
      case "n8Be5z":
        return hasQuest(player, THRONE_OF_MISCELLANIA_KEY);
      // Lake crossing.
      case "oAZcif":
        return clumpUse.get(player) === "broken";
      case "rTERuu":
        return clumpUse.get(player) === "ok";
      case "gPOlgk":
        return clumpUse.get(player) === "bad";
      // Diplomacy chain.
      case "9qwT9e":
        return relationsOf(player) < 30;
      case "ezCXox":
        return relationsOf(player) >= 30;
      // The rock's two refusals, which usePickaxeOnAncientRock picks itself.
      case "3xTupz":
      case "YhPP6_":
        return true;
      case "wfcq1J":
        return relationsOf(player) < 60;
      case "mpfkmm":
        return relationsOf(player) >= 60;
      // Svidi asks to see the guarantee; Brundt replaces a lost one.
      case "uNsunA":
        return !has(player, SAFETY_GUARANTEE_ITEM_ID) && guaranteeBanked(player);
      case "dyJhiP":
      case "Kg7hP8":
        return guaranteeLost(player);
      // White pearl bush.
      case "INNns-":
        return wearingGloves(player) && !has(player, WHITE_PEARL_ITEM_ID) && !has(player, WHITE_PEARL_SEED_ITEM_ID);
      case "d9_nMI":
        return !wearingGloves(player) && !has(player, WHITE_PEARL_ITEM_ID) && !has(player, WHITE_PEARL_SEED_ITEM_ID);
      case "2l5mjB":
        return has(player, WHITE_PEARL_ITEM_ID);
      case "Ip48ma":
        return has(player, WHITE_PEARL_SEED_ITEM_ID) && !has(player, WHITE_PEARL_ITEM_ID);
      case "xT0m1k": // eatWhitePearl says it
      case "tiuQGo": // handleGroundItemPickup plays it
        return false;
      case "r_F56j":
        return has(player, WHITE_PEARL_ITEM_ID);
      case "iPibuc":
        return has(player, WHITE_PEARL_SEED_ITEM_ID);
      // The Kendal.
      case "tR4h_w":
      case "awXg8J":
        return !carryingCorpse(player);
      case "UkbDoK":
      case "-EpuoR":
        return carryingCorpse(player);
      case "aXxa_d":
      case "mA_5of":
        return !kendalDead(player);
      case "qEnk22":
        return kendalDead(player) && !wearingBearhead(player);
      case "gisknQ":
        return kendalDead(player) && wearingBearhead(player);
      case "HTStMp":
        return kendalDead(player);
      // Burial.
      case "CBiFxn":
        return !hasNecklace(player);
      case "XI3-HI":
        return hasNecklace(player);
      case "Zr6BI1":
        return rockCount(player) < CAIRN_ROCKS;
      case "2Yki-x":
        return false; // useRocksOnMound builds it
      // Post-quest Hamal "have you seen my helmet?" option.
      case "3OkZxS":
        return !has(player, BEARHEAD_ITEM_ID);
      case "8D8658":
        return true;
      default:
        return null;
    }
  }

  // ==========================================================================
  // Transcript actions and messages
  // ==========================================================================

  /** Takes what the player hands over; false when it is gone, which ends the talk with nothing set. */
  function handOver(player, itemId) {
    if (!has(player, itemId)) return false;
    player.getInventory().deleteNumber(itemId, 1);
    return true;
  }

  /** The necklace is still the player's: carried, in a bank tab, in their grave or with Death, or kept by an item retrieval service. */
  function necklaceOwned(player) {
    if (hasNecklace(player) || player.getBanks().some((bank) => (bank?.getAmount(NECKLACE_ITEM_ID) ?? 0) > 0)) return true;
    const stored = { player, grave: null, office: [] };
    api.emitCustomEvent("gravestones:state", stored);
    if ([...(stored.grave?.items ?? []), ...(stored.office ?? [])].some((item) => item?.id === NECKLACE_ITEM_ID && item.amount > 0)) return true;
    const kept = { player, items: [] };
    api.emitCustomEvent("item-retrieval:items", kept);
    return kept.items.some((item) => item?.itemId === NECKLACE_ITEM_ID && item.amount > 0);
  }

  /** The player dropped it and it still lies there: Ragnar refuses a second one. */
  const necklaceDropped = (player) => api.getItemOnGroundManager().ownedBy(player.getUsername())
    .some((dropped) => dropped.getItem().getId() === NECKLACE_ITEM_ID);

  /**
   * The burial needs the necklace, so until then Ragnar plays the same talk again for a lost one. That talk is ours: no
   * recording has a lost necklace. For one dropped and still on the ground it ends in the Wiki's refusal.
   */
  const needsNecklace = (player) => !flag(player, BURIED_ATTRIBUTE)
    && (!flag(player, NECKLACE_ATTRIBUTE) || !necklaceOwned(player));

  /** False when he refuses, which ends the talk. */
  function receiveNecklace(player) {
    if (necklaceOwned(player)) return true;
    if (necklaceDropped(player)) {
      // Wiki (Asleif's necklace): "If you try to obtain two necklaces using the drop trick, a message will yield ...".
      player.sendMessage("You only need one piece of jewelry.");
      return false;
    }
    // With no room he keeps it: the flag is for a necklace handed over.
    if (give(player, NECKLACE_ITEM_ID)) setFlag(player, NECKLACE_ATTRIBUTE, true);
    return true;
  }

  /** Brundt hands over another guarantee as he says so; the transcript has no step for it. */
  function handleLine(event) {
    const { player, npcId, text } = event;
    if (!BRUNDT_NPC_IDS.has(npcId) || !String(text).startsWith("Okay, here's another")) return;
    event.before = () => {
      if (relationsOf(player) === 50 && guaranteeLost(player)) give(player, SAFETY_GUARANTEE_ITEM_ID);
    };
  }

  /** Mud on the tree, the tree climb and the pool transcripts' message hooks. */
  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === undefined) return;
    if (event.kind === "message" && (STATEMENT_BOX_STEPS.has(stepId) || stepId === talks.POOL_BOX_ID)) event.box = { statement: true };
    if (talks.handleAction(event)) return;
    switch (stepId) {
      case "iKqP0b": // the guarantee, handed over as the line before it is continued
      case "9VNcQJ": // the half rock, which live takes only then
      case "OQVVow": // Asleif's reminder of the peace: the page has no words for it, and no public recording has the talk
        event.handled = true;
        return;
      case "9oxUoI":
        if (handOver(player, SAFETY_GUARANTEE_ITEM_ID)) setRelations(player, 60);
        else event.end = true;
        event.handled = true;
        return;
      case "_qEzld":
        if (handOver(player, WHITE_PEARL_SEED_ITEM_ID)) setFood(player, 20);
        else event.end = true;
        event.handled = true;
        return;
      case "kxrT5o":
        if (!receiveNecklace(player)) event.end = true;
        event.handled = true;
        return;
      case "MHEmJQ":
      case "2mnEQp":
      case "_yZDMm":
        // The wiki's "The Kendal attacks the player": live waits for the player's own Attack (a9ef9779 t676-t691).
        player.sendMessage(TALK_IS_OVER);
        event.handled = true;
        return;
      case "jq0n0d": // the fruit comes with its box (a9ef9779 t89)
        if (give(player, WHITE_PEARL_ITEM_ID)) event.box = { items: [WHITE_PEARL_ITEM_ID] };
        else event.end = true;
        return;
      case "GoRPl9":
        player.setHitpoints(Math.max(1, player.getHitpoints() - 4));
        return;
      case CLIMB_ROCKSLIDE_STEP: {
        const climb = climbing.get(player);
        climbing.delete(player);
        event.handled = true;
        if (climb && stillAt(player, climb.from)) crossings.climbRockslide(player, climb.column, climb.entering);
        return;
      }
      case LEAVE_TENT_STEP: {
        const flap = leavingTent.get(player);
        leavingTent.delete(player);
        event.handled = true;
        if (flap && stillAt(player, flap.getLocation())) walkThroughTentDoor(player, flap);
        return;
      }
      case PICK_ROCK_STEP:
        event.handled = true;
        event.end = true; // the box closes, and the swing starts on the same tick
        pickAncientRock(player);
        return;
      case "TSkyF9":
        event.box = { items: [HALF_A_ROCK_ITEM_ID] };
        return;
      case "NoN3nI":
        player.moveTo(SHORE_TILE);
        return;
      case "n7WQai":
        if (!has(player, BEARHEAD_ITEM_ID)) give(player, BEARHEAD_ITEM_ID);
        return;
      case "JV0dSu": // a9ef9779 t1160; she is laid down as the box is continued (t1168)
        event.box = { items: [CORPSE_ITEM_ID] };
        event.after = () => buryCorpse(player);
        return;
      case "O22xXE":
        event.handled = true;
        player.sendMessage(
          `You don't have enough rocks to build a cairn. You need ${CAIRN_ROCKS - rockCount(player)} more rock(s).`
        );
        return;
      // Brundt's missing Fremennik line (Talks.MountainDaughter.js says it) must not close the talk.
      case "uFH9MS":
        event.handled = true;
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Hamal's burial
  // ==========================================================================

  const burialAsked = (player) => flag(player, BURIAL_TASK_ATTRIBUTE) || quest.getStage(player) >= STAGE_BURIAL;

  /** The corpse and the necklace go together, or nothing does. */
  function buryCorpse(player) {
    if (!has(player, CORPSE_ITEM_ID) || !hasNecklace(player) || !onIsland(player)) return;
    player.getInventory().deleteNumber(CORPSE_ITEM_ID, 1);
    player.getInventory().deleteNumber(NECKLACE_ITEM_ID, 1);
    // The necklace flag stays set, as live's does. Once she is buried Ragnar has no other to give.
    // The varbit draws the mound on this player's client only (5861 multiloc).
    setFlag(player, BURIED_ATTRIBUTE, true);
  }

  function buryAsleif(event) {
    const { player, itemId } = event;
    if (itemId !== CORPSE_ITEM_ID) return false;
    event.handled = true;
    if (!burialAsked(player)) {
      playVariant(player, KENDAL_NPC_ID, "fighting-the-kendal-the-kendal-trying-to-bury-the-corpse-before-talking-to-hamal");
      return;
    }
    const play = () => playVariant(player, SCENERY_SPEAKER_NPC_ID, "fighting-the-kendal-laying-asleif-to-rest-burying-the-corpse");
    // Hamal asks for "the island at the center of the pool"; what the option says elsewhere is not recorded.
    if (!onIsland(player)) player.sendMessage("Nothing interesting happens.");
    else if (!hasNecklace(player)) play();
    else scenes.bury(player, play);
  }

  function finishCairn(player) {
    if (quest.getStage(player) === STAGE_BURIAL) quest.complete(player);
  }

  // ==========================================================================
  // The Kendal
  // ==========================================================================

  const TALK_IS_OVER = "The time for talk is over!";

  /** Takes the Kendal a player is fighting away: the shared one shows again until he is dead. */
  function endFight(player) {
    const npc = kendalByPlayer.get(player);
    if (!npc) return;
    kendalByPlayer.delete(player);
    if (npc.isRegistered()) api.removeNpc(npc);
    player.getPacketSender().clearHintArrow();
    sendNativeVarbits(player);
  }

  function talkToKendal(event) {
    const { player, npc } = event;
    if (npc.getContentId(player) !== KENDAL_NPC_ID) return false;
    if (kendalChallenged(player)) {
      player.sendMessage(TALK_IS_OVER); // a9ef9779 t685-t686
      event.handled = true;
      return true;
    }
    if (!kendalUnmasked(player)) return false;
    event.handled = true;
    startTranscript(api, player, KENDAL_NPC_ID, PAGE, "fighting-the-kendal-the-kendal-talking-to-him", resumedTalk, npc);
    return true;
  }

  /** The steps after the point the wiki says the talk resumes from, however deep in the menus it lies. */
  function resumedTalk(steps) {
    for (const [index, step] of steps.entries()) {
      if (step?.id === KENDAL_RESUME_STEP_ID) return steps.slice(index + 1);
      for (const inner of [step?.steps, ...(step?.options ?? []).map((option) => option?.steps)]) {
        const found = Array.isArray(inner) ? resumedTalk(inner) : null;
        if (found) return found;
      }
    }
    return null;
  }

  /** Live opens the fight with the player's Attack on the shared Kendal, from where the player stands (a9ef9779 t691). */
  function attackKendal(event) {
    const { player, npc, npcId } = event;
    if (npcId !== KENDAL_NPC_ID) return;
    event.handled = true;
    if (kendalChallenged(player)) {
      startFight(player, npc);
      return;
    }
    if (player.getDialogueManager().isActive()) return;
    player.getMovementQueue().reset();
    startTranscript(api, player, KENDAL_NPC_ID, PAGE, "fighting-the-kendal-the-kendal-attacking-him-before-talking-to-him", undefined, npc);
  }

  function startFight(player, npc) {
    if (kendalByPlayer.has(player) || kendalDead(player) || died(player)) return;
    const at = npc.getLocation();
    // Everyone sees him, and the wiki has a line for another player who attacks. A click on an NPC with an owner never
    // gets that far, so the quest keeps whose fight it is itself.
    const fighting = api.spawnNpc({ id: KENDAL_FIGHTING_NPC_ID, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0 });
    if (!fighting) return;
    fighting.__skipDefaultRespawn = true;
    challengers.set(fighting, player);
    kendalByPlayer.set(player, fighting);
    fighting.forceChat("Grrrr."); // a9ef9779 t691: the shared one is already gone from the player's view
    player.getPacketSender().sendEntityHint(fighting);
    fighting.getCombat().attack(player);
    fighting.getCombat().setAttackDelay(KENDAL_FIRST_SWING_TICKS);
    sendNativeVarbits(player);
  }

  function ensureCorpse(player) {
    if (flag(player, BURIED_ATTRIBUTE) || quest.isComplete(player)) return;
    const manager = api.getItemOnGroundManager();
    if (!manager?.registerLocation || !manager?.getGroundItem) return;
    const privateArea = player.getPrivateArea?.() ?? null;
    if (manager.getGroundItem(player.getUsername(), CORPSE_ITEM_ID, CORPSE_TILE, privateArea)) return;
    manager.registerLocation(player, new Item(CORPSE_ITEM_ID, 1), CORPSE_TILE);
  }

  /**
   * His death animation, which plays however he dies (a recoil or Vengeance too): live sends the stage, the bearhead
   * and the message on that tick (a9ef9779 t711). Only his challenger can hurt him, so the kill is always theirs.
   */
  function kendalFalls({ npc }) {
    if (npc?.getId?.() !== KENDAL_FIGHTING_NPC_ID) return;
    const player = challengers.get(npc);
    if (!player || kendalByPlayer.get(player) !== npc) return;
    kendalByPlayer.delete(player);
    player.getPacketSender().clearHintArrow();
    setFlag(player, KENDAL_DEAD_ATTRIBUTE, true);
    if (quest.getStage(player) < STAGE_CORPSE) quest.setStage(player, STAGE_CORPSE);
    player.sendMessage("You collect the helmet from the corpse of the 'bear' as a trophy.");
    if (!has(player, BEARHEAD_ITEM_ID)) giveReward(player, BEARHEAD_ITEM_ID);
  }

  /** The bearhead is handed over with the message above; what he leaves on the ground is his bones alone (a9ef9779 t713). */
  function noBearheadDrop(event) {
    if (event.npcId !== KENDAL_FIGHTING_NPC_ID || !Array.isArray(event.drops)) return;
    for (let index = event.drops.length - 1; index >= 0; index--) {
      if ((event.drops[index]?.itemId ?? event.drops[index]?.getId?.()) === BEARHEAD_ITEM_ID) event.drops.splice(index, 1);
    }
  }

  /** A fight is between two. The shared Kendal is never fought: a player's Attack is `attackKendal`. What a spell on him does is not recorded. */
  function handleCanAttack(event) {
    const { attacker, target } = event;
    if (challengers.has(target) && challengers.get(target) !== attacker) {
      event.allow = false;
      event.message = "This bear has no quarrel with you.";
    } else if (challengers.has(attacker) && challengers.get(attacker) !== target) {
      event.allow = false;
    } else if (attacker?.isPlayer?.() && target?.getId?.() === KENDAL_SHARED_NPC_ID) {
      event.allow = false;
    }
  }

  function handleGroundItemPickup(event) {
    const { player, groundItemId } = event;
    // Wiki, White pearl and White pearl seed: dropping one to get another ends in a refusal.
    if (groundItemId === WHITE_PEARL_SEED_ITEM_ID && has(player, WHITE_PEARL_SEED_ITEM_ID)) {
      event.handled = true;
      startTranscript(api, player, SCENERY_SPEAKER_NPC_ID, PAGE, "finding-food-obtaining-the-white-pearl-seed",
        (steps) => steps.find((step) => step.id === "tiuQGo").steps);
      return;
    }
    if (groundItemId === WHITE_PEARL_ITEM_ID && has(player, WHITE_PEARL_ITEM_ID)) {
      event.handled = true;
      player.sendMessage("One piece of the White Pearl fruit is enough for you.");
      return;
    }
    if (groundItemId !== CORPSE_ITEM_ID) return;
    if (!kendalDead(player)) {
      event.handled = true;
      playVariant(player, KENDAL_NPC_ID, quest.getStage(player) >= STAGE_FIGHT
        ? "fighting-the-kendal-the-kendal-trying-to-pick-up-the-corpse-of-woman-after-talking-to-him"
        : "fighting-the-kendal-the-kendal-trying-to-pick-up-the-corpse-of-woman-before-killing-him");
      return;
    }
    if (hasCorpse(player)) {
      event.handled = true;
      playVariant(player, KENDAL_NPC_ID, "fighting-the-kendal-the-kendal-trying-to-pick-up-another-corpse");
      return;
    }
    if (freeSlots(player) <= 0) {
      event.handled = true;
      player.getInventory().full();
      return;
    }
    if (event.casting) return;
    later(player, CORPSE_RESPAWN_TICKS, () => {
      if (insideLair(player.getLocation())) ensureCorpse(player);
    });
  }

  function handleLairEnter({ player }) {
    ensureCorpse(player);
  }

  function handleLairExit({ player }) {
    endFight(player);
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function useRopeOnBoulder(event) {
    const { player, objectId, itemId } = event;
    if (objectId !== BOULDER_OBJECT_ID || itemId !== ROPE_ITEM_ID) return;
    event.handled = true;
    if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < CAMP_ENTRY_AGILITY_LEVEL) {
      player.sendMessage(`You need an Agility level of ${CAMP_ENTRY_AGILITY_LEVEL} to climb down here.`);
      return;
    }
    crossings.climbDownRope(player);
  }

  function climbRockslide(event) {
    const { player, objectId } = event;
    if (objectId !== ROCKSLIDE_OBJECT_ID) return;
    event.handled = true;
    const stage = quest.getStage(player);
    const entering = player.getLocation().getY() < ROCKSLIDE_TILE.getY();
    // The rockslide is 2 tiles wide (2760-2761); the climb keeps the column the player stands in.
    const column = Math.min(ROCKSLIDE_TILE.getX() + 1, Math.max(ROCKSLIDE_TILE.getX(), player.getLocation().getX()));
    // He keeps a player out before the quest, but not in: the rope leads into the camp at any stage.
    if (entering && stage < STAGE_STARTED) {
      startTranscript(api, player, GUARD_ENTRANCE_NPC_ID, GUARD_PAGE, "guard-at-entrance-to-mountain-camp-climbing-over-the-rockslide-entering-before-mountain-daughter-quest");
      return;
    }
    const says = stage >= STAGE_COMPLETE ? "entering-or-exiting-after-mountain-daughter-quest"
      : entering ? "entering-during-mountain-daughter-quest" : "exiting-before-or-during-mountain-daughter-quest";
    // The guard has his say first, and the climb follows once it is continued (a35486c4 t897-t900).
    climbing.set(player, { from: player.getLocation().clone(), column, entering });
    startTranscript(api, player, GUARD_ENTRANCE_NPC_ID, GUARD_PAGE, `guard-at-entrance-to-mountain-camp-climbing-over-the-rockslide-${says}`,
      (steps) => [...steps, { type: "action", id: CLIMB_ROCKSLIDE_STEP }]);
  }

  function digMud(event) {
    const { player } = event;
    event.handled = true;
    if (has(player, MUD_ITEM_ID)) return;
    if (freeSlots(player) <= 0) {
      player.getInventory().full();
      return;
    }
    crossings.digMud(player, () => {
      if (has(player, MUD_ITEM_ID) || !give(player, MUD_ITEM_ID)) return;
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "crisis-the-shining-pool-gathering-the-mud");
    });
  }

  /**
   * The southern tent's flaps (rsprox.com 53fafec2fb674c3eb73e5a90199f92af t21642-t21645). On the way out with half the rock
   * the guard asks about it first (a35486c48f65468fb04055209e28f1aa t1283-t1297).
   */
  function goThroughTentDoor(event) {
    const { player, object } = event;
    event.handled = true;
    const inside = stillAt(player, object.getLocation());
    if (inside && has(player, HALF_A_ROCK_ITEM_ID)) {
      leavingTent.set(player, object);
      startTranscript(api, player, TENT_GUARD_NPC_ID, PAGE, "making-peace-exiting-tent-with-half-a-rock",
        (steps) => [...steps, { type: "action", id: LEAVE_TENT_STEP }]);
      return;
    }
    if (!inside) player.sendMessage("You go into the peculiar looking tent.");
    walkThroughTentDoor(player, object);
  }

  /** Both flaps are drawn open for two ticks while the player walks to the other side. */
  function walkThroughTentDoor(player, flap) {
    const door = flap.getLocation(), [dx, dy] = WALL_SIDES[flap.getFace()], sender = player.getPacketSender();
    const flaps = [...TENT_DOORS].map(([shut, open]) => ({ open, shut: MapObjects.get(shut, new Location(TENT_DOOR_X[shut], door.getY(), door.getZ())) }))
      .filter((row) => row.shut);
    for (const { open, shut } of flaps) sender.sendObject(new GameObject(open, shut.getLocation(), shut.getType(), shut.getFace(), null));
    const had = player.hasFlag(IGNORE_CLIPPING_FLAG);
    player.setFlag(IGNORE_CLIPPING_FLAG, true);
    player.getMovementQueue().reset().addSteps(stillAt(player, door)
      ? new Location(door.getX() + dx, door.getY() + dy, door.getZ()) : door.clone());
    later(player, 2, () => {
      if (!had) player.removeFlag(IGNORE_CLIPPING_FLAG);
      for (const { shut } of flaps) sender.sendObject(shut);
    });
  }

  function climbTallTree(event) {
    const { player, objectId } = event;
    if (objectId !== TALL_TREE_OBJECT_ID) return;
    event.handled = true;
    if (!flag(player, MUD_ATTRIBUTE)) {
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "crisis-the-shining-pool-attempting-to-climbing-the-slippery-tree");
      return;
    }
    crossings.climbTree(player);
  }

  function useMudOnTree(event) {
    const { player, objectId, itemId } = event;
    if (objectId !== TALL_TREE_OBJECT_ID || itemId !== MUD_ITEM_ID) return;
    event.handled = true;
    if (flag(player, MUD_ATTRIBUTE)) return;
    player.getInventory().deleteNumber(MUD_ITEM_ID, 1);
    setFlag(player, MUD_ATTRIBUTE, true);
    player.sendMessage("Great, now the tree bark isn't slippery anymore!"); // a35486c4 t527
  }

  function useItemOnClump(event) {
    const { player, objectId, itemId } = event;
    if (objectId !== CLUMP_OF_ROCKS_OBJECT_ID) return;
    const use = isBrokenPole(itemId) ? "broken" : isPoleOrStaff(itemId) ? "ok" : "bad";
    event.handled = true;
    if (use === "ok") {
      crossings.vaultRocks(player, toolWord(itemId));
      return;
    }
    clumpUse.set(player, use);
    playVariant(player, SCENERY_SPEAKER_NPC_ID, "crisis-using-the-mud-on-the-tree-jumping-across-the-clump-of-rocks");
    if (use === "bad") player.moveTo(SHORE_TILE);
  }

  /** The jump and the pole both start from the shore, as no tile a player can stand on there touches the rocks. */
  function approachClump(event) {
    if (event.objectId === CLUMP_OF_ROCKS_OBJECT_ID) event.approachRange = CLUMP_APPROACH_RANGE;
  }

  function jumpAcrossClump(event) {
    const { player, objectId } = event;
    if (objectId !== CLUMP_OF_ROCKS_OBJECT_ID) return;
    event.handled = true;
    const equipped = player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.();
    const tool = isPoleOrStaff(equipped) ? equipped : heldPoleOrStaff(player);
    if (tool !== null) {
      crossings.vaultRocks(player, toolWord(tool));
      return;
    }
    clumpUse.set(player, "bad");
    playVariant(player, SCENERY_SPEAKER_NPC_ID, "crisis-using-the-mud-on-the-tree-jumping-across-the-clump-of-rocks");
    player.moveTo(SHORE_TILE);
  }

  const toolWord = (itemId) => (/staff/i.test(itemName(itemId)) ? "staff" : "pole");

  function heldPoleOrStaff(player) {
    for (const item of player.getInventory().getItems()) {
      const itemId = item?.getId?.();
      if (Number.isInteger(itemId) && itemId >= 0 && isPoleOrStaff(itemId)) return itemId;
    }
    return null;
  }

  /** Jump-across without a plank: live falls in and wades out on the north shore (t23447-t23457). */
  function jumpFlatStone(event) {
    const { player, objectId } = event;
    if (objectId !== FLAT_STONE_RETURN_OBJECT_ID) return;
    event.handled = true;
    crossings.fallOffStones(player);
  }

  // rsprox 923175 (rev 243, members world, Woodcutting 55, bronze axe): the tree splinters 10, 2, 6 and 2 ticks after
  // the swing, the woodcutting roll's own rhythm (first roll 2 ticks after the swing, then every 4, the axe
  // animation replayed with each miss). The cache calls it a "Dead tree", which Woodcutting cuts on the normal chart.
  const PASSAGE_FIRST_ROLL_TICKS = 2;
  const PASSAGE_ROLL_INTERVAL_TICKS = 4;
  const PASSAGE_TREE_CHART = Woodcutting.TREES.find((tree) => tree.name === "normal tree");
  /** The chop in progress per player, so a second click on the same tree does not start another. */
  const passageChops = new WeakMap();

  function chopPassageTree(event) {
    const { player, object } = event;
    event.handled = true;
    const request = { player, itemId: null, axe: null };
    api.emitCustomEvent("woodcutting:axe", request);
    if (!request.axe) {
      player.sendMessage("You need an axe to chop down this tree.");
      return;
    }
    const tree = object?.getLocation?.() ?? player.getLocation();
    const from = player.getLocation().clone();
    const current = passageChops.get(player);
    if (current?.task?.isRunning?.() && current.tree.equals(tree) && stillAt(player, current.from)) return;
    const chop = { tree, from, task: null };
    passageChops.set(player, chop);
    const axe = request.axe;
    player.sendMessage("You swing your axe at the tree.");
    animate(player, axe.animationId);
    const hold = lockMovement(player);
    const end = () => {
      if (passageChops.get(player) === chop) passageChops.delete(player);
      unlockMovement(player, hold);
    };
    const attempt = () => {
      if (passageChops.get(player) !== chop || player.isRegistered?.() === false || !stillAt(player, from)) {
        end();
        return;
      }
      const level = player.getSkillManager().getCurrentLevel(Skill.WOODCUTTING);
      if (Math.random() >= Woodcutting.calculateCutChance(level, PASSAGE_TREE_CHART, axe)) {
        animate(player, axe.animationId);
        roll(PASSAGE_ROLL_INTERVAL_TICKS);
        return;
      }
      end();
      player.sendMessage("The dead wood splinters into useless pieces.");
      player.sendMessage("You step over the tree stump.");
      animate(player, -1);
      stumpPassageTree(tree);
      player.moveTo(acrossFrom(from, tree));
    };
    function roll(delay) {
      chop.task = new CountdownTask(player, delay, attempt);
      TaskManager.submit(chop.task);
    }
    roll(PASSAGE_FIRST_ROLL_TICKS);
  }

  /** The stump's Step-over while the tree is down (wiki; no recording of a 5905 click). */
  function stepOverStump(event) {
    const { player, object } = event;
    event.handled = true;
    const stump = object?.getLocation?.();
    if (!stump) return;
    player.sendMessage("You step over the tree stump.");
    player.moveTo(acrossFrom(player.getLocation(), stump));
  }

  /** Live swaps the tree for its stump (5905, shared zone update) as the player steps over and
   *  puts it back 11 ticks later (rsprox 105827 t23482-t23493). */
  function stumpPassageTree(location) {
    const tree = MapObjects.get(PASSAGE_DEAD_TREE_OBJECT_ID, location);
    if (!tree) return;
    const stump = new GameObject(PASSAGE_TREE_STUMP_OBJECT_ID, tree.getLocation().clone(), tree.getType(),
      tree.getFace(), tree.getPrivateArea?.());
    ObjectManager.deregister(tree, true);
    ObjectManager.register(stump, true);
    TaskManager.submit(new CountdownTask(stump, PASSAGE_TREE_RESPAWN_TICKS, () => {
      const current = MapObjects.get(PASSAGE_TREE_STUMP_OBJECT_ID, stump.getLocation());
      if (current) ObjectManager.deregister(current, true);
      ObjectManager.register(tree, true);
    }));
  }

  function usePlankOnFlatStone(event) {
    const { player, objectId, itemId } = event;
    if (!isPlank(itemId)) return;
    if (objectId === FLAT_STONE_OBJECT_ID) {
      event.handled = true;
      crossings.walkPlank(player);
      return;
    }
    if (objectId === FLAT_STONE_RETURN_OBJECT_ID) {
      event.handled = true;
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "crisis-using-the-mud-on-the-tree-returning-to-shore");
    }
  }

  const ROCK_VARIANT = "making-peace-removing-the-half-a-rock-from-the-ancient-rock";
  /** The scene this step starts: the box before it has been continued. */
  const PICK_ROCK_STEP = "pick-ancient-rock";

  function usePickaxeOnAncientRock(event) {
    const { player, objectId, object, itemId } = event;
    if (!isPickaxe(itemId)) return;
    event.handled = true;
    if (relationsOf(player) < 30 || quest.isComplete(player)) return;
    const play = (select) => startTranscript(api, player, SCENERY_SPEAKER_NPC_ID, PAGE, ROCK_VARIANT, select);
    if (objectId === scenes.SPLIT_ROCK_OBJECT_ID) return play((steps) => steps.filter((step) => step.id === "YhPP6_"));
    if (has(player, HALF_A_ROCK_ITEM_ID)) return play((steps) => steps.filter((step) => step.id === "3xTupz"));
    pickingRock.set(player, { rock: object, from: player.getLocation().clone() });
    // The variant opens with the tent's own message, which the flaps send.
    play((steps) => [steps.find((step) => step.id === "zff_6e"), { type: "action", id: PICK_ROCK_STEP }]);
  }

  /** Swings, and the half with its box six ticks later (a35486c4 t1271-t1277). */
  function pickAncientRock(player) {
    const pick = pickingRock.get(player);
    pickingRock.delete(player);
    if (!pick || !stillAt(player, pick.from)) return;
    scenes.pickAncientRock(player, pick.rock, {
      take() {
        if (!has(player, HALF_A_ROCK_ITEM_ID) && !give(player, HALF_A_ROCK_ITEM_ID)) return;
        setRelations(player, 40);
        startTranscript(api, player, SCENERY_SPEAKER_NPC_ID, PAGE, ROCK_VARIANT, (steps) => steps.filter((step) => step.id === "TSkyF9"));
      },
      taken: () => startTranscript(api, player, SCENERY_SPEAKER_NPC_ID, PAGE, ROCK_VARIANT, (steps) => steps.filter((step) => step.id === "YhPP6_")),
    });
  }

  function pickThornyBush(event) {
    const { player, objectId } = event;
    if (objectId !== THORNY_BUSHES_OBJECT_ID) return;
    event.handled = true;
    const stage = quest.getStage(player);
    if (stage < STAGE_HELPING || quest.isComplete(player)) return;
    if (foodOf(player) < 10) return;
    playVariant(player, SCENERY_SPEAKER_NPC_ID, "finding-food-obtaining-the-white-pearl-seed");
  }

  /** The seed takes the fruit's slot (a9ef9779 t96). */
  function eatWhitePearl(event) {
    const { player, itemId } = event;
    if (itemId !== WHITE_PEARL_ITEM_ID || !has(player, WHITE_PEARL_ITEM_ID)) return false;
    event.handled = true;
    if (has(player, WHITE_PEARL_SEED_ITEM_ID)) player.getInventory().deleteNumber(WHITE_PEARL_ITEM_ID, 1);
    else swapItem(player, WHITE_PEARL_ITEM_ID, WHITE_PEARL_SEED_ITEM_ID);
    animate(player, EAT_SEQ);
    player.getPacketSender().sendSoundEffect(EAT_SOUND);
    player.heal(WHITE_PEARL_HEALS);
    player.sendMessage("You eat the White Pearl and spit out the seed when you're done. Mmm, tasty.");
  }

  function listenToShiningPool(event) {
    const { player, objectId } = event;
    if (!SHINING_POOL_OBJECT_IDS.has(objectId)) return;
    event.handled = true;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return;
    if (!onIsland(player)) {
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "crisis-the-shining-pool-listening-to-the-outer-shining-pools");
      return;
    }
    if (stage <= STAGE_STARTED) {
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "crisis-using-the-mud-on-the-tree-listening-to-the-center-shining-pool");
      return;
    }
    if (stage === STAGE_HELPING) {
      playVariant(player, SCENERY_SPEAKER_NPC_ID, talks.bothTasksDone(player)
        ? "fighting-the-kendal-shining-pool"
        : "crisis-using-the-mud-on-the-tree-talking-to-asleif-again");
      return;
    }
    if (stage === STAGE_KENDAL || stage === STAGE_FIGHT) {
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "fighting-the-kendal-shining-pool-talking-to-asleif-again");
      return;
    }
    if (stage === STAGE_CORPSE) {
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "fighting-the-kendal-talking-to-shining-pool-before-hamal");
      return;
    }
    if (stage === STAGE_BURIAL) {
      playVariant(
        player,
        SCENERY_SPEAKER_NPC_ID,
        flag(player, BURIED_ATTRIBUTE)
          ? "fighting-the-kendal-listening-to-the-shining-pool-before-building-the-cairn"
          : "fighting-the-kendal-listening-to-the-shining-pool-before-laying-asleif-to-rest"
      );
    }
  }

  function useRocksOnMound(event) {
    const { player, objectId, itemId } = event;
    if (!BURIAL_SITE_OBJECT_IDS.has(objectId) || itemId !== MUDDY_ROCK_ITEM_ID) return;
    event.handled = true;
    if (!flag(player, BURIED_ATTRIBUTE) || quest.getStage(player) !== STAGE_BURIAL) return;
    if (rockCount(player) < CAIRN_ROCKS) {
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "fighting-the-kendal-listening-to-the-shining-pool-before-building-the-cairn-building-the-cairn");
      return;
    }
    scenes.buildCairn(player, {
      place() {
        if (rockCount(player) < CAIRN_ROCKS) return false;
        player.getInventory().deleteNumber(MUDDY_ROCK_ITEM_ID, CAIRN_ROCKS);
        setFlag(player, CAIRN_ATTRIBUTE, true);
        player.sendMessage("You think you can hear a soft 'thank you' as the singing quietens down.");
        return true;
      },
      end: () => { if (player.isRegistered()) finishCairn(player); }, // a logout finishes it at the next login
    });
  }

  function enterCave(event) {
    const { player, objectId } = event;
    if (objectId !== CAVE_ENTRANCE_OBJECT_ID) return;
    event.handled = true;
    const stage = quest.getStage(player);
    if (quest.isComplete(player) || stage < STAGE_KENDAL) {
      playVariant(player, SCENERY_SPEAKER_NPC_ID, "crisis-using-the-mud-on-the-tree-attempting-to-enter-the-cave");
      return;
    }
    playVariant(player, SCENERY_SPEAKER_NPC_ID, "fighting-the-kendal-entering-the-cave");
    player.moveTo(LAIR_ENTRY_TILE);
    handleLairEnter({ player });
  }

  function exitCave(event) {
    const { player, objectId } = event;
    if (!CAVE_EXIT_OBJECT_IDS.has(objectId)) return;
    event.handled = true;
    playVariant(player, SCENERY_SPEAKER_NPC_ID, "fighting-the-kendal-the-kendal-leaving-the-cave");
    player.moveTo(CAVE_MOUTH_TILE);
    handleLairExit({ player });
  }

  function handleObjectInteraction(event) {
    const objectId = event.objectId;
    if (objectId === ROCKSLIDE_OBJECT_ID) return climbRockslide(event);
    if (objectId === TALL_TREE_OBJECT_ID) return climbTallTree(event);
    if (objectId === CLUMP_OF_ROCKS_OBJECT_ID) return jumpAcrossClump(event);
    if (objectId === FLAT_STONE_RETURN_OBJECT_ID) return jumpFlatStone(event);
    if (MUD_OBJECT_IDS.has(objectId)) return digMud(event);
    if (TENT_DOORS.has(objectId)) return goThroughTentDoor(event);
    if (SHINING_POOL_OBJECT_IDS.has(objectId)) return listenToShiningPool(event);
    if (objectId === THORNY_BUSHES_OBJECT_ID) return pickThornyBush(event);
    if (objectId === CAVE_ENTRANCE_OBJECT_ID) return enterCave(event);
    if (CAVE_EXIT_OBJECT_IDS.has(objectId)) return exitCave(event);
    if (objectId === PASSAGE_DEAD_TREE_OBJECT_ID) return chopPassageTree(event);
    if (objectId === PASSAGE_TREE_STUMP_OBJECT_ID) return stepOverStump(event);
  }

  function handleItemOnObject(event) {
    const objectId = event.objectId;
    if (objectId === BOULDER_OBJECT_ID) return useRopeOnBoulder(event);
    if (objectId === TALL_TREE_OBJECT_ID) return useMudOnTree(event);
    if (objectId === CLUMP_OF_ROCKS_OBJECT_ID) return useItemOnClump(event);
    if (objectId === FLAT_STONE_OBJECT_ID || objectId === FLAT_STONE_RETURN_OBJECT_ID) return usePlankOnFlatStone(event);
    if (objectId === ANCIENT_ROCK_OBJECT_ID || objectId === scenes.SPLIT_ROCK_OBJECT_ID) return usePickaxeOnAncientRock(event);
    if (BURIAL_SITE_OBJECT_IDS.has(objectId)) return useRocksOnMound(event);
  }

  // ==========================================================================
  // Brundt (The Fremennik Trials owns his default variant selector)
  // ==========================================================================

  function talkToBrundt(event) {
    const { player, npcId } = event;
    if (!BRUNDT_NPC_IDS.has(npcId)) return false;
    if (quest.getStage(player) < STAGE_HELPING) return false;
    const relations = relationsOf(player);
    if (relations < 10 || flag(player, HAMAL_TOLD_PEACE_ATTRIBUTE) || quest.getStage(player) >= STAGE_KENDAL) return false;
    event.handled = true;
    if (relations < 30) {
      playVariant(player, BRUNDT_NPC_ID, "making-peace-brundt-the-chieftain");
      return true;
    }
    if (relations < 40) {
      playVariant(player, BRUNDT_NPC_ID, "making-peace-talking-to-brundt-before-receiving-the-rock");
      return true;
    }
    if (relations < 50) {
      playVariant(player, BRUNDT_NPC_ID, "making-peace-talking-to-brundt-the-chieftain-after-obtaining-half-a-rock");
      return true;
    }
    playVariant(player, BRUNDT_NPC_ID, relations < 60
      ? "making-peace-talking-to-brundt-the-chieftain-again"
      : "making-peace-talking-to-brundt-the-chieftain-after-delivering-the-guarantee");
    return true;
  }

  // ==========================================================================
  // Login / logout
  // ==========================================================================

  function handleLogin({ player }) {
    refreshQuestList(player);
    endFight(player);
    if (insideLair(player.getLocation())) handleLairEnter({ player });
    sendNativeVarbits(player);
    if (flag(player, CAIRN_ATTRIBUTE)) finishCairn(player); // logged out between the last rock and the scroll
  }

  function handleStageChanged({ player, key }) {
    if (key === quest.key) sendNativeVarbits(player);
  }

  function handleLogout({ player }) {
    endFight(player);
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I agreed to help Hamal the Chieftain find his missing daughter.</str>",
        "<str>Her spirit asked me to make peace with Rellekka and find new food.</str>",
        "<str>I killed the Kendal and buried Asleif with her necklace on the island.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_BURIAL) {
      return [
        "<str>I agreed to help Hamal the Chieftain find his missing daughter.</str>",
        "<str>I convinced Hamal of Asleif's death and he asked for a burial.</str>",
        "",
        flag(player, BURIED_ATTRIBUTE)
          ? "I need to build a cairn on Asleif's burial mound with 5 muddy rocks."
          : "I need to bury Asleif on the island with one of her possessions.",
      ];
    }
    if (stage >= STAGE_CORPSE) {
      if (hasCorpse(player)) {
        return [
          "<str>I agreed to help Hamal the Chieftain find his missing daughter.</str>",
          "<str>I killed the Kendal and recovered Asleif's corpse.</str>",
          "",
          "I should take Asleif's corpse to <col=800000>Hamal</col>.",
        ];
      }
      return [
        "<str>I agreed to help Hamal the Chieftain find his missing daughter.</str>",
        "<str>The Kendal is dead. I should take Asleif's remains from his cave.</str>",
      ];
    }
    if (stage >= STAGE_KENDAL) {
      return [
        "<str>I agreed to help Hamal the Chieftain find his missing daughter.</str>",
        "<str>I made peace with Rellekka and found the White Pearl fruit.</str>",
        "",
        "Asleif's spirit says the creature that killed her dragged her north.",
        "I should enter the <col=800000>cave</col> by the pool.",
      ];
    }
    if (stage >= STAGE_HELPING) {
      const lines = [
        "<str>I agreed to help Hamal the Chieftain find his missing daughter.</str>",
        "<str>Asleif's spirit asked me to help her tribe survive.</str>",
        "",
      ];
      lines.push(
        relationsOf(player) >= 60
          ? "<str>I made peace between the camp and Rellekka.</str>"
          : "I need to make peace between the camp and <col=800000>Rellekka</col>."
      );
      lines.push(
        foodOf(player) >= 20
          ? "<str>I found the camp a new supply of food.</str>"
          : "I need to find a new food supply for the camp."
      );
      return lines;
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>I agreed to help Hamal the Chieftain look for his daughter, Asleif.</str>",
        "",
        "I should search for clues by the <col=800000>shining pool</col> north-west",
        "of the Mountain Camp, and speak to her fiance <col=800000>Ragnar</col>.",
      ];
    }
    return [
      "I can start this quest by speaking to <col=800000>Hamal the Chieftain</col>",
      "in the <col=800000>Mountain Camp</col>, east of Rellekka.",
      "",
      "I will need a rope, pickaxe, axe, plank and gloves.",
    ];
  }

  // ==========================================================================
  // Rewards
  // ==========================================================================

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.ATTACK, 1000);
    player.getSkillManager().addExperiences(Skill.PRAYER, 2000);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(RELATIONS_ATTRIBUTE);
  api.persistAttribute(FOOD_ATTRIBUTE);
  api.persistAttribute(MUD_ATTRIBUTE);
  api.persistAttribute(NECKLACE_ATTRIBUTE);
  api.persistAttribute(KENDAL_DEAD_ATTRIBUTE);
  api.persistAttribute(BURIAL_TASK_ATTRIBUTE);
  api.persistAttribute(BURIED_ATTRIBUTE);
  api.persistAttribute(CAIRN_ATTRIBUTE);
  for (const key of [KENDAL_MET_ATTRIBUTE, KENDAL_UNMASKED_ATTRIBUTE, KENDAL_CHALLENGED_ATTRIBUTE,
    HAMAL_BRIEFED_ATTRIBUTE, HAMAL_TOLD_PEACE_ATTRIBUTE, HAMAL_CONVINCED_ATTRIBUTE]) api.persistAttribute(key);

  quest = registerQuest(api, {
    combatNpcIds: () => [KENDAL_FIGHTING_NPC_ID],
    key: "mountain_daughter",
    name: "Mountain Daughter",
    varpId: VARP_MOUNTAIN_DAUGHTER,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.PRAYER.getIndex(), amount: 2000, label: "Prayer" },
      { skillId: Skill.ATTACK.getIndex(), amount: 1000, label: "Attack" },
    ],
    // The scroll and its jingle: rsprox.com a9ef97797f5b42799d7db87cf93980b7 t1175.
    scrollItemId: BEARHEAD_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 166,
    rewardItemLabel: "A Bearhead",
    buildJournal,
    onReward: grantReward,
  });

  const talks = require("../mountaindaughter/Talks.MountainDaughter")(api, {
    STAGE: { STARTED: STAGE_STARTED, HELPING: STAGE_HELPING, KENDAL: STAGE_KENDAL, FIGHT: STAGE_FIGHT, CORPSE: STAGE_CORPSE, BURIAL: STAGE_BURIAL },
    ITEM: { HALF_A_ROCK: HALF_A_ROCK_ITEM_ID, SAFETY_GUARANTEE: SAFETY_GUARANTEE_ITEM_ID, WHITE_PEARL: WHITE_PEARL_ITEM_ID, WHITE_PEARL_SEED: WHITE_PEARL_SEED_ITEM_ID },
    ATTRIBUTE: { KENDAL_MET: KENDAL_MET_ATTRIBUTE, KENDAL_UNMASKED: KENDAL_UNMASKED_ATTRIBUTE, KENDAL_CHALLENGED: KENDAL_CHALLENGED_ATTRIBUTE,
      HAMAL_BRIEFED: HAMAL_BRIEFED_ATTRIBUTE, HAMAL_TOLD_PEACE: HAMAL_TOLD_PEACE_ATTRIBUTE, HAMAL_CONVINCED: HAMAL_CONVINCED_ATTRIBUTE,
      BURIAL_TASK: BURIAL_TASK_ATTRIBUTE },
    HAMAL_NPC_ID, has, flag, setFlag, swapItem, relationsOf, setRelations, foodOf, setFood, hamalBriefed,
    stage: (player) => quest.getStage(player),
    setStage: (player, stage) => quest.setStage(player, stage),
    isFremennik: (player) => hasQuest(player, FREMENNIK_TRIALS_KEY),
    madeMiscellaniaPeace: (player) => hasQuest(player, THRONE_OF_MISCELLANIA_KEY),
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onNpcInteraction("Brundt the Chieftain", { "Talk-to": talkToBrundt });
  api.onNpcInteraction("The Kendal", { "Talk-to": talkToKendal });
  api.onCanAttack(handleCanAttack);
  api.onNpcAttackOption(attackKendal);
  api.onNpcDeathAnimation(kendalFalls);
  api.onCustomEvent("npc-drops:roll", noBearheadDrop);
  api.onGroundItemPickup(handleGroundItemPickup, { atCast: true });
  api.onItemAction("Corpse of woman", { Bury: buryAsleif });
  api.onItemAction("White pearl", { Eat: eatWhitePearl });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onObjectInteraction(handleObjectInteraction);
  api.onObjectRoute(approachClump);
  api.onZoneEnter(LAIR_ZONE, handleLairEnter);
  api.onZoneExit(LAIR_ZONE, handleLairExit);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
