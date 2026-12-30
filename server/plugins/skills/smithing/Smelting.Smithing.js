/**
 * Smelting at a furnace: the Smelt menu (the shared skillmulti CreationMenu), ore used on a
 * furnace, and the smelt loop. A carried coal bag's coal is used after the inventory's
 * (docs/storage-items.md).
 *
 * Captured (rsprox, docs/smithing.md): choosing a bar plays human_furnace (899) with sound 2725
 * and the "You smelt ..." message on the same tick; the bar, "You retrieve a bar of ..." and
 * the XP come 4 ticks later with human_furnace again, and the next ore starts on the 5th. Iron
 * fails half the time: "The ore is too impure and you fail to refine it." These lines are on the
 * spam channel. With no ore at all the furnace says "You don't have any ore to smelt." in a
 * message box.
 *
 * Smithing catalyst (https://oldschool.runescape.wiki/w/Smithing_catalyst): carried while
 * smelting a bar that uses coal, at a furnace or with Superheat Item, one catalyst per bar
 * halves the bar's coal and doubles its experience. Without enough catalysts or coal for that,
 * the bar is smelted normally. The Wiki gives no message for it.
 */
const Core = require("./Core.Smithing");
const Data = require("./Data.Smithing");
const Sessions = require("./Sessions.Smithing");
const Common = require("./Common.Smithing");
const { actionExperience } = require("../SkillActions");
const { startTranscript } = require("../../quests/QuestRuntime");

let api = null;
/** Bartak's furnace in Dorgesh-Kaan (dorgesh_blacksmith_furnace_combine at 2710,5277): smelting there earns his warning instead. */
const BARTOK_FURNACE_ID = 22721;
const BARTOK_NPC_ID = 2294;
const BARTOK_VARIANT = "when-trying-to-smelt-ores-at-the-furnace-near-bartak";

function bartakWarning(player) {
  startTranscript(api, player, BARTOK_NPC_ID, "Bartak", BARTOK_VARIANT, null, null);
}
const { animation, spam } = Common;

// Wiki: goldsmith gauntlets (or the Smithing or max cape) raise gold bar XP from 22.5 to 56.2.
const GOLDSMITH_GAUNTLETS_BONUS_XP = 33.7;
const SMELT_MENU_MODE = 13; // skillmulti Smelt, cache enum 1809
const SMELT_TITLE = "What would you like to smelt?";
const LOVAKITE_FURNACE = "Lovakite furnace";
/** Locs that smelt as an ordinary furnace, under whatever name (data/furnaces.json). */
const FURNACE_NAMES = Object.freeze(require("../data/furnaces.json").names);
const NO_ORE_MESSAGE = "You don't have any ore to smelt.";
const SMELT_INTERVAL_TICKS = 5;
const SMELT_FINISH_TICKS = 4;
/** The skillmulti list's quantity cap, also what the old menu clamped to. */
const MAX_QUANTITY = 28;

/** Every furnace loc, for the bots' object catalog. Filled in when the plugin registers. */
const FURNACE_OBJECT_IDS = new Set();

/** The list's op flags (Make 1/5/10/X/All, bits 1-5); the CreationMenu sends the same. */
const SMELTING_SKILLMULTI_OP_FLAGS = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5);

/** The skillmulti list sends the chosen quantity itself; a bare click sends 0 (make one). */
function quantityForSmeltAction(action) {
  return Number.isInteger(action) && action > 0 ? Math.min(action, MAX_QUANTITY) : 1;
}

/** What a carried container (the coal bag) holds of an ingredient ("storage:amount"). */
function storedAmount(player, itemId) {
  const request = { player, itemId, amount: 0 };
  Core.api.emitCustomEvent("storage:amount", request);
  return request.amount;
}

function available(player, itemId) {
  return player.getInventory().getAmount(itemId) + storedAmount(player, itemId);
}

function hasIngredients(player, recipe) {
  return recipe.ingredients.every(([itemId, amount]) => available(player, itemId) >= amount);
}

/** How many of a recipe the player's ore (and coal bag) covers: the catalysed bars first, then the rest. */
function batches(player, recipe) {
  const left = new Map();
  const have = (itemId) => (left.has(itemId) ? left.get(itemId) : available(player, itemId));
  const covered = (candidate) => Math.min(...candidate.ingredients.map(([itemId, amount]) => Math.floor(have(itemId) / amount)));
  const catalysed = withCatalyst(player, recipe);
  if (catalysed === recipe) return covered(recipe);
  const first = covered(catalysed);
  for (const [itemId, amount] of catalysed.ingredients) left.set(itemId, have(itemId) - amount * first);
  return first + covered(recipe);
}

