"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { CLIENT_READS } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");

test("the world's object sites are sdk.data.cache (a player looks them up on the wiki), no longer a client read", () => {
  assert.ok(!CLIENT_READS.includes("objectSites"));
  assert.ok(require("../plugins/player-sdk/runtime/Reads.PlayerSdk").DATA_METHODS.cache.includes("objectSites"));
  assert.ok(!CLIENT_READS.includes("mapIcons") && !CLIENT_READS.includes("mapKinds"));
});

test("a script's notebook is only its own 'script:' keys; npcsNear is capped at the view distance", () => {
  const { guarded } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");
  const calls = [];
  const server = { actor: "self", self: () => 1, name: () => "me", isPlayer: () => true, location: () => ({ x: 0, y: 0, z: 0 }) };
  const read = guarded(server, "attribute", (...args) => { calls.push(args); return 1; });
  assert.throws(() => read(1, "construction:contract"), /script:/);
  assert.equal(read(1, "script:notes"), 1);
  const near = guarded(server, "npcsNear", (...args) => { calls.push(args); return []; });
  near(1, 500);
  assert.equal(calls.at(-1)[1], 15);
});
