"use strict";

/**
 * The Path of Glouphrie: Golrie's first talk as soon as King Bolren has started the quest, and the storeroom's shape
 * discs again for a player who lost them before Yewnock's machine has run.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const GOLRIE = 4183, TILE = [2515, 9580, 0];
const DEVICE = "I need your help with a device.";
const FIRST_CHEST = [49617, [2791, 4249], [2791, 4250]];
const [RED_CIRCLE, RED_TRIANGLE, RED_SQUARE] = [9597, 9598, 9599];
const SHAPES = [RED_CIRCLE, RED_TRIANGLE, RED_SQUARE];
const PEBBLE = { "waterfall-quest:got-pebble": 1 }; // as a player who has done Waterfall Quest
const BITS = "quest.the_path_of_glouphrie.bits";
const FIRST_SHAPES = 1 << 13, MACHINE = 1 << 22;

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2515, 9580], [2789, 4250]], { definitions: true }));
after(() => h.teardown());

for (const stage of [2, 4]) {
  test(`at stage ${stage} Golrie's first talk sends the player to the storeroom`, async (t) => {
    const f = h.actor(t, { stage, at: TILE, done: ["waterfall_quest"], attributes: PEBBLE });
    const golrie = h.spawn(f, GOLRIE, [TILE[0] + 1, TILE[1], 0]);
    const said = await h.converse(f, () => h.talk(f, golrie), [DEVICE]);
    assert.ok(said.some((line) => line.includes("Hello, Golrie. How did you get out?")), said.join("\n"));
    assert.ok(said.includes("Golrie: These hob-gobs aren't very smart are they? Didn't take much to lure them inside."), said.join("\n"));
    assert.ok(said.includes("Golrie: A device?"), said.join("\n"));
    assert.ok(said.some((line) => line.includes("small tunnel into the storeroom")), said.join("\n"));
    assert.equal(h.stage(f), 6);
  });
}

test("Escape after Golrie's greeting reply: the return talk uses the usual greeting and still offers the device", async (t) => {
  const f = h.actor(t, { stage: 4, at: TILE, done: ["waterfall_quest"], attributes: PEBBLE });
  const golrie = h.spawn(f, GOLRIE, [TILE[0] + 1, TILE[1], 0]);
  await h.talk(f, golrie);
  for (let idle = 0, i = 0; i < 300 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.text?.includes("These hob-gobs aren't very smart")) {
      await f.connection.dispatch([{ type: "interface_close" }]);
      break;
    }
    if (line.who === "menu") break;
    await h.continueLine(f);
  }
  assert.equal(f.player.getPacketSender().getVarbit(8463), 1, "roving_golrie_chat set when he replied (t2884)");
  const said = await h.converse(f, () => h.talk(f, golrie), [DEVICE]);
  assert.ok(said.some((line) => line.includes("Hello, Golrie. How's it going?")), said.join("\n"));
  assert.ok(!said.some((line) => line.includes("hob-gobs")), "no repeated greeting on the return talk");
  assert.ok(said.includes("Golrie: A device?"), said.join("\n"));
  assert.equal(h.stage(f), 6);
});

test("Escape on the player's greeting line: no flag or varbit, and the greeting plays again next talk", async (t) => {
  const f = h.actor(t, { stage: 4, at: TILE, done: ["waterfall_quest"], attributes: PEBBLE });
  const golrie = h.spawn(f, GOLRIE, [TILE[0] + 1, TILE[1], 0]);
  await h.talk(f, golrie);
  for (let idle = 0, i = 0; i < 300 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.text?.includes("Hello, Golrie. How did you get out?")) {
      await f.connection.dispatch([{ type: "interface_close" }]);
      break;
    }
    if (line.who === "menu") break;
    await h.continueLine(f);
  }
  assert.notEqual(f.player.getPacketSender().getVarbit(8463), 1, "the reply never showed, so 8463 stays clear");
  const said = await h.converse(f, () => h.talk(f, golrie), [DEVICE]);
  assert.ok(said.some((line) => line.includes("These hob-gobs aren't very smart are they? Didn't take much to lure them inside.")), said.join("\n"));
  assert.equal(f.player.getPacketSender().getVarbit(8463), 1, "the reply on the return talk sets it");
});

test("a login after Golrie's reply resends 8463 from the saved flag", async (t) => {
  const f = h.actor(t, { stage: 6, at: TILE, done: ["waterfall_quest"], attributes: PEBBLE });
  f.player.setAttribute("quest.the_path_of_glouphrie.golrie-greeted", true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getPacketSender().getVarbit(8463), 1, "syncVarbits sends roving_golrie_chat from the flag");
});

test("asked again at stage 6, Golrie points back to the storeroom", async (t) => {
  const f = h.actor(t, { stage: 6, at: TILE, done: ["waterfall_quest"], attributes: PEBBLE });
  const golrie = h.spawn(f, GOLRIE, [TILE[0] + 1, TILE[1], 0]);
  const said = await h.converse(f, () => h.talk(f, golrie), [DEVICE]);
  assert.ok(said.some((line) => line.includes("Did you check the storeroom?")), said.join("\n"));
  assert.equal(h.stage(f), 6);
});

const opened = (t, { items = [], bits = FIRST_SHAPES, stage = 16 } = {}) => {
  const [, , [x, y]] = FIRST_CHEST;
  return h.actor(t, { stage, at: [x, y, 0], items, attributes: { [BITS]: bits } });
};
const open = (f) => h.clickObject(f, FIRST_CHEST[0], FIRST_CHEST[1]);
const amounts = (f) => SHAPES.map((id) => f.player.getInventory().getAmount(id));

test("a shapes chest gives its discs again to a player who lost them", async (t) => {
  const f = opened(t);
  await open(f);
  assert.deepEqual(amounts(f), [1, 1, 1]);
});

test("only the lost discs come back", async (t) => {
  const f = opened(t, { items: [RED_CIRCLE, RED_SQUARE] });
  await open(f);
  assert.deepEqual(amounts(f), [1, 1, 1]);
  assert.equal(h.shown(f)?.who, "ItemStatementDialogue");
});

test("nothing more for a player who has all three, carried or banked", async (t) => {
  const f = opened(t, { items: [RED_CIRCLE, RED_TRIANGLE] });
  f.player.getBank(0).add(new h.core.Item(RED_SQUARE, 1), false);
  await open(f);
  assert.deepEqual(amounts(f), [1, 1, 0]);
  assert.ok(f.messages.some(({ text }) => text === "The chest is empty."));
});

test("no discs again once the machine has run", async (t) => {
  const f = opened(t, { bits: FIRST_SHAPES | MACHINE, stage: 18 });
  await open(f);
  assert.deepEqual(amounts(f), [0, 0, 0]);
  assert.ok(f.messages.some(({ text }) => text === "The chest is empty."));
});
