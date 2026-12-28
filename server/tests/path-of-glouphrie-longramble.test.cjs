"use strict";

/** The Path of Glouphrie: Longramble by the Poison Waste, one of him for everyone, whose talk sends the player on. */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const SPAWNS = require("../data/definitions/npc-spawns.json");
const PARENT = 12505; // pog_gnome_longramble: the client draws him as 12466 once varbit 15288 is 26
const LONGRAMBLE = 12466;

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2340, 3091]], { definitions: true }));
after(() => h.teardown());

const talk = (f) => h.converse(f, () => h.talk(f, h.spawn(f, PARENT, [2340, 3091, 0])));

test("the world has one Longramble, the one each player's client shows or hides", () => {
  const rows = SPAWNS.filter((row) => row.id === PARENT || row.id === LONGRAMBLE);
  assert.deepEqual(rows.map((row) => [row.id, row.x, row.y, row.level]), [[PARENT, 2340, 3091, 0]]);
});

test("the quest adds no second Longramble", (t) => {
  const f = h.actor(t, { stage: 24, at: [2340, 3096, 0] });
  h.ticks(f, 5);
  const seen = [...h.core.World.getNpcs()].filter((npc) => npc && [PARENT, LONGRAMBLE].includes(npc.getId()));
  assert.equal(seen.length, 0);
});

test("hearing Longramble out sends the player on to the spirit tree", async (t) => {
  const f = h.actor(t, { stage: 24, at: [2340, 3092, 0] });
  const said = await talk(f);
  assert.ok(said.some((line) => line.includes("Hmm, I'd better have a look myself")), JSON.stringify(said));
  assert.equal(h.stage(f), 28);
});

test("a player who had the talk before this change is sent on by the next one", async (t) => {
  const f = h.actor(t, { stage: 24, at: [2340, 3092, 0] });
  await talk(f);
  h.quest(h.key).setStage(f.player, 26); // as the old talk left it
  const said = await talk(f);
  assert.ok(said.some((line) => line.includes("Where did you say that outlet was?")), JSON.stringify(said));
  assert.equal(h.stage(f), 28);
});
