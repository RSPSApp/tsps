"use strict";

/**
 * The guarded towns of permanent Deadman (Wiki: Deadman Mode#Town protection). Nobody inside can be
 * attacked, nor from outside, and a skulled player who is in one is attacked on sight by level-1337
 * guards and frozen by Wizguards (Wiki: Guard (Deadman Mode), Wizguard).
 * Polygons: data/safezones.json, the 17 `{{Map}}` safezone polygons copied from the Wiki's Deadman Mode page.
 * Rooftop Agility Courses (plane 3) are no safezone even inside a town (Wiki: "No dungeons or Rooftop Agility Courses
 * are considered safezones, even if accessible from safe city limits").
 */
const ZONES = require("./data/safezones.json");

// Guard (Deadman Mode) ids by town: [melee, ranged], or a single id where the Wiki lists one.
const GUARDS = {
  "Catherby Bank": [6576],
  "East Ardougne": [6579, 11200],
  "Falador": [6581, 11202],
  "Jatizso": [6700, 11207],
  "Kourend Castle": [3361, 11210],
  "Lumbridge": [6583, 11204],
  "Neitiznot": [6700, 11207],
  "Port Phasmatys": [6698, 11205],
  "Prifddinas (Tower of Voices)": [6595, 11211],
  "Rellekka": [6702, 11209],
  "Seers' Village": [6575],
  "Sophanem": [6699, 11206],
  "Tree Gnome Stronghold": [6574, 11199],
  "Tutorial Island": [6583, 11204],
  "Varrock": [6582, 11203],
  "Void Knight's Outpost and Pest Control Island": [6701, 11208],
  "Yanille": [6580, 11201],
};
const WIZGUARD = 14792;
// Every level-1337 monster in the cache is one of these guards.
const GUARD_LEVEL = 1337;
/**
 * 1 on a Deadman world (recorded at every login there: permanent rsprox 241/911399 to 911427 and 223/1403,
 * Annihilation 236/3915), on no other. No client script reads it: it is what shows the towns' patrolling guards, which
 * are in the spawns of every world and have no form while it is 0.
 */
const GUARDED_MODE_VARBIT = "deadman_guarded_mode";
const GUARD_REFUSAL = "You probably don't want to do that."; // rsprox 241/911400 tick 93; Wiki: Guard (Deadman Mode), trivia
const GUARD_SPEAK = (name) => `We don't want your sort here, ${name}!`;
const WIZGUARD_SPEAK = "You shall not pass!";
const WIZGUARD_FREEZE_MESSAGE = "A wizguard freezes you.";
const FREEZE_TICKS = 5; // Wiki: Wizguard, 3 seconds
const WIZGUARD_INTERVAL_TICKS = 10; // Wiki: Wizguard reappears after 6 seconds
const WIZGUARD_STAY_TICKS = 2;
const GUARD_ATTACK_TICKS = 2; // Wiki: attack speed 1.2 seconds
const START_PERCENT = 0.2; // Wiki: the first hit is 20% of the player's hitpoints level
const DAMAGE_RAMP = 2; // Wiki: +2 damage on each following hit
const SEERS_BANK_PLANE = 0; // Wiki: "Seers' Village bank (Floor 0)"
const ROOFTOP_PLANE = 3;
/** The towns whose polygon holds a Rooftop Agility Course's plane-3 tiles (Varrock, Falador, Ardougne and Rellekka's). */
const ROOFTOP_TOWNS = new Set(["Varrock", "Falador", "East Ardougne", "Rellekka"]);

let api;
let core;
let zones;
let guardedModeVarbit;
const states = new Map();

/** The iteration's own polygons when data/iterations.json names a file (Annihilation), else the permanent ones. */
function prepare(file) {
  const rows = file ? require(`./data/${file}`).zones : ZONES;
  return rows.map((zone) => {
    const points = zone.points ?? zone.polygon;
    const xs = points.map((point) => point[0]);
    const ys = points.map((point) => point[1]);
    return {
      name: zone.name,
      bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) },
      polygon: new core.PolygonalBoundary(points),
      holes: (zone.holes ?? []).map((hole) => new core.PolygonalBoundary(hole)),
    };
  });
}

