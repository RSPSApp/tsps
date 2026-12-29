const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { PacketSender } = require('../dist/net/packet/PacketSender');
const { Location } = require('../dist/game/model/Location');
const Progress = require('../plugins/world/Progress.Music');
const QuestUnlocks = require('../plugins/world/QuestUnlocks.Music');
const MusicPlugin = require('../plugins/world/Music.plugin');

const handlers = new Map();
const loginHandlers = [];
let questAnswer;
let diaryAnswer;
let catalog;
let trackNames;
let setupPromise;
// Stands in for QuestRuntime's quest:is-complete: answers only for registered names, as it does.
const registeredQuests = new Set(['Dragon Slayer II', 'While Guthix Sleeps', 'Observatory Quest', 'Monkey Madness I', 'Monkey Madness II', 'The Dig Site']
  .map(QuestUnlocks.normaliseQuestName));
let completedQuests = new Set();
const api = new Proxy({
  core: PluginManager.getCoreApi(),
  persistAttribute() {},
  getBonusManager() { return { update() {} }; },
  onPlayerLogin(handler) { loginHandlers.push(handler); },
  onCustomEvent(name, handler) { handlers.set(name, [...(handlers.get(name) ?? []), handler]); },
  emitCustomEvent(name, request) {
    if (name === 'quest:is-started' && request.key === 'fremennik_trials') {
      request.started = request.player.trialsStarted === true;
      return;
    }
    if (name === 'quest:is-complete' && request.key === 'fremennik_trials') {
      request.complete = request.player.trialsComplete === true;
      return;
    }
    if (name === 'quest-cape:can-use') {
      if (questAnswer !== undefined) request.canUse = questAnswer;
      return;
    }
    if (name === 'diary:all-complete') {
      if (diaryAnswer !== undefined) request.complete = diaryAnswer;
      return;
    }
    if (name === 'quest:is-complete') {
      const quest = QuestUnlocks.normaliseQuestName(request.name);
      if (request.name !== undefined && registeredQuests.has(quest)) request.complete = completedQuests.has(quest);
      return;
    }
    for (const handler of handlers.get(name) ?? []) handler(request);
  },
  sendMultiChatboxPrompt(player, title, ...options) { player.prompts.push({ title, options }); },
}, { get: (target, key) => key in target ? target[key] : () => {} });

function setup() {
  if (!setupPromise) setupPromise = (async () => {
    await CachePipeline.initialize(process.cwd());
    MusicPlugin.register(api);
    catalog = MusicPlugin._test.getCatalog();
    trackNames = api.core.Music.trackNames();
  })();
  return setupPromise;
}

function makePlayer({ tracks = [], coins = 0, freeSlots = 28, chatboxTransparent = false } = {}) {
  const attrs = new Map([[Progress.UNLOCKED_TRACKS_ATTRIBUTE, tracks]]);
  const configs = [];
  const scripts = [];
  const flags = [];
  const varbits = [];
  const messages = [];
  const items = [];
  let coinAmount = coins;
  const inventory = {
    getAmount(id) { return id === 995 ? coinAmount : 0; },
    getFreeSlots() { return freeSlots; },
    deleteNumber(id, amount) { if (id === 995) coinAmount -= amount; },
    adds(id, amount) { items.push([id, amount]); return inventory; },
    contains() { return false; },
    refreshItems() {},
  };
  const sender = {
    sendConfig(id, value) { configs.push([id, value]); return sender; },
    sendVarbit(id, value) { varbits.push([id, value]); return sender; },
    getVarbit(id) { return id === 4608 && chatboxTransparent ? 1 : 0; },
    sendInterfaceFlagsRange(...args) { flags.push(args); return sender; },
    sendClientScript(id, ...args) { scripts.push([id, ...args]); return sender; },
  };
  const equipment = { contains() { return false; }, refreshItems() {}, getItems() { return []; }, forSlot() { return { getId: () => -1 }; } };
  return {
    prompts: [],
    attrs, configs, scripts, flags, varbits, messages, items, inventory,
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getPacketSender: () => sender,
    getInventory: () => inventory,
    getEquipment: () => equipment,
    getBanks: () => [],
    sendMessage: (message) => messages.push(message),
  };
}

test('music unlocks pack complete cache bitfields and restore from persisted tracks on login', async () => {
  await setup();
  const player = makePlayer();
  const first = Object.keys(catalog.slotByTrackId).map(Number).find((id) => catalog.slotByTrackId[id].varp === 20);
  const second = Object.keys(catalog.slotByTrackId).map(Number).find((id) => id !== first && catalog.slotByTrackId[id].varp === 20);
  const firstBit = catalog.slotByTrackId[first].bit;
  const secondBit = catalog.slotByTrackId[second].bit;
  handlers.get('audio:play-song')[0]({ player, trackId: first });
  handlers.get('audio:play-song')[0]({ player, trackId: second });
  handlers.get('audio:play-song')[0]({ player, trackId: second });
  handlers.get('audio:play-song')[0]({ player, trackId: 99999 });
  assert.equal(typeof trackNames[first], 'string');
  assert.deepEqual(player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE), [first, second].sort((a, b) => a - b));
  assert.deepEqual(player.configs.filter(([id]) => id === 20), [[20, 1 << firstBit], [20, (1 << firstBit) | (1 << secondBit)]]);
  assert.equal(player.messages.length, 2);

  player.configs.length = 0;
  loginHandlers[0]({ player });
  assert.deepEqual(player.configs.find(([id]) => id === 20), [20, (1 << firstBit) | (1 << secondBit)]);
});

test("Olaf's own after-the-Trials talk sells the cape: its conditions and hand-outs (Transcript:Olaf the Bard)", async () => {
  await setup();
  questAnswer = undefined;
  diaryAnswer = undefined;
  const OLAF = api.core.NpcIdentifiers.OLAF_THE_BARD;
  const poor = makePlayer({ coins: 10 });
  const answer = (player, text, npcId = OLAF) => MusicPlugin._test.answerOlafCondition({ player, npcId, text });
  assert.equal(answer(poor, "If the player has unlocked all the songs:"), false);
  assert.equal(answer(poor, "If the player has not unlocked all songs:"), true);
  assert.equal(answer(poor, "If the player does not have at least 99,000 coins in their inventory:"), true);
  assert.equal(answer(poor, "If the player has unlocked all the songs:", 3924), null, "another NPC's condition");
  const rich = makePlayer({ tracks: catalog.nonHolidayTrackIds, coins: 99000 });
  assert.equal(answer(rich, "If the player has unlocked all the songs:"), true);
  assert.equal(answer(rich, "If the player has at least 99,000 coins in their inventory:"), true);
  const sale = { player: rich, npcId: OLAF, stepId: "5oO1bZ", handled: false };
  MusicPlugin._test.olafCapeAction(sale);
  assert.equal(sale.handled, true);
  assert.deepEqual(rich.items, [[api.core.ItemIdentifiers.MUSIC_CAPE, 1], [api.core.ItemIdentifiers.MUSIC_HOOD, 1]]);
  MusicPlugin._test.olafCapeAction({ player: rich, npcId: OLAF, stepId: "NC7XvX" });
  assert.deepEqual(rich.items.at(-1), [api.core.ItemIdentifiers.MUSIC_HOOD, 1]);
});

test('an unlock names the track in the chatbox-transparency colour, unclosed and without a full stop', async () => {
  await setup();
  // rsprox 224/01437 (transparent chatbox) and 234/03275 (opaque until transparency is turned on).
  const EVERYWHERE = 268;
  assert.equal(trackNames[EVERYWHERE], 'Everywhere');
  const transparent = makePlayer({ chatboxTransparent: true });
  handlers.get('music:unlock-track')[0]({ player: transparent, trackId: EVERYWHERE });
  assert.deepEqual(transparent.messages, ['You have unlocked a new music track: <col=ff3045>Everywhere']);
  const opaque = makePlayer();
  handlers.get('music:unlock-track')[0]({ player: opaque, trackId: EVERYWHERE });
  assert.deepEqual(opaque.messages, ['You have unlocked a new music track: <col=e00a19>Everywhere']);
  // Live sends only the unlock varp and the message, no jingle (this sender has no jingle method).
  assert.equal(opaque.configs.length, 1);
  assert.deepEqual(opaque.scripts, []);
});

test('music cape trim fails closed when quest or diary eligibility is unanswered', async () => {
  await setup();
  const player = makePlayer({ tracks: catalog.allTrackIds });
  questAnswer = undefined;
  diaryAnswer = true;
  assert.equal(MusicPlugin._test.canTrim(player), false);
  questAnswer = true;
  diaryAnswer = undefined;
  assert.equal(MusicPlugin._test.canTrim(player), false);
  diaryAnswer = true;
  assert.equal(MusicPlugin._test.canTrim(player), true);
  questAnswer = undefined;
  diaryAnswer = undefined;
});

test('region-change unlock uses the cache row slot for archive song IDs', async () => {
  await setup();
  const player = makePlayer();
  assert.deepEqual(catalog.slotByTrackId[549], { varp: 1338, bit: 25, key: '1338:25' });
  handlers.get('music:unlock-track')[0]({ player, trackId: 549 });
  assert.deepEqual(player.configs, [[1338, 1 << 25]]);
  assert.deepEqual(player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE), [549]);
});

test('Varlamore plays the tracks of the Wiki music area under the player', async () => {
  await setup();
  const { Music } = api.core;
  const plays = (x, y, track, where) => assert.ok(Music.tracksAt(x, y, 0).includes(track), where);
  plays(1696, 3104, 787, 'Civitas illa Fortis');
  assert.deepEqual(Music.tracksAt(1696, 3232, 0), [809], 'the Twilight Temple');
  plays(1696, 9504, 787, 'the temple crypt');
  assert.deepEqual(Music.tracksAt(1440, 3168, 0), [766], "Ralos' Rise");
  plays(1440, 3040, 783, 'the Avium Savannah');
  plays(1376, 3232, 822, 'the Auburn Valley');
  plays(1314, 2958, 805, 'Aldarin');
});

// The track ids that some tile's music area plays, read straight from music-areas.json.
function tileTracks() {
  const { areas, tiles } = require('../data/definitions/music-areas.json');
  const used = new Set();
  for (const regions of Object.values(tiles)) for (const runs of Object.values(regions)) {
    for (const run of runs.split(',')) if (!run.startsWith('-')) used.add(Number(run.split('*')[0]));
  }
  return { areas, used, tracks: new Set([...used].flatMap(area => areas[area].tracks)) };
}

test('every area track plays in some music area, apart from the tracks the Wiki maps nowhere', async () => {
  await setup();
  // Hints that name a place ("in Varrock.", "south of Falador.") rather than a quest, boss or event.
  const notArea = /^(during|while|after|automatically|somewhere)/i;
  const { tracks } = tileTracks();
  const unmapped = [...new Set(api.core.Music.tracks()
    .filter(({ id, unlockHint }) => unlockHint && !notArea.test(unlockHint.trim()) && !tracks.has(id))
    .map(({ name }) => name))].sort();
  const known = require('./fixtures/music-unmapped-tracks.json');
  assert.deepEqual(unmapped.filter(name => !known.includes(name)), [], 'area tracks no music area plays any more');
  assert.deepEqual(known.filter(name => !unmapped.includes(name)), [], 'tracks a music area plays since: drop them from the list');
});

test('music-areas.json: every area has tiles, cache tracks and whole region grids', async () => {
  await setup();
  const { areas, used } = tileTracks();
  const { tiles } = require('../data/definitions/music-areas.json');
  for (const [index, { names, tracks }] of areas.entries()) {
    assert.deepEqual(tracks.map(id => trackNames[id]), names, `area ${index} names its cache tracks`);
    assert.ok(used.has(index), `${names.join(', ')} owns tiles`);
  }
  for (const [plane, regions] of Object.entries(tiles)) for (const [region, runs] of Object.entries(regions)) {
    const length = runs.split(',').reduce((sum, run) => sum + Number(run.split('*')[1] ?? 1), 0);
    assert.equal(length, 4096, `plane ${plane} region ${region}`);
  }
  assert.ok(areas.filter(({ tracks }) => tracks.length > 1).length >= 50, 'the Wiki shuffle areas are there');
});

test('music areas follow the Wiki tile by tile, not by map region', async () => {
  await setup();
  const { Music } = api.core;
  const names = (x, y, plane = 0) => Music.tracksAt(x, y, plane).map(id => trackNames[id]);
  // Title Fight's area is the Champions' Guild basement; Victory is Mine's is the arena inside it.
  assert.deepEqual(names(3150, 9740), ['Title Fight']);
  assert.deepEqual(names(3170, 9758), ['Victory is Mine']);
  // Burthorpe and the Warriors' Guild share a map region.
  assert.deepEqual(names(2899, 3545), ['Kingdom', 'Principality']);
  assert.deepEqual(names(2855, 3545), ["Warriors' Guild"]);
  assert.deepEqual(names(2855, 3545, 1), ["Warriors' Guild"], "a floor with no area of its own plays the ground floor's");
  assert.deepEqual(names(3338, 10250), ['A Dangerous Game'], 'a captured area the Wiki maps miss');
  assert.deepEqual(Music.tracksAt(0, 0, 0), []);
  assert.equal(Music.tracksAt(3222, 3218, 0), Music.tracksAt(3200, 3210, 0), 'one list for the whole area');
});

test('the music areas the Wiki maps draw no polygon for', async () => {
  await setup();
  const { Music } = api.core;
  const names = (x, y) => Music.tracksAt(x, y, 0).map(id => trackNames[id]);
  // All Aboard and Set Sail share the Ardent Ocean's map page.
  assert.deepEqual(names(2600, 2763), ['All Aboard', 'Set Sail']);
  // Each Tombs of Amascut path's puzzle room plays its test.
  assert.deepEqual(names(3680, 5280), ['Test of Strength'], 'the Path of Het');
  assert.deepEqual(names(3808, 5280), ['Test of Companionship'], 'the Path of Apmeken');
  assert.deepEqual(names(3550, 5280), ['Test of Isolation'], 'the Path of Scabaras');
  assert.deepEqual(names(3936, 5280), ['Test of Resourcefulness'], 'the Path of Crondis');
  assert.deepEqual(names(2911, 5470), ["Sorceress's Garden"], "the garden's centre, by the fountain");
  assert.deepEqual(names(2427, 4446), ['Impulses'], "beside Zanaris' crop circle, over Zanaris' own music");
  assert.deepEqual(names(2423, 4443), ['Crystal Cave', 'Faerie'], 'and Zanaris a few steps away');
});

test('an instance tile plays the music of the cache-map tile its chunk copies', async () => {
  await setup();
  const { Music } = api.core;
  const chunk = { sourceChunkX: 3150 >> 3, sourceChunkY: 9740 >> 3, sourcePlane: 0, rotation: 0 };
  const area = { getBaseX: () => 6400, getBaseY: () => 6400, getChunk: (plane, cx, cy) => (cx === 0 && cy === 0 ? chunk : null) };
  assert.deepEqual(Music.instanceSourceTile(area, 6401, 6402, 0), { x: (3150 & ~7) + 1, y: (9740 & ~7) + 2, plane: 0 });
  chunk.rotation = 1; // a chunk turned once puts source (x, y) at (y, 7 - x)
  assert.deepEqual(Music.instanceSourceTile(area, 6401, 6402, 0), { x: (3150 & ~7) + 5, y: (9740 & ~7) + 1, plane: 0 });
  assert.equal(Music.instanceSourceTile(area, 6420, 6402, 0), undefined, 'outside the copied chunks');
});

test('the Karuulm Slayer Dungeon shuffles Way of the Wyrm, Ful to the Brim and Kanon of Kahlith', async () => {
  await setup();
  const { Music } = api.core;
  for (const [x, y] of [[1310, 10205], [1240, 10150]]) {
    assert.deepEqual(Music.tracksAt(x, y, 0).map(id => trackNames[id]), ['Ful to the Brim', 'Kanon of Kahlith', 'Way of the Wyrm'], `${x}, ${y}`);
  }
  assert.equal(Music.lengthTicks(595), 553, "Way of the Wyrm's cache length");
  assert.equal(Music.pickAreaTrack([595, 635, 608], -1, () => 0.99), 608);
  assert.equal(Music.pickAreaTrack([595, 635, 608], 595, () => 0), 635, 'the next track is never the one that ended');
  assert.equal(Music.pickAreaTrack([595], 595), 595, 'a one-track area plays it again');
  assert.equal(Music.pickAreaTrack([]), undefined);
});

