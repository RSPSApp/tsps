/**
 * Storage items: what the units share - the containers, the contents they hold and the
 * cross-plugin events (docs/storage-items.md).
 *
 * Like the rune pouch, a container's contents live on the player, not on the item: OSRS links
 * every copy a player owns to one store (Wiki: Fish barrel, Log basket, Tackle box), and the
 * contents survive banking the container. Each container family keeps an ordered list of
 * `[itemId, amount]` in its own attribute.
 */

/** `storage:room` `{ player, itemId, room }`: whether an open container would take one more. */
const ROOM_EVENT = "storage:room";
/**
 * `storage:gather` `{ player, itemId, amount, stored, after? }`: open containers take what fits; the gatherer adds the rest.
 * `after`: a gatherer whose own lines come after the event (Mining, Woodcutting, Fishing: "You get some logs.") gives
 * an empty list and calls `sendAfter` once its success event is out; a listener's line about the gather ("You bank
 * the Logs you would have gained...", 234/03285: after the skill's line and the Forager's Pouch's) goes in with
 * `lineAfter`, or out at once where the gatherer gives no list.
 */
const GATHER_EVENT = "storage:gather";

/** A `storage:gather` listener's line: after the gatherer's own lines when it takes them (`after`), else now. */
function lineAfter(request, send) {
  if (Array.isArray(request?.after)) request.after.push(send);
  else send();
}

/** The gatherer, its own lines sent: the listeners' lines, in order, once each. */
function sendAfter(list) {
  for (const send of list?.splice(0) ?? []) send();
}
/** `storage:amount` `{ player, itemId, amount, use? }`: adds what a carried container lets the player use. */
const AMOUNT_EVENT = "storage:amount";
/** `storage:take` `{ player, itemId, amount, taken, use? }`: takes up to `amount` from carried containers. */
const TAKE_EVENT = "storage:take";
/** `storage:empty-to-bank` `{ player, key, moved, left }`: a carried or worn container of family `key` empties into the bank. */
const BANK_EMPTY_EVENT = "storage:empty-to-bank";
/** `storage:owned` `{ player, itemId, owned }`: whether the player owns a container of the item's family in any form (open or closed), carried, worn or banked. */
const OWNED_EVENT = "storage:owned";

const DATA = require("../data/storage-items.json");

let api = null;
let core = null;
let ids = null;
/** Every container family, by key, registered by its unit. */
const FAMILIES = new Map();

/** Set once by the plugin before any unit attaches. */
function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

// ------------------------------------------------------------------ item names

/** Every real (not noted, not placeholder) item id, by lowercase name; built once. */
function itemIdsByName() {
  if (ids) return ids;
  ids = new Map();
  const { CacheDefinitions } = core;
  for (let id = 0; id < CacheDefinitions.getCounts().items; id++) {
    const item = CacheDefinitions.getItem(id);
    if (item.noteTemplate >= 0 || item.placeholderTemplate >= 0 || !item.name || item.name === "null") continue;
    const key = item.name.toLowerCase();
    ids.set(key, [...(ids.get(key) ?? []), id]);
  }
  return ids;
}

/** Every id the cache gives these names. */
function idsOf(names) {
  return new Set(names.flatMap((name) => itemIdsByName().get(name.toLowerCase()) ?? []));
}

function itemName(id) {
  return core.CacheDefinitions.getItem(id)?.name ?? "";
}

function nameOf(item) {
  return item && item.getId?.() >= 0 ? itemName(item.getId()) : "";
}

function isStackable(id) {
  return core.ItemDefinition.forId(id).isStackable();
}

function isNoted(id) {
  return core.CacheDefinitions.getItem(id)?.noteTemplate >= 0;
}

// ------------------------------------------------------------------ families

/**
 * A container family: `key` (attribute and log name), `names` (every item that shares the
 * store, open variants included), `openNames` (the variants that fill themselves), `pairs`
 * (closed/open gamevals), `accepts(id)`,
 * `room(player, id, contents)` (how many more of `id` fit), `announced(player, id)` (its line for a
 * gather that asks with `announce`, room or not), `usable(id, request)` (whether consumers may
 * take `id` from it while it is carried; `request.use` names what for, when the consumer says), `followsOnDeath` (contents go where the item goes on death),
 * `keepsContentsWhenDropped` (with `followsOnDeath`: the contents stay in its storage when it drops, rather than
 * dropping beside it), `emptiedOnPvpDeath` (a PvP death empties it even when it is kept) and `emptyOnDeathVarbit` (its
 * "Always empty ... on death" setting). `bankBulk` opts a family into the bank's Empty containers
 * button; it can also supply a handler for a container with more than one store. `depositBox`: its bank op works in
 * the deposit box too.
 */
