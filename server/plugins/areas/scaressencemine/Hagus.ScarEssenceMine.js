"use strict";

/**
 * Hagus (Wiki Transcript:Hagus): his talk gives leave to use the mine once it reaches the coffer, he buys extracts back
 * at 90% of their cost, and he takes up to 1,000 wrath runes. His words are the transcript's; here are the steps it
 * leaves to the reader (the refund's amounts, the runes handed over) and how far his talk got.
 */
const Common = require("./Common.ScarEssenceMine");

const GREETING = "What?! What do you want?";
const COFFER_LINE = "But for extracts, you've got to pay up.";
const USING = "using-items-on-him-";
const USED_BEFORE = `${USING}any-item-before-progressing-through-all-his-standard-dialogue`;
const REFUND_MESSAGE = "You give Hagus the extract, and he gives [X] coins back.";
const HAND_OVER_WRATH = "You hand Hagus a wrath rune.";
const IRONMAN = "If the player is an ironman";
const NOT_IRONMAN = "If the player is not an ironman";
const FIRST_WRATH = "If using one on Hagus for the 1st time:";
const WRATH_GIVEN = /^If using one on Hagus after giving him ([\d,]+)(?:-([\d,]+))? wrath runes:$/;

/** What the player has out with him: the extract on offer and how many, or the wrath runes given before this one. */
const offers = new WeakMap();

const isHagus = (npcId) => npcId === Common.core.NpcIdentifiers.HAGUS;

function isIronman(player) {
  const query = { player, mode: null };
  Common.api.emitCustomEvent("ironman:mode", query);
  return Boolean(query.mode) && query.mode !== "none";
}

function useItem(event) {
  if (event.handled || !isHagus(event.target?.getId?.())) return;
  event.handled = true;
  const { player, itemId, target } = event;
  const { WRATH_RUNE, BLOOD_RUNE } = Common.core.ItemIdentifiers;
  const extract = Common.extracts.find((entry) => entry.itemId === itemId);
  offers.set(player, { extract, amount: 0, wrathRunes: Common.wrathRunes(player) });
  if (Common.permission(player) < Common.PERMITTED) Common.playHagus(player, USED_BEFORE, target);
  else if (extract) Common.playHagus(player, `${USING}${extract.key}-extract`, target);
  else if (itemId === WRATH_RUNE) Common.playHagus(player, `${USING}wrath-rune`, target);
  else if (itemId === BLOOD_RUNE) Common.playHagus(player, `${USING}blood-rune`, target);
  else Common.playHagus(player, `${USING}any-other-item`, target);
}

function trackTalk(request) {
  if (!isHagus(request.npcId)) return;
  const text = String(request.text ?? "");
  // The refusal for a player who has not met him names its speaker "Stranger": his head either way.
  if (text.startsWith("What are you doing? I didn't say")) request.speakerId = request.npcId;
  if (text === GREETING) Common.permit(request.player, Common.MET);
  else if (text.startsWith(COFFER_LINE)) Common.permit(request.player, Common.PERMITTED);
}

function answerCondition({ player, npcId, text }) {
  if (!isHagus(npcId)) return null;
  if (text === IRONMAN) return isIronman(player);
  if (text === NOT_IRONMAN) return !isIronman(player);
  const offer = offers.get(player);
  if (text === "If the player entered 0:") return !(offer?.amount > 0);
  if (text === "If the player entered 1 or more:") return offer?.amount > 0;
  const given = offer?.wrathRunes ?? Common.wrathRunes(player);
  if (text === FIRST_WRATH) return given === 0;
  const range = WRATH_GIVEN.exec(text);
  if (!range) return null;
  const [from, to] = [range[1], range[2]].map((value) => (value === undefined ? Infinity : Number(value.replace(/,/g, ""))));
  return given >= from && given <= to;
}

