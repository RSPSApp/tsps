/**
 * Obor (https://oldschool.runescape.wiki/w/Obor) and Bryophyta
 * (https://oldschool.runescape.wiki/w/Bryophyta), from plugins/bosses/data/giant-boss-lairs.json:
 * their key-locked lairs, fights and chests, and their giant bones, as captured. Each lives in
 * ./giantlairs/. See docs/edgeville-dungeon.md.
 */
const Banks = require("./Banks.Bosses");
const Lairs = require("./giantlairs/Common.GiantLairs");

function describeEncounters({ npcIds }) {
  for (const lair of Lairs.lairs) npcIds.add(lair.boss);
}

/** What the fights need beyond the lairs' shared doors and chests, by lair. */
const FIGHTS = {
  obor: ({ obor, lairs }) => ({
    restingStyle: "melee",
    bank: Banks.EDGEVILLE,
    arena: { ...lairs.obor.area, maxY: obor.pitBottomY, z: 0, way: { object: obor.pitRocks, option: "Climb" } },
  }),
  bryophyta: ({ bryophyta }) => ({
    restingStyle: "melee",
    bank: Banks.VARROCK_EAST,
    minions: [bryophyta.growthling],
    minionWeapon: "axe",
    projectiles: { [bryophyta.projectile.id]: { style: "magic" } },
  }),
};

/** The fights' facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFights = () => Lairs.lairs.map((lair) => ({
  npc: lair.boss,
  lair: { ...lair.area, z: 0 },
  entrance: { object: lair.gates[0], tile: [lair.outside.x, lair.outside.y, lair.outside.z], options: { public: "Open" }, confirm: lair.enter.yes },
  exit: { object: lair.exits[0], option: "Quick-exit" },
  calledBy: { object: lair.chest.closed, option: "Open" },
  ...FIGHTS[lair.slug](Lairs.data),
}));

module.exports = {
  get bossFight() { return bossFights(); },
  name: "GiantLairs",
  description: "Obor and Bryophyta: their key-locked lairs, fights, chests and giant bones.",
  register(api) {
    Lairs.init(api);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    require("./giantlairs/Lair.GiantLairs")(api);
    require("./giantlairs/Obor.GiantLairs")(api);
    require("./giantlairs/Bryophyta.GiantLairs")(api);
    require("./giantlairs/CombatAchievements.GiantLairs")(api);
  },
};