function register(family) {
  FAMILIES.set(family.key, { usable: () => false, followsOnDeath: false, openNames: [], worn: false, ...family });
  api.persistAttribute(attributeOf(family));
}

function attributeOf(family) {
  return `storage-items:${family.key}`;
}

/** Whether `id` is a members item on a free-to-play world. */
function membersOnly(id) {
  return !core.WorldDefinition.isMembersWorld() && core.CacheDefinitions.getItem(id)?.isMembers === true;
}

/**
 * Whether `item` is one of the family's, or holds the family's container (`holders`: a forestry basket holds a kit).
 * `inUse`: only a holder the player may use on this world.
 */
function ofFamily(family, item, inUse = false) {
  const name = nameOf(item);
  if (family.names.includes(name)) return true;
  return family.holders?.includes(name) === true && !(inUse && membersOnly(item.getId()));
}

function familyOf(item) {
  const name = nameOf(item);
  for (const family of FAMILIES.values()) if (family.names.includes(name)) return family;
  return null;
}

function isOpen(family, item) {
  return family.openNames.includes(nameOf(item));
}

/** The family's items the player carries: inventory, then (for wearable ones) the worn slot. */
function carried(player, family) {
  const items = player.getInventory().getValidItems().filter((item) => ofFamily(family, item, true));
  if (family.worn) items.push(...player.getEquipment().getValidItems().filter((item) => ofFamily(family, item, true)));
  return items;
}

function hasOpen(player, family) {
  return carried(player, family).some((item) => isOpen(family, item));
}

/**
 * Whether the player owns one anywhere: carried, worn or banked. A bank placeholder (the item at
 * amount 0, which a bank's getValidItems keeps) owns nothing.
 */
function owns(player, family) {
  if (carried(player, family).length) return true;
  if (player.getEquipment().getValidItems().some((item) => ofFamily(family, item))) return true;
  const { Bank } = core;
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
    if (player.getBank(tab).getValidItems().some((item) => item.getAmount() > 0 && ofFamily(family, item))) return true;
  }
  return false;
}

// ------------------------------------------------------------------ contents

/** The family's contents, `[{ id, amount }]` in the order they went in. */
function contents(player, family) {
  const saved = player.getAttribute(attributeOf(family));
  if (!Array.isArray(saved)) return [];
  return saved
    .map(([id, amount]) => ({ id: Number(id), amount: Number(amount) }))
    .filter(({ id, amount }) => Number.isInteger(id) && id >= 0 && Number.isInteger(amount) && amount > 0);
}

function setContents(player, family, next) {
  const saved = next.filter((entry) => entry.amount > 0).map(({ id, amount }) => [id, amount]);
  player.setAttribute(attributeOf(family), saved.length ? saved : null);
  family.changed?.(player, contents(player, family));
}

function total(player, family) {
  return contents(player, family).reduce((sum, entry) => sum + entry.amount, 0);
}

function amountOf(player, family, id) {
  return contents(player, family).find((entry) => entry.id === id)?.amount ?? 0;
}

/** Adds up to `amount` of `id`; returns how many went in. */
function store(player, family, id, amount) {
  if (!family.accepts(id)) return 0;
  const current = contents(player, family);
  const moved = Math.min(Math.floor(amount), family.room(player, id, current));
  if (!(moved > 0)) return 0;
  const entry = current.find((held) => held.id === id);
  if (entry) entry.amount += moved;
  else current.push({ id, amount: moved });
  setContents(player, family, current);
  return moved;
}

/** Removes up to `amount` of `id`; returns how many came out. */
function take(player, family, id, amount) {
  const current = contents(player, family);
  const entry = current.find((held) => held.id === id);
  const taken = Math.min(Math.floor(amount), entry?.amount ?? 0);
  if (!(taken > 0)) return 0;
  entry.amount -= taken;
  setContents(player, family, current);
  return taken;
}

/** Moves every stack of `id` that fits from the inventory into the family; returns the amount. */
function fillFrom(player, family, id) {
  const inventory = player.getInventory();
  const moved = store(player, family, id, inventory.getAmount(id));
  if (moved > 0) inventory.deleteNumber(id, moved);
  return moved;
}

/**
 * Swaps a container for its open or closed copy in place. `pairs` is `[[closed, open], ...]` by
 * cache gameval: names don't do, since an unused "Coal bag" (764) comes before the real one.
 */
