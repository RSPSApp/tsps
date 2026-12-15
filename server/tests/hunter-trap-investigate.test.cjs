// Run after yarn build: node --test tests/hunter-trap-investigate.test.cjs
// Investigate on a laid trap: the bait line, then the scent line (rsprox captures: box trap rev 227/237
// rec 1108, local 1000275/1000405; net trap rev 227 local 1000412; deadfall rev 242 local 1002597/1002600).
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
let core, index = 9300;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  H.data = require('../plugins/skills/hunter/Data.Hunter').build(core);
  H.api = { emitCustomEvent(name, request) { if (name === 'eagles-peak:box-traps') request.unlocked = true; } };
  // Isolate placement physics and the world's NPC/sound fan-out; actor, inventory and trap logic are real.
  H.core = { ...core,
    MapObjects: { exists: () => true, getType: () => null }, RegionManager: { blocked: () => false },
    ObjectManager: { register() {}, deregister() {}, objectsAt: () => [] },
    ItemOnGroundManager: { registerLocation(_player, item, location) {
      return { getItem: () => item, getLocation: () => location, isPendingRemoval: () => false };
    }, deregister() {} },
    Sounds: { playAreaSound() {} },
    World: { ...core.World, getRemovedObjects: () => [], getNearbyNpcsForUpdate: () => [], getNearbyPlayersForUpdate: () => [] },
  };
});
afterEach(() => { H.traps.clear(); H.actions.clear(); H.players.clear(); H.reserved.clear(); H.hidden.clear(); });

function actor(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++); p.setUsername('investigate' + p.getIndex()); p.setRegistered(true);
  p.setLocation(new core.Location(3200, 3200, 0)); p.needsPlacement = false;
  p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 99).setMaxLevel(core.Skill.HUNTER, 99);
  const messages = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendMessage', text => { messages.push(text); return sender; });
  t.mock.method(sender, 'sendTypedMessage', (_type, text) => { messages.push(text); return sender; });
  t.mock.method(p.getMovementQueue(), 'canWalk', () => false);
  return { p, messages };
}

function tick() { H.tick++; SkillingTimer.step('hunter'); C.processActions(); }

/** Lays a box trap where the player stands and steps off it. */
function layBox(p) {
  p.getInventory().adds(core.ItemIdentifiers.BOX_TRAP, 1);
  Traps.lay(p, 'box', p.getLocation());
  for (let i = 0; i < 4 && ![...H.traps].some(trap => trap.player === p); i++) tick();
  const trap = [...H.traps].find(entry => entry.player === p);
  assert.ok(trap, 'box trap stands');
  p.setLocation(trap.location.clone().add(0, -1));
  return trap;
}

function investigate(p, trap, messages) {
  messages.length = 0;
  assert.equal(Traps.investigate({ player: p, object: trap.objects.at(-1) }), true);
  return [...messages];
}

test('an unbaited, unsmoked box trap sends the two captured lines', t => {
  const { p, messages } = actor(t);
  const trap = layBox(p);
  assert.deepEqual(investigate(p, trap, messages),
    ['This trap has been set without any bait.', "This trap hasn't been smoked."]);
});

/** Sets a real trap on a base loc (young tree or boulder) two tiles south of the player and returns it. */
function buildOn(p, base, item) {
  const at = new core.Location(3548, 3437, 0);
  const object = new core.GameObject(base, at, 10, 0, null);
  p.setLocation(new core.Location(3548, 3435, 0));
  if (item) p.getInventory().adds(item, 1);
  p.getInventory().adds(core.ItemIdentifiers.KNIFE, 1).adds(core.ItemIdentifiers.LOGS, 1);
  assert.equal(Traps.build({ player: p, object, objectId: object.getId() }), true);
  for (let i = 0; i < 6 && ![...H.traps].some(trap => trap.player === p); i++) { tick(); Traps.process(); }
  const trap = [...H.traps].find(entry => entry.player === p);
  assert.ok(trap, 'trap stands');
  return trap;
}

test('a net trap takes the box trap lines and a deadfall says the scent lingers', t => {
  const { p, messages } = actor(t);
  const net = buildOn(p, core.CacheDefinitions.getLocId('hunting_sapling_up_swamp'), core.ItemIdentifiers.NET_TRAP);
  assert.equal(net.kind, 'swamp');
  assert.deepEqual(investigate(p, net, messages),
    ['This trap has been set without any bait.', "This trap hasn't been smoked."]);
  H.traps.clear();
  const { p: other, messages: otherMessages } = actor(t);
  const deadfall = buildOn(other, core.ObjectIdentifiers.BOULDER_14);
  assert.equal(deadfall.kind, 'deadfall');
  assert.deepEqual(investigate(other, deadfall, otherMessages),
    ['This trap has been set without any bait.', 'Your scent lingers around this trap.']);
});

test('bait and smoke change their own line', t => {
  const { p, messages } = actor(t);
  const trap = layBox(p);
  const I = core.ItemIdentifiers;
  p.getInventory().adds(I.LIT_TORCH, 1).adds(I.SPICY_TOMATO, 1);
  Traps.bait({ player: p, object: trap.objects.at(-1), itemId: I.LIT_TORCH, handled: false });
  assert.equal(trap.smoked, true);
  assert.deepEqual(investigate(p, trap, messages),
    ['This trap has been set without any bait.', 'This trap has been smoked.']);
  Traps.bait({ player: p, object: trap.objects.at(-1), itemId: I.SPICY_TOMATO, handled: false });
  assert.ok(trap.bait);
  assert.deepEqual(investigate(p, trap, messages), ['This trap has been baited.', 'This trap has been smoked.']);
});

test("another player's trap is refused and sends no trap state", t => {
  const { p } = actor(t);
  const trap = layBox(p);
  const { p: other, messages } = actor(t);
  other.setLocation(trap.location.clone().add(0, 1));
  assert.deepEqual(investigate(other, trap, messages), ["This isn't your trap."]);
});
