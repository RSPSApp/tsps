// Run after `yarn build`: node --test tests/wgs-stuck-states.test.cjs
// While Guthix Sleeps: nothing is left in a state a player can't go on from. Silif's cell gate (53443) shuts again after
// the player before has opened it, and a lost teleorb or enriched snapdragon seed is given again (the items' own destroy
// text on the OSRS Wiki names Akrisae and Betty).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "while_guthix_sleeps";
const CELL = 53443, CELL_AT = [4132, 4791], CELL_KEY = 29534;
const AKRISAE = 13543, BETTY = 5905, TELEORB = 29536, ENRICHED_SEED = 29538;
const SEED_ON_COUNTER = "while-guthix-sleeps:seed-on-counter";

before(() => h.setup([[2972, 3341], [3012, 3258], [4132, 4791]], { definitions: true }));
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
const closed = () => !!h.core.MapObjects.get(CELL, new h.core.Location(...CELL_AT, 2), null);

test("Silif's cell gate shuts again, so the next player can open it", async (t) => {
  const first = h.actor(t, { stage: 510, at: [4131, 4791, 2], items: [CELL_KEY] });
  await h.clickObject(first, CELL, CELL_AT);
  assert.equal(h.stage(first), 520);
  h.ticks(first, 10);
  assert.ok(closed(), "the gate has shut");
  const next = h.actor(t, { stage: 510, at: [4131, 4791, 2], items: [CELL_KEY] });
  await h.clickObject(next, CELL, CELL_AT);
  assert.equal(h.stage(next), 520);
});

const askAkrisae = (f) => h.converse(f, () => h.talk(f, h.spawn(f, AKRISAE, [2972, 3342, 0])));

test("Akrisae gives a lost teleorb again", async (t) => {
  const f = h.actor(t, { stage: 230, at: [2972, 3341, 0] });
  await askAkrisae(f);
  assert.equal(amount(f, TELEORB), 1);
});

test("Akrisae gives no second teleorb to a player who has one, carried or banked", async (t) => {
  const carried = h.actor(t, { stage: 230, at: [2972, 3341, 0], items: [TELEORB] });
  await askAkrisae(carried);
  assert.equal(amount(carried, TELEORB), 1);
  const banked = h.actor(t, { stage: 230, at: [2972, 3341, 0] });
  banked.player.getBanks()[0] ??= new h.core.Bank(banked.player);
  banked.player.getBanks()[0].add(new h.core.Item(TELEORB, 1), false);
  await askAkrisae(banked);
  assert.equal(amount(banked, TELEORB), 0);
});

const askBetty = (f) => h.converse(f, () => h.talk(f, h.spawn(f, BETTY, [3013, 3259, 0])));

test("Betty gives a lost enriched snapdragon seed again", async (t) => {
  const f = h.actor(t, { stage: 270, at: [3013, 3258, 0], attributes: { [SEED_ON_COUNTER]: 3 } });
  await askBetty(f);
  assert.equal(amount(f, ENRICHED_SEED), 1);
  await askBetty(f);
  assert.equal(amount(f, ENRICHED_SEED), 1, "only the one");
});
