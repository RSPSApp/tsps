// Run after `yarn build`: node --test tests/colony-jobs-swan-song.test.cjs
//
// The colony's press, firebox, five broken walls and quest fishing spot are the map's own multilocs, drawn from
// swansong_franklin (2099), swansong_wall_1-5 (2100-2104) and swansong_arnold (2105). Quest Helper reads the same varbits
// (SwanSong.java, FixWall.java, FishMonkfish.java). No recording has the jobs being done.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const FRANKLIN = 2099;
const WALLS = [2100, 2101, 2102, 2103, 2104];
const ARNOLD = 2105;
const [LOGS, TINDERBOX, HAMMER, IRON_BAR, NET, FRESH_MONKFISH] = [1511, 590, 2347, 2351, 303, 7942];
const PRESS = { id: 13701, x: 2341, y: 3675 };
const FIREBOX = { id: 13702, x: 2343, y: 3675 };
const HOLES = [[13612, 3682], [13613, 3681], [13614, 3683], [13699, 3685], [13700, 3684]];
const SPOT = { id: 13477, x: 2311, y: 3696 };

function mapObject(id, x, y) {
  const object = h.core.MapObjects.get(id, new h.core.Location(x, y, 0), null);
  assert.ok(object, `${id} at ${x},${y}`);
  return { object, objectId: id, location: { x, y, z: 0 } };
}

before(async () => {
  h.key = "swan_song";
  await h.setup([[2344, 3667], [2311, 3683]], { definitions: true });
});
after(h.teardown);

test("each object the jobs use is the map's own, on the varbit the quest sends", () => {
  const at = (x, y) => h.core.MapObjects.getObjectsAt(new h.core.Location(x, y, 0)).map((o) => o.getId());
  const varbit = (id) => h.core.CacheDefinitions.getObject(id).transformVarbit;
  for (const { id, x, y } of [PRESS, FIREBOX, SPOT]) assert.ok(at(x, y).includes(id), `${id} at ${x},${y}`);
  HOLES.forEach(([id, y], index) => {
    assert.ok(at(2311, y).includes(id), `${id} at 2311,${y}`);
    assert.equal(varbit(id), WALLS[index]);
  });
  assert.deepEqual([PRESS, FIREBOX, SPOT].map(({ id }) => varbit(id)), [FRANKLIN, FRANKLIN, ARNOLD]);
});

test("the jobs' varbits follow Franklin's walls and Arnold's fish", (t) => {
  const f = h.actor(t, {
    at: [2312, 3696, 0], stage: 65, done: [],
    attributes: { "quest.swan_song.franklin-met": 1, "quest.swan_song.arnold-met": 1 },
  });
  for (const [id, amount] of [[LOGS, 1], [TINDERBOX, 1], [HAMMER, 1], [IRON_BAR, 5], [NET, 1]]) f.player.getInventory().adds(id, amount);
  // Wiki (Fresh monkfish): catching one takes level 62 Fishing.
  f.player.getSkillManager().setMaxLevels(h.core.Skill.FISHING, 62);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.FISHING, 62, false);
  const sent = (varbit) => f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === varbit)?.args[1];
  const use = (itemId, { id, x, y }) => PluginManager.emitItemOnObject({
    player: f.player, itemId, ...mapObject(id, x, y), handled: false,
  });
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([sent(FRANKLIN), sent(ARNOLD)], [1, 1]);
  use(LOGS, FIREBOX);
  assert.equal(sent(FRANKLIN), 2);
  use(TINDERBOX, FIREBOX);
  assert.equal(sent(FRANKLIN), 3);
  const sheet = 7941;
  for (let i = 0; i < 5; i++) use(IRON_BAR, PRESS);
  assert.equal(f.player.getInventory().getAmount(sheet), 5);
  HOLES.forEach(([id, y], index) => {
    use(sheet, { id, x: 2311, y });
    assert.deepEqual(WALLS.map(sent), WALLS.map((_, other) => Number(other <= index)));
  });
  assert.equal(sent(FRANKLIN), 4);
  h.tick(f);
  const click = { player: f.player, ...mapObject(SPOT.id, SPOT.x, SPOT.y), clickType: 1, handled: false };
  PluginManager.emitObjectInteraction(click);
  assert.equal(click.handled, true);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0; // the first cast brings something
  h.ticks(f, 6);
  assert.equal(f.player.getInventory().getAmount(FRESH_MONKFISH), 1);
});

test("the colony range's own Cook option cooks the fresh monkfish", (t) => {
  const f = h.actor(t, { at: [2317, 3668, 0], stage: 65, done: [], attributes: { "quest.swan_song.arnold-met": 1 } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.COOKING, 99);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.COOKING, 99, false);
  f.player.getInventory().adds(FRESH_MONKFISH, 1);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.99;
  const definition = h.core.ObjectDefinition.forId(12611);
  PluginManager.emitObjectInteraction({ player: f.player, ...mapObject(12611, 2316, 3668), definition, clickType: 1, option: "Cook", handled: false });
  h.ticks(f, 8);
  assert.deepEqual([FRESH_MONKFISH, 7943].map((id) => f.player.getInventory().getAmount(id)), [0, 1]);
});
