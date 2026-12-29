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

const INSIDE = [4132, 4791, 2], OUTSIDE = [4131, 4791, 2];
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const open = (f) => h.dispatch(f, { type: "object_option", id: CELL, x: CELL_AT[0], y: CELL_AT[1], clickType: 1 });
const walk = (f, [x, y]) => h.dispatch(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });

test("Silif's cell gate takes the opener across, lets nobody else through and shuts, both ways", async (t) => {
  const first = h.actor(t, { stage: 510, at: OUTSIDE, items: [CELL_KEY] });
  const other = h.actor(t, { stage: 510, at: OUTSIDE });
  await open(first);
  assert.ok(!closed(), "open");
  await walk(other, INSIDE);
  h.ticks(other, 1);
  assert.deepEqual(at(other), OUTSIDE, "the second player stays out while it is open");
  h.ticks(first, 4);
  assert.deepEqual(at(first), INSIDE);
  assert.equal(h.stage(first), 520);
  assert.ok(closed(), "the gate has shut");
  await open(first);
  h.ticks(first, 4);
  assert.deepEqual(at(first), OUTSIDE);
  assert.ok(closed());
});

test("Silif crosses with the player he follows", async (t) => {
  const f = h.actor(t, { stage: 550, at: [4132, 4791, 2] });
  h.PM.emitPlayerMapSquareChange({ player: f.player, previous: new h.core.Location(4090, 4791, 2), location: f.player.getLocation() });
  const line = { player: f.player, npcId: 13524, text: "Very well. I'm right behind you.", step: {}, skip: false };
  h.PM.emitCustomEvent("npc-dialogue:line", line);
  line.after();
  await open(f);
  h.ticks(f, 4);
  const silif = [...h.core.World.getNpcs()].find((n) => n?.getId?.() === 13521 && n.getOwner?.() === f.player);
  assert.ok(silif.getLocation().getX() <= 4131, "not left inside");
});

test("the next player opens the gate for themselves", async (t) => {
  const next = h.actor(t, { stage: 510, at: OUTSIDE, items: [CELL_KEY] });
  await open(next);
  h.ticks(next, 4);
  assert.deepEqual(at(next), INSIDE);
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
