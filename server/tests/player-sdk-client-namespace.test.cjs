"use strict";
// The charter's access split: a script's sdk is `sdk.client` + `sdk.data` (+ `sdk.llm` when granted); never `sdk.plan` or `sdk.admin`.
// sdk.client.<group> is the same object as the old sdk.<group> (an alias that stays until the call sites have moved).
// Run: node --test tests/player-sdk-client-namespace.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerSDK } = require("../plugins/player-sdk/Sdk.PlayerSdk");

test("sdk.client holds the four groups, and the old paths are the same objects", () => {
  const sdk = Object.create(PlayerSDK.prototype);
  Object.defineProperty(sdk, "allowAnyPlayer", { value: true });
  assert.deepEqual(Object.keys(sdk.client).sort(), ["actions", "queries", "read", "write"]);
  for (const group of ["read", "queries", "write", "actions"]) assert.equal(sdk.client[group], sdk[group], group);
  assert.ok(Object.isFrozen(sdk.client));
});

test("a script runs on sdk.client and sdk.data, and the old paths still answer", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => ({
    groups: Object.keys(sdk.client).sort(),
    same: sdk.client.read.getPlayer === undefined || typeof sdk.client.read.getPlayer === "function",
    data: Object.keys(sdk.data).filter((key) => ["cache", "db", "server"].includes(key)).sort(),
    own: typeof sdk.client.read.client,
    old: typeof sdk.read.getPlayer,
  }), { maxTicks: 5 });
  assert.deepEqual(result.groups, ["actions", "queries", "read", "write"]);
  assert.deepEqual(result.data, ["cache", "db", "server"]);
  assert.equal(result.own, "function");
  assert.equal(result.old, "function");
});
