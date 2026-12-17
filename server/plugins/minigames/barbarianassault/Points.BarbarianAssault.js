"use strict";

const data = require("./Data.BarbarianAssault");

const QUEEN_KILLED_ATTRIBUTE = "barbarian-assault:queen-killed";
const HIGH_GAMBLE_COUNT_ATTRIBUTE = "barbarian-assault:high-gambles";
/** Each tier's own count, for the "[Tier] level gamble count" line; only the high one has a varbit (4768). */
const GAMBLE_COUNT_ATTRIBUTE = Object.freeze({
  low: "barbarian-assault:low-gambles",
  medium: "barbarian-assault:medium-gambles",
  high: HIGH_GAMBLE_COUNT_ATTRIBUTE,
});
const LAST_ROLE_ATTRIBUTE = "barbarian-assault:last-role";

const QUEEN_KILL_HONOUR = 80;
const MAX_WAVE = 10;
/** The most the shop's three Queen-kill parts can hold: 16 * 7 + 2 * 7 + 1. */
const MAX_SHOWN_QUEEN_KILLS = 127;
/** gamblecount (varbit 4768) is 16 bits wide. */
const MAX_SHOWN_GAMBLES = 65535;

let api = null;
let core = null;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Math.trunc(Number(value) || 0)));
}

function count(player, key, fallback = 0) {
  const value = Number(player?.getAttribute?.(key));
  return Number.isFinite(value) ? value : fallback;
}

function honourOf(player) {
  return data.ROLES.reduce((total, role) => total + points(player, role), 0);
}

function points(player, role) {
  return clamp(player?.getAttribute?.(data.ATTRIBUTE.POINTS[role]), 0, data.MAX_HONOUR_PER_ROLE);
}

function setPoints(player, role, value) {
  if (!player || !data.ATTRIBUTE.POINTS[role]) return;
  player.setAttribute(data.ATTRIBUTE.POINTS[role], clamp(value, 0, data.MAX_HONOUR_PER_ROLE));
  syncPoints(player, role);
}

function addPoints(player, role, value) {
  if (!player || !data.ATTRIBUTE.POINTS[role]) return 0;
  const before = points(player, role);
  const after = clamp(before + Math.trunc(value), 0, data.MAX_HONOUR_PER_ROLE);
  setPoints(player, role, after);
  return after - before;
}

function level(player, role) {
  return clamp(player?.getAttribute?.(data.ATTRIBUTE.LEVEL[role]), 1, 5) || 1;
}

function setLevel(player, role, value) {
  if (!player || !data.ATTRIBUTE.LEVEL[role]) return;
  player.setAttribute(data.ATTRIBUTE.LEVEL[role], clamp(value, 1, 5));
  sendVarbit(player, data.VARBIT.LEVEL[role], level(player, role));
}

function upgradeCost(player, role) {
  const current = level(player, role);
  return current >= 5 ? null : data.LEVEL_COSTS[current - 1];
}

function upgradeRole(player, role) {
  const cost = upgradeCost(player, role);
  if (cost == null) {
    player.sendMessage(`Your ${data.ROLE_LABEL[role]} level is already 5.`);
    return false;
  }
  if (points(player, role) < cost) {
    player.sendMessage(`You need ${cost} Honour Points in the ${data.ROLE_LABEL[role]} role to upgrade.`);
    return false;
  }
  addPoints(player, role, -cost);
  setLevel(player, role, level(player, role) + 1);
  player.sendMessage(`Your ${data.ROLE_LABEL[role]} level is now ${level(player, role)}.`);
  // `barbarian-assault:role-levelled` { player, role, level, lowest } (a league's "Reach level 5 in any role"; `lowest`,
  // the least of the four roles' levels, for "in every role").
  api?.emitCustomEvent("barbarian-assault:role-levelled", { player, role, level: level(player, role), lowest: Math.min(...data.ROLES.map((each) => level(player, each))) });
  return true;
}

function allRoleMinimum(player) {
  return Math.min(...data.ROLES.map((role) => points(player, role)));
}

function addToAllRoles(player, value) {
  for (const role of data.ROLES) addPoints(player, role, value);
}

