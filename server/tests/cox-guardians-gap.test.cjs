// Run after `yarn build`: node --test tests/cox-guardians-gap.test.cjs
// The Guardians' gap in a real raid, for every version and turn of the room: a raider walks in from the room's entrance
// to the gap's far row and is thrown back to the near row; with both guardians down the way on opens. Versions 1 and 2
// had the far row and its blockers on the entrance's side (rsprox 234/00820, 234/03282, 235/03389, 239/930011, 239/930012).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let core;
let Raid;
let Parties;
let Layout;
let Shared;

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
  Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  Layout = require("../plugins/minigames/cox/Layout.ChambersOfXeric");
  Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
});
after(() => h.teardown());

/** By version, on the cache's map: the room's way in, the gap's near and far rows and the tiles past it. */
const ROOMS = [
  { entrance: [3280, 5248], near: [[3277, 5267], [3277, 5268]], far: [[3276, 5267], [3276, 5268]], past: [[3275, 5267], [3275, 5268]] },
  { entrance: [3312, 5248], near: [[3310, 5271], [3311, 5271]], far: [[3310, 5272], [3311, 5272]], past: [[3310, 5273], [3311, 5273]] },
  { entrance: [3344, 5248], near: [[3344, 5271], [3344, 5270]], far: [[3345, 5271], [3345, 5270]], past: [[3346, 5271], [3346, 5270]] },
];
const TURNS = ["NORTH", "EAST", "SOUTH", "WEST"];
const SWEEP_SOUND = 2524;

const xy = (tile) => [tile.getX(), tile.getY()];

/** A raider in a started raid whose Guardians' room is this version, entered heading `turn`. */
function startRaid(t, version, turn) {
  let layout;
  let chunk;
  while (!chunk) {
    layout = Layout.normalLayout();
    chunk = layout.floors.flat().find((each) => each.room === "GUARDIANS");
  }
  Object.assign(chunk, { variant: version, entry: turn });
  const f = h.actor(t, { at: [1234, 3566, 0], done: [] });
  const { player } = f;
  for (const name of ["HITPOINTS", "DEFENCE"]) player.getSkillManager().setMaxLevels(core.Skill[name], 99, false).setCurrentLevel(core.Skill[name], 99, false);
  const party = new Parties.Party(player, { key: player.getUsername() });
  const raid = new Raid.Raid(party);
  party.raid = raid;
  const picked = t.mock.method(Layout, "forPool", () => layout);
  raid.build();
  picked.mock.restore();
  raid.players.add(player);
  player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(player);
  raid.start();
  t.after(() => raid.destroy());
  const room = raid.rooms.find((each) => each.key === "GUARDIANS");
  const tiles = Object.fromEntries(["near", "far", "past"].map((row) => [row, ROOMS[version][row].map(([x, y]) => room.tile(x, y))]));
  return { f, player, raid, room, tiles };
}

/** Walks for up to `limit` ticks, until `done`. */
function walk({ f, player }, tile, done, limit = 60) {
  player.setNeedsPlacement(false);
  core.PathFinder.calculateWalkRoute(player, tile.getX(), tile.getY());
  for (let i = 0; i < limit && !done(); i++) h.tick(f);
  return done();
}

for (const version of [0, 1, 2]) {
  for (const turn of TURNS) {
    test(`version ${version} heading ${turn}: the raider reaches the far row and is thrown back to the near row`, (t) => {
      t.mock.method(Math, "random", () => 0); // the guardians hit 0s
      const raider = startRaid(t, version, turn);
      const { f, player, raid, room, tiles } = raider;
      player.moveTo(room.tile(...ROOMS[version].entrance));
      const sounds = [];
      const areaSound = Shared.areaSound;
      t.mock.method(Shared, "areaSound", (players, id, tile, ...rest) => {
        if (id === SWEEP_SOUND) sounds.push(xy(tile));
        return areaSound(players, id, tile, ...rest);
      });
      const points = raid.pointsOf(player);
      const at = version % 2; // either tile of the row

      assert.ok(walk(raider, tiles.far[at], () => sounds.length > 0), `stopped at ${xy(player.getLocation())}, the far row is ${xy(tiles.far[at])}`);
      h.ticks(f, 2);
      assert.deepEqual(xy(player.getLocation()), xy(tiles.near[at]), "thrown a tile back, the way they came");
      assert.equal(raid.pointsOf(player) - points, 76, "38 points from each");
      assert.deepEqual(sounds.map(String).sort(), tiles.far.map((tile) => String(xy(tile))).sort(), "each sweep sounds on the far row beside its guardian");

      h.ticks(f, 4);
      assert.equal(sounds.length, 2, "the near row is safe");

      // Both down: the seeds land on the far row, one lot beside each, and the way on opens.
      const seeds = [];
      t.mock.method(core.ItemOnGroundManager, "registerLocation", (_owner, _item, tile) => { seeds.push(String(xy(tile))); });
      for (const guardian of room.guardians) room.beforeNpcDeath(guardian);
      h.ticks(f, 2);
      assert.deepEqual([...new Set(seeds)].sort(), tiles.far.map((tile) => String(xy(tile))).sort());
      h.ticks(f, 4);
      assert.ok(walk(raider, tiles.past[at], () => player.getLocation().equals(tiles.past[at])), `the gap is open; stopped at ${xy(player.getLocation())}`);
    });
  }
}
