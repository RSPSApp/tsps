const assert = require('node:assert/strict'), path = require('node:path');
const {before, after, test} = require('node:test');
const root = path.resolve(__dirname, '..');
require(root + '/dist/Server').Server.installProductionPathResolver();
const {CachePipeline} = require(root + '/dist/game/cache/CachePipeline');
const {PluginManager: PM} = require(root + '/dist/plugins/PluginManager');
const {Player} = require(root + '/dist/game/entity/impl/player/Player');
const {PlayerSession} = require(root + '/dist/net/PlayerSession');
const {ClientConnection} = require(root + '/dist/net/NetworkBuilder');

// Roaming POH pets must spawn the cache house NPC (isFollower false). Follower NPCs lose
// every menu option on a client whose follower index is not that NPC.
let core, House, MaxHouse, Data, next = 1920;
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
  p.setIndex(next++); p.setUsername('menaghouse' + next); p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => {
    House.releaseHouse(p, true);
    PM.emitPlayerLogout({player: p, username: p.getUsername()});
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return {p, c};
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

async function storeOnHouse(t, objName, prepare = () => {}) {
  const f = actor(t);
  prepare(f.p);
  MaxHouse.maxHouse({player: f.p});
  House.enterHouse(f.p, false);
  const h = House.houseFor(f.p);
  const e = h.furnitureEntries().find(entry => entry.room.roomKey === 'MENAGERIE_INDOORS' && /HOUSE$/.test(entry.furniture.buildableKey));
  const id = Data.BUILDABLE_BY_KEY.get(e.furniture.buildableKey).objectIds[0];
  const object = h.furnitureObjects.find(o => o.getId() === id && o.getLocation().equals(e.location));
  f.p.setLocation(e.location.clone().add(-1, 0)); f.p.needsPlacement = false;
  const itemId = core.CacheDefinitions.getObjId(objName);
  f.p.getInventory().add(new core.Item(itemId), true);
  await send(f, {type: 'item_on_object', objectId: id, x: e.location.getX(), y: e.location.getY(), itemId, slot: f.p.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16});
  return {...f, h, itemId, object};
}

test('Lil\' Zik stored in the pet house roams as poh_verzik_pet, not the follower', async t => {
  const f = await storeOnHouse(t, 'verzikpet');
  assert.equal(f.p.getInventory().getAmount(f.itemId), 0);
  const roaming = f.h.getNpcs().filter(n => n.isRegistered());
  assert.equal(roaming.length, 1);
  const houseId = core.CacheDefinitions.getNpcId('poh_verzik_pet');
  const followerId = core.CacheDefinitions.getNpcId('verzik_pet');
  assert.equal(roaming[0].getId(), houseId);
  assert.notEqual(roaming[0].getId(), followerId);
  const def = core.CacheDefinitions.getNpc(houseId);
  assert.equal(def.isFollower, false);
  assert.ok(def.actions.includes('Talk-to'));
  assert.ok(def.actions.includes('Pick-up'));
  assert.equal(core.CacheDefinitions.getNpc(followerId).isFollower, true);
  assert.equal(roaming[0].getMovementCoordinator().getRadius(), 6);
  const room = f.h.getRoom(f.h.getRoomPositionAt(roaming[0].getLocation()));
  assert.ok(room && (room.roomKey === 'MENAGERIE_INDOORS' || room.roomKey === 'MENAGERIE_OUTDOORS'), 'the pet starts in a menagerie room');
});

test('every unique menagerie pet definition names a non-follower house NPC', () => {
  const request = {pets: []};
  PM.emitCustomEvent('pets:definitions', request);
  const missing = [];
  for (const [, itemId] of core.CacheDefinitions.getEnumValues(985)) {
    // Every form, not only the first: Metamorphosis puts the others in the house too.
    for (const pet of request.pets.filter(row => row.itemId === itemId || row.familyItemId === itemId)) {
      const npcId = pet.houseNpcId ?? pet.petId;
      const def = core.CacheDefinitions.getNpc(npcId);
      if (!def || def.isFollower) missing.push({itemId, npcId, follower: def?.isFollower, name: def?.name});
    }
  }
  assert.deepEqual(missing, []);
});

/** The follower dropped, changed by its own Metamorphosis as often as asked, and picked up again. */
async function changeForm(t, f, objName, times) {
  const itemId = core.CacheDefinitions.getObjId(objName), inventory = f.p.getInventory();
  await send(f, {type: 'inventory_action', itemId, slot: inventory.getSlotForItemId(itemId), widgetId: 149 << 16, option: 'Drop', optionIndex: 5});
  const follower = f.p.getAttribute('pets:current');
  assert.ok(follower, objName + ' is out');
  for (let i = 0; i < times; i++) await pick(f, follower, 'Metamorphosis');
  await pick(f, follower, 'Pick-up');
  assert.equal(inventory.getAmount(itemId), 1);
}

async function pick(f, npc, option) {
  f.p.getPacketSender().sendInterfaceRemoval();
  npc.setLocation(f.p.getLocation().clone().add(1, 0));
  const clickType = npc.getDefinition().getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, option);
  await send(f, {type: 'npc_option', index: npc.getIndex(), clickType});
}

