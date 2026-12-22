/**
 * Drink purchases from the Wiki bartender transcripts.
 *
 * NpcDialogues plays the words, but the transcript's `give 2 coins` /
 * `receive Beer` action steps have no owner, so the pint message appeared
 * without taking coins or adding the beer. These are the three F2P pubs whose
 * standard-dialogue pages carry the same ordinary beer branch:
 *   Bartender (Blue Moon Inn)        1312  receive -P7usW  message reFUlS
 *   Bartender (Dancing Donkey Inn)   1311  receive 4ksfKE
 *   Bartender (The Sheared Ram)      7546  receive dqIAGj
 * Dragon Inn's Greenman's Ale has only a purchase message (x6UKzD), costing 10 coins.
 * Dead Man's Chest (Brimhaven, 1314) has no action steps either: its Grog and rum
 * branches are only coin conditions (ruDy4d/CYuhhY, HEeY2G/MPrKD-), so those
 * condition ids carry the purchase here.
 */
const BEER_PRICE = 2;
const GREENMANS_ALE_PRICE = 10;
const BLUE_MOON_PINT_MESSAGE = "reFUlS";

const GROG_PRICE = 3;
const RUM_PRICE = 27;

/** Step id -> transcript page that owns it. */
const DRINK_PURCHASES = new Map([
  ["-P7usW", { page: "Bartender (Blue Moon Inn)", price: BEER_PRICE, item: "BEER", name: "beer" }],
  ["4ksfKE", { page: "Bartender (Dancing Donkey Inn)", price: BEER_PRICE, item: "BEER", name: "beer" }],
  ["dqIAGj", { page: "Bartender (The Sheared Ram)", price: BEER_PRICE, item: "BEER", name: "beer" }],
  ["x6UKzD", { page: "Bartender (Dragon Inn)", price: GREENMANS_ALE_PRICE, item: "GREENMANS_ALE", name: "Greenman's ale", message: true }],
]);

/**
 * Dead Man's Chest (Brimhaven) has no give/receive action steps: its Grog and rum
 * branches are bare "If the player has enough coins:" conditions with an empty
 * success body. The condition step ids therefore stand in for both the coin check
 * and the purchase. Wiki: 3 coins for Grog (1915), 27 for Karamjan rum (431).
 * Condition events do not carry the transcript page, so the NPC id scopes them:
 * NpcIdentifiers.BARTENDER_6 is the Brimhaven bartender (cache 1314), never one
 * of the other same-named Bartenders.
 */
const DEAD_MANS_CHEST_PURCHASES = new Map([
  ["ruDy4d", { price: GROG_PRICE, item: "GROG", name: "grog" }],
  ["HEeY2G", { price: RUM_PRICE, item: "KARAMJAN_RUM", name: "rum" }],
]);

/** Exact condition step id -> price and branch, for the two drinks above. */
const DEAD_MANS_CHEST_CONDITIONS = new Map([
  ["ruDy4d", { price: GROG_PRICE, enough: true }],
  ["CYuhhY", { price: GROG_PRICE, enough: false }],
  ["HEeY2G", { price: RUM_PRICE, enough: true }],
  ["MPrKD-", { price: RUM_PRICE, enough: false }],
]);

/** Exact Wiki condition prose for these pages, and the answer it means. */
const COIN_CONDITIONS = new Map([
  ["if the player has at least two coins in their inventory:", { price: BEER_PRICE, enough: true }],
  ["if the player does not have at least two coins in their inventory:", { price: BEER_PRICE, enough: false }],
  ["if the player has enough coins:", { price: BEER_PRICE, enough: true }],
  ["if the player does not have enough coins:", { price: BEER_PRICE, enough: false }],
  ["if the player has 10 coins:", { price: GREENMANS_ALE_PRICE, enough: true }],
  ["if the player does not have 10 coins:", { price: GREENMANS_ALE_PRICE, enough: false }],
]);

const page = (event, want) => (event.pages ?? []).some((entry) => entry.page === want);

/** A full bag with exactly the price in coins frees the coin stack's slot. */
const canTakeDrink = (inventory, coinAmount, price) =>
  inventory.getFreeSlots() + (coinAmount === price ? 1 : 0) >= 1;

