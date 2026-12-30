// Run after `yarn build`: node --test tests/dead-exits.test.cjs
//
// Ways out and in that did nothing when clicked, so a player inside had to teleport and an area behind one stayed shut:
// rows of loc-teleports.json, the Ungael laboratory's cave, the Wrath Altar's portal, the boats back from Ungael and
// the Stranglewood, and the dwarves' cave to the Death Altar. Real Player, PlayerSession and ClientConnection, every plugin, the cache map; the
// locs are clicked with object_option packets. No client ran.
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

/** [what, id, its tile, the tile clicked from, the landing] */
const CROSSINGS = [
  ["Entrana Dungeon's magic door", 2407, [2874, 9750], [2873, 9750, 0], [3250, 3772, 0]],
  ["the Ancient Cavern's west log", 25216, [1742, 5352], [1741, 5352, 0], [2531, 3446, 0]],
  ["the Ancient Cavern's east log", 25216, [1761, 5362], [1762, 5361, 0], [2531, 3446, 0]],
  ["the Iorwerth Dungeon's steps", 36691, [3224, 12446], [3225, 12445, 0], [3225, 6046, 0]],
  ["the Chasm of Fire's rope", 30234, [1435, 10078], [1435, 10077, 2], [1435, 3671, 0]],
  ["the Ice Troll Caves' west opening", 21597, [2393, 10301], [2393, 10300, 1], [2401, 3888, 0]],
  ["the Ice Troll Caves' east opening", 21599, [2395, 10301], [2395, 10300, 1], [2401, 3888, 0]],
  ["the Wizards' Tower portal", 2156, [2596, 3087], [2595, 3087, 2], [3109, 3159, 0]],
  ["the Dark Wizards' Tower portal", 2157, [2590, 3082], [2589, 3083, 2], [2907, 3333, 0]],
  ["Dorgesh-Kaan's Agility ladder up", 22600, [2716, 5241], [2715, 5241, 0], [2719, 5241, 3]],
  ["Ver Sinhaza's castle door", 32659, [3632, 3218], [3631, 3218, 0], [3649, 3219, 0]],
  ["Ver Sinhaza's castle door, from inside", 32660, [3647, 3218], [3649, 3219, 0], [3631, 3219, 0]],
  ["Trollweiss Mountain's lower tunnel", 5011, [2802, 10185], [2803, 10187, 0], [2822, 3745, 0]],
  ["Trollweiss Mountain's upper tunnel", 5013, [2798, 10135], [2799, 10134, 0], [2797, 3719, 0]],
  ["the Yanille dungeon's stairs up", 15657, [2620, 9562], [2620, 9565, 0], [2621, 9496, 0]],
  ["the Observatory's stairs to the dungeon", 25434, [2438, 3164], [2439, 3164, 0], [2335, 9350, 0]],
  ["Sophanem's ladder", 20356, [3308, 2803], [3309, 2803, 0], [3307, 2803, 2]],
  ["Sophanem's ladder down", 20357, [3308, 2803], [3307, 2803, 2], [3309, 2803, 0]],
  ["Sophanem's east ladder", 20356, [3283, 2771], [3283, 2772, 1], [3283, 2770, 3]],
  ["Sophanem's east ladder down", 20357, [3283, 2771], [3283, 2770, 3], [3283, 2772, 1]],
  ["Sophanem's west ladder", 20356, [3279, 2771], [3279, 2772, 1], [3279, 2770, 3]],
  ["Sophanem's west ladder down", 20357, [3279, 2771], [3279, 2770, 3], [3279, 2772, 1]],
  ["the Ice Queen's ladder", 17385, [2823, 9930], [2824, 9930, 0], [2824, 3530, 0]],
  ["the Ardougne Sewers' ladder from the west, the manhole above it closed", 17385, [2632, 9694], [2631, 9694, 0], [2631, 3294, 0]],
  ["the Ardougne Sewers' ladder from the north, the manhole above it closed", 17385, [2632, 9694], [2632, 9695, 0], [2632, 3295, 0]],
  ["the Ardougne Sewers' ladder from the east, the manhole above it closed", 17385, [2632, 9694], [2633, 9694, 0], [2633, 3294, 0]],
  ["the Ardougne Sewers' ladder from the south, the manhole above it closed", 17385, [2632, 9694], [2632, 9693, 0], [2632, 3293, 0]],
  ["the Abandoned Mine's ladder", 4968, [2760, 4497], [2760, 4496, 0], [2696, 4496, 0]],
  ["the Stalker Den's west cave", 57273, [1275, 9770], [1274, 9770, 0], [1297, 9780, 0]],
  ["the Stalker Den's east cave", 57274, [1297, 9778], [1297, 9780, 0], [1274, 9770, 0]],
  ["the Tower of Voices' platform", 36614, [3254, 6082], [3256, 6082, 2], [3232, 12537, 0]],
  ["the Grand Library's platform", 36615, [3231, 12538], [3232, 12537, 0], [3256, 6082, 2]],
  ["Molch's middle dwelling", 34403, [1314, 3663], [1314, 3665, 0], [1314, 10063, 0]],
  ["Molch's east dwelling", 34404, [1330, 3669], [1329, 3669, 0], [1330, 10069, 0]],
  ["Molch's north dwelling", 34405, [1312, 3686], [1312, 3685, 0], [1312, 10086, 0]],
  ["the Lizardman Temple's strange hole", 34422, [1292, 10077], [1294, 10077, 0], [1292, 3676, 0]],
  ["the Wrath Altar island's cave", 31606, [2444, 2819], [2445, 2818, 0], [1939, 8968, 1]],
  ["the Myths' Guild's cave to that island", 31807, [1938, 8966], [1939, 8968, 1], [2445, 2818, 0]],
  ["the Kurask Lair", 60202, [1190, 2785], [1193, 2784, 0], [1191, 9187, 0]],
  ["the Kurask Lair's exit", 60203, [1190, 9185], [1191, 9187, 0], [1193, 2784, 0]],
  ["Minotaurs' Rest Cave", 60173, [1965, 3094], [1966, 3097, 0], [1933, 9519, 0]],
  ["Minotaurs' Rest Cave's exit", 60174, [1931, 9520], [1933, 9519, 0], [1966, 3097, 0]],
  ["Sunbleak Cave", 60129, [2218, 2329], [2217, 2329, 0], [2220, 8730, 0]],
  ["Sunbleak Cave's exit", 60144, [2218, 8729], [2220, 8730, 0], [2217, 2329, 0]],
  ["the Death Altar's tunnel", 9977, [1856, 4638], [1857, 4639, 0], [2311, 9793, 0]],
  ["the Wrath Altar's portal", 34759, [2335, 4825], [2335, 4826, 0], [2445, 2823, 0]],
  ["Ungael's boat back", 31989, [2275, 4032], [2277, 4034, 0], [2640, 3697, 0]],
];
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
  player.setUsername("exits" + next++);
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
async function click(f, id, [x, y], presses = 1) {
  ticks(2);
  await f.connection.dispatch(Array(presses).fill(press(id, [x, y])));
  ticks(10);
}
const setStage = (f, key, stage) => quests.find((quest) => quest.key === key).setStage(f.player, stage);

