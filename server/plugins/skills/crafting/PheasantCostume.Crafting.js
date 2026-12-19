/**
 * The pheasant costume (#7609; Wiki: Pheasant costume, Pheasant tail feathers and each piece's
 * Creation table): a needle with thread, or a costume needle with none, on pheasant tail feathers
 * opens the skillmulti menu with Hat, Legs, Boots and Cape. Any piece takes 15 feathers, Crafting
 * 2 and 15 XP, and is made every 3 ticks. The menu order is the one the issue expects; the Wiki
 * gives the pieces and their creation values, not a make-x order.
 *
 * No recording shows the costume being sewn. The menu, the sewing animation, the "You make ..."
 * lines and the five-item thread reel follow leather's captured needle menu; the thread line
 * comes from Leather.Crafting.js through `crafting:use-thread`.
 */
const Shared = require("./Shared.Crafting");
const SkillActions = require("../SkillActions");

const MENU_TITLE = "How many do you wish to make?";
const MENU_MODE = 0;
const NEEDLE_DELAY_TICKS = 4;
/** human_leather_crafting, as leather's needle sewing. */
const CRAFTING_ANIMATION_ID = 1249;

let table = null;

/** The recipes from crafting.json, with cache ids, built on first use. */
function data() {
  if (table) return table;
  const { ItemIds: I, Animation } = Shared.getCore();
  const recipe = Shared.DATA.pheasantCostume;
  table = {
    needles: new Set([I.NEEDLE, I.COSTUME_NEEDLE]),
    feathers: I.PHEASANT_TAIL_FEATHERS,
    level: recipe.level,
    xp: recipe.xp,
    ticks: recipe.ticks,
    feathersPerPiece: recipe.feathers,
    recipes: recipe.recipes.map((piece) => ({
      ...piece,
      itemId: Shared.itemId(piece.item),
      needs: [[I.PHEASANT_TAIL_FEATHERS, recipe.feathers]],
    })),
    animation: new Animation(CRAFTING_ANIMATION_ID),
  };
  return table;
}

function hasMaterials(player, recipe, needleId) {
  const I = Shared.getCore().ItemIds;
  const inventory = player.getInventory();
  return inventory.contains(needleId) &&
    (needleId === I.COSTUME_NEEDLE || inventory.contains(I.THREAD)) &&
    recipe.needs.every(([id, amount]) => inventory.getAmount(id) >= amount);
}

/** The feather stack keeps its slot while any remain; the emptied slot takes the piece. */
function canHoldPiece(player) {
  const { feathers, feathersPerPiece } = data();
  const inventory = player.getInventory();
  return inventory.getAmount(feathers) <= feathersPerPiece || inventory.getFreeSlots() > 0;
}

function notEnoughFeathers(player) {
  player.sendMessage(`You need ${data().feathersPerPiece} pheasant tail feathers to make this.`);
}

function noSpace(player) {
  // The same line pottery and amethyst use.
  player.sendMessage("You don't have enough inventory space.");
}

function craftPiece(player, recipe, needleId) {
  if (!hasMaterials(player, recipe, needleId)) return false;
  if (!canHoldPiece(player)) {
    noSpace(player);
    return false;
  }
  const { Item } = Shared.getCore();
  const { xp } = data();
  const inventory = player.getInventory();
  for (const [id, amount] of recipe.needs) inventory.deleteNumber(id, amount);
  const items = inventory.addWithReceipt(new Item(recipe.itemId, 1));
  // Each piece is a Forestry collection-log item; crafting is its only source.
  Shared.getApi().emitCustomEvent("collection-log:obtain", { player, itemId: recipe.itemId, amount: 1 });
  Shared.addCraftingXp(player, xp);
  Shared.spam(player, `You make ${recipe.made}.`);
  Shared.getApi().emitCustomEvent("crafting:use-thread", { player, needleId });
  Shared.getApi().emitCustomEvent("crafting:made", { player, itemId: recipe.itemId });
  // `pheasant` is not in Production Prodigy's crafting batch list (Wiki), so the relic leaves
  // costumes one at a time while its banked extra still applies to the produced item.
  Shared.produced(player, recipe.itemId, 1, xp, "pheasant", recipe.needs, items);
  return true;
}

function startPheasantCrafting(player, recipe, amount, needleId) {
  const { level, ticks, animation, feathers, feathersPerPiece } = data();
  if (Shared.craftingLevel(player) < level) {
    Shared.tooLowStatement(player, level, recipe.made);
    return;
  }
  // The menu can be open while the feathers go, and a batch can fill the last slot.
  if (player.getInventory().getAmount(feathers) < feathersPerPiece) {
    notEnoughFeathers(player);
    return;
  }
  if (!canHoldPiece(player)) {
    noSpace(player);
    return;
  }
  // The needle, thread or feathers can go while the menu is open; refuse before the delay.
  if (!hasMaterials(player, recipe, needleId)) return;
  // Wiki Tick_manipulation: a needle on leather delays the skilling timer by 4 ticks (Make-X
  // cleared). Ours for the costume, which the Wiki's entry does not name.
  SkillActions.delaySkilling(Shared.getApi(), player, NEEDLE_DELAY_TICKS);
  Shared.startMaking(player, {
    amount, startTick: 0, firstTick: 2, interval: ticks, animation, resetAnimation: true, kind: "pheasant",
    has: () => hasMaterials(player, recipe, needleId),
    make: () => craftPiece(player, recipe, needleId),
  });
}

/** A needle or costume needle on the feathers, in either order, opens the skillmulti menu. */
function handleNeedleOnFeathers(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const { needles, feathers, feathersPerPiece } = data();
  const needleId = needles.has(usedItemId) ? usedItemId : usedWithItemId;
  const materialId = needleId === usedItemId ? usedWithItemId : usedItemId;
  if (!needles.has(needleId) || materialId !== feathers) return;
  event.handled = true;

  const inventory = player.getInventory();
  const I = Shared.getCore().ItemIds;
  if (needleId !== I.COSTUME_NEEDLE && !inventory.contains(I.THREAD)) {
    // Ours: no capture or Wiki line for this refusal; it names the missing thread as leather's does.
    player.sendMessage("You need some thread to sew a pheasant costume.");
    return;
  }
  const recipes = Shared.available(data().recipes);
  if (recipes.length === 0) {
    // Ours: the anvil's generic members-world refusal; feathers cannot be held on a free world.
    player.sendMessage("You need to be on a members' world to make that.");
    return;
  }
  if (inventory.getAmount(feathers) < feathersPerPiece) {
    notEnoughFeathers(player);
    return;
  }

  Shared.stopCrafting(player);
  Shared.openMakeMenu(player, {
    title: MENU_TITLE,
    mode: MENU_MODE,
    items: recipes,
    maxAmount: Math.floor(inventory.getAmount(feathers) / feathersPerPiece),
    choose: (recipe, amount) => startPheasantCrafting(player, recipe, amount, needleId),
  });
}

module.exports = function attach(api) {
  api.onItemOnItem(handleNeedleOnFeathers, { noted: false });
};
