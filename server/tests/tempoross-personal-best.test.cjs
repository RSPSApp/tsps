// Run after `yarn build`: node --test tests/tempoross-personal-best.test.cjs
//
// The end-of-fight points line, as recorded: a new best "Points: <col=ef1020>2,250</col> (new personal best).", else
// "Points: <col=ef1020>2,015</col>. Personal best: 2,250." (rsprox_transcripts/241/911514.txt, and the rest of the
// normal-world Tempoross recordings). Real plugins, a real Player, Fight's own reward.
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const { test, before } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
const StatsBoard = require("../plugins/minigames/tempoross/StatsBoard.Tempoross");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  // Fight.reward now records the board's world fastest; keep it out of the real saves.
  StatsBoard._useFile(path.join(os.tmpdir(), `tempoross-stats-personal-best-${process.pid}.json`));
});

function finish(t, player, points, ticks = 200, line = "Points: ") {
  player.getPacketSender().sendVarbit(Shared.VARBIT.POINTS, points);
  const messages = [];
  t.mock.method(player, "sendMessage", (m) => messages.push(m));
  Fight.prototype.reward.call({}, player, ticks);
  t.mock.restoreAll();
  return messages.find((m) => m.startsWith(line));
}

test("a new best says '(new personal best)'; otherwise the best follows", (t) => {
  const player = new Player(new BotPlayerSession());
  player.setUsername("tempoross-pb");
  assert.equal(finish(t, player, 3190), "Points: <col=ef1020>3,190</col> (new personal best).");
  assert.equal(finish(t, player, 3000), "Points: <col=ef1020>3,000</col>. Personal best: 3,190.");
});

// The time line follows the player's "Enable precise timing" setting (varbit option_precise_timing), not the revision:
// rev 241 rsprox_transcripts/241/911544.txt (varbit 1 at login) "Subdued in <col=ef1020>5:52.20</col> (new personal
// best)." at tick 719, then "6:20.40</col>. Personal best: 5:52.20." at tick 1518; 241/911514.txt (never set) "6:07"
// at tick 738, then "6:13</col>. Personal best: 6:07." at tick 1492. Trip ticks come from each recording's precise
// times (departure + 68 ticks to the first surface, constant across 911544 and 242/911784).
function setPrecise(player, on) {
  player.getPacketSender().sendVarbit(Shared.core().CacheDefinitions.getVarbitId("option_precise_timing"), on ? 1 : 0);
}

test("precise timing on: m:ss.cc; a first or faster time is a new personal best, a slower one shows the best", (t) => {
  const player = new Player(new BotPlayerSession());
  player.setUsername("tempoross-time");
  setPrecise(player, true);
  assert.equal(finish(t, player, 100, 655, "Subdued in"), "Subdued in <col=ef1020>6:33.00</col> (new personal best).", "the first");
  assert.equal(finish(t, player, 100, 587, "Subdued in"), "Subdued in <col=ef1020>5:52.20</col> (new personal best).", "faster");
  assert.equal(finish(t, player, 100, 634, "Subdued in"), "Subdued in <col=ef1020>6:20.40</col>. Personal best: 5:52.20.", "slower");
});

// Off rounds to the second: 241/911538.txt's 606-tick trip (363.6 s) shows "6:04" at tick 2247, and 241/911548.txt's
// 633-tick one (379.8 s) "6:20" at tick 3126.
test("precise timing off: m:ss rounded to the second, for the time and the best", (t) => {
  const player = new Player(new BotPlayerSession());
  player.setUsername("tempoross-time-off");
  setPrecise(player, false);
  assert.equal(finish(t, player, 100, 612, "Subdued in"), "Subdued in <col=ef1020>6:07</col> (new personal best).", "the first");
  assert.equal(finish(t, player, 100, 622, "Subdued in"), "Subdued in <col=ef1020>6:13</col>. Personal best: 6:07.", "slower");
  assert.equal(finish(t, player, 100, 606, "Subdued in"), "Subdued in <col=ef1020>6:04</col> (new personal best).", "faster, rounded up");
  assert.equal(finish(t, player, 100, 633, "Subdued in"), "Subdued in <col=ef1020>6:20</col>. Personal best: 6:04.", "rounded up");
});
