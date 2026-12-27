// The portal nexus Teleport Menu: Scry Mode, its refusals, and where teleports land (nexus and portal frames).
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
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
let core, House, Instance, Nexus, Portals, yanillePortal, scryVarbit;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
  House = require('../plugins/skills/construction/House.Construction');
  Instance = require('../plugins/skills/construction/Instance.Construction');
  Nexus = require('../plugins/skills/construction/Nexus.Construction');
  Portals = require('../plugins/skills/construction/Portals.Construction');
  yanillePortal = require('../plugins/skills/construction/Estate.Construction').HOUSE_LOCATIONS.find(entry => entry.id === 6).portal;
  scryVarbit = core.CacheDefinitions.getVarbitId('poh_nexus_tele_scry_mode');
});
after(() => PM.emitServerShutdown({}));

let actorIndex = 0;
function connect(t, name) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const conn = new ClientConnection(channel); conn.player = p;
  p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => {
    const taskIndex = p.getIndex();
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally {
      try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); }
      core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(taskIndex);
    }
  });
  return { p, conn };
}

/** An owner in their Yanille house with a marble nexus (or a teak portal frame) and the given slots. */
function actor(t, { slots = [], frame = false } = {}) {
  const { p, conn } = connect(t, `pohscry${++actorIndex}`);
  const messages = [];
  const send = p.sendMessage.bind(p);
  p.sendMessage = (message, ...rest) => { messages.push(message); return send(message, ...rest); };
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  save.rooms[1][4][6] = frame
    ? { roomKey: 'PORTAL_CHAMBER', rotation: 0, furniture: { PORTAL_1: 'TEAK_PORTAL_FRAME', TELEPORT_FOCUS: 'TELEPORT_FOCUS' } }
    : { roomKey: 'PORTAL_NEXUS', rotation: 0, furniture: { PORTAL_NEXUS: 'MARBLE_PORTAL_NEXUS' } };
  p.setAttribute('construction:house', save);
  p.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevel(core.Skill.MAGIC, 99, false);
  p.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, 99, false).setCurrentLevel(core.Skill.CONSTRUCTION, 99, false);
  const portalAt = new core.Location(2542, 3097, 0);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  const portal = new GameObject(yanillePortal, portalAt, 10, 2, null);
  const definition = ObjectDefinition.forPlayer(yanillePortal, p) ?? ObjectDefinition.forId(yanillePortal);
  assert.equal(PM.emitObjectInteraction({ player: p, object: portal, objectId: yanillePortal, definition, clickType: 2,
    location: { x: 2542, y: 3097, z: 0 }, sourceLocation: { x: 2542, y: 3096, z: 0 }, handled: false }), true);
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  const house = House.houseFor(p);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  const room = house.save.rooms[1][4][6];
  const furnishing = Object.values(room.furnitureByLocation).find(f => f.hotspotKey === (frame ? 'PORTAL_1' : 'PORTAL_NEXUS'));
  const object = house.furnitureObjects.find(candidate => {
    const at = candidate.getLocation();
    return house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, candidate.getId(), candidate.getType()) === furnishing;
  });
  assert.ok(object);
  if (!frame) p.setAttribute('construction:nexus', { slots: slots.map(idOf), left: 0 });
  return { p, conn, house, furnishing, object, messages };
}

const idOf = name => [...Nexus.destinations().values()].find(d => d.spellName === name || d.name === name).id;

function objectAction(f, action) {
  const at = f.object.getLocation(), id = f.object.getId();
  f.p.moveTo(new core.Location(at.getX() - 1, at.getY(), at.getZ())); f.p.setNeedsPlacement(false);
  const definition = ObjectDefinition.forPlayer(id, f.p) ?? ObjectDefinition.forId(id);
  const index = definition.getInteractions().findIndex(s => s?.toLowerCase() === action);
  assert.notEqual(index, -1, `real cache action ${action}`);
  const source = f.p.getLocation();
  assert.equal(PM.emitObjectInteraction({ player: f.p, object: f.object, objectId: id, definition, clickType: index + 1,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() },
    sourceLocation: { x: source.getX(), y: source.getY(), z: source.getZ() }, handled: false }), true);
}

async function pause(f, component, sub = -1) {
  const widgetId = core.CacheDefinitions.getComponentId(`telenexus_teleport:${component}`);
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: sub }]);
  f.conn.processTurnPackets();
}

async function continueBox(f) {
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 2, childIndex: -1 }]);
  f.conn.processTurnPackets();
}

async function scryOn(f) {
  objectAction(f, 'teleport menu');
  await pause(f, 'options_layer', 3);
  assert.equal(f.p.getPacketSender().getVarbit(scryVarbit), 1);
  assert.equal(f.p.getInterfaceId(), core.CacheDefinitions.getInterfaceId('telenexus_teleport'), 'the menu opens again');
}

