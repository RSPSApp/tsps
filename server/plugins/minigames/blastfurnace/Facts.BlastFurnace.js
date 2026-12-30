"use strict";

/** What a player knows of the Blast Furnace, for sdk.data.server.bossFight("Blast Furnace"): its room, what it charges, and each bar as what goes on the belt for it. */

const Furnace = require("./Furnace.BlastFurnace");
const { ROOM } = require("./Machinery.BlastFurnace");

function bossFight(core) {
  const itemName = (id) => core.CacheDefinitions.getItem(id).name;
  const ores = new Map(Furnace.oresOf(core).map((ore) => [ore.item, ore]));
  const onBelt = ([id, each]) => ({ name: itemName(id), varbit: ores.get(id).varbit, each });
  return {
    npc: "Blast Furnace",
    room: { minX: ROOM.minX, maxX: ROOM.maxX, minY: ROOM.minY, maxY: ROOM.maxY, z: 0 },
    // Beside the bar dispenser: where a smith waits for the bars.
    dispenser: { object: "Bar dispenser", at: [Furnace.BAR_DISPENSER_TILE[0], Furnace.BAR_DISPENSER_TILE[1] - 1, 0], varbit: Furnace.VARBIT_DISPENSER, cool: Furnace.DISPENSER_COOL },
    belt: { object: "Conveyor belt", option: "Put-ore-on" },
    coffer: { object: "Coffer", option: "Use", answer: "Deposit coins.", varbit: Furnace.VARBIT_COFFER, perTick: Furnace.COFFER_PER_TICK },
    foreman: { name: "Blast Furnace Foreman", option: "Pay", fee: Furnace.FOREMAN_FEE, freeAt: Furnace.FREE_SMITHING_LEVEL },
    // The pot takes so many ores that make bars, and so many of what is mixed in.
    limits: { ore: Furnace.PRIMARY_LIMIT, mix: Furnace.SECONDARY_LIMIT },
    // One ore a bar, with coal or tin mixed in: lead and cupronickel, which take several, are left out.
    bars: Furnace.barsOf(core).flatMap(({ barId, level, varbit, ingredients }) => {
      const main = ingredients.filter(([id]) => ores.get(id).primary);
      const mix = ingredients.find(([id]) => !ores.get(id).primary);
      return main.length === 1 && main[0][1] === 1 ? [{ name: itemName(barId), level, varbit, ore: onBelt(main[0]), mix: mix ? onBelt(mix) : null }] : [];
    }).sort((a, b) => a.level - b.level),
  };
}

module.exports = { bossFight };