/** The recipe with a catalyst: half the coal, one catalyst, double XP. Unchanged for bars without coal. */
function withCatalyst(player, recipe) {
  const { COAL, SMITHING_CATALYST } = Core.ItemIdentifiers;
  if (recipe.catalysed || !recipe.ingredients.some(([itemId]) => itemId === COAL)) return recipe;
  if (!player.getInventory().contains(SMITHING_CATALYST)) return recipe;
  const ingredients = recipe.ingredients.map(([itemId, amount]) => [itemId, itemId === COAL ? Math.ceil(amount / 2) : amount]);
  return { ...recipe, ingredients: [...ingredients, [SMITHING_CATALYST, 1]], catalysed: true };
}

/** The catalyst's recipe when the player has its ingredients, otherwise the recipe itself. */
function resolveCatalyst(player, recipe) {
  const catalysed = withCatalyst(player, recipe);
  return catalysed !== recipe && hasIngredients(player, catalysed) ? catalysed : recipe;
}

/** Wiki (Coal bag): the inventory's coal goes first, then the bag's ("storage:take"). */
function consumeIngredients(player, recipe, saveCoal = false) {
  const inventory = player.getInventory();
  for (const [itemId, required] of recipe.ingredients) {
    const amount = saveCoal && itemId === Core.ItemIdentifiers.COAL ? required - 1 : required;
    const held = Math.min(amount, inventory.getAmount(itemId));
    if (held > 0) inventory.deleteNumber(itemId, held);
    if (amount > held) Core.api.emitCustomEvent("storage:take", { player, itemId, amount: amount - held, taken: 0 });
  }
}

function smeltingXp(player, recipe) {
  if (recipe.catalysed) return recipe.xp * 2;
  if (recipe.barId !== Core.ItemIdentifiers.GOLD_BAR) return recipe.xp;
  const gloves = player.getEquipment().get(Core.Equipment.HANDS_SLOT)?.getId?.();
  const cape = { player, skill: "SMITHING", result: false };
  Core.api.emitCustomEvent("skillcape:has-perk", cape);
  const boosted = gloves === Core.ItemIdentifiers.GOLDSMITH_GAUNTLETS || cape.result === true;
  return boosted ? recipe.xp + GOLDSMITH_GAUNTLETS_BONUS_XP : recipe.xp;
}