const canStand = ([x, y, z]) => {
  core.RegionManager.loadMapFiles(x, y);
  return (core.RegionManager.getClipping(x, y, z, null) & 0x200100) === 0;
};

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
  if (String(xyz(f.player)) !== String(from)) { // a copy's own way in moved them
    f.player.moveTo(new core.Location(...from));
    ticks(2);
  }
  const lines = f.messages.length, path = [], held = [];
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
  return { path, held, end: { at: path.at(-1), held: held.at(-1), said } };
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
  const last = Math.max(landed - 1, one.held.lastIndexOf(true)); // a click sent after it is read once the player is free
  const first = one.held.includes(true) ? one.held.indexOf(true) + 1 : landed;
  const same = async (what, clicks, input) => assert.deepEqual((await play(f, from, clicks, input)).end, one.end, what);
  await same("twice in one tick", [again, again]);
  assert.deepEqual((await play(f, from, [again], (tick) => tick === 1 && again)).end.at, to, "a slow double click");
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

for (const [what, id, at, from, to] of CROSSINGS) {
  test(`${what} (${id} at ${at})`, async (t) => {
    const f = actor(t, from);
    await click(f, id, at);
    assert.deepEqual(xyz(f.player), to);
    assert.equal(canStand(to), true, "the landing can be stood on");
  });

  test(`${what}: a second click, a walk, another loc or a logout part way`, (t) => interrupt(t, id, at, from, to));
}

