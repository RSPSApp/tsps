// Run after `yarn build`: node --test tests/world-members.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const {
  parseWorldDefinition, zoneContains,
  WorldDefinitionValidationError,
} = require('../dist/game/definition/WorldDefinition');
const { PluginManager } = require('../dist/plugins/PluginManager');

const f2pZone = { minX: 3200, maxX: 3263, minY: 3200, maxY: 3263, z: 0, tags: ['f2p'] };
const world = (extra) => ({ spawn: { x: 3222, y: 3219, z: 0 }, zones: [{ tags: [] }], ...extra });

test('worlds default to members mode and ignore the old membersWorld field', () => {
  assert.equal(parseWorldDefinition(world()).membersWorld, true);
  assert.equal(parseWorldDefinition(world({ membersWorld: false })).membersWorld, true);
  assert.equal(parseWorldDefinition(world({ plugins: { FreeToPlay: false } })).membersWorld, true);
});

test('a free-to-play world needs f2p zones', () => {
  assert.throws(() => parseWorldDefinition(world({ plugins: { FreeToPlay: true } })), WorldDefinitionValidationError);
  assert.equal(parseWorldDefinition(world({ plugins: { FreeToPlay: true }, zones: [f2pZone] })).membersWorld, false);
  assert.equal(parseWorldDefinition(world({ plugins: { FreeToPlay: { enabled: true } }, zones: [f2pZone] })).membersWorld, false);
});

test('FreeToPlay is off by default and follows its explicit switch alongside a legacy plugin list', () => {
  assert.equal(require('../plugins/modes/FreeToPlay.plugin').enabled, false);
  assert.equal(PluginManager.parsePluginSwitches({ disabledPlugins: [] }).switches.get('freetoplay'), false);
  assert.equal(PluginManager.parsePluginSwitches({
    disabledPlugins: ['FreeToPlay'], plugins: { FreeToPlay: true },
  }).switches.get('freetoplay'), true);
});

test('a free-to-play spawn must be in free land, since members-area players are sent there', () => {
  const outside = { spawn: { x: 2900, y: 3450, z: 0 } };
  assert.throws(() => parseWorldDefinition(world({ plugins: { FreeToPlay: true }, zones: [f2pZone], ...outside })), WorldDefinitionValidationError);
  assert.equal(parseWorldDefinition(world({ plugins: { FreeToPlay: true }, zones: [{ tags: ['f2p'] }], ...outside })).membersWorld, false);
});

test('the shipped world.json has f2p zones covering the spawn', () => {
  const shipped = parseWorldDefinition(require('../data/definitions/world.json'));
  const { x, y } = shipped.spawn;
  assert.ok(shipped.zones.some((zone) => zone.tags.includes('f2p') && zoneContains(zone, x, y)));
});

test('shipped Rellekka and Hosidius crab coasts allow multicombat without PvP', () => {
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
  const { Location } = require('../dist/game/model/Location');
  const families = require('../data/definitions/dormant-npcs.json').families;
  const ids = names => new Set(families.filter(family => names.includes(family.name))
    .flatMap(family => [...family.dormant, ...Object.values(family.awake)]));
  const rock = ids(['Rock Crab']), sand = ids(['Sand Crab']);
  const spawns = require('../data/definitions/npc-spawns.json').filter(spawn =>
    (rock.has(spawn.id) && spawn.x >= 2600 && spawn.x <= 2800 && spawn.y >= 3670 && spawn.y <= 3770)
    || (sand.has(spawn.id) && spawn.x >= 1600 && spawn.x <= 1900 && spawn.y >= 3350 && spawn.y <= 3650));
  assert.ok(spawns.length >= 150, 'exercise the actual coastal crab population');
  for (const { x, y } of spawns) {
    const location = new Location(x, y, 0);
    assert.equal(AreaManager.inMulti({ getArea: () => null, getLocation: () => location }), true, `${x},${y}`);
    assert.equal(Wilderness.isPvpArea(location), false, 'PvE multi does not enable player killing');
    assert.equal(Wilderness.isMulti(x, y, 1), false, 'coastal tags apply only to the surface');
  }
  for (const [x, y] of [[2677, 3711], [2704, 3728], [2736, 3712], [1700, 3589], [1800, 3050]]) {
    assert.equal(Wilderness.isMulti(x, y, 0), false, `preserve the single-combat side at ${x},${y}`);
  }
  // The Hosidius jetty at x 1726 is single-way from y 3457 south to its boat (3453); 3458 is multi
  // (rsprox 235/03467.txt:452793-454963, the multiway indicator a tick behind each step).
  const inMulti = (x, y) => AreaManager.inMulti({ getArea: () => null, getLocation: () => new Location(x, y, 0) });
  for (const y of [3453, 3454, 3455, 3456, 3457]) assert.equal(inMulti(1726, y), false, `jetty 1726,${y}`);
  for (const [x, y] of [[1726, 3458], [1726, 3452], [1725, 3455], [1727, 3455]]) assert.equal(inMulti(x, y), true, `${x},${y}`);
});

