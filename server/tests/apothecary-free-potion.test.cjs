// Run after `yarn build`: node --test tests/apothecary-free-potion.test.cjs
// The Varrock Apothecary gives a free potion "roughly half the time" (Wiki, Potion (Apothecary) 15397093). The lines other
// than the refusal, and the roll before the look for a carried potion, are Lost City's. Real packets and plugins.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const APOTHECARY = { id: 5036, at: [3195, 3404, 0] };
const POTION = 195, SPADE = 952;
const ASK = "Have you got any good potions to give away?";
const REFUSES = "Apothecary: Sorry, charity is not my strong point. Do you need anything else?";
let core;

before(async () => {
  await h.setup([APOTHECARY.at]);
  core = h.core;
});
after(() => h.teardown());

function actor(t, items = []) {
  const [x, y, z] = APOTHECARY.at;
  const f = h.actor(t, { at: [x + 1, y, z], done: [], items });
  f.npc = h.spawn(f, APOTHECARY.id, APOTHECARY.at);
  return f;
}
const carried = (f) => f.player.getInventory().getAmount(POTION);

/** Asks for a free potion with the die showing `roll`; his answer and the menu after it. */
async function ask(t, f, roll) {
  const menu = (await h.converse(f, () => h.talk(f, f.npc))).at(-1);
  await h.choose(f, "Talk about something else.");
  const random = t.mock.method(Math, "random", () => roll);
  await h.choose(f, ASK);
  random.mock.restore();
  const [answer, next] = (await h.converse(f, () => h.continueLine(f))).slice(-2);
  assert.equal(next, menu, "his first menu again");
  return answer;
}

test("half the time he gives a potion, otherwise he refuses", async (t) => {
  const lucky = actor(t);
  assert.equal(await ask(t, lucky, 0.49), "Apothecary: Ok then. Try this potion.");
  assert.equal(carried(lucky), 1);
  const unlucky = actor(t);
  assert.equal(await ask(t, unlucky, 0.5), REFUSES);
  assert.equal(carried(unlucky), 0);
});

test("a player who carries one gets no second, and he rolls before he looks", async (t) => {
  const lucky = actor(t, [POTION]);
  assert.equal(await ask(t, lucky, 0), "Apothecary: Only that spot cream. Hope you enjoy it.");
  assert.equal(carried(lucky), 1);
  const unlucky = actor(t, [POTION]);
  assert.equal(await ask(t, unlucky, 0.9), REFUSES);
  assert.equal(carried(unlucky), 1);
});

test("with a full inventory the potion lands under the player", async (t) => {
  const f = actor(t, Array(28).fill(SPADE));
  const dropped = [];
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (player, item, location) => { dropped.push([player === f.player, item.getId(), location.getX(), location.getY()]); });
  t.mock.method(core.ItemOnGroundManager, "registers", (player, item) => { dropped.push([player === f.player, item.getId(), player.getLocation().getX(), player.getLocation().getY()]); });
  assert.equal(await ask(t, f, 0), "Apothecary: Ok then. Try this potion.");
  assert.equal(carried(f), 0);
  assert.deepEqual(dropped, [[true, POTION, f.player.getLocation().getX(), f.player.getLocation().getY()]]);
});
