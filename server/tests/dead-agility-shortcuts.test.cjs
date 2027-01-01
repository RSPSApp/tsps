// Run after `yarn build`: node --test tests/dead-agility-shortcuts.test.cjs
//
// Agility shortcuts whose locs did nothing when clicked: Tirannwn's east log, the Tlati Rainforest's rocks, and
// the crossings the 12 August 2026 update gave locs of their own beside the grapples; and Vampyrium's two bushes, which
// carried the player from one to the other. Real Player, PlayerSession and
// ClientConnection, every plugin, the cache map; the locs are clicked with object_option packets. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");

/** [what, id, its tile, Agility level, the tile clicked from, the landing, the experience when it gives any, the quest it asks for] */
const SHORTCUTS = [
  ["Falador's west rough wall", 62419, [3032, 3388], 52, [3032, 3387, 0], [3032, 3389, 1]],
  ["Falador's east rough wall", 62418, [3033, 3390], 52, [3033, 3391, 0], [3033, 3389, 1]],
  ["Yanille's wall from the south", 62417, [2556, 3072], 69, [2556, 3071, 0], [2556, 3073, 1]],
  ["Yanille's wall from the north", 62417, [2556, 3075], 69, [2556, 3076, 0], [2556, 3074, 1]],
  ["the swim off the Water Obelisk Island", 62421, [2841, 3434], 72, [2841, 3424, 0], [2841, 3433, 0]],
  ["the swim to Karamja's volcano", 62420, [2874, 3135], 78, [2874, 3143, 0], [2874, 3136, 0]],
  ["the swim from Karamja's volcano", 62420, [2874, 3135], 78, [2873, 3136, 0], [2874, 3142, 0]],
  ["Pollnivneach's ditch, east", 62416, [3330, 2983], 83, [3328, 2983, 0], [3336, 2983, 0]],
  ["Pollnivneach's ditch, west", 62416, [3335, 2983], 83, [3337, 2983, 0], [3329, 2983, 0]],
  ["the Tlati Rainforest's rocks, east", 57604, [1271, 3002], 43, [1269, 3002, 0], [1274, 3002, 0]],
  ["the Tlati Rainforest's rocks, west", 57605, [1273, 3002], 43, [1275, 3002, 0], [1270, 3002, 0]],
  ["Forthos Dungeon's strange floor from the north", 34834, [1820, 9946], 63, [1820, 9947, 0], [1820, 9945, 0], 10],
  ["Forthos Dungeon's strange floor from the south", 34834, [1820, 9946], 63, [1820, 9945, 0], [1820, 9947, 0], 10],
  ["Anglers' Retreat's rocky outcrop, north", 60126, [2475, 2728], 52, [2475, 2726, 0], [2475, 2732, 0]],
  ["Anglers' Retreat's rocky outcrop, south", 60126, [2475, 2730], 52, [2475, 2732, 0], [2475, 2726, 0]],
  ["Laguna Aurorae's channel, east", 60127, [1151, 2804], 61, [1148, 2804, 0], [1157, 2804, 0]],
  ["Laguna Aurorae's channel, west", 60127, [1154, 2804], 61, [1157, 2804, 0], [1148, 2804, 0]],
  ["Laguna Aurorae's chest island, there", 60128, [1142, 2803], 61, [1142, 2805, 0], [1142, 2801, 0]],
  ["Laguna Aurorae's chest island, back", 60128, [1142, 2803], 61, [1142, 2801, 0], [1142, 2805, 0]],
  ["Vampyrium's south bush, west", 40787, [2657, 7816], 64, [2658, 7816, 0], [2656, 7816, 0], 2, "the_blood_moon_rises"],
  ["Vampyrium's south bush, east", 40787, [2657, 7816], 64, [2656, 7816, 0], [2658, 7816, 0], 2, "the_blood_moon_rises"],
  ["Vampyrium's north bush, west", 40787, [2667, 7837], 64, [2668, 7837, 0], [2666, 7837, 0], 2, "the_blood_moon_rises"],
  ["Vampyrium's north bush, east", 40787, [2667, 7837], 64, [2666, 7837, 0], [2668, 7837, 0], 2, "the_blood_moon_rises"],
];
/** The log also asks for Regicide's start. */
const LOG = 3933;
const LOG_ENDS = [["north", [2290, 3233], [2290, 3232, 0], [2290, 3239, 0]], ["south", [2290, 3238], [2290, 3239, 0], [2290, 3232, 0]]];
let core, quests;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  quests = require("../plugins/quests/QuestRuntime").getRegisteredQuests();
});
after(() => PM.emitServerShutdown({}));

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("cuts" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(start[0], start[1]);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, messages };
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
const xyz = (player) => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
const press = (id, [x, y]) => ({ type: "object_option", id, x, y, clickType: 1 });
async function click(f, id, [x, y]) {
  ticks(2);
  await f.connection.dispatch([press(id, [x, y])]);
  ticks(16);
}
const questOf = (key) => quests.find((quest) => quest.key === key);
const setStage = (f, key, stage) => questOf(key).setStage(f.player, stage);

