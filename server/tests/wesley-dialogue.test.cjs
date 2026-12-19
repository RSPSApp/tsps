// Run after `yarn build`: node --test tests/wesley-dialogue.test.cjs
// Wesley through the real plugins and dialogue runtime (quest-capture-harness: real Player, packets, ticks):
// the recorded menu and crush box (rsprox.net 1834 t3969-3972), Transcript:Wesley's refusal and the lava scale
// warning ending in the crush, and noted items whose product has no note (ours: unnoted, as room allows).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const WESLEY = 7369;
const AT = [3429, 2910, 0];
let core;
before(async () => {
  await h.setup([[3429, 2910]]);
  core = h.core;
});
after(() => h.teardown());

const obj = (name) => core.CacheDefinitions.getObjId(name);
const note = (name) => core.ItemDefinition.forId(obj(name)).getNoteId();

function actor(t, contents) {
  const f = h.actor(t, { at: AT, done: [] });
  const inventory = f.player.getInventory();
  inventory.resetItems();
  for (const [id, amount] of contents) inventory.add(new core.Item(id, amount), false);
  f.held = (id) => inventory.getAmount(id);
  f.wesley = h.spawn(f, WESLEY, [3428, 2910, 0]);
  return f;
}

async function use(f, itemId) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: f.wesley.getIndex(), itemId, slot, widgetId: 149 << 16 });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
}

test("as recorded: noted scales -> the menu, then the crush box with noted dust", async (t) => {
  const f = actor(t, [[note("blue_dragon_scale"), 250], [995, 20000]]);
  const said = await h.converse(f, () => use(f, note("blue_dragon_scale")), ["Crush 250: 12,500 coins"]);
  assert.deepEqual(said, [
    "MENU[Select an option]: Crush 1: 50 coins|Crush X: 50 coins each|Crush 250: 12,500 coins|Cancel",
    "ItemStatementDialogue: Wesley puts your items in his mortar and crushes them. You pay him 12,500 coins.",
  ]);
  assert.equal(f.held(note("dragon_scale_dust")), 250);
  assert.equal(f.held(995), 7500);
});

test("Transcript:Wesley: lava scales -> his warning, the answer, then the crush box; 3 shards each", async (t) => {
  const f = actor(t, [[obj("lava_scale"), 1], [obj("lava_scale"), 1], [995, 1000]]);
  const said = await h.converse(f, () => use(f, obj("lava_scale")), ["Crush 2: 100 coins", "3 shards per scale is fine."]);
  assert.deepEqual(said.slice(1).map((line) => line.replace(/^[^:]*: /, "")), [
    "I'm not very good at Herblore, so you'll only get 3 shards from lava scales that I crush. You might get more if you do it yourself.",
    "3 shards per scale is fine.|Forget it - I'll do it myself.",
    "3 shards per scale is fine.",
    "Wesley puts your items in his mortar and crushes them. You pay him 100 coins.",
  ]);
  assert.equal(f.held(obj("lava_shard")), 6);
  assert.equal(f.held(995), 900);
});

test("Transcript:Wesley: \"Forget it\" keeps the scales and coins", async (t) => {
  const f = actor(t, [[obj("lava_scale"), 1], [995, 1000]]);
  await h.converse(f, () => use(f, obj("lava_scale")), ["Crush 1: 50 coins", "Forget it - I'll do it myself."]);
  assert.equal(f.held(obj("lava_scale")), 1);
  assert.equal(f.held(995), 1000);
});

test("Transcript:Wesley: something he doesn't crush gets his refusal", async (t) => {
  const f = actor(t, [[obj("bones"), 1], [995, 1000]]);
  const said = await h.converse(f, () => use(f, obj("bones")));
  assert.deepEqual(said, ["Wesley: No, that's not the sort of thing I like crushing."]);
});

test("ours: noted ashes (ground ashes have no note) come back unnoted, as many as there is room for", async (t) => {
  const fill = Array.from({ length: 23 }, () => [obj("bones"), 1]);
  const f = actor(t, [[note("ashes"), 10], [995, 1000], ...fill]);
  await h.converse(f, () => use(f, note("ashes")), ["Crush 10: 500 coins"]);
  assert.equal(f.held(obj("war_strength_fine_ashes")), 3, "three free slots");
  assert.equal(f.held(note("ashes")), 7);
  assert.equal(f.held(995), 850);
});
