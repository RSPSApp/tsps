// Run after `yarn build`: node --test tests/mixology-belt.test.cjs
// The potion on the conveyor belt is seen by everyone up to three map zones from it. rsprox.net recordings: another
// player's hand-in, sent to the recorded player at the levers and beyond (4186, tick 176; 4187, ticks 102 and 123), at
// 1392,9315 (4184, ticks 158, 211 and 216) and at 1398,9313 (4186, tick 112; 4187, ticks 38 and 42). The player who
// hands it in: 4197 (ticks 16 and 134). Normal world 367, revision 238.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const M = require("./mixology-harness.cjs");
const { Shared, PM } = M;

const BELT = { id: 54917, x: 1394, y: 9331 };
const AT_BELT = [1394, 9330];
const AT_LEVERS = [1394, 9322];
const FAR_AWAY = [1394, 9290];
const MMA = 2;

before(M.start);
after(M.stop);

const finished = () => {
  const { Item } = PM.getCoreApi();
  return new Item(Shared.potion(MMA).finished, 1, { [Shared.META.MODIFIER]: Shared.MODIFIER.ALEMBIC });
};
const projectiles = (f) => f.seen.filter((line) => line.includes(" projectile "));

/** The actors stand in for the world's player list; who is near enough stays the plugin's own choice. */
function inWorld(t, ...fs) {
  t.mock.method(PM.getCoreApi().World, "forEachNetworkPlayer", (visit) => fs.forEach((f) => f.online && visit(f.p)));
}

async function handIn(...fs) {
  await M.click(fs[0], BELT);
  M.tick(...fs);
  M.tick(...fs);
}

test("a hand-in: the player at the belt and one at the levers are each sent the same projectile, once", async (t) => {
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const other = M.actor(t, AT_LEVERS);
  inWorld(t, hand, other);
  await handIn(hand, other);
  const graphic = PM.getCoreApi().CacheDefinitions.getSpotanimId("mm_conveor_travel_mma");
  const sent = `1 projectile ${graphic} 1394,9331 1394,9333 heights 120,120 slope 0 progress 0 cycles 10,120`;
  assert.deepEqual(projectiles(hand), [sent]);
  assert.deepEqual(projectiles(other), [sent]);
});

test("the other player is sent no message, sound or resin of the hand-in", async (t) => {
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const other = M.actor(t, AT_LEVERS);
  inWorld(t, hand, other);
  await handIn(hand, other);
  assert.deepEqual(other.seen.filter((line) => /^\d+ (chat|sound|varbit|anim)/.test(line)), []);
});

for (const [where, at, sent] of [
  ["1392,9315, 16 tiles away in the lobby (4184 t158)", [1392, 9315], 1],
  ["1398,9313, 18 tiles away by the refiner (4186 t112, 4187 t38)", [1398, 9313], 1],
  ["the last tile of the third zone south", [1394, 9304], 1],
  ["the first tile of the fourth zone south", [1394, 9303], 0],
  ["the last tile of the third zone east", [1423, 9331], 1],
  ["the first tile of the fourth zone east", [1424, 9331], 0],
]) {
  test(`another player at ${where}: ${sent ? "sent" : "not sent"}`, async (t) => {
    const hand = M.actor(t, AT_BELT, { items: [finished()] });
    const other = M.actor(t, at);
    inWorld(t, hand, other);
    await handIn(hand, other);
    assert.equal(projectiles(hand).length, 1);
    assert.equal(projectiles(other).length, sent);
  });
}

test("another player upstairs, or in an instance of their own, is sent nothing", async (t) => {
  const { Location } = PM.getCoreApi();
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const above = M.actor(t, AT_LEVERS);
  above.p.setLocation(new Location(AT_LEVERS[0], AT_LEVERS[1], 1));
  const instanced = M.actor(t, AT_LEVERS);
  t.mock.method(instanced.p, "getPrivateArea", () => ({}));
  inWorld(t, hand, above, instanced);
  await handIn(hand);
  assert.equal(projectiles(hand).length, 1);
  assert.deepEqual([projectiles(above), projectiles(instanced)], [[], []]);
});

test("a player who has logged out or teleported away before the hand-in is sent nothing", async (t) => {
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const gone = M.actor(t, AT_LEVERS);
  const away = M.actor(t, AT_LEVERS);
  inWorld(t, hand, gone, away);
  M.logout(gone);
  away.p.moveTo(new (PM.getCoreApi().Location)(3222, 3218, 0));
  await handIn(hand, gone, away);
  assert.equal(projectiles(hand).length, 1);
  assert.deepEqual([projectiles(gone), projectiles(away)], [[], []]);
});

test("a player too far away is sent nothing", async (t) => {
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const far = M.actor(t, FAR_AWAY);
  inWorld(t, hand, far);
  await handIn(hand, far);
  assert.equal(projectiles(hand).length, 1);
  assert.deepEqual(projectiles(far), []);
});

test("nothing to hand in: no projectile for anyone", async (t) => {
  const hand = M.actor(t, AT_BELT);
  const other = M.actor(t, AT_LEVERS);
  inWorld(t, hand, other);
  await handIn(hand, other);
  assert.deepEqual([projectiles(hand), projectiles(other)], [[], []]);
});
