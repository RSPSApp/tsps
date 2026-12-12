/**
 * Bleed (Wiki: Bleed): one status effect on players for every true bleed source, each with its own damage.
 * Sources start it with "combat:bleed" `{ target, damage, onDamage? }` (Vardorvis's axes, The Final Dawn's
 * Emissary Enforcer); cures end it with "combat:clear-bleed" `{ target }`, which sets `cleared` when a bleed
 * was stopped (the ornate rejuvenation pool, the Elidinis Statuette, the haemostatic dressing, the Flask of
 * fervour). Zebak's look-alike is not a true bleed (Wiki: Haemostatic dressing) and stays in its own room code;
 * Morrigan's javelin keeps its own PvP bleed task and listens to the cure itself.
 *
 * As the rsprox recordings show it (3128 rev 232, 3285 rev 234, 1156 rev 237, 4190 rev 238, 4288 rev 239,
 * 1703 rev 226):
 * - The start: "You have started bleeding!" and synth 7081 on the tick it is applied. A new bleed while one
 *   runs starts nothing: no line or sound, and the first one's hits go on (1156 t27413, 3285 t18580).
 * - Hits (hitmark 67) 6, 11 and 16 ticks after the start while standing still. Running adds hits two ticks
 *   after a tick the player ran on (all 32 extra hits up to the 16th tick), though not every run gives one
 *   (1703 t3605); at most one hit a tick. Walking, attacking and teleports add nothing. The plugin stops at
 *   the 16th tick (as 1156 t26512 and t26587 show; 4288 t13746, a sanguidae bleed, has a hit two ticks
 *   later) and lands a hit due during a delay on its tick, where 4288 t13742 and 4190 t7829 hold it until
 *   the delay ends.
 * - It goes on through teleports and ends on death; nothing is said when it ends or is cured.
 */
const START_MESSAGE = "<col=ff3045>You have started bleeding!";
const START_SOUND = 7081; // bleed_start
const HITSPLAT = 67;
const SCHEDULE = Object.freeze([6, 11, 16]);
const LAST_TICK = SCHEDULE[SCHEDULE.length - 1];
// Wiki (Haemostatic dressing): "cures bleed when applied, healing 5 Hitpoints if bleeding was stopped via its
// use"; "can be consumed even if the player is not bleeding". Each Apply uses a dose; nothing is left after the
// last (the cache has no empty dressing).
const DRESSING_HEAL = 5;
/** The dressing's doses, fullest first. */
const DRESSING_DOSES = Object.freeze(["HAEMOSTATIC_DRESSING_4_", "HAEMOSTATIC_DRESSING_3_", "HAEMOSTATIC_DRESSING_2_", "HAEMOSTATIC_DRESSING_1_"]);

/** Each player's running bleed. */
const bleeds = new WeakMap();
let core;
let pluginApi;

function dead(target) {
  return target.getHitpoints() <= 0;
}

/** Tiles between two locations on one plane (Infinity across planes). */
function distance(from, to) {
  if (from.getZ() !== to.getZ()) return Infinity;
  return Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
}

/**
 * Whether the target ran on the tick before this one. The movement queue says so for players (still last
 * tick's value while tasks run); bots don't set it, so for them a two-tile step between checks counts.
 */
function ranLastTick(target, state) {
  const at = target.getLocation();
  const step = distance(state.last, at);
  state.last = at.clone();
  if (target.isPlayerBot?.()) return step === 2;
  return target.getMovementQueue?.()?.didRunThisCycle?.() === true;
}

function hit(target, state) {
  const { HitDamage, HitMask } = core;
  const damage = new HitDamage(state.damage, state.damage > 0 ? HitMask.RED : HitMask.BLUE);
  damage.setSplatTypes(HITSPLAT, HITSPLAT);
  if (state.onDamage) damage.onApplied(state.onDamage);
  target.getCombat().getHitQueue().addPendingDamage([damage]);
}

function clear(target) {
  const state = bleeds.get(target);
  if (!state) return false;
  bleeds.delete(target);
  state.task?.stop();
  return true;
}

/** "combat:bleed" `{ target, damage, onDamage? }`: starts the target's bleed unless one runs. Sets `applied`. */
function startBleed(event) {
  const { target, damage, onDamage = null } = event;
  if (!target?.isRegistered?.() || dead(target)) return;
  // A new bleed on the old one's last tick, before that bleed's task ran, starts afresh (4190 t4909).
  const running = bleeds.get(target);
  if (running && core.World.getProcessCycle() - running.start >= LAST_TICK) running.task.execute();
  if (bleeds.has(target)) return;
  target.sendMessage(START_MESSAGE);
  target.getPacketSender().sendSound(START_SOUND, 1, 0);
  const state = { damage: Math.max(0, Math.floor(damage)), onDamage, start: core.World.getProcessCycle(), elapsed: 0, last: target.getLocation().clone(), ran: false, task: null };
  state.task = new (class extends core.Task {
    constructor() {
      super(1, null, false);
    }

    execute() {
      if (!target.isRegistered() || dead(target)) {
        clear(target);
        return;
      }
      state.elapsed++;
      // A run is seen the tick after it and hits the tick after that.
      const runHit = state.ran;
      state.ran = ranLastTick(target, state);
      if (SCHEDULE.includes(state.elapsed) || runHit) hit(target, state);
      if (state.elapsed >= LAST_TICK) clear(target);
    }
  })();
  bleeds.set(target, state);
  core.TaskManager.submit(state.task);
  event.applied = true;
}

/** "combat:clear-bleed" `{ target }`: ends the target's bleed; `cleared` says whether one was stopped. */
function clearBleed(event) {
  if (clear(event.target)) event.cleared = true;
}

/** Apply on a haemostatic dressing: one dose, the cure and 5 Hitpoints if it stopped a bleed. */
function applyDressing(event) {
  const I = core.ItemIdentifiers;
  const index = DRESSING_DOSES.findIndex((dose) => I[dose] === event.itemId);
  if (index < 0) return false;
  const { player, slot } = event;
  const inventory = player.getInventory();
  const next = DRESSING_DOSES[index + 1];
  inventory.setItem(slot, next ? new core.Item(I[next], 1) : new core.Item(-1, 0)).refreshItems();
  const cure = { target: player, cleared: false };
  pluginApi.emitCustomEvent("combat:clear-bleed", cure);
  if (cure.cleared) player.heal(DRESSING_HEAL);
}

function init(api) {
  core = api.core;
  pluginApi = api;
}

module.exports = {
  name: "Bleed",
  description: "Bleed on players: Vardorvis's and the Emissary Enforcer's bleeding and its cures.",
  members: true,
  register(api) {
    init(api);
    api.onCustomEvent("combat:bleed", startBleed);
    api.onCustomEvent("combat:clear-bleed", clearBleed);
    api.onItemAction("Haemostatic dressing (4)", { Apply: applyDressing });
    api.onItemAction("Haemostatic dressing (3)", { Apply: applyDressing });
    api.onItemAction("Haemostatic dressing (2)", { Apply: applyDressing });
    api.onItemAction("Haemostatic dressing (1)", { Apply: applyDressing });
  },
  _test: { SCHEDULE, START_MESSAGE, START_SOUND, HITSPLAT, bleeds },
};
