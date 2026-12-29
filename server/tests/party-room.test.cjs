// Run after `yarn build`: node --test tests/party-room.test.cjs
// The Falador Party Room's chest through the real plugins, Player, Inventory and PlayerSave. Clicks,
// the lever, balloons and pickups arrive as client packets (ClientConnection.dispatch); a confirm
// waits for the player's save, then the chest file is written in one step, so a close, a logout, a
// take-back or a second confirm during the wait can't double or lose what was offered.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { before, after, beforeEach, test } = require('node:test');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'party-room-'));
const file = path.join(dir, 'party-room.json');
process.env.TSPS_PARTY_ROOM_DIR = dir;
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'party-room-saves-')), 'players.sqlite');
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = '0';
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');

let Room;
let Store;
let Knights;
let Npcs;
let Stairs;
try {
  Room = require('../plugins/minigames/partyroom/Room.PartyRoom');
  Store = require('../plugins/minigames/partyroom/Store.PartyRoom');
  Knights = require('../plugins/minigames/partyroom/Knights.PartyRoom');
  Npcs = require('../plugins/minigames/partyroom/Npcs.PartyRoom');
  Stairs = require('../plugins/minigames/partyroom/Stairs.PartyRoom');
} catch {
  // The tests below say so, one by one, rather than the file failing to load.
}

const ATTRIBUTE = 'partyroom:chest-offer';
const OP_ALL = 5;
const COINS = 995;
const WHIP = 4151;
const MAIN = 265;
const SIDE = 266;
const OFFER_LIST = 16;
const CONFIRM = 17;
const CHEST = [3054, 3376, 0];
const CLOSED_CHEST = 26193;
const OPEN_CHEST = 2418;
const LEVER = 26194;
const LEVER_TILE = [3054, 3378, 0]; // the map's own (party-room-map.test.cjs)
const BALLOON = 115;

let core;
let PlayerSave;
let next = 2800;
const persistence = {
  gate: null,
  saves: 0,
  requestSave() { this.saves++; },
  flush() { return this.gate ? this.gate.promise : Promise.resolve(); },
};
let originalPersistence;

function gate() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  persistence.gate = { promise, resolve, reject };
  return persistence.gate;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  // The isolated child runs below need one switch off: the museum must work without Ladders, and
  // the bar must still be sold by DialogueHandouts without the PartyRoom plugin.
  const disabled = { 'no-ladders': 'ladders', 'no-partyroom': 'partyroom' }[process.env.PARTY_ROOM_TEST_SCENARIO];
  if (disabled) {
    const switches = PM.loadPluginSwitches.bind(PM);
    PM.loadPluginSwitches = (settings) => {
      const config = switches(settings);
      config.switches.set(disabled, false);
      return config;
    };
  }
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ({ PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave'));
  originalPersistence = core.GameConstants.PLAYER_PERSISTENCE;
  core.GameConstants.PLAYER_PERSISTENCE = persistence;
});

after(() => {
  core.GameConstants.PLAYER_PERSISTENCE = originalPersistence;
  core.GameConstants.setWorldProfile('main');
  PM.emitServerShutdown({});
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  persistence.gate = null;
  persistence.saves = 0;
  if (!Room) return;
  core.GameConstants.setWorldProfile('main');
  // With PartyRoom off (the bar child run) its modules were never attached, so there is no
  // screen, chest or lever to reset.
  if (process.env.PARTY_ROOM_TEST_SCENARIO !== 'no-partyroom') Room.reset();
  for (const name of fs.readdirSync(dir)) if (name.startsWith('party-room')) fs.rmSync(path.join(dir, name), { force: true });
});

function present() {
  assert.ok(Room && Store, 'the Party Room plugin exists');
  assert.ok(Npcs && Stairs, 'its NPC and staircase modules exist');
}

function newPlayer(name, at = new core.Location(3053, 3376, 0)) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(name);
  player.setRegistered(true);
  player.setLocation(at);
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.testConnection = connection;
  return player;
}

/** A client packet, the way the network layer hands it over, then the ticks that walk and act on it. */
async function send(player, packet) {
  await player.testConnection.dispatch([packet]);
  player.testConnection.processTurnPackets();
  for (let i = 0; i < 12; i++) {
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().process();
    core.TaskManager.process();
  }
  await tick();
}

const widget = (group, child, extra = {}) => ({ type: 'widget_action', widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: OP_ALL, slot: 0, ...extra });
const objectClick = (id, [x, y], clickType = 1) => ({ type: 'object_option', id, x, y, clickType });

/** A native RESUME_PAUSEBUTTON, with the choice and widget encoded on the wire. */
async function nativeChoice(player, choice, widgetId = (219 << 16) | 1) {
  const frame = Buffer.alloc(7);
  frame[0] = 62;
  frame[1] = choice >>> 8;
  frame[2] = (choice + 128) & 255;
  frame.writeInt32BE(widgetId, 3);
  const decoded = decodeClientPackets(frame);
  assert.equal(decoded[0].childIndex, choice);
  assert.equal(decoded[0].widgetId, widgetId);
  await player.testConnection.dispatch(decoded, true);
  player.testConnection.processTurnPackets();
  await tick();
}

const objectsOn = ([x, y, z = 0]) => core.ObjectManager.objectsAt(new core.Location(x, y, z)).map((object) => object.getId());
/** Open the shut chest, or Deposit at it once someone has opened it. */
const useChest = (player) => send(player, objectsOn(CHEST).includes(OPEN_CHEST)
  ? objectClick(OPEN_CHEST, CHEST, 2) : objectClick(CLOSED_CHEST, CHEST));

/** The lever's pick and, for the two paid ones, its Confirm. */
async function pick(player, choice) {
  await nativeChoice(player, choice);
  await nativeChoice(player, 1);
}

function ticks(count) {
  for (let i = 0; i < count; i++) core.TaskManager.process();
}

/** A real party room NPC at its map spawn, added to the world for one test. */
function spawnNpc(id, x, y, z = 0) {
  core.RegionManager.loadMapFiles(x, y);
  const npc = new core.NPC(id, new core.Location(x, y, z));
  npc.__skipDefaultRespawn = true;
  assert.equal(core.World.getNpcs().add(npc), true, `npc ${id} added`);
  return npc;
}

const removeNpc = (npc) => core.World.getNpcs().remove(npc);

/** Talk-to by packet, as the client sends it, with the NPC in the player's local list. */
async function talkTo(player, npc) {
  core.World.updateLocalNpcs(player, [...core.World.getNpcs()]);
  await send(player, { type: 'npc_option', index: npc.getIndex(), clickType: 1 });
}

/** One native Continue, without running game ticks (a timed scene must not advance unnoticed). */
async function advance(player) {
  const group = player.getPacketSender().getChatboxGroupId();
  if (group < 0 || !player.getDialogueManager().isActive()) return false;
  await player.testConnection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: 0 }]);
  player.testConnection.processTurnPackets();
  await tick();
  return true;
}

/** Continue a transcript until its choice prompt is drawn. */
async function menuOf(player, tries = 15) {
  for (let i = 0; i < tries; i++) {
    const pending = core.MultiChatboxPrompt.getPending(player);
    if (pending) return pending;
    if (!(await advance(player))) break;
  }
  return core.MultiChatboxPrompt.getPending(player);
}

/** Pick a generated transcript's option by its text, through the real option prompt. */
async function choose(player, text) {
  const pending = await menuOf(player);
  assert.ok(pending, `a menu offering "${text}" is open`);
  const index = pending.options.indexOf(text);
  assert.ok(index >= 0, `"${text}" in ${JSON.stringify(pending.options)}`);
  await nativeChoice(player, index + 1);
}

/** Continue a transcript to its end (no timed scene is involved). */
async function finish(player, tries = 15) {
  for (let i = 0; i < tries && player.getDialogueManager().isActive(); i++) {
    if (!(await advance(player))) break;
  }
}


/** The chest's loc, put where RSProx saw it if the map doesn't already have that one. */
function ensureObject(id, [x, y, z], face = 1) {
  const there = core.ObjectManager.objectsAt(new core.Location(x, y, z)).some((object) => object.getId() === id);
  if (!there) core.ObjectManager.register(new core.GameObject(id, new core.Location(x, y, z), 10, face, null), true);
}

