// Run after `yarn build`: node --test tests/disguised-monsters-wake.test.cjs
//
// Monsters disguised as scenery, woken by real players on the server's own spawn tiles, with every plugin loaded.
// Many are 2x2, and a player beside any of their tiles wakes them (rsprox.com df15d3caf24548d79667eb169be46905, revision 243:
// Giant Rock Crabs woken from the east at ticks 2345 and 2352). The rock lobsters' whole approach is from ticks 1944-2241 there.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { families, wakeRange, crabAwakeTicks } = require("../data/definitions/dormant-npcs.json");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const ROCK = 5945;
const ROCK_LOBSTER = 5944;
const SPRING_UP = 2861;
const approached = families.filter((family) => family.trigger === "approach");

let core;
before(async () => {
  // Their sizes, ranges and animations, loaded before the plugins start, as the server does.
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  ({ core } = await world.start());
});
after(world.stop);

/** The monster of a spawn row on its own tile, as the server's spawn list places it. */
function place(t, row) {
  core.RegionManager.loadMapFiles(row.x, row.y);
  const npc = core.NPC.create(row.id, new core.Location(row.x, row.y, row.level ?? 0));
  npc.getMovementCoordinator().setRadius(row.wanderRadius ?? 0);
  core.World.getAddNPCQueue().push(npc);
  world.tick();
  t.after(() => core.World.getRemoveNPCQueue().push(npc));
  return npc;
}

/** The player stands on this tile when the next tick starts, as on live at the end of the tick before. */
const stand = (player, x, y, z = 0) => player.moveTo(new core.Location(x, y, z));
/** A player who comes from Lumbridge to this tile. */
function arrive(t, x, y, z = 0) {
  const player = world.player(t, [3222, 3218, 0]);
  stand(player, x, y, z);
  return player;
}

const open = (x, y, z) => !core.RegionManager.blocked(new core.Location(x, y, z), null);

/** The open tiles round a monster of `size` at the row's tile, with the side each is on: "E", "NW" and so on. */
function ringOf({ x: left, y: bottom, level = 0 }, size) {
  const ring = [];
  for (let x = left - 1; x <= left + size; x++) {
    for (let y = bottom - 1; y <= bottom + size; y++) {
      const side = `${y < bottom ? "S" : y >= bottom + size ? "N" : ""}${x < left ? "W" : x >= left + size ? "E" : ""}`;
      if (side && open(x, y, level)) ring.push([side, x, y, level]);
    }
  }
  return ring;
}

for (const family of approached) {
  for (const id of family.dormant) {
    const rows = SPAWNS.filter((row) => row.id === id);
    if (rows.length === 0) continue;
    test(`${family.name} (${id}): a player beside it wakes it from every side`, (t) => {
      const size = core.NpcDefinition.forId(id).getSize();
      const player = world.player(t, [3222, 3218, 0]);
      const sides = new Set();
      for (const row of rows) {
        core.RegionManager.loadMapFiles(row.x, row.y);
        for (const [side, x, y, z] of ringOf(row, size)) {
          if (sides.has(side)) continue;
          sides.add(side);
          player.moveTo(new core.Location(3222, 3218, 0));
          const npc = place(t, row);
          world.tick(3);
          assert.equal(npc.getId(), id, "scenery while nobody is near");
          player.moveTo(new core.Location(x, y, z));
          world.tick(2);
          assert.equal(npc.getId(), family.awake[id], `woken from the ${side}, ${x},${y},${z}`);
          core.World.getRemoveNPCQueue().push(npc);
          world.tick();
        }
      }
      assert.equal(sides.size, 8, `all eight sides tried: ${[...sides]}`);
    });
  }
}

