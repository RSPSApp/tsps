"use strict";
// Long routes planned on the worker threads: the same answers as the bots' shared planning on the game thread, whose time they no longer
// take (live 2026-12-23: 120 bots shared 80 ms a tick, one core of the machine's sixteen).
process.env.TRAVEL_WORKER_DISABLED = "0"; // before the scenario helper, which turns them off
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");
const { stats } = require("../plugins/player-sdk/runtime/TravelWorkerPool.PlayerSdk");
const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");

test("a long route, one behind a requirement and one with no way are answered by a worker as the game thread answers them", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const here = (goal, reach) => Travel.drive(bot.sdk[Travel.PLANNING](...goal, { reach, slice: 2000 }));
  // Its map squares are handed to it as it asks, over a few turns of the event loop: a cold worker may not finish in one go.
  const worker = async (goal, reach) => { for (let i = 0; i < 20; i++) { const answer = await bot.sdk[Travel.WORKER_PLAN](...goal, { reach, far: true }); if (answer) return answer; } return null; };
  for (const [goal, reach] of [[[3253, 3420, 0], 2], [[2946, 3368, 0], 2], [[3208, 3220, 2], 1]]) {
    const mine = here(goal, reach), theirs = await worker(goal, reach);
    assert.equal(theirs?.result, "planned", `${goal}`);
    assert.equal(theirs.cost, mine.cost, `${goal}`);
    const end = (route) => route.legs.at(-1).tiles?.at(-1) ?? route.legs.at(-1).arrive;
    assert.ok(Math.max(Math.abs(end(theirs).x - goal[0]), Math.abs(end(theirs).y - goal[1])) <= reach && end(theirs).z === goal[2], JSON.stringify(end(theirs)));
  }
  assert.deepEqual(await worker([3097, 3192, 0], 3), { result: "no-route" }, JSON.stringify(stats));
  const guild = await worker([2936, 3280, 0], 1);
  assert.equal(guild?.result, "needs-requirements", JSON.stringify(stats));
  assert.ok(guild.needs.every((need) => need.unmet.length && need.menu), JSON.stringify(guild.needs));
  assert.ok(!process.getActiveResourcesInfo().includes("MessagePort"), "idle workers do not keep the process from ending");
});

test("a worker leaves out what the caller avoids, by one transport or a kind of them", async (t) => {
  const bot = await scenario(t, { at: [3029, 3217, 0] }); // Port Sarim; Karamja is a boat away
  const goal = [2954, 3146, 0];
  const ask = async (avoid) => { for (let i = 0; i < 20; i++) { const answer = await bot.sdk[Travel.WORKER_PLAN](...goal, { reach: 2, far: true, avoid }); if (answer) return answer; } return null; };
  const first = await ask([]);
  assert.ok(first, `answered: ${JSON.stringify(stats)}`);
  const kinds = (answer) => (answer.legs ?? []).filter((leg) => leg.kind === "transport").map((leg) => leg.transport.type);
  const without = await ask(["charter_ships"]);
  assert.ok(!kinds(without).includes("charter_ships"));
});

test("a worker's route through something put there since it was given the map is not taken", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { core } = bot.sdk;
  for (const [goal, far] of [[[3235, 3218, 0], false], [[3253, 3420, 0], true]]) {
    const worker = async () => { for (let i = 0; i < 20; i++) { const answer = await bot.sdk[Travel.WORKER_PLAN](...goal, { reach: 1, far }); if (answer) return answer; } return null; };
    const walk = (await worker())?.legs.find((leg) => leg.kind === "walk")?.tiles;
    assert.ok(walk?.length > 6, `${goal}: a route to begin with`);
    const { x, y, z } = walk[4];
    const rock = new core.GameObject(1, new core.Location(x, y, z), 10, 0, null);
    core.ObjectManager.register(rock, true);
    await bot.ticks(2);
    assert.ok(core.RegionManager.getClipping(x, y, z, null) & 0x100, "it stands in the way");
    const crosses = (route) => (route?.legs ?? []).some((leg) => (leg.tiles ?? []).some((tile) => tile.x === x && tile.y === y && tile.z === z));
    assert.equal(crosses(await bot.sdk[Travel.WORKER_PLAN](...goal, { reach: 1, far })), false, `${goal}: the worker's`);
    const planned = Travel.drive(bot.sdk[Travel.PLANNING](...goal, { reach: 1, slice: 2000 }));
    assert.equal(planned.result, "planned");
    assert.equal(crosses(planned), false, `${goal}: the game thread's`);
    core.ObjectManager.deregister(rock, true);
    await bot.ticks(2);
  }
});

test("a worker finds the way over a roof's ridge, where the map draws no floor", async (t) => {
  const bot = await scenario(t, { at: [3663, 3237, 3] }); // the Theatre of Blood's roof
  const goal = [3644, 3205, 0];
  let answer = null;
  for (let i = 0; i < 20 && !answer; i++) answer = await bot.sdk[Travel.WORKER_PLAN](...goal, { reach: 1, far: true });
  assert.equal(answer?.result, "planned", JSON.stringify([answer, stats]));
  assert.equal(answer.cost, Travel.drive(bot.sdk[Travel.PLANNING](...goal, { reach: 1, slice: 2000 })).cost);
});
