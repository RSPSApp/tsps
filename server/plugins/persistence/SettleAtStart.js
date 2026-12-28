"use strict";

/**
 * A store kept in a file of its own (a group's storage, a clan's coffer) has a journal: an entry for each
 * change a player's own save may not hold yet (SettleJournal). As the server starts,
 * before anyone can log in, the entries the stored saves don't hold are undone together, so the order
 * players return in doesn't matter. Only the saves of players with an entry are read.
 *
 * What the store can't settle alone stays for the player's next login: what others have since taken is
 * owed by them (`owed`), which no start touches, and what there is no room for is their entry again. An
 * entry with nothing in it tells them when all is settled. An entry is left alone when its player has no
 * stored save, one that can't be read, or a recovery file. Doing it again changes nothing. Nothing here stops the server from starting.
 */

const { STANDING, summed } = require("./SettleJournal");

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

/** The characters with entries their stored save doesn't hold, the oldest first, and the entries that stay. */
function sortEntries(journal, sequenceOf, itemsOf) {
  const lost = new Map();
  const kept = [];
  for (const entry of journal) {
    const saved = sequenceOf(entry);
    if (saved === null || (entry.owed && entry.sequence > saved)) kept.push(entry);
    if (saved === null || entry.owed || entry.sequence <= saved) continue;
    const key = `${entry.profile}:${entry.account}`;
    const character = lost.get(key) ?? { account: entry.account, profile: entry.profile, sequence: saved + 1, items: [] };
    lost.delete(key); // by their newest entry
    lost.set(key, character);
    for (const [id, amount] of itemsOf(entry)) {
      if (!Number.isInteger(id) || !Number.isInteger(amount)) throw new Error("An entry can't be read");
      character.items.push([id, amount]);
    }
  }
  return { lost: [...lost.values()].map((character) => ({ ...character, moved: new Map(summed(character.items)), owed: [], over: [] })), kept };
}

/** Leaves `amount` of `id` with the characters it came from: what they put in (above 0) or took out (below 0). */
function leaveWith(lost, id, amount) {
  let left = amount;
  for (const { moved, owed, over } of lost) {
    const own = moved.get(id) ?? 0;
    const part = left > 0 ? Math.min(left, Math.max(0, own)) : Math.max(left, Math.min(0, own));
    if (part !== 0) (part > 0 ? owed : over).push([id, part]);
    left -= part;
  }
}

/** One store's change, or null when there is nothing to settle. */
function settled({ key, journal }, sequenceOf, { itemsOf, entryOf, without }) {
  const { lost, kept } = sortEntries(journal, sequenceOf, itemsOf);
  const { state, left } = without(key, summed(lost.flatMap(({ moved }) => [...moved])));
  for (const [id, amount] of left) leaveWith(lost, id, amount);
  const owed = lost.filter((character) => character.owed.length)
    .map(({ account, profile, owed: items }) => entryOf({ account, profile, sequence: STANDING, owed: true }, items));
  const rest = lost.map(({ account, profile, sequence, over }) => entryOf({ account, profile, sequence }, over));
  const after = [...kept, ...owed, ...rest];
  return JSON.stringify(after) === JSON.stringify(journal) ? null : { key, state, journal: after };
}

/**
 * - `name`: for the log; `attribute`: the player attribute with the last number their save holds.
 * - `nameOf(account)`: the player's name.
 * - `stores()`: { key, journal } of each; `itemsOf`, `entryOf` and `without` as SettleJournal has them.
 * - `write(changes)`: stores them ([{ key, state, journal }]) in one write.
 */
function settleAtStart(persistence, store) {
  const { name, stores, write } = store;
  try {
    const sequenceOf = storedSequences(persistence, store);
    const changes = [];
    for (const open of stores()) {
      if (!open.journal.length) continue;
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
