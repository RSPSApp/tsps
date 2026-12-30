/**
 * Fishing Contest (members).
 *
 * Words come from the "Fishing Contest" transcript page:
 *   Austri/Vestri (not indexed)  -> starting-out-speaking-to-vestri-or-austri-to-start-the-quest
 *                                   ...-before-winning / ...-retrieving-another-fishing-pass-from-vestri-or-austri
 *                                   returning-to-vestri-or-austri
 *   Bonzo   -> the-contest-... variants by stage
 *   Morris  -> entering-the-competition-talking-to-morris
 *   others  -> speaking-to-the-other-contestants-* / speaking-to-grandpa-jack
 *
 * Austri and Vestri are not in npc-dialogue-index.json, so their start/hand-in
 * transcripts are replayed from an interaction (as Priest in Peril does for the
 * monks). The plugin supplies the variant selector, the condition answers, the
 * initial pass handover, the win hand-in and the completion action.
 *
 * Bonzo is claimed with a name-specific hook so the Farming plugin's generic
 * "NPC advertises Pay, it must be a gardener" handler (Services.Farming.js) can
 * never swallow his Talk-to again: that used to leave the quest stuck at stage 1.
 * The rest of the contest is owned here too: the wall pipe (route override - the
 * pipe is a wall loc the generic walk-to cannot reach), the red vine worms, the
 * Hemenster contest spots (rod + red vine worms; raw sardine at the willow spot,
 * raw giant carp by the pipes once the garlic has moved the Sinister Stranger)
 * and the tunnel stairs, which only the completed quest unlocks.
 */