const at = f => [f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()];
const within = (tile, centre, radius) => tile[2] === centre[2]
  && Math.abs(tile[0] - centre[0]) <= radius && Math.abs(tile[1] - centre[1]) <= radius;

test('Scry Mode: the toggle sets the varbit, makes the nexus icon clickable and is kept', async t => {
  const f = actor(t, { slots: ['lumbridge teleport'] });
  const sender = f.p.getPacketSender(), flags = [];
  const range = sender.sendInterfaceFlagsRange.bind(sender);
  t.mock.method(sender, 'sendInterfaceFlagsRange', (uid, ...args) => { flags.push([uid, ...args]); return range(uid, ...args); });
  await scryOn(f);
  const model = core.CacheDefinitions.getComponentId('telenexus_teleport:nexus_model');
  assert.ok(flags.some(([uid, from, to]) => uid === model && from === -1 && to === -1));
  assert.equal(f.p.getAttribute('construction:nexus-scry'), 1);
  await pause(f, 'options_layer', 2);
  assert.equal(f.p.getPacketSender().getVarbit(scryVarbit), 0);
  assert.equal(f.p.getAttribute('construction:nexus-scry'), 0);
});

test('Scry Mode: a pick views the destination, then counts the players there and comes back', async t => {
  const f = actor(t, { slots: ['varrock teleport', 'lumbridge teleport'] });
  await scryOn(f);
  await pause(f, 'rows1', 1);
  assert.equal(House.houseFor(f.p), null, 'the view is outside the house');
  assert.deepEqual(at(f), [3219, 3217, 0]);
  assert.equal(f.p.getPacketSender().isChatboxInterface(229), true);
  // rsprox 2901 tick 552 / 2899 tick 1036: the view tick hides the player and transforms them into NPC 716.
  assert.equal(f.p.isAppearanceHidden(), true);
  assert.equal(f.p.getNpcTransformationId(), 716);
  core.TaskManager.process();
  // 2901 tick 555: still hidden, transform cleared.
  assert.equal(f.p.isAppearanceHidden(), true);
  assert.equal(f.p.getNpcTransformationId(), -1);
  const overlay = core.CacheDefinitions.getInterfaceId('poh_scrying_pool');
  assert.ok(overlay > 0);
  await continueBox(f);
  assert.ok(f.messages.includes('You see no adventurers in the area.'), f.messages.join(' | '));
  for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
  assert.ok(House.houseFor(f.p), 'back in the house');
  // 2901 tick 557: visible again.
  assert.equal(f.p.isAppearanceHidden(), false);
  assert.equal(f.p.getNpcTransformationId(), -1);
  assert.equal(f.p.isUntargetable(), false);
});

test('Scry Mode: a player hidden before the view stays hidden afterwards', async t => {
  const f = actor(t, { slots: ['lumbridge teleport'] });
  f.p.setAppearanceHidden(true);
  f.p.setNpcTransformationId(1);
  await scryOn(f);
  await pause(f, 'rows1', 0);
  assert.equal(f.p.isAppearanceHidden(), true);
  await continueBox(f);
  for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
  assert.ok(House.houseFor(f.p), 'back in the house');
  assert.equal(f.p.isAppearanceHidden(), true);
  assert.equal(f.p.getNpcTransformationId(), 1);
});

test('Scry Mode: the view closes the side tabs and ignores a world click', async t => {
  const f = actor(t, { slots: ['lumbridge teleport'] });
  const sender = f.p.getPacketSender(), closed = [];
  const closeSub = sender.closeSubInterface.bind(sender);
  t.mock.method(sender, 'closeSubInterface', (uid, ...rest) => { closed.push(uid); return closeSub(uid, ...rest); });
  await scryOn(f);
  await pause(f, 'rows1', 0);
  // rsprox 2901 tick 552: combat, skills, inventory and the other side tabs close.
  assert.ok(closed.includes((161 << 16) | 76), JSON.stringify(closed));
  assert.equal(f.p.isUntargetable(), true);
  const viewAt = at(f);
  await f.conn.dispatch([{ type: 'move', worldX: viewAt[0] + 1, worldY: viewAt[1], modifierFlags: 0, run: false }]);
  f.conn.processTurnPackets();
  core.TaskManager.process();
  assert.deepEqual(at(f), viewAt);
  await continueBox(f);
  for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
  assert.ok(House.houseFor(f.p), 'back in the house');
  assert.equal(f.p.isUntargetable(), false);
});

