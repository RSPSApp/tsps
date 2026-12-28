// Run after `npx tsc --build`: node --test tests/fremennik-exiles-owned-items.test.cjs
// The Fremennik Exiles: what counts as still having V's shield (worn counts too) or Bardur's Fremennik shield. A bank
// placeholder is not the item. Real plugins, cache, Player, packets and dialogue.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

const V_SHIELD = 24266;
const FREMENNIK_SHIELD = 3758;
const COINS = 995;
const BARDUR = 2263;
const BRUNDT = 9263;
const COMPONENTS = 50;
const MARKET = 70;
const COMPLETE = 130;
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

const full = (player) => { for (let i = player.getInventory().getFreeSlots(); i > 0; i--) player.getInventory().add(item(1511), false); };
const onGround = (player, id) => ItemOnGroundManager.ownedBy(player.getUsername()).filter((g) => g.getItem().getId() === id);

// Transcript:Brundt the Chieftain, "Ask about V's Shield.": 50,000 coins for one that is lost.
const STILL = /^I don't think you have/;
const SALE = [
  ["lost, a full pack that keeps its coins", (p) => { p.getInventory().add(item(COINS, 200000), false); full(p); }, /You don't have enough inventory space/, 200000, 0],
  ["lost, a full pack paying with its last coins", (p) => { p.getInventory().add(item(COINS, 50000), false); full(p); }, /^Here you go/, 0, 1],
  ["lost", (p) => p.getInventory().add(item(COINS, 200000), false), /^Here you go/, 150000, 1],
  ["only a bank placeholder", (p) => { banked(V_SHIELD, 0)(p); p.getInventory().add(item(COINS, 200000), false); }, /^Here you go/, 150000, 1],
  ["lost, one coin short", (p) => p.getInventory().add(item(COINS, 49999), false), /^Well come back when you do/, 49999, 0],
  ["worn", (p) => { worn(V_SHIELD, "SHIELD_SLOT")(p); p.getInventory().add(item(COINS, 200000), false); }, STILL, 200000, 0],
  ["in the bank", (p) => { banked(V_SHIELD)(p); p.getInventory().add(item(COINS, 200000), false); }, STILL, 200000, 0],
];
for (const [where, keep, answer, coins, shields] of SALE) {
  test(`Brundt sells V's shield back, ${where}: ${shields} sold, ${coins} coins left`, async (t) => {
    const f = h.actor(t, { at: [2658, 3669, 0], done: [...DONE, "the_fremennik_exiles"], stage: COMPLETE });
    // Without the seal he asks about that instead.
    f.player.getBank(1).setItem(0, item(h.core.ItemIdentifiers.SEAL_OF_PASSAGE));
    keep(f.player);
    const before = f.messages.length;
    const said = await h.converse(f, () => h.talk(f, h.spawn(f, BRUNDT, [2658, 3670, 0])), ["Ask about V's Shield.", "Yes."]);
    const last = [...said.map((l) => l.replace(/^[^:]*: /, "")), ...f.messages.slice(before).map((m) => m.text)];
    assert.ok(last.some((line) => answer.test(line)), last.join(" / "));
    assert.equal(f.player.getInventory().getAmount(COINS), coins);
    assert.equal(f.player.getInventory().getAmount(V_SHIELD), shields);
  });
}

for (const [pack, fill, carriedNow, ground] of [["room", () => {}, 1, 0], ["a full pack", full, 0, 1]]) {
  test(`Brundt hands V's shield back before the market fight, with ${pack}`, async (t) => {
    const f = h.actor(t, { at: [2658, 3669, 0], stage: MARKET, done: DONE });
    t.after(() => ItemOnGroundManager.ownedBy(f.player.getUsername()).forEach((g) => ItemOnGroundManager.deregister(g)));
    fill(f.player);
    const brundt = h.spawn(f, BRUNDT, [2658, 3670, 0]);
    await h.talk(f, brundt);
    for (let i = 0; i < 40 && h.shown(f) && !/gives you V's Shield/.test(h.shown(f).text); i++) await h.continueLine(f);
    await h.continueLine(f);
    assert.equal(f.player.getInventory().getAmount(V_SHIELD), carriedNow);
    assert.equal(onGround(f.player, V_SHIELD).length, ground);
  });
}

test("leaving Brundt's talk before the market fight: it can be had again, with no second shield", async (t) => {
  const f = h.actor(t, { at: [2658, 3669, 0], stage: MARKET, done: DONE });
  const brundt = h.spawn(f, BRUNDT, [2658, 3670, 0]);
  const talkUntil = async (line) => {
    await h.talk(f, brundt);
    assert.match(h.shown(f).text, /^Good to see you/);
    for (let i = 0; i < 40 && h.shown(f) && !line.test(h.shown(f).text); i++) await h.continueLine(f);
    assert.ok(h.shown(f), String(line));
  };
  await talkUntil(/^The basilisks intend to attack/);
  assert.equal(f.player.getInventory().getAmount(V_SHIELD), 1);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  f.player.getInventory().deleteNumber(V_SHIELD, 1);
  await talkUntil(/^Basilisks in the market!/);
  assert.equal(f.player.getInventory().getAmount(V_SHIELD), 0);
  await h.continueLine(f);
  assert.ok(h.quest().getStage(f.player) >= 77, "the fight starts");
});

// Brundt at the meeting place with the shield not yet handed over: the talk about a shield "left in the bank" is only for one that
// is in a bank tab. A placeholder is not the shield, so with it carried he takes it (the pack check, not the bank's).
const BRUNDT_SOUTH_EAST = 9266;
for (const [where, keep, inTheBank] of [
  ["only a bank placeholder, the shield carried", (player) => { carried(V_SHIELD)(player); banked(V_SHIELD, 0)(player); }, false],
  ["carried", carried(V_SHIELD), false],
  ["in the bank", banked(V_SHIELD), true],
  ["only a bank placeholder and nothing carried", banked(V_SHIELD, 0), false],
]) {
  test(`Brundt at the meeting place with V's shield ${where}: ${inTheBank ? "asks for it from the bank" : "does not talk of the bank"}`, async (t) => {
    const f = h.actor(t, { at: [2658, 3669, 0], stage: COMPONENTS, done: DONE });
    keep(f.player);
    const lines = [];
    await h.talk(f, h.spawn(f, BRUNDT_SOUTH_EAST, [2658, 3670, 0]));
    for (let i = 0; i < 40 && h.shown(f) && h.shown(f).who !== "menu"; i++) { lines.push(h.shown(f).text); await h.continueLine(f); }
    assert.equal(lines.some((line) => /in the bank|left it in/i.test(line)), inTheBank, lines.join(" / "));
  });
}
