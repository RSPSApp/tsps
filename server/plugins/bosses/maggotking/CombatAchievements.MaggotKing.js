"use strict";

/**
 * The Maggot King's own Combat Achievements, judged on each owner kill in the lair. Task wording from the
 * cache, the rest from the Wiki's page for each task:
 * - King-sized clobbering: "without missing a single melee punish": every slam punished on its impact tick. A
 *   slam whose tick hasn't passed when he dies isn't missed; a punish that rolls a 0 is still made. A kill with
 *   no slam in it has no punish to its name, so it doesn't count.
 * - Perfect Maggot King: "without taking any avoidable damage or him ever being healed": no damage from his
 *   attacks or his poison, no sticky bile touched and no bile falling on the player (both fail "even if no
 *   damage is registered"; poisonous bile already on the ground doesn't, through a protecting helm), and no
 *   larva feeding him.
 * - Cordoned Off, Digging in: never off the back row; 40 tiles walked at most.
 * - Trying to fit in: "using only weapons that can be found in Vampyrium": the weapon the fight began with and
 *   every one attacked with. Spells cast with no weapon are fine.
 * - Maggot King Speed Chaser: the first five kills of a visit in 9 minutes. "The time tracked for the
 *   achievement only takes into account the time spent in combat with the boss": the five fight durations.
 * - Camping the King: twelve kills without leaving (Wiki 15344273).
 */
const Common = require("./Common.MaggotKing");

const SPEED_CHASER = { kills: 5, ticks: 900 };
const CAMPING_KILLS = 12;

/** Poison splats that have landed on this player; it only grows. */
const poisonSplats = (player) => Number(player.getCombat?.()?.getHitQueue?.()?.getPoisonSplatCount?.() ?? 0);

/** What one fight has ruled out. `cordoned`, `digging` and `fitting` are also told to the player as they fail (Fight). */
class Challenges {
  constructor(session) {
    this.session = session;
    this.cordoned = false;
    this.digging = false;
    this.moved = 0;
    this.lastTile = null;
    this.fitting = false;
    this.imperfect = false;
    this.poisonStart = poisonSplats(session.player);
    this.punished = 0;
    this.missedPunish = false;
  }

  /** A slam's impact tick has passed. */
  slamOver(punished) {
    if (punished) this.punished++;
    else this.missedPunish = true;
  }

  /** The fight is over, a few ticks before the kill counts. His poison hurt if any landed, from this fight or an earlier one. */
  close() {
    if (this.session.poisoned && poisonSplats(this.session.player) > this.poisonStart) this.imperfect = true;
  }

  tasks() {
    const tasks = [];
    if (!this.cordoned) tasks.push("Cordoned Off");
    if (!this.digging) tasks.push("Digging in");
    if (!this.fitting) tasks.push("Trying to fit in");
    if (!this.imperfect) tasks.push("Perfect Maggot King");
    if (this.punished > 0 && !this.missedPunish) tasks.push("King-sized clobbering");
    return tasks;
  }
}

/** The owner's kill: `challenges` is the fight's own record, `ticks` its duration as told to the player. */
function ownerKilled(session, challenges, ticks) {
  session.campingKills++;
  session.combatTicks += ticks;
  const tasks = challenges?.tasks() ?? [];
  if (session.campingKills === SPEED_CHASER.kills && session.combatTicks <= SPEED_CHASER.ticks) tasks.push("Maggot King Speed Chaser");
  if (session.campingKills === CAMPING_KILLS) tasks.push("Camping the King");
  for (const task of tasks) Common.api().emitCustomEvent("combat-achievements:complete", { player: session.player, task });
}

module.exports = { Challenges, ownerKilled };
