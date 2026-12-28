// Run after `yarn build`: node --test tests/burthorpe-talk-refusals.test.cjs
//
// Burthorpe: Talk-to the soldiers eating at the table, the drilling and sparring soldiers
// and both sergeants, and the ground-floor archer and guard by the south gate, is refused
// with a game message (rsprox 3250 ticks 10903-11396; rsprox 3252 tick 3663 for archer
// 4097 and tick 3730 for guard 4100). The same archer upstairs (level 1) keeps Death
// Plateau's talk, and the wandering soldier (4088) talks normally.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");

const realCore = PluginManager.getCoreApi();
const N = realCore.NpcIdentifiers;
const byName = new Map();
require("../plugins/areas/Burthorpe.plugin").register({
  core: realCore,
  onServerStartup: () => {},
  onNpcInteraction: (name, actions) => byName.set(name, actions),
});

const talkTo = (name, npcId, plane = 0) => {
  const messages = [];
  const event = {
    npcId, handled: false,
    npc: { getLocation: () => ({ getZ: () => plane }) },
    player: { sendMessage: (text) => messages.push(text) },
  };
  const result = byName.get(name)?.["Talk-to"](event);
  return { messages, handled: event.handled, result };
};

test("the ids the refusals key on are the cached Burthorpe ones", () => {
  assert.deepEqual(
    [N.SERGEANT, N.SERGEANT_2, N.SOLDIER_2, N.SOLDIER_3, N.SOLDIER_4, N.SOLDIER_5, N.SOLDIER_6, N.SOLDIER_7, N.ARCHER_4, N.GUARD_51],
    [4084, 4085, 4086, 4087, 4088, 4089, 4090, 4091, 4097, 4100]);
});

test("the eating soldiers refuse with the busy-eating line", () => {
  for (const id of [N.SOLDIER_5, N.SOLDIER_6, N.SOLDIER_7]) {
    const { messages, handled } = talkTo("Soldier", id);
    assert.deepEqual(messages, ["The soldier is busy eating."], `npc ${id}`);
    assert.equal(handled, true);
  }
});

test("the drilling and sparring soldiers and both sergeants refuse while training", () => {
  for (const id of [N.SOLDIER_2, N.SOLDIER_3]) {
    const { messages, handled } = talkTo("Soldier", id);
    assert.deepEqual(messages, ["The soldier is busy training."], `npc ${id}`);
    assert.equal(handled, true);
  }
  for (const id of [N.SERGEANT, N.SERGEANT_2]) {
    const { messages, handled } = talkTo("Sergeant", id);
    assert.deepEqual(messages, ["The Sergeant is busy training the soldiers."], `npc ${id}`);
    assert.equal(handled, true);
  }
});

test("the south-gate archer and guard refuse while on duty", () => {
  const archer = talkTo("Archer", N.ARCHER_4);
  assert.deepEqual(archer.messages, ["The archer won't talk whilst on duty."]);
  assert.equal(archer.handled, true);
  const guard = talkTo("Guard", N.GUARD_51);
  assert.deepEqual(guard.messages, ["The guard won't talk whilst on duty."]);
  assert.equal(guard.handled, true);
});

test("the upstairs archer, the wandering soldier and other archers and guards keep their talks", () => {
  for (const [name, id, plane] of [["Archer", N.ARCHER_4, 1], ["Soldier", N.SOLDIER_4], ["Archer", N.ARCHER_3], ["Guard", N.GUARD_50]]) {
    const { messages, handled, result } = talkTo(name, id, plane);
    assert.deepEqual(messages, [], `npc ${id} plane ${plane ?? 0}`);
    assert.equal(handled, false, `npc ${id} plane ${plane ?? 0}`);
    assert.equal(result, false, `npc ${id} plane ${plane ?? 0}`);
  }
});
