// node --test tests/mourner-torture-chamber-door.test.cjs   (after yarn build)
// Mourning's End Part I: the torture chamber's north door requires the tarnished key only on entry.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "mournings_end_part_i";
const TARNISHED_KEY = 6083;
const DOOR = [8788, [2037, 4633]], IN = [2037, 4633], OUT = [2037, 4634], CORRIDOR = [2040, 4636, 0], RACK_SIDE = [2036, 4631, 0];

before(() => h.setup([[2037, 4633]], { definitions: true }));
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

test("a banked tarnished key leaves the door locked from the corridor", async (t) => {
  const f = h.actor(t, { stage: 6, at: CORRIDOR });
  f.player.getBank(0).setItem(0, new h.core.Item(TARNISHED_KEY, 1));
  await h.clickObject(f, ...DOOR);
  assert.deepEqual(at(f), OUT);
  assert.ok(f.messages.some(({ text }) => text === "The door is locked."));
});

test("a recruited player enters with the tarnished key and keeps it", async (t) => {
  const f = h.actor(t, { stage: 6, at: CORRIDOR, items: [TARNISHED_KEY] });
  await h.clickObject(f, ...DOOR);
  assert.deepEqual(at(f), IN);
  assert.equal(f.player.getInventory().getAmount(TARNISHED_KEY), 1);
});

test("a player can leave from the rack without the key", async (t) => {
  const f = h.actor(t, { stage: 6, at: RACK_SIDE });
  await h.clickObject(f, ...DOOR);
  assert.deepEqual(at(f), OUT);
});

test("the door lets out a player already standing at it", async (t) => {
  const f = h.actor(t, { stage: 6, at: [...IN, 0] });
  await h.clickObject(f, ...DOOR);
  assert.deepEqual(at(f), OUT);
});