test('Scry Mode: a death during the view ends it and shows the player', async t => {
  const f = actor(t, { slots: ['lumbridge teleport'] });
  f.p.setAppearanceHidden(true);
  f.p.setNpcTransformationId(1);
  await scryOn(f);
  await pause(f, 'rows1', 0);
  assert.equal(f.p.isAppearanceHidden(), true);
  f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false);
  f.p.appendDeath();
  assert.equal(f.p.isAppearanceHidden(), false);
  assert.equal(f.p.getNpcTransformationId(), -1);
  for (let tick = 0; tick < 50; tick++) core.TaskManager.process();
  assert.equal(f.p.isAppearanceHidden(), false, 'and stays shown');
  assert.equal(f.p.isDyingReturn(), false, 'a safe death, by the house\'s rules');
  assert.ok(f.p.getHitpoints() > 0);
});

for (const wait of [0, 1, 2, 3]) {
  test(`Scry Mode: a pick ${wait} ticks into a teleport starts no view`, async t => {
    const f = actor(t, { slots: ['lumbridge teleport'] });
    const tablet = core.ItemIdentifiers.VARROCK_TELEPORT;
    f.p.getInventory().add(new core.Item(tablet, 1), false);
    await scryOn(f);
    await f.conn.dispatch([{ type: 'inventory_action', widgetId: 3214, slot: 0, itemId: tablet, optionIndex: 0, option: 'Break' }]);
    f.conn.processTurnPackets();
    assert.equal(f.p.isTeleportingReturn(), true, 'the tablet is broken');
    for (let tick = 0; tick < wait; tick++) core.TaskManager.process();
    await pause(f, 'nexus_model');
    for (let tick = 0; tick < 8; tick++) { core.TaskManager.process(); PM.emitPlayerProcess({ player: f.p }); }
    assert.ok(within(at(f), [3213, 3424, 0], 5), at(f).join());
    assert.equal(f.p.isUntargetable(), false);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  });
}

test('Scry Mode: other players near the view are counted', async t => {
  const f = actor(t, { slots: ['falador teleport'] });
  const others = [connect(t, `pohscryx${++actorIndex}`), connect(t, `pohscryy${++actorIndex}`)];
  for (const { p } of others) { p.moveTo(new core.Location(2962, 3383, 0)); p.setNeedsPlacement(false); }
  await scryOn(f);
  await pause(f, 'rows1', 0);
  assert.deepEqual(at(f), [2960, 3385, 0]);
  assert.equal(f.p.isAppearanceHidden(), true);
  await continueBox(f);
  assert.ok(f.messages.includes('You see 2 adventurers in the area.'), f.messages.join(' | '));
});

test('Scry Mode: the alternates and the nexus icon view their places', async t => {
  const f = actor(t, { slots: ['varrock teleport', 'camelot teleport'] });
  f.p.setAttribute('achievement-diaries:rewards', { kandarin: ['hard'] });
  await scryOn(f);
  await pause(f, 'rows2', 1);
  assert.deepEqual(at(f), [2724, 3487, 0], "Seers' Village");
  await continueBox(f);
  for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
  objectAction(f, 'teleport menu');
  await pause(f, 'nexus_model');
  assert.deepEqual(at(f), [2544, 3096, 0], 'the house portal');
});

test('Scry Mode: building mode refuses it and a Wilderness destination only counts players', async t => {
  const f = actor(t, { slots: ['varrock teleport', 'ghorrock teleport'] });
  await scryOn(f);
  f.house.buildingMode = true;
  await pause(f, 'rows1', 0);
  assert.ok(f.messages.includes('You cannot use the scrying function while in building mode.'));
  assert.equal(f.p.getInterfaceId(), -1);
  assert.ok(House.houseFor(f.p), 'still in the house');
  f.house.buildingMode = false;
  objectAction(f, 'teleport menu');
  await pause(f, 'key_listeners', 1);
  assert.ok(f.messages.includes('You see no adventurers in the area.'));
  assert.equal(f.p.getInterfaceId(), -1);
  assert.ok(House.houseFor(f.p), 'no view of the Wilderness');
});

// rsprox 239/04260: Teleport Menu rows and keys are enabled 0-40 (rev 230 captures used 0-30).
test('nexus Teleport Menu enables destination rows 0-40', async t => {
  const f = actor(t, { slots: ['lumbridge teleport'] });
  const sender = f.p.getPacketSender(), flags = [];
  const range = sender.sendInterfaceFlagsRange.bind(sender);
  t.mock.method(sender, 'sendInterfaceFlagsRange', (uid, ...args) => { flags.push([uid, ...args]); return range(uid, ...args); });
  objectAction(f, 'teleport menu');
  const rows = core.CacheDefinitions.getComponentId('telenexus_teleport:rows1');
  const keys = core.CacheDefinitions.getComponentId('telenexus_teleport:key_listeners');
  assert.ok(flags.some(([uid, from, to]) => uid === rows && from === 0 && to === 40), JSON.stringify(flags));
  assert.ok(flags.some(([uid, from, to]) => uid === keys && from === 0 && to === 40), JSON.stringify(flags));
});

