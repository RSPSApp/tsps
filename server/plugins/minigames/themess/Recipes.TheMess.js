"use strict";

/**
 * The Mess's recipe chains: item-on-item steps and the clay oven's transforms.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Mess and the servery item pages. Intermediate
 * steps cost no XP; the oven's low/high are the pages' skilling success charts, rolled with
 * the same formula Woodcutting.plugin.js uses (successes out of 256), and the dishes stop
 * burning at 53/58/68 (raw meat at 34; the chart alone reaches it there).
 *
 * A click spends the items it was made on, also when their menu or the pizza's three ticks end
 * later and they were dragged meanwhile. Once one is gone, the first of its kind takes its place (ours).
 *
 * The Wiki does not record what a burnt servery dish becomes; the generic burnt pie, stew,
 * pizza and meat stand in.
 */

const Shared = require("./Shared.TheMess");
const Cooking = require("../../skills/cooking/Common.Cooking");
const { ITEM } = Shared;

/** Pairs, either order, both consumed; `product` replaces them. */
const COMBINES = Object.freeze([
  { a: ITEM.PASTRY_DOUGH, b: ITEM.DISH, product: ITEM.PIE_SHELL, level: 20 },
  { a: ITEM.COOKED_MEAT, b: ITEM.PIE_SHELL, product: ITEM.UNCOOKED_PIE, level: 20 },
  { a: ITEM.PIZZA_BASE, b: ITEM.TOMATO, product: ITEM.INCOMPLETE_PIZZA, level: 65 },
  { a: ITEM.INCOMPLETE_PIZZA, b: ITEM.CHEESE, product: ITEM.UNCOOKED_PIZZA, level: 65 },
  { a: ITEM.COOKED_MEAT, b: ITEM.BOWL_OF_WATER, product: ITEM.STEW_MEAT, level: 25 },
  { a: ITEM.POTATO, b: ITEM.BOWL_OF_WATER, product: ITEM.STEW_POTATO, level: 25 },
  { a: ITEM.STEW_MEAT, b: ITEM.POTATO, product: ITEM.UNCOOKED_STEW, level: 25 },
  { a: ITEM.STEW_POTATO, b: ITEM.COOKED_MEAT, product: ITEM.UNCOOKED_STEW, level: 25 },
]);

/**
 * Bowl of water + servery flour is both doughs; the Wiki strategy picks with 1 or 2. The bowl comes
 * back empty: "Use one of the bowls on the Utensil Cupboard to instantly return them all" (Wiki: Mess,
 * Strategies, oldid 15437394).
 */
const FLOUR_WATER = Object.freeze({
  PASTRY: { product: ITEM.PASTRY_DOUGH, level: 20, returns: ITEM.BOWL },
  PIZZA: { product: ITEM.PIZZA_BASE, level: 65, returns: ITEM.BOWL },
});

/** Pineapple pizza: chunks on a plain pizza, 3 ticks and 5 XP (Wiki). */
const PINEAPPLE_PIZZA = Object.freeze({
  a: ITEM.PINEAPPLE_CHUNKS,
  b: ITEM.PLAIN_PIZZA,
  product: ITEM.PINEAPPLE_PIZZA,
  level: 65,
  xp: 5,
  ticks: 3,
});

/**
 * The oven's cookables. low/high are the Wiki skilling charts (out of 256 at levels 1/99),
 * xp and levels the recipe infoboxes; cooked meat burns until 34 like ordinary meat.
 */
const COOKS = Object.freeze([
  { raw: ITEM.RAW_MEAT, cooked: ITEM.COOKED_MEAT, burnt: ITEM.BURNT_MEAT, level: 1, xp: 1, low: 128, high: 512, name: "servery raw meat" },
  { raw: ITEM.UNCOOKED_PIE, cooked: ITEM.MEAT_PIE, burnt: ITEM.BURNT_PIE, level: 20, xp: 3, low: 78, high: 412, name: "servery uncooked pie" },
  { raw: ITEM.UNCOOKED_STEW, cooked: ITEM.STEW, burnt: ITEM.BURNT_STEW, level: 25, xp: 4, low: 68, high: 392, name: "servery uncooked stew" },
  { raw: ITEM.UNCOOKED_PIZZA, cooked: ITEM.PLAIN_PIZZA, burnt: ITEM.BURNT_PIZZA, level: 65, xp: 5, low: 48, high: 352, name: "servery uncooked pizza" },
]);
const COOK_BY_RAW = new Map(COOKS.map((cook) => [cook.raw, cook]));

function later(ticks, action) {
  const { Task, TaskManager } = Shared.core();
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(0, ticks));
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

function pairMatches(used, withItem, a, b) {
  return (used === a && withItem === b) || (used === b && withItem === a);
}

function refuseLevel(player, level) {
  player.sendMessage(`You need a Cooking level of at least ${level} to make this.`);
  return false;
}

/** An item as it was clicked: a spent Item can get another id later, so the id is kept beside it. */
function clicked(item) {
  return { item, id: item.getId() };
}

/** The first one carried of this id, for an option that names no slot; null without one. */
function firstCarried(player, id) {
  const item = player.getInventory().getItems().find((held) => held?.getId() === id && held.getAmount() > 0);
  return item ? clicked(item) : null;
}

