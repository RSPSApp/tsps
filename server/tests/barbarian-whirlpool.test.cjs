// Run after `yarn build`: node --test tests/barbarian-whirlpool.test.cjs
// The whirlpool by Otto's Grotto through a real Player, native packets and the real map, as live plays it (Wiki,
// Transcript:Whirlpool (Baxtorian Falls)): before Otto's pyre-ship lesson it sweeps the player down the river
// (leagues-vi rsprox 1149 ticks 9097-9122); after it the first dive shows the warning box and asks (1149 ticks
// 9607-9721), and later dives go straight into the Ancient Cavern (rsprox 1056 ticks 172-199). LocTeleports, whose
// generic row for this loc may load first, is registered before Barbarian Training here.
const assert = require('node:assert/strict');
const path = require('node:path');
const {test, before, after} = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const {CachePipeline} = require('../dist/game/cache/CachePipeline');
const {PluginManager: PM} = require('../dist/plugins/PluginManager');
const {Player} = require('../dist/game/entity/impl/player/Player');
const {PlayerSession} = require('../dist/net/PlayerSession');
const {ClientConnection} = require('../dist/net/NetworkBuilder');

const WHIRLPOOL = {id: 25274, x: 2510, y: 3506};
const STAND = [2512, 3516, 0], MIDDLE = [2512, 3508, 0], DOWNSTREAM = [2531, 3446, 0], CAVERN = [1763, 5365, 1];
const TRIED = 3765;
const SWEPT = [
  'You are swept, out of control, through horrific underwater currents.',
  'You are swirled beneath the water, dashed against sharp rocks.',
  'You find yourself on the banks of the river, far below the lake.',
];
const DIVE = [
  'You dive into the swirling maelstrom of the whirlpool.',
  'You are swirled beneath the water, the darkness and pressure are overwhelming.',
  'Mystical forces guide you into a cavern below the whirlpool.',
];
const WARNING = 'You realise that you are about to attempt entry an unknown and potentially hideously dangerous place, with no known exits. Doughty barbarian warriors have entered, never to return.';
const QUESTION = 'Are you really sure you wish to enter?';
const YES = 'Yes, I wish to enter the unknown.', NO = 'No, I fear the unknown perils.';
let core, serial = 0;
/** Each fixture's note of the tick its whirlpool click is handled, seen ahead of the owners' before-hooks. */
const onClick = new Map();
const hookErrors = [], oldError = console.error;

before(async () => {
  console.error = (...args) => { hookErrors.push(args.map(String).join(' ')); oldError(...args); };
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.createApi('WhirlpoolClicks').onBeforeObjectInteraction((event) => {
    if (event.objectId === WHIRLPOOL.id) onClick.get(event.player)?.();
  });
  require('../plugins/world/LocTeleports.plugin').register(PM.createApi('LocTeleports'));
  require('../plugins/npcs/NpcDialogues.plugin').register(PM.createApi('NpcDialogues'));
  require('../plugins/npcs/BarbarianTraining.plugin').register(PM.createApi('BarbarianTraining'));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(WHIRLPOOL.x, WHIRLPOOL.y);
  PM.emitServerStartup({});
  core.TaskManager.process();
});

after(() => {
  try {
    PM.emitServerShutdown({});
    assert.deepEqual(hookErrors, [], 'owners must not throw');
  } finally { console.error = oldError; }
});

