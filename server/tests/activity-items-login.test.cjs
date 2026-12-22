// Run after `npx tsc --build`: node --test tests/activity-items-login.test.cjs
//
// A player saved inside an activity that is over by the next login (the server stopped) comes back outside it: the
// activity's own items are gone and the player's own stay. Real plugins, cache, Player, PlayerSave and its file format.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SWORD = 1319; // Rune 2h sword, the player's own

before(() => h.setup([[3773, 3005], [3812, 2954], [3812, 3027], [3816, 3808], [2870, 3540], [4142, 4850]]));
after(() => h.teardown());

const rows = (container) => container.getItems().filter((item) => item.getId() > 0).map((item) => `${item.getId()}x${item.getAmount()}`);
const carried = (f) => rows(f.player.getInventory());
const worn = (f) => rows(f.player.getEquipment());
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const give = (f, items) => { for (const [id, amount] of items) f.player.getInventory().adds(id, amount); };

function actor(t, tile) {
  const f = h.actor(t, { at: tile, done: [] });
  h.tick(f);
  return f;
}

/** The player's save, read back from its file format by a new login. */
function relogin(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const save = codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
  const next = h.actor(t, { at: [3222, 3218, 0], done: [] });
  save.applyToPlayer(next.player);
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  h.ticks(next, 3);
  return next;
}

test("Trouble Brewing: back in the lobby without the game's items", (t) => {
  const f = actor(t, [3812, 3020, 0]);
  const Common = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");
  const { startNew, items } = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing");
  const { takeTool } = require("../plugins/minigames/troublebrewing/Stations.TroubleBrewing");
  startNew({ red: [], blue: [f.player] });
  h.ticks(f, 2);
  takeTool({ player: f.player, location: new h.core.Location(3816, 2954, 0) });
  give(f, [[items().redFlowers, 3], [SWORD, 1]]);
  assert.equal(carried(f).length, 11, "the tools, the flowers and the sword");

  const next = relogin(t, f);
  assert.deepEqual(at(next), Common.LOBBY_RETURN);
  assert.deepEqual(carried(next), [`${SWORD}x1`]);
});

test("Trouble Brewing: a save from inside the walls without the note is a game's too", (t) => {
  const f = actor(t, [3812, 3020, 0]);
  const Common = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");
  const { startNew, items } = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing");
  startNew({ red: [], blue: [f.player] });
  h.ticks(f, 2);
  give(f, [[items().redFlowers, 3], [SWORD, 1]]);
  f.player.setAttribute(Common.IN_GAME_ATTRIBUTE, null);

  const next = relogin(t, f);
  assert.deepEqual(at(next), Common.LOBBY_RETURN);
  assert.deepEqual(carried(next), [`${SWORD}x1`]);
});

test("Trouble Brewing: beside the arena without a game, nothing is taken and nobody is moved", (t) => {
  // All are walked to from the lobby, inside the arena's bounds: the two shores and the strip south of the waiting rooms,
  // up to the last tile before the walls.
  for (const tile of [[3773, 3005, 0], [3775, 2990, 0], [3840, 2995, 0], [3820, 3009, 0], [3800, 3008, 0]]) {
    const f = actor(t, tile);
    give(f, [[1925, 1], [1511, 2], [946, 1], [590, 1], [1351, 1], [1923, 1]]); // Bucket, logs, knife, tinderbox, axe, bowl
    const own = carried(f);
    const next = relogin(t, f);
    assert.deepEqual(at(next), tile);
    assert.deepEqual(carried(next), own);
  }
});

test("Volcanic Mine: back at the entrance without the vessel, rocks and fragments", (t) => {
  const f = actor(t, [3816, 3808, 0]);
  const { data } = require("../plugins/minigames/volcanicmine/Common.VolcanicMine");
  require("../plugins/minigames/volcanicmine/Game.VolcanicMine").joinable().join(f.player);
  h.ticks(f, 2);
  give(f, [[data.items.rock, 2], [data.items.fragments.coal, 5], [SWORD, 1]]);
  assert.equal(carried(f).length, 5, "the vessel, the rocks, the fragments and the sword");

  const next = relogin(t, f);
  assert.deepEqual(at(next), data.tiles.out);
  assert.deepEqual(carried(next), [`${SWORD}x1`]);
});

test("Warriors' Guild: kegs being balanced are off the head", (t) => {
  const f = actor(t, [2870, 3540, 1]);
  give(f, [[SWORD, 1]]);
  require("../plugins/areas/warriors-guild/Kegs.WarriorsGuild")._test.pickUpKeg({ player: f.player, objectId: 15669 });
  h.ticks(f, 3);
  assert.deepEqual(worn(f), [`${h.core.ItemIdentifiers.ONE_BARREL}x1`]);

  const next = relogin(t, f);
  assert.deepEqual(worn(next), []);
  assert.deepEqual(carried(next), [`${SWORD}x1`]);
});

test("While Guthix Sleeps: Surok's lit explosive stays in his room", (t) => {
  const LIT_EXPLOSIVE = 29573;
  const LADDER = 53370;
  const f = actor(t, [4142, 4854, 1]);
  h.quest("while_guthix_sleeps").setStage(f.player, 600);
  h.PM.emitCustomEvent("ladders:climb", { player: f.player, objectId: LADDER });
  h.tick(f);
  assert.equal(at(f)[2], 2, "in the room");
  give(f, [[LIT_EXPLOSIVE, 1], [SWORD, 1]]);

  const next = relogin(t, f);
  assert.deepEqual(at(next), [4142, 4854, 1]);
  assert.deepEqual(carried(next), [`${SWORD}x1`]);
});