// Metamorphosis keeps the item for these: the house shows the form the player left the pet in.
for (const [objName, changes, house] of [
  ['venenatis_pet', 0, 'poh_venenatis_pet'], ['venenatis_pet', 1, 'poh_venenatis_pet_legacy'],
  ['jad_pet', 0, 'poh_jadpet'], ['molepet', 0, 'poh_mole_pet'],
  ['kqpet_walking', 0, 'poh_kq_pet_walking'], ['kqpet_walking', 1, 'poh_kq_pet_flying'],
  ['vetion_pet', 0, 'poh_vetion_pet'], ['vetion_pet', 1, 'poh_vetion_pet_2'],
  ['corepet', 0, 'poh_corepet'], ['corepet', 1, 'poh_corppet'],
]) {
  test(`${objName} after ${changes} Metamorphosis roams as ${house} and Pick-up gives it back`, async t => {
    const f = await storeOnHouse(t, objName), inventory = f.p.getInventory();
    if (changes) {
      // Take it back, change it in the house as anywhere else, and store it again.
      await pick(f, f.h.getNpcs().find(n => n.isRegistered()), 'Pick-up');
      await changeForm(t, f, objName, changes);
      await send(f, {type: 'item_on_object', objectId: f.object.getId(), x: f.object.getLocation().getX(),
        y: f.object.getLocation().getY(), itemId: f.itemId, slot: inventory.getSlotForItemId(f.itemId), widgetId: 149 << 16});
    }
    assert.equal(inventory.getAmount(f.itemId), 0);
    const roaming = f.h.getNpcs().filter(n => n.isRegistered());
    assert.deepEqual(roaming.map(n => core.CacheDefinitions.getNpcNames().get(n.getId())), [house]);
    await pick(f, roaming[0], 'Pick-up');
    assert.equal(inventory.getAmount(f.itemId), 1);
    assert.equal(roaming[0].isRegistered(), false);
  });
}

