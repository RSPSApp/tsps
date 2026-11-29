"use strict";

/**
 * The Slayer partnerships (Partner.Slayer.js), written whole to data/saves/slayer-partners.json on
 * every change, as the grouping store is: there are few of them and they change rarely.
 *
 * Both sides live in one file so a pair is one fact: a player dismissing their partner removes the
 * other player's entry too, whoever is online, and neither can be left holding half a partnership.
 * An attribute on each player could not do that — the record of an offline partner cannot be read
 * without loading their whole save.
 *
 * A character is `profile|encoded`: the account name encoded the way PlayerRelations keys friends
 * (FriendsChatManager.accountName), so a display name change, a case change or "a_b" for "a b"
 * cannot make a second entry, and a league or hardcore character's partnership is its own.
 *
 * Entry: { partner: "main|<encoded>", name: "Zezima", since: ms }
 *   name is the name the pair was made under, so the panel can say whose partner a player has
 *   while that partner is offline.
 */
const fs = require("fs");
const path = require("path");

const FILE_ENV = "TSPS_SLAYER_PARTNERS_FILE";
const DEFAULT_FILE = path.join("data", "saves", "slayer-partners.json");

let partners = null;

function file() {
  return process.env[FILE_ENV] || path.join(process.cwd(), DEFAULT_FILE);
}

/** `key` is `profile|encoded`, the same shape on both sides of a pair. */
const keyOf = (profile, account) => `${profile}|${account}`;

function load() {
  if (partners) return partners;
  const loaded = new Map();
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file(), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    partners = loaded;
    return partners;
  }
  for (const record of saved.partners ?? []) {
    if (typeof record?.account !== "string" || typeof record?.partner !== "string") continue;
    loaded.set(record.account, { partner: record.partner, name: String(record.name ?? ""), since: Number(record.since) || 0 });
  }
  // Only once it has all been read: a file that can't be keeps throwing, so save() can't replace it.
  partners = loaded;
  return partners;
}

function save() {
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp`;
  const entries = [...load().entries()].map(([account, entry]) => ({
    account, partner: entry.partner, name: entry.name, since: entry.since,
  }));
  fs.writeFileSync(temporary, JSON.stringify({ partners: entries }, null, 2));
  fs.renameSync(temporary, target);
}

/** The whole entry for this character ({ partner, name, since }), or null. */
function entryOf(key) {
  return load().get(key) ?? null;
}

/**
 * Pairs two characters, both ways, each entry holding the name of the one it names. A character
 * already partnered is repartnered: the caller checks for that first, this writes what it is told.
 */
function pair(a, b, now = Date.now()) {
  const entries = load();
  entries.set(a.key, { partner: b.key, name: b.name, since: now });
  entries.set(b.key, { partner: a.key, name: a.name, since: now });
  save();
}

/**
 * Ends this character's partnership and its partner's entry with it. Returns the partner's key
 * (which the caller may not be able to reach as a player), or null when there was no partnership.
 */
function unpair(key) {
  const entries = load();
  const mine = entries.get(key);
  if (!mine) return null;
  entries.delete(key);
  // The partner's own entry goes only when it still names this character: a repartnered player's
  // entry is theirs, not a leftover of this one.
  if (entries.get(mine.partner)?.partner === key) entries.delete(mine.partner);
  save();
  return mine.partner;
}

/** Every entry, for tests and the panel's reverse lookups. */
function all() {
  return load().entries();
}

/** Forgets what is in memory, so tests can read the file again as a restart would. */
function reset() {
  partners = null;
}

module.exports = {
  FILE_ENV, DEFAULT_FILE, keyOf, entryOf, pair, unpair, all, load, save, reset,
};
