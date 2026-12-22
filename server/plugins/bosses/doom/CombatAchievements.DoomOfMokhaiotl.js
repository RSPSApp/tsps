"use strict";

/**
 * The Doom of Mokhaiotl's Combat Achievements (plugins/achievements/combatachievements/): how deep a
 * delve was, delve 1's time, a run from delve 1 through 8's time, and what the player did on the way. Its
 * kill count is the delves completed (total_dom_levels, varp 4807), the count DoomRecords keeps.
 *
 * The rules are the cache's task texts, then the Wiki's page for each task (December 2026):
 * - Exposed Doom: "during its Melee charge phase", at any delve. The melee hit that stops the charge and its
 *   bonus the tick after count (rsprox 1164 t185: finished on the tick of a melee punish kill).
 * - Mokhaiotl Drift: delve 8 or deeper, "before he finishes the first burrow phase". Wiki: it still counts just
 *   as the Doom surfaces, "a few ticks" before the phase ends.
 * - Grub Patrol: no larva absorbed (the count live keeps in varbit 17758, dom_missed_orbs).
 * - Perfect Doom: as Grub Patrol, and no health lost to the Doom's attacks, debris, larva blasts, shockwaves,
 *   beam, trample or slams, and no step in acid while it is up.
 * - The Praying Mantis: Prayer never rises. Wiki: holy water at or above the base level restores nothing and is
 *   fine, a boost during the encounter isn't. Between delves counts too (Jagex, 3 September 2025).
 * - Duel of Mokhaiotl: Wiki: larva blasts on the Doom outside its shield, a scorching bow or demonbane spells on
 *   the shield, and punches fail it; larvae during the shield, poison, burns and zombified thralls don't.
 * - Darkness Is Your Ally?: no weapon on the Wiki's demonbane list is worn. Demonbane spells are allowed.
 * - Mine's Better: Wiki: defenders, god books, the antler guard, the aquanite hopper and the Tortugan shield
 *   aren't shields; crystal and elysian shields are. The cache's shield categories split them the same way.
 * - Mopping up: one earthen shield clears 8 tiles of acid. Wiki: finished at once, not on the kill.
 *
 * Where the texts leave it open, here:
 * - A "levels 1-8" task runs from delve 1's Doom surfacing (live's level start, varp 4805) to delve 8's defeat,
 *   between delves included. Worn items are read once a tick, so a swap back within the tick isn't seen.
 * - The burrow phase ends with the surfacing animation (12418, 150 cycles in the cache): 5 ticks.
 * - Recoil and Vengeance don't fail the Duel: a reflection isn't its wearer's damage (see
 *   HitDamage.creditsItsSource), as in the other "only" tasks. Blows that deal no damage don't either.
 * - No "You have failed ..." line: no recording of the Doom shows one.
 */

const Shared = require("./Shared.DoomOfMokhaiotl");
const Records = require("./Records.DoomOfMokhaiotl");
const HolyWater = require("./HolyWater.DoomOfMokhaiotl");

const DEPTH = [["Doom Adept", 3], ["Doom Veteran", 8], ["It's Dark Down Here", 16]];
const FIRST_DELVE_SECONDS = 30;
const RUN_TO_EIGHT = [["Doom Chaser", 10 * 60], ["Doom Racer", 7 * 60 + 15]];

const GRUB_PATROL = "Grub Patrol";
const PERFECT = "Perfect Doom";
const MANTIS = "The Praying Mantis";
const DUEL = "Duel of Mokhaiotl";
const DARKNESS = "Darkness Is Your Ally?";
const MINES_BETTER = "Mine's Better";
/** "Defeat the Doom of Mokhaiotl levels 1-8 ...": won with delve 8 of a run that broke none of its rule. */
const UNBROKEN_RUN = [GRUB_PATROL, PERFECT, MANTIS, DUEL, DARKNESS, MINES_BETTER];

const DRIFT_LEVEL = 8;
const SURFACING_TICKS = 5;
const MOPPING_UP_TILES = 8;

