// Run after `yarn build`: node --test tests/login-marker-places.test.cjs
//
// The mark of being in a room or a scene moves a player out at login while they stand where it was saved.
// One who logs in somewhere else, after a world that does not have that content, stays there and the mark is cleared.
// Real plugins, cache, Player, PlayerSave and its file format.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { GameConstants } = require("../dist/game/GameConstants");

before(() => {
  // A checkout's world.local.json may switch plugins off; every default-on plugin is needed here.
  h.PM.loadPluginSwitches = () => ({ switches: new Map() });
  return h.setup([]);
});
after(() => h.teardown());

const SPAWN = [3222, 3218, 0];
const COPY = [8260, 1630, 0];
const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const placed = (tile) => new h.core.Location(...tile);

/** The player's save as its file holds it. */
function saved(player) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec));
  return codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
}

function load(t, save) {
  const f = h.actor(t, { at: SPAWN, done: [] });
  save.applyToPlayer(f.player);
  return f.player;
}

function login(t, save) {
  const player = load(t, save);
  h.PM.emitPlayerLogin({ player, username: player.getUsername() });
  return player;
}

/** The save after a login on a world where nothing registers `key`, whose player ended up at `tile` (`change`d there). */
function elsewhere(t, save, key, tile, change = () => {}) {
  const { persistentAttributeKeys: keys, attributeDefaults: defaults } = require("../dist/game/entity/impl/player/persistence/PlayerSave").PlayerSave;
  const normal = defaults.get(key);
  assert.ok(keys.delete(key), `${key} is registered`);
  defaults.delete(key);
  try {
    const player = load(t, save);
    assert.equal(player.getAttribute(key), undefined);
    player.setLocation(placed(tile));
    change(player);
    return saved(player);
  } finally {
    keys.add(key);
    if (normal !== undefined) defaults.set(key, normal);
  }
}

function savedInside(t, key, value, tile, change = () => {}) {
  const { player } = h.actor(t, { at: tile, done: [] });
  player.setAttribute(key, value);
  change(player);
  return saved(player);
}

const MARKERS = [
  ["Kraken", "kraken:private-instance", true, COPY, [2280, 10016, 0]],
  ["King Black Dragon", "king-black-dragon:private-inside", true, COPY, [3067, 10254, 0]],
  ["Hueycoatl", "hueycoatl:inside-private", true, COPY, [1524, 3294, 0]],
  ["Elvarg", "elvarg:inside-lair", true, [2852, 9637, 0], [2845, 9636, 0]],
  ["Clan Wars", "clan-wars:in-match", true, COPY, null],
  ["a quest scene", "daddys-home:lecture-exit", [3240, 3395, 0], COPY, [3240, 3395, 0]],
  ["the Tempoross cove", "tempoross:inside", true, COPY, [3137, 2840, 0]],
  ["Dragon Slayer II's Karamja dungeon", "dragon-slayer-ii:karamja-instance-active", true, [2846, 9292, 0], [2942, 2892, 0]],
  ["Dragon Slayer II's Ungael laboratory", "dragon-slayer-ii:ungael-lab-active", true, COPY, [2247, 4078, 0]],
  ["Dragon Slayer II's Kourend crypt", "dragon-slayer-ii:kourend-crypt-active", true, [1503, 9931, 1], [1483, 3548, 0]],
  ["Dragon Slayer II's ship defence", "dragon-slayer-ii:assault-defense-active", true, COPY, [2640, 3697, 0]],
];

for (const [name, key, value, inside, out] of MARKERS) {
  test(`${name}: a login inside moves the player out, one from somewhere else does not`, (t) => {
    const save = savedInside(t, key, value, inside);
    const relogged = login(t, save);
    if (out) assert.deepEqual(at(relogged), out);
    else assert.ok(Math.abs(at(relogged)[0] - inside[0]) > 100);
    assert.ok(!relogged.getAttribute(key));

    const moved = login(t, elsewhere(t, save, key, SPAWN));
    assert.deepEqual(at(moved), SPAWN);
    assert.ok(!moved.getAttribute(key));
    moved.setLocation(placed(inside));
    const later = saved(moved);
    assert.ok(!later.attributes[key], "cleared for good");
    assert.ok(!later.attributePlaces?.[key]);
  });
}

