"use strict";
// sdk.client.actions.openBank picks a bank as a player does, by what offers *Bank* (any loc, any NPC whatever its name), nearest first,
// the next when one cannot be reached, and a deposit box last when asked.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

// Their own ids and tiles (data/definitions/npc-spawns.json), spawned as the world spawns them.
for (const [name, id, at] of [["Arnold Lydspor", 4293, [2330, 3691, 0]], ["Jade", 2472, [2841, 3543, 0]]]) {
  test(`openBank: ${name} offers Bank and opens it, though the name is no "banker"`, async (t) => {
    const bot = await scenario(t, { at: [at[0] + 1, at[1] - 1, 0] });
    bot.sdk.client.read.getPlayer(); // the client's mirror starts at its first read: what follows is what it is sent
    const npc = bot.core.PluginManager.spawnNpc({ id, x: at[0], y: at[1], z: 0, wanderRadius: 0 }, "OpenBankTest");
    t.after(() => npc?.isRegistered?.() && bot.core.PluginManager.removeNpc(npc));
    const { result: run } = await bot.run(async (sdk) => {
      await sdk.client.actions.waitForTicks(2); // the NPC info packet puts it in view
      const seen = sdk.client.read.getNearbyNpcs().map((n) => n.name + ":" + (n.options ?? []).join("/"));
      const npc = sdk.client.read.findNearbyNpc(new RegExp(`^${name}$`, "i"), { option: "Bank" });
      const result = await sdk.client.actions.openBank();
      return { npc: npc?.name ?? null, seen, result, open: sdk.client.read.isBankOpen() };
    }, { maxTicks: 80 });
    assert.equal(run.npc, name, `${name} is in view with a Bank option: ${run.seen}`);
    assert.equal(run.result.success, true, run.result.message);
    assert.equal(run.result.kind, "bank");
    assert.equal(run.open, true);
  });
}

test("openBank: a booth still opens (Varrock west)", async (t) => {
  const bot = await scenario(t, { at: [3185, 3438, 0] });
  const { result: run } = await bot.run(async (sdk) => ({ result: await sdk.client.actions.openBank(), open: sdk.client.read.isBankOpen() }), { maxTicks: 60 });
  assert.equal(run.result.success, true, run.result.message);
  assert.equal(run.open, true);
});

test("openBank: the next booth when nobody works at the nearest (Lunar Isle, before Dream Mentor)", async (t) => {
  const bot = await scenario(t, { at: [2099, 3919, 0] });
  const { result: run } = await bot.run(async (sdk) => ({ result: await sdk.client.actions.openBank(), open: sdk.client.read.isBankOpen(),
    said: sdk.client.read.getChat({ limit: 5 }).map((m) => m.text) }), { maxTicks: 80 });
  assert.ok(run.said.includes("There doesn't seem to be anyone working at this booth."), "Jack's booth was tried: " + run.said);
  assert.equal(run.result.success, true, run.result.message);
  assert.equal(run.open, true);
});

test("openBank: with depositBox, a deposit box when no bank is near (Port Sarim)", async (t) => {
  const bot = await scenario(t, { at: [3045, 3236, 0] });
  const { result: run } = await bot.run(async (sdk) => ({
    plain: await sdk.client.actions.openBank({ timeoutTicks: 5 }),
    box: await sdk.client.actions.openBank({ depositBox: true }),
  }), { maxTicks: 80 });
  assert.equal(run.plain.success, false);
  assert.equal(run.plain.reason, "not_found");
  assert.equal(run.box.success, true, run.box.message);
  assert.equal(run.box.kind, "deposit_box");
});

// The order: nearest first, the next after "I can't reach that!", through a client view whose chat answers the first click.
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");
test("openBank: nearest first, then the next one when the first cannot be reached", async () => {
  let tick = 0, open = false;
  const chat = [];
  const clicks = [];
  const booth = { id: 10583, name: "Bank booth", x: 110, y: 100, z: 0, options: ["Bank", "Collect"], distance: 4 };
  const banker = { index: 9, name: "Emerald Benedict", x: 102, y: 100, z: 0, options: ["Talk-to", "Bank", "Collect"], distance: 2 };
  const read = {
    isBankOpen: () => open,
    getNearbyLocs: () => [booth],
    getNearbyNpcs: () => [banker],
    findNearbyLoc: () => null,
    getChat: ({ limit } = {}) => chat.slice(-(limit ?? chat.length)),
  };
  const write = {
    interactNpc: (index) => { clicks.push("npc " + index); chat.push({ serial: chat.length + 1, type: "game", text: "I can't reach that!" }); },
    interactLoc: (x, y, id) => { clicks.push("loc " + id); open = true; },
  };
  const actions = { waitForCondition: async (fn, max) => { for (let i = 0; i < max; i++) { tick++; const v = fn({ client: { read } }); if (v) return v; } throw new Error("timeout"); } };
  const result = await new PlayerActions({ client: { read, write, actions, queries: {} }, data: { cache: {} } }).openBank();
  assert.deepEqual(clicks, ["npc 9", "loc 10583"]);
  assert.equal(result.success, true);
  assert.equal(result.at.name, "Bank booth");
});
