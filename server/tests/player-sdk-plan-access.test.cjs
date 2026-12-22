"use strict";
// sdk.plan: the plan machinery, for the code the agent MCP runs (execute_code, a bot_plan run's code) to prototype orchestration.
// A saved script, a saved plan, a define_script draft, a sandboxed run and a client never have it.
// Run: node --test tests/player-sdk-plan-access.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const player = { isPlayerBot: () => false, getUsername: () => "p", getPacketSender: () => ({}) };
const make = (allowAnyPlayer) => new PlayerSDK({ core: { World: { getPlayerByName: () => player } }, username: "p", owner: player, allowAnyPlayer });

test("sdk.plan works for the agent MCP's code: it is the machinery bot_plan drives, bound to the host once", () => {
  const sdk = make("any");
  assert.equal(sdk.plan, Plan, "the same module instance the host bound (Plan.useHost), so bot_plan and sdk.plan share one engine");
  for (const name of ["list", "deploy", "runPlan", "stop", "stopAll", "defineTrigger", "registerTrigger", "triggers", "setParams"]) {
    assert.equal(typeof sdk.plan[name], "function", name);
  }
});

test("sdk.plan throws for a script, a define_script draft, a sandboxed run and a client", () => {
  // A saved script and a draft both run through the script runtime with allowAnyPlayer: true; a client has false.
  for (const allowAnyPlayer of [true, false, undefined]) {
    assert.throws(() => make(allowAnyPlayer).plan, /sdk\.plan is for the agent MCP/, String(allowAnyPlayer));
  }
  // The script runtime hands scripts allowAnyPlayer: true unless the run came from the MCP (execute_code); a draft is not an MCP run.
  const runtime = fs.readFileSync(path.join(__dirname, "..", "plugins", "player-sdk", "runtime", "ScriptRuntime.PlayerSdk.js"), "utf8");
  assert.match(runtime, /allowAnyPlayer: origin === "mcp" \? "any" : true/);
  // A sandbox sees the four client groups only.
  const { API } = require("../plugins/player-sdk/llm/Sandbox.PlayerSdk");
  assert.deepEqual(Object.keys(API), ["read", "write", "queries", "actions"]);
  // The script view hides it from scripts (a throwing getter, as sdk.admin).
  const { scriptView } = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
  assert.throws(() => scriptView(make(true)).plan, /sdk\.plan is for the agent MCP/);
  assert.throws(() => scriptView(make(true)).admin, /sdk\.admin is for the agent MCP/);
});

test("an extension is optional and backward compatible: a trigger registers without changing the others", () => {
  const before = Plan.triggers().map((trigger) => trigger.id);
  const id = "test_ext_trigger";
  assert.ok(!before.includes(id));
  Plan.registerTrigger({ id, name: "Test", description: "t", run: () => null });
  const after = Plan.triggers().map((trigger) => trigger.id);
  assert.deepEqual(after.filter((each) => each !== id), before, "existing triggers are unchanged");
  assert.ok(after.includes(id));
});