const agility = (f, level) => f.player.getSkillManager().setMaxLevels(core.Skill.AGILITY, level, false).setCurrentLevels(core.Skill.AGILITY, level, false);
const xp = (f) => f.player.getSkillManager().getExperience(core.Skill.AGILITY);
const canStand = ([x, y, z]) => (core.RegionManager.getClipping(x, y, z, null) & 0x200100) === 0;

/** The nearest other loc with a first option, for a click that changes the player's mind. */
function otherLoc(from, id) {
  const near = [];
  for (let x = from[0] - 8; x <= from[0] + 8; x++) for (let y = from[1] - 8; y <= from[1] + 8; y++) {
    for (const loc of MapObjects.getObjectsAt(new core.Location(x, y, from[2]), null) ?? []) {
      if (loc.getId() !== id && core.ObjectDefinition.forId(loc.getId())?.getInteractions()?.[0]) near.push([loc.getId(), [x, y]]);
    }
  }
  const far = ([, [x, y]]) => Math.max(Math.abs(x - from[0]), Math.abs(y - from[1]));
  return near.sort((a, b) => far(a) - far(b))[0];
}

/** Plays a crossing out from `from`; `input(tick)` is what the player does once that tick has shown. */
async function play(f, from, clicks, input = () => null) {
  f.player.moveTo(new core.Location(...from));
  ticks(3);
  const lines = f.messages.length, had = xp(f), path = [], held = [];
  await f.connection.dispatch(clicks);
  for (let tick = 1; tick <= 16; tick++) {
    ticks(1);
    path.push(xyz(f.player));
    held.push(f.player.getMovementQueue().isMovementBlocked());
    const next = input(tick);
    if (next === "logout") core.World.queueLogoutRequest(f.player);
    else if (next) await f.connection.dispatch([next]);
  }
  const said = f.messages.slice(lines).filter((line) => !/new music track/.test(line));
  return { path, held, end: { at: path.at(-1), held: held.at(-1), said, xp: xp(f) - had } };
}

/**
 * The same click again (in the same tick, on each tick until the crossing ends, on every tick), a walk click, another
 * loc or a logout part way: the player ends where one click ends, told once, and never on a tile they can't leave.
 */
async function interrupt(t, id, at, from, to, ready = () => {}) {
  const f = actor(t, from);
  ready(f);
  const again = press(id, at);
  const one = await play(f, from, [again]);
  assert.deepEqual([one.end.at, one.end.held], [to, false]);
  const landed = one.path.findIndex((tile) => String(tile) === String(to)) + 1;
  const last = Math.max(landed - 1, one.held.lastIndexOf(true) + 1);
  const first = one.held.includes(true) ? one.held.indexOf(true) + 1 : landed;
  const same = async (what, clicks, input) => assert.deepEqual((await play(f, from, clicks, input)).end, one.end, what);
  await same("twice in one tick", [again, again]);
  await same("on every tick", [again], (tick) => tick <= last && again);
  const other = otherLoc(from, id);
  const walk = { type: "move", worldX: from[0] + (from[0] > at[0] ? 1 : -1), worldY: from[1], modifierFlags: 0, run: false };
  for (let on = 1; on <= last; on++) {
    await same(`again after tick ${on}`, [again], (tick) => tick === on && again);
    if (on >= first) {
      await same(`a walk after tick ${on}`, [again], (tick) => tick === on && walk);
      if (other) await same(`another loc after tick ${on}`, [again], (tick) => tick === on && press(...other));
    }
    const leaver = actor(t, from);
    ready(leaver);
    const { end } = await play(leaver, from, [again], (tick) => tick === on && "logout");
    assert.equal(leaver.player.isRegistered(), false, `logged out after tick ${on}`);
    assert.equal(canStand(end.at), true, `logged out after tick ${on} at ${end.at}`);
  }
}