function seed(chest, confirmed = {}) {
  fs.writeFileSync(file, JSON.stringify({ version: 1, chest, confirmed }));
  Room.reset();
}

function chestFile() {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

const screen = () => Room.screenOf();
const screenOpen = (player) => player.getPacketSender().isSubInterfaceOpen(MAIN);
const confirmClick = (player) => send(player, widget(MAIN, CONFIRM));
const offerOf = (player) => PlayerSave.fromPlayer(player).attributes?.[ATTRIBUTE];
const offerSlot = (player, id) => send(player, widget(SIDE, 0, { slot: player.getInventory().getSlotForItemId(id) }));

/** A player who opened the chest with the object click and offered all of `id`, all by packet. */
async function offering(name, id = COINS, amount = 100) {
  const player = newPlayer(name);
  player.getInventory().adds(id, amount);
  await useChest(player);
  assert.equal(screenOpen(player), true, 'the click on the chest opened the screen');
  await offerSlot(player, id);
  assert.equal(player.getInventory().getAmount(id), 0, 'offered, so out of the inventory');
  return player;
}

test('Open on the shut chest and Deposit on the open one both reach the screen, by object packet', async () => {
  present();
  const first = newPlayer('opener');
  await send(first, objectClick(CLOSED_CHEST, CHEST));
  assert.equal(screenOpen(first), true, 'Open (op 1 of 26193)');
  const open = core.ObjectDefinition.forPlayer(OPEN_CHEST, { getPacketSender: () => ({ getVarbit: () => 0 }) });
  const deposit = open.getInteractions().indexOf('Deposit') + 1;
  assert.ok(deposit > 0, 'the cache gives the open chest a Deposit option');
  ensureObject(OPEN_CHEST, [3054, 3379, 0], 1);
  const second = newPlayer('depositor2', new core.Location(3053, 3379, 0));
  await send(second, objectClick(OPEN_CHEST, [3054, 3379], deposit));
  assert.equal(screenOpen(second), true, 'Deposit (op 2 of 2418)');
  screen().playerGone(first);
  screen().playerGone(second);
});

test('a confirmed offer is in the chest file, and out of the offer', async () => {
  present();
  const player = await offering('depositor');
  await confirmClick(player);
  assert.deepEqual(chestFile().chest, [{ id: COINS, amount: 100 }]);
  assert.equal(player.getInventory().getAmount(COINS), 0);
  assert.equal(offerOf(player), undefined, 'nothing left in the player save');
  assert.ok(persistence.saves >= 1, 'a save was asked for');
  screen().playerGone(player);
});

test('nothing reaches the chest before the save has been flushed', async () => {
  present();
  const flush = gate();
  const player = await offering('waiter');
  await confirmClick(player);
  assert.equal(chestFile(), null, 'the chest file is not written while the flush waits');
  const waiting = offerOf(player);
  assert.equal(waiting.items[0].amount, 100, 'the save holds the offer');
  assert.ok(waiting.id, 'and the id the chest will record');
  flush.resolve();
  await tick();
  assert.deepEqual(chestFile().chest, [{ id: COINS, amount: 100 }]);
  screen().playerGone(player);
});

test('closing the screen during the flush gives the items back once, and the chest gets nothing', async () => {
  present();
  const flush = gate();
  const player = await offering('closer');
  await confirmClick(player);
  PM.emitCustomEvent('interface:closed', { player, interfaceId: MAIN });
  assert.equal(player.getInventory().getAmount(COINS), 0, 'still waiting, not handed back yet');
  flush.resolve();
  await tick();
  assert.equal(chestFile(), null, 'the chest got nothing');
  assert.equal(player.getInventory().getAmount(COINS), 100, 'back in the inventory exactly once');
  assert.equal(offerOf(player), undefined);
});

test('logging out during the flush leaves the items in the save for the next login', async () => {
  present();
  const flush = gate();
  const player = await offering('leaver');
  await confirmClick(player);
  PM.emitPlayerLogout({ player, username: player.getUsername() });
  const saved = PlayerSave.fromPlayer(player);
  flush.resolve();
  await tick();
  assert.equal(chestFile(), null, 'the chest got nothing');
  assert.equal(player.getInventory().getAmount(COINS), 0, 'not returned to a player who is gone');
  const restarted = newPlayer('leaver');
  saved.applyToPlayer(restarted);
  PM.emitCustomEvent('player:bootstrap-complete', { player: restarted });
  assert.equal(restarted.getInventory().getAmount(COINS), 100, 'the next login returns it');
});

test('leaving with the screen open and a full inventory: the offer waits for the next login', async () => {
  present();
  const player = await offering('fullleaver');
  while (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(WHIP, 1);
  player.isLeavingWorld = () => true;
  screen().playerGone(player);
  assert.deepEqual(player.getAttribute('inventory:window-items'), [{ id: COINS, amount: 100, meta: null }]);
  assert.equal(offerOf(player), undefined);
  assert.equal(core.ItemOnGroundManager.ownedBy(player.getUsername()).length, 0);
});

test('during the flush an offer, a take-back and a reopen change nothing', async () => {
  present();
  const flush = gate();
  const player = await offering('pending');
  player.getInventory().adds(WHIP, 1);
  await confirmClick(player);
  await send(player, widget(MAIN, OFFER_LIST, { slot: 0 }));
  assert.equal(player.getInventory().getAmount(COINS), 0, 'take-back refused');
  await offerSlot(player, WHIP);
  assert.equal(player.getInventory().getAmount(WHIP), 1, 'a new offer refused');
  screen().open(player, {});
  assert.equal(offerOf(player).items[0].amount, 100, 'the reopen did not replace the saved offer');
  flush.resolve();
  await tick();
  assert.deepEqual(chestFile().chest, [{ id: COINS, amount: 100 }]);
  screen().playerGone(player);
});

test('a flush that fails moves nothing, and an open screen keeps the offer', async () => {
  present();
  const flush = gate();
  const player = await offering('failing');
  await confirmClick(player);
  flush.reject(new Error('disk'));
  await tick();
  assert.equal(chestFile(), null);
  assert.equal(offerOf(player).items[0].amount, 100, 'still offered');
  await send(player, widget(MAIN, OFFER_LIST, { slot: 0 }));
  assert.equal(player.getInventory().getAmount(COINS), 100, 'and can be taken back: pending was cleared');
  screen().playerGone(player);
});

test('a flush that fails after the screen was closed gives the items back and saves', async () => {
  present();
  const flush = gate();
  const player = await offering('closedfail');
  await confirmClick(player);
  PM.emitCustomEvent('interface:closed', { player, interfaceId: MAIN });
  flush.reject(new Error('disk'));
  await tick();
  assert.equal(chestFile(), null);
  assert.equal(player.getInventory().getAmount(COINS), 100);
  assert.equal(offerOf(player), undefined, 'nothing stranded in the save');
  assert.ok(persistence.saves >= 2, 'and that was saved');
});

test('a throw during a confirm does not leave the offer pending', async () => {
  present();
  seed([{ id: WHIP, amount: 1 }]);
  const player = await offering('thrower');
  const real = Store.deposit;
  Store.deposit = () => { throw new Error('boom'); };
  const log = console.error;
  console.error = () => {};
  try {
    await confirmClick(player);
  } finally {
    Store.deposit = real;
    console.error = log;
  }
  await send(player, widget(MAIN, OFFER_LIST, { slot: 0 }));
  assert.equal(player.getInventory().getAmount(COINS), 100, 'not pending: the offer can be taken back');
  screen().playerGone(player);
});

test('two confirms for the last room: one is taken, the other refused and kept', async () => {
  present();
  seed([{ id: WHIP, amount: 215 }]);
  const flush = gate();
  const first = await offering('first', WHIP, 1);
  const second = await offering('second', WHIP, 1);
  await confirmClick(first);
  await confirmClick(second);
  flush.resolve();
  await tick();
  assert.equal(Store.used(), 216);
  const left = [first, second].filter((player) => offerOf(player)?.items?.[0]?.amount === 1);
  assert.equal(left.length, 1, 'exactly one offer is still waiting, the other is in the chest');
  assert.equal(chestFile().chest[0].amount, 216);
  for (const player of [first, second]) screen().playerGone(player);
});

test('a fast relog during the flush: the old session cannot touch the new one', async () => {
  present();
  const flush = gate();
  const old = await offering('relog');
  await confirmClick(old);
  PM.emitPlayerLogout({ player: old, username: old.getUsername() });
  const saved = PlayerSave.fromPlayer(old);
  const fresh = newPlayer('relog');
  saved.applyToPlayer(fresh);
  fresh.getInventory().adds(WHIP, 1);
  await useChest(fresh);
  await offerSlot(fresh, WHIP);
  flush.resolve();
  await tick();
  assert.equal(chestFile(), null, 'the old continuation put nothing in the chest');
  assert.equal(offerOf(fresh).items[0].id, WHIP, 'the new session still has its own offer');
  assert.equal(fresh.getInventory().getAmount(WHIP), 0);
  screen().playerGone(fresh);
});

test('crash states: the save and the chest file decide, never both', async () => {
  present();
  const make = async (name) => offering(name, COINS, 50);
  // The save holds the offer and the chest never took it: the items come back.
  const lost = await make('crash1');
  const savedLost = PlayerSave.fromPlayer(lost);
  const returned = newPlayer('crash1');
  savedLost.applyToPlayer(returned);
  PM.emitCustomEvent('player:bootstrap-complete', { player: returned });
  assert.equal(returned.getInventory().getAmount(COINS), 50);
  assert.equal(chestFile(), null);

  // The chest took it and the save never learned: the offer is dropped, the items are in the chest only,
  // and the chest's record stays until the cleared save is on the disk.
  const done = await make('crash2');
  const id = 'fixed-id';
  const savedDone = PlayerSave.fromPlayer(done);
  savedDone.attributes[ATTRIBUTE].id = id;
  seed([{ id: COINS, amount: 50 }], { crash2: id });
  const restarted = newPlayer('crash2');
  savedDone.applyToPlayer(restarted);
  const flush = gate();
  PM.emitCustomEvent('player:bootstrap-complete', { player: restarted });
  assert.equal(restarted.getInventory().getAmount(COINS), 0, 'not given twice');
  assert.equal(restarted.getAttribute(ATTRIBUTE) ?? null, null, 'cleared in the player');
  assert.equal(chestFile().confirmed.crash2, id, 'the record stays while the cleared save is not on the disk');
  flush.resolve();
  await tick();
  assert.deepEqual(chestFile().chest, [{ id: COINS, amount: 50 }]);
  assert.equal(chestFile().confirmed.crash2, undefined, 'and goes once it is');
  for (const player of [lost, done]) screen().playerGone(player);
});

test('an unreadable chest file is kept, refuses changes, and holds saved offers', async () => {
  present();
  fs.writeFileSync(file, '{ not json');
  Room.reset();
  assert.equal(Store.available(), false);
  const player = newPlayer('corrupt');
  player.getInventory().adds(COINS, 10);
  await send(player, objectClick(CLOSED_CHEST, CHEST));
  assert.equal(screenOpen(player), false, 'deposits are refused');
  assert.equal(fs.readFileSync(file, 'utf8'), '{ not json', 'the file was not overwritten');
  assert.ok(fs.readdirSync(dir).some((name) => name.startsWith('party-room.json.corrupt-')), 'a copy was kept');
  const holder = newPlayer('holder');
  holder.setAttribute(ATTRIBUTE, { id: 'x', items: [{ id: COINS, amount: 7 }] });
  PM.emitCustomEvent('player:bootstrap-complete', { player: holder });
  assert.equal(holder.getInventory().getAmount(COINS), 0, 'not returned while the chest is unreadable');
  assert.deepEqual(holder.getAttribute(ATTRIBUTE).items, [{ id: COINS, amount: 7 }], 'and not dropped');
  screen().playerGone(player);
});

test('a held offer is settled before a chest that reads again can write over it', async () => {
  present();
  fs.writeFileSync(file, '{ not json');
  Room.reset();
  const holder = newPlayer('holder2');
  holder.setAttribute(ATTRIBUTE, { id: 'x', items: [{ id: COINS, amount: 7 }] });
  PM.emitCustomEvent('player:bootstrap-complete', { player: holder });
  assert.deepEqual(holder.getAttribute(ATTRIBUTE).items, [{ id: COINS, amount: 7 }], 'held at login');
  await useChest(holder);
  assert.equal(screenOpen(holder), false, 'still unreadable: refused, and still held');
  assert.deepEqual(holder.getAttribute(ATTRIBUTE).items, [{ id: COINS, amount: 7 }]);
  fs.writeFileSync(file, JSON.stringify({ version: 1, chest: [], confirmed: {} }));
  await useChest(holder);
  assert.equal(holder.getInventory().getAmount(COINS), 7, 'settled on opening: returned once');
  assert.equal(screenOpen(holder), true);
  PM.emitCustomEvent('interface:closed', { player: holder, interfaceId: MAIN });
  assert.equal(holder.getInventory().getAmount(COINS), 7, 'and closing writes nothing over it');
  assert.equal(PlayerSave.fromPlayer(holder).attributes?.[ATTRIBUTE], undefined);
});

test('the chest survives a restart', async () => {
  present();
  const player = await offering('keeper', WHIP, 3);
  await confirmClick(player);
  Room.reset();
  assert.deepEqual(Store.chest(), [{ id: WHIP, amount: 3 }]);
  screen().playerGone(player);
});

test('a league world keeps its own chest file, chosen when first used', async () => {
  present();
  core.GameConstants.setWorldProfile('league');
  Room.reset();
  const player = await offering('leaguechest', WHIP, 1);
  await confirmClick(player);
  assert.equal(fs.existsSync(path.join(dir, 'party-room.league.json')), true, 'the league file');
  assert.equal(fs.existsSync(file), false, 'and not the main one');
  screen().playerGone(player);
});

test('216 counts individual items: a stackable is one, anything else each', () => {
  present();
  seed([{ id: COINS, amount: 1000000 }, { id: WHIP, amount: 214 }]);
  assert.equal(Store.used(), 215);
  assert.equal(Store.deposit('someone', 'a', [{ id: WHIP, amount: 2 }]).ok, false, 'one too many');
  assert.equal(Store.deposit('someone', 'b', [{ id: COINS, amount: 5 }]).ok, true, 'more of a stack is free');
  assert.equal(Store.deposit('someone', 'c', [{ id: WHIP, amount: 1 }]).ok, true, 'the 216th');
  assert.equal(Store.used(), 216);
});

test('a pop takes one of a non-stackable and 1 to all of a stackable, uniformly by item', () => {
  present();
  seed([{ id: WHIP, amount: 3 }, { id: COINS, amount: 100 }]);
  assert.equal(Store.used(), 4, 'three whips and one coin stack');
  assert.deepEqual(Store.take(() => 0), { id: WHIP, amount: 1 });
  assert.deepEqual(Store.chest(), [{ id: WHIP, amount: 2 }, { id: COINS, amount: 100 }], 'one left the entry, not all');
  const randoms = [0.99, 0.5];
  assert.deepEqual(Store.take(() => randoms.shift()), { id: COINS, amount: 51 });
  assert.equal(Store.chest()[1].amount, 49);
  seed([{ id: COINS, amount: 100 }]);
  assert.deepEqual(Store.take(() => 0.9999), { id: COINS, amount: 100 }, 'the whole stack at the top');
  assert.deepEqual(Store.chest(), []);
});

const BALLOON_TILE = [3050, 3375, 0];
const dropAt = (id) => core.ItemOnGroundManager.getGroundItem(null, id, new core.Location(...BALLOON_TILE), null);
const pickUp = (player, id) => send(player, { type: 'ground_item_action', itemId: id, x: BALLOON_TILE[0], y: BALLOON_TILE[1], option: 'Take' });

async function pop(t, popper) {
  for (let old = dropAt(WHIP); old; old = dropAt(WHIP)) core.ItemOnGroundManager.deregister(old);
  t.mock.method(Math, 'random', () => 0);
  Room.placeBalloon('3050,3375', new core.Location(...BALLOON_TILE), 0);
  await send(popper, objectClick(BALLOON, BALLOON_TILE));
}

test('a balloon popped by packet pays once; a second player and an expired balloon get nothing', async (t) => {
  present();
  seed([{ id: WHIP, amount: 216 }]);
  const popper = newPlayer('popper', new core.Location(3049, 3375, 0));
  const other = newPlayer('other', new core.Location(3051, 3375, 0));
  await pop(t, popper);
  assert.equal(Store.chest()[0].amount, 215, 'one whip left the chest');
  assert.ok(dropAt(WHIP), 'and lies on the balloon\'s tile');
  await send(other, objectClick(BALLOON, BALLOON_TILE));
  assert.equal(Store.chest()[0].amount, 215, 'nothing there for the second');
  Room.placeBalloon('3050,3375', new core.Location(...BALLOON_TILE), 0);
  Room.expireBalloon('3050,3375');
  await send(popper, objectClick(BALLOON, BALLOON_TILE));
  assert.equal(Store.chest()[0].amount, 215, 'an expired balloon leaves its item in the chest');
});

test('the drop is the popper\'s: a third party takes it, an Ironman is turned away', async (t) => {
  present();
  seed([{ id: WHIP, amount: 216 }, { id: COINS, amount: 5 }]);
  const popper = newPlayer('popper2', new core.Location(3049, 3375, 0));
  await pop(t, popper);
  const drop = dropAt(WHIP);
  assert.ok(drop, 'a drop');
  assert.equal(drop.getOwner(), 'popper2', 'owned by who popped');
  const iron = newPlayer('ironpicker', new core.Location(3051, 3375, 0));
  iron.setAttribute('ironman:mode', 'ironman');
  await pickUp(iron, WHIP);
  assert.equal(iron.getInventory().getAmount(WHIP), 0, 'an Ironman cannot take it');
  assert.ok(dropAt(WHIP), 'it is still there');
  const third = newPlayer('third', new core.Location(3051, 3376, 0));
  await pickUp(third, WHIP);
  assert.equal(third.getInventory().getAmount(WHIP), 1, 'another player can');
});

test('an Ironman pops a balloon for nothing and cannot donate', async (t) => {
  present();
  seed([{ id: WHIP, amount: 216 }]);
  const ironman = newPlayer('iron', new core.Location(3049, 3375, 0));
  ironman.setAttribute('ironman:mode', 'ironman');
  await pop(t, ironman);
  assert.equal(Store.chest()[0].amount, 216, 'nothing taken');
  assert.equal(dropAt(WHIP), null, 'and nothing dropped');
  await send(ironman, objectClick(CLOSED_CHEST, CHEST));
  assert.equal(screenOpen(ironman), false, 'no donating');
});

test('the lever, by packet: 1,000 coins, balloons the chest can be walked to, one drop at a time', async () => {
  present();
  seed([{ id: WHIP, amount: 5 }]);
  const tile = LEVER_TILE;
  const puller = newPlayer('puller', new core.Location(3054, 3377, 0));
  await send(puller, objectClick(LEVER, tile));
  assert.deepEqual(core.MultiChatboxPrompt.getPending(puller).options, [
    'Balloon Bonanza.', 'Nightly Dance.', 'No action.',
  ]);
  await nativeChoice(puller, 1);
  assert.deepEqual(core.MultiChatboxPrompt.getPending(puller).options, ['Confirm', 'Cancel']);
  await nativeChoice(puller, 1);
  assert.equal(Room.balloonCount(), 0, 'no coins, no balloons');
  puller.getInventory().adds(COINS, 1500);
  await send(puller, objectClick(LEVER, tile));
  assert.equal(puller.getInventory().getAmount(COINS), 1500, 'opening the menu costs nothing');
  await pick(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 500, '1,000 coins taken');
  assert.ok(Room.balloonCount() > 0, 'balloons released');
  assert.ok(Room.balloonCount() <= 200);
  const reachable = new Set(Room.landingTiles().map(([x, y]) => `${x},${y}`));
  assert.ok(reachable.size > 0, 'the chest has somewhere to stand');
  for (const key of Room.balloonKeys()) assert.ok(reachable.has(key), `balloon ${key} can be walked to from the chest`);
  await send(puller, objectClick(LEVER, tile));
  await pick(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 500, 'a second pull during the drop costs nothing');
});

test('cancelling the lever menu never charges or changes the chest', async () => {
  present();
  seed([{ id: WHIP, amount: 5 }]);
  const puller = newPlayer('menuuser', new core.Location(3054, 3377, 0));
  puller.getInventory().adds(COINS, 1500);
  for (const choice of [3]) {
    await send(puller, objectClick(LEVER, LEVER_TILE));
    await nativeChoice(puller, choice);
    assert.equal(puller.getInventory().getAmount(COINS), 1500);
    assert.equal(Room.balloonCount(), 0);
    assert.deepEqual(Store.chest(), [{ id: WHIP, amount: 5 }]);
  }
});

test('the knight choice charges only for one shared performance, even with an empty chest', async () => {
  present();
  const first = newPlayer('knightfirst', new core.Location(3054, 3377, 0));
  const second = newPlayer('knightsecond', new core.Location(3054, 3377, 0));
  first.getInventory().adds(COINS, 499);
  await send(first, objectClick(LEVER, LEVER_TILE));
  await pick(first, 2);
  assert.equal(first.getInventory().getAmount(COINS), 499);
  assert.equal(Knights.performance(), null);
  first.getInventory().adds(COINS, 1);
  await send(first, objectClick(LEVER, LEVER_TILE));
  await pick(first, 2);
  const show = Knights.performance();
  assert.ok(show, 'the performance started');
  assert.equal(first.getInventory().getAmount(COINS), 0);
  assert.equal(show.knights.length, 6);
  for (const npc of show.knights) {
    assert.equal(npc.getId(), 5793);
    assert.equal(npc.isRegistered(), true);
    assert.ok(npc.getOwner() == null, 'each knight is world-shared');
  }
  const sung = [];
  show.knights[2].forceChat = (text) => sung.push(text);
  PM.emitPlayerLogout({ player: first, username: first.getUsername() });
  first.setRegistered(false); // The purchaser leaving must not end a world-shared performance.
  second.getInventory().adds(COINS, 500);
  await send(second, objectClick(LEVER, LEVER_TILE));
  await pick(second, 2);
  assert.equal(second.getInventory().getAmount(COINS), 500, 'already dancing costs nothing');
  assert.equal(Knights.performance(), show);
  for (let i = 0; i < 50; i++) core.TaskManager.process();
  assert.equal(sung.length, 8, 'the generated knight song was played');
  assert.equal(sung[0], "We're Knights of the Party Room");
  assert.equal(Knights.performance(), null);
  assert.ok(show.knights.every((npc) => !npc.isRegistered()), 'the knights all leave');
  assert.deepEqual(Store.chest(), [], 'the dance does not require or change the chest');
});

test('a partial NPC registration failure returns every slot and does not charge', async (t) => {
  present();
  const player = newPlayer('knightcapacity', new core.Location(3054, 3377, 0));
  player.getInventory().adds(COINS, 500);
  const list = core.World.getNpcs();
  const originalAdd = list.add.bind(list);
  const before = list.sizeReturn();
  let calls = 0;
  t.mock.method(list, 'add', (npc) => ++calls === 3 ? false : originalAdd(npc));
  await send(player, objectClick(LEVER, LEVER_TILE));
  await pick(player, 2);
  assert.equal(calls, 3);
  assert.equal(list.sizeReturn(), before);
  assert.equal(player.getInventory().getAmount(COINS), 500);
  assert.equal(Knights.performance(), null);
});

test('an unavailable song cannot take payment or leave knights behind', async (t) => {
  present();
  const player = newPlayer('knightsongmissing', new core.Location(3054, 3377, 0));
  player.getInventory().adds(COINS, 500);
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, 'emitCustomEvent', (name, ...args) =>
    name === 'npc-dialogue:start' ? undefined : emit.call(PM, name, ...args));
  const before = core.World.getNpcs().sizeReturn();
  await send(player, objectClick(LEVER, LEVER_TILE));
  await pick(player, 2);
  assert.equal(player.getInventory().getAmount(COINS), 500);
  assert.equal(core.World.getNpcs().sizeReturn(), before);
  assert.equal(Knights.performance(), null);
});

test('a failed payment restores only coins actually removed and cleans up the show', async (t) => {
  present();
  const player = newPlayer('knightpayfail', new core.Location(3054, 3377, 0));
  const inventory = player.getInventory();
  inventory.adds(COINS, 800);
  const before = core.World.getNpcs().sizeReturn();
  const refresh = inventory.refreshItems.bind(inventory);
  let failed = false;
  t.mock.method(inventory, 'refreshItems', () => {
    if (!failed) { failed = true; throw new Error('refresh after debit'); }
    return refresh();
  });
  assert.equal(Knights.start(player), false);
  assert.equal(inventory.getAmount(COINS), 800, 'the actual debit is returned');
  assert.equal(core.World.getNpcs().sizeReturn(), before);
  assert.equal(Knights.performance(), null);
  t.mock.method(inventory, 'deleted', () => { throw new Error('before debit'); });
  assert.equal(Knights.start(player), false);
  assert.equal(inventory.getAmount(COINS), 800, 'nothing was added when no coins were removed');
  assert.equal(core.World.getNpcs().sizeReturn(), before);
  assert.equal(Knights.performance(), null);
});

test('a payment failure restores each coin stack and its metadata even beside a full stack', (t) => {
  present();
  const player = newPlayer('knightmetacoins', new core.Location(3054, 3377, 0));
  const inventory = player.getInventory();
  inventory.setItem(0, new core.Item(COINS, 1000, { preset: true }));
  inventory.setItem(1, new core.Item(COINS, 2147483647));
  const before = inventory.getItems().slice(0, 2).map((item) => ({
    id: item.getId(), amount: item.getAmount(), meta: item.getMeta(),
  }));
  const refresh = inventory.refreshItems.bind(inventory);
  let failed = false;
  t.mock.method(inventory, 'refreshItems', () => {
    if (!failed) { failed = true; throw new Error('refresh after debit'); }
    return refresh();
  });
  assert.equal(Knights.start(player), false);
  assert.deepEqual(inventory.getItems().slice(0, 2).map((item) => ({
    id: item.getId(), amount: item.getAmount(), meta: item.getMeta(),
  })), before);
  assert.equal(Knights.performance(), null);
});

test('cleanup retains ownership and retries after removals throw', (t) => {
  present();
  const player = newPlayer('knightcleanup', new core.Location(3054, 3377, 0));
  player.getInventory().adds(COINS, 1000);
  const list = core.World.getNpcs();
  assert.equal(Knights.start(player), true);
  const show = Knights.performance();
  const other = new core.NPC(core.NpcIdentifiers.KNIGHT_2, new core.Location(3000, 3000, 0));
  assert.equal(list.add(other), true);
  const remove = list.remove.bind(list);
  let beforeThrown = false;
  let afterThrown = false;
  t.mock.method(list, 'remove', (npc) => {
    if (npc === show.knights[0] && !beforeThrown) { beforeThrown = true; throw new Error('before remove'); }
    if (npc === show.knights[1] && !afterThrown) { afterThrown = true; remove(npc); throw new Error('after remove'); }
    return remove(npc);
  });
  try {
    Knights.reset();
    assert.equal(Knights.performance(), show, 'unremoved actor still reserves the performance');
    assert.equal(Knights.start(player), false, 'another performance cannot overlap');
    assert.equal(player.getInventory().getAmount(COINS), 500);
    for (let i = 0; i < 8; i++) core.TaskManager.process();
    assert.equal(Knights.performance(), null);
    assert.ok(show.knights.every((npc) => !npc.isRegistered()));
    assert.equal(other.isRegistered(), true, 'unrelated NPC was not removed');
  } finally {
    remove(other);
  }
});

test('a song error stops the show and cleans up all its NPCs', () => {
  present();
  const player = newPlayer('knightspeechfail', new core.Location(3054, 3377, 0));
  player.getInventory().adds(COINS, 500);
  assert.equal(Knights.start(player), true);
  const show = Knights.performance();
  show.knights[2].forceChat = () => { throw new Error('speech failure'); };
  for (let i = 0; i < 8; i++) core.TaskManager.process();
  assert.equal(Knights.performance(), null);
  assert.ok(show.knights.every((npc) => !npc.isRegistered()));
});

test('a persistently unremovable knight keeps the performance reserved after bounded retries', (t) => {
  present();
  const player = newPlayer('knightstuck', new core.Location(3054, 3377, 0));
  player.getInventory().adds(COINS, 1000);
  const list = core.World.getNpcs();
  assert.equal(Knights.start(player), true);
  const show = Knights.performance();
  const remove = list.remove.bind(list);
  t.mock.method(list, 'remove', (npc) => {
    if (npc === show.knights[0]) throw new Error('still unavailable');
    return remove(npc);
  });
  Knights.reset();
  for (let i = 0; i < 8; i++) core.TaskManager.process();
  assert.equal(Knights.performance(), show, 'failed cleanup cannot release ownership');
  assert.equal(Knights.start(player), false);
  assert.equal(player.getInventory().getAmount(COINS), 500);
  t.mock.restoreAll();
  Knights.reset();
  assert.equal(Knights.performance(), null, 'a later successful cleanup releases it');
});

test('knight Talk-to reaches the generated response while the performance continues', async () => {
  present();
  const player = newPlayer('knighttalk', new core.Location(3045, 3377, 0));
  player.getInventory().adds(COINS, 500);
  assert.equal(Knights.start(player), true);
  const show = Knights.performance();
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (text, ...args) => { messages.push(text); return sendMessage(text, ...args); };
  await send(player, { type: 'npc_option', index: show.knights[2].getIndex(), clickType: 1 });
  assert.ok(messages.some((text) => /too busy dancing/i.test(text)), 'the transcript sends the response in chat');
  assert.equal(Knights.performance(), show);
});

test('Party Pete says the generated final line when present', () => {
  present();
  const player = newPlayer('knightpete', new core.Location(3054, 3377, 0));
  player.getInventory().adds(COINS, 500);
  const pete = new core.NPC(core.NpcIdentifiers.PARTY_PETE, new core.Location(3041, 3377, 0));
  pete.__skipDefaultRespawn = true;
  assert.equal(core.World.getNpcs().add(pete), true);
  const lines = [];
  pete.forceChat = (text) => lines.push(text);
  try {
    assert.equal(Knights.start(player), true);
    for (let i = 0; i < 45; i++) core.TaskManager.process();
    assert.deepEqual(lines, ['The party room is a silly place!']);
    assert.equal(Knights.performance(), null);
  } finally {
    core.World.getNpcs().remove(pete);
  }
});

test('native lever selection validates choice and cannot replay a completed or closed prompt', async () => {
  present();
  seed([{ id: WHIP, amount: 5 }]);
  const puller = newPlayer('menureplay', new core.Location(3054, 3377, 0));
  puller.getInventory().adds(COINS, 999);
  await send(puller, objectClick(LEVER, LEVER_TILE));
  await nativeChoice(puller, 0);
  await nativeChoice(puller, 4);
  await nativeChoice(puller, 1, (218 << 16) | 1);
  await send(puller, widget(149, 0, { buttonNum: 1 }));
  assert.ok(core.MultiChatboxPrompt.getPending(puller), 'unrelated input did not consume the prompt');
  assert.equal(puller.getInventory().getAmount(COINS), 999);
  await pick(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 999, 'insufficient money is kept');
  assert.equal(Room.balloonCount(), 0);
  puller.getInventory().adds(COINS, 1);
  await nativeChoice(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 1000, 'a completed prompt cannot be replayed');
  await send(puller, objectClick(LEVER, LEVER_TILE));
  await nativeChoice(puller, 1);
  await send(puller, { type: 'interface_close' });
  await nativeChoice(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 1000, 'closing prevents a stale Confirm');
  await send(puller, objectClick(LEVER, LEVER_TILE));
  await pick(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 0, 'exactly 1000 pays for one drop');
  assert.ok(Room.balloonCount() > 0);
  assert.deepEqual(Store.chest(), [{ id: WHIP, amount: 5 }], 'release does not consume chest items');
  await nativeChoice(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 0, 'a repeated choice cannot charge again');
});

test('the lever costs nothing when no balloon could land', (t) => {
  present();
  seed([{ id: WHIP, amount: 5 }]);
  const puller = newPlayer('puller2', new core.Location(3054, 3377, 0));
  puller.getInventory().adds(COINS, 1000);
  t.mock.method(core.RegionManager, 'blocked', () => true);
  Room.pullLever({ player: puller });
  assert.equal(Room.balloonCount(), 0);
  assert.equal(puller.getInventory().getAmount(COINS), 1000, 'no coins taken for nothing');
});

test('the menu preserves payment when the chest is empty or no balloon can land', async (t) => {
  present();
  const puller = newPlayer('menunoland', new core.Location(3054, 3377, 0));
  puller.getInventory().adds(COINS, 1000);
  await send(puller, objectClick(LEVER, LEVER_TILE));
  await pick(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 1000, 'empty chest');
  seed([{ id: WHIP, amount: 5 }]);
  await send(puller, objectClick(LEVER, LEVER_TILE));
  t.mock.method(core.RegionManager, 'blocked', () => true);
  await pick(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 1000, 'no landing tile');
  assert.deepEqual(Store.chest(), [{ id: WHIP, amount: 5 }]);
  assert.equal(Room.balloonCount(), 0);
});

test('a new native dialogue supersedes the lever prompt', async () => {
  present();
  seed([{ id: WHIP, amount: 5 }]);
  const puller = newPlayer('menureplaced', new core.Location(3054, 3377, 0));
  puller.getInventory().adds(COINS, 1000);
  await send(puller, objectClick(LEVER, LEVER_TILE));
  puller.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.StatementDialogue(0, 'Another conversation.')));
  await nativeChoice(puller, 1);
  assert.equal(puller.getInventory().getAmount(COINS), 1000);
  assert.equal(Room.balloonCount(), 0);
  assert.deepEqual(Store.chest(), [{ id: WHIP, amount: 5 }]);
});

