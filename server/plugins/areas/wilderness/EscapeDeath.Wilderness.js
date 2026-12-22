"use strict";

/**
 * How a death outside the Wilderness counts for a player whom another player hit in it (docs/items-kept-on-death.md,
 * "Leaving the Wilderness"). Wiki, Items Kept on Death (revision 15433911), "Player versus Player death outside the Wilderness":
 * - dying "within 30 seconds after without banking, healing, or logging out either to a monster or poison" is "a PvP
 *   death under 20 Wilderness";
 * - after "more than 30 seconds" it is "a normal PvM death".
 * Ours, where the Wiki doesn't say: a splash or a 0 counts as a hit, healing counts once the player has left the
 * Wilderness or stands in Ferox Enclave, and hitpoints that regenerate by themselves are no healing.
 */
const { isInsideEnclave } = require("../ferox/Bounds.FeroxEnclave");

const WINDOW_TICKS = 50; // 30 seconds
const PVP_DEATH_LEVEL = 1; // "under 20 Wilderness"

let core;
/** Each player's last hit from another player in the Wilderness: its tick, and whether they banked or healed since. Logging out drops it. */
const hits = new WeakMap();
/** What a death under way counts as, "pvp" or "pvm", where this rule decides it. */
const deaths = new WeakMap();

const isPlayer = (character) => character?.isPlayer?.() === true;
const onWildernessMap = (player) => core.Wilderness.isGeographicPvp(player.getLocation());

function hitLanded({ attacker, target }) {
  if (!isPlayer(attacker) || !isPlayer(target) || attacker === target || target.isDyingReturn() || !onWildernessMap(target)) return;
  hits.set(target, { tick: core.World.getProcessCycle(), over: false });
}

/** Banking, or healing out of the fight. */
function endWindow({ player }) {
  const hit = hits.get(player);
  if (hit) hit.over = true;
}

/** `stats:heal` { player }: a heal of any size through `setHitpoints`, which natural regeneration doesn't use. */
function healed({ player }) {
  if (hits.has(player) && (!onWildernessMap(player) || isInsideEnclave(player.getLocation()))) endWindow({ player });
}

/** `skills:current-level-changed`: the heals that set the level themselves (a monk's, Redemption's, a pool's). Regeneration gives one hitpoint. */
function hitpointsRose({ player, skill, previous, current }) {
  if (skill === core.Skill.HITPOINTS && current - previous > 1) healed({ player });
}

/**
 * `player:death-began` { player, killer }: decided as the player dies, some ticks before their items go. The Wilderness, a
 * PvP world's ground and Bounty Hunter's arena keep their own rule. A player who was hit again elsewhere (a late arrow)
 * never dies a PvM death here.
 */
function deathBegan({ player, killer }) {
  const hit = hits.get(player);
  forget({ player });
  if (!hit || !killer || killer === player || core.PlayerDeathTask.isPvpDeath(player, killer)) return;
  const since = core.World.getProcessCycle() - hit.tick;
  if (!hit.over && since <= WINDOW_TICKS) deaths.set(player, "pvp");
  else if (player.getCombat().ticksSinceAttackedByPlayer() >= since) deaths.set(player, "pvm");
}

function forget({ player }) {
  hits.delete(player);
  deaths.delete(player);
}

function claimPvpGround(query) {
  if (deaths.get(query.player) === "pvp") query.level ??= PVP_DEATH_LEVEL;
}

function treatAsPvm(request) {
  if (deaths.get(request.player) === "pvm") request.pvm = true;
}

/** `loot-keys:eligible-kill` { killer, victim, allowed }: a PvP death's loot and keys go to the killer's keys, as in the Wilderness. */
function allowLootKeys(request) {
  if (deaths.get(request.victim) === "pvp") request.allowed = true;
}

/** `wilderness:escape-death` { player, pvp }: for a rule about Wilderness deaths alone, not every PvP death (a league's). */
function answerEscapeDeath(query) {
  if (deaths.get(query.player) === "pvp") query.pvp = true;
}

module.exports = function attachEscapeDeath(api) {
  core = api.core;
  api.onCombatHitResolved(hitLanded);
  api.onCustomEvent(core.Bank.OPENED_EVENT, endWindow);
  api.onCustomEvent("bank:deposit-box-deposited", endWindow);
  api.onCustomEvent("stats:heal", healed);
  api.onCustomEvent("skills:current-level-changed", hitpointsRose);
  api.onCustomEvent("player:death-began", deathBegan);
  api.onCustomEvent("player-death:pvp-ground", claimPvpGround);
  api.onCustomEvent("player-death:treat-as-pvm", treatAsPvm);
  api.onCustomEvent("loot-keys:eligible-kill", allowLootKeys);
  api.onCustomEvent("wilderness:escape-death", answerEscapeDeath);
  api.onCustomEvent("player:died", forget);
  api.onCustomEvent("player:death-failed", forget);
};
