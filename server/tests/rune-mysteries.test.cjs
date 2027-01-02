// Run after `yarn build`: node --test tests/rune-mysteries.test.cjs
//
// Plays Rune Mysteries through the real plugins: NPC Talk-to, native dialogue_continue packets,
// the completion scroll and the essence teleport. Expectations follow rsprox captures 105488,
// 105577, 105338 and 105335, and Transcript:Rune Mysteries for the branches no capture plays.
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
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');

// The cache npc ids live clicks in the captures.
const DUKE = 815;
const SEDRIDOR = 5034;
const AUBURY = 2886;
const CROMPERTY = 5314;
const DISTENTOR = 11400;
const AIR_TALISMAN = 1438;
const PACKAGE = 290;
const NOTES = 291;
const VARBITS = [13720, 13721, 13722, 13723, 13724, 13725, 13726, 13728, 13735];

let core, next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function harness(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername('rune' + next); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(3104, 9571, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;

  const log = [];
  const sender = player.getPacketSender();
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { log.push(`message: ${message}`); return sendMessage(message); };

  const npcs = new Map();
  t.after(() => {
    player.getDialogueManager().reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
    for (const npc of npcs.values()) core.World.getRemoveNPCQueue().push(npc);
  });
  const npc = (id) => {
    if (!npcs.has(id)) {
      const spawned = PM.spawnNpc({ id, x: 3103, y: 9571, z: 0, wanderRadius: 0 }, 'RuneMysteriesTest');
      const forceChat = spawned.forceChat.bind(spawned);
      spawned.forceChat = (text) => { log.push(`npc overhead: ${text}`); return forceChat(text); };
      npcs.set(id, spawned);
    }
    return npcs.get(id);
  };
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  const send = async (packet) => { await connection.dispatch([packet]); tick(2); };
  const group = () => sender.getChatboxGroupId();

  /** Continues until a menu is up (its options) or the conversation is over (null). */
  async function menu() {
    for (let i = 0; i < 150; i++) {
      const current = player.getDialogueManager().getCurrent();
      if (typeof current?.getOptions === 'function') return current.getOptions();
      const pending = MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!player.getDialogueManager().isActive()) return null;
      const text = current?.getText?.()?.replace(/<br>/g, ' ').replace(/\s+/g, ' ');
      if (text && log[log.length - 1] !== `chat: ${text}`) log.push(`chat: ${text}`);
      await send({ type: 'dialogue_continue', widgetId: (group() << 16) | (group() === 229 ? 4 : 5), childIndex: -1 });
    }
    return assert.fail(`still talking: ${log.slice(-6).join(' | ')}`);
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(Array.isArray(options) && options.includes(option), `${option} in ${JSON.stringify(options)} after ${log.slice(-6).join(' | ')}`);
    await send({ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: options.indexOf(option) + 1 });
  }
  async function talk(id) {
    player.getDialogueManager().reset();
    sender.sendInterfaceRemoval();
    const target = npc(id);
    assert.equal(PM.emitNpcInteraction({ player, npc: target, npcId: target.getContentId(player), clickType: 1, handled: false }), true);
    tick(2);
  }
  /** Talks and plays the conversation through, taking `choices` in order; it must then be over. */
  async function converse(id, ...choices) {
    await talk(id);
    for (const choice of choices) await choose(choice);
    assert.equal(await menu(), null);
  }
  const said = (text) => log.filter((entry) => entry.endsWith(`: ${text}`) || entry.includes(text)).length;
  const stage = () => Number(player.getAttribute('quest.rune_mysteries.stage')) || 0;
  const has = (id) => player.getInventory().getAmount(id);
  const varbits = () => VARBITS.map((id) => sender.getVarbit(id));
  const setStage = (value) => player.setAttribute('quest.rune_mysteries.stage', value);

  return { player, sender, log, npc, tick, send, menu, choose, talk, converse, said, stage, has, varbits, setStage };
}

const AFTER_COMPLETION = [
  'Can you teleport me to the Rune Essence Mine?',
  'Who else knows the teleport to the Rune Essence Mine?',
  "Could you tell me about the old Wizards' Tower?",
  "I'd better get going.",
];

async function start(f) {
  await f.converse(DUKE, 'Have you any quests for me?', 'Yes.');
}

async function toPackage(f, ...extra) {
  await f.converse(SEDRIDOR, 'Okay, here you are.', ...(extra.length ? extra : ['Go ahead.', 'Yes, certainly.']));
}

