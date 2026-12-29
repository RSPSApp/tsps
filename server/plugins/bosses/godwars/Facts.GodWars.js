"use strict";

/** The four generals' fights as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const { data } = require("./Common.GodWars");

const DOOR = "Big door";
const DOOR_OPTION = "Open (normal)";

/** What every general's fight has from the data file: its guards, its chamber and the door, opened for 40 essence or an ecumenical key. */
function chamber(key, { general, guards, wears, ...fight }) {
  const { door, room, bodyguards, general: npc } = data.factions[key];
  const { minX, maxX, minY, maxY, z } = room;
  return {
    npc,
    bank: Banks.FALADOR_WEST,
    restingStyle: general,
    minions: bodyguards,
    minionStyles: Object.fromEntries(bodyguards.map((id, slot) => [id, guards[slot]])),
    lair: { minX, maxX, minY, maxY, z },
    centre: [Math.floor((minX + maxX) / 2), Math.floor((minY + maxY) / 2), z],
    entrance: { object: DOOR, options: { public: DOOR_OPTION }, tile: door.outside, key: "Ecumenical key", ...(wears && { wears }) },
    exit: { object: DOOR, option: DOOR_OPTION, tile: door.inside },
    // Past Trollheim and its climbs: a trip there and home starts with a teleport spell, when it has the runes.
    bySpell: true,
    ...fight,
  };
}

const bossFight = [
  // Its slam reaches everyone in the room; its fists only whom it is after.
  chamber("bandos", { general: "melee", guards: ["melee", "magic", "ranged"], roomStyle: "ranged" }),
  // Both its attacks reach everyone, and the ranged one hits more than three times as hard.
  chamber("armadyl", { general: "ranged", guards: ["magic", "ranged", "melee"], roomStyle: "ranged", steady: true, wears: ["Rune crossbow", "Mith grapple"] }),
  chamber("saradomin", { general: "melee", guards: ["melee", "magic", "ranged"] }),
  chamber("zamorak", { general: "melee", guards: ["melee", "ranged", "magic"] }),
];

module.exports = { bossFight };
