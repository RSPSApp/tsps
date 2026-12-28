// Run after `yarn build`: node --test tests/chasm-fire-barrier.test.cjs
// The Chasm of Fire's fire barrier (cof_firewall_active) at 1462,10092, between the black demons and the infernal shale:
// a real player, real clicks, the cache's map and every plugin loaded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");
const { Flag } = require("../dist/game/model/Flag");

const FIRE = 56370;
const FLAME = [1462, 10092];
const DEMONS = [1461, 10092], SHALE = [1463, 10092];
const SHARK = 385, EATING = 829, PUNCH = 422;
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
/** The ticks on which the client is sent a new facing, as [tick, x, y]: read before each tick's flags are cleared. */
function facings(t, f) {
  const sent = [], reset = f.player.resetUpdating.bind(f.player);
  t.mock.method(f.player, "resetUpdating", () => {
    const at = f.player.getPositionToFace();
    if (f.player.getUpdateFlag().flagged(Flag.FACE_POSITION) && at) sent.push([f.tick, at.getX(), at.getY()]);
    return reset();
  });
  return sent;
}
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);

for (const [what, from, to] of [["in from the demons", DEMONS, SHALE], ["back out", SHALE, DEMONS]]) {
  test(`Pass goes ${what}: over the fire at once from beside it, facing it a tick later, unhurt and without a word`, async (t) => {
    const f = stand(t, from), faced = facings(t, f), ticks = [];
    const hitpoints = f.player.getHitpoints(), said = f.messages.length, played = () => f.animations.filter(({ id }) => id !== 65535).length, animated = played();
    await click(f);
    const start = f.tick + 1;
    for (let i = 0; i < 5; i++) { h.tick(f); ticks.push(h.at(f)); }
    assert.deepEqual(ticks, [to, to, to, to, to]);
    assert.deepEqual(faced.at(-1), [start + 1, ...FLAME]);
    assert.deepEqual([f.player.getHitpoints(), f.messages.length, played(), f.player.busy()], [hitpoints, said, animated, false]);
  });
}

// Recorded on the way in (243/960003 t63-t65): beside the fire one tick, across it the next.
for (const [what, from, beside, to] of [["in from the demons", [1460, 10092], DEMONS, SHALE], ["back out", [1464, 10092], SHALE, DEMONS]]) {
  test(`Pass after a walk goes ${what} the tick after arriving beside the fire`, async (t) => {
    const f = stand(t, from), ticks = [];
    await click(f);
    for (let i = 0; i < 4; i++) { h.turn(f); ticks.push(h.at(f)); }
    assert.deepEqual(ticks, [beside, to, to, to]);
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

test("the step over the fire is sent as a walk, both ways", async (t) => {
  for (const [from, to] of [[DEMONS, SHALE], [SHALE, DEMONS]]) {
    const f = stand(t, from), sent = [];
    const traverse = f.player.setTemporaryMovementType.bind(f.player);
    t.mock.method(f.player, "setTemporaryMovementType", (type) => { sent.push([h.at(f), type]); return traverse(type); });
    await click(f);
    h.ticks(f, 4);
    assert.deepEqual(sent, [[to, 1]]); // 1 is a walk: two tiles without it are a run
  }
});

test("two clicks on one tick pass once", async (t) => {
  const f = stand(t, DEMONS);
  await click(f);
  await click(f);
  h.ticks(f, 6);
  assert.deepEqual(h.at(f), SHALE);
});

for (const [what, from, to, beyond] of [["in", DEMONS, SHALE, [1464, 10092]], ["out", SHALE, DEMONS, [1460, 10092]]]) {
  test(`${what}: a second Pass read a tick after the crossing does not return, and one read a tick later does`, async (t) => {
    const f = stand(t, from);
    await click(f);
    h.turn(f);
    assert.deepEqual(h.at(f), to);
    await click(f);
    for (let i = 0; i < 6; i++) { h.turn(f); assert.deepEqual(h.at(f), to, `tick ${i + 1}`); }
    const again = stand(t, from);
    await click(again);
    h.turn(again);
    h.turn(again);
    await click(again);
    h.turn(again);
    assert.deepEqual(h.at(again), from);
  });

  test(`${what}: eating read a tick after the crossing is not cut off`, async (t) => {
    const f = stand(t, from);
    f.player.getInventory().add(new h.core.Item(SHARK, 1), false);
    const sent = h.animationsSent(t, f, [...beyond, 0]);
    await click(f);
    h.turn(f);
    await h.eat(f, SHARK);
    for (let i = 0; i < 6; i++) h.turn(f);
    assert.deepEqual(h.at(f), to);
    assert.equal(f.player.getInventory().getAmount(SHARK), 0);
    const eaten = [[f.tick - 5, EATING]];
    assert.deepEqual(sent, { player: eaten, onlooker: eaten });
  });

  test(`${what}: nor is a swing read a tick after the crossing`, async (t) => {
    const f = stand(t, from), sent = h.animationsSent(t, f, [...beyond, 0]);
    const goblin = h.spawn(f, h.core.NpcIdentifiers.GOBLIN, [...beyond, 0]);
    await click(f);
    h.turn(f);
    await f.connection.dispatch([{ type: "npc_option", index: goblin.getIndex(), clickType: goblin.getCurrentDefinition(f.player).getActions().indexOf("Attack") + 1 }]);
    for (let i = 0; i < 3; i++) h.turn(f); // short of a second swing
    assert.deepEqual(h.at(f), to);
    const swung = [[f.tick - 2, PUNCH]];
    assert.deepEqual(sent, { player: swung, onlooker: swung });
  });

  test(`${what}: a walk click counts from two ticks after the crossing`, async (t) => {
    const f = stand(t, from);
    await click(f);
    h.turn(f);
    await walk(f, beyond);
    h.turn(f);
    assert.deepEqual(h.at(f), to);
    await walk(f, beyond);
    h.turn(f);
    assert.deepEqual(h.at(f), beyond);
  });
}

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
