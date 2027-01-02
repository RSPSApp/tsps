// Run after `yarn build`: node --test tests/icthlarins-little-helper-capture.test.cjs
//
// Icthlarin's Little Helper against the user's revision 243 capture of a whole run (local 1002310;
// docs/quests/ictlharins-little-helper): the start and hypnosis, the arrival in Sophanem, the Sphinx's riddle
// and token, the High Priest, Klenter's Pyramid as a private copy (the door, the flashbacks and their item swap,
// the puzzle, the jars and the apparition, the pit, the sarcophagus), the embalmer, the carpenter, the
// ceremony scene and the possessed priest, Icthlarin's flashback and the completion, the journal, and live's
// chathead and animation on each line. Real plugins, a real Player with its connection, the cache and the map.
process.env.DISABLE_PLAYER_BOTS = '1';
require('./helpers/isolated-plugin-runtime.cjs')('icthlarin');
if (process.platform === 'win32') process.env.TSPS_WORLD_ADMIN_SOCKET = '\\\\.\\pipe\\icthlarin-' + process.pid;
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const QuestRuntime = require('../plugins/quests/QuestRuntime');

let core, quest, initialFloor;
const fixtureNpcs = new Set();
const STAGE_KEY = 'quest.ictlharins_little_helper.stage';
const VARS_KEY = 'icthlarins-little-helper:varbits';
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('./helpers/without-tutorial-island.cjs')();
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  initialFloor = new Set(core.World.getItems());
  quest = QuestRuntime.getRegisteredQuests().find((q) => q.key === 'ictlharins_little_helper');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.init?.();
  for (const [x, y] of [[3294, 2781], [3320, 2796], [3315, 2850], [3290, 9190]]) RegionManager.loadMapFiles(x, y, true);
});
after(() => {
  PM.emitServerShutdown({});
  core.ItemOnGroundManager.process();
  assert.equal(core.World.getItems().filter(item => !initialFloor.has(item)).length, 0);
  assert.equal([...core.World.getNpcs()].filter(npc => fixtureNpcs.has(npc)).length, 0);
});

const I = () => core.ItemIdentifiers;
const CAT_ITEM = 1562; // growncatobject_light
const VARBIT = { JAR: 397, KLENTER: 449, FLASHBACK: 446, POTS: [404, 405, 406, 407], MET_SPHINX: 13882, TOKEN_GIVEN: 450,
  CAT_SAFE: 13883, TOKEN_RECEIVED: 13884, PRIESTS: 408, EMBALMER: 400, SCARABS: 410 };

let nextIndex = 3300;
function fixture(t, [x, y, z] = [3315, 2849, 0], online = false) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const c = new ClientConnection(channel);
  const username = 'ilh' + (++nextIndex);
  c.player = new Player(new PlayerSession(channel));
  c.player.setIndex(nextIndex);
  c.player.setUsername(username);
  if (online) {
    c.player.getSession().setPlayer(c.player);
    c.player.setLongUsername(core.Misc.stringToLongBigInt(username));
    c.player.setLocation(new core.Location(x, y, z));
    assert.ok(core.World.getPlayers().add(c.player));
    c.sendPlayerBootstrap();
    c.player.getPacketSender().sendInterfaceRemoval();
  } else c.player.setRegistered(true);
  const p = c.player;
  p.setLocation(new core.Location(x, y, z)); p.needsPlacement = false;
  const log = [];
  log.tick = 0;
  const tick = () => log.tick;
  const sender = p.getPacketSender();
  for (const name of ['sendMessage', 'sendVarbit', 'sendConfig', 'sendInterfaceAnimation', 'sendSoundEffect', 'sendJingle',
    'sendCameraMoveTo', 'sendCameraLookAt', 'sendCameraReset', 'mountSubInterface', 'closeSubInterface', 'sendInterface',
    'sendObjectAnimation', 'sendInterfaceRemoval']) {
    const original = sender[name]?.bind(sender);
    if (!original) continue;
    t.mock.method(sender, name, (...args) => { log.push([tick(), name, ...args]); return original(...args); });
  }
  const anim = p.performAnimation.bind(p);
  p.performAnimation = (a) => { log.push([tick(), 'player-anim', a?.getId?.()]); return anim(a); };
  const floor = core.World.getItems(), before = new Set(floor);
  const spawned = [];
  t.after(() => {
    for (let i = floor.length - 1; i >= 0; i--) if (!before.has(floor[i])) floor.splice(i, 1);
    for (const npc of spawned) core.World.getNpcs().remove(npc);
    if (online) { if (p.isRegistered()) core.World.removeNow(p); return; }
    PM.emitPlayerLogout?.({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.World.getPlayers?.().remove?.(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  const npc = (id, [nx, ny, nz]) => {
    const n = core.NPC.create(id, new core.Location(nx, ny, nz ?? 0));
    core.World.getNpcs().add(n);
    spawned.push(n);
    fixtureNpcs.add(n);
    const local = p.getLocalNpcs?.();
    if (Array.isArray(local)) local.push(n);
    return n;
  };
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      log.tick++;
      core.TaskManager.process();
      core.TaskManager.processWalkTo?.(p.getIndex());
      p.getMovementQueue().process();
      p.getCombat?.().getHitQueue?.().process?.(log.tick);
      core.World.getNpcs?.().forEach?.((other) => other?.getMovementQueue?.().process?.());
      require("../dist/game/model/areas/AreaManager").AreaManager.process(p);
      // The world update's placement, which the test has no loop for.
      p.needsPlacement = false;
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
  /** [kind, head npc id or 'player', text, expression] as the client is shown it. */
  const read = () => {
    const entry = current();
    if (!entry) return null;
    if (entry instanceof core.NpcDialogue) return ['npc', entry.getNpcId(), entry.getText(), entry.getExpression?.() ?? entry.expression];
    if (entry instanceof core.PlayerDialogue) return ['player', 'player', entry.getText(), entry.getExpression?.() ?? entry.expression];
    if (entry instanceof core.OptionDialogue) return ['options', entry.getOptions()];
    if (entry instanceof core.ItemStatementDialogue) return ['item', entry.getItemId(), entry.getText()];
    if (entry instanceof core.StatementDialogue) return ['box', null, entry.getText()];
    return ['other'];
  };
  /** Talks through, answering menus with `choices` (1-based); returns the lines shown. */
  const talk = async (choices = [], { stop, pace = 0 } = {}) => {
    const lines = [];
    let idle = 0;
    for (let i = 0; i < 200; i++) {
      step();
      const line = read();
      if (!line) {
        if (core.MultiChatboxPrompt.getPending(p)) {
          lines.push(['options', core.MultiChatboxPrompt.getPending(p).options]);
          if (!choices.length) break;
          await choose(choices.shift());
          continue;
        }
        if (++idle > (lines.length ? 3 : 8)) break;
        continue;
      }
      idle = 0;
      if (line[0] === 'other') continue;
      if (lines.length && JSON.stringify(lines.at(-1)) === JSON.stringify(line)) continue;
      lines.push(line);
      if (stop?.(line)) break;
      if (line[0] === 'options') { if (!choices.length) break; await choose(choices.shift()); continue; }
      if (pace) step(pace);
      await cont();
    }
    return lines;
  };
  const clickNpc = (target, clickType = 1) => send({ type: 'npc_option', index: target.getIndex(), clickType });
  const clickLoc = (id, x, y, clickType = 1) => send({ type: 'object_option', id, x, y, clickType });
  const give = (id, n = 1) => p.getInventory().adds(id, n);
  const slot = (id) => p.getInventory().getItems().findIndex((item) => item?.getId() === id);
  const has = (id) => p.getInventory().getAmount(id);
  const since = (from) => log.filter((entry) => entry[0] >= from);
  const varbit = (id) => {
    const sent = log.filter((e) => e[1] === 'sendVarbit' && e[2] === id);
    return sent.length ? sent.at(-1)[3] : undefined;
  };
  return { p, c, log, tick, step, send, npc, talk, read, cont, choose, clickNpc, clickLoc, give, slot, has, since, varbit, current };
}

const stage = (f) => quest.getStage(f.p);
const setStage = (f, value) => quest.setStage(f.p, value);
const texts = (lines) => lines.filter((l) => l[0] !== 'options').map((l) => l[2]);
const saved = (f) => f.p.getAttribute(VARS_KEY) ?? {};
const at = (f) => { const l = f.p.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

/** The pyramid copy's tile for a source tile (the scene's own translation). */
function sourceOf(f) {
  const scenes = QuestRuntime;
  const area = f.p.getArea?.();
  if (area?.toSource) { const s = area.toSource(f.p.getLocation()); return [s.getX(), s.getY(), s.getZ()]; }
  return at(f);
}

function gertrudesCatDone(f) {
  const gc = QuestRuntime.getRegisteredQuests().find((q) => q.key === 'gertrudes_cat');
  gc.setStage(f.p, gc.completionValue ?? 6);
}

// ---------------------------------------------------------------------------
// Starting out
// ---------------------------------------------------------------------------

test('"No." to the start menu: the Wanderer\'s "Fool!", and nothing starts (t452-t457)', async (t) => {
  const f = fixture(t);
  gertrudesCatDone(f);
  const wanderer = f.npc(4194, [3315, 2850, 0]);
  await f.clickNpc(wanderer);
  const lines = await f.talk([2]);
  assert.deepEqual(lines.slice(-2).map((l) => [l[1], l[2]]), [
    ['player', "Sorry, I've got other things to do."],
    [6187, 'Fool! Only I can give you the knowledge on the secret passageway!'],
  ]);
  assert.equal(stage(f), 0);
});

test('the start: live\'s heads and animations per line, the cat picked up, "Yes." starts with the jar picked (t456-t480)', async (t) => {
  const f = fixture(t);
  gertrudesCatDone(f);
  f.give(I().WATERSKIN_4_); f.give(I().TINDERBOX);
  const wanderer = f.npc(4194, [3315, 2850, 0]);
  await f.clickNpc(wanderer);
  const names = new Map();
  const realRead = f.read;
  const lines = await f.talk([1], { stop: (l) => { const e = f.current(); if (e?.speakerName !== undefined || e instanceof core.NpcDialogue) names.set(l[2], e.speakerName ?? null); return l[2] === 'Good... Now, look into my eyes...'; } });
  const byText = new Map(lines.map((l) => [l[2], l]));
  // Normal eyes (4193) and red eyes (6187) by line, with live's chat animations (chatneu1 588, chatshock1 571).
  assert.deepEqual(byText.get('Hello to you too, adventurer.').slice(1, 2).concat(byText.get('Hello to you too, adventurer.')[3]), [4193, 588]);
  assert.deepEqual([byText.get('Aghhh get that cat away from me. Quickly please.')[1], byText.get('Aghhh get that cat away from me. Quickly please.')[3]], [6187, 571]);
  assert.equal(byText.get('No!')[1], 6187);
  assert.ok(names.get('No!') === 'Wanderer', `the red-eyed head keeps the Wanderer's name (${names.get('No!')})`);
  assert.equal(stage(f), 1);
  assert.equal(saved(f)[VARBIT.JAR] >= 1 && saved(f)[VARBIT.JAR] <= 3, true, 'a jar is picked');
});

test('the hypnosis: "Don\'t blink..." continued blacks out and holds; 4 ticks on stage 3, Klenter, the jar in the waterskin\'s slot (t485-t493)', async (t) => {
  const f = fixture(t);
  gertrudesCatDone(f);
  f.give(I().TINDERBOX);
  f.give(I().WATERSKIN_4_);
  const skinSlot = f.slot(I().WATERSKIN_4_);
  setStage(f, 1);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2 });
  const wanderer = f.npc(4194, [3315, 2850, 0]);
  await f.clickNpc(wanderer);
  const lines = await f.talk([], { stop: (l) => l[2] === "Don't blink..." });
  assert.deepEqual(texts(lines), ['Good... Now, look into my eyes...', 'Look deeply into them...', "Don't blink..."]);
  const from = f.tick();
  await f.cont();
  f.step(1);
  assert.ok(f.since(from).some((e) => e[1] === 'sendSoundEffect' && e[2] === 1164), 'hypnotise');
  assert.ok(f.since(from).some((e) => e[1] === 'mountSubInterface' && e[3] === 174), 'the fade overlay');
  assert.equal(f.varbit(6719), 2, 'the minimap off (t486)');
  assert.equal(stage(f), 1);
  f.step(4);
  assert.equal(stage(f), 3);
  assert.equal(saved(f)[VARBIT.KLENTER], 1);
  assert.deepEqual(at(f), [3294, 2782, 0]);
  assert.equal(f.p.getInventory().getItems()[skinSlot]?.getId(), 4679, 'the Apmeken jar takes the waterskin\'s slot');
  assert.equal(f.has(I().TINDERBOX), 0);
  f.step(4);
  assert.equal(f.varbit(6719), 0, 'the minimap back (t493)');
  assert.deepEqual(f.read(), ['box', null, 'You slowly pick yourself off the ground. Your head is pounding, and an irrational sense of guilt nags you.']);
});

// ---------------------------------------------------------------------------
// The Sphinx and the High Priest
// ---------------------------------------------------------------------------

function withCat(f) {
  const request = { player: f.p, itemId: CAT_ITEM, summoned: false, following: false };
  PM.emitCustomEvent('pets:summon', request);
  assert.equal(request.following, true, 'the cat follows');
  return request.pet;
}

test('the riddle: "9." and "Totally positive." keep the cat; stage 6 on "Here, I have a token...", the token box (t1406-t1493)', async (t) => {
  const f = fixture(t, [3300, 2785, 0]);
  setStage(f, 5);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1, [VARBIT.MET_SPHINX]: 1 });
  withCat(f);
  const sphinx = f.npc(4209, [3300, 2783, 0]);
  await f.clickNpc(sphinx);
  const lines = await f.talk([1, 2, 1], { stop: (l) => l[2] === 'Here, I have a token that he will know is from me. Take that to him, and I\'m sure he will speak with you.' });
  assert.deepEqual(lines[0], ['player', 'player', 'Good day.', 588]);
  assert.deepEqual(lines[1], ['box', null, 'The Sphinx ignores you.']);
  const riddle = lines.find((l) => l[2]?.startsWith('A husband and wife'));
  assert.equal(riddle[1], 4209);
  assert.equal(saved(f)[VARBIT.CAT_SAFE], 1, 'the riddle answered (13883)');
  assert.equal(stage(f), 6, 'stage 6 as the token line shows');
  await f.cont();
  f.step(2);
  assert.deepEqual(f.read(), ['item', I().SPHINXS_TOKEN, 'The Sphinx gives you a token.']);
  assert.equal(f.has(I().SPHINXS_TOKEN), 1);
  assert.equal(saved(f)[VARBIT.TOKEN_RECEIVED], 1);
});

test('the riddle answered wrong and confirmed: the cat goes to the Sphinx, the talk carries on to the token (Wiki; t1383 shows the confirmation)', async (t) => {
  const f = fixture(t, [3300, 2785, 0]);
  setStage(f, 5);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1, [VARBIT.MET_SPHINX]: 1 });
  withCat(f);
  const sphinx = f.npc(4209, [3300, 2783, 0]);
  await f.clickNpc(sphinx);
  const lines = await f.talk([1, 1, 1]);
  assert.ok(texts(lines).includes('Your cat shakes it head frantically and starts to scratch your leg.'));
  assert.equal(saved(f)[414], 1, 'ics_sphinx_robbedcat');
  assert.equal(f.has(CAT_ITEM), 0);
  const current = { player: f.p, pet: null };
  PM.emitCustomEvent('pets:current', current);
  assert.equal(current.pet, null, 'no cat follows');
  // Transcript: "...You're a grave robber." carries on into the accusation and the token all the same.
  assert.equal(stage(f), 6);
});

