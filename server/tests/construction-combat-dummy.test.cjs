// Combat room dummies (docs/construction.md, "Combat room"). rsprox.net recs 2765 and 2767
// (rev 229): Attach puts the dummy NPC up with "You attach the sand bag."; while it is up, the
// NPC's Upgrade (op4) says "You should detach the sand bag first." and its Remove (op5) "You must
// detach the sand bag before you can remove this.", both on the click tick; Detach puts the loc back.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');

const POSITION = { plane: 1, x: 4, y: 6 };
let core, House, Instance, Data, C;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi(); core.RegionManager.init(); core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  House = require('../plugins/skills/construction/House.Construction');
  Instance = require('../plugins/skills/construction/Instance.Construction');
  Data = require('../plugins/skills/construction/Data.Construction');
});
after(() => PM.emitServerShutdown({}));

let index = 0;
function newPlayer() {
  const ch = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(ch)), conn = new ClientConnection(ch); conn.player = p;
  p.setUsername(`dummy${++index}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  return { p, conn };
}

function owner(t, buildableKey, buildingMode = false) {
  const { p, conn } = newPlayer();
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  save.rooms[POSITION.plane][POSITION.x][POSITION.y] = { roomKey: 'COMBAT_ROOM', rotation: 0, furniture: { COMBAT_DUMMY: buildableKey } };
  p.setAttribute('construction:house', save);
  assert.equal(core.World.getPlayers().add(p), true);
  let house;
  t.after(() => {
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally { House.releaseHouse(p, true); core.World.getPlayers().remove(p); core.TaskManager.cancelTasks(p); if (house) core.TaskManager.cancelTasks(house); }
  });
  assert.equal(House.enterHouse(p, buildingMode), true);
  house = House.houseFor(p); assert.equal(house.buildingMode, buildingMode);
  const messages = [];
  const message = p.sendMessage.bind(p);
  t.mock.method(p, 'sendMessage', text => { messages.push(String(text)); return message(text); });
  const dummyLoc = Data.BUILDABLE_BY_KEY.get(buildableKey).objectIds[0];
  const object = house.furnitureObjects.find(entry => entry.getId() === dummyLoc);
  assert.ok(object, `the combat room draws ${buildableKey}`);
  const tile = { x: object.getLocation().getX(), y: object.getLocation().getY() };
  p.moveTo(new core.Location(tile.x + 1, tile.y, POSITION.plane)); p.setNeedsPlacement(false);
  return { p, conn, house, messages, tile, dummyLoc };
}

function turn(f) {
  f.p.resetUpdating(); core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
  core.TaskManager.process(); f.conn.processTurnPackets();
  const q = f.p.getMovementQueue(); q.beginCycle(); q.processEntityPursuit(); if (q.hasPendingWork()) q.process();
  core.TaskManager.processWalkTo(f.p.getIndex());
}

async function act(f, packet, until) {
  await f.conn.dispatch([packet]);
  for (let i = 0; i < 10 && !until(); i++) turn(f);
}

function dummyNpc(f, npcId) {
  return f.house.npcs?.find?.(npc => npc.getId() === npcId)
    ?? [...core.World.getNpcs()].find(npc => npc && npc.getId() === npcId && npc.getLocation().getX() === f.tile.x && npc.getLocation().getY() === f.tile.y);
}

for (const [buildableKey, npcName] of [['COMBAT_DUMMY', 'poh_combat_dummy_npc'], ['UNDEAD_COMBAT_DUMMY', 'poh_combat_dummy_undeadslayer_npc']]) {
  test(`${buildableKey}: the attached NPC's Upgrade and Remove refuse until it is detached`, async t => {
    const f = owner(t, buildableKey);
    const object = f.house.furnitureObjects.find(entry => entry.getId() === f.dummyLoc);
    const npcId = C.getNpcId(npcName);
    await act(f, { type: 'object_option', id: f.dummyLoc, x: f.tile.x, y: f.tile.y, action: 'Attach' }, () => f.messages.length > 0);
    assert.deepEqual(f.messages, ['You attach the sand bag.']);
    const npc = dummyNpc(f, npcId);
    assert.ok(npc, `${npcName} stands in for the loc`);
    assert.equal(object.getFace(), 2);
    assert.equal(npc.getFace().getDirection(), core.Direction.NORTH);
    // An Attach already queued against the old object must not create another dummy.
    const spawn = t.mock.method(PM, 'spawnNpc');
    PM.emitObjectInteraction({ player: f.p, object, objectId: f.dummyLoc, location: object.getLocation(),
      clickType: object.getDefinition().getInteractions().indexOf('Attach') + 1 }, 'Construction');
    assert.equal(spawn.mock.callCount(), 0);
    const options = core.CacheDefinitions.getNpc(npcId).options ?? core.CacheDefinitions.getNpc(npcId).actions;
    assert.equal(options?.[3], 'Upgrade'); assert.equal(options?.[4], 'Remove');

    f.messages.length = 0;
    await act(f, { type: 'npc_option', index: npc.getIndex(), clickType: 4 }, () => f.messages.length > 0);
    assert.deepEqual(f.messages, ['You should detach the sand bag first.']);
    f.messages.length = 0;
    await act(f, { type: 'npc_option', index: npc.getIndex(), clickType: 5 }, () => f.messages.length > 0);
    assert.deepEqual(f.messages, ['You must detach the sand bag before you can remove this.']);
    assert.ok(npc.isRegistered(), 'the dummy stays up');
    assert.ok(f.house.getFurnitureAt({ x: f.tile.x, y: f.tile.y, z: POSITION.plane }, f.dummyLoc, 10), 'the dummy is still built');

    f.messages.length = 0;
    await act(f, { type: 'npc_option', index: npc.getIndex(), clickType: 3 }, () => f.messages.length > 0);
    assert.deepEqual(f.messages, ['You detach the sand bag.']);
    assert.equal(npc.isRegistered(), false);
  });
}

