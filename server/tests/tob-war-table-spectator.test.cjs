// Run after `yarn build`: node --test tests/tob-war-table-spectator.test.cjs
// A spectator in Verzik's vault can read the war table (33011): the room-built placement puts
// them on the vault's spectate tile inside the ring around the table, from where the real
// object_option click walks to the table and opens tob_infoboard (Wiki: War table).
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Shared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
const InfoBoard = require("../plugins/minigames/tob/InfoBoard.TheatreOfBlood");

// Assertions compare names, ids and booleans: printing a player or a raid that differs takes gigabytes.
let core, Raid, Parties, next = 8600;
const WAR_TABLE = { id: 33011, x: 3232, y: 4325 };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(WAR_TABLE.x, WAR_TABLE.y);
  PM.emitServerStartup({});
  Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
  Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
});
after(() => PM.emitServerShutdown({}));

function ticks(n) {
  for (let i = 0; i < n; i++) core.World.process();
}

/** A real Player in the World, its connection's clicks processed on its own turn. */
function actor(t, name) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", connected: true,
    isOpen() { return this.connected; },
    send() { return this.connected; },
    disconnect() { this.close(); },
    onData() {}, onError() {}, onClose() {},
    close() { this.connected = false; },
  };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  p.setUsername(name);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3237, 4307, 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  session.setTurnPacketProcessor(() => c.processTurnPackets());
  const seen = { interfaces: [], texts: new Map(), messages: [] };
  const sender = p.getPacketSender();
  const sendInterface = sender.sendInterface.bind(sender);
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendInterface", (id) => { seen.interfaces.push(id); return sendInterface(id); });
  t.mock.method(sender, "sendString", (text, uid) => { seen.texts.set(uid, text); return sendString(text, uid); });
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (line) => { seen.messages.push(line); return sendMessage(line); });
  t.after(() => {
    core.TaskManager.cancelTasks(p.getIndex());
    if (p.isRegistered()) core.World.getPlayers().removes(p);
  });
  ticks(1);
  p.needsPlacement = false;
  return { p, c, seen };
}

test("a vault spectator is placed inside the ring and their real click opens the war table's board", async (t) => {
  const raider = actor(t, "VaultRaider");
  const spectator = actor(t, "VaultSpectator");
  const party = Parties.create(raider.p);
  const raid = new Raid.Raid(party);
  t.after(() => raid.dispose());
  raid.enter(raider.p);
  raid.spectators.add(spectator.p);
  raid.area.enter(spectator.p);

  // Building the vault room fires tob:room-built, which places spectators on the room's tile.
  const room = raid.buildRoom("REWARDS");
  assert.equal(room.key, "REWARDS");
  const at = spectator.p.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [Shared.ROOMS.REWARDS.spectate.x, Shared.ROOMS.REWARDS.spectate.y, 0],
    "the spectator stands inside the ring around the war table");

  ticks(3);
  assert.deepEqual([spectator.p.getLocation().getX(), spectator.p.getLocation().getY()], [Shared.ROOMS.REWARDS.spectate.x, Shared.ROOMS.REWARDS.spectate.y]);
  spectator.seen.interfaces.length = 0;
  spectator.seen.messages.length = 0;
  const sent = spectator.c.dispatch([{ type: "object_option", id: WAR_TABLE.id, x: WAR_TABLE.x, y: WAR_TABLE.y, clickType: 1 }]);
  ticks(15);
  await sent;

  assert.equal(spectator.seen.messages.includes("I can't reach that!"), false, "the table is reachable from the spectate tile");
  assert.ok(spectator.seen.interfaces.includes(459), "tob_infoboard (459) opened for the spectator");
  assert.equal(spectator.seen.texts.get(InfoBoard.uid("playername0")), "VaultRaider");
});
