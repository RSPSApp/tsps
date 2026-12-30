"use strict";

/** The three fights as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const DATA = require("../data/moons-of-peril.json");
const Banks = require("../Banks.Bosses");

const { moons, glyphs, threatCircle, specials, varbits, chest } = DATA;
const { jaguars, freeze, storm, clones, rays } = specials;
/** The 5x5 every Moon covers. */
const SIZE = 5;

const at = (moon, [dx, dy]) => ({ x: moons[moon].tile[0] + dx, y: moons[moon].tile[1] + dy });

/** Where to stand before each Moon's statue, in the room before its arena. */
const STATUES = { blood: [1414, 9632, 0], blue: [1440, 9656, 0], eclipse: [1464, 9632, 0] };
/** What each Moon's melee armour is weakest to is the account's weapon to choose; what each one does besides its blows is here. */
const OWN = {
  blood: {
    // Each strikes the tiles before it; the one by the lit glyph gives back the blood it took.
    jaguars: { npc: jaguars.npc, marks: jaguars.glowNpcs, strikes: jaguars.jaguars.flatMap(({ front }) => front.map((tile) => at("blood", tile))) },
  },
  blue: {
    // The weapon is in the block the focus names: punched out of it before it bursts.
    ice: { blocks: freeze.blocks.map(({ npc, tile }) => ({ ...at("blue", tile), npc })), focus: varbits.focus, frozen: varbits.wearPrevent, size: 2 },
    storms: storm.npc,
    // Out, each heals it until it is lit again.
    braziers: [
      { ...at("blue", [-13, 1]), object: storm.braziers.left, out: varbits.brazierLeft },
      { ...at("blue", [15, 1]), object: storm.braziers.right, out: varbits.brazierRight },
    ],
  },
  eclipse: {
    // Each strikes so many ticks after it rises, unless the player has turned to it by then.
    clones: { npc: clones.npc, strikesAfter: clones.attackAfter },
    // Walks round the Moon; what it stands before is spared. Nobody gets nearer to the Moon than its ring while it does.
    shield: { npc: rays.shield, size: 2, ring: { from: at("eclipse", rays.blockerTile), size: 9 } },
  },
};

const rooms = Object.keys(STATUES).map((moon) => {
  const { name, area: [minX, maxX, minY, maxY], tile, deadVarbit } = moons[moon];
  const lair = { minX, maxX, minY, maxY, z: tile[2] };
  return {
    npc: name,
    lair,
    floor: lair,
    centre: [tile[0] + 2, tile[1] + 2, tile[2]],
    // Subdued it stays, for this player, until the chest is opened.
    beaten: deadVarbit,
    moon: { corner: at(moon, [0, 0]), size: SIZE, ...OWN[moon] },
    entrance: { tile: STATUES[moon] },
    exit: {},
  };
});

const bossFight = {
  npc: moons.blood.name,
  restingStyle: "melee",
  size: SIZE,
  bank: Banks.CAM_TORUM,
  lair: rooms[0].lair,
  rooms,
  // Stand on the lit one (its south-west tile) or burn.
  glyphs: { npc: threatCircle.npc, size: 2, places: glyphs.length },
  pools: [jaguars.pool],
  fallingGraphics: { [freeze.waveSpots[0]]: { area: 0, landsAfter: freeze.strikeTicks } },
  entrance: { object: "Statue", options: { public: "Use" }, tile: STATUES.blood, confirm: DATA.entry.options[1] },
  exit: { object: "Stairs", option: "Quick-escape" },
  // One chest for however many of them are down: all three make it worth the most.
  prize: { object: chest.loc, option: "Claim", tile: [1512, 9577, 0], takeAll: (chest.interface << 16) | chest.components.bankAll },
};

module.exports = { bossFight };