test("a crab on the edge of a map square wakes for a player in the next one", (t) => {
  const asleep = [];
  for (const [id, x, y, north] of [[5936, 2281, 2815, true], [5936, 2089, 5887, true], [7207, 1815, 3456, false], [8299, 3593, 3455, true]]) {
    const row = SPAWNS.find((each) => each.id === id && each.x === x && each.y === y);
    core.RegionManager.loadMapFiles(x, y);
    const side = north ? y + 1 : y - 1;
    const tiles = [x - 1, x, x + 1].filter((tileX) => open(tileX, side, 0));
    assert.ok(tiles.length > 0);
    for (const tileX of tiles) {
      const crab = place(t, row);
      const player = arrive(t, tileX, side);
      if (!world.until(() => crab.getId() !== id, 4)) asleep.push([id, tileX, side]);
      stand(player, 3222, 3218);
      core.World.getRemoveNPCQueue().push(crab);
      world.tick(2);
    }
  }
  assert.deepEqual(asleep, []);
});

/** Awake crabs of these spawn tiles, at their players' throats. */
const attacking = (crabs, player) => crabs.map((crab) => crab.getCombat().getTarget() === player);
const crabAt = (x, y) => SPAWNS.find((row) => row.x === x && row.y === y && [5936, 7207].includes(row.id));

// rsprox.com, revision 243, normal worlds, Crabclaw Isle (docs/dormant-npcs.md): c5553d7c531a44b29d4c052079b6852b ticks 833-836
// for the whole sequence, 0bc3f0c4e7c74019b82bf0ee87fa653b ticks 791-798 for a crab that ignores the player beside it.
test("sand crabs that lost a level 126 ignore them, go home 320 ticks after waking and wake for them again (issue #12127)", (t) => {
  const tiles = [[1764, 3468], [1766, 3467], [1766, 3468], [1766, 3469]];
  const crabs = tiles.map(([x, y]) => place(t, crabAt(x, y)));
  const player = arrive(t, 1765, 3468);
  assert.equal(player.getSkillManager().getCombatLevel(), 126, "over twice a crab's level");
  const unhurt = () => { player.setHitpoints(99); };
  const awakeNow = () => crabs.map((crab) => [5935, 7206].includes(crab.getId()));
  assert.ok(world.until(() => awakeNow().every(Boolean), 3));
  let age = 0;
  const tickTo = (end) => { world.tick(end - age, unhurt); age = end; };
  tickTo(6);
  assert.ok(core.AreaManager.inMulti(player));
  assert.deepEqual(attacking(crabs, player), [true, true, true, true]);

  stand(player, 1766, 3498);
  tickTo(12);
  stand(player, 1765, 3468);
  tickTo(crabAwakeTicks - 1);
  assert.deepEqual(attacking(crabs, player), [false, false, false, false], "lost, and not attacked again");
  assert.deepEqual(awakeNow(), [true, true, true, true]);
  tickTo(crabAwakeTicks);
  assert.deepEqual(awakeNow(), [false, false, false, false], "scenery again");
  assert.deepEqual(crabs.map((crab) => [crab.getLocation().getX(), crab.getLocation().getY()]), tiles);
  tickTo(crabAwakeTicks + 1);
  assert.deepEqual(awakeNow(), [true, true, true, true], "awake the next tick");
  tickTo(crabAwakeTicks + 6);
  assert.deepEqual(attacking(crabs, player), [true, true, true, true]);
});

test("a sand crab goes home in the middle of a fight too, and nothing on its way still hits it", (t) => {
  const crab = place(t, crabAt(1766, 3468));
  const player = arrive(t, 1765, 3468);
  assert.ok(world.until(() => crab.getId() !== 5936 && crab.getId() !== 7207, 3));
  const fight = () => { player.setHitpoints(99); crab.setHitpoints(60); if (player.getCombat().getTarget() !== crab) player.getCombat().attack(crab); };
  world.tick(5, fight);
  // Two tiles off, so the crab has left its place.
  stand(player, 1763, 3468);
  world.tick(crabAwakeTicks - 6, fight);
  assert.equal(crab.getCombat().getTarget(), player, "fighting until the last tick");
  assert.notEqual(crab.getLocation().getX(), 1766);
  world.tick();
  assert.ok([5936, 7207].includes(crab.getId()));
  assert.equal(crab.getLocation().getX(), 1766);
  assert.equal(crab.getCombat().getTarget(), null);
  world.tick(6, () => { player.setHitpoints(99); });
  assert.ok([5936, 7207].includes(crab.getId()), "nobody beside it");
  assert.equal(crab.getHitpoints(), crab.getMaxHitpoints());
  assert.equal(player.getCombat().getTarget(), null, "the player's fight is over too");
});

