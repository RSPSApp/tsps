/**
 * Broken equipment repair recipes from data/smithing.json: a broken drop used on its facility
 * becomes the usable item, for Smithing XP. Wiki: Broken zombie axe, Broken zombie helmet,
 * Belle's folly (tarnished).
 * - An anvil, with a hammer, unless the recipe names its `loc` (Belle's folly: the Giants'
 *   Foundry polishing wheel, no hammer, after Sleeping Giants).
 * Recording 232/03227 (the zombie axe): confirm, hammer at +0/+4, sounds at +6, result at +8.
 * A recipe of 0 ticks (the Wiki's Belle's folly recipe) lands as soon as Yes is chosen.
 * Ordinary walk clicks are ignored during repair; lifecycle interruptions still cancel.
 */
const Core = require("./Core.Smithing");
const Data = require("./Data.Smithing");
const Common = require("./Common.Smithing");
const Sessions = require("./Sessions.Smithing");

function recipeFor(itemId) {
  return Data.repairs().find(recipe => recipe.inputId === itemId);
}

/** Recipes worked at an anvil (no `loc` of their own). */
const atAnvil = recipe => !recipe.loc;

/** Whether the player stands within 3 tiles of any tile the object covers. */
function nearObject(player, object) {
  const at = object.getLocation(), here = player.getLocation();
  if (at.getZ() !== here.getZ()) return false;
  const definition = object.getDefinition?.();
  const turned = (object.getFace?.() ?? 0) % 2 === 1;
  const width = Math.max(1, (turned ? definition?.getSizeY?.() : definition?.getSizeX?.()) ?? 1);
  const length = Math.max(1, (turned ? definition?.getSizeX?.() : definition?.getSizeY?.()) ?? 1);
  const dx = Math.max(at.getX() - here.getX(), 0, here.getX() - (at.getX() + width - 1));
  const dy = Math.max(at.getY() - here.getY(), 0, here.getY() - (at.getY() + length - 1));
  return dx <= 3 && dy <= 3;
}

function allowed(player, recipe, object, item, teleportSerial) {
  if (recipe.members && !Core.WorldDefinition.isMembersWorld()) {
    Common.messageBox(player, "You need to be on a members' world to do that.");
    return false;
  }
  if (recipe.quest && !Core.questComplete(player, recipe.quest)) return false;
  if (Common.smithingLevel(player) < recipe.level) {
    Common.messageBox(player, `You need a Smithing level of ${recipe.level} to repair this item.`);
    return false;
  }
  if (recipe.hammer !== false && !Common.hasHammer(player)) {
    Common.messageBox(player, recipe.noHammer);
    return false;
  }
  if (!item || item.getId() !== recipe.inputId || item.getAmount() !== 1
      || !player.getInventory().getItems().includes(item)) return false;
  if (Common.restricted(item)) {
    Common.messageBox(player, Common.PRESET_TEXT);
    return false;
  }
  if (!object || !nearObject(player, object) || player.getTeleportSerial() !== teleportSerial) return false;
  if (!atAnvil(recipe)) return true;
  const access = { player, object, denied: false };
  Core.api.emitCustomEvent("smithing:anvil-access", access);
  return !access.denied;
}

/** Asks the recipe's question, then starts the repair on Yes. */
function offer(event, recipe) {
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

function useOnAnvil(event) {
  const recipe = recipeFor(event.itemId);
  if (!recipe || !atAnvil(recipe) || event.handled) return false;
  return offer(event, recipe);
}

/**
 * A recipe with its own `loc` (the polishing wheel): only that loc takes it. Before the
 * recipe's quest is complete the use is left to the engine ("Nothing interesting happens."),
 * as the Wiki gives no refusal line.
 */
function useOnFacility(event) {
  const recipe = recipeFor(event.itemId);
  if (!recipe || atAnvil(recipe) || event.handled) return false;
  if (Core.CacheDefinitions.getLocId(recipe.loc) !== (event.objectId ?? event.object?.getId())) return false;
  if (recipe.quest && !Core.questComplete(event.player, recipe.quest)) return false;
  return offer(event, recipe);
}

/** Swaps the broken item for the repaired one in its slot, with the XP and the success box. */
function finish(player, recipe, object, item, serial) {
  if (!allowed(player, recipe, object, item, serial)) return false;
  const inventory = player.getInventory();
  const currentSlot = inventory.getItems().indexOf(item);
  inventory.setItem(currentSlot, new Core.Item(recipe.outputId, 1));
  inventory.refreshItems();
  player.getSkillManager().addExperiences(Core.Skill.SMITHING, recipe.xp);
  Common.produced(player, Core.Skill.SMITHING, recipe.outputId, 1, recipe.xp, "equipment-repair");
  Core.api.emitCustomEvent("smithing:success", { player, skill: Core.Skill.SMITHING, itemId: recipe.outputId });
  Common.itemBox(player, recipe.outputId, recipe.success);
  return true;
}

function startRepair(player, recipe, object, item, serial) {
  Sessions.stop(player, false);
  if (!recipe.ticks) {
    finish(player, recipe, object, item, serial);
    return;
  }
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
      for (const sound of recipe.sounds ?? []) Core.Sounds.playAreaSound({
        soundId: sound.id, delay: sound.delay, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 1,
      });
      return true;
    } },
    { at: recipe.ticks, run: () => finish(player, recipe, object, item, serial) },
  ], release);
}

function smithAtAnvil(event) {
  if (event.handled) return;
  const item = event.player.getInventory().getItems().find(item => {
    const recipe = recipeFor(item.getId());
    return recipe && atAnvil(recipe);
  });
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
Object.assign(module.exports, { useOnAnvil, useOnFacility });