/** What the client was sent of the dummy menus: [script, ...args], and poh_dummy_current's values. */
function watch(t, p) {
  const sender = p.getPacketSender(), sent = { scripts: [], current: [] }, varbitId = C.getVarbitId('poh_dummy_current');
  const script = sender.sendClientScript.bind(sender), varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, 'sendClientScript', (...args) => { sent.scripts.push(args); return script(...args); });
  t.mock.method(sender, 'sendVarbit', (id, value) => { if (id === varbitId) sent.current.push(value); return varbit(id, value); });
  return sent;
}

function pick(player, slot) {
  const event = { player, groupId: 187, childId: 3, slot, action: slot, buttonId: (187 << 16) | 3, handled: false };
  PM.emitInterfaceActionClick(event);
  assert.equal(event.handled, true);
}

const locAt = f => f.house.furnitureObjects.find(o => o.getLocation().getX() === f.tile.x && o.getLocation().getY() === f.tile.y && o.getType() === 10)?.getId();

// rsprox 229/2767 tick 665: the three rows of the build list, and the third built over the undead dummy for 300 experience (tick 670).
test('the undead dummy upgrades to the ornate one', async t => {
  const f = owner(t, 'UNDEAD_COMBAT_DUMMY', true), sent = watch(t, f.p), Skill = core.Skill.CONSTRUCTION;
  f.p.getSkillManager().setCurrentLevel(Skill, 99); f.p.getSkillManager().setMaxLevel(Skill, 99);
  const rows = () => sent.scripts.filter(([id]) => id === 1404).map(([, n, row, level, text, can]) => [n, row, level, text, can]);
  const items = core.ItemIdentifiers;
  for (const id of [items.HAMMER, items.SAW, items.GOLD_LEAF_2]) f.p.getInventory().adds(id, 1);
  await act(f, { type: 'object_option', id: f.dummyLoc, x: f.tile.x, y: f.tile.y, action: 'Upgrade' }, () => rows().length > 0);
  assert.deepEqual(rows(), [
    [1, 5641, 48, 'Combat dummy|Teak plank: 5<br>Bolt of cloth: 4<br>Bucket of sand: 5<br>', 0],
    [2, 5642, 53, 'Undead combat dummy|Black mask: 1<br>Bucket of slime: 4<br><br>', 0],
    [3, 5643, 58, 'Ornate undead combat dummy|Gold leaf: 1<br><br><br>', 1],
  ]);
  const before = f.p.getSkillManager().getExperience(Skill);
  const event = { player: f.p, groupId: 458, childId: 2, slot: 3, action: 3, buttonId: (458 << 16) | 2, handled: false };
  PM.emitInterfaceActionClick(event);
  for (let i = 0; i < 10 && locAt(f) !== 9355; i++) turn(f);
  assert.equal(locAt(f), 9355);
  assert.equal(f.p.getInventory().getAmount(items.GOLD_LEAF_2), 0);
  assert.ok(f.p.getSkillManager().getExperience(Skill) > before);
  assert.equal(Data.BUILDABLE_BY_KEY.get('ORNATE_UNDEAD_COMBAT_DUMMY').experience, 300);
});

