// Run after yarn build; real PlayerFactory, World list, movement and logout paths.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { World } = require('../dist/game/World');
const { Location } = require('../dist/game/model/Location');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { createBotPlayer } = require('../plugins/bots/behaviours/spawn/PlayerFactory.PlayerBots');
const { createBotRegistry } = require('../plugins/bots/runtime/Registry.PlayerBots');

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize();
  RegionManager.init();
  RegionManager.loadMapFiles(3220, 3650);
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
});

/** A world with its own bot population: the shipped world.json leaves "world" out of the activities bots spawn for. */
function worldPopulationOn(t) {
  const getConfig = PluginManager.getPluginConfig.bind(PluginManager);
  t.mock.method(PluginManager, 'getPluginConfig',
    (name, fallback) => name === 'PlayerBots:allowedActivities' ? undefined : getConfig(name, fallback));
}

function setup(t, overrides, globalTarget = 2, pool = 40, regions) {
  worldPopulationOn(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let update;
  let snapshot = { radius: 0, regions: regions ?? [50, 51, 52].map(regionX => ({ key: `0:${regionX}:57`, regionX, regionY: 57, z: 0 })) };
  const api = { core: PluginManager.getCoreApi(), getWorld: () => World,
    getRegionManager: () => RegionManager, log() {} };
  const registry = createBotRegistry({
    botApi: api, botCount: 0, wildernessRoamerBotCount: pool,
    wildernessActiveRegionBotsPerRegion: globalTarget,
    wildernessActiveRegionBotsByRegion: overrides,
    spawn: new Location(3222, 3218), behaviorMode: { PVP: 'pvp' },
    createBotPlayer, createInitialState: () => ({ pvp: {} }),
    applyInitialPvpLoadout: () => true, ensureBehaviorTaskStarted() {}, emitPlayerLogin() {},
    worldGetPlayerByName: name => World.getPlayerByName(name), randomInRange: min => min,
    onActiveRegionsUpdated: handler => { update = handler; },
    onPlayerMapSquareChange: handler => PluginManager.createApi('density-test').onPlayerMapSquareChange(handler),
    getActiveRegionSnapshot: () => snapshot,
  });
  const mapHooksBefore = PluginManager.mapSquareChangeHooks.length;
  registry.scheduleInitialSpawn();
  const pluginApi = PluginManager.createApi('density-logout-test');
  const hooksBefore = PluginManager.logoutHooks.length;
  pluginApi.onPlayerLogout(({ player, username }) => {
    if (registry.entriesByUsername.has(username)) registry.handleDisconnect(player, username);
  });
  t.after(() => {
    // Disable refill before actual deregistration so cleanup cannot spawn replacements.
    snapshot = { regions: [] };
    PluginManager.logoutHooks.length = hooksBefore;
    PluginManager.mapSquareChangeHooks.length = mapHooksBefore;
    for (const player of [...World.getPlayers()]) World.getPlayers().remove(player);
    World.getAddPlayerQueue().length = 0;
    World.getRemovePlayerQueue().length = 0;
  });
  return { registry, update: () => update(snapshot), unload: () => { snapshot = { regions: [] }; update(snapshot); },
    count(key) { return registry.entries.filter(e => e.state.roaming?.roamBounds?.id === key).length; },
    register() { for (const player of World.getAddPlayerQueue().splice(0)) World.getPlayers().add(player, true); },
    drainRemoval() { for (const player of World.getRemovePlayerQueue().splice(0)) World.getPlayers().remove(player); } };
}

test('regional targets preserve global fallback and reserve queued real Players across refill calls', t => {
  const h = setup(t, { '0:50:57': 1, '0:51:57': 0 });
  h.update();
  h.update();
  assert.equal(h.count('0:50:57'), 1);
  assert.equal(h.count('0:51:57'), 0);
  assert.equal(h.count('0:52:57'), 2);
  assert.ok(h.registry.entries.every(e => !e.player.isRegistered()));
  h.register();
  h.update();
  assert.equal(h.count('0:50:57'), 1);
  assert.equal(h.count('0:52:57'), 2);
  assert.equal(new Set(h.registry.entries.map(e => e.player.getUsername())).size, h.registry.entries.length);
});

test('PvP-world roamers stay out of the Bounty Hunter crater', t => {
  const { WORLD_ZONE_BOUNDARIES } = require('../dist/game/definition/WorldDefinition');
  const { Boundary } = require('../dist/game/model/Boundary');
  const pvp = WORLD_ZONE_BOUNDARIES.pvp;
  const saved = [...pvp];
  pvp.push(new Boundary(0, 0x3fff, 0, 0x3fff, 0)); // a PvP world's map-wide zone
  t.after(() => { pvp.length = 0; pvp.push(...saved); });
  const regions = [{ key: '0:50:57', regionX: 50, regionY: 57, z: 0 }, { key: '0:53:63', regionX: 53, regionY: 63, z: 0 }];
  const h = setup(t, {}, 2, 40, regions);
  h.update();
  assert.equal(h.count('0:50:57'), 2);
  assert.equal(h.count('0:53:63'), 0);
});

test('a positive regional target works with a zero global target', t => {
  const h = setup(t, { '0:50:57': 3 }, 0);
  h.update();
  assert.equal(h.count('0:50:57'), 3);
  assert.equal(h.count('0:51:57'), 0);
  assert.equal(h.count('0:52:57'), 0);
});

test('a registered roamer crossing into a zero square settles there and refills its source', t => {
  const h = setup(t, { '0:50:57': 1, '0:51:57': 0 }, 0);
  h.update();
  h.register();
  const bot = h.registry.entries[0].player;
  bot.moveTo(new Location(3270, 3650));
  t.mock.timers.tick(600);
  t.mock.timers.tick(30000);
  assert.ok(World.getRemovePlayerQueue().includes(bot), 'native map-square hook schedules culling in the destination');
  h.drainRemoval();
  h.register();
  assert.equal(h.count('0:50:57'), 1, 'a replacement fills the source after the migrant leaves');
  assert.ok(!h.registry.entries.some(e => e.player === bot));
  h.unload();
  t.mock.timers.tick(31000);
  h.drainRemoval();
  assert.equal(h.count('0:50:57'), 0, 'inactive squares unload after the existing grace period');
});

test('the delayed cull rechecks hotspot population rather than retaining extra roamers', t => {
  const h = setup(t, { '0:50:57': 2 }, 0);
  h.update();
  t.mock.timers.tick(2000); // Let the existing paced fixed hotspots fill, with a controlled clock.
  h.register();
  const hotspot = h.registry.entries.find(e => e.state.roaming?.roamBounds?.id === 'edge_low').player;
  const roamers = h.registry.entries.filter(e => e.state.roaming?.roamBounds?.id === '0:50:57');
  assert.equal(roamers.length, 2);
  hotspot.moveTo(new Location(3220, 3650));
  h.update();
  t.mock.timers.tick(31000);
  assert.equal(roamers.filter(e => World.getRemovePlayerQueue().includes(e.player)).length, 1,
    'one hotspot consumes one of the two regional slots even in the timer recheck');
  assert.ok(!World.getRemovePlayerQueue().includes(hotspot), 'regional targets never evict fixed hotspots');
});

test('delayed culls retain a restored multi-bot target after temporary hotspots leave', t => {
  const h = setup(t, {}, 4);
  h.update();
  t.mock.timers.tick(2000);
  h.register();
  const roamers = h.registry.entries.filter(e => e.state.roaming?.roamBounds?.id === '0:50:57');
  const hotspots = h.registry.entries.filter(e => e.state.roaming?.roamBounds?.id === 'edge_low').slice(0, 2);
  assert.equal(roamers.length, 4);
  assert.equal(hotspots.length, 2);
  const homes = hotspots.map(e => e.player.getLocation().clone());
  for (const e of hotspots) e.player.moveTo(new Location(3220, 3650));
  h.update(); // A real active-region update schedules culling for the temporary excess.
  hotspots.forEach((e, index) => e.player.moveTo(homes[index]));
  // Default density has no per-region map-change hook; the timer must recheck the full target.
  t.mock.timers.tick(31000);
  assert.equal(roamers.filter(e => World.getRemovePlayerQueue().includes(e.player)).length, 0,
    'all four existing roamers fit again when both hotspots have left');
});

test('a migrated roamer with a real pending hit is retained until it can safely leave', t => {
  const h = setup(t, { '0:50:57': 1, '0:51:57': 0 }, 0);
  h.update(); h.register();
  const bot = h.registry.entries[0].player;
  const attacker = createBotPlayer('density-attacker', bot.getLocation().clone().add(0, 5), {
    api: { getWorld: () => World }, loadPersistence: false, saveRandomizedAppearance: false,
  });
  attacker.setPlayerBot(true);
  h.register();
  bot.setNeedsPlacement(false);
  const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
  const { RangedCombatMethod } = require('../dist/game/content/combat/method/impl/RangedCombatMethod');
  for (const hit of new RangedCombatMethod().hits(attacker, bot)) CombatFactory.addPendingHit(hit);
  assert.equal(bot.getCombat().getHitQueue().hasPendingWork(), true);
  bot.moveTo(new Location(3270, 3650));
  t.mock.timers.tick(600); t.mock.timers.tick(30000);
  assert.ok(!World.getRemovePlayerQueue().includes(bot));
  bot.getCombat().getHitQueue().clear();
  h.update(); t.mock.timers.tick(30000);
  assert.ok(World.getRemovePlayerQueue().includes(bot));
});

test('world density mapping reaches the population settings while shipped defaults stay intact', t => {
  const modulePath = require.resolve('../plugins/bots/behaviours/pvp/WildernessHotspotRegistry.PlayerBots');
  const original = require.cache[modulePath];
  const key = 'PlayerBots:activeRegionBotsByRegion';
  const getConfig = PluginManager.getPluginConfig.bind(PluginManager);
  t.mock.method(PluginManager, 'getPluginConfig', name => name === key ? { '0:50:158': 3, '0:50:159': 0 } : getConfig(name));
  try {
    delete require.cache[modulePath];
    const { PVP_BOT_SETTINGS, getEnabledWildernessHotspots } = require(modulePath);
    assert.deepEqual({ ...PVP_BOT_SETTINGS.activeRegionBotsByRegion }, { '0:50:158': 3, '0:50:159': 0 });
    assert.equal(PVP_BOT_SETTINGS.activeRegionBotsPerRegion, 16);
    assert.equal(PVP_BOT_SETTINGS.botPool, 845);
    assert.deepEqual(getEnabledWildernessHotspots().map(h => h.targetBots), [5, 5, 5, 10]);
  } finally { require.cache[modulePath] = original; }
});

test('density overrides validate canonical map squares and finite integer counts without coercion', () => {
  const { normalizeRegionDensity } = require('../plugins/bots/behaviours/pvp/RegionDensity.PlayerBots');
  const warnings = [];
  const warn = message => warnings.push(message);
  const raw = { '0:50:158': 0, '3:255:255': 40, '0:49:57': 41, '0:50:57': -1,
    '0:51:57': 1.5, '0:52:57': '3', '0:53:57': null, '0:54:57': Infinity,
    '4:50:57': 1, '0:256:57': 1, '0:050:57': 1, '0:50:57:extra': 1, '__proto__': 3 };
  assert.deepEqual({ ...normalizeRegionDensity(raw, 40, warn) }, { '0:50:158': 0, '3:255:255': 40 });
  assert.equal(warnings.length, 10);
  for (const malformed of [null, false, [], 3, 'invalid']) {
    assert.deepEqual({ ...normalizeRegionDensity(malformed, 40, warn) }, {});
  }
});

function globalPvp(t) {
  const { WORLD_ZONE_BOUNDARIES } = require('../dist/game/definition/WorldDefinition');
  const { Boundary } = require('../dist/game/model/Boundary');
  const saved = [...WORLD_ZONE_BOUNDARIES.pvp];
  WORLD_ZONE_BOUNDARIES.pvp.push(new Boundary(0, 0x3fff, 0, 0x3fff, 0));
  t.after(() => { WORLD_ZONE_BOUNDARIES.pvp.length = 0; WORLD_ZONE_BOUNDARIES.pvp.push(...saved); });
}

test('failed first PvP map square does not starve a later land square (#6438)', t => {
  globalPvp(t);
  // Actual rev242 ocean west of Rimmington and the next map square's land. No clipping override.
  const sea = { key: '0:45:50', regionX: 45, regionY: 50, z: 0 };
  const land = { key: '0:46:50', regionX: 46, regionY: 50, z: 0 };
  // A supported global-PvP world can reserve a whole map square as safe. Its real ocean
  // is already ineligible; the safe boundary also excludes the remaining shore tiles.
  const { WORLD_ZONE_BOUNDARIES } = require('../dist/game/definition/WorldDefinition');
  const { Boundary } = require('../dist/game/model/Boundary');
  const safe = new Boundary(45 * 64, 46 * 64 - 1, 50 * 64, 51 * 64 - 1, 0);
  WORLD_ZONE_BOUNDARIES.safe.push(safe);
  t.after(() => WORLD_ZONE_BOUNDARIES.safe.splice(WORLD_ZONE_BOUNDARIES.safe.indexOf(safe), 1));
  for (const r of [sea, land]) RegionManager.loadMapFiles(r.regionX * 64, r.regionY * 64);
  const counts = [sea, land].map(r => {
    let water = 0, available = 0;
    const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
    for (let x = r.regionX * 64; x < (r.regionX + 1) * 64; x++) for (let y = r.regionY * 64; y < (r.regionY + 1) * 64; y++) {
      const at = new Location(x, y, 0);
      if (RegionManager.isWater(at)) water++;
      if (Wilderness.isInLocation(at) && !RegionManager.blocked(at, null) && !RegionManager.isWater(at)) available++;
    }
    return { key: r.key, water, available };
  });
  console.log('6438 actual cache spawn gates', JSON.stringify(counts));
  assert.ok(counts[0].water > 0, 'first map square has real ocean terrain');
  assert.equal(counts[0].available, 0, 'first actual map square cannot spawn');
  assert.ok(counts[1].available > 0, 'later actual map square can spawn');
  const h = setup(t, {}, 16, 64, [sea, land]);
  h.update();
  t.mock.timers.tick(3000);
  assert.equal(h.count(land.key), 16, 'one activation plus paced refill reaches the configured target without another region update');
  assert.equal(h.count(sea.key), 0);
  h.register();
  assert.ok(h.registry.entries.filter(e => e.state.roaming?.roamBounds?.id === land.key).every(e => e.player.isRegistered()),
    'the production factory creates real registered Players');
});

function safeSquare(t, regionX, regionY) {
  const { WORLD_ZONE_BOUNDARIES } = require('../dist/game/definition/WorldDefinition');
  const { Boundary } = require('../dist/game/model/Boundary');
  const boundary = new Boundary(regionX * 64, (regionX + 1) * 64 - 1, regionY * 64, (regionY + 1) * 64 - 1, 0);
  WORLD_ZONE_BOUNDARIES.safe.push(boundary);
  t.after(() => WORLD_ZONE_BOUNDARIES.safe.splice(WORLD_ZONE_BOUNDARIES.safe.indexOf(boundary), 1));
}

const seaAndLand = () => [{ key: '0:45:50', regionX: 45, regionY: 50, z: 0 },
  { key: '0:46:50', regionX: 46, regionY: 50, z: 0 }];

test('an ineligible first square cannot reserve a small name pool before land is tried (#6438)', t => {
  globalPvp(t); safeSquare(t, 45, 50);
  const h = setup(t, {}, 16, 8, seaAndLand());
  h.update();
  assert.equal(h.count('0:46:50'), 8, 'all eight available names reach eligible land');
  t.mock.timers.tick(3000);
  assert.equal(h.count('0:46:50'), 8);
  assert.equal(h.registry.entries.length, 8, 'neither refill nor fixed hotspots can exceed the shared name pool');
});

test('all rejected regional squares terminate after bounded probes with no busy refill (#6438)', t => {
  globalPvp(t); safeSquare(t, 45, 50); safeSquare(t, 46, 50);
  const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
  const original = Wilderness.isInLocation;
  let probes = 0;
  t.mock.method(Wilderness, 'isInLocation', at => { if (at.getX() >= 45 * 64 && at.getX() < 47 * 64 && at.getY() >= 50 * 64 && at.getY() < 51 * 64) probes++; return original.call(Wilderness, at); });
  const h = setup(t, {}, 16, 64, seaAndLand());
  h.update();
  assert.equal(h.registry.entries.length, 0);
  assert.ok(probes <= 512, `two rejected squares are probed at most once each, not sixteen times (${probes})`);
  t.mock.timers.tick(0); // normal startup may run one further reconcile
  const settled = probes;
  t.mock.timers.tick(60000);
  assert.equal(probes, settled, 'no self-scheduled retries after an all-rejected pass');
  assert.equal(h.count('0:45:50') + h.count('0:46:50'), 0);
});

test('successful regions retain the eight-per-tick pacing (#6438)', t => {
  const h = setup(t, {}, 20, 100);
  t.mock.timers.tick(0);
  const regionalCount = () => h.registry.entries.filter(e => /^0:/.test(e.state.roaming?.roamBounds?.id ?? '')).length;
  assert.equal(regionalCount(), 8);
  t.mock.timers.tick(599);
  assert.equal(regionalCount(), 8, 'no extra successful batch before the existing delay');
  t.mock.timers.tick(1);
  assert.equal(regionalCount(), 16);
  assert.ok(h.registry.entries.length <= 100);
});

test('regional activation refusal remains authoritative after skipping failed regions (#6438)', t => {
  globalPvp(t); safeSquare(t, 45, 50);
  const { activation } = require('../plugins/bots/runtime/Activation.PlayerBots');
  t.mock.method(activation, 'allowed', id => id !== 'wilderness-regional');
  const h = setup(t, {}, 16, 64, seaAndLand());
  h.update(); t.mock.timers.tick(1200);
  assert.equal(h.count('0:45:50') + h.count('0:46:50'), 0, 'real factory refuses the disabled deployment');
});
