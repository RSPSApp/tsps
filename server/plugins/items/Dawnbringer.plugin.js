"use strict";

/**
 * The Dawnbringer (Theatre of Blood, Verzik's first phase; docs/powered-staves.md): a powered staff with no charges.
 * Its built-in spell is the only one it casts. Its special, Pulsate, is combat/specials/Dawnbringer.SpecialAttack.js.
 *
 * Wiki (Dawnbringer): every 4 ticks, 7 tiles (9 on Longrange), max hit floor((floor(Magic / 3) - 2) / 2), "always ...
 * at least 2, even when reduced to 0 magic".
 *
 * Captured (rsprox.net 553, 554, 1764, 1779, 1833, 1837 and four more, Leagues V; 3285, 3299, 788, Grid Master; 1162,
 * 1163, Leagues VI): the cast is human_castwave_staff (1167), dawnbringer_casting (1543, height 92) on the caster and
 * synth sound 178. The projectile dawnbringer_projectile (1544) starts at 51 and ends at 46 + 10 a tile (86 at 4 tiles
 * to 146 at 10), angle 16, progress 64, heights 92 -> 60 (wire). Its impact dawnbringer_impact (1545, height 60) and
 * area sound 1460 (range 10) come with the cast, delayed to the projectile's end. The hit lands ceil(end / 30) ticks
 * after the cast (86 -> 3; 96, 106, 116 -> 4; 126, 136, 146 -> 5). On Leagues V a cast every 4 ticks (307 of the gaps
 * between casts; the longer ones are the player's); the other worlds' 2 and 1 are their own effects. No splash was
 * recorded on Verzik in about 880 casts, so her room makes every cast on her in phase 1 hit
 * (Verzik.TheatreOfBlood.js); a miss elsewhere splashes as the tridents' does.
 */
const { definePoweredStaff, distance, ticksFor, hitDelayFor, NOWHERE } = require("./PoweredStaff");

const ATTACK_SPEED = 4;
const ATTACK_RANGE = 7;
const MINIMUM_MAX_HIT = 2;
const LOOK = {
  animation: 1167, // human_castwave_staff
  casting: 1543, // dawnbringer_casting
  projectile: 1544, // dawnbringer_projectile
  impact: 1545, // dawnbringer_impact
  castHeight: 92,
  impactHeight: 60,
  castSound: 178,
  impactSound: 1460,
};
const SPLASH = { graphic: 85, height: 124, sound: 227 }; // failedspell_impact
/** Wire heights; Projectile takes a quarter of them. */
const PROJECTILE = { START: 51, BASE: 46, PER_TILE: 10, START_HEIGHT: 92, END_HEIGHT: 60, ANGLE: 16, PROGRESS: 64 };

let core = null;
let staff = null;

function initialize(pluginApi) {
  core = pluginApi.core;
  const id = core.ItemIdentifiers.DAWNBRINGER;
  staff = definePoweredStaff(pluginApi, {
    name: "Dawnbringer",
    called: "the Dawnbringer",
    pvpPlaces: NOWHERE, // Wiki: it only lasts in Verzik's room
    chargeless: true,
    pairs: [[id, id]],
    maxHit,
    attackSpeed: ATTACK_SPEED,
    range: ATTACK_RANGE,
    spell: look,
    hitDelay: (attacker, target) => hitDelayFor(core, target, ticksFor(projectileEnd(attacker, target))),
    impact,
    specialId: "dawnbringer",
  });
  return staff;
}

function maxHit(player) {
  const magic = player.getSkillManager().getCurrentLevel(core.Skill.MAGIC);
  return Math.max(MINIMUM_MAX_HIT, Math.floor((Math.floor(magic / 3) - 2) / 2));
}

/** The flight's end cycle; the special's flies the same. `engine` is the plugin API's core. */
function flightEnd(engine, from, to) {
  return PROJECTILE.BASE + Math.max(1, distance(from, to, engine.CombatPosition)) * PROJECTILE.PER_TILE;
}

/** The staff's projectile with `id` (the special's is its own). */
function flight(engine, from, to, id) {
  return engine.Projectile.createProjectile(from, to, id, PROJECTILE.START, flightEnd(engine, from, to),
    PROJECTILE.START_HEIGHT / 4, PROJECTILE.END_HEIGHT / 4).withAngle(PROJECTILE.ANGLE).withProgress(PROJECTILE.PROGRESS);
}

const projectileEnd = (from, to) => flightEnd(core, from, to);
const projectile = (from, to, id) => flight(core, from, to, id);

function look({ Animation, Graphic }) {
  return {
    castAnimation: () => new Animation(LOOK.animation),
    startGraphic: () => new Graphic(LOOK.casting, 0, LOOK.castHeight),
    castSound: () => LOOK.castSound,
    castProjectile: (cast, castOn) => projectile(cast, castOn, LOOK.projectile),
  };
}

/** Sent with the cast, delayed to the projectile's end. */
function impact(attacker, target, accurate) {
  const end = projectileEnd(attacker, target);
  return accurate
    ? { graphic: new core.Graphic(LOOK.impact, end, LOOK.impactHeight), areaSound: { id: LOOK.impactSound, delay: end } }
    : { graphic: new core.Graphic(SPLASH.graphic, end, SPLASH.height), areaSound: { id: SPLASH.sound, delay: end } };
}

/** The staff's reach (Longrange adds 2); Pulsate reaches as far. */
function attackDistance(character) {
  return staff ? staff.method().attackDistance(character) : ATTACK_RANGE;
}

function resolveStaff(attacker) {
  return staff.resolver.resolve(attacker);
}

function answerSpell(request) {
  staff.answerSpell(request);
}

module.exports = {
  name: "Dawnbringer",
  description: "The Dawnbringer's built-in spell: a powered staff with no charges, for Verzik Vitur's first phase.",
  members: true,
  LOOK,
  PROJECTILE,
  flightEnd,
  flight,
  attackDistance,
  _test: { maxHit, projectileEnd, impact, get staff() { return staff; } },
  register(pluginApi) {
    initialize(pluginApi);
    pluginApi.registerCombatMethodResolver({ resolve: resolveStaff });
    pluginApi.onCustomEvent("powered-staff:spell", answerSpell);
  },
};
