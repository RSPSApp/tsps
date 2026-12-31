// Run after `yarn build`: node --test tests/toa-baba-rock.test.cjs
// Ba-Ba's rock in a raid of three: cover keeps the whole of it off whoever stands behind it, and takes nothing off a raider
// beside them (rsprox.net 1852 ticks 28034 and 28238, 1838 tick 1532: all of it, 3 of 3). And the rounding of a hit's maximum.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const h = require("./helpers/tombs-raid.cjs")("toa-baba-rock");
const { fight, stand, ticks, heal, FULL } = h;

/** A raid of three in her fight, who does nothing of her own, with a pile of rubble in the room. */
async function rubble(t) {
  const { room, party } = await fight(t, 3, "APMEKEN_BOSS");
  room.attack = () => [];
  room.takeTarget = () => {};
  room.checkThresholds = () => {};
  room.spawnBaboons = () => 1;
  const spots = () => party.forEach((client, i) => stand(client, { x: 3798 + i, y: 5404 }));
  spots();
  ticks(8);
  if (!room.rubble.some(Boolean)) { room.dropRubble(); ticks(8); }
  const pile = room.rubble.find(Boolean);
  // The only cover in the room.
  room.rubble = room.rubble.map((rubble) => (rubble === pile ? pile : null));
  room.sarcophagi = [];
  room.baboons = [];
  const [x, y] = [pile.getLocation().getX(), pile.getLocation().getY()];
  const up = y < 5408 ? 1 : -1;
  return { room, party, pile, x: x + 1, edge: up > 0 ? y + pile.getSize() : y - 1, up };
}

/** What the rock takes off each of them where they stand. */
function rock({ room, party, pile }, spots) {
  pile.setHitpoints(30);
  party.forEach((client, i) => stand(client, { x: spots[i][0], y: spots[i][1] }));
  ticks(1);
  room.state.rockDue = 0;
  room.state.fallAt = 0;
  room.throwRock(party.map(({ player }) => player));
  ticks(6);
  heal(party);
  ticks(1); // the tick it lands on
  return party.map(({ player }) => FULL - player.getHitpoints());
}

test("a raider behind the rubble takes nothing, and the one beside them all of it", async (t) => {
  const world = await rubble(t);
  const { x, edge, up } = world;
  const FAR = [3799, 5404];
  const apart = rock(world, [[x, edge], [x, edge + 3 * up], FAR]);
  assert.equal(apart[0], 0, "cover takes the whole rock");
  assert.ok(apart[1] > 20 && apart[1] === apart[2], `${apart}`);
  assert.deepEqual(rock(world, [[x, edge], [x, edge + up], FAR]), apart, "straight behind them");
  assert.deepEqual(rock(world, [[x, edge], [x + 1, edge + up], FAR]), apart, "and diagonal to them");
});

test("two without cover, side by side, share it", async (t) => {
  const world = await rubble(t);
  const { x, edge, up } = world;
  const [one, two, far] = rock(world, [[x, edge + 3 * up], [x + 1, edge + 3 * up], [3799, 5404]]);
  assert.deepEqual([one, two], [Math.floor(far / 2), Math.floor(far / 2)]);
});

test("a maximum that comes out whole is not one too low", async (t) => {
  const { raid, room } = await fight(t, 1, "APMEKEN_BOSS");
  let level = 0;
  Object.defineProperty(raid.settings, "raidLevel", { get: () => level, configurable: true });
  const low = [];
  for (level = 0; level <= 600; level += 5) {
    for (let path = 0; path <= 6; path++) {
      raid.pathLevels = raid.pathLevels.map(() => path);
      // The same in whole numbers: 1 + 0.004 a raid level + 0.08 for the first path level and 0.05 for each more, 2.5 at most.
      const thousandths = Math.min(2500, 1000 + 4 * level + (path > 0 ? 80 + 50 * (path - 1) : 0));
      for (let base = 1; base <= 40; base++) {
        if (room.maxHit(base) !== Math.floor((base * thousandths) / 1000)) low.push([base, level, path]);
      }
    }
  }
  assert.deepEqual(low, []);
});
