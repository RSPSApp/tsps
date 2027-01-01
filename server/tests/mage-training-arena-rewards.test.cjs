// Run after `yarn build`: node --test tests/mage-training-arena-rewards.test.cjs
//
// The Mage Training Arena's hall and Rewards Guardian with every plugin loaded, a real Player and the client's own
// bytes: where the totals show, the trade by both ways in, what a purchase says and shows, where the Exit Teleports
// lead, and runes that do not fit. rsprox 1757 is a Leagues V world: its points differ, its lines and order do not.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, beforeEach, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
const { decodeClientPackets, encodeWidgetSetText } = require('../dist/net/protocol/ClientProtocol');

const UPSTAIRS = [3363, 3317, 1];
let core, Common, Graveyard, Telekinetic, Enchanting, guardian, errors = [];
const reportError = console.error;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3363, 3310);
  core.RegionManager.loadMapFiles(3363, 9640);
  core.RegionManager.loadMapFiles(3363, 9700);
  PM.emitServerStartup({});
  const unit = (name) => require(`../plugins/minigames/magetrainingarena/${name}.MageTrainingArena`);
  [Common, Graveyard, Telekinetic, Enchanting] = ['Common', 'Graveyard', 'Telekinetic', 'Enchanting'].map(unit);
  guardian = PM.spawnNpc({ id: Common.ids.npcs.rewardsGuardian, x: 3362, y: 3318, z: 1, wanderRadius: 0 });
  console.error = (...args) => { errors.push(args.map(String).join(' ')); reportError(...args); };
});
beforeEach(() => { errors = []; });
after(() => { PM.emitServerShutdown({}); console.error = reportError; });

const hex = (v, digits) => (v >>> 0).toString(16).padStart(digits, '0');
const swapped = (v) => hex(v & 255, 2) + hex(v >> 8, 2);
/** IF_BUTTON1 as the client writes it: 65535 for no slot and no item. */
const button = (name, slot = 65535) => '17' + hex(Common.ids.components[name], 8) + hex(slot, 4) + 'ffff';
const talkTo = () => '4c00' + hex(guardian.getIndex() >> 8, 2) + hex((guardian.getIndex() + 128) & 255, 2);
const tradeWith = () => '4600' + swapped(guardian.getIndex());
const resume = (uid, child) => '3e' + hex(child >> 8, 2) + hex((child + 128) & 255, 2) + hex(uid, 8);
const object = (id, x, y) => '60' + hex((x + 128) & 255, 2) + hex(x >> 8, 2) + swapped(y) + '00' + hex(id >> 8, 2) + hex((id + 128) & 255, 2);

let next = 9500;
function visitor(t, [x, y, z], { hat = true, points = 1000 } = {}) {
  const packets = [];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: (data) => { packets.push(Buffer.from(data)); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(x, y, z));
  player.setIndex(next++); player.setUsername('mta' + next); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.needsPlacement = false;
  const client = new ClientConnection(channel);
  client.player = player;
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (text) => { messages.push(text); return sendMessage(text); };
  if (hat) player.setAttribute(Common.HAT_GIVEN_ATTRIBUTE, true);
  for (const type of Common.POINT_TYPES) player.setAttribute(Common.POINTS_ATTRIBUTE(type), points);
  core.AreaManager.process(player);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex());
  });
  const tick = (n = 1) => {
    for (; n > 0; n--) {
      core.TaskManager.processWalkTo(player.getIndex());
      player.getMovementQueue().process();
      core.TaskManager.process();
      client.processTurnPackets();
      core.AreaManager.process(player);
    }
  };
  /** Client bytes, all in one turn. */
  const click = async (...frames) => { for (const frame of frames) await client.dispatch(decodeClientPackets(Buffer.from(frame, 'hex'))); tick(); };
  const sender = player.getPacketSender();
  const said = [];
  /** Continue until there is a menu or the chatbox closes. */
  async function read() {
    for (let i = 0; i < 20 && sender.getChatboxGroupId() >= 0 && !options(); i++) {
      const line = player.getDialogueManager().getCurrent()?.getText?.();
      if (line) said.push(line.replace(/\s+/g, ' '));
      await click(resume((sender.getChatboxGroupId() << 16) | 5, 65535));
    }
  }
  const options = () => MultiChatboxPrompt.getPending(player)?.options ?? player.getDialogueManager().getCurrent()?.getOptions?.();
  const choose = async (text) => {
    assert.ok(options()?.includes(text), `${text} in ${JSON.stringify(options())}`);
    await click(resume((219 << 16) | 1, options().indexOf(text) + 1));
    await read();
  };
  const shopOpen = () => sender.isSubInterfaceOpen(Common.ids.interfaces.shop);
  /** Whether the hall was sent this total since `packets` was last emptied. */
  const shown = (component, text) => packets.some((data) => data.includes(encodeWidgetSetText(Common.ids.components[component], text)));
  return { player, sender, messages, said, packets, click, tick, read, choose, shopOpen, shown, has: (item) => player.getInventory().getAmount(Common.ids.items[item]) };
}
const slotOf = (item) => require('../plugins/minigames/magetrainingarena/Rewards.MageTrainingArena').stock().indexOf(Common.ids.items[item]);

