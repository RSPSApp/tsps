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
after(() => PM.emitServerShutdown({}));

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
  for (const name of ['sendMessage', 'sendVarbit', 'sendConfig', 'sendString', 'sendChatboxInterface', 'sendInterface', 'sendAreaSound',
    'sendInterfaceDisplayState']) {
    const original = sender[name]?.bind(sender);
    if (!original) continue;
    t.mock.method(sender, name, (...args) => { log.push([tick(), name, ...args]); return original(...args); });
  }
  const spawned = [];
  t.after(() => {
    for (const npc of spawned) core.World.getNpcs().remove(npc);
    PM.emitPlayerLogout?.({ player: p });
    p.setRegistered(false);
    core.World.getPlayers?.().remove?.(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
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
      c.processTurnPackets();
      const movement = p.getMovementQueue();
      movement.beginCycle?.();
      movement.processEntityPursuit?.();
      if (movement.hasPendingWork?.() ?? true) movement.process();
      core.TaskManager.processWalkTo?.(p.getIndex());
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
  return { p, log, tick, step, send, npc, talk, read, cont, choose, clickNpc, slot, itemOption, since, messages, varbit, amount, current, text,
    quizClick, sender };
}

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
  assert.deepEqual(texts(verdict).slice(0, 3), ["Okay, I've answered your questions - what's the verdict?", 'Mmmm, it was close but..',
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
  assert.deepEqual(texts(verdict).slice(0, 3), ["Okay, I've answered your questions - what's the verdict?", 'Mmmm, it was close but..',
    '... Congratulations! You have clearly got what it takes to use the Ring of Charos. Wait a moment, ' + f.p.getUsername() + '...']);
  const box = verdict.find((l) => l[0] === 'item');
  assert.equal(box?.[1], I().RING_OF_CHAROS_A_, 'the activation is an item box with the activated ring');
  assert.equal(quest.getStage(f.p), 40);
  assert.equal(f.amount(I().RING_OF_CHAROS), 0);
  assert.equal(f.amount(I().RING_OF_CHAROS_A_), 1);
  assert.ok(f.since(from).some((e) => e[1] === 'sendAreaSound' && e[2] === 200), 'teleport_all as the ring changes');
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
