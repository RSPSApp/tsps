// Run after `yarn build`: node --test tests/fresh-itemon-reactions-4.test.cjs
// More item-on reactions that never played (fresh census R-Z): Veos and
// Kharedst's memoirs / Copper's collar / wolf bones by collar-hunt state, the
// Swamp Priest and the memoirs with the Fisher's Flute, Watson exchanging a
// Master scroll book, and the Record Keeper shown Archive finds. Controls:
// an unrelated item draws nothing. Wiki/dump evidence; real dispatch, cache
// and map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

async function useItem(t, npcId, itemId, { picks = [], actorOpts = {}, give = [] } = {}) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0, ...actorOpts });
  const npc = h.spawn(f, npcId, TILE);
  for (const id of give) f.player.getInventory().add(new h.core.Item(id, 1), false);
  f.player.getInventory().add(new h.core.Item(itemId, 1), false);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 });
  }, picks);
  return { f, npc, lines };
}

test("showing Veos Kharedst's memoirs plays the auction talk, book kept", async (t) => {
  const { f, lines } = await useItem(t, 1063, 21760);
  assert.ok(lines.some((line) => line.includes("bought it at an auction")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(21760), 1);
});

for (const form of [8484, 8630, 10723, 10724, 10726, 10727]) {
  test(`Veos form ${form} reacts to Kharedst's memoirs`, async (t) => {
    const { lines } = await useItem(t, form, 21760);
    assert.ok(lines.some((line) => line.includes("bought it at an auction")), JSON.stringify(lines));
  });
}

test("Veos: accepting the collar hunt changes the bones talk until the collar is returned", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, 1063, TILE);
  f.player.getInventory().add(new h.core.Item(2859, 1), false);
  f.player.getInventory().add(new h.core.Item(21263, 1), false);
  const show = async (itemId, picks = []) => {
    const slot = f.player.getInventory().getSlotForItemId(itemId);
    assert.ok(slot >= 0, `item ${itemId} in inventory`);
    return h.converse(f, async () => {
      await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
    }, picks);
  };

  const story = await show(2859, ["Would you feel comfortable sharing your story?", "I can help! I'll search for Copper's collar."]);
  assert.ok(story.some((line) => line.includes("These remind me of a pet I once had")), JSON.stringify(story));
  f.player.getDialogueManager().reset();

  const hunt = await show(2859);
  assert.ok(hunt.some((line) => line.includes("How goes the hunt for Copper's collar")), JSON.stringify(hunt));
  assert.ok(hunt.some((line) => line.includes("fox which killed Copper")), JSON.stringify(hunt));
  f.player.getDialogueManager().reset();

  const returned = await show(21263);
  assert.ok(returned.some((line) => line.includes("I can't thank you enough")), JSON.stringify(returned));
  assert.equal(f.player.getInventory().getAmount(21263), 0);
  f.player.getDialogueManager().reset();

  const after = await show(2859);
  assert.ok(after.some((line) => line.includes("I can't thank you enough")), JSON.stringify(after));
  assert.ok(!after.some((line) => line.includes("These remind me of a pet I once had")), JSON.stringify(after));
});

test("Veos: a collar that is gone at the handover completes nothing", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, 1063, TILE);
  f.player.getInventory().add(new h.core.Item(21263, 1), false);
  const slot = f.player.getInventory().getSlotForItemId(21263);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: 21263, slot, widgetId: 149 << 16 });
  f.player.getInventory().deleteAtSlot(slot, 1);
  const lines = await h.converse(f, async () => {});
  assert.ok(!lines.some((line) => line.includes("I can't thank you enough")), JSON.stringify(lines));
  assert.notEqual(f.player.getAttribute("veos:collar-returned"), true);
});

test("control: an unrelated item draws nothing from Veos", async (t) => {
  const { lines } = await useItem(t, 1063, 4151);
  assert.ok(!lines.some((line) => line.includes("auction")), JSON.stringify(lines));
});

