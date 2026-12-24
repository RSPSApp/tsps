/**
 * The Ancient Prison's reclaim chests (the entry room's and the safe room's).
 *
 * Wiki ("Nex/Strategies"): what a death in Nex's chamber would drop goes to the chests; reclaiming
 * it costs 100,000 coins; dying again before reclaiming loses it for good, wherever that is (Wiki, Item
 * Retrieval Service: "permanently lost should the player die anywhere in an unsafe death"). The items kept on death
 * stay with the player as usual. Captured: the empty chest's message box. Ours: the death message,
 * the warning at the barrier, the fee from coins carried, and that everything must fit. A lot too big for any
 * inventory (a full looting bag on top of the rest) is paid for once and taken in parts.
 *
 * Saved as [id, amount] or [id, amount, meta] per item; that a lot is paid for is an attribute of its own.
 */
const Common = require("./Common.Nex");
const { takeLost, UNSAFE_DEATH_EVENT } = require("../../world/gravestones/Extras.Gravestones");
const { heldNotice } = require("../itemretrieval/Service.ItemRetrieval");
const { MAX_STACK_AMOUNT } = require("../../../src/main/typescript/elvarg/game/model/container/StackType");

const FEE = 100000;
const COINS = 995;
const PAID_ATTRIBUTE = "nex:reclaim-paid";

const RETRIEVED_LINE = "A magical chest has retrieved some of your items. You can collect them from it in the Ancient Prison.";

/** player -> the process cycle of their last death in a chamber. */
let deathCycle = new WeakMap();

function stored(player) {
  const items = player.getAttribute(Common.RECLAIM_ATTRIBUTE);
  return Array.isArray(items) ? items : [];
}

function hasItems(player) {
  return stored(player).length > 0;
}

function inChamber(player, location) {
  const Chamber = require("./Chamber.Nex");
  const Instance = require("./Instance.Nex");
  const instance = Instance.instanceOf(player);
  if (instance) return instance.inChamber(location);
  return Chamber.arena.inChamber(location);
}

/** A death in a chamber: what would hit the floor goes to the chest instead. */
function keepDroppedItem(event) {
  const { player } = event;
  if (!event.shouldDropItems || !event.dropEligible) return;
  if (!inChamber(player, event.location ?? player.getLocation())) return;
  keep(player, event.item);
  event.suppressDefaultDrop = true;
}

/** What the chest holds is gone for good, and what was paid for it with it. */
function lose(player) {
  if (hasItems(player)) player.setAttribute(Common.RECLAIM_ATTRIBUTE, []);
  if (player.getAttribute(PAID_ATTRIBUTE)) player.setAttribute(PAID_ATTRIBUTE, false);
}

/**
 * Once per unsafe death, wherever it is and also when it loses nothing: what the chest held from an earlier one is lost.
 * In a chamber it also takes what keepDroppedItem never sees: untradeables, a looting bag's contents and the like.
 */
function deathDrops(event) {
  const { player } = event;
  if (deathCycle.get(player) !== Common.core.World.getProcessCycle()) lose(player);
  if (!inChamber(player, event.location ?? player.getLocation())) return;
  for (const item of takeLost(event)) keep(player, item);
}

/** The Items Kept on Death screen while the chest holds something. */
function deathNotice({ player, held }) {
  if (hasItems(player)) held.push(heldNotice(RETRIEVED_LINE));
}

function retrievalItems(request) {
  for (const [itemId, amount] of stored(request.player)) request.items.push({ itemId, amount });
}

/**
 * "group-ironman:wipe-tradeables" { player, lost(id, amount) }: a leaver who stays a ranked Group
 * Ironman loses what the chest holds that they lose (Wiki, Group Ironman Mode: "Items in an Item
 * Retrieval Service").
 */
function wipeForGroupIronman({ player, lost }) {
  const items = stored(player);
  if (items.length === 0 || typeof lost !== "function") return;
  const left = items.filter(([id, amount]) => !lost(id, amount));
  if (left.length === 0) lose(player);
  else if (left.length !== items.length) player.setAttribute(Common.RECLAIM_ATTRIBUTE, left);
}

function keep(player, item) {
  const cycle = Common.core.World.getProcessCycle();
  let items = stored(player);
  if (deathCycle.get(player) !== cycle) {
    // A new death: whatever the chest still held from the last one is gone.
    deathCycle.set(player, cycle);
    lose(player);
    items = [];
  }
  const meta = item.getMeta?.();
  const entry = meta ? [item.getId(), item.getAmount(), JSON.parse(JSON.stringify(meta))] : [item.getId(), item.getAmount()];
  player.setAttribute(Common.RECLAIM_ATTRIBUTE, [...items, entry]);
}

/** The death itself: counted for the scoreboard and the fight, and the chest's message. */
function died({ player }) {
  if (!require("./Chamber.Nex").fightFor(player) && deathCycle.get(player) !== Common.core.World.getProcessCycle()) return;
  require("./Chamber.Nex").recordDeath();
  player.setAttribute(Common.DEATHS_ATTRIBUTE, Common.count(player, Common.DEATHS_ATTRIBUTE) + 1);
  if (deathCycle.get(player) === Common.core.World.getProcessCycle() && hasItems(player)) {
    player.sendMessage(`<col=ef1020>${RETRIEVED_LINE}</col>`);
  }
}

