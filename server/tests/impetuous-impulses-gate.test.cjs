// Run after `yarn build`: node --test tests/impetuous-impulses-gate.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const Gate = require('../plugins/minigames/impetuousimpulses/Gate.ImpetuousImpulses');
const core = PluginManager.getCoreApi();
const { Location, MapObjects, TaskManager } = core;
const ZANARIS = new Location(2425, 4436, 0);
const DRAYNOR = Gate.FIELDS.findIndex(([x, y]) => x === 3115 && y === 3273);
const at = (index) => index * Gate.ROTATION_MS;
const idAt = (x, y) => MapObjects.getType(new Location(x, y, 0), 10, null)?.getId() ?? null;
let leagueArea = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.RegionManager.init();
  const api = PluginManager.createApi('ImpetuousImpulsesGateTest');
  Gate(api);
  api.onCustomEvent('league:area-at', (query) => { if (leagueArea) Object.assign(query, leagueArea); });
  api.onCustomEvent('league:areas', (query) => { if (leagueArea) query.unlocked = []; });
});

after(() => Gate.shutdown());

function player(t) {
  const p = new Player(null, ZANARIS.clone());
  p.setRegistered(true);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write() {}, isTileInScene: () => false }));
  return p;
}

test('the gate lays the captured 3x3 circle over every rotating field and puts the wheat back', () => {
  for (let index = 0; index < Gate.FIELDS.length; index++) {
    const [x, y] = Gate.FIELDS[index];
    Gate.shutdown();
    core.RegionManager.loadMapFiles(x, y);
    const before = Gate.LAYOUT.map(([dx, dy]) => idAt(x + dx, y + dy));
    assert.ok(before.every((id) => id !== null), `field ${x},${y} is wheat`);
    Gate.move(at(index));
    assert.deepEqual(Gate.current().field, Gate.FIELDS[index]);
    assert.deepEqual(Gate.LAYOUT.map(([dx, dy]) => idAt(x + dx, y + dy)), Gate.LAYOUT.map(([, , id]) => id), `field ${x},${y}`);
    Gate.move(at(index + 1));
    assert.deepEqual(Gate.LAYOUT.map(([dx, dy]) => idAt(x + dx, y + dy)), before, `field ${x},${y} restored`);
  }
  assert.deepEqual(Gate.fieldAt(at(Gate.FIELDS.length)), Gate.FIELDS[0], 'the rotation wraps');
});

test('Check-gates on the impling plays the capture\'s glimpse of the gate and brings the player back', (t) => {
  Gate.move(at(DRAYNOR));
  const p = player(t), sender = p.getPacketSender(), cameras = [];
  t.mock.method(sender, 'sendCameraMoveTo', (x, y, height, rates) => { cameras.push([x, y, height, rates.rate]); return sender; });
  const npc = core.NPC.create(core.NpcIdentifiers.WANDERING_IMPLING, ZANARIS.clone());
  const handled = PluginManager.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), clickType: 3, handled: false });
  assert.equal(handled, true);
  for (let tick = 0; tick < 4; tick++) TaskManager.process();
  assert.equal(sender.getVarbit(12393), 1, 'busy');
  assert.equal(sender.getVarbit(542), 1, 'cutscene on');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3111, 3269], 'out at the circle');
  for (let tick = 4; tick < 30; tick++) TaskManager.process();
  assert.deepEqual(cameras, [[3111, 3269, 80, 232], [3104, 3262, 2000, 5], [3114, 3260, 2000, 5], [3124, 3262, 2000, 5]]);
  assert.ok(p.getLocation().equals(ZANARIS), 'back where they clicked');
  assert.equal(sender.getVarbit(542), 0, 'cutscene off');
  assert.equal(sender.getVarbit(12393), 0, 'busy off');
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
});

test('a logout mid-glimpse is saved where the player clicked', (t) => {
  Gate.move(at(DRAYNOR));
  const p = player(t);
  Gate.checkGates({ player: p });
  for (let tick = 0; tick < 6; tick++) TaskManager.process();
  assert.equal(p.getLocation().equals(ZANARIS), false);
  Gate.logout({ player: p });
  assert.ok(p.getLocation().equals(ZANARIS));
  for (let tick = 0; tick < 4; tick++) TaskManager.process();
});

test('on a league world a gate in a locked area is refused with the captured message', (t) => {
  Gate.move(at(DRAYNOR));
  leagueArea = { area: 7, name: 'Asgarnia' };
  t.after(() => { leagueArea = null; });
  const p = player(t), messages = [];
  t.mock.method(p, 'sendMessage', (message) => messages.push(message));
  assert.equal(Gate.checkGates({ player: p }), true);
  assert.deepEqual(messages, ["Your teleport is blocked as you haven't unlocked access to the <col=ff0000>Asgarnia</col> area."]);
  for (let tick = 0; tick < 6; tick++) TaskManager.process();
  assert.ok(p.getLocation().equals(ZANARIS), 'no glimpse');
});

test('Talk-to\'s cutscene step plays the same glimpse', (t) => {
  Gate.move(at(DRAYNOR));
  const p = player(t);
  const event = { player: p, npcId: core.NpcIdentifiers.WANDERING_IMPLING, stepId: 'fhFwYg', handled: false };
  Gate.cutsceneStep(event);
  assert.equal(event.handled, true);
  for (let tick = 0; tick < 4; tick++) TaskManager.process();
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3111, 3269]);
  for (let tick = 4; tick < 30; tick++) TaskManager.process();
  assert.ok(p.getLocation().equals(ZANARIS));
});
