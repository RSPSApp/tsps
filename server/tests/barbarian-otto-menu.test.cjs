// Run after `yarn build`: node --test tests/barbarian-otto-menu.test.cjs
// Otto's menus at each stage of Barbarian Training against rsprox 243/970002, 243/970004, 224/01533 (normal worlds) and
// 237/01149 (Leagues VI, where only it reaches a stage), and his two Farming talks and pot-smashing switch, by native clicks.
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
const Training = require('../plugins/npcs/BarbarianTraining.plugin');

const TRAINING = "Let's talk about my training.";
const LEAVE = "I'd better get going.";
const NOTES = "Do you have anything for me?";
const SPIRITS = "Could you tell me more of these spirits you continually refer to?";
let core, otto, Patches, serial = 0;
const hookErrors = [], oldError = console.error;

before(async () => {
  console.error = (...args) => { hookErrors.push(args.map(String).join(' ')); oldError(...args); };
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  require('../plugins/npcs/NpcDialogues.plugin').register(PM.createApi('NpcDialogues'));
  Training.register(PM.createApi('BarbarianTraining'));
  require('../plugins/skills/farming/Core.Farming').init({core});
  require('../plugins/skills/farming/Data.Farming').initializeFarmingData();
  Patches = require('../plugins/skills/farming/Patches.Farming');
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2502, 3485);
  otto = core.NPC.create(core.NpcIdentifiers.OTTO_GODBLESSED, new core.Location(2501, 3487, 0));
  otto.setScriptedMovement(true);
  assert.equal(core.World.getNpcs().add(otto), true);
  otto.needsPlacement = false;
  PM.emitServerStartup({});
  core.TaskManager.process();
});

after(() => {
  try {
    if (otto?.isRegistered()) core.World.getNpcs().removes(otto);
    PM.emitServerShutdown({});
    assert.deepEqual(hookErrors, [], 'owners must not throw');
  } finally { console.error = oldError; }
});