test("in single-way combat a second crab waits beside the player until its time is up (issue #12127)", (t) => {
  const crabs = [[1667, 9832], [1669, 9832]].map(([x, y]) => place(t, crabAt(x, y)));
  const player = arrive(t, 1668, 9832);
  const unhurt = () => { player.setHitpoints(99); };
  world.tick(20, unhurt);
  assert.ok(!core.AreaManager.inMulti(player));
  const first = crabs.find((crab) => player.getCombat().getAttacker() === crab);
  assert.ok(first, "one of them hits the player");
  const other = crabs.find((crab) => crab !== first);
  assert.ok(attacking([other], player)[0] === false, "the other waits");
  // Gone for good: killed, it would be back first and take the fight again.
  core.World.getRemoveNPCQueue().push(first);
  assert.ok(world.until(() => { unhurt(); return player.getCombat().getAttacker() === other; }, crabAwakeTicks), "then wakes again and attacks");
});

test("a 2x2 crab stays scenery for a player a tile further off, on every side", (t) => {
  const row = SPAWNS.find((each) => each.id === 7800);
  const crab = place(t, row);
  const player = world.player(t, [3222, 3218, 0]);
  for (const [x, y] of [[row.x - 2, row.y], [row.x + 3, row.y], [row.x, row.y - 2], [row.x, row.y + 3]]) {
    player.moveTo(new core.Location(x, y, 0));
    world.tick(3);
    assert.equal(crab.getId(), 7800, `${x},${y}`);
  }
});

const lobsterRow = (x, y, level) => SPAWNS.find((row) => row.id === ROCK && row.x === x && row.y === y && row.level === level);
/** What it does each tick, its own last animation included. */
function watch(npc) {
  const seen = [];
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { seen.push(animation.getId()); return animate(animation); };
  return seen;
}
const at = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];

/** Every recorded step of a rock towards the player: [tick, rock's tile, level, player's tile a tick earlier, rock's new tile]. */
const RECORDED_STEPS = [
  [1945, 1887, 4409, 0, 1890, 4409, 1888, 4409],
  [1947, 1895, 4409, 0, 1892, 4409, 1894, 4409],
  [1949, 1893, 4409, 0, 1896, 4409, 1894, 4409],
  [1950, 1900, 4410, 0, 1898, 4409, 1899, 4409],
  [1954, 1904, 4401, 0, 1903, 4404, 1903, 4402],
  [1955, 1898, 4400, 0, 1901, 4403, 1899, 4401],
  [1959, 1889, 4394, 0, 1893, 4396, 1890, 4395],
  [1960, 1890, 4395, 0, 1893, 4394, 1891, 4394],
  [1962, 1887, 4386, 0, 1891, 4390, 1888, 4387],
  [1964, 1884, 4389, 0, 1888, 4386, 1885, 4388],
  [1965, 1882, 4382, 0, 1886, 4384, 1883, 4383],
  [1966, 1883, 4383, 0, 1886, 4382, 1884, 4382],
  [2003, 1944, 4356, 0, 1942, 4359, 1943, 4357],
  [2010, 1957, 4368, 0, 1956, 4365, 1956, 4367],
  [2022, 1948, 4376, 1, 1952, 4376, 1949, 4376],
  [2027, 1939, 4376, 1, 1942, 4376, 1940, 4376],
  [2034, 1930, 4383, 2, 1932, 4380, 1931, 4382],
  [2035, 1931, 4382, 2, 1932, 4380, 1931, 4381],
  [2038, 1929, 4387, 2, 1932, 4384, 1930, 4386],
  [2041, 1939, 4391, 2, 1936, 4389, 1938, 4390],
  [2044, 1944, 4394, 2, 1942, 4391, 1943, 4393],
  [2045, 1943, 4393, 2, 1944, 4391, 1944, 4392],
  [2047, 1951, 4391, 2, 1948, 4391, 1950, 4391],
  [2050, 1957, 4393, 2, 1954, 4391, 1956, 4392],
  [2062, 1968, 4397, 3, 1965, 4396, 1967, 4396],
  [2065, 1972, 4400, 3, 1970, 4402, 1971, 4401],
  [2065, 1972, 4404, 3, 1970, 4402, 1971, 4403],
  [2103, 1931, 4392, 2, 1935, 4389, 1932, 4391],
  [2241, 1884, 4389, 0, 1886, 4387, 1885, 4388],
  [2251, 1907, 4407, 0, 1904, 4405, 1906, 4406],
];