test('nexus teleports land anywhere in the spell\'s 5x5 square', async t => {
  const tiles = new Set();
  for (let i = 0; i < 12; i++) {
    const f = actor(t, { slots: ['varrock teleport'] });
    objectAction(f, 'teleport menu');
    await pause(f, 'rows1', 0);
    assert.equal(House.houseFor(f.p), null);
    assert.ok(within(at(f), [3213, 3424, 0], 2), at(f).join(','));
    tiles.add(at(f).join(','));
  }
  assert.ok(tiles.size > 1, 'not always the centre tile');
});

test('nexus alternates land in their own squares; Yanille on its tile', async t => {
  const expected = [[0, [3163, 3478, 0], 2], [1, [2726, 3484, 0], 2], [2, [2583, 3095, 0], 0]];
  for (const [sub, centre, radius] of expected) {
    const f = actor(t, { slots: ['varrock teleport', 'camelot teleport', 'watchtower teleport'] });
    f.p.setAttribute('achievement-diaries:rewards', { varrock: ['medium'], kandarin: ['hard'], ardougne: ['hard'] });
    objectAction(f, 'teleport menu');
    await pause(f, 'rows2', sub);
    assert.ok(within(at(f), centre, radius), `${sub}: ${at(f).join(',')}`);
  }
});

// rsprox_transcripts/227/910262.txt tick 12262: directing a portal to an Arceuus teleport before speaking to Tyss.
test('an Arceuus destination is refused until the owner has spoken to Tyss', t => {
  const f = actor(t, { frame: true });
  for (const [id, amount] of [[563, 100], [566, 100], [565, 100]]) f.p.getInventory().add(new core.Item(id, amount), false);
  f.messages.length = 0;
  assert.equal(Portals.configureHouseDestination(f.p, f.house, f.furnishing, 'barrows teleport'), false);
  assert.deepEqual(f.messages, ["You can't create this portal to get to get to Barrows", 'You need to speak to Tyss at the Dark Altar to use Arceuus magic.']);
  assert.equal(f.p.getInventory().getAmount(563), 100, 'nothing paid');
  f.p.setAttribute('tyss:arceuus-spellbook-unlocked', true);
  f.messages.length = 0;
  // After Tyss, the teleport's own quest is what is left (Priest in Peril for Barrows).
  assert.equal(Portals.configureHouseDestination(f.p, f.house, f.furnishing, 'barrows teleport'), false);
  assert.deepEqual(f.messages, ['You need to complete Priest in Peril to direct this teleport.']);
});

test('portal frames land anywhere in the spell\'s 5x5 square', async t => {
  const tiles = new Set();
  for (let i = 0; i < 12; i++) {
    const f = actor(t, { frame: true });
    for (const [id, amount] of [[563, 100], [556, 300], [557, 100]]) f.p.getInventory().add(new core.Item(id, amount), false);
    assert.equal(Portals.configureHouseDestination(f.p, f.house, f.furnishing, 'lumbridge teleport'), true);
    // The directed portal stands two ticks after it is directed (rsprox 2852 ticks 410-412).
    for (let tick = 0; tick < 2; tick++) core.TaskManager.process();
    f.object = f.house.furnitureObjects.find(candidate => {
      const where = candidate.getLocation();
      return f.house.getFurnitureAt({ x: where.getX(), y: where.getY(), z: where.getZ() }, candidate.getId(), candidate.getType()) === f.furnishing;
    });
    objectAction(f, 'enter');
    const pending = core.MultiChatboxPrompt.getPending(f.p);
    assert.ok(pending);
    const index = pending.options.findIndex(s => s === 'lumbridge teleport');
    assert.notEqual(index, -1, pending.options.join(','));
    await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }]);
    f.conn.processTurnPackets();
    for (let tick = 0; tick < 6; tick++) core.TaskManager.process();
    assert.ok(within(at(f), [3221, 3218, 0], 2), at(f).join(','));
    tiles.add(at(f).join(','));
  }
  assert.ok(tiles.size > 1, 'not always the centre tile');
  assert.equal(typeof Portals.landingTile, 'function');
});

