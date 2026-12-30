// Run after `yarn build`: node --test tests/red-reef-stranded-boat.test.cjs
// Leaving your boat for the Zenith and then being taken away (a teleport, a death) must not strand the boat at sea.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const SEABED = [2846, 8941, 1], ASHORE = [3103, 3424, 0], PORT = "the_pandemonium";
let core;
const previousBots = process.env.DISABLE_PLAYER_BOTS;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [SEABED, ASHORE]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => {
  try { PM.emitServerShutdown({}); } finally {
    if (previousBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = previousBots;
  }
});

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };

/** A player who has sailed up to the Zenith in their own boat and boarded it. */
function onZenith(t, username) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(username);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...ASHORE));
  assert.equal(core.World.getPlayers().add(player), true);
  player.needsPlacement = false;
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().removes(player);
  });
  ticks(1);
  const Sailing = core.Sailing;
  Sailing.giveBoat(player, "skiff", PORT);
  assert.equal(Sailing.board(player, PORT), null);
  ticks(2);
  const StaticShips = require("../plugins/skills/sailing/StaticShips.Sailing");
  const ship = StaticShips.spawn("the_zenith", { owner: player, ownerOnly: true });
  player.zenith = ship;
  assert.equal(StaticShips.board(player, ship), null);
  return player;
}

test("a teleport from the Zenith sends the waiting boat back to port", (t) => {
  const player = onZenith(t, "reefteleport");
  const owned = () => core.Sailing.ownedOf(core.Sailing.instanceFor(player));
  assert.ok(core.Sailing.instanceFor(player), "the boat waits beside the Zenith");
  const boat = owned();
  PM.emitCustomEvent("sailing:static-ship-boarded", { player, ship: player.zenith });
  ticks(10);
  assert.ok(core.Sailing.instanceFor(player), "it stays while they are aboard the Zenith");
  player.moveTo(new core.Location(...ASHORE));
  ticks(10);
  assert.equal(core.Sailing.instanceFor(player), undefined);
  assert.deepEqual(boat.location, { kind: "docked", dock: PORT });
});

test("a dive to the seabed leaves the boat where it is", (t) => {
  const player = onZenith(t, "reefdiver");
  PM.emitCustomEvent("sailing:static-ship-boarded", { player, ship: player.zenith });
  player.moveTo(new core.Location(...SEABED));
  ticks(10);
  assert.ok(core.Sailing.instanceFor(player));
});
