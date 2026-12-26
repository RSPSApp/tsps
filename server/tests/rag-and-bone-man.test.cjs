// Run after yarn build: node --test tests/rag-and-bone-man.test.cjs
// Rag and Bone Man I and II through the loaded plugins, a registered player and decoded client messages, against two
// local revision 243 recordings of a whole run of each quest ("I t…" and "II t…" are their ticks).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('./helpers/clean-hook-log.cjs');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { ForceMovement } = require('../dist/game/model/ForceMovement');
const { ForceMovementTask } = require('../dist/game/task/impl/ForceMovementTask');
const Runtime = require('../plugins/quests/QuestRuntime');

const INVENTORY = 149 << 16;
const OOM_TILE = [3361, 3505];
const FIRE = 26185, FIRE_TILE = [3360, 3505];
const SPAM = 105, GAME = 0;
/** The component each chatbox is continued on (or picked from): a head left and right, a message, an item, two items, a menu. */
const CONTINUES = { 231: 5, 217: 5, 229: 4, 193: 0, 11: 4, 219: 1 };
const ALL_II = (1 << 27) - 1;
const A = {
  stageI: 'quest.rag_and_bone_man_i.stage', handedI: 'quest.rag_and_bone_man_i.handed',
  stageII: 'quest.rag_and_bone_man_ii.stage', handedII: 'quest.rag_and_bone_man_ii.bones',
};
let core, I, next = 8800;
const errors = [], realError = console.error;
console.error = (...args) => { errors.push(args); realError(...args); };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...OOM_TILE);
  core.RegionManager.loadMapFiles(3085, 3251);
  const { ShopDefinitionLoader } = require('../dist/game/definition/loader/impl/ShopDefinitionLoader');
  new ShopDefinitionLoader().load();
  core.ShopManager.initialize();
  PM.emitServerStartup({});
});
after(() => {
  try { PM.emitServerShutdown({}); } finally { console.error = realError; }
  assert.deepEqual(errors, [], 'no plugin hook logged an error');
});

const login = ({ p }) => PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
const quest = (key) => Runtime.getRegisteredQuests().findLast((entry) => entry.key === key);
const questI = () => quest('rag_and_bone_man_i'), questII = () => quest('rag_and_bone_man_ii');

function actor(t, attributes = {}, items = []) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const name = `ragbone${next++}`;
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  p.moveTo(new core.Location(OOM_TILE[0], OOM_TILE[1] - 1, 0));
  p.setNeedsPlacement(false);
  for (const [skill, level] of [['SLAYER', 40], ['DEFENCE', 20]]) p.getSkillManager().setMaxLevel(core.Skill[skill], level);
  for (const [key, value] of Object.entries(attributes)) p.setAttribute(key, value);
  for (const id of items) p.getInventory().adds(id, 1);
  const connection = new ClientConnection(channel);
  connection.player = p;
  p.getSession().setPlayer(p);
  p.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
  const log = [], heads = new Map(), frames = [];
  const sender = p.getPacketSender();
  const spy = (target, method, note) => {
    const real = target[method];
    target[method] = function (...args) { const line = note(...args); if (line) log.push(line); return real.apply(this, args); };
  };
  spy(sender, 'sendTypedMessage', (type, text) => ['chat', type, text]);
  spy(p, 'sendMessage', (text) => ['chat', GAME, text]);
  spy(sender, 'sendSound', (id) => ['sound', id]);
  spy(sender, 'sendJingle', (id) => ['jingle', id]);
  spy(p, 'performAnimation', (animation) => ['anim', animation?.getId?.()]);
  spy(sender, 'sendConfig', (id, value) => id === 714 && ['varp', id, value]);
  spy(sender, 'sendVarbit', (id, value) => [2044, 2047, 2048, 2049, 16875, 16876].includes(id) && ['varbit', id, value]);
  spy(sender, 'sendClientScript', (id, ...args) => id === 418 && ['script', id, ...args]);
  spy(sender, 'sendInterfaceScript', (id, args) => id === 2046 && ['script', id, ...args]);
  spy(sender, 'sendInterfaceAnimation', (uid, id) => void heads.set(uid, id));
  spy(p.getSession(), 'sendClientPacket', (frame) => void frames.push(frame));
  const npcs = [];
  t.after(() => {
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    for (const npc of npcs) if (npc.isRegistered()) core.World.getNpcs().remove(npc);
    if (p.isRegistered()) core.World.getPlayers().remove(p);
  });
  const self = {
    p, log,
    count: (id) => p.getInventory().getAmount(id),
    slots: () => p.getInventory().getItems().map((item) => (item && item.getId() >= 0 ? item.getId() : -1)),
    tick: (count = 1) => { for (let i = 0; i < count; i++) core.World.process(); },
    take: () => log.splice(0),
    varbit: (id) => sender.getVarbit(id),
    varp: () => sender.getVarp(714),
    npc(id, x, y) {
      const npc = core.NPC.create(id, new core.Location(x, y, 0));
      assert.equal(core.World.getNpcs().add(npc), true);
      npcs.push(npc);
      return npc;
    },
    oom() { return (self.old ??= self.npc(core.NpcIdentifiers.ODD_OLD_MAN, ...OOM_TILE)); },
    send: (message) => connection.dispatch([message]),
    /** The same message acted on now, as in the player's turn. */
    now: (message) => connection.dispatch([message], true),
    /** The chatbox's own continue, or option `slot` (from 1) of a menu. */
    resume: (slot = -1, group = sender.getChatboxGroupId()) => self.now({ type: 'dialogue_continue', widgetId: (group << 16) | CONTINUES[group], childIndex: slot }),
    frames,
    /** Talk-to, then every line, box and menu up to the end or the first menu with no choice left. */
    async talk(npc = self.oom(), choices = []) {
      const option = npc.getCurrentDefinition(p).getActions().findIndex((action) => action === 'Talk-to');
      assert.ok(option >= 0);
      await self.send({ type: 'npc_option', index: npc.getIndex(), clickType: option + 1 });
      for (let i = 0; i < 6 && !p.getDialogueManager().getCurrent(); i++) self.tick();
      return self.converse(choices);
    },
    async converse(choices = []) {
      const said = [], queue = [...choices];
      for (let i = 0; i < 200; i++) {
        const menu = core.MultiChatboxPrompt.getPending(p);
        if (menu) {
          said.push(`${menu.title === 'Select an option' ? '' : `${menu.title} `}[${menu.options.join('|')}]`);
          if (!queue.length) return said;
          const slot = menu.options.indexOf(queue.shift());
          assert.ok(slot >= 0, `the menu offers the choice: ${menu.options}`);
          await self.resume(slot + 1);
          continue;
        }
        const line = p.getDialogueManager().getCurrent();
        if (!line) break;
        const kind = line.constructor.name;
        if (kind === 'PlayerDialogue') said.push(`ME: ${line.getText()}`);
        else if (kind === 'NpcDialogue') {
          if (line.speakerName === 'Sack') assert.deepEqual([line.getNpcId(), heads.get((231 << 16) | 2)], [1266, -1], 'the sack has its own head, and it is still');
          said.push(`${{ 'Odd Old Man': 'OOM', Sack: 'SACK', Fortunato: 'FORT' }[line.speakerName ?? core.NpcDefinition.forId(line.getNpcId()).getName()] ?? line.speakerName}: ${line.getText()}`);
        } else if (kind === 'DoubleItemStatementDialogue') said.push(`BOX ${line.getItemIds()}: ${line.getText()}`);
        else if (kind === 'ItemStatementDialogue') said.push(`BOX ${line.getItemId()}: ${line.getText()}`);
        else if (kind === 'StatementDialogue') said.push(`TEXT: ${line.getText?.() ?? line.text}`);
        await self.resume();
      }
      assert.deepEqual(queue, [], `every choice was offered: ${said.join('\n')}`);
      return said;
    },
    async use(slot, target) {
      const itemId = self.slots()[slot];
      assert.ok(itemId >= 0, `slot ${slot} holds an item`);
      if (typeof target === 'number') {
        await self.send({ type: 'inventory_use_on', slot, itemId, target: { kind: 'inventory', slot: target, itemId: self.slots()[target] } });
      } else if (target === 'fire') {
        await self.send({ type: 'item_on_object', objectId: FIRE, x: FIRE_TILE[0], y: FIRE_TILE[1], itemId, slot, widgetId: INVENTORY });
      } else {
        await self.send({ type: 'item_on_npc', targetIndex: target.getIndex(), itemId, slot, widgetId: INVENTORY });
      }
    },
  };
  return self;
}

const nothingUp = (a) => ({ talk: a.p.getDialogueManager().isActive(), chat: a.p.getPacketSender().getChatboxGroupId(), menu: !!core.MultiChatboxPrompt.getPending(a.p) });
const CLEAR = { talk: false, chat: -1, menu: false };
const WINE_SHOP_PANEL = 300;
const chat = (entries, type) => entries.filter((entry) => entry[0] === 'chat' && entry[1] === type).map((entry) => entry[2]);
const byName = (names) => names.map((name) => I[name]);
const II_NAMES = ['WOLF_BONE', 'BAT_WING', 'RAT_BONE', 'BABY_DRAGON_BONE', 'OGRE_RIBS', 'JOGRE_BONE', 'ZOGRE_BONE', 'MOGRE_BONE',
  'DAGANNOTH_RIBS', 'SNAKE_SPINE', 'ZOMBIE_BONE', 'WEREWOLF_BONE', 'MOSS_GIANT_BONE', 'FIRE_GIANT_BONE', 'ICE_GIANT_RIBS',
  'TERRORBIRD_WING', 'GHOUL_BONE', 'TROLL_BONE', 'SEAGULL_WING', 'UNDEAD_COW_RIBS', 'EXPERIMENT_BONE', 'RABBIT_BONE',
  'BASILISK_BONE', 'DESERT_LIZARD_BONE', 'CAVE_GOBLIN_SKULL', 'VULTURE_WING', 'JACKAL_BONE'];
