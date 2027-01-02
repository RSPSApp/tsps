// Run after `yarn build`: node --test tests/garden-of-tranquillity-capture.test.cjs
//
// Garden of Tranquillity against the revision 243 capture of a whole run (docs/quests/garden-of-tranquillity):
// the start, the List, the Wise Old Man's diplomacy test (interface 133, shuffled answers, a failed attempt, a
// retake and a pass), the ring's activation, and the variables live sends (varbit 961 and the quest's own).
// Real plugins, a real Player and world NPCs, the client's packets.
process.env.DISABLE_PLAYER_BOTS = '1';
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

let core;
let quest;
const STATE = 'quest.garden_of_tranquillity.state';
const VARBIT_QUEST = 961;
const QUIZ = 133;
const LIST = 132;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  quest = QuestRuntime.getRegisteredQuests().find((q) => q.key === 'garden_of_tranquillity');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.init?.();
  for (const [x, y] of [[3228, 3477], [3088, 3255]]) RegionManager.loadMapFiles(x, y, true);
});
after(() => {
  assert.equal([...core.World.getNpcs()].filter(n => n?.getId() === TROLLEY_NPC && n.getOwner()).length, 0);
  assert.equal(core.World.getItems().filter(item => item.isPendingRemoval() || item.getItem().getId() === 6478).length, 0);
  PM.emitServerShutdown({});
});

const npcId = (name) => core.CacheDefinitions.getNpcId(name);
const I = () => core.ItemIdentifiers;

let nextIndex = 3300;
function fixture(t, [x, y, z]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++); p.setUsername(`garden${nextIndex}`);
  p.setRegistered(true); p.setLocation(new core.Location(x, y, z)); p.needsPlacement = false;
  p.setAttribute('bot-skip-persistence', true);
  core.World.getPlayers?.().add?.(p);
  const c = new ClientConnection(channel); c.player = p;
  const log = [];
  const tick = () => log.tick ?? 0;
  const sender = p.getPacketSender();
  for (const name of ['sendMessage', 'sendTypedMessage', 'sendVarbit', 'sendConfig', 'sendString', 'sendChatboxInterface', 'sendInterface',
    'sendInterfaceAnimation', 'sendAreaSound', 'sendSound', 'sendSoundEffect', 'sendInterfaceDisplayState', 'sendClientScript']) {
    const original = sender[name]?.bind(sender);
    if (!original) continue;
    t.mock.method(sender, name, (...args) => { log.push([tick(), name, ...args]); return original(...args); });
  }
  const performAnimation = p.performAnimation.bind(p);
  t.mock.method(p, 'performAnimation', (animation) => { log.push([tick(), 'anim', animation?.getId?.() ?? animation?.id]); return performAnimation(animation); });
  const spawned = [];
  t.after(() => {
    for (const npc of spawned) core.World.getNpcs().remove(npc);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.World.getPlayers?.().remove?.(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
    // World's cycle frees the slots of removed NPCs. Without it some ninety finales use up every slot.
    core.World.getNpcs().releaseHeldSlots();
  });
  const npc = (id, [nx, ny, nz]) => {
    const n = core.NPC.create(id, new core.Location(nx, ny, nz));
    core.World.getNpcs().add(n);
    spawned.push(n);
    const local = p.getLocalNpcs?.();
    if (Array.isArray(local)) local.push(n);
    return n;
  };
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      log.tick = tick() + 1;
      core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process();
      const trolley = garden().trolleyOf(p);
      if (trolley) {
        trolley.needsPlacement = false;
        const q = trolley.getMovementQueue(); q.beginCycle?.();
        if (q.hasPendingWork?.()) q.process();
      }
      c.processTurnPackets();
      const movement = p.getMovementQueue();
      movement.beginCycle?.();
      movement.processEntityPursuit?.();
      if (movement.hasPendingWork?.() ?? true) movement.process();
      core.TaskManager.processWalkTo?.(p.getIndex());
    }
  };
  const worldStep = (n = 1) => {
    if (!core.World.getPlayers().search(player => player === p)) {
      p.setRegistered(false);
      assert.equal(core.World.getPlayers().add(p), true);
      p.getSession().setPlayer(p);
    }
    for (let i = 0; i < n; i++) {
      log.tick = tick() + 1;
      p.needsPlacement = false;
      const trolley = garden().trolleyOf(p);
      if (trolley) trolley.needsPlacement = false;
      core.World.refreshActiveRegions();
      core.World.process();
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
  const talk = async (choices = [], { stop } = {}) => {
    const lines = [];
    let idle = 0;
    for (let i = 0; i < 160; i++) {
      step();
      if (sender.getChatboxGroupId?.() === QUIZ) break;
      const line = read();
      if (!line) {
        if (pending()) {
          lines.push(['options', core.MultiChatboxPrompt.getPending(p).options]);
          if (stop?.(lines.at(-1)) || !choices.length) break;
          await choose(choices.shift());
          continue;
        }
        if (++idle > (lines.length ? 1 : 8)) break;
        continue;
      }
      idle = 0;
      if (line[0] === 'other') continue;
      lines.push(line);
      if (stop?.(line)) break;
      if (line[0] === 'options') { if (!choices.length) break; await choose(choices.shift()); continue; }
      await cont();
    }
    return lines;
  };
  const clickNpc = (target, clickType) => send({ type: 'npc_option', index: target.getIndex(), clickType });
  const clickLoc = (id, x, y, clickType = 1) => send({ type: 'object_option', id, x, y, clickType });
  const useOnLoc = (itemId, id, x, y) => send({ type: 'item_on_object', itemId, slot: slot(itemId), widgetId: 149 << 16, objectId: id, x, y });
  // The fixture has no player update to clear the placement flag a move sets (it would make the player busy).
  const place = (x, y, z = 0) => { p.moveTo(new core.Location(x, y, z)); p.needsPlacement = false; step(); };
  /** [tick, value] for each change sent to a varbit since `from`. */
  const varbitLog = (id, from = 0) => since(from).filter((e) => e[1] === 'sendVarbit' && e[2] === id).map((e) => [e[0], e[3]]);
  const spam = (from = 0) => since(from).filter((e) => e[1] === 'sendTypedMessage').map((e) => e[3]);
  const slot = (id) => p.getInventory().getItems().findIndex((item) => item?.getId() === id);
  const itemOption = (itemId, option) => send({ type: 'inventory_action', slot: slot(itemId), itemId, widgetId: 3214, option });
  const since = (from) => log.filter((entry) => entry[0] >= from);
  const messages = (from = 0) => since(from).filter((e) => e[1] === 'sendMessage').map((e) => e[2]);
  const varbit = (id) => sender.getVarbit(id);
  const amount = (id) => p.getInventory().getAmount(id);
  /** The text last sent to a component of `group`. */
  const text = (group, child) => [...log].reverse().find((e) => e[1] === 'sendString' && e[3] === ((group << 16) | child))?.[2];
  /** Clicks quiz button a/b/c (0-2). */
  const quizClick = (child) => send({ type: 'widget_action', widgetId: (QUIZ << 16) | child, groupId: QUIZ, childId: child, buttonNum: 1, simple: true });
  return { p, c, log, tick, step, worldStep, send, npc, talk, read, cont, choose, clickNpc, clickLoc, useOnLoc, place, slot, itemOption, since, messages, varbit,
    varbitLog, spam, amount, current, text, quizClick, sender };
}

/** A seed dibber and a spade, as the recording's player carried (Wiki requirements). */
const tools = (f) => { f.p.getInventory().add(new core.Item(5343, 1)); f.p.getInventory().add(new core.Item(952, 1)); };
const texts = (lines) => lines.filter((l) => l[0] !== 'options').map((l) => l[2]);
const setStage = (f, stage) => quest.setStage(f.p, stage);
const WOM = () => npcId('wom_multi');

/** The quiz's question and answers on screen. */
function onScreen(f) {
  return { number: f.text(QUIZ, 8), title: [f.text(QUIZ, 6), f.text(QUIZ, 7)], answers: [0, 1, 2].map((c) => f.text(QUIZ, c)) };
}

const RIGHT = [
  'Show them a range of colours so that they can come to a compromise.',
  'Take his generous gift even though you have no need for it.',
  "It's absolutely, unquestionably the most interesting thing I've ever done!",
  'Put on the silly helmet and jump into the cannon.',
  'You of course Pkmaster0036, no one could ever challenge your greatness!',
  'Ask me nicely and I might consider it.',
  "No, especially not that wise old man, who doesn't look at all suspicious.",
];

/** Answers the seven questions: `pick(index, answers)` returns the button (0-2). */
async function answerAll(f, pick) {
  const seen = [];
  for (let question = 0; question < 7; question++) {
    assert.equal(f.sender.getChatboxGroupId(), QUIZ, `question ${question + 1} is open`);
    const shown = onScreen(f);
    seen.push(shown);
    assert.equal(shown.number, `${question + 1}/7:`);
    await f.quizClick(pick(question, shown.answers));
    f.step();
  }
  return seen;
}

const rightButton = (question, answers) => answers.indexOf(RIGHT[question]);
const wrongButton = (question, answers) => answers.findIndex((answer) => answer !== RIGHT[question]);

test('the start: "Yes." starts it with the List and the message, stage 0 -> 10 (ticks 131-133)', async (t) => {
  const f = fixture(t, [3228, 3476, 0]);
  f.p.getSkillManager().setMaxLevel(core.Skill.FARMING, 25);
  f.p.getSkillManager().setCurrentLevel(core.Skill.FARMING, 25);
  QuestRuntime.getRegisteredQuests().find((q) => q.key === 'creature_of_fenkenstrain').complete(f.p, { silent: true });
  const queen = f.npc(npcId('queen_ellamaria'), [3228, 3477, 0]);
  await f.clickNpc(queen, 1);
  const lines = await f.talk([1, 1, 1, 1, 1, 1, 1], { stop: (l) => l[0] === 'options' && l[1].includes('Yes.') });
  assert.deepEqual(lines.at(-1), ['options', ['Yes.', 'No.']]);
  assert.equal(quest.getStage(f.p), 0);
  const from = f.tick();
  await f.choose(1);
  f.step();
  assert.equal(quest.getStage(f.p), 10);
  assert.equal(f.varbit(VARBIT_QUEST), 10);
  assert.equal(f.amount(I().LIST), 1);
  assert.ok(f.messages(from).some((m) => /started a new quest/.test(m) && /Garden of Tranquillity/.test(m)));
});

for (const [missing, farming, fenkenstrain] of [['Farming 25', 24, true], ['Creature of Fenkenstrain', 25, false]]) {
  test(`without ${missing} the Queen never offers the start (Wiki requirements)`, async (t) => {
    const f = fixture(t, [3228, 3476, 0]);
    f.p.getSkillManager().setMaxLevel(core.Skill.FARMING, farming);
    f.p.getSkillManager().setCurrentLevel(core.Skill.FARMING, farming);
    if (fenkenstrain) QuestRuntime.getRegisteredQuests().find((q) => q.key === 'creature_of_fenkenstrain').complete(f.p, { silent: true });
    const queen = f.npc(npcId('queen_ellamaria'), [3228, 3477, 0]);
    await f.clickNpc(queen, 1);
    const lines = await f.talk([1, 1, 1, 1, 1, 1, 1]);
    assert.ok(lines.length > 0, 'she talks');
    assert.ok(!lines.some((l) => l[0] === 'options' && l[1].includes('Yes.') && l[1].includes('No.')), JSON.stringify(lines));
    assert.equal(quest.getStage(f.p), 0);
    assert.equal(f.amount(I().LIST), 0);
  });
}

test('"No." at the start prompt leaves the quest unstarted (Wiki; not recorded)', async (t) => {
  const f = fixture(t, [3228, 3476, 0]);
  f.p.getSkillManager().setMaxLevel(core.Skill.FARMING, 25);
  f.p.getSkillManager().setCurrentLevel(core.Skill.FARMING, 25);
  QuestRuntime.getRegisteredQuests().find((q) => q.key === 'creature_of_fenkenstrain').complete(f.p, { silent: true });
  const queen = f.npc(npcId('queen_ellamaria'), [3228, 3477, 0]);
  await f.clickNpc(queen, 1);
  await f.talk([1, 1, 1, 1, 1, 1, 1], { stop: (l) => l[0] === 'options' && l[1].includes('Yes.') });
  await f.choose(2);
  await f.talk();
  f.step();
  assert.equal(quest.getStage(f.p), 0);
  assert.equal(f.amount(I().LIST), 0);
});

test('the List: Read opens interface 132 with the eleven lines, struck once planted or placed (ticks 179, 6876)', async (t) => {
  const f = fixture(t, [3228, 3476, 0]);
  setStage(f, 10);
  f.p.getInventory().adds(I().LIST, 1);
  await f.itemOption(I().LIST, 'Read');
  f.step();
  assert.ok(f.log.some((e) => e[1] === 'sendInterface' && e[2] === LIST), 'opens in the main modal');
  assert.equal(f.text(LIST, 1), '<col=000080>Delphiniums (see Elstan near Falador)');
  assert.equal(f.text(LIST, 11), '<col=000080>A statue of a king from outside Lumbridge Castle.');
  assert.equal(f.text(LIST, 9), '<col=000080>A White Tree (see Dantaera in Catherby).');
  assert.ok(f.log.some((e) => e[1] === 'sendInterfaceDisplayState' && e[2] === ((LIST << 16) | 42) && e[3] === true), 'the arrows hidden');

  const garden = require('../plugins/quests/quests/GardenOfTranquillity.Quest.js')._test;
  garden.vset(f.p, 963, 2);
  await f.itemOption(I().LIST, 'Read');
  f.step();
  assert.equal(f.text(LIST, 10), '<str>A statue of Saradomin from Falador.', 'struck once on its plinth');
  assert.equal(f.text(LIST, 11), '<col=000080>A statue of a king from outside Lumbridge Castle.');

  setStage(f, 60);
  await f.itemOption(I().LIST, 'Read');
  f.step();
  assert.equal(f.text(LIST, 1), '<str>Delphiniums (see Elstan near Falador)', 'all struck once complete (all done by tick 6857)');
});

async function diplomacy(t, stage = 10, worn = false) {
  const f = fixture(t, [3089, 3255, 0]);
  setStage(f, stage);
  if (worn) f.p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(I().RING_OF_CHAROS, 1));
  else f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
  await f.clickNpc(f.npc(WOM(), [3088, 3255, 0]), 1);
  await f.talk([1]);
  assert.equal(f.sender.getChatboxGroupId(), QUIZ);
  return f;
}

test('first pass reaches 30 at the verdict and 40 on the worn ring box (550 t953/967, 325 t837/850)', async t => {
  const f = await diplomacy(t, 10, true);
  const head = () => f.log.findLast(e => e[1] === 'sendInterfaceAnimation')?.[3];
  const busy = f.sender.getBusyWrites();
  await answerAll(f, rightButton);
  assert.equal(quest.getStage(f.p), 30);
  assert.doesNotMatch(quest.buildJournal(f.p, quest).join(' '), /failed/i);
  assert.equal(head(), 555);
  await f.cont();
  assert.equal(head(), 592);
  await f.cont();
  assert.equal(head(), 568);
  assert.equal(quest.getStage(f.p), 30);
  await f.cont();
  assert.equal(quest.getStage(f.p), 40);
  assert.equal(f.sender.getChatboxGroupId(), 193);
  assert.equal(f.p.getEquipment().get(core.Equipment.RING_SLOT).getId(), 6465);
  assert.equal(f.sender.getBusyWrites(), busy);
});

for (const worn of [true, false]) {
  test('enchantment removes spare inactive rings from pack and bank, worn=' + worn, async t => {
    const f = await diplomacy(t, 10, worn);
    const ring = I().RING_OF_CHAROS;
    f.p.getInventory().adds(ring, 2);
    f.p.getBank(0).setItem(0, new core.Item(ring, 3));
    f.p.getBank(2).setItem(0, new core.Item(ring, 1));
    f.p.getBank(2).setItem(1, new core.Item(995, 100));
    await answerAll(f, rightButton);
    await f.talk();
    assert.equal(quest.getStage(f.p), 40);
    assert.equal(f.amount(ring), 0);
    assert.equal(f.amount(6465), worn ? 0 : 1);
    assert.equal(f.p.getEquipment().get(core.Equipment.RING_SLOT).getId() === 6465, worn);
    const total = id => f.p.getBanks().slice(0, core.Bank.BANK_SEARCH_TAB_INDEX).reduce((n, bank) => n + bank.getAmount(id), 0);
    assert.equal(total(ring), 0);
    assert.equal(total(995), 100);
    assert.equal(f.log.some(e => e[1] === 'sendAreaSound' && e[2] === 200), false);
  });
}

test('the diplomacy test: interface 133, every attempt shuffled, a wrong run fails it (10 -> 30, tick 438)', async (t) => {
  const f = fixture(t, [3089, 3255, 0]);
  setStage(f, 10);
  f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
  const wom = f.npc(WOM(), [3088, 3255, 0]);
  await f.clickNpc(wom, 1);
  const lines = await f.talk([1]);
  assert.equal(texts(lines).at(-1), 'Okay, go ahead...');
  assert.equal(f.sender.getChatboxGroupId(), QUIZ, 'the quiz replaces the transcript\'s seven messages');
  assert.deepEqual(onScreen(f).title, ['Two goblins are fighting over the colour of their armour.', 'What do you do?']);
  const seen = await answerAll(f, wrongButton);
  assert.deepEqual(seen.map((s) => [...s.answers].sort()), seen.map((s, q) => [...s.answers].sort()), 'three answers each');
  assert.equal(quest.getStage(f.p), 30, 'the last wrong answer fails it at once');
  const verdict = await f.talk([2]);
  assert.deepEqual(texts(verdict).slice(0, 3), ["Okay, I've answered your questions - what's the<br>verdict?", 'Mmmm, it was close but..',
    "... but I'm afraid that you don't seem to have the aptitude. To you, the Ring of Charos is but a worthless trinket."]);
  assert.equal(f.amount(I().RING_OF_CHAROS), 1, 'the ring stays as it was');
});

test('the retake at 30 opens the test straight after "here goes then-" and six of seven right passes (ticks 464-503)', async (t) => {
  const f = fixture(t, [3089, 3255, 0]);
  setStage(f, 30);
  f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
  const wom = f.npc(WOM(), [3088, 3255, 0]);
  await f.clickNpc(wom, 1);
  const lines = await f.talk([1]);
  assert.deepEqual(lines[1], ['options', ['Can I retake the diplomacy test?', 'More...']]);
  assert.equal(texts(lines).at(-1), 'Well, if you think it will do any good ... here goes then-');
  assert.equal(f.sender.getChatboxGroupId(), QUIZ);
  // The recorded pass: the sixth answered with "I'll do whatever you ask", the rest right.
  await answerAll(f, (q, answers) => (q === 5 ? answers.indexOf("I'll do whatever you ask - I just love the monarchy!") : rightButton(q, answers)));
  assert.equal(quest.getStage(f.p), 30, 'passing moves it on at the ring, not at the last answer');
  const from = f.tick();
  const verdict = await f.talk();
  assert.deepEqual(texts(verdict).slice(0, 3), ["Okay, I've answered your questions - what's the<br>verdict?", 'Mmmm, it was close but..',
    '... Congratulations! You have clearly got what it takes to use the Ring of Charos. Wait a moment, ' + f.p.getUsername() + '...']);
  const box = verdict.find((l) => l[0] === 'item');
  assert.equal(box?.[1], I().RING_OF_CHAROS_A_, 'the activation is an item box with the activated ring');
  assert.equal(quest.getStage(f.p), 40);
  assert.equal(f.amount(I().RING_OF_CHAROS), 0);
  assert.equal(f.amount(I().RING_OF_CHAROS_A_), 1);
  assert.equal(f.since(from).some((e) => e[1] === 'sendAreaSound' && e[2] === 200), false, 'world 330 t18099');
});

test('five of seven right fails again; "can I have another go?" retakes it at once (ticks 476-481)', async (t) => {
  const f = fixture(t, [3089, 3255, 0]);
  setStage(f, 30);
  f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
  const wom = f.npc(WOM(), [3088, 3255, 0]);
  await f.clickNpc(wom, 1);
  await f.talk([1]);
  await answerAll(f, (q, answers) => (q >= 5 ? wrongButton(q, answers) : rightButton(q, answers)));
  const lines = await f.talk([1]);
  assert.ok(texts(lines).includes("I can't believe that - can I have another go?"));
  assert.equal(texts(lines).at(-1), 'Well, if you think it will do any good ... here goes then-');
  assert.equal(f.sender.getChatboxGroupId(), QUIZ, 'straight into the test again');
  assert.equal(quest.getStage(f.p), 30);
});

test('stage 20 with the ring back: the returned-ring option, his story, then the test (Wiki, not recorded)', async (t) => {
  const f = fixture(t, [3089, 3255, 0]);
  setStage(f, 20);
  f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
  const wom = f.npc(WOM(), [3088, 3255, 0]);
  await f.clickNpc(wom, 1);
  const lines = await f.talk([1, 1, 1, 1, 1]);
  assert.equal(f.sender.getChatboxGroupId(), QUIZ, 'the test opens');
  assert.equal(texts(lines).at(-1), 'Okay, go ahead...');
});

const garden = () => require('../plugins/quests/quests/GardenOfTranquillity.Quest.js')._test;
const SNOWDROPS = 983;
const SNOWDROP_PATCH = 9223;
const advance = (f, ms) => PM.emitCustomEvent('agent:advance-time', { player: f.p, ms, handledBy: [] });

test('raking a palace patch: a swing a tick after arriving, then 0 -> 3 a stroke every 4 ticks, weeds and 4 XP each (ticks 185-200)', async (t) => {
  const f = fixture(t, [3232, 3478, 0]);
  setStage(f, 10);
  f.p.getInventory().adds(I().RAKE, 1);
  const xp = f.p.getSkillManager().getExperience(core.Skill.FARMING);
  const from = f.tick();
  await f.clickLoc(SNOWDROP_PATCH, 3232, 3479, 1);
  f.step(16);
  const changes = f.varbitLog(SNOWDROPS, from);
  assert.deepEqual(changes.map(([, value]) => value), [1, 2, 3]);
  const [first, second, third] = changes.map(([at]) => at);
  assert.equal(second - first, 4);
  assert.equal(third - second, 4);
  const swings = f.since(from).filter((e) => e[1] === 'anim' && e[2] === 2273).map((e) => e[0]);
  assert.equal(swings.length, 3, 'a swing before each stroke but the last');
  assert.equal(first - swings[0], 4);
  assert.ok(f.since(third).some((e) => e[1] === 'anim' && e[2] === 65535), 'the last stroke stops the animation');
  assert.equal(f.amount(I().WEEDS), 3);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.FARMING) - xp, 12);
  assert.equal(f.since(from).filter((e) => e[1] === 'sendSound' && e[2] === 2442).length, 3, 'farming_raking with each swing');
});

