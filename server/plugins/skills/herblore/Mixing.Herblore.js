/**
 * Using one ingredient on another: herb into a vial, secondary into an unfinished potion, and
 * the potions finished potions upgrade into. Recipes, levels, XP and ticks are the Wiki's
 * (plugins/skills/data/herblore.json); animation, sound and messages are from rsprox captures.
 */
const Common = require("./Common.Herblore");
const { actionExperience, scheduledTicks, recipeItemFacts, recipeOutput, recipeGranted } = require("../SkillActions");

/** Mixing a secondary into a potion (rsprox captures; the vial and unfinished potion steps). */
const COMBINE_LEVEL_MESSAGE = (level) => `You need a Herblore level of ${level} to combine those.`;
/** Adding to a finished potion (rsprox captures). */
const UPGRADE_LEVEL_MESSAGE = (level) => `You need level ${level} Herblore to upgrade the potion.`;
/** Super antifire without Dragon Slayer II or Primula's lesson (rsprox 3279, Grid Master world). */
const SUPER_ANTIFIRE_QUEST_MESSAGE = "You don't know how to make super antifire potions yet. Maybe someone can teach you.";

/**
 * An open reagent pouch near a bank ("reagent-pouch:supply" { player, id, amount }). Nothing
 * answers when the pouch is closed, away from a bank, or does not hold that secondary.
 */
function pouchHeld(player, id) {
  const request = { player, id, amount: 0 };
  Common.api.emitCustomEvent("reagent-pouch:supply", request);
  return Math.max(0, Number(request.amount) | 0);
}

/**
 * Wiki (Reagent pouch): near a bank, one secondary in the inventory starts the potion and the
 * rest come from the open pouch. With none in the inventory the pouch is not used.
 */
function available(player, id) {
  const plain = Common.plainAmount(player.getInventory(), id);
  return plain >= 1 ? plain + pouchHeld(player, id) : plain;
}

/** Whether the player carries the tool a recipe needs, if any (`tool`: the pestle and mortar for anti-odour salt). */
function hasTool(player, recipe) {
  return !recipe.tool || player.getInventory().contains(Common.gameval("obj", recipe.tool));
}

function hasIngredients(player, recipe) {
  return hasTool(player, recipe) && recipe.ingredients.every(({ id, count }) => available(player, id) >= count);
}

/**
 * Wiki (Reagent pouch): the open pouch is used before the inventory, so one snape grass
 * plus a pouch of 26 still makes 26 potions and leaves that grass. The pouch stays unused
 * when the inventory holds none, because available() does not count it then.
 */
function takeConsumed(player, id, count) {
  const request = { player, id, count, taken: 0 };
  Common.api.emitCustomEvent("reagent-pouch:take", request);
  const rest = count - request.taken;
  if (rest > 0) Common.takePlain(player.getInventory(), id, rest);
}

/** Whether restricted copies are all that keeps the inventory from the recipe. */
function onlyRestrictedShort(inventory, recipe) {
  return recipe.ingredients.every(({ id, count }) => inventory.getAmount(id) >= count);
}

/** The product's dose count, from its name ("Sanfew serum(4)"). */
function dose(productId) {
  return /\((\d)\)$/.exec(Common.core.ItemDefinition.forId(productId)?.getName?.() ?? "")?.[1];
}

function message(recipe) {
  return recipe.message
    .replace("{count}", String(recipe.ingredients[recipe.ingredients.length - 1].count))
    .replace("{doses}", dose(recipe.productId) ?? "1");
}

function recipeKey(recipe) {
  return `herblore:mix:${recipe.ingredients.map(({ id, count }) => `${id}x${count}`).join(",")}:${recipe.productId}`;
}

function canResolveRecipe(recipe) {
  return !recipe.quest && !recipe.unlock && recipe.questStage == null && !recipe.manual
    && !recipe.nonBoostable && recipe.xp > 0;
}

