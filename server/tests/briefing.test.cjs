"use strict";

// The plan's briefing and the client-only view: what reaches a script as an argument, and what a script's own
// client does not show. See docs/agents/bot-scripts.md ("Insider knowledge").

const grouped = require("./helpers/grouped.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const Scripts = require("../plugins/player-sdk/Script.PlayerSdk");
const Briefing = require("../plugins/bots/bot-scripts/Briefing.BotScripts");
const DamageMemory = require("../plugins/bots/bot-scripts/pvp/DamageMemory.BotScripts");
const { viewOfServer, planViewOf } = require("../plugins/player-sdk/Reads.PlayerSdk");

test("the briefing is a hidden json parameter the plan can change while the script runs", () => {
  const script = Scripts.defineBotScript({ id: "briefed", name: "Briefed", params: { briefing: Briefing.PARAM }, liveParams: true, tick() {} });
  assert.deepEqual(Scripts.resolveParams(script, {}).briefing, {});
  assert.deepEqual(Scripts.resolveParams(script, { briefing: { bots: ["a"] } }).briefing, { bots: ["a"] });
  assert.throws(() => Scripts.resolveParams(script, { briefing: [1] }), /must be an object/);
  assert.equal(Scripts.describeParams(script, { briefing: { bots: ["a"] } }), "Default", "a hidden parameter is not listed");
  const ctx = { params: Scripts.resolveParams(script, {}) };
  const flat = { name: () => "Bot", self: () => "me" };
  const sdk = grouped(flat);
  Briefing.keep({ sdk, params: ctx.params });
  assert.equal(Briefing.isBot(sdk, "x"), false);
  const execution = { status: "running", live: { script, ctx } };
  assert.equal(Scripts.applyLiveParams(execution, { briefing: { bots: ["x"], instance: 7 } }), true);
  assert.equal(Briefing.isBot(grouped({ ...flat, name: (h) => (h === "x" ? "X" : "Bot") }), "x"), true);
  assert.equal(Briefing.of(sdk).instance, 7);
});

test("what a script saw of the fights is its own memory, not the server's damage map", () => {
  DamageMemory.reset();
  const names = { me: "Me", a: "Alice", b: "Bob" };
  const S = grouped({
    self: () => "me", name: (h) => names[h], isPlayer: () => true, nearbyPlayers: () => ["a", "b"],
    target: (h) => (h === "a" ? "b" : null), attacker: (h) => (h === "b" ? "a" : null),
  });
  DamageMemory.observe(S, 1000);
  assert.deepEqual(DamageMemory.damagersOf(S, "b", 2000).map((e) => e.name), ["alice"]);
  assert.deepEqual(DamageMemory.damagersOf(S, "b", 1000 + 91_000), [], "forgotten after a while");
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