// rsprox 229/2767 ticks 693, 1658, 2094, 2126, 2196: the menu, the refusal, the unlock, the cost gone, the swap with the sand bag on.
test('the ornate dummy swaps kind, a cost is paid once, and the attached NPC changes with it', async t => {
  const f = owner(t, 'ORNATE_UNDEAD_COMBAT_DUMMY'), sent = watch(t, f.p), items = core.ItemIdentifiers;
  const menu = () => sent.scripts.filter(([id]) => id === 217);
  const kalphite = 'Ornate Kalphite combat dummy', cost = '<br><col=800000>Cost: 10 x Ensouled kalphite head to unlock</str></col>';
  const loc = name => C.getLocId(`poh_combat_dummy_upgraded_1${name}`);
  const swapLoc = async () => {
    const seen = menu().length;
    await act(f, { type: 'object_option', id: locAt(f), x: f.tile.x, y: f.tile.y, action: 'Swap' }, () => menu().length > seen);
    assert.equal(menu().length, seen + 1);
    return menu().at(-1);
  };
  assert.equal(locAt(f), loc('_undead'));
  const first = await swapLoc();
  assert.equal(first[2], 'Pick a dummy');
  assert.deepEqual(first[3].split('|'), ['Ornate undead combat dummy', 'Ornate combat dummy',
    'Ornate wilderness combat dummy<br><col=800000>Cost: 500 x Revenant ether to unlock</str></col>', kalphite + cost,
    'Ornate Kurask combat dummy<br><col=800000>Cost: 1 x Kurask head or 1 x Stuffed kurask head to unlock</str></col>',
    'Ornate Vampyre combat dummy<br><col=800000>Cost: 20 x Vampyre dust to unlock</str></col>',
    "Ornate dragon combat dummy<br><col=800000>Cost: 1 x Vorkath's head or 1 x Vorkath's stuffed head to unlock</str></col>"]);

  f.p.getInventory().adds(items.ENSOULED_KALPHITE_HEAD_2, 9);
  pick(f.p, 3);
  assert.deepEqual(f.messages, ['You will need 10 x Ensouled kalphite head to unlock: Ornate Kalphite combat dummy.']);
  assert.equal(f.p.getInventory().getAmount(items.ENSOULED_KALPHITE_HEAD_2), 9);
  assert.equal(locAt(f), loc('_undead'));

  f.p.getInventory().adds(items.ENSOULED_KALPHITE_HEAD_2, 2);
  await swapLoc(); pick(f.p, 3);
  assert.equal(f.p.getInventory().getAmount(items.ENSOULED_KALPHITE_HEAD_2), 1);
  assert.equal(locAt(f), loc('_kq'));
  assert.deepEqual(sent.current, [3]);

  assert.equal((await swapLoc())[3].split('|')[3], kalphite, 'no cost once it is unlocked');
  pick(f.p, 1);
  assert.equal(locAt(f), loc(''));
  f.messages.length = 0;
  await act(f, { type: 'object_option', id: loc(''), x: f.tile.x, y: f.tile.y, action: 'Attach' }, () => f.messages.length > 0);
  const npc = dummyNpc(f, C.getNpcId('poh_combat_dummy_upgraded_npc'));
  assert.ok(npc, 'its own NPC stands in for it');
  assert.deepEqual([npc.getHitpoints(), npc.getMaxHitpoints()], [1000, 1000], 'the cache gives this one no hitpoints');
  const seen = menu().length;
  await act(f, { type: 'npc_option', index: npc.getIndex(), clickType: 4 }, () => menu().length > seen);
  pick(f.p, 3);
  assert.equal(npc.getId(), C.getNpcId('poh_combat_dummy_upgraded_kq_npc'));
  assert.equal(locAt(f), undefined, 'the loc stays away while the NPC stands in for it');
  assert.equal(f.p.getInventory().getAmount(items.ENSOULED_KALPHITE_HEAD_2), 1, 'nothing more is taken');
  await act(f, { type: 'npc_option', index: npc.getIndex(), clickType: 3 }, () => !npc.isRegistered());
  assert.equal(locAt(f), loc('_kq'));
  const saved = JSON.parse(JSON.stringify(f.p.getAttribute('construction:house')));
  assert.deepEqual(saved.ornateDummy, { current: 3, unlocked: [3] });
});

test("a guest attaches, hits and detaches the owner's dummy, but can't swap it", async t => {
  const f = owner(t, 'ORNATE_UNDEAD_COMBAT_DUMMY'), { p, conn } = newPlayer();
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => {
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally { House.releaseHouse(p, true); core.World.getPlayers().remove(p); core.TaskManager.cancelTasks(p); }
  });
  House.visitHouse(p, f.p.getUsername(), 6);
  assert.ok(House.houseFor(p) === f.house);
  p.moveTo(new core.Location(f.tile.x + 1, f.tile.y, POSITION.plane)); p.setNeedsPlacement(false);
  const messages = [], guest = { ...f, p, conn }, sent = watch(t, p);
  t.mock.method(p, 'sendMessage', text => { messages.push(String(text)); });
  await act(guest, { type: 'object_option', id: f.dummyLoc, x: f.tile.x, y: f.tile.y, action: 'Swap' }, () => messages.length > 0);
  assert.deepEqual(messages, ['Only the owner of the house can swap the combat dummy.']);
  assert.equal(sent.scripts.some(([id]) => id === 217), false);
  messages.length = 0;
  await act(guest, { type: 'object_option', id: f.dummyLoc, x: f.tile.x, y: f.tile.y, action: 'Attach' }, () => messages.length > 0);
  assert.deepEqual(messages, ['You attach the sand bag.']);
  const npc = dummyNpc(f, C.getNpcId('poh_combat_dummy_upgraded_undeadslayer_npc'));
  assert.ok(npc);
  await act(guest, { type: 'npc_option', index: npc.getIndex(), clickType: 2 }, () => p.getCombat().getTarget() === npc);
  assert.ok(p.getCombat().getTarget() === npc, 'the guest fights it');
  p.getCombat().reset();
  messages.length = 0;
  await act(guest, { type: 'npc_option', index: npc.getIndex(), clickType: 3 }, () => messages.length > 0);
  assert.deepEqual(messages, ['You detach the sand bag.']);
  assert.equal(npc.isRegistered(), false);
});
