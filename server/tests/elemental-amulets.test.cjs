// Run after `yarn build`: node --test tests/elemental-amulets.test.cjs
//
// Elemental amulets (Wiki: Amulet of air, water, earth, fire, Elemental amulet):
//   gem on its own elemental altar + amulet of magic + 100 of that element's runes, at
//   18/50 (air), 19/75 (water), 20/100 (earth) and 21/125 (fire) Runecraft and XP.
//   Any of the four amulets used on any elemental altar combines them into the elemental
//   amulet at 30 Runecraft and 175 XP, spending all four amulets and 500 of each rune.
// The Wiki has no transcript for a refused use; the refusal lines are ours, so they are only
// checked for the refusal, not their wording.
const assert = require('node:assert/strict'), path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
let core, I, next = 3400;
const bots = process.env.DISABLE_PLAYER_BOTS;
const ALTAR = (n) => core.ObjectIdentifiers['ALTAR_' + n];
const AIR = 33, WATER = 35, EARTH = 36, FIRE = 37;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi(); I = core.ItemIdentifiers;
  for (const [id, name] of [
    [I.AIR_DIAMOND, 'Air diamond'], [I.WATER_SAPPHIRE, 'Water sapphire'],
    [I.EARTH_EMERALD, 'Earth emerald'], [I.FIRE_RUBY, 'Fire ruby'],
    [I.AMULET_OF_AIR, 'Amulet of air'], [I.AMULET_OF_WATER, 'Amulet of water'],
    [I.AMULET_OF_EARTH, 'Amulet of earth'], [I.AMULET_OF_FIRE, 'Amulet of fire'],
    [I.ELEMENTAL_AMULET, 'Elemental amulet'], [I.AMULET_OF_MAGIC, 'Amulet of magic'],
  ]) {
    const def = core.ItemDefinition.forId(id);
    assert.equal(def.getId(), id, 'active cache exact id');
    assert.equal(def.getName(), name, 'active cache exact name');
  }
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  if (bots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = bots;
});

function actor(t, level = 99) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('amulet' + next); p.setRegistered(true); p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  p.getSkillManager().setCurrentLevel(core.Skill.RUNECRAFTING, level, true);
  p.getSkillManager().setMaxLevel(core.Skill.RUNECRAFTING, level, true);
  const c = new ClientConnection(channel); c.player = p;
  const messages = [];
  t.mock.method(p.getPacketSender(), 'sendMessage', (m) => { messages.push(m); return p.getPacketSender(); });
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return { t, p, c, messages, all: () => messages };
}
async function drain(f) { for (let i = 0; i < 10; i++) { core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process(); } }
async function send(f, packet) { await f.c.dispatch([packet]); f.c.processTurnPackets(); await drain(f); }
const count = (f, id) => f.p.getInventory().getAmount(id);
function give(f, id, n) { f.p.getInventory().add(new core.Item(id, n), true); }
// The item-on-object listener needs a loc at the clicked tile (MapObjects.getPrivateArea), so the
// real altar object stands beside the player for the duration of the test.
async function use(f, altar, itemId) {
  if (f.placed !== altar) {
    const loc = new core.GameObject(ALTAR(altar), new core.Location(3223, 3218, 0), 10, 0, null);
    core.ObjectManager.register(loc, true);
    f.t.after(() => core.ObjectManager.deregister(loc, true));
    f.placed = altar;
  }
  await send(f, { type: 'item_on_object', widgetId: 149 << 16, objectId: ALTAR(altar), itemId, slot: f.p.getInventory().getSlotForItemId(itemId), x: 3223, y: 3218 });
}
// getExperience() floors to whole XP; the skills array keeps the exact value.
const xpOf = (f) => f.p.getSkillManager().skills.experience[core.Skill.RUNECRAFTING.getIndex()];

const TABLE = [
  [AIR, 'AIR', 'AIR_DIAMOND', 18, 50],
  [WATER, 'WATER', 'WATER_SAPPHIRE', 19, 75],
  [EARTH, 'EARTH', 'EARTH_EMERALD', 20, 100],
  [FIRE, 'FIRE', 'FIRE_RUBY', 21, 125],
];

