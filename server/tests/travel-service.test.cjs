// From server/: node --test tests/travel-service.test.cjs (after yarn build).
// The Travel plugin's events as another plugin uses them: travel:go on its own clock and scene,
// with the caller's `send` receiving every click; cancelling; planning spread over ticks.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
const { createTravel, setTransports } = require('../plugins/world/travel/Trip.Travel');
const { createScene } = require('../plugins/world/travel/Scene.Travel');
const { planTravel, planTravelSlices } = require('../plugins/world/travel/Routes.Travel');

const TRAPDOOR = { x: 3097, y: 3468, z: 0 };
const ROW = [[3096, 3468, 0], [3096, 9867, 0], 'Climb-down Trapdoor', 1581, 1];
const LUMBRIDGE = { x: 3222, y: 3218, z: 0 };
const DRAYNOR_BANK = { x: 3093, y: 3243, z: 0 };
let core; let nextIndex = 1800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi(); core.RegionManager.init();
  for (const name of ['world/Travel', 'world/LocTeleports', 'areas/Misthalin', 'objects/Ladders']) {
    require(`../plugins/${name}.plugin`).register(PluginManager.createApi(`TravelService${name}`));
  }
});

function newPlayer(at) {
  const p = new Player(new PlayerSession({ kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} }));
  p.setUsername(`travelsvc${nextIndex}`).setIndex(nextIndex++); p.setRegistered(true); p.setLocation(new core.Location(at.x, at.y, at.z));
  return p;
}

const tick = (p) => { core.World.processCycle++; core.TaskManager.process(); p.getMovementQueue().process(); core.TaskManager.processRemainingWalkTo(); p.resetUpdating(); };

// Steps the world a tick at a time until the promise settles.
async function pump(p, promise, maxTicks = 200) {
  let settled = false; let value; let error;
  promise.then((v) => { settled = true; value = v; }, (e) => { settled = true; error = e; });
  for (let ticks = 0; !settled && ticks < maxTicks; ticks++) {
    await new Promise(setImmediate);
    if (!settled) tick(p);
    await new Promise(setImmediate);
  }
  assert.ok(settled, `still running after ${maxTicks} ticks`);
  if (error) throw error;
  return value;
}

const click = (sent) => (player, packet) => {
  sent.push(packet);
  assert.equal(packet.type, 'object_option');
  new ObjectActionPacketListener().executeAction(player, packet.id, packet.x, packet.y, undefined, packet.action);
};

test('travel:go runs a trip on the plugin\'s own clock and scene, handing every click to send', async () => {
  setTransports({ columns: ['from', 'to', 'menu', 'id', 'ticks'], transports: { transports: [ROW] } });
  const p = newPlayer({ x: 3096, y: 3468, z: 0 });
  const sent = [];
  const request = { player: p, goal: { x: 3096, y: 9867, z: 0 }, send: click(sent) };
  PluginManager.emitCustomEvent('travel:go', request);
  assert.ok(request.done instanceof Promise, 'the Travel plugin answers with the trip');
  const report = await pump(p, request.done);
  assert.equal(report.result, 'arrived');
  assert.deepEqual(sent.map((packet) => packet.action), ['Open', 'Climb-down']);
  assert.deepEqual([report.x, report.y, report.z], [3096, 9867, 0]);
  assert.equal(report.legs.length, 1);
});

test('a cancelled trip ends at its next tick', async () => {
  const p = newPlayer({ x: 3096, y: 3468, z: 0 });
  const sent = [];
  const request = { player: p, goal: { x: 3096, y: 9867, z: 0 }, send: (player, packet) => { sent.push(packet); request.cancelled = true; } };
  PluginManager.emitCustomEvent('travel:go', request);
  const report = await pump(p, request.done);
  assert.equal(report.result, 'cancelled');
  assert.equal(sent.length, 1, 'nothing is clicked after the cancel');
  assert.deepEqual([report.x, report.y], [3096, 3468]);
});

test('a player who leaves ends the trip', async () => {
  const p = newPlayer({ x: 3096, y: 3468, z: 0 });
  const request = { player: p, goal: { x: 3096, y: 9867, z: 0 }, send: () => p.setRegistered(false) };
  PluginManager.emitCustomEvent('travel:go', request);
  assert.equal((await pump(p, request.done)).result, 'offline');
  setTransports(null);
});

