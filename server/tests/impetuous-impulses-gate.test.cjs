// Run after `yarn build`: node --test tests/impetuous-impulses-gate.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
const plugin = require('../plugins/minigames/ImpetuousImpulses.plugin');
const Gate = plugin._test.gate;
const core = PluginManager.getCoreApi();
const { GameObject, Location, MapObjects, ObjectManager, Skill, TaskManager } = core;
const ZANARIS = new Location(2425, 4436, 0);
const DRAYNOR = Gate.FIELDS.findIndex(([x, y]) => x === 3115 && y === 3273);
const DRAYNOR_VIEW = [3107, 3283];
const at = (index) => index * Gate.ROTATION_MS;
const idAt = (x, y) => MapObjects.getType(new Location(x, y, 0), 10, null)?.getId() ?? null;
const ticks = (n) => { for (let tick = 0; tick < n; tick++) TaskManager.process(); };
let leagueArea = null;
const dialogues = [];
const entered = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.RegionManager.init();
  const api = PluginManager.createApi('ImpetuousImpulsesGateTest');
  plugin.register(api);
  api.onCustomEvent('league:area-at', (query) => { if (leagueArea) Object.assign(query, leagueArea); });
  api.onCustomEvent('league:areas', (query) => { if (leagueArea) query.unlocked = []; });
  api.onCustomEvent('npc-dialogue:start', (request) => { dialogues.push(request); request.handled = true; });
  api.onCustomEvent('impetuous-impulses:entered', (event) => entered.push(event));
});

after(() => Gate.shutdown());

function player(t, at = ZANARIS) {
  const p = new Player(null, at.clone());
  p.setRegistered(true);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write() {}, isTileInScene: () => false }));
  return p;
}

function impling() {
  return core.NPC.create(core.NpcIdentifiers.WANDERING_IMPLING, ZANARIS.clone());
}

test('the gate lays the captured 3x3 over every rotating field for 15 minutes, then sleeps and puts the wheat back', () => {
  for (let index = 0; index < Gate.FIELDS.length; index++) {
    const [x, y] = Gate.FIELDS[index];
    Gate.shutdown();
    core.RegionManager.loadMapFiles(x, y);
    const wheat = Gate.LAYOUT.map(([dx, dy]) => idAt(x + dx, y + dy));
    assert.ok(wheat.every((id) => id !== null), `field ${x},${y} is wheat`);
    Gate.move(at(index));
    assert.deepEqual(Gate.current().field, Gate.FIELDS[index]);
    assert.deepEqual(Gate.LAYOUT.map(([dx, dy]) => idAt(x + dx, y + dy)), Gate.LAYOUT.map(([, , id]) => id), `field ${x},${y}`);
    Gate.move(at(index) + Gate.STAY_MS - 1);
    assert.deepEqual(Gate.current().field, Gate.FIELDS[index], 'still up just before 15 minutes');
    Gate.move(at(index) + Gate.STAY_MS);
    assert.equal(Gate.current(), null, 'asleep after 15 minutes');
    assert.deepEqual(Gate.LAYOUT.map(([dx, dy]) => idAt(x + dx, y + dy)), wheat, `field ${x},${y} restored`);
  }
  assert.deepEqual(Gate.fieldAt(at(Gate.FIELDS.length)), Gate.FIELDS[0], 'the rotation wraps');
});

test('the glimpse stands the player where the capture does, or on an open tile at an unrecorded field', () => {
  const recorded = new Set(['3115,3273', '3703,2975', '3212,3345']);
  for (const field of Gate.FIELDS) {
    if (recorded.has(field.join(','))) continue;
    core.RegionManager.loadMapFiles(field[0], field[1]);
    const [x, y] = Gate.viewTile(field);
    const tile = new Location(x, y, 0);
    assert.equal(core.RegionManager.blocked(tile, null), false, `${field} -> ${x},${y} is open`);
    assert.equal(MapObjects.getType(tile, 10, null), null, `${field} -> ${x},${y} has no loc`);
  }
  assert.deepEqual(Gate.viewTile(Gate.FIELDS[DRAYNOR]), DRAYNOR_VIEW);
  assert.deepEqual(Gate.viewTile([3703, 2975]), [3699, 2967]);
  assert.deepEqual(Gate.viewTile([3212, 3345]), [3203, 3341]);
});

