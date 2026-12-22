// Tithe Farm plots, driven by real object packets through the farm door, against rsprox.com
// af6afa0d78294779aa9b7d8bdf23f8a5 (rev 243, normal world). Ticks in the test names are that recording's.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { AreaManager } = require('../dist/game/model/areas/AreaManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const EMPTY = 27383, DRY = 27384, WET = 27385, DEAD = 27386, STAGE2 = 27387, GROWN = 27393;
const PLOT = { x: 1810, y: 3497 }, ALCOVE = { x: 1820, y: 3482 };
let core, Data, clock = Date.UTC(2026, 11, 22), index = 1300;
const errors = [], originalError = console.error, realNow = Date.now;
before(async () => {
  console.error = (...args) => { errors.push(args.map(String).join(' ')); originalError(...args); };
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.getCoreApi().ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1802, 3502);
  core.RegionManager.loadMapFiles(1820, 3480);
  Data = require('../plugins/skills/farming/Data.Farming');
  PM.emitServerStartup({});
  Date.now = () => clock;
});
after(() => {
  Date.now = realNow;
  try { PM.emitServerShutdown({}); assert.deepEqual(errors, []); } finally { console.error = originalError; }
});

/** One world tick in World.process order: tasks, the packets, movement, the walked-to interaction, the area. */
function turn(f) {
  clock += 600;
  f.p.resetUpdating();
  core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
  core.TaskManager.process();
  f.c.processTurnPackets();
  const q = f.p.getMovementQueue();
  q.beginCycle(); q.processEntityPursuit(); if (q.hasPendingWork()) q.process();
  core.TaskManager.processWalkTo(f.p.getIndex());
  AreaManager.process(f.p);
}
/** Sends a click and runs ticks up to and including the one its swing plays on. */
async function swing(f, packet) {
  const before = f.swings.length;
  await f.c.dispatch([packet]);
  for (let i = 0; i < 40; i++) { turn(f); if (f.swings.length > before) return f.swings.at(-1); }
  assert.fail('no swing');
}
const amount = (f, name) => f.p.getInventory().getAmount(Data.itemId(name));
const plotId = (f, plot) => f.area.getObjects().find(o => o.getLocation().getX() === plot.x && o.getLocation().getY() === plot.y)?.getId() ?? EMPTY;
const use = (f, name, plot) => ({ type: 'item_on_object', itemId: Data.itemId(name), slot: f.p.getInventory().getSlotForItemId(Data.itemId(name)),
  widgetId: 149 << 16, objectId: plotId(f, plot), x: plot.x, y: plot.y });
const click = (f, action, plot) => ({ type: 'object_option', id: plotId(f, plot), x: plot.x, y: plot.y, action });
const wait = (f, ticks) => { for (let i = 0; i < ticks; i++) turn(f); };

async function farm(t, items = [['Golovanova seed', 5], ['Seed dibber', 1], ['Spade', 1], ['Watering can(8)', 1]]) {
  const ch = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(ch));
  p.setIndex(++index); p.setUsername('plots' + index); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setRegistered(true); p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(1804, 3501, 0)); p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.FARMING, 34, false).setExperience(core.Skill.FARMING, core.SkillManager.getExperienceForLevel(34))
    .setCurrentLevel(core.Skill.FARMING, 34, false);
  for (const [name, count] of items) p.getInventory().add(new core.Item(Data.itemId(name), count), false);
  const c = new ClientConnection(ch); c.player = p;
  const f = { p, c, swings: [], graphics: [], said: [] };
  const say = p.sendMessage.bind(p); p.sendMessage = text => { f.said.push(text); return say(text); };
  const animate = p.performAnimation.bind(p), draw = p.performGraphic.bind(p);
  p.performAnimation = a => { if (a.getId() >= 0) f.swings.push(a.getId()); return animate(a); };
  p.performGraphic = g => { f.graphics.push([g.getId(), g.getClientHeight?.() ?? g.getHeight()]); return draw(g); };
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.getMovementQueue().reset(); p.setRegistered(false);
  });
  const door = core.MapObjects.get(core.ObjectIdentifiers.FARM_DOOR, new core.Location(1805, 3501, 0));
  await c.dispatch([{ type: 'object_option', id: door.getId(), x: 1805, y: 3501, action: 'Open' }]);
  for (let i = 0; i < 20 && !(p.getArea() instanceof core.PrivateArea); i++) turn(f);
  assert.ok(p.getArea() instanceof core.PrivateArea, 'through the farm door');
  f.area = p.getArea(); p.needsPlacement = false;
  turn(f);
  return f;
}
async function planted(f, plot = PLOT) {
  assert.equal(await swing(f, use(f, 'Golovanova seed', plot)), 2291);
  turn(f);
  assert.equal(plotId(f, plot), DRY);
}

