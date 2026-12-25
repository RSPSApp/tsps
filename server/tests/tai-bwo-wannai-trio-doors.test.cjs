// Run after yarn build: node --test tests/tai-bwo-wannai-trio-doors.test.cjs
// The brothers' hut doors and the tribal statue through real object clicks (decoded packets), a real
// Player and real ticks; only the network is stubbed. Timings are rsprox 231/03030, 227/75 and 227/559.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('./helpers/clean-hook-log.cjs');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
let core, next = 8300;
const DOORS = [[2782, 3057], [2792, 3054], [2802, 3058]];
const WALL = 0, EAST = 2;
before(async () => {
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests(); // its save is shared with the files run beside this
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(2792, 3057);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); const name = `tbwtdoor${next++}`;
  p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute('bot-skip-persistence', true);
  core.World.getPlayers().add(p);
  p.moveTo(new core.Location(2800, 3066, 0)); p.setNeedsPlacement(false);
  const c = new ClientConnection(channel); c.player = p; p.getSession().setPlayer(p); p.getSession().setTurnPacketProcessor(() => c.processTurnPackets());
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === 'tai_bwo_wannai_trio');
  quest.setStage(p, stage === 'complete' ? quest.completionValue : 0);
  const log = []; let tick = 0;
  const sender = p.getPacketSender();
  for (const m of ['sendSound', 'sendObject', 'sendObjectRemoval', 'sendVarbit', 'sendTypedMessage']) {
    const original = sender[m].bind(sender);
    sender[m] = (...args) => { log.push({ tick, m, args }); return original(...args); };
  }
  const messages = []; const sendMessage = p.sendMessage.bind(p); p.sendMessage = (text, ...r) => { if (!/unlocked a new music track/.test(text)) messages.push(text); return sendMessage(text, ...r); };
  t.after(() => { core.TaskManager.cancelTasks(p); if (p.isRegistered()) core.World.getPlayers().remove(p); });
  return { p, c, log, messages, now: () => tick, step(n = 1) { for (let i = 0; i < n; i++) { tick++; core.World.process(); } } };
}
const at = (p) => [p.getLocation().getX(), p.getLocation().getY()];
const sounds = (f) => f.log.filter((e) => e.m === 'sendSound' && e.args[0] === 40).map((e) => e.tick);
const swaps = (f) => f.log.filter((e) => e.m === 'sendObject' && [38848, 780, 779].includes(e.args[0].getId())).map((e) => [e.tick, e.args[0].getId()]);
async function click(f, id, x, y) { await f.c.dispatch([{ type: 'object_option', id, x, y, clickType: 1 }]); }
const doorId = () => core.CacheDefinitions.getLocId('tbwt_bamboo_door');

test('the three doors are walls facing east, as the captures place them', () => {
  for (const [x, y] of DOORS) {
    const door = core.World.findCacheObject(core.World.getPlayers().values?.().next?.().value ?? { getPrivateArea: () => null }, doorId(), new core.Location(x, y, 0))
      ?? core.MapObjects.get(doorId(), new core.Location(x, y, 0), null);
    assert.ok(door, `door at ${x},${y}`);
    assert.deepEqual([door.getType(), door.getFace()], [WALL, EAST]);
  }
});

