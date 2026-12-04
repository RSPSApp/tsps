"use strict";

/**
 * The Fight Caves' Combat Achievements (plugins/achievements/combatachievements/). A run is watched from its
 * first wave: the player's hits (melee only?), their prayer (any point lost?), Tz-Kih attacks,
 * Yt-MejKot heals, Yt-HurKot healing Jad and a Jad hit taken without the right protection prayer.
 * Winning counts for TzTok-Jad and decides the tasks. A run resumed after a logout is not
 * watched from its start, so only its completion counts.
 */

const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");

const runs = new WeakMap();
let api;

const PROTECTION = { MELEE: "PROTECT_FROM_MELEE", RANGED: "PROTECT_FROM_MISSILES", MAGIC: "PROTECT_FROM_MAGIC" };
// CombatType is a numeric enum: its name is CombatType[value].
const typeName = (hit) => api.core.CombatType[hit?.getCombatType?.()];
const SPEED = [["Fight Caves Speed-Chaser", 30 * 60], ["Fight Caves Speed-Runner", 26 * 60 + 30]];

const tick = () => api.core.World.getProcessCycle();
const npcName = (npc) => String(npc?.getCurrentDefinition?.()?.getName?.() ?? "");
const prayerOf = (player) => player.getSkillManager().getCurrentLevel(api.core.Skill.PRAYER);

function start(player) {
  runs.set(player, {
    startTick: tick(), prayer: prayerOf(player), prayerLost: false, nonMelee: false,
    kihAttacked: false, mejKotHealed: false, jadHealed: false, jadHitUnprayed: false,
  });
}

/** Each tick of the run: has a prayer point gone? */
function tickRun(player) {
  const run = runs.get(player);
  if (!run) return;
  const prayer = prayerOf(player);
  if (prayer < run.prayer) run.prayerLost = true;
  run.prayer = prayer;
}

function dealt({ player, hit }) {
  const run = runs.get(player);
  if (run && typeName(hit) !== "MELEE") run.nonMelee = true;
}

/** Jad's Magic or Ranged hit survived with no protection prayer on: Leagues IV's "Survive a hit from TzTok-Jad without prayer" (rsprox 83, tick 8892). */
// The hit is only queued when it resolves: HP drops later, so count what is queued against it.
const survives = (player) => player.getHitpoints() > Number(player.getCombat?.()?.getHitQueue?.()?.getQueuedDamage?.() ?? 0);

function unprotectedHit(attacker, target, hit) {
  if (!target?.isPlayer?.() || !attacker?.isNpc?.() || npcName(attacker) !== "TzTok-Jad") return;
  const kind = typeName(hit);
  if ((kind !== "MAGIC" && kind !== "RANGED") || !(hit.getTotalDamage() > 0) || !survives(target)) return;
  const { PrayerHandler } = api.core;
  if (Object.values(PROTECTION).some((name) => PrayerHandler.isActivated(target, PrayerHandler[name]))) return;
  api.emitCustomEvent("fight-caves:jad-hit-unprotected", { player: target });
}

function hitResolved({ attacker, target, hit }) {
  unprotectedHit(attacker, target, hit);
  const run = target?.isPlayer?.() ? runs.get(target) : null;
  if (!run || !attacker?.isNpc?.()) return;
  const name = npcName(attacker);
  if (name === "Tz-Kih") run.kihAttacked = true;
  if (name === "TzTok-Jad" && hit.getTotalDamage() > 0 && target.getHitpoints() > 0) {
    const prayer = api.core.PrayerHandler[PROTECTION[typeName(hit)]];
    if (!api.core.PrayerHandler.isActivated(target, prayer)) run.jadHitUnprayed = true;
  }
}

/** A Yt-MejKot healed itself or another while fighting this player. */
function mejKotHealed(player) {
  const run = runs.get(player);
  if (run) run.mejKotHealed = true;
}

/** A Yt-HurKot healed this player's Jad. */
function jadHealed(player) {
  const run = runs.get(player);
  if (run) run.jadHealed = true;
}

// Wiki (TzTok-Jad): the kill-count line follows the win, as for other bosses.
function announceKill(player, total) {
  sendBossKillCount(player, `Your TzTok-Jad kill count is: <col=ff0000>${total}</col>.`);
}

function finish(player, wonJad) {
  const run = runs.get(player);
  runs.delete(player);
  if (!wonJad) return;
  const complete = (task) => api.emitCustomEvent("combat-achievements:complete", { player, task });
  api.emitCustomEvent("combat-achievements:kill", { player, monster: "TzTok-Jad", announce: (total) => announceKill(player, total) });
  if (!run) return;
  const seconds = (tick() - run.startTick) * 0.6;
  // Leagues' timed runs ("Complete the TzHaar Fight Cave in 35:00 or less"): a won run's length.
  api.emitCustomEvent("fight-caves:completed", { player, seconds });
  for (const [task, limit] of SPEED) if (seconds < limit) complete(task);
  if (!run.nonMelee) complete("Facing Jad Head-on");
  if (!run.prayerLost) complete("No Time for a Drink");
  if (!run.kihAttacked) complete("You Didn't Say Anything About a Bat");
  if (!run.mejKotHealed) complete("Denying the Healers");
  if (!run.jadHealed) complete("Denying the Healers II");
  if (run.jadHitUnprayed) complete("A Near Miss!");
}

module.exports = function registerFightCavesCombatAchievements(pluginApi) {
  api = pluginApi;
  pluginApi.onPlayerDealtDamage(dealt);
  pluginApi.onCombatHitResolved(hitResolved);
};
Object.assign(module.exports, { start, tick: tickRun, mejKotHealed, jadHealed, finish });
