// From server/: node --test tests/sorceress-garden-patrols-native.test.cjs
// Real map clips, spawn data, NPCs, plugins and World turns.
// Routes, sight and catch timing: rsprox captures 227/01842, 227/01843 and 227/01863.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test, mock } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const spawns = require('../data/definitions/npc-spawns.json');
const { ROUTES, routeTiles } = require('../plugins/minigames/sorceressgarden/Routes.SorceresssGarden');
const { SEASONS } = require('../plugins/minigames/sorceressgarden/Gardens.SorceresssGarden');
const maze = require('../plugins/minigames/sorceressgarden/Maze.SorceresssGarden')._test;

/** Ticks in one lap, as recorded. */
const LAPS = {
  5796: 12, 5797: 12, 5798: 18, 5799: 13, 5800: 14, 5801: 22,
  2956: 24, 2957: 12, 2958: 10, 2959: 16, 2960: 14, 2961: 14, 2962: 22, 2963: 14,
  5802: 20, 5803: 10, 5804: 12, 5805: 12, 5806: 26, 5807: 18,
  1801: 10, 1802: 10, 1803: 12, 1804: 20, 1805: 12, 1806: 12,
};
const seasonOf = (id) => Object.values(SEASONS).find((season) => season.elementalIds.has(id));
const spawnOf = (id) => spawns.filter((spawn) => spawn.id === id);
const tile = (x, y) => new h.core.Location(x, y, 0);

before(async () => {
  h.key = 'prince_ali_rescue';
  const worldConfig = require('../dist/game/definition/WorldDefinition');
  const readConfig = worldConfig.readWorldConfig;
  const config = mock.method(worldConfig, 'readWorldConfig', (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  try { await h.setup([[2910, 5470]]); } finally { config.mock.restore(); }
});
after(() => h.teardown());

function tick(f) {
  f.tick++;
  h.core.World.process();
}

const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];

function actor(t, tileAt) {
  const f = h.actor(t, { at: [...tileAt, 0], done: [], stage: 0 });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.player.getSkillManager().setMaxLevels(h.core.Skill.THIEVING, 99);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.THIEVING, 99, false);
  f.placements = [];
  const move = f.player.moveTo.bind(f.player);
  f.player.moveTo = (location) => {
    f.placements.push([f.tick, [location.getX(), location.getY()]]);
    return move(location);
  };
  f.graphics = [];
  const graphic = f.player.performGraphic.bind(f.player);
  f.player.performGraphic = (g) => {
    f.graphics.push([f.tick, g.id, g.delay, g.height]);
    return graphic(g);
  };
  // The harness adds the player straight to the world: wake its regions, so its NPCs are processed.
  h.core.World.refreshActiveRegions();
  return f;
}

function elemental(f, id) {
  const [spawn] = spawnOf(id);
  const npc = h.spawn(f, id, [spawn.x, spawn.y, 0]);
  // Taking the NPC out of the world leaves it listed in its garden, where it would see later players.
  f.t.after(() => npc.getArea()?.leave(npc, false));
  npc.animations = [];
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => {
    npc.animations.push([f.tick, animation.getId()]);
    return animate(animation);
  };
  return npc;
}

test('every elemental has one spawn, on its recorded loop, inside its garden', () => {
  const ids = Object.values(SEASONS).flatMap((season) => season.elementals).sort();
  assert.deepEqual(Object.keys(ROUTES).map(Number).sort(), ids);
  for (const id of ids) {
    const tiles = routeTiles(id);
    assert.equal(tiles.length, LAPS[id], `${id}: lap length`);
    assert.equal(spawnOf(id).length, 1, `${id}: one spawn`);
    const [spawn] = spawnOf(id);
    assert.ok(tiles.some(([x, y]) => x === spawn.x && y === spawn.y), `${id}: spawn on loop`);
    const [minX, maxX, minY, maxY] = seasonOf(id).area;
    assert.ok(tiles.every(([x, y]) => x >= minX && x <= maxX && y >= minY && y <= maxY), `${id}: in garden`);
  }
});

