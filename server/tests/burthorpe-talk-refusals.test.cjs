// Run after `yarn build`: node --test tests/burthorpe-talk-refusals.test.cjs
//
// Burthorpe: Talk-to the soldiers eating at the table, and the archer and guard on duty by
// the south gate, is refused with a game message (rsprox 3250 ticks 11392-11396 for the
// eating soldiers 4089-4091; rsprox 3252 tick 3663 for archer 4097 and tick 3730 for
// guard 4100). Other soldiers, archers and guards keep their own talks.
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

const talkTo = (name, npcId) => {
  const messages = [];
  const event = { npcId, handled: false, player: { sendMessage: (text) => messages.push(text) } };
  const result = byName.get(name)?.["Talk-to"](event);
  return { messages, handled: event.handled, result };
};

test("the eating soldiers refuse with the busy-eating line", () => {
  for (const id of [N.SOLDIER_5, N.SOLDIER_6, N.SOLDIER_7]) {
    const { messages, handled } = talkTo("Soldier", id);
    assert.deepEqual(messages, ["The soldier is busy eating."], `npc ${id}`);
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

test("other soldiers, archers and guards are left to their own talks", () => {
  for (const [name, id] of [["Soldier", N.SOLDIER_2], ["Soldier", N.SOLDIER_3], ["Archer", N.ARCHER_3], ["Guard", N.GUARD_50]]) {
    const { messages, handled } = talkTo(name, id);
    assert.deepEqual(messages, [], `npc ${id}`);
    assert.equal(handled, false, `npc ${id}`);
  }
});