/** Wiki, "Demonbane weapons" (the infernal tecpatl was a league's); an inactive arclight is still one. */
const DEMONBANE_WEAPON = /^(silverlight|darklight|arclight|emberlight|burning claws|scorching bow|purging staff|holy water|infernal tecpatl)\b/i;
/** The cache's categories of worn shields: 18, and 107 for the crystal shield. Defenders are 494. */
const SHIELD_CATEGORIES = new Set([18, 107]);
const ZOMBIFIED_THRALLS = new Set([10884, 10885, 10886]);

const totalDelves = (player) => Object.values(Records.personal(player).completions).reduce((sum, value) => sum + value, 0);

function worn(player, slot) {
  const id = player.getEquipment().getItems()[slot]?.getId?.() ?? -1;
  return id > 0 ? Shared.core().CacheDefinitions.getItem(id) : null;
}

/** Wiki: punching fails the Duel, so a weapon has to be worn. */
function oneHandedMelee(player, hit) {
  const { CombatType, Equipment, ItemDefinition } = Shared.core();
  if (hit.getCombatType() !== CombatType.MELEE) return false;
  const id = player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.() ?? -1;
  return id > 0 && !ItemDefinition.forId(id).isDoubleHanded();
}

/** What one run has done so far that its tasks turn on. The fight's units report to it. */
class Attempt {
  constructor(run) {
    this.run = run;
    this.begun = false;
    this.broken = new Set();
    /** The tick this delve's Doom first came out of its burrow. */
    this.outOfBurrowAt = null;
    /** Whether each blow in the air was one-handed melee: read on the swing, as the weapon may change by the landing. */
    this.swings = new WeakMap();
    this.fightDamage = new WeakSet();
    this.grubBlasts = new WeakSet();
    this.landing = null;
    this.zombified = false;
    this.exposed = false;
    this.drifted = false;
  }

  breaks(task) {
    if (this.begun) this.broken.add(task);
  }

  /** The Doom is up at the start of a delve. */
  surfaced() {
    this.begun = true;
    this.outOfBurrowAt = null;
    this.readWorn();
  }

  tick() {
    if (this.begun) this.readWorn();
  }

  readWorn() {
    const { Equipment } = Shared.core();
    const { player } = this.run;
    if (!this.broken.has(DARKNESS) && DEMONBANE_WEAPON.test(worn(player, Equipment.WEAPON_SLOT)?.name ?? "")) this.breaks(DARKNESS);
    if (!this.broken.has(MINES_BETTER) && !SHIELD_CATEGORIES.has(worn(player, Equipment.SHIELD_SLOT)?.category)) this.breaks(MINES_BETTER);
  }

  // ---------------------------------------------------------------- the player

  /** Damage run.hurt queued: the fight's, though it names no source. */
  hurtBy(hit) {
    if (hit) this.fightDamage.add(hit);
  }

  playerLostHealth(hit) {
    if (hit.getSource() === this.run.boss || this.fightDamage.has(hit)) this.breaks(PERFECT);
  }

  steppedInAcid() {
    this.breaks(PERFECT);
  }

  prayerRose() {
    this.breaks(MANTIS);
  }

  // ---------------------------------------------------------------- the Doom

  swung(player, hit) {
    this.swings.set(hit, oneHandedMelee(player, hit));
  }

  /** A blow on the Doom or its shield, with what it will deal there. */
  struck(hit) {
    if (hit.getTotalDamage() > 0 && !(this.swings.get(hit) ?? oneHandedMelee(this.run.player, hit))) this.breaks(DUEL);
  }

  /** A larva bursting on the Doom itself rather than its shield. */
  grubBlast(hit) {
    if (hit) this.grubBlasts.add(hit);
  }

  /** Damage that is no blow of the player's: a larva's blast, or a thrall that isn't melee. */
  bossLostHealth(hit) {
    if (hit.getHealthLost() <= 0) return;
    if (this.grubBlasts.has(hit) || (hit.getOrigin() === "thrall" && !this.zombified)) this.breaks(DUEL);
  }

