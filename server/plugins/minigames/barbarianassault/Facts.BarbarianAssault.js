"use strict";

/**
 * What a player knows of Barbarian Assault (the way in, each role's screen, what every call asks for, where the arena's things
 * stand), for sdk.data.server.bossFight("Barbarian Assault").
 */

const data = require("./Data.BarbarianAssault");

const spot = ({ x, y, z }) => [x, y, z];
const box = ({ minX, minY, maxX, maxY }) => [minX, minY, maxX, maxY];
const tells = Object.fromEntries(Object.entries(data.HORN_ACTION_CALL).map(([option, call]) => [call, option]));
const arrows = Object.fromEntries(Object.entries(data.ARROW_CALL).map(([item, call]) => [call, Number(item)]));

/** The machines' option for a call's bait or poison. */
const fetches = { [data.CALL.TOFU]: "Take-Tofu", [data.CALL.WORMS]: "Take-Worms", [data.CALL.CRACKERS]: "Take-Crackers", [data.CALL.MEAT]: "Take-Meat" };

const field = ({ bounds, traps, hoppers, repairSupplies, trapdoor }) => ({
  bounds: box(bounds), traps: traps.map(spot), hoppers: hoppers.map(spot),
  supplies: [spot(repairSupplies.hammer), spot(repairSupplies.logs)], queen: trapdoor && spot(trapdoor),
});

const bossFight = {
  npc: "Barbarian Assault",
  foyer: box(data.LOBBY_BOUNDS),
  ladder: { object: data.OBJECT.ENTRY_LADDER, option: "Climb-down", stand: spot(data.SURFACE_RETURN) },
  // The team's own lines: joined (as which role), and out of it again.
  joined: "You join the team as",
  left: "You leave the team",
  complete: "Wave (\\d+) complete. You receive (\\d+) Honour Points",
  // Each role's screen: what it is told to do (hear) and what it has to tell its partner (shout).
  roles: Object.fromEntries(data.ROLES.map((role) => [role, {
    label: data.ROLE_LABEL[role], screen: data.ROLE_INTERFACE[role], hear: data.ROLE_TEXT[role].hear, shout: data.ROLE_TEXT[role].shout,
    horn: [...new Set(data.HORN_ITEMS[role])],
  }])),
  // What a call says on the screen: the horn's option that tells it, and what the one who hears it uses or takes.
  calls: Object.fromEntries(Object.entries(data.CALL_LABEL).map(([call, label]) => [label, {
    tell: tells[call], arrow: arrows[call], egg: data.EGG_ITEM[call], poison: data.POISON_ITEM[call], bait: data.BAIT_ITEM[call], fetch: fetches[call],
  }])),
  // The healer's screen names the others and shows their health.
  mates: [0, 1, 2, 3].map((n) => ({ name: 17 + n * 4, health: 18 + n * 4 })),
  penance: { fighter: "Penance Fighter", ranger: "Penance Ranger", runner: "Penance Runner", healer: "Penance Healer", spawn: "Queen spawn", queen: "Penance Queen" },
  machines: { attacker: data.OBJECT.ATTACKER_MACHINE, defender: data.OBJECT.DEFENDER_MACHINE, healer: data.OBJECT.HEALER_MACHINE },
  spring: data.OBJECT.HEALER_SPRING,
  hoppers: [...data.OBJECT.EGG_HOPPER],
  launchers: [...data.OBJECT.EGG_LAUNCHER],
  brokenTrap: data.OBJECT.RUNNER_TRAP_0,
  repair: { hammer: data.ITEM.HAMMER, logs: data.ITEM.LOGS },
  vials: { full: [...data.HEALING_VIALS], empty: data.ITEM.HEALING_VIAL_EMPTY },
  mushrooms: [...data.OBJECT.PETRIFIED_MUSHROOM],
  spikes: data.ITEM.SPIKES,
  // The Queen's egg, from hand to hand: who works on it, what turns it into the next, and who gets that.
  chain: [
    { role: "collector", egg: data.ITEM.YELLOW_EGG, to: "healer" },
    { role: "healer", egg: data.ITEM.YELLOW_EGG, at: [...data.OBJECT.POISON_CRATER] },
    { role: "healer", egg: data.ITEM.POISONED_EGG, to: "attacker" },
    { role: "attacker", egg: data.ITEM.POISONED_EGG, with: data.ITEM.SPIKES },
    { role: "attacker", egg: data.ITEM.SPIKED_POISONED_EGG, to: "defender" },
    { role: "defender", egg: data.ITEM.SPIKED_POISONED_EGG, at: [...data.OBJECT.LAVA_CRATER] },
    { role: "defender", egg: data.ITEM.OMEGA_EGG, to: "collector" },
    { role: "collector", egg: data.ITEM.OMEGA_EGG, at: [...data.OBJECT.EGG_HOPPER] },
  ],
  yellowEgg: data.ITEM.YELLOW_EGG,
  fields: [field(data.ARENA.normal), field(data.ARENA.queen)],
};

module.exports = { bossFight };
