// Run after `yarn build`: node --test tests/fresh-itemon-reactions-2.test.cjs
// More item-on / worn-item reactions from the fresh census: Timallus and eggs,
// the Archpriest and a Ring of endurance, Veos and wolf bones, Lieve and
// kraken tentacles, the Record Keeper and the Archivist's folio, and Canifis
// villagers while wearing a Ring of Charos(a). Controls draw nothing / the
// usual talk. Wiki/dump evidence per case; no recordings checked. Real
// dispatch, cache and map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const REGIONS = [[3162, 2843], [1584, 3100], [3054, 3245], [2280, 3609], [4136, 5543], [3499, 3474]];
before(() => h.setup(REGIONS, { definitions: true }));
after(() => h.teardown());

async function useItem(t, { npcId, tile, itemId, amount = 1, wear = false }) {
  const f = h.actor(t, { at: [tile[0], tile[1] - 1, tile[2]], stage: 0 });
  const npc = h.spawn(f, npcId, tile);
  let lines;
  if (wear) {
    f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(itemId, 1));
    lines = await h.converse(f, () => h.talk(f, npc));
  } else {
    f.player.getInventory().add(new h.core.Item(itemId, amount));
    const slot = f.player.getInventory().getSlotForItemId(itemId);
    lines = await h.converse(f, async () => {
      await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
    });
  }
  return lines;
}

test("Timallus recoils from a spooky egg", async (t) => {
  const lines = await useItem(t, { npcId: 10616, tile: [3162, 2843, 0], itemId: 27491 });
  assert.ok(lines.some((line) => line.includes("That egg!")), JSON.stringify(lines));
});

test("Timallus recoils from a damp egg", async (t) => {
  const lines = await useItem(t, { npcId: 10616, tile: [3162, 2843, 0], itemId: 25571 });
  assert.ok(lines.some((line) => line.includes("mouldy") || line.includes("damp") || line.includes("egg")), JSON.stringify(lines));
});

test("Archpriest blesses the uncharged ring with its own branch", async (t) => {
  const f = h.actor(t, { at: [1584, 3099, 0], stage: 0 });
  const npc = h.spawn(f, 9656, [1584, 3100, 0]);
  f.player.getInventory().add(new h.core.Item(24735, 1));
  const slot = f.player.getInventory().getSlotForItemId(24735);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: 24735, slot, widgetId: 149 << 16 });
  });
  assert.ok(lines.some((line) => line.includes("That's my ring!")), JSON.stringify(lines));
  assert.ok(f.messages.some((m) => m.text.includes("Ring of endurance (uncharged)")), JSON.stringify(f.messages.map((m) => m.text)));
});

test("Veos tells his wolf story over wolf bones", async (t) => {
  const lines = await useItem(t, { npcId: 1063, tile: [3054, 3245, 0], itemId: 2859 });
  assert.ok(lines.some((line) => line.includes("These remind me of a pet I once had")), JSON.stringify(lines));
});

test("Lieve offers to hold one tentacle; many names the count", async (t) => {
  const one = await useItem(t, { npcId: 7412, tile: [2280, 3609, 0], itemId: 12004, amount: 1 });
  assert.ok(one.some((line) => line.includes("I see ya got a tentacle there")), JSON.stringify(one));
  const many = await useItem(t, { npcId: 7412, tile: [2280, 3609, 0], itemId: 12004, amount: 4 });
  assert.ok(many.some((line) => line.includes("I see ya got 4 tentacles there")), JSON.stringify(many));
});

test("Lieve with mixed plain and noted tentacles: one branch only, nothing taken, no handover offer", async (t) => {
  const notes = await useItem(t, { npcId: 7412, tile: [2280, 3609, 0], itemId: 12005, amount: 3 });
  assert.ok(notes.some((line) => line.includes("I see ya got 3 tentacles there")), JSON.stringify(notes));

  const f = h.actor(t, { at: [2280, 3608, 0], stage: 0, items: [12004, 12005, 12005, 12005] });
  const npc = h.spawn(f, 7412, [2280, 3609, 0]);
  const slot = f.player.getInventory().getSlotForItemId(12004);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: 12004, slot, widgetId: 149 << 16 });
  });
  assert.ok(lines.some((line) => line.includes("I see ya got 4 tentacles there")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Once ya gives me a tentacle, I keep it.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Ya already")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("stored for ya now")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(12004) + f.player.getInventory().getAmount(12005), 4, "no tentacle was taken");
});

test("Record Keeper marvels at the Archivist's folio", async (t) => {
  // Spawned on a reachable tile: his archive tile is unreachable for walkToEntity in the harness map.
  const lines = await useItem(t, { npcId: 16692, tile: [1584, 3100, 0], itemId: 34723 });
  assert.ok(lines.some((line) => line.includes("How extraordinary!")), JSON.stringify(lines));
});

const CHAROS_LINES = ["wonderful paws", "smelt you around here", "smell familiar", "Seen any humans", "healthy taste for blood", "castle for a bit of a snack", "stuck in my teeth", "Good day to you, my friend"];

test("a Canifis villager reacts to the Ring of Charos(a)", async (t) => {
  const f = h.actor(t, { at: [3499, 3473, 1], stage: 0 });
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(6465, 1));
  const npc = h.spawn(f, 2623, [3499, 3474, 1]);
  let worn = [];
  for (let i = 0; i < 8 && !worn.some((line) => CHAROS_LINES.some((s) => line.includes(s))); i++) {
    worn = await h.converse(f, () => h.talk(f, npc));
  }
  assert.ok(worn.some((line) => CHAROS_LINES.some((s) => line.includes(s))), JSON.stringify(worn));

  const plainActor = h.actor(t, { at: [3499, 3473, 1], stage: 0 });
  const plainNpc = h.spawn(plainActor, 2623, [3499, 3474, 1]);
  for (let i = 0; i < 3; i++) {
    const plain = await h.converse(plainActor, () => h.talk(plainActor, plainNpc));
    assert.ok(!plain.some((line) => CHAROS_LINES.some((s) => line.includes(s))), JSON.stringify(plain));
  }
});
