// Run after `yarn build`: node --test tests/yama-noted-offer.test.cjs
// 100 noted pineapple pizzas shown to the seated Yama buy the fight outright: accepting
// burns the stack and starts the fight with no contract signed; declining keeps them
// (Wiki Transcript:Yama); real dispatch inside a native Domain session; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("../plugins/bosses/yama/Records.Yama").resetWorld();
h.key = "one_small_favour";

const TILE = [1435, 10070, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

const NOTED = 2302;

/** An actor inside their own Yama's Domain, beside his seated throne form, carrying `count` noted pizzas. */
async function inDomain(t, count) {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const f = h.actor(t, { at: TILE, stage: 0, done: ["a_kingdom_divided"] });
  assert.equal(Domain.enter(f.player), true);
  for (let i = 0; i < Common.data.domain.fade.inTicks + 2; i++) h.tick(f);
  f.player.getDialogueManager().advance();
  h.ticks(f, 3);
  const { throne } = Domain.sessionOf(f.player);
  t.after(() => Domain.sessionOf(f.player)?.end());
  assert.equal(throne.getContentId(f.player), Common.data.npcs.throneYama, "seated Yama");
  const at = throne.getLocation();
  f.player.moveTo(new h.core.Location(at.getX() + 1, at.getY() - 1, at.getZ()));
  h.ticks(f, 2);
  f.player.getInventory().add(new h.core.Item(NOTED, count), false);
  return { f, throne, Domain };
}

async function offer(f, throne, pick) {
  const from = f.said.length;
  const slot = f.player.getInventory().getSlotForItemId(NOTED);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: throne.getIndex(), itemId: NOTED, slot, widgetId: 149 << 16 });
  await h.converse(f, async () => {});
  if (pick) await h.converse(f, async () => { await h.choose(f, pick); });
  return f.said.slice(from).map((entry) => entry.text);
}

test("100 noted pizzas accepted: the stack burns and the fight begins, no contract", async (t) => {
  const { f, throne, Domain } = await inDomain(t, 100);
  const lines = await offer(f, throne, "Yes.");
  assert.ok(lines.some((line) => line.includes("lot of goods")), JSON.stringify(lines));
  assert.ok(f.messages.some((m) => (m.text ?? "").includes("burns up and Yama breathes")), JSON.stringify(f.messages.map((m) => m.text)));
  assert.equal(f.player.getInventory().getAmount(NOTED), 0);
  h.ticks(f, 5);
  assert.ok(Domain.sessionOf(f.player)?.fight, "fight started");
});

test("100 noted pizzas declined: stack kept, no fight", async (t) => {
  const { f, throne, Domain } = await inDomain(t, 100);
  const lines = await offer(f, throne, "No.");
  assert.ok(lines.some((line) => line.includes("wasting my time")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(NOTED), 100);
  h.ticks(f, 3);
  assert.equal(Domain.sessionOf(f.player)?.fight ?? null, null);
});

test("99 noted pizzas buy nothing", async (t) => {
  const { f, throne } = await inDomain(t, 99);
  const lines = await offer(f, throne, null);
  assert.deepEqual(lines, []);
  assert.equal(f.player.getInventory().getAmount(NOTED), 99);
});
