// Run after `yarn build`: node --test tests/bot-plan-run-setup.test.cjs
//
// The agent MCP's bot_plan op run with a saved plan (`id`) and a `setup`: the setup is applied to the named player before the
// plan runs on it. It used to be dropped without a word (a saved plan's deploy takes no setup), so a run on an existing player
// kept its old tile and items. For new bots a setup with a saved plan is refused: it belongs on the plan's rows.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const registerSdkTools = require("../plugins/agent/mcp/Sdk.AgentMcp");

function botPlanTool(core) {
  let handler = null;
  const z = new Proxy(() => z, { get: () => (..._args) => z }); // the schema builder is not under test
  const ctx = {
    z, player: z, find: () => null,
    tool: (name, _description, _schema, fn) => { if (name === "bot_plan") handler = fn; },
  };
  registerSdkTools(ctx, { emit: (name, event) => core.PluginManager.emitCustomEvent(name, event) });
  assert.ok(handler, "bot_plan is registered");
  return handler;
}

test("bot_plan run of a saved plan on a player applies the setup first", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const run = botPlanTool(s.core);
  const result = await run({ op: "run", id: "roam_solo", player: s.player.getUsername(), setup: { location: [3210, 3424, 0], inventory: ["Bronze axe"] } });
  assert.equal(s.player.getLocation().getX(), 3210, JSON.stringify(result));
  assert.equal(s.player.getLocation().getY(), 3424);
  assert.ok(s.player.getInventory().getItems().some((item) => item?.getId() > 0 && item.getDefinition().getName() === "Bronze axe"));
  assert.deepEqual(result.players, [s.player.getUsername()], "the plan runs on the player");
  assert.ok(result.setUp.length > 0, "the setup is reported");
});

test("bot_plan run of a saved plan with a setup and no player is refused, not dropped", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const run = botPlanTool(s.core);
  await assert.rejects(() => run({ op: "run", id: "roam_solo", count: 1, location: { x: 3222, y: 3218, z: 0 }, setup: { inventory: ["Bronze axe"] } }),
    /setup with a saved plan applies to players/);
});
