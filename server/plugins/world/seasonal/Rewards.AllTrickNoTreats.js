"use strict";

// 2026 Halloween event rewards (Wiki, Rewards): the vampyre costume, and two noted pumpkins and coloured halloween
// masks, which accounts under 24 hours of play time claim later. Every earlier Halloween event's items open at Diango
// when Angel and Henja ask for a costume.
const Progress = require("./Progress.AllTrickNoTreats");
const Previous = require("./Rewards.HalloweenEvents");
const { eventRewards: LAST_YEAR } = require("./data/halloween-2025-scene.json");
const EventEnding = require("./EventEnding");
const { rewards } = require("./data/halloween-2026-scene.json");
const { STAGE } = Progress;
const COMPLETION = Progress.BUNDLE;
const TRADEABLES_COMPLETION = "halloween-2026-tradeables";

function eligibleForTradeables(api, player) {
  const request = { player };
  api.emitCustomEvent("player:lifetime-seconds", request);
  return Number.isFinite(request.seconds) && request.seconds >= rewards.tradeablePlaySeconds;
}
/** Every earlier Halloween event's rewards, last year's included. */
function unlockPrevious(api, player) {
  const request = { player, items: [...LAST_YEAR] };
  api.emitCustomEvent("holiday-rewards:unlock", request);
  return Previous.unlockPrevious(api, player) && request.accepted === true;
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
  if (state.stage === STAGE.SAVED) return rows(api, { cosmetics: true, tradeables });
  return state.stage === STAGE.COMPLETE ? rows(api, { cosmetics: false, tradeables }) : [];
}
/** Free slots still missing for what is owed, planned on a copy of the inventory; 0 when all of it fits. */
function missingSlots(api, player, list = due(api, player)) {
  const copy = new api.core.Inventory(player).setItems(player.getInventory().getCopiedItems());
  let missing = 0;
  for (const row of list) {
    const item = new api.core.Item(row.id, row.amount);
    if (copy.getAddableAmount(item) === row.amount) copy.add(item, false);
    else missing++;
  }
  return missing;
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
  if (!player.isRegistered() || player.getHitpoints() <= 0 || Progress.read(player).stage !== STAGE.SAVED) return false;
  const list = due(api, player), tradeables = list.some(row => !row.cosmetic);
  if (missingSlots(api, player, list) > 0) return false;
  const settle = claimed => Progress.update(api, player, state =>
    state.stage === STAGE.SAVED && (state.stage = STAGE.COMPLETE, state.tradeableClaimed = claimed, true));
  const result = grant(api, player, COMPLETION, list, [...rewards.items]);
  if (!result.granted) {
    // Recorded as finished but the progress says otherwise (a rolled-back save): the rewards are already out.
    if (result.reason === "already-complete") settle(completed(api, player, TRADEABLES_COMPLETION));
    return false;
  }
  settle(tradeables);
  if (tradeables) record(api, player, TRADEABLES_COMPLETION);
  EventEnding.received(api, player, list.filter(row => row.cosmetic).map(row => row.id));
  EventEnding.completed(player, rewards);
  return true;
}
/** The tradeable rewards for a player who had not played long enough when they finished; false when none are due. */
function claimTradeables(api, player) {
  const list = due(api, player);
  if (Progress.read(player).stage !== STAGE.COMPLETE || !list.length || missingSlots(api, player, list) > 0) return false;
  const result = grant(api, player, TRADEABLES_COMPLETION, list);
  if (!result.granted && result.reason !== "already-complete") return false;
  Progress.update(api, player, state => !state.tradeableClaimed && (state.tradeableClaimed = true));
  return result.granted === true;
}

function show(api, player) { EventEnding.show(api, player, rewards); }

module.exports = { COMPLETION, TRADEABLES_COMPLETION, unlockPrevious, due, missingSlots, importClaim, claim, claimTradeables, show };
