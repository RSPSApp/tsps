/**
 * Troubled Tortugans (members).
 *
 * The words come from the "Troubled Tortugans" transcript page (npc-dialogues.json). Message
 * boxes, object messages, timings, tiles, journal and varbits follow RSProx capture 235/3456,
 * a complete playthrough. The lair is in ../troubledtortugans/Cave, the Little Pearl in
 * ../troubledtortugans/Pearl, Chet and his coral patches in ../troubledtortugans/Nurseries.
 *
 * Stages (varbit 18321 "tt", varp 4961 bits 0-5): 2 started, 4 first talk done, 6 bandages
 * used, 7 Floopa introduced, 8 she will board, 10 aboard, 12 docked, 13 Floopa sent to
 * Raley, 14 allowed to stay, 16 Raley met, 18 repairs given, 20 repairs done, 22 tracking,
 * 24 trail found, 26 lair found, 28 lair cleared, 30 inside, 32 Gryphon dead, 34 Little
 * Pearl news, 36 arrival cutscene, 38 Shellbane fight, 40 Shellbane dead, 42 Korel told,
 * 44 complete.
 *
 * Other varbits: 18322-18326 the five tracking finds, 18327-18332 the six repairs (1 Repair
 * shown, 2 repaired), 18333 the free shield (1 offered, 2 given; Blunn then trades) and
 * 18337 Floopa in Raley's house (1 injured, 2 recovered). The NPCs that come and go are cache
 * multinpcs on these, spawned from npc-spawns.json.
 *
 * Rewards (OSRS Wiki and the captured scroll): 1 Quest point, 10,000 Sailing XP, 8,000
 * Slayer XP, the Great Conch.
 *
 * Gaps:
 * - Pandemonium completion is checked through the public quest:is-complete event; the six
 *   skill levels follow Quest Helper (Slayer/Construction/Sailing/Hunter unboosted,
 *   Woodcutting/Crafting boostable).
 * - The quest cave Gryphon's knockback is the ordinary gryphon's (npcs/Gryphons.plugin.js): the Wiki
 *   gives it one, the capture shows none, so how often and how hard are the ordinary gryphon's.
 * - The journal from stage 36 on is the Wiki's words (troubledtortugans/Journal), not a capture.
 * - The Shellbane specials are the post-quest boss's, which the capture's whirlwinds match.
 * - The at-sea Floopa lines were not recorded.
 */
const Saws = require("../../items/Saws");