  leftBurrow() {
    this.outOfBurrowAt ??= this.run.ticks;
  }

  /** The earthen shield's `count`th tile of acid. */
  splatCleared(count) {
    if (count === MOPPING_UP_TILES) complete(this.run.player, "Mopping up");
  }

  /** The Doom is beaten, before the run clears what it was doing. */
  downed() {
    const { run } = this;
    this.exposed = run.attacks.charging || HolyWater.punished(run);
    this.drifted = run.level >= DRIFT_LEVEL && (this.outOfBurrowAt === null || run.ticks - this.outOfBurrowAt < SURFACING_TICKS);
    // The killing blow gets here before its own "combat:damage-applied".
    if (this.landing) this.bossLostHealth(this.landing);
    if (run.hazards.charge > 0) for (const task of [GRUB_PATROL, PERFECT]) this.breaks(task);
  }
}

function complete(player, task) {
  Shared.api().emitCustomEvent("combat-achievements:complete", { player, task });
}

/** A delve won: `ticks` its own time; the run's time so far is run.runTicks. */
function defeated(run, ticks) {
  const { player, level, achievements } = run;
  const api = Shared.api();
  api.emitCustomEvent("combat-achievements:kill", { player, monster: "Doom of Mokhaiotl", count: totalDelves(player) });
  // `doom:delve-defeated` { player, level }: the delve won (a league's "Defeat the Doom ... at delve level 8").
  api.emitCustomEvent("doom:delve-defeated", { player, level });
  const throughEight = level === 8 && run.startedAt === 1;
  for (const [task, depth] of DEPTH) if (level >= depth) complete(player, task);
  if (achievements.exposed) complete(player, "Exposed Doom");
  if (achievements.drifted) complete(player, "Mokhaiotl Drift");
  if (throughEight) for (const task of UNBROKEN_RUN) if (!achievements.broken.has(task)) complete(player, task);
  if (level === 1 && ticks * 0.6 < FIRST_DELVE_SECONDS) complete(player, "Doom Crawler");
  if (throughEight) for (const [task, limit] of RUN_TO_EIGHT) if (run.runTicks * 0.6 < limit) complete(player, task);
}

function answerKillCount({ player, counts }) {
  const total = totalDelves(player);
  if (total > 0) counts["Doom of Mokhaiotl"] = total;
}

module.exports = function registerDoomCombatAchievements(api) {
  // Run.* requires this unit, so it is asked for once both have loaded.
  const { runOf } = require("./Run.DoomOfMokhaiotl");
  const { Skill } = api.core;
  const attemptOf = (player) => runOf(player)?.achievements;
  /** The attempt a hit on `npc` counts in: only the Doom itself, not its larvae or the earth. */
  const attemptOn = (npc) => (npc.__doomRun?.boss === npc ? npc.__doomRun.achievements : undefined);

  api.onCustomEvent("combat-achievements:kill-count", answerKillCount);
  api.onCustomEvent("skills:current-level-changed", ({ player, skill, previous, current }) => {
    if (skill === Skill.PRAYER && current > previous) attemptOf(player)?.prayerRose();
  });
  api.onPlayerDealtDamage(({ player, target, hit }) => attemptOn(target)?.swung(player, hit));
  api.onCustomEvent("magic:thrall-attack", ({ thrall, target }) => {
    const attempt = attemptOn(target);
    if (attempt) attempt.zombified = ZOMBIFIED_THRALLS.has(thrall.getId());
  });
  api.onCustomEvent("combat:damage-apply", ({ target, hit }) => {
    const attempt = attemptOn(target);
    if (attempt) attempt.landing = hit;
  });
  api.onCustomEvent("combat:damage-applied", ({ target, hit }) => {
    const attempt = attemptOn(target);
    if (attempt) attempt.bossLostHealth(hit);
    else attemptOf(target)?.playerLostHealth(hit);
  });
};

Object.assign(module.exports, { Attempt, defeated });