function statement(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = Core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

function levelOf(player, recipe) {
  if (!recipe.skill || recipe.skill === Core.Skill.SMITHING) return Common.smithingLevel(player);
  return player.getSkillManager().getCurrentLevel(recipe.skill);
}

/**
 * The Gold bar choice smelts Family Crest's 'perfect' gold ore when that is all the gold ore
 * the player has.
 */
function resolveRecipe(player, recipe) {
  if (recipe.barId !== Core.ItemIdentifiers.GOLD_BAR || hasIngredients(player, recipe)) return recipe;
  const perfect = Data.SMELTING_RECIPES.find((candidate) => candidate.barId === Core.ItemIdentifiers.PERFECT_GOLD_BAR);
  return perfect && hasIngredients(player, perfect) ? perfect : recipe;
}

/** Opens the cycle: the message, animation and sound; the ore goes in on the finish tick. */
function beginSmelt(player, recipe) {
  if (!hasIngredients(player, resolveCatalyst(player, recipe))) {
    player.sendMessage(recipe.missingMessage);
    return false;
  }
  if (recipe.smeltMessage) spam(player, recipe.smeltMessage);
  // Immediate recipes animate at the exchange below, once rather than twice.
  if ((recipe.finishDelay ?? SMELT_FINISH_TICKS) > 0) player.performAnimation(animation("human_furnace"));
  Core.Sounds.sendSound(player, Core.Sound.SMELTING);
  return true;
}

function finishSmelt(player, chosen, furnaceId) {
  const recipe = resolveCatalyst(player, chosen);
  if (!hasIngredients(player, recipe)) {
    player.sendMessage(recipe.missingMessage);
    return false;
  }
  // The full recipe must fit the player's supplies before a saving can apply.
  const saving = { player, recipe, saved: false };
  if (!recipe.catalysed && !recipe.quest && !recipe.furnace &&
      recipe.ingredients.some(([id, amount]) => id === Core.ItemIdentifiers.COAL && amount >= 2)) {
    Core.api.emitCustomEvent("smithing:coal-consumption", saving);
  }
  consumeIngredients(player, recipe, saving.saved === true);
  player.performAnimation(animation("human_furnace"));
  const inventory = player.getInventory();
  for (const [itemId, amount] of recipe.byproducts ?? []) inventory.addItem(new Core.Item(itemId, amount));
  // A second bar (Varrock armour) sets `secondRecipe`, the recipe its ingredients were taken by.
  const outcome = { player, recipe, base: chosen, furnaceId, success: Math.random() < (recipe.successChance ?? 1), bars: 1 };
  Core.api.emitCustomEvent("smithing:smelt-outcome", outcome);
  if (!outcome.success) Core.api.emitCustomEvent("smithing:smelt-failure", outcome);
  if (!outcome.success) {
    spam(player, recipe.failMessage);
    return true;
  }
  const skill = recipe.skill ?? Core.Skill.SMITHING;
  inventory.addItem(new Core.Item(recipe.barId, outcome.bars));
  const extraXp = (outcome.bars - 1) * smeltingXp(player, outcome.secondRecipe ?? recipe);
  const baseXp = smeltingXp(player, recipe) + extraXp;
  const xp = skill === Core.Skill.SMITHING && !recipe.quest
    ? actionExperience(Core.api, player, "SMITHING", recipe.barId, baseXp) : baseXp;
  player.getSkillManager().addExperiences(skill, xp);
  // An empty one is sent too: live's 'perfect' gold bar comes with an empty spam line.
  if (typeof recipe.retrieveMessage === "string") spam(player, recipe.retrieveMessage);
  Core.api.emitCustomEvent("smelting:success", { player, skill, itemId: recipe.barId, furnaceId });
  Common.produced(player, skill, recipe.barId, outcome.bars, baseXp, "smelt");
  return true;
}

/** Why this player can't make a recipe's bar on this world or before its quest, or null; also asked by Superheat Item. */
function recipeRefusal(player, recipe) {
  if (recipe.members && !Core.WorldDefinition.isMembersWorld()) return "You need to be on a members world to smelt that bar.";
  if (recipe.quest && !Core.questComplete(player, recipe.quest)) return `You need to complete ${Data.questName(recipe.quest)} to smelt ${recipe.barPhrase}.`;
  return null;
}

function startSmelting(player, chosen, amount, furnaceId = -1) {
  if (!chosen || !Number.isInteger(amount) || amount <= 0) return false;
  const recipe = resolveRecipe(player, chosen);
  const refusal = recipeRefusal(player, recipe);
  if (refusal) {
    player.sendMessage(refusal);
    return false;
  }
  if (levelOf(player, recipe) < recipe.level) {
    statement(player, `You need a Smithing level of ${recipe.level} to smelt ${recipe.barPhrase}.`);
    return false;
  }
  if (!hasIngredients(player, resolveCatalyst(player, recipe))) {
    player.sendMessage(recipe.missingMessage);
    return false;
  }
  Sessions.start(player, {
    type: "smelt",
    // Molten glass is a Crafting recipe at the same furnace: its batching is Crafting's question.
    skill: recipe.skill ?? Core.Skill.SMITHING,
    remaining: amount,
    firstDelay: recipe.firstDelay ?? 0,
    interval: recipe.interval ?? SMELT_INTERVAL_TICKS,
    finishDelay: recipe.finishDelay ?? SMELT_FINISH_TICKS,
    begin: (smelter) => beginSmelt(smelter, recipe),
    step: (smelter) => finishSmelt(smelter, recipe, furnaceId),
  });
  return true;
}

function isSmeltingActive(player) {
  return Sessions.typeOf(player) === "smelt";
}

/** Other furnace products (cannonballs) offered beside the bars: (player, furnaceId) => [{ itemId, most, start }]. */
const MENU_EXTRAS = [];

function addMenuEntries(provider) {
  MENU_EXTRAS.push(provider);
}

function extraEntries(player, furnaceId = -1) {
  return MENU_EXTRAS.flatMap((provider) => provider(player, furnaceId));
}

/** entries: [{ itemId, most, start(player, amount) }], shown in order. */
function openMenu(player, entries) {
  const { CreationMenu } = Core;
  const byItem = new Map(entries.map((entry) => [entry.itemId, entry]));
  const most = Math.max(1, ...entries.map((entry) => entry.most));
  player.getPacketSender().sendCreationMenu(
    new CreationMenu(SMELT_TITLE, [...byItem.keys()], { execute: (itemId, amount) => byItem.get(itemId)?.start(player, amount) }, {
      mode: SMELT_MENU_MODE,
      maxAmount: Math.min(most, MAX_QUANTITY),
    })
  );
}

function recipeEntries(player, recipes, furnaceId) {
  return recipes.map((recipe) => ({
    itemId: recipe.barId,
    most: batches(player, resolveRecipe(player, recipe)),
    start: (smelter, amount) => startSmelting(smelter, recipe, amount, furnaceId),
  }));
}

/** "Smelt" on a furnace: the menu lists every bar; with nothing to smelt, a message box instead. */
function smelt({ player, objectId }) {
  const hasOre = Data.SMELTING_RECIPES.some((recipe) => !recipe.skill && !recipe.furnace && recipe.ingredients.some(([id]) => id !== Core.ItemIdentifiers.COAL && available(player, id) > 0));
  // Bartak's furnace (22721) offers no Smelt action in the cache, so this click never reaches
  // here in play; the gate stays ore-only so a future action there cannot swallow glassmaking.
  if (objectId === BARTOK_FURNACE_ID && hasOre) return bartakWarning(player);
  const extras = extraEntries(player, objectId ?? -1);
  if (!hasOre && extras.length === 0) {
    const crafting = Data.SMELTING_RECIPES.filter((recipe) => recipe.skill && !recipe.furnace
      && (!recipe.members || Core.WorldDefinition.isMembersWorld()) && hasIngredients(player, recipe));
    if (crafting.length > 0) {
      const entries = recipeEntries(player, crafting, objectId);
      // Recording 4283: with one pair, Smelt makes glass directly.
      if (entries.length === 1 && entries[0].most === 1) entries[0].start(player, 1);
      else openMenu(player, entries);
      return;
    }
    statement(player, NO_ORE_MESSAGE);
    return;
  }
  // Family Crest's 'perfect' gold ore alone: the menu has only the Gold bar, as many as there is ore
  // (rsprox local recording 1002252 tick 1524).
  const perfect = perfectGoldRecipe();
  const otherOre = Data.SMELTING_RECIPES.some((recipe) => recipe !== perfect && !recipe.skill && !recipe.furnace
    && recipe.ingredients.some(([id]) => id !== Core.ItemIdentifiers.COAL && available(player, id) > 0));
  if (perfect && !otherOre && extras.length === 0 && hasIngredients(player, perfect)) {
    // One ore left smelts at once: live's Smelt at 1531 smelted the second ore one tick later, no menu (1532-1536).
    if (available(player, Core.ItemIdentifiers.PERFECT_GOLD_ORE) === 1) return void startSmelting(player, perfect, 1, objectId);
    const gold = Data.smeltMenuRecipes().filter((recipe) => recipe.barId === Core.ItemIdentifiers.GOLD_BAR);
    if (gold.length) return openMenu(player, recipeEntries(player, gold, objectId));
  }
  openMenu(player, [...recipeEntries(player, Data.smeltMenuRecipes(), objectId), ...extras]);
}

function perfectGoldRecipe() {
  return Data.SMELTING_RECIPES.find((candidate) => candidate.barId === Core.ItemIdentifiers.PERFECT_GOLD_BAR) ?? null;
}

/**
 * An item used on a furnace: a lone, unambiguous ore smelts once; otherwise ore opens the menu.
 * Sand, soda ash and 'perfect' gold ore,
 * which aren't on it, open a menu of their own product.
 */
function useOnFurnace(event) {
  const furnace = (event.definition ?? event.object.getDefinition()).getName();
  if (furnace === LOVAKITE_FURNACE) return smeltLovakite(event);
  const recipes = Data.SMELTING_RECIPES.filter((recipe) => !recipe.furnace
    && (!recipe.members || Core.WorldDefinition.isMembersWorld())
    && recipe.ingredients.some(([id]) => id === event.itemId));
  if (recipes.length === 0) return;
  // Bartak stops ore smelting at his furnace only: the warning is for a smithing ore (a
  // non-Crafting recipe's non-coal ingredient). Glassmaking and jewellery keep their
  // normal furnace paths below, as on other furnaces.
  if (furnaceIdOf(event) === BARTOK_FURNACE_ID
    && recipes.some((recipe) => !recipe.skill && recipe.ingredients.some(([id]) => id === event.itemId && id !== Core.ItemIdentifiers.COAL))) {
    event.handled = true;
    bartakWarning(event.player);
    return;
  }
  event.handled = true;
  // 'perfect' gold ore on the furnace smelts one bar at once (recording 1002185 ticks 9304, 9318, holding no other ore;
  // ours: the same with other ore carried).
  const perfect = perfectGoldRecipe();
  if (perfect && event.itemId === Core.ItemIdentifiers.PERFECT_GOLD_ORE) {
    startSmelting(event.player, perfect, 1, furnaceIdOf(event));
    return;
  }
  const ready = recipes.filter((recipe) => !recipe.skill && !recipe.notInMenu && hasIngredients(event.player, recipe));
  const singleOre = Data.SMELTING_RECIPES.filter((recipe) => !recipe.skill && !recipe.furnace)
    .every((recipe) => recipe.ingredients.every(([id]) => available(event.player, id) === (id === event.itemId ? 1 : 0)));
  // A single ore used on the furnace needs no quantity choice; Smelt keeps its menu.
  if (singleOre && ready.length === 1 && extraEntries(event.player).length === 0) {
    startSmelting(event.player, ready[0], 1, furnaceIdOf(event));
    return;
  }
  const offMenu = recipes.filter((recipe) => recipe.notInMenu);
  if (offMenu.length > 0) openMenu(event.player, recipeEntries(event.player, offMenu, furnaceIdOf(event)));
  else smelt({ player: event.player, objectId: furnaceIdOf(event) });
}

function furnaceIdOf(event) {
  return event.objectId ?? event.object?.getId?.() ?? -1;
}

/** The Lovakengj furnace smelts lovakite only (Wiki: Lovakite bar). */
function smeltLovakite(event) {
  const recipes = Data.SMELTING_RECIPES.filter((recipe) => recipe.furnace === LOVAKITE_FURNACE);
  if (event.itemId !== undefined && !recipes.some((recipe) => recipe.ingredients.some(([id]) => id === event.itemId))) return;
  if (event.itemId !== undefined) event.handled = true;
  if (!recipes.some((recipe) => available(event.player, recipe.ingredients[0][0]) > 0)) {
    statement(event.player, NO_ORE_MESSAGE);
    return;
  }
  openMenu(event.player, recipeEntries(event.player, recipes, furnaceIdOf(event)));
}

function fillFurnaceIds() {
  for (const [name, id] of Object.entries(Core.ObjectIdentifiers)) {
    if (/^(SMALL_)?FURNACE(_\d+)?$/.test(name) && Number.isInteger(id)) FURNACE_OBJECT_IDS.add(id);
  }
}

/**
 * "smithing:bar-for-ore": the bar an ore smelts into and its XP, for content that smelts as it mines (a
 * league relic): the furnace recipe whose main ore it is (its first ingredient), so coal, a steel bar's
 * second ingredient, smelts into nothing. An optional outputId selects that bar's recipe.
 */
function answerBarForOre(request) {
  const recipe = Data.SMELTING_RECIPES.find((candidate) =>
    !candidate.furnace && candidate.ingredients[0]?.[0] === request.oreId &&
    (request.outputId == null || candidate.barId === request.outputId));
  if (!recipe) return;
  request.barId = recipe.barId;
  request.xp = recipe.xp;
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  api.onServerStartup(fillFurnaceIds);
  api.onCustomEvent("smithing:bar-for-ore", answerBarForOre);
  // Some furnaces (e.g. Tutorial Island 10082) only offer "Use".
  for (const name of FURNACE_NAMES) api.onObjectInteraction(name, { Smelt: smelt, Use: smelt });
  api.onObjectInteraction(LOVAKITE_FURNACE, { Smelt: smeltLovakite });
};

Object.assign(module.exports, {
  answerBarForOre,
  FURNACE_NAMES,
  FURNACE_OBJECT_IDS,
  SMELTING_SKILLMULTI_OP_FLAGS,
  quantityForSmeltAction,
  hasIngredients,
  consumeIngredients,
  batches,
  withCatalyst,
  resolveCatalyst,
  smeltingXp,
  recipeRefusal,
  startSmelting,
  isSmeltingActive,
  useOnFurnace,
  addMenuEntries,
  openMenu,
  statement,
});
