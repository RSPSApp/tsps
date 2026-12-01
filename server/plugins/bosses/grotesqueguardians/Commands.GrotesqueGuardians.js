/**
 * Developer commands for testing the Echo Guardians: ::echogg puts a League character on the
 * tower's top floor by the Roof Entrance with the roof unlocked and a Morytania echo orb, and
 * ::echogghp <hitpoints> sets the player's Dusk (Echo)'s hitpoints (1080 at most) to reach a phase.
 */
const Common = require("./Common.GrotesqueGuardians");
const Roof = require("./Roof.GrotesqueGuardians");
const { EchoFight } = require("./EchoFight.GrotesqueGuardians");

const ORB = "MORYTANIA_ECHO_ORB";

function toEntrance({ player }) {
  const { Item, ItemIdentifiers } = Common.core;
  player.setAttribute(Common.UNLOCKED_ATTRIBUTE, true);
  player.getPacketSender().sendVarbit(Common.ids.varbits.unlocked, 1);
  const orb = ItemIdentifiers[ORB];
  if (!player.getInventory().contains(orb)) {
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("Make room for the Morytania echo orb first.");
      return true;
    }
    player.getInventory().add(new Item(orb, 1));
  }
  player.moveTo(Common.toLocation(Common.data.roof.outside));
  player.sendMessage("Go-through the Roof Entrance and answer Yes: it needs a Leagues VI character with 75 Slayer.");
  return true;
}

function setHitpoints({ player, parts }) {
  const fight = Roof.roofOf(player)?.fight;
  const hitpoints = Number(parts?.[1]);
  if (!(fight instanceof EchoFight) || fight.over) {
    player.sendMessage("You are not fighting the Echo of the Grotesque Guardians.");
    return true;
  }
  if (!Number.isInteger(hitpoints) || hitpoints < 1) {
    player.sendMessage("Use ::echogghp <hitpoints>.");
    return true;
  }
  const dusk = fight.dusk;
  dusk.setHitpoints(Math.min(hitpoints, dusk.getMaxHitpoints()));
  player.sendMessage(`Dusk (Echo) now has ${dusk.getHitpoints()} hitpoints.`);
  return true;
}

module.exports = function attachCommands(api) {
  const { DEVELOPER } = api.core.PlayerRights;
  api.registerCommand("echogg", toEntrance, DEVELOPER, "Go to the Grotesque Guardians' roof entrance, unlocked, with a Morytania echo orb");
  api.registerCommand("echogghp", setHitpoints, DEVELOPER, "Set your Dusk (Echo)'s hitpoints: ::echogghp <hitpoints>");
};
