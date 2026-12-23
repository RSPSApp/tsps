"use strict";

/**
 * Odovacar, the travelling banker in Tarn's Lair: 100 coins for each use of the bank or the collection box.
 *
 * His talk is the generated transcript (npc-dialogues.json, untouched), which has a variant with and one without
 * 100 coins in the inventory; this picks between them, answers its conditions and charges for its bank actions.
 *
 * Captured (LairOfTarnRazorlor.bin ticks 238-283, local capture 3085 ticks 7860 and 12110-12133): "Here's 100 coins.
 * Let me access my account now." takes 100 coins on the continue, with "You pay 100 coins to use the travelling bank.",
 * and opens the bank on the same tick. Not captured, from the transcript and the Wiki (Odovacar): his Bank and Collect
 * ops, the collection box, and the no-coins answers (his own lines from the transcript's coinless variant).
 *
 * Without this plugin the transcript's bank step reached BankBooths, which opens the bank for free for any NPC with a
 * Bank op, and his Bank and Collect ops did nothing. BankBooths and the Grand Exchange still do the opening.
 *
 * The fee is taken as the bank or the box opens, so one that a Bank PIN's keypad or question holds back costs nothing
 * until then. Ours: no recording or Wiki text shows him with a PIN.
 */
const NAME = "Odovacar";
const FEE = 100;
const COINS = 995;
const PAID_ATTRIBUTE = "odovacar:paid";
const COLLECTION_TARGET = "Grand Exchange collection box";
const WITH_COINS = "standard-dialogue-with-at-least-100-coins-in-your-inventory";
const WITHOUT_COINS = "standard-dialogue-without-at-least-100-coins-in-your-inventory";
const NEVER_PAID = /never paid Odovacar/i;
// "If the player is an ultimate iron man/iron woman:" and the line "As an Ultimate Iron [Man/Woman] ...".
const ULTIMATE = /ultimate iron ?\[?(man|woman)/i;
const ULTIMATE_MESSAGE = (woman) => `As an Ultimate Iron ${woman ? "Woman" : "Man"} you cannot use the bank.`;
const PAID_MESSAGE = "You pay 100 coins to use the travelling bank.";
const NO_FUNDS_BANK = "I'm afraid you don't have the necessary funds with you at this time so I can't allow you to access your " +
  "account. Please come again, when you have 100 gold to cover the fee.";
const NO_FUNDS_COLLECT = "I'm afraid you don't have the necessary funds with you at this time so I can't allow you to collect " +
  "your items. Please come again, when you have 100 gold to cover the fee.";

/** Further from him than this, a bank that opens is another one. */
const NEAR = 15;

let api = null;
let core = null;
/** Players who asked for a service -> { npc, groupId }: his fee falls due as that interface opens. */
const due = new WeakMap();

const isOdovacar = (definition) => definition?.getName?.() === NAME;

function coins(player) {
  return player.getInventory().getAmount(COINS);
}

function charge(player) {
  if (coins(player) < FEE) return false;
  player.getInventory().delete(COINS, FEE);
  player.setAttribute(PAID_ATTRIBUTE, true);
  player.sendMessage(PAID_MESSAGE);
  return true;
}

/** What the player asked him for, while still by him. */
function dueFor(player) {
  const asked = due.get(player);
  if (!asked) return null;
  if (asked.npc && !player.getLocation().isWithinDistance(asked.npc.getLocation(), NEAR)) return null;
  return asked;
}

const bankGroup = () => core.Bank.MAIN_INTERFACE_ID;
const collectionGroup = () => core.CacheDefinitions.getInterfaceId("ge_collect");

/** "interface:opened": the bank or the box he was asked for. */
function opened({ player, groupId }) {
  if (dueFor(player)?.groupId !== groupId) return;
  due.delete(player);
  charge(player);
}

/** The bank, or the box, is about to open: not if the coins are gone by the time the PIN is entered. */
function stillFunded(player, groupId) {
  if (coins(player) >= FEE || dueFor(player)?.groupId !== groupId) return true;
  const { npc } = due.get(player);
  due.delete(player);
  refuse(player, npc, groupId === bankGroup() ? NO_FUNDS_BANK : NO_FUNDS_COLLECT);
  return false;
}

function canBank(event) {
  if (event.source === "open" && event.allow === null && !stillFunded(event.player, bankGroup())) event.allow = false;
}

function canCollect(request) {
  if (!request.allow || stillFunded(request.player, collectionGroup())) return;
  request.allow = false;
  request.message = null;
}

function variant({ player, definition }) {
  if (!isOdovacar(definition)) return null;
  return coins(player) >= FEE ? WITH_COINS : WITHOUT_COINS;
}

function isUltimateIronman(player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode === "ultimate" || player.getAttribute?.("ironman:mode") === "ultimate";
}

/**
 * His transcript's two conditions. Left unanswered, the ultimate iron man one was taken as the fallback and ended the
 * chat with its message before the bank step.
 */
function condition({ player, definition, text }) {
  if (!isOdovacar(definition)) return null;
  const line = String(text ?? "");
  if (NEVER_PAID.test(line)) return player.getAttribute(PAID_ATTRIBUTE) !== true;
  if (ULTIMATE.test(line)) return isUltimateIronman(player);
  return null;
}

function refuse(player, npc, line) {
  const { DialogueChainBuilder, NpcDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npc?.getId?.() ?? 8133, line)));
}

