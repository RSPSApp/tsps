// A view of another place (a scrying pool or the nexus's Scry Mode, Desert Treasure's mirrors) takes no other clicks, as
// live, whose side tabs close for it (rsprox 230/02901 tick 552), and every way out leaves nothing of it on the player.
// Clan Wars' viewing orb is in clan-wars-game.test.cjs.
// Run from server/: node --test tests/place-view-input.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
let core, House, Instance, Scrying, exit;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
  House = require('../plugins/skills/construction/House.Construction');
  Instance = require('../plugins/skills/construction/Instance.Construction');
  Scrying = require('../plugins/skills/construction/Scrying.Construction');
  const Estate = require('../plugins/skills/construction/Estate.Construction');
  exit = tileOf(Estate.houseExit({ location: 6 }));
});
after(() => PM.emitServerShutdown({}));

const tileOf = (at) => [at.getX(), at.getY(), at.getZ()];
const VIEW = [2960, 3385, 0];
const BONES = 526, CHAOS_RUNE = 562, AIR_RUNE = 556, FIRE_RUNE = 554, MIND_RUNE = 558;
let count = 0;

function connect(t, at) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const conn = new ClientConnection(channel); conn.player = p;
  const name = `placeview${++count}`;
  p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  p.setRegistered(true);
  const messages = [];
  const send = p.sendMessage.bind(p);
  p.sendMessage = (message, ...rest) => { messages.push(message); return send(message, ...rest); };
  for (const skill of [core.Skill.MAGIC, core.Skill.PRAYER, core.Skill.HITPOINTS]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  p.moveTo(new core.Location(...at)); p.setNeedsPlacement(false);
  t.after(() => {
    const index = p.getIndex();
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally {
      try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); }
      core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(index);
    }
  });
  return { p, conn, messages };
}

/** A player in their own house, looking at Falador. */
function viewer(t) {
  const f = connect(t, exit);
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  f.p.setAttribute('construction:house', save);
  assert.equal(House.enterHouse(f.p, false), true);
  f.p.setNeedsPlacement(false);
  return f;
}
function look(f, at = VIEW) {
  // An empty house closes, so coming back loads a new one.
  Scrying.look(f.p, House.houseFor(f.p), 'Falador', new core.Location(...at));
  f.p.setNeedsPlacement(false);
}
const ticks = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
async function send(f, packet) {
  await f.conn.dispatch([packet]);
  f.conn.processTurnPackets();
}
function free(f) {
  assert.equal(f.p.isUntargetable(), false, 'can be a target again');
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false, 'can walk again');
  assert.equal(f.p.getDialogueManager().isActive(), false, 'the view\'s line is gone');
  assert.deepEqual([f.p.isAppearanceHidden(), f.p.getNpcTransformationId()], [false, -1], 'is seen again');
}