test('every loop is walkable on the real map', () => {
  for (const id of Object.keys(ROUTES).map(Number)) {
    const tiles = routeTiles(id);
    tiles.forEach(([x, y], index) => {
      const [nx, ny] = tiles[(index + 1) % tiles.length];
      assert.equal(Math.max(Math.abs(nx - x), Math.abs(ny - y)), 1, `${id}: one tile from ${x},${y}`);
      assert.equal(h.core.RegionManager.canMovestart(tile(x, y), tile(nx, ny), 1, 1, null), true,
        `${id}: ${x},${y} to ${nx},${ny}`);
    });
  }
});

// [capture, elemental, its tile, the tile it came from, the player's tile] on the tick before it cast.
const CAUGHT = [
  ['1863', 5799, [2897, 5481], [2898, 5480], [2896, 5482]],
  ['1863', 5803, [2900, 5451], [2900, 5452], [2900, 5448]],
  ['1863', 5804, [2904, 5449], [2905, 5449], [2903, 5449]],
  ['1863', 2957, [2927, 5461], [2928, 5461], [2924, 5461]],
  ['1863', 2959, [2928, 5460], [2928, 5459], [2928, 5462]],
  ['1863', 1805, [2922, 5486], [2923, 5486], [2921, 5486]],
  ['1843', 1801, [2907, 5486], [2907, 5487], [2907, 5483]],
  ['1843', 1803, [2910, 5488], [2910, 5487], [2910, 5490]],
];

test('the recorded catches are seen, and the same tiles behind or past three tiles are not', () => {
  for (const [capture, id, from, came, player] of CAUGHT) {
    const facing = [from[0] - came[0], from[1] - came[1]];
    assert.equal(maze.sees(...from, facing, ...player), true, `${capture} ${id}`);
    assert.equal(maze.sees(...from, [-facing[0], -facing[1]], ...player), false, `${capture} ${id}: behind`);
  }
  assert.equal(maze.sees(2910, 5487, [0, 1], 2910, 5491), false, 'four tiles ahead');
  assert.equal(maze.sees(2910, 5487, [0, 1], 2911, 5489), false, 'beside the line');
  assert.equal(maze.sees(2910, 5487, [0, 1], 2910, 5487), true, 'on its tile');
});

test('a hedge in the line hides the player', () => {
  // Winter's 5796 and 5798 walk either side of the hedge row between y 5468 and y 5471.
  assert.equal(h.core.RegionManager.blockedProjectile(tile(2898, 5470), null), false, 'fixture: a hedge');
  assert.equal(maze.sees(2898, 5471, [0, -1], 2898, 5468), false);
});

test('the elementals walk their loops a tile a tick on the real engine', (t) => {
  // In the winter garden but out of every elemental's line: the south-east corner.
  const f = actor(t, [2902, 5466]);
  tick(f);
  const npcs = SEASONS.winter.elementals.map((id) => elemental(f, id));
  const walked = new Map(npcs.map((npc) => [npc, [at(npc)]]));
  for (let i = 0; i < 80; i++) {
    tick(f);
    for (const npc of npcs) walked.get(npc).push(at(npc));
  }
  assert.deepEqual(f.messages.filter((m) => /spotted/.test(m.text)), [], 'fixture: the player stayed unseen');
  for (const npc of npcs) {
    const tiles = routeTiles(npc.getId());
    const path = walked.get(npc);
    // Skip the ticks before the garden took the NPC over.
    const moving = path.findIndex((p, i) => i > 0 && String(p) !== String(path[i - 1]));
    assert.ok(moving > 0 && moving <= 3, `${npc.getId()}: starts walking`);
    let index = tiles.findIndex((p) => String(p) === String(path[moving - 1]));
    assert.ok(index >= 0, `${npc.getId()}: starts on its loop`);
    for (let i = moving; i < path.length; i++) {
      index = (index + 1) % tiles.length;
      assert.deepEqual(path[i], tiles[index], `${npc.getId()} on tick ${i}`);
    }
  }
});

