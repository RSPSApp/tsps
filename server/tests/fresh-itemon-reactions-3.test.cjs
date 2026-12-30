// Run after `yarn build`: node --test tests/fresh-itemon-reactions-3.test.cjs
// More item-on reactions that never played (fresh census R-Z): Timallus and fish,
// the Spirit Angler and Taiman with damp eggs, Tarik and the Pharaoh's sceptre,
// Raetul and the acne potion, Yama and his pizzas. Controls: an unrelated item
// draws nothing. Wiki/dump evidence (the NPCs' own transcript pages); real
// dispatch, cache and map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

async function useItem(t, npcId, itemId, amount = 1, picks = []) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, npcId, TILE);
  f.player.getInventory().add(new h.core.Item(itemId, amount), false);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 });
  }, picks);
  return { f, lines };
}

test("a raw salmon baffles Timallus and stays in the pack", async (t) => {
  const { f, lines } = await useItem(t, 10616, 331);
  assert.ok(lines.some((line) => line.includes("supposed t' do wit' a raw salmon")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(331), 1);
});

test("a cooked salmon is given to Timallus and eaten", async (t) => {
  const { f, lines } = await useItem(t, 10616, 329);
  assert.ok(lines.some((line) => line.includes("Thanks a lot, landlubber")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(329), 0);
});

test("control: an unrelated item draws nothing from Timallus", async (t) => {
  const { lines } = await useItem(t, 10616, 4151);
  assert.ok(!lines.some((line) => line.includes("salmon")), JSON.stringify(lines));
});

test("a damp egg offered to a Spirit Angler is politely refused and kept", async (t) => {
  const { f, lines } = await useItem(t, 10606, 25571);
  assert.ok(lines.some((line) => line.includes("Would you care for an egg")), JSON.stringify(lines));
  assert.ok(lines.some((line) => /don't want your damp egg|A damp egg\? No thanks|I'd rather not/.test(line)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(25571), 1);
});

test("control: an unrelated item draws nothing from a Spirit Angler", async (t) => {
  const { lines } = await useItem(t, 10606, 4151);
  assert.ok(!lines.some((line) => line.includes("egg")), JSON.stringify(lines));
});

test("showing Tarik the Pharaoh's sceptre starts the argument, sceptre kept", async (t) => {
  const { f, lines } = await useItem(t, 1781, 9050);
  assert.ok(lines.some((line) => line.includes("What's my share?")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(9050), 1);
});

test("an acne potion offered to Raetul draws his refusal, potion kept", async (t) => {
  const { f, lines } = await useItem(t, 11598, 195);
  assert.ok(lines.some((line) => line.includes("insufferable idiot")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(195), 1);
});

test("Yama eats half a plain pizza when handed it", async (t) => {
  const { f, lines } = await useItem(t, 14176, 2289, 1, ["Yes."]);
  assert.ok(lines.some((line) => line.includes("Hand me it")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(2289), 0);
  assert.equal(f.player.getInventory().getAmount(2291), 1);
});

test("Yama eats half a meat pizza when handed it", async (t) => {
  const { f, lines } = await useItem(t, 14176, 2293, 1, ["Yes."]);
  assert.ok(lines.some((line) => line.includes("Hand me it")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(2295), 1);
});

test("Yama incinerates a burnt pizza", async (t) => {
  const { f, lines } = await useItem(t, 14176, 2305);
  assert.ok(lines.some((line) => line.includes("lackluster")), JSON.stringify(lines));
  assert.ok(f.messages.some((m) => (m.text ?? "").includes("incinerates it")), JSON.stringify(f.messages.map((m) => m.text)));
  assert.equal(f.player.getInventory().getAmount(2305), 0);
});

test("Yama scorns half pizzas and keeps hands off", async (t) => {
  const { f, lines } = await useItem(t, 14176, 2291);
  assert.ok(lines.some((line) => line.includes("I will not eat your leftovers")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(2291), 1);
});

test("control: an unrelated item draws nothing from Yama", async (t) => {
  const { lines } = await useItem(t, 14176, 4151);
  assert.ok(!lines.some((line) => line.includes("pizza")), JSON.stringify(lines));
});

test("a damp egg offered to Taiman is politely refused and kept", async (t) => {
  const { f, lines } = await useItem(t, 10614, 25571);
  assert.ok(lines.some((line) => line.includes("Would you care for an egg")), JSON.stringify(lines));
  assert.ok(lines.some((line) => /don't want your damp egg|A damp egg\? No thanks|I'd rather not/.test(line)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(25571), 1);
});
