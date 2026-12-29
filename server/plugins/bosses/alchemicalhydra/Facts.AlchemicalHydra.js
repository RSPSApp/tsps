"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const Common = require("./Common.AlchemicalHydra");

function bossFight() {
  const { ids, data } = Common;
  const { npcs, seqs, spotanims } = ids;
  const { combat, fire, lightning, messages, poison, room, vents } = data;
  const [minX, maxX, minY, maxY] = room.bounds;
  const floor = { minX, maxX, minY, maxY, z: 0 };
  const vent = (colour) => ({ x: vents[colour][0], y: vents[colour][1], follows: combat.closeInDistance, said: messages.weakened });
  const form = { style: "ranged", uses: "ranged" };
  return {
    npc: npcs.serpentine,
    restingStyle: "ranged",
    bank: Banks.MOUNT_KARUULM,
    names: [npcs.serpentine],
    // Shielded in each of its first three until its own vent erupts under it; at the last its style changes with every attack.
    forms: {
      [npcs.serpentine]: { ...form, lure: vent("red") },
      [npcs.electric]: { ...form, lure: vent("green") },
      [npcs.flame]: { ...form, lure: vent("blue") },
      [npcs.enraged]: { ...form, alternates: true, last: true },
    },
    atOnce: true,
    projectiles: { [spotanims.ranged]: { style: "ranged" }, [spotanims.magic]: { style: "magic" } },
    // Its heads sway back: the next three are the other style.
    animations: Object.fromEntries(seqs.switch.map((seq) => [seq, { switches: true, landsAfter: 1 }])),
    fallingGraphics: {
      [spotanims.poisonSplash]: { area: 1, landsAfter: poison.landDelay },
      ...Object.fromEntries(spotanims.poisonLanded.map((id) => [id, { landsAfter: 0, lasts: poison.poolTicks }])),
      [spotanims.fire]: { landsAfter: Math.floor(fire.firstDelay / 30), lasts: fire.fireTicks },
    },
    stalkers: { [spotanims.shock]: { lasts: lightning.lifetime } },
    lair: floor,
    floor,
    centre: room.lightningCentre,
    entrance: { object: "Alchemical door", tile: [...room.outside, 0], options: { private: "Open" } },
    exit: { object: "Alchemical door", option: "Quick-open", shut: true },
  };
}

module.exports = { bossFight };