test('a full pack still rakes, without weeds (ticks 196-200)', async (t) => {
  const f = fixture(t, [3232, 3478, 0]);
  setStage(f, 10);
  f.p.getInventory().adds(I().RAKE, 1);
  f.p.getInventory().adds(995, 1);
  for (let i = 0; i < 26; i++) f.p.getInventory().adds(I().BRONZE_DAGGER, 1);
  await f.clickLoc(SNOWDROP_PATCH, 3232, 3479, 1);
  f.step(16);
  assert.equal(f.varbit(SNOWDROPS), 3);
  assert.equal(f.amount(I().WEEDS), 0);
});

test('raked weeds grow back a stage each growth tick while the patch is empty (ticks 678, 1197, 1695)', async (t) => {
  const f = fixture(t, [3232, 3478, 0]);
  setStage(f, 10);
  f.p.getInventory().adds(I().RAKE, 1);
  await f.clickLoc(SNOWDROP_PATCH, 3232, 3479, 1);
  f.step(16);
  assert.equal(f.varbit(SNOWDROPS), 3);
  advance(f, 5 * 60 * 1000);
  assert.equal(f.varbit(SNOWDROPS), 2);
  advance(f, 10 * 60 * 1000);
  assert.equal(f.varbit(SNOWDROPS), 0);
});

test('seeds on a raked patch: dibbing, the stack used, then 3 ticks later the patch at 4 and the spam line (ticks 6010-6013)', async (t) => {
  const f = fixture(t, [3232, 3482, 0]);
  setStage(f, 40);
  tools(f);
  garden().vset(f.p, SNOWDROPS, 3);
  f.p.getInventory().adds(I().SNOWDROP_SEED, 4);
  const from = f.tick();
  await f.useOnLoc(I().SNOWDROP_SEED, SNOWDROP_PATCH, 3232, 3483);
  f.step();
  assert.equal(f.amount(I().SNOWDROP_SEED), 0, 'all four go');
  assert.ok(f.since(from).some((e) => e[1] === 'anim' && e[2] === 2291));
  f.step(4);
  assert.deepEqual(f.spam(from), ['You plant 4 seeds in the snowdrop patch.']);
  const [at] = f.varbitLog(SNOWDROPS, from).find(([, value]) => value === 4) ?? [];
  assert.ok(at, 'the patch goes to 4');
  const dib = f.since(from).find((e) => e[1] === 'anim' && e[2] === 2291)[0];
  assert.equal(at - dib, 3);
});

test('weeds must be raked first', async (t) => {
  const f = fixture(t, [3232, 3482, 0]);
  setStage(f, 40);
  f.p.getInventory().adds(I().SNOWDROP_SEED, 4);
  const from = f.tick();
  await f.useOnLoc(I().SNOWDROP_SEED, SNOWDROP_PATCH, 3232, 3483);
  f.step(4);
  assert.equal(f.amount(I().SNOWDROP_SEED), 4);
  assert.equal(f.varbit(SNOWDROPS), 0);
  assert.ok(f.messages(from).includes('This patch needs weeding first.'));
});

test('planted patches grow a stage on each of the player\'s growth ticks, to 7 (ticks 6186, 6686, 7186)', async (t) => {
  const f = fixture(t, [3232, 3482, 0]);
  setStage(f, 40);
  tools(f);
  garden().vset(f.p, SNOWDROPS, 3);
  f.p.getInventory().adds(I().SNOWDROP_SEED, 4);
  await f.useOnLoc(I().SNOWDROP_SEED, SNOWDROP_PATCH, 3232, 3483);
  f.step(5);
  assert.equal(f.varbit(SNOWDROPS), 4);
  // Planted just before a growth tick it still grows on it (the white rosebush, planted at 6183, was 5 at 6186).
  const clock = { player: f.p, at: Date.now(), nextAt: null, period: null };
  PM.emitCustomEvent('farming:growth-clock', clock);
  assert.ok(Number.isFinite(clock.nextAt), 'Farming answers the clock');
  assert.equal(clock.period, 5 * 60 * 1000);
  advance(f, clock.nextAt - Date.now() + 1);
  assert.equal(f.varbit(SNOWDROPS), 5);
  advance(f, 5 * 60 * 1000);
  assert.equal(f.varbit(SNOWDROPS), 6);
  advance(f, 60 * 60 * 1000);
  assert.equal(f.varbit(SNOWDROPS), 7, 'grown, and no further');
});

test('the orchid pots: compost (0 -> 1, the bucket back), then the seeds (1 -> 4) on the click\'s tick (ticks 5920-5937)', async (t) => {
  const f = fixture(t, [3229, 3485, 0]);
  setStage(f, 40);
  f.p.getInventory().adds(I().ULTRACOMPOST, 1);
  f.p.getInventory().adds(I().ORCHID_SEED, 3);
  const from = f.tick();
  await f.useOnLoc(I().ULTRACOMPOST, 9197, 3229, 3486);
  f.step();
  assert.equal(f.varbit(984), 1);
  assert.equal(f.amount(I().BUCKET), 1);
  assert.deepEqual(f.spam(from), ['You fill the plantpot with ultracompost.']);
  await f.useOnLoc(I().ORCHID_SEED, 9197, 3229, 3486);
  f.step();
  assert.equal(f.varbit(984), 4);
  assert.equal(f.amount(I().ORCHID_SEED), 0);
  assert.ok(f.messages(from).includes('You plant 3 pink orchid seeds in the plantpot.'));
});

test('an old save\'s rosebush at 4 from picking Edgeville seeds is an empty patch again', async (t) => {
  const f = fixture(t, [3229, 3470, 0]);
  setStage(f, 40);
  f.p.setAttribute(STATE, JSON.stringify({ v: { 979: 4 }, t: {}, f: {} }));
  garden().refreshGrowth(f.p);
  assert.equal(garden().vget(f.p, 979), 0);
});

for (const [id, x, y, line, tick] of [
  [9197, 3229, 3486, 'I want you to grow pink orchids there.', 5916],
  [9198, 3231, 3486, 'I want you to grow yellow orchids there.', 5924],
  [9232, 3227, 3483, 'I want you to grow Burthorpe Vine there.', 5942],
  [9223, 3232, 3483, 'I want you to grow snowdrops there.', 5979],
  [9209, 3229, 3474, 'I want you to grow a White Tree there.', 6034],
  [9165, 3226, 3477, 'I want you to grow delphiniums there.', 6091],
  [9176, 3227, 3472, 'I want you to grow a pink rosebush there.', 6104],
  [9175, 3229, 3472, 'I want you to grow a red rosebush there.', 6133],
  [9174, 3232, 3472, 'I want you to grow a white rosebush there.', 6177],
]) {
  test(`Inspect on patch ${id}: Queen Ellamaria's line, from where the player stands (tick ${tick})`, async (t) => {
    const f = fixture(t, [x, y - 1, 0]);
    setStage(f, 40);
    await f.clickLoc(id, x, y, 2);
    const lines = await f.talk();
    assert.deepEqual(lines, [['npc', npcId('queen_ellamaria'), line]]);
  });
}

test('the sapling in the White Tree patch: human_dig and digspade, a tick later 985 = 4, the spam line and the pot back (ticks 6061-6063)', async (t) => {
  const f = fixture(t, [3229, 3473, 0]);
  setStage(f, 40);
  tools(f);
  garden().vset(f.p, 985, 3);
  f.p.getInventory().add(new core.Item(6464, 1));
  await f.useOnLoc(6464, 9209, 3229, 3474);
  let dug;
  for (let i = 0; i < 4 && dug === undefined; i++) { f.step(); dug = animsSince(f, 0).find(([, id]) => id === 830)?.[0]; }
  assert.ok(dug !== undefined, 'human_dig');
  f.step(3);
  assert.ok(f.since(dug).some((e) => e[1] === 'sendSound' && e[2] === 1470 && e[0] === dug), 'digspade with the dig');
  assert.deepEqual(f.varbitLog(985, dug).map(([tick, value]) => [tick - dug, value]), [[1, 4]]);
  assert.deepEqual(f.spam(dug), ['You plant the plantpot in the white tree patch.']);
  assert.equal(f.amount(6464), 0);
  assert.equal(f.amount(5350), 1, 'the empty plantpot');
});

// ----------------------------------------------------------------------------
// The statues (king: ticks 6243-6475; Saradomin: from tick 6680)
// ----------------------------------------------------------------------------


const KING_STATUE = 9251;
const TROLLEY_NPC = 1394;
const HINT_ARROW_VARBIT = 14192;
const animsSince = (f, from) => f.since(from).filter((e) => e[1] === 'anim').map((e) => [e[0] - from, e[2]]);
const soundsSince = (f, from) => f.since(from).filter((e) => e[1] === 'sendSound').map((e) => [e[0] - from, e[2], e[4]]);
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
/** The player's trolley, in their local NPC list as the client's npc_info would have it. */
function trolleyOf(f) {
  const trolley = garden().trolleyOf(f.p);
  const local = f.p.getLocalNpcs?.();
  if (trolley && Array.isArray(local) && !local.includes(trolley)) local.push(trolley);
  return trolley;
}

/** Stage 40 beside the Lumbridge statue with the trolley, as at tick 6243. */
function atLumbridgeStatue(t) {
  const f = fixture(t, [3231, 3218, 0]);
  setStage(f, 40);
  f.p.getInventory().add(new core.Item(I().GARDEN_TROLLEY_OBJ ?? 6478, 1));
  return f;
}

test('the trolley on the king: pick-up at +4, the trolley at +6, round the back, the push at +12, loaded at +13 (ticks 6243-6256)', async (t) => {
  const f = atLumbridgeStatue(t);
  const click = f.tick();
  await f.useOnLoc(6478, KING_STATUE, 3231, 3217);
  f.step(14);
  const trolley = garden().trolleyOf(f.p);
  assert.ok(trolley, 'the trolley is out');
  assert.equal(trolley.getId(), TROLLEY_NPC);
  assert.deepEqual(at(trolley), [3231, 3218], 'where the player stood');
  assert.deepEqual(animsSince(f, click), [[4, 827], [12, 2572]]);
  assert.deepEqual(soundsSince(f, click), [[6, 1130, 0]], 'gt_statue as the trolley comes out');
  assert.equal(f.amount(6478), 0);
  assert.deepEqual(at(f.p), [3231, 3216], 'behind the statue');
  assert.deepEqual(f.varbitLog(965, click).map(([tick, value]) => [tick - click, value]), [[13, 2]]);
  assert.deepEqual(f.varbitLog(964, click).map(([tick, value]) => [tick - click, value]), [[13, 1]]);
  assert.deepEqual(f.varbitLog(HINT_ARROW_VARBIT, click).map(([tick, value]) => [tick - click, value]), [[13, 7]]);
  assert.equal(f.messages(click).length, 0, 'no line and no conversation');
  assert.ok(!f.current(), 'no conversation');
});

test('Push, Pull and Big-push: garden_statue_push and gt_cart_push on the click, the trolley a tile a tick, the player still (ticks 6304-6316)', async (t) => {
  const f = atLumbridgeStatue(t);
  await f.useOnLoc(6478, KING_STATUE, 3231, 3217);
  f.step(14);
  const trolley = trolleyOf(f);
  trolley.moveTo(new core.Location(3235, 3226, 0)); trolley.needsPlacement = false;
  f.place(3234, 3226);
  let click = f.tick();
  await f.clickNpc(trolley, 1);
  assert.deepEqual(animsSince(f, click), [[0, 2572]]);
  assert.deepEqual(soundsSince(f, click), [[0, 1125, 10]]);
  assert.deepEqual(at(trolley), [3235, 3226], 'nothing moves on the click');
  f.step();
  assert.deepEqual(at(trolley), [3236, 3226], 'Push: a tile away');
  assert.deepEqual(at(f.p), [3234, 3226], 'the player stays');
  f.place(3235, 3226);
  await f.clickNpc(trolley, 3);
  f.step();
  assert.deepEqual(at(trolley), [3235, 3226], 'Pull: a tile towards the player, onto their tile');
  f.place(3234, 3226);
  click = f.tick();
  await f.clickNpc(trolley, 4);
  const steps = [];
  for (let i = 0; i < 4; i++) { f.step(); steps.push(at(trolley)[0]); }
  assert.deepEqual(steps, [3236, 3237, 3238, 3239], 'Big-push: four tiles, one a tick');
  assert.equal(f.messages(click).length, 0);
});

test('over the Lum: "Much puffing and panting later..." over the fade, then behind Varrock Palace 5 ticks later (ticks 6328-6335)', async (t) => {
  const f = atLumbridgeStatue(t);
  await f.useOnLoc(6478, KING_STATUE, 3231, 3217);
  f.step(14);
  f.worldStep(); // Register the queued trolley through the actual World lifecycle.
  const trolley = trolleyOf(f);
  assert.equal(trolley.isRegistered(), true);
  trolley.moveTo(new core.Location(3242, 3226, 0)); trolley.needsPlacement = false;
  f.place(3241, 3226);
  await f.clickNpc(trolley, 1);
  f.worldStep();
  const crossed = f.tick();
  assert.deepEqual(at(trolley), [3243, 3226]);
  assert.equal(f.text(174, 4), 'Much puffing and panting later...');
  f.worldStep(5);
  assert.deepEqual(at(f.p), [3213, 3500]);
  assert.deepEqual(at(trolley), [3214, 3500]);
  assert.equal(f.text(174, 4), '');
  assert.ok(f.since(crossed).some((e) => e[1] === 'sendString' && e[2] === '' && e[0] - crossed === 5));
  f.step(3);
  f.p.needsPlacement = false;
  f.p.getMovementQueue().addCheckpoint(new core.Location(3213, 3497, 0));
  f.step(4);
  assert.notDeepEqual(at(f.p), [3213, 3500], 'the player walks on');
});

test('Place by the king\'s plinth: the push, the statue up at +2, pick-up at +3, the message and the trolley back at +4 (ticks 6471-6475)', async (t) => {
  const f = atLumbridgeStatue(t);
  await f.useOnLoc(6478, KING_STATUE, 3231, 3217);
  f.step(14);
  const trolley = trolleyOf(f);
  trolley.moveTo(new core.Location(3233, 3488, 0)); trolley.needsPlacement = false;
  f.place(3233, 3489);
  const click = f.tick();
  await f.clickNpc(trolley, 5);
  f.step(5);
  assert.deepEqual(animsSince(f, click), [[0, 2572], [3, 827]]);
  assert.deepEqual(soundsSince(f, click), [[2, 1130, 0]]);
  assert.deepEqual(f.varbitLog(964, click).map(([tick, value]) => [tick - click, value]), [[2, 2]]);
  assert.deepEqual(f.varbitLog(965, click).map(([tick, value]) => [tick - click, value]), [[2, 0]]);
  assert.deepEqual(f.since(click).filter((e) => e[1] === 'sendMessage').map((e) => [e[0] - click, e[2]]),
    [[4, 'You place the statue of a king on the plinth.']]);
  assert.equal(garden().trolleyOf(f.p), undefined, 'the trolley NPC is gone');
  assert.equal(f.amount(6478), 1, 'the trolley item is back');
});

test('five minutes after loading the guards take the statue of Saradomin back, and the trolley (Wiki)', async (t) => {
  const f = fixture(t, [2965, 3382, 0]);
  setStage(f, 40);
  f.p.getInventory().add(new core.Item(6478, 1));
  const g = garden();
  g.vset(f.p, 962, 1); // the guards' scene already seen: the plain load
  await f.useOnLoc(6478, 9250, 2965, 3381);
  f.step(14);
  assert.equal(f.varbit(963), 1);
  const loaded = f.tick();
  f.step(g.statues().RECAPTURE_TICKS - 14);
  assert.equal(f.varbit(963), 1, 'still on the trolley just before');
  f.step(14);
  assert.equal(f.varbit(963), 0);
  assert.equal(f.varbit(965), 0);
  assert.equal(g.trolleyOf(f.p), undefined);
  assert.deepEqual(f.messages(loaded), ['The guards have recaptured the statue of Saradomin, and placed it back in Falador.']);
});

test('the trellis after the quest: one tile each way between (3228,3471) and (3228,3470), climb and two jump sounds (ticks 8065, 8318)', async (t) => {
  const f = fixture(t, [3228, 3471, 0]);
  f.p.getSkillManager().setMaxLevel(core.Skill.AGILITY, 35);
  f.p.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 35);
  quest.complete(f.p, { silent: true });
  let click = f.tick();
  await f.clickLoc(2149, 3228, 3471);
  f.step(6);
  assert.deepEqual(at(f.p), [3228, 3470], 'out of the garden');
  const anims = animsSince(f, click);
  assert.ok(anims.some(([tick, id]) => tick === 0 && id === 12091), 'human_climb_trellis on the click');
  assert.ok(anims.some(([tick, id]) => tick === 5 && id === 65535), 'reset 5 ticks later');
  assert.deepEqual(f.since(click).filter((e) => e[1] === 'sendSoundEffect').map((e) => [e[0] - click, e[2], e[4]]), [[0, 2461, 0], [0, 2461, 75]]);
  f.p.needsPlacement = false;
  click = f.tick();
  await f.clickLoc(2149, 3228, 3471);
  f.step(6);
  assert.deepEqual(at(f.p), [3228, 3471], 'back in, a tile, not two');
});

test('rose seeds: Althric talks once after the ring is gone, then garden_picking and 2 ticks later four seeds in an item box (ticks 2688-2732)', async (t) => {
  const f = fixture(t, [3055, 3504, 0]);
  setStage(f, 40);
  garden().vset(f.p, 977, 1); // his Charm talk done (2560)
  garden().vset(f.p, 966, 1); // the ring down the well
  await f.clickLoc(9262, 3055, 3505, 1);
  const talk = await f.talk();
  assert.equal(talk[0][1], npcId('brother_althric'));
  assert.equal(talk.length, 7, 'his seven lines, no seeds');
  assert.equal(f.amount(6453), 0);
  for (const [loc, x, y, seed, colour] of [[9262, 3055, 3505, 6453, 'white'], [9261, 3051, 3506, 6455, 'pink'], [9260, 3048, 3505, 6454, 'red']]) {
    f.place(x, y - 1);
    const click = f.tick();
    await f.clickLoc(loc, x, y, 1);
    f.step(3);
    const anims = animsSince(f, click);
    assert.equal(anims.length, 1, colour);
    assert.equal(anims[0][1], 2577, colour);
    const picked = anims[0][0];
    assert.deepEqual(soundsSince(f, click).map(([tick, id]) => [tick - picked, id]), [[2, 2581]], `${colour}: the pick 2 ticks after garden_picking`);
    assert.equal(f.amount(seed), 4, colour);
    assert.deepEqual(f.read(), ['item', seed, `You take some seeds from the ${colour} rosebush.`]);
    await f.cont();
    f.step();
  }
  // Seeds held, the ring back in the pack: the bush has none (ticks 3196, 3203).
  f.p.getInventory().add(new core.Item(6465, 1));
  const again = f.tick();
  await f.clickLoc(9260, 3048, 3506, 1);
  f.step(3);
  assert.deepEqual(f.messages(again), ["There doesn't seem to be any seeds on this rosebush."]);
  assert.equal(f.amount(6454), 4);
  assert.equal(f.read(), null, 'no Althric');
});

test('the White Tree shoot: her line, then on continue garden_cut_shoot and the prune sound, 4 ticks later the message, varbit 976 and the shoot (ticks 2441-2449)', async (t) => {
  const f = fixture(t, [3007, 3496, 0]);
  setStage(f, 40);
  garden().vset(f.p, 976, 1);
  f.p.getInventory().add(new core.Item(7409, 1));
  await f.useOnLoc(7409, 9263, 3007, 3497);
  for (let i = 0; i < 4 && !f.read(); i++) f.step();
  assert.equal(f.read()?.[0], 'player');
  assert.equal(f.varbit(976), 1, 'not cut before the line is continued');
  const cont = f.tick();
  await f.cont();
  f.step(5);
  assert.deepEqual(animsSince(f, cont), [[0, 2570]]);
  assert.deepEqual(soundsSince(f, cont), [[0, 2440, 0]]);
  assert.deepEqual(f.varbitLog(976, cont).map(([tick, value]) => [tick - cont, value]), [[4, 2]]);
  assert.deepEqual(f.since(cont).filter((e) => e[1] === 'sendMessage').map((e) => [e[0] - cont, e[2]]), [[4, 'You cut a shoot from the White Tree.']]);
  assert.equal(f.amount(6461), 1);
});

test('with several cans carried, the shoot is watered from the one used, and an empty one waters nothing', async (t) => {
  const EMPTY = 'You need to fill the watering can first.';
  for (const [cans, used, after, watered] of [
    [[5335, 5340], 1, [5335, 5339], true], // can(3) first, can(8) used
    [[5335, 5340], 0, [5334, 5340], true],
    [[5340, 5331], 1, [5340, 5331], false], // an empty can used with a full one carried
    [[5331], 0, [5331], false],
  ]) for (const shootFirst of [false, true]) {
    const f = fixture(t, [3007, 3496, 0]);
    setStage(f, 40);
    const inv = f.p.getInventory();
    cans.forEach((id, slot) => inv.setItem(slot, new core.Item(id, 1)));
    inv.setItem(5, new core.Item(6462, 1));
    const [from, to] = shootFirst ? [5, used] : [used, 5];
    const start = f.tick();
    await f.send({ type: 'inventory_use_on', slot: from, itemId: inv.getItems()[from].getId(), target: { kind: 'inventory', slot: to } });
    f.step();
    const label = `${cans} used ${used} shootFirst ${shootFirst}`;
    assert.deepEqual(cans.map((_, slot) => inv.getItems()[slot].getId()), after, label);
    assert.equal(f.amount(6463), watered ? 1 : 0, label);
    assert.equal(f.since(start).some((e) => e[1] === 'sendMessage' && e[2] === EMPTY), !watered, label);
  }
});