test("each of the 30 recorded steps of a creeping rock goes to the recorded tile, and the ones that end beside the player wake it", (t) => {
  const player = world.player(t, [3222, 3218, 0]);
  const wrong = [];
  for (const [tick, x, y, level, playerX, playerY, toX, toY] of RECORDED_STEPS) {
    stand(player, 3222, 3218);
    const rock = place(t, { id: ROCK, x, y, level });
    stand(player, playerX, playerY, level);
    world.tick(2, () => at(rock)[0] === x && at(rock)[1] === y);
    const gap = Math.max(toX - playerX, playerX - toX - 1, toY - playerY, playerY - toY - 1);
    const expected = [toX, toY, gap === 1 ? ROCK_LOBSTER : ROCK];
    if (`${[...at(rock), rock.getId()]}` !== `${expected}`) wrong.push([tick, ...at(rock), rock.getId(), "live", ...expected]);
    core.World.getRemoveNPCQueue().push(rock);
    world.tick();
  }
  assert.equal(RECORDED_STEPS.length, 30);
  assert.deepEqual(wrong, []);
});

test("a rock right under the player steps aside before it wakes (ticks 1948, 2023 and 2048)", (t) => {
  const player = world.player(t, [3222, 3218, 0]);
  for (const [x, y, level, playerX, playerY] of [[1894, 4409, 0, 1894, 4409], [1949, 4376, 1, 1950, 4376], [1950, 4391, 2, 1950, 4391]]) {
    stand(player, 3222, 3218);
    const rock = place(t, { id: ROCK, x, y, level });
    stand(player, playerX, playerY, level);
    world.tick(2, () => at(rock)[0] === x && at(rock)[1] === y);
    assert.equal(Math.abs(at(rock)[0] - x) + Math.abs(at(rock)[1] - y), 1, "one tile, straight");
    assert.ok(world.until(() => rock.getId() === ROCK_LOBSTER, 10), "and wakes once it is beside them");
    core.World.getRemoveNPCQueue().push(rock);
    world.tick();
  }
});

test("the 24 rocks of Waterbirth Island lie still and are 2x2 rock lobsters", () => {
  const rocks = SPAWNS.filter((row) => row.id === ROCK);
  assert.equal(rocks.length, 24);
  assert.equal(rocks.every((row) => row.wanderRadius === 0), true);
  assert.equal(core.NpcDefinition.forId(ROCK).getSize(), 2);
});