test('the gate stays laid between checks, and a wheat that respawns on one of its tiles is laid over again', () => {
  Gate.shutdown();
  Gate.move(at(DRAYNOR));
  const others = Gate.current().pieces.filter(({ placed }) => placed.getId() !== 24988).map(({ placed }) => placed);
  const centre = new Location(3115, 3273, 0);
  ObjectManager.register(new GameObject(15506, centre.clone(), 10, 0, null), true);
  assert.equal(idAt(3115, 3273), 15506);
  Gate.move(at(DRAYNOR) + 1);
  assert.equal(idAt(3115, 3273), 24988);
  const after = Gate.current().pieces.filter(({ placed }) => placed.getId() !== 24988).map(({ placed }) => placed);
  assert.ok(after.length === 8 && after.every((placed, i) => placed === others[i]),
    'the other eight pieces are the same locs: the gate is repaired, not laid again');
});

test('a check while the gate is up sends nothing', (t) => {
  Gate.shutdown();
  Gate.move(at(DRAYNOR));
  const calls = [];
  for (const name of ['replaceInPlace', 'register', 'deregister']) t.mock.method(ObjectManager, name, () => calls.push(name));
  for (let n = 1; n <= 20; n++) Gate.move(at(DRAYNOR) + n * 3000);
  assert.deepEqual(calls, []);
});

test('Check-gates on the impling plays the capture\'s glimpse of the gate and brings the player back', (t) => {
  Gate.move(at(DRAYNOR));
  const p = player(t), sender = p.getPacketSender(), cameras = [];
  t.mock.method(sender, 'sendCameraMoveTo', (x, y, height, rates) => { cameras.push([x, y, height, rates.rate]); return sender; });
  const npc = impling();
  assert.equal(PluginManager.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), clickType: 3, handled: false }), true);
  ticks(4);
  assert.equal(sender.getVarbit(12393), 1, 'busy');
  assert.equal(sender.getVarbit(542), 1, 'cutscene on');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], DRAYNOR_VIEW, 'out at the circle, where 67 stands them');
  assert.equal(p.isUntargetable(), true);
  ticks(26);
  assert.deepEqual(cameras, [[3111, 3269, 80, 232], [3104, 3262, 2000, 5], [3114, 3260, 2000, 5], [3124, 3262, 2000, 5]]);
  assert.ok(p.getLocation().equals(ZANARIS), 'back where they clicked');
  assert.equal(sender.getVarbit(542), 0, 'cutscene off');
  assert.equal(sender.getVarbit(12393), 0, 'busy off');
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(p.isUntargetable(), false);
  assert.equal(p.getAttribute(Gate.RETURN_ATTRIBUTE), null);
});

test('a save mid-glimpse comes back in Zanaris at the next login; a logout is saved there too', (t) => {
  Gate.move(at(DRAYNOR));
  const p = player(t);
  Gate.checkGates({ player: p, npc: impling() });
  ticks(6);
  const save = PlayerSave.fromPlayer(p);
  const loaded = player(t, new Location(...DRAYNOR_VIEW, 0));
  save.applyToPlayer(loaded);
  loaded.setLocation(new Location(...DRAYNOR_VIEW, 0));
  Gate.login({ player: loaded });
  assert.ok(loaded.getLocation().equals(ZANARIS), 'a crash mid-glimpse logs in where they clicked');
  assert.equal(loaded.getAttribute(Gate.RETURN_ATTRIBUTE), null);
  Gate.logout({ player: p });
  assert.ok(p.getLocation().equals(ZANARIS));
  assert.equal(p.isUntargetable(), false);
  ticks(4);
});

