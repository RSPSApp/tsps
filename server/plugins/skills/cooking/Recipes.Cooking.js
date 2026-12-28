/**
 * Using one ingredient on another: flour and water into the four doughs, pastry dough into a pie
 * dish, the pie fillings and part pies, the pizza steps and toppings, the chocolate cake, and the
 * bowl foods chopped with a knife and mixed for the potato toppings and kebabs. Recipes, levels and
 * XP are the Wiki's (plugins/skills/data/cooking.json); the menus, lines and timing are from rsprox
 * captures (recordings 75, 564, 1858); no capture shows the chocolate cake, which takes the toppings'
 * timing and Lost City's line. Mixing raw swamp paste, skewering meat on an iron spit and wrapping an
 * oomlie are one per use with no menu (rev 243 recordings, docs/cooking.md), as is putting spice, which is kept, on
 * a bowl of chopped tomato or minced meat (Wiki: Spicy tomato, Spicy minced meat). None of these steps
 * plays an animation or sound.
 */
const { scheduledTicks } = require("../SkillActions");
const Common = require("./Common.Cooking");
const FreeToPlay = require("../../modes/FreeToPlay.plugin");

/** The dough menu (rsprox captures): all four doughs, whatever the player's level. */
const DOUGH_TITLE = "What sort of dough do you wish to make?";
const MAKE_TITLE = "How many do you wish to make?";
/** clientscript skillmulti_setup's first argument on every captured dough, pie and wine menu. */
const MAKE_MENU_MODE = 0;
/**
 * Ticks before each item (rsprox captures): a dough a tick after the choice, the next a tick
 * after that and the rest every 2; a pie shell, filling or pizza step a tick after the choice
 * and then every 2. The last value repeats.
 */
const DOUGH_TIMING = [1, 1, 2];
const NO_SPACE_FOR_DOUGH_MESSAGE = "You don't have enough inventory space to make any dough.";
/** A potato on an empty bowl (rsprox_transcripts/239/4288.txt tick 21756): the bowl wants water first. */
const STEW_NEEDS_WATER_MESSAGE = "I need some water before I can start making stew.";
/** Half made bowls. The cache gameval of the chocolate one is shared, so these stay numeric. */
const BOWL_HALVES = [9559, 9561, 9558, 9563];

/** Whether every ingredient is carried; one with a count of 0 (the spice on a bowl) is used but kept. */
function hasIngredients(inventory, recipe) {
  return recipe.ingredients.every(({ id, count }) => inventory.getAmount(id) >= Math.max(1, count));
}

/**
 * Whether the player holds every tool the recipe needs but keeps (the Wiki's recipe "tools":
 * a knife to chop into a bowl), carried or, for a row's `wornTools`, worn (Tuna and corn: "with a
 * Fletching knife equipped"). Without it the event is left unhandled: "Nothing interesting happens."
 */
function hasTools(player, recipe) {
  const inventory = player.getInventory();
  const worn = (recipe.wornTools ?? []).some((id) => player.getEquipment().contains(id));
  return (recipe.tools ?? []).every((ids) => worn || [...ids].some((id) => inventory.contains(id)));
}

/** Inventory slots one make frees by using up this ingredient. */
function freedSlots(inventory, ingredient) {
  const held = inventory.getAmount(ingredient.id);
  if (held <= 0) return 0;
  // A stack keeps its slot unless the recipe takes the whole stack. Treating every
  // ingredient as freeing one slot loses the returned pot when swamp tar is stacked.
  if (Common.core.ItemDefinition.forId(ingredient.id)?.isStackable?.()) return held <= ingredient.count ? 1 : 0;
  return Math.min(ingredient.count, held);
}

/** Room for what one item gives back: the dough, its pot and the emptied container need a slot more than flour and water. */
function hasRoom(inventory, recipe) {
  const freed = recipe.ingredients.reduce((slots, ingredient) => slots + freedSlots(inventory, ingredient), 0);
  return inventory.getFreeSlots() >= 1 + recipe.returns.length - freed;
}

/** How many of the recipe the inventory holds the ingredients for. */
function makeable(inventory, recipe) {
  return Math.min(...recipe.ingredients.map(({ id, count }) => Math.floor(inventory.getAmount(id) / count)));
}

