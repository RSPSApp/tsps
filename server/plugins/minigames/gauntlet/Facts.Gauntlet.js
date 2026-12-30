"use strict";

/** What a player knows of the Gauntlet (the maze, what is made of what, how the Hunllef fights), for sdk.data.server.bossFight("The Gauntlet"). */

const GauntletMap = require("./Map.Gauntlet");
const Hunllef = require("./Hunllef.Gauntlet");
const Items = require("./Items.Gauntlet");
const Monsters = require("./Monsters.Gauntlet");
const Resources = require("./Resources.Gauntlet");
const Shared = require("./Shared.Gauntlet");
const { STAFF } = require("./Weapons.Gauntlet");

/** What to protect against near each demi-boss (Wiki). */
const DEMI_STYLES = { bear: "melee", dragon: "magic", dark_beast: "ranged" };

const tiers = (tier, mode) => Object.values(Monsters.MONSTERS).filter((monster) => monster.tier === tier).map(({ ids }) => ids[mode]);

/** What is the Gauntlet's own: the Corrupted one has other ids and less time. */
const facts = (mode) => {
  const items = Items.itemsFor(mode);
  const { melee, ranged, magic, tornado, floor } = Hunllef.IDS[mode];
  return {
    enter: "Enter",
    prepTicks: Shared.PREP_TICKS[mode],
    items,
    nodes: Object.fromEntries(Object.entries(Resources.RESOURCES).map(([key, { ids, item }]) => [key, { id: ids[mode], item, option: { deposit: "Mine", roots: "Chop", fishing: "Fish" }[key] ?? "Pick" }])),
    monsters: { weak: tiers("weak", mode), strong: tiers("strong", mode), demi: tiers("demi", mode) },
    demis: Object.fromEntries(Object.entries(DEMI_STYLES).map(([name, style]) => [Monsters.MONSTERS[name].ids[mode], { style, drops: Monsters.MONSTERS[name].component }])),
    // By what it protects itself against now.
    boss: { protects: { [melee]: "melee", [ranged]: "ranged", [magic]: "magic" }, tornado, warns: floor + 1, hurts: floor + 2, warnTicks: Hunllef.WARN_TICKS[mode] },
  };
};

const bossFight = {
  npc: "The Gauntlet",
  portal: { name: Shared.OBJECT.PORTAL, option: "Enter", at: [3229, 6112, 0] },
  door: Shared.OBJECT.ENTRANCE,
  host: { name: "Bryn", option: "Talk-to" },
  chest: { name: "Reward Chest", option: "Open", waiting: Shared.VARBIT.REWARD },
  varbits: { maze: Shared.VARBIT.MAZE_MAP },
  maze: { size: GauntletMap.GRID, room: GauntletMap.ROOM_TILES, middle: GauntletMap.CENTRE, x: Shared.VARBIT.CURRENT_ROOM_X, y: Shared.VARBIT.CURRENT_ROOM_Y, start: Shared.VARBIT.START_ROOM, lit: Shared.VARBIT.ROOM_LIT_FIRST, fighting: Shared.VARBIT.BOSS_PHASE },
  node: { name: "Node", option: "Light" },
  barrier: { name: Shared.OBJECT.BARRIER, option: "Quick-pass" },
  stations: { bowl: { name: "Singing Bowl", option: "Sing-crystal" }, pump: { name: "Water Pump", option: "Fill-from" }, range: { name: "Range", option: "Cook" } },
  armour: Items.ARMOUR_COST,
  attune: 50,
  components: Items.WEAPON_COMPONENT,
  potion: { vial: 10, dust: Items.DUST_PER_POTION },
  // The floor inside the walls of the middle room, and the Hunllef on it.
  floor: { from: Hunllef.ARENA.min, size: Hunllef.ARENA.size, body: Hunllef.SIZE },
  turns: { [Hunllef.ANIMATION.TO_MAGIC]: "magic", [Hunllef.ANIMATION.TO_RANGED]: "ranged" },
  opens: "ranged",
  weapons: { bow: { style: "ranged", speed: 5, reach: 10 }, staff: { style: "magic", speed: STAFF.SPEED, reach: STAFF.RANGE }, halberd: { style: "melee", speed: 4, reach: 2 } },
  run: facts("regular"),
};

module.exports = { bossFight };
