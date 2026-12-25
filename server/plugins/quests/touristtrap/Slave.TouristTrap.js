"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { Stage, PAGE } = require("./Stages.TouristTrap");
const { onTalk } = require("./Talks.TouristTrap");

/**
 * The male slave by the mine door: picking the lock on his chains, the guard who may see it, and the trade of clothes.
 *
 * Recorded (rsprox.com c4d5249a, rev 243, ticks 14855-14992 and 15181-15301): the first talk runs on into the offer to
 * pick the lock; each failure counts in varbit 2802; a guard near by ends the first try in the cell; the lock once
 * picked leads straight into the trade, whose three garments come in item boxes. Stage 8 comes with his line before them
 * (tick 15276; 8292afa5 5125, 002fadcb 2907, a17834c9 1342), the clothes with the first box, and varbit 2803 turns to the
 * escaping slave as the last box is continued. Ours: a trade left or spoilt on that line is still open at stage 8, and
 * the next talk offers it again.
 *
 * Wiki (Male slave): the chance depends on the Thieving level (20 to 250 of 256), a lockpick only changes the words, and
 * after three failures the next try always succeeds. Wiki (The Tourist Trap): "If a guard is close to you while you
 * attempt to break off the bracelets, they will detain you in the cell".
 */
const MALE_SLAVE_NPC_IDS = new Set([4632, 4670, 4671]);
const MALE_SLAVE_NPC_ID = 4632;
const VARBIT_PICKLOCK_ATTEMPTS = 2802; // tourtrap_qip_picklock_attempts, two bits
/** Stage 8 is reached, but the clothes have not changed hands. */
const TRADE_OPEN_ATTRIBUTE = "the-tourist-trap:slave-trade-open";
const ATTEMPTS_ATTRIBUTE = "the-tourist-trap:picklock-attempts";
const ALWAYS_PICKED_AFTER = 3;
const PICK_CHANCE = { low: 20, high: 250 };
/** Ours: no source says how close is close. One recorded failure (tick 14973) was seen with the nearest guard four tiles off. */
const GUARD_RANGE = 4;

const AGREES_LINE = "I can try to undo them for you.";
const OFFER_LINE = "You're either incredibly brave or incredibly stupid. But what would I wear if you take my clothes? Get me some nice desert clothes and I'll think about it?";
const TRADE_LINE = "Great! You have the Desert Clothes! -- The slave starts undressing right in front of you -- Okay, here's the clothes, I won't need them anymore.";
const CHAINS_VARIANT = "inside-the-camp-talking-to-the-male-slave-after-he-mentions-the-handcuffs";
const STILL_WANTS_VARIANT = "inside-the-camp-talking-to-the-male-slave-after-offering-to-undo-the-locks";

const NO_LOCKPICK_CONDITION = "NnSQYp";
const LOCKPICK_CONDITION = "o57LNY";
const FAILS_CONDITION = "FJ_iLg";
const USES_WIRE_MESSAGE = "ms_sKJ";
const USES_LOCKPICK_MESSAGE = "pmdRjt";
const FAILED_MESSAGE = "LVvm6q";
const PICKED_MESSAGE = "JWgYQs";
const RETRY_MESSAGE = "tourist-trap-try-the-lock-again";
const RETRY_TEXT = "You didn't manage to pick the lock this time, would you like another go?";
const ROBE_MESSAGE = "Q30ZW_";
const SHIRT_MESSAGE = "Nfv9MG";
const BOOTS_MESSAGE = "49XR2t";

const SPOTTED_BOX = "A nearby guard spots you!";
const SLAVE_CRY = "Oh oh!";
const GUARD_CRY = "Oi, what are you two doing?";
const ALARMED_HEAD = 571; // chatshock1, both of them
const SPOTTED_TICKS = 3;
const CRY_TICKS = 4;

