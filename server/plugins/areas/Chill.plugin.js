/**
 * Chill, the cold north of Trollheim: https://oldschool.runescape.wiki/w/Chill
 *
 * Every ten ticks in the cold, each skill drains by 1, never below 1, so the cold never kills. The
 * first drain also empties run and special attack energy. It waits while an interface is open.
 * Content may protect against it ("chill:protect" { player, protected }: the Thousand-dragon
 * ward, the Fire of Unseasonal Warmth).
 * The Fire of Unseasonal Warmth keeps it off its builder at the God Wars Dungeon entrance
 * (FireOfEternalLight.plugin answers the protect event).
 *
 * No capture gives a message or a graphic; none is sent.
 */
const DRAIN_TICKS = 10;
const PROTECT_EVENT = "chill:protect";

/** The Wiki map's cold, as boxes [minX, maxX, minY, maxY], plane 0. */
const COLD = [
  [2880, 2943, 3712, 3775],
  [2840, 2879, 3712, 3775],
  [2817, 2879, 3776, 3839],
  [2817, 2839, 3744, 3775],
];

let core;
let pluginApi;

/** Players standing in a map square that holds some of the cold. */
const nearCold = new Set();
/** Each chilled player's { left: ticks to the next drain, started: whether one has landed }. */
const timers = new Map();

function squaresOf([minX, maxX, minY, maxY]) {
  const squares = [];
  for (let x = minX >> 6; x <= maxX >> 6; x++) for (let y = minY >> 6; y <= maxY >> 6; y++) squares.push(`${x},${y}`);
  return squares;
}

const SQUARES = new Set(COLD.flatMap(squaresOf));

function inCold(location) {
  const x = location.getX();
  const y = location.getY();
  return location.getZ() === 0 && COLD.some(([minX, maxX, minY, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY);
}

function drain(player, first) {
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) {
    if (skills.getCurrentLevel(skill) > 1) skills.decreaseCurrentLevel(skill, 1, 1);
  }
  if (!first) return;
  player.setRunEnergy(0);
  player.setSpecialPercentage(0);
  core.CombatSpecial.updateBar(player);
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

function chillTick() {
  for (const player of nearCold) if (player.isRegistered()) chill(player);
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
}

function logout({ player }) {
  nearCold.delete(player);
  timers.delete(player);
}

module.exports = {
  name: "Chill",
  description: "The cold north of Trollheim: every ten ticks each skill drains by 1, and the first drain empties run and special attack energy.",
  members: true,
  PROTECT_EVENT,
  _test: { inCold, chill, chillTick, timers, nearCold },
  register(api) {
    core = api.core;
    pluginApi = api;
    api.onServerStartup(startTicking);
    api.onPlayerLogin(follow);
    api.onPlayerMapSquareChange(follow);
    api.onPlayerLogout(logout);
  },
};