test('Fossil Island mapped multicombat coasts retain their boundaries and plane', () => {
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
  const { Location } = require('../dist/game/model/Location');
  // Wiki map polygons use integer vertices; each tile is sampled at its centre.
  for (const [y, first, last] of [[3760, 3801, 3825], [3875, 3655, 3663], [3880, 3712, 3720]]) {
    for (const [x, multi] of [[first - 1, false], [first, true], [last, true], [last + 1, false]]) {
      const location = new Location(x, y, 0);
      assert.equal(AreaManager.inMulti({ getArea: () => null, getLocation: () => location }), multi, `${x},${y}`);
      assert.equal(Wilderness.isPvpArea(location), false, `${x},${y} is not PvP`);
      assert.equal(Wilderness.isMulti(x, y, 1), false, `${x},${y} on plane 1`);
    }
  }
});

test('Falador multicombat follows the city boundary and excludes the ground-floor crypt', () => {
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
  const { Location } = require('../dist/game/model/Location');
  const cityEdges = [
    [2943, 3370, false], [2944, 3370, true],
    [2970, 3455, true], [2970, 3456, false],
    [3007, 3370, true], [3008, 3370, false],
    [3015, 3327, true], [3015, 3328, false], [3016, 3327, false],
    [2990, 3303, false], [2990, 3304, true],
  ];
  for (const z of [0, 1, 2, 3]) {
    const samples = [
      ...cityEdges,
      [3007, 3303, false], [3008, 3302, false],
      [3008, 3303, z === 0], [3015, 3303, z === 0],
      [2959, 3333, true], [2960, 3333, z !== 0],
      [2967, 3333, z !== 0], [2968, 3333, true],
      [2964, 3327, true], [2964, 3328, z !== 0],
      [2964, 3335, z !== 0], [2964, 3336, true],
    ];
    for (const [x, y, multi] of samples) {
      const location = new Location(x, y, z);
      assert.equal(AreaManager.inMulti({ getArea: () => null, getLocation: () => location }), multi, `${x},${y},${z}`);
      assert.equal(Wilderness.isPvpArea(location), false, `${x},${y},${z} is not PvP`);
    }
  }
});

test('The Fremennik Isles troll cave is multicombat on both sides of the rope bridge', () => {
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const { Location } = require('../dist/game/model/Location');
  const multi = (x, y, z = 1) => AreaManager.inMulti({ getArea: () => null, getLocation: () => new Location(x, y, z) });
  // Walkable corners and the frenzied trolls' spawns (#6715 item 5, Wiki: Ice Troll Caves).
  for (const [x, y] of [[2374, 10287], [2410, 10290], [2394, 10300], [2395, 10264], [2393, 10280],
    // The regular trolls' side, behind rock, reached by the western entrance.
    [2415, 10284], [2406, 10259], [2405, 10265], [2410, 10277]]) {
    assert.equal(multi(x, y), true, `${x},${y}`);
  }
  // rsprox 3026 (revision 231, a normal world) has the icon on there; the Wiki calls the whole cave multicombat.
  assert.equal(multi(2394, 10258), true, "across the bridge, the Ice Troll King's lair");
  assert.equal(multi(2394, 10258, 0), false, 'the plane below the lair');
  assert.equal(multi(2393, 10280, 0), false, 'the plane below');
});

