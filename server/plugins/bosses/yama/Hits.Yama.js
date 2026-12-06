/**
 * Yama's ways of hurting the challenger, shared by the fight's units: a styled hit that rolls
 * like any NPC attack and lets a share of itself through the protection prayer, as the fight's rules say,
 * typeless damage from the arena, burn, poison, roots, and the map animations and projectiles
 * the attacks show.
 */
const Common = require("./Common.Yama");

const BURN_VARBIT = 10964;
const BURN_HITSPLAT_VARBIT = 10965;
const BURN_INTERVAL_TICKS = 4;
const SET_ALIGHT = "<col=ff8e32>You have been set alight!";

const styleMethods = new Map();

function styleMethod(style) {
  let method = styleMethods.get(style);
  if (!method) {
    const { CombatMethod, CombatType } = Common.core;
    const type = { melee: CombatType.MELEE, ranged: CombatType.RANGED, magic: CombatType.MAGIC }[style];
    method = new (class extends CombatMethod {
      type() {
        return type;
      }

      hits() {
        return [];
      }
    })();
    styleMethods.set(style, method);
  }
  return method;
}

const PRAYER_FOR = { melee: "PROTECT_FROM_MELEE", ranged: "PROTECT_FROM_MISSILES", magic: "PROTECT_FROM_MAGIC" };

function protectedFrom(player, style) {
  const { PrayerHandler } = Common.core;
  const prayer = PRAYER_FOR[style];
  return Boolean(prayer) && PrayerHandler.isActivated(player, PrayerHandler[prayer]);
}

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/** Per challenger: the fight they are in, for what its damage does besides hurting (Fight.Yama). */
const fights = new WeakMap();

function bind(player, fight) {
  if (fight) fights.set(player, fight);
  else fights.delete(player);
}

/** Yama's damage on the challenger, as it shows: the kill's "perfect" line, and a contract's toll. */
function felt(player, amount) {
  if (amount <= 0) return;
  player.__yamaHurt = true;
  fights.get(player)?.hurt?.(amount);
}

/** What a protection prayer leaves of a hit: `share` of each roll, rounded down (docs/yama.md). */
function throughPrayer(hit, share) {
  for (const part of hit.getHits()) part.setDamage(Math.floor(part.getDamage() * Math.max(0, share)));
  hit.updateTotalDamage();
}

/**
 * A styled hit from `npc`, landing `delay` ticks from now. The protection prayer of its style
 * lets `penetration` of the roll through (0 blocks it). `accurate` skips the accuracy roll;
 * `bonusPercent` grows the roll by that percent first (Wretched Strength).
 */
function strike(npc, player, style, maxHit, delay, { penetration = 0, accurate = false, bonusPercent = 0 } = {}) {
  const { PendingHit, CombatFactory, World } = Common.core;
  const hit = new PendingHit(npc, player, styleMethod(style), { delay, rollAccuracy: !accurate });
  CombatFactory.applyStyleDamage(hit, Math.max(0, Math.floor(maxHit)), { bypassProtectionPrayer: true });
  if (bonusPercent > 0) {
    for (const part of hit.getHits()) part.setDamage(part.getDamage() + Math.floor(part.getDamage() * bonusPercent / 100));
    hit.updateTotalDamage();
  }
  if (protectedFrom(player, style)) throughPrayer(hit, penetration);
  hit.__yamaStrike = true;
  player.getCombat().getHitQueue().addPendingHit(hit, World.getProcessCycle() + Math.max(0, delay));
  return hit;
}

/** One of Yama's styled hits landing: its damage is felt. */
function strikeLands({ player, hit }) {
  if (hit?.__yamaStrike) felt(player, hit.getTotalDamage());
}

/** Damage no prayer or armour stops (the arena's hazards, the flares, glyphs of fire). */
function damage(player, amount) {
  const { HitDamage, HitMask } = Common.core;
  const value = Math.max(0, Math.floor(amount));
  felt(player, value);
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(value, value > 0 ? HitMask.RED : HitMask.BLUE)]);
}

/** Set alight: 1 damage every 4 ticks, `total` times (varbit player_own_burn_damage_total). */
function burn(fight, total) {
  const { player } = fight;
  const sender = player.getPacketSender();
  player.sendMessage(SET_ALIGHT);
  let left = Math.max(fight.burnLeft ?? 0, total);
  fight.burnLeft = left;
  sender.sendVarbit(BURN_VARBIT, left);
  sender.sendVarbit(BURN_HITSPLAT_VARBIT, 1);
  if (fight.burning) return;
  fight.burning = true;
  const step = () => {
    if (fight.stopped || !player.isRegistered() || fight.burnLeft <= 0) {
      fight.burning = false;
      sender.sendVarbit(BURN_HITSPLAT_VARBIT, 0);
      return;
    }
    damage(player, 1);
    fight.burnLeft--;
    sender.sendVarbit(BURN_VARBIT, fight.burnLeft);
    fight.at(BURN_INTERVAL_TICKS, step);
  };
  fight.at(BURN_INTERVAL_TICKS, step);
}

/**
 * Yama's poison, from a first hit (Wiki: "starting at 20"). poisonEntity takes severity, hit x 5: the poison varp goes
 * 0 -> 100 (rsprox_transcripts/234/00788.txt:374372, 11 times across the recordings).
 */
function poison(player, hit) {
  const { CombatFactory } = Common.core;
  CombatFactory.poisonEntity(player, hit * 5);
}

/** Rooted in place for `ticks` (no message, no freeze immunity after). */
function root(player, ticks) {
  const { TimerKey } = Common.core;
  player.getTimers().registers(TimerKey.FREEZE, ticks);
  player.getMovementQueue().reset();
}

function drainPrayer(player, points) {
  const { Skill } = Common.core;
  const skills = player.getSkillManager();
  const now = skills.getCurrentLevel(Skill.PRAYER);
  skills.setCurrentLevel(Skill.PRAYER, Math.max(0, now - Math.max(0, Math.floor(points))), true);
}

function graphic(id, { delay = 0, height = 0 } = {}) {
  const { Graphic } = Common.core;
  const gfx = new Graphic(id);
  gfx.delay = delay;
  gfx.height = height;
  return gfx;
}

/** A map animation the challenger sees on a tile. */
function tileGraphic(player, location, id, options) {
  player.getPacketSender().sendGraphic(graphic(id, options), location);
}

/** A projectile from `from` (a mobile or a tile) to `to` (a mobile or a tile), as captured. */
function projectile(fight, from, to, spec) {
  const { Projectile, Location } = Common.core;
  const tileOf = (thing) => (thing instanceof Location ? thing : Projectile.centreOf(thing));
  const lockon = to instanceof Location ? null : to;
  new Projectile(tileOf(from), tileOf(to), lockon, spec.id, spec.start, spec.end, spec.startHeight, spec.endHeight, fight.session.area)
    .withAngle(spec.angle)
    .withProgress(spec.progress)
    .sendProjectile();
}

function sound(player, spec) {
  if (spec) player.getPacketSender().sendSoundEffect(spec.id, 1, spec.delay ?? 0);
}

function attachHits(api) {
  api.onPlayerHitModify(strikeLands);
}

module.exports = {
  attachHits, bind, throughPrayer, strike, damage, burn, poison, root, drainPrayer, graphic, tileGraphic, projectile, sound,
  protectedFrom, randomInt,
};
