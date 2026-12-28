// Run after `yarn build`: node --test tests/player-sdk-click-timing.test.cjs
//
// A bot's clicks reach the server as a client's do: queued, acted on at the start of its turn,
// never inside the tick the script runs in (a client cannot act and read the result in one tick).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("the client surface has no same-tick click (write.sendNow)", async (t) => {
  const s = await scenario(t);
  assert.equal(s.sdk.client.write.sendNow, undefined);
  assert.equal(typeof s.sdk.client.write.send, "function");
});

test("a tick script's click waits for the bot's turn, as a client's does", async (t) => {
  const s = await scenario(t, { running: true });
  const ScriptRuntime = require("../plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk");
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  const createSdk = (options) => { const event = { ...options }; PM.emitCustomEvent("sdk:create", event); return event; };
  const script = { id: "click_timing", params: {}, tick(ctx) { ctx.sdk.client.write.setRun(false); return "stop"; } };
  const execution = ScriptRuntime.startTurnScript({ username: s.username, script, createSdk });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(s.player.isRunningReturn(), true);
  execution.turn();
  assert.equal(s.player.isRunningReturn(), true, "the click is queued, not acted on inside the script's own call");
  await s.ticks(1);
  assert.equal(s.player.isRunningReturn(), false, "acted on at the bot's turn");
});
