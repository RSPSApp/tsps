// Run after `yarn build`: node --test tests/clock-tower-capture.test.cjs
//
// Clock Tower against the user's revision 242 capture of a whole run (local recording 1002024, ticks 10796-11566;
// docs/quests/clock-tower): Brother Kojo's start and finish, the ladders and stairs of the tower and its cellar, the
// cogs and their spindles, the secret wall, the red-hot black cog, the rat cage's lever, the poisoned trough and the
// rats, the unhinged gate and the completion scroll. Real plugins, a real Player and world NPCs, the client's packets,
// the map's locs and the ground spawns.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('./helpers/clean-hook-log.cjs');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const QuestRuntime = require('../plugins/quests/QuestRuntime');

let core;
let quest;
const VARP_COGQUEST = 10;
const BITS = 'quest.clock_tower.bits';

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.createApi('ClockTowerCaptureTest').onCustomEvent('npc-dialogue:hook', (event) => watchHook?.(event));
  PM.emitServerStartup({});
  quest = QuestRuntime.getRegisteredQuests().find((q) => q.key === 'clock_tower');
  new (require('../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader').GroundItemSpawnDefinitionLoader)().load();
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.init?.();
  for (const [x, y] of [[2568, 3243], [2621, 3261], [2575, 3255], [2566, 9642], [2575, 9631], [2586, 9654], [2613, 9639], [2583, 9613]]) {
    RegionManager.loadMapFiles(x, y, true);
  }
});
after(() => PM.emitServerShutdown({}));

const npcId = (name) => core.CacheDefinitions.getNpcId(name);
const locId = (name) => core.CacheDefinitions.getLocId(name);
const seq = (name) => core.CacheDefinitions.getSeqId(name);
const I = () => core.ItemIdentifiers;
const KOJO = () => npcId('brother_kojo');

