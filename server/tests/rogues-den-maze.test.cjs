// From server/: yarn build && node --test tests/rogues-den-maze.test.cjs
//
// The maze against the user's recordings (docs/rogues-den.md): which tiles the obstacles act on,
// how long each takes, what it sends and drains, and how a run ends. Clicks go through the real
// ObjectActionPacketListener against the cache's own locs; ticks run tasks, then movement, then
// interactions, then the area's per-tick rules, as Player.process does.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const ROOT = path.resolve(__dirname, '..');
const BUSY = 12393;
const EXIT = [3056, 4988, 1];
const JEWEL = 5561;
const POWDER = 5559;
const FIRST_BARS = [3049, 4997, -1, 0];
const KIT = 5558;
const CRATE = 21307;
const CAUGHT = /^while-inside-the-maze-getting-caught/;
const FIRST = 'while-inside-the-maze-hit-by-the-first-pendulum';
const SAFE = 'while-inside-the-maze-interacting-with-the-wall-safes';

let core, Player, NPC, Location, Listener, PluginManager, Run, Lobby, Common, Obstacles, AreaManager, starts;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(ROOT);
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  require('../dist/game/collision/RegionManager').RegionManager.init();
  ({ Player } = require('../dist/game/entity/impl/player/Player'));
  ({ NPC } = require('../dist/game/entity/impl/npc/NPC'));
  ({ Location } = require('../dist/game/model/Location'));
  ({ ObjectActionPacketListener: Listener } = require('../dist/net/packet/impl/ObjectActionPacketListener'));
  ({ PluginManager } = require('../dist/plugins/PluginManager'));
  core = PluginManager.getCoreApi();
  const api = PluginManager.createApi('RoguesDenMazeTest');
  require('../plugins/minigames/RoguesDen.plugin').register(api);
  starts = [];
  api.onCustomEvent('npc-dialogue:start', (event) => starts.push(event.variant));
  [Run, Lobby, Common] = ['Run', 'Lobby', 'Common']
    .map((unit) => require(`../plugins/minigames/roguesden/${unit}.RoguesDen`));
  Common.scan();
  Obstacles = require('../plugins/skills/agility/ObstacleRunner.Agility');
  ({ AreaManager } = require('../dist/game/model/areas/AreaManager'));
});

let nextIndex = 1;