for (const [altar, element, gemKey, level, xp] of TABLE) {
  test(`altar ${altar}: ${element.toLowerCase()} gem, amulet of magic and 100 runes make the amulet of ${element.toLowerCase()} at ${level}`, async (t) => {
    const f = actor(t, level);
    give(f, I[gemKey], 1);
    give(f, I.AMULET_OF_MAGIC, 1); give(f, I[element + '_RUNE'], 100);
    const before = xpOf(f);
    await use(f, altar, I[gemKey]);
    assert.equal(count(f, I['AMULET_OF_' + element]), 1);
    assert.equal(count(f, I.AMULET_OF_MAGIC), 0);
    assert.equal(count(f, I[element + '_RUNE']), 0);
    assert.ok(Math.abs(xpOf(f) - before - xp) < 0.01);
  });
  test(`altar ${altar}: the amulet of ${element.toLowerCase()} needs level ${level}`, async (t) => {
    const f = actor(t, level - 1);
    give(f, I[gemKey], 1); give(f, I.AMULET_OF_MAGIC, 1); give(f, I[element + '_RUNE'], 100);
    await use(f, altar, I[gemKey]);
    assert.equal(count(f, I['AMULET_OF_' + element]), 0);
    assert.equal(count(f, I[gemKey]), 1);
    assert.ok(f.all().some((m) => m.includes(`level of at least ${level}`)));
  });
}

test('a missing amulet of magic or the 100 runes refuses without spending the gem', async (t) => {
  const f = actor(t);
  give(f, I.AIR_DIAMOND, 1);
  await use(f, AIR, I.AIR_DIAMOND);
  assert.equal(count(f, I.AMULET_OF_AIR), 0);
  assert.equal(count(f, I.AIR_DIAMOND), 1);
  assert.ok(f.all().some((m) => m.includes('amulet of magic')));

  give(f, I.AMULET_OF_MAGIC, 1);
  await use(f, AIR, I.AIR_DIAMOND);
  assert.equal(count(f, I.AMULET_OF_AIR), 0);
  assert.equal(count(f, I.AIR_DIAMOND), 1);
  assert.ok(f.all().some((m) => m.includes('100 air runes')));
});

test('a gem on another element\'s altar does nothing', async (t) => {
  const f = actor(t);
  give(f, I.AIR_DIAMOND, 1); give(f, I.AMULET_OF_MAGIC, 1); give(f, I.AIR_RUNE, 100);
  await use(f, WATER, I.AIR_DIAMOND);
  assert.equal(count(f, I.AMULET_OF_AIR), 0);
  assert.equal(count(f, I.AIR_DIAMOND), 1);
});

test('any elemental altar combines all four amulets and 500 of each rune into the elemental amulet', async (t) => {
  for (const altar of [AIR, WATER, EARTH, FIRE]) {
    const f = actor(t);
    for (const element of ['AIR', 'WATER', 'EARTH', 'FIRE']) {
      give(f, I['AMULET_OF_' + element], 1);
      give(f, I[element + '_RUNE'], 500);
    }
    const before = xpOf(f);
    await use(f, altar, I.AMULET_OF_AIR);
    assert.equal(count(f, I.ELEMENTAL_AMULET), 1, `altar ${altar}`);
    for (const element of ['AIR', 'WATER', 'EARTH', 'FIRE']) {
      assert.equal(count(f, I['AMULET_OF_' + element]), 0, `altar ${altar} ${element} amulet`);
      assert.equal(count(f, I[element + '_RUNE']), 0, `altar ${altar} ${element} runes`);
    }
    assert.ok(Math.abs(xpOf(f) - before - 175) < 0.01);
  }
});

test('combining needs level 30 and all four amulets and 500 of each rune', async (t) => {
  const low = actor(t, 29);
  for (const element of ['AIR', 'WATER', 'EARTH', 'FIRE']) {
    give(low, I['AMULET_OF_' + element], 1); give(low, I[element + '_RUNE'], 500);
  }
  await use(low, AIR, I.AMULET_OF_AIR);
  assert.equal(count(low, I.ELEMENTAL_AMULET), 0);
  assert.equal(count(low, I.AMULET_OF_AIR), 1);
  assert.ok(low.all().some((m) => m.includes('level of at least 30')));

  const missing = actor(t);
  give(missing, I.AMULET_OF_AIR, 1); give(missing, I.AMULET_OF_WATER, 1);
  give(missing, I.AMULET_OF_EARTH, 1); give(missing, I.AMULET_OF_FIRE, 1);
  for (const element of ['AIR', 'WATER', 'EARTH']) give(missing, I[element + '_RUNE'], 500);
  give(missing, I.FIRE_RUNE, 499);
  await use(missing, AIR, I.AMULET_OF_AIR);
  assert.equal(count(missing, I.ELEMENTAL_AMULET), 0);
  assert.equal(count(missing, I.AMULET_OF_AIR), 1);
  assert.ok(missing.all().some((m) => m.includes('all four elemental amulets')));
});
