/**
 * Swamp decay: https://oldschool.runescape.wiki/w/Swamp_decay
 *
 * Stepping into Mort Myre Swamp starts a two-minute timer. It runs on wherever the player goes,
 * except out through the north gate to Canifis, which stops it. When it runs out, a player still in
 * one of the swamp's map squares is struck for 1-3 and the timer starts again; anywhere else the
 * effect is over. Coming into the map zone by the southern bridge, from the swamp too, starts it, or starts it again: the
 * strike is 201 ticks on (rsprox 1635 t26-227, 1638 t2108-2309, t4388-4589, rsprox.com f2d78b67 t11236-11437, e4757109
 * t1832-2033). The north gate does so too, for a player who left by teleport, 200 ticks on (rsprox.com bf485a95 t1923,
 * 246a7568 t4476, rsprox 1638 t1014-1214). A blessed silver sickle or the Rod of Ivandis, carried or worn, stops the timer from
 * starting (Wiki), but the sickle not by the southern bridge, and a timer runs on with it: each strike is then a line and the
 * shield instead (rsprox.com d3035462 t200, t400, e4757109 t2033, f2d78b67 t11437). No public recording found shows the Rod's.
 * Content may protect against a strike ("swamp-decay:protect" { player, protected }: Filliman's camp, the Thousand-dragon ward).
 *
 * A strike due while the player is busy, a chat or a window up or a jump under way, comes the tick that ends (rsprox.com
 * bf485a95 t1773-1801, e4757109 t972-1041, t1616-1650, 7be30aa0 t7432-7510, f2d78b67 t10579-10637, t11188-11207, rsprox 1638
 * t2909-2913), and the next 200 ticks count from there.
 *
 * Captures (rsprox 1635, 1638): strikes come 200 ticks apart; the message, the gas cloud and the
 * flinch share a tick (spotanim 267 and sequence 8017, both delayed 30 client cycles), and the
 * damage and one of the four human hit sounds come a tick later. Filliman's camp turns a strike
 * away (NatureSpirit.Quest answers the protect event).
 *
 * The Fire of Dehumidification answers "swamp-decay:warded" { player, protected }. While it does,
 * no timer starts, and a running one is dropped without "The swamp decay effect is now over."
 * Not modelled: the Wiki's "only an entrance starts the timer" (any step into the swamp does here).
 */
const TIMER_TICKS = 200;
const CLOUD_GRAPHIC = 267;
/** The druid's shield, as at Filliman's camp. */
const SHIELD_GRAPHIC = 255;
const FLINCH_ANIMATION = 8017;
const EFFECT_DELAY = 30;
/** The human hit sounds 518-521; rsprox 1635 and 1638 play each of them on a strike. */
const SOUNDS = [518, 519, 520, 521];
const SOUND_DELAY = 20;
const MIN_DAMAGE = 1;
const MAX_DAMAGE = 3;
const PROTECT_EVENT = "swamp-decay:protect";
const STRIKE_MESSAGE = "The swamp decays you!";
const SICKLE_MESSAGE = "The blessed sickle prevents the swamp from decaying you.";
const OVER_MESSAGE = "The swamp decay effect is now over.";

/** The swamp itself (Wiki map: x 3392-3518, y from 3329), south of the Canifis gate (plane 0). */
const SWAMP = { minX: 3392, maxX: 3518, minY: 3329, maxY: 3457 };
/** The decay area is whole map squares: 53-54 x 52-53 (Wiki; rsprox 101, 1000230 and 1636 run timers east of x 3455). */
const SQUARES = new Set(["53,52", "53,53", "54,52", "54,53"]);
/**
 * Filliman's grotto, under his camp: a running timer comes round there too (rsprox.com 246a7568 t4962, e4757109 t1650), on
 * plane 0, as it is during the quest. On the finished grotto's plane 1 a strike due is the end of the effect, not the aura
 * (rsprox 1638 t3313-3513, the quest complete).
 */
const GROTTO_SQUARE = "53,152";
const GATE_X = [3443, 3444];
/** The southern bridge's map zone, one of the Wiki's entrances. */
const BRIDGE_ZONE = { x: 3424 >> 3, y: 3328 >> 3 };

let core;
let pluginApi;
/** Silver sickle (b). */
let SICKLE = -1;
/** The Rod of Ivandis at any charge. */
let RODS = [];

/** Players standing in one of the decay area's map squares. */
const nearSwamp = new Set();
/** Each decaying player's ticks left, and where they stood a tick ago. */
const timers = new Map();
/** Players standing in the bridge's zone. */
const byBridge = new WeakSet();

function inSwamp(location) {
  const x = location.getX();
  const y = location.getY();
  return location.getZ() === 0 && x >= SWAMP.minX && x <= SWAMP.maxX && y >= SWAMP.minY && y <= SWAMP.maxY;
}

function inDecayArea(location) {
  const square = `${location.getX() >> 6},${location.getY() >> 6}`;
  return location.getZ() === 0 && (SQUARES.has(square) || square === GROTTO_SQUARE);
}

/** A step north through the gate: onto the Canifis side, from beside it. */
function leftByGate(before, after) {
  return before !== undefined && before.y <= SWAMP.maxY && after.getY() > SWAMP.maxY
    && after.getY() - before.y <= 2 && GATE_X.includes(after.getX());
}

