// Run after `yarn build`: node --test tests/murder-mystery-prints.test.cjs
//
// The killer's print's slot and the flour's chat lines, as public rsprox.com recordings on normal worlds show them (named
// at each test). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CAROL = 3, FINGERPRINTS = 1 << 2;
const EVIDENCE = "quest.murder_mystery.evidence";
const KITCHEN = [2733, 3581, 0];
let I, SPAM;

before(async () => {
  h.key = "murder_mystery";
  await h.setup([[2733, 3581]]);
  I = h.core.ItemIdentifiers;
  SPAM = h.core.ChatType.SPAM;
});
after(() => h.teardown());

/** A player with `slots`' items, and a bucket in every other slot but the `free` ones. */
function actor(t, slots, free = []) {
  const f = h.actor(t, { at: KITCHEN, stage: 1, done: [], attributes: { "quest.murder_mystery.murderer": CAROL } });
  const bag = f.player.getInventory();
  for (let slot = 0; slot < bag.capacity(); slot++) {
    if (!free.includes(slot)) bag.setItem(slot, new h.core.Item(slots[slot] ?? I.BUCKET, 1));
  }
  bag.refreshItems();
  f.messages.length = 0;
  return f;
}
const at = (f, slot) => f.player.getInventory().getSlot(slot);
async function use(f, from, to) {
  await f.connection.dispatch([{ type: "inventory_use_on", slot: from, itemId: at(f, from), target: { kind: "inventory", slot: to, id: at(f, to) } }]);
  h.tick(f);
}
const chat = (f) => f.messages.filter(({ text }) => !text.startsWith("You have unlocked a new music track")).map(({ text, type }) => [text, type === SPAM ? "spam" : "game"]);

// 46db01d61e6f491cb7ebace87eabe57f t1872: Carol's print (10) on the unknown one (7), slot 4 free.
test("the match: the unknown print goes and the killer's takes the first free slot", async (t) => {
  for (const [free, killers] of [[[4], 4], [[4, 9], 4], [[9], 7], [[], 7]]) {
    for (const [from, to] of [[10, 7], [7, 10]]) {
      const f = actor(t, { 7: I.UNKNOWN_PRINT, 10: I.CAROLS_PRINT }, free);
      await use(f, from, to);
      const bag = f.player.getInventory();
      assert.deepEqual([at(f, killers), at(f, 10), bag.getAmount(I.KILLERS_PRINT), bag.getAmount(I.UNKNOWN_PRINT)],
        [I.KILLERS_PRINT, I.CAROLS_PRINT, 1, 0], `free ${free}, ${from} on ${to}`);
      assert.deepEqual(chat(f), [["The finger prints are an exact match to Carol's.", "game"]]);
      assert.equal(f.player.getAttribute(EVIDENCE) & FINGERPRINTS, FINGERPRINTS);
    }
  }
});

test("with two unknown prints the one used goes", async (t) => {
  const f = actor(t, { 3: I.UNKNOWN_PRINT, 7: I.UNKNOWN_PRINT, 10: I.CAROLS_PRINT });
  await use(f, 10, 7);
  assert.deepEqual([at(f, 3), at(f, 7)], [I.UNKNOWN_PRINT, I.KILLERS_PRINT]);
});

test("a print that doesn't match leaves the unknown print in its slot", async (t) => {
  const f = actor(t, { 7: I.UNKNOWN_PRINT, 10: I.BOBS_PRINT }, [4]);
  await use(f, 10, 7);
  assert.deepEqual([at(f, 7), at(f, 4), f.player.getAttribute(EVIDENCE) & FINGERPRINTS], [I.UNKNOWN_PRINT, -1, 0]);
});

// On the flour: 428dcf6b287543c3b26398200d78ac47 t10301 (book), t10313 (necklace), e044cb3f3e144241b5dc8ff3fa9357ec t312
// (bottle), 405e745e2a6c492fba6f587a09b55965 t352 (pot). The flour on it: 46db01d6 t1826 (cup), t1836 (bottle),
// 62c4b4b63ca94af5971f4b9ae140bdd4 t6949 (cup), t6960 (bottle), f66c144a0f3241cda358df1275ca87e3 t1651 (book), t1670 (necklace).
test("'You sprinkle the flour' is spam for an item used on the flour, a game message for the flour used on it", async (t) => {
  for (const [item, owner, name] of [["SILVER_NECKLACE", "Anna's necklace", "necklace"], ["SILVER_CUP", "Bob's cup", "cup"],
    ["SILVER_BOTTLE", "Carol's bottle", "bottle"], ["SILVER_BOOK", "David's book", "Book"], ["SILVER_NEEDLE", "Elizabeth's needle", "Needle"],
    ["SILVER_POT", "Frank's pot", "Pot"]]) {
    for (const [from, to, type] of [[9, 6, "spam"], [6, 9, "game"], [9, 6, "spam"]]) {
      const f = actor(t, { 6: I.POT_OF_FLOUR, 9: I[item] });
      await use(f, from, to);
      const [[first, firstType], ...rest] = chat(f);
      assert.equal(first.replace(/\.$/, ""), `You sprinkle the flour on ${owner}`);
      assert.deepEqual([firstType, rest], [type, [[`The ${name} is now coated with a thin layer of flour.`, "game"]]], `${item} ${from} on ${to}`);
      assert.equal(at(f, 6), I[`${item}_2`]);
    }
  }
});

// The flour on it: 405e745e t334, e044cb3f t294, 62c4b4b6 t6940, 46db01d6 t1844, f66c144a t1660, 428dcf6b t10291. No public recording of the other way round.
test("the dagger's two lines are game messages, and a spam line never carries over to them", async (t) => {
  const f = actor(t, { 6: I.POT_OF_FLOUR, 9: I.SILVER_CUP, 11: I.CRIMINALS_DAGGER });
  await use(f, 9, 6);
  f.player.getInventory().setItem(9, new h.core.Item(I.POT_OF_FLOUR, 1));
  f.messages.length = 0;
  await use(f, 9, 11);
  assert.deepEqual(chat(f), [["You sprinkle a small amount of flour on the murder weapon.", "game"],
    ["The murder weapon is now coated with a thin layer of flour.", "game"]]);
});
