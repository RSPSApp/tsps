// Run after `yarn build`: node --test tests/league-globetrotter-alternates.test.cjs
// Globetrotter's table (Wiki) lists a second landing for three spells: Seers' Village, the Grand Exchange and Yanille.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("the pendant's spell list offers each spell's other landing", () => {
  const { spellBooks } = require("../plugins/modes/leaguerelics/Globetrotter.LeagueRelics");
  const standard = spellBooks({}).get("Standard");
  for (const [label, x, y] of [["Seers' Village", 2725, 3485], ["Grand Exchange", 3165, 3479], ["Yanille", 2584, 3097]]) {
    const entry = standard.find((spell) => spell.label === label);
    assert.ok(entry, label);
    assert.deepEqual([entry.location.getX(), entry.location.getY()], [x, y]);
  }
});
