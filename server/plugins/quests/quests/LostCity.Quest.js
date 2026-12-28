/**
 * Lost City (members).
 *
 * The four adventurers in Lumbridge Swamp (archer 1157, warrior 1158, monk 1159,
 * wizard 1160), Shamus (1162), the cave monk (1164) and the tool leprechauns are
 * indexed on the "Lost City" transcript page, so their talk is transcript-driven;
 * this plugin selects the variant by stage and answers the page's one prose
 * condition. The tree spirit (1163) is indexed but not spoken to; its defeat is
 * wired through onNpcDeath.
 *
 * The gathering gameplay is supplied here: chopping the leprechaun tree spawns
 * Shamus, chopping the Dramen tree spawns the tree spirit then yields a branch,
 * a knife carves the branch into a staff, and opening the Zanaris shed door while
 * wielding the staff teleports to Zanaris and completes the quest. Without the staff or
 * diary the door is an ordinary pass-through door (Doors.plugin); the elite Lumbridge &
 * Draynor Diary or the easy "Dance in the shack" clue change what Open does (Wiki).
 *
 * Stages (varp 147): 1 started, 2 spoken to Shamus, 3 spirit defeated,
 * 4 branch chopped, 5 staff made, 6 complete.
 *
 * The tree spirit and Shamus are spawned owner-only per player, reused on
 * repeated chops, and reaped on logout and quest completion.
 * The warrior has a separate post-quest transcript; the other adventurers reuse
 * their after-shamus lines because the dump has no post-quest variant for them.
 *
 * Entrana.plugin owns the shared ferry search and boat travel. The Cave monk's
 * warning and one-way dungeon ladder remain part of this quest's route.
 */
