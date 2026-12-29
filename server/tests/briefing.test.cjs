"use strict";

// The plan's briefing and the client-only view: what reaches a script as an argument, and what a script's own
// client does not show. See docs/agents/bot-scripts.md ("Insider knowledge").

const assert = require("node:assert/strict");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
// The briefing parameter as scripts declare it (pvp_fighter, the minigame scripts): hidden json, read from ctx.params.briefing.
const BRIEFING = Object.freeze({ type: "json", label: "Briefing from the plan", hidden: true, default: {} });
const { viewOfServer, planViewOf } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");

test("the briefing is a hidden json parameter the plan can change while the script runs", () => {
  const script = Scripts.defineBotScript({ id: "briefed", name: "Briefed", params: { briefing: BRIEFING }, liveParams: true, tick() {} });
  assert.deepEqual(Scripts.resolveParams(script, {}).briefing, {});
  assert.deepEqual(Scripts.resolveParams(script, { briefing: { bots: ["a"] } }).briefing, { bots: ["a"] });
  assert.throws(() => Scripts.resolveParams(script, { briefing: [1] }), /must be an object/);
  assert.equal(Scripts.describeParams(script, { briefing: { bots: ["a"] } }), "Default", "a hidden parameter is not listed");
  const ctx = { params: Scripts.resolveParams(script, {}) };
  const execution = { status: "running", live: { script, ctx } };
  assert.equal(Scripts.applyLiveParams(execution, { briefing: { bots: ["x"], instance: 7 } }), true);
  assert.deepEqual(ctx.params.briefing, { bots: ["x"], instance: 7 }, "the script reads the new briefing from ctx.params");
});

test("a script's client shows another player only on screen, and none of their private state", () => {
  const where = { me: { x: 100, y: 100, z: 0 }, near: { x: 105, y: 100, z: 0 }, far: { x: 900, y: 900, z: 0 } };
  const server = {
    actor: "self", self: () => "me", name: (h) => h, isPlayer: () => true, location: (h) => where[h],
    playerNamed: (name) => name, online: () => true, connected: () => true,
    specialActive: () => true, inventory: () => [1], instance: () => 7,
  };
  const view = viewOfServer(server);
  assert.equal(view.playerNamed("near"), "near");
  assert.equal(view.playerNamed("far"), null, "a client does not look a stranger up across the world");
  assert.equal(view.online("far"), false);
  assert.equal(view.online("near"), true);
  assert.equal(view.specialActive("near"), false, "another player's special bar is not shown");
  assert.equal(view.specialActive("me"), true);
  assert.throws(() => view.inventory("near"), /only its own/);
  assert.equal(view.instance, undefined, "no plan fact on a script's view");
  assert.equal(planViewOf(server).instance("x"), 7, "the plan side reads it, to write the briefing");
});

test("every briefing field has a reason why no client could see it, and none is added without one", () => {
  const fs = require("node:fs");
  const { FIELDS } = require("../plugins/bots/Briefing.Bots");
  for (const [field, reason] of Object.entries(FIELDS)) assert.ok(String(reason).length >= 30, `briefing.${field} needs a reason why no client could see it`);
  // Every field the host writes is registered: `brief.<field> =` and the object literal's keys.
  const src = fs.readFileSync(require.resolve("../plugins/bots/Briefing.Bots"), "utf8").replace(/\/\/.*$/gm, "");
  const body = src.slice(src.indexOf("function briefingFor"), src.indexOf("/** Called every game tick"));
  const written = new Set([...body.matchAll(/\bbrief\.(\w+)\s*=/g)].map((m) => m[1]));
  for (const m of body.slice(body.indexOf("const brief = {"), body.indexOf("};", body.indexOf("const brief = {"))).matchAll(/^\s{4}(\w+):/gm)) written.add(m[1]);
  assert.deepEqual([...written].filter((field) => !(field in FIELDS)).sort(), [], "a briefing field must be registered in FIELDS with a one-line reason (and prefer an sdk read or a script-side memory)");
});

test("the briefing's team: the others on its row of the same run, not another run's and not itself", () => {
  require("../plugins/player-sdk/core/Core.PlayerSdk").bindCoreApi({ World: {}, AreaManager: {} });
  const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
  const { briefingFor } = require("../plugins/bots/Briefing.Bots");
  const run = (rows) => ({ bots: rows.flat(), rowOf: new Map(rows.flatMap((names, row) => names.map((name) => [name, row]))) });
  Plans._state.deployed.set("team_1", run([["GwdBot1", "GwdBot2"], ["Other1"]]));
  Plans._state.deployed.set("team_2", run([["GwdBot3"]]));
  try {
    const entries = ["GwdBot1", "GwdBot2", "Other1", "GwdBot3"].map((username) => ({ username, player: { getUsername: () => username } }));
    assert.deepEqual(briefingFor(entries[0], entries).team, ["gwdbot2"]);
    assert.deepEqual(briefingFor(entries[2], entries).team, []);
    assert.deepEqual(briefingFor(entries[3], entries).team, []);
  } finally {
    Plans._state.deployed.delete("team_1");
    Plans._state.deployed.delete("team_2");
  }
});