// Client script 2674 retains locked alternate placeholders in configured slot order;
// script 2664 checks the viewer's claimed reward rather than task completion alone.
const alternateCases = [
  ['varrock teleport', 'varrock', 'medium', 151, [3163, 3478, 0], 2],
  ['camelot teleport', 'kandarin', 'hard', 154, [2726, 3484, 0], 2],
  ['watchtower teleport', 'ardougne', 'hard', 156, [2583, 3095, 0], 0],
];
for (const [base, diary, tier, alternate, centre, radius] of alternateCases) {
  test(`nexus ${diary}: locked forged row and key preserve house and saved state`, async t => {
    for (const component of ['rows2', 'extra_key_listeners']) {
      const f = actor(t, { slots: [base] });
      const state = f.p.getAttribute('construction:nexus');
      objectAction(f, 'teleport menu'); const menuAt = at(f); f.messages.length = 0;
      await pause(f, component, 0);
      assert.equal(House.houseFor(f.p), f.house); assert.deepEqual(at(f), menuAt);
      assert.equal(f.p.getAttribute('construction:nexus'), state);
      assert.equal(f.p.getInterfaceId(), core.CacheDefinitions.getInterfaceId('telenexus_teleport'));
      assert.equal(f.messages.length, 0);
    }
  });
  test(`nexus ${diary}: minimum and higher claimed rewards unlock singleton alternate row zero`, async t => {
    for (const claimed of [tier, 'elite']) {
      const f = actor(t, { slots: [base] });
      f.p.setAttribute('achievement-diaries:rewards', { [diary]: [claimed] });
      objectAction(f, 'teleport menu'); await pause(f, 'rows2', 0);
      assert.equal(House.houseFor(f.p), null); assert.ok(within(at(f), centre, radius));
    }
  });
  test(`nexus ${diary}: persisted invalid default is preserved and unlocked default uses real coordinate event`, t => {
    for (const unlocked of [false, true]) {
      const f = actor(t, { slots: [base] });
      const state = { slots: [idOf(base)], left: alternate }; f.p.setAttribute('construction:nexus', state);
      if (unlocked) f.p.setAttribute('achievement-diaries:rewards', { [diary]: [tier] });
      objectAction(f, 'teleport'); for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
      assert.equal(f.p.getAttribute('construction:nexus'), state);
      if (unlocked) { assert.equal(House.houseFor(f.p), null); assert.ok(within(at(f), centre, radius)); }
      else assert.equal(House.houseFor(f.p), f.house);
    }
  });
}

test('nexus completed-but-unclaimed diary does not unlock an alternate', async t => {
  const f = actor(t, { slots: ['varrock teleport'] });
  const diary = require('../plugins/achievements/diaries/Data.AchievementDiaries').BY_KEY.get('varrock');
  f.p.setAttribute('achievement-diaries:tasks', { varrock: diary.tiers.medium.tasks.map(task => task.key) });
  const complete = { player: f.p, diary: 'varrock', tier: 'medium', complete: false }; PM.emitCustomEvent('diary:is-complete', complete);
  assert.equal(complete.complete, true);
  objectAction(f, 'teleport menu'); await pause(f, 'rows2', 0); assert.equal(House.houseFor(f.p), f.house);
});

test('nexus alternate index follows reordered slots, including locked placeholders', async t => {
  const f = actor(t, { slots: ['watchtower teleport', 'varrock teleport', 'camelot teleport'] });
  f.p.setAttribute('achievement-diaries:rewards', { varrock: ['elite'] });
  objectAction(f, 'teleport menu'); await pause(f, 'rows2', 0); assert.equal(House.houseFor(f.p), f.house);
  await pause(f, 'rows2', 1); assert.ok(within(at(f), [3163, 3478, 0], 2));
});

test('nexus forged absent-parent alternate cannot travel even with all rewards', async t => {
  const f = actor(t, { slots: ['lumbridge teleport'] });
  f.p.setAttribute('achievement-diaries:rewards', { varrock: ['elite'], kandarin: ['elite'], ardougne: ['elite'] });
  objectAction(f, 'teleport menu'); for (const sub of [0,1,2]) await pause(f, 'rows2', sub);
  assert.equal(House.houseFor(f.p), f.house);
  f.p.setAttribute('construction:nexus', { slots: [idOf('lumbridge teleport')], left: 151 });
  objectAction(f, 'teleport'); for(let i=0;i<3;i++)core.TaskManager.process(); assert.equal(House.houseFor(f.p), f.house);
});

