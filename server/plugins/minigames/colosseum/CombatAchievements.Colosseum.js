"use strict";

/**
 * The Fortis Colosseum's Combat Achievements (plugins/achievements/combatachievements/) that the run decides:
 * Sol Heredit's defeats (his own kill count), the run's total time (its waves added up), the
 * modifiers he was beaten with, and wave 11 cleared with a modifier the task names. Also:
 * - Furball: wave 4 with no damage from a Manticore. A prayed orb does none, so any is avoidable.
 *   Finishes just before the wave's line (rsprox.net 1150 t12656, 3285 t10891).
 * - Denied: wave 7 with no enemy healed by the Minotaur. The first heal fails it, with live's line
 *   (1150 t13045, t13864, t22831, t23987). A wave cleared before he arrives counts (ours).
 * - I was here first!: a Jaguar Warrior's last hitpoints go to a claw's special attack.
 * - Showboating: a Fortis Salute facing each of north, east, south and west with Sol below 10%, then
 *   his defeat. The crowd's line and that a diagonal doesn't count are the Wiki's (Showboating,
 *   revision 14874258); no recording has a salute. Live's exact test for the direction is unknown:
 *   here the nearest of the eight compass points counts.
 */

const Shared = require("./Shared.Colosseum");
const Sol = require("./SolHeredit.Colosseum");
const Waves = require("./Waves.Colosseum");
const FinishingHit = require("../../achievements/combatachievements/FinishingHit.CombatAchievements");

const SPEED = [["Colosseum Speed-Chaser", 28 * 60], ["Colosseum Speed-Runner", 24 * 60]];
const ONE_OFF_WAVE = 11;
const SECOND_TIER = 2;
const SOL_WEAPON = /spear|hasta|halberd/i;
const FURBALL_WAVE = 4;
const DENIED_WAVE = 7;
const DENIED_FAILURE = "An enemy was healed by the Minotaur.";
const CLAWS = /\bclaws\b/i;
/** The Fortis Salute's place in the emotes tab (interface/Emotes.plugin.js). */
const FORTIS_SALUTE_SLOT = 53;
const SALUTE_BELOW = 0.1;
/** A client angle is 0-2047 clockwise from south; these are its eight compass points in order. */
const COMPASS_STEP = 256;
const SALUTES = 4;
const COMPASS = ["south", null, "west", null, "north", null, "east", null];

/** Which attack finished a Jaguar Warrior off. */
let finisher = null;

const complete = (player, task) => Shared.api().emitCustomEvent("combat-achievements:complete", { player, task });
/** The wave being fought; `run.wave` is the last one cleared. */
const fighting = (run, wave) => run?.stage === "wave" && !run.echoToken && run.wave + 1 === wave;
const kills = (player) => Number(player.getAttribute(Sol.ATTR.KILLS)) || 0;

/** A wave cleared; `wave` is the one just completed. */
function waveCompleted(run, wave) {
  const { modifiers } = run;
  if (wave === ONE_OFF_WAVE && (modifiers.has("red-flag") || modifiers.has("dynamic-duo") || modifiers.tierOf("doom") >= SECOND_TIER)) {
    complete(run.player, "One-off");
  }
  if (wave === FURBALL_WAVE && !run.manticoreHurt) complete(run.player, "Furball");
  if (wave === DENIED_WAVE && !run.minotaurHealed) complete(run.player, "Denied");
}

function enemyHit({ attacker, target, hit }) {
  const run = attacker?.__colosseumRun;
  if (run?.player !== target || !fighting(run, FURBALL_WAVE) || attacker.getId() !== Waves.ids().manticore) return;
  if (hit.getTotalDamage() > 0) run.manticoreHurt = true;
}

/** The Minotaur healed an enemy. */
function minotaurHealed(run) {
  if (run.minotaurHealed || !fighting(run, DENIED_WAVE)) return;
  run.minotaurHealed = true;
  Shared.api().emitCustomEvent("combat-achievements:failed", { player: run.player, task: "Denied", reason: DENIED_FAILURE });
}

/** An enemy of the run has no hitpoints left. */
function enemyDied(run, npc) {
  if (run.echoToken || npc.getId() !== Waves.ids().jaguar) return;
  const finish = finisher.of(npc);
  if (finish?.player === run.player && finish.special && CLAWS.test(finish.weapon)) complete(run.player, "I was here first!");
}