module.exports = function registerTroubledTortugansQuest(api) {
  const {
    ActionDialogue,
    Animation,
    DialogueChainBuilder,
    Item,
    ItemIdentifiers,
    ItemStatementDialogue,
    Location,
    NpcIdentifiers,
    Skill,
    StatementDialogue,
  } = api.core;
  const { registerQuest, questClosed, refreshQuestList, startTranscript, loadTranscripts, questStartMessage, openLongScroll } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const createTortugansLair = require("../troubledtortugans/Cave.TroubledTortugans");
  const createTortugansPearl = require("../troubledtortugans/Pearl.TroubledTortugans");
  const createCoralNurseries = require("../troubledtortugans/Nurseries.TroubledTortugans");
  const { journalLines } = require("../troubledtortugans/Journal.TroubledTortugans");

  // NPCs (cache ids). Several are multinpcs: a click reports the transformed id, the entity
  // keeps the spawned base id.
  const ISLAND_TORTUGAN_RAW_NPC_ID = 14986; // tt_floopa_island, multinpc 14990-14992
  const BOAT_FLOOPA_NPC_ID = 14987; // tt_floopa_boat, on the player's deck at sea
  const DOCK_FLOOPA_NPC_ID = 14988; // tt_floopa_conch_docks, shown at stage 12
  const HOUSE_FLOOPA_NPC_ID = 14989; // tt_floopa_conch_house, by varbit 18337
  const INJURED_TORTUGAN_NPC_IDS = new Set([
    ISLAND_TORTUGAN_RAW_NPC_ID,
    NpcIdentifiers.INJURED_TORTUGAN, // 14990
    NpcIdentifiers.INJURED_TORTUGAN_2, // 14991
  ]);
  const FLOOPA_NPC_IDS = new Set([
    HOUSE_FLOOPA_NPC_ID,
    NpcIdentifiers.FLOOPA, // 14992
    NpcIdentifiers.FLOOPA_2, // 14993
    NpcIdentifiers.FLOOPA_3, // 14994
    NpcIdentifiers.FLOOPA_4, // 15012
  ]);
  const KOREL_NPC_IDS = new Set([
    14995, 14996, 14997, // docks, Raley's house, Little Pearl multinpcs
    NpcIdentifiers.ELDER_KOREL, // 14998
    NpcIdentifiers.ELDER_KOREL_2, // 14999
    NpcIdentifiers.ELDER_KOREL_3, // 15000, after the Shellbane
  ]);
  const RALEY_NPC_IDS = new Set([NpcIdentifiers.ELDER_RALEY]); // 15002
  const HUBBER_NPC_IDS = new Set([15003, 15005]);
  const ROOT_NPC_IDS = new Set([15006, 15008]);
  const BLUNN_NPC_IDS = new Set([
    NpcIdentifiers.ELDER_BLUNN, // 14837
    NpcIdentifiers.ELDER_BLUNN_2, // 14838, trade variant
  ]);
  const KRILL_NPC_IDS = new Set([NpcIdentifiers.ELDER_KRILL, NpcIdentifiers.ELDER_KRILL_2]); // 14834/14835
  const STROM_NPC_IDS = new Set([NpcIdentifiers.ELDER_STROM, NpcIdentifiers.ELDER_STROM_2]); // 14831/14832
  const COCO_NPC_IDS = new Set([NpcIdentifiers.ELDER_COCO, NpcIdentifiers.ELDER_COCO_2]); // 14828/14829
  const MAG_NPC_IDS = new Set([NpcIdentifiers.MAG, NpcIdentifiers.MAG_2]); // 14840/14841
  const REGGLE_NPC_IDS = new Set([NpcIdentifiers.ELDER_REGGLE, NpcIdentifiers.ELDER_REGGLE_2]); // 14843/14844

  // Items (cache ids; ItemIdentifiers comments).
  const SEAWEED_ITEM_ID = ItemIdentifiers.SEAWEED; // 401
  const PALM_LEAF_ITEM_ID = ItemIdentifiers.PALM_LEAF; // 2339
  const MAKESHIFT_BANDAGES_ITEM_ID = ItemIdentifiers.MAKESHIFT_BANDAGES; // 31392
  const TORTUGAN_SCUTE_ITEM_ID = ItemIdentifiers.TORTUGAN_SCUTE; // 31393
  const SEA_SHELL_ITEM_ID = ItemIdentifiers.SEA_SHELL; // 31395
  const LIST_OF_REPAIRS_ITEM_ID = ItemIdentifiers.LIST_OF_REPAIRS; // 31397
  const TORTUGAN_SHIELD_ITEM_ID = ItemIdentifiers.TORTUGAN_SHIELD; // 31398
  const JATOBA_LOGS_ITEM_ID = ItemIdentifiers.JATOBA_LOGS; // 32902
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER; // 2347

  // Quest objects. The repaired walls/stalls/crates are cache multi-locs whose placed ids
  // have no cache names, so the base placement ids are constants here.
  const KRILL_STALL_OBJECT_ID = 58420; // varbit 18327
  const COCO_STALL_OBJECT_ID = 58421; // varbit 18331
  const STROM_CRATE_OBJECT_ID = 58422; // varbit 18330
  const COCO_CRATE_OBJECT_ID = 58423; // varbit 18332
  const KRILL_WALL_OBJECT_ID = 58424; // varbit 18328
  const STROM_WALL_OBJECT_ID = 58425; // varbit 18329
  const QUEST_GRYPHON_NPC_IDS = new Set([15009, 15010]); // the lair's and the Little Pearl's
  const PALM_OBJECT_IDS = new Set([58415, 58416, 58417]); // island palms, Shake
  const GRYPHON_CAVE_OBJECT_IDS = new Set([57908, 57915]); // the west and east gryphon caves, shut until the quest is done
  // The five finds in order (capture 3456): other plants and rockslides show nothing.
  const TRAIL = [
    { objectId: 58445, x: 3167, y: 2410 }, // the monument in town
    { objectId: 58455, x: 3128, y: 2423 },
    { objectId: 58467, x: 3127, y: 2447 },
    { objectId: 58461, x: 3137, y: 2468 },
    { objectId: 58461, x: 3151, y: 2474 },
  ];
  const MONUMENT_OBJECT_ID = TRAIL[0].objectId;
  const ROCKSLIDE_OBJECT_IDS = new Set([58467, 58470]);
  // Every tracking plant and rockslide; other quests' plants of the same name are not ours.
  const TERRAIN_OBJECT_IDS = new Set([58449, 58452, 58455, 58458, 58461, 58464, ...ROCKSLIDE_OBJECT_IDS]);

  // Varbits ("tt" family).
  const VARP_TROUBLED_TORTUGANS = 4961; // "tt" stage and repair bits
  const VARBIT_STAGE = 18321; // "tt", bits 0-5
  const VARBIT_TRAIL = [18322, 18323, 18324, 18325, 18326]; // hunting trail 1-5
  const VARBIT_REPAIR_KRILL_STALL = 18327;
  const VARBIT_REPAIR_KRILL_WALL = 18328;
  const VARBIT_REPAIR_STROM_WALL = 18329;
  const VARBIT_REPAIR_STROM_CRATES = 18330;
  const VARBIT_REPAIR_COCO_STALL = 18331;
  const VARBIT_REPAIR_COCO_CRATES = 18332;
  const VARBIT_FREE_SHIELD = 18333;
  const VARBIT_FLOOPA_HOUSE = 18337; // floopa_conch_vis
  const VARBIT_BOARDED_BOAT = 19136;
  const SHIELD_OFFERED = 1;
  const SHIELD_GIVEN = 2;

  // Varbit 18321 values, as the capture sets them.
  const STAGE_STARTED = 2;
  const STAGE_BANDAGES_MADE = 4;
  const STAGE_BANDAGES_USED = 6;
  const STAGE_FLOOPA_MET = 7;
  const STAGE_SAILING = 8;
  const STAGE_ARRIVED = 10;
  const STAGE_DISEMBARKED = 12;
  const STAGE_KOREL_TALKED = 13;
  const STAGE_KOREL_SENT = 14;
  const STAGE_RALEY_MET = 16;
  const STAGE_REPAIRS_GIVEN = 18;
  const STAGE_REPAIRS_DONE = 20;
  const STAGE_TRACKING = 22;
  const STAGE_TRAIL_FOUND = 24;
  const STAGE_UNBLOCK_CAVE = 26;
  const STAGE_GRYPHON_DEAD = 32;
  const STAGE_PEARL_BRIEFED = 34;
  const STAGE_SHELLBANE_DEAD = 40;
  const STAGE_KOREL_PEARL_TALKED = 42;
  const STAGE_COMPLETE = 44;

  const REPAIR_XP = 80; // per repair (captured, and the OSRS Wiki)
  const SAILING_REWARD_XP = 10000; // OSRS Wiki
  const SLAYER_REWARD_XP = 8000; // OSRS Wiki

  // Quest Helper's skill requirements [skill, level, boostable].
  const REQUIREMENTS = [
    [Skill.SLAYER, 51, false],
    [Skill.CONSTRUCTION, 48, false],
    [Skill.SAILING, 45, false],
    [Skill.HUNTER, 45, false],
    [Skill.WOODCUTTING, 40, true],
    [Skill.CRAFTING, 34, true],
  ];

  const PAGE = "Troubled Tortugans";
  const START_HOOK = "quest:troubled-tortugans:start";
  const REPAIRS_ATTRIBUTE = "troubled-tortugans:repairs";
  const TRAIL_ATTRIBUTE = "troubled-tortugans:trail";
  const FREE_SHIELD_ATTRIBUTE = "troubled-tortugans:free-shield";
  const STAGE_VERSION_ATTRIBUTE = "troubled-tortugans:stage-v2";
  const PEARL_STAGES_ATTRIBUTE = "troubled-tortugans:stage-v3";

  // Variant slugs (transcript page).
  const V_START = "part-1-talking-to-injured-tortugan";
  const V_ISLAND_AGAIN = "part-1-talking-to-injured-tortugan-talking-to-injured-tortugan-again";
  const V_BANDAGES = "part-1-talking-to-injured-tortugan-with-the-makeshift-bandages";
  const V_BOAT = "part-1-talking-to-injured-tortugan-with-the-makeshift-bandages-talking-to-floopa-again";
  const V_ARRIVAL = "part-1-arrival-at-the-great-conch";
  const V_ARRIVAL_AGAIN = "part-1-arrival-at-the-great-conch-talking-to-korel-again";
  const V_RALEY_MEET = "part-2-talking-to-floopa-or-elder-raley";
  const V_RALEY_REPAIRS = "part-2-talking-to-floopa-or-elder-raley-talking-to-elder-raley-again";
  const V_REPAIRS_DONE = "part-2-finishing-repairs";
  const V_RALEY_TRACK = "part-2-talking-to-floopa-or-elder-raley-2";
  const V_RALEY_TRACK_AGAIN = "part-2-talking-to-floopa-or-elder-raley-talking-to-elder-raley-again-2";
  const V_FLOOPA_AGAIN = "part-2-talking-to-floopa-or-elder-raley-talking-to-floopa-again";
  const V_FLOOPA_REST = "part-2-talking-to-floopa-or-elder-raley-talking-to-floopa-again-2";
  const V_KOREL_TOURIST = "part-2-talking-to-floopa-or-elder-raley-talking-to-elder-korel";
  const V_PEARL_BRIEF = "part-3-talking-to-elder-korel-elder-raley-or-floopa";
  const V_PEARL_KOREL_HURRY = "part-3-talking-to-elder-korel-elder-raley-or-floopa-talking-to-elder-korel-again";
  const V_PEARL_RALEY_HURRY = "part-3-talking-to-elder-korel-elder-raley-or-floopa-talking-to-elder-raley-again";
  const V_PEARL_HURRY_FLOOPA = "part-3-talking-to-elder-korel-elder-raley-or-floopa-talking-to-floopa-again";
  const V_KOREL_PEARL = "part-3-talking-to-elder-korel";
  const V_KOREL_PEARL_AGAIN = "part-3-talking-to-elder-korel-talking-to-elder-korel-again";
  const V_HUBBER = "part-3-talking-to-elder-hubber";
  const V_ROOT = "part-3-talking-to-elder-root";
  const V_FINAL = "part-3-talking-to-floopa-or-elder-raley";
  const V_EAST_CAVE = "part-1-arrival-at-the-great-conch-attempting-to-enter-the-east-gryphon-caves";
  const V_BLUNN_SHIELD = "part-3-talking-to-elder-blunn";
  const V_BLUNN_RETRY = "part-3-talking-to-elder-blunn-talking-to-elder-blunn-after-failing-to-take-the-shield";
  const V_BLUNN_BUSY = "part-1-arrival-at-the-great-conch-talking-to-elder-blunn";
  const V_KRILL_BUSY = "part-1-arrival-at-the-great-conch-talking-to-elder-krill";
  const V_KRILL_WELCOME = "part-2-talking-to-floopa-or-elder-raley-talking-to-elder-krill";
  const V_KRILL_THANKS = "part-2-finishing-repairs-talking-to-elder-krill";
  const V_STROM_BUSY = "part-1-arrival-at-the-great-conch-talking-to-elder-strom";
  const V_STROM_WELCOME = "part-2-talking-to-floopa-or-elder-raley-talking-to-elder-strom";
  const V_STROM_THANKS = "part-2-finishing-repairs-talking-to-elder-strom";
  const V_COCO_BUSY = "part-1-arrival-at-the-great-conch-talking-to-elder-coco";
  const V_COCO_WELCOME = "part-2-talking-to-floopa-or-elder-raley-talking-to-elder-coco";
  const V_COCO_THANKS = "part-2-finishing-repairs-talking-to-elder-coco";
  const V_FLOOPA_AT_SEA = "part-1-talking-to-injured-tortugan-with-the-makeshift-bandages-talking-to-floopa-whilst-at-sea";
  const V_FLOOPA_CLOSE = "part-1-talking-to-injured-tortugan-with-the-makeshift-bandages-talking-to-floopa-when-close-to-the-island";
  const V_FLOOPA_GANGPLANK = "part-1-talking-to-injured-tortugan-with-the-makeshift-bandages-talking-to-floopa-near-the-gangplank";

  // Condition step ids on the page.
  const COND_START_REQUIREMENTS = "I3ziiG";
  const COND_LIST_INVENTORY_FULL = "-XPhbk";
  const COND_HAS_LIST = "jh9OIt";
  const COND_NO_LIST = "O3HP_w";
  const COND_SHIELD_ROOM = "nU5GwF";
  const COND_SHIELD_NO_ROOM = "5n9wu4";

  // Message step ids whose side effects and boxes this plugin performs.
  const ACTION_BANDAGES_USED = "MmWC3M"; // "You use the bandages to patch up the injured tortugan."
  const ACTION_FLOOPA_HEADS_HOME = "bRB9K_"; // "Floopa heads over to Elder Raley's home."
  const ACTION_LIST_GIVEN = "8dFZ4e"; // "Elder Raley gives you the list of repairs..."
  const ACTION_LIST_REPLACED = "mhOS7H"; // "...gives you a list of repairs..."
  const ACTION_LIST_NO_ROOM = "C6NYoC";
  const ACTION_SHIELD_GIVEN = "D0cMlA"; // "Elder Blunn gives you a tortugan shield."
  const ACTION_SHIELD_GIVEN_AGAIN = "CE8o3_"; // same, after a failed hand-out
  const ACTION_SHIELD_NO_ROOM = "R4-mny";

  // The six repairs in the order the list of repairs gives them (capture 3456).
  const WALL = "two tortugan scutes and two sets of jatoba logs";
  const STALL = "a sea shell, a tortugan scute and two sets of jatoba logs";
  const CRATE = "two sea shells and a set of jatoba logs";
  const repair = (objectId, varbit, bit, name, noun, need, [scutes, shells, logs]) =>
    ({ objectId, varbit, bit: 1 << bit, name, noun, need, scutes, shells, logs });
  // `bit` is the saved repairs mask's, which older saves keep.
  const REPAIRS = [
    repair(KRILL_STALL_OBJECT_ID, VARBIT_REPAIR_KRILL_STALL, 0, "Krill's stall", "stall", STALL, [1, 1, 2]),
    repair(KRILL_WALL_OBJECT_ID, VARBIT_REPAIR_KRILL_WALL, 1, "Krill's wall", "wall", WALL, [2, 0, 2]),
    repair(STROM_WALL_OBJECT_ID, VARBIT_REPAIR_STROM_WALL, 2, "Strom's wall", "wall", WALL, [2, 0, 2]),
    repair(STROM_CRATE_OBJECT_ID, VARBIT_REPAIR_STROM_CRATES, 3, "Strom's crate", "crate", CRATE, [0, 2, 1]),
    repair(COCO_STALL_OBJECT_ID, VARBIT_REPAIR_COCO_STALL, 4, "Coco's stall", "stall", STALL, [1, 1, 2]),
    repair(COCO_CRATE_OBJECT_ID, VARBIT_REPAIR_COCO_CRATES, 5, "Coco's crate", "crate", CRATE, [0, 2, 1]),
  ];
  const REPAIR_BY_OBJECT = new Map(REPAIRS.map((entry) => [entry.objectId, entry]));
  const ALL_REPAIRED = REPAIRS.reduce((bits, entry) => bits | entry.bit, 0);

  const REPAIR_ANIMATION = 3676; // human_poh_build
  const REPAIR_SOUND = 938;
  const PALM_ANIMATION = 810; // human_push
  const PALM_SOUND = 2444;
  const PALM_LEAF_DESPAWN_TICKS = 100;
  const BANDAGE_ANIMATION = 10097; // human_grind
  const BANDAGE_SOUND = 2608;
  const SEARCH_ANIMATION = 5216; // hunting_searching_bushes
  const SEARCH_TICKS = 2;
  const FADE_HOLD_TICKS = 4;

  const CONCH_DOCKS = { x: 3185, y: 2371, z: 0 };
  const AT_SEA_NPC_DISTANCE = 60; // close-to-the-island
  const GANGPLANK_DISTANCE = 14; // near-the-gangplank
  const FINE_UNITS_PER_TILE = 128;
  const COMPASS = ["north", "north east", "east", "south east", "south", "south west", "west", "north west"];

  const Scenes = createQuestScenes(api);

  let quest;
  const boatFloopaByPlayer = new WeakMap();
  const busy = new WeakSet(); // a timed action (shake, repair, search) is running

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const freeSlots = (player) => player.getInventory().getFreeSlots();

  /** True when the player is on their own boat (capture 3456 spawns Floopa on the deck). */
  function aboard(player) {
    const sender = player.getPacketSender?.();
    if (sender?.getVarbit?.(VARBIT_BOARDED_BOAT) === 1) return true;
    const state = player.getSailing?.();
    const boat = state?.boats?.find?.((entry) => entry.slot === state.activeBoatSlot);
    return boat?.location?.kind === "at_sea";
  }

  /** The boat's world tile at sea, or the player's tile on foot. */
  function worldTile(player) {
    const state = player.getSailing?.();
    const boat = state?.boats?.find?.((entry) => entry.slot === state.activeBoatSlot);
    if (aboard(player) && boat?.location?.kind === "at_sea") {
      return { x: Math.floor(boat.location.fineX / FINE_UNITS_PER_TILE), y: Math.floor(boat.location.fineY / FINE_UNITS_PER_TILE) };
    }
    const location = player.getLocation();
    return { x: location.getX(), y: location.getY() };
  }

  function distanceFrom(tile, target) {
    return Math.max(Math.abs(tile.x - target.x), Math.abs(tile.y - target.y));
  }

  function nearConch(player, tile) {
    return distanceFrom(tile ?? worldTile(player), CONCH_DOCKS) <= 40;
  }

  /** `sailing:left` carries the boat instance; its root tile survives deck disposal. */
  function boatEventTile(boat) {
    const tile = boat?.worldTile?.();
    if (tile) return { x: tile.x, y: tile.y };
    if (Number.isFinite(boat?.fineX) && Number.isFinite(boat?.fineY)) {
      return { x: Math.floor(boat.fineX / FINE_UNITS_PER_TILE), y: Math.floor(boat.fineY / FINE_UNITS_PER_TILE) };
    }
    return null;
  }

  function messageBox(player, text, then) {
    const chain = new DialogueChainBuilder().add(new StatementDialogue(0, text));
    if (then) chain.add(new ActionDialogue(1, { execute: () => then() }));
    player.getDialogueManager().startDialogues(chain);
  }

  function itemBox(player, itemId, text) {
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
  }

  function hasQuestCompleted(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    return !questClosed(api, player, "troubled_tortugans") && REQUIREMENTS.every(([skill, level, boostable]) =>
      (boostable ? skills.getCurrentLevel(skill) : skills.getMaxLevel(skill)) >= level)
      && hasQuestCompleted(player, "pandemonium");
  }

  function repairsDone(player) {
    return Number(player.getAttribute(REPAIRS_ATTRIBUTE)) || 0;
  }

  function trailProgress(player) {
    return Number(player.getAttribute(TRAIL_ATTRIBUTE)) || 0;
  }

  /** 0 not offered, 1 offered, 2 given. Older saves stored `true` once given. */
  function shieldState(player) {
    const value = player.getAttribute(FREE_SHIELD_ATTRIBUTE);
    return value === true ? SHIELD_GIVEN : Number(value) || 0;
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  /** Floopa off the island: on the docks, then in Raley's house. */
  function conchFloopaVariant(player) {
    const stage = quest.getStage(player);
    if (quest.isComplete(player) || stage < STAGE_DISEMBARKED) return null;
    if (stage < STAGE_KOREL_SENT) return V_ARRIVAL;
    if (stage < STAGE_REPAIRS_GIVEN) return V_RALEY_MEET;
    if (stage === STAGE_REPAIRS_GIVEN) return V_FLOOPA_AGAIN;
    if (stage < STAGE_TRACKING) return V_RALEY_TRACK;
    if (stage < STAGE_GRYPHON_DEAD) return V_FLOOPA_REST;
    if (stage === STAGE_GRYPHON_DEAD) return V_PEARL_BRIEF;
    if (stage < STAGE_KOREL_PEARL_TALKED) return V_PEARL_HURRY_FLOOPA;
    return V_FINAL;
  }

  function islandTortuganVariant(player) {
    const stage = quest.getStage(player);
    if (quest.isComplete(player)) return null;
    if (stage === 0) return V_START;
    if (stage >= STAGE_SAILING) return V_BOAT;
    // The bandage conversation again if it was closed before Floopa agreed to board.
    if (stage >= STAGE_BANDAGES_USED || held(player, MAKESHIFT_BANDAGES_ITEM_ID)) return V_BANDAGES;
    return V_ISLAND_AGAIN;
  }

  function raleyVariant(player) {
    const stage = quest.getStage(player);
    if (quest.isComplete(player) || stage < STAGE_KOREL_SENT) return null;
    if (stage < STAGE_REPAIRS_GIVEN) return V_RALEY_MEET;
    if (stage === STAGE_REPAIRS_GIVEN) return V_RALEY_REPAIRS;
    if (stage < STAGE_TRACKING) return V_RALEY_TRACK;
    if (stage < STAGE_GRYPHON_DEAD) return V_RALEY_TRACK_AGAIN;
    if (stage === STAGE_GRYPHON_DEAD) return V_PEARL_BRIEF;
    if (stage < STAGE_KOREL_PEARL_TALKED) return V_PEARL_RALEY_HURRY;
    return V_FINAL;
  }

  function korelVariant(player) {
    const stage = quest.getStage(player);
    if (quest.isComplete(player) || stage < STAGE_ARRIVED) return null;
    if (stage <= STAGE_DISEMBARKED) return V_ARRIVAL;
    if (stage < STAGE_REPAIRS_GIVEN) return V_ARRIVAL_AGAIN;
    if (stage < STAGE_GRYPHON_DEAD) return V_KOREL_TOURIST;
    if (stage === STAGE_GRYPHON_DEAD) return V_PEARL_BRIEF;
    if (stage < STAGE_SHELLBANE_DEAD) return V_PEARL_KOREL_HURRY;
    if (stage === STAGE_SHELLBANE_DEAD) return V_KOREL_PEARL;
    return V_KOREL_PEARL_AGAIN;
  }

  function blunnVariant(player) {
    const stage = quest.getStage(player);
    if (quest.isComplete(player) || stage < STAGE_DISEMBARKED) return null;
    if (stage < STAGE_PEARL_BRIEFED) return V_BLUNN_BUSY;
    const shield = shieldState(player);
    if (shield === SHIELD_GIVEN) return null; // after the free one he trades
    return shield === SHIELD_OFFERED ? V_BLUNN_RETRY : V_BLUNN_SHIELD;
  }

  function workerVariant(player, busyVariant, welcomeVariant, thanksVariant) {
    const stage = quest.getStage(player);
    if (quest.isComplete(player) || stage < STAGE_DISEMBARKED) return null;
    if (stage < STAGE_RALEY_MET) return busyVariant;
    if (stage < STAGE_REPAIRS_DONE) return welcomeVariant;
    return thanksVariant;
  }

  function seaFloopaVariant(player) {
    const distance = distanceFrom(worldTile(player), CONCH_DOCKS);
    if (distance <= GANGPLANK_DISTANCE) return V_FLOOPA_GANGPLANK;
    if (distance <= AT_SEA_NPC_DISTANCE) return V_FLOOPA_CLOSE;
    return V_FLOOPA_AT_SEA;
  }

  function selectVariant({ npcId, npc, player }) {
    if (!player) return null;
    const spawnedId = npc?.getId?.() ?? npcId;
    if (npcId === BOAT_FLOOPA_NPC_ID || spawnedId === BOAT_FLOOPA_NPC_ID) {
      return { page: PAGE, variant: seaFloopaVariant(player) };
    }
    // The island tortugan and the Floopas share transformed ids: the spawned id tells them apart.
    if (spawnedId === ISLAND_TORTUGAN_RAW_NPC_ID) return islandTortuganVariant(player);
    if (spawnedId === DOCK_FLOOPA_NPC_ID || FLOOPA_NPC_IDS.has(npcId)) return conchFloopaVariant(player);
    if (INJURED_TORTUGAN_NPC_IDS.has(npcId)) return islandTortuganVariant(player);
    if (RALEY_NPC_IDS.has(npcId)) return raleyVariant(player);
    if (KOREL_NPC_IDS.has(npcId)) return korelVariant(player);
    if (BLUNN_NPC_IDS.has(npcId)) return blunnVariant(player);
    if (KRILL_NPC_IDS.has(npcId)) return workerVariant(player, V_KRILL_BUSY, V_KRILL_WELCOME, V_KRILL_THANKS);
    if (STROM_NPC_IDS.has(npcId)) return workerVariant(player, V_STROM_BUSY, V_STROM_WELCOME, V_STROM_THANKS);
    if (COCO_NPC_IDS.has(npcId)) return workerVariant(player, V_COCO_BUSY, V_COCO_WELCOME, V_COCO_THANKS);
    const stage = quest.getStage(player);
    if (MAG_NPC_IDS.has(npcId) || REGGLE_NPC_IDS.has(npcId)) {
      if (quest.isComplete(player) || stage < STAGE_DISEMBARKED || stage >= STAGE_REPAIRS_DONE) return null;
      return MAG_NPC_IDS.has(npcId)
        ? "part-1-arrival-at-the-great-conch-talking-to-mag"
        : "part-1-arrival-at-the-great-conch-talking-to-elder-reggle";
    }
    if (HUBBER_NPC_IDS.has(npcId) || ROOT_NPC_IDS.has(npcId)) {
      if (quest.isComplete(player) || stage < STAGE_SHELLBANE_DEAD) return null;
      return HUBBER_NPC_IDS.has(npcId) ? V_HUBBER : V_ROOT;
    }
    return null;
  }

  // ==========================================================================
  // Condition answers
  // ==========================================================================

  function answerCondition({ stepId, npcId, player }) {
    if (!player || !TRANSCRIPT_NPC_IDS.has(npcId)) return null;
    switch (stepId) {
      case COND_START_REQUIREMENTS:
        return !meetsRequirements(player);
      case COND_LIST_INVENTORY_FULL:
        return freeSlots(player) < 1;
      case COND_HAS_LIST:
        return held(player, LIST_OF_REPAIRS_ITEM_ID);
      case COND_NO_LIST:
        return !held(player, LIST_OF_REPAIRS_ITEM_ID);
      case COND_SHIELD_ROOM:
        return freeSlots(player) >= 1;
      case COND_SHIELD_NO_ROOM:
        return freeSlots(player) < 1;
      default:
        return null;
    }
  }

  // ==========================================================================
  // Dialogue side effects
  // ==========================================================================

  function handleStartHook({ player, npcId, hook }) {
    if (hook !== START_HOOK || !INJURED_TORTUGAN_NPC_IDS.has(npcId)) return;
    if (quest.getStage(player) === 0) {
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, "Troubled Tortugans"));
    }
  }

  /** Floopa leaves the docks behind a fade: stage 13 hides them (capture ticks 587-591). */
  function sendFloopaHome(player) {
    if (quest.getStage(player) !== STAGE_DISEMBARKED) return;
    Scenes.fade(player, true);
    Scenes.later(player, FADE_HOLD_TICKS - 1, () => {
      if (quest.getStage(player) === STAGE_DISEMBARKED) quest.setStage(player, STAGE_KOREL_TALKED);
    });
    Scenes.later(player, FADE_HOLD_TICKS, () => Scenes.fade(player, false));
  }

  function giveList(player) {
    if (!held(player, LIST_OF_REPAIRS_ITEM_ID) && freeSlots(player) >= 1) {
      player.getInventory().adds(LIST_OF_REPAIRS_ITEM_ID, 1);
    }
    if (quest.getStage(player) < STAGE_REPAIRS_GIVEN) quest.setStage(player, STAGE_REPAIRS_GIVEN);
    syncProgressVarbits(player);
  }

  function setShieldState(player, state) {
    if (shieldState(player) >= state) return;
    player.setAttribute(FREE_SHIELD_ATTRIBUTE, state);
    syncProgressVarbits(player);
  }

  function giveShield(player) {
    if (held(player, TORTUGAN_SHIELD_ITEM_ID) || freeSlots(player) < 1) return;
    player.getInventory().adds(TORTUGAN_SHIELD_ITEM_ID, 1);
    setShieldState(player, SHIELD_GIVEN);
  }

  function useBandages(player) {
    if (!held(player, MAKESHIFT_BANDAGES_ITEM_ID) || quest.getStage(player) >= STAGE_BANDAGES_USED) return;
    player.getInventory().deleteNumber(MAKESHIFT_BANDAGES_ITEM_ID, 1);
    quest.setStage(player, STAGE_BANDAGES_USED);
  }

  /** The wiki's narration steps are live's message boxes and item boxes. */
  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (!stepId || !TRANSCRIPT_NPC_IDS.has(npcId)) return;
    switch (stepId) {
      case ACTION_BANDAGES_USED:
        useBandages(player);
        event.box = { items: [MAKESHIFT_BANDAGES_ITEM_ID] };
        return;
      case ACTION_FLOOPA_HEADS_HOME:
        event.box = { statement: true, holdTicks: FADE_HOLD_TICKS };
        sendFloopaHome(player);
        return;
      case ACTION_LIST_GIVEN:
      case ACTION_LIST_REPLACED:
        giveList(player);
        event.box = { items: [LIST_OF_REPAIRS_ITEM_ID] };
        return;
      case ACTION_SHIELD_GIVEN:
      case ACTION_SHIELD_GIVEN_AGAIN:
        giveShield(player);
        event.box = { items: [TORTUGAN_SHIELD_ITEM_ID] };
        return;
      case ACTION_LIST_NO_ROOM:
      case ACTION_SHIELD_NO_ROOM:
        event.box = { statement: true };
        return;
      default:
    }
  }

  function handleChoice({ player, npcId, option }) {
    if (option === "I'd better get to it." && RALEY_NPC_IDS.has(npcId)
      && quest.getStage(player) === STAGE_REPAIRS_DONE) {
      quest.setStage(player, STAGE_TRACKING);
    }
  }

  /** The way to the Great Conch's docks from the boat, for the transcript's blank. */
  function headingToConch(player) {
    const from = worldTile(player);
    const angle = Math.atan2(CONCH_DOCKS.x - from.x, CONCH_DOCKS.y - from.y);
    return COMPASS[(Math.round(angle / (Math.PI / 4)) + 8) % 8];
  }

  /** Stage changes that ride on transcript lines, on the line the capture changes them. */
  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (typeof text !== "string" || !TRANSCRIPT_NPC_IDS.has(npcId) || quest.isComplete(player)) return;
    if (text.startsWith("You need to head [")) {
      event.text = `You need to head ${headingToConch(player)}.`;
      return;
    }
    const stage = quest.getStage(player);
    const advance = (from, to, opening) => {
      if (stage === from && text.startsWith(opening)) quest.setStage(player, to);
    };
    advance(STAGE_STARTED, STAGE_BANDAGES_MADE, "Right, you take it easy.");
    advance(STAGE_BANDAGES_USED, STAGE_FLOOPA_MET, "Don't mention it.");
    advance(STAGE_FLOOPA_MET, STAGE_SAILING, "The Great Conch, to the south east.");
    if (stage === STAGE_KOREL_TALKED && (text.startsWith("Very well. I will see that it is done.")
      || text.startsWith("Hello again, human. If you'd like to check in on Floopa"))) {
      quest.setStage(player, STAGE_KOREL_SENT);
      syncProgressVarbits(player);
    }
    advance(STAGE_KOREL_SENT, STAGE_RALEY_MET, "I wouldn't say no to a bit of extra help");
    advance(STAGE_REPAIRS_DONE, STAGE_TRACKING, "Will do. I'm sure I'll have it dealt with in no time!");
    advance(STAGE_GRYPHON_DEAD, STAGE_PEARL_BRIEFED, "I will meet you there, human.");
    advance(STAGE_SHELLBANE_DEAD, STAGE_KOREL_PEARL_TALKED, "Alright. I'll head back right away.");
    if (BLUNN_NPC_IDS.has(npcId) && text.startsWith("Do not lose it")) setShieldState(player, SHIELD_OFFERED);
    if (stage >= STAGE_KOREL_PEARL_TALKED && text.startsWith("No, no, no! Thank you")
      && (RALEY_NPC_IDS.has(npcId) || FLOOPA_NPC_IDS.has(npcId))) {
      quest.complete(player);
      syncProgressVarbits(player, true); // the capture clears the trail flags on completion
    }
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  /** Runs `action` after `ticks`, ignoring further clicks until then. */
  function timed(player, ticks, action) {
    busy.add(player);
    Scenes.later(player, ticks, () => {
      busy.delete(player);
      action();
    });
  }

  function shakePalm({ player, object, objectId }) {
    if (!PALM_OBJECT_IDS.has(objectId) || quest.isComplete(player)) return false;
    if (busy.has(player)) return true;
    player.performAnimation(new Animation(PALM_ANIMATION));
    player.sendMessage("You give the palm tree a good shake...");
    player.getPacketSender().sendSoundEffect(PALM_SOUND, 1, 0, 0);
    const palm = object?.getLocation?.() ?? player.getLocation();
    // The leaf falls beside the palm, as the capture's does (one tile east).
    const landing = new Location(palm.getX() + 1, palm.getY(), palm.getZ());
    timed(player, 1, () => {
      api.getItemOnGroundManager().registerLocation(player, new Item(PALM_LEAF_ITEM_ID, 1), landing,
        player.getPrivateArea?.(), { despawnDelay: PALM_LEAF_DESPAWN_TICKS });
      player.sendMessage("A palm leaf falls to the ground.");
    });
    return true;
  }

  function makeBandages(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || stage >= STAGE_BANDAGES_USED || quest.isComplete(player)) return false;
    if (!held(player, SEAWEED_ITEM_ID) || !held(player, PALM_LEAF_ITEM_ID)) return false;
    if (held(player, MAKESHIFT_BANDAGES_ITEM_ID)) return false;
    player.getInventory().deleteNumber(SEAWEED_ITEM_ID, 1);
    player.getInventory().deleteNumber(PALM_LEAF_ITEM_ID, 1);
    player.getInventory().adds(MAKESHIFT_BANDAGES_ITEM_ID, 1);
    player.performAnimation(new Animation(BANDAGE_ANIMATION));
    player.getPacketSender().sendSoundEffect(BANDAGE_SOUND, 1, 5, 0);
    itemBox(player, MAKESHIFT_BANDAGES_ITEM_ID,
      "You craft some makeshift bandages out of seaweed and a palm leaf.");
    if (stage < STAGE_BANDAGES_MADE) quest.setStage(player, STAGE_BANDAGES_MADE);
    return true;
  }

  function handBandagesToTortugan(event) {
    const { player, npcId, itemId } = event;
    if (!INJURED_TORTUGAN_NPC_IDS.has(npcId) || itemId !== MAKESHIFT_BANDAGES_ITEM_ID) return;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || stage >= STAGE_BANDAGES_USED || quest.isComplete(player)) return;
    if (!held(player, MAKESHIFT_BANDAGES_ITEM_ID)) return;
    event.handled = true;
    startTranscript(api, player, npcId, PAGE, V_BANDAGES);
  }

  /** The list of repairs, each finished job crossed out (capture 3456). */
  function readRepairList({ player }) {
    const done = repairsDone(player);
    const lines = REPAIRS.map((entry) =>
      `${(done & entry.bit) !== 0 ? "<str>" : ""}${entry.name} - ${entry.need}.`);
    openLongScroll(player, "Repairs List", lines.flatMap((line, index) => (index ? ["", line] : [line])));
  }

  // ==========================================================================
  // Repairs
  // ==========================================================================

  function hasTools(player) {
    return held(player, HAMMER_ITEM_ID) && Saws.holdsSaw(api.core, player);
  }

  function hasMaterials(player, job) {
    return (!job.scutes || held(player, TORTUGAN_SCUTE_ITEM_ID, job.scutes))
      && (!job.shells || held(player, SEA_SHELL_ITEM_ID, job.shells))
      && (!job.logs || held(player, JATOBA_LOGS_ITEM_ID, job.logs));
  }

  function consumeMaterials(player, job) {
    if (job.scutes) player.getInventory().deleteNumber(TORTUGAN_SCUTE_ITEM_ID, job.scutes);
    if (job.shells) player.getInventory().deleteNumber(SEA_SHELL_ITEM_ID, job.shells);
    if (job.logs) player.getInventory().deleteNumber(JATOBA_LOGS_ITEM_ID, job.logs);
  }

  function finishRepair(player, job) {
    if (!hasMaterials(player, job) || (repairsDone(player) & job.bit) !== 0) return;
    consumeMaterials(player, job);
    player.setAttribute(REPAIRS_ATTRIBUTE, repairsDone(player) | job.bit);
    player.getSkillManager().addExperiences(Skill.CONSTRUCTION, REPAIR_XP);
    const last = repairsDone(player) === ALL_REPAIRED;
    if (last) quest.setStage(player, STAGE_REPAIRS_DONE);
    syncProgressVarbits(player);
    messageBox(player, `You repair the ${job.noun}.`, last
      ? () => startTranscript(api, player, NpcIdentifiers.ELDER_RALEY, PAGE, V_REPAIRS_DONE)
      : undefined);
  }

  /** Repair option on a broken stall/crate/wall (the placement id picks the repair). */
  function repairObject({ player, objectId }) {
    const job = REPAIR_BY_OBJECT.get(objectId);
    if (!job) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_REPAIRS_GIVEN || stage >= STAGE_REPAIRS_DONE || quest.isComplete(player)) {
      return false;
    }
    if ((repairsDone(player) & job.bit) !== 0 || busy.has(player)) return true;
    if (!hasTools(player) || !hasMaterials(player, job)) {
      messageBox(player, `You don't have all the items needed to repair the ${job.noun}. `
        + `You need ${job.need}. You will also need a saw and a hammer.`);
      return true;
    }
    player.performAnimation(new Animation(REPAIR_ANIMATION));
    player.getPacketSender().sendSoundEffect(REPAIR_SOUND, 1, 0, 0);
    timed(player, 1, () => finishRepair(player, job));
    return true;
  }

  // ==========================================================================
  // Tracking
  // ==========================================================================

  function searched(player, action) {
    player.performAnimation(new Animation(SEARCH_ANIMATION));
    timed(player, SEARCH_TICKS, action);
  }

  function inspectMonument({ player, objectId }) {
    if (objectId !== MONUMENT_OBJECT_ID) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_TRACKING || stage > STAGE_GRYPHON_DEAD || quest.isComplete(player)) return false;
    if (busy.has(player)) return true;
    searched(player, () => {
      if (trailProgress(player) !== 0) {
        player.sendMessage("Nothing seems out of place here.");
        return;
      }
      player.setAttribute(TRAIL_ATTRIBUTE, 1);
      quest.setStage(player, STAGE_TRAIL_FOUND);
      syncProgressVarbits(player);
      messageBox(player, "You inspect the area around the monument and manage to pick up the gryphon's trail.");
    });
    return true;
  }

  /** A plant or rockslide: only the next one on the trail shows tracks. */
  function inspectTerrain({ player, object, objectId }) {
    if (!TERRAIN_OBJECT_IDS.has(objectId)) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_TRAIL_FOUND || stage > STAGE_GRYPHON_DEAD || quest.isComplete(player)) return false;
    const at = object?.getLocation?.();
    if (!at) return false;
    if (busy.has(player)) return true;
    searched(player, () => {
      const found = trailProgress(player);
      const next = TRAIL[found];
      if (!next || next.objectId !== objectId || next.x !== at.getX() || next.y !== at.getY()) {
        player.sendMessage("Nothing seems out of place here.");
        return;
      }
      player.setAttribute(TRAIL_ATTRIBUTE, found + 1);
      if (found + 1 === TRAIL.length) quest.setStage(player, STAGE_UNBLOCK_CAVE);
      syncProgressVarbits(player);
      player.sendMessage(ROCKSLIDE_OBJECT_IDS.has(objectId)
        ? "The ground around the rocks has been disturbed recently. Something came this way."
        : "The plant has been disturbed recently. Something came this way.");
    });
    return true;
  }

  /**
   * The other gryphon caves are the quest's reward (Wiki: the ability to fight gryphons). The line is
   * the west cave's; no source has the east cave's, so it uses the same one.
   */
  function guardGryphonCaves(event) {
    const { player, objectId, option } = event;
    if (event.handled || !GRYPHON_CAVE_OBJECT_IDS.has(objectId) || option?.toLowerCase() !== "enter"
      || quest.isComplete(player)) return;
    event.handled = true;
    player.sendMessage("You approach the entry, but hear a loud screeching coming from within. You decide it's best not to enter.");
  }

  // ==========================================================================
  // The boat
  // ==========================================================================

  /** Owner NPCs spawned on a boat deck must join the deck private area to sync. */
  function addToPlayerArea(player, npc) {
    const area = player.getPrivateArea?.();
    if (npc && area?.add) area.add(npc);
  }

  function spawnBoatFloopa(player) {
    const existing = boatFloopaByPlayer.get(player);
    if (existing?.isRegistered?.()) return;
    const location = player.getLocation();
    const npc = api.spawnNpc({
      id: BOAT_FLOOPA_NPC_ID,
      x: location.getX(), y: location.getY(), z: location.getZ(),
      wanderRadius: 2, owner: player, ownerOnly: true,
    });
    if (npc) {
      addToPlayerArea(player, npc);
      boatFloopaByPlayer.set(player, npc);
    }
  }

  function removeBoatFloopa(player) {
    const npc = boatFloopaByPlayer.get(player);
    if (npc) {
      npc.getPrivateArea?.()?.detach?.(npc);
      api.removeNpc(npc);
    }
    boatFloopaByPlayer.delete(player);
  }

  /** The two recorded boat steps: board (8 to 10) and disembark at the Conch (10 to 12). */
  function handleBoarded({ player }) {
    if (quest.isComplete(player)) return;
    const stage = quest.getStage(player);
    if (stage >= STAGE_SAILING && stage < STAGE_DISEMBARKED) {
      if (stage === STAGE_SAILING) quest.setStage(player, STAGE_ARRIVED);
      spawnBoatFloopa(player);
    }
  }

  function handleLeft({ player, boat, reason }) {
    if (!player || reason !== "disembark" || quest.isComplete(player)) return;
    removeBoatFloopa(player);
    const boatTile = boatEventTile(boat);
    if (quest.getStage(player) === STAGE_ARRIVED && nearConch(player, boatTile)) {
      quest.setStage(player, STAGE_DISEMBARKED);
    }
    Pearl.left(player, boatTile);
  }

  /** Neither quest gryphon drops anything (capture 3456; Wiki). */
  function claimQuestDrops(claim) {
    if (QUEST_GRYPHON_NPC_IDS.has(claim.npcId)) claim.handled = true;
  }

  function handleNpcDeath(event) {
    if (!Lair.death(event)) Pearl.death(event);
  }

  // ==========================================================================
  // Progress varbits and login lifecycle
  // ==========================================================================

  /** Floopa's varbit: shown in Raley's house while the quest needs them there. */
  function floopaHouseValue(player, completing) {
    const stage = quest.getStage(player);
    if (quest.isComplete(player)) {
      if (completing) return 2; // gone the next time the player logs in
      // The Red Reef brings her home again (floopa_conch_vis 2 from its Red Rock docking on).
      const request = { player, value: 0 };
      api.emitCustomEvent("troubled-tortugans:floopa-house", request);
      return request.value;
    }
    if (stage < STAGE_KOREL_SENT) return 0;
    return stage < STAGE_REPAIRS_DONE ? 1 : 2;
  }

  function syncProgressVarbits(player, completing = false) {
    const stage = quest.getStage(player);
    const done = repairsDone(player);
    const repairsActive = stage >= STAGE_REPAIRS_GIVEN;
    const trail = quest.isComplete(player) ? 0 : trailProgress(player);
    const packet = player.getPacketSender();
    for (const job of REPAIRS) {
      packet.sendVarbit(job.varbit, (done & job.bit) !== 0 ? 2 : repairsActive ? 1 : 0);
    }
    // The capture sets each trail varbit to 1 as its step is inspected and
    // clears them all when the quest completes.
    for (let step = 0; step < VARBIT_TRAIL.length; step++) {
      packet.sendVarbit(VARBIT_TRAIL[step], trail > step ? 1 : 0);
    }
    packet.sendVarbit(VARBIT_FREE_SHIELD, shieldState(player));
    packet.sendVarbit(VARBIT_FLOOPA_HOUSE, floopaHouseValue(player, completing));
    Nurseries.sync(player);
  }

  /** One-time moves of older saves onto the captured ladder. */
  function migrateStage(player) {
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) !== true) {
      player.setAttribute(STAGE_VERSION_ATTRIBUTE, true);
      const mapped = new Map([[1, 2], [2, 4], [3, 6], [4, 12], [5, 13], [6, 16], [7, 18],
        [8, 20], [22, 22], [24, 24], [27, 28], [28, 32], [29, 34], [30, 36], [31, 38],
        [32, 40], [33, 44]]).get(quest.getStage(player));
      if (mapped !== undefined) quest.setStage(player, mapped); // no second reward on legacy completion
    }
    if (player.getAttribute(PEARL_STAGES_ATTRIBUTE) !== true) {
      player.setAttribute(PEARL_STAGES_ATTRIBUTE, true);
      // The Little Pearl steps were one value early: 36 was the fight, 38 the kill, 40 the talk.
      const mapped = new Map([[36, 38], [38, 40], [40, 42]]).get(quest.getStage(player));
      if (mapped !== undefined) quest.setStage(player, mapped);
    }
  }

  function handleLogin({ player }) {
    migrateStage(player);
    refreshQuestList(player);
    syncProgressVarbits(player);
    if (quest.getStage(player) === STAGE_ARRIVED) {
      if (aboard(player)) spawnBoatFloopa(player);
      else if (nearConch(player)) quest.setStage(player, STAGE_DISEMBARKED);
    }
    Lair.login(player);
    Pearl.login(player);
  }

  /** The login bootstrap re-sends shared varps after login; re-send ours too. */
  function handleBootstrap({ player }) {
    syncProgressVarbits(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    removeBoatFloopa(player);
    Pearl.logout(player);
    Scenes.end(player, true);
    Lair.logout(player);
    busy.delete(player);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    return journalLines(questHandle.getStage(player), shieldState(player) === SHIELD_GIVEN);
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SAILING, SAILING_REWARD_XP);
    skills.addExperiences(Skill.SLAYER, SLAYER_REWARD_XP);
  }

  const TRANSCRIPT_NPC_IDS = new Set([
    ...INJURED_TORTUGAN_NPC_IDS,
    ...FLOOPA_NPC_IDS,
    ...KOREL_NPC_IDS,
    ...RALEY_NPC_IDS,
    ...BLUNN_NPC_IDS,
    ...KRILL_NPC_IDS,
    ...STROM_NPC_IDS,
    ...COCO_NPC_IDS,
    ...MAG_NPC_IDS,
    ...REGGLE_NPC_IDS,
    ...HUBBER_NPC_IDS,
    ...ROOT_NPC_IDS,
    BOAT_FLOOPA_NPC_ID,
    DOCK_FLOOPA_NPC_ID,
  ]);

  api.persistAttribute(REPAIRS_ATTRIBUTE);
  api.persistAttribute(TRAIL_ATTRIBUTE);
  api.persistAttribute(FREE_SHIELD_ATTRIBUTE);
  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, false);
  api.persistAttribute(PEARL_STAGES_ATTRIBUTE, false);

  quest = registerQuest(api, {
    key: "troubled_tortugans",
    name: "Troubled Tortugans",
    varpId: VARP_TROUBLED_TORTUGANS,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    completionJingleId: 152,
    scrollItemId: SEA_SHELL_ITEM_ID,
    xpRewards: [
      { skillId: Skill.SAILING.getIndex(), amount: SAILING_REWARD_XP, label: "Sailing" },
      { skillId: Skill.SLAYER.getIndex(), amount: SLAYER_REWARD_XP, label: "Slayer" },
    ],
    otherRewards: ["Great Conch Access"],
    rewardOrder: ["other", "xp"], // rsprox 235/03456.txt (the completion scroll near :52850)
    journalAsSent: true,
    buildJournal,
    onReward: grantReward,
  });

  const Lair = createTortugansLair({
    api,
    Scenes,
    getQuest: () => quest,
    trailComplete: (player) => trailProgress(player) >= TRAIL.length,
    playVariant: (player, variant) => startTranscript(api, player, NpcIdentifiers.ELDER_KOREL, PAGE, variant),
    messageBox,
    eastCaveVariant: V_EAST_CAVE,
  });
  const Pearl = createTortugansPearl({ api, Scenes, getQuest: () => quest });
  const Nurseries = createCoralNurseries({ api, getQuest: () => quest, startTranscript, loadTranscripts });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onItemOnItem("Seaweed", "Palm leaf", makeBandages, { noted: false });
  api.onItemOnNpc(handBandagesToTortugan, { noted: false });
  api.onItemAction("List of repairs", { Read: readRepairList });
  api.onObjectInteraction("Palm", { Shake: shakePalm });
  api.onObjectInteraction("Broken fish stall", { Repair: repairObject });
  api.onObjectInteraction("Broken crafting stall", { Repair: repairObject });
  api.onObjectInteraction("Broken crate", { Repair: repairObject });
  api.onObjectInteraction("Broken coconut crate", { Repair: repairObject });
  api.onObjectInteraction("Damaged wall", { Repair: repairObject });
  api.onObjectInteraction("Monument", { Inspect: inspectMonument });
  api.onObjectInteraction("Plant", { Inspect: inspectTerrain });
  api.onObjectInteraction("Rockslide", { Inspect: inspectTerrain });
  api.onObjectInteraction("Cave entrance", { Unblock: Lair.unblock, Enter: Lair.enter });
  api.onObjectInteraction("Cave exit", { Exit: Lair.exit, "Quick-exit": Lair.exit });
  api.onObjectInteraction("Mooring point", { Escape: Pearl.escape, "Quick-escape": Pearl.escape });
  api.onBeforeObjectInteraction(Pearl.beforeMooring);
  api.onBeforeObjectInteraction(guardGryphonCaves);
  api.onNpcDeath(handleNpcDeath);
  api.onCustomEvent("npc-drops:claim", claimQuestDrops);
  api.onCustomEvent("sailing:boarded", handleBoarded);
  api.onCustomEvent("sailing:left", handleLeft);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
};