function collectRecipes({ recipes }) {
  const mixes = Common.allRecipes();
  const ingredients = new Set(mixes.flatMap((mix) => mix.ingredients.map(({ id }) => id)));
  for (const recipe of mixes) {
    if (!canResolveRecipe(recipe)) continue;
    const facts = recipeItemFacts(Common.api, recipe.productId);
    if (!facts) continue;
    recipes.push({ ...facts, key: recipeKey(recipe), itemId: recipe.productId, skill: "herblore",
      source: "mix", level: recipe.level, members: true, amount: recipe.amount ?? 1,
      usedAsIngredient: ingredients.has(recipe.productId) });
  }
}

/** The mixing animation and sound; a recipe with a pestle and mortar grinds instead, with the same sound (Ours). */
function playMix(player, recipe) {
  Common.animate(player, recipe.tool ? "human_herbing_grind" : Common.MIX_ANIMATION);
  Common.sound(player, Common.MIX_SOUND);
}

/**
 * One potion: the ingredients go, the product (and any emptied vials) come, with XP. A grimy herb
 * the Herblore cape cleans on the way in says so and gives its cleaning XP, without the mixing
 * animation or sound (rsprox captures).
 */
function makeOne(player, recipe) {
  const inventory = player.getInventory();
  if (!hasIngredients(player, recipe)) return false;
  // Content may keep an ingredient or change the product ("herblore:mix", a league relic's saved secondaries and 4-dose
  // potions, the amulet of chemistry's extra dose); `stop`, set by a "herblore:made" listener, ends the batch after this potion.
  const mix = {
    player, recipe, productId: recipe.productId,
    consume: recipe.ingredients.map((item) => ({ ...item })), returns: recipe.returns.map((item) => ({ ...item })),
  };
  Common.api.emitCustomEvent("herblore:adjust-consumption", mix);
  Common.api.emitCustomEvent("herblore:mix", mix);
  Common.api.emitCustomEvent("herblore:adjust-output", mix);
  // A listener may have changed what is taken: it still has to be there as unrestricted copies.
  if (!mix.consume.every(({ id, count }) => count <= 0 || available(player, id) >= count)) return false;
  const key = recipeKey(recipe);
  const outputId = mix.productId === recipe.productId && canResolveRecipe(recipe)
    ? recipeOutput(Common.api, player, key, mix.productId, recipe.amount ?? 1) : mix.productId;
  for (const { id, count } of mix.consume) if (count > 0) takeConsumed(player, id, count);
  inventory.refreshItems();
  inventory.addItem(new Common.core.Item(outputId, recipe.amount ?? 1));
  for (const { id, count } of mix.returns) if (count > 0) inventory.addItem(new Common.core.Item(id, count));
  if (recipe.cleaned) {
    Common.spam(player, `You clean the ${Common.core.ItemDefinition.forId(recipe.cleaned.grimyId).getName()}.`);
    Common.addXp(player, recipe.cleaned.xp);
  } else {
    playMix(player, recipe);
  }
  if (outputId === mix.productId && recipe.message) Common.spam(player, message(recipe));
  recipeGranted(Common.api, player, key, mix.productId, outputId, recipe.amount ?? 1);
  const baseDose = dose(recipe.productId);
  const xp = baseDose && recipe.xp > 0 ? actionExperience(Common.api, player, "HERBLORE", mix.productId, recipe.xp) : recipe.xp;
  Common.addXp(player, xp);
  Common.api.emitCustomEvent("herblore:made", { player, itemId: mix.productId, mix });
  // `herblore:extra-dose` { player, itemId }: a recipe's 3-dose potion that came out 4-dose (the amulet of chemistry,
  // a league relic): "Make a 4 dose potion that was originally supposed to be a 3 dose potion".
  if (mix.productId !== recipe.productId && baseDose === "3" && dose(mix.productId) === "4") {
    Common.api.emitCustomEvent("herblore:extra-dose", { player, itemId: mix.productId });
  }
  Common.api.emitCustomEvent("skills:produced", { player, skill: Common.core.Skill.HERBLORE, itemId: outputId, amount: recipe.amount ?? 1, xp: recipe.xp, kind: "mix" });
  // A "herblore:made" listener may end the batch after this potion (an amulet of chemistry that crumbled, set to stop).
  return mix.stop !== true;
}

