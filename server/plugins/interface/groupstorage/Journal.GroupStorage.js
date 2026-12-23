"use strict";

/**
 * What each Save moved between a storage and a player, until that player's own save is stored.
 *
 * The storage file and the player's save are two stores that are written one after the other, so the
 * storage keeps an entry per Save, as the clan coffer does (Hall.Clans): { account, profile,
 * sequence, items: [[id, amount]] }, amounts above 0 deposited and below 0 withdrawn. The player's
 * save has the sequence of the last Save it holds. Once that is stored the entry goes; at login,
 * entries the save doesn't hold are undone; a start of the server settles what the stored saves don't
 * hold before anyone logs in (settleStored). An entry belongs to the storage, not the membership, so
 * it is settled for a member who has left and for a group that has ended.
 */

const { settleAtStart } = require("../../persistence/SettleAtStart");
const Items = require("./Items.GroupStorage");
const Store = require("./Store.GroupStorage");

const SEQUENCE_ATTRIBUTE = "group-storage:sequence";
/** Ours. */
const UNDONE = "Your last group storage changes weren't saved, so they were undone.";

/** Players whose entries are being settled now. */
const settling = new WeakSet();

let api;

function init(pluginApi) {
  api = pluginApi;
  api.persistAttribute(SEQUENCE_ATTRIBUTE, 0);
  api.onCustomEvent("journals:settle", (request) => {
    if (!recover(request.player)) request.settled = false;
  });
}

function characterOf(player) {
  return { account: String(api.core.Misc.stringToLongBigInt(player.getUsername())), profile: player.getProfile?.() ?? "main" };
}

const isCharacter = (entry, { account, profile }) => entry.account === account && entry.profile === profile;
const sequenceOf = (player) => player.getAttribute(SEQUENCE_ATTRIBUTE) ?? 0;

function totals(slots) {
  const sums = new Map();
  for (const item of slots) if (item) sums.set(item.id, (sums.get(item.id) ?? 0) + item.amount);
  return sums;
}

/** What turns `before` into `after`, as [[id, amount]]; moving slots changes nothing. */
function difference(before, after) {
  const [from, to] = [totals(before), totals(after)];
  return [...new Set([...from.keys(), ...to.keys()])]
    .map((id) => [id, (to.get(id) ?? 0) - (from.get(id) ?? 0)]).filter(([, amount]) => amount !== 0);
}

/**
 * Writes the storage with its entry before anything of the player's changes, so a failed write moves
 * nothing. The caller changes the inventory straight after, with no chance of a save between.
 */
function commit(player, groupId, slots) {
  const items = difference(Store.slotsOf(groupId), slots);
  const sequence = sequenceOf(player) + 1;
  const entries = Store.journalOf(groupId);
  try {
    Store.commit(groupId, slots, items.length ? [...entries, { ...characterOf(player), sequence, items }] : entries);
  } catch (error) {
    console.error("[group-storage] Couldn't write a storage", error);
    return false;
  }
  if (items.length) player.setAttribute(SEQUENCE_ATTRIBUTE, sequence);
  return true;
}

/** Lets go of the player's entries up to their sequence now, once their newest save is stored. */
function forgetOnceStored(player) {
  const character = characterOf(player);
  const sequence = sequenceOf(player);
  const covered = (entry) => isCharacter(entry, character) && entry.sequence <= sequence;
  if (!Store.all().some(([, storage]) => storage.journal.some(covered))) return;
  api.core.GameConstants.PLAYER_PERSISTENCE.flush(player)
    .then(() => Store.forget(covered))
    .catch((error) => console.error("[group-storage] Keeping journal entries: the player save isn't stored yet", error));
}

/** The player's bank tabs; the search tab repeats what is in the others. */
const bankTabs = (player) => (player.getBanks?.() ?? []).filter((_, tab) => tab !== api.core.Bank.BANK_SEARCH_TAB_INDEX);

/** The player's slots that hold `id` or its note, as { container, slot, amount }: inventory, bank, then worn. */
function slotsHolding(player, id) {
  const ids = [id, Items.notedOf(id)].filter((own) => own > 0);
  return [player.getInventory(), ...bankTabs(player), player.getEquipment()].filter(Boolean)
    .flatMap((container) => container.getItems().flatMap((item, slot) =>
      (item && ids.includes(item.getId()) && item.getAmount() > 0 && !item.getMeta?.() ? [{ container, slot, amount: item.getAmount() }] : [])));
}

const heldBy = (player, id) => slotsHolding(player, id).reduce((sum, { amount }) => sum + amount, 0);

/** Takes `amount` of `id` from the player; true if any of it was worn. */
function takeFrom(player, id, amount) {
  let left = amount;
  let worn = false;
  for (const { container, slot, amount: there } of slotsHolding(player, id)) {
    const taken = Math.min(left, there);
    if (taken <= 0) break;
    container.deleteAtSlot(slot, taken, false);
    left -= taken;
    worn ||= container === player.getEquipment();
  }
  return worn;
}

/** Puts items back in the storage; what it has no room for is returned. */
function putBack(slots, id, amount) {
  let at = slots.findIndex((item) => item?.id === id);
  if (at < 0) at = slots.findIndex((item) => !item);
  if (at < 0) return amount;
  const held = slots[at]?.amount ?? 0;
  const put = Math.min(amount, Items.MAX_AMOUNT - held);
  slots[at] = { id, amount: held + put };
  return amount - put;
}

