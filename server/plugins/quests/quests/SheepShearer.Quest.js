/**
 * Sheep Shearer.
 *
 * Words come from npc-dialogues.json ("Sheep Shearer" / "Fred the Farmer" /
 * "Sheep (penguins)" pages):
 *   stage 0            -> "Sheep Shearer" / "starting-off"
 *   in progress        -> "starting-off-with-regular-wool" | "handing-in-any-balls-of-wool"
 *                          | "starting-off-before-delivering-any-balls-of-wool"
 *                          | "after-interacting-with-the-the-thing" (saw The Thing)
 *                          | "finishing-up" (enough balls to hand in)
 *   complete           -> "Fred the Farmer" / "after-sheep-shearer"
 *
 * Wool collection follows the Wiki; fast-path handover and rewards follow rsprox 1718. The
 * journal, shearing, the final hand-in and the completion scroll follow rsprox 105335 (a whole
 * rev 240 run); partial hand-ins and The Thing follow the 2026-11-06 rev 242 capture
 * (docs/quests/sheep-shearer/README.md).
 */
module.exports = function registerSheepShearerQuest(api) {
  const { giveReward } = require("../QuestRuntime");
  const { Skill, Animation, ItemIdentifiers, NpcIdentifiers, TaskManager, CountdownTask } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");

  const FRED_THE_FARMER_NPC_ID = NpcIdentifiers.FRED_THE_FARMER;
  // The cache calls 731 "Sheep"; the plugin names it for "The Thing" (strange sheep).
  const STRANGE_SHEEP_NPC_ID = NpcIdentifiers.SHEEP;

  const VARP_SHEEP_SHEARER = 179;
  const STAGE_STARTED = 1;
  const STAGE_COMPLETE = 21;
  const TOTAL_BALLS_OF_WOOL = 20;

  const SHEARS_ITEM_ID = ItemIdentifiers.SHEARS;
  const WOOL_ITEM_ID = ItemIdentifiers.WOOL;
  const BALL_OF_WOOL_ITEM_ID = ItemIdentifiers.BALL_OF_WOOL;
  const COINS_ITEM_ID = ItemIdentifiers.COINS;
  /** obj crafting_icon_dummy: the Spinning Wheel map icon in Fred's object box (2026-11-06 capture). */
  const SPINNING_WHEEL_ICON_ITEM_ID = 7670;
  /** Chat heads of the player's lines to Fred, kept here so they don't change other talks' heads. */
  const PLAYER_CHATHEADS = require("../data/sheep-shearer-chatheads.json").player;

  const SHEAR_ANIMATION = new Animation(893);
  const THE_THING_SHEAR_ANIMATION = new Animation(3570);
  const SHEAR_SOUND = 761;
  const SHEAR_SOUND_DELAY = 10;
  const THE_THING_SHEAR_SOUND = 760;
  const THE_THING_ESCAPE_SOUND = 686;

  // Shearing (rsprox captures 1619, 1620, 1621, 3276): the wool, its message and the sheared
  // sheep come two ticks after the animation; The Thing (1620, 1718) rears up a tick after it
  // and gets away on the third.
  const SHEAR_DELAY_TICKS = 2;
  // The shorn sheep says "Baa!" the tick after it changes (rsprox 105335 and 105410).
  const SHORN_BAA_TICKS = 1;
  const THE_THING_REAR_TICKS = 1;
  const THE_THING_ESCAPE_TICKS = 3;
  // Wool grows back after 50 ticks, 100 in Zanaris, where a quarter of attempts fail (Wiki).
  const WOOL_REGROW_TICKS = 50;
  const ZANARIS_WOOL_REGROW_TICKS = 100;
  const ZANARIS_ESCAPE_CHANCE = 0.25;

  /**
   * The revision-241 shearable sheep, each mapped to the sheared npc of the same
   * wool colour. The pairs are the cache gamevals' matching SHEEPUNSHEERED and
   * SHEEPSHEERED names.
   */
  const SHEARED_SHEEP_BY_ID = new Map([
    [NpcIdentifiers.SHEEP_18, NpcIdentifiers.SHEEP_2],
    [NpcIdentifiers.SHEEP_19, NpcIdentifiers.SHEEP_4],
    [NpcIdentifiers.SHEEP_20, NpcIdentifiers.SHEEP_9],
    [NpcIdentifiers.SHEEP_21, NpcIdentifiers.SHEEP_10],
    [NpcIdentifiers.SHEEP_BALD_BLACK_HEAD, NpcIdentifiers.SHEEP_11],
    [NpcIdentifiers.SHEEP_3, NpcIdentifiers.SHEEP_12],
    [NpcIdentifiers.SHEEP_BALD_WHITE_HEAD, NpcIdentifiers.SHEEP_13],
    [NpcIdentifiers.SHEEP_5, NpcIdentifiers.SHEEP_14],
    [NpcIdentifiers.SHEEP_6, NpcIdentifiers.SHEEP_15],
    [NpcIdentifiers.SHEEP_7, NpcIdentifiers.SHEEP_16],
    [NpcIdentifiers.SHEEP_8, NpcIdentifiers.SHEEP_17],
  ]);
  const SHEARED_SHEEP_IDS = new Set(SHEARED_SHEEP_BY_ID.values());

  /**
   * Zanaris' sheep (fairy_sheep, fairy_sheep2) have no Shear option and take shears only;
   * both turn into fairy_sheepsheered, the light-grey sheared model going unused (Wiki).
   */
  const ZANARIS_SHEARED_SHEEP_BY_ID = new Map([
    [NpcIdentifiers.SHEEP_25, NpcIdentifiers.SHEEP_27],
    [NpcIdentifiers.SHEEP_26, NpcIdentifiers.SHEEP_27],
  ]);
  const ZANARIS_SHEARED_SHEEP_ID = NpcIdentifiers.SHEEP_27;

  const SAW_THING_ATTRIBUTE = "sheep-shearer:saw-thing";
  const shornSheep = new WeakSet();

  /** Condition step ids and their prose substrings. */
  const SPEEDRUNNING_STEP_ID = "br3A1e";
  const ALREADY_HAS_WOOL_STEP_ID = "JlC38d";
  const NO_SHEARS_STEP_ID = "HK3p0J";
  const NO_SHEARS_STEP_ID_2 = "nCewYx";
  const HAS_SHEARS_STEP_ID = "4-ne12";
  const HAS_SHEARS_STEP_ID_2 = "MKY9UA";

  const CONDITION_SPEEDRUNNING = "quest speedrunning";
  const CONDITION_ALREADY_HAS_WOOL = "already has 20 balls of wool";
  const CONDITION_NO_SHEARS = "doesn't have shears";
  const CONDITION_DOES_NOT_HAVE_SHEARS = "does not have shears";
  const CONDITION_HAS_SHEARS = "has shears";

  /** Action step ids. */
  const GIVE_SHEARS_STEP_ID = "H9GkGT";
  const SHEARS_OFFER = "Well, first things first, you need a pair of shears.";
  const START_WITH_20_BALLS_STEP_ID = "MW-4c0";
  const FINISHING_UP_STEP_ID = "l--V3R";
  const HANDING_IN_STEP_ID = "XaM2d6";
  const AFTER_THING_STEP_ID = "0OkI2g";
  const SPINNING_WHEEL_ICON_STEP_ID = "xlDu6G";
  const SPINNING_WHEEL_ICON_REMINDER_STEP_ID = "ooEaXS";

  const PAGE_FRED_THE_FARMER = "Fred the Farmer";
  const PAGE_SHEEP_SHEARER = "Sheep Shearer";
  const VARIANT_STARTING_OFF = "starting-off";
  const VARIANT_AFTER = "after-sheep-shearer";
  const VARIANT_FINISHING_UP = "finishing-up";
  const VARIANT_AFTER_THING = "after-interacting-with-the-the-thing";
  const VARIANT_HANDING_IN = "handing-in-any-balls-of-wool";
  const VARIANT_STARTING_WITH_WOOL = "starting-off-with-regular-wool";
  const VARIANT_STARTING_BEFORE_DELIVERY = "starting-off-before-delivering-any-balls-of-wool";
  /** The Thing's menu option that leads into Fred's wool conversation. */
  const OPTION_SHEARING = "I need to talk to you about shearing these sheep!";
  const OPTION_THE_THING = "Fred! Fred! I've seen The Thing!";
  const CONDITION_INTERACTED_WITH_THING = "interacted with the thing";

  /** "Yes." on "Start the Sheep Shearer quest?" carries this slug. */
  const START_HOOK = "quest:sheep-shearer:start";

  let quest;
  const pendingStart = new WeakSet();
  /** Players Fred handed shears to in this talk; the shears they now hold are not "already" theirs. */
  const shearsHandedOut = new WeakSet();
  /** Players who started the quest in this talk, whose 20 carried balls Fred takes in one box. */
  const startedThisTalk = new WeakSet();

  const deliveredWool = (stage) => (stage <= STAGE_STARTED ? 0 : stage >= STAGE_COMPLETE ? TOTAL_BALLS_OF_WOOL : stage - STAGE_STARTED);
  const remainingWool = (stage) => TOTAL_BALLS_OF_WOOL - deliveredWool(stage);
  const woolBalls = (player) => player.getInventory().getAmount(BALL_OF_WOOL_ITEM_ID);
  const hasShears = (player) => player.getInventory().getAmount(SHEARS_ITEM_ID) > 0;
  const sawTheThing = (player) => player.getAttribute(SAW_THING_ATTRIBUTE) === true;

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I have spoken to Fred the Farmer.</str>",
        "<str>I have collected twenty balls of wool and</str>",
        "<str>given them to him.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_STARTED) {
      // rsprox 105335 ticks 528 and 2566: the count also takes off the balls carried.
      const needed = remainingWool(stage) - woolBalls(player);
      return [
        "<str>I asked Farmer Fred, near Lumbridge, for a quest. Fred said",
        "<str>he'd pay me for shearing his sheep for him!",
        "<col=000080>Fred gave me some shears to use, to get the job done.",
        "<col=800000>Farmer Fred<col=000080> said there was a <col=800000>spinning wheel<col=000080> in <col=800000>Lumbridge",
        "<col=800000>castle<col=000080> I could use to make the balls of wool.",
        needed > 0
          ? `<col=000080>I need to collect ${needed} more <col=800000>balls of wool.`
          // No capture shows the journal with enough balls carried.
          : "<col=000080>I have enough <col=800000>balls of wool<col=000080> to give to <col=800000>Farmer Fred<col=000080>.",
      ];
    }
    return [
      "I can start this quest by speaking to",
      "<col=800000>Fred the Farmer</col> who lives",
      "<col=800000>north-west of Lumbridge</col>.",
      "",
      "There aren't any requirements for this quest.",
    ];
  }

  /** Shears used on (or the Shear option of) a normal sheep yields one wool. */
  function shearSheep(player, npc, zanaris = false) {
    if (!npc) return;
    if (shornSheep.has(npc)) {
      alreadyShorn(player, npc);
      return;
    }
    if (!hasShears(player)) {
      player.sendMessage("You need a set of shears to do this.");
      return;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You don't have enough inventory space to hold the wool.");
      return;
    }
    shornSheep.add(npc);
    player.performAnimation(SHEAR_ANIMATION);
    player.getPacketSender().sendSound(SHEAR_SOUND, 1, SHEAR_SOUND_DELAY);
    TaskManager.submit(new CountdownTask(npc, SHEAR_DELAY_TICKS, () => finishShearing(player, npc, zanaris)));
  }

  function finishShearing(player, npc, zanaris) {
    if (!player.isRegistered() || !npc.isRegistered()) {
      shornSheep.delete(npc);
      return;
    }
    if (zanaris && Math.random() < ZANARIS_ESCAPE_CHANCE) {
      shornSheep.delete(npc);
      player.sendMessage("The sheep manages to get away from you!");
      return;
    }
    if (player.getInventory().isFull()) {
      shornSheep.delete(npc);
      player.sendMessage("You don't have enough inventory space to hold the wool.");
      return;
    }
    player.getInventory().adds(WOOL_ITEM_ID, 1);
    player.sendMessage("You get some wool.");
    const baseId = npc.getDefinition().getId();
    const shearedId = zanaris ? ZANARIS_SHEARED_SHEEP_BY_ID.get(baseId) : SHEARED_SHEEP_BY_ID.get(baseId);
    npc.setNpcTransformationId(shearedId ?? -1);
    if (!zanaris) {
      TaskManager.submit(new CountdownTask(npc, SHORN_BAA_TICKS, () => {
        if (npc.isRegistered()) npc.forceChat("Baa!");
      }));
    }
    TaskManager.submit(new CountdownTask(npc, zanaris ? ZANARIS_WOOL_REGROW_TICKS : WOOL_REGROW_TICKS, () => {
      shornSheep.delete(npc);
      if (npc.isRegistered()) npc.setNpcTransformationId(-1);
    }));
  }

  /** Shears used on a sheep with no wool yet (rsprox capture 1621). */
  function alreadyShorn(player, npc) {
    player.sendMessage("This sheep has already been shorn.");
    npc.forceChat("Baa!");
  }

  /** Shearing "The Thing" escapes and, once the quest is underway, flags it seen. */
  function shearStrangeSheep(player, npc) {
    if (!hasShears(player)) {
      player.sendMessage("You need a pair of shears to shear the sheep.");
      return;
    }
    player.performAnimation(SHEAR_ANIMATION);
    player.getPacketSender().sendSound(THE_THING_SHEAR_SOUND, 1, 0);
    if (npc) {
      TaskManager.submit(new CountdownTask(npc, THE_THING_REAR_TICKS, () => {
        npc.performAnimation(THE_THING_SHEAR_ANIMATION);
        if (player.isRegistered()) player.getPacketSender().sendSound(THE_THING_ESCAPE_SOUND, 1, 0);
      }));
    }
    TaskManager.submit(new CountdownTask(player, THE_THING_ESCAPE_TICKS, () => theThingEscapes(player)));
  }

  function theThingEscapes(player) {
    if (!player.isRegistered()) return;
    player.sendMessage("The... whatever it is... manages to get away from you!");
    const stage = quest.getStage(player);
    if (stage >= STAGE_STARTED && stage < STAGE_COMPLETE) {
      player.setAttribute(SAW_THING_ATTRIBUTE, true);
    }
  }

  /** Remove up to `quantity` balls of wool and return how many were taken. */
  function removeWoolBalls(player, quantity) {
    const carried = woolBalls(player);
    const removed = Math.max(0, Math.min(carried, quantity));
    if (removed > 0) player.getInventory().deleteNumber(BALL_OF_WOOL_ITEM_ID, removed);
    return removed;
  }

  /** Hand balls to Fred. Live raises varp 179 once per ball, all in one tick (rsprox 105335 tick 2877). */
  function deliverWool(player, quantity) {
    const stage = quest.getStage(player);
    const removed = removeWoolBalls(player, quantity);
    if (removed === 0) return 0;
    for (let ball = 1; ball < removed; ball++) player.getPacketSender().sendConfig(VARP_SHEEP_SHEARER, stage + ball);
    quest.setStage(player, stage + removed);
    return removed;
  }

  function reward(player) {
    giveReward(player, COINS_ITEM_ID, 60);
    player.getSkillManager().addExperiences(Skill.CRAFTING, 150);
  }

  // Which Fred transcript plays, by quest stage and inventory.
  function selectVariant({ npcId, player }) {
    if (npcId !== FRED_THE_FARMER_NPC_ID) return null;
    shearsHandedOut.delete(player);
    startedThisTalk.delete(player);
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return { page: PAGE_FRED_THE_FARMER, variant: VARIANT_AFTER };
    if (stage >= STAGE_STARTED) {
      const remaining = remainingWool(stage);
      const carried = woolBalls(player);
      if (carried >= remaining) return { page: PAGE_SHEEP_SHEARER, variant: VARIANT_FINISHING_UP };
      if (sawTheThing(player)) return { page: PAGE_SHEEP_SHEARER, variant: VARIANT_AFTER_THING };
      if (carried > 0) return { page: PAGE_SHEEP_SHEARER, variant: VARIANT_HANDING_IN };
      if (player.getInventory().getAmount(WOOL_ITEM_ID) > 0) {
        return { page: PAGE_SHEEP_SHEARER, variant: VARIANT_STARTING_WITH_WOOL };
      }
      return { page: PAGE_SHEEP_SHEARER, variant: VARIANT_STARTING_BEFORE_DELIVERY };
    }
    return { page: PAGE_SHEEP_SHEARER, variant: VARIANT_STARTING_OFF };
  }

  // Answer the transcript's prose conditions.
  function answerCondition({ npcId, player, text, stepId }) {
    if (npcId !== FRED_THE_FARMER_NPC_ID) return null;
    const value = String(text).toLowerCase();
    if (stepId === SPEEDRUNNING_STEP_ID || value.includes(CONDITION_SPEEDRUNNING)) return false;
    if (stepId === ALREADY_HAS_WOOL_STEP_ID || value.includes(CONDITION_ALREADY_HAS_WOOL)) return woolBalls(player) >= TOTAL_BALLS_OF_WOOL;
    if (stepId === NO_SHEARS_STEP_ID || stepId === NO_SHEARS_STEP_ID_2) return !hasShears(player);
    // The no-shears hand-out continues to "Do you know how to spin wool?" (Wiki); the transcript
    // evaluates the has-shears branch after it, when the new shears would otherwise count.
    if (stepId === HAS_SHEARS_STEP_ID) return hasShears(player) && !shearsHandedOut.has(player);
    if (stepId === HAS_SHEARS_STEP_ID_2) return hasShears(player);
    if (value.includes(CONDITION_NO_SHEARS) || value.includes(CONDITION_DOES_NOT_HAVE_SHEARS)) return !hasShears(player);
    if (value.includes(CONDITION_HAS_SHEARS)) return hasShears(player);
    // The post-quest menu's Thing option (Transcript:Fred the Farmer).
    if (value.includes(CONDITION_INTERACTED_WITH_THING)) return sawTheThing(player);
    return null;
  }

  function updateDialogueLine(event) {
    if (event.npcId !== FRED_THE_FARMER_NPC_ID) return;
    if (event.text === "Yes, okay. I can do that." && pendingStart.has(event.player)) {
      event.after = () => {
        pendingStart.delete(event.player);
        if (quest.getStage(event.player) !== 0) return;
        // Fred's start gives shears unless the player already has them or has all 20 balls.
        // Do not commit the start when that handout cannot fit.
        if (!hasShears(event.player) && woolBalls(event.player) < TOTAL_BALLS_OF_WOOL
          && event.player.getInventory().isFull()) {
          event.player.getInventory().full();
          return;
        }
        quest.setStage(event.player, STAGE_STARTED);
        startedThisTalk.add(event.player);
        event.player.sendMessage(questStartMessage(event.player, "Sheep Shearer"));
      };
    }
    // Asked again without shears he offers some with the same line. The start's own talk hands them over in its box; here
    // the Wiki has no box, so they come with the line. Without this, a start cut short before the box gave none.
    if (event.text.startsWith(SHEARS_OFFER) && quest.getStage(event.player) >= STAGE_STARTED
      && !startedThisTalk.has(event.player) && !hasShears(event.player)) {
      if (event.player.getInventory().isFull()) event.player.getInventory().full();
      else event.player.getInventory().adds(SHEARS_ITEM_ID, 1);
    }
    const remaining = remainingWool(quest.getStage(event.player));
    event.text = event.text.replace("20 more balls of wool", `${remaining} more ${remaining === 1 ? "ball" : "balls"} of wool`)
      .replace("[1-19]", String(remaining))
      .replace("[#]", String(remaining));
  }

  function setPlayerChathead(event) {
    if (event.npcId !== FRED_THE_FARMER_NPC_ID || typeof event.step?.player !== "string") return;
    const animation = PLAYER_CHATHEADS[event.step.player.trim()];
    if (animation !== undefined) event.expression = animation;
  }

  function handleDialogueAction(event) {
    if (event.npcId !== FRED_THE_FARMER_NPC_ID) return;
    const { player } = event;

    switch (event.stepId) {
      case GIVE_SHEARS_STEP_ID: // "Fred gives you a set of sharp shears."
        if (!hasShears(player) && player.getInventory().isFull()) {
          player.sendMessage("You need a free inventory slot for the shears.");
          event.handled = true;
          event.end = true;
          return;
        }
        if (!hasShears(player)) {
          player.getInventory().adds(SHEARS_ITEM_ID, 1);
          shearsHandedOut.add(player);
        }
        event.box = { items: [SHEARS_ITEM_ID] };
        return; // leave unhandled so the message still shows
      case SPINNING_WHEEL_ICON_STEP_ID:
      case SPINNING_WHEEL_ICON_REMINDER_STEP_ID: // live shows the map icon in an object box (2026-11-06 capture)
        event.box = { items: [SPINNING_WHEEL_ICON_ITEM_ID] };
        return;
      case "sheep-shearer:finish-handover": {
        const remaining = remainingWool(quest.getStage(player));
        if (woolBalls(player) < remaining || quest.isComplete(player)) {
          event.handled = true;
          event.end = true;
          return;
        }
        // Started with all 20 carried: a box, and the wool goes with the reward (rsprox 1718).
        if (startedThisTalk.has(player)) {
          event.text = `You give Fred ${remaining} balls of wool.`;
          event.box = { statement: true };
          return;
        }
        // Otherwise there's no box: all but the last ball go now, and the last with the reward
        // (rsprox 105335 ticks 2877-2879).
        deliverWool(player, remaining - 1);
        event.handled = true;
        return;
      }
      case START_WITH_20_BALLS_STEP_ID:
      case FINISHING_UP_STEP_ID: {
        const remaining = remainingWool(quest.getStage(player));
        if (!quest.isComplete(player) && woolBalls(player) >= remaining) {
          removeWoolBalls(player, remaining);
          quest.complete(player);
        }
        event.handled = true;
        event.end = true;
        return;
      }
      case HANDING_IN_STEP_ID: // handing-in-any-balls-of-wool
      case AFTER_THING_STEP_ID: { // after-interacting-with-the-the-thing
        const removed = deliverWool(player, remainingWool(quest.getStage(player)));
        event.text = removed === 1 ? "You give Fred a ball of wool." : `You give Fred ${removed} balls of wool.`;
        if (removed > 0) event.box = { statement: true };
        else event.handled = true;
        event.end = false;
        return;
      }
      default:
        return;
    }
  }

  /**
   * After The Thing, Fred's menu leads into the wool talk that fits the inventory. With no balls
   * to hand in, live plays the wool-only or empty-handed conversation (2026-11-06 capture,
   * "How many more do I need to give you?"), not the hand-in. Balls in hand stay on the
   * Thing variant's hand-in or the finishing-up variant.
   */
  function routeShearingChoice(choice) {
    if (choice.npcId !== FRED_THE_FARMER_NPC_ID || choice.option !== OPTION_SHEARING) return;
    const { player } = choice;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE || woolBalls(player) > 0) return;
    const variant = player.getInventory().getAmount(WOOL_ITEM_ID) > 0 ? VARIANT_STARTING_WITH_WOOL : VARIANT_STARTING_BEFORE_DELIVERY;
    // Drop the variant's opening "What are you doing on my land?"; the menu already followed it.
    if (startTranscript(api, player, FRED_THE_FARMER_NPC_ID, PAGE_SHEEP_SHEARER, variant, (steps) => steps.slice(1), choice.npc ?? null)) {
      choice.end = true;
    }
  }

  /**
   * The finishing-up menu offers The Thing only to players who met it: Transcript:Sheep Shearer
   * gives it "Same as above" as the after-The-Thing menu, the hand-in without The Thing has no
   * menu, and Transcript:Fred the Farmer guards the option "If the player has interacted with the
   * Thing". Without it, the player goes straight into the shearing talk.
   */
  function skipUnmetThingOption(notice) {
    if (notice.npcId !== FRED_THE_FARMER_NPC_ID || notice.handled) return;
    const { player } = notice;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE || sawTheThing(player)) return;
    const options = notice.options ?? [];
    const shearing = options.find((option) => option.text === OPTION_SHEARING);
    if (!shearing || !options.some((option) => option.text === OPTION_THE_THING)) return;
    if (startTranscript(api, player, FRED_THE_FARMER_NPC_ID, PAGE_SHEEP_SHEARER, VARIANT_FINISHING_UP, () => shearing.steps, null)) {
      notice.handled = true;
    }
  }

  function handleStartHook({ player, npcId, hook }) {
    if (npcId !== FRED_THE_FARMER_NPC_ID || hook !== START_HOOK) return;
    if (quest.getStage(player) >= STAGE_STARTED) return;
    pendingStart.add(player);
  }

  // Shearing sheep: the Shear option, or shears used on a sheep.
  function handleNpcInteraction(event) {
    const action = (event.definition?.getActions?.() ?? [])[event.clickType - 1];
    if (String(action).toLowerCase() !== "shear") return;
    const npc = event.npc ?? event.target;
    if (event.npcId === STRANGE_SHEEP_NPC_ID) {
      shearStrangeSheep(event.player, npc);
      event.handled = true;
      return;
    }
    if (SHEARED_SHEEP_BY_ID.has(event.npcId)) {
      shearSheep(event.player, npc);
      event.handled = true;
    }
  }

  function handleItemOnNpc(event) {
    if (event.itemId !== SHEARS_ITEM_ID) return;
    const npcId = event.npcId ?? event.target?.getId?.();
    const npc = event.npc ?? event.target;
    if (npcId === STRANGE_SHEEP_NPC_ID) {
      shearStrangeSheep(event.player, npc);
      event.handled = true;
      return;
    }
    if (SHEARED_SHEEP_BY_ID.has(npcId) || ZANARIS_SHEARED_SHEEP_BY_ID.has(npcId)) {
      shearSheep(event.player, npc, ZANARIS_SHEARED_SHEEP_BY_ID.has(npcId));
      event.handled = true;
      return;
    }
    if ((SHEARED_SHEEP_IDS.has(npcId) || npcId === ZANARIS_SHEARED_SHEEP_ID) && npc) {
      alreadyShorn(event.player, npc);
      event.handled = true;
    }
  }

  function handlePlayerLogin({ player }) {
    refreshQuestList(player);
  }

  quest = registerQuest(api, {
    key: "sheep_shearer",
    name: "Sheep Shearer",
    varpId: VARP_SHEEP_SHEARER,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.CRAFTING.getIndex(), amount: 150, label: "Crafting" }],
    scrollItemId: SHEARS_ITEM_ID,
    scrollItemPosition: [78, 128], // rsprox 105335 tick 2879 if_setposition
    completionJingleId: 154,
    rewardItemLabel: "60 Coins",
    buildJournal,
    journalAsSent: true,
    onReward: reward,
  });

  api.persistAttribute(SAW_THING_ATTRIBUTE, false);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", updateDialogueLine);
  api.onCustomEvent("npc-dialogue:line", setPlayerChathead);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:choice", routeShearingChoice);
  api.onCustomEvent("npc-dialogue:menu", skipUnmetThingOption);

  // Shearing sheep: the Shear option, or shears used on a sheep.
  api.onNpcInteraction(handleNpcInteraction);
  api.onItemOnNpc(handleItemOnNpc);


  api.onPlayerLogin(handlePlayerLogin);
};