function fixture(t, {items = []} = {}) {
  const channel = {kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {}};
  const session = new PlayerSession(channel);
  const packets = [];
  session.sendClientPacket = packet => { packets.push(packet); };
  const p = new Player(session);
  p.setUsername(`ottomenu${++serial}`);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(2502, 3487, 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  for (const id of items) p.getInventory().adds(id, 1);
  const connection = new ClientConnection(channel); connection.player = p;
  const tick = () => {
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    core.TaskManager.process();
    connection.processTurnPackets();
    const q = p.getMovementQueue(); q.beginCycle(); q.processEntityPursuit(); if (q.hasPendingWork()) q.process();
    core.TaskManager.processWalkTo(p.getIndex());
  };
  const send = async (packet, turns = 1) => { await connection.dispatch([packet]); for (let i = 0; i < turns; i++) tick(); };
  const current = () => p.getDialogueManager().getCurrent();
  const resume = () => {
    const group = p.getPacketSender().getChatboxGroupId();
    return send({type: 'dialogue_continue', widgetId: (group << 16) | (group === 229 ? 4 : group === 193 ? 3 : 5), childIndex: -1});
  };
  const choose = async text => {
    const choices = current()?.getOptions?.();
    assert.ok(choices?.includes(text), `"${text}" in ${JSON.stringify(choices)}`);
    await send({type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: choices.indexOf(text) + 1});
  };
  /** Continues until a menu opens or `text` is up; the lines on the way. */
  const readTo = async (text = null) => {
    const said = [];
    for (let i = 0; i < 15; i++) {
      const entry = current();
      if (!entry || entry.getOptions) break;
      said.push(entry.getText?.());
      if (text && entry.getText?.() === text) break;
      await resume();
    }
    return said;
  };
  const talk = async () => {
    await send({type: 'npc_option', index: otto.getIndex(), clickType: 1}, 3);
    await readTo();
    assert.ok(current()?.getOptions, 'Talk-to opened a menu');
    return current().getOptions();
  };
  t.after(() => {
    p.getPacketSender().sendInterfaceRemoval();
    if (p.isRegistered()) PM.emitPlayerDisconnect({player: p});
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    if (p.isRegistered()) core.World.getPlayers().removes(p);
  });
  return {p, packets, tick, send, current, resume, choose, readTo, talk};
}

const HARPOON = 'Please teach me of your cunning with harpoons.', HANDS = "I've fished with my hands!";
const ROD = 'What can I learn about the use of a fishing rod?', ROD_DONE = "I've fished with a barbarian rod!";
const HERB = 'What was that secret knowledge of herblore we talked of?', POTION = "I've made a barbarian potion!";
const SPEARS = 'Tell me more about the use of spears.', SPEAR = "I've created a spear!", HASTA = "I've created a hasta!";
const FIRE = "I'm ready for your firemaking wisdom. Please instruct me.", FIRE_DONE = "I've set fire to logs with a bow!";
const SHIPS = 'I have completed firemaking with a bow. What follows this?', SHIP = "I've created a pyre ship!";
const PLANT = 'How can I use my strength in the ways of agriculture?', PLANTED = "I've planted seeds with my fists!";
const POTS = 'Are there any other fist related farming activities I can learn?', SMASHED = "I've smashed a pot whilst farming!";
const CALMER = "I'd like to be calmer and not smash my pots.", SMASH = "I'd like to smash my pots when planting trees again.";
const HASTAE = 'Can you help me with hastae?', CONVERT = 'Can you convert Zamorakian hastae into spears?';
const MORE = 'I seek more knowledge.', NO_MORE = 'I have no more questions at this time.';
const GREETING = 'Good day to you, hearty warrior! May the spirits guide you.';
const LAST = 'And with that, your training is done. You have gone from apprentice, to master. Seek to inspire all with your daring deeds and legendary feats.';

/** A player at these stages, in the order of `stages`: harpoon, rod, fire, herblore, spear, hasta, ships, planting, smashing, then 9614. */
function at(t, stages, items = []) {
  const f = fixture(t, {items});
  const [harpoon, fishingRod, firemaking, herblore, spear, hasta, pyreShips, planting, smashing, autoSmash] = [...stages].map(Number);
  f.p.setAttribute('barbarian-training', {introduced: true, harpoon, fishingRod, firemaking, herblore, spear, hasta, pyreShips});
  for (const skill of [core.Skill.SMITHING, core.Skill.FARMING]) f.p.getSkillManager().setMaxLevel(skill, 99);
  f.farming = Patches.farmFor(f.p).barbarian = {planting, smashing, autoSmash: autoSmash === 1};
  f.varbit = id => f.p.getPacketSender().getVarbit(id);
  return f;
}

test('the topics at every recorded stage, in the recorded order', async t => {
  for (const [stages, ...topics] of [
    ['1100000100', HARPOON, ROD, FIRE, PLANT], // 237/01149 tick 8770, planting asked at 8781
    ['0200000000', HARPOON, ROD_DONE, FIRE, PLANT], // 243/970002 tick 682
    ['0300000000', HARPOON, HERB, FIRE, PLANT], // 717
    ['0302000000', HARPOON, POTION, FIRE, PLANT], // 789
    ['0303000000', HARPOON, FIRE, PLANT], // 824
    ['2303000000', HANDS, FIRE, PLANT], // 1245
    ['3303000000', SPEARS, FIRE, PLANT], // 1289
    ['3303000200', SPEARS, FIRE, PLANTED], // 2943
    ['3303000300', SPEARS, FIRE, POTS], // 2985
    ['3303000321', SPEARS, FIRE, SMASHED], // 3505
    ['1320000100', HARPOON, HERB, FIRE_DONE, PLANT], // 237/01149 tick 9062
    ['2330000200', HANDS, HERB, SHIPS, PLANTED], // 9494
    ['3330000200', SPEARS, HERB, SHIPS, PLANTED], // 9508
  ]) {
    const f = at(t, stages, stages[3] === '2' ? [core.ItemIdentifiers.ATTACK_MIX_2_] : []);
    assert.deepEqual(await f.talk(), [...topics, LEAVE], stages);
  }
  for (const [stages, ...topics] of [
    ['3303000331', SPEARS, FIRE], // 243/970002 tick 3546
    ['3323000331', SPEARS, FIRE_DONE], // 4087
    ['3333000331', SPEARS, SHIPS], // 4946
    ['3333200331', SPEAR, SHIPS], // 5025
    ['3333300331', SPEARS, SHIPS], // 5059
    ['3333320331', HASTA, SHIPS], // 5144
    ['3333330331', SHIPS], // 5184
  ]) {
    const f = at(t, stages);
    assert.deepEqual(await f.talk(), [TRAINING, CALMER, LEAVE], stages);
    await f.choose(TRAINING);
    assert.deepEqual((await f.readTo(), f.current().getOptions()), [...topics, LEAVE], stages);
  }
});

test('the top menu: notes and the spirits with the pyre ship lesson, no training once all is told', async t => {
  const I = core.ItemIdentifiers;
  for (const [stages, items, ...menu] of [
    ['3333332331', [], TRAINING, NOTES, CALMER, SPIRITS, LEAVE], // 243/970004 tick 9433
    ['3333333331', [], NOTES, CALMER, SPIRITS, LEAVE], // 9466
    ['3333333331', [I.ZAMORAKIAN_HASTA], NOTES, HASTAE, CALMER, SPIRITS, LEAVE], // 224/01533 tick 923
    ['3333333331', [I.ZAMORAKIAN_HASTA, I.MY_NOTES], HASTAE, CALMER, SPIRITS, LEAVE], // 1197
    ['3333333330', [I.ZAMORAKIAN_HASTA, I.MY_NOTES], HASTAE, SMASH, SPIRITS, LEAVE], // 1750
    ['3333333331', [I.MY_NOTES], CALMER, SPIRITS, LEAVE], // 2327
    ['3333333321', [I.ZAMORAKIAN_HASTA], TRAINING, NOTES, HASTAE, SPIRITS, LEAVE], // 914
    ['3330332331', [I.ZAMORAKIAN_HASTA], TRAINING, NOTES, HASTAE, CALMER, LEAVE], // ours: five rows
  ]) assert.deepEqual(await at(t, stages, items).talk(), menu, `${stages} ${items}`);
});

test("Otto's Farming talks: each stage is set as his last reply opens (243/970002)", async t => {
  const f = at(t, '3303000000');
  const said = async (option, varbit, before, after) => {
    if ((await f.talk()).includes(TRAINING)) { await f.choose(TRAINING); await f.readTo(); }
    await f.choose(option);
    const lines = [];
    while (!f.current().getOptions) {
      lines.push(f.current().getText());
      const last = f.varbit(varbit) === after;
      await f.resume();
      if (last) assert.ok(f.current().getOptions, `${option}: set with the last reply`);
    }
    assert.equal(f.varbit(varbit), after, option);
    assert.notEqual(before, after);
    assert.deepEqual(f.current().getOptions(), [MORE, NO_MORE]);
    return [lines[0], lines.at(-1), lines.length];
  };
  assert.deepEqual(await said(PLANT, 9609, 0, 1), [PLANT, 'Remember to be calm, and good luck.', 7]);
  await f.talk(); await f.choose(PLANT);
  assert.deepEqual((await f.readTo()).slice(0, 2), [PLANT, 'I see you have yet to be successful in planting a seed with your fists.']);
  assert.equal(f.farming.planting, 1);
  f.farming.planting = 2;
  assert.deepEqual(await said(PLANTED, 9609, 2, 3), [PLANTED, 'No child, but we all have potential to improve our strength.', 6]);
  assert.equal(f.varbit(9613), 5);
  assert.deepEqual(await said(POTS, 9610, 0, 1), [POTS, 'May the spirits guide you into success.', 8]);
  assert.deepEqual(await f.talk(), [SPEARS, FIRE, POTS, LEAVE], 'no switch yet');
  await f.choose(POTS);
  assert.equal((await f.readTo())[1], 'You have not yet attempted to plant a tree. Why not?');
  Object.assign(f.farming, {smashing: 2, autoSmash: true});
  assert.deepEqual(await f.talk(), [SPEARS, FIRE, SMASHED, LEAVE], 'nor before he is told (tick 3505)');
  assert.deepEqual(await said(SMASHED, 9610, 2, 3), [SMASHED, 'It will become more natural with practice.', 4]);
  assert.equal(f.varbit(9613), 6);
  assert.deepEqual(await f.talk(), [TRAINING, CALMER, LEAVE], 'tick 3539');
  assert.equal(f.farming.autoSmash, true);
});

test('pot-smashing needs level 15 Farming, and closing a talk early sets nothing', async t => {
  const f = at(t, '3303000300');
  f.p.getSkillManager().setMaxLevel(core.Skill.FARMING, 14);
  await f.talk(); await f.choose(POTS);
  assert.equal(f.farming.smashing, 0);
  assert.equal(f.p.getDialogueManager().isActive(), false);
  f.p.getSkillManager().setMaxLevel(core.Skill.FARMING, 15);
  await f.talk(); await f.choose(POTS); await f.resume();
  f.p.getPacketSender().sendInterfaceRemoval();
  assert.equal(f.farming.smashing, 0);
});

test('the switch: "Consider it done.", the varbit with it, and back to the top menu (224/01533 ticks 1748-1911)', async t => {
  const f = at(t, '3333333331', [core.ItemIdentifiers.MY_NOTES]);
  await f.talk();
  for (const [option, on, next] of [[CALMER, false, SMASH], [SMASH, true, CALMER]]) {
    await f.choose(option);
    assert.equal(f.farming.autoSmash, !on, 'not with the player line');
    await f.resume();
    assert.equal(f.current().getText(), 'Consider it done.');
    assert.deepEqual([f.farming.autoSmash, f.varbit(9614)], [on, on ? 1 : 0]);
    await f.resume();
    assert.deepEqual(f.current().getOptions(), [next, SPIRITS, LEAVE]);
  }
});

test('an old save that switched smashing during the task keeps its switch until he is told', async t => {
  assert.ok((await at(t, '3303000311').talk()).includes(CALMER), "on since Otto's task, before the first pot");
  assert.ok((await at(t, '3303000320').talk()).includes(SMASH), 'switched off before he is told');
  assert.ok(!(await at(t, '3303000310').talk()).includes(SMASH), 'a new task');
  const f = at(t, '3303000320');
  await f.talk(); await f.choose(TRAINING); await f.readTo(); await f.choose(SMASHED); await f.readTo();
  assert.deepEqual([f.farming.smashing, f.farming.autoSmash], [3, false], 'telling him keeps the choice');
  assert.deepEqual(await f.talk(), [TRAINING, SMASH, LEAVE]);
});

test('whichever section is told last ends the training: his line, the top menu and his new greeting', async t => {
  for (const [stages, option] of [['3333333321', SMASHED], ['3333332331', SHIP]]) { // 224/01533 tick 922, 243/970004 tick 9461
    const f = at(t, stages);
    await f.talk(); await f.choose(TRAINING); await f.readTo(); await f.choose(option);
    assert.equal((await f.readTo()).at(-1), LAST);
    assert.deepEqual(f.current().getOptions(), [NOTES, CALMER, SPIRITS, LEAVE]);
    assert.equal(f.varbit(9613), 10);
    f.p.getPacketSender().sendInterfaceRemoval();
    await f.send({type: 'npc_option', index: otto.getIndex(), clickType: 1}, 3);
    assert.ok(f.current().getText().startsWith('Welcome back, friend of the spirits.'));
  }
  const f = at(t, '3330332331', [core.ItemIdentifiers.ZAMORAKIAN_HASTA]);
  await f.send({type: 'npc_option', index: otto.getIndex(), clickType: 1}, 3);
  assert.equal(f.current().getText(), GREETING);
  await f.readTo(); await f.choose(TRAINING); await f.readTo(); await f.choose(SHIP);
  assert.ok(!(await f.readTo()).includes(LAST), 'Herblore is still open');
  assert.deepEqual(f.current().getOptions(), [MORE, CONVERT, NO_MORE], '224/01533 tick 132');
  await f.choose(CONVERT);
  assert.equal((await f.readTo()).at(-1), 'Yes, I can convert a Zamorakian hasta into a spear. I do not charge for this service.');
});
