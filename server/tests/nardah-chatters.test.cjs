// Run after `yarn build`: node --test tests/nardah-chatters.test.cjs
// Meskhenet (4751) and Zahra (4752) play their own Wiki talk outside Spirits of the Elid's asking-around stage (#8019).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPCS = { Meskhenet: [4751, [3427, 2900, 0]], Zahra: [4752, [3446, 2900, 0]] };
before(async () => { h.key = "spirits_of_the_elid"; await h.setup([[3427, 2900], [3446, 2900]]); });
after(() => h.teardown());

for (const [name, [id, tile]] of Object.entries(NPCS)) {
  for (const stage of [0, 60]) {
    test(`${name} talks at stage ${stage}`, async (t) => {
      const f = h.actor(t, { stage, at: [tile[0] - 1, tile[1], 0], done: [] });
      const npc = h.spawn(f, id, tile);
      const said = await h.converse(f, () => h.talk(f, npc, 1));
      assert.ok(said.some((line) => line.startsWith(`${name}:`)), JSON.stringify(said));
    });
  }
}

test("Zahra keeps the quest lines while asking around", async (t) => {
  const f = h.actor(t, { stage: 10, at: [3445, 2900, 0], done: [] });
  const npc = h.spawn(f, 4752, [3446, 2900, 0]);
  const said = await h.converse(f, () => h.talk(f, npc, 1));
  assert.ok(said.length > 0);
});
