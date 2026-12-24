"use strict";

/** The repeat-kill guard of the blood money rewards: the PvP world's streaks and Deadman's kills. */
const { canonicalAddress } = require("../../src/main/typescript/elvarg/util/IpAddress");

/** The host address every bot shares (plugins/bots/Spawn.Bots.js sets it at login). */
const BOT_HOST = "bot";
const RECENT_KILL_TARGET_LIMIT = 5;

/**
 * Who a kill was on, for the repeat-kill guard: a player's host address in one spelling, so alts on one connection count as one target. Every
 * account on the shared bot host is keyed by its account instead: two bots are two targets, and the same bot twice
 * is one.
 */
function guardKey(player) {
  const host = player?.getHostAddress?.() || undefined;
  if (host === BOT_HOST) {
    const username = player.getUsername?.();
    return username ? `bot:${String(username).toLowerCase()}` : undefined;
  }
  return host && canonicalAddress(host);
}

function recentKills(player, attribute) {
  let kills = player.getAttribute(attribute);
  if (!Array.isArray(kills)) {
    kills = [];
    player.setAttribute(attribute, kills);
  }
  return kills;
}

/** Whether a kill of `victim` pays nothing: the killer's own connection, or one of their last few targets. */
function isRepeatKill(killer, victim, attribute) {
  const victimKey = guardKey(victim);
  if (!victimKey) return false;
  // The list is saved with the character, so an entry can predate the one spelling guardKey now gives.
  return guardKey(killer) === victimKey || recentKills(killer, attribute).some((key) => canonicalAddress(key) === victimKey);
}

function trackRecentKill(killer, victim, attribute) {
  const victimKey = guardKey(victim);
  if (!killer || !victimKey) return;
  const kills = recentKills(killer, attribute);
  if (kills.length >= RECENT_KILL_TARGET_LIMIT) kills.shift();
  kills.push(victimKey);
}

module.exports = { isRepeatKill, trackRecentKill };
