// Run after `yarn build`: node --test tests/wgs-raging-echoes-access.test.cjs
// Raging Echoes reaches the Guthixian temple's tormented demons without While Guthix Sleeps: only a sapphire
// lantern is needed (Wiki, Raging Echoes League), and the temple teleport works too. Real plugins and Player.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

let core;
let index = 7800;
const leagues = new WeakMap();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  PM.createApi("WgsAccessTest").onCustomEvent("league:profile", (request) => { request.league = leagues.get(request.player) ?? request.league; });
});
after(() => PM.emitServerShutdown({}));

function player(t, name, league, x, y, z = 0) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setLocation(new core.Location(x, y, z));
  p.needsPlacement = false;
  leagues.set(p, league);
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); });
  return p;
}
const at = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
const stage = (p) => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "while_guthix_sleeps").getStage(p);

for (const [league, open] of [[5, true], [null, false]]) test(`league ${league}: the temple and the chasm are ${open ? "open" : "shut"} without the quest`, (t) => {
  const temple = player(t, `wgstemple${league}`, league, 4061, 4466);
  const varbits = new Map();
  const sender = temple.getPacketSender(), send = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => (varbits.set(id, value), send(id, value));
  PM.emitPlayerLogin({ player: temple, username: temple.getUsername(), isNewAccount: false, profile: "league" });
  assert.equal(varbits.get(10815), open ? 0 : 1, "the huge door");
  assert.deepEqual(at(temple), open ? [4061, 4466, 0] : [3229, 9527, 2], "a login inside the temple");

  const arriving = player(t, `wgsscroll${league}`, league, 3229, 9527, 2);
  PM.emitCustomEvent("wgs:enter-chasm", { player: arriving, tile: new core.Location(4063, 4557, 0) });
  assert.deepEqual(at(arriving), open ? [4063, 4557, 0] : [3229, 9527, 2], "the temple teleport's arrival");

  // The light creatures offer the way down (light-creature-travel.test.cjs plays the whole trip).
  const journey = { player: player(t, `wgsclimb${league}`, league, 3229, 9527, 2), menu: false, into: false, refusal: null };
  PM.emitCustomEvent("tears-of-guthix:journey", journey);
  assert.equal(journey.menu, open, "the light creature offers to take them into the chasm");
  assert.equal(stage(journey.player), 0, "the quest is not started by it");
});
