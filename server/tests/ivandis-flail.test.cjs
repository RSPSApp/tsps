// Run after `yarn build`: node --test tests/ivandis-flail.test.cjs
// A Taste of Hope, joining the Ivandis flail (rsprox 237/1140 ticks 16422 and 16590-16592).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "taste_of_hope";
const CHAIN = 32886, OLD_CHAIN = 22414, SICKLE = 22435, ROD = 7639, FLAIL = 22398;
const QUESTION = "Create the Ivandis Flail?";
const MADE = "You combine the components into the Ivandis Flail.";
const MISSING = "You do not have the required items to create the Ivandis Flail. You need the Rod of Ivandis along with some " +
  "chain and an enchanted emerald sickle.";

before(() => h.setup([[3185, 3440]], { definitions: true }));
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const actor = (t, items) => h.actor(t, { stage: 125, at: [3185, 3440, 0], items });
async function join(f, used, target) {
  const inventory = f.player.getInventory();
  const slot = (id) => inventory.getSlotForItemId(id);
  await h.dispatch(f, { type: "inventory_use_on", slot: slot(used), itemId: used, target: { kind: "inventory", slot: slot(target), itemId: target } });
  h.ticks(f, 1);
}

for (const [name, used, target] of [["chain on the sickle", CHAIN, SICKLE], ["sickle on the rod", SICKLE, ROD], ["rod on the sickle", ROD, SICKLE]]) {
  test(`${name} asks, then makes the flail`, async (t) => {
    const f = actor(t, [CHAIN, SICKLE, ROD]);
    await join(f, used, target);
    assert.match(JSON.stringify(h.shown(f)), new RegExp(QUESTION.replace("?", "\\?")));
    assert.equal(count(f, FLAIL), 0);
    await h.choose(f, "Yes.");
    assert.ok(JSON.stringify(h.shown(f)).includes(MADE), JSON.stringify(h.shown(f)));
    assert.deepEqual([CHAIN, SICKLE, ROD, FLAIL].map((id) => count(f, id)), [0, 0, 0, 1]);
    assert.equal(h.stage(f), 130);
  });
}

test("using a saved quest chain leaves the current chain alone", async (t) => {
  const f = actor(t, [CHAIN, OLD_CHAIN, SICKLE, ROD]);
  await join(f, OLD_CHAIN, SICKLE);
  await h.choose(f, "Yes.");
  assert.deepEqual([CHAIN, OLD_CHAIN, FLAIL].map((id) => count(f, id)), [1, 0, 1]);
});

test("No keeps the parts", async (t) => {
  const f = actor(t, [CHAIN, SICKLE, ROD]);
  await join(f, CHAIN, SICKLE);
  await h.choose(f, "No.");
  assert.deepEqual([CHAIN, SICKLE, ROD, FLAIL].map((id) => count(f, id)), [1, 1, 1, 0]);
  assert.equal(h.stage(f), 125);
});

test("a missing part is named in a box", async (t) => {
  const f = actor(t, [SICKLE, ROD]);
  await join(f, SICKLE, ROD);
  assert.ok(JSON.stringify(h.shown(f)).includes(MISSING), JSON.stringify(h.shown(f)));
  assert.equal(count(f, SICKLE), 1);
});
