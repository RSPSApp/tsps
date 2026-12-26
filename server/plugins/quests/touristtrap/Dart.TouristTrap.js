"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { giveReward } = require("../QuestRuntime");
const { Stage, PAGE } = require("./Stages.TouristTrap");
const { onTalk } = require("./Talks.TouristTrap");
const FLETCHING_FEATHERS = require("../../skills/data/fletching.json").alternatives["@feathers"];

/**
 * The prototype dart: Al Shabim's permission, the experimental anvil, the feathers and the hand-in.
 *
 * Recorded (rsprox.com c4d5249a, rev 243): the permission at ticks 16119-16122, the anvil at 16167-16195, the feathers
 * at 16202-16217 and the hand-in at 16246-16319.
 */
const AL_SHABIM_NPC_ID = 4637;
const ANVIL_OBJECT_ID = 2672;

const ANVIL_USE_VARIANT = "the-quest-for-tenti-s-using-the-experimental-anvil";
const ANVIL_FORGE_VARIANT = "the-quest-for-tenti-s-using-bronze-bars-on-the-experimental-anvil";
const FEATHERS_VARIANT = "the-quest-for-tenti-s-using-feathers-on-prototype-dart-tip";
const HAND_IN_VARIANT = "the-quest-for-tenti-s-talking-to-al-shabim-while-holding-the-prototype-dart";

const PERMISSION_LINE = "You have the plans and all the items needed. You should be able to complete the item on your own. Please bring me the item when it is finished.";
const HELLO_LINE = "Hello Effendi!";
const SEES_DART_LINE = "Wonderful, I see you have made the new weapon!";
const TAKES_PLANS_LINE = "We will take the technical plans for the weapon as well.";
const TAKES_KEY_LINE = "I'll take that key off your hands as well effendi! Many thanks!";
const GIVES_PINEAPPLE_LINE = "Oh, and here is your pineapple!";

const FOLLOW_PLANS_MESSAGE = "iD5c-8";
const EXPERIMENT_MESSAGE = "4C6v3n";
const TIP_MADE_MESSAGE = "szqvZt";
const NEEDS_FEATHERS_MESSAGE = "Zb3uu7";
const TRIES_FEATHERS_MESSAGE = "bZrQGB";
const PERSEVERES_MESSAGE = "9-SdwZ";
const DART_MADE_MESSAGE = "XnpHhn";
const SHOWS_DART_MESSAGE = "nOCB76";
const HANDS_PLANS_MESSAGE = "wNyPjL";
const ADVISORS_MESSAGE = "lE-Am3";
const SIX_DARTS_MESSAGE = "2qLjHp";
const CONSTRUCTION_MESSAGE = "VHsUQA";
const PINEAPPLE_MESSAGE = "jnIM0w";
const CONSTRUCTION_BOX = "<col=000080>*** Dart Construction *** <br> Congratulations! You can now construct darts.";
const TIP_FAILED_CONDITION = "OCIShc";
const BAR_WASTED_CONDITION = "Yi5pU7";
const TIP_MADE_CONDITION = "AEY0vt";

const SMITH_ANIMATION = 898; // human_smithing
const STRIKE_TICKS = 3;
const PLANS_TAKEN_TICKS = 3;
const DART_READY_TICKS = 3;

const SMITHING_LEVEL = 20;
const FLETCHING_LEVEL = 10;
// Wiki (The Tourist Trap, Prototype dart tip): one bronze bar.
const BRONZE_BARS_REQUIRED = 1;
const FEATHERS_REQUIRED = 10;
const DARTS_GIVEN = 6;
// Wiki skilling success charts (Mod Ash: "24% - 96% for the Smithing bit. 24% - 99% for the Fletching bit").
const DART_TIP_CHANCE = { low: 61, high: 245 };
const DART_CHANCE = { low: 61, high: 254 };
// Wiki (Prototype dart): "10 Fletching experience is given after attaching the feather."
const DART_FLETCHING_XP = 10;

/** The six darts are given once: the talk can be left between them and the end of the hand-in. */
const DARTS_GIVEN_ATTRIBUTE = "the-tourist-trap:six-darts-given";