/** Set by a test that watches the quest's dialogue hook, after every plugin has answered it. */
let watchHook = null;
let nextIndex = 3400;
function fixture(t, [x, y, z]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++); p.setUsername(`cogs${nextIndex}`);
  p.setRegistered(true); p.setLocation(new core.Location(x, y, z)); p.needsPlacement = false;
  p.setAttribute('bot-skip-persistence', true);
  core.World.getPlayers?.().add?.(p);
  const c = new ClientConnection(channel); c.player = p;
  const log = [];
  const tick = () => log.tick ?? 0;
  const sender = p.getPacketSender();
  for (const name of ['sendMessage', 'sendConfig', 'sendSoundEffect', 'sendJingle', 'sendInterface', 'sendString', 'sendItemOnInterfaces', 'sendInterfacePosition']) {
    const original = sender[name]?.bind(sender);
    if (!original) continue;
    t.mock.method(sender, name, (...args) => { log.push([tick(), name, ...args]); return original(...args); });
  }
  const anim = p.performAnimation.bind(p);
  p.performAnimation = (a) => { log.push([tick(), 'player-anim', a?.getId?.()]); return anim(a); };
  const spawned = [];
  t.after(() => {
    for (const npc of spawned) core.World.getNpcs().remove(npc);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.World.getPlayers?.().remove?.(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  const npc = (id, [nx, ny, nz]) => {
    const n = core.NPC.create(id, new core.Location(nx, ny, nz));
    core.World.getNpcs().add(n);
    spawned.push(n);
    return n;
  };
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      log.tick = tick() + 1;
      core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process();
      c.processTurnPackets();
      const movement = p.getMovementQueue();
      movement.beginCycle?.();
      movement.processEntityPursuit?.();
      if (movement.hasPendingWork?.() ?? true) movement.process();
      core.TaskManager.processWalkTo?.(p.getIndex());
      core.World.getNpcs?.().forEach?.((other) => other?.getMovementQueue?.().process?.());
    }
  };
  const send = async (packet) => { await c.dispatch([packet]); c.processTurnPackets(); };
  const current = () => p.getDialogueManager().getCurrent();
  const cont = async () => send({ type: 'dialogue_continue', widgetId: p.getPacketSender().getChatboxGroupId() << 16, childIndex: -1 });
  const choose = async (index) => {
    const groupId = p.getPacketSender().getChatboxGroupId();
    const prompt = core.MultiChatboxPrompt.getPending(p);
    await send(prompt || groupId === (core.OptionDialogue.OPTIONS_WIDGET_ID >>> 16)
      ? { type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index }
      : { type: 'widget_action', widgetId: groupId << 16, groupId, childId: 0, buttonNum: index });
  };
  const read = () => {
    const entry = current();
    if (!entry) return null;
    if (entry instanceof core.NpcDialogue) return ['npc', entry.getNpcId(), entry.getText()];
    if (entry instanceof core.PlayerDialogue) return ['player', 'player', entry.getText()];
    if (entry instanceof core.OptionDialogue) return ['options', entry.getOptions()];
    if (entry instanceof core.ItemStatementDialogue) return ['item', entry.getItemId(), entry.getText()];
    if (entry instanceof core.StatementDialogue) return ['box', null, entry.getText()];
    return ['other'];
  };
  const pending = () => !!core.MultiChatboxPrompt.getPending(p);
  /** Talks through, answering menus with `choices` (1-based); returns the lines shown. */
  const talk = async (choices = [], { stop, onLine } = {}) => {
    const lines = [];
    let idle = 0;
    for (let i = 0; i < 120; i++) {
      step();
      const line = read();
      if (!line) {
        if (pending()) {
          lines.push(['options', core.MultiChatboxPrompt.getPending(p).options]);
          if (!choices.length) break;
          await choose(choices.shift());
          continue;
        }
        if (++idle > (lines.length ? 1 : 8)) break;
        continue;
      }
      idle = 0;
      if (line[0] === 'other') continue;
      lines.push(line);
      onLine?.(line);
      if (stop?.(line)) break;
      if (line[0] === 'options') { if (!choices.length) break; await choose(choices.shift()); continue; }
      await cont();
    }
    return lines;
  };
  const clickNpc = (target, clickType) => send({ type: 'npc_option', index: target.getIndex(), clickType });
  const clickLoc = (id, x, y, clickType = 1) => send({ type: 'object_option', id, x, y, clickType });
  const slot = (id) => p.getInventory().getItems().findIndex((item) => item?.getId() === id);
  const give = (id, n = 1) => p.getInventory().adds(id, n);
  const useOnLoc = (itemId, id, x, y) => send({ type: 'item_on_object', itemId, slot: slot(itemId), widgetId: 149 << 16, objectId: id, x, y });
  const take = (itemId, x, y) => send({ type: 'ground_item_action', itemId, x, y, option: 'Take' });
  const since = (from) => log.filter((entry) => entry[0] >= from);
  const messages = (from = 0) => since(from).filter((e) => e[1] === 'sendMessage').map((e) => e[2]);
  const sounds = (from = 0) => since(from).filter((e) => e[1] === 'sendSoundEffect').map((e) => e[2]);
  const anims = (from = 0) => since(from).filter((e) => e[1] === 'player-anim').map((e) => e[2]);
  const varp = (id) => sender.getVarp?.(id) ?? sender.getConfig?.(id);
  const amount = (id) => p.getInventory().getAmount(id);
  const at = () => { const l = p.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
  /** Moves the player as a teleport would, with the placement the player update then finishes. */
  const place = (px, py, pz = 0) => {
    p.moveTo(new core.Location(px, py, pz));
    p.setNeedsPlacement?.(false); p.needsPlacement = false;
    p.setResetMovementQueue?.(false);
    step();
  };
  return { p, place, log, tick, step, send, npc, talk, read, cont, choose, clickNpc, clickLoc, give, slot, useOnLoc, take,
    since, messages, sounds, anims, varp, amount, current, at };
}

const texts = (lines) => lines.filter((l) => l[0] !== 'options').map((l) => l[2]);
const loc = (id, x, y, z = 0) => core.MapObjects.get(id, new core.Location(x, y, z), null);
const ground = (itemId, x, y, z = 0) => core.ItemOnGroundManager.getGroundItem(null, itemId, new core.Location(x, y, z), null);
/** The world spawn of a quest item, put back if an earlier test took it. */
const spawn = (itemId, x, y, z = 0) => ground(itemId, x, y, z)
  ?? core.ItemOnGroundManager.register(new core.ItemOnGround(require('../dist/game/entity/impl/grounditem/ItemOnGround').State.SEEN_BY_EVERYONE, null, new core.Location(x, y, z), new core.Item(itemId, 1), false, -1, null));
/** Walks the player through `n` ticks until it stands still (an approach, a climb or a crossing). */
const settle = (f, max = 16) => {
  let last = f.at().join();
  let still = 0;
  for (let i = 0; i < max; i++) {
    f.step();
    const now = f.at().join();
    still = now === last ? still + 1 : 0;
    if (still >= 5) return;
    last = now;
  }
};

// ----- Brother Kojo --------------------------------------------------------------------------------------------

/** The head animations below are read from the recordings, not from the plugin's data. */
const RECORDED_HEADS = 'the heads, line by line, of rsprox.com 36efc1fd9cb24b5da3ae15375a5dbe61 (ticks 202-239 and 799-806) and d26d02cf88f94aa1a61b1f17e6565043 (ticks 642-676 and 1239-1246)';
const trackHeads = (t, f) => {
  const heads = [];
  const sender = f.p.getPacketSender();
  const original = sender.sendInterfaceAnimation.bind(sender);
  t.mock.method(sender, 'sendInterfaceAnimation', (uid, id) => { heads.push(id); return original(uid, id); });
  return heads;
};

test('Kojo starts the quest: the recorded lines, his own head, and varp 10 0 -> 1 as "Well, I\'ll do my best." is continued (ticks 10796-10854)', async (t) => {
  const f = fixture(t, [2569, 3248, 0]);
  const kojo = f.npc(KOJO(), [2568, 3248, 0]);
  const heads = trackHeads(t, f);
  await f.clickNpc(kojo, 1);
  let started = null;
  const lines = await f.talk([1], { onLine: (line) => { if (started === null && f.varp(VARP_COGQUEST) === 1) started = line[2]; } });
  assert.deepEqual(lines.slice(0, 6), [
    ['player', 'player', 'Hello monk.'],
    ['npc', KOJO(), 'Hello adventurer. My name is Brother Kojo. Do you happen to know the time?'],
    ['player', 'player', "No, sorry, I don't."],
    ['npc', KOJO(), 'Exactly! This clock tower has recently broken down, and without it nobody can tell the correct time. I must fix it before the town people become too angry!'],
    ['npc', KOJO(), "I don't suppose you could assist me in the repairs? I'll pay you for your help."],
    ['options', ['Yes.', 'No.']],
  ]);
  assert.deepEqual(texts(lines.slice(6)), ['OK old monk, what can I do?',
    "Oh, thank you kindly! In the cellar below, you'll find four cogs. They're too heavy for me, but you should be able to carry them one at a time.",
    "I know one goes on each floor... but I can't exactly remember which goes where specifically. Oh well, I'm sure you can figure it out fairly easily.",
    "Well, I'll do my best.",
    'Thank you again! And remember to be careful, the cellar is full of strange beasts!']);
  assert.equal(started, 'Thank you again! And remember to be careful, the cellar is full of strange beasts!',
    'the quest starts after the player\'s last line (tick 10849), before Kojo\'s warning');
  assert.equal(quest.getStage(f.p), 1);
  assert.equal(f.varp(VARP_COGQUEST), 1);
  assert.deepEqual(heads, [588, 555, 610, 590, 555, 567, 570, 577, 588, 568], RECORDED_HEADS);
});

test('Kojo: "No." declines without starting (Wiki transcript)', async (t) => {
  const f = fixture(t, [2569, 3248, 0]);
  const kojo = f.npc(KOJO(), [2568, 3248, 0]);
  await f.clickNpc(kojo, 1);
  const lines = await f.talk([2]);
  assert.deepEqual(texts(lines).slice(-2), ['Not now old monk.', 'OK then. Come back and let me know if you change your mind.']);
  assert.equal(quest.getStage(f.p), 0);
});

// ----- Ladders and stairs --------------------------------------------------------------------------------------

for (const [label, id, [lx, ly, lz], from, to, animName] of [
  ['the tower cellar ladder down (tick 10868)', 'ladder_cellar', [2566, 3242, 0], [2566, 3243, 0], [2566, 9643, 0], 'human_pickupfloor'],
  ['the cellar ladder up (tick 10983)', 'ladder_from_cellar', [2566, 9642, 0], [2566, 9641, 0], [2566, 3241, 0], 'human_reachforladder'],
  ['the ladder by Brother Cedric down (tick 11040)', 'ladder_cellar', [2621, 3261, 0], [2621, 3260, 0], [2621, 9660, 0], 'human_pickupfloor'],
  ['the blue cog cell\'s ladder up (tick 11146)', 'ladder_from_cellar', [2572, 9631, 0], [2572, 9632, 0], [2572, 3232, 0], 'human_reachforladder'],
  ['the blue cog cell\'s ladder up from its west side (rsprox.com 36efc1fd tick 489)', 'ladder_from_cellar', [2572, 9631, 0], [2571, 9631, 0], [2571, 3231, 0], 'human_reachforladder'],
  ['the blue cog cell\'s ladder up from its south side (rsprox.com d26d02cf tick 920)', 'ladder_from_cellar', [2572, 9631, 0], [2572, 9630, 0], [2572, 3230, 0], 'human_reachforladder'],
  ['the blue cog cell\'s ladder up from its east side (inferred)', 'ladder_from_cellar', [2572, 9631, 0], [2573, 9631, 0], [2573, 3231, 0], 'human_reachforladder'],
  ['the white cog room\'s ladder up (tick 11475)', 'ladder_from_cellar', [2575, 9655, 0], [2576, 9655, 0], [2576, 3255, 0], 'human_reachforladder'],
]) {
  test(`ladders: ${label}`, async (t) => {
    const f = fixture(t, from);
    const start = f.tick();
    await f.clickLoc(locId(id), lx, ly, 1);
    settle(f);
    assert.deepEqual(f.at(), to);
    assert.ok(f.anims(start).includes(seq(animName)), `${animName} plays`);
  });
}

for (const [label, id, [lx, ly, lz], clickType, from, to] of [
  ['ground floor up (tick 11165)', 'spiralstairs', [2572, 3240, 0], 1, [2572, 3242, 0], [2571, 3241, 1]],
  ['ground floor up from the east (rsprox.com 36efc1fd tick 522)', 'spiralstairs', [2572, 3240, 0], 1, [2573, 3242, 0], [2571, 3241, 1]],
  ['ground floor up from the west (rsprox.com d26d02cf tick 1184)', 'spiralstairs', [2572, 3240, 0], 1, [2571, 3240, 0], [2571, 3241, 1]],
  ['first floor down from the south (rsprox.com 36efc1fd tick 793)', 'spiralstairsmiddle', [2572, 3240, 1], 3, [2572, 3242, 1], [2572, 3242, 0]],
  ['first floor down (tick 11211)', 'spiralstairsmiddle', [2572, 3240, 1], 3, [2571, 3241, 1], [2572, 3242, 0]],
  ['first floor up (tick 11511)', 'spiralstairsmiddle', [2572, 3240, 1], 2, [2571, 3241, 1], [2571, 3241, 2]],
  ['top floor down (tick 11526)', 'spiralstairstop', [2572, 3241, 2], 1, [2571, 3241, 2], [2572, 3242, 1]],
]) {
  test(`stairs: ${label}`, async (t) => {
    const f = fixture(t, from);
    await f.clickLoc(locId(id), lx, ly, clickType);
    settle(f);
    assert.deepEqual(f.at(), to);
  });
}

test('stairs: the first floor\'s Climb still asks which way, and both answers land as recorded', async (t) => {
  for (const [answer, to] of [[1, [2571, 3241, 2]], [2, [2572, 3242, 0]]]) {
    const f = fixture(t, [2571, 3241, 1]);
    await f.clickLoc(locId('spiralstairsmiddle'), 2572, 3240, 1);
    f.step(2);
    assert.equal(core.MultiChatboxPrompt.getPending(f.p)?.options.length, 2);
    await f.choose(answer);
    settle(f);
    assert.deepEqual(f.at(), to);
  }
});

// ----- Cogs, spindles and the cellar -----------------------------------------------------------------------------

const started = (f, stage = 1, bits = 0) => { quest.setStage(f.p, stage); f.p.setAttribute(BITS, bits); };

test('the red cog: taken from its spawn, one cog at a time, and onto the red spindle: "The cog fits perfectly." and varp 10 1 -> 2 (ticks 10932, 10994-10997)', async (t) => {
  const f = fixture(t, [2583, 9614, 0]);
  started(f);
  assert.ok(spawn(I().RED_COG, 2583, 9613), 'the red cog lies at 2583,9613');
  await f.take(I().RED_COG, 2583, 9613);
  f.step(3);
  assert.equal(f.amount(I().RED_COG), 1);
  // Ours (2004 script, no OSRS recording): a second cog is refused.
  spawn(I().BLUE_COG, 2583, 9614);
  let from = f.tick();
  await f.take(I().BLUE_COG, 2583, 9614);
  f.step(3);
  assert.equal(f.amount(I().BLUE_COG), 0);
  assert.ok(f.messages(from).includes('The cogs are too heavy to carry more than one at a time.'));

  f.place(2567, 3243, 0); // where the recording stood (tick 10997)
  from = f.tick();
  await f.useOnLoc(I().RED_COG, 27, 2567, 3241); // the ground floor's decoy spindle (clockpole, 27)
  f.step(3);
  assert.equal(f.amount(I().RED_COG), 1, 'not on the wrong spindle');
  await f.useOnLoc(I().RED_COG, locId('brokeclockpole_red'), 2568, 3243);
  f.step(3);
  assert.ok(f.messages(from).includes("The cog doesn't seem to fit."));
  assert.ok(f.messages(from).includes('The cog fits perfectly.'));
  assert.equal(f.amount(I().RED_COG), 0);
  assert.equal(quest.getStage(f.p), 2);
  assert.equal(f.varp(VARP_COGQUEST), 2);
});

test('the black cog without water: the Wiki\'s red-hot box, and the cog stays', async (t) => {
  const f = fixture(t, [2613, 9640, 0]);
  started(f, 3, (1 << 4) | (1 << 1));
  spawn(I().BLACK_COG, 2613, 9639);
  await f.take(I().BLACK_COG, 2613, 9639);
  f.step(3);
  assert.deepEqual(f.read(), ['box', null, 'The cog is red hot from the flames. You cannot pick it up.']);
  await f.cont();
  f.step(2);
  assert.equal(f.amount(I().BLACK_COG), 0);
  assert.ok(ground(I().BLACK_COG, 2613, 9639));
});

test('the black cog with a bucket of water: the box, then the cog taken and the bucket emptied in its slot as it is continued (ticks 11288-11293)', async (t) => {
  const f = fixture(t, [2613, 9640, 0]);
  started(f, 3, (1 << 4) | (1 << 1));
  const bucketSlot = 5; // the slots before it stay empty: the bucket must not move into them
  f.p.getInventory().setItem(bucketSlot, new core.Item(I().BUCKET_OF_WATER, 1));
  spawn(I().BLACK_COG, 2613, 9639);
  await f.take(I().BLACK_COG, 2613, 9639);
  f.step(2);
  assert.deepEqual(f.read(), ['box', null, 'You pour water over the cog. It quickly cools down enough to take.']);
  assert.equal(f.amount(I().BLACK_COG), 0, 'not yet');
  assert.ok(ground(I().BLACK_COG, 2613, 9639), 'still on the floor while the box is up');
  const continued = f.tick();
  await f.cont();
  f.step(2);
  assert.equal(f.amount(I().BLACK_COG), 1);
  assert.equal(f.p.getInventory().getItems()[bucketSlot]?.getId(), I().BUCKET, 'the empty bucket in the water\'s slot');
  assert.equal(f.slot(I().BLACK_COG), 0, 'the cog in the first free slot');
  assert.deepEqual(f.sounds(continued), [2582], 'pick2, once (tick 11293)');
  assert.equal(ground(I().BLACK_COG, 2613, 9639), null);

  f.place(2571, 9642, 0); // tick 11332
  const from = f.tick();
  await f.useOnLoc(I().BLACK_COG, locId('brokeclockpole_black'), 2570, 9642);
  f.step(3);
  assert.ok(f.messages(from).includes('The cog fits perfectly.'));
  assert.equal(f.varp(VARP_COGQUEST), 4, 'varp 10 3 -> 4 (tick 11332)');
});

test('the blue cog cell\'s wall: inviswall and the open leaf, scrape, the player on the wall\'s tile, shut two ticks later (ticks 11135-11139)', async (t) => {
  const f = fixture(t, [2576, 9631, 0]);
  const from = f.tick();
  await f.clickLoc(locId('secretdoor2'), 2575, 9631, 1);
  f.step();
  assert.ok(loc(38848, 2575, 9631), 'inviswall on the wall\'s tile');
  assert.ok(loc(locId('inactivesecretdoor2'), 2576, 9631), 'the open leaf east');
  assert.ok(f.sounds(from).includes(2410), 'scrape');
  f.step(2);
  assert.deepEqual(f.at(), [2575, 9631, 0]);
  assert.ok(loc(locId('secretdoor2'), 2575, 9631), 'the wall is back');
  assert.equal(loc(locId('inactivesecretdoor2'), 2576, 9631), null);
});

test('the rat cage: lever A up opens the cage gate (ticks 11405-11408); lever B moves nothing else', async (t) => {
  const f = fixture(t, [2589, 9661, 0]); // tick 11405: two steps to the lever's own tile
  const from = f.tick();
  await f.clickLoc(locId('ctlevera'), 2591, 9661, 1);
  f.step(4);
  assert.deepEqual(f.at(), [2591, 9661, 0]);
  assert.ok(f.anims(from).includes(seq('lever_switch_up_down')));
  assert.ok(f.sounds(from).includes(2400), 'lever');
  assert.ok(loc(locId('ctlevera2'), 2591, 9661), 'ctlevera2 in its place');
  assert.equal(loc(locId('ctratgatea'), 2595, 9657), null, 'the cage gate is gone');
  assert.ok(loc(locId('inactiveprisondoor'), 2596, 9657), 'inactiveprisondoor on the tile east');
  // Ours: pulling it back down shuts the cage again.
  await f.clickLoc(locId('ctlevera2'), 2591, 9661, 1);
  f.step(2);
  assert.ok(loc(locId('ctlevera'), 2591, 9661));
  assert.ok(loc(locId('ctratgatea'), 2595, 9657));
  const leverB = f.tick() + 1;
  await f.clickLoc(locId('ctleverb'), 2593, 9661, 1);
  f.step(4);
  assert.ok(loc(locId('ctleverb2'), 2593, 9661));
  assert.ok(loc(locId('ctratgatea'), 2595, 9657), 'lever B leaves the cage shut');
  await f.clickLoc(locId('ctleverb2'), 2593, 9661, 1);
  f.step(4);
  assert.ok(loc(locId('ctleverb'), 2593, 9661));
  assert.deepEqual(f.anims(leverB), [seq('lever_switch_up_down'), seq('lever_switch_up_down')]);
  assert.deepEqual(f.sounds(leverB), [], 'lever B is silent (rsprox.com b51d6217 ticks 21672 and 21679)');
});

test('the gate before the poison: "This door does not seem to be openable." (Wiki)', async (t) => {
  const f = fixture(t, [2580, 9656, 0]);
  started(f, 4);
  const from = f.tick();
  await f.clickLoc(locId('ctratgatec'), 2579, 9656, 1);
  f.step(3);
  assert.ok(f.messages(from).includes('This door does not seem to be openable.'));
  assert.equal(f.read(), null);
  assert.ok(f.at()[0] >= 2579, 'still east of the gate');
});

test('the poisoned trough: four game messages, the rats walk over, die and come back (ticks 11414-11464); then the gate\'s box and the walk through (ticks 11457-11469)', async (t) => {
  const f = fixture(t, [2587, 9655, 0]);
  started(f, 4);
  f.give(I().RAT_POISON);
  const rats = [f.npc(npcId('clocktower_rat'), [2582, 9656, 0]), f.npc(npcId('clocktower_rat2'), [2589, 9658, 0])];
  const from = f.tick();
  await f.useOnLoc(I().RAT_POISON, locId('ctfoodtrough'), 2586, 9654);
  f.step(1);
  assert.deepEqual(f.messages(from), ['The rats swarm towards the poisoned food...', '... and devour it hungrily.',
    'You see them smashing against the gates in a panic.', 'They seem to be dying.']);
  assert.equal(f.amount(I().RAT_POISON), 0);
  assert.equal(f.read(), null, 'no box');
  const animated = [];
  for (const rat of rats) {
    const original = rat.performAnimation.bind(rat);
    rat.performAnimation = (a) => { animated.push([f.tick() - from, a?.getId?.()]); return original(a); };
  }
  f.step(10);
  assert.notDeepEqual(rats.map((r) => [r.getLocation().getX(), r.getLocation().getY()]), [[2582, 9656], [2589, 9658]], 'they move');
  f.step(4);
  assert.ok(animated.length === 2 && animated.every(([when, id]) => id === seq('giant_rat_update_death') && when >= 11 && when <= 13), JSON.stringify(animated));
  f.step(4);
  assert.ok(rats.every((r) => !r.isRegistered()), 'gone three ticks after keeling over');

  // The gate: its box, then through as it is continued.
  f.place(2580, 9656, 0);
  await f.clickLoc(locId('ctratgatec'), 2579, 9656, 1);
  f.step(3);
  assert.deepEqual(f.read(), ['box', null, 'The death throes of the rats seem to have shaken the door loose of its hinges. You pick it up and go through.']);
  const through = f.tick();
  await f.cont();
  f.step();
  assert.ok(loc(38848, 2579, 9656), 'inviswall on the gate\'s tile');
  assert.ok(loc(locId('inactiveprisondoor'), 2578, 9656), 'the open gate west');
  assert.ok(f.sounds(through).includes(71), 'iron_door_open');
  f.step(3);
  assert.deepEqual(f.at(), [2578, 9656, 0]);
  assert.ok(loc(locId('ctratgatec'), 2579, 9656), 'the gate is back');
  assert.equal(f.p.getAttribute(BITS) & (1 << 5), 1 << 5, 'the poison is remembered');
});

for (const [name, bStart, logout] of [['one tile behind', 2580, false], ['two tiles behind', 2581, false], ['but logs out while it waits', 2580, true]]) {
  test(`two poisoned players at the gate, the second (${name}) continues its box while the first one's crossing has the gate open`, async (t) => {
    const a = fixture(t, [2580, 9656, 0]);
    const b = fixture(t, [bStart, 9656, 0]);
    for (const f of [a, b]) started(f, 4, 1 << 5);
    await a.clickLoc(locId('ctratgatec'), 2579, 9656, 1);
    await b.clickLoc(locId('ctratgatec'), 2579, 9656, 1);
    for (let i = 0; i < 4; i++) { a.step(); b.step(); }
    assert.equal(a.read()?.[0], 'box');
    assert.equal(b.read()?.[0], 'box');
    await a.cont();
    a.step();
    assert.ok(loc(38848, 2579, 9656), 'the first player has the gate open');
    const waiting = b.at();
    await b.cont();
    if (logout) {
      core.TaskManager.cancelTasks(b.p);
      b.p.setRegistered(false);
    }
    for (let i = 0; i < 8; i++) { a.step(); b.step(); }
    assert.deepEqual(a.at(), [2578, 9656, 0]);
    if (logout) assert.deepEqual(b.at(), waiting, 'a player who left crosses nothing');
    else assert.deepEqual(b.at(), [2578, 9656, 0], 'the second player is on the far side too');
    assert.ok(loc(locId('ctratgatec'), 2579, 9656), 'the gate is back');
    assert.equal(loc(38848, 2579, 9656), null, 'no inviswall is left on the gate tile');
  });
}

// ----- Finishing up ----------------------------------------------------------------------------------------------

test('Kojo with all four cogs placed: the recorded lines, varp 10 5 -> 8 as the reward line is continued, and the scroll (ticks 11537-11560)', async (t) => {
  const f = fixture(t, [2569, 3248, 0]);
  started(f, 5, 0b11110 | 1);
  const kojo = f.npc(KOJO(), [2569, 3249, 0]);
  const coins = f.amount(I().COINS);
  const fm = f.p.getSkillManager().getExperience(core.Skill.FIREMAKING);
  const from = f.tick();
  const heads = trackHeads(t, f);
  await f.clickNpc(kojo, 1);
  let completedOn = null;
  const lines = await f.talk([], { onLine: (line) => { if (completedOn === null && f.varp(VARP_COGQUEST) === 8) completedOn = line[2]; } });
  assert.deepEqual(texts(lines).slice(0, 3), ['I have replaced all the cogs!',
    "Really..? Wait, listen! Well done, well done! Yes yes yes, you've done it! You ARE clever!",
    'The townsfolk will all be able to know the correct time now! Thank you so much for all of your help! And as promised, here is your reward!']);
  assert.equal(completedOn, null, 'not while a line is up');
  assert.deepEqual(heads, [567, 568, 569], RECORDED_HEADS);
  assert.equal(f.varp(VARP_COGQUEST), 8);
  assert.ok(quest.isComplete(f.p));
  assert.equal(f.amount(I().COINS) - coins, 500);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.FIREMAKING) - fm, 1000);
  const strings = f.since(from).filter((e) => e[1] === 'sendString').map((e) => e[2]);
  assert.ok(strings.includes('You have completed Clock Tower!'));
  for (const line of ['1 Quest Point', '1,000 Firemaking XP', '500 Coins']) assert.ok(strings.includes(line), line);
  assert.ok(f.since(from).some((e) => e[1] === 'sendItemOnInterfaces' && e[3] === I().BLACK_COG && e[4] === 400), 'the black cog on the scroll, at the recorded zoom');
  assert.deepEqual(f.since(from).filter((e) => e[1] === 'sendJingle').map((e) => e.slice(2)), [[152, 6325]], 'the recorded jingle');
  assert.ok(f.since(from).some((e) => e[1] === 'sendInterfacePosition' && e[3] === 78 && e[4] === 125));

  // After the quest: Kojo's own line (Wiki), and no more cogs.
  await f.clickNpc(kojo, 1);
  const after = await f.talk();
  assert.deepEqual(texts(after), ['Hello again Brother Kojo.', "Oh hello there traveller. You've done a grand job with the clock. It's just like new."]);
  assert.equal(f.amount(I().COINS) - coins, 500, 'the reward once');
});

