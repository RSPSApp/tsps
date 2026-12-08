// From server/: node --test tests/travel-reach.test.cjs (after yarn build).
// The Travel plugin on the real map: places nobody or not this player can get to, dungeons
// reached by their entrance, and skills:gathering between two swings of a slow pickaxe.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
const { createPockets } = require('../plugins/world/travel/Pockets.Travel');

const BURTHORPE = { x: 2931, y: 3536, z: 0 };
const CAGE = { x: 2601, y: 3277, z: 0 };
const ROCK = { id: 10943, x: 3286, y: 3364 };
const avoid = () => false;
const free = (transport) => !/^pay-/i.test(transport.menu);
let core; let nextIndex = 1800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi(); core.RegionManager.init();
  for (const name of ['world/Travel', 'skills/Mining']) require(`../plugins/${name}.plugin`).register(PluginManager.createApi(`TravelReach${name}`));
  PluginManager.emitCustomEvent('travel:prepare', { at: BURTHORPE, avoid });
});

function newPlayer(at) {
  const p = new Player(new PlayerSession({ kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} }));
  p.setUsername(`treach${nextIndex}`).setIndex(nextIndex++); p.setRegistered(true); p.setLocation(new core.Location(at.x, at.y, at.z));
  return p;
}

async function tick(p) {
  core.World.processCycle++; core.TaskManager.process();
  if (p) { p.getMovementQueue().process(); core.TaskManager.processRemainingWalkTo(); p.resetUpdating(); }
  for (let i = 0; i < 3; i++) await new Promise(setImmediate);
}

/** Asks a travel event and ticks the world until it has answered. */
async function ask(name, request, max = 600) {
  PluginManager.emitCustomEvent(name, request);
  let settled = null;
  request.done.then((value) => { settled = { value }; }, (error) => { settled = { error }; });
  for (let i = 0; i < max && !settled; i++) await tick();
  assert.ok(settled, `${name} still running after ${max} ticks`);
  if (settled.error) throw settled.error;
  return settled.value;
}

test('two searches that flood the same room at once both find its way in', () => {
  // A room of 60 x 60 tiles in solid rock, with a ladder into it from the open.
  const inRoom = (x, y) => x >= 100 && x < 160 && y >= 100 && y < 160;
  const getFlag = (x, y) => (inRoom(x, y) || x >= 1000 ? 0 : 0x100);
  const ladder = { from: [2000, 2000, 0], to: [110, 110, 0] };
  const make = () => createPockets({ getFlag, isDoor: () => false, transports: [ladder], limit: 4000 });
  const alternate = (searches) => {
    const answers = [];
    while (answers.filter(Boolean).length < searches.length) {
      searches.forEach((search, i) => {
        if (answers[i]) return;
        const { done, value } = search.next();
        if (done) answers[i] = { value };
      });
    }
    return answers.map((answer) => answer.value);
  };
  const pockets = make();
  assert.deepEqual(alternate([pockets.closed({ x: 120, y: 120, z: 0 }, () => true), pockets.closed({ x: 130, y: 130, z: 0 }, () => true)]), [false, false]);
  assert.deepEqual(alternate([make().closed({ x: 120, y: 120, z: 0 }, () => false)]), [true], 'with the ladder out of use it is closed');
});

test('travel:cut-off tells the zoo\'s monkey cage from open ground', async () => {
  assert.deepEqual(await ask('travel:cut-off', { tiles: [CAGE, BURTHORPE] }), [true, false]);
});

test('travel:estimate: a place this player has no way to is cut off, a dungeon is reached by its ladder', async () => {
  const estimate = (to) => ({ player: newPlayer(BURTHORPE), from: BURTHORPE, to, exact: true, avoid, allow: free });
  const karamja = estimate({ x: 2812, y: 3182, z: 0 });
  assert.equal(await ask('travel:estimate', karamja), null, 'the ship asks a fare');
  assert.equal(karamja.cutOff, true);
  const caves = estimate({ x: 3153, y: 9546, z: 0 });
  const { cost } = await ask('travel:estimate', caves);
  assert.ok(cost > 0 && cost < 700, `Lumbridge Swamp Caves: ${cost}`);
  assert.notEqual(caves.cutOff, true);
});

test('skills:gathering holds through the 8 ticks between a bronze pickaxe\'s swings, and ends when stopped', async () => {
  const gathering = (player) => { const request = { player, active: false }; PluginManager.emitCustomEvent('skills:gathering', request); return request.active; };
  const player = newPlayer({ x: 3285, y: 3365, z: 0 });
  player.getInventory().adds(core.ItemIdentifiers.BRONZE_PICKAXE, 1);
  assert.equal(gathering(player), false);
  const random = Math.random;
  Math.random = () => 0.999;
  try {
    new ObjectActionPacketListener().executeAction(player, ROCK.id, ROCK.x, ROCK.y, undefined, 'Mine');
    for (let i = 0; i < 5; i++) await tick(player);
    for (let i = 0; i < 20; i++) { await tick(player); assert.equal(gathering(player), true, `tick ${i}`); }
    PluginManager.emitCustomEvent('player:interaction-cleared', { player });
    assert.equal(gathering(player), false);
  } finally { Math.random = random; }
});