function productName(recipe) {
  return Common.core.ItemDefinition.forId(recipe.productId).getName().toLowerCase();
}

/**
 * A recipe is members-only when its product is (cache definition), so a first step made only from
 * free items (a trout on a pie shell) is refused on a free world too. A row's own `members` field
 * overrides the cache when the two disagree.
 */
function isMembersRecipe(recipe) {
  return recipe.members ?? Common.core.CacheDefinitions.getItem(recipe.productId).isMembers === true;
}

function availableOnWorld(recipe) {
  return Common.core.WorldDefinition.isMembersWorld() || !isMembersRecipe(recipe);
}

/** Whether the player can make the recipe; says why not when it is members-only here or the level is too low. */
function canMake(player, recipe) {
  if (!availableOnWorld(recipe)) {
    FreeToPlay.refuseItem(player);
    return false;
  }
  if (!Common.hasFiremaking(player, recipe)) {
    Common.refuseFiremaking(player, recipe);
    return false;
  }
  if (Common.level(player) >= recipe.level) return true;
  // A row's levelLine is said in chat (wrapping an oomlie, rev 243 recording).
  if (recipe.levelLine) player.sendMessage(recipe.levelLine);
  else Common.mesbox(player, `You need a Cooking level of ${recipe.level} to make ${Common.withArticle(productName(recipe))}.`);
  return false;
}

/**
 * Whether this one comes out as the row's `failed` product, which gives no XP: the ugthanki kebab's smelling one, for
 * its `chance` of success [low, high] (Wiki: Ugthanki kebab, Mod Ash's 46% at level 1 to a certainty from 37).
 */
function comesOutBad(player, recipe) {
  return recipe.failed !== undefined && Math.random() >= Common.successChance(...recipe.failed.chance, Common.level(player));
}

/**
 * One item: the ingredients go, the product (and any emptied containers) come, with any XP.
 * `usedId` is the item used on the other, for a row whose lines depend on it.
 */
function makeOne(player, recipe, preferredSlot = -1, usedId = -1) {
  const { Item, Skill } = Common.core;
  const inventory = player.getInventory();
  if (!availableOnWorld(recipe) || !hasIngredients(inventory, recipe) || !hasTools(player, recipe)) return false;
  if (!recipe.spill && !hasRoom(inventory, recipe)) {
    inventory.full();
    return false;
  }
  // A row's productSlot names the ingredient whose slot the product takes (nettle-water, rsprox
  // capture 1001702 tick 15607: the nettles' slot empties, the bowl's holds the nettle-water):
  // the clicked one for the first item, when it is still there, else the first carried.
  let productSlot = -1;
  if (recipe.productSlotId !== undefined) {
    const clicked = preferredSlot >= 0 && inventory.getItems()[preferredSlot]?.getId() === recipe.productSlotId;
    productSlot = clicked ? preferredSlot : inventory.getSlotForItemId(recipe.productSlotId);
  }
  for (const { id, count } of recipe.ingredients) {
    if (count <= 0) continue;
    if (productSlot >= 0 && id === recipe.productSlotId) {
      inventory.deleteAtSlot(productSlot, 1);
      if (count > 1) inventory.deleteNumber(id, count - 1);
    } else inventory.deleteNumber(id, count);
  }
  const bad = comesOutBad(player, recipe);
  const product = new Item(bad ? recipe.failed.productId : recipe.productId, 1);
  const returnAll = () => { for (const { id, count } of recipe.returns) inventory.addItem(new Item(id, count)); };
  if (recipe.spill) {
    // The emptied pot takes the freed slot and the product drops when no room is left (rev 243 recording).
    returnAll();
    inventory.forceAdd(player, product);
  } else {
    if (productSlot >= 0 && !inventory.getItems()[productSlot]?.isValid?.()) inventory.setItem(productSlot, product).refreshItems();
    else inventory.addItem(product);
    returnAll();
  }
  const lines = recipe.linesByUsed?.get(usedId) ?? recipe.lines ?? (recipe.message ? [recipe.message] : []);
  for (const line of lines) Common.spam(player, line);
  if (recipe.gameMessage) player.sendMessage(recipe.gameMessage);
  if (bad) return true;
  Common.addXp(player, recipe.xp);
  Common.api.emitCustomEvent("skills:produced", { player, skill: Skill.COOKING, itemId: recipe.productId, amount: 1, xp: recipe.xp, kind: "make" });
  return true;
}

