"use strict";

// sdk.data: static knowledge, in the bucket that says where it comes from (docs/player-sdk.md, "The namespace charter").
//
//   sdk.data.cache   what the client's cache defines (definitions, gameval names, map icons)
//   sdk.data.db      generated wiki knowledge (osrsreboxed-db): drops, shops, prices
//   sdk.data.server  the last resort: facts only server content knows, exported to committed JSON (scripts/player-sdk-data.cjs);
//                    a ceiling that only goes down (tests/player-sdk-data.test.cjs), the goal is none
//
// Nothing here is live state, and a script, a draft and a plan read the same object: it does not depend on any one player.
// The entries that moved here from `sdk.client.read` (Reads.PlayerSdk DATA_METHODS) are methods of the query engine of the world; the
// entries `sdk.data` always had (Data.PlayerSdk) keep their flat paths and are listed in their bucket too.

const { DATA_METHODS } = require("../runtime/Reads.PlayerSdk");

/** The flat paths `sdk.data` always had, and the bucket each belongs to (the flat path stays; the bucket path is the new one). */
const FLAT_ENTRIES = Object.freeze({
  cache: Object.freeze(["items", "objects", "isBankNote"]),
  db: Object.freeze(["item"]),
  server: Object.freeze([
    "tickMs", "styles", "prayers", "overheadPrayers", "protectionPrayers", "protectingPrayer", "slots", "combatLevel",
    "canWearWithStats", "combatSpell", "combatSpellName", "special", "potionName", "isFood", "isComboFood", "foodBite", "eatDelay",
  ]),
});

/** Keys of `sdk.data` that are not entries: `cache` is a bucket that already existed (names the client's cache has). */
const BUCKET_KEYS = Object.freeze(["cache", "db", "server"]);

const BUCKETS = Object.freeze(["cache", "db", "server"]);

let built = null;
let builtFrom = null;

const worldQueries = () => require("../runtime/Queries.PlayerSdk").worldServer();

function methodsOf(bucket) {
  const out = {};
  const { DataServer } = require("./DataServer.PlayerSdk");
  // the exported facts are read from JSON; the rest of the moved methods are methods of the world's query engine
  for (const name of DATA_METHODS[bucket] ?? []) out[name] = typeof DataServer[name] === "function" ? DataServer[name] : (...args) => worldQueries()[name](...args);
  return out;
}

const pick = (source, names) => Object.fromEntries(names.filter((name) => name in source).map((name) => [name, source[name]]));

/** `sdk.data`: the entries `sdk.data` always had, plus the three buckets. The same object for every script, draft and plan. */
function dataOf() {
  const base = require("./Data.PlayerSdk").gameData();
  if (built && builtFrom === base) return built;
  built = Object.freeze({
    ...base,
    cache: Object.freeze({ ...base.cache, ...pick(base, FLAT_ENTRIES.cache), ...methodsOf("cache") }),
    db: Object.freeze({ ...pick(base, FLAT_ENTRIES.db), ...methodsOf("db") }),
    server: Object.freeze({ ...pick(base, FLAT_ENTRIES.server), ...methodsOf("server") }),
  });
  builtFrom = base;
  return built;
}

/** Every entry of `sdk.data` by bucket: `{ cache: [names], db: [names], server: [names] }` (what the guard tests and API.md count). */
function entriesOf() {
  const out = {};
  for (const bucket of BUCKETS) {
    out[bucket] = [...(bucket === "cache" ? ["varbit", "varp", "component", "interface", "loc", "npc", "obj", "inv"] : []), ...FLAT_ENTRIES[bucket], ...(DATA_METHODS[bucket] ?? [])];
  }
  return out;
}

module.exports = { dataOf, entriesOf, FLAT_ENTRIES, BUCKET_KEYS, BUCKETS };
