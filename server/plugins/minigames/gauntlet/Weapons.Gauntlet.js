"use strict";

/**
 * The Gauntlet's weapons in combat (Wiki):
 * - crystal / corrupted halberd: a halberd that attacks every 4 ticks (not 7), reach 2;
 * - crystal / corrupted bow: no ammunition (the strength is on the bow), every 5 ticks, range 10;
 * - crystal / corrupted staff: a powered staff with a built-in spell, every 4 ticks, range 10,
 *   max hit 23 / 31 / 39 by tier regardless of level.
 *
 * The staff's cast (rsprox 3276, 3285 and 1158, revisions 234 and 237): animation 1167, graphics
 * 1719 / 1720 / 1721 (corrupted 1722 / 1723 / 1724), as STAFF below sets out.
 */

const Shared = require("./Shared.Gauntlet");
const Items = require("./Items.Gauntlet");

const HALBERDS = [...Items.MODES.regular.halberd, ...Items.MODES.corrupted.halberd];
const BOWS = [...Items.MODES.regular.bow, ...Items.MODES.corrupted.bow];
const STAFF_MAX_HITS = new Map([
  ...Items.MODES.regular.staff.map((id, tier) => [id, [23, 31, 39][tier]]),
  ...Items.MODES.corrupted.staff.map((id, tier) => [id, [23, 31, 39][tier]]),
]);
const CORRUPTED_STAFFS = new Set(Items.MODES.corrupted.staff);

const STAFF = {
  SPEED: 4,
  RANGE: 10,
  ANIMATION: 1167,
  GRAPHIC: { regular: { cast: 1719, travel: 1720, impact: 1721 }, corrupted: { cast: 1722, travel: 1723, impact: 1724 } },
  /**
   * The cast as live sends it (rsprox 3276, 3285 and 1158; about 10,900 staff projectiles):
   * - the projectile leaves on cycle 51 and lands on 46 + 10 a tile, the tiles counted to the
   *   target's nearest tile, at least 1 (as the spellbook's spells and the trident): 56 to 146 over
   *   1-10 tiles, never less than 56; next to a rat, bat, scorpion or spider, 16 of 16 casts landed
   *   on 56, and on the spider 56 / 66 / 76 / 86 at 1-4 tiles. Heights 92 -> 60 on the wire (23 and
   *   15 here: PacketSender sends them x4), angle 16, progress 64;
   * - the cast graphic at height 92 and synth 178 to the caster (138 of 138 casts);
   * - the impact graphic at height 60 and area sound 1460 (range 10, at the target's tile), sent
   *   with the cast and delayed to the landing (95 of 95 hits); a splash sends the engine's splash
   *   (failedspell_impact 85 at height 124, area sound 227) the same way (43 of 43);
   * - the splat shows on the first tick after the projectile lands, ceil(landing / 30) ticks after
   *   the cast (17 of 19 casts with no other attack within 5 ticks: 56 -> 2, 66 / 76 / 86 -> 3,
   *   106 -> 4). That is the engine's magic hit delay (the Wiki's 1 + floor((1 + distance) / 3))
   *   and the tick a hit on an NPC waits for the NPC's turn (CombatFactory.hitProcessingDelay), at
   *   every distance from 1 to 10.
   */
  PROJECTILE: { DELAY: 51, BASE: 46, PER_TILE: 10, START_HEIGHT: 23, END_HEIGHT: 15 },
  CAST_HEIGHT: 92,
  CAST_SOUND: 178,
  IMPACT: { HEIGHT: 60, SOUND: 1460 },
};

let StaffCombatMethod = null;
const spells = new WeakMap();

function weaponId(player) {
  return player.getEquipment().getItems()[Shared.core().Equipment.WEAPON_SLOT]?.getId?.() ?? -1;
}

/** The client cycle its projectile lands on: 46 + 10 a tile to the target's nearest tile, at least one. */
function landingCycle(from, to) {
  const tiles = Math.max(1, Shared.core().CombatPosition.edgeDistance(from, to));
  return STAFF.PROJECTILE.BASE + tiles * STAFF.PROJECTILE.PER_TILE;
}

/** Ticks its hit is queued for: the usual magic delay; the splat shows a tick after it, as the projectile lands (see STAFF). */
function hitDelay(from, to) {
  return Shared.core().MagicCombatMethod.hitDelay(from, to, null);
}

function graphicsOf(player) {
  return STAFF.GRAPHIC[CORRUPTED_STAFFS.has(weaponId(player)) ? "corrupted" : "regular"];
}

/**
 * The impact (or the splash) on the target, sent with the cast and delayed to the landing, as live
 * does. Returns whether its graphic took the target's slot this tick (one already there keeps it).
 */