function slotOf(player, { item, id }) {
  const slot = item.getId() === id && item.getAmount() > 0 ? player.getInventory().getItems().indexOf(item) : -1;
  return slot >= 0 ? slot : player.getInventory().getSlotForItemId(id);
}

/** Spends these items, wherever they lie by now, or others like them; false and no change unless all are carried. */
function spend(player, ...items) {
  const slots = items.map((entry) => slotOf(player, entry));
  if (slots.includes(-1)) return false;
  for (const slot of slots) player.getInventory().deleteAtSlot(slot, 1);
  return true;
}

function give(player, id, amount = 1) {
  player.getInventory().addItem(new (Shared.core().Item)(id, amount));
}

/** Water + flour: pastry dough below 65, a dough/pizza-base choice at 65+. */
function flourWater(player, pair) {
  if (Shared.level(player) < FLOUR_WATER.PASTRY.level) {
    return refuseLevel(player, FLOUR_WATER.PASTRY.level);
  }
  if (Shared.level(player) >= FLOUR_WATER.PIZZA.level) {
    Shared.api().sendMultiChatboxPrompt(player, "What would you like to make?",
      "Servery pastry dough.", () => makeFlourWater(player, FLOUR_WATER.PASTRY, pair),
      "Servery pizza base.", () => makeFlourWater(player, FLOUR_WATER.PIZZA, pair));
    return true;
  }
  return makeFlourWater(player, FLOUR_WATER.PASTRY, pair);
}

/** The level is asked again: a boost can run out while the menu is open. */
function makeFlourWater(player, dough, pair) {
  if (Shared.level(player) < dough.level) return refuseLevel(player, dough.level);
  if (!spend(player, ...pair)) return false;
  give(player, dough.product);
  give(player, dough.returns);
  return true;
}

/** Chunks on a plain pizza, three ticks after the click (Wiki). Nobody finishes one outside the Mess (ours). */
function assemblePineapplePizza(player, pair) {
  if (!Shared.inMess(player)) return false;
  if (Shared.level(player) < PINEAPPLE_PIZZA.level) return refuseLevel(player, PINEAPPLE_PIZZA.level);
  if (!spend(player, ...pair)) return false;
  give(player, PINEAPPLE_PIZZA.product);
  player.getSkillManager().addExperiences(Shared.core().Skill.COOKING, PINEAPPLE_PIZZA.xp);
  return true;
}

/** The Wiki's skilling success roll, as every other cooker uses it (it keeps rising past 99). */
function cookSuccess(recipe, level, random = Math.random) {
  return random() < Cooking.successChance(recipe.low, recipe.high, level);
}

/** Cooks this item; returns false (with a message) when the level is too low. */
function cook(player, recipe, raw, random = Math.random) {
  const cookingLevel = Shared.level(player);
  if (cookingLevel < recipe.level) {
    player.sendMessage(`You need a Cooking level of at least ${recipe.level} to cook this.`);
    return false;
  }
  if (!spend(player, raw)) return false;
  if (cookSuccess(recipe, cookingLevel, random)) {
    give(player, recipe.cooked);
    player.getSkillManager().addExperiences(Shared.core().Skill.COOKING, recipe.xp);
    player.sendMessage(`You cook the ${recipe.name}.`);
  } else {
    give(player, recipe.burnt);
    player.sendMessage(`You burn the ${recipe.name}.`);
  }
  return true;
}

/** Item-on-item: every servery pair, the knife-sliced pineapple and the pizza assembly. */
function combine(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const pair = () => [clicked(event.usedItem), clicked(event.usedWithItem)];

  if (pairMatches(usedItemId, usedWithItemId, ITEM.KNIFE, ITEM.PINEAPPLE)) {
    event.handled = true;
    if (!spend(player, pair().find(({ id }) => id === ITEM.PINEAPPLE))) return;
    give(player, ITEM.PINEAPPLE_CHUNKS);
    return;
  }

  if (pairMatches(usedItemId, usedWithItemId, ITEM.BOWL_OF_WATER, ITEM.FLOUR)) {
    event.handled = true;
    flourWater(player, pair());
    return;
  }

  if (pairMatches(usedItemId, usedWithItemId, PINEAPPLE_PIZZA.a, PINEAPPLE_PIZZA.b)) {
    event.handled = true;
    if (Shared.level(player) < PINEAPPLE_PIZZA.level) {
      refuseLevel(player, PINEAPPLE_PIZZA.level);
      return;
    }
    const spent = pair();
    later(PINEAPPLE_PIZZA.ticks, () => assemblePineapplePizza(player, spent));
    return;
  }

  const recipe = COMBINES.find((step) => pairMatches(usedItemId, usedWithItemId, step.a, step.b));
  if (!recipe) return;
  event.handled = true;
  if (Shared.level(player) < recipe.level) {
    refuseLevel(player, recipe.level);
    return;
  }
  if (!spend(player, ...pair())) return;
  give(player, recipe.product);
}

module.exports = {
  COMBINES,
  FLOUR_WATER,
  PINEAPPLE_PIZZA,
  COOKS,
  COOK_BY_RAW,
  later,
  pairMatches,
  clicked,
  firstCarried,
  spend,
  give,
  flourWater,
  makeFlourWater,
  assemblePineapplePizza,
  cookSuccess,
  cook,
  combine,
};
