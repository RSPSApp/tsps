// Run after `yarn build`: node --test tests/lizardman-temple-barriers.test.cjs
//
// The Lizardman Temple's mystical barriers against rsprox 3276 (revision 234): a tick facing the
// barrier, a two-tile step through it, then 1 damage, "As you pass the barrier, it saps your
// health." and the barrier's varbit one higher, which drops again 100 ticks later. Orange and
// red damage (10, 20) are the Wiki's.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');

let Barriers, core;
const PlayerHitSounds = require('../plugins/combat/PlayerHitSounds.plugin');
const hooks = { objects: {}, area: null };
let cycle = 1000;

before(() => {
  CachePipeline.initialize();
  RegionManager.init();
  core = PluginManager.getCoreApi();
  const api = {
    core,
    getTaskManager: () => TaskManager,
    onObjectInteraction: (name, actions) => { hooks.objects[name] = actions; },
    registerArea: (area) => { hooks.area = area; },
  };
  core.World.getProcessCycle = () => cycle;
  Barriers = require('../plugins/areas/LizardmanTempleBarriers.plugin');
  Barriers.register(api);
});

function realPlayer(t, x, y) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const p = new Player(null);
  p.setLocation(new Location(x, y, 0));
  p.messages = [];
  p.hits = [];
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(p, 'sendMessage', (text) => { p.messages.push(text); });
  t.mock.method(p, 'isRegistered', () => true);
  // The hit lands at once here, so its hurt voice is heard on the sap tick.
  t.mock.method(p.getCombat().getHitQueue(), 'addPendingDamage', (hits) => {
    for (const h of hits) { p.hits.push(h.getDamage()); h.notifyApplied(h.getDamage()); }
  });
  return p;
}

function tick(p, count = 1) {
  for (let i = 0; i < count; i++) {
    cycle++;
    TaskManager.process();
    hooks.area.process(p);
  }
}

const barrier = (id, x, y) => MapObjects.get(id, new Location(x, y, 0), null);
const at = (p) => [p.getLocation().getX(), p.getLocation().getY()];

function pass(p, object) {
  const loc = object.getLocation();
  const name = ObjectDefinition.forPlayer(object.getId(), p).getName();
  return hooks.objects[name].Pass({ player: p, object, objectId: object.getId(), location: { x: loc.getX(), y: loc.getY(), z: 0 }, handled: false });
}

test('all five barriers are in the map, as "Mystical barrier" with Pass while cool', (t) => {
  const p = realPlayer(t, 1293, 10091);
  for (const [id, x, y] of [[34642, 1292, 10092], [34643, 1297, 10096], [34644, 1308, 10096], [34645, 1317, 10096], [34646, 1325, 10096]]) {
    const object = barrier(id, x, y);
    assert.ok(object, `barrier ${id}`);
    const shown = ObjectDefinition.forPlayer(id, p);
    assert.equal(shown.getName(), 'Mystical barrier');
    assert.equal(shown.getInteractions()[0], 'Pass');
  }
});

test('the corridor barrier (rotation 0): face, step 1293,10091 -> 1293,10093, then the sap (rsprox 3276 ticks 6296-6298)', (t) => {
  const p = realPlayer(t, 1293, 10091);
  const voices = [];
  t.mock.method(PlayerHitSounds, 'playOwnHurtSound', (player) => { voices.push(player); });
  assert.equal(pass(p, barrier(34642, 1292, 10092)), true);
  const face = p.getPositionToFace();
  assert.deepEqual([face.getX(), face.getY()], [1292, 10092], "the loc's own tile: north-west, face_angle 768");
  const trail = [];
  for (let i = 0; i < 3; i++) { tick(p); trail.push([...at(p), p.messages.length, voices.length]); }
  assert.deepEqual(trail, [[1293, 10093, 0, 0], [1293, 10093, 1, 1], [1293, 10093, 1, 1]],
    'the hurt voice with the hit, as synth 520 delay 20 in rsprox 3276');
  assert.deepEqual(voices, [p]);
  assert.deepEqual(p.messages, [Barriers.MESSAGE]);
  assert.deepEqual(p.hits, [1]);
  assert.equal(p.getPacketSender().getVarbit(7942), 1);
  assert.equal(p.getPacketSender().getVarp(2090), 1, 'varp 2090 = 1, as captured');
});

