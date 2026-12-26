// Run after `yarn build`: node --test tests/lunar-baba-yaga-shop.test.cjs
// Lunar Diplomacy: Baba Yaga's "Have you got anything to trade?" (the transcript's open_shop
// steps: branch i9z-wR in the obtaining-potion variants, hssCT1 in the after-arriving one)
// opens her magic shop — the During version (1033) while the quest runs, the After version
// (1032) once it is complete — and so does her Trade option (cache npc 3837 op3). Wiki "Baba
// Yaga's Magic Shop.": "Prior to completion of the Lunar Diplomacy quest, the shop does not sell
// astral runes or lunar signets". Real plugins, real dialogue through the capture harness.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BABA_YAGA = 3837;
const SEAL_OF_PASSAGE = 9083; // nobody on the isle talks to a player without it
const AT = [2451, 4646, 0]; // inside her house
const STAGE_VIAL_GIVEN = 140; // mid-quest, before the potion is handed in
const STAGE_COMPLETE = 190;
const SHOP_DURING = 1033;
const SHOP_AFTER = 1032;
const ASTRAL_RUNE = 9075;
const LUNAR_SIGNET = 20613; // stocked only after the quest
const TRADE_OPTION = "Have you got anything to trade?";

before(async () => {
  h.key = "lunar_diplomacy";
  await h.setup([[AT[0], AT[1]]], { definitions: true });
  // The capture harness loads no shops; the server's shops.json, as barbarian-rod-shop.test.cjs loads it.
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  h.core.ShopManager.initialize();
});
after(() => h.teardown());

function meet(t, stage) {
  const f = h.actor(t, { stage, at: AT, items: [SEAL_OF_PASSAGE] });
  const npc = h.spawn(f, BABA_YAGA, [AT[0], AT[1] - 1, AT[2]]);
  f.calls.length = 0;
  return { f, npc };
}

/** The shop currently open for the player, by id (null: none). */
const openShopId = (f) => h.core.ShopManager.currentShop?.(f.player)?.definition?.getId() ?? null;

async function ticksUntilShop(f) {
  for (let i = 0; i < 5 && openShopId(f) === null; i++) h.tick(f);
}

async function tradeByTalking(t, stage, expectedShop) {
  const { f, npc } = meet(t, stage);
  // talk() hands back at the first player line; converse carries the talk on to its menu and picks.
  await h.converse(f, () => h.talk(f, npc), [TRADE_OPTION]);
  await ticksUntilShop(f);
  assert.equal(f.player.getInterfaceId(), h.core.ShopManager.MAIN_INTERFACE_ID, "the shop interface is up");
  assert.equal(openShopId(f), expectedShop, "her shop, in the version for this player's quest state");
  return { f, npc };
}

test("mid-quest, 'anything to trade' opens the During shop: no astral runes or signet yet", async (t) => {
  await tradeByTalking(t, STAGE_VIAL_GIVEN, SHOP_DURING);
  const during = h.core.ShopDefinition.forId(SHOP_DURING);
  assert.ok(!during.getOriginalStock().some((entry) => entry.id === ASTRAL_RUNE), "no astral runes during the quest");
  assert.ok(!during.getOriginalStock().some((entry) => entry.id === LUNAR_SIGNET), "no Lunar signet during the quest");
});

test("once complete, 'anything to trade' opens the After shop, astral runes and signet stocked", async (t) => {
  await tradeByTalking(t, STAGE_COMPLETE, SHOP_AFTER);
  const afterShop = h.core.ShopDefinition.forId(SHOP_AFTER);
  assert.ok(afterShop.getOriginalStock().some((entry) => entry.id === ASTRAL_RUNE), "astral runes stocked after the quest");
  assert.ok(afterShop.getOriginalStock().some((entry) => entry.id === LUNAR_SIGNET), "Lunar signet stocked after the quest");
});

test("her Trade option opens the same shop as the dialogue choice", async (t) => {
  const { f, npc } = meet(t, STAGE_COMPLETE);
  const actions = npc.getCurrentDefinition(f.player).getActions();
  const tradeClick = actions.indexOf("Trade") + 1;
  assert.ok(tradeClick >= 1, `the cache gives her a Trade option: ${JSON.stringify(actions)}`);
  await h.talk(f, npc, tradeClick); // the Trade action's own slot, as the client would send it
  await ticksUntilShop(f);
  assert.equal(f.player.getInterfaceId(), h.core.ShopManager.MAIN_INTERFACE_ID, "the shop interface is up");
  assert.equal(openShopId(f), SHOP_AFTER, "Trade opened the After shop");
});
