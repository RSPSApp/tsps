/**
 * Developer commands for testing the Echo Hespori: ::echohespori puts a League character outside
 * the Hespori cave with a Kourend echo orb and a spade (Enter the cave and answer Yes), and
 * ::echohesporihp <hitpoints> sets the player's Echo Hespori's hitpoints (900 at most) to reach a
 * flower phase or the kill.
 */
const core = require("./Core.Farming");
const Data = require("./Data.Farming");
const EchoHespori = require("./EchoHespori.Farming");

/** Outside the Hespori cave's entrance, where its Exit lands. */
const CAVE_SIDE = [1230, 3730, 0];

function toCave({ player }) {
    const { Item, ItemIdentifiers, Location } = core;
    const inventory = player.getInventory();
    const spade = Data.itemId("Spade");
    const wanted = [ItemIdentifiers.KOUREND_ECHO_ORB, spade].filter((id) => !inventory.contains(id));
    if (inventory.getFreeSlots() < wanted.length) {
        player.sendMessage("Make room for the Kourend echo orb and a spade first.");
        return true;
    }
    for (const id of wanted) inventory.add(new Item(id, 1));
    player.moveTo(new Location(...CAVE_SIDE));
    player.sendMessage("Enter the Hespori cave and answer Yes: it needs a Leagues VI character.");
    return true;
}

function setHitpoints({ player, parts }) {
    const npc = EchoHespori.bossOf(player);
    const hitpoints = Number(parts?.[1]);
    if (!npc || npc.getHitpoints() <= 0) {
        player.sendMessage("You are not fighting the Echo of Hespori.");
        return true;
    }
    if (!Number.isInteger(hitpoints) || hitpoints < 1) {
        player.sendMessage("Use ::echohesporihp <hitpoints>.");
        return true;
    }
    npc.setHitpoints(Math.min(hitpoints, npc.getMaxHitpoints()));
    player.sendMessage(`Hespori (Echo) now has ${npc.getHitpoints()} hitpoints.`);
    return true;
}

function attach(api) {
    const { DEVELOPER } = core.PlayerRights;
    api.registerCommand("echohespori", toCave, DEVELOPER, "Go outside the Hespori cave with a Kourend echo orb and a spade");
    api.registerCommand("echohesporihp", setHitpoints, DEVELOPER, "Set your Echo Hespori's hitpoints: ::echohesporihp <hitpoints>");
}

module.exports = { attach, toCave, setHitpoints };
