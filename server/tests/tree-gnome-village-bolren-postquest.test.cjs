// Run after `yarn build`: node --test tests/tree-gnome-village-bolren-postquest.test.cjs
// Tree Gnome Village: after the quest, King Bolren (4963 at (2542, 3169, 0)) greets the
// player again ("Hello again, Bolren.") on the King Bolren page's after-quest variant, and
// a second talk takes the subsequent variant. Before completion he still opens with the
// quest's own lines (control). Wiki evidence (Transcript:King Bolren); no recording checked.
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
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), BOLREN);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Bolren greets the player again, then takes the subsequent talk", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const first = await talk(f);
  assert.ok(first.some((line) => line.includes("Hello again, Bolren.")), JSON.stringify(first));
  const second = await talk(f);
  assert.ok(second.some((line) => line.includes("Hello there.")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("Hello again, Bolren.")), JSON.stringify(second));
});

test("control: before the quest Bolren does not use the after-quest greeting", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("Hello again, Bolren.")), JSON.stringify(lines));
});
