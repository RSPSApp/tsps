// Run after `yarn build`: node --test tests/kharedst-memoirs-people.test.cjs
// Showing Kharedst's memoirs to the people its entries name plays their
// reaction talk once that entry's page is added to the book (Wiki
// transcripts): Alyssa (A Dark Disposition), the Old dwarf tinker (Jewellery
// of Jubilation), the Grave digger (History and Hearsay) and Farmer
// Gricoller (Lunch by the Lancalliums). Control: with the page not added,
// nothing happens. Real dispatch, cache and map via quest-capture-harness;
// no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const MEMOIRS = 21760;
const PAGES_ATTR = "kharedst-memoirs:added-pages";
const PEOPLE = [
  { name: "Alyssa", npcId: 8515, tile: [1623, 3659, 0], line: "Ah, I suppose I am.", varbit: "kourend_diary_arc_teleport" },
  { name: "Old dwarf", npcId: 8500, tile: [1410, 3811, 0], line: "How did you find me!?", own: "lovakengj" },
  { name: "Grave digger", npcId: 8189, tile: [1428, 3592, 0], line: "Are you the grave digger this entry mentions?" , own: "shayzien" },
  // Gricoller's farm-door tile is unreachable for walkToEntity in the harness map, so he is spawned
  // on Alyssa's reachable tile; the reaction dialogue does not depend on place.
  { name: "Farmer Gricoller", npcId: 6920, tile: [1623, 3659, 0], line: "Yes, I was friends with the last king", varbit: 7918 },
];
before(() => h.setup(PEOPLE.map((p) => p.tile), { definitions: true }));
after(() => h.teardown());

async function showMemoirs(t, person, unlock) {
  const attributes = unlock && person.own ? { [PAGES_ATTR]: { [person.own]: true } } : {};
  const f = h.actor(t, { at: [person.tile[0], person.tile[1] - 1, 0], stage: 0, attributes });
  if (unlock && person.varbit) {
    const id = typeof person.varbit === "number" ? person.varbit : h.core.CacheDefinitions.getVarbitId(person.varbit);
    f.player.getPacketSender().sendVarbit(id, 1);
  }
  const npc = h.spawn(f, person.npcId, person.tile);
  f.player.getInventory().add(new h.core.Item(MEMOIRS, 1));
  const slot = f.player.getInventory().getSlotForItemId(MEMOIRS);
  return h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: MEMOIRS, slot, widgetId: 149 << 16 });
  });
}

test("Alyssa with five city pages but no secret page still gives the incomplete answer", async (t) => {
  const f = h.actor(t, {
    at: [1623, 3658, 0], stage: 0,
    attributes: { [PAGES_ATTR]: { piscarilius: true, shayzien: true, lovakengj: true } },
  });
  f.player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("kourend_diary_arc_teleport"), 1);
  f.player.getPacketSender().sendVarbit(7918, 1);
  const npc = h.spawn(f, 8515, [1623, 3659, 0]);
  f.player.getInventory().add(new h.core.Item(MEMOIRS, 1));
  const slot = f.player.getInventory().getSlotForItemId(MEMOIRS);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: MEMOIRS, slot, widgetId: 149 << 16 });
  });
  assert.ok(lines.some((line) => line.includes("my fair share of nosy adventurers")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("found all entries of this memoir")), JSON.stringify(lines));
});

test("Alyssa with all six pages attached gives the complete answer", async (t) => {
  const f = h.actor(t, {
    at: [1623, 3658, 0], stage: 0,
    attributes: { [PAGES_ATTR]: { piscarilius: true, shayzien: true, lovakengj: true, tread: true } },
  });
  f.player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("kourend_diary_arc_teleport"), 1);
  f.player.getPacketSender().sendVarbit(7918, 1);
  const npc = h.spawn(f, 8515, [1623, 3659, 0]);
  f.player.getInventory().add(new h.core.Item(MEMOIRS, 1));
  const slot = f.player.getInventory().getSlotForItemId(MEMOIRS);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: MEMOIRS, slot, widgetId: 149 << 16 });
  });
  assert.ok(lines.some((line) => line.includes("found all entries of this memoir")), JSON.stringify(lines));
});

for (const person of PEOPLE) {
  test(`showing the memoirs to ${person.name} plays their entry reaction`, async (t) => {
    const lines = await showMemoirs(t, person, true);
    assert.ok(lines.some((line) => line.includes(person.line)), JSON.stringify(lines));
  });
  test(`control: ${person.name} ignores the memoirs before their page is added`, async (t) => {
    const lines = await showMemoirs(t, person, false);
    assert.ok(!lines.some((line) => line.includes(person.line)), JSON.stringify(lines));
  });
}
