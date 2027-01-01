"use strict";

/**
 * Keeps the kingdom current: the owed days are paid, and the visit recorded (no collection after 30 days without one),
 * when the player arrives on Miscellania or Etceteria or logs in there. A login elsewhere leaves them owed: in rsprox 1757,
 * 1768, 1835, 1858 and 1885 (rev 227, Leagues V) approval first moves as the player gets to the islands, long after the login
 * (ticks 15978, 11721, 6476, 31463 and 5526). Whatever else reads the kingdom from afar catches up first (Common.catchUp).
 * All of it is worked out from saved days, so nothing runs per player between visits.
 */

const Common = require("./Common.ManagingMiscellania");
const Display = require("./Display.ManagingMiscellania");

/** Start the kingdom's clock when the player becomes regent, even if they leave without talking to Ghrim. */
function onCompletion({ player, key }) {
  if (key !== "throne_of_miscellania") return;
  if (player.getAttribute(Common.KINGDOM_ATTRIBUTE) == null) {
    // d98bfe20 t975. A regent who already managed a Pocket Kingdom keeps their assignments.
    const kingdom = Common.freshKingdom(Common.today());
    Object.assign(kingdom.workers, { wood: 2, fish: 2, herbs: 2, mine: 2 });
    Common.save(player, kingdom);
  }
  Display.snapshot(player, Common.varbits(), Common.kingdomOf(player));
}

function onLogin({ player }) {
  const rule = Common.rules(player);
  if (rule.ruler !== true) return;
  // A login away from the islands shows the saved figures without paying the days owed.
  Display.snapshot(player, Common.varbits(), Common.kingdomOf(player));
  if (Common.visiting(player, rule)) Common.catchUp(player);
}

function onMapSquareChange({ player }) {
  if (player && Common.onIslands(player)) Common.catchUp(player);
}

/** "miscellania:pay-days": content that moves approval from afar has the owed days paid now (the bottle of the endless night). */
function payOwedDays({ player }) {
  if (player) Common.catchUp(player);
}

/** agent:advance-time: the kingdom's last pay day (and hour) and visit move back by the whole days (hours) skipped. */
function advanceTime(event) {
  const days = Math.floor(event.ms / Common.DAY_MS);
  const player = event.player;
  if (!player || !Common.ruler(player)) return;
  const kingdom = Common.kingdomOf(player);
  const hours = Number.isInteger(kingdom.lastHour) ? Math.floor(event.ms / Common.HOUR_MS) : 0;
  if (days <= 0 && hours <= 0) return;
  Common.save(player, { ...kingdom, lastDay: kingdom.lastDay - days, lastVisitDay: kingdom.lastVisitDay - days,
    ...(hours > 0 ? { lastHour: kingdom.lastHour - hours } : {}) });
  if (Common.visiting(player)) Common.catchUp(player);
  event.handledBy.push("ManagingMiscellania");
}

module.exports = function registerSession(api) {
  Common.bind(api);
  api.persistAttribute(Common.KINGDOM_ATTRIBUTE, null);
  api.onCustomEvent("quest:completed", onCompletion);
  api.onPlayerLogin(onLogin);
  api.onPlayerMapSquareChange(onMapSquareChange);
  api.onCustomEvent("miscellania:pay-days", payOwedDays);
  api.onCustomEvent("agent:advance-time", advanceTime);
};

module.exports._test = { onLogin, onMapSquareChange, payOwedDays, advanceTime };
