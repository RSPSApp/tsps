/**
 * Chill, the cold north of Trollheim: https://oldschool.runescape.wiki/w/Chill
 *
 * Every ten ticks in the cold, each skill drains by 1, never below 1, and the special attack energy
 * empties (rsprox capture of a Desert Treasure I run, rev 243: varp 300 back to 0 on the cold tick
 * after each 50-tick restore, ticks 8306-8760). The tick after each drain a hit of 1 lands on the
 * player (capture ticks 8337-8431 on the path to Kamil, 8561-8781 on the Ice Path: Hit 1 on the
 * x1 ticks, the stats on the x0 ticks); the Wiki (Ice Path) has the Hitpoints drain stop at 1, so
 * the cold never kills. The first drain also empties run energy. It waits while an interface is
 * open. Content may protect against it ("chill:protect" { player, protected }: the Thousand-dragon
 * ward, the Fire of Unseasonal Warmth), and may change the hit ("chill:drain" { player, damage,
 * delay }: the Ice Path's slip takes 2 three ticks on).
 * The Fire of Unseasonal Warmth keeps it off its builder at the God Wars Dungeon entrance
 * (FireOfEternalLight.plugin answers the protect event).
 *
 * The cold covers the Ice Path's upper planes too (capture: the drain ran on planes 1 and 2 of the
 * path, 2820-2870 x 3785-3830); elsewhere it is ground level.
 *
 * Snow: the snow_flakes overlay (interface 167 in the atmosphere slot) is up over the whole of
 * Trollheim's north, from the map squares south of the troll child to the God Wars Dungeon
 * entrance (capture: opened at 2836,3714 on tick 7899, resent at 2839,3739, 2881,3737, 2878,3757,
 * 2848,3777 and 2836,3739; closed at 8902 on a teleport away). It is sent on entering those map
 * squares and taken down on leaving them; a fade that took its slot asks for it back with
 * "chill:overlay-closed" { player }.
 *
 * No capture gives a message or a graphic for the drain itself; none is sent.
 */
const AtmosphereOverlay = require("../world/AtmosphereOverlay");

const DRAIN_TICKS = 10;
const PROTECT_EVENT = "chill:protect";
const DRAIN_EVENT = "chill:drain";
const OVERLAY_CLOSED_EVENT = "chill:overlay-closed";
/** The atmosphere overlay slot (the same the Desert Treasure I fade uses) and the snow overlay. */
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const SNOW_OVERLAY = 167;

/** The Wiki map's cold, as boxes [minX, maxX, minY, maxY, levels], plane 0 but for the Ice Path. */
const COLD = [
  [2880, 2943, 3712, 3775, [0]],
  [2840, 2879, 3712, 3775, [0]],
  [2817, 2879, 3776, 3839, [0, 1, 2]],
  [2817, 2839, 3744, 3775, [0]],
];
/** Where the snow falls: the three map squares the cold lies in, every plane. */
const SNOW = [
  [2816, 2879, 3712, 3839],
  [2880, 2943, 3712, 3775],
];

let core;
let pluginApi;

/** Players standing in a map square that holds some of the cold. */
const nearCold = new Set();
/** Each chilled player's { left: ticks to the next drain, started: whether one has landed }. */
const timers = new Map();
/** Players shown the snow overlay. */
const snowing = new Set();

function squaresOf([minX, maxX, minY, maxY]) {
  const squares = [];
  for (let x = minX >> 6; x <= maxX >> 6; x++) for (let y = minY >> 6; y <= maxY >> 6; y++) squares.push(`${x},${y}`);
  return squares;
}

const SQUARES = new Set([...COLD, ...SNOW].flatMap(squaresOf));

function inCold(location) {
  const x = location.getX();
  const y = location.getY();
  const z = location.getZ();
  return COLD.some(([minX, maxX, minY, maxY, levels]) => levels.includes(z) && x >= minX && x <= maxX && y >= minY && y <= maxY);
}

