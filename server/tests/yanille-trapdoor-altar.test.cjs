// Run after `yarn build`: node --test tests/yanille-trapdoor-altar.test.cjs
//
// The Yanille Agility Dungeon's chaos altar opens a trapdoor under whoever prays at it, and the staircase out of the
// pit. Real Player, PlayerSession and ClientConnection, every plugin and the cache map; clicks are object_option
// packets. No client ran.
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
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const ALTAR = [412, [2571, 9499], [2572, 9499, 0]];
const PIT = [2588, 9573, 0];
const STAIRS = [23562, [2578, 9584], [2578, 9583, 0], [2567, 9524, 0]];
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [ALTAR[1], PIT, STAIRS[1], STAIRS[3]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("trapaltar" + next++);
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
test("praying at the altar drops the player into the pit, hurt for 1 to 15", async (t) => {
  for (const [roll, expected] of [[0, 1], [0.9999, 15]]) {
    const f = actor(t, ALTAR[2]);
    const skills = f.player.getSkillManager();
    skills.setMaxLevel(core.Skill.HITPOINTS, 50).setCurrentLevel(core.Skill.HITPOINTS, 50);
    skills.setMaxLevel(core.Skill.PRAYER, 40).setCurrentLevel(core.Skill.PRAYER, 10);
    const hits = [];
    const queue = f.player.getCombat().getHitQueue();
    const add = queue.addPendingDamage.bind(queue);
    t.mock.method(queue, "addPendingDamage", (list) => { hits.push(...list.map((hit) => hit.getDamage())); return add(list); });
    const random = t.mock.method(Math, "random", () => roll);
    await click(f, ALTAR[0], ALTAR[1]);
    random.mock.restore();
    assert.deepEqual(xyz(f.player), PIT);
    assert.deepEqual(hits, [expected]);
    assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 10, "no Prayer restored");
  }
});

test("the dead don't fall", async (t) => {
  const f = actor(t, ALTAR[2]);
  t.mock.method(f.player, "isDyingReturn", () => true);
  await click(f, ALTAR[0], ALTAR[1]);
  assert.deepEqual(xyz(f.player), ALTAR[2]);
});

test("the pit's staircase is reached from the landing and leads back up", async (t) => {
  const [id, tile, from, to] = STAIRS;
  const { canMove } = core.RegionManager;
  const seen = new Set([PIT.slice(0, 2).join()]);
  for (const at of seen) {
    const [a, b] = at.split(",").map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (canMove.call(core.RegionManager, a, b, a + dx, b + dy, 0, 1, 1, null)) seen.add([a + dx, b + dy].join());
  }
  assert.ok(seen.has(from.slice(0, 2).join()), "the staircase is reached from the landing");
  assert.equal(seen.has("2616,9571"), false, "the pile of rubble isn't");
  const f = actor(t, from);
  await click(f, id, tile);
  assert.deepEqual(xyz(f.player), to);
});
