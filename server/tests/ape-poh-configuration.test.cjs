// Seeded house and quest prerequisites, registered object/UI paths.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
require("./helpers/quest-requirements-on.cjs");
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
let core, House, Instance, Portals, Nexus, quest, yanillePortal;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
  House = require('../plugins/skills/construction/House.Construction');
  Instance = require('../plugins/skills/construction/Instance.Construction');
  Portals = require('../plugins/skills/construction/Portals.Construction');
  Nexus = require('../plugins/skills/construction/Nexus.Construction');
  quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'recipe_for_disaster');
  assert.ok(quest);
  yanillePortal = require('../plugins/skills/construction/Estate.Construction').HOUSE_LOCATIONS.find(entry => entry.id === 6).portal;
  assert.equal(core.CacheDefinitions.getEnumValues(1375).get(9), 8);
  assert.equal(core.CacheDefinitions.getEnumValues(1375).get(31), 30);
  assert.equal(core.CacheDefinitions.getEnumValues(1377).get(8), 460);
  assert.equal(core.CacheDefinitions.getEnumValues(1377).get(30), 1255);
  assert.equal(core.CacheDefinitions.getStructParams(460).get(660), 'Marim');
  assert.equal(core.CacheDefinitions.getStructParams(460).get(673), 64);
  const marim = core.CacheDefinitions.getStructParams(460);
  const marimCost = [[664, 668], [665, 669], [666, 670], [667, 671]]
    .map(([id, amount]) => [marim.get(id), marim.get(amount)]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(marimCost, [[554, 2000], [555, 2000], [563, 2000], [1964, 1000]]);
  assert.equal(core.CacheDefinitions.getStructParams(1255).get(660), 'Ape Atoll Dungeon');
  assert.equal(core.CacheDefinitions.getStructParams(1255).get(673), 90);
  assert.equal(core.ItemDefinition.forId(1963).isStackable(), false);
  assert.equal(core.ItemDefinition.forId(1963).getNoteId(), 1964);
  assert.equal(core.ItemDefinition.forId(1964).isStackable(), true);
  assert.equal(Nexus.destinations().get(8).spellName, 'ape atoll teleport');
  assert.equal(Nexus.destinations().get(30).spellName, 'ape atoll dungeon teleport');
});
after(() => PM.emitServerShutdown({}));

