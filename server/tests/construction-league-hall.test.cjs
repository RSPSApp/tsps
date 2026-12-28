// Run after `yarn build`: node --test tests/construction-league-hall.test.cjs
// Wiki (League hall): a level 27, 15,000 coin room, one per house, with seven kinds of space.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
let core, House, Instance, Data;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
  House = require('../plugins/skills/construction/House.Construction');
  Instance = require('../plugins/skills/construction/Instance.Construction');
  Data = require('../plugins/skills/construction/Data.Construction');
});
after(() => PM.emitServerShutdown({}));

let index = 0;
function enter(t, furniture, furnitureByLocation = null) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`hall${++index}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => {
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally { try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); core.TaskManager.cancelTasks(p); } }
  });
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  save.rooms[1][4][6] = { roomKey: 'LEAGUE_HALL', rotation: 0, furniture, ...(furnitureByLocation ? { furnitureByLocation } : {}) };
  p.setAttribute('construction:house', save);
  p.moveTo(new core.Location(2542, 3096, 0)); p.setNeedsPlacement(false);
  assert.equal(House.enterHouse(p, false), true);
  const house = House.houseFor(p);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  return house;
}

test('the league hall builds its furniture from the Wiki list, and a house has only one', t => {
  const house = enter(t, {
    LEAGUE_PEDESTAL_1: 'TROPHY_PEDESTAL', LEAGUE_PEDESTAL_2: 'ORNATE_TROPHY_PEDESTAL', LEAGUE_PEDESTAL_3: 'TROPHY_PEDESTAL',
    LEAGUE_TROPHY_CASE: 'OAK_TROPHY_CASE', LEAGUE_BANNER_STAND: 'BANNER_STAND', LEAGUE_OUTFIT_STAND: 'MAHOGANY_OUTFIT_STAND',
    LEAGUE_STATUE: 'TRAILBLAZER_GLOBE', LEAGUE_RUG: 'LEAGUE_OPULENT_RUG', LEAGUE_SCROLL: 'LEAGUE_ACCOMPLISHMENT_SCROLL',
  });
  const room = Data.ROOM_BY_KEY.get('LEAGUE_HALL');
  assert.deepEqual([room.level, room.cost], [27, 15000]);
  assert.ok(house.getOnlyCopy(room));
  const drawn = house.furnitureObjects.map(o => o.getId()).filter(id => id !== 4525); // the garden's exit portal
  const counts = {};
  for (const id of drawn) counts[id] = (counts[id] ?? 0) + 1;
  // One of each piece; the rug is 8 middle, 12 side and 4 corner tiles.
  assert.deepEqual(counts, {
    41035: 1, 41080: 1, 41095: 1, 41155: 1, 41159: 1, 41172: 1, 41181: 1, 41182: 1, 41126: 8, 41128: 12, 41130: 4,
  });
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_GLOBE').materials.length, 2);
});

test('every pedestal can be removed, the globe comes back, and the hall rug space offers both League rugs', t => {
  const house = enter(t, {
    LEAGUE_PEDESTAL_1: 'TROPHY_PEDESTAL', LEAGUE_PEDESTAL_2: 'ORNATE_TROPHY_PEDESTAL', LEAGUE_PEDESTAL_3: 'TROPHY_PEDESTAL',
    LEAGUE_STATUE: 'TRAILBLAZER_GLOBE', LEAGUE_RUG: 'LEAGUE_HALL_RUG',
  });
  const found = house.furnitureObjects.filter(o => [41035, 41080, 41095, 41181].includes(o.getId()))
    .map(o => house.getFurnitureAt(o.getLocation(), o.getId(), o.getType())?.buildableKey).sort();
  assert.deepEqual(found, ['ORNATE_TROPHY_PEDESTAL', 'TRAILBLAZER_GLOBE', 'TROPHY_PEDESTAL', 'TROPHY_PEDESTAL']);
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_GLOBE').requiresItem, 25093);
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_GLOBE').returnsItem, true);
  assert.equal(Data.BUILDABLE_BY_KEY.get('LEAGUE_RUG').requiresItem, 30554, 'the Raging Echoes rug keeps its key');
  assert.deepEqual(Data.HOTSPOT_BY_KEY.get('LEAGUE_RUG').buildables, ['LEAGUE_HALL_RUG', 'TRAILBLAZER_RUG', 'LEAGUE_OPULENT_RUG', 'LEAGUE_RUG']);
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_RUG').requiresItem, 25096);
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_RUG').returnsItem, true);
  assert.equal(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_RUG').level, 28);
  assert.ok(Data.BUILDABLE_BY_KEY.get('TRAILBLAZER_RUG').materials.some((material) => material.itemId === 8790 && material.amount === 4));
  const query = { player: house.owner, owner: null };
  PM.emitCustomEvent('poh:owner', query);
  assert.equal(query.owner, house.owner);
});

function at(house, id) {
  const object = house.furnitureObjects.find((found) => found.getId() === id);
  assert.ok(object, `furniture ${id} is drawn`);
  const loc = object.getLocation();
  return { object, objectId: id, location: { x: loc.getX(), y: loc.getY(), z: loc.getZ() }, handled: false };
}

function click(player, house, id, option) {
  const event = { player, ...at(house, id) };
  event.clickType = event.object.getDefinition().getInteractions().indexOf(option) + 1;
  event.definition = event.object.getDefinition();
  assert.ok(event.clickType > 0, `${id} offers ${option}`);
  PM.emitObjectInteraction(event);
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  return event;
}

function furnish(house, key) {
  const room = house.getRoom({ plane: 1, x: 4, y: 6 });
  const piece = Object.values(room.furnitureByLocation).find((furniture) => furniture.hotspotKey === key || furniture.buildableKey === key);
  const target = { ...piece, position: { plane: 1, x: 4, y: 6 } };
  house.setFurniture(target, Data.BUILDABLE_BY_KEY.get(key));
  house.redrawFurniture();
}

test('the Trailblazer rug draws its 24 tiles from recording 2635, and the Raging Echoes rug uses the hall locs', t => {
  const house = enter(t, { LEAGUE_RUG: 'TRAILBLAZER_RUG' });
  const drawn = house.furnitureObjects.map((object) => object.getId()).filter((id) => id >= 41131 && id <= 41154).sort((a, b) => a - b);
  assert.deepEqual(drawn, Array.from({ length: 24 }, (_, i) => 41131 + i));
  const room = house.getRoom({ plane: 1, x: 4, y: 6 });
  for (const piece of Object.values(room.furnitureByLocation).filter((furniture) => furniture.hotspotKey === 'LEAGUE_RUG')) {
    assert.equal(house.furnitureObjectId(room, piece), 41131 + (piece.localX - 1) + (5 - piece.localY) * 6);
  }
  // Live draws every map tile at rotation 0; the rug hotspot's own faces would scramble the map.
  for (const object of house.furnitureObjects.filter((drawn) => drawn.getId() >= 41131 && drawn.getId() <= 41154)) {
    assert.equal(object.getFace(), 0);
  }
  const inspect = house.furnitureObjects.find((object) => object.getId() === 41138);
  click(house.owner, house, 41138, 'Inspect');
  assert.ok(inspect);

  furnish(house, 'LEAGUE_RUG');
  const league = house.furnitureObjects.map((object) => object.getId()).filter((id) => [56076, 56077, 56078].includes(id));
  assert.ok(league.includes(56078) && league.includes(56077) && league.includes(56076));
});

test('a trophy, banner and Relic Hunter outfit can be placed, inspected, swapped and taken', t => {
  const house = enter(t, {
    LEAGUE_PEDESTAL_1: 'TROPHY_PEDESTAL', LEAGUE_BANNER_STAND: 'BANNER_STAND', LEAGUE_OUTFIT_STAND: 'OAK_OUTFIT_STAND',
    LEAGUE_TROPHY_CASE: 'OAK_TROPHY_CASE',
  });
  const player = house.owner;
  const inv = player.getInventory();
  inv.add(new core.Item(30465), false);
  inv.add(new core.Item(30467), false);
  inv.add(new core.Item(24413), false);
  for (const id of [24405, 24407, 24409, 24411]) inv.add(new core.Item(id), false);
  for (const id of [24387, 24389, 24391, 24393, 24395]) inv.add(new core.Item(id), false);

  PM.emitItemOnObject({ player, itemId: 30465, ...at(house, 41035) });
  assert.equal(inv.contains(30465), false);
  assert.equal(player.getPacketSender().getVarbit(11751), 35);
  assert.equal(player.getPacketSender().getVarbit(11754), 1);
  at(house, 55821);
  click(player, house, 55821, 'Inspect');

  let swap;
  t.mock.method(require('../plugins/skills/construction/Core.Construction').api, 'sendMultiChatboxPrompt',
    (_player, question, _yes, onYes) => { swap = { question, onYes }; });
  PM.emitItemOnObject({ player, itemId: 30467, ...at(house, 55821) });
  assert.equal(swap.question, 'Would you like to swap out the trophy on this pedestal?');
  swap.onYes();
  assert.equal(inv.contains(30465), true);
  assert.equal(player.getPacketSender().getVarbit(11751), 34);
  at(house, 55820);
  click(player, house, 55820, 'Remove-trophy');
  assert.equal(inv.contains(30467), true);
  assert.equal(player.getPacketSender().getVarbit(11751), 0);
  at(house, 41035);

  PM.emitItemOnObject({ player, itemId: 24413, ...at(house, 41159) });
  assert.equal(player.getPacketSender().getVarbit(11759), 1);
  assert.equal(player.getPacketSender().getVarbit(11760), 1);
  at(house, 41160);
  click(player, house, 41160, 'Remove-banner');
  assert.equal(inv.contains(24413), true);

  PM.emitItemOnObject({ player, itemId: 24411, ...at(house, 41165) });
  assert.equal(player.getPacketSender().getVarbit(11757), 1);
  assert.equal(player.getPacketSender().getVarbit(11758), 1);
  at(house, 41166);
  t.mock.method(require('../plugins/skills/construction/Core.Construction').api, 'sendMultiChatboxPrompt',
    (_player, question, _yes, onYes) => { swap = { question, onYes }; });
  PM.emitItemOnObject({ player, itemId: 24387, ...at(house, 41166) });
  swap.onYes();
  assert.equal(player.getPacketSender().getVarbit(11757), 3);
  at(house, 41168);
  click(player, house, 41168, 'Remove-outfit');
  assert.equal(inv.contains(24387) && inv.contains(24395), true);
  assert.equal(player.getPacketSender().getVarbit(11757), 0);
});

test('Open on the trophy case opens it and the trophies screen, and a displayed trophy still counts as held', t => {
  const house = enter(t, { LEAGUE_TROPHY_CASE: 'OAK_TROPHY_CASE', LEAGUE_PEDESTAL_1: 'TROPHY_PEDESTAL' });
  const player = house.owner;
  player.getInventory().add(new core.Item(30465), false);
  PM.emitItemOnObject({ player, itemId: 30465, ...at(house, 41035) });
  const held = { player, item: 30465, held: false };
  PM.emitCustomEvent('league:trophy-held', held);
  assert.equal(held.held, true);

  click(player, house, 41155, 'Open');
  at(house, 41156);
  assert.equal(player.getInterfaceId(), 447);
  player.getPacketSender().closeInterface(447);
  click(player, house, 41156, 'View-trophies');
  assert.equal(player.getInterfaceId(), 447);
  click(player, house, 41156, 'Close');
  at(house, 41155);
});

test('a stored tier 3 outfit sets Relic unlock on login, and taking it clears the varbit', t => {
  const house = enter(t, { LEAGUE_OUTFIT_STAND: 'OAK_OUTFIT_STAND' });
  const player = house.owner;
  for (const id of [24387, 24389, 24391, 24393, 24395]) player.getInventory().add(new core.Item(id), false);
  PM.emitItemOnObject({ player, itemId: 24387, ...at(house, 41165) });
  assert.equal(player.getPacketSender().getVarbit(11757), 3);
  player.getPacketSender().sendVarbit(11757, 0);
  House.releaseHouse(player, true);
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  assert.equal(player.getPacketSender().getVarbit(11757), 3);
  assert.equal(House.enterHouse(player, false), true);
  const again = House.houseFor(player);
  click(player, again, 41168, 'Remove-outfit');
  assert.equal(player.getPacketSender().getVarbit(11757), 0);
});

test('Inspect on the statues and the globe shows their boxes, and Spin-globe turns the globe for everyone in the house', t => {
  // rsprox 229/701 ticks 248, 852, 542 (Inspect) and 640 (Spin-globe).
  const { ItemStatementDialogue } = core;
  for (const [key, id, item, pose, words] of [
    ['LEAGUE_STATUE', 41179, 25359, 6386, 'A statue built from limestone'],
    ['ORNATE_LEAGUE_STATUE', 41180, 25360, 6384, 'An ornate statue built from marble and gold leaf'],
    ['TRAILBLAZER_GLOBE', 41181, 25093, 6386, 'A globe released as a reward'],
  ]) {
    const house = enter(t, { LEAGUE_STATUE: key }), player = house.owner, played = [], shown = [];
    t.mock.method(player, 'performAnimation', (animation) => played.push(animation.getId()));
    t.mock.method(ItemStatementDialogue.prototype, 'send', function () { shown.push([this.itemId, this.text]); });
    click(player, house, id, 'Inspect');
    assert.deepEqual(played, [pose], key);
    assert.equal(shown.length, 1);
    assert.equal(shown[0][0], item);
    assert.ok(shown[0][1].startsWith(words), shown[0][1]);
    if (key !== 'TRAILBLAZER_GLOBE') continue;

    const turned = [], said = [];
    t.mock.method(player.getPacketSender(), 'sendObjectAnimation', (object, animation) => turned.push([object.getId(), animation.getId()]));
    t.mock.method(core.PlayerDialogue, 'send', (_player, text, head) => said.push([text, head]));
    click(player, house, id, 'Spin-globe');
    assert.deepEqual(turned, [[41181, 12036]]);
    assert.deepEqual(said, [['Oh... It spins!', 571]]);
    assert.deepEqual(played, [pose], 'the player does not move');
  }
});
