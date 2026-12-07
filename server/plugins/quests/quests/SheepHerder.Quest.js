/**
 * Sheep Herder (members).
 *
 * The words come from the "Sheep Herder", "Councillor Halgrive", "Doctor Orbon"
 * and "Farmer Brumty" transcript pages; all four speakers are indexed. This plugin
 * selects the variant by stage, answers the prose conditions, runs the start hook,
 * grants the poisoned sheep feed, sells the protective suit through the buy-branch
 * choice, and drives the herding loop: prod each coloured sheep into the pen, feed
 * it, then burn its bones in the incinerator.
 *
 * The reward is 3,100 coins and 1,000 Hunter experience (the wiki's 3 November 2026
 * changelog added the experience).
 *
 * Stages (varp 60): 1 needs protective clothing, 2 disposing the sheep, 3 complete.
 * The per-sheep progress (0 loose / 1 penned / 2 bones / 6 burnt) is kept in the
 * persisted "quest.sheep_herder.disposal" attribute (varp 61 is bit-packed in the
 * reference). The coloured sheep are spawned owner-only when the player enters the
 * farm zone.
 *
 * Gaps (no dump/index support): the enclosure gate/door objects are handled by id
 * (166/167); the mourner-outfit and Song of the Elves dialogue branches
 * are not selected.
 */