for (const [x, y] of DOORS) {
  test(`before the quest the door at ${x},${y} refuses and does not move the player`, async (t) => {
    const f = actor(t, 'none');
    f.p.moveTo(new core.Location(x + 1, y, 0)); f.p.setNeedsPlacement(false);
    await click(f, doorId(), x, y); f.step(6);
    assert.deepEqual(f.messages, ['You do not have permission to enter here']);
    assert.deepEqual(at(f.p), [x + 1, y]); assert.deepEqual(sounds(f), []);
  });

  test(`after the quest the door at ${x},${y} walks in from outside: sound 40, doorway open two ticks, onto its tile`, async (t) => {
    const f = actor(t, 'complete');
    f.p.moveTo(new core.Location(x + 1, y, 0)); f.p.setNeedsPlacement(false);
    await click(f, doorId(), x, y);
    f.step(8);
    assert.deepEqual(at(f.p), [x, y]);
    const [s] = sounds(f); assert.equal(sounds(f).length, 1);
    const open = swaps(f);
    assert.deepEqual(open.map(([, id]) => id), [core.CacheDefinitions.getLocId('inviswall'), core.CacheDefinitions.getLocId('tbwt_bamboo_door_inactive'), doorId()]);
    assert.equal(open[0][0], s); assert.equal(open[2][0] - open[0][0], 2, 'shut again two ticks later');
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false); assert.ok(f.p.getForceMovement() == null);
    assert.deepEqual(f.messages, []);
  });

  test(`after the quest the door at ${x},${y} walks out from its own tile`, async (t) => {
    const f = actor(t, 'complete');
    f.p.moveTo(new core.Location(x, y, 0)); f.p.setNeedsPlacement(false);
    await click(f, doorId(), x, y);
    f.step(8);
    assert.deepEqual(at(f.p), [x + 1, y]); assert.equal(sounds(f).length, 1);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });

  test(`after the quest the door at ${x},${y} walks out from a tile inside: sound on arrival, two ticks to the step, busy between`, async (t) => {
    const f = actor(t, 'complete');
    f.p.moveTo(new core.Location(x - 1, y - 1, 0)); f.p.setNeedsPlacement(false);
    await click(f, doorId(), x, y);
    f.step(12);
    assert.deepEqual(at(f.p), [x + 1, y]);
    assert.equal(sounds(f).length, 1);
    const busy = f.log.filter((e) => e.m === 'sendVarbit' && e.args[0] === 12393).map((e) => [e.tick, e.args[1]]);
    const [s] = sounds(f);
    assert.deepEqual(busy, [[s + 1, 1], [s + 2, 0]], 'busy a tick after the sound, off on the step tick (75 t5113-5115)');
    assert.deepEqual(swaps(f).map(([tick]) => tick), [s + 2, s + 2, s + 4], 'doorway open on the step tick, shut two ticks later');
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });
}

test('a second click while crossing does nothing; the player is released afterwards and can cross back', async (t) => {
  const [x, y] = DOORS[2];
  const f = actor(t, 'complete');
  f.p.moveTo(new core.Location(x + 1, y, 0)); f.p.setNeedsPlacement(false);
  await click(f, doorId(), x, y); await click(f, doorId(), x, y);
  f.step(8);
  assert.deepEqual(at(f.p), [x, y]); assert.equal(sounds(f).length, 1);
  await click(f, doorId(), x, y); f.step(8);
  assert.deepEqual(at(f.p), [x + 1, y]); assert.equal(sounds(f).length, 2);
});

const { TeleportHandler } = require('../dist/game/model/teleportation/TeleportHandler');
const { TeleportType } = require('../dist/game/model/teleportation/TeleportType');
const AWAY = [3222, 3218];


for (const side of ['outside', 'inside']) {
  for (const offset of [0, 1, 2, 3, 4, 5]) {
    test(`a teleport ${offset} ticks after the sound of a walk ${side === 'outside' ? 'in' : 'out'} leaves the player at its destination`, async (t) => {
      const f = actor(t, 'complete');
      const [x, y] = DOORS[1];
      f.p.moveTo(new core.Location(...(side === 'outside' ? [x + 1, y] : [x - 1, y - 1]), 0)); f.p.setNeedsPlacement(false);
      await click(f, doorId(), x, y);
      for (let i = 0; i < 6 && !sounds(f).length; i++) f.step();
      assert.equal(sounds(f).length, 1);
      f.step(offset);
      TeleportHandler.teleport(f.p, new core.Location(AWAY[0], AWAY[1], 0), TeleportType.NORMAL, false);
      f.step(16);
      assert.deepEqual(at(f.p), AWAY);
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
      assert.ok(f.p.getForceMovement() == null);
      const opened = f.log.filter((e) => e.m === 'sendObject' && e.args[0].getId() === 780).length;
      assert.equal(f.log.filter((e) => e.m === 'sendObjectRemoval' && e.args[0].getId() === 780).length, opened, 'the doorway is shut again');
    });
  }
}