test('confirming tells the league task, once the chest has the items', async () => {
  present();
  const seen = [];
  const emit = PM.emitCustomEvent;
  PM.emitCustomEvent = (name, payload, ...rest) => {
    if (name === 'league:complete-task') seen.push(payload.id);
    return emit.call(PM, name, payload, ...rest);
  };
  try {
    const flush = gate();
    const player = await offering('leaguer');
    await confirmClick(player);
    assert.deepEqual(seen, [], 'not on opening, not while waiting');
    flush.resolve();
    await tick();
    assert.deepEqual(seen, ['use-the-falador-party-room']);
    screen().playerGone(player);
  } finally {
    PM.emitCustomEvent = emit;
  }
});

const animationsOf = (player) => {
  const seen = [];
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { seen.push(animation.getId()); return perform(animation); };
  return seen;
};

test('Open lifts the lid a tick before the screen, and Shut puts the shut chest back', async (t) => {
  present();
  ensureObject(CLOSED_CHEST, CHEST);
  const player = newPlayer('lidlifter', new core.Location(3053, 3376, 0));
  const anims = animationsOf(player);
  const messages = [];
  t.mock.method(player, 'sendMessage', (text) => messages.push(text));
  Room.openShutChest({ player, object: core.MapObjects.get(CLOSED_CHEST, new core.Location(...CHEST), null) });
  assert.deepEqual(anims, [536]);
  assert.equal(screenOpen(player), false, 'not at once');
  ticks(1);
  assert.deepEqual(objectsOn(CHEST), [OPEN_CHEST], 'the chest stands open');
  assert.equal(screenOpen(player), false);
  ticks(1);
  assert.equal(screenOpen(player), true);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Party Pete clears out cheap items/, 'whoever donates is told that not everything stays');
  screen().playerGone(player);
  await send(player, objectClick(OPEN_CHEST, CHEST, 3));
  assert.deepEqual(anims, [536, 535]);
  assert.ok(core.MapObjects.get(CLOSED_CHEST, new core.Location(...CHEST), null), 'shut again');
  assert.equal(core.MapObjects.get(OPEN_CHEST, new core.Location(...CHEST), null), null);
});