// rsprox.com 9405d6837b8244138374f753124a1f84 (rev 243) t7434-7437 and t7608-7611, rsprox 3276 t6262-6265.
const DWELLING = "You cautiously lower youself into the lizardman dwelling.";
for (const [what, id, at, from, to, box, sound] of [
  ["the strange hole", 34422, [1292, 10077], [1294, 10077, 0], [1292, 3676, 0], "You cautiously lower youself into the hole.", 2490],
  ["the east dwelling", 34404, [1330, 3669], [1329, 3670, 0], [1330, 10069, 0], DWELLING, 1070],
  ["the west dwelling", 34402, [1292, 3657], [1292, 3659, 0], [1292, 10057, 0], DWELLING, 1070],
]) {
  test(`Molch: ${what} shows its box and plays its sound, then moves the player a tick later`, async (t) => {
    const f = actor(t, from);
    const { StatementDialogue } = core;
    let tick = 0;
    const seen = [];
    t.mock.method(f.player.getPacketSender(), "sendSound", (played, times, delay) => seen.push([tick, played, delay]));
    const show = t.mock.method(StatementDialogue, "send", (player, text) => seen.push([tick, text]));
    f.player.moveTo(new core.Location(...from));
    ticks(3);
    await f.connection.dispatch([press(id, at)]);
    for (tick = 1; tick <= 8; tick++) {
      ticks(1);
      assert.deepEqual(xyz(f.player), tick < 3 ? from : to, `tick ${tick}`);
    }
    assert.equal(show.mock.callCount(), 1);
    assert.deepEqual(seen, [[2, sound, 20], [2, box]]);
  });
}

const GRAND_TREE = [
  ["the Grand Tree's trapdoor", 2446, [2463, 3497], [2464, 3497, 0], [2464, 9897, 0], /complete The Grand Tree to use this trapdoor/],
  ["the roots, going north", 2451, [2466, 9904], [2467, 9903, 0], [2467, 9905, 0], /complete The Grand Tree to push past/],
  ["the roots, going south", 2451, [2466, 9904], [2468, 9905, 0], [2468, 9903, 0], /complete The Grand Tree to push past/],
];
for (const [what, id, at, from, to, refusal] of GRAND_TREE) {
  test(`${what}: shut a stage before The Grand Tree is complete, open once it is`, async (t) => {
    const f = actor(t, from);
    setStage(f, "grand_tree", 150);
    await click(f, id, at);
    assert.deepEqual(xyz(f.player), from);
    assert.equal(f.messages.filter((line) => refusal.test(line)).length, 1, "one refusal");
    setStage(f, "grand_tree", 160);
    await click(f, id, at);
    assert.deepEqual(xyz(f.player), to);
  });

  test(`${what}: a second click, a walk, another loc or a logout part way`, (t) =>
    interrupt(t, id, at, from, to, (f) => setStage(f, "grand_tree", 160)));
}

/** A login sends the varbits the dwarves' cave and the boats show on. */
const login = (f) => PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
const loggedIn = (key, stage) => (f) => { setStage(f, key, stage); login(f); };
/** The player as their save has them, logged in again. */
function relogged(t, { player }) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec));
  const f = actor(t, xyz(player));
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(f.player);
  login(f);
  return f;
}
const CAMP = [2311, 9793, 0], ALTAR = [1857, 4639, 0];
const campCave = (f) => click(f, 9974, [2311, 9792]);
const altarTunnel = (f) => click(f, 9977, [1856, 4638]);

test("the dwarves' cave leads to the Death Altar once the player has been through its light door", async (t) => {
  let f = actor(t, CAMP);
  setStage(f, "mournings_end_part_ii", 6);
  await campCave(f);
  assert.deepEqual(xyz(f.player), CAMP, "the wall is still blocked");
  // The light puzzle's central mirror turned west, as the player turns it inside the middle: the altar door lit.
  const puzzle = f.player.getAttribute("mournings-end-part-ii:light-puzzle");
  f.player.setAttribute("mournings-end-part-ii:light-puzzle", { ...puzzle, pillars: { ...puzzle.pillars, "1_b": 6 } });
  PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  f.player.moveTo(new core.Location(1866, 4639, 0));
  await click(f, 9788, [1865, 4639]);
  assert.deepEqual(xyz(f.player), [1864, 4639, 0], "through the light door, one tile past it (rsprox 243/960001, tick 4327)");
  await altarTunnel(f);
  ticks(4); // the walk there
  assert.deepEqual(xyz(f.player), CAMP);
  f = relogged(t, f);
  await campCave(f);
  assert.deepEqual(xyz(f.player), ALTAR, "and after a logout, before Thorgel is spoken to");
  setStage(f, "mournings_end_part_ii", 60);
  f.player.moveTo(new core.Location(...CAMP));
  await campCave(f);
  assert.deepEqual(xyz(f.player), ALTAR, "and after the quest");
});

