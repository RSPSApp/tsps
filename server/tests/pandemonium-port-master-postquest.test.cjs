// Run after `yarn build`: node --test tests/pandemonium-port-master-postquest.test.cjs
// Pandemonium: after the quest, the Pandemonium port master (15461 at (3060, 2985, 0))
// opens with the port-tasks menu (Port master page,
// "talking-to-the-port-master-after-completing-pandemonium") instead of no variant.
// Control: at stage 0 he does not offer the port-task rewards option. Wiki evidence; no
// recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "pandemonium";

const PORT_MASTER = 15461, STAGE_COMPLETE = 50;
const TILE = [3060, 2985, 0], PLAYER = [3060, 2986, 0];
before(() => h.setup([[3060, 2986]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, PORT_MASTER, TILE);
  assert.equal(npc.getId(), PORT_MASTER);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest the port master offers port task rewards", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("I'd like to claim my port task rewards.")), JSON.stringify(lines));
});

test("control: before the quest he does not offer port task rewards", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("I'd like to claim my port task rewards.")), JSON.stringify(lines));
});
