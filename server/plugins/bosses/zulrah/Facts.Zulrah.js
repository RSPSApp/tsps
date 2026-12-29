"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const { ANIM, FORM_ID, PROJECTILE, TAIL } = require("./Fight.Zulrah");
const { CLOSING, OPENING, ROTATIONS } = require("./Rotations.Zulrah");
const { NPC, OBJECT, PIER, PLAYER_START, POSITION, SCROLL, SHRINE, ZUL_ANDRA } = require("./Shared.Zulrah");

/** A venom cloud covers so many tiles each way from the one it is thrown at, its south-west one. */
const CLOUD_TILES = 3;

/** One phase of a rotation as a player knows it: which form, where, the tiles its clouds are thrown at, and the style it starts with where it takes turns. */
function phaseOf({ at, form, steps }) {
  const { x, y } = POSITION[at].spawn;
  const clouds = steps.filter(([kind]) => kind === "clouds").flatMap(([, [x1, y1, x2, y2]]) => [{ x: x1 - 1, y: y1 - 1 }, { x: x2 - 1, y: y2 - 1 }]);
  const turns = steps.find(([kind]) => kind === "jad")?.[1];
  return { form: FORM_ID[form], at: { x, y }, clouds, ...(turns && { turns }) };
}

function bossFight() {
  const swing = (anim) => ({ shape: "under", length: 1, landsAfter: TAIL.strikeTicks[anim] });
  // They pile up, and one hit kills them.
  const helpers = [NPC.SNAKELING_MELEE, NPC.SNAKELING_MAGIC];
  const tile = ({ x, y, z }) => [x, y, z];
  return {
    npc: NPC.GREEN,
    restingStyle: "ranged",
    bank: Banks.LLETYA,
    names: [NPC.GREEN],
    // Each form is another NPC. It can die in any of them. The green one keeps to Ranged until, in some phases, it takes turns with Magic;
    // the blue one mixes in Ranged by chance.
    forms: {
      [NPC.GREEN]: { style: "magic", uses: "ranged", takesTurns: true, helpers, last: true },
      [NPC.RED]: { style: "magic", uses: null, steady: true, helpers, last: true },
      [NPC.BLUE]: { style: "ranged", uses: "magic", steady: true, helpers, last: true },
    },
    // Its hits are rolled with the prayer that is up as it attacks.
    atOnce: true,
    projectiles: {
      [PROJECTILE.ranged.id]: { style: "ranged" },
      [PROJECTILE.magic.id]: { style: "magic" },
      [PROJECTILE.clouds[0].id]: { wide: CLOUD_TILES },
    },
    animations: { [ANIM.TAIL_LEFT]: swing(ANIM.TAIL_LEFT), [ANIM.TAIL_RIGHT]: swing(ANIM.TAIL_RIGHT) },
    phases: { opening: phaseOf(OPENING), orders: ROTATIONS.map((phases) => phases.map(phaseOf)), closing: phaseOf(CLOSING), rises: ANIM.RISE, dives: ANIM.DIVE, cloudTiles: CLOUD_TILES },
    pools: [OBJECT.VENOM_CLOUD],
    poolTiles: CLOUD_TILES,
    poolsMild: true,
    lair: { ...SHRINE, z: 0 },
    centre: tile(PLAYER_START),
    oneKill: true,
    entrance: { object: OBJECT.BOAT, options: { private: "Quick-Board" }, tile: tile(PIER) },
    // The scroll that lies there after a kill; before that only one of the player's own leads away.
    exit: { object: OBJECT.TELEPORT, option: "Read", confirm: "Yes." },
    teleport: { item: SCROLL, option: "Teleport", tile: tile(ZUL_ANDRA) },
  };
}

module.exports = { bossFight };