test('balloons fall four at first, then up to four a tick', async () => {
  present();
  seed([{ id: WHIP, amount: 5 }]);
  const puller = newPlayer('pacer', new core.Location(3054, 3377, 0));
  puller.getInventory().adds(COINS, 1000);
  const anims = animationsOf(puller);
  assert.equal(Room.pullLever({ player: puller }), true);
  assert.deepEqual(anims, [798]);
  assert.equal(Room.balloonCount(), 4);
  let previous = 4;
  for (let tick = 0; tick < 20; tick++) {
    ticks(1);
    const added = Room.balloonCount() - previous;
    assert.ok(added >= 0 && added <= 4, `tick ${tick} added ${added}`);
    previous = Room.balloonCount();
  }
  assert.ok(previous > 4 && previous <= 84, `${previous} after 20 ticks`);
  ticks(150);
  assert.ok(Room.balloonCount() <= 200);
});

test('the room is where RSProx 101126 saw balloons land', () => {
  present();
  const reachable = new Set(Room.landingTiles().map(([x, y]) => `${x},${y}`));
  for (const key of ['3037,3373', '3043,3384', '3054,3372', '3050,3376', '3037,3375']) {
    assert.ok(reachable.has(key), `${key} is a landing tile`);
  }
});

test('a burst stamps, shows the popped balloon the next tick, then removes it', async (t) => {
  present();
  seed([{ id: WHIP, amount: 216 }]);
  const ironman = newPlayer('stamper', new core.Location(3050, 3375, 0));
  ironman.setAttribute('ironman:mode', 'ironman');
  const messages = [];
  ironman.sendMessage = (text) => messages.push(text);
  const anims = animationsOf(ironman);
  Room.placeBalloon('3050,3375', new core.Location(...BALLOON_TILE), 1);
  Room.burst({ player: ironman, location: { x: 3050, y: 3375, z: 0 } });
  assert.deepEqual(anims, [794]);
  assert.deepEqual(objectsOn(BALLOON_TILE), [BALLOON + 1], 'still whole on the stamp');
  ticks(1);
  assert.deepEqual(objectsOn(BALLOON_TILE), [BALLOON + 9], 'balloon_red_pop');
  assert.deepEqual(messages, ['As an Ironman, you cannot receive items from the balloons.']);
  ticks(1);
  assert.deepEqual(objectsOn(BALLOON_TILE), []);
  assert.equal(Room.balloonCount(), 0);
});

