// Run after `yarn build`: node --test tests/collector-claim-rewards.test.cjs
// The Collector's Claim-log-rewards option (cache slot 4): he counts the player's uniques,
// answers by range, and hands over each unlocked staff of collection not already owned
// (Wiki Transcript:The Collector; staff thresholds from the Wiki's Staff of collection pages).
// Real dispatch via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
const COLLECTOR = 8491;
const Data = require("../plugins/achievements/collectionlog/Data.CollectionLog");
let loggedIds = [];
let GILDED_AT = 0;
before(async () => {
  await h.setup([TILE], { definitions: true });
  const loaded = Data.load();
  loggedIds = [...new Set(loaded.tabs.flatMap((tab) => [...tab.items]))];
  GILDED_AT = Math.floor(loaded.itemTotal * 0.9 / 25) * 25;
});
after(() => h.teardown());

async function claim(t, uniques, owned = []) {
  const items = {};
  for (const id of loggedIds.slice(0, uniques)) items[id] = 1;
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0, attributes: { "clog.items": items } });
  for (const id of owned) f.player.getInventory().add(new h.core.Item(id, 1), false);
  const npc = h.spawn(f, COLLECTOR, TILE);
  const lines = await h.converse(f, () => h.talk(f, npc, 4));
  return { f, lines };
}

test("under 100 uniques: counted, good-start line, no staff", async (t) => {
  const { f, lines } = await claim(t, 50);
  assert.ok(lines.some((line) => line.includes("collected 50 items")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("[number]")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("You've made a good start")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(30597), 0);
});

test("100 uniques: the bronze staff is handed over once", async (t) => {
  const { f, lines } = await claim(t, 150);
  assert.ok(lines.some((line) => line.includes("collected 150 items")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("just starting out")), JSON.stringify(lines));
  assert.ok(f.messages.some((m) => (m.text ?? "").includes("hands you the Bronze staff of collection")), JSON.stringify(f.messages.map((m) => m.text)));
  assert.equal(f.player.getInventory().getAmount(30597), 1);
  assert.equal(f.player.getInventory().getAmount(30599), 0, "iron unlocks at 300");
});

test("a staff already owned is not handed over again", async (t) => {
  const { f, lines } = await claim(t, 150, [30597]);
  assert.ok(lines.some((line) => line.includes("already have all the rewards")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(30597), 1);
});

test("1200 uniques: every staff up to dragon, no gilded yet", async (t) => {
  const { f, lines } = await claim(t, 1250);
  assert.ok(lines.some((line) => line.includes("impressive collection")), JSON.stringify(lines));
  for (const id of [30597, 30599, 30601, 30603, 30605, 30607, 30609, 30611]) {
    assert.equal(f.player.getInventory().getAmount(id), 1, `staff ${id}`);
  }
  assert.equal(f.player.getInventory().getAmount(30613), 0, "gilded needs 90%");
});

test("at 90%: the gilded staff too, and the elite line", async (t) => {
  const { f, lines } = await claim(t, GILDED_AT);
  assert.ok(lines.some((line) => line.includes("elite collector")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(30613), 1);
});

test("control: Talk-to is unchanged for an owner", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, COLLECTOR, TILE);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COLLECTION_LOG, 1), false);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("It's beautiful, isn't it?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("items in your collection")), JSON.stringify(lines));
});