/** The transcript's bank step: opened by BankBooths, and charged as it opens. */
function bankAction(event) {
  if (event.handled || event.action !== "open_interface" || event.target !== "Bank" || !isOdovacar(event.definition)) return;
  if (coins(event.player) >= FEE) {
    due.set(event.player, { npc: event.npc, groupId: bankGroup() });
    return;
  }
  event.handled = true;
  refuse(event.player, event.npc, NO_FUNDS_BANK);
}

const isWoman = (player) => player.getAppearance?.()?.isMale?.() === false;

/**
 * Ultimate ironmen can use neither his bank nor his collection box, but he still takes the 100 coins from one who asks
 * for either and carries them (Wiki: Odovacar, its Bug note).
 */
function refuseUltimate(player, message) {
  if (coins(player) >= FEE) charge(player);
  player.sendMessage(message(isWoman(player)));
}

/** The transcript's ultimate iron man line, before its bank or collect step: the fee is taken all the same. */
function ultimateMessage(event) {
  if (event.kind !== "message" || !ULTIMATE.test(String(event.text ?? "")) || !isOdovacar(event.definition)) return;
  if (coins(event.player) >= FEE) charge(event.player);
}

/** The box, once the Grand Exchange was asked for it: the fee follows, or waits for a Bank PIN. */
function chargeCollection(player, npc) {
  if (player.getInterfaceId() === collectionGroup()) charge(player);
  else due.set(player, { npc, groupId: collectionGroup() });
}

/** The transcript's collect step: the Grand Exchange has opened the box by now. */
function collectAction(event) {
  if (event.action !== "open_interface" || event.target !== COLLECTION_TARGET || !isOdovacar(event.definition)) return;
  if (isUltimateIronman(event.player)) {
    event.player.getPacketSender().sendInterfaceRemoval();
    refuseUltimate(event.player, ULTIMATE_MESSAGE);
    return;
  }
  chargeCollection(event.player, event.npc);
}

function bankOp({ player, npc }) {
  if (isUltimateIronman(player)) {
    refuseUltimate(player, ULTIMATE_MESSAGE);
    return true;
  }
  if (coins(player) < FEE) {
    refuse(player, npc, NO_FUNDS_BANK);
    return true;
  }
  due.set(player, { npc, groupId: bankGroup() });
  player.getBank(player.getCurrentBankTab()).open();
  return true;
}

function collectOp({ player, npc }) {
  if (isUltimateIronman(player)) {
    refuseUltimate(player, ULTIMATE_MESSAGE);
    return true;
  }
  if (coins(player) < FEE) {
    refuse(player, npc, NO_FUNDS_COLLECT);
    return true;
  }
  const request = { player, npc, action: "open_interface", target: COLLECTION_TARGET, handled: false };
  api.emitCustomEvent("npc-dialogue:action", request);
  if (request.handled) chargeCollection(player, npc);
  return true;
}

module.exports = {
  name: "Odovacar",
  description: "Odovacar, Tarn's Lair's travelling banker: 100 coins for the bank or the collection box.",
  members: true,
  register(registry) {
    api = registry;
    core = registry.core;
    registry.persistAttribute(PAID_ATTRIBUTE, false);
    registry.onNpcDialogueVariant(variant);
    registry.onNpcDialogueCondition(condition);
    registry.onCustomEvent("npc-dialogue:action", bankAction);
    registry.onCustomEvent("npc-dialogue:action", collectAction);
    registry.onCustomEvent("npc-dialogue:action", ultimateMessage);
    registry.onCustomEvent("interface:opened", opened);
    registry.onCanBank(canBank);
    registry.onCustomEvent("grand-exchange:can-open", canCollect);
    registry.onNpcInteraction(NAME, { Bank: bankOp, Collect: collectOp });
  },
  _test: { variant, condition, bankAction, collectAction, ultimateMessage, bankOp, collectOp, FEE, PAID_MESSAGE },
};
