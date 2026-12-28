// Run after `yarn build`: node --test tests/league-firsts-board.test.cjs
// The League Firsts boards in Lumbridge Castle open the firsts table (Wiki). Real engine, real Players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

let core, next = 9820;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.getCoreApi().ObjectDefinition.init();
  core.RegionManager.init();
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

test("reading the Lumbridge board opens the firsts table, for a league character too", (t) => {
  const player = character(t, 4);
  player.setLocation(new core.Location(3223, 3210, 0)); player.needsPlacement = false;
  const object = new core.GameObject(49995, new core.Location(3223, 3211, 0), 10, 0, null);
  PM.emitObjectInteraction({ player, object, objectId: 49995, location: object.getLocation(), clickType: 1, action: "Read", handled: false });
  assert.equal(player.getInterfaceId(), require("../plugins/modes/league/Common.LeagueMode").data.records.firsts.group);
});

test("each league's board, as placed, is read by a real click from the courtyard", async (t) => {
  const Common = require("../plugins/modes/league/Common.LeagueMode");
  const { _test } = require("../plugins/modes/league/Records.LeagueMode");
  core.RegionManager.loadMapFiles(3223, 3211);
  for (const [type, id, x, y] of [[2, 37482, 3225, 3212], [4, 49995, 3223, 3211], [5, 55874, 3223, 3211]]) {
    const mocked = t.mock.method(Common, "worldLeague", () => type);
    _test.placeBoard();
    const player = character(t, type);
    player.setLocation(new core.Location(3221, 3214, 0)); player.needsPlacement = false;
    const connection = new ClientConnection(player.getSession().getChannel());
    connection.player = player;
    await connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
    connection.processTurnPackets();
    for (let i = 0; i < 20; i++) {
      core.TaskManager.processWalkTo(player.getIndex());
      player.getMovementQueue().process();
      core.TaskManager.process();
    }
    assert.equal(player.getInterfaceId(), Common.data.records.firsts.group, `league ${type} from ${player.getLocation().getX()},${player.getLocation().getY()}`);
    mocked.mock.restore();
  }
});
