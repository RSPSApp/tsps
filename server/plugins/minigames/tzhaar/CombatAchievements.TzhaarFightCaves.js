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
/** Players whose Jad kill has been counted and told on the killing hit; their exit does not count it again. */
const killed = new WeakSet();
let api;

/** The best won run, in ticks from entering to Jad's killing hit (the "Personal best" of the kill line). */
const ATTR_BEST_TICKS = "tzhaar:fight-cave-best-ticks";

const PROTECTION = { MELEE: "PROTECT_FROM_MELEE", RANGED: "PROTECT_FROM_MISSILES", MAGIC: "PROTECT_FROM_MAGIC" };
// CombatType is a numeric enum: its name is CombatType[value].
const typeName = (hit) => api.core.CombatType[hit?.getCombatType?.()];
const SPEED = [["Fight Caves Speed-Chaser", 30 * 60], ["Fight Caves Speed-Runner", 26 * 60 + 30]];

const tick = () => api.core.World.getProcessCycle();
const npcName = (npc) => String(npc?.getCurrentDefinition?.()?.getName?.() ?? "");
const prayerOf = (player) => player.getSkillManager().getCurrentLevel(api.core.Skill.PRAYER);

function start(player) {
  killed.delete(player);
  unprotected.delete(player);
  runs.set(player, {
    startTick: tick(), prayer: prayerOf(player), prayerLost: false, nonMelee: false,
    kihAttacked: false, mejKotHealed: false, jadHealed: false, jadHitUnprayed: false,
  });
}

