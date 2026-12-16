// Run after `yarn build`: node --test tests/bot-turn-input.test.cjs
//
// A server bot's client input (BotPlayerSession, NetworkBuilder.attachBotInput): clicks the
// player SDK queues for a bot wait for its turn, like a client's, and run at the start of it.
// World.process gives the bot that turn on the next tick even when bot processing is staggered
// (World.shouldProcessBotPlayerThisTick: hasPendingTurnInput).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { World } = require("../dist/game/World");

// Lumbridge, the open ground east of the castle.
const AT = { x: 3222, y: 3218 };

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  RegionManager.init();
  RegionManager.loadMapFiles(AT.x, AT.y);
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 1;
function bot() {
  const p = new Player(new BotPlayerSession(), new core.Location(AT.x, AT.y, 0));
  p.setUsername(`TurnInput${nextIndex++}`);
  p.setPlayerBot(true);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  for (let tick = 0; tick < 4 && p.isNeedsPlacement(); tick++) core.World.process();
  p.needsPlacement = false;
  p.setRegistered(true);
  return p;
}

function cleanup(p) {
  TaskManager.cancelTasks(p.getIndex());
  if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p);
}

const tile = (p) => [p.getLocation().getX(), p.getLocation().getY()];
// Injected input is decoded and queued asynchronously, as a client frame is.
const settle = () => new Promise((resolve) => setImmediate(resolve));
const walk = (x, y) => ({ type: "move", worldX: x, worldY: y, modifierFlags: 0 });

test("a bot's queued click waits for its turn, then runs at the start of the next tick", async () => {
  const p = bot();
  try {
    assert.equal(core.attachBotInput(p), true, "a server bot takes client input");
    assert.equal(p.getSession().hasPendingTurnInput(), false);
    const start = tile(p);
    assert.equal(core.dispatchClientMessages(p, [walk(AT.x + 5, AT.y)]), true);
    await settle();
    // Queued: nothing has happened yet, and the session says it has input for its turn.
    assert.equal(p.getSession().hasPendingTurnInput(), true);
    assert.deepEqual(tile(p), start);
    assert.equal(p.getMovementQueue().hasPendingWork?.() === true, false, "no path before its turn");
    core.World.process();
    assert.equal(p.getSession().hasPendingTurnInput(), false, "the turn took the input");
    assert.notDeepEqual(tile(p), start, "the walk click ran in that turn: the bot stepped east");
    assert.ok(tile(p)[0] > start[0]);
  } finally {
    cleanup(p);
  }
});

test("pending input gives a staggered bot its turn on the next tick", async () => {
  const p = bot();
  const stride = World.resolveBotProcessStride;
  // Every bot is staggered to one turn in 1000 ticks: only pending work gives it a turn.
  World.resolveBotProcessStride = () => 1000;
  try {
    core.attachBotInput(p);
    const start = tile(p);
    core.World.process();
    core.World.process();
    assert.deepEqual(tile(p), start, "idle and staggered: no turn, nothing changes");
    core.dispatchClientMessages(p, [walk(AT.x, AT.y + 4)]);
    await settle();
    core.World.process();
    assert.ok(tile(p)[1] > start[1], "the queued click ran on the very next tick");
  } finally {
    World.resolveBotProcessStride = stride;
    cleanup(p);
  }
});

test("dispatchClientMessagesNow acts inside the caller's tick, without waiting for the turn", () => {
  const p = bot();
  try {
    core.attachBotInput(p);
    assert.equal(core.dispatchClientMessagesNow(p, [walk(AT.x + 3, AT.y + 3)]), true);
    assert.equal(p.getSession().hasPendingTurnInput(), false, "nothing is left for the turn");
    assert.equal(p.getMovementQueue().hasPendingWork?.(), true, "the path is set now");
  } finally {
    cleanup(p);
  }
});