// The list's icon is the enum entry of the pet's list varbit (cache script 642), and a form that keeps the
// item has one of its own.
for (const [objName, form, icon] of [
  ['molepet', 'mole_pet', 'molepet'], ['molepet', 'mole_pet_naked', 'molepet_naked'],
  ['kqpet_walking', 'kq_pet_flying', 'kqpet_flying'], ['kqpet_walking', 'kq_pet_walking', 'kqpet_walking'],
  ['corepet', 'corp_pet', 'corppet'], ['venenatis_pet', 'venenatispet_legacy', 'venenatis_pet_legacy'],
  ['callisto_pet', 'callistopet_legacy', 'callisto_pet_legacy'],
  ['vetion_pet', 'vetionpet', 'vetion_pet'], ['vetion_pet', 'vetionpet_2', 'vetion_pet2'],
  ['jad_pet', 'jadpet_inferno', 'jad_pet_inferno'], ['infernopet', 'zuk_pet', 'infernopet_zuk'],
  ['skillpetfish', 'skillpet_fish_tempoross', 'skillpetfish_tempoross'],
  ['sarachnispet', 'sarachnispet_orange', 'sarachnispet_orange'], ['sarachnispet', 'sarachnispet_blue', 'sarachnispet_blue'],
  ['nightmarepet', 'nightmare_pet_parasite', 'nightmarepet_parasite'],
  ...['elidinis', 'akkha', 'baba', 'kephri', 'zebak', 'tumeken_destroyed', 'elidinis_destroyed']
    .map(name => ['wardenpet_tumeken', `warden_pet_${name}`, `wardenpet_${name}`]),
  ['muspahpet', 'muspah_pet_melee', 'muspahpet_melee'], ['muspahpet', 'muspah_pet_shielded', 'muspahpet_shielded'],
  ['araxxorpet', 'araxxor_pet_cute', 'araxxorpet_cute'], ['rtbrandapet', 'rteldric_pet', 'rteldricpet'],
  ['gryphonbosspet', 'gryphonboss_pet_adult', 'gryphonbosspet_adult'],
]) {
  test(`a stored ${form} shows the ${icon} icon in the pet list, and its row gives the pet back`, async t => {
    const cache = core.CacheDefinitions, itemId = cache.getObjId(objName), varbits = new Map();
    const f = await storeOnHouse(t, objName, player => {
      const request = {pets: []};
      PM.emitCustomEvent('pets:definitions', request);
      const petId = cache.getNpcId(form), pet = request.pets.find(row => row.petId === petId);
      assert.ok(pet, form);
      // The choice as Metamorphosis saves it, under the key of the pet's family.
      const skill = pet.skill?.getName?.() ?? pet.skill?.name ?? core.Skill?.[pet.skill];
      const family = pet.skill != null ? `skill:${skill.toLowerCase()}` : `item:${itemId}`;
      player.setAttribute('pets:variant', {[family]: petId});
      const sender = player.getPacketSender(), send = sender.sendVarbit.bind(sender);
      t.mock.method(sender, 'sendVarbit', (id, value) => { varbits.set(id, value); return send(id, value); });
    });
    const [slot] = [...cache.getEnumValues(985)].find(([, id]) => id === itemId);
    const icons = cache.getEnumValues(cache.getItem(itemId).params.get(446));
    const varbit = require(root + '/plugins/skills/construction/PetForms.Construction').varbitForEnum(cache.getItem(itemId).params.get(446));
    assert.equal(cache.getObjNames().get([...icons][varbits.get(varbit)]?.[1]), icon);
    await send(f, {type: 'object_option', id: f.object.getId(), x: f.object.getLocation().getX(), y: f.object.getLocation().getY(), action: 'View'});
    await send(f, {type: 'widget_action', widgetId: (211 << 16) | 7, groupId: 211, childId: 7, slot, buttonNum: 1});
    assert.equal(f.p.getInventory().getAmount(itemId), 1);
    assert.deepEqual(f.p.getAttribute('construction:menagerie'), []);
    assert.equal(f.h.getNpcs().filter(n => n.isRegistered()).length, 0);
  });
}

// A pet never changed takes the form its own item shows.
test('the default form of every pet whose forms share one item is the one the item is named for', () => {
  const request = {pets: []};
  PM.emitCustomEvent('pets:definitions', request);
  const cache = core.CacheDefinitions, plain = name => name.replace(/^poh_|_/g, '');
  const forms = new Map();
  for (const pet of request.pets.filter(row => !row.familyItemId)) forms.set(pet.itemId, [...(forms.get(pet.itemId) ?? []), pet]);
  const wrong = [...forms].filter(([, rows]) => rows.length > 1)
    .filter(([itemId, rows]) => plain(cache.getNpcNames().get(rows[0].petId)) !== plain(cache.getObjNames().get(itemId)))
    .map(([itemId, rows]) => [cache.getObjNames().get(itemId), cache.getNpcNames().get(rows[0].petId)]);
  assert.deepEqual(wrong, []);
});