test('a view takes no clicks but Continue', async (t) => {
  const f = viewer(t), other = connect(t, [VIEW[0] + 1, VIEW[1], 0]);
  const inventory = f.p.getInventory();
  for (const [id, amount] of [[BONES, 1], [CHAOS_RUNE, 50], [AIR_RUNE, 50], [FIRE_RUNE, 50], [MIND_RUNE, 50]]) {
    inventory.add(new core.Item(id, amount), false);
  }
  look(f);
  const items = () => inventory.getItems().map((item) => [item.getId(), item.getAmount()]);
  const pack = items();
  const spell = core.CacheDefinitions.getSpellByName('fire strike');
  const reached = [];
  const names = ['player:world-input', 'player:widget-action', 'player:inventory-move', 'interface:close', 'player:varp-transmit'];
  const emit = PM.emitCustomEvent, command = PM.emitCommand, click = PM.emitInterfaceActionClick;
  t.after(() => { PM.emitCustomEvent = emit; PM.emitCommand = command; PM.emitInterfaceActionClick = click; });
  PM.emitCustomEvent = function (name, payload) { if (names.includes(name)) reached.push(name); return emit.call(this, name, payload); };
  PM.emitCommand = function (event) { reached.push('command'); return command.call(this, event); };
  PM.emitInterfaceActionClick = function (event) { reached.push('button'); return click.call(this, event); };
  const inventoryUid = core.CacheDefinitions.getComponentId('inventory:items');
  const index = other.p.getIndex();
  const packets = [
    { type: 'move', worldX: VIEW[0], worldY: VIEW[1] + 3, modifierFlags: 0, run: false },
    { type: 'npc_option', index: 1, clickType: 1 },
    { type: 'object_option', id: 1, x: VIEW[0], y: VIEW[1] + 1, clickType: 1 },
    { type: 'ground_item_action', itemId: BONES, x: VIEW[0], y: VIEW[1], option: 'Take' },
    { type: 'player_option', index, option: 1 }, { type: 'player_option', index, option: 4 },
    { type: 'item_on_player', widgetId: 3214, targetIndex: index, itemId: BONES, slot: 0 },
    { type: 'spell_on_player', targetIndex: index, spellWidget: spell.widgetId, spellChild: -1, spellItemId: -1 },
    { type: 'spell_on_npc', targetIndex: 1, spellWidget: spell.widgetId, spellChild: -1, spellItemId: -1 },
    { type: 'spell_on_object', objectId: 1, x: VIEW[0], y: VIEW[1], spellWidget: spell.widgetId, spellChild: -1, spellItemId: -1 },
    { type: 'spell_on_ground', groundItemId: BONES, x: VIEW[0], y: VIEW[1], spellWidget: spell.widgetId, spellChild: -1, spellItemId: -1 },
    { type: 'widget_target', sourceWidgetId: spell.widgetId, sourceSlot: -1, sourceItemId: -1, targetWidgetId: inventoryUid, targetSlot: 0, targetItemId: BONES },
    { type: 'inventory_action', widgetId: 3214, slot: 0, itemId: BONES, optionIndex: 5, option: 'Drop' },
    { type: 'inventory_use_on', slot: 1, itemId: CHAOS_RUNE, target: { kind: 'inventory', slot: 0 } },
    { type: 'inventory_move', from: 0, to: 5 },
    { type: 'widget_drag', sourceWidgetId: inventoryUid, sourceSlot: 0, targetWidgetId: inventoryUid, targetSlot: 5 },
    ...[[149, 0], [218, 10], [387, 15], [541, 9], [593, 5], [160, 19]].map(([groupId, childId]) =>
      ({ type: 'widget_action', widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot: 0, itemId: BONES })),
    { type: 'dialogue_continue', widgetId: (541 << 16) | 9, childIndex: -1 },
    { type: 'local_trigger', widgetId: (541 << 16) | 9, childIndex: 0, itemId: -1, opcodeParam: 1 },
    { type: 'varp_transmit', varpId: 173, value: 1 },
    { type: 'emote', index: 1 },
    { type: 'widget', action: 'close', groupId: 229 },
    { type: 'interface_close' },
    { type: 'chat', messageType: 'public', text: '::home' },
    { type: 'chat', messageType: 'public', text: '\u0001::home' },
    { type: 'movement_input', dx: 1, dy: 0 },
  ];
  for (const packet of packets) {
    await send(f, packet);
    assert.deepEqual(reached.splice(0), [], `${packet.type} does nothing`);
  }
  assert.deepEqual(items(), pack);
  assert.deepEqual(tileOf(f.p.getLocation()), VIEW);
  assert.ok(f.p.getCombat().getTarget() == null);
  assert.equal(f.p.getDialogueManager().isActive(), true, 'the view goes on');

  // What the friends and logout tabs and the chatbox send still arrives.
  await send(f, { type: 'widget_action', widgetId: (182 << 16) | 8, groupId: 182, childId: 8, buttonNum: 1 });
  assert.ok(reached.splice(0).includes('player:widget-action'));

  ticks(2);
  await send(f, { type: 'dialogue_continue', widgetId: (229 << 16) | 2, childIndex: -1 });
  ticks(4);
  assert.ok(House.houseFor(f.p), 'Continue goes back to the house');
  free(f);
  f.p.setNeedsPlacement(false);
  await send(f, { type: 'inventory_move', from: 0, to: 5 });
  assert.equal(inventory.getItems()[5].getId(), BONES, 'and clicks count again');
});

