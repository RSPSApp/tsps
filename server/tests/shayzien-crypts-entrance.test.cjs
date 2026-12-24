// Run after `yarn build`: node --test tests/shayzien-crypts-entrance.test.cjs
//
// The Shayzien Crypts are open to everyone (Wiki, Shayzien Crypts, revision 15419251). Dragon Slayer II answered every
// click on the Crypt Entrance (32403 at 1483,3548) and refused outside Camorra's step, and the ladder out (32401 at
// 1483,9950,3) had no code. Real Player, PlayerSession and ClientConnection, every plugin, the cache map; the entrance
// and ladders are clicked with object_option packets. No client ran.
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
const { TASKS_ATTRIBUTE } = require("../plugins/achievements/diaries/Progress.AchievementDiaries");

const ENTRANCE = { id: 32403, at: [1483, 3548, 0] };
const EXIT = { id: 32401, at: [1483, 9950, 3] };
const OUTSIDE = [1483, 3549, 0];
const INSIDE = [1483, 9951, 3];
const KEYS = 8;
const ZOMBIE = 8067;
const TASK = "kill-a-zombie-in-the-shayzien-crypts";
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [OUTSIDE, INSIDE, [1540, 9960]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "dragon_slayer_ii");

function actor(t, start = OUTSIDE) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("crypts" + next++);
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
/** The piece in Camorra's tomb: DragonSlayerII.Quest.js, KEY_PARTS[3]. */
const KEY_PIECE = 22091;
/** Dragon Slayer II at the step that needs the quest's own copy of the crypt. */
function onCamorrasStep(player) {
  quest().setStage(player, KEYS);
  player.setAttribute("dragon-slayer-ii:kourend-crypt-ready", true);
}

for (const [who, prepare] of [
  ["a player who never started Dragon Slayer II", () => {}],
  ["a player on the quest before Camorra's clues", (p) => quest().setStage(p, KEYS)],
  ["a player who has Camorra's key piece, before the four are forged", (p) => { onCamorrasStep(p); p.getInventory().adds(KEY_PIECE, 1); }],
  ["a player who completed the quest", (p) => quest().setStage(p, quest().completionValue)],
]) {
  test(`${who} goes in to the real crypt and back out`, async (t) => {
    const f = actor(t);
    prepare(f.player);
    await click(f, ENTRANCE.id, ENTRANCE.at);
    assert.deepEqual(xyz(f.player), INSIDE);
    assert.equal(f.player.getPrivateArea(), null, "the real crypt, not a copy");
    assert.ok(!f.messages.some((line) => /Camorra/.test(line)), "no refusal");
    await click(f, EXIT.id, EXIT.at);
    assert.deepEqual(xyz(f.player), OUTSIDE);
  });
}

test("a zombie killed inside counts for the Hard Kourend & Kebos Diary", async (t) => {
  const f = actor(t);
  await click(f, ENTRANCE.id, ENTRANCE.at);
  assert.deepEqual(xyz(f.player), INSIDE);
  const done = () => new Set(f.player.getAttribute(TASKS_ATTRIBUTE)?.kourend ?? []).has(TASK);
  const zombie = PM.spawnNpc({ id: ZOMBIE, x: INSIDE[0], y: INSIDE[1] + 2, z: INSIDE[2] });
  assert.equal(done(), false);
  PM.emitNpcDeath({ npc: zombie, npcId: ZOMBIE, killer: f.player });
  assert.equal(done(), true);
  core.World.getRemoveNPCQueue().push(zombie);
});