function slotsNeeded(player, items, coinsSpent) {
  const { ItemDefinition } = Common.core;
  const inventory = player.getInventory();
  const counted = new Set();
  let slots = 0;
  for (const [id] of items) {
    const stackable = ItemDefinition.forId(id)?.isStackable?.();
    // Paying with the last coins empties that stack, so stored coins then need a slot of their own.
    const heldStack = inventory.contains(id) && !(id === COINS && coinsSpent);
    if (stackable && (heldStack || counted.has(id))) continue;
    counted.add(id);
    slots++;
  }
  return slots;
}

/**
 * Whether each stack already carried can take its share: a stack can't grow past its cap. The fee
 * comes out of the coin stack first, so it counts as room there.
 */
function heldStacksFit(player, items) {
  const { Item } = Common.core;
  const inventory = player.getInventory();
  const totals = new Map();
  for (const [id, amount] of items) totals.set(id, (totals.get(id) ?? 0) + amount);
  return [...totals].every(([id, amount]) => {
    const stackable = Common.core.ItemDefinition.forId(id)?.isStackable?.();
    const room = id === COINS ? FEE : 0;
    return !stackable || !inventory.contains(id) || inventory.getAddableAmount(new Item(id, amount)) + room >= amount;
  });
}

/** Whether an empty inventory could take it all: a slot for each item or stack, and no stack past its cap. */
function fitsAnInventory(player, items) {
  const totals = new Map();
  let slots = 0;
  for (const [id, amount] of items) {
    const stackable = Common.core.ItemDefinition.forId(id)?.isStackable?.();
    if (!stackable || !totals.has(id)) slots++;
    if (stackable) totals.set(id, (totals.get(id) ?? 0) + amount);
  }
  return slots <= player.getInventory().capacity() && [...totals.values()].every((total) => total <= MAX_STACK_AMOUNT);
}

/** Hands over what fits; the rest stays, paid for. */
function take(player) {
  const { Item } = Common.core;
  const inventory = player.getInventory();
  const left = [];
  for (const [id, amount, meta = null] of stored(player)) {
    const moved = Math.min(amount, inventory.getAddableAmount(new Item(id, amount, meta)));
    if (moved > 0) inventory.add(new Item(id, moved, meta), false);
    if (moved < amount) left.push(meta ? [id, amount - moved, meta] : [id, amount - moved]);
  }
  inventory.refreshItems();
  player.setAttribute(Common.RECLAIM_ATTRIBUTE, left);
  player.setAttribute(PAID_ATTRIBUTE, left.length > 0);
  player.sendMessage(left.length > 0
    ? "You don't have enough inventory space to collect all of your items." : "You reclaim your items from the chest.");
}

function reclaim(player) {
  player.getPacketSender().sendInterfaceRemoval();
  const items = stored(player);
  if (items.length === 0) return;
  const inventory = player.getInventory();
  if (inventory.getAmount(COINS) < FEE) {
    player.sendMessage("You need 100,000 coins to reclaim your items.");
    return;
  }
  const coinsSpent = inventory.getAmount(COINS) === FEE;
  if (fitsAnInventory(player, items)) {
    const needed = slotsNeeded(player, items, coinsSpent) - (coinsSpent ? 1 : 0);
    if (inventory.getFreeSlots() < needed) {
      player.sendMessage(`You need ${needed} free inventory spaces to reclaim your items.`);
      return;
    }
    if (!heldStacksFit(player, items)) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
  } else if (inventory.getFreeSlots() === 0 && !coinsSpent) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  inventory.delete(COINS, FEE);
  take(player);
}

function claim({ player }) {
  if (!hasItems(player)) {
    Common.statement(player, "The chest seems to be empty. If it did have any of your items, but<br>you died before collecting them, they'll now be lost.");
    return true;
  }
  if (player.getAttribute(PAID_ATTRIBUTE)) {
    take(player);
    return true;
  }
  Common.api.sendMultiChatboxPrompt(player, "Pay 100,000 coins to reclaim your items?",
    "Yes.", () => reclaim(player),
    "No.", () => player.getPacketSender().sendInterfaceRemoval());
  return true;
}

function attachReclaim(api) {
  api.persistAttribute(Common.RECLAIM_ATTRIBUTE, []);
  api.persistAttribute(PAID_ATTRIBUTE, false);
  api.onPlayerDeathItemDrop(keepDroppedItem);
  api.onPlayerDeathDrops(deathDrops);
  api.onPlayerDeath(died);
  api.onCustomEvent(UNSAFE_DEATH_EVENT, ({ player }) => lose(player));
  api.onCustomEvent("item-retrieval:items", retrievalItems);
  api.onCustomEvent("items-kept-on-death:notice", deathNotice);
  api.onCustomEvent("group-ironman:wipe-tradeables", wipeForGroupIronman);
  api.onObjectFirstClick(Common.data.objects.chest, claim);
}

module.exports = { attachReclaim, hasItems, keepDroppedItem, claim, reclaim, wipeForGroupIronman, FEE, _reset: () => { deathCycle = new WeakMap(); } };