test('a cog on its spindle twice, and one taken after the quest (2004 script lines; Wiki: none after completion)', async (t) => {
  const f = fixture(t, [2567, 3243, 0]);
  started(f, 2, 1 << 4);
  f.give(I().RED_COG);
  let from = f.tick();
  await f.useOnLoc(I().RED_COG, locId('brokeclockpole_red'), 2568, 3243);
  f.step(3);
  assert.ok(f.messages(from).includes('You have already placed a cog here.'));
  assert.equal(f.amount(I().RED_COG), 1);
  assert.equal(quest.getStage(f.p), 2);

  const g = fixture(t, [2583, 9614, 0]);
  quest.setStage(g.p, 6);
  spawn(I().RED_COG, 2583, 9613);
  from = g.tick();
  await g.take(I().RED_COG, 2583, 9613);
  g.step(3);
  assert.equal(g.amount(I().RED_COG), 0);
  assert.ok(g.messages(from).includes('You have already completed this quest.'));
});

test('the start\'s game message, and the progress through a save and reload', async (t) => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const f = fixture(t, [2569, 3248, 0]);
  const kojo = f.npc(KOJO(), [2568, 3248, 0]);
  await f.clickNpc(kojo, 1);
  await f.talk([1]);
  assert.ok(f.messages().some((m) => /^You've started a new quest: .*Clock Tower/.test(m)), JSON.stringify(f.messages()));
  quest.setStage(f.p, 3);
  f.p.setAttribute(BITS, (1 << 4) | (1 << 1) | (1 << 5));
  const save = PlayerSave.fromPlayer(f.p);
  assert.match(JSON.stringify(save), /quest\.clock_tower\.bits/, 'the bits are written to the save');
  const g = fixture(t, [2569, 3248, 0]);
  save.applyToPlayer(g.p);
  assert.equal(quest.getStage(g.p), 3);
  assert.equal(g.p.getAttribute(BITS), (1 << 4) | (1 << 1) | (1 << 5), 'cogs placed and the poison survive');
  PM.emitPlayerLogin?.({ player: g.p });
  PM.emitCustomEvent?.('player:bootstrap-complete', { player: g.p });
  assert.equal(g.varp(VARP_COGQUEST), 3, 'varp 10 replayed after the login bootstrap');
});

test('ice gloves worn: the Wiki puts them with the water (the same box), and nothing is emptied', async (t) => {
  const f = fixture(t, [2613, 9640, 0]);
  started(f, 3, (1 << 4) | (1 << 1));
  f.p.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(I().ICE_GLOVES, 1));
  spawn(I().BLACK_COG, 2613, 9639);
  await f.take(I().BLACK_COG, 2613, 9639);
  f.step(2);
  assert.deepEqual(f.read(), ['box', null, 'You pour water over the cog. It quickly cools down enough to take.']);
  await f.cont();
  f.step(2);
  assert.equal(f.amount(I().BLACK_COG), 1);
});

