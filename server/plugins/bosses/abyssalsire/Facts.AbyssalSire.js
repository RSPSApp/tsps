"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/abyssal-sire.json");

/** From the Sire's sleeping tile, the same in every chamber: before its alcove, inside the way in, and the corridor outside. */
const CENTRE = [3, -9];
const INSIDE = [3, -33];
const OUTSIDE = [3, -39];

const { anims, locs, messages, miasma, nexus, npcs, phase2, phase3, spotanims } = data;
const [arrivalX, arrivalY] = nexus.passageArrival;

function roomOf({ sire: [x, y], bounds: [minX, maxX, minY, maxY] }) {
  const lair = { minX, maxX, minY, maxY, z: 0 };
  const at = ([dx, dy]) => [x + dx, y + dy, 0];
  return { lair, floor: lair, centre: at(CENTRE), entrance: { tile: at(OUTSIDE), inside: at(INSIDE) } };
}

function bossFight() {
  const away = ({ sire: [x, y] }) => Math.max(Math.abs(x - arrivalX), Math.abs(y - arrivalY));
  // The four chambers are alike; the one nearest the way in from the Abyss first.
  const rooms = [...data.lairs].sort((a, b) => away(a) - away(b)).map(roomOf);
  const [first] = rooms;
  // It is shot from afar, but in its second phase from beside it: it pulls in whoever shoots it from further off.
  const form = { style: "ranged", uses: "ranged" };
  // What it throws grows into something worse. After its explosion they pour out: past killing.
  const helpers = [npcs.spawn, npcs.scion];
  const [firstHurts] = miasma.damageTicks;
  return {
    ...first,
    npc: npcs.awake,
    restingStyle: "ranged",
    bank: Banks.EDGEVILLE,
    names: [npcs.awake],
    forms: {
      [npcs.sleeping]: { ...form, rests: true },
      [npcs.awake]: { ...form, helpers },
      // While it is stunned its lungs can be hurt, each by a living vent; with the last of them its first phase is over.
      [npcs.stunned]: { ...form, guards: { npcs: [npcs.lung], object: locs.ventAlive } },
      [npcs.puppet]: { ...form, uses: "melee", within: phase2.reach, helpers },
      [npcs.wandering]: { ...form, uses: "melee", within: phase2.reach, helpers },
      [npcs.panicking]: form,
      [npcs.apocalypse]: { ...form, last: true },
    },
    projectiles: {},
    fallingGraphics: { [spotanims.miasma]: { area: 1, landsAfter: firstHurts, lasts: miasma.damageTicks.at(-1) - firstHurts } },
    animations: { [anims.apocalypse]: { shape: "around", length: phase3.explosionReach, landsAfter: phase3.explodeTicks } },
    // A tentacle that is awake strikes whoever stands where it grows.
    walls: [npcs.tentacleActive],
    refuses: messages.noTask,
    rooms,
  };
}

module.exports = { bossFight };
