/**
 * "Clean" on a grimy herb (rsprox captures, normal worlds): the herb is swapped for its clean
 * one in the same slot, with one of four cleaning sounds and the spam-filtered message naming the
 * grimy herb. There is no delay: several clicks in one tick each clean a herb.
 */
const Common = require("./Common.Herblore");

/** The four herb cleaning sounds; live plays one at random each time. */
const CLEAN_SOUNDS = [3920, 3921, 3922, 3923];

function clean(event) {
  const { player, itemId, slot } = event;
  const herb = Common.herbFor(itemId);
  if (!herb) return false;
  if (!Common.canUseHerblore(player)) return true;
  const name = Common.core.ItemDefinition.forId(itemId).getName();
  if (Common.level(player) < herb.level) {
    player.sendMessage(`You need level ${herb.level} Herblore to clean the ${name}.`);
    return true;
  }
  const inventory = player.getInventory();
  const clicked = inventory.getItems()[slot];
  if (clicked?.getId() !== itemId) return true;
  // A clean herb is a plain, tradeable item: a preset or untradeable grimy herb is not cleaned into one.
  if (Common.restricted(clicked)) {
    player.sendMessage(Common.PRESET_REFUSAL);
    return true;
  }
  // Content may clean every herb of the kind in one click ("skills:actions-per-cycle", a league relic's all at once).
  const actions = Common.actionsPerCycle(player, "clean");
  const slots = [slot, ...inventory.getItems().map((item, index) => (index !== slot && item?.getId() === itemId && !Common.restricted(item) ? index : -1)).filter((index) => index >= 0)];
  for (const at of slots.slice(0, actions)) {
    inventory.setItem(at, new Common.core.Item(herb.cleanId, 1));
    Common.addXp(player, herb.xp);
    Common.api.emitCustomEvent("skills:produced", { player, skill: Common.core.Skill.HERBLORE, itemId: herb.cleanId, amount: 1, xp: herb.xp, kind: "clean" });
  }
  inventory.refreshItems();
  Common.sound(player, CLEAN_SOUNDS[Math.floor(Math.random() * CLEAN_SOUNDS.length)]);
  Common.spam(player, `You clean the ${name}.`);
  return true;
}

module.exports = function attachCleaning(api) {
  api.onItemFirstAction(clean);
};
