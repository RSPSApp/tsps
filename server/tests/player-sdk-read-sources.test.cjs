"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { CLIENT_READS, READ_SOURCES } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");

test("every client read declares where it comes from, exactly once", () => {
  const seen = new Map();
  for (const [source, names] of Object.entries(READ_SOURCES)) {
    for (const name of names) {
      assert.ok(!seen.has(name), `${name} is listed under both ${seen.get(name)} and ${source}`);
      seen.set(name, source);
    }
  }
  assert.deepEqual(CLIENT_READS.filter((name) => !seen.has(name)), [], "a client read needs a source in READ_SOURCES: packets, rule or own (never server; a static fact is sdk.data)");
  assert.deepEqual([...seen.keys()].filter((name) => !CLIENT_READS.includes(name)), [], "READ_SOURCES names a read that is not a client read");
});

test("the reads still built on the server's own objects only shrink: new reads come from packets, the cache and the map", () => {
  // Move a read to `packets` (built on ClientView) and lower this number; never raise it.
  assert.ok(READ_SOURCES.server.length <= 0, `${READ_SOURCES.server.length} reads still read the server's objects directly`);
});

test("there is no static source: a static fact is sdk.data, not a client read", () => {
  assert.equal(Object.hasOwn(READ_SOURCES, "static"), false);
  assert.deepEqual(Object.keys(READ_SOURCES).sort(), ["own", "packets", "rule", "server"]);
});

test("a client read in the read group comes only from packets or the script's own notes; a rule is a query", () => {
  const { classify } = require("../plugins/player-sdk/runtime/Groups.PlayerSdk");
  const allowed = new Set([...READ_SOURCES.packets, ...READ_SOURCES.own]);
  const inRead = CLIENT_READS.filter((name) => classify(name)?.group === "read");
  assert.ok(inRead.length > 20);
  assert.deepEqual(inRead.filter((name) => !allowed.has(name)), [], "a group-read must be packets or own; a derived read belongs in queries");
  for (const name of READ_SOURCES.rule) assert.equal(classify(name)?.group, "queries", `${name} is a rule, so a query`);
});

test("the moved methods sit where C4 put them: derived reads are queries, members facts are sdk.data.cache", () => {
  const { classify } = require("../plugins/player-sdk/runtime/Groups.PlayerSdk");
  const { DATA_METHODS } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");
  for (const name of ["weaponInterface", "staffEquipped", "onCooldown", "getCombatStyle", "getWorldEntities"]) assert.equal(classify(name)?.group, "queries", name);
  for (const name of ["membersWorld", "membersArea"]) {
    assert.ok(DATA_METHODS.cache.includes(name), name);
    assert.ok(!CLIENT_READS.includes(name), `${name} is not a client read`);
  }
});
