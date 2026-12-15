"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { groupOf, slug } = require("../plugins/player-sdk/MapIcons.PlayerSdk");
const { CLIENT_READS } = require("../plugins/player-sdk/Reads.PlayerSdk");

test("sdk.map reads are client reads (a player sees the world map)", () => {
  assert.ok(CLIENT_READS.includes("mapIcons"));
  assert.ok(CLIENT_READS.includes("mapKinds"));
});

test("icon names are grouped and slugged", () => {
  assert.equal(groupOf("Fishing spot"), "fishing");
  assert.equal(groupOf("Slayer Master"), "slayer");
  assert.equal(slug("Fishing  Spot!"), "fishing spot");
});
