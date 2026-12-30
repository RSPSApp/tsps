"use strict";

/** The three lairs' fights as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const Common = require("./Common.WildernessBosses");
const { TRAP_LOC } = require("./Traps.WildernessBosses");
const { FACTS: BEAR } = require("./Bears.WildernessBosses");
const { FACTS: SPIDER } = require("./Spiders.WildernessBosses");
const { FACTS: VETION } = require("./Vetion.WildernessBosses");

/** Where a player stands to fight: the open floor of each lair, without the passage to its way out. */
const FLOOR = Object.freeze({
  callisto: [3351, 10317, 3367, 10336],
  vetion: [3287, 10195, 3303, 10209],
  venenatis: [3415, 10195, 3431, 10213],
});

/** What every lair shares: the way in asks for the entry fee, the way out leads to the Escape Caves. */
function lairFacts(key, enter, centre) {
  const { box, plane, entrance, exit } = Common.LAIR_BY_KEY.get(key);
  const area = ([minX, minY, maxX, maxY]) => ({ minX, minY, maxX, maxY, z: plane });
  return {
    lair: area(box),
    floor: area(FLOOR[key]),
    centre: [...centre, plane],
    entrance: { object: entrance.id, options: { public: enter }, tile: entrance.stand, confirm: "Yes." },
    exit: { object: exit.id, option: "Exit", tile: [exit.at[0], exit.at[1] + 1, plane] },
  };
}

const bossFight = () => [
  {
    npc: 6609,
    restingStyle: "ranged",
    bank: Banks.FEROX_ENCLAVE,
    ...lairFacts("callisto", "Enter", [3358, 10327]),
    fromAfar: "ranged",
    // Hand to hand it hits through a prayer: it is kept walking.
    forms: { 6609: { style: "ranged", uses: "ranged", kite: 8, swings: BEAR.swings, frozenBy: BEAR.frozenBy, last: true } },
    projectiles: {
      [BEAR.crescent]: { style: "ranged", hits: BEAR.rangedMax },
      [BEAR.orb]: { style: "magic", hits: BEAR.rangedMax + 1 },
    },
    pools: [TRAP_LOC],
  },
  {
    npc: 6610,
    restingStyle: "melee",
    bank: Banks.FEROX_ENCLAVE,
    ...lairFacts("venenatis", "Enter", [3423, 10204]),
    // Next to a player it bites; from afar it is so many spits, then as many webs. Its hits are rolled with the prayer that is up as it attacks.
    atOnce: true,
    fromAfar: "ranged",
    forms: { 6610: { style: "melee", uses: "melee", helpers: [SPIDER.spiderling], last: true } },
    projectiles: {
      [SPIDER.spit]: { style: "ranged" },
      [SPIDER.shot]: { style: "magic" },
      [SPIDER.web]: { area: SPIDER.webReach, landsAfter: SPIDER.webLandsAfter },
    },
    pools: SPIDER.webs,
  },
  {
    npc: 6611,
    restingStyle: "melee",
    bank: Banks.FEROX_ENCLAVE,
    ...lairFacts("vetion", "Jump-Down", [3295, 10204]),
    names: [6611],
    // Half dead in each form he calls hounds, and takes nothing while they live.
    forms: {
      6611: { style: "melee", uses: null, steady: true, helpers: VETION.hounds },
      6612: { style: "melee", uses: null, steady: true, helpers: VETION.hounds, last: true },
    },
    projectiles: {},
    fallingGraphics: {
      ...Object.fromEntries(VETION.bolts.map((id) => [id, { area: 1, landsAfter: VETION.landsAfter }])),
      [VETION.shadow]: { area: 0, landsAfter: VETION.landsAfter },
    },
  },
].map((fight) => ({ minions: [], fallingGraphics: {}, ...fight }));

module.exports = { bossFight };