const I_NAMES = ['GOBLIN_SKULL', 'BEAR_RIBS', 'BIG_FROG_LEG', 'RAM_SKULL', 'UNICORN_BONE', 'MONKEY_PAW', 'GIANT_RAT_BONE', 'GIANT_BAT_WING'];
const polishedOf = (name) => I[`${name}_2`], pottedOf = (name) => I[`${name}_IN_VINEGAR`];
const POLISH = "Just grab a pot, add some vinegar, stick the bones in, then boil them on a fire or range. I get my vinegar from a Wine Merchant in Draynor called Fortunato.";
const PITCH = [
  'ME: What is it?',
  "OOM: Well, while I'm sure I do have all the bones I need now, I do wonder if... well, maybe it might be good to have a few more...",
  'ME: You want more bones?', 'OOM: Er...', 'SACK: Mumble.',
  'OOM: Yes, I suppose so. Would you be open to fetching some more for me?',
  'Start the Rag and Bone Man II quest? [Yes.|No.]',
];

test('quest I: the opening talk, the mumbling menu and the refusal (I t219-t301)', async (t) => {
  const a = actor(t);
  const said = await a.talk(undefined, ['Who are you, and what are all these bones doing here?', 'Where is that mumbling coming from?',
    'Anything I can do to help?', 'No.']);
  assert.equal(said[0], 'OOM: Oh, hello there. Can I help you with something?');
  assert.equal(said[1], "[Who are you, and what are all these bones doing here?|No. I'm good.]");
  const snag = said.indexOf('ME: What sort of a snag?');
  assert.match(said[snag - 1], /run into a bit of a snag\.$/);
  assert.equal(said[snag + 1], 'OOM: Well, I seem to have discovered that I am a few bones short.');
  assert.ok(said.includes("[Anything I can do to help?|Where is that mumbling coming from?|Well, good luck with that.]"));
  assert.ok(said.includes("[Anything I can do to help?|Well, good luck with that.]"), 'the mumbling is asked once');
  assert.ok(said.includes('Start the Rag and Bone Man I quest? [Yes.|No.]'));
  assert.equal(said.at(-1), 'ME: Wow, trying to guilt trip much?');
  assert.equal(questI().getStage(a.p), 0);
  assert.equal(a.varbit(2044), 1, 'rag_oom_speach, set as help is offered');

  const again = await a.talk(undefined, ['Do you still need some help with those bones?']);
  assert.equal(again[0], 'OOM: Oh, hello again. Can I help you with something?');
  assert.equal(again[1], "[Do you still need some help with those bones?|No. I'm good.]");
  assert.equal(again.at(-1), 'Start the Rag and Bone Man I quest? [Yes.|No.]');
});