test('potting and watering the shoot: a spam line each, the can a charge lighter (ticks 2454, 2457)', async (t) => {
  const f = fixture(t, [3007, 3496, 0]);
  setStage(f, 40);
  const inv = f.p.getInventory();
  inv.add(new core.Item(6461, 1));
  inv.add(new core.Item(5354, 1)); // plantpot_compost
  inv.add(new core.Item(5340, 1)); // watering_can_8
  const start = f.tick();
  const useOn = (a, b) => f.send({ type: 'inventory_use_on', slot: f.slot(a), itemId: a, target: { kind: 'inventory', slot: f.slot(b) } });
  await useOn(6461, 5354);
  f.step();
  assert.equal(f.amount(6462), 1);
  await useOn(5340, 6462);
  f.step();
  assert.equal(f.amount(6463), 1, 'watered');
  assert.equal(f.amount(5339), 1, 'watering can(7)');
  assert.deepEqual(f.spam(start), ['You sow a White Tree shoot in the plantpot.<br>It needs watering before it will grow.', 'You water the plantpot.']);
});

test("Gricoller's can waters the potted shoot for one of its doses (#8336)", async (t) => {
  const f = fixture(t, [3007, 3496, 0]);
  setStage(f, 40);
  const can = new core.Item(13353, 1);
  can.setMetaValue('farming:water', 1000);
  f.p.getInventory().add(new core.Item(6462, 1));
  f.p.getInventory().add(can);
  await f.send({ type: 'inventory_use_on', slot: f.slot(13353), itemId: 13353, target: { kind: 'inventory', slot: f.slot(6462) } });
  f.step();
  assert.equal(f.amount(6463), 1, 'watered');
  assert.equal(f.p.getInventory().getItems()[f.slot(13353)].getMetaValue('farming:water'), 999);
});

test('"What I am supposed to be getting again?" with the List: "Well read it then!" (ticks 163-167)', async (t) => {
  const f = fixture(t, [3228, 3476, 0]);
  setStage(f, 10);
  f.p.getInventory().add(new core.Item(6479, 1));
  const queen = f.npc(npcId('queen_ellamaria'), [3229, 3476, 0]);
  await f.clickNpc(queen, 1);
  const lines = await f.talk([2], { stop: (line) => /Well read it then/.test(line[2] ?? '') });
  assert.deepEqual(texts(lines).slice(-3), ["Haven't you got that list I gave you?", 'Err ... yes I do have a list...',
    'Well read it then! That should tell you everything you need to know!!']);
});

test('Dantaera after agreeing: the reminder leads her gardener menu and plays her line (ticks 2261-2268)', async (t) => {
  const f = fixture(t, [2808, 3462, 0]);
  setStage(f, 40);
  garden().vset(f.p, 976, 1);
  const dantaera = f.npc(npcId('dantaera'), [2809, 3462, 0]);
  await f.clickNpc(dantaera, 1);
  const lines = await f.talk([1]);
  assert.equal(lines[0][0], 'options');
  assert.equal(lines[0][1][0], 'Can you remind me what we agreed about the White Tree?');
  assert.ok(lines[0][1].includes('Would you look after my crops for me?'), 'the rest of her menu stays');
  assert.equal(texts(lines).at(-1), 'Oh yes, that was it. Off to Ice mountain then, I suppose.');
  assert.equal(lines.filter((l) => l[0] === 'npc').length, 1);
});

test('the ring down the well: the throw on arrival, the ring gone a tick later, the splash and varbit 966 4 ticks after (ticks 2624-2629)', async (t) => {
  const f = fixture(t, [3083, 3503, 0]);
  setStage(f, 40);
  garden().vset(f.p, 977, 1);
  f.p.getInventory().add(new core.Item(6465, 1));
  await f.useOnLoc(6465, 884, 3084, 3502);
  let thrown;
  for (let i = 0; i < 4 && thrown === undefined; i++) { f.step(); thrown = f.log.find((e) => e[1] === 'anim' && e[2] === 832)?.[0]; }
  f.step(5);
  assert.ok(thrown !== undefined, 'human_pickuptable');
  assert.deepEqual(f.since(thrown).filter((e) => e[1] === 'sendMessage').map((e) => [e[0] - thrown, e[2]]),
    [[0, 'You throw the Ring of Charos down the well.'], [4, 'You hear a splash from far below.']]);
  assert.deepEqual(f.varbitLog(966, thrown).map(([tick, value]) => [tick - thrown, value]), [[4, 1]]);
  assert.deepEqual(soundsSince(f, thrown), [[4, 1658, 0]]);
  assert.equal(f.amount(6465), 0);
});

test('the ring down the well, clicked twice: one throw; logging out after the ring left the pack still puts it in the well', async (t) => {
  const f = fixture(t, [3083, 3503, 0]);
  setStage(f, 40);
  garden().vset(f.p, 977, 1);
  f.p.getInventory().add(new core.Item(6465, 1));
  await f.useOnLoc(6465, 884, 3084, 3502);
  let thrown;
  for (let i = 0; i < 4 && thrown === undefined; i++) { f.step(); thrown = f.log.find((e) => e[1] === 'anim' && e[2] === 832)?.[0]; }
  garden().well().throwRing(f.p, 6465); // the second click, before the ring has gone
  f.step(); // +1: the ring leaves the pack
  assert.equal(f.amount(6465), 0);
  garden().handleLogout({ player: f.p }); // before the splash at +4
  assert.equal(garden().vget(f.p, 966), 1, 'in the well, so it can be fished back');
  f.step(5);
  assert.deepEqual(f.since(thrown).filter((e) => e[1] === 'sendMessage').map((e) => e[2]), ['You throw the Ring of Charos down the well.'],
    'one throw, and no splash after the logout');
});

test('the ring worn on the throw\'s tick stays worn and never goes down the well (no splash, 966 stays 0)', async (t) => {
  for (const ring of [6465, 4202]) {
    const f = fixture(t, [3083, 3503, 0]);
    setStage(f, 40);
    garden().vset(f.p, 977, 1);
    f.p.getInventory().add(new core.Item(ring, 1));
    await f.useOnLoc(ring, 884, 3084, 3502);
    let thrown;
    for (let i = 0; i < 4 && thrown === undefined; i++) { f.step(); thrown = f.log.find((e) => e[1] === 'anim' && e[2] === 832)?.[0]; }
    assert.ok(thrown !== undefined, 'the throw started');
    await f.itemOption(ring, 'Wear');
    f.step(6);
    assert.equal(f.p.getEquipment().getItems()[core.Equipment.RING_SLOT]?.getId?.(), ring, 'still worn');
    assert.equal(garden().vget(f.p, 966), 0);
    assert.ok(!f.messages(thrown).includes('You hear a splash from far below.'));
  }
});

test('planting without a seed dibber, or the sapling without a spade, is refused with Farming\'s line (Wiki requirements)', async (t) => {
  for (const [at, item, loc, tile, varbit, line] of [
    [[3232, 3482, 0], I().SNOWDROP_SEED, SNOWDROP_PATCH, [3232, 3483], SNOWDROPS, 'You need a seed dibber to do that.'],
    [[3229, 3473, 0], 6464, 9209, [3229, 3474], 985, 'You need a spade to do that.'],
  ]) {
    const f = fixture(t, at);
    setStage(f, 40);
    garden().vset(f.p, varbit, 3);
    f.p.getInventory().add(new core.Item(item, item === 6464 ? 1 : 4));
    const from = f.tick();
    await f.useOnLoc(item, loc, ...tile);
    f.step(5);
    assert.deepEqual(f.messages(from), [line]);
    assert.equal(f.varbit(varbit), 3, 'not planted');
    assert.equal(f.amount(item), item === 6464 ? 1 : 4, 'kept');
  }
});

/** Fishes with a fixed sequence of rolls; returns the tick the cast started. */
async function castWith(t, rolls, { full = false, banked = false, finish = false } = {}) {
  const f = fixture(t, [3083, 3503, 0]);
  setStage(f, 40);
  const g = garden();
  g.vset(f.p, 977, 2);
  g.vset(f.p, 966, 1);
  f.p.getInventory().add(new core.Item(307, 1));
  if (banked) f.p.getBank(0).setItem(0, new core.Item(6465, 1));
  if (finish) quest.complete(f.p);
  if (full) for (let i = 0; i < 27; i++) f.p.getInventory().add(new core.Item(1511 + (i % 2) * 2, 1));
  const queue = [...rolls];
  const sung = [];
  const forceChat = f.p.forceChat.bind(f.p);
  t.mock.method(f.p, 'forceChat', (line) => { sung.push([f.tick(), line]); return forceChat(line); });
  const original = g.well().fish;
  t.mock.method(g.well(), 'fish', (player, slot, id) => original(player, slot, id, () => queue.shift() ?? 0.99));
  await f.useOnLoc(307, 884, 3084, 3502);
  let cast = f.log.find(e => e[1] === 'anim' && e[2] === 622)?.[0];
  for (let i = 0; i < 4 && cast === undefined; i++) { f.step(); cast = f.log.find((e) => e[1] === 'anim' && e[2] === 622)?.[0]; }
  return { f, cast, sung };
}

test('fishing the well: cast, the hook 4 ticks later, a roll every 4 from +3, singing at +11 and +19, a drop ends it (ticks 2772-2822)', async (t) => {
  const keep = 0.99, drop = 0.2;
  const { f, cast, sung } = await castWith(t, [keep, keep, keep, keep, keep, drop]);
  assert.ok(cast !== undefined, 'human_fishing_casting');
  f.step(30);
  const hook = cast + 4;
  assert.deepEqual(f.since(cast).filter((e) => e[1] === 'sendMessage').map((e) => [e[0] - cast, e[2]]), [
    [0, 'You cast out your line into the well...'],
    [4, 'The hook catches onto something...'],
    [4 + 23, '...but it drops back into the water with a splash.'],
  ]);
  assert.deepEqual(animsSince(f, cast).map(([tick, id]) => [tick + cast - hook, id]),
    [[-4, 622], [0, 623], [3, 623], [7, 623], [11, 623], [15, 623], [19, 623], [23, 65535]]);
  assert.equal(f.varbit(966), 1, 'still in the well');
  assert.deepEqual(sung.map(([tick, line]) => [tick - hook, line]), [[11, 'la-de-da'], [19, 'dum-de-dum']], 'and nothing after the drop');
});

test('fishing the well: the catch clears varbit 966 and shows the ring in an item box; a full pack drops it on the tile (tick 3018)', async (t) => {
  const { f, cast } = await castWith(t, [0.01], { full: true });
  f.step(8);
  assert.equal(f.varbit(966), 0);
  assert.deepEqual(f.read(), ['item', 6465, '...and you retrieve the Ring of Charos.']);
  assert.equal(f.amount(6465), 0, 'no room in the pack');
  const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
  const dropped = ItemOnGroundManager.getOperableGroundItem(f.p, 6465, f.p.getLocation(), ItemOnGroundManager.takeOperation(6465));
  assert.ok(dropped, 'the ring is on the player\'s tile');
  ItemOnGroundManager.deregister(dropped);
  assert.ok(cast !== undefined);
});

test('a ring in the well when the quest is done: the reward gives none, and fishing it back gives the one ring', async (t) => {
  const { f } = await castWith(t, [0.01], { finish: true });
  assert.equal(quest.isComplete(f.p), true);
  assert.equal(f.amount(6465) + f.amount(4202), 0, 'no second ring while one is in the well');
  f.step(8);
  assert.equal(f.varbit(966), 0);
  assert.equal(f.amount(6465), 1, 'the fished ring is theirs');
});

test('a ring in the well and another in the bank: fishing it back does not make a second', async (t) => {
  const { f } = await castWith(t, [0.01], { banked: true });
  f.step(8);
  assert.equal(f.varbit(966), 0);
  assert.equal(f.amount(6465), 0, 'none in the pack');
  assert.equal(f.p.getBank(0).getAmount(6465), 1, 'the banked one is the player\'s ring');
});

test('the reward gives the ring when none is in the well', async (t) => {
  const f = fixture(t, [3083, 3503, 0]);
  setStage(f, 40);
  quest.complete(f.p);
  assert.equal(f.amount(6465), 1);
});

/** Stage 40 beside Bernald's vines with `items`, varbit 988 at `bernald`. */
function atVines(t, bernald, items) {
  const f = fixture(t, [2915, 3533, 0]);
  setStage(f, 40);
  garden().vset(f.p, 988, bernald);
  for (const id of items) f.p.getInventory().add(new core.Item(id, 1));
  return f;
}

/** Uses `itemId` on the vines; returns the tick the treatment began. */
async function treatVines(f, itemId) {
  await f.useOnLoc(itemId, 9254, 2915, 3534);
  let begun;
  for (let i = 0; i < 4 && begun === undefined; i++) { f.step(); begun = f.log.find((e) => e[1] === 'anim' && e[2] === 2288)?.[0]; }
  f.step(7);
  return begun;
}

test('plant cure on the vines: the treat line, farming_plant_cure and its sound, 6 ticks later "no difference", the vial and 988 = 2 (ticks 3368-3374)', async (t) => {
  const f = atVines(t, 1, [6036]);
  const begun = await treatVines(f, 6036);
  assert.ok(begun !== undefined);
  assert.deepEqual(f.since(begun).filter((e) => e[1] === 'sendMessage').map((e) => [e[0] - begun, e[2]]), [
    [0, 'You treat the diseased grapevines with plant cure ...'], [6, "... but it doesn't seem to make any difference."]]);
  assert.deepEqual(soundsSince(f, begun), [[0, 2438, 0]]);
  assert.deepEqual(f.varbitLog(988, begun).map(([tick, value]) => [tick - begun, value]), [[6, 2]]);
  assert.equal(f.amount(229), 1, 'the empty vial');
  assert.equal(f.amount(6036), 0);
});

test('the strong cure: hammer, pestle, mix, each on the click with live\'s line and sound, the result in the ingredient\'s slot (ticks 3489-3497)', async (t) => {
  const f = atVines(t, 3, [2347, 233, 1436, 6036]);
  const useOn = (a, b) => f.send({ type: 'inventory_use_on', slot: f.slot(a), itemId: a, target: { kind: 'inventory', slot: f.slot(b) } });
  const essenceSlot = f.slot(1436);
  const start = f.tick();
  await useOn(233, 1436);
  f.step();
  assert.deepEqual(f.messages(start), ['The rune essence is too big to grind. You might want to break it up into shards first.'], 'Wiki');
  let at = f.tick();
  await useOn(2347, 1436);
  f.step();
  assert.equal(f.slot(6466), essenceSlot, 'shards where the essence was');
  assert.deepEqual(f.messages(at), ['You break up the rune essence into shards.']);
  assert.deepEqual(soundsSince(f, at).map(([, id]) => id), [2589]);
  at = f.tick();
  await useOn(233, 6466);
  f.step();
  assert.equal(f.slot(6467), essenceSlot);
  assert.deepEqual(f.spam(at), ['You grind the rune shards into dust.']);
  assert.deepEqual(animsSince(f, at).map(([, id]) => id), [364]);
  at = f.tick();
  await useOn(6467, 6036);
  f.step();
  assert.equal(f.slot(6468), essenceSlot, 'the strong cure where the dust was');
  assert.equal(f.amount(6036), 0, 'the plant cure used');
  assert.deepEqual(f.messages(at), ['You mix the rune dust into the plant cure.']);
  assert.deepEqual(animsSince(f, at).map(([, id]) => id), [363]);
  assert.deepEqual(soundsSince(f, at).map(([, id]) => id), [1127]);
});

test('strong cure on the vines: "blossom with new found life!" 6 ticks later, the vial, 988 = 4 (ticks 3618-3625)', async (t) => {
  const f = atVines(t, 3, [6468]);
  const begun = await treatVines(f, 6468);
  assert.deepEqual(f.since(begun).filter((e) => e[1] === 'sendMessage').map((e) => [e[0] - begun, e[2]]), [
    [0, 'You treat the diseased grapevines with strong plant cure ...'], [6, '... and they blossom with new found life!']]);
  assert.deepEqual(f.varbitLog(988, begun).map(([tick, value]) => [tick - begun, value]), [[6, 4]]);
  assert.equal(f.amount(229), 1);
});

test('the trolley on Falador\'s statue plays the guards\' scene, which loads it: 962, then 963/965 and the arrow 13 ticks later (ticks 6659-6672)', async (t) => {
  const f = fixture(t, [2965, 3382, 0]);
  setStage(f, 40);
  f.p.getInventory().add(new core.Item(6478, 1));
  const click = f.tick();
  await f.useOnLoc(6478, 9250, 2965, 3381);
  f.step(165);
  const rel = (id) => f.varbitLog(id, click).map(([tick, value]) => [tick - click, value]);
  // The scene's own timeline (from play) is pinned in garden-of-tranquillity-scenes.test.cjs; through the packet
  // path the loc op runs a tick after the click, so these count from the seen marker (+146).
  assert.equal(rel(962).length, 1);
  const seen = rel(962)[0][0];
  assert.ok(seen === 146 || seen === 147, `seen at +${seen}`);
  const from = (list) => list.map(([tick, value]) => [tick - seen, value]);
  assert.deepEqual(from(rel(965)), [[13, 1]], 'Saradomin on the trolley at +159');
  assert.deepEqual(from(rel(963)), [[13, 1]]);
  assert.deepEqual(from(rel(14192)).at(-1), [13, 7], 'the hint arrow');
  const trolley = garden().trolleyOf(f.p);
  assert.ok(trolley);
  assert.deepEqual(at(trolley), [2965, 3382]);
  assert.equal(f.amount(6478), 0);
  assert.equal(f.varbit(542), 0, 'the cutscene is over');
});

test('once seen, the trolley on Falador\'s statue loads without the scene (not recorded)', async (t) => {
  const f = fixture(t, [2965, 3382, 0]);
  setStage(f, 40);
  garden().vset(f.p, 962, 1);
  f.p.getInventory().add(new core.Item(6478, 1));
  const click = f.tick();
  await f.useOnLoc(6478, 9250, 2965, 3381);
  f.step(15);
  assert.equal(f.varbitLog(542, click).length, 0, 'no cutscene');
  assert.equal(f.varbit(965), 1);
  assert.ok(garden().trolleyOf(f.p));
});

test('Roald\'s "Lead on, peasant" continues into the finale; the quest completes on the Queen\'s fourth line (ticks 7815-8032)', async (t) => {
  const f = fixture(t, [3223, 3471, 0]);
  setStage(f, 50);
  f.p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(6465, 1));
  const roald = f.npc(npcId('king_roald'), [3224, 3471, 0]);
  await f.clickNpc(roald, 1);
  const lines = await f.talk([1, 2, 2], { stop: (line) => /Lead on, peasant/.test(line[2] ?? '') });
  assert.match(texts(lines).at(-1), /^Now that's a different matter\. Lead on, peasant/);
  const lead = f.tick();
  await f.cont();
  f.step(3);
  assert.equal(f.varbit(542), 1, 'the finale is playing');
  f.step(190);
  assert.equal(quest.isComplete(f.p), false, 'not before her lines are clicked');
  const after = await f.talk();
  assert.equal(after.length, 4, 'her four lines after the scene (one is the player\'s)');
  assert.equal(after[0][1], npcId('queen_ellamaria'));
  f.step(2);
  assert.equal(quest.isComplete(f.p), true);
  assert.equal(f.varbit(542), 0);
  void lead;
});

test('a finale cut short plays again when the player talks to Roald', async (t) => {
  const f = fixture(t, [3223, 3471, 0]);
  setStage(f, 50);
  const state = JSON.parse(f.p.getAttribute(STATE) ?? '{}');
  state.f = { ...(state.f ?? {}), roald: true };
  f.p.setAttribute(STATE, JSON.stringify(state));
  const roald = f.npc(npcId('king_roald'), [3224, 3471, 0]);
  await f.clickNpc(roald, 1);
  f.step(4);
  assert.equal(f.varbit(542), 1, 'the finale, not a conversation');
});

test('Eat on the White Tree fruit: live\'s line, human_eat and the eat sound (tick 8332)', async (t) => {
  const f = fixture(t, [3229, 3473, 0]);
  setStage(f, 60);
  f.p.getInventory().add(new core.Item(6469, 1));
  const at = f.tick();
  await f.itemOption(6469, 'Eat');
  f.step(2);
  assert.deepEqual(f.spam(at), ['You eat the White Tree fruit.']);
  assert.deepEqual(animsSince(f, at).map(([, id]) => id), [829]);
  assert.deepEqual(f.since(at).filter((e) => e[1] === 'sendSoundEffect').map((e) => e[2]), [2393]);
  assert.equal(f.amount(6469), 0);
});

for (const [name, id, note, tick] of [
  ['List', 6479, 'You can get another list from Queen Ellamaria in Varrock.', 1788],
  ['trolley', 6478, 'You can get another trolley from Queen Ellamaria in Varrock.', 1795],
]) {
  test(`Destroy on the ${name}: confirmdestroy with live's note, Yes removes it with destroy_object (tick ${tick})`, async (t) => {
    const f = fixture(t, [3228, 3476, 0]);
    setStage(f, 10);
    f.p.getInventory().add(new core.Item(id, 1));
    const at = f.tick();
    await f.itemOption(id, 'Destroy');
    f.step();
    assert.ok(f.since(at).some((e) => e[1] === 'sendChatboxInterface' && e[2] === 584));
    const init = f.since(at).find((e) => e[1] === 'sendClientScript' && e[2] === 814);
    assert.ok(init, 'confirmdestroy_init');
    assert.ok(JSON.stringify(init).includes(note), JSON.stringify(init));
    const yes = f.tick();
    await f.send({ type: 'dialogue_continue', widgetId: 584 << 16, childIndex: 1 });
    f.step();
    assert.equal(f.amount(id), 0);
    assert.deepEqual(f.since(yes).filter((e) => e[1] === 'sendSound').map((e) => e[2]), [2381]);
  });
}

test('departing Bernald click cannot collect seeds', async t => {
  const f = atVines(t, 4, []);
  const npc = f.npc(npcId('bernald'), [2916, 3533, 0]);
  await f.c.dispatch([
    { type: 'npc_option', index: npc.getIndex(), clickType: 1 },
    ...[231, 231, 193].map(group => ({
      type: 'dialogue_continue', widgetId: group << 16, childIndex: -1
    }))
  ]);
  f.p.requestLogout();
  assert.ok(f.p.isLeavingWorld());
  f.c.processTurnPackets();
  f.worldStep(2);
  assert.equal(f.p.isRegistered(), false);
  assert.deepEqual([f.amount(6456), JSON.parse(f.p.getAttribute(STATE)).v[988]], [0, 4]);
});