test('the poisoned rats are back where they spawned 24 ticks after they are gone (tick 11438 -> 11462)', async (t) => {
  const f = fixture(t, [2587, 9655, 0]);
  started(f, 4);
  f.give(I().RAT_POISON);
  const before = new Set();
  core.World.getNpcs().forEach((n) => { if (n?.getId?.() === npcId('clocktower_rat')) before.add(n); });
  const rat = f.npc(npcId('clocktower_rat'), [2583, 9659, 0]);
  await f.useOnLoc(I().RAT_POISON, locId('ctfoodtrough'), 2586, 9654);
  let goneAt = null;
  for (let i = 0; i < 20 && goneAt === null; i++) { f.step(); if (!rat.isRegistered()) goneAt = f.tick(); }
  assert.ok(goneAt !== null, 'removed');
  const back = () => { let found = null; core.World.getNpcs().forEach((n) => { if (n && n !== rat && !before.has(n) && n.getId?.() === rat.getId()
    && n.getLocation().getX() === 2583 && n.getLocation().getY() === 9659) found = n; }); return found; };
  for (let i = 0; i < 23; i++) { f.step(); core.World.processAddNpcQueue?.(); }
  assert.equal(back(), null, 'not before 24 ticks');
  for (let i = 0; i < 3 && !back(); i++) { f.step(); core.World.getAddNPCQueue?.().splice(0).forEach((n) => core.World.getNpcs().add(n)); }
  const respawned = back() ?? core.World.getAddNPCQueue?.().find((n) => n.getLocation().getX() === 2583);
  assert.ok(respawned, 'the rat is back on its spawn tile');
  if (respawned?.isRegistered?.()) core.World.getNpcs().remove(respawned);
});

