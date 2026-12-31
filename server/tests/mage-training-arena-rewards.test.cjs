const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');

const PLUGINS = path.resolve(__dirname, '../plugins');
const errors = [];
const reportError = console.error;
console.error = (...args) => { errors.push(args.map(String).join(' ')); reportError(...args); };
let core, Common, Graveyard, Telekinetic;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(PLUGINS);
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  Common = require('../plugins/minigames/magetrainingarena/Common.MageTrainingArena');
  Graveyard = require('../plugins/minigames/magetrainingarena/Graveyard.MageTrainingArena');
  Telekinetic = require('../plugins/minigames/magetrainingarena/Telekinetic.MageTrainingArena');
});
after(() => {
  PM.emitServerShutdown({});
  console.error = reportError;
  assert.deepEqual(errors, []);
});

/** Where each training room puts a player arriving through its portal. */
const roomArrivals = () => ({
  telekinetic: Common.data.telekinetic.mazes[0].arrive,
  alchemists: Common.data.alchemists.arrive,
  enchanting: Common.data.enchanting.arrive,
  graveyard: Common.data.graveyard.arrive,
});

let next = 0;
/** A registered player at `tile` in no area yet, as at a login before the engine's first area pass. */
function newPlayer(t, [x, y, z]) {
  const player = new Player(null, new core.Location(x, y, z));
  player.setIndex(9500 + next);
  player.setUsername(`mta_plugins${next++}`);
  player.setRegistered(true);
  t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  t.after(() => {
    if (player.getArea()?.hasMember(player)) player.getArea().leave(player, true);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    player.setRegistered(false);
    assert.equal(Telekinetic.sessionOf(player) ?? null, null);
  });
  return player;
}

/**
 * A registered player standing at `tile`, a member of the area there, as a portal would leave them;
 * `setup` runs first, as the portal's own would (the theatre's maze).
 */
function playerAt(t, tile, setup) {
  const player = newPlayer(t, tile);
  setup?.(player);
  const area = core.AreaManager.get(player.getLocation());
  if (area) {
    area.enter(player);
    player.setArea(area);
  }
  return player;
}

/** The portal's setup for each room: the theatre's maze starts before the player is moved in. */
const portalSetup = (room) => (room === 'telekinetic' ? (player) => Telekinetic.startSession(player, 0) : undefined);

test('the garden route on world 619 never opens the hall points display', (t) => {
  const player = newPlayer(t, [3363, 3294, 0]);
  const sender = player.getPacketSender();
  const route = [
    [3364, 3295], [3366, 3296], [3367, 3298], [3368, 3300], [3370, 3300],
    [3372, 3300], [3372, 3302], [3372, 3304], [3372, 3306], [3372, 3307],
    [3372, 3309], [3372, 3311], [3372, 3313], [3372, 3315], [3372, 3317],
    [3373, 3319], [3373, 3321], [3372, 3323], [3370, 3324],
  ];
  for (const [x, y] of route) {
    player.setLocation(new core.Location(x, y, 0));
    core.AreaManager.process(player);
    assert.equal(sender.isSubInterfaceOpen(Common.ids.interfaces.lobby), false, String([x, y]));
  }
  for (const z of [0, 1]) {
    for (const [x, y] of [[3363, 3300], [3359, 3305], [3367, 3305], [3363, 3310], [3363, 3318]]) {
      player.setLocation(new core.Location(x, y, z));
      core.AreaManager.process(player);
      assert.equal(sender.isSubInterfaceOpen(Common.ids.interfaces.lobby), true);
    }
  }
  player.setLocation(new core.Location(3363, 3298, 0));
  core.AreaManager.process(player);
  assert.equal(sender.isSubInterfaceOpen(Common.ids.interfaces.lobby), false);
});

test('the hall and each room release only their own display, including a same-group replacement', (t) => {
  const hud = (161 << 16) | 8;
  for (const [name, tile] of Object.entries({ hall: Common.data.lobby.arrive, ...roomArrivals() })) {
    const player = playerAt(t, tile, portalSetup(name));
    const sender = player.getPacketSender();
    const original = sender.getSubInterfaceAt(hud);
    assert.ok(original, name);
    const other = sender.mountSubInterface(hud, original.groupId, 1);
    player.getArea().leave(player, true);
    player.setArea(null);
    assert.equal(sender.getSubInterfaceAt(hud), other, name);
    sender.closeSubInterfaceMount(other);
  }
});