test('a whole run follows the captures: stages, items, flags, tea, scroll and teleport menu', async (t) => {
  const f = harness(t);
  await start(f);
  assert.equal(f.stage(), 1);
  assert.equal(f.has(AIR_TALISMAN), 1);
  assert.equal(f.said("You've started a new quest"), 1);
  assert.equal(f.sender.getVarbit(13720), 1);

  await toPackage(f);
  assert.equal(f.stage(), 3);
  assert.equal(f.has(AIR_TALISMAN), 0);
  assert.equal(f.has(PACKAGE), 1);
  assert.equal(f.said('Really now? I am the Archmage you know.'), 1);
  // talisman, give, backstory, package, knowname, tower story
  assert.deepEqual(f.varbits(), [1, 1, 1, 1, 1, 0, 0, 0, 1]);

  f.player.setRunEnergy(20);
  await f.talk(AUBURY);
  const offered = await f.menu();
  assert.deepEqual(offered.slice(0, 3), ["I've been sent here with a package for you.", 'Yes please!', "Oh, it's a rune shop. No thank you, then."]);
  await f.choose("I've been sent here with a package for you.");
  const overhead = [];
  const forceChat = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { overhead.push(text); return forceChat(text); };
  await f.choose("I'd love a cup of tea.");
  assert.equal(await f.menu(), null);
  assert.equal(f.stage(), 5);
  assert.equal(f.has(PACKAGE), 0);
  assert.equal(f.has(NOTES), 1);
  assert.equal(f.said('Aubury hands you a cup of tea.'), 1);
  assert.deepEqual(overhead, ['Aaah, nothing like a nice cuppa tea!']);
  assert.equal(f.player.getRunEnergy(), 100);

  // Rev 241, 4f9cbc29 t814 and 0a32e027 t1117: scroll model and jingle.
  const model = (153 << 16) | 5;
  const packets = [];
  for (const name of ['sendJingle', 'sendItemOnInterfaces', 'sendInterfacePosition']) {
    const original = f.sender[name].bind(f.sender);
    f.sender[name] = (...args) => {
      if (name === 'sendJingle' || args[0] === model) packets.push([name, ...args]);
      return original(...args);
    };
  }
  await f.talk(SEDRIDOR);
  // The chatbox closes for the completion scroll; no menu yet.
  assert.equal(await f.menu(), null);
  f.tick(3);
  assert.equal(f.stage(), 6);
  assert.deepEqual(packets, [
    ['sendJingle', 154, 5869],
    ['sendItemOnInterfaces', model, AIR_TALISMAN, 400],
    ['sendInterfacePosition', model, 78, 128],
  ]);
  assert.equal(f.has(NOTES), 0);
  assert.equal(f.has(AIR_TALISMAN), 1);
  assert.equal(f.said('You hand the notes to Sedridor.'), 1);
  assert.equal(f.said("Congratulations, you've completed a quest"), 1);
  assert.equal(await f.menu(), null);
  assert.deepEqual(f.varbits(), [1, 1, 1, 1, 1, 1, 1, 0, 1]);

  await f.send({ type: 'widget_action', widgetId: (153 << 16) | 16, groupId: 153, childId: 16, opId: 1 });
  assert.deepEqual(await f.menu(), AFTER_COMPLETION);
  await f.choose('Can you teleport me to the Rune Essence Mine?');
  assert.equal(await f.menu(), null);
  f.tick(6);
  assert.deepEqual(f.log.filter((entry) => /senventior/i.test(entry)), ['npc overhead: Senventior Disthine Molenko!']);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2913, 4832]);
});

test('"Actually, I\'m not interested." still leads to the package, without the tower story', async (t) => {
  const f = harness(t);
  await start(f);
  await toPackage(f, "Actually, I'm not interested.", 'Yes, certainly.');
  assert.equal(f.stage(), 3);
  assert.equal(f.has(PACKAGE), 1);
  assert.deepEqual(f.varbits(), [1, 1, 1, 1, 1, 0, 0, 0, 0]);
});

test('asking for Sedridor himself still ends with "How do you know it?"', async (t) => {
  const f = harness(t);
  await start(f);
  await f.converse(SEDRIDOR, "No, I'll only give it to Sedridor.", 'Okay, here you are.', 'Go ahead.', 'Yes, certainly.');
  assert.equal(f.has(PACKAGE), 1);
});

