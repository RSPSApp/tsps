// Run after `yarn build`: node --test tests/corsair-cove-resource-area.test.cjs
//
// Haris's Corsair Cove Resource Area (plugins/areas/CorsairCoveResourceArea.plugin.js): his transcript's three
// "Can I go in?" branches, varbit 6076 on "Amazing! ..." (rsprox 234/00795 tick 82), and entry past him and up
// from the dungeon only with it, on a real Player, the real quest runtime and the cache's collision.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');
const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');

let Area, QuestRuntime, core;
const hooks = { conditions: [], zones: [], before: [], login: [] };
const custom = {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  RegionManager.init();
  for (const [x, y] of [[2432, 2816], [2432, 2880], [2496, 2816], [2496, 2880]]) RegionManager.loadMapFiles(x, y, false);
  core = PluginManager.getCoreApi();
  const api = new Proxy({
    core,
    getTaskManager: () => TaskManager,
    persistAttribute: (key, value) => PlayerSave.persistAttribute(key, value),
    getPluginConfig: (key, fallback) => fallback,
    onNpcDialogueCondition: (handler) => hooks.conditions.push(handler),
    onZoneEnter: (zone, handler) => hooks.zones.push({ zone, handler }),
    onBeforeObjectInteraction: (handler) => hooks.before.push(handler),
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onCustomEvent: (name, handler) => { (custom[name] ??= []).push(handler); },
    emitCustomEvent: (name, payload) => { for (const handler of custom[name] ?? []) handler(payload); },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  require('../plugins/quests/Quests.plugin').register(api);
  QuestRuntime = require('../plugins/quests/QuestRuntime');
  Area = require('../plugins/areas/CorsairCoveResourceArea.plugin');
  // Only this plugin's hooks: the quests register their own on the same API.
  for (const list of Object.values(hooks)) list.length = 0;
  const lineHandlers = (custom['npc-dialogue:line'] ??= []).length;
  Area.register(api);
  custom['npc-dialogue:line'].splice(0, lineHandlers);
});

function realPlayer(t, x, y) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const p = new Player(null);
  p.setUsername('haris');
  p.setLocation(new Location(x, y, 0));
  p.messages = [];
  p.varbits = [];
  p.chats = [];
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(p, 'sendMessage', (text) => { p.messages.push(text); });
  t.mock.method(p, 'isRegistered', () => true);
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendVarbit', (id, value) => { p.varbits.push([id, value]); return sender; });
  t.mock.method(p.getDialogueManager(), 'startDialogues', (chain) => { p.chats.push(chain); });
  return p;
}

const HARIS = () => core.CacheDefinitions.getNpcId('corscurs_resource_guard');
const VARBIT = () => core.CacheDefinitions.getVarbitId('corsair_cove_resource_entry');
const ds1 = () => QuestRuntime.questNamed('Dragon Slayer I');
const tile = (p) => [p.getLocation().getX(), p.getLocation().getY()];
const inside = ({ minX, maxX, minY, maxY }, p) => p.getLocation().getX() >= minX && p.getLocation().getX() <= maxX && p.getLocation().getY() >= minY && p.getLocation().getY() <= maxY;

/** The transcript's three branch conditions, as npc-dialogues.json has them. */
const branches = require('../data/definitions/npc-dialogues.json').Haris.variants['standard-dialogue'][2].options[0].steps
  .filter((step) => step.type === 'condition').map((step) => step.text);
const answer = (p) => branches.map((text) => hooks.conditions.map((h) => h({ player: p, npcId: HARIS(), text })).find((v) => v != null));

/** Walks to (x, y), with the zone hooks run each tick as PluginManager does. */
function walk(p, x, y, maxTicks = 20) {
  p.getMovementQueue().requestWalk(new Location(x, y, 0));
  const was = new Set(hooks.zones.filter((z) => inside(z.zone, p)));
  for (let i = 0; i < maxTicks && !(tile(p)[0] === x && tile(p)[1] === y); i++) {
    p.getMovementQueue().process();
    TaskManager.process();
    for (const z of hooks.zones) {
      const now = inside(z.zone, p);
      if (now && !was.has(z)) { was.add(z); z.handler({ player: p, zone: z.zone }); }
      else if (!now) was.delete(z);
    }
  }
}