test('a player moved during the glimpse (a death\'s respawn) is not pulled back', (t) => {
  Gate.move(at(DRAYNOR));
  const p = player(t);
  Gate.checkGates({ player: p, npc: impling() });
  ticks(10);
  p.moveTo(new Location(3222, 3218, 0));
  ticks(20);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3222, 3218]);
  assert.equal(p.isUntargetable(), false);
  assert.equal(p.getAttribute(Gate.RETURN_ATTRIBUTE), null);
});

test('a player moved during the glimpse who logs out is saved where they are', (t) => {
  Gate.move(at(DRAYNOR));
  const p = player(t);
  Gate.checkGates({ player: p, npc: impling() });
  ticks(10);
  p.moveTo(new Location(3222, 3218, 0));
  Gate.logout({ player: p });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3222, 3218]);
  assert.equal(p.getAttribute(Gate.RETURN_ATTRIBUTE), null);
  ticks(20);
});

test('on a league world a gate in a locked area is refused with the captured message', (t) => {
  Gate.move(at(DRAYNOR));
  leagueArea = { area: 7, name: 'Asgarnia' };
  t.after(() => { leagueArea = null; });
  const p = player(t), messages = [];
  t.mock.method(p, 'sendMessage', (message) => messages.push(message));
  assert.equal(Gate.checkGates({ player: p, npc: impling() }), true);
  assert.deepEqual(messages, ["Your teleport is blocked as you haven't unlocked access to the <col=ff0000>Asgarnia</col> area."]);
  ticks(6);
  assert.ok(p.getLocation().equals(ZANARIS), 'no glimpse');
});

test('while the gate sleeps, Talk-to plays the asleep branch and Check-gates its last line', (t) => {
  Gate.move(at(DRAYNOR) + Gate.STAY_MS);
  const p = player(t);
  dialogues.length = 0;
  const npc = impling();
  assert.equal(PluginManager.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), clickType: 1, handled: false }), true);
  assert.equal(dialogues[0].variant, 'no-crop-circle-available');
  Gate.checkGates({ player: p, npc });
  assert.equal(dialogues[1].variant, 'no-crop-circle-available');
  assert.deepEqual(dialogues[1].select(['a', 'b', 'asleep']), ['asleep']);
  ticks(6);
  assert.ok(p.getLocation().equals(ZANARIS), 'no glimpse');
});

test('Talk-to\'s cutscene step plays the same glimpse', (t) => {
  Gate.move(at(DRAYNOR));
  const p = player(t);
  const event = { player: p, npcId: core.NpcIdentifiers.WANDERING_IMPLING, stepId: 'fhFwYg', handled: false };
  Gate.cutsceneStep(event);
  assert.equal(event.handled, true);
  ticks(4);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], DRAYNOR_VIEW);
  ticks(26);
  assert.ok(p.getLocation().equals(ZANARIS));
});

test('Enter on the roaming centre takes a Hunter 17 player to Puro-Puro, remembering the field', (t) => {
  Gate.move(at(DRAYNOR));
  Gate.shutdown({ stopCalledOff: true });
  assert.ok(Gate.current());
  const centre = Gate.current().pieces.find(({ placed }) => placed.getId() === 24988).placed;
  const low = player(t, new Location(3115, 3272, 0)), messages = [];
  t.mock.method(low, 'sendMessage', (message) => messages.push(message));
  low.getSkillManager().setMaxLevel(Skill.HUNTER, 16, false);
  PluginManager.emitObjectInteraction({ player: low, object: centre, objectId: 24988, clickType: 1, handled: false });
  assert.deepEqual(messages, ['You need a Hunter level of 17 to enter Puro-Puro.']);
  const p = player(t, new Location(3115, 3272, 0));
  p.getSkillManager().setMaxLevel(Skill.HUNTER, 17, false);
  entered.length = 0;
  assert.equal(PluginManager.emitObjectInteraction({ player: p, object: centre, objectId: 24988, clickType: 1, handled: false }), true);
  ticks(14);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2591, 4319]);
  assert.deepEqual(p.getAttribute(plugin._test.ENTRY_ATTRIBUTE), [3115, 3273, 0]);
  assert.equal(entered[0]?.mainland, true);
  plugin._test.moveToField(p);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3115, 3273], 'the exit goes back to that field');
});