/** Takes items out of the storage; how many it was short of. */
function takeOut(slots, id, amount) {
  let left = amount;
  slots.forEach((item, slot) => {
    if (item?.id !== id || left <= 0) return;
    const taken = Math.min(left, item.amount);
    left -= taken;
    slots[slot] = taken < item.amount ? { id, amount: item.amount - taken } : null;
  });
  return left;
}

/**
 * One storage without `net` ([[id, amount]], above 0 deposited): { slots, left }. `left` is what it is
 * short of (above 0), as another member has since taken it, and what it has no place for (below 0), as
 * it is full or its group has ended. Takes first, to make room for what goes back.
 */
function without(groupId, net) {
  const slots = Store.slotsOf(groupId, Store.MAX_CAPACITY);
  const ended = Store.endedAt(groupId) > 0;
  const left = [];
  for (const [id, amount] of net) if (amount > 0) left.push([id, takeOut(slots, id, amount)]);
  for (const [id, amount] of net) if (amount < 0) left.push([id, ended ? amount : -putBack(slots, id, -amount)]);
  return { slots, left: left.filter(([, amount]) => amount !== 0) };
}

/** [[id, amount]] with each id once. */
function summed(items) {
  const net = new Map();
  for (const [id, amount] of items) net.set(id, (net.get(id) ?? 0) + amount);
  return [...net].filter(([, amount]) => amount !== 0);
}

/** The player's part of what was undone, taken from them (above 0) before the rest is given. */
function settle(player, own) {
  let worn = false;
  for (const [id, amount] of own) if (amount > 0) worn = takeFrom(player, id, amount) || worn;
  for (const [id, amount] of own) {
    if (amount > 0) continue;
    const noted = amount < -1 ? Items.notedOf(id) : -1;
    player.getInventory().forceAdd(player, new api.core.Item(noted > 0 ? noted : id, -amount));
  }
  for (const bank of player.getBanks?.() ?? []) bank?.sortItems?.();
  player.getInventory().refreshItems();
  if (!worn) return;
  player.getEquipment().refreshItems();
  api.core.BonusManager?.update?.(player);
}

/** Whether what else the player has in a journal is settled: it can give them what they owe here. */
function settledElsewhere(player) {
  const request = { player, settled: true };
  api.emitCustomEvent("journals:settle", request);
  return request.settled;
}

/**
 * At login, and before a storage opens: undoes what the player's save doesn't hold, and lets the rest
 * go once it is stored. What a storage is short of comes out of the player's own items, and what it has
 * no place for goes to them; that part is an entry of its own, so that it is settled once too. Their
 * storages are one sum: what one gives can make up for another. False when it couldn't be written; the
 * entries and the player then stay as they were.
 */
function recover(player) {
  if (settling.has(player)) return true;
  settling.add(player);
  try {
    if (!settleStorages(player)) return false;
  } catch (error) {
    console.error("[group-storage] Couldn't settle a storage", error);
    return false;
  } finally {
    settling.delete(player);
  }
  forgetOnceStored(player);
  return true;
}

function settleStorages(player) {
  const character = characterOf(player);
  const saved = sequenceOf(player);
  const isLost = (entry) => isCharacter(entry, character) && entry.sequence > saved;
  const parts = Store.all().filter(([, { journal }]) => journal.some(isLost)).map(([groupId, { journal }]) => ({
    groupId, kept: journal.filter((entry) => !isLost(entry)),
    ...without(groupId, summed(journal.filter(isLost).flatMap((entry) => entry.items))),
  }));
  if (!parts.length) return true;
  const all = parts.flatMap(({ left }) => left);
  if (summed(all).some(([id, amount]) => amount > heldBy(player, id)) && !settledElsewhere(player)) return false;
  const carried = new Map(all.map(([id]) => [id, heldBy(player, id)]));
  for (const [id, amount] of all) if (amount < 0) carried.set(id, carried.get(id) - amount);
  const owed = [];
  const changes = parts.map(({ groupId, slots, left, kept }) => {
    const own = left.map(([id, amount]) => [id, Math.min(amount, carried.get(id))]).filter(([, amount]) => amount !== 0);
    for (const [id, amount] of own) if (amount > 0) carried.set(id, carried.get(id) - amount);
    owed.push(...own);
    return [groupId, slots, own.length ? [...kept, { ...character, sequence: saved + 1, items: own }] : kept];
  });
  Store.replace(changes);
  if (owed.length) {
    player.setAttribute(SEQUENCE_ATTRIBUTE, saved + 1);
    settle(player, summed(owed));
    api.emitCustomEvent("persistence:save", { player, reason: "group-storage" });
  }
  player.sendMessage(UNDONE);
  return true;
}

/** As the server starts (SettleAtStart). */
function settleStored() {
  settleAtStart(api.core.GameConstants.PLAYER_PERSISTENCE, {
    name: "group-storage",
    attribute: SEQUENCE_ATTRIBUTE,
    nameOf: (account) => api.core.Misc.longToString(BigInt(account)),
    journals: () => Store.all().filter(([, { journal }]) => journal.length).map(([key, { journal }]) => ({ key, journal })),
    itemsOf: (entry) => entry.items,
    entryOf: (character, items) => ({ ...character, items }),
    undo(groupId, net) {
      const { slots, left } = without(groupId, net);
      return { state: slots, left };
    },
    write: (changes) => Store.replace(changes.map(({ key, state, journal }) => [key, state, journal])),
  });
}

module.exports = { SEQUENCE_ATTRIBUTE, UNDONE, init, commit, forgetOnceStored, recover, settleStored };
