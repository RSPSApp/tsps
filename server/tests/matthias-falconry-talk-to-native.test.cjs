// Run after `yarn build`: node --test tests/matthias-falconry-talk-to-native.test.cjs
//
// Talk-to "could I have a go?" lends a falcon (Wiki: Falconry, 500 coins, or free once invested), through
// Matthias's real transcript: every plugin loaded, a real Player, his spawn (1340) and native
// npc_option / dialogue_continue packets.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const Catching = require('../plugins/skills/hunter/Catching.Hunter');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');

const MATTHIAS = 1340;
const AT = [2376, 3606, 0];
const INVEST = 'Could I invest in your setup here?';
let core, matthias, next = 9660;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  PM.emitServerStartup({});
  matthias = [...core.World.getNpcs()].find((npc) => npc && npc.getId() === MATTHIAS)
    ?? PM.spawnNpc({ id: MATTHIAS, x: AT[0], y: AT[1], z: 0, wanderRadius: 0 });
});
after(() => PM.emitServerShutdown({}));

function harness(t, coins) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername('falconer' + next); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 43).setCurrentLevel(core.Skill.HUNTER, 43);
  if (coins) player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, coins), false);
  const at = matthias.getLocation();
  player.setLocation(new core.Location(at.getX() + 1, at.getY(), 0)); player.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = player;
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); });
  const tick = () => { core.TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process(); core.TaskManager.process(); c.processTurnPackets(); };
  const send = async (packet) => { await c.dispatch([packet]); for (let i = 0; i < 3; i++) tick(); };
  const group = () => player.getPacketSender().getChatboxGroupId();
  const text = () => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
  const said = [], chat = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (message, ...rest) => { chat.push(String(message)); return sendMessage(message, ...rest); };
  async function menu() {
    for (let i = 0; i < 30; i++) {
      const current = player.getDialogueManager().getCurrent();
      if (typeof current?.getOptions === 'function') return current.getOptions();
      const pending = MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!player.getDialogueManager().isActive()) return null;
      if (text()) said.push(text());
      await send({ type: 'dialogue_continue', widgetId: (group() << 16) | (group() === 229 ? 4 : 5), childIndex: -1 });
    }
    return null;
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: options.indexOf(option) + 1 });
  }
  async function talk(option) {
    await send({ type: 'npc_option', index: matthias.getIndex(), clickType: option });
  }
  const op = (name) => matthias.getCurrentDefinition(player).getActions().findIndex((action) => action === name) + 1;
  return { player, said, chat, tick, text, group, menu, choose, talk, op };
}

const HAND_OUT = 'The falconer gives you a large leather glove and brings one of the smaller birds over to land on it.';
const GO = 'That sounds like fun; could I have a go?';
const weapon = (player) => player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId();

test('Talk-to "could I have a go?" then "Ok" takes 500 coins and lends a falcon', async (t) => {
  const f = harness(t, 1000);
  await f.talk(f.op('Talk-to'));
  await f.choose('What is this place?');
  await f.choose(GO);
  await f.choose('Ok, that seems reasonable.');
  await f.menu();
  assert.deepEqual(f.said.filter((line) => line.startsWith(HAND_OUT)), [HAND_OUT], 'one message box');
  assert.ok(!f.chat.some((line) => /lends you|leather glove/.test(line)), JSON.stringify(f.chat));
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE_2, 'a falcon lent');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 500, 'the 500-coin fee taken once');
});

test('Quick-falcon hands the falcon over with the same message box (rsprox 242/920303 tick 17477)', async (t) => {
  const f = harness(t, 1000);
  await f.talk(f.op('Quick-falcon'));
  assert.equal(f.group(), 229, 'a message box');
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /brings one of the<br>smaller birds/);
  assert.equal(await f.menu(), null);
  assert.deepEqual([f.said.map((line) => line.replace('<br>', ' ')), f.chat.filter((line) => /lends you|leather glove/.test(line))], [[HAND_OUT], []]);
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE_2);
});

