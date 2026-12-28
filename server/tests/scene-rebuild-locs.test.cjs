// Run after `yarn build`: node --test tests/scene-rebuild-locs.test.cjs
// Where a rebuilt scene's locs go in the tick. The gateway ends a tick at the NPC sync, so locs sent after it show a
// tick late: live has them on the teleport tick (the Whisperer's realm changes, docs/whisperer.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.getCoreApi().RegionManager.init();
});

test("a rebuild's locs go out before the NPC sync, and after it only at login", (t) => {
  const core = PluginManager.getCoreApi();
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  player.setUsername("rebuild-locs");
  player.setIndex(1);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  session.setPlayer(player);
  let order = [];
  t.mock.method(session, "sendClientPacket", (frame) => { order.push(frame); return true; });
  t.mock.method(ObjectManager, "onRegionChange", () => order.push("locs"));

  session.flush(1);
  assert.equal(order.at(-1), "locs", "login: the gateway builds its scene from the player sync");
  order = [];
  player.setLocation(new core.Location(2400, 6369, 0));
  session.flush(2);
  assert.equal(order.filter((sent) => sent === "locs").length, 1);
  assert.equal(order.length - 1 - order.indexOf("locs"), 1, "only the NPC sync follows");
});
