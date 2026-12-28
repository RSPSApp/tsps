// Run after `yarn build`: node --test tests/wgs-quest-npcs-by-square.test.cjs
// While Guthix Sleeps: Idria at McGrubor's Wood and the two suspects at Draynor are placed as the player enters the map
// square, which happens once at its edge, so it must work from every side. Real engine: every plugin loaded, a real Player.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { World } = require('../dist/game/World');

const WOOD_IDRIA = 13542, SPY = 13545, OUTSIDER = 13555;
let core;
let next = 2940;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('wgssquare' + p.getIndex());
  p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setAttribute('quest.while_guthix_sleeps.stage', stage);
  p.setLocation(new core.Location(3222, 3218, 0));
  p.needsPlacement = false;
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return p;
}
function enter(p, x, y) {
  const previous = p.getLocation().clone();
  p.setLocation(new core.Location(x, y, 0));
  PM.emitPlayerMapSquareChange({ player: p, previous, location: p.getLocation() });
}
const mine = (p) => {
  World.processPendingNpcs?.();
  const all = new Set([...(World.getNpcs?.() ?? []), ...(World.getAddNPCQueue?.() ?? [])].filter(Boolean));
  return [...all].filter((n) => [WOOD_IDRIA, SPY, OUTSIDER].includes(n.getId()) && n.getOwner?.() === p).map((n) => n.getId()).sort();
};

test("Idria waits at McGrubor's Wood whichever side the player comes from", (t) => {
  const p = actor(t, 210);
  for (const [x, y, side] of [[2687, 3490, 'east, from Seers\' Village'], [2657, 3519, 'north'], [2650, 3456, 'south'], [2624, 3500, 'west']]) {
    enter(p, x, y);
    assert.deepEqual(mine(p), [WOOD_IDRIA], side);
    enter(p, 2700, 3490);
    assert.deepEqual(mine(p), [], 'gone once the player has left');
  }
});

test('the suspects are at Draynor whichever side the player comes from', (t) => {
  const p = actor(t, 230);
  for (const [x, y, side] of [[3135, 3250, 'east, from Lumbridge'], [3100, 3263, 'north'], [3100, 3200, 'south'], [3072, 3250, 'west']]) {
    enter(p, x, y);
    assert.deepEqual(mine(p), [SPY, OUTSIDER], side);
    enter(p, 3140, 3250);
    assert.deepEqual(mine(p), [], 'gone once the player has left');
  }
});
