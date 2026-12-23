// Run after yarn build: node --test tests/hunter-deadfall-lure.test.cjs
// A deadfall lures whatever deadfall creature is near it, wherever it stands. Varlamore has both pyre foxes
// (Avium Savannah) and wild kebbits (north of Auburnvale); a trap west of x 2000 used to lure only pyre foxes,
// so Auburnvale deadfalls never caught anything and collapsed.
const assert = require('node:assert/strict');
const { before, afterEach, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const C = require('../plugins/skills/hunter/Context.Hunter');
const SkillingTimer = require('../plugins/skills/SkillingTimer');
const { H } = C;
const Traps = require('../plugins/skills/hunter/Traps.Hunter');
let core, index = 9300, nearbyNpcs = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  H.data = require('../plugins/skills/hunter/Data.Hunter').build(core);
  H.api = { emitCustomEvent() {} };
  // Isolate placement physics and the world's NPC/sound fan-out; actor, inventory, timers and trap logic are real.
  H.core = { ...core,
    MapObjects: { getType: () => null, exists: () => true }, RegionManager: { blocked: () => false },
    ObjectManager: { register() {}, deregister() {}, objectsAt: () => [] },
    Sounds: { playAreaSound() {} },
    World: { ...core.World, getRemovedObjects: () => [], getNearbyNpcsForUpdate: () => nearbyNpcs,
      getNearbyPlayersForUpdate: () => [] },
  };
});
afterEach(() => { H.traps.clear(); H.actions.clear(); H.players.clear(); H.reserved.clear(); H.hidden.clear(); nearbyNpcs = []; });

function actor(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++); p.setUsername('deadfall' + p.getIndex()); p.setRegistered(true);
  p.needsPlacement = false;
  p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 99).setMaxLevel(core.Skill.HUNTER, 99);
  p.getInventory().adds(core.ItemIdentifiers.KNIFE, 1); p.getInventory().adds(core.ItemIdentifiers.LOGS, 1);
  t.mock.method(p.getMovementQueue(), 'canWalk', () => false);
  return p;
}

function tick() { H.tick++; SkillingTimer.step('hunter'); C.processActions(); }

/** Sets up a deadfall on a boulder at (x, y), the player standing south of it. */
function deadfallAt(t, x, y) {
  const p = actor(t);
  const base = new core.GameObject(core.CacheDefinitions.getLocId('hunting_deadfall_boulder'), new core.Location(x, y, 0), 10, 1, p.getPrivateArea());
  p.setLocation(new core.Location(x, y - 1, 0));
  Traps.lay(p, 'deadfall', base.getLocation(), base);
  for (let i = 0; i < 3; i++) tick();
  const trap = [...H.traps].find(entry => entry.player === p);
  assert.ok(trap, 'the deadfall stands');
  return trap;
}

function prey(npcId, at) {
  return { getId: () => npcId, getLocation: () => at, getPrivateArea: () => null, isRegistered: () => true, isVisible: () => true,
    getHitpoints: () => 10, isDyingFunction: () => false, getCombat: () => ({ getTarget: () => null, getAttacker: () => null }),
    getMovementQueue: () => ({ reset() {} }) };
}

/** Whether an idle deadfall at (x, y) starts luring the NPC standing two tiles east of it. */
function lures(t, x, y, npcId) {
  t.mock.method(core.PathFinder, 'calculateWalkRoute', () => {});
  const trap = deadfallAt(t, x, y);
  nearbyNpcs = [prey(npcId, trap.location.clone().add(2, 0))];
  H.tick = trap.next;
  Traps.process();
  const state = trap.state;
  H.traps.clear(); H.reserved.clear();
  return state;
}

test('a deadfall north of Auburnvale lures the wild kebbits there', t => {
  // A wild kebbit spawn north of Auburnvale (npc-spawns.json: 1378, 3385).
  assert.equal(lures(t, 1376, 3385, core.NpcIdentifiers.WILD_KEBBIT), 'luring');
});

test('deadfalls still lure pyre foxes in Avium Savannah and kebbits in Piscatoris', t => {
  assert.equal(lures(t, 1613, 3002, core.NpcIdentifiers.PYRE_FOX), 'luring');
  assert.equal(lures(t, 2306, 3541, core.NpcIdentifiers.WILD_KEBBIT), 'luring');
});

// rsprox 242/900298: stands on tick 61, the fox beside it turns to it on 74, and it closes on 75.
test('a deadfall first looks for prey 13 ticks after it stands, then at the shared pace', t => {
  t.mock.method(core.PathFinder, 'calculateWalkRoute', () => {});
  const p = actor(t), at = new core.Location(1613, 3002, 0);
  const base = new core.GameObject(core.CacheDefinitions.getLocId('hunting_deadfall_boulder'), at, 10, 1, p.getPrivateArea());
  p.setLocation(new core.Location(1613, 3001, 0));
  Traps.lay(p, 'deadfall', at, base);
  while (!H.traps.size) tick();
  const [trap] = H.traps, stood = H.tick;
  nearbyNpcs = [prey(core.NpcIdentifiers.PYRE_FOX, at.clone().add(1, 0))];
  while (trap.state === 'idle') { tick(); Traps.process(); }
  assert.equal(H.tick - stood, 13);
  assert.equal(trap.next - H.tick, 5);
  assert.deepEqual(Object.keys(H.data.traps).filter(kind => H.data.traps[kind].firstLureTicks), ['deadfall']);
});

test('a missed deadfall shows the failing boulder for 3 ticks, then can be set again at once', t => {
  // At the level each needs: a higher one can stop missing altogether.
  for (const [x, y, npcId, level] of [[1613, 3002, core.NpcIdentifiers.PYRE_FOX, 57], [2306, 3541, core.NpcIdentifiers.WILD_KEBBIT, 23]]) {
    t.mock.method(core.PathFinder, 'calculateWalkRoute', () => {});
    t.mock.method(Math, 'random', () => 0.9999);
    const trap = deadfallAt(t, x, y), p = trap.player;
    const bait = [core.ItemIdentifiers.JERBOA_TAIL, 1];
    p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, level);
    trap.bait = { id: bait[0], amount: bait[1] };
    nearbyNpcs = [prey(npcId, trap.location.clone().add(1, 0))];
    H.tick = trap.next;
    Traps.process();
    const step = () => { tick(); Traps.process(); };
    step();
    const loc = () => trap.objects.map(o => core.CacheDefinitions.getLocNames().get(o.getId())).join();
    nearbyNpcs = [];
    for (let i = 0; i < 3; i++) {
      assert.equal(loc(), 'hunting_deadfall_failing', `tick ${i} after the miss`);
      step();
    }
    assert.equal(H.traps.has(trap), false);
    const left = core.World.getItems().filter(item => item.getItem().getId() === bait[0] && item.getPosition().equals(trap.location));
    assert.equal(left.length, 1, 'the bait lies there');

    p.getInventory().adds(core.ItemIdentifiers.LOGS, 1);
    Traps.lay(p, 'deadfall', trap.base.getLocation(), trap.base);
    for (let i = 0; i < 3; i++) tick();
    assert.equal([...H.traps].filter(entry => entry.player === p && entry.state === 'idle').length, 1);
    H.traps.clear();
  }
});