test('departing first click on Bernald opens no dialogue before or after treatment', async t => {
  const lines = [];
  for (const step of [0, 4]) {
    const f = atVines(t, step, []);
    const npc = f.npc(npcId('bernald'), [2916, 3533, 0]);
    await f.c.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
    f.p.requestLogout();
    assert.ok(f.p.isLeavingWorld());
    f.c.processTurnPackets();
    lines.push(f.read());
  }
  assert.deepEqual(lines, [null, null]);
});

test('eligible Bernald click delivers four seeds only after the three Continues', async t => {
  const f = atVines(t, 4, []);
  const npc = f.npc(npcId('bernald'), [2916, 3533, 0]);
  await f.clickNpc(npc, 1);
  for (const group of [231, 231, 193]) {
    f.step();
    assert.equal(f.p.getPacketSender().getChatboxGroupId(), group);
    assert.deepEqual([f.amount(6456), f.varbit(988)], [0, 4]);
    await f.cont();
  }
  assert.deepEqual([f.amount(6456), f.varbit(988)], [4, 5]);
});

test('Bernald with the vines cured: his two lines, then the seeds in an item box, 988 = 5 (ticks 3629-3632)', async (t) => {
  const f = atVines(t, 4, []);
  const bernald = f.npc(npcId('bernald'), [2916, 3533, 0]);
  await f.clickNpc(bernald, 1);
  const lines = await f.talk();
  const box = lines.find((l) => l[0] === 'item');
  assert.ok(box, JSON.stringify(lines));
  assert.equal(box[1], 6456);
  assert.equal(box[2], 'Bernald gives you some Burthorpe Vine seeds.');
  assert.equal(f.varbit(988), 5);
  assert.equal(f.amount(6456), 4);
});

for (const [name, id, x, y, line, ticks] of [
  ['Saradomin', 9253, 3229, 3479, 'I want you to place a statue of Saradomin there.', '142-143'],
  ['king', 9252, 3233, 3487, 'I want you to place a statue of a Misthalin king there.', '6458-6460'],
]) {
  test(`op2 on the ${name} statue's empty plinth: the Queen's line (ticks ${ticks})`, async (t) => {
    const f = fixture(t, [x, y - 1, 0]);
    setStage(f, 40);
    await f.clickLoc(id, x, y, 2);
    const lines = await f.talk();
    assert.deepEqual(lines.map((l) => l[2]), [line], JSON.stringify(lines));
    assert.equal(lines[0][1], npcId('queen_ellamaria'));
  });
}

test('out of Falador\'s north gate: the trolley onto y 3392 fades to behind Varrock Palace 5 ticks later (ticks 6694-6702)', async (t) => {
  const f = fixture(t, [2965, 3382, 0]);
  setStage(f, 40);
  garden().vset(f.p, 962, 1);
  f.p.getInventory().add(new core.Item(6478, 1));
  await f.useOnLoc(6478, 9250, 2965, 3381);
  f.step(15);
  f.worldStep(); // Register the queued trolley through the actual World lifecycle.
  const trolley = trolleyOf(f);
  assert.equal(trolley.isRegistered(), true);
  trolley.moveTo(new core.Location(2965, 3391, 0)); trolley.needsPlacement = false;
  f.place(2965, 3390);
  await f.clickNpc(trolley, 4);
  for (let i = 0; i < 4 && at(trolley)[1] < 3392; i++) f.worldStep();
  const crossed = f.tick();
  assert.deepEqual(at(trolley), [2965, 3392]);
  assert.equal(f.text(174, 4), 'Much puffing and panting later...');
  f.worldStep(5);
  assert.deepEqual(at(f.p), [3213, 3500]);
  assert.deepEqual(at(trolley), [3214, 3500]);
  assert.equal(f.tick() - crossed, 5);
  assert.equal(f.varbit(965), 1, 'still loaded');
});

// These fixtures seed real farm state; readiness and reminders use the registered Farming query.
function grownQuestCrop(f, key) {
  const Farming=require('../plugins/skills/farming/Patches.Farming');
  const Data=require('../plugins/skills/farming/Data.Farming');
  const Model=require('../plugins/skills/farming/Model.Farming');
  const task=garden().CROP_TASKS.find(t=>t.key===key);
  const patch=Data.CACHE.patches.find(p=>p.z===0&&p.x>=task.area.x1&&p.x<=task.area.x2&&p.y>=task.area.y1&&p.y<=task.area.y2);
  assert.ok(patch);
  const farm=Farming.farmFor(f.p),now=Date.now(),crop=Data.CROPS.get(task.crop);
  farm.patches[Data.patchKey(patch)]={...Model.emptyPatch(now,farm),crop:task.crop,status:'grown',stage:crop.stages,lives:1,plantedAt:now};
}
test('the captured onion/cabbage reminders follow actual grown patches, not elapsed quest timers', async(t)=>{
  const f=fixture(t,[3229,3473,0]);setStage(f,40);const g=garden();
  g.vset(f.p,968,1);g.vset(f.p,971,1);
  g.setTimer(f.p,'lyra-accepted',Date.now()-1000);g.setTimer(f.p,'kragen-accepted',Date.now()-1000);
  const from=f.tick();g.scheduleCropNotice(f.p);f.step(4);
  assert.deepEqual(f.messages(from),[],'unplanted crops cannot qualify');
  grownQuestCrop(f,'lyra');f.step(2);
  assert.deepEqual(f.messages(from),['Perhaps I should check the onions that I planted for Lyra...']);
  assert.equal(f.varbit(968),2);assert.equal(f.varbit(971),1);
  assert.ok(g.cropNotices.get(f.p),'the cabbages are still pending');
  grownQuestCrop(f,'kragen');f.step(2);
  assert.deepEqual(f.messages(from).slice(1),['Perhaps I should check the cabbages that I planted for Kragen...']);
  assert.equal(f.varbit(971),2);f.step(3);
  assert.equal(f.messages(from).length,2,'each reminder is sent only once');
});

test('picking a White Tree fruit: picking_high, 2 ticks later the spam line, farming_pick and the fruit (ticks 8328-8330)', async (t) => {
  const f = fixture(t, [3229, 3473, 0]);
  setStage(f, 60);
  garden().vset(f.p, 985, 12); // four fruit
  await f.clickLoc(9209, 3229, 3474, 1);
  let picked;
  for (let i = 0; i < 4 && picked === undefined; i++) { f.step(); picked = animsSince(f, 0).find(([, id]) => id === 2280)?.[0]; }
  assert.ok(picked !== undefined, 'picking_high');
  f.step(3);
  assert.deepEqual(f.since(picked).filter((e) => e[1] === 'sendTypedMessage').map((e) => [e[0] - picked, e[3]]), [[2, 'You pick a white fruit.']]);
  assert.deepEqual(soundsSince(f, picked), [[2, 2437, 0]]);
  assert.equal(f.amount(6469), 1);
  assert.deepEqual(f.messages(picked), ['<col=dc143c>Well done! You have completed a medium task in the Varrock area. Your Achievement Diary has been updated.</col>'],
    'the Varrock medium task (tick 8330)');
});

test('fishing the well, the line holding: after dum-de-dum the Wiki\'s three lines every 8 ticks (Wiki; not recorded)', async (t) => {
  const { f, cast, sung } = await castWith(t, Array(20).fill(0.99));
  f.step(50);
  const hook = cast + 4;
  assert.deepEqual(sung.map(([tick, line]) => [tick - hook, line]), [
    [11, 'la-de-da'], [19, 'dum-de-dum'], [27, 'Nice day for it.'], [35, '(whistles a happy tune)'], [43, 'oh come on...']]);
});

test('Take-seed with the ring still carried: Althric warns them off, no seeds; with a full pack, the space message (Wiki)', async (t) => {
  const f = fixture(t, [3055, 3504, 0]);
  setStage(f, 40);
  garden().vset(f.p, 977, 1);
  f.p.getInventory().add(new core.Item(6465, 1));
  await f.clickLoc(9262, 3055, 3505, 1);
  const talk = await f.talk();
  assert.equal(talk[0][1], npcId('brother_althric'));
  assert.ok(talk.some((l) => /reek of this evil power/.test(l[2] ?? '')), JSON.stringify(talk));
  assert.equal(f.amount(6453), 0);
  assert.equal(garden().vget(f.p, 977) < 2, true, 'no permission while carried');
  // Ring gone and permission given, but no room.
  f.p.getInventory().delete(6465, 1);
  garden().vset(f.p, 977, 2);
  while (!f.p.getInventory().isFull()) f.p.getInventory().add(new core.Item(1511, 1));
  const at = f.tick();
  await f.clickLoc(9262, 3055, 3505, 1);
  f.step(3);
  assert.deepEqual(f.messages(at), ["You don't have enough inventory space to do that."]);
  assert.equal(f.amount(6453), 0);
});

test('outside the quest: Inspect on a patch, raking before the start and Take-seed before Althric\'s part answer "Nothing interesting happens." (not recorded)', async (t) => {
  for (const [stg, x, y, id, op, extra] of [
    [0, 3229, 3474, 9209, 2], [60, 3226, 3477, 9165, 2], [0, 3229, 3474, 9209, 1, 5341], [10, 3055, 3505, 9262, 1],
  ]) {
    const f = fixture(t, [x, y - 1, 0]);
    if (stg) setStage(f, stg);
    if (extra) f.p.getInventory().add(new core.Item(extra, 1));
    const at = f.tick();
    await f.clickLoc(id, x, y, op);
    f.step(6);
    assert.deepEqual(f.messages(at), ['Nothing interesting happens.'], `${id} op${op} at stage ${stg}`);
    assert.equal(f.read(), null);
    assert.deepEqual(animsSince(f, at), [], 'no raking');
  }
});

test('Take-seed before Brother Althric\'s Charm talk: no permission and no seeds, with the ring banked or not (not recorded)', async (t) => {
  const f = fixture(t, [3055, 3504, 0]);
  setStage(f, 40);
  const at = f.tick();
  await f.clickLoc(9262, 3055, 3505, 1);
  f.step(4);
  assert.deepEqual(f.messages(at), ['Nothing interesting happens.']);
  assert.equal(f.read(), null);
  assert.equal(garden().vget(f.p, 977), 0);
  assert.equal(f.amount(6453), 0);
});

test('a logout while seeds or the sapling go in still plants them: the varbit, the growth timer and the pot are kept', async (t) => {
  for (const [x, y, item, loc, varbit, start, label] of [
    [3232, 3483, I().SNOWDROP_SEED, SNOWDROP_PATCH, SNOWDROPS, 3, 'snowdrops'],
    [3229, 3474, 6464, 9209, 985, 3, 'the sapling'],
  ]) {
    const f = fixture(t, [x, y - 1, 0]);
    setStage(f, 40);
    tools(f);
    garden().vset(f.p, varbit, start);
    f.p.getInventory().adds(item, item === 6464 ? 1 : 4);
    await f.useOnLoc(item, loc, x, y);
    f.step();
    assert.equal(f.amount(item), 0, `${label}: taken on the click`);
    garden().handleLogout({ player: f.p });
    assert.equal(garden().vget(f.p, varbit), 4, `${label}: planted`);
    if (item === 6464) assert.equal(f.amount(5350), 1, 'the pot back');
    f.step(4);
    assert.deepEqual(f.spam(0).filter((m) => /plant/.test(m)), [], `${label}: nothing more after the logout`);
  }
});

test('Big-push over the Lum: one fade, and the player stays where they land (the rest of the push is dropped)', async (t) => {
  const f = atLumbridgeStatue(t);
  await f.useOnLoc(6478, KING_STATUE, 3231, 3217);
  f.step(14);
  f.worldStep();
  const trolley = trolleyOf(f);
  trolley.moveTo(new core.Location(3242, 3226, 0)); trolley.needsPlacement = false;
  f.place(3241, 3226);
  const from = f.tick();
  await f.clickNpc(trolley, 4);
  f.worldStep();
  assert.deepEqual(at(trolley), [3243, 3226], "crossing step is not cancelled by the fade");
  await f.clickNpc(trolley, 4); // A repeated packet cannot replace the active travel scene.
  f.worldStep();
  assert.deepEqual(at(trolley), [3243, 3226], "remaining Big-push steps are discarded");
  f.worldStep(10);
  assert.equal(f.since(from).filter((e) => e[1] === 'sendString' && e[2] === 'Much puffing and panting later...').length, 1, 'one fade');
  assert.deepEqual(at(f.p), [3213, 3500]);
  assert.deepEqual(at(trolley), [3214, 3500]);
});

test('a held crossing does not fade early, and logout cancels the pending travel', async (t) => {
  const f = atLumbridgeStatue(t);
  await f.useOnLoc(6478, KING_STATUE, 3231, 3217);
  f.step(14); f.worldStep();
  const trolley = trolleyOf(f);
  trolley.moveTo(new core.Location(3242, 3226, 0)); trolley.needsPlacement = false;
  f.place(3241, 3226);
  await f.clickNpc(trolley, 4);
  trolley.getMovementQueue().setBlockMovement(true);
  f.worldStep(2);
  assert.deepEqual(at(trolley), [3242, 3226]);
  assert.notEqual(f.text(174, 4), 'Much puffing and panting later...');
  trolley.getMovementQueue().setBlockMovement(false);
  f.worldStep();
  assert.deepEqual(at(trolley), [3243, 3226]);
  assert.equal(f.text(174, 4), 'Much puffing and panting later...');
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  assert.equal(trolleyOf(f), undefined, "registered logout removes the quest trolley");
  f.p.moveTo(new core.Location(3222, 3222, 0));
  f.worldStep(6);
  assert.deepEqual(at(f.p), [3222, 3222], 'a stale fade cannot move a departed owner');
});

test('the trolley gone before it is set down (+5): the load is abandoned, the statue stays where it was', async (t) => {
  const f = atLumbridgeStatue(t);
  await f.useOnLoc(6478, KING_STATUE, 3231, 3217);
  f.step(2);
  f.p.getInventory().delete(6478, 1);
  f.step(14);
  assert.equal(garden().trolleyOf(f.p), undefined);
  assert.equal(f.varbit(965), 0);
  assert.equal(garden().vget(f.p, 964), 0);
});

test('Place with a full pack drops the trolley on the ground; a logout after the statue goes up still returns it', async (t) => {
  for (const mode of ['full', 'logout']) {
    const f = atLumbridgeStatue(t);
    await f.useOnLoc(6478, KING_STATUE, 3231, 3217);
    f.step(14);
    const trolley = trolleyOf(f);
    trolley.moveTo(new core.Location(3233, 3488, 0)); trolley.needsPlacement = false;
    f.place(3233, 3489);
    if (mode === 'full') while (!f.p.getInventory().isFull()) f.p.getInventory().add(new core.Item(1511, 1));
    await f.clickNpc(trolley, 5);
    f.step(3);
    if (mode === 'logout') {
      garden().handleLogout({ player: f.p });
      assert.equal(f.amount(6478), 1, 'logout: the trolley back');
      continue;
    }
    f.step(3);
    const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
    const dropped = ItemOnGroundManager.getOperableGroundItem(f.p, 6478, f.p.getLocation(), ItemOnGroundManager.takeOperation(6478));
    assert.ok(dropped, 'full pack: the trolley on the ground');
    ItemOnGroundManager.deregister(dropped);
  }
});

test('Brother Althric with the ring worn: the seeds question gets his refusal and ends; the Charm sets 977 on "Nonsense..." (ticks 2546-2560)', async (t) => {
  for (const pick of [1, 2]) {
    const f = fixture(t, [3054, 3497, 0]);
    setStage(f, 40);
    f.p.getEquipment().setItem(12, new core.Item(6465, 1));
    f.p.getEquipment().refreshItems();
    const althric = f.npc(npcId('brother_althric'), [3054, 3496, 0]);
    await f.clickNpc(althric, 1);
    const lines = await f.talk([pick]);
    const said = lines.filter((line) => line[0] !== 'options').map((line) => line[2]);
    if (pick === 1) {
      assert.deepEqual(said, ['Can I have some rosebush seeds, please?',
        'No, I think not. These bushes are my pride and joy, and I will not give them away so cheaply.']);
      assert.equal(garden().vget(f.p, 977), 0);
    } else {
      assert.equal(said.length, 4);
      assert.match(said[3], /^Nonsense, you reek of this evil power!/);
      assert.equal(garden().vget(f.p, 977), 1);
    }
    assert.ok(lines.every((line) => line[1] === 'player' || line[1] === npcId('brother_althric') || line[0] === 'options'), 'only Althric speaks');
  }
});

test('Place beside the east tile of the 2x1 Saradomin plinth: the trolley at 3231,3479 places, as live did (tick 6848)', async (t) => {
  const f = fixture(t, [3231, 3480, 0]);
  setStage(f, 40);
  garden().vset(f.p, 965, 1);
  garden().spawnTrolley(f.p, 3231, 3479);
  const click = f.tick();
  await f.clickNpc(garden().trolleyOf(f.p), 5);
  f.step(5);
  assert.deepEqual(f.messages(click), ['You place the statue of Saradomin on the plinth.']);
  assert.equal(garden().vget(f.p, 963), 2);
});

test('the trolley at stage 10: "How am I supposed to move statues...", "Push?", then the trolley (ticks 144-159)', async (t) => {
  const f = fixture(t, [3231, 3478, 0]);
  setStage(f, 10);
  f.p.getInventory().adds(6479, 1); // the List
  const queen = f.npc(npcId('queen_ellamaria'), [3231, 3477, 0]);
  await f.clickNpc(queen, 1);
  const lines = await f.talk([1]);
  assert.deepEqual(lines[0], ['options', ['How am I supposed to move statues all the way here?',
    'What I am supposed to be getting again?', 'Will these patches need much in the way of watering?']]);
  assert.equal(f.amount(6478), 1);
  assert.match(lines.at(-1)[2], /^Yes peasant, push\. Here - take this trolley\./);
});

test('without the List, "Can I have another list?" leads the Queen\'s usual menu, four options (tick 6191)', async (t) => {
  const f = fixture(t, [3231, 3478, 0]);
  setStage(f, 40);
  const queen = f.npc(npcId('queen_ellamaria'), [3231, 3477, 0]);
  await f.clickNpc(queen, 1);
  const lines = await f.talk([1]);
  assert.deepEqual(lines[0], ['options', ['Can I have another list?', 'How am I supposed to move statues all the way here?',
    'What I am supposed to be getting again?', 'Will these patches need much in the way of watering?']]);
  assert.deepEqual(lines.slice(1).map((line) => line[2]), ['Can I have another list?', 'Take better care with this one.']);
  assert.equal(f.amount(6479), 1);
});

test('the gardeners\' own options in the quest talk play their Farming talk: protection, advice (then the quest menu), the shop, goodbye', async (t) => {
  const { ShopManager } = require('../dist/game/model/container/shop/ShopManager');
  const { ShopDefinitionLoader } = require('../dist/game/definition/loader/impl/ShopDefinitionLoader');
  new ShopDefinitionLoader().load();
  ShopManager.initialize();
  const open = ShopManager.open;
  const shops = [];
  ShopManager.open = function (player, shopId, ...rest) { shops.push(shopId); return open.call(this, player, shopId, ...rest); };
  t.after(() => { ShopManager.open = open; });
  const said = async (name, pick) => {
    const f = fixture(t, [3055, 3304, 0]);
    setStage(f, 40);
    await f.clickNpc(f.npc(npcId(name), [3055, 3305, 0]), 1);
    const lines = (await f.talk([pick])).slice(1);
    f.step(3);
    return lines;
  };
  assert.deepEqual((await said('elstan', 2)).slice(0, 2).map((line) => line[2]),
    ['Would you look after my crops for me?', 'I might - which one were you thinking of?']);
  const advice = await said('dantaera', 3);
  assert.equal(advice[0][2], 'Can you give me any farming advice?');
  assert.equal(advice[1][1], npcId('dantaera'), 'a tip');
  assert.deepEqual(advice.at(-1), ['options', ['Do you know how I could grow a White Tree?', 'Would you look after my crops for me?',
    'Can you give me any farming advice?', 'Can you sell me something?', 'That\'s all, thanks.']], 'then the quest\'s menu again');
  assert.deepEqual((await said('elstan', 4)).map((line) => line[2]),
    ['Can you sell me something?', 'That depends on whether I have it to sell. What is it that you\'re looking for?']);
  assert.equal(shops.length, 1, 'Farming Supplies');
  assert.deepEqual((await said('elstan', 5)).map((line) => line[2]), ['That\'s all, thanks.']);
});

test('skipping quest time alone cannot credit an unplanted crop; real growth triggers the next reminder',async(t)=>{
  const f=fixture(t,[3229,3473,0]);setStage(f,40);const g=garden();
  g.vset(f.p,968,1);g.setTimer(f.p,'lyra-accepted',Date.now()-60000);g.scheduleCropNotice(f.p);
  const from=f.tick();advance(f,40*60000);f.step(3);
  assert.deepEqual(f.messages(from),[]);assert.equal(f.varbit(968),1);
  grownQuestCrop(f,'lyra');f.step(3);
  assert.deepEqual(f.messages(from),['Perhaps I should check the onions that I planted for Lyra...']);
  assert.equal(f.varbit(968),2);
});

test('a Charm refusal on Elstan\'s deal shows the deal menu again (tick 908)', async (t) => {
  const f = fixture(t, [3055, 3304, 0]);
  setStage(f, 40);
  f.p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(6465, 1));
  await f.clickNpc(f.npc(npcId('elstan'), [3055, 3305, 0]), 1);
  const lines = await f.talk([1, 2, 3, 2, 2, 3]);
  const deal = ['Okay, I\'ll grow you some marigolds.', 'No, I don\'t have time to do that.',
    '[Charm] Are you sure you don\'t just want to give me the seeds now?'];
  const menus = lines.filter((line) => line[0] === 'options').map((line) => line[1]);
  assert.deepEqual(menus.at(-2), deal);
  assert.match(texts(lines).at(-1), /^Strange - there's this funny buzzing in my head/);
  assert.deepEqual(menus.at(-1), deal, 'the same menu again');
});

test('Elstan\'s "I have those marigolds for you." only while the player has marigolds (tick 3770)', async (t) => {
  for (const held of [true, false]) {
    const f = fixture(t, [3055, 3304, 0]);
    setStage(f, 40);
    garden().vset(f.p, 967, 1);
    if (held) f.p.getInventory().add(new core.Item(6010, 1));
    await f.clickNpc(f.npc(npcId('elstan'), [3055, 3305, 0]), 1);
    const [first] = await f.talk([]);
    assert.equal(first[0], 'options');
    assert.equal(first[1][0], held ? 'I have those marigolds for you.' : 'What did I agree to do for delphinium seeds?');
    assert.ok(!first[1].some((text) => /^If the player/.test(text)), 'no condition text as an option');
  }
});