test('Kojo between the cogs: the Wiki transcript\'s line for each count placed', async (t) => {
  const expected = [
    [1, ['Hello again.', 'Oh hello, are you having trouble? The cogs are in four rooms below us. Place one cog on a pole on each of the four tower levels.', "Right, gotcha. I'll do that then."]],
    [2, ["I've placed a cog!", "That's great. Come see me when you've done the other three."]],
    [3, ['Two down!', 'Two to go.']],
    [4, ['One left.']],
  ];
  for (const [stage, lines] of expected) {
    const f = fixture(t, [2569, 3248, 0]);
    quest.setStage(f.p, stage);
    const kojo = f.npc(KOJO(), [2568, 3248, 0]);
    await f.clickNpc(kojo, 1);
    assert.deepEqual(texts(await f.talk()), lines, `stage ${stage}`);
  }
});

// ----- Interruptions -----------------------------------------------------------------------------------------

test('walking off: Kojo\'s start, the black cog\'s box and the gate\'s box closed early change nothing; again works', async (t) => {
  const f = fixture(t, [2569, 3248, 0]);
  const kojo = f.npc(KOJO(), [2568, 3248, 0]);
  await f.clickNpc(kojo, 1);
  await f.talk([1], { stop: (line) => line[2] === "Well, I'll do my best." });
  f.p.getPacketSender().sendInterfaceRemoval();
  f.step(2);
  assert.equal(quest.getStage(f.p), 0, 'closed before the warning: not started (live starts on that continue)');
  await f.clickNpc(kojo, 1);
  await f.talk([1]);
  assert.equal(quest.getStage(f.p), 1, 'starts on a second talk');

  const g = fixture(t, [2613, 9640, 0]);
  started(g, 3, (1 << 4) | (1 << 1));
  g.give(I().BUCKET_OF_WATER);
  spawn(I().BLACK_COG, 2613, 9639);
  await g.take(I().BLACK_COG, 2613, 9639);
  g.step(2);
  assert.equal(g.read()?.[0], 'box');
  g.p.getPacketSender().sendInterfaceRemoval();
  g.step(2);
  assert.equal(g.amount(I().BLACK_COG), 0);
  assert.equal(g.amount(I().BUCKET_OF_WATER), 1, 'the water is kept');
  assert.ok(ground(I().BLACK_COG, 2613, 9639));
  await g.take(I().BLACK_COG, 2613, 9639);
  g.step(2);
  await g.cont();
  g.step(2);
  assert.equal(g.amount(I().BLACK_COG), 1, 'taken the second time');

  const h = fixture(t, [2580, 9656, 0]);
  started(h, 4, 1 << 5);
  await h.clickLoc(locId('ctratgatec'), 2579, 9656, 1);
  h.step(3);
  assert.equal(h.read()?.[0], 'box');
  h.p.getPacketSender().sendInterfaceRemoval();
  h.step(3);
  assert.ok(h.at()[0] >= 2579, 'not through');
  assert.ok(loc(locId('ctratgatec'), 2579, 9656));
});

/** What can happen to a player whose box is up; `left` is whether they are gone from its tile. */
const INTERRUPTIONS = [
  ['a teleport spell', (f) => core.TeleportHandler.teleport(f.p, new core.Location(3222, 3222, 0), core.TeleportType.NORMAL, false), 12],
  ['being moved across the map', (f) => f.p.moveTo(new core.Location(3222, 3222, 0)), 2],
  ['being moved one tile', (f) => f.p.moveTo(new core.Location(f.at()[0] + 1, f.at()[1], 0)), 2],
  ['death', (f) => { f.p.setHitpoints(0); f.p.appendDeath(); }, 12],
  ['logging out', (f) => { PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() }); f.p.setRegistered(false); }, 1],
  ['a teleport tablet', async (f) => {
    f.give(I().VARROCK_TELEPORT);
    await f.send({ type: 'inventory_action', widgetId: 149 << 16, slot: f.slot(I().VARROCK_TELEPORT), itemId: I().VARROCK_TELEPORT, option: 'Break' });
  }, 12],
];

/** What only shuts the box: the player is still there, and may click again. */
const step1 = (f) => f.send({ type: 'move', worldX: f.at()[0] + 1, worldY: f.at()[1], modifierFlags: 0, run: false });
const CLOSES = [
  ['a one-tile walk', step1],
  ['a walk across the room', (f) => f.send({ type: 'move', worldX: f.at()[0] + 3, worldY: f.at()[1], modifierFlags: 0, run: true })],
  ['Escape', (f) => f.send({ type: 'interface_close' })],
  ['the run orb', (f) => f.send({ type: 'varp_transmit', varpId: 173, value: f.p.isRunningReturn() ? 0 : 1 })],
  ['an emote', (f) => f.send({ type: 'widget_action', widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, slot: 2 })],
];
const sideTab = (f) => f.send({ type: 'widget_action', widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });

for (const [label, interrupt, ticks = 2] of [...INTERRUPTIONS, ...CLOSES]) {
  test(`${label} while the black cog's box is up: no cog, the water kept, the cog still on the floor`, async (t) => {
    const f = fixture(t, [2613, 9640, 0]);
    started(f, 3, (1 << 4) | (1 << 1));
    f.give(I().BUCKET_OF_WATER);
    spawn(I().BLACK_COG, 2613, 9639);
    await f.take(I().BLACK_COG, 2613, 9639);
    f.step(2);
    assert.equal(f.read()?.[0], 'box');
    await interrupt(f);
    f.step(ticks);
    await f.cont();
    f.step(2);
    assert.equal(f.read(), null, 'no box is left up');
    assert.equal(f.amount(I().BLACK_COG), 0);
    assert.equal(f.amount(I().BUCKET_OF_WATER), 1);
    assert.equal(f.p.getAttribute(BITS) & 1, 0, 'not cooled');
    assert.ok(ground(I().BLACK_COG, 2613, 9639));
  });

  for (const waiting of CLOSES.some(([name]) => name === label) ? [false] : [false, true]) test(`${label} ${waiting ? 'while the gate waits for another player\'s crossing' : 'while the gate\'s box is up'}: the gate stays shut and nobody is held`, async (t) => {
    const f = fixture(t, [2580, 9656, 0]);
    started(f, 4, 1 << 5);
    await f.clickLoc(locId('ctratgatec'), 2579, 9656, 1);
    f.step(3);
    assert.equal(f.read()?.[0], 'box');
    let other;
    if (waiting) {
      other = fixture(t, [2580, 9656, 0]);
      started(other, 4, 1 << 5);
      await other.clickLoc(locId('ctratgatec'), 2579, 9656, 1);
      other.step(3);
      await other.cont();
      other.step();
      assert.ok(loc(38848, 2579, 9656), 'the other player has it open');
      await f.cont();
      await interrupt(f);
    } else {
      await interrupt(f);
      f.step(ticks);
      await f.cont();
    }
    const left = f.at();
    let opened = 0;
    for (let i = 0; i < 8; i++) { other?.step(); f.step(); if (loc(38848, 2579, 9656)) opened++; }
    assert.ok(waiting ? opened <= 2 : opened === 0, 'not opened for a player who is gone');
    assert.ok(f.at()[0] >= 2579, `not through the gate: ${left} -> ${f.at()}`);
    assert.equal(f.read(), null);
    if (label !== 'death') assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    assert.ok(loc(locId('ctratgatec'), 2579, 9656), 'the gate is on its tile');
  });
}

for (const [label, interrupt] of [...INTERRUPTIONS, ...CLOSES, ['a side tab', sideTab]]) {
  test(`${label} as the wall or the gate swings, or on the ladder: shut again, and nobody is held`, async (t) => {
    for (const [from, id, x, y, box] of [[[2576, 9631, 0], 'secretdoor2', 2575, 9631, false], [[2579, 9656, 0], 'ctratgatec', 2579, 9656, true],
      [[2572, 9632, 0], 'ladder_from_cellar', 2572, 9631, false]]) {
      const f = fixture(t, from);
      started(f, 4, 1 << 5);
      await f.clickLoc(locId(id), x, y, 1);
      if (box) { f.step(2); assert.equal(f.read()?.[0], 'box'); await f.cont(); }
      f.step();
      await interrupt(f);
      f.step(16);
      assert.ok(loc(locId(id), x, y), `${id} is in place`);
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), false, id);
      assert.equal(f.read(), null);
    }
  });
}