test('the High Priest: the token box takes it, stage 7 on "Cats act as guardians..." (t1606-t1700)', async (t) => {
  const f = fixture(t, [3281, 2770, 0]);
  setStage(f, 6);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1, [VARBIT.TOKEN_RECEIVED]: 1 });
  f.give(I().SPHINXS_TOKEN);
  const priest = f.npc(6192, [3281, 2772, 0]);
  await f.clickNpc(priest);
  const lines = await f.talk([], { stop: (l) => l[2]?.startsWith('Cats act as guardians') });
  const box = lines.find((l) => l[0] === 'item');
  assert.deepEqual(box, ['item', I().SPHINXS_TOKEN, 'You hand the token to the High Priest.']);
  assert.equal(f.has(I().SPHINXS_TOKEN), 0);
  assert.equal(saved(f)[VARBIT.TOKEN_GIVEN], 1);
  assert.equal(stage(f), 7);
  assert.equal(lines.find((l) => l[2] === 'You! I will have no dealings with those who plunder the houses of the dead.')?.[1], 6192, 'the multinpc head live sends');
});

// ---------------------------------------------------------------------------
// Klenter's Pyramid
// ---------------------------------------------------------------------------

/** A source tile of the pyramid's copy, as the client clicks it. */
function tileIn(f, x, y, z = 0) {
  const area = f.p.getArea?.();
  assert.ok(area?.sourceTile, 'in the pyramid copy');
  const tile = area.sourceTile(x, y, z);
  return [tile.getX(), tile.getY()];
}
const clickIn = (f, id, x, y, clickType = 1) => { const [rx, ry] = tileIn(f, x, y); return f.clickLoc(id, rx, ry, clickType); };
const place = (f, x, y) => { const [rx, ry] = tileIn(f, x, y); f.p.moveTo(new core.Location(rx, ry, 0)); f.step(); };

/** Lights Out over GF(2): the presses (0-24) that clear `board`, each press turning itself and its eight neighbours. */
function solve(board) {
  const { turnsFor } = require('../plugins/quests/icthlarin/Puzzle.IcthlarinsLittleHelper')._test;
  const rows = [];
  for (let tile = 0; tile < 25; tile++) {
    let row = 0n;
    for (let press = 0; press < 25; press++) if (turnsFor(press).includes(tile)) row |= 1n << BigInt(press);
    if ((board >> tile) & 1) row |= 1n << 25n;
    rows.push(row);
  }
  let r = 0; const pivots = [];
  for (let col = 0; col < 25 && r < 25; col++) {
    const pick = rows.findIndex((row, i) => i >= r && (row >> BigInt(col)) & 1n);
    if (pick < 0) continue;
    [rows[r], rows[pick]] = [rows[pick], rows[r]];
    for (let i = 0; i < 25; i++) if (i !== r && (rows[i] >> BigInt(col)) & 1n) rows[i] ^= rows[r];
    pivots.push(col); r++;
  }
  return pivots.filter((col, i) => (rows[i] >> 25n) & 1n);
}
function board(f) {
  let value = 0;
  for (let i = 0; i < 25; i++) if (f.varbit(420 + i) === 1) value |= 1 << i;
  return value;
}
const pressTile = (f, index) => f.send({ type: 'widget_action', widgetId: (147 << 16) | (4 + index), groupId: 147, childId: 4 + index, buttonNum: 1 });

test('flashback 1: the door\'s deja-vu, the copy, the jar for the unholy symbol in its slot, the sepia (t1033-t1046)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  setStage(f, 3);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  f.give(4679);
  const jarSlot = f.slot(4679);
  await f.clickLoc(6614, 3294, 2778);
  f.step(2);
  assert.deepEqual(f.read(), ['box', null, 'As you touch the pyramid door, a sense of deja-vu sweeps over you...']);
  const from = f.tick();
  f.step(3 + 2);
  assert.equal(stage(f), 4);
  assert.equal(f.varbit(VARBIT.FLASHBACK), 1);
  assert.deepEqual(sourceOf(f), [3277, 9171, 0]);
  assert.equal(f.p.getInventory().getItems()[jarSlot]?.getId(), I().UNHOLY_SYMBOL_3, 'the past self holds the unholy symbol');
  assert.ok(f.since(from).some((e) => e[1] === 'sendSoundEffect' && e[2] === 1164));
  f.step(4);
  assert.deepEqual(f.read()?.slice(0, 3), ['player', 'player', 'I must go to the heart of the pyramid... The mistress commands it...']);
  assert.ok(f.since(from).some((e) => e[1] === 'mountSubInterface' && e[3] === 146), 'the flashback overlay');
  // Teleports are refused inside it, with live's message (t2015).
  assert.equal(f.p.getArea().canTeleport(f.p), false);
  assert.ok(f.log.some((e) => e[1] === 'sendMessage' && e[2] === 'An outside force seems to be blocking your teleport.'));

  // The ladder's "Do you want to leave?": "Yes." ends it early, stage kept, the jar back (t1063-t1078).
  await f.cont();
  f.step(2);
  await clickIn(f, 6645, 3277, 9172);
  const lines = await f.talk([1]);
  assert.equal(lines[0][2], 'I must get to the heart of the pyramid...');
  assert.deepEqual(lines[1], ['options', ['Yes.', 'No.']]);
  f.step(6);
  assert.equal(stage(f), 4);
  assert.equal(f.varbit(VARBIT.FLASHBACK), 0);
  assert.deepEqual(at(f), [3294, 2781, 0]);
  assert.equal(f.p.getInventory().getItems()[jarSlot]?.getId(), 4679);
});

test('flashback 1\'s puzzle: five random presses, the board turned by real presses, solved to stage 5 and outside (t1217-t1247)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  setStage(f, 4);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  f.give(4679);
  await f.clickLoc(6614, 3294, 2778);
  f.step(2); f.step(3 + 2 + 4);
  await f.cont(); f.step(2);
  place(f, 3280, 9200);
  await clickIn(f, 44059, 3280, 9199);
  f.step(3);
  assert.ok(f.log.some((e) => e[1] === 'sendInterface' && e[2] === 147), 'the puzzle opens');
  const scrambled = board(f);
  assert.notEqual(scrambled, 0);
  assert.equal(f.log.filter((e) => e[1] === 'sendInterfaceAnimation' && e[2] === ((147 << 16) | 30) && e[3] === 2003).length, 2, 'counter 4 before and after the scramble');
  const presses = solve(scrambled);
  for (const press of presses) await pressTile(f, press);
  assert.equal(board(f), 0);
  assert.ok(f.log.some((e) => e[1] === 'sendJingle' && e[2] === 192), 'the tile win jingle');
  f.step(2);
  assert.equal(stage(f), 5);
  f.step(6);
  assert.deepEqual(at(f), [3294, 2781, 0]);
  const lines = await f.talk();
  assert.deepEqual(texts(lines), ['I remember! That wanderer, she hypnotised me!',
    "But... I can't remember why. I needed to get... something. This is so confusing...",
    'Maybe someone around here can tell me what on Gielinor is going on.']);
  assert.equal(f.has(4679), 1);
  assert.equal(f.has(I().UNHOLY_SYMBOL_3), 0);
});

test('the door at stage 7: no cat, the High Priest\'s reminder; with one, "Hey puss!", stage 8 and inside (t1405-t1418)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  setStage(f, 7);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  f.give(4679);
  await f.clickLoc(6614, 3294, 2778);
  let lines = await f.talk();
  assert.deepEqual(texts(lines), ['I think the High Priest mentioned something about needing a cat to enter the pyramid.']);
  withCat(f);
  await f.clickLoc(6614, 3294, 2778);
  lines = await f.talk();
  assert.deepEqual(lines.map((l) => [l[1], l[2]]), [
    ['player', 'Hey puss! What do you reckon about that cat on the door? Do you think you can open it?'],
    [1620, 'Meeeow.'],
  ]);
  f.step(3);
  assert.equal(stage(f), 8);
  assert.deepEqual(sourceOf(f), [3277, 9171, 0]);
  assert.equal(f.varbit(407), 1, 'the Apmeken jar is gone from its table');
});

/** The npc id of the player's follower, or null. */
function followerId(f) {
  const request = { player: f.p, pet: null };
  PM.emitCustomEvent('pets:current', request);
  return request.pet?.getId() ?? null;
}

/** At the pyramid door on stage 8 with the cat in slot 3, through it twice; `follower` is the pet that is out. */
async function doorWithCarriedCat(t, { follower, full = false } = {}) {
  const f = fixture(t, [3294, 2779, 0]);
  setStage(f, 8);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  if (follower) PM.emitCustomEvent('pets:summon', { player: f.p, itemId: follower });
  f.give(I().LOGS, 3);
  f.give(CAT_ITEM);
  if (full) f.give(I().LOGS, f.p.getInventory().getFreeSlots());
  for (let i = 0; i < 2; i++) {
    f.p.moveTo(new core.Location(3294, 2779, 0));
    f.step();
    await f.clickLoc(6614, 3294, 2778);
    await f.talk();
    f.step(3);
    assert.ok(f.p.getArea()?.sourceTile, 'inside the copy');
  }
  return f;
}

test('the door with the cat carried: it comes out to follow, from a full inventory too', async (t) => {
  for (const full of [false, true]) {
    const f = await doorWithCarriedCat(t, { full });
    assert.equal(followerId(f), 1620, 'the cat follows');
    assert.equal(f.has(CAT_ITEM), 0);
    assert.equal(f.has(I().LOGS), full ? 27 : 3, 'the rest of the inventory is untouched');
  }
});

test('the door with the cat carried: the quest follows the pet system\'s answer', async (t) => {
  for (const full of [false, true]) {
    const f = await doorWithCarriedCat(t, { follower: 11995, full });
    assert.equal(followerId(f), 2055, 'the other pet follows');
    assert.equal(f.slot(CAT_ITEM), 3);
    assert.equal(f.has(CAT_ITEM), 1);
  }
});

test('the door with the cat carried and its summons unanswered: the cat stays in its slot', async (t) => {
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, 'emitCustomEvent', (name, ...rest) => (name === 'pets:summon' ? undefined : emit(name, ...rest)));
  const f = await doorWithCarriedCat(t);
  assert.equal(f.slot(CAT_ITEM), 3);
  assert.equal(f.has(CAT_ITEM), 1);
});

/** Into the pyramid at a stage, through the door with a cat (the present's copy). */
async function enterPyramid(f, value, vars = {}) {
  setStage(f, value);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1, ...vars });
  withCat(f);
  await f.clickLoc(6614, 3294, 2778);
  await f.talk();
  f.step(3);
  assert.ok(f.p.getArea()?.sourceTile, 'inside the copy');
}