/** Sol, when the player is in his fight and he is low enough for a salute to count. */
function salutable(player) {
  const run = require("./Run.Colosseum").runOf(player);
  const sol = run?.solFight?.npc;
  if (!sol || run.stage !== "wave" || run.echoToken) return null;
  const hitpoints = sol.getHitpoints();
  return hitpoints > 0 && hitpoints < sol.getMaxHitpoints() * SALUTE_BELOW ? run : null;
}

/** Emotes are refused in combat; here the salute is part of the show. */
function allowSalute(request) {
  if (request.slot === FORTIS_SALUTE_SLOT && salutable(request.player)) request.allow = true;
}

/**
 * The way the player faces: "north", "east", "south", "west", or null for a diagonal. The server keeps
 * the angle to Sol's south-west tile, also after the attack has ended; a client turns the player to
 * his centre. A step always leaves a whole compass point.
 */
function facing(player, sol) {
  const { Direction, Projectile } = Shared.core();
  const at = player.getLocation();
  const angleTo = (to) => Direction.angleFromDeltas(to.getX() - at.getX(), to.getY() - at.getY());
  let angle = player.getFacingAngle();
  const turnedToSol = angle % COMPASS_STEP !== 0 && angle === angleTo(sol.getLocation());
  if (player.getInteractingMobile() === sol || turnedToSol) angle = angleTo(Projectile.centreOf(sol));
  return COMPASS[Math.round(angle / COMPASS_STEP) % COMPASS.length];
}

function saluted({ player, slot }) {
  const run = slot === FORTIS_SALUTE_SLOT ? salutable(player) : null;
  const direction = run && facing(player, run.solFight.npc);
  if (!direction) return;
  run.solFight.achievements.saluted.add(direction);
  player.sendMessage(`<col=06600c>The crowd to the ${direction} goes wild.`);
}

function solDefeated(run) {
  const { player, modifiers } = run;
  Shared.api().emitCustomEvent("combat-achievements:kill", { player, monster: "Fortis Colosseum", count: kills(player) });
  const achievements = run.solFight?.achievements;
  if (achievements?.onlyAllowedWeapons) complete(player, "I Brought Mine Too");
  if (achievements && !achievements.ran) complete(player, "Slow Dancing in the Sand");
  if (achievements?.perfectFootwork) complete(player, "Perfect Footwork");
  if (achievements?.saluted.size === SALUTES) complete(player, "Showboating");
  for (const [task, limit] of SPEED) if (run.totalTicks * 0.6 <= limit) complete(player, task);
  if (modifiers.tierOf("bees") >= SECOND_TIER && modifiers.has("quartet") && modifiers.tierOf("solarflare") >= SECOND_TIER) {
    complete(player, "Reinforcements");
  }
}

function solAttack({ player, target }) {
  const run = target?.__colosseumRun;
  const achievements = run?.solFight?.achievements;
  if (run?.solFight?.npc !== target || player !== run.player || !achievements?.onlyAllowedWeapons) return;
  const { Equipment, ItemDefinition } = Shared.core();
  const weapon = player.getEquipment?.().getItems?.()[Equipment.WEAPON_SLOT];
  const id = weapon?.getId?.() ?? -1;
  const name = id > 0 ? ItemDefinition.forId(id)?.getName?.() ?? "" : "";
  if (!SOL_WEAPON.test(name)) achievements.onlyAllowedWeapons = false;
}

function solTick(run) {
  const achievements = run.solFight?.achievements;
  if (!achievements?.ran && run.solFight && run.player.getMovementQueue?.().didRunThisCycle?.()) {
    achievements.ran = true;
  }
}

function answerKillCount({ player, counts }) {
  if (kills(player) > 0) counts["Fortis Colosseum"] = kills(player);
}

module.exports = function registerColosseumCombatAchievements(api) {
  finisher = FinishingHit.watch(api, (npc) => npc.getId() === Waves.ids().jaguar && npc.__colosseumRun != null);
  api.onPlayerDealtDamage(solAttack);
  api.onCombatHitResolved(enemyHit);
  api.onCustomEvent("player:emote-in-combat", allowSalute);
  api.onCustomEvent("player:emote", saluted);
  api.onCustomEvent("combat-achievements:kill-count", answerKillCount);
};
Object.assign(module.exports, { waveCompleted, solDefeated, solAttack, solTick, minotaurHealed, enemyDied });