test("the dwarves' cave: a save from behind the light door, from before passing it was kept, opens it by the tunnel", async (t) => {
  let f = actor(t, ALTAR);
  loggedIn("mournings_end_part_ii", 5)(f);
  await altarTunnel(f);
  await campCave(f);
  assert.deepEqual(xyz(f.player), CAMP, "not before the light door opens");
  f.player.moveTo(new core.Location(...ALTAR));
  loggedIn("mournings_end_part_ii", 6)(f);
  await altarTunnel(f);
  assert.deepEqual(xyz(f.player), CAMP);
  f = relogged(t, f);
  await campCave(f);
  assert.deepEqual(xyz(f.player), ALTAR);
});

/** Song of the Elves' copy of the camp (chapter 17 on) has the cave too; the quest needs Mourning's End Part II. */
const SONG_CAMP = (f) => { loggedIn("mournings_end_part_ii", 60)(f); setStage(f, "song_of_the_elves", 180); };
for (const [where, at, from, ready] of [
  ["", [2311, 9792], CAMP, loggedIn("mournings_end_part_ii", 60)],
  [" in Song of the Elves' camp", [2439, 6080], [2439, 6081, 0], SONG_CAMP],
]) {
  test(`the dwarves' cave${where}: a second click, a walk, another loc or a logout part way`, (t) =>
    interrupt(t, 9974, at, from, ALTAR, ready));
}

test("the dwarves' cave leads out of Song of the Elves' camp, and its copy closes", async (t) => {
  const f = actor(t, [2439, 6081, 0]);
  SONG_CAMP(f);
  ticks(3);
  const camp = f.player.getPrivateArea();
  assert.equal(camp?.constructor.name, "DwarvenCampArea");
  await click(f, 9974, [2439, 6080]);
  ticks(12); // the walk from the camp's middle
  assert.deepEqual(xyz(f.player), ALTAR);
  assert.equal(camp.isDestroyed(), true);
  await altarTunnel(f);
  assert.deepEqual(xyz(f.player), CAMP);
});

test("Dragon Slayer II: the Ungael laboratory's cave leads back to the island", async (t) => {
  const mouth = [2247, 4078, 0];
  const f = actor(t, mouth);
  setStage(f, "dragon_slayer_ii", require("../plugins/quests/Progress.DragonSlayerII").S.KEYS);
  f.player.setAttribute("dragon-slayer-ii:vorkath-defeated", true);
  for (const visit of ["once", "again", "twice in one tick"]) {
    const presses = visit === "twice in one tick" ? 2 : 1;
    await click(f, 31999, [2248, 4077], presses);
    const lab = f.player.getPrivateArea();
    assert.equal(lab?.constructor.name, "DragonSlayerIIUngaelLabArea", visit);
    const at = (x, y) => [lab.getBaseX() + x - 2248, lab.getBaseY() + y - 10448];
    assert.deepEqual(xyz(f.player), [...at(2259, 10482), 0], "beside the way out");
    await click(f, 32047, at(2257, 10481), presses);
    assert.deepEqual(xyz(f.player), mouth);
    assert.equal(f.player.getPrivateArea() ?? null, null);
    assert.equal(lab.isDestroyed(), true);
  }
});

const STRANGLEWOOD_BOATS = [
  ["in", 49491, [1227, 3469], [1229, 3470, 0], [1194, 3452, 0]],
  ["out", 48720, [1193, 3453], [1194, 3452, 0], [1229, 3470, 0]],
];
for (const [way, ...boat] of STRANGLEWOOD_BOATS) {
  test(`Desert Treasure II: the Stranglewood's rowboat ${way} still runs after the quest, whatever is clicked part way`, (t) =>
    interrupt(t, ...boat, loggedIn("desert_treasure_ii", 12)));
}