function account(t, tile, { inMaze = true, run = true } = {}) {
  const player = new Player(null);
  player.setIndex(nextIndex++);
  player.setRegistered(true);
  t.mock.method(player, 'getSession', () => ({ sendClientPacket() {}, write() {} }));
  const real = player.getPacketSender();
  const calls = [];
  const sender = new Proxy(real, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return (...args) => {
        calls.push([key, ...args]);
        const result = value.apply(target, args);
        return result === target ? sender : result;
      };
    },
  });
  player.getPacketSender = () => sender;
  player.calls = calls;
  player.anims = [];
  t.mock.method(player, 'performAnimation', (animation) => { player.anims.push(animation.getId()); });
  for (const skill of ['THIEVING', 'AGILITY']) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 60, false);
    player.getSkillManager().setCurrentLevel(core.Skill[skill], 60);
  }
  player.moveTo(new Location(...tile));
  player.setNeedsPlacement(false);
  player.setRunning?.(run);
  player.getMovementQueue().isRunToggled = () => run;
  if (inMaze) {
    const maze = Run.start(player);
    maze.pastFirstPendulum = true;
    player.getInventory().adds(JEWEL, 1);
  }
  starts.length = 0;
  t.after(() => {
    if (Run.runOf(player)) Run.finish(player);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}

/** One game tick; `to` is where the player's own movement puts them in it. */
function tick(player, to = null) {
  core.TaskManager.process();
  if (to) player.setLocation(new Location(...to));
  else player.getMovementQueue().process();
  core.TaskManager.processWalkTo(player.getIndex());
  if (Run.runOf(player)) Run.tick(player);
}

function ticks(player, count) {
  for (let i = 0; i < count; i++) tick(player);
}

function click(player, id, x, y) {
  new Listener().executeAction(player, id, x, y, 1);
  core.TaskManager.processWalkTo(player.getIndex());
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const level = (player, skill) => player.getSkillManager().getCurrentLevel(core.Skill[skill]);
const xp = (player, skill) => player.getSkillManager().getExperience(core.Skill[skill]);
const spam = (player) => player.calls.filter(([key]) => key === 'sendTypedMessage').map(([, , text]) => text);
const game = (player) => player.calls.filter(([key]) => key === 'sendMessage').map(([, text]) => String(text));
const sounds = (player) => player.calls.filter(([key]) => key === 'sendSoundEffect').map(([, id]) => id);
const busy = (player) => player.calls.filter(([key, id]) => key === 'sendVarbit' && id === BUSY).map(([, , value]) => value);

test('the doorway: jewel message and one step in, with a route on to the first obstacle', (t) => {
  const player = account(t, [3056, 4991, 1], { inMaze: false });
  player.setAttribute(Run.ACCESS_ATTRIBUTE, true);
  click(player, 7256, 3056, 4991);
  assert.deepEqual(at(player), [3056, 4992, 1]);
  assert.deepEqual(spam(player), ["Brian O'Richard gives you a jewel as you enter the maze."]);
  assert.equal(player.getInventory().getAmount(JEWEL), 1);
  assert.deepEqual(sounds(player), [84]);
  const route = new core.RsmodRouteFinding().findRoute({
    level: 1, srcX: 3056, srcY: 4992, srcSize: 1, destX: 3050, destY: 4997, privateArea: null, moveNear: false,
  });
  assert.equal(route.success, true, 'the first contortion bars can be walked to');
});

test('every trap, blade and ledge of the cache has somewhere to act', () => {
  for (const id of [7225, 7241, 7248, 7252]) {
    const standing = [...Common.crossings.values()].filter((crossing) => crossing.id === id);
    const placed = Common.objectsById.get(id);
    assert.equal(new Set(standing.map((crossing) => crossing.object)).size, placed.length, `all of ${id}`);
  }
  const groups = new Set([...Common.ledges.values()].map((ledge) => ledge.group));
  assert.deepEqual([...groups].map((group) => group.length).sort(), [4, 5, 5, 8, 8]);
});

test('contortion bars: 5 Agility and two tiles at once, walking again five ticks on', (t) => {
  const [x, y, dx, dy] = FIRST_BARS;
  const player = account(t, [x - dx, y - dy, 1]);
  click(player, 7251, x, y);
  assert.deepEqual(at(player), [x + dx, y + dy, 1]);
  assert.equal(level(player, 'AGILITY'), 55);
  assert.deepEqual(player.anims, [2240]);
  assert.deepEqual(sounds(player), [1241]);
  assert.deepEqual(busy(player), [], 'no busy varbit');
  ticks(player, 3);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  tick(player);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test('contortion bars refuse a player without the Agility', (t) => {
  const [x, y, dx, dy] = FIRST_BARS;
  const player = account(t, [x - dx, y - dy, 1]);
  player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 4);
  click(player, 7251, x, y);
  assert.deepEqual(at(player), [x - dx, y - dy, 1]);
  assert.deepEqual(game(player), ["You don't have enough Agility skill left!"]);
  assert.ok(Run.runOf(player));
});

function crossingSpot(id) {
  const [tile, crossing] = [...Common.crossings].find(([key, value]) => {
    const [x, y] = key.split(/[^0-9]+/).map(Number);
    return value.id === id && (value.axis === 0 ? x : y) === value.min;
  });
  const [x, y] = tile.split(/[^0-9]+/).map(Number);
  return { crossing, x, y, on: (steps) => (crossing.axis === 0 ? [x + steps, y, 1] : [x, y + steps, 1]) };
}

test('a pendulum carries a player who stops against it two tiles, then walks them off', (t) => {
  const { on } = crossingSpot(7241);
  const player = account(t, on(-1));
  tick(player, on(0));
  assert.equal(level(player, 'AGILITY'), 60, 'not on the arrival tick');
  tick(player);
  assert.deepEqual(at(player), on(2));
  assert.equal(level(player, 'AGILITY'), 57);
  assert.deepEqual([player.anims, sounds(player), busy(player)], [[1115], [1233], [1]]);
  ticks(player, 2);
  assert.deepEqual(at(player), on(3));
  tick(player);
  assert.deepEqual(busy(player), [1, 0]);
});

test('a floor blade starts a tick later with its own synth, and passing through it is free', (t) => {
  const { on } = crossingSpot(7252);
  const player = account(t, on(-1));
  tick(player, on(0));
  tick(player);
  assert.deepEqual([at(player), busy(player)], [on(0), [1]]);
  tick(player);
  assert.deepEqual([at(player), player.anims, sounds(player)], [on(2), [1115], [1234]]);
  assert.equal(level(player, 'AGILITY'), 57);

  const runner = account(t, on(-1));
  tick(runner, on(0));
  tick(runner, on(-1));
  ticks(runner, 2);
  assert.equal(level(runner, 'AGILITY'), 60);
});

test('running out of Agility at a pendulum ends the run', (t) => {
  const { on } = crossingSpot(7241);
  const player = account(t, on(0));
  player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 2);
  ticks(player, 8);
  assert.deepEqual(at(player), EXIT);
  assert.equal(Run.runOf(player), null);
});

test('handholds: a tile every two ticks, a level for each after the first', (t) => {
  const player = account(t, [2994, 5004, 1]);
  click(player, 7240, 2993, 5004);
  tick(player);
  assert.deepEqual([at(player), player.anims, level(player, 'AGILITY')], [[2993, 5004, 1], [1117], 60]);
  ticks(player, 2);
  assert.deepEqual([at(player), level(player, 'AGILITY')], [[2992, 5004, 1], 59]);
  ticks(player, 8);
  assert.deepEqual([at(player), level(player, 'AGILITY')], [[2988, 5004, 1], 56]);
  assert.deepEqual(player.anims, [1117, 1118, 1118, 1118, 1118, 1120]);
  assert.deepEqual(sounds(player), [2456, 2459, 2459, 2459, 2459, 2460]);
  ticks(player, 2);
  assert.deepEqual(busy(player), [1, 0]);
});

test('the long handholds cost 7, and falling half-way off one ends the run', (t) => {
  const player = account(t, [2982, 5087, 1]);
  click(player, 7240, 2983, 5087);
  ticks(player, 20);
  assert.deepEqual([at(player), level(player, 'AGILITY')], [[2991, 5087, 1], 53]);
  assert.equal(player.anims[0], 1121, 'the other hand first');

  const weak = account(t, [2982, 5087, 1]);
  weak.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 2);
  click(weak, 7240, 2983, 5087);
  ticks(weak, 16);
  assert.deepEqual(at(weak), EXIT);
  assert.equal(weak.getMovementQueue().isMovementBlocked(), false);
});

test('the balancing ledge is walked, 4 Agility in all', (t) => {
  const player = account(t, [2958, 5030, 1]);
  click(player, 7239, 2958, 5031);
  ticks(player, 5);
  assert.deepEqual([at(player), level(player, 'AGILITY')], [[2958, 5035, 1], 56]);
  assert.deepEqual(sounds(player), [2470, 2470, 2470, 2470, 2470]);
});

test('grills let a player out across their own edge and nobody back', (t) => {
  const grill = Common.objectsById.get(7255).find((object) => Common.standable(
    object.getLocation().getX(), object.getLocation().getY(), 1));
  const [x, y] = [grill.getLocation().getX(), grill.getLocation().getY()];
  const [dx, dy] = Common.FACING[grill.getFace() & 3];
  const player = account(t, [x, y, 1]);
  click(player, 7255, x, y);
  assert.deepEqual(at(player), [x + dx, y + dy, 1]);
  ticks(player, 2);
  click(player, 7255, x, y);
  ticks(player, 2);
  assert.deepEqual(at(player), [x + dx, y + dy, 1]);
});

test('a grill clicked from beside it on its own side still opens', (t) => {
  const player = account(t, [2989, 5057, 1]);
  click(player, 7255, 2989, 5058);
  ticks(player, 4);
  const grill = Common.objectsById.get(7255).find((object) => (
    object.getLocation().getX() === 2989 && object.getLocation().getY() === 5058));
  const [dx, dy] = Common.FACING[grill.getFace() & 3];
  assert.deepEqual(at(player), [2989 + dx, 5058 + dy, 1]);
});

test('a passageway places the player four tiles on', (t) => {
  const player = account(t, [2957, 5068, 1]);
  click(player, 7219, 2957, 5069);
  ticks(player, 2);
  assert.deepEqual(at(player), [2957, 5072, 1]);
});

const trapOf = (id) => {
  const [object] = Common.objectsById.get(id);
  return Common.trapFor(object) ?? [...Common.wallTraps.values()].find((trap) => trap.id === id);
};

test('a floor trap: run over it, stop on it, walk onto it', (t) => {
  const [tile] = trapOf(7227).tiles;
  const away = [tile[0], tile[1] + 40, 1];
  const runner = account(t, away);
  tick(runner, tile);
  tick(runner, away);
  ticks(runner, 3);
  assert.equal(Run.runOf(runner).exit, null, 'running on is safe');

  for (const run of [true, false]) {
    const player = account(t, away, { run });
    tick(player, tile);
    tick(player);
    assert.deepEqual(spam(player), []);
    tick(player);
    assert.deepEqual(spam(player), ['You triggered a floor trap!'], run ? 'stopping' : 'walking');
    assert.deepEqual(player.anims, [1113]);
    assert.ok(sounds(player).includes(1383));
  }
});

test('a runner whose last step off a trap is onto another trap is caught, as recorded', (t) => {
  const { World } = require('../dist/game/World');
  const { PathFinder } = require('../dist/game/model/movement/path/PathFinder');
  let cycle = World.getProcessCycle() + 100;
  t.mock.method(World, 'getProcessCycle', () => cycle);
  const step = (player) => { cycle++; tick(player); };
  // Local 1001658 ticks 22404-22408: the click on tick 22407 is ignored.
  const player = account(t, [3017, 5003, 1]);
  PathFinder.calculateWalkRoute(player, 3010, 5005);
  for (let i = 0; i < 3; i++) step(player);
  assert.deepEqual(at(player), [3011, 5004, 1]);
  PathFinder.calculateWalkRoute(player, 3011, 5005);
  step(player);
  step(player);
  assert.deepEqual([at(player), spam(player)], [[3011, 5004, 1], ['You triggered a floor trap!']]);

  // One step left onto the clear tile 3011,5005 is safe.
  const safe = account(t, [3014, 5003, 1]);
  PathFinder.calculateWalkRoute(safe, 3011, 5005);
  for (let i = 0; i < 6; i++) step(safe);
  assert.deepEqual([at(safe), Run.runOf(safe).exit], [[3011, 5005, 1], null]);
});

test('a two-tile run into a north-south pendulum starts a tick later', (t) => {
  for (const [from, arrive] of [[[3028, 5056, 1], 2], [[3028, 5055, 1], 1]]) {
    const player = account(t, from);
    tick(player);
    tick(player, [3028, 5054, 1]);
    ticks(player, arrive - 1);
    assert.equal(level(player, 'AGILITY'), 60);
    tick(player);
    assert.equal(level(player, 'AGILITY'), 57, `from ${from}`);
  }
});

test('a search or a ledge the player has no level left for ends the run', (t) => {
  const trap = [...Common.wallTraps.values()].find((entry) => entry.id === 7249);
  const searcher = account(t, [2993, 5088, 1]);
  searcher.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 0);
  Maze().searchTrap({ player: searcher, object: trap.object, option: 'Search' });
  const climber = account(t, [2958, 5030, 1]);
  climber.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 0);
  click(climber, 7239, 2958, 5031);
  for (const player of [searcher, climber]) {
    ticks(player, 12);
    assert.deepEqual([at(player), Run.runOf(player)], [EXIT, null]);
  }
});