const GARDENER_OPTIONS = ['Would you look after my crops for me?', 'Can you give me any farming advice?', 'Can you sell me something?', 'That\'s all, thanks.'];
/** Talks to a quest gardener at stage 40 (or `stage`); the lines up to and including the first menu, then `choices`. */
async function gardenerTalk(t, name, { stage = 40, varbits = {}, items = [], bank = [], grown, choices = [] } = {}) {
  const f = fixture(t, [3055, 3304, 0]);
  setStage(f, stage);
  for (const [id, value] of Object.entries(varbits)) garden().vset(f.p, Number(id), value);
  for (const id of items) f.p.getInventory().add(new core.Item(id, 1));
  for (const id of bank) f.p.getBank(0).add(new core.Item(id, 1), false);
  if (grown) { garden().setTimer(f.p, `${grown}-accepted`, Date.now() - 1000); grownQuestCrop(f, grown); }
  await f.clickNpc(f.npc(npcId(name), [3055, 3305, 0]), 1);
  return { f, lines: await f.talk(choices) };
}

test('a gardener talked to again opens one menu, the quest\'s question first (ticks 1451, 1770, 3765, 4744, 5740)', async (t) => {
  for (const [name, varbit, crop, waiting, ready] of [
    ['lyra', 968, 'lyra', 'What did you ask me to do?', 'Okay, I\'ve grown those onions like you asked.'],
    ['kragen', 971, 'kragen', 'What did you ask me to do?', 'Okay, I\'ve grown those cabbages like you asked.'],
  ]) {
    for (const grown of [undefined, crop]) {
      const { lines } = await gardenerTalk(t, name, { varbits: { [varbit]: 1 }, grown });
      assert.deepEqual(lines, [['options', [grown ? ready : waiting, ...GARDENER_OPTIONS]]], `${name}, ${grown ? 'grown' : 'growing'}`);
    }
  }
  const elstan = await gardenerTalk(t, 'elstan', { varbits: { 967: 1 }, items: [6010] });
  assert.deepEqual(elstan.lines, [['options', ['I have those marigolds for you.', ...GARDENER_OPTIONS]]], 'no reminder beside the marigolds');
});

test('the crops handed over from that menu give the seeds (ticks 4744, 5740)', async (t) => {
  const lyra = await gardenerTalk(t, 'lyra', { varbits: { 968: 1 }, grown: 'lyra', choices: [1] });
  assert.equal(lyra.lines[1][2], 'Okay, I\'ve grown those onions like you asked.');
  assert.deepEqual([lyra.f.amount(core.ItemIdentifiers.ORCHID_SEED), lyra.f.amount(core.ItemIdentifiers.ORCHID_SEED_2), lyra.f.varbit(968)], [3, 3, 3]);
  const kragen = await gardenerTalk(t, 'kragen', { varbits: { 971: 1 }, grown: 'kragen', choices: [1] });
  assert.equal(kragen.lines[1][2], 'Okay, I\'ve grown those cabbages like you asked.');
  assert.deepEqual([kragen.f.amount(core.ItemIdentifiers.SNOWDROP_SEED), kragen.f.varbit(971)], [4, 3]);
});

const REPLACED = () => [
  ['elstan', 967, 4, 982, [core.ItemIdentifiers.DELPHINIUM_SEED], 'Can I have some more delphinium seeds?', 4],
  ['lyra', 968, 3, [984, 986], [core.ItemIdentifiers.ORCHID_SEED, core.ItemIdentifiers.ORCHID_SEED_2], 'Can I have some more orchid seeds?', 3],
  ['kragen', 971, 3, 983, [core.ItemIdentifiers.SNOWDROP_SEED], 'Can I have some more snowdrop seeds?', 4],
];

test('replacement seeds only for lost ones: not while carried, banked or planted (Wiki, Elstan and Lyra; Kragen ours)', async (t) => {
  for (const [name, varbit, value, patches, seeds, question, amount] of REPLACED()) {
    const planted = Object.fromEntries([patches].flat().map((id) => [id, 4]));
    for (const [why, state] of [['carried', { items: seeds }], ['banked', { bank: seeds }], ['planted', { varbits: planted }]]) {
      const { lines } = await gardenerTalk(t, name, { ...state, varbits: { [varbit]: value, ...state.varbits } });
      assert.deepEqual(lines, [['options', GARDENER_OPTIONS]], `${name}, ${why}`);
    }
    const lost = await gardenerTalk(t, name, { varbits: { [varbit]: value }, choices: [1] });
    assert.deepEqual(lost.lines[0], ['options', [question, ...GARDENER_OPTIONS]], `${name}, lost`);
    for (const seed of seeds) assert.equal(lost.f.amount(seed), amount, `${name}'s seeds again`);
  }
});

test('Bernald asks how the grapes are once his seeds are planted, and replaces lost ones (Wiki)', async (t) => {
  const planted = await gardenerTalk(t, 'bernald', { varbits: { 988: 5, 987: 4 } });
  assert.equal(planted.lines[0][2], 'How are your grapes coming along?');
  assert.equal(planted.f.amount(core.ItemIdentifiers.VINE_SEED), 0);
  const lost = await gardenerTalk(t, 'bernald', { varbits: { 988: 5 } });
  assert.equal(lost.lines[0][2], 'Do you have any more Burthorpe Vine seeds?');
  assert.equal(lost.f.amount(core.ItemIdentifiers.VINE_SEED), 4);
});

test('the farming advice in a later talk returns to that menu', async (t) => {
  for (const [name, varbit, value, , , question] of REPLACED()) {
    const { lines } = await gardenerTalk(t, name, { varbits: { [varbit]: value }, choices: [3] });
    assert.equal(lines[1][2], 'Can you give me any farming advice?');
    assert.deepEqual(lines.at(-1), ['options', [question, ...GARDENER_OPTIONS]], name);
  }
});

test('a full pack gets each gardener\'s own refusal and nothing else (Wiki)', async (t) => {
  const full = Array(28).fill(952);
  const states = [...REPLACED().map(([name, varbit, value]) => [name, { [varbit]: value }, [1]]), ['bernald', { 988: 5 }, []]];
  for (const [name, varbits, choices] of states) {
    const { f, lines } = await gardenerTalk(t, name, { varbits, items: full, choices });
    assert.match(lines.at(-1)[2], /^I would give you some/, `${name}: ${JSON.stringify(lines)}`);
    assert.ok(lines.every(([kind, who]) => kind === 'options' || who === 'player' || who === npcId(name)), `${name} alone speaks`);
    assert.equal(f.amount(952), 28);
    for (const [id, value] of Object.entries(varbits)) assert.equal(f.varbit(Number(id)), value);
  }
});

test('after the quest the gardeners have their Farming talk again, with no quest seeds (ours)', async (t) => {
  for (const [name, varbit, value, , seeds, question] of [...REPLACED(), ['dantaera', 976, 0, 0, [], 'Do you know how I could grow a White Tree?']]) {
    const { f, lines } = await gardenerTalk(t, name, { stage: 60, varbits: { [varbit]: value } });
    const options = lines.filter((line) => line[0] === 'options').flatMap((line) => line[1]);
    assert.ok(options.includes('Would you look after my crops for me?'), `${name}: ${JSON.stringify(lines)}`);
    assert.ok(!options.includes(question), name);
    for (const seed of seeds) assert.equal(f.amount(seed), 0);
  }
});

test('King Roald at stage 50: "Not really." in his first menu; the quit branch ends "I thought you were going." (ticks 7733-7736, 7807-7812)', async (t) => {
  const f = fixture(t, [3223, 3471, 0]);
  setStage(f, 50);
  const roald = f.npc(npcId('king_roald'), [3224, 3471, 0]);
  await f.clickNpc(roald, 1);
  const lines = await f.talk([2]);
  assert.deepEqual(lines.find((line) => line[0] === 'options')[1], ['Would you like to follow me for a minute?', 'Not really.']);
  assert.deepEqual(texts(lines).slice(-2), ['Not really.', 'You will have to excuse me then. I am very busy as I have a kingdom to run!']);
  const g = fixture(t, [3223, 3471, 0]);
  setStage(g, 50);
  g.p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(6465, 1));
  await g.clickNpc(g.npc(npcId('king_roald'), [3224, 3471, 0]), 1);
  assert.deepEqual(texts(await g.talk([1, 2, 1])).slice(-6), ['And I\'ve had enough of peasantry! Get out of my castle!',
    'I thought you were going.', 'I was until you spoke to me again.', 'I\'m sorry, I\'ll stop speaking to you then.',
    'See you around.', 'Yes, see you later.']);
});

test('with everything grown and placed the Queen goes from "hard to believe" to "Oh yes, very nice" (ticks 7689-7690)', async (t) => {
  const f = fixture(t, [3231, 3478, 0]);
  setStage(f, 40);
  const g = garden();
  for (const [varbit, grown] of [[982, 7], [983, 7], [979, 7], [980, 7], [981, 7], [984, 7], [986, 7], [985, 8], [987, 7]]) g.vset(f.p, varbit, grown);
  g.vset(f.p, 963, 2);
  g.vset(f.p, 964, 2);
  await f.clickNpc(f.npc(npcId('queen_ellamaria'), [3231, 3477, 0]), 1);
  const said = texts(await f.talk([]));
  const at = said.findIndex((line) => line.startsWith('One finds that hard to believe.'));
  assert.ok(at >= 0, JSON.stringify(said));
  assert.match(said[at + 1], /^Oh yes, very nice, if a little yobbish\./);
  assert.ok(!said.some((line) => line.startsWith('One suggests you learn a little patience.')));
  const labels = new Set(f.since(0).filter((e) => e[1] === 'sendString' && /Ellamaria/.test(String(e[2]))).map((e) => e[2]));
  assert.deepEqual([...labels], ['Queen Ellamaria'], 'her name label on the Wiki\'s "Ellamaria:" lines too');
});

test('the unfinished patches: one per line, in live\'s order and names (ticks 6880-6897)', async (t) => {
  const f = fixture(t, [3231, 3478, 0]);
  setStage(f, 40);
  const g = garden();
  for (const varbit of [982, 984, 979, 987]) g.vset(f.p, varbit, 7); // delphiniums, pink orchids, red rose, vine grown
  for (const varbit of [983, 986, 980, 981, 985]) g.vset(f.p, varbit, 5);
  g.vset(f.p, 963, 2);
  g.vset(f.p, 964, 2);
  await f.clickNpc(f.npc(npcId('queen_ellamaria'), [3231, 3477, 0]), 1);
  const said = texts(await f.talk([]));
  assert.deepEqual(said.filter((line) => /finished growing\.$/.test(line)), [
    'I see that the yellow orchids haven\'t finished growing.',
    'Also, the snowdrops haven\'t finished growing.',
    'Thirdly, the white rosebush hasn\'t finished growing.',
    'Oh look, the pink rosebush hasn\'t finished growing.',
    'To add to that, the White Tree hasn\'t finished growing.',
  ]);
  assert.match(said.at(-1), /^One suggests you learn a little patience\./);
});

test('a rose grown under an older save (5-7 with no planting time) stays grown; only the picked-seeds 4 resets', async (t) => {
  const f = fixture(t, [3231, 3478, 0]);
  setStage(f, 40);
  const g = garden();
  g.vset(f.p, 979, 7);
  g.vset(f.p, 980, 4);
  g.refreshGrowth(f.p);
  assert.equal(g.vget(f.p, 979), 7);
  assert.equal(g.vget(f.p, 980), 0);
});

test('a second trolley click cannot replace an unfinished Big-push',async(t)=>{
  const f=await atLumbridgeStatue(t);
  await f.useOnLoc(6478,KING_STATUE,3231,3217);f.step(14);
  const trolley=trolleyOf(f);trolley.moveTo(new core.Location(3235,3226,0));trolley.needsPlacement=false;
  f.place(3234,3226);await f.clickNpc(trolley,4);await f.clickNpc(trolley,3);f.step(5);
  assert.deepEqual(at(trolley),[3239,3226],'the first four-tile route finishes unchanged');
});

async function audience(t, distance = 1, beforeClick) {
  const f = fixture(t, [3228, 3477 - distance, 0]);
  f.p.getSkillManager().setMaxLevel(core.Skill.FARMING, 25);
  f.p.getSkillManager().setCurrentLevel(core.Skill.FARMING, 25);
  QuestRuntime.getRegisteredQuests().find(q => q.key === 'creature_of_fenkenstrain').setStage(f.p, 7); // Already complete, with no queued reward popup.
  const queen = f.npc(npcId('queen_ellamaria'), [3228, 3477, 0]);
  if (beforeClick) await beforeClick(f);
  await openOffer(f, queen);
  return { ...f, queen };
}

async function openOffer(f, queen) {
  await f.clickNpc(queen, 1);
  const lines = await f.talk([1, 1, 1, 1, 1, 1, 1], { stop: l => l[0] === 'options' && l[1].includes('Yes.') });
  assert.deepEqual(lines.at(-1), ['options', ['Yes.', 'No.']]);
}

test('a full pack refuses the List without starting, then one free slot lets Yes start once', async t => {
  const f = await audience(t);
  const inventory = f.p.getInventory();
  for (let i = 0; i < 28; i++) inventory.add(new core.Item(952, 1));
  assert.equal(f.amount(952), 28);
  const check = (stage, count) => {
    assert.equal(quest.getStage(f.p), stage);
    assert.equal(f.messages().filter(m => /started a new quest.*Garden of Tranquillity/.test(m)).length, count);
    assert.equal(f.amount(I().LIST), count);
    assert.equal(core.World.getItems().filter(item => item.getItem().getId() === I().LIST
      && item.getPosition().equals(f.p.getLocation())).length, 0);
  };
  await f.choose(1);
  assert.match(f.read()[2], /do not appear to have room enough to carry it/);
  check(0, 0);
  await f.cont();
  f.step();
  assert.equal(f.sender.getChatboxGroupId(), -1);
  check(0, 0);

  inventory.delete(952, 1);
  assert.equal(f.amount(952), 27);
  await openOffer(f, f.queen);
  check(0, 0);
  await f.choose(1);
  check(10, 1);
});

const { CreationMenu } = require('../dist/game/model/menu/CreationMenu');
const mainTarget = (161 << 16) | 16;
const interruptions = {
  'move away': f => f.p.moveTo(new core.Location(3200, 3200, 0)),
  'same tile relocation': f => f.p.moveTo(f.p.getLocation().clone()),
  death: f => { f.p.setHitpoints(0); f.p.appendDeath(); },
  logout: f => { PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() }); f.p.setRegistered(false); },
  'forced movement': f => core.TaskManager.submit(new core.ForceMovementTask(f.p, 6,
    new core.ForceMovement(f.p.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0))),
  'amount prompt': f => { f.p.setEnteredAmountAction({ execute() {} }); f.sender.sendEnterAmountPrompt('How many?'); },
  bank: f => f.p.getBank(0).open(),
  modal: f => f.sender.sendSubInterface(mainTarget, 94, 0),
  creation: f => f.sender.sendCreationMenu(new CreationMenu('Make?', [1985], { execute() {} })),
  escape: f => f.send({ type: 'interface_close' }),
  walk: f => f.send({ type: 'move', x: 3228, y: 3475, running: false }),
  tablet: async f => {
    f.p.getInventory().add(new core.Item(I().VARROCK_TELEPORT, 1));
    await f.send({ type: 'inventory_action', itemId: I().VARROCK_TELEPORT, slot: f.slot(I().VARROCK_TELEPORT), widgetId: 149 << 16, option: 'Break' });
    assert.ok(f.p.isTeleportingReturn());
  },
  spell: async (f, blocked = false) => {
    f.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99);
    for (const name of ['LAW_RUNE', 'FIRE_RUNE', 'AIR_RUNE']) f.p.getInventory().add(new core.Item(I()[name], 3));
    const { widgetId } = core.CacheDefinitions.getSpellByName('Varrock Teleport');
    await f.send({ type: 'widget_action', widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 });
    assert.equal(f.p.isTeleportingReturn(), !blocked);
  },
};
for (const [name, interrupt] of Object.entries(interruptions)) {
  test('Ellamaria cannot accept a stale Yes after ' + name, async t => {
    const f = await audience(t);
    await interrupt(f);
    await f.send({ type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    f.step(2);
    assert.equal(quest.getStage(f.p), 0);
    assert.equal(f.amount(I().LIST), 0);
    if (name === 'bank') assert.ok(f.sender.isSubInterfaceOpen(12));
    if (name === 'modal') assert.equal(f.sender.getSubInterfaceAt(mainTarget)?.groupId, 94);
    if (name === 'creation') assert.ok(f.sender.isSubInterfaceOpen(270));
    if (name === 'amount prompt') assert.ok(f.sender.hasInputPrompt());
  });
}

test('Ellamaria answers from two, three and five tiles, even over another box', async t => {
  for (const distance of [2, 3, 5]) {
    const f = await audience(t, distance, f => f.p.getDialogueManager().startDialogues(
      new core.DialogueChainBuilder().add(new core.StatementDialogue(0, 'Another box'))));
    await f.choose(1);
    assert.equal(quest.getStage(f.p), 10);
    assert.equal(f.amount(I().LIST), 1);
  }
});

test('a called-off shutdown leaves the opening audience playable for both players', async t => {
  const a = await audience(t);
  const b = await audience(t);
  PM.emitServerShutdown({});
  await a.choose(1);
  await b.choose(2);
  assert.equal(quest.getStage(a.p), 10);
  assert.equal(a.amount(I().LIST), 1);
  assert.equal(quest.getStage(b.p), 0);
  assert.equal(b.amount(I().LIST), 0);
});

test('a different dialogue can take over the Queen’s menu', async t => {
  const f = await audience(t);
  f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.StatementDialogue(0, 'Another box')).add(new core.StatementDialogue(1, 'Next box')));
  f.step(2);
  assert.equal(f.read()[2], 'Another box');
  await f.cont();
  assert.equal(f.read()[2], 'Next box');
  assert.equal(quest.getStage(f.p), 0);
});

test('the Queen’s first line cannot be continued after relocation', async t => {
  const f = fixture(t, [3228, 3476, 0]);
  await f.clickNpc(f.npc(npcId('queen_ellamaria'), [3228, 3477, 0]), 1);
  f.step(2);
  assert.equal(f.sender.getChatboxGroupId(), 217);
  f.p.moveTo(new core.Location(3238, 3476, 0));
  await f.cont();
  assert.equal(f.sender.getChatboxGroupId(), -1);
});

test('Inventory preserves the Queen\'s menu and accepts Yes', async t => {
  const f = await audience(t);
  await f.send({ type: 'widget_action', widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
  f.step();
  assert.equal(quest.getStage(f.p), 0);
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.p)?.options, ['Yes.', 'No.']);
  await f.choose(1);
  assert.equal(quest.getStage(f.p), 10);
  assert.equal(f.amount(I().LIST), 1);
});

