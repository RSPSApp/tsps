"use strict";

/**
 * A view of another place: the player stands there while they look (a scrying pool, Clan Wars' viewing orb, Desert
 * Treasure's mirrors), so the server takes nothing from them but what ends the view, and no one's clicks on them.
 *
 * Live closes the side tabs for a scrying view and leaves the friends, account, logout and music tabs (rsprox
 * 230/02901 tick 552, 230/02899 tick 1328), so talking, those lists and logging out still work.
 */

/** Connection upkeep, logging out, talking and examining: nothing the player does to the world. */
const TAKEN = new Set([
  "hello", "ping", "raw", "login", "login_forget", "handshake", "logout", "plugin_message", "varp_transmit",
  "clan_chat", "clan_channel_action", "friends_chat_action", "private_message", "chat_filter", "report_abuse",
  "examine_npc", "examine_object",
]);
/** The toplevels (side tab stones), the chatbox and the tabs that stay open. */
const OPEN_INTERFACES = [
  "toplevel", "toplevel_osrs_stretch", "toplevel_pre_eoc", "toplevel_osm", "chatbox", "logout", "worldswitcher", "friends",
  "ignore", "music", "side_channels", "side_channels_large", "chatchannel_current", "clans_sidepanel", "clans_guest_sidepanel",
  "reportabuse",
];
const RUN_VARP = 173;
const BUSY_MESSAGE = "Please finish what you are doing first.";

/** The index of the player a click is on, or -1. */
function clickedPlayer(packet) {
  if (packet.type === "player_option") return packet.index;
  if (packet.type === "item_on_player" || packet.type === "spell_on_player") return packet.targetIndex;
  if (packet.type === "inventory_use_on" && packet.target?.kind === "player") return packet.target.id;
  return -1;
}

/**
 * Holds the input of every player `viewing(player)` answers true for. `controls` names the view's own interface, whose
 * buttons and close (Escape too) are taken; without one the view ends by the chatbox line it opened, which Escape leaves.
 */
function lockViews(api, viewing, { controls = null } = {}) {
  const { CacheDefinitions, World } = api.core;
  const own = controls ? CacheDefinitions.getInterfaceId(controls) : -1;
  const open = new Set(OPEN_INTERFACES.map((name) => CacheDefinitions.getInterfaceId(name)).filter((id) => id > 0));

  function taken(player, packet) {
    switch (packet.type) {
      case "chat": return !String(packet.text ?? "").replace(/[<>]/g, "").trim().startsWith("::");
      case "dialogue_continue": return player.getPacketSender().isChatboxInterface(packet.widgetId >>> 16);
      case "widget_action": return packet.groupId === own || open.has(packet.groupId)
        || player.getPacketSender().isChatboxInterface(packet.groupId);
      case "widget": return own > 0 && packet.groupId === own;
      case "interface_close": return own > 0;
      case "varp_transmit": return packet.varpId !== RUN_VARP;
      default: return TAKEN.has(packet.type);
    }
  }

  api.onCustomEvent("player:input", (event) => {
    const { player, packet } = event;
    if (event.handled) return;
    if (viewing(player)) {
      if (taken(player, packet)) return;
      event.handled = true;
      // The client has switched its run orb already.
      if (packet.type === "varp_transmit") player.getPacketSender().sendRunStatus();
      if (packet.type === "chat") player.sendMessage(BUSY_MESSAGE);
      return;
    }
    const index = clickedPlayer(packet);
    if (index < 0) return;
    const target = World.getPlayers().get(index);
    if (target && viewing(target)) event.handled = true;
  });
}

module.exports = { lockViews };