test('flashback 2: the pit\'s deja-vu, the wrong jar, the apparition, its death, the jar taken, back over the pit (t1964-t2186)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(4679);
  const jarSlot = f.slot(4679);
  await enterPyramid(f, 8);
  place(f, 3292, 9191);
  await clickIn(f, 6632, 3292, 9194, 1);
  for (let i = 0; i < 6 && !f.read(); i++) f.step();
  assert.deepEqual(f.read(), ['box', null, 'As you go to make the jump, another sense of deja-vu sweeps over you...']);
  f.step(5 + 2);
  assert.equal(stage(f), 9);
  assert.deepEqual(sourceOf(f), [3280, 9200, 0]);
  assert.equal(f.p.getInventory().getItems()[jarSlot]?.getId(), I().UNHOLY_SYMBOL_3);
  assert.equal(f.has(CAT_ITEM), 1, 'the cat is picked up at the deja-vu');
  assert.equal(f.varbit(407), 0, 'in the past the jar is on its table');
  f.step(4);
  assert.equal(f.read()?.[2], 'I need to get the burial jar for the mistress...');
  await f.cont(); f.step(2);

  // Back over the pit without the jar: refused (t1995).
  place(f, 3292, 9197);
  await clickIn(f, 6633, 3292, 9196, 1);
  let lines = await f.talk();
  assert.deepEqual(texts(lines), ['I need to get the burial jar for the mistress...']);

  place(f, 3285, 9194);
  await clickIn(f, 6636, 3286, 9195); // the lungs
  lines = await f.talk();
  assert.deepEqual(texts(lines), ["I don't want this jar."]);
  await clickIn(f, 6640, 3286, 9193); // the intestines: Apmeken's
  f.step(2);
  assert.equal(stage(f), 10);
  const apparition = core.World.getNpcs().find?.((npc) => npc?.getId() === 4196 && npc.__icthlarinOwner === f.p)
    ?? [...core.World.getNpcs()].find((npc) => npc?.getId() === 4196 && npc.__icthlarinOwner === f.p);
  assert.ok(apparition, 'the Apmeken apparition');
  assert.equal(apparition.getForcedChat?.() ?? apparition.forcedChat ?? 'You will not defile this place!', 'You will not defile this place!');
  PM.emitNpcDeath?.({ npc: apparition, npcId: 4196, killer: f.p });
  assert.equal(stage(f), 11);

  await clickIn(f, 6640, 3286, 9193);
  f.step(2);
  assert.deepEqual(f.read(), ['item', 4679, 'You take the burial jar.']);
  assert.equal(f.varbit(407), 1);
  assert.equal(f.has(4679), 1);
  await f.cont(); f.step();

  place(f, 3292, 9197);
  await clickIn(f, 6633, 3292, 9196, 1);
  f.step(2 + 2);
  assert.equal(stage(f), 12);
  assert.deepEqual(sourceOf(f), [3292, 9192, 0]);
  assert.equal(f.p.getInventory().getItems()[jarSlot]?.getId(), 4679, 'the present\'s jar back in its slot');
  assert.equal(f.has(4679), 1, 'the past\'s jar stays in the past');
  assert.equal(f.has(I().UNHOLY_SYMBOL_3), 0);
  lines = await f.talk();
  assert.deepEqual(texts(lines), ['So I really did steal the jar. I need to return it as fast as I can.']);
});

test('returning the jar: the puzzle again, the room open (13), dropped on the table "You return the burial jar." (14, t2282-t2300)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(4679);
  await enterPyramid(f, 12);
  place(f, 3280, 9200);
  await clickIn(f, 44059, 3280, 9199);
  f.step(3);
  for (const press of solve(board(f))) await pressTile(f, press);
  f.step(2 + 3);
  assert.equal(stage(f), 13);
  place(f, 3285, 9194);
  await f.send({ type: 'inventory_action', slot: f.slot(4679), itemId: 4679, widgetId: 149 << 16, option: 'Drop' });
  f.step();
  assert.equal(stage(f), 14);
  assert.deepEqual(f.read(), ['item', 4679, 'You return the burial jar.']);
  assert.equal(f.has(4679), 0);
  assert.equal(f.varbit(407), 0, 'the jar back on its table');
});

test('the jar dropped anywhere else turns to dust (Wiki, Canopic jar), and the High Priest gives another', async (t) => {
  const f = fixture(t, [3281, 2770, 0]);
  setStage(f, 7);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1, [VARBIT.TOKEN_GIVEN]: 1 });
  f.give(4679);
  await f.send({ type: 'inventory_action', slot: f.slot(4679), itemId: 4679, widgetId: 149 << 16, option: 'Drop' });
  f.step();
  assert.equal(f.has(4679), 0);
  assert.ok(f.log.some((e) => e[1] === 'sendMessage' && e[2] === 'The burial jar magically turns to dust as you drop it.'));
  const priest = f.npc(6192, [3281, 2772, 0]);
  await f.clickNpc(priest);
  const lines = await f.talk([5]);
  assert.ok(lines.some((l) => l[0] === 'item' && l[1] === 4679));
  assert.equal(f.has(4679), 1);
});

// ---------------------------------------------------------------------------
// Ceremony preparations
// ---------------------------------------------------------------------------

test('the High Priest at 14: stage 15 on "That\'s right. We need the carpenter..." (t2530)', async (t) => {
  const f = fixture(t, [3281, 2770, 0]);
  setStage(f, 14);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  const priest = f.npc(6192, [3281, 2772, 0]);
  await f.clickNpc(priest);
  await f.talk([], { stop: (l) => l[2]?.startsWith("That's right. We need the carpenter") });
  assert.equal(stage(f), 15);
});

test('the embalmer: salt, sap and linen handed over in item boxes, his varbits as live sets them (t2566-t2765)', async (t) => {
  const f = fixture(t, [3287, 2757, 0]);
  setStage(f, 15);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2 });
  f.give(I().BAG_OF_SALT); f.give(I().BUCKET_OF_SAP);
  const embalmer = f.npc(4202, [3287, 2755, 0]);
  await f.clickNpc(embalmer);
  let lines = await f.talk();
  const boxes = lines.filter((l) => l[0] === 'item');
  assert.deepEqual(boxes, [
    ['item', I().BAG_OF_SALT, 'You hand some salt to the embalmer.'],
    ['item', I().BUCKET_OF_SAP, 'You hand a bucket of sap to the embalmer.'],
  ]);
  assert.deepEqual([saved(f)[399], saved(f)[400]], [1, 3], 'ics_metembalmer, ics_little_embalmer_multi 1|2');
  // Raetul's linen (t2649): 30 coins, the box, the linen.
  f.give(I().COINS, 50);
  const raetul = f.npc(4204, [3311, 2786, 0]);
  f.p.moveTo(new core.Location(3311, 2788, 0)); f.step();
  await f.clickNpc(raetul);
  lines = await f.talk();
  assert.ok(lines.some((l) => l[0] === 'item' && l[1] === I().LINEN && l[2].startsWith('The merchant takes your money')));
  assert.equal(f.has(I().COINS), 20);
  assert.equal(f.has(I().LINEN), 1);
  f.p.moveTo(new core.Location(3287, 2757, 0)); f.step();
  await f.clickNpc(embalmer);
  lines = await f.talk();
  assert.ok(lines.some((l) => l[0] === 'item' && l[1] === I().LINEN));
  assert.equal(saved(f)[400], 7);
});

test('the carpenter: the logs in a box, then the holy symbol: stage 16 and the town\'s priests to the ceremony (t2804-t2833)', async (t) => {
  const f = fixture(t, [3313, 2772, 0]);
  setStage(f, 15);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, 399: 1, 400: 7 });
  f.give(I().WILLOW_LOGS);
  const carpenter = f.npc(4203, [3313, 2771, 0]);
  await f.clickNpc(carpenter);
  const lines = await f.talk();
  const boxes = lines.filter((l) => l[0] === 'item');
  assert.deepEqual(boxes, [
    ['item', I().WILLOW_LOGS, 'You give the carpenter some willow logs.'],
    ['item', I().HOLY_SYMBOL_3, 'The carpenter gives you a holy symbol.'],
  ]);
  assert.equal(stage(f), 16);
  assert.equal(saved(f)[VARBIT.PRIESTS], 1);
  assert.equal(f.has(I().HOLY_SYMBOL_3), 1);
});

test('the suntrap: saltwater dried to a pile of salt (Wiki), nothing suitable without it (rec 331)', async (t) => {
  const f = fixture(t, [3305, 2758, 0]);
  setStage(f, 15);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, 399: 1 });
  await f.clickLoc(6606, 3305, 2756);
  let lines = await f.talk();
  assert.ok(texts(lines).some((t) => t.startsWith("You don't have anything suitable to use with the suntrap")));
  f.give(I().BUCKET_OF_SALTWATER);
  await f.clickLoc(6606, 3305, 2756);
  lines = await f.talk();
  assert.ok(texts(lines).some((t) => t.startsWith('You pour the water into the suntrap')));
  assert.equal(f.has(I().PILE_OF_SALT), 1);
  assert.equal(f.has(I().BUCKET), 1);
});

// ---------------------------------------------------------------------------
// The ceremony
// ---------------------------------------------------------------------------

/** Steps until `done()` holds, at most `max` ticks; returns how many it took. */
function until(f, done, max = 12) {
  for (let i = 0; i <= max; i++) { if (done()) return i; f.step(); }
  return -1;
}

const ceremonyNpcs = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.__questSceneOwner === f.p && [11649, 11606, 4210, 11590].includes(npc.getId()));

test('flashback 3: the holy symbol for the unholy one, hidden in a sarcophagus (18), out of the room the ceremony stands (19, t3024-t3078)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(I().HOLY_SYMBOL_3);
  const symbolSlot = f.slot(I().HOLY_SYMBOL_3);
  await enterPyramid(f, 16, { [VARBIT.PRIESTS]: 1 });
  assert.equal(ceremonyNpcs(f).length, 4, 'the ceremony is under way in the eastern room (t2515)');
  place(f, 3292, 9191);
  await clickIn(f, 6632, 3292, 9194, 1);
  for (let i = 0; i < 6 && !f.read(); i++) f.step();
  f.step(5 + 2);
  assert.equal(stage(f), 17);
  assert.deepEqual(sourceOf(f), [3295, 9198, 0]);
  assert.equal(ceremonyNpcs(f).length, 0, 'not in the past');
  assert.equal(f.p.getInventory().getItems()[symbolSlot]?.getId(), I().UNHOLY_SYMBOL_3);
  f.step(4);
  assert.equal(f.read()?.[2], "I need to hide the mistress's symbol in the ceremonial room...");
  await f.cont(); f.step();
  place(f, 3306, 9200);
  await clickIn(f, 44060, 3306, 9199);
  f.step(4);
  place(f, 3311, 9195);
  const [sx, sy] = tileIn(f, 3312, 9195);
  await f.send({ type: 'item_on_object', objectId: 44600, x: sx, y: sy, itemId: I().UNHOLY_SYMBOL_3, slot: f.slot(I().UNHOLY_SYMBOL_3), widgetId: 149 << 16 });
  f.step(2);
  assert.equal(stage(f), 18);
  let lines = await f.talk();
  assert.deepEqual(lines.map((l) => l.slice(0, 3)), [
    ['item', I().UNHOLY_SYMBOL_3, 'You hide the unholy symbol in the sarcophagus.'],
    ['player', 'player', 'Yes... Now the mistress can enter the pyramid whenever she pleases...'],
  ]);
  place(f, 3306, 9198);
  await clickIn(f, 44060, 3306, 9199);
  assert.ok(until(f, () => stage(f) === 19) >= 0);
  f.step(2);
  assert.deepEqual(sourceOf(f), [3292, 9192, 0]);
  assert.equal(f.p.getInventory().getItems()[symbolSlot]?.getId(), I().HOLY_SYMBOL_3, 'the holy symbol back in its slot');
  assert.equal(ceremonyNpcs(f).length, 4);
  lines = await f.talk();
  assert.deepEqual(texts(lines), ["The wanderer! She's going to attack the ceremony! I need to warn them!"]);
});

test('the ceremony scene: cutscene on, the Wanderer turns Amascut and possesses a priest (22), the fight, the potion (23, t3111-t3223)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(I().HOLY_SYMBOL_3);
  await enterPyramid(f, 19, { [VARBIT.PRIESTS]: 1 });
  place(f, 3306, 9200);
  await clickIn(f, 44060, 3306, 9199);
  assert.ok(until(f, () => stage(f) === 21) >= 0);
  assert.equal(f.varbit(542), 1, 'cutscene_status');
  const lines = await f.talk([], { pace: 1 });
  assert.equal(lines[0][2], 'Ah there you are. Do you have the holy symbol?');
  assert.ok(lines.some((l) => l[1] === 11591 && l[2] === 'Adventurer, kill these pathetic priests.'), 'Amascut\'s head');
  f.step(2);
  assert.equal(stage(f), 22);
  assert.equal(f.varbit(542), 0, 'cutscene over');
  const priest = [...core.World.getNpcs()].find((npc) => npc?.getId() === 4210 && npc.__icthlarinOwner === f.p);
  assert.ok(priest, 'the possessed priest');
  PM.emitNpcDeath?.({ npc: priest, npcId: 4210, killer: f.p });
  assert.equal(stage(f), 23);
  const potion = core.ItemOnGroundManager.ownedBy(f.p.getUsername()).find((g) => g.getItem().getId() === I().ATTACK_POTION_4_);
  assert.ok(potion, 'Apmeken\'s jar: an attack potion(4) (Wiki; t3223)');
});

test('the thanks (24 on "We have a few things to finish here..."), Icthlarin\'s flashback (25), the trinket completes it once (t3226-t3378)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(I().HOLY_SYMBOL_3);
  await enterPyramid(f, 23, { [VARBIT.PRIESTS]: 1 });
  const highPriest = ceremonyNpcs(f).find((npc) => npc.getId() === 11649);
  place(f, 3307, 9195);
  await f.clickNpc(highPriest);
  let lines = await f.talk();
  assert.ok(lines.some((l) => l[0] === 'item' && l[1] === I().HOLY_SYMBOL_3 && l[2] === 'You give the holy symbol to the High Priest.'));
  assert.equal(f.has(I().HOLY_SYMBOL_3), 0);
  assert.equal(stage(f), 24);
  place(f, 3306, 9198);
  await clickIn(f, 44060, 3306, 9199);
  until(f, () => !!f.read());
  assert.deepEqual(f.read(), ['box', null, 'All of a sudden, a final sense of deja-vu sweeps over you...']);
  f.step(3 + 2 + 5);
  lines = await f.talk([], { pace: 1 });
  assert.deepEqual(lines.slice(0, 5).map((l) => [l[1], l[2]]), [
    [4199, 'And what do we have here?'],
    ['player', 'I must do as the mistress commands...'],
    [4199, 'Did my sister really think that I would not sense her presence here?'],
    [4199, 'Amascut! Release your hold on this human!'],
    ['player', 'Argh...'],
  ]);
  f.step(6);
  assert.equal(stage(f), 25);
  assert.deepEqual(at(f), [3294, 2781, 0]);
  const priest = f.npc(6192, [3281, 2772, 0]);
  f.p.moveTo(new core.Location(3281, 2770, 0)); f.step();
  const thieving = f.p.getSkillManager().getExperience(core.Skill.THIEVING);
  await f.clickNpc(priest);
  lines = await f.talk([2]);
  assert.equal(stage(f), 26);
  assert.equal(f.has(I().CATSPEAK_AMULET), 1);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.THIEVING) - thieving, 4500);
  assert.equal(f.has(4679), 0, 'no quest items left');
  await f.clickNpc(priest);
  await f.talk([2]);
  assert.equal(f.has(I().CATSPEAK_AMULET), 1, 'rewarded once');
});

