"use strict";

const { NpcIdentifiers } = require("../../../src/main/typescript/elvarg/util/NpcIdentifiers");
const { ItemIdentifiers } = require("../../../src/main/typescript/elvarg/util/ItemIdentifiers");

/**
 * Stage -> colour -> npc/item ids. The Wiki infoboxes list the kitten, adult, overgrown,
 * wily and lazy cat NPCs/items in the same colour order, so the parallel order is the mapping.
 */
const CAT_STAGES = {
  kitten: { npcs: [5591, 5592, 5593, 5594, 5595, 5596], items: [1555, 1556, 1557, 1558, 1559, 1560] },
  cat: { npcs: [1619, 1620, 1621, 1622, 1623, 1624], items: [1561, 1562, 1563, 1564, 1565, 1566] },
  overgrown: { npcs: [5598, 5599, 5600, 5601, 5602, 5603], items: [1567, 1568, 1569, 1570, 1571, 1572] },
  hellkitten: { npcs: [5597], items: [7583] },
  hellcat: { npcs: [1625], items: [7582] },
  overgrown_hellcat: { npcs: [5604], items: [7581] },
  wily: {
    npcs: [NpcIdentifiers.WILY_CAT_2, NpcIdentifiers.WILY_CAT, NpcIdentifiers.WILY_CAT_3, NpcIdentifiers.WILY_CAT_4, NpcIdentifiers.WILY_CAT_5, NpcIdentifiers.WILY_CAT_6],
    items: [ItemIdentifiers.WILY_CAT_2, ItemIdentifiers.WILY_CAT, ItemIdentifiers.WILY_CAT_3, ItemIdentifiers.WILY_CAT_4, ItemIdentifiers.WILY_CAT_5, ItemIdentifiers.WILY_CAT_6],
  },
  lazy: {
    npcs: [NpcIdentifiers.LAZY_CAT_2, NpcIdentifiers.LAZY_CAT, NpcIdentifiers.LAZY_CAT_3, NpcIdentifiers.LAZY_CAT_4, NpcIdentifiers.LAZY_CAT_5, NpcIdentifiers.LAZY_CAT_6],
    items: [ItemIdentifiers.LAZY_CAT_2, ItemIdentifiers.LAZY_CAT, ItemIdentifiers.LAZY_CAT_3, ItemIdentifiers.LAZY_CAT_4, ItemIdentifiers.LAZY_CAT_5, ItemIdentifiers.LAZY_CAT_6],
  },
  wily_hellcat: { npcs: [NpcIdentifiers.WILY_HELLCAT], items: [ItemIdentifiers.WILY_HELLCAT] },
  lazy_hellcat: { npcs: [NpcIdentifiers.LAZY_HELLCAT], items: [ItemIdentifiers.LAZY_HELL_CAT] },
};

module.exports = { CAT_STAGES };