let actorIndex = 0;
function actor(t, kind, { rescued = false, full = false, frames = { PORTAL_1: 'TEAK_PORTAL_FRAME' } } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const conn = new ClientConnection(channel); conn.player = p;
  // The destination menu's rows, read from the menu script (217) as the client gets them.
  const scripts = [], sender = p.getPacketSender(), sendScript = sender.sendClientScript.bind(sender);
  t.mock.method(sender, 'sendClientScript', (...args) => { scripts.push(args); return sendScript(...args); });
  const errors = [], warnings = [], warn = console.warn.bind(console);
  t.mock.method(console, 'error', (...args) => errors.push(args));
  t.mock.method(console, 'warn', (...args) => {
    if (String(args[0]).includes('[plugins]')) warnings.push(args); else warn(...args);
  });
  let ownedHouse;
  t.after(() => {
    const taskIndex = p.getIndex();
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally {
      try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); }
      core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(taskIndex);
      p.closeInterruptibleInterfaces();
      for (const npc of [...core.World.getNpcs()]) if (npc?.getOwner?.() === p) PM.removeNpc(npc);
      assert.equal(House.houseFor(p), null);
      if (ownedHouse) assert.equal(ownedHouse.isDestroyed(), true);
      assert.equal(Instance.PlayerHouseInstance.isAllocationLocation(p.getLocation()), false);
      assert.equal(p.isRegistered(), false);
      assert.equal(core.TaskManager.hasActiveTask(p), false);
      assert.equal(core.TaskManager.hasActiveTask(taskIndex), false);
      assert.equal([...core.World.getNpcs()].some(npc => npc?.getOwner?.() === p), false);
      assert.deepEqual(errors, []); assert.deepEqual(warnings, []);
    }
  });
  p.setUsername(`pohape${++actorIndex}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  assert.notEqual(p.getLongUsername(), 0n);
  p.setAttribute('bot-skip-persistence', true);
  // Has spoken to Tyss, so the Arceuus destinations can be directed (Tyss.plugin.js).
  p.setAttribute('tyss:arceuus-spellbook-unlocked', true);
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  save.rooms[1][4][6] = kind === 'chamber'
    ? { roomKey: 'PORTAL_CHAMBER', rotation: 0, furniture: { ...frames, TELEPORT_FOCUS: 'TELEPORT_FOCUS' } }
    : { roomKey: 'PORTAL_NEXUS', rotation: 0, furniture: { PORTAL_NEXUS: 'MARBLE_PORTAL_NEXUS' } };
  p.setAttribute('construction:house', save);
  assert.equal(core.World.getPlayers().add(p), true);
  p.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false)
    .setExperiences(core.Skill.MAGIC, core.SkillManager.getExperienceForLevel(99), false)
    .setCurrentLevel(core.Skill.MAGIC, 99, false);
  assert.equal(p.getSkillManager().getMaxLevel(core.Skill.MAGIC), 99);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.MAGIC), 99);
  p.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, 99, false)
    .setExperiences(core.Skill.CONSTRUCTION, core.SkillManager.getExperienceForLevel(99), false)
    .setCurrentLevel(core.Skill.CONSTRUCTION, 99, false);
  assert.equal(p.getSkillManager().getMaxLevel(core.Skill.CONSTRUCTION), 99);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.CONSTRUCTION), 99);
  assert.equal(core.WorldDefinition.isMembersWorld(), true);
  p.setAttribute('recipe-for-disaster:rescues', rescued ? 128 : 0);
  quest.setStage(p, full ? quest.completionValue : 4);
  assert.equal(quest.isComplete(p), full);
  const check = { player: p, rescue: 'king-awowogei', complete: false };
  PM.emitCustomEvent('recipe-for-disaster:rescue-status', check);
  // A completed Recipe for Disaster counts as every rescue done, flags or not (legacy saves).
  assert.equal(check.complete, rescued || full);
  const portalAt = new core.Location(2542, 3097, 0);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  const portal = new GameObject(yanillePortal, portalAt, 10, 2, null);
  const definition = ObjectDefinition.forPlayer(yanillePortal, p) ?? ObjectDefinition.forId(yanillePortal);
  assert.equal(PM.emitObjectInteraction({ player: p, object: portal, objectId: yanillePortal, definition, clickType: 2,
    location: { x: 2542, y: 3097, z: 0 }, sourceLocation: { x: 2542, y: 3096, z: 0 }, handled: false }), true);
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process(); // Home loads two ticks later
  const house = House.houseFor(p);
  ownedHouse = house;
  assert.ok(house instanceof Instance.PlayerHouseInstance); assert.equal(house.owner, p);
  const room = house.save.rooms[1][4][6];
  const find = key => Object.values(room.furnitureByLocation).find(f => f.hotspotKey === key);
  const furnishing = find(kind === 'chamber' ? 'TELEPORT_FOCUS' : 'PORTAL_NEXUS');
  const frame = kind === 'chamber' ? find(Object.keys(frames)[0]) : furnishing;
  assert.ok(furnishing); assert.ok(frame);
  const object = house.furnitureObjects.find(candidate => {
    const at = candidate.getLocation();
    return house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, candidate.getId(), candidate.getType()) === furnishing;
  });
  assert.ok(object, 'the seeded furniture was drawn in the real owned house');
  return { p, conn, house, room, furnishing, frame, object, scripts };
}

function objectAction(f, action) {
  const at = f.object.getLocation(), id = f.object.getId();
  f.p.moveTo(new core.Location(at.getX() - 1, at.getY(), at.getZ())); f.p.setNeedsPlacement(false);
  const definition = ObjectDefinition.forPlayer(id, f.p) ?? ObjectDefinition.forId(id);
  const index = definition.getInteractions().findIndex(s => s?.toLowerCase() === action);
  assert.notEqual(index, -1, `real cache action ${action}`);
  const loc = { x: at.getX(), y: at.getY(), z: at.getZ() };
  const source = f.p.getLocation();
  assert.equal(PM.emitObjectInteraction({ player: f.p, object: f.object, objectId: id, definition, clickType: index + 1,
    location: loc, sourceLocation: { x: source.getX(), y: source.getY(), z: source.getZ() }, handled: false }), true);
}

async function prompt(f, title, choice) {
  const pending = core.MultiChatboxPrompt.getPending(f.p);
  assert.equal(f.p.getPacketSender().isChatboxInterface(219), true);
  assert.equal(f.p.getDialogueManager().isActive(), false);
  assert.ok(pending); assert.match(pending.title, title);
  const index = pending.options.findIndex(s => choice.test(s)); assert.notEqual(index, -1);
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }]);
  f.conn.processTurnPackets();
}

function assertContext(f) {
  assert.equal(f.p.getPrivateArea(), f.house);
  assert.equal(f.house.owner, f.p);
  assert.ok(f.house.save.rooms.flat(2).some(room => Object.values(room?.furnitureByLocation ?? {}).includes(f.furnishing)));
  assert.ok(f.house.save.rooms.flat(2).some(room => Object.values(room?.furnitureByLocation ?? {}).includes(f.frame)));
  assert.equal(f.p.getSkillManager().getMaxLevel(core.Skill.MAGIC), 99);
  assert.equal(f.p.getSkillManager().getCurrentLevel(core.Skill.MAGIC), 99);
  assert.equal(f.p.getSkillManager().getMaxLevel(core.Skill.CONSTRUCTION), 99);
}

// Direct-portal as rsprox 230/2852 (world 367) records it: the rune notice, "Redirect which portal?", then the
// destination menu (187), where a pick directs the portal at once (ticks 397-410).
const MENU_LABELS = { 'ape atoll teleport': 'Marim', 'varrock teleport': 'Varrock', 'kourend castle teleport': 'Kourend Castle',
  'senntisten teleport': 'Senntisten', 'moonclan teleport': 'Lunar Isle', 'salve graveyard teleport': 'Salve Graveyard',
  'barrows teleport': 'Barrows', 'ardougne teleport': 'Ardougne', 'watchtower teleport': 'Yanille',
  'arceuus library teleport': 'Arceuus Library', 'paddewwa teleport': 'Paddewwa', 'trollheim teleport': 'Trollheim',
  'lumbridge teleport': 'Lumbridge' };
async function chamberMenu(f) {
  objectAction(f, 'direct-portal');
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 229, 'the rune notice is a message box');
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]);
  f.conn.processTurnPackets();
  await prompt(f, /^redirect which portal\?$/i, /^1: /);
  assert.equal(f.p.getInterfaceId(), core.CacheDefinitions.getInterfaceId('menu'), 'the destination menu (187)');
}
async function pickDestination(f, destination) {
  const call = f.scripts.findLast(args => args[0] === 217 && args.includes('Select a destination'));
  assert.ok(call, 'the destination menu was sent');
  const slot = call[call.indexOf('Select a destination') + 1].split('|').indexOf(MENU_LABELS[destination]);
  assert.notEqual(slot, -1, `${destination} is a row of the menu`);
  const menu = core.CacheDefinitions.getComponentId('menu:lj_layer1');
  await f.conn.dispatch([{ type: 'widget_action', widgetId: menu, groupId: menu >>> 16, childId: menu & 0xffff, slot, buttonNum: 1, itemId: -1 }]);
  f.conn.processTurnPackets();
  assertContext(f);
}
async function chamberReady(f, destination) {
  await chamberMenu(f);
  await pickDestination(f, destination);
}

function nexusOpen(f) {
  objectAction(f, 'configuration');
  const group = core.CacheDefinitions.getInterfaceId('telenexus'); assert.equal(group, 19);
  assert.equal(f.p.getInterfaceId(), group);
  return group;
}

async function nexusReady(f, id) {
  const group = nexusOpen(f);
  const row = [...core.CacheDefinitions.getEnumValues(1375)].find(([, value]) => value === id)?.[0];
  assert.notEqual(row, undefined);
  const from = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const to = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: to,
    sourceSlot: row, targetSlot: 1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  // An added destination takes the first free slot, whichever row it was dropped on (rsprox 230/02894).
  const free = (f.p.getAttribute('construction:nexus')?.slots ?? []).length + 1;
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(`poh_nexus_tele_${free}_temp`)), id);
  assertContext(f);
  const before = structuredClone(f.p.getAttribute('construction:nexus'));
  const done = core.CacheDefinitions.getComponentId('telenexus:telenexus_donebutton');
  await f.conn.dispatch([{ type: 'widget_action', widgetId: done, groupId: done >>> 16,
    childId: done & 0xffff, slot: -1, buttonNum: 1 }]);
  f.conn.processTurnPackets();
  assert.deepEqual(f.p.getAttribute('construction:nexus'), before, 'Done did not commit changed destinations');
  assert.equal(f.p.getInterfaceId(), group, 'the real configuration remains mounted for Confirm');
}

async function nexusConfirm(f) {
  const widgetId = core.CacheDefinitions.getComponentId('telenexus:telenexus_confirm');
  await f.conn.dispatch([{ type: 'widget_action', widgetId, groupId: widgetId >>> 16,
    childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
  f.conn.processTurnPackets();
}

function setupCost(f, kind, name) {
  const destination = kind === 'chamber' ? Portals.houseDestinations().find(d => d.name === name)
    : [...Nexus.destinations().values()].find(d => d.spellName === name);
  assert.ok(destination);
  const cost = kind === 'chamber' ? destination.runes.map(r => {
    const id = name === 'ape atoll teleport' && r.getId() === 1963
      ? core.ItemDefinition.forId(r.getId()).getNoteId() : r.getId();
    return [id, r.getAmount() * 100];
  }) : destination.runes;
  assert.ok(cost.length);
  if (kind === 'chamber' && name === 'ape atoll teleport') assert.deepEqual(cost.find(([id]) => id === 1964), [1964, 100]);
  for (const [id, amount] of cost) f.p.getInventory().add(new core.Item(id, amount), false);
  for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
  return cost;
}

/** The runes nexus destination `id` costs, put in the inventory (an add is refused without them). */
function giveRunes(f, id) {
  for (const [item, amount] of Nexus.destinations().get(id).runes) f.p.getInventory().add(new core.Item(item, amount), false);
}

test('chamber: 99 noted bananas cannot pay the 100-banana cost', async t => {
  const f = actor(t, 'chamber', { rescued: true }), existing = seedExisting(f, 'chamber');
  const cost = setupCost(f, 'chamber', 'ape atoll teleport');
  f.p.getInventory().delete(1964, 1);
  assert.equal(f.p.getInventory().getAmount(1964), 99);
  await chamberReady(f, 'ape atoll teleport');
  assert.deepEqual(f.frame.destinations, existing);
  for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount - (id === 1964 ? 1 : 0));
});

// Wiki (Portal chamber): bank notes are accepted for the bananas, so a mix pays (#3045 review).
for (const [label, unnoted, noted, allowed] of [['22 unnoted and 80 noted bananas pay', 22, 80, true],
  ['20 unnoted and 79 noted bananas do not', 20, 79, false]]) {
  test(`chamber: ${label} the 100-banana cost`, async t => {
    const f = actor(t, 'chamber', { rescued: true }), existing = seedExisting(f, 'chamber');
    const cost = setupCost(f, 'chamber', 'ape atoll teleport');
    f.p.getInventory().delete(1964, 100 - noted);
    f.p.getInventory().add(new core.Item(1963, unnoted), false);
    assert.equal(f.p.getInventory().getAmount(1963), unnoted);
    assert.equal(f.p.getInventory().getAmount(1964), noted);
    await chamberReady(f, 'ape atoll teleport');
    if (allowed) {
      assert.deepEqual(f.frame.destinations, ['ape atoll teleport']);
      // The notes go first: all 80 noted and 20 of the unnoted, leaving 2.
      assert.equal(f.p.getInventory().getAmount(1964), 0);
      assert.equal(f.p.getInventory().getAmount(1963), unnoted + noted - 100);
      for (const [id] of cost) if (id !== 1964) assert.equal(f.p.getInventory().getAmount(id), 0);
    } else {
      assert.deepEqual(f.frame.destinations, existing);
      assert.equal(f.p.getInventory().getAmount(1963), unnoted);
      assert.equal(f.p.getInventory().getAmount(1964), noted);
      for (const [id, amount] of cost) if (id !== 1964) assert.equal(f.p.getInventory().getAmount(id), amount);
    }
  });
}

function seedExisting(f, kind) {
  if (kind === 'chamber') {
    f.frame.destinations = ['varrock teleport'];
    return [...f.frame.destinations];
  }
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  assert.ok(varrock);
  const existing = { slots: [varrock.id], left: varrock.id };
  f.p.setAttribute('construction:nexus', structuredClone(existing));
  return existing;
}

for (const kind of ['chamber', 'nexus']) {
  for (const [label, state, allowed] of [
    ['incomplete', {}, false], ['saved rescue only', { rescued: true }, true], ['legacy full RFD', { full: true }, true],
  ]) {
    test(`${kind}: ${label} configures standard Ape Atoll only if eligible`, async t => {
      const f = actor(t, kind, state), name = 'ape atoll teleport';
      const existing = seedExisting(f, kind);
      if (state.rescued) {
        f.p.setSpellbook(core.MagicSpellbook.ARCEUUS);
        assert.equal(f.p.getSpellbook(), core.MagicSpellbook.ARCEUUS);
      }
      const cost = setupCost(f, kind, name);
      if (kind === 'chamber') await chamberReady(f, name);
      else { await nexusReady(f, 8); await nexusConfirm(f); }
      for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), allowed ? 0 : amount);
      if (kind === 'chamber') assert.deepEqual(f.frame.destinations, allowed ? [name] : existing);
      else {
        const saved = f.p.getAttribute('construction:nexus');
        assert.equal(saved.slots.includes(8), allowed);
        assert.ok(saved.slots.includes(existing.slots[0]));
        assert.equal(saved.left, existing.left);
        if (!allowed) assert.deepEqual(saved, existing);
      }
    });
  }
  test(`${kind}: rechecks rescue after the owner begins configuration`, async t => {
    const f = actor(t, kind, { rescued: true }), name = 'ape atoll teleport';
    const existing = seedExisting(f, kind);
    const cost = setupCost(f, kind, name);
    if (kind === 'chamber') await chamberMenu(f); else await nexusReady(f, 8);
    f.p.setAttribute('recipe-for-disaster:rescues', 0);
    const check = { player: f.p, rescue: 'king-awowogei', complete: false };
    PM.emitCustomEvent('recipe-for-disaster:rescue-status', check); assert.equal(check.complete, false);
    if (kind === 'chamber') await pickDestination(f, name); else await nexusConfirm(f);
    for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
    if (kind === 'chamber') assert.deepEqual(f.frame.destinations, existing);
    else assert.deepEqual(f.p.getAttribute('construction:nexus'), existing);
  });
  test(`${kind}: unrelated Varrock remains configurable without the rescue`, async t => {
    const f = actor(t, kind), name = 'varrock teleport', cost = setupCost(f, kind, name);
    if (kind === 'chamber') await chamberReady(f, name);
    else {
      const target = [...Nexus.destinations().values()].find(d => d.spellName === name);
      assert.ok(target); await nexusReady(f, target.id); await nexusConfirm(f);
      assert.ok((f.p.getAttribute('construction:nexus')?.slots ?? []).includes(target.id));
    }
    for (const [id] of cost) assert.equal(f.p.getInventory().getAmount(id), 0);
    if (kind === 'chamber') assert.ok((f.frame.destinations ?? []).includes(name));
  });
}

test('nexus: Arceuus Ape Atoll Dungeon is a distinct configuration', async t => {
  const f = actor(t, 'nexus'), name = 'ape atoll dungeon teleport', cost = setupCost(f, 'nexus', name);
  // Wiki (Ape Atoll Teleport (Arceuus)): the spell needs Monkey Madness I, and directing needs the spell's quest.
  const mm1 = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'monkey_madness_i');
  assert.ok(mm1); mm1.setStage(f.p, mm1.completionValue);
  await nexusReady(f, 30); await nexusConfirm(f);
  assert.ok((f.p.getAttribute('construction:nexus')?.slots ?? []).includes(30));
  for (const [id] of cost) assert.equal(f.p.getInventory().getAmount(id), 0);
});

test('nexus: a destination dropped on the slotted panel (no row) is added after the last slot', async t => {
  const f = actor(t, 'nexus');
  nexusOpen(f);
  const rowOf = id => [...core.CacheDefinitions.getEnumValues(1375)].find(([, value]) => value === id)?.[0];
  const [first, second] = [...core.CacheDefinitions.getEnumValues(1375).values()];
  const from = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const panel = core.CacheDefinitions.getComponentId('telenexus:list2');
  const temp = n => f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(`poh_nexus_tele_${n}_temp`));
  giveRunes(f, first); giveRunes(f, second);
  // A live client dragging onto an empty nexus reports the list's panel and no slot (65535).
  for (const id of [second, first]) {
    await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: panel,
      sourceSlot: rowOf(id), targetSlot: 65535, sourceItemId: -1, targetItemId: -1 }]);
    f.conn.processTurnPackets();
  }
  assert.equal(temp(1), second);
  assert.equal(temp(2), first);
});

// rsprox 230/02894: drops on rows 10, 8, 9 and 10 each filled the first free slot, not the row dropped on.
test('nexus: a destination dropped on a slotted row with no gap open goes in the first free slot', async t => {
  const f = actor(t, 'nexus');
  const values = [...core.CacheDefinitions.getEnumValues(1375).values()];
  const [a, b, c, d] = values;
  f.p.setAttribute('construction:nexus', { slots: [a, b, c], left: 0 });
  nexusOpen(f);
  const rowOf = id => [...core.CacheDefinitions.getEnumValues(1375)].find(([, value]) => value === id)?.[0];
  const from = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const to = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const temp = n => f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(`poh_nexus_tele_${n}_temp`));
  giveRunes(f, d);
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: to,
    sourceSlot: rowOf(d), targetSlot: 1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  assert.deepEqual([temp(1), temp(2), temp(3), temp(4)], [a, b, c, d]);
});

// rsprox 238/04248 tick 209 (rev 238, normal world 367, no runes held): dropping Waterbirth Island
// on slotted row 5 printed the refusal below and changed no temp slot.
test('nexus: a destination dropped without its runes is refused and changes no slot', async t => {
  const f = actor(t, 'nexus');
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  const [a, b] = [...core.CacheDefinitions.getEnumValues(1375).values()];
  const waterbirth = [...Nexus.destinations().values()].find(d => d.name === 'Waterbirth Island');
  assert.ok(waterbirth);
  f.p.setAttribute('construction:nexus', { slots: [a, b], left: 0 });
  nexusOpen(f);
  const rowOf = id => [...core.CacheDefinitions.getEnumValues(1375)].find(([, value]) => value === id)?.[0];
  const from = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const to = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const temp = n => f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(`poh_nexus_tele_${n}_temp`));
  const drop = async () => {
    await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: to,
      sourceSlot: rowOf(waterbirth.id), targetSlot: 2, sourceItemId: -1, targetItemId: -1 }]);
    f.conn.processTurnPackets();
  };
  await drop();
  assert.deepEqual(messages, ['To use Waterbirth Island as a destination:<br>You need 1000 x law runes.<br>'
    + 'You need 2000 x astral runes.<br>You need 1000 x water runes.<br>']);
  assert.deepEqual([temp(1), temp(2), temp(3)], [a, b, 0]);
  // Ours: with some of the runes held, only the short ones are listed.
  messages.length = 0;
  f.p.getInventory().add(new core.Item(563, 1000), false);
  f.p.getInventory().add(new core.Item(9075, 1999), false);
  await drop();
  assert.deepEqual(messages, ['To use Waterbirth Island as a destination:<br>You need 2000 x astral runes.<br>'
    + 'You need 1000 x water runes.<br>']);
  assert.deepEqual([temp(1), temp(2), temp(3)], [a, b, 0]);
  messages.length = 0;
  f.p.getInventory().add(new core.Item(9075, 1), false);
  f.p.getInventory().add(new core.Item(555, 1000), false);
  await drop();
  assert.deepEqual(messages, []);
  assert.deepEqual([temp(1), temp(2), temp(3)], [a, b, waterbirth.id]);
});

test('nexus: a saved destination removed and dropped back needs no runes (Done charges nothing for it)', async t => {
  const f = actor(t, 'nexus');
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  const waterbirth = [...Nexus.destinations().values()].find(d => d.name === 'Waterbirth Island');
  const [a] = [...core.CacheDefinitions.getEnumValues(1375).values()];
  f.p.setAttribute('construction:nexus', { slots: [a, waterbirth.id], left: 0 });
  nexusOpen(f);
  const rowOf = id => [...core.CacheDefinitions.getEnumValues(1375)].find(([, value]) => value === id)?.[0];
  const slotted = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const unslotted = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const panel = core.CacheDefinitions.getComponentId('telenexus:list1');
  const temp = n => f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(`poh_nexus_tele_${n}_temp`));
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: slotted, targetWidgetId: panel,
    sourceSlot: 2, targetSlot: 65535, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  assert.deepEqual([temp(1), temp(2)], [a, 0]);
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: unslotted, targetWidgetId: slotted,
    sourceSlot: rowOf(waterbirth.id), targetSlot: 2, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  assert.deepEqual(messages, []);
  assert.deepEqual([temp(1), temp(2)], [a, waterbirth.id]);
});

// rsprox 238/04248 line 9437 and 230/02894 ticks 849-850, 927: a slotted row dropped on the
// non-slotted panel (list1) empties that temp slot, the rows after it stay, and Confirm closes the gap.
test('nexus: a slotted destination dropped on the non-slotted panel is removed', async t => {
  const f = actor(t, 'nexus');
  const [a, b, c] = [...core.CacheDefinitions.getEnumValues(1375).values()];
  f.p.setAttribute('construction:nexus', { slots: [a, b, c], left: 0 });
  nexusOpen(f);
  const from = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const panel = core.CacheDefinitions.getComponentId('telenexus:list1');
  const temp = n => f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(`poh_nexus_tele_${n}_temp`));
  for (let i = 0; i < 2; i++) { // a second drop of the emptied row changes nothing
    await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: panel,
      sourceSlot: 1, targetSlot: 65535, sourceItemId: -1, targetItemId: -1 }]);
    f.conn.processTurnPackets();
    assert.deepEqual([temp(1), temp(2), temp(3)], [0, b, c]);
  }
  await nexusConfirm(f);
  assert.deepEqual(f.p.getAttribute('construction:nexus').slots, [b, c]);
  assert.deepEqual([temp(1), temp(2), temp(3)], [b, c, 0]);
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_tele_1')), b);
});

test('nexus: reordering an already saved Marim does not require a new unlock', async t => {
  const f = actor(t, 'nexus');
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  assert.ok(varrock);
  f.p.setAttribute('construction:nexus', { slots: [8, varrock.id], left: 8 });
  const group = nexusOpen(f), slots = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: slots, targetWidgetId: slots,
    sourceSlot: 1, targetSlot: 2, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  const done = core.CacheDefinitions.getComponentId('telenexus:telenexus_donebutton');
  await f.conn.dispatch([{ type: 'widget_action', widgetId: done, groupId: group,
    childId: done & 0xffff, slot: -1, buttonNum: 1 }]);
  f.conn.processTurnPackets();
  assert.deepEqual(f.p.getAttribute('construction:nexus'), { slots: [varrock.id, 8], left: 8 });
});

// rsprox 238/04248 and 239/04260: configuration lists are enabled for rows 1-41 (rev 230 used 1-31).
test('nexus: configuration enables slotted and available rows 1-41', t => {
  const f = actor(t, 'nexus');
  const sender = f.p.getPacketSender(), flags = [];
  const range = sender.sendInterfaceFlagsRange.bind(sender);
  t.mock.method(sender, 'sendInterfaceFlagsRange', (uid, ...args) => { flags.push([uid, ...args]); return range(uid, ...args); });
  nexusOpen(f);
  const slotted = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const available = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  assert.ok(flags.some(([uid, from, to]) => uid === slotted && from === 1 && to === 41), JSON.stringify(flags));
  assert.ok(flags.some(([uid, from, to]) => uid === available && from === 1 && to === 41), JSON.stringify(flags));
});

// rsprox 238/04248 tick 27 and 239/04260 tick 39: configuration draws inventory 619 on confirm_details.
test('nexus: configuration draws the cost list with script 149', t => {
  const f = actor(t, 'nexus');
  const sender = f.p.getPacketSender(), scripts = [];
  const script = sender.sendInterfaceScript.bind(sender);
  t.mock.method(sender, 'sendInterfaceScript', (id, args, ...rest) => { scripts.push([id, args]); return script(id, args, ...rest); });
  nexusOpen(f);
  const details = core.CacheDefinitions.getComponentId('telenexus:confirm_details');
  assert.ok(scripts.some(([id, args]) => id === 149 && args?.[0] === details && args?.[1] === 619), JSON.stringify(scripts));
});

// rsprox 238/04248 ticks 260-261: drag slotted row 1 onto click_layer, then radio sub 3.
test('nexus: dragging a slot onto the portal sets the left-click destination', async t => {
  const f = actor(t, 'nexus');
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  f.p.setAttribute('construction:nexus', { slots: [varrock.id], left: 0 });
  const group = nexusOpen(f);
  const slotted = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const portal = core.CacheDefinitions.getComponentId('telenexus:click_layer');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: slotted, targetWidgetId: portal,
    sourceSlot: 1, targetSlot: -1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_left_click_temp')), varrock.id);
  const done = core.CacheDefinitions.getComponentId('telenexus:telenexus_donebutton');
  await f.conn.dispatch([{ type: 'widget_action', widgetId: done, groupId: group,
    childId: done & 0xffff, slot: -1, buttonNum: 1 }]);
  f.conn.processTurnPackets();
  assert.equal(f.p.getAttribute('construction:nexus').left, varrock.id);
});

// rsprox 230/02894 ticks 4160-4162: a left-click change closed without Done is thrown away.
test('nexus: closing after a left-click change discards it', async t => {
  const f = actor(t, 'nexus');
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  f.p.setAttribute('construction:nexus', { slots: [varrock.id], left: 0 });
  nexusOpen(f);
  const slotted = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const portal = core.CacheDefinitions.getComponentId('telenexus:click_layer');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: slotted, targetWidgetId: portal,
    sourceSlot: 1, targetSlot: -1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  await f.conn.dispatch([{ type: 'interface_close' }]);
  f.conn.processTurnPackets();
  core.TaskManager.process();
  assert.equal(f.p.getAttribute('construction:nexus').left, 0);
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_left_click')), 0);
});

// Live Done: close_modal then if_button1 on telenexus_donebutton in the same tick
// (rsprox 230/02894 tick 3829, 02895 ticks 2371 and 2385).
test('nexus: a close followed by Done in one batch saves the left-click', async t => {
  const f = actor(t, 'nexus');
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  f.p.setAttribute('construction:nexus', { slots: [varrock.id], left: 0 });
  const group = nexusOpen(f);
  const slotted = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const portal = core.CacheDefinitions.getComponentId('telenexus:click_layer');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: slotted, targetWidgetId: portal,
    sourceSlot: 1, targetSlot: -1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  const sent = [];
  const sender = f.p.getPacketSender(), sendObject = sender.sendObject.bind(sender);
  t.mock.method(sender, 'sendObject', (object, ops, opFlags) => { sent.push({ id: object.getId(), ops, opFlags }); return sendObject(object, ops, opFlags); });
  const done = core.CacheDefinitions.getComponentId('telenexus:telenexus_donebutton');
  await f.conn.dispatch([
    { type: 'interface_close' },
    { type: 'widget_action', widgetId: done, groupId: group, childId: done & 0xffff, slot: -1, buttonNum: 1 },
  ]);
  f.conn.processTurnPackets();
  assert.equal(f.p.getAttribute('construction:nexus').left, varrock.id);
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_left_click')), varrock.id);
  assert.ok(sent.some(entry => entry.id === f.object.getId() && entry.ops?.[0] === varrock.name), JSON.stringify(sent));
});

test('nexus: closing after replacing destinations with the same slot sum does not pay', async t => {
  const f = actor(t, 'nexus');
  const byId = Nexus.destinations();
  const pair = [...byId.values()].filter(d => d.tile && !d.boat);
  let saved, next;
  outer: for (let i = 0; i < pair.length; i++) {
    for (let j = i + 1; j < pair.length; j++) {
      for (let k = 0; k < pair.length; k++) {
        for (let m = k + 1; m < pair.length; m++) {
          if (pair[i].id + pair[j].id !== pair[k].id + pair[m].id) continue;
          if (new Set([pair[i].id, pair[j].id, pair[k].id, pair[m].id]).size < 4) continue;
          saved = [pair[i].id, pair[j].id];
          next = [pair[k].id, pair[m].id];
          break outer;
        }
      }
    }
  }
  assert.ok(saved && next, 'two destination pairs with the same slot sum');
  f.p.setAttribute('construction:nexus', { slots: saved, left: 0 });
  for (const id of next) giveRunes(f, id);
  const held = next.flatMap(id => byId.get(id).runes.map(([item]) => [item, f.p.getInventory().getAmount(item)]));
  nexusOpen(f);
  const from = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const panel = core.CacheDefinitions.getComponentId('telenexus:list1');
  for (const slot of [1, 2]) {
    await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: panel,
      sourceSlot: slot, targetSlot: 65535, sourceItemId: -1, targetItemId: -1 }]);
    f.conn.processTurnPackets();
  }
  const available = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const to = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  for (const id of next) {
    const row = [...core.CacheDefinitions.getEnumValues(1375)].find(([, value]) => value === id)?.[0];
    await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: available, targetWidgetId: to,
      sourceSlot: row, targetSlot: 1, sourceItemId: -1, targetItemId: -1 }]);
    f.conn.processTurnPackets();
  }
  await f.conn.dispatch([{ type: 'interface_close' }]);
  f.conn.processTurnPackets();
  core.TaskManager.process();
  assert.deepEqual(f.p.getAttribute('construction:nexus').slots, saved);
  for (const [item, amount] of held) assert.equal(f.p.getInventory().getAmount(item), amount);
});

test('nexus: a server-closed configuration is not saved by the next window close', async t => {
  const f = actor(t, 'nexus');
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  f.p.setAttribute('construction:nexus', { slots: [varrock.id], left: 0 });
  nexusOpen(f);
  const slotted = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const portal = core.CacheDefinitions.getComponentId('telenexus:click_layer');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: slotted, targetWidgetId: portal,
    sourceSlot: 1, targetSlot: -1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  f.p.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  const send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (message, ...rest) => { messages.push(message); return send(message, ...rest); });
  const done = core.CacheDefinitions.getComponentId('telenexus:telenexus_donebutton');
  await f.conn.dispatch([{ type: 'widget_action', widgetId: done, groupId: done >>> 16,
    childId: done & 0xffff, slot: -1, buttonNum: 1 }]);
  f.conn.processTurnPackets();
  objectAction(f, 'teleport menu');
  await f.conn.dispatch([{ type: 'interface_close' }]);
  f.conn.processTurnPackets();
  core.TaskManager.process();
  assert.equal(f.p.getAttribute('construction:nexus').left, 0);
  assert.equal(messages.includes('This nexus is no longer available for configuration.'), false);
});

test('nexus: a chatbox close does not drop an open configuration', async t => {
  const f = actor(t, 'nexus');
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  f.p.setAttribute('construction:nexus', { slots: [varrock.id], left: 0 });
  const group = nexusOpen(f);
  const slotted = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const portal = core.CacheDefinitions.getComponentId('telenexus:click_layer');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: slotted, targetWidgetId: portal,
    sourceSlot: 1, targetSlot: -1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  f.p.getPacketSender().sendChatboxInterface(219);
  f.p.getPacketSender().closeCurrentChatbox();
  assert.equal(f.p.getInterfaceId(), group);
  const done = core.CacheDefinitions.getComponentId('telenexus:telenexus_donebutton');
  await f.conn.dispatch([
    { type: 'interface_close' },
    { type: 'widget_action', widgetId: done, groupId: group, childId: done & 0xffff, slot: -1, buttonNum: 1 },
  ]);
  f.conn.processTurnPackets();
  assert.equal(f.p.getAttribute('construction:nexus').left, varrock.id);
});

// rsprox 238/04248 house load: the third nexus loc_add_change_v3 carries ops={0=Grand Exchange}.
test('nexus: house furniture sends the saved left-click destination as op1', t => {
  const f = actor(t, 'nexus');
  const lumbridge = [...Nexus.destinations().values()].find(d => d.spellName === 'lumbridge teleport');
  f.p.setAttribute('construction:nexus', { slots: [lumbridge.id], left: lumbridge.id });
  const sent = [];
  const sender = f.p.getPacketSender(), sendObject = sender.sendObject.bind(sender);
  t.mock.method(sender, 'sendObject', (object, ops, opFlags) => { sent.push({ id: object.getId(), ops, opFlags }); return sendObject(object, ops, opFlags); });
  f.house.refreshFurniture(f.p);
  assert.ok(sent.some(entry => entry.id === f.object.getId() && entry.ops?.[0] === 'Lumbridge'), JSON.stringify(sent));
});

// rsprox 230/02894 tick 3830: no left-click destination, opflags=0b11110 and no name.
test('nexus: house furniture hides op1 when no left-click destination is set', t => {
  const f = actor(t, 'nexus');
  f.p.setAttribute('construction:nexus', { slots: [], left: 0 });
  const sent = [];
  const sender = f.p.getPacketSender(), sendObject = sender.sendObject.bind(sender);
  t.mock.method(sender, 'sendObject', (object, ops, opFlags) => { sent.push({ id: object.getId(), ops, opFlags }); return sendObject(object, ops, opFlags); });
  f.house.refreshFurniture(f.p);
  assert.ok(sent.some(entry => entry.id === f.object.getId() && entry.opFlags === 0x1e && !entry.ops), JSON.stringify(sent));
});

test('nexus: closing after adding a destination does not save it', async t => {
  const f = actor(t, 'nexus');
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  giveRunes(f, varrock.id);
  nexusOpen(f);
  const row = [...core.CacheDefinitions.getEnumValues(1375)].find(([, value]) => value === varrock.id)?.[0];
  const from = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const to = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: to,
    sourceSlot: row, targetSlot: 1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  await f.conn.dispatch([{ type: 'interface_close' }]);
  f.conn.processTurnPackets();
  assert.deepEqual(f.p.getAttribute('construction:nexus')?.slots ?? [], []);
});

test('nexus: Marim dropped without noted bananas is refused', async t => {
  const f = actor(t, 'nexus', { rescued: true });
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  for (const [item, amount] of Nexus.destinations().get(8).runes) {
    if (item !== 1964) f.p.getInventory().add(new core.Item(item, amount), false);
  }
  nexusOpen(f);
  const row = [...core.CacheDefinitions.getEnumValues(1375)].find(([, value]) => value === 8)?.[0];
  const from = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const to = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: to,
    sourceSlot: row, targetSlot: 1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  assert.deepEqual(messages, ['To use Marim as a destination:<br>You need 1000 x bananas.<br>']);
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_tele_1_temp')), 0);
});

// rsprox 239/04260 tick 45: dropping Boat without its runes prints the captured refusal.
test('nexus: Boat dropped without runes is refused as captured', async t => {
  const f = actor(t, 'nexus');
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  nexusOpen(f);
  const boat = Nexus.destinations().get(41);
  assert.equal(boat.name, 'Boat');
  assert.equal(boat.level, 67);
  assert.deepEqual(boat.runes, [[563, 2000], [557, 2000], [555, 2000]]);
  const from = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const to = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: to,
    sourceSlot: 41, targetSlot: 1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  assert.deepEqual(messages, ['To use Boat as a destination:<br>You need 2000 x law runes.<br>'
    + 'You need 2000 x earth runes.<br>You need 2000 x water runes.<br>']);
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_tele_1_temp')), 0);
});

test('nexus: Boat can be added after Pandemonium, and a pick without a boat to go to stays in the house', async t => {
  const f = actor(t, 'nexus');
  const pandemonium = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'pandemonium');
  assert.ok(pandemonium);
  pandemonium.setStage(f.p, pandemonium.completionValue);
  giveRunes(f, 41);
  await nexusReady(f, 41); await nexusConfirm(f);
  assert.deepEqual(f.p.getAttribute('construction:nexus').slots, [41]);
  for (const [id] of Nexus.destinations().get(41).runes) assert.equal(f.p.getInventory().getAmount(id), 0);
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  objectAction(f, 'teleport menu');
  const rows = core.CacheDefinitions.getComponentId('telenexus_teleport:rows1');
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: rows, childIndex: 0 }]);
  f.conn.processTurnPackets();
  // The spell's refusal. With a boat to go to: portal-nexus-scry.test.cjs.
  assert.ok(House.houseFor(f.p), 'Boat pick stays in the house');
  assert.deepEqual(messages, ['Your boat needs to have a greater teleport focus on it for you to do that.']);
});

test('nexus: Boat is refused on Done until Pandemonium is complete', async t => {
  const f = actor(t, 'nexus');
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  giveRunes(f, 41);
  nexusOpen(f);
  const from = core.CacheDefinitions.getComponentId('telenexus:non_slotted_list');
  const to = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  await f.conn.dispatch([{ type: 'widget_drag', sourceWidgetId: from, targetWidgetId: to,
    sourceSlot: 41, targetSlot: 1, sourceItemId: -1, targetItemId: -1 }]);
  f.conn.processTurnPackets();
  const done = core.CacheDefinitions.getComponentId('telenexus:telenexus_donebutton');
  await f.conn.dispatch([{ type: 'widget_action', widgetId: done, groupId: done >>> 16,
    childId: done & 0xffff, slot: -1, buttonNum: 1 }]);
  f.conn.processTurnPackets();
  await nexusConfirm(f);
  assert.ok(messages.includes('You need to complete Pandemonium to direct this teleport.'), messages.join(' | '));
  assert.deepEqual(f.p.getAttribute('construction:nexus')?.slots ?? [], []);
});

test('nexus: stale removed furniture cannot commit a previously opened configuration', async t => {
  const f = actor(t, 'nexus', { rescued: true }), existing = seedExisting(f, 'nexus');
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  const cost = setupCost(f, 'nexus', 'ape atoll teleport');
  await nexusReady(f, 8);
  const at = f.object.getLocation(), loc = { x: at.getX(), y: at.getY(), z: at.getZ() };
  assert.equal(f.house.removeFurniture(loc, f.object.getId(), f.object.getType()), f.furnishing);
  const sender = f.p.getPacketSender();
  const removals = t.mock.method(sender, 'sendInterfaceRemoval');
  await nexusConfirm(f);
  assert.equal(messages.filter(message => message === 'This nexus is no longer available for configuration.').length, 1);
  // The panel of a nexus that is gone closes with the message, as a saved configuration's does.
  assert.equal(removals.mock.callCount(), 1, 'the stale configuration panel closes');
  for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
  assert.deepEqual(f.p.getAttribute('construction:nexus'), existing);
  await nexusConfirm(f);
  assert.equal(messages.filter(message => message === 'This nexus is no longer available for configuration.').length, 1);
  for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
  assert.deepEqual(f.p.getAttribute('construction:nexus'), existing);
});

// Wiki (Portal chamber, Portal nexus): directing needs "the same Magic level and quest requirements as casting the
// spell", on any spellbook the owner has unlocked.
const questOf = key => require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === key);
for (const [name, key, line] of [
  ['kourend castle teleport', 'client_of_kourend', 'You need to complete Client of Kourend to direct this teleport.'],
  ['paddewwa teleport', 'desert_treasure_i', 'You need to complete Desert Treasure I to direct this teleport.'],
  ['moonclan teleport', 'lunar_diplomacy', 'You need to complete Lunar Diplomacy to direct this teleport.'],
  ['salve graveyard teleport', 'priest_in_peril', 'You need to complete Priest in Peril to direct this teleport.'],
]) {
  for (const kind of ['chamber', 'nexus']) {
    test(`${kind}: ${name} needs ${key} to be directed`, async t => {
      const f = actor(t, kind), q = questOf(key);
      assert.ok(q);
      const messages = [], send = f.p.sendMessage.bind(f.p);
      t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
      const existing = seedExisting(f, kind), cost = setupCost(f, kind, name);
      const target = kind === 'nexus' ? [...Nexus.destinations().values()].find(d => d.spellName === name) : null;
      if (kind === 'nexus') assert.ok(target);
      const direct = async () => {
        if (kind === 'chamber') await chamberReady(f, name);
        else { await nexusReady(f, target.id); await nexusConfirm(f); }
      };
      q.setStage(f.p, 0); assert.equal(q.isComplete(f.p), false);
      await direct();
      assert.ok(messages.includes(line), messages.join(' | '));
      for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
      if (kind === 'chamber') assert.deepEqual(f.frame.destinations, existing);
      else assert.deepEqual(f.p.getAttribute('construction:nexus'), existing);
      q.setStage(f.p, q.completionValue); assert.equal(q.isComplete(f.p), true);
      if (kind === 'nexus') f.p.closeInterruptibleInterfaces();
      await direct();
      for (const [id] of cost) assert.equal(f.p.getInventory().getAmount(id), 0);
      if (kind === 'chamber') assert.deepEqual(f.frame.destinations, [name]);
      else assert.ok(f.p.getAttribute('construction:nexus').slots.includes(target.id));
    });
  }
}

// rsprox_transcripts/227/910262.txt tick 12262: picking Barrows before Tyss is refused at once, with no rune list or prompt.
test('chamber: an Arceuus destination before Tyss is refused as soon as it is picked', async t => {
  const f = actor(t, 'chamber'), name = 'barrows teleport';
  f.p.setAttribute('tyss:arceuus-spellbook-unlocked', false);
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  const existing = seedExisting(f, 'chamber'), cost = setupCost(f, 'chamber', name);
  await chamberReady(f, name);
  assert.deepEqual(messages, ["You can't create this portal to get to get to Barrows",
    'You need to speak to Tyss at the Dark Altar to use Arceuus magic.']);
  assert.equal(core.MultiChatboxPrompt.getPending(f.p), null, 'no "Consume these runes" prompt');
  for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
  assert.deepEqual(f.frame.destinations, existing);
});

test('chamber: Ardougne needs Edmond\'s scroll read, not just Plague City started', async t => {
  const f = actor(t, 'chamber'), q = questOf('plague_city'), name = 'ardougne teleport';
  assert.ok(q);
  const messages = [], send = f.p.sendMessage.bind(f.p);
  t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
  q.setStage(f.p, q.completionValue);
  const stage = { player: f.p, key: 'plague_city', stage: null };
  PM.emitCustomEvent('quest:get-stage', stage);
  assert.ok(Number(stage.stage) < 30, 'a complete Plague City is stage 29; the scroll is 30');
  const existing = seedExisting(f, 'chamber'), cost = setupCost(f, 'chamber', name);
  await chamberReady(f, name);
  assert.ok(messages.some(m => /Edmond's magic scroll to direct this teleport/.test(m)), messages.join(' | '));
  for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
  assert.deepEqual(f.frame.destinations, existing);
});

// The Watchtower spell needs its scroll read (Watchtower quest, stage 14, past the quest's completion at 12); the
// portals ask the same through magic:teleport-quest-lock.
for (const kind of ['chamber', 'nexus']) {
  test(`${kind}: Watchtower needs the spell scroll read to be directed`, async t => {
    const f = actor(t, kind), q = questOf('watchtower'), name = 'watchtower teleport';
    assert.ok(q);
    const messages = [], send = f.p.sendMessage.bind(f.p);
    t.mock.method(f.p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
    const existing = seedExisting(f, kind), cost = setupCost(f, kind, name);
    const target = kind === 'nexus' ? [...Nexus.destinations().values()].find(d => d.spellName === name) : null;
    if (kind === 'nexus') assert.ok(target);
    const direct = async () => {
      if (kind === 'chamber') await chamberReady(f, name);
      else { await nexusReady(f, target.id); await nexusConfirm(f); }
    };
    q.setStage(f.p, q.completionValue); assert.equal(q.isComplete(f.p), true, 'the quest itself is done');
    await direct();
    assert.ok(messages.includes('You need to read the Watchtower spell scroll to direct this teleport.'), messages.join(' | '));
    for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
    if (kind === 'chamber') assert.deepEqual(f.frame.destinations, existing);
    else assert.deepEqual(f.p.getAttribute('construction:nexus'), existing);
    q.setStage(f.p, 14);
    if (kind === 'nexus') f.p.closeInterruptibleInterfaces();
    await direct();
    for (const [id] of cost) assert.equal(f.p.getInventory().getAmount(id), 0);
    if (kind === 'chamber') assert.deepEqual(f.frame.destinations, [name]);
    else assert.ok(f.p.getAttribute('construction:nexus').slots.includes(target.id));
  });
}

// Wiki (Portal Nexus) and rsprox captures (Remove on poh_nexus_portal_1 and _3): removing the nexus, or the
// room it stands in, means paying the runes again; Remove warns first.
async function removeNexus(f, t) {
  f.house.buildingMode = true;
  const warnings = [], send = core.StatementDialogue.send;
  t.mock.method(core.StatementDialogue, 'send', (player, text, ...rest) => { warnings.push(text); return send(player, text, ...rest); });
  objectAction(f, 'remove');
  assert.deepEqual(warnings, [Nexus.REMOVAL_WARNING], 'Remove warns before asking for confirmation');
  assert.equal(core.MultiChatboxPrompt.getPending(f.p), null, 'the confirmation waits for the warning');
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]);
  f.conn.processTurnPackets();
  await prompt(f, /really remove it/i, /^yes$/i);
}

test('nexus: Remove warns, then discards the paid destinations', async t => {
  const f = actor(t, 'nexus', { rescued: true }); seedExisting(f, 'nexus');
  await removeNexus(f, t);
  assert.equal(f.house.getFurnitureAt(f.object.getLocation(), f.object.getId(), f.object.getType()), null);
  assert.deepEqual(f.p.getAttribute('construction:nexus'), { slots: [], left: 0 });
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_tele_1')), 0);
  assert.equal(f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_left_click')), 0);
});

test('nexus: removing its room discards the paid destinations', async t => {
  const f = actor(t, 'nexus', { rescued: true }); seedExisting(f, 'nexus');
  f.house.buildingMode = true;
  const warnings = [], send = core.StatementDialogue.send;
  t.mock.method(core.StatementDialogue, 'send', (player, text, ...rest) => { warnings.push(text); return send(player, text, ...rest); });
  House.removeRoomPrompt(f.p, f.house, { plane: 1, x: 4, y: 6 });
  assert.deepEqual(warnings, [Nexus.ROOM_REMOVAL_WARNING], 'removing the room warns first');
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]);
  f.conn.processTurnPackets();
  await prompt(f, /remove the/i, /^yes$/i);
  assert.equal(f.house.getRoom({ plane: 1, x: 4, y: 6 }), null);
  assert.deepEqual(f.p.getAttribute('construction:nexus'), { slots: [], left: 0 });
});

// rsprox captures (close_modal and picks on telenexus_teleport, rev 224-239): the Teleport Menu's key
// listeners stop chat input (script2674 runs chatdefault_stopinput), so live sends
// chatdefault_restoreinput (2158) right after its if_closesub. The configuration (telenexus) doesn't.
const RESTORE_INPUT = 2158;
function recordClose(t, f) {
  const sender = f.p.getPacketSender(), log = [];
  const closeSub = sender.closeSubInterface.bind(sender), script = sender.sendClientScript.bind(sender);
  t.mock.method(sender, 'closeSubInterface', (...args) => { log.push('closesub'); return closeSub(...args); });
  t.mock.method(sender, 'sendClientScript', (id, ...args) => { log.push(`script ${id}`); return script(id, ...args); });
  return log;
}

test('nexus: closing the Teleport Menu gives the chat its typing back', async t => {
  const f = actor(t, 'nexus', { rescued: true });
  objectAction(f, 'teleport menu');
  assert.equal(f.p.getInterfaceId(), core.CacheDefinitions.getInterfaceId('telenexus_teleport'));
  const log = recordClose(t, f);
  await f.conn.dispatch([{ type: 'interface_close' }]);
  f.conn.processTurnPackets();
  assert.equal(f.p.getInterfaceId(), -1);
  assert.deepEqual(log.filter(entry => entry === 'closesub' || entry === `script ${RESTORE_INPUT}`).slice(-2), ['closesub', `script ${RESTORE_INPUT}`]);
  assert.equal(log.filter(entry => entry === `script ${RESTORE_INPUT}`).length, 1);
});

test('nexus: a Teleport Menu pick restores chat input as it closes', async t => {
  const f = actor(t, 'nexus', { rescued: true });
  const varrock = [...Nexus.destinations().values()].find(d => d.spellName === 'varrock teleport');
  f.p.setAttribute('construction:nexus', { slots: [varrock.id], left: 0 });
  objectAction(f, 'teleport menu');
  const log = recordClose(t, f);
  const rows = core.CacheDefinitions.getComponentId('telenexus_teleport:rows1');
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: rows, childIndex: 0 }]);
  f.conn.processTurnPackets();
  assert.equal(House.houseFor(f.p), null, 'the pick left the house');
  assert.equal(log.filter(entry => entry === `script ${RESTORE_INPUT}`).length, 1);
});

test('nexus: closing the configuration sends no restore (it never stopped input)', async t => {
  const f = actor(t, 'nexus', { rescued: true });
  nexusOpen(f);
  const log = recordClose(t, f);
  await f.conn.dispatch([{ type: 'interface_close' }]);
  f.conn.processTurnPackets();
  assert.equal(f.p.getInterfaceId(), -1);
  assert.equal(log.includes(`script ${RESTORE_INPUT}`), false);
});

/** What the owner is shown and hears: box chat lines, box texts as sent (with their <br>), sounds and animations. */
function record(t, f) {
  const sender = f.p.getPacketSender(), seen = { boxes: [], statements: [], sounds: [], anims: [], portalAnims: [] };
  const typed = sender.sendTypedMessage.bind(sender), sound = sender.sendSound.bind(sender);
  const objectAnim = sender.sendObjectAnimation.bind(sender), perform = f.p.performAnimation.bind(f.p), statement = core.StatementDialogue.send;
  t.mock.method(sender, 'sendTypedMessage', (type, text, ...rest) => { if (type === core.ChatType.MESBOX) seen.boxes.push(text); return typed(type, text, ...rest); });
  t.mock.method(core.StatementDialogue, 'send', (player, text, ...rest) => { seen.statements.push(text); return statement(player, text, ...rest); });
  t.mock.method(sender, 'sendSound', (...args) => { seen.sounds.push(args[0]); return sound(...args); });
  t.mock.method(sender, 'sendObjectAnimation', (object, animation) => { seen.portalAnims.push(animation.getId()); return objectAnim(object, animation); });
  t.mock.method(f.p, 'performAnimation', animation => { seen.anims.push(animation.getId()); return perform(animation); });
  return seen;
}

/** The loc the house draws for portal frame `furniture`. */
function drawnId(f, furniture = f.frame) {
  return f.house.furnitureObjects.find(object => {
    const at = object.getLocation();
    return f.house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, object.getId(), object.getType()) === furniture;
  })?.getId();
}

/** Direct-portal up to "Redirect which portal?", which is left open. */
async function redirectPrompt(f) {
  objectAction(f, 'direct-portal');
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]);
  f.conn.processTurnPackets();
  return core.MultiChatboxPrompt.getPending(f.p);
}

// rsprox 236/3952 tick 225: the menu with the destinations added on 25 February 2026 after Civitas illa Fortis.
// Ours: Troll Stronghold, Weiss and Boat are left out, as no teleport here sends a portal there.
const RECORDED_PORTAL_MENU = "Varrock|Lumbridge|Falador|Camelot|Ardougne|Yanille|Kharyrll|Lunar Isle|Senntisten|Annakarl|Waterbirth Island|Fishing Guild|Marim|Kourend Castle|Troll Stronghold|Catherby|Ghorrock|Carrallanger|Weiss|Arceuus Library|Draynor Manor|Battlefront|Mind Altar|Salve Graveyard|Fenkenstrain's Castle|West Ardougne|Harmony Island|Cemetery|Barrows|Ape Atoll Dungeon|Civitas illa Fortis|Trollheim|Paddewwa|Lassar|Dareeyak|Ourania|Barbarian Outpost|Port Khazard|Ice Plateau|Respawn|Boat|Cancel";
const OURS_LEFT_OUT = ['Troll Stronghold', 'Weiss', 'Boat'];

// rsprox 230/2852 (world 367): the rune notice (tick 397), "Redirect which portal?" (399), the destination menu (401),
// the current destination refused in a box (52), and a directed portal redirected straight from the pick: the runes,
// XP, human_use_scrying_pool, its shrink and synth 967, then the portal, the animation again and synth 968 two ticks
// later (410-412).
test('chamber: Direct-portal follows the recording, from the rune notice to the redirected portal', async t => {
  const f = actor(t, 'chamber');
  f.frame.destinations = ['arceuus library teleport'];
  const cost = setupCost(f, 'chamber', 'varrock teleport');
  const seen = record(t, f);
  objectAction(f, 'direct-portal');
  assert.deepEqual(seen.boxes, ['To direct a portal you need enough runes for <col=800000>100<col=000000> castings of that <col=000000>teleport spell. (Combination runes, pouches and staffs cannot be used.)']);
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]);
  f.conn.processTurnPackets();
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.p), { title: 'Redirect which portal?',
    options: ['1: Arceuus Library', '2: <str>No portal frame</str>', '3: <str>No portal frame</str>', 'Cancel'] });
  await prompt(f, /^redirect which portal\?$/i, /^1: /);
  const menu = f.scripts.findLast(args => args[0] === 217);
  assert.ok(menu.includes('Select a destination'));
  assert.equal(menu[menu.indexOf('Select a destination') + 1], RECORDED_PORTAL_MENU.split('|').filter(label => !OURS_LEFT_OUT.includes(label)).join('|'));
  await pickDestination(f, 'arceuus library teleport');
  assert.equal(seen.boxes.at(-1), 'That portal already leads there.');
  assert.deepEqual(f.frame.destinations, ['arceuus library teleport']);
  for (const [id, amount] of cost) assert.equal(f.p.getInventory().getAmount(id), amount);
  const xp = () => f.p.getSkillManager().getExperience(core.Skill.MAGIC), before = xp();
  await chamberMenu(f);
  await pickDestination(f, 'varrock teleport');
  assert.equal(core.MultiChatboxPrompt.getPending(f.p), null, 'no rune list or question');
  assert.deepEqual(f.frame.destinations, ['varrock teleport']);
  for (const [id] of cost) assert.equal(f.p.getInventory().getAmount(id), 0);
  assert.equal(xp() - before, 175);
  assert.deepEqual([seen.anims, seen.portalAnims, seen.sounds], [[3645], [3642], [967]]);
  for (let tick = 0; tick < 2; tick++) core.TaskManager.process();
  assert.deepEqual([seen.anims, seen.portalAnims, seen.sounds], [[3645, 3645], [3642], [967, 968]]);
  // Ours: Varrock's teak portal here is ObjectIdentifiers.VARROCK_PORTAL, the Varrock-first look
  // (poh_portal_teak_varrock_varrock1st, 33092), where 2852 tick 412 drew poh_portal_teak_varrock (13615).
  const varrock = Portals.houseDestinations().find(d => d.name === 'varrock teleport');
  assert.equal(drawnId(f), varrock.portalIds[0], 'the redirected portal stands');
});

// rsprox 230/2852 ticks 4138 (Lumbridge) and 4390, 230/2853 tick 8574: into an empty frame the new portal,
// human_use_scrying_pool and synth 968 all come on the pick, with no shrink and no 967.
test('chamber: an empty frame takes its portal on the pick, with synth 968 and no shrink', async t => {
  const f = actor(t, 'chamber');
  setupCost(f, 'chamber', 'lumbridge teleport');
  assert.equal(drawnId(f), core.CacheDefinitions.getLocId('poh_portal_teak_empty'));
  const seen = record(t, f);
  await chamberReady(f, 'lumbridge teleport');
  assert.deepEqual(f.frame.destinations, ['lumbridge teleport']);
  assert.equal(drawnId(f), core.CacheDefinitions.getLocId('poh_portal_teak_lumbridge'), 'the portal stands on the pick');
  assert.deepEqual([seen.anims, seen.portalAnims, seen.sounds], [[3645], [], [968]]);
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  assert.deepEqual([seen.anims, seen.portalAnims, seen.sounds], [[3645], [], [968]], 'nothing more follows');
});

// The redraw after a directed portal's pick is the house's, so a walk click in the next two ticks (which cancels the
// player's own tasks) still leaves the new portal standing.
test('chamber: a walk click after redirecting a portal does not stop it being redrawn', async t => {
  const f = actor(t, 'chamber');
  f.frame.destinations = ['arceuus library teleport'];
  setupCost(f, 'chamber', 'lumbridge teleport');
  const seen = record(t, f);
  await chamberReady(f, 'lumbridge teleport');
  assert.deepEqual(seen.sounds, [967]);
  const queue = f.p.getMovementQueue(), reset = queue.walkToReset.bind(queue);
  let resets = 0;
  t.mock.method(queue, 'walkToReset', () => { resets++; return reset(); });
  const at = f.p.getLocation();
  await f.conn.dispatch([{ type: 'move', worldX: at.getX() - 1, worldY: at.getY(), modifierFlags: 0, run: false }]);
  f.conn.processTurnPackets();
  assert.ok(resets > 0, 'the walk click cancelled the player\'s tasks');
  for (let tick = 0; tick < 2; tick++) core.TaskManager.process();
  assert.equal(drawnId(f), core.CacheDefinitions.getLocId('poh_portal_teak_lumbridge'), 'the new portal stands');
  assert.deepEqual([seen.anims, seen.sounds], [[3645, 3645], [967, 968]]);
});

// Wiki (Portal chamber, cost table): Trollheim is its own destination (law and fire runes, Eadgar's Ruse); Troll
// Stronghold is paid with stony basalt. The rev 236 portals for Trollheim are named poh_portal_<tier>_trollheim.
test('chamber: Trollheim is its own row, and its portal is the teak Trollheim portal', async t => {
  const f = actor(t, 'chamber'), q = questOf('eadgars_ruse');
  assert.ok(q);
  q.setStage(f.p, q.completionValue);
  const cost = setupCost(f, 'chamber', 'trollheim teleport');
  await chamberMenu(f);
  const menu = f.scripts.findLast(args => args[0] === 217), rows = menu[menu.indexOf('Select a destination') + 1].split('|');
  assert.equal(rows.includes('Troll Stronghold'), false, 'no Troll Stronghold row directs a Trollheim portal');
  await pickDestination(f, 'trollheim teleport');
  assert.deepEqual(f.frame.destinations, ['trollheim teleport']);
  for (const [id] of cost) assert.equal(f.p.getInventory().getAmount(id), 0);
  assert.equal(drawnId(f), core.CacheDefinitions.getLocId('poh_portal_teak_trollheim'));
  const pending = await redirectPrompt(f);
  assert.equal(pending.options[0], '1: Trollheim');
});

// rsprox 230/2852 ticks 2387 and 4116, 230/2853 tick 5671: the rune refusal is a message box, broken into lines.
test('chamber: too few runes for a portal is the recorded message box', async t => {
  const f = actor(t, 'chamber');
  const seen = record(t, f);
  await chamberReady(f, 'varrock teleport');
  assert.equal(seen.statements.at(-1), 'You do not have enough runes. To create a portal you need enough<br>runes for <col=800000>100<col=000000> castings of that teleport spell.<br>(Combination runes, pouches and staffs cannot be used.)');
  assert.equal(seen.boxes.at(-1), 'You do not have enough runes. To create a portal you need enough runes for <col=800000>100<col=000000> castings of that teleport spell. (Combination runes, pouches and staffs cannot be used.)');
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 229, 'a message box');
  assert.equal(f.frame.destinations, undefined);
  assert.deepEqual([seen.anims, seen.sounds], [[], []]);
});

// rsprox 230/2853 ticks 7091 and 7426, 236/3952 ticks 143 and 147: "Redirect which portal?" lists the three hotspots
// by number, a hotspot without a frame struck, and picking that row answers in a message box.
test('chamber: "Redirect which portal?" numbers the three hotspots and strikes one without a frame', async t => {
  const f = actor(t, 'chamber', { frames: { PORTAL_3: 'TEAK_PORTAL_FRAME', PORTAL_1: 'TEAK_PORTAL_FRAME' } });
  const third = Object.values(f.room.furnitureByLocation).find(value => value.hotspotKey === 'PORTAL_3');
  const first = Object.values(f.room.furnitureByLocation).find(value => value.hotspotKey === 'PORTAL_1');
  assert.ok(third && first);
  third.destinations = ['camelot teleport'];
  const seen = record(t, f);
  const pending = await redirectPrompt(f);
  assert.deepEqual(pending, { title: 'Redirect which portal?', options: ['1: Nowhere', '2: <str>No portal frame</str>', '3: Camelot', 'Cancel'] });
  await prompt(f, /^redirect which portal\?$/i, /^2: /);
  assert.equal(seen.boxes.at(-1), 'You should build a portal frame first.');
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 229, 'a message box');
  assert.notEqual(f.p.getInterfaceId(), core.CacheDefinitions.getInterfaceId('menu'), 'no destination menu');
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]);
  f.conn.processTurnPackets();
  setupCost(f, 'chamber', 'varrock teleport');
  await redirectPrompt(f);
  await prompt(f, /^redirect which portal\?$/i, /^3: /);
  await pickDestination(f, 'varrock teleport');
  assert.ok(third.destinations.length === 1 && third.destinations[0] === 'varrock teleport', 'row 3 directs the PORTAL_3 frame');
  assert.equal(first.destinations, undefined, 'the PORTAL_1 frame is untouched');
});

// The frames directed to these three have no Enter: their first two ops are the town and its diary alternate.
for (const [spell, town, alternate, diary, townTile, alternateTile, message] of [
  ['varrock teleport', 'varrock', 'grand exchange', 'varrock', [3213, 3424], [3163, 3478], 'medium, hard or elite tier of the Varrock'],
  ['camelot teleport', 'camelot', "seers' village", 'kandarin', [2757, 3478], [2726, 3484], 'hard or elite tier of the Kandarin'],
  ['watchtower teleport', 'watchtower', 'yanille', 'ardougne', null, [2583, 3095], 'hard or elite tier of the Ardougne'],
]) {
  for (const tier of ['TEAK', 'MAHOGANY', 'MARBLE']) {
    test(`${tier} portal to ${spell}: its own ops teleport, and the alternate asks for the diary reward`, async t => {
      const take = async (op, claimed) => {
        const f = actor(t, 'chamber', { frames: { PORTAL_1: `${tier}_PORTAL_FRAME` } });
        const data = Portals.houseDestinations().find(d => d.name === spell);
        f.frame.destinations = [spell];
        f.frame.displayObjectId = data.portalIds[['TEAK', 'MAHOGANY', 'MARBLE'].indexOf(tier)];
        f.house.rebuild(f.p, f.house.buildingMode);
        f.object = f.house.furnitureObjects.find(candidate => candidate.getId() === f.frame.displayObjectId);
        assert.ok(f.object, 'the directed portal is drawn');
        const emit = PM.emitCustomEvent.bind(PM);
        const mock = t.mock.method(PM, 'emitCustomEvent', (name, request) => {
          if (name !== 'diary:is-reward-claimed') return emit(name, request);
          request.claimed = claimed && request.diary === diary;
        });
        const sent = [], send = f.p.sendMessage.bind(f.p);
        t.mock.method(f.p, 'sendMessage', text => { sent.push(text); return send(text); });
        objectAction(f, op);
        mock.mock.restore();
        for (let tick = 0; tick < 8; tick++) core.TaskManager.process();
        return { f, sent, at: [f.p.getLocation().getX(), f.p.getLocation().getY()] };
      };
      const near = (at, tile, what) => assert.ok(Math.abs(at[0] - tile[0]) <= 2 && Math.abs(at[1] - tile[1]) <= 2, `${what}: ${at}`);
      const inHouse = f => Instance.PlayerHouseInstance.isAllocationLocation(f.p.getLocation());
      const first = await take(town, false);
      assert.ok(!inHouse(first.f), `${town} leaves the house: ${first.at}`);
      if (townTile) near(first.at, townTile, town);
      const refused = await take(alternate, false);
      assert.ok(inHouse(refused.f), `refused: ${refused.at}`);
      assert.ok(refused.sent.some(text => text.includes(message)), refused.sent.join('|'));
      const second = await take(alternate, true);
      assert.ok(!inHouse(second.f), `${alternate} leaves the house: ${second.at}`);
      near(second.at, alternateTile, alternate);
    });
  }
}
