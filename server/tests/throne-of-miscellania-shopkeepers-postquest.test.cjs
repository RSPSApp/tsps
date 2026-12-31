// Run after `yarn build`: node --test tests/throne-of-miscellania-shopkeepers-postquest.test.cjs
// Throne of Miscellania: after the quest, Miscellania's Fishmonger (3688 at
// (2518, 3866, 0)) and Greengrocer (3689 at (2516, 3864, 0)) greet the player as
// Royal Highness. Etceteria's sellers (775 at (2605, 3876, 0), 776 at
// (2602, 3876, 0)) are not this kingdom's: they keep their own lines and shops. Wiki:
// Transcript:Fishmonger / Transcript:Greengrocer. Real dispatch, cache and map.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "throne_of_miscellania";

const STAGE_COMPLETE = 100;
before(async () => {
  await h.setup([[2518, 3866], [2516, 3864], [2605, 3876], [2602, 3876]], { definitions: true });
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
});
after(() => h.teardown());

const SELLERS = [
  { name: "Fishmonger", miscellania: [3688, [2518, 3866, 0]], etceteria: [775, [2605, 3876, 0]],
    before: "Greetings. Get your fresh fish here!", royal: "Greetings, Your Royal Highness. Get your fresh fish here!",
    local: "My fish is fresher than any in Miscellania!", miscellaniaShop: "Island Fishmonger", etceteriaShop: "Etceteria Fish" },
  { name: "Greengrocer", miscellania: [3689, [2516, 3864, 0]], etceteria: [776, [2602, 3876, 0]],
    before: "I sell only the finest and freshest vegetables!", royal: "Welcome, Your Royal Highness.",
    local: "You've come to the right place for yer greens!", miscellaniaShop: "Greengrocer of Miscellania", etceteriaShop: "Island Greengrocer" },
];

/** Talk-to to the end of the talk: the lines shown, and the name of each shop it opened. */
async function talk(t, [id, tile], stage) {
  const f = h.actor(t, { at: [tile[0], tile[1] - 1, tile[2]], stage });
  const npc = h.spawn(f, id, tile);
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const { ShopDefinition } = require("../dist/game/definition/ShopDefinition");
  const shops = [];
  const open = t.mock.method(ShopManager, "open", (player, shopId) => {
    shops.push(ShopDefinition.forId(shopId)?.getName());
    return true;
  });
  const lines = await h.converse(f, () => h.talk(f, npc));
  for (let i = 0; i < 3; i++) h.tick(f);
  open.mock.restore();
  return { text: lines.join("\n"), shops };
}

for (const seller of SELLERS) {
  test(`Miscellania's ${seller.name} greets the player as Royal Highness after the quest only`, async (t) => {
    const afterQuest = await talk(t, seller.miscellania, STAGE_COMPLETE);
    assert.ok(afterQuest.text.includes(seller.royal), afterQuest.text);
    assert.deepEqual(afterQuest.shops, [seller.miscellaniaShop]);
    const beforeQuest = await talk(t, seller.miscellania, 0);
    assert.ok(beforeQuest.text.includes(seller.before), beforeQuest.text);
    assert.deepEqual(beforeQuest.shops, [seller.miscellaniaShop]);
  });

  for (const stage of [0, STAGE_COMPLETE]) {
    test(`Etceteria's ${seller.name} keeps its own lines and shop (quest stage ${stage})`, async (t) => {
      const result = await talk(t, seller.etceteria, stage);
      assert.ok(result.text.includes(seller.local), result.text);
      assert.deepEqual(result.shops, [seller.etceteriaShop]);
    });
  }
}
