"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const { PLACES } = require("./Encounter.KalphiteQueen");

/** Before her nest, where she is in view. */
const CENTRE = [3480, 9494, 0];

function bossFight({ NpcIdentifiers }) {
  const { KALPHITE_QUEEN_2: crawling, KALPHITE_QUEEN_3: airborne } = NpcIdentifiers;
  return {
    npc: crawling,
    restingStyle: "melee",
    bank: Banks.SHANTAY_PASS,
    names: [crawling],
    // Her shell turns arrows and spells, her wings blows (Wiki: Kalphite Queen). The prayer that counts is the one up as she attacks, and her
    // style is chance: against magic all along, as it always hits and armour turns most of her blows (Wiki, Strategies).
    forms: {
      [crawling]: { style: "melee", uses: "magic" },
      [airborne]: { style: "ranged", uses: "magic", last: true },
    },
    lair: PLACES.chamber,
    centre: CENTRE,
    // Down the tunnel at the end of the hive, by a rope the player brings.
    entrance: { tile: [...PLACES.tunnel], inside: [...PLACES.bottom] },
    exit: { object: "Rope", option: "Climb-up", tile: [...PLACES.bottom] },
  };
}

module.exports = { bossFight };