function fixture(t, training) {
  const channel = {kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {}};
  const session = new PlayerSession(channel);
  session.sendClientPacket = () => {};
  const p = new Player(session);
  p.setUsername(`whirlpool${++serial}`);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(...STAND));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  p.setAttribute('barbarian-training', training);
  const connection = new ClientConnection(channel); connection.player = p;
  /** Every line, with the tick it came on: spam (105) apart from plain game messages. */
  const lines = [];
  let now = 0, handled = -1;
  onClick.set(p, () => { handled = now; });
  const sender = p.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text) => { lines.push({tick: now, spam: type === core.ChatType.SPAM, text: String(text)}); return typed(type, text); };
  const message = p.sendMessage.bind(p);
  p.sendMessage = (text) => { lines.push({tick: now, spam: false, text: String(text)}); return message(text); };
  /** Every hit queued on the player, with the tick it came on. */
  const hits = [];
  const queue = p.getCombat().getHitQueue();
  const pending = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (list) => { for (const h of list) hits.push({tick: now, damage: h.getDamage()}); return pending(list); };
  /** Where the player stood after each tick. */
  const where = [];
  const tick = () => {
    now++;
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    core.TaskManager.process();
    connection.processTurnPackets();
    const q = p.getMovementQueue(); q.beginCycle(); q.processEntityPursuit(); if (q.hasPendingWork()) q.process();
    core.TaskManager.processWalkTo(p.getIndex());
    p.needsPlacement = false;
    const l = p.getLocation();
    where[now] = [l.getX(), l.getY(), l.getZ()];
  };
  const send = async (packet, turns = 1) => { await connection.dispatch([packet]); for (let i = 0; i < turns; i++) tick(); };
  const current = () => p.getDialogueManager().getCurrent();
  const click = () => send({type: 'object_option', id: WHIRLPOOL.id, x: WHIRLPOOL.x, y: WHIRLPOOL.y, clickType: 1}, 2);
  const resume = () => send({type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1});
  const choose = async (text) => {
    const choices = current()?.getOptions?.();
    assert.ok(choices?.includes(text), `"${text}" in ${JSON.stringify(choices)}`);
    await send({type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: choices.indexOf(text) + 1});
  };
  t.after(() => {
    p.getPacketSender().sendInterfaceRemoval();
    if (p.isRegistered()) PM.emitPlayerDisconnect({player: p});
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    if (p.isRegistered()) core.World.getPlayers().removes(p);
  });
  return {p, lines, hits, where, tick, ticks: (n) => { for (let i = 0; i < n; i++) tick(); }, current, click, resume, choose,
    now: () => now, handled: () => handled};
}

/** The tick the player first stood on `tile` (from tick `from` on). */
const firstAt = (where, tile, from = 0) => {
  for (const [tick, at] of where.entries()) if (tick >= from && at?.join() === tile.join()) return tick;
  return -1;
};

/** Hitpoints at `level`, current and maximum. */
const setHitpoints = (p, level) => p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, level).setCurrentLevel(core.Skill.HITPOINTS, level, true);

test('before the pyre-ship lesson the whirlpool sweeps the player down the river, its three lines once each, and hurts them', async (t) => {
  const f = fixture(t, {firemaking: 3, pyreShips: 0});
  setHitpoints(f.p, 99);
  await f.click();
  f.ticks(25);
  const handled = f.handled();
  assert.ok(!f.current(), 'no warning box or question');
  const jump = firstAt(f.where, MIDDLE), landed = firstAt(f.where, DOWNSTREAM);
  assert.equal(jump - handled, 3, 'the jump three ticks after the click is handled (1149 ticks 9098 to 9101)');
  assert.equal(landed - handled, 17, 'down the river at 17 (9115)');
  assert.deepEqual(f.lines, SWEPT.map((text, i) => ({tick: landed + i, spam: true, text})), 'each line once, on the move and the next two ticks');
  assert.deepEqual(f.where.at(-1), DOWNSTREAM);
  assert.equal(f.p.getPacketSender().getVarbit(TRIED), 0, 'brut_tried_pool stays unset');
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false, 'the player may walk again');
  // 1149 tick 9120, the fade in: a hitsplat of 12, hitpoints 99 to 87 (as quoted in the review of #10621).
  assert.deepEqual(f.hits, [{tick: handled + 22, damage: 12}], 'one hit of 12 at the fade in (9120)');
  assert.equal(f.p.getHitpointsAfterPendingDamage(), 87);
});