test('nobody can target a viewing player', async (t) => {
  const f = viewer(t), other = connect(t, [VIEW[0] + 1, VIEW[1], 0]);
  look(f);
  assert.equal(core.CombatFactory.validTarget(other.p, f.p), false);
  assert.equal(core.CombatFactory.validTarget(f.p, other.p), false);
  const reached = [];
  const emit = PM.emitCustomEvent;
  t.after(() => { PM.emitCustomEvent = emit; });
  PM.emitCustomEvent = function (name, payload) { if (name === 'player:world-input') reached.push(payload.packet.index); return emit.call(this, name, payload); };
  await send(other, { type: 'player_option', index: f.p.getIndex(), option: 4 });
  assert.deepEqual(reached, []);
  await send(other, { type: 'player_option', index: other.p.getIndex(), option: 4 });
  assert.deepEqual(reached, [other.p.getIndex()], 'clicks on anyone else still count');
});

test('the side tabs close for the view and come back after it', async (t) => {
  const f = viewer(t);
  const sender = f.p.getPacketSender(), closed = [], opened = [];
  const close = sender.closeSubInterface.bind(sender), tab = sender.sendTabInterface.bind(sender);
  t.mock.method(sender, 'closeSubInterface', (uid) => { closed.push(uid & 0xffff); return close(uid); });
  t.mock.method(sender, 'sendTabInterface', (slot, id) => { opened.push(id); return tab(slot, id); });
  look(f);
  // Combat, stats, journal, inventory, worn, prayer, magic, settings and emotes (230/02901 tick 552).
  for (const slot of [76, 77, 78, 79, 80, 81, 82, 87, 88]) assert.ok(closed.includes(slot), `side tab ${slot}`);
  assert.deepEqual(opened, []);
  ticks(2);
  await send(f, { type: 'dialogue_continue', widgetId: (229 << 16) | 2, childIndex: -1 });
  for (const group of [593, 320, 629, 149, 387, 541, f.p.getSpellbook().getInterfaceId(), 116, 216]) assert.ok(opened.includes(group), `tab ${group} is back`);
});

test('a Wilderness destination only counts the players there', (t) => {
  const f = viewer(t);
  look(f, [2970, 3873, 0]);
  assert.ok(House.houseFor(f.p), 'still in the house');
  assert.ok(f.messages.includes('You see no adventurers in the area.'));
  free(f);
});