/** The vials an unfinished potion starts from (herblore.json): water, blood and coconut milk. */
const UNFINISHED_VIALS = ["vial_water", "vial_blood", "vial_coconut_milk"];

/**
 * Wiki (Herblore cape): "while the cape is equipped, grimy herbs can be used to create unfinished potions", if the
 * player could clean them; these are the clean herb's unfinished-potion recipes taking the grimy herb instead. A grimy
 * herb never finishes a potion (a grimy torstol on an anti-venom, or with the three super potions).
 */
function capeRecipes(player, firstId, secondId) {
  for (const [grimyId, otherId] of [[firstId, secondId], [secondId, firstId]]) {
    const herb = Common.herbFor(grimyId);
    if (!herb || Common.level(player) < herb.level || !Common.wearsHerbloreCape(player)) continue;
    if (!UNFINISHED_VIALS.some((name) => Common.gameval("obj", name) === otherId)) continue;
    return Common.recipesWith(herb.cleanId, otherId).map((recipe) => ({
      ...recipe,
      cleaned: herb,
      ingredients: recipe.ingredients.map((item) => item.id === herb.cleanId ? { ...item, id: grimyId } : item),
    }));
  }
  return [];
}

/**
 * What a recipe takes, when the player is short of something (rsprox captures, recording 1438:
 * one araxyte venom sac on an anti-venom+(4)).
 */
function missingIngredients(recipe) {
  const { ItemDefinition } = Common.core;
  const list = recipe.ingredients.map(({ id, count }) => `${count} x ${ItemDefinition.forId(id).getName()}`);
  return `You don't have the right ingredients: ${list.join(" ")}`;
}

/** The recipe these two items make for this player, or null after saying why not. */
function chooseRecipe(player, recipes) {
  if (!Common.canUseHerblore(player)) return null;
  const known = recipes.filter((recipe) => (!recipe.quest || Common.questDone(player, recipe.quest))
    && (!recipe.unlock || Common.unlocked(player, recipe.unlock))
    && (recipe.questStage == null || (Common.questStage(player, recipe.questKey) ?? 0) >= recipe.questStage));
  if (known.length === 0) {
    // A recipe content teaches can carry its own refusal (Wiki, Unfinished potion (Rogue's Purse)).
    const locked = recipes.find((recipe) => recipe.lockedMessage)?.lockedMessage;
    player.sendMessage(locked ?? (recipes.some((recipe) => recipe.quest === "dragon_slayer_ii")
      ? SUPER_ANTIFIRE_QUEST_MESSAGE : "Nothing interesting happens."));
    return null;
  }
  const level = Common.level(player);
  const able = known.filter((recipe) => (recipe.nonBoostable
    ? player.getSkillManager().getMaxLevel(Common.core.Skill.HERBLORE) : level) >= recipe.level);
  if (able.length === 0) {
    const lowest = known[0];
    // rsprox_transcripts/227/910269.txt tick 22640, 237/01098.txt: the combine refusal is a messagebox
    // (229) with its type=mesbox chat line; the upgrade refusal is a game message (227/910306.txt).
    if (lowest.upgrade) player.sendMessage(UPGRADE_LEVEL_MESSAGE(lowest.level));
    else Common.mesbox(player, COMBINE_LEVEL_MESSAGE(lowest.level));
    return null;
  }
  const recipe = able.find((candidate) => hasIngredients(player, candidate));
  if (!recipe) {
    // The right ingredients, but some only as preset copies: refuse rather than turn them into plain ones.
    if (able.some((candidate) => onlyRestrictedShort(player.getInventory(), candidate))) player.sendMessage(Common.PRESET_REFUSAL);
    else Common.mesbox(player, missingIngredients(able[0]));
  }
  return recipe ?? null;
}

/** How many of the recipe the inventory holds, counting an open pouch near a bank after the first secondary. */
function makeable(player, recipe) {
  return Math.min(...recipe.ingredients.map(({ id, count }) => Math.floor(available(player, id) / count)));
}

