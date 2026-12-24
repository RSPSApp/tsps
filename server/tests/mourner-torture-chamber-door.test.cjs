// node --test tests/mourner-torture-chamber-door.test.cjs   (after yarn build)
// Mourning's End Part I: the torture chamber's door (8788 at 2037,4633) is in the room's north wall. Open lets a recruited
// player in and out again; it used to step them sideways inside the room, with no way out but a teleport.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "mournings_end_part_i";
const DOOR = [8788, [2037, 4633]], IN = [2037, 4633], OUT = [2037, 4634], CORRIDOR = [2040, 4636, 0], RACK_SIDE = [2036, 4631, 0];

before(() => h.setup([[2037, 4633]], { definitions: true }));
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

test("a recruited player opens the door from the corridor and from the chamber", async (t) => {
  const f = h.actor(t, { stage: 6, at: CORRIDOR });
  await h.clickObject(f, ...DOOR);
  assert.deepEqual(at(f), IN);
  f.player.moveTo(new h.core.Location(...RACK_SIDE));
  h.ticks(f, 2);
  await h.clickObject(f, ...DOOR);
  assert.deepEqual(at(f), OUT);
});

test("the door lets out a player already standing at it", async (t) => {
  const f = h.actor(t, { stage: 6, at: [...IN, 0] });
  await h.clickObject(f, ...DOOR);
  assert.deepEqual(at(f), OUT);
});