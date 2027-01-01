/**
 * Items made by using one item with a tool or with another item, each from its own Wiki page
 * (crafting.json `assembly`; docs/crafting.md): a chisel on a fresh crab shell or claw (crab
 * armour, which can fail into a broken shell or claw), on a serpentine visage or on a narwhal horn;
 * a knife on a damaged monkey tail (sinew); a hammer on a tribal mask with snakeskin and nails
 * (Broodoo shields); a hammer or chisel on camphor logs with adamantite nails (camphor crate);
 * Bryophyta's essence with a battlestaff; the Skull of Vet'ion on Thammaron's sceptre; an oil lantern
 * frame with an oil lamp; wool on a rabbit foot; and blue dye on a black robe or wizard hat.
 *
 * Levels, XP, ticks and members are the Wiki's. No rsprox recording shows any of these being made,
 * so the chat lines, the level box and the sequences are ours, but for the Broodoo shields' own
 * cache sequences: the level box is the snelm one, and a chisel uses the gem-cutting sequence, as
 * snelms do.
 */
const Shared = require("./Shared.Crafting");
// Only plain copies count, so a preset piece (PvP presets) can't come out as a plain, tradeable product.
const { plainAmount, takePlain, plainCopies, PRESET_TEXT } = require("../../items/PoweredStaff");
// The Wiki's skilling success curve (low and high out of 256 at levels 1 and 99), as gem cutting rolls it.
const { cutChance } = require("./Gems.Crafting");

const MENU_TITLE = "How many would you like to make?";
const MENU_MODE = 0;
const KIND = "assembly";

let table = null;

/** The recipes from crafting.json with cache ids, built on first use (the cache loads after plugins register). */
function data() {
  if (table) return table;
  const { Animation } = Shared.getCore();
  const { assembly } = Shared.DATA;
  const groups = new Map(Object.entries(assembly.toolGroups).map(([name, ids]) => [name, ids.map(Shared.itemId)]));
  const recipes = assembly.recipes.map((recipe) => ({
    ...recipe,
    key: Shared.itemId(recipe.key),
    itemId: Shared.itemId(recipe.item),
    failedId: recipe.failed ? Shared.itemId(recipe.failed) : null,
    // Each tool is a list of ids, any one of which will do.
    tools: (recipe.tools ?? []).map((name) => groups.get(name) ?? [Shared.itemId(name)]),
    // Each material is [ids, amount, name]: any one id, carried `amount` times.
    materials: (recipe.materials ?? []).map(([names, amount, name]) => {
      const ids = (Array.isArray(names) ? names : [names]).map(Shared.itemId);
      return [ids, amount, name ?? null];
    }),
    animation: recipe.seq === undefined ? null : new Animation(recipe.seq),
  }));
  return (table = { recipes });
}

/**
 * A recipe behind a Recipe for Disaster rescue answers from that rescue's stage, or once it is done: crab armour
 * from Pirate Pete's 80, when Nung opens the crab pen (Wiki: "Partial completion of Freeing Pirate Pete").
 */
function rescueReached(player, recipe) {
  if (!recipe.rescue) return true;
  const [rescue, stage] = recipe.rescue;
  const request = { player, rescue, complete: false, stage: 0 };
  Shared.getApi().emitCustomEvent("recipe-for-disaster:rescue-status", request);
  return request.complete === true || (Number(request.stage) || 0) >= stage;
}

/** The recipe a use of `used` on `usedWith` makes: its key with one of its tools or materials, in either order. */
function recipeFor(player, usedId, usedWithId) {
  return Shared.available(data().recipes).find((recipe) => {
    const other = usedId === recipe.key ? usedWithId : usedWithId === recipe.key ? usedId : null;
    if (other === null) return false;
    return (recipe.tools.some((ids) => ids.includes(other)) || recipe.materials.some(([ids]) => ids.includes(other))) &&
      rescueReached(player, recipe);
  });
}

/** A tool counts when carried or wielded (an Imcando hammer in either hand). */
function hasTool(player, ids) {
  const { Equipment } = Shared.getCore();
  const inventory = player.getInventory();
  if (ids.some((id) => inventory.contains(id))) return true;
  const equipment = player.getEquipment?.();
  return ids.some((id) => [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT].some((slot) => equipment?.get?.(slot)?.getId?.() === id));
}

/** The id a material is taken from: the first of its ids with enough plain copies carried, else null. */
function materialId(player, [ids, amount]) {
  const inventory = player.getInventory();
  return ids.find((id) => plainAmount(inventory, id) >= amount) ?? null;
}

function hasAll(player, recipe) {
  return plainAmount(player.getInventory(), recipe.key) >= 1 &&
    recipe.tools.every((ids) => hasTool(player, ids)) &&
    recipe.materials.every((material) => materialId(player, material) !== null);
}

