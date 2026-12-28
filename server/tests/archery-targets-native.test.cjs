// Run after `yarn build`: node --test tests/archery-targets-native.test.cjs
// Real Target locs, ClientConnection object_option packets and the loaded ArcheryCompetition plugin.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Session = require("../plugins/minigames/archerycompetition/Session.ArcheryCompetition");

const TARGET = 11663;
const SHOOTING_TILE = [2681, 3426, 0];
let core, nextIndex = 9960;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...SHOOTING_TILE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`archtarget${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.getSkillManager().setMaxLevel(core.Skill.RANGED, 60).setCurrentLevel(core.Skill.RANGED, 60);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [];
  const packetSender = player.getPacketSender();
  t.mock.method(packetSender, "sendMessage", (text) => { messages.push(String(text)); return packetSender; });
  t.mock.method(packetSender, "sendTypedMessage", (_type, text) => { messages.push(String(text)); return packetSender; });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages };
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}

async function fire(f, object) {
  await f.connection.dispatch([{ type: "object_option", id: TARGET,
    x: object.getLocation().getX(), y: object.getLocation().getY(), action: "Fire-at" }]);
  tick(f, 25);
}

function targetAt(x, y) {
  const object = core.MapObjects.get(TARGET, new core.Location(x, y, 0), null);
  assert.ok(object, `stock target ${TARGET} at ${x},${y}`);
  return object;
}

const PEN_TILE = [2672, 3420, 0];
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

function startRound(f) {
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 200), false);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(841, 1));
  assert.equal(Session.startRound(f.player), true);
  // The player wields the judge's arrows, as in 1003245 tick 155.
  f.player.getInventory().delete(new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 10));
  f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 10));
}

const worn = (f) => f.player.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT]?.getAmount?.() ?? 0;

test("a native Fire-at click outside a round answers in place", async (t) => {
  const f = actor(t, [2673, 3426, 0]); // 1003245 tick 42
  const before = where(f);
  await fire(f, targetAt(2679, 3426));
  assert.ok(f.messages.includes("Maybe you should ask before using those."), `messages=${JSON.stringify(f.messages)}`);
  assert.deepEqual(where(f), before, "the click doesn't walk toward the target");
});

test("in a round, Fire-at from behind the hay bales shoots where the player stands (the report: it ran up to the target)", async (t) => {
  const f = actor(t, PEN_TILE);
  const strings = {};
  const sender = f.player.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, id, ...rest) => { strings[id] = text; return sendString(text, id, ...rest); });
  startRound(f);
  await fire(f, targetAt(2679, 3426));
  assert.deepEqual(where(f), PEN_TILE.slice(0, 2), "no step toward the target (1003245 ticks 157-197)");
  assert.equal(worn(f), 9, "one worn arrow used");
  assert.ok(f.messages.includes("You carefully aim at the target..."));
  assert.equal(Session.sessionOf(f.player).shots, 1, "the result landed");
  assert.ok(["Missed!", "Hit Black!", "Hit Blue!", "Hit Red!", "Hit Yellow!", "Bulls-Eye!"].includes(strings[(325 << 16) | 123]),
    `the Target View caption: ${strings[(325 << 16) | 123]}`);
  assert.equal(sender.getVarp?.(156) ?? 2, 2, "targetcount");
});

test("in a round, Fire-at from beside the targets is refused: behind the hay bales", async (t) => {
  const f = actor(t, [2681, 3429, 0]);
  startRound(f);
  await fire(f, targetAt(2679, 3428));
  assert.ok(f.messages.includes("You should probably be behind the hay bales."), `messages=${JSON.stringify(f.messages)}`);
  assert.equal(worn(f), 10, "nothing shot");
});

test("a target out of sight from the pen is walked to, as live (1003245 ticks 204-213)", async (t) => {
  const f = actor(t, PEN_TILE);
  startRound(f);
  await fire(f, targetAt(2682, 3425));
  assert.deepEqual(where(f), [2681, 3429], "the same tile live stopped on");
  assert.ok(f.messages.includes("I can't reach that!"), `messages=${JSON.stringify(f.messages)}`);
  assert.equal(worn(f), 10, "nothing shot");
});