/**
 * Makes `amount` on the recipe's timing. `hooks.cycle(remaining)` runs as each item is started
 * (the choice, then each item that has another after it), `hooks.canMake()` before spending
 * each item's ingredients, `hooks.made()` after each item and
 * `hooks.done()` after the last one made. `hooks.productSlot` is the clicked slot of a
 * productSlot ingredient, used for the first item.
 */
function start(player, recipe, amount, hooks = {}) {
  Common.core.TaskManager.cancelTasks(player.getIndex());
  if (hooks.canMake?.() === false) return;
  let remaining = amount;
  let made = 0;
  let wait = recipe.timing[0];
  hooks.cycle?.(remaining);
  Common.run(player, () => {
    if (--wait > 0) return true;
    const actions = Common.actionsPerCycle(player, recipe.kind ?? "make");
    for (let done = 0; done < actions && remaining > 0; done++) {
      if (hooks.canMake?.() === false || !makeOne(player, recipe, made === 0 ? hooks.productSlot ?? -1 : -1)) {
        if (made > 0) hooks.done?.();
        return false;
      }
      made++;
      remaining--;
      hooks.made?.();
    }
    if (remaining <= 0 || !hasIngredients(player.getInventory(), recipe) || hooks.canMake?.() === false) {
      hooks.done?.();
      return false;
    }
    hooks.cycle?.(remaining);
    wait = scheduledTicks(Common.api, player, Common.core.Skill.COOKING, recipe.timing[Math.min(made, recipe.timing.length - 1)]);
    return true;
  });
}

/**
 * "How many do you wish to make?" showing the product, offering as many as the inventory makes
 * (rsprox captures). One to make is made without a menu.
 */
function offer(player, recipe, hooks, usedId) {
  if (!canMake(player, recipe)) return;
  if (!recipe.spill && !hasRoom(player.getInventory(), recipe)) {
    player.getInventory().full();
    return;
  }
  const most = makeable(player.getInventory(), recipe);
  if (most <= 0) return;
  // Skewering, wrapping an oomlie and mixing swamp paste (`instant`) are done on the use itself,
  // one at a time and with no menu (rev 243 recordings).
  if (recipe.instant) {
    Common.core.TaskManager.cancelTasks(player.getIndex());
    // The first carried is used whichever was clicked: the skewer takes the first iron spit's slot,
    // the empty pot the first pot of flour's (rev 243 recordings).
    makeOne(player, recipe, -1, usedId);
    return;
  }
  if (most === 1) {
    start(player, recipe, 1, hooks);
    return;
  }
  const { CreationMenu } = Common.core;
  player.getPacketSender().sendCreationMenu(new CreationMenu(
    MAKE_TITLE,
    [recipe.productId],
    { execute: (_itemId, amount) => start(player, recipe, Math.min(amount, makeable(player.getInventory(), recipe)), hooks) },
    { mode: MAKE_MENU_MODE, maxAmount: most, lastAmount: most },
  ));
}

/** The dough recipe for this product with this water: flour and water in, a pot and the empty container out. */
function doughRecipe(dough, water, product) {
  return {
    productId: product.productId,
    members: product.members,
    level: product.level,
    xp: 0,
    message: product.message,
    ingredients: [{ id: dough.flourId, count: 1 }, { id: water.id, count: 1 }],
    returns: [{ id: dough.potId, count: 1 }, { id: water.emptyId, count: 1 }],
    timing: DOUGH_TIMING,
  };
}

/**
 * Flour on water (or water on flour) always opens the dough menu (rsprox captures 564, 1858, even
 * for one pot of flour), but not without a free slot (rsprox capture 564).
 */
