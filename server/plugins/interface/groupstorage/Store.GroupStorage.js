"use strict";

/**
 * Every group's storage, written whole to data/saves/group-storage.json (TSPS_GROUP_STORAGE_FILE
 * overrides it) at each save, as the groups' own store is: one write per Save, atomically through
 * a temporary file. A storage is keyed by its Grouping group id and is a row of up to MAX_CAPACITY slots,
 * each { id, amount } or empty (null); withdrawing leaves the slot empty until "Shuffle items up".
 *
 * Nothing is thrown away: a group that ends with items still stored (Grouping refuses that, but a
 * leaver's deposit could still land in a group as it ends) keeps its record, marked ended, for an
 * administrator to return.
 *
 * Beside its slots a storage keeps its journal, entries for Saves whose player's own save isn't stored
 * yet (Journal), in the same write.
 */

const fs = require("fs");
const path = require("path");

const FILE_ENV = "TSPS_GROUP_STORAGE_FILE";
const DEFAULT_FILE = path.join("data", "saves", "group-storage.json");
/** Wiki (Group Ironman Mode): "Initially, there are 80 bank spaces", unlocked "up to a maximum of 200". */
const CAPACITY = 80;
const MAX_CAPACITY = 200;

/** groupId -> { slots: Array<{ id, amount } | null>, ended: ms (0 while the group lasts), journal: entries (Journal) } */
let storages = null;

function file() {
  return process.env[FILE_ENV] || path.join(process.cwd(), DEFAULT_FILE);
}

function emptySlots(length = CAPACITY) {
  return Array.from({ length }, () => null);
}

let aliases;

function init(api) {
  aliases = api.core.Item.pluginAliases;
}

const savedId = id => aliases?.savedItem(id) ?? id;
const liveId = id => typeof id === "string" ? aliases?.itemId(id) ?? id : id;

function mapJournal(journal, convert) {
  return journal.map(entry => ({ ...entry, items: entry.items.map(([id, amount]) => [convert(id), amount]) }));
}

function unavailable(groupId) {
  const storage = load().get(Number(groupId));
  return !!storage?.damaged || storage?.slots.some(item => typeof item?.id === "string") ||
    storage?.journal.some(entry => entry.items.some(([id]) => typeof id === "string"));
}

function revive(record) {
  const slots = emptySlots(MAX_CAPACITY);
  const journal = record.journal ?? [];
  if (!Array.isArray(journal) || journal.some(entry => !Array.isArray(entry?.items) ||
      entry.items.some(pair => !Array.isArray(pair) || pair.length !== 2 ||
        !(Number.isInteger(pair[0]) || typeof pair[0] === "string") || !Number.isInteger(pair[1])))) {
    console.error(`[group-storage] Preserving group ${record.groupId} with an invalid journal`);
    return { slots, ended: record.ended ?? 0, journal: [], damaged: record };
  }
  for (const [slot, id, amount] of record.items ?? []) {
    if (Number.isInteger(slot) && slot >= 0 && slot < MAX_CAPACITY && (id > 0 || typeof id === "string") && amount > 0) slots[slot] = { id: liveId(id), amount };
  }
  return { slots, ended: Number(record.ended) || 0, journal: mapJournal(journal, liveId) };
}

function load() {
  if (storages) return storages;
  const loaded = new Map();
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file(), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    storages = loaded;
    return storages;
  }
  for (const record of saved.storages ?? []) loaded.set(Number(record.groupId), revive(record));
  // Only once it has all been read: a file that can't be read keeps throwing, so save() can't replace it.
  storages = loaded;
  return storages;
}

function serialise(groupId, { slots, ended, journal, damaged }) {
  if (damaged) return damaged;
  const items = [];
  slots.forEach((item, slot) => item && items.push([slot, savedId(item.id), item.amount]));
  return { groupId, items, ...(ended ? { ended } : {}), ...(journal.length ? { journal: mapJournal(journal, savedId) } : {}) };
}

const isKept = ({ slots, journal, damaged }) => !!damaged || slots.some(Boolean) || journal.length > 0;

function save() {
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp`;
  const records = [...load()].filter(([, storage]) => isKept(storage)).map(([id, storage]) => serialise(id, storage));
  fs.writeFileSync(temporary, JSON.stringify({ storages: records }, null, 2));
  fs.renameSync(temporary, target);
}

/**
 * A copy of the group's slots, empty ones null: `size` of them (CAPACITY at least), or more when
 * items sit further on (a storage never hides what it holds).
 */
function slotsOf(groupId, size = CAPACITY) {
  const stored = load().get(Number(groupId))?.slots ?? [];
  const last = stored.reduce((at, item, slot) => (item ? slot : at), -1);
  const length = Math.min(MAX_CAPACITY, Math.max(CAPACITY, size, last + 1));
  return Array.from({ length }, (_, slot) => (stored[slot] ? { ...stored[slot] } : null));
}

function isEmpty(groupId) {
  const storage = load().get(Number(groupId));
  return !storage?.damaged && !storage?.slots.some(Boolean);
}

/** Sets these storages ([groupId, storage]) in one write; when it fails they stay as they were, and it throws. */
function write(changes) {
  const before = load();
  if (changes.some(([id]) => before.get(id)?.damaged)) throw new Error("Cannot replace damaged group storage");
  storages = new Map([...before, ...changes]);
  try {
    save();
  } catch (error) {
    storages = before;
    throw error;
  }
}

function filled(slots) {
  const kept = emptySlots(MAX_CAPACITY);
  slots.slice(0, MAX_CAPACITY).forEach((item, slot) => {
    if (item && item.amount > 0) kept[slot] = { id: item.id, amount: item.amount };
  });
  return kept;
}

/** Replaces the group's slots with `slots`, and its journal if one is given, and saves. */
function commit(groupId, slots, journal = journalOf(groupId)) {
  write([[Number(groupId), { slots: filled(slots), ended: 0, journal }]]);
}

/** The same for several storages at once ([groupId, slots, journal]), each staying ended if it was. */
function replace(changes) {
  write(changes.map(([groupId, slots, journal]) => [groupId, { slots: filled(slots), ended: endedAt(groupId), journal }]));
}

/** Every storage, as [groupId, { slots, ended, journal }]. */
function all() {
  return [...load()];
}

function journalOf(groupId) {
  return load().get(Number(groupId))?.journal ?? [];
}

/** Drops the journal entries `covered` accepts. */
function forget(covered) {
  const changes = all().filter(([, { journal }]) => journal.some(covered))
    .map(([groupId, storage]) => [groupId, { ...storage, journal: storage.journal.filter((entry) => !covered(entry)) }]);
  if (changes.length) write(changes);
}

/** The group has ended: an empty storage goes, one with items or a journal is kept and marked ended. */
function end(groupId, now = Date.now()) {
  const storage = load().get(Number(groupId));
  if (!storage) return;
  if (isKept(storage)) storage.ended = now;
  else storages.delete(Number(groupId));
  save();
}

function endedAt(groupId) {
  return load().get(Number(groupId))?.ended ?? 0;
}

/** Forgets what is in memory, so tests can read the file again as a restart would. */
function reset() {
  storages = null;
}

module.exports = { init, unavailable, FILE_ENV, CAPACITY, MAX_CAPACITY, slotsOf, isEmpty, commit, replace, all, journalOf, forget, end, endedAt, reset };
