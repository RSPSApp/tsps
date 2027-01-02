// Tithe Farm plots, driven by real object packets through the farm door, against rsprox.com
// af6afa0d78294779aa9b7d8bdf23f8a5 (rev 243, normal world). Ticks in the test names are that recording's.
process.env.DISABLE_PLAYER_BOTS = '1';
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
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
const SACK_EMPTY = 27431, SACK_FULL = 27432, BUSY = 12393;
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
const SACK = { x: 1820, y: 3500 }, WEST_SACK = { x: 1809, y: 3502 }, EAST_SACK = { x: 1835, y: 3500 };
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
const deposit = (id = SACK_EMPTY, sack = SACK) => ({ type: 'object_option', id, ...sack, action: 'Deposit' });
const walk = (x, y) => ({ type: 'move', worldX: x, worldY: y, modifierFlags: 0 });
/** Walks to a tile with a walk click and stands there. */
async function stand(f, x, y) {
  await f.c.dispatch([walk(x, y)]);
  for (let i = 0; i < 40; i++) {
    turn(f);
    if (f.p.getLocation().getX() === x && f.p.getLocation().getY() === y) { wait(f, 2); return; }
  }
  assert.fail('never arrived');
}
/** Clicks, then the ticks from the last step to the swing and from the swing to `landed`; no step gives null. */
async function timing(f, packet, landed) {
  const steps = f.p.getMovementQueue().getLastMoveCycle(), clicked = core.World.getProcessCycle();
  await swing(f, packet);
  const at = core.World.getProcessCycle(), last = f.p.getMovementQueue().getLastMoveCycle();
  let ticks = 0;
  while (!landed() && ticks < 5) { turn(f); ticks++; }
  return { step: last === steps ? null : at - last, click: at - clicked, landed: ticks };
}
/** Clicks from a walk away and runs up to the tick the op arrives on, one before its swing. */
async function arriving(f, packet) {
  await f.c.dispatch([packet]);
  const q = f.p.getMovementQueue(), from = q.getLastMoveCycle(), swings = f.swings.length;
  for (let i = 0; i < 40; i++) {
    turn(f);
    if (q.getLastMoveCycle() !== from && !q.steppedThisWorldCycle()) { assert.equal(f.swings.length, swings, 'no swing yet'); return; }
  }
  assert.fail('never arrived');
}
/** A plant grown for harvest, watered with the can through every stage. */
async function grown(f) {
  await planted(f);
  for (let stage = 0; stage < 3; stage++) { await swing(f, click(f, 'Water', PLOT)); wait(f, 100); }
  assert.equal(plotId(f, PLOT), GROWN);
}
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
  require('../plugins/skills/farming/Tithe.Farming').scoreFor(p).expert = true; // Gricoller asks nothing at the door
  const c = new ClientConnection(ch); c.player = p;
  const f = { p, c, swings: [], graphics: [], said: [], busy: [], scripts: [] };
  // What the client is sent: the busy varbit with its tick, and the loot tracker's scripts.
  const sender = p.getPacketSender(), varbit = sender.sendVarbit.bind(sender), script = sender.sendClientScript.bind(sender);
  sender.sendVarbit = (id, value) => { if (id === BUSY) f.busy.push([value, core.World.getProcessCycle()]); return varbit(id, value); };
  sender.sendClientScript = (id, ...args) => { if (id === 7197 || id === 7198) f.scripts.push([id, ...args]); return script(id, ...args); };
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
  wait(f, 3); // the screen is light again
  f.said.length = 0; f.busy.length = 0;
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
  assert.equal(await swing(f, deposit()), 832);
  assert.deepEqual([amount(f, 'Golovanova fruit'), score.points, xp.length], [105, 0, 0]);
  turn(f);
  assert.deepEqual([amount(f, 'Golovanova fruit'), score.points, score.score], [5, 35, 0]);
  assert.equal(xp.reduce((a, b) => a + b), 9060);
  assert.deepEqual(f.said, ['You receive a bonus for harvesting fruit from at least 75 seeds.']);
  const box = f.p.getDialogueManager().getCurrent();
  assert.equal(box.getItemId(), Data.itemId('Golovanova fruit'));
  assert.equal(box.getText(), "The farmer empties the fruit sack as it's filled with 100 fruit, and provides you with a bonus 2 points.");
});

