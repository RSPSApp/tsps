// Run after `yarn build`: node --test tests/agent-mcp-wait-under-attack.test.cjs
//
// Being hit kept every wait going: the attacker the game remembers counted as the player's "combat", and the block
// animation each hit plays counted as "animating", so waits ran to their timeout while something attacked the player.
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
let next = 2500;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

function joined(x) {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("hit" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(x, 3218, 0));
  return player;
}

/** A player the MCP's waits act on and another beside them, in a world whose tick passes each time it is read. */
function setup() {
  const player = joined(3222);
  const other = joined(3223);
  const clock = { tick: 0, onTick() {} };
  let ticking = false;
  const world = Object.create(core.World, {
    getPlayerByName: { value: () => player },
    getProcessCycle: {
      value: () => {
        clock.tick++;
        if (!ticking) {
          ticking = true;
          clock.onTick();
          ticking = false;
        }
        return clock.tick;
      },
    },
  });
  const ctx = createContext({ ...core, World: world }, { registerTool() {} });
  ctx.status(player); // starts recording the player's animations
  const wait = (maxTicks) => ctx.settle(player.getUsername(), maxTicks);
  return { player, other, wait, clock };
}

const block = (player) => player.performAnimation(new core.Animation(player.getBlockAnim()));

test("a wait ends while something attacks a player who is not fighting back", async () => {
  const { player, other, wait, clock } = setup();
  clock.onTick = () => {
    player.getCombat().setUnderAttack(other);
    block(player);
  };
  const result = await wait(10);
  assert.equal(result.result, "idle");
  assert.deepEqual(result.busy, []);
});

test("a player's own fight still keeps a wait going", async () => {
  const { player, other, wait } = setup();
  player.getCombat().target = other;
  const result = await wait(5);
  assert.equal(result.result, "timeout");
  assert.deepEqual(result.busy, ["combat"]);
});

test("any other animation still counts as the player doing something", async () => {
  const { player, wait, clock } = setup();
  clock.onTick = () => player.performAnimation(new core.Animation(879)); // woodcutting
  const result = await wait(5);
  assert.equal(result.result, "timeout");
  assert.deepEqual(result.busy, ["animating"]);
});

test("the block animation counts as animating when nobody attacks (a failed pickpocket's stun)", async () => {
  const { player, wait, clock } = setup();
  clock.onTick = () => block(player);
  const result = await wait(5);
  assert.equal(result.result, "timeout");
  assert.deepEqual(result.busy, ["animating"]);
});

test("a hit that registers after the block (as melee plays it) still ends the wait", async () => {
  const { player, other, wait, clock } = setup();
  clock.onTick = () => {
    block(player);
    player.getCombat().setUnderAttack(other);
  };
  const result = await wait(10);
  assert.equal(result.result, "idle");
  assert.deepEqual(result.busy, []);
});