// rsprox.com e71d17421bb2438c9afb093e934aac93 (world 619, rev 243) t2335-2352: past the door and up the east side, no 553.
// rsprox 1757 t16775-16778: (3363,3296) and (3363,3298) without it, 553 on (3363,3300). t18261-18269: stairs to guardian.
test('the totals show inside the hall on both levels and not in its garden', (t) => {
  const { player, sender } = visitor(t, [3363, 3294, 0]);
  const shownAt = ([x, y, z = 0]) => {
    player.setLocation(new core.Location(x, y, z));
    core.AreaManager.process(player);
    return sender.isSubInterfaceOpen(Common.ids.interfaces.lobby);
  };
  for (const tile of [[3363, 3296], [3363, 3298], [3366, 3296], [3368, 3300], [3372, 3304], [3372, 3313], [3373, 3321], [3370, 3324]]) assert.equal(shownAt(tile), false, String(tile));
  for (const tile of [[3363, 3300], [3360, 3307], [3357, 3303], [3363, 3313], [3361, 3318], [3357, 3307, 1], [3361, 3308, 1], [3365, 3308, 1], [3363, 3317, 1]]) assert.equal(shownAt(tile), true, String(tile));
  assert.equal(shownAt([3363, 3298]), false, 'out of the door again');
});

test('"Can I trade my Pizazz Points please?" leaves the shop open, and it sells', async (t) => {
  const f = visitor(t, UPSTAIRS);
  await f.click(talkTo());
  f.tick(2);
  await f.read();
  await f.choose('Can I trade my Pizazz Points please?');
  assert.ok(f.said.includes('Why of course.'), JSON.stringify(f.said));
  assert.equal(f.shopOpen(), true);
  f.tick(3);
  assert.equal(f.shopOpen(), true);
  assert.equal(f.sender.getChatboxGroupId(), -1, 'the talk is over');
  await f.click(button('shopRewards', slotOf('death')));
  await f.click(button('shopConfirm'));
  assert.equal(f.has('death'), 1);
  assert.deepEqual(errors, []);
});

// rsprox 1757 t16829-16836: opnpc4 by a player who has not had the hat.
test('Trade-with before the hat is answered with a talk', async (t) => {
  const f = visitor(t, UPSTAIRS, { hat: false });
  await f.click(tradeWith());
  f.tick(2);
  await f.read();
  assert.deepEqual(f.said, ['Have you spoken to my fellow guardian downstairs?', 'Nope.', 'Well, you need to talk to him first.']);
  assert.equal(f.shopOpen(), false);
  assert.deepEqual(errors, []);
});