test('a seed is taken and its seedling stands the tick after the dibber swing (t322, t323)', async t => {
  const f = await farm(t);
  assert.equal(await swing(f, use(f, 'Golovanova seed', PLOT)), 2291);
  assert.equal(amount(f, 'Golovanova seed'), 5);
  assert.equal(plotId(f, PLOT), EMPTY);
  turn(f);
  assert.equal(amount(f, 'Golovanova seed'), 4);
  assert.equal(plotId(f, PLOT), DRY);
});

test('a can pours on the swing with its water drawn, and the plant is wet a tick later (t325, t326)', async t => {
  const f = await farm(t);
  await planted(f);
  assert.equal(await swing(f, use(f, 'Watering can(8)', PLOT)), 2293);
  assert.equal(amount(f, 'Watering can(7)'), 1);
  assert.deepEqual(f.graphics, [[410, 92]]);
  assert.equal(plotId(f, PLOT), DRY);
  turn(f);
  assert.equal(plotId(f, PLOT), WET);
});

test('an unwatered plant dies after 100 ticks, and the dead one leaves an empty plot 100 ticks later (t1189, t1289, t1389)', async t => {
  const f = await farm(t);
  await planted(f);
  wait(f, 99); assert.equal(plotId(f, PLOT), DRY);
  wait(f, 1); assert.equal(plotId(f, PLOT), DEAD);
  wait(f, 99); assert.equal(plotId(f, PLOT), DEAD);
  wait(f, 1); assert.equal(plotId(f, PLOT), EMPTY);
  await planted(f);
});

test('three waterings grow a plant that stays, and its fruit and XP come the tick after the dig (t1425, t1426)', async t => {
  const f = await farm(t);
  await planted(f);
  for (let stage = 0; stage < 3; stage++) {
    const can = `Watering can(${8 - stage})`;
    await swing(f, stage ? click(f, 'Water', PLOT) : use(f, can, PLOT));
    wait(f, 100);
    assert.equal(plotId(f, PLOT), stage < 2 ? STAGE2 + stage * 3 : GROWN);
  }
  wait(f, 250);
  assert.equal(plotId(f, PLOT), GROWN);
  const xp = () => f.p.getSkillManager().getExperience(core.Skill.FARMING), start = xp();
  assert.equal(await swing(f, click(f, 'Harvest', PLOT)), 830);
  assert.deepEqual([amount(f, 'Golovanova fruit'), xp() - start, plotId(f, PLOT)], [0, 0, GROWN]);
  turn(f);
  assert.equal(amount(f, 'Golovanova fruit'), 1);
  assert.ok(xp() > start);
  assert.equal(plotId(f, PLOT), EMPTY);
});

test('the plot in the south alcove takes a seed and water (t1143, t1146)', async t => {
  const f = await farm(t);
  await planted(f, ALCOVE);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [1820, 3485], 'from the tile the recording stood on');
  await swing(f, use(f, 'Watering can(8)', ALCOVE));
  turn(f);
  assert.equal(plotId(f, ALCOVE), WET);
});

