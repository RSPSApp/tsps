// Run after `yarn build`: node --test tests/sulliusceps.test.cjs
// The Tar Swamp's sulliusceps (issue 7134): Cut and Inject did nothing. Lines, cadence and varbits are rsprox
// recording 711 (rev 231); rates are the OSRS Wiki's Sulliuscep page. docs/sulliusceps.md.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, beforeEach, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Woodcutting = require('../plugins/skills/Woodcutting.plugin');
const { _test: Unit } = require('../plugins/skills/woodcutting/Sulliuscep.Woodcutting');
let core, I, next = 9120;
const bots = process.env.DISABLE_PLAYER_BOTS;
// yarn dump:loc 31420,31421,31422,31423,31424,31425: the spots in the order they grow.
const SPOTS = [[31420, 3683, 3758], [31421, 3678, 3733], [31422, 3683, 3775], [31423, 3663, 3781], [31424, 3663, 3802], [31425, 3678, 3806]];
const varbit = (name) => core.CacheDefinitions.getVarbitId(name);
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [, x, y] of SPOTS) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  if (bots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = bots;
});
beforeEach((t) => t.mock.method(Math, 'random', () => 0.5));

function chopper(t, { spot = 0, level = 99, items = [I.DRAGON_AXE] } = {}) {
  const [, x, y] = SPOTS[spot];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('sulli' + next); p.setRegistered(true); p.setLocation(new core.Location(x, y - 1, 0)); p.needsPlacement = false;
  p.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, level, false).setMaxLevels(core.Skill.WOODCUTTING, level, false);
  p.getSkillManager().setExperience?.(core.Skill.WOODCUTTING, 13034431);
  for (const id of items) p.getInventory().add(new core.Item(id, 1), true);
  p.msgs = []; p.sounds = []; p.boxes = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendMessage', (m) => { p.msgs.push(m); return sender; });
  t.mock.method(sender, 'sendTypedMessage', (type, m) => { p.msgs.push(m); return sender; });
  const sound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, 'sendSoundEffect', (id, ...rest) => { p.sounds.push(id); return sound(id, ...rest); });
  const string = sender.sendString.bind(sender);
  t.mock.method(sender, 'sendString', (...args) => { p.boxes.push(args.find((a) => typeof a === 'string')); return string(...args); });
  t.after(() => { Woodcutting.stopWoodcutting(p); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return p;
}
function click(p, spot, option) {
  const [id, x, y] = SPOTS[spot];
  const object = core.MapObjects.get(id, new core.Location(x, y, 0), null);
  assert.ok(object, `the map has ${id} at ${x},${y}`);
  const definition = core.ObjectDefinition.forPlayer(id, p);
  const clickType = definition.getInteractions().findIndex((o) => o === option) + 1;
  if (clickType === 0) return false;
  PM.emitObjectInteraction({ player: p, object, objectId: id, definition, clickType, location: { x, y, z: 0 }, handled: false });
  return true;
}
const ticks = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
const grown = (p) => p.getPacketSender().getVarbit(varbit('fossil_cep'));
const xp = (p) => p.getSkillManager().getExperience(core.Skill.WOODCUTTING);
/** Math.random by call: the given values first, then 0.5 (no nest, no clue, no depletion). */
function rolls(t, ...values) { t.mock.method(Math, 'random', () => (values.length ? values.shift() : 0.5)); }

test('the grown sulliuscep is cut: the swing, then a mushroom, 127 xp and the varbit', (t) => {
  const p = chopper(t);
  assert.ok(click(p, 0, 'Cut'));
  assert.deepEqual(p.msgs, ['You swing your axe at the sulliuscep.']);
  const before = xp(p);
  ticks(3);
  assert.equal(p.getInventory().getAmount(I.MUSHROOM), 0, 'nothing before the 4th tick');
  ticks(1);
  assert.equal(p.getInventory().getAmount(I.MUSHROOM), 1);
  assert.equal(xp(p) - before, 127);
  assert.ok(p.msgs.includes('You get some mushrooms.'));
  assert.equal(p.getPacketSender().getVarbit(varbit('fossil_activity_sulliuscepchop')), 1);
  ticks(4);
  assert.equal(p.getInventory().getAmount(I.MUSHROOM), 1, 'the next roll is 5 ticks on, not a tree\'s 4');
  ticks(1);
  assert.equal(p.getInventory().getAmount(I.MUSHROOM), 2);
});

test('only the grown spot has options, and each felled one moves to the next, round all six', (t) => {
  const p = chopper(t);
  for (let spot = 0; spot < 6; spot++) {
    assert.equal(grown(p), spot);
    for (let other = 0; other < 6; other++) {
      const name = core.ObjectDefinition.forPlayer(SPOTS[other][0], p).getName();
      assert.equal(name, other === spot ? 'Sulliuscep' : 'Sulliuscep sprout');
    }
    Unit.growNext(p);
  }
  assert.equal(grown(p), 0);
});

test('a chop that depletes it moves the spot on for that player only and leaves the map alone', (t) => {
  const p = chopper(t), q = chopper(t);
  t.mock.method(Math, 'random', () => 0.5);
  click(p, 0, 'Cut');
  ticks(3);
  // Every roll low after the yield: 1 in 16 to deplete is the chop's last roll.
  const tree = Woodcutting._test.sessions().get(p).tree;
  Woodcutting._test.sessions().get(p).tree = { ...tree, depleteChance: 1 };
  ticks(1);
  assert.equal(grown(p), 1);
  assert.equal(grown(q), 0);
  assert.equal(Woodcutting.isWoodcuttingActive(p), false);
  const [id, x, y] = SPOTS[0];
  assert.ok(core.MapObjects.get(id, new core.Location(x, y, 0), null), 'the world object stays');
  assert.equal(tree.depleteChance, 16);
});

test('numulite and fossils take the mushroom\'s place, and Peter\'s toggle gives the roll back', (t) => {
  const p = chopper(t);
  rolls(t, 0.0, 0.0);
  assert.deepEqual(Unit.rollYield(p), { itemId: I.NUMULITE, amount: 5, main: false });
  rolls(t, 0.0, 0.9999);
  assert.equal(Unit.rollYield(p).amount, 16);
  const small = 45 / 175 + 0.001;
  rolls(t, small);
  assert.deepEqual(Unit.rollYield(p), { itemId: I.UNIDENTIFIED_SMALL_FOSSIL, amount: 1, main: false });
  p.setAttribute('fossil-island:fossils-blocked', true);
  rolls(t, small);
  assert.deepEqual(Unit.rollYield(p), { itemId: I.MUSHROOM, amount: 1, main: true });
  rolls(t, 0.9, 0.005);
  assert.equal(Unit.rollYield(p).itemId, I.SULLIUSCEP_CAP);
  rolls(t, 0.9, 0.05);
  assert.equal(Unit.rollYield(p).itemId, I.MORT_MYRE_FUNGUS);
  rolls(t, 0.9, 0.11);
  assert.equal(Unit.rollYield(p).itemId, I.MUSHROOM);
});

test('a find has no line and does not count as a log', (t) => {
  const p = chopper(t);
  click(p, 0, 'Cut');
  const tree = Woodcutting._test.sessions().get(p).tree;
  Woodcutting._test.sessions().get(p).tree = { ...tree, rollYield: () => ({ itemId: I.NUMULITE, amount: 7, main: false }) };
  ticks(4);
  assert.equal(p.getInventory().getAmount(I.NUMULITE), 7);
  assert.ok(!p.msgs.includes('You get some mushrooms.'));
  assert.ok(!(p.getAttribute('woodcutting:logs-chopped') > 0));
});

test('no axe, level 64 and a full inventory refuse with the sulliuscep\'s own lines', (t) => {
  const bare = chopper(t, { items: [] });
  click(bare, 0, 'Cut');
  assert.deepEqual(bare.msgs, ['You need an axe to chop down this sulliuscep.<br>You do not have an axe which you have the woodcutting level to use.']);
  const low = chopper(t, { level: 64 });
  click(low, 0, 'Cut');
  assert.deepEqual(low.msgs, ['You need a Woodcutting level of 65 to chop down this sulliuscep.']);
  const full = chopper(t);
  while (!full.getInventory().isFull()) full.getInventory().add(new core.Item(I.LOGS, 1), true);
  click(full, 0, 'Cut');
  assert.deepEqual(full.msgs, ['Your inventory is too full to hold any more mushrooms.']);
  for (const p of [bare, low, full]) assert.equal(Woodcutting.isWoodcuttingActive(p), false);
});

test('Inject needs both items, then uses a proboscis and a spray charge and grows the next one', (t) => {
  const none = chopper(t, { items: [I.PROBOSCIS] });
  click(none, 0, 'Inject');
  assert.equal(grown(none), 0);
  assert.ok(none.boxes.some((s) => /You need fungicide and a mosquito proboscis/.test(s)), JSON.stringify(none.boxes));
  assert.equal(none.getInventory().getAmount(I.PROBOSCIS), 1);
  const p = chopper(t, { items: [I.PROBOSCIS, I.FUNGICIDE_SPRAY_10] });
  click(p, 0, 'Inject');
  assert.deepEqual(p.msgs, [Unit.INJECTED]);
  assert.equal(p.getInventory().getAmount(I.PROBOSCIS), 0);
  assert.equal(p.getInventory().getAmount(I.FUNGICIDE_SPRAY_9), 1);
  assert.ok(p.sounds.includes(1967));
  assert.equal(grown(p), 1);
  assert.equal(p.getPacketSender().getVarbit(varbit('fossil_activity_sulliusceppoison')), 1);
  const empty = chopper(t, { items: [I.PROBOSCIS, I.FUNGICIDE_SPRAY_0] });
  click(empty, 0, 'Inject');
  assert.equal(grown(empty), 0, 'an empty spray injects nothing');
});

test('the grown spot is saved and sent again at login', (t) => {
  const p = chopper(t);
  p.setAttribute(Unit.GROWN_ATTRIBUTE, 4);
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  assert.equal(grown(p), 4);
});

test('mushrooms are no logs: the row stays out of the bots\' and Forestry\'s tree list', () => {
  assert.ok(!Woodcutting.TREES.some((tree) => tree.logId === I.MUSHROOM));
  assert.ok(!Woodcutting.TREE_LOG_IDS.includes(I.MUSHROOM));
});

test('woodcutting:success names the yield, and none when a felling axe skips it (a league\'s cap task)', (t) => {
  const seen = [];
  const emit = PM.emitCustomEvent;
  PM.emitCustomEvent = (name, data, ...rest) => { if (name === 'woodcutting:success') seen.push(data); return emit.call(PM, name, data, ...rest); };
  t.after(() => { PM.emitCustomEvent = emit; });
  const p = chopper(t);
  click(p, 0, 'Cut');
  ticks(4);
  assert.equal(seen.at(-1).itemId, seen.at(-1).logId);

  const q = chopper(t, { items: [I.DRAGON_FELLING_AXE, I.FORESTERS_RATION] });
  t.mock.method(Math, 'random', () => 0.1); // under the 20% skip
  click(q, 0, 'Cut');
  ticks(4);
  const skipped = seen.findLast((data) => data.player === q);
  assert.equal(skipped.logAmount, 0, 'the felling axe skipped it');
  assert.equal(skipped.itemId, null);
});

test('content may keep the mushrooms out of the pack (woodcutting:sulliuscep-mushroom)', (t) => {
  const p = chopper(t);
  PM.createApi('NoMushrooms').onCustomEvent('woodcutting:sulliuscep-mushroom', (event) => { if (event.player === p) event.blocked = true; });
  click(p, 0, 'Cut');
  const before = xp(p);
  ticks(4);
  assert.equal(p.getInventory().getAmount(I.MUSHROOM), 0);
  assert.ok(xp(p) - before >= 127, 'the chop still pays');
  assert.ok(!p.msgs.includes('You get some mushrooms.'));
});
