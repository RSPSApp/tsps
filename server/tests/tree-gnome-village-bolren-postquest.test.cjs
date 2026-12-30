// Run after `yarn build`: node --test tests/tree-gnome-village-bolren-postquest.test.cjs
// Tree Gnome Village: until The Path of Glouphrie takes over, King Bolren (4963 at
// (2542, 3169, 0)) keeps the earlier after-quest greeting on every talk ("Hello again,
// Bolren."); the subsequent variant that says the Glouphrie trouble is over belongs to
// after The Path of Glouphrie (covered in path-of-glouphrie-bolren-postquest.test.cjs).
// Control: before the quest he does not use the after-quest greeting.
// Wiki evidence (Transcript:King Bolren); no recording checked.
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "tree_gnome_village";

const BOLREN = 4963, STAGE_COMPLETE = 9;
const TILE = [2542, 3169, 0], PLAYER = [2542, 3170, 0];
before(() => h.setup([[2542, 3170]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, BOLREN, TILE);
  assert.equal(npc.getId(), BOLREN);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Bolren keeps the earlier greeting on later talks", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const first = await talk(f);
  assert.ok(first.some((line) => line.includes("Hello again, Bolren.")), JSON.stringify(first));
  const second = await talk(f);
  assert.ok(second.some((line) => line.includes("Hello again, Bolren.")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("I fear the war against the Khazard Army")), JSON.stringify(second));
});

test("control: before the quest Bolren does not use the after-quest greeting", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("Hello again, Bolren.")), JSON.stringify(lines));
});