test('105 fruit fill the sack a tick after the swing: 35 points, 9,060 XP, the bonus line and the box (t4691, t4692)', async t => {
  const f = await farm(t, [['Golovanova seed', 1], ['Golovanova fruit', 105]]), xp = [];
  t.mock.method(f.p.getSkillManager(), 'addExperiences', (skill, gained) => { xp.push(gained); return f.p.getSkillManager(); });
  const score = require('../plugins/skills/farming/Tithe.Farming').scoreFor(f.p);
  const sack = { type: 'object_option', id: core.ObjectIdentifiers.SACK_16, x: 1820, y: 3500, action: 'Deposit' };
  assert.equal(await swing(f, sack), 832);
  assert.deepEqual([amount(f, 'Golovanova fruit'), score.points, xp.length], [105, 0, 0]);
  turn(f);
  assert.deepEqual([amount(f, 'Golovanova fruit'), score.points, score.score], [5, 35, 0]);
  assert.equal(xp.reduce((a, b) => a + b), 9060);
  assert.deepEqual(f.said, ['You receive a bonus for harvesting fruit from at least 75 seeds.']);
  const box = f.p.getDialogueManager().getCurrent();
  assert.equal(box.getItemId(), Data.itemId('Golovanova fruit'));
  assert.equal(box.getText(), "The farmer empties the fruit sack as it's filled with 100 fruit, and provides you with a bonus 2 points.");
});

test('a deposit of 20 fruit gives 6 points with neither line, also when the player walks off on the swing (t5359, t5360)', async t => {
  const f = await farm(t, [['Golovanova seed', 1], ['Golovanova fruit', 20]]);
  const score = require('../plugins/skills/farming/Tithe.Farming').scoreFor(f.p);
  await swing(f, { type: 'object_option', id: core.ObjectIdentifiers.SACK_16, x: 1820, y: 3500, action: 'Deposit' });
  await f.c.dispatch([{ type: 'move', worldX: 1815, worldY: 3501, modifierFlags: 0 }]);
  turn(f);
  assert.deepEqual([amount(f, 'Golovanova fruit'), score.score, score.points, f.said], [0, 20, 6, []]);
  assert.ok(!f.p.getDialogueManager().getCurrent());
});

test('a second seed, a walk or a logout on the swing tick neither doubles nor loses the planting', async t => {
  const again = await farm(t);
  await swing(again, use(again, 'Golovanova seed', PLOT));
  await again.c.dispatch([use(again, 'Golovanova seed', PLOT)]);
  wait(again, 4);
  assert.deepEqual([amount(again, 'Golovanova seed'), plotId(again, PLOT)], [4, DRY]);
  const walker = await farm(t);
  await swing(walker, use(walker, 'Golovanova seed', PLOT));
  await walker.c.dispatch([{ type: 'move', worldX: 1808, worldY: 3501, modifierFlags: 0 }]);
  turn(walker);
  assert.deepEqual([amount(walker, 'Golovanova seed'), plotId(walker, PLOT)], [4, DRY]);
  const leaver = await farm(t);
  await swing(leaver, use(leaver, 'Golovanova seed', PLOT));
  PM.emitPlayerLogout({ player: leaver.p, username: leaver.p.getUsername() });
  assert.equal(leaver.area.isDestroyed(), true);
  assert.equal(amount(leaver, 'Golovanova seed'), 4, 'the seed was planted, and a logout loses the crop');
});

test('a teleport on the swing tick lands nothing in the ended run', async t => {
  const f = await farm(t);
  await swing(f, use(f, 'Golovanova seed', PLOT));
  f.p.moveTo(new core.Location(3222, 3218, 0)); f.p.needsPlacement = false;
  AreaManager.process(f.p);
  assert.equal(f.area.isDestroyed(), true);
  wait(f, 2);
  assert.equal(amount(f, 'Golovanova seed'), 0, 'leaving takes the seeds');
  assert.equal(f.area.getObjects().length, 0);
});

test('a death on the swing tick ends the run with no plant left behind', async t => {
  const f = await farm(t);
  await swing(f, use(f, 'Golovanova seed', PLOT));
  f.p.setHitpoints(0);
  f.p.appendDeath();
  for (let i = 0; i < 30 && !f.area.isDestroyed(); i++) turn(f);
  assert.equal(f.area.isDestroyed(), true);
  assert.equal(f.area.getObjects().length, 0);
  wait(f, 2);
  assert.equal(f.area.getObjects().length, 0);
});