for (const [name, packet] of [
  ['run orb', { type: 'varp_transmit', varpId: 173, value: 1 }],
  ['emote', { type: 'widget_action', widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, slot: 2 }],
]) {
  test(name + ' dismisses the offer and a stale Yes does nothing', async t => {
    const f = await audience(t);
    await f.send(packet);
    f.step();
    assert.ok(!core.MultiChatboxPrompt.getPending(f.p));
    await f.send({ type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    assert.equal(quest.getStage(f.p), 0);
    assert.equal(f.amount(I().LIST), 0);
  });
}

for (const packet of [{ type: 'dialogue_amount', amount: 3 }, { type: 'dialogue_input', value: 'rose' }]) {
  test('Ellamaria cannot accept a stale Yes after answering ' + packet.type + ' on the same turn', async t => {
    const f = await audience(t);
    const answers = [];
    const action = { execute: value => answers.push(value) };
    if (packet.type === 'dialogue_amount') {
      f.p.setEnteredAmountAction(action);
      f.sender.sendEnterAmountPrompt('How many?');
    } else {
      f.p.setEnteredSyntaxAction(action);
      f.sender.sendEnterInputPrompt('What flower?');
    }
    assert.ok(f.sender.hasInputPrompt());
    await f.send(packet);
    assert.deepEqual(answers, [packet.amount ?? packet.value]);
    assert.equal(f.sender.hasInputPrompt(), false);
    await f.send({ type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    assert.equal(quest.getStage(f.p), 0);
    assert.equal(f.amount(I().LIST), 0);
  });
}

test('walk first, then use the List on Ellamaria', async t => {
  const f = fixture(t, [3228, 3476, 0]);
  setStage(f, 10);
  f.p.getInventory().adds(I().LIST, 1);
  const queen = f.npc(npcId('queen_ellamaria'), [3228, 3477, 0]);
  await f.send({ type: 'move', x: 3227, y: 3476, running: false });
  await f.send({ type: 'item_on_npc', targetIndex: queen.getIndex(), itemId: I().LIST, slot: f.slot(I().LIST), widgetId: 149 << 16 });
  f.step(3);
  assert.ok(f.sender.getChatboxGroupId() > 0);
  assert.equal(quest.getStage(f.p), 10);
});

const quizExits = {
  ...interruptions,
  walk: f => f.send({ type: 'move', x: 3090, y: 3255, running: false }),
  'real logout': f => f.p.onLogout(),
  'missing ring': f => f.p.getInventory().deleteNumber(I().RING_OF_CHAROS, 1),
  'closed bot modal': f => f.p.setInterfaceId(94).setInterfaceId(-1),
  'new busy': f => f.sender.sendVarbit(12393, 1),
  'packed busy': f => f.sender.sendConfig(3077, 1 << core.CacheDefinitions.getVarbit(12393).startBit),
  obstacle: f => require('../plugins/skills/agility/ObstacleRunner.Agility').run({ player: f.p }, [{ wait: 8 }], { busyVarbit: false }),
};
for (const type of ['ANCIENT', 'LUNAR', 'ARCEUUS', 'LEVER', 'LADDER_UP', 'PURO_PURO']) {
  quizExits[type] = f => core.TeleportHandler.teleport(f.p, new core.Location(3222, 3218, 0), core.TeleportType[type], false);
}
for (const [name, interrupt] of Object.entries(quizExits)) {
  for (const verdict of [false, true]) {
    test('stale ' + (verdict ? 'activation' : 'seventh answer') + ' after ' + name, async t => {
      const f = await diplomacy(t);
      for (let i = 0; i < 6; i++) {
        await f.quizClick(rightButton(i, onScreen(f).answers));
        f.step();
      }
      const last = rightButton(6, onScreen(f).answers);
      if (verdict) {
        await f.quizClick(last);
        await f.cont();
        await f.cont();
        assert.match(f.read()[2], /Congratulations/);
      }
      await interrupt(f);
      const busy = f.sender.getBusyWrites();
      if (verdict) await f.send({ type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 });
      else await f.quizClick(last);
      f.step();
      assert.equal(quest.getStage(f.p), verdict ? 30 : 10);
      assert.equal(f.amount(6465), 0);
      if (name.includes('busy')) assert.equal(f.sender.getBusyWrites(), busy);
      if (name === 'obstacle') assert.ok(f.p.getMovementQueue().isMovementBlocked());
      if (name === 'creation') assert.ok(f.sender.isSubInterfaceOpen(270));
      if (name === 'modal') assert.ok(f.sender.isSubInterfaceOpen(94));
      if (name === 'bank') assert.ok(f.sender.isSubInterfaceOpen(12));
    });
  }
}

for (const replace of [true, false]) {
  test('verdict cannot enchant after the chatbox is ' + (replace ? 'replaced' : 'closed'), async t => {
    const f = await diplomacy(t, 10, true);
    const ring = I().RING_OF_CHAROS;
    f.p.getInventory().adds(ring, 1);
    f.p.getBank(0).setItem(0, new core.Item(ring, 3));
    await answerAll(f, rightButton);
    await f.cont();
    await f.cont();
    f.step();
    assert.match(f.read()[2], /Congratulations/);
    const target = (162 << 16) | 568;
    const original = f.sender.getSubInterfaceAt(target);
    const replacement = replace ? f.sender.mountSubInterface(target, 231, 0) : undefined;
    if (!replace) assert.ok(f.sender.closeSubInterfaceMount(original));
    await f.send({ type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 });
    f.step();
    assert.equal(quest.getStage(f.p), 30);
    assert.equal(f.p.getEquipment().get(core.Equipment.RING_SLOT).getId(), ring);
    assert.equal(f.amount(ring), 1);
    assert.equal(f.amount(6465), 0);
    assert.equal(f.p.getBank(0).getAmount(ring), 3);
    assert.equal(f.sender.getSubInterfaceAt(target), replacement);
  });
}

test('a quiz click queued before question one cannot answer it', async t => {
  const f = fixture(t, [3089, 3255, 0]);
  setStage(f, 10);
  f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
  await f.clickNpc(f.npc(WOM(), [3088, 3255, 0]), 1);
  await f.talk([1], { stop: line => line[2] === 'Okay, go ahead...' });
  assert.equal(f.read()[2], 'Okay, go ahead...');
  await f.c.dispatch([
    { type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 },
    { type: 'widget_action', widgetId: QUIZ << 16, groupId: QUIZ, childId: 0, buttonNum: 1, simple: true },
  ]);
  f.c.processTurnPackets();
  assert.equal(f.sender.getChatboxGroupId(), QUIZ);
  assert.equal(onScreen(f).number, '1/7:');
  await f.quizClick(0);
  assert.equal(onScreen(f).number, '2/7:');
});

test('two Continues queued on 592 pass 568 too, and the quest goes on once', async t => {
  const f = await diplomacy(t, 10, true);
  await answerAll(f, rightButton);
  await f.cont();
  assert.match(f.read()[2], /Mmmm, it was close/);
  await f.c.dispatch(decodeClientPackets(Buffer.from('3eff7f00e70005'.repeat(2), 'hex')));
  f.c.processTurnPackets();
  assert.equal(quest.getStage(f.p), 40);
  assert.doesNotMatch(f.read()?.[2] ?? '', /Congratulations/);
});

test('a Continue queued on 568 before it is drawn again leaves it up', async t => {
  const f = await diplomacy(t, 10, true);
  await answerAll(f, rightButton);
  await f.cont();
  assert.match(f.read()[2], /Mmmm, it was close/);
  const click = { type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 };
  await f.c.dispatch([{ ...click }]);
  f.c.processTurnPackets();
  assert.equal(quest.getStage(f.p), 30);
  assert.match(f.read()[2], /Congratulations/);
  assert.equal(f.sender.getChatboxGroupId(), 231);
  await f.c.dispatch([{ ...click }]);
  f.p.getDialogueManager().refreshCurrent();
  f.c.processTurnPackets();
  assert.equal(quest.getStage(f.p), 30);
  assert.match(f.read()[2], /Congratulations/);
  await f.send(click);
  assert.equal(quest.getStage(f.p), 40);
});

test('duplicate quiz packets advance once and a replacement 133 stays open', async t => {
  const f = await diplomacy(t, 30);
  await f.quizClick(0);
  await f.quizClick(0);
  assert.equal(onScreen(f).number, '2/7:');
  f.step();
  f.sender.sendChatboxInterface(QUIZ);
  await f.quizClick(1);
  f.step();
  assert.equal(onScreen(f).number, '2/7:');
  assert.equal(f.sender.getChatboxGroupId(), QUIZ);
});

test('the quiz survives Inventory and a cancelled shutdown', async t => {
  const f = await diplomacy(t);
  PM.emitServerShutdown({});
  await f.send({ type: 'widget_action', widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
  await answerAll(f, rightButton);
  await f.talk();
  assert.equal(quest.getStage(f.p), 40);
});

for (const type of ['dialogue_input', 'dialogue_amount']) {
  test('same-turn ' + type + ' takes over the retake menu and the quiz', async t => {
    for (const menu of [true, false]) {
      const f = fixture(t, [3089, 3255, 0]);
      setStage(f, 30);
      f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
      await f.clickNpc(f.npc(WOM(), [3088, 3255, 0]), 1);
      await f.talk(menu ? [] : [1]);
      assert.equal(f.sender.getChatboxGroupId(), menu ? 219 : QUIZ);
      const answers = [];
      const action = { execute: x => answers.push(x) };
      if (type === 'dialogue_amount') {
        f.p.setEnteredAmountAction(action);
        f.sender.sendEnterAmountPrompt('How many?');
      } else {
        f.p.setEnteredSyntaxAction(action);
        f.sender.sendEnterInputPrompt('Which flower?');
      }
      await f.send({ type, value: 'rose', amount: 3 });
      assert.deepEqual(answers, [type === 'dialogue_amount' ? 3 : 'rose']);
      if (menu) await f.choose(1);
      else await f.quizClick(0);
      f.step();
      assert.equal(f.sender.getChatboxGroupId(), -1);
      assert.equal(quest.getStage(f.p), 30);
    }
  });
}

test('an interrupted pass and malformed old stage 30 saves require a fresh test', async t => {
  for (const saved of ['null', '{"f":[]}', '{"f":{"quiz":"pass"}}']) {
    const f = fixture(t, [3089, 3255, 0]);
    f.p.setAttribute(STATE, saved);
    setStage(f, 30);
    f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
    const npc = f.npc(WOM(), [3088, 3255, 0]);
    await f.clickNpc(npc, 1);
    await f.talk([1]);
    await answerAll(f, rightButton);
    await f.send({ type: 'interface_close' });
    f.step();
    await f.clickNpc(npc, 1);
    await f.talk([1]);
    await answerAll(f, wrongButton);
    await f.talk([2]);
    assert.equal(quest.getStage(f.p), 30);
    assert.equal(f.amount(6465), 0);
  }
});

for (const group of [219, QUIZ]) {
  test('a replacement mount of group ' + group + ' keeps the chatbox', async t => {
    const f = fixture(t, [3089, 3255, 0]);
    setStage(f, 30);
    f.p.getInventory().adds(I().RING_OF_CHAROS, 1);
    await f.clickNpc(f.npc(WOM(), [3088, 3255, 0]), 1);
    await f.talk(group === QUIZ ? [1] : []);
    f.step();
    assert.equal(f.sender.getChatboxGroupId(), group);
    const target = (162 << 16) | 568;
    const replacement = f.sender.mountSubInterface(target, group, 0);
    if (group === QUIZ) await f.quizClick(1);
    else await f.send({ type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    f.step();
    assert.equal(f.sender.getSubInterfaceAt(target), replacement);
    assert.equal(quest.getStage(f.p), 30);
    assert.equal(f.current(), undefined);
  });
}

const gardenExits = {
  ...quizExits,
  minimap: f => f.sender.sendVarbit(6719, 2),
  interface: f => f.p.interactionCleared('interface'),
  stopCalledOff: () => PM.emitServerShutdown({ timestamp: Date.now() }),
  'world logout': f => {
    f.p.requestLogout();
    f.worldStep(2);
    assert.equal(f.p.isRegistered(), false);
  },
};
delete gardenExits['missing ring'];
// The movement hold prevents casting a spell. Direct teleport starts are covered separately.
delete gardenExits.spell;

test('the vine hold prevents a spell teleport from starting', async t => {
  const f = await beginTreatment(t);
  await interruptions.spell(f, true);
  f.step(7);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

async function beginTreatment(t, id = 6036) {
  const f = atVines(t, id === 6036 ? 1 : 3, [id]);
  await f.useOnLoc(id, 9254, 2915, 3534);
  for (let i = 0; i < 4 && !f.log.some(e => e[1] === 'anim' && e[2] === 2288); i++) f.step();
  assert.ok(f.log.some(e => e[1] === 'anim' && e[2] === 2288));
  return f;
}

for (const [name, interrupt] of Object.entries(gardenExits)) {
  test('vine treatment stops on ' + name, async t => {
    const f = await beginTreatment(t);
    await interrupt(f);
    f.step(7);
    assert.equal(f.amount(229), 0);
    assert.equal(garden().vget(f.p, 988), 1);
  });
}

for (const id of [6036, 6468]) {
  test('vine treatment leaves a replacement bottle alone ' + id, async t => {
    const f = await beginTreatment(t, id);
    const replacement = new core.Item(id, 1);
    f.p.getInventory().setItem(0, replacement);
    f.step(7);
    assert.equal(f.p.getInventory().getItems()[0], replacement);
    assert.equal(f.amount(229), 0);
    assert.ok(await treatVines(f, id) !== undefined);
    assert.equal(f.amount(229), 1);
  });
}

test('decimal saved Bernald step accepts plant cure and writes a numeric step', async t => {
  const f = fixture(t, [2915, 3533, 0]);
  f.p.setAttribute(STATE, JSON.stringify({ v: { 988: '1' } }));
  setStage(f, 40);
  f.p.getInventory().adds(6036, 1);
  assert.notEqual(await treatVines(f, 6036), undefined);
  assert.equal(f.amount(6036), 0);
  assert.equal(f.amount(229), 1);
  assert.equal(JSON.parse(f.p.getAttribute(STATE)).v[988], 2);
});

test('a malformed saved vine step cannot spend plant cure', async t => {
  const f = fixture(t, [2915, 3533, 0]);
  f.p.setAttribute('quest.garden_of_tranquillity.state', JSON.stringify({ v: { 988: [1] } }));
  setStage(f, 40);
  f.p.getInventory().adds(6036, 1);
  await f.useOnLoc(6036, 9254, 2915, 3534);
  f.step(10);
  assert.equal(f.amount(6036), 1);
});

test('the vine treatment owns busy from the next tick to the vial swap', async t => {
  const f = await beginTreatment(t);
  assert.ok(f.p.getMovementQueue().isMovementBlocked());
  f.step(1);
  assert.equal(f.varbit(12393), 1);
  f.step(5);
  assert.equal(f.varbit(12393), 0);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.amount(229), 1);
});

async function startThrow(t) {
  const f = fixture(t, [3083, 3503, 0]);
  setStage(f, 40);
  garden().vset(f.p, 977, 1);
  f.p.getInventory().adds(6465, 1);
  await f.useOnLoc(6465, 884, 3084, 3502);
  for (let i = 0; i < 4 && !f.log.some(e => e[1] === 'anim' && e[2] === 832); i++) f.step();
  assert.ok(f.log.some(e => e[1] === 'anim' && e[2] === 832));
  return f;
}

for (const [name, interrupt] of Object.entries(gardenExits)) {
  test('well recovery stops on ' + name, async t => {
    const { f, cast } = await castWith(t, [0]);
    assert.ok(cast !== undefined);
    await interrupt(f);
    f.step(9);
    assert.equal(garden().vget(f.p, 966), 1);
    assert.equal(f.amount(6465), 0);
  });
}

for (const elapsed of [0, 1, 2, 3]) {
  for (const name of ['world logout', 'stopCalledOff', 'interface']) {
    test('well throw interrupted by ' + name + ' after ' + elapsed, async t => {
      const f = await startThrow(t);
      f.step(elapsed);
      await gardenExits[name](f);
      f.step(5);
      assert.equal(f.amount(6465), elapsed ? 0 : 1);
      assert.equal(garden().vget(f.p, 966), elapsed ? 1 : 0);
      assert.ok(!f.messages(0).includes('You hear a splash from far below.'));
    });
  }
}

test('a replacement ring cannot be thrown and a replacement rod cannot catch', async t => {
  const f = await startThrow(t);
  f.p.getInventory().setItem(0, new core.Item(6465, 1));
  f.step(6);
  assert.equal(f.amount(6465), 1);
  assert.equal(garden().vget(f.p, 966), 0);
  const { f: angler } = await castWith(t, [0]);
  angler.step(5);
  angler.p.getInventory().setItem(0, new core.Item(307, 1));
  angler.step(5);
  assert.equal(angler.varbit(966), 1);
  assert.equal(angler.amount(6465), 0);
});

async function readyShoot(t) {
  const f = fixture(t, [3007, 3496, 0]);
  setStage(f, 40);
  garden().vset(f.p, 976, 1);
  f.p.getInventory().adds(7409, 1);
  await f.useOnLoc(7409, 9263, 3007, 3497);
  for (let i = 0; i < 4 && !f.read(); i++) f.step();
  assert.equal(f.read()?.[0], 'player');
  return f;
}

for (const [name, interrupt] of Object.entries(gardenExits)) {
  test('White Tree cutting stops on ' + name, async t => {
    const f = await readyShoot(t);
    await f.cont();
    assert.ok(f.log.some(e => e[1] === 'anim' && e[2] === 2570));
    await interrupt(f);
    f.step(6);
    assert.equal(garden().vget(f.p, 976), 1);
    assert.equal(f.amount(6461), 0);
  });
}

for (const before of [true, false]) {
  test('cutting needs the original secateurs ' + (before ? 'on Continue' : 'at delivery'), async t => {
    const f = await readyShoot(t);
    if (!before) await f.cont();
    f.p.getInventory().setItem(0, new core.Item(7409, 1));
    if (before) await f.cont();
    f.step(6);
    assert.equal(f.varbit(976), 1);
    assert.equal(f.amount(6461), 0);
  });
}

test('White Tree checks room again when the shoot is cut', async t => {
  const f = await readyShoot(t);
  await f.cont();
  for (let i = 1; i < 28; i++) f.p.getInventory().setItem(i, new core.Item(1511, 1));
  f.step(6);
  assert.equal(f.varbit(976), 1);
  assert.equal(f.amount(6461), 0);
});

async function gardenDeal(t, name, choices, stop) {
  const f = fixture(t, [3055, 3304, 0]);
  setStage(f, 40);
  if (name === 'alain') garden().vset(f.p, 988, 2);
  else f.p.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(6465, 1));
  f.p.getInventory().adds(1511, 1);
  await f.clickNpc(f.npc(name === 'alain' ? core.NpcIdentifiers.ALAIN : npcId(name), [3055, 3305, 0]), 1);
  const lines = await f.talk(choices, { stop: line => stop && String(line[2]).startsWith(stop) });
  return { f, lines };
}

for (const [name, choices, bit, before, after, question] of [
  ['dantaera', [1, 2, 2, 2], 976, 0, 1, 'Then will you allow'],
  ['alain', [1, 1], 988, 2, 3, 'Do you mean the rune essence'],
]) {
  test(name + ' unlocks the next step on the answer, with an occupied Inventory tab', async t => {
    const { f } = await gardenDeal(t, name, choices, question);
    assert.ok(f.read()?.[2]?.startsWith(question));
    assert.equal(garden().vget(f.p, bit), before);
    assert.equal(f.p.getInventory().getItems()[0].getId(), 1511);
    await f.send({ type: 'widget_action', widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
    f.step();
    assert.ok(f.read()?.[2]?.startsWith(question));
    await f.cont();
    assert.equal(garden().vget(f.p, bit), after);
  });
}

test("Music tab mode changes leave Dantaera's question answerable", async t => {
  const { f } = await gardenDeal(t, 'dantaera', [1, 2, 2, 2], 'Then will you allow');
  const question = f.read();
  assert.match(question[2], /^Then will you allow/);
  assert.equal(f.p.getAudioSettings()[18], 0);
  await f.send({ type: 'widget_action', widgetId: (239 << 16) | 15, groupId: 239, childId: 15,
    buttonNum: 1, opId: 1, slot: -1, itemId: -1 });
  f.step();
  assert.equal(f.p.getAudioSettings()[18], 1);
  assert.deepEqual(f.read(), question);
  assert.equal(garden().vget(f.p, 976), 0);
  await f.cont();
  assert.equal(garden().vget(f.p, 976), 1);
});

for (const [name, choices, bit, heads] of [
  ['kragen', [1, 2, 2, 2, 2, 2, 1], 971, [554,614,588,614,588,589,588,612,588,569,588,590,588,590,589,590,568]],
  ['lyra', [1, 1, 2, 2, 2, 2, 2, 2, 1], 968, [588,590]],
  ['bernald', [2, 1], 988, [588,568]],
  ['dantaera', [1, 2, 2, 2], 976, [590]],
  ['alain', [1, 1], 988, [588,590,590,554,588,613,592,590,588,588,591,588,574,567]],
]) {
  test(name + ' shows the recorded expressions in order', async t => {
    const { f, lines } = await gardenDeal(t, name, choices);
    assert.equal(f.varbit(bit), name === 'alain' ? 3 : 1, JSON.stringify(lines.slice(-2)));
    assert.deepEqual(f.log.filter(e => e[1] === 'sendInterfaceAnimation').map(e => e[3]).slice(-heads.length), heads);
  });
}

test('a Continue queued before the shoot line was redrawn cannot cut', async t => {
  const f = await readyShoot(t);
  const packet = { type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 };
  await f.c.dispatch([packet]);
  f.p.getDialogueManager().refreshCurrent();
  f.c.processTurnPackets();
  f.step(5);
  assert.equal(f.amount(6461), 0);
  assert.equal(f.read()?.[0], 'player');
  await f.cont();
  f.step(5);
  assert.equal(f.amount(6461), 1);
});

for (const type of ['dialogue_input', 'dialogue_amount']) for (const ticks of [0, 1]) {
  test('Dantaera leaves ' + type + ' intact after ' + ticks + ' ticks', async t => {
    const { f } = await gardenDeal(t, 'dantaera', [1, 2, 2, 2], 'Then will you allow');
    assert.match(f.read()[2], /Then will you allow/);
    const answers = [];
    const action = { execute: value => answers.push(value) };
    if (type === 'dialogue_amount') {
      f.p.setEnteredAmountAction(action);
      f.sender.sendEnterAmountPrompt('How many?');
    } else {
      f.p.setEnteredSyntaxAction(action);
      f.sender.sendEnterInputPrompt('Which flower?');
    }
    f.step(ticks);
    await f.send({ type, value: 'rose', amount: 3 });
    assert.deepEqual(answers, [type === 'dialogue_amount' ? 3 : 'rose']);
    await f.send({ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 });
    f.step();
    assert.equal(garden().vget(f.p, 976), 0);
    assert.equal(f.read(), null);
  });
}

test('a replacement chatbox survives the old shoot Continue', async t => {
  const f = await readyShoot(t);
  await f.c.dispatch([{ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 }]);
  f.sender.sendChatboxInterface(217);
  f.c.processTurnPackets();
  f.step(6);
  assert.equal(f.sender.getChatboxGroupId(), 217);
  assert.equal(f.amount(6461), 0);
});

for (const elapsed of [0, 1, 2, 3, 4, 5]) {
  test('a cancelled stop leaves the vines usable at +' + elapsed, async t => {
    const f = await beginTreatment(t);
    f.step(elapsed);
    gardenExits.stopCalledOff();
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.varbit(12393), 0);
    f.step(7);
    assert.equal(f.amount(6036), 1);
    assert.ok(await treatVines(f, 6036) !== undefined);
    assert.equal(f.amount(229), 1);
  });
}

function cancelForcedMove(f, ticks) {
  const move = new core.ForceMovementTask(f.p, 6,
    new core.ForceMovement(f.p.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0));
  core.TaskManager.submit(move);
  f.step(ticks);
  move.stop();
}

for (const [elapsed, ticks] of [[0, 1], [1, 1], [0, 0], [2, 0]]) {
  const when = ' at +' + elapsed + ' for ' + ticks + ' ticks';
  test('cancelled force stops treatment and allows retry' + when, async t => {
    const f = await beginTreatment(t);
    f.step(elapsed);
    cancelForcedMove(f, ticks);
    f.step(7);
    assert.equal(f.amount(6036), 1);
    assert.equal(f.varbit(12393), 0);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    await treatVines(f, 6036);
    assert.equal(f.amount(229), 1);
  });

  test('cancelled force stops a winning cast' + when, async t => {
    const { f, cast } = await castWith(t, [0]);
    assert.equal(cast, f.tick());
    f.step(elapsed);
    cancelForcedMove(f, ticks);
    f.step(9);
    assert.equal(f.amount(6465), 0);
    assert.equal(garden().vget(f.p, 966), 1);
    await f.useOnLoc(307, 884, 3084, 3502);
    f.step(12);
    assert.equal(f.amount(6465), 1);
  });

  test('cancelled force stops the splash' + when, async t => {
    const f = await startThrow(t);
    f.step(elapsed);
    cancelForcedMove(f, ticks);
    f.step(6);
    assert.equal(f.amount(6465), elapsed ? 0 : 1);
    assert.equal(garden().vget(f.p, 966), elapsed ? 1 : 0);
    assert.ok(!f.log.some(e => e[1] === 'sendSound' && e[2] === 1658));
  });

  test('cancelled force stops the cut' + when, async t => {
    const f = await readyShoot(t);
    await f.cont();
    f.step(elapsed);
    cancelForcedMove(f, ticks);
    f.step(6);
    assert.equal(f.amount(6461), 0);
    assert.equal(garden().vget(f.p, 976), 1);
  });
}

test('cancelled force between fishing rolls prevents a later catch', async t => {
  const { f } = await castWith(t, [0.99, 0]);
  f.step(8);
  cancelForcedMove(f, 1);
  f.step(5);
  assert.equal(f.amount(6465), 0);
  assert.equal(garden().vget(f.p, 966), 1);
});

test('decimal saved well steps allow a throw from zero and a cast at both upper bounds', async t => {
  const f = fixture(t, [3083, 3503, 0]);
  f.p.setAttribute(STATE, JSON.stringify({ v: { 977: '2', 966: '0' } }));
  setStage(f, 40);
  f.p.getInventory().adds(6465, 1);
  await f.useOnLoc(6465, 884, 3084, 3502);
  f.step(10);
  assert.equal(f.amount(6465), 0);
  assert.equal(JSON.parse(f.p.getAttribute(STATE)).v[966], 1);

  f.p.setAttribute(STATE, JSON.stringify({ v: { 977: '2', 966: '1' } }));
  f.p.getInventory().adds(307, 1);
  await f.useOnLoc(307, 884, 3084, 3502);
  f.step(4);
  assert.ok(f.log.some(e => e[1] === 'anim' && e[2] === 622));
});

for (const [bit, item, max] of [[977, 6465, 2], [966, 307, 1]]) {
  test('malformed well step ' + bit + ' refuses use without a hook error or dialogue', async t => {
    const errors = t.mock.method(console, 'error', () => {});
    for (const value of [
      { toString: null }, [1], true, null, -1, 1.5, max + 1, 999,
      '-1', String(max + 1), '99', ' 1 ', '+1', '1.5', '0x1', '1e0', '',
    ]) {
      const f = fixture(t, [3083, 3503, 0]);
      const saved = JSON.stringify({ v: { 977: 1, [bit]: value } });
      f.p.setAttribute(STATE, saved);
      setStage(f, 40);
      f.p.getInventory().adds(item, 1);
      await f.useOnLoc(item, 884, 3084, 3502);
      f.step(10);
      assert.equal(errors.mock.callCount(), 0);
      assert.equal(f.p.getAttribute(STATE), saved);
      assert.equal(f.amount(item), 1);
      assert.ok(!f.log.some(e => e[1] === 'sendChatboxInterface'));
      assert.equal(f.read(), null);
    }
  });
}

for (const [name, choices, bit, before, question] of [
  ['dantaera', [1, 2, 2, 2], 976, 0, 'Then will you allow'],
  ['alain', [1, 1], 988, 2, 'Do you mean the rune essence'],
]) {
  for (const wait of [0, 1]) {
    test(name + ' loses a queued answer but a new owner can continue at +' + wait, async t => {
      const { f } = await gardenDeal(t, name, choices.slice(), question);
      assert.ok(f.read()?.[2]?.startsWith(question));
      await f.c.dispatch([{ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 }]);
      f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
        .add(new core.StatementDialogue(0, 'Replacement')).add(new core.StatementDialogue(1, 'Next')));
      f.c.processTurnPackets();
      f.step(wait);
      assert.equal(f.read()?.[2], 'Replacement');
      await f.cont();
      assert.equal(f.read()?.[2], 'Next');
      assert.equal(garden().vget(f.p, bit), before);
    });
  }

  for (const logout of [true, false]) {
    test(name + ' queued answer lost on ' + (logout ? 'logout request' : 'instant force cancellation'), async t => {
      const { f } = await gardenDeal(t, name, choices.slice(), question);
      assert.ok(f.read()?.[2]?.startsWith(question));
      await f.c.dispatch([{ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 }]);
      if (logout) {
        f.p.requestLogout();
        assert.ok(f.p.isLeavingWorld());
      } else cancelForcedMove(f, 0);
      f.c.processTurnPackets();
      f.worldStep(2);
      if (logout) assert.equal(f.p.isRegistered(), false);
      const saved = JSON.parse(f.p.getAttribute(STATE) || '{}');
      assert.equal(saved.v?.[bit] ?? 0, before);
    });
  }
}

for (const wait of [0, 1]) {
  test('queued Kragen option cannot answer a replacement prompt, fresh reply at +' + wait, async t => {
    const { f } = await gardenDeal(t, 'kragen', []);
    assert.equal(f.sender.getChatboxGroupId(), 219);
    const click = { type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: 1 };
    await f.c.dispatch([{ ...click }]);
    let replies = 0;
    assert.ok(core.MultiChatboxPrompt.showPrompt('test', f.p, 'Replacement', ['Answer', () => { replies++; }, 'Leave', () => {}]));
    f.c.processTurnPackets();
    assert.equal(replies, 0);
    f.step(wait);
    await f.send({ ...click });
    assert.equal(replies, 1);
  });
}

const otherScene = () => require('../plugins/quests/QuestScenes').createQuestScenes(PM.createApi('OtherScene'));

async function startPlacement(t, distance = 1) {
  const f = fixture(t, [3231, 3479 + distance, 0]);
  setStage(f, 40);
  garden().vset(f.p, 963, 1);
  garden().vset(f.p, 965, 1);
  garden().spawnTrolley(f.p, 3231, 3479);
  const trolley = trolleyOf(f);
  await f.clickNpc(trolley, 5);
  for (let i = 0; i < 12 && !animsSince(f, 0).some(([, id]) => id === 2572); i++) f.step();
  assert.ok(animsSince(f, 0).some(([, id]) => id === 2572));
  return { ...f, trolley };
}

for (const distance of [1, 2, 3, 5]) {
  test('Saradomin Place holds busy from push to trolley return from ' + distance + ' tiles', async t => {
    const f = await startPlacement(t, distance);
    const push = f.tick();
    await f.clickNpc(f.trolley, 5);
    f.step(5);
    assert.deepEqual(f.varbitLog(12393, push), [[push, 1], [push + 4, 0]]);
    assert.deepEqual(f.varbitLog(963, push).slice(-1), [[push + 2, 2]]);
    assert.deepEqual(animsSince(f, push), [[0, 2572], [3, 827]]);
    assert.deepEqual(soundsSince(f, push), [[2, 1130, 0]]);
    assert.equal(f.amount(6478), 1);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });
}

for (const [name, interrupt] of Object.entries({
  ...interruptions,
  teleport: quizExits.ANCIENT,
  'cancelled force': f => cancelForcedMove(f, 0),
  'another scene': f => otherScene().controls(f.p, true, true),
  'cart moved': f => f.trolley.moveTo(new core.Location(3231, 3481, 0)),
  'new cart': f => garden().spawnTrolley(f.p, 3231, 3479),
  'stage changed': f => setStage(f, 50),
  'cargo changed': f => garden().vset(f.p, 965, 2),
})) {
  if (['escape', 'walk', 'spell', 'tablet', 'amount prompt', 'bank', 'modal', 'creation', 'logout'].includes(name)) continue;
  test('Saradomin Place cancelled before the statue goes up on ' + name, async t => {
    const f = await startPlacement(t);
    f.step();
    await interrupt(f);
    f.step(5);
    assert.notEqual(garden().vget(f.p, 963), 2);
    assert.equal(f.amount(6478), 0);
    assert.equal(f.messages().some(line => line.includes('on the plinth')), false);
    if (name === 'another scene') {
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), true);
      otherScene().controls(f.p, false);
    }
  });
}

/** The three items that hold the player for a few ticks anywhere, each from the last backpack slot. */
const useItem = (f, id, option) => {
  f.p.getInventory().setItem(27, new core.Item(id, 1));
  return f.send({ type: 'inventory_action', itemId: id, slot: 27, widgetId: 149 << 16, option });
};
const holdingItems = {
  'a bullroarer swung': f => useItem(f, 716, 'Swing'),
  'a dossier read': f => useItem(f, 9589, 'Read'),
  'a corpse buried': f => useItem(f, 610, 'Bury'),
};
for (const [name, use] of Object.entries(holdingItems)) holdingItems[name] = async f => {
  const queue = f.p.getMovementQueue(), before = queue.getBlockMovementGeneration();
  await use(f);
  assert.notEqual(queue.getBlockMovementGeneration(), before, 'the item holds the player');
};

const playOn = {
  'an amount prompt': interruptions['amount prompt'],
  'a bank': interruptions.bank,
  'a modal': interruptions.modal,
  'a creation menu': interruptions.creation,
  'All Settings': f => openAllSettings(f),
  'another busy': f => f.sender.sendVarbit(12393, 1),
  'another hold': f => f.p.getMovementQueue().setBlockMovement(true),
  ...holdingItems,
  'a walk after the bullroarer': async f => {
    await holdingItems['a bullroarer swung'](f);
    f.step();
    await f.send({ type: 'move', x: 3234, y: 3482, running: false });
  },
};
for (const [name, act] of Object.entries(playOn)) for (const elapsed of [0, 1, 2, 3]) for (const last of [false, true]) {
  test('Place finishes with its message, ' + name + ' at +' + elapsed + ', last statue ' + last, async t => {
    const f = await startPlacement(t);
    if (last) garden().vset(f.p, 964, 2);
    const push = f.tick();
    f.step(elapsed);
    await act(f);
    f.step(5 - elapsed);
    assert.deepEqual(f.varbitLog(963, push).slice(-1), [[push + 2, 2]]);
    assert.deepEqual(f.messages(push).filter(line => line.includes('on the plinth')), ['You place the statue of Saradomin on the plinth.']);
    assert.equal(f.amount(6478), last ? 0 : 1);
    assert.ok(!garden().trolleyOf(f.p));
    f.step(12);
    assert.equal(f.amount(6478), last ? 0 : 1);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), name === 'another hold');
    await f.send(closeWindow());
    assert.equal(f.varbit(12393), name === 'another busy' ? 1 : 0);
  });
}

for (const elapsed of [0, 1, 2, 3]) for (const last of [false, true]) {
  test('a server stop at +' + elapsed + ' of Place saves the statue placed, and Place goes on if it is called off' + ', last statue ' + last, async t => {
    const f = await startPlacement(t);
    if (last) garden().vset(f.p, 964, 2);
    const push = f.tick();
    f.step(elapsed);
    PM.emitServerShutdown({});
    // A stop that completes saves the player here, with no logout.
    assert.deepEqual([garden().vget(f.p, 963), garden().vget(f.p, 965), f.amount(6478)], [2, 0, last ? 0 : 1]);
    f.step(5 - elapsed);
    assert.deepEqual(f.varbitLog(963, push).slice(-1), [[push + Math.min(elapsed, 2), 2]]);
    assert.deepEqual(f.messages(push).filter(line => line.includes('on the plinth')), ['You place the statue of Saradomin on the plinth.']);
    assertSettled(f);
    assert.equal(f.amount(6478), last ? 0 : 1);
  });

  // The world drops a lost connection on its own turn: the next tick's tasks may run before the logout, or not.
  for (const between of [0, 1]) {
    test('a connection lost at +' + elapsed + ' of Place, out ' + between + ' tick(s) later, places the statue, last statue ' + last, async t => {
      const f = await startPlacement(t);
      if (last) garden().vset(f.p, 964, 2);
      f.step(elapsed);
      f.p.requestLogout();
      f.step(between);
      PM.emitPlayerDisconnect({ player: f.p, username: f.p.getUsername(), source: 'removed' });
      interruptions.logout(f);
      assertSettled(f);
      assert.equal(garden().vget(f.p, 963), 2);
      assert.equal(garden().vget(f.p, 965), 0);
      assert.equal(f.amount(6478), last ? 0 : 1);
      f.step(5);
      assert.equal(f.amount(6478), last ? 0 : 1);
    });
  }
}

async function queenTail(t, line = 4) {
  const f = fixture(t, [3223, 3471, 0]);
  f.p.setAttribute(STATE, JSON.stringify({ f: { roald: true } }));
  setStage(f, 50);
  const king = f.npc(npcId('king_roald'), [3224, 3471, 0]);
  await f.clickNpc(king, 1);
  for (let i = 0; i < 195 && !f.read()?.[2]?.startsWith?.('Excuse my husband'); i++) {
    f.p.needsPlacement = false;
    f.step();
  }
  assert.match(f.read()?.[2] ?? '', /^Excuse my husband/);
  for (let i = 1; i < line; i++) await f.cont();
  if (line === 4) assert.match(f.read()?.[2] ?? '', /proved invaluable/);
  return f;
}

const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
/** Close a window: the client's own packet. */
const closeWindow = () => decodeClientPackets(Buffer.from('37', 'hex'))[0];
/** Open All Settings from the settings tab, a window that leaves the player free to play. */
const openAllSettings = async f => {
  const frame = Buffer.from('5b00000000ffffffff01', 'hex');
  frame.writeInt32BE(core.CacheDefinitions.getComponentId('settings_side:settings_open'), 1);
  await f.send(decodeClientPackets(frame)[0]);
  assert.equal(f.p.getInterfaceId(), 134);
};
/** A window that sets busy, as the diary journal does. */
const openBusyWindow = f => f.sender.setBusyModal(true).sendSubInterface(mainTarget, 94, 0);

// The garden is back at +178, the side tabs at +187 and the Queen speaks at +189.
for (const [name, elapsed, open, close] of [
  ...[176, 178, 182, 186].map(at => ['a close click at +' + at, at, null, true]),
  ...[187, 188].flatMap(at => [
    ['All Settings opened at +' + at, at, openAllSettings, false],
    ['All Settings opened and closed at +' + at, at, openAllSettings, true],
  ]),
  ...[182, 187].flatMap(at => [
    ['a busy window opened at +' + at, at, openBusyWindow, false],
    ['a busy window opened and closed at +' + at, at, openBusyWindow, true],
  ]),
]) {
  test(name + ' of the finale leaves the Queen her lines', async t => {
    const f = fixture(t, [3223, 3471, 0]);
    f.p.setAttribute(STATE, JSON.stringify({ f: { roald: true } }));
    setStage(f, 50);
    await f.clickNpc(f.npc(npcId('king_roald'), [3224, 3471, 0]), 1);
    const play = ticks => { for (let i = 0; i < ticks; i++) { f.p.needsPlacement = false; f.step(); } };
    play(elapsed);
    assert.doesNotMatch(f.read()?.[2] ?? '', /^Excuse my husband/);
    await open?.(f);
    if (close) await f.send(closeWindow());
    play(190 - elapsed);
    assert.match(f.read()?.[2] ?? '', /^Excuse my husband/);
    assert.equal(f.varbit(12393), 1);
    for (let i = 0; i < 4; i++) await f.cont();
    assert.equal(quest.getStage(f.p), 60);
    assert.equal(f.amount(6470), 1);
    await f.send(closeWindow());
    assert.equal(f.varbit(12393), 0);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });
}

/** The prayer orb's Setup, which opens the quick-prayer page in the prayer tab. */
const prayerTab = (161 << 16) | 81;
const quickPrayerSetup = async f => {
  const frame = Buffer.from('5b00000000ffffffff02', 'hex');
  frame.writeInt32BE(core.CacheDefinitions.getComponentId('orbs:prayerbutton'), 1);
  await f.send(decodeClientPackets(frame)[0]);
  assert.equal(f.sender.getSubInterfaceAt(prayerTab)?.groupId, 77);
};

// The tabs are up in the fade before the scene, and again from +187. The orbs stay.
for (const [name, elapsed, act] of [
  ...[1, 20, 100, 186, 187].map(at => ['the quick-prayer setup opened', at, quickPrayerSetup]),
  ...Object.entries(holdingItems).flatMap(([name, use]) => [0, 1, 2].map(at => [name, at, use])),
  ['a bullroarer swung', 187, holdingItems['a bullroarer swung']],
  ['a bullroarer swung', 188, holdingItems['a bullroarer swung']],
]) {
  test(name + ' at +' + elapsed + ' of the finale leaves the Queen her lines', async t => {
    const f = fixture(t, [3223, 3471, 0]);
    f.p.setAttribute(STATE, JSON.stringify({ f: { roald: true } }));
    setStage(f, 50);
    await f.clickNpc(f.npc(npcId('king_roald'), [3224, 3471, 0]), 1);
    const play = ticks => { for (let i = 0; i < ticks; i++) { f.p.needsPlacement = false; f.step(); } };
    play(elapsed);
    await act(f);
    play(190 - elapsed);
    if (act === quickPrayerSetup) assert.equal(f.sender.getSubInterfaceAt(prayerTab)?.groupId, elapsed < 187 ? 541 : 77);
    assert.match(f.read()?.[2] ?? '', /^Excuse my husband/);
    for (let i = 0; i < 4; i++) await f.cont();
    assert.equal(quest.getStage(f.p), 60);
    assert.equal(f.amount(6470), 1);
    await f.send(closeWindow());
    play(3);
    assert.equal(f.varbit(12393), 0);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });
}

/** The clan tab's search, answered with a name no clan has: its message box. */
const clanSearch = async f => {
  await f.send(decodeClientPackets(Buffer.from('1702be000affffffff', 'hex'))[0]);
  assert.ok(f.sender.hasInputPrompt());
  f.p.needsPlacement = false;
  f.step();
  await f.send(decodeClientPackets(Buffer.from('c20461626300', 'hex'))[0]);
  assert.equal(f.sender.getChatboxGroupId(), 229);
};
const overTheReturn = {
  'a corpse buried': holdingItems['a corpse buried'],
  'a dossier read': holdingItems['a dossier read'],
  'a clan search answered': clanSearch,
  'a called-off stop': () => PM.emitServerShutdown({}),
};
/** Whether it is done once the cutscene is off (+187). The clan search is answered a tick after it is opened. */
const afterTheScene = (name, at) => name !== 'a called-off stop' && at + (name === 'a clan search answered' ? 1 : 0) >= 187;
// Each but the stop has a message box of its own. Done before the cutscene is off (+187), the Queen speaks over it, and a line
// it covers comes back once it is gone. Live is not recorded.
for (const [name, act] of Object.entries(overTheReturn)) for (const at of [172, 174, 177, 178, 180, 183, 185, 186, 187, 188, 189, 191]) {
  if (afterTheScene(name, at)) continue; // below
  test(name + ' at +' + at + ' of the finale: the Queen speaks and the quest completes once', async t => {
    const f = await startFinale(t);
    const start = f.tick();
    playTicks(f, at);
    await act(f);
    if (f.tick() - start < 189) {
      playTicks(f, 189 - (f.tick() - start));
      // The dossier sends its box again at each step of its animation.
      const again = name === 'a dossier read' && at >= 183;
      if (again) assert.ok([229, 231].includes(f.sender.getChatboxGroupId()));
      else assert.equal(f.sender.getChatboxGroupId(), 231);
      if (!again) assert.match(f.read()?.[2] ?? '', /^Excuse my husband/);
    }
    playTicks(f, 12);
    const heard = [];
    for (let i = 0; i < 12 && quest.getStage(f.p) !== 60; i++) {
      const group = f.sender.getChatboxGroupId();
      assert.ok([229, 231, 217].includes(group), 'a box to continue: ' + group);
      assert.equal(f.p.getMovementQueue().isMovementBlocked(), true);
      if (group === 229) await f.send({ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 });
      else {
        heard.push(f.read()[2]);
        await f.cont();
      }
      playTicks(f, 1);
    }
    assert.equal(heard.length, 4, heard.join(' | '));
    assert.match(heard[0], /^Excuse my husband/);
    assert.match(heard[3], /proved invaluable/);
    assert.equal(quest.getStage(f.p), 60);
    assert.equal(f.amount(6470), 1);
    assert.equal(f.p.getInterfaceId(), 153);
    await f.send(closeWindow());
    playTicks(f, 12);
    assert.equal(f.amount(6470), 1);
    assert.equal(f.varbit(12393), 0);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });
}

/** Her talk is over without the quest, the player is free, and talking to Roald plays the finale to its end. */
async function finaleLost(f) {
  playTicks(f, 12); // the box's own hold and busy
  assert.notEqual(f.sender.getChatboxGroupId(), 231, 'her line does not come back');
  assert.equal(quest.getStage(f.p), 50);
  assert.equal(f.amount(6470), 0);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  if (f.sender.getChatboxGroupId() >= 0) await f.send({ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 });
  assert.equal(f.sender.getChatboxGroupId(), -1);
  assert.equal(f.varbit(12393), 0);
  f.place(3223, 3471);
  await f.clickNpc(f.npc(npcId('king_roald'), [3224, 3471, 0]), 1);
  playTicks(f, 190);
  assert.match(f.read()?.[2] ?? '', /^Excuse my husband/);
  for (let i = 0; i < 4; i++) await f.cont();
  assert.equal(quest.getStage(f.p), 60);
  assert.equal(f.amount(6470), 1);
}

// The Wiki guide: "Don't open any interfaces after the end of the cutscene or walk away from the queen, otherwise you will
// have to fetch the king again."
for (const [name, act] of Object.entries(overTheReturn)) for (const at of [186, 187, 188, 189, 191]) {
  if (!afterTheScene(name, at)) continue;
  test(name + ' at +' + at + ', after the finale\'s cutscene, costs the Queen\'s talk, and Roald plays the finale again', async t => {
    const f = await startFinale(t);
    playTicks(f, at);
    await act(f);
    await finaleLost(f);
  });
}

for (const line of [1, 2, 3, 4]) for (const [name, act] of [['a dossier read', holdingItems['a dossier read']], ['a clan search answered', clanSearch]]) {
  test(name + ' over Queen line ' + line + ' ends her talk, also for a Continue sent before it', async t => {
    const f = await queenTail(t, line);
    await act(f);
    await f.c.dispatch([queenReply()]);
    f.c.processTurnPackets();
    await finaleLost(f);
  });
}

test('a box from before the end of the cutscene stays hers to speak over, whatever tab is clicked after it', async t => {
  const f = await startFinale(t);
  playTicks(f, 183);
  await clanSearch(f);
  playTicks(f, 4);
  await f.send({ type: 'widget_action', widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
  playTicks(f, 2);
  assert.match(f.read()?.[2] ?? '', /^Excuse my husband/);
  for (let i = 0; i < 4; i++) await f.cont();
  assert.equal(quest.getStage(f.p), 60);
});

test('a Continue sent for the Queen line under a message box answers neither', async t => {
  const f = await queenTail(t, 3);
  await f.c.dispatch([queenReply()]);
  f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, 'A box')));
  f.c.processTurnPackets();
  assert.equal(f.sender.getChatboxGroupId(), 229);
  await f.send({ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 });
  f.step();
  assert.match(f.read()?.[2] ?? '', /^Are you being rude again/);
  await f.cont();
  await f.cont();
  assert.equal(quest.getStage(f.p), 60);
});

const queenReply = () => ({ type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 });

/** A box nothing the player did has brought up. */
const openBox = f => f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, 'A box')));
const closeBox = async f => {
  assert.equal(f.sender.getChatboxGroupId(), 229);
  await f.send({ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 });
  f.step();
};
for (const line of [1, 2, 3, 4]) {
  const finish = async (f, from) => {
    for (let i = from; i <= 4; i++) await f.cont();
    assert.equal(quest.getStage(f.p), 60);
    assert.equal(f.amount(6470), 1);
  };
  test('two Continues queued on Queen line ' + line + ', then a box: neither answers, and the line comes back', async t => {
    const f = await queenTail(t, line), said = f.read()[2];
    await f.c.dispatch([queenReply(), queenReply()]);
    openBox(f);
    f.c.processTurnPackets();
    await closeBox(f);
    assert.equal(f.read()?.[2], said);
    await finish(f, line);
  });
  test('a box between two answers from Queen line ' + line + ': the second passes nothing', async t => {
    const f = await queenTail(t, line);
    await f.cont();
    const next = f.read()?.[2];
    if (line < 4) openBox(f);
    await f.c.dispatch([queenReply()]);
    f.c.processTurnPackets();
    if (line < 4) {
      await closeBox(f);
      assert.equal(f.read()?.[2], next);
    }
    await finish(f, line + 1);
  });
  test('a doubled Continue on Queen line ' + line + ' come back from under a box: the quest completes once', async t => {
    const f = await queenTail(t, line);
    openBox(f);
    f.step();
    await closeBox(f);
    await f.c.dispatch([queenReply(), queenReply()]);
    f.c.processTurnPackets();
    for (let i = 0; i < 4 && quest.getStage(f.p) !== 60; i++) await f.cont();
    await finish(f, 5);
  });
  test('a called-off stop and two boxes over Queen line ' + line + ': every line is heard, and the quest completes once', async t => {
    const f = await queenTail(t, line), said = f.read()[2];
    PM.emitServerShutdown({});
    for (let i = 0; i < 2; i++) {
      openBox(f);
      f.step();
      await closeBox(f);
      assert.equal(f.read()?.[2], said);
    }
    await finish(f, line);
  });
}

