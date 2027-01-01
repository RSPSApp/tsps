// Run after `yarn build`: node --test tests/agility-shortcuts-travel.test.cjs
// A bot's walkTo and the agent MCP's travel_to over the five short crossings, both ways. A hop of two tiles counts as
// taken only on the exact tile the travel table names (plugins/agent/data/transports.json), so the table has to end
// where the crossing does.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const skills = { agility: 99, hitpoints: 99 };
// Each walk, the loc it crosses and the most ticks it may take.
const WALKS = [
  ["the Varrock fence, north", 2618, [3308, 3488], [3308, 3496], 20],
  ["the Varrock fence, north from further off", 2618, [3303, 3486], [3306, 3501], 23],
  ["the Varrock fence, north from beside it", 2618, [3308, 3491], [3308, 3496], 20],
  ["the Varrock fence, south", 2618, [3308, 3496], [3308, 3488], 20],
  ["the Grand Exchange tunnel, east", 16529, [3134, 3516], [3144, 3513], 20],
  ["the Grand Exchange tunnel, west", 16530, [3144, 3513], [3134, 3516], 20],
  ["the Falador tunnel, north", 16527, [2948, 3307], [2948, 3316], 20],
  ["the Falador tunnel, south", 16528, [2948, 3316], [2948, 3307], 20],
  ["the Edgeville pipe, east", 16511, [3147, 9906], [3157, 9906], 25],
  ["the Edgeville pipe, west", 16511, [3157, 9906], [3147, 9906], 25],
  ["the Taverley pipe, east", 16509, [2884, 9798], [2894, 9799], 25],
  ["the Taverley pipe, west", 16509, [2894, 9799], [2884, 9798], 25],
];

for (const [name, id, from, [x, y], limit] of WALKS) {
  test(`walkTo takes ${name}`, async (t) => {
    const bot = await scenario(t, { at: from, skills, seed: 1 });
    const { result, why } = await bot.run(async (sdk) => {
      const start = sdk.client.read.tick();
      const walked = await sdk.client.actions.walkTo(x, y, 0, { z: 0, timeoutTicks: 150 });
      return { walked, ticks: sdk.client.read.tick() - start };
    }, { maxTicks: 200 });
    assert.ok(result, why);
    const { walked, ticks } = result;
    const seen = JSON.stringify(walked);
    assert.equal(walked.success, true, seen);
    const crossings = walked.legs.filter((leg) => leg.transport);
    assert.equal(crossings.length, 1, seen);
    assert.equal(crossings[0].failed, undefined, seen);
    assert.ok(ticks <= limit, `${ticks} ticks`);
  });

  test(`travel_to takes ${name}`, async (t) => {
    const { core, player, username } = await scenario(t, { at: from, skills, seed: 1 });
    const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
    const ctx = createContext(core, { registerTool() {} });
    let travel, used = 0;
    ctx.tool = (_name, _description, _schema, handler) => { travel = handler; };
    ctx.sleepTicks = async (ticks) => {
      for (let i = 0; i < ticks; i++) {
        await new Promise((resolve) => setImmediate(resolve));
        core.World.process();
        used++;
      }
    };
    // The context's own, over this clock.
    ctx.settle = async (_name, maxTicks, target) => {
      let idle = 0, last = "";
      for (let ticks = 1; ticks <= maxTicks; ticks++) {
        await ctx.sleepTicks(1);
        const at = ctx.tile(player.getLocation());
        if (at.x === target.x && at.y === target.y) return { result: "arrived", ticks, ...at, messages: [] };
        idle = `${at.x},${at.y}` === last ? idle + 1 : 0;
        last = `${at.x},${at.y}`;
        if (idle >= 4) return { result: "stuck", ticks, ...at, messages: [] };
      }
      return { result: "timeout", ticks: maxTicks, ...ctx.tile(player.getLocation()), messages: [] };
    };
    require("../plugins/agent/mcp/Travel.AgentMcp")(ctx, { areas: { get: () => null } });
    const report = await travel({ player: username, x, y, z: 0, exact: true, run: true, budgetTicks: 100, retryFailed: true, skipWalks: false });
    const seen = JSON.stringify(report);
    assert.equal(report.result, "arrived", seen);
    assert.deepEqual(report.legs.map((leg) => [leg.clicked?.id, leg.result, leg.note ?? null]), [[id, "arrived", null]], seen);
    assert.ok(used <= limit + 3, `${used} ticks`);
  });
}