test('import-music-areas: rectangles under or over the Wiki, and a map page with Map polygon holes', async () => {
  const { buildMusicAreas, mapPagePolygon } = await import('../scripts/import-music-areas.mjs');
  const square = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
  const map = (title, rings) => ({ title, page_name: title, 'map.features': JSON.stringify([{ type: 'Feature', properties: { mapID: -1, plane: 0 }, geometry: { type: 'Polygon', coordinates: [rings[0], ...rings.slice(1)] } }]) });
  const rows = [map('Town', [square(0, 0, 20)]), map('Isle', [square(40, 40, 4), square(41, 41, 1)])];
  const page = `{{Music track map|[
[ [30,30],[60,30],[60,60],[30,60] ], <!-- the sea -->
{{Map polygon|Isle}}
]|plane=0|mapID=-1
|songs = Sea One, Sea Two
}}`;
  const polygon = mapPagePolygon(page, rows);
  assert.deepEqual(polygon.songs, ['Sea One', 'Sea Two']);
  assert.deepEqual(polygon.rings, [square(30, 30, 30), square(40, 40, 4)], "the island's outer ring only, as a hole");
  const tracks = [{ id: 1, name: 'Town' }, { id: 2, name: 'Isle' }, { id: 3, name: 'Sea One' }, { id: 4, name: 'Sea Two' }, { id: 5, name: 'Under' }, { id: 6, name: 'Over' }];
  const unmapped = [{ tracks: ['Under'], rects: [[0, 0, 30, 5]] }, { tracks: ['Over'], rects: [[2, 2, 3, 3]], over: true }];
  const { areas, tiles } = buildMusicAreas({ rows, tracks, unmapped, mapPages: { 'Map:Sea': page } });
  const at = (x, y) => {
    let tile = ((y & 63) << 6) | (x & 63);
    for (const run of tiles[0][0].split(',')) {
      const [id, count = 1] = run.split('*');
      if (tile < Number(count)) return id === '-' ? undefined : areas[Number(id)].names.join('/');
      tile -= Number(count);
    }
  };
  assert.equal(at(45, 45), 'Sea One/Sea Two', "the map page's songs share its polygon");
  assert.equal(at(42, 42), 'Isle', 'the island cut out of the sea keeps its own area');
  assert.equal(at(5, 1), 'Town', 'a Wiki polygon wins over a rectangle under it');
  assert.equal(at(25, 1), 'Under', 'which fills where the Wiki has nothing');
  assert.equal(at(2, 2), 'Over', 'a rectangle over the Wiki wins');
});

test('import-music-areas: the smallest Wiki polygon on a tile wins, holes and history left out', async () => {
  const { buildMusicAreas, polygonSize } = await import('../scripts/import-music-areas.mjs');
  const square = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
  assert.equal(polygonSize([square(0, 0, 10), square(2, 2, 2), square(20, 20, 3)]), 100 - 4 + 9, 'a hole subtracts, a separate piece adds');
  const map = (title, rings, { plane = 0, historic = false } = {}) => ({
    title, page_name: title,
    ...(historic ? { 'map.is_historic': '' } : {}),
    'map.features': JSON.stringify([{ type: 'Feature', properties: { mapID: -1, plane }, geometry: { type: 'Polygon', coordinates: rings } }]),
  });
  const tracks = [
    { id: 1, name: 'Town' }, { id: 2, name: 'Town 2' }, { id: 3, name: 'Hall' },
    { id: 4, name: 'Old' }, { id: 6, name: 'Upstairs' }, { id: 9, name: 'Cave' },
    { id: 10, name: 'Work\t Work' }, // the cache writes a comma as a tab
  ];
  const town = [square(0, 0, 128), square(32, 32, 4)]; // with a hole at (32..35, 32..35)
  const rows = [
    map('Town 2', town), map('Town', town),
    map('Hall', [square(10, 10, 2)]), // inside the town, and smaller
    map('Old', [square(0, 0, 256)], { historic: true }),
    map('Upstairs', [square(0, 0, 2)], { plane: 1 }),
    map('Gone', [square(500, 500, 8)]), // not in the cache
    map('Work Work', [square(300, 300, 4)]),
  ];
  // Region (1, 0) lies under the town; region (2, 0) has no Wiki polygon.
  const unmapped = [{ tracks: ['Cave'], regions: [(1 << 8) | 0, (2 << 8) | 0] }];
  const { areas, tiles, unknown } = buildMusicAreas({ rows, tracks, unmapped });
  assert.deepEqual(areas.map(({ names }) => names), [['Cave'], ['Hall'], ['Town', 'Town 2'], ['Upstairs'], ['Work\t Work']]);
  assert.deepEqual(unknown, ['Gone']);
  const area = (plane, x, y) => {
    const runs = tiles[plane]?.[((x >> 6) << 8) | (y >> 6)];
    if (!runs) return undefined;
    let tile = ((y & 63) << 6) | (x & 63);
    for (const run of runs.split(',')) {
      const [id, count = 1] = run.split('*');
      if (tile < Number(count)) return id === '-' ? undefined : areas[Number(id)].names[0];
      tile -= Number(count);
    }
  };
  assert.equal(area(0, 5, 5), 'Town', 'polygons with the same tracks are one area');
  assert.equal(area(0, 11, 11), 'Hall', 'the smaller polygon wins');
  assert.equal(area(0, 12, 12), 'Town', "the tile past the hall's edge");
  assert.equal(area(0, 33, 33), undefined, 'a hole is no area');
  assert.equal(area(0, 127, 127), 'Town', 'the polygon crosses into other regions, up to its edge');
  assert.equal(area(0, 5, 130), undefined, 'outside every polygon, and the historic map ignored');
  assert.equal(area(1, 1, 1), 'Upstairs');
  assert.equal(area(1, 5, 5), undefined, 'upper floors have their own grids');
  assert.equal(area(0, 70, 5), 'Town', 'a Wiki polygon wins over the unmapped region under it');
  assert.equal(area(0, 130, 5), 'Cave', 'the unmapped region fills where the Wiki has nothing');
});

test('playing a song selects its native Music DB row in the now-playing varp', async () => {
  await setup();
  const player = makePlayer();
  const row = api.core.Music.tracks().find(({ id }) => id === 549);
  assert.equal(row.rowId, 2670);
  handlers.get('audio:play-song')[0]({ player, trackId: 549 });
  assert.deepEqual(player.configs, [[1338, 1 << 25], [3883, 2670]]);
  assert.deepEqual(player.scripts, [[3936]]);
});

test('entering a music area unlocks all its tracks in manual mode, the picked one first, and starts none', async t => {
  await setup();
  const lumbridge = api.core.Music.tracksAt(3222, 3218, 0);
  assert.deepEqual(lumbridge.map(id => trackNames[id]), ['Autumn Voyage', 'Book of Spells', 'Dream', 'Flute Salad', 'Harmony', 'Yesteryear']);
  const player = {
    getLocation: () => new Location(3222, 3218, 0),
    getArea: () => null,
    getAudioSettings: () => ({ 18: 1 }),
    getPacketSender: () => ({ sendSong() { assert.fail('manual mode must not start area music'); } }),
  };
  const session = new PlayerSession({ isOpen: true });
  session.setPlayer(player);
  // Region-item bookkeeping is independent from music and requires a fully initialized Player.
  session.lastGroundItemRegion = 12850;
  session.lastGroundItemLevel = 0;
  t.mock.method(Math, 'random', () => 0.99);
  const emit = PluginManager.emitCustomEvent;
  const unlocked = [];
  PluginManager.emitCustomEvent = (name, payload) => {
    if (name === 'music:unlock-track') {
      assert.equal(payload.player, player);
      unlocked.push(trackNames[payload.trackId]);
    }
  };
  try {
    try { session.flush(); } catch { /* the fake player stops the rest of flush; music ran first */ }
  } finally {
    PluginManager.emitCustomEvent = emit;
  }
  assert.deepEqual(unlocked, ['Yesteryear', 'Autumn Voyage', 'Book of Spells', 'Dream', 'Flute Salad', 'Harmony']);
});

test('PacketSender unlocks only after the song packet is accepted', async () => {
  await setup();
  const events = [];
  const emit = PluginManager.emitCustomEvent;
  PluginManager.emitCustomEvent = (name, payload) => events.push([name, payload]);
  try {
    const player = { getSession: () => ({ sendClientPacket: () => true }) };
    new PacketSender(player).sendSong(549);
    assert.equal(events.length, 1);
    assert.equal(events[0][0], 'audio:play-song');
    assert.equal(events[0][1].player, player);
    assert.equal(events[0][1].trackId, 549);

    events.length = 0;
    const rejectedPlayer = { getSession: () => ({ sendClientPacket: () => false }) };
    new PacketSender(rejectedPlayer).sendSong(549);
    assert.deepEqual(events, []);
  } finally {
    PluginManager.emitCustomEvent = emit;
  }
});

test('music cape purchase allows the exact coin stack to free the second reward slot', async () => {
  await setup();
  questAnswer = undefined;
  diaryAnswer = undefined;
  const player = makePlayer({ tracks: catalog.nonHolidayTrackIds, coins: 99000, freeSlots: 1 });
  MusicPlugin._test.buyMusicCape(player);
  assert.deepEqual(player.items, [
    [api.core.ItemIdentifiers.MUSIC_CAPE, 1],
    [api.core.ItemIdentifiers.MUSIC_HOOD, 1],
  ]);
  assert.equal(player.attrs.get(Progress.CAPE_OWNED_ATTRIBUTE), true);
  assert.equal(player.attrs.get(Progress.AIR_GUITAR_UNLOCKED_ATTRIBUTE), true);
  assert.deepEqual(player.varbits, [[4673, 1]]);
  assert.equal(player.inventory.getAmount(995), 0);
});

test('music progress refuses an empty catalogue and uses all cache-defined native unlock slots', async () => {
  await setup();
  const player = makePlayer();
  assert.equal(Progress.allUnlocked(player, []), false);
  assert.equal(catalog.allTrackIds.length > 800, true);
  assert.equal(Object.keys(catalog.slotByTrackId).length > catalog.allTrackIds.length, true);
});

test('music tab restores native jukebox row and now-playing actions after root mounts', async () => {
  await setup();
  const player = makePlayer();
  MusicPlugin._test.enableMusicActions(player);
  assert.deepEqual(player.flags, [
    [(239 << 16) | 11, 0, api.core.CacheDefinitions.getDbTableRows(44).length - 1, 62],
    [(239 << 16) | 4, -1, -1, 60],
    [(239 << 16) | 21, 0, 7, 2], // the playlist dropdown's rows, op1, as live sends at login
  ]);
  assert.deepEqual(player.scripts, [[3936]]);
  const mountedFlags = player.flags.slice();
  player.flags.length = 0;
  player.scripts.length = 0;
  // Welcome's settled mount event runs even when a later plugin consumes its Play click.
  api.emitCustomEvent('gameframe:ready', { player });
  await Promise.resolve();
  assert.deepEqual(player.flags, mountedFlags, 'restore row operations after the actual welcome bootstrap');
  assert.deepEqual(player.scripts, [[3936]]);
});

test('invalid music cape is banked when full and destroyed for ultimate ironmen', async () => {
  await setup();
  const originalUnequip = api.core.EquipPacketListener.unequip;
  api.core.EquipPacketListener.unequip = () => false;
  const cape = { getId: () => api.core.ItemIdentifiers.MUSIC_CAPE };
  function playerForFallback(ironmanMode) {
    const slots = [];
    slots[api.core.Equipment.CAPE_SLOT] = cape;
    const equipment = {
      getItems: () => slots,
      forSlot: (slot) => slots[slot],
      set(slot, item) { slots[slot] = item; },
      refreshItems() {},
    };
    const bankItems = [];
    const bank = { getFreeSlots: () => 1, add(item) { bankItems.push(item); }, refreshItems() {} };
    const player = makePlayer();
    player.getEquipment = () => equipment;
    player.getBanks = () => [bank];
    player.getAttribute = (key) => key === 'ironman:mode' ? ironmanMode : player.attrs.get(key);
    player.getUpdateFlag = () => ({ flag() {} });
    player.bankItems = bankItems;
    player.slots = slots;
    return player;
  }
  try {
    const regular = playerForFallback(undefined);
    MusicPlugin._test.removeInvalidEquippedCape(regular);
    assert.deepEqual(regular.bankItems, [cape]);
    assert.equal(regular.slots[api.core.Equipment.CAPE_SLOT].getId(), -1);

    const ultimate = playerForFallback('ultimate');
    MusicPlugin._test.removeInvalidEquippedCape(ultimate);
    assert.equal(ultimate.slots[api.core.Equipment.CAPE_SLOT].getId(), -1);
    assert.match(ultimate.messages[0], /destroyed/);
  } finally {
    api.core.EquipPacketListener.unequip = originalUnequip;
  }
});

