// Run after `yarn build`: node --test tests/poison-waste-tar.test.cjs
//
// The sticky tar of the Poison Waste Dungeon, on the recorded runs' own tiles: rsprox.net 1694 (revision 226, normal world
// 367) and rsprox.com 2325d95e5ef64b31aebeca3c6ba4ca78 (revision 243, normal world 394). Real client packets, World ticks,
// the cache's map and every plugin.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const TAR = "<col=ef1020>You accidentally step in some sticky tar!</col>";
const LADDER = 49701;
/** The setting "Ctrl+click to invert run mode"; 3 is Always. */
const RUN_INVERT_MODE_VARBIT = 13132;
let core, nextName = 1;
before(async () => { core = await boot(); });

function visitor(t, [x, y], { running = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(x, y, 1));
  core.RegionManager.loadMapFiles(x, y);
  player.setUsername(`tar${nextName++}`);
  player.setAttribute("bot-skip-persistence", true);
  // Two runs start on the gas jet at 1506,4263: a burst there (19) must not kill a level 10 visitor mid-run.
  player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, 99, true);
  assert.ok(core.World.getPlayers().add(player));
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  player.setRunning(running);
  for (let i = 0; i < 4 && player.isNeedsPlacement(); i++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  const messages = [], sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return sendMessage(text, ...rest); };
  /** A click on `to` (or on the object `id` there), then a line per tick: where the player is, whether run is on, and "tar" on the message's tick. */
  const go = async ([toX, toY], ticks, { ctrl = false, id = null } = {}) => {
    const modifierFlags = ctrl ? 1 : 0;
    await connection.dispatch([id === null ? { type: "move", worldX: toX, worldY: toY, modifierFlags }
      : { type: "object_option", id, x: toX, y: toY, clickType: 1, modifierFlags }]);
    return Array.from({ length: ticks }, () => {
      const said = messages.length;
      core.World.process();
      const at = player.getLocation();
      const tar = messages.slice(said).filter((text) => text === TAR).length;
      return `${at.getX()},${at.getY()} ${player.isRunningReturn() ? "run" : "walk"}${" tar".repeat(tar)}`;
    });
  };
  return { player, messages, go };
}

test("running into a pool of tar: the message and run off a tick later, walking from there on (1694, ticks 3989-3995)", async (t) => {
  const p = visitor(t, [1506, 4263]);
  assert.deepEqual(await p.go([1496, 4263], 7), ["1504,4263 run", "1502,4263 run", "1500,4263 run", "1499,4263 walk tar",
    "1498,4263 walk", "1497,4263 walk", "1496,4263 walk"]);
});

test("running across one tile of it is enough, and so is ending the run's step on one (1694, tick 4050; 2325d95e, tick 5923)", async (t) => {
  const across = visitor(t, [1487, 4293]);
  assert.deepEqual(await across.go([1487, 4299], 4), ["1487,4295 run", "1487,4297 run", "1487,4298 walk tar", "1487,4299 walk"]);
  const onto = visitor(t, [1487, 4292]);
  assert.deepEqual(await onto.go([1487, 4299], 5), ["1487,4294 run", "1487,4296 run", "1487,4297 walk tar", "1487,4298 walk", "1487,4299 walk"]);
});

test("run can go on again, and the next tar takes it off again; somebody else beside keeps running", async (t) => {
  const p = visitor(t, [1487, 4294]), other = visitor(t, [1485, 4298]);
  assert.deepEqual(await p.go([1487, 4296], 3), ["1487,4296 run", "1487,4296 walk tar", "1487,4296 walk"]);
  assert.equal(other.player.isRunningReturn(), true);
  assert.deepEqual(other.messages.filter((text) => text === TAR), []);
  p.player.setRunning(true);
  assert.deepEqual(await p.go([1487, 4292], 3), ["1487,4294 run", "1487,4292 run", "1487,4292 run"], "away from it");
  assert.deepEqual(await p.go([1487, 4296], 3), ["1487,4294 run", "1487,4296 run", "1487,4296 walk tar"]);
});

test("a Ctrl-click's run ends in the tar as well, on a walk click and on the way to an object", async (t) => {
  const p = visitor(t, [1506, 4263], { running: false });
  p.player.getPacketSender().sendVarbit(RUN_INVERT_MODE_VARBIT, 3);
  assert.deepEqual(await p.go([1496, 4263], 7, { ctrl: true }), ["1504,4263 walk", "1502,4263 walk", "1500,4263 walk", "1499,4263 walk tar",
    "1498,4263 walk", "1497,4263 walk", "1496,4263 walk"]);
  const toLadder = visitor(t, [1487, 4299], { running: false });
  toLadder.player.getPacketSender().sendVarbit(RUN_INVERT_MODE_VARBIT, 3);
  assert.deepEqual(await toLadder.go([1486, 4282], 5, { ctrl: true, id: LADDER }), ["1487,4297 walk", "1487,4295 walk", "1487,4294 walk tar", "1487,4293 walk", "1487,4292 walk"]);
});

test("walking through it, a pool's thin edge and a loose puddle do nothing (1694, ticks 3993 and 4044; 2325d95e, ticks 5826 and 5916)", async (t) => {
  for (const [from, to, running] of [[[1503, 4263], [1496, 4263], false], [[1504, 4263], [1502, 4264], true], [[1494, 4291], [1490, 4291], true]]) {
    const p = visitor(t, from, { running });
    const seen = await p.go(to, 8);
    assert.equal(seen.at(-1), `${to} ${running ? "run" : "walk"}`, `${from}`);
    assert.deepEqual(p.messages.filter((text) => text === TAR), [], `${from}`);
  }
});
