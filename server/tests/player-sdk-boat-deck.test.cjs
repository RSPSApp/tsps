"use strict";
// Aboard, a client draws the deck's own objects a level above the one everyone on it stands on: a script sees and uses them all the same.
// Run after `yarn build`: node --test tests/player-sdk-boat-deck.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("a player aboard sees the helm and the sails, takes the helm and sails", async (t) => {
  const dock = { x: 3069, y: 2987 }; // The Pandemonium's landing (data.server.sailingDock)
  const s = await scenario(t, { at: [dock.x, dock.y], skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, boat: "raft" });
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { read, actions } = sdk.client;
    await actions.waitForTicks(4);
    seen.ashore = read.findNearbyLoc(/^Helm$/);
    seen.boarded = await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    const me = read.getPlayer();
    seen.level = me.z;
    seen.helm = read.findNearbyLoc(/^Helm$/, { option: "Navigate" });
    seen.sails = read.findNearbyLoc(/^Sails$/, { option: "Set" });
    seen.twice = read.getNearbyLocs({ radius: 10 }).filter((loc) => loc.name === "Helm").length;
    seen.took = await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    seen.from = read.boatAt(read.self());
    seen.sailed = await actions.sailTo(3013, 2998, 4, { timeoutTicks: 400 });
    seen.to = read.boatAt(read.self());
  }, { maxTicks: 700 });
  assert.equal(run.error ?? null, null);
  assert.equal(seen.ashore, null, "a helm ashore is another boat's, too far to use");
  assert.equal(seen.boarded.success, true, seen.boarded.message);
  assert.ok(seen.helm, "the helm is in view");
  assert.ok(seen.sails, "the sails are in view");
  assert.equal(seen.helm.z, seen.level, "on the level the player stands on, which is where a click finds it");
  assert.equal(seen.twice, 1);
  assert.equal(seen.took.success, true, seen.took.message);
  assert.equal(seen.sailed.success, true, seen.sailed.message);
  assert.ok(Math.max(Math.abs(seen.to.x - 3013), Math.abs(seen.to.y - 2998)) <= 5, JSON.stringify(seen.to));
  assert.notDeepEqual(seen.to, seen.from);
});

test("sailTo keeps the boat off Crandor's reefs, which lie on the shortest way to Catherby", async (t) => {
  const to = { x: 2835, y: 3418 };
  const s = await scenario(t, { at: [3069, 2987], skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, boat: "raft" });
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { read, actions } = sdk.client;
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    seen.sailed = await actions.sailTo(to.x, to.y, 6, { timeoutTicks: 1500 });
    seen.reefs = read.getChat({ limit: 100 }).filter((m) => /withstand/.test(m.text)).map((m) => m.text);
  }, { maxTicks: 1800 });
  assert.equal(run.error ?? null, null);
  assert.deepEqual(seen.reefs, []);
  assert.equal(seen.sailed.success, true, seen.sailed.message);
});
