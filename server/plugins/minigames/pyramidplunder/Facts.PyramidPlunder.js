"use strict";

/** What a player knows of Pyramid Plunder, for sdk.data.server.bossFight("Pyramid Plunder"): its rooms, the ways in and out, what the HUD tells and what each artefact sells for. */

const Common = require("./Common.PyramidPlunder");

/** The bank under Sophanem's temple. */
const BANK = [2799, 5169, 0];

const tile = ({ x, y }, z = 0) => [x, y, z];

function bossFight(core) {
  const { DATA } = Common;
  const ids = Common.ids();
  const { varbit } = ids;
  const itemName = (id) => core.CacheDefinitions.getItem(id).name;
  return {
    npc: "Pyramid Plunder",
    bank: BANK,
    skill: { name: "thieving", level: DATA.entryLevel },
    // One of the four panels, another one every so often, leads to the guardian; the others to an empty room.
    entrance: { object: "An anonymous looking door", option: "Search", tile: tile(DATA.outside), ticks: 6, lobby: tile(DATA.mummyLobby, DATA.mummyLobby.z), empty: tile(DATA.abandonedLobby, DATA.abandonedLobby.z) },
    guardian: { npc: ids.npc.guardian, option: "Start-minigame" },
    exit: { object: "Tomb Door", options: ["Quick-leave", "Leave Tomb"] },
    ticks: DATA.timerTicks,
    varbits: { room: varbit.room, elapsed: varbit.timer, chest: varbit.chest, doors: varbit.doors, trap: varbit.trap },
    urn: { object: "Urn", option: "Search", closed: "Check for Snakes" },
    chest: { object: "Grand Gold Chest", option: "Search" },
    trap: { object: "Speartrap", option: "Pass" },
    door: { object: "Tomb Door", option: "Pick-lock", ids: [...ids.tombDoors.keys()] },
    chambers: DATA.rooms.map(({ level, entry, bounds, trap }) => ({ level, entry: tile(entry), bounds: { ...bounds, z: 0 }, trap: { tile: tile(trap), along: trap.horizontal ? "x" : "y" } })),
    // Coins each, cheapest first.
    artefacts: Object.entries(DATA.artefacts).map(([key, { coins }]) => ({ name: itemName(ids.item.artefacts[key]), coins })).sort((a, b) => a.coins - b.coins),
    sceptre: itemName(ids.item.sceptre),
  };
}

module.exports = { bossFight };
