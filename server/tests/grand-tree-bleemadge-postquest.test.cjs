// Run after `yarn build`: node --test tests/grand-tree-bleemadge-postquest.test.cjs
// The Grand Tree: after the quest, Captain Bleemadge (10459; Talk-to is his third option)
// offers the glider menu (Transcript:Captain Bleemadge,
// "standard-dialogue-after-completing-the-grand-tree") instead of the pre-quest
// "Welcome to Gnome Air!" talk. Before the quest he still gives the welcome (control).
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "grand_tree";

const BLEEMADGE = 10459, TALK_TO = 3, STAGE_COMPLETE = 160;
before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: [3222, 3218, 0], stage });
  const npc = h.spawn(f, BLEEMADGE, [3223, 3218, 0]);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), BLEEMADGE);
  return h.converse(f, () => h.talk(f, npc, TALK_TO));
}

test("post-quest Bleemadge offers the glider menu", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE);
  assert.ok(lines.some((line) => line.includes("Can you take me on the glider?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Welcome to Gnome Air!")), JSON.stringify(lines));
});

test("control: before the quest Bleemadge still welcomes the player to Gnome Air", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("Welcome to Gnome Air!")), JSON.stringify(lines));
});
