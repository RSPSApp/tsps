// Run after `yarn build`: node --test tests/shilo-furnace-yohnus-talk.test.cjs
// Talk-to Yohnus (ShiloFurnace.plugin.js) with a real Player, the real plugins and packets: his
// transcript's coffer menu is the coffer (normal-world recording rev 242 930036 ticks [5936]-[5939]),
// and the elite Karamja Diary plays his free-use line instead (rev 231 3030 ticks [349]-[351]).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");

const YOHNUS_TILE = [2857, 2963];
const COMPLETE = 15;
const COFFER = "shilo-furnace:coffer";

before(() => h.setup([YOHNUS_TILE]));
after(() => h.teardown());

function yohnus(f) {
  const id = h.core.CacheDefinitions.getNpcId("shilofurnaceowner");
  return h.spawn(f, id, YOHNUS_TILE);
}

function actor(t, { coins = 0, coffer = 0 } = {}) {
  const f = h.actor(t, { at: [2857, 2962], stage: COMPLETE, attributes: { [COFFER]: coffer } });
  if (coins) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, coins), false);
  return f;
}

const coinsOf = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.COINS);

test("Talk-to: the fee line, then the coffer menu with the coffer's amount (930036 [5937]-[5939])", async (t) => {
  const f = actor(t, { coffer: 400 });
  const said = await h.converse(f, () => h.talk(f, yohnus(f)), []);
  assert.deepEqual(said, [
    "PLAYER: Hello.",
    "Yohnus: Sorry, but the smithery is closed. You can use the furnace for a fee, and I can hold a coffer of gold so you don't need to pay each time.",
    "MENU[Furnace coffer: 400 coins]: Deposit coins|Empty coffer|Cancel",
  ]);
});

test("Talk-to Empty coffer withdraws the coffer, then the menu comes back (Wiki Transcript:Yohnus)", async (t) => {
  const f = actor(t, { coffer: 400 });
  await h.converse(f, () => h.talk(f, yohnus(f)), ["Empty coffer"]);
  assert.equal(coinsOf(f), 400);
  assert.equal(f.player.getAttribute(COFFER), 0);
  assert.ok(h.lines(f).includes("You withdraw 400 coins."), JSON.stringify(h.lines(f)));
  assert.equal(h.shown(f)?.title, "Furnace coffer: 0 coins");
});

test("Talk-to Empty coffer on an empty coffer: It's already empty.", async (t) => {
  const f = actor(t);
  await h.converse(f, () => h.talk(f, yohnus(f)), ["Empty coffer"]);
  assert.equal(coinsOf(f), 0);
  assert.ok(h.lines(f).includes("It's already empty."), JSON.stringify(h.lines(f)));
  assert.equal(h.shown(f)?.title, "Furnace coffer: 0 coins");
});

test("Talk-to Deposit coins asks the amount and deposits whole uses", async (t) => {
  const f = actor(t, { coins: 1000 });
  await h.converse(f, () => h.talk(f, yohnus(f)), ["Deposit coins"]);
  const action = f.player.getEnteredAmountAction?.() ?? f.player.enteredAmountAction;
  assert.ok(action, "an amount prompt is open");
  action.execute(250);
  h.tick(f);
  assert.equal(f.player.getAttribute(COFFER), 240);
  assert.equal(coinsOf(f), 760);
  assert.equal(h.shown(f)?.title, "Furnace coffer: 240 coins");
});

test("Talk-to after the elite Karamja Diary: the free-use line and no menu (3030 [349]-[351])", async (t) => {
  t.mock.method(Progress, "isTierComplete", (player, diary, tier) => diary.key === "karamja" && tier === "elite");
  const f = actor(t, { coffer: 400 });
  const said = await h.converse(f, () => h.talk(f, yohnus(f)), []);
  assert.deepEqual(said, [
    "PLAYER: Hello.",
    "Yohnus: Sorry, but the smithery is closed. But since you've completed the elite tier of the Karamja diary, I will allow you to use the furnace.",
  ]);
});
