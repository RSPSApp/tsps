/**
 * Tai Bwo Wannai Cleanup: hacking the light, medium and dense jungle (Hack) with a wielded machete.
 * The Wiki gives the Woodcutting levels (10, 20, 35), the XP (32, 55, 80; 1 for a miss) and the
 * favour (0.3%, 0.5%, 1%). The Jungle pages give 16 to 8 ticks per cycle.
 * Rev 243 eb4e4080 at level 71: first slash 9159, result 9165, restart 9168, result 9175.
 * A repeat shows the slash one tick before the new cycle. Chips precede the result by 4 and 2.
 * An event after the start delay and before the skill tick ends the hack. A success takes the jungle one stage down in place and gives its spar;
 * the favour follows 3 ticks later. Stage 5 has no Hack; the jungle grows back (Locs).
 *
 * The success chance is ours: the recordings (red topaz machete, Woodcutting 88 and 72) only bound
 * it, so each jungle has a low/high chance out of 256 interpolated over Woodcutting 1-99 (fitted
 * to them), scaled down for the lesser machetes, which the Wiki says cut slower.
 */
const Common = require("./Common.TaiBwoWannaiCleanup");
const Favour = require("./Favour.TaiBwoWannaiCleanup");
const Locs = require("./Locs.TaiBwoWannaiCleanup");
const Events = require("./Events.TaiBwoWannaiCleanup");

const sessions = new Map();

/** The jungle entry and stage (0-4) of a loc id, or null. */
function jungleOf(id) {
  for (const jungle of Common.data.jungle) {
    const stage = jungle.locs.findIndex((name) => Common.locId(name) === id);
    if (stage >= 0) return { jungle, stage };
  }
  return null;
}

/** OSRS's usual interpolation: low at level 1 to high at 99, out of 256. */
function successChance(jungle, level, machete) {
  const lerp = (jungle.low * (99 - level) + jungle.high * (level - 1)) / 98;
  return Math.max(0, Math.min(1, (lerp / 256) * machete.chance));
}

// A result pulses busy even on depletion. A later writer owns even an identical value.
const pulses = new Map();
const busyId = () => Common.core.CacheDefinitions.getVarbitId("busy");

function release(player) {
  const pulse = pulses.get(player);
  if (!pulse) return;
  pulses.delete(player);
  const sender = player.getPacketSender();
  if (pulse.active && sender.getBusyWrites() === pulse.writes) sender.sendVarbit(busyId(), 0);
}

function processPulses() {
  for (const [player, pulse] of pulses) {
    const sender = player.getPacketSender();
    if (!player.isRegistered() || sender.getBusyWrites() !== pulse.writes ||
        ++pulse.age >= Common.data.hack.pause) {
      release(player);
    } else if (!pulse.active) {
      if (sender.getVarbit(busyId()) || sender.isBusyModal()) {
        pulses.delete(player);
        continue;
      }
      sender.sendVarbit(busyId(), 1);
      pulse.active = true;
      pulse.writes = sender.getBusyWrites();
    }
  }
}

function stop(player) {
  release(player);
  const session = sessions.get(player);
  if (!session) return;
  sessions.delete(player);
  if (session.animationGeneration === player.getAnimationGeneration()) {
    player.performAnimation(Common.core.Animation.DEFAULT_RESET_ANIMATION);
  }
}

function shutdown() {
  for (const player of sessions.keys()) stop(player);
  for (const player of pulses.keys()) release(player);
}

// A higher priority animation can reject the swing. Only claim an accepted update.
function animate(player, session, name, delay) {
  const before = player.getAnimationGeneration();
  Common.animate(player, name, delay);
  const after = player.getAnimationGeneration();
  if (after !== before) session.animationGeneration = after;
}

function hack(event) {
  const { player, object } = event;
  const found = jungleOf(object.getId());
  if (!found || found.stage >= 4) return false;
  event.handled = true;
  const { jungle } = found;
  if (!Common.questComplete(player) || Common.progress(player) < Common.data.progress.told) {
    Common.statement(player, Common.message("notTold"));
    return true;
  }
  const machete = Common.wieldedMachete(player);
  if (!machete) {
    player.sendMessage(Common.message("noMachete"));
    return true;
  }
  if (Common.level(player, "WOODCUTTING") < jungle.level) {
    player.sendMessage(Common.message("level", { level: jungle.level }));
    return true;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage(Common.message("fullInventory"));
    return true;
  }
  const active = sessions.get(player);
  if (active && !active.paused && active.machete === machete && active.location.equals(object.getLocation()) &&
      active.teleportSerial === player.getTeleportSerial() && active.teleportStarts === player.getTeleportStarts()) return true;
  if (pulses.has(player)) return true;
  Common.stopActions(player);
  sessions.set(player, {
    jungle, location: object.getLocation().clone(), machete, tick: 1,
    teleportSerial: player.getTeleportSerial(), teleportStarts: player.getTeleportStarts(),
  });
  return true;
}

// Unlike a stall, the jungle changes between the source and the drop. Keep the shared
// tracker key, but send each stage with its own sound (rev 243, eb4e4080 t9185, 7518ba2c t702).
const WOODCUTTING_CATEGORY = 10;

