/**
 * Yama's ways of hurting the challenger, shared by the fight's units: a styled hit that rolls
 * like any NPC attack and lets a share of itself through the protection prayer, as the fight's rules say,
 * typeless damage from the arena, burn, poison, roots, and the map animations and projectiles
 * the attacks show.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const Common = require("./Common.Yama");
const { blockNow } = require("../../combat/effects/DinhsBulwark.EquipmentEffects");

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

/**
 * Yama's damage on the challenger, as it shows: the kill's "perfect" line, a contract's toll and the Combat Achievements'
 * record. `source` names a hit the challenger could have kept off: "fire" or "shadow" by its element, "melee" (his
 * swing), "flare" (a void flare's explosion). None for what no play avoids: the share a protection prayer lets through,
 * the glyph of fire's own burn, the Judge's shake.
 */
function felt(player, amount, source) {
  if (amount <= 0) return;
  player.__yamaHurt = true;
  fights.get(player)?.hurt?.(amount, source);
}

/** What a protection prayer leaves of a hit: `share` of each roll, rounded down (docs/yama.md). */
function throughPrayer(hit, share) {
  hit.multiplyRolls(Math.max(0, share));
}

/**
 * A styled hit from `npc`, landing `delay` ticks from now. The protection prayer of its style
 * lets `penetration` of the roll through (0 blocks it). `accurate` skips the accuracy roll;
 * `bonusPercent` grows the roll by that percent first (Wretched Strength). Both the prayer and
 * `guard` (a glyph: returns true when it soaks the hit up) are read as the hit lands, after that
 * tick's clicks and the glyphs' own tick (captured: a prayer switched on, or a glyph fading, on the landing tick counts).
 * `source`: what it is when neither stops it (`felt`).
 */
function strike(npc, player, style, maxHit, delay, { penetration = 0, accurate = false, bonusPercent = 0, guard = null, source } = {}) {
  const { PendingHit, CombatFactory, World } = Common.core;
  const hit = new PendingHit(npc, player, styleMethod(style), { delay, rollAccuracy: !accurate });
  CombatFactory.applyStyleDamage(hit, Math.max(0, Math.floor(maxHit)), { bypassProtectionPrayer: true });
  if (bonusPercent > 0) {
    for (const part of hit.getHits()) part.setDamage(part.getDamage() + Math.floor(part.getDamage() * bonusPercent / 100));
    hit.updateTotalDamage();
  }
  // The glyph and the protection prayer are read as the hit lands (strikeLands), not as it is cast.
  hit.__yamaStrike = { style, penetration, guard, source };
  player.getCombat().getHitQueue().addPendingHit(hit, World.getProcessCycle() + Math.max(0, delay));
  return hit;
}

/** The splat a glyph's soaked-up hit shows (captured: a type of its own, not the plain 0). */
function glyphSplat(part) {
  const { blockSplat } = Common.data.glyphs;
  part.setSplatTypes?.(blockSplat.mine, blockSplat.others);
}

/** One of Yama's styled hits landing: the glyph or the prayer takes its share, then its damage is felt. */
function strikeLands({ player, hit }) {
  const strike = hit?.__yamaStrike;
  if (!strike) return;
  let { source } = strike;
  if (strike.guard?.()) {
    strike.soaked = true;
    for (const part of hit.getHits()) {
      part.setDamage(0);
      glyphSplat(part);
    }
    hit.updateTotalDamage();
  } else if (protectedFrom(player, strike.style)) {
    throughPrayer(hit, strike.penetration);
    source = undefined;
  }
  felt(player, hit.getTotalDamage(), source);
}

/**
 * Damage no prayer or armour stops (the arena's hazards, the flares, glyphs of fire). `soaked`: a glyph
 * took it, so a 0 with the glyph's own splat. `splat`: `{ mine, others }`, a cache hitsplat of its own (the burn's).
 * `source`: see `felt`. `whole`: a death a contract deals, which nothing reduces.
 */
function damage(player, amount, { soaked = false, splat = null, source, whole = false } = {}) {
  const { HitDamage, HitMask } = Common.core;
  const value = Math.max(0, Math.floor(amount));
  const part = new HitDamage(value, value > 0 ? HitMask.RED : HitMask.BLUE);
  if (splat) part.markStatusDamage(); // the burn is no attack
  else part.markAttack();
  part.markMonsterHit(!whole);
  if (soaked) glyphSplat(part);
  else if (splat && value > 0) part.setSplatTypes?.(splat.mine, splat.others);
  const dealt = blockNow(player, part).getDamage();
  felt(player, dealt, source);
  player.getCombat().getHitQueue().addPendingDamage([part]);
  return dealt;
}