test('nexus guest uses their own rewards and the host destinations, not host rewards or the guest slots', async t => {
  const host = actor(t, { slots: ['varrock teleport'] });
  host.p.setAttribute('achievement-diaries:rewards', { varrock: ['elite'] });
  host.p.setAttribute('construction:nexus', { slots: [idOf('varrock teleport')], left: 151 });
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  p.moveTo(new core.Location(2542,3096,0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  assert.equal(House.houseFor(p), host.house);
  p.setAttribute('construction:nexus', { slots: [idOf('lumbridge teleport')], left: 0 });
  const guest = { ...host, p, conn };
  objectAction(guest, 'teleport menu'); await pause(guest, 'rows2', 0); assert.equal(House.houseFor(p), host.house);
  p.setAttribute('achievement-diaries:rewards', { varrock: ['medium'] });
  host.p.setAttribute('achievement-diaries:rewards', {});
  await pause(guest, 'rows2', 0); assert.equal(House.houseFor(p), null); assert.ok(within(at(guest), [3163,3478,0], 2));
});

test('nexus guest sees the host destinations and left-click option', t => {
  const host = actor(t, { slots: ['varrock teleport'] });
  const varrock = idOf('varrock teleport');
  host.p.setAttribute('construction:nexus', { slots: [varrock], left: varrock });
  const { p } = connect(t, `pohscryguest${++actorIndex}`);
  const lumbridge = idOf('lumbridge teleport');
  p.setAttribute('construction:nexus', { slots: [lumbridge], left: lumbridge });
  const slot1 = core.CacheDefinitions.getVarbitId('poh_nexus_tele_1');
  const leftClick = core.CacheDefinitions.getVarbitId('poh_nexus_left_click');
  p.getPacketSender().sendVarbit(slot1, lumbridge);
  p.getPacketSender().sendVarbit(leftClick, lumbridge);
  const sent = [];
  const sender = p.getPacketSender(), sendObject = sender.sendObject.bind(sender);
  t.mock.method(sender, 'sendObject', (object, ops, opFlags) => { sent.push({ id: object.getId(), ops, opFlags }); return sendObject(object, ops, opFlags); });
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  assert.equal(House.houseFor(p), host.house);
  assert.equal(p.getPacketSender().getVarbit(slot1), lumbridge);
  assert.equal(p.getPacketSender().getVarbit(leftClick), lumbridge);
  assert.ok(sent.some(entry => entry.id === host.object.getId() && entry.ops?.[0] === 'Varrock'), JSON.stringify(sent));
  assert.deepEqual(p.getAttribute('construction:nexus'), { slots: [lumbridge], left: lumbridge });
});

test('nexus guest Teleport Menu lists the host destinations', async t => {
  const host = actor(t, { slots: ['varrock teleport'] });
  const varrock = idOf('varrock teleport');
  host.p.setAttribute('construction:nexus', { slots: [varrock], left: varrock });
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  p.setAttribute('construction:nexus', { slots: [idOf('lumbridge teleport')], left: 0 });
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  const guest = { ...host, p, conn };
  objectAction(guest, 'teleport menu');
  assert.equal(p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_tele_1_temp')), varrock);
  await pause(guest, 'rows1', 0);
  assert.equal(House.houseFor(p), null);
});

test('nexus guest left-click uses the host destination', t => {
  const host = actor(t, { slots: ['lumbridge teleport'] });
  const lumbridge = idOf('lumbridge teleport');
  host.p.setAttribute('construction:nexus', { slots: [lumbridge], left: lumbridge });
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  const varrock = idOf('varrock teleport');
  p.setAttribute('construction:nexus', { slots: [varrock], left: varrock });
  const slot1 = core.CacheDefinitions.getVarbitId('poh_nexus_tele_1');
  const leftClick = core.CacheDefinitions.getVarbitId('poh_nexus_left_click');
  p.getPacketSender().sendVarbit(slot1, varrock);
  p.getPacketSender().sendVarbit(leftClick, varrock);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  const guest = { ...host, p, conn };
  objectAction(guest, 'teleport');
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  assert.equal(House.houseFor(p), null);
  assert.equal(p.getPacketSender().getVarbit(slot1), varrock);
  assert.equal(p.getPacketSender().getVarbit(leftClick), varrock);
});

test('nexus guest menu pick uses the slots the menu opened with', async t => {
  const host = actor(t, { slots: ['varrock teleport', 'falador teleport'] });
  const varrock = idOf('varrock teleport'), falador = idOf('falador teleport');
  host.p.setAttribute('construction:nexus', { slots: [varrock, falador], left: 0 });
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  const guest = { ...host, p, conn };
  objectAction(guest, 'teleport menu');
  host.p.setAttribute('construction:nexus', { slots: [falador, varrock], left: 0 });
  await pause(guest, 'rows1', 0);
  assert.equal(House.houseFor(p), null);
  const landing = Nexus.destinations().get(varrock).tile;
  assert.ok(within(at(guest), [landing.getX(), landing.getY(), landing.getZ()], 3));
});

test('nexus guest menu pick does not use a destination the owner has removed', async t => {
  const host = actor(t, { slots: ['varrock teleport'] });
  const varrock = idOf('varrock teleport');
  host.p.setAttribute('construction:nexus', { slots: [varrock], left: 0 });
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  const guest = { ...host, p, conn };
  objectAction(guest, 'teleport menu');
  host.p.setAttribute('construction:nexus', { slots: [], left: 0 });
  await pause(guest, 'rows1', 0);
  assert.equal(House.houseFor(p), host.house);
});

test('nexus guest alternate pick uses the slots the menu opened with', async t => {
  const host = actor(t, { slots: ['varrock teleport', 'camelot teleport'] });
  const varrock = idOf('varrock teleport'), camelot = idOf('camelot teleport');
  host.p.setAttribute('construction:nexus', { slots: [varrock, camelot], left: 0 });
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  p.setAttribute('achievement-diaries:rewards', { varrock: ['medium'] });
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  const guest = { ...host, p, conn };
  objectAction(guest, 'teleport menu');
  host.p.setAttribute('construction:nexus', { slots: [camelot, varrock], left: 0 });
  await pause(guest, 'rows2', 0);
  assert.equal(House.houseFor(p), null);
  assert.ok(within(at(guest), [3163, 3478, 0], 2));
});

test('nexus guest Configuration is refused with the portal line and the nexus tier', t => {
  const host = actor(t, { slots: ['varrock teleport'] });
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  const messages = [];
  const send = p.sendMessage.bind(p);
  p.sendMessage = (message, ...rest) => { messages.push(message); return send(message, ...rest); };
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  const guest = { ...host, p, conn };
  objectAction(guest, 'configuration');
  assert.deepEqual(messages, ['This is not your portal to configure.']);
  assert.equal(p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('poh_nexus_id')), 1);
  assert.notEqual(p.getInterfaceId(), core.CacheDefinitions.getInterfaceId('telenexus'));
  assert.equal(House.houseFor(p), host.house);
});

test('nexus guest left-click of a diary alternate they lack opens the Teleport Menu', t => {
  const host = actor(t, { slots: ['varrock teleport'] });
  host.p.setAttribute('construction:nexus', { slots: [idOf('varrock teleport')], left: 151 });
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  const guest = { ...host, p, conn };
  objectAction(guest, 'teleport');
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  assert.equal(House.houseFor(p), host.house);
  assert.equal(p.getInterfaceId(), core.CacheDefinitions.getInterfaceId('telenexus_teleport'));
});
async function configAction(f, name, slot = -1) {
  const widgetId = core.CacheDefinitions.getComponentId(`telenexus:${name}`);
  await f.conn.dispatch([{ type: 'widget_action', widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot }]);
  f.conn.processTurnPackets();
}
async function selectConfigBase(f) {
  objectAction(f, 'configuration');
  const sourceWidgetId = core.CacheDefinitions.getComponentId('telenexus:slotted_list');
  const targetWidgetId = core.CacheDefinitions.getComponentId('telenexus:click_layer');
  await f.conn.dispatch([{type:'widget_action',sourceWidgetId,sourceSlot:1,targetWidgetId,targetSlot:-1}]); f.conn.processTurnPackets();
}
test('nexus configuration rejects locked alternate radio and commits only authorized choices', async t => {
 for (const [base,diary,tier,alternate] of alternateCases) {
  const f=actor(t,{slots:[base]});await selectConfigBase(f);
  await configAction(f,'radio_button_options',3);await configAction(f,'telenexus_donebutton');
  assert.deepEqual(f.p.getAttribute('construction:nexus'),{slots:[idOf(base)],left:idOf(base)});
  f.p.setAttribute('achievement-diaries:rewards',{[diary]:[tier]});await selectConfigBase(f);
  await configAction(f,'radio_button_options',3);await configAction(f,'telenexus_donebutton');
  assert.equal(f.p.getAttribute('construction:nexus').left,alternate);
  // Reward changes between selection and commit are an adversarial boundary, not a monotonic normal diary route.
  await selectConfigBase(f);await configAction(f,'radio_button_options',3);
  const saved=f.p.getAttribute('construction:nexus');f.p.setAttribute('achievement-diaries:rewards',{});
  await configAction(f,'telenexus_donebutton');assert.equal(f.p.getAttribute('construction:nexus'),saved);
 }
});
test('nexus final delayed teleport rechecks reward eligibility before exiting', t=>{
 const f=actor(t,{slots:['camelot teleport']});const saved={slots:[idOf('camelot teleport')],left:154};
 f.p.setAttribute('construction:nexus',saved);f.p.setAttribute('achievement-diaries:rewards',{kandarin:['hard']});
 objectAction(f,'teleport');f.p.setAttribute('achievement-diaries:rewards',{});
 for(let i=0;i<3;i++)core.TaskManager.process();assert.equal(House.houseFor(f.p),f.house);assert.equal(f.p.getAttribute('construction:nexus'),saved);
});

// Boat and Last Boat go to the player's own moored boat, chosen in the boat selection (934) as for the spell. Not captured.
const BOAT_SELECTION = 934, BOAT_BUSY = 12393;
const NO_FOCUS = 'Your boat needs to have a greater teleport focus on it for you to do that.';

function moor(p, slot, dock, focus = 'Greater teleport focus') {
  const { facilityNamed, setFacility } = require('../plugins/skills/sailing/BoatFacilities.Sailing');
  const boat = { slot, type: 'sloop', name: [], cargo: [], location: { kind: 'docked', dock } };
  setFacility(boat, 0, facilityNamed(focus));
  p.getSailing().boats.push(boat);
  return boat;
}

const dockTile = id => { const { landing } = core.Sailing.getDock(id); return [landing.x, landing.y, landing.z]; };
const busyVarbit = p => p.getPacketSender().getVarbit(BOAT_BUSY) || 0;

async function chooseBoat(f, slot) {
  await f.conn.dispatch([{ type: 'dialogue_continue', widgetId: (BOAT_SELECTION << 16) | 5, childIndex: slot + 1 }]);
  f.conn.processTurnPackets();
}

function visitor(t, host) {
  const { p, conn } = connect(t, `pohscryguest${++actorIndex}`);
  const messages = [], send = p.sendMessage.bind(p);
  p.sendMessage = (message, ...rest) => { messages.push(message); return send(message, ...rest); };
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  House.visitHouse(p, host.p.getUsername(), 6);
  assert.equal(House.houseFor(p) === host.house, true);
  return { ...host, p, conn, messages };
}

test("nexus Boat: the owner picks a boat and leaves the house for its dock; Last Boat goes to the one last teleported to", async t => {
  const f = actor(t, { slots: ['teleport to boat'] });
  moor(f.p, 0, 'port_sarim'); moor(f.p, 1, 'catherby'); moor(f.p, 2, 'musa_point', 'Teleport focus');
  objectAction(f, 'teleport menu');
  await pause(f, 'rows1', 0);
  assert.equal(f.p.getInterfaceId(), BOAT_SELECTION);
  assert.equal(House.houseFor(f.p) === f.house, true, 'nobody leaves before the choice');
  await chooseBoat(f, 2);
  assert.equal(House.houseFor(f.p) === f.house, true, 'a boat without the greater focus is refused');
  assert.ok(f.messages.includes("You can't choose that boat at the moment."));
  assert.equal(busyVarbit(f.p), 0);
  objectAction(f, 'teleport menu');
  await pause(f, 'rows1', 0);
  await chooseBoat(f, 1);
  assert.equal(House.houseFor(f.p) === null, true);
  assert.deepEqual(at(f), dockTile('catherby'));
  assert.equal(busyVarbit(f.p), 0);
  assert.equal(f.p.getInterfaceId() === BOAT_SELECTION, false);
  assert.equal(f.p.getAttribute('sailing:last-teleported-boat'), 1);

  const again = actor(t, { slots: ['teleport to boat'] });
  moor(again.p, 0, 'port_sarim'); moor(again.p, 1, 'catherby');
  again.p.setAttribute('sailing:last-teleported-boat', 1);
  objectAction(again, 'teleport menu');
  await pause(again, 'rows2', 0);
  assert.equal(House.houseFor(again.p) === null, true);
  assert.deepEqual(at(again), dockTile('catherby'), 'no selection: straight to the last boat');
});

test("nexus Boat as the left-click, for a guest: their own boats, not the owner's", async t => {
  const host = actor(t, { slots: ['teleport to boat'] });
  moor(host.p, 0, 'catherby');
  host.p.setAttribute('construction:nexus', { slots: [idOf('teleport to boat')], left: idOf('teleport to boat') });
  const guest = visitor(t, host);
  moor(guest.p, 0, 'port_sarim');
  objectAction(guest, 'teleport');
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  assert.equal(guest.p.getInterfaceId(), BOAT_SELECTION);
  await chooseBoat(guest, 0);
  assert.equal(House.houseFor(guest.p) === null, true);
  assert.deepEqual(at(guest), dockTile('port_sarim'));
  assert.equal(House.houseFor(host.p) === host.house, true, 'the owner stays');
});

test('nexus Boat and Last Boat without a boat to go to: the refusal, and the player stays in the house', async t => {
  for (const focus of [null, 'Teleport focus']) for (const rows of ['rows1', 'rows2']) {
    const f = actor(t, { slots: ['teleport to boat'] });
    if (focus) moor(f.p, 0, 'port_sarim', focus);
    objectAction(f, 'teleport menu');
    await pause(f, rows, 0);
    assert.equal(f.messages.at(-1), NO_FOCUS);
    assert.equal(House.houseFor(f.p) === f.house, true);
    assert.equal(busyVarbit(f.p), 0);
  }
});

test('nexus Boat chosen after the guest has been put out of the house takes them nowhere', async t => {
  const host = actor(t, { slots: ['teleport to boat'] });
  const guest = visitor(t, host);
  moor(guest.p, 0, 'port_sarim');
  objectAction(guest, 'teleport menu');
  await pause(guest, 'rows1', 0);
  host.house.exitHouse(guest.p, new core.Location(2542, 3096, 0));
  const outside = at(guest);
  await chooseBoat(guest, 0);
  assert.deepEqual(at(guest), outside);
  assert.equal(busyVarbit(guest.p), 0);
});
