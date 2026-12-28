// Run after `yarn build`: node --test tests/agent-mcp-scene-held.test.cjs
//
// A scripted scene's pauses (nothing moving, no dialogue open) read as idle, so waits ended in the middle of a scene.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");

let core;
let next = 2480;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

/** A real player the MCP's waits act on, in a world whose tick passes each time it is read. */
function setup() {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("held" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  const clock = { tick: 0, onTick() {} };
  const world = Object.create(core.World, {
    getPlayerByName: { value: () => player },
    getProcessCycle: { value: () => { clock.onTick(++clock.tick); return clock.tick; } },
  });
  const ctx = createContext({ ...core, World: world }, { registerTool() {} });
  const wait = (maxTicks) => ctx.settle(player.getUsername(), maxTicks);
  return { player, wait, clock };
}

test("a wait does not end while the game holds the player in place", async () => {
  const { player, wait } = setup();
  player.getMovementQueue().setBlockMovement(true);
  const result = await wait(5);
  assert.equal(result.result, "timeout");
  assert.deepEqual(result.busy, ["held"]);
});

test("a wait ends once the hold is let go", async () => {
  const { player, wait, clock } = setup();
  player.getMovementQueue().setBlockMovement(true);
  let released = false;
  clock.onTick = (tick) => {
    if (released || tick < 8) return;
    released = true;
    player.getMovementQueue().setBlockMovement(false);
  };
  const result = await wait(20);
  assert.equal(released, true);
  assert.equal(result.result, "idle");
  assert.deepEqual(result.busy, []);
});

// Some screens and prompts leave the client's busy varbit set after they close, so it says nothing about a hold.
test("the client's busy varbit alone does not keep a wait going", async () => {
  const { player, wait } = setup();
  player.getPacketSender().sendVarbit(12393, 1);
  const result = await wait(5);
  assert.equal(result.result, "idle");
  assert.deepEqual(result.busy, []);
});
