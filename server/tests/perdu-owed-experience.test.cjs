// Run after `yarn build`: node --test tests/perdu-owed-experience.test.cjs
//
// Perdu greets every player with his shop (Wiki: Transcript:Perdu). His other first line offers experience owed for
// quests finished before their rewards were raised; saves keep no record of the experience a quest paid, so he never
// offers it, and never says "There you go." for experience he can't pay (issue #5610). Asked about items vanishing in deep
// Wilderness, he goes by whether a Trouver parchment is in the inventory. Every plugin loaded, a real Player, his own
// spawns, and native npc_option / dialogue_continue packets.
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

const PERDU = 7456;
// Each of his spawned ids (data/definitions/npc-spawns.json), and a tile to talk to him from. Two show him by varbit.
const LUMBRIDGE = { id: 7457, at: [3230, 3215, 0], from: [3230, 3214, 0] };
const LUMBRIDGE_PVP_WORLD = { id: 7458, at: [3223, 3220, 0], from: [3224, 3220, 0], pvpWorld: true };
const FEROX = { id: PERDU, at: [3128, 3631, 0], from: [3129, 3631, 0] };
const LOST_PROPERTY = 557;
const PARCHMENT = 24187;
const GREETING = "Hello. I've found some stuff that I think is yours. You can pay me with cash you're carrying, or I can take "
  + 'payments from your bank. Would you like to buy anything from me?';
const MENU = ['Why do you charge for returning lost items?', "Show me what you've found.",
  'About items that break when people kill me...', 'No thanks.'];
let core, next = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const { at } of [LUMBRIDGE, FEROX]) core.RegionManager.loadMapFiles(at[0], at[1]);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function npcOf({ id, at: [x, y, z] }) {
  return [...core.World.getNpcs()].find((npc) => npc && npc.getId() === id && npc.getLocation().equals(new core.Location(x, y, z)))
    ?? PM.spawnNpc({ id, x, y, z, wanderRadius: 0 });
}

function harness(t, spawn) {
  const npc = npcOf(spawn);
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername('perdu' + next); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(...spawn.from)); player.needsPlacement = false;
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId('this_is_a_pvp_or_bh_world'), spawn.pvpWorld ? 1 : 0);
  const c = new ClientConnection(channel); c.player = player;
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); });
  const tick = () => { core.TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process(); core.TaskManager.process(); c.processTurnPackets(); };
  const send = async (packet) => { await c.dispatch([packet]); for (let i = 0; i < 3; i++) tick(); };
  const said = [];
  /** Continues through lines (recording them) to the next menu; null when the chat ends. */
  async function menu() {
    for (let i = 0; i < 40; i++) {
      const pending = MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!player.getDialogueManager().isActive()) return null;
      const text = player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
      if (text) said.push(text);
      const group = player.getPacketSender().getChatboxGroupId();
      await send({ type: 'dialogue_continue', widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
    }
    return null;
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: options.indexOf(option) + 1 });
  }
  async function talk() {
    const definition = npc.getCurrentDefinition(player);
    assert.equal(definition?.getId(), PERDU, `spawn ${npc.getId()} shows Perdu`);
    await send({ type: 'npc_option', index: npc.getIndex(), clickType: definition.getActions().indexOf('Talk-to') + 1 });
  }
  const experience = () => core.Skill.values().reduce((sum, skill) => sum + player.getSkillManager().getExperience(skill), 0);
  return { player, said, menu, choose, talk, experience };
}

test('every Perdu greets a new player with his shop, not with owed experience', async (t) => {
  for (const spawn of [LUMBRIDGE, LUMBRIDGE_PVP_WORLD, FEROX]) {
    const f = harness(t, spawn);
    await f.talk();
    assert.deepEqual(await f.menu(), MENU, `spawn ${spawn.id}`);
    assert.deepEqual(f.said, [GREETING]);
  }
});