test('planning is spread over ticks within the shared budget and finds the same route', async () => {
  const p = newPlayer(LUMBRIDGE);
  let slept = 0;
  const service = (budgetMs) => createTravel(core, {
    scene: createScene(core),
    sleepTicks: async () => { slept++; core.World.processCycle++; },
    planBudgetMs: () => budgetMs,
  });
  const unbounded = await service(1e9).estimate({ player: p, from: LUMBRIDGE, to: DRAYNOR_BANK });
  assert.ok(unbounded && unbounded.cost > 100, 'Lumbridge to Draynor bank has a route');
  assert.equal(slept, 0, 'a plan inside the budget waits for nothing');
  const sliced = await service(0.000001).estimate({ player: p, from: LUMBRIDGE, to: DRAYNOR_BANK });
  assert.deepEqual(sliced, unbounded);
  assert.ok(slept >= 3, `a plan over the budget carries on next tick (${slept} waits)`);
});

test('avoid keeps a route off the tiles it names', async () => {
  const p = newPlayer(LUMBRIDGE);
  const service = createTravel(core, { scene: createScene(core), sleepTicks: async () => { core.World.processCycle++; }, planBudgetMs: () => 1e9 });
  // A fence round the goal: nothing may step within 3 tiles of it.
  const fenced = (x, y) => Math.max(Math.abs(x - DRAYNOR_BANK.x), Math.abs(y - DRAYNOR_BANK.y)) <= 3
    && Math.max(Math.abs(x - DRAYNOR_BANK.x), Math.abs(y - DRAYNOR_BANK.y)) >= 2;
  const route = await service.estimate({ player: p, from: { x: 3100, y: 3250, z: 0 }, to: DRAYNOR_BANK, avoid: fenced });
  assert.equal(route, null);
});

test('planTravelSlices pauses during a long search and returns planTravel\'s route', () => {
  // A wall at x=130 with its only gap far to the north: the search floods the near side first.
  const BLOCK_WALK = 0x200000;
  const getFlag = (x, y) => (x < 60 || x > 200 || y < 60 || y > 260 || (x === 130 && y < 250) ? BLOCK_WALK : 0);
  const walled = { from: { x: 100, y: 100, z: 0 }, to: { x: 160, y: 100, z: 0 }, goalReach: 0, getFlag, transportsAt: () => [] };
  const whole = planTravel(walled);
  const slices = planTravelSlices(walled);
  let pauses = 0; let step = slices.next();
  while (!step.done) { pauses++; step = slices.next(); }
  assert.deepEqual(step.value, whole);
  assert.ok(whole.steps.some((tile) => tile.x === 130 && tile.y >= 250), 'the route goes through the gap');
  assert.ok(pauses >= 5, `a long search pauses (${pauses} times)`);
  assert.equal(pauses, Math.floor(whole.expansions / 512));
});

test('allow leaves a transport out of the route', async () => {
  setTransports({ columns: ['from', 'to', 'menu', 'id', 'ticks'], transports: { transports: [ROW] } });
  const p = newPlayer({ x: 3096, y: 3468, z: 0 });
  const service = createTravel(core, { scene: createScene(core), sleepTicks: async () => { core.World.processCycle++; }, planBudgetMs: () => 1e9 });
  const trip = { player: p, from: { x: 3096, y: 3468, z: 0 }, to: { x: 3096, y: 9867, z: 0 } };
  assert.equal((await service.estimate(trip)).transports, 1);
  const seen = [];
  assert.equal(await service.estimate({ ...trip, allow: (transport) => { seen.push(transport.menu); return false; } }), null);
  assert.ok(seen.includes('Climb-down Trapdoor'), 'allow is asked about the trapdoor by its menu');
  setTransports(null);
});

test('allow sees a toll gate as its toll, though its transport row says "Open Gate"', async () => {
  // The Al Kharid gate: Open only starts the guard's talk, so a caller that pays no fares leaves it out.
  const p = newPlayer({ x: 3266, y: 3227, z: 0 });
  const service = createTravel(core, { scene: createScene(core), sleepTicks: async () => { core.World.processCycle++; }, planBudgetMs: () => 1e9 });
  const trip = { player: p, from: { x: 3266, y: 3227, z: 0 }, to: { x: 3270, y: 3227, z: 0 } };
  const through = await service.estimate(trip);
  assert.ok(through && through.cost < 20, 'the gate is the short way');
  const menus = [];
  const round = await service.estimate({ ...trip, allow: (transport) => { menus.push(transport.menu); return !/^pay-/i.test(transport.menu); } });
  assert.ok(menus.some((menu) => /^Pay-toll\(10gp\)/.test(menu)), `the gate is offered as its toll (${[...new Set(menus)].slice(0, 4).join(', ')})`);
  assert.ok(round === null || round.cost > 100, 'without it the way is the long one round');
});
