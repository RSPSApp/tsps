/**
 * Sewing leather, snakeskin, Xerician fabric, hides and splitbark with a needle, the Hunters' Guild meat and fur
 * pouches from fur, and the armour made by
 * adding something to a finished piece: studs, kebbit claws, and hides nailed onto a shield.
 *
 * Wiki (Leather, Thread, Crafting#Armour) and rsprox captures (recordings 1854, 1857, 1858,
 * 3276): a needle on leather, hard leather or dragon leather opens the skillmulti menu
 * ("How many do you wish to make?", up to the leather carried). Every 3 ticks the player
 * makes one item ("You make ..."), the first 2 ticks after choosing it. A reel of thread lasts
 * five items ("You use up one of your reels of thread."); a costume needle needs none. Items
 * above the player's level stay in the menu and answer with a message box when chosen.
 *
 * Splitbark takes bark and fine cloth together (Wiki: Splitbark armour and each piece's Creation
 * table: levels 60-62, 3 ticks, a needle with thread or a costume needle with none). No recording
 * shows it, so its menu, animation, "You make ..." line and thread use are ours, as leather's.
 */
const Shared = require("./Shared.Crafting");
const SkillActions = require("../SkillActions");
// A combine takes its pieces by id and gives a fresh product: only plain copies count, so a preset piece (PvP
// presets) can't come out as a plain, tradeable one.
const { plainAmount, takePlain, PRESET_TEXT } = require("../../items/PoweredStaff");

const THREAD_USES_ATTRIBUTE = "crafting:thread-uses";
const CRAFTS_PER_THREAD = 5;
const NEEDLE_DELAY_TICKS = 4;
const KEBBIT_CLAWS_DELAY_TICKS = 3;
const LEATHER_MENU_TITLE = "How many do you wish to make?";
// skillmulti_setup's first argument for leather menus, as captured.
const LEATHER_MENU_MODE = 0;
/** human_leather_crafting. */
const LEATHER_CRAFTING_ANIMATION_ID = 1249;

let tables = null;

/** The needles and recipes from crafting.json, with cache ids, built on first use. */
function data() {
  if (tables) return tables;
  const { ItemIds: I, Animation } = Shared.getCore();
  const { leather, combine, leatherKeyOnly = [] } = Shared.DATA;
  const keyOnly = new Set(leatherKeyOnly);
  // Each recipe's `needs` is every material one item takes: the keyed one, then its `materials`.
  const needle = (materialId) => (recipe) => ({
    ...recipe,
    itemId: Shared.itemId(recipe.item),
    needs: [[materialId, recipe.leather], ...(recipe.materials ?? []).map(([name, amount]) => [Shared.itemId(name), amount])],
  });
  // A needle on any material a menu's recipes take opens that menu (bark or fine cloth for splitbark).
  // A key-only group (mixed hide) is opened by its keyed material alone; its furs belong to the
  // Hunters' Guild pouches.
  const byMaterial = new Map();
  for (const [material, recipes] of Object.entries(leather)) {
    if (material === "$comment") continue;
    const materialId = Shared.itemId(material);
    const menu = recipes.map(needle(materialId));
    byMaterial.set(materialId, menu);
    if (keyOnly.has(material)) continue;
    for (const id of new Set(menu.flatMap((recipe) => recipe.needs.map(([needId]) => needId)))) byMaterial.set(id, menu);
  }
  return tables = {
    needles: new Set([I.NEEDLE, I.COSTUME_NEEDLE]),
    leather: byMaterial,
    combine: combine.recipes.map((recipe) => ({
      ...recipe,
      itemId: Shared.itemId(recipe.item),
      pair: recipe.pair.map(Shared.itemId),
      materials: (recipe.materials ?? []).map(([name, amount]) => [Shared.itemId(name), amount]),
      tools: (recipe.tools ?? []).map(Shared.itemId),
      animation: new Animation(recipe.seq),
    })),
    animation: new Animation(LEATHER_CRAFTING_ANIMATION_ID),
  };
}