test('a catch plays the recorded cast, message, teleport and fade, and the elemental stands once', (t) => {
  // 5797 walks the corridor y 5470 from x 2891 to 2897; the player waits in it.
  const f = actor(t, [2896, 5470]);
  tick(f);
  const npc = elemental(f, 5797);
  f.messages.length = f.calls.length = f.placements.length = f.graphics.length = 0;
  const walked = [];
  for (let i = 0; i < 20 && !f.graphics.length; i++) {
    tick(f);
    walked.push(at(npc));
  }
  const cast = f.graphics[0][0];
  // Seen three tiles off, from x 2893; it casts from there the next tick without stepping.
  assert.deepEqual(at(npc), [2893, 5470]);
  assert.deepEqual(walked.at(-2), [2893, 5470]);
  assert.deepEqual(f.graphics, [[cast, 110, 76, 124]]);
  assert.deepEqual(npc.animations.filter(([, id]) => id === 5803), [[cast, 5803]]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  const sounds = () => f.calls.filter((c) => c.name === 'sendSoundEffect' && [187, 2727].includes(c.args[0]))
    .map((c) => [c.tick - cast, c.args[0]]);
  assert.deepEqual(sounds(), [[0, 187]]);

  tick(f);
  assert.deepEqual(at(npc), [2894, 5470], 'walking again the tick after the cast');
  for (let i = 0; i < 8; i++) tick(f);
  assert.deepEqual(f.messages.filter((m) => /spotted/.test(m.text)).map((m) => [m.tick - cast, m.text]),
    [[2, "You've been spotted by an elemental and teleported out of its garden."]]);
  assert.deepEqual(f.placements.map(([when, to]) => [when - cast, to]), [[4, [2905, 5470]]]);
  assert.deepEqual(sounds(), [[0, 187], [5, 2727]]);
  assert.deepEqual(
    f.calls.filter((c) => c.name === 'sendSubInterface' && c.args[1] === 174)
      .map((c) => [c.tick - cast, c.args[3].postScripts[0].args]),
    [[2, [0, 255, 0, 0, 50]], [5, [0, 0, 0, 255, 50]]],
  );
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(maze.sessions.has(f.player), false);
});

test('an elemental takes one player at a time, and is free again once it has teleported them', (t) => {
  const first = actor(t, [2896, 5470]);
  const second = actor(t, [2896, 5470]);
  tick(first);
  const npc = elemental(first, 5797);
  const caught = () => [first, second].filter((f) => maze.sessions.has(f.player));
  for (let i = 0; i < 20 && !caught().length; i++) tick(first);
  assert.equal(caught().length, 1, 'both stand in its line; it takes one');
  const [held] = caught();
  const other = held === first ? second : first;
  for (let i = 0; i < 10 && maze.sessions.has(held.player); i++) {
    assert.equal(maze.sessions.has(other.player), false, 'the other is not caught during the cast');
    tick(first);
  }
  assert.equal(maze.sessions.has(held.player), false);
  assert.equal(npc.animations.length, 1, 'one cast');
  assert.deepEqual(other.placements, []);
  for (let i = 0; i < 30 && !maze.sessions.has(other.player); i++) tick(first);
  assert.equal(maze.sessions.has(other.player), true, 'caught on a later pass');
});

test('logging out while caught unlocks the player and drops the teleport', (t) => {
  const f = actor(t, [2896, 5470]);
  tick(f);
  elemental(f, 5797);
  f.placements.length = 0;
  for (let i = 0; i < 20 && !maze.sessions.has(f.player); i++) tick(f);
  assert.equal(maze.sessions.has(f.player), true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(maze.sessions.has(f.player), false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  // Only the pending tasks: this player stays in the world after the hooks and could be seen again.
  for (let i = 0; i < 8; i++) h.core.TaskManager.process();
  assert.deepEqual(f.placements, []);
});