// From one song to another live sends the MidiSongV2 defaults 0/60/60/0 (fade-out delay/speed, fade-in
// delay/speed, in client cycles). Before a jingle ours sends the current track with all four fades 0,
// and the client resumes it when the jingle ends; live sends silence there (server/docs/music.md).
test('encodePlaySong carries the live fade defaults, or the fades it is given', () => {
  const { encodePlaySong } = require('../dist/net/protocol/ClientProtocol');
  const body = (packet) => packet.subarray(packet.length - 10);
  assert.deepEqual([...body(encodePlaySong(454))], [1, 198, 0, 0, 0, 60, 0, 60, 0, 0]);
  assert.deepEqual([...body(encodePlaySong(454, { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 }))], [1, 198, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('sendJingle first re-sends the current track with zero fades, then the jingle, and returns the sender', async () => {
  await setup();
  const frames = [];
  const player = { getSession: () => ({ sendClientPacket: (frame) => { frames.push(frame); return true; }, getCurrentMusicTrack: () => 454 }) };
  const sender = new PacketSender(player);
  const emit = PluginManager.emitCustomEvent;
  PluginManager.emitCustomEvent = () => {};
  try {
    assert.equal(sender.sendJingle(18), sender);
  } finally {
    PluginManager.emitCustomEvent = emit;
  }
  assert.deepEqual(frames.map((f) => f[0]), [133, 132], 'PLAY_SONG then PLAY_JINGLE');
  assert.deepEqual([...frames[0].subarray(frames[0].length - 10)], [1, 198, 0, 0, 0, 0, 0, 0, 0, 0], 'the current track, zero fades');
  assert.deepEqual([...frames[1].subarray(frames[1].length - 5)], [0, 18, 0, 0, 0]);

  frames.length = 0;
  const silent = { getSession: () => ({ sendClientPacket: (frame) => { frames.push(frame); return true; }, getCurrentMusicTrack: () => -1 }) };
  const quiet = new PacketSender(silent);
  assert.equal(quiet.sendJingle(18), quiet);
  assert.deepEqual(frames.map((f) => f[0]), [132], 'no known track: only the jingle');
});

test('PlayerSession remembers the track it started for the region, for the pre-jingle re-send', async t => {
  await setup();
  t.mock.method(Math, 'random', () => 0); // Lumbridge shuffles: pick its own track, first in the list.
  const trackId = api.core.Music.tracksAt(3222, 3218, 0)[0];
  const songs = [];
  const player = {
    getLocation: () => new Location(3222, 3218, 0),
    getArea: () => null,
    getAudioSettings: () => ({ 18: 0 }),
    getPacketSender: () => ({ sendSong: (id) => { songs.push(id); } }),
  };
  const session = new PlayerSession({ isOpen: true });
  session.setPlayer(player);
  session.lastGroundItemRegion = 12850;
  session.lastGroundItemLevel = 0;
  assert.equal(session.getCurrentMusicTrack(), -1, 'nothing before the first flush');
  const emit = PluginManager.emitCustomEvent;
  PluginManager.emitCustomEvent = () => {};
  try {
    try { session.flush(); } catch { /* the fake player stops the rest of flush; music ran first */ }
  } finally {
    PluginManager.emitCustomEvent = emit;
  }
  assert.deepEqual(songs, [trackId]);
  assert.equal(session.getCurrentMusicTrack(), trackId);
});

// Live (rsprox revs 236-241): when the music or master volume rises from 0, with the other up, the server
// sends track 147 (silence) with zero fades on that tick and the current track with zero fades on the
// next, in every music mode; dropping to 0 sends nothing.
test('raising the music volume from 0 re-sends silence, then the current track, with zero fades', async () => {
  await setup();
  const changed = handlers.get('audio:setting-changed');
  assert.ok(changed && changed.length, 'the Music plugin listens for audio setting changes');
  const songs = [];
  const player = {
    getAudioSettings: () => ({ 18: 0, 168: 5 }),
    getSession: () => ({ getCurrentMusicTrack: () => 454 }),
    getPacketSender: () => ({ sendSong: (id, fades) => { songs.push([id, fades]); } }),
    isRegistered: () => true,
  };
  const tasks = [];
  const submit = api.core.TaskManager.submit;
  api.core.TaskManager.submit = (task) => { tasks.push(task); };
  try {
    for (const handler of changed) handler({ player, varpId: 168, previous: 0, value: 5 });
    assert.deepEqual(songs, [[147, { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 }]], 'silence now');
    assert.equal(tasks.length, 1, 'the track follows on the next tick');
    tasks[0].execute();
    assert.deepEqual(songs[1], [454, { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 }]);

    songs.length = 0; tasks.length = 0;
    for (const handler of changed) handler({ player, varpId: 168, previous: 5, value: 0 });
    for (const handler of changed) handler({ player, varpId: 168, previous: 5, value: 60 });
    for (const handler of changed) handler({ player, varpId: 169, previous: 0, value: 60 });
    assert.deepEqual(songs, [], 'only a rise of the music volume from 0 restarts anything');
    assert.deepEqual(tasks, []);

    const silent = { ...player, getSession: () => ({ getCurrentMusicTrack: () => -1 }) };
    for (const handler of changed) handler({ player: silent, varpId: 168, previous: 0, value: 5 });
    assert.deepEqual(songs, [], 'no region track known: nothing to restart');
  } finally {
    api.core.TaskManager.submit = submit;
  }
});

test('a music volume varp from the client announces audio:setting-changed with the old and new value', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const events = [];
  const emit = PluginManager.emitCustomEvent;
  PluginManager.emitCustomEvent = (name, payload) => { if (name === 'audio:setting-changed') events.push(payload); };
  try {
    const player = new Player(null);
    assert.equal(player.getAudioSettings()[168], 100);
    assert.equal(player.applyAudioSettingFromClient(168, 0), true);
    assert.equal(player.applyAudioSettingFromClient(168, 0), true, 'the same value again');
    assert.equal(player.applyAudioSettingFromClient(168, 5), true);
    assert.equal(player.applyAudioSettingFromClient(4242, 5), false, 'not an audio varp');
    assert.deepEqual(events.map((e) => [e.varpId, e.previous, e.value]), [[168, 100, 0], [168, 0, 5]], 'only changes are announced');
    assert.equal(events[0].player, player);
  } finally {
    PluginManager.emitCustomEvent = emit;
  }
});

// Review on #1077: the next-tick restart must not send a track that is no longer current. Raise the
// volume from 0 with track 454 current, change the region track to 999 before the queued tick runs:
// the session already sent 999, so the restart must not put 454 back. The same goes for a music
// volume dropped to 0 again, and a second rise that queued its own restart.
test('the next-tick restart is dropped when the track or volume changed in between', async () => {
  await setup();
  const [changed] = handlers.get('audio:setting-changed');
  let current = 454;
  let settings = { 18: 0, 168: 5 };
  const songs = [];
  const player = {
    getAudioSettings: () => settings,
    getSession: () => ({ getCurrentMusicTrack: () => current }),
    getPacketSender: () => ({ sendSong: (id) => { songs.push(id); } }),
    isRegistered: () => true,
  };
  const tasks = [];
  const submit = api.core.TaskManager.submit;
  api.core.TaskManager.submit = (task) => { tasks.push(task); };
  const rise = () => changed({ player, varpId: 168, previous: 0, value: settings[168] });
  try {
    rise();
    current = 999; // region change before the next tick; the session sent 999 itself
    tasks.shift().execute();
    assert.deepEqual(songs, [147], 'the old track is not replayed over the new one');

    songs.length = 0; current = 454;
    rise();
    settings = { 18: 0, 168: 0 };
    tasks.shift().execute();
    assert.deepEqual(songs, [147], 'volume back at 0: nothing more');

    songs.length = 0; settings = { 18: 0, 168: 5 };
    rise();
    rise();
    tasks.shift().execute();
    tasks.shift().execute();
    assert.deepEqual(songs, [147, 147, 454], 'two rises in one tick restart the track once');
  } finally {
    api.core.TaskManager.submit = submit;
  }
});

function tracksNamed(name) {
  return Object.keys(trackNames).map(Number).filter((id) => trackNames[id] === name);
}

function questHintTracks(questName) {
  return QuestUnlocks.entriesForQuest(catalog.questUnlocks.entries, questName)
    .filter(({ requires }) => (requires.all ?? requires.any).length === 1)
    .map(({ trackId }) => catalog.canonicalTrackBySlot[catalog.slotByTrackId[trackId].key]);
}

test('quest unlock hints parse into the quests they need', () => {
  assert.deepEqual(QuestUnlocks.parseQuestHint('during the Dragon Slayer II quest.'), { all: ['Dragon Slayer II'] });
  assert.deepEqual(QuestUnlocks.parseQuestHint("during the General's Shadow miniquest."), { all: ["General's Shadow"] });
  assert.deepEqual(QuestUnlocks.parseQuestHint('after completing the While Guthix Sleeps and Dragon Slayer II quests.'),
    { all: ['While Guthix Sleeps', 'Dragon Slayer II'] });
  assert.deepEqual(QuestUnlocks.parseQuestHint('during The Heart of Darkness or Perilous Moons quest.'),
    { any: ['Heart of Darkness', 'Perilous Moons'] });
  assert.deepEqual(QuestUnlocks.parseQuestHint('during the Rag and Bone Man III quest.'), { all: ['Rag and Bone Man III'] });
  assert.equal(QuestUnlocks.parseQuestHint('in Varrock.'), undefined);
  assert.equal(QuestUnlocks.parseQuestHint('while fighting the Alchemical Hydra.'), undefined);
  assert.equal(QuestUnlocks.parseQuestHint('during a Christmas event.'), undefined);
  // A hint's name may be the registered one, "<name> Quest" or the first of a numbered pair.
  assert.equal(QuestUnlocks.hintNamesQuest('Observatory', 'Observatory Quest'), true);
  assert.equal(QuestUnlocks.hintNamesQuest('Monkey Madness', 'Monkey Madness I'), true);
  assert.equal(QuestUnlocks.hintNamesQuest('Monkey Madness', 'Monkey Madness II'), false);
  assert.equal(QuestUnlocks.hintNamesQuest('Another Slice of H.A.M', 'Another Slice of H.A.M.'), true);
  assert.equal(QuestUnlocks.hintNamesQuest('Blood Moon Rises', 'The Blood Moon Rises'), true);
});

test('completing a quest unlocks the tracks whose cache hint names it, with the live message, once', async () => {
  await setup();
  completedQuests = new Set([QuestUnlocks.normaliseQuestName('Dragon Slayer II')]);
  const expected = [...new Set(questHintTracks('Dragon Slayer II'))].sort((a, b) => a - b);
  for (const name of ['Oncoming Foe', 'The Dragon Slayer', 'Lucid Dream']) {
    assert.ok(tracksNamed(name).some((id) => expected.includes(id)), `${name} is hinted by Dragon Slayer II`);
  }
  const player = makePlayer();
  const completed = { player, key: 'dragon_slayer_ii', quest: { key: 'dragon_slayer_ii', name: 'Dragon Slayer II' } };
  handlers.get('quest:completed')[0](completed);
  assert.deepEqual(player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE), expected);
  assert.equal(player.messages.length, expected.length);
  assert.ok(player.messages.includes('You have unlocked a new music track: <col=e00a19>Oncoming Foe'));
  handlers.get('quest:completed')[0](completed);
  assert.equal(player.messages.length, expected.length, 'an unlocked track is not announced again');
  completedQuests = new Set();
});

test('a hint that needs two quests waits for both, and an unknown quest never counts as complete', async () => {
  await setup();
  const [THE_KIN] = tracksNamed('The Kin');
  const kin = catalog.questUnlocks.entries.find(({ trackId }) => trackId === THE_KIN);
  assert.deepEqual(kin.requires, { all: ['While Guthix Sleeps', 'Dragon Slayer II'] });
  completedQuests = new Set([QuestUnlocks.normaliseQuestName('While Guthix Sleeps')]);
  const player = makePlayer();
  MusicPlugin._test.onQuestCompleted({ player, quest: { name: 'While Guthix Sleeps' } });
  const unlocked = () => player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE);
  assert.ok(unlocked().includes(tracksNamed('Temple Desecrated')[0]), 'its own tracks unlock');
  assert.ok(!unlocked().includes(THE_KIN), 'The Kin waits for Dragon Slayer II');
  completedQuests.add(QuestUnlocks.normaliseQuestName('Dragon Slayer II'));
  MusicPlugin._test.onQuestCompleted({ player, quest: { name: 'Dragon Slayer II' } });
  assert.ok(unlocked().includes(THE_KIN));

  // "or": either quest. Neither is registered here, so only the quest that just completed counts.
  const [LOST_TO_TIME] = tracksNamed('Lost to Time');
  const lost = catalog.questUnlocks.entries.find(({ trackId }) => trackId === LOST_TO_TIME);
  assert.deepEqual(lost.requires, { any: ['Heart of Darkness', 'Perilous Moons'] });
  const other = makePlayer();
  assert.equal(MusicPlugin._test.questComplete(other, 'Perilous Moons'), undefined);
  MusicPlugin._test.unlockQuestTracks(other, 'Perilous Moons');
  assert.ok(other.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE).includes(LOST_TO_TIME));
  completedQuests = new Set();
});

test('a hinted name reaches the quest it is an alias of, and only that one', async () => {
  await setup();
  completedQuests = new Set(['observatory quest', 'monkey madness ii']);
  const player = makePlayer();
  MusicPlugin._test.onQuestCompleted({ player, quest: { name: 'Observatory Quest' } });
  assert.deepEqual(player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE), tracksNamed('Look to the Stars'));
  MusicPlugin._test.onQuestCompleted({ player, quest: { name: 'Monkey Madness II' } });
  const unlocked = player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE);
  assert.ok(unlocked.includes(tracksNamed('Monkey Badness')[0]), 'Monkey Madness II unlocks its own tracks');
  assert.ok(!unlocked.includes(tracksNamed('Showdown')[0]), '"Monkey Madness" hints mean the first quest, not the second');
  completedQuests = new Set();
});

test('login unlocks what completed quests should have, without announcing it', async () => {
  await setup();
  completedQuests = new Set([QuestUnlocks.normaliseQuestName('Dragon Slayer II')]);
  const expected = [...new Set(questHintTracks('Dragon Slayer II'))].sort((a, b) => a - b);
  const player = makePlayer();
  loginHandlers[0]({ player });
  assert.deepEqual(player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE).filter((id) => expected.includes(id)), expected);
  assert.deepEqual(player.messages, []);
  const slot = catalog.slotByTrackId[expected[0]];
  const sent = player.configs.find(([id]) => id === slot.varp);
  assert.ok(sent && (sent[1] & (1 << slot.bit)) !== 0, 'the restored varps carry the quest track');
  completedQuests = new Set();
});

test('a completed holiday is backfilled into the login varps it is sent with', async () => {
  await setup();
  const Holiday = require('../plugins/world/HolidayUnlocks.Music');
  const previous = handlers.get('events:completed') ?? [];
  handlers.set('events:completed', [...previous, (request) => {
    if (request.completion === 'christmas-2025') request.completed = true;
  }]);
  try {
    const player = makePlayer();
    for (const handler of loginHandlers) handler({ player });
    const backfilled = Holiday.tracksFor(3).filter((id) => trackNames[id] !== 'All the Trimmings');
    for (const id of backfilled) {
      const slot = catalog.slotByTrackId[id];
      const sent = player.configs.filter(([varp]) => varp === slot.varp).at(-1)?.[1];
      assert.ok(sent !== undefined && (sent & (1 << slot.bit)) !== 0,
        `track ${id} is in the login varps`);
    }
    assert.deepEqual(player.messages, [], 'the backfill is silent');
  } finally {
    handlers.set('events:completed', previous);
  }
});

test('every quest a cache hint names is a registered quest, or a known missing one', async () => {
  await setup();
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, '..', 'plugins', 'quests', 'quests');
  const registered = new Set();
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.Quest.js'))) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    // registerQuest(api, { key, name, ... }) opens the def literal; its name is the first one in it.
    // The name is a string, or a constant of the file (`name: PAGE` with `const PAGE = "Eagles' Peak"`).
    for (const match of source.matchAll(/registerQuest\(\w+,\s*\{[^]*?\bname:\s*(?:"([^"]+)"|(\w+))/g)) {
      const constant = match[2] && new RegExp(`const ${match[2]}\\s*=\\s*"([^"]+)"`).exec(source);
      if (match[1] ?? constant?.[1]) registered.add(match[1] ?? constant[1]);
    }
  }
  assert.ok(registered.size > 100, `found ${registered.size} quest definitions`);
  // Quests the server has not got yet; their tracks stay locked until it does.
  const knownMissing = ['A Night at the Theatre', 'Blood Moon Rises', 'Garden of Death',
    'Lair of Tarn Razorlor', 'Song of the Elves', 'While Guthix Sleeps',
    // Rev 242: The Writing's on the Wall (its track hint drops the "The").
    "Writing's on the Wall",
    // Rev 243: tracks whose quests the server has not got.
    'Rag and Bone Man III', 'Graveyard'];
  const unmatched = catalog.questUnlocks.questNames
    .filter((hint) => ![...registered].some((name) => QuestUnlocks.hintNamesQuest(hint, name)));
  assert.deepEqual(unmatched.filter((name) => !knownMissing.includes(name)), [],
    'a hint names a quest no definition is registered under: add an alias or the quest');
  const nowPresent = knownMissing.filter((name) => !unmatched.includes(name));
  if (nowPresent.length) console.log(`[music] quests once missing are now registered: ${nowPresent.join(', ')}`);
});

test('"during The Digsite quest." is The Dig Site: its completion and a later login both unlock Venture 2', async () => {
  await setup();
  const [VENTURE_2] = tracksNamed('Venture 2');
  const venture = catalog.questUnlocks.entries.find(({ trackId }) => trackId === VENTURE_2);
  assert.deepEqual(venture.requires, { all: ['Digsite'] });
  completedQuests = new Set([QuestUnlocks.normaliseQuestName('The Dig Site')]);
  const player = makePlayer();
  MusicPlugin._test.onQuestCompleted({ player, quest: { key: 'the_dig_site', name: 'The Dig Site' } });
  assert.ok(player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE).includes(VENTURE_2), 'on completion');
  const saved = makePlayer();
  loginHandlers[0]({ player: saved });
  assert.ok(saved.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE).includes(VENTURE_2), 'at login, for a save from before');
  assert.deepEqual(saved.messages, []);
  completedQuests = new Set();
});

test('the tracks #10870 names have an unlock slot and a place that plays them', async () => {
  await setup();
  const { Music } = api.core;
  // Elementary's unlock bank came with musicmulti_28.
  assert.deepEqual(catalog.slotByTrackId[897], { ...catalog.slotByTrackId[897], varp: 6014, bit: 0 });
  // The Corporeal Beast's lair players go to, either side of its passage, and the Wyvern Cave's own floor.
  assert.deepEqual(Music.tracksAt(2964, 4254, 2), [429]);
  assert.deepEqual(Music.tracksAt(2974, 4257, 2), [430]);
  assert.deepEqual(Music.tracksAt(3604, 10231, 0), [514]);
});