module.exports = function registerFishingContestQuest(api) {
  const {
    Skill, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers,
    Animation, CountdownTask, Item, Location, TaskManager,
  } = api.core;
  const { registerQuest, startTranscript, loadTranscripts, refreshQuestList, questStartMessage } = require("../QuestRuntime");

  const CHATHEADS = require("../data/fishing-contest-chatheads.json");
  const PAGE = "Fishing Contest";
  const QUEST_KEY = "fishing_contest";
  const VARP_FISHING_CONTEST = 11;
  // Varp 12: what the client knows of the contest itself. All six recordings listed in docs/quests/fishing-contest/README.md.
  const VARBIT_GARLIC_IN_PIPE = 2051; // fishingcompo_garlicpipe
  const VARBIT_PAID = 2052; // fishingcompo_paid
  const VARBIT_PASSED = 2053; // on from Morris's whitefish answer until the gate opens (rsprox.net 1694 t1479-1480)
  const VARBIT_STRANGER_MOVED = 2054; // fishingcompo_stranger: which of 4070 and 4071 the Stranger (6185) is
  const COMPLETION_SCROLL = 153;
  const finishingDialogues = new WeakMap();

  const STAGE_STARTED = 1;
  const STAGE_COMPETING = 2;
  const STAGE_GARLIC = 3;
  const STAGE_WON = 4;
  const STAGE_COMPLETE = 5;
  const FISHING_LEVEL = 10;
  const ENTRY_FEE = 5;
  const FISHING_ROD_PRICE = 5;
  /** Ticks between starting a cast and landing the contest fish. */
  const WILLOW_CAST_TICKS = 3;
  const PIPE_CAST_TICKS = 2;
  const PIPE_REPEAT_TICKS = 6;
  const activeCasts = new WeakMap();
  const manualHandoverWaits = new WeakSet();
  const FISHING_ANIMATION = 622;
  const DIG_ANIMATION = 830;
  const DIG_SOUND = 1470;
  const GARLIC_BOX_ID = "4pkjIB";
  const PAYMENT_BOX_ID = "pudgyY";

  const PASS_BOX = "fishing-contest:pass-box";
  const GIVE_PASS = "fishing-contest:give-pass";
  /** Transcript action that ends the "returning to Vestri or Austri" branch. */
  const COMPLETE_ACTION_ID = "VGuVO2";
  /** Bonzo's "you are given the trophy" message after catching the winning carp. */
  const TROPHY_MESSAGE_ID = "jUkdtL";
  const WAIT_MESSAGE_ID = "3xCeSp";
  const CARP_BOX_ID = "YAG_64";
  const TAKE_CARP = "fishing-contest:take-carp";
  /** Vestri/Austri hand over the pass while starting the quest. */
  const PASS_MESSAGE_ID = "DMXLo9";
  /** "Your fishing competition spot is now beside the pipes." after the stranger moves. */
  const MOVE_SPOT_ACTION_ID = "zhYIEx";
  /** "You hand over your catch." when Bonzo takes a regular fish. */
  const REGULAR_FISH_HANDOVER_ID = "S6F2P5";
  /** "You hand over the money and receive a fishing rod." at Grandpa Jack. */
  const ROD_PURCHASE_MESSAGE_ID = "qkk2D3";
  /** "You show Morris your pass." in both Morris transcripts. */
  const MORRIS_TALK_PASS = "O2HuL5";
  const MORRIS_GATE_PASS = "VItnPp";
  const SPARE_TROPHY_LINE = "I have a spare";

  const DwarfHandlerIds = new Set([NpcIdentifiers.AUSTRI, NpcIdentifiers.VESTRI]);
  /** How the transcript page names whichever of the two is speaking. */
  const BOTH_DWARVES = "Vestri/Austri";
  const BONZO_NPC_ID = NpcIdentifiers.BONZO;
  const GATE_VARIANT = "entering-the-competition-clicking-on-the-gate";
  const GARLIC_ALREADY_VARIANT = "the-contest-searching-the-pipe-after-stuffing-garlic-in-it";
  const MORRIS_PAGE = "Morris";
  const BONZO_PAGE = "Bonzo";
  const VESTRI_PAGE = "Vestri";
  const AUSTRI_PAGE = "Austri";
  const CHATHEAD_PAGES = new Set([PAGE, MORRIS_PAGE, VESTRI_PAGE, AUSTRI_PAGE]);
  const GATE_WITHOUT_PASS_VARIANT = "standard-dialogue-entering-the-gate";
  const MORRIS_TILE = new Location(2643, 3440, 0);
  const LET_IN = "fishing-contest:let-in";
  const ENTER_GATE = "fishing-contest:enter-gate";
  const LEAVE_GATE = "fishing-contest:leave-gate";
  const LEAVING_VARIANT = "the-contest-using-the-gate-mid-competition";
  const MORRIS_NPC_ID = NpcIdentifiers.MORRIS;

  const FISHING_PASS_ITEM_ID = ItemIdentifiers.FISHING_PASS;
  const FISHING_TROPHY_ITEM_ID = ItemIdentifiers.FISHING_TROPHY;
  const GIANT_CARP_ITEM_ID = ItemIdentifiers.GIANT_CARP;
  const RAW_GIANT_CARP_ITEM_ID = ItemIdentifiers.RAW_GIANT_CARP;
  const RAW_SARDINE_ITEM_ID = ItemIdentifiers.RAW_SARDINE;
  const RED_VINE_WORM_ITEM_ID = ItemIdentifiers.RED_VINE_WORM;
  const FISHING_ROD_ITEM_ID = ItemIdentifiers.FISHING_ROD;
  const PEARL_FISHING_ROD_ITEM_ID = ItemIdentifiers.PEARL_FISHING_ROD;
  const SPADE_ITEM_ID = ItemIdentifiers.SPADE;
  const GARLIC_ITEM_ID = ItemIdentifiers.GARLIC;
  const COINS_ITEM_ID = ItemIdentifiers.COINS;

  const WALL_PIPE_OBJECT_ID = ObjectIdentifiers.WALL_PIPE;
  /** Walkable tile east of the easternmost wall pipe (the field side approach). */
  const PIPE_APPROACH_X = 2639;
  const PIPE_APPROACH_Y = 3446;
  const HEMENSTER_GATE_TILES = new Map([
    [ObjectIdentifiers.GATE_4, { x: 2642, y: 3442 }],
    [ObjectIdentifiers.GATE_5, { x: 2642, y: 3441 }],
  ]);
  const isHemensterGate = (objectId, location) => {
    const tile = HEMENSTER_GATE_TILES.get(objectId);
    return !!tile && location.getZ() === 0 &&
      location.getX() === tile.x && location.getY() === tile.y;
  };
  // The four contest spots. The willow one is the player's, the pipe one the
  // Sinister Stranger's until the garlic moves him; Big Dave and Joshua hold the rest.
  const WILLOW_SPOT_NPC_ID = 4079;
  const PIPE_SPOT_NPC_ID = 4080;
  const BIG_DAVE_SPOT_NPC_ID = 4081;
  const JOSHUA_SPOT_NPC_ID = 4082;
  const HEMENSTER_SPOT_IDS = new Set([
    WILLOW_SPOT_NPC_ID, PIPE_SPOT_NPC_ID, BIG_DAVE_SPOT_NPC_ID, JOSHUA_SPOT_NPC_ID,
  ]);

  /** Shows Morris the pass before the gate stops asking (kept per session). */
  const GATE_ATTRIBUTE = "fishing-contest:gate-pass-shown";
  /** Garlic can go in the pipe before or after paying; the stranger moves on entry. */
  const GARLIC_ATTRIBUTE = "fishing-contest:garlic-in-pipe";
  /** Paid, but Bonzo has not said where to fish yet: the client still has the quest at its started value. */
  const SPOT_PENDING_ATTRIBUTE = "fishing-contest:spot-pending";
  // Counts successful awards across reconnects; generation invalidates queued casts.
  const ROUND_ATTRIBUTE = "fishing-contest:round";
  const EMPTY_ROUND = Object.freeze({ generation: 0, catches: 0, sardines: 0, carps: 0, closed: false });
  const round = (player) => player.getAttribute(ROUND_ATTRIBUTE) || EMPTY_ROUND;
  const saveRound = (player, state) => player.setAttribute(ROUND_ATTRIBUTE, state);
  // Estimated server guidance; the original re-entry wording is not captured.
  const ROUND_ENDED_MESSAGE = "Your fishing round has ended. Use Bonzo's Pay option to start another round.";
  const restartRound = (player) => {
    const previous = round(player);
    saveRound(player, { ...EMPTY_ROUND, generation: previous.generation + 1 });
  };

  const page = (variant) => ({ page: PAGE, variant });
  const has = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const fishingLevel = (player) => player.getSkillManager().getCurrentLevel(Skill.FISHING);
  const amount = (player, itemId) => player.getInventory().getAmount(itemId);

  const inHemenster = (location) =>
    location.getZ() === 0 && location.getX() >= 2620 && location.getX() <= 2650 &&
    location.getY() >= 3410 && location.getY() <= 3450;

  const inMcGruborsWood = (location) =>
    location.getZ() === 0 && location.getX() >= 2625 && location.getX() <= 2640 &&
    location.getY() >= 3488 && location.getY() <= 3508;

  /** The White Wolf tunnel stairs on either entrance (surface and underground). */
  const isTunnelStairs = (location) => {
    if (location.getZ() !== 0) return false;
    const x = location.getX();
    const y = location.getY();
    if (x < 2817 || x > 2881) return false;
    const west = x <= 2824;
    const east = x >= 2873;
    if (!west && !east) return false;
    return (y >= 3480 && y <= 3487) || (y >= 9878 && y <= 9885);
  };

  let quest;

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I won the Hemenster Fishing Contest.</str>",
        "<str>The dwarves let me use their tunnel.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_WON) {
      return [
        "I won the contest and should take the <col=800000>trophy</col>",
        "back to Austri or Vestri at White Wolf Mountain.",
      ];
    }
    if (stage >= STAGE_GARLIC) {
      return [
        "The sinister stranger moved away from the pipes.",
        "I should use <col=800000>red vine worms</col> at the pipe fishing spot.",
      ];
    }
    if (stage >= STAGE_COMPETING) {
      return [
        "I am competing at Hemenster.",
        "The sinister stranger still holds the spot by the pipes.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "The dwarves gave me a <col=800000>Fishing pass</col>.",
        "I must win the contest at <col=800000>Hemenster</col>.",
      ];
    }
    return ["I can start this quest by talking to <col=800000>Austri</col> or <col=800000>Vestri</col> by the tunnel entrances of <col=800000>White Wolf Mountain</col>."];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.FISHING, 2437.5);
  }

  /** Which transcript variant the clicked NPC plays. */
  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === BONZO_NPC_ID) {
      if (stage < STAGE_STARTED) return page("the-contest-fishing-before-entering-the-competition");
      if (stage >= STAGE_WON) return page("the-contest-talking-to-bonzo-after-winning");
      if (stage >= STAGE_COMPETING) return page("the-contest-speaking-to-bonzo-after-catching-a-fish");
      return page("the-contest-speaking-to-bonzo");
    }
    if (npcId === MORRIS_NPC_ID) {
      // The pass-show page is only valid when the player can actually show the pass.
      if (!has(player, FISHING_PASS_ITEM_ID)) return { page: MORRIS_PAGE, variant: "standard-dialogue" };
      return page("entering-the-competition-talking-to-morris");
    }
    if (npcId === NpcIdentifiers.SINISTER_STRANGER || npcId === NpcIdentifiers.SINISTER_STRANGER_2) {
      return page("speaking-to-the-other-contestants-sinister-stranger");
    }
    if (npcId === NpcIdentifiers.BIG_DAVE) {
      return page("speaking-to-the-other-contestants-big-dave");
    }
    if (npcId === NpcIdentifiers.JOSHUA) {
      return page("speaking-to-the-other-contestants-joshua");
    }
    if (npcId === NpcIdentifiers.GRANDPA_JACK) return page("speaking-to-grandpa-jack");
    return null;
  }

  // Older saves may have progressed past the pipe without the separate garlic flag.
  function garlicPlaced(player) {
    return player.getAttribute(GARLIC_ATTRIBUTE) === true || quest.getStage(player) >= STAGE_GARLIC;
  }

  /**
   * The garlic and the Stranger's bits go on together, the fee's lasts until the trophy, and the quest's end clears the
   * garlic's but not the Stranger's (4562c610: varp 12 is 4 at t708, 21 at t750, 17 at t932, 16 at t1003).
   */
  function sendContestVarbits(player) {
    const stage = quest.getStage(player);
    const garlic = garlicPlaced(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_GARLIC_IN_PIPE, garlic && stage < STAGE_COMPLETE ? 1 : 0);
    sender.sendVarbit(VARBIT_STRANGER_MOVED, garlic ? 1 : 0);
    sender.sendVarbit(VARBIT_PAID, stage >= STAGE_COMPETING && stage < STAGE_WON ? 1 : 0);
  }

  function handleStageChanged({ player, key }) {
    if (key === QUEST_KEY) sendContestVarbits(player);
  }

  /** Varp 11 is 2 from the willow box, not from the fee (4562c610 t708-722, 8fc558e6 t2767-2787). */
  function varpValue(stage, player) {
    return stage === STAGE_COMPETING && player.getAttribute(SPOT_PENDING_ATTRIBUTE) === true ? STAGE_STARTED : stage;
  }

  /**
   * The willow spot is the player's: the box says so, or they went on without waiting for it (ours, not recorded). With the
   * garlic in the pipe it never is: Bonzo's line about the pipes takes varp 11 from 1 to 3 (3c2b27ed t5118).
   */
  function assignWillow(player) {
    if (player.getAttribute(SPOT_PENDING_ATTRIBUTE) !== true || garlicPlaced(player)) return;
    player.setAttribute(SPOT_PENDING_ATTRIBUTE, false);
    if (quest.getStage(player) === STAGE_COMPETING) quest.setStage(player, STAGE_COMPETING);
  }

  /** Answer the page's prose conditions. */
  function answerCondition({ player, npcId, text }) {
    if (!DwarfHandlerIds.has(npcId) && ![BONZO_NPC_ID, MORRIS_NPC_ID, NpcIdentifiers.SINISTER_STRANGER, NpcIdentifiers.SINISTER_STRANGER_2, NpcIdentifiers.BIG_DAVE, NpcIdentifiers.JOSHUA, NpcIdentifiers.GRANDPA_JACK].includes(npcId)) return null;
    const value = String(text).toLowerCase();
    const stage = quest.getStage(player);
    if (value.includes("quest speedrunning world")) return false;
    if (value.includes("progressing far enough in land of the goblins")) return toldOfWhitefish(player);
    if (value.includes("does not meet the requirements to begin fishing contest")) {
      // The Wiki marks the start's 10 Fishing as not boostable. A cast still looks at the current level.
      return player.getSkillManager().getMaxLevel(Skill.FISHING) < FISHING_LEVEL;
    }
    if (value.includes("garlic was placed in the pipes")) {
      return garlicPlaced(player);
    }
    if (value.includes("regular fish")) return has(player, RAW_SARDINE_ITEM_ID);
    if (value.includes("giant carp")) {
      return has(player, RAW_GIANT_CARP_ITEM_ID) || has(player, GIANT_CARP_ITEM_ID);
    }
    if (value.includes("fishing trophy has been lost")) {
      // After completion the trophy was legitimately handed over, not lost.
      return !quest.isComplete(player) && !has(player, FISHING_TROPHY_ITEM_ID);
    }
    if (value.includes("fishing rod in their inventory")) return hasRodInInventory(player);
    if (value.includes("insufficient coins")) return amount(player, COINS_ITEM_ID) < FISHING_ROD_PRICE;
    if (value.includes("insufficient inventory space")) return player.getInventory().isFull();
    return null;
  }

  // Normal rev 243, 4562c610668e49d4937365bd039b972d t530-532: item box first,
  // then both the pass and varp 11 on Continue, before the dwarf's final line.
  function handlePassMessage(event) {
    const { player, npcId, stepId } = event;
    if (!DwarfHandlerIds.has(npcId)) return;
    if (stepId === PASS_MESSAGE_ID) {
      event.steps = [
        { ...event.step, id: PASS_BOX },
        { type: "action", id: GIVE_PASS },
      ];
      return;
    }
    if (stepId === PASS_BOX) {
      event.box = { items: [FISHING_PASS_ITEM_ID] };
      return;
    }
    if (stepId !== GIVE_PASS) return;
    event.handled = true;
    if (!player.isRegistered() || player.getHitpoints() <= 0 || quest.getStage(player) >= STAGE_STARTED) {
      event.end = true;
      return;
    }
    if (!has(player, FISHING_PASS_ITEM_ID)) {
      const inventory = player.getInventory();
      if (!inventory.getAddableAmount(new Item(FISHING_PASS_ITEM_ID, 1))) {
        inventory.full();
        event.end = true;
        return;
      }
      inventory.adds(FISHING_PASS_ITEM_ID, 1);
    }
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, PAGE));
  }

  /** Vestri/Austri replace a lost pass on the canonical "need another pass" branch. */
  function handleDwarfChoice({ player, npcId, option }) {
    if (!DwarfHandlerIds.has(npcId)) return;
    if (!/need another competition pass/i.test(String(option ?? ""))) return;
    if (!has(player, FISHING_PASS_ITEM_ID)) player.getInventory().adds(FISHING_PASS_ITEM_ID, 1);
  }

  /** "fishing-contest:whitefish-told" { player, told }: whether Aggie has told the player about the fish (Land of the Goblins). */
  function toldOfWhitefish(player) {
    const request = { player, told: false };
    api.emitCustomEvent("fishing-contest:whitefish-told", request);
    return request.told;
  }

  /** Charges Bonzo's entrance fee once; false when the player cannot pay. */
  function chargeEntryFee(player) {
    if (quest.getStage(player) >= STAGE_COMPETING) return true;
    if (amount(player, COINS_ITEM_ID) < ENTRY_FEE) {
      player.sendMessage(`You need ${ENTRY_FEE} coins to enter the competition.`);
      return false;
    }
    player.getInventory().deleteNumber(COINS_ITEM_ID, ENTRY_FEE);
    restartRound(player);
    player.setAttribute(SPOT_PENDING_ATTRIBUTE, true);
    quest.setStage(player, STAGE_COMPETING);
    return true;
  }

  // Normal world 309, rev 243, 8fc558e67cb544009dd0cb5b1fbbb1ec t2761–2787.
  // Talk-to has a shorter coin box than Pay and charges only after "Marvelous!".
  const TALK_FEE = "fishing-contest:talk-fee";
  const STRANGER_ID = 6185;
  const SPOT_CHANGE_TICKS = 9;
  const WILLOW_BOX = "fishing-contest:willow";
  const WILLOW_STEP = { type: "message", id: WILLOW_BOX, text: "Your fishing competition spot is beside the willow tree." };
  const ENTRY_VARIANTS = new Set(["the-contest-speaking-to-bonzo", "the-contest-speaking-to-bonzo-if-choosing-bonzo-s-pay-option"]);
  const STASH_GARLIC = "fishing-contest:stash-garlic";

  // Use an owner-only actor for the contest. Moving the map spawn would make
  // everyone else's Stranger walk too, including people still at the gate.
  const strangers = new WeakMap();
  const lastSteps = new WeakMap();
  const returning = new WeakSet();
  const strangerStart = new Location(2631, 3435, 0);
  function observeSharedStranger(viewer) {
    return !strangers.get(viewer)?.isRegistered();
  }

  function configureStranger({ npc }) {
    if (npc.getId() === STRANGER_ID && !npc.getOwner() && npc.getSpawnPosition().equals(new Location(2637, 3440, 0))) {
      // 680ffe9f t3230–3280. Keep the public and personal starts aligned.
      npc.setScriptedMovement(true);
      npc.setSpawnPosition(strangerStart);
      npc.moveTo(strangerStart.clone());
      npc.setObserverFilter(observeSharedStranger);
    }
  }

  function removeStranger({ player }) {
    const npc = strangers.get(player);
    if (!npc) return;
    lastSteps.get(npc)?.stop();
    lastSteps.delete(npc);
    strangers.delete(player);
    api.removeNpc(npc);
  }

  function watchStranger(player, npc) {
    TaskManager.submit(new CountdownTask(player, 5, () => {
      if (strangers.get(player) !== npc) return;
      if (!npc.isRegistered() || !player.isRegistered() || !inHemenster(player.getLocation()) ||
          player.getPrivateArea() || player.getHitpoints() <= 0 || quest.getStage(player) >= STAGE_WON) {
        removeStranger({ player });
        return;
      }
      watchStranger(player, npc);
    }));
  }

  function sceneStranger(player) {
    if (!inHemenster(player.getLocation()) || player.getPrivateArea()) return;
    const current = strangers.get(player);
    if (current?.isRegistered()) return current;
    if (current) removeStranger({ player });
    const npc = api.spawnNpc({ id: STRANGER_ID, x: strangerStart.getX(), y: strangerStart.getY(), z: 0, owner: player, ownerOnly: true, wanderRadius: 0 });
    if (!npc) return;
    npc.setScriptedMovement(true);
    npc.setFlag(api.core.NPC.WALK_THROUGH_ENTITIES_FLAG);
    npc.setFlag(api.core.NPC.IGNORES_CONVERSATION_FLAG);
    strangers.set(player, npc);
    watchStranger(player, npc);
    return npc;
  }

  function walkStranger(player, npc, turns, startNow = true) {
    if (!npc || strangers.get(player) !== npc || !npc.isRegistered()) return;
    lastSteps.get(npc)?.stop();
    lastSteps.delete(npc);
    const queue = npc.getMovementQueue();
    queue.reset();
    for (const [x, y] of turns) queue.addCheckpoint(new Location(x, y, 0));
    // Continue is handled after the NPC turn. The first step is on that
    // same tick, but a fast Continue must never give the NPC two steps.
    if (startNow && !queue.steppedThisWorldCycle()) queue.process();
  }

  // The two garlic-first captures hold one tick on the penultimate tile
  // (680ffe9f t3290, 3c2b27ed t5105). The return takes a different route.
  function approachPipes(player, npc, garlic) {
    // A Pay retry can find him already walking or waiting at the pipes.
    if (!npc || returning.has(npc) || !npc.getLocation().equals(strangerStart)) return;
    walkStranger(player, npc, [[2632, 3435], [2636, 3439], [2637, 3439], [2638, 3440], [2638, garlic ? 3443 : 3444]], garlic);
    if (!garlic) return;
    const last = new CountdownTask(player, 11, () => {
      lastSteps.delete(npc);
      if (strangers.get(player) === npc && npc.isRegistered()) {
        npc.getMovementQueue().addCheckpoint(new Location(2638, 3444, 0));
      }
    });
    lastSteps.set(npc, last);
    TaskManager.submit(last);
  }

  // Rev 243 680ffe9f t3280–3289 and t3293–3302. Garlic after payment
  // joins at the Stranger's line (8fc558e6 t2812–2826). Keep the ordinary
  // willow confirmation separate from the two pauses on the garlic route.
  function timePipeAssignment(event) {
    const { player, npcId, step } = event;
    if (npcId !== BONZO_NPC_ID || !step?.spotChange) return;
    const stage = quest.getStage(player);
    if (stage !== STAGE_COMPETING && stage !== STAGE_GARLIC) return;
    if (!garlicPlaced(player)) {
      // 8fc558e6 t2777–2787. First step next tick, then nine ticks to the box.
      // Pay without the garlic is in no public recording; with it, Pay runs on into the same scene as Talk-to.
      if (step.spotChange === "instructions" && ENTRY_VARIANTS.has(event.playing?.variant)) {
        const npc = sceneStranger(player);
        event.after = () => approachPipes(player, npc, false);
        event.pauseTicks = 1 + SPOT_CHANGE_TICKS;
      }
      return;
    }
    if (step.spotChange === "stranger") {
      const npc = strangers.get(player);
      event.after = () => {
        // An interrupted return keeps walking. Pay can replay the lines only.
        if (!npc || returning.has(npc)) return;
        returning.add(npc);
        walkStranger(player, npc, [[2638, 3440], [2633, 3435], [2631, 3435]]);
      };
      event.speakerId = STRANGER_ID;
      event.pauseTicks = SPOT_CHANGE_TICKS;
    } else if (step.spotChange === "instructions") {
      const npc = sceneStranger(player);
      event.after = () => approachPipes(player, npc, true);
      event.pauseTicks = SPOT_CHANGE_TICKS;
    } else if (step.spotChange === "pipes" && stage === STAGE_COMPETING) {
      quest.setStage(player, STAGE_GARLIC);
    }
  }

  function handleBonzoChoice(event) {
    if (event.npcId !== BONZO_NPC_ID || !/enter the competition/i.test(event.option ?? "")) return;
    const variants = loadTranscripts(api)[PAGE].variants;
    const pay = variants["the-contest-speaking-to-bonzo-if-choosing-bonzo-s-pay-option"];
    const [playerLine, ...instructions] = enterContestBranch(variants["the-contest-speaking-to-bonzo"]);
    event.steps = [
      playerLine,
      { type: "line", speaker: "Bonzo", text: "Marvelous!" },
      { type: "message", id: TALK_FEE, text: "You pay Bonzo 5 coins." },
      pay.find(step => step.type === "line"),
      ...instructions,
      WILLOW_STEP,
    ];
  }

  /** Right-click Pay skips the spoken offer and opens its own coin box. */
  function handleBonzoPay(event) {
    event.handled = true;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) {
      startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-fishing-before-entering-the-competition");
      return;
    }
    if (stage >= STAGE_WON) {
      startTranscript(api, player, BONZO_NPC_ID, BONZO_PAGE, "after-fishing-contest-pay-option");
      return;
    }
    if (stage >= STAGE_COMPETING) {
      const previous = round(player);
      if (previous.closed) {
        // Existing Pay already treats a competitor as paid. Reopening here is
        // a recovery policy; the retail retry interaction is not established.
        restartRound(player);
      }
      // Re-entry after paying before the garlic: the stranger still has to move.
      if (stage < STAGE_GARLIC && player.getAttribute(GARLIC_ATTRIBUTE)) {
        startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-speaking-to-bonzo", enterContestBranch);
        return;
      }
      assignWillow(player);
      startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-speaking-to-bonzo-trying-to-pay-bonzo-during-the-competition");
      return;
    }
    if (!chargeEntryFee(player)) return;
    // Rev 243, 680ffe9f6eb74e66b30e63dae54e657b, 3269–3306. Pay has its own
    // coin box and opening line, then joins the spoken entry after the player's choice.
    startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-speaking-to-bonzo-if-choosing-bonzo-s-pay-option",
      paidEntrySteps);
  }

  /** The "I'll enter the competition please." branch: explanation + stranger move. */
  function enterContestBranch(steps) {
    const choice = (steps ?? []).find((step) => step.type === "choice");
    const option = choice?.options?.find((option) => /enter the competition/i.test(option.text));
    // Mark only the instructions and the two lines in the garlic branch.
    // Never mutate the shared transcript or depend on the wording of a line.
    const branch = option?.steps ?? steps;
    const move = branch.findIndex(step => step.steps?.some(child => child.id === MOVE_SPOT_ACTION_ID));
    if (move < 0) return branch;
    return branch.map((step, index) => {
      if (index === move - 1 && step.speaker === "Bonzo") return { ...step, spotChange: "instructions" };
      if (index !== move) return step;
      return { ...step, steps: step.steps.map(line => {
        if (line.speaker === "Sinister Stranger") return { ...line, spotChange: "stranger" };
        if (line.speaker === "Bonzo") return { ...line, spotChange: "pipes" };
        return line;
      }) };
    });
  }

  function paidEntrySteps(steps) {
    const entry = loadTranscripts(api)[PAGE].variants["the-contest-speaking-to-bonzo"];
    const branch = enterContestBranch(entry);
    const tail = branch[0]?.player ? branch.slice(1) : branch;
    return [...steps.filter(step => step.type !== "jump" || step.reference !== "above"), ...tail, WILLOW_STEP];
  }

  // The manual raw-carp branch settles on Continue from the handover,
  // before Bonzo announces the winner. Leave cached transcript steps intact.
  function manualResultSteps(steps, player) {
    if (!has(player, RAW_GIANT_CARP_ITEM_ID)) return withoutWinningOption(steps, player);
    const generation = round(player).generation;
    function prepareOption(option) {
      if (!option.steps?.some(child => child.id === CARP_BOX_ID)) return option;
      const branch = [];
      for (const step of option.steps) {
        branch.push({ ...step, generation });
        if (step.id === CARP_BOX_ID) branch.push({ type: "message", id: TAKE_CARP, generation });
      }
      return { ...option, steps: branch };
    }
    return steps.map(step => step.type === "choice"
      ? { ...step, options: step.options.map(prepareOption) } : step);
  }

  /** Without a carp the "big fish" hand-over option must not be offered. */
  function withoutWinningOption(steps, player) {
    if (has(player, RAW_GIANT_CARP_ITEM_ID) || has(player, GIANT_CARP_ITEM_ID)) return steps;
    return steps.filter((step) =>
      !(step.type === "choice" && step.options?.some((option) => /big fish/i.test(option.text))));
  }

  // World clicks normally close the conversation before the NPC handler runs.
  // Bonzo's Talk-to at t928 leaves the t929 handover intact. Other inputs still interrupt.
  function protectManualWait(input) {
    const { packet, player } = input;
    if (packet.type !== "npc_option" || packet.clickType !== 1 ||
        !manualHandoverWaits.has(player.getDialogueManager().getCurrent())) return;
    const npc = api.core.World.getNpcs().get(packet.index);
    if (npc?.getContentId(player) === BONZO_NPC_ID) input.handled = true;
  }

  /**
   * Normal Bonzo conversation. Bonzo is owned here (not by the shared
   * NpcDialogues Talk-to) so the Farming plugin can never hijack his Pay option.
   */
  function handleBonzoTalk(event) {
    cancelCast(event);
    event.handled = true;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage >= STAGE_WON) {
      startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-talking-to-bonzo-after-winning");
      return;
    }
    if (stage >= STAGE_COMPETING) {
      assignWillow(player);
      if (round(player).closed) {
        player.sendMessage(ROUND_ENDED_MESSAGE);
        return;
      }
      startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-speaking-to-bonzo-after-catching-a-fish",
        (steps) => manualResultSteps(steps, player));
      return;
    }
    if (stage >= STAGE_STARTED) {
      startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-speaking-to-bonzo");
      return;
    }
    startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-fishing-before-entering-the-competition");
  }

  /** Bonzo's winning message hands over the trophy; the dwarves finish it. */
  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (npcId === BONZO_NPC_ID && stepId === TALK_FEE) {
      if (!player.isRegistered() || quest.getStage(player) !== STAGE_STARTED || !chargeEntryFee(player)) {
        event.end = true;
        return;
      }
      event.box = { items: [COINS_ITEM_ID] };
      return;
    }
    if (npcId === BONZO_NPC_ID && stepId === WILLOW_BOX) {
      if (quest.getStage(player) !== STAGE_COMPETING || garlicPlaced(player) || player.getHitpoints() <= 0 ||
          !inHemenster(player.getLocation())) event.end = true;
      else {
        assignWillow(player);
        event.box = { statement: true };
      }
      return;
    }
    if (npcId === BONZO_NPC_ID && stepId === PAYMENT_BOX_ID) {
      event.box = { items: [COINS_ITEM_ID] };
      return;
    }
    if (npcId === BONZO_NPC_ID && stepId === GARLIC_BOX_ID) {
      event.box = { items: [GARLIC_ITEM_ID] };
      return;
    }
    if (npcId === BONZO_NPC_ID && stepId === STASH_GARLIC) {
      event.handled = true;
      if (!stashGarlic(player)) return;
      // t2812–2829: reuse the existing reassignment dialogue. The capture
      // uses chathead 6185 for the Stranger, separate from the map NPCs.
      const entry = loadTranscripts(api)[PAGE].variants["the-contest-speaking-to-bonzo"];
      const move = enterContestBranch(entry).find(step => step.steps?.some(child => child.id === MOVE_SPOT_ACTION_ID));
      event.steps = move?.steps;
      return;
    }
    if (npcId === BONZO_NPC_ID && stepId === REGULAR_FISH_HANDOVER_ID) {
      const state = round(player);
      const stage = quest.getStage(player);
      if (state.closed || stage < STAGE_COMPETING || stage >= STAGE_WON) return;
      player.getInventory().deleteNumber(RAW_SARDINE_ITEM_ID, 1);
      saveRound(player, { ...state, sardines: Math.max(0, state.sardines - 1),
        closed: true, generation: state.generation + 1 });
      return;
    }
    if (npcId === BONZO_NPC_ID && stepId === MOVE_SPOT_ACTION_ID) {
      // The transcript marks the reassignment as an action. Show its text in box 229.
      if (event.kind === "message") {
        event.box = { statement: true };
        return;
      }
      event.steps = [{ ...event.step, type: "message" }];
      return;
    }
    // Normal rev 243, 4562c610668e49d4937365bd039b972d t920-937 and
    // 8fc558e67cb544009dd0cb5b1fbbb1ec t2874-2883: nine ticks from box close.
    if (npcId === BONZO_NPC_ID && stepId === WAIT_MESSAGE_ID && event.step?.generation !== undefined) {
      event.box = { statement: true, pauseTicks: 9, onPause: waiting => manualHandoverWaits.add(waiting) };
      return;
    }
    if (npcId === BONZO_NPC_ID && (stepId === CARP_BOX_ID || stepId === TAKE_CARP)) {
      if (event.step?.generation === undefined) return;
      const state = round(player);
      const stage = quest.getStage(player);
      if (!player.isRegistered() || player.getHitpoints() <= 0 || state.closed ||
          stage < STAGE_COMPETING || stage >= STAGE_WON ||
          state.generation !== event.step.generation || !has(player, RAW_GIANT_CARP_ITEM_ID)) {
        event.end = true;
        return;
      }
      if (stepId === CARP_BOX_ID) {
        player.performAnimation(new Animation(HANDOVER_ANIMATION));
        event.box = { statement: true };
        return;
      }
      event.handled = true;
      awardManualTrophy(player);
      return;
    }
    if (npcId === BONZO_NPC_ID && stepId === TROPHY_MESSAGE_ID) {
      if (event.step?.generation !== undefined) {
        event.box = { items: [FISHING_TROPHY_ITEM_ID] };
      } else if (quest.getStage(player) < STAGE_WON && has(player, GIANT_CARP_ITEM_ID)) {
        // Keep the existing cooked-fish path.
        awardManualTrophy(player);
      } else {
        event.end = true;
      }
      return;
    }
    if (npcId === MORRIS_NPC_ID && stepId === MORRIS_TALK_PASS) {
      if (has(player, FISHING_PASS_ITEM_ID)) player.setAttribute(GATE_ATTRIBUTE, true);
      return;
    }
    if (npcId === MORRIS_NPC_ID && stepId === MORRIS_GATE_PASS) {
      if (has(player, FISHING_PASS_ITEM_ID)) event.box = { items: [FISHING_PASS_ITEM_ID] };
      else event.end = true;
      return;
    }
    if (npcId === BONZO_NPC_ID && stepId === LEAVE_GATE) {
      event.handled = true;
      const object = event.step.gate;
      const at = object.getLocation();
      const here = player.getLocation();
      if (!player.isRegistered() || player.getHitpoints() <= 0 || here.getX() > at.getX() || !here.isWithinDistance(at, 1) ||
          player.getPrivateArea() !== object.getPrivateArea()) return;
      api.emitCustomEvent("door:open", { player, object, handled: false });
      return;
    }
    if (npcId === MORRIS_NPC_ID && stepId === LET_IN) {
      event.handled = true;
      player.getPacketSender().sendVarbit(VARBIT_PASSED, 1);
      return;
    }
    if (npcId === MORRIS_NPC_ID && stepId === ENTER_GATE) {
      event.handled = true;
      if (event.step.whitefish) player.getPacketSender().sendVarbit(VARBIT_PASSED, 0);
      const object = event.step.gate;
      const at = object.getLocation();
      const here = player.getLocation();
      const admitted = event.step.whitefish ? toldOfWhitefish(player) :
        quest.getStage(player) >= STAGE_STARTED && has(player, FISHING_PASS_ITEM_ID);
      if (!player.isRegistered() || player.getHitpoints() <= 0 || !admitted || here.getZ() !== at.getZ() ||
          here.getX() !== at.getX() + 1 || here.getY() !== at.getY() ||
          player.getPrivateArea() !== object.getPrivateArea()) return;
      const open = { player, object, handled: false };
      api.emitCustomEvent("door:open", open);
      if (open.crossingAccepted) player.setAttribute(GATE_ATTRIBUTE, true);
      return;
    }
    if (DwarfHandlerIds.has(npcId) && stepId === COMPLETE_ACTION_ID) {
      event.handled = true;
      if (!player.isRegistered() || player.getHitpoints() <= 0 ||
          quest.getStage(player) !== STAGE_WON || !has(player, FISHING_TROPHY_ITEM_ID)) {
        event.end = true;
        return;
      }
      // The transcript runner installs an idle entry for wait(). Release it so
      // QuestRuntime can open the scroll now instead of waiting for chat to end.
      event.wait = (resume) => {
        player.getDialogueManager().reset();
        player.getInventory().deleteNumber(FISHING_TROPHY_ITEM_ID, 1);
        quest.complete(player);
        finishingDialogues.set(player, resume);
      };
    }
  }

  // Either dwarf after the contest accepts an additional trophy (Wiki,
  // Transcript:Austri / Transcript:Vestri): he takes it with thanks.
  function itemOnDwarfWithTrophy(event) {
    const { player, itemId } = event;
    const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
    if (!player || event.handled || itemId !== FISHING_TROPHY_ITEM_ID || !quest.isComplete(player)) return;
    const page = npcId === NpcIdentifiers.AUSTRI ? AUSTRI_PAGE : npcId === NpcIdentifiers.VESTRI ? VESTRI_PAGE : null;
    if (!page) return;
    event.handled = true;
    player.getInventory().deleteNumber(FISHING_TROPHY_ITEM_ID, 1);
    startTranscript(api, player, npcId, page, "using-additional-fishing-trophies-on-him");
  }

  function awardManualTrophy(player) {
    const state = round(player);
    saveRound(player, { ...state, closed: true, generation: state.generation + 1 });
    // Bonzo takes every raw giant carp the player carries.
    const carps = amount(player, RAW_GIANT_CARP_ITEM_ID);
    if (carps > 0) player.getInventory().deleteNumber(RAW_GIANT_CARP_ITEM_ID, carps);
    if (!has(player, FISHING_TROPHY_ITEM_ID)) player.getInventory().adds(FISHING_TROPHY_ITEM_ID, 1);
    quest.setStage(player, STAGE_WON);
  }

  /**
   * The chat heads of the lines the recordings in docs/quests/fishing-contest/README.md show, all alike. Vestri's go for Austri
   * too: the two share the transcript, and their one line recorded from both has the same head (rsprox.net 3250 t4671, 3251 t1252).
   */
  function setChatHead(event) {
    const { step, playing, definition } = event;
    if (!step || !CHATHEAD_PAGES.has(playing?.page)) return;
    const name = step.speaker ?? definition?.getName?.();
    const speaker = name === BOTH_DWARVES || name === AUSTRI_PAGE ? VESTRI_PAGE : name;
    const head = typeof step.player === "string" ? CHATHEADS.player[step.player] : CHATHEADS[speaker]?.[step.text ?? step.npc];
    if (head !== undefined) event.expression = head;
  }

  /** The transcript is written once for both dwarves; live's chat box names the one spoken to. */
  function nameDwarf(event) {
    if (event.step?.speaker === BOTH_DWARVES) event.speakerName = event.definition.getName();
  }

  /** Bonzo replaces a lost trophy during the "after winning" chat. */
  function handleLine({ player, npcId, text, playing }) {
    // Both Morris lines face his tile (4562c610668e49d4937365bd039b972d t669 and t676).
    if (npcId === MORRIS_NPC_ID && [GATE_VARIANT, GATE_WITHOUT_PASS_VARIANT].includes(playing?.variant)) {
      player.forcePositionToFace(MORRIS_TILE);
      return;
    }
    if (npcId !== BONZO_NPC_ID || !String(text ?? "").includes(SPARE_TROPHY_LINE)) return;
    if (quest.getStage(player) < STAGE_WON || quest.isComplete(player)) return;
    if (!has(player, FISHING_TROPHY_ITEM_ID)) player.getInventory().adds(FISHING_TROPHY_ITEM_ID, 1);
  }

  /**
   * Grandpa Jack sells a fishing rod for 5 coins. The transcript only reaches this
   * message after its has-rod, coins and inventory-space guards have passed.
   */
  function handleGrandpaPurchase({ player, npcId, stepId, kind }) {
    if (npcId !== NpcIdentifiers.GRANDPA_JACK || stepId !== ROD_PURCHASE_MESSAGE_ID) return;
    if (kind !== undefined && kind !== "message") return;
    if (amount(player, COINS_ITEM_ID) < FISHING_ROD_PRICE) return;
    if (hasRodInInventory(player) || player.getInventory().isFull()) return;
    player.getInventory().deleteNumber(COINS_ITEM_ID, FISHING_ROD_PRICE);
    player.getInventory().addItem(new Item(FISHING_ROD_ITEM_ID, 1));
    api.emitCustomEvent("fishing-contest:rod-bought", { player });
  }

  const pendingDigs = new WeakMap();

  /** Red vine worms: checking the vine or using a spade on it digs one up. */
  function digRedVine(player) {
    if (pendingDigs.get(player)?.isRunning()) return;
    if (!has(player, SPADE_ITEM_ID)) {
      player.sendMessage("You need a spade to dig up this vine.");
      return;
    }
    const worm = new Item(RED_VINE_WORM_ITEM_ID, 1);
    if (!player.getInventory().getAddableAmount(worm)) {
      player.getInventory().full();
      return;
    }
    // Rev 243, 3c2b27edff574d7d80fbd9f9d85d1f32, 4828–4837: the worm and both
    // messages arrive one tick after the dig sequence and private sound.
    const at = player.getLocation().clone();
    player.performAnimation(new Animation(DIG_ANIMATION));
    player.getPacketSender().sendSoundEffect(DIG_SOUND, 1, 0);
    const dig = new CountdownTask(player, 1, () => {
      pendingDigs.delete(player);
      if (!player.isRegistered() || player.getHitpoints() <= 0 || !player.getLocation().equals(at)
          || !has(player, SPADE_ITEM_ID)) return;
      if (!player.getInventory().getAddableAmount(worm)) return;
      player.getInventory().addItem(worm);
      player.sendMessage("You dig in amongst the vines.");
      player.sendMessage("You find a red vine worm.");
    });
    pendingDigs.set(player, dig);
    TaskManager.submit(dig);
  }

  function checkVine(event) {
    if (!inMcGruborsWood(event.object.getLocation())) return false;
    event.handled = true;
    digRedVine(event.player);
  }

  function useSpadeOnVine(event) {
    if (!inMcGruborsWood(event.object.getLocation())) return false;
    event.handled = true;
    digRedVine(event.player);
  }

  /**
   * The wall pipe is a wall loc the generic walk-to cannot reach: the map's wall
   * collision seals the tiles south of the pipes, and the only walkable approach
   * is the open tile east of the easternmost pipe. Route every pipe there, so a
   * click (or garlic use) from anywhere walks up and fires the interaction.
   */
  function routeWallPipe(event) {
    if (event.objectId !== WALL_PIPE_OBJECT_ID) return;
    const location = event.object.getLocation();
    if (!inHemenster(location)) return;
    event.destination = { x: PIPE_APPROACH_X, y: PIPE_APPROACH_Y, z: location.getZ() };
  }

  function searchWallPipe(event) {
    if (event.objectId !== WALL_PIPE_OBJECT_ID || !inHemenster(event.object.getLocation())) return false;
    event.handled = true;
    if (garlicPlaced(event.player)) {
      startTranscript(api, event.player, BONZO_NPC_ID, PAGE, GARLIC_ALREADY_VARIANT);
      return;
    }
    startTranscript(api, event.player, BONZO_NPC_ID, PAGE, "the-contest-searching-the-wall-pipe");
  }

  function useItemOnWallPipe(event) {
    if (event.objectId !== WALL_PIPE_OBJECT_ID || !inHemenster(event.object.getLocation())) return false;
    event.handled = true;
    const { player } = event;
    if (event.itemId !== GARLIC_ITEM_ID) {
      startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-trying-to-put-anything-but-garlic-into-the-wall-pipe");
      return;
    }
    if (garlicPlaced(player)) {
      // Ours: the Wiki has this line for searching the pipe, and none for a second clove.
      startTranscript(api, player, BONZO_NPC_ID, PAGE, GARLIC_ALREADY_VARIANT);
      return;
    }
    startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-putting-the-garlic-into-the-wall-pipe",
      steps => [...steps, { type: "action", id: STASH_GARLIC }]);
  }

  // The garlic leaves inventory on Continue, unlike the fee paid as the coin box opens.
  function stashGarlic(player) {
    if (!player.isRegistered() || garlicPlaced(player) || !has(player, GARLIC_ITEM_ID)) return false;
    player.getInventory().deleteNumber(GARLIC_ITEM_ID, 1);
    player.setAttribute(GARLIC_ATTRIBUTE, true);
    sendContestVarbits(player);
    // Paid players see the stranger move now; the entry dialogue covers those who pay after.
    if (quest.getStage(player) !== STAGE_COMPETING) return false;
    quest.setStage(player, STAGE_GARLIC);
    return true;
  }

  const hasRodInInventory = (player) => player.getInventory().contains(FISHING_ROD_ITEM_ID) ||
    player.getInventory().contains(PEARL_FISHING_ROD_ITEM_ID);

  function hasFishingRod(player) {
    const inventory = player.getInventory();
    const equipment = player.getEquipment?.();
    return inventory.contains(FISHING_ROD_ITEM_ID) || inventory.contains(PEARL_FISHING_ROD_ITEM_ID) ||
      (equipment?.contains(FISHING_ROD_ITEM_ID) ?? false) || (equipment?.contains(PEARL_FISHING_ROD_ITEM_ID) ?? false);
  }

  function settleRound(player, state) {
    const inventory = player.getInventory();
    const sardines = Math.min(state.sardines, amount(player, RAW_SARDINE_ITEM_ID));
    const carps = Math.min(state.carps, amount(player, RAW_GIANT_CARP_ITEM_ID));
    saveRound(player, { ...state, closed: true, generation: state.generation + 1 });
    if (sardines) inventory.deleteNumber(RAW_SARDINE_ITEM_ID, sardines);
    if (carps) inventory.deleteNumber(RAW_GIANT_CARP_ITEM_ID, carps);
    if (carps) {
      if (!has(player, FISHING_TROPHY_ITEM_ID)) inventory.adds(FISHING_TROPHY_ITEM_ID, 1);
      quest.setStage(player, STAGE_WON);
    }
    return carps;
  }

  /** Willow and mixed rounds keep their existing result path. */
  function finishRound(player, state) {
    const carps = settleRound(player, state);
    startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-speaking-to-bonzo-after-catching-a-fish", (steps) => {
      const regular = steps.find((step) => step.id === "H12Vw3")?.steps ?? [];
      const choices = steps.find((step) => step.type === "choice")?.options ?? [];
      const winning = choices.find((option) => /big fish/i.test(option.text))?.steps ?? [];
      const handover = carps ? winning.findIndex((step) => step.id === CARP_BOX_ID) :
        regular.findIndex((step) => step.id === REGULAR_FISH_HANDOVER_ID);
      const tail = handover < 0 ? [] : (carps ? winning : regular).slice(handover);
      // The transaction has already happened: message IDs would run it again.
      return tail.map(({ id, ...step }) => step);
    });
  }

  const TIME_UP = "Okay folks, time's up! Let's see who caught the biggest fish!";
  const HANDOVER_ANIMATION = 832;
  const HANDOVER_TILE = new Location(2639, 3437, 0);
  const BONZO_TILE = new Location(2641, 3437, 0);

  function canHandOver(player, state) {
    const current = round(player);
    return player.isRegistered() && player.getHitpoints() > 0 && inHemenster(player.getLocation()) &&
      !current.closed && current.generation === state.generation && quest.getStage(player) === STAGE_GARLIC &&
      has(player, RAW_GIANT_CARP_ITEM_ID);
  }

  // Normal rev 243, 680ffe9f6eb74e66b30e63dae54e657b: walk t3345-3351,
  // face Bonzo and play 832 with box 229 at t3354. A new route cancels the index-keyed task.
  function walkToBonzo(player, state, showHandover) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    if (!canHandOver(player, state)) return;
    const queue = player.getMovementQueue();
    // All four captures step southeast first, then straight south. From
    // other casting tiles let the pathfinder choose the full approach.
    if (player.getLocation().equals(new Location(2638, 3444, 0))) {
      const turn = new Location(2639, 3443, 0);
      queue.requestWalk(turn, false);
      if (!queue.getDestination()?.equals(turn)) return;
      queue.addCheckpoint(HANDOVER_TILE);
    } else {
      queue.requestWalk(HANDOVER_TILE, false);
    }
    // The scripted walk clears the minimap flag on departure and arrival.
    player.getPacketSender().sendDestination(0, 0);
    queue.invalidateDestinationFlagCache();
    // Route changes cancel by index. Keep the pending step with the round
    // so logout and a manual Talk-to also stop it through cancelCast.
    function schedule(delay, action) {
      const task = new CountdownTask(player.getIndex(), delay, () => {
        if (activeCasts.get(player)?.task !== task) return;
        activeCasts.delete(player);
        if (!canHandOver(player, state) || player.busy() || player.getDialogueManager().isActive()) return;
        action();
      });
      activeCasts.set(player, { task });
      TaskManager.submit(task);
    }

    let previous;
    function checkArrival() {
      if (!player.getLocation().equals(HANDOVER_TILE)) {
        if (queue.getDestination()?.equals(HANDOVER_TILE) && !previous?.equals(player.getLocation())) {
          previous = player.getLocation().clone();
          schedule(1, checkArrival);
        }
        return;
      }
      // Tasks see the previous cycle's movement, one tick after landing.
      schedule(2, () => {
        if (!player.getLocation().equals(HANDOVER_TILE)) return;
        player.forcePositionToFace(BONZO_TILE);
        player.performAnimation(new Animation(HANDOVER_ANIMATION));
        showHandover();
      });
    }
    schedule(1, checkArrival);
  }

  // Rev 243, 3c2b27edff574d7d80fbd9f9d85d1f32 t5160–5180. The timed
  // announcement is absent from the Talk-to transcript. Reuse its winning tail.
  function announcePipeResult(player, state) {
    const steps = loadTranscripts(api)[PAGE].variants["the-contest-speaking-to-bonzo-after-catching-a-fish"];
    const options = steps.find(step => step.type === "choice").options;
    const winning = options.find(option => /big fish/i.test(option.text)).steps;
    const handover = winning.findIndex(step => step.id === CARP_BOX_ID);
    const [statement, winner, trophy] = winning.slice(handover);
    const { DialogueChainBuilder, NpcDialogue, StatementDialogue, ActionDialogue, ItemStatementDialogue } = api.core;
    const manager = player.getDialogueManager();
    player.forcePositionToFace(BONZO_TILE);
    manager.startDialogues(new DialogueChainBuilder()
      .add(new NpcDialogue(0, BONZO_NPC_ID, TIME_UP, undefined, CHATHEADS.Bonzo[TIME_UP]))
      .add(new ActionDialogue(1, { execute: () => walkToBonzo(player, state, showHandover) })));

    function showHandover() {
      manager.startDialogues(new DialogueChainBuilder()
        .add(new StatementDialogue(0, statement.text))
        .add(new ActionDialogue(1, { execute: awardTrophy })));
    }

    function awardTrophy() {
      manager.reset();
      if (!canHandOver(player, state) || !player.getLocation().equals(HANDOVER_TILE)) {
        player.getPacketSender().sendInterfaceRemoval();
        return;
      }
      settleRound(player, round(player));
      player.forcePositionToFace(BONZO_TILE);
      manager.startDialogues(new DialogueChainBuilder()
        .add(new NpcDialogue(0, BONZO_NPC_ID, winner.text, undefined, CHATHEADS.Bonzo[winner.text]))
        .add(new ItemStatementDialogue(1, FISHING_TROPHY_ITEM_ID, trophy.text)));
    }
  }

  function cancelCast({ player }) {
    activeCasts.get(player)?.task.stop();
    activeCasts.delete(player);
  }

  function refuseCast(player) {
    const cast = activeCasts.get(player);
    if (!cast) return;
    // Route reset stops the pipe timer but leaves its resume callback.
    // Willow timers are player-keyed and still need to be stopped here.
    cancelCast({ player });
    if (cast.animation) player.cancelOwnedAnimation(cast.animation);
  }

  function startContestCast(player, npc, fishId, caughtLine) {
    const initial = round(player);
    if (initial.closed) return;
    if (initial.catches >= 3) {
      // A second Bait cannot skip the whistle. Recover an interrupted result
      // without spending more bait or awarding a fourth fish.
      if (activeCasts.get(player)?.task.isRunning()) return;
      if (has(player, RAW_GIANT_CARP_ITEM_ID)) return announcePipeResult(player, initial);
      saveRound(player, { ...initial, closed: true, generation: initial.generation + 1 });
      player.sendMessage(ROUND_ENDED_MESSAGE);
      return;
    }
    if (fishingLevel(player) < FISHING_LEVEL) {
      player.sendMessage(`You need a Fishing level of at least ${FISHING_LEVEL} to fish here.`);
      return refuseCast(player);
    }
    if (!hasFishingRod(player)) {
      player.sendMessage("You need a fishing rod to fish here.");
      return refuseCast(player);
    }
    if (!has(player, RED_VINE_WORM_ITEM_ID)) {
      player.sendMessage("You do not have the required bait.");
      return refuseCast(player);
    }
    if (player.getInventory().isFull()) {
      player.getInventory().full();
      return refuseCast(player);
    }
    if (fishId === RAW_GIANT_CARP_ITEM_ID && activeCasts.get(player)?.resume?.(npc, initial)) return;
    cancelCast({ player });
    const spot = npc.getLocation().clone();
    // At the pipes only the catch is announced (rev 243, 3c2b27edff574d7d80fbd9f9d85d1f32, ticks 5137–5153).
    if (fishId === RAW_SARDINE_ITEM_ID) player.sendMessage("You begin to fish..");
    // Player holds sequence 622 for one tick on arrival. Count from its
    // actual start, not from the interaction that requested it.
    const animation = new Animation(FISHING_ANIMATION);
    player.performAnimation(animation);
    const arrivalDelay = player.isArrivalAnimation(animation) ? 1 : 0;
    const pipe = fishId === RAW_GIANT_CARP_ITEM_ID;
    const origin = player.getLocation().clone();
    function schedule(delay, action) {
      // A fresh NPC route cancels index-keyed fishing. Once all fish are
      // caught, re-clicking Bait must not cancel or accelerate the result.
      const casting = pipe && action === landFish;
      const key = casting ? player.getIndex() : player;
      const task = new CountdownTask(key, delay, () => {
        if (activeCasts.get(player)?.task !== task) return;
        activeCasts.delete(player);
        const current = round(player);
        if (current.closed || current.generation !== initial.generation ||
            (casting && !player.isLastAppliedAnimation(animation)) ||
            quest.getStage(player) >= STAGE_WON || quest.getStage(player) < STAGE_COMPETING ||
            !player.isRegistered() || player.getHitpoints() <= 0 || player.getDialogueManager().isActive() ||
            !player.getLocation().isWithinDistance(spot, 2) || (pipe && !player.getLocation().equals(origin))) return;
        action(current);
      });
      // walkToReset stops the index-keyed task before Bait reaches us.
      // Only resume on the same tile and cycle as the last countdown tick.
      // A stopped task from an earlier walk must not shorten a new cast.
      const due = casting ? api.core.World.getProcessCycle() + delay : 0;
      function resume(target, state) {
        const remaining = task.getRemainingTicks();
        if (target !== npc || state.generation !== initial.generation ||
            !player.getLocation().equals(origin) || !target.getLocation().equals(spot) ||
            !player.isLastAppliedAnimation(animation) ||
            due !== api.core.World.getProcessCycle() + remaining) return false;
        task.stop();
        schedule(remaining, landFish);
        return true;
      }
      activeCasts.set(player, { task, resume: casting ? resume : null, animation });
      TaskManager.submit(task);
    }
    function landFish(current) {
      if (!hasFishingRod(player) || fishingLevel(player) < FISHING_LEVEL || !has(player, RED_VINE_WORM_ITEM_ID)) {
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        return;
      }
      if (player.getInventory().isFull()) {
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        player.getInventory().full();
        return;
      }
      player.getInventory().deleteNumber(RED_VINE_WORM_ITEM_ID, 1);
      player.getInventory().addItem(new Item(fishId, 1));
      const state = { ...current, catches: current.catches + 1,
        sardines: current.sardines + (fishId === RAW_SARDINE_ITEM_ID ? 1 : 0),
        carps: current.carps + (fishId === RAW_GIANT_CARP_ITEM_ID ? 1 : 0) };
      saveRound(player, state);
      player.sendMessage(caughtLine);
      if (pipe && state.sardines === 0 && state.catches < 3) {
        schedule(PIPE_REPEAT_TICKS, landFish);
      } else if (state.carps === 3) {
        schedule(PIPE_REPEAT_TICKS, () => {
          player.getPacketSender().sendSoundEffect(1567, 1, 0);
          schedule(1, result => {
            player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
            announcePipeResult(player, result);
          });
        });
      } else {
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        if (state.catches === 3) finishRound(player, state);
      }
    }
    schedule(pipe ? PIPE_CAST_TICKS + arrivalDelay : WILLOW_CAST_TICKS, landFish);
  }

  /** Bait at a Hemenster contest spot. */
  function baitHemenster(event) {
    const { player, npc, npcId } = event;
    if (!HEMENSTER_SPOT_IDS.has(npcId)) return false;
    event.handled = true;
    const stage = quest.getStage(player);
    if (stage >= STAGE_WON) {
      // "fishing-contest:bait-after-win" { player, handled }: Land of the Goblins' whitefish bites here.
      const bait = { player, handled: false };
      api.emitCustomEvent("fishing-contest:bait-after-win", bait);
      if (bait.handled) return;
      player.sendMessage("You have already won the fishing competition! You don't need to catch any more fish here.");
      return;
    }
    if (stage < STAGE_COMPETING) {
      startTranscript(api, player, BONZO_NPC_ID, PAGE, "the-contest-fishing-before-entering-the-competition");
      return;
    }
    if (round(player).closed) {
      player.sendMessage(ROUND_ENDED_MESSAGE);
      return;
    }
    if (npcId === BIG_DAVE_SPOT_NPC_ID) {
      startTranscript(api, player, NpcIdentifiers.BIG_DAVE, PAGE, "the-contest-trying-to-fish-in-the-other-spots-big-dave");
      return;
    }
    if (npcId === JOSHUA_SPOT_NPC_ID) {
      startTranscript(api, player, NpcIdentifiers.JOSHUA, PAGE, "the-contest-trying-to-fish-in-the-other-spots-joshua");
      return;
    }
    if (npcId === PIPE_SPOT_NPC_ID && stage < STAGE_GARLIC) {
      startTranscript(api, player, NpcIdentifiers.SINISTER_STRANGER, PAGE, "the-contest-trying-to-fish-in-the-other-spots-sinister-stranger");
      return;
    }
    assignWillow(player);
    const carp = npcId === PIPE_SPOT_NPC_ID;
    startContestCast(
      player,
      npc,
      carp ? RAW_GIANT_CARP_ITEM_ID : RAW_SARDINE_ITEM_ID,
      carp ? "You catch a giant carp." : "You catch a raw sardine."
    );
  }

  // Start when the player reaches the gate. Switching leaves before
  // showing the pass repeats Morris's question (3c2b27edff574d7d80fbd9f9d85d1f32 t4905-4910).
  function handleHemensterGateToggle(request) {
    if (request.handled) return;
    const { player, objectId, object } = request;
    if (!object || !HEMENSTER_GATE_TILES.has(objectId)) return;
    const location = object.getLocation();
    if (!isHemensterGate(objectId, location)) return;
    if (player.getLocation().getX() <= location.getX()) {
      const stage = quest.getStage(player);
      if (stage < STAGE_COMPETING || stage >= STAGE_WON) return;
      // Wiki, Transcript:Fishing Contest, "Using the gate mid-competition". The fee and the round stay as they are (ours).
      request.handled = true;
      startTranscript(api, player, BONZO_NPC_ID, PAGE, LEAVING_VARIANT,
        steps => steps.map(step => step.type !== "choice" ? step : { ...step, options: step.options.map(option =>
          !option.text.startsWith("Yes") ? option :
            { ...option, steps: [...option.steps, { type: "action", id: LEAVE_GATE, gate: object }] }) }));
      return;
    }
    if (player.getAttribute(GATE_ATTRIBUTE)) return;
    request.handled = true;
    if (quest.getStage(player) < STAGE_STARTED || !has(player, FISHING_PASS_ITEM_ID)) {
      // Wiki, Transcript:Morris, "Entering the gate". Only his whitefish answer lets the player in, and the gate then opens by
      // itself (rsprox.net 1694 t1458-1480).
      startTranscript(api, player, MORRIS_NPC_ID, MORRIS_PAGE, GATE_WITHOUT_PASS_VARIANT,
        steps => steps.map(step => step.type !== "choice" ? step : { ...step, options: step.options.map(option =>
          !/Whitefish/.test(option.text) ? option :
            { ...option, steps: [...option.steps.slice(0, -1), { type: "action", id: LET_IN }, option.steps.at(-1),
              { type: "action", id: ENTER_GATE, gate: object, whitefish: true }] }) }));
    } else {
      startTranscript(api, player, MORRIS_NPC_ID, PAGE, GATE_VARIANT,
        steps => [...steps, { type: "action", id: ENTER_GATE, gate: object }]);
    }
  }

  /** The tunnel is the quest reward; only a completed quest may use it. */
  function blockTunnelClimb(request) {
    if (quest.isComplete(request.player)) return;
    const location = request.object?.getLocation?.();
    if (!location || !isTunnelStairs(location)) return;
    request.handled = true;
    request.player.sendMessage("The dwarves won't let you use the tunnel until you've won the Fishing Contest.");
  }

  /** Austri/Vestri are not indexed, so replay their transcript by stage. */
  function handleDwarfInteraction(event) {
    if (!DwarfHandlerIds.has(event.npcId)) return;
    const { player } = event;
    const stage = quest.getStage(player);
    event.handled = true;
    if (quest.isComplete(player)) {
      const npcPage = event.npcId === NpcIdentifiers.AUSTRI ? "Austri" : "Vestri";
      startTranscript(api, player, event.npcId, npcPage, "standard-dialogue-after-fishing-contest");
      return;
    }
    if (stage >= STAGE_WON && has(player, FISHING_TROPHY_ITEM_ID)) {
      startTranscript(api, player, event.npcId, PAGE, "returning-to-vestri-or-austri");
      return;
    }
    if (stage >= STAGE_STARTED && !has(player, FISHING_PASS_ITEM_ID)) {
      startTranscript(api, player, event.npcId, PAGE, "starting-out-retrieving-another-fishing-pass-from-vestri-or-austri");
      return;
    }
    if (stage >= STAGE_STARTED) {
      startTranscript(api, player, event.npcId, PAGE, "starting-out-speaking-to-vestri-or-austri-before-winning");
      return;
    }
    startTranscript(api, player, event.npcId, PAGE, "starting-out-speaking-to-vestri-or-austri-to-start-the-quest");
  }

  // Rev 243 4562c610 t1003–1005 and 3c2b27ed t5335–5367. Both close
  // buttons dismiss the scroll, even when the client sends IF_CLOSE first.
  function finishScrollClosed({ player, interfaceId }) {
    if (interfaceId !== COMPLETION_SCROLL) return;
    const resume = finishingDialogues.get(player);
    if (!resume) return;
    player.getPacketSender().afterInterfaceRemoval(() => {
      if (finishingDialogues.get(player) !== resume) return;
      finishingDialogues.delete(player);
      if (player.isRegistered() && player.getHitpoints() > 0 && !player.isTeleportingReturn() &&
          player.getInterfaceId() < 0 && quest.isComplete(player)) resume();
    });
  }

  function interruptFinish({ player }) {
    finishingDialogues.delete(player);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    sendContestVarbits(player);
  }

  quest = registerQuest(api, {
    key: QUEST_KEY,
    name: "Fishing Contest",
    varpId: VARP_FISHING_CONTEST,
    varpValue,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.FISHING.getIndex(), amount: 2437.5, label: "Fishing" }],
    // The trophy is handed to the dwarves, not kept: show it on the scroll (scrollItemId)
    // instead of letting complete() grant another one.
    scrollItemId: FISHING_TROPHY_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    otherRewards: ["Access to the White Wolf Mountain tunnel"],
    rewardText: ["1 Quest Point", "2,437 Fishing XP", "Access to the White Wolf", "Mountain Tunnel"],
    buildJournal,
    onReward: grantReward,
  });

  api.onCustomEvent("npc:added", configureStranger);
  api.onPlayerLogout(removeStranger);
  api.onPlayerDisconnect(removeStranger);
  api.onPlayerLogout(cancelCast);
  api.onPlayerLogout(interruptFinish);
  api.onCustomEvent("player:world-input", interruptFinish);
  api.onCustomEvent("interface:closed", finishScrollClosed);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.persistAttribute(GARLIC_ATTRIBUTE);
  api.persistAttribute(SPOT_PENDING_ATTRIBUTE, false);
  api.persistAttribute(ROUND_ATTRIBUTE, EMPTY_ROUND);
  api.onCustomEvent("player:world-input", protectManualWait);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", handlePassMessage);
  api.onCustomEvent("npc-dialogue:action", handleGrandpaPurchase);
  api.onCustomEvent("npc-dialogue:line", timePipeAssignment);
  api.onCustomEvent("npc-dialogue:choice", handleBonzoChoice);
  api.onCustomEvent("npc-dialogue:choice", handleDwarfChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:line", nameDwarf);
  api.onCustomEvent("npc-dialogue:line", setChatHead);
  api.onNpcInteraction(handleDwarfInteraction);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);

  // Specific NPC hooks run before the generic ones (Farming's Pay handler, NpcDialogues Talk-to).
  api.onNpcInteraction("Bonzo", { "Talk-to": handleBonzoTalk, Pay: handleBonzoPay });
  api.onNpcInteraction("Fishing spot", { Bait: baitHemenster });

  api.onObjectInteraction("Vine", { Check: checkVine });
  api.onItemOnObject("Spade", "Vine", useSpadeOnVine);
  api.onObjectInteraction("Wall Pipe", { Search: searchWallPipe });
  api.onItemOnObject(useItemOnWallPipe);
  api.onObjectRoute(routeWallPipe);
  api.onItemOnNpc(itemOnDwarfWithTrophy);
  api.onCustomEvent("door:toggle", handleHemensterGateToggle);
  api.onCustomEvent("ladders:climb", blockTunnelClimb);
};
