/**
 * Shadows of Custodia (members). The words come from the "Shadows of Custodia" transcript page; the
 * order, varbits, timings and scenes from rsprox captures 3127, 4190 (Leagues) and 106074.
 *
 * Stage varbit 16632 "soc" (varp 4734): 0 not started, 2 notice board read, 4 Ictus heard, 5 the
 * parents allow a search, 6 wall inspected, 8 puddle inspected, 9 fabric off the plank, 10 fabric
 * shown, 12 in the Stalker Den, 14 boys home, 15 the parents' two tasks, 16 both done, 18 boys
 * spoken to, 20 strange creatures dead, 22 Antos home, 24 complete.
 *
 * The cache transforms the plank, puddles, bed, window, the boys upstairs (14217/14220) and the town
 * Antos (14210) off 16632, and the wall off 16659: npc-spawns.json spawns those base ids.
 *
 * The Stalker Den is an instance copy while the quest needs it (once for the boys, once for Antos)
 * and the real dungeon after completion.
 *
 * The strange creatures' spore stomp and bleed are handled by CustodianStalkers.plugin.js.
 *
 * Two places handle the page as dumped before osrsreboxed-db corrected it: the bartender's repeat
 * and the end of the longbow hand-in, whose "above" and "below" jumps led nowhere.
 */

const createTalks = require("../shadowsofcustodia/Talk.ShadowsOfCustodia");

