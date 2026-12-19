// Run after `yarn build`: node --test tests/diary-cape-options.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const SkillCapeTeleports = require('../plugins/items/skillcapes/Teleports.SkillCapes');
const attachCapeOptions = require('../plugins/achievements/diaries/CapeOptions.AchievementDiaries');

const core = PluginManager.getCoreApi();
const answers = { diaries: true, quests: true };
const itemActions = new Map();
const events = new Map();
attachCapeOptions(new Proxy({
  core,
  onItemAction: (name, actions) => itemActions.set(name, actions),
  onCustomEvent: (name, handler) => events.set(name, [...(events.get(name) ?? []), handler]),
  emitCustomEvent(name, request) {
    if (name === 'diary:all-complete') request.complete = answers.diaries;
    else if (name === 'quest-cape:can-use') request.canUse = answers.quests;
  },
}, { get: (object, key) => object[key] ?? (() => {}) }));
const { DESTINATIONS, MENU_TITLE, NEEDS_DIARIES, NEEDS_QUESTS, landingTile, operateMounted, describeTeleports } = attachCapeOptions._test;
const CAPE = core.ItemIdentifiers.ACHIEVEMENT_DIARY_CAPE;
const TRIMMED = core.ItemIdentifiers.ACHIEVEMENT_DIARY_CAPE_T_;

// The menu helper the skillcapes plugin owns, watched: the real one still sends its packets.
const menus = [];
const openMenu = SkillCapeTeleports.openMenu;
SkillCapeTeleports.openMenu = (player, title, labels, onChoose) => {
  menus.push({ player, title, labels, onChoose });
  return openMenu(player, title, labels, onChoose);
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core.RegionManager.init();
});

function fakePlayer() {
  const attributes = new Map();
  const player = { messages: [], scripts: [], refreshed: [] };
  const sender = new Proxy({
    sendClientScript: (...args) => { player.scripts.push(args); return sender; },
  }, { get: (object, key) => object[key] ?? (() => sender) });
  return Object.assign(player, {
    sendMessage: (text) => player.messages.push(text),
    getPacketSender: () => sender,
    setAttribute: (key, value) => attributes.set(key, value),
    getAttribute: (key) => attributes.get(key),
    setInterfaceId() {},
    getInventory: () => ({ refreshItems: () => player.refreshed.push('inventory') }),
    getEquipment: () => ({ refreshItems: () => player.refreshed.push('equipment') }),
  });
}

function fakeItem(id) {
  return { id, setId(next) { this.id = next; } };
}

/** Runs with TeleportHandler stubbed; returns its calls. */
function withTeleportHandler(allowed, run) {
  const calls = [];
  const handler = core.TeleportHandler;
  const saved = { checkReqs: handler.checkReqs, confirm: handler.confirm, teleport: handler.teleport };
  handler.checkReqs = (player, location, level) => { calls.push({ check: location, level }); return allowed; };
  handler.confirm = (player, location, go, level) => { calls.push({ confirm: location, level }); go(); };
  handler.teleport = (player, location, type, warning) => calls.push({ teleport: location, type, warning });
  try { run(); } finally { Object.assign(handler, saved); }
  return calls;
}

function xyz(location) {
  return [location.getX(), location.getY(), location.getZ()];
}

function nearby(location, [x, y, z]) {
  return location.getZ() === z && Math.abs(location.getX() - x) <= 1 && Math.abs(location.getY() - y) <= 1;
}

/** The submenu entry the engine names for an item click, as the live dispatch does. */
function subOption(itemId, worn, sub) {
  const definition = core.CacheDefinitions.getItem(itemId);
  const Equipment = require('../dist/game/model/container/impl/Equipment').Equipment;
  const event = worn
    ? { interfaceId: Equipment.INVENTORY_INTERFACE_ID, clickType: 2 + 1, subOpId: sub + 1 } // worn ops start at param 451: Teleport is 452
    : { interfaceId: 149, clickType: definition.inventoryActions.indexOf('Teleport') + 1, subOpId: sub + 1 };
  return PluginManager.itemActionSubOption(definition, event);
}

test('the cache names the cape, its options, and the same 16 submenu entries inventory and worn', () => {
  const regions = DESTINATIONS.map((place) => place.region);
  for (const [id, name, option] of [[CAPE, 'Achievement diary cape', 'Trim'], [TRIMMED, 'Achievement diary cape (t)', 'Untrim']]) {
    const definition = core.CacheDefinitions.getItem(id);
    assert.equal(definition.name, name);
    assert.deepEqual(definition.inventoryActions.slice(1, 4), ['Wear', 'Teleport', option]);
    assert.equal(definition.params.get(451), option);
    assert.equal(definition.params.get(452), 'Teleport');
    for (const worn of [false, true]) {
      assert.deepEqual(regions.map((_, sub) => subOption(id, worn, sub)), regions, `${name}, ${worn ? 'worn' : 'inventory'}`);
      assert.equal(subOption(id, worn, regions.length), null);
    }
  }
  assert.deepEqual([...itemActions.keys()], ['Achievement diary cape', 'Achievement diary cape (t)']);
  assert.deepEqual(Object.keys(itemActions.get('Achievement diary cape')), ['Teleport', 'Trim']);
  assert.deepEqual(Object.keys(itemActions.get('Achievement diary cape (t)')), ['Teleport', 'Untrim']);
});