test('wall traps act on the corridor: vents under themselves, spikes in front of their wall', (t) => {
  const player = account(t, [2969, 5100, 1]);
  ticks(player, 3);
  assert.deepEqual(spam(player), ['You triggered a wall trap!']);
  assert.deepEqual([player.anims, sounds(player)], [[2241], [1150]]);
  for (const [id, traps] of [[7228, 'spikes'], [7229, 'gas'], [7249, 'crushers']]) {
    const covered = new Set([...Common.wallTraps.values()].filter((trap) => trap.id === id).map((trap) => trap.object));
    assert.ok(covered.size > 0, traps);
  }
});

test('wall spikes and crushers going off send what rsprox 920449 recorded', (t) => {
  const locAnims = [];
  for (const id of [7228, 7249]) {
    for (const object of Common.objectsById.get(id)) {
      const location = object.getLocation();
      t.mock.method(object, 'performAnimation', (animation) => locAnims.push(
        [id, location.getX(), location.getY(), animation.getId()]));
    }
  }
  // Tick 9176: spikes in the wall at 2990,5053 catch a player stopped at 2991,5053.
  // Tick 28246: the crusher pair at 3027,5032 and 3027,5034 closes on a player stopped at 3027,5034;
  // standing on the other crusher's tile (3027,5033) closes both too.
  for (const [tile, anims, synths, locs] of [
    [[2991, 5053, 1], [1113], [1383], [[7228, 2990, 5053, 2195]]],
    [[3027, 5034, 1], [1379], [1182, 1181], [[7249, 3027, 5032, 2211], [7249, 3027, 5034, 2211]]],
    [[3027, 5033, 1], [1379], [1182, 1181], [[7249, 3027, 5032, 2211], [7249, 3027, 5034, 2211]]],
  ]) {
    locAnims.length = 0;
    const player = account(t, tile);
    ticks(player, 3);
    assert.deepEqual(spam(player), ['You triggered a wall trap!'], `${tile}`);
    assert.deepEqual([player.anims, sounds(player)], [anims, synths], `${tile}`);
    assert.deepEqual(locAnims.sort((a, b) => a[2] - b[2]), locs, `${tile}`);
  }
});