function createSlave(api, { startTranscript, stageOf, advance, guards, succeeds, setEscaping }) {
  const { core } = api;
  const { ItemIdentifiers: Item, NpcDialogue, Skill, StatementDialogue } = core;
  const TAKEN = [
    [Item.DESERT_ROBE, "The slave takes your desert robe."],
    [Item.DESERT_SHIRT, "The slave takes your desert shirt."],
    [Item.DESERT_BOOTS, "The slave takes your desert boots."],
  ];
  const GIVEN = [Item.SLAVE_ROBE, Item.SLAVE_SHIRT, Item.SLAVE_BOOTS];
  const GARMENT_BOXES = new Map([[SHIRT_MESSAGE, Item.SLAVE_SHIRT], [BOOTS_MESSAGE, Item.SLAVE_BOOTS]]);

  const holds = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const attempts = (player) => Number(player.getAttribute(ATTEMPTS_ATTRIBUTE)) || 0;
  const ours = (event) => MALE_SLAVE_NPC_IDS.has(event.npcId) && event.playing?.page === PAGE;

  function showAttempts(player) {
    const sender = player.getPacketSender();
    if (sender.getVarbit(VARBIT_PICKLOCK_ATTEMPTS) !== attempts(player)) sender.sendVarbit(VARBIT_PICKLOCK_ATTEMPTS, attempts(player));
  }

  function picksLock(player) {
    return attempts(player) >= ALWAYS_PICKED_AFTER
      || succeeds(PICK_CHANCE, player.getSkillManager().getCurrentLevel(Skill.THIEVING));
  }

  function answerCondition({ player, npcId, stepId }) {
    if (!MALE_SLAVE_NPC_IDS.has(npcId)) return null;
    if (stepId === NO_LOCKPICK_CONDITION) return !holds(player, Item.LOCKPICK);
    if (stepId === LOCKPICK_CONDITION) return holds(player, Item.LOCKPICK);
    if (stepId === FAILS_CONDITION) return !picksLock(player);
    return null;
  }

  function followLine(event) {
    if (!ours(event)) return;
    const { player } = event;
    if (event.text === AGREES_LINE) event.after = () => advance(player, Stage.LOCK_OFFERED);
    else if (event.text === OFFER_LINE) event.after = () => startTranscript(api, player, event.npcId, PAGE, STILL_WANTS_VARIANT, undefined, event.npc);
    else if (event.text === TRADE_LINE) event.before = () => openTrade(player);
  }

  function followMessage(event) {
    if (event.kind !== "message" || !ours(event)) return;
    const { player, stepId } = event;
    if (stepId === USES_WIRE_MESSAGE || stepId === USES_LOCKPICK_MESSAGE || stepId === RETRY_MESSAGE) event.box = { statement: true };
    else if (stepId === FAILED_MESSAGE) fail(event);
    else if (stepId === PICKED_MESSAGE) {
      event.box = { statement: true };
      advance(player, Stage.LOCK_PICKED);
    } else if (stepId === ROBE_MESSAGE) trade(event);
    else if (GARMENT_BOXES.has(stepId)) {
      event.box = { items: [GARMENT_BOXES.get(stepId)] };
      if (stepId === BOOTS_MESSAGE) event.after = () => setEscaping(player, true);
    }
  }

  function fail(event) {
    const { player } = event;
    player.sendMessage(event.text);
    player.setAttribute(ATTEMPTS_ATTRIBUTE, Math.min(ALWAYS_PICKED_AFTER, attempts(player) + 1));
    showAttempts(player);
    const guard = guards.nearestGuard(player, GUARD_RANGE, true);
    event.handled = true;
    event.end = true;
    if (guard) spotted(player, guard);
    else startTranscript(api, player, event.npcId, PAGE, CHAINS_VARIANT, askAgain, event.npc);
  }

  /**
   * The box live shows after a failure, which the transcript leaves out, then its menu. "Yeah, I'll give it another go."
   * goes back to the wire or the lockpick: the transcript's "above" would lead to the lock already picked.
   */
  function askAgain([, { options: [goOn] }]) {
    const attempt = goOn.steps.slice(goOn.steps.findIndex(({ id }) => id === NO_LOCKPICK_CONDITION));
    const menu = attempt.find(({ id }) => id === FAILS_CONDITION).steps.find(({ type }) => type === "choice");
    const [again, ...others] = menu.options;
    return [{ type: "message", id: RETRY_MESSAGE, text: RETRY_TEXT }, { ...menu, options: [{ ...again, steps: attempt }, ...others] }];
  }

  /** The guard who saw it: three lines that move on by themselves, then the arrest. */
  function spotted(player, guard) {
    if (ObstacleRunner.isBusy(player)) return;
    const say = (npcId, name, text) => new NpcDialogue(-1, npcId, text, name, ALARMED_HEAD).sendHeld(player);
    ObstacleRunner.run({ player }, [
      // The conversation closes its chatbox as it ends, so the scene starts a tick on.
      { wait: 1 },
      { run: () => StatementDialogue.send(player, SPOTTED_BOX, false) },
      { wait: SPOTTED_TICKS },
      { run: () => say(MALE_SLAVE_NPC_ID, "Male slave", SLAVE_CRY) },
      { wait: CRY_TICKS },
      { run: () => { player.sendMessage(`Slave: ${SLAVE_CRY}`); say(guard.getId(), "Guard", GUARD_CRY); } },
      { wait: CRY_TICKS },
      { run: () => player.sendMessage(`Guard: ${GUARD_CRY}`) },
    ], {
      busyVarbit: true,
      onFinish: (completed) => {
        player.getPacketSender().sendInterfaceRemoval();
        if (completed) guards.arrest(player);
      },
    });
  }

  const holdsDesertClothes = (player) => TAKEN.every(([itemId]) => holds(player, itemId));

  /** Only until the clothes have changed hands: later stages have them. */
  const tradeOpen = (player) => stageOf(player) === Stage.SLAVE_CLOTHES && player.getAttribute(TRADE_OPEN_ATTRIBUTE) === true;

  function openTrade(player) {
    if (!holdsDesertClothes(player)) return;
    setEscaping(player, false); // before the stage, which would show him escaping already
    if (advance(player, Stage.SLAVE_CLOTHES)) player.setAttribute(TRADE_OPEN_ATTRIBUTE, true);
  }

  function trade(event) {
    const { player } = event;
    if (!holdsDesertClothes(player)) {
      event.handled = true;
      event.end = true;
      return;
    }
    const inventory = player.getInventory();
    for (const [itemId, text] of TAKEN) {
      inventory.deleteNumber(itemId, 1);
      player.sendMessage(text);
    }
    for (const itemId of GIVEN) inventory.adds(itemId, 1);
    player.setAttribute(TRADE_OPEN_ATTRIBUTE, false);
    event.box = { items: [Item.SLAVE_ROBE] };
  }

  function attach() {
    api.persistAttribute(ATTEMPTS_ATTRIBUTE, 0);
    api.persistAttribute(TRADE_OPEN_ATTRIBUTE, false);
    api.onNpcDialogueCondition(answerCondition);
    onTalk(api, "line", followLine);
    onTalk(api, "action", followMessage);
  }

  return { attach, showAttempts, tradeOpen };
}

module.exports = { createSlave, MALE_SLAVE_NPC_IDS };