function toggle(player, family, item) {
  const { CacheDefinitions } = core;
  const pair = family.pairs.map((names) => names.map((name) => CacheDefinitions.getObjId(name)))
    .find((ids) => ids.includes(item.getId()));
  if (!pair) return;
  const other = pair[0] === item.getId() ? pair[1] : pair[0];
  if (other === null || other === undefined) return;
  item.setId(other);
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

/** Every distinct item id in the inventory, in slot order. */
function inventoryIds(player) {
  return [...new Set(player.getInventory().getValidItems().map((item) => item.getId()))];
}

/** How many of `id` the inventory has room for. */
function inventoryRoom(player, id) {
  return player.getInventory().getAddableAmount(new core.Item(id, Number.MAX_SAFE_INTEGER));
}

/**
 * Moves the contents into the inventory, first in first out, as far as there is room; returns
 * `{ moved, left }` in items.
 */
function emptyToInventory(player, family) {
  const inventory = player.getInventory();
  let moved = 0;
  for (const entry of contents(player, family)) {
    const amount = Math.min(entry.amount, inventoryRoom(player, entry.id));
    if (amount <= 0) continue;
    take(player, family, entry.id, amount);
    inventory.add(new core.Item(entry.id, amount), false);
    moved += amount;
  }
  inventory.refreshItems();
  return { moved, left: total(player, family) };
}

/** Moves the contents into the bank; returns the amount moved. */
function emptyToBank(player, family, { filter, bulk = false } = {}) {
  const { Bank } = core;
  let moved = 0;
  for (const entry of contents(player, family)) {
    if (filter && !filter(entry.id)) continue;
    if (bulk && entry.id >= core.CacheDefinitions.getCounts().items) continue;
    const item = new core.Item(entry.id, entry.amount);
    if (api.emitCanBankItem(player, item, { quiet: bulk }) === false) continue;
    const tab = player.getBank(Bank.getTabForItem(player, entry.id));
    const accepted = tab.getAddableAmount(item);
    if (accepted <= 0) continue;
    const taken = take(player, family, entry.id, accepted);
    if (taken <= 0) continue;
    tab.add(item.setAmount(taken), false);
    moved += taken;
  }
  if (!bulk || moved > 0) refreshBank(player);
  return moved;
}

/** Redraws the open bank after items moved in or out of it. */
function refreshBank(player) {
  const { Bank } = core;
  if (!Bank.isOpen(player)) return;
  if (player.isSearchingBank()) player.getBank(Bank.BANK_SEARCH_TAB_INDEX).refreshItems();
  else player.getBank(player.getCurrentBankTab()).refreshItems();
  player.getInventory().refreshItems();
}

/** "N x Name" for each stack, the way the Check boxes list them. */
function describe(entries) {
  return entries.map(({ id, amount }) => `${amount} x ${itemName(id)}`);
}

/** A message box with the given lines. */
function showBox(player, lines) {
  const { DialogueChainBuilder, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, lines.join("<br>"))));
}

// ------------------------------------------------------------------ ground pickup

const pickupItems = new WeakSet();
const pickupPlayers = new WeakSet();

/**
 * A ground pickup straight into an open container (gem bag, reagent pouch). `choose(player, itemId)`
 * returns `{ family, message }` for the container that takes it, or null for the ordinary pickup.
 * Only single, plain items go in; metadata and stacks keep the ordinary path, which preserves them.
 */
function pickupInto(event, choose) {
  if (event.handled || event.source === "telegrab") return;
  const { player, groundItem } = event;
  const item = groundItem.getItem();
  if (pickupItems.has(groundItem) || pickupPlayers.has(player)) { event.handled = true; return; }
  if (item.getMeta() != null || item.getAmount() !== 1) return;
  const target = choose(player, item.getId());
  if (!target || target.family.room(player, item.getId(), contents(player, target.family)) < 1) return;
  const { family, message } = target;
  const manager = core.ItemOnGroundManager;
  const itemId = item.getId(), position = groundItem.getPosition().clone(), owner = groundItem.getOwner();
  const area = groundItem.getPrivateArea(), state = groundItem.getState();
  pickupItems.add(groundItem);
  pickupPlayers.add(player);
  event.handled = true;
  try {
    // This hook runs before Ironman; ask its guard before any storage or take policy.
    const permission = { player, groundItem, allow: true };
    api.emitCustomEvent("ground-item:can-store", permission);
    if (!permission.allow) return;
    const request = { player, groundItem, source: "pickup", itemId, amount: 1, discard: 0, allow: true, error: null };
    api.emitCustomEvent("ground-items:take", request);
    if (request.allow !== true || request.error != null || request.amount !== 1 || request.discard !== 0) return;
    if (!core.World.getItems().includes(groundItem) || !manager.canSee(player, groundItem)
      || groundItem.getItem() !== item || item.getId() !== itemId || item.getAmount() !== 1 || item.getMeta() != null
      || !groundItem.getPosition().equals(position) || groundItem.getOwner() !== owner
      || groundItem.getPrivateArea() !== area || groundItem.getState() !== state
      || !hasOpen(player, family) || family.room(player, itemId, contents(player, family)) < 1) return;
    // Through the export, so a test can make the store fail (tests/gem-bag-pickup.test.cjs).
    if (module.exports.store(player, family, itemId, 1) !== 1) return;
    manager.deregister(groundItem);
    api.emitCustomEvent("ground-items:taken", { player, groundItem, source: "pickup", itemId, amount: 1, discarded: 0 });
    // The ordinary ground pickup's sound (2582; the reagent pouch's is captured, rsprox 4220 t4079).
    core.Sounds.sendSound(player, core.Sound.PICK_UP_ITEM);
    player.getLastItemPickup().reset();
    player.sendMessage(typeof message === "function" ? message(itemId) : message);
  } finally {
    pickupItems.delete(groundItem);
    pickupPlayers.delete(player);
  }
}