function removeFromAllRoles(player, value) {
  const amount = Math.max(0, Math.trunc(value));
  if (amount <= 0) return true;
  if (allRoleMinimum(player) < amount) return false;
  for (const role of data.ROLES) addPoints(player, role, -amount);
  return true;
}

function queenKills(player) {
  return Math.max(0, Math.trunc(count(player, data.ATTRIBUTE.QUEEN_KILLS)));
}

function queenKilled(player) {
  return player?.getAttribute?.(QUEEN_KILLED_ATTRIBUTE) === true || queenKills(player) > 0;
}

function setQueenKilled(player, value) {
  player?.setAttribute?.(QUEEN_KILLED_ATTRIBUTE, value === true);
}

/** `value` after content's say ("minigame:points": a game mode's boost). */
function boosted(player, minigame, value) {
  const request = { player, minigame, points: value };
  api?.emitCustomEvent?.("minigame:points", request);
  return request.points;
}

function recordQueenKill(player, { awardPoints = true } = {}) {
  if (!player) return false;
  setQueenKilled(player, true);
  player.setAttribute(data.ATTRIBUTE.QUEEN_KILLS, queenKills(player) + boosted(player, "barbarian-assault-queen-kills", 1));
  if (awardPoints) addLegacyHonour({ player, points: boosted(player, "barbarian-assault", QUEEN_KILL_HONOUR) });
  sync(player);
  return true;
}

/** Adds one wave's role reward and mirrors the change to the client varbits. */
function award(player, role, amount) {
  if (!player || !data.ROLE_LABEL[role]) return 0;
  player.setAttribute(LAST_ROLE_ATTRIBUTE, role);
  return addPoints(player, role, amount);
}

/** Wave 10: 80 in the player's role and 5 in each other role. */
function awardQueen(player, role) {
  const gains = {};
  for (const other of data.ROLES) {
    const amount = boosted(player, "barbarian-assault", other === role ? 80 : 5);
    gains[other] = award(player, other, amount);
  }
  player.setAttribute(LAST_ROLE_ATTRIBUTE, role);
  return gains;
}

/** The shop reads a role's points as 512 * extra + base (cache scripts 1371-1374). */
function syncPoints(player, role) {
  if (!player || !data.VARBIT.POINTS[role]) return;
  const value = points(player, role);
  sendVarbit(player, data.VARBIT.POINTS[role], value % 512);
  sendVarbit(player, data.VARBIT.POINTS_EXTRA[role], Math.floor(value / 512));
}

/**
 * The Queen kills the shop counts (script 1370), at least one for a save that only kept the
 * "killed" flag, so the shop's Queen gate agrees with ours.
 */
function shownQueenKills(player) {
  return Math.min(MAX_SHOWN_QUEEN_KILLS, Math.max(queenKills(player), queenKilled(player) ? 1 : 0));
}

/** 16 * QUEEN_KILLS_16 + 2 * QUEEN_KILLS + varp 263; the shop sends the odd kill (varp 263) when it opens. */
function syncQueenKills(player) {
  const kills = shownQueenKills(player);
  sendVarbit(player, data.VARBIT.QUEEN_KILLS_16, Math.floor(kills / 16));
  sendVarbit(player, data.VARBIT.QUEEN_KILLS, Math.floor((kills % 16) / 2));
}

/** The wave the player is on (1-10): low gambles need 3, medium ones 6 (Wiki: Barbarian Assault/Gambles). */
function wave(player) {
  return clamp(player?.getAttribute?.(data.ATTRIBUTE.WAVE), 1, MAX_WAVE);
}

function setWave(player, value) {
  player?.setAttribute?.(data.ATTRIBUTE.WAVE, clamp(value, 1, MAX_WAVE));
}

function gambleCount(player, tier) {
  const key = GAMBLE_COUNT_ATTRIBUTE[tier];
  return key ? Math.max(0, Math.trunc(count(player, key))) : 0;
}

