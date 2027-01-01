"use strict";

/**
 * Whether a death counts as PvP by the time since the last fight with another player (docs/items-kept-on-death.md).
 *
 * In the Wilderness ("Long after the last fight"; official post, Changes to Sailing & LMS Rewards Eligibility, 27 May
 * 2026): a player who dies "without having been in combat with another player within the last 30 seconds" has "a PvM
 * death instead of a PvP death". Ours: a player's hit on them (a splash or a 0 too), a player's other damage (a
 * recoil's) and their own attack on a player are combat. Poison isn't: nobody is credited with it.
 *
 * Outside it, after another player's hit in it ("Leaving the Wilderness"; Wiki, Items Kept on Death (revision
 * 15433911), "Player versus Player death outside the Wilderness"):
 * - dying "within 30 seconds after without banking, healing, or logging out either to a monster or poison" is "a PvP
 *   death under 20 Wilderness";
 * - after "more than 30 seconds" it is "a normal PvM death".
 * Ours, where the Wiki doesn't say: a splash or a 0 counts as a hit, and so does a player's explosion or lightning bolt
 * on them; healing counts once the player has left the Wilderness or stands in Ferox Enclave, and hitpoints that
 * regenerate or come with a level gained are no healing.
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

/** `combat:damage-apply`: a player's attack that lands as bare damage (HitDamage.markAttack: an explosion, a lightning bolt). */
function bareHitLanded({ target, hit }) {
  if (hit.countsAsAttack()) hitLanded({ attacker: hit.getSource(), target });
}

/** Banking, or healing out of the fight. */
function endWindow({ player }) {
  const hit = hits.get(player);
  if (hit) hit.over = true;
}

/** `skills:current-level-changed`: every heal, whatever gives it. A rise with a `cause` is regeneration (a regen bracelet's too) or a level gained. */
function hitpointsChanged({ player, skill, previous, current, cause }) {
  if (skill !== core.Skill.HITPOINTS || current <= previous || cause || !hits.has(player)) return;
  if (!onWildernessMap(player) || isInsideEnclave(player.getLocation())) endWindow({ player });
}

/** Ticks since a player last hit or hurt this one, or this one last attacked a player. */
function sincePlayerCombat(player) {
  const combat = player.getCombat();
  return Math.min(combat.ticksSinceAttackedByPlayer(), combat.ticksSinceHurtByPlayer(), combat.ticksSinceSwingAtPlayer());
}

/**
 * `player:death-began` { player, killer }: decided as the player dies, some ticks before their items go. The rest of a
 * PvP world's ground and Bounty Hunter's arena keep their own rule. Outside the Wilderness, a player who was hit again
 * there (a late arrow) never dies a PvM death here.
 */
function deathBegan(api, { player, killer }) {
  const hit = hits.get(player);
  forget({ player });
  settle(api, player, killer, hit);
}

/**
 * Whether a player's kill here goes by the ground alone. A mode where every place outside the Wilderness is PvP ground
 * (`everywhere`: permanent Deadman) doesn't make this one special: there too, who left the Wilderness has the 30 seconds.
 */
function groundDecides(api, player, killer) {
  if (!core.PlayerDeathTask.isPvpDeath(player, killer)) return false;
  const ground = { player, location: player.getLocation(), level: null, everywhere: false };
  api.emitCustomEvent("player-death:pvp-ground", ground);
  return !ground.everywhere;
}

function settle(api, player, killer, hit) {
  if (!killer || killer === player) return;
  if (onWildernessMap(player)) {
    if (sincePlayerCombat(player) > WINDOW_TICKS) deaths.set(player, "pvm");
    return;
  }
  if (!hit || groundDecides(api, player, killer)) return;
  const since = core.World.getProcessCycle() - hit.tick;
  if (!hit.over && since <= WINDOW_TICKS) deaths.set(player, "pvp");
  else if (player.getCombat().ticksSinceAttackedByPlayer() >= since) deaths.set(player, "pvm");
}

function forget({ player }) {
  hits.delete(player);
  deaths.delete(player);
}

/** `player-death:preview-began` and `-over`: the same for a death that is only asked about (PlayerDeathTask.wouldBePvpKill). */
function previewBegan(api, { player, killer }) {
  settle(api, player, killer, hits.get(player));
}

function previewOver({ player }) {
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

/**
 * `wilderness:pvp-death` { player, pvp }: for a rule about Wilderness kills alone (a league's, an entry fee's). `pvp` comes
 * as the asker has it from the ground and the killer, and is answered where the time decides.
 */
function answerPvpDeath(query) {
  const death = deaths.get(query.player);
  if (death) query.pvp = death === "pvp";
}

module.exports = function attachEscapeDeath(api) {
  core = api.core;
  api.onCombatHitResolved(hitLanded);
  api.onCustomEvent("combat:damage-apply", bareHitLanded);
  api.onCustomEvent(core.Bank.OPENED_EVENT, endWindow);
  api.onCustomEvent("bank:deposit-box-deposited", endWindow);
  api.onCustomEvent("skills:current-level-changed", hitpointsChanged);
  api.onCustomEvent("player:death-began", deathBegan.bind(null, api));
  api.onCustomEvent("player-death:preview-began", previewBegan.bind(null, api));
  api.onCustomEvent("player-death:preview-over", previewOver);
  api.onCustomEvent("player-death:pvp-ground", claimPvpGround);
  api.onCustomEvent("player-death:treat-as-pvm", treatAsPvm);
  api.onCustomEvent("loot-keys:eligible-kill", allowLootKeys);
  api.onCustomEvent("wilderness:pvp-death", answerPvpDeath);
  api.onCustomEvent("player:died", forget);
  api.onCustomEvent("player:death-failed", forget);
};