for (const [side, offset] of [['outside', 0], ['inside', 2]]) {
  test(`a teleport landing in the tick the step is under way (${side === 'outside' ? 'walk in' : 'walk out'}) wins over the step`, async (t) => {
    const f = actor(t, 'complete');
    const [x, y] = DOORS[1];
    f.p.moveTo(new core.Location(...(side === 'outside' ? [x + 1, y] : [x - 1, y - 1]), 0)); f.p.setNeedsPlacement(false);
    await click(f, doorId(), x, y);
    for (let i = 0; i < 6 && !sounds(f).length; i++) f.step();
    f.step(offset);
    assert.ok(f.p.getForceMovement() != null, 'the step is under way');
    f.p.moveTo(new core.Location(AWAY[0], AWAY[1], 0)); f.p.setNeedsPlacement(false);
    f.step(8);
    assert.deepEqual(at(f.p), AWAY);
    assert.ok(f.p.getForceMovement() == null);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });
}

for (const side of ['outside', 'inside']) {
  for (const offset of [0, 1, 2]) {
    test(`cancelTasks(player) ${offset} ticks after the sound of a walk ${side === 'outside' ? 'in' : 'out'} strands nothing`, async (t) => {
      const f = actor(t, 'complete');
      const [x, y] = DOORS[0];
      f.p.moveTo(new core.Location(...(side === 'outside' ? [x + 1, y] : [x - 1, y - 1]), 0)); f.p.setNeedsPlacement(false);
      await click(f, doorId(), x, y);
      for (let i = 0; i < 6 && !sounds(f).length; i++) f.step();
      f.step(offset);
      core.TaskManager.cancelTasks(f.p); core.TaskManager.cancelTasks(f.p.getIndex());
      f.step(10);
      assert.deepEqual(at(f.p), side === 'outside' ? [x, y] : [x + 1, y], 'the crossing still completes');
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
      assert.ok(f.p.getForceMovement() == null);
      const opened = f.log.filter((e) => e.m === 'sendObject' && e.args[0].getId() === 780).length;
      assert.equal(f.log.filter((e) => e.m === 'sendObjectRemoval' && e.args[0].getId() === 780).length, opened);
      await click(f, doorId(), x, y); f.step(8);
      assert.equal(sounds(f).length, 2, 'the door works again at once');
    });
  }
}

test('a crossing the player leaves by logging out frees the hold and the flag', async (t) => {
  const [x, y] = DOORS[2];
  const f = actor(t, 'complete');
  f.p.moveTo(new core.Location(x + 1, y, 0)); f.p.setNeedsPlacement(false);
  await click(f, doorId(), x, y);
  core.World.getPlayers().remove(f.p);
  f.step(6);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  assert.ok(f.p.getForceMovement() == null);
});

test('Tiadeche\'s shop opens from inside the hut after the quest, from his own spawn', async (t) => {
  const { NpcSpawnDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader');
  const { ShopManager } = require('../dist/game/model/container/shop/ShopManager');
  // The server's own start-up (GameBuilder) loads the shops; a bare harness has none and answers "Nothing interesting happens."
  if (!ShopManager.hasShop(1348)) {
    const { ShopDefinitionLoader } = require('../dist/game/definition/loader/impl/ShopDefinitionLoader');
    assert.equal(new ShopDefinitionLoader().load(), true);
    ShopManager.initialize();
  }
  assert.ok(ShopManager.hasShop(1348), "Tiadeche's Karambwan Stall is loaded");
  const row = require('../data/definitions/npc-spawns.json').find((spawn) => spawn.id === 4700);
  assert.deepEqual([row.x, row.y, row.level], [2781, 3057, 0]);
  const radius = new NpcSpawnDefinitionLoader().toDefinition(row, 'tbwt-test').getRadius();
  const npc = PM.spawnNpc({ id: row.id, x: row.x, y: row.y, z: row.level, wanderRadius: radius });
  t.after(() => core.World.getNpcs().remove(npc));
  const [x, y] = DOORS[0];
  const f = actor(t, 'complete');
  f.p.moveTo(new core.Location(x + 1, y, 0)); f.p.setNeedsPlacement(false);
  await click(f, doorId(), x, y); f.step(6);
  assert.deepEqual(at(f.p), [x, y]);
  const definition = npc.getCurrentDefinition(f.p);
  assert.equal(definition.getName(), 'Tiadeche');
  const op = definition.getActions().indexOf('Trade') + 1;
  assert.equal(op, 3);
  await f.c.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: op }]);
  for (let i = 0; i < 8 && !ShopManager.getOpenShop(f.p); i++) {
    f.c.processTurnPackets();
    const queue = f.p.getMovementQueue(); queue.beginCycle(); queue.processEntityPursuit(); if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(f.p.getIndex()); f.step();
  }
  assert.ok(ShopManager.getOpenShop(f.p), 'the shop is open');
  assert.equal(ShopManager.getOpenShop(f.p).name, "Tiadeche's Karambwan Stall");
});