/** Each tick of the run: a Jad hit taken unprotected last tick that left the player alive counts; has a prayer point gone? */
function tickRun(player) {
  settleUnprotected(player);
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

/** Players hit by Jad with no protection against that hit, and the cycle it landed on: counted once two ticks have passed and they still live. */
const unprotected = new WeakMap();

/**
 * Jad's Magic or Ranged hit survived with the prayer against its style off: Leagues V's "Survive a hit from TzTok-Jad without prayer"
 * (rsprox 227/00083: Protect from Magic on against Jad's Ranged hit still awards it at tick 8892, two ticks after the hitsplat).
 * The Wiki's "without using a protection prayer" names no style, so types 2 and 4, which have no recording, follow the same check.
 */
function unprotectedHit(attacker, target, hit) {
  if (!target?.isPlayer?.() || !attacker?.isNpc?.() || npcName(attacker) !== "TzTok-Jad") return;
  const kind = typeName(hit);
  if ((kind !== "MAGIC" && kind !== "RANGED") || !(hit.getTotalDamage() > 0)) return;
  const { PrayerHandler } = api.core;
  if (PrayerHandler.isActivated(target, PrayerHandler[PROTECTION[kind]])) return;
  unprotected.set(target, tick());
}

/** Two ticks after the hitsplat (as live): a player still alive survived it. */
function settleUnprotected(player) {
  const landed = unprotected.get(player);
  if (landed === undefined || tick() <= landed + 1) return;
  unprotected.delete(player);
  if (player.getHitpoints() > 0) api.emitCustomEvent("fight-caves:jad-hit-unprotected", { player });
}

function hitResolved({ attacker, target, hit }) {
  unprotectedHit(attacker, target, hit);
  const run = target?.isPlayer?.() ? runs.get(target) : null;
  if (!run || !attacker?.isNpc?.()) return;
  const name = npcName(attacker);
  if (name === "Tz-Kih") run.kihAttacked = true;
  // The prayer is read as Jad attacks and blocks the whole hit, so one that deals damage was not prayed against.
  // The prayer on now, as it lands, says nothing: a player who prayed too late has it on and is hurt all the same.
  if (name === "TzTok-Jad" && hit.getTotalDamage() > 0 && target.getHitpoints() > 0) run.jadHitUnprayed = true;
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

/** Whether the player has precise timing on (the "option_precise_timing" varbit): hundredths on durations. */
function preciseTiming(player) {
  const id = api.core.CacheDefinitions?.getVarbitId?.("option_precise_timing");
  return Number.isInteger(id) && player?.getPacketSender?.()?.getVarbit?.(id) === 1;
}

/** Recorded: 3,166 ticks (1,899.6 s) showed as 31:39 with precise timing off; on, m:ss.cc. */
// From an hour up the time has an hours part (a public recording, rev 241: "Duration: 1:06:50.40").
function formatTicks(ticks, precise) {
  const pad = (value) => String(value).padStart(2, "0");
  const centis = Math.round(ticks * 60);
  const seconds = Math.floor(centis / 100);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const time = hours > 0
    ? `${hours}:${pad(minutes % 60)}:${pad(seconds % 60)}`
    : `${minutes}:${pad(seconds % 60)}`;
  return precise ? `${time}.${pad(centis % 100)}` : time;
}

/**
 * Recorded (RSProx rev 243, tick 3187): with Jad's death animation, a tick after the killing hit, "Your TzTok-Jad
 * kill count is: <col=ff0000>7</col>." then "Duration: <col=ff0000>31:39</col>. Personal best: 28:10" (3,166 ticks from
 * the teleport in). A new best's wording is the other bosses' duration line.
 */
function announceKill(player, total, ticks) {
  sendBossKillCount(player, `Your TzTok-Jad kill count is: <col=ff0000>${total}</col>.`);
  if (!(ticks > 0)) return;
  const precise = preciseTiming(player);
  const best = Number(player.getAttribute(ATTR_BEST_TICKS)) || 0;
  if (best > 0 && ticks >= best) {
    player.sendMessage(`Duration: <col=ff0000>${formatTicks(ticks, precise)}</col>. Personal best: ${formatTicks(best, precise)}`);
    return;
  }
  player.setAttribute(ATTR_BEST_TICKS, ticks);
  player.sendMessage(`Duration: <col=ff0000>${formatTicks(ticks, precise)}</col> (new personal best)`);
}

function countKill(player, ticks) {
  api.emitCustomEvent("combat-achievements:kill", { player, monster: "TzTok-Jad", announce: (total) => announceKill(player, total, ticks) });
}

/** Jad's death animation starts: the kill is counted and told now, with the run's time, not when the player leaves. */
function jadKilled(player) {
  if (killed.has(player)) return;
  killed.add(player);
  const run = runs.get(player);
  if (run) run.killTick = tick();
  // A run resumed after a logout is not timed from its start.
  countKill(player, run ? tick() - run.startTick : 0);
}

/** A win resumed after a save: its kill was counted (and saved) on the killing hit. */
function killCounted(player) {
  killed.add(player);
}

function finish(player, wonJad) {
  unprotected.delete(player);
  const run = runs.get(player);
  runs.delete(player);
  const counted = killed.delete(player);
  if (!wonJad) return;
  const complete = (task) => api.emitCustomEvent("combat-achievements:complete", { player, task });
  if (!counted) countKill(player, 0);
  if (!run) return;
  const seconds = ((run.killTick ?? tick()) - run.startTick) * 0.6;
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

/** The Combat Achievements boss page's personal best, in ticks. */
function answerPersonalBest(request) {
  const best = Number(request.player?.getAttribute?.(ATTR_BEST_TICKS)) || 0;
  if (request.monster === "TzTok-Jad" && best > 0) request.best = best;
}

module.exports = function registerFightCavesCombatAchievements(pluginApi) {
  api = pluginApi;
  pluginApi.persistAttribute(ATTR_BEST_TICKS, 0);
  pluginApi.onPlayerDealtDamage(dealt);
  pluginApi.onCombatHitResolved(hitResolved);
  pluginApi.onCustomEvent("combat-achievements:personal-best", answerPersonalBest);
};
Object.assign(module.exports, { start, tick: tickRun, mejKotHealed, jadHealed, jadKilled, killCounted, finish, formatTicks });
