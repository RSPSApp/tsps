"use strict";

/**
 * Settling a player with the stores that keep a journal beside the players' saves (Group Storage, a clan's
 * coffer). An entry is { account, profile, sequence, ... } with what it moved, as [[id, amount]]: above 0
 * into the store, below 0 out of it. Entries above the last number the player's save holds are undone.
 *
 * What a store is then short of, as others have since taken it, is owed by the player: it comes out of
 * their own items, never out of the store again, however much others have put in since. That is an entry
 * with `owed`. What the player can't cover stays owed under STANDING, a number no save reaches, and is
 * settled when they have it. What a store has no place for goes to the player, as an ordinary entry.
 */

const STANDING = Number.MAX_SAFE_INTEGER;

/** [[id, amount]] with each id once, without those that come to nothing. */
function summed(items) {
  const net = new Map();
  for (const [id, amount] of items) net.set(id, (net.get(id) ?? 0) + amount);
  return [...net].filter(([, amount]) => amount !== 0);
}

/** A journal as text, whatever the order of its entries: what stays owed is written last, but has not changed for that. */
const inAnyOrder = (journal) => journal.map((entry) => JSON.stringify(entry)).sort().join("\n");

/**
 * All of a player's lost entries as one sum: what one store gives can make up for another. Changes
 * nothing. Null when there are none, false when `elsewhere()` was needed and failed, else:
 * - `changes`: the stores to write, as { key, state, journal };
 * - `own`: what to take from the player (above 0) and give them (below 0);
 * - `moved`: whether an entry with the number `saved + 1` was made for that.
 *
 * - `character`, `saved`: whose entries, and the last number their save holds; `isLost(entry)`.
 * - `stores`: { key, journal }; `itemsOf(entry)`, `entryOf(fields, items)`.
 * - `without(key, net)`: a store without `net`, as { state, left }, `left` being what it is short of
 *   (above 0) or has no place for (below 0).
 * - `held(id)`: how many the player has.
 * - `elsewhere()`: settles their other journals, which can give them what they owe here.
 */
function settlement({ character, saved, isLost, stores, itemsOf, entryOf, without, held, elsewhere }) {
  const parts = stores.filter(({ journal }) => journal.some(isLost)).map(({ key, journal }) => {
    const lost = journal.filter(isLost);
    const { state, left } = without(key, summed(lost.filter(({ owed }) => !owed).flatMap(itemsOf)));
    const debts = [...left.filter(([, amount]) => amount > 0), ...lost.filter(({ owed }) => owed).flatMap(itemsOf)];
    return { key, journal, state, debts: summed(debts), gives: left.filter(([, amount]) => amount < 0) };
  });
  if (!parts.length) return null;
  const all = parts.flatMap(({ debts, gives }) => [...debts, ...gives]);
  if (summed(all).some(([id, amount]) => amount > held(id)) && !elsewhere()) return false;
  const carried = new Map(all.map(([id]) => [id, held(id)]));
  for (const [id, amount] of all) if (amount < 0) carried.set(id, carried.get(id) - amount);
  const own = [];
  const changes = parts.map(({ key, journal, state, debts, gives }) => {
    const paid = debts.map(([id, amount]) => [id, Math.min(amount, carried.get(id))]).filter(([, amount]) => amount > 0);
    for (const [id, amount] of paid) carried.set(id, carried.get(id) - amount);
    own.push(...gives, ...paid);
    const rest = summed([...debts, ...paid.map(([id, amount]) => [id, -amount])]);
    const entries = [[{ sequence: saved + 1 }, gives], [{ sequence: saved + 1, owed: true }, paid], [{ sequence: STANDING, owed: true }, rest]];
    const after = [...journal.filter((entry) => !isLost(entry)),
      ...entries.filter(([, items]) => items.length).map(([fields, items]) => entryOf({ ...character, ...fields }, items))];
    return { key, state, journal: after, same: inAnyOrder(after) === inAnyOrder(journal) };
  });
  return { changes: changes.filter(({ same }) => !same), own: summed(own), moved: own.length > 0 };
}

module.exports = { STANDING, settlement, summed };