test('area music follows actual same-region movement, dynamic selection and manual mode without replaying', async t => {
  await setup();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  MusicPlugin.register(PluginManager.createApi('Music'));
  const delivered = [];
  const session = new PlayerSession({ isOpen: () => true, send: frame => delivered.push(Buffer.from(frame)) });
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('areamusic');
  t.mock.method(Math, 'random', () => 0); // Lumbridge shuffles: pick its own track, first in the list.
  assert.equal(core.World.getPlayers().add(player), true);
  player.setLocation(new Location(3222, 3218, 0));
  player.setNeedsPlacement(false);
  const regionTrack = core.Music.tracksAt(3222, 3218, 0)[0];
  const [first, second, third] = catalog.allTrackIds.filter(id => id !== regionTrack && !catalog.autoUnlockTrackIds.includes(id));
  let selected = first;
  class MusicArea extends core.Area { getMusicTrack() { return selected; } }
  const area = new MusicArea([new core.Boundary(3220, 3221, 3218, 3218, 0)]);
  PluginManager.createApi('MusicAreaTest').registerArea(area);
  t.after(() => {
    if (player.getArea()) player.getArea().leave(player, true);
    player.setArea(null);
    const index = AreaManager.areas.indexOf(area);
    if (index >= 0) AreaManager.areas.splice(index, 1);
    AreaManager.get(player.getLocation()); // Refresh the index after removing this temporary area.
    core.World.getPlayers().remove(player);
  });
  let tick = 0;
  const songIds = frames => frames.filter(frame => frame[0] === 133).map(frame => frame.readUInt16BE(frame.length - 10));
  async function flush() {
    session.flush(++tick);
    const frames = [...session.pendingPackets]; // Observe real native encoder output before its normal microtask delivery.
    await Promise.resolve();
    return songIds(frames);
  }
  function walkTo(x) {
    player.getMovementQueue().addSteps(new Location(x, 3218, 0));
    for (let step = 0; step < 8 && player.getLocation().getX() !== x; step++) {
      player.getMovementQueue().process();
      AreaManager.process(player);
    }
    assert.equal(player.getLocation().getX(), x, 'the actual movement queue reaches its destination');
  }
  assert.deepEqual(await flush(), [regionTrack]);
  walkTo(3221);
  assert.equal(player.getArea(), area);
  assert.deepEqual(await flush(), [first], 'entering an area inside the same map region changes the selected song');
  assert.equal(session.getCurrentMusicTrack(), first);
  assert.equal(Progress.isUnlocked(player, first), true);
  assert.deepEqual(await flush(), [], 'ordinary ticks must not restart the area song');
  player.getPacketSender().sendJingle(18);
  assert.deepEqual(songIds(session.pendingPackets), [first], 'the real jingle prelude resumes the area selection');
  await Promise.resolve();
  selected = second;
  assert.deepEqual(await flush(), [second], 'a live area policy change is observed without moving regions');
  player.setAudioSetting(18, 1);
  assert.deepEqual(await flush(), []);
  selected = third;
  assert.deepEqual(await flush(), [], 'manual mode must not start the new area song');
  assert.equal(Progress.isUnlocked(player, third), true, 'manual mode still unlocks the entered area track');
  assert.deepEqual(await flush(), []);
  player.setAudioSetting(18, 0);
  assert.deepEqual(await flush(), [third], 'automatic mode starts the current area selection');
  walkTo(3222);
  assert.equal(player.getArea(), null);
  assert.deepEqual(await flush(), [regionTrack], 'leaving the area restores the normal region song');
  assert.deepEqual(await flush(), []);
  assert.ok(delivered.length > 0, 'the real session delivers its encoded client packets');
});

test('native music Play selects the visible cache row, refuses locked tracks and survives a jingle', async t => {
  await setup();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const core = PluginManager.getCoreApi();
  MusicPlugin.register(PluginManager.createApi('MusicSelectionTest'));
  const channel = { kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('musicclick');
  t.mock.method(Math, 'random', () => 0); // Lumbridge shuffles: pick its own track, first in the list.
  assert.equal(core.World.getPlayers().add(player), true);
  player.setLocation(new Location(3222, 3218, 0));
  player.setNeedsPlacement(false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const events = [];
  const configs = new Map();
  const sender = player.getPacketSender();
  const sendConfig = sender.sendConfig.bind(sender);
  sender.sendConfig = (id, value) => { configs.set(id, value); return sendConfig(id, value); };
  PluginManager.createApi('MusicSelectionObserver').onCustomEvent('audio:play-song', event => {
    if (event.player === player) events.push(event.trackId);
  });
  t.after(() => core.World.getPlayers().remove(player));
  // music_list_setup uses db_find(music:hidden, false), BEFORE alphabetical sorting.
  const rows = core.CacheDefinitions.getDbTableRows(44).filter(row => row.int(9, 0) === 0);
  const row = rows.find(row => row.string(1) === 'Adventure');
  const track = core.Music.tracks().find(track => track.rowId === row.id);
  const click = async (slot, op = 1) => {
    await connection.dispatch([{ type: 'widget_action', widgetId: (239 << 16) | 11,
      groupId: 239, childId: 11, buttonNum: op, opId: op, slot, itemId: -1 }]);
    connection.processTurnPackets();
  };
  const songIds = () => session.pendingPackets.filter(frame => frame[0] === 133)
    .map(frame => frame.readUInt16BE(frame.length - 10));
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = message => { messages.push(message); return sendMessage(message); };
  await click(rows.indexOf(row));
  assert.deepEqual(events, [], 'a locked row cannot play or satisfy a music clue');
  assert.deepEqual(messages, ['You have not unlocked this track yet.'], 'the captured refusal, and no mode line');
  assert.equal(player.getAudioSettings()[18], 0, 'a refused selection does not change mode');
  core.RegionManager.init();
  Progress.unlock(player, track.id);
  await click(rows.indexOf(row));
  assert.deepEqual(events, [track.id], 'native Play reaches the actual playback event used by Cecilia');
  assert.equal(player.getAudioSettings()[18], 2, 'manual selection uses Single mode');
  assert.deepEqual(messages.slice(1), ['You are now using the single music mode.'], 'live announces the switch to Single');
  assert.equal(configs.get(3883), row.id);
  assert.equal(session.getCurrentMusicTrack(), track.id);
  player.getPacketSender().sendJingle(18);
  assert.deepEqual(songIds(), [track.id], 'the jingle resumes the selected track, not the old area track');
  await Promise.resolve();
  session.flush(1);
  assert.deepEqual(songIds(), [], 'the next area update does not overwrite the manual selection');
  await click(-1);
  await click(rows.length);
  await click(0xffff);
  await click(rows.indexOf(row), 3);
  assert.deepEqual(events, [track.id], 'bad slots and playlist operations cannot play a track');
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const saved = PlayerSave.fromPlayer(player);
  const restoredSession = new PlayerSession(channel);
  const restored = new Player(restoredSession);
  restoredSession.setPlayer(restored);
  saved.applyToPlayer(restored);
  restored.setAudioSetting(19, 1 << 21); // "Default to area music mode on login" turned off
  MusicPlugin._test.onMusicLogin({ player: restored });
  assert.equal(restored.getAudioSettings()[18], 2);
  assert.equal(restoredSession.getCurrentMusicTrack(), track.id, 'a fresh session resumes the saved Single selection');
  restored.setAttribute(Progress.UNLOCKED_TRACKS_ATTRIBUTE, []);
  MusicPlugin._test.onMusicLogin({ player: restored });
  assert.equal(restored.getAudioSettings()[18], 0, 'a no-longer-unlocked selection falls back to Area mode');
  player.applyAudioSettingFromClient(18, 0);
  session.flush(2);
  assert.equal(session.getCurrentMusicTrack(), core.Music.tracksAt(3222, 3218, 0)[0], 'Area mode still restores region music');
  // Live keeps Shuffle on Play (rsprox 236/03935 L24943 sets Shuffle; the Play at L25846 sends no musicplay change).
  player.applyAudioSettingFromClient(18, 1);
  const played = events.length;
  await click(rows.indexOf(row));
  assert.equal(player.getAudioSettings()[18], 1, 'Play in Shuffle mode keeps Shuffle');
  assert.deepEqual(events.slice(played), [track.id], 'and plays the clicked track');
});

test('an area track plays out, falls silent for two ticks, then another of the area starts', async t => {
  await setup();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  MusicPlugin.register(PluginManager.createApi('MusicShuffle'));
  const session = new PlayerSession({ isOpen: () => true, send: () => true });
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('musicshuffle');
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => core.World.getPlayers().remove(player));
  player.setLocation(new Location(1310, 10205, 0));
  player.setNeedsPlacement(false);
  const configs = [];
  const sender = player.getPacketSender();
  const sendConfig = sender.sendConfig.bind(sender);
  sender.sendConfig = (id, value) => { if (id === 3883) configs.push(value); return sendConfig(id, value); };
  let roll = 0;
  t.mock.method(Math, 'random', () => roll);
  const songs = async tick => {
    session.flush(tick);
    const frames = [...session.pendingPackets];
    await Promise.resolve();
    return frames.filter(frame => frame[0] === 133).map(frame => frame.readUInt16BE(frame.length - 10));
  };
  const [FIRST, SECOND, LAST] = core.Music.tracksAt(1310, 10205, 0);
  const firstLength = core.Music.lengthTicks(FIRST), lastLength = core.Music.lengthTicks(LAST);
  assert.deepEqual(await songs(100), [FIRST], 'entering the dungeon starts one of its tracks');
  assert.equal(Progress.isUnlocked(player, FIRST), true, 'and unlocks it');
  assert.equal(Progress.isUnlocked(player, SECOND) && Progress.isUnlocked(player, LAST), true, "with the rest of the area's tracks");
  player.setLocation(new Location(1240, 10150, 0));
  assert.deepEqual(await songs(101), [], 'another region of the same area keeps the track playing');
  assert.deepEqual(await songs(100 + firstLength), [], 'still playing at its cache length');
  configs.length = 0;
  assert.deepEqual(await songs(100 + firstLength + 1), [147], 'one tick later it ends in silence');
  assert.deepEqual(configs, [-1], 'with no current track');
  assert.deepEqual(await songs(100 + firstLength + 2), []);
  roll = 0.99;
  const next = 100 + firstLength + 3;
  assert.deepEqual(await songs(next), [LAST], 'two ticks later another of the area starts');
  assert.equal(Progress.isUnlocked(player, LAST), true, 'every track heard unlocks');
  roll = 0;
  assert.deepEqual(await songs(next + lastLength + 1), [147]);
  assert.deepEqual(await songs(next + lastLength + 3), [FIRST]);
  assert.notEqual(session.getCurrentMusicTrack(), SECOND);
});

test('a tile with no music area keeps the area the player came from, and its shuffle', async t => {
  await setup();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  const session = new PlayerSession({ isOpen: () => true, send: () => true });
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('musicgap');
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => core.World.getPlayers().remove(player));
  player.setLocation(new Location(1310, 10205, 0));
  player.setNeedsPlacement(false);
  t.mock.method(Math, 'random', () => 0);
  const songs = async tick => {
    session.flush(tick);
    const frames = [...session.pendingPackets];
    await Promise.resolve();
    return frames.filter(frame => frame[0] === 133).map(frame => frame.readUInt16BE(frame.length - 10));
  };
  const [FIRST, SECOND] = core.Music.tracksAt(1310, 10205, 0);
  const end = core.Music.lengthTicks(FIRST) + 1;
  assert.deepEqual(core.Music.tracksAt(1, 1, 0), [], 'a tile with no music area');
  assert.deepEqual(await songs(100), [FIRST]);
  player.setLocation(new Location(1, 1, 0));
  assert.deepEqual(await songs(101), [], 'the track plays on');
  player.setLocation(new Location(1310, 10205, 0));
  assert.deepEqual(await songs(102), [], 'and back in the area, nothing restarts');
  assert.deepEqual(await songs(100 + end), [147], 'it still ends on time');
  assert.deepEqual(await songs(100 + end + 2), [SECOND], 'and the area moves on to another track');
});

test('another song takes over from the area track, and the area track sent again starts its time anew', async t => {
  await setup();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  const session = new PlayerSession({ isOpen: () => true, send: () => true });
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('musictakeover');
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => core.World.getPlayers().remove(player));
  player.setLocation(new Location(1310, 10205, 0));
  player.setNeedsPlacement(false);
  t.mock.method(Math, 'random', () => 0);
  const songs = async tick => {
    session.flush(tick);
    const frames = [...session.pendingPackets];
    await Promise.resolve();
    return frames.filter(frame => frame[0] === 133).map(frame => frame.readUInt16BE(frame.length - 10));
  };
  const [FIRST, SECOND] = core.Music.tracksAt(1310, 10205, 0), BOSS = 549;
  const end = core.Music.lengthTicks(FIRST) + 1;
  assert.deepEqual(await songs(10), [FIRST]);
  player.getPacketSender().sendSong(BOSS);
  await Promise.resolve();
  assert.deepEqual(await songs(10 + end), [], "a plugin's song is not cut off when the area track's time is up");
  player.setLocation(new Location(3222, 3218, 0));
  assert.deepEqual(await songs(600), [core.Music.tracksAt(3222, 3218, 0)[0]], 'a new area takes the music back');
  player.setLocation(new Location(1310, 10205, 0));
  assert.deepEqual(await songs(700), [FIRST]);
  assert.deepEqual(await songs(800), []);
  player.getPacketSender().sendSong(FIRST, { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 });
  await Promise.resolve();
  assert.deepEqual(await songs(800 + end), [], 'the same track sent again (the volume restart) plays its full length from then: tick 801');
  assert.deepEqual(await songs(801 + end), [147]);
  assert.equal(session.getCurrentMusicTrack(), -1, 'between tracks there is none for a jingle to resume');
  player.setLocation(new Location(1240, 10150, 0));
  assert.deepEqual(await songs(801 + end + 1), [], 'a step to another part of the same area waits out the gap');
  assert.deepEqual(await songs(801 + end + 2), [SECOND], 'then another of its tracks, never the one that ended');
});

test("the Champions' Guild basement plays Title Fight, and its arena Victory is Mine", async t => {
  await setup();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  MusicPlugin.register(PluginManager.createApi('MusicTileAreas'));
  const TITLE_FIGHT = 525, VICTORY_IS_MINE = 528;
  const session = new PlayerSession({ isOpen: () => true, send: () => true });
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername('musictileareas');
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => core.World.getPlayers().remove(player));
  player.setLocation(new Location(3150, 9740, 0));
  player.setNeedsPlacement(false);
  t.mock.method(Math, 'random', () => 0.99);
  const songs = async tick => {
    session.flush(tick);
    const frames = [...session.pendingPackets];
    await Promise.resolve();
    return frames.filter(frame => frame[0] === 133).map(frame => frame.readUInt16BE(frame.length - 10));
  };
  assert.deepEqual(await songs(10), [TITLE_FIGHT]);
  assert.deepEqual(await songs(11), [], 'ordinary ticks keep it');
  player.setLocation(new Location(3151, 9741, 0));
  assert.deepEqual(await songs(12), [], 'a step inside the same area keeps it');
  const length = core.Music.lengthTicks(TITLE_FIGHT);
  assert.deepEqual(await songs(10 + length + 1), [147]);
  assert.deepEqual(await songs(10 + length + 3), [TITLE_FIGHT], 'a one-track area plays its track again');
  assert.equal(Progress.isUnlocked(player, VICTORY_IS_MINE), false);
  player.setLocation(new Location(3170, 9758, 0));
  assert.deepEqual(await songs(10 + length + 4), [VICTORY_IS_MINE], 'the arena, in the same map region, is another area');
  assert.equal(Progress.isUnlocked(player, TITLE_FIGHT), true);
  assert.equal(Progress.isUnlocked(player, VICTORY_IS_MINE), true);
});

