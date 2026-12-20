"use strict";
// sdk.client.queries.canReachObject / canReachEntity: the route finder's view of the bot is a stand-in (its client-shown tile and map layer,
// never the server player). Both threw "player.getPacketSender is not a function" reading the client view again from that stand-in
// (seen over the agent MCP, 2026-12-18), so any script asking either question failed.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("canReachObject answers for an object in view, and no for one behind walls", async (t) => {
  const bot = await scenario(t, { at: [3010, 3245, 0] });
  const me = bot.sdk.client.read.self();
  // Port Sarim's range (indoors, door shut) from the street: no; the street's own door, which it stands by: yes.
  const range = bot.sdk.data.cache.objectSites({ name: /^range$/i, near: { x: 3019, y: 3237, z: 0 }, radius: 1 })[0];
  assert.ok(range, "the range is on the map");
  assert.equal(bot.sdk.client.queries.canReachObject(me, { id: range.id, x: range.x, y: range.y, z: range.z }), false);
  const door = bot.sdk.client.read.getNearbyLocs({ radius: 10 }).find((l) => /^door$/i.test(l.name));
  assert.ok(door, "a door is in view");
  assert.equal(typeof bot.sdk.client.queries.canReachObject(me, { id: door.id, x: door.x, y: door.y, z: door.z }), "boolean");
});

test("canReachEntity answers for an NPC in view (one two tiles away in the open: yes)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  bot.sdk.client.read.getPlayer(); // the client's mirror starts here: the NPC below is in what it is sent
  const spawned = bot.core.PluginManager.spawnNpc({ id: 3106, x: 3224, y: 3218, z: 0, wanderRadius: 0 }, "ReachChecksTest");
  t.after(() => spawned?.isRegistered?.() && bot.core.PluginManager.removeNpc(spawned));
  const run = await bot.run(async (sdk) => {
    await sdk.client.actions.waitForTicks(2);
    const me = sdk.client.read.self();
    const npc = sdk.client.read.npcsNear(me, 15)[0]; // a handle, as the queries take
    return { seen: !!npc, reach: npc ? sdk.client.queries.canReachEntity(me, npc) : null };
  }, { maxTicks: 10 });
  assert.equal(run.error ?? null, null, run.why);
  assert.ok(run.result.seen, "an NPC is in view at Lumbridge ");
  assert.equal(run.result.reach, true, "two tiles away in the open courtyard");
});