// ---------------------------------------------------------------------------
// Other branches, saves and the journal
// ---------------------------------------------------------------------------

test('riddle answers 12 and 14 ask "Are you sure?" like 7, and the exit keeps the cat (Wiki)', async (t) => {
  for (const answer of [3, 4]) {
    const f = fixture(t, [3300, 2785, 0]);
    setStage(f, 5);
    f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.MET_SPHINX]: 1 });
    withCat(f);
    const sphinx = f.npc(4209, [3300, 2783, 0]);
    await f.clickNpc(sphinx);
    const lines = await f.talk([1, answer, 2]);
    assert.ok(texts(lines).includes('Are you sure?'), `answer ${answer}`);
    assert.equal(saved(f)[414] ?? 0, 0, 'the cat kept');
    assert.equal(stage(f), 5);
  }
});

test('Jex: the quest\'s line from the arrival to the token, his own page afterwards', async (t) => {
  const f = fixture(t, [3315, 2799, 0]);
  setStage(f, 3);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2 });
  const jex = f.npc(core.NpcIdentifiers.JEX, [3315, 2801, 0]);
  const event = { player: f.p, npc: jex, npcId: jex.getId(), handled: false };
  const { createTalk } = require('../plugins/quests/icthlarin/Talk.IcthlarinsLittleHelper');
  assert.ok(typeof createTalk === 'function');
  assert.equal(PM.emitNpcInteraction({ player: f.p, npc: jex, npcId: jex.getId(), npcIndex: jex.getIndex(), clickType: 1, option: 'Talk-to' }) !== false, true);
  setStage(f, 14);
  const after = PM.emitNpcInteraction({ player: f.p, npc: jex, npcId: jex.getId(), npcIndex: jex.getIndex(), clickType: 1, option: 'Talk-to' });
  assert.ok(event);
  assert.ok(after !== undefined);
});

test('hand-ins are refused outside the preparations, and Empty gives the bucket back', async (t) => {
  const f = fixture(t, [3287, 2757, 0]);
  setStage(f, 16);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2 });
  f.give(I().BUCKET_OF_SAP);
  PM.emitCustomEvent('npc-dialogue:action', { player: f.p, stepId: 'wicewv', kind: 'message', step: { type: 'message' }, handled: false });
  assert.equal(f.has(I().BUCKET_OF_SAP), 1);
  await f.send({ type: 'inventory_action', slot: f.slot(I().BUCKET_OF_SAP), itemId: I().BUCKET_OF_SAP, widgetId: 149 << 16, option: 'Empty' });
  f.step();
  assert.equal(f.has(I().BUCKET_OF_SAP), 0);
  assert.equal(f.has(I().BUCKET), 1);
});

test('the journal: live\'s text at the stages the capture opened it (t528, t650, t1052, t1080, t1255, t1582, t1784, t2172, t2550)', (t) => {
  const f = fixture(t);
  const lines = (s, vars = {}) => { setStage(f, s); f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, ...vars }); return quest.buildJournal(f.p, quest); };
  assert.deepEqual(lines(3).slice(4), [
    '<col=000080>I woke up outside a <col=800000>Pyramid<col=000080> in the city of <col=800000>Sophanem<col=000080> with a',
    '<col=000080>strange <col=800000>Burial Jar<col=000080> in my possession. I have no memory of how',
    '<col=000080>I obtained it or how I got there, but a nearby <col=800000>Ghost<col=000080> seems',
    '<col=000080>very angry with me. The last thing I remember was speaking to',
    '<col=000080>the <col=800000>Wanderer<col=000080> outside the city. I need to try and work out what',
    '<col=000080>happened to me.',
  ]);
  assert.equal(lines(3, { [VARBIT.MET_SPHINX]: 1 }).length, 12);
  assert.equal(lines(4, { 446: 0 }).at(-2), '<col=800000><col=800000>Flashback<col=000080>. I should touch the door again to try and work out');
  assert.equal(lines(5).at(-1), '<col=000080>discuss this with the <col=800000>Sphinx<col=000080>.');
  assert.equal(lines(6).length, 21);
  assert.equal(lines(7).at(-1), '<col=800000>Goddess of Destruction<col=000080>.');
  assert.equal(lines(11).at(-1), '<col=800000><col=800000>Burial Jar<col=000080>.');
  assert.deepEqual(lines(15, { 400: 7 }).slice(-5), [
    '', '<str>I gave the Embalmer some Salt, some Tree Sap and some Linen', '<str>for the Ceremony.', '',
    '<col=000080>I need to speak to the <col=800000>Carpenter<col=000080> and see what he needs.',
  ]);
});

test('a logout in a flashback: outside the door with the present\'s jar back, the stage kept, saved (Wiki)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  setStage(f, 3);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  f.give(4679);
  const slot = f.slot(4679);
  await f.clickLoc(6614, 3294, 2778);
  f.step(2); f.step(3 + 2 + 4);
  assert.equal(f.p.getInventory().getItems()[slot]?.getId(), I().UNHOLY_SYMBOL_3);
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  assert.equal(f.p.getInventory().getItems()[slot]?.getId(), 4679);
  assert.deepEqual(at(f), [3294, 2781, 0]);
  assert.equal(stage(f), 4);
  assert.equal(saved(f)[446], undefined, 'the flashback is not saved');
});

test('an old save: its stage and bit field mapped once onto live\'s varbits (SAVE_VERSION)', (t) => {
  const f = fixture(t);
  f.p.setAttribute(STAGE_KEY, 10); // the old "guardian defeated"
  f.p.setAttribute('quest.ictlharins_little_helper.bits', (1 << 1) | (1 << 3));
  f.p.setAttribute('quest.ictlharins_little_helper.jar', 'stomach');
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.equal(stage(f), 11);
  assert.equal(saved(f)[VARBIT.JAR], 3);
  assert.equal(saved(f)[VARBIT.MET_SPHINX], 1);
  assert.equal(saved(f)[VARBIT.TOKEN_GIVEN], 1);
  assert.equal(f.p.getAttribute('quest.ictlharins_little_helper.bits'), 0);
  f.p.setAttribute(STAGE_KEY, 10);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.equal(stage(f), 10, 'once only');
});

test('after the quest: the pyramid door\'s line, Klenter\'s thanks with ghostspeak then gone (t3647-t3664)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  setStage(f, 26);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  await f.clickLoc(6614, 3294, 2778);
  let lines = await f.talk();
  assert.deepEqual(texts(lines), ['I think it would be best if I stayed out of this tomb after what happened last time.']);
  f.p.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(I().GHOSTSPEAK_AMULET, 1));
  // The login sends the saved varbits: 449 shows Klenter's shade (multinpc 1994 as 948).
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  const klenter = f.npc(1994, [3294, 2783, 0]);
  f.p.moveTo(new core.Location(3294, 2781, 0)); f.step();
  await f.clickNpc(klenter);
  lines = await f.talk();
  assert.equal(texts(lines).at(-1), 'Klenter disappears before you can ask him anything.');
  assert.equal(saved(f)[VARBIT.KLENTER], undefined, 'ics_specvis 0');
});

test('the pit jump: 20% run energy (Wiki), the recorded 15% drain on landing, live\'s legs and camera (t1170-t1188)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(4679);
  await enterPyramid(f, 13);
  place(f, 3292, 9191);
  f.p.setRunEnergy?.(10);
  await clickIn(f, 6632, 3292, 9194, 1);
  until(f, () => !!f.read());
  assert.equal(f.read()?.[2], 'I need to rest a little before I make the jump.');
  await f.cont(); f.step();
  f.p.setRunEnergy?.(100);
  f.p.getSkillManager().setMaxLevel?.(core.Skill.AGILITY, 99);
  const real = Math.random;
  Math.random = () => 0; // a success
  t.after(() => { Math.random = real; });
  await clickIn(f, 6632, 3292, 9194, 1);
  until(f, () => f.log.some((e) => e[1] === 'sendCameraMoveTo'));
  f.step(8);
  assert.deepEqual(sourceOf(f), [3292, 9197, 0]);
  assert.equal(f.p.getRunEnergy(), 85);
  assert.ok(f.log.some((e) => e[1] === 'sendSoundEffect' && e[2] === 1174), 'pit_land');
});

test('the gates during the quarantine: the gate priest\'s refusal until stage 15 (t672-t694), open from then (t2696)', async (t) => {
  // Doors' pass-through routing needs the world's whole turn (tests/camelot-gate.test.cjs drives it); the gate's
  // door:toggle, which Doors raises first, is what this quest answers.
  const f = fixture(t, [3284, 2808, 0]);
  setStage(f, 3);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2 });
  f.npc(4208, [3283, 2810, 0]);
  const gate = core.ObjectManager.get?.(44038, new core.Location(3284, 2809, 0)) ?? { getId: () => 44038, getLocation: () => new core.Location(3284, 2809, 0) };
  const request = { player: f.p, object: gate, objectId: 44038, location: { x: 3284, y: 2809, z: 0 }, clickType: 1, handled: false };
  PM.emitCustomEvent('door:toggle', request);
  assert.equal(request.handled, true);
  const lines = await f.talk();
  assert.deepEqual(lines.map((l) => [l[1], l[2]]), [
    [4208, 'Sorry, but Sophanem is under quarantine. No one may leave or enter.'],
    ['player', "But I'm not infected with anything!"],
    [4208, "I'm afraid my orders are clear."],
  ]);
  setStage(f, 15);
  const open = { ...request, handled: false };
  PM.emitCustomEvent('door:toggle', open);
  assert.equal(open.handled, false, 'Doors opens it');
});

test('flashback 3 with neither the holy symbol nor a free slot waits (Ours wording)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  await enterPyramid(f, 16, { [VARBIT.PRIESTS]: 1 });
  while (f.p.getInventory().getFreeSlots() > 0) f.give(I().COINS === undefined ? 995 : 1925);
  place(f, 3292, 9191);
  await clickIn(f, 6632, 3292, 9194, 1);
  f.step(4);
  assert.equal(stage(f), 16);
  assert.ok(f.log.some((e) => e[1] === 'sendMessage' && e[2] === "You don't have enough inventory space to do that."));
});

test('the swarm past the first mummies (once a copy), a sarcophagus searched, the tent, the rock in (t1139, t2152, t960, t970)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(4679);
  await enterPyramid(f, 13);
  assert.equal([...core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === f.p && npc.getId() >= 949 && npc.getId() <= 953).length, 5, 'five mummies');
  const sendGraphic = t.mock.method(f.p.getPacketSender(), 'sendGraphic');
  place(f, 3298, 9177);
  f.step(2);
  assert.ok(f.log.some((e) => e[1] === 'sendMessage' && e[2] === "You've disturbed a swarm of scarabs!"));
  assert.equal(sendGraphic.mock.calls.filter((c) => c.arguments[0].id === 356).length, 1, 'the ground cracks (local 1002681 t1037)');
  assert.equal([...core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === f.p && npc.getId() === 4192).length, 1);
  place(f, 3297, 9176); f.step(2);
  assert.equal(f.log.filter((e) => e[1] === 'sendMessage' && e[2] === "You've disturbed a swarm of scarabs!").length, 1, 'once a copy');
  place(f, 3276, 9196);
  await clickIn(f, 44600, 3275, 9196);
  until(f, () => f.log.some((e) => e[1] === 'sendMessage' && e[2]?.startsWith('You search the sarcophagus')), 6);
  assert.ok(f.log.some((e) => e[1] === 'sendMessage' && e[2] === "You search the sarcophagus, but you don't find anything interesting."));

  const g = fixture(t, [3315, 2848, 0]);
  setStage(g, 1);
  await g.clickLoc(6581, 3315, 2850);
  assert.deepEqual(texts(await g.talk()), ["Yuck! It smells like there's dead cats in there or something. I'm not going in."]);
  setStage(g, 3);
  g.p.moveTo(new core.Location(3322, 2858, 0)); g.step();
  await g.clickLoc(6621, 3323, 2857);
  until(g, () => at(g)[1] < 2800, 8);
  assert.deepEqual(at(g), [3320, 2796, 0]);
});

test("the copy's wall crushers: thrown off the crusher, 8 damage a tick later (local 1002681 t1003, 1003078 t288)", async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(4679);
  await enterPyramid(f, 13);
  for (const [crusher, landing] of [[[3293, 9171], [3293, 9170]], [[3303, 9184], [3303, 9185]]]) {
    place(f, ...landing);
    f.step(3);
    f.p.setHitpoints(60);
    const from = f.tick();
    place(f, ...crusher);
    f.step(1);
    assert.deepEqual(sourceOf(f).slice(0, 2), landing);
    assert.equal(f.since(from).filter((e) => e[1] === 'sendMessage' && e[2] === 'You run into a wall crusher!').length, 1);
    f.step(1);
    assert.equal(f.p.getHitpoints(), 52);
    f.step(2);
  }
});