// Three of the quests the 3 November 2026 update gave experience to, as an account that finished them earlier has them.
test('a player who finished quests whose rewards were raised is offered nothing: no save says what they paid', async (t) => {
  const f = harness(t, LUMBRIDGE);
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  for (const key of ['lost_city', 'family_crest', 'clock_tower']) {
    const quest = quests.find((other) => other.key === key);
    quest.setStage(f.player, quest.completionValue ?? 2);
    assert.ok(quest.isComplete(f.player), key);
  }
  const before = f.experience();
  await f.talk();
  assert.deepEqual(await f.menu(), MENU);
  assert.deepEqual(f.said, [GREETING]);
  assert.equal(f.experience(), before);
});

test('the rest of his chat plays on: the shop opens, and the fee and breakable-item answers are his', async (t) => {
  const shop = harness(t, LUMBRIDGE);
  await shop.talk();
  await shop.choose("Show me what you've found.");
  assert.equal(await shop.menu(), null);
  assert.equal(shop.player.getInterfaceId(), LOST_PROPERTY);

  const fee = harness(t, LUMBRIDGE);
  await fee.talk();
  await fee.choose('Why do you charge for returning lost items?');
  assert.deepEqual(await fee.menu(), ["Show me what you've found.", 'No thanks.']);
  assert.equal(fee.said.at(-1), "So I'm earning my fee by saving you a trip. Do you want to have a look?");

  const breakable = harness(t, LUMBRIDGE);
  await breakable.talk();
  await breakable.choose('About items that break when people kill me...');
  await breakable.choose('Can you fix them?');
  assert.equal(await breakable.menu(), null);
  assert.equal(breakable.said.at(-1), 'For a fee, yes. Just show me the broken item.');

  const nothing = harness(t, LUMBRIDGE);
  await nothing.talk();
  await nothing.choose('No thanks.');
  assert.equal(await nothing.menu(), null);
  assert.deepEqual(nothing.said, [GREETING, 'No thanks.']);
});

const VANISHING = 'Can you stop them vanishing in deep Wilderness?';
const LOCK = "I can lock them to you so they won't vanish on death in deep Wilderness, yes. I'll want some money for my services, "
  + "though, and you'll need to bring me a Trouver Parchment.";
const WHERE_TO_BUY = ["You'll find her in Ferox Enclave, where people play a game called Last Man Standing. Bring the parchment here, "
  + 'then show me the item you want to lock.'];
const CARRIED = ["I've got the parchment.",
  "Not bad for a human! Okay, show me the item you want to protect, and I'll see what I can do."];

/** What is said after "Can you stop them vanishing in deep Wilderness?", to the end of the chat. */
async function askAboutVanishing(f) {
  await f.talk();
  await f.choose('About items that break when people kill me...');
  await f.choose(VANISHING);
  const from = f.said.length;
  assert.equal(await f.menu(), null);
  return f.said.slice(from);
}

test('asked to stop items vanishing, he sees a parchment the player carries, and otherwise says where to buy one', async (t) => {
  for (const spawn of [LUMBRIDGE, LUMBRIDGE_PVP_WORLD, FEROX]) {
    const without = harness(t, spawn);
    assert.deepEqual(await askAboutVanishing(without), [VANISHING, LOCK, ...WHERE_TO_BUY], `spawn ${spawn.id}, without`);

    const carrying = harness(t, spawn);
    carrying.player.getInventory().add(new core.Item(PARCHMENT, 1));
    assert.deepEqual(await askAboutVanishing(carrying), [VANISHING, LOCK, ...CARRIED], `spawn ${spawn.id}, carrying`);
    assert.equal(carrying.player.getInventory().getAmount(PARCHMENT), 1, 'talking takes nothing');
  }
  const banked = harness(t, LUMBRIDGE);
  banked.player.getBank(0).add(new core.Item(PARCHMENT, 1), false);
  assert.equal(banked.player.getBank(0).getAmount(PARCHMENT), 1);
  assert.deepEqual(await askAboutVanishing(banked), [VANISHING, LOCK, ...WHERE_TO_BUY], 'one in the bank');
});
