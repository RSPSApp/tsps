/**
 * The Phantom Muspah's own Combat Achievements (docs/combat-achievements.md): names and
 * descriptions from the cache, rules from each task's OSRS Wiki page, and the failure lines, their
 * order and their (missing) full stops from recording 227/1762's 39 fights. Each fight keeps a
 * record (`fight.achievements`) the other units report to, judged at the kill between the
 * kill-count line and the fight's length, where live prints them:
 * - Can't Escape: no step was taken with Run on. Turning Run on fails nothing by itself, only the
 *   first step after it (227/1762, 12 times of 12: on at tick 12986, stood until 12987, ran at 12988).
 *   The line comes two ticks after that step (12990; 9 of 12, the others in docs/phantom-muspah.md).
 *   The Wiki has turning it on during the fight fail it too (revision 15118524).
 * - Walk Straight Pray True: nothing avoidable hurt the player: a cloud, a spike, the shockwave,
 *   the melee hit, a magic hit (Protect from Magic must be on before the orb is launched) or a
 *   ranged hit off prayer.
 * - Space is Tight: spikes stood on every tile around it as it fell.
 * - Phantom Muspah Manipulator: all three of those. It also fails, with no line, when an attack
 *   reaches the player without its protection prayer on, whatever it deals (Wiki).
 * - Versatile Drainer: three different sources drained the prayer shield. Smite, enchanted sapphire
 *   bolts and the Ancient mace's special do here; the corruption spells, the Wiki's fourth, only
 *   work on players on this server.
 * - More than just a ranged weapon: every point of damage came from a salamander, on the shield too.
 * - Essence Farmer: ten kills in one stay in the lair.
 */
const Common = require("./Common.PhantomMuspah");

const CANT_ESCAPE = "Can't Escape";
const WALK_STRAIGHT = "Walk Straight Pray True";
const MANIPULATOR = "Phantom Muspah Manipulator";
const SPACE_IS_TIGHT = "Space is Tight";
const VERSATILE_DRAINER = "Versatile Drainer";
const SALAMANDER_ONLY = "More than just a ranged weapon";
const ESSENCE_FARMER = "Essence Farmer";

const ESSENCE_FARMER_KILLS = 10;
const DRAIN_SOURCES = 3;
const SALAMANDERS = ["SWAMP_LIZARD", "ORANGE_SALAMANDER", "RED_SALAMANDER", "BLACK_SALAMANDER", "TECU_SALAMANDER"];
const ANCIENT_MACE_SPECIAL = "ancient_mace";

/** The recorded reasons, to the letter. */
const REASONS = {
  ran: "You ran.",
  cloud: "You got hit by a Lightning Cloud",
  spike: "You took damage from a Spike.",
  shockwave: "You got hit by the explosion.",
  melee: "You took damage from the melee attack",
  ranged: "You took damage from an unprayed ranged attack",
  magic: "You took damage from the magic attack",
  salamander: "You used a non-salamander form of damage.",
};

/** Hits on a Muspah -> what the player swung: { salamander, ancientMace }. */
const swings = new WeakMap();

/** A fight's record; none for the quest's Strange Creature, which isn't the boss. */
function track(fight) {
  if (fight.session.quest) return null;
  return { failed: new Set(), drains: new Set(), hurt: false, splats: new WeakSet(), surrounded: false, ran: false };
}

/** Fails `task` for this fight, once, while it stands; with a reason the player is told. */
function fail(fight, task, reason = null) {
  const record = fight.achievements;
  if (!record || fight.over || fight.stopped || record.failed.has(task)) return;
  record.failed.add(task);
  if (reason) Common.api.emitCustomEvent("combat-achievements:failed", { player: fight.player, task, reason });
}

/** Avoidable damage. The Manipulator's line comes first (recorded, every time). */
function avoidable(fight, source) {
  fail(fight, MANIPULATOR, REASONS[source]);
  fail(fight, WALK_STRAIGHT, REASONS[source]);
}

/**
 * One of the Muspah's attacks reached the player: what it dealt, whether its protection prayer was
 * on, and, for the magic orb, whether it was on when the orb was launched.
 */
function struck(fight, style, { dealt, prayed, prayedAtLaunch = prayed }) {
  const failed = {
    melee: dealt > 0,
    ranged: dealt > 0 && !prayed,
    magic: dealt > 0 || !prayedAtLaunch,
  }[style];
  if (failed) avoidable(fight, style);
  if (style !== "melee" && !prayed) fail(fight, MANIPULATOR);
}

function ran(fight) {
  fail(fight, MANIPULATOR, REASONS.ran);
  fail(fight, CANT_ESCAPE, REASONS.ran);
}