function createDart(api, { startTranscript, stageOf, advance, succeeds, giveItem, ownsPineapple }) {
  const { core } = api;
  const { ItemIdentifiers: Item, Skill, StatementDialogue } = core;
  /** player -> whether the tip being forged will come out. */
  const forging = new WeakMap();
  /** player -> the kind of feather they used on the tip. */
  const attaching = new WeakMap();
  /** Every feather Fletching takes; the Wiki has a recipe for each, ten of one kind (Prototype dart). */
  const FEATHERS = new Set(FLETCHING_FEATHERS.map((entry) => Item[entry.item ?? entry]));
  /** Wiki (Gryphon feather): it goes on the tip, the tip used on it does nothing. */
  const USED_ONLY = new Set(FLETCHING_FEATHERS.filter((entry) => entry.usedOnly).map((entry) => Item[entry.item]));

  const holds = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const take = (player, itemId, amount = 1) => player.getInventory().deleteNumber(itemId, amount);
  const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
  const talk = (player, variant) => startTranscript(api, player, AL_SHABIM_NPC_ID, PAGE, variant);
  const playing = (event, variant) => event.playing?.page === PAGE && event.playing.variant === variant;

  /** Which of the dart's materials are missing: 1 the bar, 2 the feathers, 4 the hammer. */
  function missingMaterials(player) {
    return (holds(player, Item.BRONZE_BAR, BRONZE_BARS_REQUIRED) ? 0 : 1)
      | ([...FEATHERS].some((feather) => holds(player, feather, FEATHERS_REQUIRED)) ? 0 : 2)
      | (holds(player, Item.HAMMER) ? 0 : 4);
  }

  const mayEnterTent = (player) => stageOf(player) >= Stage.DART_AGREED && stageOf(player) < Stage.COMPLETE;

  function useAnvil(event) {
    if (event.objectId !== ANVIL_OBJECT_ID) return false;
    event.handled = true;
    talk(event.player, ANVIL_USE_VARIANT);
    return true;
  }

  function useOnAnvil(event) {
    const { player, objectId, itemId } = event;
    if (objectId !== ANVIL_OBJECT_ID || (itemId !== Item.BRONZE_BAR && itemId !== Item.TECHNICAL_PLANS)) return;
    event.handled = true;
    if (canForge(player)) talk(player, ANVIL_FORGE_VARIANT);
  }

  function canForge(player) {
    if (stageOf(player) < Stage.HAS_PLANS || stageOf(player) >= Stage.COMPLETE) return false;
    if (!mayEnterTent(player)) {
      player.sendMessage("You need Al Shabim's permission to use the experimental anvil.");
      return false;
    }
    if (holds(player, Item.PROTOTYPE_DART) || holds(player, Item.PROTOTYPE_DART_TIP)) {
      player.sendMessage("You have already made the prototype dart. You don't need to make another one.");
      return false;
    }
    if (!holds(player, Item.TECHNICAL_PLANS) || !holds(player, Item.HAMMER) || !holds(player, Item.BRONZE_BAR, BRONZE_BARS_REQUIRED)) {
      player.sendMessage("You need the technical plans, a hammer and a bronze bar.");
      return false;
    }
    if (level(player, Skill.SMITHING) < SMITHING_LEVEL) {
      player.sendMessage("You need a Smithing level of 20 to make the prototype dart tip.");
      return false;
    }
    return true;
  }

  /** Three strikes, the box over the second, then what came of it. The transcript's result plays on from the same talk. */
  function forge(event) {
    const { player } = event;
    event.handled = true;
    event.end = true;
    if (!canForge(player) || ObstacleRunner.isBusy(player)) return;
    const strike = { anim: SMITH_ANIMATION };
    ObstacleRunner.run({ player }, [
      strike,
      { wait: STRIKE_TICKS },
      strike,
      { run: () => StatementDialogue.send(player, event.text, false) },
      { wait: STRIKE_TICKS },
      strike,
      { run: () => player.getPacketSender().sendInterfaceRemoval() },
      { wait: STRIKE_TICKS },
    ], {
      busyVarbit: true,
      onFinish: (completed) => {
        if (!completed) player.getPacketSender().sendInterfaceRemoval();
        else if (canForge(player)) {
          forging.set(player, succeeds(DART_TIP_CHANCE, level(player, Skill.SMITHING)));
          startTranscript(api, player, AL_SHABIM_NPC_ID, PAGE, ANVIL_FORGE_VARIANT, afterForging);
        }
      },
    });
  }

  const afterForging = ([, { options: [{ steps }] }]) => steps.slice(1);

  function answerCondition({ player, playing: at, stepId }) {
    if (at?.page !== PAGE || at.variant !== ANVIL_FORGE_VARIANT) return null;
    if (stepId === TIP_MADE_CONDITION) return forging.get(player) === true;
    if (stepId === TIP_FAILED_CONDITION) return forging.get(player) === false;
    if (stepId === BAR_WASTED_CONDITION) return false;
    return null;
  }

  function followForging(event) {
    const { player, stepId } = event;
    if (stepId === FOLLOW_PLANS_MESSAGE) event.box = { items: [Item.TECHNICAL_PLANS] };
    else if (stepId === EXPERIMENT_MESSAGE) forge(event);
    else if (stepId === TIP_MADE_MESSAGE) event.box = { items: [Item.PROTOTYPE_DART_TIP] };
    else if (stepId === NEEDS_FEATHERS_MESSAGE) {
      const made = forging.get(player) === true && canForge(player);
      forging.delete(player);
      if (!made) {
        event.handled = true;
        event.end = true;
        return;
      }
      take(player, Item.BRONZE_BAR, BRONZE_BARS_REQUIRED);
      giveItem(player, Item.PROTOTYPE_DART_TIP);
      advance(player, Stage.DART_TIP);
      event.box = { statement: true };
    }
  }

  function useOnItem(event) {
    const { player } = event;
    const used = [event.usedItemId, event.usedWithItemId];
    const feather = used.find((itemId) => FEATHERS.has(itemId));
    if (feather === undefined || !used.includes(Item.PROTOTYPE_DART_TIP)) return;
    if (USED_ONLY.has(event.usedWithItemId)) return;
    event.handled = true;
    attaching.set(player, feather);
    if (canFletch(player)) talk(player, FEATHERS_VARIANT);
  }

  function canFletch(player) {
    if (!holds(player, Item.PROTOTYPE_DART_TIP)) return false;
    if (!holds(player, attaching.get(player), FEATHERS_REQUIRED)) {
      player.sendMessage("You need 10 feathers to fletch the prototype dart.");
      return false;
    }
    if (level(player, Skill.FLETCHING) < FLETCHING_LEVEL) {
      player.sendMessage("You need a Fletching level of 10 to attach the feathers.");
      return false;
    }
    return true;
  }

  function followFletching(event) {
    const { player, stepId } = event;
    if (stepId === TRIES_FEATHERS_MESSAGE) event.box = { items: [attaching.get(player)] };
    else if (stepId === PERSEVERES_MESSAGE) event.box = { statement: true };
    else if (stepId === DART_MADE_MESSAGE) {
      // The tip, the feathers and the level (a boost runs out) are asked for again; without them nothing is spent.
      const ready = canFletch(player);
      if (!ready || !succeeds(DART_CHANCE, level(player, Skill.FLETCHING))) {
        event.handled = true;
        event.end = true;
        if (ready) wasteFeathers(player);
        return;
      }
      event.box = { items: [Item.PROTOTYPE_DART] };
      event.after = () => finishDart(player);
    }
  }

  /** Not recorded. The Wiki's guide has "30-50+" feathers brought at low Fletching, so a failure spends the ten. */
  function wasteFeathers(player) {
    take(player, attaching.get(player), FEATHERS_REQUIRED);
    player.sendMessage("You fail to attach the feathers to the dart tip.");
  }

  function finishDart(player) {
    if (ObstacleRunner.isBusy(player)) return;
    ObstacleRunner.run({ player }, [{ wait: DART_READY_TICKS }], {
      busyVarbit: true,
      onFinish: (completed) => {
        if (!completed || !canFletch(player)) return;
        take(player, attaching.get(player), FEATHERS_REQUIRED);
        take(player, Item.PROTOTYPE_DART_TIP);
        giveItem(player, Item.PROTOTYPE_DART);
        player.getSkillManager().addExperiences(Skill.FLETCHING, DART_FLETCHING_XP);
        advance(player, Stage.PROTOTYPE_DART);
      },
    });
  }

  function followLine(event) {
    if (event.npcId !== AL_SHABIM_NPC_ID || event.playing?.page !== PAGE) return;
    const { player, text } = event;
    if (text === PERMISSION_LINE) {
      event.after = () => {
        if (stageOf(player) === Stage.HAS_PLANS && holds(player, Item.TECHNICAL_PLANS) && missingMaterials(player) === 0) advance(player, Stage.DART_AGREED);
      };
      return;
    }
    if (!playing(event, HAND_IN_VARIANT)) return;
    if (dartGone(player)) event.skip = true; // the next box ends the talk
    else if (text === HELLO_LINE) event.steps = [{ type: "line", speaker: "Al Shabim", text: SEES_DART_LINE, speaker_ids: [AL_SHABIM_NPC_ID] }];
    else if (text === TAKES_PLANS_LINE) event.skip = !holds(player, Item.TECHNICAL_PLANS);
    else if (text === TAKES_KEY_LINE) event.after = () => handIn(player);
    else if (text === GIVES_PINEAPPLE_LINE) event.before = () => { if (!ownsPineapple(player)) giveReward(player, Item.TENTI_PINEAPPLE); };
  }

  /** Dropped before Al Shabim took it. */
  const dartGone = (player) => stageOf(player) < Stage.HAS_PINEAPPLE && !holds(player, Item.PROTOTYPE_DART);

  /** The dart and the key change hands as the player continues past the key; from here a lost pineapple is replaced. */
  function handIn(player) {
    if (stageOf(player) >= Stage.HAS_PINEAPPLE || !holds(player, Item.PROTOTYPE_DART)) return;
    take(player, Item.PROTOTYPE_DART);
    take(player, Item.BEDABIN_KEY);
    advance(player, Stage.HAS_PINEAPPLE);
  }

  function followHandIn(event) {
    const { player, stepId } = event;
    /** `act` as the box is continued, unless the dart was dropped while it was up. */
    const withDart = (act) => () => { if (!dartGone(player)) act(); };
    // A dart dropped mid-talk ends it here, with nothing changed.
    if (dartGone(player)) {
      event.handled = true;
      event.end = true;
    } else if (stepId === SHOWS_DART_MESSAGE) event.box = { items: [Item.PROTOTYPE_DART] };
    else if (stepId === HANDS_PLANS_MESSAGE) {
      event.handled = !holds(player, Item.TECHNICAL_PLANS);
      if (event.handled) return;
      event.box = { items: [Item.TECHNICAL_PLANS], pauseTicks: PLANS_TAKEN_TICKS };
      event.after = withDart(() => take(player, Item.TECHNICAL_PLANS));
    } else if (stepId === ADVISORS_MESSAGE) event.box = { statement: true };
    else if (stepId === SIX_DARTS_MESSAGE) {
      event.box = { items: [Item.BRONZE_DART] };
      event.after = withDart(() => {
        if (player.getAttribute(DARTS_GIVEN_ATTRIBUTE)) return;
        giveReward(player, Item.BRONZE_DART, DARTS_GIVEN);
        player.setAttribute(DARTS_GIVEN_ATTRIBUTE, true);
      });
    } else if (stepId === CONSTRUCTION_MESSAGE) {
      event.text = CONSTRUCTION_BOX;
      event.box = { items: [Item.PROTOTYPE_DART] };
    } else if (stepId === PINEAPPLE_MESSAGE) event.box = { items: [Item.TENTI_PINEAPPLE] };
  }

  function followMessage(event) {
    if (event.kind !== "message") return;
    if (playing(event, ANVIL_FORGE_VARIANT)) followForging(event);
    else if (playing(event, FEATHERS_VARIANT)) followFletching(event);
    else if (playing(event, HAND_IN_VARIANT)) followHandIn(event);
  }

  function attach() {
    api.persistAttribute(DARTS_GIVEN_ATTRIBUTE, false);
    api.onObjectInteraction("An experimental anvil", { Use: useAnvil });
    api.onItemOnObject(useOnAnvil);
    api.onItemOnItem(useOnItem);
    api.onNpcDialogueCondition(answerCondition);
    onTalk(api, "line", followLine);
    onTalk(api, "action", followMessage);
  }

  return { attach, mayEnterTent, missingMaterials };
}

module.exports = { createDart };
