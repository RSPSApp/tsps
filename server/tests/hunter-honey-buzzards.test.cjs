// Run after yarn build: node --test tests/hunter-honey-buzzards.test.cjs
// The Birds and the Wasps: Bea's farm's buzzards are multinpcs (16878, 16880) whose Honey Buzzard forms (16879,
// 16881) only a player far enough into the quest sees. A bird snare catches the form its owner sees, with the Wiki's
// levels, XP and drops, and the capture's "You've caught a honey buzzard." (local 1002658 tick 1281).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const C = require("../plugins/skills/hunter/Context.Hunter");
const { H } = C;
const Traps = require("../plugins/skills/hunter/Traps.Hunter");
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  H.data = require("../plugins/skills/hunter/Data.Hunter").build(core);
  H.core = core;
});

const npc = (id, shown) => ({ getId: () => id, getContentId: () => shown });

test("the farm's buzzards are bird-snare creatures with the Wiki's levels, XP and drops", () => {
  const honey = H.data.creatures.find((c) => c.npc === 16879);
  const black = H.data.creatures.find((c) => c.npc === 16881);
  assert.deepEqual([honey.trap, honey.level, honey.xp], ["bird", 1, 34]);
  assert.deepEqual([black.trap, black.level, black.xp], ["bird", 17, 87.4]);
  assert.deepEqual(honey.loot, [[core.ItemIdentifiers.BONES, 1], [core.ItemIdentifiers.BROWN_FEATHER, 8, 15]], "no meat (Wiki)");
  assert.deepEqual(black.loot, [[core.ItemIdentifiers.BONES, 1], [core.ItemIdentifiers.BLACK_FEATHER, 10, 24]]);
  // The full snares, with Check and Reset (hunting_ojibway_trap_full_honey_buzzard / _black_honey_buzzard).
  assert.deepEqual([honey.caught, black.caught], [63336, 63338]);
});

test("a snare finds the form its owner sees, and none while the buzzard is hidden from them", () => {
  assert.equal(Traps.creatureFor(npc(16878, 16879), {}).npc, 16879);
  assert.equal(Traps.creatureFor(npc(16880, 16881), {}).npc, 16881);
  assert.equal(Traps.creatureFor(npc(16878, 16878), {}), undefined, "before baw 35 the spawn has no form");
  const plain = H.data.creatures.find((c) => c.trap === "bird");
  assert.equal(Traps.creatureFor(npc(plain.npc, plain.npc), {}).npc, plain.npc, "an ordinary bird by its own id");
});

test("a caught honey buzzard's dismantle lines are live's (1281)", () => {
  const creature = H.data.creatures.find((c) => c.npc === 16879);
  assert.deepEqual(Traps.dismantleLines({ state: "caught", creature, kind: "bird" }), ["You dismantle the trap.", "You've caught a honey buzzard."]);
  const black = H.data.creatures.find((c) => c.npc === 16881);
  assert.deepEqual(Traps.dismantleLines({ state: "caught", creature: black, kind: "bird" }), ["You dismantle the trap.", "You've caught a black honey buzzard."], "2008");
});