test('Barbarian Village and the Varrock Sewers are multicombat up to their captured edges', () => {
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
  const { Location } = require('../dist/game/model/Location');
  // #7969. Pairs either side of an edge where rsprox captures saw multiway_indicator turn on or off;
  // the rest of each outline follows the Wiki multicombat map (revision 15119386).
  const samples = [
    [3082, 3423, true], // where #7969 was reported
    [3134, 3417, true], [3136, 3417, false], // east, captured
    [3086, 3455, true], [3086, 3457, false], // north, captured
    [3056, 3425, true], [3054, 3425, false], // west, captured
    [3100, 3392, true], [3100, 3391, false], // south
    [3048, 3400, true], [3047, 3400, false], [3055, 3408, false], [3056, 3408, true], // west steps
    [3063, 3440, false], [3064, 3440, true], [3071, 3448, false], [3072, 3448, true],
    [3135, 3455, true], [3135, 3456, false],
    [3237, 9858, true], // the Varrock Sewers manhole landing
    [3283, 9871, true], [3229, 9904, true], [3155, 9906, true], // the far east, the north ladder, past the obstacle pipe
    [3153, 9903, true], [3151, 9890, false], [3149, 9906, false], // the sewers' west wall and Edgeville Dungeon beyond it
    [3286, 9880, true], [3288, 9880, false], [3237, 9855, false], [3200, 9920, false],
  ];
  for (const [x, y, multi] of samples) {
    const location = new Location(x, y, 0);
    assert.equal(AreaManager.inMulti({ getArea: () => null, getLocation: () => location }), multi, `${x},${y}`);
    assert.equal(Wilderness.isPvpArea(location), false, `${x},${y} is not PvP`);
  }
});

test('allow hooks: first answer wins, no answer is null', () => {
  const api = PluginManager.createApi('MembersHookTest');
  // Experience gains also carry a multiplier (a league profile's rate), so the answer is a pair.
  assert.deepEqual(PluginManager.emitCanGainExperience({}, 'agility', 10), { allow: null, multiplier: 1 });
  api.onCanGainExperience(() => {});
  api.onCanGainExperience((event) => { event.allow = event.skill !== 'agility'; });
  api.onCanGainExperience((event) => { event.allow = true; event.multiplier *= 5; });
  assert.deepEqual(PluginManager.emitCanGainExperience({}, 'agility', 10), { allow: false, multiplier: 1 }, 'a refusal wins');
  assert.deepEqual(PluginManager.emitCanGainExperience({}, 'mining', 10), { allow: true, multiplier: 5 }, 'every hook runs, so a rate set by a later one counts');

  api.onCanUseItem((event) => { if (event.option !== 'Drop') event.allow = false; });
  assert.equal(PluginManager.emitCanUseItem({}, 1, 'action', 'Wield'), false);
  assert.equal(PluginManager.emitCanUseItem({}, 1, 'action', 'Drop'), null);

  api.onCanSpawnNpc((event) => { event.allow = event.npcId !== 7; });
  assert.equal(PluginManager.emitCanSpawnNpc(7, {}), false);
  api.onCanStockItem((event) => { event.allow = event.itemId !== 9; });
  assert.equal(PluginManager.emitCanStockItem(1, 9), false);

  api.onPrayerDisabled((event) => { if (event.prayer.requirement > 45) { event.disabled = true; event.message = 'no'; } });
  assert.deepEqual(PluginManager.emitPrayerDisabled({}, { requirement: 70 }), { message: 'no', messageBox: false });
  assert.equal(PluginManager.emitPrayerDisabled({}, { requirement: 1 }), null);
});