test('walking off while the gate waits for another player\'s crossing: not pulled through', async (t) => {
  const a = fixture(t, [2580, 9656, 0]);
  const b = fixture(t, [2580, 9656, 0]);
  for (const f of [a, b]) {
    started(f, 4, 1 << 5);
    await f.clickLoc(locId('ctratgatec'), 2579, 9656, 1);
    f.step(3);
  }
  await a.cont();
  a.step();
  await b.cont();
  b.p.getMovementQueue().addFirstStep(new core.Location(2583, 9656, 0));
  for (let i = 0; i < 8; i++) { b.step(); a.step(); }
  assert.deepEqual(b.at(), [2583, 9656, 0]);
  assert.ok(loc(locId('ctratgatec'), 2579, 9656));
});

test('the black cog\'s box continued without the water, or with a full pack: nothing is poured, the cog stays', async (t) => {
  for (const [label, change, water] of [
    ['the bucket gone', (f) => f.p.getInventory().deleteNumber(I().BUCKET_OF_WATER, 1), 0],
    ['a full pack', (f) => f.give(I().LOBSTER, f.p.getInventory().getFreeSlots()), 1],
  ]) {
    const f = fixture(t, [2613, 9640, 0]);
    started(f, 3, (1 << 4) | (1 << 1));
    f.give(I().BUCKET_OF_WATER);
    spawn(I().BLACK_COG, 2613, 9639);
    await f.take(I().BLACK_COG, 2613, 9639);
    f.step(2);
    change(f);
    await f.cont();
    f.step(2);
    assert.equal(f.amount(I().BLACK_COG), 0, label);
    assert.equal(f.amount(I().BUCKET_OF_WATER), water, label);
    assert.equal(f.p.getAttribute(BITS) & 1, 0, label);
    assert.ok(ground(I().BLACK_COG, 2613, 9639), label);
  }
});

test('every pick-up with a full pack: the item stays, nothing is spent and no stage moves', async (t) => {
  for (const [id, x, y] of [[I().RED_COG, 2583, 9613], [I().BLUE_COG, 2574, 9633], [I().WHITE_COG, 2577, 9655],
    [I().RAT_POISON, 2564, 9662], [I().BLACK_COG, 2613, 9639]]) {
    const f = fixture(t, [x, y, 0]);
    started(f, 3, 1 << 5);
    f.give(I().BUCKET_OF_WATER);
    f.give(I().LOBSTER, f.p.getInventory().getFreeSlots());
    spawn(id, x, y);
    const from = f.tick();
    await f.take(id, x, y);
    f.step(3);
    assert.equal(f.amount(id), 0);
    assert.ok(ground(id, x, y));
    assert.equal(f.read(), null);
    assert.equal(f.amount(I().BUCKET_OF_WATER), 1);
    assert.equal(quest.getStage(f.p), 3);
    assert.equal(f.p.getAttribute(BITS), 1 << 5);
    assert.ok(f.messages(from).some((m) => /space/i.test(m)));
  }
});

test('the reward with a full pack: the coins fall under the player, once', async (t) => {
  const f = fixture(t, [2569, 3248, 0]);
  started(f, 5, 0b11110 | 1);
  f.give(I().LOBSTER, f.p.getInventory().getFreeSlots());
  const kojo = f.npc(KOJO(), [2569, 3249, 0]);
  await f.clickNpc(kojo, 1);
  await f.talk();
  assert.equal(quest.getStage(f.p), 6);
  const coins = core.World.getItems().filter((item) => item.getItem().getId() === I().COINS
    && item.getPosition().getX() === f.at()[0] && item.getPosition().getY() === f.at()[1]);
  assert.deepEqual(coins.map((item) => item.getItem().getAmount()), [500]);
  for (const item of coins) core.ItemOnGroundManager.deregister(item);
});

/** Kojo's three talks that change something, stopped at the line whose continue does it. */
const KOJO_TALKS = [
  ['the start', 0, [1], "Well, I'll do my best.", () => {}, (f) => quest.getStage(f.p) === 1 && f.varp(VARP_COGQUEST) === 1],
  ['the finish', 5, [], 'The townsfolk', () => {}, (f) => quest.getStage(f.p) === 6 && f.amount(I().COINS) === 500],
  ['the watch', 6, [], 'You can have this one!', (f) => { f.give(I().CHART); f.give(I().SEXTANT); }, (f) => f.amount(I().WATCH) === 1],
];
const toLastLine = async (t, [, stage, choices, last, setup], from = [2569, 3248, 0]) => {
  const f = fixture(t, from);
  if (stage) started(f, stage, 0b11110 | 1);
  setup(f);
  const kojo = f.npc(KOJO(), [2568, 3248, 0]);
  await f.clickNpc(kojo, 1);
  await f.talk([...choices], { stop: (line) => String(line[2]).startsWith(last) });
  assert.ok(String(f.read()?.[2]).startsWith(last));
  return { f, kojo };
};
const nothingHappened = (f, stage) => {
  assert.equal(quest.getStage(f.p), stage);
  assert.equal(f.amount(I().COINS), 0);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.FIREMAKING), 0);
  assert.equal(f.amount(I().WATCH), 0);
  assert.equal(f.read(), null, 'no line is left up');
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), -1, 'nor its chatbox');
  assert.equal(f.p.getInterfaceId() > 0, false, 'no scroll');
};
for (const talk of KOJO_TALKS) {
  const [name, stage, choices, , , done] = talk;
  for (const [label, interrupt, ticks = 2] of [...INTERRUPTIONS, ...CLOSES]) {
    test(`Kojo, ${name}: ${label} before the last continue, and nothing happens`, async (t) => {
      const { f, kojo } = await toLastLine(t, talk);
      await interrupt(f);
      f.step(ticks);
      await f.cont();
      await f.cont();
      f.step(2);
      nothingHappened(f, stage);
      if (!CLOSES.some(([other]) => other === label)) return;
      await f.clickNpc(kojo, 1);
      await f.talk([...choices]);
      assert.ok(done(f), 'and the talk can be had again');
    });
  }
  test(`Kojo, ${name}: from any side or from his own tile, after a run-up, and with a side tab clicked, it goes through once`, async (t) => {
    for (const from of [[2569, 3248, 0], [2568, 3248, 0], [2568, 3247, 0], [2571, 3250, 0], [2573, 3250, 0]]) {
      const { f } = await toLastLine(t, talk, from);
      await sideTab(f);
      f.step();
      const packet = { type: 'dialogue_continue', widgetId: f.p.getPacketSender().getChatboxGroupId() << 16, childIndex: -1 };
      await f.send(packet);
      await f.send(packet);
      f.step(2);
      assert.ok(done(f), `from ${from}`);
      if (stage === 5) assert.equal(f.p.getSkillManager().getExperience(core.Skill.FIREMAKING), 1000, 'paid once');
    }
  });
}

/** Every talk of Kojo's: the stage, the options picked, what is carried. */
const STALE_TALKS = [
  ['the start, answered "Yes."', 0, [1]], ['the start, answered "No."', 0, [2]],
  ['before any cog is placed', 1, []], ['after the first cog', 2, []], ['after the second cog', 3, []], ['after the third cog', 4, []],
  ['the finish', 5, []], ['after the quest', 6, []], ['the watch', 6, [], ['CHART', 'SEXTANT']],
];
/** Steps until a line or a menu is up: ['menu'], the line, or null when the talk is over. */
const onScreen = (f) => {
  for (let i = 0; i < 8; i++) {
    if (core.MultiChatboxPrompt.getPending(f.p)) return ['menu'];
    if (f.read()) return f.read();
    f.step();
  }
  return null;
};
for (const [name, stage, choices, items = []] of STALE_TALKS) for (const [label, interrupt, ticks = 2] of [...INTERRUPTIONS, ...CLOSES]) {
  test(`Kojo, ${name}: ${label} at any line or menu, and nothing follows its continue`, async (t) => {
    const hooks = [];
    watchHook = (event) => { if (event.hook === 'quest:clock-tower:start') hooks.push(event.end === true); };
    t.after(() => { watchHook = null; });
    let depth = 0;
    for (; ; depth++) {
      const f = fixture(t, [2569, 3248, 0]);
      if (stage) started(f, stage, 0b11110 | 1);
      for (const item of items) f.give(I()[item]);
      await f.clickNpc(f.npc(KOJO(), [2568, 3248, 0]), 1);
      const picks = [...choices];
      const answer = (line, group = f.p.getPacketSender().getChatboxGroupId()) => f.send(line[0] === 'menu'
        ? { type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: picks.shift() }
        : { type: 'dialogue_continue', widgetId: group << 16, childIndex: -1 });
      let line = onScreen(f);
      for (let i = 0; i < depth && line; i++) { await answer(line); line = onScreen(f); }
      if (!line || line[0] === 'item' || quest.getStage(f.p) !== stage) break; // over, or its effect is already had
      hooks.length = 0;
      const what = `${label} at ${line[2] ?? 'the menu'}`;
      const group = f.p.getPacketSender().getChatboxGroupId();
      await interrupt(f);
      f.step(ticks);
      const opened = [];
      const sender = f.p.getPacketSender();
      for (const send of ['sendChatboxInterface', 'sendInterface']) {
        const original = sender[send].bind(sender);
        t.mock.method(sender, send, (id, ...rest) => { opened.push(id); return original(id, ...rest); });
      }
      await answer(line, group);
      f.step(3);
      assert.deepEqual(opened, [], `${what}: nothing opens`);
      assert.equal(core.MultiChatboxPrompt.getPending(f.p) ?? null, null, `${what}: no menu`);
      assert.ok(hooks.every((ended) => ended), `${what}: "Yes." starts nothing`);
      nothingHappened(f, stage);
    }
    assert.ok(depth >= (stage === 4 ? 1 : 2), `${depth} lines`);
  });
}