test("a rock notices a player three tiles off, creeps up still a rock, and springs up beside them (ticks 1962-1964)", (t) => {
  const rock = place(t, lobsterRow(1887, 4386, 0));
  const seen = watch(rock);
  const player = arrive(t, 1892, 4388);
  world.tick(3);
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1887, 4386]], "four tiles off, nothing");

  stand(player, 1891, 4388, 0);
  world.tick();
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1888, 4387]], "one step north-east, still a rock");
  assert.equal(rock.getInteractingMobile() === player, true, "turned to the player");
  assert.deepEqual(seen, []);

  world.tick();
  assert.deepEqual([rock.getId(), at(rock)], [ROCK_LOBSTER, [1889, 4388]], "the step beside them, and up it springs");
  assert.deepEqual(seen, [SPRING_UP]);
  assert.equal(rock.getHitpoints(), 150);
  assert.equal(rock.getMaxHitpoints(), 150);
  world.tick();
  assert.deepEqual(seen, [SPRING_UP, 2859], "its first blow a tick later");
});

test("a player who gets out of range loses it: it looks away, stands a tick, and goes back (ticks 2103-2105)", (t) => {
  const rock = place(t, lobsterRow(1931, 4392, 2));
  const player = arrive(t, 1935, 4388, 2);
  world.tick(2);
  stand(player, 1934, 4389, 2);
  world.tick();
  assert.deepEqual(at(rock), [1932, 4391]);
  stand(player, 1936, 4386, 2);
  world.tick();
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1932, 4391]]);
  assert.equal(rock.getInteractingMobile() === null, true, "it looks away");
  world.tick();
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1931, 4392]], "back where it lay");
  world.tick(40);
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1931, 4392]]);
});

test("its three tiles count from where it lay: it lets go of a player nearer to it than that (ticks 2251-2252)", (t) => {
  const rock = place(t, lobsterRow(1907, 4407, 0));
  const player = arrive(t, 1904, 4405);
  assert.ok(world.until(() => at(rock)[0] === 1906, 2));
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1906, 4406]]);
  stand(player, 1903, 4407);
  world.tick();
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1906, 4406]], "three tiles from the rock, four from its place");
  assert.equal(rock.getInteractingMobile() === null, true, "it looks away");
});

test("a rock can't be led through the cave", (t) => {
  const rock = place(t, lobsterRow(1931, 4392, 2));
  const player = arrive(t, 1938, 4391, 2);
  world.tick(2); // by now the cave sees them
  let furthest = 0;
  for (let x = 1935; x <= 1957; x++) {
    stand(player, x, 4391, 2);
    world.tick();
    furthest = Math.max(furthest, at(rock)[0] - 1931);
  }
  assert.equal(furthest, 1, "it sets out, and gives up");
  world.tick(6);
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1931, 4392]]);
});

test("a rock lobster follows a player up to 23 tiles from its place and lets go at 24 (ticks 1979-1980 and 2213)", async (t) => {
  const lobster = place(t, lobsterRow(1931, 4392, 2));
  const player = arrive(t, 1933, 4391, 2);
  const fights = () => lobster.getCombat().getTarget() === player;
  assert.ok(world.until(fights, 6));
  // Its place is x 1931 and 1932.
  let letGo = null;
  while (letGo === null && player.getLocation().getX() < 1965) {
    player.setHitpoints(99);
    const x = player.getLocation().getX();
    await world.send(player, { type: "move", worldX: x + 1, worldY: 4391, modifierFlags: 0 });
    world.tick();
    if (!fights()) letGo = x;
  }
  assert.equal(letGo, 1956, "it answers to where the player stood a tick before");
  assert.deepEqual(at(lobster)[0], 1954, "close behind until then");
  stand(player, 3222, 3218);
  assert.ok(world.until(() => at(lobster)[0] <= 1948, 40), "and goes back");
  assert.equal(lobster.getId(), ROCK_LOBSTER);
});

for (const [how, leaves] of [
  ["logs out", (player) => { core.PluginManager.emitPlayerLogout({ player, username: player.getUsername() }); core.World.getPlayers().remove(player); player.setRegistered(false); }],
  ["teleports away", (player) => stand(player, 3222, 3218)],
  ["dies", (player) => player.setHitpoints(0)],
]) {
  test(`a rock whose player ${how} on the way goes back and lies still`, (t) => {
    const rock = place(t, lobsterRow(1931, 4392, 2));
    const player = arrive(t, 1934, 4389, 2);
    // The tick of the teleport itself still shows him what was round him in Lumbridge.
    world.until(() => at(rock)[0] === 1932, 2);
    assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1932, 4391]]);
    leaves(player);
    world.tick(8);
    assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1931, 4392]]);
    assert.equal(rock.getInteractingMobile() === null, true);
    assert.equal(rock.getCombat().getTarget() === null, true);
  });
}

