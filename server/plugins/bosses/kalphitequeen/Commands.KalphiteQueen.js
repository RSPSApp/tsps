/**
 * Developer commands for testing the Echo Queen: ::echokq puts a League character beside the
 * Queen's tunnel with a Desert echo orb and a rope (use it on the tunnel, Climb-down, answer Yes),
 * and ::echokqhp <hitpoints> sets the player's Echo Queen's hitpoints (561 at most) to reach the
 * molt or the kill.
 */
const Echo = require("./Echo.KalphiteQueen");

const TUNNEL_SIDE = [3510, 9498, 2];
let api = null;

function toTunnel({ player }) {
  const { Item, ItemIdentifiers, Location } = api.core;
  const inventory = player.getInventory();
  const wanted = [ItemIdentifiers.DESERT_ECHO_ORB, ItemIdentifiers.ROPE].filter((id) => !inventory.contains(id));
  if (inventory.getFreeSlots() < wanted.length) {
    player.sendMessage("Make room for the Desert echo orb and a rope first.");
    return true;
  }
  for (const id of wanted) inventory.add(new Item(id, 1));
  player.moveTo(new Location(...TUNNEL_SIDE));
  player.sendMessage("Use the rope on the tunnel, Climb-down and answer Yes: it needs a Leagues VI character.");
  return true;
}

function setHitpoints({ player, parts }) {
  const npc = Echo._test.sessions.get(player)?.npc;
  const hitpoints = Number(parts?.[1]);
  if (!npc || npc.getHitpoints() <= 0) {
    player.sendMessage("You are not fighting the Echo of the Kalphite Queen.");
    return true;
  }
  if (!Number.isInteger(hitpoints) || hitpoints < 1) {
    player.sendMessage("Use ::echokqhp <hitpoints>.");
    return true;
  }
  npc.setHitpoints(Math.min(hitpoints, npc.getMaxHitpoints()));
  player.sendMessage(`The Kalphite Queen (Echo) now has ${npc.getHitpoints()} hitpoints.`);
  return true;
}

module.exports = function attachCommands(pluginApi) {
  api = pluginApi;
  const { DEVELOPER } = api.core.PlayerRights;
  api.registerCommand("echokq", toTunnel, DEVELOPER, "Go beside the Kalphite Queen's tunnel with a Desert echo orb and a rope");
  api.registerCommand("echokqhp", setHitpoints, DEVELOPER, "Set your Echo Kalphite Queen's hitpoints: ::echokqhp <hitpoints>");
};