test('the fourth live Queen reply completes once and opens the scroll', async t => {
  const f = await queenTail(t);
  assert.equal(f.varbit(12393), 1);
  assert.equal(quest.getStage(f.p), 50);
  await f.c.dispatch([queenReply(), queenReply()]);
  f.c.processTurnPackets();
  assert.equal(quest.getStage(f.p), 60);
  assert.equal(f.amount(6470), 1);
  assert.equal(f.p.getInterfaceId(), 153);
  assert.equal(f.sender.getChatboxGroupId(), 983);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.varbit(12393), 1);
  await f.send({ type: 'interface_close' });
  assert.equal(f.varbit(12393), 0);
});

for (const [name, interrupt] of Object.entries({
  ...interruptions,
  teleport: quizExits.ANCIENT,
  'logout request': f => f.p.requestLogout(),
  'cancelled force': f => cancelForcedMove(f, 0),
  'stage changed': f => setStage(f, 40),
})) {
  if (['walk', 'spell', 'tablet', 'escape', 'amount prompt', 'bank', 'modal'].includes(name)) continue;
  test('the Queen cannot finish on a queued reply after ' + name, async t => {
    const f = await queenTail(t);
    await f.c.dispatch([queenReply()]);
    await interrupt(f);
    f.c.processTurnPackets();
    f.step(2);
    assert.notEqual(quest.getStage(f.p), 60);
    assert.equal(f.amount(6470), 0);
    if (name === 'creation') assert.ok(f.sender.isSubInterfaceOpen(270));
  });
}

