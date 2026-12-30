// Run after `yarn build`: node --test tests/fresh-census-i.test.cjs
// Fresh-census group I: showing Lutwidge the moonfly scroll, and offering a
// damp egg to Koanee (taken), Lauretta (declined) and Marla (scandalised).
// Wiki/dump evidence per case; no recordings checked. Real dispatch, cache
// and map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const LUTWIDGE = 8040, LUTWIDGE_TILE = [2448, 2857, 1];
const KOANEE = 10615, KOANEE_TILE = [3167, 2852, 0];
const LAURETTA = 10617, LAURETTA_TILE = [3155, 2819, 0];
const MARLA = 13999, MARLA_TILE = [1534, 3289, 0];
const MOONFLY = 22045, DAMP_EGG = 25571;
before(() => h.setup([[2448, 2857], [3167, 2852], [3155, 2819], [1534, 3289]], { definitions: true }));
after(() => h.teardown());

async function useItemOn(f, npc, itemId) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  assert.ok(slot >= 0, "the item is carried");
  let lines = [];
  for (let attempt = 0; attempt < 4 && !lines.length; attempt++) {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
    lines = await h.converse(f, async () => {});
    if (!lines.length) h.ticks(f, 3);
  }
  return lines;
}

/** Did an item box showing `itemId` reach the player? */
function boxShown(f, itemId) {
  return f.calls.some((call) => call.name === "sendItemOnInterfaces" && call.args.includes(itemId));
}

test("showing Lutwidge the moonfly scroll plays his talk about the poem, scroll boxed", async (t) => {
  const f = h.actor(t, { at: [LUTWIDGE_TILE[0] + 1, LUTWIDGE_TILE[1], 1], stage: 0, items: [MOONFLY] });
  const npc = h.spawn(f, LUTWIDGE, LUTWIDGE_TILE);
  const lines = await useItemOn(f, npc, MOONFLY);
  const said = [...lines, ...f.messages.map((m) => m.text)];
  assert.ok(said.some((line) => line.includes("You show Lutwidge the scroll.")), JSON.stringify(said));
  assert.ok(lines.some((line) => line.includes("Did you really cover your sword in sheep blood?")), JSON.stringify(lines));
  assert.ok(boxShown(f, MOONFLY), "the scroll is shown in an item box");
  assert.equal(f.player.getInventory().getAmount(MOONFLY), 1, "the scroll stays with the player");
});

test("Koanee takes the damp egg for her collection", async (t) => {
  const f = h.actor(t, { at: [KOANEE_TILE[0] + 1, KOANEE_TILE[1], 0], stage: 0, items: [DAMP_EGG] });
  const npc = h.spawn(f, KOANEE, KOANEE_TILE);
  const lines = await useItemOn(f, npc, DAMP_EGG);
  assert.ok(lines.some((line) => line.includes("Thank ye kindly!")), JSON.stringify(lines));
  assert.ok(boxShown(f, DAMP_EGG), "the egg is shown in an item box on handover");
  assert.equal(f.player.getInventory().getAmount(DAMP_EGG), 0, "the egg changed hands");
});

test("Koanee refuses the handover when the offered egg is no longer held", async (t) => {
  const f = h.actor(t, { at: [KOANEE_TILE[0] + 1, KOANEE_TILE[1], 0], stage: 0, items: [DAMP_EGG] });
  const npc = h.spawn(f, KOANEE, KOANEE_TILE);
  const slot = f.player.getInventory().getSlotForItemId(DAMP_EGG);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: DAMP_EGG, slot, widgetId: 149 << 16 });
  // Play up to her asking for the egg, then the offered egg leaves the pack.
  for (let i = 0; i < 40 && !h.shown(f)?.text?.includes("Just pass me the egg"); i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  f.player.getInventory().deleteNumber(DAMP_EGG, 1);
  const rest = await h.converse(f, async () => {});
  assert.ok(!rest.some((line) => line.includes("Thank ye kindly!")), JSON.stringify(rest));
  assert.ok(!f.said.some((s) => s.text.includes("Thank ye kindly!")), "no success lines without the offered egg");
  assert.equal(f.player.getInventory().getAmount(DAMP_EGG), 0, "no other egg is debited");
});

test("Koanee debits the offered egg itself, not another stack of the same egg", async (t) => {
  const f = h.actor(t, { at: [KOANEE_TILE[0] + 1, KOANEE_TILE[1], 0], stage: 0, items: [DAMP_EGG] });
  const npc = h.spawn(f, KOANEE, KOANEE_TILE);
  const slot = f.player.getInventory().getSlotForItemId(DAMP_EGG);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: DAMP_EGG, slot, widgetId: 149 << 16 });
  for (let i = 0; i < 40 && !h.shown(f)?.text?.includes("Just pass me the egg"); i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  // Two more damp eggs take the offered egg's slot as one stack; the offered egg itself moves one slot along.
  const inventory = f.player.getInventory();
  const offered = inventory.getItems()[slot];
  const replacement = new h.core.Item(DAMP_EGG, 2);
  inventory.setItem(slot, replacement);
  inventory.setItem(slot + 1, offered);
  const lines = await h.converse(f, async () => {});
  assert.ok(lines.some((line) => line.includes("Thank ye kindly!")), JSON.stringify(lines));
  assert.equal(inventory.getItems()[slot], replacement, "the replacement stack is untouched");
  assert.equal(replacement.getAmount(), 2, "the replacement stack keeps both eggs");
  assert.equal(inventory.getAmount(DAMP_EGG), 2, "exactly the offered egg was debited");
});

test("Lauretta declines the damp egg and keeps it refused", async (t) => {
  const f = h.actor(t, { at: [LAURETTA_TILE[0] + 1, LAURETTA_TILE[1], 0], stage: 0, items: [DAMP_EGG] });
  const npc = h.spawn(f, LAURETTA, LAURETTA_TILE);
  const lines = await useItemOn(f, npc, DAMP_EGG);
  assert.ok(lines.some((line) => /rather not|No thanks|don't want your damp egg|A damp egg\? No thanks/.test(line)), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(DAMP_EGG), 1, "the egg stays with the player");
});

test("Marla is scandalised by the damp egg and keeps it refused", async (t) => {
  const f = h.actor(t, { at: [MARLA_TILE[0] + 1, MARLA_TILE[1], 0], stage: 0, items: [DAMP_EGG] });
  const npc = h.spawn(f, MARLA, MARLA_TILE);
  const lines = await useItemOn(f, npc, DAMP_EGG);
  assert.ok(lines.some((line) => line.includes("What a horrible thing to do to someone.")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(DAMP_EGG), 1, "the egg stays with the player");
});