/**
 * Set alight: 1 damage at once, then every 4 ticks, `total` + 1 hits in all (captured: the varbit player_own_burn_damage_total
 * counts down from the second hit to 0 on the last, the hitsplat is the burn's own type). A new burn while one runs only tops it up.
 */
function burn(fight, total) {
  const { player } = fight;
  const sender = player.getPacketSender();
  const { splat } = Common.data.burn;
  player.sendMessage(SET_ALIGHT);
  const running = fight.burning;
  fight.burnLeft = Math.max(fight.burnLeft ?? 0, total);
  sender.sendVarbit(BURN_VARBIT, fight.burnLeft);
  sender.sendVarbit(BURN_HITSPLAT_VARBIT, 1);
  if (running) return;
  fight.burning = true;
  const run = fight.burnRun = (fight.burnRun ?? 0) + 1;
  damage(player, 1, { splat, source: "fire" });
  const step = () => {
    if (fight.burnRun !== run || !fight.burning) return;
    fight.burnLeft--;
    if (fight.stopped || !player.isRegistered()) {
      stopBurn(fight);
      return;
    }
    // Captured (22 burns): the last hit comes with the total reaching 0, so a burn of 10 is 11 hits.
    damage(player, 1, { splat, source: "fire" });
    if (fight.burnLeft <= 0) {
      stopBurn(fight);
      return;
    }
    sender.sendVarbit(BURN_VARBIT, fight.burnLeft);
    fight.at(BURN_INTERVAL_TICKS, step);
  };
  fight.at(BURN_INTERVAL_TICKS, step);
}

/** The burn goes out (captured: Yama's slam to the Judge ends it, the varbits cleared on that tick). */
function stopBurn(fight) {
  if (!fight.burning) return;
  fight.burning = false;
  fight.burnLeft = 0;
  if (fight.stopped || !fight.player.isRegistered()) return;
  const sender = fight.player.getPacketSender();
  sender.sendVarbit(BURN_VARBIT, 0);
  sender.sendVarbit(BURN_HITSPLAT_VARBIT, 0);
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

/** The walk-only source of a held run (`holdRun`). */
const NO_RUN = "yama-no-run";
/** Each held player's run setting from before the ban (a WeakMap: the key is also "held"). */
const runHeld = new WeakMap();

/**
 * Meteor Strike's run ban (captured: 8 of 8): the run setting (varp 173, `varp`) goes to 0 as the marker appears and
 * back to what it was as the meteor lands; every step in between is a walk. The setting itself is turned off for
 * the ban, not just the walking: the run energy packet (every tick the player runs, rests or drinks) carries the
 * setting and would put the orb back on (seen in a local run: 1 then 0 then 1 in the one tick). A click on the orb meanwhile
 * changes the setting but not the walking, and the setting comes back as it was before the ban.
 */
function holdRun(player, held, varp) {
  if (held === runHeld.has(player)) return;
  if (held) {
    runHeld.set(player, player.isRunningReturn?.() === true);
    player.setRunning?.(false);
  } else {
    player.setRunning?.(runHeld.get(player) === true);
    runHeld.delete(player);
  }
  player.setWalkOnly?.(NO_RUN, held);
  player.getPacketSender?.().sendConfig(varp, !held && player.isRunningReturn?.() ? 1 : 0);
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
  if (spec) player.getPacketSender().sendSoundEffect(spec.id, spec.loops ?? 1, spec.delay ?? 0);
}

/** The cavern shaking: the camera on its three axes, reset `resetTicks` on (captured). */
function shake(fight, { random = [5, 8], resetTicks }) {
  const sender = fight.player.getPacketSender();
  for (let axis = 0; axis < 3; axis++) CameraShake.send(sender, "combat", axis, randomInt(...random), 0, 0);
  fight.at(resetTicks, () => sender.sendCameraReset());
}

/** "combat:npc-poison": the shared roll, a first hit of 6, is not his; his own attacks poison (Attacks.Yama). */
function sharedPoison(event) {
  if (event.attacker?.getId?.() === Common.data.npcs.yama) event.handled = true;
}

function attachHits(api) {
  api.onPlayerHitModify(strikeLands);
  api.onCustomEvent("combat:npc-poison", sharedPoison);
}

module.exports = {
  attachHits, bind, throughPrayer, strike, damage, burn, stopBurn, poison, root, holdRun, drainPrayer, graphic, tileGraphic, projectile, sound, shake,
  protectedFrom, randomInt,
};