test('a deposit of 20 fruit gives 1,200 XP and 6 points with neither line, also when the player walks off on the swing (t5359, t5360)', async t => {
  const f = await farm(t, [['Golovanova seed', 1], ['Golovanova fruit', 20]]), xp = [];
  t.mock.method(f.p.getSkillManager(), 'addExperiences', (skill, gained) => { xp.push(gained); return f.p.getSkillManager(); });
  const score = require('../plugins/skills/farming/Tithe.Farming').scoreFor(f.p);
  await swing(f, deposit());
  await f.c.dispatch([walk(1815, 3501)]);
  turn(f);
  assert.deepEqual([amount(f, 'Golovanova fruit'), score.score, score.points, f.said], [0, 20, 6, []]);
  assert.equal(xp.reduce((a, b) => a + b), 1200);
  assert.ok(!f.p.getDialogueManager().getCurrent());
});

test('after a walk, planting swings one tick after the last step (t328, t329)', async t => {
  const f = await farm(t);
  await stand(f, 1813, 3501);
  assert.deepEqual(await timing(f, use(f, 'Golovanova seed', PLOT), () => plotId(f, PLOT) === DRY).then(({ step, landed }) => [step, landed]), [1, 1]);
});

// The recording only waters by using the can (518/520, 325, 332); the Water option takes the same timing by inference.
for (const [name, packet] of [['a can used on the plant', f => use(f, 'Watering can(8)', PLOT)], ['the Water option', f => click(f, 'Water', PLOT)]]) {
  test(`after a walk, ${name} swings two ticks after the last step`, async t => {
    const f = await farm(t);
    await planted(f);
    await stand(f, 1813, 3501);
    const { step, landed } = await timing(f, packet(f), () => plotId(f, PLOT) === WET);
    assert.deepEqual([step, landed], [2, 1]);
  });

  test(`from beside the plant, ${name} swings on the click's tick`, async t => {
    const f = await farm(t);
    await planted(f);
    wait(f, 2);
    assert.deepEqual(await timing(f, packet(f), () => plotId(f, PLOT) === WET), { step: null, click: 1, landed: 1 });
  });
}

test('after a walk, a harvest swings two ticks after the last step (t1423, t1425)', async t => {
  const f = await farm(t);
  await grown(f);
  await stand(f, 1813, 3501);
  const { step, landed } = await timing(f, click(f, 'Harvest', PLOT), () => plotId(f, PLOT) === EMPTY);
  assert.deepEqual([step, landed, amount(f, 'Golovanova fruit')], [2, 1, 1]);
});

test("a harvest from beside the plant swings on the click's tick", async t => {
  const f = await farm(t);
  await grown(f);
  assert.deepEqual(await timing(f, click(f, 'Harvest', PLOT), () => plotId(f, PLOT) === EMPTY), { step: null, click: 1, landed: 1 });
  assert.equal(amount(f, 'Golovanova fruit'), 1);
});

test("a deposit swings two ticks after the last step, and from beside the sack on the click's tick (t4689, t4691)", async t => {
  const f = await farm(t, [['Golovanova seed', 1], ['Golovanova fruit', 20]]);
  const { step, landed } = await timing(f, deposit(), () => amount(f, 'Golovanova fruit') === 0);
  assert.deepEqual([step, landed], [2, 1]);
  f.p.getInventory().add(new core.Item(Data.itemId('Golovanova fruit'), 5), false);
  wait(f, 2);
  assert.deepEqual(await timing(f, deposit(sackId(f)), () => amount(f, 'Golovanova fruit') === 0), { step: null, click: 1, landed: 1 });
});

