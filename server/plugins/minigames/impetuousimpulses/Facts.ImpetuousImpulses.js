"use strict";

/** What a player knows of Puro-Puro, for sdk.data.server.bossFight("Impetuous Impulses"): the maze, its implings and Elnock's Exchange. */

const Entry = require("./Entry.ImpetuousImpulses");
const Elnock = require("./Elnock.ImpetuousImpulses");
const Roaming = require("./Roaming.ImpetuousImpulses");
const Hunter = require("../../skills/hunter/Data.Hunter");

function bossFight(core) {
  const { getItem, getNpc } = core.CacheDefinitions;
  const itemName = (id) => getItem.call(core.CacheDefinitions, id).name;
  const counted = ([id, amount]) => ({ item: itemName(id), amount });
  const [minX, maxX, minY, maxY] = Roaming.MAZE_BOUNDS;
  const [x, y, z] = Entry.DEFAULT_FIELD;
  return {
    npc: "Impetuous Impulses",
    level: Entry.HUNTER_LEVEL,
    // Zanaris: its bank, and beside the crop circle.
    bank: [2383, 4458, 0],
    circle: { object: "Centre of crop circle", option: "Enter", tile: [x, y, z], beside: [x, y + 1, z] },
    maze: { minX, maxX, minY, maxY, z: 0 },
    wayOut: { object: "Portal", option: "Exit" },
    wheat: { object: "Magical wheat", option: "Push-through" },
    jar: itemName(core.ItemIdentifiers.IMPLING_JAR),
    // The shed in Lumbridge's swamp leads to Zanaris for who wields one of these.
    zanaris: { box: { minX: 2368, maxX: 2495, minY: 4352, maxY: 4479, z: 0 }, staffs: [core.ItemIdentifiers.DRAMEN_STAFF, core.ItemIdentifiers.LUNAR_STAFF].map(itemName) },
    net: { plain: itemName(core.ItemIdentifiers.INSECT_NET), magic: itemName(core.ItemIdentifiers.MAGIC_INSECT_NET) },
    catch: "Catch",
    // Commonest first; the level is for a catch with a net.
    implings: Hunter.build(core).implings.map(({ npcs, level, jar }) => ({ name: getNpc.call(core.CacheDefinitions, npcs[0]).name, level, jar: itemName(jar) })),
    trader: { npc: getNpc.call(core.CacheDefinitions, Elnock.ELNOCK_NPC_ID).name, option: "Trade", tile: [2587, 4315, 0] },
    exchange: {
      group: Elnock.EXCHANGE_INTERFACE, offers: Elnock.SHOP_FRAME_UID, confirm: Elnock.CONFIRM_UID, confirmSlot: 9, chosenVarbit: Elnock.SELECTED_VARBIT,
      list: Elnock.offers(core).map(({ slot, pay, give }) => ({ slot, pay: pay?.map(counted) ?? null, give: counted(give) })),
    },
  };
}

module.exports = { bossFight };
