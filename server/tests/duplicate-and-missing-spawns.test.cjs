// Run after `yarn build`: node --test tests/duplicate-and-missing-spawns.test.cjs
// Snakes stood two to a tile in the desert crevice, the Wilderness Agility Course had two level 25 skeletons for
// its sixteen level 18 ones, and the Wilderness Slayer Cave and Grimstone lacked monsters (docs/npc-spawns.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");
const { Location } = require("../dist/game/model/Location");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const core = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();

const spawns = require("../data/definitions/npc-spawns.json");
const drops = require("../data/definitions/npc-drops.json");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  new NpcDefinitionLoader().load();
});

const within = (minX, minY, maxX, maxY, level = 0) => (s) =>
  s.level === level && s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY;
const inCourse = within(2985, 3930, 3010, 3965);
const inCave = within(3328, 10048, 3455, 10175);
const onGrimstone = within(2880, 4040, 2943, 4095);
const tiles = (rows) => rows.map((s) => `${s.x},${s.y}`).sort();

// id -> [hunt range, tiles]
const COURSE = {
  13495: [3, ["2993,3932", "3004,3960"]],
  13496: [3, ["2994,3946", "2995,3959", "3003,3951"]],
  13497: [3, ["2996,3958", "3006,3951"]],
  13498: [3, ["2994,3944", "2995,3961", "2996,3932"]],
  13499: [3, ["2995,3933", "3006,3959"]],
  13500: [5, ["2993,3955", "2997,3939"]],
  13501: [5, ["2990,3940", "2998,3952"]],
};

test("the crevice's snakes stand one to a tile, and no snake is left under the Wiki's name", () => {
  const snakes = spawns.filter((s) => s.id === 3544);
  assert.equal(snakes.length, 37);
  assert.equal(new Set(snakes.map((s) => `${s.x},${s.y},${s.level}`)).size, 37);
  assert.equal(snakes.filter((s) => s.y >= 9301 && s.y <= 9309).length, 14);
  assert.deepEqual([...new Set(snakes.map((s) => s.name))], [CacheDefinitions.getNpc(3544).name]);
});

test("the Wilderness Agility Course has its own skeletons, not the level 25 ones", () => {
  const skeletons = spawns.filter((s) => inCourse(s) && s.name === "Skeleton");
  assert.equal(skeletons.length, 16);
  for (const [id, [, expected]] of Object.entries(COURSE)) {
    assert.deepEqual(tiles(skeletons.filter((s) => s.id === Number(id))), expected, id);
    const definition = NpcDefinition.forId(Number(id));
    assert.deepEqual([definition.getCombatLevel(), definition.getHitpoints(), definition.getRespawn()], [18, 17, 14], id);
    assert.deepEqual(drops.npcs[id].tables, ["skeleton_wilderness_agility_course"]);
  }
});

test("the Wilderness Slayer Cave has all its ankous, hellhounds and ice giants, with their own ids", () => {
  for (const [name, ids, count, respawn] of [
    ["Ankou", [7864], 16, 49],
    ["Hellhound", [7877], 9, 49],
    ["Ice giant", [7878, 7879, 7880], 10, 29],
  ]) {
    const here = spawns.filter((s) => inCave(s) && s.name === name);
    assert.equal(here.length, count, name);
    assert.equal(new Set(tiles(here)).size, count, `${name}: one to a tile`);
    for (const { id } of here) {
      assert.ok(ids.includes(id), `${name} ${id}`);
      assert.equal(NpcDefinition.forId(id).getRespawn(), respawn, `${name} ${id}`);
    }
  }
});

test("Grimstone has its ten Wallasalki", () => {
  const here = spawns.filter((s) => onGrimstone(s) && s.name === "Wallasalki");
  assert.deepEqual(here.map((s) => s.id), Array(10).fill(5938));
  assert.equal(new Set(tiles(here)).size, 10);
});

test("every one of them stands on open ground, its whole footprint", () => {
  const rows = spawns.filter((s) => (inCourse(s) && COURSE[s.id])
    || (inCave(s) && ["Ankou", "Hellhound", "Ice giant"].includes(s.name))
    || (onGrimstone(s) && s.name === "Wallasalki"));
  assert.equal(rows.length, 16 + 16 + 9 + 10 + 10);
  for (const row of rows) {
    RegionManager.loadMapFiles(row.x, row.y);
    const size = NpcDefinition.forId(row.id).getSize();
    for (let dx = 0; dx < size; dx++) for (let dy = 0; dy < size; dy++) {
      const tile = new Location(row.x + dx, row.y + dy, row.level);
      assert.equal(RegionManager.blocked(tile, null), false, `${row.name} ${row.id} at ${row.x},${row.y}: ${tile.getX()},${tile.getY()}`);
    }
  }
});

let nextIndex = 1500;
/** Whether a fresh `id` on open ground turns on a combat level 126 player `distance` tiles east of it. */
function hunted(t, id, spawn, distance) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const tile = new Location(spawn.x + distance, spawn.y);
  const player = new Player(new PlayerSession(channel), tile);
  player.setIndex(nextIndex++); player.setRegistered(true); player.setNeedsPlacement(false);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.PRAYER, core.Skill.RANGED, core.Skill.MAGIC]) {
    player.getSkillManager().setMaxLevels(skill, 99, false);
  }
  const npc = core.NPC.create(id, new Location(spawn.x, spawn.y));
  npc.setIndex(nextIndex++); npc.setRegistered(true);
  player.getLocalNpcs().push(npc);
  t.after(() => {
    for (const mobile of [player, npc]) { mobile.setRegistered(false); core.TaskManager.cancelTasks(mobile.getIndex()); }
  });
  NpcAggression.process(player);
  return npc.getCombat().getTarget() === player;
}

test("the course's skeletons hunt a level 126 player as far as recorded", (t) => {
  const open = { x: 2994, y: 3955 };
  for (const [id, [range]] of Object.entries(COURSE)) {
    assert.equal(hunted(t, Number(id), open, range), true, `${id} at ${range} tiles`);
    assert.equal(hunted(t, Number(id), open, range + 1), false, `${id} a tile further`);
  }
});

test("Brimhaven Dungeon's fire giants, greater demons and baby green dragons stand once, on open floor", () => {
  const inDungeon = within(2560, 9408, 2751, 9599, 1);
  const upstairs = within(2560, 9408, 2751, 9599, 2);
  RegionManager.loadMapFiles(2628, 9543);
  RegionManager.loadMapFiles(2660, 9575);
  RegionManager.loadMapFiles(2630, 9490);
  assert.deepEqual(spawns.filter(inDungeon), [], "plane 1 is solid rock there");
  const rows = spawns.filter(upstairs);
  assert.equal(rows.length, 26);
  assert.deepEqual(rows.filter((s) => RegionManager.getClipping(s.x, s.y, s.level, null) !== 0), []);
});
