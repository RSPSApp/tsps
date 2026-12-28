// A player held in one of The Eyes of Glouphrie's scenes tries to leave by a Varrock tablet and by Varrock Teleport, with real packets.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");

const TILE = [3213, 3424]; // Varrock Teleport lands around here
const inVarrock = (player) => Math.abs(player.getLocation().getX() - TILE[0]) < 12 && Math.abs(player.getLocation().getY() - TILE[1]) < 12;

function supply(f) {
  const { Item, ItemIdentifiers: I, Skill } = h.core;
  for (const [id, amount] of [[I.VARROCK_TELEPORT, 1], [I.LAW_RUNE, 1], [I.AIR_RUNE, 3], [I.FIRE_RUNE, 1]]) f.player.getInventory().add(new Item(id, amount), false);
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.MAGIC, 99, false);
}
const ATTEMPTS = {
  tablet: (f) => {
    const itemId = h.core.ItemIdentifiers.VARROCK_TELEPORT;
    return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), option: "Break", optionIndex: 1 }]);
  },
  spell: (f) => {
    const { widgetId } = h.core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
  },
};

/** Neither takes the player away or costs anything; `tick(f)` runs one tick of the scene. */
async function refusesTeleports(f, tick) {
  supply(f);
  const { ItemIdentifiers: I } = h.core;
  for (const [name, attempt] of Object.entries(ATTEMPTS)) {
    await attempt(f);
    for (let i = 0; i < 6; i++) tick(f);
    assert.equal(inVarrock(f.player), false, `the ${name} is refused`);
    assert.deepEqual([I.VARROCK_TELEPORT, I.LAW_RUNE].map((id) => f.player.getInventory().getAmount(id)), [1, 1], `the ${name} costs nothing`);
  }
}

/** The same packets outside a scene do teleport. */
async function teleportsOutside(f, tick) {
  for (const [name, attempt] of Object.entries(ATTEMPTS)) {
    const from = f.player.getLocation().clone();
    supply(f);
    await attempt(f);
    for (let i = 0; i < 10; i++) tick(f);
    assert.equal(inVarrock(f.player), true, `the ${name} works outside a scene`);
    f.player.moveTo(from);
    for (let i = 0; i < 10; i++) tick(f);
  }
}

module.exports = { refusesTeleports, teleportsOutside };
