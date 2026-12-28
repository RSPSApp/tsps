"use strict";

// Wiki 25th Anniversary event, Rewards: the helmet, two tabards, the 5x5 hat and two
// noted half full wine jugs, once per account; Diango keeps the cosmetics retrievable.
const Data = require("./Data.BirthdayAnniversary");
const Progress = require("./Progress.BirthdayAnniversary");
const EventEnding = require("./EventEnding");
const Room = require("./Room.SeasonalEvents");

function items(api) {
  const I = api.core.ItemIdentifiers;
  return Data.REWARDS.map(name => new api.core.Item(I[name], 1));
}
function jugs(api) { return new api.core.Item(api.core.ItemIdentifiers.HALF_FULL_WINE_JUG_2, Data.WINE_JUGS); }
function rows(api) { return [...items(api), jugs(api)].map(item => ({ id: item.getId(), amount: item.getAmount() })); }
/** What keeps the whole reward out of the inventory (Room.SeasonalEvents.js). */
function shortage(api, player) { return Room.shortage(api, player, rows(api)); }
/**
 * Any completed birthday event unlocks these (Wiki: Smooth dance, Crazy dance, Party; Birthday event lists
 * this one as 2026's). The line is the one live sends in Halloween's event.
 */
function unlockEmotes(api, player, announce = true) {
  for (const varbit of ["emote_hotline_bling", "emote_gangnam", "emote_party"]) api.emitCustomEvent("emotes:unlock", { player, varbit, announce });
}
/** This year's four cosmetics, and every earlier birthday event's: Diango gives them all from now on. */
function unlockItems(api, player, announce = false) {
  const names = api.core.CacheDefinitions.getObjNames();
  const request = { player, items: [...items(api).map(item => names.get(item.getId())), ...Data.PREVIOUS_REWARDS], accepted: false };
  api.emitCustomEvent("holiday-rewards:unlock", request);
  if (!request.accepted) api.log("25th Anniversary rewards are not in Diango's holiday catalogue", { items: request.items });
  else if (announce) EventEnding.unlocked(api, player, request.added.filter(name => Data.PREVIOUS_REWARDS.includes(name)));
}
/** `announce`: the earlier events' items get live's line each, as this year's are handed over. */
function unlock(api, player, announce) {
  unlockItems(api, player, announce);
  unlockEmotes(api, player);
}
function grant(api, { player }) {
  if (Progress.rewarded(player) || !Progress.complete(player)) return;
  // All or nothing: a full inventory leaves the reward waiting with Wizard Gary.
  if (shortage(api, player)) return;
  // EventScheduler's grant adds the items all or nothing and records the once-per-account
  // completion. Diango's unlock stays separate, as before: a refused unlock is logged and
  // does not hold back the items.
  const request = { player, eventKey: Data.EVENT_KEY, completion: Data.EVENT_KEY,
    rewards: rows(api).map(({ id, amount }) => ({ itemId: id, amount })) };
  api.emitCustomEvent("events:grant-reward", request);
  if (request.granted !== true) {
    // The completion is recorded but the progress is not (a rolled-back save): the rewards were
    // already given, so settle the progress rather than leave Gary holding a second set, and send
    // Diango's unlock again as settle() does (the save may predate it).
    if (request.reason === "already-complete") {
      Progress.markRewarded(player);
      Progress.advance(api, player, "rewarding", "complete");
      unlock(api, player);
    }
    return;
  }
  Progress.markRewarded(player);
  Progress.advance(api, player, "rewarding", "complete");
  unlock(api, player, true);
}
function record(api, player) {
  api.emitCustomEvent("events:record-completion", { player, completion: Data.EVENT_KEY });
}
/** Saves rewarded before EventScheduler kept completions, or before the earlier years' items, catch up on login. */
function importClaim(api, { player }) {
  if (!Progress.rewarded(player)) return;
  record(api, player);
  unlockItems(api, player);
  unlockEmotes(api, player, false);
}
/**
 * After the window, a player who finished but never had room for the hand-out keeps the
 * cosmetics through Diango. The reward is then settled, so a reopened window cannot hand
 * out a second set on top of Diango's (the jugs are not Diango items and are not reissued).
 */
function settle(api, { player }) {
  if (!Progress.complete(player) || Progress.rewarded(player)) return;
  Progress.markRewarded(player);
  record(api, player);
  Progress.advance(api, player, "rewarding", "complete");
  unlock(api, player);
}
function space(api, request) { request.short = shortage(api, request.player); }

module.exports = { grant, settle, importClaim, space };