test('clicks on the tick the swing is due are ignored, and two clicks in one tick pour once', async t => {
  const f = await farm(t);
  await planted(f);
  await stand(f, 1813, 3501);
  await f.c.dispatch([use(f, 'Watering can(8)', PLOT)]);
  await arriving(f, use(f, 'Watering can(8)', PLOT));
  const tile = f.p.getLocation().clone();
  await f.c.dispatch([click(f, 'Water', PLOT), walk(1813, 3503)]);
  turn(f);
  assert.equal(f.swings.at(-1), 2293);
  assert.ok(f.p.getLocation().equals(tile));
  wait(f, 3);
  assert.deepEqual([amount(f, 'Watering can(7)'), plotId(f, PLOT)], [1, WET]);
  const still = await farm(t);
  await planted(still);
  wait(still, 2);
  await still.c.dispatch([click(still, 'Water', PLOT), click(still, 'Water', PLOT)]);
  wait(still, 3);
  assert.deepEqual([amount(still, 'Watering can(7)'), plotId(still, PLOT)], [1, WET]);
});

test('between the last step and the swing: the can dropped, the plant dead, a teleport, a death or a logout pours nothing', async t => {
  const ready = async () => { const f = await farm(t); await planted(f); await stand(f, 1813, 3501); return f; };
  const pours = f => f.swings.filter(id => id === 2293).length;
  const dropped = await ready();
  await arriving(dropped, use(dropped, 'Watering can(8)', PLOT));
  dropped.p.getInventory().deleteNumber(Data.itemId('Watering can(8)'), 1);
  wait(dropped, 3);
  assert.deepEqual([pours(dropped), plotId(dropped, PLOT)], [0, DRY]);

  const late = await ready();
  await arriving(late, use(late, 'Watering can(8)', PLOT));
  clock += 60_000;
  wait(late, 3);
  assert.deepEqual([pours(late), amount(late, 'Watering can(8)'), plotId(late, PLOT)], [0, 1, DEAD]);

  const gone = await ready();
  await arriving(gone, use(gone, 'Watering can(8)', PLOT));
  gone.p.moveTo(new core.Location(3222, 3218, 0)); gone.p.needsPlacement = false;
  wait(gone, 3);
  assert.deepEqual([pours(gone), amount(gone, 'Watering can(8)'), gone.area.isDestroyed()], [0, 1, true]);

  const dying = await ready();
  await arriving(dying, use(dying, 'Watering can(8)', PLOT));
  dying.p.setHitpoints(0);
  dying.p.appendDeath();
  wait(dying, 3);
  assert.equal(pours(dying), 0);

  const leaver = await ready();
  await arriving(leaver, use(leaver, 'Watering can(8)', PLOT));
  PM.emitPlayerLogout({ player: leaver.p, username: leaver.p.getUsername() });
  leaver.p.setRegistered(false);
  core.TaskManager.process();
  assert.deepEqual([pours(leaver), amount(leaver, 'Watering can(8)'), leaver.area.isDestroyed()], [0, 1, true]);
});