function offerDough(player, water) {
  const dough = Common.doughData();
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() <= 0) {
    player.sendMessage(NO_SPACE_FOR_DOUGH_MESSAGE);
    return;
  }
  const most = Math.min(inventory.getAmount(dough.flourId), inventory.getAmount(water.id));
  const { CreationMenu } = Common.core;
  player.getPacketSender().sendCreationMenu(new CreationMenu(
    DOUGH_TITLE,
    dough.products.map(({ productId }) => productId),
    {
      execute: (itemId, amount) => {
        const product = dough.products.find(({ productId }) => productId === itemId);
        if (!product) return;
        const recipe = doughRecipe(dough, water, product);
        if (canMake(player, recipe)) start(player, recipe, Math.min(amount, makeable(inventory, recipe)));
      },
    },
    { mode: MAKE_MENU_MODE, maxAmount: most, lastAmount: most },
  ));
}

function waterFor(firstId, secondId) {
  const dough = Common.doughData();
  if (firstId !== dough.flourId && secondId !== dough.flourId) return null;
  const otherId = firstId === dough.flourId ? secondId : firstId;
  return dough.waters.find(({ id }) => id === otherId) ?? null;
}

function useItemOnItem(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const water = waterFor(usedItemId, usedWithItemId);
  if (water) {
    event.handled = true;
    offerDough(player, water);
    return;
  }
  const pair = [usedItemId, usedWithItemId];
  if (pair.includes(Common.gameval("obj", "bowl_empty")) && pair.includes(Common.gameval("obj", "potato"))) {
    event.handled = true;
    player.sendMessage(STEW_NEEDS_WATER_MESSAGE);
    return;
  }
  const matches = Common.recipesMatching(usedItemId, usedWithItemId)
    .filter((recipe) => hasTools(player, recipe));
  if (matches.length === 0) return;
  event.handled = true;
  const ready = matches.filter((recipe) => hasIngredients(player.getInventory(), recipe));
  const productSlotFor = (recipe) => recipe.productSlotId === usedItemId ? event.usedItemSlot
    : recipe.productSlotId === usedWithItemId ? event.usedWithItemSlot : undefined;
  if (ready.length > 1) {
    offerChoice(player, ready, productSlotFor);
    return;
  }
  const recipe = ready[0] ?? matches[0];
  const productSlot = productSlotFor(recipe);
  offer(player, recipe, Number.isInteger(productSlot) ? { productSlot } : undefined, usedItemId);
}

/** More than one finished recipe uses the same two items: the player picks which bowl. */
function offerChoice(player, recipes, productSlotFor) {
  const { CreationMenu } = Common.core;
  player.getPacketSender().sendCreationMenu(new CreationMenu(
    MAKE_TITLE,
    recipes.map((recipe) => recipe.productId),
    {
      execute: (itemId, amount) => {
        const recipe = recipes.find((candidate) => candidate.productId === itemId);
        if (!recipe || !canMake(player, recipe)) return;
        const productSlot = productSlotFor(recipe);
        start(player, recipe, Math.min(amount, makeable(player.getInventory(), recipe)),
          Number.isInteger(productSlot) ? { productSlot } : undefined);
      },
    },
    { mode: MAKE_MENU_MODE, maxAmount: Math.max(1, ...recipes.map((recipe) => makeable(player.getInventory(), recipe))), lastAmount: Math.max(1, ...recipes.map((recipe) => makeable(player.getInventory(), recipe))) },
  ));
}

/** Prepare on a half baked gnomebowl offers each bowl that bowl can become. */
function prepareGnomebowl(event) {
  if (event.itemId !== Common.gameval("obj", "half_baked_bowl")) return;
  const recipes = BOWL_HALVES.map((productId) => Common.recipeForProduct(productId)).filter(Boolean);
  if (recipes.length === 0) return;
  event.handled = true;
  if (recipes.length === 1) {
    offer(event.player, recipes[0]);
    return;
  }
  offerChoice(event.player, recipes, () => undefined);
}

module.exports = Object.assign(function attachRecipes(api) {
  api.onItemOnItem(useItemOnItem, { noted: false });
  api.onItemAction("Half baked bowl", { Prepare: prepareGnomebowl });
}, { offer, makeable });
