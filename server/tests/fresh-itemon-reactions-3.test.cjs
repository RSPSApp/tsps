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
  assert.ok(f.messages.some((m) => (m.text ?? "").includes("You give the salmon to Timallus")), JSON.stringify(f.messages.map((m) => m.text)));
  assert.ok(lines.some((line) => line.includes("Thanks a lot, landlubber")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(329), 0);
});

test("Timallus is only offered the salmon in the slot used, and takes no other", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, 10616, TILE);
  f.player.getInventory().add(new h.core.Item(329, 1), false);
  f.player.getInventory().add(new h.core.Item(4151, 1), false);
  const whipSlot = f.player.getInventory().getSlotForItemId(4151);
  const forged = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: 329, slot: whipSlot, widgetId: 149 << 16 });
  });
  assert.ok(!forged.some((line) => line.includes("salmon")), JSON.stringify(forged));
  assert.equal(f.player.getInventory().getAmount(329), 1);

  f.player.getDialogueManager().reset();
  f.player.getInventory().add(new h.core.Item(329, 1), false);
  const offeredSlot = f.player.getInventory().getSlotForItemId(329);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: 329, slot: offeredSlot, widgetId: 149 << 16 });
  f.player.getInventory().deleteAtSlot(offeredSlot, 1);
  const interrupted = await h.converse(f, async () => {});
  assert.ok(!interrupted.some((line) => line.includes("You give the salmon")), JSON.stringify(interrupted));
  assert.ok(!f.messages.some((m) => (m.text ?? "").includes("You give the salmon")), JSON.stringify(f.messages.map((m) => m.text)));
  assert.ok(!interrupted.some((line) => line.includes("Thanks a lot, landlubber")), JSON.stringify(interrupted));
  assert.equal(f.player.getInventory().getAmount(329), 1, "the second salmon is untouched");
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

for (const [form, itemId] of [["uncharged", 26945], ["charged", 26948], ["newly found", 26950]]) {
  test(`showing Tarik the ${form} sceptre starts the argument, sceptre kept`, async (t) => {
    const { f, lines } = await useItem(t, 1781, itemId);
    assert.ok(lines.some((line) => line.includes("What's my share?")), JSON.stringify(lines));
    assert.equal(f.player.getInventory().getAmount(itemId), 1);
  });
}

test("an acne potion offered to Raetul draws his refusal, potion kept", async (t) => {
  const { f, lines } = await useItem(t, 11598, 195);
  assert.ok(lines.some((line) => line.includes("insufferable idiot")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(195), 1);
});

/** An actor inside their own Yama's Domain, beside his seated throne form. */
async function inDomain(t, items) {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const f = h.actor(t, { at: [1435, 10070, 0], stage: 0, done: ["a_kingdom_divided"] });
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
  for (const id of items) f.player.getInventory().add(new h.core.Item(id, 1), false);
  return { f, throne };
}

/** Shows Yama the item in `slot`; `picks` answer the menus, `beforePick` runs as the first menu opens. */
async function show(f, throne, itemId, picks = [], beforePick = null) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  const from = f.said.length;
  await h.dispatch(f, { type: "item_on_npc", targetIndex: throne.getIndex(), itemId, slot, widgetId: 149 << 16 });
  let lines = await h.converse(f, async () => {});
  if (beforePick) beforePick();
  for (const pick of picks) lines = lines.concat(await h.converse(f, async () => { await h.choose(f, pick); }));
  return f.said.slice(from).map((entry) => entry.text);
}

const slots = (f) => f.player.getInventory().getItems().map((item) => item?.getId() ?? -1).filter((id) => id >= 0);

test("seated Yama in the Domain eats half of the offered pizza and nothing else", async (t) => {
  const { f, throne } = await inDomain(t, [2289, 2293]);
  const lines = await show(f, throne, 2293, ["Yes."]);
  assert.ok(lines.some((line) => line.includes("Hand me it")), JSON.stringify(lines));
  assert.deepEqual(slots(f), [2289, 2295]);
});

test("Yama takes no other pizza when the offered one is gone", async (t) => {
  const { f, throne } = await inDomain(t, [2293, 2289]);
  await show(f, throne, 2293, ["Yes."], () => f.player.getInventory().deleteNumber(2293, 1));
  assert.deepEqual(slots(f), [2289]);
});

test("declining a pineapple pizza gets the contract's refusal, not the contract talk, and half is eaten", async (t) => {
  const { f, throne } = await inDomain(t, [2301]);
  const lines = await show(f, throne, 2301, ["No."]);
  assert.ok(lines.some((line) => line.includes("Double check the fine print")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Sign right here")), JSON.stringify(lines));
  assert.deepEqual(slots(f), [2303]);
});

test("a burnt pizza is only incinerated after a refusal", async (t) => {
  const { f, throne } = await inDomain(t, [2305]);
  const first = await show(f, throne, 2305);
  assert.ok(first.some((line) => line.includes("lackluster cooking") || line.includes("pathetic lack")), JSON.stringify(first));
  assert.ok(!first.some((line) => line.includes("Do not test me")), JSON.stringify(first));
  assert.deepEqual(slots(f), [2305]);

  f.player.getDialogueManager().reset();
  f.player.getInventory().add(new h.core.Item(2289, 1), false);
  await show(f, throne, 2289, ["No."]);
  f.player.getDialogueManager().reset();
  const second = await show(f, throne, 2305);
  assert.ok(second.some((line) => line.includes("Do not test me")), JSON.stringify(second));
  assert.ok(!slots(f).includes(2305), JSON.stringify(slots(f)));
});

test("Yama scorns half pizzas and ignores unrelated items", async (t) => {
  const { f, throne } = await inDomain(t, [2291, 4151]);
  const lines = await show(f, throne, 2291);
  assert.ok(lines.some((line) => line.includes("I will not eat your leftovers")), JSON.stringify(lines));
  f.player.getDialogueManager().reset();
  const other = await show(f, throne, 4151);
  assert.deepEqual(other, []);
  assert.deepEqual(slots(f), [2291, 4151]);
});

test("a damp egg offered to Taiman is politely refused and kept", async (t) => {
  const { f, lines } = await useItem(t, 10614, 25571);
  assert.ok(lines.some((line) => line.includes("Would you care for an egg")), JSON.stringify(lines));
  assert.ok(lines.some((line) => /don't want your damp egg|A damp egg\? No thanks|I'd rather not/.test(line)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(25571), 1);
});
