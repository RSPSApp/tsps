// Fish crates: ten of one deep sea fish in one slot (docs/deep-sea-trawling.md).
// - Ice coolers used on camphor crates make up to ten empty fish crates at once (QWWRnVCkE3Q 1118 s, 22 May
//   2026).
// - Ten of a raw fish used on the empty crates fill one, in the first slot they leave (ZK0lDdHe2es 73 s, 23 May
//   2026), and fish sent from the nets to a hold with empty crates in it are packed by tens (Wiki, Fish crate
//   (empty) 15349966).
// - Empty puts the fish into an open bank (_sWbT4kc-DU 396 s, 12 May 2026), or near a bank into the inventory
//   (QWWRnVCkE3Q 1329 s), as does using the crate on a bank (Jagex, 18 March 2026). What has no room stays in the
//   crate (sCZ3GxKuYZw, 8 March 2026). The camphor crate is left, bank open or not: the Wiki has it lost
//   without, a sentence older than the video.
// - Elsewhere it is refused (BGE2sEDJqII 196 s, 10 December 2025).
const common = require("./Common.Trawling");
const { fishName, spam } = require("./Lines.Trawling");
const cargo = require("../Cargo.Sailing");

const { species } = common;

const CRATE_SIZE = 10;
const ICED_AT_ONCE = 10;
const ICE_COOLER = 6696;
const CAMPHOR_CRATE = 32364;
const EMPTY_CRATE = 32366;
/** The bank panel's op for an item's own bank option (the crates' "Empty", obj param 595). */
const BANK_OP = 9;
/** Kept on a crate with fewer than ten: how many are in it. */
const COUNT_META = "fish-crate:count";

/**
 * How near a bank is near. 6JUnwo6c70g (10 April 2026) is refused off Deepfin Point (2557 s) and empties one
 * beside its dock (2566 s), up to sixteen tiles from the bank chest. Ours: sixteen exactly, the reach a deck has
 * to a banker ashore.
 */
const BANK_REACH = 16;

/** Video jQSgW57nehw, 1242 s, with Game on; QWWRnVCkE3Q has it filtered at 1118 s, and no line: a spam one. */
const ICED = "You pack some ice into the crates, making them suitable for holding deep sea fish.";
/** Videos jQSgW57nehw, 1230 s, and ZK0lDdHe2es, 108 s. */
const NOT_TEN = "Deep sea fish can only be stored within the crate in sets of 10.";
const ONLY_AT_BANK = "This crate can only be emptied at a bank.";
/** Ours, as the game says it elsewhere. */
const NO_ROOM = "You don't have enough inventory space.";

const kinds = Object.values(species);
const byFish = new Map(kinds.map((kind) => [kind.fish, kind]));
const byCrate = new Map(kinds.flatMap((kind) => [[kind.crate, kind], [kind.partCrate, kind]]));

/** The tick of each player's last Empty: one a tick (sCZ3GxKuYZw, 8 March 2026). */
const lastEmptied = new WeakMap();

const rawName = (itemId) => `raw ${fishName(itemId)}`;

/** Ice coolers on camphor crates, either way round. */
function ice(event) {
  const { Item } = common.core();
  const pair = [event.usedItemId, event.usedWithItemId];
  if (!pair.includes(ICE_COOLER) || !pair.includes(CAMPHOR_CRATE)) return;
  event.handled = true;
  const inventory = event.player.getInventory();
  const count = Math.min(ICED_AT_ONCE, inventory.getAmount(ICE_COOLER), inventory.getAmount(CAMPHOR_CRATE));
  if (count <= 0) return;
  const both = inventory.getAmount(ICE_COOLER) > count && inventory.getAmount(CAMPHOR_CRATE) > count;
  if (both && !inventory.contains(EMPTY_CRATE) && inventory.getFreeSlots() === 0) {
    event.player.sendMessage(NO_ROOM);
    return;
  }
  inventory.deleteNumber(ICE_COOLER, count);
  inventory.deleteNumber(CAMPHOR_CRATE, count);
  inventory.addItem(new Item(EMPTY_CRATE, count));
  spam(event.player, ICED);
}

/** A raw fish on the empty crates, either way round: ten of it fill one. */
function pack(event) {
  const pair = [event.usedItemId, event.usedWithItemId];
  const kind = pair.includes(EMPTY_CRATE) && byFish.get(pair.find((id) => id !== EMPTY_CRATE));
  if (!kind) return;
  event.handled = true;
  const { player } = event;
  const { Item } = common.core();
  const inventory = player.getInventory();
  if (inventory.getAmount(kind.fish) < CRATE_SIZE) {
    player.sendMessage(NOT_TEN);
    return;
  }
  inventory.deleteNumber(kind.fish, CRATE_SIZE);
  inventory.deleteNumber(EMPTY_CRATE, 1);
  inventory.addItem(new Item(kind.crate, 1));
  player.sendMessage(`You neatly pack the ${rawName(kind.fish)} into the ice filled crate.`);
}

