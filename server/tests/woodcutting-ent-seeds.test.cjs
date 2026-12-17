// Run after `yarn build`: node --test tests/woodcutting-ent-seeds.test.cjs
// Ent seeds (Wiki: Ent seed): 1/400 per log of an oak, willow, maple, teak, mahogany, yew, magic or farmed
// hardwood in Varlamore; regular and dead trees give none. rsprox 1108 tick 12064 (magic trees in
// Auburnvale): the seed comes instead of that chop's log, with no XP, and goes into the inventory.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');

const ENT_SEED = 31018;
const MESSAGE = 'An ent seed falls out of the tree!';
// Where recording 1108's player chopped magics in Auburnvale, and Lumbridge for outside Varlamore.
const AUBURNVALE = [1388, 3280];
const LUMBRIDGE = [3222, 3218];
let core, next = 9960;
const bots = process.env.DISABLE_PLAYER_BOTS;
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...AUBURNVALE);
  core.RegionManager.loadMapFiles(...LUMBRIDGE);
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  if (bots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = bots;
});

/** `seedRoll`: what Math.random gives the ent seed roll; the log roll wins and every other roll misses. */
function chopper(t, [x, y], { seedRoll = 0 } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('entseed' + next); p.setRegistered(true); p.setLocation(new core.Location(x, y, 0)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const skills = p.getSkillManager();
  skills.setMaxLevel(core.Skill.WOODCUTTING, 99); skills.setCurrentLevel(core.Skill.WOODCUTTING, 99);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.DRAGON_AXE), true);
  t.mock.method(core.WorldDefinition, 'isMembersWorld', () => true);
  t.mock.method(Math, 'random', () => {
    const stack = new Error().stack;
    if (/maybeGiveEntSeed/.test(stack)) return seedRoll;
    return /rollLog/.test(stack) ? 0 : 0.999;
  });
  const dropped = [];
  t.mock.method(core.ItemOnGroundManager, 'registers', (_player, item) => { dropped.push(item.getId()); });
  const sent = { spam: [], xp: 0 };
  const sender = p.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, 'sendTypedMessage', (type, m, from) => { sent.spam.push(m); return typed(type, m, from); });
  const add = skills.addExperiences.bind(skills);
  t.mock.method(skills, 'addExperiences', (skill, amount) => { if (skill === core.Skill.WOODCUTTING) sent.xp += amount; return add(skill, amount); });
  return { p, c, dropped, sent };
}

/** One winning chop of a tree placed next to the player (a tile of its own each time: a felled tree leaves a stump). */
let row = 0;
async function chopOnce(t, f, objectId) {
  const [x0, y0] = [f.p.getLocation().getX(), f.p.getLocation().getY()];
  const y = y0 + (row++ % 6);
  f.p.setLocation(new core.Location(x0, y, 0));
  const tree = new core.GameObject(objectId, new core.Location(x0 + 1, y, 0), 10, 0, null);
  core.ObjectManager.register(tree, true);
  t.after(() => { core.ObjectManager.deregister(tree, true); });
  await f.c.dispatch([{ type: 'object_option', id: objectId, x: x0 + 1, y, action: core.CacheDefinitions.getObject(objectId).actions[0] }]);
  f.c.processTurnPackets();
  // Until the first chop roll has been made, then stop: a magic tree stands for many rolls.
  for (let i = 0; i < 12 && f.sent.xp === 0 && !f.sent.spam.includes(MESSAGE); i++) {
    core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process();
  }
}

const loc = (name) => core.CacheDefinitions.getLocId(name);

test('a magic tree in Auburnvale gives the ent seed in place of the log', async (t) => {
  const f = chopper(t, AUBURNVALE);
  const magic = core.ObjectIdentifiers.MAGIC_TREE;
  assert.equal(core.CacheDefinitions.getObject(magic).name, 'Magic tree');
  await chopOnce(t, f, magic);
  assert.equal(f.p.getInventory().getAmount(ENT_SEED), 1, 'the seed goes into the inventory');
  assert.ok(f.sent.spam.includes(MESSAGE));
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.MAGIC_LOGS), 0, 'no log on that roll');
  assert.equal(f.sent.spam.includes('You get some magic logs.'), false);
  assert.equal(f.sent.xp, 0, 'no XP on that roll');
  assert.equal(f.p.getAttribute('woodcutting:ent-seeds'), 1, 'the lifetime count');
  assert.deepEqual(f.dropped, []);
});

test('an oak in Varlamore gives one too', async (t) => {
  const f = chopper(t, AUBURNVALE);
  await chopOnce(t, f, loc('oaktree'));
  assert.equal(f.p.getInventory().getAmount(ENT_SEED), 1);
});

test('the roll is 1/400: just under wins, 1/400 misses and the log comes', async (t) => {
  const under = chopper(t, AUBURNVALE, { seedRoll: 1 / 400 - 1e-9 });
  await chopOnce(t, under, core.ObjectIdentifiers.MAGIC_TREE);
  assert.equal(under.p.getInventory().getAmount(ENT_SEED), 1);
  const at = chopper(t, AUBURNVALE, { seedRoll: 1 / 400 });
  await chopOnce(t, at, core.ObjectIdentifiers.MAGIC_TREE);
  assert.equal(at.p.getInventory().getAmount(ENT_SEED), 0);
  assert.equal(at.p.getInventory().getAmount(core.ItemIdentifiers.MAGIC_LOGS), 1, 'the log instead');
});

test('a regular tree in Varlamore gives no seed (Wiki: regular and dead trees do not)', async (t) => {
  const f = chopper(t, AUBURNVALE);
  await chopOnce(t, f, core.ObjectIdentifiers.TREE);
  assert.equal(f.p.getInventory().getAmount(ENT_SEED), 0);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.LOGS), 1);
});

test('a magic tree outside Varlamore gives no seed', async (t) => {
  const f = chopper(t, LUMBRIDGE);
  await chopOnce(t, f, core.ObjectIdentifiers.MAGIC_TREE);
  assert.equal(f.p.getInventory().getAmount(ENT_SEED), 0);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.MAGIC_LOGS), 1);
});

test('seeds stack in the inventory', async (t) => {
  const f = chopper(t, AUBURNVALE);
  f.p.getInventory().add(new core.Item(ENT_SEED, 2), true);
  await chopOnce(t, f, core.ObjectIdentifiers.MAGIC_TREE);
  assert.equal(f.p.getInventory().getAmount(ENT_SEED), 3);
  assert.deepEqual(f.dropped, []);
});
