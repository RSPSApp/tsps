"use strict";

/** The Path of Glouphrie: Golrie's singing bowl, as rsprox.com 2325d95e has it (ticks 3903 to 3919). */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const BOWL = 49910, BOWL_TILE = [2793, 4256], SEED = 28575, CHIME = 28577;
const QUESTION = "Use the bowl to create a crystal chime?";

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2793, 4255]], { definitions: true }));
after(() => h.teardown());

const beside = (t, items = [SEED]) => h.actor(t, { stage: 12, at: [2793, 4255, 0], items, attributes: { "the-path-of-glouphrie:migration": 2 } });
const pack = (f) => [SEED, CHIME].map((id) => f.player.getInventory().getAmount(id));
async function look(f) {
  h.ticks(f, 2);
  await h.clickObject(f, BOWL, BOWL_TILE);
  assert.ok(h.shown(f)?.text.startsWith("It's a beautiful and elegant-looking crystal bowl"), JSON.stringify(h.shown(f)));
  assert.equal(f.player.getPacketSender().getVarbit(15289), 1);
}

test("the look, the question, the song and what comes of it", async (t) => {
  const f = beside(t);
  await look(f);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f)?.title, h.shown(f)?.text], [QUESTION, "Yes.|No."]);
  const sounds = [], sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sound(id, ...rest); };
  await h.choose(f, "Yes.");
  const sung = f.tick;
  assert.deepEqual([pack(f), sender.getVarbit(15290), sounds], [[0, 1], 1, [8]]);
  assert.ok(f.animations.some(({ id }) => id === 8459));
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  assert.equal(f.tick - sung, 5, "3914 to 3919");
  assert.equal(h.shown(f).text, "With the help of the crystal bowl, you sing a beautiful song and shape the crystals.");
});

test("No keeps the seed, and Sing-crystal then makes the chime immediately", async (t) => {
  const f = beside(t);
  await look(f);
  await h.continueLine(f);
  await h.choose(f, "No.");
  assert.deepEqual([pack(f), h.shown(f)], [[1, 0], null]);
  await h.clickObject(f, BOWL, BOWL_TILE);
  assert.deepEqual(pack(f), [0, 1]);
});

test("without the seed there is nothing to ask", async (t) => {
  const f = beside(t, []);
  await look(f);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(h.shown(f), null);
});

for (const [name, change, after] of [
  ["a seed gone while the question is up", (f) => f.player.getInventory().deleteNumber(SEED, 1), [0, 0]],
  ["a teleport while the question is up", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)), [1, 0]],
  ["a death while the question is up", (f) => f.player.setHitpoints(0), [1, 0]],
]) test(`${name} makes no chime`, async (t) => {
  const f = beside(t);
  await look(f);
  await h.continueLine(f);
  change(f);
  if (h.shown(f)?.who === "menu") await h.choose(f, "Yes.");
  h.ticks(f, 8);
  f.player.setHitpoints(10);
  assert.deepEqual(pack(f), after);
});

test("a teleport during the song keeps the chime and brings no box after the player", async (t) => {
  const f = beside(t);
  await look(f);
  await h.continueLine(f);
  await h.choose(f, "Yes.");
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 8);
  assert.deepEqual([pack(f), h.shown(f)], [[0, 1], null]);
});

test("a missing seed at confirmation does not spend a second one", async (t) => {
  const f = beside(t, [SEED, SEED]);
  await look(f);
  await h.continueLine(f);
  const inventory = f.player.getInventory();
  inventory.deleteAtSlot(0, 1);
  await h.choose(f, "Yes.");
  assert.deepEqual(pack(f), [1, 0]);
  assert.equal(inventory.getItems()[1].getId(), SEED);
});

test("using the second seed on the bowl keeps the first", async (t) => {
  const f = beside(t, [SEED, SEED]);
  h.ticks(f, 2);
  await h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, itemId: SEED, slot: 1, objectId: BOWL, x: BOWL_TILE[0], y: BOWL_TILE[1] });
  h.ticks(f, 8);
  assert.deepEqual(pack(f), [1, 1]);
  assert.equal(f.player.getInventory().getItems()[0].getId(), SEED);
});

for (const swap of [false, true]) test(`a seed ${swap ? "swapped with its twin" : "replaced in place"} needs a fresh offer`, async (t) => {
  const f = beside(t, swap ? [SEED, SEED] : [SEED]), inventory = f.player.getInventory();
  const sounds = [], sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sound(id, ...rest); };
  await look(f);
  await h.continueLine(f);
  if (swap) inventory.swap(0, 1);
  else inventory.setItem(0, new h.core.Item(SEED, 1));
  const replacement = inventory.getItems()[0];
  await h.choose(f, "Yes.");
  assert.equal(inventory.getItems()[0], replacement);
  assert.deepEqual([pack(f), sender.getVarbit(15290), sounds], [[swap ? 2 : 1, 0], 0, []]);

  // Inspect is only available before the bowl changes to Sing-crystal.
  sender.sendVarbit(15289, 0);
  await look(f);
  await h.continueLine(f);
  await h.choose(f, "Yes.");
  assert.deepEqual([pack(f), sender.getVarbit(15290), sounds], [[swap ? 1 : 0, 1], 1, [8]]);
});
