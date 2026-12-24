/**
 * The Grotesque Guardians' Combat Achievements (plugins/achievements/combatachievements/) that the fight decides;
 * the names and rules are the cache's. The two kill-count tasks finish on their own.
 * - Six specials each have a task lost for the fight, and Perfect Grotesque Guardians needs all six: Dusk's
 *   blinding attack, his prison, Dawn's rockfall and the lightning (damage taken), a sphere healing Dawn, and Dusk
 *   using his prison a second time. The trample and the stone ball belong to none (Wiki).
 * - The speed tasks are judged on the fight's duration as the player is told it. An Echo kill's counts too: rsprox
 *   1754 and 1144 both got Speed-Runner from one, and nothing else.
 * - Perfect Grotesque Guardians II, From Dusk... and ... 'til Dawn count kills in one visit to the roof (Roof keeps
 *   them, so leaving, dying or logging out starts again). Every kill counts for the last two, as their text says
 *   and rsprox 1144 (2026) shows: they came at the visit's 10th and 20th kill.
 *
 * A task lost is told at once, once a fight, with the reason rsprox 1150, 1754 and 1863 show. No recording has the
 * line for the blinding attack, the spheres or the second prison, so those are lost without one.
 */
const Common = require("./Common.GrotesqueGuardians");

const MONSTER = "Grotesque Guardians";

/** Each special's own task and, where a recording has it, the reason given for losing it. */
const SPECIALS = Object.freeze({
  blinding: { task: "Don't Look at the Eclipse" },
  prison: { task: "Prison Break", reason: "You took damage from Dusk's prison attack" },
  rockfall: { task: "Granite Footwork", reason: "You were hit by Dawn's rockfall attack." },
  spheres: { task: "Heal No More" },
  lightning: { task: "Static Awareness", reason: "You took damage from the Grotesque Guardian's lightning attack" },
  secondPrison: { task: "Done before Dusk" },
});
const PERFECT = "Perfect Grotesque Guardians";
const PERFECT_IN_A_ROW = Object.freeze({ task: "Perfect Grotesque Guardians II", kills: 5 });
/** Follows the reason in that task's line, as recorded. */
const STREAK_LOST = ",  this kill will not count and your streak has been reset to 0.";
/** Seconds. The tasks say "less than", but exactly 2:00 counts (Wiki); no kill can last exactly 1:40 or 1:20. */
const SPEED = Object.freeze([
  ["Grotesque Guardians Speed-Trialist", 120],
  ["Grotesque Guardians Speed-Chaser", 100],
  ["Grotesque Guardians Speed-Runner", 80],
]);
const KILLS_IN_A_VISIT = Object.freeze([["From Dusk...", 10], ["... 'til Dawn", 20]]);

const complete = (player, task) => Common.api.emitCustomEvent("combat-achievements:complete", { player, task });

/** Tells the roof's player a task is lost, once a fight. */
function tell(fight, task, reason) {
  if (fight.toldLost.has(task)) return;
  fight.toldLost.add(task);
  for (const player of fight.roof.players()) Common.api.emitCustomEvent("combat-achievements:failed", { player, task, reason });
}

/** One of SPECIALS did what its task forbids. Dusk already dying, the kill is made (his prison can still close). */
function specialLanded(fight, special) {
  if (fight.dusk.isDyingFunction?.()) return;
  fight.specialsLanded.add(special);
  const { task, reason } = SPECIALS[special];
  if (!reason) return;
  tell(fight, task, reason);
  tell(fight, PERFECT, reason);
  tell(fight, PERFECT_IN_A_ROW.task, reason + STREAK_LOST);
}

/** The speed tasks a fight of `ticks` earns. */
function timed(player, ticks) {
  for (const [task, seconds] of SPEED) if (ticks * 6 <= seconds * 10) complete(player, task);
}

/** Dusk's death played: what the fight and the visit earned, in the cache's order as recorded. */
function killed(roof, fight, player) {
  for (const [special, { task }] of Object.entries(SPECIALS)) if (!fight.specialsLanded.has(special)) complete(player, task);
  const perfect = fight.specialsLanded.size === 0;
  roof.perfectInARow = perfect ? roof.perfectInARow + 1 : 0;
  if (perfect) complete(player, PERFECT);
  if (roof.perfectInARow >= PERFECT_IN_A_ROW.kills) complete(player, PERFECT_IN_A_ROW.task);
  timed(player, fight.duration);
  roof.kills += 1;
  for (const [task, kills] of KILLS_IN_A_VISIT) if (roof.kills >= kills) complete(player, task);
}

function answerPersonalBest(request) {
  if (request.monster !== MONSTER) return;
  const best = Number(request.player.getAttribute(Common.BEST_ATTRIBUTE)) || 0;
  if (best > 0) request.best = best;
}

function resetBest(request) {
  if (request.monster !== MONSTER) return;
  request.player.setAttribute(Common.BEST_ATTRIBUTE, 0);
  request.handled = true;
}

function attach(api) {
  api.onCustomEvent("combat-achievements:personal-best", answerPersonalBest);
  api.onCustomEvent("combat-achievements:reset-best", resetBest);
}

module.exports = { attach, specialLanded, timed, killed };