test('the statue after the quest: prayer to full, kneel, filterable line, sound 2674; before: the refusal', async (t) => {
  const statue = core.CacheDefinitions.getLocId('tbwt_tribal_statue');
  const f = actor(t, 'complete');
  f.p.setAttribute('quest.tai_bwo_wannai_trio.tinsay', 8);
  f.p.moveTo(new core.Location(2796, 3089, 0)); f.p.setNeedsPlacement(false);
  const skills = f.p.getSkillManager(); skills.setMaxLevels(core.Skill.PRAYER, 40, false); skills.setCurrentLevels(core.Skill.PRAYER, 3, false);
  await click(f, statue, 2795, 3090); f.step(3);
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 40);
  assert.ok(f.log.some((e) => e.m === 'sendSound' && e.args[0] === 2674));
  assert.ok(f.log.some((e) => e.m === 'sendTypedMessage' && e.args[1] === 'You recharge your Prayer points.'));
  const g = actor(t, 'none');
  g.p.moveTo(new core.Location(2796, 3089, 0)); g.p.setNeedsPlacement(false);
  await click(g, statue, 2795, 3090); g.step(3);
  assert.deepEqual(g.messages, ['You do not have permission to pray here.']);
});

test('the statue at full Prayer only says so; it resets the drain and sends the altar events below full', async (t) => {
  const statue = core.CacheDefinitions.getLocId('tbwt_tribal_statue');
  const f = actor(t, 'complete');
  f.p.setAttribute('quest.tai_bwo_wannai_trio.tinsay', 8);
  f.p.moveTo(new core.Location(2796, 3089, 0)); f.p.setNeedsPlacement(false);
  const skills = f.p.getSkillManager(); skills.setMaxLevels(core.Skill.PRAYER, 40, false); skills.setCurrentLevels(core.Skill.PRAYER, 40, false);
  await click(f, statue, 2795, 3090); f.step(3);
  assert.deepEqual(f.messages, ['You already have full Prayer points.']);
  assert.ok(!f.log.some((e) => e.m === 'sendSound' && e.args[0] === 2674));
  const seen = [];
  const hook = PM.emitCustomEvent.bind(PM);
  PM.emitCustomEvent = (name, event, ...rest) => { if (event?.player === f.p) seen.push([name, event.restored]); return hook(name, event, ...rest); };
  t.after(() => { PM.emitCustomEvent = hook; });
  skills.setCurrentLevels(core.Skill.PRAYER, 10, false); f.p.setPrayerPointDrain(500);
  await click(f, statue, 2795, 3090); f.step(3);
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 40);
  assert.equal(f.p.getPrayerPointDrain(), 0);
  for (const name of ['altar:prayed', 'altars:prayed', 'prayer:restored-at-altar']) assert.ok(seen.some(([n]) => n === name), name);
  assert.equal(seen.find(([n]) => n === 'altars:prayed')[1], 30);
  // A dying player gets nothing.
  skills.setCurrentLevels(core.Skill.PRAYER, 10, false);
  f.p.setHitpoints(0);
  const before = f.log.length;
  await click(f, statue, 2795, 3090); f.step(3);
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 10);
});
