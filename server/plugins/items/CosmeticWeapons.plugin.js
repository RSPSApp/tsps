/**
 * Cosmetic weapons: a weapon with an ornament kit, a dye or a paint (plugins/items/data/ornament-kits.json) is its plain
 * weapon with another look (Wiki, Ornament kit: "purely cosmetic"). Each one stands in for its plain weapon in the tables
 * keyed by weapon id (ItemAliases): the special attack and its cost, the ranged weapon and the weapon profile. An id that has
 * an entry of its own there keeps it, so a new kit needs only its row in the JSON.
 */
const { kits } = require("./data/ornament-kits.json");

/** [cosmetic id, plain id] for every weapon in the kit table, its worn id included. */
function cosmeticWeapons(core) {
  return kits.flatMap(({ base, result, worn }) => [result, worn].filter((id) => id > 0).map((id) => [id, base]))
    .filter(([id]) => core.CacheDefinitions.getItem(id)?.wearPos === core.Equipment.WEAPON_SLOT);
}

module.exports = {
  name: "CosmeticWeapons",
  description: "Weapons with an ornament kit, dye or paint fight as their plain weapon does: the same special attack, cost and weapon profile.",
  register({ core }) {
    for (const [id, base] of cosmeticWeapons(core)) {
      if (core.ItemAliases.baseOf(id) === null) core.ItemAliases.register(id, base);
    }
  },
  _test: { cosmeticWeapons },
};