module.exports = function registerSheepHerderQuest(api) {
  const {
    Skill,
    Animation,
    Equipment,
    Item,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    Task,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");

  const HALGRIVE_NPC_IDS = new Set([
    NpcIdentifiers.COUNCILLOR_HALGRIVE,
    NpcIdentifiers.COUNCILLOR_HALGRIVE_2,
    NpcIdentifiers.COUNCILLOR_HALGRIVE_3,
    NpcIdentifiers.COUNCILLOR_HALGRIVE_4,
  ]);
  const ORBON_NPC_ID = NpcIdentifiers.DOCTOR_ORBON;
  const BRUMTY_NPC_ID = NpcIdentifiers.FARMER_BRUMTY;

  const VARP_SHEEP_HERDER = 60;
  const STAGE_STARTED = 1;
  const STAGE_DISPOSING = 2;
  const STAGE_COMPLETE = 3;

  const FEED_ITEM_ID = ItemIdentifiers.SHEEP_FEED;
  const PROD_ITEM_ID = ItemIdentifiers.CATTLEPROD;
  const JACKET_ITEM_ID = ItemIdentifiers.PLAGUE_JACKET;
  const TROUSERS_ITEM_ID = ItemIdentifiers.PLAGUE_TROUSERS;
  const COINS_ITEM_ID = ItemIdentifiers.COINS;
  const COST = 100;
  // The wiki's 3 November 2026 changelog added 1,000 Hunter experience to the reward.
  const HUNTER_XP = 1000;

  const INCINERATOR_LOC_ID = ObjectIdentifiers.INCINERATOR; // 165
  const GATE_LOC_IDS = new Set([ObjectIdentifiers.GATE_14, ObjectIdentifiers.GATE_15]); // 166,167
  // Cache sequences: the sheep's collapse (5336) and the player's furnace gesture (899).
  const SHEEP_DEATH_ANIM = 5336;
  const HUMAN_FURNACE_ANIM = 899;
  // The bones are a quest item; the default 300-tick ground-item life can strand progress.
  const SHEEP_BONES_DESPAWN_TICKS = 1_000_000;
  /** The four pen tiles, just east of the west gate at 2594,3361/3362. */
  const PEN_BOUNDS = { minX: 2595, maxX: 2598, minY: 3358, maxY: 3364 };
  /** The west gate's tiles: a sheep prodded east through one goes into the pen. */
  const GATE_TILES = new Set(["2594,3361", "2594,3362"]);

  const START_HOOK = "quest:sheep-herder:start";
  // Councillor Halgrive and the Sheep Herder page both carry the start hand-out.
  const START_FEED_STEP_IDS = new Set(["4mmYvE", "7B3NJr"]);
  const LOST_FEED_STEP_ID = "RZpIEQ";
  const COMPLETE_ACTION_ID = "CTPMIp";
  const DOCTOR_BUY_STEP_ID = "GU1VZY";

  const DISPOSAL_ATTRIBUTE = "quest.sheep_herder.disposal";

  const SHEEP = [
    {
      npcId: NpcIdentifiers.RED_SHEEP,
      name: "Red Sheep",
      bones: ItemIdentifiers.SHEEP_BONES_1_, // red bones (280)
      start: { x: 2605, y: 3343, z: 0 },
      pen: { x: 2596, y: 3362, z: 0 },
    },
    {
      npcId: NpcIdentifiers.GREEN_SHEEP,
      name: "Green Sheep",
      bones: ItemIdentifiers.SHEEP_BONES_2_, // green bones (281)
      start: { x: 2616, y: 3348, z: 0 },
      pen: { x: 2597, y: 3363, z: 0 },
    },
    {
      npcId: NpcIdentifiers.BLUE_SHEEP,
      name: "Blue Sheep",
      bones: ItemIdentifiers.SHEEP_BONES_3_, // blue bones (282)
      start: { x: 2612, y: 3371, z: 0 },
      pen: { x: 2597, y: 3360, z: 0 },
    },
    {
      npcId: NpcIdentifiers.YELLOW_SHEEP,
      name: "Yellow Sheep",
      bones: ItemIdentifiers.SHEEP_BONES_4_, // yellow bones (283)
      start: { x: 2583, y: 3374, z: 0 },
      pen: { x: 2596, y: 3359, z: 0 },
    },
  ];
  /**
   * The sheep standing in the world: the cache's multi-NPCs (PLAGUESHEEP_1-4), showing as the Prod forms above
   * until Mourning's End Part I's varbits 800-803 re-dye them. Shared by every player, so they stay put.
   */
  const WORLD_SHEEP_IDS = new Set([6179, 6180, 6181, 6182]);
  const SHEEP_BY_NPC = new Map(SHEEP.map((sheep) => [sheep.npcId, sheep]));
  const BONES_BY_ITEM = new Map(SHEEP.map((sheep) => [sheep.bones, sheep]));

  const FARM_ZONE = {
    minX: 2576,
    maxX: 2624,
    minY: 3336,
    maxY: 3380,
    levels: [0],
  };

  let quest;
  const sheepByPlayer = new Map();
  // Prompt prods own movement; idle sheep resume their unchanged world home/radius.
  // Ten ticks tolerates following the sheep between clicks, but is not a retail timeout claim.
  const PROD_IDLE_TICKS = 10;
  const activeProds = new Map();

  function releaseProd(npc) {
    activeProds.get(npc)?.task.stop();
  }

  function holdProd(player, npc) {
    const active = activeProds.get(npc);
    if (active) {
      active.player = player;
      active.remaining = PROD_IDLE_TICKS;
      return;
    }
    const task = new Task(1, npc);
    const state = { player, remaining: PROD_IDLE_TICKS, scripted: npc.isScriptedMovement(), task };
    const stop = task.stop.bind(task);
    task.stop = () => {
      stop();
      if (activeProds.get(npc) !== state) return;
      activeProds.delete(npc);
      npc.setScriptedMovement(state.scripted);
      if (!state.scripted && npc.isRegistered() && !isWorldSheep(npc)) {
        // Radius-zero private sheep otherwise remain HOME after scripted prods.
        // Drop any pending quest step before handing return movement back to AI.
        npc.getMovementQueue().reset();
        npc.getMovementCoordinator().updateCoordinator();
      }
    };
    task.execute = () => {
      if (!npc.isRegistered() || !state.player.isRegistered()
          || quest.getStage(state.player) !== STAGE_DISPOSING || --state.remaining <= 0) task.stop();
    };
    activeProds.set(npc, state);
    npc.setScriptedMovement(true);
    TaskManager.submit(task);
  }

  function releasePlayerProds(player) {
    for (const [npc, state] of activeProds) if (state.player === player) releaseProd(npc);
  }

  function handleShutdown() {
    for (const npc of activeProds.keys()) releaseProd(npc);
  }

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function"
      ? inventory.getFreeSlots()
      : inventory.isFull()
        ? 0
        : 28;
  }

  function progress(player, index) {
    const value = Number(player.getAttribute(DISPOSAL_ATTRIBUTE)) || 0;
    return (value >>> (index * 3)) & 0x7;
  }

  function setProgress(player, index, value) {
    const shift = index * 3;
    const current = Number(player.getAttribute(DISPOSAL_ATTRIBUTE)) || 0;
    const next = (current & ~(0x7 << shift)) | ((value & 0x7) << shift);
    player.setAttribute(DISPOSAL_ATTRIBUTE, next);
  }

  function allSheepDisposed(player) {
    return SHEEP.every((_, index) => progress(player, index) === 6);
  }

  function hasSuit(player) {
    return held(player, JACKET_ITEM_ID) && held(player, TROUSERS_ITEM_ID);
  }

  function wearingSuit(player) {
    const equipment = player.getEquipment();
    return (
      equipment.get(Equipment.BODY_SLOT)?.getId?.() === JACKET_ITEM_ID &&
      equipment.get(Equipment.LEG_SLOT)?.getId?.() === TROUSERS_ITEM_ID
    );
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage <= 0) {
      return [
        "I can start this quest by speaking to <col=800000>Councillor Halgrive</col>",
        "outside the church near the East Ardougne zoo.",
      ];
    }
    const lines = [
      "<str>Councillor Halgrive asked me to dispose of four diseased sheep.</str>",
      "<str>He gave me poisoned sheep feed.</str>",
      "",
    ];
    if (stage === STAGE_STARTED) {
      lines.push("I need to buy protective clothing from <col=800000>Doctor Orbon</col> for 100 coins.");
      return lines;
    }
    lines.push("I must equip the plague suit and cattleprod, herd each sheep into the pen, poison it, and burn its bones.");
    SHEEP.forEach((sheep, index) => {
      const value = progress(player, index);
      lines.push(
        value === 6
          ? `<str>${sheep.name}'s remains have been incinerated.</str>`
          : value === 2
            ? `${sheep.name}'s bones must be burned in the <col=800000>incinerator</col>.`
            : value === 1
              ? `${sheep.name} is in the pen and must be given <col=800000>sheep feed</col>.`
              : `${sheep.name} must be herded into the enclosure.`
      );
    });
    if (stage >= STAGE_COMPLETE) {
      lines.push("", "<str>I disposed of all four sheep and claimed Halgrive's reward.</str>", "", "<col=ff0000>QUEST COMPLETE!</col>");
    }
    return lines;
  }

  function grantReward(player) {
    // The generic 1-coin reward item completes the 3,100 total. forceAdd drops the
    // coins at the reward tile when a full bag has no coin stack, like other quests.
    player.getInventory().forceAdd(player, new api.core.Item(COINS_ITEM_ID, 3099));
    player.getSkillManager().addExperiences(Skill.HUNTER, HUNTER_XP);
  }

  /** Asks the neighbouring quest whether it owns this shared NPC's conversation now. */
  function songOfTheElvesStarted(player) {
    const request = { player, key: "song_of_the_elves" };
    api.emitCustomEvent("quest:is-started", request);
    return request.started === true;
  }

  function songOfTheElvesComplete(player) {
    const request = { player, key: "song_of_the_elves" };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (HALGRIVE_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) {
        // Song of the Elves has its own Halgrive conversation; let it answer first.
        if (songOfTheElvesStarted(player)) return null;
        return "standard-dialogue-after-sheep-herder";
      }
      if (stage >= STAGE_DISPOSING) {
        if (allSheepDisposed(player)) {
          return "finishing-up-talking-to-councillor-halgrive-after-burning-all-bones";
        }
        // The again branch is the only transcript that restocks lost sheep feed.
        if (!held(player, FEED_ITEM_ID)) {
          return "starting-out-talking-to-councillor-halgrive-talking-to-councillor-halgrive-again";
        }
        return "starting-out-talking-to-councillor-halgrive-after-getting-the-gear";
      }
      if (stage >= STAGE_STARTED) {
        return "starting-out-talking-to-councillor-halgrive-talking-to-councillor-halgrive-again";
      }
      return "starting-out-talking-to-councillor-halgrive";
    }
    if (npcId === ORBON_NPC_ID) {
      if (stage >= STAGE_COMPLETE) {
        if (songOfTheElvesComplete(player)) return "standard-dialogue-after-song-of-the-elves";
        if (songOfTheElvesStarted(player)) return null;
        return "standard-dialogue-before-song-of-the-elves";
      }
      if (stage >= STAGE_DISPOSING) return "starting-out-talking-to-doctor-orbon-talking-to-doctor-orbon-again";
      if (stage >= STAGE_STARTED) return "starting-out-talking-to-doctor-orbon";
      return "standard-dialogue-before-song-of-the-elves";
    }
    if (npcId === BRUMTY_NPC_ID) {
      if (stage >= STAGE_COMPLETE) return "after-the-completion-of-sheep-herder";
      if (stage >= STAGE_STARTED) return "herding-the-sheep-talking-to-farmer-brumty";
      return "starting-out-talking-to-farmer-brunty";
    }
    return null;
  }

  function answerCondition({ player, text }) {
    const value = String(text).toLowerCase();
    const coins = player.getInventory().getAmount(COINS_ITEM_ID);
    if (value.includes("lost the sheep feed")) return !held(player, FEED_ITEM_ID);
    if (value.includes("still has the sheep feed")) return held(player, FEED_ITEM_ID);
    if (value.includes("not 2 free inventory spaces")) return coins >= COST && freeSlots(player) < 2;
    if (value.includes("2 free inventory spaces")) return coins >= COST && freeSlots(player) >= 2;
    if (
      value.includes("doesn't have 100 coins") ||
      value.includes("does not have the 100 coins") ||
      value.includes("does not have 100 coins")
    ) {
      return coins < COST;
    }
    if (value.includes("has 100 coins")) return coins >= COST;
    if (value.includes("does not have the gear")) return !hasSuit(player);
    if (value.includes("has the gear in their inventory")) return hasSuit(player);
    return null;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!HALGRIVE_NPC_IDS.has(npcId) || hook !== START_HOOK) return;
    if (quest.getStage(player) < STAGE_STARTED) quest.setStage(player, STAGE_STARTED);
  }

  /** Buying the plague suit happens when the "100 coins + 2 slots" branch runs. */
  function handleDoctorPurchase(event) {
    if (event.npcId !== ORBON_NPC_ID || event.stepId !== DOCTOR_BUY_STEP_ID) return;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || quest.isComplete(player)) return;
    if (hasSuit(player)) {
      if (stage === STAGE_STARTED) quest.setStage(player, STAGE_DISPOSING);
      return;
    }
    const missing = [JACKET_ITEM_ID, TROUSERS_ITEM_ID].filter((itemId) => !held(player, itemId));
    if (player.getInventory().getAmount(COINS_ITEM_ID) < COST || freeSlots(player) < missing.length) return;
    player.getInventory().deleteNumber(COINS_ITEM_ID, COST);
    for (const itemId of missing) player.getInventory().adds(itemId, 1);
    if (stage === STAGE_STARTED) quest.setStage(player, STAGE_DISPOSING);
  }

  /** The start branch's poisoned-feed message and the lost-feed top-up. */
  function handleAction(event) {
    if (event.stepId === COMPLETE_ACTION_ID) {
      if (!event.player || quest.isComplete(event.player)) return;
      if (!allSheepDisposed(event.player)) return;
      const feed = event.player.getInventory().getAmount(FEED_ITEM_ID);
      if (feed > 0) event.player.getInventory().deleteNumber(FEED_ITEM_ID, feed);
      clearSheep(event.player);
      quest.complete(event.player);
      event.handled = true;
      event.end = true;
      return;
    }
    if (START_FEED_STEP_IDS.has(event.stepId) || event.stepId === LOST_FEED_STEP_ID) {
      if (!HALGRIVE_NPC_IDS.has(event.npcId)) return;
      if (!held(event.player, FEED_ITEM_ID)) event.player.getInventory().adds(FEED_ITEM_ID, 1);
    }
  }

  function trackedFor(player, index) {
    return sheepByPlayer.get(player)?.get(index);
  }

  function setTracked(player, index, npc) {
    const tracked = sheepByPlayer.get(player) ?? new Map();
    if (npc) tracked.set(index, npc);
    else tracked.delete(index);
    if (tracked.size === 0) sheepByPlayer.delete(player);
    else sheepByPlayer.set(player, tracked);
  }

  function spawnSheep(player, index, inPen) {
    const sheep = SHEEP[index];
    const existing = trackedFor(player, index);
    if (existing) api.removeNpc(existing);
    const tile = inPen ? sheep.pen : sheep.start;
    // The quest's owner-only sheep stand still until prodded. Wandering let a loose
    // colour drift into the pen (or its neighbour's patch) before the player arrived.
    const npc = api.spawnNpc({
      id: sheep.npcId,
      x: tile.x,
      y: tile.y,
      z: tile.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) setTracked(player, index, npc);
  }

  /**
   * The player still has this colour's bones: carried, banked (bank tabs only: the search tab repeats
   * them, placeholders hold 0) or on the floor as theirs anywhere (where the sheep fell, or dropped).
   */
  function ownsBones(player, bones) {
    if (held(player, bones)) return true;
    if (player.getBanks().some((bank, tab) =>
      tab !== api.core.Bank.BANK_SEARCH_TAB_INDEX && Number(bank?.getAmount(bones) ?? 0) > 0)) return true;
    return api.getItemOnGroundManager().ownedBy(player.getUsername())
      .some((item) => item.getItem().getId() === bones);
  }

  /** Re-drop a disposed sheep's bones only if they were lost (a server restart, the old 300-tick life). */
  function ensureBones(player, index) {
    const bones = SHEEP[index].bones;
    if (ownsBones(player, bones)) return;
    const manager = api.getItemOnGroundManager();
    const tile = new api.core.Location(SHEEP[index].pen.x, SHEEP[index].pen.y, SHEEP[index].pen.z);
    manager.registerLocation(player, new Item(bones, 1), tile, player.getPrivateArea(), {
      goesGlobal: false,
      despawnDelay: SHEEP_BONES_DESPAWN_TICKS,
    });
  }

  function ensureSheep(player) {
    if (quest.getStage(player) !== STAGE_DISPOSING) return;
    SHEEP.forEach((_, index) => {
      const value = progress(player, index);
      if (value === 2 || value === 6) {
        const existing = trackedFor(player, index);
        if (existing) {
          api.removeNpc(existing);
          setTracked(player, index, null);
        }
        if (value === 2) ensureBones(player, index);
        return;
      }
      if (!trackedFor(player, index)) spawnSheep(player, index, value === 1);
    });
  }

  function clearSheep(player) {
    releasePlayerProds(player);
    const tracked = sheepByPlayer.get(player);
    if (tracked) for (const npc of tracked.values()) api.removeNpc(npc);
    sheepByPlayer.delete(player);
  }

  function isPlayersSheep(player, index, npc) {
    const tracked = trackedFor(player, index);
    return Boolean(tracked && npc && tracked.getId?.() === npc.getId?.());
  }

  const isWorldSheep = (npc) => WORLD_SHEEP_IDS.has(npc?.getId?.());

  const inPen = (location) =>
    location.getX() >= PEN_BOUNDS.minX && location.getX() <= PEN_BOUNDS.maxX
      && location.getY() >= PEN_BOUNDS.minY && location.getY() <= PEN_BOUNDS.maxY;

  /** One collision-checked tile for a prod: the way the player faces, else a nearby open tile. */
  function prodStep(player, npc, sheep) {
    const at = npc.getLocation();
    const facing = player.getFacingDirection?.();
    let faceX = facing?.getX?.() ?? 0;
    let faceY = facing?.getY?.() ?? 0;
    // A scripted or stale heading still herds towards the pen.
    if (!faceX && !faceY) {
      faceX = Math.sign(sheep.pen.x - at.getX());
      faceY = Math.sign(sheep.pen.y - at.getY());
    }
    if (!faceX && !faceY) return null;

    const stepTo = (dx, dy) => {
      const target = new api.core.Location(at.getX() + dx, at.getY() + dy, at.getZ());
      // FARM_ZONE triggers private spawns; the world's blue/yellow sheep start
      // outside it. Their prods still use the ordinary movement collision check.
      // The west gate is the pen's only opening: only a step through a gate tile
      // enters the pen. A sheep beside the fence cannot be penned through it.
      const fromGate = GATE_TILES.has(`${at.getX()},${at.getY()}`);
      const toGate = GATE_TILES.has(`${target.getX()},${target.getY()}`);
      const entering = dx > 0 && (fromGate || toGate);
      if (!entering && npc.getMovementQueue?.()?.canWalk?.(dx, dy) === false) return null;
      return { dx, dy, target, entering };
    };

    const primary = stepTo(faceX, faceY);
    if (primary) return primary;

    // Since the 10 September 2025 update, a prod against a corner or wall nudges the
    // sheep to a nearby open tile instead of leaving it immobile (Wiki).
    const gateDistance = (location) => Math.min(
      Math.abs(location.getX() - 2594) + Math.abs(location.getY() - 3361),
      Math.abs(location.getX() - 2594) + Math.abs(location.getY() - 3362));
    const candidates = [];
    for (const [dx, dy] of [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]]) {
      if (dx === faceX && dy === faceY) continue;
      const step = stepTo(dx, dy);
      if (step) candidates.push(step);
    }
    candidates.sort((a, b) => gateDistance(a.target) - gateDistance(b.target));
    return candidates[0] ?? null;
  }

  function penSheep(player, index, npc) {
    releaseProd(npc);
    setProgress(player, index, 1);
    if (isWorldSheep(npc)) {
      // The shared sheep is other players' to herd too: send it back to its start,
      // so one player's penning neither blocks the gate nor pens it for everyone.
      npc.getMovementQueue?.()?.reset?.();
      npc.moveTo?.(new api.core.Location(SHEEP[index].start.x, SHEEP[index].start.y, SHEEP[index].start.z));
    } else {
      api.removeNpc(npc);
      setTracked(player, index, null);
    }
    spawnSheep(player, index, true);
    player.sendMessage("The sheep obligingly jumps over the gate and into the enclosure!");
  }

  /** Poison a penned sheep: play its collapse, then leave the bones where it fell. */
  function killSheep(player, index, npc) {
    setProgress(player, index, 2);
    setTracked(player, index, null);
    npc.getMovementQueue?.()?.setBlockMovement?.(true);
    npc.getMovementQueue?.()?.reset?.();
    npc.performAnimation?.(new Animation(SHEEP_DEATH_ANIM));
    player.sendMessage("The sheep eats the poisoned feed and collapses.");
    // The bones stay where the sheep fell, owner-only like the quest's own sheep.
    // Keep them far longer than the default ground-item life so the colour stays burnable.
    api.getItemOnGroundManager().registerLocation(
      player,
      new Item(SHEEP[index].bones, 1),
      npc.getLocation().clone(),
      player.getPrivateArea(),
      { goesGlobal: false, despawnDelay: SHEEP_BONES_DESPAWN_TICKS }
    );
    const ticks = Math.max(1, npc.getCurrentDefinition?.()?.getDeathTicks?.() ?? 2);
    const task = new Task(ticks, npc);
    task.execute = () => {
      task.stop();
      if (npc.isRegistered?.() !== false) api.removeNpc(npc);
    };
    TaskManager.submit(task);
  }

  /** Prod a sheep with the cattleprod while wearing the suit. */
  function handleNpcInteraction(event) {
    const index = SHEEP.findIndex((sheep) => sheep.npcId === event.npcId);
    if (index === -1) return;
    const action = (event.definition?.getActions?.() ?? [])[event.clickType - 1];
    if (String(action).toLowerCase() !== "prod") return;
    const { player } = event;
    if (!isPlayersSheep(player, index, event.npc) && !isWorldSheep(event.npc)) return;
    event.handled = true;
    if (quest.getStage(player) !== STAGE_DISPOSING) {
      player.sendMessage("You have no reason to interfere with this sheep.");
      return;
    }
    if (!wearingSuit(player)) {
      player.sendMessage("You need to wear the full protective plague suit.");
      return;
    }
    if (player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() !== PROD_ITEM_ID) {
      player.sendMessage("You need to equip the cattleprod first.");
      return;
    }
    if (progress(player, index) !== 0) {
      player.sendMessage("This sheep is already in the enclosure.");
      return;
    }
    // A sheep that is already inside the pen (a player or another sheep pushed it
    // through) is penned by the next prod, as reaching the gate is what counts.
    if (inPen(event.npc.getLocation())) {
      penSheep(player, index, event.npc);
      return;
    }
    const step = prodStep(player, event.npc, SHEEP[index]);
    if (!step) {
      player.sendMessage("The sheep has nowhere to go.");
      return;
    }
    if (step.entering) {
      penSheep(player, index, event.npc);
      return;
    }
    event.npc.getMovementQueue?.()?.reset?.();
    holdProd(player, event.npc);
    event.npc.getMovementQueue?.()?.walkStep?.(step.dx, step.dy);
  }

  /** Poison the penned sheep and collect its bones. */
  function handleItemOnNpc(event) {
    if (event.itemId !== FEED_ITEM_ID) return;
    const index = SHEEP.findIndex((sheep) => sheep.npcId === (event.npcId ?? event.target?.getId?.()));
    if (index === -1) return;
    const { player } = event;
    const worldSheep = isWorldSheep(event.target);
    if (!worldSheep && !isPlayersSheep(player, index, event.target)) return;
    event.handled = true;
    if (worldSheep || progress(player, index) !== 1) {
      player.sendMessage("The sheep must be safely inside the enclosure first.");
      return;
    }
    killSheep(player, index, event.target);
  }

  /** Burn the collected bones in the incinerator. */
  function handleItemOnObject(event) {
    if (event.objectId !== INCINERATOR_LOC_ID) return;
    const sheep = BONES_BY_ITEM.get(event.itemId);
    if (!sheep) return;
    const index = SHEEP.indexOf(sheep);
    const { player } = event;
    event.handled = true;
    if (progress(player, index) !== 2) return;
    player.getInventory().deleteNumber(event.itemId, 1);
    setProgress(player, index, 6);
    player.performAnimation?.(new Animation(HUMAN_FURNACE_ANIM));
    player.sendMessage("You put the remains into the furnace.");
    player.sendMessage("The remains burn to dust.");
  }

  /**
   * The enclosure gate refuses entry without the suit. Doors.plugin owns the gate's Open and asks
   * here first (door:toggle); with the suit, or on the way out, it swings the gate as usual.
   */
  function guardPenGate(request) {
    if (request.handled || !request.player || !GATE_LOC_IDS.has(request.objectId)) return;
    const { player, location } = request;
    const entering = player.getLocation().getX() <= location.x;
    if (!entering || wearingSuit(player)) return;
    request.handled = true;
    // Transcript:Sheep Herder, "Opening the gate without protect clothing".
    startTranscript(api, player, BRUMTY_NPC_ID, "Sheep Herder", "herding-the-sheep-opening-the-gate-without-protect-clothing");
  }

  function handleZoneEnter({ player }) {
    if (player?.isPlayerBot?.() === true) return;
    ensureSheep(player);
  }

  function handleLogout({ player }) {
    if (player) clearSheep(player);
  }

  function handleLogin({ player }) {
    ensureSheep(player);
    refreshQuestList(player);
  }

  api.persistAttribute(DISPOSAL_ATTRIBUTE);

  quest = registerQuest(api, {
    key: "sheep_herder",
    name: "Sheep Herder",
    varpId: VARP_SHEEP_HERDER,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 4,
    // The completion scroll lists only what xpRewards names, so the experience paid in
    // grantReward has to be declared here too.
    xpRewards: [{ skillId: Skill.HUNTER.getIndex(), amount: HUNTER_XP, label: "Hunter" }],
    rewardItemId: COINS_ITEM_ID,
    rewardItemLabel: "3,100 Coins",
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:condition", handleDoctorPurchase);
  api.onNpcInteraction(handleNpcInteraction);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onCustomEvent("door:toggle", guardPenGate);
  api.onZoneEnter(FARM_ZONE, handleZoneEnter);
  api.onPlayerLogout(handleLogout);
  api.onPlayerLogin(handleLogin);
  api.onServerShutdown(handleShutdown);
};