/** A real player and session at a tile, with the Music plugin on the real PluginManager. */
async function musicSession(t, name, location) {
  await setup();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  MusicPlugin.register(PluginManager.createApi(`Music-${name}`));
  const session = new PlayerSession({ isOpen: () => true, send: () => true });
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(name);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => core.World.getPlayers().remove(player));
  player.setLocation(location);
  player.setNeedsPlacement(false);
  const messages = [];
  player.sendMessage = message => messages.push(message);
  const songs = async tick => {
    session.flush(tick);
    const frames = [...session.pendingPackets];
    await Promise.resolve();
    return frames.filter(frame => frame[0] === 133).map(frame => frame.readUInt16BE(frame.length - 10));
  };
  return { core, session, player, messages, songs };
}

test('the music settings varp: the client sets its bits, the server keeps its own, and both survive a save', async t => {
  const { core, player } = await musicSession(t, 'musicsettings', new Location(3222, 3218, 0));
  const sender = player.getPacketSender();
  assert.equal(player.getAudioSettings()[19], 1, 'a new player has "play the last track" on, as live sends at login');
  sender.sendVarbit(8371, 2); // music_cape_status, the server's
  sender.sendVarbit(4814, 1); // trawler_camera_static, the server's
  const serverBits = sender.getVarp(19);
  // The client turns the loop off, hides unlock messages and picks Classic areas; its copy of the
  // varp still carries the server's bits, and a stale copy might not.
  const clientValue = (1 << 9) | (1 << 10);
  assert.equal(player.applyAudioSettingFromClient(19, clientValue), true);
  assert.equal(player.getAudioSettings()[19], clientValue, 'only the setting bits are saved');
  assert.equal(sender.getVarp(19), serverBits & ~core.Music.SETTINGS_MASK | clientValue, 'the server bits are put back');
  assert.equal(sender.getVarbit(8371), 2);
  assert.equal(sender.getVarbit(12233), 1);
  assert.equal(sender.getVarbit(4137), 0);
  player.applyAudioSettingFromClient(19, -1);
  assert.equal(player.getAudioSettings()[19], core.Music.SETTINGS_MASK, 'a value with every bit set keeps only the settings');
  player.applyAudioSettingFromClient(19, clientValue);
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const restored = new (require('../dist/game/entity/impl/player/Player').Player)(new PlayerSession({ isOpen: () => true, send: () => true }));
  restored.getSession().setPlayer(restored);
  PlayerSave.fromPlayer(player).applyToPlayer(restored);
  assert.equal(restored.getAudioSettings()[19], clientValue, 'saved with the other audio settings');
  const old = new (require('../dist/game/entity/impl/player/Player').Player)(new PlayerSession({ isOpen: () => true, send: () => true }));
  old.setAudioSettings({ 18: 0, 168: 50 });
  assert.equal(old.getAudioSettings()[19], 1, 'a save from before has the defaults');
  assert.equal(MusicPlugin._test.musicSettingsVarp(restored) & core.Music.SETTINGS_MASK, clientValue);
});

test('the unlock message is left out when the music unlock message setting is off', async () => {
  await setup();
  const [first, second] = catalog.allTrackIds.filter(id => !catalog.autoUnlockTrackIds.includes(id));
  const player = makePlayer();
  player.getAudioSettings = () => ({ 19: 1 | (1 << 9) });
  MusicPlugin._test.unlockTrack({ player, trackId: first });
  assert.equal(Progress.isUnlocked(player, first), true, 'the track still unlocks');
  assert.ok(player.configs.some(([id]) => id === catalog.slotByTrackId[first].varp), 'and its varp is sent');
  assert.deepEqual(player.messages, []);
  player.getAudioSettings = () => ({ 19: 1 });
  MusicPlugin._test.unlockTrack({ player, trackId: second });
  assert.equal(player.messages.length, 1, 'on, the message is shown');
});

test('Shuffle: a finished track gives way to a random unlocked one, never the one that ended', async t => {
  const { core, session, player, songs } = await musicSession(t, 'musicshufflemode', new Location(3222, 3218, 0));
  t.mock.method(Math, 'random', () => 0);
  const LUMBRIDGE = core.Music.tracksAt(3222, 3218, 0)[0];
  assert.deepEqual(await songs(100), [LUMBRIDGE]);
  const unlocked = Progress.unlockedTracks(player);
  player.applyAudioSettingFromClient(18, 1);
  assert.deepEqual(await songs(101), [], 'switching to Shuffle lets the playing track finish');
  const end = 100 + core.Music.lengthTicks(LUMBRIDGE) + 1;
  assert.deepEqual(await songs(end), [147], 'it ends in silence, as in Area mode');
  assert.deepEqual(await songs(end + 1), []);
  const [next] = await songs(end + 2);
  assert.notEqual(next, LUMBRIDGE, 'two ticks later a different track starts');
  assert.ok(Progress.isUnlocked(player, next), 'one the player has unlocked');
  assert.ok(unlocked.length > 1);
  player.setLocation(new Location(3293, 3180, 0));
  assert.deepEqual(await songs(end + 3), [], 'Shuffle ignores music areas');
  assert.equal(session.getCurrentMusicTrack(), next);
  const nextEnd = end + 2 + core.Music.lengthTicks(next) + 1;
  assert.deepEqual(await songs(nextEnd), [147], 'and the shuffled track runs its length too');
});

test('Skip Track starts another unlocked track in Shuffle mode only', async t => {
  const { core, session, player, songs } = await musicSession(t, 'musicskip', new Location(3222, 3218, 0));
  t.mock.method(Math, 'random', () => 0.5);
  await songs(10);
  const LUMBRIDGE = session.getCurrentMusicTrack();
  const skip = () => MusicPlugin._test.skipTrack({ player, buttonId: (239 << 16) | 17, opId: 1 });
  skip();
  assert.equal(session.getCurrentMusicTrack(), LUMBRIDGE, 'Area mode has nothing to skip to');
  player.applyAudioSettingFromClient(18, 1);
  await songs(11);
  const sent = [];
  PluginManager.createApi('MusicSkipObserver').onCustomEvent('audio:play-song', event => {
    if (event.player === player) sent.push(event.trackId);
  });
  skip();
  assert.equal(sent.length, 1, 'a track starts at once');
  assert.notEqual(sent[0], LUMBRIDGE, 'another one');
  assert.ok(Progress.isUnlocked(player, sent[0]));
  assert.equal(session.getCurrentMusicTrack(), sent[0]);
  assert.deepEqual(await songs(12), [sent[0]], 'its song packet');
  const end = 12 + core.Music.lengthTicks(sent[0]) + 3; // it fades in
  assert.deepEqual(await songs(end - 1), []);
  assert.deepEqual(await songs(end), [147], 'and runs its length before the next');
});

test('the mode buttons set the mode with the live line; selection follows the manual selection setting', async t => {
  const { player, messages } = await musicSession(t, 'musicmodes', new Location(3222, 3218, 0));
  const button = child => MusicPlugin._test.chooseMusicMode({ player, buttonId: (239 << 16) | child, opId: 1 });
  button(15);
  assert.equal(player.getAudioSettings()[18], 1);
  button(16);
  assert.equal(player.getAudioSettings()[18], 2);
  button(14);
  assert.equal(player.getAudioSettings()[18], 0);
  assert.deepEqual(messages, [
    'You are now using the shuffle music mode.',
    'You are now using the single music mode.',
    'You are now using the area music mode.',
  ]);
});

test('login starts in Area mode unless "Default to area music mode on login" is off', async t => {
  const { player } = await musicSession(t, 'musiclogin', new Location(3222, 3218, 0));
  player.setAudioSetting(18, 1);
  MusicPlugin._test.onMusicLogin({ player });
  assert.equal(player.getAudioSettings()[18], 0, 'Shuffle is reset to Area by default');
  player.setAudioSetting(19, 1 | (1 << 21));
  player.setAudioSetting(18, 1);
  MusicPlugin._test.onMusicLogin({ player });
  assert.equal(player.getAudioSettings()[18], 1, 'with the setting off, the last mode stays');
});

test('a track picked from the list in Area mode switches to Single, or Shuffle with that setting', async t => {
  const { core, player } = await musicSession(t, 'musicselectmode', new Location(3222, 3218, 0));
  const rows = core.CacheDefinitions.getDbTableRows(44).filter(row => row.int(9, 0) === 0);
  const row = rows.find(row => row.string(1) === 'Adventure');
  const track = core.Music.tracks().find(track => track.rowId === row.id);
  Progress.unlock(player, track.id);
  const select = () => MusicPlugin._test.selectMusicTrack({ player, groupId: 239, childId: 11, opId: 1, slot: rows.indexOf(row) });
  const messages = [];
  player.sendMessage = message => messages.push(message);
  select();
  assert.equal(player.getAudioSettings()[18], 2, 'Single by default');
  assert.deepEqual(messages, ['You are now using the single music mode.'], 'live announces the switch');
  select();
  assert.equal(messages.length, 1, 'no second line while the mode stays');
  player.setAudioSetting(18, 0);
  player.setAudioSetting(19, 1 | (1 << 24));
  select();
  assert.equal(player.getAudioSettings()[18], 1, 'Shuffle with "Music mode to use when manually selecting" on Shuffle');
  player.setAudioSetting(18, 2);
  select();
  assert.equal(player.getAudioSettings()[18], 2, 'Single, already a manual mode, stays');
});

test('Shuffle at login, with nothing playing, starts a random unlocked track', async t => {
  const { core, session, player, songs } = await musicSession(t, 'musicshufflelogin', new Location(1, 1, 0));
  t.mock.method(Math, 'random', () => 0);
  const [track] = catalog.allTrackIds.filter(id => !catalog.autoUnlockTrackIds.includes(id));
  Progress.unlock(player, track);
  player.setAudioSetting(18, 1);
  const [first] = await songs(5);
  assert.ok(Progress.isUnlocked(player, first));
  assert.equal(session.getCurrentMusicTrack(), first);
  assert.ok(core.Music.lengthTicks(first) > 0);
});

test('the loop setting: with no other track to play, the last one restarts only when it is on', async t => {
  const { core, songs, player } = await musicSession(t, 'musicloop', new Location(3150, 9740, 0));
  const TITLE_FIGHT = 525;
  const length = core.Music.lengthTicks(TITLE_FIGHT);
  assert.deepEqual(await songs(10), [TITLE_FIGHT]);
  assert.deepEqual(await songs(10 + length + 1), [147]);
  assert.deepEqual(await songs(10 + length + 3), [TITLE_FIGHT], 'on (the default): a one-track area plays it again');
  player.applyAudioSettingFromClient(19, 0);
  const again = 10 + length + 3;
  assert.deepEqual(await songs(again + length + 1), [147]);
  assert.deepEqual(await songs(again + length + 3), [], 'off: the area falls silent');
  assert.deepEqual(await songs(again + length + 50), []);
  assert.equal(core.Music.pickAreaTrack([1, 2], 1, () => 0, false), 2, 'another track still plays with the loop off');
});

test('Classic music areas: the Wiki maps from before the 2026 areas, picked by the area type setting', async t => {
  const { core, songs, player } = await musicSession(t, 'musicclassic', new Location(2700, 3600, 0));
  const name = id => core.Music.trackNames()[id];
  t.mock.method(Math, 'random', () => 0);
  assert.deepEqual(core.Music.tracksAt(2700, 3600, 0).map(name), ['Borderland', 'Legend', 'Saga'], "Modern: Rellekka's surroundings as one area");
  assert.deepEqual(core.Music.tracksAt(2700, 3600, 0, true).map(name), ['Legend'], "Classic: Legend's old square");
  assert.deepEqual(core.Music.tracksAt(3222, 3218, 0, true).map(name), ['Harmony']);
  assert.deepEqual(core.Music.tracksAt(3330, 3600, 0, true).map(name), ['Underground'], 'Underground in its old Wilderness square');
  assert.deepEqual(core.Music.tracksAt(3150, 9740, 0, true).map(name), ['Title Fight'], 'a track with no old map plays as in Modern');
  player.applyAudioSettingFromClient(19, 1 | (1 << 10));
  assert.deepEqual((await songs(10)).map(name), ['Legend'], 'a Classic player hears the Classic area');
  player.applyAudioSettingFromClient(19, 1);
  assert.deepEqual(await songs(11), [], "back to Modern, Legend plays on: Modern's area has it too");
});

test("import-music-areas: Classic takes each track's historic maps, and its current maps away from them", async () => {
  const { buildMusicAreas, modeRows, polygonsOverlap } = await import('../scripts/import-music-areas.mjs');
  const square = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
  const map = (title, rings, historic = false) => ({
    title, page_name: title, ...(historic ? { 'map.is_historic': '' } : {}),
    'map.features': JSON.stringify([{ type: 'Feature', properties: { mapID: -1, plane: 0 }, geometry: { type: 'Polygon', coordinates: rings } }]),
  });
  const polygon = (rings, plane = 0) => ({ plane, rings });
  assert.equal(polygonsOverlap(polygon([square(0, 0, 10)]), polygon([square(5, 5, 10)])), true);
  assert.equal(polygonsOverlap(polygon([[[0, 4], [20, 4], [20, 6], [0, 6]]]), polygon([[[8, 0], [10, 0], [10, 20], [8, 20]]])), true, 'a cross with no corner inside');
  assert.equal(polygonsOverlap(polygon([square(0, 0, 10)]), polygon([square(20, 0, 10)])), false);
  assert.equal(polygonsOverlap(polygon([square(0, 0, 10)]), polygon([square(0, 0, 10)], 1)), false);
  const rows = [
    map('Big', [square(0, 0, 64)]), map('Big', [square(0, 0, 32)], true), // reworked: the old square in Classic
    map('Big', [square(100, 100, 8)]), // an area added away from the old map, kept
    map('Shared', [square(0, 0, 64)]), map('Shared', [square(32, 0, 32)], true),
    map('New', [square(200, 200, 8)]), // never reworked: as in Modern
  ];
  assert.equal(modeRows(rows, false).length, 4);
  assert.deepEqual(modeRows(rows, true).map(row => row.title), ['Big', 'Shared', 'Big', 'New']);
  const tracks = [{ id: 1, name: 'Big' }, { id: 2, name: 'Shared' }, { id: 3, name: 'New' }];
  const modern = buildMusicAreas({ rows, tracks, unmapped: [] });
  const classic = buildMusicAreas({ rows, tracks, unmapped: [], classic: true });
  assert.deepEqual(modern.areas.map(({ names }) => names), [['Big'], ['Big', 'Shared'], ['New']]);
  assert.deepEqual(classic.areas.map(({ names }) => names), [['Big'], ['New'], ['Shared']]);
});

test('music-areas-classic.json: whole region grids and cache tracks only', async () => {
  await setup();
  const fs = require('fs');
  const data = JSON.parse(fs.readFileSync(require('path').join(__dirname, '../data/definitions/music-areas-classic.json'), 'utf8'));
  const ids = new Set(PluginManager.getCoreApi().Music.tracks().map(({ id }) => id));
  assert.ok(data.areas.length > 0);
  for (const area of data.areas) assert.ok(area.tracks.every(id => ids.has(id)), area.names.join(', '));
  for (const regions of Object.values(data.tiles)) {
    for (const runs of Object.values(regions)) {
      assert.equal(runs.split(',').reduce((sum, run) => sum + Number(run.split('*')[1] ?? 1), 0), 64 * 64);
    }
  }
});

test('All Settings music dropdowns: area type, manual selection mode, track list and music mode', async t => {
  const { core, player, messages } = await musicSession(t, 'musicdropdowns', new Location(3222, 3218, 0));
  const sender = player.getPacketSender();
  sender.sendVarbit(4814, 1); // a server bit of the same varp
  const choose = (settingId, option) => {
    const request = { player, settingId, option, handled: false };
    MusicPlugin._test.chooseMusicSettingOption(request);
    return request.handled;
  };
  assert.equal(choose(110, 1), true);
  assert.equal(core.Music.classic(player.getAudioSettings()), true, 'Music area type: Classic');
  assert.equal(sender.getVarbit(12233), 1);
  assert.equal(sender.getVarbit(4814), 1, "the server's bit is kept");
  assert.equal(choose(482, 1), true);
  assert.equal(sender.getVarbit(19737), 1, 'manual selection uses Shuffle');
  assert.equal(choose(483, 2), true);
  assert.equal(sender.getVarbit(19733), 2, 'Hide unlocked tracks');
  assert.equal(choose(110, 0), true);
  assert.equal(core.Music.classic(player.getAudioSettings()), false, 'back to Modern');
  assert.equal(player.getAudioSettings()[19], 1 | (1 << 24) | (2 << 19), 'the other settings stay');
  assert.equal(choose(477, 1), true);
  assert.equal(player.getAudioSettings()[18], 1, 'Music mode: Shuffle');
  assert.deepEqual(messages, ['You are now using the shuffle music mode.']);
  assert.equal(choose(999, 0), false, "another plugin's setting is left alone");
});