test('a maze display opened before hall departure stays up until the maze ends', (t) => {
  const player = playerAt(t, Common.data.lobby.arrive);
  Telekinetic.startSession(player, 0);
  t.after(() => Telekinetic.removeSession(player));
  player.getArea().leave(player, false);
  player.setArea(null);
  assert.ok(player.getPacketSender().isSubInterfaceOpen(Common.data.telekinetic.interface));
  Telekinetic.removeSession(player);
  assert.equal(player.getPacketSender().isSubInterfaceOpen(Common.data.telekinetic.interface), false);
});

const mainModal = (161 << 16) | 16;

function shopFixture(t) {
  const Rewards = require('../plugins/minigames/magetrainingarena/Rewards.MageTrainingArena');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const client = new ClientConnection({ kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  const player = playerAt(t, [3363, 3317, 1]);
  client.player = player;
  player.setAttribute(Common.HAT_GIVEN_ATTRIBUTE, true);
  for (const type of Common.POINT_TYPES) Common.addPoints(player, type, 1000);
  const sender = player.getPacketSender();
  const open = () => {
    PM.emitCustomEvent('npc-dialogue:action', { player, npcId: Common.ids.npcs.rewardsGuardian, action: 'open_interface' });
    assert.equal(sender.getSubInterfaceAt(mainModal)?.groupId, Common.ids.interfaces.shop);
  };
  const queue = (key, itemId, buttonNum = 1) => {
    const widgetId = Common.ids.components[key];
    return client.dispatch([{ type: 'widget_action', widgetId, groupId: widgetId >>> 16,
      childId: widgetId & 65535, buttonNum, slot: itemId ? Rewards.stock().indexOf(itemId) : -1, itemId: -1 }]);
  };
  const flush = () => client.processTurnPackets();
  const click = async (...args) => { await queue(...args); flush(); };
  const points = () => Common.POINT_TYPES.map((type) => Common.points(player, type));
  return { player, client, sender, open, queue, flush, click, points, Rewards };
}

test('queued reward selection, quantity and confirm belong to the shop clicked', async (t) => {
  const { player, sender, open, queue, flush, click, points, Rewards } = shopFixture(t);
  const { death, blood } = Common.ids.items;
  const before = points();
  for (const args of [['shopRewards', blood], ['shopMake10'], ['shopConfirm']]) {
    open();
    await click('shopRewards', blood);
    await queue(...args);
    sender.closeSubInterface(mainModal);
    open();
    Rewards.select({ player, slot: Rewards.stock().indexOf(death) });
    flush();
    assert.deepEqual(points(), before);
    assert.equal(Rewards.choices.get(player).slot, Rewards.stock().indexOf(death));
    assert.equal(Rewards.choices.get(player).quantity, 1);
  }
  await click('shopRewards', blood, 3);
  await click('shopMake5');
  await click('shopConfirm');
  assert.equal(player.getInventory().getAmount(death), 5);
  assert.equal(player.getInventory().getAmount(blood), 0);
  assert.deepEqual(points(), Common.POINT_TYPES.map((type, i) => before[i] - 5 * Rewards.price(death)[type]));
  assert.deepEqual(errors, []);
});

/** A widget packet as the client writes it: the uid, the slot and item (65535 for none), then `rest`. */
function wire(opcode, uid, slot = 65535, rest = []) {
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const bytes = Buffer.alloc(9);
  bytes.writeUInt8(opcode, 0);
  bytes.writeUInt32BE(uid, 1);
  bytes.writeUInt16BE(slot, 5);
  bytes.writeUInt16BE(65535, 7);
  return decodeClientPackets(Buffer.concat([bytes, Buffer.from(rest)]));
}
const IF_BUTTON1 = 23;
const IF_BUTTON2 = 25;
const IF_BUTTON_SUB = 89;

test('every way the client sends a click without a slot still sets the quantity and buys', async (t) => {
  const { player, client, sender, open, flush, points, Rewards } = shopFixture(t);
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const { shopRewards, shopMake5, shopConfirm } = Common.ids.components;
  const { death } = Common.ids.items;
  const send = async (packets) => { await client.dispatch(packets); flush(); };
  const simple = (uid) => decodeClientPackets(Buffer.from([13, uid >>> 24, (uid >>> 16) & 255, (uid >>> 8) & 255, uid & 255]));
  // The browser's own packet: uid, group, child, two empty strings, opId, buttonNum, cursor, primary, slot, item.
  const browser = (uid) => {
    const body = Buffer.alloc(21);
    body.writeUInt32BE(uid, 0);
    body.writeUInt16BE(uid >>> 16, 4);
    body.writeUInt16BE(uid & 65535, 6);
    body.writeUInt8(1, 10);
    body.writeInt16BE(-1, 17);
    body.writeInt16BE(-1, 19);
    return decodeClientPackets(Buffer.concat([Buffer.from([251, body.length]), body]));
  };
  const minusOne = (uid) => [{ ...wire(IF_BUTTON1, uid)[0], slot: -1 }];
  const forms = [
    [(uid) => wire(IF_BUTTON1, uid), undefined], [simple, undefined], [browser, undefined],
    [(uid) => wire(IF_BUTTON_SUB, uid, 65535, [1, 0]), 65535], [minusOne, -1],
  ];
  const start = points();
  for (const [i, [form, slot]] of forms.entries()) {
    assert.equal(form(shopConfirm)[0].slot, slot, 'form ' + i);
    open();
    await send(wire(IF_BUTTON1, shopRewards, Rewards.stock().indexOf(death)));
    await send(form(shopMake5));
    assert.equal(Rewards.choices.get(player).quantity, 5, 'form ' + i);
    await send(form(shopConfirm));
    assert.equal(player.getInventory().getAmount(death), 5 * (i + 1), 'form ' + i);
    sender.closeSubInterface(mainModal);
  }
  assert.deepEqual(points(), Common.POINT_TYPES.map((type, i) => start[i] - 25 * Rewards.price(death)[type]));
  assert.deepEqual(errors, []);
});

test('malformed or stale shop buttons change no choice and spend no points', async (t) => {
  const { player, client, sender, open, flush, points, Rewards } = shopFixture(t);
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const { shopRewards, shopConfirm, shopMake10 } = Common.ids.components;
  const { death, blood } = Common.ids.items;
  const slotOf = (id) => Rewards.stock().indexOf(id);
  const start = points();
  const confirm = wire(IF_BUTTON1, shopConfirm)[0];
  const make10 = wire(IF_BUTTON1, shopMake10)[0];
  const reward = wire(IF_BUTTON1, shopRewards, slotOf(blood))[0];
  const without = (packet, key) => { const copy = { ...packet }; delete copy[key]; return copy; };
  const resume = (uid, child) => decodeClientPackets(Buffer.from([252, uid >>> 24, (uid >>> 16) & 255, (uid >>> 8) & 255, uid & 255, child >> 8, child & 255]))[0];
  const untouched = (name) => {
    assert.deepEqual(points(), start, name);
    assert.equal(player.getInventory().getAmount(death) + player.getInventory().getAmount(blood), 0, name);
    const choice = Rewards.choices.get(player);
    assert.deepEqual([choice?.slot, choice?.quantity], [slotOf(death), 1], name);
  };
  const messages = [];
  t.mock.method(player, 'sendMessage', (text) => { messages.push(text); return player; });
  const malformed = {
    'no group': without(confirm, 'groupId'),
    'group -1': { ...confirm, groupId: -1 },
    'another group': { ...confirm, groupId: 12 },
    'another packed group': { ...confirm, widgetId: (12 << 16) | confirm.childId },
    'no child': without(confirm, 'childId'),
    'packed Confirm, split Make 10': { ...confirm, childId: make10.childId },
    'packed Make 10, split Confirm': { ...make10, childId: confirm.childId },
    'Confirm by Continue, child 1': resume(shopConfirm, 1),
    'Confirm by Continue, no child': resume(shopConfirm, 65535),
    'Make 10 by Continue, child 1': resume(shopMake10, 1),
    'a reward by Continue, child 1': resume(shopRewards, 1),
    'Confirm with slot 999': { ...confirm, slot: 999 },
    'Confirm with slot 0': { ...confirm, slot: 0 },
    'Make 10 with slot 3': { ...make10, slot: 3 },
    'Confirm op 2': wire(IF_BUTTON2, shopConfirm)[0],
    'Confirm with no op': without(confirm, 'buttonNum'),
    'Confirm with two ops': { ...confirm, opId: 1, buttonNum: 2 },
    'a reward with no slot': wire(IF_BUTTON1, shopRewards)[0],
    'a reward past the stock': wire(IF_BUTTON1, shopRewards, Rewards.stock().length)[0],
    'a reward op 3': { ...reward, buttonNum: 3 },
    'a reward with another child': { ...reward, childId: confirm.childId },
    'Examine with no slot': wire(IF_BUTTON2, shopRewards)[0],
    'Examine past the stock': wire(IF_BUTTON2, shopRewards, Rewards.stock().length)[0],
  };
  for (const [name, packet] of Object.entries(malformed)) {
    open();
    Rewards.select({ player, slot: slotOf(death) });
    await client.dispatch([packet]);
    flush();
    untouched(name);
  }
  // The same clicks, and well formed ones, made on a shop that has since been closed and opened again.
  for (const [name, packet] of Object.entries({ ...malformed, confirm, make10, reward })) {
    open();
    Rewards.select({ player, slot: slotOf(death) });
    await client.dispatch([packet]);
    sender.closeSubInterface(mainModal);
    open();
    Rewards.select({ player, slot: slotOf(death) });
    flush();
    untouched('stale: ' + name);
  }
  // A click that never went through the queue has no shop to belong to.
  await client.dispatch([confirm], true);
  untouched('not queued');
  assert.deepEqual(messages, []);
  await client.dispatch([confirm]);
  flush();
  assert.equal(player.getInventory().getAmount(death), 1);
  await client.dispatch(wire(IF_BUTTON2, shopRewards, slotOf(blood)));
  flush();
  assert.equal(messages.length, 1, 'Examine still answers');
  assert.deepEqual(errors, []);
});

test('a bank keeps its place and its interface id until it closes, then a fresh trade works', async (t) => {
  const { player, client, sender, open, flush, click, points } = shopFixture(t);
  const before = points();
  const bank = core.Bank.MAIN_INTERFACE_ID;
  open();
  sender.sendInterface(bank);
  core.AreaManager.process(player);
  const mount = sender.getSubInterfaceAt(mainModal);
  const varps = [];
  t.mock.method(sender, 'sendConfig', (id) => { varps.push(id); return sender; });
  PM.emitCustomEvent('npc-dialogue:action', { player, npcId: Common.ids.npcs.rewardsGuardian, action: 'open_interface' });
  sender.sendConfig.mock.restore();
  assert.equal(sender.getSubInterfaceAt(mainModal), mount);
  assert.equal(mount.groupId, bank);
  assert.equal(player.getInterfaceId(), bank);
  assert.deepEqual(varps, [], 'no shop state is sent under the bank');
  await client.dispatch([{ type: 'widget', action: 'close', groupId: bank }]);
  flush();
  assert.equal(player.getInterfaceId(), -1);
  open();
  await click('shopRewards', Common.ids.items.death);
  await click('shopConfirm');
  assert.equal(player.getInventory().getAmount(Common.ids.items.death), 1);
  assert.notDeepEqual(points(), before);
  await client.dispatch([{ type: 'widget', action: 'close', groupId: Common.ids.interfaces.shop }]);
  flush();
  assert.equal(sender.getSubInterfaceAt(mainModal), undefined);
  assert.equal(player.getInterfaceId(), -1);
  assert.deepEqual(errors, []);
});

test('the shop opens over All Settings or a panel that allows play and leaves no interface id behind', async (t) => {
  const { CustomInterfaceRegistry } = require('../dist/game/interfaces/CustomInterfaceRegistry');
  const { player, client, sender, open, flush, click } = shopFixture(t);
  const panel = 30991;
  CustomInterfaceRegistry.register({ groupId: panel, widgets: [], lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
  const windows = [
    [134, async () => { await client.dispatch(wire(IF_BUTTON1, (116 << 16) | 32)); flush(); }],
    [panel, async () => { sender.sendInterface(panel); }],
  ];
  for (const [i, [group, show]] of windows.entries()) {
    await show();
    assert.equal(player.getInterfaceId(), group);
    assert.equal(sender.getSubInterfaceAt(mainModal).groupId, group);
    open();
    assert.equal(player.getInterfaceId(), -1);
    await click('shopRewards', Common.ids.items.death);
    await click('shopConfirm');
    assert.equal(player.getInventory().getAmount(Common.ids.items.death), i + 1);
    sender.closeSubInterface(mainModal);
    assert.equal(player.getInterfaceId(), -1);
  }
  assert.deepEqual(errors, []);
});

test('a replacement window, displacement, death or shutdown retires a purchase and permits a fresh trade', async (t) => {
  const { player, sender, open, queue, flush, click, points, Rewards } = shopFixture(t);
  const before = points();
  const tile = player.getLocation().clone();
  const id = Common.ids.items.death;
  for (const interrupt of [
    () => sender.mountSubInterface(mainModal, Common.ids.interfaces.shop, 0),
    () => sender.mountSubInterface(mainModal, core.Bank.MAIN_INTERFACE_ID, 0),
    () => player.setLocation(tile.transform(1, 0)),
    () => player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false),
    () => PM.emitServerShutdown({}),
    () => PM.emitPlayerLogout({ player, username: player.getUsername() }),
  ]) {
    open();
    await click('shopRewards', id);
    await queue('shopConfirm');
    const replacement = interrupt();
    core.AreaManager.process(player);
    flush();
    assert.deepEqual(points(), before);
    assert.equal(Rewards.choices.has(player), false);
    if (replacement?.targetUid === mainModal) assert.equal(sender.getSubInterfaceAt(mainModal), replacement);
    player.setLocation(tile.clone());
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 10, false);
  }
  open();
  await click('shopRewards', id);
  await click('shopConfirm');
  assert.equal(player.getInventory().getAmount(id), 1);
  assert.deepEqual(errors, []);
});

test('a purchase refreshes all four hall counters without rewriting a replacement display', async (t) => {
  const { encodeWidgetSetText } = require('../dist/net/protocol/ClientProtocol');
  const { player, sender, open, click, Rewards } = shopFixture(t);
  const id = Common.ids.items.death;
  const packets = [];
  const session = player.getSession();
  session.sendClientPacket = (packet) => { packets.push(packet); return true; };
  player.getSession = () => session;
  open();
  await click('shopRewards', id);
  await click('shopConfirm');
  const widgets = ['lobbyTelekinetic', 'lobbyAlchemist', 'lobbyEnchantment', 'lobbyGraveyard'];
  for (const [i, type] of Common.POINT_TYPES.entries()) {
    const text = String(1000 - Rewards.price(id)[type]);
    const expected = encodeWidgetSetText(Common.ids.components[widgets[i]], text);
    assert.ok(packets.some((packet) => packet.equals(expected)), type);
  }
  const replacement = sender.mountSubInterface((161 << 16) | 8, Common.ids.interfaces.lobby, 1);
  packets.length = 0;
  await click('shopConfirm');
  assert.equal(player.getInventory().getAmount(id), 2);
  assert.equal(sender.getSubInterfaceAt(replacement.targetUid), replacement);
  assert.equal(packets.some((packet) => packet.equals(encodeWidgetSetText(Common.ids.components.lobbyTelekinetic, '996'))), false);
});

for (const room of ['enchanting', 'graveyard', 'telekinetic']) {
  test(room + ' keeps the fitting runes and drops only the excess on the player tile', (t) => {
    const Enchanting = require('../plugins/minigames/magetrainingarena/Enchanting.MageTrainingArena');
    const player = newPlayer(t, room === 'telekinetic' ? roomArrivals().telekinetic : Common.data.lobby.arrive);
    const { blood, water, law } = Common.ids.items;
    const id = { enchanting: blood, graveyard: water, telekinetic: law }[room];
    const inventory = player.getInventory();
    const ground = core.ItemOnGroundManager;
    // Flush removals queued by the preceding shutdown before measuring
    // this award, then check the real world list (ownedBy hides pending piles).
    ground.process();
    const prior = new Set(core.World.getItems());
    const mine = () => ground.ownedBy(player.getUsername());
    t.after(() => {
      for (const pile of mine()) ground.deregister(pile);
      ground.process();
      assert.equal(core.World.getItems().length, prior.size);
      assert.ok(core.World.getItems().every((pile) => prior.has(pile) && !pile.isPendingRemoval()));
    });
    inventory.adds(id, 0x7ffffffe);
    if (room === 'enchanting') {
      player.setAttribute(Enchanting.ORBS_ATTRIBUTE, 20);
      Enchanting.payRunes(player, () => 0);
      assert.equal(player.getAttribute(Enchanting.ORBS_ATTRIBUTE), 0);
    } else if (room === 'graveyard') {
      inventory.adds(core.ItemIdentifiers.BRONZE_FULL_HELM, 27);
      player.setAttribute(Graveyard.RUNES_OWED_ATTRIBUTE, 6);
      Graveyard.payRunes(player);
      assert.equal(player.getAttribute(Graveyard.RUNES_OWED_ATTRIBUTE), 0);
      assert.equal(mine().length, 5);
    } else {
      player.setAttribute(Telekinetic.STREAK_ATTRIBUTE, 4);
      Telekinetic.complete({ player, npc: null });
      assert.equal(player.getAttribute(Telekinetic.STREAK_ATTRIBUTE), 0);
    }
    assert.equal(inventory.getAmount(id), 0x7fffffff);
    const piles = mine().filter((pile) => pile.getItem().getId() === id);
    assert.equal(piles.length, 1);
    assert.equal(piles[0].getItem().getAmount(), { enchanting: 2, graveyard: 1, telekinetic: 9 }[room]);
    for (const pile of mine()) assert.ok(pile.getPosition().equals(player.getLocation()));
  });
}