test('an investor asking for a go is lent a falcon free', async (t) => {
  const f = harness(t, 1000);
  f.player.setAttribute('hunter:falconry-invested', true);
  await f.talk(f.op('Talk-to'));
  await f.choose('What is this place?');
  await f.choose(GO);
  await f.menu();
  assert.ok(f.said.includes('Absolutely, are you ready?'), JSON.stringify(f.said));
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE_2, 'a falcon lent');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000, 'no fee');
});

// Wiki (Falconry, 19 August 2026): weapon, shield and gloves come off by themselves if there is room for them.
test('a weapon, shield and gloves go into the pack when he lends a falcon', async (t) => {
  const I = core.ItemIdentifiers, E = core.Equipment;
  const worn = [[E.WEAPON_SLOT, I.BRONZE_DAGGER], [E.SHIELD_SLOT, I.WOODEN_SHIELD], [E.HANDS_SLOT, I.LEATHER_GLOVES]];
  for (const quick of [false, true]) {
    const f = harness(t, 1000);
    for (const [slot, id] of worn) f.player.getEquipment().set(slot, new core.Item(id, 1));
    if (quick) await f.talk(f.op('Quick-falcon'));
    else {
      await f.talk(f.op('Talk-to'));
      await f.choose('What is this place?');
      await f.choose(GO);
      await f.choose('Ok, that seems reasonable.');
      await f.menu();
    }
    assert.equal(weapon(f.player), I.FALCONERS_GLOVE_2, `lent (quick: ${quick})`);
    assert.equal(f.player.getEquipment().get(E.SHIELD_SLOT).getId(), -1);
    assert.equal(f.player.getEquipment().get(E.HANDS_SLOT).getId(), -1);
    for (const [, id] of worn) assert.equal(f.player.getInventory().getAmount(id), 1, `item ${id} is in the pack`);
    assert.equal(f.player.getInventory().getAmount(I.COINS), 500);
  }
});

test('with room for only some of it nothing comes off and nothing is paid', async (t) => {
  const I = core.ItemIdentifiers, E = core.Equipment;
  const f = harness(t, 1000);
  f.player.getEquipment().set(E.WEAPON_SLOT, new core.Item(I.BRONZE_DAGGER, 1));
  f.player.getEquipment().set(E.HANDS_SLOT, new core.Item(I.LEATHER_GLOVES, 1));
  f.player.getInventory().add(new core.Item(I.LOGS, 26), false);
  assert.equal(f.player.getInventory().getFreeSlots(), 1);
  await f.talk(f.op('Quick-falcon'));
  assert.ok(f.chat.includes('Remove your weapon, shield and gloves before borrowing a falcon.'), JSON.stringify(f.chat));
  assert.equal(weapon(f.player), I.BRONZE_DAGGER);
  assert.equal(f.player.getEquipment().get(E.HANDS_SLOT).getId(), I.LEATHER_GLOVES);
  assert.equal(f.player.getInventory().getAmount(I.COINS), 1000);
});

test('with a full pack a wielded weapon is put away first, and under 43 Hunter he lends none; neither pays', async (t) => {
  const armed = harness(t, 1000);
  armed.player.getInventory().add(new core.Item(core.ItemIdentifiers.LOGS, 27), false);
  armed.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_DAGGER, 1));
  await armed.talk(armed.op('Talk-to'));
  await armed.choose('What is this place?');
  await armed.choose(GO);
  await armed.choose('Ok, that seems reasonable.');
  await armed.menu();
  assert.ok(armed.said.some((line) => line.startsWith('Good, however you really need both hands free.')), JSON.stringify(armed.said));
  assert.equal(weapon(armed.player), core.ItemIdentifiers.BRONZE_DAGGER);
  assert.equal(armed.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);

  const novice = harness(t, 1000);
  novice.player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 42).setCurrentLevel(core.Skill.HUNTER, 42);
  await novice.talk(novice.op('Talk-to'));
  await novice.choose('What is this place?');
  await novice.choose(GO);
  await novice.menu();
  assert.ok(novice.said.some((line) => line.startsWith("I'm sorry, but training falcons is a lot of work")), JSON.stringify(novice.said));
  assert.equal(weapon(novice.player), -1);
  assert.equal(novice.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
});

