"use strict";

// 2024 Halloween event rewards (Wiki, Rewards): the beige pumpkin head, the scarecrow shirt and the scarecrow, and two
// noted pumpkins and coloured halloween masks, which accounts under 24 hours of play time claim later. The items
// of all earlier Halloween events open at Diango with them.
const Progress = require("./Progress.PumpkinByNumbers");
const Previous = require("./Rewards.HalloweenEvents");
const EventEnding = require("./EventEnding");
const { rewards } = require("./data/halloween-2024-scene.json");
const { STAGE } = Progress;
const COMPLETION = Progress.BUNDLE;
const TRADEABLES_COMPLETION = "halloween-2024-tradeables";

function eligibleForTradeables(api, player) {
  const request = { player };
  api.emitCustomEvent("player:lifetime-seconds", request);
  return Number.isFinite(request.seconds) && request.seconds >= rewards.tradeablePlaySeconds;
}
function rows(api, { cosmetics, tradeables }) {
  const row = (symbol, amount, cosmetic) => ({ id: Progress.itemId(api, symbol), amount, cosmetic });
  return [
    ...(cosmetics ? rewards.items.map(symbol => row(symbol, 1, true)) : []),
    ...(tradeables ? rewards.tradeables.map(symbol => row(symbol, rewards.tradeableAmount, false)) : []),
  ];
}
/** What the player is owed now: everything on finishing, the tradeables alone afterwards. */
function due(api, player) {
  const state = Progress.read(player), tradeables = !state.tradeableClaimed && eligibleForTradeables(api, player);
  if (state.stage === STAGE.READY) return rows(api, { cosmetics: true, tradeables });
  return state.stage === STAGE.COMPLETE ? rows(api, { cosmetics: false, tradeables }) : [];
}
/**
 * What keeps the owed items out of the inventory, planned on a copy of it: `slots`, the free slots still missing, and
 * `stacks`, the ids of the stacks in it that can't take as many more. null when all of it fits.
 */
function shortage(api, player, list = due(api, player)) {
  const copy = new api.core.Inventory(player).setItems(player.getInventory().getCopiedItems()), short = { slots: 0, stacks: [] };
  for (const row of list) {
    const item = new api.core.Item(row.id, row.amount);
    if (copy.getAddableAmount(item) === row.amount) copy.add(item, false);
    else if (item.getDefinition().isStackable() && copy.getAmount(row.id) > 0) short.stacks.push(row.id);
    else short.slots++;
  }
  return short.slots || short.stacks.length ? short : null;
}
function grant(api, player, completion, list, unlock = []) {
  const request = { player, eventKey: Progress.BUNDLE, completion, unlock, rewards: list.map(row => ({ itemId: row.id, amount: row.amount })) };
  api.emitCustomEvent("events:grant-reward", request);
  return request;
}
function completed(api, player, completion) {
  const request = { player, completion };
  api.emitCustomEvent("events:completed", request);
  return request.completed === true;
}
function record(api, player, completion) { api.emitCustomEvent("events:record-completion", { player, completion }); }
/** Progress saved without its scheduler completions gets them back at login. */
function importClaim(api, { player }) {
  const state = Progress.read(player);
  if (state.stage === STAGE.COMPLETE) record(api, player, COMPLETION);
  if (state.tradeableClaimed) record(api, player, TRADEABLES_COMPLETION);
}
/** Finishes the event: every reward or none. */
function claim(api, player) {
  if (!player.isRegistered() || player.getHitpoints() <= 0 || Progress.read(player).stage !== STAGE.READY) return false;
  const list = due(api, player), tradeables = list.some(row => !row.cosmetic);
  if (shortage(api, player, list)) return false;
  const settle = claimed => Progress.update(api, player, state =>
    state.stage === STAGE.READY && (state.stage = STAGE.COMPLETE, state.tradeableClaimed = claimed, true));
  const result = grant(api, player, COMPLETION, list, [...rewards.items]);
  if (!result.granted) {
    // Recorded as finished but the progress says otherwise (a rolled-back save): the rewards are already out.
    if (result.reason === "already-complete") settle(completed(api, player, TRADEABLES_COMPLETION));
    return false;
  }
  settle(tradeables);
  if (tradeables) record(api, player, TRADEABLES_COMPLETION);
  Previous.unlockPrevious(api, player);
  EventEnding.received(api, player, list.filter(row => row.cosmetic).map(row => row.id));
  EventEnding.completed(player, rewards);
  return true;
}
/** The tradeable rewards for a player who had not played long enough when they finished; false when none are due. */
function claimTradeables(api, player) {
  const list = due(api, player);
  if (Progress.read(player).stage !== STAGE.COMPLETE || !list.length || shortage(api, player, list)) return false;
  const result = grant(api, player, TRADEABLES_COMPLETION, list);
  if (!result.granted && result.reason !== "already-complete") return false;
  Progress.update(api, player, state => !state.tradeableClaimed && (state.tradeableClaimed = true));
  return result.granted === true;
}

function show(api, player) { EventEnding.show(api, player, rewards); }

module.exports = { COMPLETION, TRADEABLES_COMPLETION, due, shortage, importClaim, claim, claimTradeables, show };