/** The guarded town this tile is in, or null. */
function zoneAt(location) {
  const x = location.getX();
  const y = location.getY();
  for (const zone of zones) {
    const { minX, maxX, minY, maxY } = zone.bounds;
    if (x < minX || x > maxX || y < minY || y > maxY) continue;
    if (zone.name === "Seers' Village" && location.getZ() !== SEERS_BANK_PLANE) continue;
    if (location.getZ() === ROOFTOP_PLANE && ROOFTOP_TOWNS.has(zone.name)) continue;
    if (zone.polygon.inside(location) && !zone.holes.some((hole) => hole.inside(location))) return zone;
  }
  return null;
}

function release(player) {
  const state = states.get(player);
  if (!state) return;
  states.delete(player);
  for (const npc of [state.guard, state.wizguard]) if (npc) api.removeNpc(npc);
}

function spawnNear(id, player) {
  const location = player.getLocation();
  return api.spawnNpc({ id, x: location.getX(), y: location.getY(), z: location.getZ(), wanderRadius: 0 });
}

function guardHit(player, state) {
  const maxHitpoints = player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  const damage = Math.floor(maxHitpoints * START_PERCENT) + DAMAGE_RAMP * state.hits++;
  // Straight to the hit queue: protection prayers have no effect on guard damage (Wiki: Guard (Deadman Mode)).
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, damage > 0 ? core.HitMask.RED : core.HitMask.BLUE)]);
}

function guardsAct(player, zone, state) {
  const cycle = core.World.getProcessCycle();
  if (!state.guard?.isRegistered?.()) {
    const ids = GUARDS[zone.name] ?? GUARDS.Varrock; // Annihilation's extra zones (ours)
    state.guard = spawnNear(ids[core.Misc.getRandom(ids.length - 1)], player);
    state.guard?.forceChat(GUARD_SPEAK(player.getUsername()));
    state.nextHit = cycle + GUARD_ATTACK_TICKS;
  }
  if (cycle >= state.nextHit) {
    state.nextHit = cycle + GUARD_ATTACK_TICKS;
    guardHit(player, state);
  }
  if (state.wizguard && cycle >= state.wizguardGone) {
    api.removeNpc(state.wizguard);
    state.wizguard = null;
  }
  if (cycle >= state.nextWizguard) {
    state.nextWizguard = cycle + WIZGUARD_INTERVAL_TICKS;
    state.wizguardGone = cycle + WIZGUARD_STAY_TICKS;
    state.wizguard = spawnNear(WIZGUARD, player);
    state.wizguard?.forceChat(WIZGUARD_SPEAK);
    core.CombatFactory.freezeTicks(player, FREEZE_TICKS, WIZGUARD_FREEZE_MESSAGE, state.wizguard);
  }
}

function process({ player }) {
  if (!player.isSkulled() || player.getHitpoints() <= 0 || player.getProfile?.() !== "deadman") return release(player);
  const zone = zoneAt(player.getLocation());
  if (!zone) return release(player);
  const state = states.get(player) ?? { hits: 0, nextHit: 0, nextWizguard: 0, guard: null, wizguard: null };
  states.set(player, state);
  guardsAct(player, zone, state);
}

function login({ player }) {
  if (player.getProfile?.() === "deadman") player.getPacketSender().sendVarbit(guardedModeVarbit, 1);
}

/** Wiki: Guard (Deadman Mode): "The guards can only be attacked inside the guarded area while skulled." */
function guardAttack(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return;
  if (target.getCurrentDefinition(attacker)?.getCombatLevel?.() !== GUARD_LEVEL) return;
  if (attacker.isSkulled() && zoneAt(attacker.getLocation())) return;
  event.allow = false;
  event.message = GUARD_REFUSAL;
}

function logout({ player }) {
  release(player);
}

module.exports = function attach(pluginApi) {
  if (pluginApi.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
  api = pluginApi;
  core = api.core;
  zones = prepare(require("./Common.DeadmanMode").iteration(api).zones);
  guardedModeVarbit = core.CacheDefinitions.getVarbitId(GUARDED_MODE_VARBIT);
  api.onPlayerLogin(login);
  api.onCanAttack(guardAttack);
  // ponytail: a global per-player hook that exits on the first isSkulled(); an Area per town would be
  // shadowed by the towns' own areas, since an actor holds one. Revisit if ::pluginperf shows it.
  api.onPlayerProcess(process);
  api.onPlayerLogout(logout);
};

module.exports.zoneAt = (location) => zoneAt(location);
module.exports._test = { states, zoneAt };
