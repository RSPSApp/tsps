// Run after `npx tsc --build`: node --test tests/fremennik-exiles-owned-items.test.cjs
// The Fremennik Exiles: what counts as still having V's shield (worn counts too) or Bardur's Fremennik shield. A bank
// placeholder is not the item. Real plugins, cache, Player, packets and dialogue.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const V_SHIELD = 24266;
const FREMENNIK_SHIELD = 3758;
const BARDUR = 2263;
const COMPONENTS = 50;
const FINISHING = 125;

before(async () => {
  await h.setup([[2658, 3670], [2705, 3633]]);
  h.key = "the_fremennik_exiles";
});
after(() => h.teardown());

const item = (id, amount = 1) => new h.core.Item(id, amount);
const carried = (id) => (player) => player.getInventory().add(item(id), false);
const banked = (id, amount = 1) => (player) => player.getBank(0).setItem(0, item(id, amount));
const worn = (id, slot) => (player) => player.getEquipment().setItem(h.core.Equipment[slot], item(id));
const DONE = ["the_fremennik_isles", "lunar_diplomacy", "mountain_daughter", "heroes_quest"];

/** The lines of a talk with `npcId`. */
async function talkLines(f, npcId, tile) {
  await h.talk(f, h.spawn(f, npcId, tile));
  const said = [];
  for (let i = 0; i < 30 && h.shown(f) && h.shown(f).who !== "menu"; i++) { said.push(h.shown(f).text); await h.continueLine(f); }
  return said;
}

// rsprox_transcripts/227/01768.txt: the shield worn since tick 3488, the quest completed at 4431 with no shield added, and the one
// worn taken off at 4456 and banked at 4478.
const REWARD = [
  ["worn", worn(V_SHIELD, "SHIELD_SLOT"), 0],
  ["carried", carried(V_SHIELD), 1],
  ["in the bank", banked(V_SHIELD), 0],
  ["only a bank placeholder", banked(V_SHIELD, 0), 1],
  ["lost", () => {}, 1],
];
for (const [where, keep, expected] of REWARD) {
  test(`completing the quest with V's shield ${where}: ${expected} in the inventory`, (t) => {
    const f = h.actor(t, { at: [2658, 3669, 0], stage: FINISHING, done: DONE });
    keep(f.player);
    h.quest().complete(f.player);
    assert.equal(f.player.getInventory().getAmount(V_SHIELD), expected);
  });
}

// Transcript:The Fremennik Exiles, "Bardur after receiving a Fremennik shield from him": "in their inventory, bank, or any item
// retrieval service".
const KEPT = "Yes, thank you.";
const LOST = "I lost it.";
const BARDUR_ASKS = [
  ["carried", carried(FREMENNIK_SHIELD), KEPT],
  ["in the bank", banked(FREMENNIK_SHIELD), KEPT],
  ["kept by an item retrieval service", (player) => player.setAttribute("zulrah:retrieval", { items: [{ id: FREMENNIK_SHIELD, amount: 1 }], paid: false }), KEPT],
  ["only a bank placeholder", banked(FREMENNIK_SHIELD, 0), LOST],
  ["lost", () => {}, LOST],
];
for (const [where, keep, answer] of BARDUR_ASKS) {
  test(`Bardur asks after his shield, ${where}: "${answer}"`, async (t) => {
    const f = h.actor(t, { at: [2705, 3633, 0], stage: COMPONENTS, done: DONE, attributes: { "quest.the_fremennik_exiles.bardur-got": true } });
    keep(f.player);
    const said = await talkLines(f, BARDUR, [2705, 3634, 0]);
    assert.ok(said.includes(answer), said.join(" / "));
  });
}