// Wiki (Transcript:Matthias): "Could I have a go with your bird?" is the player's line, then {{tact|above}}. The jump
// used to resolve to its own option, so the line repeated until the jump limit. Now the line is said once and the
// conversation carries on.
test('"Could I have a go with your bird?" says the line once and carries on instead of repeating it', async (t) => {
  const f = harness(t, 1000);
  await f.talk(f.op('Talk-to'));
  await f.choose('Could I have a go with your bird?');
  const options = await f.menu();
  const asked = f.said.filter((line) => line === 'Could I have a go with your bird?');
  assert.ok(asked.length <= 1, `the line is said once: ${JSON.stringify(f.said)}`);
  // Nothing on the page names the target, so it carries on as the option above it ("What is this place?"), whose menu
  // holds the could-I-have-a-go question.
  assert.ok(f.said.includes('My name is Matthias, I am a falconer, and this is where I train my birds.'), JSON.stringify(f.said));
  assert.ok(options?.includes(GO), JSON.stringify(options));
});

// Live (rsprox 1002796 t12527-t12680, 1002985 t3679-t3747): a falcon that leaves an unretrieved catch goes back to
// Matthias, the glove stays empty, and a Talk-to offers to fetch it, free.
const FETCHED = 'The falconer brings a bird over to land on your glove.';
const RAN_AWAY = 'Hi, er, your falcon ran away.';

function wear(f, id) {
  f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
}

/** Catches a spotted kebbit through the real catch, with the roll forced to a hit. */
function catchKebbit(f) {
  const { player } = f, random = Math.random;
  const at = player.getLocation();
  const kebbit = PM.spawnNpc({ id: core.NpcIdentifiers.SPOTTED_KEBBIT, x: at.getX() + 2, y: at.getY(), z: 0, wanderRadius: 0 });
  Math.random = () => 0;
  try {
    Catching.catchNpc({ player, npc: kebbit, npcId: kebbit.getId() });
    for (let i = 0; i < 4; i++) f.tick();
  } finally { Math.random = random; }
}

test('a falcon that left its catch is fetched by Matthias for free, and flies again', async (t) => {
  const f = harness(t, 1000);
  wear(f, core.ItemIdentifiers.FALCONERS_GLOVE_2);
  catchKebbit(f);
  for (let i = 0; i < 101; i++) f.tick();
  assert.ok(f.chat.includes('Your falcon has left its prey. You see it heading back toward the falconer.'), JSON.stringify(f.chat));
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE, 'the glove stays empty');

  await f.talk(f.op('Talk-to'));
  assert.equal(f.text(), RAN_AWAY);
  assert.deepEqual(await f.menu(), ['Yes, please.', "Actually, I think I'll leave it for now."]);
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE, 'nothing before the answer');
  await f.choose('Yes, please.');
  await f.menu();
  assert.ok(f.said.includes(FETCHED), `a message box, not a chat line: ${JSON.stringify(f.said)}`);
  assert.ok(!f.chat.includes(FETCHED), JSON.stringify(f.chat));
  assert.ok(f.said.some((line) => line.startsWith('Right, try to be a bit more careful this time;')), JSON.stringify(f.said));
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE_2, 'the bird is back on the glove');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000, 'no fee');

  catchKebbit(f);
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE, 'the fetched falcon can be sent out');
});

test('leaving the lost falcon hands the glove back', async (t) => {
  const f = harness(t, 1000);
  wear(f, core.ItemIdentifiers.FALCONERS_GLOVE);
  await f.talk(f.op('Talk-to'));
  await f.choose("Actually, I think I'll leave it for now.");
  await f.menu();
  assert.ok(f.said.includes('You give the falcon glove back to Matthias.'), JSON.stringify(f.said));
  assert.equal(weapon(f.player), -1);
});

test('with the bird on the glove he asks how it goes, and takes both back', async (t) => {
  const f = harness(t, 1000);
  wear(f, core.ItemIdentifiers.FALCONERS_GLOVE_2);
  await f.talk(f.op('Talk-to'));
  await f.choose("I think I'll leave it for now.");
  await f.menu();
  assert.ok(f.said.includes("It's certainly harder than it looks."), JSON.stringify(f.said));
  assert.ok(f.said.includes('You give the falcon and glove back to Matthias.'), JSON.stringify(f.said));
  assert.equal(weapon(f.player), -1);
});