/** Whether the player took a step with Run on; tasks run before players move, so it's last tick's there. */
function steppedRunning({ player }) {
  const movement = player.getMovementQueue();
  return movement.didRunThisCycle() || (movement.didMoveThisCycle() && player.isRunningReturn());
}

/** Every tick: a step with Run on is seen the tick after it, and told the tick after that (recorded). */
function watchRunning(fight) {
  const record = fight.achievements;
  if (!record) return;
  if (record.ran) ran(fight);
  else record.ran = steppedRunning(fight);
}

/** Something drained the prayer shield. */
function drained(fight, source) {
  fight.achievements?.drains.add(source);
}

/** A player's attack on the Muspah as it is made: a later weapon switch doesn't change what dealt it. */
function noteSwing({ player, target, hit }) {
  if (!target?.__muspahFight || !hit) return;
  const { Equipment, ItemIdentifiers } = Common.core;
  const weapon = player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() ?? -1;
  const spell = hit.getSpell?.() ?? null;
  swings.set(hit, {
    // Blaze is the salamander's own spell; any other cast with one in hand isn't its damage.
    salamander: SALAMANDERS.some((name) => ItemIdentifiers[name] === weapon) && (!spell || spell.spellId() === weapon),
    ancientMace: !spell && player.isSpecialActivated() && player.getCombatSpecial()?.getId() === ANCIENT_MACE_SPECIAL,
  });
}

/** Whether a hit was the Ancient mace's special, which drains the shield by its damage. */
const isAncientMaceSpecial = (hit) => swings.get(hit)?.ancientMace === true;

function dealt(fight, salamander) {
  fight.achievements.hurt = true;
  if (!salamander) fail(fight, SALAMANDER_ONLY, REASONS.salamander);
}

/** A player's attack lands, before the shield takes its damage. */
function hit(fight, pendingHit) {
  if (!fight.achievements) return;
  for (const splat of pendingHit.getHits()) fight.achievements.splats.add(splat);
  if (pendingHit.getTotalDamage() > 0) dealt(fight, swings.get(pendingHit)?.salamander === true);
}

/** Damage that was no attack of the player's: a thrall's, recoil, Vengeance, poison. */
function otherDamage({ target, hit: splat }) {
  const fight = target?.__muspahFight;
  if (!fight?.achievements || fight.over || fight.achievements.splats.has(splat) || splat.getDamage() <= 0) return;
  dealt(fight, false);
}

/**
 * As it falls: a step with Run on whose line isn't due yet still counts, and whether spikes stand on
 * all the tiles around it, corners included.
 */
function fell(fight) {
  if (!fight.achievements) return;
  if (fight.achievements.ran || steppedRunning(fight)) ran(fight);
  const [x, y] = fight.session.lairTile(fight.muspah.getLocation());
  const size = fight.muspah.getSize();
  const standing = new Set(fight.spikes.standing().map(({ tile }) => `${tile[0]},${tile[1]}`));
  let surrounded = true;
  for (let dx = -1; dx <= size; dx++) {
    for (let dy = -1; dy <= size; dy++) {
      const beside = dx === -1 || dy === -1 || dx === size || dy === size;
      if (beside && !standing.has(`${x + dx},${y + dy}`)) surrounded = false;
    }
  }
  fight.achievements.surrounded = surrounded;
}

/** The kill has been counted: the tasks it finishes. */
function judge(fight) {
  const { achievements: record, player, session } = fight;
  if (!record) return;
  session.kills = (session.kills ?? 0) + 1;
  const clean = (task) => !record.failed.has(task);
  const done = [];
  if (clean(CANT_ESCAPE)) done.push(CANT_ESCAPE);
  if (record.drains.size >= DRAIN_SOURCES) done.push(VERSATILE_DRAINER);
  if (record.hurt && clean(SALAMANDER_ONLY)) done.push(SALAMANDER_ONLY);
  if (session.kills === ESSENCE_FARMER_KILLS) done.push(ESSENCE_FARMER);
  if (record.surrounded) done.push(SPACE_IS_TIGHT);
  if (clean(WALK_STRAIGHT)) done.push(WALK_STRAIGHT);
  if (record.surrounded && clean(MANIPULATOR)) done.push(MANIPULATOR);
  for (const task of done) Common.api.emitCustomEvent("combat-achievements:complete", { player, task });
}

function attachCombatAchievements(api) {
  api.onPlayerDealtDamage(noteSwing);
  api.onCustomEvent("combat:damage-apply", otherDamage);
}

module.exports = {
  attachCombatAchievements, track, avoidable, struck, watchRunning, drained, hit, isAncientMaceSpecial, fell, judge,
};