test("no mark bound to a place moves a player who logs in somewhere else", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const keys = [...PlayerSave.placeBoundKeys];
  assert.ok(keys.length > 100, `${keys.length} marks`);
  const { player } = h.actor(t, { at: COPY, done: [] });
  for (const key of keys) player.setAttribute(key, key.endsWith("exit") || key.endsWith("return") ? [3300, 3300, 0] : true);
  const save = saved(player);
  assert.deepEqual(Object.keys(save.attributePlaces).sort(), [...keys].sort());
  save.setPosition(placed(SPAWN));
  const back = login(t, save);
  assert.deepEqual(at(back), SPAWN);
  assert.deepEqual(keys.filter((key) => back.getAttribute(key) && back.getAttribute(key) !== "waiting"), []);
});

test("a player who only took some steps on the other world is still moved out", (t) => {
  const key = "kraken:private-instance";
  const save = savedInside(t, key, true, COPY);
  const nearby = elsewhere(t, save, key, [COPY[0] + 5, COPY[1] - 9, 0]);
  assert.deepEqual(at(login(t, nearby)), [2280, 10016, 0]);
  // Another plane is another place, so not the Kraken's exit; no copy is there, so home.
  const home = GameConstants.DEFAULT_LOCATION;
  assert.deepEqual(at(login(t, elsewhere(t, save, key, [COPY[0], COPY[1], 1]))), [home.getX(), home.getY(), home.getZ()]);
});

test("several worlds without it in a row keep the place the mark was saved at", (t) => {
  const key = "hueycoatl:inside-private";
  const once = elsewhere(t, savedInside(t, key, true, COPY), key, SPAWN);
  assert.deepEqual(once.attributePlaces[key], COPY);
  const twice = elsewhere(t, once, key, [2960, 3380, 0]);
  assert.deepEqual(twice.attributePlaces[key], COPY);
  assert.deepEqual(at(login(t, twice)), [2960, 3380, 0]);
});

test("a save without a place moves the player as the content does", (t) => {
  const save = savedInside(t, "kraken:private-instance", true, COPY);
  delete save.attributePlaces;
  assert.deepEqual(at(login(t, save)), [2280, 10016, 0]);
});

test("Tempoross: a login somewhere else still takes the cove's fish, and only those", (t) => {
  const { LOBSTER } = h.core.ItemIdentifiers;
  const RAW_HARPOONFISH = 25564;
  const save = savedInside(t, "tempoross:inside", true, COPY, (player) => player.getInventory().adds(RAW_HARPOONFISH, 3));
  const player = login(t, elsewhere(t, save, "tempoross:inside", SPAWN, (away) => away.getInventory().adds(LOBSTER, 2)));
  assert.deepEqual(at(player), SPAWN);
  assert.deepEqual(player.getInventory().getValidItems().map((item) => item.getId()), [LOBSTER, LOBSTER]);
});

test("Trouble Brewing: a login somewhere else takes the game's own items and leaves the player's rum, a knife and logs", (t) => {
  const { KNIFE, LOGS } = h.core.ItemIdentifiers;
  const KEY = "trouble-brewing:in-game";
  const RUM = 8940;
  const { bark } = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").items();
  const save = savedInside(t, KEY, true, [3813, 3020, 0], (player) => { player.getInventory().adds(bark, 1); player.getInventory().adds(RUM, 1); });
  const player = login(t, elsewhere(t, save, KEY, SPAWN, (away) => { away.getInventory().adds(KNIFE, 1); away.getInventory().adds(LOGS, 1); }));
  assert.deepEqual(at(player), SPAWN);
  assert.deepEqual(player.getInventory().getValidItems().map((item) => item.getId()), [RUM, KNIFE, LOGS]);
});

