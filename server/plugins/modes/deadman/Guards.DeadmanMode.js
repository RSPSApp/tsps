"use strict";

/**
 * Town protection of permanent Deadman (Wiki: Deadman Mode#Town protection, Guard (Deadman Mode), Wizguard).
 * - "Players inside these guarded areas can not be attacked by other players in it, nor can they be attacked from
 *   outside of it" (and, 31 March 2016 change, players inside cannot attack).
 * - A PK skulled player in a guarded zone gets a level 1337 guard spawned on top of them ("We don't want your sort
 *   here, <name>!"), melee or ranged, attacking every 2 ticks for 20% of the player's Hitpoints level, plus 2 more with
 *   each attack, ignoring protection prayers; it stops when they leave. A wizguard ("You shall not pass!") freezes them
 *   for 5 ticks ("A wizguard freezes you.") and comes again 10 ticks later while they stay.
 * Ours: one guard and one wizguard at a time, the wizguard deals no damage (the Wiki gives no amount), the damage is
 * rounded down, guards do not patrol.
 */
const Common = require("./Common.DeadmanMode");
const Zones = require("./Zones.DeadmanMode");

/** Guard npc ids by zone: [melee, ranged] (Wiki: Guard (Deadman Mode) infobox). Tutorial Island has none. */
const GUARDS = {
  "Kourend Castle": [3361, 11210], "Tree Gnome Stronghold": [6574, 11199], "Seers' Village bank": [6575, 6575],
  "Catherby bank": [6576, 6576], "East Ardougne": [6579, 11200], "Yanille": [6580, 11201], "Falador": [6581, 11202],
  "Varrock": [6582, 11203], "Lumbridge": [6583, 11204], "Port Phasmatys": [6698, 11205], "Sophanem": [6699, 11206],
  "Jatizso": [6700, 11207], "Neitiznot": [6700, 11207], "Void Knights' Outpost": [6701, 11208], "Rellekka": [6702, 11209],
  "Tower of Voices": [6595, 11211],
};
const WIZGUARD = 14792;
const GUARD_SPEED = 2;
const RAMP = 2;
const START_PERCENT = 0.2;
const FREEZE_TICKS = 5;
const WIZGUARD_INTERVAL = 10;
const GREETING = (name) => `We don't want your sort here, ${name}!`;
const SHALL_NOT_PASS = "You shall not pass!";
const FREEZE_MESSAGE = "A wizguard freezes you.";

let api;
let core;
/** player -> { guard, attacks, wizguard, wizguardIn } */
const watched = new Map();

function spawn(id, player) {
  const at = player.getLocation();
  return api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0 });
}

function release(state) {
  for (const npc of [state.guard, state.wizguard]) if (npc) api.removeNpc(npc);
}

function strike(player, state) {
  const base = Math.floor(player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS) * START_PERCENT);
  const damage = base + RAMP * state.attacks;
  state.attacks++;
  // Straight into the hit queue: protection prayers do not reduce it.
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);
}

/** `onCanAttack`: no player attack into or out of a guarded zone. */
function veto(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isPlayer?.()) return;
  if (!Common.participant(attacker) && !Common.participant(target)) return;
  if (Zones.inGuarded(attacker.getLocation()) || Zones.inGuarded(target.getLocation())) {
    event.allow = false;
    event.message = "You can't attack in or into a guarded area.";
  }
}

function tick() {
  const present = new Set();
  for (const player of core.World.getPlayers()) {
    if (!player || !Common.participant(player) || !player.isSkulled()) continue;
    const zone = Zones.zoneAt(player.getLocation());
    const ids = zone && (GUARDS[zone.name] ?? Common.iteration().fallbackGuards);
    if (!ids) continue;
    present.add(player);
    let state = watched.get(player);
    if (!state) {
      state = { guard: null, attacks: 0, wizguard: null, wizguardIn: 0, age: 0 };
      watched.set(player, state);
      state.guard = spawn(ids[Math.floor(Math.random() * ids.length)], player);
      state.guard?.forceChat(GREETING(player.getUsername()));
    }
    state.age++;
    if (state.wizguard) { api.removeNpc(state.wizguard); state.wizguard = null; }
    if (state.age % GUARD_SPEED === 0) strike(player, state);
    if (--state.wizguardIn <= 0) {
      state.wizguardIn = WIZGUARD_INTERVAL;
      state.wizguard = spawn(WIZGUARD, player);
      state.wizguard?.forceChat(SHALL_NOT_PASS);
      core.CombatFactory.freezeTicks(player, FREEZE_TICKS, FREEZE_MESSAGE, state.wizguard, "ice");
    }
  }
  for (const [player, state] of watched) {
    if (present.has(player)) continue;
    release(state);
    watched.delete(player);
  }
}

module.exports = function attach(pluginApi) {
  if (!Common.enabled(pluginApi)) return;
  api = pluginApi;
  core = api.core;
  // Nobody attacks into or out of a guarded zone.
  api.onCanAttack(veto);
  api.getTaskManager().submit(new (class DeadmanGuardsTask extends core.Task {
    constructor() { super(1); }
    execute() { tick(); }
  })());
};

module.exports._test = { tick, veto, watched, GUARDS };