/** The player's falcons sitting on a catch. */
const falconsOut = (player) => [...core.World.getNpcs()].filter((npc) => npc && [1342, 1343, 1344].includes(npc.getId()) && npc.getOwner?.() === player);
const LEFT = 'Your falcon has left its prey. You see it heading back toward the falconer.';

async function fetchFalcon(f) {
  await f.talk(f.op('Talk-to'));
  assert.equal(f.text(), RAN_AWAY);
  await f.choose('Yes, please.');
  await f.menu();
}

// Live (rsprox 1003091 t7840-t8031, 1003097 t12667-t12731): the same conversation while the falcon still sits on its
// catch. That falcon stays out and leaves 101 ticks after its catch, whatever the fetched one is doing.
test('with the falcon still on its kebbit he fetches another, and the old one leaves on its own timer', async (t) => {
  const f = harness(t, 1000);
  const varbits = [];
  const sender = f.player.getPacketSender(), sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { if (id === 14192) varbits.push(value); return sendVarbit(id, value); };
  wear(f, core.ItemIdentifiers.FALCONERS_GLOVE_2);
  catchKebbit(f);
  const [old] = falconsOut(f.player);
  assert.ok(old, 'the first falcon is on its catch');
  await fetchFalcon(f);
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE_2);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000, 'no fee');
  assert.deepEqual(falconsOut(f.player), [old], 'the old falcon stays on its catch');
  assert.deepEqual(varbits, [5], 'the arrow stays on it');

  for (let i = 0; i < 60; i++) f.tick();
  catchKebbit(f);
  assert.deepEqual(varbits, [5, 0, 5], 'the new catch takes the arrow over');
  const newer = falconsOut(f.player).find((npc) => npc !== old);
  assert.ok(newer && old.isRegistered(), 'both are out');
  for (let i = 0; i < 101 && old.isRegistered(); i++) f.tick();
  assert.equal(f.chat.filter((line) => line === LEFT).length, 1);
  assert.deepEqual(falconsOut(f.player), [newer], 'the newer catch is untouched');
  assert.deepEqual(varbits, [5, 0, 5], 'and keeps its arrow');
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE);

  Catching.retrieve({ player: f.player, npc: newer });
  for (let i = 0; i < 3; i++) f.tick();
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE_2, 'the newer one is retrieved as usual');
  assert.deepEqual(varbits, [5, 0, 5, 0]);
});

test('retrieving an abandoned falcon gives no second bird, and leaving clears every falcon', async (t) => {
  const f = harness(t, 1000);
  wear(f, core.ItemIdentifiers.FALCONERS_GLOVE_2);
  catchKebbit(f);
  const [old] = falconsOut(f.player);
  await fetchFalcon(f);
  catchKebbit(f);
  assert.equal(falconsOut(f.player).length, 2);
  const home = f.player.getLocation().clone();
  f.player.setLocation(old.getLocation().clone().transform(1, 0));
  Catching.retrieve({ player: f.player, npc: old });
  for (let i = 0; i < 3; i++) f.tick();
  assert.equal(old.isRegistered(), false);
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE, 'the fetched one is still on its catch');
  assert.equal(falconsOut(f.player).length, 1);

  f.player.setLocation(home);
  await fetchFalcon(f);
  catchKebbit(f);
  assert.equal(falconsOut(f.player).length, 2);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(falconsOut(f.player).length, 0);
  assert.equal(weapon(f.player), core.ItemIdentifiers.FALCONERS_GLOVE, 'the empty glove stays on at a logout on the grounds');
});

test('a glove lost while his answer is open is not given a bird', async (t) => {
  const f = harness(t, 1000);
  wear(f, core.ItemIdentifiers.FALCONERS_GLOVE);
  await f.talk(f.op('Talk-to'));
  await f.menu();
  Catching.cleanup({ player: f.player });
  await f.choose('Yes, please.');
  await f.menu();
  assert.equal(weapon(f.player), -1);
  assert.ok(!f.said.includes(FETCHED), JSON.stringify(f.said));
});