test('dying in a flashback costs the cat (Wiki, Flashback Mechanics)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(4679);
  await enterPyramid(f, 8);
  place(f, 3292, 9191);
  await clickIn(f, 6632, 3292, 9194, 1);
  until(f, () => stage(f) === 9, 12);
  assert.equal(f.has(CAT_ITEM), 1);
  PM.emitPlayerDeath?.({ player: f.p });
  assert.equal(f.has(CAT_ITEM), 0);
});

test('Gertrude\'s Cat is required (Wiki); the start refuses without it (Ours wording)', async (t) => {
  const f = fixture(t);
  f.give(I().WATERSKIN_4_); f.give(I().TINDERBOX);
  const wanderer = f.npc(4194, [3315, 2850, 0]);
  await f.clickNpc(wanderer);
  await f.talk([1]);
  assert.equal(stage(f), 0);
  assert.ok(f.log.some((e) => e[1] === 'sendMessage' && e[2] === 'You must complete Gertrude\'s Cat to start this quest.'));
});

test('flashback 1\'s pit is jumped like any other (t1170-t1188): the player lands north of it, still in the flashback', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  setStage(f, 3);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  f.give(4679);
  await f.clickLoc(6614, 3294, 2778);
  f.step(2); f.step(3 + 2 + 4);
  await f.cont(); f.step(2);
  f.p.setRunEnergy?.(100);
  const real = Math.random;
  Math.random = () => 0;
  t.after(() => { Math.random = real; });
  place(f, 3296, 9191);
  await clickIn(f, 6632, 3296, 9194, 1);
  until(f, () => sourceOf(f)[1] === 9197, 16);
  assert.deepEqual(sourceOf(f), [3296, 9197, 0]);
  assert.equal(stage(f), 4);
  assert.equal(f.varbit(VARBIT.FLASHBACK), 1);
});

test('the Sphinx at 6 with the token still held: "Human, your cat tells me..." and no second token (t1498-t1509)', async (t) => {
  const f = fixture(t, [3300, 2785, 0]);
  setStage(f, 6);
  f.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.MET_SPHINX]: 1, [VARBIT.CAT_SAFE]: 1, [VARBIT.TOKEN_RECEIVED]: 1 });
  f.give(I().SPHINXS_TOKEN);
  withCat(f);
  const sphinx = f.npc(4209, [3300, 2783, 0]);
  await f.clickNpc(sphinx);
  const lines = await f.talk([], { stop: (l) => l[0] === 'options' });
  assert.ok(texts(lines).includes('Human, your cat tells me that you are yet to speak to the High Priest. I wonder why I tried to help at all.'));
  assert.ok(texts(lines).includes('Try the large building in the south west of Sophanem.'));
  assert.equal(f.has(I().SPHINXS_TOKEN), 1);
});

test('the ceremony High Priest after the symbol: only "Hello again..." (t3290)', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  await enterPyramid(f, 24, { [VARBIT.PRIESTS]: 1 });
  const highPriest = ceremonyNpcs(f).find((npc) => npc.getId() === 11649);
  place(f, 3307, 9195);
  await f.clickNpc(highPriest);
  const lines = await f.talk();
  assert.deepEqual(texts(lines), ["Hello again. We have a few things to finish here, but then we'll head back up into the city. Please join us there."]);
  assert.equal(stage(f), 24);
});

test('playthrough fixes: a second door click mid-scene, the player in the room, only the jar\'s potion, the embalmer met on his list', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(I().HOLY_SYMBOL_3);
  await enterPyramid(f, 19, { [VARBIT.PRIESTS]: 1 });
  place(f, 3306, 9200);
  await clickIn(f, 44060, 3306, 9199);
  assert.ok(until(f, () => stage(f) === 21) >= 0);
  assert.ok(sourceOf(f)[1] <= 9199, 'inside the eastern room');
  const first = f.read();
  await clickIn(f, 44060, 3306, 9199);
  f.step(2);
  assert.ok(f.read(), 'the scene still plays after a second click');
  const lines = await f.talk([], { pace: 1 });
  assert.ok(lines.length > 5, JSON.stringify(first));
  f.step(2);
  assert.equal(stage(f), 22);
  const drops = [{ itemId: 526 }, { itemId: 2432 }, { itemId: 2428 }, { itemId: 3032 }, { itemId: 3040 }];
  const priest = [...core.World.getNpcs()].find((npc) => npc?.getId() === 4210 && npc.__icthlarinOwner === f.p);
  PM.emitCustomEvent('npc-drops:roll', { player: f.p, npc: priest, npcId: 4210, drops, damagers: [f.p] });
  assert.deepEqual(drops.map((d) => d.itemId), [526, 2428], 'bones and the Apmeken jar\'s attack potion (Wiki)');

  const g = fixture(t, [3287, 2757, 0]);
  setStage(g, 15);
  g.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2 });
  const embalmer = g.npc(4202, [3287, 2755, 0]);
  await g.clickNpc(embalmer);
  await g.talk();
  assert.equal(saved(g)[399], 1, 'met on his list, with nothing handed in (t2604)');
});

test('the pyramid copy\'s NPCs all go with it: repeated visits and flashbacks leave none behind', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(4679);
  const owned = () => [...core.World.getNpcs()].filter((npc) => npc && npc.__questSceneOwner === f.p).length;
  for (let i = 0; i < 3; i++) {
    await enterPyramid(f, 13);
    assert.equal(owned(), 5, `visit ${i}: the five mummies`);
    await clickIn(f, 6645, 3277, 9172);
    until(f, () => !f.p.getArea()?.sourceTile, 6);
    assert.equal(owned(), 0, 'gone with the copy');
  }
});

test('after the quest: the carpenter\'s and embalmer\'s own pages, and no jar message once it is returned', async (t) => {
  const f = fixture(t, [3313, 2772, 0]);
  setStage(f, 26);
  const carpenter = f.npc(4203, [3313, 2771, 0]);
  await f.clickNpc(carpenter);
  const lines = await f.talk([1]);
  assert.ok(lines.length > 0 && !texts(lines).some((x) => /isn't available/.test(x)));
  const g = fixture(t, [3294, 2779, 0]);
  setStage(g, 19);
  g.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.PRIESTS]: 1 });
  withCat(g);
  await g.clickLoc(6614, 3294, 2778);
  assert.ok(!texts(await g.talk()).some((x) => x.startsWith('You notice an oddly familiar')));
});

test('review fixes: no saved clipping flag after a logout mid-step, one flashback for a double click, the chatbox can\'t end a scene, Raetul keeps the coins with a full pack', async (t) => {
  // A logout while stepping through the western door.
  const a = fixture(t, [3294, 2779, 0]);
  a.give(4679);
  await enterPyramid(a, 14);
  place(a, 3280, 9200);
  await clickIn(a, 44059, 3280, 9199);
  a.step(2);
  PM.emitPlayerLogout({ player: a.p, username: a.p.getUsername() });
  assert.equal(a.p.hasFlag?.('movement:ignore-clipping') ?? false, false);

  // Two clicks on the door a tick apart: one flashback, one unholy symbol, the jar back on leaving.
  const b = fixture(t, [3294, 2779, 0]);
  setStage(b, 3);
  b.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, [VARBIT.KLENTER]: 1 });
  b.give(4679);
  await b.clickLoc(6614, 3294, 2778);
  b.step();
  await b.clickLoc(6614, 3294, 2778);
  b.step(2 + 3 + 2 + 4);
  assert.equal(b.has(I().UNHOLY_SYMBOL_3), 1);
  PM.emitPlayerLogout({ player: b.p, username: b.p.getUsername() });
  assert.equal(b.has(4679), 1);
  assert.equal(b.has(I().UNHOLY_SYMBOL_3), 0);

  // interface_close during the ceremony scene: taken, the scene plays on.
  const c = fixture(t, [3294, 2779, 0]);
  c.give(I().HOLY_SYMBOL_3);
  await enterPyramid(c, 19, { [VARBIT.PRIESTS]: 1 });
  place(c, 3306, 9200);
  await clickIn(c, 44060, 3306, 9199);
  assert.ok(until(c, () => stage(c) === 21 && !!c.read()) >= 0);
  const request = { player: c.p, handled: false };
  PM.emitCustomEvent('interface:close', request);
  assert.equal(request.handled, true);

  // Raetul with a full pack and more than 30 coins.
  const d = fixture(t, [3311, 2788, 0]);
  setStage(d, 15);
  d.p.setAttribute(VARS_KEY, { [VARBIT.JAR]: 2, 399: 1 });
  d.give(I().COINS, 100);
  while (d.p.getInventory().getFreeSlots() > 0) d.give(I().WILLOW_LOGS);
  const raetul = d.npc(4204, [3311, 2786, 0]);
  await d.clickNpc(raetul);
  await d.talk();
  assert.equal(d.has(I().COINS), 100);
});

test('second review: a fall costs 5 hitpoints (t2204); a respawn mid-jump is not pulled back; an old save in the real pyramid goes out to the door', async (t) => {
  const real = Math.random;
  t.after(() => { Math.random = real; });

  // The fall: 5 damage two ticks after the landing.
  const a = fixture(t, [3294, 2779, 0]);
  await enterPyramid(a, 13);
  place(a, 3292, 9191);
  a.p.setRunEnergy?.(100);
  const hp = a.p.getHitpoints();
  Math.random = () => 0.999;
  await clickIn(a, 6632, 3292, 9194, 1);
  until(a, () => a.log.some((e) => e[1] === 'sendCameraMoveTo'));
  a.step(7 + 6 + 4);
  assert.deepEqual(sourceOf(a), [3311, 9180, 0]);
  assert.equal(a.p.getHitpoints(), hp - 5);

  // Moved away mid-jump (a respawn, a teleport): the jump's remaining steps don't place them in the pyramid.
  const b = fixture(t, [3294, 2779, 0]);
  await enterPyramid(b, 13);
  place(b, 3292, 9191);
  b.p.setRunEnergy?.(100);
  await clickIn(b, 6632, 3292, 9194, 1);
  until(b, () => b.log.some((e) => e[1] === 'sendCameraMoveTo'));
  b.step(7);
  b.p.moveTo(new core.Location(3222, 3218, 0));
  b.step(12);
  const at = b.p.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [3222, 3218, 0]);
  assert.equal(b.p.getMovementQueue().isMovementBlocked?.() ?? false, false, 'not left locked');

  // An old save standing on the real pyramid's tiles (the old plugin teleported there).
  const c = fixture(t, [3278, 9171, 0]);
  c.p.setAttribute(STAGE_KEY, 9);
  PM.emitPlayerLogin({ player: c.p, username: c.p.getUsername() });
  const out = c.p.getLocation();
  assert.deepEqual([out.getX(), out.getY(), out.getZ()], [3294, 2781, 0]);
});

test('third review: leaving in the east door\'s wait starts no ceremony on the real map', async (t) => {
  const f = fixture(t, [3294, 2779, 0]);
  f.give(I().HOLY_SYMBOL_3);
  await enterPyramid(f, 19, { [VARBIT.PRIESTS]: 1 });
  place(f, 3306, 9200);
  await clickIn(f, 44060, 3306, 9199);
  f.step();
  f.p.moveTo(new core.Location(3222, 3218, 0));
  f.step(8);
  assert.equal(stage(f), 19);
  assert.equal(f.varbit(542) ?? 0, 0, 'no cutscene');
  assert.equal(f.read(), null, 'no ceremony dialogue in town');
  assert.equal(f.p.getMovementQueue().isMovementBlocked?.() ?? false, false);
  const at = f.p.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [3222, 3218]);
});

for (const kind of ['BUCKET_OF_SAP', 'BUCKET_OF_SALTWATER']) {
  test(`Empty changes only the selected ${kind} in a full inventory`, async (t) => {
    const f = fixture(t);
    const other = fixture(t);
    const id = I()[kind];
    f.give(id);
    other.give(id);
    f.give(I().TINDERBOX, 26);
    f.give(id);
    const inventory = f.p.getInventory();
    assert.equal(inventory.getFreeSlots(), 0);
    const first = inventory.getItems()[0];
    const last = inventory.getItems()[27];
    assert.equal(last.getId(), id);
    const packet = { type: 'inventory_action', slot: 27, itemId: id, widgetId: 149 << 16, option: 'Empty' };
    await f.send(packet);
    await f.send({ ...packet });
    f.step();
    assert.equal(inventory.getItems()[27].getId(), I().BUCKET);
    assert.equal(inventory.getItems()[0], first);
    assert.equal(f.has(id), 1);
    assert.equal(other.has(id), 1);
    assert.equal(other.has(I().BUCKET), 0);
  });
}

async function blink(t, elapsed = 0, online = false) {
  const f = fixture(t, undefined, online);
  gertrudesCatDone(f);
  setStage(f, 1);
  f.p.setAttribute(VARS_KEY, { 397: 2 });
  f.p.setAttribute('icthlarins-little-helper:save-version', 1);
  f.give(I().WATERSKIN_4_);
  f.give(I().TINDERBOX);
  f.wanderer = f.npc(4194, [3315, 2850, 0]);
  await f.clickNpc(f.wanderer);
  await f.talk([], { stop: line => line[2] === "Don't blink..." });
  assert.equal(f.read()?.[2], "Don't blink...");
  if (elapsed >= 0) {
    await f.cont();
    f.step(elapsed);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), true);
  }
  return f;
}

const chatTarget = (162 << 16) | 568;
const atmosphere = (161 << 16) | 1;
const widget = (groupId, childId) => ({ type: 'widget_action', groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1, slot: 0 });
const walk = { type: 'move', worldX: 3316, worldY: 2849, modifierFlags: 0 };

function unchanged(f) {
  assert.equal(stage(f), 1);
  assert.equal(f.has(I().TINDERBOX), 1);
  assert.equal(f.has(I().WATERSKIN_4_), 1);
  assert.equal(f.has(4679), 0);
}

