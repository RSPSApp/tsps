// Run after `yarn build`: node --test tests/construction-gold-sink.test.cjs
// The Gold sink (Wiki: Gold sink): a kitchen sink-space piece at Construction 47 for 11,144 experience
// and ten condensed gold, and Trailblazer Reloaded's "Build a Gold Sink" task on building it.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

let core, Data;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Data = require("../plugins/skills/construction/Data.Construction");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("the Gold sink is a sink-space piece: level 47, 11,144 experience, ten condensed gold", () => {
  const sink = Data.BUILDABLE_BY_KEY.get("GOLD_SINK");
  assert.ok(sink, "built");
  assert.equal(sink.level, 47);
  assert.equal(sink.experience, 11144);
  const gold = sink.materials.find((material) => material.itemId === core.ItemIdentifiers.CONDENSED_GOLD);
  assert.equal(gold?.amount, 10);
  assert.equal(Data.HOTSPOT_BY_KEY.get("SINK").buildables.includes("GOLD_SINK"), true);
  assert.equal(sink.name.toLowerCase(), "gold sink");
});