test('after Sedridor proves who he is, the talisman is handed over', async (t) => {
  const f = harness(t);
  await start(f);
  await f.converse(SEDRIDOR, "No, I'll only give it to Sedridor.", "No, I don't think you are Sedridor.", 'Go ahead.', 'Yes, certainly.');
  assert.equal(f.has(PACKAGE), 1);
  assert.equal(f.said('Really now? I am the Archmage you know.'), 0);
});

test('turning the errand down leaves the talisman with Sedridor; asking again resumes', async (t) => {
  const f = harness(t);
  await start(f);
  await f.converse(SEDRIDOR, 'Okay, here you are.', 'Go ahead.', "No, I'm busy.");
  assert.equal(f.stage(), 2);
  assert.equal(f.has(AIR_TALISMAN), 0);
  await f.converse(SEDRIDOR, 'Go ahead.', 'Yes, certainly.');
  assert.equal(f.stage(), 3);
  assert.equal(f.has(PACKAGE), 1);
});

test('without the talisman: the full first talk, then "Welcome back" once, then the Duke replaces it', async (t) => {
  const f = harness(t);
  await start(f);
  f.player.getInventory().deleteNumber(AIR_TALISMAN, 1);
  await f.converse(SEDRIDOR, 'Okay, here you are.');
  assert.equal(f.said("I don't seem to have it with me."), 1);
  await f.converse(SEDRIDOR);
  assert.equal(f.said('Welcome back, adventurer. Do you have that talisman now?'), 1);
  assert.equal(f.said('Well come back when you have it.'), 1);

  await f.converse(DUKE, 'What did you want me to do again?');
  assert.equal(f.said('chat: What did you want me to do again?'), 1);
  assert.equal(f.has(AIR_TALISMAN), 1);

  f.log.length = 0;
  await f.talk(SEDRIDOR);
  await f.choose('Go ahead.');
  assert.equal(f.said('Welcome back, adventurer. Do you have that talisman now?'), 1);
  await f.choose('Yes, certainly.');
  assert.equal(await f.menu(), null);
  assert.equal(f.stage(), 3);
  assert.equal(f.has(PACKAGE), 1);
});

test('a lost package and lost notes are replaced, and Sedridor sends the player back for lost notes', async (t) => {
  const f = harness(t);
  await start(f);
  await toPackage(f);
  f.player.getInventory().deleteNumber(PACKAGE, 1);
  await f.converse(AUBURY, "I've been sent here with a package for you.");
  assert.equal(f.said('Come back when you have it.'), 1);
  await f.converse(SEDRIDOR);
  assert.equal(f.has(PACKAGE), 1);

  await f.converse(AUBURY, "I've been sent here with a package for you.", 'No, thank you.');
  assert.equal(f.has(NOTES), 1);
  f.player.getInventory().deleteNumber(NOTES, 1);
  await f.converse(SEDRIDOR);
  assert.equal(f.said("I don't have them."), 1);
  assert.equal(f.stage(), 5);
  await f.converse(AUBURY);
  assert.equal(f.has(NOTES), 1);
});

test('the post-quest menus match the captures, and each question sets its flag', async (t) => {
  const f = harness(t);
  f.setStage(6);
  await f.talk(SEDRIDOR);
  assert.deepEqual(await f.menu(), [...AFTER_COMPLETION.slice(0, 3), "Nothing thanks, I'm just looking around."]);
  await f.choose('Who else knows the teleport to the Rune Essence Mine?');
  assert.deepEqual(await f.menu(), [
    'Can you teleport me to the Rune Essence Mine?',
    "Could you tell me about the old Wizards' Tower?",
    'Thanks for the information.',
  ]);
  assert.equal(f.sender.getVarbit(13728), 1);
  await f.choose("Could you tell me about the old Wizards' Tower?");
  assert.deepEqual(await f.menu(), [
    'Can you teleport me to the Rune Essence Mine?',
    'Who else knows the teleport to the Rune Essence Mine?',
    'Thanks for the information.',
  ]);
  assert.equal(f.sender.getVarbit(13735), 1);
  await f.choose('Thanks for the information.');
  assert.equal(await f.menu(), null);
  assert.equal(f.said('My pleasure.'), 1);
});

