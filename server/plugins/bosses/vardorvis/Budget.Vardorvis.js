/**
 * What the player brought, in coins, for Budget Cutter ("Kill Vardorvis with gear worth 2m or less
 * in total."). The rule is the Wiki's (Budget Cutter, revision 15375744): worn equipment and
 * inventory together, food and potions included, a rune pouch's runes left out. An untradeable item
 * counts at its own value; a Slayer helmet or an imbued item at what its parts are worth.
 */
const Common = require("./Common.Vardorvis");
/** `{ id: { components: [[item id, quantity]] } }`; docs/gravestones.md says where they come from. */
const COMPONENTS = require("../../../data/definitions/untradeable-components.json");

const LIMIT = 2000000;
/** A Slayer helmet of any look, or an imbued item: "(i)", "(ei)" or, with recoils in it, "(ri)". */
const WORTH_ITS_PARTS = /slayer helmet|\([er]?i\)$/i;
const FACE_VALUE = new Map([["Coins", 1], ["Platinum token", 1000]]);

function worth(id, seen = new Set()) {
  let definition = Common.core.ItemDefinition.forId(id);
  if (definition.isNoted()) definition = Common.core.ItemDefinition.forId(definition.unNote());
  const name = definition.getName();
  if (FACE_VALUE.has(name)) return FACE_VALUE.get(name);
  if (definition.isTradeable()) return definition.getGuidePrice();
  const own = Math.max(0, definition.getValue());
  const parts = WORTH_ITS_PARTS.test(name) || seen.size > 0 ? COMPONENTS[definition.getId()]?.components ?? [] : [];
  if (parts.length === 0 || seen.has(definition.getId())) return own;
  const within = new Set(seen).add(definition.getId());
  return parts.reduce((sum, [part, quantity]) => sum + worth(part, within) * quantity, 0);
}

/** Everything the player wears and carries. */
function carried(player) {
  return [...player.getEquipment().getItems(), ...player.getInventory().getItems()]
    .filter((item) => item && item.getId() > 0 && item.getAmount() > 0)
    .reduce((sum, item) => sum + worth(item.getId()) * item.getAmount(), 0);
}

const withinBudget = (player) => carried(player) <= LIMIT;

module.exports = { worth, carried, withinBudget };
