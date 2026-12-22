/**
 * The sound a 0 makes on a player, by what they wear (data/block-sounds.json, docs/block-sounds.md).
 * The shield decides; a defender, a book or an empty hand leaves it to the body armour. The data was
 * checked against every recorded zero hit whose worn items are known (docs/block-sounds.md has the count).
 */
const DATA = require("./data/block-sounds.json");

const BODY = "body";
const tables = { shield: compile(DATA.shield), body: compile(DATA.body) };

function compile({ recorded, rules }) {
  return {
    byName: new Map(recorded.map((row) => [row.name, row.sounds])),
    rules: rules.map((rule) => ({ pattern: rule.name ? new RegExp(rule.name) : null, sounds: rule.sounds })),
  };
}

/** The sound set for a worn item's name: its recorded row, else the first rule that matches, else the default. */
function setFor(table, name) {
  // A locked item is the same item: the locked Avernic defender is recorded like the plain one.
  const plain = name.replace(/ \(l\)$/, "");
  const found = table.byName.get(name) ?? table.byName.get(plain)
    ?? table.rules.find((rule) => !rule.pattern || rule.pattern.test(plain))?.sounds;
  return found === undefined || found === "default" ? DATA.default : found;
}

/** The ids one of which plays for a 0 on someone holding `shieldName` and wearing `bodyName` (null: nothing). */
function blockSoundIds(shieldName, bodyName) {
  let set = shieldName ? setFor(tables.shield, shieldName) : BODY;
  if (set === BODY) set = bodyName ? setFor(tables.body, bodyName) : DATA.default;
  return DATA.sounds[set];
}

/** The ids one of which plays for a 0 on this player, by what they wear now. */
function blockSoundIdsFor(core, player) {
  const wornName = (slot) => {
    const id = player.getEquipment().get(slot)?.getId?.() ?? -1;
    return id > 0 ? core.ItemDefinition.forId(id)?.getName?.() ?? null : null;
  };
  return blockSoundIds(wornName(core.Equipment.SHIELD_SLOT), wornName(core.Equipment.BODY_SLOT));
}

module.exports = { blockSoundIds, blockSoundIdsFor };