test("Nightmare Zone: a dream's points are paid at a login somewhere else, once", (t) => {
  const Common = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
  const source = require("node:fs").readFileSync(require.resolve("../plugins/minigames/nightmarezone/Dream.NightmareZone"), "utf8");
  const keyOf = (name) => new RegExp(`${name} = "([^"]+)"`).exec(source)[1];
  const key = keyOf("IN_DREAM_ATTRIBUTE");
  const save = savedInside(t, key, true, COPY, (player) => player.setAttribute(keyOf("DREAM_POINTS_ATTRIBUTE"), 700));
  const player = login(t, elsewhere(t, save, key, SPAWN));
  assert.deepEqual(at(player), SPAWN);
  assert.equal(Common.points(player), 700);
  assert.equal(Common.points(login(t, saved(player))), 700);
});

test("the Theatre's Entry Mode reward waits for a player who logs in somewhere else", (t) => {
  const KEY = "tob:entry-treasure-ready";
  const Entry = require("../plugins/minigames/tob/Entry.TheatreOfBlood");
  const save = savedInside(t, KEY, true, COPY);
  const player = login(t, elsewhere(t, save, KEY, SPAWN));
  assert.deepEqual(at(player), SPAWN);
  const again = login(t, saved(player));
  assert.deepEqual(at(again), SPAWN, "an ordinary relog leaves them there too");
  t.after(() => Entry._test.RAIDS.delete(again));
  assert.equal(Entry._test.restoreCompletedRaid(again), true, "entering the Theatre brings the finished raid back");
  assert.equal(Entry.hasRaid(again), true);
});

test("Theatre of Blood: a member who logs in somewhere else is placed there, and the raid's lent items are taken back", (t) => {
  const KEY = "tob:logout";
  const save = savedInside(t, KEY, { raid: -1, fight: true, dead: false, mode: "normal" }, COPY, (inside) => inside.getInventory().adds(h.core.ItemIdentifiers.DAWNBRINGER, 1));
  const player = login(t, elsewhere(t, save, KEY, SPAWN, (away) => away.getInventory().adds(h.core.ItemIdentifiers.LOBSTER, 1)));
  assert.deepEqual(at(player), SPAWN);
  assert.equal(player.getInventory().getAmount(h.core.ItemIdentifiers.LOBSTER), 1);
  assert.equal(player.getInventory().getAmount(h.core.ItemIdentifiers.DAWNBRINGER), 0);
  assert.ok(!player.getAttribute(KEY));
});

test("Dragon Slayer II's vault scene: a login inside plays it again, one from somewhere else stays there", (t) => {
  const { QUEST_KEY, S } = require("../plugins/quests/Progress.DragonSlayerII");
  const KEY = "dragon-slayer-ii:vault-scene-active";
  const { player } = h.actor(t, { at: [1566, 5060, 0], done: [] });
  h.quest(QUEST_KEY).setStage(player, S.LEADERS);
  player.setAttribute("dragon-slayer-ii:lithkren-arrived", true);
  player.setAttribute(KEY, true);
  const save = saved(player);
  const relogged = login(t, save);
  assert.deepEqual(at(relogged), [1566, 5060, 0]);
  assert.ok(relogged.getAttribute(KEY));
  const moved = login(t, elsewhere(t, save, KEY, SPAWN));
  assert.deepEqual(at(moved), SPAWN);
  assert.ok(!moved.getAttribute(KEY));
});

test("Tutorial Island: a player who left it on another world finishes it where they are, with what they carry", (t) => {
  const T = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
  const { COINS, RUNE_SCIMITAR } = h.core.ItemIdentifiers;
  const save = savedInside(t, T.PROGRESS_ATTRIBUTE, T.STEP.GIELINOR_TALK, [3094, 3107, 0]);
  const tile = [2965, 3380, 0];
  const f = h.actor(t, { at: SPAWN, done: [] });
  elsewhere(t, save, T.PROGRESS_ATTRIBUTE, tile, (away) => { away.getInventory().adds(COINS, 5000); away.getInventory().adds(RUNE_SCIMITAR, 1); }).applyToPlayer(f.player);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  assert.deepEqual(at(f.player), tile);
  assert.equal(T.progress(f.player), T.STEP.COMPLETED);
  assert.equal(f.player.getInventory().getAmount(COINS), 5000);
  assert.equal(f.player.getInventory().getAmount(RUNE_SCIMITAR), 1);
});