test('Teleport opens the menu of diary masters in the Wiki order, and a choice teleports there', () => {
  answers.diaries = true;
  for (const name of ['Achievement diary cape', 'Achievement diary cape (t)']) {
    menus.length = 0;
    const player = fakePlayer();
    assert.equal(itemActions.get(name).Teleport({ player, subOption: undefined }), true);
    assert.equal(menus.length, 1);
    assert.equal(menus[0].title, MENU_TITLE);
    assert.deepEqual(menus[0].labels, [
      'Two-pints', 'Jarr', 'Sir Rebral', 'Thorodin', 'Flax keeper', 'Pirate Jackie the Fruit', 'Kaleb Paramaya',
      'Jungle forester', 'TzHaar-Mej', 'Elise', 'Mikasi', 'Le-sabrè', 'Toby', 'Lesser Fanatic', 'Elder Gnome child',
      "Twiggy O'Korn",
    ]);
    // The menu interface's script (217): title, entries, numbered with keyboard shortcuts.
    assert.deepEqual(player.scripts, [[217, MENU_TITLE, menus[0].labels.join('|'), 1]]);
    for (const place of DESTINATIONS) {
      const calls = withTeleportHandler(true, () => menus[0].onChoose(place.name));
      assert.equal(calls.length, 3, place.name);
      assert.ok(nearby(calls[2].teleport, place.tile), `${place.name}: ${xyz(calls[2].teleport)}`);
      assert.equal(calls[2].type, core.TeleportType.NORMAL);
    }
  }
});

test('every submenu entry, inventory or worn, teleports straight to its area, refused past level 20 Wilderness', () => {
  answers.diaries = true;
  for (const [name, id] of [['Achievement diary cape', CAPE], ['Achievement diary cape (t)', TRIMMED]]) {
    for (const worn of [false, true]) {
      DESTINATIONS.forEach((place, sub) => {
        menus.length = 0;
        const label = subOption(id, worn, sub);
        let handled;
        const calls = withTeleportHandler(true, () => { handled = itemActions.get(name).Teleport({ player: fakePlayer(), subOption: label }); });
        assert.equal(handled, true);
        assert.equal(menus.length, 0);
        assert.deepEqual(calls.map((call) => call.level).filter(Boolean), [20, 20]);
        assert.ok(nearby(calls[2].teleport, place.tile), `${label}: ${xyz(calls[2].teleport)}`);
      });
    }
  }
  const refused = withTeleportHandler(false, () => itemActions.get('Achievement diary cape').Teleport({ player: fakePlayer(), subOption: 'Varrock' }));
  assert.deepEqual(refused.map((call) => Object.keys(call)[0]), ['check']);
  assert.equal(refused[0].level, 20);
  assert.equal(itemActions.get('Achievement diary cape').Teleport({ player: fakePlayer(), subOption: 'Nowhere' }), false);
});

test('without every diary the cape neither opens its menu nor teleports', () => {
  answers.diaries = false;
  try {
    menus.length = 0;
    const player = fakePlayer();
    const calls = withTeleportHandler(true, () => {
      assert.equal(itemActions.get('Achievement diary cape').Teleport({ player }), true);
      assert.equal(itemActions.get('Achievement diary cape (t)').Teleport({ player, subOption: 'Falador' }), true);
    });
    assert.deepEqual(calls, []);
    assert.equal(menus.length, 0);
    assert.deepEqual(player.messages, [NEEDS_DIARIES, NEEDS_DIARIES]);
  } finally {
    answers.diaries = true;
  }
});