/** How many fish a crate holds; one saved without its count holds none. */
function countIn(item, kind) {
  if (item.getId() === kind.crate) return CRATE_SIZE;
  const count = item.getMetaValue?.(COUNT_META);
  return Number.isInteger(count) ? Math.max(0, Math.min(CRATE_SIZE, count)) : 0;
}

/** The crate in a slot, if it is still the one clicked. */
function crateAt(player, item, slot) {
  const kind = byCrate.get(item?.getId?.());
  return kind && player.getInventory().getItems()[slot] === item ? kind : undefined;
}

function nearBank(player) {
  const query = { player, distance: BANK_REACH, near: false };
  common.api().emitCustomEvent("league:near-bank", query);
  return query.near === true;
}

/** Leaves `left` fish in the crate in a slot, or the camphor crate it was. */
function setLeft(player, kind, slot, left) {
  const { Item } = common.core();
  const inventory = player.getInventory();
  if (left > 0) {
    inventory.setItem(slot, new Item(kind.partCrate, 1, { [COUNT_META]: left }));
  } else {
    inventory.setItem(slot, new Item(-1, 0));
    inventory.addItem(new Item(CAMPHOR_CRATE, 1));
  }
  inventory.refreshItems();
}

/** Empty, with the bank closed; `atBank` is a click that has reached a bank. */
function empty({ player, item, slot, atBank = false }) {
  const { Item } = common.core();
  const kind = crateAt(player, item, slot);
  const now = common.clock();
  if (!kind || lastEmptied.get(player) === now) return true;
  if (!atBank && !nearBank(player)) {
    player.sendMessage(ONLY_AT_BANK);
    return true;
  }
  const inventory = player.getInventory();
  const count = countIn(item, kind);
  const free = inventory.getFreeSlots();
  // The last fish takes the crate's own slot, if the camphor crate has a stack to go to.
  const given = count <= free + (inventory.contains(CAMPHOR_CRATE) ? 1 : 0) ? count : free;
  if (given <= 0 && count > 0) {
    player.sendMessage(NO_ROOM);
    return true;
  }
  lastEmptied.set(player, now);
  setLeft(player, kind, slot, count - given);
  if (given > 0) inventory.addItem(new Item(kind.fish, given));
  player.sendMessage(`You empty the crate and receive ${given} ${rawName(kind.fish)}.`);
  return true;
}

/** A crate used on a booth, a bank chest or a banker is emptied as by its option. */
function useAtBank(event) {
  if (!byCrate.has(event.item.getId())) return;
  event.handled = true;
  empty({ ...event, atBank: true });
}

/** The bank panel's and the deposit box's Empty: the fish go into the bank. */
function emptyIntoBank(event) {
  const { player, item, slot, op } = event;
  const kind = op === BANK_OP && crateAt(player, item, slot);
  if (!kind) return;
  event.handled = true;
  const { Bank, Item } = common.core();
  const count = countIn(item, kind);
  if (common.api().emitCanBankItem(player, new Item(kind.fish, count)) === false) return;
  const bank = player.getBank(Bank.getTabForItem(player, kind.fish));
  const moved = Math.min(count, bank.getAddableAmount(new Item(kind.fish, count)));
  if (moved <= 0 && count > 0) {
    bank.full();
    return;
  }
  bank.add(new Item(kind.fish, moved), false);
  event.deposited = moved > 0;
  setLeft(player, kind, slot, count - moved);
  if (Bank.isOpen(player)) {
    player.getBank(player.isSearchingBank() ? Bank.BANK_SEARCH_TAB_INDEX : player.getCurrentBankTab()).refreshItems();
  }
  player.sendMessage(`You empty ${moved} ${rawName(kind.fish)} into the bank.`);
}

/** Packs fish on their way into a hold by tens, while it has empty crates and a slot for the full one: how many went. */
function packIntoHold(owned, itemId, amount) {
  const kind = byFish.get(itemId);
  let packed = 0;
  while (kind && amount - packed >= CRATE_SIZE) {
    const slot = owned.cargo.findIndex((entry) => entry?.id === EMPTY_CRATE);
    if (slot < 0 || cargo.take(owned, slot, EMPTY_CRATE, 1) === 0) break;
    if (cargo.store(owned, kind.crate, 1) === 0) {
      cargo.store(owned, EMPTY_CRATE, 1);
      break;
    }
    packed += CRATE_SIZE;
  }
  return packed;
}

function attach(api) {
  api.onItemOnItem(ice, { noted: false });
  api.onItemOnItem(pack, { noted: false });
  for (const { name } of kinds) api.onItemAction(`Fish crate (${name})`, { Empty: empty });
  api.onCustomEvent("bank:item-used", useAtBank);
  api.onCustomEvent(api.core.Bank.INVENTORY_OP_EVENT, emptyIntoBank);
}

module.exports = { attach, packIntoHold, COUNT_META };