test('searching a trap costs 1 Thieving and keeps its tile safe until the player leaves it', (t) => {
  const trap = [...Common.wallTraps.values()].find((entry) => entry.id === 7249);
  const [tile] = trap.tiles;
  const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [tile[0] + dx, tile[1] + dy, 1])
    .find(([x, y]) => Common.standable(x, y, 1) && !Common.trapAt(Common.tileKey(x, y, 1)));
  const player = account(t, beside);
  Maze().searchTrap({ player, object: trap.object, option: 'Search' });
  assert.deepEqual([player.anims, sounds(player), level(player, 'THIEVING')], [[2246], [2387], 59]);
  ticks(player, 2);
  assert.deepEqual([at(player), spam(player)], [tile, ['You temporarily disarm the trap!']]);
  ticks(player, 6);
  assert.equal(Run.runOf(player).exit, null, 'safe while standing there');
  tick(player, beside);
  tick(player, tile);
  ticks(player, 2);
  assert.ok(Run.runOf(player).exit, 'armed again after leaving');
});

const Maze = () => require('../plugins/minigames/roguesden/Obstacles.RoguesDen');

test('the way out: held, faded, lobby, levels back, items taken, recorded experience and box', (t) => {
  const player = account(t, [2969, 5100, 1]);
  player.getInventory().adds(POWDER, 3);
  player.getInventory().adds(5568, 1);
  Run.runOf(player).drain('AGILITY', 25);
  const before = xp(player, 'AGILITY');
  ticks(player, 3);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  ticks(player, 3);
  assert.deepEqual(at(player), [2969, 5100, 1]);
  tick(player);
  assert.deepEqual(at(player), EXIT);
  tick(player);
  assert.equal(xp(player, 'AGILITY') - before, 45, '25 levels at 1.8');
  assert.equal(level(player, 'AGILITY'), 60);
  assert.equal(player.getInventory().getFreeSlots(), 28);
  assert.match(starts[0], CAUGHT);
  const event = { npcId: 3189, player, kind: 'message', text: 'You gained: [number] Thieving Experience.' };
  Lobby.dialogueAction(event);
  assert.equal(event.text, 'You gained:<br>0 Thieving Experience.<br>45 Agility Experience.');
  assert.deepEqual(event.box, { statement: true });
});

