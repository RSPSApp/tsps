// Run after `yarn build`: node --test tests/mistag-ore-sale-native.test.cjs
//
// Mistag's "Can I sell you some ore?" (Transcript:Mistag): every plugin loaded, a real Player and inventory, Mistag's
// own spawn and native npc_option / dialogue_continue packets. Wiki (Mistag): iron ore 13.6 and silver ore 60 coins
// (80% of their value), no noted ore, coins to the ground without room. Recorded (rsprox_transcripts/232/03182.txt
// t5937-5941): one iron ore is offered 13 coins, and Okay pays 13.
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

const MISTAG = { id: 7299, at: [3315, 9612] };
const NO_ORE = 'Certainly. I will buy any iron or silver ore you mine. Speak to me again when you have some.';
let core, ids, next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(MISTAG.at[0], MISTAG.at[1]);
  PM.emitServerStartup({});
  const I = core.ItemIdentifiers;
  ids = { iron: I.IRON_ORE, silver: I.SILVER_ORE, coins: I.COINS,
    notedIron: core.ItemDefinition.forId(I.IRON_ORE).getNoteId(), logs: I.LOGS };
});
after(() => PM.emitServerShutdown({}));

const questKeyed = (key) => require('../plugins/quests/QuestRuntime').getRegisteredQuests().filter((quest) => quest.key === key).at(-1);

function mistag() {
  return [...core.World.getNpcs()].find((npc) => npc && npc.getId() === MISTAG.id)
    ?? PM.spawnNpc({ id: MISTAG.id, x: MISTAG.at[0], y: MISTAG.at[1], z: 0, wanderRadius: 0 });
}

function harness(t) {
  const npc = mistag();
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername('orer' + next); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  const at = npc.getLocation();
  player.setLocation(new core.Location(at.getX() + 1, at.getY(), at.getZ())); player.needsPlacement = false;
  questKeyed('the_lost_tribe').complete(player);
  const c = new ClientConnection(channel); c.player = player;
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); });
  const tick = () => { core.TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process(); core.TaskManager.process(); c.processTurnPackets(); };
  const send = async (packet) => { await c.dispatch([packet]); for (let i = 0; i < 3; i++) tick(); };
  const group = () => player.getPacketSender().getChatboxGroupId();
  const text = () => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
  const said = [];
  async function menu() {
    for (let i = 0; i < 40; i++) {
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
  async function talk() {
    const op = npc.getCurrentDefinition(player).getActions().findIndex((action) => action === 'Talk-to') + 1;
    await send({ type: 'npc_option', index: npc.getIndex(), clickType: op });
  }
  const inventory = player.getInventory();
  const give = (id, amount) => inventory.add(new core.Item(id, amount));
  const amount = (id) => inventory.getAmount(id);
  return { player, said, menu, choose, talk, give, amount };
}

/** Talk-to, "Can I sell you some ore?", then the offer line (null when he gives the no-ore line). */
async function askToSell(f) {
  await f.talk();
  await f.choose('Can I sell you some ore?');
  const options = await f.menu();
  return { options, offer: f.said.find((line) => line.startsWith('I will give you')) ?? null };
}

test('no ore: the no-ore line, no offer', async (t) => {
  const f = harness(t);
  const { options, offer } = await askToSell(f);
  assert.ok(f.said.includes(NO_ORE), JSON.stringify(f.said));
  assert.equal(offer, null);
  assert.equal(options, null, 'the conversation ends');
});

test('only noted ore: he does not buy it', async (t) => {
  const f = harness(t);
  f.give(ids.notedIron, 10);
  const { offer } = await askToSell(f);
  assert.ok(f.said.includes(NO_ORE), JSON.stringify(f.said));
  assert.equal(offer, null);
  assert.equal(f.amount(ids.notedIron), 10);
});

// rsprox_transcripts/232/03182.txt t5937-5941: one iron ore, "I will give you 13 gold pieces...", Okay, coins +13.
test('one iron ore: offered and paid 13 coins, as recorded', async (t) => {
  const f = harness(t);
  f.give(ids.iron, 1);
  const { offer } = await askToSell(f);
  assert.equal(offer, 'I will give you 13 gold pieces for the ore you are carrying.');
  await f.choose('Okay');
  await f.menu();
  assert.equal(f.amount(ids.iron), 0);
  assert.equal(f.amount(ids.coins), 13);
});

test('iron and silver: the offer is each ore priced and rounded down, and Okay sells it all', async (t) => {
  const f = harness(t);
  f.give(ids.iron, 5); f.give(ids.silver, 2); f.give(ids.notedIron, 4);
  const { options, offer } = await askToSell(f);
  // 5 x 13 (17 x 0.8 = 13.6, rounded down) + 2 x 60.
  assert.equal(offer, 'I will give you 185 gold pieces for the ore you are carrying.');
  assert.deepEqual([...options], ['Okay', 'No']);
  await f.choose('Okay');
  await f.menu();
  assert.equal(f.amount(ids.iron), 0);
  assert.equal(f.amount(ids.silver), 0);
  assert.equal(f.amount(ids.notedIron), 4, 'noted ore stays');
  assert.equal(f.amount(ids.coins), 185);
});

test('No keeps the ore and pays nothing', async (t) => {
  const f = harness(t);
  f.give(ids.silver, 3);
  const { offer } = await askToSell(f);
  assert.equal(offer, 'I will give you 180 gold pieces for the ore you are carrying.');
  await f.choose('No');
  await f.menu();
  assert.equal(f.amount(ids.silver), 3);
  assert.equal(f.amount(ids.coins), 0);
});

test('full inventory: the ore\'s slots pay, so the coins fit', async (t) => {
  const f = harness(t);
  f.give(ids.iron, 1);
  f.give(ids.logs, 27);
  await askToSell(f);
  await f.choose('Okay');
  await f.menu();
  assert.equal(f.amount(ids.iron), 0);
  assert.equal(f.amount(ids.coins), 13);
});

test('ore no longer carried at Okay is not paid for', async (t) => {
  const f = harness(t);
  f.give(ids.iron, 1);
  await askToSell(f);
  f.player.getInventory().delete(ids.iron, 1);
  await f.choose('Okay');
  await f.menu();
  assert.equal(f.amount(ids.coins), 0);
});

// Selling frees the ore's slot, so the coins go to the ground only when the coin stack is full.
test('no room for the coins: what does not fit drops under the player', async (t) => {
  const f = harness(t);
  const MAX = 2147483647;
  f.give(ids.coins, MAX - 20);
  f.give(ids.silver, 1);
  await askToSell(f);
  await f.choose('Okay');
  await f.menu();
  assert.equal(f.amount(ids.silver), 0);
  assert.equal(f.amount(ids.coins), MAX);
  const where = f.player.getLocation();
  const dropped = core.World.getItems().filter((item) => item.getItem().getId() === ids.coins
    && item.getPosition().getX() === where.getX() && item.getPosition().getY() === where.getY());
  assert.deepEqual(dropped.map((item) => item.getItem().getAmount()), [40]);
});