test('attack speed hooks: the resolved speed passes through every hook, never below 1', () => {
  const api = PluginManager.createApi('AttackSpeedHookTest');
  const attacker = { isPlayer: () => true };
  assert.equal(PluginManager.emitAttackSpeed(attacker, {}, 'magic', 5), 5, 'no hook: the speed is what the method said');
  api.onAttackSpeed((event) => { if (event.combatType === 'magic') event.speed = 2; });
  api.onAttackSpeed((event) => { event.speed -= 3; });
  assert.equal(PluginManager.emitAttackSpeed(attacker, {}, 'magic', 5), 1, 'both hooks ran, floored at 1');
  assert.equal(PluginManager.emitAttackSpeed(attacker, {}, 'melee', 4), 1);
  assert.equal(PluginManager.emitAttackSpeed(null, {}, 'melee', 4), 4, 'nothing to ask about');
});

test('isMembersArea map-square index matches a scan of every f2p zone', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tsps-f2p-index-'));
  const cwd = process.cwd();
  const modulePath = require.resolve('../dist/game/definition/WorldDefinition');
  const shipped = require('../data/definitions/world.json');
  try {
    fs.mkdirSync(path.join(directory, 'data/definitions'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'data/definitions/world.json'),
      JSON.stringify({ ...shipped, plugins: { ...shipped.plugins, FreeToPlay: true } }));
    process.chdir(directory);
    delete require.cache[modulePath];
    const { isMembersArea, zoneContains } = require(modulePath);
    const f2p = shipped.zones.filter((zone) => zone.tags.includes('f2p'));
    for (let i = 0; i < 20000; i++) {
      const x = 1500 + Math.floor(Math.random() * 2500);
      const y = 2700 + Math.floor(Math.random() * 7400);
      const expected = !f2p.some((zone) => zoneContains(zone, x, y));
      assert.equal(isMembersArea(x, y), expected, `(${x}, ${y})`);
    }
    // Check the four tiles touching each corner, including concave turns.
    for (const zone of f2p) {
      const corners = zone.polygon ?? [[zone.minX, zone.minY], [zone.maxX + 1, zone.maxY + 1]];
      for (const [u, v] of corners) for (const x of [u - 1, u]) for (const y of [v - 1, v]) {
        assert.equal(isMembersArea(x, y), !f2p.some((other) => zoneContains(other, x, y)), `(${x}, ${y})`);
      }
    }
  } finally {
    process.chdir(cwd);
    delete require.cache[modulePath];
    require(modulePath);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});


test('Wintertodt does not register its prison hooks on a free world', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tsps-wintertodt-f2p-'));
  const cwd = process.cwd();
  const worldModule = require.resolve('../dist/game/definition/WorldDefinition');
  const managerModule = require.resolve('../dist/plugins/PluginManager');
  const pluginPath = require.resolve('../plugins/minigames/Wintertodt.plugin');
  const plugin = require(pluginPath);
  const register = plugin.register;
  let registrations = 0;
  try {
    fs.mkdirSync(path.join(directory, 'data/definitions'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'data/definitions/world.json'),
      JSON.stringify(world({ plugins: { FreeToPlay: true }, zones: [f2pZone] })));
    fs.mkdirSync(path.join(directory, 'plugins'));
    // A file that hands the real module on: Windows needs a privilege for a link.
    fs.writeFileSync(path.join(directory, 'plugins/Wintertodt.plugin.js'), `module.exports = require(${JSON.stringify(pluginPath)});`);
    plugin.register = () => { registrations++; };
    process.chdir(directory);
    delete require.cache[worldModule];
    delete require.cache[managerModule];
    assert.equal(require(worldModule).isMembersWorld(), false);
    require(managerModule).PluginManager.loadFromDirectory(path.join(directory, 'plugins'));
    assert.equal(registrations, 0, 'the loader must skip Wintertodt before its members-only Herblore dependency is used');
  } finally {
    plugin.register = register;
    process.chdir(cwd);
    delete require.cache[worldModule];
    delete require.cache[managerModule];
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