test('quest I: Yes starts it on varp 714 = 1 with the start message, and Bye! moves it to 2 (I t314-t329)', async (t) => {
  const a = actor(t);
  a.p.setAttribute('quest.rag_and_bone_man_i.declined', 1);
  a.take();
  const said = await a.talk(undefined, ['Do you still need some help with those bones?', 'Yes.']);
  assert.equal(said.at(-1), 'OOM: Bye!');
  assert.ok(said.includes("ME: Yes. I'll give you a hand."));
  assert.equal(questI().getStage(a.p), 1);
  const log = a.take();
  assert.deepEqual(log.filter((entry) => entry[0] === 'varp').map((entry) => entry[2]), [1, 2]);
  assert.ok(chat(log, GAME).some((text) => /^You've started a new quest: .*Rag and Bone Man I</.test(text)));
});

test('quest I: with no bones he points at the list and gives the hints still needed (I t337-t357)', async (t) => {
  const a = actor(t, { [A.stageI]: 1, [A.handedI]: 0b1 });
  const said = await a.talk(undefined, ['So about these bones I need to collect...', 'Do you know where I can find the bones I need?']);
  assert.equal(said[1], "[So about these bones I need to collect...|No. I'm good.]");
  assert.ok(said.includes('ME: Not at the moment.'));
  assert.ok(said.includes(`OOM: Oh, and remember to clean them first. ${POLISH}`));
  assert.ok(!said.some((line) => line.includes('goblins around Lumbridge')), 'the goblin bone is already in');
  assert.equal(said.filter((line) => /^OOM: .*(bears|big frogs|find a ram|unicorns|Monkeys|Giant rats|Giant bats)/.test(line)).length, 7);
});

test('unclean bones: he explains the polishing in either quest (I t1340, II t5270)', async (t) => {
  for (const [state, item] of [
    [{ [A.stageI]: 1 }, 'GOBLIN_SKULL'], [{ [A.stageI]: 1 }, 'GOBLIN_SKULL_IN_VINEGAR'],
    [{ [A.stageI]: 2, [A.stageII]: 1 }, 'WOLF_BONE_IN_VINEGAR'],
  ]) {
    const a = actor(t, state, [I[item]]);
    const said = await a.talk(undefined, ['So about these bones I need to collect...']);
    assert.deepEqual(said.slice(-3), ['ME: Yes, I have some here, but they need cleaning.',
      `OOM: Well, just grab${POLISH.slice('Just grab'.length)}`, 'ME: Okay, thanks.']);
    core.World.getNpcs().remove(a.old);
  }
});

test('one pot is poured on the click and gives the empty jug back (I t1093)', async (t) => {
  const a = actor(t, {}, [I.JUG_OF_VINEGAR, I.POT]);
  a.take();
  await a.use(0, 1);
  a.tick();
  assert.deepEqual(a.slots().slice(0, 3), [I.JUG, I.POT_OF_VINEGAR, -1]);
  const log = a.take();
  assert.deepEqual(chat(log, SPAM), ['You pour some vinegar into the pot.']);
  assert.deepEqual(log.filter((entry) => entry[0] === 'sound'), [['sound', 1737]]);
});

test('several pots ask how many, then one is poured a tick, the first on the choice (I t1103-t1110)', async (t) => {
  const a = actor(t, {}, [...Array(3).fill(I.JUG_OF_VINEGAR), ...Array(5).fill(I.POT)]);
  a.take();
  await a.use(0, 4);
  a.tick();
  const [menu] = a.take().filter((entry) => entry[0] === 'script' && entry[1] === 2046);
  assert.ok(menu, 'skillmulti opens');
  assert.equal(menu[2], 38);
  assert.match(menu[3], /^How many pots would you like to fill\?\|Pot of vinegar/);
  assert.equal(menu[4], 3, 'the most is what the jugs fill');
  assert.equal(a.count(I.POT_OF_VINEGAR), 0);
  await a.now({ type: 'dialogue_continue', widgetId: (270 << 16) | 15, childIndex: 3 });
  assert.equal(a.count(I.POT_OF_VINEGAR), 1);
  a.tick();
  assert.equal(a.count(I.POT_OF_VINEGAR), 2);
  a.tick();
  assert.equal(a.count(I.POT_OF_VINEGAR), 3);
  a.tick(3);
  assert.deepEqual([a.count(I.POT_OF_VINEGAR), a.count(I.POT), a.count(I.JUG)], [3, 2, 3]);
});

test('a raw bone on an empty pot needs vinegar first (I t885)', async (t) => {
  const a = actor(t, {}, [I.GOBLIN_SKULL, I.POT]);
  a.tick(); // the area's music unlock
  a.take();
  await a.use(0, 1);
  a.tick();
  assert.deepEqual(chat(a.take(), GAME), ["You'll need to fill the pot with vinegar first."]);
  assert.deepEqual(a.slots().slice(0, 2), [I.GOBLIN_SKULL, I.POT]);
});

test('one bone in a pot adds every raw bone carried, one a tick, the used one first (II t5467-t5476)', async (t) => {
  const a = actor(t, {}, [...Array(4).fill(I.POT_OF_VINEGAR), I.SNAKE_SPINE, I.CAVE_GOBLIN_SKULL, I.UNDEAD_COW_RIBS, I.BAT_WING, I.WOLF_BONE]);
  a.take();
  await a.use(5, 3);
  a.tick(3);
  assert.equal(a.count(I.POT_OF_VINEGAR), 1);
  a.tick(3);
  const log = a.take();
  assert.deepEqual(chat(log, SPAM), ['cave goblin skull', 'snake spine', 'undead cow ribs', 'bat wing']
    .map((name) => `You add the ${name} to the pot of vinegar.`));
  assert.deepEqual(log.filter((entry) => entry[0] === 'sound'), Array(4).fill(['sound', 1741]));
  assert.deepEqual(a.slots().slice(0, 4), byName(['CAVE_GOBLIN_SKULL', 'SNAKE_SPINE', 'UNDEAD_COW_RIBS', 'BAT_WING'].map((n) => `${n}_IN_VINEGAR`)));
  assert.equal(a.count(I.WOLF_BONE), 1, 'no pot is left for the last');
});

test('polishing on the fire: seq 897 and synth 2577, the bone and its pot three ticks later, the next a tick after (II t5279-t5287)', async (t) => {
  const a = actor(t, { [A.stageI]: 2, [A.stageII]: 1 }, byName(['WOLF_BONE_IN_VINEGAR', 'ZOGRE_BONE_IN_VINEGAR', 'BABY_DRAGON_BONE_IN_VINEGAR']));
  a.p.moveTo(new core.Location(FIRE_TILE[0], FIRE_TILE[1] - 1, 0));
  a.tick(2);
  a.take();
  await a.use(1, 'fire');
  const timeline = [];
  for (let tick = 0; tick < 16; tick++) {
    a.tick();
    for (const entry of a.take()) if (['anim', 'sound'].includes(entry[0]) || (entry[0] === 'chat' && /polished/.test(entry[2]))) timeline.push([tick, ...entry]);
  }
  const start = timeline[0][0];
  const cycle = (at, name) => [[at, 'anim', 897], [at, 'sound', 2577], [at + 3, 'chat', GAME, `You heat the pot and obtain a polished ${name} bone.`]];
  assert.deepEqual(timeline.map(([tick, ...entry]) => [tick - start, ...entry]),
    [...cycle(0, 'zogre'), ...cycle(4, 'wolf'), ...cycle(8, 'baby blue dragon')]);
  assert.deepEqual(a.slots().slice(0, 6), [...byName(['WOLF_BONE_2', 'ZOGRE_BONE_2', 'BABY_DRAGON_BONE_2']), I.POT, I.POT, I.POT]);
});

test('polishing stops as the player walks off, and a bone half done stays in its pot', async (t) => {
  const a = actor(t, { [A.stageI]: 1 }, byName(['GOBLIN_SKULL_IN_VINEGAR', 'BEAR_RIBS_IN_VINEGAR']));
  a.p.moveTo(new core.Location(FIRE_TILE[0], FIRE_TILE[1] - 1, 0));
  a.tick(2);
  await a.use(0, 'fire');
  a.tick(2);
  PM.emitCustomEvent('player:interaction-cleared', { player: a.p });
  a.tick(12);
  assert.deepEqual(a.slots().slice(0, 3), [...byName(['GOBLIN_SKULL_IN_VINEGAR', 'BEAR_RIBS_IN_VINEGAR']), -1]);
});

test('every bone has a potted and a polished form that the plugins know', async (t) => {
  for (const name of [...I_NAMES, ...II_NAMES]) {
    assert.ok(Number.isInteger(pottedOf(name)) && Number.isInteger(polishedOf(name)), name);
    const a = actor(t, {}, [I.POT_OF_VINEGAR, I[name]]);
    a.take();
    await a.use(1, 0);
    a.tick();
    assert.deepEqual(chat(a.take(), SPAM), [`You add the ${core.ItemDefinition.forId(I[name]).getName().toLowerCase()} to the pot of vinegar.`]);
    assert.equal(a.count(pottedOf(name)), 1);
  }
});

test('quest I: the last bones end it at varp 714 = 4, and he asks for more once the scroll is closed (I t1430-t1483)', async (t) => {
  const a = actor(t, { [A.stageI]: 1, 'quest.rag_and_bone_man_i.briefed': 1 }, I_NAMES.map(polishedOf));
  a.take();
  const said = await a.talk(undefined, ['So about these bones I need to collect...']);
  const box = said.indexOf(`BOX ${polishedOf('GOBLIN_SKULL')},${polishedOf('BEAR_RIBS')}: You give some bones to the Odd Old Man.`);
  assert.equal(said[box - 1], 'OOM: Great! Let me take a look at them.');
  assert.deepEqual(said.slice(box + 1), [
    "OOM: I think that's the last of them! The museum will be thrilled to know I've completed the collection.",
    "ME: Well, I'm just glad I could help. I can't wait to see the displays once they are finished.",
    "OOM: Oh, yes, the displays! Yes, I'm sure they'll be great. Many thanks for your help!",
  ]);
  assert.equal(a.slots().every((id) => id === -1), true);
  assert.equal(questI().isComplete(a.p), true);
  const log = a.take();
  assert.deepEqual(log.filter((entry) => entry[0] === 'varp').map((entry) => entry[2]).filter((v, i, all) => v !== all[i - 1]), [3, 4]);
  assert.deepEqual(log.filter((entry) => entry[0] === 'jingle'), [['jingle', 152]]);
  a.tick(2);
  assert.equal(a.p.getInterfaceId(), 153, 'the completion scroll');
  await a.send({ type: 'widget_action', widgetId: (153 << 16) | 16, groupId: 153, childId: 16, buttonNum: 1 });
  a.tick();
  const more = await a.converse(['No.']);
  assert.deepEqual(more, [
    'OOM: Hmm... You know, while you were out collecting bones, I did do another review of the ones I already had here, and I did notice something...',
    ...PITCH, 'ME: Sorry, but I think one set of bones was enough for me.',
    'OOM: Oh, okay. That is a big shame, but you know where I am if you change your mind.',
  ]);
  assert.equal(questII().getStage(a.p), 0, 'nothing starts quest II but Yes');
});

test('quest II: only Yes starts it, on varbit 16875, with varp 714 left at 4 (II t305-t352)', async (t) => {
  const a = actor(t, { [A.stageI]: 2 });
  Runtime.sendQuestVarps({ player: a.p });
  const bye = await a.talk(undefined, ["I'd best be off."]);
  assert.deepEqual(bye, ['OOM: Oh, hello again.', "[So how are those displays coming along?|I'd best be off.]", "ME: I'd best be off."]);
  assert.equal(questII().getStage(a.p), 0, 'talking to him does not start it');
  a.take();
  const said = await a.talk(undefined, ['So how are those displays coming along?', 'Yes.', 'Could you remind me how to polish bones?']);
  assert.ok(said.includes("OOM: Wonderful! The full list is just on the wall there. Don't forget to get them nicely polished first. Good luck!"));
  assert.ok(said.includes("[Could you remind me how to polish bones?|I'd best get to it.]"));
  assert.equal(questII().getStage(a.p), 1);
  assert.equal(a.varbit(16875), 1);
  assert.equal(a.varp(), 4);
  assert.ok(chat(a.take(), GAME).some((text) => /^You've started a new quest: .*Rag and Bone Man II</.test(text)));
});

test('quest II: he counts what is left after a hand-in, by talk or by using a bone on him (II t5316, t5392, t5612)', async (t) => {
  const left = (names) => ALL_II & ~names.reduce((bits, name) => bits | (1 << II_NAMES.indexOf(name)), 0);
  const a = actor(t, { [A.stageI]: 2, [A.stageII]: 1, [A.handedII]: left(['ZOGRE_BONE', 'OGRE_RIBS', 'WOLF_BONE', 'BAT_WING', 'JACKAL_BONE']) },
    [polishedOf('ZOGRE_BONE'), I.COINS, polishedOf('OGRE_RIBS')]);
  const some = await a.talk(undefined, ['So about these bones I need to collect...']);
  assert.deepEqual(some.slice(-4), ['ME: Yes, I have some here.', 'OOM: Great! Let me take a look at them.',
    `BOX ${polishedOf('ZOGRE_BONE')},${polishedOf('OGRE_RIBS')}: You give some bones to the Odd Old Man.`,
    'OOM: Many thanks! Come see me again once you have some more.']);
  assert.equal(a.count(I.COINS), 1);

  a.p.getInventory().adds(polishedOf('WOLF_BONE'), 1);
  a.p.getInventory().adds(polishedOf('JACKAL_BONE'), 1);
  await a.use(a.slots().indexOf(polishedOf('JACKAL_BONE')), a.oom());
  a.tick(2);
  assert.deepEqual(await a.converse(), [`BOX ${polishedOf('WOLF_BONE')},${polishedOf('JACKAL_BONE')}: You give some bones to the Odd Old Man.`,
    'OOM: Many thanks! Come see me again once you have the last one.']);
  assert.equal(a.p.getAttribute(A.handedII), left(['BAT_WING']));
});

test('quest II: the last bone gives both rewards and no choice (II t5676-t5697)', async (t) => {
  const a = actor(t, { [A.stageI]: 2, [A.stageII]: 1, [A.handedII]: ALL_II & ~0b10 }, [polishedOf('BAT_WING')]);
  login(a);
  await a.use(0, a.oom());
  a.tick(2);
  const said = await a.converse();
  assert.equal(said[0], `BOX ${polishedOf('BAT_WING')}: You give a bone to the Odd Old Man.`);
  assert.deepEqual(a.take().filter((entry) => entry[0] === 'jingle'), [['jingle', 152]]);
  assert.equal(said.at(-1), 'OOM: Anyway, I have a couple of fun things here I can give to you as thanks. Enjoy!');
  assert.ok(!said.some((line) => line.startsWith('[')), 'no menu');
  assert.equal(questII().isComplete(a.p), true);
  assert.deepEqual([a.count(I.RAM_SKULL_HELM), a.count(I.BONESACK)], [1, 1]);
  assert.deepEqual([16875, 2048, 2049].map(a.varbit), [2, 1, 1]);
  assert.equal(a.varp(), 4);
  assert.deepEqual(Runtime.rewardLines(questII(), a.p).slice(1), ['1 Quest Point', '5,000 Prayer XP', 'A Ram Skull Helm', 'A Bonesack']);
  assert.equal(questII().scrollItemId, I.RAM_SKULL_HELM);
});

test('after quest II he replaces what was lost and only that, then shows the menu again (II t5730-t5767)', async (t) => {
  const a = actor(t, { [A.stageI]: 2, [A.stageII]: 2 }, [I.RAM_SKULL_HELM]);
  const said = await a.talk(undefined, ['I think I lost that sack you gave me.', "I'm guessing those displays are about done now?"]);
  assert.equal(said[1], "[I'm guessing those displays are about done now?|I think I lost that sack you gave me.|I'd best be off.]");
  assert.ok(said.includes(`BOX ${I.BONESACK}: The Odd Old Man gives you another bonesack.`));
  assert.ok(said.includes("[I'm guessing those displays are about done now?|I'd best be off.]"));
  assert.equal(said.at(-1), 'TEXT: You do not meet all of the requirements to start the Rag and Bone Man III quest.');
  assert.deepEqual([a.count(I.RAM_SKULL_HELM), a.count(I.BONESACK)], [1, 1]);
});

test('a quest cut short after its last hand-in is finished by talking to him again', async (t) => {
  const one = actor(t, { [A.stageI]: 1, [A.handedI]: 0xff });
  login(one);
  assert.equal(one.varp(), 3);
  await one.talk(undefined, ['So about these bones I need to collect...']);
  assert.equal(questI().isComplete(one.p), true);
  const two = actor(t, { [A.stageI]: 2, [A.stageII]: 1, [A.handedII]: ALL_II });
  await two.talk(undefined, ['So about these bones I need to collect...']);
  assert.equal(questII().isComplete(two.p), true);
  assert.deepEqual([two.count(I.RAM_SKULL_HELM), two.count(I.BONESACK)], [1, 1]);
});

test('a worn or banked reward is not lost, so he does not offer another', async (t) => {
  const a = actor(t, { [A.stageI]: 2, [A.stageII]: 2 });
  a.p.getBank(0).adds(I.BONESACK, 1);
  a.p.getEquipment().setItem(0, new core.Item(I.RAM_SKULL_HELM, 1));
  assert.deepEqual((await a.talk()).at(-1), "[I'm guessing those displays are about done now?|I'd best be off.]");
});

test('polishing with a full inventory drops the empty pot rather than losing it (ours)', async (t) => {
  const a = actor(t, {}, [pottedOf('WOLF_BONE'), ...Array(27).fill(I.POT)]);
  a.p.moveTo(new core.Location(FIRE_TILE[0], FIRE_TILE[1] - 1, 0));
  a.tick();
  await a.use(0, 'fire');
  a.tick(8);
  assert.deepEqual([a.count(polishedOf('WOLF_BONE')), a.count(I.POT)], [1, 27]);
  const dropped = core.ItemOnGroundManager.ownedBy(a.p.getUsername()).filter((entry) => entry.getItem().getId() === I.POT);
  assert.equal(dropped.length, 1);
});

test('products go in the first free slot, the empty jug where its jug was (I t1092, t1110, t1146; II t5123, t5340)', async (t) => {
  const set = (a, slots) => { for (const [slot, id] of Object.entries(slots)) a.p.getInventory().setItem(Number(slot), new core.Item(id, 1)); };
  const held = (a) => Object.fromEntries(a.slots().flatMap((id, slot) => (id < 0 ? [] : [[slot, id]])));
  const a = actor(t);
  set(a, { 7: I.JUG_OF_VINEGAR, 3: I.POT });
  await a.use(7, 3);
  a.tick();
  assert.deepEqual(held(a), { 0: I.POT_OF_VINEGAR, 7: I.JUG });
  const b = actor(t);
  set(b, { 0: I.WOLF_BONE, 1: I.POT, 5: I.BAT_WING, 20: I.POT_OF_VINEGAR, 21: I.POT_OF_VINEGAR });
  await b.use(0, 20);
  b.tick(2);
  assert.deepEqual(held(b), { 0: pottedOf('WOLF_BONE'), 1: I.POT, 2: pottedOf('BAT_WING') });
  const c = actor(t);
  c.p.moveTo(new core.Location(FIRE_TILE[0], FIRE_TILE[1] - 1, 0));
  c.tick();
  set(c, { 0: I.POT, 11: pottedOf('WOLF_BONE') });
  await c.use(11, 'fire');
  c.tick(6);
  assert.deepEqual(held(c), { 0: I.POT, 1: polishedOf('WOLF_BONE'), 2: I.POT });
});

test('quest II warns a player below 40 Slayer or 20 Defence before its question, and still starts', async (t) => {
  const WARNING = 'TEXT: Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it.';
  for (const [slayer, defence, warned] of [[39, 20, true], [40, 19, true], [40, 20, false]]) {
    const a = actor(t, { [A.stageI]: 2 });
    a.p.getSkillManager().setMaxLevel(core.Skill.SLAYER, slayer);
    a.p.getSkillManager().setMaxLevel(core.Skill.DEFENCE, defence);
    const said = await a.talk(undefined, ['So how are those displays coming along?', 'Yes.', "I'd best get to it."]);
    const at = said.indexOf('Start the Rag and Bone Man II quest? [Yes.|No.]');
    assert.equal(said[at - 1] === WARNING, warned, `Slayer ${slayer}, Defence ${defence}`);
    assert.equal(said.filter((line) => line === WARNING).length, warned ? 1 : 0);
    assert.equal(questII().getStage(a.p), 1);
    core.World.getNpcs().remove(a.old);
  }
});

test('a quest I start left before "Bye!" reaches varp 714 = 2 on the next talk (ours)', async (t) => {
  const a = actor(t, { [A.stageI]: 1 });
  login(a);
  assert.equal(a.varp(), 1);
  await a.talk(undefined, ["No. I'm good."]);
  assert.equal(a.varp(), 2);
});

test('the Wish-list opens the long scroll, struck through as bones go in (II t407, t5327)', async (t) => {
  const read = async (a) => {
    a.take();
    a.p.moveTo(new core.Location(3361, 3506, 0));
    a.tick();
    await a.send({ type: 'object_option', id: 14010, x: 3361, y: 3507, clickType: 1 });
    a.tick(3);
    return a.take().find((entry) => entry[0] === 'script' && entry[1] === 418)?.slice(2);
  };
  const first = actor(t, { [A.stageI]: 1, [A.handedI]: 0b1 });
  assert.deepEqual(await read(first), ['', '<str>Goblin</str><br>Bear<br>Big Frog<br>Ram<br>Unicorn<br>Monkey<br>Giant Rat<br>Giant Bat']);
  const second = actor(t, { [A.stageI]: 2, [A.stageII]: 1, [A.handedII]: 0b1 });
  const [title, text] = await read(second);
  assert.equal(title, '');
  assert.match(text, /^<str>Wolf<\/str><br>Bat<br>Rat<br>Baby Blue Dragon<br>.*<br>Massive Desert Lizard<br>Cave Goblin<br>Vulture<br>Jackal$/);
  assert.equal(second.varbit(16876), 1, 'rag_quest_2_checked_list');
});

test('the journals are the recorded ones (I t1236, II before and after the list)', (t) => {
  const a = actor(t, { [A.stageI]: 1, [A.handedI]: 0b10 });
  const plain = (lines) => lines.map((line) => line.replace(/<col=[0-9a-f]+>|<\/col>/g, ''));
  const one = plain(questI().buildJournal(a.p, questI()));
  assert.equal(one[0], '<str>I spoke with an Odd Old Man living in Silvarea. He told me he');
  assert.equal(one[6], 'Draynor Village can sort me out with some Vinegar.');
  assert.deepEqual(one.slice(8, 13), ['I still need to deliver Polished Bones from the', 'following creatures:', 'Goblin', '<str>Bear</str>', 'Big Frog']);
  const b = actor(t, { [A.stageI]: 2, [A.stageII]: 1 });
  assert.ok(plain(questII().buildJournal(b.p, questII())).join(' ').endsWith('to see what he needs.'));
  b.p.setAttribute('quest.rag_and_bone_man_ii.checked-list', 1);
  const two = plain(questII().buildJournal(b.p, questII()));
  assert.equal(two[6], 'Vinegar.');
  assert.equal(two.length, 10 + 27);
});

test('Fortunato is asked once, then offers a refill (I t1044-t1086)', async (t) => {
  const a = actor(t, { [A.stageI]: 1 });
  a.p.moveTo(new core.Location(3085, 3250, 0));
  a.tick();
  const fortunato = a.npc(core.NpcIdentifiers.FORTUNATO, 3085, 3251);
  const first = await a.talk(fortunato);
  assert.equal(first.at(-1), 'FORT: Aaaah... say no more, friend. I have some in specially.');
  assert.equal(a.varbit(2047), 1);
  assert.deepEqual([a.p.getInterfaceId(), nothingUp(a)], [WINE_SHOP_PANEL, CLEAR], 'the shop opens on the continue');
  await a.now({ type: 'interface_close' });
  assert.ok(a.p.getInterfaceId() <= 0);
  const refill = await a.talk(fortunato, ['Not today.']);
  assert.deepEqual(refill, ['FORT: Ah! Good afternoon to you. I take it you have come for a vinegar refill?', '[Yes please.|Not today.]',
    'ME: Not today.', 'FORT: Well, just remember I have some in stock for you when you want it.']);
  assert.ok(a.p.getInterfaceId() <= 0);
  await a.talk(fortunato, ['Yes please.']);
  assert.deepEqual([a.p.getInterfaceId(), nothingUp(a)], [WINE_SHOP_PANEL, CLEAR], 'and again');
  a.tick(2);
  assert.equal(a.p.getInterfaceId(), WINE_SHOP_PANEL, 'it stays');
});

test("Fortunato's own talks before and after quest I open the shop on the continue too", async (t) => {
  for (const [stage, choice] of [[0, 'Yes, what are you selling?'], [2, 'Yes.']]) {
    const a = actor(t, { [A.stageI]: stage });
    a.p.moveTo(new core.Location(3085, 3250, 0));
    a.tick();
    await a.talk(a.npc(core.NpcIdentifiers.FORTUNATO, 3085, 3251), [choice]);
    assert.deepEqual([a.p.getInterfaceId(), nothingUp(a)], [WINE_SHOP_PANEL, CLEAR], choice);
  }
});

test('a recent wine thief still gets no talk from Fortunato before or after quest I', async (t) => {
  for (const stage of [0, 2]) {
    const a = actor(t, { [A.stageI]: stage, 'thieving:stall-thefts': { wine: Date.now() + 60_000 } });
    a.p.moveTo(new core.Location(3085, 3250, 0));
    a.tick();
    const fortunato = a.npc(core.NpcIdentifiers.FORTUNATO, 3085, 3251), said = [];
    fortunato.forceChat = (text) => said.push(text);
    await a.send({ type: 'npc_option', index: fortunato.getIndex(), clickType: fortunato.getCurrentDefinition(a.p).getActions().indexOf('Talk-to') + 1 });
    a.tick(3);
    assert.equal(said[0], "You're the thief who stole from me!");
    assert.deepEqual(nothingUp(a), CLEAR);
  }
});

test('Bone Voyage keeps him for its lucky charm, and "something else" reaches the bones', async (t) => {
  const a = actor(t, { [A.stageI]: 2, [A.stageII]: 1, 'quest.bone_voyage.stage': 9, 'quest.bone_voyage.charm': 1 });
  const said = await a.talk(undefined, ['Talk about something else.', "I'd best be off."]);
  assert.match(said[0], /Talk about lucky charms\./);
  assert.ok(said.includes("[So about these bones I need to collect...|I'd best be off.]"));
});

test('login sends both quests their own state, and old saves keep theirs', (t) => {
  const a = actor(t, { [A.stageI]: 2, [A.stageII]: 2, 'quest.rag_and_bone_man_ii.rewards': 1, 'quest.rag_and_bone_man_i.boiler': I.GOBLIN_SKULL_IN_VINEGAR });
  login(a);
  assert.equal(a.varp(), 4);
  assert.deepEqual([2044, 2048, 2049, 16875].map(a.varbit), [1, 1, 1, 2]);
  assert.equal(a.count(I.GOBLIN_SKULL_IN_VINEGAR), 1, 'a bone left in the old pot-boiler comes back');
  const b = actor(t, { [A.stageI]: 1, 'quest.rag_and_bone_man_i.vinegar-asked': 1 });
  login(b);
  assert.deepEqual([b.varp(), b.varbit(2047), b.varbit(16875)], [1, 1, 0]);
});

test('Rag and Bone Man II needs only the first quest', async (t) => {
  const a = actor(t, {});
  const said = await a.talk();
  assert.equal(said[0], 'OOM: Oh, hello there. Can I help you with something?');
  assert.equal(questII().getStage(a.p), 0);
});

// ---------------------------------------------------------------------------
// Against the public rsprox.com recordings of quest I after the update (ids in docs/quests/rag-and-bone-man-i)
// ---------------------------------------------------------------------------

/** The ground items of these ids that the client was sent (packets 54 and 55): what, and for how many ticks. */
function groundItems(a, ids) {
  const seen = [];
  for (const frame of a.frames) {
    if (frame[0] !== 54 && frame[0] !== 55) continue;
    for (let i = 0, at = 3 + 6; i < frame.readUInt16BE(3 + 4); i++, at += 34) {
      const itemId = frame.readUInt16BE(at + 4), created = frame.readInt32BE(at + 15), until = frame.readInt32BE(at + 19);
      if (ids.includes(itemId)) seen.push({ itemId, publicAfter: until && until - created, lies: frame.readInt32BE(at + 23) - created });
    }
  }
  return seen;
}

test("quest I's bones lie 200 ticks with no public time, and only their killer is sent them (2f5a2889 t608-t966)", (t) => {
  const FOES = { GOBLIN_SKULL: 'GOBLIN', BEAR_RIBS: 'GRIZZLY_BEAR', BIG_FROG_LEG: 'BIG_FROG', RAM_SKULL: 'RAM', UNICORN_BONE: 'UNICORN',
    MONKEY_PAW: 'MONKEY_4', GIANT_RAT_BONE: 'GIANT_RAT', GIANT_BAT_WING: 'GIANT_BAT' };
  const a = actor(t, { [A.stageI]: 1 }), bystander = actor(t, { [A.stageI]: 1 });
  a.tick();
  for (const foe of Object.values(FOES)) PM.emitNpcDeath({ npc: a.npc(core.NpcIdentifiers[foe], ...OOM_TILE), npcId: core.NpcIdentifiers[foe], killer: a.p });
  const ids = byName(I_NAMES);
  const lying = () => core.ItemOnGroundManager.ownedBy(a.p.getUsername()).filter((entry) => ids.includes(entry.getItem().getId()));
  a.tick();
  const sent = groundItems(a, ids);
  assert.deepEqual([...new Set(sent.map((entry) => entry.itemId))].sort(), [...ids].sort(), 'one of each');
  for (const entry of sent) assert.deepEqual([entry.publicAfter, entry.lies], [0, 200]);
  a.tick(197);
  assert.equal(lying().length, 8);
  a.tick(3);
  assert.equal(lying().length, 0, 'gone after 200');
  assert.deepEqual(groundItems(bystander, ids), [], 'nobody else was sent one');
});

test("quest II's bones keep the server's ordinary time for an untradeable drop", (t) => {
  const a = actor(t, { [A.stageI]: 2, [A.stageII]: 1 }), bystander = actor(t);
  a.tick();
  PM.emitNpcDeath({ npc: a.npc(core.NpcIdentifiers.WOLF, ...OOM_TILE), npcId: core.NpcIdentifiers.WOLF, killer: a.p });
  a.tick();
  const [bone] = groundItems(a, [I.WOLF_BONE]);
  assert.deepEqual([bone.publicAfter, bone.lies], [100, 300]);
  a.tick(150);
  assert.deepEqual(groundItems(bystander, [I.WOLF_BONE]), []);
});

test('polishing waits a tick more after walking up, and starts at once when already there (856ff56a t1171-t1176, 6d7bb68c t18948-t18953; 2f5a2889 t1543)', async (t) => {
  for (const [from, wait] of [[[FIRE_TILE[0] + 3, FIRE_TILE[1] - 1], 2], [[FIRE_TILE[0], FIRE_TILE[1] - 1], null]]) {
    const a = actor(t, { [A.stageI]: 1 }, byName(['GOBLIN_SKULL_IN_VINEGAR', 'BEAR_RIBS_IN_VINEGAR']));
    a.p.moveTo(new core.Location(...from, 0));
    a.tick(2);
    a.take();
    await a.use(0, 'fire');
    let stepped = null, at = a.p.getLocation().clone();
    const seen = [];
    for (let tick = 1; tick <= 16; tick++) {
      a.tick();
      if (!a.p.getLocation().equals(at)) { stepped = tick; at = a.p.getLocation().clone(); }
      for (const entry of a.take()) if (entry[0] === 'anim' || /polished/.test(entry[2])) seen.push([tick, entry[0]]);
    }
    const start = wait === null ? 1 : stepped + wait;
    assert.equal(stepped === null, wait === null);
    assert.deepEqual(seen, [[start, 'anim'], [start + 3, 'chat'], [start + 4, 'anim'], [start + 7, 'chat']]);
  }
});

/** On a forced move of a few ticks, as an obstacle's or a scene's. */
const forced = (a) => core.TaskManager.submit(new ForceMovementTask(a.p, 3, new ForceMovement(a.p.getLocation().clone(), new core.Location(0, -1, 0), 0, 90, 0, -1)));
const FIRE_USE = (a, id) => a.now({ type: 'item_on_object', objectId: FIRE, x: FIRE_TILE[0], y: FIRE_TILE[1], itemId: id, slot: a.slots().indexOf(id), widgetId: INVENTORY });
/** What ends the polishing, and what is left to show for it. */
const ENDS = {
  'another inventory action': (a) => a.p.clearPendingAction(),
  'cooking on the same fire': (a) => FIRE_USE(a, I.RAW_SHRIMPS),
  'lighting a log': (a) => a.now({ type: 'inventory_use_on', slot: a.slots().indexOf(I.TINDERBOX), itemId: I.TINDERBOX,
    target: { kind: 'inventory', slot: a.slots().indexOf(I.LOGS), itemId: I.LOGS } }),
  'a teleport being cast': (a) => a.p.setTeleporting(true),
  'a move elsewhere': (a) => a.p.moveTo(new core.Location(3222, 3218, 0)),
  'a forced move': forced,
};
for (const [end, act] of Object.entries(ENDS)) test(`polishing ends with ${end}, in the wait after walking up and between two bones`, async (t) => {
  const items = ['GOBLIN_SKULL_IN_VINEGAR', 'BEAR_RIBS_IN_VINEGAR', 'RAW_SHRIMPS', 'LOGS', 'TINDERBOX'];
  const potted = (a) => byName(items.slice(0, 2)).map(a.count);
  /** Whether a bone went on the fire since the last look; food on it sounds the same. */
  const begins = (a) => a.take().some((entry) => entry[0] === 'sound' && entry[1] === 2577) && !end.startsWith('cooking');
  const a = actor(t, { [A.stageI]: 1 }, byName(items));
  a.p.moveTo(new core.Location(FIRE_TILE[0] + 3, FIRE_TILE[1] - 1, 0));
  a.tick(2);
  await a.use(0, 'fire');
  const from = a.p.getLocation().clone();
  for (let i = 0; i < 6 && a.p.getLocation().equals(from); i++) a.tick();
  a.tick(); // the op has come; the arrive delay's tick is next
  assert.ok(!a.take().some((entry) => entry[0] === 'sound'), 'not begun');
  await act(a);
  const slots = potted(a);
  a.tick(12);
  assert.equal(begins(a), false, 'nothing begins');
  assert.deepEqual([slots, potted(a), a.count(polishedOf('GOBLIN_SKULL')), a.count(polishedOf('BEAR_RIBS'))], [[1, 1], [1, 1], 0, 0], 'in the wait');
  const b = actor(t, { [A.stageI]: 1 }, byName(items));
  b.p.moveTo(new core.Location(FIRE_TILE[0], FIRE_TILE[1] - 1, 0));
  b.tick(2);
  await b.use(0, 'fire');
  for (let i = 0; i < 12 && b.count(polishedOf('GOBLIN_SKULL')) === 0; i++) b.tick();
  b.take();
  await act(b);
  b.tick(12);
  assert.equal(begins(b), false, 'no other begins');
  assert.deepEqual([b.count(polishedOf('GOBLIN_SKULL')), ...potted(b)], [1, 0, 1], 'after the first');
});

test('a use of a bone on the fire in the tick of the arrive delay is ignored, and nothing is polished on a teleport', async (t) => {
  const useNow = (a) => {
    const object = core.MapObjects.getPrivateArea(a.p, FIRE, new core.Location(...FIRE_TILE, 0));
    return PM.emitItemOnObject({ player: a.p, object, objectId: FIRE, itemId: I.GOBLIN_SKULL_IN_VINEGAR, item: a.p.getInventory().getItems()[0], itemSlot: 0, location: {}, handled: false });
  };
  const animations = (a) => a.take().filter((entry) => entry[0] === 'anim' && entry[1] === 897).length;
  const a = actor(t, { [A.stageI]: 1 }, byName(['GOBLIN_SKULL_IN_VINEGAR', 'BEAR_RIBS_IN_VINEGAR']));
  a.p.moveTo(new core.Location(FIRE_TILE[0] + 3, FIRE_TILE[1] - 1, 0));
  a.tick(2);
  await a.use(0, 'fire');
  let begun = 0;
  for (let i = 0; i < 12 && !begun; i++) { a.tick(); begun = animations(a); }
  assert.equal(begun, 1);
  assert.equal(useNow(a), true);
  assert.equal(animations(a), 0, 'the delay eats it');
  const b = actor(t, { [A.stageI]: 1 }, byName(['GOBLIN_SKULL_IN_VINEGAR']));
  b.p.moveTo(new core.Location(FIRE_TILE[0], FIRE_TILE[1] - 1, 0));
  b.tick(2);
  b.p.setTeleporting(true);
  b.take();
  useNow(b);
  assert.equal(animations(b), 0);
});

const AWAY = [3222, 3218];
const RUN_VARP = 173, SPELLBOOK = 218, VARROCK_TABLET = 8007;
const whole = (a) => ({
  stages: [questI().getStage(a.p), questII().getStage(a.p)],
  attributes: Object.values(A).concat(['quest.rag_and_bone_man_i.briefed', 'quest.rag_and_bone_man_i.declined', 'quest.rag_and_bone_man_i.vinegar-asked'])
    .map((key) => Number(a.p.getAttribute(key)) || 0),
  items: a.slots(),
  xp: ['COOKING', 'PRAYER'].map((skill) => a.p.getSkillManager().getExperience(core.Skill[skill])),
  floor: core.ItemOnGroundManager.ownedBy(a.p.getUsername()).length,
  panel: Math.max(0, a.p.getInterfaceId()),
});
/** What is up: a menu, a line or a box; null when the talk is over. */
const up = (a) => core.MultiChatboxPrompt.getPending(a.p) ?? a.p.getDialogueManager().getCurrent() ?? null;
/** Continues it, or picks the next of `choices`. */
function answer(a, choices) {
  const menu = core.MultiChatboxPrompt.getPending(a.p);
  if (!menu) return a.resume();
  const slot = menu.options.indexOf(choices.shift() ?? menu.options[0]);
  assert.ok(slot >= 0, `the menu offers the choice: ${menu.options}`);
  return a.resume(slot + 1);
}
const BONES = 'So about these bones I need to collect...';
const FORTUNATO_TILE = [3085, 3251];
const LOW = (a) => a.p.getSkillManager().setMaxLevel(core.Skill.SLAYER, 1);
/** Every talk of quest I, and those that lead on to quest II: the state, the pack, the choices. */
const TALKS = {
  'the start': [{}, [], ['Who are you, and what are all these bones doing here?', 'Where is that mumbling coming from?', 'Anything I can do to help?', 'Yes.']],
  'no bones': [{ [A.stageI]: 1 }, [], [BONES, 'Do you know where I can find the bones I need?']],
  'some bones': [{ [A.stageI]: 1 }, ['GOBLIN_SKULL_2', 'BEAR_RIBS_2'], [BONES]],
  'the last bones': [{ [A.stageI]: 1, [A.handedI]: 0b11111100 }, ['GOBLIN_SKULL_2', 'BEAR_RIBS_2'], [BONES]],
  'the last bone used on him': [{ [A.stageI]: 1, [A.handedI]: 0b11111110 }, ['GOBLIN_SKULL_2'], [], { use: true }],
  "quest II's offer": [{ [A.stageI]: 2 }, [], ['So how are those displays coming along?', 'Yes.', "I'd best get to it."]],
  "quest II's offer with its warning": [{ [A.stageI]: 2 }, [], ['So how are those displays coming along?', 'Yes.', "I'd best get to it."], { prepare: LOW }],
  'a lost helm': [{ [A.stageI]: 2, [A.stageII]: 2 }, [], ['I think I lost that helmet you gave me.', "I'd best be off."]],
  "Bone Voyage's way here": [{ [A.stageI]: 2, 'quest.bone_voyage.stage': 9, 'quest.bone_voyage.charm': 1 }, [], ['Talk about something else.', "I'd best be off."]],
  "Bone Voyage's own words": [{ [A.stageI]: 2, 'quest.bone_voyage.stage': 9, 'quest.bone_voyage.charm': 1 }, [], ['Talk about lucky charms.']],
  "Bone Voyage's charm": [{ [A.stageI]: 2, 'quest.bone_voyage.stage': 9 }, [], ['Talk about lucky charms.', "I'm making a cursed voyage."]],
  'Fortunato asked': [{ [A.stageI]: 1 }, [], [], { fortunato: true }],
  "Fortunato's refill": [{ [A.stageI]: 1, 'quest.rag_and_bone_man_i.vinegar-asked': 1 }, [], ['Yes please.'], { fortunato: true }],
  'Fortunato before the quest': [{}, [], ['Yes, what are you selling?'], { fortunato: true }],
  'Fortunato after the quest': [{ [A.stageI]: 2 }, [], ['Yes.'], { fortunato: true }],
};
/** Begins the talk and goes `steps` continues into it; null when it is over before that. */
async function into(t, name, steps) {
  const [attributes, items, choices, { fortunato, use, prepare } = {}] = TALKS[name];
  const a = actor(t, attributes, byName(items));
  prepare?.(a);
  let npc = a.oom();
  if (fortunato) {
    a.p.moveTo(new core.Location(FORTUNATO_TILE[0], FORTUNATO_TILE[1] - 1, 0));
    npc = a.npc(core.NpcIdentifiers.FORTUNATO, ...FORTUNATO_TILE);
  }
  a.tick();
  if (use) await a.use(0, npc);
  else await a.send({ type: 'npc_option', index: npc.getIndex(), clickType: npc.getCurrentDefinition(a.p).getActions().indexOf('Talk-to') + 1 });
  for (let i = 0; i < 6 && !up(a); i++) a.tick();
  assert.ok(up(a), `${name} begins`);
  a.choices = [...choices];
  for (let i = 0; i < steps; i++) {
    await answer(a, a.choices);
    if (!up(a)) return null;
  }
  a.npcTalkedTo = npc;
  return a;
}
/** Takes this talk's actor out of the world now, so the walk through every step doesn't fill it. */
function leaveWorld(a) {
  core.TaskManager.cancelTasks(a.p);
  core.TaskManager.cancelTasks(a.p.getIndex());
  for (const npc of [a.old, a.npcTalkedTo]) if (npc?.isRegistered()) core.World.getNpcs().remove(npc);
  if (a.p.isRegistered()) core.World.getPlayers().remove(a.p);
}

const TAKES = { 'moved away': (a) => a.p.moveTo(new core.Location(...AWAY, 0)), 'taken on a forced move': forced };
for (const name of Object.keys(TALKS)) for (const [way, take] of Object.entries(TAKES)) test(`${name}: every line, box and menu continued after being ${way} does nothing`, async (t) => {
  let steps = 0;
  for (; steps < 60; steps++) {
    const a = await into(t, name, steps);
    if (!a) break;
    take(a);
    const was = whole(a);
    if (up(a)) await answer(a, a.choices);
    assert.deepEqual(nothingUp(a), CLEAR, `step ${steps}: nothing follows`);
    assert.deepEqual(whole(a), was, `step ${steps}: nothing done`);
    a.tick(4);
    assert.deepEqual(whole(a), was, `step ${steps}: nothing done later`);
    assert.deepEqual(nothingUp(a), CLEAR, `step ${steps}: nothing later either`);
    leaveWorld(a);
  }
  assert.ok(steps > 1 && steps < 60, `${steps} steps`);
});

const OTHER = 'Something else altogether.';
/** The boxes another feature may open over a talk, as it opens them. */
const LONE = {
  217: (a) => core.PlayerDialogue.send(a.p, OTHER, 588),
  231: (a) => new core.NpcDialogue(0, core.NpcIdentifiers.GOBLIN, OTHER).send(a.p),
  229: (a) => core.StatementDialogue.send(a.p, OTHER),
  193: (a) => core.ItemStatementDialogue.send(a.p, I.COINS, OTHER),
};
const otherMenu = (a, picked) => core.MultiChatboxPrompt.showPrompt('test', a.p, OTHER, ['One', () => picked.push('One'), 'Two', () => picked.push('Two')]);
/** With `a`'s talk or menu under it: the other box or menu comes, has its own continue at once or a tick on, and works as if alone. */
async function coveredBy(a, kind, ticks, stale, what) {
  const was = whole(a);
  if (kind === 'menu') {
    const picked = [];
    otherMenu(a, picked);
    if (ticks) a.tick(ticks);
    await stale();
    assert.deepEqual([whole(a), core.MultiChatboxPrompt.getPending(a.p)?.title], [was, OTHER], `${what}: the menu stays`);
    await a.resume(2);
    assert.deepEqual(picked, ['Two'], what);
  } else {
    LONE[kind](a);
    if (ticks) a.tick(ticks);
    assert.equal(a.p.getPacketSender().getChatboxGroupId(), Number(kind), what);
    await a.resume();
  }
  assert.deepEqual(nothingUp(a), CLEAR, `${what}: closed by its own continue`);
  await stale();
  a.tick(3);
  assert.deepEqual([whole(a), nothingUp(a)], [was, CLEAR], `${what}: the talk under it does nothing`);
}
const KINDS = [...Object.keys(LONE), 'menu'];
for (const name of Object.keys(TALKS)) test(`${name}: a box or menu that comes over any of it closes on its own continue, and the talk is over`, async (t) => {
  let steps = 0;
  for (; steps < 60; steps++) {
    for (const [at, kind] of KINDS.entries()) {
      const a = await into(t, name, steps);
      if (!a) return assert.ok(steps > 1, `${steps} steps`);
      const group = a.p.getPacketSender().getChatboxGroupId();
      await coveredBy(a, kind, (steps + at) % 2, () => a.resume(group === 219 ? 1 : -1, group === 219 ? 231 : group), `step ${steps}, ${kind}`);
      leaveWorld(a);
    }
  }
  assert.fail('no end');
});

test("a box over the last line, at once and a tick on: the quest isn't ended, and is by talking to him again", async (t) => {
  for (const kind of KINDS) for (const ticks of [0, 1]) {
    let steps = 0, a;
    for (; steps < 30; steps++) {
      a = await into(t, 'the last bones', steps);
      if (/Many thanks for your help!$/.test(up(a)?.getText?.() ?? '')) break;
      leaveWorld(a);
    }
    await coveredBy(a, kind, ticks, () => a.resume(-1, 231), `${kind} ${ticks}`);
    assert.equal(questI().getStage(a.p), 1);
    await a.talk(undefined, [BONES]);
    assert.equal(questI().isComplete(a.p), true);
    leaveWorld(a);
  }
});

const button = (groupId, childId, extra = {}) => ({ type: 'widget_action', widgetId: (groupId << 16) | childId, groupId, childId, slot: -1, itemId: -1, buttonNum: 1, ...extra });
function varrockSpell() {
  for (let child = 0; child < 400; child++) if (core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1) === 'Varrock Teleport') return child;
  return assert.fail('no Varrock Teleport');
}
const WAYS = {
  'a step': (a) => a.send({ type: 'move', worldX: a.p.getLocation().getX() + 1, worldY: a.p.getLocation().getY(), modifierFlags: 0, run: false }),
  'a far walk': (a) => a.send({ type: 'move', worldX: a.p.getLocation().getX() + 5, worldY: a.p.getLocation().getY(), modifierFlags: 0, run: false }),
  'a teleport spell': (a) => a.send(button(SPELLBOOK, varrockSpell(), { option: 'Cast' })),
  'a teleport tablet': (a) => a.send({ type: 'inventory_action', itemId: VARROCK_TABLET, slot: a.slots().indexOf(VARROCK_TABLET), widgetId: INVENTORY, option: 'Break' }),
  Escape: (a) => a.send({ type: 'interface_close' }),
  'the run orb': (a) => a.send({ type: 'varp_transmit', varpId: RUN_VARP, value: a.p.isRunningReturn() ? 0 : 1 }),
  'an emote': (a) => a.send(button(216, 2, { slot: 0 })),
  'a side tab': (a) => a.send(button(399, 7, { slot: 0 })),
  'a real death': (a) => { a.p.setHitpoints(0); a.p.appendDeath(); },
  'a logout': (a) => a.p.onLogout(),
};
/** What the bones handed in come to: the quest ends once, by this talk or by the next. */
const SCENES = {
  'before the bones are taken': ['the last bones', /^Great! Let me take a look/, 0],
  'at the box with the bones': ['the last bones', /^You give some bones/, 0b11],
  'at the last line': ['the last bones', /Many thanks for your help!$/, 0b11],
};
for (const [scene, [name, line, taken]] of Object.entries(SCENES)) test(`the hand-in left ${scene}, in every way: nothing is lost and the quest still ends once`, async (t) => {
  for (const [way, leave] of Object.entries(WAYS)) {
    let a;
    for (let steps = 0; steps < 30; steps++) {
      a = await into(t, name, steps);
      assert.ok(a, `${line} comes`);
      if (line.test(up(a).getText?.() ?? '')) break;
      leaveWorld(a);
    }
    for (const id of [I.LAW_RUNE, I.FIRE_RUNE]) a.p.getInventory().adds(id, 5);
    a.p.getInventory().adds(I.AIR_RUNE, 10);
    a.p.getInventory().adds(VARROCK_TABLET, 1);
    a.p.getSkillManager().setMaxLevel(core.Skill.MAGIC, 50).setCurrentLevel?.(core.Skill.MAGIC, 50);
    await leave(a);
    if (way !== 'a logout') a.tick(way === 'a real death' ? 12 : 8);
    assert.deepEqual([questI().getStage(a.p), (a.p.getAttribute(A.handedI) & 0b11)], [1, taken], way);
    if (way.startsWith('a teleport')) assert.ok(Math.abs(a.p.getLocation().getX() - OOM_TILE[0]) > 20, `${way}: gone`);
    if (way === 'a real death') assert.match(up(a).getText(), /^So, mortal/, "Death's own talk, not his");
    else if (way === 'a side tab') assert.match(up(a).getText(), line, 'it leaves the talk as it is');
    else if (way !== 'a logout') assert.deepEqual(nothingUp(a), CLEAR, `${way}: the talk is over`);
    if (!['a logout', 'a real death'].includes(way)) {
      if (way === 'a side tab') await a.converse();
      else {
        a.p.moveTo(new core.Location(OOM_TILE[0], OOM_TILE[1] - 1, 0));
        a.tick(3);
        await a.talk(undefined, [BONES]);
      }
      assert.equal(questI().isComplete(a.p), true, `${way}: this talk or the next ends it`);
      assert.equal(a.p.getSkillManager().getExperience(core.Skill.COOKING), 500, way);
    }
    leaveWorld(a);
  }
});

test("quest II's offer follows the scroll, or its rating box, closed on the spot, and not one closed elsewhere (2f5a2889, 856ff56a t1281)", async (t) => {
  for (const [closes, take, offered] of [[[153, 16], null, true], [[983, 14], null, true], [[153, 16], TAKES['moved away'], false], [[153, 16], forced, false]]) {
    const a = await into(t, 'the last bones', 0);
    await a.converse([...a.choices]);
    a.tick(2);
    assert.equal(a.p.getInterfaceId(), 153);
    take?.(a);
    await a.now(button(...closes));
    a.tick(6); // the level-ups the scroll held back have come by now
    assert.equal(up(a) !== null, offered, `${closes} ${offered}`);
    if (offered) assert.match(up(a).getText(), /^Hmm\.\.\. You know, while you were out collecting bones/);
    if (offered) assert.match((await a.converse(['No.'])).at(-1), /you know where I am if you change your mind/);
    leaveWorld(a);
  }
});

test("a box or menu over quest II's offer after the scroll closes on its own continue", async (t) => {
  for (const [at, kind] of KINDS.entries()) {
    const a = await into(t, 'the last bones', 0);
    // Far from a level, so no level-up box is due.
    for (const skill of ['COOKING', 'PRAYER']) a.p.getSkillManager().setMaxLevel(core.Skill[skill], 60).setExperience(core.Skill[skill], 280_000);
    await a.converse([...a.choices]);
    a.tick(2);
    await a.now(button(153, 16));
    a.tick(6);
    assert.match(up(a).getText(), /^Hmm/);
    await coveredBy(a, kind, at % 2, () => a.resume(-1, 231), kind);
    leaveWorld(a);
  }
});

const pots = (a) => [a.count(I.JUG_OF_VINEGAR), a.count(I.POT), a.count(I.POT_OF_VINEGAR)];
const chooseTwo = (a) => a.now({ type: 'dialogue_continue', widgetId: (270 << 16) | 15, childIndex: 2 });
async function pourMenu(t) {
  const a = actor(t, {}, [I.JUG_OF_VINEGAR, I.JUG_OF_VINEGAR, I.POT, I.POT]);
  await a.use(0, 2);
  a.tick();
  assert.ok(a.p.getPacketSender().isSubInterfaceOpen(270));
  return a;
}
test('the pour menu answered on the spot pours, and after being moved away or on a forced move pours nothing', async (t) => {
  for (const [take, left] of [[null, [0, 0, 2]], [TAKES['moved away'], [2, 2, 0]], [forced, [2, 2, 0]]]) {
    const a = await pourMenu(t);
    take?.(a);
    await chooseTwo(a);
    a.tick(3);
    assert.deepEqual(pots(a), left);
  }
});

test('the pour menu under another box or menu pours nothing, and that one still works', async (t) => {
  for (const kind of KINDS) for (const ticks of [0, 1]) {
    const a = await pourMenu(t);
    const box = kind === 'menu' ? null : Number(kind);
    if (box) {
      LONE[box](a);
      if (ticks) a.tick();
      await chooseTwo(a);
      assert.deepEqual([a.p.getPacketSender().getChatboxGroupId(), a.p.getPacketSender().isSubInterfaceOpen(box)], [box, true], `${kind} stays`);
      await a.resume();
      await chooseTwo(a);
      a.tick(3);
      assert.deepEqual(nothingUp(a), CLEAR);
    } else await coveredBy(a, kind, ticks, () => chooseTwo(a), kind);
    assert.deepEqual(pots(a), [2, 2, 0], `${kind} ${ticks}`);
    leaveWorld(a);
  }
});

// ---------------------------------------------------------------------------
// Windows and prompts opened by something else, with the real calls
// ---------------------------------------------------------------------------

const MAIN_MODAL = (161 << 16) | 16, CHAT_MODAL = (162 << 16) | 568;
const mounted = (a, target) => a.p.getPacketSender().getSubInterfaceAt(target)?.groupId;
/** What another feature may open: how, and whether it is still there and whole. */
const WINDOWS = {
  'the bank': [(a) => a.p.getBank(0).open(), (a) => a.p.getInterfaceId() === 12 && mounted(a, MAIN_MODAL) === 12],
  'a main modal': [(a) => a.p.getPacketSender().sendSubInterface(MAIN_MODAL, 214, 0), (a) => mounted(a, MAIN_MODAL) === 214],
  'a chatbox modal': [(a) => a.p.getPacketSender().sendSubInterface(CHAT_MODAL, 709, 0), (a) => mounted(a, CHAT_MODAL) === 709],
  'a creation menu': [(a) => {
    a.made = [];
    a.menu = new core.CreationMenu('What?', [I.POT], { execute: (id, count) => a.made.push([id, count]) }, {});
    a.p.getPacketSender().sendCreationMenu(a.menu);
  }, (a) => mounted(a, CHAT_MODAL) === 270 && a.p.getCreationMenu() === a.menu],
  'an amount prompt': [(a) => {
    a.asked = { execute() {} };
    a.p.setEnteredAmountAction(a.asked);
    a.p.getPacketSender().sendEnterAmountPrompt('How many?');
  }, (a) => a.p.getEnteredAmountAction() === a.asked],
  'a name prompt': [(a) => {
    a.asked = { execute() {} };
    a.p.setEnteredSyntaxAction(a.asked);
    a.p.getPacketSender().sendEnterInputPrompt('Who?');
  }, (a) => a.p.getEnteredSyntaxAction() === a.asked],
};
/** With `a`'s talk up: the window comes and ends it, there or (a prompt says nothing) by the next tick or continue, and stays. */
async function openedOver(a, kind, ticks, what) {
  const [open, stays] = WINDOWS[kind];
  const group = a.p.getPacketSender().getChatboxGroupId();
  open(a);
  const was = whole(a);
  if (ticks || !kind.endsWith('prompt')) {
    a.tick(ticks);
    assert.deepEqual([nothingUp(a), stays(a)], [CLEAR, true], `${what}: the talk is over, the window is up`);
  }
  await a.resume(group === 219 ? 1 : -1, group);
  assert.deepEqual([whole(a), nothingUp(a), stays(a)], [was, CLEAR, true], `${what}: its continue does nothing`);
  a.tick(3);
  assert.deepEqual([whole(a), nothingUp(a), stays(a)], [was, CLEAR, true], `${what}: nor does anything later`);
  if (kind === 'a creation menu') {
    await a.now({ type: 'dialogue_continue', widgetId: (270 << 16) | 15, childIndex: 2 });
    assert.deepEqual(a.made, [[I.POT, 2]], `${what}: it still answers`);
  }
}
for (const name of Object.keys(TALKS)) test(`${name}: a window or prompt opened over any of it ends the talk and stays`, async (t) => {
  for (let steps = 0; steps < 60; steps++) {
    // A window ends it as it opens; a prompt by the next tick, or by the continue on its own tick.
    for (const [at, kind] of Object.keys(WINDOWS).entries()) for (const ticks of kind.endsWith('prompt') ? [0, 1] : [(steps + at) % 2]) {
      const a = await into(t, name, steps);
      if (!a) return assert.ok(steps > 1, `${steps} steps`);
      await openedOver(a, kind, ticks, `step ${steps}, ${kind}, ${ticks}`);
      leaveWorld(a);
    }
  }
  assert.fail('no end');
});

/** The quest ended by the last bones, with its scroll up. */
async function scrollUp(t) {
  const a = await into(t, 'the last bones', 0);
  for (const skill of ['COOKING', 'PRAYER']) a.p.getSkillManager().setMaxLevel(core.Skill[skill], 60).setExperience(core.Skill[skill], 280_000);
  await a.converse([...a.choices]);
  a.tick(2);
  assert.equal(a.p.getInterfaceId(), 153);
  return a;
}
test("a window or prompt opened over quest II's offer after the scroll ends it and stays", async (t) => {
  for (const kind of Object.keys(WINDOWS)) for (const ticks of [0, 1]) {
    const a = await scrollUp(t);
    await a.now(button(153, 16));
    a.tick(6);
    assert.match(up(a).getText(), /^Hmm/);
    await openedOver(a, kind, ticks, `${kind} ${ticks}`);
    leaveWorld(a);
  }
});

test("quest II's offer doesn't come over a window or prompt that is up as the scroll's close is heard", async (t) => {
  for (const [kind, [open, stays]] of Object.entries(WINDOWS)) {
    const a = await scrollUp(t);
    await a.now({ type: 'interface_close' });
    open(a);
    PM.emitCustomEvent('quest:completed-scroll-closed', { player: a.p, key: 'rag_and_bone_man_i' });
    assert.deepEqual([nothingUp(a), stays(a)], [CLEAR, true], kind);
    leaveWorld(a);
  }
});

test('a menu left by a move is gone by the next tick, and its answer on the same tick closes no window', async (t) => {
  for (const kind of ['the bank', 'an amount prompt', null]) {
    const a = await into(t, "quest II's offer", 1);
    assert.equal(a.p.getPacketSender().getChatboxGroupId(), 219);
    TAKES['moved away'](a);
    if (kind) {
      WINDOWS[kind][0](a);
      await a.resume(1, 219);
      assert.deepEqual([nothingUp(a), WINDOWS[kind][1](a)], [CLEAR, true], kind);
    } else {
      a.tick();
      assert.deepEqual(nothingUp(a), CLEAR, 'by itself');
    }
    leaveWorld(a);
  }
});

test('a box over a talk that closes before the player continues leaves nothing stuck', async (t) => {
  for (const ticks of [0, 1]) {
    const a = await into(t, 'the last bones', 0), sender = a.p.getPacketSender(), other = {};
    sender.withChatboxOwner(other, () => core.StatementDialogue.send(a.p, OTHER));
    if (ticks) a.tick(ticks);
    assert.equal(sender.closeChatboxFor(other), true);
    assert.deepEqual([nothingUp(a), a.p.hasBlockingInterface()], [CLEAR, false]);
    leaveWorld(a);
  }
});

test('the pour menu pours nothing once a window, a prompt or another menu 270 has come over it', async (t) => {
  const over = { ...WINDOWS, 'another mount of 270': [(a) => a.p.getPacketSender().sendSubInterface(CHAT_MODAL, 270, 0), (a) => mounted(a, CHAT_MODAL) === 270] };
  for (const [kind, [open, stays]] of Object.entries(over)) for (const ticks of [0, 1]) {
    const a = await pourMenu(t);
    open(a);
    if (ticks) a.tick();
    if (kind !== 'a creation menu') {
      await chooseTwo(a);
      a.tick(3);
      assert.equal(stays(a), true, `${kind} stays`);
    } else {
      await chooseTwo(a);
      assert.deepEqual(a.made, [[I.POT, 2]], 'the other menu answers');
      a.tick(3);
    }
    assert.deepEqual(pots(a), [2, 2, 0], `${kind} ${ticks}`);
    leaveWorld(a);
  }
});

const BY_FIRE = [FIRE_TILE[0], FIRE_TILE[1] - 1];
/** Each thing done one after another: begun and with (all but the wait) one done, how many are done, how many it would come to. */
const BATCHES = {
  pouring: [['JUG_OF_VINEGAR', 'JUG_OF_VINEGAR', 'JUG_OF_VINEGAR', 'POT', 'POT', 'POT'], async (a) => {
    await a.use(0, 3);
    a.tick();
    await a.now({ type: 'dialogue_continue', widgetId: (270 << 16) | 15, childIndex: 3 });
  }, (a) => a.count(I.POT_OF_VINEGAR), 3],
  'adding bones': [['GOBLIN_SKULL', 'BEAR_RIBS', 'RAM_SKULL', 'POT_OF_VINEGAR', 'POT_OF_VINEGAR', 'POT_OF_VINEGAR'], async (a) => {
    await a.use(0, 3);
    a.tick();
  }, (a) => a.count(I.GOBLIN_SKULL_IN_VINEGAR) + a.count(I.BEAR_RIBS_IN_VINEGAR) + a.count(I.RAM_SKULL_IN_VINEGAR), 3],
  'the wait to polish': [['GOBLIN_SKULL_IN_VINEGAR', 'BEAR_RIBS_IN_VINEGAR'], async (a) => {
    a.p.moveTo(new core.Location(FIRE_TILE[0] + 3, FIRE_TILE[1] - 1, 0));
    a.tick(2);
    await a.use(0, 'fire');
    const from = a.p.getLocation().clone();
    for (let i = 0; i < 6 && a.p.getLocation().equals(from); i++) a.tick();
    a.tick();
  }, (a) => a.count(I.GOBLIN_SKULL_2) + a.count(I.BEAR_RIBS_2), 2],
  polishing: [['GOBLIN_SKULL_IN_VINEGAR', 'BEAR_RIBS_IN_VINEGAR'], async (a) => {
    a.p.moveTo(new core.Location(...BY_FIRE, 0));
    a.tick(2);
    await a.use(0, 'fire');
    for (let i = 0; i < 12 && a.count(I.GOBLIN_SKULL_2) === 0; i++) a.tick();
  }, (a) => a.count(I.GOBLIN_SKULL_2) + a.count(I.BEAR_RIBS_2), 2],
};
const BOXES = {
  'a lone box': [LONE[229], (a) => a.p.getPacketSender().getChatboxGroupId() === 229],
  'another menu': [(a) => otherMenu(a, []), (a) => core.MultiChatboxPrompt.getPending(a.p)?.title === OTHER],
  'a lone box closed again at once': [(a) => { LONE[229](a); a.p.getPacketSender().closeInterface(229); }, () => true],
};
for (const [batch, [items, begin, done, all]] of Object.entries(BATCHES)) {
  test(`${batch} stops for a window, box or prompt, which stays; left alone it goes on`, async (t) => {
    for (const [kind, [open, stays]] of Object.entries({ ...WINDOWS, ...BOXES })) {
      const a = actor(t, { [A.stageI]: 1 }, byName(items));
      a.tick();
      await begin(a);
      const before = done(a);
      assert.equal(before, batch.startsWith('the wait') ? 0 : 1, `${kind}: begun`);
      open(a);
      a.tick(12);
      assert.deepEqual([done(a), stays(a)], [before, true], kind);
      leaveWorld(a);
    }
    const b = actor(t, { [A.stageI]: 1 }, byName(items));
    b.tick();
    await begin(b);
    b.tick(12);
    assert.equal(done(b), all);
  });
}

for (const batch of ['pouring', 'adding bones']) test(`${batch} stops for a walk, another action, a teleport and a forced move`, async (t) => {
  const [items, begin, done, all] = BATCHES[batch];
  const ways = { 'a walk': WAYS['a far walk'], ...ENDS };
  delete ways['cooking on the same fire'];
  for (const [way, act] of Object.entries(ways)) {
    const a = actor(t, { [A.stageI]: 1 }, byName([...items, 'LOGS', 'TINDERBOX']));
    a.tick();
    await begin(a);
    assert.equal(done(a), 1, `${way}: begun`);
    await act(a);
    a.tick(12);
    // A click is acted on in the player's own turn, after that tick's pot.
    assert.ok(done(a) < all && done(a) <= (way === 'a walk' ? 2 : 1), `${way}: ${done(a)}`);
    leaveWorld(a);
  }
});

/** Beside the fire with a goblin and a bear bone in vinegar and `raws` raw shrimps. */
function besideFire(t, raws) {
  const a = actor(t, {}, [pottedOf('GOBLIN_SKULL'), pottedOf('BEAR_RIBS'), ...Array(raws).fill(I.RAW_SHRIMPS)]);
  a.p.moveTo(new core.Location(FIRE_TILE[0], FIRE_TILE[1] - 1, 0));
  a.tick(3);
  a.take();
  return a;
}
const raw = (a) => a.count(I.RAW_SHRIMPS);
const cookAll = (a, count) => a.now({ type: 'dialogue_continue', widgetId: (270 << 16) | 15, childIndex: count });

test('a bone used on the fire ends the cooking there, and only the bones are polished', async (t) => {
  const a = besideFire(t, 6);
  await FIRE_USE(a, I.RAW_SHRIMPS);
  a.tick();
  await cookAll(a, 6);
  a.tick(3);
  const left = raw(a);
  assert.ok(left > 0 && left < 6, `mid-cook with ${left} raw`);
  await FIRE_USE(a, pottedOf('GOBLIN_SKULL'));
  a.tick(12);
  assert.equal(raw(a), left, 'nothing more is cooked');
  assert.deepEqual([a.count(polishedOf('GOBLIN_SKULL')), a.count(polishedOf('BEAR_RIBS'))], [1, 1]);
});

test('raw food used on the fire ends the polishing there, and only the food is cooked', async (t) => {
  for (const raws of [1, 3]) {
    const a = besideFire(t, raws);
    await FIRE_USE(a, pottedOf('GOBLIN_SKULL'));
    a.tick(2);
    await FIRE_USE(a, I.RAW_SHRIMPS);
    a.tick();
    if (raws > 1) await cookAll(a, raws);
    a.tick(14);
    assert.equal(raw(a), 0, `${raws} cooked`);
    assert.deepEqual([a.count(pottedOf('GOBLIN_SKULL')), a.count(pottedOf('BEAR_RIBS'))], [1, 1], 'both bones still in their pots');
  }
});

test('a bone used on the fire with the cook menu up leaves nothing to choose', async (t) => {
  const a = besideFire(t, 3);
  await FIRE_USE(a, I.RAW_SHRIMPS);
  a.tick();
  await FIRE_USE(a, pottedOf('GOBLIN_SKULL'));
  a.tick();
  await cookAll(a, 3);
  a.tick(12);
  assert.equal(raw(a), 3);
  assert.equal(a.count(polishedOf('GOBLIN_SKULL')), 1);
});