test('a Kalphite Princess never changed is dropped walking, and Metamorphosis takes it flying and back', async t => {
  const f = actor(t), cache = core.CacheDefinitions, itemId = cache.getObjId('kqpet_walking'), inventory = f.p.getInventory();
  inventory.add(new core.Item(itemId), true);
  await send(f, {type: 'inventory_action', itemId, slot: inventory.getSlotForItemId(itemId), widgetId: 149 << 16, option: 'Drop', optionIndex: 5});
  const follower = f.p.getAttribute('pets:current'), name = () => cache.getNpcNames().get(follower.getId());
  assert.equal(name(), 'kq_pet_walking');
  await pick(f, follower, 'Metamorphosis');
  assert.equal(name(), 'kq_pet_flying');
  await pick(f, follower, 'Metamorphosis');
  assert.equal(name(), 'kq_pet_walking');
  await pick(f, follower, 'Pick-up');
  assert.equal(inventory.getAmount(itemId), 1);
});

// A follower NPC offers its options to its owner alone; a menagerie NPC (poh_*) offers them to everyone.
test('every pet in the table follows as a cache follower, never as a menagerie NPC', () => {
  const request = {pets: []};
  PM.emitCustomEvent('pets:definitions', request);
  const cache = core.CacheDefinitions;
  const wrong = request.pets.filter(pet => cache.getNpc(pet.petId)?.isFollower !== true
    || cache.getNpcNames().get(pet.petId).startsWith('poh_')).map(pet => [pet.enumName, pet.petId]);
  assert.deepEqual(wrong, []);
});

/** The follower that a drop of the item puts out. */
async function dropPet(f, itemId) {
  await send(f, {type: 'inventory_action', itemId, slot: f.p.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16, option: 'Drop', optionIndex: 5});
  return f.p.getAttribute('pets:current');
}

test("Vet'ion Jr. follows as vetionpet, changes both ways and talks", async t => {
  const f = actor(t), cache = core.CacheDefinitions, itemId = cache.getObjId('vetion_pet');
  f.p.getInventory().add(new core.Item(itemId), true);
  const follower = await dropPet(f, itemId), name = () => cache.getNpcNames().get(follower.getId());
  assert.equal(name(), 'vetionpet');
  await pick(f, follower, 'Talk-to');
  assert.ok(f.p.getDialogueManager().dialogues.size > 0, 'a talk starts');
  await pick(f, follower, 'Metamorphosis');
  assert.equal(name(), 'vetionpet_2');
  await pick(f, follower, 'Metamorphosis');
  assert.equal(name(), 'vetionpet');
  await pick(f, follower, 'Pick-up');
  assert.equal(f.p.getInventory().getAmount(itemId), 1);
});

// Saves from before name the menagerie NPC: 5536 or 5537 was both the follower and the choice.
for (const [saved, house, follows] of [
  [5536, 'poh_vetion_pet', 'vetionpet'], [5537, 'poh_vetion_pet_2', 'vetionpet_2'],
]) {
  test(`a saved choice of ${saved} drops ${follows} and roams as ${house}`, async t => {
    const cache = core.CacheDefinitions, itemId = cache.getObjId('vetion_pet');
    const f = await storeOnHouse(t, 'vetion_pet', player => player.setAttribute('pets:variant', {[`item:${itemId}`]: saved}));
    const roaming = f.h.getNpcs().find(n => n.isRegistered());
    assert.equal(cache.getNpcNames().get(roaming.getId()), house);
    await pick(f, roaming, 'Talk-to');
    assert.ok(f.p.getDialogueManager().dialogues.size > 0, 'a talk starts in the house');
    await pick(f, roaming, 'Pick-up');
    assert.equal(cache.getNpcNames().get((await dropPet(f, itemId)).getId()), follows);
  });
}
