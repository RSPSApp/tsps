// Run after `yarn build`: node --test tests/forthos-temple-door-route.test.cjs
//
// travel_to's route table (plugins/agent/data/transports.json: Shortest Path plus scripts/shortest-path-corrections.json) crosses the
// west Temple Door for a player who has unlocked it (varbit 8397). The row's south side has to be the tile the door really leaves
// the player on, 1802,9957; one tile off and travel_to crosses the door, then reports "nothing happened after Open on Temple Door".
// The real table, the real door plugin and real clicks, one call each way.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
const travel = require("../plugins/agent/mcp/Travel.AgentMcp");

const NORTH = [1802, 9961, 0], SOUTH = [1802, 9954, 0];
const WEST_DOOR_VARBIT = 8397;

for (const [name, from, to] of [["north to south", NORTH, SOUTH], ["south to north", SOUTH, NORTH]]) {
  test(`the unlocked west Temple Door is crossed in one travel_to call, ${name}`, { timeout: 90000 }, async (t) => {
    const bot = await scenario(t, { at: from });
    const core = await boot();
    bot.player.setAttribute("forthos:west-door-unlocked", 1);
    bot.player.getPacketSender().sendVarbit(WEST_DOOR_VARBIT, 1); // as the login sends it
    let handler;
    const ctx = createContext(core, { registerTool() {} });
    ctx.tool = (_n, _d, _s, h) => handler = h;
    ctx.sleepTicks = (ticks) => bot.ticks(ticks);
    // The context's own settle waits on the clock; the world here moves only when the test steps it.
    ctx.settle = async (_name, maxTicks, target) => {
      for (let ticks = 1; ticks <= maxTicks; ticks++) {
        await bot.ticks(1);
        const here = bot.player.getLocation();
        if (target && here.getX() === target.x && here.getY() === target.y) return { result: "arrived", ticks, messages: [] };
      }
      return { result: target ? "stuck" : "idle", ticks: maxTicks, messages: [] };
    };
    travel(ctx, { areas: { get: () => null } });
    const result = await handler({ player: bot.player.getUsername(), x: to[0], y: to[1], z: to[2], exact: true, run: false, budgetTicks: 120, retryFailed: true, skipWalks: false });
    assert.equal(result.result, "arrived", JSON.stringify(result).slice(0, 400));
    assert.deepEqual([bot.player.getLocation().getX(), bot.player.getLocation().getY()], [to[0], to[1]]);
  });
}