function inSnow(location) {
  const x = location.getX();
  const y = location.getY();
  return SNOW.some(([minX, maxX, minY, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY);
}

/** The cold's hit: `damage`, but never below 1 hitpoint (Wiki, Ice Path). */
function coldHit(player, damage) {
  if (player.isRegistered?.() === false || player.getHitpoints?.() <= 1) return;
  const amount = Math.min(damage, player.getHitpoints() - 1);
  if (amount <= 0) return;
  const { HitDamage, HitMask } = core;
  player.getCombat?.()?.getHitQueue?.()?.addPendingDamage?.([new HitDamage(amount, HitMask.RED)]);
}

function drain(player, first) {
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) {
    if (skills.getCurrentLevel(skill) > 1) skills.decreaseCurrentLevel(skill, 1, 1);
  }
  // Every drain empties the special attack energy; its restore timer keeps running, so it comes
  // back once the player is out of the cold (capture ticks 8805-8955: 100, 200, 300, 400).
  player.setSpecialPercentage(0);
  core.CombatSpecial.updateBar(player);
  core.CombatSpecial.ensureRestoreTask?.(player);
  if (first) player.setRunEnergy(0);
  const hit = { player, damage: 1, delay: 1 };
  pluginApi.emitCustomEvent(DRAIN_EVENT, hit);
  if (hit.damage <= 0) return;
  class ColdHit extends core.Task {
    constructor() { super(Math.max(1, hit.delay), player, false); }
    execute() { this.stop(); coldHit(player, hit.damage); }
  }
  core.TaskManager.submit(new ColdHit());
}

/** One player's tick. */
function chill(player) {
  if (!inCold(player.getLocation())) {
    timers.delete(player);
    return;
  }
  const state = timers.get(player) ?? { left: DRAIN_TICKS, started: false };
  timers.set(player, state);
  if (player.busy() || player.hasBlockingInterface() || --state.left > 0) return;
  state.left = DRAIN_TICKS;
  const request = { player, protected: false };
  pluginApi.emitCustomEvent(PROTECT_EVENT, request);
  if (request.protected) return;
  drain(player, !state.started);
  state.started = true;
}

function showSnow(player) {
  snowing.add(player);
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, SNOW_OVERLAY, 1);
}

function hideSnow(player) {
  if (snowing.delete(player)) AtmosphereOverlay.hold(player, null, [SNOW_OVERLAY]); // what lies over the snow is not ours to close
}

/** One player's tick of snow: the overlay up while they stand in it, down once they leave. */
function snow(player) {
  const falling = inSnow(player.getLocation());
  if (falling && !snowing.has(player)) showSnow(player);
  else if (!falling) hideSnow(player);
}

function chillTick() {
  for (const player of nearCold) {
    if (!player.isRegistered()) continue;
    chill(player);
    snow(player);
  }
}

function startTicking() {
  class ChillTask extends core.Task { execute() { chillTick(); } }
  core.TaskManager.submit(new ChillTask(1));
}

function follow({ player }) {
  const location = player.getLocation();
  if (SQUARES.has(`${location.getX() >> 6},${location.getY() >> 6}`)) {
    nearCold.add(player);
    return;
  }
  nearCold.delete(player);
  timers.delete(player);
  hideSnow(player);
}

/** Something else (a fade) took the overlay's slot: it is sent again on the next tick in the snow. */
function overlayClosed({ player }) {
  snowing.delete(player);
}

function logout({ player }) {
  nearCold.delete(player);
  timers.delete(player);
  snowing.delete(player);
}

module.exports = {
  name: "Chill",
  description: "The cold north of Trollheim: every ten ticks each skill drains by 1 and the special attack energy empties, a hit of 1 follows, and the snow falls over the whole area.",
  members: true,
  PROTECT_EVENT,
  DRAIN_EVENT,
  OVERLAY_CLOSED_EVENT,
  _test: { inCold, inSnow, chill, chillTick, timers, nearCold, snowing, SNOW_OVERLAY },
  register(api) {
    core = api.core;
    pluginApi = api;
    api.onServerStartup(startTicking);
    api.onPlayerLogin(follow);
    api.onPlayerMapSquareChange(follow);
    api.onCustomEvent(OVERLAY_CLOSED_EVENT, overlayClosed);
    api.onPlayerLogout(logout);
  },
};
