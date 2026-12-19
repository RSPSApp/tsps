// Run after `yarn build`: node --test tests/multi-icon-walking.test.cjs
// The multi-combat icon (varbit 4605) is sent only when it changes. Its varp (1021) makes the
// client redraw the whole gameframe, so flipping it on every step froze phones in Falador.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { Location } = require('../dist/game/model/Location');
const { Boundary } = require('../dist/game/model/Boundary');
const { Area } = require('../dist/game/model/areas/Area');
const { AreaManager } = require('../dist/game/model/areas/AreaManager');
const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
const WildernessPlugin = require('../plugins/areas/Wilderness.plugin');

before(() => CachePipeline.initialize(path.resolve(__dirname, '..')));

function walker(t, location) {
  const player = new Player(null, location);
  player.setUsername('multi_walker');
  player.setRegistered(true);
  t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  const sent = [];
  t.mock.method(player.getPacketSender(), 'sendMultiIcon', function (value) { sent.push(value); return this; });
  t.after(() => player.setArea(null));
  return { player, sent };
}

/** Registers a test area; the lookup index keys on area and boundary counts, so it is reset. */
function addArea(t, area) {
  AreaManager.areas.push(area);
  AreaManager.areaSearchIndex = null;
  t.after(() => { AreaManager.areas.splice(AreaManager.areas.indexOf(area), 1); AreaManager.areaSearchIndex = null; });
}

/** The Wilderness plugin's area rules, as its areas run them. */
let rulesOnce = null;
function wildernessRules() {
  if (rulesOnce) return rulesOnce;
  const handlers = {};
  WildernessPlugin.register(new Proxy({ core: PluginManager.getCoreApi(),
    emitCustomEvent() {}, getPluginConfig: () => ({}), getTaskManager: () => ({ submit() {} }),
    onCustomEvent: (name, handler) => { handlers[name] = handler; } },
  { get: (target, key) => target[key] ?? (() => undefined) }));
  const request = { rules: null };
  handlers['wilderness:rules'](request);
  return (rulesOnce = request.rules);
}

/** One game cycle's step: the move's own sync, then the area tick. */
function step(player, x, y, z = 0) {
  player.setLocation(new Location(x, y, z));
  player.getMovementQueue().syncWildernessStateForMovedPlayer();
  AreaManager.process(player);
}

test('walking through Falador sends the multi-combat icon once, and clears it on the way out', (t) => {
  assert.equal(Wilderness.isMulti(2965, 3380), true, 'central Falador is multi-combat');
  assert.equal(Wilderness.isMulti(3222, 3218), false, 'Lumbridge is not');
  const { player, sent } = walker(t, new Location(2965, 3380, 0));
  for (let i = 0; i < 6; i++) step(player, 2965 + i, 3380);
  assert.deepEqual(sent, [1]);
  step(player, 3222, 3218);
  step(player, 3223, 3218);
  assert.equal(player.getMultiIcon(), 0);
  assert.deepEqual(sent, [1, 0]);
});

test('a multi-combat area on Wilderness ground outside the mapped zones keeps the icon steady', (t) => {
  // Single-combat Wilderness ground, made multi by its own area as the boss caves are.
  const [x, y] = [3100, 3530];
  assert.equal(Wilderness.isInLocation(new Location(x, y, 0)), true);
  assert.equal(Wilderness.isMulti(x, y), false);
  const rules = wildernessRules();
  class Cave extends Area {
    isMulti() { return true; }
    process(mobile) { rules.process(mobile); }
  }
  const cave = new Cave([new Boundary(x - 10, x + 10, y - 5, y + 5, 0)]);
  addArea(t, cave);
  const { player, sent } = walker(t, new Location(x, y, 0));
  for (let i = 0; i < 5; i++) step(player, x + i, y);
  assert.equal(player.getArea(), cave);
  assert.deepEqual(sent, [1]);
});

test('crossing a Wilderness multi border sends the icon before the PvP layout script that reads it', (t) => {
  // Script 386 places the level block by varbit 4605; live sends the varbit first on that tick.
  const y = 3530;
  assert.equal(Wilderness.levelAt(3135, y), Wilderness.levelAt(3136, y), 'the same level either side');
  assert.equal(Wilderness.isMulti(3135, y), false);
  assert.equal(Wilderness.isMulti(3136, y), true);
  const rules = wildernessRules();
  class Wild extends Area { process(mobile) { rules.process(mobile); } }
  const wild = new Wild([new Boundary(3115, 3155, 3525, 3535, 0)]);
  addArea(t, wild);
  const { player } = walker(t, new Location(3132, y, 0));
  const log = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, 'sendMultiIcon', function (value) { log.push(`multi=${value}`); return this; });
  t.mock.method(sender, 'sendClientScript', function (id) { log.push(`script${id}`); return this; });
  for (let x = 3132; x <= 3135; x++) step(player, x, y);
  assert.equal(player.getArea(), wild);
  log.length = 0;
  step(player, 3136, y);
  assert.deepEqual(log.filter((e) => e === 'multi=1' || e === 'script386'), ['multi=1', 'script386']);
  log.length = 0;
  step(player, 3135, y);
  assert.deepEqual(log.filter((e) => e === 'multi=0' || e === 'script386'), ['multi=0', 'script386'],
    'walking back out lays it out again for the icon going off');
});