test('experience rates match the recordings, and nothing is paid before the first pendulum', (t) => {
  for (const [tile, levels, paid] of [
    [[3011, 5004, 1], 8, 2], [[3022, 5060, 1], 35, 385], [[3009, 5063, 1], 1, 11], [[3018, 5047, 1], 35, 420],
  ]) {
    const player = account(t, tile);
    Run.runOf(player).drained.AGILITY = levels;
    assert.equal(Run.runOf(player).xp().agility, paid, String(tile));
  }
  const early = account(t, [3056, 4993, 1]);
  Run.runOf(early).pastFirstPendulum = false;
  Run.runOf(early).drained.AGILITY = 5;
  assert.deepEqual([Run.outcome(Run.runOf(early)).numbers.agility, Run.outcome(Run.runOf(early)).variant], [0, FIRST]);
});

test('a walker who clicked Search on wall spikes disarms them', (t) => {
  const trap = [...Common.wallTraps.values()].find((entry) => entry.id === 7228);
  const [tile] = trap.tiles;
  const player = account(t, [tile[0], tile[1] + 40, 1], { run: false });
  tick(player, tile);
  assert.equal(Run.runOf(player).exit, null, 'the trap leaves the arrival tick to the click');
  Maze().searchTrap({ player, object: trap.object, option: 'Search' });
  ticks(player, 6);
  assert.deepEqual([spam(player), Run.runOf(player).exit], [['You temporarily disarm the trap!'], null]);
});