function hasLeatherMaterials(player, recipe, needleId) {
  const I = Shared.getCore().ItemIds;
  const inventory = player.getInventory();
  return inventory.contains(needleId) &&
    (needleId === I.COSTUME_NEEDLE || inventory.contains(I.THREAD)) &&
    recipe.needs.every(([id, amount]) => inventory.getAmount(id) >= amount);
}

/**
 * The most items the menu offers. When every recipe takes the same materials (leather, dragonhide,
 * splitbark), it is the fewest carried of those materials. When the recipes take different
 * materials (mixed hide's four furs), it is the most any one recipe could make, so a player
 * carrying one fur type still gets a full batch; `startMaking`'s own check stops each piece.
 */
function menuMaximum(player, recipes) {
  const inventory = player.getInventory();
  const materialSet = (recipe) => recipe.needs.map(([id]) => id).sort().join(",");
  if (new Set(recipes.map(materialSet)).size > 1) {
    return Math.max(0, ...recipes.map((recipe) => Math.min(
      ...recipe.needs.map(([id, amount]) => Math.floor(inventory.getAmount(id) / amount)),
    )));
  }
  const materials = new Set(recipes.flatMap((recipe) => recipe.needs.map(([id]) => id)));
  return Math.min(...[...materials].map((id) => inventory.getAmount(id)));
}

/** One use of the carried reel; the fifth uses it up. A costume needle needs no thread. */
function useThread(player, needleId) {
  const I = Shared.getCore().ItemIds;
  const inventory = player.getInventory();
  if (needleId === I.COSTUME_NEEDLE) return;
  const stitch = { player, wear: true };
  Shared.getApi().emitCustomEvent("crafting:thread-wear", stitch);
  if (!stitch.wear) return;
  const uses = (player.getAttribute(THREAD_USES_ATTRIBUTE) ?? 0) + 1;
  if (uses < CRAFTS_PER_THREAD) {
    player.setAttribute(THREAD_USES_ATTRIBUTE, uses);
    return;
  }
  player.setAttribute(THREAD_USES_ATTRIBUTE, 0);
  inventory.deleteNumber(I.THREAD, 1);
  // rsprox captures: the craft and thread lines are spam (163 thread lines, e.g. rsprox_transcripts/227/01857.txt).
  Shared.spam(player, "You use up one of your reels of thread.");
}

/** `crafting:use-thread` { player, needleId? }: a sewing step another plugin owns uses the reel the same way. */
function useThreadRequest(request) {
  if (!request?.player) return;
  useThread(request.player, request.needleId ?? Shared.getCore().ItemIds.NEEDLE);
}

function recipeKey(recipe) {
  return `crafting:leather:${recipe.needs[0][0]}:${recipe.itemId}`;
}

function collectRecipes({ recipes }) {
  const { leather, combine } = data();
  const upgradeParts = new Set(combine.flatMap(({ pair }) => pair));
  for (const menu of new Set(leather.values())) {
    for (const recipe of menu) {
      const facts = SkillActions.recipeItemFacts(Shared.getApi(), recipe.itemId);
      if (!facts) continue;
      recipes.push({
        ...facts, key: recipeKey(recipe), itemId: recipe.itemId, amount: 1, level: recipe.level,
        skill: "crafting", source: "leather", materialId: recipe.needs[0][0],
        members: recipe.members === true || facts.members, usedAsIngredient: upgradeParts.has(recipe.itemId),
      });
    }
  }
}

function craftLeatherItem(player, recipe, needleId) {
  if (!hasLeatherMaterials(player, recipe, needleId)) return false;
  const inventory = player.getInventory();
  for (const [id, amount] of recipe.needs) inventory.deleteNumber(id, amount);
  const key = recipeKey(recipe);
  const itemId = SkillActions.recipeOutput(Shared.getApi(), player, key, recipe.itemId, 1);
  inventory.addItem(new (Shared.getCore().Item)(itemId, 1));
  Shared.addCraftingXp(player, recipe.xp);
  if (itemId === recipe.itemId) Shared.spam(player, `You make ${recipe.made}.`);
  SkillActions.recipeGranted(Shared.getApi(), player, key, recipe.itemId, itemId, 1);
  useThread(player, needleId);
  Shared.getApi().emitCustomEvent("crafting:made", { player, itemId: recipe.itemId });
  Shared.produced(player, itemId, 1, recipe.xp, "leather", recipe.needs);
  return true;
}