/**
 * Makes `amount` (rsprox captures): the animation and sound as the menu closes, the first potion
 * a tick later and the next every `ticks` (1 for unfinished potions, 2 for most, 3 for forgotten
 * brew and extended anti-venom+). A grimy herb the cape cleans starts at once and goes every tick
 * (its recipes are unfinished potions, 1 tick), without the animation. Common.run's first step is
 * the tick after the confirm, so a `wait` of 1 makes the first potion there.
 */
function start(player, recipe, amount) {
  Common.core.TaskManager.cancelTasks(player.getIndex());
  let remaining = amount;
  if (recipe.cleaned) {
    if (!makeOne(player, recipe) || --remaining <= 0) return;
  } else {
    playMix(player, recipe);
  }
  let wait = 1;
  Common.run(player, () => {
    if (--wait > 0) return true;
    // Content may make several potions in the one cycle ("skills:actions-per-cycle").
    const actions = Common.actionsPerCycle(player, "mix", recipe);
    for (let done = 0; done < actions; done++) {
      if (!makeOne(player, recipe)) return false;
      if (--remaining <= 0) return false;
    }
    wait = scheduledTicks(Common.api, player, Common.core.Skill.HERBLORE, recipe.ticks);
    return remaining > 0;
  });
}

/**
 * The skillmulti menus as captured: "How many do you wish to make?" (clientscript 2046's first
 * argument 0) showing the product, or for a recipe with `"menu": "upgrade"` (amylase, crushed
 * crystal) "How many would you like to upgrade?" (15) showing the potion it upgrades; the most
 * the inventory makes is both the limit and the amount it opens on. With only one to make, or a
 * manual recipe such as a Sanfew step or a barbarian mix, it is made at once; a barbarian mix
 * gets the menu when the player's "Make-X barbarian potions" setting is on.
 */
const MAKE_MENU = { title: "How many do you wish to make?", mode: 0 };
/** settings_barbarian_potion_makex: All Settings "Make-X barbarian potions" (off: one at a time). */
const BARBARIAN_MAKEX_VARBIT = 5983;
const isBarbarianMix = (recipe) => typeof recipe.unlock === "string" && recipe.unlock.startsWith("barbarian_herblore");
const UPGRADE_MENU = { title: "How many would you like to upgrade?", mode: 15 };

function offer(player, recipe) {
  const most = makeable(player, recipe);
  const barbarianMakeX = isBarbarianMix(recipe) && player.getPacketSender().getVarbit(BARBARIAN_MAKEX_VARBIT) === 1;
  if ((recipe.manual && !barbarianMakeX) || most <= 1) {
    makeOne(player, recipe);
    return;
  }
  const { CreationMenu } = Common.core;
  const upgrade = recipe.menu === "upgrade";
  const { title, mode } = upgrade ? UPGRADE_MENU : MAKE_MENU;
  const shownId = upgrade ? recipe.ingredients[0].id : recipe.productId;
  player.getPacketSender().sendCreationMenu(new CreationMenu(
    title,
    [shownId],
    { execute: (_itemId, amount) => start(player, recipe, Math.min(amount, makeable(player, recipe))) },
    { mode, maxAmount: most, lastAmount: most },
  ));
}

function mix(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const refusal = Common.repeatMessage(usedItemId, usedWithItemId);
  if (refusal) {
    event.handled = true;
    player.sendMessage(refusal);
    return;
  }
  const found = Common.recipesWith(usedItemId, usedWithItemId);
  const recipes = found.length > 0 ? found.filter((recipe) => hasTool(player, recipe)) : capeRecipes(player, usedItemId, usedWithItemId);
  if (recipes.length === 0) return;
  event.handled = true;
  const recipe = chooseRecipe(player, recipes);
  if (recipe) offer(player, recipe);
}

module.exports = function attachMixing(api) {
  api.onItemOnItem(mix, { noted: false });
  api.onCustomEvent("skilling:recipe-catalog", collectRecipes);
};
