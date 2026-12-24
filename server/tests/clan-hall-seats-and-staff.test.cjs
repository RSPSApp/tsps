// Run after `yarn build`: node --test tests/clan-hall-seats-and-staff.test.cjs
//
// A Clan Hall's benches and stools are sat on until the player moves, as a player-owned house's seats are (#10098).
// In a headless world, with real clicks and the real map. No recording shows a clan hall: the poses and seat locs are
// the cache's own.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const Hall = require("../plugins/interface/clans/Hall.Clans");
const Core = require("../plugins/interface/clans/Core.Clans");

const BENCH = "clan_medieval_diningchair", STOOL = "clan_medieval_bar_stool";
const HALL = { minX: 1738, maxX: 1784, minY: 5450, maxY: 5492 };
let clans = 0;

/** Players in one clan's hall. */
async function inHall(t, count = 1) {
  const clan = { key: `seats${++clans}`, name: "Seats", members: [], hall: undefined };
  t.mock.method(Core, "clanOf", () => clan);
  t.mock.method(Core, "memberOf", () => ({ rank: 127 }));
  const visitors = [];
  for (let i = 0; i < count; i++) {
    const s = await scenario(t, { at: [3185, 3470, 0], seed: 3 });
    Hall.enterOwn({ player: s.player });
    s.player.setNeedsPlacement(false);
    visitors.push(s);
  }
  t.after(() => visitors.forEach(({ player }) => player.moveTo(new visitors[0].core.Location(3185, 3470, 0))));
  return visitors;
}

function seatsOf({ core }, name) {
  const id = core.CacheDefinitions.getLocId(name), seats = [];
  for (let x = HALL.minX; x <= HALL.maxX; x++) for (let y = HALL.minY; y <= HALL.maxY; y++) {
    const seat = core.MapObjects.get(id, new core.Location(x, y, 0), null);
    if (seat) seats.push(seat);
  }
  return seats;
}
const tileOf = (at) => [at.getX(), at.getY()];
/** Behind a seat: north of it at rotation 0, turning clockwise. */
const behind = (seat) => tileOf(seat.getLocation().transform(...[[0, 1], [1, 0], [0, -1], [-1, 0]][seat.getFace() & 3]));
function click({ player }, seat) {
  const [x, y] = tileOf(seat.getLocation());
  new ObjectActionPacketListener().executeAction(player, seat.getId(), x, y, 1);
}

for (const [name, count, pose] of [[BENCH, 30, "clan_medieval_diningchair_sitting"], [STOOL, 6, "clan_medieval_barstool_sitting"]]) {
  test(`every ${name} in the hall is sat on from behind, for as long as the player stays`, async (t) => {
    const [s] = await inHall(t);
    const seats = seatsOf(s, name), ready = s.core.CacheDefinitions.getSeqId(pose);
    assert.equal(seats.length, count);
    for (const seat of seats) {
      s.player.moveTo(new s.core.Location(...behind(seat), 0));
      s.player.setNeedsPlacement(false);
      click(s, seat);
      s.ticks(4);
      const where = `${name} at ${tileOf(seat.getLocation())}`;
      assert.deepEqual(tileOf(s.player.getLocation()), tileOf(seat.getLocation()), where);
      assert.equal(s.player.getSkillAnimation(), ready, where);
    }
    s.ticks(100);
    assert.deepEqual(tileOf(s.player.getLocation()), tileOf(seats.at(-1).getLocation()));
    assert.equal(s.player.getSkillAnimation(), ready);
  });
}

test("a seat is walked to, taken for others, and left by walking away", async (t) => {
  const [s, other] = await inHall(t, 2);
  const cache = s.core.CacheDefinitions, bench = seatsOf(s, BENCH)[0], [x, y] = tileOf(bench.getLocation());
  const seen = [];
  t.mock.method(other.player.getPacketSender(), "sendObject", (object) => { if (tileOf(object.getLocation()).join() === `${x},${y}`) seen.push(object.getId()); });
  const said = [];
  t.mock.method(other.player, "sendMessage", (line) => said.push(line));
  click(s, bench);
  s.ticks(40);
  assert.deepEqual(tileOf(s.player.getLocation()), [x, y], "walked across the hall and sat down");
  assert.equal(seen.at(-1), cache.getLocId("clan_medieval_invisible_diningchair"), "the pose draws the bench");
  click(other, bench);
  other.ticks(40);
  assert.ok(said.includes("Someone is already sitting there!"));
  const [awayX, awayY] = behind(bench);
  s.player.getMovementQueue().walkToTile(new s.core.Location(awayX, awayY - 2, 0), () => {});
  s.ticks(8);
  assert.notDeepEqual(tileOf(s.player.getLocation()), [x, y]);
  s.ticks(2);
  assert.notEqual(s.player.getSkillAnimation(), cache.getSeqId("clan_medieval_diningchair_sitting"));
  assert.equal(seen.at(-1), bench.getId(), "the bench is back");
});

test("leaving the hall from a seat ends the pose", async (t) => {
  const [s] = await inHall(t);
  const stool = seatsOf(s, STOOL)[0];
  click(s, stool);
  s.ticks(40);
  assert.deepEqual(tileOf(s.player.getLocation()), tileOf(stool.getLocation()));
  s.player.moveTo(new s.core.Location(3185, 3470, 0));
  s.ticks(3);
  assert.notEqual(s.player.getSkillAnimation(), s.core.CacheDefinitions.getSeqId("clan_medieval_barstool_sitting"));
});