for (const nearerFirst of [true, false]) {
  test(`of two players a rock goes for the nearer one, who came ${nearerFirst ? "first" : "last"}`, (t) => {
    const rock = place(t, lobsterRow(1931, 4392, 2));
    const [near, far] = [world.player(t, [3222, 3218, 0]), world.player(t, [3222, 3218, 0])];
    if (nearerFirst) stand(near, 1934, 4390, 2);
    stand(far, 1935, 4394, 2);
    if (!nearerFirst) stand(near, 1934, 4390, 2);
    assert.ok(world.until(() => rock.getId() === ROCK_LOBSTER, 4));
    assert.equal(rock.getInteractingMobile() === near, true);
    assert.ok(world.until(() => rock.getCombat().getTarget() === near, 3), "and fights them once it has risen");
  });
}

test("a player it would no longer attack leaves a rock still (Wiki, Giant Rock Crab: \"in which case they remain as boulders\")", (t) => {
  const rock = place(t, lobsterRow(1931, 4392, 2));
  const player = arrive(t, 1934, 4389, 2);
  player.getAggressionTolerance().finished = () => true;
  world.tick(5);
  assert.deepEqual([rock.getId(), at(rock)], [ROCK, [1931, 4392]]);
  delete player.getAggressionTolerance().finished;
  assert.ok(world.until(() => rock.getId() === ROCK_LOBSTER, 5), "and it wakes for one it would");
});

/** The rock that has come back at this place, once it has. */
function comesBack(t) {
  let found = null;
  const back = () => {
    core.World.getNpcs().forEach((npc) => { if (npc?.getRealId?.() === ROCK) found = npc; });
    return found;
  };
  assert.ok(world.until(back, 200), "it comes back");
  t.after(() => core.World.getRemoveNPCQueue().push(found));
  return found;
}

test("a woken rock lobster stays awake when the player has gone, and one that is killed comes back as a still rock", (t) => {
  const rock = place(t, lobsterRow(1900, 4410, 0));
  const player = arrive(t, 1899, 4409);
  world.tick(2);
  assert.equal(rock.getId(), ROCK_LOBSTER);
  stand(player, 3222, 3218, 0);
  world.tick(crabAwakeTicks + 5);
  assert.equal(rock.getId(), ROCK_LOBSTER);
  assert.equal(rock.getMovementCoordinator().getRadius(), 16);

  rock.getCombat().addDamage(player, rock.getHitpoints());
  rock.setHitpoints(0);
  assert.ok(world.until(() => !rock.isRegistered(), 60), "killed");
  const back = comesBack(t);
  assert.equal(back.getId(), ROCK);
  assert.equal(back.getMovementCoordinator().getRadius(), 0);
});

test("a rock lobster that dies with nobody to credit comes back as a still rock too", (t) => {
  const rock = place(t, lobsterRow(1900, 4410, 0));
  const player = arrive(t, 1899, 4409);
  world.tick(2);
  assert.equal(rock.getId(), ROCK_LOBSTER);
  assert.ok(world.until(() => rock.getMovementCoordinator().getRadius() === 16, 5));
  stand(player, 3222, 3218, 0);
  world.tick(2);
  rock.setHitpoints(0);
  assert.ok(world.until(() => !rock.isRegistered(), 60), "dead");
  const back = comesBack(t);
  world.tick(80);
  assert.deepEqual([back.getId(), at(back), back.getMovementCoordinator().getRadius()], [ROCK, [1900, 4410], 0]);
});