for (const name of ['amount prompt', 'bank', 'modal', 'another busy', 'another hold', 'called-off stop']) {
  test('the Queen still finishes on a queued reply after ' + name, async t => {
    const f = await queenTail(t);
    await f.c.dispatch([queenReply()]);
    await (name === 'called-off stop' ? PM.emitServerShutdown({}) : (interruptions[name] ?? playOn[name])(f));
    f.c.processTurnPackets();
    assert.equal(quest.getStage(f.p), 60);
    assert.equal(f.amount(6470), 1);
    assert.equal(f.p.getInterfaceId(), 153);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), name === 'another hold');
  });
}

for (const line of [1, 2, 3, 4]) for (const wait of [0, 1, 3]) {
  test('All Settings over Queen line ' + line + ' for ' + wait + ' ticks leaves her talk to be finished', async t => {
    const f = await queenTail(t, line);
    const said = f.read()?.[2];
    assert.ok(said);
    await openAllSettings(f);
    f.step(wait);
    assert.equal(f.read()?.[2], said);
    for (let i = line; i <= 4; i++) await f.cont();
    assert.equal(quest.getStage(f.p), 60);
    assert.equal(f.amount(6470), 1);
    assert.equal(f.p.getInterfaceId(), 153);
    await f.send(closeWindow());
    assert.equal(f.varbit(12393), 0);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });
}

test('two Continues queued on the third Queen line pass her last line too, and finish the quest once', async t => {
  const f = await queenTail(t, 3);
  await f.c.dispatch(decodeClientPackets(Buffer.from('3eff7f00e70005'.repeat(2), 'hex')));
  f.c.processTurnPackets();
  assert.equal(quest.getStage(f.p), 60);
  assert.doesNotMatch(f.read()?.[2] ?? '', /proved invaluable/);
});

function redrawQueen(f) {
  const target = (162 << 16) | 568;
  const original = f.sender.getSubInterfaceAt(target);
  const owner = f.sender.getChatboxOwner();
  f.sender.forgetClosedSubInterfaces();
  f.p.getDialogueManager().refreshCurrent();
  const live = f.sender.getSubInterfaceAt(target);
  assert.ok(live && live !== original);
  assert.equal(f.sender.getChatboxOwner(), owner);
}

for (const line of [1, 2, 3, 4]) {
  test('Play redraw aborts and closes Queen line ' + line, async t => {
    const f = await queenTail(t, line);
    redrawQueen(f);
    f.step();
    assert.equal(f.sender.getSubInterfaceAt((162 << 16) | 568), undefined);
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.equal(f.varbit(12393), 0);
    assert.equal(quest.getStage(f.p), 50);
  });
}

const queenWidget = () => ({ type: 'widget_action', groupId: 231, childId: 5, widgetId: 0, buttonNum: 1 });

for (const [name, reply, redraw] of [
  ['widget_action', queenWidget, false],
  ['redrawn dialogue_continue', queenReply, true],
  ['redrawn widget_action', queenWidget, true],
]) {
  test('stale Queen ' + name + ' leaves the replacement dialogue usable', async t => {
    const f = await queenTail(t);
    if (redraw) redrawQueen(f);
    await f.c.dispatch([reply()]);
    if (redraw) core.TaskManager.process();
    f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.NpcDialogue(0, npcId('king_roald'), 'First'))
      .add(new core.NpcDialogue(1, npcId('king_roald'), 'Second')));
    f.c.processTurnPackets();
    assert.equal(f.read()?.[2], 'First');
    await f.cont();
    assert.equal(f.read()?.[2], 'Second');
    assert.equal(quest.getStage(f.p), 50);
  });
}

for (const wait of [0, 1]) {
  test('retired Queen click leaves a new 231 usable after ' + wait + ' ticks', async t => {
    const f = await queenTail(t);
    await f.c.dispatch([queenReply()]);
    f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.NpcDialogue(0, npcId('king_roald'), 'First'))
      .add(new core.NpcDialogue(1, npcId('king_roald'), 'Second')));
    if (wait) core.TaskManager.process();
    f.c.processTurnPackets();
    assert.equal(f.read()?.[2], 'First');
    await f.cont();
    assert.equal(f.read()?.[2], 'Second');
    assert.equal(quest.getStage(f.p), 50);
  });
}

test('Music and occupied Inventory work during the last Queen line', async t => {
  const f = await queenTail(t);
  const last = f.read();
  f.p.getInventory().add(new core.Item(952, 1));
  await f.send({ type: 'widget_action', widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
  await f.send({ type: 'widget_action', widgetId: (239 << 16) | 15, groupId: 239, childId: 15,
    buttonNum: 1, opId: 1, slot: -1, itemId: -1 });
  f.step();
  assert.equal(f.p.getAudioSettings()[18], 1);
  assert.deepEqual(f.read(), last);
  await f.cont();
  assert.equal(quest.getStage(f.p), 60);
});

test('a new menu over the Queen accepts its own choice', async t => {
  const f = await queenTail(t);
  let replies = 0;
  await f.c.dispatch([queenReply()]);
  assert.ok(core.MultiChatboxPrompt.showPrompt('test', f.p, 'Replacement', ['Answer', () => { replies++; }, 'Leave', () => {}]));
  f.c.processTurnPackets();
  await f.choose(1);
  assert.equal(replies, 1);
  assert.equal(quest.getStage(f.p), 50);
});

test('recapture just before placement leaves no statue or returned trolley', async t => {
  const f = fixture(t, [2965, 3382, 0]);
  setStage(f, 40);
  f.p.getInventory().add(new core.Item(6478, 1));
  garden().vset(f.p, 962, 1);
  await f.useOnLoc(6478, 9250, 2965, 3381);
  for (let i = 0; i < 16 && f.varbit(963) !== 1; i++) f.step();
  assert.equal(f.varbit(963), 1);
  const trolley = trolleyOf(f);
  trolley.moveTo(new core.Location(3231, 3479, 0));
  trolley.needsPlacement = false;
  f.place(3231, 3480);
  f.step(garden().statues().RECAPTURE_TICKS - 2);
  await f.clickNpc(trolley, 5);
  assert.ok(animsSince(f, f.tick()).some(([, id]) => id === 2572));
  f.step(5);
  assert.equal(f.varbit(963), 0);
  assert.equal(f.amount(6478), 0);
  assert.equal(f.varbit(12393), 0);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

test('Place survives a blocked spell, Escape and a raw walk', async t => {
  const f = await startPlacement(t);
  await interruptions.spell(f, true);
  await f.send({ type: 'interface_close' });
  await f.send({ type: 'move', x: 3232, y: 3480, running: false });
  f.step(5);
  assert.equal(f.amount(6478), 1);
  assert.equal(f.varbit(963), 2);
  assert.equal(f.varbit(12393), 0);
});

for (const kingLast of [false, true]) {
  for (const logout of [false, true]) {
    test('the last statue retires the trolley, king last ' + kingLast + ', logout ' + logout, async t => {
      const [x, y] = kingLast ? [3233, 3488] : [3231, 3479];
      const f = fixture(t, [x, y + 1, 0]);
      setStage(f, 40);
      garden().vset(f.p, 963, kingLast ? 2 : 1);
      garden().vset(f.p, 964, kingLast ? 1 : 2);
      garden().vset(f.p, 965, kingLast ? 2 : 1);
      garden().spawnTrolley(f.p, x, y);
      await f.clickNpc(trolleyOf(f), 5);
      f.step(2);
      assert.equal(f.varbit(963), 2);
      assert.equal(f.varbit(964), 2);
      if (logout) {
        PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
        assertSettled(f);
        assert.equal(f.amount(6478), 0);
      }
      f.step(3);
      assert.equal(f.amount(6478), 0);
      assert.equal(garden().trolleyOf(f.p), undefined);
      assert.equal(f.varbit(12393), 0);
    });
  }
}

test('Escape before Continue ends the Queen exchange without a reward', async t => {
  const f = await queenTail(t);
  await f.c.dispatch([{ type: 'interface_close' }, queenReply()]);
  f.c.processTurnPackets();
  f.step();
  assert.equal(quest.getStage(f.p), 50);
  assert.equal(f.amount(6470), 0);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

for (const finale of [false, true]) {
  test('a tablet cannot break the movement hold, finale ' + finale, async t => {
    const f = finale ? await queenTail(t) : await startPlacement(t);
    f.p.getInventory().add(new core.Item(I().VARROCK_TELEPORT, 1));
    await f.send({ type: 'inventory_action', itemId: I().VARROCK_TELEPORT, slot: f.slot(I().VARROCK_TELEPORT), widgetId: 149 << 16, option: 'Break' });
    assert.equal(f.p.isTeleportingReturn(), false);
    assert.equal(f.amount(I().VARROCK_TELEPORT), 1);
    f.step(5);
    if (finale) assert.equal(quest.getStage(f.p), 50);
    else assert.equal(f.varbit(963), 2);
  });
}

function assertSettled(f) {
  assert.ok(!garden().trolleyOf(f.p), 'quest trolley removed');
  assert.equal([...core.World.getNpcs()].some(n => n?.getId() === TROLLEY_NPC && n.getOwner() === f.p), false);
  assert.equal(f.varbit(12393), 0);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
}

test('logout settles the first statue immediately at +2', async t => {
  const f = await startPlacement(t);
  f.step(2);
  interruptions.logout(f);
  assertSettled(f);
  assert.equal(f.amount(6478), 1);
  f.step(4);
  assert.equal(f.amount(6478), 1);
});

for (const replace of [false, true]) {
  test(replace ? 'Place preserves a newer animation' : 'Place picks up the empty trolley at +3', async t => {
    const f = await startPlacement(t);
    const push = f.tick();
    f.step(2);
    // Sync clears the outgoing push before a later tick can accept another sequence.
    f.p.resetUpdating();
    if (replace) {
      const animation = new core.Animation(862);
      f.p.performAnimation(animation);
      assert.ok(f.p.isLastAppliedAnimation(animation));
    }
    const generation = f.p.getAnimationGeneration();
    f.step();
    assert.equal(f.p.getAnimationGeneration(), generation + (replace ? 0 : 1));
    assert.deepEqual(animsSince(f, push), [[0, 2572], replace ? [2, 862] : [3, 827]]);
    f.step(3);
    assert.equal(f.varbit(963), 2);
    assert.equal(f.amount(6478), 1);
    assertSettled(f);
  });
}

for (const last of [false, true]) {
  test('full pack on logout at +2, last statue ' + last, async t => {
    const f = await startPlacement(t);
    if (last) garden().vset(f.p, 964, 2);
    for (let i = 0; i < 28; i++) f.p.getInventory().add(new core.Item(1511, 1));
    f.step(2);
    assert.equal(f.varbit(963), 2);
    interruptions.logout(f);
    assertSettled(f);
    const carts = () => core.World.getItems().filter(item => item.getItem().getId() === 6478 && !item.isPendingRemoval());
    assert.equal(carts().length, last ? 0 : 1);
    f.step(4);
    assert.equal(carts().length, last ? 0 : 1);
    const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
    for (const cart of carts()) ItemOnGroundManager.deregister(cart);
    ItemOnGroundManager.process();
  });
}

/** Level-up announcements (chat lines) and pop-ups (group 233), by tick. */
const levelUps = f => f.messages().filter(line => line.startsWith("Congratulations, you've just advanced your") && !line.includes('Combat'));
const popups = (f, from = 0) => f.since(from).filter(e => e[1] === 'sendChatboxInterface' && e[2] === 233).map(e => e[0]);
const gain = (f, ...skills) => { for (const name of skills) f.p.getSkillManager().addExperience(core.Skill[name], 50000); };
const continuePopup = () => ({ type: 'dialogue_continue', widgetId: (233 << 16) | 3, childIndex: -1 });
const playTicks = (f, ticks) => { for (let i = 0; i < ticks; i++) { f.p.needsPlacement = false; f.step(); } };

async function startFinale(t) {
  const f = fixture(t, [3223, 3471, 0]);
  f.p.setAttribute(STATE, JSON.stringify({ f: { roald: true } }));
  setStage(f, 50);
  await f.clickNpc(f.npc(npcId('king_roald'), [3224, 3471, 0]), 1);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), true, 'the finale plays');
  return f;
}

// Live holds a level-up while the player is busy: the scroll closes, and it comes the tick after (6104be83 t7746-7747).
for (const skills of [['FISHING'], ['FISHING', 'COOKING']]) for (const at of [0, 1, 20, 170, 178, 184, 186, 187, 188, 189]) {
  test(skills.length + ' level-up(s) at +' + at + ' of the finale wait for the scroll to close', async t => {
    const f = await startFinale(t);
    playTicks(f, at);
    gain(f, ...skills);
    playTicks(f, 190 - at);
    assert.match(f.read()?.[2] ?? '', /^Excuse my husband/);
    assert.deepEqual(levelUps(f), []);
    for (let i = 0; i < 4; i++) { playTicks(f, 3); await f.cont(); }
    assert.equal(quest.getStage(f.p), 60);
    assert.equal(f.p.getInterfaceId(), 153);
    playTicks(f, 3);
    assert.deepEqual(levelUps(f), []);
    assert.deepEqual(popups(f), []);
    await f.send(closeWindow());
    const closed = f.tick();
    playTicks(f, 1);
    // The quest's own Farming reward levels too.
    assert.equal(levelUps(f).length, skills.length + 1);
    assert.deepEqual(popups(f), [closed + 1]);
    for (let i = 0; i <= skills.length; i++) {
      assert.equal(popups(f).length, i + 1);
      await f.send(continuePopup());
    }
    assert.equal(f.sender.getChatboxGroupId(), -1);
    playTicks(f, 10);
    assert.equal(levelUps(f).length, skills.length + 1);
    assert.equal(popups(f).length, skills.length + 1);
  });
}

const finaleEnds = {
  'move away': interruptions['move away'],
  teleport: quizExits.ANCIENT,
  death: interruptions.death,
  logout: interruptions.logout,
};
for (const [name, end] of Object.entries(finaleEnds)) for (const at of [100, 180, 188, 190]) {
  test('two level-ups held by a finale ended by ' + name + ' at +' + at + ' come once', async t => {
    const f = await startFinale(t);
    playTicks(f, at);
    gain(f, 'FISHING', 'COOKING');
    await end(f);
    playTicks(f, 200 - at);
    assert.equal(quest.getStage(f.p), 50);
    // The levels are saved with the player; one who has left is not told.
    const told = name === 'logout' ? 0 : 2;
    assert.equal(levelUps(f).length, told);
    playTicks(f, 10);
    assert.equal(levelUps(f).length, told);
    assert.equal(f.p.getSkillManager().getMaxLevel(core.Skill.COOKING), 42);
    // The death's bones are only marked as gone until the ground is processed.
    require('../dist/game/entity/impl/grounditem/ItemOnGroundManager').ItemOnGroundManager.process();
  });
}

for (const at of [0, 1, 2, 3]) for (const skills of [['FISHING'], ['FISHING', 'COOKING']]) {
  test(skills.length + ' level-up(s) at +' + at + ' of Place wait for its end', async t => {
    const f = await startPlacement(t);
    const push = f.tick();
    f.step(at);
    gain(f, ...skills);
    f.step(4 - at);
    assert.deepEqual(animsSince(f, push).filter(([, id]) => id === 2572 || id === 827), [[0, 2572], [3, 827]]);
    assert.ok(f.messages(push).includes('You place the statue of Saradomin on the plinth.'));
    f.step(2);
    assert.equal(levelUps(f).length, skills.length);
    assert.ok(popups(f).every(tick => tick >= push + 4), String(popups(f)));
    assert.equal(popups(f).length, 1);
    f.step(5);
    assert.equal(levelUps(f).length, skills.length);
    assert.equal(f.amount(6478), 1);
  });
}

/** The last task of a diary's easy tier: its varbit, and the box that says so, come three ticks later. */
function finishTier(f) {
  const Progress = require('../plugins/achievements/diaries/Progress.AchievementDiaries');
  const { DIARIES } = require('../plugins/achievements/diaries/Data.AchievementDiaries');
  const diary = DIARIES.find(({ key }) => key === 'ardougne'), tier = diary.tiers.easy;
  for (const [index, task] of tier.tasks.entries()) Progress.completeTask(f.p, diary, task.key, { silent: index < tier.tasks.length - 1 });
  const text = () => f.sender.getChatboxGroupId() === 229 ? f.p.getDialogueManager().getCurrent()?.getText?.() ?? '' : '';
  return { done: () => f.varbit(tier.completeVarbit) !== 0, told: () => /^Congratulations! .*Ardougne/i.test(text()) };
}

for (const at of [20, 170, 184, 185, 186, 187, 188, 189]) for (const level of [false, true]) {
  test('a diary tier finished at +' + at + ' of the finale is told after the scroll, with a level gained ' + level, async t => {
    const f = await startFinale(t);
    playTicks(f, at);
    const tier = finishTier(f);
    if (level) gain(f, 'FISHING');
    for (let i = at; i < 190; i++) { playTicks(f, 1); assert.equal(tier.told(), false); }
    assert.match(f.read()?.[2] ?? '', /^Excuse my husband/);
    for (let i = 0; i < 4; i++) { playTicks(f, 3); await f.cont(); }
    assert.equal(quest.getStage(f.p), 60);
    playTicks(f, 3);
    assert.equal(f.p.getInterfaceId(), 153);
    assert.equal(tier.done(), false);
    assert.equal(tier.told(), false);
    await f.send(closeWindow());
    let told = 0, levels = 0;
    for (let i = 0; i < 12; i++) {
      playTicks(f, 1);
      const group = f.sender.getChatboxGroupId();
      if (tier.told()) told++;
      if (group === 233) levels++;
      if (group === 233) await f.send(continuePopup());
      if (group === 229) await f.send({ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 });
    }
    assert.equal(told, 1);
    assert.ok(tier.done());
    // The quest's own Farming reward levels too.
    assert.equal(levels, level ? 2 : 1);
    assert.equal(f.sender.getChatboxGroupId(), -1);
  });
}

for (const at of [0, 1, 2, 3]) {
  test('a diary tier finished at +' + at + ' of Place is told once, after it', async t => {
    const f = await startPlacement(t);
    const push = f.tick();
    f.step(at);
    const tier = finishTier(f);
    f.step(4 - at);
    assert.ok(f.messages(push).includes('You place the statue of Saradomin on the plinth.'));
    assert.deepEqual(animsSince(f, push).filter(([, id]) => id === 2572 || id === 827), [[0, 2572], [3, 827]]);
    f.step(3);
    assert.ok(tier.done() && tier.told());
  });
}

test('a player who leaves while a diary tier waits has it at the next login', async t => {
  const f = await startFinale(t);
  playTicks(f, 184);
  const tier = finishTier(f);
  playTicks(f, 4);
  interruptions.logout(f);
  playTicks(f, 4);
  f.p.setRegistered(true);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.ok(tier.done());
});