test('a chamber barrier (rotation 3) is crossed east-west: 1296 -> 1298 (rsprox 3276 ticks 6655-6658)', (t) => {
  const p = realPlayer(t, 1296, 10096);
  pass(p, barrier(34643, 1297, 10096));
  tick(p, 3);
  assert.deepEqual(at(p), [1298, 10096]);
  assert.equal(p.getPacketSender().getVarbit(7943), 1);
  assert.equal(p.getPacketSender().getVarp(2090), 64);
  // And back the other way.
  pass(p, barrier(34643, 1297, 10096));
  tick(p, 3);
  assert.deepEqual(at(p), [1296, 10096]);
  assert.equal(p.getPacketSender().getVarbit(7943), 2);
});

test('not beside the barrier: nothing happens', (t) => {
  const p = realPlayer(t, 1295, 10090);
  pass(p, barrier(34642, 1292, 10092));
  tick(p, 3);
  assert.deepEqual(at(p), [1295, 10090]);
  assert.deepEqual(p.messages, []);
});

test('heat: three passes turn it orange (10 damage), three more red (20), capped at 10 (Wiki)', (t) => {
  const p = realPlayer(t, 1309, 10096);
  const object = barrier(34644, 1308, 10096);
  for (let i = 0; i < 8; i++) { pass(p, object); tick(p, 3); }
  assert.deepEqual(p.hits, [1, 1, 1, 10, 10, 10, 20, 20]);
  assert.equal(ObjectDefinition.forPlayer(34644, p).getName(), 'Mystical barrier (red)');
  for (let i = 0; i < 4; i++) { pass(p, object); tick(p, 3); }
  assert.equal(p.getPacketSender().getVarbit(7944), 10);
});

test('each barrier cools by one 100 ticks after its pass, then every 100 ticks (rsprox 3276: 6298 -> 6398)', (t) => {
  const p = realPlayer(t, 1316, 10096);
  const object = barrier(34645, 1317, 10096);
  for (let i = 0; i < 4; i++) { pass(p, object); tick(p, 3); }
  assert.equal(p.getPacketSender().getVarbit(7945), 4);
  assert.equal(ObjectDefinition.forPlayer(34645, p).getName(), 'Mystical barrier (orange)');
  // The last sap landed on the second of its pass's three ticks, so 1 tick of the minute is gone:
  // 98 more keep it at 4 and the 99th, 100 ticks after the sap, drops it.
  tick(p, 98);
  assert.equal(p.getPacketSender().getVarbit(7945), 4);
  tick(p, 1);
  assert.equal(p.getPacketSender().getVarbit(7945), 3);
  tick(p, 300);
  assert.equal(p.getPacketSender().getVarbit(7945), 0);
  assert.equal(ObjectDefinition.forPlayer(34645, p).getName(), 'Mystical barrier');
});

test('the temple Area covers the entrance and all three chambers', () => {
  for (const [x, y] of [[1292, 10057], [1293, 10091], [1290, 10098], [1312, 10094], [1331, 10098]]) {
    assert.equal(hooks.area.getBoundaries().some((b) => b.inside(new Location(x, y, 0))), true, `${x},${y}`);
  }
});

test('a player who leaves the temple finds it cooled on coming back', (t) => {
  const p = realPlayer(t, 1324, 10096);
  const object = barrier(34646, 1325, 10096);
  for (let i = 0; i < 3; i++) { pass(p, object); tick(p, 3); }
  assert.equal(p.getPacketSender().getVarbit(7946), 3);
  cycle += 250; // away for 250 ticks: the last pass's minute and one more are up
  hooks.area.postEnter(p);
  assert.equal(p.getPacketSender().getVarbit(7946), 1);
});