function startLeatherCrafting(player, recipe, amount, needleId) {
  if (Shared.craftingLevel(player) < recipe.level) {
    Shared.tooLowStatement(player, recipe.level, recipe.made);
    return;
  }
  // Wiki Tick_manipulation: a needle on leather with thread delays the skilling timer by 4 ticks (Make-X cleared).
  SkillActions.delaySkilling(Shared.getApi(), player, NEEDLE_DELAY_TICKS);
  // Items on ticks 2, 5, 8 ... after the choice; the animation restarts with each one.
  Shared.startMaking(player, {
    amount, startTick: 0, firstTick: 2, interval: 3, animation: data().animation, resetAnimation: true, kind: "leather",
    has: () => hasLeatherMaterials(player, recipe, needleId),
    make: () => craftLeatherItem(player, recipe, needleId),
  });
}

/** A needle (or costume needle) used on leather, in either order, opens the skillmulti menu. */
function handleNeedleOnLeather(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const I = Shared.getCore().ItemIds;
  const { needles, leather } = data();
  const needleId = needles.has(usedItemId) ? usedItemId : usedWithItemId;
  const materialId = needleId === usedItemId ? usedWithItemId : usedItemId;
  if (!needles.has(needleId) || !leather.has(materialId)) return;
  event.handled = true;
  const recipes = Shared.available(leather.get(materialId));

  const inventory = player.getInventory();
  if (needleId !== I.COSTUME_NEEDLE && !inventory.contains(I.THREAD)) {
    // ponytail: not in the captures or on the Wiki; replace with the live text when captured.
    const sewn = recipes[0]?.materials ? recipes[0].needs.map(([id]) => Shared.itemName(id).toLowerCase()).join(" and ") : "leather";
    player.sendMessage(`You need some thread to sew ${sewn}.`);
    return;
  }

  Shared.stopCrafting(player);
  Shared.openMakeMenu(player, {
    title: LEATHER_MENU_TITLE,
    mode: LEATHER_MENU_MODE,
    items: recipes,
    maxAmount: recipes.length ? menuMaximum(player, recipes) : inventory.getAmount(materialId),
    choose: (recipe, amount) => startLeatherCrafting(player, recipe, amount, needleId),
  });
}

/**
 * "crafting:sew-menu" { player, needleId, recipes, maxAmount, refuse? }: another plugin's hide sews as leather does (menu,
 * pace, animation, reel). A recipe is { itemId, needs: [[id, amount]], level, xp, made, label? }; for a choice that
 * cannot be made, `refuse(recipe)` tells the player why in the plugin's own way and returns true.
 */
function openSewMenu({ player, needleId, recipes, maxAmount, refuse }) {
  Shared.stopCrafting(player);
  Shared.openMakeMenu(player, {
    title: LEATHER_MENU_TITLE,
    mode: LEATHER_MENU_MODE,
    items: recipes,
    maxAmount,
    choose: (recipe, amount) => {
      if (!refuse?.(recipe)) startLeatherCrafting(player, recipe, amount, needleId);
    },
  });
}

// ------------------------------------------------------------------ Hunters' Guild pouches

let pouchTable = null;

/** crafting.json `huntersPouches`, with cache ids, built on first use. */
function pouchRecipes() {
  pouchTable ??= Shared.DATA.huntersPouches.recipes.map((recipe) => ({
    ...recipe,
    furId: Shared.itemId(recipe.fur),
    itemId: Shared.itemId(recipe.item),
    fromId: recipe.from ? Shared.itemId(recipe.from) : null,
  }));
  return pouchTable;
}