test('a Ctrl-run onto a trap and off again is running', (t) => {
  const [tile] = trapOf(7227).tiles;
  const player = account(t, [tile[0], tile[1] + 40, 1], { run: false });
  player.getMovementQueue().didRunThisCycle = () => true;
  tick(player, tile);
  assert.equal(player.getMovementQueue().isStepHeld(), false);
});

test('a real logout half-way over an obstacle saves the player in the lobby', (t) => {
  for (const [from, id, x, y, wait] of [[[2982, 5087, 1], 7240, 2983, 5087, 6], [[2958, 5030, 1], 7239, 2958, 5031, 2]]) {
    const player = account(t, from);
    AreaManager.process(player);
    click(player, id, x, y);
    ticks(player, wait);
    assert.ok(Obstacles.isBusy(player));
    // The area is left first and Agility's hook lands what is still running, as Player.onLogout does.
    PluginManager.callArea(player.getArea(), 'leave', player, true);
    Obstacles.completeNow(player);
    assert.deepEqual(at(player), EXIT);
    assert.equal(Run.runOf(player), null);
  }
});

test('logging out during the way out saves the player paid, once, in the lobby', (t) => {
  for (const wait of [3, 5]) {
    const player = account(t, [2969, 5100, 1]);
    Run.runOf(player).drain('AGILITY', 25);
    const before = xp(player, 'AGILITY');
    ticks(player, wait);
    player.isLoggingOut = () => true;
    if (Run.runOf(player)) Run.finish(player, { logout: true });
    Obstacles.completeNow(player);
    ticks(player, 6);
    assert.deepEqual([at(player), xp(player, 'AGILITY') - before, level(player, 'AGILITY')], [EXIT, 45, 60]);
    assert.deepEqual(starts, [], 'no dialogue');
  }
});

