"use strict";
// The charter's access split: a script's sdk is `sdk.client` + `sdk.data` (+ `sdk.llm` when granted); never `sdk.plan` or `sdk.admin`.
// There are no top-level aliases: sdk.read, sdk.queries, sdk.write and sdk.actions do not exist (a script says sdk.client.<group>).
// Run: node --test tests/player-sdk-client-namespace.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");

test("sdk.client holds the four groups, and there are no top-level aliases", () => {
  const sdk = Object.create(PlayerSDK.prototype);
  Object.defineProperty(sdk, "allowAnyPlayer", { value: true });
  assert.deepEqual(Object.keys(sdk.client).sort(), ["actions", "queries", "read", "write"]);
  for (const group of ["read", "queries", "write", "actions"]) assert.equal(sdk[group], undefined, `sdk.${group} is gone`);
  assert.ok(Object.isFrozen(sdk.client));
});

test("a script runs on sdk.client and sdk.data, and the old top-level paths are gone", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => ({
    groups: Object.keys(sdk.client).sort(),
    same: sdk.client.read.getPlayer === undefined || typeof sdk.client.read.getPlayer === "function",
    data: Object.keys(sdk.data).filter((key) => ["cache", "db", "server"].includes(key)).sort(),
    own: [typeof sdk.client.read.client, typeof sdk.client.read.forceChat].join(),
    old: [typeof sdk.read, typeof sdk.queries, typeof sdk.write, typeof sdk.actions].join(),
  }), { maxTicks: 5 });
  assert.deepEqual(result.groups, ["actions", "queries", "read", "write"]);
  assert.deepEqual(result.data, ["cache", "db", "server"]);
  assert.equal(result.own, "undefined,undefined", "read.client(handle) is gone and forceChat is sdk.admin's");
  assert.equal(result.old, "undefined,undefined,undefined,undefined");
});