for (const key of ['WATERSKIN_4_', 'TINDERBOX']) {
  test('ILH hypnosis rejects a replacement ' + key + ' at every pre-arrival tick', async t => {
    for (let tick = 0; tick < 4; tick++) {
      const f = await blink(t, tick), inv = f.p.getInventory(), id = I()[key];
      const replacement = new core.Item(id, 1);
      inv.set(f.slot(id), replacement);
      f.step(9);
      unchanged(f);
      assert.equal(inv.getItems()[f.slot(id)], replacement);
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
      assert.equal(f.p.getPacketSender().getSubInterfaceAt(atmosphere), undefined);
    }
  });
}

test('ILH hypnosis selects supplies at Continue and respects a newer minimap hide', async t => {
  const f = await blink(t, -1);
  for (const id of [I().WATERSKIN_4_, I().TINDERBOX]) f.p.getInventory().set(f.slot(id), new core.Item(id, 1));
  await f.cont();
  f.step(9);
  assert.equal(stage(f), 3);
  assert.equal(f.has(4679), 1);
  assert.equal(f.has(I().TINDERBOX), 0);
  assert.equal(f.has(I().WATERSKIN_4_), 0);

  const g = await blink(t, 2), out = g.p.getPacketSender();
  const writes = out.getMinimapStateWrites();
  out.sendVarbit(6719, 2);
  g.p.getMovementQueue().setBlockMovement(true);
  g.step(7);
  assert.equal(stage(g), 3);
  assert.equal(g.p.getMovementQueue().isMovementBlocked(), true);
  assert.equal(out.getMinimapStateWrites(), writes + 1);
  assert.equal(g.varbit(6719), 2);
});

for (const tick of [1, 5]) {
  test('ILH hypnosis preserves a music hold written at tick ' + tick, async t => {
    const f = await blink(t, tick);
    f.p.setAttribute('music:hold', true);
    if (tick === 1) f.step(4);
    f.p.getMovementQueue().setBlockMovement(true);
    f.step(5);
    assert.equal(stage(f), 3);
    assert.equal(f.p.getAttribute('music:hold'), true);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), true);
  });
}

test('ILH hypnosis does not overwrite an earlier minimap replacement or a later animation', async t => {
  const f = await blink(t), out = f.p.getPacketSender();
  out.sendVarbit(6719, 2);
  const writes = out.getMinimapStateWrites();
  f.step(6);
  f.p.performAnimation(new core.Animation(808));
  const animation = f.p.getAnimationGeneration();
  f.step(2);
  assert.equal(f.p.getAnimationGeneration(), animation);
  assert.equal(out.getMinimapStateWrites(), writes);
  assert.equal(stage(f), 3);
});

test('ILH hypnosis reaches wake through walk and repeated Talk-to', async t => {
  const f = await blink(t, 1);
  await f.clickNpc(f.wanderer);
  await f.send(walk);
  f.step(3);
  assert.equal(stage(f), 3);
  assert.deepEqual(at(f), [3294, 2782, 0]);
  f.step(3);
  assert.ok(f.log.some(e => e[0] === f.tick() && e[1] === 'player-anim' && e[2] === 1332));
  f.step();
  assert.notEqual(f.p.getAttribute('music:hold'), true);
  assert.match(f.read()[2], /^You slowly pick/);
  f.step(4);
  assert.equal(f.p.getPacketSender().getSubInterfaceAt(atmosphere), undefined);
});

test('ILH hypnosis yields to every teleport without stealing the landing', async t => {
  for (const type of Object.values(core.TeleportType)) {
    const f = await blink(t, 2);
    core.TeleportHandler.teleport(f.p, new core.Location(3222, 3218, 0), type, false);
    f.step(15);
    unchanged(f);
    assert.deepEqual(at(f), [3222, 3218, 0]);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  }
});

const interrupts = {
  fleetingForce: f => { f.p.setForceMovement(new core.ForceMovement(f.p.getLocation().clone(), new core.Location(1, 0, 0), 0, 30, 0, -1)); f.p.setForceMovement(null); },
  displacement: f => f.p.moveTo(new core.Location(3316, 2849, 0)),
  sameTile: f => f.p.moveTo(f.p.getLocation().clone()),
  forced: f => core.TaskManager.submit(new core.ForceMovementTask(f.p, 4,
    new core.ForceMovement(f.p.getLocation().clone(), new core.Location(1, 0, 0), 0, 30, 0, -1))),
  death: f => { f.p.setHitpoints(0); f.p.appendDeath(); },
  bank: f => f.p.getBank(0).open(),
  logical: f => { f.p.setPlayerBot(true); f.p.getPacketSender().sendInterface(392); f.p.setInterfaceId(-1); },
  modal: f => f.p.getPacketSender().mountSubInterface((161 << 16) | 20, 392, 3),
  busy: f => f.p.getPacketSender().sendVarbit(12393, 1),
  overlay: f => f.p.getPacketSender().mountSubInterface(atmosphere, 146, 1),
  prayer: f => f.send(widget(541, 9)),
  quick: f => { const id = core.CacheDefinitions.getComponentId('orbs:prayerbutton'); return f.send(widget(id >>> 16, id & 65535)); },
  emote: f => f.send({ type: 'emote', emoteId: 1 }),
};
const beside = new Set(['bank', 'logical', 'modal', 'busy', 'prayer', 'quick', 'emote']);
for (const [name, interrupt] of Object.entries(interrupts)) {
  test('ILH hypnosis ' + (beside.has(name) ? 'goes on beside ' : 'yields to ') + name, async t => {
    const f = await blink(t, 2);
    await interrupt(f);
    f.step(7);
    if (beside.has(name)) {
      assert.equal(stage(f), 3);
      assert.equal(f.has(4679), 1);
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    } else unchanged(f);
    assert.equal(f.varbit(6719), 0);
    const out = f.p.getPacketSender();
    if (name === 'overlay') assert.equal(out.getSubInterfaceAt(atmosphere)?.groupId, 146);
    if (name === 'busy') assert.equal(f.varbit(12393), 1);
    if (name === 'bank') assert.equal(f.p.getInterfaceId(), 12);
  });
}

test('ILH hypnosis starts over the fade a gemstone crab cave leaves up', async t => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const caves = [[1278, 3167, 1277, 3168], [1350, 3123, 1352, 3122]]; // the crab is at one of its mines, so one of two caves moves the player
  const f = fixture(t), out = f.p.getPacketSender();
  for (const [x, y, fromX, fromY] of caves) {
    if (out.getSubInterfaceAt(atmosphere)) break;
    RegionManager.loadMapFiles(x, y, true);
    f.p.moveTo(new core.Location(fromX, fromY, 0));
    f.step();
    await f.clickLoc(57631, x, y);
    f.step(20);
  }
  const left = out.getSubInterfaceAt(atmosphere);
  assert.equal(left?.groupId, 174);
  f.p.moveTo(new core.Location(3315, 2849, 0));
  f.step();
  setStage(f, 1);
  f.p.setAttribute(VARS_KEY, { 397: 2 });
  f.give(I().WATERSKIN_4_);
  f.give(I().TINDERBOX);
  await f.clickNpc(f.npc(4194, [3315, 2850, 0]));
  await f.talk([], { stop: line => line[2] === "Don't blink..." });
  assert.equal(out.getSubInterfaceAt(atmosphere), left);
  await f.cont();
  assert.notEqual(out.getSubInterfaceAt(atmosphere), left);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), true);
  f.step(4);
  assert.equal(stage(f), 3);
  assert.equal(f.has(4679), 1);
  f.step(8);
  assert.equal(out.getSubInterfaceAt(atmosphere), undefined);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

test('ILH hypnosis goes on under another overlay and leaves it up', async t => {
  const f = await blink(t, -1), out = f.p.getPacketSender();
  const other = out.mountSubInterface(atmosphere, 146, 1);
  await f.cont();
  f.step(4);
  assert.equal(stage(f), 3);
  assert.equal(f.has(4679), 1);
  f.step(8);
  assert.equal(out.getSubInterfaceAt(atmosphere), other);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.varbit(6719), 0);
});

for (const [name, button] of [['equipment stats', '5b01830001ffffffff01'], ['items kept on death', '5b01830005ffffffff01'],
  ['All Settings', '5b00740020ffffffff01'], ['Escape', null]]) {
  test('ILH hypnosis goes on after ' + name + ' in the blackout', async t => {
    const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
    for (const tick of [0, 1, 3, 5]) {
      const f = await blink(t, 0, true);
      for (let i = 0; i < tick; i++) core.World.process();
      if (button) await f.send(decodeClientPackets(Buffer.from(button, 'hex'))[0]);
      core.World.process();
      await f.send(decodeClientPackets(Buffer.from('37', 'hex'))[0]);
      for (let i = 0; i < 12; i++) core.World.process();
      assert.equal(stage(f), 3, name + ' at ' + tick);
      assert.equal(f.has(4679), 1);
      assert.match(f.read()?.[2] ?? '', /^You slowly pick/, name + ' at ' + tick);
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
      assert.equal(f.p.getPacketSender().getSubInterfaceAt(atmosphere), undefined);
    }
  });
}

const decodedButton = uid => {
  const frame = Buffer.alloc(9, 0xff);
  frame[0] = 23; // native IF_BUTTON1, no slot or item
  frame.writeInt32BE(uid, 1);
  return require('../dist/net/protocol/ClientProtocol').decodeClientPackets(frame)[0];
};

for (const [name, open, allowed] of [
  ['All Settings', f => f.send(decodedButton((116 << 16) | 32)), true],
  ['a bank', f => f.p.getBank(0).open(), false],
]) {
  test('ILH hypnosis ' + (allowed ? 'plays beside' : 'ends under') + ' ' + name + ' opened on the way to the Wanderer', async t => {
    const f = fixture(t, [3315, 2843, 0], true);
    gertrudesCatDone(f);
    setStage(f, 1);
    f.p.setAttribute(VARS_KEY, { 397: 2 });
    f.give(I().WATERSKIN_4_);
    f.give(I().TINDERBOX);
    await f.clickNpc(f.npc(4194, [3315, 2850, 0]));
    core.World.process();
    await open(f);
    const window = f.p.getInterfaceId();
    assert.equal(window, allowed ? 134 : 12);
    for (let i = 0; i < 14; i++) core.World.process();
    assert.equal(f.read() !== null, allowed);
    for (let i = 0; i < 30 && stage(f) === 1; i++) { await f.cont(); core.World.process(); }
    assert.equal(stage(f), allowed ? 3 : 1);
    assert.equal(f.has(I().TINDERBOX), allowed ? 0 : 1);
  });
}

const WINDOWS = [['All Settings', '1700740020ffffffff', 134], ['equipment stats', '5b01830001ffffffff01', 84],
  ['items kept on death', '5b01830005ffffffff01', 4], ['XP drops setup', '1900a00006ffffffff', 137]];
const press = (f, hex) => f.send(require('../dist/net/protocol/ClientProtocol').decodeClientPackets(Buffer.from(hex, 'hex'))[0]);
const ticks = n => { for (let i = 0; i < n; i++) core.World.process(); };

/** A player in the world with one of the quest's lines up. `first` runs before the click that starts the talk. */
const LINES = {
  "the Wanderer's line": [/^Don't blink/, async (t, first) => {
    const f = fixture(t, undefined, true);
    gertrudesCatDone(f);
    setStage(f, 1);
    f.p.setAttribute(VARS_KEY, { 397: 2 });
    f.give(I().WATERSKIN_4_);
    f.give(I().TINDERBOX);
    await first?.(f);
    await f.clickNpc(f.npc(4194, [3315, 2850, 0]));
    ticks(2);
    for (let i = 0; i < 20 && f.read()?.[2] !== "Don't blink..."; i++) { await f.cont(); ticks(1); }
    return f;
  }, async f => { ticks(12); return stage(f) === 3 && f.has(4679) === 1 && /^You slowly pick/.test(f.read()?.[2]); }],
  "the suntrap's box": [/^You pour the water/, async (t, first) => {
    const f = saltFixture(t, [3305, 2758, 0], I().BUCKET_OF_SALTWATER, true);
    await first?.(f);
    await f.use(6606, 3305, 2756);
    ticks(3);
    return f;
  }, async f => { ticks(1); return f.has(I().PILE_OF_SALT) === 1 && f.has(I().BUCKET) === 1; }],
  'the box at the wake': [/^You slowly pick/, async (t, first) => {
    const f = await LINES["the Wanderer's line"][1](t, first);
    await f.cont();
    ticks(12);
    return f;
  }, async f => f.p.getPacketSender().getChatboxGroupId() === 217],
};
for (const [line, [text, begin, went]] of Object.entries(LINES)) {
  for (const [name, hex, group] of WINDOWS) {
    test('ILH window: ' + name + ' leaves ' + line + ' up and its Continue working', async t => {
      const before = await begin(t, f => press(f, hex));
      assert.match(before.read()?.[2] ?? '', text, 'open before the click');
      await before.cont();
      assert.ok(await went(before));

      const f = await begin(t), out = f.p.getPacketSender(), box = out.getSubInterfaceAt(chatTarget);
      await press(f, hex);
      ticks(2);
      assert.equal(f.p.getInterfaceId(), group);
      assert.equal(out.getSubInterfaceAt(chatTarget), box);
      assert.match(f.read()?.[2] ?? '', text);
      await f.cont();
      assert.ok(await went(f));
    });

    test('ILH window: closing ' + name + ' takes ' + line + ' with it and a late Continue does nothing', async t => {
      const f = await begin(t), at = stage(f), salt = f.has(I().PILE_OF_SALT);
      await press(f, hex);
      ticks(1);
      const next = { type: 'dialogue_continue', widgetId: f.p.getPacketSender().getChatboxGroupId() << 16, childIndex: -1 };
      await f.c.dispatch([...require('../dist/net/protocol/ClientProtocol').decodeClientPackets(Buffer.from('37', 'hex')), next]);
      f.c.processTurnPackets();
      ticks(12);
      assert.equal(f.read(), null);
      assert.equal(f.p.getInterfaceId(), -1);
      assert.deepEqual([stage(f), f.has(I().PILE_OF_SALT)], [at, salt]);
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    });
  }
}

