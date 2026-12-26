require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, begin, step, DOCKS, SHOP, ARHEIN, HARRY, DUCK, MAYOR, BOWL, TINY_NET, BOUGHT } = require("./helpers/current-affairs.cjs");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");

before(async () => {
  await setup();
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  ShopManager.initialize();
});
after(() => h.teardown());

async function finish(t, talk) {
  const f = await begin(t, talk);
  for (let i = 0; i < 40 && await step(f); i++);
  assert.deepEqual(f.picks, []);
  return f;
}

for (const stage of [0, 5, 10, 15, 20, 25, 30, 35, 40, 45]) {
  test(`Arhein sells goods at ${stage}`, async (t) => {
    const f = await finish(t, { at: DOCKS, npc: ARHEIN, stage, items: [DUCK], picks: ["What do you have for sale?"] });
    assert.equal(ShopManager.getOpenShop(f.player)?.name, "Arhein's General Goods");
  });
}

for (const [key, stage, page] of [["merlins_crystal", 3, "Merlin's Crystal"], ["one_small_favour", 88, "One Small Favour"]]) {
  test(`Arhein still answers ${page}`, async (t) => {
    const f = actor(t, { at: DOCKS, stage: 5 }), pages = [];
    h.quest(key).setStage(f.player, stage);
    h.PM.createApi("CurrentAffairsPage").onCustomEvent("npc-dialogue:line", (e) => {
      if (e.player === f.player) pages.push(e.playing?.page);
    });
    await h.talk(f, h.spawn(f, ARHEIN, [2802, 3430, 0]));
    assert.equal(pages[0], page);
  });
}

for (const [stage, items, attributes] of [[20, []], [20, [BOWL, TINY_NET]], [20, [], BOUGHT], [25, [MAYOR]], [30, [MAYOR]], [35, [MAYOR]], [40, [MAYOR]]]) {
  const talk = { at: SHOP, npc: HARRY, stage, items, attributes, coins: 100 };
  const state = stage + (items.includes(BOWL) ? " with kit" : attributes ? " lost kit" : "");
  test(`Harry sells equipment at ${state}`, async (t) => {
    const f = await finish(t, { ...talk, picks: ["Let's see what you've got."] });
    assert.equal(ShopManager.getOpenShop(f.player)?.name, "Harry's Fishing Shop.");
  });
  for (const [id, picks] of [[6675, ["Do you have any fishfood?"]], [TINY_NET, ["Can I get a fish for this bowl?", "I'll take it!"]]]) {
    test(`Harry offers ${id} at ${state}`, async (t) => {
      const f = await finish(t, { ...talk, items: [...items, 6669], picks });
      assert.equal(f.player.getInventory().getAmount(id), 1);
      assert.equal(f.player.getInventory().getAmount(995), id === TINY_NET && !items.includes(id) ? 90 : 100);
    });
  }
}