// Every climb inside: the end above [id, tile, a tile to click from] and the end below.
const CLIMBS = [
  { top: [32399, [1483, 9933, 3], [1483, 9934, 3]], bottom: [32400, [1483, 9933, 2]] },
  { top: [32397, [1524, 9967, 3], [1524, 9966, 3]], bottom: [32398, [1524, 9967, 2]] },
  { top: [32395, [1479, 9950, 2], [1479, 9951, 2]], bottom: [32396, [1479, 9950, 1]] },
  { top: [32395, [1528, 9950, 2], [1528, 9949, 2]], bottom: [32396, [1528, 9950, 1]] },
  { top: [32394, [1503, 9927, 3], [1503, 9929, 3]], bottom: [32393, [1503, 9925, 2]] },
  { top: [32394, [1496, 9978, 2], [1498, 9978, 2]], bottom: [32393, [1494, 9978, 1]] },
  { top: [32394, [1510, 9978, 2], [1509, 9978, 2]], bottom: [32393, [1510, 9978, 1]] },
];
for (const { top: [downId, topAt, from], bottom: [upId, bottomAt] } of CLIMBS) {
  test(`inside, ${downId} at ${topAt} goes down a floor and ${upId} back up from where it lands`, async (t) => {
    const f = actor(t, from);
    const beside = (at) => {
      const [x, y, z] = xyz(f.player);
      assert.equal(z, at[2], `floor, at ${x},${y},${z}`);
      assert.ok(Math.abs(x - at[0]) <= 5 && Math.abs(y - at[1]) <= 5, `beside the other end, at ${x},${y},${z}`);
    };
    await click(f, downId, topAt);
    beside(bottomAt);
    await click(f, upId, bottomAt);
    beside(topAt);
  });
}

// The copy had its own landings, on the ladders' and staircases' own tiles: from the top of a staircase the only way on
// was down again. Each climb now lands where the real crypt's does, on a tile the player can walk on from.
test("in the quest's copy every ladder and staircase lands where the real crypts' does, both ways", async (t) => {
  const real = actor(t);
  const inCopy = actor(t);
  onCamorrasStep(inCopy.player);
  await click(inCopy, ENTRANCE.id, ENTRANCE.at);
  const area = inCopy.player.getPrivateArea();
  assert.ok(area, "in the quest's copy");
  const [dx, dy] = [area.getBaseX() - 1472, area.getBaseY() - 9920];
  const fromCopy = ([x, y, z]) => [x - dx, y - dy, z];
  /** How many tiles the player can walk to, up to `limit`. */
  const reach = (player, limit = 30) => {
    const [x, y, z] = xyz(player);
    const seen = new Set([`${x},${y}`]);
    for (const tile of seen) {
      if (seen.size >= limit) break;
      const [a, b] = tile.split(",").map(Number);
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (core.RegionManager.canMove(a, b, a + i, b + j, z, 1, 1, player.getPrivateArea())) seen.add(`${a + i},${b + j}`);
      }
    }
    return seen.size;
  };
  for (const { top: [downId, topAt, from], bottom: [upId, bottomAt] } of CLIMBS) {
    real.player.moveTo(new core.Location(...from));
    inCopy.player.moveTo(new core.Location(from[0] + dx, from[1] + dy, from[2]));
    for (const [id, at] of [[downId, topAt], [upId, bottomAt]]) {
      const floor = at[2];
      await click(real, id, at);
      await click(inCopy, id, [at[0] + dx, at[1] + dy]);
      assert.notEqual(xyz(inCopy.player)[2], floor, `${id} at ${at} leads to another floor`);
      assert.deepEqual(fromCopy(xyz(inCopy.player)), xyz(real.player), `${id} at ${at}`);
      assert.equal(reach(inCopy.player), reach(real.player), `${id} at ${at}: the way on`);
    }
  }
  assert.equal(inCopy.player.getPrivateArea(), area, "still in the same copy");
});
test("on Camorra's step the entrance still leads to the quest's copy, and its ladder leads out", async (t) => {
  const f = actor(t);
  onCamorrasStep(f.player);
  await click(f, ENTRANCE.id, ENTRANCE.at);
  const area = f.player.getPrivateArea();
  assert.ok(area, "in the quest's copy");
  const copy = [area.getBaseX() + INSIDE[0] - 1472, area.getBaseY() + INSIDE[1] - 9920, INSIDE[2]];
  f.player.moveTo(new core.Location(...copy));
  await click(f, EXIT.id, [copy[0], copy[1] - 1]);
  assert.deepEqual(xyz(f.player), OUTSIDE);
  assert.equal(f.player.getPrivateArea(), null);
  assert.equal(area.isDestroyed(), true, "the copy goes with the climb");
  assert.equal(quest().getStage(f.player), KEYS, "the quest stays where it was");
  await click(f, ENTRANCE.id, ENTRANCE.at);
  assert.ok(f.player.getPrivateArea(), "and the way back in leads to a fresh copy");
});
