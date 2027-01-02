"use strict";

/**
 * Puro-Puro itself: a wheat push is cancelled when its player leaves, and a logout inside is
 * moved to the entry field so the saved position is outside.
 * No temporary NPCs or objects are spawned by this plugin, so there is nothing else to
 * clean up on leave. The roaming spawn points are Roaming.ImpetuousImpulses.js and the imp
 * defenders Defenders.ImpetuousImpulses.js.
 */
const Entry = require("./Entry.ImpetuousImpulses");
const Wheat = require("./Wheat.ImpetuousImpulses");
const Roaming = require("./Roaming.ImpetuousImpulses");

/** The whole maze square, so the lane inside the enclosing walls counts too. */
const BOUNDS = Roaming.MAZE_BOUNDS;
const PLANE = 0;

let core;
let area;

/**
 * The impling scroll's view (Wiki: only in Puro-Puro, how many of each impling the player carries). The cache's
 * interface counts the jars itself on every inventory change. Two Leagues V recordings (local 1000175 tick 139, local
 * 1000195 tick 9041) open it in this slot with ii_overlay_toggle at 1, and set that back to 0 on leaving. Closing on a
 * second click, and the line outside, are ours.
 */
const SCROLL_INTERFACE = 157;
const OVERLAY_HUD_UID = (161 << 16) | 8;
const openScrolls = new WeakMap();

function showToggle(player, value) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("ii_overlay_toggle"), value);
}

function closeScroll(player) {
  const mount = openScrolls.get(player);
  openScrolls.delete(player);
  if (!mount) return false;
  showToggle(player, 0);
  const sender = player.getPacketSender();
  if (sender.getSubInterfaceAt(OVERLAY_HUD_UID) !== mount) return false;
  sender.closeSubInterfaceMount(mount);
  return true;
}

function toggleScroll(event) {
  event.handled = true;
  const { player } = event;
  if (!area.getPlayers().includes(player)) return player.sendMessage("You can only use the scroll in Puro-Puro.");
  if (closeScroll(player)) return;
  openScrolls.set(player, player.getPacketSender().mountSubInterface(OVERLAY_HUD_UID, SCROLL_INTERFACE, 1));
  showToggle(player, 1);
}

/** The players currently in Puro-Puro. */
function players() {
  return area?.getPlayers() ?? [];
}

function init(api) {
  core = api.core;
}

function registerArea(api) {
  init(api);
  class PuroPuro extends core.Area {
    postLeave(mobile, logout) {
      if (!mobile.isPlayer()) return;
      Wheat.cancel(mobile.getAsPlayer());
      closeScroll(mobile.getAsPlayer());
      Entry.restoreMap(mobile.getAsPlayer());
      if (logout) Entry.leaveAtField(mobile.getAsPlayer());
    }
  }
  area = new PuroPuro([new core.Boundary(BOUNDS[0], BOUNDS[1], BOUNDS[2], BOUNDS[3], PLANE)]);
  api.registerArea(area);
  api.onItemAction("Impling scroll", { "Toggle-view": toggleScroll });
}

module.exports = registerArea;
Object.assign(module.exports, { init, players, BOUNDS, PLANE, _test: { BOUNDS, PLANE } });
