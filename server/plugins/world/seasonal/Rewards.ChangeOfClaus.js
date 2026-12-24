"use strict";

// 2026 Christmas event rewards (Wiki, Rewards): the wrapping paper and pyjamas, and two noted of each partyhat, santa
// hat and Christmas cracker, which accounts under 24 hours of play time claim from Anti-Santa later. Finishing also
// opens every earlier Christmas event's items at Diango, last year's included.
const Progress = require("./Progress.ChangeOfClaus");
const { UNLOCKS: PREVIOUS } = require("./Rewards.ChristmasDinner");
const { rewards } = require("./data/christmas-2026-scene.json");
const { STAGE } = Progress;
const COMPLETION = Progress.BUNDLE;
const TRADEABLES_COMPLETION = "christmas-2026-tradeables";
const UNLOCKS = Object.freeze([...PREVIOUS, ...rewards.items]);
// IF_SETCOLOUR takes packed RGB555: the scroll's dark red title.
const TITLE_COLOUR = 16 << 10;
const HOUR_SECONDS = 3600;
const scrolls = new WeakSet();

function playSeconds(api, player) {
  const request = { player };
  api.emitCustomEvent("player:lifetime-seconds", request);
  return Number.isFinite(request.seconds) ? request.seconds : 0;
}
function eligibleForTradeables(api, player) { return playSeconds(api, player) >= rewards.tradeablePlaySeconds; }
/** Whole hours still to play before the tradeable rewards, rounded up. */
function hoursLeft(api, player) {
  return Math.max(0, Math.ceil((rewards.tradeablePlaySeconds - playSeconds(api, player)) / HOUR_SECONDS));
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
  if (state.stage === STAGE.RETREAT) return rows(api, { cosmetics: true, tradeables });
  return state.stage === STAGE.COMPLETE ? rows(api, { cosmetics: false, tradeables }) : [];
}
/** Free slots still missing for `list`, planned on a copy of the inventory; 0 when all of it fits. */
function missingSlots(api, player, list) {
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
/** Finishes the event: every reward or none. Returns the rows given, or false. */
function claim(api, player) {
  if (!player.isRegistered() || player.getHitpoints() <= 0 || Progress.read(player).stage !== STAGE.RETREAT) return false;
  const list = due(api, player), tradeables = list.some(row => !row.cosmetic);
  if (missingSlots(api, player, list) > 0) return false;
  const settle = claimed => Progress.update(api, player, state =>
    state.stage === STAGE.RETREAT && (state.stage = STAGE.COMPLETE, state.tradeableClaimed = claimed, true));
  const result = grant(api, player, COMPLETION, list, [...UNLOCKS]);
  if (!result.granted) {
    // Recorded as finished but the progress says otherwise (a rolled-back save): the rewards are already out.
    if (result.reason === "already-complete") settle(completed(api, player, TRADEABLES_COMPLETION));
    return false;
  }
  settle(tradeables);
  if (tradeables) record(api, player, TRADEABLES_COMPLETION);
  for (const row of list) if (row.cosmetic) {
    player.sendMessage("You've received a holiday item: <col=e00a19>" + api.core.CacheDefinitions.getItem(row.id).name);
  }
  return list;
}
/** Whether a finished player still has the tradeable rewards to collect, now or once they have played enough. */
function tradeablesOwed(player) {
  const state = Progress.read(player);
  return state.stage === STAGE.COMPLETE && !state.tradeableClaimed;
}
/** The tradeable rewards for a player who had not played long enough when they finished. */
function claimTradeables(api, player) {
  const list = due(api, player);
  if (!tradeablesOwed(player) || !list.length || missingSlots(api, player, list) > 0) return false;
  const result = grant(api, player, TRADEABLES_COMPLETION, list);
  if (!result.granted && result.reason !== "already-complete") return false;
  Progress.update(api, player, state => !state.tradeableClaimed && (state.tradeableClaimed = true));
  return result.granted === true;
}

function show(api, player) {
  const cache = api.core.CacheDefinitions, sender = player.getPacketSender();
  const component = name => cache.getComponentId("eventscroll:" + name);
  sender.sendInterface(cache.getInterfaceId("eventscroll"));
  sender.sendString(rewards.title, component("event_title"));
  sender.sendInterfaceColour(component("event_title"), TITLE_COLOUR);
  sender.sendString(rewards.scroll.map(name => "- " + name).join("<br>"), component("event_rewards"));
  sender.sendString(rewards.farewell, component("event_farewell_text"));
  sender.sendInterfaceModel(component("event_model"), Progress.itemId(api, rewards.model), 10);
  sender.sendInterfaceModel(component("event_type_model"), Progress.itemId(api, rewards.typeModel), 10);
  scrolls.add(player);
}
function close(api, event) {
  const { player } = event, cache = api.core.CacheDefinitions;
  if (!scrolls.has(player) || player.getInterfaceId() !== cache.getInterfaceId("eventscroll") ||
    event.buttonId !== cache.getComponentId("eventscroll:close_button")) return;
  event.handled = true;
  if ((event.opId ?? event.action) !== 1) return;
  scrolls.delete(player);
  player.getPacketSender().sendInterfaceRemoval();
}

module.exports = {
  COMPLETION, TRADEABLES_COMPLETION, UNLOCKS, due, missingSlots, eligibleForTradeables, hoursLeft, tradeablesOwed,
  importClaim, claim, claimTradeables, show, close,
};
