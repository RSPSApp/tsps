const assert = require('node:assert/strict'), path = require('node:path');
const {before, after, test} = require('node:test');
const root = path.resolve(__dirname, '..');
require(root + '/dist/Server').Server.installProductionPathResolver();
const {CachePipeline} = require(root + '/dist/game/cache/CachePipeline');
const {PluginManager: PM} = require(root + '/dist/plugins/PluginManager');
const {Player} = require(root + '/dist/game/entity/impl/player/Player');
const {PlayerSession} = require(root + '/dist/net/PlayerSession');
const {ClientConnection} = require(root + '/dist/net/NetworkBuilder');

// Wiki (Menagerie, Arena): use pet items on the arena; two pets attack and never kill.
// rsprox 2777 (rev 229) ticks 3172-3173: with no pet house, a pet on the arena is refused.
let core, House, MaxHouse, Data, next = 1960;
before(async () => {
  await CachePipeline.initialize(root);
  PM.loadFromDirectory(root + '/plugins');
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
  House = require(root + '/plugins/skills/construction/House.Construction');
  MaxHouse = require(root + '/plugins/skills/construction/MaxHouse.Construction');
  Data = require(root + '/plugins/skills/construction/Data.Construction');
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {}};
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('menagarena' + next); p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  const messages = [];
  t.mock.method(p.getPacketSender(), 'sendMessage', m => { messages.push(m); });
  t.after(() => {
    House.releaseHouse(p, true);
    PM.emitPlayerLogout({player: p, username: p.getUsername()});
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return {p, c, messages};
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  for (let i = 0; i < 15; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}

function arenaHouse(t, withHouse = true) {
  const f = actor(t);
  MaxHouse.maxHouse({player: f.p});
  if (!withHouse) {
    for (const room of f.p.getAttribute(Data.HOUSE_ATTRIBUTE).rooms.flat(2)) {
      for (const [key, furniture] of Object.entries(room?.furnitureByLocation ?? {})) {
        if (/_HOUSE$/.test(furniture.buildableKey)) delete room.furnitureByLocation[key];
      }
    }
  }
  House.enterHouse(f.p, false);
  const h = House.houseFor(f.p);
  const e = h.furnitureEntries().find(entry => entry.room.roomKey === 'MENAGERIE_INDOORS' && /ARENA$/.test(entry.furniture.buildableKey));
  const object = h.furnitureObjects.find(o => o.getLocation().equals(e.location) && Data.BUILDABLE_BY_KEY.get(e.furniture.buildableKey).objectIds.includes(o.getId()));
  f.p.setLocation(e.location.clone().add(-1, 0)); f.p.needsPlacement = false;
  f.messages.length = 0;
  return {...f, h, object};
}

async function use(f, name) {
  const itemId = core.CacheDefinitions.getObjId(name);
  f.p.getInventory().add(new core.Item(itemId), true);
  await send(f, {type: 'item_on_object', objectId: f.object.getId(), x: f.object.getLocation().getX(), y: f.object.getLocation().getY(), itemId, slot: f.p.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16});
  return itemId;
}

test('with no pet house, a pet used on the arena still gets the recorded refusal', async t => {
  const f = arenaHouse(t, false);
  const pet = await use(f, 'zamorakpet');
  assert.equal(f.p.getInventory().getAmount(pet), 1);
  assert.deepEqual(f.messages, ['There does not appear to be a pet house to store pets in this house.']);
});

function petSlot(name) {
  const itemId = core.CacheDefinitions.getObjId(name);
  return [...core.CacheDefinitions.getEnumValues(985)].find(([, id]) => id === itemId)[0];
}

function petHouse(f) {
  const entry = f.h.furnitureEntries().find(item => item.room.roomKey === 'MENAGERIE_INDOORS' && /HOUSE$/.test(item.furniture.buildableKey));
  const object = f.h.furnitureObjects.find(o => o.getLocation().equals(entry.location) && Data.BUILDABLE_BY_KEY.get(entry.furniture.buildableKey).objectIds.includes(o.getId()));
  return object;
}

test('two pets used on the arena fight, stay alive, and show on the pet house list', async t => {
  const f = arenaHouse(t);
  const kraken = await use(f, 'krakenpet');
  const supreme = await use(f, 'supremepet');
  assert.equal(f.p.getInventory().getAmount(kraken), 0);
  assert.equal(f.p.getInventory().getAmount(supreme), 0);
  assert.deepEqual((f.p.getAttribute('construction:menagerie') ?? []).slice().sort((a, b) => a - b), [petSlot('krakenpet'), petSlot('supremepet')].sort((a, b) => a - b));
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_menagerie_krakenpet')), 1);
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_menagerie_supremepet')), 1);
  const fighters = f.h.getNpcs().filter(n => n.isRegistered());
  assert.equal(fighters.length, 2);
  const ids = new Set(fighters.map(n => n.getId()));
  assert.ok(ids.has(core.CacheDefinitions.getNpcId('poh_kraken_pet')));
  assert.ok(ids.has(core.CacheDefinitions.getNpcId('poh_supreme_pet')));
  const mats = f.h.furnitureObjects.filter(object => object.getId() === core.CacheDefinitions.getLocId('poh_menagerie_combatring_mat'))
    .map(object => `${object.getLocation().getX()},${object.getLocation().getY()}`).sort();
  assert.equal(mats.length, 2, 'the arena draws two mats');
  assert.deepEqual(fighters.map(npc => `${npc.getLocation().getX()},${npc.getLocation().getY()}`).sort(), mats,
    'each pet stands on an arena mat, inside the ring');
  for (let i = 0; i < 8; i++) core.TaskManager.process();
  const [left, right] = f.h.getNpcs().filter(n => n.isRegistered());
  assert.equal(left.isRegistered(), true);
  assert.equal(right.isRegistered(), true);
  assert.ok(left.getHitpoints() > 0 && right.getHitpoints() > 0);
  assert.equal(left.getInteractingMobile()?.getIndex(), right.getIndex());
  assert.equal(right.getInteractingMobile()?.getIndex(), left.getIndex());
  const spoken = [left.getForcedChat(), right.getForcedChat()].filter(Boolean);
  assert.ok(spoken.length >= 1, 'arena pets speak overhead lines');
  const supremeNpc = fighters.find(npc => npc.getId() === core.CacheDefinitions.getNpcId('poh_supreme_pet'));
  assert.equal(supremeNpc.getAnimation()?.getId(), 2855);
  assert.ok(['Grrrr!', 'Skrrr!', 'Kssss!', 'Hissss!', '*slap*'].includes(supremeNpc.getForcedChat()));
});

test('arena pets speak the Wiki overhead lines for their house form', async t => {
  const f = arenaHouse(t);
  // 0.3 picks index 0 of a 3-line set and index 1 of a 4- or 5-line set.
  t.mock.method(Math, 'random', () => 0.3);
  await use(f, 'hell_pet');
  await use(f, 'bloodhound_pet');
  const spoken = Object.fromEntries(f.h.getNpcs().filter(n => n.isRegistered())
    .map(npc => [core.CacheDefinitions.getNpc(npc.getId()).name, npc.getForcedChat()]));
  assert.equal(spoken.Hellpuppy, 'Rawr');
  assert.equal(spoken.Bloodhound, 'Interesting!');

  const smoke = arenaHouse(t);
  t.mock.method(Math, 'random', () => 0.3);
  await use(smoke, 'smokepet');
  await use(smoke, 'krakenpet');
  const smokeSpoken = Object.fromEntries(smoke.h.getNpcs().filter(n => n.isRegistered())
    .map(npc => [npc.getId(), npc.getForcedChat()]));
  assert.equal(smokeSpoken[core.CacheDefinitions.getNpcId('poh_smoke_pet')], 'Skrrr!');
  assert.equal(smokeSpoken[core.CacheDefinitions.getNpcId('poh_kraken_pet')], 'Glug glug glug!');

  const regular = arenaHouse(t);
  t.mock.method(Math, 'random', () => 0.3);
  await use(regular, 'smokepet_old');
  await use(regular, 'krakenpet');
  const regularDevil = regular.h.getNpcs().find(npc => npc.getId() === core.CacheDefinitions.getNpcId('poh_smoke_pet_old'));
  assert.equal(regularDevil.getForcedChat(), 'Grrr!');
});

test('a pet used on a mat stands on that mat, and roaming off refuses the arena', async t => {
  const f = arenaHouse(t);
  const mats = f.h.furnitureObjects.filter(object => object.getId() === core.CacheDefinitions.getLocId('poh_menagerie_combatring_mat'))
    .sort((left, right) => left.getLocation().getY() - right.getLocation().getY());
  assert.equal(mats.length, 2);
  const north = mats[1];
  f.object = north;
  // The ring walls close the east and west sides of a mat, so the click is made from the other mat.
  f.p.setLocation(mats[0].getLocation().clone()); f.p.needsPlacement = false;
  await use(f, 'supremepet');
  const [pet] = f.h.getNpcs().filter(n => n.isRegistered());
  assert.equal(pet.getLocation().getX(), north.getLocation().getX());
  assert.equal(pet.getLocation().getY(), north.getLocation().getY());

  f.p.setAttribute('construction:menagerie-closed', true);
  const kraken = core.CacheDefinitions.getObjId('krakenpet');
  f.p.getInventory().add(new core.Item(kraken), true);
  f.messages.length = 0;
  await send(f, {type: 'item_on_object', objectId: mats[0].getId(), x: mats[0].getLocation().getX(), y: mats[0].getLocation().getY(), itemId: kraken, slot: f.p.getInventory().getSlotForItemId(kraken), widgetId: 149 << 16});
  assert.equal(f.p.getInventory().getAmount(kraken), 1);
  assert.deepEqual(f.messages, ["You can't spawn pets unless they're permitted to roam the house."]);
});

test('arena pets come back on the mats when the house is loaded again', async t => {
  const f = arenaHouse(t);
  await use(f, 'krakenpet');
  await use(f, 'supremepet');
  assert.deepEqual((f.p.getAttribute('construction:menagerie') ?? []).slice().sort((a, b) => a - b), [petSlot('krakenpet'), petSlot('supremepet')].sort((a, b) => a - b));
  House.releaseHouse(f.p, true);
  assert.equal(House.enterHouse(f.p, false), true);
  const house = House.houseFor(f.p);
  const fighters = house.getNpcs().filter(n => n.isRegistered());
  assert.equal(fighters.length, 2, 'arena pets return on the mats and do not also roam');
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_menagerie_krakenpet')), 1);
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_menagerie_supremepet')), 1);
  const mats = house.furnitureObjects.filter(object => object.getId() === core.CacheDefinitions.getLocId('poh_menagerie_combatring_mat'))
    .map(object => `${object.getLocation().getX()},${object.getLocation().getY()}`).sort();
  assert.deepEqual(fighters.map(npc => `${npc.getLocation().getX()},${npc.getLocation().getY()}`).sort(), mats);
  assert.deepEqual(f.p.getAttribute('construction:menagerie-arena').slice().sort(), [core.CacheDefinitions.getObjId('krakenpet'), core.CacheDefinitions.getObjId('supremepet')].sort());
});

test('taking a stored cat leaves a second cat of the same type on its arena mat', async t => {
  const f = arenaHouse(t);
  const cat = await use(f, 'growncatobject_black');
  assert.equal(cat, 1564);
  const houseObject = petHouse(f);
  f.p.setLocation(houseObject.getLocation().clone().add(-1, 0)); f.p.needsPlacement = false;
  f.object = houseObject;
  f.p.getInventory().add(new core.Item(cat), true);
  await send(f, {type: 'item_on_object', objectId: houseObject.getId(), x: houseObject.getLocation().getX(), y: houseObject.getLocation().getY(), itemId: cat, slot: f.p.getInventory().getSlotForItemId(cat), widgetId: 149 << 16});
  const enumSize = Math.max(...core.CacheDefinitions.getEnumValues(985).keys()) + 1;
  assert.deepEqual(f.p.getAttribute('construction:menagerie-extras').slice(0, 2), [cat, cat]);
  assert.deepEqual(f.p.getAttribute('construction:menagerie-arena'), [cat]);
  const mats = () => f.h.furnitureObjects.filter(object => object.getId() === core.CacheDefinitions.getLocId('poh_menagerie_combatring_mat'))
    .map(object => `${object.getLocation().getX()},${object.getLocation().getY()}`);
  const cats = () => f.h.getNpcs().filter(n => n.isRegistered() && n.getId() === core.CacheDefinitions.getNpcId('poh_growncat_black'));
  assert.equal(cats().length, 2);
  assert.equal(cats().filter(npc => mats().includes(`${npc.getLocation().getX()},${npc.getLocation().getY()}`)).length, 1);
  await send(f, {type: 'object_option', id: houseObject.getId(), x: houseObject.getLocation().getX(), y: houseObject.getLocation().getY(), action: 'View'});
  await send(f, {type: 'widget_action', widgetId: (211 << 16) | 7, groupId: 211, childId: 7, slot: enumSize + 1, buttonNum: 1});
  assert.equal(f.p.getInventory().getAmount(cat), 1);
  assert.deepEqual(f.p.getAttribute('construction:menagerie-extras').slice(0, 2), [cat, null]);
  assert.deepEqual(f.p.getAttribute('construction:menagerie-arena'), [cat], 'the arena cat stays on its mat');
  assert.equal(cats().filter(npc => mats().includes(`${npc.getLocation().getX()},${npc.getLocation().getY()}`)).length, 1);
  assert.equal(cats().length, 1, 'the withdrawn cat does not keep roaming');
  // Reusing the emptied extra slot must not move the arena cat onto the roaming list.
  f.p.getInventory().add(new core.Item(cat), true);
  await send(f, {type: 'item_on_object', objectId: houseObject.getId(), x: houseObject.getLocation().getX(), y: houseObject.getLocation().getY(), itemId: cat, slot: f.p.getInventory().getSlotForItemId(cat), widgetId: 149 << 16});
  assert.deepEqual(f.p.getAttribute('construction:menagerie-extras').slice(0, 2), [cat, cat]);
  assert.equal(cats().filter(npc => mats().includes(`${npc.getLocation().getX()},${npc.getLocation().getY()}`)).length, 1);
  assert.equal(cats().length, 2);
  House.releaseHouse(f.p, true);
  assert.equal(House.enterHouse(f.p, false), true);
  f.h = House.houseFor(f.p);
  assert.deepEqual(f.p.getAttribute('construction:menagerie-arena'), [cat]);
  assert.equal(cats().filter(npc => mats().includes(`${npc.getLocation().getX()},${npc.getLocation().getY()}`)).length, 1);
  assert.equal(cats().length, 2, 'reload keeps the arena cat on its mat and the other cat roaming');
  const houseObjectAgain = petHouse(f);
  f.p.setLocation(houseObjectAgain.getLocation().clone().add(-1, 0)); f.p.needsPlacement = false;
  await send(f, {type: 'object_option', id: houseObjectAgain.getId(), x: houseObjectAgain.getLocation().getX(), y: houseObjectAgain.getLocation().getY(), action: 'View'});
  await send(f, {type: 'widget_action', widgetId: (211 << 16) | 7, groupId: 211, childId: 7, slot: enumSize, buttonNum: 1});
  assert.equal(f.p.getInventory().getAmount(cat), 2);
  assert.deepEqual(f.p.getAttribute('construction:menagerie-arena') ?? [], []);
  assert.deepEqual(f.p.getAttribute('construction:menagerie-extras').slice(0, 2), [null, cat]);
  assert.equal(cats().filter(npc => mats().includes(`${npc.getLocation().getX()},${npc.getLocation().getY()}`)).length, 0);
  assert.equal(cats().length, 1, 'the cat that was only stored keeps roaming');
});

test('an arena pet stays on the pet house View list and a list click takes it back', async t => {
  const f = arenaHouse(t);
  const pet = await use(f, 'zamorakpet');
  // 2779 ticks 407-408 and 429-431: placing K'ril sets poh_menagerie_zamorakpet, varbit 4362.
  assert.equal(f.p.getPacketSender().getVarbit(4362), 1);
  const houseObject = petHouse(f);
  f.p.setLocation(houseObject.getLocation().clone().add(-1, 0)); f.p.needsPlacement = false;
  await send(f, {type: 'object_option', id: houseObject.getId(), x: houseObject.getLocation().getX(), y: houseObject.getLocation().getY(), action: 'View'});
  assert.equal(f.p.getInterfaceId(), 211);
  await send(f, {type: 'widget_action', widgetId: (211 << 16) | 7, groupId: 211, childId: 7, slot: petSlot('zamorakpet'), buttonNum: 1});
  assert.equal(f.p.getInventory().getAmount(pet), 1);
  assert.equal(f.p.getPacketSender().getVarbit(4362), 0);
  assert.deepEqual(f.p.getAttribute('construction:menagerie-arena') ?? [], []);
  assert.equal(f.h.getNpcs().filter(n => n.isRegistered()).length, 0);
});