for (const [what, id, at, level, from, to, gained = 0, quest] of SHORTCUTS) {
  const finished = (f) => quest && setStage(f, quest, questOf(quest).completionValue);
  test(`${what} (${id} at ${at}) needs ${level} Agility`, async (t) => {
    const f = actor(t, from);
    if (quest) {
      agility(f, level);
      setStage(f, quest, questOf(quest).completionValue - 1);
      await click(f, id, at);
      assert.notDeepEqual(xyz(f.player), to, "the quest isn't finished");
      assert.equal(f.messages.filter((line) => /^You need to complete .* to use this shortcut\.$/.test(line)).length, 1, "one refusal");
    }
    finished(f);
    agility(f, level - 1);
    await click(f, id, at);
    assert.notDeepEqual(xyz(f.player), to);
    assert.equal(f.messages.filter((line) => line.includes(`Agility level of at least ${level}`)).length, 1, "one refusal");
    agility(f, level);
    const before = xp(f);
    await click(f, id, at);
    assert.deepEqual(xyz(f.player), to);
    assert.equal(canStand(to), true, "the landing can be stood on");
    assert.equal(xp(f) - before, gained, "its experience");
  });

  test(`${what}: a second click, a walk, another loc or a logout part way`, (t) =>
    interrupt(t, id, at, from, to, (f) => { agility(f, level); finished(f); }));
}

test("a bush in Vampyrium asks for a breather of 10 ticks after each crawl", async (t) => {
  const [, id, at, level, from, to, gained, quest] = SHORTCUTS.find(([what]) => what === "Vampyrium's south bush, west");
  const TIRED = "Crawling is hard. Take a breather!";
  const f = actor(t, from);
  agility(f, level);
  setStage(f, quest, questOf(quest).completionValue);
  const told = () => f.messages.filter((line) => line === TIRED).length;
  /** Through a bush, up to the tick its experience comes. */
  const crawl = async (tile) => {
    const before = xp(f);
    await f.connection.dispatch([press(id, tile)]);
    for (let n = 0; n < 20 && xp(f) === before; n++) ticks(1);
  };
  ticks(2);
  const before = xp(f);
  await crawl(at);
  assert.deepEqual([xyz(f.player), xp(f) - before], [to, gained]);
  // Back through the same bush, one click on each tick, until it lets them.
  let waited = 0;
  while (told() === waited && waited < 20) { await f.connection.dispatch([press(id, at)]); ticks(1); if (told() > waited) waited++; else break; }
  assert.equal(waited, 9, "refused on the ticks before the tenth");
  assert.equal(xp(f) - before, gained);
  ticks(16);
  assert.deepEqual([xyz(f.player), xp(f) - before], [from, 2 * gained], "then back through it");
  // The other bush, on the tick after.
  const [, , otherAt, , otherFrom, otherTo] = SHORTCUTS.find(([what]) => what === "Vampyrium's north bush, west");
  await crawl(at);
  assert.deepEqual(xyz(f.player), to);
  f.player.moveTo(new core.Location(...otherFrom));
  f.player.setNeedsPlacement(false);
  await crawl(otherAt);
  assert.deepEqual([xyz(f.player), xp(f) - before, told()], [otherTo, 4 * gained, waited], "the other bush has its own");
});

