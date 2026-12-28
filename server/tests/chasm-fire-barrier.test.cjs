// Run after `yarn build`: node --test tests/chasm-fire-barrier.test.cjs
// The Chasm of Fire's fire barrier (cof_firewall_active) at 1462,10092, between the black demons and the infernal shale:
// a real player, real clicks, the cache's map and every plugin loaded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");

const FIRE = 56370;
const FLAME = [1462, 10092];
const DEMONS = [1461, 10092], SHALE = [1463, 10092];
const SIGNED = { "yama:contract-signed": true };

before(() => h.setup([[...FLAME]]));
after(() => h.teardown());

function stand(t, at, attributes = SIGNED) {
  const f = h.actor(t, { at: [...at, 0], attributes });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f); // the login's own hold drops clicks
  assert.equal(f.player.busy(), false);
  return f;
}
const click = (f) => f.connection.dispatch([{ type: "object_option", id: FIRE, x: FLAME[0], y: FLAME[1], clickType: 1 }]);
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);

for (const [what, from, to] of [["in from the demons", DEMONS, SHALE], ["back out", SHALE, DEMONS]]) {
  test(`Pass goes ${what}: over the fire the tick after the click, facing it a tick later, unhurt and without a word`, async (t) => {
    const f = stand(t, from), faced = [], ticks = [];
    const hitpoints = f.player.getHitpoints(), said = f.messages.length, played = () => f.animations.filter(({ id }) => id !== 65535).length, animated = played();
    const face = f.player.setPositionToFace.bind(f.player);
    t.mock.method(f.player, "setPositionToFace", (at, ...rest) => { if (at) faced.push([f.tick, at.getX(), at.getY()]); return face(at, ...rest); });
    await click(f);
    const start = f.tick + 1;
    for (let i = 0; i < 5; i++) { h.tick(f); ticks.push(h.at(f)); }
    assert.deepEqual(ticks, [from, to, to, to, to]);
    assert.deepEqual(faced.at(-1), [start + 2, ...FLAME]);
    assert.deepEqual([f.player.getHitpoints(), f.messages.length, played(), f.player.busy()], [hitpoints, said, animated, false]);
  });
}

test("from a walk away, in to the shale and out again", async (t) => {
  const f = stand(t, [1455, 10092]);
  await click(f);
  h.ticks(f, 14);
  assert.deepEqual(h.at(f), SHALE);
  await walk(f, [1464, 10093]);
  h.ticks(f, 6);
  assert.deepEqual(h.at(f), [1464, 10093], "beside the shale rocks at 1464,10094");
  await click(f);
  h.ticks(f, 10);
  assert.deepEqual(h.at(f), DEMONS);
});

test("two clicks on one tick pass once", async (t) => {
  const f = stand(t, DEMONS);
  await click(f);
  await click(f);
  h.ticks(f, 6);
  assert.deepEqual(h.at(f), SHALE);
});

test("the way in needs Yama's contract, the way out does not", async (t) => {
  const outside = stand(t, DEMONS, {});
  await click(outside);
  h.ticks(outside, 6);
  assert.deepEqual([h.at(outside), h.lines(outside).filter((line) => /contract/.test(line)).length], [DEMONS, 1]);
  const inside = stand(t, SHALE, {});
  await click(inside);
  h.ticks(inside, 6);
  assert.deepEqual(h.at(inside), DEMONS);
});
