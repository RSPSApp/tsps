/**
 * Broken equipment repair recipes from data/smithing.json (Wiki: Broken zombie axe).
 * Uses Smithing's shared cancellable timeline. The Wiki gives eight ticks; the repeated
 * human_smithing animation and refusal wording have no packet capture yet.
 */
const Core = require("./Core.Smithing");
const Data = require("./Data.Smithing");
const Common = require("./Common.Smithing");
const Sessions = require("./Sessions.Smithing");

function recipeFor(itemId) {
  return Data.repairs().find(recipe => recipe.inputId === itemId);
}

function allowed(player, recipe, object, item, teleportSerial) {
  if (recipe.members && !Core.WorldDefinition.isMembersWorld()) {
    Common.messageBox(player, "You need to be on a members' world to do that.");
    return false;
  }
  if (Common.smithingLevel(player) < recipe.level) {
    Common.messageBox(player, `You need a Smithing level of ${recipe.level} to repair this item.`);
    return false;
  }
  if (!Common.hasHammer(player)) {
    Common.messageBox(player, "You need a hammer to repair this item.");
    return false;
  }
  if (!item || item.getId() !== recipe.inputId || item.getAmount() !== 1
      || !player.getInventory().getItems().includes(item)) return false;
  if (Common.restricted(item)) {
    Common.messageBox(player, Common.PRESET_TEXT);
    return false;
  }
  if (!object || !player.getLocation().isWithinDistance(object.getLocation(), 3)
      || player.getTeleportSerial() !== teleportSerial) return false;
  const access = { player, object, denied: false };
  Core.api.emitCustomEvent("smithing:anvil-access", access);
  return !access.denied;
}

function useOnAnvil(event) {
  const recipe = recipeFor(event.itemId);
  if (!recipe || event.handled) return false;
  event.handled = true;
  const { player, object } = event;
  const inventory = player.getInventory();
  const slot = event.slot ?? event.itemSlot;
  const item = event.item ?? (Number.isInteger(slot) ? inventory.get(slot)
    : inventory.getItems().find(item => item.getId() === recipe.inputId));
  const serial = player.getTeleportSerial();
  if (!allowed(player, recipe, object, item, serial)) return true;
  const animate = () => {
    if (!allowed(player, recipe, object, item, serial)) return false;
    player.performAnimation(Common.hammering());
    return true;
  };
  Sessions.timeline(player, "equipment-repair", [
    { at: 0, run: animate },
    { at: recipe.ticks / 2, run: animate },
    { at: recipe.ticks, run: () => {
      if (!allowed(player, recipe, object, item, serial)) return false;
      const currentSlot = inventory.getItems().indexOf(item);
      // Replacing the exact consumed instance needs no spare slot and cannot turn a preset into tradeable gear.
      inventory.setItem(currentSlot, new Core.Item(recipe.outputId, 1));
      inventory.refreshItems();
      player.getSkillManager().addExperiences(Core.Skill.SMITHING, recipe.xp);
      Common.produced(player, Core.Skill.SMITHING, recipe.outputId, 1, recipe.xp, "equipment-repair");
      Core.api.emitCustomEvent("smithing:success", { player, skill: Core.Skill.SMITHING, itemId: recipe.outputId });
      return true;
    } },
  ]);
  return true;
}

function inspect({ player, itemId, item }) {
  const recipe = recipeFor(item?.getId?.() ?? itemId);
  if (!recipe) return false;
  Common.messageBox(player, Common.smithingLevel(player) >= recipe.level ? recipe.inspectReady : recipe.inspectBelowLevel);
  return true;
}

module.exports = function attach(api) {
  for (const recipe of Data.repairs()) api.onItemAction(recipe.name, { Inspect: inspect });
};
Object.assign(module.exports, { useOnAnvil });