test('every way out of a view ends it', async (t) => {
  await t.test('its time', (st) => {
    const f = viewer(st); look(f); ticks(55);
    assert.ok(House.houseFor(f.p), 'back in the house'); free(f);
  });
  await t.test('an earlier view\'s time does not end a later one', async (st) => {
    const f = viewer(st); look(f); ticks(40);
    await send(f, { type: 'dialogue_continue', widgetId: (229 << 16) | 2, childIndex: -1 });
    ticks(3); f.p.setNeedsPlacement(false);
    look(f); ticks(15);
    assert.deepEqual(tileOf(f.p.getLocation()), VIEW);
    ticks(40);
    assert.ok(House.houseFor(f.p), 'back in the house'); free(f);
  });
  for (const [name, leave] of [
    ['a logout', (f) => PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() })],
    ['a lost connection', (f) => PM.emitPlayerDisconnect({ player: f.p, username: f.p.getUsername(), source: 'socket_close' })],
  ]) {
    await t.test(name, (st) => {
      const f = viewer(st); look(f); leave(f);
      assert.deepEqual(tileOf(f.p.getLocation()), exit); free(f);
    });
  }
  await t.test('a death: the house\'s rules, at its portal', (st) => {
    const f = viewer(st); look(f);
    f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false);
    f.p.appendDeath();
    ticks(10); // the death plays out first (#10994)
    assert.equal(f.p.isDyingReturn(), false, 'safe, as in the house');
    assert.deepEqual(tileOf(f.p.getLocation()), exit); free(f);
  });
  await t.test('moved elsewhere: they stay there', (st) => {
    const f = viewer(st); look(f);
    f.p.moveTo(new core.Location(3222, 3218, 0));
    PM.emitPlayerProcess({ player: f.p });
    ticks(55);
    assert.deepEqual(tileOf(f.p.getLocation()), [3222, 3218, 0]); free(f);
  });
  await t.test('moved elsewhere as its time runs out', (st) => {
    const f = viewer(st); look(f); ticks(49);
    f.p.moveTo(new core.Location(3222, 3218, 0));
    ticks(5);
    assert.deepEqual(tileOf(f.p.getLocation()), [3222, 3218, 0]); free(f);
  });
  await t.test('moved elsewhere on the tick they come back', async (st) => {
    const f = viewer(st); look(f); ticks(2);
    await send(f, { type: 'dialogue_continue', widgetId: (229 << 16) | 2, childIndex: -1 });
    f.p.moveTo(new core.Location(3222, 3218, 0));
    ticks(5);
    assert.deepEqual(tileOf(f.p.getLocation()), [3222, 3218, 0]); free(f);
  });
  await t.test('the owner leaves while a guest looks: the house opens again for the guest', (st) => {
    const owner = viewer(st), guest = connect(st, exit);
    House.visitHouse(guest.p, owner.p.getUsername(), null);
    assert.ok(House.houseFor(guest.p) === House.houseFor(owner.p));
    guest.p.setNeedsPlacement(false);
    look(guest);
    const left = House.houseFor(guest.p) ?? House.houseFor(owner.p);
    House.releaseHouse(owner.p, true);
    ticks(55);
    const house = House.houseFor(guest.p); // open while the owner is logged in, inside or not
    assert.ok(house && house !== left && house.owner === owner.p); free(guest);
    House.releaseHouse(guest.p, true);
  });
});

test('looking into a mirror takes no clicks either', async (t) => {
  const f = connect(t, [3215, 2954, 0]);
  const reached = [];
  const createMirrors = require('../plugins/quests/dt1/Mirrors.DesertTreasureI');
  const mirrors = createMirrors(PM.createApi('place-view-input-test'), { quest: { getStage: () => 10 }, stageMirrors: 10 });
  assert.equal(mirrors.lookIntoMirror({ player: f.p, objectId: core.ObjectIdentifiers.MYSTICAL_MIRROR }), true);
  const emit = PM.emitCustomEvent;
  t.after(() => { PM.emitCustomEvent = emit; });
  PM.emitCustomEvent = function (name, payload) { if (name === 'player:world-input') reached.push(payload.packet.type); return emit.call(this, name, payload); };
  const click = { type: 'object_option', id: 1, x: 3221, y: 2910, clickType: 1 };
  await send(f, click);
  assert.deepEqual(reached, []);
  ticks(22);
  await send(f, click);
  assert.deepEqual(reached, ['object_option'], 'until it is over');
});

test('a mirror does not hold a player who is teleporting', (t) => {
  const f = connect(t, [3215, 2954, 0]);
  const createMirrors = require('../plugins/quests/dt1/Mirrors.DesertTreasureI');
  const mirrors = createMirrors(PM.createApi('place-view-input-test'), { quest: { getStage: () => 10 }, stageMirrors: 10 });
  core.TeleportHandler.teleport(f.p, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false);
  assert.equal(mirrors.lookIntoMirror({ player: f.p, objectId: core.ObjectIdentifiers.MYSTICAL_MIRROR }), true);
  ticks(25);
  assert.deepEqual(tileOf(f.p.getLocation()), [3222, 3218, 0]); free(f);
});

test('a server stop saves a viewing player at the house\'s portal', (t) => {
  const f = viewer(t); look(f);
  PM.emitServerShutdown({});
  assert.deepEqual(tileOf(f.p.getLocation()), exit); free(f);
});
