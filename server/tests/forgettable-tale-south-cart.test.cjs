// Run after `yarn build`: node --test tests/forgettable-tale-south-cart.test.cjs
//
// Once the boarding is off the closed tunnel, the southern cart of Keldagrim's station rides into it (rsprox.com
// 3038ef54154c46ea9989051591be23bb: the Ride at tick 6275, onto the cart 6278, the tunnel 6293, the screen back 6305,
// the player's first words 6308).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CART = 7028;
const SOUTH = [2919, 10164];
const LANDING = [1863, 4956, 1]; // recorded at ticks 6302-6305
const INNER_CART = 8924;
const REGION_STATUS = 837;
const STORY_HEARD = 10;
const TUNNEL_ENTERED = 13;
const LIBRARY_SEARCHED = 15;
const WITNESSED = 16;
const BOARDING = "quest.forgettable_tale.boarding";

before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[2924, 10165], [1861, 4955]]);
});
after(() => h.teardown());

const xyz = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const ride = (f, [x, y] = SOUTH) => h.PM.emitObjectInteraction({
  player: f.player, objectId: CART, object: new h.core.GameObject(CART, new h.core.Location(x, y, 0), 10, 0, null),
  location: { x, y, z: 0 }, clickType: 1, handled: false,
});
const onBoard = (t, { stage = STORY_HEARD, open = true, puzzle = 0 } = {}) =>
  h.actor(t, { at: [2919, 10165, 0], stage, done: ["giant_dwarf"], attributes: { ...(open ? { [BOARDING]: true } : {}), "quest.forgettable_tale.puzzle": puzzle } });

test("the southern cart rides into the tunnel once its boarding is off", async (t) => {
  const f = onBoard(t);
  ride(f);
  assert.deepEqual(xyz(f), [2919, 10164, 0], "onto the cart");
  h.ticks(f, 14);
  assert.equal(h.stage(f), STORY_HEARD, "still on the way");
  const glide = f.player.getForceMovement();
  assert.deepEqual([glide.getStart().getX() + glide.getEnd().getX(), glide.getStart().getY() + glide.getEnd().getY()], [2926, 10158], "round the bend into the tunnel's mouth");
  h.ticks(f, 1);
  assert.equal(h.stage(f), TUNNEL_ENTERED);
  assert.deepEqual(xyz(f), LANDING);
  assert.equal(f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === REGION_STATUS)?.args[1], 1);
  assert.ok(!h.shown(f), "nothing is said while the screen is black");
  h.ticks(f, 15);
  assert.ok(h.shown(f), "the tunnel's first words, 30 ticks after boarding");
});

test("with the boarding up, or before the dwarf's story, the tunnel is inaccessible", (t) => {
  for (const f of [onBoard(t, { open: false }), onBoard(t, { stage: STORY_HEARD - 1 })]) {
    ride(f);
    h.ticks(f, 20);
    assert.ok(f.messages.some(({ text }) => text === "That tunnel is inaccessible."), JSON.stringify(f.messages));
    assert.deepEqual(xyz(f), [2919, 10165, 0]);
  }
});

test("a player who left the tunnel rides back to where they were in it", (t) => {
  // A save from before the junction puzzle: 1 Room 1's stones found, 3 past Room 1.
  for (const [stage, puzzle, room, at] of [[TUNNEL_ENTERED, 1, 1, LANDING], [TUNNEL_ENTERED + 1, 3, 2, [1888, 4982, 2]]]) {
    const f = onBoard(t, { stage, puzzle });
    ride(f);
    h.ticks(f, 31);
    assert.deepEqual(xyz(f), at);
    assert.equal(h.stage(f), stage);
    assert.equal(f.player.getAttribute("quest.forgettable_tale.tunnel-room"), room, "what they had done there is kept");
  }
});

test("a player who left the last conversation before its end rides back in and has it again, once", async (t) => {
  const ROOM = "quest.forgettable_tale.tunnel-room";
  const f = onBoard(t, { stage: LIBRARY_SEARCHED, puzzle: 6 });
  const inner = () => {
    f.player.moveTo(new h.core.Location(1861, 4955, 1));
    return h.PM.emitObjectInteraction({
      player: f.player, objectId: INNER_CART, object: new h.core.GameObject(INNER_CART, new h.core.Location(1861, 4956, 1), 10, 0, null),
      definition: { getActions: () => ["Ride", "Return"], getName: () => "Train cart" }, location: { x: 1861, y: 4956, z: 1 }, clickType: 1, handled: false,
    });
  };
  inner();
  assert.match(h.shown(f)?.text ?? "", /There's the Red Axe director again!/);
  f.player.getDialogueManager().reset();
  assert.deepEqual([h.stage(f), f.player.getAttribute(ROOM)], [LIBRARY_SEARCHED, 6], "past the last chasm");
  f.player.moveTo(new h.core.Location(2919, 10165, 0));
  ride(f);
  h.ticks(f, 31);
  assert.deepEqual(xyz(f), LANDING);
  const said = await h.converse(f, inner);
  assert.match(said[0], /How did the experiment go\?/, "from its start (the opening line was the last one said, so it is not listed twice)");
  assert.equal(h.stage(f), WITNESSED, JSON.stringify(said));
  assert.deepEqual(xyz(f), [2922, 10161, 0], "back at the tunnel's mouth");
  const again = await h.converse(f, inner);
  assert.ok(!again.some((line) => line.includes("There's the Red Axe director again!")), JSON.stringify(again));
});

test("a player who logs out on the way is saved inside the tunnel with the quest moved on", (t) => {
  const f = onBoard(t);
  ride(f);
  h.ticks(f, 5);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), TUNNEL_ENTERED);
  assert.deepEqual(xyz(f), LANDING);
});