function trackSpar(player, current, next, spar) {
  const source = { player, locId: current.getId(), category: WOODCUTTING_CATEGORY };
  const [shake, success] = Common.data.sounds.success;
  Common.api.emitCustomEvent("loot-tracker:add-loc-source", source);
  Common.sound(player, shake);
  Common.api.emitCustomEvent("loot-tracker:add-loc-item", {
    player, locId: next.getId(), key: source.key, itemId: spar.getId(), amount: 1,
  });
  Common.sound(player, success);
}

function result(player, session, current) {
  const { jungle } = session;
  pulses.set(player, { age: 0, writes: player.getPacketSender().getBusyWrites() });
  Events.counted(player);
  const found = jungleOf(current.getId());
  if (Math.random() >= successChance(jungle, Common.level(player, "WOODCUTTING"), session.machete)) {
    animate(player, session, "fail", 30);
    Common.sound(player, Common.data.sounds.fail);
    Common.xp(player, "WOODCUTTING", Common.data.failXp);
    return;
  }
  // The bag may have filled during the swing (a pickup): no room, no cut, nothing lost.
  const spar = new Common.core.Item(Common.objId(jungle.spar), 1);
  if (player.getInventory().getAddableAmount(spar) < 1) {
    stop(player);
    player.sendMessage(Common.message("fullInventory"));
    return;
  }
  animate(player, session, "success", 30);
  player.getInventory().add(spar);
  const next = Locs.swap(current, Common.locId(jungle.locs[found.stage + 1]), Common.data.hack.regrowTicks, Common.locId(jungle.locs[0]));
  trackSpar(player, current, next, spar);
  Common.xp(player, "WOODCUTTING", jungle.xp);
  Common.advance(player, Common.data.progress.hacked);
  Favour.earn(player, jungle.points, Common.data.hack.favourDelay);
  if (found.stage + 1 >= 4) {
    Common.api.emitCustomEvent("tai-bwo-wannai-cleanup:jungle-cleared", { player, jungle: jungle.type });
    sessions.delete(player);
    Common.later(player, Common.data.hack.pause, () => player.sendMessage(Common.message("cutBack")));
  } else if (player.getInventory().getFreeSlots() <= 0) {
    sessions.delete(player);
    Common.later(player, Common.data.hack.pause, () => player.sendMessage(Common.message("fullInventory")));
  }
}

function step(player, session) {
  const { hack: timing } = Common.data;
  const at = session.tick++;
  if (at < 0) return;
  const start = session.resultAt == null;
  if (start) {
    const bands = Math.floor(Common.level(player, "WOODCUTTING") / 10) - 1;
    session.resultAt = Math.max(timing.fastest, timing.slowest - bands) - timing.pause;
  }
  const current = Locs.find(session.jungle.locs.slice(0, 4).map(Common.locId), session.location);
  if (!current) return stop(player);
  // An event takes the swing's place (its stall is the animation) and ends the hack.
  if (at > 1 && at < session.resultAt && Events.roll(player, session.jungle, current)) {
    sessions.delete(player);
    return;
  }
  animate(player, session, session.machete.hack);
  if (start) {
    player.setPositionToFace(session.location);
    Common.sound(player, Common.data.sounds.swing, 30);
  } else if (at === session.resultAt) {
    session.tick = 1 - timing.pause;
    session.resultAt = null;
    result(player, session, current);
  } else if (session.resultAt - at === 4 || session.resultAt - at === 2) {
    const { Graphic } = Common.core;
    player.getPacketSender().sendGlobalGraphic(new Graphic(Common.core.CacheDefinitions.getSpotanimId(Common.data.spotanims.chippings)), session.location);
    Common.sound(player, Common.data.sounds.chip);
  }
}

function process() {
  processPulses();
  for (const [player, session] of [...sessions]) {
    if (player.isTeleportingReturn() || player.getForceMovement() != null ||
        player.getTeleportSerial() !== session.teleportSerial || player.getTeleportStarts() !== session.teleportStarts) {
      stop(player);
      continue;
    }
    if (session.paused) continue;
    if (Common.interrupted(player, session.location) || Common.wieldedMachete(player) !== session.machete ||
        Common.level(player, "WOODCUTTING") < session.jungle.level) {
      stop(player);
      continue;
    }
    step(player, session);
  }
}

function pause(event) {
  Common.pauseOnLevelUp(event, sessions, stop);
}

function forget({ player }) {
  release(player);
  sessions.delete(player);
}

function attachJungle(api) {
  const { Task, TaskManager } = Common.core;
  for (const name of new Set(Common.data.jungle.map((jungle) => Common.core.CacheDefinitions.getObject(Common.locId(jungle.locs[0])).name))) {
    api.onObjectInteraction(name, { Hack: hack });
  }
  Common.onStop(stop);
  api.onPlayerLogout(forget);
  api.onServerShutdown(shutdown);
  api.onCustomEvent("level-up:popup-opened", pause);
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, "tai-bwo-wannai-cleanup:jungle", false);
    }
    execute() {
      process();
    }
  })());
}

module.exports = { attachJungle, hack, process, successChance, jungleOf, stop, _sessions: sessions };
