const { taken } = require("../Landing");
const { isThere, tileOf } = require("../LastClick");
const Common = require("./Common.Quetzals");

const MENU = "quetzal_menu";
const CREATION_MENU = 270;
const PRAYERS = 541, EMOTES = 216;
const PRAYER_ORBS = ["orbs", "orbs_nomap", "orbs_osm", "orbs_osm_nomap"];
const maps = new Map();
const pending = new WeakMap();
let shutdowns = 0;

// A same-tile move or an already answered prompt can leave everything looking unchanged.
function checkpoint(player, walking = false, talking = false) {
  const sender = player.getPacketSender(), at = tileOf(player);
  const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
  const opens = sender.getInterruptibleInterfaceOpens?.(), logical = player.getInterfaceOpens?.();
  const stop = shutdowns;
  return () => stop === shutdowns && player.isRegistered() && !player.isLeavingWorld?.() && !taken(player) && !Common.forced(player)
    && (walking || isThere(player, { from: at })) && serial === player.getTeleportSerial?.()
    && starts === player.getTeleportStarts?.() && logical === player.getInterfaceOpens?.()
    && (talking || opens === sender.getInterruptibleInterfaceOpens?.()) && !sender.hasInputPrompt?.();
}

// A transcript mounts a new chatbox for each line. Do not count its own replies as covers.
function question(player) {
  const current = checkpoint(player, false, true);
  pending.set(player, current);
  return () => {
    if (pending.get(player) !== current) return false;
    pending.delete(player);
    return current();
  };
}

function approach(player) {
  // The last line may still be up when walkToEntity runs its callback immediately.
  const current = checkpoint(player, true);
  pending.set(player, current);
  return () => pending.get(player) === current && current();
}

function route({ player, definition, clickType }) {
  const name = definition?.getName();
  if (!["Renu", "Primio", "Regulus Cento"].includes(name)) return;
  if (["Travel", "Last-destination"].includes(definition.getActions()[clickType - 1])) approach(player);
}

function reached(player) {
  const current = pending.get(player);
  pending.delete(player);
  return !current || current();
}

// A new write, even another 1, takes over. A movement-only hold just delays release.
function keepBusy(player) {
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  if (Common.varbit(player, "busy")) return;
  Common.busy(player, true);
  const write = sender.getBusyWrites?.();
  const { Task, TaskManager, Bank } = Common.core;
  function finishBusy() {
    if (sender.getBusyWrites?.() !== write) return true;
    if (player.isTeleportingReturn?.() || movement.isMovementBlocked?.()) return false;
    if (!sender.isBusyModal?.() && player.getInterfaceId() !== Bank?.MAIN_INTERFACE_ID) Common.busy(player, false);
    return true;
  }
  return () => {
    if (finishBusy()) return;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, finishBusy, false); }
      execute() { if (!player.isRegistered() || finishBusy()) this.stop(); }
    })());
  };
}

function close(player, transfer = false) {
  const map = maps.get(player);
  if (!map) return;
  maps.delete(player);
  const sender = player.getPacketSender(), group = map.group;
  const current = sender.getSubInterfaceAt?.(Common.MAIN_MODAL);
  const replaced = current?.groupId === group && current !== map.mount;
  if (!replaced && player.getInterfaceOpens?.() === map.logical) {
    if (map.mount?.groupId === group) sender.closeSubInterfaceMount(map.mount);
    if (player.getInterfaceId() === group) player.setInterfaceId(-1);
  }
  if (transfer) return map.release;
  map.release?.();
}

function open({ player }, whistle = null) {
  if (player.isLeavingWorld?.()) return;
  const menu = whistle ? "quetzalwhistle_menu" : MENU;
  close(player);
  Common.openMenu(player, menu);
  const sender = player.getPacketSender(), here = checkpoint(player);
  const mount = sender.getSubInterfaceAt?.(Common.MAIN_MODAL), group = Common.menu(menu).group;
  const movement = player.getMovementQueue(), generation = movement.getBlockMovementGeneration?.();
  const map = {
    mount, group, whistle, logical: player.getInterfaceOpens?.(), at: tileOf(player),
    current: () => here() && (!whistle || whistle.carried()) && player.getInterfaceId() === group && sender.getSubInterfaceAt?.(Common.MAIN_MODAL) === mount
      && !sender.hasModalInterface?.(group) && !movement.size?.() && !movement.isMovementBlocked?.()
      && movement.getBlockMovementGeneration?.() === generation,
  };
  if (whistle) {
    map.started = true;
    map.release = keepBusy(player);
  }
  maps.set(player, map);
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (maps.get(player) !== map || !map.current()) return this.stop();
      if (!map.started) {
        map.started = true;
        map.release = keepBusy(player);
      }
    }
    stop() {
      super.stop();
      if (maps.get(player) === map) close(player);
    }
  })());
}

function interrupt({ player }) {
  if (pending.has(player)) pending.set(player, invalid);
  close(player);
}

function invalid() { return false; }

function interrupts(packet) {
  const { type, widgetId } = packet ?? {};
  return ["move", "interface_close", "emote", "dialogue_amount", "dialogue_input"].includes(type)
      || (type === "widget_action" && ([PRAYERS, EMOTES].includes(widgetId >>> 16)
        || PRAYER_ORBS.some(name => Common.core.CacheDefinitions.getComponentId(name + ":prayerbutton") === widgetId)));
}

function input({ player, packet }) {
  if ((maps.has(player) || pending.has(player)) && interrupts(packet)) interrupt({ player });
}

function covered({ player, targetUid, groupId, type }) {
  if (!pending.has(player)) return;
  if (groupId === CREATION_MENU || (targetUid === Common.MAIN_MODAL && (type === 0 || type === 3))) {
    pending.set(player, invalid);
  }
}

function closed({ player, interfaceId }) {
  if (maps.has(player) && interfaceId === maps.get(player).group) close(player);
}

function shutdown() {
  shutdowns++;
  for (const player of maps.keys()) close(player);
}

function attach(api) {
  api.onNpcRoute(route);
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("interface:opened", covered);
  api.onCustomEvent("interface:closed", closed);
  api.onPlayerLogout(interrupt);
  api.onPlayerDeath(interrupt);
  api.onServerShutdown(shutdown);
}

module.exports = { attach, open, close, checkpoint, interrupts, keepBusy, question, approach, reached, mapFor: player => maps.get(player) };