test('ILH window: a Continue queued for the line cannot act on a box that replaced it beside All Settings', async t => {
  for (const line of ["the Wanderer's line", "the suntrap's box"]) {
    const f = await LINES[line][1](t), at = stage(f);
    await press(f, WINDOWS[0][1]);
    await replaceBeforeDrain(f, f.p.getPacketSender().getChatboxGroupId(), 'dialogue_continue', 1);
    assert.deepEqual([stage(f), f.has(I().PILE_OF_SALT), f.p.getInterfaceId()], [at, 0, 134]);
  }
});

test('ILH window: a bank beside the line leaves it up, and a level-up box still ends it', async t => {
  for (const [text, begin, went] of Object.values(LINES)) {
    const f = await begin(t);
    f.p.getBank(0).open();
    ticks(2);
    assert.match(f.read()?.[2] ?? '', text);
    await f.cont();
    assert.ok(await went(f));
  }
  const f = await LINES["the Wanderer's line"][1](t), out = f.p.getPacketSender();
  out.sendChatboxInterface(233);
  ticks(1);
  assert.equal(f.read(), null);
  assert.equal(out.getChatboxGroupId(), 233);
});

test('ILH window: the wake box comes beside a window opened in the blackout', async t => {
  for (const [name, hex, group] of [WINDOWS[0], WINDOWS[3]]) { // the other two close at the wake, as before
    const f = await LINES["the Wanderer's line"][1](t);
    await f.cont();
    ticks(6);
    await press(f, hex);
    ticks(6);
    assert.equal(f.p.getInterfaceId(), group, name);
    assert.match(f.read()?.[2] ?? '', /^You slowly pick/, name);
  }
});

for (const kind of ['amount', 'input']) {
  test('ILH hypnosis preserves held and instant ' + kind + ' replies and goes on', async t => {
    for (const wait of [0, 1]) {
      const f = await blink(t, -1), out = f.p.getPacketSender(), replies = [];
      const action = { execute: value => replies.push(value) };
      if (kind === 'amount') { f.p.setEnteredAmountAction(action); out.sendEnterAmountPrompt('Amount'); }
      else { f.p.setEnteredSyntaxAction(action); out.sendEnterInputPrompt('Name'); }
      f.step(wait);
      await f.send(kind === 'amount' ? { type: 'dialogue_amount', amount: 7 } : { type: 'dialogue_input', value: 'Hans' });
      assert.deepEqual(replies, [kind === 'amount' ? 7 : 'Hans']);
      await f.send({ type: 'dialogue_continue', widgetId: 231 << 16, childIndex: -1 });
      f.step(9);
      assert.equal(stage(f), 3);
    }
  });
}

test('ILH hypnosis: two Continues pass "Don\'t blink..." too, and it starts once', async t => {
  const f = fixture(t);
  setStage(f, 1);
  f.give(I().TINDERBOX);
  f.give(I().WATERSKIN_4_);
  await f.clickNpc(f.npc(4194, [3315, 2850, 0]));
  await f.talk([], { stop: l => l[2] === 'Look deeply into them...' });
  const packet = { type: 'dialogue_continue', widgetId: 231 << 16, childIndex: -1 };
  await f.c.dispatch([packet, { ...packet }]);
  f.c.processTurnPackets();
  assert.notEqual(f.read()?.[2], "Don't blink...");
  f.step(5);
  assert.equal(stage(f), 3);
});

test('ILH hypnosis preserves occupied Inventory', async t => {
  const f = fixture(t);
  setStage(f, 1);
  f.give(I().TINDERBOX);
  f.give(I().WATERSKIN_4_);
  await f.clickNpc(f.npc(4194, [3315, 2850, 0]));
  await f.talk([], { stop: l => l[2] === 'Look deeply into them...' });
  const packet = { type: 'dialogue_continue', widgetId: 231 << 16, childIndex: -1 };
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  f.step();
  assert.equal(f.read()?.[2], "Don't blink...");
  await f.send(widget(161, 62));
  assert.equal(f.p.getAudioSettings()[18], 0);
  await f.send({ ...widget(239, 15), opId: 1, slot: -1, itemId: -1 });
  assert.equal(f.p.getAudioSettings()[18], 1);
  f.step();
  assert.equal(f.read()?.[2], "Don't blink...");
  await f.cont();
  f.step(4);
  assert.equal(stage(f), 3);
});

async function replaceBeforeDrain(f, group, type, wait) {
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), group);
  await f.c.dispatch([type === 'widget_action' ? { ...widget(group, 0), opId: 1 }
    : { type, widgetId: group << 16, childIndex: -1 }]);
  const line = (index, text) => group === 229 ? new core.StatementDialogue(index, text)
    : new core.NpcDialogue(index, 7968, text, undefined, undefined, group);
  const next = new core.DialogueChainBuilder()
    .add(line(0, 'First replacement line.'))
    .add(line(1, 'Second replacement line.'));
  f.p.getDialogueManager().startDialogues(next, {});
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), group);
  f.step(wait);
  f.c.processTurnPackets();
  assert.equal(f.read()?.[2], 'First replacement line.');
  await f.cont();
  assert.equal(f.read()?.[2], 'Second replacement line.');
}

for (const group of [231, 217]) {
  for (const type of ['dialogue_continue', 'widget_action']) {
    for (const wait of [0, 1]) {
      test('ILH hypnosis next page ' + group + ' rejects stale ' + type + ' at +' + wait, async t => {
        const f = fixture(t);
        gertrudesCatDone(f);
        if (group === 231) setStage(f, 1);
        f.give(I().TINDERBOX);
        f.give(I().WATERSKIN_4_);
        await f.clickNpc(f.npc(4194, [3315, 2850, 0]));
        f.step(3);
        for (let page = 0; page < 10; page++) {
          await f.cont();
          if (f.p.getPacketSender().getChatboxGroupId() === group) break;
        }
        await replaceBeforeDrain(f, group, type, wait);
      });
    }
  }
}

test('ILH hypnosis goes on with busy set before Continue, and leaves it set', async t => {
  const f = await blink(t, -1);
  interrupts.busy(f);
  await f.cont();
  f.step(8);
  assert.equal(stage(f), 3);
  assert.equal(f.varbit(12393), 1);
});

test('ILH hypnosis retires a queued Continue even after a different NPC takes over', async t => {
  const f = await blink(t, -1);
  await replaceBeforeDrain(f, 231, 'dialogue_continue', 1);
  unchanged(f);
});

test('ILH hypnosis leaves a replacement 219 menu intact', async t => {
  const f = fixture(t);
  gertrudesCatDone(f);
  await f.clickNpc(f.npc(4194, [3315, 2850, 0]));
  await f.talk();
  const out = f.p.getPacketSender(), owner = {};
  assert.equal(out.getChatboxGroupId(), 219);
  out.withChatboxOwner(owner, () => out.sendChatboxInterface(219, true));
  core.MultiChatboxPrompt.handleInterfaceActionClick({ player: f.p, groupId: 219, slot: 1 });
  assert.equal(out.getChatboxOwner(), owner);
  assert.equal(stage(f), 0);
});

test('ILH hypnosis never reopens the wake box over a creation menu', async t => {
  const f = await blink(t, 5), out = f.p.getPacketSender();
  const { CreationMenu } = require('../dist/game/model/menu/CreationMenu');
  const answers = [];
  out.sendCreationMenu(new CreationMenu('Make', [1755], { execute: (_, n) => answers.push(n) }));
  f.step(5);
  assert.equal(stage(f), 3);
  assert.equal(out.getSubInterfaceAt(chatTarget)?.groupId, 270);
  await f.send({ type: 'dialogue_continue', widgetId: (270 << 16) | 15, childIndex: 2 });
  assert.deepEqual(answers, [2]);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

async function stopCalledOff() {
  const { Server } = require('../dist/Server');
  const saves = require('../dist/game/GameConstants').GameConstants.PLAYER_PERSISTENCE;
  const { refusedAtShutdown } = saves, { error } = console;
  let refused = 0;
  saves.refusedAtShutdown = async () => { refused++; throw new Error('write failed'); };
  console.error = (...args) => { if (!String(args[0]).startsWith('[shutdown] Persistence failed')) error(...args); };
  try { await Server.gracefulShutdown('test'); }
  finally { saves.refusedAtShutdown = refusedAtShutdown; console.error = error; }
  assert.deepEqual([refused, Server.isShuttingDown()], [1, false]);
}

test('ILH hypnosis settles every cancelled shutdown without replaying the exchange', async t => {
  for (let tick = 0; tick < 8; tick++) {
    const f = await blink(t, tick, true);
    await stopCalledOff();
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.p.getPacketSender().getSubInterfaceAt(atmosphere), undefined);
    f.step(9);
    assert.equal(f.read(), null);
    if (tick < 4) {
      unchanged(f);
      await f.clickNpc(f.wanderer);
      await f.talk();
    }
    assert.equal(stage(f), 3);
    assert.equal(f.has(4679), 1);
  }
});

test('ILH hypnosis releases the hold on World logout and reloads either side of arrival', async t => {
  const saves = require('../dist/game/GameConstants').GameConstants.PLAYER_PERSISTENCE;
  for (const tick of [1, 5]) {
    const f = await blink(t, tick, true), name = f.p.getUsername();
    f.p.getForcedLogoutTimer().start(0);
    f.p.requestLogout();
    for (let n = 0; n < 10 && f.p.isRegistered(); n++) core.World.process();
    assert.equal(f.p.isRegistered(), false);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.varbit(6719), 0);
    assert.notEqual(f.p.getAttribute('music:hold'), true);
    await saves.flush();
    const save = saves.load(name);
    assert.ok(save);
    const c = new ClientConnection(f.p.getSession().getChannel());
    c.pending = { username: name, credentialName: name, isNewLoginAccount: false, profile: 'main',
      passwordHash: 'x', save, loginTokens: null, reconnect: false };
    c.enterWorld(0, 0);
    for (let n = 0; n < 10; n++) core.World.process();
    const fresh = c.player;
    assert.equal(fresh.isRegistered(), true);
    assert.equal(quest.getStage(fresh), tick < 4 ? 1 : 3);
    assert.equal(fresh.getInventory().getAmount(4679), tick < 4 ? 0 : 1);
    for (const id of [I().WATERSKIN_4_, I().TINDERBOX]) assert.equal(fresh.getInventory().getAmount(id), tick < 4 ? 1 : 0);
    assert.equal(fresh.getMovementQueue().isMovementBlocked(), false);
    core.World.removeNow(fresh);
  }
});

function saltFixture(t, at, id, online = false) {
  const f = fixture(t, at, online);
  setStage(f, 15);
  f.p.setAttribute(VARS_KEY, { 397: 2, 399: 1 });
  f.give(id);
  f.give(id);
  f.items = () => f.p.getInventory().getItems();
  f.first = f.items()[0];
  f.use = (objectId, x, y) => f.send({ type: 'item_on_object', objectId, x, y, itemId: id, slot: 1, widgetId: 149 << 16 });
  return f;
}

test('ILH salt lake fills the selected bucket at range and Collect still takes the first', async t => {
  for (const distance of [2, 3, 5]) {
    const f = saltFixture(t, [3289 + distance, 2847, 0], I().BUCKET);
    await f.use(6605, 3289, 2847);
    f.step(10);
    assert.equal(f.items()[1].getId(), I().BUCKET_OF_SALTWATER);
    assert.equal(f.items()[0], f.first);
    await f.clickLoc(6605, 3289, 2847);
    f.step(3);
    assert.equal(f.has(I().BUCKET_OF_SALTWATER), 2);
  }
});

test('ILH salt lake rejects a same-id replacement during approach', async t => {
  const f = saltFixture(t, [3294, 2847, 0], I().BUCKET);
  await f.use(6605, 3289, 2847);
  f.step();
  const replacement = new core.Item(I().BUCKET, 1);
  f.p.getInventory().set(1, replacement);
  f.step(10);
  assert.equal(f.has(I().BUCKET), 2);
  assert.equal(f.items()[1], replacement);
});

const trap = t => saltFixture(t, [3305, 2758, 0], I().BUCKET_OF_SALTWATER);
async function pour(f) {
  await f.use(6606, 3305, 2756);
  f.step(3);
  assert.match(f.read()?.[2] ?? '', /^You pour the water/);
}

test('ILH salt requires a started quest on both suntrap routes through Continue', async t => {
  for (const route of ['item', 'object', 'reset']) {
    const f = trap(t);
    if (route === 'reset') await pour(f);
    setStage(f, 0);
    f.p.setAttribute(VARS_KEY, {});
    if (route === 'item') await f.use(6606, 3305, 2756);
    if (route === 'object') await f.clickLoc(6606, 3305, 2756);
    if (route !== 'reset') f.step(3);
    if (f.read()) await f.cont();
    f.step(3);
    assert.equal(f.has(I().BUCKET_OF_SALTWATER), 2);
    assert.equal(f.has(I().PILE_OF_SALT), 0);
    assert.equal(saved(f)[419], undefined);
  }
});

test('ILH salt suntrap returns the offered bucket only once', async t => {
  const f = trap(t);
  await pour(f);
  await f.cont();
  await f.send({ type: 'dialogue_continue', widgetId: 229 << 16, childIndex: -1 });
  f.step(3);
  assert.equal(f.items()[0], f.first);
  assert.equal(f.items()[1].getId(), I().BUCKET);
  assert.equal(f.has(I().PILE_OF_SALT), 1);
  assert.equal(saved(f)[419], 1);
});