test('a player taken elsewhere during the way out is not pulled to the lobby', (t) => {
  const player = account(t, [2969, 5100, 1]);
  ticks(player, 4);
  const away = new Location(3222, 3218, 0);
  player.moveTo(away);
  ticks(player, 6);
  assert.ok(player.getLocation().equals(away));
  assert.equal(Run.runOf(player), null);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

function safeSpot() {
  for (const safe of Common.objectsById.get(7237)) {
    const [x, y] = [safe.getLocation().getX(), safe.getLocation().getY()];
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (Common.standable(x + dx, y + dy, 1)) return { safe, tile: [x + dx, y + dy, 1] };
    }
  }
  return null;
}

for (const [name, random, expected] of [
  ['a clean crack', () => 0, { loot: KIT, text: 'You find a handy Rogue kit.', exitAt: 4, thieving: 60 }],
  ['a lost level', (() => { const rolls = [0.99, 0.9, 0.99]; return () => rolls.shift() ?? 0.99; }),
    { loot: CRATE, text: 'You find a crate of equipment.', exitAt: 4, thieving: 59 }],
  ['a slip', (() => { const rolls = [0.99, 0]; return () => rolls.shift() ?? 0; }),
    { loot: null, text: 'You slip and trigger a trap!', exitAt: 6, thieving: 60 }],
]) {
  test(`the maze safe: ${name}`, (t) => {
    const { safe, tile } = safeSpot();
    const player = account(t, tile);
    require('../plugins/minigames/roguesden/Safes.RoguesDen').crackMaze({ player, object: safe });
    assert.deepEqual([spam(player), player.anims, sounds(player)], [['You start cracking the safe.'], [2247], [1243]]);
    tick(player);
    t.mock.method(Math, 'random', name === 'a clean crack' ? random : random());
    tick(player);
    Math.random.mock.restore();
    assert.equal(spam(player)[1], expected.text);
    assert.equal(level(player, 'THIEVING'), expected.thieving);
    for (const id of [KIT, CRATE]) assert.equal(player.getInventory().getAmount(id), id === expected.loot ? 1 : 0);
    ticks(player, expected.exitAt - 3);
    assert.deepEqual(at(player), tile);
    tick(player);
    assert.deepEqual(at(player), EXIT);
    tick(player);
    assert.deepEqual(starts, [SAFE]);
  });
}

test('a chase keeps its own steps, rounds corners, and gives the guard back', (t) => {
  const { World } = require('../dist/game/World');
  let cycle = World.getProcessCycle();
  t.mock.method(World, 'getProcessCycle', () => cycle);
  // The recorded catch (local 1001704 tick 5476), then three round corners.
  for (const [stand, start, within] of [
    [[3009, 5063, 1], [3012, 5064, 1], 5],
    [[3009, 5070, 1], [3012, 5070, 1], 8],
    [[3008, 5070, 1], [3008, 5067, 1], 10],
    [[3013, 5069, 1], [3011, 5066, 1], 10],
  ]) {
    const guard = new NPC(3191, new Location(3016, 5061, 1));
    guard.setLocation(new Location(...start));
    guard.performAnimation = () => {};
    const player = account(t, stand);
    player.getLocalNpcs().push(guard);
    let caught = 0;
    for (let i = 1; i <= 12 && !caught; i++) {
      cycle++;
      guard.getMovementQueue().process();
      tick(player);
      if (Run.runOf(player).exit) caught = i;
      else assert.equal(guard.isScriptedMovement(), true, 'it does not wander off');
    }
    assert.ok(caught > 0 && caught <= within, `caught on tick ${caught}`);
    cycle++;
    core.TaskManager.process();
    assert.equal(guard.isScriptedMovement(), false, 'free again after the catch');

    const gone = account(t, start);
    gone.getLocalNpcs().push(guard);
    cycle++;
    tick(gone);
    assert.equal(guard.isScriptedMovement(), true);
    Run.finish(gone, { logout: true });
    for (let i = 0; i < 2; i++) { cycle++; core.TaskManager.process(); }
    assert.equal(guard.isScriptedMovement(), false, 'and after the player logs out');
  }
});

test('a guard notices at three tiles, not four, and knocks out whoever it reaches', (t) => {
  const guard = new NPC(3191, new Location(3016, 5061, 1));
  guard.performAnimation = () => {};
  const far = account(t, [3012, 5063, 1]);
  far.getLocalNpcs().push(guard);
  ticks(far, 5);
  assert.equal(guard.getMovementQueue().size?.() ?? 0, 0);
  assert.equal(Run.runOf(far).exit, null);

  const player = account(t, [3015, 5061, 1]);
  player.getLocalNpcs().push(guard);
  tick(player);
  assert.equal(Run.runOf(player).exit, null, 'it notices first');
  tick(player);
  assert.ok(Run.runOf(player).exit);
  assert.deepEqual(player.anims, [836]);
  assert.deepEqual(game(player), []);
});
