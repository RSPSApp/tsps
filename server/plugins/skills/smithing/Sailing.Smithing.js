/**
 * What Sailing needs from an anvil that the smithing interface doesn't show, all after Pandemonium (Wiki: each item's
 * page; the recipes are in data/smithing.json):
 * - at an ordinary anvil, chainshot cannonballs (two cannonballs and a chain), incendiary cannonballs (two cannonballs and ten
 *   rubium splinters) and large keel parts (five keel parts);
 * - at the dragon forge, after Dragon Slayer II, dragon nails and keel parts from dragon metal sheets, and large dragon
 *   keel parts.
 *
 * The cannonballs are made "by left-clicking "Smith" on the anvil; using either the splinters or the cannonball on the
 * anvil will not work" (Wiki, Rubium splinters), up to 28 sets at a time. Not recorded, so ours: a make-X menu of what
 * the materials carried make, ahead of the bars' interface (a bar used on the anvil still opens that one), and that
 * keel parts and sheets can also be used on the anvil. A click on Smith goes to the bars as before when none of it can
 * be made yet.
 */
const Core = require("./Core.Smithing");
const Data = require("./Data.Smithing");
const DragonShields = require("./DragonShields.Smithing");
const { smithingLevel, plainAmount } = require("./Common.Smithing");

const MENU_TITLE = "What would you like to make?";
const MOST_SETS = 28;
/** The Chasm of Fire's anvil: "can only be used to process crushed infernal shale and oathplate shards" (Wiki, Anvil). */
const CHASM_ANVIL = "chasm_anvil";
/** Wiki (Rubium splinters, Trivia), though they cannot be smelted. */
const SPLINTERS_ON_ANVIL = "You need to purify the ore first, by smelting it in a furnace";

/** How many times over the player carries what one `product` takes. */
function setsCarried(player, inputs) {
  return Math.min(...inputs.map(([id, amount]) => Math.floor(plainAmount(player.getInventory(), id) / amount)));
}

/** What the anvil `objectId` can make of these, whatever the player carries. */
function productsAt(objectId) {
  if (objectId === Core.CacheDefinitions.getLocId(CHASM_ANVIL)) return [];
  return Data.sailingProducts().filter((product) => product.forge === DragonShields.isForge(objectId));
}

const carried = (player, products) => products.filter((product) => setsCarried(player, product.inputs) > 0);

function ready(player, product) {
  return Core.WorldDefinition.isMembersWorld() && Core.questComplete(player, product.quest) && smithingLevel(player) >= product.level;
}

/** The menu of `products`, or, when none can be made yet, what the first one still needs. */
function offer(player, products, start) {
  if (!products.some((product) => ready(player, product))) {
    start(products[0], 1);
    return;
  }
  const most = Math.max(...products.map((product) => setsCarried(player, product.inputs)));
  player.getPacketSender().sendCreationMenu(new Core.CreationMenu(MENU_TITLE, products.map((product) => product.itemId), {
    execute: (itemId, amount) => start(products.find((product) => product.itemId === itemId), amount),
  }, { maxAmount: Math.min(MOST_SETS, most) }));
}

/**
 * Smith on an anvil or the dragon forge; `start(product, amount)` smiths. True when it took the click: `bars` says that
 * the usual interface has something to show, which then goes before a product the player can't make yet.
 */
function smithAtAnvil(player, objectId, bars, start) {
  const forge = DragonShields.isForge(objectId);
  if (forge && !DragonShields.canUseForge(player)) return true;
  const products = carried(player, productsAt(objectId));
  if (!products.length || (bars && !forge && !products.some((product) => ready(player, product)))) return false;
  offer(player, products, start);
  return true;
}

/** What an item used on the anvil makes there on its own (keel parts, dragon metal sheets). */
function madeFrom(itemId, objectId) {
  return productsAt(objectId).filter(({ inputs }) => inputs.length === 1 && inputs[0][0] === itemId);
}

function useOnAnvil({ player, itemId, objectId }, start) {
  if (DragonShields.isForge(objectId) && !DragonShields.canUseForge(player)) return;
  const products = madeFrom(itemId, objectId);
  const makeable = carried(player, products);
  if (makeable.length) {
    offer(player, makeable, start);
    return;
  }
  const needed = Math.min(...products.map(({ inputs }) => inputs[0][1]));
  player.sendMessage(`You need ${needed} ${Core.ItemDefinition.forId(itemId).getName().toLowerCase()} to make that.`);
}

module.exports = { setsCarried, smithAtAnvil, madeFrom, useOnAnvil, SPLINTERS_ON_ANVIL };