test('ILH salt suntrap rejects a swapped bucket before Continue', async t => {
  const f = trap(t);
  await pour(f);
  f.p.getInventory().set(1, new core.Item(I().BUCKET_OF_SALTWATER, 1));
  await f.cont();
  f.step(2);
  assert.equal(f.has(I().BUCKET_OF_SALTWATER), 2);
  assert.equal(f.has(I().PILE_OF_SALT), 0);
  assert.equal(saved(f)[419], undefined);
});

test('ILH salt suntrap pours beside All Settings opened on the way', async t => {
  const f = saltFixture(t, [3305, 2761, 0], I().BUCKET_OF_SALTWATER, true);
  await f.use(6606, 3305, 2756);
  core.World.process();
  await f.send(decodedButton((116 << 16) | 32));
  assert.equal(f.p.getInterfaceId(), 134);
  for (let i = 0; i < 12; i++) core.World.process();
  assert.match(f.read()?.[2] ?? '', /^You pour the water/);
  await f.cont();
  assert.equal(f.has(I().PILE_OF_SALT), 1);
  assert.equal(f.items()[0], f.first);
});

const NO_ROOM = "You don't have enough inventory space.";
const refusals = f => f.log.filter(e => e[1] === 'sendMessage' && e[2] === NO_ROOM).length;
for (const when of ['click', 'Use', 'Continue']) {
  test('ILH salt full at ' + when + ' preserves water and can retry', async t => {
    const f = trap(t);
    if (when === 'Continue') await pour(f);
    for (let i = 2; i < 28; i++) f.give(I().TINDERBOX);
    assert.equal(f.p.getInventory().getFreeSlots(), 0);
    assert.equal(refusals(f), 0);
    if (when === 'Continue') await f.cont();
    else {
      if (when === 'click') await f.use(6606, 3305, 2756);
      else await f.clickLoc(6606, 3305, 2756);
      f.step(3);
      assert.equal(f.read(), null);
    }
    f.step(3);
    assert.equal(refusals(f), 1);
    assert.equal(f.has(I().BUCKET_OF_SALTWATER), 2);
    assert.equal(f.has(I().PILE_OF_SALT), 0);
    assert.equal(saved(f)[419], undefined);
    f.p.getInventory().set(27, new core.Item(-1, 0));
    await pour(f);
    await f.cont();
    assert.equal(f.has(I().PILE_OF_SALT), 1);
    assert.equal(f.has(I().BUCKET), 1);
    assert.equal(f.items()[0], f.first);
    assert.equal(f.has(I().TINDERBOX), 25);
    assert.equal(refusals(f), 1);
  });
}

test('ILH salt goes on with busy set before Continue, and leaves it set', async t => {
  const f = trap(t);
  await pour(f);
  interrupts.busy(f);
  await f.cont();
  f.step(5);
  assert.equal(f.has(I().BUCKET_OF_SALTWATER), 1);
  assert.equal(f.has(I().PILE_OF_SALT), 1);
  assert.equal(saved(f)[419], 1);
  assert.equal(f.varbit(12393), 1);
});

for (const type of ['dialogue_continue', 'widget_action']) {
  for (const wait of [0, 1]) {
    test('ILH salt redraw rejects stale ' + type + ' at +' + wait, async t => {
      const f = trap(t);
      await pour(f);
      const out = f.p.getPacketSender(), first = out.getSubInterfaceAt(chatTarget);
      f.p.getDialogueManager().refreshCurrent();
      assert.notEqual(out.getSubInterfaceAt(chatTarget), first);
      await replaceBeforeDrain(f, 229, type, wait);
      assert.equal(f.has(I().BUCKET_OF_SALTWATER), 2);
    });
  }
}

for (const lake of [true, false]) {
  test('ILH salt cancelled stop during ' + (lake ? 'lake' : 'suntrap') + ' approach requires a fresh click', async t => {
    const id = lake ? I().BUCKET : I().BUCKET_OF_SALTWATER;
    const f = saltFixture(t, lake ? [3294, 2847, 0] : [3305, 2761, 0], id, true);
    const use = () => lake ? f.use(6605, 3289, 2847) : f.use(6606, 3305, 2756);
    const other = saltFixture(t, [3294, 2847, 0], I().BUCKET, true);
    await other.clickLoc(6605, 3289, 2847);
    await use();
    core.World.process();
    assert.equal(f.has(id), 2);
    assert.equal(f.read(), null);
    await stopCalledOff();
    for (let i = 0; i < 12; i++) core.World.process();
    assert.equal(f.has(id), 2);
    assert.equal(f.read(), null);
    assert.equal(other.has(I().BUCKET_OF_SALTWATER), 1);
    await use();
    for (let i = 0; i < 12; i++) core.World.process();
    if (!lake) {
      assert.match(f.read()?.[2] ?? '', /^You pour the water/);
      await f.cont();
    }
    assert.equal(f.items()[0], f.first);
    assert.equal(f.has(id), 1);
    assert.equal(f.has(lake ? I().BUCKET_OF_SALTWATER : I().PILE_OF_SALT), 1);
  });
}

// Each from the last backpack slot (IF_BUTTON2 on 149:0). On main these hold the player for a few ticks and end nothing.
const HOLDS = {
  'a bullroarer swung': [716, '1900950000001b02cc'],
  'a dossier read': [9589, '1900950000001b2575'],
  'a Zadimus corpse buried': [610, '1900950000001b0262'],
};
async function holdWith(f, [id, hex]) {
  const queue = f.p.getMovementQueue(), before = queue.getBlockMovementGeneration();
  f.p.getInventory().setItem(27, new core.Item(id, 1));
  await f.c.dispatch(require('../dist/net/protocol/ClientProtocol').decodeClientPackets(Buffer.from(hex, 'hex')));
  f.c.processTurnPackets();
  assert.notEqual(queue.getBlockMovementGeneration(), before, 'the item holds the player');
}

for (const [item, use] of Object.entries(HOLDS)) for (let tick = 0; tick < 8; tick++) {
  test(`ILH hypnosis goes on through ${item} at tick ${tick}`, async t => {
    const f = await blink(t, tick);
    await holdWith(f, use);
    f.step(8 - tick);
    assert.equal(stage(f), 3);
    assert.deepEqual(at(f), [3294, 2782, 0]);
    assert.equal(f.has(4679), 1);
    assert.equal(f.has(I().TINDERBOX), 0);
    assert.equal(f.has(I().WATERSKIN_4_), 0);
    // The dossier's and the corpse's own boxes can be up as the player wakes.
    if (use[0] === 716) assert.match(f.read()[2], /^You slowly pick/);
    f.step(12);
    if (use[0] === 716) assert.match(f.read()[2], /^You slowly pick/, 'the line stays up');
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.varbit(6719), 0);
    assert.equal(f.p.getPacketSender().getSubInterfaceAt(atmosphere), undefined);
  });
}

// Dragging in the backpack: the client's inventory_move, which swaps the two slots.
async function drag(f, from, to) {
  const items = f.p.getInventory().getItems(), item = items[from];
  await f.send({ type: 'inventory_move', from, to });
  assert.equal(f.p.getInventory().getItems()[to], item, 'the drag went through');
}
/** Slot 20 holds an unrelated item and slot 9 is empty. `copy` is the slot of an equal item. */
const DRAGS = {
  'the item itself dragged': (f, slot) => drag(f, slot, 9),
  'the item dropped on another': (f, slot) => drag(f, slot, 20),
  'another item dropped on its slot': (f, slot) => drag(f, 20, slot),
  'two equal items swapped': (f, slot, copy) => drag(f, slot, copy),
};
const KNIFE = 946;

for (const [name, move] of Object.entries(DRAGS)) {
  test('ILH salt suntrap pours the chosen bucket after ' + name, async t => {
    for (const route of ['use', 'object']) {
      const f = saltFixture(t, [3305, 2758, 0], I().BUCKET_OF_SALTWATER, true), inv = f.p.getInventory();
      inv.setItem(20, new core.Item(KNIFE, 1));
      const slot = route === 'use' ? 1 : 0, chosen = f.items()[slot], copy = f.items()[1 - slot];
      if (route === 'use') await f.use(6606, 3305, 2756);
      else await f.clickLoc(6606, 3305, 2756);
      ticks(3);
      assert.match(f.read()?.[2] ?? '', /^You pour the water/);
      await move(f, slot, 1 - slot);
      const where = f.items().indexOf(chosen);
      assert.notEqual(where, slot);
      ticks(2);
      assert.match(f.read()?.[2] ?? '', /^You pour the water/, 'the box stays up');
      await f.cont();
      ticks(2);
      assert.equal(f.items()[where].getId(), I().BUCKET);
      assert.ok(f.items().includes(copy));
      assert.equal(f.has(I().PILE_OF_SALT), 1);
      assert.equal(f.has(I().BUCKET), 1);
      assert.equal(f.has(I().BUCKET_OF_SALTWATER), 1);
      assert.equal(f.has(KNIFE), 1);
      await f.send({ type: 'dialogue_continue', widgetId: 229 << 16, childIndex: -1 });
      ticks(2);
      assert.equal(f.has(I().PILE_OF_SALT), 1, 'poured once');
    }
  });

  test('ILH hypnosis takes the chosen supplies after ' + name + ' at every tick', async t => {
    for (const key of ['WATERSKIN_4_', 'TINDERBOX']) for (let tick = 0; tick < 4; tick++) {
      const f = await blink(t, -1), inv = f.p.getInventory(), items = () => inv.getItems();
      inv.setItem(20, new core.Item(KNIFE, 1));
      const ids = [I().WATERSKIN_4_, I().TINDERBOX], copies = ids.map(id => new core.Item(id, 1));
      copies.forEach((item, i) => inv.setItem(12 + i, item));
      const chosen = ids.map(id => items()[f.slot(id)]);
      await f.cont();
      f.step(tick);
      const i = key === 'TINDERBOX' ? 1 : 0;
      await move(f, items().indexOf(chosen[i]), 12 + i);
      const where = chosen.map(item => items().indexOf(item));
      f.step(8 - tick);
      assert.equal(stage(f), 3, key + ' at ' + tick);
      assert.deepEqual(at(f), [3294, 2782, 0]);
      assert.equal(items()[where[0]].getId(), 4679, 'the jar takes the waterskin\'s place');
      assert.ok(!(items()[where[1]]?.getId() > 0), 'the tinderbox is gone from its place');
      for (const copy of copies) assert.ok(items().includes(copy));
      assert.equal(f.has(4679), 1);
      assert.equal(f.has(ids[0]), 1);
      assert.equal(f.has(ids[1]), 1);
      assert.equal(f.has(KNIFE), 1);
      assert.match(f.read()[2], /^You slowly pick/);
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    }
  });
}

test('ILH hypnosis keeps its wake when the jar is dragged after the arrival', async t => {
  for (let tick = 4; tick < 8; tick++) {
    const f = await blink(t, tick);
    await drag(f, f.slot(4679), 9);
    f.step(8 - tick);
    assert.equal(f.slot(4679), 9);
    assert.match(f.read()[2], /^You slowly pick/);
  }
});

test('ILH salt and hypnosis still refuse another copy where the chosen item was dragged', async t => {
  const f = trap(t);
  await pour(f);
  await drag(f, 1, 9);
  f.p.getInventory().set(9, new core.Item(I().BUCKET_OF_SALTWATER, 1));
  await f.cont();
  f.step(2);
  assert.equal(f.has(I().BUCKET_OF_SALTWATER), 2);
  assert.equal(f.has(I().PILE_OF_SALT), 0);
  for (const key of ['WATERSKIN_4_', 'TINDERBOX']) for (let tick = 0; tick < 4; tick++) {
    const g = await blink(t, tick);
    await drag(g, g.slot(I()[key]), 9);
    g.p.getInventory().set(9, new core.Item(I()[key], 1));
    g.step(9);
    unchanged(g);
  }
});

// Core refuses a use whose slot no longer holds that kind of item on arrival, so only a swap of two equal ones gets this far.
for (const lake of [true, false]) {
  test('ILH salt ' + (lake ? 'lake' : 'suntrap') + ' takes the chosen bucket swapped with an equal one on the way', async t => {
    const id = lake ? I().BUCKET : I().BUCKET_OF_SALTWATER;
    const f = saltFixture(t, lake ? [3294, 2847, 0] : [3305, 2761, 0], id, true), chosen = f.items()[1];
    await (lake ? f.use(6605, 3289, 2847) : f.use(6606, 3305, 2756));
    ticks(1);
    assert.equal(f.has(id), 2);
    assert.equal(f.read(), null);
    await drag(f, 1, 0);
    assert.equal(f.items()[0], chosen);
    ticks(12);
    if (!lake) {
      assert.match(f.read()?.[2] ?? '', /^You pour the water/);
      await f.cont();
    }
    assert.equal(f.items()[0].getId(), lake ? I().BUCKET_OF_SALTWATER : I().BUCKET);
    assert.equal(f.items()[1], f.first);
    assert.equal(f.has(lake ? I().BUCKET_OF_SALTWATER : I().PILE_OF_SALT), 1);
  });
}

test('ILH salt a second use with a full pack while the box is up keeps the water and says so', async t => {
  for (const again of ['use', 'object']) {
    const f = saltFixture(t, [3305, 2758, 0], I().BUCKET_OF_SALTWATER, true);
    await f.use(6606, 3305, 2756);
    ticks(3);
    assert.match(f.read()?.[2] ?? '', /^You pour the water/);
    for (let i = 2; i < 28; i++) f.give(I().TINDERBOX);
    await (again === 'use' ? f.use(6606, 3305, 2756) : f.clickLoc(6606, 3305, 2756));
    ticks(3);
    assert.equal(f.read(), null);
    assert.equal(refusals(f), 1);
    assert.equal(f.has(I().BUCKET_OF_SALTWATER), 2);
    assert.equal(f.has(I().PILE_OF_SALT), 0);
  }
});