module.exports = function registerLostCityQuest(api) {
  const {
    Skill,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    Equipment,
    Location,
    Animation, Graphic, Sound, TeleportType, TeleportHandler, Task, TaskManager,
    DialogueChainBuilder, NpcDialogue, StatementDialogue, OptionDialogue,
  } = api.core;
  const { registerQuest, startTranscript, questStartMessage } = require("../QuestRuntime");

  const PAGE = "Lost City";
  const TALK_PAGES = new Set([PAGE, "Cave monk", "Warrior (Lost City)"]);
  const LINES = require("../lostcity/data/lines.json").lines;

  const ARCHER_NPC_ID = NpcIdentifiers.ARCHER;
  const WARRIOR_NPC_ID = NpcIdentifiers.WARRIOR;
  const MONK_NPC_ID = NpcIdentifiers.MONK_9;
  const WIZARD_NPC_ID = NpcIdentifiers.WIZARD;
  const SHAMUS_NPC_ID = NpcIdentifiers.SHAMUS;
  const TREE_SPIRIT_NPC_ID = NpcIdentifiers.TREE_SPIRIT;
  const CAVE_MONK_NPC_ID = NpcIdentifiers.CAVE_MONK;
  const TOOL_LEPRECHAUN_NPC_IDS = new Set([
    NpcIdentifiers.TOOL_LEPRECHAUN,
    NpcIdentifiers.TOOL_LEPRECHAUN_3,
    NpcIdentifiers.TOOL_LEPRECHAUN_4,
    NpcIdentifiers.TOOL_LEPRECHAUN_5,
  ]);

  const VARP_LOST_CITY = 147;
  const STAGE_STARTED = 1;
  const STAGE_SPOKEN_SHAMUS = 2;
  const STAGE_SPIRIT_DEFEATED = 3;
  const STAGE_TREE_CHOPPED = 4;
  const STAGE_STAFF_MADE = 5;
  const STAGE_COMPLETE = 6;

  const DRAMEN_BRANCH_ITEM_ID = ItemIdentifiers.DRAMEN_BRANCH;
  const DRAMEN_STAFF_ITEM_ID = ItemIdentifiers.DRAMEN_STAFF;
  const KNIFE_ITEM_ID = ItemIdentifiers.KNIFE;

  const AXE_ITEM_IDS = [
    ItemIdentifiers.BRONZE_AXE,
    ItemIdentifiers.IRON_AXE,
    ItemIdentifiers.STEEL_AXE,
    ItemIdentifiers.BLACK_AXE,
    ItemIdentifiers.MITHRIL_AXE,
    ItemIdentifiers.ADAMANT_AXE,
    ItemIdentifiers.RUNE_AXE,
    ItemIdentifiers.DRAGON_AXE,
    ItemIdentifiers.INFERNAL_AXE,
    ItemIdentifiers._3RD_AGE_AXE,
    ItemIdentifiers.CRYSTAL_AXE,
    ItemIdentifiers.DRAGON_FELLING_AXE,
  ];

  const LEPRECHAUN_TREE_LOC_ID = ObjectIdentifiers.TREE_12;
  const DRAMEN_TREE_LOC_ID = ObjectIdentifiers.DRAMEN_TREE;
  /** What opens the way to Zanaris when wielded: the Lunar staff is "an enhanced dramen staff" and does it too (Wiki, Lunar staff). */
  const ZANARIS_STAFF_ITEM_IDS = new Set([DRAMEN_STAFF_ITEM_ID, ItemIdentifiers.LUNAR_STAFF]);
  const wieldsZanarisStaff = (player) => ZANARIS_STAFF_ITEM_IDS.has(player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.());
  const ZANARIS_DOOR_LOC_ID = ObjectIdentifiers.DOOR_72;
  // Clue scroll (easy) - Dance in the shack in Lumbridge Swamp (cache row 2104).
  const SHACK_CLUE_SCROLL_ITEM_ID = ItemIdentifiers.CLUE_SCROLL_EASY__69;
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
  const ZANARIS_FORCE_TITLE = "A magical force calls you to Zanaris.";
  const ZANARIS_FORCE_OPTIONS = ["Let it transport you to Zanaris.", "Just enter the shed."];

  const SHAMUS_TILE = { x: 3139, y: 3211, z: 0 };
  const TREE_SPIRIT_TILE = { x: 2860, y: 9737, z: 0 };
  const SPIRIT_FIRST_BLOW_TICKS = 3;
  const ZANARIS_TILE = { x: 2452, y: 4473, z: 0 };
  const SHED_ENTRY_TILE = new Location(3202, 3169, 0);
  const SHED_INNER_TILE = new Location(3203, 3169, 0);
  const pendingEntries = new WeakMap();
  // RSProx 3173, entry twice: 3265(delay 30 client ticks)/569/1098, then arrival +3 game ticks.
  // Use the existing cancellable teleport task; no fairy-ring dials, busy varbit or destination log.
  const SHED_TELEPORT = new TeleportType(3, new Animation(3265, 30), null,
    new Animation(3266), new Graphic(569), null, null, { sound: new Sound(1098, 1, 0, 1) });


  // One-way ladder 2408 at 2820,3374 and Cave monk 1164 both land here; 2820,9774
  // itself is blocked map data.
  const ENTRANA_DUNGEON_LANDING = { x: 2822, y: 9774, z: 0 };

  const CAVE_DESCENT_ACTION_ID = "u31XRz";
  /**
   * The descent leaves 5% of the prayer points, rounded up. The share is worked out from nine rsprox.com recordings, points
   * before and after: 64 to 4, 60 to 3, 50 to 3, 47 to 3, 44 to 3, 37 to 2, 30 to 2, 28 to 2, 17 to 1.
   */
  const DESCENT_PRAYER_PERCENT = 5;
  const ENTRANA_LADDER_OBJECT_ID = 2408;
  const ENTRANA_LADDER_TILE = { x: 2820, y: 3374, z: 0 };

  /** Owner-only quest NPCs by player, so a repeat chop reuses one and logout/complete reaps it. */
  const spawnedByPlayer = new WeakMap();

  /** The player's line whose Continue starts the quest, not the "Yes." before it (all nine rsprox.com recordings). */
  const START_LINE = "So a leprechaun knows where Zanaris is eh?";

  /** RSProx 3175 t401/t448: the "me house" chathead plays chatang2. */
  const SHAMUS_ANGRY_EXPRESSION = 615;
  const SHAMUS_LIFETIME_TICKS = 100;
  /** Every Lost City/Shamus variant step that is the "The leprechaun magically disappears." box. */
  const SHAMUS_DISAPPEAR_STEP_IDS = new Set(["qdoJ9W", "OyPO7t", "lm9GrR", "P0tHGF", "jN6_1I", "tCdqjY"]);

  function scheduleShamusDespawn(player, shamus) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(SHAMUS_LIFETIME_TICKS, player, false); }
      execute() {
        this.stop();
        if (spawnedByPlayer.get(player)?.shamus === shamus) clearTrackedNpc(player, "shamus");
      }
    })());
  }

  let quest;
  let pluginApi;

  function trackedNpc(player, key) {
    const npc = spawnedByPlayer.get(player)?.[key];
    if (!npc) return null;
    return typeof npc.isRegistered === "function" && !npc.isRegistered() ? null : npc;
  }

  function spawnTrackedNpc(player, key, definition) {
    const existing = trackedNpc(player, key);
    if (existing) return existing;
    const npc = pluginApi.spawnNpc(definition);
    if (!npc) return null;
    const state = spawnedByPlayer.get(player) ?? {};
    state[key] = npc;
    spawnedByPlayer.set(player, state);
    return npc;
  }

  function clearTrackedNpc(player, key) {
    const state = spawnedByPlayer.get(player);
    if (!state) return;
    const npc = state[key];
    state[key] = null;
    if (npc && (typeof npc.isRegistered !== "function" || npc.isRegistered())) pluginApi.removeNpc(npc);
  }

  function reapTrackedNpcs(player) {
    clearTrackedNpc(player, "shamus");
    clearTrackedNpc(player, "spirit");
    spawnedByPlayer.delete(player);
  }

  const hasItem = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const hasAxe = (player) => AXE_ITEM_IDS.some((id) => hasItem(player, id)
    || player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === id);
  const woodcuttingLevel = (player) => player.getSkillManager().getCurrentLevel(Skill.WOODCUTTING);

  /**
   * The journal from the start to completion, line by line as live sent it (rsprox.com f4478f73c7bc4581a3e045833ec148e6
   * t140, t179, t924, t951, t987 and t1406).
   */
  const JOURNAL_FOUND_OUT = [
    "<str>According to one of the adventurers in Lumbridge Swamp <str>the",
    "<str>entrance to Zanaris is somewhere around there.",
  ];
  const JOURNAL_LEPRECHAUN_FOUND = [...JOURNAL_FOUND_OUT, "<str>I found a Leprechaun hiding in a nearby tree."];
  const JOURNAL_SPIRIT_DEFEATED = [
    ...JOURNAL_LEPRECHAUN_FOUND,
    "<str>He told me that the entrance to Zanaris is in the shed in",
    "<str><str>Lumbridge swamp but only if I am carrying a Dramen Staff.",
    "<str>The Dramen Tree was guarded by a powerful Tree Spirit.",
  ];
  const JOURNAL_STAFF_MADE = [...JOURNAL_SPIRIT_DEFEATED, "<str>I cut a branch from the tree and crafted a Dramen Staff."];
  const JOURNAL = {
    [STAGE_STARTED]: [
      ...JOURNAL_FOUND_OUT,
      "<col=000080>Apparently there is a <col=800000>leprechaun<col=000080> hiding in a <col=800000>tree<col=000080> nearby <col=000080>who",
      "<col=000080>can tell me how to enter the <col=800000>Lost City of Zanaris",
    ],
    [STAGE_SPOKEN_SHAMUS]: [
      ...JOURNAL_LEPRECHAUN_FOUND,
      "<col=000080>He told me that the entrance to <col=800000>Zanaris<col=000080> is in the <col=800000>shed<col=000080> in",
      "<col=000080><col=800000>Lumbridge swamp<col=000080> but only if I am carrying a <col=800000>Dramen Staff",
      "<col=000080>I can find a <col=800000>Dramen Tree<col=000080> in a cave on <col=800000>Entrana<col=000080> somewhere",
    ],
    [STAGE_SPIRIT_DEFEATED]: [
      ...JOURNAL_SPIRIT_DEFEATED,
      "<col=000080>With the <col=800000>Spirit<col=000080> defeated I can cut a <col=800000>branch<col=000080> from the tree",
    ],
    [STAGE_TREE_CHOPPED]: [
      ...JOURNAL_SPIRIT_DEFEATED,
      "<col=000080>I should <col=800000>craft<col=000080> the <col=800000>branch<col=000080> from the tree into a <col=800000>staff",
    ],
    [STAGE_STAFF_MADE]: [
      ...JOURNAL_STAFF_MADE,
      "<col=000080>I should enter <col=800000>Zanaris<col=000080> by going to the <col=800000>shed<col=000080> in <col=800000>Lumbridge",
      "<col=800000><col=800000>Swamp<col=000080> while keeping the <col=800000>Dramen staff<col=000080> with me",
    ],
    [STAGE_COMPLETE]: [
      ...JOURNAL_STAFF_MADE,
      "<str>With the mystical Dramen Staff in my possession I was <str>able to",
      "<str>enter Zanaris through the shed in Lumbridge swamp.",
      "",
      "<col=ff0000>QUEST COMPLETE!",
    ],
  };

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_STARTED) return JOURNAL[Math.min(stage, STAGE_COMPLETE)];
    return [
      "I can start this quest by speaking to the <col=800000>adventurers</col>",
      "in Lumbridge Swamp.",
      "",
      "Level 31 Crafting",
      "Level 36 Woodcutting",
      "I must defeat a spirit without bringing weapons to Entrana.",
    ];
  }

  /** Wiki: 31 Crafting and 36 Woodcutting. */
  const REQUIRED_SKILLS = [
    { skill: Skill.CRAFTING, level: 31, label: "Crafting" },
    { skill: Skill.WOODCUTTING, level: 36, label: "Woodcutting" },
  ];

  function missingSkillRequirements(player) {
    const skills = player.getSkillManager();
    return REQUIRED_SKILLS.filter((requirement) => skills.getMaxLevel(requirement.skill) < requirement.level);
  }

  function answerCondition({ player, text }) {
    const value = String(text).toLowerCase();
    if (value.includes("lower than 45 combat")) {
      return (
        player.getSkillManager().getCombatLevel() < 45 &&
        missingSkillRequirements(player).length > 0
      );
    }
    return null;
  }

  function adventurerVariant(stage, firstVariant, againVariant, afterShamusVariant) {
    if (stage >= STAGE_SPOKEN_SHAMUS) return afterShamusVariant;
    if (stage >= STAGE_STARTED) return againVariant;
    return firstVariant;
  }

  function shamusVariant(stage, player) {
    if (stage >= STAGE_SPOKEN_SHAMUS) return "talking-to-a-tool-leprechaun-leprechaun-in-a-tree-subsequent-talks";
    if (stage >= STAGE_STARTED) {
      return "talking-to-a-tool-leprechaun-leprechaun-in-a-tree-first-talk";
    }
    return "talking-to-a-tool-leprechaun-leprechaun-in-a-tree-talking-to-shamus-before-starting-the-quest";
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    switch (npcId) {
      case WARRIOR_NPC_ID:
        if (stage >= STAGE_COMPLETE) return { page: "Warrior (Lost City)", variant: "standard-dialogue-after-lost-city" };
        return adventurerVariant(
          stage,
          "starting-out-adventurer-camp-warrior",
          "starting-out-adventurer-camp-talking-to-warrior-again-after-learning-about-zanaris",
          "talking-to-a-tool-leprechaun-leprechaun-in-a-tree-talking-to-warrior-after-talking-to-shamus"
        );
      case ARCHER_NPC_ID:
        return adventurerVariant(
          stage,
          "starting-out-adventurer-camp-archer",
          "starting-out-adventurer-camp-talking-to-archer-again-after-learning-about-zanaris",
          "talking-to-a-tool-leprechaun-leprechaun-in-a-tree-talking-to-archer-after-talking-to-shamus"
        );
      case MONK_NPC_ID:
        return adventurerVariant(
          stage,
          "starting-out-adventurer-camp-monk",
          "starting-out-adventurer-camp-talking-to-monk-again-after-learning-about-zanaris",
          "talking-to-a-tool-leprechaun-leprechaun-in-a-tree-talking-to-monk-after-talking-to-shamus"
        );
      case WIZARD_NPC_ID:
        return adventurerVariant(
          stage,
          "starting-out-adventurer-camp-wizard",
          "starting-out-adventurer-camp-talking-to-wizard-again-after-learning-about-zanaris",
          "talking-to-a-tool-leprechaun-leprechaun-in-a-tree-talking-to-wizard-after-talking-to-shamus"
        );
      case SHAMUS_NPC_ID:
        return shamusVariant(stage, player);
      case CAVE_MONK_NPC_ID:
        return { page: "Cave monk", variant: "standard-dialogue" };
      default:
        // Wiki (Tool Leprechaun, Trivia): during Lost City the player can ask any of the
        // Tool Leprechauns about Zanaris. The question leaves the menu once the quest ends.
        if (TOOL_LEPRECHAUN_NPC_IDS.has(npcId) && stage >= STAGE_STARTED && stage < STAGE_COMPLETE) {
          return "talking-to-a-tool-leprechaun";
        }
        return null;
    }
  }

  /** Stage 1 and live's start message come as START_LINE is continued (577cff7c3c554709a8a85bb1017992dc t2003-2004). */
  function startAfterLine(request) {
    if (request.playing?.page !== PAGE || request.step.player !== START_LINE) return;
    const { player, after } = request;
    request.after = () => {
      after?.();
      if (quest.getStage(player) >= STAGE_STARTED) return;
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, "Lost City"));
    };
  }

  /** Live's chat animation for the line (lostcity/data/lines.json). */
  function animateLine(request) {
    if (!TALK_PAGES.has(request.playing?.page)) return;
    const { step } = request;
    const speaker = typeof step.player === "string" ? "player" : step.speaker ?? request.definition?.getName?.();
    const animation = LINES[`${speaker}|${String(step.player ?? step.npc ?? step.text).replace(/\s+/g, " ")}`];
    if (Number.isInteger(animation)) request.expression = animation;
  }

  function handleTreeSpiritDeath({ killer, npcId, npc }) {
    if (npcId !== TREE_SPIRIT_NPC_ID || !killer) return;
    const state = spawnedByPlayer.get(killer);
    if (!npc || state?.spirit !== npc) return;
    state.spirit = null;
    if (quest.getStage(killer) === STAGE_SPOKEN_SHAMUS) {
      quest.setStage(killer, STAGE_SPIRIT_DEFEATED);
      // RSProx 105426/106212/106217: a mesbox (interface 229), not a game message.
      killer.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new StatementDialogue(0, "With the Tree Spirit defeated you can now chop the tree.")));
    }
  }

  /**
   * Chopping the leprechaun's tree flushes Shamus out, silently, on the tile beside it (RSProx 106212:
   * no game message, Shamus 1162 added at 3139,3211). He comes out at every stage: before the start
   * (Wiki transcript "Talking to Shamus before starting the quest") and after completion (RSProx 3175).
   * Chopping while he is out gets his "me house" line; he leaves 100 ticks after he appears (RSProx 3175:
   * added t195/t399, removed t295/t499, talked to or not) or when his dialogue's last box is continued.
   */
  function handleTreeChop(event) {
    if (event.objectId !== LEPRECHAUN_TREE_LOC_ID) return;
    const { player } = event;
    if (!hasAxe(player)) {
      // RSProx 3174 t2337.
      player.sendMessage("You do not have an axe which you have the level to use.");
      event.handled = true;
      return;
    }
    if (trackedNpc(player, "shamus")) {
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new NpcDialogue(0, SHAMUS_NPC_ID, "Hey! Yer big elephant! Don't go choppin' down me house, now!", undefined, SHAMUS_ANGRY_EXPRESSION)));
      event.handled = true;
      return;
    }
    const shamus = spawnTrackedNpc(player, "shamus", {
      id: SHAMUS_NPC_ID,
      ...SHAMUS_TILE,
      wanderRadius: 5,
      owner: player,
      ownerOnly: true,
    });
    if (shamus) scheduleShamusDespawn(player, shamus);
    event.handled = true;
  }

  /** Chopping the Dramen tree spawns the spirit, then yields a branch. */
  function handleDramenTreeChop(event) {
    if (event.objectId !== DRAMEN_TREE_LOC_ID) return;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_SPOKEN_SHAMUS) {
      // Wiki (Dramen branch).
      player.sendMessage("The tree seems to have an ominous aura to it. You do not feel like chopping it down.");
      event.handled = true;
      return;
    }
    if (!hasAxe(player)) {
      player.sendMessage("You need an axe to chop this tree.");
      event.handled = true;
      return;
    }
    if (woodcuttingLevel(player) < 36) {
      player.sendMessage("You need level 36 Woodcutting to chop this tree.");
      event.handled = true;
      return;
    }
    if (stage === STAGE_SPOKEN_SHAMUS) {
      // RSProx 106212/106217: the spirit is added at 2860,9737 shouting this overhead; no game message.
      const waiting = trackedNpc(player, "spirit");
      const spirit = spawnTrackedNpc(player, "spirit", {
        id: TREE_SPIRIT_NPC_ID,
        ...TREE_SPIRIT_TILE,
        owner: player,
        ownerOnly: true,
      });
      spirit?.forceChat("You must defeat me before touching the tree!");
      // It comes for the player the tick after it appears, from behind the tree too, where ordinary aggression has no
      // line of sight, and strikes on the third tick at the soonest (rsprox.com 577cff7c3c554709a8a85bb1017992dc
      // t2505-2508; 4f8a1d720ffe42c292355240a8c97880 t4083-4086 with the player beside it from the start). It takes the
      // straight way: with the player south of the tree it stops behind it until they move out to the side
      // (f4478f73c7bc4581a3e045833ec148e6 t817-820).
      const combat = spirit?.getCombat?.();
      if (combat && !waiting) combat.setAttackDelay(SPIRIT_FIRST_BLOW_TICKS);
      if (combat && combat.getTarget() !== player) combat.attack(player);
      event.handled = true;
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space.");
      event.handled = true;
      return;
    }
    api.emitCustomEvent("woodcutting:chop", {
      player, object: event.object, logId: DRAMEN_BRANCH_ITEM_ID, handled: false,
    });
    event.handled = true;
  }

  function handleWoodcuttingSuccess({ player, logId }) {
    if (logId === DRAMEN_BRANCH_ITEM_ID && quest.getStage(player) === STAGE_SPIRIT_DEFEATED) {
      quest.setStage(player, STAGE_TREE_CHOPPED);
    }
  }

  function handleStaffCraft(event) {
    const ids = [event.usedItemId, event.usedWithItemId];
    if (!ids.includes(KNIFE_ITEM_ID) || !ids.includes(DRAMEN_BRANCH_ITEM_ID)) return;
    const { player } = event;
    if (player.getSkillManager().getCurrentLevel(Skill.CRAFTING) < 31) {
      player.sendMessage("You need level 31 Crafting to carve a Dramen staff.");
      event.handled = true;
      return;
    }
    // RSProx 105426/106212: same-tick swap, no animation, no XP.
    const inventory = player.getInventory();
    const branchSlot = event.usedItemId === DRAMEN_BRANCH_ITEM_ID ? event.usedItemSlot : event.usedWithItemSlot;
    if (inventory.get(branchSlot)?.getId() !== DRAMEN_BRANCH_ITEM_ID) return;
    inventory.deleteAtSlot(branchSlot, 1);
    inventory.adds(DRAMEN_STAFF_ITEM_ID, 1);
    if (quest.getStage(player) === STAGE_TREE_CHOPPED) quest.setStage(player, STAGE_STAFF_MADE);
    player.sendMessage("You carve the branch into a staff.");
    event.handled = true;
  }

  function eliteLumbridgeDiary(player) {
    const request = { player, diary: "lumbridge", tier: "elite", complete: false };
    pluginApi.emitCustomEvent("diary:is-complete", request);
    return request.complete === true;
  }

  function releaseEntryHold(player, state) {
    if (state.needsStep && !state.previousClipping) player.removeFlag?.(IGNORE_CLIPPING_FLAG);
    const queue = player.getMovementQueue();
    if (state.needsStep) queue.clearHeldStep?.();
    if (!state.wasBlocked && (state.hold === undefined || queue.getBlockMovementGeneration?.() === state.hold)) {
      queue.setBlockMovement(false).reset();
    }
  }

  /**
   * Live completes the quest once the client has loaded Zanaris, one tick after the landing at the soonest (rsprox.com
   * f4478f73c7bc4581a3e045833ec148e6 t1340-1341, dfada83c21a54d1d860128f41d0471ce t16274-16275). Our client does not
   * report its load, so ours is always that one tick. A player who logs out in it keeps the staff and the last stage.
   */
  function completeAfterLanding(player) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        this.stop();
        if (player.isRegistered?.() !== false) quest.complete(player);
      }
    })());
  }

  /**
   * The Zanaris shed entry shared by the staff, elite diary and clue choices: the message on
   * the click tick, a forced step onto the shed tile on the next (rsprox 3173 ticks 6684-6685),
   * then the recorded vanish/teleport on the tick after the step (6686 -> arrival 6689).
   */
  function beginZanarisEntry(player, { completesQuest = false, requiresStaff = false } = {}) {
    if (pendingEntries.has(player) || player.isTeleportingReturn?.()) return;
    const at = player.getLocation();
    if (at.getZ() !== SHED_ENTRY_TILE.getZ()
      || Math.max(Math.abs(at.getX() - SHED_ENTRY_TILE.getX()), Math.abs(at.getY() - SHED_ENTRY_TILE.getY())) > 1) return;
    const privateArea = player.getPrivateArea?.() ?? null;
    const teleportSerial = player.getTeleportSerial?.();
    player.sendMessage("The world starts to shimmer...");

    // Normal routing brought the player to the door's side. Force the step onto the doorway
    // tile first instead of snapping them there; no click or walk can leave during the hold.
    const queue = player.getMovementQueue();
    queue.reset();
    const wasBlocked = queue.isMovementBlocked?.() === true;
    queue.setBlockMovement(true);
    const hold = queue.getBlockMovementGeneration?.();
    const needsStep = !at.equals(SHED_ENTRY_TILE);
    const previousClipping = player.hasFlag?.(IGNORE_CLIPPING_FLAG) === true;
    if (needsStep) {
      player.setFlag?.(IGNORE_CLIPPING_FLAG, true);
      const dx = SHED_ENTRY_TILE.getX() - at.getX();
      const dy = SHED_ENTRY_TILE.getY() - at.getY();
      if (typeof queue.stepWhileHeld === "function") queue.stepWhileHeld(dx, dy);
      else queue.addSteps(SHED_ENTRY_TILE.clone());
    }
    const state = { wasBlocked, hold, needsStep, previousClipping };
    let waitedForStep = false;
    const entry = new (class extends Task {
      constructor() { super(1, player, false); }
      stop() {
        super.stop();
        if (pendingEntries.get(player) === this) {
          pendingEntries.delete(player);
          releaseEntryHold(player, state);
        }
      }
      execute() {
        const valid = player.isRegistered?.() !== false && (player.getHitpoints?.() ?? 1) > 0
          && (player.getPrivateArea?.() ?? null) === privateArea
          && (teleportSerial === undefined || player.getTeleportSerial?.() === teleportSerial)
          && (!requiresStaff || wieldsZanarisStaff(player));
        if (!valid) {
          this.stop();
          return;
        }
        // From an walked-approach click the interaction runs after this tick's movement, so the
        // forced step is taken on the next turn and the vanish starts on the turn after it.
        // From an in-reach click the step shares the click turn and the vanish starts next turn.
        if (!player.getLocation().equals(SHED_ENTRY_TILE)) {
          if (waitedForStep) {
            this.stop();
            return;
          }
          waitedForStep = true;
          return;
        }
        if (needsStep && !previousClipping) player.removeFlag?.(IGNORE_CLIPPING_FLAG);
        // TeleportHandler owns the movement hold from here until landing.
        pendingEntries.delete(player);
        this.stop();
        TeleportHandler.teleport(player, new Location(ZANARIS_TILE.x, ZANARIS_TILE.y, ZANARIS_TILE.z), SHED_TELEPORT, false, () => {
          reapTrackedNpcs(player);
          if (completesQuest && !quest.isComplete(player)) completeAfterLanding(player);
        });
      }
    })();
    pendingEntries.set(player, entry);
    TaskManager.submit(entry);
  }

  function openCluePrompt(player, options) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new OptionDialogue(0, {
        executeOption(choice) {
          player.getPacketSender().sendInterfaceRemoval();
          if (Number(choice) === 1) beginZanarisEntry(player, options);
          else if (Number(choice) === 2) player.moveTo(SHED_INNER_TILE.clone());
        },
      }, ...ZANARIS_FORCE_OPTIONS).setTitle(ZANARIS_FORCE_TITLE),
    ));
  }

  /** Doors.plugin owns the Door/Open hook; answer its door:toggle request before its pass-through gate. */
  function handleZanarisDoor(event) {
    if (!event || event.handled || !event.player) return;
    const objectId = event.objectId ?? event.object?.getId?.();
    if (objectId !== ZANARIS_DOOR_LOC_ID) return;
    const location = event.location ?? event.object?.getLocation?.();
    if (location) {
      const x = location.x ?? location.getX?.();
      const y = location.y ?? location.getY?.();
      const z = location.z ?? location.getZ?.();
      if (x !== SHED_ENTRY_TILE.getX() || y !== SHED_ENTRY_TILE.getY() || z !== SHED_ENTRY_TILE.getZ()) return;
    }
    const { player } = event;
    // From inside the shed Open always lets the player out as an ordinary pass-through door.
    if (player.getLocation().getX() >= SHED_ENTRY_TILE.getX()) return;
    const staffWielded = wieldsZanarisStaff(player);
    const stage = quest.getStage(player);
    const diary = eliteLumbridgeDiary(player);
    const staffAccess = staffWielded && stage >= STAGE_STAFF_MADE;
    const access = diary || staffAccess;
    if (access && hasItem(player, SHACK_CLUE_SCROLL_ITEM_ID)) {
      event.handled = true;
      if (pendingEntries.has(player) || player.isTeleportingReturn?.()) return;
      openCluePrompt(player, { completesQuest: stage >= STAGE_STAFF_MADE, requiresStaff: staffAccess && !diary });
      return;
    }
    if (staffWielded && stage < STAGE_STAFF_MADE && !diary) {
      player.sendMessage("The staff does not yet respond to this doorway.");
      event.handled = true;
      return;
    }
    // Without the staff or the diary this is an ordinary pass-through door (Doors.plugin).
    if (!access) return;
    event.handled = true;
    beginZanarisEntry(player, {
      completesQuest: stage >= STAGE_STAFF_MADE,
      requiresStaff: staffAccess && !diary,
    });
  }

  /**
   * Doors.plugin marks its pass-through gate for operate-before-movement. For the staff/diary/clue
   * claims the in-reach click must share its turn with the forced step (rsprox 3173 t6703), while a
   * walked approach stays post-movement so the line is t6684 and the step t6685.
   */
  function routeZanarisDoor(event) {
    if (!event || event.objectId !== ZANARIS_DOOR_LOC_ID || !event.player) return;
    const location = event.object?.getLocation?.();
    if (!location || location.getX() !== SHED_ENTRY_TILE.getX() || location.getY() !== SHED_ENTRY_TILE.getY()
      || location.getZ() !== SHED_ENTRY_TILE.getZ()) return;
    const { player } = event;
    const source = event.sourceLocation ?? player.getLocation();
    const x = source.x ?? source.getX?.();
    const y = source.y ?? source.getY?.();
    const z = source.z ?? source.getZ?.();
    // Inside the shed the gate keeps its own routing so Open walks the player out.
    if (x >= SHED_ENTRY_TILE.getX()) return;
    const staffWielded = wieldsZanarisStaff(player);
    const diary = eliteLumbridgeDiary(player);
    if (!staffWielded && !diary) return;
    event.operateBeforeMovement = z === SHED_ENTRY_TILE.getZ()
      && Math.max(Math.abs(x - SHED_ENTRY_TILE.getX()), Math.abs(y - SHED_ENTRY_TILE.getY())) <= 1;
  }

  function registerZanarisDoorRoutes() {
    pluginApi.onObjectRoute(routeZanarisDoor);
  }

  /** Shamus directions and the Cave monk's one-way descent. */
  function handleDialogueAction(event) {
    if (event.handled) return;
    const { player } = event;
    const stepId = event.stepId ?? event.step?.id;
    if (!player || !stepId) return;
    if (SHAMUS_DISAPPEAR_STEP_IDS.has(stepId) && event.npcId === SHAMUS_NPC_ID) {
      if ((stepId === "qdoJ9W" || stepId === "OyPO7t") && quest.getStage(player) === STAGE_STARTED) {
        quest.setStage(player, STAGE_SPOKEN_SHAMUS);
      }
      // A mesbox (interface 229) that comes with the stage; continuing it takes Shamus away (rsprox.com
      // 577cff7c3c554709a8a85bb1017992dc: box t2085, continued and gone t2088). Closed any other way it leaves him for
      // the rest of his 100 ticks, to be talked to again (f4478f73c7bc4581a3e045833ec148e6: box t175, talk t182).
      event.box = { statement: true };
      event.after = () => clearTrackedNpc(player, "shamus");
      event.handled = true;
      return;
    }
    if (stepId === CAVE_DESCENT_ACTION_ID) {
      if (event.npcId !== CAVE_MONK_NPC_ID) return;
      player.sendMessage("You climb down the ladder.");
      const skills = player.getSkillManager();
      skills.setCurrentLevel(Skill.PRAYER, Math.ceil(skills.getCurrentLevel(Skill.PRAYER) * DESCENT_PRAYER_PERCENT / 100), true);
      player.moveTo(new Location(ENTRANA_DUNGEON_LANDING.x, ENTRANA_DUNGEON_LANDING.y, ENTRANA_DUNGEON_LANDING.z));
      event.handled = true;
    }
  }

  /** Ladder 2408 has no pair in the cache; play the Cave monk's descent warning. */
  function claimEntranaLadder(request) {
    if (request.handled || request.objectId !== ENTRANA_LADDER_OBJECT_ID) return;
    const at = request.object?.getLocation?.();
    if (!at || at.getX() !== ENTRANA_LADDER_TILE.x || at.getY() !== ENTRANA_LADDER_TILE.y
      || at.getZ() !== ENTRANA_LADDER_TILE.z) return;
    request.handled = true;
    startTranscript(pluginApi, request.player, CAVE_MONK_NPC_ID, "Cave monk", "when-trying-to-go-down-the-ladder");
  }

  function cancelPendingEntry({ player }) {
    if (player) pendingEntries.get(player)?.stop();
  }

  function handleLogout({ player }) {
    if (player) { pendingEntries.get(player)?.stop(); reapTrackedNpcs(player); }
  }

  pluginApi = api;
  const COMPLETION_JINGLE = 153; // quest complete 2
  // The 3 November 2026 update's quest XP (Wiki: Update:Quest Month Kick Off, TFA Tweaks & More),
  // paid on completion; held back for a completion not played through (experience: false).
  const COMPLETION_XP = [[api.core.Skill.WOODCUTTING, 1500, "Woodcutting"], [api.core.Skill.CRAFTING, 1500, "Crafting"]];
  function grantCompletionXp(player, _quest, options = {}) {
    if (options.experience === false) return;
    for (const [skill, amount] of COMPLETION_XP) player.getSkillManager().addExperiences(skill, amount);
  }

  quest = registerQuest(api, {
    combatNpcIds: () => [TREE_SPIRIT_NPC_ID],
    key: "lost_city",
    name: "Lost City",
    varpId: VARP_LOST_CITY,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 3,
    xpRewards: COMPLETION_XP.map(([skill, amount, label]) => ({ skillId: skill.getIndex(), amount, label })),
    scrollItemId: DRAMEN_STAFF_ITEM_ID,
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 9955,
    // The scroll as sent on rsprox.com 577cff7c3c554709a8a85bb1017992dc t2688 (revision 243).
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    rewardOrder: ["other", "xp"],
    otherRewards: ["Access to Zanaris"],
    buildJournal,
    journalAsSent: true, // JOURNAL has live's own colour tags
    onReward: grantCompletionXp,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", startAfterLine);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("ladders:climb", claimEntranaLadder);
  api.onCustomEvent("woodcutting:success", handleWoodcuttingSuccess);
  api.onNpcDeath(handleTreeSpiritDeath);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(cancelPendingEntry);
  api.onServerStartup(registerZanarisDoorRoutes);
  api.onObjectInteraction(handleTreeChop);
  api.onObjectInteraction(handleDramenTreeChop);
  api.onCustomEvent("door:toggle", handleZanarisDoor);
  api.onItemOnItem(handleStaffCraft);
  api.onCustomEvent("npc-dialogue:line", animateLine);
};