test('Sedridor is asked about an odd gem only while an elemental gem is carried, and is shown the first of them', async (t) => {
  const { ItemStatementDialogue } = require('../dist/game/model/dialogues/entries/impl/ItemStatementDialogue');
  const shown = [];
  const send = ItemStatementDialogue.prototype.send;
  t.mock.method(ItemStatementDialogue.prototype, 'send', function (player) {
    shown.push([this.itemId, this.text]);
    return send.call(this, player);
  });
  const I = core.ItemIdentifiers;
  const ODD_GEM = 'I found this rather odd gem in my travels.';
  for (const [carried, first] of [
    [[I.EARTH_EMERALD], I.EARTH_EMERALD],
    [[I.EARTH_EMERALD, I.FIRE_RUBY, I.WATER_SAPPHIRE], I.WATER_SAPPHIRE],
    [[I.FIRE_RUBY, I.AIR_DIAMOND], I.AIR_DIAMOND],
  ]) {
    const f = harness(t);
    f.setStage(6);
    await f.talk(SEDRIDOR);
    assert.equal((await f.menu()).includes(ODD_GEM), false, 'no gem, no option');
    for (const id of carried) f.player.getInventory().add(new core.Item(id, 1), true);
    shown.length = 0;
    await f.converse(SEDRIDOR, ODD_GEM);
    assert.deepEqual(shown, [[first, 'You show Archmage Sedridor the gem.']]);
    assert.equal(f.said('Maybe there are any other gems out there'), 1, 'and he goes on to the end');
    for (const id of carried) assert.equal(f.has(id), 1, 'the gem stays with the player');
  }
});

test('before the quest, a wizard refuses the teleport in live\'s words', async (t) => {
  const f = harness(t);
  // Wizard Cromperty's Teleport, as rsprox 105650 and 105652 click it.
  const cromperty = f.npc(CROMPERTY);
  PM.emitNpcInteraction({ player: f.player, npc: cromperty, npcId: cromperty.getContentId(f.player), clickType: 3, handled: false });
  assert.equal(f.said('You need to have completed the Rune Mysteries Quest to use this feature.'), 1);
});

test("Wizard Distentor's dialogue teleport reaches the essence mine, chanting once", async (t) => {
  const f = harness(t);
  f.setStage(6);
  await f.talk(DISTENTOR);
  await f.choose('Can you teleport me to the Rune Essence?');
  assert.equal(await f.menu(), null);
  f.tick(6);
  assert.deepEqual(f.log.filter((entry) => /senventior/i.test(entry)), ['npc overhead: Senventior Disthine Molenko!']);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2913, 4832]);
});

test('Aubury offers no essence teleport before the quest', async (t) => {
  const f = harness(t);
  await f.talk(AUBURY);
  const options = await f.menu();
  assert.ok(!options.some((option) => /Rune Essence/.test(option)), JSON.stringify(options));
});

test('quest conditions on pages shared with the anniversary event still answer for their own NPC', async (t) => {
  const f = harness(t);
  const ask = (npcId, own, text) => PM.emitNpcDialogueCondition({
    player: f.player, npcId, text, pages: [{ page: own }, { page: '25th Anniversary event' }], playing: { page: own },
  });
  const ids = core.NpcIdentifiers;
  const done = 'If the player has completed Rune Mysteries:';
  assert.equal(ask(AUBURY, 'Aubury', done), false, 'before the quest');
  f.setStage(6);
  assert.equal(ask(AUBURY, 'Aubury', done), true, 'after the quest');
  // The other quest NPCs on the shared page answer from their own quest, never from the event.
  assert.equal(ask(ids.APOTHECARY, 'Apothecary', 'If the player has completed Romeo & Juliet:'), false);
  assert.equal(ask(ids.APOTHECARY, 'Apothecary', 'If player has not started Romeo & Juliet:'), true);
  assert.equal(ask(ids.FATHER_LAWRENCE, 'Father Lawrence', 'If the player has not started Romeo & Juliet:'), true);
});

test('login restores the quest\'s progress varbits', async (t) => {
  const f = harness(t);
  f.setStage(6);
  f.player.setAttribute('rune-mysteries:heard', [13728]);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(f.varbits(), [1, 1, 1, 1, 0, 1, 1, 1, 0]);
});

const QUESTS = 'Have you any quests for me?';
const AGAIN = 'What did you want me to do again?';
const setQuest = (f, key, stage) => f.player.setAttribute(`quest.${key}.stage`, stage);
const fill = (f) => { while (!f.player.getInventory().isFull()) f.player.getInventory().add(new core.Item(1265, 1), true); };