test('Kojo\'s watch with the chart or the sextant gone in mid-talk, taken away or dropped: no box and no watch', async (t) => {
  const talk = KOJO_TALKS[2];
  for (const name of ['CHART', 'SEXTANT']) {
    const { f } = await toLastLine(t, talk);
    f.p.getInventory().deleteNumber(I()[name], 1);
    await f.cont();
    f.step(2);
    nothingHappened(f, 6);
    const { f: g } = await toLastLine(t, talk);
    await g.send({ type: 'inventory_action', widgetId: 149 << 16, itemId: I()[name], slot: g.slot(I()[name]), option: 'Drop', optionIndex: 5 });
    g.step(2);
    await g.cont();
    g.step(2);
    assert.equal(g.amount(I()[name]), 0, `${name} dropped`);
    nothingHappened(g, 6);
  }
});

test('the trough again after the poison, and before the quest, does nothing', async (t) => {
  const f = fixture(t, [2587, 9655, 0]);
  started(f, 4, 1 << 5);
  f.give(I().RAT_POISON);
  await f.useOnLoc(I().RAT_POISON, locId('ctfoodtrough'), 2586, 9654);
  f.step(2);
  assert.equal(f.amount(I().RAT_POISON), 1);
  const g = fixture(t, [2587, 9655, 0]);
  g.give(I().RAT_POISON);
  await g.useOnLoc(I().RAT_POISON, locId('ctfoodtrough'), 2586, 9654);
  g.step(2);
  assert.equal(g.amount(I().RAT_POISON), 1);
  assert.equal(g.p.getAttribute(BITS) ?? 0, 0);
});

test('the cage gate is the lever\'s: Open from outside stays shut, from inside it opens with the lever (playthrough finding)', async (t) => {
  const f = fixture(t, [2596, 9657, 0]);
  const from = f.tick();
  await f.clickLoc(locId('ctratgatea'), 2595, 9657, 1);
  f.step(3);
  assert.ok(f.messages(from).includes("The door doesn't seem to open from here..."));
  assert.ok(loc(locId('ctratgatea'), 2595, 9657), 'still shut');
  const g = fixture(t, [2594, 9657, 0]);
  await g.clickLoc(locId('ctratgatea'), 2595, 9657, 1);
  g.step(3);
  assert.equal(loc(locId('ctratgatea'), 2595, 9657), null);
  assert.ok(loc(locId('inactiveprisondoor'), 2596, 9657));
  assert.ok(loc(locId('ctlevera2'), 2591, 9661), 'lever A up with it');
  // The lever shuts it again, in step.
  g.place(2589, 9661, 0);
  await g.clickLoc(locId('ctlevera2'), 2591, 9661, 1);
  g.step(4);
  assert.ok(loc(locId('ctratgatea'), 2595, 9657));
  assert.ok(loc(locId('ctlevera'), 2591, 9661));
});

test('a bucket of water used on the black cog takes the cog its player sees, not another player\'s left on the same tile', async (t) => {
  const manager = core.ItemOnGroundManager;
  const onTile = () => core.World.getItems().filter((item) => item.getItem().getId() === I().BLACK_COG && !item.isPendingRemoval()
    && item.getPosition().equals(new core.Location(2613, 9639, 0)));
  for (const mode of [null, 'ironman']) {
    for (const item of onTile()) manager.deregister(item);
    const other = fixture(t, [2614, 9640, 0]);
    const theirs = manager.registerLocation(other.p, new core.Item(I().BLACK_COG, 1), new core.Location(2613, 9639, 0), null, { public: true });
    t.after(() => { if (onTile().includes(theirs)) manager.deregister(theirs); });
    const f = fixture(t, [2613, 9640, 0]);
    if (mode) PM.emitCustomEvent('ironman:set-mode', { player: f.p, mode });
    started(f, 3, (1 << 4) | (1 << 1));
    f.give(I().BUCKET_OF_WATER);
    await pour(f);
    f.step(2);
    assert.deepEqual([f.read(), onTile()], [null, [theirs]], 'a cog the player can\'t see gets no box');

    const free = spawnOver(theirs);
    await pour(f);
    f.step(2);
    assert.deepEqual(f.read(), ['box', null, 'You pour water over the cog. It quickly cools down enough to take.']);
    await f.cont();
    f.step(2);
    assert.deepEqual([f.amount(I().BLACK_COG), f.amount(I().BUCKET)], [1, 1]);
    assert.deepEqual([onTile().includes(free), onTile().includes(theirs)], [false, true]);
  }
});
/** The bucket of water used on the black cog on the floor. */
const pour = (f) => f.send({ type: 'item_on_ground', itemId: I().BUCKET_OF_WATER, slot: f.slot(I().BUCKET_OF_WATER), widgetId: 149 << 16,
  groundItemId: I().BLACK_COG, x: 2613, y: 9639 });
/** The quest's own black cog, lying on the tile after `other`. */
function spawnOver(other) {
  const { ItemOnGround, State } = require('../dist/game/entity/impl/grounditem/ItemOnGround');
  return core.ItemOnGroundManager.register(new ItemOnGround(State.SEEN_BY_EVERYONE, null, other.getPosition().clone(), new core.Item(I().BLACK_COG, 1), false, -1, null));
}

test('water used on the black cog from afar: walked to first, and answered as Take is', async (t) => {
  const beyondWalls = [2583, 9614, 0], west = [2604, 9639, 0];
  for (const [label, from, prepare, text] of [
    ['no way to it', beyondWalls, (f) => started(f, 3, (1 << 4) | (1 << 1)), 'I can\'t reach that!'],
    ['the quest not begun', west, () => {}, 'You must speak to Brother Kojo to begin this quest.'],
    ['the quest finished', west, (f) => started(f, 6), 'You have already completed this quest.'],
    ['another cog carried', west, (f) => { started(f, 3); f.give(I().RED_COG); }, 'The cogs are too heavy to carry more than one at a time.'],
  ]) {
    spawn(I().BLACK_COG, 2613, 9639);
    const f = fixture(t, from);
    prepare(f);
    f.give(I().BUCKET_OF_WATER);
    await pour(f);
    f.step(15);
    assert.deepEqual([f.read(), f.messages().at(-1), f.amount(I().BUCKET_OF_WATER)], [null, text, 1], label);
  }
  const f = fixture(t, west);
  started(f, 3, (1 << 4) | (1 << 1));
  f.give(I().BUCKET_OF_WATER);
  await pour(f);
  assert.deepEqual([f.read(), f.at()], [null, west], 'nothing yet where the click was made');
  f.step(15);
  assert.deepEqual([f.read()?.[2], f.at()], ['You pour water over the cog. It quickly cools down enough to take.', [2613, 9639, 0]]);
});

test('the clicked cog gone on the way to it: neither water nor Take turns to another on the tile', async (t) => {
  const manager = core.ItemOnGroundManager;
  for (const [label, use] of [['water', pour], ['Take', (f) => f.take(I().BLACK_COG, 2613, 9639)]]) {
    const free = spawn(I().BLACK_COG, 2613, 9639);
    const f = fixture(t, [2604, 9639, 0]);
    started(f, 3, (1 << 4) | (1 << 1));
    f.give(I().BUCKET_OF_WATER);
    const own = manager.registerLocation(f.p, new core.Item(I().BLACK_COG, 1), new core.Location(2613, 9639, 0));
    await use(f);
    f.step(2);
    assert.notDeepEqual(f.at(), [2613, 9639, 0], 'still on the way');
    manager.deregister(own);
    f.step(15);
    assert.deepEqual([f.read(), f.amount(I().BUCKET_OF_WATER), f.amount(I().BLACK_COG)], [null, 1, 0], label);
    assert.ok(core.World.getItems().includes(free), 'the spawn stays');
  }
});