/** Condition events carry no transcript page; the Brimhaven bartender's cache id scopes both lookups. */
const atDeadMansChest = (core, event) => event.npcId === core.NpcIdentifiers.BARTENDER_6;

function answerCoins(core, event) {
  const coinAmount = event.player.getInventory().getAmount(core.ItemIdentifiers.COINS);
  const deadMans = atDeadMansChest(core, event) ? DEAD_MANS_CHEST_CONDITIONS.get(event.stepId) : null;
  if (deadMans) {
    return deadMans.enough ? coinAmount >= deadMans.price : coinAmount < deadMans.price;
  }
  const text = String(event.text ?? "").toLowerCase();
  const condition = COIN_CONDITIONS.get(text);
  if (!condition) return null;
  if (![...DRINK_PURCHASES.values()].some((purchase) => purchase.price === condition.price && page(event, purchase.page))) return null;
  return condition.enough ? coinAmount >= condition.price : coinAmount < condition.price;
}

function purchaseFor(event) {
  const purchase = DRINK_PURCHASES.get(event.stepId);
  if (!purchase) return null;
  if (purchase.message ? event.kind !== "message" : event.action !== "receive" || event.kind === "message") return null;
  return page(event, purchase.page) ? purchase : null;
}

function refuse(event, message) {
  event.player.sendMessage(message);
  event.handled = true;
  event.end = true;
}

function buyDrink(core, event) {
  const purchase = purchaseFor(event);
  if (!purchase) return;
  deliverDrink(core, event, purchase);
}

/** The Dead Man's Chest condition is the purchase: its success branch has no action step. */
function buyConditionDrink(core, event) {
  const purchase = atDeadMansChest(core, event) ? DEAD_MANS_CHEST_PURCHASES.get(event.stepId) : null;
  if (!purchase) return;
  deliverDrink(core, event, purchase);
}

function deliverDrink(core, event, purchase) {
  const inventory = event.player.getInventory();
  const coinAmount = inventory.getAmount(core.ItemIdentifiers.COINS);
  if (coinAmount < purchase.price) {
    refuse(event, "You don't have enough coins.");
    return;
  }
  if (!canTakeDrink(inventory, coinAmount, purchase.price)) {
    refuse(event, `You need a free inventory slot for the ${purchase.name}.`);
    return;
  }
  const itemId = core.ItemIdentifiers[purchase.item];
  const before = inventory.getAmount(itemId);
  inventory.deleteNumber(core.ItemIdentifiers.COINS, purchase.price);
  inventory.adds(itemId, 1);
  if (inventory.getAmount(itemId) !== before + 1) {
    inventory.adds(core.ItemIdentifiers.COINS, purchase.price);
    refuse(event, `You need a free inventory slot for the ${purchase.name}.`);
    return;
  }
  // Message purchases still print their canonical success text after delivery.
  if (!purchase.message) event.handled = true;
}

/** Blue Moon prints the pint message before the receive step; close before it if the beer cannot fit. */
function pintMessage(core, event) {
  if (event.kind !== "message" || event.stepId !== BLUE_MOON_PINT_MESSAGE) return;
  if (!page(event, "Bartender (Blue Moon Inn)")) return;
  const inventory = event.player.getInventory();
  const coinAmount = inventory.getAmount(core.ItemIdentifiers.COINS);
  if (coinAmount >= BEER_PRICE && !canTakeDrink(inventory, coinAmount, BEER_PRICE)) {
    refuse(event, "You need a free inventory slot for the beer.");
  }
}

module.exports = {
  name: "Bartenders",
  description: "Makes the Blue Moon Inn, Dancing Donkey, Sheared Ram and Dragon Inn bartenders take coins and hand over a beer or Greenman's ale, and the Dead Man's Chest bartender sell Grog and rum.",
  register(api) {
    api.onNpcDialogueCondition(answerCoins.bind(null, api.core));
    api.onCustomEvent("npc-dialogue:action", buyDrink.bind(null, api.core));
    api.onCustomEvent("npc-dialogue:action", pintMessage.bind(null, api.core));
    api.onCustomEvent("npc-dialogue:condition", buyConditionDrink.bind(null, api.core));
  },
};
