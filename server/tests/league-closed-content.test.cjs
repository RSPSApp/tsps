// Run after `yarn build`: node --test tests/league-closed-content.test.cjs
// What Trailblazer and Trailblazer Reloaded do not offer (Wiki). Real engine, real Players.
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

test("only the leagues that lack a game refuse it", (t) => {
  const closed = (type, minigame) => asked("minigame:closed", { player: character(t, type), minigame, closed: false }).closed;
  assert.deepEqual([2, 4, 5, null].map((type) => closed(type, "last-man-standing")), [true, true, false, false]);
  assert.deepEqual([2, 4].map((type) => closed(type, "pvp-arena")), [false, true]);
  assert.deepEqual([2, 4].map((type) => closed(type, "mahogany-homes")), [true, false]);
  const arena = asked("bounty-hunter:can-enter", { player: character(t, 2), allowed: true, reason: null });
  assert.equal(arena.allowed, false);
});
