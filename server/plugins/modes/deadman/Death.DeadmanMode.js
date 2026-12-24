"use strict";

/**
 * Permanent Deadman's death rules (https://oldschool.runescape.wiki/w/Deadman_Mode#Death, "Blood money"):
 * - no item is protected on a PvP death and Protect Item cannot be used. A PvM death keeps the three most
 *   valuable items, none when skulled (the usual count without Protect Item);
 * - a PvM death outside an instance drops unprotected tradeable items to the floor, food in the Wilderness too
 *   (recorded: rsprox.com, rev 241, 387b0757f46c45e29ae209dbb689dc90@3146), and sends the untradeable ones to a
 *   gravestone; a PvP death drops the tradeable ones for the killer and sends the untradeable ones to a gravestone
 *   (the usual grave rules otherwise: Gravestones' `gravestones:rules` seam);
 * - killing another Deadman character drops one blood money for the killer: not the PvP world's 150-and-streak
 *   reward (KillStreaks pays that only where PvpMode is on).
 *
 * Not known: how an instance PvM death differs (the Wiki says "outside of instances"; the usual instance rules
 * stand), and which untradeables "can revert to a tradeable form": the items' own death hooks decide that.
 */
const Common = require("./Common.DeadmanMode");
const { isRepeatKill, trackRecentKill } = require("../../combat/RepeatKills");

const BLOOD_MONEY = 13307;
const RECENT_KILLS_ATTRIBUTE = "deadman:recent-kills";

let api;
let core;

/** `player-death:kept-count`: PvP keeps nothing; PvM keeps three, none when skulled, and Protect Item adds none. */
function keptCount(rule) {
  if (!Common.participant(rule.player)) return;
  rule.count = rule.playerKill || rule.skulled ? 0 : 3;
}

function protectItemRefused(event) {
  const { prayer, player } = event;
  if (!Common.participant(player)) return;
  if (prayer === core.PrayerData.PROTECT_ITEM || prayer === core.PrayerData.RUINOUS_PROTECT_ITEM) event.disabled = true;
}

function graveRules(rules) {
  if (!Common.participant(rules.player)) return;
  rules.tradeablesToFloor = !rules.player.getPrivateArea?.();
  rules.untradeablesToGrave = true;
}

/**
 * `player-death:pvp-ground`: players fight anywhere here, so a kill outside the Wilderness is a PvP death too, by the
 * rules below level 20 as on a PvP world's ground. `everywhere`: it is no place of its own, so leaving the Wilderness
 * still turns the death into a PvM one after 30 seconds (EscapeDeath.Wilderness.js).
 */
function pvpGround(query) {
  if (!Common.participant(query.player) || core.Wilderness.isInLocation(query.location)) return;
  if (query.level != null) return;
  query.level = 1;
  query.everywhere = true;
}

/** One blood money, on the floor for the killer where the victim died, for a kill of one Deadman character by another. */
function bloodMoney({ killer, victim }) {
  if (!killer || killer === victim || !killer.isPlayer?.() || !victim?.isPlayer?.()) return;
  if (!Common.participant(killer) || !Common.participant(victim)) return;
  const eligibility = { killer, victim, allow: true };
  api.emitCustomEvent("pvp:count-stats", eligibility);
  if (eligibility.allow === false) return;
  if (!core.PlayerDeathTask.allowsLoot(victim, killer, BLOOD_MONEY) || isRepeatKill(killer, victim, RECENT_KILLS_ATTRIBUTE)) return;
  trackRecentKill(killer, victim, RECENT_KILLS_ATTRIBUTE);
  api.getItemOnGroundManager().registerLocation(killer, new core.Item(BLOOD_MONEY, 1), victim.getLocation(),
    core.PlayerDeathTask.dropArea({ player: victim }));
}

module.exports = function attach(pluginApi) {
  if (!Common.enabled(pluginApi)) return;
  api = pluginApi;
  core = api.core;
  api.onCustomEvent("player-death:kept-count", keptCount);
  api.onCustomEvent("gravestones:rules", graveRules);
  api.onCustomEvent("player-death:pvp-ground", pvpGround);
  api.onPrayerDisabled(protectItemRefused);
  api.persistAttribute(RECENT_KILLS_ATTRIBUTE, []);
  api.onPlayerDefeated(bloodMoney);
};
