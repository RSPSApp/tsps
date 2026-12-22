// Run after `yarn build`: node --test tests/league-region-rules.test.cjs
// The leagues' region rules (Wiki): no Revenant Caves fee in Trailblazer Reloaded, Raging Echoes and Demonic Pacts;
// in Trailblazer Reloaded also no marks of grace over-level penalty and the Blast Furnace Ore seller disabled. Real
// engine: every plugin, real Players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9820;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("rules" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  if (type) { p.setProfile("league"); p.setAttribute("league:type", type); }
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
const asked = (name, payload) => { PM.emitCustomEvent(name, payload); return payload; };

test("the caves are free from Trailblazer Reloaded on, and only its own characters have the marks uncut", (t) => {
  const paid = [[null, 100_000, true], [1, 100_000, true], [2, 100_000, true], [3, 100_000, true]];
  for (const [type, fee, applies] of [...paid, [4, 0, false], [5, 0, true], [6, 0, true]]) {
    const player = character(t, type);
    assert.equal(asked("revenant-caves:fee", { player, fee: 100_000 }).fee, fee, `${type}`);
    assert.equal(asked("agility:mark-overlevel", { player, applies: true }).applies, applies, `${type}`);
  }
});

test("the Blast Furnace Ore seller does not open for a Trailblazer Reloaded character", (t) => {
  assert.equal(PM.emitCanShop(character(t, 4), 1260), false);
  assert.equal(PM.emitCanShop(character(t, null), 1260), null);
});