test('the transcript branches: no quest, quest but not asked, then permitted after "Amazing! ..."', (t) => {
  assert.equal(branches.length, 3);
  const p = realPlayer(t, 2480, 2874);
  assert.deepEqual(answer(p), [true, false, false]);
  ds1().complete(p, { experience: false, scroll: false });
  assert.deepEqual(answer(p), [false, true, false]);
  p.varbits.length = 0;
  const line = { player: p, npcId: HARIS(), text: Area._test.GRANTED_LINE };
  for (const handler of custom['npc-dialogue:line']) handler(line);
  assert.deepEqual(answer(p), [false, true, false], 'nothing yet: the grant waits for the line to show');
  line.before();
  assert.deepEqual(answer(p), [false, false, true]);
  assert.deepEqual(p.varbits, [[VARBIT(), 1]], 'varbit 6076 on the line (rsprox 795 tick 82)');
  p.varbits.length = 0;
  for (const handler of hooks.login) handler({ player: p });
  assert.deepEqual(p.varbits, [[VARBIT(), 1]], 'and again at login');
});

test('without permission, walking north past Haris turns the player back with his line', (t) => {
  const p = realPlayer(t, 2481, 2874);
  ds1().complete(p, { experience: false, scroll: false });
  walk(p, 2482, 2883);
  assert.deepEqual(tile(p), [Area._test.TURNED_BACK.x, Area._test.TURNED_BACK.y]);
  assert.equal(p.chats.length, 1);
});

test('with permission the walk goes through, as rsprox 795 ticks 85-88 do', (t) => {
  const p = realPlayer(t, 2481, 2874);
  p.setAttribute(Area._test.PERMISSION_ATTRIBUTE, true);
  walk(p, 2482, 2883);
  assert.deepEqual(tile(p), [2482, 2883]);
  assert.equal(p.chats.length, 0);
});

test('a player inside without permission (up the Agility rocks) can still walk out south', (t) => {
  const p = realPlayer(t, 2482, 2883);
  walk(p, 2481, 2874);
  assert.deepEqual(tile(p), [2481, 2874]);
  assert.equal(p.chats.length, 0);
});

test('the dungeon pillars refuse a quest-done player without permission with the recorded mesbox (rsprox 230/00350 tick 1205)', (t) => {
  const pillar = core.CacheDefinitions.getLocId('ds2_ogre_corsair_dungeon_shortcut');
  const cave = core.CacheDefinitions.getLocId('ds2_ogre_corsair_dungeon_exit_to_feldip');
  const p = realPlayer(t, 1981, 8994);
  const click = (objectId) => { const event = { player: p, objectId, handled: false }; hooks.before.forEach((h) => h(event)); return event.handled; };
  assert.equal(click(pillar), false, 'without the quest the shortcut\'s own Dragon Slayer I check answers');
  assert.equal(click(cave), true, 'the cave up refuses anyone without permission');
  ds1().complete(p, { experience: false, scroll: false });
  p.chats.length = 0;
  assert.equal(click(pillar), true);
  assert.equal(click(cave), true);
  assert.equal(p.chats.length, 2);
  p.setAttribute(Area._test.PERMISSION_ATTRIBUTE, true);
  assert.equal(click(pillar), false, 'left to the Agility shortcut (tick 1353)');
  assert.equal(click(cave), false, 'left to the loc teleport');
});

test('without permission the mine is never a trap: the pillar lets the player out south, and the cave down from the surface refuses', (t) => {
  const pillar = core.CacheDefinitions.getLocId('ds2_ogre_corsair_dungeon_shortcut');
  const down = core.CacheDefinitions.getLocId('ds2_ogre_cave_entrance_2');
  const p = realPlayer(t, 1981, 8999);
  ds1().complete(p, { experience: false, scroll: false });
  const click = (objectId) => { const event = { player: p, objectId, handled: false }; hooks.before.forEach((h) => h(event)); return event.handled; };
  assert.equal(click(pillar), false, 'from the mine side the shortcut crosses back to the dungeon');
  p.setLocation(new Location(2482, 2891, 0));
  p.chats.length = 0;
  assert.equal(click(down), true, 'up the Feldip rocks, the cave down into the mine refuses');
  assert.equal(p.chats.length, 1);
  p.setAttribute(Area._test.PERMISSION_ATTRIBUTE, true);
  assert.equal(click(down), false);
});