test('a second seed, a walk or a logout on the swing tick neither doubles nor loses the planting', async t => {
  const again = await farm(t);
  await swing(again, use(again, 'Golovanova seed', PLOT));
  await again.c.dispatch([use(again, 'Golovanova seed', PLOT)]);
  wait(again, 4);
  assert.deepEqual([amount(again, 'Golovanova seed'), plotId(again, PLOT)], [4, DRY]);
  const walker = await farm(t);
  await swing(walker, use(walker, 'Golovanova seed', PLOT));
  await walker.c.dispatch([walk(1808, 3501)]);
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

const sackId = (f, sack = SACK) => f.area.getObjects().find(o => o.getLocation().getX() === sack.x && o.getLocation().getY() === sack.y)?.getId() ?? SACK_EMPTY;
const fruitOnly = count => [['Golovanova seed', 1], ['Golovanova fruit', count]];
/** The busy varbit's sends since `from`, as [value, ticks after the swing]. */
const busySince = (f, swung) => f.busy.map(([value, at]) => [value, at - swung]);

test('the sack looks full for 19 ticks from the landing, for the whole area of the run (t5360, t4692 to t4711)', async t => {
  const f = await farm(t, fruitOnly(20));
  await swing(f, deposit());
  assert.equal(sackId(f), SACK_EMPTY);
  turn(f);
  const full = f.area.getObjects().find(o => o.getId() === SACK_FULL);
  assert.deepEqual([full.getLocation().getX(), full.getLocation().getY(), full.getType(), full.getFace(), full.getOwner() ?? null], [1820, 3500, 10, 1, null]);
  wait(f, 18); assert.equal(sackId(f), SACK_FULL);
  wait(f, 1); assert.equal(sackId(f), SACK_EMPTY);
  f.p.getInventory().add(new core.Item(Data.itemId('Golovanova fruit'), 5), false);
  await swing(f, deposit());
  turn(f);
  assert.deepEqual([amount(f, 'Golovanova fruit'), sackId(f)], [0, SACK_FULL], 'and the emptied sack takes a deposit again');
});

test('a full sack takes a deposit and starts its time again, and a click sent for the empty one does nothing (t4692, t4693)', async t => {
  const f = await farm(t, fruitOnly(105));
  await swing(f, deposit());
  turn(f);
  assert.equal(amount(f, 'Golovanova fruit'), 5);
  await f.c.dispatch([deposit(SACK_EMPTY)]);
  wait(f, 3);
  assert.deepEqual([amount(f, 'Golovanova fruit'), f.swings.filter(id => id === 832).length], [5, 1]);
  wait(f, 7);
  await swing(f, deposit(SACK_FULL));
  turn(f);
  assert.deepEqual([amount(f, 'Golovanova fruit'), sackId(f)], [0, SACK_FULL]);
  wait(f, 18); assert.equal(sackId(f), SACK_FULL);
  wait(f, 1); assert.equal(sackId(f), SACK_EMPTY);
});

/** Deposits `count` fruit at a sack that looks empty and gives the cycle it landed on. */
async function fill(f, sack, count = 5) {
  f.p.getInventory().add(new core.Item(Data.itemId('Golovanova fruit'), count), false);
  await swing(f, deposit(SACK_EMPTY, sack));
  turn(f);
  assert.deepEqual([amount(f, 'Golovanova fruit'), sackId(f, sack)], [0, SACK_FULL]);
  return core.World.getProcessCycle();
}
const looks = f => [SACK, WEST_SACK, EAST_SACK].map(sack => sackId(f, sack));

test('a deposit at the west sack while the centre one is full lands, and each is full for its own 19 ticks', async t => {
  const f = await farm(t, [['Golovanova seed', 1]]);
  const centre = await fill(f, SACK), west = await fill(f, WEST_SACK);
  assert.ok(west - centre < 19, 'inside the centre sack\'s time');
  const at = (now, from) => now - from < 19 ? SACK_FULL : SACK_EMPTY;
  for (let i = 0; i < 21; i++) {
    const now = core.World.getProcessCycle();
    assert.deepEqual(looks(f), [at(now, centre), at(now, west), SACK_EMPTY]);
    turn(f);
  }
  assert.deepEqual(looks(f), [SACK_EMPTY, SACK_EMPTY, SACK_EMPTY]);
});

test('once the centre sack is empty again, a deposit at the west or east one fills only that one', async t => {
  const f = await farm(t, [['Golovanova seed', 1]]);
  await fill(f, SACK);
  assert.deepEqual(looks(f), [SACK_FULL, SACK_EMPTY, SACK_EMPTY]);
  wait(f, 19);
  await fill(f, WEST_SACK);
  assert.deepEqual(looks(f), [SACK_EMPTY, SACK_FULL, SACK_EMPTY]);
  wait(f, 18); assert.equal(sackId(f, WEST_SACK), SACK_FULL);
  wait(f, 1); assert.equal(sackId(f, WEST_SACK), SACK_EMPTY);
  await fill(f, EAST_SACK);
  assert.deepEqual(looks(f), [SACK_EMPTY, SACK_EMPTY, SACK_FULL]);
});

test('a refused deposit leaves the sack as it was', async t => {
  const f = await farm(t, [['Golovanova seed', 1]]);
  await f.c.dispatch([deposit()]);
  wait(f, 12);
  assert.deepEqual([f.said, f.swings, f.busy, sackId(f)], [['You have no fruit to deposit.'], [], [], SACK_EMPTY]);
});

test('leaving by the door, a teleport, a logout or a death with two sacks full takes them with the run, and the next run starts with all three empty', async t => {
  const filled = async () => { const f = await farm(t, [['Golovanova seed', 1]]); await fill(f, SACK); await fill(f, WEST_SACK); assert.deepEqual(looks(f), [SACK_FULL, SACK_FULL, SACK_EMPTY]); return f; };
  const ended = f => {
    assert.deepEqual([f.area.isDestroyed(), f.area.getObjects().length], [true, 0]);
    // The map's own sacks, which anyone outside a run sees, are untouched.
    for (const { x, y } of [SACK, WEST_SACK, EAST_SACK]) {
      assert.equal(core.MapObjects.get(SACK_FULL, new core.Location(x, y, 0), null), null);
      assert.ok(core.MapObjects.get(SACK_EMPTY, new core.Location(x, y, 0), null));
    }
  };
  const door = await filled();
  door.p.getInventory().add(new core.Item(Data.itemId('Golovanova seed'), 1), false);
  await stand(door, 1807, 3501);
  await door.c.dispatch([{ type: 'object_option', id: core.ObjectIdentifiers.FARM_DOOR, x: 1805, y: 3501, action: 'Open' }]);
  wait(door, 6);
  ended(door);
  const gone = await filled();
  gone.p.moveTo(new core.Location(3222, 3218, 0)); gone.p.needsPlacement = false;
  wait(gone, 2);
  ended(gone);
  wait(gone, 20);
  ended(gone);
  const leaver = await filled();
  PM.emitPlayerLogout({ player: leaver.p, username: leaver.p.getUsername() });
  ended(leaver);
  const dying = await filled();
  dying.p.setHitpoints(0); dying.p.appendDeath();
  for (let i = 0; i < 30 && !dying.area.isDestroyed(); i++) turn(dying);
  ended(dying);
  const next = await farm(t, fruitOnly(20));
  assert.deepEqual(looks(next), [SACK_EMPTY, SACK_EMPTY, SACK_EMPTY]);
});

test('a harvest enters the loot tracker with the fruit it gave, as Tithe Farm under Farming (t1426)', async t => {
  const f = await farm(t);
  await grown(f);
  await swing(f, click(f, 'Harvest', PLOT));
  assert.deepEqual(f.scripts, []);
  turn(f);
  const fruit = Data.itemId('Golovanova fruit'), key = f.scripts[0]?.[2];
  assert.ok(Number.isInteger(key));
  assert.deepEqual(f.scripts, [[7197, 15, key, 11, -1], [7198, 15, key, fruit, 1]]);
  const full = await farm(t);
  await grown(full);
  full.p.getInventory().add(new core.Item(Data.itemId('Spade'), 28), false);
  assert.ok(full.p.getInventory().isFull());
  await full.c.dispatch([click(full, 'Harvest', PLOT)]);
  wait(full, 4);
  assert.deepEqual([full.scripts, full.busy, plotId(full, PLOT)], [[], [], GROWN], 'a harvest refused for a full pack enters nothing');
});

for (const [name, tick, items, ready, packet] of [
  ['a can used on the plant', 't520, t521', undefined, planted, f => use(f, 'Watering can(8)', PLOT)],
  ['the Water option', 'by inference', undefined, planted, f => click(f, 'Water', PLOT)],
  ['a harvest', 't1425, t1426', undefined, grown, f => click(f, 'Harvest', PLOT)],
  ['a deposit', 't5359, t5360', fruitOnly(20), async () => {}, () => deposit()],
]) test(`${name} after a walk is busy from its swing to its landing, and one from beside it is not (${tick})`, async t => {
  const f = await farm(t, items);
  await ready(f);
  await stand(f, 1813, 3501);
  f.busy.length = 0;
  await swing(f, packet(f));
  const swung = core.World.getProcessCycle();
  assert.deepEqual(busySince(f, swung), [[1, 0]]);
  wait(f, 3);
  assert.deepEqual(busySince(f, swung), [[1, 0], [0, 1]]);
  const still = await farm(t, items);
  await ready(still);
  if (name === 'a deposit') await stand(still, 1819, 3500);
  wait(still, 2);
  still.busy.length = 0;
  await swing(still, packet(still));
  wait(still, 3);
  assert.deepEqual(still.busy, []);
});

test('planting is not busy, after a walk or standing there (t329, t322)', async t => {
  const f = await farm(t);
  await stand(f, 1813, 3501);
  f.busy.length = 0;
  await planted(f);
  const beside = { x: 1810, y: 3494 };
  await swing(f, use(f, 'Golovanova seed', beside));
  wait(f, 2);
  assert.deepEqual(f.busy, []);
});

test('the deposit that opens the box is busy until the box closes: another click on the sack, Continue or a walk (t4691, t4693)', async t => {
  for (const close of [
    f => f.c.dispatch([deposit(SACK_EMPTY)]),
    f => f.p.getDialogueManager().advance(),
    f => f.c.dispatch([walk(1816, 3500)]),
  ]) {
    const f = await farm(t, fruitOnly(105));
    f.busy.length = 0;
    await swing(f, deposit());
    const swung = core.World.getProcessCycle();
    turn(f);
    assert.deepEqual(busySince(f, swung), [[1, 0]]);
    assert.ok(f.p.getDialogueManager().getCurrent());
    await close(f);
    turn(f);
    assert.ok(!f.p.getDialogueManager().getCurrent());
    assert.deepEqual(busySince(f, swung), [[1, 0], [0, 2]]);
    wait(f, 3);
    assert.equal(f.busy.length, 2);
  }
});

test('busy goes off when the run ends between the swing and the landing, and stays on for a screen that is still open', async t => {
  const swung = async () => { const f = await farm(t); await planted(f); await stand(f, 1813, 3501); f.busy.length = 0; await swing(f, use(f, 'Watering can(8)', PLOT)); return f; };
  const gone = await swung();
  gone.p.moveTo(new core.Location(3222, 3218, 0)); gone.p.needsPlacement = false;
  wait(gone, 3);
  assert.deepEqual(gone.busy.map(([value]) => value), [1, 0]);
  const leaver = await swung();
  PM.emitPlayerLogout({ player: leaver.p, username: leaver.p.getUsername() });
  // Other content clears busy at a logout too.
  assert.deepEqual(leaver.busy.map(([value]) => value).slice(0, 2), [1, 0]);
  const dying = await swung();
  dying.p.setHitpoints(0); dying.p.appendDeath();
  wait(dying, 3);
  assert.deepEqual(dying.busy.map(([value]) => value), [1, 0]);
  const walker = await swung();
  await walker.c.dispatch([walk(1808, 3501)]);
  wait(walker, 3);
  assert.deepEqual(walker.busy.map(([value]) => value), [1, 0]);
  const open = await swung();
  open.p.getPacketSender().setBusyModal(true);
  wait(open, 3);
  assert.equal(open.busy.at(-1)[0], 1);
  open.p.getPacketSender().setBusyModal(false);
  assert.equal(open.busy.at(-1)[0], 0);
});

for (const [name, items, ready, packet] of [
  ['watering', undefined, planted, f => use(f, 'Watering can(8)', PLOT)],
  ['harvest', undefined, grown, f => click(f, 'Harvest', PLOT)],
  ['deposit', fruitOnly(105), async () => {}, () => deposit()],
]) test(`a killing blow between the swing and the landing of a ${name} lands nothing and ends busy`, async t => {
  const f = await farm(t, items);
  await ready(f);
  await stand(f, 1813, 3501);
  const score = require('../plugins/skills/farming/Tithe.Farming').scoreFor(f.p);
  const state = () => [f.p.getSkillManager().getExperience(core.Skill.FARMING), score.points, score.score, amount(f, 'Golovanova fruit'),
    plotId(f, PLOT), sackId(f), f.scripts.length, f.said.length];
  f.busy.length = 0; f.scripts.length = 0; f.said.length = 0;
  await swing(f, packet(f));
  const swung = core.World.getProcessCycle(), before = state();
  const hits = f.p.getCombat().getHitQueue();
  hits.addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
  hits.process(swung);
  assert.deepEqual([f.p.getHitpoints(), f.p.isDyingReturn(), f.area.isDestroyed()], [0, true, false]);
  turn(f);
  assert.equal(f.area.isDestroyed(), false, 'still dying in the farm as it would land');
  assert.deepEqual(state(), before);
  assert.deepEqual(busySince(f, swung), [[1, 0], [0, 1]]);
  for (let i = 0; i < 30 && !f.area.isDestroyed(); i++) turn(f);
  assert.equal(f.area.isDestroyed(), true);
  assert.deepEqual([f.p.getSkillManager().getExperience(core.Skill.FARMING), score.points, f.scripts], [before[0], before[1], []]);
});