test('a refused Open leaves the chest shut: no animation, sound or swap', async () => {
  present();
  const chestTile = new core.Location(...CHEST);
  const refused = async (player) => {
    const anims = animationsOf(player);
    const sounds = [];
    const sender = player.getPacketSender();
    const sendSound = sender.sendSoundEffect.bind(sender);
    sender.sendSoundEffect = (id, ...rest) => { sounds.push(id); return sendSound(id, ...rest); };
    await send(player, objectClick(CLOSED_CHEST, CHEST));
    assert.deepEqual(anims, [], `${player.getUsername()} does not lift the lid`);
    assert.deepEqual(sounds, []);
    assert.ok(core.MapObjects.get(CLOSED_CHEST, chestTile, null), 'still shut for everyone');
    assert.equal(core.MapObjects.get(OPEN_CHEST, chestTile, null), null);
    assert.equal(screenOpen(player), false);
  };
  seed([{ id: WHIP, amount: 5 }]);
  ensureObject(CLOSED_CHEST, CHEST);
  const ironman = newPlayer('refusediron', new core.Location(3053, 3376, 0));
  ironman.setAttribute('ironman:mode', 'ironman');
  await refused(ironman);

  fs.writeFileSync(file, '{ not json');
  Room.reset();
  const log = console.error;
  console.error = () => {};
  try {
    await refused(newPlayer('refusedcorrupt', new core.Location(3053, 3376, 0)));
  } finally {
    console.error = log;
  }
});