/** Every piece is held, but enough of one only counting its preset copies. */
function heldOnlyAsPreset(player, recipe) {
  if (recipe.tools.some((ids) => !hasTool(player, ids))) return false;
  const inventory = player.getInventory();
  const needs = [[[recipe.key], 1], ...recipe.materials];
  return needs.every(([ids, amount]) => ids.some((id) => inventory.getAmount(id) >= amount)) &&
    needs.some((material) => materialId(player, material) === null);
}

/** "You need a hammer to make this.", "You need 8 nails to make this.": the first tool or material short. */
function missingMessage(player, recipe) {
  const tool = recipe.tools.find((ids) => !hasTool(player, ids));
  const [ids, amount, label] = tool ? [tool, 1, null] : recipe.materials.find((material) => materialId(player, material) === null);
  const name = label ?? Shared.itemName(ids[0]).toLowerCase();
  return `You need ${amount > 1 ? `${amount} ${name}` : Shared.withArticle(name)} to make this.`;
}

/** How many can be made: each material counts by kind, as one item takes it all from one kind. */
function maxMakes(player, recipe) {
  const inventory = player.getInventory();
  return Math.min(plainAmount(inventory, recipe.key),
    ...recipe.materials.map(([ids, amount]) => ids.reduce((total, id) => total + Math.floor(plainAmount(inventory, id) / amount), 0)));
}

/** "You make a serpentine helm.": the product's name without its charge or state in brackets. */
function madeMessage(recipe) {
  if (recipe.message) return recipe.message;
  const name = Shared.itemName(recipe.itemId).replace(/\s*\([^)]*\)$/, "").toLowerCase();
  return `You make ${Shared.withArticle(name)}.`;
}

/** Makes one: false when a piece is gone. A failed roll gives the broken item and no XP. */
function makeOne(player, recipe) {
  if (!hasAll(player, recipe)) return false;
  const { Item } = Shared.getCore();
  const inventory = player.getInventory();
  const taken = recipe.materials.map((material) => [materialId(player, material), material[1]]);
  const from = [[recipe.key, 1], ...taken].flatMap(([id, amount]) => plainCopies(inventory, id, amount));
  takePlain(inventory, recipe.key, 1);
  for (const [id, amount] of taken) takePlain(inventory, id, amount);
  Shared.animate(player, recipe.animation, null);
  if (recipe.chance && Math.random() >= cutChance(Shared.craftingLevel(player), recipe.chance)) {
    inventory.addItem(new Item(recipe.failedId, 1));
    Shared.spam(player, recipe.failMessage);
    return true;
  }
  const made = new Item(recipe.itemId, 1);
  // "item:remade" { player, from, made }: copies of what was used and the new item, for a mark that has to go along with it.
  Shared.getApi().emitCustomEvent("item:remade", { player, from, made });
  inventory.addItem(made);
  if (recipe.xp > 0) Shared.addCraftingXp(player, recipe.xp);
  Shared.produced(player, recipe.itemId, 1, recipe.xp, KIND, [[recipe.key, 1], ...taken]);
  Shared.getApi().emitCustomEvent("crafting:made", { player, itemId: recipe.itemId });
  Shared.spam(player, madeMessage(recipe));
  return true;
}

function tooLow(player, recipe) {
  const { DialogueChainBuilder, ItemStatementDialogue } = Shared.getCore();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, recipe.key, `You need a Crafting level of ${recipe.level} to craft this.`)));
}

function assemble(event) {
  const { player } = event;
  const recipe = recipeFor(player, event.usedItemId, event.usedWithItemId);
  if (!recipe) return;
  event.handled = true;
  Shared.stopCrafting(player);

  if (Shared.craftingLevel(player) < recipe.level) {
    Shared.nextTick(player, () => tooLow(player, recipe));
    return;
  }
  if (!hasAll(player, recipe)) {
    player.sendMessage(heldOnlyAsPreset(player, recipe) ? PRESET_TEXT : missingMessage(player, recipe));
    return;
  }
  if (recipe.ticks === 0) {
    makeOne(player, recipe);
    return;
  }
  if (recipe.ticks === 1) {
    Shared.nextTick(player, () => makeOne(player, recipe));
    return;
  }
  const start = (amount) => Shared.startMaking(player, {
    amount, startTick: null, firstTick: 1, interval: recipe.ticks, kind: KIND,
    has: () => hasAll(player, recipe),
    make: () => makeOne(player, recipe),
  });
  const most = maxMakes(player, recipe);
  // One needs no menu, as a snelm from one shell.
  if (most === 1) {
    start(1);
    return;
  }
  Shared.openMakeMenu(player, {
    title: MENU_TITLE,
    mode: MENU_MODE,
    items: [{ itemId: recipe.itemId }],
    maxAmount: most,
    choose: (_item, amount) => start(amount),
  });
}

module.exports = function attach(api) {
  api.onItemOnItem(assemble, { noted: false });
};

module.exports._test = { data, recipeFor, makeOne, assemble };
