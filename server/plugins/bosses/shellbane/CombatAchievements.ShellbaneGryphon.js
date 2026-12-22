/**
 * The Shellbane gryphon's Combat Achievements (plugins/achievements/combatachievements/) that the kill
 * count and the kill's length don't decide, judged on each kill in the cave. Task wording from the cache, the
 * rest from the Wiki's page for each task:
 * - Dry Cleaning: "after clearing its corrosive spit from your armour": in this fight everything was
 *   taken off while the armour corroded ("unequip ALL items or it won't work. Once the game message
 *   Your armour stops corroding. appears ... finish the kill"). Letting it run out clears nothing.
 * - Perfect Shellbane: "without taking damage", its ranged attack included, the one that can't be avoided.
 * - Featherweight Fighter: five kills "without leaving the cave, while wearing gear weighing less than
 *   40kg": under 40 kg equipped from its spawn to its death. Other kills between them don't matter.
 * - Shellbane Speedrunner: the tenth kill within 12:30 of entering, its respawns included.
 * - Shellbane Survivor: 25 kills without leaving.
 * Leaving in any way, logging out included, ends the cave and its count. Troubled Tortugans' gryphon runs
 * the same fight outside this cave and earns none of these.
 */
const Common = require("./Common.ShellbaneGryphon");

const FEATHERWEIGHT_KILLS = 5;
const SPEEDRUN = { kills: 10, ticks: 1250 };
const SURVIVOR_KILLS = 25;

/** What one fight has done and ruled out. */
class Challenges {
  constructor() {
    this.hurt = false;
    this.cleaned = false;
    this.heavy = false;
  }

  /** Each tick of the fight: the weight equipped. */
  weigh(player) {
    if (!this.heavy && Common.wornWeight(player) >= Common.data.knockback.weight) this.heavy = true;
  }
}

/** The player is in the cave: what they do until they leave it is one visit. */
function entered(cave) {
  cave.visit = { since: Common.core.World.getProcessCycle(), kills: 0, lightKills: 0 };
}

/** Its attacks that hurt the player; the specials' damage is typeless and told by the fight (Fight.hurt). */
function hitTaken({ attacker, target, hit }) {
  const cave = attacker?.__sgCave;
  if (!cave?.fight || cave.fight.player() !== target || !(hit.getTotalDamage() > 0)) return;
  cave.fight.challenges.hurt = true;
}

/** The tasks this kill finishes. */
function finishedBy(cave, fight, player) {
  const { visit } = cave;
  if (!visit || player !== cave.player) return [];
  const { hurt, cleaned, heavy } = fight.challenges;
  const tasks = [];
  if (cleaned) tasks.push("Dry Cleaning");
  if (!hurt) tasks.push("Perfect Shellbane");
  visit.kills++;
  if (!heavy) {
    visit.lightKills++;
    if (visit.lightKills === FEATHERWEIGHT_KILLS) tasks.push("Featherweight Fighter");
  }
  if (visit.kills === SPEEDRUN.kills && Common.core.World.getProcessCycle() - visit.since <= SPEEDRUN.ticks) tasks.push("Shellbane Speedrunner");
  if (visit.kills === SURVIVOR_KILLS) tasks.push("Shellbane Survivor");
  return tasks;
}

function complete(player, tasks) {
  for (const task of tasks) Common.api.emitCustomEvent("combat-achievements:complete", { player, task });
}

function attachCombatAchievements(api) {
  api.onCombatHitResolved(hitTaken);
}

module.exports = { attachCombatAchievements, Challenges, entered, finishedBy, complete };