// ---------------------------------------------------------------- the room's people and stairs

/** `partyroom_dance`: the one sequence the live Megan/Party Pete captures send (cache 784). */
const PARTY_DANCE = 784;

test('Megan sells a beer for 2 coins through her generated transcript', async () => {
  present();
  const megan = spawnNpc(core.NpcIdentifiers.MEGAN, 3043, 3373, 1);
  try {
    const player = newPlayer('meganbeer', new core.Location(3043, 3374, 1));
    player.getInventory().adds(COINS, 2);
    const messages = [];
    const sendMessage = player.sendMessage.bind(player);
    player.sendMessage = (text, ...args) => { messages.push(text); return sendMessage(text, ...args); };
    await talkTo(player, megan);
    await choose(player, 'One beer please Megan!');
    await finish(player);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.BEER), 1, 'the beer is in the bag');
    assert.equal(player.getInventory().getAmount(COINS), 0, 'the two coins are gone');
    assert.ok(messages.includes('Megan has given you a beer.'), JSON.stringify(messages));
  } finally {
    removeNpc(megan);
  }
});

test('Megan keeps the coins when the player has none', async () => {
  present();
  const megan = spawnNpc(core.NpcIdentifiers.MEGAN, 3043, 3373, 1);
  try {
    const player = newPlayer('meganbroke', new core.Location(3043, 3374, 1));
    await talkTo(player, megan);
    await choose(player, 'One beer please Megan!');
    await finish(player);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.BEER), 0);
    assert.equal(player.getInventory().getAmount(COINS), 0);
  } finally {
    removeNpc(megan);
  }
});