/** Quests whose page the Duke plays, at stages where they claim him. */
const OWNERS = [
  ['dragon_slayer_i', 1], ['dragon_slayer_i', 3], ['dragon_slayer_i', 9], ['dragon_slayer_i', 10],
  ['the_lost_tribe', 2], ['the_lost_tribe', 5], ['the_lost_tribe', 10],
];

for (const [key, at] of OWNERS) {
  test(`${key} stage ${at}: the Duke starts the quest, hands over the talisman once and replaces a lost one`, async (t) => {
    const f = harness(t);
    setQuest(f, key, at);
    await f.converse(DUKE, QUESTS, 'No.');
    assert.deepEqual([f.stage(), f.has(AIR_TALISMAN)], [0, 0], 'declined');

    await f.converse(DUKE, QUESTS, 'Yes.');
    assert.deepEqual([f.stage(), f.has(AIR_TALISMAN)], [1, 1]);
    assert.equal(f.said("You've started a new quest"), 1);

    await f.converse(DUKE, AGAIN);
    assert.equal(f.said('Okay, will do.'), 1);
    assert.equal(f.has(AIR_TALISMAN), 1, 'no second one while it is carried');

    f.player.getInventory().deleteNumber(AIR_TALISMAN, 1);
    await f.converse(DUKE, AGAIN);
    assert.equal(f.has(AIR_TALISMAN), 1, 'replaced');
  });
}

test('the whole quest can be finished during Dragon Slayer I, and the Duke then has nothing more', async (t) => {
  const f = harness(t);
  setQuest(f, 'dragon_slayer_i', 1);
  await f.converse(DUKE, QUESTS, 'Yes.');
  await f.converse(SEDRIDOR, 'Okay, here you are.', 'Go ahead.', 'Yes, certainly.');
  assert.deepEqual([f.stage(), f.has(AIR_TALISMAN), f.has(PACKAGE)], [3, 0, 1]);
  await f.converse(DUKE, QUESTS);
  assert.equal(f.said('The only job I had was the delivery of that talisman'), 1);
  await f.converse(AUBURY, "I've been sent here with a package for you.", 'No, thank you.');
  assert.deepEqual([f.stage(), f.has(PACKAGE), f.has(NOTES)], [5, 0, 1]);
  await f.converse(SEDRIDOR);
  assert.deepEqual([f.stage(), f.has(NOTES), f.has(AIR_TALISMAN)], [6, 0, 1]);
  await f.converse(DUKE, QUESTS);
  assert.equal(f.said('No, all is well for me.'), 1);
  assert.equal(f.has(AIR_TALISMAN), 1);
});

test('the Dragon Slayer shield is still offered and handed over', async (t) => {
  const f = harness(t);
  setQuest(f, 'dragon_slayer_i', 2);
  await f.converse(DUKE, 'I seek a shield that will protect me from dragonbreath.', 'Elvarg, the dragon of Crandor island!',
    'Yes', 'So, are you going to give me the shield or not?');
  assert.equal(f.has(1540), 1);
});

test('a full inventory: nothing is said to be handed over, and talking again with room gives it', async (t) => {
  const f = harness(t);
  fill(f);
  await f.converse(DUKE, QUESTS, 'Yes.');
  assert.deepEqual([f.stage(), f.has(AIR_TALISMAN)], [1, 0]);
  await f.converse(DUKE, AGAIN);
  assert.equal(f.said('The Duke hands you the talisman.'), 0);
  assert.equal(f.said('Make some room'), 1);
  f.player.getInventory().deleteNumber(1265, 1);
  await f.converse(DUKE, AGAIN);
  assert.equal(f.has(AIR_TALISMAN), 1);

  await f.converse(SEDRIDOR, 'Okay, here you are.', 'Go ahead.', 'Yes, certainly.');
  f.player.getInventory().deleteNumber(PACKAGE, 1); fill(f); f.log.length = 0;
  await f.converse(SEDRIDOR);
  assert.equal(f.said('hands you a package'), 0);
  f.player.getInventory().deleteNumber(1265, 1);
  await f.converse(SEDRIDOR);
  assert.equal(f.has(PACKAGE), 1);

  await f.converse(AUBURY, "I've been sent here with a package for you.", 'No, thank you.');
  f.player.getInventory().deleteNumber(NOTES, 1); fill(f); f.log.length = 0;
  await f.converse(AUBURY);
  assert.equal(f.said('hands you some research notes'), 0);
  f.player.getInventory().deleteNumber(1265, 1);
  await f.converse(AUBURY);
  assert.equal(f.has(NOTES), 1);
});
