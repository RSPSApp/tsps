const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const HERMAN = 4291;

test("Swan Song: Herman is spoken to across his desk, from inside the house only", async (t) => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  const core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2354, 3683);
  PM.emitServerStartup({});
  t.after(() => PM.emitServerShutdown({}));
  const herman = [...core.World.getNpcs()].find((npc) => npc?.getId() === HERMAN) ?? PM.spawnNpc({ id: HERMAN, x: 2354, y: 3683, z: 0, wanderRadius: 0 });

  let index = 9600;
  const talkFrom = async (x, y) => {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    player.setIndex(index++);
    player.setUsername(`herman${index}`);
    player.setRegistered(true);
    player.setAttribute("bot-skip-persistence", true);
    player.setLocation(new core.Location(x, y, 0));
    player.needsPlacement = false;
    const connection = new ClientConnection(channel);
    connection.player = player;
    player.getSession().setPlayer(player);
    player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
    const option = herman.getCurrentDefinition(player).getActions().indexOf("Talk-to") + 1;
    await connection.dispatch([{ type: "npc_option", index: herman.getIndex(), clickType: option }]);
    for (let i = 0; i < 15 && !player.getDialogueManager().isActive(); i++) {
      core.TaskManager.processWalkTo(player.getIndex());
      player.getMovementQueue().process();
      core.TaskManager.process();
      connection.processTurnPackets();
    }
    const spoken = player.getDialogueManager().isActive();
    const at = [player.getLocation().getX(), player.getLocation().getY()];
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    return { spoken, at };
  };

  assert.deepEqual(await talkFrom(2354, 3681), { spoken: true, at: [2354, 3681] }, "across the desk");
  assert.deepEqual(await talkFrom(2352, 3679), { spoken: true, at: [2352, 3679] }, "from the doorway");
  assert.equal((await talkFrom(2354, 3684)).spoken, false, "not through the back wall");
});