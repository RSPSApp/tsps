"use strict";

/** The Path of Glouphrie: the Poison Waste's spirit tree is healed for the player who healed it, not for everyone. */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const TREE = 49598; // the map's tree, which each client draws dying or healed from varbit 15288
const TREE_TILE = [2338, 3110];
const CRYSTAL_CHIME = 28577;

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2339, 3111]], { definitions: true }));
after(() => h.teardown());

const beside = (t, stage) => h.actor(t, { stage, at: [2340, 3108, 0], items: [CRYSTAL_CHIME], done: ["tree_gnome_village"] });
const talk = (f, option = 1) => h.converse(f, () => h.clickObject(f, TREE, TREE_TILE, option));

test("a player who has healed the tree does not heal it for the next one", async (t) => {
  beside(t, 40);
  const f = beside(t, 28);
  const { ObjectManager, Location } = h.core;
  assert.deepEqual(ObjectManager.objectsAt(new Location(2339, 3111, 0)).map((object) => object.getId()), [], "no shared copy");
  const first = await talk(f);
  assert.ok(first.some((line) => line.includes("Was that you calling me?")), JSON.stringify(first.slice(0, 3)));
  assert.equal(h.stage(f), 34);
  await talk(f);
  assert.equal(h.stage(f), 36);
});

test("asked again before the chime is used, the tree repeats what to do", async (t) => {
  const f = beside(t, 28);
  await talk(f);
  const second = await talk(f);
  assert.deepEqual(await talk(f), second);
  assert.equal(h.stage(f), 36);
});

test("before the quest leads there, the tree has nothing to say", async (t) => {
  const f = beside(t, 2);
  await talk(f);
  assert.ok(f.messages.some(({ text }) => text === "The tree doesn't look very well, or talkative."), JSON.stringify(f.messages));
});

test("the final line after Hazelmere opens the sewer without another tree click", async (t) => {
  const f = beside(t, 36);
  const [x, y] = TREE_TILE;
  await h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, itemId: CRYSTAL_CHIME, slot: 0, objectId: TREE, x, y });
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text, /Thank you, tree whisperer/);
  assert.equal(h.stage(f), 38);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text, /not a bad job/);
  assert.equal(h.stage(f), 38);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text, /the Anima Mundi cries out/);
  assert.equal(h.stage(f), 40);
  await h.continueLine(f);
  assert.ok(!f.messages.some(({ text }) => text === "Nothing interesting happens."));
  h.ticks(f, 8); // Let the healing camera release control before walking to the sewer.
  f.player.moveTo(new h.core.Location(2321, 3101, 0));
  h.tick(f);
  await h.clickObject(f, 49868, [2322, 3101]);
  assert.equal(h.stage(f), 42, JSON.stringify([f.messages, f.player.getLocation(), h.shown(f), f.player.busy()]));
});

test("once healed, the tree offers to take the player travelling", async (t) => {
  const f = beside(t, 38);
  await talk(f);
  assert.equal(h.stage(f), 40);
  const said = await talk(beside(t, 40), 2); // Travel comes first on the healed tree
  assert.ok(said.some((line) => line.includes("Where would you like to go?")), JSON.stringify(said));
});
