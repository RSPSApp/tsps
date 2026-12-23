// Run after `yarn build`: node --test tests/sophanem-temple-ladder.test.cjs
//
// The ladder in the Temple of the Lesser Gods (20275 at 3315,2797) leads to the Sophanem bank once Contact! is done:
// rsprox.net recording 331 (rev 230, a normal world) lands on 2799,5160 at ticks 15010 and 15165, from 3315,2796. During
// the quest it leads to the cellar the quest uses (2765,5131, capture 106029). Real Player, PlayerSession and
// ClientConnection, every plugin, the cache map; the ladders are clicked with object_option packets. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const TEMPLE_LADDER = { id: 20275, at: [3315, 2797, 0] };
const BANK_LADDER = { id: 20277, at: [2799, 5159, 0] };
const TEMPLE = [3315, 2796, 0];
const BANK = [2799, 5160, 0];
const CELLAR = [2765, 5131, 0];
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [TEMPLE, BANK, CELLAR]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "contact");

function actor(t, start = TEMPLE) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("templeladder" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, messages };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const xyz = (player) => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
async function click(f, id, [x, y]) {
  ticks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  ticks(f, 10);
}

test("after Contact! the temple ladder leads to the bank, and the bank's ladder back up", async (t) => {
  const f = actor(t);
  quest().setStage(f.player, quest().completionValue);
  await click(f, TEMPLE_LADDER.id, TEMPLE_LADDER.at);
  assert.deepEqual(xyz(f.player), BANK);
  await click(f, BANK_LADDER.id, BANK_LADDER.at);
  const [x, y, z] = xyz(f.player);
  assert.equal(z, 0);
  assert.ok(Math.abs(x - TEMPLE_LADDER.at[0]) <= 1 && Math.abs(y - TEMPLE_LADDER.at[1]) <= 1, `beside the temple ladder, at ${x},${y}`);
});

test("during the quest, once Jex is told, it leads to the quest's cellar", async (t) => {
  const f = actor(t);
  quest().setStage(f.player, 40);
  await click(f, TEMPLE_LADDER.id, TEMPLE_LADDER.at);
  assert.deepEqual(xyz(f.player), CELLAR);
});

test("before Jex is told nobody goes down", async (t) => {
  const f = actor(t);
  await click(f, TEMPLE_LADDER.id, TEMPLE_LADDER.at);
  assert.deepEqual(xyz(f.player), TEMPLE);
});