module.exports = function registerShadowsOfCustodiaQuest(api) {
  const { Animation, ItemIdentifiers, Location, NpcIdentifiers, ObjectIdentifiers, Skill } = api.core;
  const { registerQuest, refreshQuestList, loadTranscripts, questStartMessage } = require("../QuestRuntime");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const { talkMaySetOff } = require("../../world/LastClick");
  const { onTheWay } = require("../../world/Landing");

  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const scrapSlots = new WeakMap();
  const CHATHEADS = require("../data/shadows-of-custodia-chatheads.json");
  const NAME_PLACEHOLDER = "[player name]";

  const PAGE = "Shadows of Custodia";
  const START_HOOK = "quest:shadows-of-custodia:start";

  const VARP_SHADOWS_OF_CUSTODIA = 4734; // soc_main
  const VARBIT = {
    BUSY: 12393,
    STAGE: 16632,
    BARKEEP: 16633,
    SHOPKEEP: 16634,
    CITIZEN: 16635,
    SILLYMAN: 16639,
    WALL_REPAIR: 16640,
    BOWS_MADE: 16641, // 1 asked for four longbows, 2 handed in
    PLANK_FOUND: 16649,
    POSTBOW_CHAT: 16650,
    PREWALL_CHAT: 16651,
    PREBOYS_CHAT: 16652, // the parents say the boys can be spoken to
    STALKERS: 16653,
    GUARD_CAPTAIN: 16654, // first spoken to Captain Ariadna
    WALL_STATE: 16659, // 1 Inspect, 2 Reinforce, 3 reinforced
  };

  const STAGE = {
    NOT_STARTED: 0,
    STARTED: 2,
    ASKED_AROUND: 4,
    HOUSE_SEARCH: 5,
    WALL_INSPECTED: 6,
    PUDDLE_INSPECTED: 8,
    FABRIC_FOUND: 9,
    MOUNTAINS: 10,
    DEN: 12,
    BOYS_RETURNED: 14,
    TASKS: 15,
    TASKS_DONE: 16,
    BOYS_TALKED: 18,
    CREATURES: 20,
    ANTOS_RETURNED: 22,
    COMPLETE: 24,
  };

  // Persisted progress bits. Bit positions are saved; never renumber them.
  const FLAGS_ATTRIBUTE = "quest.shadows_of_custodia.flags";
  const BOWS_ATTRIBUTE = "quest.shadows_of_custodia.bows";
  const EXIT_ATTRIBUTE = "shadows-of-custodia:den-exit";
  const FLAG = {
    BARKEEP: 1 << 0,
    SHOPKEEP: 1 << 1,
    CITIZEN: 1 << 2,
    SILLYMAN: 1 << 3,
    WALL_REPAIR: 1 << 4,
    PARENTS: 1 << 5,
    PLANK_FOUND: 1 << 6,
    FABRIC_DESTROYED: 1 << 7,
    STALKERS: 1 << 8,
    LEGACY_GUARD_CAPTAIN: 1 << 9, // older saves: longbows asked for
    PREBOYS_CHAT: 1 << 10,
    CREATURES_SLAIN: 1 << 11,
    ARIADNA_MET: 1 << 12,
    POSTBOW_CHAT: 1 << 13,
    PREWALL_CHAT: 1 << 14,
    PARENTS_REFUSED: 1 << 15,
  };
  const FLAG_VARBITS = [
    [FLAG.BARKEEP, VARBIT.BARKEEP],
    [FLAG.SHOPKEEP, VARBIT.SHOPKEEP],
    [FLAG.CITIZEN, VARBIT.CITIZEN],
    [FLAG.SILLYMAN, VARBIT.SILLYMAN],
    [FLAG.WALL_REPAIR, VARBIT.WALL_REPAIR],
    [FLAG.PLANK_FOUND, VARBIT.PLANK_FOUND],
    [FLAG.POSTBOW_CHAT, VARBIT.POSTBOW_CHAT],
    [FLAG.PREWALL_CHAT, VARBIT.PREWALL_CHAT],
    [FLAG.PREBOYS_CHAT, VARBIT.PREBOYS_CHAT],
    [FLAG.STALKERS, VARBIT.STALKERS],
    [FLAG.ARIADNA_MET, VARBIT.GUARD_CAPTAIN],
  ];

  const MARCUS_NPC_ID = NpcIdentifiers.MARCUS; // 14208
  const DEN_ANTOS_NPC_ID = NpcIdentifiers.ANTOS; // 14209
  const ICTUS_NPC_ID = NpcIdentifiers.ICTUS; // 14212
  const AEMILIA_NPC_ID = NpcIdentifiers.AEMILIA; // 14213
  const FRANCIS_NPC_ID = NpcIdentifiers.FRANCIS_2; // 14214
  const INJURED_BOY_NPC_ID = NpcIdentifiers.INJURED_BOY; // 14215, soc_injured_person
  const SHAS_NPC_ID = NpcIdentifiers.SHAS; // 14216
  const ARIADNA_NPC_ID = NpcIdentifiers.CAPTAIN_ARIADNA; // 14218
  const ETZ_NPC_ID = NpcIdentifiers.ETZ; // 14219
  const CARRIED_ETZ_NPC_ID = NpcIdentifiers.INJURED_BOY_2; // 14221, soc_etz_cave
  const SHOPKEEPER_NPC_ID = NpcIdentifiers.SHOPKEEPER_8; // 14656
  const BARTENDER_NPC_ID = NpcIdentifiers.BARTENDER_18; // 14660
  const STRANGE_CREATURE_NPC_ID = NpcIdentifiers.STRANGE_CREATURE_7; // 14706

  const PARENT_NPC_IDS = new Set([AEMILIA_NPC_ID, FRANCIS_NPC_ID]);
  const BOY_NPC_IDS = new Set([INJURED_BOY_NPC_ID, SHAS_NPC_ID, ETZ_NPC_ID]);

  const NOTICE_BOARD_OBJECT_ID = ObjectIdentifiers.NOTICE_BOARD_7; // 56416
  const HOUSE_LADDER_OBJECT_ID = 56427; // soc_ladder
  const CAVE_ENTER_OBJECT_ID = ObjectIdentifiers.CAVE_118; // 56439
  const CAVE_EXIT_OBJECT_ID = ObjectIdentifiers.CAVE_119; // 56440
  // Unnamed cache multilocs: the server is told the base id of what the client shows.
  const PLANK_OBJECT_ID = 56417;
  const PUDDLE_OBJECT_IDS = new Set([56422, 56423]);
  const WALL_OBJECT_IDS = new Set([56432, 56433, 56434, 56435, 56436]);

  const WET_FABRIC_SCRAP_ITEM_ID = ItemIdentifiers.WET_FABRIC_SCRAP; // 30936
  const SCRIBBLED_NOTE_ITEM_ID = 21664; // the notice board box's two pictures
  const MAPLE_LOGS_ITEM_ID = ItemIdentifiers.MAPLE_LOGS;
  const WILLOW_LONGBOW_ITEM_ID = ItemIdentifiers.WILLOW_LONGBOW;
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER;
  const FISHING_ROD_ITEM_ID = ItemIdentifiers.FISHING_ROD;
  const FISHING_ROD_ITEM_IDS = new Set([
    FISHING_ROD_ITEM_ID,
    ItemIdentifiers.FLY_FISHING_ROD,
    ItemIdentifiers.OILY_FISHING_ROD,
    ItemIdentifiers.BARBARIAN_ROD,
    ItemIdentifiers.PEARL_FISHING_ROD,
    ItemIdentifiers.PEARL_FLY_FISHING_ROD,
    ItemIdentifiers.PEARL_BARBARIAN_ROD,
    ItemIdentifiers.OILY_PEARL_FISHING_ROD,
  ]);
  const WALL_LOG_COST = 4;
  const LONGBOW_COST = 4;

  // Captured on the plank, the wall and the cave mouth.
  const ANIM_CAST = 622;
  const ANIM_HAMMER = 3676;
  const ANIM_CRAWL = 11580;
  const SOUND_HOOKED = 2603;
  const SOUND_HAMMER = 938;
  const SOUND_CLIMBING = 2454;
  const SOUND_DESTROY = 2381;
  const CAST_TICKS = 5;
  const HAMMER_TICKS = 3;
  /** A "You take ... back to Auburnvale." box gains its continue as the screen fades back in. */
  const RETURN_BOX_TICKS = 4;

  const MUSIC_CUSTODIA_MOUNTAINS = 826; // the first den visit
  const MUSIC_STALKERS = 819; // the second

  const DEN_BOUNDS = [[1248, 1343, 9728, 9815, 0]];
  const DEN_INSTANCE = { sourceChunk: [156, 1216], size: [12, 11] };
  const DEN_LANDING = [1296, 9767, 0];
  const CAVE_MOUTH = [1295, 3376, 0];
  const BOYS_LANDING = [1381, 3359, 0];
  const ARIADNA_LANDING = [1369, 3344, 0];
  const ROD_SPAWN_TILE = { x: 1331, y: 3330, z: 0 };

  /** [id, x, y, rotation]: the rockfalls each visit adds. */
  const SOUTH_ROCKS = [
    [57645, 1286, 9744, 3], [57645, 1289, 9744, 0], [57642, 1288, 9745, 3],
    [11426, 1287, 9743, 1], [11426, 1285, 9742, 0], [57643, 1287, 9742, 2],
  ];
  const BOYS_VISIT_ROCKS = [
    ...SOUTH_ROCKS,
    [11426, 1299, 9744, 0], [11426, 1301, 9745, 3], [57643, 1299, 9746, 1], [57642, 1301, 9744, 1],
  ];
  const ANTOS_VISIT_ROCKS = [
    ...SOUTH_ROCKS,
    [11426, 1311, 9763, 0], [11426, 1310, 9765, 3], [57642, 1312, 9765, 0],
  ];
  /** [id, tile, faced tile] */
  const BOYS_IN_DEN = [
    [CARRIED_ETZ_NPC_ID, [1294, 9760, 0], [1296, 9760]],
    [INJURED_BOY_NPC_ID, [1298, 9757, 0], [1297, 9757]],
  ];
  const ANTOS_IN_DEN = [DEN_ANTOS_NPC_ID, [1337, 9753, 0], [1336, 9753]];
  const CREATURES = [
    [[1331, 9757, 0], [1332, 9756]],
    [[1328, 9753, 0], [1329, 9753]],
    [[1331, 9749, 0], [1332, 9750]],
  ];

  const SLAYER_REQUIREMENT = 54;
  const FISHING_REQUIREMENT = 45;
  const CONSTRUCTION_REQUIREMENT = 41;
  const HUNTER_REQUIREMENT = 36;

  /** player -> { npcs: Set } for the ambush; npc -> player. */
  const ambushes = new WeakMap();
  const creatureOwners = new WeakMap();
  /** Players a scene of the quest holds where they are; their clicks do nothing until it lets go of them. */
  const heldScenes = new Map();

  const Scenes = createQuestScenes(api, {
    recoveryAttribute: EXIT_ATTRIBUTE,
    onEnd: (player) => clearAmbush(player),
  });
  let quest;

  const Talk = createTalks(api, PAGE);
  const { play, settled } = Talk;

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const holdsRod = (player) => [...FISHING_ROD_ITEM_IDS].some((id) => held(player, id));
  const flags = (player) => Number(player.getAttribute(FLAGS_ATTRIBUTE)) || 0;
  const hasFlag = (player, bit) => (flags(player) & bit) !== 0;
  const bowsMade = (player) => Number(player.getAttribute(BOWS_ATTRIBUTE)) || 0;
  const stageOf = (player) => quest.getStage(player);
  const isQuestEvent = (event) => event.playing?.page === PAGE
    && (!Array.isArray(event.pages) || event.pages.some((page) => page?.page === PAGE));

  function setFlag(player, bit) {
    if (hasFlag(player, bit)) return;
    player.setAttribute(FLAGS_ATTRIBUTE, flags(player) | bit);
    syncProgressVarbits(player);
  }

  function setBowsMade(player, value) {
    if (bowsMade(player) >= value) return;
    player.setAttribute(BOWS_ATTRIBUTE, value);
    syncProgressVarbits(player);
  }

  /** Raises the stage; never lowers it. */
  function advance(player, stage) {
    if (stageOf(player) < stage) quest.setStage(player, stage);
    syncProgressVarbits(player);
  }

  function wallState(player) {
    if (hasFlag(player, FLAG.WALL_REPAIR)) return 3;
    const stage = stageOf(player);
    if (stage >= STAGE.TASKS) return 2;
    return stage >= STAGE.HOUSE_SEARCH && stage < STAGE.FABRIC_FOUND ? 1 : 0;
  }

  function syncProgressVarbits(player) {
    const sender = player.getPacketSender();
    const bits = flags(player);
    for (const [bit, varbit] of FLAG_VARBITS) sender.sendVarbit(varbit, (bits & bit) !== 0 ? 1 : 0);
    sender.sendVarbit(VARBIT.BOWS_MADE, bowsMade(player));
    sender.sendVarbit(VARBIT.WALL_STATE, wallState(player));
  }

  /** Both of the parents' tasks: the wall reinforced and Ariadna's bows talked over. */
  function syncTasksDone(player) {
    if (stageOf(player) >= STAGE.TASKS && hasFlag(player, FLAG.WALL_REPAIR) && hasFlag(player, FLAG.POSTBOW_CHAT)) {
      advance(player, STAGE.TASKS_DONE);
    }
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    const childrenOfTheSun = { player, key: "children_of_the_sun", complete: false };
    api.emitCustomEvent("quest:is-complete", childrenOfTheSun);
    return (
      childrenOfTheSun.complete === true &&
      skills.getMaxLevel(Skill.SLAYER) >= SLAYER_REQUIREMENT &&
      skills.getMaxLevel(Skill.FISHING) >= FISHING_REQUIREMENT &&
      skills.getMaxLevel(Skill.CONSTRUCTION) >= CONSTRUCTION_REQUIREMENT &&
      skills.getMaxLevel(Skill.HUNTER) >= HUNTER_REQUIREMENT
    );
  }

  // ==========================================================================
  // Which conversation plays
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    if (npcId === MARCUS_NPC_ID) return selectMarcus(player);
    if (npcId === ICTUS_NPC_ID) return selectIctus(player);
    if (npcId === BARTENDER_NPC_ID) return selectBartender(player);
    if (npcId === SHOPKEEPER_NPC_ID) return selectShopkeeper(player);
    if (PARENT_NPC_IDS.has(npcId)) return selectParents(player);
    if (npcId === ARIADNA_NPC_ID) return selectAriadna(player);
    if (BOY_NPC_IDS.has(npcId)) return selectBoys(player);
    return null;
  }

  function selectMarcus(player) {
    const stage = stageOf(player);
    if (stage === STAGE.NOT_STARTED) return null;
    if (quest.isComplete(player)) return "post-quest-dialogue-talking-to-marcus";
    if (stage >= STAGE.BOYS_RETURNED) return "helping-around-town-talking-to-marcus";
    return hasFlag(player, FLAG.CITIZEN)
      ? "parents-anguish-talking-to-marcus-talking-to-marcus-again"
      : "parents-anguish-talking-to-marcus";
  }

  function selectIctus(player) {
    if (quest.isComplete(player)) return "post-quest-dialogue-talking-to-ictus";
    // The dump has no pre-quest Ictus page, so the first quest chat plays then too.
    return hasFlag(player, FLAG.SILLYMAN)
      ? "parents-anguish-talking-to-ictus-talking-to-ictus-again"
      : "parents-anguish-talking-to-ictus";
  }

  /** While the town is being asked around; both quest pages keep the shop option. */
  function askingAround(player) {
    const stage = stageOf(player);
    return stage >= STAGE.STARTED && stage < STAGE.BOYS_RETURNED;
  }

  /** A page variant's steps, to tell which dump of the page is installed. */
  const dumped = (variant) => loadTranscripts(api)?.[PAGE]?.variants?.[variant] ?? [];

  /** An "above" or "below" the dump could not resolve: a jump with nothing to play. */
  const hasLostJump = (steps) => (steps ?? []).some((step) => (step.type === "jump" && !step.steps)
    || hasLostJump(step.steps) || (step.options ?? []).some((option) => hasLostJump(option.steps)));

  function selectBartender(player) {
    const variant = "parents-anguish-talking-to-the-bartender";
    if (!askingAround(player)) return null;
    // A dump without the repeat's "above" menu jumps to the greeting, which then opens the
    // shop; once heard, such a dump goes back to the pub's own page.
    return hasFlag(player, FLAG.BARKEEP) && hasLostJump(dumped(variant)) ? null : variant;
  }

  function selectShopkeeper(player) {
    return askingAround(player) ? "parents-anguish-talking-to-the-shopkeeper" : null;
  }

  function selectParents(player) {
    const stage = stageOf(player);
    if (stage === STAGE.NOT_STARTED) return null;
    if (quest.isComplete(player)) return "post-quest-dialogue-talking-to-aemilia-or-francis";
    if (stage >= STAGE.BOYS_TALKED || (stage >= STAGE.TASKS_DONE && hasFlag(player, FLAG.PREBOYS_CHAT))) {
      return "rescuing-antos-talking-to-aemilia-or-francis";
    }
    if (stage >= STAGE.TASKS) return "helping-around-town-talking-to-aemilia-or-francis";
    if (stage >= STAGE.BOYS_RETURNED) return "parents-anguish-talking-to-etz";
    if (stage >= STAGE.MOUNTAINS) return "parents-anguish-talking-to-aemilia-or-francis-again";
    if (stage >= STAGE.FABRIC_FOUND) return "parents-anguish-talking-to-aemilia-or-francis-after-finding-the-fabric";
    if (stage >= STAGE.WALL_INSPECTED) {
      return "parents-anguish-talking-to-aemilia-or-francis-talking-to-them-again-after-finding-the-scratches-puddles";
    }
    if (hasFlag(player, FLAG.PARENTS)) {
      return "parents-anguish-talking-to-aemilia-or-francis-talking-to-them-again-after-talking-to-ictus";
    }
    if (hasFlag(player, FLAG.PARENTS_REFUSED) && !hasFlag(player, FLAG.SILLYMAN)) {
      return "parents-anguish-talking-to-aemilia-or-francis-talking-to-them-again-before-talking-to-ictus";
    }
    return "parents-anguish-talking-to-aemilia-or-francis";
  }

  function selectAriadna(player) {
    const stage = stageOf(player);
    if (stage === STAGE.NOT_STARTED) return null;
    if (quest.isComplete(player)) return "post-quest-dialogue-talking-to-captain-ariadna";
    if (stage >= STAGE.ANTOS_RETURNED) return "rescuing-antos-talking-to-antos-after-killing-the-strange-creatures";
    if (stage >= STAGE.TASKS_DONE) return "rescuing-antos-talking-to-captain-ariadna";
    if (stage === STAGE.BOYS_RETURNED) return null;
    if (stage >= STAGE.TASKS) {
      if (bowsMade(player) === 0) return "helping-around-town-talking-to-captain-ariadna";
      if (bowsMade(player) >= 2 || held(player, WILLOW_LONGBOW_ITEM_ID, LONGBOW_COST)) {
        return "helping-around-town-talking-to-captain-ariadna-talking-to-her-again";
      }
      return "helping-around-town-talking-to-captain-ariadna-without-all-four-longbows";
    }
    if (stage >= STAGE.PUDDLE_INSPECTED) {
      return "parents-anguish-talking-to-aemilia-or-francis-talking-to-ariadna-again-after-inspecting-puddles";
    }
    return hasFlag(player, FLAG.ARIADNA_MET)
      ? "parents-anguish-talking-to-captain-ariadna-talking-to-ariadna-again"
      : "parents-anguish-talking-to-captain-ariadna";
  }

  function selectBoys(player) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) return "post-quest-dialogue-talking-to-shas-or-etz";
    if (stage >= STAGE.BOYS_TALKED) return "rescuing-antos-talking-to-etz-or-shas-talking-to-them-again";
    if (stage >= STAGE.TASKS_DONE && hasFlag(player, FLAG.PREBOYS_CHAT)) return "rescuing-antos-talking-to-etz-or-shas";
    if (stage >= STAGE.MOUNTAINS && stage < STAGE.BOYS_RETURNED) return "parents-anguish-talking-to-etz";
    return stage === STAGE.BOYS_RETURNED || stage === STAGE.TASKS ? "helping-around-town-attempting-to-climb-the-ladder" : null;
  }

  /** The steps of a variant from the first one `matches` on, to resume an interrupted conversation. */
  const from = (matches) => (steps) => steps.slice(Math.max(0, steps.findIndex(matches)));
  const lineStarting = (start) => (step) => String(step.text ?? step.player ?? "").startsWith(start);

  /** Conversations that carry on from the middle of a page after being interrupted. */
  function resumption(player, npcId) {
    const stage = stageOf(player);
    if (quest.isComplete(player)) return null;
    if (PARENT_NPC_IDS.has(npcId) && stage === STAGE.BOYS_RETURNED) {
      return ["parents-anguish-talking-to-etz", from(lineStarting("I can't believe you found them"))];
    }
    if (npcId !== ARIADNA_NPC_ID) return null;
    if (stage === STAGE.ANTOS_RETURNED) {
      return ["rescuing-antos-talking-to-antos-after-killing-the-strange-creatures", from(lineStarting("You found Antos"))];
    }
    if (stage === STAGE.TASKS && bowsMade(player) >= 2) {
      const heard = hasFlag(player, FLAG.POSTBOW_CHAT);
      return [
        "helping-around-town-talking-to-captain-ariadna-talking-to-her-again",
        from(lineStarting(heard ? "So you've got the bows" : "Thank you, traveller")),
      ];
    }
    return null;
  }

  function handleResumedTalk(event) {
    const { player, npc, npcId } = event;
    const found = resumption(player, npcId);
    if (!found) return false;
    if (!Talk.busy(player)) play(player, npcId, found[0], found[1], npc);
    return true;
  }

  /** Whoever has a page of the quest's for the player says it as a talk of the quest's, with an owner. */
  function questTalkTo(event) {
    const { player, npc, npcId, definition, clickType } = event;
    if (definition?.getActions?.()?.[clickType - 1]?.toLowerCase() !== "talk-to") return;
    const variant = selectVariant({ npcId, player });
    if (!variant || resumption(player, npcId)
      || api.core.PluginManager.emitNpcDialogueVariant({ player, npc, npcId, definition }) !== variant) return;
    event.handled = true;
    if (Talk.busy(player)) return;
    event.handled = play(player, npcId, variant, undefined, npc);
  }

  // ==========================================================================
  // The Wiki's prose conditions
  // ==========================================================================

  function answerCondition(event) {
    if (!isQuestEvent(event)) return null;
    const { player, stepId } = event;
    const stage = stageOf(player);
    const wall = hasFlag(player, FLAG.WALL_REPAIR);
    const bows = bowsMade(player);
    const tasksDone = wall && hasFlag(player, FLAG.POSTBOW_CHAT);
    switch (stepId) {
      // The notice board: without the requirements it finds nothing (re-fetched Wiki); with them, or once started, the posters.
      case "Qmb7BI": return stage === STAGE.NOT_STARTED && !meetsRequirements(player);
      case "QqjGmd": return stage !== STAGE.NOT_STARTED || meetsRequirements(player);
      case "a5opgm": return stage === STAGE.NOT_STARTED; // notice board
      case "9sWiFG": return stage !== STAGE.NOT_STARTED;
      case "d2x19D": return !hasFlag(player, FLAG.BARKEEP); // bartender: first / repeat
      case "dnZSt6": return hasFlag(player, FLAG.BARKEEP);
      case "sE-Xte": return !hasFlag(player, FLAG.SHOPKEEP); // shopkeeper: first / repeat
      case "SzvahS": return hasFlag(player, FLAG.SHOPKEEP);
      case "crIEJs": return !hasFlag(player, FLAG.SILLYMAN); // parents: talked to Ictus
      case "dfjxEe": return hasFlag(player, FLAG.SILLYMAN);
      case "VUkRy-": return stage < STAGE.FABRIC_FOUND; // parents: the fabric
      case "JAMzez": return stage >= STAGE.FABRIC_FOUND && held(player, WET_FABRIC_SCRAP_ITEM_ID);
      case "3Zcn7L": return stage >= STAGE.FABRIC_FOUND && !ownsAnywhere(api, player, WET_FABRIC_SCRAP_ITEM_ID);
      // "You're back. How's it going?".
      case "SVrFyl": return wall && !tasksDone;
      case "YHJ4xt": return !wall && bows === 0;
      case "nKSjoK":
      case "Qf3QS8": return bows === 0;
      case "1588Np": return bows > 0;
      case "1fB80N": return false; // repeats "not reinforced"; its longbow case is missing from the Wiki
      case "ozNjKq": return tasksDone;
      case "Y078tl": // the hand-in's two endings
      case "SWQQtS": return wall;
      case "ERHFag":
      case "9HAS8Q": return !wall;
      case "7Ufx1r": return !held(player, WILLOW_LONGBOW_ITEM_ID, LONGBOW_COST); // Ariadna
      case "RfYDW_": return held(player, WILLOW_LONGBOW_ITEM_ID, LONGBOW_COST);
      case "JwwoQ8": // "Have you spoken to the boys yet?"
      case "jnCLDv": return stage < STAGE.BOYS_TALKED;
      case "TvxADb":
      case "B3lvui": return stage >= STAGE.BOYS_TALKED;
      default: return null;
    }
  }

  // ==========================================================================
  // Progress carried by spoken lines
  // ==========================================================================

  /**
   * [line start, who it is talked with, what happens]. "before" runs as the line shows, "after"
   * once the player continues past it. A handler may also set the line's pause.
   */
  const LINES = [
    ["Hmm... Thanks for the help", [MARCUS_NPC_ID], "before", (p) => stageOf(p) >= STAGE.STARTED && setFlag(p, FLAG.CITIZEN)],
    ["Some local parents I think", [BARTENDER_NPC_ID], "before", (p) => setFlag(p, FLAG.BARKEEP)],
    ["Thank you, traveller", [SHOPKEEPER_NPC_ID], "before", (p) => setFlag(p, FLAG.SHOPKEEP)],
    ["Okay... I think I'll leave you to it", [ICTUS_NPC_ID], "before", (p) => {
      if (stageOf(p) < STAGE.STARTED) return;
      setFlag(p, FLAG.SILLYMAN);
      advance(p, STAGE.ASKED_AROUND);
    }],
    ["I see. Thanks for the information", [ARIADNA_NPC_ID], "before", (p) => stageOf(p) >= STAGE.STARTED && setFlag(p, FLAG.ARIADNA_MET)],
    ["Exactly! Now, go", [...PARENT_NPC_IDS], "before", (p) => setFlag(p, FLAG.PARENTS_REFUSED)],
    ["Thank you.", [...PARENT_NPC_IDS], "before", (p) => {
      if (stageOf(p) !== STAGE.ASKED_AROUND) return;
      setFlag(p, FLAG.PARENTS);
      advance(p, STAGE.HOUSE_SEARCH);
    }],
    ["If you're willing to, it would mean", [...PARENT_NPC_IDS], "before", (p) => {
      if (stageOf(p) === STAGE.FABRIC_FOUND) advance(p, STAGE.MOUNTAINS);
    }],
    ["I'm sure it won't be too much to sort", [...PARENT_NPC_IDS, INJURED_BOY_NPC_ID, SHAS_NPC_ID, ETZ_NPC_ID], "before", (p) => {
      if (stageOf(p) === STAGE.BOYS_RETURNED) advance(p, STAGE.TASKS);
    }],
    ["Yes, but do be patient with them", [...PARENT_NPC_IDS], "before", (p) => setFlag(p, FLAG.PREBOYS_CHAT)],
    ["Four would keep us comfortable", [ARIADNA_NPC_ID], "before", (p) => {
      if (stageOf(p) === STAGE.TASKS) setBowsMade(p, 1);
    }],
    ["Right... Not quite the solution", [ARIADNA_NPC_ID], "before", (p) => {
      if (stageOf(p) !== STAGE.TASKS) return;
      setFlag(p, FLAG.POSTBOW_CHAT);
      syncTasksDone(p);
    }],
    ["This isn't good. I need to get back there", [INJURED_BOY_NPC_ID, SHAS_NPC_ID, ETZ_NPC_ID], "before", (p) => {
      if (stageOf(p) === STAGE.TASKS_DONE) advance(p, STAGE.BOYS_TALKED);
    }],
    ["Behind... you...", [DEN_ANTOS_NPC_ID], "after", (p) => startAmbush(p)],
    ["Thank you. All the best, traveller", [DEN_ANTOS_NPC_ID, ARIADNA_NPC_ID], "after", (p) => {
      if (stageOf(p) === STAGE.ANTOS_RETURNED) quest.complete(p);
    }],
  ];

  /**
   * The recorded head animation of a line, for this page only: common words ("Thank you.") have other heads elsewhere. A
   * line no public recording shows has none. Live has one animation per number of rows, which the player's name can change.
   */
  function recordedHead({ player, step, text }) {
    const speaker = typeof step?.player === "string" ? "player" : speakerOf(step);
    const words = step?.player ?? step?.text;
    const head = CHATHEADS[speaker]?.[words];
    if (head === undefined || !words.includes(NAME_PLACEHOLDER)) return head;
    // The event's words still have the placeholder; the client is sent the name.
    return head + api.core.ChatTextLayout.wrap(text.replaceAll(NAME_PLACEHOLDER, player.getDisplayName())).length - 1;
  }

  /** The Wiki tells some speakers from their namesakes ("Bartender (Auburn Pub)"); the chatbox has the name alone. */
  function speakerOf(step) {
    return typeof step?.speaker === "string" ? step.speaker.replace(/ \(.*\)$/, "") : undefined;
  }

  function handleDialogueLine(event) {
    const { player, npcId } = event;
    if (!player || !isQuestEvent(event) || Talk.endsAt(event)) return;
    const head = recordedHead(event);
    if (head !== undefined) event.expression = head;
    const speaker = speakerOf(event.step);
    if (speaker !== undefined) event.speakerName = speaker;
    const text = String(event.text ?? "");
    // The wall's two lines are the player's own, whoever the page is played with.
    if (text.startsWith("Now then... How do we reinforce you")) {
      const reinforcing = text.endsWith("trick!");
      event.before = () => setFlag(player, FLAG.PREWALL_CHAT);
      if (reinforcing) {
        event.after = () => {
          if (!canReinforce(player)) return Talk.cancel(player, player.getDialogueManager().getOwner());
          player.performAnimation(new Animation(ANIM_HAMMER));
          player.getPacketSender().sendSound(SOUND_HAMMER, 1, 0);
          keepBusy(player, HAMMER_TICKS);
        };
        event.pauseTicks = HAMMER_TICKS;
      }
      return;
    }
    if (text === "There we go!") {
      // The logs or the hammer have gone since the first line.
      if (!canReinforce(player)) {
        event.skip = true;
        return;
      }
      event.before = () => finishWall(player);
      return;
    }
    // An older dump's "below" jump after this line finds nothing, which ended the hand-in here.
    if (text === "So you've got the bows. What now?" && hasLostJump(dumped("helping-around-town-talking-to-captain-ariadna"))) {
      event.after = () => play(player, ARIADNA_NPC_ID,
        "helping-around-town-talking-to-captain-ariadna-talking-to-her-again", from(lineStarting("Well, not a lot really")), event.npc);
      return;
    }
    for (const [start, npcIds, when, run] of LINES) {
      if (!npcIds.includes(npcId) || !text.startsWith(start)) continue;
      event[when] = () => run(player);
      return;
    }
  }

  function handleStartHook(event) {
    const { player, hook } = event;
    if (hook !== START_HOOK || Talk.endsAt(event)) return;
    if (stageOf(player) !== STAGE.NOT_STARTED) return;
    if (!meetsRequirements(player)) {
      player.sendMessage("You do not meet all of the requirements to start Shadows of Custodia.");
      event.end = true;
      return;
    }
    advance(player, STAGE.STARTED);
    player.sendMessage(questStartMessage(player, "Shadows of Custodia"));
  }

  // ==========================================================================
  // Boxes, hand-ins and the two walks home
  // ==========================================================================

  function handleAction(event) {
    const { player, stepId } = event;
    if (!player || !isQuestEvent(event) || Talk.endsAt(event) || !stepId) return;
    switch (stepId) {
      case "Wu2PLA": // the notice board
        event.box = { items: [SCRIBBLED_NOTE_ITEM_ID, SCRIBBLED_NOTE_ITEM_ID] };
        return;
      case "dgJPR9": // the plank is out of reach
        event.box = { items: [WET_FABRIC_SCRAP_ITEM_ID] };
        return;
      case "WaLc74": // "You might be able to reach it with your fishing rod..."
        setFlag(player, FLAG.PLANK_FOUND);
        event.box = { items: [WET_FABRIC_SCRAP_ITEM_ID], pauseTicks: CAST_TICKS };
        event.after = () => {
          if (!holdsRod(player) || !roomForScrap(player)) return Talk.cancel(player, player.getDialogueManager().getOwner());
          player.sendMessage("You cast out your line...");
          player.performAnimation(new Animation(ANIM_CAST));
          keepBusy(player, CAST_TICKS);
        };
        return;
      case "PBhBEM": // sent as the cast began
        event.handled = true;
        return;
      case "ceSMzY":
        hookFabric(player, event);
        return;
      case "aSvlad": // "You show them the scrap of fabric you found."
        if (!held(player, WET_FABRIC_SCRAP_ITEM_ID)) {
          event.handled = true;
          event.end = true;
          return;
        }
        player.getInventory().deleteNumber(WET_FABRIC_SCRAP_ITEM_ID, 1);
        event.box = { items: [WET_FABRIC_SCRAP_ITEM_ID] };
        return;
      case "Z1OThu": { // "Regular destroy options are displayed."
        event.handled = true;
        // A tick later: the ending conversation closes the chatbox the prompt opens in.
        const stillHere = Talk.here(player), sender = player.getPacketSender();
        const opens = sender.getInterruptibleInterfaceOpens();
        const slot = scrapSlots.get(player);
        scrapSlots.delete(player);
        Scenes.later(player, 1, () => {
          if (stillHere() && !Talk.busy(player) && sender.getInterruptibleInterfaceOpens() === opens) confirmDestroy(player, slot);
        });
        return;
      }
      case "I09FpK": // "You take the two boys back to Auburnvale."
        if (!talkMaySetOff(event)) return;
        event.box = { statement: true, holdTicks: RETURN_BOX_TICKS };
        carryHome(event, BOYS_LANDING, STAGE.BOYS_RETURNED);
        return;
      case "d0esGd": // "You take Antos back to Auburnvale."
        if (!talkMaySetOff(event)) return;
        event.box = { statement: true, holdTicks: RETURN_BOX_TICKS };
        carryHome(event, ARIADNA_LANDING, STAGE.ANTOS_RETURNED);
        return;
      case "atm-AZ":
      case "c3igWy": // "You give Captain Ariadna four willow longbows."
        handInLongbows(player, event);
        return;
      default:
        return;
    }
  }

  function hookFabric(player, event) {
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    const stage = stageOf(player);
    if (!holdsRod(player) || stage < STAGE.WALL_INSPECTED || stage >= STAGE.FABRIC_FOUND) {
      event.handled = true;
      event.end = true;
      return;
    }
    if (!held(player, WET_FABRIC_SCRAP_ITEM_ID)) {
      if (player.getInventory().getFreeSlots() < 1) {
        player.sendMessage("You need more inventory space.");
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().adds(WET_FABRIC_SCRAP_ITEM_ID, 1);
    }
    advance(player, STAGE.FABRIC_FOUND);
    player.getPacketSender().sendSound(SOUND_HOOKED, 1, 0);
    event.box = { items: [WET_FABRIC_SCRAP_ITEM_ID] };
  }

  function handInLongbows(player, event) {
    if (bowsMade(player) < 2) {
      if (stageOf(player) !== STAGE.TASKS || !held(player, WILLOW_LONGBOW_ITEM_ID, LONGBOW_COST)) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(WILLOW_LONGBOW_ITEM_ID, LONGBOW_COST);
      setBowsMade(player, 2);
    }
    event.box = { items: [WILLOW_LONGBOW_ITEM_ID, WILLOW_LONGBOW_ITEM_ID] };
  }

  /**
   * `steps`, one a tick from the next on, that hold the player. A death, a teleport, any other move or a logout ends the scene
   * there, and so does another chatbox over that of its talk (`owner`): the player is let go and the rest never comes.
   * Ours: no public recording leaves a scene of this quest.
   */
  function playHeld(player, owner, steps) {
    const scene = { owner, here: onTheWay(player) };
    heldScenes.set(player, scene);
    steps.forEach((step, index) => Scenes.later(scene, index + 1, () => {
      if (heldScenes.get(player) !== scene) return;
      if (!settled(player) || !scene.here() || displaced(player, owner)) return breakOff(player);
      if (index === steps.length - 1) heldScenes.delete(player);
      step?.(scene);
    }));
  }

  function holding(player) {
    const scene = heldScenes.get(player);
    if (!scene) return false;
    if (settled(player) && scene.here() && !displaced(player, scene.owner)) return true;
    breakOff(player);
    return false;
  }

  function checkScene({ player }) {
    const scene = heldScenes.get(player);
    if (scene && displaced(player, scene.owner)) breakOff(player);
  }

  /** The crawl has no dialogue of its own, so any chat interrupts it. */
  function displaced(player, owner) {
    if (Talk.covered(player)) return true;
    if (owner === undefined) return player.getPacketSender().getChatboxGroupId() >= 0;
    const sender = player.getPacketSender();
    return player.getDialogueManager().getOwner() !== owner || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner);
  }

  /** Live's song for the new place starts as the screen fades back in, not with the move (55eb951085de40f1bdfe8a34ded7649e tick 7744). */
  const holdMusic = (player, on) => player.setAttribute(api.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, on ? true : null);

  /** Lets go of a held player: the dark, the controls, what they were doing, and the scene's own chat. */
  function breakOff(player) {
    const scene = heldScenes.get(player);
    if (!scene) return;
    heldScenes.delete(player);
    api.core.TaskManager.cancelTasks(scene);
    const sender = player.getPacketSender();
    // Bank sets its interface id before opening, then writes busy after the open hook.
    if (scene.busy && !sender.isBusyModal() && !player.isTeleportingReturn() && player.getInterfaceId() !== api.core.Bank.MAIN_INTERFACE_ID) {
      sender.sendVarbit(VARBIT.BUSY, 0);
    }
    if (scene.owner !== undefined) Talk.cancel(player, scene.owner);
    Scenes.closeFade(player);
    holdMusic(player, false);
    const free = settled(player), movement = player.getMovementQueue(), blocked = !free && movement.isMovementBlocked();
    const protectedByTravel = !free && player.isUntargetable();
    if (free) player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    Scenes.controls(player, false);
    // A death or a teleport keeps its own hold on them.
    if (blocked) movement.setBlockMovement(true);
    if (protectedByTravel) player.setUntargetable(true);
  }

  /** The player is at something for `ticks`, as the chatbox closes and the talk waits. */
  function keepBusy(player, ticks) {
    const movement = player.getMovementQueue();
    movement.reset().setBlockMovement(true);
    playHeld(player, player.getDialogueManager().getOwner(), [...Array(ticks - 1).fill(null), () => movement.setBlockMovement(false)]);
  }

  /** The fade home, behind the talk's own box: moved two ticks after the black screen, before the box gains its continue. */
  function carryHome(event, landing, stage) {
    const { player } = event;
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    playHeld(player, player.getDialogueManager().getOwner(), [
      () => Scenes.controls(player, true),
      null,
      (scene) => {
        holdMusic(player, true);
        Scenes.end(player, false, { release: false });
        player.moveTo(new Location(...landing));
        scene.here = onTheWay(player);
        Talk.carried(event);
        advance(player, stage);
      },
      () => fadeBackIn(player),
    ]);
  }

  function fadeBackIn(player) {
    holdMusic(player, false);
    Scenes.fade(player, false);
    Scenes.controls(player, false);
    Scenes.later(player, 2, () => Scenes.closeFade(player));
  }

  // ==========================================================================
  // Locs
  // ==========================================================================

  function interactionAction(event) {
    return String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "");
  }

  /** A page of the player's own lines, played as the quest's; false when another chatbox is up. */
  function say(player, variant) {
    return !Talk.busy(player) && play(player, AEMILIA_NPC_ID, variant);
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    const action = interactionAction(event);
    const stage = stageOf(player);
    const take = () => { event.handled = true; };

    if (objectId === NOTICE_BOARD_OBJECT_ID && action === "Check") {
      take();
      say(player, "parents-anguish-reading-the-noticeboard");
    } else if (objectId === PLANK_OBJECT_ID && action === "Inspect") {
      take();
      if (stage >= STAGE.FABRIC_FOUND) say(player, "parents-anguish-finding-the-fabric-reinspecting-the-plank");
      else if (holdsRod(player)) castAtPlank(player);
      else say(player, "parents-anguish-finding-the-fabric-inspecting-the-plank");
    } else if (PUDDLE_OBJECT_IDS.has(objectId) && action === "Inspect") {
      take();
      if (say(player, "parents-anguish-finding-the-fabric-inspecting-a-puddle") && stage >= STAGE.WALL_INSPECTED) advance(player, STAGE.PUDDLE_INSPECTED);
    } else if (WALL_OBJECT_IDS.has(objectId) && action === "Inspect") {
      take();
      if (say(player, "parents-anguish-finding-the-fabric-inspecting-the-wall") && stage >= STAGE.HOUSE_SEARCH) advance(player, STAGE.WALL_INSPECTED);
    } else if (WALL_OBJECT_IDS.has(objectId) && action === "Reinforce") {
      take();
      reinforceWall(player);
    } else if (objectId === CAVE_ENTER_OBJECT_ID && action === "Enter") {
      take();
      enterDen(player);
    } else if (objectId === CAVE_EXIT_OBJECT_ID && action === "Exit") {
      take();
      Scenes.end(player, false);
      player.moveTo(new Location(...CAVE_MOUTH));
    }
  }

  function roomForScrap(player) {
    if (!held(player, WET_FABRIC_SCRAP_ITEM_ID) && player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You need more inventory space.");
      return false;
    }
    return true;
  }

  function castAtPlank(player) {
    if (!roomForScrap(player)) return;
    say(player, "parents-anguish-finding-the-fabric-using-a-fishing-rod-on-the-plank");
  }

  /** A fishing rod used on the plank does what Inspect does with one carried. */
  function handleItemOnObject(event) {
    const { player, objectId, itemId } = event;
    if (objectId !== PLANK_OBJECT_ID || !FISHING_ROD_ITEM_IDS.has(itemId)) return;
    event.handled = true;
    const stage = stageOf(player);
    if (stage < STAGE.WALL_INSPECTED) return;
    if (stage >= STAGE.FABRIC_FOUND) say(player, "parents-anguish-finding-the-fabric-reinspecting-the-plank");
    else castAtPlank(player);
  }

  function reinforceWall(player) {
    if (stageOf(player) < STAGE.TASKS || hasFlag(player, FLAG.WALL_REPAIR)) return;
    const logs = held(player, MAPLE_LOGS_ITEM_ID, WALL_LOG_COST);
    if (logs && held(player, HAMMER_ITEM_ID)) say(player, "helping-around-town-reinforcing-the-wall");
    else if (logs) say(player, "helping-around-town-reinforcing-the-wall-without-a-hammer-even-with-logs");
    else say(player, "helping-around-town-reinforcing-the-wall-without-enough-logs");
  }

  const canReinforce = (player) => stageOf(player) >= STAGE.TASKS && !hasFlag(player, FLAG.WALL_REPAIR)
    && held(player, MAPLE_LOGS_ITEM_ID, WALL_LOG_COST) && held(player, HAMMER_ITEM_ID);

  function finishWall(player) {
    if (!canReinforce(player)) return;
    player.getInventory().deleteNumber(MAPLE_LOGS_ITEM_ID, WALL_LOG_COST);
    setFlag(player, FLAG.WALL_REPAIR);
    syncTasksDone(player);
  }

  /** The parents stop the player at the ladder until the boys are fit to be spoken to. */
  function claimHouseLadder(request) {
    if (request.objectId !== HOUSE_LADDER_OBJECT_ID) return;
    const { player } = request;
    const stage = stageOf(player);
    if (stage === STAGE.BOYS_RETURNED || stage === STAGE.TASKS) {
      request.handled = true;
      say(player, "helping-around-town-attempting-to-climb-the-ladder");
    } else if (stage === STAGE.TASKS_DONE && !hasFlag(player, FLAG.PREBOYS_CHAT)) {
      request.handled = true;
      say(player, "helping-around-town-talking-to-aemilia-or-francis");
    }
  }

  // ==========================================================================
  // The wet fabric scrap
  // ==========================================================================

  function inspectScrap({ player }) {
    say(player, "parents-anguish-finding-the-fabric-inspecting-the-wet-fabric-scrap");
    return true;
  }

  function destroyScrap({ player, slot }) {
    if (say(player, "parents-anguish-finding-the-fabric-destroying-the-wet-fabric-scrap")) scrapSlots.set(player, slot);
    return true;
  }

  function confirmDestroy(player, slot) {
    const inventory = player.getInventory();
    const item = inventory.get(slot);
    if (item?.getId() !== WET_FABRIC_SCRAP_ITEM_ID) return;
    api.emitCustomEvent("destroy-item:confirm", {
      player,
      item,
      slot,
      question: "Are you sure you want to destroy this item?",
      note: "You will not be able to reobtain it.",
      confirm: () => {
        if (inventory.get(slot)?.getId() !== WET_FABRIC_SCRAP_ITEM_ID) return;
        inventory.deleteAtSlot(slot, 1);
        player.getPacketSender().sendSound(SOUND_DESTROY, 100, 0);
        setFlag(player, FLAG.FABRIC_DESTROYED);
      },
    });
  }

  // ==========================================================================
  // The Stalker Den
  // ==========================================================================

  /** Whom the player comes to the den for: "boys", "antos", neither once the quest is done; null while it is closed to them. */
  function denVisit(player) {
    const stage = stageOf(player);
    if (stage >= STAGE.MOUNTAINS && stage < STAGE.BOYS_RETURNED) return "boys";
    if (stage >= STAGE.BOYS_TALKED && stage < STAGE.ANTOS_RETURNED) return "antos";
    return quest.isComplete(player) ? "none" : null;
  }

  function enterDen(player) {
    if (denVisit(player) === null) {
      player.sendMessage("You need to complete Shadows of Custodia to enter the Stalker Den.");
      return;
    }
    if (Talk.busy(player) || heldScenes.has(player)) return;
    // Live starts the crawl a tick after the player arrives at the cave mouth.
    player.getMovementQueue().reset().setBlockMovement(true);
    playHeld(player, undefined, [
      (scene) => {
        scene.busy = true;
        player.getPacketSender().sendVarbit(VARBIT.BUSY, 1);
        player.performAnimation(new Animation(ANIM_CRAWL));
        player.getPacketSender().sendSound(SOUND_CLIMBING, 3, 4);
        Scenes.fade(player, true);
      },
      () => Scenes.controls(player, true),
      (scene) => {
        const visit = denVisit(player);
        if (visit === null) return breakOff(player);
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        holdMusic(player, true);
        if (visit === "none") player.moveTo(new Location(...DEN_LANDING));
        else openDen(player, visit === "antos");
        scene.here = onTheWay(player);
        if (visit === "boys") advance(player, STAGE.DEN);
      },
      ...(quest.isComplete(player) ? [] : [null]),
      () => {
        player.getPacketSender().sendVarbit(VARBIT.BUSY, 0);
        fadeBackIn(player);
      },
    ]);
  }

  function openDen(player, antosVisit) {
    const scene = Scenes.open(player, "custodia-den", DEN_BOUNDS, {
      multi: true,
      musicTrack: antosVisit ? MUSIC_STALKERS : MUSIC_CUSTODIA_MOUNTAINS,
      canTeleport: () => null,
      npcAggression: () => null,
    }, { instance: DEN_INSTANCE, at: DEN_LANDING, exit: CAVE_MOUTH });
    for (const [id, x, y, rotation] of antosVisit ? ANTOS_VISIT_ROCKS : BOYS_VISIT_ROCKS) {
      Scenes.loc(scene, { id, x, y, z: 0, face: rotation });
    }
    for (const [id, tile, faced] of antosVisit ? [ANTOS_IN_DEN] : BOYS_IN_DEN) Scenes.actor(scene, id, tile, faced);
    Scenes.controls(player, true);
  }

  function handleAntosTalk(event) {
    const { player, npc, npcId } = event;
    if (npcId !== DEN_ANTOS_NPC_ID) return false;
    const stage = stageOf(player);
    if (stage < STAGE.BOYS_TALKED || stage >= STAGE.ANTOS_RETURNED) return false;
    if (Talk.busy(player)) return true;
    if (hasFlag(player, FLAG.CREATURES_SLAIN)) {
      play(player, npcId, "rescuing-antos-talking-to-antos-after-killing-the-strange-creatures", undefined, npc);
    } else if (!ambushes.has(player)) {
      play(player, npcId, "rescuing-antos-talking-to-antos", undefined, npc);
    }
    return true;
  }

  function startAmbush(player) {
    const scene = Scenes.get(player);
    if (!scene || ambushes.has(player) || hasFlag(player, FLAG.CREATURES_SLAIN)) return;
    setFlag(player, FLAG.STALKERS);
    const npcs = new Set();
    ambushes.set(player, { npcs });
    for (const [tile, faced] of CREATURES) {
      const npc = Scenes.actor(scene, STRANGE_CREATURE_NPC_ID, tile, faced);
      if (!npc) continue;
      npcs.add(npc);
      creatureOwners.set(npc, player);
      npc.getCombat?.().attack(player);
    }
  }

  // Every death starts the same countdown, including one with no credited killer.
  function creatureDying({ npc }) {
    if (!creatureOwners.has(npc)) return;
    api.core.TaskManager.submit(new api.core.CountdownTask(null, npc.getCurrentDefinition().getDeathTicks(), () => creatureGone(npc)));
  }

  function clearAmbush(player) {
    const ambush = ambushes.get(player);
    if (!ambush) return;
    for (const npc of ambush.npcs) creatureOwners.delete(npc);
    ambushes.delete(player);
  }

  function creatureGone(npc) {
    const player = creatureOwners.get(npc);
    if (!player) return;
    creatureOwners.delete(npc);
    const ambush = ambushes.get(player);
    if (!ambush) return;
    ambush.npcs.delete(npc);
    if (ambush.npcs.size > 0) return;
    ambushes.delete(player);
    if (!settled(player) || !Scenes.get(player)) return;
    // Kept at once: a logout in the two ticks before the stage must not bring the creatures back.
    setFlag(player, FLAG.CREATURES_SLAIN);
    Scenes.later(player, 2, () => syncCreaturesSlain(player));
  }

  function syncCreaturesSlain(player) {
    if (stageOf(player) === STAGE.BOYS_TALKED && hasFlag(player, FLAG.CREATURES_SLAIN)) advance(player, STAGE.CREATURES);
  }

  // ==========================================================================
  // Login, journal and rewards
  // ==========================================================================

  /** Saves from before the longbow talk had its own bit. */
  function migrateFlags(player) {
    if (bowsMade(player) >= 2 && hasFlag(player, FLAG.LEGACY_GUARD_CAPTAIN)) {
      player.setAttribute(FLAGS_ATTRIBUTE, flags(player) | FLAG.POSTBOW_CHAT);
    }
  }

  function handleLogin({ player }) {
    if (!player) return;
    migrateFlags(player);
    syncProgressVarbits(player);
    syncTasksDone(player);
    syncCreaturesSlain(player);
    refreshQuestList(player);
  }

  function handleBootstrap({ player }) {
    syncProgressVarbits(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    breakOff(player);
    Scenes.end(player, true);
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    const history = [
      "<str>I read the notice board in the Auburn Pub and offered to help find</str>",
      "<str>Auburnvale's missing people.</str>",
      "<str>I followed a trail of strange puddles from the missing boys' house to</str>",
      "<str>the Custodia Pass and brought the two boys home from a cave there.</str>",
      "<str>I reinforced the wall of their house, armed the guard with longbows and</str>",
      "<str>rescued Antos from the strange creatures in the Stalker Den.</str>",
    ];
    const upTo = (count, ...lines) => [...history.slice(0, count), "", ...lines];
    if (stage >= STAGE.COMPLETE) return upTo(6, "<col=ff0000>QUEST COMPLETE!</col>");
    if (stage >= STAGE.ANTOS_RETURNED) return upTo(6, "I should speak to <col=800000>Captain Ariadna</col>.");
    if (stage >= STAGE.CREATURES) return upTo(5, "I should speak to <col=800000>Antos</col> again now the creatures are dead.");
    if (stage >= STAGE.BOYS_TALKED) {
      return upTo(5, "The boys told me that <col=800000>Antos</col> is still in the cave.", "I should go back and rescue him.");
    }
    if (stage >= STAGE.TASKS_DONE) {
      return upTo(4, "Both tasks are done. <col=800000>Etz</col> and <col=800000>Shas</col> are upstairs", "in their parents' house.");
    }
    if (stage >= STAGE.TASKS) {
      let bows = "I should speak to <col=800000>Captain Ariadna</col> by the town gates.";
      if (bowsMade(player) >= 2) bows = "<str>I gave Captain Ariadna the four willow longbows.</str>";
      else if (bowsMade(player) === 1) bows = "I should bring Captain Ariadna four willow longbows.";
      return upTo(4, hasFlag(player, FLAG.WALL_REPAIR)
        ? "<str>I have reinforced the scratched wall of the boys' house.</str>"
        : "I need to reinforce the scratched wall with four maple logs and a hammer.", bows);
    }
    if (stage >= STAGE.BOYS_RETURNED) return upTo(4, "I should speak to the boys' parents.");
    if (stage >= STAGE.DEN) return upTo(2, "I found the boys in a cave in the Custodia Pass.");
    if (stage >= STAGE.MOUNTAINS) return upTo(2, "The puddle trail leads towards the mountains in the Custodia Pass.");
    if (stage >= STAGE.FABRIC_FOUND) {
      return upTo(2, "I should tell <col=800000>Aemilia</col> and <col=800000>Francis</col> about the fabric I found.");
    }
    if (stage >= STAGE.PUDDLE_INSPECTED) return upTo(2, "I should follow the puddles from the missing boys' house.");
    if (stage >= STAGE.WALL_INSPECTED) return upTo(2, "The scratches on the wall lead away in a trail of strange puddles.");
    if (stage >= STAGE.HOUSE_SEARCH) return upTo(2, "Their parents let me search the house; I should look at the wall outside.");
    if (stage >= STAGE.ASKED_AROUND) {
      return upTo(2, "I should speak to <col=800000>Aemilia</col> and <col=800000>Francis</col>, the missing boys' parents.");
    }
    if (stage >= STAGE.STARTED) return upTo(2, "I should ask the townsfolk what they know about the disappearances.");
    return [
      "I can start this quest by reading the <col=800000>Notice Board</col>",
      "in the Auburn Pub in Auburnvale.",
    ];
  }

  /** The Wiki's rod spawn, which the ground spawn import leaves to this plugin. */
  function rodSpawn() {
    return [{ id: FISHING_ROD_ITEM_ID, location: { ...ROD_SPAWN_TILE }, amt: 1, respawn: 100 }];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SLAYER, 10000);
    skills.addExperiences(Skill.HUNTER, 4000);
    skills.addExperiences(Skill.FISHING, 3000);
    skills.addExperiences(Skill.CONSTRUCTION, 3000);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(FLAGS_ATTRIBUTE, 0);
  api.persistAttribute(BOWS_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "shadows_of_custodia",
    name: "Shadows of Custodia",
    varpId: VARP_SHADOWS_OF_CUSTODIA,
    varbitId: VARBIT.STAGE,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 2,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    scrollItemId: ItemIdentifiers.ANTLER_GUARD, // 31081, the completed-scroll icon (capture 4190)
    xpRewards: [
      { skillId: Skill.SLAYER.getIndex(), amount: 10000, label: "Slayer" },
      { skillId: Skill.HUNTER.getIndex(), amount: 4000, label: "Hunter" },
      { skillId: Skill.FISHING.getIndex(), amount: 3000, label: "Fishing" },
      { skillId: Skill.CONSTRUCTION.getIndex(), amount: 3000, label: "Construction" },
    ],
    otherRewards: ["Stalker Den Access"],
    rewardOrder: ["other", "xp"], // rsprox 238/04190.txt:32757-32763
    buildJournal,
    onReward: grantReward,
  });

  api.registerDefinitionSource("ground_items", { name: "shadows-of-custodia", load: rodSpawn });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", Talk.hold);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", Talk.hold);
  api.onCustomEvent("npc-dialogue:choice", Talk.check);
  api.onCustomEvent("npc-dialogue:menu", Talk.check);
  api.onCustomEvent("interface:opened", Talk.windowOpened);
  api.onCustomEvent("player:input", Talk.answered);
  api.onNpcInteraction(questTalkTo);
  api.onNpcInteraction("Aemilia", { "Talk-to": handleResumedTalk });
  api.onNpcInteraction("Francis", { "Talk-to": handleResumedTalk });
  api.onNpcInteraction("Captain Ariadna", { "Talk-to": handleResumedTalk });
  api.onNpcInteraction("Antos", { "Talk-to": handleAntosTalk });
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject);
  api.onItemAction("Wet fabric scrap", { Inspect: inspectScrap, Destroy: destroyScrap });
  api.onCustomEvent("ladders:climb", claimHouseLadder);
  api.onNpcDeathAnimation(creatureDying);
  api.onCustomEvent("interface:opened", checkScene);
  api.onCustomEvent("player:input", checkScene);
  holdSceneClicks(api, holding, breakOff);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onPlayerLogout(handleLogout);
};
