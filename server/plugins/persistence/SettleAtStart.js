"use strict";

/**
 * A store kept in a file of its own (a group's storage, a clan's coffer) has a journal: an entry for each
 * change a player's own save may not hold yet, { account, profile, sequence, ... }. As the server starts,
 * before anyone can log in, the entries the stored saves don't hold are undone together, so the order
 * players return in doesn't matter. Only the saves of players with an entry are read.
 *
 * What the store can't settle alone, as others have since taken it or there is no room, stays as the
 * player's entry, and so does one with nothing in it when all is settled: their next login settles the
 * rest and tells them. An entry is left alone when its player has no stored save, one that can't be read, or
 * a recovery file. Doing it again changes nothing. Nothing here stops the server from starting.
 */

/** The last number each character's stored save holds, or null to leave their entries as they are. */
function storedSequences(persistence, { name, attribute, nameOf }) {
  const known = new Map();
  const read = (account, profile) => {
    const username = nameOf(account);
    if (!username) throw new Error("It names nobody");
    if (persistence.heldFromLogin?.(username, profile)) return null;
    const save = persistence.load(username, profile);
    if (!save) return null;
    const sequence = save.attributes?.[attribute] ?? 0;
    if (!Number.isInteger(sequence)) throw new Error(`${attribute} is ${sequence}`);
    return sequence;
  };
  return ({ account, profile }) => {
    const key = `${profile}:${account}`;
    if (!known.has(key)) {
      try {
        known.set(key, read(account, profile));
      } catch (error) {
        console.error(`[${name}] Leaving the entries of ${key}: their save can't be read`, error);
        known.set(key, null);
      }
    }
    return known.get(key);
  };
}

function add(sums, id, amount) {
  if (!Number.isInteger(id) || !Number.isInteger(amount)) throw new Error("An entry can't be read");
  sums.set(id, (sums.get(id) ?? 0) + amount);
}

/** The characters with entries their stored save doesn't hold, the oldest first, and the entries that stay. */
function sortEntries(journal, sequenceOf, itemsOf) {
  const lost = new Map();
  const kept = [];
  for (const entry of journal) {
    const saved = sequenceOf(entry);
    if (saved === null) kept.push(entry);
    if (saved === null || entry.sequence <= saved) continue;
    const key = `${entry.profile}:${entry.account}`;
    const character = lost.get(key) ?? { account: entry.account, profile: entry.profile, sequence: saved + 1, moved: new Map() };
    lost.delete(key); // by their newest entry
    lost.set(key, character);
    for (const [id, amount] of itemsOf(entry)) add(character.moved, id, amount);
  }
  return { lost: [...lost.values()], kept };
}

/** Leaves `amount` of `id` with the characters it came from: what they put in (above 0) or took out (below 0). */
function leaveWith(lost, id, amount) {
  let left = amount;
  for (const { moved, rest } of lost) {
    const own = moved.get(id) ?? 0;
    const part = left > 0 ? Math.min(left, Math.max(0, own)) : Math.max(left, Math.min(0, own));
    if (part !== 0) rest.push([id, part]);
    left -= part;
  }
}

/** One store's change, or null when there is nothing to settle. */
function settled({ key, journal }, sequenceOf, { itemsOf, entryOf, undo }) {
  const { lost, kept } = sortEntries(journal, sequenceOf, itemsOf);
  const net = new Map();
  for (const character of lost) {
    character.rest = [];
    for (const [id, amount] of character.moved) add(net, id, amount);
  }
  const { state, left } = undo(key, [...net].filter(([, amount]) => amount !== 0));
  for (const [id, amount] of left) leaveWith(lost, id, amount);
  const after = [...kept, ...lost.map(({ account, profile, sequence, rest }) => entryOf({ account, profile, sequence }, rest))];
  return JSON.stringify(after) === JSON.stringify(journal) ? null : { key, state, journal: after };
}

/**
 * - `name`: for the log; `attribute`: the player attribute with the last number their save holds.
 * - `nameOf(account)`: the player's name.
 * - `journals()`: every store with entries, as { key, journal }.
 * - `itemsOf(entry)`: what it moved, as [[id, amount]], above 0 into the store.
 * - `entryOf(character, items)`: such an entry.
 * - `undo(key, net)`: the store without `net`, and what it couldn't settle, with the same signs: { state, left }. Changes nothing.
 * - `write(changes)`: stores them ([{ key, state, journal }]) in one write.
 */
function settleAtStart(persistence, store) {
  const { name, journals, write } = store;
  try {
    const sequenceOf = storedSequences(persistence, store);
    const changes = [];
    for (const open of journals()) {
      try {
        const change = settled(open, sequenceOf, store);
        if (change) changes.push(change);
      } catch (error) {
        console.error(`[${name}] Leaving ${open.key} as it is: its entries can't be settled`, error);
      }
    }
    if (changes.length) write(changes);
  } catch (error) {
    console.error(`[${name}] Couldn't settle the entries at the start; logins will`, error);
  }
}

module.exports = { settleAtStart };
