/** Prince Ali Rescue. Capture evidence: docs/f2p-coastal-parity.md. */
module.exports = function registerPrinceAliRescueQuest(api) {
  const { ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, Location, GameObject, Animation, Skill, Task, TaskManager, StatementDialogue, Item } = api.core;
  const { registerQuest, startTranscript, questStartMessage, questNamed } = require("../QuestRuntime");
  const { journalLines } = require("../princealirescue/Journal.PrinceAliRescue");
  const { createExchanges } = require("../princealirescue/Exchange.PrinceAliRescue");

  const VARP_PRINCE_ALI_RESCUE = 273;
  const STAGE_STARTED = 10;
  const STAGE_SPOKEN_TO_OSMAN = 20;
  const STAGE_KEY_MADE = 21;
  const STAGE_KEY_CLAIMED = 22;
  const STAGE_PREPARATION_COMPLETE = 30;
  const STAGE_FIRST_BEER = 31;
  const STAGE_GUARD_DRUNK = 40;
  const PRISON_GATE_ID = ObjectIdentifiers.PRISON_GATE_5;
  const CELL_TILE = new Location(3123, 3243, 0);
  const STAGE_KELI_TIED = 50;
  const STAGE_PRINCE_SAVED = 100;
  const STAGE_COMPLETE = 110;
  /** Set once Leela's first-visit conversation has played, so later stage-20 visits take her return lines. */
  const LEELA_MET_ATTRIBUTE = "prince-ali-rescue:leela-met";

  const HASSAN_NPC_ID = NpcIdentifiers.CHANCELLOR_HASSAN;
  /**
   * Ids the plugin has always recognised that are absent from the generated
   * NpcIdentifiers enum (older cache variants).
   */
  const OSMAN_LEGACY_NPC_ID = 6165;
  const AGGIE_LEGACY_NPC_ID = 4284;
  const JOE_LEGACY_NPC_ID = 4275;
  const LADY_KELI_LEGACY_NPC_ID = 4281;
  const PRINCE_ALI_LEGACY_NPC_ID = 4282;

  const OSMAN_NPC_IDS = new Set([NpcIdentifiers.OSMAN_9, OSMAN_LEGACY_NPC_ID]);
  const LEELA_NPC_ID = NpcIdentifiers.LEELA;
  const NED_NPC_ID = NpcIdentifiers.NED;
  const AGGIE_NPC_IDS = new Set([NpcIdentifiers.AGGIE, NpcIdentifiers.AGGIE_2, AGGIE_LEGACY_NPC_ID]);
  const JOE_NPC_IDS = new Set([NpcIdentifiers.JOE_5, JOE_LEGACY_NPC_ID]);
  const LADY_KELI_NPC_IDS = new Set([NpcIdentifiers.LADY_KELI, LADY_KELI_LEGACY_NPC_ID]);
  const PRINCE_ALI_NPC_IDS = new Set([
    NpcIdentifiers.PRINCE_ALI,
    NpcIdentifiers.PRINCE_ALI_2,
    PRINCE_ALI_LEGACY_NPC_ID,
  ]);

  const QUEST_NPC_IDS = new Set([
    HASSAN_NPC_ID,
    ...OSMAN_NPC_IDS,
    LEELA_NPC_ID,
    NED_NPC_ID,
    ...AGGIE_NPC_IDS,
    ...LADY_KELI_NPC_IDS,
    ...JOE_NPC_IDS,
    ...PRINCE_ALI_NPC_IDS,
  ]);

  const COINS_ITEM_ID = ItemIdentifiers.COINS;
  const JUG_OF_WATER_ITEM_ID = ItemIdentifiers.JUG_OF_WATER;
  const BUCKET_OF_WATER_ITEM_ID = ItemIdentifiers.BUCKET_OF_WATER;
  const POT_OF_FLOUR_ITEM_ID = ItemIdentifiers.POT_OF_FLOUR;
  const ASHES_ITEM_ID = ItemIdentifiers.ASHES;
  const REDBERRIES_ITEM_ID = ItemIdentifiers.REDBERRIES;
  const YELLOW_DYE_ITEM_ID = ItemIdentifiers.YELLOW_DYE;
  const BALL_OF_WOOL_ITEM_ID = ItemIdentifiers.BALL_OF_WOOL;
  const SOFT_CLAY_ITEM_ID = ItemIdentifiers.SOFT_CLAY;
  const BRONZE_BAR_ITEM_ID = ItemIdentifiers.BRONZE_BAR;
  const BEER_ITEM_ID = ItemIdentifiers.BEER;
  const ROPE_ITEM_ID = ItemIdentifiers.ROPE;
  const PINK_SKIRT_ITEM_ID = ItemIdentifiers.PINK_SKIRT;
  const BRONZE_KEY_ITEM_ID = ItemIdentifiers.BRONZE_KEY;
  // Cache names both wigs "Wig"; keep the readable quest aliases.
  const BLONDE_WIG_ITEM_ID = ItemIdentifiers.WIG;
  const GREY_WIG_ITEM_ID = ItemIdentifiers.WIG_2;
  const KEY_PRINT_ITEM_ID = ItemIdentifiers.KEY_PRINT;
  const SKIN_PASTE_ITEM_ID = ItemIdentifiers.PASTE;

  const KEY_REPLACEMENT_COST = 15;
  /** With each of Joe's two item boxes (f5089c30 t3535, 46bc97e1 t21859 and t21875, 04a1ebe9 t9240 and t9261). */
  const BEER_SOUND_ID = 2401;
  /** human_furnace: played as Smelt makes the key (rev 242 capture). */
  const FURNACE_ANIMATION_ID = 899;
  /** With the animation, for Smelt (f5089c30 t3437) and for Use (011907e1 t1069, 02f343d4 t1238). */
  const FURNACE_SOUND_ID = 2725;

  /** Quest transcript step ids whose action we execute. */
  const LEELA_GIVES_KEY = "NVdPNU";
  const LEELA_GIVES_REPLACEMENT_KEY = "QWXeY9";
  const OSMAN_TAKES_IMPRINT = "3VGxE9";
  // The wig hand-over is found by its own box text: Prince Ali Rescue's Ned page, his post-quest page and the
  // Dragon Slayer I pages that offer the request are copies of one conversation, and each copy's step id changes
  // whenever the data is regenerated.
  const NED_GIVES_WIG_TEXT = "Ned gives you a pretty good wig.";
  const AGGIE_TAKES_INGREDIENTS = "NxwQUL";
  const AGGIE_GIVES_PASTE = "pJjbEz";
  const KELI_SHOWS_KEY = "y-zvZE";
  const KELI_TAKES_IMPRINT = "yhHGpM";
  const KELI_TIED_UP = "aw4xu7";
  const JOE_TAKES_ONE_BEER = "TDhBVe";
  const JOE_TAKES_TWO_BEERS = "KxLvNg";
  const PRINCE_ESCAPES = "WQdAq1";
  const HASSAN_COMPLETES = "ctDkjC";

  const PAR = (variant) => ({ page: "Prince Ali Rescue", variant });
  const PAR_HIST = (variant) => ({ page: "Prince Ali Rescue/Historical", variant });

  let quest;
  const accepted = new WeakSet();
  const pastePending = new WeakSet();
  const { exchange, cancel: cancelExchange } = createExchanges({ Task, TaskManager, stageOf: (player) => quest.getStage(player) });

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const waterItem = (player) =>
    held(player, BUCKET_OF_WATER_ITEM_ID)
      ? BUCKET_OF_WATER_ITEM_ID
      : held(player, JUG_OF_WATER_ITEM_ID)
        ? JUG_OF_WATER_ITEM_ID
        : undefined;
  const hasPasteIngredients = (player) =>
    waterItem(player) !== undefined &&
    held(player, ASHES_ITEM_ID) &&
    held(player, POT_OF_FLOUR_ITEM_ID) &&
    held(player, REDBERRIES_ITEM_ID);
  const hasDisguise = (player) =>
    held(player, BLONDE_WIG_ITEM_ID) &&
    held(player, PINK_SKIRT_ITEM_ID) &&
    held(player, SKIN_PASTE_ITEM_ID);
  const readyForRescue = (player) => hasDisguise(player) && held(player, BRONZE_KEY_ITEM_ID) && held(player, ROPE_ITEM_ID);

  function buildJournal(player, questHandle) {
    return journalLines({
      stage: questHandle.getStage(player),
      leela: Boolean(player.getAttribute(LEELA_MET_ATTRIBUTE)),
      disguise: hasDisguise(player),
      key: held(player, BRONZE_KEY_ITEM_ID),
    });
  }

  function hassanVariant(stage) {
    if (stage >= STAGE_COMPLETE) {
      return { page: "Chancellor Hassan", variant: "standard-dialogue-after-completing-prince-ali-rescue" };
    }
    if (stage >= STAGE_PRINCE_SAVED) return PAR("prince-ali-rescued-talking-to-chancellor-hassan");
    if (stage >= STAGE_SPOKEN_TO_OSMAN) return PAR("starting-out-talking-to-chancellor-hassan-talking-to-him-after-meeting-osman");
    if (stage >= STAGE_STARTED) return PAR("starting-out-talking-to-chancellor-hassan-talking-to-him-again-before-meeting-osman");
    return PAR("starting-out-talking-to-chancellor-hassan");
  }

  function osmanVariant(stage) {
    // "Prince Ali is safe once more. Chancellor Hassan has your payment." is the
    // pre-reward line. Once the reward is claimed the transcript's post-quest line
    // takes over, as Contact.Quest.js does for Osman after Contact!.
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-prince-ali-rescue";
    if (stage >= STAGE_PRINCE_SAVED) return PAR("prince-ali-rescued-talking-to-osman");
    if (stage === STAGE_STARTED) return PAR("starting-out-talking-to-osman");
    if (stage >= STAGE_SPOKEN_TO_OSMAN && stage < STAGE_PREPARATION_COMPLETE) {
      return PAR("starting-out-talking-to-osman-talking-to-osman-again");
    }
    return null;
  }

  function leelaVariant(player, stage) {
    // Once the reward is claimed her own post-quest line takes over, as Osman's and Hassan's do;
    // the prince-ali-rescued variant is the moment-of-rescue talk only.
    if (stage >= STAGE_COMPLETE) {
      return { page: "Leela", variant: "standard-dialogue-after-the-completion-of-prince-ali-rescue" };
    }
    if (stage >= STAGE_PRINCE_SAVED) return PAR("prince-ali-rescued-talking-to-leela");
    // Wiki: the first visit explains the plan; coming back asks "Do you have everything needed yet?".
    if (stage === STAGE_SPOKEN_TO_OSMAN) {
      if (!player.getAttribute(LEELA_MET_ATTRIBUTE)) return PAR("starting-out-talking-to-leela");
      if (readyForRescue(player)) return PAR("preparations-for-rescue-talking-to-leela-after-having-all-the-required-items");
      return PAR("starting-out-talking-to-leela-talking-to-leela-again");
    }
    if (stage > STAGE_SPOKEN_TO_OSMAN && stage < STAGE_PREPARATION_COMPLETE && readyForRescue(player)) {
      return PAR("preparations-for-rescue-talking-to-leela-after-having-all-the-required-items");
    }
    if (stage >= STAGE_KEY_CLAIMED) {
      if (!held(player, BRONZE_KEY_ITEM_ID)) {
        return PAR(
          "preparations-for-rescue-talking-to-leela-after-having-all-the-required-items-talking-to-leela-again-if-the-player-lost-the-key"
        );
      }
      if (stage < STAGE_PREPARATION_COMPLETE && hasDisguise(player)) {
        return PAR("preparations-for-rescue-talking-to-leela-after-having-all-the-required-items");
      }
      if (stage === STAGE_PREPARATION_COMPLETE) {
        return PAR("executing-the-rescue-talking-to-leela-again-after-speaking-to-joe");
      }
      if (stage === STAGE_GUARD_DRUNK || stage === STAGE_KELI_TIED) {
        return PAR("executing-the-rescue-talking-to-leela-once-joe-is-drunk");
      }
      return PAR("starting-out-talking-to-leela-talking-to-leela-again");
    }
    if (stage === STAGE_KEY_MADE) {
      return PAR_HIST("preparations-for-rescue-talking-to-leela-after-having-all-the-required-items");
    }
    if (stage >= STAGE_SPOKEN_TO_OSMAN) return PAR("starting-out-talking-to-leela");
    return null;
  }

  function nedVariant(player, stage) {
    const active = stage >= STAGE_SPOKEN_TO_OSMAN && stage < STAGE_PRINCE_SAVED;
    if (active && !held(player, GREY_WIG_ITEM_ID) && !held(player, BLONDE_WIG_ITEM_ID)) {
      return PAR("preparations-for-rescue-talking-to-ned");
    }
    return null;
  }

  function aggieVariant(player, stage) {
    const active = stage >= STAGE_SPOKEN_TO_OSMAN && stage < STAGE_PRINCE_SAVED;
    if (active && !held(player, SKIN_PASTE_ITEM_ID)) return PAR("preparations-for-rescue-talking-to-aggie");
    return null;
  }

  function keliVariant(stage) {
    if (stage >= STAGE_PRINCE_SAVED) return null;
    if (stage >= STAGE_GUARD_DRUNK) return PAR("executing-the-rescue-dealing-with-lady-keli");
    if (stage >= STAGE_SPOKEN_TO_OSMAN) return PAR("preparations-for-rescue-talking-to-lady-keli");
    return null;
  }

  function joeVariant(stage) {
    if (stage >= STAGE_PRINCE_SAVED) return PAR("executing-the-rescue-talking-to-joe-after-prince-ali-s-escape");
    if (stage === STAGE_GUARD_DRUNK || stage === STAGE_KELI_TIED) {
      return PAR("executing-the-rescue-talking-to-joe-talking-to-joe-once-he-is-drunk");
    }
    if (stage === STAGE_PREPARATION_COMPLETE || stage === STAGE_FIRST_BEER) return PAR("executing-the-rescue-talking-to-joe");
    if (stage >= STAGE_SPOKEN_TO_OSMAN) return PAR("preparations-for-rescue-talking-to-joe");
    return null;
  }

  function princeVariant(stage) {
    if (stage >= STAGE_PRINCE_SAVED) return PAR("prince-ali-rescued-talking-to-prince-ali");
    return PAR("executing-the-rescue-talking-to-prince-ali");
  }

  function reward(player) {
    // Live: Hassan takes the bronze key in the same update as the payment, so a
    // full bag's freed slot takes the coins. Coins merge with an existing stack;
    // a full bag with no coin stack keeps the 700-coin reward as a ground drop.
    if (held(player, BRONZE_KEY_ITEM_ID)) player.getInventory().deleteNumber(BRONZE_KEY_ITEM_ID, 1);
    player.getInventory().forceAdd(player, new Item(COINS_ITEM_ID, 700));
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === HASSAN_NPC_ID) return hassanVariant(stage);
    if (OSMAN_NPC_IDS.has(npcId)) return osmanVariant(stage);
    if (npcId === LEELA_NPC_ID) return leelaVariant(player, stage);
    if (npcId === NED_NPC_ID) return nedVariant(player, stage);
    if (AGGIE_NPC_IDS.has(npcId)) return aggieVariant(player, stage);
    if (LADY_KELI_NPC_IDS.has(npcId)) return keliVariant(stage);
    if (JOE_NPC_IDS.has(npcId)) return joeVariant(stage);
    if (PRINCE_ALI_NPC_IDS.has(npcId)) return princeVariant(stage);
    // From the rescue on, the gate guard waves the player through for free (the toll
    // gate's own dialogue choice matches); Talk-to plays the after-quest variant too.
    if ((npcId === NpcIdentifiers.BORDER_GUARD || npcId === NpcIdentifiers.BORDER_GUARD_2)
      && stage >= STAGE_PRINCE_SAVED) {
      return { page: "Border Guard", variant: "after-completing-prince-ali-rescue-quest" };
    }
    return null;
  }

  function answerCondition({ npcId, player, text }) {
    const value = String(text).toLowerCase();
    const stage = quest.getStage(player);

    // Ned's menus offer the wig request only while this quest still needs it (rsprox 900240).
    if (value.includes("needs a wig for prince ali rescue")) return npcId === NED_NPC_ID && nedVariant(player, stage) !== null;

    if (OSMAN_NPC_IDS.has(npcId)) {
      if (value.includes("has the key imprint but no bronze bar")) {
        return held(player, KEY_PRINT_ITEM_ID) && !held(player, BRONZE_BAR_ITEM_ID);
      }
      if (value.includes("has the key imprint and a bronze bar")) {
        return held(player, KEY_PRINT_ITEM_ID) && held(player, BRONZE_BAR_ITEM_ID);
      }
      if (value.includes("has not acquired the key imprint")) return !held(player, KEY_PRINT_ITEM_ID);
      return null;
    }

    if (npcId === LEELA_NPC_ID) {
      if (value.includes("hasn't obtained the key print yet")) return !held(player, KEY_PRINT_ITEM_ID);
      if (value.includes("has the key print in their inventory")) return held(player, KEY_PRINT_ITEM_ID);
      if (value.includes("does not have 15 coins")) return !held(player, COINS_ITEM_ID, KEY_REPLACEMENT_COST);
      if (value.includes("has 15 coins")) return held(player, COINS_ITEM_ID, KEY_REPLACEMENT_COST);
      if (value.includes("has the disguise, the key and a rope")) return readyForRescue(player);
      return null;
    }

    if (npcId === NED_NPC_ID) {
      if (value.includes("doesn't have 15 coins")) return !held(player, COINS_ITEM_ID, 15);
      if (value.includes("has 15 coins")) return held(player, COINS_ITEM_ID, 15);
      if (value.includes("does not have 4 balls of wool")) return !held(player, BALL_OF_WOOL_ITEM_ID, 4);
      if (value.includes("has 4 balls of wool")) return held(player, BALL_OF_WOOL_ITEM_ID, 4);
      if (value.includes("has not completed the the fremennik isles")) return !questNamed("The Fremennik Isles")?.isComplete(player);
      if (value.includes("has completed the the fremennik isles")) return questNamed("The Fremennik Isles")?.isComplete(player) === true;
      if (value.includes("does not have three balls of wool")) return !held(player, BALL_OF_WOOL_ITEM_ID, 3);
      if (value.includes("has three balls of wool")) return held(player, BALL_OF_WOOL_ITEM_ID, 3);
      return null;
    }

    if (AGGIE_NPC_IDS.has(npcId)) {
      if (value.includes("does not have all the required items")) return !hasPasteIngredients(player);
      if (value.includes("has all the required items")) return hasPasteIngredients(player);
      // Aggie's own dye dialogue is AggieDyes.plugin.js's.
      return null;
    }

    if (LADY_KELI_NPC_IDS.has(npcId)) {
      if (value.includes("doesn't have soft clay or already has the key print")) {
        return !held(player, SOFT_CLAY_ITEM_ID) || held(player, KEY_PRINT_ITEM_ID);
      }
      if (value.includes("if the player is not ready")) {
        return stage < STAGE_GUARD_DRUNK || (stage < STAGE_KELI_TIED && !held(player, ROPE_ITEM_ID));
      }
      if (value.includes("used rope on lady keli")) return stage >= STAGE_KELI_TIED;
      if (value.includes("is ready and talks to lady keli")) {
        return stage >= STAGE_GUARD_DRUNK && stage < STAGE_KELI_TIED && held(player, ROPE_ITEM_ID);
      }
      return null;
    }

    if (JOE_NPC_IDS.has(npcId)) {
      if (value.includes("has less than three beers")) return !held(player, BEER_ITEM_ID, 2);
      if (value.includes("has two more beers")) return held(player, BEER_ITEM_ID, 2);
      return null;
    }

    if (PRINCE_ALI_NPC_IDS.has(npcId)) {
      const ready = stage >= STAGE_KELI_TIED && stage < STAGE_PRINCE_SAVED && hasDisguise(player) && held(player, BRONZE_KEY_ITEM_ID);
      if (value.includes("does not have a complete disguise and key")) return !ready;
      if (value.includes("has a complete disguise and key")) return ready;
      return null;
    }

    return null;
  }

  // "Yes." on "Start the Prince Ali Rescue quest?" carries this slug.
  function handleStartHook({ player, hook }) {
    if (hook !== "quest:prince-ali-rescue:start") return;
    if (quest.getStage(player) >= STAGE_STARTED) return;
    accepted.add(player);
  }

  function handleLine(event) {
    const { player, npcId } = event;
    const line = String(event.text ?? "");
    const postQuestOsmanLine = OSMAN_NPC_IDS.has(npcId)
      && line.startsWith("Well done. A great rescue.")
      && quest.getStage(player) >= STAGE_COMPLETE;
    if (postQuestOsmanLine) {
      const status = { player, asked: false };
      api.emitCustomEvent("sorceress-s-garden:osman-help-status", status);
      if (!status.asked) {
        event.after = () => openOsmanGardenHelpMenu(player, npcId, event.npc);
      }
    }
    if (npcId === HASSAN_NPC_ID && line.startsWith("You'll find our Spymaster")) event.before = () => {
      if (!accepted.has(player) || quest.getStage(player) !== 0) return;
      accepted.delete(player);
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, "Prince Ali Rescue"));
    };
    if (OSMAN_NPC_IDS.has(npcId) && line.startsWith("Sounds like I should head on over")) event.before = () => {
      if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_SPOKEN_TO_OSMAN);
    };
    // The plan has been told once Leela confirms the summary. Line events fire while the chain is
    // built, so the marker waits for `before` (the line being reached); closing earlier replays it.
    if (npcId === LEELA_NPC_ID && line.startsWith("I'd say that's a good summary.")) event.before = () => {
      if (quest.getStage(player) >= STAGE_SPOKEN_TO_OSMAN) player.setAttribute(LEELA_MET_ATTRIBUTE, true);
    };
    if (npcId === LEELA_NPC_ID && line.startsWith("Good work. Now, before breaking the Prince out")) event.before = () => {
      const stage = quest.getStage(player);
      if (stage >= STAGE_SPOKEN_TO_OSMAN && stage < STAGE_PREPARATION_COMPLETE && readyForRescue(player)) quest.setStage(player, STAGE_PREPARATION_COMPLETE);
    };
  }

  function startOsmanGardenDialogue(steps) {
    const sqirkTopic = steps.find((step) => step.type === "choice")?.options?.find(
      (option) => option.text === "I'd like to talk about sq'irks."
    );
    return sqirkTopic?.steps ?? [];
  }

  function openOsmanGardenHelpMenu(player, npcId, npc) {
    const { DialogueChainBuilder, OptionDialogue } = api.core;
    const menu = new OptionDialogue(0, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) !== 1) return;
        api.emitCustomEvent("sorceress-s-garden:osman-helped", { player });
        startTranscript(
          api,
          player,
          npcId,
          "Osman",
          "sorceress-s-garden-related-dialogue",
          startOsmanGardenDialogue,
          npc
        );
      },
    }, "Is there anything I can help you with?");
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(menu));
  }

  function leave({ player }) {
    cancelExchange(player);
    pastePending.delete(player);
    accepted.delete(player);
  }

  function later(player, ticks, action) {
    const task = new Task(ticks, player, false);
    task.execute = () => { task.stop(); if (player.isRegistered?.() !== false) action(); };
    TaskManager.submit(task);
  }

  function handleAction(event) {
    if (!QUEST_NPC_IDS.has(event.npcId)) return;
    const { player, stepId, npcId } = event;

    // Prose "missing"/"unavailable" markers in the mixed transcript would
    // otherwise abort the branch; skip past them.
    const type = event.step?.type;
    if (type === "missing" || type === "unavailable") {
      event.handled = true;
      event.end = false;
      return;
    }

    if (stepId === LEELA_GIVES_KEY) {
      if (quest.getStage(player) !== STAGE_KEY_MADE) return;
      if (player.getInventory().isFull()) {
        player.sendMessage("You need a free inventory space for the key.");
        event.handled = true;
        event.end = false;
        return;
      }
      player.getInventory().adds(BRONZE_KEY_ITEM_ID, 1);
      quest.setStage(player, STAGE_KEY_CLAIMED);
      event.box = { statement: true };
      event.end = false;
      return;
    }

    if (stepId === LEELA_GIVES_REPLACEMENT_KEY) {
      const inventory = player.getInventory();
      const stage = quest.getStage(player);
      if (stage < STAGE_KEY_CLAIMED || stage >= STAGE_PRINCE_SAVED || held(player, BRONZE_KEY_ITEM_ID)
        || !held(player, COINS_ITEM_ID, KEY_REPLACEMENT_COST)) {
        event.handled = true;
        event.end = true;
        return;
      }
      // Spending the last 15 coins frees a slot even in a full pack.
      if (inventory.isFull() && inventory.getAmount(COINS_ITEM_ID) > KEY_REPLACEMENT_COST) {
        player.sendMessage("You need a free inventory space for the key.");
        event.handled = true;
        event.end = true;
        return;
      }
      inventory.deleteNumber(COINS_ITEM_ID, KEY_REPLACEMENT_COST);
      inventory.adds(BRONZE_KEY_ITEM_ID, 1);
      event.box = { statement: true };
      event.end = false;
      return;
    }

    if (stepId === OSMAN_TAKES_IMPRINT) {
      if (!held(player, KEY_PRINT_ITEM_ID) || !held(player, BRONZE_BAR_ITEM_ID)) return;
      player.getInventory().deleteNumber(KEY_PRINT_ITEM_ID, 1);
      player.getInventory().deleteNumber(BRONZE_BAR_ITEM_ID, 1);
      quest.setStage(player, STAGE_KEY_MADE);
      event.box = { statement: true };
      event.end = false;
      return;
    }

    if (npcId === NED_NPC_ID && (stepId === "T0Ll6J" || stepId === "iAbPH4" || stepId === "pCcGIe")) {
      const currency = stepId === "pCcGIe" ? BALL_OF_WOOL_ITEM_ID : COINS_ITEM_ID;
      const amount = stepId === "pCcGIe" ? 4 : 15;
      const inventory = player.getInventory();
      if (!held(player, currency, amount) || (inventory.isFull() && currency === COINS_ITEM_ID && inventory.getAmount(currency) > amount)) {
        event.handled = true; event.end = true; return;
      }
      inventory.deleteNumber(currency, amount);
      inventory.adds(ROPE_ITEM_ID, 1);
      // Recorded (rsprox 1718 t8378/8379): the task lands once the wool-for-rope box is continued.
      if (currency === BALL_OF_WOOL_ITEM_ID) event.after = () => api.emitCustomEvent("league:complete-task", { player, id: "have-ned-make-you-some-rope" });
      event.box = { statement: true };
      return;
    }

    if (npcId === NED_NPC_ID && event.text === NED_GIVES_WIG_TEXT) {
      if (!held(player, BALL_OF_WOOL_ITEM_ID, 3) || !nedVariant(player, quest.getStage(player))) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(BALL_OF_WOOL_ITEM_ID, 3);
      player.getInventory().adds(GREY_WIG_ITEM_ID, 1);
      // f5089c30 t3121: the grey wig beside Ned's message.
      event.box = { items: [GREY_WIG_ITEM_ID] };
      event.end = false;
      return;
    }

    if (stepId === AGGIE_TAKES_INGREDIENTS) {
      if (!hasPasteIngredients(player)) { event.handled = true; event.end = true; return; }
      pastePending.add(player);
      event.text = event.text.replace("Aggie. She", "Aggie.<br>She").replace("mutters some", "mutters<br>some");
      event.box = { items: [REDBERRIES_ITEM_ID, POT_OF_FLOUR_ITEM_ID] };
      return;
    }
    if (stepId === AGGIE_GIVES_PASTE) {
      if (!pastePending.has(player) || !hasPasteIngredients(player)) { event.handled = true; event.end = true; return; }
      pastePending.delete(player);
      for (const item of [waterItem(player), ASHES_ITEM_ID, POT_OF_FLOUR_ITEM_ID, REDBERRIES_ITEM_ID]) player.getInventory().deleteNumber(item, 1);
      player.getInventory().adds(SKIN_PASTE_ITEM_ID, 1);
      event.box = { items: [SKIN_PASTE_ITEM_ID] };
      return;
    }

    // Keli only shows the original (f5089c30 t3359). The player
    // receives the print at t3375, after asking to touch the key.
    if (stepId === KELI_SHOWS_KEY && LADY_KELI_NPC_IDS.has(npcId)) {
      event.box = { items: [BRONZE_KEY_ITEM_ID] };
      event.end = false;
      return;
    }

    if (stepId === KELI_TAKES_IMPRINT && LADY_KELI_NPC_IDS.has(npcId)) {
      const stage = quest.getStage(player);
      if (stage < STAGE_SPOKEN_TO_OSMAN || stage >= STAGE_GUARD_DRUNK
        || !held(player, SOFT_CLAY_ITEM_ID) || held(player, KEY_PRINT_ITEM_ID)) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(SOFT_CLAY_ITEM_ID, 1);
      player.getInventory().adds(KEY_PRINT_ITEM_ID, 1);
      event.text = event.text?.replace("using your", "using<br>your");
      event.box = { items: [KEY_PRINT_ITEM_ID] };
      event.end = false;
      return;
    }

    if (stepId === KELI_TIED_UP) {
      if (!tieKeli(player)) { event.handled = true; return; }
      event.box = { statement: true };
      return;
    }

    // f5089c30 t3535 and t3557: one beer beside the first
    // handover, then one on either side of the second.
    if (stepId === JOE_TAKES_ONE_BEER && JOE_NPC_IDS.has(npcId)) {
      const stage = quest.getStage(player);
      if (stage !== STAGE_PREPARATION_COMPLETE && stage !== STAGE_FIRST_BEER) {
        event.handled = true;
        event.end = true;
        return;
      }
      if (!held(player, BEER_ITEM_ID)) {
        player.sendMessage("It seems you don't have any beer.");
        event.handled = true;
        event.end = false;
        return;
      }
      player.getInventory().deleteNumber(BEER_ITEM_ID, 1);
      if (stage === STAGE_PREPARATION_COMPLETE) quest.setStage(player, STAGE_FIRST_BEER);
      player.getPacketSender().sendSound(BEER_SOUND_ID, 1, 0);
      event.box = { items: [BEER_ITEM_ID] };
      event.end = false;
      return;
    }

    if (stepId === JOE_TAKES_TWO_BEERS && JOE_NPC_IDS.has(npcId)) {
      if (quest.getStage(player) !== STAGE_FIRST_BEER || !held(player, BEER_ITEM_ID, 2)) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(BEER_ITEM_ID, 2);
      quest.setStage(player, STAGE_GUARD_DRUNK);
      event.text = event.text?.replace("a sip of one", "a sip<br>of one");
      player.getPacketSender().sendSound(BEER_SOUND_ID, 1, 0);
      event.box = { items: [BEER_ITEM_ID, BEER_ITEM_ID] };
      event.end = false;
      return;
    }

    // The statement comes first; the disguise and the stage follow three ticks later (f5089c30 3616-3619).
    if (stepId === PRINCE_ESCAPES) {
      if (quest.getStage(player) !== STAGE_KELI_TIED) return;
      if (!held(player, BRONZE_KEY_ITEM_ID) || !hasDisguise(player)) return;
      const disguise = [BLONDE_WIG_ITEM_ID, PINK_SKIRT_ITEM_ID, SKIN_PASTE_ITEM_ID];
      if (!exchange(player, 3, [...disguise, BRONZE_KEY_ITEM_ID], inventory => {
        for (const id of disguise) inventory.deleteNumber(id, 1);
        quest.setStage(player, STAGE_PRINCE_SAVED);
      })) {
        event.handled = true;
        return;
      }
      event.box = { statement: true };
      event.end = false;
      return;
    }

    if (stepId === HASSAN_COMPLETES) {
      if (quest.getStage(player) >= STAGE_PRINCE_SAVED && !quest.isComplete(player)) {
        quest.complete(player);
      }
      event.handled = true;
      event.end = true;
    }
  }

  // Grey wig + yellow dye -> blonde wig.
  function handleItemOnItem(event) {
    const { usedItemId, usedWithItemId } = event;
    const pairs =
      (usedItemId === YELLOW_DYE_ITEM_ID && usedWithItemId === GREY_WIG_ITEM_ID) ||
      (usedItemId === GREY_WIG_ITEM_ID && usedWithItemId === YELLOW_DYE_ITEM_ID);
    if (!pairs) return;
    const inventory = event.player.getInventory();
    if (inventory.get(event.usedItemSlot)?.getId() !== usedItemId ||
        inventory.get(event.usedWithItemSlot)?.getId() !== usedWithItemId) return;
    inventory.deleteAtSlot(event.usedItemSlot, 1);
    inventory.deleteAtSlot(event.usedWithItemSlot, 1);
    inventory.adds(BLONDE_WIG_ITEM_ID, 1);
    event.player.sendMessage("You dye the wig blonde.");
    event.handled = true;
  }

  // Simple item-on-NPC shortcuts (mirror the reference registrations).
  function handleItemOnNpc(event) {
    const npcId = event.npcId ?? event.target?.getId?.();
    const stage = quest.getStage(event.player);
    const inventory = event.player.getInventory();

    if (OSMAN_NPC_IDS.has(npcId) && stage === STAGE_SPOKEN_TO_OSMAN) {
      const itemId = event.itemId;
      if (itemId !== KEY_PRINT_ITEM_ID && itemId !== BRONZE_BAR_ITEM_ID) return;
      if (held(event.player, KEY_PRINT_ITEM_ID) && held(event.player, BRONZE_BAR_ITEM_ID)) {
        inventory.deleteNumber(KEY_PRINT_ITEM_ID, 1);
        inventory.deleteNumber(BRONZE_BAR_ITEM_ID, 1);
        quest.setStage(event.player, STAGE_KEY_MADE);
        event.player.sendMessage("Osman takes the key imprint and the bronze bar.");
      } else {
        event.player.sendMessage("Osman needs both the key imprint and a bronze bar.");
      }
      event.handled = true;
      return;
    }

    if (AGGIE_NPC_IDS.has(npcId) && stage >= STAGE_SPOKEN_TO_OSMAN && stage < STAGE_PRINCE_SAVED) {
      if (![JUG_OF_WATER_ITEM_ID, BUCKET_OF_WATER_ITEM_ID, ASHES_ITEM_ID, POT_OF_FLOUR_ITEM_ID, REDBERRIES_ITEM_ID].includes(event.itemId)) return;
      if (!hasPasteIngredients(event.player)) {
        event.player.sendMessage("Aggie needs ash, flour, water and redberries to make skin paste.");
        event.handled = true;
        return;
      }
      inventory.deleteNumber(waterItem(event.player), 1);
      inventory.deleteNumber(ASHES_ITEM_ID, 1);
      inventory.deleteNumber(POT_OF_FLOUR_ITEM_ID, 1);
      inventory.deleteNumber(REDBERRIES_ITEM_ID, 1);
      inventory.adds(SKIN_PASTE_ITEM_ID, 1);
      event.player.sendMessage("Aggie mixes you some skin paste.");
      event.handled = true;
      return;
    }

    if (JOE_NPC_IDS.has(npcId) && event.itemId === BEER_ITEM_ID && (stage === STAGE_PREPARATION_COMPLETE || stage === STAGE_FIRST_BEER)) {
      event.handled = true;
      startTranscript(api, event.player, npcId, "Prince Ali Rescue", "executing-the-rescue-talking-to-joe");
    }
    if (LADY_KELI_NPC_IDS.has(npcId) && event.itemId === ROPE_ITEM_ID) {
      event.handled = true;
      if (stage !== STAGE_GUARD_DRUNK || !held(event.player, ROPE_ITEM_ID)) {
        StatementDialogue.send(event.player, "You cannot tie Keli up until you have all equipment and disabled the guard!");
        return;
      }
      if (tieKeli(event.player, event.slot)) StatementDialogue.send(event.player, "You overpower Keli, tie her up, and put her in a cupboard.");
    }
    if (PRINCE_ALI_NPC_IDS.has(npcId) && stage === STAGE_KELI_TIED && [BLONDE_WIG_ITEM_ID, PINK_SKIRT_ITEM_ID, SKIN_PASTE_ITEM_ID].includes(event.itemId)) {
      event.handled = true;
      startTranscript(api, event.player, npcId, "Prince Ali Rescue", "executing-the-rescue-talking-to-prince-ali");
    }
  }

  /** The rope and the stage follow the statement by three ticks (f5089c30 3583-3586). */
  function tieKeli(player, slot) {
    if (quest.getStage(player) !== STAGE_GUARD_DRUNK) return false;
    return exchange(player, 3, [ROPE_ITEM_ID], inventory => {
      if (slot === undefined) inventory.deleteNumber(ROPE_ITEM_ID, 1);
      else inventory.deleteAtSlot(slot, 1);
      quest.setStage(player, STAGE_KELI_TIED);
    }, slot);
  }

  const isFurnace = (definition) => String(definition?.getName?.() ?? "").toLowerCase().includes("furnace");

  /** Live: the furnace animation, then the key and 2 Crafting XP a tick later, without a message. */
  function createKey(player, slotNow) {
    const started = exchange(player, 1, [KEY_PRINT_ITEM_ID, BRONZE_BAR_ITEM_ID], inventory => {
      if (!slotNow) inventory.deleteNumber(KEY_PRINT_ITEM_ID, 1);
      else inventory.deleteAtSlot(slotNow(), 1);
      inventory.deleteNumber(BRONZE_BAR_ITEM_ID, 1);
      inventory.adds(BRONZE_KEY_ITEM_ID, 1);
      player.getSkillManager().addExperiences(Skill.CRAFTING, 2);
    }, slotNow);
    if (!started) return;
    player.performAnimation(new Animation(FURNACE_ANIMATION_ID));
    player.getPacketSender().sendSound(FURNACE_SOUND_ID, 1, 0);
  }

  /**
   * A key print used on a furnace makes the key while it is still needed. Live asks first (rsprox.com
   * 011907e123d7459d82d33f4e76907333 t1063, 02f343d46534479c9c5e0da30d1b49c3 t1232); Smelt, below, does not.
   */
  function makeKey(event) {
    if (event.itemId !== KEY_PRINT_ITEM_ID || !isFurnace(event.definition ?? event.object?.getDefinition?.())) return;
    const stage = quest.getStage(event.player);
    if (!held(event.player, KEY_PRINT_ITEM_ID) || stage < STAGE_SPOKEN_TO_OSMAN || stage >= STAGE_PRINCE_SAVED) return;
    event.handled = true;
    if (!held(event.player, BRONZE_BAR_ITEM_ID)) { event.player.sendMessage("You need a bronze bar to make the key."); return; }
    // The walk-to check compares ids. The print used can have gone, or changed places with another, on the way.
    if (event.item && !event.player.getInventory().getItems().includes(event.item)) return;
    const { player, item } = event;
    api.sendMultiChatboxPrompt(player, "Create a key using the key print?", "Yes", () => {
      // The print may be dragged to another slot while the question is up, and while the furnace works.
      const slotNow = item ? () => player.getInventory().getItems().indexOf(item) : undefined;
      if (slotNow?.() === -1 || quest.getStage(player) !== stage) return;
      createKey(player, slotNow);
    }, "No", () => {});
  }

  /**
   * "Smelt" with the key print and a bronze bar makes the key before the smelting menu, while the
   * key is still needed: once the prince is out, Smelt is the furnace's own menu again.
   */
  function makeKeyOnSmelt(event) {
    // The object packet lowercases the option ("smelt").
    if (String(event.option ?? "").toLowerCase() !== "smelt" || !isFurnace(event.definition)) return;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_SPOKEN_TO_OSMAN || stage >= STAGE_PRINCE_SAVED) return;
    if (!held(player, KEY_PRINT_ITEM_ID) || !held(player, BRONZE_BAR_ITEM_ID)) return;
    event.handled = true;
    createKey(player);
  }

  function openCell(event) {
    if (event.objectId !== PRISON_GATE_ID) return;
    event.handled = true;
    const player = event.player, at = player.getLocation();
    if (at.getZ() !== 0 || !at.isWithinDistance(CELL_TILE, 2)) return;
    if (quest.getStage(player) < STAGE_KELI_TIED || !held(player, BRONZE_KEY_ITEM_ID)) { player.sendMessage("The gate is locked."); return; }
    const packet = player.getPacketSender();
    const open = new GameObject(1548, new Location(3123, 3244, 0), 0, 2, player.getPrivateArea());
    const closed = new GameObject(PRISON_GATE_ID, CELL_TILE, 0, 1, player.getPrivateArea());
    packet.sendObjectRemoval(closed).sendObject(open);
    player.moveTo(new Location(3123, at.getY() >= 3244 ? 3243 : 3244, 0));
    later(player, 2, () => packet.sendObjectRemoval(open).sendObject(closed));
  }

  function useKeyOnCell(event) {
    if (event.itemId === BRONZE_KEY_ITEM_ID) openCell(event);
  }

  function menuWarning(event) {
    if (event.npcId === HASSAN_NPC_ID && quest.getStage(event.player) === 0 && String(event.prompt).includes("Start") && event.player.getSkillManager().getCombatLevel() < 10) {
      event.warning = "Before starting this quest, be aware that your combat level is lower than the recommended level of 10.";
    }
  }

  // The 3 November 2026 update's quest XP (Wiki: Update:Quest Month Kick Off, TFA Tweaks & More),
  // paid on completion; held back for a completion not played through (experience: false).
  const COMPLETION_XP = [[api.core.Skill.SMITHING, 500, "Smithing"], [api.core.Skill.CRAFTING, 500, "Crafting"]];
  function grantCompletionXp(player, _quest, options = {}) {
    if (options.experience === false) return;
    for (const [skill, amount] of COMPLETION_XP) player.getSkillManager().addExperiences(skill, amount);
  }

  function rewardOnCompletion(player, completed, options) {
    reward(player, completed, options);
    grantCompletionXp(player, completed, options);
  }

  quest = registerQuest(api, {
    key: "prince_ali_rescue",
    name: "Prince Ali Rescue",
    varpId: VARP_PRINCE_ALI_RESCUE,
    varpValue: (stage) => stage === STAGE_KEY_MADE || stage === STAGE_KEY_CLAIMED ? STAGE_SPOKEN_TO_OSMAN : stage,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    scrollItemPosition: [75, 128],
    questPoints: 3,
    xpRewards: COMPLETION_XP.map(([skill, amount, label]) => ({ skillId: skill.getIndex(), amount, label })),
    scrollItemId: SKIN_PASTE_ITEM_ID,
    rewardItemLabel: "700 Coins",
    otherRewards: ["Free use of the", "Al Kharid Toll Gate"],
    buildJournal,
    journalAsSent: true,
    onReward: rewardOnCompletion,
  });

  /** A quest reset (::quest, stage 0) forgets Leela's first visit, so a restart hears the plan again. */
  function handleStageChanged(event) {
    if (event?.key !== "prince_ali_rescue" || !event.player) return;
    cancelExchange(event.player);
    if ((event.stage | 0) === 0) event.player.setAttribute(LEELA_MET_ATTRIBUTE, false);
  }

  api.onPlayerDisconnect?.(leave);
  api.onPlayerLogout?.(leave);
  api.persistAttribute(LEELA_MET_ATTRIBUTE, false);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", menuWarning);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject("Key print", "Furnace", makeKey, { noted: false });
  api.onBeforeObjectInteraction(makeKeyOnSmelt);
  api.onItemOnObject(useKeyOnCell);
  api.onObjectInteraction("Prison Gate", { Open: openCell });
};
