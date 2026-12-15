"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { groupOf, slug } = require("../plugins/player-sdk/MapIcons.PlayerSdk");
const { CLIENT_READS } = require("../plugins/player-sdk/Reads.PlayerSdk");

test("the map reads are client reads (a player sees the world map)", () => {
  assert.ok(CLIENT_READS.includes("mapIcons"));
  assert.ok(CLIENT_READS.includes("mapKinds"));
});

test("icon names are grouped and slugged", () => {
  assert.equal(groupOf("Fishing spot"), "fishing");
  assert.equal(groupOf("Slayer Master"), "slayer");
  assert.equal(slug("Fishing  Spot!"), "fishing spot");
});

test("a script's notebook is only its own 'script:' keys; npcsNear is capped at the view distance", () => {
  const { guarded } = require("../plugins/player-sdk/Reads.PlayerSdk");
  const calls = [];
  const server = { actor: "self", self: () => 1, name: () => "me", isPlayer: () => true, location: () => ({ x: 0, y: 0, z: 0 }) };
  const read = guarded(server, "attribute", (...args) => { calls.push(args); return 1; });
  assert.throws(() => read(1, "construction:contract"), /script:/);
  assert.equal(read(1, "script:notes"), 1);
  const near = guarded(server, "npcsNear", (...args) => { calls.push(args); return []; });
  near(1, 500);
  assert.equal(calls.at(-1)[1], 15);
});