test('the sweep\'s hit never kills: a player on 5 hitpoints is left on 1, one on 1 takes none', async (t) => {
  for (const [level, damage] of [[5, 4], [1, 0]]) {
    const f = fixture(t, {firemaking: 3, pyreShips: 0});
    setHitpoints(f.p, level);
    await f.click();
    f.ticks(25);
    assert.deepEqual(f.hits.map((h) => h.damage), damage ? [damage] : [], `on ${level} hitpoints`);
    assert.equal(f.p.getHitpointsAfterPendingDamage(), 1);
    assert.deepEqual(f.where.at(-1), DOWNSTREAM);
  }
});

test('after the lesson the first dive warns and asks; Yes dives into the Ancient Cavern and later dives go straight down', async (t) => {
  const f = fixture(t, {firemaking: 3, pyreShips: 1});
  await f.click();
  assert.equal(f.current()?.getText?.(), WARNING, 'the message box (1149 line 147569)');
  // The box's text is also in chat (message_game type=mesbox, 1149 line 147569), on the tick the box opens.
  const warning = {tick: f.handled(), spam: false, text: WARNING};
  assert.deepEqual(f.lines, [warning], 'nothing else in chat yet');
  await f.resume();
  assert.deepEqual(f.current()?.getOptions?.(), [YES, NO]);
  assert.equal(f.current().getTitle?.() ?? QUESTION, QUESTION);
  await f.choose(YES);
  const answered = f.now();
  f.ticks(25);
  const jump = firstAt(f.where, MIDDLE, answered), landed = firstAt(f.where, CAVERN, answered);
  assert.equal(jump - answered, 4, 'the jump four ticks after the answer (1149 ticks 9696 to 9700)');
  assert.equal(landed - answered, 18, 'in the cavern at 18 (9714)');
  assert.deepEqual(f.lines, [warning, ...DIVE.map((text, i) => ({tick: landed + i, spam: true, text}))]);
  assert.equal(f.p.getPacketSender().getVarbit(TRIED), 1, 'brut_tried_pool set on the dive (1149 line 148132)');
  assert.equal(f.p.getAttribute('barbarian-training').triedPool, true, 'and saved');

  f.lines.length = 0;
  f.p.moveTo(new core.Location(...STAND));
  f.tick();
  await f.click();
  assert.ok(!f.current(), 'no warning the second time (rsprox 1056)');
  f.ticks(25);
  const handled = f.handled();
  const again = firstAt(f.where, CAVERN, handled + 1);
  assert.equal(again - handled, 17, 'in the cavern 17 ticks after the click is handled (1056 ticks 175 to 192)');
  assert.deepEqual(f.lines, DIVE.map((text, i) => ({tick: again + i, spam: true, text})));
  assert.deepEqual(f.hits, [], 'a dive into the cavern does not hurt');
});

test('a logout asked for mid-dive is refused, and a dropped connection lands the player downstream, not in the pool', async (t) => {
  const f = fixture(t, {firemaking: 3, pyreShips: 0});
  await f.click();
  const handled = f.handled();
  f.ticks(5); // past the jump (+3): the player is in the whirlpool's middle
  assert.deepEqual(f.where.at(-1), MIDDLE);
  assert.equal(PM.emitCanLogout(f.p), "You can't log out right now.", 'logout waits for the dive (the server\'s usual line)');
  PM.emitPlayerLogout({player: f.p, username: f.p.getUsername()});
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], DOWNSTREAM, 'landed where the dive goes, before the save');
  f.ticks(20);
  assert.deepEqual(f.lines, [], 'the dive\'s lines never play for a gone player');
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  assert.ok(handled > 0);
});

test('No keeps the player on the bank with the Wiki\'s line', async (t) => {
  const f = fixture(t, {firemaking: 3, pyreShips: 1});
  await f.click();
  await f.resume();
  await f.choose(NO);
  f.ticks(20);
  assert.deepEqual(f.lines.map(({text}) => text), [WARNING, 'You decide that discretion is the better part of valour.']);
  assert.deepEqual(f.where.at(-1), STAND);
  assert.equal(f.p.getPacketSender().getVarbit(TRIED), 0);
});