test("the Swamp Priest recognises the Fisher's Flute page in the memoirs", async (t) => {
  const { f, lines } = await useItem(t, 7601, 21760, { actorOpts: { attributes: { "kharedst-memoirs:added-pages": { piscarilius: true } } } });
  assert.ok(lines.some((line) => line.includes("Are you the 'Rey' this entry mentions?")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("wonderful little one")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(21760), 1);
});

test("control: a loose Fisher's Flute page does not count", async (t) => {
  const { lines } = await useItem(t, 7601, 21760, { give: [21764] });
  assert.ok(!lines.some((line) => line.includes("Rey")), JSON.stringify(lines));
});

test("control: the memoirs alone draw nothing from the Swamp Priest", async (t) => {
  const { lines } = await useItem(t, 7601, 21760);
  assert.ok(!lines.some((line) => line.includes("Rey")), JSON.stringify(lines));
});

test("Watson exchanges a master scroll book for 10-20 Watson teleports, stored counts kept", async (t) => {
  const watsonScroll = h.core.CacheDefinitions.getObjId("teleportscroll_watson");
  const counts = { watson: 7, zulandra: 3 };
  const { f, lines } = await useItem(t, 7303, 21389, {
    picks: ["Exchange the book for teleport scrolls"],
    actorOpts: { attributes: { "master-scroll-book:scrolls": counts } },
  });
  assert.ok(lines.some((line) => line.includes("trade that in")), JSON.stringify(lines));
  const message = f.messages.map((m) => m.text ?? "").find((text) => /Watson exchanges your book for \d+ scrolls\./.test(text));
  assert.ok(message, JSON.stringify(f.messages.map((m) => m.text)));
  const amount = Number(/for (\d+) scrolls/.exec(message)[1]);
  assert.ok(amount >= 10 && amount <= 20, message);
  assert.equal(f.player.getInventory().getAmount(21389), 0);
  assert.equal(f.player.getInventory().getAmount(watsonScroll), amount);
  assert.deepEqual(f.player.getAttribute("master-scroll-book:scrolls"), counts);
});

test("Watson exchanges only the book that was offered", async (t) => {
  const watsonScroll = h.core.CacheDefinitions.getObjId("teleportscroll_watson");
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, 7303, TILE);
  f.player.getInventory().add(new h.core.Item(21389, 1), false);
  f.player.getInventory().add(new h.core.Item(21387, 1), false);
  const slot = f.player.getInventory().getSlotForItemId(21389);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: 21389, slot, widgetId: 149 << 16 });
  f.player.getInventory().deleteAtSlot(slot, 1);
  await h.converse(f, async () => {}, ["Exchange the book for teleport scrolls"]);
  assert.equal(f.player.getInventory().getAmount(21387), 1);
  assert.equal(f.player.getInventory().getAmount(watsonScroll), 0, "no scrolls without the book");
  assert.ok(!f.messages.some((m) => /Watson exchanges your book/.test(m.text ?? "")), "no success report");
});

test("showing the Record Keeper a Living Record earns his praise, record kept", async (t) => {
  const { f, lines } = await useItem(t, 16692, 34667);
  assert.ok(lines.some((line) => line.includes("Your Living Record!")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(34667), 1);
});

test("showing the Record Keeper the Horn of Bran earns his Camelot theory, horn kept", async (t) => {
  const { f, lines } = await useItem(t, 16692, 34679);
  assert.ok(lines.some((line) => line.includes("crest on the side")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(34679), 1);
});

test("showing the Record Keeper an Obligator lets him study it, item kept", async (t) => {
  const { f, lines } = await useItem(t, 16692, 34715, { picks: ["Yes."] });
  assert.ok(f.messages.some((m) => (m.text ?? "").includes("You show the Obligator to the Record Keeper.")), JSON.stringify(f.messages.map((m) => m.text)));
  assert.ok(lines.some((line) => line.includes("study it")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Incredible! There is so much to learn")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(34715), 1);
});

test("showing the Record Keeper anything else draws his indifference, item kept", async (t) => {
  const { f, lines } = await useItem(t, 16692, 995);
  assert.ok(lines.some((line) => /And what should I do with that\?|Nothing that concerns you\.|That's nice\./.test(line)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(995), 1);
});

test("declining Watson's exchange keeps the book", async (t) => {
  const watsonScroll = h.core.CacheDefinitions.getObjId("teleportscroll_watson");
  const { f, lines } = await useItem(t, 7303, 21389, { picks: ["Don't exchange the book"] });
  assert.ok(lines.some((line) => line.includes("Come again if you change your mind")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(21389), 1);
  assert.equal(f.player.getInventory().getAmount(watsonScroll), 0);
});