test('the black cog: smiths gloves (i) and a jug of water take the water branch (Black cog, Wiki); a cog another player took first is not handed out twice', async (t) => {
  for (const [label, setup, emptied] of [
    ['smiths gloves (i)', (f) => f.p.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(I().SMITHS_GLOVES_I_, 1)), null],
    ['jug of water', (f) => f.give(I().JUG_OF_WATER), I().JUG],
  ]) {
    const f = fixture(t, [2613, 9640, 0]);
    started(f, 3, (1 << 4) | (1 << 1));
    setup(f);
    spawn(I().BLACK_COG, 2613, 9639);
    await f.take(I().BLACK_COG, 2613, 9639);
    f.step(2);
    assert.deepEqual(f.read(), ['box', null, 'You pour water over the cog. It quickly cools down enough to take.'], label);
    await f.cont();
    f.step(2);
    assert.equal(f.amount(I().BLACK_COG), 1, label);
    if (emptied) assert.equal(f.amount(emptied), 1, `${label}: emptied`);
  }

  const a = fixture(t, [2613, 9640, 0]);
  const b = fixture(t, [2614, 9640, 0]);
  for (const f of [a, b]) { started(f, 3, (1 << 4) | (1 << 1)); f.give(I().BUCKET_OF_WATER); }
  spawn(I().BLACK_COG, 2613, 9639);
  await a.take(I().BLACK_COG, 2613, 9639);
  await b.take(I().BLACK_COG, 2613, 9639);
  a.step(2); b.step(2);
  await a.cont(); a.step(2);
  await b.cont(); b.step(2);
  assert.equal(a.amount(I().BLACK_COG), 1);
  assert.equal(b.amount(I().BLACK_COG), 0, 'the second box finds the floor empty');
  assert.equal(b.amount(I().BUCKET_OF_WATER), 1, 'and keeps the water');
});

test('Kojo\'s watch with a chart and a sextant: the recorded lines, then an item box showing the watch, which is in the pack as it opens (capture 2597, ticks 2736-2744)', async (t) => {
  const f = fixture(t, [2569, 3248, 0]);
  started(f, 6, 0b11111);
  f.give(I().CHART); f.give(I().SEXTANT);
  const kojo = f.npc(KOJO(), [2569, 3249, 0]);
  const heads = trackHeads(t, f);
  await f.clickNpc(kojo, 1);
  let heldWhenShown = null;
  const lines = await f.talk([], { onLine: (line) => { if (line[0] === 'item') heldWhenShown = f.amount(I().WATCH); } });
  assert.deepEqual(lines, [
    ['player', 'player', 'Hello.'],
    ['npc', KOJO(), 'Hello, traveller, how can I help?'],
    ['player', 'player', "I'm trying to learn how to be a navigator."],
    ['npc', KOJO(), "I don't know if I can help you there."],
    ['player', 'player', 'The professor from the Observatory says that I need a watch.'],
    ['npc', KOJO(), "Ah, that I can help you with. I've been tinkering with this new idea of a watch and made a few. The problem is the villagers don't see the point as they have the Clock Tower!"],
    ['player', 'player', 'Can I have one?'],
    ['npc', KOJO(), "You can have this one! It's the display model."],
    ['item', I().WATCH, 'Brother Kojo has given you a watch.'],
  ]);
  assert.deepEqual(heads, [567, 567, 588, 610, 589, 591, 588, 567], 'the heads, line by line, of rsprox.net 2597 (revision 229.1, ticks 2736-2743)');
  assert.equal(heldWhenShown, 1, 'the watch is in the pack as the box opens');
  assert.equal(f.amount(I().WATCH), 1, 'one watch');

  // With the watch held Kojo is back to his after-quest lines.
  await f.clickNpc(kojo, 1);
  assert.deepEqual(texts(await f.talk()), ['Hello again Brother Kojo.', "Oh hello there traveller. You've done a grand job with the clock. It's just like new."]);
  assert.equal(f.amount(I().WATCH), 1);
});

/** Where a first watch can be, other than the pack: how it gets there. */
const OWNED_WATCHES = {
  'in the bank': (f) => f.p.getBank(0).setItem(0, new core.Item(I().WATCH, 1)),
  'dropped on the ground': async (f) => {
    f.give(I().WATCH);
    await f.send({ type: 'inventory_action', widgetId: 149 << 16, itemId: I().WATCH, slot: f.slot(I().WATCH), option: 'Drop', optionIndex: 5 });
    f.step(2);
    assert.equal(core.ItemOnGroundManager.ownedBy(f.p.getUsername()).filter((item) => item.getItem().getId() === I().WATCH).length, 1);
  },
};
for (const [where, put] of Object.entries(OWNED_WATCHES)) {
  test(`Kojo gives no second watch with the first ${where}: his line from after the quest (Wiki: only if unowned)`, async (t) => {
    const f = fixture(t, [2569, 3248, 0]);
    started(f, 6, 0b11111);
    f.give(I().CHART); f.give(I().SEXTANT);
    await put(f);
    await f.clickNpc(f.npc(KOJO(), [2569, 3249, 0]), 1);
    assert.deepEqual(texts(await f.talk()), ['Hello again Brother Kojo.', "Oh hello there traveller. You've done a grand job with the clock. It's just like new."]);
    assert.equal(f.amount(I().WATCH), 0);
  });
}

test('Kojo gives no watch when one is banked or left on the ground in mid-talk', async (t) => {
  for (const put of [OWNED_WATCHES['in the bank'], (f) => core.ItemOnGroundManager.registerLocation(f.p, new core.Item(I().WATCH, 1), f.p.getLocation().clone())]) {
    const { f } = await toLastLine(t, KOJO_TALKS[2]);
    put(f);
    await f.cont();
    f.step(2);
    nothingHappened(f, 6);
  }
});

test('Kojo\'s watch with a full pack: no box and no watch (ours, unrecorded)', async (t) => {
  const f = fixture(t, [2569, 3248, 0]);
  started(f, 6, 0b11111);
  f.give(I().CHART); f.give(I().SEXTANT);
  f.give(I().LOBSTER, f.p.getInventory().getFreeSlots());
  const kojo = f.npc(KOJO(), [2569, 3249, 0]);
  const from = f.tick();
  await f.clickNpc(kojo, 1);
  const lines = await f.talk();
  assert.ok(!lines.some((line) => line[0] === 'item'), 'no watch box');
  assert.equal(f.amount(I().WATCH), 0);
  assert.ok(f.messages(from).some((m) => /enough (inventory )?space/i.test(String(m))), 'the full-pack message');
});

test('the trough consumes the selected rat poison after walking to it (11414-11424)', async (t) => {
  const f = fixture(t, [2587, 9655, 0]);
  started(f, 4);
  const inv = f.p.getInventory();
  for (const slot of [0, 4]) inv.setItem(slot, new core.Item(I().RAT_POISON, 1));
  await f.send({ type: 'item_on_object', itemId: I().RAT_POISON, slot: 4, widgetId: 149 << 16,
    objectId: locId('ctfoodtrough'), x: 2586, y: 9654 });
  f.step(3);
  assert.deepEqual([inv.get(0).getId(), inv.get(4).getId()], [I().RAT_POISON, -1]);
});

for (const choice of ['bucket', 'jug', 'removed jug', 'replaced jug']) {
  test(`black cog: water from the chosen container only (${choice})`, async (t) => {
    spawn(I().BLACK_COG, 2613, 9639);
    const f = fixture(t, [2613, 9640, 0]);
    started(f, 3, (1 << 4) | (1 << 1));
    const inv = f.p.getInventory();
    const itemId = choice === 'bucket' ? I().BUCKET_OF_WATER : I().JUG_OF_WATER;
    inv.setItem(0, new core.Item(I().BUCKET_OF_WATER, 1));
    inv.setItem(5, new core.Item(itemId, 1));
    await f.send({ type: 'item_on_ground', itemId, slot: 5, widgetId: 149 << 16,
      groundItemId: I().BLACK_COG, x: 2613, y: 9639 });
    f.step(2);
    assert.match(f.read()?.[2] ?? '', /pour water/);
    assert.equal(inv.get(5).getId(), itemId);
    if (choice === 'removed jug') inv.deleteAtSlot(5, 1);
    if (choice === 'replaced jug') inv.setItem(5, new core.Item(itemId, 1));
    await f.cont();
    f.step(2);
    assert.equal(inv.get(0).getId(), I().BUCKET_OF_WATER);
    const expected = { bucket: I().BUCKET, jug: I().JUG, 'removed jug': -1, 'replaced jug': I().JUG_OF_WATER };
    assert.equal(inv.get(5).getId(), expected[choice]);
    assert.equal(f.amount(I().BLACK_COG), choice === 'bucket' || choice === 'jug' ? 1 : 0);
  });
}