test('Megan keeps the coins when the beer has nowhere to go', async () => {
  present();
  const megan = spawnNpc(core.NpcIdentifiers.MEGAN, 3043, 3373, 1);
  try {
    const player = newPlayer('meganfull', new core.Location(3043, 3374, 1));
    for (let slot = 0; slot < 27; slot++) player.getInventory().adds(526, 1); // bones
    player.getInventory().adds(COINS, 3);
    assert.equal(player.getInventory().getFreeSlots(), 0, 'the bag is full with coins to spare');
    const messages = [];
    const sendMessage = player.sendMessage.bind(player);
    player.sendMessage = (text, ...args) => { messages.push(text); return sendMessage(text, ...args); };
    await talkTo(player, megan);
    await choose(player, 'One beer please Megan!');
    await finish(player);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.BEER), 0);
    assert.equal(player.getInventory().getAmount(COINS), 3, 'the coins are kept');
    assert.ok(messages.includes("You don't have enough inventory space."), JSON.stringify(messages));
    assert.ok(!messages.includes('Megan has given you a beer.'), 'the hand-out line is not printed');
  } finally {
    removeNpc(megan);
  }
});

test('Megan frees the last coin slot for the beer when it holds exactly two coins', async () => {
  present();
  const megan = spawnNpc(core.NpcIdentifiers.MEGAN, 3043, 3373, 1);
  try {
    const player = newPlayer('meganlastslot', new core.Location(3043, 3374, 1));
    for (let slot = 0; slot < 27; slot++) player.getInventory().adds(526, 1);
    player.getInventory().adds(COINS, 2);
    assert.equal(player.getInventory().getFreeSlots(), 0, 'the bag is full');
    await talkTo(player, megan);
    await choose(player, 'One beer please Megan!');
    await finish(player);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.BEER), 1);
    assert.equal(player.getInventory().getAmount(COINS), 0);
  } finally {
    removeNpc(megan);
  }
});

test('Lucy sells a beer for 2 coins through her generated transcript', async () => {
  present();
  const lucy = spawnNpc(core.NpcIdentifiers.LUCY, 3046, 3383, 1);
  try {
    const player = newPlayer('lucybeer', new core.Location(3047, 3383, 1));
    player.getInventory().adds(COINS, 2);
    await talkTo(player, lucy);
    await finish(player);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.BEER), 1);
    assert.equal(player.getInventory().getAmount(COINS), 0);
  } finally {
    removeNpc(lucy);
  }
});

test('one beer order charges two coins once, even with change in the purse', async () => {
  present();
  for (const [npcId, x, y, name, hasMenu] of [
    [core.NpcIdentifiers.MEGAN, 3043, 3373, 'meganfourcoins', true],
    [core.NpcIdentifiers.LUCY, 3046, 3383, 'lucyfourcoins', false],
  ]) {
    const npc = spawnNpc(npcId, x, y, 1);
    try {
      const player = newPlayer(name, new core.Location(hasMenu ? x : x + 1, hasMenu ? y + 1 : y, 1));
      player.getInventory().adds(COINS, 4);
      const messages = [];
      const sendMessage = player.sendMessage.bind(player);
      player.sendMessage = (text, ...args) => { messages.push(text); return sendMessage(text, ...args); };
      await talkTo(player, npc);
      if (hasMenu) await choose(player, 'One beer please Megan!');
      await finish(player);
      assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.BEER), 1, `${name}: one order, one beer`);
      assert.equal(player.getInventory().getAmount(COINS), 2, `${name}: the change is kept`);
      assert.ok(!messages.includes("You don't have enough coins."), `${name}: no coin refusal ${JSON.stringify(messages)}`);
      assert.ok(!messages.includes("You don't have enough inventory space."), `${name}: no space refusal ${JSON.stringify(messages)}`);
    } finally {
      removeNpc(npc);
    }
  }
});

test('the barmaids still sell with the PartyRoom plugin off', () => {
  const { spawnSync } = require('node:child_process');
  const env = { ...process.env, PARTY_ROOM_TEST_SCENARIO: 'no-partyroom' };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test', '--test-name-pattern=^one beer order charges two coins once', __filename], {
    cwd: process.cwd(), env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /one beer order charges two coins once/, 'the isolated child must run the bar case');
});

test('Megan and the player both dance on the captured partyroom_dance tick', async () => {
  present();
  assert.equal(core.CacheDefinitions.getSeqId('partyroom_dance'), PARTY_DANCE, 'the cache names the captured sequence');
  const megan = spawnNpc(core.NpcIdentifiers.MEGAN, 3043, 3373, 1);
  try {
    const player = newPlayer('megandance', new core.Location(3043, 3374, 1));
    await talkTo(player, megan);
    await choose(player, 'Can you dance, Megan?');
    for (let i = 0; i < 4; i++) await advance(player);
    assert.equal(player.getAnimation().getId(), PARTY_DANCE, 'the player dances');
    assert.equal(megan.getAnimation().getId(), PARTY_DANCE, 'Megan dances on the same tick');
    assert.equal(player.getDialogueManager().isActive(), false, 'the chatbox closes on that tick');
    assert.ok(player.getPacketSender().getChatboxGroupId() < 0, 'no chatbox is left open');
    await talkTo(player, megan);
    const again = await menuOf(player);
    assert.ok(again?.options.includes('Can you dance, Megan?'), 'the option is there on a second talk');
  } finally {
    removeNpc(megan);
  }
});

test('Party Pete alone dances on the captured partyroom_dance tick', async () => {
  present();
  assert.equal(core.CacheDefinitions.getSeqId('partyroom_dance'), PARTY_DANCE, 'the cache names the captured sequence');
  const pete = spawnNpc(core.NpcIdentifiers.PARTY_PETE, 3052, 3373);
  try {
    const player = newPlayer('petedance', new core.Location(3052, 3374, 0));
    await talkTo(player, pete);
    await choose(player, 'I wanna party!');
    for (let i = 0; i < 3; i++) await advance(player);
    assert.equal(pete.getAnimation().getId(), PARTY_DANCE, 'Pete dances');
    assert.notEqual(player.getAnimation()?.getId(), PARTY_DANCE, 'the player does not join in');
    assert.equal(player.getDialogueManager().isActive(), false, 'the chatbox closes on the same tick');
    assert.ok(player.getPacketSender().getChatboxGroupId() < 0, 'no chatbox is left open');
  } finally {
    removeNpc(pete);
  }
});

test('the city barmaids offer the party room line only while the chest holds a party', async () => {
  present();
  const emily = spawnNpc(core.NpcIdentifiers.EMILY, 2954, 3373);
  const option = "What's this about the party room?";
  try {
    const player = newPlayer('emilyparty', new core.Location(2956, 3374, 0));
    // One empty glass opens Emily's wider menu: buy-back and the party-room line.
    player.getInventory().adds(core.ItemIdentifiers.BEER_GLASS, 1);
    seed([]);
    await talkTo(player, emily);
    const empty = await menuOf(player);
    assert.ok(empty, 'Emily draws her menu');
    assert.ok(empty.options.includes('I\'ve got this beer glass...'), JSON.stringify(empty.options));
    assert.ok(!empty.options.includes(option), 'without a party the line is not offered');
    await send(player, { type: 'interface_close' });

    seed([{ id: WHIP, amount: 1 }]);
    await talkTo(player, emily);
    const rich = await menuOf(player);
    assert.ok(rich, 'Emily draws her menu again');
    assert.ok(rich.options.includes(option), JSON.stringify(rich.options));
  } finally {
    removeNpc(emily);
  }
});