/** The refund question: the amount entered and what it pays. */
function priceRefund(request) {
  if (!isHagus(request.npcId) || !String(request.prompt).startsWith("Refund 1 ")) return;
  const { extract, amount } = offers.get(request.player) ?? {};
  if (!extract) return;
  request.prompt = `Refund ${amount} ${extract.name}${amount === 1 ? "" : "s"} at ${Common.data.refundPercent}% of the original cost?`;
  request.options = request.options.map((option) =>
    ({ ...option, text: option.text.replace("[X]", Common.number(Common.refund(extract, amount))) }));
}

function runStep(event) {
  if (!isHagus(event.npcId)) return;
  if (event.action === "open_interface" && event.target === "Refund") askRefund(event);
  else if (event.kind === "message") showMessage(event);
}

function askRefund(event) {
  const { player } = event;
  event.handled = true;
  event.wait = (resume) => {
    player.setEnteredAmountAction({
      acceptsZero: true, // he has a line for 0
      execute: (wanted) => {
        const offer = offers.get(player);
        if (!offer?.extract) return;
        offer.amount = Math.max(0, Math.min(Math.floor(Number(wanted)) || 0, Common.held(player, offer.extract.itemId)));
        resume();
      },
    });
    player.getPacketSender().sendEnterAmountPrompt("How many extracts would you like to refund?");
  };
}

/** The transcript's narration as message boxes, with the item it shows; two of them hand something over. */
function showMessage(event) {
  const { player } = event;
  const { COINS, TAINTED_ESSENCE_CHUNK, WARPED_EXTRACT, WRATH_RUNE, BLOOD_RUNE } = Common.core.ItemIdentifiers;
  const offer = offers.get(player);
  const text = String(event.text ?? "");
  if (text === REFUND_MESSAGE) refundExtracts(event, offer, COINS);
  else if (text === HAND_OVER_WRATH) takeWrathRune(event, WRATH_RUNE);
  else if (text.startsWith("You show Hagus") && offer?.extract) event.box = { items: [offer.extract.itemId] };
  else if (text.startsWith("You show Hagus")) event.box = { items: [text.includes("wrath") ? WRATH_RUNE : BLOOD_RUNE] };
  else if (text === "Hagus shows you some tainted essence.") event.box = { items: [TAINTED_ESSENCE_CHUNK] };
  else if (text === "Hagus shows you one of the extracts.") event.box = { items: [WARPED_EXTRACT] };
  else event.box = { statement: true };
}

function stop(event, text) {
  event.handled = true;
  event.end = true;
  if (text) event.player.sendMessage(text);
}

/** The extracts may have moved since the amount was typed, so both sides are checked again here. */
function refundExtracts(event, offer, coins) {
  const { player } = event;
  const { extract, amount } = offer ?? {};
  if (!extract || !(amount > 0) || Common.held(player, extract.itemId) < amount) return stop(event);
  const paid = Common.refund(extract, amount);
  // All of it has to fit once the extracts have gone: the last one frees its slot, and a stack stops at 2,147,483,647.
  const after = new Common.core.Inventory(player).setItems(player.getInventory().getCopiedItems());
  after.deleted(extract.itemId, amount, false);
  if (after.getAddableAmount(new Common.core.Item(coins, paid)) < paid) return stop(event, Common.NO_ROOM);
  player.getInventory().deleteNumber(extract.itemId, amount);
  Common.give(player, coins, paid);
  offer.amount = 0;
  event.text = `You give Hagus the extract${amount === 1 ? "" : "s"}, and he gives ${Common.number(paid)} coins back.`;
  event.box = { items: [extract.itemId, coins] };
}

function takeWrathRune(event, wrathRune) {
  const { player } = event;
  const given = Common.wrathRunes(player);
  if (given >= Common.data.wrathRuneLimit || Common.held(player, wrathRune) < 1) return stop(event);
  player.getInventory().deleteNumber(wrathRune, 1);
  player.setAttribute(Common.WRATH_RUNES_ATTRIBUTE, given + 1);
  event.box = { items: [wrathRune] };
}

function attach(api) {
  api.onItemOnNpc(useItem);
  api.onCustomEvent("npc-dialogue:line", trackTalk);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", priceRefund);
  api.onCustomEvent("npc-dialogue:action", runStep);
}

module.exports = { attach };
