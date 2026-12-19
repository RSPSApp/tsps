/**
 * Broken equipment repair recipes from data/smithing.json (Wiki: Broken zombie axe).
 * Recording 232/03227: confirm, hammer at +0/+4, sounds at +6, result at +8.
 * Ordinary walk clicks are ignored during repair; lifecycle interruptions still cancel.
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
    Common.messageBox(player, recipe.noHammer);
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
  let answered = false;
  const dialogue = new Core.OptionDialogue(0, {
    executeOption(option) {
      if (answered) return;
      answered = true;
      player.getPacketSender().sendInterfaceRemoval();
      if (Number(option) !== 1 || !player.isRegistered() || player.getHitpoints() <= 0
          || !allowed(player, recipe, object, item, serial)) return;
      startRepair(player, recipe, object, item, serial);
    },
  }, "Yes.", "No.").setTitle(recipe.confirm);
  player.getDialogueManager().startDialogues(new Core.DialogueChainBuilder().add(dialogue));
  return true;
}

function startRepair(player, recipe, object, item, serial) {
  const inventory = player.getInventory();
  Sessions.stop(player, false);
  const queue = player.getMovementQueue();
  if (queue.isMovementBlocked()) return;
  queue.reset();
  queue.setBlockMovement(true);
  const hold = queue.getBlockMovementGeneration();
  const release = () => {
    if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
  };
  const animate = () => {
    if (!allowed(player, recipe, object, item, serial)) return false;
    player.performAnimation(Common.hammering());
    return true;
  };
  Sessions.timeline(player, "equipment-repair", [
    { at: 0, run: animate },
    { at: recipe.ticks / 2, run: animate },
    { at: recipe.ticks - 2, run: () => {
      if (!allowed(player, recipe, object, item, serial)) return false;
      const at = object.getLocation();
      for (const sound of recipe.sounds) Core.Sounds.playAreaSound({
        soundId: sound.id, delay: sound.delay, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 1,
      });
      return true;
    } },
    { at: recipe.ticks, run: () => {
      if (!allowed(player, recipe, object, item, serial)) return false;
      const currentSlot = inventory.getItems().indexOf(item);
      inventory.setItem(currentSlot, new Core.Item(recipe.outputId, 1));
      inventory.refreshItems();
      player.getSkillManager().addExperiences(Core.Skill.SMITHING, recipe.xp);
      Common.produced(player, Core.Skill.SMITHING, recipe.outputId, 1, recipe.xp, "equipment-repair");
      Core.api.emitCustomEvent("smithing:success", { player, skill: Core.Skill.SMITHING, itemId: recipe.outputId, item: inventory.getItems()[currentSlot] });
      Common.itemBox(player, recipe.outputId, recipe.success);
      return true;
    } },
  ], release);
}

function smithAtAnvil(event) {
  if (event.handled) return;
  const item = event.player.getInventory().getItems().find(item => recipeFor(item.getId()));
  if (item) useOnAnvil(Object.assign(event, { item, itemId: item.getId() }));
}

function inspect({ player, itemId, item }) {
  const recipe = recipeFor(item?.getId?.() ?? itemId);
  if (!recipe) return false;
  Common.itemBox(player, recipe.inputId, Common.smithingLevel(player) >= recipe.level ? recipe.inspectReady : recipe.inspectBelowLevel);
  return true;
}

module.exports = function attach(api) {
  api.onCustomEvent("smithing:anvil-smith", smithAtAnvil);
  for (const recipe of Data.repairs()) api.onItemAction(recipe.name, { Inspect: inspect });
};
Object.assign(module.exports, { useOnAnvil });