// The Wiki's maps of the irregular landing areas (vertices are tile corners), revision 15432057.
const WIKI_AREAS = {
  'Two-pints': [[2574, 3326], [2575, 3326], [2575, 3325], [2576, 3325], [2576, 3324], [2575, 3324], [2575, 3323], [2574, 3323], [2574, 3324], [2573, 3324], [2573, 3325], [2574, 3325]],
  Jarr: [[3299, 3123], [3301, 3123], [3301, 3122], [3302, 3122], [3302, 3120], [3300, 3120], [3300, 3121], [3299, 3121]],
  'Pirate Jackie the Fruit': [[2809, 3193], [2812, 3193], [2812, 3191], [2810, 3191], [2810, 3190], [2809, 3190]],
  'Kaleb Paramaya': [[2860, 2997], [2861, 2997], [2861, 2996], [2862, 2996], [2862, 2997], [2863, 2997], [2863, 2994], [2860, 2994]],
  Toby: [[3223, 3416], [3225, 3416], [3225, 3415], [3226, 3415], [3226, 3413], [3225, 3413], [3225, 3414], [3224, 3414], [3224, 3413], [3223, 3413]],
};

function insidePolygon(x, y, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [xi, yi] = vertices[i], [xj, yj] = vertices[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function wikiTiles(place) {
  const [x, y] = place.tile;
  const vertices = WIKI_AREAS[place.name];
  const tiles = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (!vertices || insidePolygon(x + dx + 0.5, y + dy + 0.5, vertices)) tiles.push(`${x + dx},${y + dy}`);
    }
  }
  return tiles.sort();
}

test('a landing is a random free tile of the 3x3, which is exactly each Wiki area', () => {
  const randomElement = core.Misc.randomElement;
  let offered;
  core.Misc.randomElement = (list) => { offered = list; return list[0]; };
  try {
    for (const place of DESTINATIONS) {
      offered = null;
      landingTile(place.tile);
      assert.ok(offered, place.name);
      assert.ok(offered.every((tile) => tile.getZ() === place.tile[2]), place.name);
      assert.deepEqual(offered.map((tile) => `${tile.getX()},${tile.getY()}`).sort(), wikiTiles(place), place.name);
    }
  } finally {
    core.Misc.randomElement = randomElement;
  }
  const blocked = core.RegionManager.blocked;
  core.RegionManager.blocked = () => true;
  try {
    assert.deepEqual(xyz(landingTile([3224, 3414, 0])), [3224, 3414, 0]);
  } finally {
    core.RegionManager.blocked = blocked;
  }
});

test('Trim needs every quest, Untrim nothing; both refresh the inventory and the worn items', () => {
  answers.quests = false;
  const player = fakePlayer();
  const cape = fakeItem(CAPE);
  assert.equal(itemActions.get('Achievement diary cape').Trim({ player, item: cape, itemId: CAPE }), true);
  assert.equal(cape.id, CAPE);
  assert.deepEqual(player.messages, [NEEDS_QUESTS]);
  assert.deepEqual(player.refreshed, []);

  answers.quests = true;
  assert.equal(itemActions.get('Achievement diary cape').Trim({ player, item: cape, itemId: CAPE }), true);
  assert.equal(cape.id, TRIMMED);
  assert.deepEqual(player.refreshed, ['inventory', 'equipment']);

  answers.quests = false;
  try {
    assert.equal(itemActions.get('Achievement diary cape (t)').Untrim({ player, item: cape, itemId: TRIMMED }), true);
    assert.equal(cape.id, CAPE);
    assert.deepEqual(player.messages, [NEEDS_QUESTS]);
    assert.deepEqual(player.refreshed, ['inventory', 'equipment', 'inventory', 'equipment']);
  } finally {
    answers.quests = true;
  }
});

test('a mounted cape teleports through the same menu; its other options are left to the hanger', () => {
  answers.diaries = true;
  for (const itemId of [CAPE, TRIMMED]) {
    menus.length = 0;
    const request = { player: fakePlayer(), itemId, option: 'Teleport', clickType: 1, handled: false };
    operateMounted(request);
    assert.equal(request.handled, true);
    assert.equal(menus.length, 1);
    assert.equal(menus[0].title, MENU_TITLE);
  }
  menus.length = 0;
  for (const request of [
    { player: fakePlayer(), itemId: CAPE, option: 'Admire', handled: false },
    { player: fakePlayer(), itemId: core.ItemIdentifiers.MYTHICAL_CAPE_2, option: 'Teleport', handled: false },
  ]) {
    operateMounted(request);
    assert.equal(request.handled, false);
  }
  const done = { player: fakePlayer(), itemId: CAPE, option: 'Teleport', handled: true };
  operateMounted(done);
  assert.equal(menus.length, 0);
  assert.deepEqual(events.get('skillcape:operate'), [operateMounted]);
});

test('the admin panel lists the 16 destinations under the cape', () => {
  const list = [];
  describeTeleports({ list });
  assert.equal(list.length, 16);
  assert.equal(new Set(list.map((place) => place.key)).size, 16);
  assert.deepEqual(list[6], { path: ['Skillcapes', 'Achievement diary cape'], key: 'karamja-shilo', name: 'Kaleb Paramaya (Karamja (Shilo))', tile: [2861, 2995, 1] });
});