function sendImpact(player, target, accurate, landing) {
  const { Graphic, Sounds, Sound, MagicCombatMethod } = Shared.core();
  const splash = MagicCombatMethod.SPLASH_GRAPHIC;
  const graphic = accurate
    ? Graphic.delayed(graphicsOf(player).impact, landing, STAFF.IMPACT.HEIGHT)
    : Graphic.delayed(splash.getId(), landing, splash.getHeight());
  target.performGraphic(graphic);
  const at = target.getLocation();
  Sounds.playAreaSound({
    soundId: accurate ? STAFF.IMPACT.SOUND : Sound.SPELL_FAIL_SPLASH.getId(), source: target,
    x: at.getX(), y: at.getY(), level: at.getZ(), delay: landing, radius: MagicCombatMethod.IMPACT_SOUND_RADIUS,
  });
  return target.getGraphic?.() === graphic;
}

/** The staff's spell for a caster; its max hit and graphics follow the staff they hold. */
function spellFor(player) {
  let spell = spells.get(player);
  if (spell) return spell;
  const { CombatNormalSpell, Animation, Graphic, Projectile } = Shared.core();
  spell = new CombatNormalSpell({
    spellId: () => weaponId(player),
    maximumHit: () => STAFF_MAX_HITS.get(weaponId(player)) ?? 0,
    castAnimation: () => new Animation(STAFF.ANIMATION),
    startGraphic: () => Graphic.atHeight(graphicsOf(player).cast, STAFF.CAST_HEIGHT),
    castProjectile: (cast, castOn) => Projectile.createProjectile(cast, castOn, graphicsOf(player).travel, STAFF.PROJECTILE.DELAY,
      landingCycle(cast, castOn), STAFF.PROJECTILE.START_HEIGHT, STAFF.PROJECTILE.END_HEIGHT),
    // Sent with the cast (sendImpact); the landing shows nothing more.
    endGraphic: () => Graphic.atHeight(graphicsOf(player).impact, STAFF.IMPACT.HEIGHT),
    castSound: () => STAFF.CAST_SOUND,
    baseExperience: () => 0,
    levelRequired: () => 1,
  });
  spells.set(player, spell);
  return spell;
}

function staffMethod() {
  if (StaffCombatMethod) return StaffCombatMethod;
  const { MagicCombatMethod, PendingHit } = Shared.core();
  StaffCombatMethod = new (class extends MagicCombatMethod {
    canAttack(character) {
      const player = character.getAsPlayer();
      if (!STAFF_MAX_HITS.has(weaponId(player))) return false;
      // Its built-in spell is the only one it casts.
      player.getCombat().setCastSpell(spellFor(player));
      return true;
    }

    canPursue(character) {
      return STAFF_MAX_HITS.has(weaponId(character.getAsPlayer()));
    }

    hits(character, target) {
      const player = character.getAsPlayer();
      const spell = spellFor(player);
      const hit = new PendingHit(character, target, this, { delay: hitDelay(character, target), ordinary: true }).setSpell(spell);
      spell.onHitCalc(hit);
      // The landing (MagicCombatMethod.handleAfterHitEffects) skips what was sent with the cast.
      const queued = hit.getQueuedImpact();
      queued.graphic = sendImpact(player, target, hit.isAccurate(), landingCycle(character, target));
      queued.sound = true;
      return [hit];
    }

    attackSpeed() {
      return STAFF.SPEED;
    }

    attackDistance() {
      return STAFF.RANGE;
    }

    /** Keeps casting, as a powered staff does. */
    finished(character) {
      const combat = character.getCombat();
      combat.setPreviousCast(spellFor(character.getAsPlayer()));
      combat.setCastSpell(null);
    }
  })();
  return StaffCombatMethod;
}

// ------------------------------------------------------------------ hooks

function resolveStaff(attacker) {
  if (!attacker?.isPlayer?.()) return null;
  return STAFF_MAX_HITS.has(weaponId(attacker.getAsPlayer())) ? staffMethod() : null;
}

function wieldsBow(player) {
  return BOWS.includes(weaponId(player));
}

/** The bows need no arrows and use none. */
const bowAmmo = {
  checkAmmo(player) {
    return wieldsBow(player) ? true : null;
  },
  decrementAmmo(player) {
    return wieldsBow(player);
  },
};

module.exports = function registerGauntletWeapons(api) {
  Shared.bind(api);
  api.registerWeaponProfile({ itemIds: HALBERDS, attackSpeed: 4, attackDistance: 2 });
  api.registerWeaponProfile({ itemIds: BOWS, attackSpeed: 5, attackDistance: 10, fireSound: api.core.Sound.SHOOT_CRYSTAL_BOW });
  api.registerRangedAmmoHandler(bowAmmo);
  api.registerCombatMethodResolver({ resolve: resolveStaff });
};

module.exports.STAFF_MAX_HITS = STAFF_MAX_HITS;
module.exports.staffMethod = staffMethod;
module.exports.spellFor = spellFor;
module.exports.STAFF = STAFF;
module.exports.landingCycle = landingCycle;
module.exports.hitDelay = hitDelay;
