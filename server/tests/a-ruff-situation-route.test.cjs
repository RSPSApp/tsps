const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/a-ruff-situation.cjs");
const { h, actor, click, clickLoc, combine, until, follow, go, beat, own } = X;
let I;

before(async () => { ({ I } = await X.setup()); });
after(h.teardown);
const quiet = (f) => !h.shown(f);
const stage = (value) => (f) => h.stage(f) === value;

async function play(f) {
  await click(f, 16486);
  await until(f, stage(10), ["Yes."]);
  await until(f, quiet);
  go(f, X.GERTRUDE);
  await click(f, h.spawn(f, 3500, [3152, 3413, 0]));
  await until(f, (it) => stage(15)(it) && quiet(it), ["Ask about lost dogs."]);
  go(f, [3179, 3426, 0]);
  await click(f, 16504);
  await until(f, (it) => stage(20)(it) && quiet(it));
  await click(f, 16504);
  await until(f, quiet);
  follow(f, 25);
  go(f, [3196, 3414, 0]);
  for (const [id, tile] of [[62489, [3195, 3413]], [62486, [3197, 3413]]]) {
    await clickLoc(f, id, tile);
    await until(f, quiet);
  }
  await clickLoc(f, 62483, [3195, 3416]);
  await until(f, (it) => stage(35)(it) && quiet(it));
  follow(f, 40);
  await until(f, (it) => stage(55)(it) && quiet(it));
  go(f, X.GOBLINS);
  await click(f, 16523);
  await until(f, (it) => stage(60)(it) && quiet(it));
  for (const id of [I.GRAIN, I.BEAR_FUR, I.NEEDLE, I.THREAD]) f.player.getInventory().adds(id, 1);
  await combine(f, I.GRAIN, I.BEAR_FUR);
  await until(f, (it) => stage(65)(it) && quiet(it), ["Yes."]);
  await click(f, 16523);

  await until(f, stage(75));
  await click(f, 16504);
  await until(f, (it) => stage(80)(it) && quiet(it));
  follow(f, 85);
  await until(f, stage(90));
  for (const id of [16527, 16528]) {
    const npc = own(f, id);
    npc.getCombat().addDamage(f.player, npc.getHitpoints());
    beat(f, id);
  }
  await until(f, stage(120));
}

test("one uninterrupted route with credited kills reaches the scroll without a guard retry", async (t) => {
  const f = actor(t);
  await play(f);
  assert.equal(f.player.getInterfaceId(), 153);
  assert.equal(f.player.getAttribute("quest.points"), 1);
  X.tick(f, 2); // Main releases the shelter two ticks after awarding the point.
  X.free(f, "quest complete");
});

test("making another dog after the gift preserves the trade stage", async (t) => {
  const f = actor(t, { stage: 65, at: X.GOBLINS, items: [I.STUFFED_DOG, I.GRAIN, I.BEAR_FUR, I.NEEDLE, I.THREAD] });
  await click(f, 16523);
  await until(f, stage(66));
  await X.CLICKS.Escape(f);
  X.tick(f, 2);
  await combine(f, I.GRAIN, I.BEAR_FUR);
  await X.choose(f, "Yes.");
  assert.equal(X.pack(f, I.STUFFED_DOG), 1);
  assert.equal(h.stage(f), 66);
});