function pouchName(id) {
  return Shared.itemName(id).toLowerCase();
}

/** The messagebox the captures show ("You'll need a needle and some thread to craft a small meat pouch."). */
function pouchStatement(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = Shared.getCore();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

/** The objectbox, with the pouch it asks for (captured on the large meat pouch). */
function pouchItemStatement(player, itemId, text) {
  const { DialogueChainBuilder, ItemStatementDialogue } = Shared.getCore();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
}

function hasPouchParts(player, recipe, needleId) {
  const I = Shared.getCore().ItemIds;
  const inventory = player.getInventory();
  return inventory.contains(needleId) && (needleId === I.COSTUME_NEEDLE || inventory.contains(I.THREAD)) &&
    inventory.getAmount(recipe.furId) >= recipe.amount && (recipe.fromId === null || inventory.contains(recipe.fromId));
}

/**
 * The inputs go, then the pouch takes the first free slot (captured: a new pouch went to slot 0, freed
 * earlier, not to the fur's). Its contents, kept on the player by StorageItems, stay on an upgrade.
 */
function sewPouch(player, recipe, needleId) {
  if (!hasPouchParts(player, recipe, needleId)) return false;
  const inventory = player.getInventory();
  inventory.deleteNumber(recipe.furId, recipe.amount);
  if (recipe.fromId !== null) inventory.deleteNumber(recipe.fromId, 1);
  inventory.addItem(new (Shared.getCore().Item)(recipe.itemId, 1));
  Shared.addCraftingXp(player, recipe.xp);
  Shared.spam(player, `You make ${Shared.withArticle(pouchName(recipe.itemId))}.`);
  useThread(player, needleId);
  Shared.getApi().emitCustomEvent("crafting:made", { player, itemId: recipe.itemId });
  const used = [[recipe.furId, recipe.amount], ...(recipe.fromId !== null ? [[recipe.fromId, 1]] : [])];
  Shared.produced(player, recipe.itemId, 1, recipe.xp, "leather", used);
  return true;
}

/**
 * A needle on the fur, or the fur on the needle, makes one pouch with no menu (rsprox captures
 * pyre-fur-and-smallpouch-1/-2/-3, rev 242): human_leather_crafting at once, then 2 ticks later
 * "You make a small meat pouch." (spam), the pouch and the XP. Captured refusals: a needle without
 * thread gets a messagebox, "You'll need a needle and some thread to craft a small meat pouch.";
 * an upgrade without the closed pouch below (an open one doesn't count) an objectbox with that
 * pouch, "You need a small meat pouch to upgrade into a large pouch.". The fur pouches' lines
 * follow the meat pouches'; the level and too-little-fur lines are ours.
 */
function handleNeedleOnFur(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const { needles } = data();
  const needleId = needles.has(usedItemId) ? usedItemId : usedWithItemId;
  const furId = needleId === usedItemId ? usedWithItemId : usedItemId;
  if (!needles.has(needleId)) return;
  const recipe = Shared.available(pouchRecipes()).find((entry) => entry.furId === furId);
  if (!recipe) return;
  event.handled = true;
  const I = Shared.getCore().ItemIds;
  const inventory = player.getInventory();
  const made = pouchName(recipe.itemId);
  if (needleId !== I.COSTUME_NEEDLE && !inventory.contains(I.THREAD)) {
    pouchStatement(player, `You'll need a needle and some thread to craft ${Shared.withArticle(made)}.`);
    return;
  }
  if (recipe.fromId !== null && !inventory.contains(recipe.fromId)) {
    const size = made.split(" ")[0];
    pouchItemStatement(player, recipe.fromId, `You need ${Shared.withArticle(pouchName(recipe.fromId))} to upgrade into ${Shared.withArticle(size)} pouch.`);
    return;
  }
  if (Shared.craftingLevel(player) < recipe.level) {
    Shared.tooLowStatement(player, recipe.level, Shared.withArticle(made));
    return;
  }
  if (inventory.getAmount(furId) < recipe.amount) {
    // Ours: not captured.
    player.sendMessage(`You need ${recipe.amount} ${pouchName(furId)} to make ${Shared.withArticle(made)}.`);
    return;
  }
  Shared.stopCrafting(player);
  // The animation plays once, at the click; the pouch comes with its reset (captured).
  Shared.startMaking(player, {
    amount: 1, startTick: 0, firstTick: 2, interval: 3, animation: null, resetAnimation: true, kind: "leather",
    has: () => hasPouchParts(player, recipe, needleId),
    make: () => sewPouch(player, recipe, needleId),
  });
  player.performAnimation(data().animation);
}

/**
 * "crafting:sew-pouch" { player, furId }: another plugin's menu picked a pouch for this fur (A Ruff
 * Situation's grain-on-fox-fur menu offers "Small meat pouch."). It sews as a needle on the fur
 * would, with the held needle that can sew: a needle with thread, else the costume needle.
 */
function answerSewPouch(request) {
  const { player, furId } = request;
  const I = Shared.getCore().ItemIds;
  const inventory = player.getInventory();
  const needleId = inventory.contains(I.NEEDLE) && (inventory.contains(I.THREAD) || !inventory.contains(I.COSTUME_NEEDLE))
    ? I.NEEDLE
    : inventory.contains(I.COSTUME_NEEDLE) ? I.COSTUME_NEEDLE : null;
  if (needleId === null) return;
  const event = { player, usedItemId: needleId, usedWithItemId: furId, handled: false };
  handleNeedleOnFur(event);
  if (event.handled) request.handled = true;
}

function combineAmounts(recipe) {
  return recipe.pairAmounts ?? [1, 1];
}

/** A repaired Imcando hammer substitutes for a carried hammer, including when wielded. */
function hasCombineTool(player, toolId) {
  const { ItemIds: I, Equipment } = Shared.getCore();
  const inventory = player.getInventory();
  if (inventory.contains(toolId)) return true;
  if (toolId !== I.HAMMER) return false;
  const alternatives = [I.IMCANDO_HAMMER, I.IMCANDO_HAMMER_OFF_HAND_];
  const equipment = player.getEquipment?.();
  return alternatives.some((id) => inventory.contains(id) ||
    [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT].some((slot) => equipment?.get?.(slot)?.getId?.() === id));
}

function hasCombineMaterials(player, recipe) {
  const inventory = player.getInventory();
  const [first, second] = combineAmounts(recipe);
  return plainAmount(inventory, recipe.pair[0]) >= first && plainAmount(inventory, recipe.pair[1]) >= second &&
    (recipe.materials ?? []).every(([id, amount]) => plainAmount(inventory, id) >= amount) &&
    (recipe.tools ?? []).every((id) => hasCombineTool(player, id));
}

function combine(player, recipe) {
  if (!hasCombineMaterials(player, recipe)) return false;
  const inventory = player.getInventory();
  const [first, second] = combineAmounts(recipe);
  takePlain(inventory, recipe.pair[0], first);
  takePlain(inventory, recipe.pair[1], second);
  for (const [id, amount] of recipe.materials ?? []) takePlain(inventory, id, amount);
  inventory.addItem(new (Shared.getCore().Item)(recipe.itemId, 1));
  Shared.addCraftingXp(player, recipe.xp);
  Shared.produced(player, recipe.itemId, 1, recipe.xp, "leather", [[recipe.pair[0], first], [recipe.pair[1], second], ...(recipe.materials ?? [])]);
  return true;
}

/** The first tool or material short for one item, as [id, amount needed]. */
function missingCombineItem(player, recipe) {
  const inventory = player.getInventory();
  const tool = (recipe.tools ?? []).find((id) => !hasCombineTool(player, id));
  if (tool !== undefined) return [tool, 1];
  const needs = [...recipe.pair.map((id, index) => [id, combineAmounts(recipe)[index]]), ...(recipe.materials ?? [])];
  return needs.find(([id, amount]) => inventory.getAmount(id) < amount);
}

/** Every tool and piece is held, but enough of one piece only counting its preset copies. */
function heldOnlyAsPreset(player, recipe) {
  // A missing tool is named first ("You need a hammer to make this."), as when nothing is preset.
  if ((recipe.tools ?? []).some((id) => !hasCombineTool(player, id))) return false;
  const inventory = player.getInventory();
  const [first, second] = combineAmounts(recipe);
  const needs = [[recipe.pair[0], first], [recipe.pair[1], second], ...(recipe.materials ?? [])];
  return needs.every(([id, amount]) => inventory.getAmount(id) >= amount) && needs.some(([id, amount]) => plainAmount(inventory, id) < amount);
}

function maxCombines(player, recipe) {
  const inventory = player.getInventory();
  const [first, second] = combineAmounts(recipe);
  return Math.min(
    Math.floor(plainAmount(inventory, recipe.pair[0]) / first),
    Math.floor(plainAmount(inventory, recipe.pair[1]) / second),
    ...(recipe.materials ?? []).map(([id, amount]) => Math.floor(plainAmount(inventory, id) / amount))
  );
}

function startCombining(player, recipe, amount) {
  const name = Shared.itemName(recipe.itemId).toLowerCase();
  if (Shared.craftingLevel(player) < recipe.level) {
    Shared.tooLowStatement(player, recipe.level, `a ${name}`);
    return;
  }
  // Wiki Tick_manipulation: kebbit claws on vambraces delay the skilling timer by 3 ticks.
  if (recipe.pair.includes(Shared.getCore().ItemIdentifiers.KEBBIT_CLAWS)) SkillActions.delaySkilling(Shared.getApi(), player, KEBBIT_CLAWS_DELAY_TICKS);
  Shared.startMaking(player, {
    amount, startTick: 0, firstTick: recipe.ticks - 1, interval: recipe.ticks,
    animation: recipe.animation, resetAnimation: true, kind: "leather",
    has: () => hasCombineMaterials(player, recipe),
    make: () => combine(player, recipe),
  });
}

/** Studs, claws or a hide used on the piece it goes onto, in either order. */
function handleCombine(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const recipe = Shared.available(data().combine).find(({ pair }) =>
    (pair[0] === usedItemId && pair[1] === usedWithItemId) || (pair[1] === usedItemId && pair[0] === usedWithItemId));
  if (!recipe) return;
  event.handled = true;
  if (!hasCombineMaterials(player, recipe) && heldOnlyAsPreset(player, recipe)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  if (!hasCombineMaterials(player, recipe)) {
    // ponytail: not captured; names what is missing, and how many when more than one is needed.
    const [id, amount] = missingCombineItem(player, recipe);
    const name = Shared.itemName(id).toLowerCase();
    player.sendMessage(`You need ${amount > 1 ? `${amount} ${name}` : Shared.withArticle(name)} to make this.`);
    return;
  }
  Shared.stopCrafting(player);
  Shared.openMakeMenu(player, {
    title: LEATHER_MENU_TITLE,
    mode: LEATHER_MENU_MODE,
    items: [recipe],
    maxAmount: maxCombines(player, recipe),
    choose: (chosen, amount) => startCombining(player, chosen, amount),
  });
}

module.exports = function attach(api) {
  api.persistAttribute(THREAD_USES_ATTRIBUTE, 0);
  api.onCustomEvent("skilling:recipe-catalog", collectRecipes);
  api.onItemOnItem(handleNeedleOnLeather, { noted: false });
  api.onItemOnItem(handleNeedleOnFur, { noted: false });
  api.onCustomEvent("crafting:sew-pouch", answerSewPouch);
  api.onCustomEvent("crafting:sew-menu", openSewMenu);
  api.onCustomEvent("crafting:use-thread", useThreadRequest);
  api.onItemOnItem(handleCombine, { noted: false });
};