test('the barmaids re-check the chest before playing the party room line', async () => {
  present();
  const emily = spawnNpc(core.NpcIdentifiers.EMILY, 2954, 3373);
  const option = "What's this about the party room?";
  try {
    const player = newPlayer('emilyrecheck', new core.Location(2956, 3374, 0));
    player.getInventory().adds(core.ItemIdentifiers.BEER_GLASS, 1);
    seed([{ id: WHIP, amount: 1 }]);
    await talkTo(player, emily);
    const menu = await menuOf(player);
    const index = menu?.options.indexOf(option) ?? -1;
    assert.ok(index >= 0, JSON.stringify(menu?.options));
    seed([]);
    await nativeChoice(player, index + 1);
    // The choice is answered against the chest as it is now, so the re-drawn menu (immediately,
    // not after playing out the line) leaves the option out and keeps the others.
    const after = core.MultiChatboxPrompt.getPending(player);
    assert.ok(after, 'the menu is re-drawn');
    assert.ok(after.options.includes("I've got this beer glass..."), JSON.stringify(after.options));
    assert.ok(!after.options.includes(option), 'the emptied chest drops the line from the re-drawn menu');
  } finally {
    removeNpc(emily);
  }
});

test('Climb-down on both party room staircases reaches the Old School Museum, and Leave returns', async () => {
  present();
  core.RegionManager.loadMapFiles(3037, 3383);
  core.RegionManager.loadMapFiles(3053, 3383);
  core.RegionManager.loadMapFiles(3014, 9951);
  core.RegionManager.loadMapFiles(3065, 9951);
  const player = newPlayer('stairs', new core.Location(3038, 3382, 0));
  const at = () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
  // A teleport asks the client to place the player; the test client answers at once.
  const click = async (packet) => { await send(player, packet); player.setNeedsPlacement(false); };

  await click(objectClick(24248, [3037, 3383], 3));
  assert.deepEqual(at(), [3014, 9951, 0], 'the west staircase lands beside the west passageway');
  await click(objectClick(31892, [3013, 9951]));
  assert.deepEqual(at(), [3038, 3382, 0], 'the west passageway leaves beside the west staircase');

  player.setLocation(new core.Location(3054, 3382, 0));
  await click(objectClick(24249, [3053, 3383], 3));
  assert.deepEqual(at(), [3065, 9951, 0], 'the east staircase lands beside the east passageway');
  await click(objectClick(31892, [3066, 9951]));
  assert.deepEqual(at(), [3053, 3382, 0], 'the east passageway leaves beside the east staircase');

  player.setLocation(new core.Location(3038, 3382, 0));
  await click(objectClick(24248, [3037, 3383], 2));
  assert.equal(player.getLocation().getZ(), 1, 'Climb-up still reaches the bar floor through Ladders');

  player.setLocation(new core.Location(3038, 3382, 1));
  await click(objectClick(24252, [3037, 3383], 1));
  assert.deepEqual(at(), [3038, 3382, 0], 'the top staircase goes down a floor, not to the museum');
});

test("Climb asks which way on both party room staircases, and either answer leads where its own option does", async () => {
  present();
  for (const [x, y] of [[3037, 3383], [3053, 3383], [3014, 9951], [3065, 9951]]) core.RegionManager.loadMapFiles(x, y);
  const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
  for (const [id, stairs, from, museum] of [
    [24248, [3037, 3383], [3038, 3382, 0], [3014, 9951, 0]],
    [24249, [3053, 3383], [3053, 3382, 0], [3065, 9951, 0]],
  ]) {
    const landings = {};
    for (const [option, clickType, answer] of [["Climb-up", 2], ["up", 1, 1], ["Climb-down", 3], ["down", 1, 2]]) {
      const player = newPlayer(`climb${id}${option}`, new core.Location(...from));
      await send(player, objectClick(id, stairs, clickType));
      if (answer) {
        // Live's words at other stairs: rsprox.com 9ec5d04b6f074fdba0f1d55610584e71, tick 221.
        const asked = core.MultiChatboxPrompt.getPending(player);
        assert.deepEqual([asked?.title, ...(asked?.options ?? [])],
          ["Climb up or down the stairs?", "Climb up the stairs.", "Climb down the stairs."]);
        assert.deepEqual(at(player), from, "asked first");
        await nativeChoice(player, answer);
        ticks(3);
      }
      landings[option] = at(player);
    }
    assert.deepEqual([landings["Climb-down"], landings.down], [museum, museum], `${id}: down to the museum`);
    assert.equal(landings["Climb-up"][2], 1, `${id}: up to the bar`);
    assert.deepEqual(landings.up, landings["Climb-up"]);
    // An answer that comes too late, from another tile or at 0 Hitpoints, goes nowhere.
    for (const answer of [1, 2]) {
      const late = newPlayer(`late${id}${answer}`, new core.Location(...from)), dead = newPlayer(`dead${id}${answer}`, new core.Location(...from));
      for (const player of [late, dead]) await send(player, objectClick(id, stairs));
      late.moveTo(new core.Location(from[0], from[1] - 2, 0));
      dead.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false);
      for (const player of [late, dead]) {
        assert.equal(!!core.MultiChatboxPrompt.getPending(player), player === dead, "a move ends the question");
        await nativeChoice(player, answer);
      }
      ticks(3);
      assert.deepEqual([at(late), at(dead)], [[from[0], from[1] - 2, 0], from], `${id}, answer ${answer}`);
    }
  }
});

test('a pending museum exit gives way to a later teleport and keeps its movement hold', async () => {
  present();
  core.RegionManager.loadMapFiles(3014, 9951);
  const start = new core.Location(3014, 9951, 0);
  const player = newPlayer('stairrace', start);
  const movement = player.getMovementQueue();
  // Clicking Leave right after walking there is the real case: the move is one cycle away.
  movement.lastMoveCycle = core.World.getProcessCycle() - 1;
  await player.testConnection.dispatch([objectClick(31892, [3013, 9951])]);
  player.testConnection.processTurnPackets();
  core.TaskManager.processWalkTo(player.getIndex());
  assert.equal(movement.isMovementBlocked(), true, 'the real object click scheduled the walk');
  // In that window a teleport lands on the same tile, and another system takes the hold.
  player.moveTo(start);
  movement.setBlockMovement(true);
  ticks(2);
  assert.ok(player.getLocation().equals(start), 'the teleport is not undone');
  assert.equal(movement.isMovementBlocked(), true, 'and the hold it took is not released');
  movement.setBlockMovement(false);
});

test('the museum stairs work with the Ladders plugin off', async () => {
  present();
  core.RegionManager.loadMapFiles(3037, 3383);
  core.RegionManager.loadMapFiles(3014, 9951);
  const player = newPlayer('stairsalone', new core.Location(3038, 3382, 0));
  const at = () => [player.getLocation().getX(), player.getLocation().getY()];
  const click = async (packet) => { await send(player, packet); player.setNeedsPlacement(false); };
  await click(objectClick(24248, [3037, 3383], 3));
  assert.deepEqual(at(), [3014, 9951], 'the west staircase still lands in the museum');
  await click(objectClick(31892, [3013, 9951]));
  assert.deepEqual(at(), [3038, 3382], 'and Leave still returns');
});

test('the museum stairs also work in a server without the optional Ladders plugin', () => {
  const { spawnSync } = require('node:child_process');
  const env = { ...process.env, PARTY_ROOM_TEST_SCENARIO: 'no-ladders' };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test', '--test-name-pattern=^the museum stairs work with the Ladders plugin off$', __filename], {
    cwd: process.cwd(), env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /the museum stairs work with the Ladders plugin off/, 'the isolated child must run the case');
});