test('All Settings music playlist: chooses the playlist as the music tab dropdown does', async t => {
  const { core, session, player, messages } = await musicSession(t, 'musicsettingsplaylist', new Location(3222, 3218, 0));
  const Playlists = require('../plugins/world/Playlists.Music');
  const alKharid = listTrack(core, 'Al Kharid');
  Progress.unlock(player, alKharid.track.id);
  player.setAttribute(Playlists.PLAYLISTS_ATTRIBUTE, [[Playlists.valueOf(alKharid.track)]]);
  const choose = option => {
    const request = { player, settingId: 478, option, handled: false };
    MusicPlugin._test.chooseMusicSettingOption(request);
    return request.handled;
  };
  messages.length = 0;
  assert.equal(choose(1), true);
  assert.equal(player.getPacketSender().getVarbit(19731), 1, 'Playlist 1');
  assert.equal(player.getAudioSettings()[18], 1, 'Area mode becomes Shuffle');
  assert.deepEqual(messages, ['You are now using the shuffle music mode.']);
  assert.equal(session.getCurrentMusicTrack(), alKharid.track.id);
  assert.equal(choose(2), true);
  assert.equal(player.getPacketSender().getVarbit(19731), 2);
  assert.equal(session.getCurrentMusicTrack(), -1, 'an empty playlist stops the music');
  assert.equal(choose(0), true);
  assert.equal(player.getPacketSender().getVarbit(19731), 0, 'All music');
});

test('Shuffle takes the music back from another song on the next area change, as Area mode does', async t => {
  const { core, session, player, songs } = await musicSession(t, 'musicshuffleboss', new Location(3222, 3218, 0));
  t.mock.method(Math, 'random', () => 0);
  await songs(10);
  player.applyAudioSettingFromClient(18, 1);
  await songs(11);
  const BOSS = 549;
  player.getPacketSender().sendSong(BOSS);
  await Promise.resolve();
  assert.deepEqual(await songs(5000), [], 'the boss track plays on, long past any shuffled end');
  player.setLocation(new Location(3293, 3180, 0));
  const [next] = await songs(5001);
  assert.ok(Progress.isUnlocked(player, next), 'leaving for another area starts a shuffled track');
  assert.notEqual(next, BOSS);
  assert.equal(session.getCurrentMusicTrack(), next);
  assert.ok(core.Music.lengthTicks(next) > 0);
});

test('with the loop off, entering a one-track area whose track just ended still unlocks it', async t => {
  const { core, songs, player } = await musicSession(t, 'musicloopunlock', new Location(3150, 9740, 0));
  const TITLE_FIGHT = 525;
  player.applyAudioSettingFromClient(19, 0);
  const length = core.Music.lengthTicks(TITLE_FIGHT);
  assert.deepEqual(await songs(10), [TITLE_FIGHT]);
  assert.deepEqual(await songs(10 + length + 1), [147]);
  // The arena plays Victory is Mine only; pretend it shares the basement's ended track.
  const tracksAt = core.Music.tracksAt;
  t.mock.method(core.Music, 'tracksAt', (x, y, plane, classic) => x === 3170 ? [TITLE_FIGHT] : tracksAt.call(core.Music, x, y, plane, classic));
  Progress.unlock(player, TITLE_FIGHT);
  player.setAttribute(Progress.UNLOCKED_TRACKS_ATTRIBUTE, Progress.unlockedTracks(player).filter(id => id !== TITLE_FIGHT));
  player.setLocation(new Location(3170, 9758, 0));
  assert.deepEqual(await songs(10 + length + 2), [], 'nothing to play');
  assert.equal(Progress.isUnlocked(player, TITLE_FIGHT), true, 'but the area still unlocks its track');
});

/** A list row (its Music tab slot) and the track it plays, by name. */
function listTrack(core, name) {
  const rows = core.CacheDefinitions.getDbTableRows(44).filter(row => row.int(9, 0) === 0);
  const row = rows.find(row => row.string(1) === name);
  return { slot: rows.indexOf(row), track: core.Music.tracks().find(track => track.rowId === row.id) };
}

test('playlists: a row op adds the unlocked track to the playlist, or removes it, with the live lines', async t => {
  const { core, player, messages } = await musicSession(t, 'musicplaylistadd', new Location(3222, 3218, 0));
  const Playlists = require('../plugins/world/Playlists.Music');
  const varbits = [];
  const sender = player.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { varbits.push([id, value]); return sendVarbit(id, value); };
  const adventure = listTrack(core, 'Adventure');
  const alKharid = listTrack(core, 'Al Kharid');
  const op = (slot, opId) => MusicPlugin._test.selectMusicTrack({ player, groupId: 239, childId: 11, opId, slot });
  op(adventure.slot, 3);
  assert.deepEqual(varbits, [], 'a locked track cannot be added');
  assert.deepEqual(messages, []);
  Progress.unlock(player, adventure.track.id);
  Progress.unlock(player, alKharid.track.id);
  op(adventure.slot, 3);
  op(alKharid.slot, 3);
  op(adventure.slot, 3);
  op(alKharid.slot, 5);
  assert.deepEqual(varbits, [[19738, 100], [19739, 101], [19738, 0], [19938, 101]],
    'Adventure (bank 1, bit 0) is 100, Al Kharid 101; removing leaves the place empty; op 5 is playlist 3');
  assert.deepEqual(messages, [
    "You've added a track to playlist 1: <col=e00a19>Adventure",
    "You've added a track to playlist 1: <col=e00a19>Al Kharid",
    "You've removed a track from playlist 1: <col=e00a19>Adventure",
    "You've added a track to playlist 3: <col=e00a19>Al Kharid",
  ]);
  op(adventure.slot, 3);
  assert.deepEqual(varbits.at(-1), [19738, 100], 'the next track takes the first empty place');
  assert.deepEqual(Playlists.values(player, 1), [100, 101]);
  player.setAttribute(Playlists.PLAYLISTS_ATTRIBUTE, [Array.from({ length: 100 }, (_, i) => 200 + i)]);
  messages.length = 0;
  op(alKharid.slot, 3);
  // rsprox-3934-rev236 tick 4832: a full playlist refuses with this line, on the click tick.
  assert.deepEqual(messages, ["You can't add any more tracks to playlist 1 as it already contains the maximum of 100 tracks."]);
  varbits.length = 0;
  player.setAttribute(Playlists.PLAYLISTS_ATTRIBUTE, [[100, 0, 101], [], [101]]);
  Playlists.send(player);
  assert.deepEqual(varbits, [[19738, 100], [19740, 101], [19938, 101]], 'login sends every filled place');
  varbits.length = 0;
  const wipe = { player, settingId: 490, handled: false };
  MusicPlugin._test.wipePlaylistSetting(wipe);
  assert.equal(wipe.handled, true);
  assert.deepEqual(varbits, [[19738, 0], [19740, 0]], 'Wipe custom music playlist 1');
  assert.deepEqual(player.getAttribute(Playlists.PLAYLISTS_ATTRIBUTE), [[], [], [101]]);
});

test('Unlock hint: a list row and the now-playing text say where the track unlocks, or was unlocked', async t => {
  const { core, session, player, messages } = await musicSession(t, 'musicunlockhint', new Location(3222, 3218, 0));
  const knightly = listTrack(core, 'Knightly');
  const brewHooHoo = listTrack(core, 'Brew Hoo Hoo!');
  assert.equal(knightly.slot, 326, "live's list slot for Knightly");
  const row = (slot, opId) => {
    const event = { player, groupId: 239, childId: 11, opId, slot };
    MusicPlugin._test.selectMusicTrack(event);
    return event;
  };
  assert.equal(row(brewHooHoo.slot, 2).handled, true);
  row(knightly.slot, 2);
  Progress.unlock(player, knightly.track.id);
  row(knightly.slot, 2);
  assert.deepEqual(messages, [
    'This track unlocks in the Port Phasmatys brewery.',
    'This track unlocks in East Ardougne.',
    'This track was unlocked in East Ardougne.',
  ]);
  messages.length = 0;
  const nowPlaying = opId => MusicPlugin._test.nowPlayingAction({ player, groupId: 239, childId: 4, opId, slot: -1 });
  nowPlaying(2);
  assert.deepEqual(messages, [], 'nothing played yet');
  player.getPacketSender().sendSong(knightly.track.id);
  nowPlaying(2);
  // A song another plugin plays without selecting it is what the text then shows.
  session.setCurrentMusicTrack(knightly.track.id);
  player.getPacketSender().sendSong(brewHooHoo.track.id);
  nowPlaying(2);
  assert.deepEqual(messages, [
    'This track was unlocked in East Ardougne.',
    'You have unlocked a new music track: <col=e00a19>Brew Hoo Hoo!',
    'This track was unlocked in the Port Phasmatys brewery.',
  ]);
});

test('playlists: the now-playing text adds the playing track to playlists 1-3, or removes it, as a list row does', async t => {
  const { core, player, messages } = await musicSession(t, 'musicnowplayingplaylist', new Location(3222, 3218, 0));
  const Playlists = require('../plugins/world/Playlists.Music');
  const adventure = listTrack(core, 'Adventure');
  const nowPlaying = opId => MusicPlugin._test.nowPlayingAction({ player, groupId: 239, childId: 4, opId, slot: -1 });
  nowPlaying(3);
  assert.deepEqual(Playlists.values(player, 1), [], 'nothing played yet');
  player.getPacketSender().sendSong(adventure.track.id); // unlocks it
  messages.length = 0;
  nowPlaying(3);
  nowPlaying(4);
  nowPlaying(5);
  nowPlaying(4);
  assert.deepEqual([1, 2, 3].map(playlist => Playlists.values(player, playlist)), [[100], [], [100]]);
  assert.deepEqual(messages, [
    "You've added a track to playlist 1: <col=e00a19>Adventure",
    "You've added a track to playlist 2: <col=e00a19>Adventure",
    "You've added a track to playlist 3: <col=e00a19>Adventure",
    "You've removed a track from playlist 2: <col=e00a19>Adventure",
  ]);
});

test('playlists: choosing one switches to Shuffle and plays from it; an empty one stops the music', async t => {
  const { core, session, player, messages, songs } = await musicSession(t, 'musicplaylistpick', new Location(3222, 3218, 0));
  const Playlists = require('../plugins/world/Playlists.Music');
  t.mock.method(Math, 'random', () => 0);
  await songs(10);
  const alKharid = listTrack(core, 'Al Kharid');
  Progress.unlock(player, alKharid.track.id);
  player.setAttribute(Playlists.PLAYLISTS_ATTRIBUTE, [[101]]);
  const choose = playlist => MusicPlugin._test.choosePlaylist({ player, slot: 2 * playlist + 1, opId: 1 });
  messages.length = 0;
  choose(1);
  assert.equal(player.getAudioSettings()[18], 1, 'Area mode becomes Shuffle');
  assert.deepEqual(messages, ['You are now using the shuffle music mode.']);
  assert.equal(player.getPacketSender().getVarbit(19731), 1);
  assert.equal(session.getCurrentMusicTrack(), alKharid.track.id, "the playlist's track starts");
  assert.deepEqual(await songs(11), [alKharid.track.id]);
  const end = 11 + core.Music.lengthTicks(alKharid.track.id) + 3; // it fades in
  assert.deepEqual(await songs(end - 1), []);
  assert.deepEqual(await songs(end), [147]);
  assert.deepEqual(await songs(end + 2), [alKharid.track.id], 'a one-track playlist plays its track again');
  choose(2);
  assert.equal(messages.length, 1, 'already Shuffle: no line');
  assert.equal(session.getCurrentMusicTrack(), -1);
  assert.deepEqual(await songs(end + 3), [147], 'an empty playlist stops the music');
  assert.equal(player.getPacketSender().getVarp(3883), -1);
  assert.deepEqual(await songs(end + 500), [], 'and nothing starts');
  choose(0);
  assert.equal(player.getAudioSettings()[18], 1, 'All music keeps Shuffle');
  assert.notEqual(session.getCurrentMusicTrack(), -1, 'and starts one of every unlocked track');
  assert.ok(Progress.isUnlocked(player, session.getCurrentMusicTrack()));
});

test('playlists: All music keeps the mode the player had, whatever mode the client set for the click', async t => {
  const { core, player } = await musicSession(t, 'musicplaylistallmusic', new Location(3222, 3218, 0));
  player.getPacketSender().sendConfig(core.Music.MODE_VARP, 0);
  player.applyAudioSettingFromClient(core.Music.MODE_VARP, 1); // the client's own Shuffle, sent before the click
  MusicPlugin._test.choosePlaylist({ player, slot: 1, opId: 1 });
  assert.equal(player.getAudioSettings()[core.Music.MODE_VARP], 0, 'still Area');
});

test('playlists: Single keeps a track the playlist has; the playlist setting off changes only the playlist', async t => {
  const { core, session, player, messages } = await musicSession(t, 'musicplaylistsingle', new Location(3222, 3218, 0));
  const Playlists = require('../plugins/world/Playlists.Music');
  const alKharid = listTrack(core, 'Al Kharid');
  const adventure = listTrack(core, 'Adventure');
  Progress.unlock(player, alKharid.track.id);
  Progress.unlock(player, adventure.track.id);
  player.setAttribute(Playlists.PLAYLISTS_ATTRIBUTE, [[101], [100]]);
  MusicPlugin._test.selectMusicTrack({ player, groupId: 239, childId: 11, opId: 1, slot: alKharid.slot });
  assert.equal(player.getAudioSettings()[18], 2);
  const choose = playlist => MusicPlugin._test.choosePlaylist({ player, slot: 2 * playlist + 1, opId: 1 });
  choose(1);
  assert.equal(player.getAudioSettings()[18], 2, "Single stays: the playlist has its track");
  assert.equal(session.getCurrentMusicTrack(), alKharid.track.id);
  choose(2);
  assert.equal(player.getAudioSettings()[18], 1, "Single becomes Shuffle: the playlist hasn't its track");
  assert.equal(session.getCurrentMusicTrack(), adventure.track.id);
  messages.length = 0;
  player.setAudioSetting(19, player.getAudioSettings()[19] | (1 << 23));
  choose(1);
  assert.equal(player.getPacketSender().getVarbit(19731), 1);
  assert.equal(session.getCurrentMusicTrack(), adventure.track.id, 'with "Update music when changing playlists" off the track stays');
  assert.deepEqual(messages, []);
  player.setAudioSetting(19, player.getAudioSettings()[19] & ~(1 << 23));
  MusicPlugin._test.chooseMusicMode({ player, buttonId: (239 << 16) | 14, opId: 1 });
  assert.equal(player.getPacketSender().getVarbit(19731), 0, 'Area mode leaves the playlist for All music');
});

test('Shuffle and Skip play only from the playlist in use', async t => {
  const { core, player } = await musicSession(t, 'musicplaylistshuffle', new Location(3222, 3218, 0));
  const Playlists = require('../plugins/world/Playlists.Music');
  const alKharid = listTrack(core, 'Al Kharid');
  const adventure = listTrack(core, 'Adventure');
  Progress.unlock(player, alKharid.track.id);
  Progress.unlock(player, adventure.track.id);
  player.setAttribute(Playlists.PLAYLISTS_ATTRIBUTE, [[101, 100], []]);
  player.setAudioSetting(19, 1 | (1 << 14));
  assert.deepEqual(MusicPlugin._test.shuffleTracks(player).sort(), [alKharid.track.id, adventure.track.id].sort());
  const pick = previous => { const request = { player, previous }; MusicPlugin._test.pickShuffleTrack(request); return request; };
  assert.equal(pick(alKharid.track.id).track, adventure.track.id, 'never the one that ended');
  player.setAudioSetting(19, 1 | (2 << 14));
  assert.equal(pick(alKharid.track.id).silent, true, 'an empty playlist plays nothing, not even the last track');
});

