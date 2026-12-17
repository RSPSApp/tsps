"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { CLIENT_READS, READ_SOURCES } = require("../plugins/player-sdk/Reads.PlayerSdk");

test("every client read declares where it comes from, exactly once", () => {
  const seen = new Map();
  for (const [source, names] of Object.entries(READ_SOURCES)) {
    for (const name of names) {
      assert.ok(!seen.has(name), `${name} is listed under both ${seen.get(name)} and ${source}`);
      seen.set(name, source);
    }
  }
  assert.deepEqual(CLIENT_READS.filter((name) => !seen.has(name)), [], "a client read needs a source in READ_SOURCES: packets, static, rule or own (never server: a read comes from the packets, the cache or the map)");
  assert.deepEqual([...seen.keys()].filter((name) => !CLIENT_READS.includes(name)), [], "READ_SOURCES names a read that is not a client read");
});

test("the reads still built on the server's own objects only shrink: new reads come from packets, the cache and the map", () => {
  // Move a read to `packets` (built on ClientView) and lower this number; never raise it.
  assert.ok(READ_SOURCES.server.length <= 0, `${READ_SOURCES.server.length} reads still read the server's objects directly`);
});