// Three rocks lie on the climb. The lower two are both clicked from below, and the ledge between them (2949,3679) has one way off,
// back down by the second: the uppermost refuses from above ("You can't go up that way!").
for (const rock of [[2947, 3678], [2948, 3679]]) {
  test(`the rocks from Trollheim to the Wilderness are climbed to the top by the one at ${rock}`, async (t) => {
    const f = actor(t, [2946, 3678, 0]);
    agility(f, 64);
    await click(f, 16545, rock);
    assert.deepEqual(xyz(f.player), [2949, 3681, 0]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    await f.connection.dispatch([{ type: "move", worldX: 2951, worldY: 3683, modifierFlags: 0, run: false }]);
    ticks(6);
    assert.notDeepEqual(xyz(f.player), [2949, 3681, 0], "and can walk on");
  });

  test(`the climb from the rock at ${rock} never leaves the player on the ledge`, async (t) => {
    const f = actor(t, [2946, 3678, 0]);
    agility(f, 64);
    ticks(2);
    await f.connection.dispatch([press(16545, rock)]);
    const path = [];
    for (let tick = 0; tick < 8; tick++) { ticks(1); path.push(xyz(f.player).join()); }
    assert.equal(path.includes("2949,3679,0"), false, path.join(" "));
    assert.equal(path.at(-1), "2949,3681,0");
  });
}

test("a player already on the ledge climbs down by the second rock", async (t) => {
  const f = actor(t, [2949, 3679, 0]);
  agility(f, 64);
  await click(f, 16545, [2948, 3679]);
  assert.deepEqual(xyz(f.player), [2946, 3678, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

for (const [way, at, from, to] of LOG_ENDS) {
  test(`Tirannwn's east log (${LOG}), ${way}, needs 45 Agility and Regicide started`, async (t) => {
    const f = actor(t, from);
    agility(f, 99);
    await click(f, LOG, at);
    assert.deepEqual(xyz(f.player), from, "Regicide not started");
    assert.equal(f.messages.filter((line) => /started Regicide/.test(line)).length, 1, "one refusal");
    setStage(f, "regicide", 1);
    agility(f, 44);
    await click(f, LOG, at);
    assert.deepEqual(xyz(f.player), from, "level 44");
    agility(f, 45);
    await click(f, LOG, at);
    assert.deepEqual(xyz(f.player), to);
    assert.equal(canStand(to), true, "the landing can be stood on");
  });

  test(`Tirannwn's east log, ${way}: a second click, a walk, another loc or a logout part way`, (t) =>
    interrupt(t, LOG, at, from, to, (f) => { agility(f, 45); setStage(f, "regicide", 1); }));
}

// The two courses' mark tiles (agility.test.cjs rolls them): each is open ground a player there can walk to and take from.
for (const [course, from, at] of [["Gnome Stronghold", [2485, 3419, 2], [2486, 3421, 2]], ["Barbarian Outpost", [2532, 3546, 1], [2532, 3547, 1]]]) {
  test(`the ${course} course's mark of grace can be picked up where it lies`, async (t) => {
    const MARK = 11849;
    const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
    const { Item } = require("../dist/game/model/Item");
    const f = actor(t, from);
    ticks(2);
    assert.equal(canStand(at), true);
    ItemOnGroundManager.registerLocation(f.player, new Item(MARK, 1), new core.Location(...at), null, { goesGlobal: false, despawnDelay: 1000 });
    await f.connection.dispatch([{ type: "ground_item_action", itemId: MARK, x: at[0], y: at[1], option: "Take" }]);
    ticks(8);
    assert.deepEqual(xyz(f.player), at);
    assert.equal(f.player.getInventory().getAmount(MARK), 1);
  });
}

test("Anglers' Retreat's outcrop is hopped as rsprox.net 936 records (ticks 17154-17158)", async (t) => {
  const from = [2475, 2726, 0];
  const f = actor(t, from);
  agility(f, 52);
  ticks(3);
  const shown = [];
  let tick = 0;
  const animate = f.player.performAnimation.bind(f.player);
  t.mock.method(f.player, "performAnimation", (animation) => { shown.push([tick, "anim", animation.getId(), animation.getDelay()]); return animate(animation); });
  const force = f.player.setForceMovement.bind(f.player);
  t.mock.method(f.player, "setForceMovement", (move) => { if (move) shown.push([tick, "move", move.getSpeed(), move.getReverseSpeed()]); return force(move); });
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendSoundEffect", (id, _loops, delay) => { shown.push([tick, "sound", id, delay]); return sender; });
  await f.connection.dispatch([press(60126, [2475, 2728])]);
  const path = [];
  while (++tick <= 8) { ticks(1); path.push(xyz(f.player)[1]); }
  const start = shown[0]?.[0];
  assert.deepEqual(shown.map(([at, ...rest]) => [at - start, ...rest]).filter(([, kind]) => kind !== "move"),
    [0, 2, 4].flatMap((at) => [[at, "anim", 741, 15], [at, "sound", 2461, 15]]), "nothing else plays, and nothing resets");
  assert.deepEqual(shown.filter(([, kind]) => kind === "move").map(([at, , ...cycles]) => [at - start, ...cycles]), [[0, 30, 45], [2, 30, 45], [4, 30, 45]]);
  assert.deepEqual(path.slice(start - 1, start + 4), [2728, 2728, 2730, 2730, 2732], "on each stone as its hop starts");
  assert.deepEqual(f.messages.filter((line) => !/new music track/.test(line)), []);
});

test("the Water Obelisk Island's swim is one way", async (t) => {
  const shore = [2841, 3433, 0];
  const f = actor(t, shore);
  agility(f, 99);
  await click(f, 62421, [2841, 3434]);
  assert.deepEqual(xyz(f.player), shore);
  assert.ok(f.messages.includes("I can't do that from here."));
});