/** One more gamble of `tier`; returns the new count (the high one is mirrored to varbit 4768). */
function addGambleCount(player, tier) {
  const key = GAMBLE_COUNT_ATTRIBUTE[tier];
  if (!player || !key) return 0;
  const next = gambleCount(player, tier) + 1;
  player.setAttribute(key, next);
  if (tier === "high") sendVarbit(player, data.VARBIT.GAMBLE_COUNT, Math.min(next, MAX_SHOWN_GAMBLES));
  return next;
}

function sendVarbit(player, varbit, value) {
  try {
    player?.getPacketSender?.()?.sendVarbit?.(varbit, value);
  } catch {
    // A player without a session (lobby/test) has no sender.
  }
}

function sync(player) {
  if (!player) return;
  for (const role of data.ROLES) {
    syncPoints(player, role);
    sendVarbit(player, data.VARBIT.LEVEL[role], level(player, role));
  }
  syncQueenKills(player);
  sendVarbit(player, data.VARBIT.GAMBLE_COUNT, Math.min(gambleCount(player, "high"), MAX_SHOWN_GAMBLES));
}

function addLegacyHonour(request) {
  const player = request?.player;
  const amount = Number(request?.points ?? request?.amount);
  if (!player || !Number.isFinite(amount) || amount === 0) return;
  const lastRole = player.getAttribute?.(LAST_ROLE_ATTRIBUTE);
  addPoints(player, data.ROLE_LABEL[lastRole] ? lastRole : data.ROLE.ATTACKER, amount);
}

function queenDied({ npc, killer }) {
  if (!killer || npc?.getId?.() !== core?.NpcIdentifiers?.PENANCE_QUEEN) return;
  // The match records every member's kill and pays its own role bonus.
  if (npc?.__baType === "queen") return;
  recordQueenKill(killer);
}

function queenKillRequest(request) {
  if (!request || request.handled) return;
  recordQueenKill(request.player, { awardPoints: request.awardPoints !== false });
  request.handled = true;
}

/** The collection log's Barbarian Assault page counts high-level gambles (cache script 2735). */
function collectionLogCount(request) {
  if (!request?.player || request.category !== "Barbarian Assault" || request.count != null) return;
  request.count = gambleCount(request.player, "high");
}

const roleCurrency = {
  name: "Honour Points",
  amount: allRoleMinimum,
  add: addToAllRoles,
  remove: removeFromAllRoles,
};

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.persistAttribute(QUEEN_KILLED_ATTRIBUTE, false);
  for (const key of Object.values(GAMBLE_COUNT_ATTRIBUTE)) pluginApi.persistAttribute(key, 0);
  pluginApi.persistAttribute(LAST_ROLE_ATTRIBUTE, "");
  pluginApi.persistAttribute(data.ATTRIBUTE.WAVE, 1);
  for (const role of data.ROLES) {
    pluginApi.persistAttribute(data.ATTRIBUTE.POINTS[role], 0);
    pluginApi.persistAttribute(data.ATTRIBUTE.LEVEL[role], 1);
  }
  pluginApi.persistAttribute(data.ATTRIBUTE.QUEEN_KILLS, 0);
  pluginApi.registerShopCurrency?.("HONOUR POINTS", roleCurrency);
  pluginApi.onPlayerLogin?.(({ player }) => sync(player));
  pluginApi.onCustomEvent?.("barbarian-assault:honour", addLegacyHonour);
  pluginApi.onCustomEvent?.("barbarian-assault:queen-kill", queenKillRequest);
  pluginApi.onCustomEvent?.("collection-log:category-count", collectionLogCount);
  pluginApi.onNpcDeath?.(queenDied);
}

module.exports = {
  QUEEN_KILLED_ATTRIBUTE, HIGH_GAMBLE_COUNT_ATTRIBUTE, GAMBLE_COUNT_ATTRIBUTE,
  QUEEN_KILL_HONOUR, MAX_WAVE,
  honourOf, points, setPoints, addPoints, level, setLevel,
  upgradeCost, upgradeRole, allRoleMinimum, addToAllRoles, removeFromAllRoles,
  queenKills, queenKilled, setQueenKilled, shownQueenKills, recordQueenKill, award, awardQueen,
  wave, setWave, gambleCount, addGambleCount,
  sync, roleCurrency, collectionLogCount, attach,
  _test: { addLegacyHonour, queenDied },
};