/** A step south through the gate, into the swamp. */
function enteredByGate(before, after) {
  return before !== undefined && before.y > SWAMP.maxY && inSwamp(after)
    && before.y - after.getY() <= 2 && GATE_X.includes(after.getX());
}

/** Whether the player has come into the bridge's zone since the last tick. */
function enteredByBridge(player, location) {
  const there = location.getZ() === 0 && location.getX() >> 3 === BRIDGE_ZONE.x && location.getY() >> 3 === BRIDGE_ZONE.y;
  const entered = there && !byBridge.has(player);
  if (there) byBridge.add(player);
  else byBridge.delete(player);
  return entered;
}

const has = (player, id) => player.getInventory().contains(id) || player.getEquipment().contains(id);

function warded(player) {
  if (RODS.some((id) => has(player, id))) return true;
  const request = { player, protected: false };
  pluginApi.emitCustomEvent("swamp-decay:warded", request);
  return request.protected === true;
}

function strike(player) {
  const request = { player, protected: false };
  pluginApi.emitCustomEvent(PROTECT_EVENT, request);
  if (request.protected) return;
  if (has(player, SICKLE)) {
    player.sendMessage(SICKLE_MESSAGE);
    player.performGraphic(core.Graphic.delayed(SHIELD_GRAPHIC, EFFECT_DELAY));
    return;
  }
  player.sendMessage(STRIKE_MESSAGE);
  player.performGraphic(core.Graphic.delayed(CLOUD_GRAPHIC, EFFECT_DELAY));
  player.performAnimation(new core.Animation(FLINCH_ANIMATION, EFFECT_DELAY));
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      this.stop();
      wound(player);
    }
  })(1));
}

/** The strike's damage and cry, the tick after its message. */
function wound(player, random = Math.random) {
  if (!player.isRegistered() || player.getHitpoints() <= 0) return;
  player.getPacketSender().sendSoundEffect(SOUNDS[Math.floor(random() * SOUNDS.length)], 1, SOUND_DELAY, 0);
  const damage = MIN_DAMAGE + Math.floor(random() * (MAX_DAMAGE - MIN_DAMAGE + 1));
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);
}

/** Whether a strike has to wait. */
function occupied(player) {
  return player.getHitpoints() > 0 && (player.busy() || player.isLocked() || player.hasBlockingInterface());
}

/** One player's tick. A ward stops the timer from counting, including one already running. */
function decay(player) {
  const location = player.getLocation();
  const entered = enteredByBridge(player, location);
  if (warded(player)) {
    timers.delete(player);
    return;
  }
  if (entered) {
    timers.set(player, { left: TIMER_TICKS + 1, y: location.getY() });
    return;
  }
  const state = timers.get(player);
  if (!state) {
    if (inSwamp(location) && !has(player, SICKLE)) timers.set(player, { left: TIMER_TICKS, y: location.getY() });
    return;
  }
  if (leftByGate(state, location)) {
    timers.delete(player);
    return;
  }
  // Coming in by the gate starts a running timer again too (rsprox.com bf485a95 t1923, 246a7568 t4476).
  if (enteredByGate(state, location) && !has(player, SICKLE)) {
    timers.set(player, { left: TIMER_TICKS, y: location.getY() });
    return;
  }
  state.y = location.getY();
  if (--state.left > 0 || occupied(player)) return;
  if (!inDecayArea(location)) {
    timers.delete(player);
    player.sendMessage(OVER_MESSAGE);
    return;
  }
  if (player.getHitpoints() <= 0) {
    timers.delete(player);
    return;
  }
  // In place: deleted and set again, the player would come up a second time in decayTick's pass over the timers.
  state.left = TIMER_TICKS;
  strike(player);
}

function decayTick() {
  for (const player of nearSwamp) if (player.isRegistered()) decay(player);
  // A timer runs on for a player who has left the area (teleports included).
  for (const player of timers.keys()) {
    if (!player.isRegistered()) timers.delete(player);
    else if (!nearSwamp.has(player)) decay(player);
  }
}

function startTicking() {
  class SwampDecayTask extends core.Task { execute() { decayTick(); } }
  core.TaskManager.submit(new SwampDecayTask(1));
}

function follow({ player }) {
  const location = player.getLocation();
  if (SQUARES.has(`${location.getX() >> 6},${location.getY() >> 6}`)) nearSwamp.add(player);
  else {
    nearSwamp.delete(player);
    byBridge.delete(player);
  }
}

/** Wiki "Area effects": logging out drops the timer. */
function logout({ player }) {
  nearSwamp.delete(player);
  timers.delete(player);
}

function defineWards() {
  const { ItemIdentifiers: Items } = core;
  SICKLE = Items.SILVER_SICKLE_B_;
  RODS = Array.from({ length: 10 }, (_, n) => Items[`ROD_OF_IVANDIS_${n + 1}_`]);
}

module.exports = {
  name: "SwampDecay",
  description: "Mort Myre's swamp decay: every two minutes in the swamp, 1-3 damage unless a blessed sickle or the Rod of Ivandis wards it off.",
  members: true,
  PROTECT_EVENT,
  _test: { inSwamp, inDecayArea, decay, decayTick, timers, nearSwamp, defineWards },
  register(api) {
    core = api.core;
    pluginApi = api;
    api.onServerStartup(defineWards);
    api.onServerStartup(startTicking);
    api.onPlayerLogin(follow);
    api.onPlayerMapSquareChange(follow);
    api.onPlayerLogout(logout);
  },
};