// rsprox 1757 t18275: the purchase line. t18263, t18268, t18276: the totals every 5 ticks, none while the shop is up,
// the new ones on the tick it closes.
test('a purchase says what was bought, and the hall shows the new totals once the shop closes', async (t) => {
  const f = visitor(t, UPSTAIRS);
  await f.click(tradeWith());
  f.tick(2);
  assert.equal(f.shopOpen(), true);
  await f.click(button('shopRewards', slotOf('death')));
  await f.click(button('shopMake5'));
  f.packets.length = 0;
  await f.click(button('shopConfirm'), button('shopConfirm'));
  assert.equal(f.has('death'), 10, 'two clicks in one tick buy twice');
  assert.deepEqual(f.messages.filter((text) => text.startsWith('You have purchased')), Array(2).fill('You have purchased: Death rune x 5'));
  const left = Common.points(f.player, 'telekinetic').toLocaleString('en-GB');
  assert.notEqual(left, '1,000');
  assert.equal(f.shown('lobbyTelekinetic', left), false, 'not under the shop');
  await f.click('37');
  assert.equal(f.shopOpen(), false);
  for (const [type, component] of Object.entries({ telekinetic: 'lobbyTelekinetic', alchemist: 'lobbyAlchemist', enchantment: 'lobbyEnchantment', graveyard: 'lobbyGraveyard' })) {
    assert.ok(f.shown(component, Common.points(f.player, type).toLocaleString('en-GB')), type);
  }
  f.packets.length = 0;
  f.tick(5);
  assert.equal(f.packets.length, 0, 'nothing is sent while nothing changes');
  assert.deepEqual(errors, []);
});

// rsprox 1757 t16976 and t17462, t17674, t18062, t18251.
test('each room\'s Exit Teleport leads to the tile before its own portal', async (t) => {
  const rooms = {
    telekinetic: [[3335, 9718, 0], [3336, 9718, 0], [3363, 3316, 0]],
    graveyard: [[3363, 9640, 1], [3363, 9641, 1], [3365, 3318, 0]],
    alchemists: [[3367, 9623, 2], [3366, 9623, 2], [3363, 3320, 0]],
    enchanting: [[3374, 9640, 0], [3374, 9641, 0], [3361, 3318, 0]],
  };
  for (const [room, [portal, start, hall]] of Object.entries(rooms)) {
    const f = visitor(t, UPSTAIRS);
    if (room === 'telekinetic') Telekinetic.startSession(f.player, 1);
    f.player.setLocation(new core.Location(...start));
    core.AreaManager.process(f.player);
    await f.click(object(Common.ids.locs.exit, portal[0], portal[1]));
    f.tick(3);
    const at = f.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], hall, room);
    assert.equal(f.sender.isSubInterfaceOpen(Common.ids.interfaces.lobby), true, room);
  }
  assert.deepEqual(errors, []);
});

for (const [room, item, excess] of [['enchanting', 'blood', 2], ['graveyard', 'water', 1], ['telekinetic', 'law', 9]]) {
  test(`${room}: of runes for a nearly full stack the rest lies at the player's feet`, (t) => {
    const { player, has } = visitor(t, UPSTAIRS);
    const ground = core.ItemOnGroundManager;
    t.after(() => { for (const pile of ground.ownedBy(player.getUsername())) ground.deregister(pile); ground.process(); });
    player.getInventory().adds(Common.ids.items[item], 0x7ffffffe);
    if (room === 'enchanting') {
      player.setAttribute(Enchanting.ORBS_ATTRIBUTE, 20);
      Enchanting.payRunes(player, () => 0);
    } else if (room === 'graveyard') {
      player.setAttribute(Graveyard.RUNES_OWED_ATTRIBUTE, 6);
      Graveyard.payRunes(player);
    } else {
      player.setAttribute(Telekinetic.STREAK_ATTRIBUTE, 4);
      Telekinetic.complete({ player, npc: null });
    }
    assert.equal(has(item), 0x7fffffff);
    const piles = ground.ownedBy(player.getUsername()).filter((pile) => pile.getItem().getId() === Common.ids.items[item]);
    assert.deepEqual(piles.map((pile) => pile.getItem().getAmount()), [excess]);
    assert.ok(piles[0].getPosition().equals(player.getLocation()));
  });
}
