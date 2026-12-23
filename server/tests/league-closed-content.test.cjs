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

test("Trailblazer refuses Mahogany Homes and Trailblazer Reloaded the PvP Arena (Wiki)", (t) => {
  const closed = (type, minigame) => asked("minigame:closed", { player: character(t, type), minigame, closed: false }).closed;
  assert.deepEqual([2, 4, null].map((type) => closed(type, "pvp-arena")), [false, true, false]);
  assert.deepEqual([2, 4, null].map((type) => closed(type, "mahogany-homes")), [true, false, false]);
});

test("Trailblazer Reloaded's Emir's Arena offers no Challenge or Load-outs", (t) => {
  const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
  WORLD_ZONE_BOUNDARIES.duel.push({ inside: () => true });
  t.after(() => WORLD_ZONE_BOUNDARIES.duel.pop());
  for (const [type, offered] of [[4, false], [2, true]]) {
    const p = character(t, type);
    p.setLocation(new core.Location(3367, 3265, 0));
    const options = [];
    t.mock.method(p.getPacketSender(), "sendPlayerOption", function (slot, text) { if (text) options.push(text); return this; });
    require("../plugins/minigames/DuelArena.plugin")._test.updateMenu({ player: p });
    assert.equal(options.includes("Challenge"), offered, `league ${type}: ${options}`);
  }
});