// ------------------------------------------------------------------ events

/** `storage:room`: an open container of any family with room answers yes. */
function answerRoom(event) {
  if (event.room || event.containers === false) return;
  for (const family of FAMILIES.values()) {
    if (!family.gathers?.(event.player, event) || !family.accepts(event.itemId)) continue;
    if (family.room(event.player, event.itemId, contents(event.player, family)) > 0) {
      event.room = true;
      return;
    }
  }
}

/** `storage:gather`: open containers take what they can, in registration order. */
function answerGather(event) {
  for (const family of FAMILIES.values()) {
    const left = event.amount - event.stored;
    if (left <= 0) return;
    if (!family.gathers?.(event.player, event) || !family.accepts(event.itemId)) continue;
    if (event.announce) family.announced?.(event.player, event.itemId);
    const stored = store(event.player, family, event.itemId, left);
    if (stored > 0) {
      event.stored += stored;
      family.gathered?.(event.player, event.itemId, stored);
    }
  }
}

function usableFamilies(request) {
  const { player, itemId: id } = request;
  return [...FAMILIES.values()].filter((family) => family.usable(id, request) && family.accepts(id) && carried(player, family).length);
}

/** `storage:amount`: what carried containers add to the inventory's count. */
function answerAmount(event) {
  for (const family of usableFamilies(event)) event.amount += amountOf(event.player, family, event.itemId);
}

/** `storage:take`: carried containers give up what the inventory was short of. */
function answerTake(event) {
  for (const family of usableFamilies(event)) {
    const left = event.amount - event.taken;
    if (left <= 0) return;
    event.taken += take(event.player, family, event.itemId, left);
  }
}

/** A container gone for good (Destroy) takes its contents along unless another copy is still owned. */
function destroyed({ player, itemId }) {
  const family = familyOf(new core.Item(itemId, 1));
  if (family && !owns(player, family)) setContents(player, family, []);
}

/** `storage:owned`: another form of the container (the Knapsack closed for the open one) is the same container. */
function answerOwned(event) {
  const family = familyOf(new core.Item(event.itemId, 1));
  if (family && owns(event.player, family)) event.owned = true;
}

/** `storage:empty-to-bank`: what a carried or worn container of the family holds goes into the bank, as far as it fits. */
function answerBankEmpty(event) {
  const family = FAMILIES.get(event.key);
  if (!family || !carried(event.player, family).length) return;
  event.moved += emptyToBank(event.player, family);
  event.left += total(event.player, family);
}

/** Read-only contents of the requested container, including gear not usable in place. */
function answerContents(event) {
  const family = familyOf(event.item);
  if (!family) return;
  event.contents.push(...contents(event.player, family).map(({ id, amount }) => ({ id, amount })));
  event.handled = true;
}

module.exports = {
  ROOM_EVENT,
  GATHER_EVENT,
  lineAfter,
  sendAfter,
  AMOUNT_EVENT,
  TAKE_EVENT,
  BANK_EMPTY_EVENT,
  OWNED_EVENT,
  DATA,
  FAMILIES,
  init,
  get api() {
    return api;
  },
  get core() {
    return core;
  },
  idsOf,
  itemName,
  nameOf,
  isStackable,
  isNoted,
  membersOnly,
  ofFamily,
  register,
  attributeOf,
  familyOf,
  isOpen,
  carried,
  hasOpen,
  owns,
  contents,
  setContents,
  total,
  amountOf,
  store,
  take,
  fillFrom,
  toggle,
  inventoryIds,
  inventoryRoom,
  emptyToInventory,
  emptyToBank,
  refreshBank,
  describe,
  showBox,
  pickupInto,
  answerContents,
  answerBankEmpty,
  answerOwned,
  answerRoom,
  answerGather,
  answerAmount,
  answerTake,
  destroyed,
};