test('Leagues VI Yama lair entry unlocks and plays Sign Here through the registered area', async t => {
  await setup();
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const areas = [];
  const areaApi = new Proxy(api, { get: (target, key) => key === 'registerArea'
    ? (area) => areas.push(area) : target[key] });
  // Use the ordinary deferred LeagueMode registration, rather than constructing the new area directly.
  require('../plugins/modes/AreaUnlocks.LeagueMode').register(areaApi);
  const { Music, CacheMaps, CacheDefinitions } = api.core;
  assert.equal(trackNames[280], 'Sign Here', 'the cache song ID, not the Wiki display number');
  assert.ok(CacheMaps.getArchiveIds(5975), 'the separate lair map square is present');
  assert.notEqual(CacheDefinitions.getLocId('league_6_yama_exit'), null, 'the league exit exists in this cache');
  assert.deepEqual(Music.tracksAt(1503, 5602, 0), [], 'Wiki polygons do not cover the league map');
  const previous = AreaManager.areas;
  const arrival = new Location(1503, 5602, 0);
  // Earlier cases remove temporary areas. Resolve that restored registry before adding a new
  // one with the same area/boundary counts, which otherwise reuses the earlier search index.
  assert.equal(AreaManager.get(arrival), null, 'no existing area supplies the lair policy before registration');
  AreaManager.areas = [...areas, ...previous];
  try {
    const area = AreaManager.get(arrival);
    for (const classic of [false, true]) {
      const player = makePlayer();
      let location = arrival;
      let currentArea = area;
      const audio = { 18: 0, 19: classic ? 1 << 10 : 0 };
      const songs = [];
      Object.assign(player, {
        getLocation: () => location,
        getArea: () => currentArea,
        getAudioSettings: () => audio,
      });
      const session = new PlayerSession({ isOpen: true });
      session.setPlayer(player);
      player.getSession = () => session;
      const packets = [];
      const transport = t.mock.method(session, 'sendClientPacket', (packet) => (packets.push(packet), true));
      const nativeSender = new PacketSender(player);
      player.getPacketSender().sendSong = (id, fades) => {
        songs.push(id);
        return nativeSender.sendSong(id, fades);
      };
      // Keep this test at the real music-flush boundary, before unrelated scene synchronization.
      const flushMusic = (tick) => {
        let checks = 0;
        const open = t.mock.method(session, 'isBinaryChannelOpen', () => checks++ === 0);
        session.lastGroundItemRegion = ((location.getX() >> 6) << 8) | (location.getY() >> 6);
        session.lastGroundItemLevel = location.getZ();
        try { session.flush(tick); } finally { open.mock.restore(); }
      };
      const eventMock = t.mock.method(PluginManager, 'emitCustomEvent', (name, payload) => api.emitCustomEvent(name, payload));
      try {
        flushMusic(0);
        assert.deepEqual(songs, [280], 'Area mode plays Sign Here on first entry');
        const { encodePlaySong, SONG_NO_FADES } = require('../dist/net/protocol/ClientProtocol');
        assert.deepEqual(packets[0], encodePlaySong(280, SONG_NO_FADES), 'the actual native song packet was accepted by the recording transport');
        assert.ok(player.attrs.get(Progress.UNLOCKED_TRACKS_ATTRIBUTE).includes(280), 'entry stored the unlock attribute');
        const slot = catalog.slotByTrackId[280];
        assert.ok(player.configs.some(([varp, value]) => varp === slot.varp && (value & (1 << slot.bit)) !== 0), 'native unlock bit was sent');
        assert.equal(session.getCurrentMusicTrack(), 280);
        flushMusic(1);
        assert.deepEqual(songs, [280], 'standing in the lair does not restart the song each tick');
        location = new Location(1666, 3136, 0);
        currentArea = null;
        flushMusic(2);
        assert.ok(Music.tracksAt(1666, 3136, 0, classic).includes(songs.at(-1)), 'exit resumes destination music');
        location = new Location(1502, 5592, 0); // League Home Teleport's recorded return tile.
        currentArea = AreaManager.get(location);
        flushMusic(3);
        assert.equal(songs.at(-1), 280, 'returning to the lair plays Sign Here again');
        audio[18] = 2;
        songs.length = 0;
        flushMusic(4);
        assert.deepEqual(songs, [], 'Single mode does not force area playback');
      } finally { eventMock.mock.restore(); transport.mock.restore(); }
    }
    assert.equal(area?.getMusicTrack({ getLocation: () => arrival }), 280, 'the registered lair must supply Sign Here');
    for (const tile of [new Location(1471, 5602, 0), new Location(1536, 5602, 0),
      new Location(1503, 5567, 0), new Location(1503, 5632, 0), new Location(1503, 5602, 1)]) {
      assert.notEqual(AreaManager.get(tile), area, 'adjacent squares and other planes are outside the lair');
      assert.equal(area.getMusicTrack({ getLocation: () => tile }), null, 'stale membership cannot override another tile');
    }
  } finally {
    AreaManager.areas = previous;
    AreaManager.get(arrival); // Leave the search index in sync with the restored registry too.
  }
});

/** A real player and session in an area whose track the test sets; `songs(tick)` flushes and reads the song packets. */
async function songFadeSession(t, name) {
  await setup();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  const session = new PlayerSession({ isOpen: () => true, send: () => true });
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(name);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => core.World.getPlayers().remove(player));
  player.setLocation(new Location(3222, 3218, 0));
  player.setNeedsPlacement(false);
  const f = { player, session, core, areaTrack: null };
  const area = { getName: () => 'MusicFades', getMusicTrack: () => f.areaTrack, leave() {} };
  t.mock.method(player, 'getArea', () => area);
  t.mock.method(Math, 'random', () => 0);
  f.sent = async () => {
    const frames = [...session.pendingPackets];
    await Promise.resolve();
    return frames.filter(frame => frame[0] === 133)
      .map(frame => [10, 8, 6, 4, 2].map(back => frame.readUInt16BE(frame.length - back)));
  };
  f.songs = tick => { session.flush(tick); return f.sent(); };
  return f;
}
const SILENCE = 147, FIGHT = 663, OTHER = 742, BOSS = 750;

test('area music fades as recorded: none after silence, a short fade out into a silent area, the usual one between songs', async t => {
  const f = await songFadeSession(t, 'musicfades');
  const { player, songs } = f;
  const [LUMBRIDGE] = f.core.Music.tracksAt(3222, 3218, 0);
  assert.deepEqual(await songs(10), [[LUMBRIDGE, 0, 0, 0, 0]], 'the first song of a session');
  f.areaTrack = OTHER;
  assert.deepEqual(await songs(11), [[OTHER, 0, 60, 60, 0]], 'from one song to another');
  f.areaTrack = SILENCE;
  assert.deepEqual(await songs(12), [[SILENCE, 0, 50, 0, 0]], "a boss area that is silent before its fight");
  f.areaTrack = FIGHT;
  assert.deepEqual(await songs(13), [[FIGHT, 0, 0, 0, 0]], 'the fight, out of that silence');
  player.getPacketSender().sendSong(BOSS);
  await Promise.resolve();
  f.areaTrack = OTHER;
  assert.deepEqual(await songs(14), [[OTHER, 0, 60, 60, 0]], "after a plugin's own song");
  player.getPacketSender().sendSong(SILENCE);
  await Promise.resolve();
  f.areaTrack = FIGHT;
  assert.deepEqual(await songs(15), [[FIGHT, 0, 0, 0, 0]], "after a plugin's silence");
});

for (const [name, mode] of [['Shuffle', 1], ['Single', 2]]) {
  const none = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
  test(`switched to ${name} while a plugin's silence lasts, a song starts at once, music held or not`, async t => {
    const f = await songFadeSession(t, `silent${name}`), { SILENCE_TRACK, MODE_VARP } = f.core.Music;
    f.areaTrack = OTHER;
    await f.songs(10);
    for (const held of [false, true]) {
      // The session still has the area's track as its own: a quest scene or the Alone at Sea drink sends only silence.
      f.player.getPacketSender().sendSong(SILENCE_TRACK, none);
      await f.sent();
      f.player.setAttribute('music:hold', held);
      assert.deepEqual(await f.songs(11), [], 'the area does not break the silence');
      f.player.applyAudioSettingFromClient(MODE_VARP, mode);
      const sent = await f.songs(12);
      assert.equal(sent.length, 1);
      assert.deepEqual(sent[0].slice(1), [0, 0, 0, 0]);
      if (name === 'Single') assert.equal(sent[0][0], OTHER);
      assert.notEqual(sent[0][0], SILENCE_TRACK);
      assert.equal(f.session.getCurrentMusicTrack(), sent[0][0]);
      assert.ok(f.session.musicTrackEndsAt > 0);
      f.player.setAttribute('music:hold', false);
      f.player.applyAudioSettingFromClient(MODE_VARP, 0);
      await f.songs(13);
    }
  });
  test(`switched to ${name} while a song plays, or comes back after a jingle, nothing is sent (rsprox 236/03934)`, async t => {
    const f = await songFadeSession(t, `playing${name}`), { SILENCE_TRACK, MODE_VARP } = f.core.Music;
    f.areaTrack = OTHER;
    await f.songs(10);
    f.player.applyAudioSettingFromClient(MODE_VARP, mode);
    assert.deepEqual(await f.songs(11), []);
    f.player.applyAudioSettingFromClient(MODE_VARP, 0);
    await f.songs(12);
    f.player.getPacketSender().sendSong(SILENCE_TRACK).sendJingle(267);
    await f.sent();
    f.player.applyAudioSettingFromClient(MODE_VARP, mode);
    assert.deepEqual(await f.songs(13), []);
    assert.equal(f.session.getCurrentMusicTrack(), OTHER);
  });
}

test('switched to Single in the gap between two area tracks, the one that ended comes back', async t => {
  const f = await songFadeSession(t, 'gapsingle'), { MODE_VARP, SILENCE_TRACK } = f.core.Music;
  f.areaTrack = OTHER;
  await f.songs(10);
  const end = f.session.musicTrackEndsAt;
  assert.equal((await f.songs(end))[0][0], SILENCE_TRACK);
  f.player.applyAudioSettingFromClient(MODE_VARP, 2);
  assert.deepEqual(await f.songs(end + 1), [[OTHER, 0, 0, 0, 0]]);
  assert.deepEqual(await f.songs(end + 2), []);
});

test("the next song after a scene's silence and jingle starts at once", async t => {
  const f = await songFadeSession(t, 'jinglesilence');
  f.areaTrack = OTHER;
  await f.songs(10);
  // As rsprox 224/01434, which sends 147 and jingle 172 at tick 2541, and song 92 without fades at 2553.
  f.session.setCurrentMusicTrack(SILENCE);
  f.player.getPacketSender().sendJingle(172);
  assert.deepEqual(await f.sent(), [[SILENCE, 0, 0, 0, 0]], 'the jingle goes out over silence');
  f.areaTrack = FIGHT;
  assert.deepEqual(await f.songs(11), [[FIGHT, 0, 0, 0, 0]]);
});

test("a jingle over an area track has its length count from the jingle's end, and leaves the next song's fades alone; after a plugin's silence and jingle the next song starts at once", async t => {
  const f = await songFadeSession(t, 'jingletrack');
  const sender = f.player.getPacketSender();
  f.areaTrack = OTHER;
  await f.songs(10);
  const endsAt = f.session.musicTrackEndsAt;
  assert.ok(endsAt > 20, 'the area track has an end time');
  assert.deepEqual(await f.songs(20), []);
  sender.sendJingle(172);
  const { Music } = f.core;
  assert.equal(f.session.musicTrackEndsAt, 21 + Music.jingleTicks(172) + Music.lengthTicks(OTHER) + 1, 'the client starts it over after the jingle');
  await f.sent();
  f.areaTrack = BOSS;
  assert.deepEqual(await f.songs(21), [[BOSS, 0, 60, 60, 0]], 'after a jingle over a playing track');
  // A magic carpet ride, rsprox 227/01858: silence and jingle 132 at tick 13440, song 351 without fades at 13474.
  sender.sendSong(SILENCE).sendJingle(132);
  assert.deepEqual(await f.sent(), [[SILENCE, 0, 50, 0, 0], [BOSS, 0, 0, 0, 0]], 'ours sends the area track with the jingle');
  f.areaTrack = FIGHT;
  assert.deepEqual(await f.songs(22), [[FIGHT, 0, 0, 0, 0]]);
});

test("once a jingle over a plugin's silence has ended, the next song fades in over the track that came back", async t => {
  const f = await songFadeSession(t, 'jingleended');
  const sender = f.player.getPacketSender();
  f.areaTrack = OTHER;
  await f.songs(10);
  // rsprox 240/911378: jingle 267 (8,333 ms) at tick 5534, the song back at 5547, the next area's with the usual fades at 5580.
  const during = (jingle, length) => { sender.sendSong(SILENCE).sendJingle(jingle, length); return f.sent(); };
  await during(267);
  assert.deepEqual(await f.songs(23), [], 'the area track is not sent again');
  f.areaTrack = FIGHT;
  assert.deepEqual(await f.songs(24), [[FIGHT, 0, 0, 0, 0]], 'the jingle is still playing');
  await during(267);
  await f.songs(39);
  f.areaTrack = OTHER;
  assert.deepEqual(await f.songs(40), [[OTHER, 0, 60, 60, 0]], 'after it');
  // Silence again undoes it, and a jingle nobody has a length for leaves the next song without fades.
  await during(267);
  await f.songs(60);
  sender.sendSong(SILENCE);
  await f.sent();
  f.areaTrack = FIGHT;
  assert.deepEqual(await f.songs(61), [[FIGHT, 0, 0, 0, 0]], 'after a later silence');
  await during(65535);
  f.areaTrack = OTHER;
  assert.deepEqual(await f.songs(200), [[OTHER, 0, 0, 0, 0]], 'an unknown length');
  await during(65535, 6000);
  f.areaTrack = FIGHT;
  assert.deepEqual(await f.songs(230), [[FIGHT, 0, 60, 60, 0]], "the caller's length");
});

test("a second jingle after a scene's track came back plays over that track, not over the scene's silence", async t => {
  const f = await songFadeSession(t, 'secondjingle');
  const sender = f.player.getPacketSender();
  let tick = 10, area = OTHER;
  f.areaTrack = area;
  await f.songs(tick);
  const scene = () => { sender.sendSong(SILENCE).sendJingle(267); return f.sent(); };
  const nextSong = async after => {
    await f.songs(tick += after);
    f.areaTrack = area = area === OTHER ? FIGHT : OTHER;
    const [[song, ...fades]] = await f.songs(tick += 1);
    assert.equal(song, area);
    return fades;
  };
  const FADES = [0, 60, 60, 0], NONE = [0, 0, 0, 0];
  // Jingle 267 lasts 14 ticks, 29 (a level) 6, and 65535 has no recorded length.
  for (const [later, wait, fades, what] of [
    [29, 0, FADES, 'a level just after the area came back'],
    [29, 100, FADES, 'long after that level'],
    [65535, 200, FADES, 'a jingle without a length'],
  ]) {
    await scene();
    await f.songs(tick += 90);
    sender.sendJingle(later);
    assert.deepEqual(await f.sent(), [[area, 0, 0, 0, 0]]);
    assert.deepEqual(await nextSong(wait), fades, what);
  }
  // A second one while the first still plays is over silence as before, and counts from its own start.
  for (const [wait, fades] of [[2, NONE], [20, FADES]]) {
    await scene();
    await f.songs(tick += 5);
    sender.sendJingle(29);
    await f.sent();
    assert.deepEqual(await nextSong(wait), fades, `${wait} ticks after two jingles in a row`);
  }
  // A new silence after the second jingle still counts.
  await scene();
  await f.songs(tick += 90);
  sender.sendJingle(29).sendSong(SILENCE);
  await f.sent();
  assert.deepEqual(await nextSong(100), NONE, 'after a later silence');
  // So does a track that is itself silence.
  await scene();
  await f.songs(tick += 90);
  f.session.setCurrentMusicTrack(SILENCE);
  sender.sendJingle(29);
  await f.sent();
  assert.deepEqual(await nextSong(100), NONE, 'a jingle over silence');
});

