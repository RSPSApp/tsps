// Lunar Diplomacy's Dream World: each challenge's loc clicked inside the player's own copy, with a real player,
// the object-action packet path and World processing (rsprox recording of a full run, rev 243).
// From server/: node --test tests/lunar-dream-challenges.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { createLunarDream, FLOOR_PATHS } = require('../plugins/quests/lunardiplomacy/Dream.LunarDiplomacy');

const VARS_ATTRIBUTE = 'quest.lunar_diplomacy.dream-vars';
const STAGES = { DREAM: 165, BEING: 170, FIGHT: 175, DEFEATED: 180 };
let core, Dream;
const stages = new WeakMap();

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1763, 5087);
  core.RegionManager.loadMapFiles(2074, 3911);
  const api = PluginManager.createApi('LunarDreamChallenges');
  Dream = createLunarDream(api, {
    quest: null,
    stageOf: (player) => stages.get(player) ?? 0,
    setStage: (player, value) => stages.set(player, value),
    stages: STAGES,
    extinguishBrazier() {},
    hasAnyAxe: () => true,
    legacyChallengesAttribute: 'quest.lunar_diplomacy.challenges',
  });
});

async function enterDream(t, username, vars = {}) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const channel = { kind: 'test', binaryTransport: true, isOpen: () => true,
    send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session); session.setPlayer(p);
  p.setUsername(username); p.setLocation(new core.Location(2074, 3911, 0));
  p.setNeedsPlacement(false); p.setRunning(false);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.AGILITY]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  t.mock.method(p, 'onAdd', () => {}); t.mock.method(p, 'onRemove', () => {});
  const messages = [];
  const send = p.sendMessage.bind(p);
  t.mock.method(p, 'sendMessage', (message) => { messages.push(message); return send(message); });
  assert.equal(core.World.getPlayers().add(p), true); core.World.refreshActiveRegions();
  const turn = (ticks = 1) => { for (let i = 0; i < ticks; i++) { core.World.process(); session.flushPackets(); } };
  t.after(() => {
    PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p); core.World.refreshActiveRegions();
  });
  stages.set(p, STAGES.BEING);
  p.setAttribute(VARS_ATTRIBUTE, vars);
  Dream.enter(p);
  turn(10);
  assert.equal(Dream.inDream(p), true, 'the brazier opens the dream copy');
  const area = p.getPrivateArea();
  const tile = (x, y) => area.sourceTile(x, y, 2);
  const here = () => area.toSource(p.getLocation());
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const objectAt = (x, y, id) => MapObjects.getPrivateArea(p, id, tile(x, y)) ?? undefined;
  const stand = (x, y) => { p.moveTo(tile(x, y)); p.setNeedsPlacement(false); turn(); };
  const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
  const click = (x, y, id, option) => {
    const object = objectAt(x, y, id);
    assert.ok(object, `loc ${id} stands at ${x},${y} in the copy`);
    new ObjectActionPacketListener().executeAction(p, id, object.getLocation().getX(), object.getLocation().getY(), 1, option);
  };
  const vars_ = () => p.getAttribute(VARS_ATTRIBUTE) ?? {};
  return { p, area, turn, here, stand, click, objectAt, messages, vars: vars_ };
}

test('the island platform throws the player back to the centre island', async (t) => {
  const { turn, here, stand, click } = await enterDream(t, 'lunar-platform');
  stand(1787, 5066);
  click(1787, 5067, 16633, 'Step-on');
  turn(12);
  assert.deepEqual([here().getX(), here().getY()], [1768, 5080]);
});

test('a hurdle is jumped from the row south of it, two tiles north', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { p, turn, here, stand, click } = await enterDream(t, 'lunar-hurdle');
  core_emit(p, 'YcUAR4');
  turn(11);
  stand(1787, 5084);
  click(1786, 5085, 16600, 'Jump-over');
  turn(4);
  assert.deepEqual([here().getX(), here().getY()], [1787, 5086]);
});

test('a kicked die settles on its other face three ticks later', async (t) => {
  const { turn, stand, click, vars } = await enterDream(t, 'lunar-dice', { 2411: 20 });
  stand(1735, 5065);
  click(1735, 5064, 17019, 'Roll');
  turn(3);
  assert.equal(vars()[2399], 6, 'the die is rolling');
  turn(1);
  assert.equal(vars()[2399], 5, 'die 1 flipped (DICE_FLIPPED[0])');
});

test('a real puff in the north row is jumped onto from the north edge', async (t) => {
  const path = FLOOR_PATHS[0];
  const vars = { 2412: path[0], 2413: path[1], 2414: path[2], 2415: path[3] };
  assert.equal((path[0] >> 7) & 1, 1, 'path 0 has a real puff at 1731,5106');
  const { turn, here, stand, click, messages } = await enterDream(t, 'lunar-puff', vars);
  stand(1731, 5108);
  click(1731, 5106, 16638, 'Jump-to');
  turn(8);
  assert.ok(!messages.includes("I can't reach that!"));
  assert.deepEqual([here().getX(), here().getY()], [1731, 5106]);
});

test('an own dream tree gives a log, falls for 39 ticks, and the log goes on the pile', async (t) => {
  const { p, turn, stand, click, objectAt, messages } = await enterDream(t, 'lunar-trees');
  core_emit(p, 'LWBOM9');
  stand(1751, 5107);
  click(1751, 5108, 16604, 'Chop');
  for (let tick = 0; tick < 12 && p.getInventory().getAmount(9067) === 0; tick++) turn();
  assert.equal(p.getInventory().getAmount(9067), 1);
  assert.ok(messages.includes('You get some strange logs.'));
  assert.ok(objectAt(1751, 5108, 16605), 'the tree is a stump');
  assert.equal(objectAt(1751, 5108, 16604), undefined);
  turn(39);
  assert.ok(objectAt(1751, 5108, 16604), 'the tree stands again 39 ticks later');
  stand(1759, 5109);
  click(1759, 5110, 15586, 'Deposit');
  turn(4);
  assert.ok(messages.includes('You deposited 1 logs, giving you 1 in total.'));
  assert.equal(p.getInventory().getAmount(9067), 0);
});

test('equipping in the dream is refused, as removing is', async (t) => {
  const { p } = await enterDream(t, 'lunar-equip');
  const item = new core.Item(1277, 1);
  assert.equal(PluginManager.emitCanEquip(p, core.Equipment.WEAPON_SLOT, item), false);
  assert.equal(PluginManager.emitCanUnequip(p, core.Equipment.WEAPON_SLOT, item), false);
});

test('a second visit keeps the number and dice counts', async (t) => {
  const vars = { 2406: 3, 2416: 1, 2417: 5, 2410: 2, 2411: 18, 2399: 5 };
  const { vars: now } = await enterDream(t, 'lunar-revisit', vars);
  for (const [varbit, value] of Object.entries(vars)) assert.equal(now()[varbit], value, `varbit ${varbit}`);
});

function core_emit(player, stepId) {
  PluginManager.emitCustomEvent("npc-dialogue:action", { player, stepId, handled: false });
}
