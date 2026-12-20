// Desert Treasure I, the player report in RSPSApp/tsps#8561: Dessous' fight and the Ice Path's
// slips. The quest's other pieces are in desert-treasure-i-parity and
// desert-treasure-i-engine; Dunstan's spikes in qh728-q120.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

let core, dessous, index = 7300;
const noop = () => {};

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  dessous = require('../plugins/quests/dt1/Dessous.DesertTreasureI')(PluginManager.createApi('Dessous8561Test'));
  dessous.register();
});

function actors(t, at = [3223, 3218]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setUsername('Dessous8561Test' + player.getIndex());
  player.setRights(core.PlayerRights.NONE);
  player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(3222, 3218));
  player.setNeedsPlacement(false);
  player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  player.setHitpoints(99);
  player.getSkillManager().setMaxLevel(core.Skill.PRAYER, 99).setCurrentLevel(core.Skill.PRAYER, 99, false);
  const npc = PluginManager.spawnNpc({ id: core.NpcIdentifiers.DESSOUS, x: at[0], y: at[1], z: 0, wanderRadius: 0 });
  assert.ok(npc?.isRegistered());
  npc.setNeedsPlacement(false);
  npc.getCombat().setTarget?.(player);
  t.after(() => {
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    npc.getCombat().getHitQueue().clear();
    PluginManager.removeNpc(npc);
  });
  return { player, npc };
}

// --- Dessous ---------------------------------------------------------------------------------------

test('Dessous uses the plugin method: a sword swing of 1264 every 3 ticks for up to his max hit', t => {
  const { player, npc } = actors(t);
  const method = core.CombatFactory.getMethod(npc);
  assert.equal(method.constructor.name, 'DessousCombat');
  const animations = [];
  t.mock.method(npc, 'performAnimation', a => { animations.push(a.getId?.() ?? a.id); return npc; });
  assert.equal(method.attackSpeed(npc), 3, 'read before start, as the engine does');
  method.start(npc, player);
  assert.equal(method.type(), core.CombatType.MELEE);
  assert.deepEqual(animations, [1264]);
  const hits = method.hits(npc, player);
  assert.equal(hits.length, 1);
  assert.ok(hits[0].getTotalDamage() <= npc.getDefinition().getMaxHit());
  assert.equal(hits[0].getDelay(), 0);
});

test('under Protect from Melee he sends the bats: "Hssssssssssss", 1914, one 5 of Magic and one of Ranged three ticks on, ten ticks to recover', t => {
  const { player, npc } = actors(t);
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MELEE);
  assert.equal(dessous.protectingFromMelee(player), true);
  const chat = [], animations = [];
  t.mock.method(npc, 'forceChat', line => { chat.push(line); return npc; });
  t.mock.method(npc, 'performAnimation', a => { animations.push(a.getId?.() ?? a.id); return npc; });
  const method = core.CombatFactory.getMethod(npc);
  assert.equal(method.attackSpeed(npc), 10, 'capture 7109-7119: the next swing ten ticks after the cast');
  method.start(npc, player);
  assert.deepEqual(chat, ['Hssssssssssss']);
  assert.deepEqual(animations, [1914]);
  const hits = method.hits(npc, player);
  assert.deepEqual(hits.map(hit => hit.getCombatType()), [core.CombatType.MAGIC, core.CombatType.RANGED]);
  assert.deepEqual(hits.map(hit => hit.getTotalDamage()), [5, 5], 'Wiki: half Magic, half Ranged; capture: 5 and 5');
  assert.deepEqual(hits.map(hit => hit.getDelay()), [3, 3]);
  assert.equal(method.type(), core.CombatType.MELEE, 'his style between attacks is melee');
  core.PrayerHandler.deactivatePrayers?.(player);
  assert.equal(method.attackSpeed(npc), 3, 'back to the sword once the prayer is down');
  method.start(npc, player);
  assert.equal(method.type(), core.CombatType.MELEE);
});

test('every ten ticks a target out of his reach is jumped to: the free side beside them nearest him, then he swings again', t => {
  const { player, npc } = actors(t, [3226, 3218]);
  t.mock.method(core.CombatRange, 'canReach', () => true);
  assert.equal(dessous.teleportIfOutOfReach(npc), false, 'he can hit them: he stays');
  t.mock.restoreAll();
  t.mock.method(core.CombatRange, 'canReach', () => false);
  const expected = dessous.landingTile(npc, player);
  assert.ok(expected, 'a free tile beside the player');
  assert.equal(Math.abs(expected.getX() - 3222) + Math.abs(expected.getY() - 3218), 1, 'a side, not a corner');
  assert.equal(dessous.teleportIfOutOfReach(npc), true);
  assert.ok(npc.getLocation().equals(expected), `landed at ${npc.getLocation()}`);
});

// --- the Ice Path's slips -------------------------------------------------------------------------

test('a cold drain on the Ice Path rolls Agility: footing earns 0.5 xp, a slip is 767, four held ticks and a 2 three ticks on', () => {
  const stuns = [], animations = [], xp = [];
  const api = {
    core: {
      ...core,
      CombatFactory: { stunTicks: (player, ticks, immune, options) => stuns.push([ticks, immune, options]) },
    },
  };
  const icePath = require('../plugins/quests/dt1/IcePath.DesertTreasureI')(api);
  assert.equal(icePath.footingChance(1), 0.5, 'Wiki chart: 50% at 1');
  assert.equal(icePath.footingChance(99), 1, '100% at 99');
  const player = {
    getLocation: () => new core.Location(2840, 3805, 1),
    getSkillManager: () => ({ getCurrentLevel: () => 1, addExperience: (skill, amount) => xp.push([skill, amount]) }),
    getMovementQueue: () => ({ reset: noop }),
    performAnimation: a => animations.push(a.getId?.() ?? a.id),
  };
  const original = Math.random;
  try {
    Math.random = () => 0.4;
    const kept = { player, damage: 1, delay: 1 };
    icePath.slipCheck(kept);
    assert.deepEqual([kept.damage, kept.delay], [1, 1], 'footing kept: the cold\'s own 1');
    assert.deepEqual(xp, [[core.Skill.AGILITY, 0.5]], 'once, not twice');
    Math.random = () => 0.6;
    const slip = { player, damage: 1, delay: 1 };
    icePath.slipCheck(slip);
    assert.deepEqual([slip.damage, slip.delay], [2, 3], 'capture 8571-8574: 767, then a 2 three ticks on');
    assert.deepEqual(animations, [767]);
    assert.deepEqual(stuns, [[4, true, { graphic: null, message: false }]]);
    const below = { player: { ...player, getLocation: () => new core.Location(2840, 3805, 0) }, damage: 1, delay: 1 };
    icePath.slipCheck(below);
    assert.deepEqual([below.damage, below.delay], [1, 1], 'not on the ground level below the path');
  } finally {
    Math.random = original;
  }
});