test('jingles that scenes and quests play over silence without naming a length have a recorded one', async t => {
  const f = await songFadeSession(t, 'jinglelengths');
  const sender = f.player.getPacketSender();
  let tick = 10;
  f.areaTrack = OTHER;
  await f.songs(tick);
  // Lunar Diplomacy 95, 96 and 119, Recipe for Disaster 102 and 115, Monkey Madness I 134, Between a Rock... 167,
  // The Slug Menace 228-230, Lair of Tarn Razorlor 238, Devious Minds 298; quest completions 166, 238 and 278.
  for (const [jingle, ms] of Object.entries({
    95: 6000, 96: 4200, 102: 5243, 115: 28205, 119: 41000, 134: 10370, 166: 12350, 167: 55000,
    228: 8120, 229: 107000, 230: 91000, 238: 10000, 278: 15000, 298: 15000,
  })) {
    for (const [wait, fades] of [[Math.floor(ms / 600), [0, 0, 0, 0]], [Math.ceil(ms / 600) + 1, [0, 60, 60, 0]]]) {
      sender.sendSong(SILENCE).sendJingle(Number(jingle));
      await f.sent();
      f.areaTrack = f.areaTrack === OTHER ? FIGHT : OTHER;
      assert.deepEqual(await f.songs(tick += wait), [[f.areaTrack, ...fades]], `jingle ${jingle}, ${wait} ticks later`);
    }
  }
});

test("a plugin's song without fades of its own takes the recorded ones into and out of silence", async t => {
  const f = await songFadeSession(t, 'pluginfades');
  const sender = f.player.getPacketSender();
  f.areaTrack = OTHER;
  await f.songs(10);
  // Nex's chamber, rsprox 227/910640: silence at tick 355, her song at 374.
  sender.sendSong(SILENCE);
  assert.deepEqual(await f.sent(), [[SILENCE, 0, 50, 0, 0]], 'into silence');
  sender.sendSong(FIGHT);
  assert.deepEqual(await f.sent(), [[FIGHT, 0, 0, 0, 0]], 'out of silence');
  sender.sendSong(BOSS);
  assert.deepEqual(await f.sent(), [[BOSS, 0, 60, 60, 0]], 'from song to song');
  sender.sendSong(SILENCE, { fadeOutDelay: 0, fadeOutSpeed: 20, fadeInDelay: 0, fadeInSpeed: 0 });
  sender.sendSong(FIGHT, { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 30 });
  assert.deepEqual(await f.sent(), [[SILENCE, 0, 20, 0, 0], [FIGHT, 0, 0, 0, 30]], 'fades a plugin names stay');
});

for (const [name, mode, recorded] of [['Area', 0, '237/01141 t10188, 237/01089 t1553'], ['Shuffle', 1, '236/03925 t220, t340'], ['Single', 2, '241/900125 t2143']]) {
  test(`${name} mode: the song starts over once both volumes are up again, and plays its full length from then (rsprox ${recorded})`, async t => {
    const f = await songFadeSession(t, `volume${name}`), { MODE_VARP } = f.core.Music;
    const MUSIC = 168, MASTER = 3796, set = (varp, value) => f.player.applyAudioSettingFromClient(varp, value);
    const tasks = [];
    t.mock.method(f.core.TaskManager, 'submit', task => tasks.push(task));
    // Every setup() in this file registers the plugin again: one of them answers here.
    const [changed] = handlers.get('audio:setting-changed'), emit = PluginManager.emitCustomEvent.bind(PluginManager);
    t.mock.method(PluginManager, 'emitCustomEvent', (event, payload) => event === 'audio:setting-changed' ? changed(payload) : emit(event, payload));
    f.areaTrack = OTHER;
    await f.songs(10);
    set(MODE_VARP, mode);
    await f.songs(11);
    let tick = 20;
    const rises = async (varp) => {
      await f.songs(tick);
      set(varp, 0);
      set(varp, 5);
      assert.deepEqual(await f.sent(), [[SILENCE, 0, 0, 0, 0]]);
      tasks.shift().execute();
      assert.deepEqual(await f.sent(), [[OTHER, 0, 0, 0, 0]]);
      if (mode !== 2) assert.equal(f.session.musicTrackEndsAt, tick + 1 + f.core.Music.lengthTicks(OTHER) + 1, 'from the next tick, as the task sends it');
      tick += 10;
    };
    await rises(MUSIC);
    await rises(MASTER);
    set(MASTER, 0);
    set(MUSIC, 0);
    set(MUSIC, 5);
    assert.deepEqual(await f.sent(), [], 'the master volume is still at 0 (241/900125 t5288)');
    set(MUSIC, 0);
    set(MASTER, 5);
    assert.deepEqual(await f.sent(), [], 'the music volume is');
    assert.equal(tasks.length, 0);
  });
}

test('a song that fades in ends two ticks later than one that does not, in every music mode (rsprox 236/03934 t2366-t3038, 227/00552 t14834-t15275)', async t => {
  const f = await songFadeSession(t, 'fadeend'), { Music } = f.core, out = f.player.getPacketSender();
  const none = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
  /** `song`, going out on `tick`, plays to `extra` ticks after its length; returns the tick it ended on. */
  const plays = async (song, tick, extra) => {
    const end = tick + Music.lengthTicks(song) + extra;
    assert.deepEqual(await f.songs(end - 1), []);
    assert.deepEqual(await f.songs(end), [[SILENCE, 0, 20, 0, 0]]);
    return end;
  };
  await f.songs(10);
  f.areaTrack = OTHER;
  assert.deepEqual(await f.songs(11), [[OTHER, 0, 60, 60, 0]]);
  let end = await plays(OTHER, 11, 3);
  assert.deepEqual(await f.songs(end + 2), [[OTHER, 0, 0, 0, 0]], 'Area');
  end = await plays(OTHER, end + 2, 1);
  await f.songs(end + 2);
  // The player's own songs, sent as the Music tab does: the session's current track.
  for (const [mode, song, before] of [[Music.SHUFFLE_MODE, BOSS, OTHER], [Music.SINGLE_MODE, FIGHT, BOSS]]) {
    f.player.applyAudioSettingFromClient(Music.MODE_VARP, mode);
    let tick = end + 10;
    await f.songs(tick);
    f.session.setCurrentMusicTrack(song);
    out.sendSong(song);
    assert.deepEqual(await f.sent(), [[song, 0, 60, 60, 0]], `${mode}, over ${before}`);
    end = await plays(song, tick + 1, 3); // sent before the next tick's flush
    await f.songs(end + 2);
    tick = end + 10;
    await f.songs(tick);
    f.session.setCurrentMusicTrack(song);
    out.sendSong(song, none);
    await f.sent();
    end = await plays(song, tick + 1, 1);
    await f.songs(end + 2);
  }
});

test('the playing song sent again keeps its end with fades and starts over without (rsprox 223/01318 t3185-t3380, 238/01239 t10701-t11251)', async t => {
  const f = await songFadeSession(t, 'resend'), { Music } = f.core, out = f.player.getPacketSender();
  const none = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 }, fading = { ...none, fadeOutSpeed: 60, fadeInDelay: 60 };
  const length = Music.lengthTicks(OTHER);
  /** Sent as plugins and clicks do, before the flush of the tick after the last one: it goes out on that tick. */
  const send = async (fades) => { out.sendSong(OTHER, fades); await f.sent(); };
  const quiet = async (tick) => assert.deepEqual(await f.songs(tick), []);
  /** Ends on `end` and not before; the same song again two ticks later, and the tick that is. */
  const endsOn = async (end) => {
    await quiet(end - 1);
    assert.deepEqual(await f.songs(end), [[SILENCE, 0, 20, 0, 0]]);
    assert.deepEqual(await f.songs(end + 2), [[OTHER, 0, 0, 0, 0]]);
    return end + 2;
  };
  await f.songs(10);
  f.areaTrack = OTHER;
  await f.songs(11);
  await quiet(20);
  await send(fading);
  await quiet(30);
  await send();
  let start = await endsOn(11 + length + 3);
  await quiet(start + 10);
  await send(fading);
  start = await endsOn(start + length + 1);
  await quiet(start + 10);
  await send(none);
  start = await endsOn(start + 11 + length + 1);
  // Single: the playing song picked again in the Music tab.
  f.player.applyAudioSettingFromClient(Music.MODE_VARP, Music.SINGLE_MODE);
  await quiet(start + 10);
  f.session.setCurrentMusicTrack(OTHER);
  await send();
  start = await endsOn(start + length + 1);
  // Already ended: it counts from the tick it is sent.
  await f.songs(start + length + 1);
  f.session.setCurrentMusicTrack(OTHER);
  await send(fading);
  start = await endsOn(start + length + 2 + length + 3);
  // While a jingle plays it cuts the jingle and counts from then; after the jingle it plays on.
  await quiet(start + 10);
  out.sendJingle(87);
  await f.sent();
  await send(fading);
  start = await endsOn(start + 11 + length + 3);
  await quiet(start + 10);
  out.sendJingle(87);
  await f.sent();
  const back = start + 11 + Music.jingleTicks(87);
  await quiet(back + 5);
  await send(fading);
  start = await endsOn(back + length + 1);
  // With the volume at 0 nothing changes the end; raised, the song starts over, and that end is kept.
  const tasks = [];
  t.mock.method(f.core.TaskManager, 'submit', task => tasks.push(task));
  const [changed] = handlers.get('audio:setting-changed'), emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, 'emitCustomEvent', (event, payload) => event === 'audio:setting-changed' ? changed(payload) : emit(event, payload));
  await quiet(start + 10);
  f.player.applyAudioSettingFromClient(3796, 0);
  await send(fading);
  assert.equal(f.session.musicTrackEndsAt, start + length + 1);
  f.player.applyAudioSettingFromClient(3796, 5);
  tasks.shift().execute();
  await f.sent();
  await quiet(start + 20);
  await send(fading);
  await endsOn(start + 11 + length + 1);
});

test('a volume raised from 0 during a jingle starts its song over, and in the gap after a track sends nothing (rsprox 237/01156 t22851-t22853, 227/00239 t2232-t2234)', async t => {
  const f = await songFadeSession(t, 'volumegap'), out = f.player.getPacketSender();
  const tasks = [];
  t.mock.method(f.core.TaskManager, 'submit', task => tasks.push(task));
  const [changed] = handlers.get('audio:setting-changed'), emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, 'emitCustomEvent', (event, payload) => event === 'audio:setting-changed' ? changed(payload) : emit(event, payload));
  const rise = async () => {
    f.player.applyAudioSettingFromClient(3796, 0);
    f.player.applyAudioSettingFromClient(3796, 5);
    return (await f.sent()).map(([id]) => id);
  };
  const restarted = async () => { tasks.shift().execute(); return (await f.sent()).map(([id]) => id); };
  f.areaTrack = OTHER;
  await f.songs(10);
  out.sendJingle(87);
  await f.sent();
  assert.deepEqual(await rise(), [SILENCE]);
  assert.deepEqual(await restarted(), [OTHER], 'the song under the jingle');
  out.sendSong(SILENCE).sendJingle(87);
  await f.sent();
  assert.deepEqual(await rise(), [SILENCE]);
  assert.deepEqual(await restarted(), [OTHER], "and the one that comes back after a plugin's silence");
  const end = f.session.musicTrackEndsAt;
  assert.ok(end > 10);
  assert.deepEqual((await f.songs(end)).map(([id]) => id), [SILENCE]);
  assert.deepEqual(await rise(), [], 'the next track is due');
  assert.equal(tasks.length, 0);
  assert.deepEqual((await f.songs(end + 2)).map(([id]) => id), [OTHER], 'and comes on time');
  assert.deepEqual(await rise(), [SILENCE]);
  f.areaTrack = FIGHT;
  assert.deepEqual((await f.songs(end + 3)).map(([id]) => id), [FIGHT]);
  assert.deepEqual(await restarted(), [], 'an area entered in between keeps its song');
});

for (const [name, mode] of [['Area', 0], ['Shuffle', 1]]) {
  test(`${name} mode: after a plugin's silence and jingle the song plays its length from the jingle's end, then the music moves on (rsprox 240/911348 t1502-t1793)`, async t => {
    const f = await songFadeSession(t, `jingleend${name}`), { Music } = f.core;
    f.areaTrack = OTHER;
    await f.songs(10);
    f.player.applyAudioSettingFromClient(Music.MODE_VARP, mode);
    await f.songs(11);
    f.player.getPacketSender().sendSong(SILENCE).sendJingle(87);
    assert.deepEqual((await f.sent()).map(([id]) => id), [SILENCE, OTHER]);
    const end = 12 + Music.jingleTicks(87) + Music.lengthTicks(OTHER) + 1;
    assert.deepEqual(await f.songs(12), []);
    assert.deepEqual(await f.songs(end - 1), []);
    assert.deepEqual((await f.songs(end)).map(([id]) => id), [SILENCE]);
    assert.equal((await f.songs(end + 2)).length, 1, 'the next one');
  });
}

test("the song a player picked on Single ends and starts over on time, also after a switch to Shuffle (rsprox 241/900125 t2144-t3321, 236/03934 t2704-t3040)", async t => {
  const { core, session, player, songs } = await musicSession(t, 'musicsingleend', new Location(3222, 3218, 0));
  t.mock.method(Math, 'random', () => 0);
  await songs(1000);
  const [first, second] = ['Adventure', 'Al Kharid'].map(name => listTrack(core, name));
  const pick = ({ track, slot }) => { Progress.unlock(player, track.id); MusicPlugin._test.selectMusicTrack({ player, groupId: 239, childId: 11, opId: 1, slot }); };
  pick(first);
  await songs(1001);
  pick(second);
  assert.equal(player.getAudioSettings()[18], 2);
  const id = second.track.id, turn = core.Music.lengthTicks(id) + 3;
  await songs(1002);
  const ends = session.musicTrackEndsAt;
  assert.equal(ends, 1002 + core.Music.lengthTicks(id) + 3, 'from the tick the pick goes out on; it fades in');
  for (const end of [ends, ends + turn]) {
    assert.deepEqual(await songs(end - 1), []);
    assert.deepEqual(await songs(end), [147]);
    assert.deepEqual(await songs(end + 1), []);
    assert.deepEqual(await songs(end + 2), [id], 'the same song again');
    assert.equal(session.getCurrentMusicTrack(), id);
  }
  // Shuffle, long after the pick: the song plays on to its end, then another one starts.
  const now = ends + turn + 20, last = ends + 2 * turn;
  await songs(now);
  player.applyAudioSettingFromClient(18, 1);
  assert.deepEqual(await songs(now + 1), []);
  assert.deepEqual(await songs(now + 2), [], 'not cut off');
  assert.deepEqual(await songs(last), [147]);
  const [next] = await songs(last + 2);
  assert.notEqual(next, id);
  // Back on Single halfway: that song's end stays too.
  const nextEnd = session.musicTrackEndsAt;
  player.applyAudioSettingFromClient(18, 2);
  assert.deepEqual(await songs(last + 3), []);
  assert.deepEqual(await songs(nextEnd), [147]);
  assert.deepEqual(await songs(nextEnd + 2), [next]);
});

test('Single kept from the last session: the song sent at login plays its length from the first tick, and the loop setting decides whether it comes back', async t => {
  const { core, session, player, songs } = await musicSession(t, 'musicsinglelogin', new Location(3222, 3218, 0));
  const { track } = listTrack(core, 'Adventure');
  player.setAudioSetting(18, 2);
  session.setCurrentMusicTrack(track.id);
  player.getPacketSender().sendSong(track.id);
  await Promise.resolve();
  assert.deepEqual(await songs(5000), []);
  const end = 5000 + core.Music.lengthTicks(track.id) + 1;
  player.setLocation(new Location(3293, 3180, 0));
  assert.deepEqual(await songs(5001), [], 'another area');
  assert.deepEqual(await songs(end - 1), []);
  player.applyAudioSettingFromClient(19, 0);
  assert.deepEqual(await songs(end), [147]);
  assert.deepEqual(await songs(end + 2), [], 'the loop setting off');
});
