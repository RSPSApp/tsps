"use strict";

/**
 * What a player knows of the Barrows before setting out, for sdk.data.server.bossFight("Barrows"): whose grave each mound is, how each
 * brother fights and what he defends badly against, which rooms each tunnel joins and where its doors are, and what solves the lock on
 * the chest room. The tiles, ids and models are the plugin's own (Barrows.plugin).
 */

const Banks = require("../../bosses/Banks.Bosses");

/** What each brother attacks with, and what hurts him most (Wiki: Barrows/Strategies), in the plugin's order. */
const STYLES = [
  { uses: "magic", style: "ranged" }, // Ahrim
  { uses: "melee", style: "magic" }, // Dharok
  { uses: "melee", style: "magic" }, // Guthan
  { uses: "ranged", style: "melee" }, // Karil
  { uses: "melee", style: "magic" }, // Torag
  { uses: "melee", style: "magic" }, // Verac
];
/** A tunnel room's floor, inside its doors, from the middle tile the plugin knows it by. */
const FLOOR = { west: 5, east: 6, south: 6, north: 5 };
const CHEST_ROOM = 4;
const TABLET_TILE = [3565, 3315, 0];

const tile = (location) => [location.getX(), location.getY(), location.getZ()];

const floorOf = (at) => ({ minX: at.getX() - FLOOR.west, maxX: at.getX() + FLOOR.east, minY: at.getY() - FLOOR.south, maxY: at.getY() + FLOOR.north, z: at.getZ() });

function factsOf({ brothers, links, map, roomLocation, roomBounds, puzzle, prompt, confirm, decline, rewards, spade }) {
  // Each tunnel has a doorway of two leaves at either end; `room` is the one that end opens into.
  const doorsOf = ([varbit, ...rooms]) => map.doors.filter((door) => door.varbit === varbit).map(({ x, y }) => {
    const off = (room) => Math.max(Math.abs(x - roomLocation(room).getX()), Math.abs(y - roomLocation(room).getY()));
    return { x, y, room: off(rooms[0]) <= off(rooms[1]) ? rooms[0] : rooms[1] };
  });
  return {
    npc: "Barrows",
    bank: Banks.BURGH_DE_ROTT,
    teleport: { item: "Barrows teleport", option: "Break", tile: TABLET_TILE },
    // Six bosses, each a kill of his own.
    squad: true,
    names: brothers.map(({ npcId }) => npcId),
    forms: Object.fromEntries(brothers.map(({ npcId }, index) => [npcId, STYLES[index]])),
    crypts: {
      // The spade by its id: a bank note has its name, and digs nothing.
      item: "Spade", spade, option: "Dig",
      // The tile to dig at, where that leads, and the varbit that shows him beaten.
      brothers: brothers.map(({ npcId, surface, crypt, killedVarbit }) => ({ npc: npcId, mound: tile(surface), crypt: tile(crypt), beaten: killedVarbit })),
      coffin: { object: "Sarcophagus", option: "Search", empty: "The sarcophagus appears to be empty." },
      stairs: { object: "Staircase", option: "Climb-up" },
      // Under one of them the way goes on to the tunnels: what it asks, and the two answers.
      tunnel: { asks: prompt, confirm, decline },
    },
    tunnels: {
      ...roomBounds,
      rooms: Array.from({ length: 9 }, (_, room) => floorOf(roomLocation(room))),
      passages: links.map((link) => ({ rooms: link.slice(1), doors: doorsOf(link) })),
      door: { object: "Door", option: "Open" },
      ladder: { object: "Ladder", option: "Climb-up" },
      chest: { object: "Chest", option: "Open", room: CHEST_ROOM, tile: [map.chest.x, map.chest.y, 0], says: "Your Barrows chest count is", empty: "The chest is empty.", interface: rewards },
      // The lock's picture: the model that goes with each row of three.
      lock: puzzle,
    },
  };
}

module.exports = { factsOf };
