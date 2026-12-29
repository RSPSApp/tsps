// Run after `yarn build`: node --test tests/vampyre-slayer-garlic-cupboard.test.cjs
//
// Morgan's garlic cupboard through real object dispatch with every plugin loaded (the
// Vampyre Slayer quest handler owns 2612/2613). After the quest, Open then Search gives a
// clove as a game message — long line first, short after (rsprox 3202 ticks 14960/14962);
// in-quest it comes in an item box with synth 2582 (rsprox 105381). A full inventory gets
// the no-room message box and no garlic (3202 tick 15295).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "vampyre_slayer";
let GARLIC;
before(async () => {
  await h.setup([[3097, 3270]]);
  GARLIC = h.core.ItemIdentifiers.GARLIC;
});
after(() => h.teardown());

const CUPBOARD = [3096, 3269];
const cloveLines = (f) => f.messages.map((m) => m.text).filter((text) => text.includes("clove"));

async function openCupboard(f) {
  await h.clickObject(f, 2612, CUPBOARD, 1);
  for (let i = 0; i < 10; i++) h.tick(f);
}

test("searching the open cupboard gives a clove, long line first then short (rsprox 3202 t14960/t14962)", async (t) => {
  const f = h.actor(t, { stage: 3, at: [3097, 3270, 1] });
  await openCupboard(f);
  f.messages.length = 0;
  await h.clickObject(f, 2613, CUPBOARD, 1);
  assert.deepEqual(cloveLines(f), ["The cupboard contains garlic. You take a clove."]);
  assert.equal(h.shown(f), null, "no item box opens");
  assert.equal(f.player.getInventory().getAmount(GARLIC), 1);
  await h.clickObject(f, 2613, CUPBOARD, 1);
  assert.deepEqual(cloveLines(f), [
    "The cupboard contains garlic. You take a clove.",
    "You take a clove of garlic.",
  ]);
  assert.equal(h.shown(f), null, "no item box opens");
  assert.equal(f.player.getInventory().getAmount(GARLIC), 2);
  assert.ok(!f.calls.some((c) => c.name === "sendSoundEffect" && c.args[0] === 2582), "no search sound after the quest");
});

test("in-quest the clove comes in an item box with synth 2582 (rsprox 105381)", async (t) => {
  const f = h.actor(t, { stage: 2, at: [3097, 3270, 1] });
  await openCupboard(f);
  f.messages.length = 0;
  f.calls.length = 0;
  await h.clickObject(f, 2613, CUPBOARD, 1);
  const box1 = h.shown(f);
  assert.ok(box1, "the item box opens");
  assert.match(box1.text, /contains garlic\. You take a clove\./);
  assert.ok(f.calls.some((c) => c.name === "sendSoundEffect" && c.args[0] === 2582), "synth 2582 plays");
  await h.continueLine(f);
  await h.clickObject(f, 2613, CUPBOARD, 1);
  const box2 = h.shown(f);
  assert.ok(box2, "the item box opens again");
  assert.match(box2.text, /clove of garlic from the cupboard\./);
  assert.equal(f.player.getInventory().getAmount(GARLIC), 2);
});

test("a full inventory gets the no-room box and no garlic (rsprox 3202 t15295)", async (t) => {
  const f = h.actor(t, { stage: 3, at: [3097, 3270, 1] });
  await openCupboard(f);
  const junk = h.core.ItemIdentifiers.BRONZE_AXE;
  while (!f.player.getInventory().isFull()) f.player.getInventory().adds(junk, 1);
  f.messages.length = 0;
  await h.clickObject(f, 2613, CUPBOARD, 1);
  assert.deepEqual(cloveLines(f), []);
  const box = h.shown(f);
  assert.ok(box, "the no-room mesbox opens");
  assert.match(box.text, /contains garlic, but you don't have room to hold it at the moment/);
  assert.equal(f.player.getInventory().getAmount(GARLIC), 0);
});
