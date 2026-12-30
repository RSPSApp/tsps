"use strict";

/** What a player knows of Mage Arena I, for sdk.data.server.bossFight("Mage Arena"): who gives the duel, where it is fought, and what the chamber behind the pool gives. */

const MageArenaI = require("./MageArenaI.MageArena");
const { CHAMBER_LANDING } = require("./Levers.MageArena");
const { STATUES } = require("./Statues.MageArena");

/** The statue chamber, from the pool to the statues. */
const CHAMBER = { minX: 2494, maxX: 2522, minY: 4682, maxY: 4727, z: 0 };

function bossFight(core) {
  const { ARENA, BANK_RETURN, FORMS, PROGRESS_VARP, STAGES, REQUIRED_MAGIC } = MageArenaI;
  const itemName = (id) => core.CacheDefinitions.getItem(id).name;
  const { levels: [z], ...duel } = ARENA;
  return {
    npc: "Mage Arena",
    skill: { name: "magic", level: REQUIRED_MAGIC },
    progress: { varp: PROGRESS_VARP, ...STAGES },
    // He is asked downstairs, and it is this talk that starts the duel.
    host: { npc: "Kolodion", option: "Talk-to", tile: BANK_RETURN, answers: ["Can I fight here?", "Yes indeedy.", "Okay, let's fight."] },
    duel: { ...duel, z },
    // Every form casts the god spells and is hurt by magic alone.
    attack: "magic",
    forms: FORMS.map(({ id }) => core.NpcIdentifiers[id]),
    pool: { object: "Sparkling pool", option: "Step-into" },
    chamber: CHAMBER,
    statues: Object.values(STATUES).map(({ name, capeId, x, y }) => ({ god: name.toLowerCase(), object: `Statue of ${name}`, option: "Pray-at", tile: [x, y, 0], cape: itemName(capeId), staff: itemName(core.ItemIdentifiers[`${name.toUpperCase()}_STAFF`]) })),
    // The guardian walks about where the pool lets a player out, well short of the statues.
    guardian: { npc: "Chamber guardian", option: "Talk-to", tile: [...CHAMBER_LANDING, 0] },
  };
}

module.exports = { bossFight };
