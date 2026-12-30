// Run after `yarn build`: node --test tests/regicide-quartermaster-postquest.test.cjs
// Regicide: after the quest, the Quartermaster (3438 at his camp tile (2194, 3140, 0))
// talks about the new stock of dragon halberds (Transcript:Quartermaster,
// "standard-dialogue-after-finishing-regicide") instead of the before-finishing variant
// ("We should be getting a new stock soon"). Before completion he still says that
// (control). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "regicide";

const QUARTERMASTER = 3438, STAGE_COMPLETE = 15;
const CAMP_TILE = [2194, 3140, 0], PLAYER_TILE = [2194, 3141, 0];
before(async () => {
  await h.setup([[2194, 3141]], { definitions: true });
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  require("../dist/game/model/container/shop/ShopManager").ShopManager.initialize();
});
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, QUARTERMASTER, CAMP_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), QUARTERMASTER);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Quartermaster talks about the new halberd stock", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE);
  assert.ok(lines.some((line) => line.includes("We have a new stock of dragon halberds.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("We should be getting a new stock soon.")), JSON.stringify(lines));
});

test("the menu's trade choice opens Quartermaster's Stores, stocked with dragon halberds", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: STAGE_COMPLETE });
  const npc = h.spawn(f, QUARTERMASTER, CAMP_TILE);
  await h.converse(f, () => h.talk(f, npc), ["Yes please. What are you selling?"]);
  h.ticks(f, 2);
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const shop = ShopManager.getOpenShop(f.player);
  assert.equal(shop?.name, "Quartermaster's Stores");
  assert.ok(shop.stock.some((entry) => entry.itemId === 3204 && entry.amount > 0), JSON.stringify(shop.stock)); // dragon halberd
});

test("control: before completion the Quartermaster still awaits the new stock", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("We should be getting a new stock soon.")), JSON.stringify(lines));
});
